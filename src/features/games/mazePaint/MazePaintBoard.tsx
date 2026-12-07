import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Lightbulb, Undo2 } from 'lucide-react'
import { haptic } from '../../../lib/haptics'
import { Button } from '../../../components/ui/button'
import { MAZE_DIRS, openCellCount, slide, solveFrom, type MazeDir, type MazeLevel } from '../puzzles/mazePaint'

// The ball glides along the whole slide in one eased motion; tiles paint as it crosses them.
type Motion = { base: number; perCell: number; ease: (t: number) => number }
const MOTION: Motion = { base: 40, perCell: 14, ease: t => 1 - (1 - t) * (1 - t) }
const TICK_GAP_MS = 50
const SWIPE_PX = 24
const ARROW_ICON = { U: ArrowUp, D: ArrowDown, L: ArrowLeft, R: ArrowRight }
const KEY_DIR: Record<string, MazeDir> = { ArrowUp: 'U', ArrowDown: 'D', ArrowLeft: 'L', ArrowRight: 'R' }

type Snapshot = { pos: number; painted: Set<number>; moves: string }

export default function MazePaintBoard({ level, onWin }: { level: MazeLevel; onWin: () => void }) {
  const total = openCellCount(level)
  const [pos, setPos] = useState(level.start)
  const [painted, setPainted] = useState<Set<number>>(() => new Set([level.start]))
  const [history, setHistory] = useState<Snapshot[]>([])
  // The moves played so far, so a hint can follow the stored solution while the player is still on it.
  const [moves, setMoves] = useState('')
  const [moving, setMoving] = useState(false)
  const [hint, setHint] = useState<MazeDir | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const raf = useRef<number | null>(null)
  const ballRef = useRef<HTMLDivElement>(null)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const won = painted.size === total

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current) }, [])
  // At rest the ball sits on its cell; during a slide the animation drives it, so renders must not touch it.
  useLayoutEffect(() => {
    if (!moving) placeBall(pos)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, moving])

  function placeBall(x: number, y?: number) {
    const col = y === undefined ? x % level.cols : x
    const row = y === undefined ? Math.floor(x / level.cols) : y
    if (ballRef.current) ballRef.current.style.transform = `translate3d(${col * 100}%, ${row * 100}%, 0)`
  }
  useEffect(() => {
    if (won && !moving) onWin()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won, moving])

  function move(dir: MazeDir) {
    if (moving || won) return
    const path = slide(level, pos, dir)
    if (path.length === 0) {
      haptic('warning')
      return
    }
    setHint(null)
    setMessage(null)
    setHistory(h => [...h, { pos, painted, moves }])
    setMoves(m => m + dir)
    setMoving(true)
    const motion = MOTION
    const n = path.length
    const duration = motion.base + motion.perCell * n
    const x0 = pos % level.cols
    const y0 = Math.floor(pos / level.cols)
    const end = path[n - 1]
    const dx = (end % level.cols) - x0
    const dy = Math.floor(end / level.cols) - y0
    const t0 = performance.now()
    let reached = 0
    let lastTick = 0
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / duration)
      const p = motion.ease(t)
      placeBall(x0 + dx * p, y0 + dy * p)
      const crossed = t === 1 ? n : Math.min(n, Math.floor(p * n + 1e-6))
      if (crossed > reached) {
        const cells = path.slice(reached, crossed)
        reached = crossed
        setPainted(prev => {
          const next = new Set(prev)
          cells.forEach(c => next.add(c))
          return next
        })
        if (now - lastTick >= TICK_GAP_MS) {
          lastTick = now
          haptic('selection')
        }
      }
      if (t < 1) {
        raf.current = requestAnimationFrame(frame)
      } else {
        raf.current = null
        setPos(end)
        setMoving(false)
        haptic('medium')
      }
    }
    raf.current = requestAnimationFrame(frame)
  }

  // The latest `move` for the keyboard listener, which is attached once.
  const moveRef = useRef(move)
  moveRef.current = move
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const dir = KEY_DIR[e.key]
      if (!dir) return
      e.preventDefault()
      moveRef.current(dir)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function undo() {
    if (moving || history.length === 0) return
    const last = history[history.length - 1]
    setHistory(history.slice(0, -1))
    setPos(last.pos)
    setPainted(last.painted)
    setMoves(last.moves)
    setHint(null)
    setMessage(null)
  }

  function showHint() {
    if (moving || won) return
    if (level.solution.startsWith(moves) && moves.length < level.solution.length) {
      setMessage(null)
      setHint(level.solution[moves.length] as MazeDir)
      return
    }
    const solution = solveFrom(level, { pos, painted })
    if (solution && solution.length > 0) {
      setMessage(null)
      setHint(solution[0])
      return
    }
    // Too far off the known route to search: point at the move that paints the most new cells.
    let best: MazeDir | null = null
    let bestGain = 0
    for (const d of MAZE_DIRS) {
      const gain = slide(level, pos, d).filter(i => !painted.has(i)).length
      if (gain > bestGain) { best = d; bestGain = gain }
    }
    if (best) {
      setMessage('Best guess: this paints the most. Undo if you get stuck.')
      setHint(best)
    } else {
      setHint(null)
      setMessage('Nothing new to paint from here. Try undo or restart.')
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    const start = swipeStart.current
    swipeStart.current = null
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return
    move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'))
  }

  const HintIcon = hint ? ARROW_ICON[hint] : null

  return (
    <div>
      <p className="text-center text-xs text-muted-foreground mb-3">
        Swipe anywhere on the board to slide the ball. {total - painted.size} to go.
      </p>
      <div
        className="relative w-full rounded-xl overflow-hidden bg-[#20232f] touch-none select-none"
        style={{ aspectRatio: `${level.cols} / ${level.rows}`, width: `min(100%, calc(68vh * ${level.cols} / ${level.rows}))`, margin: '0 auto' }}
        onPointerDown={e => { swipeStart.current = { x: e.clientX, y: e.clientY } }}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { swipeStart.current = null }}
      >
        <div
          className="absolute inset-0 grid gap-px"
          style={{
            gridTemplateColumns: `repeat(${level.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${level.rows}, minmax(0, 1fr))`,
          }}
        >
          {Array.from({ length: level.rows * level.cols }, (_, i) => {
            const wall = level.walls[i] === '1'
            return (
              <div
                key={i}
                className={wall ? 'bg-[#11131b]' : painted.has(i) ? 'bg-[#1a4fa3]' : 'bg-[#7b8db3]'}
                style={{ transition: 'background-color 100ms' }}
              />
            )
          })}
        </div>
        <div
          ref={ballRef}
          className="absolute left-0 top-0 flex items-center justify-center pointer-events-none will-change-transform"
          style={{ width: `${100 / level.cols}%`, height: `${100 / level.rows}%` }}
        >
          <div className="w-[70%] aspect-square rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)] flex items-center justify-center">
            {HintIcon && <HintIcon className="h-[70%] w-[70%] text-[#1a4fa3]" strokeWidth={3} />}
          </div>
        </div>
      </div>
      <div className="h-5 mt-2 text-center text-xs text-muted-foreground">{message}</div>

      <div className="flex justify-between mt-4">
        <Button variant="outline" onClick={undo} disabled={history.length === 0 || moving}>
          <Undo2 className="h-4 w-4" /> Undo
        </Button>
        <Button variant="outline" onClick={showHint} disabled={moving || won}>
          <Lightbulb className="h-4 w-4 text-yellow-500" /> Hint
        </Button>
      </div>
    </div>
  )
}

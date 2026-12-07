import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Lightbulb, Undo2 } from 'lucide-react'
import { haptic } from '../../../lib/haptics'
import { Button } from '../../../components/ui/button'
import { openCellCount, slide, solveFrom, type MazeDir, type MazeLevel } from '../puzzles/mazePaint'

const STEP_MS = 45
const SWIPE_PX = 24
const ARROW_ICON = { U: ArrowUp, D: ArrowDown, L: ArrowLeft, R: ArrowRight }
const KEY_DIR: Record<string, MazeDir> = { ArrowUp: 'U', ArrowDown: 'D', ArrowLeft: 'L', ArrowRight: 'R' }

type Snapshot = { pos: number; painted: Set<number> }

export default function MazePaintBoard({ level, onWin }: { level: MazeLevel; onWin: () => void }) {
  const total = openCellCount(level)
  const [pos, setPos] = useState(level.start)
  const [painted, setPainted] = useState<Set<number>>(() => new Set([level.start]))
  const [history, setHistory] = useState<Snapshot[]>([])
  const [moving, setMoving] = useState(false)
  const [hint, setHint] = useState<MazeDir | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<number | null>(null)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const won = painted.size === total

  useEffect(() => () => { if (timer.current) clearInterval(timer.current) }, [])
  useEffect(() => {
    if (won && !moving) onWin()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won, moving])

  function move(dir: MazeDir) {
    if (moving || won) return
    const path = slide(level, pos, dir)
    if (path.length === 0) return
    setHint(null)
    setMessage(null)
    setHistory(h => [...h, { pos, painted }])
    setMoving(true)
    let step = 0
    timer.current = window.setInterval(() => {
      const cell = path[step]
      setPos(cell)
      setPainted(p => new Set(p).add(cell))
      step++
      if (step === path.length) {
        clearInterval(timer.current!)
        timer.current = null
        setMoving(false)
        haptic('light')
      }
    }, STEP_MS)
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
    setHint(null)
    setMessage(null)
  }

  function showHint() {
    if (moving || won) return
    const solution = solveFrom(level, { pos, painted })
    if (!solution || solution.length === 0) {
      setHint(null)
      setMessage("No hint found from here. Try undo or restart.")
      return
    }
    setMessage(null)
    setHint(solution[0])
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
        Swipe to slide the ball and paint every cell. {total - painted.size} to go.
      </p>
      <div
        className="relative w-full rounded-xl overflow-hidden bg-slate-900 touch-none select-none"
        style={{ aspectRatio: `${level.cols} / ${level.rows}`, maxHeight: '65vh', margin: '0 auto' }}
        onPointerDown={e => { swipeStart.current = { x: e.clientX, y: e.clientY } }}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { swipeStart.current = null }}
      >
        <div
          className="absolute inset-0 grid gap-px p-px"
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
                className={wall ? 'bg-slate-950' : painted.has(i) ? 'bg-pink-500' : 'bg-slate-500/60'}
                style={{ transition: 'background-color 120ms' }}
              />
            )
          })}
        </div>
        <div
          className="absolute flex items-center justify-center pointer-events-none"
          style={{
            width: `${100 / level.cols}%`,
            height: `${100 / level.rows}%`,
            left: `${(pos % level.cols) * (100 / level.cols)}%`,
            top: `${Math.floor(pos / level.cols) * (100 / level.rows)}%`,
            transition: `left ${STEP_MS}ms linear, top ${STEP_MS}ms linear`,
          }}
        >
          <div className="w-[70%] aspect-square rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)] flex items-center justify-center">
            {HintIcon && <HintIcon className="h-[70%] w-[70%] text-pink-600" strokeWidth={3} />}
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

import { useEffect, useRef, useState } from 'react'
import { Heart, Lightbulb, Undo2 } from 'lucide-react'
import { cn } from '../../../utils'
import { haptic } from '../../../lib/haptics'
import { Button } from '../../../components/ui/button'
import {
  canExit,
  DIR_STEP,
  nextExitable,
  rayCells,
  type PointerArrow,
  type PointersLevel,
} from '../puzzles/pointers'

const S = 40
const COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316']
const FLY_MS = 450
const LIVES = 3

function headShape(arrow: PointerArrow, k: number): string {
  const [r, c] = arrow.cells[arrow.cells.length - 1]
  const cx = c * S + S / 2
  const cy = r * S + S / 2
  const [dr, dc] = DIR_STEP[arrow.dir]
  const len = 15 * k
  const half = 11 * k
  // Tip ahead of the head cell's centre, base behind it.
  const tip: [number, number] = [cx + dc * len, cy + dr * len]
  const base: [number, number] = [cx - dc * 3, cy - dr * 3]
  const px = -dr
  const py = dc
  return `${tip[0]},${tip[1]} ${base[0] + px * half},${base[1] + py * half} ${base[0] - px * half},${base[1] - py * half}`
}

export default function PointersBoard({ level, onWin, onRestart }: { level: PointersLevel; onWin: () => void; onRestart: () => void }) {
  const [present, setPresent] = useState<Set<number>>(() => new Set(level.arrows.map((_, i) => i)))
  const [leaving, setLeaving] = useState<Set<number>>(new Set())
  const [history, setHistory] = useState<number[]>([])
  const [shake, setShake] = useState<number | null>(null)
  const [hint, setHint] = useState<number | null>(null)
  const [lives, setLives] = useState(LIVES)
  const timers = useRef<number[]>([])
  const won = present.size === 0
  const over = lives === 0
  // Big boards get thinner lines so they stay readable.
  const k = level.cols > 12 ? 0.5 : level.cols > 8 ? 0.7 : 1

  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => {
    if (!won) return
    const t = window.setTimeout(onWin, FLY_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won])

  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, ms))
  }

  function tap(index: number) {
    if (!present.has(index) || over || won) return
    setHint(null)
    if (!canExit(level, present, index)) {
      haptic('warning')
      setLives(l => l - 1)
      setShake(index)
      later(() => setShake(null), 320)
      return
    }
    haptic('medium')
    const next = new Set(present)
    next.delete(index)
    setPresent(next)
    setHistory(h => [...h, index])
    setLeaving(l => new Set(l).add(index))
    later(() => setLeaving(l => { const n = new Set(l); n.delete(index); return n }), FLY_MS)
  }

  function undo() {
    if (history.length === 0) return
    const last = history[history.length - 1]
    setHistory(history.slice(0, -1))
    setLeaving(l => { const n = new Set(l); n.delete(last); return n })
    setPresent(p => new Set(p).add(last))
    setHint(null)
  }

  function showHint() {
    const i = nextExitable(level, present)
    if (i === null) return
    setHint(i)
    later(() => setHint(null), 1600)
  }

  const visible = level.arrows.map((a, i) => ({ a, i })).filter(({ i }) => present.has(i) || leaving.has(i))

  return (
    <div>
      <div className="flex items-center justify-center gap-1 mb-2" aria-label={`${lives} lives left`}>
        {Array.from({ length: LIVES }, (_, i) => (
          <Heart key={i} className={cn('h-5 w-5', i < lives ? 'fill-red-500 text-red-500' : 'text-muted-foreground/40')} />
        ))}
      </div>
      <p className="text-center text-xs text-muted-foreground mb-3">
        Tap an arrow to send it off the board. A blocked arrow costs a life. {present.size} left.
      </p>
      <svg
        viewBox={`0 0 ${level.cols * S} ${level.rows * S}`}
        className="w-full rounded-2xl bg-sky-100 dark:bg-slate-800 touch-manipulation"
        style={{ maxHeight: '70vh' }}
      >
        {level.cols <= 10 && Array.from({ length: level.rows * level.cols }, (_, i) => (
          <circle key={i} cx={(i % level.cols) * S + S / 2} cy={Math.floor(i / level.cols) * S + S / 2} r={1.6} fill="currentColor" className="text-slate-400/50" />
        ))}
        {visible.map(({ a, i }) => {
          const color = COLORS[i % COLORS.length]
          const exiting = leaving.has(i) && !present.has(i)
          const [dr, dc] = DIR_STEP[a.dir]
          const dist = (rayCells(level, a).length + a.cells.length + 1) * S
          const points = a.cells.map(([r, c]) => `${c * S + S / 2},${r * S + S / 2}`).join(' ')
          return (
            <g
              key={i}
              className={exiting ? 'game-fly' : shake === i ? 'game-shake' : undefined}
              style={exiting ? ({ '--fly-x': `${dc * dist}px`, '--fly-y': `${dr * dist}px` } as React.CSSProperties) : undefined}
              onClick={() => tap(i)}
              pointerEvents={exiting ? 'none' : 'auto'}
              cursor="pointer"
            >
              {hint === i && (
                <polyline points={points} fill="none" stroke="#facc15" strokeWidth={17 * k} strokeLinecap="round" strokeLinejoin="round" opacity={0.8}>
                  <animate attributeName="opacity" values="0.3;0.9;0.3" dur="0.8s" repeatCount="indefinite" />
                </polyline>
              )}
              <polyline points={points} fill="none" stroke={color} strokeWidth={9 * k} strokeLinecap="round" strokeLinejoin="round" />
              <polygon points={headShape(a, k)} fill={color} stroke={color} strokeWidth={2 * k} strokeLinejoin="round" />
              <polyline points={points} fill="none" stroke="transparent" strokeWidth={S * 0.9} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          )
        })}
      </svg>

      <div className="flex justify-between mt-6">
        <Button variant="outline" onClick={undo} disabled={history.length === 0 || won || over}>
          <Undo2 className="h-4 w-4" /> Undo
        </Button>
        <Button variant="outline" onClick={showHint} disabled={won || over}>
          <Lightbulb className="h-4 w-4 text-yellow-500" /> Hint
        </Button>
      </div>

      {over && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-6">
          <div className="bg-background rounded-2xl p-6 w-full max-w-xs text-center shadow-lg">
            <h2 className="text-xl font-bold">Out of lives</h2>
            <p className="text-sm text-muted-foreground mt-1">Three blocked arrows. Give it another go.</p>
            <Button className="mt-5 w-full" onClick={onRestart}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  )
}

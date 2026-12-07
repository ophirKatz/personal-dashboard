import { useEffect, useRef, useState } from 'react'
import { Lightbulb, Undo2 } from 'lucide-react'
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

function headShape(arrow: PointerArrow): string {
  const [r, c] = arrow.cells[arrow.cells.length - 1]
  const cx = c * S + S / 2
  const cy = r * S + S / 2
  const [dr, dc] = DIR_STEP[arrow.dir]
  const len = 15
  const half = 11
  // Tip ahead of the head cell's centre, base behind it.
  const tip: [number, number] = [cx + dc * len, cy + dr * len]
  const base: [number, number] = [cx - dc * 3, cy - dr * 3]
  const px = -dr
  const py = dc
  return `${tip[0]},${tip[1]} ${base[0] + px * half},${base[1] + py * half} ${base[0] - px * half},${base[1] - py * half}`
}

export default function PointersBoard({ level, onWin }: { level: PointersLevel; onWin: () => void }) {
  const [present, setPresent] = useState<Set<number>>(() => new Set(level.arrows.map((_, i) => i)))
  const [leaving, setLeaving] = useState<Set<number>>(new Set())
  const [history, setHistory] = useState<number[]>([])
  const [shake, setShake] = useState<number | null>(null)
  const [hint, setHint] = useState<number | null>(null)
  const timers = useRef<number[]>([])
  const won = present.size === 0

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
    if (!present.has(index)) return
    setHint(null)
    if (!canExit(level, present, index)) {
      haptic('warning')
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
      <p className="text-center text-xs text-muted-foreground mb-3">
        Tap an arrow to send it off the board. {present.size} left.
      </p>
      <svg
        viewBox={`0 0 ${level.cols * S} ${level.rows * S}`}
        className="w-full rounded-2xl bg-sky-100 dark:bg-slate-800 touch-manipulation"
        style={{ maxHeight: '65vh' }}
      >
        {Array.from({ length: level.rows * level.cols }, (_, i) => (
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
                <polyline points={points} fill="none" stroke="#facc15" strokeWidth={17} strokeLinecap="round" strokeLinejoin="round" opacity={0.8}>
                  <animate attributeName="opacity" values="0.3;0.9;0.3" dur="0.8s" repeatCount="indefinite" />
                </polyline>
              )}
              <polyline points={points} fill="none" stroke={color} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
              <polygon points={headShape(a)} fill={color} stroke={color} strokeWidth={2} strokeLinejoin="round" />
              <polyline points={points} fill="none" stroke="transparent" strokeWidth={S * 0.9} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          )
        })}
      </svg>

      <div className="flex justify-between mt-6">
        <Button variant="outline" onClick={undo} disabled={history.length === 0 || won}>
          <Undo2 className="h-4 w-4" /> Undo
        </Button>
        <Button variant="outline" onClick={showHint} disabled={won}>
          <Lightbulb className="h-4 w-4 text-yellow-500" /> Hint
        </Button>
      </div>
    </div>
  )
}

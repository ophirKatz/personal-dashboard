import { useEffect, useRef, useState } from 'react'
import { Heart, Lightbulb, Undo2, X } from 'lucide-react'
import { cn } from '../../../utils'
import { haptic } from '../../../lib/haptics'
import { Button } from '../../../components/ui/button'
import { Switch } from '../../../components/ui/switch'
import {
  emptyGrid,
  hintCell,
  isCorrectPet,
  markAfterPet,
  petCount,
  petdokuRules,
  regionOf,
  type PetMark,
  type PetdokuLevel,
} from '../puzzles/petdoku'

const REGION_COLORS = ['#4fa860', '#9b7bd0', '#e9995c', '#6384c9', '#cfae24', '#4aa8d6', '#d36a65', '#e083ab', '#a0b850', '#b89a74', '#5fb5a5', '#7d7f8c', '#8a4f7d', '#2f6f5e']
const PETS = ['🐱', '🐶', '🐰', '🦊', '🐼', '🐸', '🐹', '🐯', '🐨', '🐷']
const DOUBLE_TAP_MS = 320
const AUTO_MARK_KEY = 'petdoku-auto-mark'

/** Whether placing a pet also marks ✕ on everything it rules out. Off by default; remembered on this device. */
function useAutoMark() {
  const [on, setOn] = useState(() => {
    try { return localStorage.getItem(AUTO_MARK_KEY) === '1' } catch { return false }
  })
  function toggle() {
    const next = !on
    setOn(next)
    try { localStorage.setItem(AUTO_MARK_KEY, next ? '1' : '0') } catch { /* storage unavailable */ }
  }
  return [on, toggle] as const
}

/** The grid after a pet lands on (row, col): just the pet, or with its row, column, region and neighbours crossed off. */
function withPet(level: PetdokuLevel, grid: PetMark[], row: number, col: number, autoMark: boolean): PetMark[] {
  if (autoMark) return markAfterPet(level, grid, row, col)
  const next = grid.slice()
  next[row * level.size + col] = 2
  return next
}

type Snapshot = { grid: PetMark[] }

export default function PetdokuBoard({
  level,
  levelNumber,
  onWin,
  onRestart,
}: {
  level: PetdokuLevel
  levelNumber: number
  onWin: () => void
  onRestart: () => void
}) {
  const pet = PETS[(levelNumber - 1) % PETS.length]
  const [grid, setGrid] = useState<PetMark[]>(() => emptyGrid(level))
  const [history, setHistory] = useState<Snapshot[]>([])
  const rules = petdokuRules(levelNumber)
  const big = level.size > 11
  const [lives, setLives] = useState(rules.lives)
  const [autoMark, toggleAutoMark] = useAutoMark()
  const [shake, setShake] = useState<number | null>(null)
  const lastTap = useRef<{ index: number; time: number; before: PetMark[] } | null>(null)
  // Dragging a finger across tiles marks them all ✕. `active` turns on once the pointer leaves its first tile.
  const drag = useRef<{ start: number; base: PetMark[]; active: boolean } | null>(null)
  const won = petCount(grid) === level.size
  const over = lives === 0

  useEffect(() => {
    if (won) onWin()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won])

  function tap(index: number) {
    if (won || over) return
    const now = Date.now()
    const last = lastTap.current
    if (last && last.index === index && now - last.time < DOUBLE_TAP_MS) {
      lastTap.current = null
      placePet(index, last.before, history.slice(0, -1))
      return
    }
    lastTap.current = { index, time: now, before: grid }
    if (grid[index] === 2) return
    const next = grid.slice()
    next[index] = grid[index] === 1 ? 0 : 1
    haptic('selection')
    setHistory([...history, { grid }])
    setGrid(next)
  }

  function markIfEmpty(index: number) {
    setGrid(g => {
      if (g[index] !== 0) return g
      const next = g.slice()
      next[index] = 1
      return next
    })
  }

  function cellAt(x: number, y: number): number | null {
    const el = document.elementFromPoint(x, y)?.closest('[data-cell]')
    return el ? Number(el.getAttribute('data-cell')) : null
  }

  function onPointerDown(index: number) {
    if (won || over) return
    drag.current = { start: index, base: grid, active: false }
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current
    if (!d) return
    const index = cellAt(e.clientX, e.clientY)
    if (index === null || (!d.active && index === d.start)) return
    if (!d.active) {
      d.active = true
      lastTap.current = null
      setHistory(h => [...h, { grid: d.base }])
      markIfEmpty(d.start)
    }
    if (grid[index] === 0) haptic('selection')
    markIfEmpty(index)
  }

  function onPointerUp() {
    const d = drag.current
    drag.current = null
    if (d && !d.active) tap(d.start)
  }

  function placePet(index: number, base: PetMark[], baseHistory: Snapshot[]) {
    if (base[index] === 2) {
      setGrid(base)
      setHistory(baseHistory)
      return
    }
    const row = Math.floor(index / level.size)
    const col = index % level.size
    setHistory([...baseHistory, { grid: base }])
    if (isCorrectPet(level, row, col)) {
      haptic('place')
      setGrid(withPet(level, base, row, col, autoMark))
    } else {
      haptic('warning')
      const next = base.slice()
      next[index] = 1
      setGrid(next)
      setLives(l => l - 1)
      setShake(index)
      setTimeout(() => setShake(null), 350)
    }
  }

  function undo() {
    if (won || over || history.length === 0) return
    lastTap.current = null
    haptic('light')
    setGrid(history[history.length - 1].grid)
    setHistory(history.slice(0, -1))
  }

  function hint() {
    if (!rules.hints || won || over) return
    const target = hintCell(level, grid)
    if (!target) return
    lastTap.current = null
    haptic('place')
    setHistory([...history, { grid }])
    setGrid(withPet(level, grid, target.row, target.col, autoMark))
  }

  return (
    <div>
      <div className="flex items-center justify-center gap-4 mb-3">
        <div className="flex items-center gap-2 rounded-full bg-card border border-border px-3 py-1.5 font-bold tabular-nums">
          <span className="text-xl leading-none">{pet}</span>
          <span><span className="text-green-600">{petCount(grid)}</span>/{level.size}</span>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-card border border-border px-3 py-1.5" aria-label={`${lives} lives left`}>
          {Array.from({ length: rules.lives }, (_, i) => (
            <Heart key={i} className={cn('h-5 w-5', i < lives ? 'fill-red-500 text-red-500' : 'text-muted-foreground/40')} />
          ))}
        </div>
      </div>
      <p className="text-center text-xs text-muted-foreground mb-3">
        One {pet} per row, column and colour — none touching. Tap or swipe to mark ✕, double-tap to place.
        {rules.lives === 1 && <span className="block font-semibold text-red-500">One wrong placement fails the level. No hints.</span>}
      </p>

      <div
        className={cn('grid aspect-square touch-none', big ? 'gap-0.5 -mx-2' : 'gap-[3px] w-full')}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null }}
        style={{ gridTemplateColumns: `repeat(${level.size}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${level.size}, minmax(0, 1fr))` }}
      >
        {grid.map((mark, i) => {
          const row = Math.floor(i / level.size)
          const col = i % level.size
          return (
            <button
              key={i}
              type="button"
              data-cell={i}
              onPointerDown={() => onPointerDown(i)}
              // Pointer events do the work; a click with no pointer (detail 0) is the keyboard.
              onClick={e => { if (e.detail === 0) tap(i) }}
              onDoubleClick={e => e.preventDefault()}
              aria-label={`Row ${row + 1}, column ${col + 1}`}
              className={cn(big ? 'rounded' : 'rounded-md', 'min-w-0 min-h-0 flex items-center justify-center select-none transition-[opacity,filter]', mark === 1 && 'opacity-50 saturate-50', shake === i && 'game-shake')}
              style={{ backgroundColor: REGION_COLORS[regionOf(level, row, col)] }}
            >
              {mark === 1 && <X className="h-3/5 w-3/5 text-white" strokeWidth={3} />}
              {mark === 2 && <span className="leading-none" style={{ fontSize: `min(${Math.floor(62 / level.size)}vw, 2.4rem)` }}>{pet}</span>}
            </button>
          )
        })}
      </div>

      <div className="flex items-center justify-between gap-3 mt-5 text-sm">
        <span>Auto-mark ✕ around placed {pet}</span>
        <Switch checked={autoMark} onChange={toggleAutoMark} label="Auto-mark ✕ around placed pets" />
      </div>

      <div className="flex justify-between mt-4">
        <Button variant="outline" onClick={undo} disabled={history.length === 0 || won || over}>
          <Undo2 className="h-4 w-4" /> Undo
        </Button>
        {rules.hints && (
          <Button variant="outline" onClick={hint} disabled={won || over}>
            <Lightbulb className="h-4 w-4 text-yellow-500" /> Hint
          </Button>
        )}
      </div>

      {over && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-6">
          <div className="bg-background rounded-2xl p-6 w-full max-w-xs text-center shadow-lg">
            <h2 className="text-xl font-bold">{rules.lives === 1 ? 'Level failed' : 'Out of lives'}</h2>
            <p className="text-sm text-muted-foreground mt-1">{rules.lives === 1 ? 'One wrong placement.' : 'Three wrong placements.'} Give it another go.</p>
            <Button className="mt-5 w-full" onClick={onRestart}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  )
}

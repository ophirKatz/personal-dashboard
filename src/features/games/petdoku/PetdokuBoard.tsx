import { useEffect, useRef, useState } from 'react'
import { Heart, Lightbulb, Undo2, X } from 'lucide-react'
import { cn } from '../../../utils'
import { haptic } from '../../../lib/haptics'
import { Button } from '../../../components/ui/button'
import {
  emptyGrid,
  hintCell,
  isCorrectPet,
  markAfterPet,
  petCount,
  regionOf,
  type PetMark,
  type PetdokuLevel,
} from '../puzzles/petdoku'

const REGION_COLORS = ['#4fa860', '#9b7bd0', '#e9995c', '#6384c9', '#cfae24', '#4aa8d6', '#d36a65', '#e083ab', '#a0b850', '#b89a74']
const PETS = ['🐱', '🐶', '🐰', '🦊', '🐼', '🐸', '🐹', '🐯', '🐨', '🐷']
const LIVES = 3
const DOUBLE_TAP_MS = 320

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
  const [lives, setLives] = useState(LIVES)
  const [shake, setShake] = useState<number | null>(null)
  const lastTap = useRef<{ index: number; time: number; before: PetMark[] } | null>(null)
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
      haptic('medium')
      setGrid(markAfterPet(level, base, row, col))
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
    setGrid(history[history.length - 1].grid)
    setHistory(history.slice(0, -1))
  }

  function hint() {
    if (won || over) return
    const target = hintCell(level, grid)
    if (!target) return
    lastTap.current = null
    // A wrong X on the way is cleared by the pet's own marks only where it applies, so start from the grid as is.
    setHistory([...history, { grid }])
    setGrid(markAfterPet(level, grid, target.row, target.col))
  }

  return (
    <div>
      <div className="flex items-center justify-center gap-4 mb-3">
        <div className="flex items-center gap-2 rounded-full bg-card border border-border px-3 py-1.5 font-bold tabular-nums">
          <span className="text-xl leading-none">{pet}</span>
          <span><span className="text-green-600">{petCount(grid)}</span>/{level.size}</span>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-card border border-border px-3 py-1.5" aria-label={`${lives} lives left`}>
          {Array.from({ length: LIVES }, (_, i) => (
            <Heart key={i} className={cn('h-5 w-5', i < lives ? 'fill-red-500 text-red-500' : 'text-muted-foreground/40')} />
          ))}
        </div>
      </div>
      <p className="text-center text-xs text-muted-foreground mb-3">
        One {pet} per row, column and colour — none touching. Tap to mark ✕, double-tap to place.
      </p>

      <div
        className="grid gap-[3px] w-full aspect-square touch-manipulation"
        style={{ gridTemplateColumns: `repeat(${level.size}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${level.size}, minmax(0, 1fr))` }}
      >
        {grid.map((mark, i) => {
          const row = Math.floor(i / level.size)
          const col = i % level.size
          return (
            <button
              key={i}
              type="button"
              onClick={() => tap(i)}
              onDoubleClick={e => e.preventDefault()}
              aria-label={`Row ${row + 1}, column ${col + 1}`}
              className={cn('rounded-md flex items-center justify-center select-none', shake === i && 'game-shake')}
              style={{ backgroundColor: REGION_COLORS[regionOf(level, row, col)] }}
            >
              {mark === 1 && <X className="h-3/5 w-3/5 text-white" strokeWidth={3} />}
              {mark === 2 && <span className="leading-none" style={{ fontSize: `min(${Math.floor(62 / level.size)}vw, 2.4rem)` }}>{pet}</span>}
            </button>
          )
        })}
      </div>

      <div className="flex justify-between mt-6">
        <Button variant="outline" onClick={undo} disabled={history.length === 0 || won || over}>
          <Undo2 className="h-4 w-4" /> Undo
        </Button>
        <Button variant="outline" onClick={hint} disabled={won || over}>
          <Lightbulb className="h-4 w-4 text-yellow-500" /> Hint
        </Button>
      </div>

      {over && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-6">
          <div className="bg-background rounded-2xl p-6 w-full max-w-xs text-center shadow-lg">
            <h2 className="text-xl font-bold">Out of lives</h2>
            <p className="text-sm text-muted-foreground mt-1">Three wrong placements. Give it another go.</p>
            <Button className="mt-5 w-full" onClick={onRestart}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  )
}

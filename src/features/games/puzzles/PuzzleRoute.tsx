import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { Check, ChevronLeft, Lock, RotateCcw, Trophy } from 'lucide-react'
import { cn } from '../../../utils'
import { haptic } from '../../../lib/haptics'
import { Button } from '../../../components/ui/button'
import { difficultyLabel, LEVEL_COUNTS, type GameKey } from './levelMeta'
import { isUnlocked } from './progress'
import { useGameProgress } from './useGameProgress'

export type LevelRenderProps = {
  level: number
  /** Call once when the level is solved. */
  onWin: () => void
  /** Start the level over (a fresh board). */
  onRestart: () => void
}

type Props = {
  game: GameKey
  title: string
  basePath: string
  renderLevel: (props: LevelRenderProps) => ReactNode
}

// Shared shell of the puzzle games: the level list at `basePath`, and a level at `basePath/:level`.
// Levels unlock one after another; progress is stored per user.
export default function PuzzleRoute({ game, title, basePath, renderLevel }: Props) {
  const { level: levelParam } = useParams()
  const { completed, loaded, complete } = useGameProgress(game)
  const LEVEL_COUNT = LEVEL_COUNTS[game]

  if (levelParam === undefined) {
    return <LevelSelect count={LEVEL_COUNTS[game]} title={title} basePath={basePath} completed={completed} loaded={loaded} />
  }
  const level = Number(levelParam)
  if (!Number.isInteger(level) || level < 1 || level > LEVEL_COUNT) return <Navigate to={basePath} replace />
  if (!loaded) return <div className="p-4 text-sm text-muted-foreground">Loading…</div>
  if (!isUnlocked(completed, level)) return <Navigate to={basePath} replace />

  return (
    <LevelScreen key={level} level={level} basePath={basePath} hasNext={level < LEVEL_COUNT} onComplete={() => complete(level)}>
      {props => renderLevel({ ...props, level })}
    </LevelScreen>
  )
}

function LevelScreen({
  level,
  basePath,
  hasNext,
  onComplete,
  children,
}: {
  level: number
  basePath: string
  hasNext: boolean
  onComplete: () => void
  children: (props: Omit<LevelRenderProps, 'level'>) => ReactNode
}) {
  const navigate = useNavigate()
  const [attempt, setAttempt] = useState(0)
  const [won, setWon] = useState(false)

  function handleWin() {
    setWon(true)
    haptic('success')
    onComplete()
  }

  return (
    <div className="p-4 max-w-md mx-auto select-none">
      <div className="flex items-center justify-between mb-4">
        <Button asChild variant="ghost" size="icon" aria-label="Levels">
          <Link to={basePath}><ChevronLeft className="h-5 w-5" /></Link>
        </Button>
        <div className="text-center">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{difficultyLabel(level)}</div>
          <h1 className="text-xl font-bold">Level {level}</h1>
        </div>
        <Button variant="ghost" size="icon" aria-label="Restart level" onClick={() => { setWon(false); setAttempt(a => a + 1) }}>
          <RotateCcw className="h-5 w-5" />
        </Button>
      </div>

      <div key={attempt}>
        {children({ onWin: handleWin, onRestart: () => { setWon(false); setAttempt(a => a + 1) } })}
      </div>

      {won && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-6">
          <div className="bg-background rounded-2xl p-6 w-full max-w-xs text-center shadow-lg">
            <Trophy className="h-10 w-10 mx-auto text-yellow-500" />
            <h2 className="text-xl font-bold mt-2">Level {level} complete!</h2>
            <div className="flex flex-col gap-2 mt-5">
              {hasNext && <Button onClick={() => navigate(`${basePath}/${level + 1}`)}>Next level</Button>}
              <Button variant="outline" onClick={() => navigate(basePath)}>All levels</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function LevelSelect({
  count: LEVEL_COUNT,
  title,
  basePath,
  completed,
  loaded,
}: {
  count: number
  title: string
  basePath: string
  completed: Set<number>
  loaded: boolean
}) {
  useEffect(() => { document.title = title }, [title])
  const current = Array.from({ length: LEVEL_COUNT }, (_, i) => i + 1).find(l => !completed.has(l))
  // With this many levels, bring the one to play next into view once progress has loaded.
  const currentRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (loaded) currentRef.current?.scrollIntoView({ block: 'center' })
  }, [loaded])
  return (
    <div className="p-4 max-w-md mx-auto">
      <div className="flex items-center gap-1 mb-5">
        <Button asChild variant="ghost" size="icon" aria-label="Back to games">
          <Link to="/games"><ChevronLeft className="h-5 w-5" /></Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground">{completed.size} / {LEVEL_COUNT} levels completed</p>
        </div>
      </div>
      <div className="grid grid-cols-5 gap-2">
        {Array.from({ length: LEVEL_COUNT }, (_, i) => i + 1).map(level => {
          const done = completed.has(level)
          const open = isUnlocked(completed, level)
          const body = (
            <>
              <span className="text-base font-semibold">{level}</span>
              {done && <Check className="h-3.5 w-3.5 text-green-600 absolute top-1 right-1" />}
              {!open && loaded && <Lock className="h-3.5 w-3.5 text-muted-foreground absolute top-1 right-1" />}
            </>
          )
          const cls = cn(
            'relative aspect-square rounded-xl border flex items-center justify-center',
            done && 'bg-green-500/10 border-green-500/40',
            !done && open && level === current && 'bg-primary text-primary-foreground border-primary',
            !done && open && level !== current && 'bg-card border-border',
            !open && 'bg-muted/50 border-border text-muted-foreground',
          )
          return open ? (
            <Link key={level} ref={level === current ? currentRef : undefined} to={`${basePath}/${level}`} className={cn(cls, 'active:scale-95 transition-transform')}>{body}</Link>
          ) : (
            <div key={level} className={cls} aria-disabled="true">{body}</div>
          )
        })}
      </div>
    </div>
  )
}

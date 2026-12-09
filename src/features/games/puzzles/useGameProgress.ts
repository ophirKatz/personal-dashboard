import { useCallback, useEffect, useState } from 'react'
import { fetchCompletedLevels, flushPendingProgress, saveCompletedLevel } from './progress'
import type { GameKey } from './levelMeta'

export function useGameProgress(game: GameKey) {
  const [completed, setCompleted] = useState<Set<number>>(new Set())
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchCompletedLevels(game)
      .then(set => { if (!cancelled) setCompleted(set) })
      .finally(() => { if (!cancelled) setLoaded(true) })
    return () => { cancelled = true }
  }, [game])

  // Upload levels finished offline as soon as the connection or the app is back.
  useEffect(() => {
    const flush = () => { void flushPendingProgress() }
    const onVisible = () => { if (document.visibilityState === 'visible') flush() }
    window.addEventListener('online', flush)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', flush)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const complete = useCallback((level: number) => {
    setCompleted(prev => new Set(prev).add(level))
    return saveCompletedLevel(game, level)
  }, [game])

  return { completed, loaded, complete }
}

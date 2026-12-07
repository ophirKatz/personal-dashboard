import { useCallback, useEffect, useState } from 'react'
import { fetchCompletedLevels, saveCompletedLevel } from './progress'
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

  const complete = useCallback((level: number) => {
    setCompleted(prev => new Set(prev).add(level))
    return saveCompletedLevel(game, level)
  }, [game])

  return { completed, loaded, complete }
}

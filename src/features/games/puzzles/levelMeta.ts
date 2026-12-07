// Levels per game. Raise it and run scripts/generate-game-levels.mjs (see the add-game-levels skill).
export const LEVEL_COUNT = 200

export type GameKey = 'petdoku' | 'pointers' | 'mazePaint'

export function difficultyLabel(level: number): string {
  if (level <= 10) return 'Easy'
  if (level <= 25) return 'Medium'
  if (level <= 40) return 'Hard'
  if (level <= 100) return 'Ultra hard'
  return 'Extreme'
}

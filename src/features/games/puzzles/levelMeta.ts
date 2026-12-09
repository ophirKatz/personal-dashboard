// Levels per game. Raise the game's count and run scripts/generate-game-levels.mjs (see the add-game-levels skill).
export type GameKey = 'petdoku' | 'pointers' | 'mazePaint'

export const LEVEL_COUNTS: Record<GameKey, number> = { petdoku: 400, pointers: 200, mazePaint: 200 }

export function difficultyLabel(level: number): string {
  if (level <= 10) return 'Easy'
  if (level <= 25) return 'Medium'
  if (level <= 40) return 'Hard'
  if (level <= 100) return 'Ultra hard'
  return 'Extreme'
}

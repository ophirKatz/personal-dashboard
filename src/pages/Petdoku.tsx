import PuzzleRoute from '../features/games/puzzles/PuzzleRoute'
import PetdokuBoard from '../features/games/petdoku/PetdokuBoard'
import { PETDOKU_LEVELS } from '../features/games/levels/petdokuLevels'

export default function Petdoku() {
  return (
    <PuzzleRoute
      game="petdoku"
      title="Petdoku"
      basePath="/games/petdoku"
      renderLevel={({ level, onWin, onRestart }) => (
        <PetdokuBoard level={PETDOKU_LEVELS[level - 1]} levelNumber={level} onWin={onWin} onRestart={onRestart} />
      )}
    />
  )
}

import PuzzleRoute from '../features/games/puzzles/PuzzleRoute'
import PointersBoard from '../features/games/pointers/PointersBoard'
import { POINTERS_LEVELS } from '../features/games/levels/pointersLevels'

export default function Pointers() {
  return (
    <PuzzleRoute
      game="pointers"
      title="Pointers"
      basePath="/games/pointers"
      renderLevel={({ level, onWin, onRestart }) => (
        <PointersBoard level={POINTERS_LEVELS[level - 1]} onWin={onWin} onRestart={onRestart} />
      )}
    />
  )
}

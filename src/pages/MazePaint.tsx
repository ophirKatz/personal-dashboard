import PuzzleRoute from '../features/games/puzzles/PuzzleRoute'
import MazePaintBoard from '../features/games/mazePaint/MazePaintBoard'
import { MAZE_PAINT_LEVELS } from '../features/games/levels/mazePaintLevels'

export default function MazePaint() {
  return (
    <PuzzleRoute
      game="mazePaint"
      title="Maze Paint"
      basePath="/games/maze-paint"
      renderLevel={({ level, onWin }) => <MazePaintBoard level={MAZE_PAINT_LEVELS[level - 1]} onWin={onWin} />}
    />
  )
}

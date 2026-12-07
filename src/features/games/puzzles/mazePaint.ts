import { makeRng } from './rng.ts'

// Maze Paint: swipe to send the ball sliding until it hits a wall; every cell it passes gets painted.
// Paint every open cell to win.
export type MazeDir = 'U' | 'D' | 'L' | 'R'
export type MazeLevel = {
  rows: number
  cols: number
  /** rows*cols characters, row by row: '1' = wall, '0' = open. */
  walls: string
  /** Index (row*cols + col) the ball starts on. */
  start: number
  /** One MazeDir letter per move: a way to paint everything. */
  solution: string
}

const STEP: Record<MazeDir, [number, number]> = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] }
export const MAZE_DIRS: MazeDir[] = ['U', 'D', 'L', 'R']

export function mazeSize(level: number): { rows: number; cols: number } {
  const cols = Math.min(9, 5 + Math.floor((level - 1) / 12))
  return { rows: cols + (level > 8 ? 1 : 0) + (level > 20 ? 1 : 0) + (level > 34 ? 1 : 0), cols }
}

export function isWall(level: MazeLevel, row: number, col: number): boolean {
  if (row < 0 || col < 0 || row >= level.rows || col >= level.cols) return true
  return level.walls.charCodeAt(row * level.cols + col) === 49
}

/** The cells the ball crosses (after its start) when sliding from `from` in `dir`; empty if it can't move. */
export function slide(level: MazeLevel, from: number, dir: MazeDir): number[] {
  const [dr, dc] = STEP[dir]
  let r = Math.floor(from / level.cols)
  let c = from % level.cols
  const out: number[] = []
  while (!isWall(level, r + dr, c + dc)) {
    r += dr
    c += dc
    out.push(r * level.cols + c)
  }
  return out
}

export function openCellCount(level: MazeLevel): number {
  let n = 0
  for (let i = 0; i < level.walls.length; i++) if (level.walls[i] === '0') n++
  return n
}

type State = { pos: number; painted: Set<number> }

export function applyMove(level: MazeLevel, state: State, dir: MazeDir): State | null {
  const path = slide(level, state.pos, dir)
  if (path.length === 0) return null
  const painted = new Set(state.painted)
  for (const i of path) painted.add(i)
  return { pos: path[path.length - 1], painted }
}

/** Depth-first search for moves that finish from `state`; null when none was found within the node budget. */
export function solveFrom(level: MazeLevel, state: State, budget = 200000): MazeDir[] | null {
  const total = openCellCount(level)
  const seen = new Set<string>()
  let nodes = 0
  const key = (s: State) => s.pos + ':' + [...s.painted].sort((a, b) => a - b).join(',')
  const walk = (s: State, moves: MazeDir[]): MazeDir[] | null => {
    if (s.painted.size === total) return moves
    if (++nodes > budget) return null
    const k = key(s)
    if (seen.has(k)) return null
    seen.add(k)
    for (const d of MAZE_DIRS) {
      const next = applyMove(level, s, d)
      if (!next) continue
      const found = walk(next, [...moves, d])
      if (found) return found
    }
    return null
  }
  return walk(state, [])
}

export function generateMazeLevel(level: number): MazeLevel {
  const { rows, cols } = mazeSize(level)
  const minMoves = 3 + Math.floor(level / 4)
  const density = 0.14 + Math.min(0.1, level / 400)
  for (let attempt = 0; attempt < 100000; attempt++) {
    const rng = makeRng(level * 104729 + attempt * 17 + 3)
    const walls = new Array<string>(rows * cols).fill('0')
    for (let i = 0; i < walls.length; i++) if (rng.next() < density) walls[i] = '1'
    const free = walls.map((w, i) => (w === '0' ? i : -1)).filter(i => i >= 0)
    if (free.length < rows * cols * 0.5) continue
    const start = free[rng.int(free.length)]
    const draft: MazeLevel = { rows, cols, walls: walls.join(''), start, solution: '' }

    // Walk randomly, then wall off everything the ball never touched: the walk is then a solution.
    const painted = new Set<number>([start])
    let pos = start
    let moves = ''
    const target = minMoves + rng.int(4)
    for (let step = 0; step < target * 3 && moves.length < target; step++) {
      const options = rng.shuffle([...MAZE_DIRS]).filter(d => slide(draft, pos, d).length > 0)
      if (options.length === 0) break
      const d = options[0]
      const path = slide(draft, pos, d)
      if (path.length === 1 && rng.next() < 0.5) continue
      for (const i of path) painted.add(i)
      pos = path[path.length - 1]
      moves += d
    }
    if (moves.length < minMoves) continue
    if (painted.size < rows * cols * 0.4) continue
    const final = walls.map((w, i) => (painted.has(i) ? '0' : '1')).join('')
    return { rows, cols, walls: final, start, solution: moves }
  }
  throw new Error(`No Maze Paint level found for level ${level}`)
}

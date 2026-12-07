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
  // From a small 5×6 board up to a large 14×20 one by level 50.
  const t = Math.min(1, (level - 1) / 49)
  return { cols: Math.round(5 + t * 9), rows: Math.round(6 + t * 14) }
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
export function solveFrom(level: MazeLevel, state: State, budget = 30000): MazeDir[] | null {
  const total = openCellCount(level)
  const seen = new Set<string>()
  let nodes = 0
  const cellCount = level.rows * level.cols
  const key = (s: State) => {
    const bits = new Array<string>(cellCount).fill('0')
    for (const i of s.painted) bits[i] = '1'
    return s.pos + ':' + bits.join('')
  }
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
  const t = Math.min(1, (level - 1) / 49)
  const minMoves = 3 + Math.floor(level / 10)
  for (let attempt = 0; attempt < 100000; attempt++) {
    const rng = makeRng(level * 104729 + attempt * 17 + 3)
    const walls = new Array<string>(rows * cols).fill('0')

    // Mostly open floor with rectangular wall blocks.
    const wantWalls = Math.floor(rows * cols * (0.1 + 0.12 * t))
    let wallCount = 0
    for (let tries = 0; tries < 300 && wallCount < wantWalls; tries++) {
      const w = 1 + rng.int(Math.min(4, cols - 1))
      const h = 1 + rng.int(Math.min(3, rows - 1))
      const r0 = rng.int(rows - h + 1)
      const c0 = rng.int(cols - w + 1)
      for (let r = r0; r < r0 + h; r++) {
        for (let c = c0; c < c0 + w; c++) {
          if (walls[r * cols + c] === '0') {
            walls[r * cols + c] = '1'
            wallCount++
          }
        }
      }
    }
    const free = walls.map((w, i) => (w === '0' ? i : -1)).filter(i => i >= 0)
    if (free.length < rows * cols * 0.5) continue
    const start = free[rng.int(free.length)]
    const draft: MazeLevel = { rows, cols, walls: walls.join(''), start, solution: '' }

    // Slide around (favouring moves that paint something new) until nearly everything is painted, then wall
    // off whatever was missed: the walk is then a guaranteed solution.
    const painted = new Set<number>([start])
    let pos = start
    let moves = ''
    let stale = 0
    for (let step = 0; step < 400 && painted.size < free.length * 0.92 && stale < 6; step++) {
      const options = rng.shuffle([...MAZE_DIRS]).filter(d => slide(draft, pos, d).length > 0)
      if (options.length === 0) break
      const fresh = options.filter(d => slide(draft, pos, d).some(i => !painted.has(i)))
      const d = (fresh.length > 0 ? fresh : options)[0]
      const path = slide(draft, pos, d)
      const before = painted.size
      for (const i of path) painted.add(i)
      stale = painted.size === before ? stale + 1 : 0
      pos = path[path.length - 1]
      moves += d
    }
    // Drop trailing moves that painted nothing new.
    let replay = new Set<number>([start])
    let at = start
    let keep = 0
    for (let k = 0; k < moves.length; k++) {
      const p2 = slide(draft, at, moves[k] as MazeDir)
      const size = replay.size
      for (const i of p2) replay.add(i)
      at = p2[p2.length - 1]
      if (replay.size > size) keep = k + 1
    }
    moves = moves.slice(0, keep)
    if (moves.length < minMoves) continue
    if (painted.size < free.length * 0.8 || painted.size < rows * cols * 0.45) continue
    const final = walls.map((w, i) => (painted.has(i) ? '0' : '1')).join('')
    return { rows, cols, walls: final, start, solution: moves }
  }
  throw new Error(`No Maze Paint level found for level ${level}`)
}

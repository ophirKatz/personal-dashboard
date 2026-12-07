import { makeRng } from './rng.ts'

// Pointers: every arrow is a path of cells ending in a head. Tapping an arrow sends it out of the board in
// the direction its head points, which only works when nothing is in the way. Clear the board to win.
export type Dir = 'U' | 'D' | 'L' | 'R'
export type Cell = [row: number, col: number]
export type PointerArrow = {
  /** Path cells from the tail to the head. */
  cells: Cell[]
  dir: Dir
}
export type PointersLevel = { rows: number; cols: number; arrows: PointerArrow[] }

/** Compact form kept in the generated data: arrows as [dir, cellIndex, cellIndex, ...] with index = row*cols + col. */
export type PackedPointersLevel = { rows: number; cols: number; arrows: (string | number)[][] }

export function packPointersLevel(level: PointersLevel): PackedPointersLevel {
  return {
    rows: level.rows,
    cols: level.cols,
    arrows: level.arrows.map(a => [a.dir, ...a.cells.map(([r, c]) => r * level.cols + c)]),
  }
}

export function unpackPointersLevel(packed: PackedPointersLevel): PointersLevel {
  return {
    rows: packed.rows,
    cols: packed.cols,
    arrows: packed.arrows.map(([dir, ...cells]) => ({
      dir: dir as Dir,
      cells: (cells as number[]).map(i => [Math.floor(i / packed.cols), i % packed.cols] as Cell),
    })),
  }
}

export const DIR_STEP: Record<Dir, Cell> = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] }

export function pointersSize(level: number): { rows: number; cols: number; maxLen: number } {
  // Level 1 is already a 10×14 board with long snakes; level 50 is 24×34 (players zoom in to play it) and
  // level 200 is 32×44.
  const t = Math.min(1, (level - 1) / 49)
  const u = Math.max(0, Math.min(1, (level - 50) / 150))
  return {
    cols: Math.round(10 + t * 14 + u * 8),
    rows: Math.round(14 + t * 20 + u * 10),
    maxLen: Math.round(8 + t * 32 + u * 20),
  }
}

/** The cells between an arrow's head and the edge of the board. */
export function rayCells(level: PointersLevel, arrow: PointerArrow): Cell[] {
  const [dr, dc] = DIR_STEP[arrow.dir]
  const [hr, hc] = arrow.cells[arrow.cells.length - 1]
  const out: Cell[] = []
  let r = hr + dr
  let c = hc + dc
  while (r >= 0 && r < level.rows && c >= 0 && c < level.cols) {
    out.push([r, c])
    r += dr
    c += dc
  }
  return out
}

function occupancy(level: PointersLevel, present: Set<number>): Map<number, number> {
  const map = new Map<number, number>()
  level.arrows.forEach((a, i) => {
    if (!present.has(i)) return
    for (const [r, c] of a.cells) map.set(r * level.cols + c, i)
  })
  return map
}

/** Whether arrow `index` can leave the board while the arrows in `present` are still on it. */
export function canExit(level: PointersLevel, present: Set<number>, index: number): boolean {
  const occ = occupancy(level, present)
  return rayCells(level, level.arrows[index]).every(([r, c]) => {
    const owner = occ.get(r * level.cols + c)
    return owner === undefined || owner === index
  })
}

/** Greedy clearing: removing an arrow never blocks another, so this succeeds exactly when the level is solvable. */
export function clearOrder(level: PointersLevel): number[] | null {
  const present = new Set(level.arrows.map((_, i) => i))
  const order: number[] = []
  let progress = true
  while (present.size > 0 && progress) {
    progress = false
    for (const i of [...present]) {
      if (canExit(level, present, i)) {
        present.delete(i)
        order.push(i)
        progress = true
      }
    }
  }
  return present.size === 0 ? order : null
}

export function nextExitable(level: PointersLevel, present: Set<number>): number | null {
  for (const i of present) if (canExit(level, present, i)) return i
  return null
}

const DIRS: Dir[] = ['U', 'D', 'L', 'R']

function dirBetween(a: Cell, b: Cell): Dir {
  if (b[0] < a[0]) return 'U'
  if (b[0] > a[0]) return 'D'
  return b[1] < a[1] ? 'L' : 'R'
}

export function generatePointersLevel(level: number): PointersLevel {
  const { rows, cols, maxLen } = pointersSize(level)
  const rng = makeRng(level * 7919 + 13)
  const owner = new Array<number>(rows * cols).fill(-1)
  const arrows: PointerArrow[] = []
  const inside = (r: number, c: number) => r >= 0 && r < rows && c >= 0 && c < cols

  // Arrows are placed one after another, and each must be able to leave past only the arrows placed before
  // it. So removing them in reverse order always works, and later arrows are what get in earlier ones' way.
  const rayClear = (cells: Cell[], dir: Dir) => {
    const [dr, dc] = DIR_STEP[dir]
    const [hr, hc] = cells[cells.length - 1]
    let r = hr + dr
    let c = hc + dc
    while (inside(r, c)) {
      if (owner[r * cols + c] !== -1) return false
      if (cells.some(([cr, cc]) => cr === r && cc === c)) return false
      r += dr
      c += dc
    }
    return true
  }

  const order = rng.shuffle([...Array(rows * cols).keys()])
  for (const start of order) {
    if (owner[start] !== -1) continue
    const targetLen = 2 + rng.int(maxLen - 1)
    let placed = false
    for (let attempt = 0; attempt < 14 && !placed; attempt++) {
      const cells: Cell[] = [[Math.floor(start / cols), start % cols]]
      const taken = new Set<number>([start])
      while (cells.length < targetLen) {
        const [r, c] = cells[cells.length - 1]
        const options = rng
          .shuffle([...DIRS])
          .map(d => [r + DIR_STEP[d][0], c + DIR_STEP[d][1]] as Cell)
          .filter(([nr, nc]) => inside(nr, nc) && owner[nr * cols + nc] === -1 && !taken.has(nr * cols + nc))
        if (options.length === 0) break
        cells.push(options[0])
        taken.add(options[0][0] * cols + options[0][1])
      }
      // An arrow is at least two cells long: a lone cell is left empty rather than made a one-cell arrow.
      if (cells.length < 2) continue
      for (const path of [cells, cells.slice().reverse()]) {
        const dir = dirBetween(path[path.length - 2], path[path.length - 1])
        if (!rayClear(path, dir)) continue
        const index = arrows.length
        arrows.push({ cells: path, dir })
        for (const [r, c] of path) owner[r * cols + c] = index
        placed = true
        break
      }
    }
  }
  return { rows, cols, arrows }
}

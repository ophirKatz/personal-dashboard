import { makeRng } from './rng.ts'

// Petdoku: an N×N grid split into N coloured regions. Place exactly one pet in every row, column and
// region, and no two pets may touch (diagonals included). Every level has exactly one solution.
export type PetdokuLevel = {
  size: number
  /** size*size characters, row by row; each is '0' + the region index (':' is region 10). */
  regions: string
  /** solution[row] = column of that row's pet. */
  solution: number[]
}

/** 0 = empty, 1 = marked X, 2 = pet */
export type PetMark = 0 | 1 | 2

export function petdokuSize(level: number): number {
  // Even level 1 is a 7×7 board; it grows to 11×11.
  if (level <= 10) return 7
  if (level <= 30) return 8
  if (level <= 60) return 9
  if (level <= 120) return 10
  return 11
}

/** One character per cell ('0' + region index), so layouts with 10 or more regions stay one char per cell. */
export function encodeRegions(regions: number[]): string {
  return regions.map(r => String.fromCharCode(48 + r)).join('')
}

export function regionOf(level: PetdokuLevel, row: number, col: number): number {
  return level.regions.charCodeAt(row * level.size + col) - 48
}

/** Counts solutions (stopping at `limit`) of a region layout. */
export function countSolutions(size: number, regions: number[], limit = 2): number {
  const cols = new Array<boolean>(size).fill(false)
  const used = new Array<boolean>(size).fill(false)
  let count = 0
  const place = (row: number, prevCol: number) => {
    if (count >= limit) return
    if (row === size) {
      count++
      return
    }
    for (let c = 0; c < size; c++) {
      if (cols[c] || (prevCol >= 0 && Math.abs(c - prevCol) <= 1)) continue
      const reg = regions[row * size + c]
      if (used[reg]) continue
      cols[c] = used[reg] = true
      place(row + 1, c)
      cols[c] = used[reg] = false
    }
  }
  place(0, -1)
  return count
}

function randomPlacement(size: number, rng: ReturnType<typeof makeRng>): number[] | null {
  const cols = new Array<boolean>(size).fill(false)
  const out: number[] = []
  const place = (row: number): boolean => {
    if (row === size) return true
    for (const c of rng.shuffle([...Array(size).keys()])) {
      if (cols[c] || (row > 0 && Math.abs(c - out[row - 1]) <= 1)) continue
      cols[c] = true
      out.push(c)
      if (place(row + 1)) return true
      out.pop()
      cols[c] = false
    }
    return false
  }
  return place(0) ? out : null
}

function growRegions(size: number, seeds: number[], rng: ReturnType<typeof makeRng>): number[] {
  const regions = new Array<number>(size * size).fill(-1)
  seeds.forEach((col, row) => (regions[row * size + col] = row))
  const around = (i: number) => {
    const r = Math.floor(i / size)
    const c = i % size
    const out: number[] = []
    if (r > 0) out.push(i - size)
    if (r < size - 1) out.push(i + size)
    if (c > 0) out.push(i - 1)
    if (c < size - 1) out.push(i + 1)
    return out
  }
  let left = size * size - size
  while (left > 0) {
    const open: number[] = []
    for (let i = 0; i < regions.length; i++) {
      if (regions[i] === -1 && around(i).some(n => regions[n] !== -1)) open.push(i)
    }
    const cell = open[rng.int(open.length)]
    const labelled = around(cell).filter(n => regions[n] !== -1)
    regions[cell] = regions[labelled[rng.int(labelled.length)]]
    left--
  }
  return regions
}

function regionConnected(size: number, regions: number[], region: number): boolean {
  const cells = regions.map((r, i) => (r === region ? i : -1)).filter(i => i >= 0)
  if (cells.length === 0) return false
  const seen = new Set<number>([cells[0]])
  const stack = [cells[0]]
  while (stack.length > 0) {
    const i = stack.pop()!
    const r = Math.floor(i / size)
    const c = i % size
    for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
      if (nr < 0 || nc < 0 || nr >= size || nc >= size) continue
      const n = nr * size + nc
      if (regions[n] === region && !seen.has(n)) {
        seen.add(n)
        stack.push(n)
      }
    }
  }
  return seen.size === cells.length
}

// Big boards: random layouts are almost never unique, so start from one and move region borders one cell
// at a time, keeping every region connected and the planted pets in place, until only one solution is left.
function generatePetdokuByRepair(level: number, size: number): PetdokuLevel {
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = makeRng(level * 100003 + attempt * 31 + 7)
    const solution = randomPlacement(size, rng)
    if (!solution) continue
    const regions = growRegions(size, solution, rng)
    const seeds = new Set(solution.map((col, row) => row * size + col))
    let count = countSolutions(size, regions, 40)
    for (let step = 0; step < 4000 && count > 1; step++) {
      const i = rng.int(size * size)
      if (seeds.has(i)) continue
      const r = Math.floor(i / size)
      const c = i % size
      const around = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]
        .filter(([nr, nc]) => nr >= 0 && nc >= 0 && nr < size && nc < size)
        .map(([nr, nc]) => regions[nr * size + nc])
        .filter(reg => reg !== regions[i])
      if (around.length === 0) continue
      const old = regions[i]
      regions[i] = around[rng.int(around.length)]
      const next = regionConnected(size, regions, old) ? countSolutions(size, regions, 40) : Infinity
      if (next <= count) count = next
      else regions[i] = old
    }
    if (count === 1 && countSolutions(size, regions) === 1) return { size, regions: encodeRegions(regions), solution }
  }
  throw new Error(`No Petdoku level found for level ${level}`)
}

export function generatePetdokuLevel(level: number): PetdokuLevel {
  const size = petdokuSize(level)
  if (size >= 10) return generatePetdokuByRepair(level, size)
  for (let attempt = 0; attempt < 200000; attempt++) {
    const rng = makeRng(level * 100003 + attempt * 31 + 7)
    const solution = randomPlacement(size, rng)
    if (!solution) continue
    const regions = growRegions(size, solution, rng)
    if (countSolutions(size, regions) === 1) {
      return { size, regions: encodeRegions(regions), solution }
    }
  }
  throw new Error(`No Petdoku level found for level ${level}`)
}

export function emptyGrid(level: PetdokuLevel): PetMark[] {
  return new Array<PetMark>(level.size * level.size).fill(0)
}

export function isCorrectPet(level: PetdokuLevel, row: number, col: number): boolean {
  return level.solution[row] === col
}

/** Marks X on everything a pet at (row, col) rules out: its row, column, region and the 8 cells around it. */
export function markAfterPet(level: PetdokuLevel, grid: PetMark[], row: number, col: number): PetMark[] {
  const next = grid.slice()
  const region = regionOf(level, row, col)
  for (let r = 0; r < level.size; r++) {
    for (let c = 0; c < level.size; c++) {
      const i = r * level.size + c
      if (next[i] === 2) continue
      const touching = Math.abs(r - row) <= 1 && Math.abs(c - col) <= 1
      if (r === row || c === col || touching || regionOf(level, r, c) === region) next[i] = 1
    }
  }
  next[row * level.size + col] = 2
  return next
}

export function petCount(grid: PetMark[]): number {
  return grid.filter(m => m === 2).length
}

/** The first row without a pet, as a hint target: its pet position. */
export function hintCell(level: PetdokuLevel, grid: PetMark[]): { row: number; col: number } | null {
  for (let row = 0; row < level.size; row++) {
    const col = level.solution[row]
    if (grid[row * level.size + col] !== 2) return { row, col }
  }
  return null
}

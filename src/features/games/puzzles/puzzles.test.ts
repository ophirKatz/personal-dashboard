import { describe, expect, it } from 'vitest'
import { LEVEL_COUNTS } from './levelMeta'
import { countSolutions, petdokuMinLookaheads, petdokuRules, petdokuSize, regionOf } from './petdoku'
import { ratePetdoku } from './petdokuRating'
import { clearOrder } from './pointers'
import { applyMove, openCellCount, type MazeDir } from './mazePaint'
import { PETDOKU_LEVELS } from '../levels/petdokuLevels'
import { POINTERS_LEVELS } from '../levels/pointersLevels'
import { MAZE_PAINT_LEVELS } from '../levels/mazePaintLevels'

describe('Petdoku levels', () => {
  it('has levels, each with exactly one solution that follows the rules', () => {
    expect(PETDOKU_LEVELS).toHaveLength(LEVEL_COUNTS.petdoku)
    PETDOKU_LEVELS.forEach((lvl, i) => {
      const n = lvl.size
      expect(n).toBe(petdokuSize(i + 1))
      const regions = [...lvl.regions].map(ch => ch.charCodeAt(0) - 48)
      expect(regions).toHaveLength(n * n)
      expect(new Set(regions).size).toBe(n)
      expect(countSolutions(n, regions)).toBe(1)
      expect(new Set(lvl.solution).size).toBe(n)
      expect(new Set(lvl.solution.map((c, r) => regionOf(lvl, r, c))).size).toBe(n)
      for (let r = 1; r < n; r++) expect(Math.abs(lvl.solution[r] - lvl.solution[r - 1])).toBeGreaterThan(1)
    })
  }, 120_000)

  it('levels past 400 can be solved without guessing and are as hard as their tier asks', () => {
    PETDOKU_LEVELS.slice(400).forEach((lvl, i) => {
      const rating = ratePetdoku(lvl.size, [...lvl.regions].map(ch => ch.charCodeAt(0) - 48))
      expect(rating.solved).toBe(true)
      expect(rating.lookaheads).toBeGreaterThanOrEqual(petdokuMinLookaheads(401 + i))
    })
  }, 120_000)

  it('gives one life and no hints from level 401', () => {
    expect(petdokuRules(400)).toEqual({ lives: 3, hints: true })
    expect(petdokuRules(401)).toEqual({ lives: 1, hints: false })
    expect(petdokuRules(800)).toEqual({ lives: 1, hints: false })
  })
})

describe('Pointers levels', () => {
  it('has 50 solvable levels with arrows inside the board and not overlapping', () => {
    expect(POINTERS_LEVELS).toHaveLength(LEVEL_COUNTS.pointers)
    POINTERS_LEVELS.forEach((lvl, li) => {
      // Levels 1-3 predate the rule and were already completed, so they are kept as they were.
      if (li >= 3) for (const a of lvl.arrows) expect(a.cells.length).toBeGreaterThan(1)
      const seen = new Set<number>()
      for (const a of lvl.arrows) {
        for (const [r, c] of a.cells) {
          expect(r >= 0 && r < lvl.rows && c >= 0 && c < lvl.cols).toBe(true)
          expect(seen.has(r * lvl.cols + c)).toBe(false)
          seen.add(r * lvl.cols + c)
        }
      }
      expect(lvl.arrows.length).toBeGreaterThan(2)
      expect(clearOrder(lvl)).not.toBeNull()
    })
  })
})

describe('Maze Paint levels', () => {
  it('has 50 levels whose stored solution paints every open cell', () => {
    expect(MAZE_PAINT_LEVELS).toHaveLength(LEVEL_COUNTS.mazePaint)
    for (const lvl of MAZE_PAINT_LEVELS) {
      expect(lvl.walls[lvl.start]).toBe('0')
      let state = { pos: lvl.start, painted: new Set<number>([lvl.start]) }
      for (const d of lvl.solution as unknown as MazeDir[]) {
        const next = applyMove(lvl, state, d)
        expect(next).not.toBeNull()
        state = next!
      }
      expect(state.painted.size).toBe(openCellCount(lvl))
    }
  })
})

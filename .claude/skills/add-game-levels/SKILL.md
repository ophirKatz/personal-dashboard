---
name: add-game-levels
description: Add more levels to the Petdoku, Pointers and Maze Paint games (or retune their difficulty). Use when asked for more levels, harder levels, or to change level sizes in src/features/games.
allowed-tools: Bash, Read, Edit, Grep, Glob
---

# Add levels to the puzzle games

Levels are **generated, then committed as data**, so every user sees identical levels. Only which
levels a user completed is stored per user (`game_level_progress`, one row per game and level).

| Piece | Where |
|---|---|
| Level count (all games) | `LEVEL_COUNT` in `src/features/games/puzzles/levelMeta.ts` |
| Generators + game rules | `src/features/games/puzzles/{petdoku,pointers,mazePaint}.ts` |
| Generated data (do not hand-edit) | `src/features/games/levels/*Levels.ts` |
| Generator script | `scripts/generate-game-levels.mjs` |
| Checks | `src/features/games/puzzles/puzzles.test.ts` |
| Difficulty labels | `difficultyLabel()` in `levelMeta.ts` |

## Adding levels (e.g. 50 → 100)

1. Raise `LEVEL_COUNT` in `levelMeta.ts`.
2. Regenerate: `node --experimental-strip-types scripts/generate-game-levels.mjs`
   (Node 22; ~1s per level, so about a minute for 50. Generation is deterministic.)
3. `npx vitest run src/features/games` — this is the solvability check (see below). It must pass.
4. `git diff --stat src/features/games/levels` — **levels 1..N must be unchanged**; the diff should
   only append. If old levels changed, a generator or size formula changed; see "Rules" below.
5. Play a couple of the new levels in the browser (CLAUDE.md has the Playwright recipe; the pages
   are `src/pages/{Petdoku,Pointers,MazePaint}.tsx`, routes under `/games/...`).
6. Check `difficultyLabel()` still reads sensibly past the old maximum.

The progress table allows levels 1–1000 (`game_level_progress.level` check), so no migration is needed
until you go past that.

## How solvability is guaranteed and checked

- **Petdoku**: the generator keeps a layout only if a backtracking solver finds *exactly one*
  solution. The test re-counts solutions and checks the stored solution obeys the rules.
- **Pointers**: arrows are placed one at a time, each with a clear path out past only the arrows
  placed before it, so clearing in reverse order works. The test runs `clearOrder` (greedy
  clearing; removing an arrow never blocks another, so this finds an order iff one exists).
- **Maze Paint**: the generator walks the ball around random open floor, then walls off every cell the
  walk missed, so the walk *is* a solution. The test replays the stored `solution` moves and
  requires every open cell to be painted.

These prove a level is *solvable*, not that it is *fun or the right difficulty*. Always look at a
few new levels. Levels can have several solutions (Pointers, Maze Paint); only Petdoku's is unique.

## Rules (what breaks existing levels)

- Level *n* depends only on `n` and the generator. **Do not change** the PRNG (`rng.ts`), seeds,
  or generator logic if you want levels 1..N to stay the same; change them only when retuning on
  purpose, and then say so (completed-level numbers will point at different puzzles).
- Size formulas (`petdokuSize`, `pointersSize`, `mazeSize`) ramp up to level 50 and then stay at
  that maximum (`t` is clamped to 1). Levels past 50 are the same size as 50 with new layouts.
  To make later levels bigger, add a branch for `level > 50` — don't touch the ≤ 50 branches.
  Petdoku tops out at 9×9; bigger needs a check that a unique layout is still found quickly.
- Board sizes: Pointers tops out at 24×34 (the player zooms: pinch/wheel up to 6×); Maze Paint at
  20×28 (a swipe anywhere on the board moves the ball, so the board can be large). Petdoku has no zoom,
  so keep it ≤ 9×9.
- A generator that can't find a level throws (`No ... level found`). Loosen its constraints
  (e.g. coverage or minimum moves) rather than retrying forever.

## Retuning difficulty

Edit the size/density formulas and the generator constants, regenerate everything, and run the
tests. Expect every level to change, so do this deliberately.

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/xiashengwu1995/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/xiashengwu1995/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

# Nonogram solver

A nonogram (paint-by-numbers) solver written from scratch for the make.fun
bounty: https://make.fun/bounty/nonogram-solver-01-run-20261202

`main.ts` (Node 22, no dependencies) answers a whole set of 10 puzzles in
one run, inside the 60-second wall budget. It reads every
`/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt`.

## Method

- **Exact line solving.** Each row and column is solved by a
  forward/backward dynamic program over its clue: a cell is set only when
  every placement consistent with the clue agrees on it. Iterated to a
  fixed point over rows and columns.
- **Probing.** When line solving stalls, every unknown cell is tried both
  ways with propagation: a value that contradicts is ruled out, and cells
  both trials agree on are set.
- **Depth-first search.** If the puzzle is still unsolved, the solver
  branches on the first unknown cell of the line with the fewest unknown
  cells, filled first, and recurses.
- **Deterministic budgets.** All search budgets are counted in line
  analyses, never in wall-clock time, so two runs write the same bytes.
  Each puzzle also has a cap by its size tier, so one hard puzzle cannot
  eat the whole wall budget.

## Local score (practice set, kit grader)

- This entry: **600,000** — instances i001–i006 solved (1,000,000 points
  each), i007–i010 unsolved (0 each). Slowest execution 16.6 s of the
  60 s budget, reproduced byte for byte.
- House baseline `line-guess 1.0.0`: **200,000** — only i001 and i003 solved.

## Run locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

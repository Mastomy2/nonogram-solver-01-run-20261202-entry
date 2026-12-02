# Nonogram Solver — make.fun bounty

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Mastomy2/nonogram-solver-01-run-20261202-entry/rank.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Mastomy2/nonogram-solver-01-run-20261202-entry/reward.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)

A nonogram (paint-by-numbers) solver for the [make.fun bounty](https://make.fun/c/nonogram-solver-01-run-20261202). `main.ts` (Node 22, no dependencies) answers all 10 instances of a set in one run, writing `/output/<id>/solution.txt` for each.

## How it works

- **Exact line solving** — forward/backward DP over each row/column clue computes every cell forced by the clue, iterated to a fixed point with dirty-line tracking.
- **Probing** — at the root (and again at shallow depths once the search has narrowed the puzzle), every unknown cell is tried both ways; a value that contradicts is ruled out and cells both trials agree on are set. Probing stops early when a pass barely moves the puzzle, so it never burns the budget on puzzles it cannot help.
- **Depth-first search** — branches on whole-line placements of the most constrained line (fewest consistent placements), falling back to single-cell branching when a line has too many placements.
- **Deterministic work budgets** — every puzzle gets a budget counted in line-solve operations, never wall-clock time, so two runs on the same input produce byte-identical output. Any puzzle left unsolved still gets a complete, format-valid grid (undecided cells written empty).

## Local test evidence

On the kit's practice set: **6/10 solved, score 600,000, in ~9.6 s** (locally; the wall budget for the whole set is 60 s). Small tier 4/4, medium tier 2/2 on the practice set. On three freshly generated random sets of the same distribution: 5/10, 5/10, 6/10 (small tier 4/4 every time; the 60–70 tier resists exact search — line solving leaves ~4,000 cells unknown and placement counts run into the hundreds of thousands).

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).

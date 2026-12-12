# Twine solver

A self-contained solver for **any** Twine-style board (merge equal neighbours down to one tile): one from this site, or one you type in from any other version of the game. It works as a library, a command-line tool, and a benchmark of four search strategies, each adding one idea to the last.

```bash
npm run solve:twine -- sumbreak/solver/example.txt             # the game's solver
npm run solve:twine -- sumbreak/solver/example.txt --compare   # every strategy, timed
cat my-board.txt | npm run solve:twine -- -                     # from stdin
npm run bench:twine                                             # the table below
```

```ts
import { parseBoard, solveBoard, formatMoves } from './sumbreak/solver/index.ts';
const board = parseBoard(text);
const res = solveBoard(board, { strategy: 'canonical' });
if (res.solvable) console.log(formatMoves(board, res.moves!));
```

## Board format

A square grid (2×2 to 8×8), one line per row, cells separated by spaces. Lines starting with `#` are comments.

| Token | Meaning |
| --- | --- |
| `.` | empty square |
| `16` | number tile |
| `+3` | wildcard: adds 3 |
| `x2` or `×2` | wildcard: multiplies by 2 |

```
8  16 16 8
4  16 16 4
2  x2 x2 2
1  1  1  1
```

The answer is printed as a numbered list of merges:

```
 1. 16 at row 1, column 2 right into 16
 2. 1 at row 4, column 2 left into 1
 ...
15. 128 at row 2, column 3 down into x2
```

## The strategies

A position with **T** tiles needs exactly T − 1 more merges, so every search has depth T − 1. Each tile has up to 4 neighbours and each pair can merge in two directions, so there are **b ≤ 4T** legal merges per position.

| Strategy | Adds | Time | Space |
| --- | --- | --- | --- |
| `brute` | Depth-first search over every legal merge. | O(b<sup>T</sup>): the same position is reached by many orders and re-solved each time | O(T) |
| `memo` | A table of positions already known to be dead, so each position is expanded at most once. | O(S·b·T) for S distinct reachable positions, still exponential in T | O(S·T) |
| `pruned` | Two exact prunes, each checked in O(T²) per position: **(1)** tiles split by a gap can never meet again (connectivity), and **(2)** the smallest tiles must be pairable *right now* (a matching on the grid). | O(S′·(b·T + T²)), where S′ ≪ S on most boards | O(S′·T) |
| `canonical` | Only branch on the partner (and direction) of the **most constrained smallest tile**. That is at most 8 branches and usually 2. | O(8<sup>T</sup>) in theory; in practice a few dozen to a few hundred positions | O(visited·T) |

### Why `pruned` and `canonical` are exact

- **Gaps are permanent.** An empty square is never refilled, and a tile only ever moves by merging into a neighbour. Two groups of tiles with no orthogonal path between them can never interact, so a board split into two groups can't end as one tile.
- **The smallest tiles are stuck.** Let *m* be the smallest number on the board. Every merge from now on creates a value larger than *m* (`a + a`, `a + k` or `a × k` with k ≥ 2), so no new *m* ever appears and the *m*-tiles never move. Each must therefore merge with a tile adjacent to it **now**: another *m* or a wildcard. That needs a matching covering every *m*-tile. The grid is bipartite (a checkerboard), and a matching covering a set exists exactly when one covers its black part and one covers its white part, so two small augmenting-path searches decide it.
- **Those merges can go first.** In any solution, the merge that uses a given *m*-tile can be moved to the front. Neither tile is touched before then, and no other merge involves their squares. So searching only the partners of one *m*-tile, the most constrained one, never misses a solution.

The test suite checks all four strategies against each other on 200 random boards, and the game's engine tests check `canonical` against plain brute force on 600 more.

## Measured

`npm run bench:twine` on generated boards (all solvable by construction), with a budget of 1 million positions. A strategy that runs out counts as not finished, and its time is then a lower bound.

| Board | Strategy | Median ms | Worst ms | Median nodes | Finished |
| --- | --- | ---: | ---: | ---: | ---: |
| 3×3 medium | brute | 0.1 | 0.2 | 39 | 6/6 |
| 3×3 medium | memo | 0.1 | 0.1 | 35 | 6/6 |
| 3×3 medium | pruned | 0.1 | 0.1 | 14 | 6/6 |
| 3×3 medium | canonical | 0.0 | 0.4 | 11 | 6/6 |
| 4×4 medium | brute | 23.0 | 170.8 | 111056 | 4/6 |
| 4×4 medium | memo | 2.7 | 60.7 | 4030 | 6/6 |
| 4×4 medium | pruned | 1.0 | 13.1 | 888 | 6/6 |
| 4×4 medium | canonical | 0.1 | 0.1 | 40 | 6/6 |
| 4×4 hard + wild | brute | 287.2 | 292.0 | 1000001 | 1/6 |
| 4×4 hard + wild | memo | 175.8 | 241.5 | 198138 | 6/6 |
| 4×4 hard + wild | pruned | 36.6 | 60.4 | 29181 | 6/6 |
| 4×4 hard + wild | canonical | 0.1 | 0.2 | 47 | 6/6 |
| 5×5 hard | brute | 379.4 | 417.3 | 1000001 | 1/6 |
| 5×5 hard | memo | 1182.4 | 1197.3 | 1000001 | 1/6 |
| 5×5 hard | pruned | 1583.0 | 1775.1 | 911802 | 4/6 |
| 5×5 hard | canonical | 0.7 | 1.2 | 190 | 6/6 |
| 6×6 hard + wild | brute | 606.8 | 670.0 | 1000001 | 0/6 |
| 6×6 hard + wild | memo | 1504.5 | 1531.2 | 1000001 | 0/6 |
| 6×6 hard + wild | pruned | 2183.9 | 2301.2 | 1000001 | 0/6 |
| 6×6 hard + wild | canonical | 0.9 | 2.2 | 201 | 6/6 |

### What the numbers say

- **Memoisation** turns 4×4 from "sometimes out of budget" into milliseconds, because many merge orders reach the same position.
- **The prunes alone** cut positions another 4–7×, but on 5×5 and 6×6 boards their per-position cost outweighs the saving. On their own they are not enough.
- **Canonical ordering** is what makes the problem easy. It shrinks the search by four to five orders of magnitude, finishing every 6×6 board in about 2 ms where every other strategy runs out of budget. It is what powers the game's Hint, Last good move, Solve and difficulty grading.

## Files

```
format.ts       board text format (parse / format / list moves)
index.ts        solveBoard() and the four strategies
cli.ts          command-line tool
bench.ts        the benchmark above
example.txt     a sample board
solver.test.ts  format round-trips, strategy agreement, CLI
```

# Quiltwork solver

A self-contained solver for **any** Quiltwork-style board: one from this site, or one you type in from any other version of the game. It works as a library, a command-line tool, and a benchmark of four search strategies.

```bash
npm run solve:quiltwork -- patches/solver/example.txt            # Dancing Links (default)
npm run solve:quiltwork -- patches/solver/example.txt --compare  # every strategy, timed
cat my-board.txt | npm run solve:quiltwork -- -                   # from stdin
npm run bench:quiltwork                                           # the tables below
```

```ts
import { parseBoard, solveBoard, formatSolution } from './patches/solver/index.ts';
const board = parseBoard(text);
const res = solveBoard(board, { strategy: 'dlx', limit: 2 });   // limit 2 proves uniqueness
console.log(res.count, formatSolution(board, res.solution!));
```

## Board format

One line per row, cells separated by spaces. Lines starting with `#` are comments.

| Token | Meaning |
| --- | --- |
| `.` | empty square |
| `6` | clue showing only its area |
| `6w` | area and shape: `s` square, `t` tall, `w` wide, `a` any shape |
| `w` | clue showing only its shape |
| `?` | clue showing nothing |

```
3  .  .  .  3  .
.  .  .  .  .  .
.  .  .  .  .  .
.  8t .  .  9s .
3t 5w .  .  .  .
.  .  2w .  .  w
```

The answer is printed as one letter per patch:

```
A C C B B B
A C C D D D
A C C D D D
E C C D D D
E F F F F F
E G G H H H
```

## The strategies

All four start from the same **placements**: for each clue, every rectangle (or, for an any-shape clue, every connected shape) that matches what the clue shows and covers no other clue. Solving is then *exact cover*: choose one placement per clue so every square is covered exactly once. Exact cover is NP-complete in general, so all exact methods are exponential in the worst case. What differs is how much of the tree they visit and what each step costs.

Notation: **N** squares, **K** clues, **P** placements in total, **b** placements per square, **a** patch area, **W** = ⌈N/32⌉ machine words per bitmask.

| Strategy | Idea | Time per node | Search tree | Space |
| --- | --- | --- | --- | --- |
| `naive` | Fill the first empty square in reading order, try every placement that covers it, backtrack on overlap. | O(b·a) | O(b<sup>K</sup>) worst; no ordering, so early mistakes are found late | O(N + K) |
| `mrv` | Exact cover, always branching on the square with the **fewest** remaining placements. A square with none ends the branch at once. Overlap tests use bitmasks. | O(N·b·W) to pick the square | same worst case, typically tiny, because forced squares go first | O(P·W) |
| `dlx` | Knuth's **Algorithm X with Dancing Links**. Squares *and* clues are columns, placements are rows. Covering a column unlinks every conflicting row; uncovering is the same pointer moves in reverse. | proportional to the rows it removes, not the board size | like `mrv` (fewest-rows column first), often slightly fewer nodes | O(P·a) linked nodes |
| `logic` | Human-style deductions: one fit, only reach, lookahead (starve / strand), trial by contradiction, guess as a last resort. | polynomial per deduction round | one step per placed patch when no guess is needed (996 of 1000 generated boards) | O(P) |

Building the placements costs O(K·R²·C²) for rectangles: every size and position, with an O(1) prefix-sum check that the rectangle holds exactly one clue. For an any-shape clue it is O(polyominoes of size a), about 4.06<sup>a</sup>, enumerated once with Redelmeier's method.

## Measured

`npm run bench:quiltwork` on generated boards, which are unique by construction. "Finished" means the strategy proved the solution unique within 2 million nodes.

| Board | Strategy | Median ms | Worst ms | Median nodes | Finished |
| --- | --- | ---: | ---: | ---: | ---: |
| 5×5 easy | naive | 0.0 | 0.3 | 7 | 10/10 |
| 5×5 easy | mrv | 0.0 | 0.6 | 7 | 10/10 |
| 5×5 easy | dlx | 0.0 | 0.5 | 6 | 10/10 |
| 5×5 easy | logic | 0.1 | 0.9 | 6 | 10/10 |
| 7×7 medium | naive | 0.1 | 3.2 | 33 | 10/10 |
| 7×7 medium | mrv | 0.1 | 0.2 | 11 | 10/10 |
| 7×7 medium | dlx | 0.2 | 0.6 | 10 | 10/10 |
| 7×7 medium | logic | 0.3 | 0.6 | 10 | 10/10 |
| 7×7 hard + bent | naive | 0.6 | 18.8 | 340 | 10/10 |
| 7×7 hard + bent | mrv | 0.6 | 4.4 | 43 | 10/10 |
| 7×7 hard + bent | dlx | 0.7 | 19.9 | 40 | 10/10 |
| 7×7 hard + bent | logic | 2.4 | 8.8 | 9 | 10/10 |
| 10×10 hard | naive | 0.5 | 4.3 | 1009 | 10/10 |
| 10×10 hard | mrv | 0.2 | 0.4 | 34 | 10/10 |
| 10×10 hard | dlx | 0.3 | 0.6 | 30 | 10/10 |
| 10×10 hard | logic | 0.4 | 3.6 | 20 | 10/10 |
| 10×10 hard + bent | naive | 12.2 | 61.1 | 15917 | 10/10 |
| 10×10 hard + bent | mrv | 3.3 | 4.5 | 144 | 10/10 |
| 10×10 hard + bent | dlx | 3.4 | 11.4 | 125 | 10/10 |
| 10×10 hard + bent | logic | 6.7 | 23.7 | 19 | 10/10 |
| 12×12 hard + bent | naive | 13.7 | 307.4 | 13318 | 8/8 |
| 12×12 hard + bent | mrv | 2.7 | 26.6 | 157 | 8/8 |
| 12×12 hard + bent | dlx | 2.3 | 31.2 | 146 | 8/8 |
| 12×12 hard + bent | logic | 5.2 | 39.1 | 26 | 8/8 |
| 14×14 hard | naive | 3.8 | 67.4 | 13418 | 8/8 |
| 14×14 hard | mrv | 0.8 | 2.2 | 112 | 8/8 |
| 14×14 hard | dlx | 0.7 | 1.3 | 103 | 8/8 |
| 14×14 hard | logic | 2.4 | 6.9 | 36 | 8/8 |

**Exhaustive counting**, where the clues show nothing so nothing can be pruned early (counting up to 1000 solutions):

| Stress: count up to 1000 solutions, clues hidden | Strategy | Median ms | Median nodes | Solutions |
| --- | --- | ---: | ---: | ---: |
| 5×5 | naive | 0.6 | 4671 | 332 |
| 5×5 | mrv | 0.4 | 1259 | 332 |
| 5×5 | dlx | 0.8 | 927 | 332 |
| 6×6 | naive | 1.8 | 9645 | 1000 |
| 6×6 | mrv | 2.6 | 4255 | 1000 |
| 6×6 | dlx | 4.2 | 3249 | 1000 |

### What the numbers say

- On real puzzles, **`mrv` and `dlx` visit far fewer nodes than `naive`**: about 3–8× on 5×5 to 7×7 boards, and 30–160× on 10×10 to 14×14 boards. The gap grows with board size and bent patches. Their times are close: DLX visits slightly fewer nodes, while `mrv`'s bitmask steps are cheaper.
- When the whole tree must be walked (counting), **node count and time disagree**. DLX visits the fewest nodes, but each node does linked-list bookkeeping, so on these small boards the dumb loop is about as fast. DLX pulls ahead as boards and placement lists grow, which is why it is the default here.
- **`logic`** takes the fewest steps, about one per patch, because it only places what it can prove. Each step costs more, so it is the slowest per board. Its value is that every step can be explained, which is what Quiltwork's Hint and Solve show.

## Files

```
format.ts       board text format (parse / format / draw a solution)
index.ts        solveBoard() and the four strategies, incl. a standalone algorithmX()
cli.ts          command-line tool
bench.ts        the benchmark above
example.txt     a sample board
solver.test.ts  format round-trips, strategy agreement, CLI
```

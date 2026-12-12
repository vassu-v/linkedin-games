# Twine

A number-merging logic puzzle. Merge the whole board down to a single tile.

Part of [Puzzle Loom](../README.md). Play it at
**[puzzle-loom.vercel.app/sumbreak/](https://puzzle-loom.vercel.app/sumbreak/)**, or locally from the repo root
with `npm install && npm run dev` (then open `http://localhost:4173/sumbreak/`).

<img src="../docs/twine.png" width="380" alt="A Twine board in play: a selected 8 with its legal targets ringed in green" />

## How to play

- **Drag** a tile onto a neighbour with the same number, up, down, left or right. You can also tap one tile and then the other.
- The two merge into their sum **on the square you dropped onto**. The square you came from is empty for good. Nothing slides in and nothing spawns.
- Different numbers never merge, and diagonals don't count.
- **Wildcards** (`+1`, `+3`, `+5`, `×2`, `×3`, `×4`) change the number they meet, in either direction, and are then used up. Two wildcards can't merge.
- You win when one tile is left. An n×n board always takes exactly n² − 1 merges.
- Direction matters. In a row `4 4 8`, merge the left 4 into the middle one and the new 8 lands next to the other 8. Merge it the other way and a gap separates the two 8s. Gaps can never be crossed.
- **No more merges** appears when tiles are left but none can merge. The stranded tiles are crossed out. **Last good move** rewinds to the most recent position that can still be finished.
- **Hint** gives the next merge on a verified solution from the *current* board. If the board can no longer be finished, it says so and offers Last good move.
- **Solve** (tap twice) lets the solver finish the board from wherever you are, one merge at a time, saying why each merge is the right one. If your position is already lost, it first rewinds to the last one that can be finished. **Skip** jumps to the end. A solver finish doesn't count toward your stats.
- Keyboard: arrows move, <kbd>Enter</kbd> or <kbd>Space</kbd> picks and merges, <kbd>Esc</kbd> cancels, <kbd>Backspace</kbd> undoes.

**Settings:** 3×3 to 6×6 boards, Easy / Medium / Hard, wildcards (off, few, many), and numbers (powers of two, or mixed values such as 3, 6 and 12). Seeds look like `4MW-K3F9QZ` (size, difficulty, `W`/`WW` for wildcards, `X` for mixed numbers) and live in the URL, so a link reproduces a board.

## How the generator guarantees a solvable board

The generator works backwards from the answer.

1. **Start** with one tile on an empty board. Its value depends on the size and difficulty, and it is large enough that every square can end up holding at least a 1.
2. **Split** an occupied tile next to an empty square into two tiles that could have merged into it: `32 → 16 + 16`, or `31 + (+1)`, or `16 + (×2)`. One part stays and the other moves into the empty neighbour. Repeat until the board is full.
3. Every split is a legal merge played in reverse, so **the board can always be finished**, and the splits replayed in reverse order are a stored solution.

A few guards keep the fill from jamming:
- Wildcards are placed late and only where the leftover number can still be split.
- A multiplier split is only allowed if enough value remains on the board to fill the remaining squares.
- If a seed keeps jamming, later attempts start with a bigger total.

## How difficulty is graded

Random play almost always strands a tile, so random win rates can't tell boards apart. Instead, the grader walks the solution and, at every step, counts the legal merges that would **already make the board impossible**. These are the tempting dead ends.

The share of such moves is the board's **trap rate**. Each difficulty has a band of trap rates per board size, because bigger boards are naturally more treacherous. Wildcard modes sit a little higher, because wildcards add traps of their own. The generator makes candidate boards from the seed until one lands in the band.

Each board also records:
- the number of distinct solutions (counted up to the order of independent merges, capped at 200)
- the dead-end count
- how many first moves are already traps

## The solver

Grading and hints need fast, exact answers to "can this board still be finished?". Two facts about the rules make that cheap:

- **Gaps are permanent.** Tiles that end up in separate groups can never meet again, so a split board is lost.
- **The smallest tiles can't move or grow** except by merging with an adjacent equal tile or an adjacent wildcard, because every number created later is bigger than they are. So:
  - The smallest tiles must be perfectly pairable *right now*. This is an exact matching check on the checkerboard-bipartite grid.
  - Their merges can always be moved to the front of any solution. The search only branches on the partner of the most constrained smallest tile.

Neither shortcut loses completeness.

The **Solve** button plays the solver's line, and `explainMove` turns each step into a sentence from the same facts. A step is either a forced pair ("the 4 at row 2, column 1 has only one tile it can ever merge with") or the smallest tiles pairing up because nothing else can ever match them. When the opposite direction would strand a tile, the explanation says so too. A test checks the fast solver against plain brute force on 600 random boards and 40 mid-game positions. A 6×6 board is generated and graded in about 0.1–0.4 s.

## Tests

Run these from the repo root:

```bash
npm test            # typecheck + every unit test + every e2e spec
npm run test:unit   # includes tests/engine.test.ts
npm run test:e2e    # includes tests/game.spec.ts
```

- `tests/engine.test.ts`
  - **Rules:** merges, wildcards, the error messages, row wrap-around, dead and stranded tiles.
  - **Solver:** a hand-made 3×3 board, the stranded-tiles board, the `4 4 8` direction trap, the matching check, and brute-force cross-checks.
  - **1000-seed property sweep** across every size, difficulty, wildcard mode and number flavour:
    - (a) the board starts full
    - (b) the solver finds a solution
    - (c) the stored solution replays through the real move rules to one tile
    - (d) the final tile equals the start value
    - (e) grading is exact and in band
    - (f) the same seed gives the same board
    - (g) the wildcard count stays within the mode's limit
  - Harder settings measurably have more traps.
- `tests/game.spec.ts` (Playwright, real mouse, keyboard and touch):
  - (1) the board renders full
  - (2) a merge puts the sum on the destination and empties the source
  - (3) unequal and diagonal moves are refused
  - (4) `+k` and `×k` merges work, and wildcard onto wildcard is refused
  - (5) full stored solutions are played to the win screen and the timer stops
  - (6) a forced dead end shows "No more merges", and Last good move gives a solvable board
  - (7) Undo restores the board exactly, and Hint's move keeps the board solvable
  - (8) New puzzle gives a new board, and its seed replays it
  - (9) size, difficulty, wildcard and number settings regenerate valid boards
  - Also: tap-tap, keyboard play, persistence, and touch on a phone.

## Files

```
index.html       markup + modals
style.css        buttons-on-linen look
src/engine.ts    moves, reverse-split generator, solver + explanations, grading, seeds
src/app.ts       rendering, drag / tap / keyboard input, hints, dead ends, stats
preview.ts       homepage card art (a real generated board as SVG)
tests/           engine.test.ts (node:test), game.spec.ts (Playwright)
```

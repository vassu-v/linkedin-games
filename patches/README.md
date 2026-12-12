# Quiltwork

A patch-cutting logic puzzle in the Shikaku family. Cut the quilt into
patches so that every square is in exactly one patch and every patch holds
exactly one clue.

No build step, no dependencies. Open `index.html` directly (it works from
`file://` and offline), or serve the folder:

```bash
npx http-server -p 8080 .     # or: python3 -m http.server 8080
```

## How to play

- **Drag** across squares to draw a rectangular patch. **Tap** a patch to remove it.
- The **number** on a clue is the patch's area.
- The **shape** icon fixes its proportions: ■ square · ▮ tall (height > width) ·
  ▬ wide (width > height) · ▙ any shape.
- **Any-shape** patches (freeform mode) can bend. Start the drag *on the clue* and
  paint square by square. Painting stops at the clue's size.
- Some clues hide the number, the shape, or both (shown as **?**). Hidden-shape
  clues are still rectangles.
- While you drag, a live label shows `w × h = area`. It turns red for zero clues,
  two or more clues, or an overlap, and shows ✓ when the shape satisfies what
  the clue shows. A placed patch that breaks its visible clue gets red
  stitching. Nothing is penalised.
- **Hint** first flags a placed patch that is not in the solution. If there is
  none, it asks the logic solver for the next patch you can be *sure* of,
  outlines it, and explains why (for example, "The square at row 6, column 5
  can only be reached by the 6 wide clue…").
- **Solve** (tap twice) lifts any wrong patches, then the logic solver finishes
  the board one patch at a time and explains each step. Tap **Skip** to jump to
  the end. It finishes with a difficulty rating. A solver finish does not count
  toward your stats.
- **Undo** reverses adds, removals and Clear. **Clear** empties the board.
- The timer starts on your first move, pauses while the tab is hidden, and stops on a win.

### On demand, seeds and settings

- **New puzzle** makes a fresh verified board instantly. There is no daily lock.
- Each board has a **seed** such as `7M-K3F9QZ` (size, difficulty, `F` for
  freeform, then a token). Click the seed chip to copy it. The seed is also put
  in the URL (`index.html#7M-K3F9QZ`). Paste a seed in *Settings → Play a seed*
  to replay the exact board.
- Settings: board size 5×5 / 6×6 / 7×7 / 8×8 / 10×10, Easy / Medium / Hard, any-shape
  patches, timer visibility, no-hint mode, sound.
- Stats (solved count, average time, no-hint wins, best time per size and
  difficulty) and in-progress boards are saved in `localStorage`. Reloading
  resumes the board you were on.

## How the generator guarantees a unique solution

The generator works backwards (`src/engine.js`, fully seeded with xmur3 and mulberry32):

1. **Cut first.** Recursive guillotine splits divide the grid into rectangles
   of area ≥ 2, sized by board (about one patch per 5–7 cells, max 8–16 cells).
   That cut *is* the solution.
2. **Freeform (optional).** Neighbouring rectangles are merged into L, T, S or Z
   polyominoes of up to 7 cells. The partition stays exact.
3. **Describe.** One clue goes on a random cell of each patch, with
   `area = cells` and a badge from the bounding box (square, tall or wide), or `free`.
4. **Verify.** An exact solver plays the puzzle from scratch. For each clue it
   lists every legal placement that matches the clue's *visible* info and
   contains no other clue: every matching rectangle, or every connected shape
   for freeform clues (Redelmeier enumeration). It then exact-covers the grid
   with bitmask placements, branching on the most constrained cell, and stops
   at 2 solutions. Only boards with exactly 1 solution are kept. Otherwise the
   next attempt of the same seeded stream is tried.
5. **Hide.** For Medium and Hard, clue fields are hidden one at a time in a
   random order. A hide is kept only if the solver still finds exactly one
   solution. Easy hides nothing. Medium hides one field on about 40% of clues.
   Hard hides more, and about 15% of clues hide both. Freeform clues always
   stay fully shown.

Because the win check uses the same rule (`satisfiesVisible`) as the solver,
any valid partition you find is *the* solution.

## The logic solver (`src/logic.js`)

The exact solver above only counts solutions. The logic solver solves the way
a person does: it is sure of each move before making it. For each clue it keeps
the set of placements that are still possible, then narrows them with
deductions, cheapest first:

| Rule | Idea |
| --- | --- |
| **One fit** | A clue has exactly one placement left, so place it. |
| **Only reach** | A square only one clue can still cover belongs to that clue. Drop that clue's placements that miss it. |
| **Lookahead** | Drop a placement if it would leave another clue with no room (*starve*) or strand a square no patch can reach (*strand*). |
| **Trial** | For the most constrained clue, try each option, follow the logic, and drop options that lead to a contradiction. |
| **Guess** | The last resort: commit to an option and backtrack if it fails. |

Every placement comes out as a step `{clue, cells, rule}` with an English
explanation (`QuiltLogic.explain`). The hardest rule a board needs gives its
rating: Gentle, Tricky, Clever, Fiendish, or Needs a guess. The rating appears
on the win screen and after Solve. In a 1000-board sweep, 996 boards were solved
by pure deduction, at an average of under 1 ms per board.

```js
const res = QuiltLogic.logicalSolve(rows, cols, clues, { given: placedPatches });
res.steps      // [{ clue, cells, rule: 'single'|'squeeze'|'reach'|'starve'|'strand'|'trial'|'guess' }]
res.rating     // 'Tricky'
QuiltLogic.nextStep(rows, cols, clues, placedPatches)   // used by Hint
```

## Tests

```bash
npm test          # engine + logic solver + e2e
```

- `tests/engine.test.js`: plain Node asserts.
  - Solver unit tests: a hand-made 4×4 puzzle, an ambiguous puzzle (2+
    solutions), an unsolvable one, freeform shapes, and polyomino counts.
  - **1000-seed property sweep** across every size, difficulty and freeform
    setting: areas sum to the grid, exact cover, one clue per patch, clues
    match patches, a unique solution equal to the stored one, and determinism
    per seed.
- `tests/solver.test.js`: logic-solver tests.
  - Hand-made, impossible and ambiguous boards, plus wording checks for the
    explanations.
  - **1000 generated boards** are solved step by step. Each must match the
    stored solution, every step must be legal (no overlap, clue satisfied, one
    step per clue), and Easy boards must need no guessing.
  - Solving resumes correctly from partially solved positions (the Hint path).
- `tests/e2e.test.js`: Playwright (the `playwright` library, Chromium)
  against the served page, using real mouse and touch input.
  - Board render and counts.
  - Valid drag commits.
  - Two-clue, zero-clue and overlap drags are rejected.
  - The live dimension label.
  - Tap to remove.
  - The full solution played via pointer events on 7×7 medium, 6×6
    hard + freeform and 10×10 hard: the win modal appears and the timer stops.
  - Hint, Undo and Clear.
  - Size and difficulty switching regenerates verified boards.
  - New Puzzle, then replay by seed.
  - Freeform painting.
  - Reload persistence, no-hint mode, stats.
  - Explained Hint.
  - Solve: arm then run, wrong patches lifted, step counter, Skip, final board
    equals the solution, no stats or win modal, timer stopped, state kept after
    a reload.
  - New puzzle mid-solve cancels it.
  - Touch drag and tap on an emulated iPhone.

## Files

```
index.html            markup + modals
style.css             the look (fabric palette, stitched patches)
src/engine.js         RNG, generator, exact solver (shared by the game and the tests)
src/logic.js          step-by-step logic solver + explanations (Hint, Solve, ratings)
src/app.js            rendering, input, timer, hints, stats, persistence, audio
assets/fonts/         Nunito (SIL OFL 1.1), bundled for offline use
tests/                engine + e2e tests
```

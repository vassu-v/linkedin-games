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
  none, it outlines one correct patch. **Undo** reverses adds, removals and
  Clear. **Clear** empties the board.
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

## Tests

```bash
npm test          # = node tests/engine.test.js && node tests/e2e.test.js
```

- `tests/engine.test.js`: plain Node asserts.
  - Solver unit tests: a hand-made 4×4 puzzle, an ambiguous puzzle (2+
    solutions), an unsolvable one, freeform shapes, and polyomino counts.
  - **1000-seed property sweep** across every size, difficulty and freeform
    setting: areas sum to the grid, exact cover, one clue per patch, clues
    match patches, a unique solution equal to the stored one, and determinism
    per seed.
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
  - Touch drag and tap on an emulated iPhone.

## Files

```
index.html            markup + modals
style.css             the look (fabric palette, stitched patches)
src/engine.js         RNG, generator, solver (shared by the game and the tests)
src/app.js            rendering, input, timer, hints, stats, persistence, audio
assets/fonts/         Nunito (SIL OFL 1.1), bundled for offline use
tests/                engine + e2e tests
```

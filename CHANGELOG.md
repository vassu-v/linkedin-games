# Changelog

All notable changes to Puzzle Loom. Versions are git tags.

## v1.0.0

- Lint with ESLint (TypeScript rules) in `npm test` and CI.
- Search and social tags on every page, a share image per game, a sitemap built from the game registry.
- Removed unused styles and leftovers. Added `.editorconfig`, `.nvmrc` and this changelog.

## v0.5.0

- **Twine**, a number-merging puzzle: drag equal neighbours together until one tile is left.
  - Boards are generated backwards from a single tile, so every one can be finished.
  - An exact solver grades difficulty by counting tempting dead ends.
  - Drag, tap and keyboard play, hints, and Last good move.
- Homepage rewritten as a plain, numbered list of games, with no template filler.
- README redesigned with a banner and a game showcase. Each game has its own README.

## v0.4.0

- Quiltwork: draw over existing patches (covered squares move into the new patch), and resize patches live by dragging an edge or corner.
- Full user-journey end-to-end tests on desktop and on a phone.

## v0.3.0

- Moved to strict TypeScript with an esbuild build.
- Puzzle Loom homepage driven by a game registry.
- Playwright Test suite, Vercel deployment, GitHub Actions CI, and end-to-end tests against each production deploy.

## v0.2.0

- Step-by-step logic solver for Quiltwork. Hints explain the next forced patch, and Solve finishes the board one explained step at a time.
- Difficulty ratings.

## v0.1.0

- Quiltwork, a patch-cutting logic puzzle.
  - Seeded generator with a uniqueness check.
  - 5×5 to 10×10 boards, three difficulties, optional bent patches.
  - Seeds, stats and saved progress.

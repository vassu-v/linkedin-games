# Changelog

All notable changes to Puzzle Loom. Versions are git tags.

## v1.9.0

- Dark mode on every page. It follows the system setting, and a toggle (homepage menu, game settings, solver page) saves a choice that every page applies before it first paints.
  - The fabric patches and number tiles are dimmed in the dark theme so they don't glare, and keep dark text on them.
  - `theme-color` comes in a light and a dark version, and follows a saved choice.
  - Every axe check now runs in both themes, so contrast is tested in dark too.
- Screenshot tests compare six key states (homepage, both games, Quiltwork settings, Twine help, the solver) in light and dark with committed baselines, allowing 1% of pixels to differ. An **Update screenshots** workflow renders the Linux baselines CI uses.

## v1.8.0

- The two games now share their common UI code instead of keeping two copies. Nothing a player sees changes.
  - `shared/ui.ts`: DOM helpers, storage, toast, clipboard copy, the clock, stats bookkeeping, the sound synth and the two-tap Solve button.
  - `shared/modal.ts` and `shared/announce.ts` (from v1.7.0) for modals and screen-reader announcements.
  - `shared/base.css`: the 101 style rules both games had word for word. Each game's own stylesheet is less than half its old size.
- Unit tests for the shared helpers. The existing browser suite passed unchanged, and screenshots of eight game states were identical before and after.

## v1.7.0

- Accessibility pass, checked by axe-core (WCAG 2.2 A and AA) on the homepage, the 404 page, the solver page and each game: fresh board, mid-game, help, settings, stats and the win sheet.
  - Closed modals are inert, so screen readers and the Tab key skip them. An open modal keeps focus inside, closes on Escape and gives focus back to the button that opened it.
  - Merges, placed patches and removed patches are announced to screen readers. The progress line is a live region, and every Quiltwork square says whether it holds a clue and which patch covers it.
  - The game status bar is a labelled region, and light grey notes are dark enough to read.
- A browser test checks that reduced motion switches off every animation and transition on every page.

## v1.6.0

- `npm run test:quick` runs the whole suite with the generator sweeps cut to 150 seeds (about 20 s of unit tests instead of 3 minutes). The sweeps read a `SEEDS` variable; CI keeps 1000.
- Lighthouse CI audits the homepage, both games and the solver page on every push. The build fails if performance, accessibility, best practices or SEO drops below 95. Installability is checked by asking Chrome directly, since Lighthouse no longer has a PWA category.
- Fixes found by the audit:
  - The modal backdrop blur cost about 2 s of main-thread time on phones when the help sheet opens on a first visit. It is now a plain tint.
  - Board grids now group their cells into rows, as screen readers expect.
  - The wildcard examples in the Twine help text have enough contrast.

## v1.5.0

- Boards are generated in a module worker, so the page stays responsive while a slow board is made (a few 6×6 Twine boards take about 3 s, a few 10×10 Quiltwork boards over 1 s).
  - Same board for the same seed as before; the "Weaving…" and stitching overlays stay.
  - If workers are unavailable or the worker fails, generation falls back to the main thread.
  - When several boards are asked for quickly, only the last one is shown.
- Tests: browser checks that input keeps working while a slow board generates, the no-worker fallback and the request race; unit tests for the worker helper.

## v1.4.0

- A **Solver** page at `/solver/`, linked from the homepage.
  - Type a Quiltwork or Twine board in the text formats from the solver READMEs, or click squares to fill it in.
  - It reports one solution, several or none, and draws the solution on the board.
  - A strategy picker runs any of the solver library's strategies and shows its time and node count.
  - Twine solutions play back merge by merge, with the game solver's reason for each merge.
  - The board and strategy live in the URL hash, so a link opens the same board, solved.
  - Precached, so it works offline.
- The build reads a small `TOOLS` list next to the game registry for pages that are not games.
- Production now deploys from `main`, which is also the default branch.

## v1.3.0

- Installable Progressive Web App for desktop (Chrome, Edge) and Android, plus Add to Home Screen on iOS.
  - Manifest with standard, maskable and Apple icons, and shortcuts to each game.
  - An **Install app** control that appears when the browser offers installation.
- A service worker generated at build time precaches every page and asset, versioned by a content hash.
  - The whole site works offline after one visit.
  - Pages are network-first, so updates still arrive.
- Browser tests for the manifest, the icons, the install control, and real offline play.

## v1.2.0

- Standalone solver libraries in `patches/solver/` and `sumbreak/solver/`.
  - Solve any board typed in a plain text format, from a command-line tool or as a library.
  - Several strategies each: Quiltwork has naive, MRV exact cover, Dancing Links and human logic; Twine has brute force, memo, pruned and canonical.
  - Benchmarks, plus a README per solver covering time and space complexity and the proofs behind the pruning rules.
  - Tests check that every strategy gives the same answers.

## v1.1.0

- Twine gets the solver as a feature: **Solve** (tap twice) finishes the board from the current position, one merge at a time. Each step is explained in plain words: a forced pair, the smallest tiles pairing up, or a direction that would strand a tile. A lost position is rewound first. Skip jumps to the end, and solver finishes don't count toward stats.
- `explainMove` in the Twine engine, with unit tests, and browser tests for the Solve flow.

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

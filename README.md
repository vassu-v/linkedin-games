<div align="center">

<img src="site/assets/favicon.svg" width="72" alt="" />

# Puzzle Loom

**Small, fair logic puzzles you can finish over a coffee.**

Every board is generated on demand, checked by a solver to have exactly one solution, and playable offline.

[**▶ Play now: puzzle-loom.vercel.app**](https://puzzle-loom.vercel.app)

[![CI](https://github.com/vassu-v/linkedin-games/actions/workflows/ci.yml/badge.svg)](https://github.com/vassu-v/linkedin-games/actions/workflows/ci.yml)
[![Production E2E](https://github.com/vassu-v/linkedin-games/actions/workflows/deployment.yml/badge.svg)](https://github.com/vassu-v/linkedin-games/actions/workflows/deployment.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Tests](https://img.shields.io/badge/tests-29_unit_·_34_e2e-3f9b6e)
![Playwright](https://img.shields.io/badge/e2e-Playwright-2ead33?logo=playwright&logoColor=white)
![Vercel](https://img.shields.io/badge/hosted_on-Vercel-000?logo=vercel)
![No dependencies at runtime](https://img.shields.io/badge/runtime_deps-0-d9644f)

<a href="https://puzzle-loom.vercel.app"><img src="site/assets/og.png" alt="Puzzle Loom homepage" width="820" /></a>

</div>

---

## The games

| | Game | The idea | Status |
| :-: | --- | --- | --- |
| 🧵 | **[Quiltwork](https://puzzle-loom.vercel.app/patches/)** | Cut the grid into rectangles so every patch holds exactly one clue. The number is the patch's area, and the icon gives its shape (square, tall, wide or any shape). | **Live** |
| 🪡 | *Next on the loom* | More small logic puzzles, same promise: one board, one answer. | In the workshop |

### Quiltwork at a glance

- **Unlimited verified boards** from 5×5 to 10×10 in Easy, Medium or Hard. An optional *any-shape* mode adds bent L, T and S patches.
- **Fair by construction.** The generator cuts the solution first, writes clues for it, then hides clue details only while an exact solver still finds a single answer.
- **Hints that explain.** A step-by-step logic solver tells you the next patch you can be *sure* of and why, for example "The square at row 6, column 5 can only be reached by the 6 wide clue…".
- **Watch it solve.** Press **Solve** and the solver finishes the board one explained step at a time, then rates the board from *Gentle* to *Fiendish*.
- **Shareable seeds** such as `7M-K3F9QZ`, a live `3 × 2 = 6` drag preview, undo, stats and best times. Progress survives a reload.
- **Works everywhere:** mouse and touch, phone to desktop, and offline. No accounts, no trackers.

More detail on the rules, generator and solver is in [`patches/README.md`](patches/README.md).

## Quick start

Requires **Node 22.18+**. Node runs the TypeScript sources directly, so there is no ts-node or tsx.

```bash
npm install
npm run dev          # build to dist/ and serve it at http://localhost:4173
```

| Command | What it does |
| --- | --- |
| `npm run build` | Bundle every game and the homepage into `dist/` (esbuild, about 0.1 s) |
| `npm run dev` | Build, then serve `dist/` locally |
| `npm run typecheck` | `tsc --noEmit` over all sources, tests and scripts (strict) |
| `npm run test:unit` | Engine, logic-solver and site tests on `node:test` |
| `npm run test:e2e` | Build, then run the Playwright suite against the local build |
| `npm run test:prod` | Run the same Playwright suite against the live site |
| `npm test` | Typecheck, then unit tests, then E2E |

## Testing

Everything that ships is tested, from the puzzle maths to real finger-drags on a phone.

**Unit and property tests** (`node --test`, 29 tests, about 6 s)
- **Generator:** 1000 seeds across every size, difficulty and mode. Each must be an exact partition with one clue per patch, clues must match their patches, the solution must be unique and equal to the stored one, and the same seed must give the same board.
- **Exact solver:** hand-made, ambiguous and unsolvable boards, plus polyomino counts checked against the known sequence.
- **Logic solver:** all 1000 boards are solved step by step, and every step must be legal and explained. Partial positions (the Hint path) resume correctly.
- **Site:** registry integrity, the HTML escaping in the card renderer, and the homepage's stats reader.

**End-to-end** (Playwright Test, 34 tests, about 15 s in parallel; desktop and mobile projects)
- **Real pointer input:** drawing valid, invalid and overlapping patches, the live preview, tap-to-remove, and freeform painting.
- **Full games:** complete solutions on 7×7, 6×6 freeform and 10×10 boards. Each must reach the win modal, stop the timer and produce the share text.
- **Help features:** Hint (including its explanation), Undo, Clear, and Solve (lift wrong patches, step counter, Skip, no stats).
- **Settings and persistence:** settings and seeds, URL-hash boards, reload persistence, clipboard, and no-hint mode.
- **Homepage:** cards, CTA, teaser cards, personal stats, navigation and the 404 page.
- **Touch:** touch drag and tap on an emulated Pixel 7.
- **Error check:** any console error or uncaught exception fails the test.

```bash
BASE_URL=https://your-preview.vercel.app npx playwright test   # test any deployment
```

**Continuous integration** (GitHub Actions)
- [`ci.yml`](.github/workflows/ci.yml) runs on every push and pull request: install, typecheck, unit tests,
  then the full Playwright suite against a fresh build. The HTML report is uploaded if anything fails.
- [`deployment.yml`](.github/workflows/deployment.yml) runs when Vercel's commit status turns green on the
  production branch (that is, a successful **production** deployment), and runs the whole Playwright suite against the live
  [puzzle-loom.vercel.app](https://puzzle-loom.vercel.app). Preview URLs are skipped because they sit behind
  Vercel deployment protection. You can also start it by hand from the Actions tab.

## Project structure

```
.
├── site/                 the Puzzle Loom homepage
│   ├── games.ts          ★ the game registry: one entry per game
│   ├── render.ts         pre-renders the game cards at build time
│   ├── home.ts · home.css · index.html · 404.html
│   └── tests/            registry/renderer unit tests + homepage e2e
├── patches/              Quiltwork
│   ├── src/engine.ts     seeded RNG, generator, exact solver
│   ├── src/logic.ts      step-by-step logic solver + explanations
│   ├── src/app.ts        UI: rendering, input, timer, hints, solve, stats
│   ├── preview.ts        homepage card art (a real solved board as SVG)
│   ├── index.html · style.css
│   └── tests/            engine + solver unit tests, game e2e
├── shared/fonts/         Nunito (SIL OFL 1.1), used by every page
├── scripts/build.ts      dist/ builder (esbuild)
├── scripts/serve.ts      local static server
├── .github/workflows/    CI + production e2e
├── playwright.config.ts
└── vercel.json           build + output + headers for Vercel
```

## Adding a game

The homepage, the build and the tests all read **one list**: [`site/games.ts`](site/games.ts).

1. **Create a folder** at the repo root, e.g. `mygame/`, with an `index.html`, any CSS or assets, and `src/app.ts` as the browser entry. Link back home with `href="../"`.
2. **Optionally add `mygame/preview.ts`** exporting `previewSvg(): string` for the homepage card art.
3. **Register it** in `site/games.ts`:
   ```ts
   {
     slug: 'mygame',
     name: 'My Game',
     tagline: 'One line about it.',
     description: 'Two or three sentences for the card.',
     status: 'live',                 // or 'soon' for a teaser card
     tags: ['6×6', 'Easy to Hard'],
     accent: ['#eef6ff', '#4a7fb3'],
     stats: { storageKey: 'mg-stats', solvedField: 'solved' },  // optional
   }
   ```
4. **Add tests** in `mygame/tests/` (`*.test.ts` for unit tests, `*.spec.ts` for Playwright), then run `npm test`.

The build bundles `mygame/src/app.ts` to `/mygame/app.js` and copies the rest of the folder. The registry tests fail if a live game is missing its files.

## Deploying

The repo is linked to the Vercel project **puzzle-loom**. Every push to the production branch deploys to
[puzzle-loom.vercel.app](https://puzzle-loom.vercel.app), and other branches get preview URLs. The build settings live in
[`vercel.json`](vercel.json): `npm ci`, then `npm run build`, serving `dist/` with clean URLs.

To deploy your own copy:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvassu-v%2Flinkedin-games&project-name=puzzle-loom)

Any static host works too: run `npm run build` and upload `dist/`.

---

<div align="center">
<sub>An independent fan project. It isn't affiliated with LinkedIn or any puzzle publisher. The puzzles and their art are original.</sub>
</div>

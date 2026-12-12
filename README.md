<p align="center">
  <a href="https://puzzle-loom.vercel.app"><img src="docs/banner.png" alt="Puzzle Loom: Quiltwork and Twine" width="100%" /></a>
</p>

<p align="center">
  <b>Small logic puzzles for the browser.</b><br />
  Every board is generated on demand and checked by a solver before you see it.
</p>

<p align="center">
  <a href="https://puzzle-loom.vercel.app"><b>puzzle-loom.vercel.app</b></a>
  &nbsp;·&nbsp; <a href="https://puzzle-loom.vercel.app/patches/">Quiltwork</a>
  &nbsp;·&nbsp; <a href="https://puzzle-loom.vercel.app/sumbreak/">Twine</a>
</p>

<p align="center">
  <a href="https://github.com/vassu-v/linkedin-games/actions/workflows/ci.yml"><img src="https://github.com/vassu-v/linkedin-games/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/vassu-v/linkedin-games/actions/workflows/deployment.yml"><img src="https://github.com/vassu-v/linkedin-games/actions/workflows/deployment.yml/badge.svg" alt="Production E2E" /></a>
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" alt="TypeScript strict" />
  <img src="https://img.shields.io/badge/runtime_dependencies-0-635a50" alt="No runtime dependencies" />
</p>

<br />

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="https://puzzle-loom.vercel.app/patches/"><img src="docs/quiltwork.png" alt="Quiltwork in play, with an explained hint" /></a>
      <h3>Quiltwork</h3>
      <p>Cut the grid into rectangles so every patch holds exactly one clue. The number is the patch's area. The icon gives its shape: square, tall, wide, or any shape.</p>
      <p><sub>5×5 to 10×10 · three difficulties · optional bent patches · hints that say why · a solver that shows its working</sub></p>
      <p><a href="https://puzzle-loom.vercel.app/patches/"><b>Play Quiltwork →</b></a> &nbsp; <a href="patches/README.md">How it works</a></p>
    </td>
    <td width="50%" valign="top">
      <a href="https://puzzle-loom.vercel.app/sumbreak/"><img src="docs/twine.png" alt="Twine in play, with a selected tile and its legal targets" /></a>
      <h3>Twine</h3>
      <p>Drag equal numbers together until one tile is left. The square you leave stays empty, so one merge in the wrong direction can strand a tile for good.</p>
      <p><sub>3×3 to 6×6 · three difficulties · optional wildcards · rewind to the last good move · a solver that explains each merge</sub></p>
      <p><a href="https://puzzle-loom.vercel.app/sumbreak/"><b>Play Twine →</b></a> &nbsp; <a href="sumbreak/README.md">How it works</a></p>
    </td>
  </tr>
</table>

## How the boards are made

Both generators start from the answer and work backwards. Each puzzle is then checked before it is shown.

**Quiltwork** cuts the grid into rectangles, writes one clue per piece, and hides parts of the clues one at a time. It keeps a hide only while an exact solver still finds a single solution. A second solver plays the board the way a person would, which powers the explained hints and the difficulty rating.

**Twine** starts with a single tile and splits it in reverse (`32 → 16 + 16`, `31 → 30 + (+1)`) until the board is full, so every board can be finished. Difficulty is the share of tempting merges along the solution that would already make the board impossible.

Both games ship their solvers to the player. **Hint** explains the next move you can be sure of, and **Solve** finishes the board step by step, explaining each step.

Full details, including the proofs behind the fast solvers, are in [`patches/README.md`](patches/README.md) and [`sumbreak/README.md`](sumbreak/README.md).

## Install as an app

Puzzle Loom is a Progressive Web App. After one visit, everything works offline.

- **Desktop (Chrome, Edge):** click **Install app** on the homepage, or the install icon in the address bar. It opens in its own window, with shortcuts to each game.
- **Android (Chrome):** tap **Install app**, or use *Add to Home screen*.
- **iPhone and iPad (Safari):** tap *Share*, then *Add to Home Screen*.

A build-generated service worker precaches every page and asset, versioned by a content hash, so each deploy updates the app on its next launch. A Play Store listing could be added later by wrapping the same PWA as a Trusted Web Activity.

## Solve any board

In the browser, open [the solver page](https://puzzle-loom.vercel.app/solver/). Type a board or click squares to fill it in, pick a strategy, and see whether it has one solution, several or none. Twine solutions play back merge by merge with the reason for each. The page works offline, and the link in the address bar shares the board.

Each game ships a standalone solver library in its folder, [`patches/solver/`](patches/solver/README.md) and [`sumbreak/solver/`](sumbreak/solver/README.md). Type a board into a text file, from this site or any other version of the game, and solve it. Each library comes with a command-line tool and several search strategies, from naive to optimal, with their time complexity and measured benchmarks.

```bash
npm run solve:quiltwork -- patches/solver/example.txt --compare
npm run solve:twine -- sumbreak/solver/example.txt --compare
```

## Run it

Requires Node 22.18 or newer. Node runs the TypeScript sources directly.

```bash
npm install
npm run dev        # build dist/ and serve it at http://localhost:4173
```

| Command | |
| --- | --- |
| `npm run build` | Bundle every game and the homepage into `dist/` with esbuild |
| `npm run lint` | ESLint with the TypeScript rules |
| `npm run typecheck` | `tsc --noEmit` over all sources, tests and scripts |
| `npm run test:unit` | Engine, solver and site tests on `node:test` |
| `npm run test:e2e` | Build, then run Playwright against the local build |
| `npm run test:prod` | Run the same Playwright suite against the live site |
| `npm test` | Lint, typecheck, unit, e2e |
| `npm run test:quick` | The same, with the generator sweeps cut from 1000 seeds to 150 (set `SEEDS` to change it) |
| `npm run lighthouse` | Build, then audit every page with Lighthouse; fails below 95 in any category |

## Tests

| Suite | What it covers |
| --- | --- |
| **Generators** | 1000 seeds per game across every setting. Boards must be valid, solvable, deterministic per seed, and graded in band. |
| **Solvers** | Hand-made boards, ambiguous and impossible boards, plus cross-checks of the fast solvers against brute force. |
| **Game e2e** | Real mouse, keyboard and touch input. Covers drawing, merging, resizing, wildcards, full solutions to the win screen, dead ends, Hint, Undo, Solve, seeds, settings and reloads. |
| **Journeys** | Homepage to win to stats and back, on desktop and on a phone. |
| **Solver page** | Typing and clicking a board in, every strategy, invalid boards, Twine step-through, and the shareable link. |
| **Screenshots** | Six key states in light and dark against committed baselines (1% pixel threshold). After a deliberate visual change, update them with `npx playwright test site/tests/visual.spec.ts --update-snapshots` and the *Update screenshots* workflow for Linux. |
| **Accessibility** | axe-core on every page and game state, modal focus trapping and Escape, screen-reader announcements, reduced motion. |
| **Site** | Registry integrity, escaping in the card renderer, the 404 page, and checks that template filler is absent. |

The [CI workflow](.github/workflows/ci.yml) lints and runs everything on every push, and audits every page with Lighthouse (performance, accessibility, best practices and SEO must each stay at 95 or above). When Vercel finishes a production deploy, the [production workflow](.github/workflows/deployment.yml) runs the full end-to-end suite against the live site.

<details>
<summary><b>Project layout</b></summary>

```
site/          homepage: games.ts (the registry), render.ts, home.ts, styles, tests
solver/        the solve-your-own-board page: src/logic.ts (no DOM), src/app.ts, tests
patches/       Quiltwork: src/ (engine, logic, edit, app), solver/ (library + CLI + benchmarks), tests
sumbreak/      Twine: src/ (engine, app), solver/ (library + CLI + benchmarks), tests
shared/        code both games use: ui.ts, modal.ts, announce.ts, generate.ts (worker), base.css, pwa.ts, sw.ts
shared/fonts/  Nunito (SIL OFL 1.1), used by every page
scripts/       build.ts (esbuild → dist/), serve.ts (local static server)
docs/          README images
```

Release notes are in [`CHANGELOG.md`](CHANGELOG.md).
</details>

<details>
<summary><b>Adding a game</b></summary>

The homepage, the build and the tests all read one list, [`site/games.ts`](site/games.ts).

1. Create a folder at the repo root with an `index.html`, its styles, and `src/app.ts` as the browser entry. Link back home with `href="../"`.
2. Optionally add `preview.ts` exporting `previewSvg(): string` for the homepage art.
3. Add an entry to `GAMES` with `slug`, `name`, `tagline`, `description`, `status`, `tags`, `accent` and optional `stats`.
4. Put tests in the folder's `tests/` directory (`*.test.ts` for node:test, `*.spec.ts` for Playwright) and add the folder to `test:unit` and `tsconfig.json`.

The build bundles `src/app.ts` to `/<slug>/app.js` and copies the rest of the folder.
</details>

<details>
<summary><b>Deploying</b></summary>

The repository is linked to the Vercel project `puzzle-loom`. Pushes to `main`, the production branch, deploy to
[puzzle-loom.vercel.app](https://puzzle-loom.vercel.app), and other branches get preview URLs. Build settings live in
[`vercel.json`](vercel.json). Any static host works: run `npm run build` and upload `dist/`.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvassu-v%2Flinkedin-games&project-name=puzzle-loom)
</details>

<br />

<p align="center"><sub>Puzzle Loom is a fan project. It is not affiliated with LinkedIn or any puzzle publisher. The games, names and art are original.</sub></p>

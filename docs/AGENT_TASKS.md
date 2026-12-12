# Puzzle Loom: next tasks for a local agent

You are continuing work on **Puzzle Loom** (repo `vassu-v/linkedin-games`), a set of original browser logic puzzles. It is live at https://puzzle-loom.vercel.app. Work through the tasks below in order. The **Ask first** items need the owner's decision, so stop and ask before doing them.

## Get set up

```bash
git clone https://github.com/vassu-v/linkedin-games && cd linkedin-games
git checkout main                            # the default and production branch
npm ci
npx playwright install --with-deps chromium  # @playwright/test is pinned to 1.63.0
npm test                                     # lint, typecheck, unit (~3 min), e2e (~40 s); must be green before you start
```

Requires Node 22.18 or newer. Node runs the `.ts` sources directly; there is no ts-node or tsx.

## What exists (read before changing anything)

- **`site/`** is the homepage.
  - `games.ts` is the game registry. The homepage, the build, the sitemap and the tests all read it. `render.ts` pre-renders the game list at build time.
  - The homepage was deliberately stripped of AI-template patterns. A test in `site/tests/home.spec.ts` fails if they return (badge pills, icon feature grids, slogans, em dashes).
- **`patches/`** is **Quiltwork**, a Shikaku-style puzzle: cut the grid into patches, one clue per patch.
  - `src/engine.ts`: seeded generator, uniqueness check, exact-cover solver.
  - `src/logic.ts`: human-style step solver behind Hint, Solve and the difficulty ratings.
  - `src/edit.ts`: drawing over patches and live resizing.
  - `src/app.ts`: the UI.
  - `solver/`: standalone library and CLI with four strategies (naive, mrv, dlx, logic), a benchmark, and a README with complexity analysis.
- **`sumbreak/`** is **Twine**: merge equal numbers until one tile is left.
  - `src/engine.ts`: reverse-split generator, an exact solver with two proven prunes plus canonical ordering, trap-rate grading, and `explainMove`.
  - `src/app.ts`: the UI.
  - `solver/`: standalone library and CLI with four strategies (brute, memo, pruned, canonical).
- **`shared/`**: the font, `pwa.ts` (service-worker registration and the install button) and `sw.ts` (service worker; the build injects the precache list and a version hash).
- **`scripts/build.ts`** uses esbuild to produce `dist/`. It bundles each game's `src/app.ts`, templates `{{SITE_URL}}`, and writes `sitemap.xml` and `sw.js`. `scripts/serve.ts` serves `dist/` locally.
- **Tests:**
  - `*.test.ts` run on `node:test`.
  - `*.spec.ts` run on Playwright, with a desktop project and a `@mobile` (Pixel 7) project. Every spec fails on any console error.
  - `BASE_URL=https://puzzle-loom.vercel.app npx playwright test` runs the browser suite against production.
- **CI:**
  - `.github/workflows/ci.yml` runs lint, typecheck, unit and e2e on every push.
  - `.github/workflows/deployment.yml` runs the e2e suite against production when Vercel's `Vercel` commit status turns green on the default branch.
- **Deploy:** Vercel project `puzzle-loom` (team "vassu-v's projects"), linked to the repo. The production branch is `main`. The old `claude/optimistic-bohr-9la008` branch is kept but no longer deploys. Preview URLs are behind Vercel deployment protection.
- **`CHANGELOG.md`** lists v0.1.0 to v1.3.0.

## House rules

1. `npm test` must be green before every commit. Fix the code, not the test, unless the test is genuinely wrong, and then say why in the commit message.
2. Keep TypeScript strict, keep ESLint clean, and add **no runtime dependencies**. Dev dependencies are fine.
3. The games are **original**. Never use LinkedIn's game names, branding, art or copy. The footer disclaimer stays.
4. Write copy in plain words, with no marketing filler, em dashes or emoji spam. This applies to every page and README.
5. Every new feature gets unit and/or e2e tests, and a changelog entry under a new version.
6. Keep commits small and descriptive. Push to the working branch. Don't force-push.

## Tasks, in priority order

### 1. Publish tags, releases and repo metadata
- Create annotated tags at these commits, then `git push origin --tags`:

  | Tag | Commit |
  | --- | --- |
  | v0.1.0 | `322d6b1` |
  | v0.2.0 | `3883574` |
  | v0.3.0 | `0570a86` |
  | v0.4.0 | `d220309` |
  | v0.5.0 | `73e74b0` |
  | v1.0.0 | `f4620cb` |
  | v1.1.0 | `358770d` |
  | v1.2.0 | `0013b41` |
  | v1.3.0 | `01327e2` |

- Create one GitHub release per tag (`gh release create`), using that version's section of `CHANGELOG.md` as the notes. Mark v1.3.0 as latest.
- Set the description, website and topics with `gh repo edit`:
  - **Description:** `Puzzle Loom: small logic puzzles for the browser (Quiltwork and Twine). Every board is generated on demand and checked by a solver. TypeScript, fully tested.`
  - **Website:** `https://puzzle-loom.vercel.app`
  - **Topics:** `puzzle-game logic-puzzle puzzle-generator solver shikaku pwa typescript playwright vercel`

### 2. Ask first: license
Ask the owner which license to use. Suggest MIT. Then add `LICENSE`, a `"license"` field in `package.json`, and a README line. Keep `shared/fonts/OFL.txt` for the font.

### 3. Ask first: move production to `main`
Propose this to the owner before doing it:
- Create `main` from the current branch and make it the default (`gh api -X PATCH repos/vassu-v/linkedin-games -f default_branch=main`).
- Set Vercel's production branch to `main` (dashboard → Settings → Git, or the Vercel CLI).
- Confirm the production workflow still triggers. It keys off the default branch.
- Keep the old branch until the owner says otherwise.

### 4. "Solve your own board" page
- Add `/solver/` as a registry-listed page, or a nav link if that fits better. It should solve a board for either game, using `patches/solver/` and `sumbreak/solver/` (bundle them for the browser).
- **Input:** a grid editor (click to set clues or tiles) and a textarea that accepts the text formats documented in each solver's README.
- **Output:**
  - unique / several / no solution
  - the solution drawn on the board
  - for Twine, the merges with `explainMove` text, animated step by step
  - a strategy picker showing time and nodes
- Plain design in the same linen style, working offline (add it to the precache).
- Tests: e2e for typing a board, solving it, an invalid board error, and the shareable URL hash.

### 5. Twine generation in a Web Worker
About 1 in 1000 6×6 seeds takes around 3.4 s to generate on the main thread, behind the "Weaving…" overlay.
- Move `generate()` into a module worker.
- Keep it deterministic per seed, keep the overlay, and fall back to the main thread if workers are unavailable.
- Add an e2e check that the UI stays responsive (input remains possible) while a 6×6 board generates.
- Consider doing the same for Quiltwork 10×10.

### 6. Accessibility pass
- Add `@axe-core/playwright` (dev dependency) and run axe on the homepage and each game in its main states: fresh board, mid-game, win modal, settings, and help. Fix every violation.
- Make sure a screen reader announces tile values, patches and merges sensibly (`aria-live` for results), every control has a name, focus is trapped in modals, and Escape closes them.
- Respect `prefers-reduced-motion` everywhere.
- Add the axe checks to the e2e suite.

### 7. Dark mode
- Add a `prefers-color-scheme: dark` theme for all three pages, plus a manual toggle saved in localStorage. The fabric palettes need dark variants that keep enough contrast.
- Update the manifest `theme_color` handling (a media-specific `<meta name="theme-color">`).
- Add Playwright screenshot tests (`toHaveScreenshot`) for light and dark on key states. Commit the baselines and run them in CI with a small pixel threshold.

### 8. Share the duplicated UI code
`patches/src/app.ts` and `sumbreak/src/app.ts` duplicate several things: the toast, modals, timer, stats storage, settings helpers, audio synth, clipboard copy and the solve-button arm/skip logic. Their `style.css` files also share about 60%.
- Extract these into `shared/ui.ts` and `shared/base.css`. The build should bundle and copy them. Adjust the precache.
- Behaviour must not change. The existing e2e suite is the safety net and must stay green with no test edits beyond selectors you rename on purpose.

### 9. Faster local test loop and performance budget
- Make the 1000-seed sweeps read a `SEEDS` env var, defaulting to 1000. Add `npm run test:quick` with `SEEDS=150` for local iteration. CI keeps 1000.
- Add Lighthouse CI (`@lhci/cli`, dev dependency) against `dist/` in CI.
  - Budgets: performance ≥ 95, accessibility ≥ 95, best practices ≥ 95, SEO ≥ 95, PWA installable.
  - Fail the build if a budget is missed.

### 10. Ask first: a third game
The registry has a "Next puzzle" teaser slot.
- Propose 2–3 **original** grid-logic concepts to the owner, each with:
  - a one-paragraph rule set
  - how the generator guarantees uniqueness or solvability
  - how the solver would grade difficulty
- Build the chosen one in its own folder, following the existing pattern:
  - `src/engine.ts`, `src/app.ts` and a `solver/` folder with strategies and complexity notes
  - `preview.ts`, `index.html`, `style.css`, and an `og.png` share image
  - a registry entry (replace the teaser)
  - `tsconfig` and `test:unit` globs
  - unit, property, e2e and journey tests
  - a README
- No LinkedIn names, art or copy.

### 11. Optional, only if the owner asks
- **Play Store listing:** wrap the PWA as a Trusted Web Activity with Bubblewrap and add `/.well-known/assetlinks.json`. This needs the owner's signing key and Play account; never commit keys.
- **Preview e2e:** have the owner create a Vercel protection-bypass secret, save it as a GitHub Actions secret, and send it as the `x-vercel-protection-bypass` header in Playwright, so preview deployments get the e2e suite too.

## When you finish each task
Run `npm test`, then commit, push and watch CI. For user-visible changes, confirm the production E2E workflow is green after Vercel deploys. Update `CHANGELOG.md` with a new version, and tag it if tags are published. Give the owner a short report: what changed, the test counts, and anything left for them to decide.

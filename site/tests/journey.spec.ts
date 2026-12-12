/* Full user journey, start to finish, the way a real person plays:
 *
 *   homepage → Play → first-visit help → draw / reject / resize / draw-over
 *   → hint (explained) → undo / clear → settings + seed → play to the win
 *   → share → stats → back home (solved count) → next puzzle → Solve button
 *
 * Runs on desktop and on a phone. Set SHOTS_DIR to save a screenshot of
 * every step (used for visual UX review). */
import { test as base, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Patch, Puzzle } from '../../patches/src/engine.ts';
import { bbox, isRectangle } from '../../patches/src/engine.ts';

const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await use(errors);
    expect(errors, 'no page errors').toEqual([]);
  }, { auto: true }],
});

type View = Pick<Puzzle, 'rows' | 'cols' | 'seed' | 'clues' | 'solution'>;
const view = (page: Page): Promise<View> => page.evaluate(() => {
  const p = window.QW.puzzle;
  return { rows: p.rows, cols: p.cols, seed: p.seed, clues: p.clues, solution: p.solution };
});
const patches = (page: Page) => page.evaluate(() => window.QW.state.patches);

async function journey(page: Page, label: string): Promise<void> {
  const dir = process.env.SHOTS_DIR ? join(process.env.SHOTS_DIR, label) : null;
  if (dir) mkdirSync(dir, { recursive: true });
  let n = 0;
  const shot = async (name: string) => {
    if (!dir) return;
    await page.waitForTimeout(700);              // let transitions settle so the shot shows the real state
    await page.screenshot({ path: join(dir, `${String(++n).padStart(2, '0')}-${name}.png`) });
  };
  const cellAt = async (i: number) => {
    const box = (await page.locator('#board').boundingBox())!;
    const { rows, cols } = await view(page);
    return { x: box.x + ((i % cols) + 0.5) * (box.width / cols), y: box.y + (Math.floor(i / cols) + 0.5) * (box.height / rows) };
  };
  const dragCells = async (from: number, to: number, hold?: (stage: 'mid') => Promise<void>) => {
    const a = await cellAt(from), b = await cellAt(to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    if (hold) await hold('mid');
    await page.mouse.up();
  };
  const drawPatch = async (P: View, s: Patch) => {
    const cl = P.clues[s.clue];
    if (cl.badge === 'free' && cl.showBadge) {
      // paint from the clue through every cell (depth-first walk)
      const set = new Set(s.cells), seen = new Set<number>(), path: number[] = [];
      const dfs = (c: number): void => {
        seen.add(c); path.push(c);
        for (const nb of [c - P.cols, c + P.cols, c % P.cols ? c - 1 : -1, c % P.cols < P.cols - 1 ? c + 1 : -1]) {
          if (set.has(nb) && !seen.has(nb)) { dfs(nb); path.push(c); }
        }
      };
      dfs(cl.r * P.cols + cl.c);
      const a = await cellAt(path[0]);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      for (const c of path.slice(1)) { const p = await cellAt(c); await page.mouse.move(p.x, p.y, { steps: 2 }); }
      await page.mouse.up();
      return;
    }
    await dragCells(s.cells[0], s.cells[s.cells.length - 1]);
  };

  /* 1. Homepage */
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('.game.live')).toHaveCount(2);
  await shot('homepage');

  /* 2. Play → first-visit help */
  await page.locator('.game[data-slug="patches"]').getByRole('link', { name: 'Play Quiltwork' }).click();
  await expect(page.locator('#help-modal')).toHaveClass(/open/);
  await shot('help');
  await page.getByRole('button', { name: 'Let’s stitch' }).click();
  await expect(page.locator('#help-modal')).not.toHaveClass(/open/);
  // turn sound off so the run is quiet (also exercises the settings sheet)
  await page.locator('#btn-settings').click();
  await page.locator('label.toggle:has(#opt-sound)').click();
  await page.locator('#settings-modal .close').click();

  /* 3. Start a known 7x7 Easy board via the seed box */
  await page.locator('#btn-settings').click();
  await page.locator('#seg-size button[data-v="7"]').click();
  await page.locator('#seg-diff button[data-v="easy"]').click();
  await page.locator('#seed-input').fill('7E-JOURNEY');
  await page.locator('#seed-form button[type=submit]').click();
  await expect(page.locator('#seed-text')).toHaveText('7E-JOURNEY');
  await expect(page.locator('#settings-modal')).not.toHaveClass(/open/);
  await shot('fresh-board');
  const P = await view(page);
  await expect(page.locator('#progress')).toHaveText(`0 of ${P.clues.length} patches placed`);

  /* 4. A wrong drag (two clues) is refused with a shake + message */
  const clueCells = P.clues.map((c) => c.r * P.cols + c.c);
  await dragCells(clueCells[0], clueCells[1]);
  await expect(page.locator('#toast')).toContainText('one clue');
  expect(await patches(page)).toHaveLength(0);
  await shot('rejected');

  /* 5. Draw a patch, watching the live label */
  // a rectangle at least 2 wide whose clue is left of its right edge, so it can be resized below
  const target = P.solution.find((s) => {
    const bb = bbox(s.cells, P.cols);
    return isRectangle(s.cells, P.cols) && bb.w >= 2 && P.clues[s.clue].c < bb.c1;
  });
  expect(target, 'board has a resizable patch').toBeTruthy();
  if (!target) return;
  await dragCells(target.cells[0], target.cells[target.cells.length - 1], async () => {
    await expect(page.locator('#preview-label')).toContainText('✓');
    await shot('drawing');
  });
  expect(await patches(page)).toHaveLength(1);
  await expect(page.locator('#progress')).toHaveText(`1 of ${P.clues.length} patches placed`);
  await shot('placed');

  /* 6. Resize it by its right edge: shrink while holding, then grow back */
  const b = bbox(target.cells, P.cols);
  const edge = b.r0 * P.cols + b.c1;
  await dragCells(edge, edge - 1, async () => {
    await expect(page.locator('#preview')).toHaveClass(/resize-mode/);
    await expect(page.locator('#preview-label')).toContainText(`${b.w - 1} × ${b.h}`);
    await shot('resizing');
  });
  expect((await patches(page))[0].cells.length).toBe((b.w - 1) * b.h);
  await dragCells(edge - 1, edge);                                  // grow back
  expect((await patches(page))[0].cells).toEqual(target.cells);

  /* 7. Hint explains the next sure move; follow it */
  await page.locator('#btn-hint').click();
  await expect(page.locator('#reason')).toBeVisible();
  await shot('hint');
  const hinted = await page.$$eval('.cell.hint', (els) => els.map((e) => Number((e as HTMLElement).dataset.i)).sort((x, y) => x - y));
  const hintPatch = P.solution.find((s) => s.cells.join() === hinted.join())!;
  await drawPatch(P, hintPatch);
  await expect(page.locator('#reason')).toBeHidden();

  /* 8. Undo, then Clear, then Undo the clear */
  const before = (await patches(page)).length;
  await page.locator('#btn-undo').click();
  expect(await patches(page)).toHaveLength(before - 1);
  await page.locator('#btn-reset').click();
  expect(await patches(page)).toHaveLength(0);
  await page.locator('#btn-undo').click();
  expect(await patches(page)).toHaveLength(before - 1);

  /* 9. Copy the seed */
  await page.locator('#seed-chip').click();
  await expect(page.locator('#toast')).toContainText('7E-JOURNEY copied');

  /* 10. Finish the board → win */
  const done = new Set((await patches(page)).map((p) => p.clue));
  for (const s of P.solution) if (!done.has(s.clue)) await drawPatch(P, s);
  await expect(page.locator('#win-modal')).toHaveClass(/open/);
  await expect(page.locator('#win-facts')).toContainText('logic');
  await expect(page.locator('#share-preview')).toContainText('Seed 7E-JOURNEY');
  await shot('win');
  await page.locator('#btn-share').click();
  await expect(page.locator('#toast')).toContainText('Result copied');

  /* 11. Stats show the solve */
  await page.locator('#win-modal .close').click();
  await page.locator('#btn-stats').click();
  await expect(page.locator('#stat-tiles .tile b').first()).toHaveText('1');
  await shot('stats');
  await page.locator('#stats-modal .close').click();

  /* 12. Back home: the card remembers the solve */
  await page.locator('#btn-home').click();
  await expect(page.locator('[data-stats-for="patches"]')).toHaveText('You’ve solved 1');
  await shot('home-with-progress');

  /* 13. Next puzzle and let the solver show its working */
  await page.locator('.game[data-slug="patches"]').getByRole('link', { name: 'Play Quiltwork' }).click();
  await page.waitForFunction(() => Boolean(window.QW?.puzzle));
  await page.locator('#btn-new').click();
  await page.waitForFunction(() => window.QW.puzzle.seed !== '7E-JOURNEY');
  await page.locator('#btn-solve').click();
  await page.locator('#btn-solve').click();
  await expect(page.locator('#reason-text')).toContainText(/\d+\/\d+/, { timeout: 5000 });
  await shot('solving');
  await page.locator('#btn-solve').click();                          // Skip
  await page.waitForFunction(() => window.QW.state.solved);
  await expect(page.locator('#reason-text')).toContainText('This board needs');
  await shot('solved-by-solver');
}

test.describe('full user journey', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  });

  test('desktop: homepage to win to stats and the solver', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 860 });
    await journey(page, 'desktop');
  });

  test('phone: the same journey on a small touch screen @mobile', async ({ page }) => {
    test.setTimeout(90_000);
    await journey(page, 'mobile');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

/* ---------------------------------------------------------------- Twine */
async function twineJourney(page: Page): Promise<void> {
  const centre = async (i: number) => {
    const box = (await page.locator('#board').boundingBox())!;
    const n = Number(await page.locator('#board').getAttribute('data-n'));
    return { x: box.x + ((i % n) + 0.5) * (box.width / n), y: box.y + (Math.floor(i / n) + 0.5) * (box.height / n) };
  };
  const drag = async ([s, d]: [number, number]) => {
    const a = await centre(s), b = await centre(d);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(40);
  };
  const board = () => page.evaluate(() => window.TW.state.cells.slice());

  // homepage → Twine → first-visit help
  await page.goto('/');
  await page.locator('.game[data-slug="sumbreak"]').getByRole('link', { name: 'Play Twine' }).click();
  await expect(page.locator('#help-modal')).toHaveClass(/open/);
  await page.getByRole('button', { name: 'Start' }).click();

  // a known board from the seed box, sound off
  await page.locator('#btn-settings').click();
  await page.locator('label.toggle:has(#opt-sound)').click();
  await page.locator('#seed-input').fill('4MW-JOURNEY');
  await page.locator('#seed-form button[type=submit]').click();
  await expect(page.locator('#seed-text')).toHaveText('4MW-JOURNEY');
  const sol = await page.evaluate(() => window.TW.puzzle.solution as [number, number][]);
  const target = await page.evaluate(() => window.TW.puzzle.target);

  // a refused move, then two real merges and an undo
  const start = await board();
  let bad: [number, number] | null = null;
  for (let i = 0; i < 16 && !bad; i++) for (const j of [i + 1, i + 4]) {
    if (!bad && j < 16 && (j === i + 4 || i % 4 < 3) && start[i] > 0 && start[j] > 0 && start[i] !== start[j]) bad = [i, j];
  }
  if (bad) {
    await drag(bad);
    await expect(page.locator('#toast')).toHaveText('Numbers must be identical.');
  }
  await drag(sol[0]);
  await drag(sol[1]);
  await page.locator('#btn-undo').click();
  await expect(page.locator('#progress')).toHaveText('15 tiles left · 14 merges to go');

  // a hint names a move; finish with the stored line
  await page.locator('#btn-hint').click();
  await expect(page.locator('#notice-text')).toContainText('Merge the');
  await page.locator('#btn-reset').click();
  for (const m of sol) await drag(m);
  await expect(page.locator('#win-modal')).toHaveClass(/open/);
  await expect(page.locator('#win-tile')).toHaveText(String(target));

  // back home: the Twine entry remembers the solve
  await page.locator('#win-modal .close').click();
  await page.locator('#btn-home').click();
  await expect(page.locator('[data-stats-for="sumbreak"]')).toHaveText('You’ve solved 1');
}

test.describe('Twine journey', () => {
  test('desktop: homepage to a solved Twine board and back', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 860 });
    await twineJourney(page);
  });
  test('phone: the same Twine journey @mobile', async ({ page }) => {
    test.setTimeout(60_000);
    await twineJourney(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

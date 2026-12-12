/* Quiltwork end-to-end specs: the real built page in Chromium, real pointer input. */
import {
  test, expect, open, puzzle, geom, drag, paint, tap, walk, playPatch, patchCount, cellState, boardSig, solutionKey,
} from './helpers.ts';

test.describe('board', () => {
  test('(1) loads and renders the right cell and clue counts', async ({ page }) => {
    await open(page, '7M-ALPHA1');
    const P = await puzzle(page);
    expect([P.rows, P.cols]).toEqual([7, 7]);
    await expect(page.locator('#board .cell')).toHaveCount(49);
    await expect(page.locator('#board .cell[data-clue]')).toHaveCount(P.clues.length);
    await expect(page.locator('#board .clue')).toHaveCount(P.clues.length);
    await expect(page.locator('#seed-text')).toHaveText('7M-ALPHA1');
    await expect(page.locator('#mode-chip')).toHaveText('7×7 · Medium');
    await expect(page.locator('#progress')).toContainText(`0 of ${P.clues.length}`);
    const b = await page.locator('.cell').first().boundingBox();
    expect(Math.abs(b!.width - b!.height)).toBeLessThan(1);
    await expect(page).toHaveTitle(/Quiltwork/);
  });

  test('first visit shows How to play; it closes', async ({ page }) => {
    await page.goto('/patches/#7E-HELLO1');
    await expect(page.locator('#help-modal')).toHaveClass(/open/);
    await page.getByRole('button', { name: 'Let’s stitch' }).click();
    await expect(page.locator('#help-modal')).not.toHaveClass(/open/);
    await page.reload();
    await expect(page.locator('#help-modal')).not.toHaveClass(/open/);
  });
});

test.describe('drawing', () => {
  test('(2) a valid drag commits a patch and colours its cells', async ({ page }) => {
    await open(page, '7E-BRAVO2');
    const P = await puzzle(page);
    const s = P.solution.find((x) => P.clues[x.clue].badge !== 'free')!;
    expect((await cellState(page, s.cells[0])).inPatch).toBe(false);
    await drag(page, s.cells[0], s.cells[s.cells.length - 1]);
    expect(await patchCount(page)).toBe(1);
    for (const i of s.cells) {
      const st = await cellState(page, i);
      expect(st.inPatch).toBe(true);
      expect(Number(st.patch)).toBe(s.clue);
    }
    await expect.poll(async () => (await cellState(page, s.cells[0])).bg).not.toBe('rgba(0, 0, 0, 0)');
    await expect(page.locator('#progress')).toHaveText(/^1 of/);
  });

  test('(3) two-clue and zero-clue patches are rejected with a shake', async ({ page }) => {
    await open(page, '7E-CHARL3');
    const P = await puzzle(page);
    const clueCells = P.clues.map((c) => c.r * P.cols + c.c);
    await drag(page, clueCells[0], clueCells[1]);
    expect(await patchCount(page)).toBe(0);
    await expect(page.locator('#board')).toHaveClass(/shake/);
    await expect(page.locator('#toast')).toContainText(/one clue/i);
    const set = new Set(clueCells);
    let pair: [number, number] | null = null;
    for (let i = 0; i < P.rows * P.cols - 1 && !pair; i++) if (i % P.cols < P.cols - 1 && !set.has(i) && !set.has(i + 1)) pair = [i, i + 1];
    await drag(page, pair![0], pair![1]);
    expect(await patchCount(page)).toBe(0);
    await expect(page.locator('#toast')).toContainText(/needs a clue/i);
  });

  test('overlapping a placed patch is rejected; the preview turns red mid-drag', async ({ page }) => {
    await open(page, '7E-OVRLAP');
    const P = await puzzle(page);
    const s = P.solution.find((x) => x.cells.length >= 2)!;
    await drag(page, s.cells[0], s.cells[s.cells.length - 1]);
    const at = await geom(page);
    const a = at(P.solution.find((x) => x !== s)!.cells[0]), b = at(s.cells[0]);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await expect(page.locator('#preview.bad')).toBeVisible();
    await page.mouse.up();
    expect(await patchCount(page)).toBe(1);
  });

  test('the drag preview shows live dimensions and a ✓ when the clue is satisfied', async ({ page }) => {
    await open(page, '8E-PREVW1');
    const P = await puzzle(page);
    const s = P.solution.find((x) => P.clues[x.clue].badge === 'wide' && x.cells.length >= 4)!;
    const at = await geom(page);
    const a = at(s.cells[0]), b = at(s.cells[s.cells.length - 1]);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    const w = (s.cells[s.cells.length - 1] % P.cols) - (s.cells[0] % P.cols) + 1;
    await expect(page.locator('#preview-label')).toHaveText(`${w} × ${s.cells.length / w} = ${s.cells.length}✓`);
    await expect(page.locator('#preview')).not.toHaveClass(/bad/);
    await page.mouse.up();
  });

  test('(4) tapping a placed patch removes it', async ({ page }) => {
    await open(page, '7E-DELTA4');
    const P = await puzzle(page);
    const s = P.solution[0];
    await playPatch(page, P, s);
    expect(await patchCount(page)).toBe(1);
    await tap(page, s.cells[s.cells.length - 1]);
    expect(await patchCount(page)).toBe(0);
    expect((await cellState(page, s.cells[0])).inPatch).toBe(false);
  });

  test('freeform patches are painted cell by cell (L/T shapes)', async ({ page }) => {
    await open(page, '7EF-PAINT1');
    const P = await puzzle(page);
    const s = P.solution.find((x) => P.clues[x.clue].badge === 'free')!;
    const cl = P.clues[s.clue];
    await paint(page, walk(s.cells, cl.r * P.cols + cl.c, P.cols));
    expect(await patchCount(page)).toBe(1);
    expect(await page.evaluate(() => window.QW.state.patches[0].cells)).toEqual(s.cells);
    await expect(page.locator('.cell.in-patch.warn')).toHaveCount(0);
  });

  test('a patch that breaks its visible clue is flagged with red stitching', async ({ page }) => {
    await open(page, '7E-WARN01');
    const P = await puzzle(page);
    const s = P.solution.find((x) => x.cells.length >= 3 && P.clues[x.clue].badge !== 'free')!;
    const ci = P.clues[s.clue].r * P.cols + P.clues[s.clue].c;
    const other = s.cells.find((c) => c !== ci && (Math.abs(c - ci) === 1 || Math.abs(c - ci) === P.cols))!;
    await drag(page, ci, other);
    expect(await patchCount(page)).toBe(1);
    await expect(page.locator('.cell.in-patch.warn').first()).toBeVisible();
  });
});

test.describe('winning', () => {
  for (const code of ['7M-ECHO55', '6HF-FOXTR6', '10H-GOLF77']) {
    test(`(5) playing the full solution wins and stops the timer [${code}]`, async ({ page }) => {
      await open(page, code);
      const P = await puzzle(page);
      await playPatch(page, P, P.solution[0]);
      await page.waitForTimeout(1100);                       // let the clock pass 0:01
      for (const s of P.solution.slice(1)) await playPatch(page, P, s);
      await expect(page.locator('#win-modal')).toHaveClass(/open/);
      expect(await page.evaluate(() => window.QW.state.solved)).toBe(true);
      await expect(page.locator('#progress')).toHaveText(/All \d+ patches stitched/);
      const t1 = await page.locator('#timer').textContent();
      const e1 = await page.evaluate(() => window.QW.elapsed());
      expect(e1).toBeGreaterThanOrEqual(1000);
      await page.waitForTimeout(1300);
      await expect(page.locator('#timer')).toHaveText(t1!);
      expect(await page.evaluate(() => window.QW.elapsed())).toBe(e1);
      await expect(page.locator('#win-time')).toHaveText(t1!);
      await expect(page.locator('#win-facts')).toContainText(/(Gentle|Tricky|Clever|Fiendish|Needs a guess) logic/);
      const share = (await page.locator('#share-preview').textContent())!;
      expect(share).toContain(`Seed ${code}`);
      expect(share.split('\n').filter((l) => /^[🟥🟧🟨🟩🟦🟪🟫]+$/u.test(l))).toHaveLength(P.rows);
      await drag(page, P.solution[0].cells[0], P.solution[0].cells[0]);   // board is locked
      expect(await patchCount(page)).toBe(P.solution.length);
    });
  }

  test('stats record a solve and the best time', async ({ page }) => {
    await open(page, '5E-STATS1');
    const P = await puzzle(page);
    for (const s of P.solution) await playPatch(page, P, s);
    await expect(page.locator('#win-modal')).toHaveClass(/open/);
    await page.locator('#win-modal .close').click();
    await page.locator('#btn-stats').click();
    await expect(page.locator('#stat-tiles .tile b').first()).toHaveText('1');
    await expect(page.locator('#best-table .v:not(.none)')).toHaveCount(1);
  });
});

test.describe('helpers: hint, undo, clear, solve', () => {
  test('(6) Hint outlines exactly one solution patch and explains why', async ({ page }) => {
    await open(page, '7H-HOTEL8');
    const P = await puzzle(page);
    await page.locator('#btn-hint').click();
    const hinted = await page.$$eval('.cell.hint', (els) => els.map((e) => Number((e as HTMLElement).dataset.i)));
    expect(hinted.length).toBeGreaterThan(0);
    const sol = P.solution.find((s) => s.cells.includes(hinted[0]))!;
    expect(hinted.sort((a, b) => a - b)).toEqual(sol.cells);
    await expect(page.locator('#reason')).toBeVisible();
    await expect(page.locator('#reason-text')).toContainText(/clue/);
    await expect(page.locator('#reason-text')).toContainText(/fits only one way|only be reached|no room|strand|spot left|contradiction|tries/);
    await drag(page, hinted[0], hinted[hinted.length - 1]);           // drawing it clears the explanation
    await expect(page.locator('#reason')).toBeHidden();
  });

  test('Hint flags a wrong patch first', async ({ page }) => {
    await open(page, '7E-WRONG1');
    const P = await puzzle(page);
    const s = P.solution.find((x) => x.cells.length >= 3 && P.clues[x.clue].badge !== 'free')!;
    const ci = P.clues[s.clue].r * P.cols + P.clues[s.clue].c;
    const other = s.cells.find((c) => c !== ci && (Math.abs(c - ci) === 1 || Math.abs(c - ci) === P.cols))!;
    await drag(page, ci, other);
    await page.locator('#btn-hint').click();
    await expect(page.locator('.cell.hint-bad').first()).toBeVisible();
    await expect(page.locator('#toast')).toContainText('isn’t part of the solution');
  });

  test('(7) Undo removes the last patch; Clear empties the board and is undoable', async ({ page }) => {
    await open(page, '7E-INDIA9');
    const P = await puzzle(page);
    for (const s of P.solution.slice(0, 3)) await playPatch(page, P, s);
    expect(await patchCount(page)).toBe(3);
    await page.locator('#btn-undo').click();
    expect(await page.evaluate(() => window.QW.state.patches.map((p) => p.clue))).toEqual(P.solution.slice(0, 2).map((s) => s.clue));
    await page.locator('#btn-reset').click();
    expect(await patchCount(page)).toBe(0);
    await expect(page.locator('.cell.in-patch')).toHaveCount(0);
    await page.locator('#btn-undo').click();
    expect(await patchCount(page)).toBe(2);
    await tap(page, P.solution[0].cells[0]);
    expect(await patchCount(page)).toBe(1);
    await page.keyboard.press('Control+z');                          // keyboard undo too
    expect(await patchCount(page)).toBe(2);
  });

  test('Solve (tap twice) lifts wrong patches and animates the logic solver to the end', async ({ page }) => {
    await open(page, '8H-SOLVE2');
    const P = await puzzle(page);
    await playPatch(page, P, P.solution[0]);
    const s = P.solution.find((x, i) => i > 0 && x.cells.length >= 3 && P.clues[x.clue].badge !== 'free')!;
    const ci = P.clues[s.clue].r * P.cols + P.clues[s.clue].c;
    const other = s.cells.find((c) => c !== ci && (Math.abs(c - ci) === 1 || Math.abs(c - ci) === P.cols))!;
    await drag(page, ci, other);
    const before = await patchCount(page);
    await page.locator('#btn-solve').click();
    await expect(page.locator('#solve-label')).toHaveText('Sure?');
    expect(await patchCount(page)).toBe(before);
    await page.locator('#btn-solve').click();
    await expect(page.locator('#solve-label')).toHaveText('Skip');
    await expect(page.locator('#reason-text')).toContainText(/\d+\/\d+/, { timeout: 4000 });
    await page.locator('#btn-solve').click();                        // skip to the end
    await page.waitForFunction(() => window.QW.state.solved);
    expect(solutionKey(await page.evaluate(() => window.QW.state.patches))).toEqual(solutionKey(P.solution));
    await expect(page.locator('#reason-text')).toHaveText(/Solved in \d+ steps?\. This board needs (Gentle|Tricky|Clever|Fiendish|Needs a guess) logic/);
    await expect(page.locator('#progress')).toContainText('Solved by the solver');
    await expect(page.locator('#win-modal')).not.toHaveClass(/open/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('qw-stats') ?? '{"solved":0}').solved)).toBe(0);
    const t1 = await page.locator('#timer').textContent();
    await page.waitForTimeout(1100);
    await expect(page.locator('#timer')).toHaveText(t1!);
    await expect(page.locator('#btn-solve')).toBeDisabled();
    await page.reload();
    await page.waitForFunction(() => Boolean(window.QW?.puzzle));
    expect(await page.evaluate(() => window.QW.state.autoSolved)).toBe(true);
  });

  test('New puzzle mid-solve cancels the solve cleanly', async ({ page }) => {
    await open(page, '10M-CANCEL');
    await page.locator('#btn-solve').click();
    await page.locator('#btn-solve').click();
    await page.waitForTimeout(900);
    await page.locator('#btn-new').click();
    await page.waitForFunction(() => window.QW.puzzle.seed !== '10M-CANCEL');
    await page.waitForTimeout(1500);
    expect(await patchCount(page)).toBe(0);
    await expect(page.locator('#solve-label')).toHaveText('Solve');
    await expect(page.locator('#board.solving')).toHaveCount(0);
  });
});

test.describe('settings, seeds and persistence', () => {
  test('(8) switching size and difficulty regenerates a verified board', async ({ page }) => {
    await open(page, '7M-JULIET');
    await page.locator('#btn-settings').click();
    for (const [size, diff] of [['5', 'easy'], ['10', 'hard'], ['8', 'medium'], ['6', 'hard']] as const) {
      await page.locator(`#seg-size button[data-v="${size}"]`).click();
      await page.locator(`#seg-diff button[data-v="${diff}"]`).click();
      const P = await puzzle(page);
      expect(P.rows).toBe(Number(size));
      expect(P.difficulty).toBe(diff);
      await expect(page.locator('#board .cell')).toHaveCount(Number(size) ** 2);
      expect(P.seed).toMatch(new RegExp(`^${size}${diff[0].toUpperCase()}-`));
      expect(await page.evaluate(() => {
        const p = window.QW.puzzle;
        return window.QuiltEngine.solve(p.rows, p.cols, p.clues, { limit: 2 }).count;
      })).toBe(1);
      if (diff === 'easy') expect(P.clues.every((c) => c.showArea && c.showBadge)).toBe(true);
    }
    await page.locator('label.toggle:has(#opt-freeform)').click();
    const P = await puzzle(page);
    expect(P.freeform).toBe(true);
    expect(P.seed).toMatch(/F-/);
    expect(P.clues.some((c) => c.badge === 'free')).toBe(true);
  });

  test('(9) New Puzzle makes a different verified board; a seed replays the old one', async ({ page }) => {
    await open(page, '7M-KILO10');
    const sig1 = await boardSig(page);
    await page.locator('#btn-new').click();
    await page.waitForFunction(() => window.QW.puzzle.seed !== '7M-KILO10');
    expect(await boardSig(page)).not.toBe(sig1);
    expect(await page.evaluate(() => { const p = window.QW.puzzle; return window.QuiltEngine.solve(p.rows, p.cols, p.clues).count; })).toBe(1);
    await page.locator('#btn-settings').click();
    await page.locator('#seed-input').fill('7m-kilo10');
    await page.locator('#seed-form button[type=submit]').click();
    await page.waitForFunction(() => window.QW.puzzle.seed === '7M-KILO10');
    expect(await boardSig(page)).toBe(sig1);
    expect(new URL(page.url()).hash).toBe('#7M-KILO10');
  });

  test('a seed in the URL hash opens that board, and changing the hash switches boards', async ({ page }) => {
    await open(page, '6M-HASH01');
    await expect(page.locator('#seed-text')).toHaveText('6M-HASH01');
    await page.evaluate(() => { location.hash = '#8E-HASH02'; });
    await expect(page.locator('#seed-text')).toHaveText('8E-HASH02');
    await expect(page.locator('#board .cell')).toHaveCount(64);
  });

  test('progress survives a reload', async ({ page }) => {
    await open(page, '8M-SAVE01');
    const P = await puzzle(page);
    for (const s of P.solution.slice(0, 2)) await playPatch(page, P, s);
    await page.reload();
    await page.waitForFunction(() => Boolean(window.QW?.puzzle));
    await expect(page.locator('#seed-text')).toHaveText('8M-SAVE01');
    expect(await patchCount(page)).toBe(2);
  });

  test('no-hint mode hides Hint and Solve; the timer can be hidden', async ({ page }) => {
    await open(page, '7M-HARDC1');
    await page.locator('#btn-settings').click();
    await page.locator('label.toggle:has(#opt-hardcore)').click();
    await page.locator('label.toggle:has(#opt-timer)').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#btn-hint')).toBeHidden();
    await expect(page.locator('#btn-solve')).toBeHidden();
    await expect(page.locator('#timer-wrap')).toHaveClass(/hidden-timer/);
  });

  test('copying the seed puts it on the clipboard', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page, '7E-CLIP01');
    await page.locator('#seed-chip').click();
    await expect(page.locator('#toast')).toContainText('7E-CLIP01 copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('7E-CLIP01');
  });

  test('the games button links back to the homepage', async ({ page }) => {
    await open(page, '7E-HOME01');
    await page.locator('#btn-home').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('h1')).toContainText('logic puzzles');
  });
});

test.describe('mobile @mobile', () => {
  test('touch drag places a patch and a tap removes it; no horizontal overflow', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP touch events');
    await open(page, '6E-TOUCH1');
    const P = await puzzle(page);
    const s = P.solution.find((x) => x.cells.length >= 2 && P.clues[x.clue].badge !== 'free')!;
    const at = await geom(page);
    const a = at(s.cells[0]), b = at(s.cells[s.cells.length - 1]);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
    for (let k = 1; k <= 6; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * k) / 6, y: a.y + ((b.y - a.y) * k) / 6 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await patchCount(page)).toBe(1);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x, y: b.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await patchCount(page)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

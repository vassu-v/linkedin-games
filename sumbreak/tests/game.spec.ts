/* Twine end-to-end specs: the built page in Chromium with real pointer input. */
import { test as base, expect, type Page } from '@playwright/test';
import * as T from '../src/engine.ts';
import type { Move, Puzzle } from '../src/engine.ts';

const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await use(errors);
    expect(errors, 'no page errors').toEqual([]);
  }, { auto: true }],
});

/* ------------------------------------------------------------ helpers */
async function open(page: Page, code: string): Promise<void> {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('init')) {
      sessionStorage.setItem('init', '1');
      localStorage.setItem('tw-settings', JSON.stringify({ seenHelp: true, sound: false }));
    }
  });
  await page.goto(`/sumbreak/#${code}`);
  // Boards are generated in a worker, so wait for this one (not the previous board).
  await page.waitForFunction((c) => window.TW?.puzzle?.seed === c, code.toUpperCase());
}
const puzzle = (page: Page): Promise<Puzzle> => page.evaluate(() => JSON.parse(JSON.stringify(window.TW.puzzle)));
const cells = (page: Page): Promise<number[]> => page.evaluate(() => window.TW.state.cells.slice());
async function centre(page: Page, i: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator('#board').boundingBox())!;
  const n = Number(await page.locator('#board').getAttribute('data-n'));
  return { x: box.x + ((i % n) + 0.5) * (box.width / n), y: box.y + (Math.floor(i / n) + 0.5) * (box.height / n) };
}
async function drag(page: Page, [s, d]: Move): Promise<void> {
  const a = await centre(page, s), b = await centre(page, d);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(40);
}
async function tapCell(page: Page, i: number): Promise<void> {
  const p = await centre(page, i);
  await page.mouse.click(p.x, p.y);
}
/** A sequence of legal moves from `start` that ends in a dead end (found by DFS). */
function deadLine(start: number[], n: number): Move[] | null {
  const path: Move[] = [];
  const rec = (b: number[], depth: number): boolean => {
    if (T.isDead(b, n)) return true;
    if (depth > 6) return false;
    for (const m of T.legalMoves(b, n)) {
      path.push(m);
      if (rec(T.applyMove(b, m), depth + 1)) return true;
      path.pop();
    }
    return false;
  };
  return rec(start, 0) ? path.slice() : null;
}

/* ------------------------------------------------------------- tests */
test.describe('Twine board', () => {
  test('(1) loads fully occupied at the chosen size', async ({ page }) => {
    await open(page, '4M-ALPHA1');
    const p = await puzzle(page);
    await expect(page.locator('#board .cell')).toHaveCount(16);
    await expect(page.locator('#board .tile')).toHaveCount(16);
    expect(T.tileCount(p.cells)).toBe(16);
    await expect(page.locator('#seed-text')).toHaveText('4M-ALPHA1');
    await expect(page.locator('#mode-chip')).toHaveText('4×4 · Medium');
    await expect(page.locator('#progress')).toHaveText('16 tiles left · 15 merges to go');
    const b = await page.locator('.cell').first().boundingBox();
    expect(Math.abs(b!.width - b!.height)).toBeLessThan(1);
  });

  test('first visit opens How to play', async ({ page }) => {
    await page.goto('/sumbreak/#3E-HELLO1');
    await expect(page.locator('#help-modal')).toHaveClass(/open/);
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.locator('#help-modal')).not.toHaveClass(/open/);
  });
});

test.describe('merging', () => {
  test('(2) dragging onto an equal neighbour merges: sum on the destination, source empty', async ({ page }) => {
    await open(page, '4E-BRAVO2');
    const before = await cells(page);
    const m = T.legalMoves(before, 4).find(([s, d]) => before[s] > 0 && before[d] > 0)!;
    await drag(page, m);
    const after = await cells(page);
    expect(after[m[1]]).toBe(before[m[0]] * 2);
    expect(after[m[0]]).toBe(0);
    await expect(page.locator(`.cell[data-i="${m[0]}"] .tile`)).toHaveCount(0);
    await expect(page.locator(`.cell[data-i="${m[1]}"] .tile`)).toHaveText(String(before[m[0]] * 2));
    await expect(page.locator('#progress')).toHaveText('15 tiles left · 14 merges to go');
  });

  test('(3) unequal and diagonal merges are refused and the board is unchanged', async ({ page }) => {
    await open(page, '4E-CHARL3');
    const b = await cells(page);
    let unequal: Move | null = null, diagonal: Move | null = null;
    for (let i = 0; i < 16; i++) for (const j of [i + 1, i + 4]) {
      if (j < 16 && T.adjacent(i, j, 4) && b[i] > 0 && b[j] > 0 && b[i] !== b[j]) unequal ??= [i, j];
    }
    for (let i = 0; i < 12; i++) if (i % 4 < 3) diagonal ??= [i, i + 5];
    await drag(page, unequal!);
    await expect(page.locator('#toast')).toHaveText('Numbers must be identical.');
    await expect(page.locator('#board')).toHaveClass(/shake/);
    await drag(page, diagonal!);
    await expect(page.locator('#toast')).toHaveText('Only up, down, left or right.');
    expect(await cells(page)).toEqual(b);
  });

  test('(4) wildcards: a number onto +k adds, onto ×k multiplies; two wildcards never merge', async ({ page }) => {
    // Find seeds whose boards offer a number->wildcard merge of each kind, and one with two touching wildcards.
    let plusCase: { code: string; m: Move } | null = null, timesCase: { code: string; m: Move } | null = null;
    let pairCase: { code: string; m: Move } | null = null;
    for (let k = 0; k < 200 && !(plusCase && timesCase && pairCase); k++) {
      const code = `5EWW-WILD${k}`;
      const p = T.generate({ size: 5, difficulty: 'easy', wildcards: 'many', code });
      for (const [s, d] of T.legalMoves(p.cells, 5)) {
        if (p.cells[s] > 0 && p.cells[d] < 0) {
          if (T.wildOf(p.cells[d]).op === '+') plusCase ??= { code, m: [s, d] };
          else timesCase ??= { code, m: [s, d] };
        }
      }
      for (let i = 0; i < 25; i++) for (const j of [i + 1, i + 5]) {
        if (j < 25 && T.adjacent(i, j, 5) && p.cells[i] < 0 && p.cells[j] < 0) pairCase ??= { code, m: [i, j] };
      }
    }
    for (const c of [plusCase!, timesCase!]) {
      await open(page, c.code);
      const b = await cells(page);
      await drag(page, c.m);
      const after = await cells(page);
      expect(after[c.m[1]]).toBe(T.mergeValue(b[c.m[0]], b[c.m[1]]));
      expect(after[c.m[1]]).toBeGreaterThan(0);                     // a plain number now
      expect(after[c.m[0]]).toBe(0);
      await page.evaluate(() => sessionStorage.clear());
    }
    expect(pairCase, 'a board with two touching wildcards').not.toBeNull();
    await open(page, pairCase!.code);
    const b = await cells(page);
    await drag(page, pairCase!.m);
    await expect(page.locator('#toast')).toHaveText('Two wildcards can’t merge.');
    expect(await cells(page)).toEqual(b);
  });

  test('tap-tap merges, and the legal destinations light up after the first tap', async ({ page }) => {
    await open(page, '4E-TAPTAP');
    const b = await cells(page);
    const m = T.legalMoves(b, 4)[0];
    await tapCell(page, m[0]);
    await expect(page.locator(`.cell[data-i="${m[0]}"]`)).toHaveClass(/selected/);
    await expect(page.locator('#board')).not.toHaveClass(/kbd/);        // no keyboard ring after a tap
    const targets = T.legalMoves(b, 4).filter(([s]) => s === m[0]).map(([, d]) => d).sort((x, y) => x - y);
    const lit = await page.$$eval('.cell.target', (els) => els.map((e) => Number((e as HTMLElement).dataset.i)).sort((x, y) => x - y));
    expect(lit).toEqual(targets);
    await tapCell(page, m[1]);                                         // animates, then merges
    await expect.poll(async () => (await cells(page))[m[1]]).toBe(T.mergeValue(b[m[0]], b[m[1]]));
  });

  test('keyboard: arrows move focus, Enter picks and merges, Backspace undoes', async ({ page }) => {
    await open(page, '4E-KEYS01');
    const b = await cells(page);
    const m = T.legalMoves(b, 4)[0];
    await page.locator('#board').focus();
    const go = async (from: number, to: number) => {
      const key = (dr: number, dc: number) => (dr < 0 ? 'ArrowUp' : dr > 0 ? 'ArrowDown' : dc < 0 ? 'ArrowLeft' : 'ArrowRight');
      let cur = from;
      while (cur !== to) {
        const dr = Math.sign(Math.floor(to / 4) - Math.floor(cur / 4)), dc = Math.sign((to % 4) - (cur % 4));
        await page.keyboard.press(key(dr, dr ? 0 : dc));
        cur += dr ? dr * 4 : dc;
      }
    };
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');                            // back on square 0
    await expect(page.locator('#board')).toHaveClass(/kbd/);           // keyboard focus ring shown
    await go(0, m[0]);
    await page.keyboard.press('Enter');
    await go(m[0], m[1]);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await cells(page))[m[1]]).toBe(T.mergeValue(b[m[0]], b[m[1]]));
    await page.keyboard.press('Backspace');
    await expect.poll(() => cells(page)).toEqual(b);
  });
});

test.describe('winning and dead ends', () => {
  for (const code of ['3M-ECHO55', '4HW-FOX66', '5E-GOLF77']) {
    test(`(5) playing the stored solution wins and stops the timer [${code}]`, async ({ page }) => {
      await open(page, code);
      const p = await puzzle(page);
      await drag(page, p.solution[0]);
      await page.waitForTimeout(1100);
      for (const m of p.solution.slice(1)) await drag(page, m);
      await expect(page.locator('#win-modal')).toHaveClass(/open/);
      await expect(page.locator('#win-tile')).toHaveText(String(p.target));
      await expect(page.locator('#win-facts')).toContainText(`Final tile ${p.target}`);
      const t1 = await page.locator('#timer').textContent();
      expect(await page.evaluate(() => window.TW.elapsed())).toBeGreaterThanOrEqual(1000);
      await page.waitForTimeout(1200);
      await expect(page.locator('#timer')).toHaveText(t1!);
      await expect(page.locator('#share-preview')).toContainText(`Seed ${code}`);
      await expect(page.locator('#progress')).toHaveText(`Solved in ${p.solution.length} merges`);
    });
  }

  test('(6) a dead end shows "No more merges"; Last good move restores a solvable board', async ({ page }) => {
    let found: { code: string; line: Move[] } | null = null;
    for (let k = 0; k < 60 && !found; k++) {
      const code = `3H-DEAD${k}`;
      const p = T.generate({ size: 3, difficulty: 'hard', code });
      const line = deadLine(p.cells, 3);
      if (line) found = { code, line };
    }
    expect(found).not.toBeNull();
    await open(page, found!.code);
    for (const m of found!.line) await drag(page, m);
    await expect(page.locator('#notice')).toBeVisible();
    await expect(page.locator('#notice-text')).toHaveText('No more merges.');
    await expect(page.locator('#notice')).toHaveClass(/dead/);
    const stranded = await page.locator('.cell.stranded').count();
    expect(stranded).toBe(T.tileCount(await cells(page)));
    await page.getByRole('button', { name: 'Last good move' }).click();
    await expect(page.locator('#notice')).toBeHidden();
    const now = await cells(page);
    expect(T.isSolvable(now, 3)).toBe(true);
    expect(T.tileCount(now)).toBeLessThanOrEqual(9);
  });

  test('Reset from the dead-end panel returns to the start', async ({ page }) => {
    let found: { code: string; line: Move[] } | null = null;
    for (let k = 0; k < 60 && !found; k++) {
      const code = `3H-RST${k}`;
      const line = deadLine(T.generate({ size: 3, difficulty: 'hard', code }).cells, 3);
      if (line) found = { code, line };
    }
    await open(page, found!.code);
    const start = await cells(page);
    for (const m of found!.line) await drag(page, m);
    await page.locator('#notice').getByRole('button', { name: 'Reset' }).click();
    expect(await cells(page)).toEqual(start);
  });
});

test.describe('assists', () => {
  test('(7) Undo restores the previous board exactly; Hint suggests a move that keeps it solvable', async ({ page }) => {
    await open(page, '4M-UNDO77');
    const p = await puzzle(page);
    const start = await cells(page);
    await drag(page, p.solution[0]);
    const mid = await cells(page);
    await drag(page, p.solution[1]);
    await page.locator('#btn-undo').click();
    expect(await cells(page)).toEqual(mid);
    await page.locator('#btn-undo').click();
    expect(await cells(page)).toEqual(start);

    await page.locator('#btn-hint').click();
    await expect(page.locator('#notice-text')).toContainText('Merge the');
    const src = Number(await page.locator('.cell.hint-src').getAttribute('data-i'));
    const dst = Number(await page.locator('.cell.hint-dst').getAttribute('data-i'));
    expect(T.moveError(start, 4, src, dst)).toBeNull();
    expect(T.isSolvable(T.applyMove(start, [src, dst]), 4)).toBe(true);
  });

  test('Hint from an already lost position offers Last good move', async ({ page }) => {
    // play into a position that is lost but not yet dead
    let found: { code: string; m: Move } | null = null;
    for (let k = 0; k < 80 && !found; k++) {
      const code = `4H-LOST${k}`;
      const p = T.generate({ size: 4, difficulty: 'hard', code });
      const m = T.legalMoves(p.cells, 4).find((mv) => {
        const next = T.applyMove(p.cells, mv);
        return !T.isDead(next, 4) && !T.isSolvable(next, 4);
      });
      if (m) found = { code, m };
    }
    await open(page, found!.code);
    await drag(page, found!.m);
    await page.locator('#btn-hint').click();
    await expect(page.locator('#notice-text')).toContainText('can’t be finished from here');
    await page.locator('#notice').getByRole('button', { name: 'Last good move' }).click();
    expect(T.isSolvable(await cells(page), 4)).toBe(true);
  });

  test('Solve (tap twice) finishes the board with explained steps; Skip jumps to the end; no stats', async ({ page }) => {
    await open(page, '4H-SOLVE11');
    const p = await puzzle(page);
    await drag(page, p.solution[0]);                                    // start from a played position
    await page.locator('#btn-solve').click();
    await expect(page.locator('#solve-label')).toHaveText('Sure?');
    expect(T.tileCount(await cells(page))).toBe(15);                    // first tap only arms
    await page.locator('#btn-solve').click();
    await expect(page.locator('#solve-label')).toHaveText('Skip');
    await expect(page.locator('#toast')).not.toHaveClass(/show/);
    await expect(page.locator('#notice .step-no')).toHaveText(/^1\/\d+$/);
    await expect(page.locator('#notice-text')).toContainText(/^1\/\d+Merge the .+ (up|down|left|right) into the /);
    await expect(page.locator('.cell.hint-src')).toHaveCount(1);
    // the solver's tiles can't be dragged while it works
    const before = await cells(page);
    const m = T.legalMoves(before, 4)[0];
    await drag(page, m);
    await page.waitForTimeout(150);
    await page.locator('#btn-solve').click();                           // Skip
    await page.waitForFunction(() => window.TW.state.solved);
    const end = await cells(page);
    expect(T.tileCount(end)).toBe(1);
    expect(end.find((v) => v !== 0)).toBe(p.target);
    await expect(page.locator('#progress')).toHaveText(/^Solved by the solver in 15 merges$/);
    await expect(page.locator('#notice-text')).toContainText(/graded Hard: \d+% of the merges along the way were traps/);
    await expect(page.locator('#win-modal')).not.toHaveClass(/open/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tw-stats') ?? '{"solved":0}').solved)).toBe(0);
    await expect(page.locator('#btn-solve')).toBeDisabled();
    await page.reload();
    await page.waitForFunction(() => Boolean(window.TW?.puzzle));
    expect(await page.evaluate(() => window.TW.state.autoSolved)).toBe(true);
    await expect(page.locator('#progress')).toHaveText(/^Solved by the solver/);
  });

  test('Solve from a lost position rewinds to the last good one first', async ({ page }) => {
    let found: { code: string; m: Move } | null = null;
    for (let k = 0; k < 80 && !found; k++) {
      const code = `4H-SLOST${k}`;
      const p = T.generate({ size: 4, difficulty: 'hard', code });
      const m = T.legalMoves(p.cells, 4).find((mv) => {
        const next = T.applyMove(p.cells, mv);
        return !T.isDead(next, 4) && !T.isSolvable(next, 4);
      });
      if (m) found = { code, m };
    }
    await open(page, found!.code);
    await drag(page, found!.m);
    await page.locator('#btn-solve').click();
    await page.locator('#btn-solve').click();
    await expect(page.locator('#notice-text')).toContainText('Rewinding to the last one that can');
    await page.locator('#btn-solve').click();                           // Skip
    await page.waitForFunction(() => window.TW.state.solved);
    expect(T.tileCount(await cells(page))).toBe(1);
  });

  test('New puzzle in the middle of a solve cancels it cleanly', async ({ page }) => {
    await open(page, '5M-CANCEL');
    await page.locator('#btn-solve').click();
    await page.locator('#btn-solve').click();
    await page.waitForTimeout(1200);
    await page.locator('#btn-new').click();
    await page.waitForFunction(() => window.TW.puzzle.seed !== '5M-CANCEL');
    await page.waitForTimeout(1500);
    const now = await cells(page);
    expect(T.tileCount(now)).toBe(now.length);                          // fresh, untouched board
    await expect(page.locator('#solve-label')).toHaveText('Solve');
    await expect(page.locator('#board.solving')).toHaveCount(0);
  });

  test('progress survives a reload', async ({ page }) => {
    await open(page, '4M-SAVE01');
    const p = await puzzle(page);
    await drag(page, p.solution[0]);
    await drag(page, p.solution[1]);
    const before = await cells(page);
    await page.reload();
    await page.waitForFunction(() => Boolean(window.TW?.puzzle));
    expect(await cells(page)).toEqual(before);
  });
});

test.describe('settings and seeds', () => {
  test('(8) New puzzle makes a different board; the old seed reproduces it', async ({ page }) => {
    await open(page, '4M-KILO10');
    const first = await cells(page);
    await page.locator('#btn-new').click();
    await page.waitForFunction(() => window.TW.puzzle.seed !== '4M-KILO10');
    const second = await cells(page);
    expect(second).not.toEqual(first);
    expect(T.isSolvable(second, Math.sqrt(second.length))).toBe(true);
    await page.locator('#btn-settings').click();
    await page.locator('#seed-input').fill('4m-kilo10');
    await page.locator('#seed-form button[type=submit]').click();
    await page.waitForFunction(() => window.TW.puzzle.seed === '4M-KILO10');
    expect(await cells(page)).toEqual(first);
    expect(new URL(page.url()).hash).toBe('#4M-KILO10');
  });

  test('(9) switching size, difficulty, wildcards and numbers regenerates a valid board', async ({ page }) => {
    await open(page, '4M-JULIET');
    await page.locator('#btn-settings').click();
    const combos = [['3', 'easy', 'off', 'pow2'], ['6', 'hard', 'few', 'pow2'], ['5', 'medium', 'many', 'mixed'], ['4', 'easy', 'few', 'mixed']] as const;
    for (const [size, diff, wild, flav] of combos) {
      await page.locator(`#seg-size button[data-v="${size}"]`).click();
      await page.locator(`#seg-diff button[data-v="${diff}"]`).click();
      await page.locator(`#seg-wild button[data-v="${wild}"]`).click();
      await page.locator(`#seg-flavour button[data-v="${flav}"]`).click();
      // Generation runs in a worker: wait for the board made with these settings.
      await page.waitForFunction(([sz, d, w, f]) => {
        const q = window.TW.puzzle;
        return q.size === Number(sz) && q.difficulty === d && q.wildcards === w && q.flavour === f;
      }, [size, diff, wild, flav] as const);
      const p = await puzzle(page);
      const n = Number(size);
      expect([p.size, p.difficulty, p.wildcards, p.flavour]).toEqual([n, diff, wild, flav]);
      await expect(page.locator('#board .tile')).toHaveCount(n * n);
      expect(T.isSolvable(p.cells, n)).toBe(true);
      expect(p.cells.filter((v) => v < 0).length).toBeLessThanOrEqual(T.wildLimit(wild, n));
    }
  });

  test('the games button goes back to the homepage', async ({ page }) => {
    await open(page, '3E-HOME01');
    await page.locator('#btn-home').click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('generation off the main thread', () => {
  // One of the slowest 6×6 seeds in the 1000-seed sweep: about 3 s to generate.
  const SLOW = '6EWW-G922';

  test('a slow 6×6 board generates in a worker while the page stays responsive', async ({ page }) => {
    test.slow();
    await open(page, '4M-KILO10');
    // Record the longest gap between animation frames while the board is woven.
    await page.evaluate(() => {
      const w = window as unknown as { gaps: number[]; stopGaps: boolean };
      w.gaps = [];
      w.stopGaps = false;
      let last = performance.now();
      const tick = (now: number) => { w.gaps.push(now - last); last = now; if (!w.stopGaps) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await page.evaluate((code) => window.TW.load(code), SLOW);
    await expect(page.locator('#weaving')).toBeVisible();
    // Input still works while it weaves.
    await page.locator('#btn-settings').click();
    await expect(page.locator('#settings-modal')).toHaveClass(/open/);
    await page.locator('#seed-input').fill('typing works');
    await expect(page.locator('#seed-input')).toHaveValue('typing works');
    await expect(page.locator('#weaving')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForFunction((code) => window.TW.puzzle.seed === code, SLOW, { timeout: 30_000 });
    await expect(page.locator('#weaving')).toBeHidden();
    const longest = await page.evaluate(() => {
      const w = window as unknown as { gaps: number[]; stopGaps: boolean };
      w.stopGaps = true;
      return Math.max(...w.gaps);
    });
    expect(longest, 'no long main-thread stall').toBeLessThan(600);
    // The worker's board is the same one the engine makes for that seed.
    expect(await cells(page)).toEqual(T.generate(T.parseCode(SLOW)!).cells);
    await expect(page.locator('#board .tile')).toHaveCount(36);
  });

  test('without workers, boards are generated on the main thread instead', async ({ page }) => {
    await page.addInitScript(() => { Reflect.deleteProperty(window, 'Worker'); });
    await open(page, '5M-NOWORK');
    expect(await page.evaluate(() => typeof Worker)).toBe('undefined');
    expect(await cells(page)).toEqual(T.generate(T.parseCode('5M-NOWORK')!).cells);
    await page.locator('#btn-new').click();
    await page.waitForFunction(() => window.TW.puzzle.seed !== '5M-NOWORK');
    await expect(page.locator('#weaving')).toBeHidden();
    await expect(page.locator('#board .tile')).toHaveCount(25);
  });

  test('only the last board asked for is shown when several are requested quickly', async ({ page }) => {
    await open(page, '4M-KILO10');
    await page.evaluate(() => { window.TW.load('6EWW-G922'); window.TW.load('3E-LAST01'); });
    await page.waitForFunction(() => window.TW.puzzle.seed === '3E-LAST01');
    await page.waitForTimeout(4000);                                     // the slow board finishes meanwhile
    expect(await page.evaluate(() => window.TW.puzzle.seed)).toBe('3E-LAST01');
    await expect(page.locator('#board .tile')).toHaveCount(9);
  });
});

test.describe('mobile @mobile', () => {
  test('touch drag merges; the status chips fit on a phone', async ({ page }) => {
    await open(page, '4MW-TOUCH1');
    const b = await cells(page);
    const m = T.legalMoves(b, 4)[0];
    const a = await centre(page, m[0]), z = await centre(page, m[1]);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
    for (let k = 1; k <= 6; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((z.x - a.x) * k) / 6, y: a.y + ((z.y - a.y) * k) / 6 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect((await cells(page))[m[1]]).toBe(T.mergeValue(b[m[0]], b[m[1]]));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const chip = await page.locator('#seed-chip').boundingBox();
    expect(chip!.x + chip!.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  });
});

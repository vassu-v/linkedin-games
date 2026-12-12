/* Shared Playwright helpers for the Quiltwork E2E specs. */
import { test as base, expect, type Page } from '@playwright/test';
import type { Clue, Patch } from '../src/engine.ts';

export interface PuzzleView {
  rows: number; cols: number; seed: string; difficulty: string; freeform: boolean;
  clues: Clue[]; solution: Patch[];
}

/** `test` that fails if the page logs an error or throws. */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await use(errors);
    expect(errors, 'no page errors').toEqual([]);
  }, { auto: true }],
});
export { expect };

/** Open a board by seed with a clean profile (help seen, sound off). */
export async function open(page: Page, code?: string): Promise<void> {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('init')) {
      sessionStorage.setItem('init', '1');
      localStorage.setItem('qw-settings', JSON.stringify({ seenHelp: true, sound: false }));
    }
  });
  await page.goto(`/patches/${code ? `#${code}` : ''}`);
  // Boards are generated in a worker, so wait for this one (not the previous board).
  if (code) await page.waitForFunction((c) => window.QW?.puzzle?.seed === c, code.toUpperCase());
  else await page.waitForFunction(() => Boolean(window.QW?.puzzle));
}

export const puzzle = (page: Page): Promise<PuzzleView> => page.evaluate(() => {
  const p = window.QW.puzzle;
  return { rows: p.rows, cols: p.cols, seed: p.seed, difficulty: p.difficulty, freeform: p.freeform, clues: p.clues, solution: p.solution };
});

/** Screen coordinates of a cell's centre. */
export async function geom(page: Page): Promise<(i: number) => { x: number; y: number }> {
  const box = await page.locator('#board').boundingBox();
  if (!box) throw new Error('board not visible');
  const { rows, cols } = await puzzle(page);
  const cw = box.width / cols, ch = box.height / rows;
  return (i) => ({ x: box.x + ((i % cols) + 0.5) * cw, y: box.y + (Math.floor(i / cols) + 0.5) * ch });
}

export async function drag(page: Page, from: number, to: number, steps = 5): Promise<void> {
  const at = await geom(page);
  const a = at(from), b = at(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

export async function paint(page: Page, path: number[]): Promise<void> {
  const at = await geom(page);
  const a = at(path[0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (const c of path.slice(1)) { const p = at(c); await page.mouse.move(p.x, p.y, { steps: 2 }); }
  await page.mouse.up();
}

export async function tap(page: Page, cell: number): Promise<void> {
  const p = (await geom(page))(cell);
  await page.mouse.click(p.x, p.y);
}

/** A walk through a connected cell set starting at `start` (may revisit cells). */
export function walk(cells: readonly number[], start: number, cols: number): number[] {
  const set = new Set(cells), seen = new Set<number>(), out: number[] = [];
  const dfs = (c: number): void => {
    seen.add(c); out.push(c);
    for (const n of [c - cols, c + cols, c % cols ? c - 1 : -1, c % cols < cols - 1 ? c + 1 : -1]) {
      if (set.has(n) && !seen.has(n)) { dfs(n); out.push(c); }
    }
  };
  dfs(start);
  return out;
}

/** Draw one solution patch the way a player would. */
export async function playPatch(page: Page, P: PuzzleView, s: Patch): Promise<void> {
  const cl = P.clues[s.clue];
  if (cl.badge === 'free' && cl.showBadge) return paint(page, walk(s.cells, cl.r * P.cols + cl.c, P.cols));
  return drag(page, s.cells[0], s.cells[s.cells.length - 1]);
}

export const patchCount = (page: Page) => page.evaluate(() => window.QW.state.patches.length);

export const cellState = (page: Page, i: number) => page.evaluate((i) => {
  const el = document.querySelector<HTMLElement>(`.cell[data-i="${i}"]`)!;
  return {
    inPatch: el.classList.contains('in-patch'),
    bg: getComputedStyle(el.querySelector('.fill')!).backgroundColor,
    patch: el.dataset.patch,
  };
}, i);

export const boardSig = (page: Page) => page.evaluate(() =>
  JSON.stringify(window.QW.puzzle.clues.map((c) => [c.r, c.c, c.area, c.badge, c.showArea, c.showBadge])));

export const solutionKey = (patches: readonly Patch[]) => patches.map((x) => `${x.clue}:${x.cells.join(',')}`).sort();

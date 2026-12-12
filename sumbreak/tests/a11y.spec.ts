/* Twine accessibility: axe in every main state, announcements, modal focus. */
import { test as base, expect, type Page } from '@playwright/test';
import type { Move, Puzzle } from '../src/engine.ts';
import { expectNoAxeViolations } from '../../shared/tests/axe.ts';

const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await use(errors);
    expect(errors, 'no page errors').toEqual([]);
  }, { auto: true }],
});

async function open(page: Page, code: string): Promise<void> {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('init')) {
      sessionStorage.setItem('init', '1');
      localStorage.setItem('tw-settings', JSON.stringify({ seenHelp: true, sound: false }));
    }
  });
  await page.goto(`/sumbreak/#${code}`);
  await page.waitForFunction((c) => window.TW?.puzzle?.seed === c, code);
}
async function drag(page: Page, [s, d]: Move): Promise<void> {
  const box = (await page.locator('#board').boundingBox())!;
  const n = Number(await page.locator('#board').getAttribute('data-n'));
  const at = (i: number) => ({ x: box.x + ((i % n) + 0.5) * (box.width / n), y: box.y + (Math.floor(i / n) + 0.5) * (box.height / n) });
  await page.mouse.move(at(s).x, at(s).y);
  await page.mouse.down();
  await page.mouse.move(at(d).x, at(d).y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(60);
}

test.describe('accessibility', () => {
  for (const scheme of ['light', 'dark'] as const) test(`axe (${scheme}): fresh board, mid-game, help, settings, stats and win`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, '4M-ACCESS');
    await expectNoAxeViolations(page, `${scheme} fresh board`);
    const p: Puzzle = await page.evaluate(() => JSON.parse(JSON.stringify(window.TW.puzzle)));
    await drag(page, p.solution[0]);
    await expectNoAxeViolations(page, `${scheme} mid-game`);
    for (const modal of ['help', 'settings', 'stats']) {
      await page.locator(`#btn-${modal}`).click();
      await expect(page.locator(`#${modal}-modal`)).toHaveClass(/open/);
      await expectNoAxeViolations(page, `${scheme} ${modal} modal`);
      await page.keyboard.press('Escape');
      await expect(page.locator(`#${modal}-modal`)).not.toHaveClass(/open/);
    }
    for (const m of p.solution.slice(1)) await drag(page, m);
    await expect(page.locator('#win-modal')).toHaveClass(/open/, { timeout: 5000 });
    await expectNoAxeViolations(page, `${scheme} win modal`);
  });

  test('merges are announced, tiles are labelled, the progress line is live', async ({ page }) => {
    await open(page, '4M-ACCESS');
    await expect(page.locator('#board [role="row"]')).toHaveCount(4);
    await expect(page.locator('#board [role="gridcell"]').first()).toHaveAttribute('aria-label', /^(Tile \d+|Wildcard .+|Empty)$/);
    await expect(page.locator('#progress')).toHaveAttribute('aria-live', 'polite');
    const p: Puzzle = await page.evaluate(() => JSON.parse(JSON.stringify(window.TW.puzzle)));
    await drag(page, p.solution[0]);
    await expect(page.locator('#sr-announce')).toHaveText(/^Merged .+ into .+: .+ at row \d, column \d\. 15 tiles left\.$/);
  });

  test('help modal: focus moves in, Tab stays in, Escape closes and returns focus', async ({ page }) => {
    await open(page, '4M-ACCESS');
    await page.locator('#btn-help').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#help-modal')).toHaveClass(/open/);
    for (let k = 0; k < 6; k++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.closest('#help-modal') !== null)).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#btn-help')).toBeFocused();
    expect(await page.locator('#help-modal').evaluate((m) => (m as HTMLElement).inert)).toBe(true);
  });
});

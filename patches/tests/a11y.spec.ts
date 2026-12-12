/* Quiltwork accessibility: axe in every main state, modal focus handling. */
import { test, expect, open, puzzle, playPatch } from './helpers.ts';
import { expectNoAxeViolations } from '../../shared/tests/axe.ts';

test.describe('accessibility', () => {
  for (const scheme of ['light', 'dark'] as const) test(`axe (${scheme}): fresh board, mid-game, help, settings, stats and win`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, '6M-ACCESS');
    await expectNoAxeViolations(page, `${scheme} fresh board`);
    const P = await puzzle(page);
    await playPatch(page, P, P.solution[0]);
    await expectNoAxeViolations(page, `${scheme} mid-game`);
    for (const [btn, modal] of [['#btn-help', 'help'], ['#btn-settings', 'settings'], ['#btn-stats', 'stats']]) {
      await page.locator(btn).click();
      await expect(page.locator(`#${modal}-modal`)).toHaveClass(/open/);
      await expectNoAxeViolations(page, `${scheme} ${modal} modal`);
      await page.keyboard.press('Escape');
      await expect(page.locator(`#${modal}-modal`)).not.toHaveClass(/open/);
    }
    for (const s of P.solution.slice(1)) await playPatch(page, P, s);
    await expect(page.locator('#win-modal')).toHaveClass(/open/);
    await expectNoAxeViolations(page, `${scheme} win modal`);
  });

  test('modals trap focus, close on Escape and give focus back', async ({ page }) => {
    await open(page, '6M-ACCESS');
    // Closed modals are out of the accessibility tree and the Tab order.
    await expect(page.locator('#settings-modal')).toHaveAttribute('aria-hidden', 'true');
    expect(await page.locator('#settings-modal').evaluate((m) => (m as HTMLElement).inert)).toBe(true);
    await page.locator('#btn-settings').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#settings-modal')).toHaveClass(/open/);
    expect(await page.evaluate(() => document.activeElement?.closest('#settings-modal') !== null)).toBe(true);
    for (let k = 0; k < 25; k++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.closest('#settings-modal') !== null), `Tab ${k}`).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('#settings-modal') !== null)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings-modal')).not.toHaveClass(/open/);
    await expect(page.locator('#btn-settings')).toBeFocused();
  });
});

/* Homepage, solver page and 404 accessibility (axe), plus reduced motion. */
import { test, expect } from '@playwright/test';
import { expectNoAxeViolations } from '../../shared/tests/axe.ts';

test.describe('accessibility', () => {
  for (const scheme of ['light', 'dark'] as const) test(`axe (${scheme}): homepage`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    await expectNoAxeViolations(page, `${scheme} homepage`);
  });

  for (const scheme of ['light', 'dark'] as const) test(`axe (${scheme}): solver page, empty, solved and with an error`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/solver/');
    await expectNoAxeViolations(page, 'solver page');
    await page.getByRole('button', { name: 'Solve' }).click();
    await expect(page.locator('#verdict')).toHaveText(/solution/);
    await expectNoAxeViolations(page, 'solver: Quiltwork solved');
    await page.getByRole('radio', { name: 'Twine' }).click();
    await page.getByRole('button', { name: 'Solve' }).click();
    await expect(page.locator('#step-count')).toHaveText(/Merge 1 of/);
    await expectNoAxeViolations(page, 'solver: Twine solved');
    await page.getByLabel('As text').fill('2 q\n2 2');
    await page.getByRole('button', { name: 'Solve' }).click();
    await expectNoAxeViolations(page, 'solver: error');
  });

  for (const scheme of ['light', 'dark'] as const) test(`axe (${scheme}): 404 page`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/no-such-page/');
    await expectNoAxeViolations(page, '404');
  });

  test('reduced motion turns animations and transitions off on every page', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    for (const path of ['/', '/patches/', '/sumbreak/', '/solver/']) {
      await page.goto(path);
      const slow = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of Array.from(document.querySelectorAll('*'))) {
          const cs = getComputedStyle(el);
          const dur = (v: string) => Math.max(...v.split(',').map((x) => parseFloat(x) * (x.trim().endsWith('ms') ? 1 : 1000)));
          if (dur(cs.animationDuration) > 10 || dur(cs.transitionDuration) > 10) out.push(`${el.tagName.toLowerCase()}.${(el as HTMLElement).className}`);
        }
        return out.slice(0, 5);
      });
      expect(slow, path).toEqual([]);
    }
    await context.close();
  });
});

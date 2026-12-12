/* Dark mode: follows the system, a toggle overrides it on every page, the
 * choice is applied before first paint, and theme-color follows along. */
import { test, expect, type Page } from '@playwright/test';

const bg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const metas = (page: Page) => page.locator('meta[name="theme-color"]').evaluateAll((ms) => ms.map((m) => [(m as HTMLMetaElement).media, (m as HTMLMetaElement).content]));

test.describe('theme', () => {
  test('with nothing saved, every page follows the system setting', async ({ page }) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const path of ['/', '/patches/', '/sumbreak/', '/solver/']) {
        await page.goto(path);
        expect(await page.evaluate(() => document.documentElement.dataset.theme ?? null), path).toBeNull();
        const [r] = (await bg(page)).match(/\d+/g)!.map(Number);
        if (scheme === 'dark') expect(r, `${path} dark background`).toBeLessThan(60);
        else expect(r, `${path} light background`).toBeGreaterThan(200);
      }
    }
    expect(await metas(page)).toEqual([['(prefers-color-scheme: light)', '#f4ede1'], ['(prefers-color-scheme: dark)', '#1c1915']]);
  });

  test('the toggle saves a choice that every page applies before first paint', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    const toggle = page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Dark mode' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Light mode' })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('pl-theme'))).toBe('dark');
    expect((await metas(page)).map(([, c]) => c)).toEqual(['#1c1915', '#1c1915']);

    // The head script sets the theme before any stylesheet or script runs.
    await page.addInitScript(() => {
      document.addEventListener('readystatechange', () => {
        if (document.readyState === 'interactive') (window as unknown as { early: string | undefined }).early = document.documentElement.dataset.theme;
      });
    });
    await page.evaluate(() => localStorage.setItem('qw-settings', JSON.stringify({ seenHelp: true, sound: false })));
    await page.goto('/patches/');
    expect(await page.evaluate(() => (window as unknown as { early: string | undefined }).early)).toBe('dark');
    await page.locator('#btn-settings').click();
    const box = page.locator('#opt-dark');
    await expect(box).toBeChecked();
    await page.locator('label.toggle:has(#opt-dark)').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.goto('/solver/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Dark mode' })).toBeVisible();
    // A saved light choice beats a dark system setting.
    await page.emulateMedia({ colorScheme: 'dark' });
    const [r] = (await bg(page)).match(/\d+/g)!.map(Number);
    expect(r).toBeGreaterThan(200);
  });
});

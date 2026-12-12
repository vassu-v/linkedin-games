/* Screenshot tests: key states of every page in light and dark, compared
 * with committed baselines (a small pixel threshold allows for antialiasing).
 * Baselines are per platform. Regenerate them with
 *   npx playwright test site/tests/visual.spec.ts --update-snapshots
 * and, for the Linux baselines CI uses, run the "Update screenshots" workflow. */
import { existsSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

async function ready(page: Page, url: string): Promise<void> {
  await page.addInitScript(() => {
    for (const k of ['qw-settings', 'tw-settings']) localStorage.setItem(k, JSON.stringify({ seenHelp: true, sound: false }));
  });
  await page.goto(url);
  await page.evaluate(async () => { await document.fonts.ready; });
  if (url.includes('/patches/')) await page.waitForFunction((c) => window.QW?.puzzle?.seed === c, url.split('#')[1]);
  if (url.includes('/sumbreak/')) await page.waitForFunction((c) => window.TW?.puzzle?.seed === c, url.split('#')[1]);
}

const STATES: { name: string; url: string; click?: string }[] = [
  { name: 'home', url: '/' },
  { name: 'quiltwork', url: '/patches/#6M-VISUAL' },
  { name: 'quiltwork-settings', url: '/patches/#6M-VISUAL', click: '#btn-settings' },
  { name: 'twine', url: '/sumbreak/#4M-VISUAL' },
  { name: 'twine-help', url: '/sumbreak/#4M-VISUAL', click: '#btn-help' },
  { name: 'solver', url: '/solver/#g=twine&b=2,2,4/8,4,4/8,16,16' },
];

test.describe('screenshots', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const s of STATES) {
      test(`${s.name} (${scheme})`, async ({ page }, info) => {
        const file = `${s.name}-${scheme}.png`;
        // A new platform has no baselines until the update workflow makes them.
        test.skip(!!process.env.CI && info.config.updateSnapshots === 'none' && !existsSync(info.snapshotPath(file)), `no ${process.platform} baseline yet`);
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await ready(page, s.url);
        if (s.click) await page.locator(s.click).click();
        await page.waitForTimeout(300);
        await expect(page).toHaveScreenshot(file, { fullPage: true, mask: [page.locator('#timer')] });
      });
    }
  }
});

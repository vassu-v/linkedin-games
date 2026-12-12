/* Homepage end-to-end specs. */
import { test as base, expect } from '@playwright/test';
import { GAMES, SITE, liveGames } from '../games.ts';

const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use, testInfo) => {
    const errors: string[] = [];
    // The 404 test requests a missing page on purpose; the browser logs that load.
    const expected404 = testInfo.title.includes('404');
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      if (expected404 && /status of 404/.test(m.text())) return;
      errors.push(m.text());
    });
    await use(errors);
    expect(errors, 'no page errors').toEqual([]);
  }, { auto: true }],
});

test.describe('homepage', () => {
  test('renders the hero, metadata and one card per registry entry', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(new RegExp(SITE.name));
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', SITE.description);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', `${SITE.url}/assets/og.png`);
    await expect(page.locator('h1')).toContainText('logic puzzles');
    await expect(page.locator('.card')).toHaveCount(GAMES.length);
    await expect(page.locator('.card.live')).toHaveCount(liveGames().length);
    for (const g of GAMES) {
      const card = page.locator(`.card[data-slug="${g.slug}"]`);
      await expect(card.locator('h3')).toHaveText(g.name);
      await expect(card.locator('.tags li')).toHaveCount(g.tags.length);
    }
    await expect(page.locator('.eyebrow')).toContainText(`${liveGames().length} puzzle live`);
    // the shared font actually loads
    expect(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('900 16px Nunito'); })).toBe(true);
  });

  test('the Quiltwork card shows a real board preview and opens the game', async ({ page }) => {
    await page.goto('/');
    const card = page.locator('.card[data-slug="patches"]');
    expect(await card.locator('.pv-patch').count()).toBeGreaterThanOrEqual(5);
    await card.getByRole('link', { name: /Play Quiltwork/ }).click();
    await expect(page).toHaveURL(/\/patches\/(#.*)?$/);
    await page.waitForFunction(() => Boolean((window as unknown as { QW?: { puzzle: unknown } }).QW?.puzzle));
    await expect(page.locator('#board .cell').first()).toBeVisible();
  });

  test('hero CTA goes to the first live game', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: `Play ${liveGames()[0].name}` }).first().click();
    await expect(page).toHaveURL(new RegExp(`/${liveGames()[0].slug}/`));
  });

  test('teaser cards are not links', async ({ page }) => {
    await page.goto('/');
    for (const g of GAMES.filter((x) => x.status === 'soon')) {
      await expect(page.locator(`.card[data-slug="${g.slug}"] a`)).toHaveCount(0);
    }
  });

  test('shows the player’s solved count from local stats', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('qw-stats', JSON.stringify({ solved: 4 })));
    await page.goto('/');
    await expect(page.locator('[data-stats-for="patches"]')).toHaveText('You’ve solved 4');
  });

  test('in-page navigation and the GitHub link (desktop width)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Why it’s fair' }).click();
    await expect(page).toHaveURL(/#why$/);
    await expect(page.locator('#why h2')).toBeInViewport();
    await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toHaveAttribute('href', SITE.repo);
  });

  test('unknown paths get the 404 page', async ({ page }) => {
    const res = await page.goto('/no-such-puzzle');
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toContainText('nowhere');
    await page.getByRole('link', { name: 'Back to the shelf' }).click();
    await expect(page.locator('.card').first()).toBeVisible();
  });

  test('works on a phone without horizontal overflow @mobile', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.card').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Games' })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

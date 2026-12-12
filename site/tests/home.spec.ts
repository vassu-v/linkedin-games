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
  test('renders the intro, metadata and one entry per registry game, in order', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(new RegExp(SITE.name));
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', SITE.description);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', `${SITE.url}/assets/og.png`);
    await expect(page.locator('h1')).toHaveText(SITE.name);
    await expect(page.locator('.lede')).toContainText('checked by a solver');
    await expect(page.locator('.game')).toHaveCount(GAMES.length);
    await expect(page.locator('.game.live')).toHaveCount(liveGames().length);
    const names = await page.locator('.game h3').allTextContents();
    expect(names).toEqual(GAMES.map((g) => g.name));
    for (const [i, g] of GAMES.entries()) {
      const row = page.locator(`.game[data-slug="${g.slug}"]`);
      await expect(row.locator('.num')).toHaveText(String(i + 1).padStart(2, '0'));
      if (g.status === 'live') await expect(row.locator('.facts')).toHaveText(g.tags.join(' · '));
    }
    expect(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('900 16px Nunito'); })).toBe(true);
  });

  test('no template filler: no badge pill, no icon feature grid, no slogan', async ({ page }) => {
    await page.goto('/');
    for (const sel of ['.eyebrow', '.features', '.hero-art', '.kicker', '.tags']) await expect(page.locator(sel)).toHaveCount(0);
    const text = (await page.locator('body').innerText()).toLowerCase();
    for (const phrase of ['over a coffee', 'built with care', 'no sign-up', 'seamless', 'delightful', '—']) {
      expect(text, phrase).not.toContain(phrase);
    }
  });

  for (const g of liveGames()) {
    test(`the ${g.name} entry shows a real board and opens the game`, async ({ page }) => {
      await page.goto('/');
      const row = page.locator(`.game[data-slug="${g.slug}"]`);
      expect(await row.locator('.pv-patch').count()).toBeGreaterThanOrEqual(5);
      await row.getByRole('link', { name: `Play ${g.name}` }).click();
      await expect(page).toHaveURL(new RegExp(`/${g.slug}/(#.*)?$`));
      await expect(page.locator('#board .cell').first()).toBeVisible();
    });
  }

  test('teaser entries are not links', async ({ page }) => {
    await page.goto('/');
    for (const g of GAMES.filter((x) => x.status === 'soon')) {
      await expect(page.locator(`.game[data-slug="${g.slug}"] a`)).toHaveCount(0);
    }
  });

  test('shows the player’s solved counts from each game’s local stats', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('qw-stats', JSON.stringify({ solved: 4 }));
      localStorage.setItem('tw-stats', JSON.stringify({ solved: 2 }));
    });
    await page.goto('/');
    await expect(page.locator('[data-stats-for="patches"]')).toHaveText('You’ve solved 4');
    await expect(page.locator('[data-stats-for="sumbreak"]')).toHaveText('You’ve solved 2');
  });

  test('navigation and the source link (desktop width)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'How boards are made' }).click();
    await expect(page).toHaveURL(/#notes$/);
    await expect(page.locator('#notes h2')).toBeInViewport();
    await expect(page.getByRole('link', { name: 'Source', exact: true })).toHaveAttribute('href', SITE.repo);
  });

  test('sitemap and robots list every live game', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain(`<loc>${SITE.url}/</loc>`);
    for (const g of liveGames()) expect(sitemap).toContain(`<loc>${SITE.url}/${g.slug}/</loc>`);
    expect(await (await request.get('/robots.txt')).text()).toContain(`Sitemap: ${SITE.url}/sitemap.xml`);
  });

  for (const g of liveGames()) {
    test(`the ${g.name} page has search and social tags with a working share image`, async ({ page, request }) => {
      await page.goto(`/${g.slug}/`);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE.url}/${g.slug}/`);
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', new RegExp(g.name));
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.{40,}/);
      const img = await page.locator('meta[property="og:image"]').getAttribute('content');
      expect(img).toBe(`${SITE.url}/${g.slug}/og.png`);
      const res = await request.get(`/${g.slug}/og.png`);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('image/png');
    });
  }

  test('unknown paths get the 404 page', async ({ page }) => {
    const res = await page.goto('/no-such-puzzle');
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toHaveText('Page not found');
    await page.getByRole('link', { name: 'Back to the games' }).click();
    await expect(page.locator('.game').first()).toBeVisible();
  });

  test('works on a phone without horizontal overflow @mobile', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.game').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Source', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

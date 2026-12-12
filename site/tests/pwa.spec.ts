/* PWA: manifest, icons, service worker, and full offline play. */
import { test, expect, type Page } from '@playwright/test';
import { liveGames } from '../games.ts';

const pngSize = (buf: Buffer) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

test.describe('installable app', () => {
  test('the manifest is complete and its icons are real PNGs of the stated size', async ({ request }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('manifest+json');
    const m = await res.json();
    expect(m).toMatchObject({ name: 'Puzzle Loom', start_url: '/', scope: '/', display: 'standalone' });
    expect(m.theme_color).toMatch(/^#/);
    const purposes = m.icons.map((i: { purpose: string }) => i.purpose);
    expect(purposes).toContain('maskable');
    for (const icon of m.icons) {
      const img = await request.get(icon.src);
      expect(img.status(), icon.src).toBe(200);
      const [w, h] = pngSize(await img.body());
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
    expect(m.shortcuts.map((s: { url: string }) => s.url).sort()).toEqual(liveGames().map((g) => `/${g.slug}/`).sort());
  });

  test('Chrome reports every page as installable', async ({ page }) => {
    // Lighthouse 12+ dropped its PWA category, so ask Chrome itself.
    const cdp = await page.context().newCDPSession(page);
    for (const path of ['/', ...liveGames().map((g) => `/${g.slug}/`), '/solver/']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
      expect(installabilityErrors, path).toEqual([]);
    }
  });

  test('every page links the manifest and an apple-touch-icon', async ({ page }) => {
    for (const path of ['/', ...liveGames().map((g) => `/${g.slug}/`)]) {
      await page.goto(path);
      await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
      await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    }
  });

  test('the install control stays hidden until the browser offers installation', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-install]')).toBeHidden();
    // simulate the browser's install offer
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt') as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
      e.prompt = async () => undefined;
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
    });
    await expect(page.locator('[data-install]')).toBeVisible();
    await page.locator('[data-install]').click();
    await expect(page.locator('[data-install]')).toBeHidden();
  });
});

async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((r) => navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true }));
    }
  });
}

test.describe('offline', () => {
  test('after one visit, the homepage and every game load and play with no network', async ({ page, context }) => {
    await page.addInitScript(() => {
      localStorage.setItem('qw-settings', JSON.stringify({ seenHelp: true, sound: false }));
      localStorage.setItem('tw-settings', JSON.stringify({ seenHelp: true, sound: false }));
    });
    await page.goto('/');
    await waitForServiceWorker(page);
    await context.setOffline(true);

    await page.reload();
    await expect(page.locator('h1')).toHaveText('Puzzle Loom');
    await expect(page.locator('.game.live')).toHaveCount(liveGames().length);

    await page.goto('/patches/#7E-OFFLINE');
    await page.waitForFunction(() => Boolean((window as unknown as { QW?: { puzzle: unknown } }).QW?.puzzle));
    await expect(page.locator('#board .cell')).toHaveCount(49);

    await page.goto('/sumbreak/#4E-OFFLINE');
    await page.waitForFunction(() => Boolean((window as unknown as { TW?: { puzzle: unknown } }).TW?.puzzle));
    await expect(page.locator('#board .tile')).toHaveCount(16);
    // a real merge while offline
    const before = await page.evaluate(() => window.TW.state.cells.slice());
    const m = await page.evaluate(() => window.TwineEngine.legalMoves(window.TW.state.cells, 4)[0]);
    const box = (await page.locator('#board').boundingBox())!;
    const at = (i: number) => ({ x: box.x + ((i % 4) + 0.5) * (box.width / 4), y: box.y + (Math.floor(i / 4) + 0.5) * (box.height / 4) });
    await page.mouse.move(at(m[0]).x, at(m[0]).y);
    await page.mouse.down();
    await page.mouse.move(at(m[1]).x, at(m[1]).y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.TW.state.cells.filter((v: number) => v !== 0).length)).toBe(before.filter((v) => v !== 0).length - 1);
    await context.setOffline(false);
  });

  test('the service worker precaches every page and asset, and nothing it does not need', async ({ request }) => {
    const sw = await (await request.get('/sw.js')).text();
    for (const url of ['"/"', ...liveGames().map((g) => `"/${g.slug}/"`), '"/home.js"', '"/manifest.webmanifest"', '"/shared/base.css"']) expect(sw).toContain(url);
    for (const g of liveGames()) expect(sw).toContain(`"/${g.slug}/app.js"`);
    expect(sw).not.toContain('.map"');
    expect(sw).not.toContain('index.html"');
  });
});

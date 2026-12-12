import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
/** Set BASE_URL to run the same suite against a deployment, e.g.
 *  BASE_URL=https://puzzle-loom.vercel.app npx playwright test */
const REMOTE = process.env.BASE_URL;

/** E2E suite: by default runs against the built site (dist/) served like
 *  Vercel serves it. `npm run test:e2e` builds first. */
export default defineConfig({
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 45_000,
  // Screenshot tests: allow 1% of pixels to differ (antialiasing), never animate.
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled' } },
  use: {
    baseURL: REMOTE ?? `http://localhost:${PORT}`,
    trace: 'off',
    viewport: { width: 480, height: 900 },
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 480, height: 900 } }, grepInvert: /@mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
  ],
  webServer: REMOTE ? undefined : {
    command: `node scripts/serve.ts --port ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
});

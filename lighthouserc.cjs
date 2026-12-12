/* Lighthouse CI: audits the built site (dist/) and fails if any page drops
 * below 95 in performance, accessibility, best practices or SEO.
 * Run locally with `npm run lighthouse` (builds first). Installability is
 * checked separately in site/tests/pwa.spec.ts: Lighthouse 12+ has no PWA
 * category any more. */
module.exports = {
  ci: {
    collect: {
      staticDistDir: './dist',
      url: ['/', '/patches/', '/sumbreak/', '/solver/'],
      numberOfRuns: 3,          // the best of three, so one noisy run on a CI machine does not fail the build
      settings: { chromeFlags: '--no-sandbox --headless=new' },
    },
    assert: {
      assertions: {
        'categories:performance': ['error', { minScore: 0.95 }],
        'categories:accessibility': ['error', { minScore: 0.95 }],
        'categories:best-practices': ['error', { minScore: 0.95 }],
        'categories:seo': ['error', { minScore: 0.95 }],
      },
    },
    upload: { target: 'filesystem', outputDir: './.lighthouseci/reports' },
  },
};

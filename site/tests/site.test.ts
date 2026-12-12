/* Registry, renderer and homepage-logic tests. Run: npm run test:unit */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAMES, SITE, liveGames } from '../games.ts';
import { esc, renderCard, renderCards } from '../render.ts';
import { solvedCount } from '../home.ts';
import { previewSvg } from '../../patches/preview.ts';
import { previewSvg as twinePreview } from '../../sumbreak/preview.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('game registry', () => {
  test('slugs are unique, URL-safe, and every live game has its files', () => {
    const slugs = GAMES.map((g) => g.slug);
    assert.equal(new Set(slugs).size, slugs.length);
    for (const g of GAMES) {
      assert.match(g.slug, /^[a-z0-9-]+$/);
      assert.ok(g.name && g.tagline && g.description && g.tags.length, `${g.slug} has copy`);
      assert.match(g.accent[0], /^#[0-9a-f]{6}$/i);
      if (g.status === 'live') {
        assert.ok(existsSync(join(ROOT, g.slug, 'index.html')), `${g.slug}/index.html`);
        assert.ok(existsSync(join(ROOT, g.slug, 'src', 'app.ts')), `${g.slug}/src/app.ts`);
      }
    }
    assert.ok(liveGames().length >= 1);
  });

  test('live game pages link back to the homepage', () => {
    for (const g of liveGames()) {
      assert.match(readFileSync(join(ROOT, g.slug, 'index.html'), 'utf8'), /href="\.\.\/"/, `${g.slug} has a home link`);
    }
  });

  test('site metadata is filled in', () => {
    assert.ok(SITE.name && SITE.tagline && SITE.description.length > 60);
    assert.match(SITE.repo, /^https:\/\/github\.com\//);
    assert.match(SITE.url, /^https:\/\/[^/]+$/, 'absolute URL without trailing slash');
  });
});

describe('card renderer', () => {
  test('escapes HTML in every field', () => {
    assert.equal(esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    const html = renderCard({ ...GAMES[0], name: '<script>x</script>' });
    assert.ok(!html.includes('<script>'));
  });

  test('live cards link to the game; soon cards do not', () => {
    const live = renderCard(GAMES[0], '<svg></svg>');
    assert.match(live, /class="game live"/);
    assert.match(live, /href="patches\/"/);
    assert.match(live, /data-stats-for="patches"/);
    const soon = renderCard({ ...GAMES[0], slug: 'later', status: 'soon' });
    assert.match(soon, /class="game soon"/);
    assert.ok(!soon.includes('href='), 'teaser cards are not links');
  });

  test('renders one card per registry entry, in order', () => {
    const html = renderCards(GAMES);
    assert.equal((html.match(/<li class="game/g) ?? []).length, GAMES.length);
    assert.match(html, /<span class="num">01<\/span>/);
    assert.ok(html.indexOf(GAMES[0].slug) < html.indexOf(GAMES[GAMES.length - 1].slug));
  });

  test('the Quiltwork preview is a real board drawn as SVG', () => {
    const svg = previewSvg();
    assert.match(svg, /^<svg class="pv"/);
    assert.ok((svg.match(/class="pv-patch"/g) ?? []).length >= 5);
    assert.equal(svg, previewSvg(), 'deterministic');
  });

  test('the Twine preview is a real generated board drawn as buttons', () => {
    const svg = twinePreview();
    assert.match(svg, /^<svg class="pv"/);
    assert.equal((svg.match(/class="pv-patch"/g) ?? []).length, 16);
    assert.equal(svg, twinePreview(), 'deterministic');
  });
});

describe('homepage progress', () => {
  test('solvedCount reads the stats field defensively', () => {
    assert.equal(solvedCount(null, 'solved'), 0);
    assert.equal(solvedCount('not json', 'solved'), 0);
    assert.equal(solvedCount('{"solved":3}', 'solved'), 3);
    assert.equal(solvedCount('{"solved":-1}', 'solved'), 0);
    assert.equal(solvedCount('{"solved":"9"}', 'solved'), 0);
  });
});

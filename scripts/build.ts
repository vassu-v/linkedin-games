/* Build: `node scripts/build.ts` -> dist/ (what Vercel serves).
 *
 *   dist/index.html        homepage, game cards pre-rendered from the registry
 *   dist/home.js           homepage script (bundled from site/home.ts)
 *   dist/shared/           fonts shared by every page
 *   dist/<slug>/           each live game and tool page: its static files + app.js bundle
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GAMES, SITE, TOOLS, liveGames } from '../site/games.ts';
import { renderCards } from '../site/render.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SKIP = new Set(['src', 'tests', 'solver', 'preview.ts', 'README.md']);
const t0 = Date.now();

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
cpSync(join(ROOT, 'shared'), join(DIST, 'shared'), { recursive: true, filter: (f) => !f.endsWith('.ts') && !/[\\/]tests$/.test(f) });

const bundle = (entry: string, outfile: string, format: 'iife' | 'esm' = 'iife') => build({
  entryPoints: [entry], outfile, bundle: true, format, target: 'es2020',
  minify: true, sourcemap: true, legalComments: 'none', logLevel: 'warning',
});

/* ------------------------------------------------------- games + tools */
/** Copy a page folder (minus sources and tests) and bundle its src/app.ts. */
async function buildFolder(slug: string): Promise<void> {
  const src = join(ROOT, slug);
  if (!existsSync(join(src, 'index.html')) || !existsSync(join(src, 'src', 'app.ts'))) {
    throw new Error(`"${slug}" needs ${slug}/index.html and ${slug}/src/app.ts`);
  }
  const out = join(DIST, slug);
  mkdirSync(out, { recursive: true });
  for (const entry of readdirSync(src)) {
    if (!SKIP.has(entry)) cpSync(join(src, entry), join(out, entry), { recursive: true });
  }
  // Pages can use {{SITE_URL}} in their meta tags.
  const page = join(out, 'index.html');
  writeFileSync(page, readFileSync(page, 'utf8').replaceAll('{{SITE_URL}}', SITE.url));
  await bundle(join(src, 'src', 'app.ts'), join(out, 'app.js'));
  // An optional src/worker.ts becomes worker.js, loaded as a module worker.
  if (existsSync(join(src, 'src', 'worker.ts'))) await bundle(join(src, 'src', 'worker.ts'), join(out, 'worker.js'), 'esm');
}

const previews: Record<string, string> = {};
for (const tool of TOOLS) await buildFolder(tool.slug);
for (const game of liveGames()) {
  const src = join(ROOT, game.slug);
  await buildFolder(game.slug);
  const previewPath = join(src, 'preview.ts');
  if (existsSync(previewPath)) {
    const mod = (await import(pathToFileURL(previewPath).href)) as { previewSvg?: () => string };
    if (mod.previewSvg) previews[game.slug] = mod.previewSvg();
  }
}

/* ------------------------------------------------------------- homepage */
const site = join(ROOT, 'site');
const page = readFileSync(join(site, 'index.html'), 'utf8')
  .replace('<!--GAMES-->', renderCards(GAMES, previews))
  .replace('<!--TOOLS-->', TOOLS.map((t) => `<a href="${t.slug}/">${t.name}</a>`).join('\n      '))
  .replaceAll('{{SITE_NAME}}', SITE.name)
  .replaceAll('{{SITE_TAGLINE}}', SITE.tagline)
  .replaceAll('{{SITE_DESCRIPTION}}', SITE.description)
  .replaceAll('{{REPO}}', SITE.repo)
  .replaceAll('{{SITE_URL}}', SITE.url)
  .replaceAll('{{LIVE_COUNT}}', String(liveGames().length))
  .replaceAll('{{FIRST_GAME_URL}}', `${liveGames()[0].slug}/`)
  .replaceAll('{{FIRST_GAME_NAME}}', liveGames()[0].name)
  .replaceAll('{{YEAR}}', String(new Date().getFullYear()));
writeFileSync(join(DIST, 'index.html'), page);
for (const f of ['home.css', '404.html', 'robots.txt', 'manifest.webmanifest']) cpSync(join(site, f), join(DIST, f));
cpSync(join(site, 'assets'), join(DIST, 'assets'), { recursive: true });
await bundle(join(site, 'home.ts'), join(DIST, 'home.js'));

/* -------------------------------------------------------------- sitemap */
const urls = ['', ...liveGames().map((g) => `${g.slug}/`), ...TOOLS.map((t) => `${t.slug}/`)];
writeFileSync(join(DIST, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map((u) => `  <url><loc>${SITE.url}/${u}</loc></url>`).join('\n') + '\n</urlset>\n');

/* ------------------------------------------------------- service worker */
// Precache every file the site needs offline (pages as directory URLs, so
// Vercel's clean URLs never redirect), versioned by a hash of their contents.
const files: string[] = [];
const walk = (dir: string, rel = ''): void => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = `${rel}/${e.name}`;
    if (e.isDirectory()) walk(join(dir, e.name), p);
    else if (!/\.(map)$/.test(e.name) && !['/sw.js', '/sitemap.xml', '/robots.txt', '/404.html'].includes(p) && !p.endsWith('/og.png') && !p.endsWith('OFL.txt')) files.push(p);
  }
};
walk(DIST);
files.sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(join(DIST, f)));
const precache = files.map((f) => f.replace(/index\.html$/, ''));
await build({
  entryPoints: [join(ROOT, 'shared', 'sw.ts')], outfile: join(DIST, 'sw.js'), bundle: true, format: 'iife', target: 'es2020',
  minify: true, legalComments: 'none', logLevel: 'warning',
  define: { __PRECACHE__: JSON.stringify(precache), __VERSION__: JSON.stringify(hash.digest('hex').slice(0, 12)) },
});

console.log(`Built ${liveGames().length} game(s), ${TOOLS.length} tool page(s) + homepage into dist/ in ${Date.now() - t0} ms (${precache.length} files precached for offline)`);

/* ==========================================================================
   Puzzle Loom service worker: makes the whole site work offline.
   --------------------------------------------------------------------------
   The build replaces __PRECACHE__ with every file in dist/ and __VERSION__
   with a hash of their contents, so each deploy gets a fresh cache.
     pages (navigations)  network first, cached copy when offline
     everything else      cache first, then network (and cached for next time)
   ========================================================================== */
/// <reference lib="webworker" />
declare const __PRECACHE__: string[];
declare const __VERSION__: string;

const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const CACHE = `puzzle-loom-${__VERSION__}`;

sw.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(__PRECACHE__)).then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await sw.clients.claim();
  })());
});

/** Directory-style key for a page URL: /patches and /patches/index.html -> /patches/. */
function pageKey(url: URL): string {
  let p = url.pathname.replace(/index\.html$/, '');
  if (!p.endsWith('/') && !p.split('/').pop()!.includes('.')) p += '/';
  return p;
}

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== sw.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const fresh = await fetch(req);
        if (fresh.ok && !fresh.redirected) await cache.put(pageKey(url), fresh.clone());
        return fresh;
      } catch {
        return (await cache.match(pageKey(url))) ?? (await cache.match('/')) ?? Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') await cache.put(req, res.clone());
    return res;
  })());
});

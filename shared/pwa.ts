/* Shared PWA glue for every page: register the service worker, and show an
 * "Install app" control (any element with [data-install]) whenever the
 * browser offers installation (Chrome / Edge on desktop and Android). */
interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

export function setupPWA(): void {
  if (typeof window === 'undefined') return;
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if ('serviceWorker' in navigator && secure) {
    window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined); });
  }
  let deferred: InstallPrompt | null = null;
  const buttons = () => Array.from(document.querySelectorAll<HTMLElement>('[data-install]'));
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    for (const b of buttons()) b.hidden = false;
  });
  window.addEventListener('appinstalled', () => { deferred = null; for (const b of buttons()) b.hidden = true; });
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest('[data-install]');
    if (!el || !deferred) return;
    e.preventDefault();
    void deferred.prompt();
    void deferred.userChoice.finally(() => { deferred = null; for (const b of buttons()) b.hidden = true; });
  });
}

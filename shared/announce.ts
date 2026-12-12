/* Screen-reader announcements: a visually hidden polite live region.
 * `announce('Merged 2 into 4')` is read out without moving focus. */
let region: HTMLElement | null = null;

export function announce(msg: string): void {
  if (typeof document === 'undefined') return;
  if (!region) {
    region = document.createElement('div');
    region.id = 'sr-announce';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.style.cssText = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0';
    document.body.appendChild(region);
  }
  // Clear first so the same message twice in a row is still read.
  region.textContent = '';
  const el = region;
  requestAnimationFrame(() => { el.textContent = msg; });
}

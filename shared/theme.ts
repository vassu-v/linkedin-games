/* ==========================================================================
   Light / dark theme for every page.
   --------------------------------------------------------------------------
   With nothing saved, pages follow the system (prefers-color-scheme in CSS).
   A toggle saves 'light' or 'dark' in localStorage and sets
   <html data-theme>, which the stylesheets read. A one-line script in each
   page's <head> applies a saved choice before first paint, so there is no
   flash of the wrong theme.

   Toggles: any element with [data-theme-toggle]. A checkbox is checked in
   dark mode; a button gets aria-pressed and a "Dark mode" / "Light mode" label.
   ========================================================================== */
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'pl-theme';
/** Browser chrome colours (meta theme-color), matching --bg in each theme. */
export const THEME_COLOR: Record<Theme, string> = { light: '#f4ede1', dark: '#1c1915' };

export function savedTheme(): Theme | null {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : null;
  } catch { return null; }
}

const systemDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export function effectiveTheme(): Theme {
  return savedTheme() ?? (systemDark() ? 'dark' : 'light');
}

/** Save and apply a theme; null goes back to following the system. */
export function setTheme(t: Theme | null): void {
  try {
    if (t) localStorage.setItem(THEME_KEY, t);
    else localStorage.removeItem(THEME_KEY);
  } catch { /* private mode: still applies for this page */ }
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  sync();
}

function sync(): void {
  const t = effectiveTheme();
  const saved = savedTheme();
  // With a saved choice, both media-specific theme-color tags show that theme's colour.
  for (const m of Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))) {
    const media = m.media.includes('dark') ? 'dark' : 'light';
    m.content = THEME_COLOR[saved ?? media];
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-theme-toggle]'))) {
    if (el instanceof HTMLInputElement) el.checked = t === 'dark';
    else {
      el.setAttribute('aria-pressed', String(t === 'dark'));
      el.textContent = t === 'dark' ? 'Light mode' : 'Dark mode';
    }
  }
}

export function setupTheme(): void {
  if (typeof document === 'undefined') return;
  const saved = savedTheme();
  if (saved) document.documentElement.dataset.theme = saved;
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-theme-toggle]');
    if (!el || el instanceof HTMLInputElement) return;
    setTheme(effectiveTheme() === 'dark' ? 'light' : 'dark');
  });
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLElement;
    if (el instanceof HTMLInputElement && el.matches('[data-theme-toggle]')) setTheme(el.checked ? 'dark' : 'light');
  });
  if (typeof matchMedia === 'function') matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sync);
  sync();
}

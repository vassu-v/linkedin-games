/* ==========================================================================
   Modal sheets shared by both games (help, settings, stats, win).
   --------------------------------------------------------------------------
   A closed modal is `inert`: hidden from screen readers and out of the Tab
   order, even though it stays in the DOM for its fade. An open modal traps
   Tab inside itself, closes on Escape, on its backdrop or on [data-close],
   and gives focus back to whatever opened it.
   ========================================================================== */

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface Modals {
  open(id: string): void;
  close(): void;
  /** The open modal, if any. */
  current(): HTMLElement | null;
}

export function setupModals(): Modals {
  const all = Array.from(document.querySelectorAll<HTMLElement>('.modal'));
  let opener: HTMLElement | null = null;

  const visible = (el: HTMLElement) => !el.hidden && el.offsetParent !== null;
  const focusables = (m: HTMLElement) => Array.from(m.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
  const current = () => all.find((m) => m.classList.contains('open')) ?? null;

  const setClosed = (m: HTMLElement) => {
    m.classList.remove('open');
    m.inert = true;
    m.setAttribute('aria-hidden', 'true');
  };

  const close = () => {
    const was = current();
    for (const m of all) if (m.classList.contains('open')) setClosed(m);
    if (was && opener && document.contains(opener)) opener.focus({ preventScroll: true });
    if (was) opener = null;
  };

  const open = (id: string) => {
    const m = document.getElementById(id);
    if (!m) return;
    const active = document.activeElement as HTMLElement | null;
    // Keep the original opener when one modal replaces another.
    if (!current()) opener = active && active !== document.body ? active : null;
    for (const o of all) if (o !== m && o.classList.contains('open')) setClosed(o);
    m.inert = false;
    m.removeAttribute('aria-hidden');
    m.classList.add('open');
    // Focus the first control that is not the corner close button, or the close button.
    const f = focusables(m);
    (f.find((el) => !el.classList.contains('close')) ?? f[0])?.focus({ preventScroll: true });
  };

  for (const m of all) {
    if (!m.classList.contains('open')) setClosed(m);
    m.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === m || t.closest('[data-close]')) close();
    });
  }

  document.addEventListener('keydown', (e) => {
    const m = current();
    if (!m) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const f = focusables(m);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1];
    const inside = m.contains(document.activeElement);
    if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
  });

  return { open, close, current };
}

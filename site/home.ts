/* Homepage behaviour: show the player's own progress on each game card.
 * Cards are pre-rendered at build time; this only adds personal touches. */
import { GAMES } from './games.ts';
import { setupPWA } from '../shared/pwa.ts';
import { setupTheme } from '../shared/theme.ts';

export function solvedCount(raw: string | null, field: string): number {
  if (!raw) return 0;
  try {
    const v = (JSON.parse(raw) as Record<string, unknown>)[field];
    return typeof v === 'number' && v > 0 ? Math.floor(v) : 0;
  } catch {
    return 0;
  }
}

function showProgress(): void {
  for (const game of GAMES) {
    if (!game.stats) continue;
    const el = document.querySelector<HTMLElement>(`[data-stats-for="${game.slug}"]`);
    if (!el) continue;
    let raw: string | null = null;
    try { raw = localStorage.getItem(game.stats.storageKey); } catch { /* storage blocked */ }
    const n = solvedCount(raw, game.stats.solvedField);
    el.textContent = n ? `You’ve solved ${n}` : '';
  }
}

if (typeof document !== 'undefined') { showProgress(); setupPWA(); setupTheme(); }

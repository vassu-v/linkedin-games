/* Pure HTML renderers for the homepage, used at build time (pre-rendered, so
 * the page works without JS and is crawlable) and covered by unit tests. */
import type { Game } from './games.ts';

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** One game on the shelf. `index` is its 1-based position in the list. */
export function renderCard(game: Game, previewSvg?: string, index = 1): string {
  const num = String(index).padStart(2, '0');
  const style = `--tint:${game.accent[0]};--ink-accent:${game.accent[1]}`;
  const facts = game.tags.map(esc).join(' · ');
  if (game.status === 'soon') {
    return `<li class="game soon" data-slug="${esc(game.slug)}" style="${style}">
  <span class="num">${num}</span>
  <div class="body">
    <h3>${esc(game.name)}</h3>
    <p class="rule">${esc(game.tagline)}</p>
  </div>
</li>`;
  }
  return `<li class="game live" data-slug="${esc(game.slug)}" style="${style}">
  <span class="num">${num}</span>
  <a class="art" href="${esc(game.slug)}/" tabindex="-1" aria-hidden="true">${previewSvg ?? ''}</a>
  <div class="body">
    <h3><a href="${esc(game.slug)}/">${esc(game.name)}</a></h3>
    <p class="tagline">${esc(game.tagline)}</p>
    <p class="rule">${esc(game.description)}</p>
    <p class="facts">${facts}</p>
    <p class="actions">
      <a class="play" href="${esc(game.slug)}/">Play ${esc(game.name)}</a>
      <span class="mine" data-stats-for="${esc(game.slug)}"></span>
    </p>
  </div>
</li>`;
}

export function renderCards(games: readonly Game[], previews: Record<string, string> = {}): string {
  return games.map((g, i) => renderCard(g, previews[g.slug], i + 1)).join('\n');
}

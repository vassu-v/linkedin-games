/* Pure HTML renderers for the homepage, used at build time (pre-rendered, so
 * the page works without JS and is crawlable) and covered by unit tests. */
import type { Game } from './games.ts';

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const SOON_ART =
  '<svg class="pv pv-soon" viewBox="0 0 240 240" aria-hidden="true">' +
  [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) =>
    `<rect x="${c * 60 + 6}" y="${r * 60 + 6}" width="48" height="48" rx="9" class="soon-cell" style="--k:${r + c}"/>`).join('')).join('') +
  '</svg>';

export function renderCard(game: Game, previewSvg?: string): string {
  const [tint, ink] = game.accent;
  const style = `--tint:${tint};--ink:${ink}`;
  const tags = game.tags.map((t) => `<li>${esc(t)}</li>`).join('');
  if (game.status === 'soon') {
    return `<article class="card soon" data-slug="${esc(game.slug)}" style="${style}">
  <div class="art">${SOON_ART}</div>
  <div class="body">
    <p class="kicker">In the workshop</p>
    <h3>${esc(game.name)}</h3>
    <p class="tagline">${esc(game.tagline)}</p>
    <p class="desc">${esc(game.description)}</p>
    <ul class="tags">${tags}</ul>
  </div>
</article>`;
  }
  return `<article class="card live" data-slug="${esc(game.slug)}" style="${style}">
  <a class="art" href="${esc(game.slug)}/" tabindex="-1" aria-hidden="true">${previewSvg ?? ''}</a>
  <div class="body">
    <p class="kicker">Play now</p>
    <h3><a href="${esc(game.slug)}/">${esc(game.name)}</a></h3>
    <p class="tagline">${esc(game.tagline)}</p>
    <p class="desc">${esc(game.description)}</p>
    <ul class="tags">${tags}</ul>
    <div class="actions">
      <a class="play" href="${esc(game.slug)}/">Play ${esc(game.name)} <span aria-hidden="true">→</span></a>
      <span class="mine" data-stats-for="${esc(game.slug)}"></span>
    </div>
  </div>
</article>`;
}

export function renderCards(games: readonly Game[], previews: Record<string, string> = {}): string {
  return games.map((g) => renderCard(g, previews[g.slug])).join('\n');
}

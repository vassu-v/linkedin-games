/* Build-time card art for the homepage: a real Twine board (a 4x4 Medium
 * puzzle from the actual generator) drawn as SVG buttons. */
import { generate, tileLabel } from './src/engine.ts';

const SCALE = ['#f6efe2', '#f3dc87', '#f7c79e', '#f5ad98', '#f4b6ba', '#d9b8ec', '#bfc1f1', '#a9cdee', '#a9dfcf', '#bcdba7', '#e8c46a', '#c96c52', '#2e2a26'];

export function previewSvg(seed = '4MW-LOOM01'): string {
  const p = generate({ size: 4, difficulty: 'medium', wildcards: 'few', code: seed });
  const S = 56, n = p.size;
  const parts = p.cells.map((v, i) => {
    const cx = (i % n) * S + S / 2, cy = Math.floor(i / n) * S + S / 2;
    if (v < 0) {
      return `<g class="pv-patch" style="--k:${i}"><rect x="${cx - 17}" y="${cy - 17}" width="34" height="34" rx="9" fill="#fffdf9" stroke="#d9644f" stroke-width="2"/>` +
        `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="14" font-weight="900" fill="#d9644f">${tileLabel(v)}</text></g>`;
    }
    const lvl = Math.max(0, Math.floor(Math.log2(v)));
    const r = Math.min(25, 15 + lvl * 1.4);
    const fill = SCALE[Math.min(SCALE.length - 1, lvl)];
    const ink = lvl >= 11 ? '#fff' : '#2e2a26';
    return `<g class="pv-patch" style="--k:${i}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${r - 4}" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="1.2" stroke-dasharray="3 2.4"/>` +
      `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="${String(v).length > 2 ? 12 : 15}" font-weight="900" fill="${ink}">${v}</text></g>`;
  });
  return `<svg class="pv" viewBox="0 0 ${n * S} ${n * S}" role="img" aria-label="A Twine board">${parts.join('')}</svg>`;
}

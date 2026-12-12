/* Twine tile colours, shared by the game and the solver page. */

/** Tile colours by magnitude: [fill, ink, rim]. */
const SCALE: readonly [string, string, string][] = [
  ['#f6efe2', '#2e2a26', 'rgba(0,0,0,.16)'],   // 1
  ['#f3dc87', '#2e2a26', 'rgba(120,90,0,.3)'], // 2
  ['#f7c79e', '#2e2a26', 'rgba(150,80,20,.3)'],
  ['#f5ad98', '#2e2a26', 'rgba(150,60,40,.3)'],
  ['#f4b6ba', '#2e2a26', 'rgba(150,50,60,.3)'],
  ['#d9b8ec', '#2e2a26', 'rgba(110,60,140,.3)'],
  ['#bfc1f1', '#2e2a26', 'rgba(70,70,160,.3)'],
  ['#a9cdee', '#2e2a26', 'rgba(40,90,150,.3)'],
  ['#a9dfcf', '#2e2a26', 'rgba(30,110,90,.3)'],
  ['#bcdba7', '#2e2a26', 'rgba(70,110,40,.3)'],
  ['#e8c46a', '#2e2a26', 'rgba(120,80,0,.35)'],
  ['#c96c52', '#ffffff', 'rgba(255,255,255,.4)'],
  ['#2e2a26', '#ffffff', 'rgba(255,255,255,.35)'],
];
export function tileStyle(v: number): { fill: string; ink: string; rim: string; size: number } {
  const lvl = Math.max(0, Math.floor(Math.log2(Math.max(1, v))));
  const [fill, ink, rim] = SCALE[Math.min(SCALE.length - 1, lvl)];
  return { fill, ink, rim, size: Math.min(0.9, 0.56 + lvl * 0.035) };
}

/* ==========================================================================
   GAME REGISTRY: the one list the homepage, the build and the tests read.
   --------------------------------------------------------------------------
   To add a game:
     1. Create a folder at the repo root, e.g. `mygame/`, with an
        `index.html`, its CSS/assets, and `src/app.ts` (the browser entry).
     2. Optionally add `mygame/preview.ts` exporting `previewSvg(): string`
        to draw the homepage card art at build time.
     3. Add an entry below. `status: 'soon'` shows a teaser card instead of
        a playable one.
   The build bundles `<slug>/src/app.ts` to `/<slug>/app.js` and copies
   everything else in the folder except `src/`, `tests/` and `preview.ts`.
   ========================================================================== */

export interface GameStats {
  /** localStorage key where the game keeps its stats object. */
  storageKey: string;
  /** Field holding the number of solved puzzles. */
  solvedField: string;
}

export interface Game {
  /** URL path and folder name. */
  slug: string;
  name: string;
  /** One line under the name. */
  tagline: string;
  /** Two or three sentences for the card and meta tags. */
  description: string;
  status: 'live' | 'soon';
  /** Short facts shown as chips. */
  tags: string[];
  /** Card accent colours: [background tint, ink]. */
  accent: [string, string];
  stats?: GameStats;
}

export const SITE = {
  name: 'Puzzle Loom',
  tagline: 'Small, fair logic puzzles you can finish over a coffee.',
  description:
    'Puzzle Loom is a growing shelf of browser logic puzzles. Every board is generated on demand, ' +
    'checked by a solver to have exactly one solution, and playable offline. Free and open source.',
  repo: 'https://github.com/vassu-v/linkedin-games',
  url: 'https://puzzle-loom.vercel.app',
} as const;

export const GAMES: Game[] = [
  {
    slug: 'patches',
    name: 'Quiltwork',
    tagline: 'Cut the quilt into patches, one clue per patch.',
    description:
      'Drag rectangles across the grid so every square is covered and every patch holds exactly one clue. ' +
      'The number is the patch’s area, and the icon gives its shape. Unlimited verified boards, explained hints, ' +
      'and a solver that shows its working.',
    status: 'live',
    tags: ['5×5 to 10×10', 'Easy to Hard', 'Solver built in'],
    accent: ['#fdf0e6', '#c25a3e'],
    stats: { storageKey: 'qw-stats', solvedField: 'solved' },
  },
  {
    slug: 'next',
    name: 'Next on the loom',
    tagline: 'A new puzzle is being woven.',
    description: 'More small logic puzzles are on the way. Each one follows the same rule: one board, one solution, no guessing.',
    status: 'soon',
    tags: ['Coming soon'],
    accent: ['#eef1fb', '#5e62bd'],
  },
];

export const liveGames = () => GAMES.filter((g) => g.status === 'live');

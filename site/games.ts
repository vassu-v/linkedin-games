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
  tagline: 'Small logic puzzles for the browser',
  description:
    'Two logic puzzles for the browser, Quiltwork and Twine. Every board is generated on demand and ' +
    'checked by a solver, so it can always be finished without guessing. Open source.',
  repo: 'https://github.com/vassu-v/linkedin-games',
  url: 'https://puzzle-loom.vercel.app',
} as const;

export const GAMES: Game[] = [
  {
    slug: 'patches',
    name: 'Quiltwork',
    tagline: 'Cut the grid into patches, one clue in each.',
    description:
      'Drag rectangles across the grid until every square is covered and every patch holds exactly one clue. ' +
      'The number is the patch’s area. The icon gives its shape: square, tall, wide, or any shape.',
    status: 'live',
    tags: ['5×5 to 10×10', 'three difficulties', 'optional bent patches', 'hints that say why'],
    accent: ['#fdf0e6', '#a8452c'],
    stats: { storageKey: 'qw-stats', solvedField: 'solved' },
  },
  {
    slug: 'sumbreak',
    name: 'Twine',
    tagline: 'Merge equal numbers until one tile is left.',
    description:
      'Drag a number onto an equal neighbour and they merge into their sum. The square you leave stays empty, ' +
      'so the order matters: one merge in the wrong direction can strand a tile for good. Boards are built ' +
      'backwards from a single tile, so every one can be finished.',
    status: 'live',
    tags: ['3×3 to 6×6', 'three difficulties', 'optional wildcards', 'a solver that explains each merge'],
    accent: ['#fdf6e3', '#7d6210'],
    stats: { storageKey: 'tw-stats', solvedField: 'solved' },
  },
  {
    slug: 'next',
    name: 'Next puzzle',
    tagline: 'In progress.',
    description: 'A third puzzle is being built. It will follow the same rule: every board can be finished without guessing.',
    status: 'soon',
    tags: ['Coming soon'],
    accent: ['#eef1fb', '#5e62bd'],
  },
];

export const liveGames = () => GAMES.filter((g) => g.status === 'live');

/* Pages that are not games but ship with the site (built like a game folder:
 * `<slug>/index.html` + `<slug>/src/app.ts`), linked from the homepage nav. */
export interface Tool { slug: string; name: string }
export const TOOLS: Tool[] = [
  { slug: 'solver', name: 'Solver' },
];

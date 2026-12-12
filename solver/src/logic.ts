/* ==========================================================================
   Solve-your-own-board page: everything that is not DOM.
   --------------------------------------------------------------------------
   Reads a board typed in either game's text format (see the solver READMEs),
   runs one of the solver library's strategies, and says whether the board has
   one solution, several or none. For Twine it also lays out every merge with
   the reason the game's solver gives for it.
   ========================================================================== */
import * as Q from '../../patches/solver/index.ts';
import * as T from '../../sumbreak/solver/index.ts';
import { Solver, applyMove, explainMove, tileLabel } from '../../sumbreak/src/engine.ts';
import type { Patch } from '../../patches/src/engine.ts';
import type { Move } from '../../sumbreak/src/engine.ts';

export type GameId = 'quiltwork' | 'twine';
export const GAME_IDS: readonly GameId[] = ['quiltwork', 'twine'];
export const GAME_NAMES: Record<GameId, string> = { quiltwork: 'Quiltwork', twine: 'Twine' };

export const STRATEGIES: Record<GameId, readonly string[]> = { quiltwork: Q.STRATEGIES, twine: T.STRATEGIES };
export const DEFAULT_STRATEGY: Record<GameId, string> = { quiltwork: 'dlx', twine: 'canonical' };
export const STRATEGY_NOTES: Record<string, string> = {
  naive: 'Backtracking in reading order',
  mrv: 'Exact cover, most constrained square first',
  dlx: 'Dancing Links (Algorithm X)',
  logic: 'Human-style deductions',
  brute: 'Every legal merge, depth first',
  memo: 'Plus a table of dead positions',
  pruned: 'Plus the two exact prunes',
  canonical: 'Plus canonical ordering (the game’s solver)',
};

/** Size limits for the editor. */
export const LIMITS: Record<GameId, { min: number; max: number }> = {
  quiltwork: { min: 2, max: 12 },
  twine: { min: 2, max: 8 },
};

export const EXAMPLES: Record<GameId, string> = {
  quiltwork: [
    '3  .  .  .  3  .',
    '.  .  .  .  .  .',
    '.  .  .  .  .  .',
    '.  8t .  .  9s .',
    '3t 5w .  .  .  .',
    '.  .  2w .  .  w',
  ].join('\n'),
  twine: [
    '8  16 16 8',
    '4  16 16 4',
    '2  x2 x2 2',
    '1  1  1  1',
  ].join('\n'),
};

/** Text -> grid of tokens (comments and blank lines dropped). No validation. */
export function tokenize(text: string): string[][] {
  return text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean).map((l) => l.split(/\s+/));
}

/** Grid of tokens -> aligned text, the format both solvers read. */
export function gridToText(grid: readonly (readonly string[])[]): string {
  const w = Math.max(1, ...grid.flat().map((t) => t.length));
  return grid.map((row) => row.map((t) => (t || '.').padEnd(w)).join(' ').trimEnd()).join('\n');
}

export function emptyGrid(rows: number, cols: number): string[][] {
  return Array.from({ length: rows }, () => new Array<string>(cols).fill('.'));
}

/** Resize keeping whatever fits. */
export function resizeGrid(grid: readonly (readonly string[])[], rows: number, cols: number): string[][] {
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => grid[r]?.[c] ?? '.'));
}

/* ------------------------------------------------------------ verdicts */
export type Verdict = 'unique' | 'several' | 'none' | 'unknown';

export interface Stats { strategy: string; ms: number; nodes: number }

export interface QuiltOutcome {
  game: 'quiltwork';
  board: Q.Board;
  verdict: Verdict;
  solution: Patch[] | null;
  stats: Stats;
}

export interface TwineStep {
  move: Move;
  /** The board just before this merge. */
  before: number[];
  text: string;
}

export interface TwineOutcome {
  game: 'twine';
  board: T.Board;
  verdict: Verdict;
  /** Distinct solutions up to the order of independent merges, capped. */
  solutions: number;
  steps: TwineStep[];
  stats: Stats;
}

export type Outcome = QuiltOutcome | TwineOutcome;

/** Parse and validate without solving. Throws an Error with a readable message. */
export function parse(game: GameId, text: string): Q.Board | T.Board {
  if (!tokenize(text).length) throw new Error('The board is empty. Type a board or click squares to add clues.');
  if (game === 'quiltwork') {
    const b = Q.parseBoard(text);
    const { min, max } = LIMITS.quiltwork;
    if (b.rows < min || b.cols < min || b.rows > max || b.cols > max) throw new Error(`Quiltwork boards here are ${min}×${min} to ${max}×${max} (got ${b.rows}×${b.cols}).`);
    if (!b.clues.length) throw new Error('A Quiltwork board needs at least one clue.');
    const total = b.clues.reduce((s, c) => s + (c.showArea ? c.area : 0), 0);
    if (b.clues.every((c) => c.showArea) && total !== b.rows * b.cols) {
      throw new Error(`The clue areas add up to ${total}, but the board has ${b.rows * b.cols} squares.`);
    }
    return b;
  }
  const b = T.parseBoard(text);
  if (!b.cells.some((v) => v !== 0)) throw new Error('A Twine board needs at least one tile.');
  return b;
}

const SOLVE_BUDGET = 2_000_000;

export function solve(game: GameId, text: string, strategy = DEFAULT_STRATEGY[game]): Outcome {
  if (!STRATEGIES[game].includes(strategy)) throw new Error(`Unknown strategy "${strategy}" for ${GAME_NAMES[game]}.`);
  if (game === 'quiltwork') {
    const board = parse(game, text) as Q.Board;
    const r = Q.solveBoard(board, { strategy: strategy as Q.Strategy, limit: 2, nodeLimit: SOLVE_BUDGET });
    const verdict: Verdict = r.aborted && r.count < 2 ? 'unknown' : r.count === 0 ? 'none' : r.count === 1 ? 'unique' : 'several';
    return { game, board, verdict, solution: r.solution, stats: { strategy, ms: r.ms, nodes: r.nodes } };
  }
  const board = parse(game, text) as T.Board;
  const r = T.solveBoard(board, { strategy: strategy as T.Strategy, nodeLimit: SOLVE_BUDGET });
  const stats = { strategy, ms: r.ms, nodes: r.nodes };
  if (r.aborted) return { game, board, verdict: 'unknown', solutions: 0, steps: [], stats };
  if (!r.solvable || !r.moves) return { game, board, verdict: 'none', solutions: 0, steps: [], stats };
  const solver = new Solver(board.n);
  const solutions = Math.max(1, solver.countSolutions(board.cells));
  return { game, board, verdict: solutions === 1 ? 'unique' : 'several', solutions, steps: explainSteps(board, r.moves, solver), stats };
}

/** One entry per merge, with the board before it and a sentence about it. */
export function explainSteps(board: T.Board, moves: readonly Move[], solver = new Solver(board.n)): TwineStep[] {
  const { n } = board;
  let cells = board.cells.slice();
  return moves.map((move) => {
    const before = cells;
    // explainMove reasons about the smallest tile on the board, which is the
    // tile the canonical solver always pairs. Other strategies may merge
    // something else first; for those, say only what happens.
    const smallest = Math.min(...before.filter((v) => v > 0));
    const pairsSmallest = before[move[0]] === smallest || before[move[1]] === smallest;
    const text = pairsSmallest ? explainMove(before, n, move, solver) : plainMove(before, n, move);
    cells = applyMove(before, move);
    return { move, before, text };
  });
}

function plainMove(cells: readonly number[], n: number, [s, d]: Move): string {
  const name = (v: number) => (v < 0 ? `the ${tileLabel(v)} wildcard` : `the ${v}`);
  const dir = d === s - n ? 'up' : d === s + n ? 'down' : d === s - 1 ? 'left' : 'right';
  return `Merge ${name(cells[s])} at row ${Math.floor(s / n) + 1}, column ${(s % n) + 1} ${dir} into ${name(cells[d])}.`;
}

/** One line for the result banner. */
export function verdictText(o: Outcome): string {
  if (o.game === 'quiltwork') {
    return {
      unique: 'One solution. This is a fair board.',
      several: 'More than one solution. A fair board has exactly one, so some clue needs to show more.',
      none: 'No solution. No way to cut this grid fits every clue.',
      unknown: 'The search gave up before it finished. Try a faster strategy.',
    }[o.verdict];
  }
  return {
    unique: 'Can be finished, and there is only one way to do it.',
    several: `Can be finished, in ${o.solutions >= 200 ? '200 or more' : o.solutions} different ways (not counting the order of unrelated merges).`,
    none: 'Cannot be finished. Every order of merges strands a tile.',
    unknown: 'The search gave up before it finished. Try a faster strategy.',
  }[o.verdict];
}

export function statsText(s: Stats): string {
  const ms = s.ms < 1 ? '<1 ms' : s.ms < 10 ? `${s.ms.toFixed(1)} ms` : `${Math.round(s.ms)} ms`;
  return `${s.strategy}: ${ms}, ${s.nodes.toLocaleString('en-US')} ${s.nodes === 1 ? 'node' : 'nodes'}`;
}

/* ---------------------------------------------------------- share hash */
/** `#g=twine&b=2,2,4/8,4,4/8,16,16&s=canonical` */
export function encodeHash(game: GameId, text: string, strategy?: string): string {
  const b = tokenize(text).map((row) => row.join(',')).join('/');
  // Commas and slashes are safe in a fragment; leave them readable.
  const enc = (s: string) => encodeURIComponent(s).replace(/%2C/g, ',').replace(/%2F/g, '/');
  let h = `#g=${game}&b=${enc(b)}`;
  if (strategy && strategy !== DEFAULT_STRATEGY[game]) h += `&s=${enc(strategy)}`;
  return h;
}

export function decodeHash(hash: string): { game: GameId; text: string; strategy: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const game = p.get('g') as GameId | null;
  const b = p.get('b');
  if (!game || !GAME_IDS.includes(game) || !b) return null;
  // URLSearchParams reads a literal "+" as a space; tokens never hold spaces.
  const grid = b.replace(/ /g, '+').split('/').map((row) => row.split(','));
  const s = p.get('s');
  const strategy = s && STRATEGIES[game].includes(s) ? s : DEFAULT_STRATEGY[game];
  return { game, text: gridToText(grid), strategy };
}

/* ==========================================================================
   TWINE ENGINE: board model, moves, reverse-split generator, solver, grading
   --------------------------------------------------------------------------
   Pure logic, no DOM. The game bundle and the Node tests import this module.

   A board is a flat array of n*n cells, index = r * n + c:
       0        empty (permanently)
       v > 0    a number tile with value v
       v < 0    a wildcard:  -k       = "+k"    (adds k)
                             -(100+k) = "x k"   (multiplies by k)
   A move (src -> dst) merges the tile at src INTO the orthogonally adjacent
   tile at dst. The result is a plain number on dst; src becomes empty.
   ========================================================================== */

export type Difficulty = 'easy' | 'medium' | 'hard';
export type WildMode = 'off' | 'few' | 'many';
export type Flavour = 'pow2' | 'mixed';
export type Move = [src: number, dst: number];

export interface Options {
  size: number;               // 3..6
  difficulty: Difficulty;
  wildcards: WildMode;
  flavour: Flavour;
}
export interface Grade {
  /** Distinct solutions (up to the order of independent merges), capped at SOLUTION_CAP. */
  solutions: number;
  /** Tempting dead ends: legal moves along the solution line that make the board unwinnable. */
  deadEnds: number;
  /** deadEnds / all legal moves along the line (0..1). The difficulty dial. */
  trapRate: number;
  /** Legal first moves, and how many of them already make the board unwinnable. */
  firstMoves: number;
  trapFirstMoves: number;
  /** Whether every count above is exact (no search budget ran out). */
  exact: boolean;
}
export interface Puzzle extends Options {
  seed: string;
  cells: number[];
  /** The generator's own solution (reverse of its splits), as forward moves. */
  solution: Move[];
  /** Value of the single tile left when the stored solution is played. */
  target: number;
  grade: Grade;
  attempts: number;
}

/* ----------------------------------------------------------- RNG -- */
export function hashString(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
export interface Rng { (): number; int(n: number): number; pick<T>(a: readonly T[]): T }
export function makeRng(seed: string): Rng {
  let a = hashString(seed);
  const next = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = (() => next()) as Rng;
  rng.int = (n) => Math.floor(next() * n);
  rng.pick = (arr) => arr[Math.floor(next() * arr.length)];
  return rng;
}

/* ---------------------------------------------------------- tiles -- */
export const plus = (k: number) => -k;
export const times = (k: number) => -(100 + k);
export const isWild = (c: number) => c < 0;
export function wildOf(c: number): { op: '+' | 'x'; k: number } {
  return c <= -100 ? { op: 'x', k: -c - 100 } : { op: '+', k: -c };
}
export function tileLabel(c: number): string {
  if (c === 0) return '';
  if (c > 0) return String(c);
  const w = wildOf(c);
  return w.op === '+' ? `+${w.k}` : `×${w.k}`;
}

/** Value produced by merging tiles a and b (either direction), or 0 if illegal. */
export function mergeValue(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  if (a > 0 && b > 0) return a === b ? a + b : 0;
  if (a < 0 && b < 0) return 0;
  const num = a > 0 ? a : b;
  const w = wildOf(a < 0 ? a : b);
  return w.op === '+' ? num + w.k : num * w.k;
}

export const adjacent = (i: number, j: number, n: number) =>
  (Math.abs(i - j) === 1 && Math.floor(i / n) === Math.floor(j / n)) || Math.abs(i - j) === n;

/** Why a move is illegal (player-facing), or null when it is legal. */
export function moveError(cells: ArrayLike<number>, n: number, src: number, dst: number): string | null {
  if (src === dst) return 'Pick a different tile.';
  if (cells[src] === 0) return 'That square is empty.';
  if (cells[dst] === 0) return 'Tiles only merge into other tiles.';
  if (!adjacent(src, dst, n)) {
    const dr = Math.abs(Math.floor(src / n) - Math.floor(dst / n)), dc = Math.abs((src % n) - (dst % n));
    return dr === 1 && dc === 1 ? 'Only up, down, left or right.' : 'Tiles must be next to each other.';
  }
  if (cells[src] < 0 && cells[dst] < 0) return 'Two wildcards can’t merge.';
  if (mergeValue(cells[src], cells[dst]) === 0) return 'Numbers must be identical.';
  return null;
}

export function legalMoves(cells: ArrayLike<number>, n: number): Move[] {
  const out: Move[] = [];
  const N = n * n;
  for (let i = 0; i < N; i++) {
    if (cells[i] === 0) continue;
    const r = Math.floor(i / n), c = i % n;
    if (c < n - 1 && mergeValue(cells[i], cells[i + 1])) out.push([i, i + 1]);
    if (c > 0 && mergeValue(cells[i], cells[i - 1])) out.push([i, i - 1]);
    if (r < n - 1 && mergeValue(cells[i], cells[i + n])) out.push([i, i + n]);
    if (r > 0 && mergeValue(cells[i], cells[i - n])) out.push([i, i - n]);
  }
  return out;
}

export function applyMove(cells: ArrayLike<number>, [src, dst]: Move): number[] {
  const out = Array.from(cells);
  out[dst] = mergeValue(cells[src], cells[dst]);
  out[src] = 0;
  return out;
}

export const tileCount = (cells: ArrayLike<number>) => { let k = 0; for (let i = 0; i < cells.length; i++) if (cells[i]) k++; return k; };
export const isWon = (cells: ArrayLike<number>) => tileCount(cells) === 1;
export const isDead = (cells: ArrayLike<number>, n: number) => tileCount(cells) > 1 && legalMoves(cells, n).length === 0;

/** Tiles that have no legal partner at all (marked with a cross at a dead end). */
export function strandedTiles(cells: ArrayLike<number>, n: number): number[] {
  const live = new Set<number>();
  for (const [s, d] of legalMoves(cells, n)) { live.add(s); live.add(d); }
  const out: number[] = [];
  for (let i = 0; i < cells.length; i++) if (cells[i] !== 0 && !live.has(i)) out.push(i);
  return out;
}

/* --------------------------------------------------------- solver -- */
const keyOf = (cells: ArrayLike<number>) => Array.prototype.join.call(cells, ',');

/** Are all tiles one orthogonally connected group? Empty squares are permanent,
 *  so tiles in different groups can never meet again: a split board is lost. */
export function connected(cells: ArrayLike<number>, n: number): boolean {
  const N = n * n;
  let start = -1, total = 0;
  for (let i = 0; i < N; i++) if (cells[i]) { total++; if (start < 0) start = i; }
  if (total <= 1) return true;
  const seen = new Uint8Array(N);
  const stack = [start];
  seen[start] = 1;
  let reached = 1;
  while (stack.length) {
    const i = stack.pop()!, c = i % n;
    const nb = [i - n, i + n, c > 0 ? i - 1 : -1, c < n - 1 ? i + 1 : -1];
    for (const j of nb) if (j >= 0 && j < N && cells[j] && !seen[j]) { seen[j] = 1; reached++; stack.push(j); }
  }
  return reached === total;
}

const nbrs = (i: number, n: number): number[] => {
  const c = i % n, out: number[] = [];
  if (i >= n) out.push(i - n);
  if (i + n < n * n) out.push(i + n);
  if (c > 0) out.push(i - 1);
  if (c < n - 1) out.push(i + 1);
  return out;
};

/**
 * The smallest number tiles (value m) can never move, and every number made
 * from now on is bigger than m, so each m-tile must merge with an ADJACENT
 * m-tile or wildcard. That requires a matching on the grid that covers every
 * m-tile. The grid is bipartite (checkerboard), and a matching covering a set
 * exists iff one covers its black part and one covers its white part, so two
 * small augmenting-path searches decide it exactly.
 */
export function smallestTilesPairable(cells: ArrayLike<number>, n: number): boolean {
  let m = Infinity;
  for (let i = 0; i < cells.length; i++) if (cells[i] > 0 && cells[i] < m) m = cells[i];
  if (m === Infinity) return tileCount(cells) <= 1;          // only wildcards left
  const isM = (i: number) => cells[i] === m;
  const ok = (i: number) => cells[i] === m || cells[i] < 0;   // a node that may take part
  const colour = (i: number) => (Math.floor(i / n) + (i % n)) & 1;
  for (const side of [0, 1]) {
    const matchOf = new Map<number, number>();                // other-side node -> this-side node
    const tryAugment = (u: number, seen: Set<number>): boolean => {
      for (const v of nbrs(u, n)) {
        if (!ok(v) || seen.has(v)) continue;
        if (cells[u] < 0 && cells[v] < 0) continue;            // wildcard-wildcard is not a merge
        seen.add(v);
        const w = matchOf.get(v);
        if (w === undefined || tryAugment(w, seen)) { matchOf.set(v, u); return true; }
      }
      return false;
    };
    for (let i = 0; i < cells.length; i++) {
      if (isM(i) && colour(i) === side && !tryAugment(i, new Set())) return false;
    }
  }
  return true;
}

/**
 * Exact solver with one memo per board.
 *
 * Canonical order: in any solution, the merges that use the smallest tiles
 * can be moved to the front without breaking anything (those tiles and their
 * partners are untouched until then, and no other merge involves their
 * cells). So it is enough to branch on the partner (and direction) of the
 * single most constrained smallest tile, which makes the search tiny.
 * Prunes: tiles must stay one connected group, and the smallest tiles must
 * stay pairable.
 */
export class Solver {
  readonly n: number;
  private memo = new Map<string, boolean>();
  nodes = 0;
  constructor(n: number) { this.n = n; }

  /** The only moves worth trying from `b` (empty array = dead). */
  canonicalMoves(b: ArrayLike<number>): Move[] {
    const n = this.n;
    let m = Infinity;
    for (let i = 0; i < b.length; i++) if (b[i] > 0 && b[i] < m) m = b[i];
    if (m === Infinity) return [];
    let best: Move[] | null = null;
    for (let i = 0; i < b.length; i++) {
      if (b[i] !== m) continue;
      const moves: Move[] = [];
      for (const j of nbrs(i, n)) if (b[j] === m || b[j] < 0) moves.push([i, j], [j, i]);
      if (!best || moves.length < best.length) best = moves;
      if (best.length === 0) break;
    }
    return best ?? [];
  }

  private viable(b: ArrayLike<number>, tiles: number): boolean {
    return tiles <= 2 || (connected(b, this.n) && smallestTilesPairable(b, this.n));
  }

  /** true / false, or null if the node budget ran out. */
  solvable(cells: ArrayLike<number>, budget = 200_000): boolean | null {
    const stop = this.nodes + budget;
    let aborted = false;
    const rec = (b: number[], tiles: number): boolean => {
      if (tiles === 1) return true;
      const k = keyOf(b);
      const hit = this.memo.get(k);
      if (hit !== undefined) return hit;
      if (++this.nodes > stop) { aborted = true; return false; }
      let ok = false;
      if (this.viable(b, tiles)) {
        for (const mv of this.canonicalMoves(b)) {
          if (rec(applyMove(b, mv), tiles - 1)) { ok = true; break; }
          if (aborted) return false;
        }
      }
      this.memo.set(k, ok);
      return ok;
    };
    const start = Array.from(cells);
    const res = rec(start, tileCount(start));
    return aborted ? null : res;
  }

  /** A winning line from `cells`, or null if there is none (or the budget ran out). */
  path(cells: ArrayLike<number>, budget = 200_000): Move[] | null {
    let b = Array.from(cells);
    if (this.solvable(b, budget) !== true) return null;
    const out: Move[] = [];
    while (tileCount(b) > 1) {
      const step = this.canonicalMoves(b).find((mv) => this.solvable(applyMove(b, mv), budget) === true);
      if (!step) return null;
      out.push(step);
      b = applyMove(b, step);
    }
    return out;
  }

  /** Distinct solutions up to the order of independent merges (capped). */
  countSolutions(cells: ArrayLike<number>, cap = SOLUTION_CAP): number {
    const ways = new Map<string, number>();
    const rec = (b: number[], tiles: number): number => {
      if (tiles === 1) return 1;
      const k = keyOf(b);
      const hit = ways.get(k);
      if (hit !== undefined) return hit;
      let total = 0;
      if (this.viable(b, tiles)) {
        for (const mv of this.canonicalMoves(b)) {
          total = Math.min(cap, total + rec(applyMove(b, mv), tiles - 1));
          if (total >= cap) break;
        }
      }
      ways.set(k, total);
      return total;
    };
    const start = Array.from(cells);
    return rec(start, tileCount(start));
  }
}

/* ------------------------------------------------- explanations -- */
const cellName = (i: number, n: number) => `row ${Math.floor(i / n) + 1}, column ${(i % n) + 1}`;
const tileName = (v: number) => (v < 0 ? `the ${tileLabel(v)} wildcard` : `the ${v}`);
const dirWord = (s: number, d: number, n: number) => (d === s - n ? 'up' : d === s + n ? 'down' : d === s - 1 ? 'left' : 'right');

/**
 * Why the solver plays `move` from `cells`, in plain words. Built from the
 * same facts the solver uses: the smallest tiles can only ever meet an
 * adjacent equal tile or wildcard, a tile with one possible partner is
 * forced, and merging the other way round would strand something.
 */
export function explainMove(cells: ArrayLike<number>, n: number, [src, dst]: Move, solver = new Solver(n)): string {
  const a = cells[src], b = cells[dst];
  const verb = `Merge ${tileName(a)} at ${cellName(src, n)} ${dirWord(src, dst, n)} into ${tileName(b)}.`;
  // The smallest number on the board and the tile the solver is pairing.
  let m = Infinity;
  for (let i = 0; i < cells.length; i++) if (cells[i] > 0 && cells[i] < m) m = cells[i];
  const small = a === m ? src : dst;
  const partners = new Set<number>();
  for (const [s2, d2] of legalMoves(cells, n)) {
    if (s2 === small) partners.add(d2);
    if (d2 === small) partners.add(s2);
  }
  const reasons: string[] = [];
  if (tileCount(cells) === 2) reasons.push('Last merge.');
  else if (partners.size === 1) reasons.push(`The ${m} at ${cellName(small, n)} has only one tile it can ever merge with.`);
  else reasons.push(`Nothing on the board will ever become a ${m} again, so the ${m}s have to pair up now.`);
  if (tileCount(cells) > 2) {
    const reverse = applyMove(cells, [dst, src]);
    const reverseOk = mergeValue(cells[dst], cells[src]) !== 0 && solver.solvable(reverse) === true;
    if (!reverseOk) reasons.push('Merging the other way round would leave the board unfinishable.');
  }
  return `${verb} ${reasons.join(' ')}`;
}

export function solve(cells: ArrayLike<number>, n: number): Move[] | null {
  return new Solver(n).path(cells);
}
export const isSolvable = (cells: ArrayLike<number>, n: number) => new Solver(n).solvable(cells) === true;

export const SOLUTION_CAP = 200;

/**
 * Grade a board along a winning line: at every step, how many legal moves
 * would already make the board unwinnable ("tempting dead ends")?
 */
export function analyze(cells: ArrayLike<number>, n: number, line: readonly Move[], solver = new Solver(n), withCount = true): Grade {
  let b = Array.from(cells);
  let moves = 0, traps = 0, firstMoves = 0, trapFirstMoves = 0, unknown = 0;
  line.forEach((step, depth) => {
    const legal = legalMoves(b, n);
    for (const m of legal) {
      const next = applyMove(b, m);
      const tiles = tileCount(next);
      let ok: boolean | null = tiles === 1 ? true : solver.solvable(next, 60_000);
      if (ok === null) { unknown++; ok = true; }       // undecided within budget: not counted as a trap
      moves++;
      if (!ok) traps++;
      if (depth === 0) { firstMoves++; if (!ok) trapFirstMoves++; }
    }
    b = applyMove(b, step);
  });
  const solutions = withCount ? solver.countSolutions(cells) : 0;
  return { solutions, exact: unknown === 0, deadEnds: traps, trapRate: moves ? traps / moves : 0, firstMoves, trapFirstMoves };
}

/* ------------------------------------------------------ seed codes -- */
// "<size><E|M|H><W|WW?><X?>-<TOKEN>": W = few wildcards, WW = many, X = mixed numbers.
const DIFF_LETTER: Record<Difficulty, string> = { easy: 'E', medium: 'M', hard: 'H' };
const DIFFS: Record<string, Difficulty> = { E: 'easy', M: 'medium', H: 'hard' };
const TOKEN_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SIZES = [3, 4, 5, 6] as const;

export function randomToken(len = 6): string {
  let s = '';
  for (let i = 0; i < len; i++) s += TOKEN_CHARS[Math.floor(Math.random() * TOKEN_CHARS.length)];
  return s;
}
export function makeCode(o: Options, token: string): string {
  const w = o.wildcards === 'few' ? 'W' : o.wildcards === 'many' ? 'WW' : '';
  return `${o.size}${DIFF_LETTER[o.difficulty]}${w}${o.flavour === 'mixed' ? 'X' : ''}-${token}`;
}
export function parseCode(input: unknown, fallback?: Options | null): (Options & { code: string }) | null {
  const raw = String(input ?? '').trim().toUpperCase();
  const m = raw.match(/^([3-6])([EMH])(W{0,2})(X?)-([A-Z0-9]{1,16})$/);
  if (m) {
    return {
      size: +m[1], difficulty: DIFFS[m[2]], wildcards: m[3] === 'WW' ? 'many' : m[3] === 'W' ? 'few' : 'off',
      flavour: m[4] ? 'mixed' : 'pow2', code: raw,
    };
  }
  const token = raw.replace(/[^A-Z0-9]/g, '').slice(0, 16);
  if (!token || !fallback) return null;
  const o: Options = { size: fallback.size, difficulty: fallback.difficulty, wildcards: fallback.wildcards, flavour: fallback.flavour };
  return { ...o, code: makeCode(o, token) };
}

/* ------------------------------------------------------ generator -- */
export const WILD_POOL: Record<WildMode, number[]> = {
  off: [],
  few: [plus(1), plus(3), times(2)],
  many: [plus(1), plus(3), plus(5), times(2), times(3), times(4)],
};
export function wildLimit(mode: WildMode, size: number): number {
  if (mode === 'off') return 0;
  return mode === 'few' ? (size <= 3 ? 1 : 2) : size - 1;
}

/**
 * Difficulty bands on trapRate (the share of legal moves along the solution
 * that would already make the board unwinnable). Bigger boards are naturally
 * more treacherous, so the cut points are set per size from measured spreads.
 */
const CUTS: Record<number, [number, number]> = { 3: [0.42, 0.52], 4: [0.48, 0.56], 5: [0.56, 0.62], 6: [0.6, 0.64] };
/** Wildcards add traps of their own (numbers nothing else matches), so their bands sit a little higher. */
const WILD_SHIFT: Record<WildMode, number> = { off: 0, few: 0.04, many: 0.08 };
export function band(size: number, d: Difficulty, wildcards: WildMode = 'off'): [number, number] {
  const [a0, b0] = CUTS[size] ?? CUTS[6];
  const a = a0 + WILD_SHIFT[wildcards], b = b0 + WILD_SHIFT[wildcards];
  return d === 'easy' ? [0, a] : d === 'medium' ? [a, b] : [b, 1.01];
}
export const inBand = (p: Pick<Puzzle, 'size' | 'difficulty' | 'wildcards' | 'grade'>) => {
  const [lo, hi] = band(p.size, p.difficulty, p.wildcards);
  return p.grade.trapRate >= lo && p.grade.trapRate < hi;
};

function startValue(o: Options, rng: Rng): number {
  // Big enough that every one of the n*n cells can hold at least a 1.
  const n2 = o.size * o.size;
  let p = 1;
  while (p < n2 * 2) p *= 2;
  const extra = o.difficulty === 'easy' ? rng.int(2) : o.difficulty === 'medium' ? 1 + rng.int(2) : 2 + rng.int(2);
  let v = p * 2 ** extra;
  if (o.flavour === 'mixed') v = (v / 4) * rng.pick([3, 5, 7]);   // 3·2^k etc.: non-power partners
  return v;
}

/** Split v at a cell into [stays-on-cell, goes-to-neighbour] the way a merge could have made it. */
function splits(v: number, wildOK: boolean, pool: number[]): [number, number][] {
  const out: [number, number][] = [];
  if (v % 2 === 0 && v >= 2) out.push([v / 2, v / 2]);
  if (wildOK) {
    for (const w of pool) {
      const { op, k } = wildOf(w);
      const num = op === '+' ? v - k : v % k === 0 ? v / k : 0;
      if (num >= 1 && Number.isInteger(num)) { out.push([num, w], [w, num]); }
    }
  }
  return out;
}

/** One reverse-split fill. Returns the board and its forward solution, or null. */
function fill(o: Options, rng: Rng, boost = 0): { cells: number[]; solution: Move[]; target: number } | null {
  const n = o.size, N = n * n;
  const cells = new Array<number>(N).fill(0);
  const target = startValue(o, rng) * 2 ** boost;
  cells[rng.int(N)] = target;
  const reverse: Move[] = [];
  const pool = WILD_POOL[o.wildcards];
  const limit = wildLimit(o.wildcards, n);
  let wilds = 0;
  // Bias: easy boards split big tiles first (lots of small equal numbers);
  // hard boards split more evenly, leaving larger "anchors".
  const alpha = o.difficulty === 'easy' ? 1.6 : o.difficulty === 'medium' ? 1.0 : 0.6;

  for (let placed = 1; placed < N; placed++) {
    const cands: { i: number; nb: number[]; w: number }[] = [];
    for (let i = 0; i < N; i++) {
      const v = cells[i];
      if (v <= 0) continue;
      const r = Math.floor(i / n), c = i % n;
      const nb = [i - n, i + n, c > 0 ? i - 1 : -1, c < n - 1 ? i + 1 : -1].filter((j) => j >= 0 && j < N && cells[j] === 0);
      if (!nb.length || !splits(v, false, pool).length) continue;
      void r;
      cands.push({ i, nb, w: v ** alpha });
    }
    if (!cands.length) return null;
    let roll = rng() * cands.reduce((s, x) => s + x.w, 0);
    let pick = cands[0];
    for (const x of cands) { roll -= x.w; if (roll <= 0) { pick = x; break; } }
    const v = cells[pick.i];
    // Wildcards go in during the second half of the fill, and only where the
    // number left behind can still be split (or the board is nearly full), so
    // odd leftovers never jam the fill.
    const remaining = N - 1 - placed;
    const late = placed >= N / 2;
    const useWild = late && wilds < limit && rng() < (o.wildcards === 'many' ? 0.45 : 0.3);
    let opts = splits(v, useWild, pool);
    if (useWild) {
      // Value still on the board after the split must cover every square left
      // to fill plus every number tile (each ends as at least a 1).
      let mass = 0, numbers = 0;
      for (const c of cells) if (c > 0) { mass += c; numbers++; }
      const w = opts.filter(([a, b]) => {
        if (a >= 0 && b >= 0) return false;
        const num = a > 0 ? a : b;
        const massAfter = mass - v + num;
        return (num % 2 === 0 || remaining <= 1) && massAfter >= remaining + numbers;
      });
      opts = w.length ? w : splits(v, false, pool);
    }
    if (!opts.length) opts = splits(v, false, pool);
    if (!opts.length) return null;
    const [stay, go] = rng.pick(opts);
    const j = rng.pick(pick.nb);
    cells[pick.i] = stay;
    cells[j] = go;
    if (stay < 0 || go < 0) wilds++;
    reverse.push([j, pick.i]);                        // forward: merge j INTO pick.i
  }
  return { cells, solution: reverse.reverse(), target };
}

export function generate(options: Partial<Options> & { code?: string; bands?: boolean }): Puzzle {
  const o: Options = {
    size: options.size ?? 4, difficulty: options.difficulty ?? 'medium',
    wildcards: options.wildcards ?? 'off', flavour: options.flavour ?? 'pow2',
  };
  const seed = options.code ?? makeCode(o, randomToken());
  const rng = makeRng(`twine|${seed}`);
  const [lo, hi] = band(o.size, o.difficulty, o.wildcards);
  let best: { p: Puzzle; miss: number; solver: Solver } | null = null;

  const maxAttempts = 40;
  let jams = 0;
  for (let attempt = 1; attempt <= maxAttempts * 2; attempt++) {
    if (attempt > maxAttempts && best) break;        // enough tries: keep the closest board
    // If fills keep jamming (the edge of the board sealed by unsplittable 1s),
    // give later attempts more total value to work with.
    const f = fill(o, rng, Math.min(3, Math.floor(jams / 6)));
    if (!f) { jams++; continue; }
    // Grade without counting solutions first (the count is only needed for the board we keep).
    const solver = new Solver(o.size);
    const grade = analyze(f.cells, o.size, f.solution, solver, false);
    const p: Puzzle = { ...o, seed, cells: f.cells, solution: f.solution, target: f.target, grade, attempts: attempt };
    const keep = (q: Puzzle): Puzzle => { q.grade.solutions = solver.countSolutions(q.cells); return q; };
    if (options.bands === false) return keep(p);
    const t = grade.trapRate;
    const miss = t < lo ? lo - t : t >= hi ? t - hi + 1e-9 : 0;
    if (miss === 0) return keep(p);
    if (!best || miss < best.miss) best = { p, miss, solver };
  }
  if (best) { best.p.grade.solutions = best.solver.countSolutions(best.p.cells); return best.p; }
  throw new Error(`Could not generate a board for ${seed}`);
}

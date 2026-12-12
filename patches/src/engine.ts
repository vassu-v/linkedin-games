/* ==========================================================================
   QUILTWORK ENGINE: seeded RNG, puzzle generator, exact solver
   --------------------------------------------------------------------------
   Pure logic, no DOM. The browser bundle and the Node tests import this same
   module, so the property tests check exactly the code the game ships.

   A cell index is r * cols + c.
   ========================================================================== */

/* ------------------------------------------------------------- types -- */
export type Badge = 'square' | 'tall' | 'wide' | 'free';
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface Clue {
  id: number;
  r: number;
  c: number;
  area: number;
  badge: Badge;
  showArea: boolean;
  showBadge: boolean;
}
export interface Patch { clue: number; cells: number[] }
export interface Puzzle {
  rows: number;
  cols: number;
  size: number;
  difficulty: Difficulty;
  freeform: boolean;
  seed: string;
  clues: Clue[];
  solution: Patch[];
  colors: number[];
  attempts: number;
}
export interface PuzzleOptions { size: number; difficulty: Difficulty; freeform: boolean }
export interface ParsedCode extends PuzzleOptions { code: string }
export interface Rng {
  (): number;
  int(n: number): number;
  range(a: number, b: number): number;
  pick<T>(arr: readonly T[]): T;
  shuffle<T>(arr: T[]): T[];
}
export interface Box { r0: number; r1: number; c0: number; c1: number; h: number; w: number }
export type ShapeCache = Record<string, number[][]>;
export interface Candidates {
  candClue: number[];
  candCells: number[][];
  masks: Int32Array;
  W: number;
  cellCands: number[][];
}
export interface SolveResult {
  count: number;
  solution: Patch[] | null;
  aborted: boolean;
  nodes: number;
  candidates: number;
}
interface RawPatch { cells: number[]; free: boolean }

/* --------------------------------------------------------------- RNG -- */
/** xmur3 string hash: turns any seed string into a 32-bit state. */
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

/** mulberry32: tiny, fast, good-enough PRNG. */
export function mulberry32(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed: string): Rng {
  const next = mulberry32(hashString(String(seed)));
  const rng = (() => next()) as Rng;
  rng.int = (n) => Math.floor(next() * n);
  rng.range = (a, b) => a + Math.floor(next() * (b - a + 1));
  rng.pick = (arr) => arr[Math.floor(next() * arr.length)];
  rng.shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };
  return rng;
}

/* -------------------------------------------------------- seed codes -- */
// A share code carries the settings, so pasting it reproduces the board:
//   "<size><E|M|H>[F]-<TOKEN>"  e.g. "7M-K3F9QZ", "10HF-AB12CD"
export const SIZES = [5, 6, 7, 8, 10] as const;
const DIFFS: Record<string, Difficulty> = { E: 'easy', M: 'medium', H: 'hard' };
const DIFF_LETTER: Record<Difficulty, string> = { easy: 'E', medium: 'M', hard: 'H' };
const TOKEN_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomToken(len = 6): string {
  let s = '';
  for (let i = 0; i < len; i++) s += TOKEN_CHARS[Math.floor(Math.random() * TOKEN_CHARS.length)];
  return s;
}
export function makeCode(opts: PuzzleOptions, token: string): string {
  return `${opts.size}${DIFF_LETTER[opts.difficulty]}${opts.freeform ? 'F' : ''}-${token}`;
}
/** Parse a share code. An arbitrary string becomes a code built from the
 *  `fallback` settings plus that string, so any text is a valid seed. */
export function parseCode(input: unknown, fallback?: PuzzleOptions | null): ParsedCode | null {
  const raw = String(input ?? '').trim().toUpperCase();
  const m = raw.match(/^(5|6|7|8|10)([EMH])(F?)-([A-Z0-9]{1,16})$/);
  if (m) return { size: +m[1], difficulty: DIFFS[m[2]], freeform: m[3] === 'F', code: raw };
  const token = raw.replace(/[^A-Z0-9]/g, '').slice(0, 16);
  if (!token || !fallback) return null;
  const o: PuzzleOptions = { size: fallback.size, difficulty: fallback.difficulty, freeform: !!fallback.freeform };
  return { ...o, code: makeCode(o, token) };
}

/* ----------------------------------------------------- shape helpers -- */
export function badgeFor(w: number, h: number): Exclude<Badge, 'free'> {
  return w === h ? 'square' : h > w ? 'tall' : 'wide';
}
export function bbox(cells: readonly number[], cols: number): Box {
  let r0 = Infinity, r1 = -1, c0 = Infinity, c1 = -1;
  for (const i of cells) {
    const r = (i / cols) | 0, c = i % cols;
    if (r < r0) r0 = r;
    if (r > r1) r1 = r;
    if (c < c0) c0 = c;
    if (c > c1) c1 = c;
  }
  return { r0, r1, c0, c1, h: r1 - r0 + 1, w: c1 - c0 + 1 };
}
export function isRectangle(cells: readonly number[], cols: number): boolean {
  const b = bbox(cells, cols);
  return b.w * b.h === new Set(cells).size;
}
export function isConnected(cells: readonly number[], cols: number): boolean {
  const set = new Set(cells);
  if (!set.size) return false;
  const start = cells[0], seen = new Set([start]), stack = [start];
  while (stack.length) {
    const i = stack.pop()!, c = i % cols;
    const nb = [i - cols, i + cols];
    if (c > 0) nb.push(i - 1);
    if (c < cols - 1) nb.push(i + 1);
    for (const n of nb) if (set.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
  }
  return seen.size === set.size;
}

/** Does a set of cells satisfy a clue, judged only by what the clue SHOWS?
 *  This is the player-facing rule, and the solvers use the same definition. */
export function satisfiesVisible(cells: readonly number[], clue: Clue, cols: number): boolean {
  const area = clue.showArea ? clue.area : null;
  const badge = clue.showBadge ? clue.badge : null;
  if (area != null && cells.length !== area) return false;
  if (badge === 'free') return isConnected(cells, cols);
  if (!isRectangle(cells, cols)) return false;
  if (badge) {
    const b = bbox(cells, cols);
    if (badgeFor(b.w, b.h) !== badge) return false;
  }
  return true;
}

/* ------------------------------------------------------ partitioning -- */
/** Target average and maximum patch area for a board size. */
function profile(rows: number, cols: number): { target: number; maxA: number } {
  const n = rows * cols;
  if (n <= 25) return { target: 5.0, maxA: 8 };
  if (n <= 36) return { target: 5.8, maxA: 9 };
  if (n <= 49) return { target: 6.8, maxA: 12 };
  if (n <= 64) return { target: 7.0, maxA: 12 };
  return { target: 7.2, maxA: 16 };
}

/** Recursive guillotine split into rectangles of area >= 2. */
export function guillotine(rows: number, cols: number, rng: Rng): RawPatch[] {
  const { target, maxA } = profile(rows, cols);
  const rects: { r: number; c: number; h: number; w: number }[] = [];
  const split = (r: number, c: number, h: number, w: number): void => {
    const A = h * w;
    let stop: boolean;
    if (A < 4) stop = true;
    else if (A > maxA) stop = false;
    else {
      // Small rectangles usually stop, big ones usually split further.
      const p = A <= target * 0.6 ? 0.9 : A <= target * 1.1 ? 0.75 : A <= target * 1.6 ? 0.4 : 0.12;
      const thin = (h === 1 || w === 1) && A > 4 ? 0.5 : 1;   // break up long strips
      stop = rng() < p * thin;
    }
    const opts: ['h' | 'v', number][] = [];
    if (!stop) {
      for (let k = 1; k < h; k++) if (k * w >= 2 && (h - k) * w >= 2) opts.push(['h', k]);
      for (let k = 1; k < w; k++) if (h * k >= 2 && h * (w - k) >= 2) opts.push(['v', k]);
    }
    if (stop || !opts.length) { rects.push({ r, c, h, w }); return; }
    // Prefer cutting across the longer side so pieces stay chunky.
    const longer = h > w ? 'h' : w > h ? 'v' : null;
    let pool = opts;
    if (longer && rng() < 0.75) {
      const pref = opts.filter((o) => o[0] === longer);
      if (pref.length) pool = pref;
    }
    const [dir, k] = rng.pick(pool);
    if (dir === 'h') { split(r, c, k, w); split(r + k, c, h - k, w); }
    else { split(r, c, h, k); split(r, c + k, h, w - k); }
  };
  split(0, 0, rows, cols);
  return rects.map((q) => {
    const cells: number[] = [];
    for (let y = q.r; y < q.r + q.h; y++) for (let x = q.c; x < q.c + q.w; x++) cells.push(y * cols + x);
    return { cells, free: false };
  });
}

/** Merge pairs of neighbouring rectangles into non-rectangular freeform
 *  pieces (L / T / S / Z shapes). The partition stays exact. */
export function addFreeform(patches: RawPatch[], rows: number, cols: number, rng: Rng, count: number, maxArea: number): RawPatch[] {
  for (let k = 0; k < count; k++) {
    const owner = new Int32Array(rows * cols).fill(-1);
    patches.forEach((p, pi) => p.cells.forEach((i) => (owner[i] = pi)));
    const pairs: [number, number][] = [];
    const seen = new Set<string>();
    for (let i = 0; i < rows * cols; i++) {
      const r = (i / cols) | 0, c = i % cols;
      const nb: number[] = [];
      if (c < cols - 1) nb.push(i + 1);
      if (r < rows - 1) nb.push(i + cols);
      for (const j of nb) {
        const a = owner[i], b = owner[j];
        if (a === b) continue;
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const pa = patches[a], pb = patches[b];
        if (pa.free || pb.free) continue;
        const union = pa.cells.concat(pb.cells);
        if (union.length > maxArea || union.length < 4 || isRectangle(union, cols)) continue;
        pairs.push([a, b]);
      }
    }
    if (!pairs.length) break;
    const [a, b] = rng.pick(pairs);
    const merged = { cells: patches[a].cells.concat(patches[b].cells).sort((x, y) => x - y), free: true };
    patches = patches.filter((_, i) => i !== a && i !== b);
    patches.push(merged);
  }
  return patches;
}

/* ------------------------------------------------------------ solver -- */
/**
 * Every legal placement of every clue, judged by VISIBLE info only:
 * rectangles of matching area/badge (or connected shapes for freeform)
 * that contain the clue cell and no other clue. Placements are bitmasks
 * (Int32 words), so an overlap test is a few ANDs.
 */
export function enumerateCandidates(rows: number, cols: number, clues: readonly Clue[], opts: { cache?: ShapeCache } = {}): Candidates {
  const N = rows * cols, W = (N + 31) >>> 5;
  const clueAt = new Int32Array(N).fill(-1);
  clues.forEach((cl, i) => (clueAt[cl.r * cols + cl.c] = i));

  // 2-D prefix sum of clue cells for O(1) "how many clues in this rect".
  const P = new Int32Array((rows + 1) * (cols + 1));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      P[(r + 1) * (cols + 1) + c + 1] = (clueAt[r * cols + c] >= 0 ? 1 : 0) +
        P[r * (cols + 1) + c + 1] + P[(r + 1) * (cols + 1) + c] - P[r * (cols + 1) + c];
  const rectClues = (r: number, c: number, h: number, w: number) =>
    P[(r + h) * (cols + 1) + c + w] - P[r * (cols + 1) + c + w] - P[(r + h) * (cols + 1) + c] + P[r * (cols + 1) + c];

  const candClue: number[] = [], candCells: number[][] = [];
  const add = (ci: number, cells: number[]) => { candClue.push(ci); candCells.push(cells); };

  for (let ci = 0; ci < clues.length; ci++) {
    const cl = clues[ci];
    const area = cl.showArea ? cl.area : null;
    const badge = cl.showBadge ? cl.badge : null;
    if (badge === 'free') {
      // All connected shapes of exactly `area` cells through the clue that
      // avoid every other clue. Cached: a freeform clue never changes.
      const key = `free:${ci}:${area}`;
      let shapes = opts.cache?.[key];
      if (!shapes) {
        const out: number[][] = [];
        const allowed = new Uint8Array(N);
        for (let i = 0; i < N; i++) allowed[i] = clueAt[i] < 0 || clueAt[i] === ci ? 1 : 0;
        enumPolyominoes(cl.r * cols + cl.c, area ?? cl.area, allowed, rows, cols, (cells) => out.push(cells));
        shapes = out;
        if (opts.cache) opts.cache[key] = shapes;
      }
      for (const cells of shapes) add(ci, cells);
      continue;
    }
    for (let h = 1; h <= rows; h++) {
      for (let w = 1; w <= cols; w++) {
        if (area != null && w * h !== area) continue;
        if (badge && badgeFor(w, h) !== badge) continue;
        for (let r = Math.max(0, cl.r - h + 1); r <= Math.min(cl.r, rows - h); r++) {
          for (let c = Math.max(0, cl.c - w + 1); c <= Math.min(cl.c, cols - w); c++) {
            if (rectClues(r, c, h, w) !== 1) continue;
            const cells: number[] = [];
            for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) cells.push(y * cols + x);
            add(ci, cells);
          }
        }
      }
    }
  }

  const M = candClue.length;
  const masks = new Int32Array(M * W);
  const cellCands: number[][] = Array.from({ length: N }, () => []);
  for (let k = 0; k < M; k++) {
    for (const i of candCells[k]) {
      masks[k * W + (i >>> 5)] |= 1 << (i & 31);
      cellCands[i].push(k);
    }
  }
  return { candClue, candCells, masks, W, cellCands };
}

/**
 * Exact solver: exact-cover the grid with a most-constrained-cell-first
 * backtrack and count solutions, stopping at `limit`.
 */
export function solve(rows: number, cols: number, clues: readonly Clue[],
  opts: { limit?: number; nodeLimit?: number; cache?: ShapeCache } = {}): SolveResult {
  const limit = opts.limit ?? 2;
  const nodeLimit = opts.nodeLimit ?? 2e6;
  const N = rows * cols;
  const { candClue, candCells, masks, W, cellCands } = enumerateCandidates(rows, cols, clues, opts);
  const occ = new Int32Array(W);
  const used = new Uint8Array(clues.length);
  const chosen: number[] = [];
  let count = 0, nodes = 0, aborted = false;
  let first: Patch[] | null = null;

  const fits = (k: number) => {
    const o = k * W;
    for (let w = 0; w < W; w++) if (masks[o + w] & occ[w]) return false;
    return true;
  };
  const toggle = (k: number) => { const o = k * W; for (let w = 0; w < W; w++) occ[w] ^= masks[o + w]; };

  const dfs = (): void => {
    if (++nodes > nodeLimit) { aborted = true; return; }
    let best = -1, bestCnt = Infinity;
    for (let i = 0; i < N; i++) {
      if (occ[i >>> 5] & (1 << (i & 31))) continue;
      const list = cellCands[i];
      let cnt = 0;
      for (let j = 0; j < list.length && cnt < bestCnt; j++) {
        const k = list[j];
        if (!used[candClue[k]] && fits(k)) cnt++;
      }
      if (cnt === 0) return;                    // an uncoverable cell: dead end
      if (cnt < bestCnt) { bestCnt = cnt; best = i; if (cnt === 1) break; }
    }
    if (best < 0) {                             // every cell covered
      count++;
      first ??= chosen.map((k) => ({ clue: clues[candClue[k]].id, cells: candCells[k].slice() }));
      return;
    }
    for (const k of cellCands[best]) {
      if (used[candClue[k]] || !fits(k)) continue;
      used[candClue[k]] = 1; toggle(k); chosen.push(k);
      dfs();
      chosen.pop(); toggle(k); used[candClue[k]] = 0;
      if (count >= limit || aborted) return;
    }
  };
  dfs();
  return { count, solution: first, aborted, nodes, candidates: candClue.length };
}

/** Redelmeier: every connected cell set of size k containing `start`
 *  within `allowed`, each produced exactly once. */
export function enumPolyominoes(start: number, k: number, allowed: Uint8Array, rows: number, cols: number,
  emit: (cells: number[]) => void): void {
  if (k === 1) { emit([start]); return; }
  const seen = new Uint8Array(rows * cols);
  const cur = [start];
  seen[start] = 1;
  const nbrs = (i: number) => {
    const r = (i / cols) | 0, c = i % cols, out: number[] = [];
    if (r > 0) out.push(i - cols);
    if (r < rows - 1) out.push(i + cols);
    if (c > 0) out.push(i - 1);
    if (c < cols - 1) out.push(i + 1);
    return out;
  };
  let emitted = 0;
  const CAP = 200000;
  const rec = (untried: number[]): void => {
    if (cur.length === k) { emit(cur.slice().sort((a, b) => a - b)); emitted++; return; }
    const u = untried.slice();
    while (u.length && emitted < CAP) {
      const v = u.pop()!;
      const added: number[] = [];
      for (const n of nbrs(v)) if (allowed[n] && !seen[n]) { seen[n] = 1; added.push(n); }
      cur.push(v);
      rec(u.concat(added));
      cur.pop();
      for (const n of added) seen[n] = 0;
    }
  };
  const init: number[] = [];
  for (const n of nbrs(start)) if (allowed[n]) { seen[n] = 1; init.push(n); }
  rec(init);
}

/* --------------------------------------------------------- generator -- */
const isUnique = (rows: number, cols: number, clues: Clue[], cache: ShapeCache) => {
  const res = solve(rows, cols, clues, { limit: 2, nodeLimit: 25000, cache });
  return !res.aborted && res.count === 1;
};

/**
 * Build a puzzle backwards: cut the grid (that IS the solution), describe
 * each piece with a clue, verify uniqueness, then hide clue info one item
 * at a time, keeping a hide only if the puzzle stays uniquely solvable.
 */
export function generate(options: Partial<PuzzleOptions> & { rows?: number; cols?: number; code?: string }): Puzzle {
  const size = options.size ?? 7;
  const rows = options.rows ?? size, cols = options.cols ?? size;
  const difficulty = options.difficulty ?? 'medium';
  const freeform = !!options.freeform;
  const code = options.code ?? makeCode({ size, difficulty, freeform }, randomToken());
  const rng = makeRng(`quiltwork|${code}|${rows}x${cols}`);

  for (let attempt = 0; attempt < 400; attempt++) {
    let patches = guillotine(rows, cols, rng);
    if (freeform) {
      const n = rows * cols <= 49 ? 1 : 2;
      patches = addFreeform(patches, rows, cols, rng, n, rows * cols <= 36 ? 6 : 7);
      if (!patches.some((p) => p.free)) continue;   // freeform mode must contain one
    }
    // Target patch count: about one per 5-7 cells; reject outliers.
    const expected = (rows * cols) / profile(rows, cols).target;
    if (patches.length < expected * 0.7 || patches.length > expected * 1.45) continue;

    rng.shuffle(patches);
    const clues: Clue[] = patches.map((p, id) => {
      const cell = rng.pick(p.cells);
      const b = bbox(p.cells, cols);
      return {
        id, r: (cell / cols) | 0, c: cell % cols, area: p.cells.length,
        badge: p.free ? 'free' : badgeFor(b.w, b.h), showArea: true, showBadge: true,
      };
    });
    const cache: ShapeCache = {};
    if (!isUnique(rows, cols, clues, cache)) continue;

    hideClues(rows, cols, clues, difficulty, rng, cache);

    return {
      rows, cols, size, difficulty, freeform, seed: code, clues,
      solution: patches.map((p, id) => ({ clue: id, cells: p.cells.slice().sort((a, b) => a - b) })),
      colors: colorPatches(patches, rows, cols),
      attempts: attempt + 1,
    };
  }
  throw new Error(`Could not generate a puzzle for ${code}`);
}

type Field = 'showArea' | 'showBadge';
function hideClues(rows: number, cols: number, clues: Clue[], difficulty: Difficulty, rng: Rng, cache: ShapeCache): void {
  if (difficulty === 'easy') return;
  const one = (): Field => (rng() < 0.5 ? 'showArea' : 'showBadge');
  for (const i of rng.shuffle(clues.map((_, i) => i))) {
    const cl = clues[i];
    if (cl.badge === 'free') continue;          // freeform clues stay fully shown
    const roll = rng();
    let plan: Field[][] = [];
    if (difficulty === 'medium') {
      if (roll < 0.45) plan = [rng() < 0.5 ? ['showArea'] : ['showBadge'], rng() < 0.5 ? ['showBadge'] : ['showArea']];
    } else if (roll < 0.3) plan = [['showArea', 'showBadge'], [one()]];
    else if (roll < 0.85) plan = [[one()], [one()]];
    // Try each plan in order; the first one that keeps uniqueness wins.
    for (const fields of plan) {
      for (const f of fields) cl[f] = false;
      if (isUnique(rows, cols, clues, cache)) break;
      for (const f of fields) cl[f] = true;
    }
  }
}

/** Greedy colouring so neighbouring patches get different fabric colours. */
export function colorPatches(patches: readonly { cells: number[] }[], rows: number, cols: number): number[] {
  const PAL = 10;
  const owner = new Int32Array(rows * cols);
  patches.forEach((p, pi) => p.cells.forEach((i) => (owner[i] = pi)));
  const adj = patches.map(() => new Set<number>());
  for (let i = 0; i < rows * cols; i++) {
    const r = (i / cols) | 0, c = i % cols;
    if (c < cols - 1 && owner[i] !== owner[i + 1]) { adj[owner[i]].add(owner[i + 1]); adj[owner[i + 1]].add(owner[i]); }
    if (r < rows - 1 && owner[i] !== owner[i + cols]) { adj[owner[i]].add(owner[i + cols]); adj[owner[i + cols]].add(owner[i]); }
  }
  const colors: number[] = new Array(patches.length).fill(-1);
  patches.forEach((_, i) => {
    const taken = new Set([...adj[i]].map((j) => colors[j]));
    let c = (i * 3) % PAL, tries = 0;
    while (taken.has(c) && tries++ < PAL) c = (c + 1) % PAL;
    colors[i] = c;
  });
  return colors;
}

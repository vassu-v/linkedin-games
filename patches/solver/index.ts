/* ==========================================================================
   QUILTWORK SOLVER LIBRARY
   --------------------------------------------------------------------------
   Solve any Quiltwork board with one of four strategies. All of them read
   the same legal placements (every rectangle, or connected shape for an
   any-shape clue, that matches what the clue shows and covers no other clue)
   and return the same answers. They differ in how they search. See README.md
   for the complexity of each and measured numbers.

     naive      backtracking, first empty square in reading order
     mrv        exact cover, most constrained square first, bitmask overlap tests
     dlx        Knuth's Algorithm X with Dancing Links
     logic      human-style deductions (one fit, only reach, lookahead, trial)

   Usage:
     import { solveBoard } from './patches/solver/index.ts';
     const res = solveBoard(parseBoard(text), { strategy: 'dlx', limit: 2 });
   ========================================================================== */
import { enumerateCandidates, solve as mrvSolve } from '../src/engine.ts';
import { logicalSolve } from '../src/logic.ts';
import type { Patch } from '../src/engine.ts';
import type { Board } from './format.ts';

export { parseBoard, formatBoard, formatSolution } from './format.ts';
export type { Board } from './format.ts';

export type Strategy = 'naive' | 'mrv' | 'dlx' | 'logic';
export const STRATEGIES: readonly Strategy[] = ['naive', 'mrv', 'dlx', 'logic'];

export interface SolveResult {
  strategy: Strategy;
  /** Solutions found, up to `limit` (1 = solved, 2 with limit 2 = not unique). */
  count: number;
  solution: Patch[] | null;
  /** Search nodes visited (each strategy counts its own unit of work). */
  nodes: number;
  ms: number;
  /** True if the node budget ran out before the search finished. */
  aborted: boolean;
}

export interface SolveOptions {
  strategy?: Strategy;
  /** Stop after this many solutions (default 2, enough to prove uniqueness). */
  limit?: number;
  nodeLimit?: number;
}

export function solveBoard(board: Board, opts: SolveOptions = {}): SolveResult {
  const strategy = opts.strategy ?? 'dlx';
  const limit = opts.limit ?? 2;
  const nodeLimit = opts.nodeLimit ?? 5_000_000;
  const t0 = performance.now();
  const r = RUNNERS[strategy](board, limit, nodeLimit);
  return { strategy, ...r, ms: performance.now() - t0 };
}

type Runner = (b: Board, limit: number, nodeLimit: number) => Omit<SolveResult, 'strategy' | 'ms'>;

/* ------------------------------------------------------------ naive */
/** Fill the first empty square (reading order) with every placement that covers it. */
const naive: Runner = (b, limit, nodeLimit) => {
  const { candClue, candCells, cellCands } = enumerateCandidates(b.rows, b.cols, b.clues);
  const N = b.rows * b.cols;
  const owner = new Int8Array(N);
  const used = new Uint8Array(b.clues.length);
  const chosen: number[] = [];
  let count = 0, nodes = 0, aborted = false;
  let first: Patch[] | null = null;
  const rec = (from: number): void => {
    if (++nodes > nodeLimit) { aborted = true; return; }
    let cell = from;
    while (cell < N && owner[cell]) cell++;
    if (cell === N) {
      count++;
      first ??= chosen.map((k) => ({ clue: b.clues[candClue[k]].id, cells: candCells[k].slice() }));
      return;
    }
    for (const k of cellCands[cell]) {
      if (used[candClue[k]] || candCells[k].some((i) => owner[i])) continue;
      used[candClue[k]] = 1; for (const i of candCells[k]) owner[i] = 1; chosen.push(k);
      rec(cell + 1);
      chosen.pop(); for (const i of candCells[k]) owner[i] = 0; used[candClue[k]] = 0;
      if (count >= limit || aborted) return;
    }
  };
  rec(0);
  return { count, solution: first, nodes, aborted };
};

/* -------------------------------------------------------------- mrv */
const mrv: Runner = (b, limit, nodeLimit) => {
  const r = mrvSolve(b.rows, b.cols, b.clues, { limit, nodeLimit });
  return { count: r.count, solution: r.solution, nodes: r.nodes, aborted: r.aborted };
};

/* -------------------------------------------------------------- dlx */
/**
 * Algorithm X with Dancing Links. Columns: one per square, one per clue
 * (each clue is used exactly once). Rows: legal placements. Covering a
 * column unlinks every row that conflicts with it in O(row length), and
 * undoing is the same pointer moves in reverse.
 */
export function algorithmX(nCols: number, rows: readonly (readonly number[])[], limit: number, nodeLimit: number):
  { count: number; first: number[] | null; nodes: number; aborted: boolean } {
  const total = 1 + nCols + rows.reduce((s, r) => s + r.length, 0);
  const L = new Int32Array(total), R = new Int32Array(total), U = new Int32Array(total), D = new Int32Array(total);
  const C = new Int32Array(total), rowOf = new Int32Array(total), S = new Int32Array(nCols + 1);
  for (let i = 0; i <= nCols; i++) { L[i] = i - 1; R[i] = i + 1; U[i] = D[i] = i; C[i] = i; }
  L[0] = nCols; R[nCols] = 0;
  let next = nCols + 1;
  rows.forEach((cols, r) => {
    let head = -1;
    for (const c0 of cols) {
      const col = c0 + 1, x = next++;
      C[x] = col; rowOf[x] = r;
      U[x] = U[col]; D[x] = col; D[U[col]] = x; U[col] = x; S[col]++;
      if (head < 0) { head = x; L[x] = R[x] = x; } else { L[x] = L[head]; R[x] = head; R[L[head]] = x; L[head] = x; }
    }
  });
  const cover = (c: number) => {
    R[L[c]] = R[c]; L[R[c]] = L[c];
    for (let i = D[c]; i !== c; i = D[i]) for (let j = R[i]; j !== i; j = R[j]) { U[D[j]] = U[j]; D[U[j]] = D[j]; S[C[j]]--; }
  };
  const uncover = (c: number) => {
    for (let i = U[c]; i !== c; i = U[i]) for (let j = L[i]; j !== i; j = L[j]) { S[C[j]]++; U[D[j]] = j; D[U[j]] = j; }
    R[L[c]] = c; L[R[c]] = c;
  };
  const stack: number[] = [];
  let count = 0, nodes = 0, aborted = false;
  let first: number[] | null = null;
  const search = (): void => {
    if (R[0] === 0) { count++; first ??= stack.slice(); return; }
    if (++nodes > nodeLimit) { aborted = true; return; }
    let c = R[0];
    for (let j = R[c]; j !== 0; j = R[j]) if (S[j] < S[c]) c = j;    // fewest rows left
    if (S[c] === 0) return;
    cover(c);
    for (let r = D[c]; r !== c; r = D[r]) {
      stack.push(rowOf[r]);
      for (let j = R[r]; j !== r; j = R[j]) cover(C[j]);
      search();
      for (let j = L[r]; j !== r; j = L[j]) uncover(C[j]);
      stack.pop();
      if (count >= limit || aborted) break;
    }
    uncover(c);
  };
  search();
  return { count, first, nodes, aborted };
}

const dlx: Runner = (b, limit, nodeLimit) => {
  const { candClue, candCells } = enumerateCandidates(b.rows, b.cols, b.clues);
  const N = b.rows * b.cols;
  const rows = candCells.map((cells, k) => [...cells, N + candClue[k]]);
  const r = algorithmX(N + b.clues.length, rows, limit, nodeLimit);
  const solution = r.first ? r.first.map((k) => ({ clue: b.clues[candClue[k]].id, cells: candCells[k].slice() })) : null;
  return { count: r.count, solution, nodes: r.nodes, aborted: r.aborted };
};

/* ------------------------------------------------------------ logic */
/** Human-style deductions. Finds one solution; with limit >= 2 it also asks
 *  the exact solver whether a second one exists. */
const logic: Runner = (b, limit, nodeLimit) => {
  const res = logicalSolve(b.rows, b.cols, b.clues);
  if (!res.solved || !res.solution) return { count: 0, solution: null, nodes: res.steps.length, aborted: false };
  let count = 1;
  if (limit >= 2) count = Math.min(limit, mrvSolve(b.rows, b.cols, b.clues, { limit, nodeLimit }).count);
  return { count, solution: res.solution, nodes: res.steps.length, aborted: false };
};

const RUNNERS: Record<Strategy, Runner> = { naive, mrv, dlx, logic };

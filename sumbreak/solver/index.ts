/* ==========================================================================
   TWINE SOLVER LIBRARY
   --------------------------------------------------------------------------
   Solve any Twine board with one of four strategies. Each adds one idea to
   the one before, and all give the same yes/no answer (see README.md for the
   complexity of each and measured numbers).

     brute       depth-first search over every legal merge
     memo        + a table of positions already known to be dead
     pruned      + two exact prunes: tiles split by a gap never meet again,
                 and the smallest tiles must be pairable right now
     canonical   + only branch on the partner of the most constrained smallest
                 tile (their merges can always be played first): the game's solver

   Usage:
     import { solveBoard, parseBoard } from './sumbreak/solver/index.ts';
     const res = solveBoard(parseBoard(text), { strategy: 'canonical' });
   ========================================================================== */
import { Solver, applyMove, connected, legalMoves, smallestTilesPairable, tileCount } from '../src/engine.ts';
import type { Move } from '../src/engine.ts';
import type { Board } from './format.ts';

export { parseBoard, formatBoard, formatMoves } from './format.ts';
export type { Board } from './format.ts';

export type Strategy = 'brute' | 'memo' | 'pruned' | 'canonical';
export const STRATEGIES: readonly Strategy[] = ['brute', 'memo', 'pruned', 'canonical'];

export interface SolveResult {
  strategy: Strategy;
  solvable: boolean;
  /** A winning sequence of merges (src -> dst), or null. */
  moves: Move[] | null;
  /** Positions expanded by the search. */
  nodes: number;
  ms: number;
  /** True if the node budget ran out (then `solvable` is unknown, reported false). */
  aborted: boolean;
}

export function solveBoard(board: Board, opts: { strategy?: Strategy; nodeLimit?: number } = {}): SolveResult {
  const strategy = opts.strategy ?? 'canonical';
  const nodeLimit = opts.nodeLimit ?? 3_000_000;
  const t0 = performance.now();
  const r = strategy === 'canonical' ? canonical(board, nodeLimit) : dfs(board, nodeLimit, strategy !== 'brute', strategy === 'pruned');
  return { strategy, ...r, ms: performance.now() - t0 };
}

type Out = Omit<SolveResult, 'strategy' | 'ms'>;

/** brute / memo / pruned: the same DFS with features switched on. */
function dfs({ n, cells }: Board, nodeLimit: number, useMemo: boolean, usePrunes: boolean): Out {
  const dead = new Set<string>();
  const path: Move[] = [];
  let nodes = 0, aborted = false;
  const rec = (b: number[], tiles: number): boolean => {
    if (tiles === 1) return true;
    if (++nodes > nodeLimit) { aborted = true; return false; }
    const key = useMemo ? b.join(',') : '';
    if (useMemo && dead.has(key)) return false;
    if (usePrunes && tiles > 2 && (!connected(b, n) || !smallestTilesPairable(b, n))) { if (useMemo) dead.add(key); return false; }
    for (const m of legalMoves(b, n)) {
      path.push(m);
      if (rec(applyMove(b, m), tiles - 1)) return true;
      path.pop();
      if (aborted) return false;
    }
    if (useMemo) dead.add(key);
    return false;
  };
  const ok = rec(cells.slice(), tileCount(cells));
  return { solvable: ok, moves: ok ? path.slice() : null, nodes, aborted };
}

function canonical({ n, cells }: Board, nodeLimit: number): Out {
  const s = new Solver(n);
  const verdict = s.solvable(cells, nodeLimit);
  if (verdict === null) return { solvable: false, moves: null, nodes: s.nodes, aborted: true };
  const moves = verdict ? s.path(cells, nodeLimit) : null;
  return { solvable: verdict, moves, nodes: s.nodes, aborted: false };
}

/* ==========================================================================
   QUILTWORK LOGIC SOLVER: solves a board step by step, like a person would
   --------------------------------------------------------------------------
   The exact solver in engine.ts answers "how many solutions?". This one
   answers "what is the next thing I can be SURE of, and why?". It keeps, for
   every clue, the set of placements still possible and narrows them with
   human-style deductions, cheapest first:

     1. ONE FIT       A clue has exactly one placement left: place it.
     2. ONLY REACH    A square can only be covered by one clue, so every
                      placement of that clue that misses the square is out.
     3. LOOKAHEAD     A placement that would leave another clue no room
                      (starve) or strand a square no patch can reach is out.
     4. TRIAL         Try each option of the most constrained clue, follow
                      the logic, drop the ones that end in a contradiction.
     5. GUESS         Last resort: commit to an option, backtrack on failure.

   Each placement is reported as a Step so the UI can animate the solve and
   explain hints. The hardest rule a board needed gives its rating.
   ========================================================================== */
import { enumerateCandidates } from './engine.ts';
import type { Clue, Patch, ShapeCache } from './engine.ts';

export type Rule = 'single' | 'squeeze' | 'given' | 'reach' | 'starve' | 'strand' | 'trial' | 'guess';
export interface Why { rule: Rule; cell?: number; other?: number; depth?: number }
export interface Step extends Patch, Why {}
export type Rating = 'Gentle' | 'Tricky' | 'Clever' | 'Fiendish' | 'Needs a guess';
export interface LogicResult {
  solved: boolean;
  steps: Step[];
  solution?: Patch[];
  counts?: Partial<Record<Rule, number>>;
  ratingLevel?: number;
  rating?: Rating;
  contradiction?: boolean;
  reason?: string;
}
export interface PuzzleLike { rows: number; cols: number; clues: readonly Clue[] }

const RULE_RANK: Record<Rule, number> = { single: 0, squeeze: 0, given: 0, reach: 1, starve: 2, strand: 2, trial: 3, guess: 4 };
export const RATING: readonly Rating[] = ['Gentle', 'Tricky', 'Clever', 'Fiendish', 'Needs a guess'];

interface State {
  alive: Uint8Array;        // placement still possible?
  aliveCount: Int32Array;   // per clue
  owner: Int32Array;        // cell -> clue index, -1 = empty
  placed: Int32Array;       // clue -> placement, -1 = not yet
  nPlaced: number;
  why: (Why | null)[];      // last rule that narrowed each clue
  steps: Step[];
  dead: boolean;            // contradiction reached
}

export function logicalSolve(rows: number, cols: number, clues: readonly Clue[],
  opts: { given?: readonly Patch[]; cache?: ShapeCache } = {}): LogicResult {
  const { candClue, candCells, masks, W, cellCands } = enumerateCandidates(rows, cols, clues, opts);
  const N = rows * cols, M = candClue.length, K = clues.length;
  const clueCands: number[][] = Array.from({ length: K }, () => []);
  for (let k = 0; k < M; k++) clueCands[candClue[k]].push(k);

  const disjoint = (a: number, b: number) => {
    const oa = a * W, ob = b * W;
    for (let w = 0; w < W; w++) if (masks[oa + w] & masks[ob + w]) return false;
    return true;
  };

  /* ---- mutable state (cloneable for trials) ---- */
  const fresh = (): State => ({
    alive: new Uint8Array(M).fill(1),
    aliveCount: Int32Array.from(clueCands.map((l) => l.length)),
    owner: new Int32Array(N).fill(-1),
    placed: new Int32Array(K).fill(-1),
    nPlaced: 0,
    why: new Array<Why | null>(K).fill(null),
    steps: [],
    dead: false,
  });
  const clone = (s: State): State => ({
    alive: s.alive.slice(), aliveCount: s.aliveCount.slice(), owner: s.owner.slice(), placed: s.placed.slice(),
    nPlaced: s.nPlaced, why: s.why.slice(), steps: s.steps.slice(), dead: s.dead,
  });
  const kill = (s: State, k: number, why?: Why) => {
    if (!s.alive[k]) return;
    s.alive[k] = 0;
    const ci = candClue[k];
    if (--s.aliveCount[ci] === 0 && s.placed[ci] < 0) s.dead = true;
    if (why && s.placed[ci] < 0) s.why[ci] = why;
  };
  const place = (s: State, k: number, step: Why | null) => {
    const ci = candClue[k];
    s.placed[ci] = k;
    s.nPlaced++;
    for (const i of candCells[k]) s.owner[i] = ci;
    for (const q of clueCands[ci]) if (q !== k) kill(s, q);
    // Anything of another clue overlapping this patch is gone ("squeezed").
    for (const i of candCells[k]) for (const q of cellCands[i]) if (candClue[q] !== ci) kill(s, q, { rule: 'squeeze' });
    if (step) s.steps.push({ clue: clues[ci].id, cells: candCells[k].slice(), ...step });
  };

  /** Which single clue can still reach this cell? -1 none, -2 several. */
  const reachers = (s: State, cell: number): number => {
    let only = -1;
    for (const q of cellCands[cell]) {
      if (!s.alive[q]) continue;
      const ci = candClue[q];
      if (only === -1) only = ci;
      else if (ci !== only) return -2;
    }
    return only;
  };

  /** Would placing k break the board? Returns the reason, or null. */
  const breaks = (s: State, k: number): Why | null => {
    const ci = candClue[k];
    // starve: some other clue has no placement disjoint from k
    for (let j = 0; j < K; j++) {
      if (j === ci || s.placed[j] >= 0) continue;
      let ok = false;
      for (const q of clueCands[j]) if (s.alive[q] && disjoint(q, k)) { ok = true; break; }
      if (!ok) return { rule: 'starve', other: clues[j].id };
    }
    // strand: a square whose every remaining coverer overlaps k
    const inK = new Set(candCells[k]);
    const checked = new Set<number>();
    for (const i of candCells[k]) {
      for (const q of cellCands[i]) {
        if (!s.alive[q] || candClue[q] === ci) continue;
        for (const d of candCells[q]) {
          if (inK.has(d) || checked.has(d) || s.owner[d] >= 0) continue;
          checked.add(d);
          let ok = false;
          for (const r of cellCands[d]) if (s.alive[r] && candClue[r] !== ci && disjoint(r, k)) { ok = true; break; }
          if (!ok) return { rule: 'strand', cell: d };
        }
      }
    }
    return null;
  };

  /** One round of deduction; true if anything changed. */
  const deduce = (s: State): boolean => {
    // 1. one fit
    for (let ci = 0; ci < K; ci++) {
      if (s.placed[ci] >= 0 || s.aliveCount[ci] !== 1) continue;
      const k = clueCands[ci].find((q) => s.alive[q])!;
      place(s, k, s.why[ci] ?? { rule: 'single' });
      return true;
    }
    // 2. only reach
    for (let cell = 0; cell < N; cell++) {
      if (s.owner[cell] >= 0) continue;
      const who = reachers(s, cell);
      if (who === -1) { s.dead = true; return false; }
      if (who < 0) continue;
      let changed = false;
      for (const q of clueCands[who]) {
        if (s.alive[q] && !candCells[q].includes(cell)) { kill(s, q, { rule: 'reach', cell }); changed = true; }
      }
      if (changed) return true;
    }
    // 3. lookahead, most constrained clues first
    const order: number[] = [];
    for (let ci = 0; ci < K; ci++) if (s.placed[ci] < 0) order.push(ci);
    order.sort((a, b) => s.aliveCount[a] - s.aliveCount[b]);
    for (const ci of order) {
      let changed = false;
      for (const k of clueCands[ci]) {
        if (!s.alive[k]) continue;
        const b = breaks(s, k);
        if (b) { kill(s, k, b); changed = true; if (s.dead) return false; }
      }
      if (changed) return true;
    }
    return false;
  };

  const propagate = (s: State): State => {
    while (!s.dead && s.nPlaced < K && deduce(s)) { /* keep going */ }
    // All clues placed is only a solution if every square is covered.
    if (!s.dead && s.nPlaced === K) for (let i = 0; i < N; i++) if (s.owner[i] < 0) { s.dead = true; break; }
    return s;
  };

  /* ---- full solve with trial + guessing as the last resort ---- */
  let budget = 4000;
  const run = (s: State, depth: number): State | null => {
    propagate(s);
    if (s.dead) return null;
    if (s.nPlaced === K) return s;
    if (--budget < 0) return null;
    let target = -1;
    for (let ci = 0; ci < K; ci++) {
      if (s.placed[ci] >= 0) continue;
      if (target < 0 || s.aliveCount[ci] < s.aliveCount[target]) target = ci;
    }
    const options = clueCands[target].filter((k) => s.alive[k]);
    // 4. trial: refute options by contradiction
    if (options.length <= 12) {
      let refuted = false;
      for (const k of options) {
        const t = clone(s);
        place(t, k, null);
        propagate(t);
        if (t.dead) { kill(s, k, { rule: 'trial' }); refuted = true; }
      }
      if (s.dead) return null;
      if (refuted) return run(s, depth);
    }
    // 5. guess: commit, backtrack on failure
    for (const k of options) {
      const t = clone(s);
      place(t, k, { rule: 'guess', depth });
      const res = run(t, depth + 1);
      if (res) return res;
    }
    return null;
  };

  const s0 = fresh();
  for (const g of opts.given ?? []) {
    const ci = clues.findIndex((c) => c.id === g.clue);
    const key = g.cells.slice().sort((a, b) => a - b).join(',');
    const k = ci < 0 ? undefined : clueCands[ci].find((q) => s0.alive[q] && candCells[q].join(',') === key);
    if (k === undefined) return { solved: false, steps: [], contradiction: true, reason: 'given patch is not a legal placement' };
    place(s0, k, null);
    if (s0.dead) return { solved: false, steps: [], contradiction: true, reason: 'given patches conflict' };
  }
  const end = run(s0, 0);
  if (!end) return { solved: false, steps: s0.steps, contradiction: true };

  const counts: Partial<Record<Rule, number>> = {};
  let level = 0;
  for (const st of end.steps) {
    counts[st.rule] = (counts[st.rule] ?? 0) + 1;
    level = Math.max(level, RULE_RANK[st.rule]);
  }
  return {
    solved: true,
    steps: end.steps,
    solution: clues.map((cl, ci) => ({ clue: cl.id, cells: candCells[end.placed[ci]].slice() })),
    counts,
    ratingLevel: level,
    rating: RATING[level],
  };
}

/** Just the next deduction from a position (for explained hints). */
export function nextStep(rows: number, cols: number, clues: readonly Clue[], given: readonly Patch[],
  opts: { cache?: ShapeCache } = {}): Step | null {
  const res = logicalSolve(rows, cols, clues, { ...opts, given });
  return res.solved ? res.steps[0] ?? null : null;
}

/* ------------------------------------------------- human explanations -- */
const SHAPE_WORD = { square: 'square', tall: 'tall', wide: 'wide', free: 'any-shape' } as const;

export function describeClue(cl: Clue): string {
  const a = cl.showArea ? String(cl.area) : '';
  const b = cl.showBadge ? SHAPE_WORD[cl.badge] : '';
  if (a && b) return `the ${a} ${b} clue`;
  if (a) return `the ${a} clue`;
  if (b) return `the ${b} clue`;
  return 'the ? clue';
}
const cellName = (i: number, cols: number) => `row ${((i / cols) | 0) + 1}, column ${(i % cols) + 1}`;

export function explain(step: Pick<Step, 'clue' | 'rule' | 'cell' | 'other'>, puzzle: PuzzleLike): string {
  const byId = (id: number) => puzzle.clues.find((c) => c.id === id)!;
  const me = describeClue(byId(step.clue));
  const Me = me[0].toUpperCase() + me.slice(1);
  switch (step.rule) {
    case 'single': return `${Me} fits only one way.`;
    case 'squeeze': return `With the patches around it in place, ${me} has only one spot left.`;
    case 'reach': return `The square at ${cellName(step.cell!, puzzle.cols)} can only be reached by ${me}, which leaves it a single shape.`;
    case 'starve': return `Any other shape for ${me} would leave ${describeClue(byId(step.other!))} with no room.`;
    case 'strand': return `Any other shape for ${me} would strand the square at ${cellName(step.cell!, puzzle.cols)} where no patch can reach it.`;
    case 'trial': return `Trying the other shapes for ${me} each ends in a contradiction, so this is the one.`;
    case 'guess': return `No pure deduction is left here, so the solver tries ${me} this way and checks it works out.`;
    default: return `${Me} goes here.`;
  }
}

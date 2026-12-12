/* ==========================================================================
   QUILTWORK LOGIC SOLVER: solves a board step by step, like a person would
   --------------------------------------------------------------------------
   The exact solver in engine.js answers "how many solutions?". This one
   answers "what is the next thing I can be SURE of, and why?". It keeps, for
   every clue, the set of placements still possible and narrows them with
   human-style deductions, cheapest first:

     1. ONE FIT       A clue has exactly one placement left: place it.
     2. ONLY REACH    A square can only be covered by one clue, so every
                      placement of that clue that misses the square is out.
     3. LOOKAHEAD     A placement that would leave another clue no room, or
                      leave some square that no patch can reach, is out.
     4. TRIAL         Nothing else works: try each option of the most
                      constrained clue, follow the logic, and drop the ones
                      that lead to a contradiction. If that still decides
                      nothing, commit to an option and backtrack on failure.

   Each placement is reported as a step { clue, cells, rule, ... } so the UI
   can animate the solve and explain hints. The rules a solve needed give a
   difficulty rating.

   Works in the browser (window.QuiltLogic) and in Node (module.exports).
   ========================================================================== */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.QuiltEngine;

  const RULE_RANK = { single: 0, squeeze: 0, given: 0, reach: 1, starve: 2, strand: 2, trial: 3, guess: 4 };
  const RATING = ['Gentle', 'Tricky', 'Clever', 'Fiendish', 'Needs a guess'];

  /**
   * logicalSolve(rows, cols, clues, opts)
   *   opts.given   [{clue, cells}] patches already on the board (kept as-is)
   *   opts.cache   enumeration cache (shared with engine.solve)
   * Returns { solved, steps, solution, rating, ratingLevel, counts, contradiction }
   */
  function logicalSolve(rows, cols, clues, opts) {
    opts = opts || {};
    const C = E.enumerateCandidates(rows, cols, clues, opts);
    const { candClue, candCells, masks, W, cellCands } = C;
    const N = rows * cols, M = candClue.length, K = clues.length;
    const clueCands = Array.from({ length: K }, () => []);
    for (let k = 0; k < M; k++) clueCands[candClue[k]].push(k);

    const disjoint = (a, b) => {
      const oa = a * W, ob = b * W;
      for (let w = 0; w < W; w++) if (masks[oa + w] & masks[ob + w]) return false;
      return true;
    };

    /* ---- mutable state (cloneable for trials) ---- */
    function fresh() {
      return {
        alive: new Uint8Array(M).fill(1),
        aliveCount: Int32Array.from(clueCands.map((l) => l.length)),
        owner: new Int32Array(N).fill(-1),
        placed: new Int32Array(K).fill(-1),
        nPlaced: 0,
        why: new Array(K).fill(null),       // last rule that narrowed each clue
        steps: [],
        dead: false,
      };
    }
    function clone(s) {
      return {
        alive: s.alive.slice(), aliveCount: s.aliveCount.slice(), owner: s.owner.slice(),
        placed: s.placed.slice(), nPlaced: s.nPlaced, why: s.why.slice(), steps: s.steps.slice(), dead: s.dead,
      };
    }
    function kill(s, k, why) {
      if (!s.alive[k]) return;
      s.alive[k] = 0;
      const ci = candClue[k];
      if (--s.aliveCount[ci] === 0 && s.placed[ci] < 0) s.dead = true;
      if (why && s.placed[ci] < 0) s.why[ci] = why;
    }
    function place(s, k, step) {
      const ci = candClue[k];
      s.placed[ci] = k;
      s.nPlaced++;
      for (const i of candCells[k]) s.owner[i] = ci;
      for (const q of clueCands[ci]) if (q !== k) kill(s, q);
      // Anything of another clue overlapping this patch is gone ("squeezed").
      for (const i of candCells[k]) for (const q of cellCands[i]) if (candClue[q] !== ci) kill(s, q, { rule: 'squeeze' });
      if (step) s.steps.push(Object.assign({ clue: clues[ci].id, cells: candCells[k].slice() }, step));
    }
    const aliveOf = (s, ci) => clueCands[ci].filter((k) => s.alive[k]);

    /* ---- rule 2 helper: who can still reach a cell ---- */
    function reachers(s, cell) {
      let only = -1, n = 0;
      for (const q of cellCands[cell]) {
        if (!s.alive[q]) continue;
        const ci = candClue[q];
        if (ci !== only) { if (only === -1) { only = ci; n = 1; } else if (ci !== only) { n = 2; break; } }
      }
      return n === 0 ? -1 : n === 1 ? only : -2;
    }

    /* ---- rule 3 helper: does placing k break the board? ---- */
    function breaks(s, k) {
      const ci = candClue[k];
      // (a) starve: some other clue has no placement disjoint from k
      for (let j = 0; j < K; j++) {
        if (j === ci || s.placed[j] >= 0) continue;
        let ok = false;
        for (const q of clueCands[j]) if (s.alive[q] && disjoint(q, k)) { ok = true; break; }
        if (!ok) return { rule: 'starve', other: clues[j].id };
      }
      // (b) strand: a square whose every remaining coverer overlaps k
      const inK = new Set(candCells[k]);
      const checked = new Set();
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
    }

    /* ---- one round of deduction; returns true if anything changed ---- */
    function deduce(s) {
      // 1. one fit
      for (let ci = 0; ci < K; ci++) {
        if (s.placed[ci] >= 0 || s.aliveCount[ci] !== 1) continue;
        const k = clueCands[ci].find((q) => s.alive[q]);
        const why = s.why[ci] || { rule: 'single' };
        place(s, k, why);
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
      // 3. lookahead (most constrained clues first)
      const order = [];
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
    }

    function propagate(s) {
      while (!s.dead && s.nPlaced < K && deduce(s)) { /* keep going */ }
      // All clues placed is only a solution if every square is covered.
      if (!s.dead && s.nPlaced === K) for (let i = 0; i < N; i++) if (s.owner[i] < 0) { s.dead = true; break; }
      return s;
    }

    /* ---- full solve with trial + guessing as the last resort ---- */
    let budget = 4000;                       // trial/guess node budget
    function run(s, depth) {
      propagate(s);
      if (s.dead) return null;
      if (s.nPlaced === K) return s;
      if (--budget < 0) return null;
      // 4a. trial: refute options of the most constrained clue by contradiction
      let target = -1;
      for (let ci = 0; ci < K; ci++) {
        if (s.placed[ci] >= 0) continue;
        if (target < 0 || s.aliveCount[ci] < s.aliveCount[target]) target = ci;
      }
      const opts2 = aliveOf(s, target);
      if (opts2.length <= 12) {
        let refuted = false;
        for (const k of opts2) {
          const t = clone(s);
          place(t, k, null);
          propagate(t);
          if (t.dead) { kill(s, k, { rule: 'trial' }); refuted = true; }
        }
        if (s.dead) return null;
        if (refuted) return run(s, depth);
      }
      // 4b. guess: commit to an option, backtrack if it fails
      for (const k of opts2) {
        const t = clone(s);
        place(t, k, { rule: 'guess', depth });
        const res = run(t, depth + 1);
        if (res) return res;
      }
      return null;
    }

    const s0 = fresh();
    for (const g of opts.given || []) {
      const ci = clues.findIndex((c) => c.id === g.clue);
      const key = g.cells.slice().sort((a, b) => a - b).join(',');
      const k = clueCands[ci] && clueCands[ci].find((q) => s0.alive[q] && candCells[q].join(',') === key);
      if (k == null) return { solved: false, steps: [], contradiction: true, reason: 'given patch is not a legal placement' };
      place(s0, k, null);
      if (s0.dead) return { solved: false, steps: [], contradiction: true, reason: 'given patches conflict' };
    }
    const end = run(s0, 0);
    if (!end) return { solved: false, steps: s0.steps, contradiction: true };

    const counts = {};
    let level = 0;
    for (const st of end.steps) {
      counts[st.rule] = (counts[st.rule] || 0) + 1;
      level = Math.max(level, RULE_RANK[st.rule] || 0);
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
  function nextStep(rows, cols, clues, given, opts) {
    const res = logicalSolve(rows, cols, clues, Object.assign({}, opts, { given }));
    return res.solved ? res.steps[0] || null : null;
  }

  /* ----------------------------------------------- human explanations -- */
  const SHAPE_WORD = { square: 'square', tall: 'tall', wide: 'wide', free: 'any-shape' };
  function describeClue(cl) {
    const a = cl.showArea ? String(cl.area) : '';
    const b = cl.showBadge ? SHAPE_WORD[cl.badge] : '';
    if (a && b) return `the ${a} ${b} clue`;
    if (a) return `the ${a} clue`;
    if (b) return `the ${b} clue`;
    return 'the ? clue';
  }
  function cellName(i, cols) { return `row ${((i / cols) | 0) + 1}, column ${(i % cols) + 1}`; }

  function explain(step, puzzle) {
    const byId = (id) => puzzle.clues.find((c) => c.id === id);
    const me = describeClue(byId(step.clue));
    const Me = me[0].toUpperCase() + me.slice(1);
    switch (step.rule) {
      case 'single': return `${Me} fits only one way.`;
      case 'squeeze': return `With the patches around it in place, ${me} has only one spot left.`;
      case 'reach': return `The square at ${cellName(step.cell, puzzle.cols)} can only be reached by ${me}, which leaves it a single shape.`;
      case 'starve': return `Any other shape for ${me} would leave ${describeClue(byId(step.other))} with no room.`;
      case 'strand': return `Any other shape for ${me} would strand the square at ${cellName(step.cell, puzzle.cols)} where no patch can reach it.`;
      case 'trial': return `Trying the other shapes for ${me} each ends in a contradiction, so this is the one.`;
      case 'guess': return `No pure deduction is left here, so the solver tries ${me} this way and checks it works out.`;
      default: return `${Me} goes here.`;
    }
  }

  const api = { logicalSolve, nextStep, explain, describeClue, RATING };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QuiltLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);

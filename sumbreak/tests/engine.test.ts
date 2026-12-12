/* Twine engine tests: rules, solver, generator properties.
 * Run: npm run test:unit */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/engine.ts';
import type { Difficulty, Flavour, Move, WildMode } from '../src/engine.ts';
import { SEEDS } from '../../scripts/seeds.ts';

/** Plain exhaustive solver (no pruning, no canonical order) used as ground truth. */
function bruteSolvable(cells: number[], n: number, memo = new Map<string, boolean>()): boolean {
  if (T.tileCount(cells) === 1) return true;
  const k = cells.join(',');
  const hit = memo.get(k);
  if (hit !== undefined) return hit;
  let ok = false;
  for (const m of T.legalMoves(cells, n)) if (bruteSolvable(T.applyMove(cells, m), n, memo)) { ok = true; break; }
  memo.set(k, ok);
  return ok;
}
function replay(cells: number[], n: number, moves: readonly Move[]): number[] {
  let b = cells.slice();
  for (const [s, d] of moves) {
    assert.equal(T.moveError(b, n, s, d), null, `illegal move ${s}->${d} on ${b}`);
    b = T.applyMove(b, [s, d]);
  }
  return b;
}

describe('rules', () => {
  test('equal numbers merge into their sum on the destination; the source empties', () => {
    const b = T.applyMove([4, 4, 8, 0, 0, 0, 0, 0, 0], [0, 1]);
    assert.deepEqual(b.slice(0, 3), [0, 8, 8]);
  });

  test('wildcards: +k adds, xk multiplies, either direction, and the result is a plain number', () => {
    assert.equal(T.mergeValue(5, T.plus(3)), 8);
    assert.equal(T.mergeValue(T.plus(3), 5), 8);
    assert.equal(T.mergeValue(6, T.times(2)), 12);
    assert.equal(T.mergeValue(T.times(4), 3), 12);
    assert.equal(T.mergeValue(T.plus(1), T.times(2)), 0, 'wildcard + wildcard is illegal');
    assert.equal(T.mergeValue(4, 8), 0);
    assert.equal(T.mergeValue(4, 0), 0);
    const b = T.applyMove([5, T.plus(3), 0, 0], [1, 0]);
    assert.deepEqual(b, [8, 0, 0, 0]);
  });

  test('labels', () => {
    assert.equal(T.tileLabel(16), '16');
    assert.equal(T.tileLabel(T.plus(3)), '+3');
    assert.equal(T.tileLabel(T.times(2)), '×2');
    assert.equal(T.tileLabel(0), '');
  });

  test('moveError explains every illegal move', () => {
    const b = [2, 4, T.plus(1), 2, 2, T.times(2), 0, 8, 8];
    assert.equal(T.moveError(b, 3, 0, 1), 'Numbers must be identical.');
    assert.equal(T.moveError(b, 3, 0, 4), 'Only up, down, left or right.');
    assert.equal(T.moveError(b, 3, 2, 5), 'Two wildcards can’t merge.');
    assert.equal(T.moveError(b, 3, 6, 7), 'That square is empty.');
    assert.equal(T.moveError(b, 3, 3, 6), 'Tiles only merge into other tiles.');
    assert.equal(T.moveError(b, 3, 0, 8), 'Tiles must be next to each other.');
    assert.equal(T.moveError(b, 3, 7, 8), null);
    assert.equal(T.moveError(b, 3, 1, 2), null, 'number onto wildcard');
  });

  test('adjacency never wraps around a row', () => {
    assert.ok(!T.adjacent(2, 3, 3));
    assert.ok(T.adjacent(2, 5, 3));
    assert.ok(T.adjacent(4, 3, 3));
  });

  test('won / dead / stranded', () => {
    assert.ok(T.isWon([0, 0, 64, 0]));
    assert.ok(T.isDead([4, 8, 0, 0], 2));
    assert.deepEqual(T.strandedTiles([4, 8, 0, 0], 2), [0, 1]);
    assert.ok(!T.isDead([4, 4, 0, 0], 2));
  });
});

describe('solver', () => {
  test('a hand-made 3x3 solves, and its line replays to one tile equal to the sum', () => {
    const b = [
      2, 2, 4,
      8, 4, 4,
      8, 16, 16,
    ];
    const line = T.solve(b, 3);
    assert.ok(line, 'solvable');
    assert.equal(line.length, 8);
    const end = replay(b, 3, line);
    assert.equal(T.tileCount(end), 1);
    assert.equal(end.find((v) => v > 0), b.reduce((s, v) => s + v, 0));
  });

  test('two stranded unequal tiles with no moves are reported dead', () => {
    const b = [4, 8, 0, 0, 0, 0, 0, 0, 0];
    assert.ok(T.isDead(b, 3));
    assert.equal(T.solve(b, 3), null);
  });

  test('the direction trap: row 4 4 8 merged the wrong way is unsolvable', () => {
    const row = [4, 4, 8, 0, 0, 0, 0, 0, 0];
    assert.ok(T.isSolvable(row, 3));
    const right = T.applyMove(row, [0, 1]);       // left 4 into the middle 4 -> 0 8 8
    const wrong = T.applyMove(row, [1, 0]);       // middle 4 into the left 4 -> 8 0 8 (gap)
    assert.ok(T.isSolvable(right, 3));
    assert.ok(!T.isSolvable(wrong, 3));
    assert.ok(!T.connected(wrong, 3), 'the gap splits the tiles');
  });

  test('smallest tiles must be pairable (exact matching check)', () => {
    assert.ok(T.smallestTilesPairable([2, 2, 4, 4], 2));
    assert.ok(!T.smallestTilesPairable([2, 4, 4, 2], 2), 'the two 2s are diagonal');
    assert.ok(!T.smallestTilesPairable([2, 4, T.plus(1), 2], 2), 'both 2s need the same single wildcard');
    assert.ok(T.smallestTilesPairable([2, T.plus(1), T.plus(3), 2], 2), 'each 2 gets its own wildcard');
  });

  test('the fast solver agrees with brute force on 600 random small boards', () => {
    const rng = T.makeRng('crosscheck');
    let solvable = 0;
    for (let k = 0; k < 600; k++) {
      const n = k % 2 ? 3 : 2 + (k % 3 === 0 ? 1 : 0);
      const vals = [1, 1, 2, 2, 4, 4, 8, T.plus(1), T.times(2)];
      const b = Array.from({ length: n * n }, () => (rng() < 0.15 ? 0 : rng.pick(vals)));
      const truth = bruteSolvable(b, n);
      assert.equal(new T.Solver(n).solvable(b), truth, `board ${b}`);
      if (truth) solvable++;
    }
    assert.ok(solvable > 20, 'the sample includes solvable boards');
  });

  test('...and on positions reached by random play from generated 4x4 boards', () => {
    const rng = T.makeRng('midgame');
    for (let k = 0; k < 40; k++) {
      const p = T.generate({ size: 4, difficulty: 'medium', wildcards: k % 2 ? 'few' : 'off', code: `4M-X${k}` });
      let b = p.cells.slice();
      for (let d = 0; d < 6; d++) { const ms = T.legalMoves(b, 4); if (!ms.length) break; b = T.applyMove(b, rng.pick(ms)); }
      assert.equal(new T.Solver(4).solvable(b), bruteSolvable(b, 4), `board ${b}`);
    }
  });

  test('Solver.path returns legal moves that finish the board', () => {
    const p = T.generate({ size: 5, difficulty: 'hard', code: '5H-PATH01' });
    const line = new T.Solver(5).path(p.cells);
    assert.ok(line);
    assert.equal(T.tileCount(replay(p.cells, 5, line)), 1);
  });
});

describe('solver explanations', () => {
  test('every step of a solution is explained in plain words', () => {
    const p = T.generate({ size: 4, difficulty: 'hard', code: '4H-EXPLAIN' });
    const solver = new T.Solver(4);
    let b = p.cells.slice();
    for (const m of solver.path(b)!) {
      const text = T.explainMove(b, 4, m, solver);
      assert.match(text, /^Merge the (\d+|[+×]\d+ wildcard) at row \d, column \d (up|down|left|right) into the /);
      assert.ok(text.length > 40);
      b = T.applyMove(b, m);
    }
    assert.equal(T.tileCount(b), 1);
  });

  test('a forced pair and a direction trap are named as such', () => {
    // 4 4 8 in a row: the left 4 has one partner, and merging the other way strands the 8s.
    const row = [4, 4, 8, 0, 0, 0, 0, 0, 0];
    const text = T.explainMove(row, 3, [0, 1]);
    assert.match(text, /only one tile it can ever merge with/);
    assert.match(text, /other way round would leave the board unfinishable/);
    assert.equal(T.explainMove([0, 8, 8, 0, 0, 0, 0, 0, 0], 3, [1, 2]), 'Merge the 8 at row 1, column 2 right into the 8. Last merge.');
  });
});

describe('seed codes', () => {
  test('round-trip with settings', () => {
    assert.deepEqual(T.parseCode('5hwwx-ab12'), { size: 5, difficulty: 'hard', wildcards: 'many', flavour: 'mixed', code: '5HWWX-AB12' });
    assert.deepEqual(T.parseCode('4M-K3F9QZ'), { size: 4, difficulty: 'medium', wildcards: 'off', flavour: 'pow2', code: '4M-K3F9QZ' });
    assert.equal(T.makeCode({ size: 3, difficulty: 'easy', wildcards: 'few', flavour: 'pow2' }, 'T'), '3EW-T');
    assert.equal(T.parseCode('lucky', { size: 6, difficulty: 'easy', wildcards: 'off', flavour: 'pow2' })?.code, '6E-LUCKY');
    assert.equal(T.parseCode('', null), null);
  });
});

describe('generator properties', () => {
  test(`${SEEDS} seeds across every size, difficulty, wildcard mode and number flavour`, () => {
    const combos: [number, Difficulty, WildMode, Flavour][] = [];
    for (const s of T.SIZES) for (const d of ['easy', 'medium', 'hard'] as const)
      for (const w of ['off', 'few', 'many'] as const) for (const f of ['pow2', 'mixed'] as const) combos.push([s, d, w, f]);
    let outOfBand = 0, maxMs = 0;
    const t0 = performance.now();
    for (let i = 0; i < SEEDS; i++) {
      const [size, difficulty, wildcards, flavour] = combos[i % combos.length];
      const code = T.makeCode({ size, difficulty, wildcards, flavour }, `G${i}`);
      const t = performance.now();
      const p = T.generate({ size, difficulty, wildcards, flavour, code });
      maxMs = Math.max(maxMs, performance.now() - t);
      const n = size;
      // (a) fully occupied
      assert.equal(T.tileCount(p.cells), n * n, `${code} full board`);
      // (b) the solver finds a solution
      const line = new T.Solver(n).path(p.cells);
      assert.ok(line, `${code} solvable`);
      // (c) the stored reverse-split solution replays through the real move rules to one tile
      assert.equal(p.solution.length, n * n - 1, `${code} n²-1 merges`);
      const end = replay(p.cells, n, p.solution);
      assert.equal(T.tileCount(end), 1, `${code} stored solution wins`);
      // (d) the final tile equals the generator's starting value
      assert.equal(end.find((v) => v !== 0), p.target, `${code} final value`);
      if (wildcards === 'off') assert.equal(p.cells.reduce((s, v) => s + v, 0), p.target, `${code} sum = target`);
      // (e) graded inside the difficulty band
      assert.ok(p.grade.solutions >= 1, `${code} at least one solution counted`);
      assert.equal(p.grade.exact, true, `${code} grading is exact`);
      if (!T.inBand(p)) outOfBand++;
      // (f) the same seed regenerates the identical board
      if (i % 10 === 0) {
        const again = T.generate({ size, difficulty, wildcards, flavour, code });
        assert.deepEqual(again.cells, p.cells, `${code} deterministic`);
        assert.deepEqual(again.solution, p.solution);
      }
      // (g) wildcard count within the mode's limit
      const wilds = p.cells.filter((v) => v < 0).length;
      assert.ok(wilds <= T.wildLimit(wildcards, size), `${code} ${wilds} wildcards`);
      if (wildcards === 'off') assert.equal(wilds, 0);
      if (flavour === 'pow2' && wildcards === 'off') assert.ok(p.cells.every((v) => (v & (v - 1)) === 0), `${code} powers of two`);
    }
    console.log(`    ${SEEDS} boards in ${((performance.now() - t0) / 1000).toFixed(1)} s (slowest ${maxMs.toFixed(0)} ms), ${outOfBand} outside their band`);
    // At most 1% out of band (10 in 1000), plus one for small quick runs.
    assert.ok(outOfBand <= Math.ceil(SEEDS / 100) + (SEEDS < 1000 ? 1 : 0), `${outOfBand} boards fell outside their difficulty band`);
  });

  test('harder settings really are harder (median trap rate rises with difficulty)', () => {
    for (const size of [3, 4, 5]) {
      const med = (d: Difficulty) => {
        const r = Array.from({ length: 15 }, (_, i) => T.generate({ size, difficulty: d, code: `${size}${d[0].toUpperCase()}-M${i}` }).grade.trapRate).sort();
        return r[7];
      };
      const e = med('easy'), m = med('medium'), h = med('hard');
      assert.ok(e < m && m < h, `size ${size}: ${e.toFixed(2)} < ${m.toFixed(2)} < ${h.toFixed(2)}`);
    }
  });
});

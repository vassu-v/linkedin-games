/* Engine tests: exact-solver unit tests + generator property tests.
 * Run: npm run test:unit   (node --test; Node runs the TypeScript natively)
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.ts';
import type { Badge, Clue, Difficulty, Patch } from '../src/engine.ts';
import { SEEDS } from '../../scripts/seeds.ts';

const sorted = (a: readonly number[]) => [...a].sort((x, y) => x - y);
const sameSet = (a: readonly number[], b: readonly number[]) => sorted(a).join(',') === sorted(b).join(',');
const clue = (id: number, r: number, c: number, area: number, badge: Badge, showArea = true, showBadge = true): Clue =>
  ({ id, r, c, area, badge, showArea, showBadge });
const solutionOf = (res: E.SolveResult): Patch[] => {
  assert.ok(res.solution, 'solver returned a solution');
  return res.solution;
};

describe('exact solver', () => {
  //  A A B B      A: 4 square   B: 4 square
  //  A A B B      C: 3 wide     D: 2 tall
  //  C C C D      E: 3 wide
  //  E E E D
  const handMade = () => [
    clue(0, 0, 0, 4, 'square'), clue(1, 1, 3, 4, 'square'), clue(2, 2, 1, 3, 'wide'),
    clue(3, 3, 3, 2, 'tall'), clue(4, 3, 0, 3, 'wide'),
  ];

  test('hand-made 4x4 puzzle solves to its known unique solution', () => {
    const res = E.solve(4, 4, handMade(), { limit: 2 });
    assert.equal(res.count, 1);
    const expect: Record<number, number[]> = { 0: [0, 1, 4, 5], 1: [2, 3, 6, 7], 2: [8, 9, 10], 3: [11, 15], 4: [12, 13, 14] };
    for (const p of solutionOf(res)) assert.ok(sameSet(p.cells, expect[p.clue]), `clue ${p.clue}: ${p.cells}`);
  });

  test('hand-made 4x4 stays unique with some info hidden', () => {
    const clues = handMade();
    clues[0].showArea = false;
    clues[1].showBadge = false;
    clues[3].showArea = clues[3].showBadge = false;
    assert.equal(E.solve(4, 4, clues, { limit: 2 }).count, 1);
  });

  test('a deliberately ambiguous puzzle is reported as 2+ solutions', () => {
    // 2x2 board, two diagonal "2" clues with no badge: split vertically OR horizontally.
    const clues = [clue(0, 0, 0, 2, 'wide', true, false), clue(1, 1, 1, 2, 'wide', true, false)];
    assert.ok(E.solve(2, 2, clues, { limit: 2 }).count >= 2);
  });

  test('an unsolvable puzzle is reported as 0 solutions', () => {
    assert.equal(E.solve(2, 2, [clue(0, 0, 0, 3, 'square')], { limit: 2 }).count, 0);
  });

  test('a freeform clue accepts non-rectangular shapes', () => {
    // 2x3 board: freeform 4 at (0,0) and a wide 2 at (1,2) -> the 4 must be an L.
    const res = E.solve(2, 3, [clue(0, 0, 0, 4, 'free'), clue(1, 1, 2, 2, 'wide')], { limit: 2 });
    assert.equal(res.count, 1);
    const f = solutionOf(res).find((p) => p.clue === 0);
    assert.ok(f);
    assert.ok(sameSet(f.cells, [0, 1, 2, 3]));
    assert.ok(!E.isRectangle(f.cells, 3));
  });

  test('polyomino enumeration matches the known fixed-polyomino counts', () => {
    // Open 9x9 board, root in the centre: shapes of size k containing the root = k * fixed k-ominoes.
    const known: Record<number, number> = { 1: 1, 2: 2, 3: 6, 4: 19, 5: 63 };
    for (const k of [1, 2, 3, 4, 5]) {
      let n = 0;
      E.enumPolyominoes(40, k, new Uint8Array(81).fill(1), 9, 9, () => n++);
      assert.equal(n, k * known[k], `k=${k}`);
    }
  });
});

describe('seed codes and shape helpers', () => {
  test('seed codes round-trip and carry settings', () => {
    assert.deepEqual(E.parseCode('10hf-ab12cd'), { size: 10, difficulty: 'hard', freeform: true, code: '10HF-AB12CD' });
    assert.equal(E.parseCode('my lucky board', { size: 6, difficulty: 'easy', freeform: false })?.code, '6E-MYLUCKYBOARD');
    assert.equal(E.parseCode('', null), null);
    assert.equal(E.makeCode({ size: 8, difficulty: 'medium', freeform: true }, 'XYZ'), '8MF-XYZ');
  });

  test('randomToken uses the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) assert.match(E.randomToken(), /^[A-HJ-NP-Z2-9]{6}$/);
  });

  test('the seeded RNG is deterministic and in [0, 1)', () => {
    const a = E.makeRng('x'), b = E.makeRng('x'), c = E.makeRng('y');
    const seqA = Array.from({ length: 50 }, () => a());
    assert.deepEqual(seqA, Array.from({ length: 50 }, () => b()));
    assert.notDeepEqual(seqA, Array.from({ length: 50 }, () => c()));
    assert.ok(seqA.every((v) => v >= 0 && v < 1));
  });

  test('shape helpers', () => {
    assert.equal(E.badgeFor(2, 2), 'square');
    assert.equal(E.badgeFor(1, 3), 'tall');
    assert.equal(E.badgeFor(3, 1), 'wide');
    assert.ok(E.isRectangle([0, 1, 5, 6], 5));
    assert.ok(!E.isRectangle([0, 1, 5], 5));
    assert.ok(E.isConnected([0, 1, 6], 5));
    assert.ok(!E.isConnected([4, 5], 5), 'row wrap is not adjacency');
    assert.ok(E.satisfiesVisible([0, 1], clue(0, 0, 0, 2, 'wide'), 5));
    assert.ok(!E.satisfiesVisible([0, 5], clue(0, 0, 0, 2, 'wide'), 5));
    assert.ok(E.satisfiesVisible([0, 5], clue(0, 0, 0, 2, 'wide', true, false), 5), 'hidden badge: any rectangle');
  });
});

describe('generator properties', () => {
  test(`${SEEDS} seeds across every size / difficulty / freeform setting`, () => {
    const combos: [number, Difficulty, boolean][] = [];
    for (const s of E.SIZES) for (const d of ['easy', 'medium', 'hard'] as const) for (const f of [false, true]) combos.push([s, d, f]);
    const stats = { hiddenOne: 0, hiddenBoth: 0, clues: 0, freePatches: 0 };
    for (let i = 0; i < SEEDS; i++) {
      const [size, difficulty, freeform] = combos[i % combos.length];
      const code = E.makeCode({ size, difficulty, freeform }, `T${i}`);
      const p = E.generate({ size, difficulty, freeform, code });
      const n = p.rows * p.cols;

      // (a) patch areas sum to the grid area and form an exact partition
      const cover = new Uint8Array(n);
      let sum = 0;
      for (const s of p.solution) { sum += s.cells.length; for (const c of s.cells) cover[c]++; }
      assert.equal(sum, n, `${code} area sum`);
      assert.ok(cover.every((v) => v === 1), `${code} exact cover`);

      // (b) exactly one clue per patch
      const clueCell = new Map(p.clues.map((c) => [c.r * p.cols + c.c, c.id]));
      assert.equal(p.clues.length, p.solution.length, code);
      for (const s of p.solution) {
        const inside = s.cells.filter((c) => clueCell.has(c));
        assert.equal(inside.length, 1, `${code} one clue per patch`);
        assert.equal(clueCell.get(inside[0]), s.clue, `${code} clue id`);
      }

      // (c) every clue's area/badge matches its solution patch
      for (const s of p.solution) {
        const cl = p.clues[s.clue];
        assert.equal(cl.area, s.cells.length, `${code} area`);
        if (cl.badge === 'free') {
          assert.ok(E.isConnected(s.cells, p.cols), `${code} free connected`);
          assert.ok(freeform, `${code} free only in freeform mode`);
          stats.freePatches++;
        } else {
          assert.ok(E.isRectangle(s.cells, p.cols), `${code} rect`);
          const b = E.bbox(s.cells, p.cols);
          assert.equal(cl.badge, E.badgeFor(b.w, b.h), `${code} badge`);
        }
        assert.ok(E.satisfiesVisible(s.cells, cl, p.cols), `${code} visible clue satisfied`);
        stats.clues++;
        if (!cl.showArea && !cl.showBadge) stats.hiddenBoth++;
        else if (!cl.showArea || !cl.showBadge) stats.hiddenOne++;
        if (difficulty === 'easy') assert.ok(cl.showArea && cl.showBadge, `${code} easy shows all`);
        if (difficulty === 'medium') assert.ok(cl.showArea || cl.showBadge, `${code} medium never hides both`);
      }
      if (freeform) assert.ok(p.clues.some((c) => c.badge === 'free'), `${code} freeform mode has a freeform patch`);
      else assert.ok(p.clues.every((c) => c.badge !== 'free'), `${code} no freeform when off`);

      // (d) the solver finds exactly 1 solution, and it is the stored one
      const res = E.solve(p.rows, p.cols, p.clues, { limit: 2, nodeLimit: 5e6 });
      assert.ok(!res.aborted, `${code} solver aborted`);
      assert.equal(res.count, 1, `${code} unique`);
      for (const s of solutionOf(res)) {
        const stored = p.solution.find((x) => x.clue === s.clue);
        assert.ok(stored && sameSet(stored.cells, s.cells), `${code} solver matches stored solution`);
      }

      // (e) the same seed regenerates the identical puzzle
      if (i % 4 === 0) {
        const again = E.generate({ size, difficulty, freeform, code });
        assert.deepEqual(again.clues, p.clues, `${code} deterministic clues`);
        assert.deepEqual(again.solution, p.solution, `${code} deterministic solution`);
      }
    }
    console.log(`    ${SEEDS} puzzles, ${stats.clues} clues: ${stats.hiddenOne} with one field hidden, ` +
      `${stats.hiddenBoth} fully hidden, ${stats.freePatches} freeform patches`);
  });

  test('different tokens give different boards', () => {
    const a = E.generate({ size: 7, difficulty: 'medium', code: '7M-AAAAAA' });
    const b = E.generate({ size: 7, difficulty: 'medium', code: '7M-BBBBBB' });
    assert.notDeepEqual(a.solution, b.solution);
  });

  test('non-square boards work (rows and cols are parameters)', () => {
    for (const [rows, cols] of [[5, 8], [9, 6], [4, 10]] as const) {
      const p = E.generate({ rows, cols, difficulty: 'hard', code: `R${rows}x${cols}` });
      assert.equal(p.rows, rows);
      assert.equal(p.cols, cols);
      assert.equal(E.solve(rows, cols, p.clues).count, 1);
    }
  });

  test('neighbouring patches never share a colour', () => {
    for (let i = 0; i < 50; i++) {
      const p = E.generate({ size: 8, difficulty: 'easy', code: `8E-C${i}` });
      const owner = new Int32Array(64);
      for (const s of p.solution) for (const c of s.cells) owner[c] = s.clue;
      for (let c = 0; c < 64; c++) {
        if (c % 8 < 7 && owner[c] !== owner[c + 1]) assert.notEqual(p.colors[owner[c]], p.colors[owner[c + 1]]);
        if (c < 56 && owner[c] !== owner[c + 8]) assert.notEqual(p.colors[owner[c]], p.colors[owner[c + 8]]);
      }
    }
  });
});

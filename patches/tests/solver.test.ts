/* Logic-solver tests (the step-by-step, human-style solver in src/logic.ts).
 * Run: npm run test:unit
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.ts';
import * as L from '../src/logic.ts';
import type { Badge, Clue, Difficulty, Patch } from '../src/engine.ts';
import type { LogicResult, Rating, Rule } from '../src/logic.ts';
import { SEEDS } from '../../scripts/seeds.ts';

const key = (sol: readonly Patch[]) =>
  sol.map((s) => `${s.clue}:${[...s.cells].sort((a, b) => a - b).join(',')}`).sort().join('|');
const clue = (id: number, r: number, c: number, area: number, badge: Badge, showArea = true, showBadge = true): Clue =>
  ({ id, r, c, area, badge, showArea, showBadge });
function solved(res: LogicResult): asserts res is LogicResult & { solution: Patch[]; counts: Partial<Record<Rule, number>>; rating: Rating } {
  assert.ok(res.solved && res.solution && res.counts && res.rating, 'logic solver solved the board');
}

describe('logic solver: hand-made boards', () => {
  test('solves the hand-made 4x4 with explained one-fit / reach steps', () => {
    const clues = [
      clue(0, 0, 0, 4, 'square'), clue(1, 1, 3, 4, 'square'), clue(2, 2, 1, 3, 'wide'),
      clue(3, 3, 3, 2, 'tall'), clue(4, 3, 0, 3, 'wide'),
    ];
    const res = L.logicalSolve(4, 4, clues);
    solved(res);
    assert.equal(res.steps.length, 5);
    assert.ok(res.steps.every((s) => ['single', 'squeeze', 'reach'].includes(s.rule)), res.steps.map((s) => s.rule).join());
    for (const s of res.steps) assert.ok(L.explain(s, { rows: 4, cols: 4, clues }).length > 10);
    assert.ok(res.rating === 'Gentle' || res.rating === 'Tricky');
  });

  test('reports a contradiction on an impossible board', () => {
    const res = L.logicalSolve(2, 2, [clue(0, 0, 0, 3, 'square')]);
    assert.equal(res.solved, false);
    assert.ok(res.contradiction);
  });

  test('an ambiguous board still returns a valid solution (by guessing)', () => {
    const res = L.logicalSolve(2, 2, [clue(0, 0, 0, 2, 'wide', true, false), clue(1, 1, 1, 2, 'wide', true, false)]);
    solved(res);
    assert.equal(res.counts.guess, 1);
    assert.equal(res.rating, 'Needs a guess');
  });

  test('explanations read naturally for every rule', () => {
    const P = { rows: 5, cols: 5, clues: [clue(0, 0, 0, 6, 'wide'), clue(1, 2, 2, 4, 'square', false, true), clue(2, 4, 4, 3, 'tall', false, false)] };
    assert.equal(L.explain({ clue: 0, rule: 'single' }, P), 'The 6 wide clue fits only one way.');
    assert.match(L.explain({ clue: 1, rule: 'reach', cell: 7 }, P), /row 2, column 3 can only be reached by the square clue/);
    assert.match(L.explain({ clue: 0, rule: 'starve', other: 2 }, P), /leave the \? clue with no room/);
    assert.match(L.explain({ clue: 0, rule: 'strand', cell: 24 }, P), /row 5, column 5/);
    assert.match(L.explain({ clue: 0, rule: 'squeeze' }, P), /only one spot left/);
    assert.match(L.explain({ clue: 0, rule: 'trial' }, P), /contradiction/);
    assert.match(L.explain({ clue: 0, rule: 'guess' }, P), /tries/);
    assert.equal(L.describeClue(clue(9, 0, 0, 5, 'free')), 'the 5 any-shape clue');
  });

  test('rejects a given patch that is not a legal placement', () => {
    const p = E.generate({ size: 6, difficulty: 'easy', code: '6E-BADGIV' });
    const s = p.solution.find((x) => x.cells.length > 2);
    assert.ok(s);
    const res = L.logicalSolve(p.rows, p.cols, p.clues, { given: [{ clue: s.clue, cells: s.cells.slice(0, 1) }] });
    assert.equal(res.solved, false);
  });
});

describe('logic solver: generated boards', () => {
  test(`${SEEDS} boards: solved, equal to the stored solution, every step legal`, () => {
    const combos: [number, Difficulty, boolean][] = [];
    for (const s of E.SIZES) for (const d of ['easy', 'medium', 'hard'] as const) for (const f of [false, true]) combos.push([s, d, f]);
    const ratings: Partial<Record<Rating, number>> = {};
    const rules: Partial<Record<Rule, number>> = {};
    let worst = 0, total = 0;
    for (let i = 0; i < SEEDS; i++) {
      const [size, difficulty, freeform] = combos[i % combos.length];
      const p = E.generate({ size, difficulty, freeform, code: E.makeCode({ size, difficulty, freeform }, `S${i}`) });
      const t = performance.now();
      const res = L.logicalSolve(p.rows, p.cols, p.clues);
      const dt = performance.now() - t;
      worst = Math.max(worst, dt);
      total += dt;
      solved(res);
      assert.equal(key(res.solution), key(p.solution), `${p.seed} matches stored solution`);
      // steps replay legally: no overlap, each satisfies its visible clue, together they cover the board
      const owner = new Int32Array(p.rows * p.cols).fill(-1);
      assert.equal(res.steps.length, p.clues.length, `${p.seed} one step per clue`);
      for (const st of res.steps) {
        for (const c of st.cells) { assert.equal(owner[c], -1, `${p.seed} overlap`); owner[c] = st.clue; }
        assert.ok(E.satisfiesVisible(st.cells, p.clues[st.clue], p.cols), `${p.seed} step satisfies clue`);
        assert.ok(L.explain(st, p).length > 0);
      }
      assert.ok(owner.every((o) => o >= 0), `${p.seed} covers board`);
      if (difficulty === 'easy' && !freeform) assert.ok(!res.counts.guess, `${p.seed} easy boards need no guessing`);
      ratings[res.rating] = (ratings[res.rating] ?? 0) + 1;
      for (const [r, n] of Object.entries(res.counts) as [Rule, number][]) rules[r] = (rules[r] ?? 0) + n;
    }
    console.log(`    avg ${(total / SEEDS).toFixed(1)} ms, worst ${worst.toFixed(0)} ms`);
    console.log(`    ratings: ${JSON.stringify(ratings)}`);
    console.log(`    steps by rule: ${JSON.stringify(rules)}`);
  });

  test('continues from a partially solved board (the explained-hint path)', () => {
    for (let i = 0; i < 100; i++) {
      const p = E.generate({ size: 7, difficulty: 'hard', code: `7H-PART${i}` });
      const given = p.solution.slice(0, i % p.solution.length);
      const res = L.logicalSolve(p.rows, p.cols, p.clues, { given });
      solved(res);
      assert.equal(res.steps.length, p.solution.length - given.length);
      assert.equal(key(res.solution), key(p.solution));
      const step = L.nextStep(p.rows, p.cols, p.clues, given);
      assert.ok(step, 'a next step exists');
      const truth = p.solution.find((s) => s.clue === step.clue);
      assert.ok(truth);
      assert.deepEqual([...step.cells].sort((a, b) => a - b), truth.cells, 'next step is a true patch');
    }
  });
});

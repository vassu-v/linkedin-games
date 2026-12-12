/* Logic-solver tests (the step-by-step, human-style solver in src/logic.js).
 * Plain Node + assert.   Run:  node tests/solver.test.js
 */
'use strict';
const assert = require('assert');
const path = require('path');
const E = require(path.join(__dirname, '..', 'src', 'engine.js'));
const L = require(path.join(__dirname, '..', 'src', 'logic.js'));

let passed = 0;
function test(name, fn) {
  const t = Date.now();
  try { fn(); passed++; console.log(`  ✓ ${name} (${Date.now() - t} ms)`); }
  catch (e) { console.log(`  ✗ ${name}\n    ${e.stack}`); process.exitCode = 1; }
}
const key = (sol) => sol.map((s) => s.clue + ':' + s.cells.slice().sort((a, b) => a - b).join(',')).sort().join('|');
const clue = (id, r, c, area, badge, showArea = true, showBadge = true) => ({ id, r, c, area, badge, showArea, showBadge });

console.log('\nLogic solver');

test('solves the hand-made 4x4 with explained single-fit / reach steps', () => {
  const clues = [
    clue(0, 0, 0, 4, 'square'), clue(1, 1, 3, 4, 'square'), clue(2, 2, 1, 3, 'wide'),
    clue(3, 3, 3, 2, 'tall'), clue(4, 3, 0, 3, 'wide'),
  ];
  const res = L.logicalSolve(4, 4, clues);
  assert.ok(res.solved);
  assert.strictEqual(res.steps.length, 5);
  assert.ok(res.steps.every((s) => ['single', 'squeeze', 'reach'].includes(s.rule)), res.steps.map((s) => s.rule).join());
  const P = { rows: 4, cols: 4, clues };
  for (const s of res.steps) assert.ok(L.explain(s, P).length > 10);
  assert.strictEqual(res.rating === 'Gentle' || res.rating === 'Tricky', true);
});

test('reports a contradiction on an impossible board', () => {
  const res = L.logicalSolve(2, 2, [clue(0, 0, 0, 3, 'square')]);
  assert.strictEqual(res.solved, false);
  assert.ok(res.contradiction);
});

test('ambiguous board still returns *a* valid solution (by guessing)', () => {
  const res = L.logicalSolve(2, 2, [clue(0, 0, 0, 2, 'wide', true, false), clue(1, 1, 1, 2, 'wide', true, false)]);
  assert.ok(res.solved);
  assert.strictEqual(res.counts.guess, 1);
  assert.strictEqual(res.rating, 'Needs a guess');
});

test('explanations read naturally for every rule', () => {
  const P = { rows: 5, cols: 5, clues: [clue(0, 0, 0, 6, 'wide'), clue(1, 2, 2, 4, 'square', false, true), clue(2, 4, 4, 3, 'tall', false, false)] };
  const msgs = {
    single: L.explain({ clue: 0, rule: 'single' }, P),
    reach: L.explain({ clue: 1, rule: 'reach', cell: 7 }, P),
    starve: L.explain({ clue: 0, rule: 'starve', other: 2 }, P),
    strand: L.explain({ clue: 0, rule: 'strand', cell: 24 }, P),
  };
  assert.strictEqual(msgs.single, 'The 6 wide clue fits only one way.');
  assert.match(msgs.reach, /row 2, column 3 can only be reached by the square clue/);
  assert.match(msgs.starve, /leave the \? clue with no room/);
  assert.match(msgs.strand, /row 5, column 5/);
});

test('1000 generated boards: solved, equal to the stored solution, every step legal', () => {
  const combos = [];
  for (const s of E.SIZES) for (const d of ['easy', 'medium', 'hard']) for (const f of [false, true]) combos.push([s, d, f]);
  const ratings = {}, rules = {};
  let worst = 0, total = 0;
  for (let i = 0; i < 1000; i++) {
    const [size, difficulty, freeform] = combos[i % combos.length];
    const p = E.generate({ size, difficulty, freeform, code: E.makeCode({ size, difficulty, freeform }, 'S' + i) });
    const t = Date.now();
    const res = L.logicalSolve(p.rows, p.cols, p.clues);
    const dt = Date.now() - t; worst = Math.max(worst, dt); total += dt;
    assert.ok(res.solved, p.seed + ' solved');
    assert.strictEqual(key(res.solution), key(p.solution), p.seed + ' matches stored solution');
    // steps replay legally: no overlaps, each satisfies its visible clue, covers everything
    const owner = new Int32Array(p.rows * p.cols).fill(-1);
    assert.strictEqual(res.steps.length, p.clues.length, p.seed + ' one step per clue');
    for (const st of res.steps) {
      for (const c of st.cells) { assert.strictEqual(owner[c], -1, p.seed + ' overlap'); owner[c] = st.clue; }
      assert.ok(E.satisfiesVisible(st.cells, p.clues[st.clue], p.cols), p.seed + ' step satisfies clue');
      assert.ok(L.explain(st, p).length > 0);
    }
    assert.ok(owner.every((o) => o >= 0), p.seed + ' covers board');
    if (difficulty === 'easy' && !freeform) assert.ok(!res.counts.guess, p.seed + ' easy boards need no guessing');
    ratings[res.rating] = (ratings[res.rating] || 0) + 1;
    for (const r in res.counts) rules[r] = (rules[r] || 0) + res.counts[r];
  }
  console.log(`    avg ${(total / 1000).toFixed(1)} ms, worst ${worst} ms`);
  console.log(`    ratings: ${JSON.stringify(ratings)}`);
  console.log(`    steps by rule: ${JSON.stringify(rules)}`);
});

test('continues from a partially solved board (the explained-hint path)', () => {
  for (let i = 0; i < 100; i++) {
    const p = E.generate({ size: 7, difficulty: 'hard', code: '7H-PART' + i });
    const given = p.solution.slice(0, i % p.solution.length);
    const res = L.logicalSolve(p.rows, p.cols, p.clues, { given });
    assert.ok(res.solved);
    assert.strictEqual(res.steps.length, p.solution.length - given.length);
    assert.strictEqual(key(res.solution), key(p.solution));
    const step = L.nextStep(p.rows, p.cols, p.clues, given);
    if (given.length < p.solution.length) {
      const truth = p.solution.find((s) => s.clue === step.clue);
      assert.deepStrictEqual(step.cells.slice().sort((a, b) => a - b), truth.cells, 'next step is a true patch');
    }
  }
});

test('rejects a given patch that is not a legal placement', () => {
  const p = E.generate({ size: 6, difficulty: 'easy', code: '6E-BADGIV' });
  const s = p.solution.find((x) => x.cells.length > 2);
  const res = L.logicalSolve(p.rows, p.cols, p.clues, { given: [{ clue: s.clue, cells: s.cells.slice(0, 1) }] });
  assert.strictEqual(res.solved, false);
});

console.log(`\n${passed} passed${process.exitCode ? ', SOME FAILED' : ''}\n`);

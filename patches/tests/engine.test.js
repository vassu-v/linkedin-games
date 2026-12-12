/* Engine tests: generator property tests + solver unit tests.
 * Plain Node + assert, no framework.   Run:  node tests/engine.test.js
 */
'use strict';
const assert = require('assert');
const path = require('path');
const E = require(path.join(__dirname, '..', 'src', 'engine.js'));

let passed = 0;
function test(name, fn) {
  const t = Date.now();
  try { fn(); passed++; console.log(`  ✓ ${name} (${Date.now() - t} ms)`); }
  catch (e) { console.log(`  ✗ ${name}\n    ${e.stack}`); process.exitCode = 1; }
}
const sameSet = (a, b) => a.length === b.length && [...a].sort((x, y) => x - y).every((v, i) => v === [...b].sort((x, y) => x - y)[i]);

console.log('\nSolver unit tests');

test('hand-made 4x4 puzzle solves to its known unique solution', () => {
  //  A A B B      A: 4 square   B: 4 square
  //  A A B B      C: 3 wide     D: 2 tall
  //  C C C D      E: 3 wide
  //  E E E D
  const clues = [
    { id: 0, r: 0, c: 0, area: 4, badge: 'square', showArea: true, showBadge: true },
    { id: 1, r: 1, c: 3, area: 4, badge: 'square', showArea: true, showBadge: true },
    { id: 2, r: 2, c: 1, area: 3, badge: 'wide', showArea: true, showBadge: true },
    { id: 3, r: 3, c: 3, area: 2, badge: 'tall', showArea: true, showBadge: true },
    { id: 4, r: 3, c: 0, area: 3, badge: 'wide', showArea: true, showBadge: true },
  ];
  const res = E.solve(4, 4, clues, { limit: 2 });
  assert.strictEqual(res.count, 1);
  const expect = { 0: [0, 1, 4, 5], 1: [2, 3, 6, 7], 2: [8, 9, 10], 3: [11, 15], 4: [12, 13, 14] };
  for (const p of res.solution) assert.ok(sameSet(p.cells, expect[p.clue]), `clue ${p.clue}: ${p.cells}`);
});

test('hand-made 4x4 still unique with some info hidden', () => {
  const clues = [
    { id: 0, r: 0, c: 0, area: 4, badge: 'square', showArea: false, showBadge: true },
    { id: 1, r: 1, c: 3, area: 4, badge: 'square', showArea: true, showBadge: false },
    { id: 2, r: 2, c: 1, area: 3, badge: 'wide', showArea: true, showBadge: true },
    { id: 3, r: 3, c: 3, area: 2, badge: 'tall', showArea: false, showBadge: false },
    { id: 4, r: 3, c: 0, area: 3, badge: 'wide', showArea: true, showBadge: true },
  ];
  assert.strictEqual(E.solve(4, 4, clues, { limit: 2 }).count, 1);
});

test('deliberately ambiguous puzzle is reported as 2+ solutions', () => {
  // 2x2 board, two diagonal "2" clues with no badge: split vertically OR horizontally.
  const clues = [
    { id: 0, r: 0, c: 0, area: 2, badge: 'wide', showArea: true, showBadge: false },
    { id: 1, r: 1, c: 1, area: 2, badge: 'wide', showArea: true, showBadge: false },
  ];
  assert.ok(E.solve(2, 2, clues, { limit: 2 }).count >= 2);
});

test('unsolvable puzzle is reported as 0 solutions', () => {
  const clues = [{ id: 0, r: 0, c: 0, area: 3, badge: 'square', showArea: true, showBadge: true }];
  assert.strictEqual(E.solve(2, 2, clues, { limit: 2 }).count, 0);
});

test('freeform clue accepts non-rectangular shapes', () => {
  //  F F .      F = freeform 4 (an L), X = 2 tall
  //  F . .      board 3x3 is filled by F(4) + X... keep it tiny and exact:
  //  F . .
  // 2x3 board: L-tromino + domino variants. Freeform 4 at (0,0), wide 2 at (1,2)
  const clues = [
    { id: 0, r: 0, c: 0, area: 4, badge: 'free', showArea: true, showBadge: true },
    { id: 1, r: 1, c: 2, area: 2, badge: 'wide', showArea: true, showBadge: true },
  ];
  // Board 2x3: X X X / X Y Y  -> the only fit puts the domino on row 1 cols 1-2.
  const res = E.solve(2, 3, clues, { limit: 2 });
  assert.strictEqual(res.count, 1);
  const f = res.solution.find((p) => p.clue === 0);
  assert.ok(sameSet(f.cells, [0, 1, 2, 3]));
  assert.ok(!E.isRectangle(f.cells, 3));
});

test('polyomino enumeration counts match known fixed-polyomino numbers', () => {
  // Open 9x9 board, root in the centre: shapes of size k containing the root
  // = k * (fixed k-ominoes), for k small enough not to touch the edge.
  const known = { 1: 1, 2: 2, 3: 6, 4: 19, 5: 63 };
  for (const k of [1, 2, 3, 4, 5]) {
    let n = 0;
    E.enumPolyominoes(40, k, new Uint8Array(81).fill(1), 9, 9, () => n++);
    assert.strictEqual(n, k * known[k], `k=${k}`);
  }
});

test('seed codes round-trip and carry settings', () => {
  const p = E.parseCode('10hf-ab12cd');
  assert.deepStrictEqual(p, { size: 10, difficulty: 'hard', freeform: true, code: '10HF-AB12CD' });
  const q = E.parseCode('my lucky board', { size: 6, difficulty: 'easy', freeform: false });
  assert.strictEqual(q.code, '6E-MYLUCKYBOARD');
  assert.strictEqual(E.parseCode('', null), null);
});

console.log('\nGenerator property tests');

test('1000 seeds across every size / difficulty / freeform setting', () => {
  const sizes = E.SIZES, diffs = ['easy', 'medium', 'hard'], ffs = [false, true];
  const combos = [];
  for (const s of sizes) for (const d of diffs) for (const f of ffs) combos.push([s, d, f]);
  const N = 1000;
  const stats = { hiddenOne: 0, hiddenBoth: 0, clues: 0, freePatches: 0 };
  for (let i = 0; i < N; i++) {
    const [size, difficulty, freeform] = combos[i % combos.length];
    const code = E.makeCode({ size, difficulty, freeform }, 'T' + i);
    const p = E.generate({ size, difficulty, freeform, code });
    const ctx = `${code}`;
    const n = p.rows * p.cols;

    // (a) patch areas sum to grid area, and form an exact partition
    const cover = new Uint8Array(n);
    let sum = 0;
    for (const s of p.solution) { sum += s.cells.length; for (const c of s.cells) cover[c]++; }
    assert.strictEqual(sum, n, ctx + ' area sum');
    assert.ok(cover.every((v) => v === 1), ctx + ' exact cover');

    // (b) exactly one clue per patch
    const clueCell = new Map(p.clues.map((c) => [c.r * p.cols + c.c, c.id]));
    assert.strictEqual(p.clues.length, p.solution.length, ctx);
    for (const s of p.solution) {
      const inside = s.cells.filter((c) => clueCell.has(c));
      assert.strictEqual(inside.length, 1, ctx + ' one clue per patch');
      assert.strictEqual(clueCell.get(inside[0]), s.clue, ctx + ' clue id');
    }

    // (c) every clue's area/badge matches its solution patch
    for (const s of p.solution) {
      const cl = p.clues[s.clue];
      assert.strictEqual(cl.area, s.cells.length, ctx + ' area');
      if (cl.badge === 'free') {
        assert.ok(E.isConnected(s.cells, p.cols), ctx + ' free connected');
        assert.ok(freeform, ctx + ' free only in freeform mode');
        stats.freePatches++;
      } else {
        assert.ok(E.isRectangle(s.cells, p.cols), ctx + ' rect');
        const b = E.bbox(s.cells, p.cols);
        assert.strictEqual(cl.badge, E.badgeFor(b.w, b.h), ctx + ' badge');
      }
      assert.ok(E.satisfiesVisible(s.cells, cl, p.cols), ctx + ' visible clue satisfied');
      stats.clues++;
      if (!cl.showArea && !cl.showBadge) stats.hiddenBoth++;
      else if (!cl.showArea || !cl.showBadge) stats.hiddenOne++;
      if (difficulty === 'easy') assert.ok(cl.showArea && cl.showBadge, ctx + ' easy shows all');
      if (difficulty === 'medium') assert.ok(cl.showArea || cl.showBadge, ctx + ' medium never hides both');
    }

    if (freeform) assert.ok(p.clues.some((c) => c.badge === 'free'), ctx + ' freeform mode has a freeform patch');
    else assert.ok(p.clues.every((c) => c.badge !== 'free'), ctx + ' no freeform when off');

    // (d) solver finds exactly 1 solution, and it is the stored one
    const res = E.solve(p.rows, p.cols, p.clues, { limit: 2, nodeLimit: 5e6 });
    assert.ok(!res.aborted, ctx + ' solver aborted');
    assert.strictEqual(res.count, 1, ctx + ' unique');
    for (const s of res.solution) {
      const stored = p.solution.find((x) => x.clue === s.clue);
      assert.ok(sameSet(stored.cells, s.cells), ctx + ' solver matches stored solution');
    }

    // (e) same seed regenerates the identical puzzle
    if (i % 4 === 0) {
      const again = E.generate({ size, difficulty, freeform, code });
      assert.deepStrictEqual(again.clues, p.clues, ctx + ' deterministic clues');
      assert.deepStrictEqual(again.solution, p.solution, ctx + ' deterministic solution');
    }
  }
  console.log(`    ${N} puzzles, ${stats.clues} clues: ${stats.hiddenOne} with one field hidden, ` +
    `${stats.hiddenBoth} fully hidden, ${stats.freePatches} freeform patches`);
});

test('different tokens give different boards', () => {
  const a = E.generate({ size: 7, difficulty: 'medium', code: '7M-AAAAAA' });
  const b = E.generate({ size: 7, difficulty: 'medium', code: '7M-BBBBBB' });
  assert.notDeepStrictEqual(a.solution, b.solution);
});

test('non-square boards work (rows and cols are parameters)', () => {
  for (const [rows, cols] of [[5, 8], [9, 6], [4, 10]]) {
    const p = E.generate({ rows, cols, difficulty: 'hard', code: `R${rows}x${cols}` });
    assert.strictEqual(p.rows, rows); assert.strictEqual(p.cols, cols);
    assert.strictEqual(E.solve(rows, cols, p.clues).count, 1);
  }
});

test('neighbouring patches never share a colour', () => {
  for (let i = 0; i < 50; i++) {
    const p = E.generate({ size: 8, difficulty: 'easy', code: '8E-C' + i });
    const owner = new Int32Array(64);
    p.solution.forEach((s) => s.cells.forEach((c) => (owner[c] = s.clue)));
    for (let c = 0; c < 64; c++) {
      if (c % 8 < 7 && owner[c] !== owner[c + 1]) assert.notStrictEqual(p.colors[owner[c]], p.colors[owner[c + 1]]);
      if (c < 56 && owner[c] !== owner[c + 8]) assert.notStrictEqual(p.colors[owner[c]], p.colors[owner[c + 8]]);
    }
  }
});

console.log(`\n${passed} passed${process.exitCode ? ', SOME FAILED' : ''}\n`);

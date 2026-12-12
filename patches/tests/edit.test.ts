/* Edit-rule tests: drawing over patches and live resizing (src/edit.ts). */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPatch, edgesOf, legalShape, resizeRect } from '../src/edit.ts';
import type { EditContext, EditResult } from '../src/edit.ts';
import type { Badge, Clue, Patch } from '../src/engine.ts';

// A 5x5 board. Cell index = r * 5 + c.
//   . A . . .        A = clue 0 at (0,1)   B = clue 1 at (2,3)
//   . . . . .        C = clue 2 at (4,0), an any-shape clue
//   . . . B .
//   . . . . .
//   C . . . .
const COLS = 5;
const clue = (id: number, r: number, c: number, area: number, badge: Badge): Clue =>
  ({ id, r, c, area, badge, showArea: true, showBadge: true });
const CLUES = [clue(0, 0, 1, 4, 'square'), clue(1, 2, 3, 6, 'wide'), clue(2, 4, 0, 4, 'free')];
const clueAt = new Int32Array(25).fill(-1);
for (const c of CLUES) clueAt[c.r * COLS + c.c] = c.id;
const ctx: EditContext = { cols: COLS, clues: CLUES, clueAt };
const rect = (r0: number, c0: number, r1: number, c1: number) => {
  const out: number[] = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * COLS + c);
  return out;
};
function ok(res: EditResult): asserts res is Extract<EditResult, { ok: true }> {
  assert.ok(res.ok, res.ok ? '' : res.reason);
}

describe('applyPatch: drawing', () => {
  test('rejects zero clues and two clues', () => {
    const none = applyPatch(ctx, [], rect(1, 0, 1, 1));
    assert.equal(none.ok, false);
    assert.match(!none.ok ? none.reason : '', /needs a clue/);
    const two = applyPatch(ctx, [], rect(0, 1, 2, 3));
    assert.equal(two.ok, false);
    assert.match(!two.ok ? two.reason : '', /one clue/);
  });

  test('a fresh patch on an empty area is a plain add', () => {
    const res = applyPatch(ctx, [], rect(0, 0, 1, 1));
    ok(res);
    assert.deepEqual(res.placed, { clue: 0, cells: rect(0, 0, 1, 1) });
    assert.equal(res.replaced, -1);
    assert.deepEqual([res.trimmed, res.removed, res.unchanged], [[], [], false]);
  });

  test('drawing over a clue that already has a patch replaces that patch', () => {
    const before: Patch[] = [{ clue: 0, cells: rect(0, 0, 1, 1) }];
    const res = applyPatch(ctx, before, rect(0, 1, 1, 2));
    ok(res);
    assert.equal(res.replaced, 0);
    assert.deepEqual(res.patches, [{ clue: 0, cells: rect(0, 1, 1, 2) }]);
  });

  test('redrawing the identical shape is reported as unchanged', () => {
    const before: Patch[] = [{ clue: 0, cells: rect(0, 0, 1, 1) }];
    const res = applyPatch(ctx, before, rect(0, 0, 1, 1));
    ok(res);
    assert.equal(res.unchanged, true);
  });

  test('an overlapped neighbour is trimmed when the rest is still a rectangle', () => {
    // B owns rows 2-3, cols 2-4. Draw A as rows 0-2, cols 1-2: steals (2,2) only -> B's rest is an L -> removed.
    // Instead steal a whole column: A over rows 0-3, col 2? That has no second clue, so B gives up column 2.
    const before: Patch[] = [{ clue: 1, cells: rect(2, 2, 3, 4) }];
    const res = applyPatch(ctx, before, rect(0, 1, 3, 2));
    ok(res);
    assert.deepEqual(res.trimmed, [0]);
    assert.deepEqual(res.removed, []);
    assert.deepEqual(res.patches[0], { clue: 1, cells: rect(2, 3, 3, 4) });
    assert.deepEqual(res.patches[1].clue, 0);
  });

  test('an overlapped neighbour is lifted when the rest is not a legal shape', () => {
    const before: Patch[] = [{ clue: 1, cells: rect(2, 2, 3, 4) }];
    const res = applyPatch(ctx, before, rect(0, 1, 2, 2));        // takes only (2,2): B would become an L
    ok(res);
    assert.deepEqual(res.removed, [0]);
    assert.deepEqual(res.patches, [{ clue: 0, cells: rect(0, 1, 2, 2) }]);
  });

  test('an any-shape neighbour keeps a bent remainder as long as it stays connected', () => {
    const before: Patch[] = [{ clue: 2, cells: [15, 20, 21, 22] }];   // L: (3,0),(4,0),(4,1),(4,2)
    const res = applyPatch(ctx, before, rect(2, 2, 4, 3));            // B redrawn, steals (4,2)
    ok(res);
    assert.deepEqual(res.trimmed, [0]);
    assert.deepEqual(res.patches[0], { clue: 2, cells: [15, 20, 21] });
  });

  test('untouched patches are kept as they are', () => {
    const far: Patch = { clue: 2, cells: [20, 21] };
    const res = applyPatch(ctx, [far], rect(0, 0, 1, 1));
    ok(res);
    assert.equal(res.patches[0], far);
  });

  test('legalShape', () => {
    assert.ok(legalShape(rect(0, 0, 1, 1), CLUES[0], COLS));
    assert.ok(!legalShape([0, 1, 5], CLUES[0], COLS));
    assert.ok(legalShape([0, 1, 6], CLUES[2], COLS));
    assert.ok(!legalShape([0, 2], CLUES[2], COLS));
    assert.ok(!legalShape([], CLUES[0], COLS));
  });
});

describe('resizeRect: dragging an edge', () => {
  const patch = rect(1, 1, 3, 3);                     // a 3x3 block, rows 1-3, cols 1-3

  test('the right edge follows the pointer (shrink and grow)', () => {
    assert.deepEqual(resizeRect(patch, 2 * COLS + 3, 2 * COLS + 2, COLS), rect(1, 1, 3, 2));   // shrink
    assert.deepEqual(resizeRect(patch, 2 * COLS + 3, 2 * COLS + 4, COLS), rect(1, 1, 3, 4));   // grow
    assert.deepEqual(resizeRect(patch, 2 * COLS + 3, 4 * COLS + 4, COLS), rect(1, 1, 3, 4), 'vertical motion ignored on a side edge');
  });

  test('the top edge follows the pointer, the bottom stays', () => {
    assert.deepEqual(resizeRect(patch, 1 * COLS + 2, 2 * COLS + 2, COLS), rect(2, 1, 3, 3));
    assert.deepEqual(resizeRect(patch, 1 * COLS + 2, 0 * COLS + 2, COLS), rect(0, 1, 3, 3));
  });

  test('a corner moves both of its edges', () => {
    assert.deepEqual(resizeRect(patch, 3 * COLS + 3, 2 * COLS + 2, COLS), rect(1, 1, 2, 2));
    assert.deepEqual(resizeRect(patch, 1 * COLS + 1, 0, COLS), rect(0, 0, 3, 3));
  });

  test('dragging past the opposite edge flips around the anchor', () => {
    assert.deepEqual(resizeRect(patch, 2 * COLS + 3, 2 * COLS + 0, COLS), rect(1, 0, 3, 1));
  });

  test('a one-wide strip can be extended either way', () => {
    const strip = rect(2, 1, 2, 3);                   // 1x3 horizontal
    assert.deepEqual(resizeRect(strip, 2 * COLS + 2, 0 * COLS + 2, COLS), rect(0, 1, 2, 3));
    assert.deepEqual(resizeRect(strip, 2 * COLS + 2, 4 * COLS + 2, COLS), rect(2, 1, 4, 3));
  });

  test('an interior square moves the nearest edges by the distance dragged', () => {
    const big = rect(0, 0, 4, 4);
    // grab (1,1) -> near the top-left corner; drag one step down-right: top and left edges move in by one
    assert.deepEqual(resizeRect(big, 1 * COLS + 1, 2 * COLS + 2, COLS, 5), rect(1, 1, 4, 4));
    // and the edge never leaves the board
    assert.deepEqual(resizeRect(rect(1, 1, 3, 3), 2 * COLS + 2, 2 * COLS + 0, COLS, 5), rect(1, 0, 3, 3));
  });

  test('releasing where you grabbed keeps the shape', () => {
    for (const g of patch) assert.deepEqual(resizeRect(patch, g, g, COLS), patch);
  });

  test('edgesOf reports which sides a cell is on', () => {
    assert.deepEqual(edgesOf(1 * COLS + 1, patch, COLS), { n: true, s: false, w: true, e: false });
    assert.deepEqual(edgesOf(2 * COLS + 2, patch, COLS), { n: false, s: false, w: false, e: false });
  });
});

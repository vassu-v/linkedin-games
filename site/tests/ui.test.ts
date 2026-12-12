/* shared/ui.ts: the helpers both games use. Run: npm run test:unit */
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fmtTime, plural, escapeHtml, store, readStats, recordSolve, createClock, EMPTY_STATS } from '../../shared/ui.ts';

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
  };
});

describe('shared ui helpers', () => {
  test('time, plurals and escaping', () => {
    assert.equal(fmtTime(0), '0:00');
    assert.equal(fmtTime(65_400), '1:05');
    assert.equal(fmtTime(3_725_000), '1:02:05');
    assert.equal(plural(1, 'tile'), '1 tile');
    assert.equal(plural(3, 'tile'), '3 tiles');
    assert.equal(escapeHtml('<b>&</b>'), '&lt;b&gt;&amp;&lt;/b&gt;');
  });

  test('store survives bad JSON and missing storage', () => {
    mem.set('x', '{not json');
    assert.deepEqual(store.get('x', { a: 1 }), { a: 1 });
    store.set('y', { b: 2 });
    assert.deepEqual(store.get('y', null), { b: 2 });
    (globalThis as Record<string, unknown>).localStorage = undefined;
    assert.equal(store.get('y', 'fallback'), 'fallback');
    assert.doesNotThrow(() => store.set('z', 1));
  });

  test('recordSolve counts a seed once, tracks bests per bucket and hint-free wins', () => {
    assert.deepEqual(readStats('s'), EMPTY_STATS);
    assert.deepEqual(recordSolve('s', { seed: 'A', bucket: '4-medium', ms: 50_000, hints: 0 }), { pb: false, best: undefined });
    assert.deepEqual(recordSolve('s', { seed: 'B', bucket: '4-medium', ms: 40_000, hints: 2 }), { pb: true, best: 50_000 });
    assert.deepEqual(recordSolve('s', { seed: 'B', bucket: '4-medium', ms: 1, hints: 0 }), { pb: false, best: 40_000 }, 'repeat seed ignored');
    assert.deepEqual(recordSolve('s', { seed: 'C', bucket: '4-medium', ms: 45_000, hints: 0 }), { pb: false, best: 40_000 });
    const s = readStats('s');
    assert.equal(s.solved, 3);
    assert.equal(s.noHint, 2);
    assert.equal(s.totalMs, 135_000);
    assert.deepEqual(s.best, { '4-medium': 40_000 });
  });

  test('the clock accumulates across stops and does not run once solved', async () => {
    const state = { elapsed: 0, startedAt: null as number | null, solved: false };
    const seen: number[] = [];
    const clock = createClock(state, (ms) => seen.push(ms));
    clock.start();
    await new Promise((r) => setTimeout(r, 60));
    clock.stop();
    const first = state.elapsed;
    assert.ok(first >= 50, `ran ${first} ms`);
    assert.equal(state.startedAt, null);
    clock.start();
    await new Promise((r) => setTimeout(r, 30));
    clock.stop();
    assert.ok(state.elapsed > first);
    state.solved = true;
    clock.start();
    assert.equal(state.startedAt, null, 'a solved board does not restart the clock');
    assert.ok(seen.length >= 2);
  });
});

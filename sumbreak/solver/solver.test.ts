/* Twine solver library: format, strategy agreement, CLI. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMove, generate, makeRng, moveError, plus, tileCount, times } from '../src/engine.ts';
import { parseBoard, formatBoard, formatMoves, solveBoard, STRATEGIES } from './index.ts';
import type { Board } from './index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
function replay(b: Board, moves: readonly [number, number][]): number[] {
  let cells = b.cells.slice();
  for (const [s, d] of moves) { assert.equal(moveError(cells, b.n, s, d), null); cells = applyMove(cells, [s, d]); }
  return cells;
}

describe('board text format', () => {
  test('parses numbers, wildcards and empties, and round-trips', () => {
    const b = parseBoard('# comment\n2 +3 .\nx2 ×4 16\n1 1 2\n');
    assert.deepEqual(b, { n: 3, cells: [2, plus(3), 0, times(2), times(4), 16, 1, 1, 2] });
    assert.deepEqual(parseBoard(formatBoard(b)), b);
  });

  test('explains bad input', () => {
    assert.throws(() => parseBoard('1'), /2x2 to 8x8/);
    assert.throws(() => parseBoard('1 2\n3'), /must be 2x2/);
    assert.throws(() => parseBoard('1 0\n1 1'), /can't read "0"/);
    assert.throws(() => parseBoard('1 x1\n1 1'), /can't read "x1"/);
  });

  test('formatMoves describes each merge', () => {
    const text = formatMoves(parseBoard('4 4\n. 8'), [[0, 1], [1, 3]]);
    assert.equal(text, ' 1. 4 at row 1, column 1 right into 4\n 2. 8 at row 1, column 2 down into 8');
  });
});

describe('strategies', () => {
  test('all four agree on 200 random small boards, and their lines replay to one tile', () => {
    const rng = makeRng('agree');
    for (let k = 0; k < 200; k++) {
      const n = k % 3 === 0 ? 2 : 3;
      const vals = [1, 1, 2, 2, 4, 4, 8, plus(1), times(2)];
      const b: Board = { n, cells: Array.from({ length: n * n }, () => (rng() < 0.15 ? 0 : rng.pick(vals))) };
      const verdicts = STRATEGIES.map((s) => {
        const r = solveBoard(b, { strategy: s });
        assert.equal(r.aborted, false);
        if (r.solvable) assert.equal(tileCount(replay(b, r.moves!)), 1, `${s} on ${b.cells}`);
        return r.solvable;
      });
      assert.equal(new Set(verdicts).size, 1, `board ${b.cells}: ${verdicts}`);
    }
  });

  test('every strategy that finishes solves generated 4x4 boards', () => {
    for (let i = 0; i < 6; i++) {
      const p = generate({ size: 4, difficulty: 'medium', code: `TW-AGREE-${i}` });
      for (const s of STRATEGIES) {
        const r = solveBoard({ n: 4, cells: p.cells }, { strategy: s, nodeLimit: 300_000 });
        if (!r.aborted) assert.equal(r.solvable, true, `${s} ${p.seed}`);
      }
      const c = solveBoard({ n: 4, cells: p.cells });
      assert.equal(c.aborted, false);
      assert.equal(tileCount(replay({ n: 4, cells: p.cells }, c.moves!)), 1);
    }
  });

  test('canonical solves 6x6 boards with wildcards quickly', () => {
    for (let i = 0; i < 5; i++) {
      const p = generate({ size: 6, difficulty: 'hard', wildcards: 'many', code: `TW-BIG-${i}` });
      const r = solveBoard({ n: 6, cells: p.cells });
      assert.equal(r.solvable, true);
      assert.ok(r.nodes < 50_000, `${r.nodes} nodes`);
    }
  });
});

describe('command line', () => {
  test('solves the bundled example and compares strategies', () => {
    const out = spawnSync(process.execPath, [join(HERE, 'cli.ts'), join(HERE, 'example.txt'), '--compare'], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /^canonical\s+solvable/m);
    assert.match(out.stdout, /^ 1\. /m);
  });

  test('reads from stdin and exits non-zero for a dead board', () => {
    const out = spawnSync(process.execPath, [join(HERE, 'cli.ts'), '-'], { input: '4 8\n. .\n', encoding: 'utf8' });
    assert.equal(out.status, 1);
    assert.match(out.stdout, /cannot be finished/);
  });
});

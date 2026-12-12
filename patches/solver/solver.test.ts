/* Quiltwork solver library: format, strategy agreement, CLI. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, satisfiesVisible } from '../src/engine.ts';
import { parseBoard, formatBoard, formatSolution, solveBoard, STRATEGIES } from './index.ts';
import type { Board } from './index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const key = (sol: { clue: number; cells: number[] }[]) => sol.map((p) => `${p.clue}:${[...p.cells].sort((a, b) => a - b)}`).sort().join('|');

describe('board text format', () => {
  test('parses every token kind and round-trips', () => {
    const b = parseBoard('# comment\n.  4s . 2w\n6t .  3 .\nw  .  ? 5a\n');
    assert.equal(b.rows, 3);
    assert.equal(b.cols, 4);
    assert.deepEqual(b.clues.map((c) => [c.r, c.c, c.showArea ? c.area : null, c.showBadge ? c.badge : null]), [
      [0, 1, 4, 'square'], [0, 3, 2, 'wide'], [1, 0, 6, 'tall'], [1, 2, 3, null], [2, 0, null, 'wide'], [2, 2, null, null], [2, 3, 5, 'free'],
    ]);
    assert.deepEqual(parseBoard(formatBoard(b)), b);
  });

  test('explains bad input', () => {
    assert.throws(() => parseBoard(''), /Empty board/);
    assert.throws(() => parseBoard('. .\n.'), /Row 2 has 1 cells/);
    assert.throws(() => parseBoard('. 4q'), /can't read "4q"/);
  });

  test('generated boards survive format -> parse unchanged', () => {
    for (let i = 0; i < 20; i++) {
      const p = generate({ size: 7, difficulty: 'hard', freeform: i % 2 === 1, code: `FMT-${i}` });
      const b: Board = { rows: p.rows, cols: p.cols, clues: p.clues };
      const back = parseBoard(formatBoard(b));
      // The text format numbers clues in reading order, so compare by position.
      const norm = (cl: Board['clues']) => cl.map((c) => [c.r, c.c, c.showArea && c.area, c.showBadge && c.badge])
        .sort((x, y) => (x[0] as number) - (y[0] as number) || (x[1] as number) - (y[1] as number));
      assert.deepEqual(norm(back.clues), norm(b.clues));
    }
  });
});

describe('strategies', () => {
  test('all four find the same unique solution on 60 generated boards', () => {
    for (let i = 0; i < 60; i++) {
      const size = [5, 6, 7, 8, 10][i % 5];
      const p = generate({ size, difficulty: i % 3 ? 'hard' : 'medium', freeform: i % 4 === 0, code: `AGREE-${i}` });
      const b: Board = { rows: p.rows, cols: p.cols, clues: p.clues };
      for (const s of STRATEGIES) {
        const r = solveBoard(b, { strategy: s });
        assert.equal(r.aborted, false, `${s} ${p.seed}`);
        assert.equal(r.count, 1, `${s} ${p.seed} unique`);
        assert.equal(key(r.solution!), key(p.solution), `${s} ${p.seed} same solution`);
        for (const patch of r.solution!) assert.ok(satisfiesVisible(patch.cells, b.clues[patch.clue], b.cols));
      }
    }
  });

  test('all report "more than one" on an ambiguous board and "none" on an impossible one', () => {
    const twoWays = parseBoard('2 .\n. 2');                 // split across or down
    for (const s of STRATEGIES) assert.equal(solveBoard(twoWays, { strategy: s }).count, 2, s);
    const none = parseBoard('3s .\n. .');
    for (const s of STRATEGIES) assert.equal(solveBoard(none, { strategy: s }).count, 0, s);
  });

  test('exhaustive counting agrees between naive, mrv and dlx', () => {
    for (let i = 0; i < 6; i++) {
      const p = generate({ size: 5, difficulty: 'easy', code: `COUNT-${i}` });
      const b: Board = { rows: p.rows, cols: p.cols, clues: p.clues.map((c) => ({ ...c, showArea: false, showBadge: false })) };
      const counts = (['naive', 'mrv', 'dlx'] as const).map((s) => solveBoard(b, { strategy: s, limit: 5000 }).count);
      assert.equal(new Set(counts).size, 1, `counts ${counts}`);
    }
  });

  test('formatSolution draws one letter per patch', () => {
    const b = parseBoard('2w .\n2w .');
    const r = solveBoard(b);
    assert.equal(formatSolution(b, r.solution!), 'A A\nB B');
  });
});

describe('command line', () => {
  test('solves the bundled example and compares strategies', () => {
    const out = spawnSync(process.execPath, [join(HERE, 'cli.ts'), join(HERE, 'example.txt'), '--compare'], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    for (const s of STRATEGIES) assert.match(out.stdout, new RegExp(`^${s}\\s+unique solution`, 'm'));
    assert.match(out.stdout, /^A /m);
  });

  test('reads from stdin and exits non-zero for an impossible board', () => {
    const out = spawnSync(process.execPath, [join(HERE, 'cli.ts'), '-'], { input: '3s .\n. .\n', encoding: 'utf8' });
    assert.equal(out.status, 1);
    assert.match(out.stdout, /no solution/);
  });
});

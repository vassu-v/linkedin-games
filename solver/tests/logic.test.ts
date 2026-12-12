/* Solver page logic: parsing, verdicts, explanations and the share hash. Run: npm run test:unit */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/logic.ts';
import { applyMove, tileCount } from '../../sumbreak/src/engine.ts';

describe('solver page: Quiltwork', () => {
  test('the example has exactly one solution with every strategy, and it covers the board', () => {
    for (const strategy of S.STRATEGIES.quiltwork) {
      const o = S.solve('quiltwork', S.EXAMPLES.quiltwork, strategy);
      assert.equal(o.game, 'quiltwork');
      if (o.game !== 'quiltwork') return;
      assert.equal(o.verdict, 'unique', strategy);
      const covered = o.solution!.flatMap((p) => p.cells).sort((a, b) => a - b);
      assert.deepEqual(covered, Array.from({ length: 36 }, (_, i) => i), `${strategy} covers every square once`);
      assert.equal(o.stats.strategy, strategy);
      assert.ok(o.stats.nodes > 0);
    }
  });

  test('several solutions and no solution are told apart', () => {
    // On 2x2, two diagonal 2s can be cut across or down: two answers. A lone 4 has one.
    assert.equal(S.solve('quiltwork', '2 .\n. 2').verdict, 'several');
    assert.equal(S.solve('quiltwork', '4 .\n. .').verdict, 'unique');
    assert.equal(S.solve('quiltwork', '3t .\n. 1').verdict, 'none');
  });

  test('unreadable boards throw readable errors', () => {
    assert.throws(() => S.parse('quiltwork', ''), /empty/);
    assert.throws(() => S.parse('quiltwork', '. .\n. . .'), /Row 2 has 3 cells/);
    assert.throws(() => S.parse('quiltwork', '. zz\n. .'), /Row 1, column 2/);
    assert.throws(() => S.parse('quiltwork', '. .\n. .'), /at least one clue/);
    assert.throws(() => S.parse('quiltwork', '3 .\n. 3'), /add up to 6/);
    assert.throws(() => S.parse('quiltwork', Array(13).fill('1 '.repeat(13)).join('\n')), /12×12/);
  });
});

describe('solver page: Twine', () => {
  test('the example can be finished, and the steps replay to one tile', () => {
    const o = S.solve('twine', S.EXAMPLES.twine);
    assert.equal(o.game, 'twine');
    if (o.game !== 'twine') return;
    assert.ok(o.verdict === 'unique' || o.verdict === 'several');
    assert.ok(o.solutions >= 1);
    let cells = o.board.cells.slice();
    for (const s of o.steps) {
      assert.deepEqual(s.before, cells);
      assert.match(s.text, /^Merge /);
      cells = applyMove(cells, s.move);
    }
    assert.equal(tileCount(cells), 1);
  });

  test('canonical steps carry the solver’s reasons', () => {
    const o = S.solve('twine', '2 2 4\n8 4 4\n8 16 16', 'canonical');
    if (o.game !== 'twine') throw new Error('twine');
    assert.match(o.steps[0].text, /only one tile|pair up|Last merge/);
    assert.match(o.steps.at(-1)!.text, /Last merge/);
  });

  test('every strategy agrees, and a dead board has no solution', () => {
    for (const strategy of S.STRATEGIES.twine) {
      assert.notEqual(S.solve('twine', S.EXAMPLES.twine, strategy).verdict, 'none', strategy);
      const dead = S.solve('twine', '2 4\n4 2', strategy);
      assert.equal(dead.verdict, 'none', strategy);
    }
  });

  test('solutions are counted the way the game grades them: direction matters', () => {
    // 1 1 can merge left or right; the last tile lands on a different square.
    const o = S.solve('twine', '1 1\n. .');
    if (o.game !== 'twine') throw new Error('twine');
    assert.equal(o.verdict, 'several');
    assert.equal(o.solutions, 2);
    assert.match(S.verdictText(o), /in 2 different ways/);
  });

  test('unreadable boards throw readable errors', () => {
    assert.throws(() => S.parse('twine', '. .\n. .'), /at least one tile/);
    assert.throws(() => S.parse('twine', '2 2\n2'), /must be 2x2/);
    assert.throws(() => S.parse('twine', '2 q\n2 2'), /Row 1, column 2/);
    assert.throws(() => S.solve('twine', '1 1\n. .', 'dlx'), /Unknown strategy/);
  });
});

describe('solver page: editor helpers and share hash', () => {
  test('tokenize, gridToText and resizeGrid round-trip', () => {
    const grid = S.tokenize('# comment\n2  x2 .\n\n+3 4  8\n');
    assert.deepEqual(grid, [['2', 'x2', '.'], ['+3', '4', '8']]);
    assert.equal(S.gridToText(grid), '2  x2 .\n+3 4  8');
    assert.deepEqual(S.resizeGrid(grid, 3, 2), [['2', 'x2'], ['+3', '4'], ['.', '.']]);
    assert.deepEqual(S.emptyGrid(1, 3), [['.', '.', '.']]);
  });

  test('the hash round-trips boards with wildcards and keeps a non-default strategy', () => {
    const text = '8  +3\nx2 1';
    const h = S.encodeHash('twine', text, 'memo');
    assert.equal(h, '#g=twine&b=8,%2B3/x2,1&s=memo');
    assert.deepEqual(S.decodeHash(h), { game: 'twine', text: S.gridToText(S.tokenize(text)), strategy: 'memo' });
    // A hand-typed "+" (read as a space by URLSearchParams) still works.
    assert.equal(S.decodeHash('#g=twine&b=8,+3/x2,1')!.text, S.gridToText(S.tokenize(text)));
    assert.equal(S.encodeHash('quiltwork', '4 .\n. .', 'dlx'), '#g=quiltwork&b=4,./.,.');
  });

  test('bad hashes are ignored and bad strategies fall back to the default', () => {
    assert.equal(S.decodeHash(''), null);
    assert.equal(S.decodeHash('#g=chess&b=1'), null);
    assert.equal(S.decodeHash('#g=twine'), null);
    assert.equal(S.decodeHash('#g=quiltwork&b=4,.&s=nope')!.strategy, 'dlx');
  });

  test('banner text covers every verdict', () => {
    const q = S.solve('quiltwork', S.EXAMPLES.quiltwork);
    for (const verdict of ['unique', 'several', 'none', 'unknown'] as const) {
      assert.ok(S.verdictText({ ...q, verdict } as S.Outcome).length > 10);
    }
    assert.match(S.statsText({ strategy: 'dlx', ms: 0.2, nodes: 1 }), /^dlx: <1 ms, 1 node$/);
    assert.match(S.statsText({ strategy: 'naive', ms: 1234.5, nodes: 12345 }), /1235 ms, 12,345 nodes/);
  });
});

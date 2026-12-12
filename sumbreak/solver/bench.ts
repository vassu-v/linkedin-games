/* Benchmark every Twine strategy on generated boards.
 *   node sumbreak/solver/bench.ts [boardsPerRow=8]
 * Prints a Markdown table. A strategy that hits the node budget counts as
 * not finished, and its time is a lower bound. */
import { generate } from '../src/engine.ts';
import type { Difficulty, WildMode } from '../src/engine.ts';
import { solveBoard, STRATEGIES } from './index.ts';

const perRow = Number(process.argv[2] ?? 8);
const rows: [number, Difficulty, WildMode][] = [[3, 'medium', 'off'], [4, 'medium', 'off'], [4, 'hard', 'few'], [5, 'hard', 'off'], [6, 'hard', 'few']];
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
console.log('| Board | Strategy | Median ms | Worst ms | Median nodes | Finished |');
console.log('| --- | --- | ---: | ---: | ---: | ---: |');
for (const [size, difficulty, wildcards] of rows) {
  const boards = Array.from({ length: perRow }, (_, i) => generate({ size, difficulty, wildcards, code: `BENCH-${size}${difficulty}${wildcards}${i}` }));
  for (const s of STRATEGIES) {
    const ms: number[] = [], nodes: number[] = [];
    let ok = 0;
    for (const p of boards) {
      const r = solveBoard({ n: p.size, cells: p.cells }, { strategy: s, nodeLimit: 1_000_000 });
      ms.push(r.ms); nodes.push(r.nodes);
      if (!r.aborted && r.solvable) ok++;
    }
    const label = `${size}×${size} ${difficulty}${wildcards !== 'off' ? ' + wild' : ''}`;
    console.log(`| ${label} | ${s} | ${med(ms).toFixed(1)} | ${Math.max(...ms).toFixed(1)} | ${med(nodes)} | ${ok}/${boards.length} |`);
  }
}

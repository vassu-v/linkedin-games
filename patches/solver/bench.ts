/* Benchmark every Quiltwork strategy on generated boards.
 *   node patches/solver/bench.ts [boardsPerRow=12]
 * Prints a Markdown table: median and worst time, median nodes, solved share. */
import { generate } from '../src/engine.ts';
import type { Difficulty } from '../src/engine.ts';
import { solveBoard, STRATEGIES } from './index.ts';

const perRow = Number(process.argv[2] ?? 12);
const rows: [number, Difficulty, boolean][] = [[5, 'easy', false], [7, 'medium', false], [7, 'hard', true], [10, 'hard', false], [10, 'hard', true], [12, 'hard', true], [14, 'hard', false]];
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
console.log('| Board | Strategy | Median ms | Worst ms | Median nodes | Finished |');
console.log('| --- | --- | ---: | ---: | ---: | ---: |');
for (const [size, difficulty, freeform] of rows) {
  const boards = Array.from({ length: perRow }, (_, i) => generate({ rows: size, cols: size, size, difficulty, freeform, code: `BENCH-${size}${difficulty}${freeform}${i}` }));
  for (const s of STRATEGIES) {
    const ms: number[] = [], nodes: number[] = [];
    let ok = 0;
    for (const p of boards) {
      const r = solveBoard({ rows: p.rows, cols: p.cols, clues: p.clues }, { strategy: s, limit: 2, nodeLimit: 2_000_000 });
      ms.push(r.ms); nodes.push(r.nodes);
      if (!r.aborted && r.count === 1) ok++;
    }
    const label = `${size}×${size} ${difficulty}${freeform ? ' + bent' : ''}`;
    console.log(`| ${label} | ${s} | ${med(ms).toFixed(1)} | ${Math.max(...ms).toFixed(1)} | ${med(nodes)} | ${ok}/${boards.length} |`);
  }
}

/* Stress: count solutions (up to 1000) on boards whose clues show nothing,
 * so no strategy can prune early and the raw search speed shows. */
console.log('\n| Stress: count up to 1000 solutions, clues hidden | Strategy | Median ms | Median nodes | Solutions |');
console.log('| --- | --- | ---: | ---: | ---: |');
for (const size of [5, 6]) {
  const boards = Array.from({ length: Math.max(3, Math.floor(perRow / 2)) }, (_, i) => {
    const p = generate({ size, difficulty: 'easy', code: `STRESS-${size}-${i}` });
    return { rows: p.rows, cols: p.cols, clues: p.clues.map((c) => ({ ...c, showArea: false, showBadge: false })) };
  });
  for (const s of ['naive', 'mrv', 'dlx'] as const) {
    const ms: number[] = [], nodes: number[] = [], counts: number[] = [];
    for (const b of boards) {
      const r = solveBoard(b, { strategy: s, limit: 1000, nodeLimit: 3_000_000 });
      ms.push(r.ms); nodes.push(r.nodes); counts.push(r.count);
    }
    console.log(`| ${size}×${size} | ${s} | ${med(ms).toFixed(1)} | ${med(nodes)} | ${med(counts)} |`);
  }
}

/* Solve a Quiltwork board from the command line.
 *
 *   node patches/solver/cli.ts board.txt              # solve with Dancing Links
 *   node patches/solver/cli.ts board.txt --strategy logic
 *   node patches/solver/cli.ts board.txt --compare    # run every strategy
 *   cat board.txt | node patches/solver/cli.ts -      # read from stdin
 *
 * Board format: see format.ts (". 4s . 2w" style rows). */
import { readFileSync } from 'node:fs';
import { parseBoard, formatBoard, formatSolution, solveBoard, STRATEGIES } from './index.ts';
import type { Strategy } from './index.ts';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: node patches/solver/cli.ts <board.txt | -> [--strategy naive|mrv|dlx|logic] [--compare]');
  process.exit(2);
}
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const text = readFileSync(file === '-' ? 0 : file, 'utf8');
const board = parseBoard(text);
const strategies: Strategy[] = args.includes('--compare') ? [...STRATEGIES] : [(flag('strategy') as Strategy) ?? 'dlx'];

console.log(`Board ${board.rows}x${board.cols}, ${board.clues.length} clues\n${formatBoard(board)}\n`);
let shown = false;
for (const s of strategies) {
  if (!STRATEGIES.includes(s)) { console.error(`Unknown strategy "${s}"`); process.exit(2); }
  const r = solveBoard(board, { strategy: s, limit: 2 });
  const verdict = r.aborted ? 'gave up (node budget)' : r.count === 0 ? 'no solution' : r.count === 1 ? 'unique solution' : 'more than one solution';
  console.log(`${s.padEnd(6)} ${verdict.padEnd(22)} ${r.ms.toFixed(1).padStart(8)} ms  ${String(r.nodes).padStart(9)} nodes`);
  if (r.solution && !shown) { console.log(`\n${formatSolution(board, r.solution)}\n`); shown = true; }
}
process.exitCode = shown ? 0 : 1;

/* Solve a Twine board from the command line.
 *
 *   node sumbreak/solver/cli.ts board.txt               # the game's solver
 *   node sumbreak/solver/cli.ts board.txt --strategy memo
 *   node sumbreak/solver/cli.ts board.txt --compare     # run every strategy
 *   cat board.txt | node sumbreak/solver/cli.ts -
 *
 * Board format: see format.ts ("2 2 4" style rows, "+3", "x2", "."). */
import { readFileSync } from 'node:fs';
import { parseBoard, formatBoard, formatMoves, solveBoard, STRATEGIES } from './index.ts';
import type { Strategy } from './index.ts';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: node sumbreak/solver/cli.ts <board.txt | -> [--strategy brute|memo|pruned|canonical] [--compare]');
  process.exit(2);
}
const flag = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const board = parseBoard(readFileSync(file === '-' ? 0 : file, 'utf8'));
const strategies: Strategy[] = args.includes('--compare') ? [...STRATEGIES] : [(flag('strategy') as Strategy) ?? 'canonical'];

console.log(`Board ${board.n}x${board.n}\n${formatBoard(board)}\n`);
let shown = false;
for (const s of strategies) {
  if (!STRATEGIES.includes(s)) { console.error(`Unknown strategy "${s}"`); process.exit(2); }
  const r = solveBoard(board, { strategy: s });
  const verdict = r.aborted ? 'gave up (node budget)' : r.solvable ? 'solvable' : 'cannot be finished';
  console.log(`${s.padEnd(9)} ${verdict.padEnd(22)} ${r.ms.toFixed(1).padStart(9)} ms  ${String(r.nodes).padStart(9)} nodes`);
  if (r.moves && !shown) { console.log(`\n${formatMoves(board, r.moves)}\n`); shown = true; }
}
process.exitCode = shown ? 0 : 1;

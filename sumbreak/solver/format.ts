/* ==========================================================================
   Twine board text format: type in any board, from this site or any other
   version of the game.

   One line per row, cells separated by spaces. Lines starting with # are
   comments. The board must be square (3x3 to 8x8).

       .      an empty square
       16     a number tile
       +3     a wildcard that adds 3
       x2     a wildcard that multiplies by 2  (×2 also works)

   Example:
       2  2  4
       8  4  4
       8  16 16
   ========================================================================== */
import { applyMove, plus, times, tileLabel } from '../src/engine.ts';
import type { Move } from '../src/engine.ts';

export interface Board { n: number; cells: number[] }

export function parseBoard(text: string): Board {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  const grid = lines.map((l) => l.split(/\s+/));
  const n = grid.length;
  if (n < 2 || n > 8) throw new Error(`Boards are 2x2 to 8x8 (got ${n} rows)`);
  const cells: number[] = [];
  grid.forEach((row, r) => {
    if (row.length !== n) throw new Error(`Row ${r + 1} has ${row.length} cells; the board must be ${n}x${n}`);
    row.forEach((tok, c) => {
      const t = tok.toLowerCase().replace('×', 'x');
      let v: number;
      if (t === '.') v = 0;
      else if (/^\d+$/.test(t) && Number(t) > 0) v = Number(t);
      else if (/^\+\d+$/.test(t) && Number(t.slice(1)) >= 1 && Number(t.slice(1)) < 100) v = plus(Number(t.slice(1)));
      else if (/^x\d+$/.test(t) && Number(t.slice(1)) >= 2 && Number(t.slice(1)) < 100) v = times(Number(t.slice(1)));
      else throw new Error(`Row ${r + 1}, column ${c + 1}: can't read "${tok}"`);
      cells.push(v);
    });
  });
  return { n, cells };
}

export function formatBoard(b: Board): string {
  const toks = b.cells.map((v) => (v === 0 ? '.' : tileLabel(v).replace('×', 'x')));
  const w = Math.max(...toks.map((t) => t.length));
  const out: string[] = [];
  for (let r = 0; r < b.n; r++) out.push(toks.slice(r * b.n, r * b.n + b.n).map((t) => t.padEnd(w)).join(' ').trimEnd());
  return out.join('\n');
}

/** "row 2, column 3 (4) → right into 4" style lines, one per move. */
export function formatMoves(b: Board, moves: readonly Move[]): string {
  let cells = b.cells.slice();
  const lines: string[] = [];
  moves.forEach(([s, d], k) => {
    const dir = d === s - b.n ? 'up' : d === s + b.n ? 'down' : d === s - 1 ? 'left' : 'right';
    const name = (v: number) => tileLabel(v).replace('×', 'x');
    lines.push(`${String(k + 1).padStart(2)}. ${name(cells[s])} at row ${Math.floor(s / b.n) + 1}, column ${(s % b.n) + 1} ${dir} into ${name(cells[d])}`);
    cells = applyMove(cells, [s, d]);
  });
  return lines.join('\n');
}

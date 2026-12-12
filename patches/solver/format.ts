/* ==========================================================================
   Quiltwork board text format: type in any board, from this site or any
   other version of the game.

   One line per row, cells separated by spaces. Lines starting with # are
   comments.

       .     an empty square
       6     a clue showing only its area
       6w    area + shape:  s = square, t = tall, w = wide, a = any shape
       w     a clue showing only its shape
       ?     a clue that shows nothing

   Example (5x5):
       .  4s .  .  2w
       .  .  .  .  .
       6t .  3  .  .
       .  .  .  ?  .
       .  4w .  .  6a
   ========================================================================== */
import type { Badge, Clue, Patch } from '../src/engine.ts';

export interface Board { rows: number; cols: number; clues: Clue[] }

const SHAPES: Record<string, Badge> = { s: 'square', t: 'tall', w: 'wide', a: 'free', f: 'free' };
const LETTER: Record<Badge, string> = { square: 's', tall: 't', wide: 'w', free: 'a' };

export function parseBoard(text: string): Board {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  if (!lines.length) throw new Error('Empty board');
  const grid = lines.map((l) => l.split(/\s+/));
  const cols = grid[0].length;
  const clues: Clue[] = [];
  grid.forEach((row, r) => {
    if (row.length !== cols) throw new Error(`Row ${r + 1} has ${row.length} cells, expected ${cols}`);
    row.forEach((tok, c) => {
      if (tok === '.') return;
      const m = tok.toLowerCase().match(/^(\d+)?([stwaf])?$|^\?$/);
      if (!m) throw new Error(`Row ${r + 1}, column ${c + 1}: can't read "${tok}"`);
      const area = m[1] ? Number(m[1]) : 0;
      const badge = m[2] ? SHAPES[m[2]] : 'square';
      if (m[1] && area < 1) throw new Error(`Row ${r + 1}, column ${c + 1}: area must be at least 1`);
      clues.push({ id: clues.length, r, c, area, badge, showArea: !!m[1], showBadge: !!m[2] });
    });
  });
  return { rows: grid.length, cols, clues };
}

export function formatBoard(b: Board): string {
  const cells: string[][] = Array.from({ length: b.rows }, () => new Array<string>(b.cols).fill('.'));
  for (const cl of b.clues) {
    const tok = `${cl.showArea ? cl.area : ''}${cl.showBadge ? LETTER[cl.badge] : ''}` || '?';
    cells[cl.r][cl.c] = tok;
  }
  const w = Math.max(...cells.flat().map((t) => t.length));
  return cells.map((row) => row.map((t) => t.padEnd(w)).join(' ').trimEnd()).join('\n');
}

/** A solution drawn as letters, one letter per patch (A = clue 0, ...). */
export function formatSolution(b: Board, solution: readonly Patch[]): string {
  const grid: string[][] = Array.from({ length: b.rows }, () => new Array<string>(b.cols).fill('?'));
  const letter = (k: number) => (k < 26 ? String.fromCharCode(65 + k) : String.fromCharCode(97 + ((k - 26) % 26)));
  for (const p of solution) for (const i of p.cells) grid[Math.floor(i / b.cols)][i % b.cols] = letter(p.clue);
  return grid.map((row) => row.join(' ')).join('\n');
}

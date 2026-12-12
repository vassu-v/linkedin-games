/* ==========================================================================
   QUILTWORK EDIT RULES: what happens when the player draws or resizes.
   --------------------------------------------------------------------------
   Pure functions (no DOM), shared by the app and the unit tests.

   Drawing (applyPatch)
     * The new cells must contain exactly ONE clue.
     * If that clue already has a patch, the new shape REPLACES it (this is
       how redrawing and resizing work).
     * Any other patch the new shape overlaps gives up the covered cells. If
       what remains is still a legal shape for it (a rectangle, or a connected
       shape for an any-shape clue) it is TRIMMED, otherwise it is REMOVED.

   Resizing (resizeRect)
     * Grab a patch by an edge and drag: that edge follows the pointer, the
       opposite edge stays put, so the patch grows or shrinks live.
     * Grab a corner: both of its edges move.
     * Grab a 1-wide side: it can extend either way along that axis.
     * Grab an interior square: the nearest edges move by the distance dragged.
   ========================================================================== */
import { bbox, isConnected, isRectangle } from './engine.ts';
import type { Clue, Patch } from './engine.ts';

export interface EditContext {
  cols: number;
  clues: readonly Clue[];
  /** cell -> clue id, -1 when the cell has no clue */
  clueAt: ArrayLike<number>;
}

export type EditResult =
  | {
      ok: true;
      /** The full patch list after the edit (new patch last). */
      patches: Patch[];
      placed: Patch;
      /** Index (in the old list) of the patch this one replaced, or -1. */
      replaced: number;
      /** Old indices of patches that were trimmed / removed. */
      trimmed: number[];
      removed: number[];
      /** True when the result is identical to the board before. */
      unchanged: boolean;
    }
  | { ok: false; reason: string };

const sortCells = (cells: Iterable<number>) => [...cells].sort((a, b) => a - b);
const sameCells = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Can `cells` stand on its own as a patch for this clue (shape only)? */
export function legalShape(cells: readonly number[], clue: Clue, cols: number): boolean {
  if (!cells.length) return false;
  return clue.showBadge && clue.badge === 'free' ? isConnected(cells, cols) : isRectangle(cells, cols);
}

export function applyPatch(ctx: EditContext, patches: readonly Patch[], cells: readonly number[]): EditResult {
  const inside = new Set(cells);
  const clueIds: number[] = [];
  for (const i of inside) if (ctx.clueAt[i] >= 0) clueIds.push(ctx.clueAt[i]);
  if (clueIds.length === 0) return { ok: false, reason: 'Every patch needs a clue.' };
  if (clueIds.length > 1) return { ok: false, reason: 'Only one clue per patch.' };

  const clue = clueIds[0];
  const placed: Patch = { clue, cells: sortCells(inside) };
  const replaced = patches.findIndex((p) => p.clue === clue);
  const trimmed: number[] = [], removed: number[] = [];
  const next: Patch[] = [];

  patches.forEach((p, i) => {
    if (i === replaced) return;
    if (!p.cells.some((c) => inside.has(c))) { next.push(p); return; }
    const rest = p.cells.filter((c) => !inside.has(c));
    const owner = ctx.clues[p.clue];
    if (owner && legalShape(rest, owner, ctx.cols)) { trimmed.push(i); next.push({ clue: p.clue, cells: rest }); }
    else removed.push(i);
  });
  next.push(placed);

  const unchanged = replaced >= 0 && !trimmed.length && !removed.length && sameCells(patches[replaced].cells, placed.cells);
  return { ok: true, patches: next, placed, replaced, trimmed, removed, unchanged };
}

/** The rectangle a resize produces when `grab` (a cell of the patch) is
 *  dragged to `cur`. Works for growing and shrinking. */
export function resizeRect(patchCells: readonly number[], grab: number, cur: number, cols: number, rows = Infinity): number[] {
  const b = bbox(patchCells, cols);
  type Axis = { lo: number; hi: number; g: number; c: number; max: number };
  const rowAxis: Axis = { lo: b.r0, hi: b.r1, g: (grab / cols) | 0, c: (cur / cols) | 0, max: rows - 1 };
  const colAxis: Axis = { lo: b.c0, hi: b.c1, g: grab % cols, c: cur % cols, max: cols - 1 };
  const onEdge = (a: Axis) => a.lo === a.hi || a.g === a.lo || a.g === a.hi;

  const span = (a: Axis, free: boolean): [number, number] => {
    if (!free) return [a.lo, a.hi];
    if (a.lo === a.hi) return [Math.min(a.lo, a.c), Math.max(a.lo, a.c)];   // 1-wide: grow either way
    // The edge nearest the grab follows the pointer by the distance dragged;
    // the opposite edge is the anchor. (On an edge cell that edge = the pointer.)
    const nearLo = a.g - a.lo <= a.hi - a.g;
    const anchor = nearLo ? a.hi : a.lo;
    const moved = Math.max(0, Math.min(a.max, (nearLo ? a.lo : a.hi) + (a.c - a.g)));
    return [Math.min(anchor, moved), Math.max(anchor, moved)];
  };

  const interior = !onEdge(rowAxis) && !onEdge(colAxis);
  const [r0, r1] = span(rowAxis, interior || onEdge(rowAxis));
  const [c0, c1] = span(colAxis, interior || onEdge(colAxis));
  const out: number[] = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * cols + c);
  return out;
}

/** Which edges of its patch a cell sits on (for resize cursors). */
export function edgesOf(cell: number, patchCells: readonly number[], cols: number): { n: boolean; s: boolean; w: boolean; e: boolean } {
  const b = bbox(patchCells, cols);
  const r = (cell / cols) | 0, c = cell % cols;
  return { n: r === b.r0, s: r === b.r1, w: c === b.c0, e: c === b.c1 };
}

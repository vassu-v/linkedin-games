/* ==========================================================================
   QUILTWORK APP: rendering, input, timer, hints, solve, persistence
   ========================================================================== */
import * as E from './engine.ts';
import { setupPWA } from '../../shared/pwa.ts';
import { setupModals } from '../../shared/modal.ts';
import { announce } from '../../shared/announce.ts';
import * as L from './logic.ts';
import { applyPatch, edgesOf, resizeRect } from './edit.ts';
import { PALETTE } from './palette.ts';
import { makeGenerator } from '../../shared/generate.ts';

/** generate() runs in a module worker (worker.js), or here if workers fail. */
const generator = makeGenerator<Parameters<typeof E.generate>[0], Puzzle>('worker.js', E.generate);
let loadSeq = 0;                 // the latest board asked for wins
let generating = false;          // no drawing on the old board while a new one is stitched
import type { EditResult } from './edit.ts';
import type { Clue, Difficulty, Patch, Puzzle } from './engine.ts';
import type { Step } from './logic.ts';

/* ------------------------------------------------------------ helpers -- */
const $ = <T extends HTMLElement = HTMLElement>(s: string): T => {
  const el = document.querySelector<T>(s);
  if (!el) throw new Error(`Missing element ${s}`);
  return el;
};
const $$ = <T extends HTMLElement = HTMLElement>(s: string): T[] => Array.from(document.querySelectorAll<T>(s));
const sortCells = (cells: readonly number[]) => cells.slice().sort((a, b) => a - b);
const cellKey = (cells: readonly number[]) => sortCells(cells).join(',');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const DIFF_LABEL: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const DIFF_NOTE: Record<Difficulty, string> = {
  easy: 'Every clue shows its size and shape.',
  medium: 'Some clues hide their size or their shape.',
  hard: 'Clues hide more, and some hide everything.',
};
const GLYPHS: Record<Clue['badge'], string> = {
  square: '<svg class="glyph" viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" rx="2.2"/></svg>',
  tall: '<svg class="glyph" viewBox="0 0 16 16"><rect x="4.5" y="1" width="7" height="14" rx="2"/></svg>',
  wide: '<svg class="glyph" viewBox="0 0 16 16"><rect x="1" y="4.5" width="14" height="7" rx="2"/></svg>',
  free: '<svg class="glyph" viewBox="0 0 16 16"><path d="M3.2 1.5h3.6a1.7 1.7 0 0 1 1.7 1.7v4.3h4.3a1.7 1.7 0 0 1 1.7 1.7v3.6a1.7 1.7 0 0 1-1.7 1.7H3.2a1.7 1.7 0 0 1-1.7-1.7V3.2a1.7 1.7 0 0 1 1.7-1.7z"/></svg>',
};

/* ------------------------------------------------------------ storage -- */
const store = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem(k); return v == null ? d : (JSON.parse(v) as T); } catch { return d; }
  },
  set(k: string, v: unknown): void {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ }
  },
};

interface Settings {
  size: number; difficulty: Difficulty; freeform: boolean;
  showTimer: boolean; hardcore: boolean; sound: boolean; seenHelp: boolean;
}
interface Stats { solved: number; totalMs: number; noHint: number; best: Record<string, number>; solvedSeeds: string[] }
interface Progress { code: string; patches: Patch[]; elapsed: number; hints: number; solved: boolean; autoSolved: boolean }
/** 'snapshot' restores the whole board (Clear, overlaps, resizes). */
type UndoAction = { type: 'add' | 'remove'; patch: Patch } | { type: 'snapshot'; patches: Patch[] };
interface Hint { cells: number[]; bad: boolean; clue?: number }
interface Drag {
  id: number; start: number; cur: number; moved: boolean;
  /** rect: draw a new rectangle · paint: draw an any-shape patch · resize: drag a patch's edge */
  mode: 'rect' | 'paint' | 'resize';
  path: number[];
  /** resize: index of the patch being resized; paint: index of the patch being repainted (or -1) */
  target: number;
}

const EMPTY_STATS: Stats = { solved: 0, totalMs: 0, noHint: 0, best: {}, solvedSeeds: [] };
const settings: Settings = {
  size: 7, difficulty: 'medium', freeform: false, showTimer: true, hardcore: false, sound: true, seenHelp: false,
  ...store.get<Partial<Settings>>('qw-settings', {}),
};
const saveSettings = () => store.set('qw-settings', settings);

/* -------------------------------------------------------------- state -- */
let P!: Puzzle;                        // current puzzle
let N = 0;
let clueAt = new Int32Array(0);        // cell -> clue id or -1
let owner = new Int32Array(0);         // cell -> index in state.patches or -1
const state = {
  patches: [] as Patch[],
  undo: [] as UndoAction[],
  elapsed: 0,                          // ms accumulated
  startedAt: null as number | null,    // performance.now() while running
  started: false,
  solved: false,
  hints: 0,
  hint: null as Hint | null,
  autoSolved: false,                   // finished by the Solve button (no stats)
};
let drag: Drag | null = null;
let solving: { skip: boolean } | null = null;
let solveArmed: ReturnType<typeof setTimeout> | null = null;
let timerHandle: ReturnType<typeof setInterval> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

/* ---------------------------------------------------------- elements -- */
const board = $('#board');
const preview = $('#preview');
const previewLabel = $('#preview-label');
let cellEls: HTMLElement[] = [];

/* ============================================================ PUZZLE -- */
function loadPuzzle(code: string, opts: { restore?: boolean } = {}): boolean {
  const parsed = E.parseCode(code, settings);
  if (!parsed) return false;
  cancelSolve();
  settings.size = parsed.size;
  settings.difficulty = parsed.difficulty;
  settings.freeform = parsed.freeform;
  saveSettings();
  const seq = ++loadSeq;
  const stitching = $('#stitching');
  stitching.hidden = false;
  generating = true;
  void generator.generate(parsed).then((p) => {
    if (seq !== loadSeq) return;
    generating = false;
    stitching.hidden = true;
    applyPuzzle(p, opts);
  }, (err: unknown) => {
    if (seq !== loadSeq) return;
    generating = false;
    stitching.hidden = true;
    toast(`Could not make that board: ${err instanceof Error ? err.message : String(err)}`);
  });
  return true;
}

function applyPuzzle(p: Puzzle, opts: { restore?: boolean }): void {
  P = p;
  N = P.rows * P.cols;
  clueAt = new Int32Array(N).fill(-1);
  for (const c of P.clues) clueAt[c.r * P.cols + c.c] = c.id;

  Object.assign(state, {
    patches: [], undo: [], elapsed: 0, startedAt: null, started: false, solved: false, hints: 0, hint: null, autoSolved: false,
  });

  // Restore saved progress for this exact board.
  const saved = opts.restore ? store.get<Progress | null>('qw-progress', null) : null;
  if (saved && saved.code === P.seed) {
    state.patches = (saved.patches ?? []).filter((p) => p.cells?.length);
    state.elapsed = saved.elapsed || 0;
    state.hints = saved.hints || 0;
    state.solved = !!saved.solved;
    state.autoSolved = !!saved.autoSolved;
    state.started = state.elapsed > 0 || state.patches.length > 0;
  }

  try { history.replaceState(null, '', `#${P.seed}`); } catch { /* file:// in some browsers */ }
  buildBoard();
  render();
  syncChrome();
  tickTimer();
  if (state.started && !state.solved) startClock();
  if (state.solved) { board.classList.add('won'); $('#timer-wrap').classList.add('done'); }
  save();
}

function newPuzzle(code?: string): void {
  closeModals();
  loadPuzzle(code ?? E.makeCode(settings, E.randomToken()));
}

/* ============================================================= BOARD -- */
function buildBoard(): void {
  document.documentElement.style.setProperty('--rows', String(P.rows));
  document.documentElement.style.setProperty('--cols', String(P.cols));
  board.dataset.rows = String(P.rows);
  board.dataset.cols = String(P.cols);
  board.classList.remove('won');
  $('#timer-wrap').classList.remove('done');
  board.innerHTML = '';
  cellEls = [];
  const frag = document.createDocumentFragment();
  let row: HTMLElement | null = null;   // role="row" wrappers (display: contents) for screen readers
  for (let i = 0; i < N; i++) {
    const r = (i / P.cols) | 0, c = i % P.cols;
    if (c === 0) { row = document.createElement('div'); row.className = 'row'; row.setAttribute('role', 'row'); frag.appendChild(row); }
    const el = document.createElement('div');
    el.className = 'cell';
    Object.assign(el.dataset, { i: String(i), r: String(r), c: String(c) });
    el.setAttribute('role', 'gridcell');
    if (c === P.cols - 1) el.dataset.cLast = '';
    if (r === P.rows - 1) el.dataset.rLast = '';
    el.style.setProperty('--d', String(r + c));
    el.innerHTML = '<div class="fill"></div><div class="stitch"></div>' +
      '<i class="notch tl"></i><i class="notch tr"></i><i class="notch bl"></i><i class="notch br"></i>';
    const id = clueAt[i];
    if (id >= 0) {
      const cl = P.clues[id];
      el.dataset.clue = String(id);
      el.appendChild(clueChip(cl));
      el.setAttribute('aria-label', clueLabel(cl));
    }
    cellEls.push(el);
    row!.appendChild(el);
  }
  board.appendChild(frag);
}

function clueChip(cl: Clue): HTMLElement {
  const chip = document.createElement('span');
  chip.className = 'clue';
  const num = cl.showArea ? `<span class="num">${cl.area}</span>` : '';
  const glyph = cl.showBadge ? GLYPHS[cl.badge] : '';
  if (!num && !glyph) { chip.classList.add('unknown'); chip.innerHTML = '<span class="num">?</span>'; }
  else { chip.innerHTML = num + glyph; if (!num) chip.classList.add('only-glyph'); }
  return chip;
}
function clueLabel(cl: Clue): string {
  const parts: string[] = [];
  if (cl.showArea) parts.push(`${cl.area} squares`);
  if (cl.showBadge) parts.push({ square: 'square', tall: 'tall', wide: 'wide', free: 'any shape' }[cl.badge]);
  return `Clue: ${parts.join(', ') || 'unknown'}`;
}

const patchOk = (p: Patch) => E.satisfiesVisible(p.cells, P.clues[p.clue], P.cols);

/** Recompute ownership and repaint every cell (≤100 cells: cheap). */
function render(popPatch?: Patch): void {
  owner = new Int32Array(N).fill(-1);
  state.patches.forEach((p, pi) => p.cells.forEach((i) => (owner[i] = pi)));
  const C = P.cols;
  const same = (i: number, j: number) => j >= 0 && j < N && owner[j] === owner[i];
  for (let i = 0; i < N; i++) {
    const el = cellEls[i];
    const pi = owner[i];
    const r = (i / C) | 0, c = i % C;
    const cls = ['cell'];
    if (pi >= 0) {
      const p = state.patches[pi];
      const [fill, stitch] = PALETTE[P.colors[p.clue] % PALETTE.length];
      el.style.setProperty('--pc', fill);
      el.style.setProperty('--ps', stitch);
      cls.push('in-patch');
      const t = r > 0 && same(i, i - C), b = r < P.rows - 1 && same(i, i + C);
      const l = c > 0 && same(i, i - 1), rr = c < C - 1 && same(i, i + 1);
      if (t) cls.push('jt');
      if (b) cls.push('jb');
      if (l) cls.push('jl');
      if (rr) cls.push('jr');
      if (t && l && !same(i, i - C - 1)) cls.push('ntl');
      if (t && rr && !same(i, i - C + 1)) cls.push('ntr');
      if (b && l && !same(i, i + C - 1)) cls.push('nbl');
      if (b && rr && !same(i, i + C + 1)) cls.push('nbr');
      if (!patchOk(p)) cls.push('warn');
      if (popPatch === p) cls.push('pop');
      if (E.isRectangle(p.cells, C)) {
        const ed = edgesOf(i, p.cells, C);
        if (ed.n) cls.push('e-n');
        if (ed.s) cls.push('e-s');
        if (ed.w) cls.push('e-w');
        if (ed.e) cls.push('e-e');
      }
      el.dataset.patch = String(p.clue);
    } else {
      delete el.dataset.patch;
    }
    const clue = clueAt[i] >= 0 ? clueLabel(P.clues[clueAt[i]]) : 'Empty square';
    el.setAttribute('aria-label', pi >= 0
      ? `${clue}, in a patch of ${state.patches[pi].cells.length} squares${patchOk(state.patches[pi]) ? '' : ' that breaks its clue'}`
      : clue);
    const hc = state.hint?.cells;
    if (hc?.includes(i)) {
      cls.push(state.hint!.bad ? 'hint-bad' : 'hint');
      if (r > 0 && hc.includes(i - C)) cls.push('hjt');
      if (r < P.rows - 1 && hc.includes(i + C)) cls.push('hjb');
      if (c > 0 && hc.includes(i - 1)) cls.push('hjl');
      if (c < C - 1 && hc.includes(i + 1)) cls.push('hjr');
    }
    el.className = cls.join(' ');
  }
  $('#progress').textContent = state.autoSolved
    ? `Solved by the solver: all ${P.clues.length} patches`
    : state.solved ? `All ${P.clues.length} patches stitched`
    : `${state.patches.length} of ${P.clues.length} patches placed`;
  const busy = !!solving;
  $<HTMLButtonElement>('#btn-undo').disabled = !state.undo.length || state.solved || busy;
  $<HTMLButtonElement>('#btn-reset').disabled = !state.patches.length || state.solved || busy;
  $<HTMLButtonElement>('#btn-hint').disabled = state.solved || busy;
  $<HTMLButtonElement>('#btn-solve').disabled = state.solved && !busy;
}

/* ============================================================= INPUT -- */
function cellFromPoint(x: number, y: number, clamp: boolean): number {
  const rect = board.getBoundingClientRect();
  let c = Math.floor(((x - rect.left) / rect.width) * P.cols);
  let r = Math.floor(((y - rect.top) / rect.height) * P.rows);
  if (clamp) { c = Math.max(0, Math.min(P.cols - 1, c)); r = Math.max(0, Math.min(P.rows - 1, r)); }
  else if (c < 0 || r < 0 || c >= P.cols || r >= P.rows) return -1;
  return r * P.cols + c;
}

board.addEventListener('pointerdown', (e) => {
  if (generating || state.solved || solving || drag || e.button > 0) return;
  const cell = cellFromPoint(e.clientX, e.clientY, false);
  if (cell < 0) return;
  e.preventDefault();
  audio.unlock();
  try { board.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
  const id = clueAt[cell];
  const isFreeClue = id >= 0 && P.clues[id].showBadge && P.clues[id].badge === 'free';
  const pi = owner[cell];
  let mode: Drag['mode'] = 'rect';
  if (isFreeClue && (pi < 0 || state.patches[pi].clue === id)) mode = 'paint';        // (re)paint an any-shape patch
  else if (pi >= 0 && E.isRectangle(state.patches[pi].cells, P.cols)) mode = 'resize'; // grab a patch to resize it
  drag = { id: e.pointerId, start: cell, cur: cell, moved: false, mode, path: [cell], target: pi };
  clearHint();
  if (!state.started) { state.started = true; startClock(); }
  updatePreview();
});

board.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const cell = cellFromPoint(e.clientX, e.clientY, drag.mode !== 'paint');
  if (cell < 0 || cell === drag.cur) return;
  drag.moved = true;
  if (drag.mode === 'paint') paintTo(drag, cell);
  else drag.cur = cell;
  updatePreview();
});

function endDrag(e: PointerEvent, cancelled: boolean): void {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  hidePreview();
  if (cancelled) { render(); return; }
  if (!d.moved) {
    // A tap: remove the patch under the finger.
    if (owner[d.start] >= 0) removePatch(owner[d.start]);
    else render();
    return;
  }
  const res = evaluate(d);
  if (!res.ok) { reject(res.reason); render(); return; }
  if (res.unchanged) { render(); return; }
  commitEdit(res);
}
board.addEventListener('pointerup', (e) => endDrag(e, false));
board.addEventListener('pointercancel', (e) => endDrag(e, true));
board.addEventListener('lostpointercapture', (e) => { if (drag && e.pointerId === drag.id) endDrag(e, false); });
board.addEventListener('contextmenu', (e) => e.preventDefault());

/** Freeform painting: drag through cells to add them. Moving back over the
 *  shape never erases (so T and plus shapes can be painted); the shape stops
 *  growing at the clue's size. Mistakes: tap the patch to remove it. */
function paintTo(d: Drag, target: number): void {
  const C = P.cols;
  const cl = P.clues[clueAt[d.start]];
  const cap = cl.showArea ? cl.area : Infinity;
  let guard = 0;
  while (d.cur !== target && guard++ < 64) {
    const cr = (d.cur / C) | 0, cc = d.cur % C, tr = (target / C) | 0, tc = target % C;
    const step = Math.abs(tr - cr) >= Math.abs(tc - cc) ? d.cur + Math.sign(tr - cr) * C : d.cur + Math.sign(tc - cc);
    d.cur = step;
    const taken = owner[step] >= 0 && owner[step] !== d.target;          // another patch's square
    if (d.path.includes(step) || d.path.length >= cap || taken) continue;
    const touches = d.path.some((q) => q === step - C || q === step + C ||
      (q === step - 1 && step % C !== 0) || (q === step + 1 && q % C !== 0));
    if (touches) d.path.push(step);
  }
}

function dragCells(d: Drag): number[] {
  if (d.mode === 'paint') return d.path.slice();
  if (d.mode === 'resize') return resizeRect(state.patches[d.target].cells, d.start, d.cur, P.cols, P.rows);
  const C = P.cols;
  const r0 = Math.min((d.start / C) | 0, (d.cur / C) | 0), r1 = Math.max((d.start / C) | 0, (d.cur / C) | 0);
  const c0 = Math.min(d.start % C, d.cur % C), c1 = Math.max(d.start % C, d.cur % C);
  const out: number[] = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * C + c);
  return out;
}

/** What releasing the current drag would do (see edit.ts for the rules). */
function evaluate(d: Drag): EditResult {
  const cells = dragCells(d);
  if (d.mode === 'resize') {
    const mine = state.patches[d.target].clue;
    const own = P.clues[mine];
    if (!cells.includes(own.r * P.cols + own.c)) return { ok: false, reason: 'A patch has to keep its clue.' };
  }
  return applyPatch({ cols: P.cols, clues: P.clues, clueAt }, state.patches, cells);
}

function updatePreview(): void {
  if (!drag) return;
  const cells = dragCells(drag);
  const v = evaluate(drag);
  const C = P.cols;
  for (const el of cellEls) el.classList.remove('paint', 'paint-bad', 'affected');
  const matched = v.ok && E.satisfiesVisible(cells, P.clues[v.placed.clue], C);
  // Fade the patches this edit will replace, trim or lift, so the new shape reads clearly.
  if (v.ok) {
    for (const k of [v.replaced, ...v.trimmed, ...v.removed]) {
      if (k >= 0) for (const i of state.patches[k].cells) cellEls[i].classList.add('affected');
    }
  }
  const b = E.bbox(cells, C);
  let label: string;
  if (drag.mode === 'paint') {
    for (const i of cells) { cellEls[i].classList.add('paint'); if (!v.ok) cellEls[i].classList.add('paint-bad'); }
    const cl = P.clues[clueAt[drag.start]];
    label = cl.showArea ? `${cells.length} / ${cl.area}` : `${cells.length}`;
  } else {
    label = `${b.w} × ${b.h} = ${b.w * b.h}`;
  }
  const rect = board.getBoundingClientRect();
  const cw = rect.width / P.cols, ch = rect.height / P.rows;
  preview.hidden = false;
  preview.classList.toggle('bad', !v.ok);
  preview.classList.toggle('paint-mode', drag.mode === 'paint');
  preview.classList.toggle('resize-mode', drag.mode === 'resize');
  preview.style.left = `${board.offsetLeft + b.c0 * cw}px`;
  preview.style.top = `${board.offsetTop + b.r0 * ch}px`;
  preview.style.width = `${b.w * cw}px`;
  preview.style.height = `${b.h * ch}px`;
  previewLabel.innerHTML = label + (matched ? '<span class="ok">✓</span>' : '');
  previewLabel.classList.toggle('below', b.r0 === 0);
}
function hidePreview(): void {
  preview.hidden = true;
  for (const el of cellEls) el.classList.remove('paint', 'paint-bad', 'affected');
}

function reject(msg: string): void {
  board.classList.remove('shake');
  void board.offsetWidth;                 // restart the animation
  board.classList.add('shake');
  audio.play('bad');
  try { navigator.vibrate?.(30); } catch { /* ignore */ }
  toast(msg);
}

/* =========================================================== ACTIONS -- */
/** Apply a drawn / resized / repainted patch. A plain new patch is a cheap
 *  'add' undo step; anything that changed other patches is one snapshot. */
function commitEdit(res: Extract<EditResult, { ok: true }>): void {
  const simple = res.replaced < 0 && !res.trimmed.length && !res.removed.length;
  state.undo.push(simple ? { type: 'add', patch: res.placed } : { type: 'snapshot', patches: state.patches.slice() });
  state.patches = res.patches;
  render(res.placed);
  const box = E.bbox(res.placed.cells, P.cols);
  announce(`Patch of ${res.placed.cells.length} squares, ${box.h} by ${box.w}${patchOk(res.placed) ? '' : ', which breaks its clue'}. ${state.patches.length} of ${P.clues.length} patches placed.`);
  audio.play(patchOk(res.placed) ? 'place' : 'placeWarn');
  if (res.removed.length) toast(res.removed.length === 1 ? 'A patch it covered was lifted off.' : `${res.removed.length} patches it covered were lifted off.`);
  save();
  checkWin();
}
function removePatch(pi: number): void {
  const [p] = state.patches.splice(pi, 1);
  state.undo.push({ type: 'remove', patch: p });
  clearHint();
  render();
  announce(`Patch removed. ${state.patches.length} of ${P.clues.length} patches placed.`);
  audio.play('remove');
  save();
}
function undo(): void {
  if (solving) return;
  const a = state.undo.pop();
  if (!a || state.solved) return;
  if (a.type === 'snapshot') state.patches = a.patches.slice();
  else if (a.type === 'add') state.patches = state.patches.filter((p) => p !== a.patch);
  else state.patches.push(a.patch);
  clearHint();
  render();
  audio.play('remove');
  save();
}
function reset(): void {
  if (!state.patches.length || state.solved) return;
  state.undo.push({ type: 'snapshot', patches: state.patches.slice() });
  state.patches = [];
  clearHint();
  render();
  audio.play('remove');
  save();
  toast('Board cleared. Undo brings it back.');
}

function wrongPatches(): Patch[] {
  const truth = new Map(P.solution.map((s) => [s.clue, cellKey(s.cells)]));
  return state.patches.filter((p) => truth.get(p.clue) !== cellKey(p.cells));
}

/** Hint: point at a wrong patch first, otherwise explain the next forced patch. */
function hint(): void {
  if (state.solved || settings.hardcore) return;
  const wrong = wrongPatches()[0];
  state.hints++;
  if (!state.started) { state.started = true; startClock(); }
  if (wrong) {
    state.hint = { cells: wrong.cells.slice(), bad: true };
    toast('This patch isn’t part of the solution.');
  } else {
    const step = L.nextStep(P.rows, P.cols, P.clues, state.patches);
    if (step) {
      state.hint = { cells: step.cells.slice(), bad: false, clue: step.clue };
      showReason(`${escapeHtml(L.explain(step, P))} Draw over the glow.`);
    } else {
      const done = new Set(state.patches.map((p) => p.clue));
      const todo = P.solution.filter((x) => !done.has(x.clue)).sort((a, b) => a.cells.length - b.cells.length);
      if (!todo.length) return;
      state.hint = { cells: todo[0].cells.slice(), bad: false, clue: todo[0].clue };
      toast('Here’s one patch. Draw over the glow.');
    }
  }
  audio.play('hint');
  render();
  save();
}
function clearHint(): void {
  state.hint = null;
  if (!solving) hideReason();
}
function showReason(html: string): void { $('#reason-text').innerHTML = html; $('#reason').hidden = false; }
function hideReason(): void { $('#reason').hidden = true; }
const escapeHtml = (t: string) => t.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch as '&' | '<' | '>']);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ============================================================= SOLVE -- */
/** Tap once to arm, again to run. While it runs the button skips to the end. */
async function solveBoard(): Promise<void> {
  if (solving) { solving.skip = true; return; }
  if (state.solved || settings.hardcore) return;
  if (!solveArmed) {
    $('#btn-solve').classList.add('armed');
    $('#solve-label').textContent = 'Sure?';
    solveArmed = setTimeout(disarmSolve, 2600);
    toast('Tap again to let the solver finish this board.');
    return;
  }
  disarmSolve();
  hideToast();                                   // the "tap again" prompt has done its job
  const run = (solving = { skip: false });
  stopClock();
  state.hint = null;
  $('#solve-label').textContent = 'Skip';
  board.classList.add('solving');

  // 1. Lift any patches that are not part of the solution.
  const wrong = wrongPatches();
  if (wrong.length) {
    showReason(`Lifting ${wrong.length} patch${wrong.length > 1 ? 'es that don’t' : ' that doesn’t'} belong.`);
    state.hint = { cells: wrong.flatMap((p) => p.cells), bad: true };
    render();
    if (!run.skip) await sleep(700);
    if (solving !== run) return;
    state.patches = state.patches.filter((p) => !wrong.includes(p));
    state.hint = null;
    render();
    audio.play('remove');
  }

  // 2. Let the logic solver finish from here, one explained step at a time.
  const res = L.logicalSolve(P.rows, P.cols, P.clues, { given: state.patches });
  const steps: Step[] = res.solved ? res.steps
    : P.solution.filter((x) => !state.patches.some((p) => p.clue === x.clue)).map((x) => ({ ...x, rule: 'given' as const }));
  for (let k = 0; k < steps.length; k++) {
    if (solving !== run) return;                 // a new puzzle replaced this one
    const st = steps[k];
    if (!run.skip) {
      state.hint = { cells: st.cells.slice(), bad: false };
      showReason(`<span class="step-no">${k + 1}/${steps.length}</span>${escapeHtml(L.explain(st, P))}`);
      render();
      await sleep(650);
      if (solving !== run) return;
    }
    const p: Patch = { clue: st.clue, cells: sortCells(st.cells) };
    state.patches.push(p);
    state.hint = null;
    if (!run.skip) { render(p); audio.play('place'); await sleep(200); }
  }

  // 3. Done: lock the board, no stats for a solver finish.
  solving = null;
  Object.assign(state, { solved: true, autoSolved: true, undo: [] });
  $('#solve-label').textContent = 'Solve';
  board.classList.remove('solving');
  board.classList.add('won');
  render();
  showReason(`Solved in ${plural(steps.length, 'step')}. This board needs <b>${res.rating ?? 'Fiendish'}</b> logic.`);
  audio.play('win');
  save();
}
function disarmSolve(): void {
  if (solveArmed) clearTimeout(solveArmed);
  solveArmed = null;
  $('#btn-solve').classList.remove('armed');
  if (!solving) $('#solve-label').textContent = 'Solve';
}
function cancelSolve(): void {
  solving = null;
  disarmSolve();
  board.classList.remove('solving');
  hideReason();
}

/* =============================================================== WIN -- */
function checkWin(): void {
  for (let i = 0; i < N; i++) if (owner[i] < 0) return;
  if (state.patches.length !== P.clues.length || !state.patches.every(patchOk)) return;
  win();
}

function win(): void {
  stopClock();
  state.solved = true;
  state.hint = null;
  const ms = state.elapsed;
  const rec = recordStats(ms);
  save();
  render();
  board.classList.add('won');
  $('#timer-wrap').classList.add('done');
  audio.play('win');
  setTimeout(confetti, 250);
  setTimeout(() => showWin(ms, rec), 850);
}

function showWin(ms: number, rec: { pb: boolean; best?: number }): void {
  $('#win-time').textContent = fmt(ms);
  $('#win-sub').textContent = modeText();
  const facts = [`<span>${P.clues.length} patches</span>`, `<span>${state.hints ? plural(state.hints, 'hint') : 'No hints'}</span>`];
  const lr = L.logicalSolve(P.rows, P.cols, P.clues);
  if (lr.solved) facts.push(`<span>${lr.rating} logic</span>`);
  if (rec.pb) facts.push('<span class="pb">★ New best</span>');
  else if (rec.best != null) facts.push(`<span>Best ${fmt(rec.best)}</span>`);
  $('#win-facts').innerHTML = facts.join('');
  $('#share-preview').textContent = shareText(ms);
  openModal('win-modal');
}

/** Result text with an emoji map of the quilt (7 colours, neighbours differ). */
function shareText(ms: number): string {
  const SQ = ['🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '🟫'];
  const own = new Int32Array(N);
  for (const s of P.solution) for (const i of s.cells) own[i] = s.clue;
  const adj = P.clues.map(() => new Set<number>());
  for (let i = 0; i < N; i++) {
    if (i % P.cols < P.cols - 1 && own[i] !== own[i + 1]) { adj[own[i]].add(own[i + 1]); adj[own[i + 1]].add(own[i]); }
    if (i + P.cols < N && own[i] !== own[i + P.cols]) { adj[own[i]].add(own[i + P.cols]); adj[own[i + P.cols]].add(own[i]); }
  }
  const col = P.clues.map(() => -1);
  P.clues.forEach((_, k) => {
    const taken = new Set([...adj[k]].map((j) => col[j]));
    let c = P.colors[k] % SQ.length, t = 0;
    while (taken.has(c) && t++ < SQ.length) c = (c + 1) % SQ.length;
    col[k] = c;
  });
  let grid = '';
  for (let r = 0; r < P.rows; r++) {
    for (let c = 0; c < P.cols; c++) grid += SQ[col[own[r * P.cols + c]]];
    grid += '\n';
  }
  return `Quiltwork 🧵 ${modeText()}\n⏱ ${fmt(ms)} · ${state.hints ? plural(state.hints, 'hint') : 'no hints'}\n${grid}Seed ${P.seed}`;
}

function confetti(): void {
  const host = $('#confetti');
  host.innerHTML = '';
  const n = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 70;
  for (let k = 0; k < n; k++) {
    const i = document.createElement('i');
    i.style.left = `${Math.random() * 100}vw`;
    i.style.background = PALETTE[k % PALETTE.length][0];
    i.style.width = `${6 + Math.random() * 8}px`;
    i.style.height = `${6 + Math.random() * 8}px`;
    i.style.setProperty('--dx', `${Math.random() * 160 - 80}px`);
    i.style.setProperty('--rot', `${Math.random() * 720 - 360}deg`);
    i.style.animationDuration = `${1.8 + Math.random() * 1.6}s`;
    i.style.animationDelay = `${Math.random() * 0.4}s`;
    host.appendChild(i);
  }
  setTimeout(() => (host.innerHTML = ''), 4200);
}

/* ============================================================= TIMER -- */
const now = () => performance.now();
const elapsedNow = () => state.elapsed + (state.startedAt != null ? now() - state.startedAt : 0);
function startClock(): void {
  if (state.startedAt != null || state.solved) return;
  state.startedAt = now();
  if (timerHandle) clearInterval(timerHandle);
  timerHandle = setInterval(tickTimer, 250);
}
function stopClock(): void {
  if (state.startedAt != null) { state.elapsed += now() - state.startedAt; state.startedAt = null; }
  if (timerHandle) clearInterval(timerHandle);
  timerHandle = null;
  tickTimer();
}
function tickTimer(): void { $('#timer').textContent = fmt(elapsedNow()); }
function fmt(ms: number): string {
  const s = Math.floor(ms / 1000), m = Math.floor(s / 60);
  const ss = String(s % 60).padStart(2, '0');
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
// Pause while the tab is hidden; resume on return.
document.addEventListener('visibilitychange', () => {
  if (!P || state.solved || !state.started || solving) return;
  if (document.hidden) { stopClock(); save(); }
  else startClock();
});
window.addEventListener('pagehide', () => save());

/* ============================================================= STATS -- */
const statKey = () => `${P.size}-${P.difficulty}${P.freeform ? '-f' : ''}`;
function recordStats(ms: number): { pb: boolean; best?: number } {
  const s = { ...EMPTY_STATS, ...store.get<Partial<Stats>>('qw-stats', {}) };
  if (s.solvedSeeds.includes(P.seed)) return { pb: false, best: s.best[statKey()] };
  s.solved++;
  s.totalMs += ms;
  if (!state.hints) s.noHint++;
  s.solvedSeeds = s.solvedSeeds.concat(P.seed).slice(-300);
  const k = statKey(), prev = s.best[k];
  const pb = prev == null || ms < prev;
  if (pb) s.best[k] = Math.round(ms);
  store.set('qw-stats', s);
  return { pb: pb && prev != null, best: prev };
}
function renderStats(): void {
  const s = { ...EMPTY_STATS, ...store.get<Partial<Stats>>('qw-stats', {}) };
  $('#stat-tiles').innerHTML =
    `<div class="tile"><b>${s.solved}</b><span>Solved</span></div>` +
    `<div class="tile"><b>${s.solved ? fmt(s.totalMs / s.solved) : '–'}</b><span>Avg time</span></div>` +
    `<div class="tile"><b>${s.noHint}</b><span>No-hint wins</span></div>`;
  let html = '<div class="h"></div><div class="h">Easy</div><div class="h">Medium</div><div class="h">Hard</div>';
  for (const size of E.SIZES) {
    html += `<div class="rh">${size}×${size}</div>`;
    for (const d of ['easy', 'medium', 'hard'] as const) {
      const vals = [s.best[`${size}-${d}`], s.best[`${size}-${d}-f`]].filter((v): v is number => v != null);
      const v = vals.length ? Math.min(...vals) : null;
      html += `<div class="v${v == null ? ' none' : ''}">${v == null ? '–' : fmt(v)}</div>`;
    }
  }
  $('#best-table').innerHTML = html;
}

/* ======================================================= PERSISTENCE -- */
function save(): void {
  if (!P) return;
  const progress: Progress = {
    code: P.seed, patches: state.patches, elapsed: Math.round(elapsedNow()),
    hints: state.hints, solved: state.solved, autoSolved: state.autoSolved,
  };
  store.set('qw-progress', progress);
}

/* ============================================================ CHROME -- */
const modeText = () => `${P.cols}×${P.rows} · ${DIFF_LABEL[P.difficulty]}${P.freeform ? ' · Any-shape' : ''}`;
function syncChrome(): void {
  $('#mode-chip').textContent = modeText();
  $('#seed-text').textContent = P.seed;
  $('#timer-wrap').classList.toggle('hidden-timer', !settings.showTimer);
  $('#btn-hint').classList.toggle('hidden', settings.hardcore);
  $('#btn-solve').classList.toggle('hidden', settings.hardcore);
  $('.controls .row').style.gridTemplateColumns = settings.hardcore ? 'repeat(2, 1fr)' : '';
  for (const b of $$('#seg-size button')) b.classList.toggle('on', Number(b.dataset.v) === settings.size);
  for (const b of $$('#seg-diff button')) b.classList.toggle('on', b.dataset.v === settings.difficulty);
  $('#diff-note').textContent = DIFF_NOTE[settings.difficulty];
  $<HTMLInputElement>('#opt-freeform').checked = settings.freeform;
  $<HTMLInputElement>('#opt-timer').checked = settings.showTimer;
  $<HTMLInputElement>('#opt-hardcore').checked = settings.hardcore;
  $<HTMLInputElement>('#opt-sound').checked = settings.sound;
}

function hideToast(): void {
  if (toastTimer) clearTimeout(toastTimer);
  $('#toast').classList.remove('show');
}
function toast(msg: string): void {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1900);
}

// Modals: inert when closed, focus trapped while open, Escape closes (shared/modal.ts).
const modals = setupModals();
const openModal = (id: string) => modals.open(id);
const closeModals = () => modals.close();
document.addEventListener('keydown', (e) => {
  if (modals.current()) return;
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
});

async function copy(text: string, okMsg: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(okMsg); } catch { toast(text); }
    ta.remove();
  }
}

/* ------------------------------------------------------------- wiring -- */
const newPuzzleKeepSettings = () => loadPuzzle(E.makeCode(settings, E.randomToken()));

$('#btn-undo').addEventListener('click', undo);
$('#btn-reset').addEventListener('click', reset);
$('#btn-hint').addEventListener('click', hint);
$('#btn-solve').addEventListener('click', () => void solveBoard());
$('#btn-new').addEventListener('click', () => newPuzzle());
$('#btn-win-new').addEventListener('click', () => newPuzzle());
$('#btn-help').addEventListener('click', () => openModal('help-modal'));
$('#btn-settings').addEventListener('click', () => { syncChrome(); openModal('settings-modal'); });
$('#btn-stats').addEventListener('click', () => { renderStats(); openModal('stats-modal'); });
$('#seed-chip').addEventListener('click', () => void copy(P.seed, `Seed ${P.seed} copied`));
$('#btn-share').addEventListener('click', () => void copy(shareText(state.elapsed), 'Result copied. Go brag.'));
$('#btn-reset-stats').addEventListener('click', () => {
  if (confirm('Reset all statistics?')) { store.set('qw-stats', EMPTY_STATS); renderStats(); }
});
for (const b of $$('#seg-size button')) {
  b.addEventListener('click', () => { settings.size = Number(b.dataset.v); saveSettings(); syncChrome(); newPuzzleKeepSettings(); });
}
for (const b of $$('#seg-diff button')) {
  b.addEventListener('click', () => { settings.difficulty = b.dataset.v as Difficulty; saveSettings(); syncChrome(); newPuzzleKeepSettings(); });
}
const onToggle = (id: string, fn: (checked: boolean) => void) =>
  $<HTMLInputElement>(id).addEventListener('change', (e) => fn((e.target as HTMLInputElement).checked));
onToggle('#opt-freeform', (v) => { settings.freeform = v; saveSettings(); newPuzzleKeepSettings(); });
onToggle('#opt-timer', (v) => { settings.showTimer = v; saveSettings(); syncChrome(); });
onToggle('#opt-hardcore', (v) => { settings.hardcore = v; saveSettings(); syncChrome(); });
onToggle('#opt-sound', (v) => { settings.sound = v; saveSettings(); if (v) audio.play('place'); });
$('#seed-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('#seed-input');
  const parsed = E.parseCode(input.value, settings);
  if (!parsed) { toast('Enter a seed like 7M-K3F9QZ'); return; }
  input.value = '';
  newPuzzle(parsed.code);
});
window.addEventListener('hashchange', () => {
  const code = decodeURIComponent(location.hash.slice(1));
  if (code && P && code.toUpperCase() !== P.seed) loadPuzzle(code);
});
window.addEventListener('resize', () => { if (drag) updatePreview(); });

/* ============================================================= AUDIO -- */
type SoundName = 'place' | 'placeWarn' | 'remove' | 'bad' | 'hint' | 'win';
/** Tiny synthesized sounds: no asset files, works offline. */
const audio = (() => {
  let ctx: AudioContext | null = null;
  const ensure = (): AudioContext | null => {
    if (!settings.sound) return null;
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try { ctx = new Ctor(); } catch { return null; }
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  };
  const tone = (f0: number, f1: number, dur: number, type: OscillatorType = 'sine', vol = 0.12, delay = 0) => {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  const sounds: Record<SoundName, () => void> = {
    place: () => { tone(520, 880, 0.12, 'sine', 0.11); tone(1040, 1300, 0.08, 'triangle', 0.03, 0.02); },
    placeWarn: () => tone(420, 520, 0.12, 'sine', 0.09),
    remove: () => tone(600, 300, 0.1, 'sine', 0.07),
    bad: () => tone(180, 120, 0.16, 'triangle', 0.09),
    hint: () => { tone(880, 880, 0.09, 'sine', 0.06); tone(1320, 1320, 0.12, 'sine', 0.05, 0.08); },
    win: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, f * 1.01, 0.35, 'triangle', 0.09, k * 0.09)),
  };
  return {
    play: (n: SoundName) => { try { sounds[n](); } catch { /* ignore */ } },
    unlock: () => void ensure(),
  };
})();

/* ============================================================== BOOT -- */
setupPWA();
const fromHash = decodeURIComponent(location.hash.slice(1));
const savedProgress = store.get<Progress | null>('qw-progress', null);
const bootCode = fromHash && E.parseCode(fromHash, settings) ? fromHash
  : savedProgress?.code && !savedProgress.solved ? savedProgress.code
  : E.makeCode(settings, E.randomToken());
loadPuzzle(bootCode, { restore: true });
if (!settings.seenHelp) { settings.seenHelp = true; saveSettings(); openModal('help-modal'); }

/* Test / debugging hooks. */
declare global {
  interface Window {
    QW: {
      readonly puzzle: Puzzle;
      readonly state: typeof state;
      elapsed(): number;
      load(code: string): boolean;
      newPuzzle(): boolean;
      settings: Settings;
    };
    QuiltEngine: typeof E;
    QuiltLogic: typeof L;
  }
}
window.QuiltEngine = E;
window.QuiltLogic = L;
window.QW = {
  get puzzle() { return P; },
  get state() { return state; },
  elapsed: () => elapsedNow(),
  load: (code) => loadPuzzle(code),
  newPuzzle: () => newPuzzleKeepSettings(),
  settings,
};

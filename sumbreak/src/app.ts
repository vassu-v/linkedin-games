/* ==========================================================================
   TWINE APP: rendering, drag / tap / keyboard input, hints, dead ends, stats
   ========================================================================== */
import * as T from './engine.ts';
import { setupPWA } from '../../shared/pwa.ts';
import { setupModals } from '../../shared/modal.ts';
import { announce } from '../../shared/announce.ts';
import type { Difficulty, Flavour, Move, Puzzle, WildMode } from './engine.ts';
import { tileStyle } from './colors.ts';
import { makeGenerator } from '../../shared/generate.ts';

/** generate() runs in a module worker (worker.js), or here if workers fail. */
const generator = makeGenerator<Parameters<typeof T.generate>[0], Puzzle>('worker.js', T.generate);

/* ------------------------------------------------------------ helpers -- */
const $ = <E extends HTMLElement = HTMLElement>(s: string): E => {
  const el = document.querySelector<E>(s);
  if (!el) throw new Error(`Missing element ${s}`);
  return el;
};
const $$ = <E extends HTMLElement = HTMLElement>(s: string): E[] => Array.from(document.querySelectorAll<E>(s));
const plural = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;

const DIFF_LABEL: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const WILD_LABEL: Record<WildMode, string> = { off: '', few: ' · Wild', many: ' · Wild+' };
const DIFF_NOTE: Record<Difficulty, string> = {
  easy: 'Few traps: most merges keep the board finishable.',
  medium: 'About half the tempting merges are traps.',
  hard: 'Most merges lead nowhere. Plan each chain before you start.',
};

/* ------------------------------------------------------------ storage -- */
const store = {
  get<V>(k: string, d: V): V { try { const v = localStorage.getItem(k); return v == null ? d : (JSON.parse(v) as V); } catch { return d; } },
  set(k: string, v: unknown): void { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
interface Settings { size: number; difficulty: Difficulty; wildcards: WildMode; flavour: Flavour; showTimer: boolean; sound: boolean; seenHelp: boolean }
interface Stats { solved: number; totalMs: number; noHint: number; best: Record<string, number>; solvedSeeds: string[] }
interface Progress { code: string; moves: Move[]; elapsed: number; hints: number; solved: boolean; autoSolved?: boolean }
const EMPTY_STATS: Stats = { solved: 0, totalMs: 0, noHint: 0, best: {}, solvedSeeds: [] };
const settings: Settings = {
  size: 4, difficulty: 'medium', wildcards: 'off', flavour: 'pow2', showTimer: true, sound: true, seenHelp: false,
  ...store.get<Partial<Settings>>('tw-settings', {}),
};
const saveSettings = () => store.set('tw-settings', settings);

/* -------------------------------------------------------------- state -- */
let P!: Puzzle;
let n = 4;
let solver = new T.Solver(4);
const state = {
  cells: [] as number[],
  history: [] as number[][],     // boards before each move (undo stack)
  moves: [] as Move[],           // moves played, in order (persisted)
  elapsed: 0,
  startedAt: null as number | null,
  started: false,
  solved: false,
  hints: 0,
  selected: -1,
  focus: 0,
  hint: null as Move | null,
  autoSolved: false,             // finished by the Solve button (no stats)
};
let busy = false;                 // during the merge animation
let solving: { skip: boolean } | null = null;
let solveArmed: ReturnType<typeof setTimeout> | null = null;
let timerHandle: ReturnType<typeof setInterval> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

const board = $('#board');
const ghost = $('#ghost');
let cellEls: HTMLElement[] = [];

/* ============================================================ PUZZLE -- */
let loadSeq = 0;                  // the latest board asked for wins

/** Start generating the board for `code`. Returns false if the code is not valid. */
function loadPuzzle(code: string, opts: { restore?: boolean } = {}): boolean {
  const parsed = T.parseCode(code, settings);
  if (!parsed) return false;
  Object.assign(settings, { size: parsed.size, difficulty: parsed.difficulty, wildcards: parsed.wildcards, flavour: parsed.flavour });
  saveSettings();
  const seq = ++loadSeq;
  cancelSolve();
  const weaving = $('#weaving');
  weaving.hidden = false;
  busy = true;                    // no moves on the old board while the new one is woven
  void generator.generate(parsed).then((p) => {
    if (seq !== loadSeq) return;
    busy = false;
    weaving.hidden = true;
    applyPuzzle(p, opts);
  }, (err: unknown) => {
    if (seq !== loadSeq) return;
    busy = false;
    weaving.hidden = true;
    toast(`Could not make that board: ${err instanceof Error ? err.message : String(err)}`);
  });
  return true;
}

function applyPuzzle(p: Puzzle, opts: { restore?: boolean }): void {
  P = p;
  n = P.size;
  solver = new T.Solver(n);
  cancelSolve();
  Object.assign(state, {
    cells: P.cells.slice(), history: [], moves: [], elapsed: 0, startedAt: null, started: false,
    solved: false, hints: 0, selected: -1, focus: 0, hint: null, autoSolved: false,
  });
  const saved = opts.restore ? store.get<Progress | null>('tw-progress', null) : null;
  if (saved && saved.code === P.seed) {
    for (const m of saved.moves ?? []) {
      if (T.moveError(state.cells, n, m[0], m[1])) break;   // ignore anything that no longer applies
      state.history.push(state.cells);
      state.cells = T.applyMove(state.cells, m);
      state.moves.push(m);
    }
    state.elapsed = saved.elapsed || 0;
    state.hints = saved.hints || 0;
    state.solved = !!saved.solved && T.isWon(state.cells);
    state.autoSolved = state.solved && !!saved.autoSolved;
    state.started = state.elapsed > 0 || state.moves.length > 0;
  }
  try { history.replaceState(null, '', `#${P.seed}`); } catch { /* file:// */ }
  stopClock();
  buildBoard();
  render();
  syncChrome();
  tickTimer();
  if (state.started && !state.solved) startClock();
  if (state.autoSolved) { board.classList.add('won'); showNotice(solvedText(state.moves.length)); }
  else checkEnd(false);
  save();
}

function newPuzzle(code?: string): void {
  closeModals();
  loadPuzzle(code ?? T.makeCode(settings, T.randomToken()));
}

/* ============================================================= BOARD -- */
function buildBoard(): void {
  document.documentElement.style.setProperty('--n', String(n));
  board.dataset.n = String(n);
  board.classList.remove('won');
  board.innerHTML = '';
  cellEls = [];
  for (let i = 0; i < n * n; i++) {
    const el = document.createElement('div');
    el.className = 'cell';
    el.dataset.i = String(i);
    el.setAttribute('role', 'gridcell');
    cellEls.push(el);
    // role="row" wrappers (display: contents) so the grid reads row by row.
    if (i % n === 0) { const row = document.createElement('div'); row.className = 'row'; row.setAttribute('role', 'row'); board.appendChild(row); }
    board.lastElementChild!.appendChild(el);
  }
}

function tileEl(v: number): HTMLElement {
  const t = document.createElement('span');
  t.className = 'tile';
  t.textContent = T.tileLabel(v);
  if (v < 0) {
    t.classList.add('wild');
  } else {
    const s = tileStyle(v);
    t.style.setProperty('--tc', s.fill);
    t.style.setProperty('--ti', s.ink);
    t.style.setProperty('--tr', s.rim);
    t.style.setProperty('--size', String(s.size));
    const len = String(v).length;
    if (len === 3) t.classList.add('long');
    if (len >= 4) t.classList.add('longer');
  }
  return t;
}

function targetsOf(i: number): number[] {
  return T.legalMoves(state.cells, n).filter(([s]) => s === i).map(([, d]) => d);
}

function render(pop = -1): void {
  const stranded = new Set(T.isDead(state.cells, n) ? T.strandedTiles(state.cells, n) : []);
  const targets = new Set(state.selected >= 0 ? targetsOf(state.selected) : []);
  for (let i = 0; i < cellEls.length; i++) {
    const el = cellEls[i];
    const v = state.cells[i];
    const cls = ['cell'];
    if (v) cls.push('has-tile');
    if (i === state.selected) cls.push('selected');
    if (targets.has(i)) cls.push('target');
    if (stranded.has(i)) cls.push('stranded');
    if (i === state.focus) cls.push('focus');
    if (state.hint && i === state.hint[0]) cls.push('hint-src');
    if (state.hint && i === state.hint[1]) cls.push('hint-dst');
    el.className = cls.join(' ');
    el.dataset.v = String(v);
    el.setAttribute('aria-label', v ? (v > 0 ? `Tile ${v}` : `Wildcard ${T.tileLabel(v)}`) : 'Empty');
    el.innerHTML = '';
    if (v) {
      const t = tileEl(v);
      if (i === pop) t.classList.add('pop');
      if (state.hint && i === state.hint[0]) {
        const [s, d] = state.hint;
        t.style.setProperty('--hx', `${((d % n) - (s % n)) * 8}px`);
        t.style.setProperty('--hy', `${(Math.floor(d / n) - Math.floor(s / n)) * 8}px`);
      }
      el.appendChild(t);
    }
  }
  const tiles = T.tileCount(state.cells);
  $('#progress').textContent = state.autoSolved ? `Solved by the solver in ${plural(state.moves.length, 'merge')}`
    : state.solved ? `Solved in ${plural(state.moves.length, 'merge')}`
    : `${plural(tiles, 'tile')} left · ${plural(tiles - 1, 'merge')} to go`;
  const locked = busy || !!solving;
  $<HTMLButtonElement>('#btn-undo').disabled = !state.history.length || state.solved || locked;
  $<HTMLButtonElement>('#btn-reset').disabled = !state.history.length || state.solved || locked;
  $<HTMLButtonElement>('#btn-hint').disabled = state.solved || locked;
  $<HTMLButtonElement>('#btn-solve').disabled = state.solved && !solving;
}

/* ============================================================= MOVES -- */
async function tryMove(src: number, dst: number, fromDrag = false): Promise<boolean> {
  if (busy || solving || state.solved) return false;
  const err = T.moveError(state.cells, n, src, dst);
  if (err) { reject(err); return false; }
  if (!state.started) { state.started = true; startClock(); }
  state.hint = null;
  hideNotice();
  await performMove([src, dst], !fromDrag);
  checkEnd(true);
  return true;
}

/** Play a legal move: optional travel animation, then update and repaint. */
async function performMove([src, dst]: Move, animate: boolean): Promise<void> {
  busy = true;
  const s = cellEls[src].querySelector<HTMLElement>('.tile');
  if (s && animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const a = cellEls[src].getBoundingClientRect(), b = cellEls[dst].getBoundingClientRect();
    s.style.zIndex = '3';
    await s.animate(
      [{ transform: 'none' }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(.8)`, opacity: 0.6 }],
      { duration: 150, easing: 'cubic-bezier(.4,0,.6,1)' },
    ).finished.catch(() => undefined);
  }
  const before = state.cells;
  state.history.push(state.cells);
  state.cells = T.applyMove(state.cells, [src, dst]);
  state.moves.push([src, dst]);
  const left = T.tileCount(state.cells);
  announce(`Merged ${T.tileLabel(before[src])} into ${T.tileLabel(before[dst])}: ${T.tileLabel(state.cells[dst])} at row ${Math.floor(dst / n) + 1}, column ${(dst % n) + 1}. ${plural(left, 'tile')} left.`);
  state.selected = -1;
  state.focus = dst;
  busy = false;
  render(dst);
  audio.play('merge');
  save();
}

function reject(msg: string): void {
  board.classList.remove('shake');
  void board.offsetWidth;
  board.classList.add('shake');
  audio.play('bad');
  try { navigator.vibrate?.(30); } catch { /* ignore */ }
  toast(msg);
}

function checkEnd(fresh: boolean): void {
  if (T.isWon(state.cells)) { if (!state.solved) win(fresh); return; }
  if (T.isDead(state.cells, n)) showDeadEnd();
}

function undo(): void {
  if (busy || solving || state.solved || !state.history.length) return;
  state.cells = state.history.pop()!;
  state.moves.pop();
  state.selected = -1;
  state.hint = null;
  hideNotice();
  render();
  audio.play('undo');
  save();
}

function reset(): void {
  if (busy || solving || state.solved || !state.history.length) return;
  state.cells = P.cells.slice();
  state.history = [];
  state.moves = [];
  state.selected = -1;
  state.hint = null;
  hideNotice();
  render();
  audio.play('undo');
  save();
}

/** Rewind to the most recent position that can still be finished. */
function lastGoodMove(): void {
  if (busy || solving) return;
  const k = rewindToSolvable();
  toast(k ? `Back to move ${k}. This board can still be finished.` : 'Back to the start.');
}
/** Rewind to the most recent position that can still be finished; returns its move number. */
function rewindToSolvable(): number {
  let k = state.history.length;
  let b = state.cells;
  while (k > 0 && solver.solvable(b) !== true) { k--; b = state.history[k]; }
  state.cells = b;
  state.history = state.history.slice(0, k);
  state.moves = state.moves.slice(0, k);
  state.selected = -1;
  state.hint = null;
  hideNotice();
  render();
  save();
  return k;
}

/* ============================================================= SOLVE -- */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
function solvedText(merges: number): string {
  const pct = Math.round(P.grade.trapRate * 100);
  return `Solved by the solver in ${plural(merges, 'merge')}. This board is graded ${DIFF_LABEL[P.difficulty]}: ` +
    `${pct}% of the merges along the way were traps.`;
}

/** Tap once to arm, again to run. While it runs the button skips to the end. */
async function solveBoard(): Promise<void> {
  if (solving) { solving.skip = true; return; }
  if (state.solved || busy) return;
  if (!solveArmed) {
    $('#btn-solve').classList.add('armed');
    $('#solve-label').textContent = 'Sure?';
    solveArmed = setTimeout(disarmSolve, 2600);
    toast('Tap again to let the solver finish this board.');
    return;
  }
  disarmSolve();
  hideToast();
  const run = (solving = { skip: false });
  stopClock();
  state.selected = -1;
  state.hint = null;
  $('#solve-label').textContent = 'Skip';
  board.classList.add('solving');
  render();

  // 1. If the board can no longer be finished, go back to where it still could.
  if (solver.solvable(state.cells) !== true) {
    showNotice('This position can’t be finished. Rewinding to the last one that can.');
    if (!run.skip) await sleep(900);
    if (solving !== run) return;
    rewindToSolvable();
  }

  // 2. Play the solver's line, explaining each merge.
  const line = solver.path(state.cells) ?? [];
  for (let k = 0; k < line.length; k++) {
    if (solving !== run) return;
    const m = line[k];
    if (!run.skip) {
      state.hint = m;
      showNotice(T.explainMove(state.cells, n, m, solver), [], false, `${k + 1}/${line.length}`);
      render();
      await sleep(950);
      if (solving !== run) return;
    }
    state.hint = null;
    await performMove(m, !run.skip);
  }

  // 3. Done: lock the board; a solver finish doesn't count toward stats.
  solving = null;
  Object.assign(state, { solved: true, autoSolved: true, selected: -1, hint: null });
  $('#solve-label').textContent = 'Solve';
  board.classList.remove('solving');
  board.classList.add('won');
  render();
  showNotice(solvedText(state.moves.length));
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
}

function describeMove([s, d]: Move): string {
  const dir = d === s - n ? 'up' : d === s + n ? 'down' : d === s - 1 ? 'left' : 'right';
  const a = state.cells[s], b = state.cells[d];
  const what = a < 0 ? `the ${T.tileLabel(a)} wildcard` : `the ${a}`;
  const onto = b < 0 ? `the ${T.tileLabel(b)} wildcard` : `the ${b}`;
  return `Merge ${what} ${dir} into ${onto}.`;
}

function hint(): void {
  if (busy || solving || state.solved) return;
  state.hints++;
  if (!state.started) { state.started = true; startClock(); }
  const line = solver.path(state.cells);
  if (!line || !line.length) {
    state.hint = null;
    showNotice('This board can’t be finished from here any more.', [{ label: 'Last good move', fn: lastGoodMove, primary: true }, { label: 'Undo', fn: undo }]);
  } else {
    state.hint = line[0];
    state.selected = -1;
    showNotice(describeMove(line[0]));
  }
  audio.play('hint');
  render();
  save();
}

/* ============================================================= INPUT -- */
interface Drag { id: number; src: number; x0: number; y0: number; moving: boolean; over: number }
let drag: Drag | null = null;

function cellAt(x: number, y: number): number {
  const r = board.getBoundingClientRect();
  const c = Math.floor(((x - r.left) / r.width) * n), row = Math.floor(((y - r.top) / r.height) * n);
  if (c < 0 || row < 0 || c >= n || row >= n) return -1;
  return row * n + c;
}

board.addEventListener('pointerdown', (e) => {
  if (busy || solving || state.solved || drag || e.button > 0) return;
  const i = cellAt(e.clientX, e.clientY);
  if (i < 0) return;
  e.preventDefault();
  audio.unlock();
  board.classList.remove('kbd');                 // the focus ring is for keyboard play only
  board.focus({ preventScroll: true });
  state.focus = i;
  if (!state.cells[i]) { state.selected = -1; render(); return; }
  try { board.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
  drag = { id: e.pointerId, src: i, x0: e.clientX, y0: e.clientY, moving: false, over: -1 };
});

board.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.moving) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
    drag.moving = true;
    state.selected = drag.src;
    state.hint = null;
    render();
    cellEls[drag.src].classList.add('dragging');
    ghost.innerHTML = '';
    ghost.appendChild(tileEl(state.cells[drag.src]));
    const rect = cellEls[drag.src].getBoundingClientRect();
    ghost.style.setProperty('--cell', `${rect.width}px`);
    ghost.hidden = false;
  }
  ghost.style.left = `${e.clientX}px`;
  ghost.style.top = `${e.clientY}px`;
  const over = cellAt(e.clientX, e.clientY);
  if (over !== drag.over) {
    if (drag.over >= 0) cellEls[drag.over].classList.remove('over');
    drag.over = over;
    if (over >= 0 && cellEls[over].classList.contains('target')) cellEls[over].classList.add('over');
  }
});

async function endDrag(e: PointerEvent, cancelled: boolean): Promise<void> {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  ghost.hidden = true;
  if (cancelled) { state.selected = -1; render(); return; }
  if (d.moving) {
    const dst = cellAt(e.clientX, e.clientY);
    state.selected = -1;
    if (dst < 0 || dst === d.src) { render(); return; }
    if (!(await tryMove(d.src, dst, true))) render();
    return;
  }
  tap(d.src);
}
board.addEventListener('pointerup', (e) => void endDrag(e, false));
board.addEventListener('pointercancel', (e) => void endDrag(e, true));
board.addEventListener('contextmenu', (e) => e.preventDefault());

/** Tap-tap: first tap picks a tile, second tap on a neighbour merges into it. */
function tap(i: number): void {
  const sel = state.selected;
  if (sel < 0) { select(i); return; }
  if (sel === i) { state.selected = -1; render(); return; }
  const dr = Math.abs(Math.floor(sel / n) - Math.floor(i / n)), dc = Math.abs((sel % n) - (i % n));
  if (dr <= 1 && dc <= 1) void tryMove(sel, i);         // a neighbour (diagonals explain themselves)
  else select(i);                                        // somewhere else: pick that tile instead
}
function select(i: number): void {
  if (!state.cells[i]) { state.selected = -1; render(); return; }
  state.selected = i;
  state.hint = null;
  render();
  if (!targetsOf(i).length) toast('This tile has no matching neighbour right now.');
}

board.addEventListener('keydown', (e) => {
  if (state.solved || solving) return;
  board.classList.add('kbd');
  const f = state.focus, r = Math.floor(f / n), c = f % n;
  const moveFocus = (to: number) => { e.preventDefault(); state.focus = to; render(); };
  switch (e.key) {
    case 'ArrowUp': if (r > 0) moveFocus(f - n); else e.preventDefault(); break;
    case 'ArrowDown': if (r < n - 1) moveFocus(f + n); else e.preventDefault(); break;
    case 'ArrowLeft': if (c > 0) moveFocus(f - 1); else e.preventDefault(); break;
    case 'ArrowRight': if (c < n - 1) moveFocus(f + 1); else e.preventDefault(); break;
    case 'Enter': case ' ':
      e.preventDefault();
      if (state.selected < 0) select(f);
      else if (state.selected === f) { state.selected = -1; render(); }
      else void tryMove(state.selected, f);
      break;
    case 'Escape': state.selected = -1; render(); break;
    case 'Backspace': e.preventDefault(); undo(); break;
  }
});

/* =========================================================== NOTICES -- */
type Action = { label: string; fn: () => void; primary?: boolean };
function showNotice(text: string, actions: Action[] = [], dead = false, badge = ''): void {
  const box = $('#notice');
  const p = $('#notice-text');
  p.textContent = text;
  if (badge) {
    const b = document.createElement('span');
    b.className = 'step-no';
    b.textContent = badge;
    p.prepend(b);
  }
  const row = $('#notice-actions');
  row.innerHTML = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = `btn ${a.primary ? 'primary' : 'ghost'}`;
    b.textContent = a.label;
    b.addEventListener('click', a.fn);
    row.appendChild(b);
  }
  box.classList.toggle('dead', dead);
  box.hidden = false;
}
function hideNotice(): void { $('#notice').hidden = true; }

function showDeadEnd(): void {
  stopClock();
  render();
  showNotice('No more merges.', [
    { label: 'Last good move', fn: lastGoodMove, primary: true },
    { label: 'Reset', fn: reset },
  ], true);
  audio.play('bad');
}

/* =============================================================== WIN -- */
function win(fresh: boolean): void {
  stopClock();
  state.solved = true;
  const ms = state.elapsed;
  const rec = fresh ? recordStats(ms) : { pb: false, best: undefined as number | undefined };
  save();
  render();
  board.classList.add('won');
  if (fresh) {
    audio.play('win');
    setTimeout(() => showWin(ms, rec), 700);
  }
}
function finalTile(): number { return state.cells.find((v) => v !== 0) ?? 0; }
function showWin(ms: number, rec: { pb: boolean; best?: number }): void {
  const v = finalTile();
  const s = tileStyle(v);
  const wt = $('#win-tile');
  wt.textContent = String(v);
  wt.style.setProperty('--tc', s.fill);
  wt.style.setProperty('--ti', s.ink);
  $('#win-time').textContent = fmt(ms);
  $('#win-sub').textContent = modeText();
  const facts = [`<span>Final tile ${v}</span>`, `<span>${plural(state.moves.length, 'merge')}</span>`,
    `<span>${state.hints ? plural(state.hints, 'hint') : 'No hints'}</span>`];
  if (rec.pb) facts.push('<span class="pb">★ New best</span>');
  else if (rec.best != null) facts.push(`<span>Best ${fmt(rec.best)}</span>`);
  $('#win-facts').innerHTML = facts.join('');
  $('#share-preview').textContent = shareText(ms);
  openModal('win-modal');
}
function shareText(ms: number): string {
  return `Twine 🧵 ${modeText()}\n⏱ ${fmt(ms)} · final tile ${finalTile()} · ${state.hints ? plural(state.hints, 'hint') : 'no hints'}\nSeed ${P.seed}`;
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
  const s = Math.floor(ms / 1000), m = Math.floor(s / 60), ss = String(s % 60).padStart(2, '0');
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
document.addEventListener('visibilitychange', () => {
  if (!P || state.solved || solving || !state.started || T.isDead(state.cells, n)) return;
  if (document.hidden) { stopClock(); save(); } else startClock();
});
window.addEventListener('pagehide', () => save());

/* ============================================================= STATS -- */
const statKey = () => `${P.size}-${P.difficulty}`;
function recordStats(ms: number): { pb: boolean; best?: number } {
  const s = { ...EMPTY_STATS, ...store.get<Partial<Stats>>('tw-stats', {}) };
  if (s.solvedSeeds.includes(P.seed)) return { pb: false, best: s.best[statKey()] };
  s.solved++;
  s.totalMs += ms;
  if (!state.hints) s.noHint++;
  s.solvedSeeds = s.solvedSeeds.concat(P.seed).slice(-300);
  const k = statKey(), prev = s.best[k];
  const pb = prev == null || ms < prev;
  if (pb) s.best[k] = Math.round(ms);
  store.set('tw-stats', s);
  return { pb: pb && prev != null, best: prev };
}
function renderStats(): void {
  const s = { ...EMPTY_STATS, ...store.get<Partial<Stats>>('tw-stats', {}) };
  $('#stat-tiles').innerHTML =
    `<div class="tile-stat"><b>${s.solved}</b><span>Solved</span></div>` +
    `<div class="tile-stat"><b>${s.solved ? fmt(s.totalMs / s.solved) : '–'}</b><span>Avg time</span></div>` +
    `<div class="tile-stat"><b>${s.noHint}</b><span>No-hint wins</span></div>`;
  let html = '<div class="h"></div><div class="h">Easy</div><div class="h">Medium</div><div class="h">Hard</div>';
  for (const size of T.SIZES) {
    html += `<div class="rh">${size}×${size}</div>`;
    for (const d of ['easy', 'medium', 'hard'] as const) {
      const v = s.best[`${size}-${d}`];
      html += `<div class="v${v == null ? ' none' : ''}">${v == null ? '–' : fmt(v)}</div>`;
    }
  }
  $('#best-table').innerHTML = html;
}

/* ======================================================= PERSISTENCE -- */
function save(): void {
  if (!P) return;
  const p: Progress = { code: P.seed, moves: state.moves, elapsed: Math.round(elapsedNow()), hints: state.hints, solved: state.solved, autoSolved: state.autoSolved };
  store.set('tw-progress', p);
}

/* ============================================================ CHROME -- */
const modeText = () => `${n}×${n} · ${DIFF_LABEL[P.difficulty]}${WILD_LABEL[P.wildcards]}${P.flavour === 'mixed' ? ' · Mixed' : ''}`;
function syncChrome(): void {
  $('#mode-chip').textContent = modeText();
  $('#seed-text').textContent = P.seed;
  $('#timer-wrap').classList.toggle('hidden-timer', !settings.showTimer);
  const seg = (id: string, v: string) => { for (const b of $$(`#${id} button`)) b.classList.toggle('on', b.dataset.v === v); };
  seg('seg-size', String(settings.size));
  seg('seg-diff', settings.difficulty);
  seg('seg-wild', settings.wildcards);
  seg('seg-flavour', settings.flavour);
  $('#diff-note').textContent = DIFF_NOTE[settings.difficulty];
  $<HTMLInputElement>('#opt-timer').checked = settings.showTimer;
  $<HTMLInputElement>('#opt-sound').checked = settings.sound;
}
function hideToast(): void { if (toastTimer) clearTimeout(toastTimer); $('#toast').classList.remove('show'); }
function toast(msg: string): void {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 1900);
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
async function copy(text: string, ok: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast(ok); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(ok); } catch { toast(text); }
    ta.remove();
  }
}

/* ------------------------------------------------------------- wiring -- */
const regenerate = () => loadPuzzle(T.makeCode(settings, T.randomToken()));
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
$('#btn-share').addEventListener('click', () => void copy(shareText(state.elapsed), 'Result copied.'));
$('#btn-reset-stats').addEventListener('click', () => {
  if (confirm('Reset all statistics?')) { store.set('tw-stats', EMPTY_STATS); renderStats(); }
});
const onSeg = (id: string, set: (v: string) => void) => {
  for (const b of $$(`#${id} button`)) b.addEventListener('click', () => { set(b.dataset.v!); saveSettings(); syncChrome(); regenerate(); });
};
onSeg('seg-size', (v) => { settings.size = Number(v); });
onSeg('seg-diff', (v) => { settings.difficulty = v as Difficulty; });
onSeg('seg-wild', (v) => { settings.wildcards = v as WildMode; });
onSeg('seg-flavour', (v) => { settings.flavour = v as Flavour; });
$<HTMLInputElement>('#opt-timer').addEventListener('change', (e) => { settings.showTimer = (e.target as HTMLInputElement).checked; saveSettings(); syncChrome(); });
$<HTMLInputElement>('#opt-sound').addEventListener('change', (e) => { settings.sound = (e.target as HTMLInputElement).checked; saveSettings(); if (settings.sound) audio.play('merge'); });
$('#seed-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('#seed-input');
  const parsed = T.parseCode(input.value, settings);
  if (!parsed) { toast('Enter a seed like 4M-K3F9QZ'); return; }
  input.value = '';
  newPuzzle(parsed.code);
});
window.addEventListener('hashchange', () => {
  const code = decodeURIComponent(location.hash.slice(1));
  if (code && P && code.toUpperCase() !== P.seed) loadPuzzle(code);
});

/* ============================================================= AUDIO -- */
type Sound = 'merge' | 'bad' | 'undo' | 'hint' | 'win';
const audio = (() => {
  let ctx: AudioContext | null = null;
  const ensure = (): AudioContext | null => {
    if (!settings.sound) return null;
    if (!ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      try { ctx = new C(); } catch { return null; }
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  };
  const tone = (f0: number, f1: number, dur: number, type: OscillatorType = 'sine', vol = 0.1, delay = 0) => {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  };
  const sounds: Record<Sound, () => void> = {
    merge: () => { tone(420, 760, 0.1, 'triangle', 0.09); tone(980, 1180, 0.06, 'sine', 0.03, 0.03); },
    bad: () => tone(190, 130, 0.15, 'triangle', 0.08),
    undo: () => tone(560, 330, 0.09, 'sine', 0.06),
    hint: () => { tone(880, 880, 0.08, 'sine', 0.05); tone(1320, 1320, 0.1, 'sine', 0.045, 0.07); },
    win: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, f * 1.01, 0.32, 'triangle', 0.08, k * 0.09)),
  };
  return { play: (s: Sound) => { try { sounds[s](); } catch { /* ignore */ } }, unlock: () => void ensure() };
})();

/* ============================================================== BOOT -- */
setupPWA();
const fromHash = decodeURIComponent(location.hash.slice(1));
const saved = store.get<Progress | null>('tw-progress', null);
const bootCode = fromHash && T.parseCode(fromHash, settings) ? fromHash
  : saved?.code && !saved.solved ? saved.code
  : T.makeCode(settings, T.randomToken());
loadPuzzle(bootCode, { restore: true });
if (!settings.seenHelp) { settings.seenHelp = true; saveSettings(); openModal('help-modal'); }

declare global {
  interface Window {
    TW: {
      readonly puzzle: Puzzle;
      readonly state: typeof state;
      elapsed(): number;
      load(code: string): boolean;
    };
    TwineEngine: typeof T;
  }
}
window.TwineEngine = T;
window.TW = {
  get puzzle() { return P; },
  get state() { return state; },
  elapsed: () => elapsedNow(),
  load: (code) => loadPuzzle(code),
};

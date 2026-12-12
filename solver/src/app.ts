/* ==========================================================================
   SOLVER PAGE: board editor, text box, solve, and the solution drawn out.
   ========================================================================== */
import * as S from './logic.ts';
import { setupPWA } from '../../shared/pwa.ts';
import { setupTheme } from '../../shared/theme.ts';
import { colorPatches } from '../../patches/src/engine.ts';
import { PALETTE } from '../../patches/src/palette.ts';
import { applyMove, tileLabel } from '../../sumbreak/src/engine.ts';
import { tileStyle } from '../../sumbreak/src/colors.ts';
import type { GameId, Outcome, TwineOutcome } from './logic.ts';

const $ = <E extends HTMLElement = HTMLElement>(s: string): E => {
  const el = document.querySelector<E>(s);
  if (!el) throw new Error(`Missing element ${s}`);
  return el;
};

const els = {
  game: $('#seg-game'),
  rows: $<HTMLInputElement>('#rows'),
  cols: $<HTMLInputElement>('#cols'),
  colsWrap: $('#cols-wrap'),
  help: $('#format-help'),
  editor: $('#editor'),
  text: $<HTMLTextAreaElement>('#board-text'),
  strategy: $<HTMLSelectElement>('#strategy'),
  strategyNote: $('#strategy-note'),
  solve: $<HTMLButtonElement>('#btn-solve'),
  example: $<HTMLButtonElement>('#btn-example'),
  clear: $<HTMLButtonElement>('#btn-clear'),
  link: $<HTMLButtonElement>('#btn-link'),
  result: $('#result'),
  verdict: $('#verdict'),
  stats: $('#stats'),
  solution: $('#solution'),
  steps: $('#steps'),
  prev: $<HTMLButtonElement>('#btn-prev'),
  play: $<HTMLButtonElement>('#btn-play'),
  next: $<HTMLButtonElement>('#btn-next'),
  stepCount: $('#step-count'),
  stepText: $('#step-text'),
  moveList: $('#move-list'),
  toast: $('#toast'),
};

const HELP: Record<GameId, string> = {
  quiltwork: 'Type <code>.</code> for an empty square, a number for a clue’s area, and add a shape letter: <code>s</code> square, <code>t</code> tall, <code>w</code> wide, <code>a</code> any shape. A letter alone hides the area; <code>?</code> hides both.',
  twine: 'Type <code>.</code> for an empty square, a number for a tile, <code>+3</code> for a wildcard that adds 3, or <code>x2</code> for one that doubles. Twine boards are square.',
};

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* --------------------------------------------------------------- state */
let game: GameId = 'quiltwork';
let grid: string[][] = S.emptyGrid(6, 6);
let outcome: Outcome | null = null;
let step = 0;
let timer: number | undefined;

let toastTimer: number | undefined;
function toast(msg: string): void {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove('show'), 2200);
}

/* -------------------------------------------------------------- editor */
function setGame(g: GameId, keepBoard = false): void {
  game = g;
  for (const b of els.game.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-checked', String(b.dataset.v === g));
  const { min, max } = S.LIMITS[g];
  for (const inp of [els.rows, els.cols]) { inp.min = String(min); inp.max = String(max); }
  els.colsWrap.hidden = g === 'twine';
  els.rows.parentElement!.firstChild!.textContent = g === 'twine' ? 'Size ' : 'Rows ';
  els.help.innerHTML = HELP[g];
  els.strategy.innerHTML = S.STRATEGIES[g].map((s) => `<option value="${s}">${s}</option>`).join('');
  els.strategy.value = S.DEFAULT_STRATEGY[g];
  showStrategyNote();
  if (!keepBoard) loadText(S.EXAMPLES[g]);
  clearResult();
}

function showStrategyNote(): void {
  els.strategyNote.textContent = S.STRATEGY_NOTES[els.strategy.value] ?? '';
}

function clampSize(v: number): number {
  const { min, max } = S.LIMITS[game];
  return Math.min(max, Math.max(min, Number.isFinite(v) ? Math.round(v) : min));
}

function setSize(rows: number, cols: number): void {
  rows = clampSize(rows);
  cols = game === 'twine' ? rows : clampSize(cols);
  // Blur fires another change event; don't rebuild (and lose focus) for nothing.
  if (rows === grid.length && cols === grid[0].length) { els.rows.value = String(rows); els.cols.value = String(cols); return; }
  grid = S.resizeGrid(grid, rows, cols);
  renderEditor();
  syncText();
}

function renderEditor(): void {
  const rows = grid.length, cols = grid[0].length;
  els.rows.value = String(rows);
  els.cols.value = String(cols);
  els.editor.style.setProperty('--cols', String(cols));
  els.editor.innerHTML = '';
  grid.forEach((row, r) => row.forEach((tok, c) => {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = tok === '.' ? '' : tok;
    inp.dataset.r = String(r);
    inp.dataset.c = String(c);
    inp.maxLength = 4;
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.setAttribute('autocapitalize', 'off');
    inp.setAttribute('aria-label', `Row ${r + 1}, column ${c + 1}`);
    inp.classList.toggle('filled', tok !== '.');
    els.editor.append(inp);
  }));
}

function syncText(): void {
  els.text.value = S.gridToText(grid);
}

/** Text box -> grid, when the text has a consistent shape. */
function loadText(text: string): void {
  const toks = S.tokenize(text);
  els.text.value = text;
  if (!toks.length) return;
  const cols = Math.max(...toks.map((r) => r.length));
  grid = S.resizeGrid(toks, toks.length, cols);
  renderEditor();
}

els.editor.addEventListener('input', (e) => {
  const inp = e.target as HTMLInputElement;
  const r = Number(inp.dataset.r), c = Number(inp.dataset.c);
  const v = inp.value.trim().replace(/\s+/g, '');
  grid[r][c] = v || '.';
  inp.classList.toggle('filled', !!v);
  inp.classList.remove('bad');
  syncText();
  clearResult();
});

// Arrow keys move between squares in the editor.
els.editor.addEventListener('keydown', (e) => {
  const inp = e.target as HTMLInputElement;
  const d: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const k = d[e.key];
  if (!k) return;
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && inp.value && inp.selectionStart !== (e.key === 'ArrowLeft' ? 0 : inp.value.length)) return;
  const r = Number(inp.dataset.r) + k[0], c = Number(inp.dataset.c) + k[1];
  const next = els.editor.querySelector<HTMLInputElement>(`input[data-r="${r}"][data-c="${c}"]`);
  if (next) { e.preventDefault(); next.focus(); next.select(); }
});

els.text.addEventListener('input', () => {
  const toks = S.tokenize(els.text.value);
  if (toks.length) {
    const cols = Math.max(...toks.map((r) => r.length));
    grid = S.resizeGrid(toks, toks.length, cols);
    renderEditor();
  }
  clearResult();
});

els.rows.addEventListener('change', () => setSize(Number(els.rows.value), game === 'twine' ? Number(els.rows.value) : Number(els.cols.value)));
els.cols.addEventListener('change', () => setSize(Number(els.rows.value), Number(els.cols.value)));
els.game.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-v]');
  if (b && b.dataset.v !== game) setGame(b.dataset.v as GameId);
});
els.strategy.addEventListener('change', () => { showStrategyNote(); clearResult(); });
els.example.addEventListener('click', () => { loadText(S.EXAMPLES[game]); clearResult(); });
els.clear.addEventListener('click', () => {
  grid = S.emptyGrid(grid.length, grid[0].length);
  renderEditor();
  syncText();
  clearResult();
});

els.link.addEventListener('click', async () => {
  const hash = S.encodeHash(game, els.text.value, els.strategy.value);
  history.replaceState(null, '', hash);
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Link copied');
  } catch {
    toast('Link is in the address bar');
  }
});

/* --------------------------------------------------------------- solve */
function clearResult(): void {
  stopPlay();
  outcome = null;
  els.result.hidden = true;
  for (const inp of els.editor.querySelectorAll('input.bad')) inp.classList.remove('bad');
}

function markBadCell(msg: string): void {
  const m = msg.match(/Row (\d+), column (\d+)/);
  if (!m) return;
  els.editor.querySelector(`input[data-r="${Number(m[1]) - 1}"][data-c="${Number(m[2]) - 1}"]`)?.classList.add('bad');
}

function runSolve(): void {
  clearResult();
  els.result.hidden = false;
  els.solution.innerHTML = '';
  els.solution.className = 'solution';
  els.steps.hidden = true;
  els.stats.textContent = '';
  try {
    outcome = S.solve(game, els.text.value, els.strategy.value);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    els.verdict.className = 'verdict bad';
    els.verdict.textContent = `This board can’t be read. ${msg}`;
    markBadCell(msg);
    return;
  }
  history.replaceState(null, '', S.encodeHash(game, els.text.value, els.strategy.value));
  els.verdict.className = `verdict ${outcome.verdict === 'unique' ? 'ok' : outcome.verdict === 'none' ? 'bad' : 'warn'}`;
  els.verdict.textContent = S.verdictText(outcome);
  els.verdict.dataset.verdict = outcome.verdict;
  els.stats.textContent = S.statsText(outcome.stats);
  if (outcome.game === 'quiltwork') drawQuilt();
  else if (outcome.steps.length || outcome.verdict !== 'none') setupSteps(outcome);
}

els.solve.addEventListener('click', runSolve);

function drawQuilt(): void {
  if (!outcome || outcome.game !== 'quiltwork' || !outcome.solution) return;
  const { board, solution } = outcome;
  const { rows, cols } = board;
  const colors = colorPatches(solution, rows, cols);
  const owner = new Int32Array(rows * cols).fill(-1);
  solution.forEach((p, k) => p.cells.forEach((i) => (owner[i] = k)));
  const clueAt = new Map(board.clues.map((cl) => [cl.r * cols + cl.c, cl]));
  els.solution.className = 'solution quilt';
  els.solution.style.setProperty('--cols', String(cols));
  els.solution.setAttribute('role', 'img');
  els.solution.setAttribute('aria-label', `Solution: ${solution.length} patches`);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < rows * cols; i++) {
    const r = Math.floor(i / cols), c = i % cols;
    const d = document.createElement('div');
    d.className = 'qcell';
    d.style.setProperty('--fill', PALETTE[colors[owner[i]] % PALETTE.length][0]);
    if (c < cols - 1 && owner[i] !== owner[i + 1]) d.classList.add('sr');
    if (r < rows - 1 && owner[i] !== owner[i + cols]) d.classList.add('sb');
    const cl = clueAt.get(i);
    if (cl) {
      const s = document.createElement('span');
      s.className = 'clue';
      s.textContent = `${cl.showArea ? cl.area : ''}${cl.showBadge ? { square: 's', tall: 't', wide: 'w', free: 'a' }[cl.badge] : ''}` || '?';
      d.append(s);
    }
    frag.append(d);
  }
  els.solution.append(frag);
}

/* ---------------------------------------------------- Twine step-through */
function setupSteps(o: TwineOutcome): void {
  step = 0;
  els.solution.className = 'solution twine';
  els.solution.style.setProperty('--cols', String(o.board.n));
  els.solution.setAttribute('role', 'img');
  els.steps.hidden = o.steps.length === 0;
  els.moveList.innerHTML = '';
  o.steps.forEach((s, k) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s.text.split('. ')[0].replace(/\.$/, '');
    b.addEventListener('click', () => { stopPlay(); showStep(k + 1); });
    li.append(b);
    els.moveList.append(li);
  });
  showStep(0);
}

function boardAt(o: TwineOutcome, k: number): number[] {
  return k < o.steps.length ? o.steps[k].before : applyMove(o.steps[k - 1].before, o.steps[k - 1].move);
}

/** Step k: the board after k merges, with merge k+1 highlighted. */
function showStep(k: number, pop = -1): void {
  if (!outcome || outcome.game !== 'twine') return;
  const o = outcome;
  const total = o.steps.length;
  step = Math.max(0, Math.min(total, k));
  const cells = total ? boardAt(o, step) : o.board.cells;
  const nextMove = step < total ? o.steps[step].move : null;
  els.solution.innerHTML = '';
  const tiles = cells.filter((v) => v !== 0).length;
  els.solution.setAttribute('aria-label', `Board after ${step} of ${total} merges: ${tiles} ${tiles === 1 ? 'tile' : 'tiles'} left`);
  cells.forEach((v, i) => {
    const d = document.createElement('div');
    d.className = 'tcell';
    if (nextMove?.[0] === i) d.classList.add('src');
    if (nextMove?.[1] === i) d.classList.add('dst');
    if (v !== 0) {
      d.classList.add('has-tile');
      const t = document.createElement('span');
      t.className = 'tile';
      t.textContent = tileLabel(v);
      if (v < 0) t.classList.add('wild');
      else {
        const s = tileStyle(v);
        t.style.setProperty('--tc', s.fill);
        t.style.setProperty('--ti', s.ink);
        t.style.setProperty('--size', String(s.size));
      }
      if (i === pop && !reduceMotion()) t.classList.add('pop');
      d.append(t);
    }
    els.solution.append(d);
  });
  els.stepCount.textContent = total ? `Merge ${Math.min(step + 1, total)} of ${total}` : '';
  els.stepText.textContent = step < total ? o.steps[step].text : total ? 'One tile left. Done.' : '';
  els.prev.disabled = step === 0;
  els.next.disabled = step >= total;
  els.play.disabled = step >= total;
  els.moveList.querySelectorAll('li').forEach((li, j) => li.classList.toggle('now', j === step));
}

function advance(): void {
  if (!outcome || outcome.game !== 'twine') return;
  if (step >= outcome.steps.length) { stopPlay(); return; }
  const dst = outcome.steps[step].move[1];
  showStep(step + 1, dst);
  if (step >= outcome.steps.length) stopPlay();
}

function stopPlay(): void {
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
  els.play.textContent = 'Play';
}

els.next.addEventListener('click', () => { stopPlay(); advance(); });
els.prev.addEventListener('click', () => { stopPlay(); showStep(step - 1); });
els.play.addEventListener('click', () => {
  if (timer !== undefined) { stopPlay(); return; }
  els.play.textContent = 'Pause';
  timer = window.setInterval(advance, reduceMotion() ? 1400 : 900);
});

/* ---------------------------------------------------------------- boot */
function fromHash(): boolean {
  const h = S.decodeHash(location.hash);
  if (!h) return false;
  setGame(h.game, true);
  els.strategy.value = h.strategy;
  showStrategyNote();
  loadText(h.text);
  runSolve();
  return true;
}

window.addEventListener('hashchange', () => { fromHash(); });
if (!fromHash()) setGame('quiltwork');
setupPWA();
setupTheme();

declare global { interface Window { SOLVER: { get outcome(): Outcome | null; get step(): number } } }
window.SOLVER = { get outcome() { return outcome; }, get step() { return step; } };

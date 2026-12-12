/* ==========================================================================
   QUILTWORK APP: rendering, input, timer, hints, persistence
   Depends on window.QuiltEngine (src/engine.js).
   ========================================================================== */
(function () {
  'use strict';
  const E = window.QuiltEngine;
  const L = window.QuiltLogic;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  /* Fabric palette: [fill, stitch]. Index = puzzle.colors[clueId]. */
  const PALETTE = [
    ['#f4b6ba', '#c25a62'], ['#f7c79e', '#c0702f'], ['#f3dc87', '#a88a1f'], ['#bcdba7', '#5f8f45'],
    ['#a9dfcf', '#3f8f79'], ['#a9cdee', '#4a7fb3'], ['#bfc1f1', '#5e62bd'], ['#d9b8ec', '#8e58ad'],
    ['#b6e2ee', '#3a8aa3'], ['#f5ad98', '#c25a3e'],
  ];
  const DIFF_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  const DIFF_NOTE = {
    easy: 'Every clue shows its size and shape.',
    medium: 'Some clues hide their size or their shape.',
    hard: 'Clues hide more, and some hide everything.',
  };

  const GLYPHS = {
    square: '<svg class="glyph" viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" rx="2.2"/></svg>',
    tall: '<svg class="glyph" viewBox="0 0 16 16"><rect x="4.5" y="1" width="7" height="14" rx="2"/></svg>',
    wide: '<svg class="glyph" viewBox="0 0 16 16"><rect x="1" y="4.5" width="14" height="7" rx="2"/></svg>',
    free: '<svg class="glyph" viewBox="0 0 16 16"><path d="M3.2 1.5h3.6a1.7 1.7 0 0 1 1.7 1.7v4.3h4.3a1.7 1.7 0 0 1 1.7 1.7v3.6a1.7 1.7 0 0 1-1.7 1.7H3.2a1.7 1.7 0 0 1-1.7-1.7V3.2a1.7 1.7 0 0 1 1.7-1.7z"/></svg>',
  };

  /* ------------------------------------------------------------ storage -- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* private mode */ } },
  };
  const settings = Object.assign(
    { size: 7, difficulty: 'medium', freeform: false, showTimer: true, hardcore: false, sound: true, seenHelp: false },
    store.get('qw-settings', {})
  );
  const saveSettings = () => store.set('qw-settings', settings);

  /* -------------------------------------------------------------- state -- */
  let P = null;               // current puzzle
  let N = 0;
  let clueAt = null;          // cell -> clue id or -1
  let owner = null;           // cell -> patch index in state.patches or -1
  const state = {
    patches: [],              // [{ clue, cells:[...] }]
    undo: [],                 // [{ type:'add'|'remove'|'reset', ... }]
    elapsed: 0,               // ms accumulated
    startedAt: null,          // performance.now() when running
    started: false,
    solved: false,
    hints: 0,
    hint: null,               // { cells, bad }
    autoSolved: false,        // finished by the Solve button (no stats)
  };

  /* ---------------------------------------------------------- elements -- */
  const board = $('#board');
  const preview = $('#preview');
  const previewLabel = $('#preview-label');
  let cellEls = [];

  /* ============================================================ PUZZLE -- */
  function loadPuzzle(code, opts = {}) {
    const parsed = E.parseCode(code, settings);
    if (!parsed) return false;
    cancelSolve();
    settings.size = parsed.size;
    settings.difficulty = parsed.difficulty;
    settings.freeform = parsed.freeform;
    saveSettings();

    P = E.generate({ size: parsed.size, difficulty: parsed.difficulty, freeform: parsed.freeform, code: parsed.code });
    N = P.rows * P.cols;
    clueAt = new Int32Array(N).fill(-1);
    P.clues.forEach((c) => (clueAt[c.r * P.cols + c.c] = c.id));

    Object.assign(state, {
      patches: [], undo: [], elapsed: 0, startedAt: null, started: false, solved: false, hints: 0, hint: null, autoSolved: false,
    });

    // Restore saved progress for this exact board.
    const saved = opts.restore && store.get('qw-progress', null);
    if (saved && saved.code === P.seed) {
      state.patches = (saved.patches || []).filter((p) => p.cells && p.cells.length);
      state.elapsed = saved.elapsed || 0;
      state.hints = saved.hints || 0;
      state.solved = !!saved.solved;
      state.autoSolved = !!saved.autoSolved;
      state.started = state.elapsed > 0 || state.patches.length > 0;
    }

    try { history.replaceState(null, '', '#' + P.seed); } catch (_) { /* file:// in some browsers */ }
    buildBoard();
    render();
    syncChrome();
    tickTimer();
    if (state.started && !state.solved) startClock();
    if (state.solved) { board.classList.add('won'); $('#timer-wrap').classList.add('done'); }
    save();
    return true;
  }

  function newPuzzle(code) {
    closeModals();
    const stitching = $('#stitching');
    stitching.hidden = false;
    // Let the overlay paint before the (usually ~ms) generation runs.
    requestAnimationFrame(() => setTimeout(() => {
      loadPuzzle(code || E.makeCode(settings, E.randomToken()));
      stitching.hidden = true;
    }, 10));
  }

  /* ============================================================= BOARD -- */
  function buildBoard() {
    document.documentElement.style.setProperty('--rows', P.rows);
    document.documentElement.style.setProperty('--cols', P.cols);
    board.dataset.rows = P.rows;
    board.dataset.cols = P.cols;
    board.classList.remove('won');
    $('#timer-wrap').classList.remove('done');
    board.innerHTML = '';
    cellEls = [];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < N; i++) {
      const r = (i / P.cols) | 0, c = i % P.cols;
      const el = document.createElement('div');
      el.className = 'cell';
      el.dataset.i = i;
      el.dataset.r = r;
      el.dataset.c = c;
      el.setAttribute('role', 'gridcell');
      if (c === P.cols - 1) el.dataset.cLast = '';
      if (r === P.rows - 1) el.dataset.rLast = '';
      el.style.setProperty('--d', r + c);
      el.innerHTML = '<div class="fill"></div><div class="stitch"></div>' +
        '<i class="notch tl"></i><i class="notch tr"></i><i class="notch bl"></i><i class="notch br"></i>';
      const id = clueAt[i];
      if (id >= 0) {
        const cl = P.clues[id];
        el.dataset.clue = id;
        el.appendChild(clueChip(cl));
        el.setAttribute('aria-label', clueLabel(cl));
      }
      cellEls.push(el);
      frag.appendChild(el);
    }
    board.appendChild(frag);
  }

  function clueChip(cl) {
    const chip = document.createElement('span');
    chip.className = 'clue';
    const num = cl.showArea ? `<span class="num">${cl.area}</span>` : '';
    const glyph = cl.showBadge ? GLYPHS[cl.badge] : '';
    if (!num && !glyph) { chip.classList.add('unknown'); chip.innerHTML = '<span class="num">?</span>'; }
    else { chip.innerHTML = num + glyph; if (!num) chip.classList.add('only-glyph'); }
    return chip;
  }
  function clueLabel(cl) {
    const parts = [];
    if (cl.showArea) parts.push(cl.area + ' squares');
    if (cl.showBadge) parts.push({ square: 'square', tall: 'tall', wide: 'wide', free: 'any shape' }[cl.badge]);
    return 'Clue: ' + (parts.join(', ') || 'unknown');
  }

  /* Recompute ownership and repaint every cell (≤100 cells: cheap). */
  function render(popPatch) {
    owner = new Int32Array(N).fill(-1);
    state.patches.forEach((p, pi) => p.cells.forEach((i) => (owner[i] = pi)));
    const C = P.cols;
    const same = (i, j) => j >= 0 && j < N && owner[j] === owner[i];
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
        if (t) cls.push('jt'); if (b) cls.push('jb'); if (l) cls.push('jl'); if (rr) cls.push('jr');
        if (t && l && !same(i, i - C - 1)) cls.push('ntl');
        if (t && rr && !same(i, i - C + 1)) cls.push('ntr');
        if (b && l && !same(i, i + C - 1)) cls.push('nbl');
        if (b && rr && !same(i, i + C + 1)) cls.push('nbr');
        if (!patchOk(p)) cls.push('warn');
        if (popPatch === p) cls.push('pop');
        el.dataset.patch = p.clue;
      } else {
        delete el.dataset.patch;
      }
      if (state.hint && state.hint.cells.includes(i)) {
        const hc = state.hint.cells;
        cls.push(state.hint.bad ? 'hint-bad' : 'hint');
        if (r > 0 && hc.includes(i - C)) cls.push('hjt');
        if (r < P.rows - 1 && hc.includes(i + C)) cls.push('hjb');
        if (c > 0 && hc.includes(i - 1)) cls.push('hjl');
        if (c < C - 1 && hc.includes(i + 1)) cls.push('hjr');
      }
      el.className = cls.join(' ');
    }
    const placed = state.patches.length;
    $('#progress').textContent = state.autoSolved
      ? `Solved by the solver: all ${P.clues.length} patches`
      : state.solved ? `All ${P.clues.length} patches stitched`
      : `${placed} of ${P.clues.length} patches placed`;
    const busy = !!solving;
    $('#btn-undo').disabled = !state.undo.length || state.solved || busy;
    $('#btn-reset').disabled = !state.patches.length || state.solved || busy;
    $('#btn-hint').disabled = state.solved || busy;
    $('#btn-solve').disabled = state.solved && !busy;
  }

  const patchOk = (p) => E.satisfiesVisible(p.cells, P.clues[p.clue], P.cols);

  /* ============================================================= INPUT -- */
  let drag = null;

  function cellFromPoint(x, y, clamp) {
    const rect = board.getBoundingClientRect();
    let c = Math.floor(((x - rect.left) / rect.width) * P.cols);
    let r = Math.floor(((y - rect.top) / rect.height) * P.rows);
    if (clamp) { c = Math.max(0, Math.min(P.cols - 1, c)); r = Math.max(0, Math.min(P.rows - 1, r)); }
    else if (c < 0 || r < 0 || c >= P.cols || r >= P.rows) return -1;
    return r * P.cols + c;
  }

  board.addEventListener('pointerdown', (e) => {
    if (state.solved || solving || drag || e.button > 0) return;
    const cell = cellFromPoint(e.clientX, e.clientY, false);
    if (cell < 0) return;
    e.preventDefault();
    audio.unlock();
    try { board.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
    const id = clueAt[cell];
    const paint = id >= 0 && owner[cell] < 0 && P.clues[id].showBadge && P.clues[id].badge === 'free';
    drag = { id: e.pointerId, start: cell, cur: cell, moved: false, mode: paint ? 'paint' : 'rect', path: [cell] };
    clearHint();
    if (!state.started) { state.started = true; startClock(); }
    updatePreview();
  });

  board.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const cell = cellFromPoint(e.clientX, e.clientY, drag.mode === 'rect');
    if (cell < 0 || cell === drag.cur) return;
    drag.moved = true;
    if (drag.mode === 'paint') paintTo(cell);
    else drag.cur = cell;
    updatePreview();
  });

  const endDrag = (e, cancelled) => {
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
    const cells = dragCells(d);
    const v = validate(cells);
    if (v.ok) addPatch({ clue: v.clue, cells: cells.slice().sort((a, b) => a - b) });
    else { reject(v.reason); render(); }
  };
  board.addEventListener('pointerup', (e) => endDrag(e, false));
  board.addEventListener('pointercancel', (e) => endDrag(e, true));
  board.addEventListener('lostpointercapture', (e) => { if (drag && e.pointerId === drag.id) endDrag(e, false); });
  board.addEventListener('contextmenu', (e) => e.preventDefault());

  /* Freeform painting: drag through cells to add them. Moving back over the
     shape never erases (so T and plus shapes can be painted); the shape stops
     growing at the clue's size. Mistakes: tap the patch to remove it. */
  function paintTo(target) {
    const C = P.cols;
    const cl = P.clues[clueAt[drag.start]];
    const cap = cl.showArea ? cl.area : Infinity;
    let guard = 0;
    while (drag.cur !== target && guard++ < 64) {
      const cr = (drag.cur / C) | 0, cc = drag.cur % C, tr = (target / C) | 0, tc = target % C;
      const step = Math.abs(tr - cr) >= Math.abs(tc - cc) ? drag.cur + Math.sign(tr - cr) * C : drag.cur + Math.sign(tc - cc);
      drag.cur = step;
      if (drag.path.includes(step)) continue;
      if (drag.path.length >= cap || owner[step] >= 0) continue;   // full, or another patch
      const touches = drag.path.some((q) => q === step - C || q === step + C ||
        (q === step - 1 && step % C !== 0) || (q === step + 1 && q % C !== 0));
      if (touches) drag.path.push(step);
    }
  }

  function dragCells(d) {
    if (d.mode === 'paint') return d.path.slice();
    const C = P.cols;
    const r0 = Math.min((d.start / C) | 0, (d.cur / C) | 0), r1 = Math.max((d.start / C) | 0, (d.cur / C) | 0);
    const c0 = Math.min(d.start % C, d.cur % C), c1 = Math.max(d.start % C, d.cur % C);
    const out = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * C + c);
    return out;
  }

  function validate(cells) {
    let clue = -1, clues = 0, overlap = false;
    for (const i of cells) {
      if (owner[i] >= 0) overlap = true;
      if (clueAt[i] >= 0) { clues++; clue = clueAt[i]; }
    }
    if (overlap) return { ok: false, reason: 'Patches can’t overlap. Tap a patch to remove it.' };
    if (clues === 0) return { ok: false, reason: 'Every patch needs a clue.' };
    if (clues > 1) return { ok: false, reason: 'Only one clue per patch.' };
    return { ok: true, clue };
  }

  function updatePreview() {
    if (!drag) return;
    const cells = dragCells(drag);
    const v = validate(cells);
    const C = P.cols;
    cellEls.forEach((el) => el.classList.remove('paint', 'paint-bad'));
    let label;
    const matched = v.ok && E.satisfiesVisible(cells, P.clues[v.clue], C);
    if (drag.mode === 'paint') {
      cells.forEach((i) => { cellEls[i].classList.add('paint'); if (!v.ok) cellEls[i].classList.add('paint-bad'); });
      const cl = P.clues[clueAt[drag.start]];
      label = cl.showArea ? `${cells.length} / ${cl.area}` : `${cells.length}`;
    } else {
      const b = E.bbox(cells, C);
      label = `${b.w} × ${b.h} = ${b.w * b.h}`;
    }
    const b = E.bbox(cells, C);
    const rect = board.getBoundingClientRect();
    const cw = rect.width / P.cols, ch = rect.height / P.rows;
    preview.hidden = false;
    preview.classList.toggle('bad', !v.ok);
    preview.classList.toggle('paint-mode', drag.mode === 'paint');
    const off = board.offsetLeft;
    preview.style.left = off + b.c0 * cw + 'px';
    preview.style.top = board.offsetTop + b.r0 * ch + 'px';
    preview.style.width = b.w * cw + 'px';
    preview.style.height = b.h * ch + 'px';
    previewLabel.innerHTML = label + (matched ? '<span class="ok">✓</span>' : '');
    previewLabel.classList.toggle('below', b.r0 === 0);
  }
  function hidePreview() {
    preview.hidden = true;
    cellEls.forEach((el) => el.classList.remove('paint', 'paint-bad'));
  }

  function reject(msg) {
    board.classList.remove('shake');
    void board.offsetWidth;
    board.classList.add('shake');
    audio.play('bad');
    if (navigator.vibrate) try { navigator.vibrate(30); } catch (_) { /* ignore */ }
    toast(msg);
  }

  /* ========================================================== ACTIONS -- */
  function addPatch(p, silent) {
    state.patches.push(p);
    if (!silent) state.undo.push({ type: 'add', patch: p });
    render(p);
    audio.play(patchOk(p) ? 'place' : 'placeWarn');
    save();
    checkWin();
  }
  function removePatch(pi) {
    const [p] = state.patches.splice(pi, 1);
    state.undo.push({ type: 'remove', patch: p });
    clearHint();
    render();
    audio.play('remove');
    save();
  }
  function undo() {
    if (solving) return;
    const a = state.undo.pop();
    if (!a || state.solved) return;
    if (a.type === 'add') state.patches = state.patches.filter((p) => p !== a.patch);
    else if (a.type === 'remove') state.patches.push(a.patch);
    else if (a.type === 'reset') state.patches = a.patches.slice();
    clearHint();
    render();
    audio.play('remove');
    save();
  }
  function reset() {
    if (!state.patches.length || state.solved) return;
    state.undo.push({ type: 'reset', patches: state.patches.slice() });
    state.patches = [];
    clearHint();
    render();
    audio.play('remove');
    save();
    toast('Board cleared. Undo brings it back.');
  }

  /* Hint: point at a wrong patch first, otherwise reveal one correct patch. */
  function hint() {
    if (state.solved || settings.hardcore) return;
    const key = (cells) => cells.slice().sort((a, b) => a - b).join(',');
    const truth = new Map(P.solution.map((s) => [s.clue, key(s.cells)]));
    const wrong = state.patches.find((p) => truth.get(p.clue) !== key(p.cells));
    state.hints++;
    if (!state.started) { state.started = true; startClock(); }
    if (wrong) {
      state.hint = { cells: wrong.cells.slice(), bad: true };
      toast('This patch isn’t part of the solution.');
    } else {
      // Ask the logic solver for the next thing you can be SURE of, and why.
      const step = L.nextStep(P.rows, P.cols, P.clues, state.patches);
      if (step) {
        state.hint = { cells: step.cells.slice(), bad: false, clue: step.clue };
        showReason(L.explain(step, P) + ' Draw over the glow.');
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
  function clearHint() { if (state.hint) { state.hint = null; } if (!solving) hideReason(); }

  function showReason(html) { $('#reason-text').innerHTML = html; $('#reason').hidden = false; }
  function hideReason() { $('#reason').hidden = true; }

  /* ============================================================ SOLVE -- */
  // Tap once to arm, again to run. While it runs the button skips to the end.
  let solving = null, solveArmed = null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const escapeHtml = (t) => t.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));

  async function solveBoard() {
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
    const run = (solving = { skip: false });
    stopClock();
    state.hint = null;
    $('#solve-label').textContent = 'Skip';
    board.classList.add('solving');

    // 1. Lift any patches that are not part of the solution.
    const key = (cells) => cells.slice().sort((a, b) => a - b).join(',');
    const truth = new Map(P.solution.map((x) => [x.clue, key(x.cells)]));
    const wrong = state.patches.filter((p) => truth.get(p.clue) !== key(p.cells));
    if (wrong.length) {
      showReason(`Lifting ${wrong.length} patch${wrong.length > 1 ? 'es that don’t' : ' that doesn’t'} belong.`);
      state.hint = { cells: [].concat(...wrong.map((p) => p.cells)), bad: true };
      render();
      if (!run.skip) await sleep(700);
      state.patches = state.patches.filter((p) => !wrong.includes(p));
      state.hint = null;
      render();
      audio.play('remove');
    }

    // 2. Let the logic solver finish from here, one explained step at a time.
    const res = L.logicalSolve(P.rows, P.cols, P.clues, { given: state.patches });
    const steps = res.solved ? res.steps
      : P.solution.filter((x) => !state.patches.some((p) => p.clue === x.clue)).map((x) => Object.assign({ rule: 'given' }, x));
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
      const p = { clue: st.clue, cells: st.cells.slice().sort((a, b) => a - b) };
      state.patches.push(p);
      state.hint = null;
      if (!run.skip) { render(p); audio.play('place'); await sleep(200); }
    }

    // 3. Done: lock the board, no stats for a solver finish.
    solving = null;
    state.solved = true;
    state.autoSolved = true;
    state.undo = [];
    $('#solve-label').textContent = 'Solve';
    board.classList.remove('solving');
    board.classList.add('won');
    render();
    const rating = res.solved ? res.rating : 'Fiendish';
    showReason(`Solved in ${steps.length} step${steps.length === 1 ? '' : 's'}. This board needs <b>${rating}</b> logic.`);
    audio.play('win');
    save();
  }
  function disarmSolve() {
    clearTimeout(solveArmed);
    solveArmed = null;
    $('#btn-solve').classList.remove('armed');
    if (!solving) $('#solve-label').textContent = 'Solve';
  }
  function cancelSolve() {
    solving = null;
    disarmSolve();
    board.classList.remove('solving');
    hideReason();
  }

  /* =============================================================== WIN -- */
  function checkWin() {
    let covered = 0;
    for (let i = 0; i < N; i++) if (owner[i] >= 0) covered++;
    if (covered !== N) return;
    if (!state.patches.every(patchOk)) return;
    if (state.patches.length !== P.clues.length) return;
    win();
  }

  function win() {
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
    setTimeout(() => confetti(), 250);
    setTimeout(() => showWin(ms, rec), 850);
  }

  function showWin(ms, rec) {
    $('#win-time').textContent = fmt(ms);
    $('#win-sub').textContent = modeText();
    const facts = [];
    facts.push(`<span>${P.clues.length} patches</span>`);
    facts.push(`<span>${state.hints ? state.hints + ' hint' + (state.hints > 1 ? 's' : '') : 'No hints'}</span>`);
    const lr = L.logicalSolve(P.rows, P.cols, P.clues);
    if (lr.solved) facts.push(`<span>${lr.rating} logic</span>`);
    if (rec && rec.pb) facts.push('<span class="pb">★ New best</span>');
    else if (rec && rec.best != null) facts.push(`<span>Best ${fmt(rec.best)}</span>`);
    $('#win-facts').innerHTML = facts.join('');
    $('#share-preview').textContent = shareText(ms);
    openModal('win-modal');
  }

  function shareText(ms) {
    // Colour the solved quilt with 7 emoji so neighbouring patches differ.
    const SQ = ['🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '🟫'];
    const own = new Int32Array(N);
    P.solution.forEach((s) => s.cells.forEach((i) => (own[i] = s.clue)));
    const adj = P.clues.map(() => new Set());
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
    return `Quiltwork 🧵 ${modeText()}\n⏱ ${fmt(ms)} · ${state.hints ? state.hints + ' hint' + (state.hints > 1 ? 's' : '') : 'no hints'}\n${grid}Seed ${P.seed}`;
  }

  function confetti() {
    const host = $('#confetti');
    host.innerHTML = '';
    const n = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 70;
    for (let k = 0; k < n; k++) {
      const i = document.createElement('i');
      const [fill] = PALETTE[k % PALETTE.length];
      i.style.left = Math.random() * 100 + 'vw';
      i.style.background = fill;
      i.style.width = 6 + Math.random() * 8 + 'px';
      i.style.height = 6 + Math.random() * 8 + 'px';
      i.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px');
      i.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
      i.style.animationDuration = 1.8 + Math.random() * 1.6 + 's';
      i.style.animationDelay = Math.random() * .4 + 's';
      host.appendChild(i);
    }
    setTimeout(() => (host.innerHTML = ''), 4200);
  }

  /* ============================================================= TIMER -- */
  let timerHandle = null;
  const now = () => performance.now();
  function elapsedNow() { return state.elapsed + (state.startedAt != null ? now() - state.startedAt : 0); }
  function startClock() {
    if (state.startedAt != null || state.solved) return;
    state.startedAt = now();
    clearInterval(timerHandle);
    timerHandle = setInterval(tickTimer, 250);
  }
  function stopClock() {
    if (state.startedAt != null) { state.elapsed += now() - state.startedAt; state.startedAt = null; }
    clearInterval(timerHandle);
    timerHandle = null;
    tickTimer();
  }
  function tickTimer() { $('#timer').textContent = fmt(elapsedNow()); }
  function fmt(ms) {
    const s = Math.floor(ms / 1000), m = Math.floor(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
  }
  // Pause while the tab is hidden; resume on return.
  document.addEventListener('visibilitychange', () => {
    if (!P || state.solved || !state.started) return;
    if (document.hidden) { stopClock(); save(); }
    else startClock();
  });
  window.addEventListener('pagehide', () => save());

  /* ============================================================= STATS -- */
  function statKey() { return `${P.size}-${P.difficulty}${P.freeform ? '-f' : ''}`; }
  function recordStats(ms) {
    const s = store.get('qw-stats', { solved: 0, totalMs: 0, noHint: 0, best: {}, solvedSeeds: [] });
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
  function renderStats() {
    const s = store.get('qw-stats', { solved: 0, totalMs: 0, noHint: 0, best: {} });
    $('#stat-tiles').innerHTML =
      `<div class="tile"><b>${s.solved}</b><span>Solved</span></div>` +
      `<div class="tile"><b>${s.solved ? fmt(s.totalMs / s.solved) : '–'}</b><span>Avg time</span></div>` +
      `<div class="tile"><b>${s.noHint || 0}</b><span>No-hint wins</span></div>`;
    let html = '<div class="h"></div><div class="h">Easy</div><div class="h">Medium</div><div class="h">Hard</div>';
    for (const size of E.SIZES) {
      html += `<div class="rh">${size}×${size}</div>`;
      for (const d of ['easy', 'medium', 'hard']) {
        const vals = [s.best[`${size}-${d}`], s.best[`${size}-${d}-f`]].filter((v) => v != null);
        const v = vals.length ? Math.min(...vals) : null;
        html += `<div class="v${v == null ? ' none' : ''}">${v == null ? '–' : fmt(v)}</div>`;
      }
    }
    $('#best-table').innerHTML = html;
  }

  /* ======================================================= PERSISTENCE -- */
  function save() {
    if (!P) return;
    store.set('qw-progress', {
      code: P.seed, patches: state.patches, elapsed: Math.round(elapsedNow()), hints: state.hints, solved: state.solved, autoSolved: state.autoSolved,
    });
  }

  /* ============================================================ CHROME -- */
  function modeText() { return `${P.cols}×${P.rows} · ${DIFF_LABEL[P.difficulty]}${P.freeform ? ' · Any-shape' : ''}`; }
  function syncChrome() {
    $('#mode-chip').textContent = modeText();
    $('#seed-text').textContent = P.seed;
    $('#timer-wrap').classList.toggle('hidden-timer', !settings.showTimer);
    $('#btn-hint').classList.toggle('hidden', !!settings.hardcore);
    $('#btn-solve').classList.toggle('hidden', !!settings.hardcore);
    $('.controls .row').style.gridTemplateColumns = settings.hardcore ? 'repeat(2, 1fr)' : '';
    $$('#seg-size button').forEach((b) => b.classList.toggle('on', +b.dataset.v === settings.size));
    $$('#seg-diff button').forEach((b) => b.classList.toggle('on', b.dataset.v === settings.difficulty));
    $('#diff-note').textContent = DIFF_NOTE[settings.difficulty];
    $('#opt-freeform').checked = settings.freeform;
    $('#opt-timer').checked = settings.showTimer;
    $('#opt-hardcore').checked = settings.hardcore;
    $('#opt-sound').checked = settings.sound;
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1900);
  }

  function openModal(id) { closeModals(); $('#' + id).classList.add('open'); }
  function closeModals() { $$('.modal.open').forEach((m) => m.classList.remove('open')); }
  $$('.modal').forEach((m) => {
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) m.classList.remove('open'); });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModals();
    if (e.target.tagName === 'INPUT') return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  });

  async function copy(text, okMsg) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); }
    catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(okMsg); } catch (__) { toast(text); }
      ta.remove();
    }
  }

  /* ------------------------------------------------------------- wiring -- */
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-reset').addEventListener('click', reset);
  $('#btn-hint').addEventListener('click', hint);
  $('#btn-solve').addEventListener('click', solveBoard);
  $('#btn-new').addEventListener('click', () => newPuzzle());
  $('#btn-win-new').addEventListener('click', () => newPuzzle());
  $('#btn-help').addEventListener('click', () => openModal('help-modal'));
  $('#btn-settings').addEventListener('click', () => { syncChrome(); openModal('settings-modal'); });
  $('#btn-stats').addEventListener('click', () => { renderStats(); openModal('stats-modal'); });
  $('#seed-chip').addEventListener('click', () => copy(P.seed, `Seed ${P.seed} copied`));
  $('#btn-share').addEventListener('click', () => copy(shareText(state.elapsed), 'Result copied. Go brag.'));
  $('#btn-reset-stats').addEventListener('click', () => {
    if (confirm('Reset all statistics?')) { store.set('qw-stats', { solved: 0, totalMs: 0, noHint: 0, best: {}, solvedSeeds: [] }); renderStats(); }
  });

  $$('#seg-size button').forEach((b) => b.addEventListener('click', () => {
    settings.size = +b.dataset.v; saveSettings(); syncChrome(); newPuzzleKeepSettings();
  }));
  $$('#seg-diff button').forEach((b) => b.addEventListener('click', () => {
    settings.difficulty = b.dataset.v; saveSettings(); syncChrome(); newPuzzleKeepSettings();
  }));
  $('#opt-freeform').addEventListener('change', (e) => { settings.freeform = e.target.checked; saveSettings(); newPuzzleKeepSettings(); });
  $('#opt-timer').addEventListener('change', (e) => { settings.showTimer = e.target.checked; saveSettings(); syncChrome(); });
  $('#opt-hardcore').addEventListener('change', (e) => { settings.hardcore = e.target.checked; saveSettings(); syncChrome(); });
  $('#opt-sound').addEventListener('change', (e) => { settings.sound = e.target.checked; saveSettings(); if (settings.sound) audio.play('place'); });
  $('#seed-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#seed-input').value;
    const parsed = E.parseCode(v, settings);
    if (!parsed) { toast('Enter a seed like 7M-K3F9QZ'); return; }
    $('#seed-input').value = '';
    newPuzzle(parsed.code);
  });

  // Regenerate in place (settings sheet stays open so you can keep tweaking).
  function newPuzzleKeepSettings() {
    loadPuzzle(E.makeCode(settings, E.randomToken()));
  }

  window.addEventListener('hashchange', () => {
    const code = decodeURIComponent(location.hash.slice(1));
    if (code && P && code.toUpperCase() !== P.seed) loadPuzzle(code);
  });
  window.addEventListener('resize', () => { if (drag) updatePreview(); });

  /* ============================================================= AUDIO -- */
  // Tiny synthesized sounds: no asset files, works offline.
  const audio = (() => {
    let ctx = null;
    const ensure = () => {
      if (!settings.sound) return null;
      if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { return null; } }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    };
    function tone(f0, f1, dur, type = 'sine', vol = 0.12, delay = 0) {
      const c = ensure(); if (!c) return;
      const t = c.currentTime + delay;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(c.destination);
      o.start(t); o.stop(t + dur + 0.02);
    }
    const sounds = {
      place: () => { tone(520, 880, 0.12, 'sine', 0.11); tone(1040, 1300, 0.08, 'triangle', 0.03, 0.02); },
      placeWarn: () => tone(420, 520, 0.12, 'sine', 0.09),
      remove: () => tone(600, 300, 0.1, 'sine', 0.07),
      bad: () => tone(180, 120, 0.16, 'triangle', 0.09),
      hint: () => { tone(880, 880, 0.09, 'sine', 0.06); tone(1320, 1320, 0.12, 'sine', 0.05, 0.08); },
      win: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, f * 1.01, 0.35, 'triangle', 0.09, k * 0.09)),
    };
    return { play: (n) => { try { sounds[n] && sounds[n](); } catch (_) { /* ignore */ } }, unlock: () => ensure() };
  })();

  /* ============================================================== BOOT -- */
  const fromHash = decodeURIComponent(location.hash.slice(1));
  const saved = store.get('qw-progress', null);
  const bootCode = (fromHash && E.parseCode(fromHash, settings)) ? fromHash
    : saved && saved.code && !saved.solved ? saved.code
    : E.makeCode(settings, E.randomToken());
  loadPuzzle(bootCode, { restore: true });
  if (!settings.seenHelp) { settings.seenHelp = true; saveSettings(); openModal('help-modal'); }

  // Test / debugging hook (read-only snapshot accessors + actions).
  window.QW = {
    get puzzle() { return P; },
    get state() { return state; },
    elapsed: () => elapsedNow(),
    load: (code) => loadPuzzle(code),
    newPuzzle: () => loadPuzzle(E.makeCode(settings, E.randomToken())),
    settings,
  };
})();

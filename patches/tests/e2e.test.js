/* End-to-end tests: drives the real page in Chromium with real pointer input.
 * Plain Node + Playwright library + assert (no test-runner dependency).
 *   Run:  node tests/e2e.test.js            (serves ../ on a random port)
 */
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };

function serve() {
  const server = http.createServer((req, res) => {
    const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].split('#')[0]).replace(/^\/$/, '/index.html'));
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((r) => server.listen(0, () => r(server)));
}

let browser, base, passed = 0, failed = 0;
async function test(name, fn) {
  const t = Date.now();
  const ctx = await browser.newContext({ viewport: { width: 480, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await fn(page, ctx);
    assert.deepStrictEqual(errors, [], 'no page errors');
    passed++;
    console.log(`  ✓ ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 4).join('\n    ')}`);
    await page.screenshot({ path: path.join(__dirname, `fail-${passed + failed}.png`) }).catch(() => {});
  } finally {
    await ctx.close();
  }
}

/* --------------------------------------------------------------- helpers */
async function open(page, code) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('init')) {
      sessionStorage.setItem('init', '1');
      localStorage.setItem('qw-settings', JSON.stringify({ seenHelp: true, sound: false }));
    }
  });
  await page.goto(base + '/index.html' + (code ? '#' + code : ''));
  await page.waitForFunction(() => window.QW && window.QW.puzzle);
}
const puzzle = (page) => page.evaluate(() => {
  const p = QW.puzzle;
  return { rows: p.rows, cols: p.cols, seed: p.seed, clues: p.clues, solution: p.solution, difficulty: p.difficulty, freeform: p.freeform };
});
async function geom(page) {
  const box = await page.locator('#board').boundingBox();
  const { rows, cols } = await puzzle(page);
  const cw = box.width / cols, ch = box.height / rows;
  return (i) => ({ x: box.x + ((i % cols) + 0.5) * cw, y: box.y + (Math.floor(i / cols) + 0.5) * ch });
}
async function drag(page, from, to, steps = 5) {
  const at = await geom(page);
  const a = at(from), b = at(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}
async function paint(page, cellsPath) {
  const at = await geom(page);
  const a = at(cellsPath[0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (const c of cellsPath.slice(1)) { const p = at(c); await page.mouse.move(p.x, p.y, { steps: 2 }); }
  await page.mouse.up();
}
async function tap(page, cell) {
  const at = await geom(page);
  const p = at(cell);
  await page.mouse.click(p.x, p.y);
}
/** A walk through a connected cell set that starts at `start` (may revisit). */
function walk(cells, start, cols) {
  const set = new Set(cells), seen = new Set(), out = [];
  (function dfs(c) {
    seen.add(c); out.push(c);
    const nb = [c - cols, c + cols, c % cols ? c - 1 : -1, c % cols < cols - 1 ? c + 1 : -1];
    for (const n of nb) if (set.has(n) && !seen.has(n)) { dfs(n); out.push(c); }
  })(start);
  return out;
}
async function playPatch(page, P, s) {
  const cl = P.clues[s.clue];
  if (cl.badge === 'free' && cl.showBadge) return paint(page, walk(s.cells, cl.r * P.cols + cl.c, P.cols));
  return drag(page, s.cells[0], s.cells[s.cells.length - 1]);
}
const patchCount = (page) => page.evaluate(() => QW.state.patches.length);
const cellState = (page, i) => page.evaluate((i) => {
  const el = document.querySelector(`.cell[data-i="${i}"]`);
  return { inPatch: el.classList.contains('in-patch'), bg: getComputedStyle(el.querySelector('.fill')).backgroundColor, patch: el.dataset.patch };
}, i);
/** Two clue cells in the same row or column with nothing else between: a 2-clue drag. */
function twoClueDrag(P) {
  const clues = P.clues.map((c) => c.r * P.cols + c.c);
  for (const a of clues) for (const b of clues) if (a < b) return [a, b];
  return null;
}
const boardSig = (page) => page.evaluate(() => JSON.stringify(QW.puzzle.clues.map((c) => [c.r, c.c, c.area, c.badge, c.showArea, c.showBadge])));

/* ================================================================ TESTS */
(async () => {
  const server = await serve();
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
  console.log('\nE2E (Chromium, real pointer events)');

  await test('(1) page loads, board renders with the right cell and clue counts', async (page) => {
    await open(page, '7M-ALPHA1');
    const P = await puzzle(page);
    assert.strictEqual(P.rows, 7); assert.strictEqual(P.cols, 7);
    assert.strictEqual(await page.locator('#board .cell').count(), 49);
    assert.strictEqual(await page.locator('#board .cell[data-clue]').count(), P.clues.length);
    assert.strictEqual(await page.locator('#board .clue').count(), P.clues.length);
    assert.strictEqual(await page.locator('#seed-text').textContent(), '7M-ALPHA1');
    assert.strictEqual(await page.locator('#mode-chip').textContent(), '7×7 · Medium');
    assert.match(await page.locator('#progress').textContent(), new RegExp(`0 of ${P.clues.length}`));
    // cells are square
    const b = await page.locator('.cell').first().boundingBox();
    assert.ok(Math.abs(b.width - b.height) < 1, 'square cells');
  });

  await test('(2) drag-draw a valid patch: it commits and cells change colour', async (page) => {
    await open(page, '7E-BRAVO2');
    const P = await puzzle(page);
    const s = P.solution.find((x) => P.clues[x.clue].badge !== 'free');
    const before = await cellState(page, s.cells[0]);
    assert.strictEqual(before.inPatch, false);
    await drag(page, s.cells[0], s.cells[s.cells.length - 1]);
    assert.strictEqual(await patchCount(page), 1);
    for (const i of s.cells) {
      const st = await cellState(page, i);
      assert.ok(st.inPatch, 'cell in patch'); assert.strictEqual(+st.patch, s.clue);
    }
    await page.waitForTimeout(250);
    const after = await cellState(page, s.cells[0]);
    assert.notStrictEqual(after.bg, 'rgba(0, 0, 0, 0)', 'patch has a fill colour');
    assert.match(await page.locator('#progress').textContent(), /^1 of/);
  });

  await test('(3) an invalid patch (two clues) is rejected with a shake', async (page) => {
    await open(page, '7E-CHARL3');
    const P = await puzzle(page);
    const [a, b] = twoClueDrag(P);
    await drag(page, a, b);
    assert.strictEqual(await patchCount(page), 0);
    assert.ok(await page.locator('#board.shake').count() === 1, 'board shook');
    assert.match(await page.locator('#toast').textContent(), /one clue/i);
    // zero clues is rejected too: find an empty 1x2 rectangle with no clue
    const clueSet = new Set(P.clues.map((c) => c.r * P.cols + c.c));
    let pair = null;
    for (let i = 0; i < P.rows * P.cols - 1 && !pair; i++) if (i % P.cols < P.cols - 1 && !clueSet.has(i) && !clueSet.has(i + 1)) pair = [i, i + 1];
    await drag(page, pair[0], pair[1]);
    assert.strictEqual(await patchCount(page), 0);
    assert.match(await page.locator('#toast').textContent(), /needs a clue/i);
  });

  await test('    overlapping a placed patch is rejected; the preview turns red mid-drag', async (page) => {
    await open(page, '7E-OVRLAP');
    const P = await puzzle(page);
    const s = P.solution.find((x) => x.cells.length >= 2);
    await drag(page, s.cells[0], s.cells[s.cells.length - 1]);
    assert.strictEqual(await patchCount(page), 1);
    // start a drag from a neighbouring free cell into the placed patch, check preview mid-drag
    const at = await geom(page);
    const other = P.solution.find((x) => x !== s);
    const a = at(other.cells[0]), b = at(s.cells[0]);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 });
    assert.ok(await page.locator('#preview.bad').isVisible(), 'red preview');
    await page.mouse.up();
    assert.strictEqual(await patchCount(page), 1);
  });

  await test('    the drag preview shows live dimensions "w × h = area"', async (page) => {
    await open(page, '8E-PREVW1');
    const P = await puzzle(page);
    const s = P.solution.find((x) => P.clues[x.clue].badge === 'wide' && x.cells.length >= 4);
    const at = await geom(page);
    const a = at(s.cells[0]), b = at(s.cells[s.cells.length - 1]);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 });
    const label = await page.locator('#preview-label').textContent();
    const w = (s.cells[s.cells.length - 1] % P.cols) - (s.cells[0] % P.cols) + 1, h = s.cells.length / w;
    assert.strictEqual(label, `${w} × ${h} = ${s.cells.length}✓`);
    assert.ok(!(await page.locator('#preview.bad').count()));
    await page.mouse.up();
  });

  await test('(4) tapping a placed patch removes it', async (page) => {
    await open(page, '7E-DELTA4');
    const P = await puzzle(page);
    const s = P.solution[0];
    await playPatch(page, P, s);
    assert.strictEqual(await patchCount(page), 1);
    await tap(page, s.cells[s.cells.length - 1]);
    assert.strictEqual(await patchCount(page), 0);
    assert.strictEqual((await cellState(page, s.cells[0])).inPatch, false);
  });

  for (const code of ['7M-ECHO55', '6HF-FOXTR6', '10H-GOLF77']) {
    await test(`(5) playing the full stored solution wins and stops the timer [${code}]`, async (page) => {
      await open(page, code);
      const P = await puzzle(page);
      await playPatch(page, P, P.solution[0]);
      await page.waitForTimeout(1100);                       // let the clock tick past 0:01
      for (const s of P.solution.slice(1)) await playPatch(page, P, s);
      await page.locator('#win-modal.open').waitFor({ timeout: 3000 });
      assert.strictEqual(await page.evaluate(() => QW.state.solved), true);
      assert.match(await page.locator('#progress').textContent(), /All \d+ patches stitched/);
      const t1 = await page.locator('#timer').textContent();
      const e1 = await page.evaluate(() => QW.elapsed());
      assert.ok(e1 >= 1000, 'timer ran: ' + e1);
      await page.waitForTimeout(1300);
      assert.strictEqual(await page.locator('#timer').textContent(), t1, 'timer stopped');
      assert.strictEqual(await page.evaluate(() => QW.elapsed()), e1, 'elapsed frozen');
      assert.strictEqual(await page.locator('#win-time').textContent(), t1);
      const share = await page.locator('#share-preview').textContent();
      assert.match(share, new RegExp(`Seed ${code}`));
      assert.strictEqual(share.split('\n').filter((l) => /^[🟥🟧🟨🟩🟦🟪🟫]+$/u.test(l)).length, P.rows, 'emoji grid rows');
      // board is locked after a win
      await drag(page, P.solution[0].cells[0], P.solution[0].cells[0]);
      assert.strictEqual(await patchCount(page), P.solution.length);
    });
  }

  await test('(6) Hint highlights cells that belong to the solution', async (page) => {
    await open(page, '7H-HOTEL8');
    const P = await puzzle(page);
    await page.click('#btn-hint');
    const hinted = await page.$$eval('.cell.hint', (els) => els.map((e) => +e.dataset.i));
    assert.ok(hinted.length >= 1, 'something highlighted');
    const sol = P.solution.find((s) => s.cells.includes(hinted[0]));
    assert.deepStrictEqual(hinted.sort((a, b) => a - b), sol.cells, 'hint is exactly one solution patch');
    // a wrong patch gets flagged first
    const s = P.solution.find((x) => x.cells.length >= 2 && P.clues[x.clue].badge !== 'free');
    const ci = P.clues[s.clue].r * P.cols + P.clues[s.clue].c;
    await drag(page, ci, ci === s.cells[0] ? s.cells[1] : s.cells[0]);   // a partial (wrong) patch
    if (await patchCount(page) === 1) {
      await page.click('#btn-hint');
      assert.ok(await page.locator('.cell.hint-bad').count() >= 1, 'wrong patch flagged');
    }
    assert.ok(await page.evaluate(() => QW.state.hints) >= 1);
  });

  await test('(7) Undo removes the last patch; Clear empties the board (and is undoable)', async (page) => {
    await open(page, '7E-INDIA9');
    const P = await puzzle(page);
    for (const s of P.solution.slice(0, 3)) await playPatch(page, P, s);
    assert.strictEqual(await patchCount(page), 3);
    await page.click('#btn-undo');
    assert.strictEqual(await patchCount(page), 2);
    const left = await page.evaluate(() => QW.state.patches.map((p) => p.clue));
    assert.deepStrictEqual(left, P.solution.slice(0, 2).map((s) => s.clue), 'last one removed');
    await page.click('#btn-reset');
    assert.strictEqual(await patchCount(page), 0);
    assert.strictEqual(await page.locator('.cell.in-patch').count(), 0);
    await page.click('#btn-undo');
    assert.strictEqual(await patchCount(page), 2, 'undo restores cleared board');
    // undo also restores a tapped-away patch
    await tap(page, P.solution[0].cells[0]);
    assert.strictEqual(await patchCount(page), 1);
    await page.click('#btn-undo');
    assert.strictEqual(await patchCount(page), 2);
  });

  await test('(8) switching grid size and difficulty regenerates a valid board', async (page) => {
    await open(page, '7M-JULIET');
    await page.click('#btn-settings');
    for (const [size, diff] of [['5', 'easy'], ['10', 'hard'], ['8', 'medium'], ['6', 'hard']]) {
      await page.click(`#seg-size button[data-v="${size}"]`);
      await page.click(`#seg-diff button[data-v="${diff}"]`);
      const P = await puzzle(page);
      assert.strictEqual(P.rows, +size); assert.strictEqual(P.difficulty, diff);
      assert.strictEqual(await page.locator('#board .cell').count(), (+size) ** 2);
      assert.match(P.seed, new RegExp(`^${size}${diff[0].toUpperCase()}-`));
      const unique = await page.evaluate(() => {
        const p = QW.puzzle;
        return QuiltEngine.solve(p.rows, p.cols, p.clues, { limit: 2 }).count;
      });
      assert.strictEqual(unique, 1, 'regenerated board has exactly one solution');
      if (diff === 'easy') assert.ok(P.clues.every((c) => c.showArea && c.showBadge));
    }
    // freeform toggle
    await page.click('label.toggle:has(#opt-freeform)');
    const P = await puzzle(page);
    assert.ok(P.freeform && /F-/.test(P.seed));
    assert.ok(P.clues.some((c) => c.badge === 'free'), 'has a freeform clue');
  });

  await test('(9) New Puzzle makes a different verified board; Custom Seed replays the old one', async (page) => {
    await open(page, '7M-KILO10');
    const sig1 = await boardSig(page);
    const seed1 = await page.locator('#seed-text').textContent();
    await page.click('#btn-new');
    await page.waitForFunction((s) => QW.puzzle.seed !== s, seed1);
    const sig2 = await boardSig(page);
    assert.notStrictEqual(sig2, sig1);
    assert.strictEqual(await page.evaluate(() => { const p = QW.puzzle; return QuiltEngine.solve(p.rows, p.cols, p.clues).count; }), 1);
    await page.click('#btn-settings');
    await page.fill('#seed-input', seed1.toLowerCase());
    await page.click('#seed-form button[type=submit]');
    await page.waitForFunction((s) => QW.puzzle.seed === s, seed1);
    assert.strictEqual(await boardSig(page), sig1, 'exact same board');
    assert.strictEqual(new URL(page.url()).hash, '#' + seed1, 'seed in the URL for sharing');
  });

  await test('    freeform patches are painted cell by cell (L/T shapes)', async (page) => {
    // find a seed whose freeform patch is not a rectangle
    await open(page, '7EF-PAINT1');
    let P = await puzzle(page);
    let s = P.solution.find((x) => P.clues[x.clue].badge === 'free');
    const cl = P.clues[s.clue];
    const ci = cl.r * P.cols + cl.c;
    await paint(page, walk(s.cells, ci, P.cols));
    assert.strictEqual(await patchCount(page), 1);
    const placed = await page.evaluate(() => QW.state.patches[0].cells);
    assert.deepStrictEqual(placed, s.cells);
    assert.strictEqual(await page.locator('.cell.in-patch.warn').count(), 0, 'patch satisfies its clue');
  });

  await test('    progress survives a reload (same board, same patches)', async (page) => {
    await open(page, '8M-SAVE01');
    const P = await puzzle(page);
    for (const s of P.solution.slice(0, 2)) await playPatch(page, P, s);
    await page.reload();
    await page.waitForFunction(() => window.QW && window.QW.puzzle);
    assert.strictEqual(await page.locator('#seed-text').textContent(), '8M-SAVE01');
    assert.strictEqual(await patchCount(page), 2);
  });

  await test('    no-hint mode hides the Hint button; timer can be hidden', async (page) => {
    await open(page, '7M-HARDC1');
    await page.click('#btn-settings');
    await page.click('label.toggle:has(#opt-hardcore)');
    await page.click('label.toggle:has(#opt-timer)');
    await page.keyboard.press('Escape');
    assert.ok(!(await page.locator('#btn-hint').isVisible()));
    assert.ok(!(await page.locator('#btn-solve').isVisible()), 'Solve hidden too');
    assert.ok(await page.locator('#timer-wrap.hidden-timer').count() === 1);
  });

  await test('    stats record a solve and the best time', async (page) => {
    await open(page, '5E-STATS1');
    const P = await puzzle(page);
    for (const s of P.solution) await playPatch(page, P, s);
    await page.locator('#win-modal.open').waitFor();
    await page.click('#win-modal .close');
    await page.click('#btn-stats');
    assert.strictEqual(await page.locator('#stat-tiles .tile b').first().textContent(), '1');
    assert.ok(await page.locator('#best-table .v:not(.none)').count() === 1);
  });

  await test('    Hint explains the next forced patch in words', async (page) => {
    await open(page, '7M-WHY001');
    const P = await puzzle(page);
    await page.click('#btn-hint');
    assert.ok(await page.locator('#reason').isVisible(), 'reason panel shown');
    const text = await page.locator('#reason-text').textContent();
    assert.match(text, /clue/i);
    assert.match(text, /fits only one way|only be reached|no room|strand|spot left|contradiction|tries/);
    const hinted = await page.$$eval('.cell.hint', (els) => els.map((e) => +e.dataset.i));
    assert.ok(P.solution.some((s) => JSON.stringify(s.cells) === JSON.stringify(hinted.sort((a, b) => a - b))));
    // drawing the hinted patch clears the explanation
    await drag(page, hinted[0], hinted[hinted.length - 1]);
    assert.ok(!(await page.locator('#reason').isVisible()));
  });

  await test('    Solve (tap twice) lifts wrong patches and animates the logic solver to the end', async (page) => {
    await open(page, '8H-SOLVE2');
    const P = await puzzle(page);
    // place one correct patch and one wrong (partial) patch
    await playPatch(page, P, P.solution[0]);
    const s = P.solution.find((x, i) => i > 0 && x.cells.length >= 3 && P.clues[x.clue].badge !== 'free');
    const ci = P.clues[s.clue].r * P.cols + P.clues[s.clue].c;
    const neighbour = s.cells.find((c) => c !== ci && (Math.abs(c - ci) === 1 || Math.abs(c - ci) === P.cols));
    await drag(page, ci, neighbour);
    const before = await patchCount(page);
    await page.click('#btn-solve');
    assert.strictEqual(await page.locator('#solve-label').textContent(), 'Sure?');
    assert.strictEqual(await patchCount(page), before, 'first tap only arms');
    await page.click('#btn-solve');
    await page.waitForFunction(() => document.querySelector('#reason-text').textContent.length > 0);
    assert.strictEqual(await page.locator('#solve-label').textContent(), 'Skip');
    await page.waitForTimeout(1600);
    assert.match(await page.locator('#reason-text').textContent(), /\d+\/\d+/, 'step counter shown');
    await page.click('#btn-solve');                                  // skip to the end
    await page.waitForFunction(() => QW.state.solved, null, { timeout: 5000 });
    const placed = await page.evaluate(() => QW.state.patches.map((p) => p.clue + ':' + p.cells.join(',')).sort());
    assert.deepStrictEqual(placed, P.solution.map((x) => x.clue + ':' + x.cells.join(',')).sort(), 'board equals the solution');
    assert.match(await page.locator('#reason-text').textContent(), /Solved in \d+ steps?\. This board needs (Gentle|Tricky|Clever|Fiendish|Needs a guess) logic/);
    assert.match(await page.locator('#progress').textContent(), /Solved by the solver/);
    assert.ok(!(await page.locator('#win-modal.open').count()), 'no win modal for a solver finish');
    const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('qw-stats') || '{"solved":0}'));
    assert.strictEqual(stats.solved, 0, 'solver finish is not counted');
    const t1 = await page.locator('#timer').textContent();
    await page.waitForTimeout(1100);
    assert.strictEqual(await page.locator('#timer').textContent(), t1, 'timer stopped');
    assert.ok(await page.locator('#btn-solve').isDisabled());
    // reload keeps the solver-finished state
    await page.reload();
    await page.waitForFunction(() => window.QW && window.QW.puzzle);
    assert.strictEqual(await page.evaluate(() => QW.state.autoSolved), true);
  });

  await test('    New puzzle mid-solve cancels the solve cleanly', async (page) => {
    await open(page, '10M-CANCEL');
    await page.click('#btn-solve'); await page.click('#btn-solve');
    await page.waitForTimeout(900);
    await page.click('#btn-new');
    await page.waitForFunction(() => QW.puzzle.seed !== '10M-CANCEL');
    await page.waitForTimeout(1500);
    assert.strictEqual(await patchCount(page), 0, 'old solve did not leak into the new board');
    assert.strictEqual(await page.locator('#solve-label').textContent(), 'Solve');
    assert.ok(!(await page.locator('#board.solving').count()));
  });

  // Touch: a real touchscreen drag on an emulated phone (CDP touch events).
  {
    const t = Date.now();
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await ctx.newPage();
    try {
      await open(page, '6E-TOUCH1');
      const P = await puzzle(page);
      const s = P.solution.find((x) => x.cells.length >= 2 && P.clues[x.clue].badge !== 'free');
      const at = await geom(page);
      const a = at(s.cells[0]), b = at(s.cells[s.cells.length - 1]);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
      for (let k = 1; k <= 6; k++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + (b.x - a.x) * k / 6, y: a.y + (b.y - a.y) * k / 6 }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      assert.strictEqual(await patchCount(page), 1, 'touch drag placed a patch');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x, y: b.y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      assert.strictEqual(await patchCount(page), 0, 'touch tap removed it');
      const vw = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(vw[0] <= vw[1], 'no horizontal overflow on phone');
      passed++;
      console.log(`  ✓     touch drag + tap on an emulated iPhone (${Date.now() - t} ms)`);
    } catch (e) {
      failed++;
      console.log(`  ✗ touch\n    ${e.stack}`);
    } finally { await ctx.close(); }
  }

  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exitCode = failed ? 1 : 0;
})();

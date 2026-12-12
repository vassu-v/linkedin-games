/* shared/generate.ts: worker round trip, fallback when workers are missing or fail. Run: npm run test:unit */
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeGenerator, serveGenerator } from '../../shared/generate.ts';

type Msg = { id: number; opts: number };
const g = globalThis as Record<string, unknown>;

/** A Worker stand-in: runs the worker side (serveGenerator) in this process. */
function installFakeWorker(mode: 'ok' | 'crash' | 'throws-on-construct'): { created: number } {
  const stats = { created: 0 };
  class FakeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: { preventDefault(): void }) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    constructor(url: URL, opts: { type: string }) {
      if (mode === 'throws-on-construct') throw new Error('blocked');
      assert.equal(opts.type, 'module');
      assert.match(url.href, /worker\.js$/);
      stats.created++;
    }
    postMessage(m: Msg): void {
      setTimeout(() => {
        if (mode === 'crash') { this.onerror?.({ preventDefault() {} }); return; }
        // Run the real worker side against a fake global scope.
        const scope = g as { onmessage: ((e: { data: Msg }) => void) | null; postMessage: (m: unknown) => void };
        const saved = { on: scope.onmessage, post: scope.postMessage };
        scope.postMessage = (reply) => this.onmessage?.({ data: reply });
        serveGenerator((n: number) => ({ value: n * 2, where: 'worker' }));
        scope.onmessage!({ data: m });
        scope.onmessage = saved.on;
        scope.postMessage = saved.post;
      }, 0);
    }
    terminate(): void {}
  }
  g.Worker = FakeWorker;
  return stats;
}

const fallback = (n: number) => ({ value: n * 2, where: 'main' });

beforeEach(() => {
  g.document = { baseURI: 'http://localhost/sumbreak/' };
  g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
  delete g.Worker;
});

describe('makeGenerator', () => {
  test('uses one module worker for every request and returns its answers', async () => {
    const stats = installFakeWorker('ok');
    const gen = makeGenerator('worker.js', fallback);
    const [a, b] = await Promise.all([gen.generate(2), gen.generate(5)]);
    assert.deepEqual(a, { value: 4, where: 'worker' });
    assert.deepEqual(b, { value: 10, where: 'worker' });
    assert.equal(stats.created, 1);
  });

  test('falls back to the main thread when Worker is missing', async () => {
    const gen = makeGenerator('worker.js', fallback);
    assert.deepEqual(await gen.generate(3), { value: 6, where: 'main' });
  });

  test('falls back when the worker cannot be created', async () => {
    installFakeWorker('throws-on-construct');
    const gen = makeGenerator('worker.js', fallback);
    assert.deepEqual(await gen.generate(3), { value: 6, where: 'main' });
  });

  test('a crashing worker hands its pending requests to the main thread, then stays off', async () => {
    const stats = installFakeWorker('crash');
    const gen = makeGenerator('worker.js', fallback);
    assert.deepEqual(await gen.generate(4), { value: 8, where: 'main' });
    assert.deepEqual(await gen.generate(1), { value: 2, where: 'main' });
    assert.equal(stats.created, 1, 'no second worker after a crash');
  });

  test('errors thrown by generate reach the caller', async () => {
    const gen = makeGenerator('worker.js', () => { throw new Error('bad options'); });
    await assert.rejects(gen.generate(1), /bad options/);
  });
});

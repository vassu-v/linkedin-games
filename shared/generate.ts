/* ==========================================================================
   Board generation off the main thread.
   --------------------------------------------------------------------------
   A few seeds take seconds to generate. Running `generate()` in a module
   worker keeps the page responsive (the "Weaving…" overlay can still paint,
   buttons still respond). Generation is deterministic per seed, so the
   worker and the main thread return the same board for the same options.

   If workers are unavailable (old browsers, file://, a blocked script), or
   the worker fails, we fall back to generating on the main thread.
   ========================================================================== */

export interface Generator<O, P> {
  generate(opts: O): Promise<P>;
}

interface Pending<P> { resolve: (p: P) => void; reject: (e: unknown) => void; opts: unknown }

/**
 * `workerUrl` is the bundled worker script next to the page (e.g. `worker.js`).
 * `fallback` is the engine's own generate(), used whenever the worker can't be.
 */
export function makeGenerator<O, P>(workerUrl: string, fallback: (opts: O) => P): Generator<O, P> {
  let worker: Worker | null = null;
  let broken = typeof Worker === 'undefined';
  let nextId = 1;
  const pending = new Map<number, Pending<P>>();

  const failAll = () => {
    broken = true;
    worker?.terminate();
    worker = null;
    // Everything still waiting gets generated here instead.
    for (const [id, p] of pending) {
      pending.delete(id);
      try { p.resolve(fallback(p.opts as O)); } catch (e) { p.reject(e); }
    }
  };

  const start = (): Worker | null => {
    if (broken) return null;
    if (worker) return worker;
    try {
      worker = new Worker(new URL(workerUrl, document.baseURI), { type: 'module' });
    } catch {
      broken = true;
      return null;
    }
    worker.onmessage = (e: MessageEvent<{ id: number; puzzle?: P; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.puzzle) p.resolve(e.data.puzzle);
      else p.reject(new Error(e.data.error ?? 'Generation failed'));
    };
    worker.onerror = (e) => { e.preventDefault(); failAll(); };
    worker.onmessageerror = () => failAll();
    return worker;
  };

  return {
    generate(opts: O): Promise<P> {
      const w = start();
      if (!w) {
        // Let the overlay paint before the main thread is busy.
        return new Promise((resolve, reject) => {
          requestAnimationFrame(() => setTimeout(() => {
            try { resolve(fallback(opts)); } catch (e) { reject(e); }
          }, 10));
        });
      }
      return new Promise<P>((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject, opts });
        w.postMessage({ id, opts });
      });
    },
  };
}

/** Worker side: answer `{ id, opts }` with `{ id, puzzle }`. */
export function serveGenerator<O, P>(generate: (opts: O) => P): void {
  const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<{ id: number; opts: O }>) => void) | null; postMessage(m: unknown): void };
  scope.onmessage = (e) => {
    const { id, opts } = e.data;
    try {
      scope.postMessage({ id, puzzle: generate(opts) });
    } catch (err) {
      scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
    }
  };
}

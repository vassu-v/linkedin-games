/* ==========================================================================
   UI pieces shared by both games: DOM helpers, storage, toast, clipboard,
   the clock, stats bookkeeping, the sound synth and the two-tap Solve button.
   Each game keeps its own rules, board and copy; this file holds only the
   parts that were identical in both.
   ========================================================================== */

/* ------------------------------------------------------------ helpers -- */
export const $ = <E extends HTMLElement = HTMLElement>(s: string): E => {
  const el = document.querySelector<E>(s);
  if (!el) throw new Error(`Missing element ${s}`);
  return el;
};
export const $$ = <E extends HTMLElement = HTMLElement>(s: string): E[] => Array.from(document.querySelectorAll<E>(s));
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const escapeHtml = (t: string) => t.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch as '&' | '<' | '>']);

/** 0:42, 12:05, 1:02:09 */
export function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000), m = Math.floor(s / 60);
  const ss = String(s % 60).padStart(2, '0');
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/* ------------------------------------------------------------ storage -- */
/** JSON in localStorage that never throws (private mode, full storage). */
export const store = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem(k); return v == null ? d : (JSON.parse(v) as T); } catch { return d; }
  },
  set(k: string, v: unknown): void {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ }
  },
};

/* -------------------------------------------------------------- toast -- */
export interface Toast { show(msg: string): void; hide(): void }

export function createToast(el: HTMLElement, ms = 1900): Toast {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const hide = () => { if (timer) clearTimeout(timer); timer = null; el.classList.remove('show'); };
  return {
    hide,
    show(msg) {
      el.textContent = msg;
      el.classList.add('show');
      if (timer) clearTimeout(timer);
      timer = setTimeout(hide, ms);
    },
  };
}

/** Copy to the clipboard, with an execCommand fallback; the toast says how it went. */
export async function copyText(text: string, okMsg: string, toast: Toast): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast.show(okMsg); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast.show(okMsg); } catch { toast.show(text); }
    ta.remove();
  }
}

/* -------------------------------------------------------------- clock -- */
export interface ClockState { elapsed: number; startedAt: number | null; solved: boolean }
export interface Clock { start(): void; stop(): void; elapsed(): number; tick(): void }

/** The game timer. `state` is the game's own state object, so saves keep working. */
export function createClock(state: ClockState, render: (ms: number) => void): Clock {
  let handle: ReturnType<typeof setInterval> | null = null;
  const now = () => performance.now();
  const elapsed = () => state.elapsed + (state.startedAt != null ? now() - state.startedAt : 0);
  const tick = () => render(elapsed());
  return {
    elapsed,
    tick,
    start() {
      if (state.startedAt != null || state.solved) return;
      state.startedAt = now();
      if (handle) clearInterval(handle);
      handle = setInterval(tick, 250);
    },
    stop() {
      if (state.startedAt != null) { state.elapsed += now() - state.startedAt; state.startedAt = null; }
      if (handle) clearInterval(handle);
      handle = null;
      tick();
    },
  };
}

/* -------------------------------------------------------------- stats -- */
export interface Stats { solved: number; totalMs: number; noHint: number; best: Record<string, number>; solvedSeeds: string[] }
export const EMPTY_STATS: Stats = { solved: 0, totalMs: 0, noHint: 0, best: {}, solvedSeeds: [] };

export const readStats = (key: string): Stats => ({ ...EMPTY_STATS, ...store.get<Partial<Stats>>(key, {}) });

/** Count a first-time solve of `seed`; returns whether it beat a previous best. */
export function recordSolve(key: string, o: { seed: string; bucket: string; ms: number; hints: number }): { pb: boolean; best?: number } {
  const s = readStats(key);
  if (s.solvedSeeds.includes(o.seed)) return { pb: false, best: s.best[o.bucket] };
  s.solved++;
  s.totalMs += o.ms;
  if (!o.hints) s.noHint++;
  s.solvedSeeds = s.solvedSeeds.concat(o.seed).slice(-300);
  const prev = s.best[o.bucket];
  const pb = prev == null || o.ms < prev;
  if (pb) s.best[o.bucket] = Math.round(o.ms);
  store.set(key, s);
  return { pb: pb && prev != null, best: prev };
}

/* -------------------------------------------------------------- audio -- */
export type Tone = (f0: number, f1: number, dur: number, type?: OscillatorType, vol?: number, delay?: number) => void;

/** Tiny synthesized sounds: no asset files, works offline. */
export function createSynth<S extends string>(enabled: () => boolean, define: (tone: Tone) => Record<S, () => void>, defaults = { vol: 0.12, attack: 0.012 }) {
  let ctx: AudioContext | null = null;
  const ensure = (): AudioContext | null => {
    if (!enabled()) return null;
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try { ctx = new Ctor(); } catch { return null; }
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  };
  const tone: Tone = (f0, f1, dur, type = 'sine', vol = defaults.vol, delay = 0) => {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + defaults.attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  const sounds = define(tone);
  return {
    play: (s: S) => { try { sounds[s](); } catch { /* ignore */ } },
    unlock: () => void ensure(),
  };
}

/* ------------------------------------------------------- Solve button -- */
/**
 * Solve needs two taps so it is never pressed by accident. The first tap
 * arms it ("Sure?") for 2.6 s and shows a prompt; the second goes ahead.
 */
export function createSolveArm(button: HTMLElement, label: HTMLElement, toast: Toast) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const disarm = (keepLabel = false) => {
    if (timer) clearTimeout(timer);
    timer = null;
    button.classList.remove('armed');
    if (!keepLabel) label.textContent = 'Solve';
  };
  return {
    armed: () => timer !== null,
    /** First tap: arm and prompt. */
    arm() {
      button.classList.add('armed');
      label.textContent = 'Sure?';
      timer = setTimeout(() => disarm(), 2600);
      toast.show('Tap again to let the solver finish this board.');
    },
    disarm,
  };
}

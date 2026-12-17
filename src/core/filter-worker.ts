// Pixel filters in a Web Worker: dialog previews and Apply compute off the main thread, so a heavy filter never
// freezes the UI. The worker is the app bundle itself, started again: main.ts calls startFilterWorker() in a worker
// scope and FilterWorker.setSource() on the page. Macro replay and filters without a dialog stay synchronous
// (FilterEngine). One job runs at a time; newer values wait in one slot (latest wins); a stale job that would still
// run long is killed (terminate, then a warm spare worker takes over).
import { Filters, type FilterDef, type PixelFilterDef } from '~/core/filter-registry';
import { FilterEngine } from '~/core/filter-engine';
import { fillDefaults } from '~/core/filter-params';
import { processMasked, workerValues, valuesKey } from '~/core/filter-pixels';
import type { Layer } from '~/core/layers';

/** Hard cancel of a stale job (newer values wait): only after it ran this long, once the newer values stayed the same
 *  for STABLE_MS (no worker restarts on every step of a slider drag), and when it would still run longer than
 *  RESTART_MS (estimated from the previous job): switching workers and resending the image costs about that much. */
const HARD_CANCEL_MS = 300;
const STABLE_MS = 200;
const RESTART_MS = 300;
/** "Computing..." shows only for jobs longer than this (no flicker on fast filters). */
const BUSY_MS = 150;

type ToWorker =
    | { t: 'open'; s: number; id: string; w: number; h: number; src: ArrayBuffer; mask: ArrayBuffer | null }
    | { t: 'run'; s: number; job: number; values: any }
    | { t: 'close'; s: number };
type FromWorker =
    | { t: 'ready' }
    | { t: 'done'; s: number; job: number; data: ArrayBuffer; ms: number }
    | { t: 'fail'; s: number; job: number; message: string };

// ---- Worker side -------------------------------------------------------------------------------------------

/** Worker entry: sessions keep the source pixels, the mask and a values object that lives as long as the dialog
 *  (filters may cache in it, e.g. `_cache`; `this` caches on defs live in the worker too). */
export function startFilterWorker() {
    const scope = self as any;
    const sessions = new Map<number, { def: FilterDef; w: number; h: number; src: Uint8ClampedArray; mask: Uint8ClampedArray | null; values: any }>();
    scope.onmessage = (e: MessageEvent) => {
        const m = e.data as ToWorker;
        if (m.t === 'open') {
            sessions.set(m.s, { def: Filters.registry[m.id], w: m.w, h: m.h, src: new Uint8ClampedArray(m.src),
                mask: m.mask ? new Uint8ClampedArray(m.mask) : null, values: {} });
        } else if (m.t === 'close') {
            sessions.delete(m.s);
        } else if (m.t === 'run') {
            try {
                const ss = sessions.get(m.s);
                const def = ss && ss.def;
                if (!ss || !def || def.mode !== 'pixel') throw new Error('no pixel filter session');
                const t0 = performance.now();
                Object.assign(ss.values, m.values);
                if (def.defaults) fillDefaults(ss.values, def.defaults);
                const data = new Uint8ClampedArray(ss.src);
                processMasked(data, ss.w, ss.h, ss.mask, (d, w, h) => def.process.call(def, d, w, h, ss.values));
                scope.postMessage({ t: 'done', s: m.s, job: m.job, data: data.buffer, ms: performance.now() - t0 } as FromWorker, [data.buffer]);
            } catch (err: any) {
                scope.postMessage({ t: 'fail', s: m.s, job: m.job, message: String((err && err.message) || err) } as FromWorker);
            }
        }
    };
    scope.postMessage({ t: 'ready' } as FromWorker);
}

// ---- Page side ---------------------------------------------------------------------------------------------

interface WorkerSlot { worker: Worker; ready: boolean }

let script: HTMLScriptElement | null = null;   // the app bundle (classic script) or the module entry (dev server)
let workerUrl: { url: string; module: boolean } | null = null;
let active: WorkerSlot | null = null;
let spare: WorkerSlot | null = null;
let spareTimer = 0;
let broken = false;                              // the worker failed to start: main thread from now on
let current: FilterJobSession | null = null;     // the open dialog's session (dialogs are modal)
const failedFilters = new Set<string>();         // threw in the worker: main thread for the rest of the page session

function resolveUrl() {
    if (workerUrl || !script) return workerUrl;
    if (script.src) workerUrl = { url: script.src, module: script.type === 'module' };
    else if (script.textContent) {
        // Single-file build: the bundle is inline, the worker runs the same text from a Blob URL
        workerUrl = { url: URL.createObjectURL(new Blob([script.textContent], { type: 'text/javascript' })), module: false };
    }
    return workerUrl;
}

function spawn(): WorkerSlot | null {
    const src = broken || typeof Worker === 'undefined' ? null : resolveUrl();
    if (!src) return null;
    try {
        const worker = src.module ? new Worker(src.url, { type: 'module' }) : new Worker(src.url);
        const slot: WorkerSlot = { worker, ready: false };
        worker.onmessage = (e: MessageEvent) => onWorkerMessage(slot, e.data as FromWorker);
        worker.onerror = (e: Event) => onWorkerError(slot, e);
        return slot;
    } catch (e) {
        console.warn('Filter worker unavailable, filters run on the main thread:', e);
        broken = true;
        return null;
    }
}

function ensureActive(): WorkerSlot | null {
    if (!active) { active = spare || spawn(); spare = null; }
    return active;
}

/** Kills the active worker (a stale job or a closed dialog's job) and moves the spare in. */
function replaceActive(): WorkerSlot | null {
    if (active) active.worker.terminate();
    active = spare || spawn();
    spare = null;
    scheduleSpare();
    return active;
}

function scheduleSpare() {
    if (spare || spareTimer || broken) return;
    spareTimer = window.setTimeout(() => { spareTimer = 0; if (!spare && !broken) spare = spawn(); }, 1000);
}

function onWorkerMessage(slot: WorkerSlot, m: FromWorker) {
    if (m.t === 'ready') { slot.ready = true; return; }
    if (slot === active && current && m.s === current.id) current.handle(m);
}

function onWorkerError(slot: WorkerSlot, e: Event) {
    const message = (e as ErrorEvent).message || 'worker error';
    if (e.preventDefault) e.preventDefault();
    slot.worker.terminate();
    if (!slot.ready) broken = true;   // the bundle did not start in a worker (file://, CSP): never try again
    if (slot === spare) { spare = null; return; }
    if (slot !== active) return;
    active = null;
    if (current) current.fail(message);
}

/** Jobs of one filter dialog: source pixels and mask are sent once; `request` keeps only the latest values. */
export class FilterJobSession {
    private static nextId = 1;
    readonly id = FilterJobSession.nextId++;
    readonly masked: boolean;
    failed = false;
    closed = false;
    /** New pixels for the preview (every finished job; the last one wins) */
    onResult: ((data: Uint8ClampedArray) => void) | null = null;
    /** "Computing..." on / off (only after BUSY_MS) */
    onBusy: ((busy: boolean) => void) | null = null;
    /** The worker cannot run this filter: the dialog continues on the main thread */
    onFail: (() => void) | null = null;
    private jobSeq = 0;
    private inFlight: { job: number; key: string; started: number } | null = null;
    private pending: { values: any; key: string } | null = null;
    private last: { key: string; data: Uint8ClampedArray } | null = null;
    private waiters: Array<{ key: string; resolve: (data: Uint8ClampedArray | null) => void }> = [];
    private busy = false;
    private busyTimer = 0;
    private cancelTimer = 0;
    private lastMs = 0;   // duration of the last finished job: estimate for the hard cancel

    constructor(readonly def: PixelFilterDef, readonly layer: Layer) {
        this.masked = !(def.effects && def.effects.selection === 'ignore');
    }

    /** A job is running or waiting (checks, diagnostics). */
    get working(): boolean { return !!(this.inFlight || this.pending); }

    /** False when these values need the main thread (`mainThreadOnly`) or the worker failed for this filter. */
    accepts(values: any): boolean {
        if (this.failed || this.closed) return false;
        const m = this.def.mainThreadOnly;
        return !(m === true || (typeof m === 'function' && m(values)));
    }

    /** Preview job: runs now, or waits in the single pending slot (replacing older waiting values). */
    request(values: any) {
        if (!this.accepts(values)) return;
        const v = workerValues(values);
        const key = valuesKey(v);
        if (!this.inFlight && this.last && this.last.key === key) {   // e.g. Preview switched off and on again
            if (this.onResult) this.onResult(this.last.data);
            return;
        }
        if (this.inFlight) {
            if (this.inFlight.key === key) { this.pending = null; return; }   // already computing exactly these
            this.pending = { values: v, key };
            this.scheduleCancel(STABLE_MS);
            return;
        }
        this.send(v, key);
    }

    /** Pixels for Apply: the last result when it was computed for these values, else a job for them; null = failed. */
    finalResult(values: any): Promise<Uint8ClampedArray | null> {
        const v = workerValues(values);
        const key = valuesKey(v);
        if (this.last && this.last.key === key) return Promise.resolve(this.last.data);
        return new Promise(resolve => {
            this.waiters.push({ key, resolve });
            if (this.inFlight && this.inFlight.key === key) { this.pending = null; return; }
            if (this.inFlight) { this.pending = { values: v, key }; this.scheduleCancel(0); }   // final values: no need to wait
            else this.send(v, key);
        });
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        if (current === this) current = null;
        this.resolveWaiters(null, null);
        this.setBusy(false);
        clearTimeout(this.cancelTimer);
        if (this.inFlight) replaceActive();   // do not let a closed dialog's job keep the CPU busy
        else if (active) active.worker.postMessage({ t: 'close', s: this.id } as ToWorker);
        this.inFlight = null;
        this.pending = null;
    }

    /** Sends the source pixels and the selection mask of the real layer (untouched while the dialog is open). */
    open(slot: WorkerSlot) {
        const w = this.layer.canvas.width, h = this.layer.canvas.height;
        const src = this.layer.ctx.getImageData(0, 0, w, h).data;
        const owned = this.masked ? FilterEngine.resolveSelection(this.layer) : null;
        const mask = owned ? owned.ctx.getImageData(0, 0, w, h).data : null;
        const msg: ToWorker = { t: 'open', s: this.id, id: this.def.id!, w, h, src: src.buffer as ArrayBuffer, mask: mask ? mask.buffer as ArrayBuffer : null };
        slot.worker.postMessage(msg, mask ? [msg.src, mask.buffer as ArrayBuffer] : [msg.src]);
    }

    handle(m: FromWorker) {
        if (this.closed || m.t === 'ready' || !this.inFlight || m.job !== this.inFlight.job) return;
        if (m.t === 'fail') { this.fail(m.message); return; }
        const key = this.inFlight.key;
        this.inFlight = null;
        this.lastMs = m.ms;
        clearTimeout(this.cancelTimer);
        const data = new Uint8ClampedArray(m.data);
        this.last = { key, data };
        this.resolveWaiters(key, data);
        if (this.onResult) this.onResult(data);
        const next = this.pending;
        this.pending = null;
        if (next && !this.closed) this.send(next.values, next.key);
        else this.setBusy(false);
    }

    fail(message: string) {
        if (this.failed) return;
        this.failed = true;
        if (this.def.id) failedFilters.add(this.def.id);
        console.warn(`${this.def.name}: the filter worker failed (${message}); running on the main thread.`);
        this.inFlight = null;
        this.pending = null;
        clearTimeout(this.cancelTimer);
        this.resolveWaiters(null, null);
        this.setBusy(false);
        if (!this.closed && this.onFail) this.onFail();
    }

    private send(values: any, key: string) {
        const slot = ensureActive();
        if (!slot) { this.fail('no worker'); return; }
        const job = ++this.jobSeq;
        try {
            slot.worker.postMessage({ t: 'run', s: this.id, job, values } as ToWorker);
        } catch (e: any) {
            this.fail(String((e && e.message) || e));   // DataCloneError: a value the worker cannot receive
            return;
        }
        this.inFlight = { job, key, started: performance.now() };
        this.setBusy(true);
    }

    /** Checks after `delay` (and again until HARD_CANCEL_MS) whether the stale job is worth killing. */
    private scheduleCancel(delay: number) {
        clearTimeout(this.cancelTimer);
        this.cancelTimer = window.setTimeout(() => {
            this.cancelTimer = 0;
            if (!this.inFlight || !this.pending || this.closed) return;
            const elapsed = performance.now() - this.inFlight.started;
            if (elapsed < HARD_CANCEL_MS) { this.scheduleCancel(HARD_CANCEL_MS - elapsed); return; }
            const left = this.lastMs ? this.lastMs - elapsed : Infinity;
            if (left > RESTART_MS) this.restart();
        }, delay);
    }

    /** Hard cancel: kill the worker running a stale job, reopen the session on the spare, run the latest values. */
    private restart() {
        const slot = replaceActive();
        this.inFlight = null;
        if (!slot) { this.fail('no worker'); return; }
        this.open(slot);
        const next = this.pending;
        this.pending = null;
        if (next) this.send(next.values, next.key);
    }

    private resolveWaiters(key: string | null, data: Uint8ClampedArray | null) {
        this.waiters = this.waiters.filter(w => {
            if (key !== null && w.key !== key) return true;
            w.resolve(data);
            return false;
        });
    }

    private setBusy(on: boolean) {
        if (on) {
            if (this.busy || this.busyTimer) return;
            this.busyTimer = window.setTimeout(() => {
                this.busyTimer = 0;
                if (!this.inFlight || this.closed) return;
                this.busy = true;
                if (this.onBusy) this.onBusy(true);
            }, BUSY_MS);
        } else {
            clearTimeout(this.busyTimer);
            this.busyTimer = 0;
            if (this.busy) { this.busy = false; if (this.onBusy) this.onBusy(false); }
        }
    }
}

export const FilterWorker = {
    /** Off = every filter on the main thread (debugging, comparisons). */
    enabled: true,

    /** Page start (main.ts): the script element of the app bundle; null for native modules (dev server). */
    setSource(el: HTMLScriptElement | null) {
        script = el || (document.querySelector('script[type="module"][src]') as HTMLScriptElement | null);
    },

    /** The open dialog's session, if it uses the worker (checks, diagnostics). */
    get session(): FilterJobSession | null { return current; },

    /** Starts the first worker early, so the first dialog does not wait for the bundle to load. */
    warmUp() { if (FilterWorker.enabled) ensureActive(); },

    /** Pixel filter writing its layer's pixels, masked or ignoring the selection, not main-thread only for every value. */
    usable(def: FilterDef): def is PixelFilterDef {
        if (!FilterWorker.enabled || broken || !script || typeof Worker === 'undefined') return false;
        if (def.mode !== 'pixel' || !def.process || !def.id || failedFilters.has(def.id) || def.mainThreadOnly === true) return false;
        if (FilterEngine.writesOf(def) !== 'pixels') return false;
        const sel = def.effects && def.effects.selection;
        return !sel || sel === 'mask' || sel === 'ignore';
    },

    /** Session for a dialog on `layer`, or null (the dialog uses the main thread). */
    open(def: FilterDef, layer: Layer): FilterJobSession | null {
        if (!FilterWorker.usable(def)) return null;
        const slot = ensureActive();
        if (!slot) return null;
        if (current) current.close();
        const s = new FilterJobSession(def, layer);
        current = s;
        s.open(slot);
        scheduleSpare();
        return s;
    }
};

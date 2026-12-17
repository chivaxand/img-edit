// Pure helpers shared by the main thread (FilterEngine) and the filter worker (core/filter-worker.ts):
// both run the same masking code, so a worker result and a main-thread result are the same pixels.

/** Runs `fn` on RGBA `data` in place. With a selection `mask` (RGBA of the same size, alpha used) the result is
 *  blended with the original by the mask alpha: 0 keeps the original, 255 takes the filtered pixel. */
export function processMasked(data: Uint8ClampedArray, w: number, h: number, mask: Uint8ClampedArray | null,
                              fn: (data: Uint8ClampedArray, w: number, h: number) => void) {
    if (!mask) { fn(data, w, h); return; }
    const orig = new Uint8ClampedArray(data);
    fn(data, w, h);
    for (let i = 0; i < data.length; i += 4) {
        const alpha = mask[i + 3] / 255;
        if (alpha < 1) {
            const inv = 1 - alpha;
            data[i]     = data[i] * alpha     + orig[i] * inv;
            data[i + 1] = data[i + 1] * alpha + orig[i + 1] * inv;
            data[i + 2] = data[i + 2] * alpha + orig[i + 2] * inv;
            data[i + 3] = data[i + 3] * alpha + orig[i + 3] * inv;
        }
    }
}

/** Dialog values that can be posted to a worker: no functions, DOM nodes or canvases, no `_cache` (the worker keeps
 *  its own). Nested objects are posted as they are (structured clone). */
export function workerValues(values: any): Record<string, any> {
    const out: Record<string, any> = {};
    for (const k in values) {
        const v = values[k];
        if (k === '_cache' || typeof v === 'function') continue;
        if (typeof Node !== 'undefined' && v instanceof Node) continue;
        if (typeof CanvasRenderingContext2D !== 'undefined' && v instanceof CanvasRenderingContext2D) continue;
        out[k] = v;
    }
    return out;
}

/** Stable text key of values: typed arrays become their length + FNV-1a hash of their bytes (curves, LUTs). */
export function valuesKey(values: any): string {
    return JSON.stringify(values, (_k, v) => {
        if (!ArrayBuffer.isView(v)) return v;
        const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
        let hash = 0x811c9dc5;
        for (let i = 0; i < b.length; i++) hash = Math.imul(hash ^ b[i], 0x01000193);
        return `#${v.constructor.name}:${b.length}:${(hash >>> 0).toString(16)}`;
    });
}

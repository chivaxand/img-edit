import { Filters, type FilterDialog } from '~/core/filter-registry';
import { UI } from '~/ui/ui';
import { image } from '~/libs/image';
import { plot, type PaletteName } from '~/libs/plot';

// Spot Detector: marks places whose color differs from their surroundings more than the surroundings vary.
// Works on a copy downscaled so the inner window radius is about 8 px:
// 1. Lab; a*, b* re-estimated by a guided filter with L as guide (removes JPEG chroma blocks).
// 2. Per channel z = (mean over inner window - mean over ring window) / std over ring window.
// 3. Hint: |z| over a*, b* (any) or the part along a hue direction inside a cone (direction, pick); optional lightness z.
//    Times sqrt(share of the inner window inside the image), so windows cut by the border are not noisier.
// 4. Minus sizeSel * the same score at 2x windows (keeps spots of about the window size, drops parts of larger regions).
// 5. Minus lines * share of thin-line Hessian energy (veins, stems, hair, fabric lower the score). Terms are z-scored.
// Output: dimmed overlay / heat map / original, plus numbered rings on the strongest spots.

type Hint = 'any' | 'direction' | 'pick';
type Lightness = 'ignore' | 'any' | 'lighter' | 'darker';
type Output = 'overlay' | 'heatmap' | 'original';

interface SpotParams {
    window: number;      // inner window diameter, layer px
    hint: Hint;
    angle: number;       // hue direction in the a*b* plane, deg (0 = red, 90 = yellow, 180 = green, 270 = blue)
    tolerance: number;   // cone half-angle around the direction, deg; 90 = plain projection
    pickX: number;       // picked point, 0..1 of the layer (-1 = none)
    pickY: number;
    lightness: Lightness;
    surround: number;    // ring window = surround x inner window
    sizeSel: number;
    lines: number;
    output: Output;
    spots: number;       // numbered rings, 0 = none
    palette: PaletteName;
}

interface SpotMap {
    key: string;
    map: Float32Array;   // score at work size
    ws: number;
    hs: number;
    s: number;           // downscale factor
    peaks: number[];     // indices into map, strongest first
    lo: number;          // median of the map
    hi: number;          // 99.9th percentile
}

const DEFAULTS: SpotParams = {
    window: 32, hint: 'any', angle: 45, tolerance: 45, pickX: -1, pickY: -1, lightness: 'ignore',
    surround: 3, sizeSel: 0.5, lines: 1, output: 'overlay', spots: 10, palette: 'ironbow'
};
const MAX_SPOTS = 30;

Filters.register('spot-detector', {
    name: 'Spot Detector',
    mode: 'pixel',
    menu: {
        path: 'Analyze',
        label: 'Spot Detector...',
        order: 2
    },

    defaults: DEFAULTS,

    ui(root: HTMLElement, dlg: FilterDialog<SpotParams>) {
        const v = dlg.values;
        root.appendChild(UI.createNode('div', { className: 'popup-hint', style: 'white-space: pre-wrap;' },
            'Highlights spots whose color differs from their surroundings more than the surroundings vary.\nWindow sets the spot size.'
        ));

        // Pick: a click on the small preview or on the main image takes the color shift of that place as the direction
        const { element: cvs, ctx } = UI.createCanvas({
            source: dlg.layer.canvas, maxW: 360, maxH: 240, bg: 'grid',
            on: { click: (e: any) => {
                const r = cvs.getBoundingClientRect();
                setPick((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
            } }
        });
        const saved = ctx ? ctx.getImageData(0, 0, cvs.width, cvs.height) : null;
        const drawMarker = () => {
            if (!ctx || !saved) return;
            ctx.putImageData(saved, 0, 0);
            if (v.pickX < 0) return;
            const x = v.pickX * cvs.width, y = v.pickY * cvs.height;
            ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.stroke();
            ctx.strokeStyle = '#ff0'; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.stroke();
        };
        const setPick = (fx: number, fy: number) => {
            dlg.set({ pickX: Math.max(0, Math.min(1, fx)), pickY: Math.max(0, Math.min(1, fy)) });
            drawMarker();
        };
        const pickOnImage = UI.createButton({ label: 'Pick on image', onClick: async () => {
            const pt = await dlg.pickPoint();
            if (pt && pt.inside) setPick((pt.lx + 0.5) / dlg.layer.canvas.width, (pt.ly + 0.5) / dlg.layer.canvas.height);
        } });
        const pickBox = UI.createNode('div', {}, cvs,
            UI.createNode('div', { className: 'popup-hint', style: 'text-align:center' }, 'Click a place to use its color shift.'),
            pickOnImage);

        // Hover over the main image while picking by color: where the pointer is and its color
        dlg.canvasPointer({ move: p => dlg.status(v.hint === 'pick' && p.inside && p.color
            ? `x ${p.lx}, y ${p.ly}: rgb(${p.color[0]}, ${p.color[1]}, ${p.color[2]})` : '') }, 'default');

        dlg.params(root, [
            { key: 'window', type: 'range', label: 'Window, px', min: 4, max: 256, step: 2, heavy: true },
            { key: 'hint', type: 'select', label: 'Color hint', options: [
                { value: 'any', text: 'Any' },
                { value: 'direction', text: 'Direction' },
                { value: 'pick', text: 'Pick on preview' }
            ] },
            { key: 'angle', type: 'angle', label: 'Direction', mode: '360', heavy: true, visibleIf: s => s.hint === 'direction' },
            { type: 'custom', render: () => pickBox, visibleIf: s => s.hint === 'pick' },
            { key: 'tolerance', type: 'range', label: 'Tolerance, deg', min: 5, max: 90, step: 1, heavy: true, visibleIf: s => s.hint !== 'any' },
            { key: 'lightness', type: 'select', label: 'Lightness', options: [
                { value: 'ignore', text: 'Ignore' },
                { value: 'any', text: 'Any' },
                { value: 'lighter', text: 'Lighter' },
                { value: 'darker', text: 'Darker' }
            ] },
            // Output (cheap: reuses the cached map)
            { key: 'output', type: 'select', label: 'Output', options: [
                { value: 'overlay', text: 'Overlay' },
                { value: 'heatmap', text: 'Heat map' },
                { value: 'original', text: 'Original' }
            ] },
            { key: 'palette', type: 'palette', label: 'Palette', visibleIf: s => s.output === 'heatmap' },
            { key: 'spots', type: 'range', label: 'Marked spots', min: 0, max: MAX_SPOTS, step: 1 },
            { type: 'group', label: 'Advanced', collapsed: true, params: [
                { key: 'surround', type: 'range', label: 'Surround x', min: 2, max: 5, step: 0.5, heavy: true },
                { key: 'sizeSel', type: 'range', label: 'Size selectivity', min: 0, max: 1.5, step: 0.1, heavy: true },
                { key: 'lines', type: 'range', label: 'Ignore thin lines', min: 0, max: 2, step: 0.1, heavy: true }
            ] }
        ]);
    },

    process(data: Uint8ClampedArray, w: number, h: number, values: any) {
        const p: SpotParams = { ...DEFAULTS };
        for (const k in DEFAULTS) if (values[k] !== undefined) (p as any)[k] = values[k];
        const key = [w, h, p.window, p.hint, p.angle, p.tolerance, p.pickX, p.pickY,
            p.lightness, p.surround, p.sizeSel, p.lines].join('_');
        let c: SpotMap = values._cache;
        if (!c || c.key !== key) {
            c = computeSpotMap(data, w, h, p, key);
            values._cache = c;
        }
        renderOutput(data, w, h, c, p);
    }
});

// ---------------- score map ----------------

function computeSpotMap(data: Uint8ClampedArray, w: number, h: number, p: SpotParams, key: string): SpotMap {
    const s = Math.max(1, Math.round(p.window / 16));
    const rIn = Math.max(2, Math.round(p.window / 2 / s));
    const rOut = Math.max(rIn + 1, Math.round(rIn * p.surround));
    const ws = Math.max(1, Math.floor(w / s)), hs = Math.max(1, Math.floor(h / s));
    const { L, A, B } = labDownscaled(data, w, ws, hs, s);

    let dir: number | null = null;
    if (p.hint === 'direction') dir = p.angle;
    else if (p.hint === 'pick' && p.pickX >= 0) {
        const x = Math.min(ws - 1, Math.floor(p.pickX * ws)), y = Math.min(hs - 1, Math.floor(p.pickY * hs));
        dir = Math.atan2(pointZ(B, ws, hs, x, y, rIn, rOut), pointZ(A, ws, hs, x, y, rIn, rOut)) * 180 / Math.PI;
    }
    const score = (ri: number, ro: number) => spotScore(L, A, B, ws, hs, ri, ro, dir, p.tolerance, p.lightness);

    let S = score(rIn, rOut);
    if (p.sizeSel > 0) S = zMix(S, score(2 * rIn, 2 * rOut), p.sizeSel);
    if (p.lines > 0) S = zMix(S, thinLineShare(L, ws, hs, 1.5, 12), p.lines);
    S = image.boxFilter(S, ws, hs, Math.max(1, rIn >> 1), 'valid');

    const [lo, hi] = percentiles(S, 0.5, 0.999);
    return { key, map: S, ws, hs, s, peaks: topPeaks(S, ws, hs, 2 * rIn + 1, MAX_SPOTS), lo, hi };
}

// Box-average s x s blocks, then Lab: L / 100, a*, b* (a*, b* de-blocked by a guided filter with L as guide).
function labDownscaled(data: Uint8ClampedArray, w: number, ws: number, hs: number, s: number) {
    const n = ws * hs, inv = 1 / (s * s);
    const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
    for (let y = 0; y < hs; y++) {
        for (let x = 0; x < ws; x++) {
            let r = 0, g = 0, b = 0;
            for (let dy = 0; dy < s; dy++) {
                let o = ((y * s + dy) * w + x * s) * 4;
                for (let dx = 0; dx < s; dx++, o += 4) { r += data[o]; g += data[o + 1]; b += data[o + 2]; }
            }
            const lab = image.rgbToLab(r * inv, g * inv, b * inv);
            const i = y * ws + x;
            L[i] = lab[0] / 100; A[i] = lab[1]; B[i] = lab[2];
        }
    }
    return { L, A: image.guidedFilterGrayscale(L, A, ws, hs, 4, 0.002), B: image.guidedFilterGrayscale(L, B, ws, hs, 4, 0.002) };
}

// Center-surround z: (inner mean - ring mean) / ring std, windows counted inside the image only.
function csZ(X: Float32Array, w: number, h: number, rIn: number, rOut: number): Float32Array {
    const X2 = new Float32Array(X.length);
    for (let i = 0; i < X.length; i++) X2[i] = X[i] * X[i];
    const z = image.boxFilter(X, w, h, rIn, 'valid');
    const mo = image.boxFilter(X, w, h, rOut, 'valid'), m2 = image.boxFilter(X2, w, h, rOut, 'valid');
    for (let i = 0; i < z.length; i++) z[i] = (z[i] - mo[i]) / Math.sqrt(Math.max(m2[i] - mo[i] * mo[i], 1e-4));
    return z;
}

// The same z at one pixel (for the picked direction).
function pointZ(X: Float32Array, w: number, h: number, x: number, y: number, rIn: number, rOut: number): number {
    const mean = (r: number, sq: boolean) => {
        let sum = 0, n = 0;
        for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++)
            for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) { const v = X[yy * w + xx]; sum += sq ? v * v : v; n++; }
        return sum / n;
    };
    const mo = mean(rOut, false);
    return (mean(rIn, false) - mo) / Math.sqrt(Math.max(mean(rOut, true) - mo * mo, 1e-4));
}

function spotScore(L: Float32Array, A: Float32Array, B: Float32Array, w: number, h: number, rIn: number, rOut: number,
                   dir: number | null, tolerance: number, light: Lightness): Float32Array {
    const za = csZ(A, w, h, rIn, rOut), zb = csZ(B, w, h, rIn, rOut);
    const zl = light === 'ignore' ? null : csZ(L, w, h, rIn, rOut);
    const t = (dir === null ? 0 : dir) * Math.PI / 180, ct = Math.cos(t), st = Math.sin(t);
    const k = tolerance >= 90 ? 0 : 1 / Math.tan(Math.max(tolerance, 1) * Math.PI / 180);
    // share of the inner window inside the image, per column and per row
    const side = 2 * rIn + 1, cx = new Float32Array(w), cy = new Float32Array(h);
    for (let x = 0; x < w; x++) cx[x] = (Math.min(w - 1, x + rIn) - Math.max(0, x - rIn) + 1) / side;
    for (let y = 0; y < h; y++) cy[y] = (Math.min(h - 1, y + rIn) - Math.max(0, y - rIn) + 1) / side;
    const S = new Float32Array(w * h);
    for (let y = 0, i = 0; y < h; y++) {
        for (let x = 0; x < w; x++, i++) {
            const a = za[i], b = zb[i];
            let v: number;
            if (dir === null) v = Math.sqrt(a * a + b * b);
            else v = Math.max(a * ct + b * st - k * Math.abs(b * ct - a * st), 0);
            if (zl) {
                const lz = zl[i];
                const lp = light === 'any' ? Math.abs(lz) : Math.max(light === 'lighter' ? lz : -lz, 0);
                v = Math.sqrt(v * v + lp * lp);
            }
            S[i] = v * Math.sqrt(cx[x] * cy[y]);
        }
    }
    return S;
}

// Share of thin-line energy: (|big eigenvalue| - |small|) / |big| of the Hessian, box-averaged; a 3 sigma border band is skipped.
function thinLineShare(I: Float32Array, w: number, h: number, sigma: number, r: number): Float32Array {
    const rad = Math.ceil(4 * sigma), len = 2 * rad + 1;
    const g0 = new Float32Array(len), g1 = new Float32Array(len), g2 = new Float32Array(len);
    let sum = 0;
    for (let i = 0; i < len; i++) { const x = i - rad; g0[i] = Math.exp(-x * x / (2 * sigma * sigma)); sum += g0[i]; }
    const s2 = sigma * sigma;
    for (let i = 0; i < len; i++) {
        const x = i - rad;
        g0[i] /= sum; g1[i] = -x / s2 * g0[i]; g2[i] = (x * x / (s2 * s2) - 1 / s2) * g0[i];
    }
    const conv = (X: Float32Array, kx: Float32Array, ky: Float32Array) =>
        image.convolve1d(image.convolve1d(X, w, h, kx, false, 'symmetric'), w, h, ky, true, 'symmetric');
    const hxx = conv(I, g2, g0), hyy = conv(I, g0, g2), hxy = conv(I, g1, g1);
    const b = Math.ceil(3 * sigma);
    const num = new Float32Array(w * h), den = new Float32Array(w * h);
    for (let y = b; y < h - b; y++) {
        for (let x = b; x < w - b; x++) {
            const i = y * w + x;
            const xx = s2 * hxx[i], yy = s2 * hyy[i], xy = s2 * hxy[i];
            const tr = (xx + yy) / 2, dd = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy);
            const e1 = Math.abs(tr + dd), e2 = Math.abs(tr - dd);
            const big = Math.max(e1, e2);
            num[i] = big - Math.min(e1, e2); den[i] = big;
        }
    }
    const N = image.boxFilter(num, w, h, r, 'valid'), D = image.boxFilter(den, w, h, r, 'valid');
    for (let i = 0; i < N.length; i++) N[i] = N[i] / (D[i] + 1e-6);
    return N;
}

// z(S) - weight * z(T), z over the whole map.
function zMix(S: Float32Array, T: Float32Array, weight: number): Float32Array {
    const stats = (X: Float32Array) => {
        let m = 0, q = 0;
        for (let i = 0; i < X.length; i++) m += X[i];
        m /= X.length;
        for (let i = 0; i < X.length; i++) q += (X[i] - m) ** 2;
        return [m, Math.sqrt(q / X.length) || 1];
    };
    const [ms, ss] = stats(S), [mt, st] = stats(T);
    const out = new Float32Array(S.length);
    for (let i = 0; i < S.length; i++) out[i] = (S[i] - ms) / ss - weight * (T[i] - mt) / st;
    return out;
}

// Greedy peaks: take the maximum, blank a (2 radius + 1) square around it, repeat.
function topPeaks(S: Float32Array, w: number, h: number, radius: number, n: number): number[] {
    const M = new Float32Array(S), out: number[] = [];
    for (let k = 0; k < n; k++) {
        let best = -1, bv = -Infinity;
        for (let i = 0; i < M.length; i++) if (M[i] > bv) { bv = M[i]; best = i; }
        if (best < 0) break;
        out.push(best);
        const px = best % w, py = Math.floor(best / w);
        for (let y = Math.max(0, py - radius); y <= Math.min(h - 1, py + radius); y++)
            for (let x = Math.max(0, px - radius); x <= Math.min(w - 1, px + radius); x++) M[y * w + x] = -Infinity;
    }
    return out;
}

function percentiles(S: Float32Array, ...q: number[]): number[] {
    const step = Math.max(1, Math.floor(S.length / 200000));
    const sample = new Float32Array(Math.ceil(S.length / step));
    for (let i = 0, j = 0; i < S.length; i += step) sample[j++] = S[i];
    sample.sort();
    return q.map(v => sample[Math.min(sample.length - 1, Math.floor(v * sample.length))]);
}

// ---------------- output ----------------

function renderOutput(data: Uint8ClampedArray, w: number, h: number, c: SpotMap, p: SpotParams) {
    const { map, ws, hs, s, lo } = c;
    const span = c.hi - lo || 1;
    if (p.output !== 'original') {
        const lut = new Uint8Array(256 * 3);
        for (let i = 0; i < 256; i++) { const col = plot.getColor(i / 255, p.palette); lut[i * 3] = col[0]; lut[i * 3 + 1] = col[1]; lut[i * 3 + 2] = col[2]; }
        for (let Y = 0; Y < h; Y++) {
            const fy = Math.max(0, Math.min(hs - 1, (Y + 0.5) / s - 0.5));
            const y0 = Math.floor(fy), y1 = Math.min(hs - 1, y0 + 1), wy = fy - y0;
            for (let X = 0; X < w; X++) {
                const fx = Math.max(0, Math.min(ws - 1, (X + 0.5) / s - 0.5));
                const x0 = Math.floor(fx), x1 = Math.min(ws - 1, x0 + 1), wx = fx - x0;
                const v = (map[y0 * ws + x0] * (1 - wx) + map[y0 * ws + x1] * wx) * (1 - wy)
                        + (map[y1 * ws + x0] * (1 - wx) + map[y1 * ws + x1] * wx) * wy;
                const t = Math.max(0, Math.min(1, (v - lo) / span));
                const o = (Y * w + X) * 4;
                if (p.output === 'heatmap') {
                    const li = Math.round(t * 255) * 3;
                    data[o] = lut[li]; data[o + 1] = lut[li + 1]; data[o + 2] = lut[li + 2];
                } else {
                    const f = 0.25 + 0.75 * t;
                    data[o] *= f; data[o + 1] *= f; data[o + 2] *= f;
                }
            }
        }
    }
    const R = p.window, th = Math.max(2, Math.round(p.window / 16));
    const fs = Math.max(2, Math.min(12, Math.round(p.window / 10)));
    for (let k = 0; k < Math.min(p.spots, c.peaks.length); k++) {
        const px = (c.peaks[k] % ws) * s + (s >> 1), py = Math.floor(c.peaks[k] / ws) * s + (s >> 1);
        drawRing(data, w, h, px, py, R, th + 2, 0, 0, 0);
        if (k === 0) drawRing(data, w, h, px, py, R, th, 255, 220, 0);
        else drawRing(data, w, h, px, py, R, th, 0, 220, 255);
        drawNumber(data, w, h, k + 1, px + R + th + 3, py - R, fs);
    }
}

function drawRing(data: Uint8ClampedArray, w: number, h: number, cx: number, cy: number, R: number, th: number,
                  r: number, g: number, b: number) {
    const outer = R + th / 2, inner = R - th / 2;
    for (let y = Math.max(0, Math.floor(cy - outer)); y <= Math.min(h - 1, Math.ceil(cy + outer)); y++) {
        for (let x = Math.max(0, Math.floor(cx - outer)); x <= Math.min(w - 1, Math.ceil(cx + outer)); x++) {
            const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
            if (d >= inner && d <= outer) { const o = (y * w + x) * 4; data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255; }
        }
    }
}

// 3x5 digit glyphs, one bit per cell, rows top to bottom, 3 bits per row (left = high bit).
const DIGITS = [0x7B6F, 0x2C97, 0x73E7, 0x73CF, 0x5BC9, 0x79CF, 0x79EF, 0x7249, 0x7BEF, 0x7BCF];

// White digits with a black outline, cell size fs px, top-left at (x0, y0).
function drawNumber(data: Uint8ClampedArray, w: number, h: number, n: number, x0: number, y0: number, fs: number) {
    const text = String(n);
    const fill = (x: number, y: number, size: number, v: number) => {
        for (let yy = Math.max(0, y); yy < Math.min(h, y + size); yy++)
            for (let xx = Math.max(0, x); xx < Math.min(w, x + size); xx++) {
                const o = (yy * w + xx) * 4; data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255;
            }
    };
    for (const pass of [0, 1]) {
        for (let d = 0; d < text.length; d++) {
            const bits = DIGITS[text.charCodeAt(d) - 48];
            for (let row = 0; row < 5; row++) {
                for (let col = 0; col < 3; col++) {
                    if (!((bits >> (14 - row * 3 - col)) & 1)) continue;
                    const x = x0 + (d * 4 + col) * fs, y = y0 + row * fs;
                    if (pass === 0) fill(x - 1, y - 1, fs + 2, 0);
                    else fill(x, y, fs, 255);
                }
            }
        }
    }
}

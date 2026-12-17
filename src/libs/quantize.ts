// Color quantization (pure, no DOM). Median cut over the unique opaque colors, weighted by pixel count.

export type RGB = [number, number, number];

// Palette of at most maxColors for pixels with alpha >= alphaThreshold. Exact colors when they already fit.
function medianCut(rgba: ArrayLike<number>, maxColors: number, alphaThreshold = 128): RGB[] {
    const counts: Record<number, number> = {};
    const keys: number[] = [];
    for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] < alphaThreshold) continue;
        const k = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
        if (counts[k] === undefined) { counts[k] = 0; keys.push(k); }
        counts[k]++;
    }
    const toRgb = (k: number): RGB => [(k >> 16) & 255, (k >> 8) & 255, k & 255];
    if (keys.length <= maxColors) {
        return keys.sort((a, b) => counts[b] - counts[a]).map(toRgb);
    }

    type Box = { colors: RGB[]; weights: number[] };
    const range = (b: Box, c: number) => {
        let lo = 255, hi = 0;
        b.colors.forEach(col => { if (col[c] < lo) lo = col[c]; if (col[c] > hi) hi = col[c]; });
        return hi - lo;
    };
    let boxes: Box[] = [{ colors: keys.map(toRgb), weights: keys.map(k => counts[k]) }];

    while (boxes.length < maxColors) {
        // Split the box with the widest channel range (ties → more pixels)
        let best = -1, bestScore = -1, bestCh = 0;
        boxes.forEach((b, i) => {
            if (b.colors.length < 2) return;
            for (let c = 0; c < 3; c++) {
                const r = range(b, c);
                const score = r * 1e7 + b.weights.reduce((s, w) => s + w, 0);
                if (r > 0 && score > bestScore) { bestScore = score; best = i; bestCh = c; }
            }
        });
        if (best < 0) break;
        const box = boxes[best];
        const order = box.colors.map((_, i) => i).sort((a, b) => box.colors[a][bestCh] - box.colors[b][bestCh]);
        const total = box.weights.reduce((s, w) => s + w, 0);
        let acc = 0, cut = 1;
        for (let i = 0; i < order.length - 1; i++) {
            acc += box.weights[order[i]];
            if (acc >= total / 2) { cut = i + 1; break; }
            cut = i + 1;
        }
        const pick = (idx: number[]): Box => ({ colors: idx.map(i => box.colors[i]), weights: idx.map(i => box.weights[i]) });
        boxes.splice(best, 1, pick(order.slice(0, cut)), pick(order.slice(cut)));
    }

    return boxes.map(b => {
        const sum = [0, 0, 0];
        let w = 0;
        b.colors.forEach((c, i) => { sum[0] += c[0] * b.weights[i]; sum[1] += c[1] * b.weights[i]; sum[2] += c[2] * b.weights[i]; w += b.weights[i]; });
        return [Math.round(sum[0] / w), Math.round(sum[1] / w), Math.round(sum[2] / w)] as RGB;
    });
}

// Index of the closest palette color (squared RGB distance)
function nearest(palette: RGB[], r: number, g: number, b: number): number {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < palette.length; i++) {
        const p = palette[i];
        const d = (r - p[0]) * (r - p[0]) + (g - p[1]) * (g - p[1]) + (b - p[2]) * (b - p[2]);
        if (d < bestD) { bestD = d; best = i; if (d === 0) break; }
    }
    return best;
}

export const quantize = { medianCut, nearest };

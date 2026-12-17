import { ExemplarFill } from '../filters/gen/inpaint/exemplar-fill';
import { random } from '../libs/random';
import { type TestRunner, expectArrayClose, expectEqual } from './test-helpers';

// Pure image builders: RGBA w x h from a color function; a rectangular hole
const makeImage = (w: number, h: number, color: (x: number, y: number) => [number, number, number]) => {
    const px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const [r, g, b] = color(x, y), i = (y * w + x) * 4;
        px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
    }
    return px;
};
const rectHole = (w: number, h: number, x0: number, y0: number, x1: number, y1: number) => {
    const hole = new Uint8Array(w * h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hole[y * w + x] = 1;
    return hole;
};
// Hole pixels are scrambled first, so a test passes only if the fill really rebuilds them
const scramble = (px: Uint8ClampedArray, hole: Uint8Array) => {
    const out = new Uint8ClampedArray(px);
    for (let i = 0; i < hole.length; i++) if (hole[i]) { out[i * 4] = 255; out[i * 4 + 1] = 0; out[i * 4 + 2] = 255; }
    return out;
};
const opts = (smoothing = 0): ExemplarFill.Options => ({ patchSize: 5, searchRadius: 20, smoothing });

export function runExemplarFillTests(runner: TestRunner) {
    runner.test('exemplar fill: no hole leaves the image unchanged', () => {
        const img = makeImage(16, 12, (x, y) => [x * 9, y * 13, 77]);
        const px = new Uint8ClampedArray(img);
        ExemplarFill.fill(px, 16, 12, new Uint8Array(16 * 12), opts());
        return expectArrayClose(px, img, 0);
    });

    runner.test('exemplar fill: flat color is filled with that color', () => {
        const img = makeImage(30, 30, () => [40, 120, 200]);
        const hole = rectHole(30, 30, 10, 10, 20, 20);
        const px = scramble(img, hole);
        ExemplarFill.fill(px, 30, 30, hole, opts(0.5));
        return expectArrayClose(px, img, 0);
    });

    runner.test('exemplar fill: vertical stripes continue through the hole', () => {
        const img = makeImage(40, 40, x => (x % 4 < 2 ? [0, 0, 0] : [255, 255, 255]));
        const hole = rectHole(40, 40, 12, 12, 28, 28);
        const px = scramble(img, hole);
        ExemplarFill.fill(px, 40, 40, hole, opts());
        return expectArrayClose(px, img, 0);
    });

    runner.test('exemplar fill: stripes stay exact with full seam smoothing (refinement)', () => {
        const img = makeImage(40, 40, x => (x % 4 < 2 ? [0, 0, 0] : [255, 255, 255]));
        const hole = rectHole(40, 40, 12, 12, 28, 28);
        const px = scramble(img, hole);
        ExemplarFill.fill(px, 40, 40, hole, opts(1));
        return expectArrayClose(px, img, 0);
    });

    runner.test('exemplar fill: a horizontal line is continued, not cut', () => {
        const img = makeImage(60, 40, (x, y) => (y === 20 || y === 21 ? [20, 20, 20] : [230, 230, 230]));
        const hole = rectHole(60, 40, 22, 13, 38, 29);
        const px = scramble(img, hole);
        ExemplarFill.fill(px, 60, 40, hole, opts());
        return expectArrayClose(px, img, 0);
    });

    runner.test('exemplar fill: a line crosses a hole much wider than the search radius', () => {
        // Deep in the hole the search square reaches only a plain strip below it: the line outside must still be found
        const onLine = (x: number, y: number) => Math.abs(y - (50 + x / 2)) <= 1.5;
        const img = makeImage(400, 300, (x, y) => (onLine(x, y) ? [30, 30, 30] : [40 + (x >> 1), 90 + (x >> 2), 150 - (x >> 2)]));
        const hole = rectHole(400, 300, 170, 110, 230, 170);
        const px = scramble(img, hole);
        ExemplarFill.fill(px, 400, 300, hole, { patchSize: 9, searchRadius: 25, smoothing: 0 });
        const light: number[] = [];
        for (let x = 170; x < 230; x++) {
            const i = (Math.round(50 + x / 2) * 400 + x) * 4;
            if (px[i] + px[i + 1] + px[i + 2] > 240) light.push(x);
        }
        return { pass: light.length === 0, details: { light } };
    });

    runner.test('exemplar fill: texture does not grow into a flat area above it', () => {
        // The hole is mostly surrounded by flat sky; only its bottom rows lie in a noisy ground texture (from row 36).
        // Ground may reach about one patch above its edge, never further
        const r = random.seeded(11);
        const img = makeImage(80, 60, (x, y) => (y < 36 ? [90, 140, 200] : [100 + Math.floor(r() * 90), 80 + Math.floor(r() * 60), 40 + Math.floor(r() * 40)]));
        const hole = rectHole(80, 60, 25, 10, 55, 40);
        const px = scramble(img, hole);
        ExemplarFill.fill(px, 80, 60, hole, opts());
        let grown = 0;
        for (let y = 10; y < 30; y++) for (let x = 25; x < 55; x++) {
            const i = (y * 80 + x) * 4;
            if (Math.abs(px[i] - 90) + Math.abs(px[i + 1] - 140) + Math.abs(px[i + 2] - 200) > 30) grown++;
        }
        return { pass: grown === 0, details: { grown } };
    });

    runner.test('exemplar fill: known pixels never change, the result repeats', () => {
        const r = random.seeded(5);
        const img = makeImage(48, 36, () => [Math.floor(r() * 256), Math.floor(r() * 256), Math.floor(r() * 256)]);
        const hole = rectHole(48, 36, 15, 10, 31, 24);
        const a = scramble(img, hole), b = scramble(img, hole);
        ExemplarFill.fill(a, 48, 36, hole, opts(0.4));
        ExemplarFill.fill(b, 48, 36, hole, opts(0.4));
        let changedKnown = 0;
        for (let i = 0; i < hole.length; i++) if (!hole[i] && (a[i * 4] !== img[i * 4] || a[i * 4 + 3] !== img[i * 4 + 3])) changedKnown++;
        return { pass: changedKnown === 0 && expectArrayClose(a, b, 0).pass, details: { changedKnown } };
    });

    runner.test('exemplar fill: hole larger than any free patch falls back to the nearest color', () => {
        // Only a 2-pixel frame is known: no 5x5 patch fits, every pixel still gets a frame color
        const img = makeImage(12, 12, () => [10, 200, 30]);
        const hole = rectHole(12, 12, 2, 2, 10, 10);
        const px = scramble(img, hole);
        ExemplarFill.fill(px, 12, 12, hole, opts());
        return expectArrayClose(px, img, 0);
    });

    runner.test('exemplar fill: even patch size is rounded to odd', () =>
        expectEqual((() => {
            const img = makeImage(30, 30, x => (x % 4 < 2 ? [0, 0, 0] : [255, 255, 255]));
            const hole = rectHole(30, 30, 10, 10, 20, 20);
            const px = scramble(img, hole);
            ExemplarFill.fill(px, 30, 30, hole, { patchSize: 6, searchRadius: 20, smoothing: 0 });
            return Array.from(px).every((v, i) => v === img[i]);
        })(), true));
}

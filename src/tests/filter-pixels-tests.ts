// Pure helpers shared by the main thread and the filter worker (core/filter-pixels.ts): masking, posted values, value keys.
import { processMasked, workerValues, valuesKey } from '../core/filter-pixels';
import { type TestRunner, expectEqual } from './test-helpers';

export function runFilterPixelsTests(runner: TestRunner) {
    const t = (name: string, actual: any, expected: any) => runner.test('filterPixels: ' + name, () => expectEqual(actual, expected));
    const invert = (d: Uint8ClampedArray) => { for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; } };

    // 3 pixels: mask alpha 0 (keep), 255 (filtered), 128 (half)
    const px = () => new Uint8ClampedArray([10, 20, 30, 255, 10, 20, 30, 255, 100, 100, 100, 255]);
    const mask = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 128]);
    const masked = px();
    processMasked(masked, 3, 1, mask, invert);
    t('mask alpha 0 keeps, 255 filters, 128 blends', Array.from(masked), [10, 20, 30, 255, 245, 235, 225, 255, 128, 128, 128, 255]);
    const plain = px();
    processMasked(plain, 3, 1, null, invert);
    t('no mask = filter everywhere', Array.from(plain.subarray(0, 4)), [245, 235, 225, 255]);

    const v = workerValues({ a: 1, pts: [{ x: 1 }], _cache: { big: 1 }, _luts: [1, 2], fn: () => 0 });
    t('posted values drop _cache and functions, keep other _ keys', Object.keys(v).sort(), ['_luts', 'a', 'pts']);

    const lut = new Uint8Array([1, 2, 3]);
    t('same values → same key', valuesKey({ a: 1, lut }), valuesKey({ a: 1, lut: new Uint8Array([1, 2, 3]) }));
    t('typed array content changes the key', valuesKey({ lut }) === valuesKey({ lut: new Uint8Array([1, 2, 4]) }), false);
    t('typed arrays are hashed, not spelled out', valuesKey({ lut: new Uint8Array(1000) }).length < 60, true);
}

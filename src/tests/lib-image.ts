import { image } from '../libs/image';
import { type TestRunner, expectArrayClose } from './test-helpers';

export function runImageTests(runner: TestRunner) {
    const { padTo2D, convolve1d } = image;

    function test({ name, actual, expected, epsilon = 0.0001 }: { name: string, actual: any, expected: number[], epsilon?: number }) {
        runner.test(name, () => expectArrayClose(actual, expected, epsilon));
    }

    // ==========================================
    // padTo2D
    // ==========================================
    console.group("Testing padTo2D");

    test({
        name: "Standard: Constant Padding (Centering)",
        actual: padTo2D([1, 2], 2, 1, 4, 3, 'constant'),
        expected: [0, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 0]
    });

    test({
        name: "Extreme: Symmetric Padding > Image Size",
        actual: padTo2D([1, 2], 2, 1, 10, 1, 'symmetric'),
        expected: [1, 2, 2, 1, 1, 2, 2, 1, 1, 2]
    });

    test({
        name: "Extreme: Reflect Padding > Image Size",
        actual: padTo2D([1, 2, 3], 3, 1, 11, 1, 'reflect'),
        expected: [1, 2, 3, 2, 1, 2, 3, 2, 1, 2, 3]
    });

    console.groupEnd();

    // ==========================================
    // convolve1d
    // ==========================================
    console.group("Testing convolve1d");

    const img = new Float32Array([10, 20, 30]);

    test({
        name: "Standard: Horizontal Identity",
        actual: convolve1d(img, 3, 1, [0, 1, 0], false),
        expected: [10, 20, 30]
    });

    test({
        name: "Standard: Shift Right (Reads Left)",
        actual: convolve1d(img, 3, 1, [1, 0, 0], false, 'constant'),
        expected: [0, 10, 20]
    });

    test({
        name: "Extreme: Kernel > Image (Symmetric/RepeatEdge)",
        actual: convolve1d(new Float32Array([10, 20]), 2, 1, [1, 0, 0, 0, 0, 0, 0], false, 'symmetric'),
        expected: [20, 20]
    });

    test({
        name: "Extreme: Kernel > Image (Reflect/Mirror)",
        actual: convolve1d(new Float32Array([10, 20]), 2, 1, [1, 0, 0, 0, 0, 0, 0], false, 'reflect'),
        expected: [20, 10]
    });

    test({
        name: "Extreme: Wrap Mode (Full Period)",
        actual: convolve1d(new Float32Array([1, 2, 3]), 3, 1, [1, 0, 0, 0, 0, 0, 0], false, 'wrap'),
        expected: [1, 2, 3]
    });

    test({
        name: "Vertical: Wrap Mode",
        actual: convolve1d(new Float32Array([1, 2, 3, 4]), 2, 2, [1, 0, 0], true, 'wrap'),
        expected: [3, 4, 1, 2]
    });

    console.groupEnd();

    // ==========================================
    // boxFilter
    // ==========================================
    console.group("Testing boxFilter");

    // Reference: plain loops over the window, counting only pixels inside the image.
    const bruteValid = (d: number[], w: number, h: number, r: number) => {
        const out: number[] = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let s = 0, n = 0;
            for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++)
                for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) { s += d[yy * w + xx]; n++; }
            out.push(s / n);
        }
        return out;
    };
    const grid = [3, 7, 1, 0, 9, 4, 2, 8, 6, 5, 1, 2, 7, 3, 0, 4, 8, 6, 9, 1];  // 5 x 4

    test({
        name: "Ramp: clamp repeats the edge pixel",
        actual: image.boxFilter(new Float32Array([0, 1, 2, 3]), 4, 1, 1),
        expected: [1 / 3, 1, 2, 8 / 3]
    });

    test({
        name: "Ramp: valid averages inside pixels only",
        actual: image.boxFilter(new Float32Array([0, 1, 2, 3]), 4, 1, 1, 'valid'),
        expected: [0.5, 1, 2, 2.5]
    });

    for (const r of [0, 1, 2, 3, 7]) {
        test({
            name: `Valid vs brute force (5x4, r=${r})`,
            actual: image.boxFilter(new Float32Array(grid), 5, 4, r, 'valid'),
            expected: bruteValid(grid, 5, 4, r)
        });
    }

    console.groupEnd();
}
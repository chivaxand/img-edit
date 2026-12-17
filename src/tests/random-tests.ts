import { random } from '../libs/random';
import { type TestRunner, expectArrayClose, expectEqual, expectRange } from './test-helpers';

const take = (seed: number, n: number) => { const r = random.seeded(seed); return Array.from({ length: n }, () => r()); };

export function runRandomTests(runner: TestRunner) {
    // Reference values of mulberry32: recorded seeds (pixelate Voronoi, macros) must keep giving the same pixels
    runner.test('random: seed 1 reference sequence', () => expectArrayClose(take(1, 3), [0.6270739405881613, 0.002735721180215478, 0.5274470399599522], 0));
    runner.test('random: same seed, same sequence', () => expectArrayClose(take(12345, 20), take(12345, 20), 0));
    runner.test('random: different seeds differ', () => ({ pass: take(1, 5).some((v, i) => v !== take(2, 5)[i]) }));
    runner.test('random: values in [0, 1), mean ~0.5', () => {
        const v = take(7, 10000);
        const inRange = v.every(x => x >= 0 && x < 1);
        const mean = v.reduce((a, b) => a + b, 0) / v.length;
        return inRange ? expectRange(mean, 0.49, 0.51) : { pass: false, details: 'value out of [0, 1)' };
    });
    runner.test('random: randomSeed is a whole number 0..65535', () => {
        const s = Array.from({ length: 200 }, () => random.randomSeed());
        return { pass: s.every(x => Number.isInteger(x) && x >= 0 && x <= 65535), details: s.slice(0, 5) };
    });
    runner.test('random: toSeed', () => expectEqual(
        ['42', 3.7, '-3', 'abc', '', 1e12, NaN].map(random.toSeed),
        [42, 3, 0, 0, 0, 4294967295, 0]));
}

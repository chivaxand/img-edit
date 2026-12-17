// Pure filter-parameter helpers (core/filter-params.ts): defaults, coercion, keys.
import { cloneValues, fillDefaults, coerceParam, paramKeys } from '../core/filter-params';
import { type TestRunner, expectEqual } from './test-helpers';

export function runFilterParamsTests(runner: TestRunner) {
    const t = (name: string, actual: any, expected: any) => runner.test('filterParams: ' + name, () => expectEqual(actual, expected));

    const defaults = { a: 1, pts: [{ x: 0, y: 0 }], nested: { k: 'v' } };
    const copy = cloneValues(defaults);
    t('clone is deep and equal', copy, defaults);
    t('clone does not share objects', copy.pts[0] !== defaults.pts[0] && copy.nested !== defaults.nested, true);

    const values: any = { a: 5, _cache: { big: true } };
    const same = fillDefaults(values, defaults);
    t('fillDefaults keeps the same object (its _cache survives)', same === values && values._cache.big === true, true);
    t('fillDefaults keeps given values and adds missing ones', [values.a, values.nested.k, values.pts.length], [5, 'v', 1]);
    t('fillDefaults copies default objects', values.pts !== defaults.pts, true);

    t('range text → number', coerceParam({ key: 'r', type: 'range', label: 'R', min: 0, max: 1 } as any, '0.25'), 0.25);
    t('angle number stays', coerceParam({ key: 'a', type: 'angle', label: 'A' } as any, 90), 90);
    t('bad number → 0', coerceParam({ key: 'n', type: 'number', label: 'N' } as any, 'x'), 0);
    t('select stays a string', coerceParam({ key: 's', type: 'select', label: 'S', options: [] } as any, '3'), '3');
    t('parse overrides', coerceParam({ key: 's', type: 'select', label: 'S', options: [], parse: Number } as any, '3'), 3);
    t('checkbox → boolean', coerceParam({ key: 'c', type: 'checkbox', label: 'C' } as any, 1), true);

    t('keys in order, groups and sections flattened, layout items skipped', paramKeys([
        { key: 'a', type: 'range', label: 'A', min: 0, max: 1 },
        { type: 'heading', label: 'H' },
        { type: 'group', label: 'G', params: [{ key: 'b', type: 'checkbox', label: 'B' }, { type: 'section', label: 'S', params: [{ key: 'c', type: 'color', label: 'C' }] }] }
    ] as any), ['a', 'b', 'c']);
}

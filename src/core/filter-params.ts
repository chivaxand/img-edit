// Pure helpers for filter parameters (no DOM, only libs/ at runtime): defaults, coercion, visibility.
// Used by the dialog (ui/filter-params.ts) and the engine (macro replay); tested in Node.
import type { ParamSpec } from '~/core/filter-registry';
import { random } from '~/libs/random';

/** Deep copy of plain data (objects, arrays, primitives): dialogs never share default objects. */
export function cloneValues<T>(v: T): T {
    if (Array.isArray(v)) return v.map(x => cloneValues(x)) as any;
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
        const out: any = {};
        Object.keys(v as any).forEach(k => out[k] = cloneValues((v as any)[k]));
        return out;
    }
    return v;
}

/** Fills keys missing in `values` from `defaults` (copied), in place: the same object keeps its `_cache`. */
export function fillDefaults<V extends object>(values: V, defaults: Partial<V> | undefined): V {
    if (!defaults) return values;
    Object.keys(defaults).forEach(k => {
        if (!(k in values)) (values as any)[k] = cloneValues((defaults as any)[k]);
    });
    return values;
}

/** Raw control value → stored value. */
export function coerceParam(spec: ParamSpec<any>, raw: any): any {
    if ('parse' in spec && spec.parse) return spec.parse(raw);
    switch (spec.type) {
        case 'range': case 'number': case 'angle': {
            const n = typeof raw === 'number' ? raw : parseFloat(String(raw));
            return isNaN(n) ? 0 : n;
        }
        case 'checkbox': return !!raw;
        case 'seed': return random.toSeed(raw);
        default: return raw;
    }
}

/** Keys of every value row, in order (groups and sections included). */
export function paramKeys(specs: ParamSpec<any>[]): string[] {
    const out: string[] = [];
    specs.forEach(s => {
        if (s.type === 'group' || s.type === 'section') out.push(...paramKeys(s.params));
        else if ('key' in s && s.key) out.push(s.key);
    });
    return out;
}

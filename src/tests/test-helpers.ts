// Shared test types, assertions and logging (Node: ANSI colors, browser: CSS console groups).
// Keep es2016-compatible (no Object.entries/values).

export interface TestResult {
    pass: boolean;
    details?: any;
}

export interface AssertionResult {
    pass: boolean;
    details: Record<string, any>;
}

export interface TestConfig {
    showPassDetails: boolean;
}

// Optional runner capabilities: Node runner passes readFixture (path relative to test-data/) and readSources; browser passes nothing
export interface TestEnv {
    readFixture?: (relPath: string) => Uint8Array;
    /** Every .ts source under src/, keyed by path relative to src/ (import-structure tests) */
    readSources?: () => Record<string, string>;
}

export interface TestRunner {
    config?: TestConfig;
    test(name: string, fn: () => TestResult): void;
}

type NumArray = ArrayLike<number>;

// Flatten number[] / typed array / array of rows into number[]
export function toFlat(v: NumArray | NumArray[]): number[] {
    const a = v as any;
    if (a.length > 0 && typeof a[0] === 'object' && a[0] !== null) {
        const out: number[] = [];
        for (let i = 0; i < a.length; i++) out.push.apply(out, Array.prototype.slice.call(a[i]));
        return out;
    }
    return Array.prototype.slice.call(a);
}

export function expectClose(actual: number, expected: number, tol = 1e-4, label = 'val'): AssertionResult {
    const diff = Math.abs(actual - expected);
    return { pass: diff <= tol, details: { label, expected, actual, diff, tol } };
}

export function expectRange(actual: number, min: number, max: number, label = 'val'): AssertionResult {
    return { pass: actual >= min && actual <= max, details: { label, min, max, actual } };
}

export function expectEqual<T>(actual: T, expected: T, label = 'val'): AssertionResult {
    const pass = Object.is(actual, expected) || (
        typeof actual === 'object' && actual !== null &&
        typeof expected === 'object' && expected !== null &&
        JSON.stringify(actual) === JSON.stringify(expected)
    );
    return { pass, details: { label, expected, actual } };
}

// Element-wise compare with tolerance (scalar or per-index); NaN always fails. Accepts typed arrays and 2D rows.
export function expectArrayClose(actual: NumArray | NumArray[], expected: NumArray | NumArray[], tol: number | number[] = 1e-4, label = 'val'): AssertionResult {
    const act = toFlat(actual), exp = toFlat(expected);
    if (act.length !== exp.length) {
        return { pass: false, details: { label, error: `Array length mismatch: actual ${act.length} != expected ${exp.length}`, actual: act, expected: exp } };
    }
    const failures: Record<string, any>[] = [];
    let maxDiff = 0;
    for (let i = 0; i < act.length; i++) {
        const t = Array.isArray(tol) ? (tol[i] !== undefined ? tol[i] : tol[0]) : tol;
        const diff = Math.abs(act[i] - exp[i]);
        if (diff > maxDiff) maxDiff = diff;
        if (diff > t || Number.isNaN(diff)) failures.push({ index: i, expected: exp[i], actual: act[i], diff, tol: t });
    }
    if (failures.length > 0) {
        return { pass: false, details: { label, failedCount: failures.length, failures: failures.slice(0, 10), expected: exp, actual: act } };
    }
    return { pass: true, details: { label, maxDiff, tol } };
}

// Combine several assertions into one test result
export function assertAll(...results: (AssertionResult | TestResult)[]): TestResult {
    const failed = results.filter(r => !r.pass);
    return { pass: failed.length === 0, details: failed.length > 0 ? failed.map(f => f.details) : results.map(r => r.details) };
}

// ---------------- Logging ----------------

export type LogType = 'pass' | 'fail' | 'error' | 'header' | 'divider' | 'info';

const LOG_STYLES: Record<LogType, { prefix: string; ansi: string; css: string; isError?: boolean }> = {
    pass:    { prefix: '✔ PASS',  ansi: '\x1b[32m',   css: 'color: #4caf50; font-weight: bold;' },
    fail:    { prefix: '❌ FAIL',  ansi: '\x1b[31m',   css: 'color: #f44336; font-weight: bold;', isError: true },
    error:   { prefix: '❌ ERROR', ansi: '\x1b[31;1m', css: 'color: #f44336; font-weight: bold;', isError: true },
    header:  { prefix: '',        ansi: '\x1b[1;36m', css: 'font-size: 14px; font-weight: bold; color: #00bfff;' },
    divider: { prefix: '',        ansi: '\x1b[90m',   css: 'color: #555;' },
    info:    { prefix: 'ℹ',       ansi: '\x1b[36m',   css: 'color: #00bfff;' },
};

const proc = (globalThis as any).process;
const isNode = typeof proc !== 'undefined' && Boolean(proc.versions && proc.versions.node);

// Compact one-line-ish formatter for Node output (arrays of primitives inline, long arrays truncated)
export function formatCompact(val: any, indent = '  ', isRoot = true): string {
    if (val === null) return 'null';
    if (val === undefined) return 'undefined';
    if (typeof val === 'string') return `'${val}'`;
    if (typeof val !== 'object') return String(val);
    if (val instanceof Error) return val.stack || val.message;
    if (ArrayBuffer.isView(val)) val = Array.prototype.slice.call(val);
    if (Array.isArray(val)) {
        if (val.length === 0) return '[]';
        const shown = val.length > 50 ? val.slice(0, 50) : val;
        const more = val.length > 50 ? `, … +${val.length - 50}` : '';
        if (shown.every((it: any) => it === null || typeof it !== 'object')) {
            return `[${shown.map((it: any) => formatCompact(it, indent, false)).join(', ')}${more}]`;
        }
        if (!isRoot) {
            const inline = `[${shown.map((it: any) => formatCompact(it, indent, false)).join(', ')}${more}]`;
            if (inline.length <= 80 && inline.indexOf('\n') < 0) return inline;
        }
        return `[\n${shown.map((it: any) => `${indent}${formatCompact(it, indent + '  ', false)}`).join(',\n')}${more}\n]`;
    }
    const parts = Object.keys(val).map(k => `${k}: ${formatCompact(val[k], indent, false)}`);
    return `{ ${parts.join(', ')} }`;
}

export function logTest(type: LogType, msg = '---------------------------------------', details?: any, durationMs?: number) {
    const s = LOG_STYLES[type];
    const out = s.isError ? console.error : console.log;
    const time = durationMs !== undefined ? ` (${durationMs.toFixed(1)} ms)` : '';
    const text = s.prefix ? `${s.prefix}${time}: ${msg}` : (isNode && type === 'header' ? `=== ${msg} ===` : msg);

    if (isNode) {
        out(`${s.ansi}${text}\x1b[0m`);
        if (details !== undefined) out('   Details:', formatCompact(details));
    } else if (details !== undefined) {
        console.groupCollapsed(`%c${text}`, s.css);
        console.log('Details:', details);
        console.groupEnd();
    } else {
        out(`%c${text}`, s.css);
    }
}

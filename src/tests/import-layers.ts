// Import structure of src/ (runtime imports only: `import type` is erased). Needs env.readSources (Node runner);
// skipped in the browser. Rules: no import cycles; libs/ import only libs/; filter definitions load without the app;
// the app core does not import plugins, the shell or input (they register with it or are injected, never the reverse).
import { type TestRunner, type TestEnv, expectEqual } from './test-helpers';

/** Runtime import graph: file (relative to src/) → resolved .ts files it imports. */
export function importGraph(sources: Record<string, string>): Record<string, string[]> {
    const has = (p: string) => Object.prototype.hasOwnProperty.call(sources, p);
    const norm = (parts: string[]) => {
        const out: string[] = [];
        for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); }
        return out.join('/');
    };
    const resolveSpec = (spec: string, from: string): string | null => {
        let base: string;
        if (spec.indexOf('~/') === 0) base = norm(spec.slice(2).split('/'));
        else if (spec.charAt(0) === '.') base = norm(from.split('/').slice(0, -1).concat(spec.split('/')));
        else return null;
        for (const p of [base, base + '.ts', base + '/index.ts']) if (has(p)) return p;
        return null;
    };
    const graph: Record<string, string[]> = {};
    const re = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/gm;
    Object.keys(sources).forEach(file => {
        const deps: string[] = [];
        let m: RegExpExecArray | null;
        re.lastIndex = 0;
        while ((m = re.exec(sources[file])) !== null) {
            const r = resolveSpec(m[1], file);
            if (r && deps.indexOf(r) < 0) deps.push(r);
        }
        graph[file] = deps;
    });
    return graph;
}

/** Groups of files that import each other (directly or through others). */
export function importCycles(graph: Record<string, string[]>): string[][] {
    let index = 0;
    const stack: string[] = [], onStack: Record<string, boolean> = {}, idx: Record<string, number> = {}, low: Record<string, number> = {};
    const groups: string[][] = [];
    const visit = (v: string) => {
        idx[v] = low[v] = index++; stack.push(v); onStack[v] = true;
        (graph[v] || []).forEach(w => {
            if (idx[w] === undefined) { visit(w); low[v] = Math.min(low[v], low[w]); }
            else if (onStack[w]) low[v] = Math.min(low[v], idx[w]);
        });
        if (low[v] === idx[v]) {
            const group: string[] = [];
            let w: string;
            do { w = stack.pop()!; onStack[w] = false; group.push(w); } while (w !== v);
            if (group.length > 1) groups.push(group.sort());
        }
    };
    Object.keys(graph).forEach(v => { if (idx[v] === undefined) visit(v); });
    return groups;
}

export function runImportLayerTests(runner: TestRunner, env: TestEnv) {
    // Graph logic on a small fixed example (runs everywhere)
    runner.test('imports: graph resolves ~/, relative, index; skips import type', () => {
        const g = importGraph({
            'a.ts': "import { b } from './b';\nimport type { C } from '~/c';\nimport '~/d';",
            'b.ts': "export const b = 1;", 'c.ts': '', 'd/index.ts': ''
        });
        return expectEqual(g['a.ts'], ['b.ts', 'd/index.ts']);
    });
    runner.test('imports: cycle detection', () => expectEqual(importCycles({ 'a': ['b'], 'b': ['c'], 'c': ['a'], 'd': ['a'] }), [['a', 'b', 'c']]));

    if (!env.readSources) {
        console.log('Import structure tests skipped (no source reader; run ./test.sh)');
        return;
    }
    const graph = importGraph(env.readSources());
    const files = Object.keys(graph);
    const offenders = (from: (f: string) => boolean, bad: (dep: string) => boolean) =>
        files.filter(from).map(f => graph[f].filter(bad).map(d => f + ' → ' + d)).reduce((a, b) => a.concat(b), [] as string[]);

    runner.test('imports: no cycles in src/', () => expectEqual(importCycles(graph), []));
    runner.test('imports: libs/ import only libs/', () => expectEqual(offenders(f => f.indexOf('libs/') === 0, d => d.indexOf('libs/') !== 0), []));
    runner.test('imports: filter registry imports nothing at runtime', () => expectEqual(graph['core/filter-registry.ts'], []));
    const outer = ['ui/menu.ts', 'ui/filter-dialog.ts', 'ui/shell.ts', 'core/input.ts'];
    const plugin = (d: string) => /^(filters|tools|actions|formats|layer-types)\//.test(d) || outer.indexOf(d) >= 0;
    runner.test('imports: app.ts imports no plugins, menu, dialogs, shell or input', () => expectEqual(offenders(f => f === 'app.ts', plugin), []));
}

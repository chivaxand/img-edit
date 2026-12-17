// Run the TypeScript sources without a bundler: Node's built-in stripTypeScriptTypes (mode 'transform' also
// handles the `namespace` blocks in filters/gen/inpaint) plus the project's import rules:
// `~/x` = `src/x`, extensionless imports get `.ts` or `/index.ts`.
// Used two ways: as Node module hooks (tools/ts-register.mjs, unit tests) and by tools/dev-server.mjs (browser).
import { stripTypeScriptTypes } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = join(ROOT, 'src');

const isFile = (p) => existsSync(p) && statSync(p).isFile();

/** Absolute path of the .ts file an import points to, or null if the specifier is not one of ours. */
export function resolveTs(specifier, fromFile) {
    let base;
    if (specifier.startsWith('~/')) base = join(SRC, specifier.slice(2));
    else if (specifier.startsWith('./') || specifier.startsWith('../')) base = resolvePath(dirname(fromFile), specifier);
    else return null;
    for (const p of [base, base + '.ts', join(base, 'index.ts')]) if (isFile(p)) return p;
    return null;
}

/** TypeScript source → JavaScript (same line numbers). */
export function transformTs(source) {
    return stripTypeScriptTypes(source, { mode: 'transform' });
}

// --- Node module hooks (registered by tools/ts-register.mjs) ---

export async function resolve(specifier, context, nextResolve) {
    const parent = context.parentURL && context.parentURL.startsWith('file:') ? fileURLToPath(context.parentURL) : null;
    const file = parent ? resolveTs(specifier, parent) : null;
    if (file) return { url: pathToFileURL(file).href, format: 'module', shortCircuit: true };
    return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
    if (url.startsWith('file:') && url.endsWith('.ts')) {
        const source = transformTs(readFileSync(fileURLToPath(url), 'utf8'));
        return { format: 'module', source, shortCircuit: true };
    }
    return nextLoad(url, context);
}

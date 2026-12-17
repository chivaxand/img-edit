// Node entry for unit tests (./test.sh, run from repo root). Exit code: 0 = all passed, 1 = failures.
declare const process: any;
import { Tests } from '~/tests/index';

// getBuiltinModule works both in an ES module (tools/ts-register.mjs) and in a CommonJS bundle
const fs = process.getBuiltinModule('fs');
const readSources = () => {
    const out: Record<string, string> = {};
    (fs.readdirSync('src', { recursive: true }) as string[]).map(String)
        .filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts'))
        .forEach(f => { out[f.split('\\').join('/')] = fs.readFileSync('src/' + f, 'utf8'); });
    return out;
};
const ok = Tests.run({ readFixture: (p: string) => new Uint8Array(fs.readFileSync('test-data/' + p)), readSources });
process.exit(ok ? 0 : 1);

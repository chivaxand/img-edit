// Zero-dependency dev server: serves the repo and runs src/ as native ES modules, no bundle.
//   node tools/dev-server.mjs [port]   (./run.sh uses 8080; npm run serve and agents 8090; localhost only)
// index.html gets `<script type="module" src="/src/main.ts">` instead of dist/bundle.js; every .ts request is
// type-stripped (tools/ts-hooks.mjs) and its `~/` / extensionless imports are rewritten to served .ts paths.
// Live reload: open pages reload when src/ or index.html changes (Server-Sent Events on /__reload).
// Production still uses the esbuild bundle (core/build.md): module loading order can differ in edge cases.
import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { ROOT, resolveTs, transformTs } from './ts-hooks.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8090);
const TYPES = { '.html': 'text/html', '.ts': 'text/javascript', '.js': 'text/javascript', '.mjs': 'text/javascript',
    '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon', '.gif': 'image/gif', '.woff2': 'font/woff2' };

// Import specifiers in already type-stripped code: `from '...'`, `import '...'`, `import('...')`
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"]+)\2/g;

function servedTs(file) {
    const code = transformTs(readFileSync(file, 'utf8'));
    return code.replace(SPECIFIER, (m, head, q, spec) => {
        const target = resolveTs(spec, file);
        return target ? `${head}${q}/${relative(ROOT, target).split(sep).join('/')}${q}` : m;
    });
}

// Live reload: one Server-Sent Events stream per open page, 'reload' when src/ or index.html changed.
// Polls modification times (about 200 stats every 400 ms): fs.watch needs one descriptor per file where FSEvents is
// unavailable (sandboxes, some mounts) and runs out of file descriptors.
const pages = new Set();
// A stopped server closes the stream for good (no reconnect noise in the console); refresh by hand after a restart.
const RELOAD_SCRIPT = `<script>{ const es = new EventSource('/__reload'); es.onmessage = () => location.reload(); es.onerror = () => es.close(); }</script>`;
function stamp() {
    let sum = statSync(join(ROOT, 'index.html')).mtimeMs, count = 0;
    for (const f of readdirSync(join(ROOT, 'src'), { recursive: true })) {
        try { sum += statSync(join(ROOT, 'src', String(f))).mtimeMs; count++; } catch (e) { /* removed meanwhile */ }
    }
    return sum + ':' + count;
}
let lastStamp = stamp();
setInterval(() => {
    const s = stamp();
    if (s === lastStamp) return;
    lastStamp = s;
    pages.forEach(res => res.write('data: reload\n\n'));
}, 400).unref();

function send(res, status, type, body) {
    res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
}

createServer((req, res) => {
    try {
        const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        if (path === '/__reload') {
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
            res.write(': connected\n\n');
            pages.add(res);
            req.on('close', () => pages.delete(res));
            return;
        }
        const file = join(ROOT, path === '/' ? 'index.html' : path);
        if (relative(ROOT, file).startsWith('..') || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'text/plain', 'Not found');
        const ext = extname(file);
        if (path === '/' || path === '/index.html') {
            const html = readFileSync(file, 'utf8').replace('<script src="dist/bundle.js"></script>', '<script type="module" src="/src/main.ts"></script>' + RELOAD_SCRIPT);
            return send(res, 200, TYPES['.html'], html);
        }
        if (ext === '.ts') return send(res, 200, TYPES['.ts'], servedTs(file));
        res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(readFileSync(file));
    } catch (e) {
        send(res, 500, 'text/plain', String(e && e.stack || e));
    }
}).listen(PORT, '127.0.0.1', () => console.log(`img-edit dev server: http://127.0.0.1:${PORT}/`));

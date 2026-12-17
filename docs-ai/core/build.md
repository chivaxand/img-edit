# Build, dev server, deploy

## Dev (developer machine)
- `./run.sh` (default, no Docker, Node 22.13+): `node gen-code.js --watch`, `tsc --noEmit --watch` if tsc is installed (local version may differ from CI), tools/dev-server.mjs on http://127.0.0.1:8080 with live reload; src/ runs as native modules, no bundle. Ctrl+C stops all three (EXIT trap kills the background jobs).
- Watchers poll (gen-code file lists every 500 ms, dev server mtimes every 400 ms, tsc `dynamicPriorityPolling`): `fs.watch` needs a descriptor per file where FSEvents is unavailable (EMFILE) and misses changes on some Docker bind mounts.
- `./run.sh --docker` → `docker compose down && docker compose up --build` (Dockerfile: node 22-alpine, typescript@6.0.3, esbuild@0.28.0, live-server@1.2.2): the CI toolchain and the real bundle; check here before publishing.
- Container runs in parallel: `node gen-code.js --watch`, `tsc --watch` (type check only, `noEmit`), `esbuild src/main.ts --bundle --outfile=dist/bundle.js --watch=forever`, live-server on http://localhost:8080 serving `index.html`.
- `index.html` loads `dist/bundle.js`; reload is automatic on `dist/` change.

- `package.json` (no dependencies; tools come from the Docker image): `npm run gen|check|build|test`. `./test.sh` → tests in Docker → testing/ARCH.md.

## Agent environment
- Agents may run: `node gen-code.js`, `tsc --noEmit`, `./test.sh --local` (→ testing/ARCH.md), `node tools/dev-server.mjs` (background, port 8090, so it does not clash with the developer's `./run.sh` on 8080) + a browser. Do not run docker or `run.sh`; bundle as "not run" unless esbuild is available.
- Dev server (`npm run serve`, tools/dev-server.mjs): serves the repo on 127.0.0.1:8090, index.html loads `src/main.ts` as native modules; each `.ts` is type-stripped by Node (`stripTypeScriptTypes`, mode transform for the inpaint namespaces) and `~/`/extensionless imports are rewritten (tools/ts-hooks.mjs).
- Dev server live reload: pages reload on src/ or index.html changes (Server-Sent Events `/__reload`). Production stays the esbuild bundle.
- Native type stripping does no import elision: type-only imports must be `import type` / `type X` (`verbatimModuleSyntax` in tsconfig makes tsc enforce it, TS1484).
- `tsc --noEmit` checks every `*.ts` incl. tests and test-ui; it must print nothing.

## Production build (.github/workflows/deploy.yml)
- Trigger: push to `main` of the GitHub repo, or manual dispatch. Node 22, `npm install -g typescript@6.0.3 esbuild@0.28.0`: same versions as Dockerfile; bump both together.
- Steps: `rm -rf src/tests/`, `rm -f src/filters/test-ui.ts`; `sed -i '/import.*tests\/index/d' src/main.ts` and `sed -i '/window.*Tests = Tests/d' src/main.ts`; `node gen-code.js`; `tsc --noEmit`; `esbuild src/main.ts --bundle --outfile=dist/bundle.js --minify`; `python merge.py` → `_index.html` → `public/index.html` (+ `.nojekyll`) → GitHub Pages.
- Consequences: any app import of `tests/*` or `filters/test-ui.ts` breaks prod; keep the two `main.ts` test lines matching those sed patterns; prod type check must pass without tests.
- `merge.py` inlines `<script src>` and `<link rel="stylesheet">` from `index.html`; missing files are left as tags silently.
- The filter worker runs the same script (core/filter-worker.ts, captured from `document.currentScript`): `<script src>` → `new Worker(src)`; inlined script (`_index.html`) → Blob URL of its text; dev server module → module worker from `script[type=module][src]`. A worker that fails to start leaves every filter on the main thread.

## Manual single-file build
- `node gen-code.js && tsc --noEmit && esbuild src/main.ts --bundle --outfile=dist/bundle.js --minify && python merge.py` → `_index.html`.

## Release
- GitHub `main` = what is deployed (deploy.yml on push); no version number or release tag scheme. Agents never push or publish (CLAUDE.md).
- Local only, never published (`.gitignore`): `_*`, `all.js`, `*.map`, `dist`, `dev/`, `.DS_Store`, `.claude/` (local agent settings).
- CI pins `typescript@6.0.3` and `esbuild@0.28.0` (Dockerfile, deploy.yml; keep both in sync); `tsc` of another version can disagree with CI.

# Testing

## Run (from repo root, not `src/`)
- Agent: `./test.sh --local` (gen-code, then `node --import ./tools/ts-register.mjs src/tests/node-runner.ts`: Node 22.13+ strips types itself and resolves `~/`; no packages). Developer: `./test.sh` (Docker, `npm test` in the `compiler` service; reuses the running dev container).
- Entry: `tests/node-runner.ts` → `Tests.run({ readFixture })` → exit code 0 = all passed, 1 = failures.
- Fixtures: `test-data/<fmt>/` at repo root, shared by all suites, each folder has a README (source, license, what each file covers). Only freely licensed or self-generated files (published to GitHub); generator scripts live next to them (`test-data/ico/make-synthetic.py`).
- Prefer one synthetic file per format covering every case (ico: `synthetic-edge-cases.ico`); conventions found in real files are added to the generator, real files are only used for one-off cross-checks (e.g. against Pillow), not stored.
- Read via `env.readFixture('ico/synthetic-edge-cases.ico')` (Node only); browser `Tests.run()` has no reader → fixture suites log "skipped".
- Browser check: `node tools/dev-server.mjs` (no esbuild needed), open http://127.0.0.1:8090, drive `index.html` (`#file-upload`, menu labels, `App.*` in page). Click buttons by `button` selector: popup `<h3>` repeats button texts.
- One suite: scratch runner run with `--import ./tools/ts-register.mjs`, import `Tests` and e.g. `runImageTests` from `$PWD/src/tests/lib-image`, call `runImageTests(Tests)`, print `Tests.passed + '/' + Tests.total`.
- One test: no filter option; use a scratch runner outside the repo that imports `Tests` from `$PWD/src/tests/index` and calls `Tests.test(...)` directly.
- Output: `✔ PASS (ms): <name>` (stdout), `❌ FAIL`/`❌ ERROR (ms): <name>` + `Details:` (stderr; failed array elements listed by index, max 10). Last line `ALL TESTS PASSED: n/n` or `TESTS FAILED: k out of n failed.`; `Tests.config.showPassDetails` prints details for passes too.
- Keep scratch runners outside the repo (e.g. /tmp); never inside `src/`: `tsconfig.json` includes `src/**/*.ts`.
- Browser alternative (dev server): DevTools console `Tests.run()`.
- Type check: `tsc --noEmit` (must print nothing). Bundle check needs esbuild; if absent → say "bundle not run".

## Structure
- `tests/index.ts` — `Tests` runner (`test(name, fn)`, `run(): boolean`, counters, timing); `run()` calls each suite; re-exports test-helpers.
- `tests/test-helpers.ts` — `TestRunner`, `TestResult`; assertions `expectClose`, `expectRange`, `expectEqual`, `expectArrayClose` (scalar or per-index tol, NaN fails, accepts typed arrays and 2D rows via `toFlat`), `assertAll(...)` to combine; `logTest` (ANSI in Node, CSS groups in browser). Use these in new tests instead of local compare helpers.
- Suite = `export function runXxxTests(runner: TestRunner)` in `tests/<name>.ts`; register it in `Tests.run()`.
- Test fn returns `{ pass: boolean, details?: any }`; thrown exceptions count as failures.
- tests/import-layers.ts: runtime import graph of src/ (Node only, `env.readSources`): no cycles, `libs/` import only `libs/`, filter registry imports nothing, app.ts imports no plugins, menu, dialogs, shell or input.
- Reference suites: tests/ico-codec-tests.ts (fixture round trip + pure codec), tests/lib-image.ts (`padTo2D`, `convolve1d`, `boxFilter` against a brute-force reference, via `expectArrayClose`), tests/text-layout-tests.ts (pure layout with a fake 1-unit-per-char measure, `expectEqual`).
- tests/linalg-tests.ts (matrix ops, solvers) has its own local helpers `isClose`, `vectorsMatch` (sign-invariant eigenvectors).

## Rules
- Node has no DOM: test only pure code from `libs/` (and pure functions you extract). `document`, canvas, `App`, UI, tools and filters' dialog UI are not testable here → describe manual browser steps and say "UI not run".
- Pixel logic worth testing → move it into a pure function taking `Uint8ClampedArray`/`Float32Array` + w/h and test that.
- No mocks, fixtures or DI exist; tests call library functions directly with literal arrays.
- `tests/` is deleted in the production build: never import it from app code.

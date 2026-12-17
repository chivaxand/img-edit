# img-edit
Zero-dependency browser image editor: vanilla TypeScript + Canvas 2D, bundled by esbuild into one HTML file (GitHub Pages).
Open every doc the task touches (routing below); skip only unrelated areas.

## Hard rules
- Code paths in docs-ai are relative to `src/` and equal the `~/` import alias (`filters/blur/blur.ts` = `src/filters/blur/blur.ts` = `~/filters/blur/blur`).
- Root holds `src/`, build files, `index.html`, `test.sh`, `package.json`, `test-data/`, `dist/` (generated), `dev/` (local, never published), `tools/` (dev server, Node TS hooks), `docs-ai/`, README.md, LICENSE, CLAUDE.md. Run commands from repo root.
- Every request: re-read Docs routing, open matching docs, start reply with `Docs: <files>`. Area docs are ≤60 lines: one read is cheaper than 3+ greps.
- No git writes, never publish (CLAUDE.md). Read-only git, if a repo exists: `git --no-optional-locks ...`.
- Search before writing: canvas/pixel/math helpers already exist → core/helpers.md, UI builders → ui/ARCH.md. Canvas create/clone helpers exist: `Lib.canvas.create(w,h)` → `{canvas, ctx}`, `Lib.canvas.clone(c)`.
- Never edit `filters/index.ts` / `tools/index.ts` / `layer-types/index.ts`; after adding/removing/renaming a file in `filters/`, `tools/` or `layer-types/` run `node gen-code.js`. Never put an `index.ts` inside a subfolder of these folders (gen-code skips it with a warning; its exports never reach the barrel).
- Plugins self-register at import time (`Filters.register`, `App.registerTool`, `Layers.register` in `layer-types/`); top-level code may only register, everything else runs inside callbacks → core/startup.md.
- Before any pixel/layer/selection mutation call `App.actions.saveState('Label')`, after it emit the right event (`layer:content`, `layer:props`, `layers:structure`, `canvas:resize`) → core/state.md.
- Layer has two sizes: `l.width/height` (display, canvas space) vs `l.canvas.width/height` (pixels). Selection mask is in layer pixels and valid only if `selection.layerId === layer.id` → layers/ARCH.md.
- New filter: `mode: 'pixel'` + `process` (+ `defaults` and `params`, or `ui(root, dlg)` → filters/dialog.md). `mode: 'unified'` + `apply(ctx)` only for size/position/multi-layer/fullscreen filters. `apply(layer, values)` is not a valid signature → filters/ARCH.md.
- TS is strict with lib es2016: no `Object.entries/values`, `padStart` (TS2550); DOM style numbers as strings (`'0'`) → core/conventions.md.
- Menu items, keys, buttons and macro methods come from one command table (`Commands.register`, core/commands.ts); steps record macros with typed `App.record('method', ...args)` (`ScriptApi`), actions never record → actions/ARCH.md.
- Errors: no logger. User-facing: `alert('Layer is not editable.')` and return. Dev: `console.log/warn/error`.
- Never import `tests/` or `filters/test-ui.ts` from app code: prod CI deletes them → build fails → core/build.md.
- Checks you can run: `tsc --noEmit` (whole repo, ~1 s), `./test.sh --local` → testing/ARCH.md, and the app itself: `node tools/dev-server.mjs` (http://127.0.0.1:8090, no bundle) in a browser → core/build.md. Say what was not checked in the browser.
- Do not touch: `dist/` (build output), `_*` root files (local, never published).
- After a task with wasted calls/retries, offer a self-review in 1-2 lines → core/self-review.md.

## Generated code
- `filters/`, `tools/`, `layer-types/` `.ts` files (all recursive) → `node gen-code.js` → `filters/index.ts`, `tools/index.ts`, `layer-types/index.ts` (barrel `export *`). Never edit output. Docker dev runs it with `--watch`. Barrels `export *` every file there (helpers too): exported names must be unique within each barrel, else TS2308.
- `tsc` is type check only (`noEmit`); `main.ts` → esbuild → `dist/bundle.js`; `index.html` + bundle → `python merge.py` → `_index.html`. Never edit outputs.

## Startup
`index.html` loads `dist/bundle.js` (from `main.ts`): imports libs → app → layer-types/actions/filters/tools (self-register) → `App.init()` on DOMContentLoaded → core/startup.md.

## Core
- `App` (app.ts) — global singleton: state, els, tools, history, event bus `on/emit`, keybinds, utils, actions, render; `App.ui` panels injected from ui/shell.ts, input in core/input.ts.
- `AppState` (app.ts) — `App.state`: canvas size, `layers` (index 0 = top), `activeLayerId`, `tool`, `fg/bg`, `zoom`, `selection`, recording.
- `AppActions` (app.ts) — typed `App.actions`; implemented in `actions/*.ts`, merged in `actions/index.ts`.
- `Layer`, `LayerDef`, `Layers` (core/layers.ts) — layer instance, type registry, `raster` type, render. Other types: `layer-types/<type>.ts` (`text`).
- `Filters`, `FilterDef`, `FilterContext` (core/filter-registry.ts) — filter registry; `FilterEngine` (core/filter-engine.ts) applies; `runFilter` / dialog with draft previews (ui/filter-dialog.ts).
- `ToolDef`, `ToolRegistry`, `ToolId` (app.ts) — tool contract; `BaseBrushTool` (tools/tools.ts) for brushes.
- `Commands` (core/commands.ts) — command table: menu, keys, buttons, palette, macro methods; app commands in actions/commands.ts. `Menu` (ui/menu.ts) — top menu built from commands; filters add items via `menu.path`. Command palette: ui/command-palette.ts.
- `UI` (ui/ui.ts), `Popup` (ui/popup.ts), `FullScreenWorkspace`, `InteractiveViewport` (ui/fullscreen.ts).
- `Lib` (libs/index.ts) — math/image libraries; `ScriptApi` (core/script-api.ts) — macro contract, `ScriptAPI` (actions/macro-runner.ts) — macro `api`. Key parsing / matching / display: core/keys.ts.

## Docs routing (tags → doc)
- start, bootstrap, init, main.ts, App.init, import order, register, plugin, circular import → core/startup.md
- AppState, App.state, emit, event, render, App.batch, undo, redo, history, saveState, scope, HistoryScope, keybind, shortcut, keys, keyboard layout, zoom → core/state.md
- TypeScript, strict, tsconfig, TS2550, naming, new file, folder, alias, ~/, alert, error → core/conventions.md
- helper, Lib, App.utils, getPos, toLocal, hexToRgb, Lib.canvas, Lib.image, fft, linalg, kernel, plot, mesh, libs/, INPAINT_ALGORITHMS, inpaint → core/helpers.md
- build, docker, run.sh, esbuild, dev server, serve, tools/, strip types, ts-hooks, merge.py, gen-code.js, codegen, barrel, deploy, GitHub Pages, deploy.yml, release, package.json, npm run, production → core/build.md
- filter, Filters.register, FilterDef, FilterContext, process, preview, Apply, mode unified, css filter, Tone, Color, Transform, filters/, worker, Web Worker, filter-worker, mainThreadOnly, Computing, seed, random, Math.random, replay differs → filters/ARCH.md
- add filter, new filter, new effect, adjustment, generator, analyzer, Analyze, Generate → filters/add-filter.md
- fullscreen, FullScreenWorkspace, InteractiveViewport, grabcut, watershed, puppet warp, cage, periodic noise, gradient map → filters/fullscreen-filter.md
- filter dialog, defaults, params, ParamSpec, ui(root, dlg), FilterDialog, dlg.set, visibleIf, heavy, pickPoint, canvasPointer, eyedropper, seed row, Rand → filters/dialog.md
- tool, toolbar, ToolDef, registerTool, ToolRegistry, BaseBrushTool, brush, mouse, touch, pointer, PointerEvent, gesture, App.pointer, coalesced, strokeEvents, drawUI, overlay, ScreenView, handles, renderOverlay, crop, bucket, flood fill, clone, healing, smudge, liquify, shapes, free transform, history brush, tools/ → tools/ARCH.md
- add tool, new tool, new brush, paintDab, onStrokeStart, sortOrder, icon → tools/add-tool.md
- layer, Layers.register, raster, text layer, rasterize, merge, duplicate, selection, mask, marching ants, lasso, wand, coordinates → layers/ARCH.md
- action, App.actions, AppActions, command, Commands, command palette, Ctrl+K, menu item, Menu, macro, script, ScriptAPI, ScriptApi, App.record, recordNote, recording, Macro Runner, clipboard, copy, paste, Keyboard Shortcuts, user shortcuts, rebind, reset shortcuts, localStorage → actions/ARCH.md
- add action, new command, new menu item, new shortcut, new dialog, new api command, registerMacroCommand → actions/add-action.md
- UI, UI.createSliderRow, createSelectRow, createMultiSlider, Popup, App.popup, dialog, sidebar, panel, test-ui, CSS → ui/ARCH.md
- export, import, open file, drop, handleFiles, Formats.register, codec, round trip, save, PNG, JPEG, GIF, SVG, ICO, Base64, IcoFormat, quantize, palette, formats/ → formats/ARCH.md
- test, test.sh, node-runner, fixture, test-data, playwright, Tests.run, tsx, unit test, tests/, linalg-tests, lib-image, verify → testing/ARCH.md
- migration, codemod, bulk edit, mass rename, move module, rename file, move-ts.js, backup, restructure → core/migrations.md
- bug, fix, QA report, actual, expected, steps to reproduce, regression → core/bugfix.md
- self-review, wasted calls, retro, docs update, lesson → core/self-review.md

## Repo map (src/)
- `main.ts` (bootstrap), `app.ts` (App core), `core/layers.ts`, `core/filter-registry.ts`, `core/filter-engine.ts`, `core/filter-worker.ts`, `core/filter-pixels.ts`, `core/overlay.ts`, `core/selection-move.ts`, `core/input.ts`, `core/history.ts` — core modules.
- `core/commands.ts`, `core/keys.ts`, `core/script-api.ts` (command table, keys, macro contract); `ui/` — `shell.ts`, `menu.ts`, `command-palette.ts`, `command-search.ts`, `filter-dialog.ts`, `icons.ts`, `ui.ts`, `popup.ts`, `fullscreen.ts`.
- `actions/` — `App.actions` implementations, app commands (`commands.ts`), macro runner, clipboard.
- `filters/` — 75 filters by menu category (analyze, blur, color, denoise, distort, edges, enhance, gen, photo, segmentation, stylize, tone, transform); `test-ui.ts` = UI demo, dev only.
- `tools/` — interactive canvas tools, `tools.ts` = shared brush base/helpers.
- `layer-types/` — layer types besides `raster` (`text.ts`), one file per type, generated barrel.
- `libs/` — `Lib` math/image libraries (no App dependency except `canvas.ts` → layers).
- `formats/` — format registry, import/export (PNG, JPEG, GIF, SVG, ICO), pure codecs (`*-codec.ts`).
- `tests/` — unit tests (dev only, removed in prod build).
- Root: `index.html` — page shell, CSS, DOM ids used by App.
- Root: `test-data/` — test fixtures by format (published).
- Root: `test.sh`, `package.json` (scripts only) → testing/ARCH.md, core/build.md.
- Root: `dev/` (local tools, never published) — `move-ts.js` (module move + import rewrite → core/migrations.md); its other files are not for agents.
- Root: `gen-code.js`, `merge.py`, `run.sh`, `Dockerfile`, `docker-compose.yml`, `.github/workflows/deploy.yml` — build → core/build.md.
- Do not touch: `dist/` (generated: `bundle.js` by esbuild), `_*` root files/folders (local, never published), `dev/` files other than `move-ts.js`.

## Docs format
- Audience: AI agents. Every line must save a code search or prevent a mistake; otherwise cut it.
- Style: terse fragments, no intro, no filler. Default line: `Name` (path) — what it does, 1-2 sentences max.
- Allowed: `#`/`##` headings, `-` lists, inline code, short code blocks only when no reference file exists. No tables, no bold, no emoji, no diagrams, nesting ≤1 level.
- Do not copy code or list every method; name the file, key entry points, and a reference implementation.
- One topic in one place; elsewhere link with an arrow + doc path. MAIN.md is an index.
- Size: MAIN.md ≤ 100 lines, other files ≤ 60 lines; over → split or trim.
- Line length ≤ 400 characters; longer → split into several bullets or one level of nested bullets (one fact group per line).
- Only verified facts (code, tool output, developer answer). Unknown → ask the developer.
- No personal data in published files (docs, code, test-data): no remote URLs, accounts, emails, local paths; they stay in `dev/` (never published).
- A "never X" rule states its consequence. Odd behavior agreed with the developer → record it so agents do not "fix" it.
- Code change (rename, move, new pattern) → update affected docs in the same task without asking. New area → new file + one Docs routing line (5-10 specific tags, no generic words).
- Self-review lessons not caused by a code change → only after developer approval → core/self-review.md.

# Startup

## Load order (main.ts)
1. `import { Lib } from '~/libs/index'` — pure libraries.
2. `import { App } from '~/app'` — pulls `ui/ui`, `ui/popup`, `ui/fullscreen`, `ui/icons`, `core/layers` (registers `raster`); app.ts imports no plugins, menu or filter dialog (test: tests/import-layers.ts).
3. `import '~/layer-types/index'` — generated barrel; each file calls `Layers.register` (`text`).
4. `import '~/actions/index'` — merges `coreActions`, `layersActions`, `selectionActions`, `clipboardActions`, `scriptActions` and transform-filter actions into `App.actions` (`Object.assign`); also imports `formats/index` (formats self-register).
5. `import '~/filters/index'`, `import '~/tools/index'` — generated barrels; each file calls `Filters.register` / `App.registerTool` at top level.
6. `import { Tests } from '~/tests/index'` — dev only; CI strips this line and `(window as any).Tests = Tests` with sed → core/build.md.
7. Worker scope (no `window`, `WorkerGlobalScope` exists): the imports above register plugins as usual, then only `startFilterWorker()` (core/filter-worker.ts) runs, no `App.init`. On the page `FilterWorker.setSource(document.currentScript)` runs at import time.
8. `DOMContentLoaded` → `App.init()`, `Commands.loadUserKeys()` (saved user shortcuts → bindings), then `Menu.init(runFilter)` (menu bar from `Menu.structure` + filter items from their defs), `FilterWorker.warmUp()` after 1 s; `window.App`, `window.Lib`, `window.Tests`, `window.Menu` exposed for console debugging.

## App.init(shell) (app.ts; main.ts passes `Shell` from ui/shell.ts)
- Grabs DOM: `#main-canvas` → `App.els.canvas/ctx`, `#workspace`, `#ui-overlay` → `App.els.overlay` (`Overlay.init`, core/overlay.ts); `App.popup = new Popup()` (single shared popup).
- `App.ui = shell.ui` (panels: `refreshLayers`, `updateProps`, `updateToolSettings`; no-ops before init).
- `shell.build()` (ui/shell.ts) — toolbar from `App.tools` sorted by `sortOrder` with icons, fg/bg pickers, canvas size inputs, layer buttons (`#btn-*` ids in index.html), App event → panel refresh wiring (→ core/state.md), workspace overscroll.
- `resizeCanvas(800, 600)`, `addEmptyLayer()`, `centerView()`.
- `shell.bindInput()` (core/input.ts) — wheel zoom, Space/middle pan, tool keys + global keybinds (keys from the command table), pointer routing, drag & drop, clipboard; `App.input = shell.input` (`endGesture`, called by `setTool`); then `setTool('pointer')`.

## Rules
- Top-level code of every module must run without a DOM: the filter worker imports the whole bundle.
- Registration must happen at import time, before `App.init`: `Menu.init` renders the menu once (items added later never show) and the toolbar is built once from `App.tools`.
- No import cycles in src/ (tests/import-layers.ts): plugins, menu and dialogs import `App`, never the reverse; `libs/` import only `libs/`.
- New plugin file in `filters/`, `tools/` or `layer-types/` is loaded only via the generated barrel → run `node gen-code.js`.
- New DOM element the core expects → add it to `index.html` (App uses `document.getElementById(...)!`, missing id = runtime crash).
- Layer types: one file per type in `layer-types/` (`layer-types/text.ts`), self-registering via `Layers.register`; `raster` stays in `core/layers.ts` → layers/ARCH.md.

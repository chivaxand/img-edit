# Filters

## Files
- `core/filter-registry.ts` — `Filters.register` / `registry`, `FilterDef`, `FilterContext`, `FilterEffects`; no runtime imports (filter files load without the app; a test enforces it).
- `core/filter-engine.ts` — `FilterEngine`: `applyEffect`, `applyFinal`, `resolveSelection`, `processPixels`, `createDraft`. `ui/filter-dialog.ts` — `runFilter(id)` (menu entry), `showFilterDialog`.
- `core/filter-worker.ts` — `FilterWorker` (page side: one session per dialog) and `startFilterWorker` (worker side). `core/filter-pixels.ts` — pure code both sides share: `processMasked` (mask blend), `workerValues`, `valuesKey`.
- `filters/<category>/*.ts` — one or more `Filters.register(id, def)` per file; category folder ≈ menu path (Analyze, Filter/Blur, Filter/Denoise, Filter/Distort, Filter/Edge Detection, Filter/Enhance, Filter/Photo, Filter/Segmentation, Filter/Stylize, Generate, Tone, Color, Transform, Layer).
- `filters/index.ts` — generated barrel (`node gen-code.js`); `filters/test-ui.ts` — demo of every UI control + caching, dev only.

## FilterDef modes
- `FilterDef<V>` = `PixelFilterDef | CssFilterDef | UnifiedFilterDef` by `mode` (core/filter-registry.ts); dialog: `defaults` + `params` or `ui(root, dlg)` → filters/dialog.md. Unified defs must declare `effects` (`writes` + selection behavior); pixel/css default to `writes: 'pixels'`, `selection: 'mask'`.
- `pixel` (56 filters, default for new code) — `process(data, w, h, values)` mutates RGBA `Uint8ClampedArray` of `layer.canvas` in place. Engine handles selection mask, preview, new layer, recording. `process` runs in the filter worker by default: no DOM, `document`, canvas, `App` or page state; values that need the page → `mainThreadOnly` (Filter worker below).
- `css` (5) — `filter: values => 'brightness(120%)'` canvas CSS filter; reference filters/tone/basic.ts.
- `unified` (14) — `apply(ctx: FilterContext)`; filter owns everything. Use for size/position/multi-layer changes (filters/transform/*), fullscreen workspaces (→ filters/fullscreen-filter.md), filters that read `ctx.selection.mask` themselves (filters/gen/distance-fill.ts).
- `apply` runs only with `mode: 'unified'` (`apply(ctx)`); `apply(layer, values)` is not a valid signature.
- `effects.writes`: `'none'` (analysis, rgb-cube) / `'pixels'` / `'layer'` (canvas size, position: transform filters) / `'document'` (other layers, doc size: resize). Every unified filter declares it. `effects.replay: 'none'` marks fullscreen workspaces (no macro line).
- `effects` (`FilterEffects`) selection behavior. `selection`: `'mask'` (default: engine blends pixel/css results) / `'own'` (reads `ctx.selection`) / `'required'` (`own` + `runFilter` alerts and replay throws without a selection on the layer: distance-fill, inpaint) / `'ignore'` (plots: spectral, dct; transform filters).
- `effects.selectionAfter: 'drop'` clears the selection on Apply when its layer's pixel geometry changed (all transform filters).

## Flow
1. Menu click → `runFilter(id)` (items built by `Menu.init` from `def.menu`): active layer must have trait `filterable` (else alert "Rasterize it first"); `effects.selection: 'required'` needs a selection on it.
2. `fullscreen: true` → `applyEffect(record=false)` only (workspace owns history). No `params` and no `ui` → `saveState(def.name)` + `applyFinal` immediately (no dialog).
3. Otherwise `showFilterDialog`: values = deep copy of `defaults`; rows from `params`, or `ui(root, dlg)` (async, setTimeout 1); then the first preview (→ filters/dialog.md).
4. `dlg.preview()` (rows call it on change) → fresh draft (`createDraft`: a copy of the target layer, or of every layer when `writes: 'document'`, plus the document size) → `applyEffect(copy, def, values, false, draft)`; `App.state.filterDraft` makes `App.render` show the draft (canvas element takes the draft's document size). The real document is untouched.
   - Worker previews (pixel filters, `writes: 'pixels'`, selection `mask`/`ignore`): the job goes to the worker, the result lands in the draft; latest values win; the old preview stays until the new one is ready; "Computing..." shows in the dialog title bar (`popup.setStatus`) after 150 ms.
   - Slow-preview guard (main-thread previews only): while a mouse button is held in the dialog and the last preview (measured) took > `SLOW_PREVIEW_MS` (100), only the latest values are kept and run once on release; keyboard steps stay live.
5. Apply → drop the draft → `saveState(name, FilterEngine.historyScope(...))` (pixels/layer: the target layer, document: everything, none: no step and no macro line) 
   - Worker filters: Apply waits for the worker result for these exact values (the last preview when its `valuesKey` matches); Apply is disabled meanwhile, Cancel still closes without a step.
   - Then `applyFinal(values (+ `_newLayer` if "New layer" checked), record=true, result)` → close; `result` = worker pixels (already masked) or null (computed here). Cancel = close (drops the draft). `applyFinal` = `applyEffect` + `selectionAfter` (previews never drop the selection); also used by macro replay.
6. `applyEffect`: `_newLayer` clones layer above original (selection follows, `setActiveLayer(id, false)` records nothing); dispatch by mode; records `api.applyFilter('<id>', values[, { newLayer: true }])`; `App.render()` + `refreshLayers()`; returns the target layer.

## Filter worker
- The worker runs the same script as the page (main.ts sees a worker scope and only calls `startFilterWorker`); script source → core/build.md. Started 1 s after startup, plus a warm spare after a dialog opens.
- Session per dialog: the real layer's pixels and the selection mask go once; each job posts values only (`workerValues` drops `_cache`, functions, DOM nodes; posting other non-cloneable values fails the session). The worker keeps one values object per session, so `values._cache` survives between previews.
- One job runs, the newest values wait in one slot. Hard cancel: when newer values stayed the same for 200 ms, the stale job ran > 300 ms and should still run > 300 ms (estimated from the previous job), the worker is terminated and the spare takes over.
- `mainThreadOnly: true` or `(values) => boolean` keeps a filter (or some of its modes) on the main thread: pixelate shapes, unsharp-mask Gaussian (canvas filters), document-scan, forensic ELA (JPEG encode). Unified/css filters, no-dialog filters and macro replay always run on the main thread.
- Any worker error falls back to the main thread; the filter id is remembered until reload. `FilterWorker.enabled = false` turns the worker off (checks, debugging).
- Check after changing a pixel filter: the draft with the worker must equal the draft with `FilterWorker.enabled = false` (also with a selection). Filters with a `seed` row draw a new seed per dialog: pin it for such a compare (both dialogs must start with the same seed).

## Rules
- In `apply`/`process` work only on what the context gives: `ctx.layer`, `ctx.layers`, `ctx.width/height`, `ctx.setDocSize(w, h)` (never `App.state.layers`, `App.actions.resizeCanvas`): in a preview these are draft copies. `dlg.layer` in `ui()` is the real, untouched layer (read it for UI only).
- Writing other layers or the document size needs `effects.writes: 'document'` (only those get draft copies); `writes: 'layer'` may change the target's canvas size and position.
- `FilterEngine.resolveSelection(layer)`: the selection only if owned by that layer and of its pixel size, else null; `ctx.selection` and masking use it, so a foreign or stale mask is never used.
- Masking (`processPixels`) applies to `pixel`/`css` unless `selection: 'ignore'`; blends by mask alpha. Unified filters ignore the selection unless they declare `own`/`required` (by design); `ctx.processPixels(fn)` masks.
- Recorded values skip keys starting with `_` or `orig`, canvases and DOM nodes; big derived data must use `_` and be rebuilt in `process` when absent (saturation-eq LUTs); forensic ELA cannot (needs a browser JPEG), so its replay leaves pixels unchanged. Store UI-only/cache data as `_xxx`, original geometry as `origXxx` (filters/transform/layer-resize.ts).
- Heavy precomputation: cache on `values._cache = { key, ... }`, recompute when key changes (filters/test-ui.ts).
- Random numbers only from `Lib.random.seeded(seed)` (libs/random.ts), never `Math.random()` in `process`/`apply`: it breaks worker = main thread, stable previews and macro replay.
  - Visible seed (`seed` row, filters/dialog.md): noise, perlin-noise, pixelate (Voronoi); fixed internal seed: blue-noise, despeckle, palette (k-means). A macro line without a seed uses the default (1; perlin-noise 0).
- Dialog: `dialogOptions: { width, maxWidth }` widens the filter dialog (filters/analyze/rgb-cube.ts); `dlg.commit()` applies and closes it from code. Filters with `writes: 'none'` get no preview.
- `menu: { path, label, order }` → `Menu.init` registers the command `filter.<id>` (menu item, palette; enabled when a layer is active); items sorted by `order`, then label. Labels for dialogs end with `...`.
- Filter id is the macro/API id: renaming breaks recorded scripts.
- Fullscreen filters set `fullscreen: true`: `runFilter` calls `apply` with no `saveState` and no recording; the workspace saves history in `onApply` → filters/fullscreen-filter.md.

## Reference implementations
- Rows only: filters/distort/twirl.ts, filters/color/saturation.ts (`defaults` + `params`). Own UI: filters/analyze/spot-detector.ts, filters/color/whitebalance.ts (pick on the image), filters/tone/curves.ts (editor).
- Layer geometry (unified + `ui`): filters/transform/layer-resize.ts; its `layerResizeActions` shows exposing a filter as an `App.actions` dialog.
- Recipes → filters/add-filter.md, filters/fullscreen-filter.md. UI controls → ui/ARCH.md.

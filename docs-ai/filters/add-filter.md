# Recipe: add a filter / generator / analyzer

## Reference files
- Rows only: filters/distort/twirl.ts. Own UI + `process`: filters/analyze/spot-detector.ts, filters/tone/curves.ts, filters/color/whitebalance.ts.
- CSS filter: filters/tone/basic.ts. Geometry change: filters/transform/layer-resize.ts (unified). All UI controls + `_cache`: filters/test-ui.ts.

## Ask first (if not given)
- Menu path + label + order; default parameter values and ranges; preview speed expectations for large images (cache?); should it respect the selection (pixel mode does automatically).

## Steps
1. Create `filters/<category>/<name>.ts` (category = existing folder; no `index.ts` in subfolders).
2. `import { Filters, type FilterDialog } from '~/core/filter-registry'`; `UI` from `~/ui/ui` only for own UI; `Lib` from `~/libs/index` as needed.
3. `Filters.register('<kebab-id>', { name, mode: 'pixel', menu: { path, label: 'Name...', order }, defaults, params | ui, process })`.
4. Dialog → filters/dialog.md: standard rows only → `params` (no UI code); anything custom → `ui(root, dlg)` with `dlg.params` for the standard rows. Values live in `dlg.values`; do not call `dlg.preview()` at the end of `ui`.
5. `process(data, w, h, values)`: read only `values`; clamp to 0..255; `data` is RGBA, index `(y*w + x)*4`. Reuse `Lib.image`/`Lib.kernel`/`Lib.fft` (→ core/helpers.md).
6. Generators that only write new pixels still use `pixel` mode (selection + "New layer" work for free); blend with existing pixels via an opacity/blend option if needed (filters/gen/noise.ts, filters/gen/perlin.ts).
7. Not the default selection behavior (engine-masked pixels on the active layer)? Declare `effects` (filters/ARCH.md): `selection: 'own' | 'required' | 'ignore'`, `selectionAfter: 'drop'` when the layer's pixel geometry changes.
8. Large/slow work: cache derived data on `values._cache` keyed by the inputs that affect it. Controls that change the cost (radius, window, iterations, count) get `heavy: true` (on release); cheap visual ones stay live (filters/analyze/spot-detector.ts). The dialog also defers slow previews on its own (filters/ARCH.md, Flow 4).
   - Async derived data in `ui()` (a browser JPEG re-encode for forensic ELA): one job at a time, values arriving meanwhile collapse into one rerun with the latest, nothing lands after `dlg.onDispose`; then the slider can stay live (filters/analyze/forensic.ts).
9. Run `node gen-code.js` (adds the export to `filters/index.ts`), then `tsc --noEmit`.

## Checklist
- No DOM/App access inside `process`; no stored refs to `layer.canvas` across previews.
- Keys not meant for macro replay start with `_`; values must be JSON-serializable otherwise.
- Randomness: `Lib.random.seeded(seed)`, never `Math.random()`; a user-visible variation gets a `seed` value + `seed` row (filters/gen/noise.ts), an internal detail a fixed seed (filters/denoise/despeckle.ts).
- Filter-specific math stays in the filter file; `libs/` only for code other filters already use or need (grep libs/ and filters/ first). A filter file imports the registry (App), so Node tests cannot load it: verify its math with a scratch copy outside the repo.
- Pure math moved to `libs/` gets a unit test (→ testing/ARCH.md); filter UI itself is "not run" here.
- New id is unique: `grep -rn "Filters.register('<id>'" src/filters`.
- Add the filter's tags to a docs-ai routing line only if it introduces a new pattern.

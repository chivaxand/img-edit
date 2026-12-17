# Filter dialogs (defaults, params, ui)

## Three ways (pick the simplest that fits)
- No `params` and no `ui`: no dialog, `runFilter` applies at once.
- `defaults` + `params: ParamSpec[]`: rows built from the list (ui/filter-params.ts), no UI code. Example: filters/distort/twirl.ts (shared rows: filters/distort/common.ts).
- `defaults` + `ui(root, dlg)`: anything in `root` (canvases, editors, buttons); standard rows via `dlg.params(root, specs)` in between. `this` = the def. Examples: filters/analyze/spot-detector.ts, filters/color/whitebalance.ts, filters/tone/curves.ts.

## ParamSpec (core/filter-registry.ts)
- Value rows (`key`, `label`): `range` (min, max, step, `format`, `heavy`), `angle` (`mode`, `heavy`), `number`, `select` / `radio` (`options`), `checkbox`, `color`, `palette`, `seed`.
- `seed`: number field + Rand button; building the row puts a new random seed into the values (each dialog opening starts with another one), Apply records it, so replay gives the same pixels; the stored value is a whole number (`Lib.random.toSeed`). Place it last in the generator block, before blending (filters/gen/noise.ts).
- On every value row: `visibleIf(values)`, `onChange(value, dlg)` (runs before the preview: redraw a graph, update another value), `preview: false`, `parse(raw)`, `textColor`.
- Layout items: `group` (expandable, `collapsed`), `section` (framed), `heading`, `hint`, `custom` (`render(dlg)` → element, keeps its place in the order).
- Rows use the same UI builders as hand-made ones, so a dialog converted to specs looks the same.
- Range values are numbers; `heavy: true` takes the value on release (slider `change`), default is live (`input`) under the slow-preview guard (filters/ARCH.md, Flow 4).

## FilterDialog (`dlg`)
- `values` (live: a direct write does not preview), `set(patch, { preview? })`, `preview()`, `refresh()` (re-read rows after direct writes).
- `layer`: the real layer, untouched during previews (read its pixels for the UI).
- `status(text)`, `onDispose(fn)` (remove window listeners, stop timers), `overlay(draw)` (`(ctx, view)` on the screen overlay over the main image, screen px; cleared on close), `commit()`, `cancel()`, `popup` (escape hatch: the dialog window).
- Main image while the dialog is open: `canvasPointer({ move, down, up }, cursor)` gets hover and clicks separately; `pickPoint()` → `Promise<CanvasPoint | null>` (crosshair; Esc ends picking only, the dialog stays). `CanvasPoint`: document `x/y`, layer pixel `lx/ly`, `inside`, `color` of the real layer.
- These events come from the dialog's full-screen overlay (`Popup.setOverlayEvents`): tools never see them.

## Values
- Owned by the dialog: deep copy of `defaults` (never shared between dialogs); Apply commits `dlg.values`.
- Macro replay fills missing keys from `defaults` (`fillDefaults`, core/filter-params.ts; tests: tests/filter-params-tests.ts).
- Keys starting with `_` or `orig` are not recorded: caches (`_cache`), derived data (`_luts`), layer snapshots.
- Worker filters: `onChange`, `ui()` and `visibleIf` run on the page, `process` in the worker; the worker gets a copy of the values without `_cache`, functions and DOM nodes (filters/ARCH.md, Filter worker).
- Values that depend on the layer (original size, canvas copies) are set in `ui()` before the first preview; the dialog previews right after `ui()` returns.

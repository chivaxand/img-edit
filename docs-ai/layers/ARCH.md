# Layers, selection, coordinates

## Layers (core/layers.ts, layer-types/, actions/layer-actions.ts)
- `Layer` — `id` (float `Date.now() + Math.random()`; compare by id, never by index), `type`, `name`, `visible`, `opacity` 0..1, `blend` (canvas composite op), `x/y/width/height` (display rect in document coords), `canvas/ctx` (pixel buffer), extra fields per type.
- `width/height` may differ from `canvas.width/height` (scaled layer). Pixel loops use `canvas.*`; placement uses `x/y/width/height`. Convert with `App.utils.toLocal`.
- A new pixel buffer: `Layers.newCanvas(w, h)` → `{canvas, ctx}`, then `Layers.setCanvas(l, canvas)` (crop, resize, canvas size, transforms, text render, history restore).
- Never `document.createElement('canvas')` + plain `getContext('2d')` for a layer: layer contexts have `willReadFrequently` (CPU raster); a plain one is GPU raster until its first readback, so pixels would depend on earlier reads (its first `getImageData` even differs ±1 from the next). `setCanvas` copies a canvas that already has a plain context.
- `Layers.register(type, LayerDef)`: `traits` (`editable`, `filterable`, `transformable`), `init`, `update`, `draw` (custom render), `buildUI`, `renderSettings` (sidebar). Types: `raster` (all traits) and `text` (transformable only; re-renders its canvas in `update`).
- `Layers.create(type, params)` / `App.actions.createLayer(name, img?, type='raster')` (sized to document if no img) → `App.actions.addLayer(l)` (saveState + unshift on top + activate).
- Text layer: `addTextLayer(x, y, options)` (any `TEXT_DEFAULTS` key, color = fg, (x,y) = text box top-left, active tool unchanged), `rasterizeLayer(id)` (keeps id/position). Filters and brushes refuse non-editable/filterable layers.
- `updateLayer(l, props)` re-renders, no saveState; the text settings panel saves one 'Edit Text' step per control edit session: focus or `change` (capture) starts a new one, so a typed text = 1 undo step.
- Text props (`TEXT_DEFAULTS`, layer-types/text.ts): `text` (`\n` = new line, edited in a sidebar textarea), `font`, `fontSize`, `color`, `align` left/center/right, `lineHeight` (x fontSize), `strokeWidth` (default 3, 0 = off), `strokeColor` (default white), `strokePos` outside/center/inside.
- `boxMode`: auto (grows with text) / wrap (fixed `boxW`, height grows) / fixed (`boxW` x `boxH`, lines not fully inside hidden, `l.overflow`). Switching to wrap/fixed with no box size starts from the current auto size.
- Text geometry: canvas = text box + `l.pad` on every side (stroke + glyph overhang); box origin = `l.x + l.pad`. `update` shifts `l.x/y` when pad changes so the box stays put. Layer Resize scales fontSize/box/stroke and re-renders; box resize = Text tool handles (tools/ARCH.md); the Transform tool still scales pixels (reset on next update).
- Order: `layers[0]` is top. `moveLayer(-1)` = up. `duplicateLayer` inserts above.
- `mergeLayerDown` → new raster layer over the union of both rects (keeps bottom id/name/opacity/blend, top composited with its opacity/blend, text rasterized, selection on either layer cleared); merges hidden layers too (explicit action), result visible if either was. `mergeAll` = `Layers.renderMerged` → one layer, hidden layers skipped (dropped). Both intended.
- `deleteLayer` keeps at least one layer. `setActiveLayer` emits `layers:structure` (records nothing; the `layer.activate` command records `api.setActiveLayerIndex(i)`).
- Opening files: `handleFiles` (drop, File → Open) — first image into an empty single-layer doc resizes the document; each image becomes a new layer; switches to move tool.

## Selection (App.state.selection, actions/selection-actions.ts)
- `mask` — canvas the size of the owning layer's `canvas` (layer pixel space), selection amount = alpha (white RGB). `ctx` — its context. `layerId` — owner layer.
- A new mask comes from `Layers.newCanvas` (willReadFrequently, like layers): a plain canvas antialiases differently after its first readback, so the same lasso would give other soft edges (preview vs Apply, record vs replay).
- A selection affects only the layer with `layerId`; brushes/copy check `sel.layerId === l.id`, filters use `FilterEngine.resolveSelection(l)` (owner and pixel size).
- `dropSelection()` clears it with no history step or macro line (crop, transform filters on Apply); `deselect()` = `saveState('Deselect')` + `dropSelection` (the `selection.deselect` command records `api.selectNone()`).
- `outline` — cached edge runs of the mask for the marching ants (`selectionEdges`, core/overlay.ts; alpha ≥ 128 counts as selected); set `sel.outline = null` after changing the mask (rebuilt on the next overlay draw via `updateSelectionOutline`).
- Render (screen overlay): dims the unselected document area, ants 1 screen px at any zoom; the ants loop (`animating`, `antOffset`) redraws only the overlay while `active && showBorder`.
- `selectAll` (Ctrl+A) selects by the layer's alpha channel (non-transparent pixels), not a rectangle. Intended: do not "fix".
- `deselect`, `inverseSelection`, `deleteSelection` (clears selected pixels), `saveSelection('content'|'mask', inverse)` → new layer, `loadSelection(layerIndex, 'auto'|'alpha'|'grayscale', inverse, targetLayer?)` maps another layer to a mask in target layer space. Ctrl/Cmd+click on a layer in the panel = loadSelection 'auto' onto the active layer.
- Ctrl/Cmd+drag moves the mask by whole layer pixels: `selectionMover` (core/selection-move.ts), used by core/input.ts for selection tools and by tools/move.ts.
- Selection tools: selection-rect.ts, selection-lasso.ts (free/polygon/magnetic, ~1200 lines; fills the mask via `App.actions.selectPolygon`), selection-wand.ts (`performFloodFill` with `isSelection`), selection-brush.ts (BaseBrushTool). Undo restores the mask.

## Coordinates
- Screen → document: `App.utils.getPos(e)` (accounts for CSS zoom). Document → layer pixels: `App.utils.toLocal(l, v, 'x'|'y')`.
- Overlay drawing (`drawUI`, `customOverlay`) is in screen px on the overlay; `ScreenView` maps document → screen (`x/y`, `rect`, `px`, `doc(ctx)` for paths and mask images) → tools/ARCH.md.
- `InteractiveViewport` (fullscreen) has its own canvas coords → ui/ARCH.md.

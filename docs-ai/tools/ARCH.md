# Tools

## Files
- `tools/<name>.ts` — one tool (or a few: shapes.ts = line/rect/circle, pen-eraser.ts = pen/eraser, effectbrush.ts = effect + color-blend brushes).
- `tools/tools.ts` — `BaseBrushTool` + brush helpers (not a tool). `tools/index.ts` — generated barrel.
- Contract: `ToolDef` (no index signature: every hook the core calls is declared, incl. `onWheel`), `ToolRegistry`, `ToolId` (app.ts).

## Registration
- Object literal (`PointerTool`, pointer.ts) or `class XxxToolClass extends BaseBrushTool` + `export const XxxTool = new XxxToolClass()` (pen-eraser.ts).
- `declare global { interface ToolRegistry { <id>: typeof XxxTool } }` makes `ToolId` include the id and types `App.getTool('<id>')`.
- `App.registerTool(XxxTool)` at module top level; toolbar button order = `sortOrder` (pointer 1, move 2 ... zoom 200). `buildUI` registers a `tool.<id>` command per tool (palette, tooltip, `keys`).
- Macros: gestures record on release with `App.record` (move → `translateActiveLayer`, Ctrl+drag mask → `moveSelection`, text → `addTextLayer` / `setTextProps`, shapes, bucket, gradient, wand, crop; rect select, lasso and Free Transform via their commands); brush strokes write `App.recordNote` (actions/ARCH.md).

## Event routing (core/input.ts)
- Pointer Events (mouse, pen, touch alike); hooks keep the names `onMouseDown/Move/Up` and get the native `PointerEvent`. `#main-canvas` has `touch-action: none` (a finger on the image draws, no browser scroll).
- One gesture at a time (`App.pointer.gesture`): pointerdown on `#workspace` → middle button or Space = pan; else only on `#main-canvas` → tool gesture (`onMouseDown`), captured, so its moves and up arrive outside the canvas and window; `getPos` may be out of bounds → clamp yourself. Other pointers (a second finger, a pen) are ignored until it ends.
- Ctrl/Cmd+pointerdown on `#main-canvas` while a selection mask exists, with a tool having `isSelectionTool: true`, moves the selection mask (core handles it, tool gets no events; the pointer need not be inside the selection).
- The gesture ends as a release (tool gets `onMouseUp`, its step stays) on pointerup, pointercancel, lost capture, window blur, `setTool` (toolbar, Esc), and before global keybinds (Ctrl+Z etc.). Tools still guard `onMouseUp` with their own flag: it may come without a started stroke.
- Moves without a gesture are hover (`App.pointer.pos` = document point under the pointer, null outside the image).
- Rendering: every handler runs inside `App.batch` (one composite per event); the tool renders what it changed (pixels, previews: `App.render()` / `emit`), then the core redraws the overlay once if the tool has `drawUI`. A drag that changes only UI (rect select, crop, gradient, lasso) never redraws layers.
- Fast strokes: `strokeEvents(e)` (tools.ts) = the high-rate samples merged into one move (`getCoalescedEvents`); brushes, smudge, healing, liquify (resamples once per event) and the freehand lasso loop over them.
- Wheel: tool `onWheel(e)` returning true consumes it (brushes: Ctrl+wheel = size); else zoom.
- `onKeyDown(e)` before global keybinds, return true to consume. `onContextMenu`, `onDoubleClick` optional.

## Lifecycle
- `setTool(id)` → old `onDeselect()` → `state.tool = id` → `tool:change` → `App.ui.updateToolSettings()` → `onSelect(panel)`.
- `onSelect(panel)` is called again on every `layers:structure` and `history:update` (panel cleared first; `history:update` skips the rebuild while the active layer has `renderSettings`, so text fields keep focus): build UI from `this.settings` only, no side effects that stack.
- If the active layer type has `renderSettings` (text layer), the sidebar shows layer settings instead of the tool panel.
- `finishOnLayerSwitch: true` → switching active layer forces `setTool('pointer')` (transform tool).
- `requiresEditableLayer` is enforced only by `BaseBrushTool`; object tools check `App.utils.layerIs(l, 'editable')` themselves.

## Drawing rules
- Convert: `pos = App.utils.getPos(e)` (canvas coords) → `App.utils.toLocal(l, pos.x, 'x')` for layer pixels.
- One `saveState(title, this.historyScope(l))` on mousedown per stroke (default `{ pixels: [l.id] }`; selection brush: selection only), then `prepareStroke(l)`; stroke state is the tool's own (`drawing`, `last`, never `App.state`); mouseup emits `layer:content` (thumbnail), moves emit only `render`.
- Respect selection: `sel.active && sel.mask && sel.layerId === l.id` → clip via `destination-in` with `sel.mask` or `Lib.canvas.drawSelectionMasked`.
- After pixels change: `App.emit('render')` while drawing; `layer:content` refreshes thumbnails.
- Tool UI goes in `drawUI(ctx, view)` on the screen overlay (core/overlay.ts), never on `App.els.ctx` (that canvas is pixels only; the eyedropper samples it). Units are screen px: map document points with `view.x/y`, `view.rect` gives crisp 1 px frames, `drawHandle` squares; sizes and widths are constants (`HANDLE_PX`), never divided by the zoom.
  - Hit zones are in document math: `HIT_PX / App.state.zoom` (or `view.px(n)`); lasso tolerances too. Pixel previews (shapes, Free Transform) go through `App.state.layerPreview`, so they match the result (opacity, blend, selection clip).

## BaseBrushTool (tools/tools.ts)
- Subclass sets `id`, `icon`, `title`, `settings` (`size`, `hardness`, `spacing`, `alpha`), implements `paintDab(ctx, cx, cy, sx, sy, size)`; optional `onStrokeStart`, `onStrokeEnd`.
- Flags: `accumulateWithinStroke` (pen ink builds up), `useFixedOnePixelSpacing`, `strokeCompositeOperation` (eraser = `destination-out`).
- Handles stroke buffer (capped opacity), selection clipping, dab interpolation, brush ring (`drawActiveBrushCircle`, screen px, radius = footprint), Ctrl+wheel size (`wheelBrushSize`, also used by healing, smudge, liquify).
- Users: pen, eraser, clone, history brush, selection brush, effect brush, color-blend brush.

## Shared code
- `performFloodFill` (bucket.ts): bucket, wand, macro `api.floodFill/magicWandSelect`. `drawGradient` (gradient.ts): Gradient tool + macro `api.drawGradient`.
- Crop tool (crop.ts): rect + mode dropdown (`settings.mode`: `all` default / `layer` / `canvas`) + one Crop button, double-click = Crop. Cropping a layer's pixels clears a selection on it. Shared with macro API.
  - `cropAll`: every layer incl. hidden cropped to the rect, text rasterized only if not fully inside, canvas resized (`api.cropAll`). `cropActiveLayer` (`api.cropActiveLayer`): canvas and other layers unchanged. `cropCanvas` (`api.crop`): layers only shifted.
- `INPAINT_ALGORITHMS`: healing tool + Inpaint filter.
- Free Transform (transform.ts): a session per layer (`begin` / `end`); the layer is untouched until Apply, its preview goes through `App.state.layerPreview`; `onSelect` re-runs keep the session while the layer and its canvas are the same.
  - Apply = one undo step (`{ pixels: [id] }`, plus the selection only if it was on that layer; it is dropped), then Pointer. Enter / double-click = Apply, Esc / Cancel = discard. Raster layers only (text: rasterize first). Not recorded in macros.
- Text tool (text.ts): click empty = auto text, drag = new box (`wrap`, or `fixed` if tool boxMode is fixed), then focuses + selects the sidebar textarea; while that textarea has focus a click outside any box only ends editing (drag still creates). Only reacts inside `#main-canvas` (mousedown routing).
  - Inside a text box: click = activate + focus textarea, drag > 3 px = move (saveState only once moving starts). Red frame = `l.overflow`.
  - Resize zone = whole border (8 px outside, ≤4 px inside, capped at 1/4 of the side, corners first): E/W → `wrap` with new `boxW` (fixed stays fixed), any N/S → `fixed`; opposite edge stays put; sidebar is rebuilt (`App.ui.updateToolSettings`) when the mode flips and on release, so Box/W/H show the new values.
  - Esc in a text/tool settings field = deselect + Pointer (`escToPointer`, layer-types/text.ts; global Esc is skipped while typing).
- Recipe → tools/add-tool.md. Selection internals → layers/ARCH.md.

# Recipe: add a tool

## Reference files
- Brush (dabs along a stroke): tools/pen-eraser.ts (`PenToolClass`), tools/clone.ts (uses `onStrokeStart` + extra state).
- Click/drag object tool: tools/move.ts, tools/selection-rect.ts (selection tool), tools/shapes.ts (`paint` shared by the preview through `layerPreview` in mousemove and the commit on mouseup via `Lib.canvas.drawSelectionMasked`).
- Settings-only tool: tools/zoom.ts, tools/eyedropper.ts.

## Ask first
- Icon: a drawing in the icon language (ui/ARCH.md, Icons), title (plain name, no key letters; the toolbar tooltip adds the key from the `tool.<id>` command), toolbar position (`sortOrder` between neighbors), settings + defaults, selection behavior, should it work on text layers.
- Optional `keys` (default tool-switch shortcut, e.g. 'w'): no tool has one, users assign them in Edit → Keyboard Shortcuts; check collisions and reserved keys in core/state.md.

## Steps
1. Create `tools/<name>.ts` (no subfolders needed; never add `index.ts` here).
2. Brush: `class XxxToolClass extends BaseBrushTool { id = 'xxx' as const; icon; title; sortOrder; settings = { size, hardness, alpha, spacing }; onSelect(panel) {...}; protected paintDab(...) {...} }` + `export const XxxTool = new XxxToolClass()`.
3. Other: `export const XxxTool = { id: 'xxx' as const, icon, title, sortOrder, settings, onSelect, onMouseDown, onMouseMove, onMouseUp, drawUI? }`.
4. Add `declare global { interface ToolRegistry { xxx: typeof XxxTool } }` and `App.registerTool(XxxTool)`.
5. Settings UI in `onSelect(panel)` with `UI.createSliderRow/createSelectRow/createCheckbox/createHint` writing into `this.settings` (→ ui/ARCH.md).
6. Mouse handlers: guard `const l = App.utils.getActive(); if (!l || !l.visible) return;`, editable check, `App.actions.saveState(this.title)` once on mousedown, coords via `getPos` + `toLocal`, clip to selection, `App.emit('render')`.
7. Macro: a reproducible gesture records on release `App.record('xxx', ...args)` with a `ScriptApi` method (→ actions/add-action.md); a gesture that cannot be replayed writes `App.recordNote(this.title + ' stroke')` (brushes: BaseBrushTool already does).
8. Keys: active-tool keys in `onKeyDown` (return true to consume); a tool-switch key → `keys` in the ToolDef; a global key → a command (actions/add-action.md).
9. Clean up in `onDeselect` (e.g. `App.els.canvas.oncontextmenu = null` if `onSelect` set it).
10. `node gen-code.js`, `tsc --noEmit`; browser behavior → "UI not run".

## Checklist
- Unique id: `grep -rn "id: '<id>'\|id = '<id>'" src/tools`.
- `onSelect` idempotent (re-run on every layer/history change).
- No `saveState` in mousemove; drag state in the tool (`drawing` flag, start point), set on mousedown, cleared in `onMouseUp` (the core calls it on release, cancel, tool switch, Esc).
- UI (frames, handles, rubber lines) goes in `drawUI(ctx, view)` on the screen overlay; pixel previews through `App.state.layerPreview`; never on `App.els.ctx` or the layer canvas before commit (tools/ARCH.md, Drawing rules).

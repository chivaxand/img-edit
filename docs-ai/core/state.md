# App state, events, history

## State
- `App.state` (`AppState`, app.ts) — mutable global. `layers[0]` is the TOP layer; render loop draws from last to first; new layers `unshift`.
- No ad-hoc fields: `AppState` has no index signature, a new field is declared there first. Gesture state lives in the tools; pointer position and gesture kind in `App.pointer` (core/input.ts keeps it) → tools/ARCH.md.
- `App.state.customOverlay` — `(ctx, view) => void` drawn on the screen overlay after the selection, before the tool UI (`dlg.overlay`, free-transform grid); `showFilterDialog` clears it on close.
- `App.state.filterDraft` — open filter dialog's preview (copies of the layers it writes + document size); `App.render` shows it instead of the real layers.
- `App.state.layerPreview` — `{ layerId, draw(ctx), hideFrame? }`: a tool's live preview of one layer (Free Transform, shape tools); `App.render` calls `draw` in that layer's place (its z-order, opacity, blend); `hideFrame` hides the layer's dashed frame (the tool draws its own); ignored while a filter draft is shown and for export.
- `App.els` — DOM refs (`canvas`, `ctx`, `workspace`, `overlay` = `#ui-overlay` screen canvas, `cvW`, `cvH`).

## Events (App.on / App.emit; panel wiring in ui/shell.ts `bindEvents`)
- Names and payload types live in `AppEvents` (app.ts): a new event is added there first; `emit('x')` with an unknown name does not compile. Every event is `void` (no payload).
- `render` — redraw main canvas only.
- `layers:structure` — add/remove/reorder/visibility/active change: rebuilds layer list (thumbnails via `toDataURL`, slow), props, tool settings, render.
- `layer:props` — opacity/blend/x/y: props panel + status + render.
- `layer:content` — pixels changed: layer thumbnails + render.
- `tool:change`, `zoom:change`, `canvas:resize`, `history:update`, `record:update`, `keys:change` (user shortcuts changed or loaded).
- `App.render()` = document canvas (layers, `layerPreview`, `filterDraft`; pixels only, no UI) + `App.renderOverlay()`. `App.render({forExport: true})` skips the overlay and `layerPreview` (PNG/Base64 export).
- `App.batch(fn)`: `render` / `renderOverlay` calls inside run once at its end (input handlers use it: one composite per pointer event); export renders are never deferred. Never read `App.els.canvas` pixels inside a batch after asking for a render.
- `App.renderOverlay()` redraws only the screen overlay (core/overlay.ts): selection dim, active-layer frame, marching ants, `customOverlay`, tool `drawUI`. Use it for UI-only changes (hover, handles); `App.requestOverlay()` = once on the next frame (zoom, scroll, workspace resize call it).

## History / undo
- `App.actions.saveState(label?, scope?)` → `App.history.push` (core/history.ts). Call BEFORE mutating. An entry always keeps the layer list (order + props), document size and active layer; pixels only for `scope.pixels` (layer ids or `'all'`), the selection only with `scope.selection`. Default scope = everything (`SCOPE_ALL`).
- Declare the narrowest true scope: brushes/shapes/fill `{ pixels: [l.id] }`, selection tools `{ pixels: [], selection: true }`, layer props/order/add/duplicate `{ pixels: [] }`, filters from `effects` (`FilterEngine.historyScope`). Too narrow = undo leaves the change in place.
- `undo()` (Ctrl+Z) restores the last entry and keeps the current state of the same scope for `redo()` (Ctrl+Shift+Z, Ctrl+Y); a new step clears redo. Correct only because undo is last-in-first-out.
- Memory: `budgetBytes` (512 MB of pixel copies, undo + redo) and `maxEntries` (200); oldest undo steps dropped first.
- Groups: `App.history.begin(label)` / `end()` → one undo step (macro run; its first push is a full snapshot because replayed filters do not save).
- `materialize(entryId, layerId)` / `materializeSelection` give the pixels / selection at any entry (Revert to History State, History Brush source).
- Debug: `App.history.debugVerify = true` fingerprints the whole document per entry and checks every undo/redo; mismatches (scope too narrow) go to `checkFailures` and the console.
- Do not call `saveState` per mouse move, only once per stroke/apply.
- `addLayer` already calls `saveState("Add Layer")` — do not save twice.
- Visibility toggle (`toggleVis`) is not an undo step (intended, as the usual editor default).

## Keybinds
- Keys come from the command table: `keys` in `Commands.register` are the defaults, the user may change any command's keys (Edit → Keyboard Shortcuts, actions/ARCH.md); bound keys → `App.keybinds.register(keys, () => Commands.run(id))`. Lowercase, comma-separated alternatives; `ctrl` matches Ctrl or Cmd; the ',' key is `comma`.
- `App.keybinds.bindings` is rebuilt from the table on every change and at startup (`Commands.loadUserKeys()` in main.ts after `App.init`): never register keys outside the table, a rebuild drops them.
- Matching (core/keys.ts, unit-tested): exact combo per event (Ctrl+Shift+Z never fires Ctrl+Z); Shift is ignored for typed non-letter characters (Shift+= gives '+'); a non-Latin `e.key` also tries the physical key (`e.code` KeyZ → z), so Ctrl+Z works on any layout.
- Active tool `onKeyDown(e)` runs first; return `true` to consume. Tool keys and keybinds run only while `App.utils.isMainWorkspaceActive()`: no popup or fullscreen workspace open, focus not in INPUT/TEXTAREA/SELECT/contentEditable (typing `+` never zooms; Delete, Ctrl+Z never act behind a dialog).
- Popup and fullscreen Esc handlers (on `document`) call `stopPropagation`: they close first, so the window-level global Esc would otherwise run after them.
- Globals: Ctrl+Z; Ctrl+Shift+Z, Ctrl+Y; Ctrl+A; Ctrl+D; Ctrl+K (command palette).
- View and edit keys: `+`, `=`, Ctrl++, Ctrl+= zoom in; `-`, Ctrl+- zoom out; `0`, `*`, Ctrl+0 100%; Delete, Backspace (`edit.delete`: active text layer → delete layer, else delete selected pixels); Esc (`edit.escape`: deselect + pointer tool).
- No tool keys by default (`ToolDef.keys` → `tool.<id>` default keys); users bind any tool, filter or export command. Reserved for the editor or the browser (the shortcut editor refuses them, `reservedReason` in core/keys.ts): Space, Esc, Enter, Tab, Ctrl+C / Ctrl+V, Ctrl+N / T / W / Tab / Q.
- Space held = pan, only while `isMainWorkspaceActive()`: in a field, dialog or fullscreen workspace Space keeps its default (presses the focused button, opens a select); a focused toolbar button is never pressed by Space (it pans).
- Middle mouse = pan; wheel = zoom (tool `onWheel` may consume). A drag in progress ends as a release before Esc and before any global keybind runs (core/input.ts).

## Zoom
- `App.state.zoom` scales the canvas via CSS size only; `App.els.canvas` keeps document pixels; from 200% the canvas shows sharp pixels (`image-rendering: pixelated`). `setZoom` clamps 0.01..20; `stepZoom` walks fixed levels.
- `setZoom(level, anchor?)` / `stepZoom(dir, anchor?)` keep the document point under `anchor` (client x/y) fixed by adjusting workspace scroll, reading the canvas rect after the resize. Wheel and Zoom tool pass the cursor; keys and buttons default to the workspace center. The point still slides when keeping it would push an image edge past the workspace center.
- Overscroll (App.init): `#canvas-container` gets margins of half the visible workspace (ResizeObserver on `#workspace`), so any image edge scrolls to the workspace center and `scrollLeft/Top` = canvas CSS position at the center.
- Overscroll needs `align-self: flex-start` (index.html): a stretched flex item drops the bottom margin from the scroll range. Size changes (undo, crop) keep the scroll; only `App.utils.centerView()` recenters.

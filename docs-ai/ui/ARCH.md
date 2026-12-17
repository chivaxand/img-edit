# UI framework

## Files
- `ui/ui.ts` — `UI` builder object (`UIInterface` lists every method + option types `UISliderOpts`, `UISelectOpts`, `UIMultiSliderOpts`...).
- `ui/popup.ts` — `Popup` class; single shared instance `App.popup` (dialogs, filter dialogs, exports).
- `ui/fullscreen.ts` — `FullScreenWorkspace`, `InteractiveViewport` → filters/fullscreen-filter.md.
- `index.html` — page layout + global CSS (`.btn`, `.cancel-btn`, `.btn-mini` = narrow icon button in panel headers, panels). Popup/menu/fullscreen inject their own `<style>`.
- Live demo of every control and layout helper: filters/test-ui.ts (Generate → UI Elements Test..., dev build only). Copy usage from it.

## UI builders (return DOM nodes; append them yourself)
- `createNode(tag, props, ...children)` — props: `on: {event: fn}`, `style` (string or object with string values), `classList`, `dataset`, DOM props, else attributes; string children become text nodes.
- Rows: `createRow(label, el)`, `createSliderRow({label,min,max,value,step?,onInput,onChange?,formatter?})` (callbacks get string; step default 0.01 if max ≤ 1 else 1), `createSlider` (→ `{container, input, setValue}`; `setValue` updates value + number display without events).
- Also: `createAngleRow` (row with `setValue`), `createSelectRow({label, options: string[] | {value,text}[], value, onChange})`.
- More rows: `createRadioGroup`, `createCheckbox({label,value,onChange})`, `createColorRow`, `createPaletteSelectRow` (Lib.plot palettes), `createMultiSlider` (multi-handle ranges, Alt+click splits a handle), `createInput(type, props, onInput)`, `createButton({label,onClick,className?})`, `createHint(text)`.
- Layout: `createSection(title, ...)`, `createExpandableSection({title, initiallyExpanded}, ...)`, `createSubheading`, `createGrid(cols, children)`, `createStack('vertical'|'horizontal', children, {hidden?})`, `createSplitRow(left, right)`, `createCanvas({width,height})` → `{element, ctx}`.
- `UI.toggle(el, visible, display='flex')` — show/hide; use it instead of touching `style.display`.

## Rules
- Build controls with `UI.*` and append; never generate interactive controls via `innerHTML` (no listeners). `Popup.setHtml` is only for static skeletons (title + container ids + buttons).
- Sidebar tool panel is rebuilt often (core/state.md); controls read initial values from settings each time.
- Long work in a filter's `ui()` blocks the dialog; defer heavy precomputation to preview/apply with caching (filters/ARCH.md).

## Popup (App.popup)
- `setHtml('<h3>Title</h3>...')` — first `<h1-3>` becomes the title bar, rest goes to `content`; or set `App.popup.content` children directly after `setHtml('<h3>Title</h3>')` (actions/core.ts `openRevertHistoryDialog`).
- `setStatus(text)` — short state on the right of the title bar ('' hides; cleared by `setHtml` and `close`), e.g. the filter dialog's "Computing...".
- `getById(id)`, `onClick(id, fn)`, `setWidth(width, maxWidth)` (default CSS: width 90%, max-width 400px; wide dialogs must call it, e.g. ICO export 760px), `onClose(cb)` (one-shot), `show()`, `close()` (resets width and overlay handlers).
- Escape clicks the element with id `btn-cancel` if present, else closes: give Cancel buttons `id="btn-cancel"`. Global keys are off while a popup is open (core/state.md).
- Only one popup at a time: opening a dialog replaces the current content. `showFilterDialog` temporarily wraps `close` to drop the preview draft and `customOverlay`.
- Footer markup convention: `<div class="popup-actions">` with `.btn.cancel-btn` + `.btn`.

## Menu bar
- Built by `Menu` (ui/menu.ts) inside `#app-header` from the command table; command palette (Ctrl/Cmd+K) in ui/command-palette.ts → actions/ARCH.md.
- Buttons that run a command: `bindCommandButton(el, id)` (ui/shell.ts) sets click, tooltip with the shortcut (retitled on `keys:change`, toolbar buttons too) and the disabled state (refreshed on `layers:structure`, `history:update`, `tool:change`, `canvas:resize`).

## Panels that change on events
- Build once per subject, then update in place: the layer props panel (`App.ui.updateProps`, key = active layer id) only rebuilds when the active layer changes; `layer:props` syncs values, never overwrites a focused field. One undo step per edit, saved before the first change: Opacity per drag/key, Blend per change, Pos per typing session (until Enter/blur); each records one macro line on commit.
- Canvas size inputs commit on Enter/blur (`canvas.resize`: one undo step, invalid or unchanged size restores the fields).

## Icons (ui/icons.ts)
- Drawings in a small vector language on a canvas (24 x 24 box centred on 0,0; commands `m`, `l`, `q`, `c`, `a`, `rr`, `S`, `F`, `w` in the file header), not emoji or Unicode symbols: same look in every OS and font.
- `createIcon(source, sizePx, color)` → `{ node, paint(color) }` (high-DPI sharp, `pointer-events: none`); colours `ICON_COLORS` normal / active (white: selected tool, accent buttons) / dim (off state). `ICONS` holds shared drawings (eye, up, down, add, remove, duplicate, mergeDown, swap, zoomIn/Out, grip, text).
- Tools draw their own `ToolDef.icon`; the toolbar repaints on `tool:change`. Check new drawings at 40 and 20 px in the browser.


# Actions, commands, menu, macros

## App.actions
- Contract: `AppActions` interface (app.ts). Implementations are grouped objects typed `Pick<AppActions, ...>`:
  - `coreActions` (actions/core.ts: history, canvas size, tool, color, zoom, PNG/Base64 export, close, revert history), `layersActions` (actions/layer-actions.ts), `selectionActions` (actions/selection-actions.ts), `clipboardActions` (actions/clipboard-actions.ts), `scriptActions` (actions/macro-runner.ts).
  - `transformActions`, `layerCanvasSizeActions`, `layerResizeActions` exported from filters/transform/*.ts.
- `actions/index.ts` imports all groups, spreads them into one `AppActions` object (type error if a method is missing) and `Object.assign(App.actions, ...)`; it also imports actions/commands.ts and `formats/index`.
- Call actions through `App.actions.x()` (not the group object) so cross-calls stay consistent. Actions never record macros (commands and gestures do), so an action may call any other.

## Command table (core/commands.ts)
- One entry feeds the menu, keys, buttons, the palette and a macro method: `Commands.register({ id, title, menu?: { path, order }, category?, keys?, shortcut?, enabled?, checked?, hidden?, api?, run })`.
- Where: app commands in actions/commands.ts (`file.*`, `edit.*`, `selection.*`, `layer.*`, `canvas.*`, `view.*`, `color.*`, `script.*`); `export.<format>` in formats/registry.ts; `filter.<id>` in `Menu.init`; `tool.<id>` in `buildUI` (ui/shell.ts).
- `keys` ('ctrl+shift+z, ctrl+y') are the defaults; bound keys = `Commands.keysOf(id)` (user's or default) → `App.keybinds` → core/state.md Keybinds. `shortcut` only shows a key handled elsewhere (Ctrl+C/V document events, Delete in hidden `edit.delete`).
- `Commands.run(id, ...args)`: does nothing when `enabled()` is false; else `run(...args)`, then records `api.<api>(args)` unless `run` returned `false` (nothing changed: same canvas size, no layer). Menu, buttons, palette, keys and tools with arguments (`selection.rect`, `layer.transform`, `layer.activate`) all go through it.
- `hidden` — not in menu or palette, still runnable (`layer.activate`, `layer.visible`, `selection.load`, `canvas.resize`, `color.set`...).
- `Commands.keyText(id)` / `tooltip(id)` — "Undo (⌘Z)" on Mac, "Undo (Ctrl+Z)" elsewhere (`formatKeys`, core/keys.ts). `isEnabled`, `isChecked`, `forApi(name)`, `all()`.
- User shortcuts: `setKeys(id, keys)`, `resetKeys(id?)`, `isCustomKeys(id)`, `ownerOf(combo)`; only differences from the defaults are stored (localStorage `img-edit.shortcuts`, `{ v: 1, keys: { id: keys } }`, '' = none; unknown ids kept and ignored); each change rebuilds the bindings, saves, emits `keys:change`.
  - Menus read `keyText` when a root opens; `bindCommandButton` and toolbar tooltips are retitled on `keys:change`; the palette reads keys when it opens. A renamed command id loses the user's keys for it.

## Menu (ui/menu.ts)
- `Menu.structure` holds the roots in bar order (File, Edit, Select, Transform, Generate, Analyze, Filter, Tone, Color, Layer, Script), the Filter submenus (Blur, Denoise, Enhance, Edge Detection, Segmentation, Photo, Stylize, Distort) and separators (Tone 3, 10; Color 100).
- `Menu.init(runFilter)` (main.ts, after `App.init`): registers `filter.<id>` from FilterDef.menu, inserts every command with `menu` into its path (`Menu.insert`: creates missing nodes, sorts by order, then title), builds the bar, runs `Commands.verifyApi()` (console error per ScriptApi method served by nothing). Register commands at import time, before it.
- Item = check column (only in lists with a `checked` command) + title + shortcut. Opening a root reads `enabled` (greyed, click ignored) and `checked` (✓ on Start/Stop Recording). `Menu.print()` dumps the tree.

## Command palette (ui/command-palette.ts)
- Ctrl/Cmd+K (`view.palette`): every non-hidden command with its menu path or category and shortcut; disabled ones greyed. Search (`matchScore`, ui/command-search.ts): every query word must occur in title + path; title prefix first, then inside the title, then word starts. Empty query lists the last 6 run commands first.
- Arrows, Enter, click run via `Commands.run`; Esc, outside click or blur close. Focus stays in the field, so app keys are off while it is open.

## Keyboard Shortcuts dialog (ui/shortcuts-dialog.ts)
- Edit → Keyboard Shortcuts... (`edit.shortcuts`): every listed command plus hidden ones with default keys, grouped by menu root / category, search (`matchScore`). "+" then a key press adds (`comboFromEvent`: letters by physical key, so a layout change keeps them), × removes, Reset (custom rows) returns the defaults and takes them back from other commands, Reset All; applies at once.
- A key used by another command → "Replace" moves it (intended); reserved keys are refused with the reason. Pure helpers and their tests: core/keys.ts, tests/commands-tests.ts.

## Macro recording (core/script-api.ts, actions/macro-runner.ts)
- `ScriptApi` (core/script-api.ts) is the macro contract. `COMMAND_API_NAMES` lists methods served by commands; `coreScriptAPI: Omit<ScriptApi, CommandApiName>` implements the rest (tsc fails on a missing one). `ScriptAPI` Proxy: coreScriptAPI → the command with that `api` (its `run`, no enabled check) → `App.macroCommands` (`App.registerMacroCommand`).
- `App.record(name, ...args)` — typed by `ScriptApi`; when `App.state.recording` appends `api.name(JSON args);` (trailing undefined dropped) to `App.state.recordedSteps` and emits `record:update` (header red, status RECORDING).
- Recorders: commands (`api`); gestures on release (Move layer / selection, rect select, lasso, wand, bucket, gradient, shapes, crop, text create / move / box resize, transform); panels on commit (opacity, blend, position, colors on `change`, text props on change or blur); filters and export dialogs.
- Not replayable steps write `App.recordNote(what)` → `// not recorded: Pen stroke`, repeats collapse (`// not recorded: Pen stroke x3`): brush strokes (BaseBrushTool, healing, smudge, liquify), Paste, Revert to History State, Open. Fullscreen filters record nothing.
- Filters record `api.applyFilter('<id>', values)` or `(..., { newLayer: true })`; replay calls `FilterEngine.applyFinal(l, def, params, false)`: no dialog, no `saveState`, no `filterable` check; unknown id, a missing required selection or an unknown inpaint `method` throws (Macro Runner alerts it).
- Lasso (free, polygon, magnetic) records `api.lassoSelect(points, mode)` with the final contour in layer pixels (live-wire path is not recomputed on replay).
- Script → Start/Stop Recording (`toggleRecording`): start clears steps; stop opens Macro Runner prefilled. Macro Runner runs the text inside `App.history.begin/end` (one undo step) as `new Function("api", "App", "Filters", "return (async () => { code })()")`, recording paused.
- Replay check: compare step by step with the same `getImageData` calls in both runs. Chrome defers 2D drawing: a readback between two drawings can change soft edges even on willReadFrequently canvases (seen: a line end under a later gradient, max 34 levels), so a whole macro compared only at the end may differ slightly.

- Open/drop: `handleFiles` → `Formats.openFiles` (formats/ARCH.md).

## Clipboard (actions/clipboard-actions.ts)
- `copy` (Ctrl+C via document `copy` event): selection on the active layer → masked crop to bbox, else whole layer → `App.state.clipboard` and, if allowed, the system clipboard as PNG.
- `paste` (Ctrl+V / Edit → Paste): system clipboard image → new layer centered; falls back to `App.state.clipboard`. Ignored when `isMainWorkspaceActive()` is false.

## Dialog actions
- Popup dialogs use the shared `App.popup` → ui/ARCH.md. Dialogs needing live preview + Apply/Cancel are better written as filters (draft preview, Cancel, history handled) and exposed via an action that calls `runFilter('<id>')` (`layerResizeActions.openResizeDialog`).
- Recipe → actions/add-action.md.

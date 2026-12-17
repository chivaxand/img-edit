# Recipe: add an action / command / macro API method

## Reference files
- Simple action + command: `centerActiveLayer` (actions/layer-actions.ts) + `layer.center` (actions/commands.ts). Dialog action: `openRevertHistoryDialog` (actions/core.ts, UI builders + `App.popup`).
- Action opening a filter dialog: `layerResizeActions` (filters/transform/layer-resize.ts).
- Command with arguments and `false` for "nothing changed": `canvas.resize`. Macro method not served by a command: `setActiveLayerOpacity` / `growSelection` (actions/macro-runner.ts).

## Ask first
- Menu location and label; keyboard shortcut; undoable? recordable in macros? Is a live preview needed (then make it a filter → filters/add-filter.md).

## Steps
1. Add the signature to `AppActions` in app.ts.
2. Implement in the matching group (`coreActions`, `layersActions`, `selectionActions`, `clipboardActions`, `scriptActions`) and add the name to that group's `Pick<AppActions, ...>` list. New group → new file in `actions/`, import + spread in `actions/index.ts`.
3. Body: guard (`const l = App.utils.getActive(); if (!l) return;`, trait/visibility checks, `alert` on misuse) → `App.actions.saveState('Label')` → mutate → emit `layer:content` / `layer:props` / `layers:structure` / `canvas:resize`. No recording in actions.
4. Command in actions/commands.ts: `Commands.register({ id: 'area.name', title, menu: { path: 'Layer', order }, keys?, enabled: () => ..., api?, run })`. `run` returns `false` when nothing changed (no macro line). Dialog commands end the title with `...` and have no `api` (the dialog records what it does).
5. Macro method: add it to `ScriptApi` (core/script-api.ts). Served by the command (`api`) → add the name to `COMMAND_API_NAMES`; else implement it in `coreScriptAPI` (actions/macro-runner.ts) calling `App.actions.*`. Recording is paused while macros run.
6. Shortcut: `keys` of the command = its default (users can rebind any command); check collisions with other defaults and the reserved keys in core/state.md (Keybinds). A key handled outside the table (document event) → `shortcut` (display only). Never rename a command id lightly: saved user keys are stored by id.
7. Toolbar/sidebar button: DOM in `index.html` + `bindCommandButton(el, id)` in `buildUI` (ui/shell.ts): click, tooltip with the shortcut, disabled state.
8. `tsc --noEmit` (missing implementation fails the `AppActions` spread or `coreScriptAPI`); in the browser `Commands.verifyApi()` returns [].

## Checklist
- Macro arguments are JSON-serializable (`App.record` writes them with `JSON.stringify`); replay from the same start gives the same document.
- One `saveState` per user action (`addLayer` already saves).
- Docs: update actions/ARCH.md if a new group, command area or menu root is added; core/state.md for a new key.

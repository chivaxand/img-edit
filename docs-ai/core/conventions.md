# Conventions

## TypeScript
- `tsconfig.json`: `strict`, `target es2016` (lib es2016), `module` ESNext + `moduleResolution` bundler, `verbatimModuleSyntax`, `noEmit`, `include: src/**/*.ts`, path alias `~/*` → `src/`. Import with `~/...` (e.g. `import { App } from '~/app'`); type-only names as `import type { Layer }` or `{ App, type ToolDef }` (TS1484 otherwise; the dev server and Node tests need it → core/build.md).
- es2016 lib: `Object.entries`, `Object.values`, `String.padStart` fail with TS2550. Use `Object.keys(o).forEach(k => (o as any)[k])`, `("00000" + v).slice(-5)`.
- Inline style objects need strings: `style: { flex: '1', bottom: '0' }` (numbers → TS2322).
- Cast DOM: `(el as HTMLInputElement).value`; `getContext('2d')!`; typed empty arrays `const list: number[] = []`; `Record<string, T>` for keyed maps.
- `AppState`, `Layer` and filter defs have `[key: string]: any` (filters: helper methods called as `this.x` in `process`). `ToolDef` has none: extra fields on a tool object are fine, but read them through the tool's own export (`LineTool.drawLineWithCaps`), not through `ToolDef`.
- Slider `formatter` must return a string.
- Check: `tsc --noEmit` from repo root (not `src/`) must print nothing.

## Where new code goes
- Image filter / generator / analyzer / layer transform dialog → `filters/<category>/<name>.ts` → filters/add-filter.md.
- Interactive canvas tool → `tools/<name>.ts` → tools/add-tool.md.
- App operation (menu command, dialog without filter preview) → `actions/*.ts` + `AppActions` in app.ts → actions/add-action.md.
- Export format → `formats/<fmt>.ts` with `Formats.register({..., export})` (adds the File menu item itself; a manual ui/menu.ts entry would show twice) + import in `formats/index.ts` → formats/ARCH.md.
- Reusable math/pixel code with no App/DOM-UI dependency → `libs/<name>.ts` + add to `Lib` in `libs/index.ts`.
- Shared helpers for one filter family live next to it (e.g. `filters/gen/inpaint/utils.ts`), not in libs.
- Unit tests → `tests/` → testing/ARCH.md.

## Naming
- Files: kebab-case (`selection-lasso.ts`).
- Filter ids: kebab-case, unique (`saturation-eq`, `distort-twirl`); id is used by macros (`api.applyFilter('<id>', {...})`), so renaming breaks recorded scripts.
- Tool ids: `'<id>' as const`, camelCase allowed (`selectionRect`); add to `ToolRegistry` via `declare global` → tools/add-tool.md.
- Exports: tool objects `XxxTool`, brush classes `XxxToolClass` + instance `XxxTool`; action groups `xxxActions: Pick<AppActions, ...>`.

## Errors and messages
- No error model / logger. Precondition failure for the user → `alert('...')` + return (e.g. "This layer type cannot be filtered. Rasterize it first.").
- Confirmations: `confirm(...)` (closeImage). Async failures: `console.warn/error`.
- Slow filter timing is logged automatically by `FilterEngine.applyEffect` (> 200 ms).

## Style
- 4-space indent, single quotes, object-literal singletons (`App`, `Filters`, `Menu`, `UI`, `Lib.*`) instead of classes; classes for stateful UI (`Popup`, `FullScreenWorkspace`) and brushes.
- Comments in English.

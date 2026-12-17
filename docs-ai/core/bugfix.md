# Bug report procedure (QA text with actual/expected)

## 1. Analysis only
- No code edits until the developer says so.
- Route the report via Docs routing (tool name, menu path, filter name → area doc).
- Locate code by UI text: menu label / filter `name` / tool `title` are literal strings → grep them (e.g. `grep -rn "Hybrid GrabCut" src/filters`).

## 2. Root cause
- Name file, object/class, method. Separate cause from symptom (pixels correct but `render`/thumbnail not refreshed = missing `App.emit`).
- Trace input data: layer display size vs `canvas` size, `toLocal` conversion, selection `layerId`, filter values (`dlg.values`, `defaults`, `_cache`), defaults in `state` objects.
- Usual suspects: missing `saveState` (undo wrong), wrong event, a filter writing `App.state` instead of its context (bypasses the preview draft), selection ignored in unified filters (by design → filters/ARCH.md).

## 3. Same logic elsewhere
- List siblings sharing the code: brushes via `BaseBrushTool`; flood fill shared by bucket, wand, macro API; inpaint algorithms shared by Inpaint filter and Healing tool; crop helpers shared by Crop tool and macro API; `Layers.renderMerged` used by JPEG/SVG/ICO-flatten export and mergeAll (PNG/Base64 use `App.render({forExport})`, mergeLayerDown composites itself).

## 4. Fix variants
- 2-3 variants with pros/cons (scope, risk, behavior change outside the bug, diff size); one recommendation; minimal diff; reuse helpers (→ core/helpers.md).

## 5. Tests and docs
- Pure math/pixel logic (libs/) → unit test in `tests/` with the report scenario (→ testing/ARCH.md). DOM/canvas/UI → not testable in Node; say why and give manual browser steps.
- Name docs-ai files to update.

## 6. On the developer's command
- Fix + tests + docs in one change; `node gen-code.js` if files were added/removed; `tsc --noEmit`; run tests; UI checks → "not run".

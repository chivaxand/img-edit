# Recipe: fullscreen interactive filter (workspace)

## Reference files
- Two synced viewports + strokes + apply to layer: filters/segmentation/grabcut.ts (`GrabCutFilter.open`).
- Others: filters/segmentation/watershed.ts, filters/denoise/periodic-noise.ts, filters/gen/gradient.ts; single viewport with control points: filters/distort/puppet-warp.ts, filters/distort/cage-transform.ts.
- Classes: `FullScreenWorkspace`, `InteractiveViewport` (ui/fullscreen.ts), reachable as `App.FullScreenWorkspace` / `App.InteractiveViewport`.

## Steps
1. File in the matching `filters/<category>/`; export a `XxxFilter = { open() { ... } }` object.
2. `open()`: get `App.utils.getActive()`, copy source pixels once (`getImageData`) — never draw user markup onto the source data.
3. `const ws = new App.FullScreenWorkspace({ title, onApply, onCancel })`; controls go to `ws.sidebar` (UI builders), panels via `ws.createPanel({ title, status })` → `{ panel, canvas, statusEl }`, or custom nodes in `ws.content`.
4. `new App.InteractiveViewport(canvas)` per canvas; set `onDraw`, `onDrawOverlay`, `onMouseDown/Move/Up`, `onHover`; event `x/y` are canvas pixel coords. Sync zoom/pan between viewports by copying `zoom`, `panX`, `panY` in `onDraw` (grabcut).
5. `onApply`: `destroy()` every viewport, `App.actions.saveState('<def name>')` (the only history entry), write pixels to `layer.ctx`, `App.emit('layer:content')`.
6. `onCancel`: `destroy()` every viewport (removes window listeners + ResizeObserver; skipping it leaks).
7. `ws.show()`.
8. Register: `Filters.register('<id>', { name, mode: 'unified', fullscreen: true, menu: {...}, apply(ctx) { XxxFilter.open(); } })` — `fullscreen` makes `runFilter` call `apply` directly with no `saveState` and no macro recording (interactive result is not replayable). Without the flag Cancel leaves an empty undo step and a useless `api.applyFilter` line.
9. `node gen-code.js`, `tsc --noEmit`.

## Gotchas
- Escape key closes the workspace as cancel (built in, `escHandler`).
- `close()` is idempotent; Apply/Cancel buttons call `close(true/false)` → callbacks.
- While a workspace is open, `App.utils.isMainWorkspaceActive()` is false: global copy/paste are ignored.
- Selection is not applied automatically (unified mode); read `App.state.selection` yourself if needed.

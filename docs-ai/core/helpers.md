# Helpers inventory (search here before writing new code)

## App.utils (app.ts)
- `getActive()` — active `Layer` or undefined. `layerIs(l, 'editable'|'filterable'|'transformable')` — LayerDef trait check.
- `getPos(e)` — client point of a pointer / mouse event → document (canvas) coords, zoom-aware. `toLocal(l, v, 'x'|'y')` — canvas coords → layer pixel coords.
- `isMainWorkspaceActive()` — false if popup/fullscreen open or input focused. `centerView()` — document center to workspace center (init, open, close).
- `isEmpty(canvas)`, `prepCtx(ctx, settings)` (fg color, stroke, font), `hexToRgb`, `rgbToHex`, `colorsMatch(...rgba1, ...rgba2, tol)`.
- `App.utils.performFloodFill` — assigned as side effect by tools/bucket.ts (used by macro API); in TS import `performFloodFill` from `~/tools/bucket` instead.

## Tool helpers (tools/*.ts)
- `BaseBrushTool`, `createBrushCanvas(size, hardness, color?)`, `interpolateDabs`, `drawBrushCircle`, `drawActiveBrushCircle(size)` (tools/tools.ts) → tools/ARCH.md.
- `performFloodFill(layer, x, y, opts)` (tools/bucket.ts) — fill or, with `isSelection: true`, returns mask canvas (magic wand).
- `cropAll(x,y,w,h)`, `cropCanvas(x,y,w,h)`, `cropActiveLayer(x,y,w,h)` (tools/crop.ts) → tools/ARCH.md.
- `LineTool.drawLineWithCaps` (tools/shapes.ts) — line with arrow/round caps.
- `Layers.clone(l, props?)` (own canvas, willReadFrequently; duplicates, drafts, history), `Layers.copyCanvas(c)`, `Layers.newCanvas(w, h)` + `Layers.setCanvas(l, c)` (new layer pixel buffer, layers/ARCH.md) (core/layers.ts).
- `Layers.renderMerged(layers, W, H, {bgColor, forExport})` (core/layers.ts) — flatten layers into a new canvas (exports, merge).

## Lib.canvas (libs/canvas.ts)
- `create(w,h)` → `{canvas, ctx}`, `clone(c)`, `getIntersection(layer, W, H)`, `getContentBoundingBox(c, alphaThreshold)`.
- `drawSelectionMasked(layer, App.state.selection, ctx => ...)` — draw on a layer clipped by the selection mask.
- `drawHandle`, `drawSliderTrack`, `setupDynamicResolution` — overlay/handle drawing for interactive UIs.
- Layer and selection mask canvases use `getContext('2d', { willReadFrequently: true })` (`Layers.newCanvas`); `Lib.canvas.create` does not (scratch canvases only).

## Lib.image (libs/image.ts)
- Color: `toGrayscale` (→ Float32 0..1), `rgbToLab`, `convertRgbToLab`, `rgbToHsv`, `hsvToRgb`, `histogram`.
- Channels/arrays: `extractChannel`, `writeChannel`, `padTo2D`, `convolve1d`, `boxFilter`, `gaussianBlur`, `getGaussianKernel`, `guidedFilterGrayscale`, `featherMask`.
- `boxFilter(data, w, h, r, boundary)` — O(1) per pixel box mean. `'clamp'` (default) repeats edge pixels (edge bias); `'valid'` averages only pixels inside the image (filters/blur/guided.ts); local statistics near the border need `'valid'` or they show false edge peaks.
- Sampling/warp: `sampleNearest`, `sampleBilinear`, `sampleBicubic`, `sampleLanczos3`, `deform` (types `InterpolationType`, `BoundaryMode`).

## Other libs (Lib.*)
- `Lib.kernel` — `gaussian`, `motion`, `disk`, `distance`, `pointLineDist`.
- `Lib.fft` — `fft2d/ifft2d`, `fft1d/ifft1d`, `dct1d/idct1d/dct2d/idct2d`, `shift/unshift`, `prepareKernel`, `multiply`, `magnitude`, `logMagnitude`, any size (Bluestein for non power of 2).
- `Lib.wavelet` — `wavedec2`, `dwtStep`.
- `Lib.textLayout` (libs/text-layout.ts) — `layoutLines(text, maxWidth|null, measure)` → `{text,width}[]`: split by `\n`, greedy word wrap, too-long words broken by chars; measure injected (canvas in app, fake in tests/text-layout-tests.ts).
- `Lib.quantize` — `medianCut(rgba, maxColors, alphaThreshold=128)` → `[r,g,b][]` (exact colors if they fit), `nearest(palette, r, g, b)`.
- `Lib.linalg` — dense `Matrix` ops, `qr`, `svd`, `randomizedSvd`, `eigen*`, `lu`, `cholesky`, `ldlt`, `solve*`, `solveCG`, `pinv`, `inverse`; `SparseMatrix`.
- `Lib.mesh` — `delaunay`, `createGridMesh`, `warpMesh`, `drawTriangleSoftware/Hardware`, `solveAffineTransform`, `isPointInPolygon`. `ThinPlateSpline` is a separate export of `~/libs/mesh` (not on `Lib.mesh`, unused).
- `Lib.plot` — `palettes`, `getColor`, `renderMatrix` (heatmaps), `drawPalettePreview`; `UI.createPaletteSelectRow` pairs with it. `PALETTES` and type `PaletteName` are imported from `~/libs/plot`.
- `Lib.gif` — `Writer` (GIF encoder) used by formats/gif.ts.
- `Lib.random` (libs/random.ts) — `seeded(seed)` → `() => [0, 1)` (mulberry32, same seed = same sequence), `randomSeed()` (0..65535, new dialog seeds), `toSeed(raw)`; the only randomness filters use (filters/ARCH.md, Rules); tests/random-tests.ts locks the sequence (recorded seeds must keep their pixels).

## Filter-family helpers
- `INPAINT_ALGORITHMS` (filters/gen/inpaint/inpaint.ts; methods are reached only through it) — shared by the Inpaint filter AND `HealingTool` (tools/healing.ts); changing params affects both. The healing brush defaults to `exemplar_fill`.
- `computeFeatheredMask` (filters/gen/inpaint/utils.ts).
- `ExemplarFill.fill(rgba, w, h, hole, opts)` (filters/gen/inpaint/exemplar-fill.ts) — pure, deterministic exemplar inpainting (method "Exemplar Fill"), unit-tested in tests/exemplar-fill-tests.ts; the file header names the paper it follows and its own additions (coarse-to-fine levels as a layout draft, color offset, refinement votes = Seam Smoothing).
- Text in pixels without canvas (allowed in `process`): `drawNumber` with 3x5 digit glyphs, and `drawRing`, local in filters/analyze/spot-detector.ts; move to `libs/` when a second filter needs them.
- Filter dialog value caching: store heavy results on `values._cache` with a key (see filters/test-ui.ts) → filters/ARCH.md.

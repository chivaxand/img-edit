# File formats (import / export)

## Files
- `formats/registry.ts` — `Formats` registry: `register(def)`, `openFiles(files)` (Open dialog + drop → `App.actions.handleFiles`), `findImporter` (signature `sniff` first, then extension), `applyImport(doc, fileName, formatId)`, `download(bytes, name, mime)`, `baseName(fallback)`.
- `FileFormatDef` — `id`, `name`, `extensions` (['.ico']), optional `sniff(bytes)`, `import(bytes, fileName) → Promise<ImportedDoc>`, `export: { label, order, open }` → command `export.<id>` (File menu item, palette; enabled with layers; orders 10-19; Open 1, Close 2, Base64 14 are app commands in actions/commands.ts).
- `formats/index.ts` (hand-written) imports every format file; import = registration.
- Formats: `png.ts` (export = `App.actions.download`), `jpeg.ts` `JpegExport`, `svg.ts` `SvgExport`, `gif.ts` `GifExport` (layer = frame), `ico.ts` `IcoFormat` (import + export). PNG/JPEG/WebP/GIF import = browser decoding fallback (`decodeWithBrowser`, single layer).

## Layering rule
- Codec = pure TS, no DOM/App, bytes ↔ structs/RGBA (`formats/ico-codec.ts`) → unit tests with fixtures (testing/ARCH.md).
- Format def/adapter = codec ↔ layers/canvas + dialog (`formats/ico.ts`). Canvas-only steps (PNG encode/decode) live here.
- Shared pixel math → libs (`Lib.quantize` median cut palette).

## Import (Formats.applyImport)
- One undo step `Open <file>`. Document with a single empty layer → replaced: canvas resized, `App.state.docMeta = {format, fileName}`, `App.state.filename` (export default name). Otherwise layers are added on top, document size kept.
- `ImportedLayer` → raster layer with `x/y`, `visible`, `meta` (format data). `layer.meta` is copied by reference in history → replace it, never mutate.
- Errors → `alert('Cannot open <file>: ...')`.

## Export
- Pattern (jpeg.ts): singleton with `settings`, `open()` builds the dialog into `App.popup`, Export → `generate()` → download → `App.record('exportXxx', ...)`. New formats download with `Formats.download` + `Formats.baseName` (ico.ts); jpeg/svg/gif build their own `<a download>`.
- Flattened export: JPEG/SVG/ICO-flatten use `Layers.renderMerged(..., {forExport: true})` (visible layers only); PNG/Base64 use `App.render({forExport: true})` + the main canvas (actions/core.ts).
- Macro API (actions/macro-runner.ts): `exportPNG`, `exportJPEG`, `exportGIF`, `exportSVG`, `exportICO(sizes)` (flatten), `exportICOLayers()` (layers mode, default specs). GIF frames match layers by `id`.

## ICO (formats/ico.ts + ico-codec.ts)
- Import: each directory entry → layer named `64×64 · 4-bit (16) · BMP` (count = stored palette entries) / `256×256 · 32-bit · PNG`, all at 0,0, canvas = largest; only the largest (ties → higher depth) visible. `layer.meta.ico`: raw entry, payload bytes, `padBefore`, file `type`/`trailing`, size, bpp, kind, DIB header, palette, `hash` (hashRgba of canvas read-back).
- Export dialog: mode "Layers as icon images" (default if any layer recognized) or "Generate sizes from image" (flattened image). Layers mode: all layers top → bottom incl. hidden; per row include, size (square sizes + the layer's own, non-square allowed), depth (32/24/8/4/1), BMP/PNG.
- Row default (`defaultSpec`): `meta.ico` with matching canvas size → recognized; else name `WxH [N-bit] [png|bmp]` with W x H = layer canvas size (≤ 256, non-square ok) → recognized; else unchecked until the user picks (intended).
- Encoding (`encodeLayer`): same spec + same hash → original bytes (byte-identical round trip, verified in a headless browser with test-data/ico/*); else PNG via canvas or DIB via `encodeDib` (indexed: original palette if all opaque colors fit, else median cut).
- Codec facts: DIB 1/4/8/24/32-bit, BI_RGB only, any size incl. non-square; AND mask = transparency for <32-bit and legacy 32-bit without alpha.
- Byte-identical re-encode (only while the original palette is kept): `decodeDib().hints` (`maskIndex` under transparent pixels, 32-bit `andThreshold`, `noAlpha`) are passed back to `encodeDib`; `sizeImage`/`clrUsed` conventions kept from the original header; payload padding and trailing bytes kept. Out-of-order payload offsets lose gaps.
- Canvas premultiplies alpha: semi-transparent RGB may change on read-back → hash is taken after read-back, unchanged layers still pass through.

## Add a format
1. Pure codec `formats/<fmt>-codec.ts` + fixture test if parsing is non-trivial.
2. `formats/<fmt>.ts`: `Formats.register({ id, name, extensions, sniff?, import?, export? })`; import it in `formats/index.ts`.
3. Lossless round trip → keep raw data in `layer.meta.<fmt>`, write it back when the layer hash and spec are unchanged.
4. Optional `exportXxx` in `ScriptApi` (core/script-api.ts) + `coreScriptAPI`. `tsc --noEmit`, `./test.sh --local`; UI → "UI not run" unless a headless browser check was done.

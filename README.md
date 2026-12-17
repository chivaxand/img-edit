# ImgEdit

A modular, high-performance, and zero-dependency web-based image editor. Built using vanilla TypeScript and the standard Canvas API, this application compiles down to a single self-contained HTML file (`index.html`) that is fully offline-capable.

## Key Features

- **Core Editing Tools:** Move, Pen (Drawing), Eraser, Zoom, and Crop tools.
- **Advanced Filtering Suite:** Standard pixel manipulation filters including Canny Edge Detection, Kuwahara, bilateral blurs, dithering, and custom convolutions.
- **Diagnostic Analyzers:** Digital forensics (JPEG/DCT histogram analysis, wavelet decomposition, spectral analysis), RGB 3D color cubes, focus maps, and surface normal generators.
- **Procedural Generators:** Procedural textures including Uniform/Gaussian White Noise, Blue Noise (Void-and-Cluster approximation), and Perlin Noise with native blending modes.
- **Layer & Selection Systems:** Support for moving, scaling, opacity tuning, blend modes, rasterization, and marching-ants selection boundaries.

## Architecture Guidelines

- `app.ts` represents the raw state skeleton and event bus definitions. It holds zero plugin imports.
- `src/main.ts` serves as the application bootstrap, loading core math libraries, importing modular plugins (tools, actions, filters, generators, diagnostics), and mounting the DOM.

For comprehensive architectural design principles, consult the documentation in `docs-ai/` (start with `docs-ai/MAIN.md`).

## Development Workflow

### 1. Local Development (Live-Reload)
No packages to install: Node 22.13+ runs the TypeScript sources directly (built-in type stripping). Ctrl+C stops everything.

```bash
# Barrel generator + type check (if tsc is installed) + dev server with live reload
./run.sh
```

- **Dev Server Address:** `http://127.0.0.1:8080/` (`index.html` loads `src/main.ts` as native modules, no bundle)
- **Same toolchain as CI** (TypeScript 6.0.3, esbuild bundle in `dist/bundle.js`, live-server): `./run.sh --docker`, same address

### 2. Manual Production Compilation
To bundle all assets into a single standalone HTML file locally:

```bash
# 1. Compile the JS bundle
esbuild src/main.ts --bundle --outfile=dist/bundle.js --minify

# 2. Run the merge script to inline the compiled JS/CSS into a single file
python merge.py
```
The resulting single-file application is generated as `_index.html`.
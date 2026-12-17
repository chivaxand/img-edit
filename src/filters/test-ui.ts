import { Filters, type FilterContext, type FilterDialog } from '~/core/filter-registry';
import { UI } from '~/ui/ui';
import { plot, type PaletteName } from '~/libs/plot';

interface TestUiValues {
    brightnessMultiplier: number;
    contrast: number;
    angle: number;
    tintColor: string;
    colorMap: PaletteName;
    drawPattern: 'none' | 'gradient' | 'noise';
    showAdvanced: boolean;
    gridValue1: number;
    gridValue2: number;
    activeTheme: string;
    extraPadding: number;
}

Filters.register('test-ui', {
    effects: { writes: 'pixels', selection: 'ignore' },
    name: 'UI Elements Test',
    mode: 'unified',
    menu: {
        path: 'Generate',
        label: 'UI Elements Test...',
        order: 0
    },
    dialogOptions: { width: '90%', maxWidth: '600px' }, // custom width (optional)

    apply(context: FilterContext) {
        const { layer, values } = context;
        const w = layer.canvas.width;
        const h = layer.canvas.height;
        const ctx = layer.ctx;
        const imgData = ctx.getImageData(0, 0, w, h);
        const pixels = imgData.data;
        const factor = values.brightnessMultiplier !== undefined ? values.brightnessMultiplier : 1.0;
        const contrast = values.contrast !== undefined ? values.contrast : 1.0;
        const tintColor = values.tintColor || '#ffffff';
        const drawPattern = values.drawPattern || 'none';
        const angle = values.angle !== undefined ? values.angle : 0;
        const palette = values.colorMap || 'grayscale';
        const color = parseHexColor(tintColor);
        const rad = (angle * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        // --- FILTER CACHING DEMONSTRATION ---
        // Heavy computations (e.g. SVD, FFT, convolution, distance maps, matrix transforms) can be stored on values._cache.
        // Changing light UI parameters (like color maps or contrast) reuses cached values without recalculating maps.
        const cacheKey = `${drawPattern}_${angle}_${w}_${h}`;
        let patternLut: Float32Array | null = null;

        if (drawPattern === 'gradient') {
            if (values._cache && values._cache.key === cacheKey) {
                patternLut = values._cache.patternLut;
            } else {
                patternLut = new Float32Array(w * h);
                for (let y = 0; y < h; y++) {
                    const ny = (y - h / 2) / h;
                    for (let x = 0; x < w; x++) {
                        const nx = (x - w / 2) / w;
                        patternLut[y * w + x] = nx * cos + ny * sin;
                    }
                }
                values._cache = { key: cacheKey, patternLut };
            }
        }

        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const pOff = y * w + x;
                const idx = pOff * 4;
                let r = pixels[idx];
                let g = pixels[idx + 1];
                let b = pixels[idx + 2];
                if (drawPattern === 'gradient' && patternLut) {
                    const dist = patternLut[pOff];
                    const norm = Math.max(0, Math.min(1, dist + 0.5));
                    const rgb = plot.getColor(norm, palette as PaletteName);
                    r = rgb[0];
                    g = rgb[1];
                    b = rgb[2];
                } else if (drawPattern === 'noise') {
                    const noiseVal = Math.random();
                    const rgb = plot.getColor(noiseVal, palette as PaletteName);
                    r = rgb[0];
                    g = rgb[1];
                    b = rgb[2];
                }
                r = (r - 128) * contrast + 128;
                g = (g - 128) * contrast + 128;
                b = (b - 128) * contrast + 128;
                pixels[idx]     = Math.max(0, Math.min(255, Math.round(r * factor * (color[0] / 255))));
                pixels[idx + 1] = Math.max(0, Math.min(255, Math.round(g * factor * (color[1] / 255))));
                pixels[idx + 2] = Math.max(0, Math.min(255, Math.round(b * factor * (color[2] / 255))));
                pixels[idx + 3] = 255;
            }
        }

        ctx.putImageData(imgData, 0, 0);
    },

    defaults: {
        brightnessMultiplier: 1.0,
        contrast: 1.0,
        angle: 45,
        tintColor: '#ffffff',
        colorMap: 'grayscale',
        drawPattern: 'none',
        showAdvanced: false,
        gridValue1: 10,
        gridValue2: 90,
        activeTheme: 'Dark Space',
        extraPadding: 5
    } as TestUiValues,

    // Standard rows come from `dlg.params` (bound to dlg.values); multi-sliders, layout builders, the canvas and the
    // split-row slider are custom elements placed among them
    ui(root: HTMLElement, dlg: FilterDialog<TestUiValues>) {
        // ----- Multi-Slider Demo Control (custom, values only logged) -----
        // Splittable handles initialized with standard numbers
        const toneBoundsControl = UI.createMultiSlider({
            label: 'Tone', min: 0, max: 255, step: 1,
            background: ['#3a1a1a', '#1a3a1a', '#1a1a3a'], // custom gradient stops
            handles: [
                { id: 'low', value: 64, color: '#ff5555', shape: 'triangle', label: 'Shadow', splittable: true },
                { id: 'high', value: [180, 190], color: '#55aaff', shape: 'triangle', label: 'Highlight', splittable: true }
            ],
            onInput: (values) => {
                // values.low and values.high are guaranteed to be [number, number]
                console.log('Tone bounds values:', values);
                const [lowMin, lowMax] = values.low as [number, number];
                console.log(`Shadow range: ${lowMin} - ${lowMax}`);
            }
        });

        // Standard non-splittable multi-slider
        const contrastControl = UI.createMultiSlider({
            label: 'Contrast', min: 0.0, max: 5.0, step: 0.1, precision: 1,
            background: '#1a1a1a',
            handles: [
                { id: 'mid', value: 1.5, color: '#00ffcc', shape: 'triangle' },
                { id: 'max', value: 3.8, color: '#ff00ff', shape: 'triangle' }
            ],
            onInput: (values) => {
                console.log('Contrast values:', values);
                const mid = values.mid as number;
                console.log(`Midpoint value: ${mid}`);
            }
        });

        // ----- Advanced container (shown by the checkbox through visibleIf) -----
        const advancedSection = UI.createStack('vertical', []);

        // Double column grid layout with bound number rows
        const grid = UI.createGrid(2, []);
        dlg.params(grid, [
            { key: 'gridValue1', type: 'number', label: 'Min X', min: 0, max: 100, parse: v => parseInt(v) || 0 },
            { key: 'gridValue2', type: 'number', label: 'Max X', min: 0, max: 100, parse: v => parseInt(v) || 0 }
        ]);
        advancedSection.appendChild(grid);

        dlg.params(advancedSection, [
            // Color selector
            { key: 'tintColor', type: 'color', label: 'RGB Color Tint' },
            // Theme dropdown
            { key: 'activeTheme', type: 'select', label: 'Editor Theme', options: [
                { value: 'Dark Space', text: 'Dark Space (Default)' },
                { value: 'Light Space', text: 'Light Space (High Contrast)' }
            ] }
        ]);

        // Split Row layout (Two opposing items aligned on same line): a custom slider writing dlg.values directly
        const leftLabel = UI.createNode('span', { textContent: 'Padding (px)', style: 'font-size: 11px;' });
        const extraPaddingSlider = UI.createSliderRow({
            label: null, min: 0, max: 50, step: 1, value: dlg.values.extraPadding,
            onInput: (v) => {
                dlg.values.extraPadding = parseInt(v);
                dlg.preview();
            }
        });
        const splitRow = UI.createSplitRow(leftLabel, extraPaddingSlider);
        advancedSection.appendChild(UI.createSection('Split row', splitRow));

        // ----- Basic Parameters Section (rows in their own block, as before) -----
        const basicGroup = UI.createNode('div');
        dlg.params(basicGroup, [
            { key: 'brightnessMultiplier', type: 'range', label: 'Brightness', min: 0.1, max: 2.0, step: 0.05 },
            { key: 'contrast', type: 'range', label: 'Contrast', min: 0.1, max: 3.0, step: 0.05 },
            { key: 'angle', type: 'angle', label: 'Pattern Angle', min: 0, max: 360, step: 1 }
        ]);

        // Custom canvas and action button demonstration section
        const testCanvasObj = UI.createCanvas({
            width: 200, height: 60, bg: 'grid',
            style: { border: '1px solid #555', borderRadius: '4px', margin: '5px auto', display: 'block' }
        });
        const ctx = testCanvasObj.ctx;
        if (ctx) {
            drawCanvasPlaceholderText(ctx);
        }
        const testBtn = UI.createButton({
            label: 'Generate Pattern',
            style: { width: '100%', marginTop: '5px' },
            onClick: () => {
                if (ctx) {
                    drawRandomHslStripes(ctx, 200, 60);
                }
            }
        });

        dlg.params(root, [
            { type: 'heading', label: 'Multi-Slider' },
            { type: 'hint', label: 'Click and drag handles to adjust. Alt+Click on a standard handle to split it (feather range).' },
            { type: 'custom', render: () => toneBoundsControl },
            { type: 'custom', render: () => contrastControl },

            { type: 'heading', label: 'Layout Builders Demonstration' },

            // ----- Selection-Driven Pattern Generator Section -----
            { key: 'drawPattern', type: 'radio', label: 'Generator Pattern', layout: 'column', options: [
                { value: 'none', text: 'Original Layer Image' },
                { value: 'gradient', text: 'Rotated Color Gradient' },
                { value: 'noise', text: 'Stochastic Color Noise' }
            ] },
            // Palette Selector (conditional visibility mapped to selection)
            { key: 'colorMap', type: 'palette', label: 'Spectrum Palette', visibleIf: v => v.drawPattern !== 'none' },

            // ----- Interactive Advanced Toggle Checkbox -----
            { key: 'showAdvanced', type: 'checkbox', label: 'Show Advanced Controls' },
            { type: 'custom', render: () => advancedSection, visibleIf: v => v.showAdvanced },

            { type: 'section', label: 'Section demo', params: [{ type: 'custom', render: () => basicGroup }] },

            // Expandable details section
            { type: 'group', label: 'Collapsible Calibration Information', collapsed: true, params: [
                { type: 'hint', label: 'These values calibrate parameters used strictly\ninside advanced image segmentation math paths.' }
            ] },

            { type: 'section', label: 'Canvas and Button Demo', params: [
                { type: 'custom', render: () => testCanvasObj.element },
                { type: 'custom', render: () => testBtn }
            ] }
        ]);
    }
});

// --- Helpers ---

function parseHexColor(hex: string): [number, number, number] {
    const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return match ? [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)] : [255, 255, 255];
}

function drawCanvasPlaceholderText(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = '#0f0';
    ctx.font = '12px monospace';
    ctx.fillText('Click button below', 35, 35);
}

function drawRandomHslStripes(ctx: CanvasRenderingContext2D, width: number, height: number) {
    ctx.clearRect(0, 0, width, height);
    for (let x = 0; x < width; x += 10) {
        ctx.fillStyle = `hsl(${(x + Math.random() * 50) % 360}, 80%, 50%)`;
        ctx.fillRect(x, 0, 8, height);
    }
}

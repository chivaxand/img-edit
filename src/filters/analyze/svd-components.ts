import { Filters, type FilterContext, type FilterDialog } from '~/core/filter-registry';
import { UI } from '~/ui/ui';
import { plot, type PaletteName } from '~/libs/plot';
import { linalg } from '~/libs/linalg';

interface SvdValues {
    kernelSize: number; stride: number; colorMode: string; displayMode: string; componentIndex: number;
    palette: PaletteName; outputType: string; invert: boolean;
}

Filters.register('svd-components', {
    name: 'SVD Analysis',
    mode: 'pixel',
    menu: {
        path: 'Analyze',
        label: 'SVD Analysis...',
        order: 4
    },

    defaults: {
        kernelSize: 5,                  // 3..15
        stride: 2,                      // 1..11
        colorMode: 'rgb',               // 'rgb' | 'grayscale'
        displayMode: 'rgb_components',   // 'rgb_components' | 'single_component'
        componentIndex: 0,              // 0..maxComponents
        palette: 'ironbow' as PaletteName,
        outputType: 'minmax',           // 'minmax', 'abs', '128shift', 'positive', 'negative'
        invert: false
    },

    ui(root: HTMLElement, dlg: FilterDialog<SvdValues>) {
        const maxComponents = 30;
        // The slider shows the component number (1-based), the value is its index (0-based)
        const componentRow = UI.createSliderRow({
            label: 'Component', min: 1, max: maxComponents, step: 1, value: dlg.values.componentIndex + 1,
            onInput: (v: string) => { dlg.values.componentIndex = parseInt(v, 10) - 1; dlg.preview(); }
        });
        const single = (v: SvdValues) => v.displayMode === 'single_component';

        dlg.params(root, [
            { type: 'custom', render: () => UI.createNode('div', { className: 'popup-hint', style: 'white-space: pre-wrap;' },
                'Computes local Singular Value Decomposition (SVD) over sliding patches. Visualizes spatial projections of dominant singular components.') },
            { key: 'colorMode', type: 'select', label: 'Color Mode', options: [
                { value: 'rgb', text: 'RGB' },
                { value: 'grayscale', text: 'Grayscale' }
            ] },
            { key: 'displayMode', type: 'select', label: 'Display Mode', options: [
                { value: 'rgb_components', text: 'First 3 Components (RGB)' },
                { value: 'single_component', text: 'Single Component' }
            ] },
            { type: 'custom', render: () => componentRow, visibleIf: single },
            { key: 'kernelSize', type: 'range', label: 'Kernel Size', min: 3, max: 11, step: 1, heavy: true },
            { key: 'stride', type: 'range', label: 'Stride', min: 1, max: 11, step: 1, heavy: true },
            { key: 'outputType', type: 'select', label: 'Output Mapping', options: [
                { value: 'minmax', text: 'Min-Max Range [0..1]' },
                { value: 'abs', text: 'Absolute Values (|X|)' },
                { value: '128shift', text: '128 Shift (Symmetric Zero)' },
                { value: 'positive', text: 'Only Positive Values (> 0)' },
                { value: 'negative', text: 'Only Negative Values (< 0)' }
            ] },
            { key: 'palette', type: 'palette', label: 'Color Palette', visibleIf: single },
            { key: 'invert', type: 'checkbox', label: 'Invert values' }
        ]);
    },

    process(data: Uint8ClampedArray, w: number, h: number, params: any) {
        const { kernelSize, stride, colorMode, displayMode, componentIndex, palette, outputType, invert } = params;
        const K = kernelSize || 5;
        const S = stride || 1;
        const len = w * h;

        const isRGB = colorMode === 'rgb';
        const channelsPerPixel = isRGB ? 3 : 1;
        const D = K * K * channelsPerPixel;

        // Precompute grayscale luminance buffer if needed
        let luma: Float32Array | null = null;
        if (!isRGB) {
            luma = new Float32Array(len);
            for (let i = 0; i < len; i++) {
                const idx = i * 4;
                luma[i] = data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
            }
        }

        const rLeft = Math.floor((K - 1) / 2);
        const rRight = K - 1 - rLeft;

        const cacheKey = `${K}_${S}_${colorMode}_${w}_${h}`;
        const projKey = `${cacheKey}_${displayMode}_${componentIndex}`;

        let vectors: number[][];
        let rawValues: Float32Array;

        if (params._cache && params._cache.cacheKey === cacheKey) {
            vectors = params._cache.vectors;
            luma = params._cache.luma;
        } else {
            // Compute D x D Gram Matrix C = A^T * A
            const C: number[][] = Array.from({ length: D }, () => new Array(D).fill(0));
            const patch = new Float32Array(D);

            for (let y = 0; y < h; y += S) {
                for (let x = 0; x < w; x += S) {
                    let pIdx = 0;
                    for (let dy = -rLeft; dy <= rRight; dy++) {
                        const py = Math.min(h - 1, Math.max(0, y + dy));
                        const rowOff = py * w;
                        for (let dx = -rLeft; dx <= rRight; dx++) {
                            const px = Math.min(w - 1, Math.max(0, x + dx));
                            const pixOff = rowOff + px;
                            if (isRGB) {
                                const idx = pixOff * 4;
                                patch[pIdx++] = data[idx];
                                patch[pIdx++] = data[idx + 1];
                                patch[pIdx++] = data[idx + 2];
                            } else {
                                patch[pIdx++] = luma![pixOff];
                            }
                        }
                    }

                    for (let i = 0; i < D; i++) {
                        const pi = patch[i];
                        if (pi === 0) continue;
                        const rowC = C[i];
                        for (let j = i; j < D; j++) {
                            rowC[j] += pi * patch[j];
                        }
                    }
                }
            }

            // Fill lower triangle of C
            for (let i = 0; i < D; i++) {
                for (let j = 0; j < i; j++) {
                    C[i][j] = C[j][i];
                }
            }

            // Eigen decomposition of C yields right singular vectors V
            vectors = linalg.eigenSymmetric(C).vectors;
        }

        const isRGBMode = displayMode === 'rgb_components';
        const numComponentsNeeded = isRGBMode ? Math.min(3, D) : 1;
        const targetCompIdx = isRGBMode ? 0 : Math.min(componentIndex, D - 1);

        if (params._cache && params._cache.projKey === projKey) {
            rawValues = params._cache.rawValues;
        } else {
            rawValues = isRGBMode ? new Float32Array(len * 3) : new Float32Array(len);
            const patch = new Float32Array(D);

            // Flatten target eigenvector columns into 1D Float32Arrays for fast inlined dot products
            const compVecs: Float32Array[] = [];
            if (isRGBMode) {
                for (let c = 0; c < numComponentsNeeded; c++) {
                    const vec = new Float32Array(D);
                    for (let d = 0; d < D; d++) vec[d] = vectors[d][c];
                    compVecs.push(vec);
                }
            } else {
                const vec = new Float32Array(D);
                for (let d = 0; d < D; d++) vec[d] = vectors[d][targetCompIdx];
                compVecs.push(vec);
            }

            // Calculate spatial component projections for each pixel patch
            for (let y = 0; y < h; y += S) {
                for (let x = 0; x < w; x += S) {
                    let pIdx = 0;
                    for (let dy = -rLeft; dy <= rRight; dy++) {
                        const py = Math.min(h - 1, Math.max(0, y + dy));
                        const rowOff = py * w;
                        for (let dx = -rLeft; dx <= rRight; dx++) {
                            const px = Math.min(w - 1, Math.max(0, x + dx));
                            const pixOff = rowOff + px;
                            if (isRGB) {
                                const idx = pixOff * 4;
                                patch[pIdx++] = data[idx];
                                patch[pIdx++] = data[idx + 1];
                                patch[pIdx++] = data[idx + 2];
                            } else {
                                patch[pIdx++] = luma![pixOff];
                            }
                        }
                    }

                    const yMax = Math.min(h, y + S);
                    const xMax = Math.min(w, x + S);

                    if (isRGBMode) {
                        const scores = [0, 0, 0];
                        for (let c = 0; c < numComponentsNeeded; c++) {
                            let dot = 0;
                            const vec = compVecs[c];
                            for (let d = 0; d < D; d++) {
                                dot += patch[d] * vec[d];
                            }
                            scores[c] = dot;
                        }

                        for (let sy = y; sy < yMax; sy++) {
                            const rowOff = sy * w;
                            for (let sx = x; sx < xMax; sx++) {
                                const idx = (rowOff + sx) * 3;
                                rawValues[idx] = scores[0];
                                rawValues[idx + 1] = scores[1];
                                rawValues[idx + 2] = scores[2];
                            }
                        }
                    } else {
                        let dot = 0;
                        const vec = compVecs[0];
                        for (let d = 0; d < D; d++) {
                            dot += patch[d] * vec[d];
                        }

                        for (let sy = y; sy < yMax; sy++) {
                            const rowOff = sy * w;
                            for (let sx = x; sx < xMax; sx++) {
                                rawValues[rowOff + sx] = dot;
                            }
                        }
                    }
                }
            }
        }

        params._cache = { cacheKey, projKey, vectors, luma, rawValues };

        // Apply normalization and output rendering
        if (isRGBMode) {
            const mapped = [new Float32Array(len), new Float32Array(len), new Float32Array(len)];
            for (let ch = 0; ch < 3; ch++) {
                normalizeArray(rawValues, len, ch, 3, outputType, mapped[ch]);
                if (invert) {
                    for (let i = 0; i < len; i++) {
                        mapped[ch][i] = 1.0 - mapped[ch][i];
                    }
                }
            }

            for (let i = 0; i < len; i++) {
                const idx = i * 4;
                data[idx]     = Math.round(mapped[0][i] * 255);
                data[idx + 1] = Math.round(mapped[1][i] * 255);
                data[idx + 2] = Math.round(mapped[2][i] * 255);
                data[idx + 3] = 255;
            }
        } else {
            const mappedValues = new Float32Array(len);
            normalizeArray(rawValues, len, 0, 1, outputType, mappedValues);

            if (invert) {
                for (let i = 0; i < len; i++) {
                    mappedValues[i] = 1.0 - mappedValues[i];
                }
            }

            const targetPalette = palette as PaletteName;
            for (let i = 0; i < len; i++) {
                const rgb = plot.getColor(mappedValues[i], targetPalette);
                const idx = i * 4;
                data[idx]     = rgb[0];
                data[idx + 1] = rgb[1];
                data[idx + 2] = rgb[2];
                data[idx + 3] = 255;
            }
        }
    }
});

function normalizeArray(
    src: Float32Array,
    len: number,
    channelOffset: number,
    stride: number,
    type: string,
    dst: Float32Array
) {
    if (type === '128shift') {
        let maxAbs = 0;
        for (let i = 0; i < len; i++) {
            const absVal = Math.abs(src[i * stride + channelOffset]);
            if (absVal > maxAbs) maxAbs = absVal;
        }
        const scale = maxAbs > 1e-9 ? 0.5 / maxAbs : 0;
        for (let i = 0; i < len; i++) {
            dst[i] = src[i * stride + channelOffset] * scale + 0.5;
        }
    } else if (type === 'abs') {
        let maxVal = 0;
        for (let i = 0; i < len; i++) {
            const val = Math.abs(src[i * stride + channelOffset]);
            dst[i] = val;
            if (val > maxVal) maxVal = val;
        }
        const scale = maxVal > 1e-9 ? 1.0 / maxVal : 0;
        for (let i = 0; i < len; i++) dst[i] *= scale;
    } else if (type === 'positive') {
        let maxVal = 0;
        for (let i = 0; i < len; i++) {
            const val = Math.max(0, src[i * stride + channelOffset]);
            dst[i] = val;
            if (val > maxVal) maxVal = val;
        }
        const scale = maxVal > 1e-9 ? 1.0 / maxVal : 0;
        for (let i = 0; i < len; i++) dst[i] *= scale;
    } else if (type === 'negative') {
        let maxVal = 0;
        for (let i = 0; i < len; i++) {
            const val = Math.max(0, -src[i * stride + channelOffset]);
            dst[i] = val;
            if (val > maxVal) maxVal = val;
        }
        const scale = maxVal > 1e-9 ? 1.0 / maxVal : 0;
        for (let i = 0; i < len; i++) dst[i] *= scale;
    } else { // 'minmax'
        let minVal = Infinity;
        let maxVal = -Infinity;
        for (let i = 0; i < len; i++) {
            const val = src[i * stride + channelOffset];
            if (val < minVal) minVal = val;
            if (val > maxVal) maxVal = val;
        }
        const span = maxVal - minVal;
        const scale = span > 1e-9 ? 1.0 / span : 0;
        for (let i = 0; i < len; i++) {
            dst[i] = span > 1e-9 ? (src[i * stride + channelOffset] - minVal) * scale : 0.5;
        }
    }
}

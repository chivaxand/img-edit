import { Filters, type FilterContext } from '~/core/filter-registry';

Filters.register('distance-fill', {
    effects: { writes: 'pixels', selection: 'required' },
    name: 'Distance Fill',
    mode: 'unified',
    menu: {
        path: 'Generate',
        label: 'Distance Fill...',
        order: 10
    },

    apply(context: FilterContext) {
        const { layer, values, selection } = context;
        if (!selection.active || !selection.mask) {
            alert('Please select an area first.');
            return;
        }

        const w = layer.canvas.width;
        const h = layer.canvas.height;
        const maskData = selection.mask.getContext('2d')!.getImageData(0, 0, w, h).data;
        const targetData = layer.ctx.getImageData(0, 0, w, h);
        const pixels = targetData.data;

        // 1. Initialize Distance Grid (Infinity for background, 0 for selection borders)
        const size = w * h;
        const dist = new Float32Array(size);
        const maxDistValue = 1e9;
        dist.fill(maxDistValue);

        // A pixel is on the border if it's selected and adjacent to a non-selected pixel (or image bounds)
        const isSelected = (x: number, y: number): boolean => {
            if (x < 0 || x >= w || y < 0 || y >= h) return false;
            return maskData[(y * w + x) * 4 + 3] > 128;
        };

        for (let y = 0; y < h; y++) {
            const yOffset = y * w;
            for (let x = 0; x < w; x++) {
                const u = yOffset + x;
                if (isSelected(x, y)) {
                    const isBorder = !isSelected(x - 1, y) || !isSelected(x + 1, y) || 
                                     !isSelected(x, y - 1) || !isSelected(x, y + 1);
                    if (isBorder) {
                        dist[u] = 0;
                    }
                }
            }
        }

        // 2. Perform Chamfer Distance Transform (2-pass linear scan)
        // Pass 1: Top-Left to Bottom-Right
        for (let y = 0; y < h; y++) {
            const yOffset = y * w;
            for (let x = 0; x < w; x++) {
                const u = yOffset + x;
                if (!isSelected(x, y)) continue;

                let d = dist[u];
                if (x > 0) d = Math.min(d, dist[u - 1] + 1); // Left
                if (y > 0) d = Math.min(d, dist[u - w] + 1); // Top
                if (x > 0 && y > 0) d = Math.min(d, dist[u - w - 1] + 1.414); // Top-Left
                if (x < w - 1 && y > 0) d = Math.min(d, dist[u - w + 1] + 1.414); // Top-Right
                dist[u] = d;
            }
        }

        // Pass 2: Bottom-Right to Top-Left
        for (let y = h - 1; y >= 0; y--) {
            const yOffset = y * w;
            for (let x = w - 1; x >= 0; x--) {
                const u = yOffset + x;
                if (!isSelected(x, y)) continue;

                let d = dist[u];
                if (x < w - 1) d = Math.min(d, dist[u + 1] + 1); // Right
                if (y < h - 1) d = Math.min(d, dist[u + w] + 1); // Bottom
                if (x > 0 && y < h - 1) d = Math.min(d, dist[u + w - 1] + 1.414); // Bottom-Left
                if (x < w - 1 && y < h - 1) d = Math.min(d, dist[u + w + 1] + 1.414); // Bottom-Right
                dist[u] = d;
            }
        }

        // 3. Find maximum distance inside selection to normalize values
        let maxD = 0.01;
        for (let i = 0; i < size; i++) {
            if (dist[i] < maxDistValue && dist[i] > maxD) {
                maxD = dist[i];
            }
        }

        // Convert hex colors to rgb
        const parseHex = (hex: string) => {
            const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
            return match ? [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)] : [0, 0, 0];
        };

        const colorStart = parseHex(values.colorStart);
        const colorEnd = parseHex(values.colorEnd);

        // 4. Draw normalized distance values as gradient colors
        for (let y = 0; y < h; y++) {
            const yOffset = y * w;
            for (let x = 0; x < w; x++) {
                const u = yOffset + x;
                if (isSelected(x, y)) {
                    const idx = u * 4;
                    const d = dist[u];
                    const norm = Math.min(1.0, d / (values.range === 'max' ? maxD : values.customMax));

                    // Linear interpolation between colors
                    pixels[idx]     = Math.round(colorStart[0] * (1 - norm) + colorEnd[0] * norm);
                    pixels[idx + 1] = Math.round(colorStart[1] * (1 - norm) + colorEnd[1] * norm);
                    pixels[idx + 2] = Math.round(colorStart[2] * (1 - norm) + colorEnd[2] * norm);
                    pixels[idx + 3] = 255;
                }
            }
        }

        layer.ctx.putImageData(targetData, 0, 0);
    },

    defaults: { colorStart: '#007acc', colorEnd: '#ffeb3b', range: 'max', customMax: 30 },

    params: [
        { key: 'colorStart', type: 'color', label: 'Border Color' },
        { key: 'colorEnd', type: 'color', label: 'Center Color' },
        { key: 'range', type: 'radio', label: 'Normalization', options: [
            { value: 'max', text: 'Fit to deepest point' },
            { value: 'custom', text: 'Fixed radius' }
        ] },
        { key: 'customMax', type: 'range', label: 'Radius (px)', min: 2, max: 200, step: 1, visibleIf: v => v.range === 'custom' }
    ]
});

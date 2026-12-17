import { Filters } from '~/core/filter-registry';

const l1 = (v: any) => v.l1Enabled;
const l2 = (v: any) => v.l2Enabled;

Filters.register('grid', {
    name: 'Generate Grid',
    mode: 'pixel',
    menu: {
        path: 'Generate',
        label: 'Grid...',
        order: 5
    },

    defaults: {
        offsetX: 0,
        offsetY: 0,
        blend: 'mix',
        opacity: 100,

        l1Enabled: true,
        l1W: 16,
        l1H: 16,
        l1LineWidth: 1,
        l1Color: '#999999',
        l1Opacity: 100,

        l2Enabled: false,
        l2W: 64,
        l2H: 64,
        l2LineWidth: 1,
        l2Color: '#eeeeee',
        l2Opacity: 100
    },
    params: [
        // --- Level 1 Settings ---
        { type: 'heading', label: 'Level 1 Grid' },
        { key: 'l1Enabled', type: 'checkbox', label: 'Enable Level 1' },
        { key: 'l1W', type: 'range', label: 'Cell Width (W)', min: 2, max: 500, visibleIf: l1 },
        { key: 'l1H', type: 'range', label: 'Cell Height (H)', min: 2, max: 500, visibleIf: l1 },
        { key: 'l1LineWidth', type: 'range', label: 'Line Width', min: 1, max: 20, visibleIf: l1 },
        { key: 'l1Color', type: 'color', label: 'Color', visibleIf: l1 },
        { key: 'l1Opacity', type: 'range', label: 'Opacity', min: 0, max: 100, visibleIf: l1 },

        // --- Level 2 Settings ---
        { type: 'heading', label: 'Level 2 Grid' },
        { key: 'l2Enabled', type: 'checkbox', label: 'Enable Level 2' },
        { key: 'l2W', type: 'range', label: 'Cell Width (W)', min: 2, max: 500, visibleIf: l2 },
        { key: 'l2H', type: 'range', label: 'Cell Height (H)', min: 2, max: 500, visibleIf: l2 },
        { key: 'l2LineWidth', type: 'range', label: 'Line Width', min: 1, max: 20, visibleIf: l2 },
        { key: 'l2Color', type: 'color', label: 'Color', visibleIf: l2 },
        { key: 'l2Opacity', type: 'range', label: 'Opacity', min: 0, max: 100, visibleIf: l2 },

        // --- Global Settings ---
        { type: 'heading', label: 'Global Settings' },
        { key: 'offsetX', type: 'range', label: 'Offset X', min: 0, max: 500 },
        { key: 'offsetY', type: 'range', label: 'Offset Y', min: 0, max: 500 },
        { key: 'blend', type: 'select', label: 'Blend Mode', options: [
            { value: 'mix', text: 'Mix (Normal)' },
            { value: 'replace', text: 'Replace (Generator)' },
            { value: 'overlay', text: 'Overlay' },
            { value: 'multiply', text: 'Multiply' },
            { value: 'add', text: 'Add (Linear Dodge)' }
        ] },
        { key: 'opacity', type: 'range', label: 'Opacity', min: 0, max: 100 }
    ],

    process(this: any, data: Uint8ClampedArray, w: number, h: number, params: any) {
        const {
            offsetX,
            offsetY,
            blend,
            opacity,
            l1Enabled,
            l1W,
            l1H,
            l1LineWidth,
            l1Color,
            l1Opacity,
            l2Enabled,
            l2W,
            l2H,
            l2LineWidth,
            l2Color,
            l2Opacity
        } = params;

        // Decodes a standard hex string to rgb components
        const parseHex = (hex: string) => {
            if (!hex) return { r: 0, g: 0, b: 0 };
            const clean = hex.replace('#', '');
            const num = parseInt(clean, 16);
            return {
                r: (num >> 16) & 255,
                g: (num >> 8) & 255,
                b: num & 255
            };
        };

        const l1Col = parseHex(l1Color);
        const l1A = l1Opacity / 100;
        const l2Col = parseHex(l2Color);
        const l2A = l2Opacity / 100;

        let x = 0;
        let y = 0;
        const globalAlpha = opacity / 100;

        for (let i = 0; i < data.length; i += 4) {
            let drawGrid = false;
            let gridR = 0;
            let gridG = 0;
            let gridB = 0;
            let gridA = 0;

            if (l1Enabled) {
                const cx = x - offsetX;
                const cy = y - offsetY;
                const modX = ((cx % l1W) + l1W) % l1W;
                const modY = ((cy % l1H) + l1H) % l1H;

                if (modX < l1LineWidth || modY < l1LineWidth) {
                    drawGrid = true;
                    gridR = l1Col.r;
                    gridG = l1Col.g;
                    gridB = l1Col.b;
                    gridA = l1A;
                }
            }

            if (l2Enabled) {
                const cx = x - offsetX;
                const cy = y - offsetY;
                const modX = ((cx % l2W) + l2W) % l2W;
                const modY = ((cy % l2H) + l2H) % l2H;

                if (modX < l2LineWidth || modY < l2LineWidth) {
                    if (drawGrid) {
                        const a1 = gridA;
                        const a2 = l2A;
                        const outA = a2 + a1 * (1 - a2);
                        if (outA > 0) {
                            gridR = Math.round((l2Col.r * a2 + gridR * a1 * (1 - a2)) / outA);
                            gridG = Math.round((l2Col.g * a2 + gridG * a1 * (1 - a2)) / outA);
                            gridB = Math.round((l2Col.b * a2 + gridB * a1 * (1 - a2)) / outA);
                        }
                        gridA = outA;
                    } else {
                        drawGrid = true;
                        gridR = l2Col.r;
                        gridG = l2Col.g;
                        gridB = l2Col.b;
                        gridA = l2A;
                    }
                }
            }

            const finalAlpha = gridA * globalAlpha;

            if (drawGrid) {
                const bgR = data[i];
                const bgG = data[i + 1];
                const bgB = data[i + 2];

                if (blend === 'replace') {
                    data[i] = gridR;
                    data[i + 1] = gridG;
                    data[i + 2] = gridB;
                    data[i + 3] = Math.round(finalAlpha * 255);
                } else {
                    let fgR = gridR;
                    let fgG = gridG;
                    let fgB = gridB;

                    if (blend === 'add') {
                        fgR = Math.min(255, bgR + gridR);
                        fgG = Math.min(255, bgG + gridG);
                        fgB = Math.min(255, bgB + gridB);
                    } else if (blend === 'multiply') {
                        fgR = (bgR * gridR) / 255;
                        fgG = (bgG * gridG) / 255;
                        fgB = (bgB * gridB) / 255;
                    } else if (blend === 'overlay') {
                        const overlayChan = (bg: number, fg: number) => {
                            return bg < 128
                                ? (2 * bg * fg / 255)
                                : (255 - 2 * (255 - bg) * (255 - fg) / 255);
                        };
                        fgR = overlayChan(bgR, gridR);
                        fgG = overlayChan(bgG, gridG);
                        fgB = overlayChan(bgB, gridB);
                    }

                    data[i] = Math.round(bgR * (1 - finalAlpha) + fgR * finalAlpha);
                    data[i + 1] = Math.round(bgG * (1 - finalAlpha) + fgG * finalAlpha);
                    data[i + 2] = Math.round(bgB * (1 - finalAlpha) + fgB * finalAlpha);
                }
            } else {
                if (blend === 'replace') {
                    data[i] = 0;
                    data[i + 1] = 0;
                    data[i + 2] = 0;
                    data[i + 3] = 0;
                }
            }

            x++;
            if (x >= w) {
                x = 0;
                y++;
            }
        }
    }
});

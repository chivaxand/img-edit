import { App } from '~/app';
import { Filters, type FilterDialog } from '~/core/filter-registry';
import { UI } from '~/ui/ui';

interface ChromaKeyValues {
    method: 'hsl' | 'rgb';
    color: string;
    tolH: number; tolS: number; tolL: number;
    tolRgb: number;          // 0-100
    smoothness: number; spill: number; edge: number;
    clipB: number; clipW: number;
    showMask: boolean;
}

Filters.register('chromakey', {
    name: 'Chroma Key (Remove BG)',
    mode: 'pixel',
    menu: {
        path: 'Filter/Segmentation',
        label: 'Chroma Key...',
        order: 4
    },

    // Helper: RGB (0-255) to HSL (0-1)
    rgbToHsl(r: number, g: number, b: number) {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h: number = 0, s: number = 0, l = (max + min) / 2;

        if (max === min) {
            h = s = 0; 
        } else {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            switch (max) {
                case r: h = (g - b) / d + (g < b ? 6 : 0); break;
                case g: h = (b - r) / d + 2; break;
                case b: h = (r - g) / d + 4; break;
            }
            h /= 6;
        }
        return { h, s, l };
    },

    defaults: {
        method: 'hsl', // hsl or rgb
        color: '#00ff00',
        tolH: 80, tolS: 70, tolL: 90,
        tolRgb: 20, // 0-100
        smoothness: 10, spill: 10, edge: 60,
        clipB: 0, clipW: 100,
        showMask: false
    },

    ui(container: HTMLElement, dlg: FilterDialog<ChromaKeyValues>) {
        // Preview Canvas (Eye Dropper)
        const { element: cvs, ctx } = UI.createCanvas({
            source: dlg.layer.canvas,
            bg: 'grid',
            on: { click: (e: Event) => pickThumb(e as MouseEvent) }
        });
        
        container.appendChild(cvs);
        container.appendChild(UI.createNode('div', { className: 'popup-hint', style: 'text-align:center' }, 'Click image above to pick Key Color.'));

        const hexOf = (p: ArrayLike<number>) => App.utils.rgbToHex(p[0], p[1], p[2]);
        // The thumbnail can be shown smaller than its pixels (narrow dialog): map the click by the shown size
        const pickThumb = (e: MouseEvent) => {
            if (!ctx) return;
            const r = cvs.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            const x = Math.max(0, Math.min(cvs.width - 1, Math.floor((e.clientX - r.left) * cvs.width / r.width)));
            const y = Math.max(0, Math.min(cvs.height - 1, Math.floor((e.clientY - r.top) * cvs.height / r.height)));
            dlg.set({ color: hexOf(ctx.getImageData(x, y, 1, 1).data) });
        };
        // Or a click on the main image (full resolution): hovering shows the color under the pointer in the Key Color swatch
        const pickOnImage = UI.createButton({ label: 'Pick on image', onClick: async () => {
            const swatch = rows.row('color')?.querySelector('.c-swatch') as HTMLElement | null;
            dlg.canvasPointer({ move: p => { if (p.color && swatch) swatch.style.background = hexOf(p.color); } });
            const pt = await dlg.pickPoint();
            dlg.canvasPointer(null);
            if (pt && pt.color) dlg.set({ color: hexOf(pt.color) });
            else dlg.refresh();   // swatch back to the stored color
        } });
        container.appendChild(UI.createNode('div', { style: 'text-align:center; margin-bottom:10px;' }, pickOnImage));

        const separator = () => UI.createNode('div', { className: 'popup-separator' }, '');
        const isHsl = (v: ChromaKeyValues) => v.method === 'hsl';
        const rows = dlg.params(container, [
            { key: 'method', type: 'select', label: 'Method', options: [
                { value: 'hsl', text: 'HSL (Green/Blue Screen)' },
                { value: 'rgb', text: 'RGB (White/Black/Solid)' }
            ] },
            { key: 'color', type: 'color', label: 'Key Color' },
            { key: 'showMask', type: 'checkbox', label: 'Show Alpha Mask (Black/White)' },

            { type: 'custom', render: separator },
            { type: 'heading', label: 'Tolerance' },
            { key: 'tolH', type: 'range', label: 'Hue (Deg)', min: 1, max: 180, visibleIf: isHsl },
            { key: 'tolS', type: 'range', label: 'Sat (%)', min: 1, max: 100, visibleIf: isHsl },
            { key: 'tolL', type: 'range', label: 'Light (%)', min: 1, max: 100, visibleIf: isHsl },
            { key: 'tolRgb', type: 'range', label: 'Color Tol.', min: 1, max: 100, visibleIf: v => !isHsl(v) },
            { key: 'smoothness', type: 'range', label: 'Smoothness', min: 0, max: 50 },

            { type: 'custom', render: separator },
            { type: 'heading', label: 'Matte Refinement' },
            { key: 'clipB', type: 'range', label: 'Clip Black', min: 0, max: 100 },
            { key: 'clipW', type: 'range', label: 'Clip White', min: 0, max: 100 },

            // Spill Correction (HSL Only)
            { type: 'heading', label: 'Spill Correction', visibleIf: isHsl },
            { key: 'spill', type: 'range', label: 'Spill Reduce', min: 0, max: 100, visibleIf: isHsl },
            { key: 'edge', type: 'range', label: 'Edge Despill', min: 0, max: 100, visibleIf: isHsl }
        ]);
    },

    process(data: Uint8ClampedArray, w: number, h: number, params: any) {
        const trgb = App.utils.hexToRgb(params.color) || {r:0, g:255, b:0};
        
        // Common Params
        const smooth = params.smoothness / 100;
        const clipB = (params.clipB / 100) * 255;
        const clipW = (params.clipW / 100) * 255; 
        
        const isRgb = params.method === 'rgb';

        // HSL Mode Pre-calc
        let targetHsl: { h: number, s: number, l: number } = { h: 0, s: 0, l: 0 }, tH = 0, tS = 0, tL = 0, spill = 0, edgeSpill = 0;
        if (!isRgb) {
            targetHsl = this.rgbToHsl(trgb.r, trgb.g, trgb.b);
            tH = Math.max(0.001, params.tolH / 360); 
            tS = Math.max(0.001, params.tolS / 100); 
            tL = Math.max(0.001, params.tolL / 100);
            spill = params.spill / 100;
            edgeSpill = params.edge / 100;
        }

        // RGB Mode Pre-calc
        // Max distance in RGB cube is sqrt(255^2 * 3) ~ 441.67
        const maxRgbDist = 441.67;
        const tRgb = Math.max(0.001, params.tolRgb / 100);

        for (let i = 0; i < data.length; i += 4) {
            const r = data[i], g = data[i+1], b = data[i+2];
            let dist = 0;
            
            // HSL Params for spill (needs to be scoped here)
            let p: { h: number, s: number, l: number } = { h: 0, s: 0, l: 0 }, dh = 0;

            if (isRgb) {
                // RGB Euclidean Distance
                const dr = r - trgb.r;
                const dg = g - trgb.g;
                const db = b - trgb.b;
                const rawDist = Math.sqrt(dr*dr + dg*dg + db*db) / maxRgbDist;
                
                // Scale distance relative to tolerance (Normalizing for common logic below)
                // If rawDist == tRgb, dist should be 1.0
                dist = rawDist / tRgb;

            } else {
                // HSL Distance
                p = this.rgbToHsl(r, g, b);

                // Calc Delta Hue
                dh = Math.abs(p.h - targetHsl.h);
                if (dh > 0.5) dh = 1.0 - dh;

                const ds = Math.abs(p.s - targetHsl.s);
                const dl = Math.abs(p.l - targetHsl.l);

                // Euclidean Distance in Ellipsoid
                dist = Math.sqrt(
                    (dh / tH) ** 2 + 
                    (ds / tS) ** 2 + 
                    (dl / tL) ** 2
                );
            }

            let alpha = 255;
            let isNearBorder = false;

            if (dist < 1.0) {
                // Inside core tolerance -> transparent
                alpha = 0;
            } else if (dist < 1.0 + smooth) {
                // Feathering edge
                alpha = 255 * ((dist - 1.0) / smooth);
                isNearBorder = true;
            } else if (dist < 1.0 + smooth + 0.3) {
                // Just outside the feathering zone
                isNearBorder = true;
            }

            // Apply Clip (Levels) to Alpha
            if (alpha < 255 && alpha > 0) {
                if (alpha <= clipB) {
                    alpha = 0;
                } else if (alpha >= clipW) {
                    alpha = 255;
                } else {
                    alpha = ((alpha - clipB) / (clipW - clipB)) * 255;
                }
            }

            // Spill Removal (HSL Only)
            if (!isRgb && alpha > 0) {
                let spillFactor = 0;
                
                // General Spill
                if (spill > 0) {
                    if (dh < tH * 2 && Math.abs(p.s - targetHsl.s) < tS * 2) {
                        spillFactor = spill * (1.0 - dh/(tH*2));
                    }
                }
                
                // Edge Spill
                if (edgeSpill > 0 && isNearBorder) {
                    if (dh < tH * 5) {
                        spillFactor = Math.max(spillFactor, edgeSpill);
                    }
                }

                if (spillFactor > 0) {
                    const gray = r * 0.299 + g * 0.587 + b * 0.114;
                    spillFactor = Math.min(1.0, spillFactor);
                    data[i]   = r * (1 - spillFactor) + gray * spillFactor;
                    data[i+1] = g * (1 - spillFactor) + gray * spillFactor;
                    data[i+2] = b * (1 - spillFactor) + gray * spillFactor;
                }
            }

            if (params.showMask) {
                // Render Mask View (Black & White)
                const v = Math.min(255, Math.floor(alpha));
                data[i] = v;
                data[i+1] = v;
                data[i+2] = v;
                data[i+3] = 255;
            } else {
                // Render Composite
                data[i+3] = Math.min(data[i+3], Math.floor(alpha));
            }
        }
    }
});

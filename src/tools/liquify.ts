import { App } from '~/app';
import { UI } from '~/ui/ui';
import type { Layer } from '~/core/layers';
import { drawActiveBrushCircle, wheelBrushSize, strokeEvents } from './tools';
import type { ScreenView } from '~/core/overlay';

export const LiquifyTool = {
    id: 'liquify' as const,
    icon: 'b; m:0,0; q:3,0,3,-3; q:3,-6,-1,-6; q:-6,-6,-6,0; q:-6,6,1,6; q:9,6,9,-2; q:9,-9,2,-10; S',
    title: 'Liquify Brush',
    sortOrder: 160,
    settings: { size: 60, strength: 50 },
    requiresEditableLayer: true,

    drawing: false,
    lastPos: null as { x: number, y: number } | null,
    origCanvas: null as HTMLCanvasElement | null,
    origData: null as Uint8ClampedArray | null,
    disX: null as Float32Array | null,
    disY: null as Float32Array | null,

    drawUI(ctx: CanvasRenderingContext2D, view: ScreenView) {
        drawActiveBrushCircle(ctx, view, this.settings.size);
    },

    onWheel(e: WheelEvent): boolean {
        return wheelBrushSize(e, this.settings, 10, 200);
    },

    onSelect(panel: HTMLElement) {
        panel.appendChild(UI.createSliderRow({ label: 'Size', min: 10, max: 200, value: this.settings.size, onInput: (v: string) => this.settings.size = parseInt(v) }));
        panel.appendChild(UI.createSliderRow({ label: 'Strength', min: 1, max: 100, value: this.settings.strength, onInput: (v: string) => this.settings.strength = parseInt(v) }));
    },

    onMouseDown(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!l || !l.visible) return;
        if (!App.utils.layerIs(l, 'editable')) { 
            alert('Layer is not editable.'); 
            return; 
        }

        App.actions.saveState('Liquify', { pixels: [l.id] });
        this.drawing = true;

        const pos = App.utils.getPos(e);
        const lx = App.utils.toLocal(l, pos.x, 'x');
        const ly = App.utils.toLocal(l, pos.y, 'y');
        this.lastPos = { x: lx, y: ly };

        const w = l.canvas.width;
        const h = l.canvas.height;

        this.origCanvas = document.createElement('canvas');
        this.origCanvas.width = w;
        this.origCanvas.height = h;
        const oCtx = this.origCanvas.getContext('2d')!;
        oCtx.drawImage(l.canvas, 0, 0);
        this.origData = oCtx.getImageData(0, 0, w, h).data;

        this.disX = new Float32Array(w * h);
        this.disY = new Float32Array(w * h);
    },

    onMouseMove(e: MouseEvent) {
        if (!this.drawing || !this.lastPos) return;
        const l = App.utils.getActive();
        if (!l) return;

        // Every merged sample pushes the displacement field (smooth fast drags); the layer is resampled once
        // over the union of the touched areas
        const r = this.settings.size / 2;
        let box: { x0: number, y0: number, x1: number, y1: number } | null = null;
        for (const ev of strokeEvents(e)) {
            const pos = App.utils.getPos(ev);
            const curr = {
                x: App.utils.toLocal(l, pos.x, 'x'),
                y: App.utils.toLocal(l, pos.y, 'y')
            };
            const last = this.lastPos;
            const dx = curr.x - last.x;
            const dy = curr.y - last.y;
            if (Math.hypot(dx, dy) <= 0.1) continue;
            this.displace(l, last.x, last.y, dx, dy);
            const x0 = Math.min(last.x, curr.x) - r - 2, y0 = Math.min(last.y, curr.y) - r - 2;
            const x1 = Math.max(last.x, curr.x) + r + 2, y1 = Math.max(last.y, curr.y) + r + 2;
            box = box ? { x0: Math.min(box.x0, x0), y0: Math.min(box.y0, y0), x1: Math.max(box.x1, x1), y1: Math.max(box.y1, y1) } : { x0, y0, x1, y1 };
            this.lastPos = curr;
        }
        if (box) {
            this.resample(l, box);
            App.emit('render');
        }
    },

    onMouseUp() {
        if (this.drawing) {
            this.drawing = false;
            App.recordNote(this.title + ' stroke');   // strokes are not replayable macro steps
            this.lastPos = null;
            this.origCanvas = null;
            this.origData = null;
            this.disX = null;
            this.disY = null;
            App.emit('layer:content');   // thumbnail
        }
    },

    /** Adds the drag (dx, dy) at (cx, cy) to the displacement field, Gaussian falloff inside the brush radius */
    displace(layer: Layer, cx: number, cy: number, dx: number, dy: number) {
        const w = layer.canvas.width;
        const h = layer.canvas.height;
        const size = this.settings.size;
        const r = size / 2;
        const str = this.settings.strength / 100;

        const sx = Math.floor(cx - r);
        const sy = Math.floor(cy - r);
        const ex = Math.ceil(cx + r);
        const ey = Math.ceil(cy + r);

        const xStart = Math.max(0, sx);
        const yStart = Math.max(0, sy);
        const xEnd = Math.min(w, ex);
        const yEnd = Math.min(h, ey);

        // Update displacement fields inside brush radius with Gaussian falloff
        for (let y = yStart; y < yEnd; y++) {
            const dy_pixel = y - cy;
            for (let x = xStart; x < xEnd; x++) {
                const dx_pixel = x - cx;
                const distToCenter = Math.hypot(dx_pixel, dy_pixel);
                if (distToCenter < r) {
                    const sigma = r / 2.5;
                    const influence = Math.exp(-(distToCenter * distToCenter) / (2 * sigma * sigma));
                    const idx = y * w + x;
                    this.disX![idx] += dx * influence * str;
                    this.disY![idx] += dy * influence * str;
                }
            }
        }
    },

    /** Redraws the layer inside `box` (layer px) from the original pixels moved by the displacement field */
    resample(layer: Layer, box: { x0: number, y0: number, x1: number, y1: number }) {
        const w = layer.canvas.width;
        const h = layer.canvas.height;
        const sel = App.state.selection;
        const hasSel = sel.active && sel.mask && sel.layerId === layer.id;
        const minX = Math.max(0, Math.floor(box.x0));
        const minY = Math.max(0, Math.floor(box.y0));
        const maxX = Math.min(w, Math.ceil(box.x1));
        const maxY = Math.min(h, Math.ceil(box.y1));

        const dWidth = maxX - minX;
        const dHeight = maxY - minY;
        if (dWidth <= 0 || dHeight <= 0) return;

        const imgData = layer.ctx.getImageData(minX, minY, dWidth, dHeight);
        const data = imgData.data;

        let selData: Uint8ClampedArray | null = null;
        if (hasSel && sel.mask) {
            const sCtx = sel.mask.getContext('2d') || sel.ctx;
            if (sCtx) {
                selData = sCtx.getImageData(minX, minY, dWidth, dHeight).data;
            }
        }

        // Catmull-Rom cubic spline interpolator
        const cubicSpline = (p0: number, p1: number, p2: number, p3: number, t: number) => {
            return 0.5 * ((2 * p1) + (-p0 + p2) * t + 
                (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + 
                (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
        };

        // 4x4 clamp-to-edge boundary sampler
        const getPixelVal = (px: number, py: number, c: number) => {
            let x = Math.floor(px);
            let y = Math.floor(py);
            if (x < 0) x = 0; else if (x >= w) x = w - 1;
            if (y < 0) y = 0; else if (y >= h) y = h - 1;
            return this.origData![(y * w + x) * 4 + c];
        };

        // High quality bicubic sampling
        const getBicubicGlobal = (px: number, py: number, c: number) => {
            const x0 = Math.floor(px);
            const y0 = Math.floor(py);
            const tx = px - x0;
            const ty = py - y0;

            const row = (offsetY: number) => {
                return cubicSpline(
                    getPixelVal(x0 - 1, y0 + offsetY, c),
                    getPixelVal(x0,     y0 + offsetY, c),
                    getPixelVal(x0 + 1, y0 + offsetY, c),
                    getPixelVal(x0 + 2, y0 + offsetY, c),
                    tx
                );
            };

            const val = cubicSpline(row(-1), row(0), row(1), row(2), ty);
            return Math.max(0, Math.min(255, val));
        };

        for (let y = minY; y < maxY; y++) {
            const localY = y - minY;
            for (let x = minX; x < maxX; x++) {
                const localX = x - minX;
                const globalIdx = y * w + x;
                const localIdx = (localY * dWidth + localX) * 4;

                let displaceX = this.disX![globalIdx];
                let displaceY = this.disY![globalIdx];

                if (selData) {
                    const selAlpha = selData[localIdx + 3] / 255;
                    displaceX *= selAlpha;
                    displaceY *= selAlpha;
                }

                const srcX = x - displaceX;
                const srcY = y - displaceY;

                data[localIdx]     = getBicubicGlobal(srcX, srcY, 0);
                data[localIdx + 1] = getBicubicGlobal(srcX, srcY, 1);
                data[localIdx + 2] = getBicubicGlobal(srcX, srcY, 2);
                data[localIdx + 3] = getBicubicGlobal(srcX, srcY, 3);
            }
        }

        layer.ctx.putImageData(imgData, minX, minY);
    }
};


declare global {
    interface ToolRegistry {
        liquify: typeof LiquifyTool;
    }
}

App.registerTool(LiquifyTool);
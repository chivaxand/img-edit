import { App } from '~/app';
import { UI } from '~/ui/ui';
import type { Layer } from '~/core/layers';
import { Lib } from '~/libs/index';

/** Shape preview while dragging: a copy of the layer with the shape drawn exactly as on mouse up (layer px,
 *  selection mask), shown in the layer's place (opacity, blend, z-order) through App.state.layerPreview. */
const shapePreview = {
    canvas: null as HTMLCanvasElement | null,
    ctx: null as CanvasRenderingContext2D | null,
    layerId: null as number | null,
    show(l: Layer, paint: (ctx: CanvasRenderingContext2D) => void) {
        let c = this.canvas, cctx = this.ctx;
        if (!c || !cctx || c.width !== l.canvas.width || c.height !== l.canvas.height) {
            // Same context kind as layer canvases (willReadFrequently = CPU raster): a GPU canvas antialiases
            // shape edges differently, so the preview would not match the committed shape
            c = this.canvas = document.createElement('canvas');
            c.width = l.canvas.width;
            c.height = l.canvas.height;
            cctx = this.ctx = c.getContext('2d', { willReadFrequently: true })!;
        }
        cctx.clearRect(0, 0, c.width, c.height);
        cctx.drawImage(l.canvas, 0, 0);
        Lib.canvas.drawSelectionMasked({ id: l.id, canvas: c, ctx: cctx }, App.state.selection, paint);
        this.layerId = l.id;
        const shown = c;
        App.state.layerPreview = { layerId: l.id, draw: (ctx) => ctx.drawImage(shown, l.x, l.y, l.width, l.height) };
        App.render();
    },
    clear() {
        if (App.state.layerPreview && App.state.layerPreview.layerId === this.layerId) App.state.layerPreview = null;
        this.canvas = null;
        this.ctx = null;
        this.layerId = null;
    }
};

/** The drag of the active shape tool (one at a time): document point where it started */
const shapeDrag = { active: false, start: { x: 0, y: 0 } };

/** Drag start and current pointer in the layer's pixels. */
function dragInLayer(l: Layer, e: MouseEvent) {
    const pos = App.utils.getPos(e), s = shapeDrag.start;
    return {
        sx: App.utils.toLocal(l, s.x, 'x'), sy: App.utils.toLocal(l, s.y, 'y'),
        ex: App.utils.toLocal(l, pos.x, 'x'), ey: App.utils.toLocal(l, pos.y, 'y')
    };
}

// Shape Tools: Line
export const LineTool = {
    id: 'line' as const,
    icon: 'b; m:-8,8; l:8,-8; S; b; a:-8,8,2; F; b; a:8,-8,2; F',
    title: 'Line',
    sortOrder: 180,
    settings: { stroke: 4, startCap: 'none', endCap: 'none' },
    onSelect(panel: HTMLElement) {
        const s = this.settings;
        const set = (k: string, v: any) => (this.settings as any)[k] = v;

        panel.appendChild(UI.createRow('Thickness', UI.createInput('number', { value: s.stroke }, (v: HTMLInputElement) => set('stroke', parseInt(v.value) || 1))));

        // Start Cap selection
        panel.appendChild(UI.createSelectRow({
            label: 'Start',
            value: s.startCap,
            options: [
                { value: 'none', text: 'None' },
                { value: 'arrow', text: 'Arrow' },
                { value: 'circle', text: 'Circle' }
            ],
            onChange: (v: string) => set('startCap', v)
        }));

        // End Cap selection
        panel.appendChild(UI.createSelectRow({
            label: 'End',
            value: s.endCap,
            options: [
                { value: 'none', text: 'None' },
                { value: 'arrow', text: 'Arrow' },
                { value: 'circle', text: 'Circle' }
            ],
            onChange: (v: string) => set('endCap', v)
        }));
    },
    onMouseDown(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!l || !l.visible) return;
        if (l.type === 'text') { alert('Rasterize text layer to draw on it.'); return; }

        App.actions.saveState(undefined, { pixels: [l.id] });
        shapeDrag.active = true;
        shapeDrag.start = App.utils.getPos(e);
    },
    paint(ctx: CanvasRenderingContext2D, sx: number, sy: number, ex: number, ey: number) {
        this.drawLineWithCaps(ctx, sx, sy, ex, ey, this.settings.stroke, this.settings.startCap, this.settings.endCap, App.state.fg);
    },
    onMouseMove(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!shapeDrag.active || !l) return;
        const { sx, sy, ex, ey } = dragInLayer(l, e);
        shapePreview.show(l, (ctx) => this.paint(ctx, sx, sy, ex, ey));
    },
    onDeselect() { shapePreview.clear(); },
    onMouseUp(e: MouseEvent) {
        if (!shapeDrag.active) return;
        shapeDrag.active = false;
        shapePreview.clear();
        const l = App.utils.getActive();
        if (!l) return;
        const { sx, sy, ex, ey } = dragInLayer(l, e);
        Lib.canvas.drawSelectionMasked(l, App.state.selection, (ctx) => this.paint(ctx, sx, sy, ex, ey));

        App.record('drawLine', Math.round(sx), Math.round(sy), Math.round(ex), Math.round(ey), this.settings.stroke, this.settings.startCap, this.settings.endCap, App.state.fg);
        App.emit('layer:content');
    },
    drawLineWithCaps(
        ctx: CanvasRenderingContext2D,
        sx: number, sy: number,
        ex: number, ey: number,
        strokeWidth: number,
        startCap: string,
        endCap: string,
        color: string
    ) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = strokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const dx = ex - sx;
        const dy = ey - sy;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len < 1) {
            ctx.restore();
            return;
        }

        const angle = Math.atan2(dy, dx);
        const ux = dx / len;
        const uy = dy / len;

        const arrowLen = Math.max(12, strokeWidth * 4);
        const arrowAngle = 0.5;
        const circleRadius = Math.max(5, strokeWidth * 1.5);

        let shortenStart = 0;
        let shortenEnd = 0;

        if (startCap === 'arrow') {
            shortenStart = arrowLen * 0.8;
        } else if (startCap === 'circle') {
            shortenStart = circleRadius * 0.5;
        }

        if (endCap === 'arrow') {
            shortenEnd = arrowLen * 0.8;
        } else if (endCap === 'circle') {
            shortenEnd = circleRadius * 0.5;
        }

        // Draw line safely pulled back inside filled caps
        if (len > shortenStart + shortenEnd) {
            ctx.beginPath();
            ctx.moveTo(sx + shortenStart * ux, sy + shortenStart * uy);
            ctx.lineTo(ex - shortenEnd * ux, ey - shortenEnd * uy);
            ctx.stroke();
        }

        const drawArrowhead = (x: number, y: number, ang: number) => {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(
                x - arrowLen * Math.cos(ang - arrowAngle),
                y - arrowLen * Math.sin(ang - arrowAngle)
            );
            ctx.lineTo(
                x - arrowLen * Math.cos(ang + arrowAngle),
                y - arrowLen * Math.sin(ang + arrowAngle)
            );
            ctx.closePath();
            ctx.fill();
        };

        const drawCircleCap = (x: number, y: number) => {
            ctx.beginPath();
            ctx.arc(x, y, circleRadius, 0, Math.PI * 2);
            ctx.fill();
        };

        // Render cap markers exactly at endpoints
        if (endCap === 'arrow') {
            drawArrowhead(ex, ey, angle);
        } else if (endCap === 'circle') {
            drawCircleCap(ex, ey);
        }

        if (startCap === 'arrow') {
            drawArrowhead(sx, sy, angle + Math.PI);
        } else if (startCap === 'circle') {
            drawCircleCap(sx, sy);
        }

        ctx.restore();
    }
};

// Shape Tools: Rect
export const RectTool = {
    id: 'rect' as const,
    icon: 'b; rr:-9,-7,18,14,1.5; S',
    title: 'Rect',
    sortOrder: 181,
    settings: { stroke: 2, fill: true, useStroke: false, radius: 0 },
    onSelect(panel: HTMLElement) {
        const s = this.settings;
        const set = (k: string, v: any) => (this.settings as any)[k] = v;
        panel.appendChild(UI.createRow('Stroke', UI.createInput('number', {value:s.stroke}, (v: HTMLInputElement) => set('stroke', parseInt(v.value)))));
        const checkRow = UI.createNode('div', {style:{display:'flex', gap:'15px'}});
        checkRow.appendChild(UI.createCheckbox({ label: 'Stroke', value: s.useStroke, onChange: (v: boolean) => set('useStroke', v) }));
        checkRow.appendChild(UI.createCheckbox({ label: 'Fill', value: s.fill, onChange: (v: boolean) => set('fill', v) }));
        panel.appendChild(UI.createRow(null, checkRow));
        panel.appendChild(UI.createRow('Radius', UI.createInput('number', {value:s.radius}, (v: HTMLInputElement) => set('radius', parseInt(v.value)))));
    },
    onMouseDown(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!l || !l.visible) return;
        if(l.type === 'text') { alert('Rasterize text layer to draw on it.'); return; }
        
        App.actions.saveState(undefined, { pixels: [l.id] });
        shapeDrag.active = true;
        shapeDrag.start = App.utils.getPos(e);
    },
    paint(ctx: CanvasRenderingContext2D, sx: number, sy: number, ex: number, ey: number) {
        App.utils.prepCtx(ctx, this.settings);
        ctx.strokeStyle = App.state.fg;
        ctx.fillStyle = App.state.bg;
        ctx.lineWidth = this.settings.stroke;
        ctx.beginPath();
        const w = ex - sx, h = ey - sy;
        if (ctx.roundRect) ctx.roundRect(sx, sy, w, h, this.settings.radius);
        else ctx.rect(sx, sy, w, h);
        if (this.settings.fill) ctx.fill();
        if (this.settings.useStroke) ctx.stroke();
    },
    onMouseMove(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!shapeDrag.active || !l) return;
        const { sx, sy, ex, ey } = dragInLayer(l, e);
        shapePreview.show(l, (ctx) => this.paint(ctx, sx, sy, ex, ey));
    },
    onDeselect() { shapePreview.clear(); },
    onMouseUp(e: MouseEvent) {
        if (!shapeDrag.active) return;
        shapeDrag.active = false;
        shapePreview.clear();
        const l = App.utils.getActive();
        if (!l) return;
        const { sx, sy, ex, ey } = dragInLayer(l, e);
        Lib.canvas.drawSelectionMasked(l, App.state.selection, (ctx) => this.paint(ctx, sx, sy, ex, ey));
        
        App.record('drawShape', 'rect', Math.round(sx), Math.round(sy), Math.round(ex), Math.round(ey), this.settings.stroke, this.settings.fill, this.settings.useStroke, this.settings.radius);
        App.emit('layer:content');
    }
};

// Shape Tools: Circle
export const CircleTool = {
    id: 'circle' as const,
    icon: 'b; a:0,0,8.5; S',
    title: 'Circle',
    sortOrder: 182,
    settings: { stroke: 2, fill: true, useStroke: false, radius: 0 },
    onSelect(panel: HTMLElement) {
        const s = this.settings;
        const set = (k: string, v: any) => (this.settings as any)[k] = v;
        panel.appendChild(UI.createRow('Stroke', UI.createInput('number', {value:s.stroke}, (v: HTMLInputElement) => set('stroke', parseInt(v.value)))));
        const checkRow = UI.createNode('div', {style:{display:'flex', gap:'15px'}});
        checkRow.appendChild(UI.createCheckbox({ label: 'Stroke', value: s.useStroke, onChange: (v: boolean) => set('useStroke', v) }));
        checkRow.appendChild(UI.createCheckbox({ label: 'Fill', value: s.fill, onChange: (v: boolean) => set('fill', v) }));
        panel.appendChild(UI.createRow(null, checkRow));
    },
    onMouseDown(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!l || !l.visible) return;
        if(l.type === 'text') { alert('Rasterize text layer to draw on it.'); return; }
        
        App.actions.saveState(undefined, { pixels: [l.id] });
        shapeDrag.active = true;
        shapeDrag.start = App.utils.getPos(e);
    },
    paint(ctx: CanvasRenderingContext2D, sx: number, sy: number, ex: number, ey: number) {
        App.utils.prepCtx(ctx, this.settings);
        ctx.strokeStyle = App.state.fg;
        ctx.fillStyle = App.state.bg;
        ctx.lineWidth = this.settings.stroke;
        ctx.beginPath();
        const w = ex - sx, h = ey - sy;
        ctx.ellipse(sx + w / 2, sy + h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
        if (this.settings.fill) ctx.fill();
        if (this.settings.useStroke) ctx.stroke();
    },
    onMouseMove(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!shapeDrag.active || !l) return;
        const { sx, sy, ex, ey } = dragInLayer(l, e);
        shapePreview.show(l, (ctx) => this.paint(ctx, sx, sy, ex, ey));
    },
    onDeselect() { shapePreview.clear(); },
    onMouseUp(e: MouseEvent) {
        if (!shapeDrag.active) return;
        shapeDrag.active = false;
        shapePreview.clear();
        const l = App.utils.getActive();
        if (!l) return;
        const { sx, sy, ex, ey } = dragInLayer(l, e);
        Lib.canvas.drawSelectionMasked(l, App.state.selection, (ctx) => this.paint(ctx, sx, sy, ex, ey));
        
        App.record('drawShape', 'circle', Math.round(sx), Math.round(sy), Math.round(ex), Math.round(ey), this.settings.stroke, this.settings.fill, this.settings.useStroke, this.settings.radius);
        App.emit('layer:content');
    }
};

declare global {
    interface ToolRegistry {
        line: typeof LineTool;
        rect: typeof RectTool;
        circle: typeof CircleTool;
    }
}

App.registerTool(LineTool);
App.registerTool(RectTool);
App.registerTool(CircleTool);

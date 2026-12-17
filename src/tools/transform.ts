import { App } from '~/app';
import { Commands } from '~/core/commands';
import { UI } from '~/ui/ui';
import type { Layer } from '~/core/layers';
import { drawHandle, type ScreenView } from '~/core/overlay';

// Controls keep their screen size at any zoom: drawn in screen px on the overlay, hit zones divided by the zoom
const HANDLE_PX = 8;      // corner handle side
const HIT_PX = 10;        // grab distance around a handle
const ROTATE_PX = 25;     // rotation handle distance above the top edge
const ROTATE_R_PX = 5;    // rotation handle radius

type TransformParams = { x: number; y: number; w: number; h: number; r: number };
type DragMode = 'move' | 'rotate' | 'tl' | 'tr' | 'bl' | 'br';

export const TransformTool = {
    id: 'transform' as const,
    title: 'Free Transform',
    icon: 'b; rr:-7,-7,14,14,0; S; b; rr:-9.5,-9.5,5,5,1; S; b; rr:4.5,-9.5,5,5,1; S; b; rr:-9.5,4.5,5,5,1; S; b; rr:4.5,4.5,5,5,1; S',
    sortOrder: 190,
    finishOnLayerSwitch: true,

    // Session: the layer and the canvas it started from; the layer itself is not touched until Apply
    active: false,
    layer: null as Layer | null,
    source: null as HTMLCanvasElement | null,
    params: { x: 0, y: 0, w: 0, h: 0, r: 0 } as TransformParams,
    drag: null as { mode: DragMode; startX: number; startY: number; startP: TransformParams } | null,
    uiEls: {} as Record<string, HTMLInputElement>,

    onSelect(panel: HTMLElement) {
        const l = App.utils.getActive();
        if (!l || !App.utils.layerIs(l, 'editable')) {
            this.end();
            panel.appendChild(UI.createNode('div', { style: 'padding:5px; color:#888' },
                l ? 'Rasterize this layer to transform it.' : 'Select a layer to transform.'));
            App.render();
            return;
        }
        // onSelect re-runs on every history / layer change: an edit in progress on the same layer and pixels is kept
        if (!this.active || this.layer !== l || this.source !== l.canvas) this.begin(l);

        const updateParam = (k: keyof TransformParams, val: string) => {
            const v = parseFloat(val);
            if (isNaN(v)) return;
            if (k === 'r') this.params.r = v * Math.PI / 180;
            else if (k === 'w' || k === 'h') this.params[k] = Math.max(1, v);
            else this.params[k] = v;
            App.render();
        };
        const inp = (lbl: string, k: keyof TransformParams) => {
            const el = UI.createInput('number', { value: this.shownValue(k) }, (t: HTMLInputElement) => updateParam(k, t.value)) as HTMLInputElement;
            this.uiEls[k] = el;
            return UI.createRow(lbl, el);
        };
        this.uiEls = {};
        panel.appendChild(UI.createNode('div', { style: 'display:flex; gap:5px' },
            UI.createNode('div', { style: 'flex:1' }, inp('X', 'x'), inp('W', 'w')),
            UI.createNode('div', { style: 'flex:1' }, inp('Y', 'y'), inp('H', 'h'))
        ));
        panel.appendChild(inp('Rotate (°)', 'r'));
        panel.appendChild(UI.createHint('Drag corners to scale, the round handle to rotate. Enter = Apply, Esc = Cancel.', { style: 'margin: 10px 0;' }));
        panel.appendChild(UI.createNode('div', { style: 'display:flex; gap:5px' },
            UI.createNode('button', { className: 'btn', style: 'flex:1', textContent: 'Apply', on: { click: () => this.apply() } }),
            UI.createNode('button', { className: 'btn', style: 'flex:1', textContent: 'Cancel', on: { click: () => this.cancel() } })
        ));
        App.render();
    },

    onDeselect() {
        const was = this.active;
        this.end();
        if (was) App.render();
    },

    begin(l: Layer) {
        this.layer = l;
        this.source = l.canvas;
        this.active = true;
        this.drag = null;
        this.params = { x: l.x, y: l.y, w: l.width, h: l.height, r: 0 };
        App.state.layerPreview = { layerId: l.id, draw: (ctx) => this.drawPreview(ctx), hideFrame: true };   // drawUI draws the box
    },

    /** Drops the session; the layer is unchanged (cancel, or after Apply wrote it). */
    end() {
        if (this.layer && App.state.layerPreview && App.state.layerPreview.layerId === this.layer.id) App.state.layerPreview = null;
        this.active = false;
        this.layer = null;
        this.source = null;
        this.drag = null;
        this.uiEls = {};
    },

    cancel() {
        this.end();
        App.actions.setTool('pointer');
        App.render();
    },

    shownValue(k: keyof TransformParams) {
        return k === 'r' ? Math.round(this.params.r * 180 / Math.PI) : Math.round(this.params[k]);
    },

    updateInputs() {
        (Object.keys(this.uiEls) as (keyof TransformParams)[]).forEach(k => { this.uiEls[k].value = String(this.shownValue(k)); });
    },

    /** The layer as it will look after Apply, drawn in its place by App.render (opacity and blend already set). */
    drawPreview(ctx: CanvasRenderingContext2D) {
        const l = this.layer, p = this.params;
        if (!l) return;
        ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
        ctx.rotate(p.r);
        ctx.drawImage(l.canvas, -p.w / 2, -p.h / 2, p.w, p.h);
    },

    apply() {
        const l = this.layer;
        if (!this.active || !l) return;
        const p = { ...this.params };

        // End the session before the command's saveState: its history:update re-runs onSelect
        this.end();
        App.actions.setTool('pointer');
        // Same code as api.transformActiveLayer (recorded): new canvas = bounding box of the rotated rect
        Commands.run('layer.transform', p.x, p.y, p.w, p.h, p.r);
    },

    drawUI(ctx: CanvasRenderingContext2D, view: ScreenView) {
        if (!this.active || !this.layer) return;
        const p = this.params;
        const b = view.rect(p.x, p.y, p.w, p.h);   // crisp while not rotated
        const hw = b.w / 2, hh = b.h / 2;
        ctx.translate(b.x + hw, b.y + hh);
        ctx.rotate(p.r);
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#007acc';
        ctx.strokeRect(-hw, -hh, b.w, b.h);

        // Rotate handle
        ctx.beginPath();
        ctx.moveTo(0, -hh);
        ctx.lineTo(0, -hh - ROTATE_PX);
        ctx.stroke();
        ctx.fillStyle = '#007acc';
        ctx.beginPath();
        ctx.arc(0, -hh - ROTATE_PX, ROTATE_R_PX, 0, Math.PI * 2);
        ctx.fill();

        for (const [x, y] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) drawHandle(ctx, x, y, HANDLE_PX, '#fff');
    },

    // Pointer in the transform box's own frame (unrotated, 0,0 = top-left corner)
    getLocalPoint(e: MouseEvent) {
        const m = App.utils.getPos(e);
        const p = this.params;
        const dx = m.x - (p.x + p.w / 2);
        const dy = m.y - (p.y + p.h / 2);
        const r = -p.r;
        return {
            x: dx * Math.cos(r) - dy * Math.sin(r) + p.w / 2,
            y: dx * Math.sin(r) + dy * Math.cos(r) + p.h / 2,
            rawX: m.x, rawY: m.y
        };
    },

    hitTest(pt: { x: number; y: number }): DragMode | null {
        const p = this.params;
        const z = App.state.zoom || 1;
        const h = HIT_PX / z;
        const near = (x: number, y: number) => Math.abs(pt.x - x) < h && Math.abs(pt.y - y) < h;
        if (Math.hypot(pt.x - p.w / 2, pt.y + ROTATE_PX / z) < h) return 'rotate';
        if (near(0, 0)) return 'tl';
        if (near(p.w, 0)) return 'tr';
        if (near(0, p.h)) return 'bl';
        if (near(p.w, p.h)) return 'br';
        if (pt.x > 0 && pt.x < p.w && pt.y > 0 && pt.y < p.h) return 'move';
        return null;
    },

    onMouseDown(e: MouseEvent) {
        if (!this.active) return;
        const pt = this.getLocalPoint(e);
        const mode = this.hitTest(pt);
        this.drag = mode ? { mode, startX: pt.rawX, startY: pt.rawY, startP: { ...this.params } } : null;
    },

    onMouseMove(e: MouseEvent) {
        if (!this.active || !this.drag) return;
        const pt = this.getLocalPoint(e);
        const d = this.drag;
        const dx = pt.rawX - d.startX;
        const dy = pt.rawY - d.startY;

        if (d.mode === 'move') {
            this.params.x = d.startP.x + dx;
            this.params.y = d.startP.y + dy;
        } else if (d.mode === 'rotate') {
            const cx = d.startP.x + d.startP.w / 2;
            const cy = d.startP.y + d.startP.h / 2;
            this.params.r = Math.atan2(pt.rawY - cy, pt.rawX - cx) + Math.PI / 2;
        } else {
            // Scale: the opposite corner stays put; the pointer is the new corner, measured along the box axes
            const sp = d.startP;
            const corner = (mode: DragMode) => {
                const lx = mode === 'tl' || mode === 'bl' ? -sp.w / 2 : sp.w / 2;
                const ly = mode === 'tl' || mode === 'tr' ? -sp.h / 2 : sp.h / 2;
                return {
                    x: sp.x + sp.w / 2 + lx * Math.cos(sp.r) - ly * Math.sin(sp.r),
                    y: sp.y + sp.h / 2 + lx * Math.sin(sp.r) + ly * Math.cos(sp.r)
                };
            };
            const opposite: Record<string, DragMode> = { tl: 'br', tr: 'bl', bl: 'tr', br: 'tl' };
            const anchor = corner(opposite[d.mode]);
            const vx = pt.rawX - anchor.x, vy = pt.rawY - anchor.y;
            let newW = vx * Math.cos(sp.r) + vy * Math.sin(sp.r);
            let newH = -vx * Math.sin(sp.r) + vy * Math.cos(sp.r);
            if (d.mode === 'tl' || d.mode === 'bl') newW = -newW;
            if (d.mode === 'tl' || d.mode === 'tr') newH = -newH;
            const w = Math.max(5, newW), h = Math.max(5, newH);
            // New centre: from the anchor half the new size along the box axes (stays right when the size is clamped)
            const hx = (d.mode === 'tr' || d.mode === 'br' ? w : -w) / 2;
            const hy = (d.mode === 'bl' || d.mode === 'br' ? h : -h) / 2;
            const cx = anchor.x + hx * Math.cos(sp.r) - hy * Math.sin(sp.r);
            const cy = anchor.y + hx * Math.sin(sp.r) + hy * Math.cos(sp.r);
            this.params.w = w;
            this.params.h = h;
            this.params.x = cx - w / 2;
            this.params.y = cy - h / 2;
        }
        this.updateInputs();
        App.render();   // the layer preview (layerPreview) follows the params
    },

    onMouseUp() {
        this.drag = null;
    },

    onDoubleClick() {
        this.apply();
    },

    onKeyDown(e: KeyboardEvent) {
        if (!this.active) return false;
        if (e.key === 'Enter') { this.apply(); return true; }
        if (e.key === 'Escape') { this.cancel(); return true; }
        return false;
    }
};


declare global {
    interface ToolRegistry {
        transform: typeof TransformTool;
    }
}

App.registerTool(TransformTool);

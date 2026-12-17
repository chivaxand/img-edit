import { App } from '~/app';
import { UI } from '~/ui/ui';
import { type Layer, Layers } from '~/core/layers';
import { drawHandle, type ScreenView } from '~/core/overlay';

type CropMode = 'all' | 'layer' | 'canvas';

// Handles keep their screen size at any zoom: drawn in screen px on the overlay, hit zones divided by the zoom
const HANDLE_PX = 8;   // drawn handle side
const HIT_PX = 10;     // grab distance around a handle

export const CropTool = {
    id: 'crop' as const,
    icon: 'b; m:-6,-10; l:-6,6,10,6; S; b; m:-10,-6; l:6,-6,6,10; S',
    title: 'Crop Tool',
    sortOrder: 70,
    settings: { mode: 'all' as CropMode },
    
    // State
    rect: { x:0, y:0, w:0, h:0 } as Record<string, number>,
    drag: null as string | null, // 'create', 'move', 'tl', 'tr', etc.
    dragStart: null as any,
    uiEls: {} as Record<string, HTMLInputElement>,

    // onSelect re-runs on every history / layer change: the rect is kept and reset only in onDeselect
    onSelect(panel: HTMLElement) {
        this.uiEls = {};
        
        panel.appendChild(UI.createHint('Drag to draw. Double-click to apply.'));
        
        const update = (k: string, v: string) => { this.rect[k] = parseInt(v) || 0; App.renderOverlay(); };   // the crop rect is UI only
        const inp = (l: string, k: string) => {
            const el = UI.createInput('number', { value: this.rect[k] }, (v: HTMLInputElement) => update(k, v.value)) as HTMLInputElement;
            this.uiEls[k] = el;
            return UI.createRow(l, el);
        };

        panel.appendChild(UI.createNode('div', {style:'display:flex; gap:5px'}, 
            UI.createNode('div', {style:'flex:1'}, inp('X', 'x'), inp('W', 'w')),
            UI.createNode('div', {style:'flex:1'}, inp('Y', 'y'), inp('H', 'h'))
        ));

        panel.appendChild(UI.createSelectRow({
            label: 'Crop',
            value: this.settings.mode,
            options: [
                { value: 'all', text: 'All layers' },
                { value: 'layer', text: 'Active layer' },
                { value: 'canvas', text: 'Only canvas' }
            ],
            onChange: (v: string) => this.settings.mode = v as CropMode
        }));

        panel.appendChild(UI.createNode('button', { 
            className: 'btn', style: 'width:100%; margin-top:10px;', textContent: 'Crop', 
            on: { click: () => this.apply() } 
        }));

        App.render();
    },

    onDeselect() {
        this.rect = { x:0, y:0, w:0, h:0 };
        this.drag = null;
        this.uiEls = {};
    },

    apply(mode?: CropMode) {
        if (!mode) mode = this.settings.mode;
        const r = this.rect;
        const rx = Math.round(r.x);
        const ry = Math.round(r.y);
        const rw = Math.round(r.w);
        const rh = Math.round(r.h);
        if (rw < 1 || rh < 1) return;

        if (mode === 'all') {
            cropAll(rx, ry, rw, rh);
            App.record('cropAll', rx, ry, rw, rh);
        } else if (mode === 'canvas') {
            cropCanvas(rx, ry, rw, rh);
            App.record('crop', rx, ry, rw, rh);
        } else {
            cropActiveLayer(rx, ry, rw, rh);
            App.record('cropActiveLayer', rx, ry, rw, rh);
        }

        // Reset tool to default
        App.actions.setTool('pointer');
    },

    drawUI(ctx: CanvasRenderingContext2D, view: ScreenView) {
        const r = this.rect;
        const rw = Math.round(r.w), rh = Math.round(r.h);
        if (rw <= 0 || rh <= 0) return;
        const d = view.rect(0, 0, App.state.width, App.state.height);
        const c = view.rect(Math.round(r.x), Math.round(r.y), rw, rh);
        // Darken the document outside the crop rect
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.rect(d.x, d.y, d.w, d.h);
        ctx.rect(c.x, c.y, c.w, c.h);
        ctx.fill('evenodd');
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 5]);
        ctx.strokeRect(c.x, c.y, c.w, c.h);
        ctx.setLineDash([]);
        for (const [u, v] of [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]]) {
            drawHandle(ctx, c.x + u * c.w, c.y + v * c.h, HANDLE_PX, '#00f', null);
        }
    },

    /** Sidebar X/Y/W/H follow the rect while it is drawn or dragged. */
    syncInputs() {
        if (!this.uiEls.x) return;
        const r = this.rect;
        this.uiEls.x.value = String(Math.round(r.x));
        this.uiEls.y.value = String(Math.round(r.y));
        this.uiEls.w.value = String(Math.round(r.w));
        this.uiEls.h.value = String(Math.round(r.h));
    },

    onMouseDown(e: MouseEvent) {
        const m = App.utils.getPos(e);
        const r = this.rect;
        const h = HIT_PX / (App.state.zoom || 1);
        
        this.drag = null;

        const rx = Math.round(r.x);
        const ry = Math.round(r.y);
        const rw = Math.round(r.w);
        const rh = Math.round(r.h);

        // Only check handles/move if we have a valid rect
        if (rw > 0 && rh > 0) {
            const near = (v1: number, v2: number) => Math.abs(v1 - v2) < h;
            
            if (near(m.x, rx) && near(m.y, ry)) this.drag = 'tl';
            else if (near(m.x, rx+rw) && near(m.y, ry)) this.drag = 'tr';
            else if (near(m.x, rx) && near(m.y, ry+rh)) this.drag = 'bl';
            else if (near(m.x, rx+rw) && near(m.y, ry+rh)) this.drag = 'br';
            else if (near(m.x, rx + rw/2) && near(m.y, ry)) this.drag = 'tm';
            else if (near(m.x, rx + rw/2) && near(m.y, ry+rh)) this.drag = 'bm';
            else if (near(m.x, rx) && near(m.y, ry+rh/2)) this.drag = 'ml';
            else if (near(m.x, rx+rw) && near(m.y, ry+rh/2)) this.drag = 'mr';
            else if (m.x > rx && m.x < rx+rw && m.y > ry && m.y < ry+rh) {
                this.drag = 'move';
                this.dragStart = { mx: m.x, my: m.y, rx: rx, ry: ry };
                return;
            }
        }

        // If no handle/move clicked, start creating
        if (!this.drag) {
            this.drag = 'create';
            this.dragStart = { x: m.x, y: m.y };
            this.rect = { x: Math.round(m.x), y: Math.round(m.y), w: 0, h: 0 };
            this.syncInputs();
            App.renderOverlay();
        }
    },

    onMouseMove(e: MouseEvent) {
        if (!this.drag) return;
        const m = App.utils.getPos(e);
        const r = this.rect;

        if (this.drag === 'create') {
            const minX = Math.min(this.dragStart.x, m.x);
            const minY = Math.min(this.dragStart.y, m.y);
            r.x = Math.round(minX);
            r.y = Math.round(minY);
            r.w = Math.round(Math.abs(m.x - this.dragStart.x));
            r.h = Math.round(Math.abs(m.y - this.dragStart.y));
        } 
        else if (this.drag === 'move') {
            const dx = m.x - this.dragStart.mx;
            const dy = m.y - this.dragStart.my;
            r.x = Math.round(this.dragStart.rx + dx);
            r.y = Math.round(this.dragStart.ry + dy);
        } 
        else {
            // Resizing
            if (this.drag.includes('l')) { const d = m.x - r.x; r.x = Math.round(r.x + d); r.w = Math.round(r.w - d); }
            if (this.drag.includes('r')) { r.w = Math.round(m.x - r.x); }
            if (this.drag.includes('t')) { const d = m.y - r.y; r.y = Math.round(r.y + d); r.h = Math.round(r.h - d); }
            if (this.drag.includes('b')) { r.h = Math.round(m.y - r.y); }
        }
        
        // Ensure positive dimensions during resize (create handles this via Math.abs)
        if (this.drag !== 'create' && this.drag !== 'move') {
            if (r.w < 0) { r.x += r.w; r.w = Math.abs(r.w); this.drag = this.drag.replace('l','x').replace('r','l').replace('x','r'); }
            if (r.h < 0) { r.y += r.h; r.h = Math.abs(r.h); this.drag = this.drag.replace('t','x').replace('b','t').replace('x','b'); }
        }

        this.syncInputs();
        App.renderOverlay();   // the crop rect is UI only
    },

    onMouseUp() { this.drag = null; },
    
    onDoubleClick() {
        this.apply();
    }
};


export function cropCanvas(x: number, y: number, w: number, h: number) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.round(w);
    const rh = Math.round(h);
    if (rw < 1 || rh < 1) return;

    App.actions.saveState('Crop Canvas');
    shiftLayersAndResize(rx, ry, rw, rh);
}

// Canvas only: move every layer by (-x, -y) and set the document size; layer pixels untouched
function shiftLayersAndResize(rx: number, ry: number, rw: number, rh: number) {
    App.state.layers.forEach(l => {
        l.x = Math.round(l.x - rx);
        l.y = Math.round(l.y - ry);
    });
    App.actions.resizeCanvas(rw, rh);
}

// Crop every layer (hidden too) to the rect and the canvas to it. Layers fully inside are only shifted;
// partially/fully outside non-raster layers (text) are rasterized first. One undo step.
export function cropAll(x: number, y: number, w: number, h: number) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.round(w);
    const rh = Math.round(h);
    if (rw < 1 || rh < 1) return;

    App.actions.saveState('Crop');

    App.state.layers.forEach((l, i) => {
        const inside = l.x >= rx && l.y >= ry && l.x + l.width <= rx + rw && l.y + l.height <= ry + rh;
        if (inside) return;
        let target = l;
        if (l.type !== 'raster') {
            target = Layers.create('raster', { name: l.name, img: l.canvas })!;
            Object.assign(target, { id: l.id, x: l.x, y: l.y, width: l.width, height: l.height, opacity: l.opacity, blend: l.blend, visible: l.visible });
            App.state.layers[i] = target;
        }
        cropLayerPixels(target, rx, ry, rw, rh);
        clearSelectionOf(target);
    });

    shiftLayersAndResize(rx, ry, rw, rh);
    App.emit('layers:structure');
    App.emit('layer:content');
}

// Selection mask is in layer pixels: drop it when that layer's pixel geometry changed
function clearSelectionOf(l: Layer) {
    if (App.state.selection.layerId === l.id) App.actions.dropSelection();
}

export function cropActiveLayer(x: number, y: number, w: number, h: number) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.round(w);
    const rh = Math.round(h);
    if (rw < 1 || rh < 1) return;

    const l = App.utils.getActive();
    if (!l) {
        alert('No active layer to crop.');
        return;
    }
    if (!App.utils.layerIs(l, 'editable')) {
        alert('Active layer is not editable. Please rasterize it first.');
        return;
    }

    App.actions.saveState("Crop Active Layer");
    cropLayerPixels(l, rx, ry, rw, rh);
    clearSelectionOf(l);

    App.emit('layer:content');
    App.emit('layer:props');
}

// Replace layer pixels with the part inside the rect (document coords); layer becomes exactly the rect.
// No saveState/events: callers handle them.
function cropLayerPixels(l: Layer, rx: number, ry: number, rw: number, rh: number) {
    // Calculate backing canvas scale relative to logical coordinates on main canvas
    const scaleX = l.canvas.width / l.width;
    const scaleY = l.canvas.height / l.height;

    // Size of the new backing canvas corresponding to the crop box. 
    // We strictly round to integer physical pixels to avoid fractional interpolation.
    const newCanvasW = Math.max(1, Math.round(rw * scaleX));
    const newCanvasH = Math.max(1, Math.round(rh * scaleY));

    const { canvas: newCanvas, ctx: newCtx } = Layers.newCanvas(newCanvasW, newCanvasH);

    // Find intersection of crop box and layer in main canvas coordinates (strictly integer values)
    const intX = Math.round(Math.max(rx, l.x));
    const intY = Math.round(Math.max(ry, l.y));
    const intR = Math.round(Math.min(rx + rw, l.x + l.width));
    const intB = Math.round(Math.min(ry + rh, l.y + l.height));
    const intW = Math.max(0, intR - intX);
    const intH = Math.max(0, intB - intY);

    if (intW > 0 && intH > 0) {
        const srcX = Math.round((intX - l.x) * scaleX);
        const srcY = Math.round((intY - l.y) * scaleY);
        const srcW = Math.round(intW * scaleX);
        const srcH = Math.round(intH * scaleY);

        const destX = Math.round((intX - rx) * scaleX);
        const destY = Math.round((intY - ry) * scaleY);
        const destW = Math.round(intW * scaleX);
        const destH = Math.round(intH * scaleY);

        // Turn off image smoothing to ensure exact pixel-to-pixel copy without blending
        newCtx.imageSmoothingEnabled = false;
        newCtx.drawImage(l.canvas, srcX, srcY, srcW, srcH, destX, destY, destW, destH);
    }

    Layers.setCanvas(l, newCanvas);
    l.x = rx;
    l.y = ry;
    l.width = rw;
    l.height = rh;
}


declare global {
    interface ToolRegistry {
        crop: typeof CropTool;
    }
}

App.registerTool(CropTool);

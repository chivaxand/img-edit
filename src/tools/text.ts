import { App } from '~/app';
import { UI } from '~/ui/ui';
import { type Layer, Layers } from '~/core/layers';
import { escToPointer } from '~/layer-types/text';
import { drawHandle, type ScreenView } from '~/core/overlay';
import type { TextProps } from '~/core/script-api';
import { Commands } from '~/core/commands';

/** Tool settings → the macro's text props (color comes from the foreground color, recorded by api.setColor) */
function textProps(opts: Record<string, any>): TextProps {
    const out: Record<string, any> = {};
    Object.keys(opts).forEach(k => { if (k !== 'color') out[k] = opts[k]; });
    return out as TextProps;
}

// Handle ids: n/s/e/w edges + corners. E/W only → 'wrap' (fixed width, height grows); any N/S → 'fixed' box.
type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
interface Box { x: number; y: number; w: number; h: number; }

const HANDLE_PX = 8;     // drawn handle size in screen px
const EDGE_OUT_PX = 8;   // resize zone outside the box edge (screen px)
const EDGE_IN_PX = 4;    // resize zone inside the box edge (screen px), capped for small boxes so moving stays possible
const MIN_DRAG_PX = 4;   // smaller drag = click (point text / focus text)
const MOVE_START_PX = 3; // drag inside a text box beyond this = move
const CURSORS: Record<string, string> = { move: 'move',  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };

// Text box in document coords (layer canvas minus pad)
function textBox(l: Layer): Box {
    const p = l.pad || 0;
    return { x: l.x + p, y: l.y + p, w: l.width - p * 2, h: l.height - p * 2 };
}

// Sidebar text field has focus = text is being edited
function isEditingText(): boolean {
    const ae = document.activeElement as HTMLElement | null;
    return !!ae && ae.tagName === 'TEXTAREA' && !!ae.closest('#tool-settings');
}

// Synchronous on purpose (called from mouseup, after the mousedown focus change): a deferred focus would let
// the first keystroke hit the global keybinds (Backspace = delete text layer).
function focusTextField(selectAll: boolean) {
    const ta = document.querySelector('#tool-settings textarea') as HTMLTextAreaElement | null;
    if (!ta) return;
    ta.focus();
    if (selectAll) ta.select(); else ta.setSelectionRange(ta.value.length, ta.value.length);
}

export const TextTool = {
    id: 'text' as const,
    icon: 'b; m:-7,-7; l:-7,-9,7,-9,7,-7; m:0,-9; l:0,9; m:-3,9; l:3,9; S',
    title: 'Text',
    sortOrder: 170,
    settings: {
        fontSize: 24, font: 'Arial', text: 'Text', align: 'left', lineHeight: 1.2,
        boxMode: 'auto', boxW: 200, boxH: 100,
        strokeWidth: 3, strokeColor: '#ffffff', strokePos: 'outside'
    },
    // Interaction state
    // create: new box (or blur only, see blurOnly); resize: edge drag; press: mousedown inside a text box, becomes move after MOVE_START_PX
    mode: 'none' as 'none' | 'create' | 'resize' | 'press' | 'move',
    blurOnly: false,
    dragOffset: { x: 0, y: 0 },
    startXY: { x: 0, y: 0 },   // layer position at the press (the macro line of a move)
    start: { x: 0, y: 0 },
    cur: { x: 0, y: 0 },
    handle: null as Handle | null,
    orig: null as Box | null,

    onSelect(panel: HTMLElement) {
        panel.appendChild(UI.createHint('Click: text that grows. Drag: text box with wrap. Click a text layer to edit it, drag inside to move, drag its border to resize. Esc: Pointer tool.'));
        escToPointer(panel, App.actions);
        // Reuse UI logic from Layer definition
        const def = Layers.get('text');
        if (def && def.buildUI) {
            def.buildUI(panel, this.settings, (k: string, v: any) => (this.settings as any)[k] = v);
        }
    },
    onDeselect() {
        this.mode = 'none';
        App.els.workspace.style.cursor = '';
    },

    activeText(): Layer | null {
        const l = App.utils.getActive();
        return l && l.type === 'text' && l.visible ? l : null;
    },
    // Resize zone = whole border: EDGE_OUT_PX outside, up to EDGE_IN_PX inside (max 1/4 of the box side). Corners win.
    hitHandle(l: Layer, pos: { x: number, y: number }): Handle | null {
        const b = textBox(l);
        const z = App.state.zoom || 1;
        const out = EDGE_OUT_PX / z;
        const inX = Math.min(EDGE_IN_PX / z, b.w / 4), inY = Math.min(EDGE_IN_PX / z, b.h / 4);
        if (pos.x < b.x - out || pos.x > b.x + b.w + out || pos.y < b.y - out || pos.y > b.y + b.h + out) return null;
        const w = pos.x <= b.x + inX, e = pos.x >= b.x + b.w - inX;
        const n = pos.y <= b.y + inY, s = pos.y >= b.y + b.h - inY;
        const v = n ? 'n' : s ? 's' : '', h = w ? 'w' : e ? 'e' : '';
        return (v + h) ? (v + h) as Handle : null;
    },
    textLayerAt(pos: { x: number, y: number }): Layer | null {
        const ls = App.state.layers;   // [0] = top
        for (let i = 0; i < ls.length; i++) {
            const l = ls[i];
            if (l.type !== 'text' || !l.visible) continue;
            const b = textBox(l);
            if (pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h) return l;
        }
        return null;
    },

    onMouseDown(e: MouseEvent) {
        if (e.button !== 0) return;
        const pos = App.utils.getPos(e);
        const l = this.activeText();
        const h = l ? this.hitHandle(l, pos) : null;
        if (l && h) {
            App.actions.saveState('Resize Text Box', { pixels: [l.id] });
            this.mode = 'resize'; this.handle = h; this.orig = textBox(l);
            this.start = { x: pos.x, y: pos.y };
            return;
        }
        const hit = this.textLayerAt(pos);
        if (hit) {
            // Click = edit text, drag = move (decided in mousemove)
            if (hit.id !== App.state.activeLayerId) Commands.run('layer.activate', App.state.layers.indexOf(hit));   // recorded
            this.mode = 'press';
            this.start = { x: pos.x, y: pos.y };
            this.dragOffset = { x: pos.x - hit.x, y: pos.y - hit.y };
            this.startXY = { x: hit.x, y: hit.y };
            return;
        }
        // Outside any text box while editing: a click only ends editing (browser blurs the field), a drag still creates a box
        this.blurOnly = isEditingText();
        this.mode = 'create';
        this.start = { x: pos.x, y: pos.y };
        this.cur = { x: pos.x, y: pos.y };
    },

    onMouseMove(e: MouseEvent) {
        const pos = App.utils.getPos(e);
        if (this.mode === 'create') { this.cur = { x: pos.x, y: pos.y }; return; }
        if (this.mode === 'resize') { this.resizeTo(pos, false); return; }
        if (this.mode === 'press') {
            const z = App.state.zoom || 1;
            if (Math.max(Math.abs(pos.x - this.start.x), Math.abs(pos.y - this.start.y)) * z < MOVE_START_PX) return;
            App.actions.saveState('Move Text', { pixels: [] });   // only when a move really starts: a click leaves no history step
            this.mode = 'move';
        }
        if (this.mode === 'move') {
            const l = this.activeText();
            if (!l) return;
            l.x = Math.round(pos.x - this.dragOffset.x);
            l.y = Math.round(pos.y - this.dragOffset.y);
            App.emit('layer:props');
            return;
        }
        // Hover cursor over handles of the active text layer
        const l = this.activeText();
        const h = l ? this.hitHandle(l, pos) : null;
        App.els.workspace.style.cursor = h ? CURSORS[h] : (this.textLayerAt(pos) ? 'move' : 'crosshair');
    },

    onMouseUp(e: MouseEvent) {
        const pos = App.utils.getPos(e);
        if (this.mode === 'resize') {
            this.resizeTo(pos, true);
            const l = this.activeText();
            if (l) {
                App.record('setTextProps', { boxMode: l.boxMode, boxW: l.boxW, boxH: l.boxH });
                App.record('setActiveLayerPosition', l.x, l.y);
            }
        } else if (this.mode === 'press') {
            focusTextField(false);
        } else if (this.mode === 'move') {
            const l = this.activeText();
            if (l && (l.x !== this.startXY.x || l.y !== this.startXY.y)) App.record('translateActiveLayer', l.x - this.startXY.x, l.y - this.startXY.y);
            App.emit('layer:content');
        } else if (this.mode === 'create') {
            const z = App.state.zoom || 1;
            const x = Math.round(Math.min(this.start.x, pos.x)), y = Math.round(Math.min(this.start.y, pos.y));
            const w = Math.round(Math.abs(pos.x - this.start.x)), h = Math.round(Math.abs(pos.y - this.start.y));
            const opts: any = { ...this.settings };
            const isClick = w * z < MIN_DRAG_PX && h * z < MIN_DRAG_PX;
            if (isClick && this.blurOnly) {
                // just ended editing: nothing to create
            } else if (isClick) {
                // Auto text: no box size, so a later switch to wrap/fixed starts from the text's own size
                if (opts.boxMode === 'auto') { opts.boxW = 0; opts.boxH = 0; }
                App.actions.addTextLayer(Math.round(this.start.x), Math.round(this.start.y), opts);
                App.record('addTextLayer', Math.round(this.start.x), Math.round(this.start.y), textProps(opts));
            } else {
                // Dragged box: 'fixed' keeps the dragged height, otherwise wrap at the dragged width
                opts.boxMode = this.settings.boxMode === 'fixed' ? 'fixed' : 'wrap';
                opts.boxW = Math.max(1, w);
                opts.boxH = Math.max(1, h);
                App.actions.addTextLayer(x, y, opts);
                App.record('addTextLayer', x, y, textProps(opts));
            }
            if (!(isClick && this.blurOnly)) focusTextField(true);
        }
        this.blurOnly = false;
        this.mode = 'none';
        this.handle = null;
    },

    // Resize the active text box from this.orig by the drag delta; commit = emit layer:content (thumbnail)
    resizeTo(pos: { x: number, y: number }, commit: boolean) {
        const l = this.activeText();
        const o = this.orig, h = this.handle;
        if (!l || !o || !h) return;
        const dx = pos.x - this.start.x, dy = pos.y - this.start.y;
        const minW = 4, minH = Math.max(4, Math.round(l.fontSize * (l.lineHeight || 1.2)));
        let x = o.x, y = o.y, w = o.w, hgt = o.h;
        if (h.indexOf('e') >= 0) w = Math.max(minW, o.w + dx);
        if (h.indexOf('w') >= 0) { w = Math.max(minW, o.w - dx); x = o.x + o.w - w; }
        if (h.indexOf('s') >= 0) hgt = Math.max(minH, o.h + dy);
        if (h.indexOf('n') >= 0) { hgt = Math.max(minH, o.h - dy); y = o.y + o.h - hgt; }
        const vertical = h.indexOf('n') >= 0 || h.indexOf('s') >= 0;
        const props: any = { boxW: Math.round(w) };
        if (vertical) { props.boxMode = 'fixed'; props.boxH = Math.round(hgt); }
        else props.boxMode = l.boxMode === 'fixed' ? 'fixed' : 'wrap';
        const modeChanged = props.boxMode !== l.boxMode;
        Layers.get('text')!.update!(l, props);
        // Keep the dragged edge under the cursor; the opposite edge stays put
        l.x = Math.round(x) - l.pad;
        l.y = Math.round(y) - l.pad;
        // Sidebar shows Box mode + W/H: rebuild when the mode flips (auto → wrap → fixed) and on release.
        // Safe for focus: mousedown on the canvas already blurred the text field.
        if (modeChanged || commit) App.ui.updateToolSettings();
        if (commit) App.emit('layer:content');
        else App.render();
    },

    drawUI(ctx: CanvasRenderingContext2D, view: ScreenView) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#007acc';
        if (this.mode === 'create') {
            const r = view.rect(Math.min(this.start.x, this.cur.x), Math.min(this.start.y, this.cur.y),
                Math.abs(this.cur.x - this.start.x), Math.abs(this.cur.y - this.start.y));
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(r.x, r.y, r.w, r.h);
        }
        const l = this.activeText();
        if (l) {
            const b = textBox(l);
            const r = view.rect(b.x, b.y, b.w, b.h);
            const color = l.overflow ? '#d03030' : '#007acc';
            ctx.setLineDash(l.boxMode === 'auto' ? [4, 4] : []);
            ctx.strokeStyle = color;
            ctx.strokeRect(r.x, r.y, r.w, r.h);
            ctx.setLineDash([]);
            for (const [u, v] of [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]]) {
                drawHandle(ctx, r.x + u * r.w, r.y + v * r.h, HANDLE_PX, '#fff', color);
            }
        }
    }
};


declare global {
    interface ToolRegistry {
        text: typeof TextTool;
    }
}

App.registerTool(TextTool);

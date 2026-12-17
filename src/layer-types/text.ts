// Text layer type: multi-line text, word wrap box modes, alignment, stroke. Self-registers via Layers.register (loaded by the generated layer-types/index.ts barrel).
import { App } from '~/app';
import { UI } from '~/ui/ui';
import { type Layer, Layers } from '~/core/layers';
import { Commands } from '~/core/commands';
import { layoutLines } from '~/libs/text-layout';

// Geometry: text box (boxW x boxH, document px) starts at (l.x + l.pad, l.y + l.pad); the layer canvas adds `pad`
// on every side for stroke and glyph overhang. When pad changes, l.x/l.y shift so the text box stays in place.
// boxMode: 'auto' = box grows with text (lines only from '\n'), 'wrap' = fixed boxW + word wrap, height grows,
// 'fixed' = fixed boxW x boxH, word wrap, lines not fully inside boxH are hidden (l.overflow = true), like Photoshop.
// strokePos: 'outside' (stroke 2w under the fill), 'center' (stroke w over the fill), 'inside' (stroke masked by glyphs).
export const TEXT_DEFAULTS = {
    text: 'Text', font: 'Arial', fontSize: 24, color: '#000000',
    align: 'left', lineHeight: 1.2,
    boxMode: 'auto', boxW: 0, boxH: 0,
    strokeWidth: 3, strokeColor: '#ffffff', strokePos: 'outside'
};

let _measureCtx: CanvasRenderingContext2D | null = null;
function measureCtx(): CanvasRenderingContext2D {
    if (!_measureCtx) _measureCtx = document.createElement('canvas').getContext('2d')!;
    return _measureCtx;
}

// Esc inside a settings field: end editing, deselect, switch to Pointer (same as the global Esc keybind,
// which is skipped while typing). Used by the text layer panel and the Text tool panel.
export function escToPointer(panel: HTMLElement, actions: any) {
    panel.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        const t = e.target as HTMLElement;
        if (t.tagName !== 'TEXTAREA' && t.tagName !== 'INPUT' && t.tagName !== 'SELECT') return;
        e.preventDefault();
        t.blur();
        actions.deselect();
        actions.setTool('pointer');
    });
}

Layers.register('text', {
    traits: { editable: false, filterable: false, transformable: true },
    fonts: ['Arial', 'Arial Black', 'Comic Sans MS', 'Courier New', 'Georgia', 'Impact',
            'Lucida Console', 'Lucida Sans Unicode', 'Palatino Linotype', 'Tahoma',
            'Times New Roman', 'Trebuchet MS', 'Verdana', 'Geneva', 'Helvetica',
            'serif', 'sans-serif', 'monospace'],

    init(l: any, params: any) {
        l.name = 'Text Layer';
        const p = params || {};
        Object.keys(TEXT_DEFAULTS).forEach(k => {
            l[k] = (p[k] !== undefined && p[k] !== null && p[k] !== '') ? p[k] : (TEXT_DEFAULTS as any)[k];
        });
        l.x = p.x || 0; l.y = p.y || 0;
        l.pad = 0;
        this.update!(l);
    },
    update(l: Layer, props?: any) {
        if(props) Object.assign(l, props);
        const fontSize = Math.max(1, Number(l.fontSize) || TEXT_DEFAULTS.fontSize);
        const font = `${fontSize}px ${l.font}`;
        const lh = Math.max(1, fontSize * (Number(l.lineHeight) || TEXT_DEFAULTS.lineHeight));
        const mode = l.boxMode || 'auto';
        const mc = measureCtx();
        mc.font = font;
        const measure = (s: string) => mc.measureText(s).width;

        // Switching to a box mode without a size: start from the current auto size
        if (mode !== 'auto' && !(l.boxW > 0)) {
            const auto = layoutLines(l.text, null, measure);
            l.boxW = Math.max(1, Math.ceil(auto.reduce((m, ln) => Math.max(m, ln.width), 0)));
        }
        const lines = layoutLines(l.text, mode === 'auto' ? null : l.boxW, measure);
        if (mode === 'fixed' && !(l.boxH > 0)) l.boxH = Math.max(1, Math.ceil(lines.length * lh));

        const contentW = Math.ceil(lines.reduce((m, ln) => Math.max(m, ln.width), 0));
        const contentH = Math.ceil(lines.length * lh);
        const boxW = mode === 'auto' ? Math.max(1, contentW) : Math.max(1, Math.round(l.boxW));
        const boxH = mode === 'fixed' ? Math.max(1, Math.round(l.boxH)) : Math.max(1, contentH);
        l.overflow = mode === 'fixed' && contentH > boxH;

        // Vertical metrics: center the font box inside each line box
        const vm: any = mc.measureText('Hg');
        const asc = vm.fontBoundingBoxAscent !== undefined ? vm.fontBoundingBoxAscent : fontSize * 0.8;
        const desc = vm.fontBoundingBoxDescent !== undefined ? vm.fontBoundingBoxDescent : fontSize * 0.2;
        const baseOff = (lh - (asc + desc)) / 2 + asc;

        const alignX = (w: number) => l.align === 'center' ? (boxW - w) / 2 : l.align === 'right' ? boxW - w : 0;
        const visible = lines.map((ln, i) => ({ text: ln.text, x: alignX(ln.width), y: i * lh + baseOff, top: i * lh }))
            .filter(v => v.text && !(mode === 'fixed' && v.top + lh > boxH + 0.5));

        // Glyph ink outside the text box (italic overhang, tall accents, small line height)
        let ink = 0;
        visible.forEach(v => {
            const m: any = mc.measureText(v.text);
            if (m.actualBoundingBoxLeft !== undefined) {
                ink = Math.max(ink, m.actualBoundingBoxLeft - v.x, v.x + m.actualBoundingBoxRight - boxW);
                ink = Math.max(ink, m.actualBoundingBoxAscent - v.y, v.y + m.actualBoundingBoxDescent - boxH);
            } else {
                ink = Math.max(ink, v.x + m.width - boxW);
            }
        });
        const sw = Math.max(0, Number(l.strokeWidth) || 0);
        const strokeOut = sw <= 0 ? 0 : l.strokePos === 'inside' ? 0 : l.strokePos === 'center' ? sw / 2 : sw;
        const pad = Math.ceil(strokeOut + Math.max(0, ink)) + 1;

        const dp = pad - (l.pad || 0);
        l.x -= dp; l.y -= dp;
        l.pad = pad;

        const cw = boxW + pad * 2, ch = boxH + pad * 2;
        l.width = cw; l.height = ch;
        Layers.setCanvas(l, Layers.newCanvas(cw, ch).canvas);

        const setup = (c: CanvasRenderingContext2D) => {
            c.font = font; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
            c.lineJoin = 'round'; c.lineCap = 'round'; c.miterLimit = 2;
        };
        const fillPass = (c: CanvasRenderingContext2D, color: string) => {
            c.fillStyle = color;
            visible.forEach(v => c.fillText(v.text, pad + v.x, pad + v.y));
        };
        const strokePass = (c: CanvasRenderingContext2D, width: number) => {
            c.strokeStyle = l.strokeColor; c.lineWidth = width;
            visible.forEach(v => c.strokeText(v.text, pad + v.x, pad + v.y));
        };

        const ctx = l.ctx;
        setup(ctx);
        if (sw <= 0) {
            fillPass(ctx, l.color);
        } else if (l.strokePos === 'center') {
            fillPass(ctx, l.color);
            strokePass(ctx, sw);
        } else if (l.strokePos === 'inside') {
            fillPass(ctx, l.color);
            const tmp = document.createElement('canvas');
            tmp.width = cw; tmp.height = ch;
            const tc = tmp.getContext('2d')!;
            setup(tc);
            strokePass(tc, sw * 2);
            tc.globalCompositeOperation = 'destination-in';
            fillPass(tc, '#000');
            ctx.drawImage(tmp, 0, 0);
        } else {
            strokePass(ctx, sw * 2);
            fillPass(ctx, l.color);
        }
    },
    buildUI(container: HTMLElement, state: any, onChange: (k: string, v: any) => void) {
        const num = (label: string, key: string, attrs: any = {}) => {
            const input = UI.createInput('number', { value: state[key], ...attrs }, v => {
                const n = parseFloat(v.value);
                if (!isNaN(n)) onChange(key, n);
            });
            return { row: UI.createRow(label, input), input };
        };

        // Multi-line text: Enter = new line (global keybinds and tool onKeyDown are skipped while a field has focus)
        const textArea = UI.createNode('textarea', {
            className: 'ui-textarea', rows: 3, value: state.text, spellcheck: false,
            style: { resize: 'vertical', minHeight: '48px' },
            on: { input: () => onChange('text', textArea.value) }
        }) as HTMLTextAreaElement;
        container.appendChild(UI.createRow('Text', textArea));

        container.appendChild(UI.createSelectRow({
            label: 'Font',
            options: this.fonts || [],
            value: state.font,
            onChange: (v: string) => onChange('font', v)
        }));

        container.appendChild(num('Size', 'fontSize', { min: 1 }).row);

        if (state.color !== undefined) {
            container.appendChild(UI.createColorRow({
                label: 'Color',
                value: state.color,
                onChange: (v: string) => onChange('color', v)
            }));
        }

        container.appendChild(UI.createSelectRow({
            label: 'Align',
            options: [{ value: 'left', text: 'Left' }, { value: 'center', text: 'Center' }, { value: 'right', text: 'Right' }],
            value: state.align || 'left',
            onChange: (v: string) => onChange('align', v)
        }));
        container.appendChild(num('Line H', 'lineHeight', { min: 0.1, step: 0.1 }).row);

        // Box mode + size rows (shown only for modes that use them)
        const bw = num('Box W', 'boxW', { min: 1 });
        const bh = num('Box H', 'boxH', { min: 1 });
        const syncBox = () => {
            const mode = state.boxMode || 'auto';
            bw.input.value = String(Math.round(state.boxW || 0));
            bh.input.value = String(Math.round(state.boxH || 0));
            UI.toggle(bw.row, mode !== 'auto');
            UI.toggle(bh.row, mode === 'fixed');
        };
        container.appendChild(UI.createSelectRow({
            label: 'Box',
            options: [
                { value: 'auto', text: 'Auto size' },
                { value: 'wrap', text: 'Wrap (fixed width)' },
                { value: 'fixed', text: 'Fixed box' }
            ],
            value: state.boxMode || 'auto',
            onChange: (v: string) => { onChange('boxMode', v); syncBox(); }
        }));
        container.appendChild(bw.row);
        container.appendChild(bh.row);
        syncBox();

        container.appendChild(num('Stroke', 'strokeWidth', { min: 0, step: 0.5 }).row);
        container.appendChild(UI.createColorRow({
            label: 'Stroke Col',
            value: state.strokeColor || TEXT_DEFAULTS.strokeColor,
            onChange: (v: string) => onChange('strokeColor', v)
        }));
        container.appendChild(UI.createSelectRow({
            label: 'Stroke Pos',
            options: [{ value: 'outside', text: 'Outside' }, { value: 'center', text: 'Center' }, { value: 'inside', text: 'Inside' }],
            value: state.strokePos || 'outside',
            onChange: (v: string) => onChange('strokePos', v)
        }));
    },
    renderSettings(panel: HTMLElement, l: Layer, actions: any) {
        // Undo: one history step per edit session of a control (focus → first change saves; 'change' = commit ends it),
        // so typing a whole text is 1 step, each font pick is 1 step
        let saved = false;
        // Macro: the edited fields of a session go out as one api.setTextProps line when it is committed
        let pending: Record<string, any> = {};
        const flush = () => {
            if (Object.keys(pending).length === 0) return;
            App.record('setTextProps', pending);
            pending = {};
        };
        const box = UI.createNode('div', { on: { focusin: () => { saved = false; } } });
        box.addEventListener('change', () => { saved = false; }, true); // capture: runs before a select's own change handler
        box.addEventListener('change', flush);                          // bubble: after it
        box.addEventListener('focusout', flush);
        panel.appendChild(box);
        escToPointer(box, actions);
        this.buildUI!(box, l, (k: string, v: any) => {
            if (!saved) { actions.saveState('Edit Text', { pixels: [l.id] }); saved = true; }
            pending[k] = v;
            actions.updateLayer(l, {[k]: v});
        });
        panel.appendChild(UI.createNode('button', { className:'btn', style:'width:100%; margin-top:5px;', textContent:'Rasterize',
            title: Commands.tooltip('layer.rasterize'), on:{click:() => Commands.run('layer.rasterize')} }));
    }
});

import { App } from '~/app';
import { UI } from '~/ui/ui';
import type { Layer } from '~/core/layers';
import type { ScreenView } from '~/core/overlay';

export const GradientTool = {
    id: 'gradient' as const,
    icon: 'b; rr:-9,-9,18,18,2; S; b; m:-3,-9; l:-3,9; m:2,-9; l:2,9; m:5.5,-9; l:5.5,9; m:7.5,-9; l:7.5,9; S',
    title: 'Gradient Tool',
    sortOrder: 130,
    settings: { type: 'linear' as 'linear' | 'radial', colors: 'fg-bg' as 'fg-bg' | 'fg-trans', strict: false },

    startPos: null as { x: number, y: number } | null,
    curPos: null as { x: number, y: number } | null,

    onSelect(panel: HTMLElement) {
        panel.appendChild(UI.createSelectRow({
            label: 'Type',
            value: this.settings.type,
            options: [
                { value: 'linear', text: 'Linear' },
                { value: 'radial', text: 'Radial' }
            ],
            onChange: (v: string) => this.settings.type = v as 'linear' | 'radial'
        }));

        panel.appendChild(UI.createSelectRow({
            label: 'Gradient',
            value: this.settings.colors,
            options: [
                { value: 'fg-bg', text: 'Foreground to Background' },
                { value: 'fg-trans', text: 'Foreground to Transparent' }
            ],
            onChange: (v: string) => this.settings.colors = v as 'fg-bg' | 'fg-trans'
        }));

        panel.appendChild(UI.createCheckbox({
            label: 'Strict Span (Start to End only)',
            value: this.settings.strict,
            onChange: (v: boolean) => this.settings.strict = v
        }));
    },

    drawing: false,

    onMouseDown(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!l || !l.visible) return;
        if (!App.utils.layerIs(l, 'editable')) { 
            alert('Layer is not editable (rasterize first).'); 
            return; 
        }

        this.drawing = true;
        this.startPos = App.utils.getPos(e);
        this.curPos = this.startPos;
    },

    onMouseMove(e: MouseEvent) {
        if (this.drawing && this.startPos) this.curPos = App.utils.getPos(e);   // UI only: the core redraws the overlay (drawUI)
    },

    // Rubber line from the drag start, on the screen overlay
    drawUI(ctx: CanvasRenderingContext2D, view: ScreenView) {
        if (!this.drawing || !this.startPos || !this.curPos) return;
        ctx.beginPath();
        ctx.moveTo(view.x(this.startPos.x), view.y(this.startPos.y));
        ctx.lineTo(view.x(this.curPos.x), view.y(this.curPos.y));
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        ctx.strokeStyle = '#000';
        ctx.lineDashOffset = 4;
        ctx.stroke();
    },

    onMouseUp(e: MouseEvent) {
        if (!this.drawing || !this.startPos) return;
        this.drawing = false;

        const l = App.utils.getActive();
        if (!l) return;

        const pos = App.utils.getPos(e);
        const sx = App.utils.toLocal(l, this.startPos.x, 'x');
        const sy = App.utils.toLocal(l, this.startPos.y, 'y');
        const ex = App.utils.toLocal(l, pos.x, 'x');
        const ey = App.utils.toLocal(l, pos.y, 'y');

        if (Math.hypot(ex - sx, ey - sy) < 5) return;

        const { type, colors, strict } = this.settings;
        App.actions.saveState('Gradient', { pixels: [l.id] });
        drawGradient(l, type, colors, strict, sx, sy, ex, ey);
        const n = (v: number) => +v.toFixed(2);
        App.record('drawGradient', type, colors, strict, n(sx), n(sy), n(ex), n(ey));

        this.startPos = null;
        App.emit('layer:content');
    }
};

/** Draws the gradient tool's fill into layer `l` (layer pixels, fg/bg = current colors, clipped to a selection on `l`).
 *  Shared by the tool and the macro API `api.drawGradient`. */
export function drawGradient(l: Layer, type: string, colors: string, strict: boolean, sx: number, sy: number, ex: number, ey: number) {
    const dist = Math.hypot(ex - sx, ey - sy);
    const sel = App.state.selection;
    const hasSel = sel.active && sel.mask && sel.layerId === l.id;

    const temp = document.createElement('canvas');
    temp.width = l.canvas.width;
    temp.height = l.canvas.height;
    const tCtx = temp.getContext('2d')!;

    let grad: CanvasGradient;
    if (type === 'radial') {
        grad = tCtx.createRadialGradient(sx, sy, 0, sx, sy, dist);
    } else {
        grad = tCtx.createLinearGradient(sx, sy, ex, ey);
    }

    const fg = App.state.fg;
    const bg = App.state.bg;

    if (colors === 'fg-bg') {
        grad.addColorStop(0, fg);
        grad.addColorStop(1, bg);
    } else {
        grad.addColorStop(0, fg);
        const rgb = App.utils.hexToRgb(fg) || { r: 0, g: 0, b: 0 };
        grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
    }

    tCtx.save();
    if (strict) {
        if (type === 'radial') {
            tCtx.beginPath();
            tCtx.arc(sx, sy, dist, 0, Math.PI * 2);
            tCtx.clip();
        } else {
            const dx = ex - sx;
            const dy = ey - sy;
            const len = Math.hypot(dx, dy);
            if (len > 0) {
                const ux = dx / len;
                const uy = dy / len;
                const px = -uy;
                const py = ux;
                const d = Math.max(temp.width, temp.height) * 4;

                tCtx.beginPath();
                tCtx.moveTo(sx + px * d, sy + py * d);
                tCtx.lineTo(sx - px * d, sy - py * d);
                tCtx.lineTo(ex - px * d, ey - py * d);
                tCtx.lineTo(ex + px * d, ey + py * d);
                tCtx.closePath();
                tCtx.clip();
            }
        }
    }

    tCtx.fillStyle = grad;
    tCtx.fillRect(0, 0, temp.width, temp.height);
    tCtx.restore();

    if (hasSel) {
        tCtx.globalCompositeOperation = 'destination-in';
        tCtx.drawImage(sel.mask!, 0, 0);
    }

    l.ctx.save();
    l.ctx.globalCompositeOperation = 'source-over';
    l.ctx.drawImage(temp, 0, 0);
    l.ctx.restore();
}

declare global {
    interface ToolRegistry {
        gradient: typeof GradientTool;
    }
}

App.registerTool(GradientTool);
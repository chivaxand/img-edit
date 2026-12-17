import { App } from '~/app';
import { Commands } from '~/core/commands';
import { UI } from '~/ui/ui';
import type { Layer } from '~/core/layers';
import type { ScreenView } from '~/core/overlay';

export const SelectionRectTool = {
    id: 'selectionRect' as const,
    icon: 'b; m:-9,-9; l:-5,-9; m:-1.5,-9; l:1.5,-9; m:5,-9; l:9,-9,9,-5; m:9,-1.5; l:9,1.5; m:9,5; l:9,9,5,9; m:1.5,9; l:-1.5,9; m:-5,9; l:-9,9,-9,5; m:-9,1.5; l:-9,-1.5; m:-9,-5; l:-9,-9; S',
    title: 'Rectangle Select',
    isSelectionTool: true,
    sortOrder: 30,
    settings: { mode: 'new' },

    // State
    start: null as any,
    cur: null as { x: number; y: number } | null,
    mode: 'new', // new, add, sub

    onSelect(panel: HTMLElement) {
        panel.appendChild(UI.createRadioGroup({
            label: 'Mode',
            options: [
                { value: 'new', label: 'New' },
                { value: 'add', label: 'Add (+)' },
                { value: 'sub', label: 'Subtract (-)' }
            ],
            value: this.settings.mode,
            layout: 'row',
            onChange: (v: string) => {
                this.settings.mode = v;
            }
        }));
        panel.appendChild(UI.createHint('Drag to select. Shift=Add, Alt=Subtract. Ctrl+D to Deselect.'));
    },

    drawing: false,

    onMouseDown(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!l) return;

        this.drawing = true;
        this.start = App.utils.getPos(e);
        this.cur = this.start;
        
        // Determine mode based on keys
        if (e.shiftKey) this.mode = 'add';
        else if (e.altKey) this.mode = 'sub';
        else this.mode = this.settings.mode || 'new';
    },

    onMouseMove(e: MouseEvent) {
        if (this.drawing) this.cur = App.utils.getPos(e);   // UI only: the core redraws the overlay (drawUI)
    },

    // Drag rect (document coords) and the add / subtract sign, on the screen overlay
    drawUI(ctx: CanvasRenderingContext2D, view: ScreenView) {
        if (!this.drawing || !this.start || !this.cur) return;
        const s = this.start, c = this.cur;
        const r = view.rect(Math.min(s.x, c.x), Math.min(s.y, c.y), Math.abs(c.x - s.x), Math.abs(c.y - s.y));
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#fff';
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = '#000';
        ctx.lineDashOffset = 4;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        const sym = this.mode === 'add' ? '+' : (this.mode === 'sub' ? '-' : '');
        if (sym) {
            ctx.fillStyle = '#fff';
            ctx.font = '20px Arial';
            ctx.fillText(sym, view.x(c.x) + 10, view.y(c.y) + 20);
        }
    },

    onMouseUp(e: MouseEvent) {
        if (!this.drawing) return;
        this.drawing = false;
        
        const l = App.utils.getActive();
        if (!l) return;

        const pos = App.utils.getPos(e);
        
        // Calculate Global Rect
        const gx = Math.min(this.start.x, pos.x);
        const gy = Math.min(this.start.y, pos.y);
        const gw = Math.abs(pos.x - this.start.x);
        const gh = Math.abs(pos.y - this.start.y);

        if (gw < 1 || gh < 1) {
            return;
        }

        // The command saves the step, fills the mask and records api.rectSelect (macro replay runs the same code)
        Commands.run('selection.rect', gx, gy, gw, gh, this.mode);
    }
};


declare global {
    interface ToolRegistry {
        selectionRect: typeof SelectionRectTool;
    }
}

App.registerTool(SelectionRectTool);
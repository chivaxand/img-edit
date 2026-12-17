import { App } from '~/app';
import { UI } from '~/ui/ui';
import { selectionMover, type SelectionMover } from '~/core/selection-move';

export const MoveTool = {
    id: 'move' as const,
    icon: 'b; m:0,-10; l:0,10; m:-10,0; l:10,0; S; b; m:-3,-7; l:0,-10,3,-7; m:-3,7; l:0,10,3,7; m:-7,-3; l:-10,0,-7,3; m:7,-3; l:10,0,7,3; S',
    title: 'Move',
    requiresEditableLayer: false,
    sortOrder: 2,
    
    onSelect: (panel: HTMLElement) => {
        panel.appendChild(UI.createHint('Click and drag to move layer. Hold Ctrl to move selection.'));
    },

    // Drag: the layer (offset of the pointer from its corner) or, with Ctrl/Cmd and a selection, the mask;
    // the release records the whole drag as one macro line (translateActiveLayer / moveSelection)
    drawing: false,
    dragOffset: { x: 0, y: 0 },
    startXY: { x: 0, y: 0 },
    moveMask: null as SelectionMover | null,

    onMouseDown(e: MouseEvent) {
        const l = App.utils.getActive();
        if (!l || !l.visible) return;
        App.actions.saveState('Move', { pixels: [], selection: true });   // layer position or (Ctrl) the selection mask
        this.drawing = true;
        const pos = App.utils.getPos(e);
        const sel = App.state.selection;
        this.moveMask = (e.ctrlKey || e.metaKey) && sel.active && sel.mask !== null ? selectionMover(pos) : null;
        if (!this.moveMask) this.dragOffset = { x: pos.x - l.x, y: pos.y - l.y };
        this.startXY = { x: l.x, y: l.y };
    },

    onMouseMove(e: MouseEvent) {
        if (!this.drawing) return;
        const l = App.utils.getActive();
        if (!l) return;
        const pos = App.utils.getPos(e);
        if (this.moveMask) {
            if (this.moveMask.move(pos)) App.renderOverlay();   // the mask is drawn on the overlay only
        } else {
            l.x = Math.round(pos.x - this.dragOffset.x);
            l.y = Math.round(pos.y - this.dragOffset.y);
            App.emit('layer:props');
        }
    },

    onMouseUp() {
        if (!this.drawing) return;
        this.drawing = false;
        const l = App.utils.getActive();
        if (this.moveMask) {
            const t = this.moveMask.total;
            if (t.x !== 0 || t.y !== 0) App.record('moveSelection', t.x, t.y);
        } else if (l && (l.x !== this.startXY.x || l.y !== this.startXY.y)) {
            App.record('translateActiveLayer', l.x - this.startXY.x, l.y - this.startXY.y);
        }
        this.moveMask = null;
    }
};

declare global {
    interface ToolRegistry {
        move: typeof MoveTool;
    }
}

App.registerTool(MoveTool);

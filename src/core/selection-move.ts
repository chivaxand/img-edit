// Moving the selection mask: Ctrl/Cmd+drag (core/input.ts for selection tools, tools/move.ts) and api.moveSelection.
import { App } from '~/app';

/** Shifts the selection mask by whole layer pixels (what is pushed past the layer edge is lost). */
export function shiftSelection(dx: number, dy: number) {
    const sel = App.state.selection;
    if (!sel.mask || (dx === 0 && dy === 0)) return;
    const temp = document.createElement('canvas');
    temp.width = sel.mask.width;
    temp.height = sel.mask.height;
    temp.getContext('2d')!.drawImage(sel.mask, dx, dy);
    const mCtx = sel.ctx || sel.mask.getContext('2d')!;
    mCtx.clearRect(0, 0, sel.mask.width, sel.mask.height);
    mCtx.drawImage(temp, 0, 0);
    sel.outline = null;
}

/** Mask drag that starts at document point `start`: `move(pos)` shifts the mask by whole layer pixels and returns
 *  true when it moved; `total` = the shift so far in layer pixels (the macro line at the end of the drag).
 *  The caller saves the history step (selection scope) before the drag. */
export function selectionMover(start: { x: number; y: number }) {
    const last = { x: start.x, y: start.y };
    const total = { x: 0, y: 0 };
    const move = (pos: { x: number; y: number }): boolean => {
        const l = App.utils.getActive();
        const sel = App.state.selection;
        if (!l || !sel.mask) return false;
        const idx = Math.round((pos.x - last.x) * (l.canvas.width / l.width));
        const idy = Math.round((pos.y - last.y) * (l.canvas.height / l.height));
        if (idx === 0 && idy === 0) return false;
        shiftSelection(idx, idy);
        total.x += idx;
        total.y += idy;
        last.x += idx * (l.width / l.canvas.width);
        last.y += idy * (l.height / l.canvas.height);
        return true;
    };
    return { move, total };
}

export type SelectionMover = ReturnType<typeof selectionMover>;

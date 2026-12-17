// Input routing: Pointer Events (mouse, pen, touch) to the active tool, one gesture at a time (a second finger or pen
// is ignored); pan (middle button / Space), Ctrl/Cmd+drag selection move, wheel zoom, tool keys and global keybinds,
// drag & drop, clipboard. Bound once by App.init through the shell.
import { App, type ToolDef } from '~/app';
import { selectionMover, type SelectionMover } from '~/core/selection-move';

type Gesture =
    | { kind: 'tool'; id: number; el: Element; tool: ToolDef; last: PointerEvent }
    | { kind: 'pan'; id: number; el: Element; startX: number; startY: number; scrollX: number; scrollY: number }
    | { kind: 'selection-move'; id: number; el: Element; mover: SelectionMover };

/** The gesture in progress: from pointerdown to pointerup / pointercancel of that pointer, or `endGesture` */
let gesture: Gesture | null = null;
let spacePressed = false;

/** Document point of the event; App.pointer.pos = it, or null outside the image */
function track(e: { clientX: number; clientY: number }) {
    const pos = App.utils.getPos(e);
    const inside = pos.x >= 0 && pos.x <= App.state.width && pos.y >= 0 && pos.y <= App.state.height;
    App.pointer.pos = inside ? pos : null;
    return pos;
}

function begin(g: Gesture) {
    gesture = g;
    App.pointer.gesture = g.kind;
    // Capture: moves and the release reach us outside the element and the window. Synthetic events (checks) have
    // no active pointer and throw: the window listeners still get them.
    try { g.el.setPointerCapture(g.id); } catch (_) { /* no active pointer */ }
}

/** Ends the gesture in progress as a release (the tool gets onMouseUp, its step stays): pointerup / pointercancel,
 *  lost capture, window blur, tool switch (`App.input.endGesture` in setTool), Esc and global keybinds. */
export function endGesture(e?: PointerEvent) {
    const g = gesture;
    if (!g) return;
    gesture = null;
    App.pointer.gesture = null;
    try { if (g.el.hasPointerCapture(g.id)) g.el.releasePointerCapture(g.id); } catch (_) { /* element gone */ }
    if (g.kind === 'pan') {
        App.els.workspace.style.cursor = spacePressed ? 'grab' : '';
        return;
    }
    if (g.kind === 'selection-move') {
        App.state.selection.outline = null;
        const t = g.mover.total;
        if (t.x !== 0 || t.y !== 0) App.record('moveSelection', t.x, t.y);
        App.renderOverlay();
        return;
    }
    const t = g.tool;
    const ev = e || g.last;
    App.batch(() => {
        if (t.onMouseUp) t.onMouseUp(ev);
        if (App.state.selection.active) App.state.selection.outline = null;
        if (e) track(e);
        if (t.drawUI) App.renderOverlay();
    });
}

const handlers = {
    onPointerDown(e: PointerEvent) {
        if (gesture) return;   // one gesture at a time: a second finger or pen is ignored
        if (e.button === 1 || spacePressed) {
            e.preventDefault();
            App.els.workspace.style.cursor = 'grabbing';
            const ws = App.els.workspace;
            begin({ kind: 'pan', id: e.pointerId, el: ws, startX: e.clientX, startY: e.clientY, scrollX: ws.scrollLeft, scrollY: ws.scrollTop });
            return;
        }
        if (e.target !== App.els.canvas) return;
        const t = App.getTool();
        const pos = track(e);
        // Ctrl/Cmd+drag with a selection tool moves the selection mask (the tool gets no events)
        const sel = App.state.selection;
        if (sel.active && sel.mask !== null && (e.ctrlKey || e.metaKey) && t && t.isSelectionTool) {
            App.actions.saveState('Move Selection', { pixels: [], selection: true });
            begin({ kind: 'selection-move', id: e.pointerId, el: App.els.canvas, mover: selectionMover(pos) });
            return;
        }
        if (!t) return;
        begin({ kind: 'tool', id: e.pointerId, el: App.els.canvas, tool: t, last: e });
        App.batch(() => {
            if (t.onMouseDown) t.onMouseDown(e);
            if (t.drawUI) App.renderOverlay();
        });
    },
    onPointerMove(e: PointerEvent) {
        const g = gesture;
        if (g && e.pointerId !== g.id) return;
        if (g && g.kind === 'pan') {
            App.els.workspace.scrollLeft = g.scrollX - (e.clientX - g.startX);
            App.els.workspace.scrollTop = g.scrollY - (e.clientY - g.startY);
            return;
        }
        const pos = track(e);
        if (g && g.kind === 'selection-move') {
            if (g.mover.move(pos)) App.renderOverlay();   // the mask is drawn on the overlay only
            return;
        }
        // Gesture: the tool that started it; else hover for the active tool. The tool renders what it changed
        // (pixels, previews: App.render; UI only: nothing more), the core redraws its UI once.
        const t = g ? g.tool : App.getTool();
        if (g) g.last = e;
        if (!t) return;
        App.batch(() => {
            if (t.onMouseMove) t.onMouseMove(e);
            if (t.drawUI) App.renderOverlay();
        });
    },
    onPointerUp(e: PointerEvent) {
        if (gesture && e.pointerId === gesture.id) endGesture(e);
    },
    onLostCapture(e: PointerEvent) {
        if (gesture && e.pointerId === gesture.id) endGesture();
    },
    onDoubleClick(e: MouseEvent) { const t = App.getTool(); if (t && t.onDoubleClick) t.onDoubleClick(e); },
    onContextMenu(e: MouseEvent) { e.preventDefault(); const t = App.getTool(); if (t && t.onContextMenu) t.onContextMenu(e); }
};

export function bindInput() {
    // Mouse wheel zooming
    App.els.workspace.addEventListener('wheel', (e: WheelEvent) => {
        e.preventDefault();
        const tool = App.getTool();
        if (tool && tool.onWheel && tool.onWheel(e) === true) {
            return;
        }
        App.actions.stepZoom(e.deltaY < 0 ? 1 : -1, { x: e.clientX, y: e.clientY });
    }, { passive: false });

    // Space held = pan, only in the main workspace: in a field, a dialog or a fullscreen workspace Space keeps its
    // default (types a space, presses the focused button, opens a select). A toolbar button keeps focus after a
    // click: there Space still pans and never re-clicks it.
    window.addEventListener('keydown', (e: KeyboardEvent) => {
        if (!App.utils.isMainWorkspaceActive()) return;
        if (e.key === ' ' || e.code === 'Space') {
            if (!spacePressed) {
                spacePressed = true;
                if (!gesture) App.els.workspace.style.cursor = 'grab';
            }
            e.preventDefault();
        }
    });
    window.addEventListener('keyup', (e: KeyboardEvent) => {
        if (e.key === ' ' || e.code === 'Space') {
            spacePressed = false;
            if (!gesture) App.els.workspace.style.cursor = '';
        }
    });

    // Global shortcuts come from the command table (`keys` of each command → App.keybinds)
    window.addEventListener('keydown', (e: KeyboardEvent) => {
        // Typing in a field, or a popup / fullscreen workspace is open: no tool keys (Enter = apply, +/- = zoom)
        // and no global keybinds (Esc, Delete, Ctrl+Z would act on the document behind the dialog)
        if (!App.utils.isMainWorkspaceActive()) return;
        // Esc and global keybinds (undo, select all, zoom...) first end a drag as a release
        if (gesture && (e.key === 'Escape' || App.keybinds.match(e))) endGesture();
        const tool = App.getTool();
        if (tool && tool.onKeyDown && tool.onKeyDown(e)) { e.preventDefault(); return; }
        // Global Keybinds
        App.keybinds.handle(e);
    });

    // Pointer Events for mouse, pen and touch (#main-canvas has touch-action: none, so a finger on the image draws)
    App.els.workspace.addEventListener('pointerdown', handlers.onPointerDown);
    window.addEventListener('pointermove', handlers.onPointerMove);
    window.addEventListener('pointerup', handlers.onPointerUp);
    window.addEventListener('pointercancel', handlers.onPointerUp);
    App.els.workspace.addEventListener('lostpointercapture', handlers.onLostCapture);
    window.addEventListener('blur', () => endGesture());
    // Middle-button autoscroll is a mousedown default (pointerdown's preventDefault does not stop it)
    App.els.workspace.addEventListener('mousedown', (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); });
    App.els.canvas.addEventListener('dblclick', handlers.onDoubleClick);
    App.els.workspace.addEventListener('contextmenu', handlers.onContextMenu);
    App.els.canvas.addEventListener('pointerleave', () => {
        if (gesture) return;
        App.pointer.pos = null;
        App.renderOverlay();
    });

    // Drag & Drop
    document.body.addEventListener('dragover', e => e.preventDefault());
    document.body.addEventListener('drop', e => { e.preventDefault(); App.actions.handleFiles(e.dataTransfer!.files); });

    // Global System Clipboard Events
    document.addEventListener('copy', (e: ClipboardEvent) => {
        if (!App.utils.isMainWorkspaceActive()) return;
        const selection = window.getSelection();
        if (selection && selection.toString().length > 0) { return; }
        e.preventDefault();
        App.actions.copy();
    });
    document.addEventListener('paste', (e: ClipboardEvent) => {
        if (!App.utils.isMainWorkspaceActive()) return;
        e.preventDefault();
        App.actions.paste(e);
    });
}

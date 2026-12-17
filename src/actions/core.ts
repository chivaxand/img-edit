import { App, type AppActions, type ToolId } from '~/app';
import { Layers } from '~/core/layers';
import type { HistoryEntry, HistoryScope } from '~/core/history';

// After History put an entry into App.state: canvas size, active layer, panels, render
function applyHistoryStep(entry: HistoryEntry | null) {
    if (!entry) return;
    App.actions.resizeCanvas(App.state.width, App.state.height);
    if (App.state.activeLayerId !== null) App.actions.setActiveLayer(App.state.activeLayerId);
    App.emit('layer:content');
}
import { UI } from '~/ui/ui';
import { Lib } from '~/libs/index';

export const coreActions: Pick<AppActions, 
    'saveState' | 'undo' | 'redo' | 'resizeCanvas' | 'fitCanvasToLayers' | 
    'setTool' | 'setColor' | 'download' | 'setZoom' | 
    'stepZoom' | 'exportBase64' | 'closeImage' | 'openRevertHistoryDialog'
> = {
    saveState(label?: string, scope?: HistoryScope) { App.history.push(App.state, label, scope); },

    undo() { applyHistoryStep(App.history.undo(App.state)); },

    redo() { applyHistoryStep(App.history.redo(App.state)); },

    resizeCanvas(w: string | number | null, h: string | number | null) {
        if(w) App.state.width = typeof w === 'string' ? parseInt(w) : w;
        if(h) App.state.height = typeof h === 'string' ? parseInt(h) : h;
        App.els.canvas.width = App.state.width;
        App.els.canvas.height = App.state.height;
        App.emit('canvas:resize');
    },

    fitCanvasToLayers() {
        if (App.state.layers.length === 0) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        let hasLayers = false;

        App.state.layers.forEach(l => {
            hasLayers = true;
            const r = l.x + l.width;
            const b = l.y + l.height;
            if (l.x < minX) minX = l.x;
            if (l.y < minY) minY = l.y;
            if (r > maxX) maxX = r;
            if (b > maxY) maxY = b;
        });

        if (!hasLayers || minX === Infinity) return;
        App.actions.saveState('Fit Canvas to Layers', { pixels: [] });

        const newW = Math.max(1, Math.ceil(maxX - minX));
        const newH = Math.max(1, Math.ceil(maxY - minY));
        App.state.layers.forEach(l => { l.x -= minX; l.y -= minY; });
        App.actions.resizeCanvas(newW, newH);
        App.emit('layers:structure');
        App.emit('layer:props');
    },

    setTool(t: ToolId) {
        App.input.endGesture();   // a drag in progress ends as a release before the tool changes
        const oldTool = App.getTool();
        if (oldTool && oldTool.onDeselect) oldTool.onDeselect();
        App.state.tool = t;
        App.emit('tool:change');
    },

    setColor(type: string, val: string) {
        App.state[type as 'fg' | 'bg'] = val;   // type is 'fg' or 'bg' (the color wells, api.setColor)
        document.getElementById(`${type}-wrap`)!.style.background = val;
        const l = App.utils.getActive();
        if(l && l.type === 'text' && type === 'fg') App.actions.updateLayer(l, {color: val});
    },

    download() {
        App.render({ forExport: true });
        const now = new Date();
        const secondsVal = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
        const paddedSeconds = ("00000" + secondsVal).slice(-5);
        const link = document.createElement('a');
        link.download = `img-${paddedSeconds}.png`;
        link.href = App.els.canvas.toDataURL();
        link.click();
        App.render();
        App.record('exportPNG');
    },

    setZoom(level: string | number, anchor?: { x: number; y: number }) {
        const z = Math.max(0.01, Math.min(20, typeof level === 'string' ? parseFloat(level) : level));
        const ws = App.els.workspace, cv = App.els.canvas;
        if (!ws || !cv) { App.state.zoom = z; App.emit('zoom:change'); return; }
        // Keep the document point under the anchor fixed. The canvas is centered while it is smaller than
        // the workspace, so its position is read back after the resize instead of assuming a fixed corner.
        const wr = ws.getBoundingClientRect();
        const ax = anchor ? anchor.x : wr.left + ws.clientWidth / 2;
        const ay = anchor ? anchor.y : wr.top + ws.clientHeight / 2;
        const r0 = cv.getBoundingClientRect();
        const u = (ax - r0.left) / (r0.width || 1), v = (ay - r0.top) / (r0.height || 1);
        App.state.zoom = z;
        App.emit('zoom:change');
        const r1 = cv.getBoundingClientRect();
        ws.scrollLeft += r1.left + u * r1.width - ax;
        ws.scrollTop += r1.top + v * r1.height - ay;
    },

    stepZoom(dir: number, anchor?: { x: number; y: number }) {
        const levels = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 8, 12, 16];
        const curr = App.state.zoom;
        let next = curr;
        if (dir > 0) next = levels.find(l => l > curr + 0.001) || levels[levels.length - 1];
        else {
            for (let i = levels.length - 1; i >= 0; i--) {
                if (levels[i] < curr - 0.001) { next = levels[i]; break; }
            }
            if (next === curr) next = levels[0];
        }
        App.actions.setZoom(next, anchor);
    },

    exportBase64() {
        App.render({ forExport: true });
        const data = App.els.canvas.toDataURL();
        App.render();
        App.popup!.setHtml(`
            <h3>Base64 Export</h3>
            <textarea class="ui-textarea" rows="10">${data}</textarea>
            <div class="popup-actions"><button class="btn cancel-btn" onclick="App.popup.close()">Close</button></div>
        `);
        App.popup!.show();
    },

    closeImage() {
        if (!confirm("Are you sure you want to close the current image? Unsaved changes will be lost.")) return;

        // Reset history, layers, and selections
        App.history.clear();
        App.state.layers = [];
        App.state.activeLayerId = null;
        App.state.zoom = 1;
        App.state.docMeta = null;
        App.state.filename = null;

        App.state.selection.active = false;
        App.state.selection.mask = null;
        App.state.selection.ctx = null;
        App.state.selection.layerId = null;
        App.state.selection.outline = null;

        // Restore canvas framework to default size 800x600 and seed default empty layer
        App.actions.resizeCanvas(800, 600);
        const firstLayer = App.actions.createLayer("Layer 1");
        if (firstLayer) {
            App.state.layers = [firstLayer];
            App.actions.setActiveLayer(firstLayer.id);
        }
        App.utils.centerView();
        App.actions.setTool('pointer');

        App.emit('layers:structure');
        App.emit('layer:props');
        App.render();
    },

    openRevertHistoryDialog() {
        if (App.history.stack.length === 0) {
            alert("No history states recorded yet.");
            return;
        }

        const stateOptions = App.history.stack.map((state, idx) => ({
            value: state.id,
            text: `${idx + 1}. ${state.label}`
        }));

        let selectedStateId = App.history.stack[App.history.stack.length - 1].id;

        const selectRow = UI.createSelectRow({
            label: 'Revert before', options: stateOptions, value: selectedStateId,
            onChange: (v: string) => { selectedStateId = parseInt(v, 10); }
        });

        let addCurrentActive = true;
        const addCurrentCheckbox = UI.createCheckbox({
            label: 'Add current active layer as a new layer after revert',
            value: addCurrentActive,
            onChange: (v: boolean) => { addCurrentActive = v; }
        });

        const layout = UI.createNode('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
            UI.createHint('Revert the image to a selected history state.'),
            selectRow,
            addCurrentCheckbox,
            UI.createNode('div', { className: 'popup-actions' },
                UI.createButton({ label: 'Cancel', className: 'btn cancel-btn', onClick: () => App.popup!.close() }),
                UI.createButton({ label: 'Revert', onClick: () => {
                    const chosenState = App.history.stack.find(s => s.id === selectedStateId);
                    if (!chosenState) {
                        alert("Invalid history state selected.");
                        return;
                    }
                    App.popup!.close();

                    // Save state so the revert action itself is undoable
                    App.actions.saveState(`Revert to ${chosenState.label}`);
                    App.recordNote(`Revert to ${chosenState.label}`);

                    // Copy of the current active layer before reverting
                    const activeL = App.utils.getActive();
                    const clonedActiveLayer = activeL ? Layers.clone(activeL, { id: Date.now() + Math.random(), name: `${activeL.name} (Snapshot)` }) : null;

                    // Revert to chosenState: every layer's pixels as they were then (History.materialize), copied
                    const layers = chosenState.layers.map(snap => {
                        const pixels = App.history.materialize(chosenState.id, snap.props.id, App.state);
                        return pixels ? Layers.clone({ ...snap.props, canvas: pixels } as any) : null;
                    }).filter(l => l !== null) as any[];
                    const sel = App.history.materializeSelection(chosenState.id, App.state);
                    App.state.width = chosenState.w;
                    App.state.height = chosenState.h;
                    App.state.layers = layers;
                    App.state.selection.active = sel.active && !!sel.mask;
                    App.state.selection.layerId = sel.layerId;
                    App.state.selection.mask = sel.mask ? Layers.copyCanvas(sel.mask) : null;
                    App.state.selection.ctx = App.state.selection.mask ? App.state.selection.mask.getContext('2d', { willReadFrequently: true }) : null;
                    App.state.selection.outline = null;

                    App.actions.resizeCanvas(chosenState.w, chosenState.h);

                    // Add current active layer copy back if checked
                    if (addCurrentActive && clonedActiveLayer) {
                        App.state.layers.unshift(clonedActiveLayer);
                        App.actions.setActiveLayer(clonedActiveLayer.id);
                    } else if (App.state.layers.length > 0) {
                        App.actions.setActiveLayer(App.state.layers[0].id);
                    }

                    App.emit('layers:structure');
                    App.emit('layer:props');
                    App.render();
                }})
            )
        );

        App.popup!.setHtml('<h3>Revert to History State</h3>');
        App.popup!.content.innerHTML = '';
        App.popup!.content.appendChild(layout);
        App.popup!.show();
    }
};

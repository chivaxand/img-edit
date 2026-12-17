// Undo / redo. An entry is the document BEFORE an action: always the layer list (order and props), the document size
// and the active layer id; pixels only of the layers the action may change (its scope); the selection only if it may
// change. Undo restores an entry and keeps the current state of the same scope for redo.
// Correct because undo is last-in-first-out: when entry N is restored, every later action is already undone, so a
// layer outside N's scope has the same pixels as before action N.
// Memory: a byte budget (pixel copies) instead of a fixed number of steps. No App import: actions/core.ts applies
// the side effects (canvas size, events).
import { Layers, type Layer } from '~/core/layers';
import type { AppState } from '~/app';

export interface HistoryScope {
    /** Layer ids whose pixels (canvas content or size) the action may change; 'all' = every layer */
    pixels: number[] | 'all';
    /** The action may change the selection (mask, owner, active) */
    selection?: boolean;
}

/** Everything: actions that replace layers, change several of them or clear the selection. */
export const SCOPE_ALL: HistoryScope = { pixels: 'all', selection: true };

interface SelectionSnap { active: boolean; layerId: number | null; mask: HTMLCanvasElement | null }

export interface HistoryEntry {
    id: number;
    label: string;
    w: number;
    h: number;
    activeLayerId: number | null;
    /** Top → bottom. `props` is a shallow copy (its canvas/ctx are not used); `pixels` only for layers in scope */
    layers: Array<{ props: Layer; pixels: HTMLCanvasElement | null }>;
    /** null: the selection was not in scope */
    selection: SelectionSnap | null;
    scope: HistoryScope;
    bytes: number;
    /** debugVerify only: fingerprint of the whole document this entry stands for */
    check?: string[];
}

const canvasBytes = (c: HTMLCanvasElement | null) => c ? c.width * c.height * 4 : 0;

/** FNV-1a over the RGBA pixels (debug check only). */
function pixelHash(c: HTMLCanvasElement | null): string {
    if (!c || !c.width || !c.height) return 'none';
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    let h = 0x811c9dc5;
    for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 0x01000193); }
    return c.width + 'x' + c.height + ':' + (h >>> 0).toString(16);
}

/** Whole-document fingerprint: what undo/redo must give back exactly (debug check only). */
export function documentFingerprint(state: AppState): string[] {
    const out = [`doc ${state.width}x${state.height}`];
    state.layers.forEach(l => {
        const props = ['type', 'name', 'visible', 'opacity', 'blend', 'x', 'y', 'width', 'height'].map(k => String(l[k])).join(',');
        out.push(`layer ${l.id} ${props} ${pixelHash(l.canvas)}`);
    });
    const s = state.selection;
    out.push(`selection ${s.active} ${s.layerId} ${pixelHash(s.mask)}`);
    return out;
}
const inScope = (scope: HistoryScope, id: number) => scope.pixels === 'all' || scope.pixels.indexOf(id) >= 0;

function snapSelection(state: AppState): SelectionSnap {
    const s = state.selection;
    return { active: s.active, layerId: s.layerId, mask: s.mask ? Layers.copyCanvas(s.mask) : null };
}

export class History {
    /** Undo entries, oldest first */
    stack: HistoryEntry[] = [];
    /** Redo entries, the next redo last */
    redoStack: HistoryEntry[] = [];
    /** Pixel copies (undo + redo) are kept within this many bytes; the oldest undo steps are dropped first */
    budgetBytes = 512 * 1024 * 1024;
    /** Hard cap on steps (props copies are small but not free) */
    maxEntries = 200;
    /** Debug: every entry keeps a whole-document fingerprint and undo/redo compare the result with it; a mismatch
     *  (an action changed something outside its declared scope) is logged and kept in `checkFailures`. Slow. */
    debugVerify = false;
    checkFailures: string[] = [];
    private counter = 0;
    private groupDepth = 0;
    private groupEntry: HistoryEntry | null = null;
    private groupLabel = '';

    constructor(private onChange: () => void = () => {}) {}

    get bytes() {
        let b = 0;
        this.stack.forEach(e => b += e.bytes);
        this.redoStack.forEach(e => b += e.bytes);
        return b;
    }

    /** Snapshot of the current document for `scope` (used for undo and redo entries). */
    snapshot(state: AppState, label: string, scope: HistoryScope): HistoryEntry {
        let bytes = 0;
        const layers = state.layers.map(l => {
            const pixels = inScope(scope, l.id) ? Layers.copyCanvas(l.canvas) : null;
            bytes += canvasBytes(pixels);
            return { props: { ...l }, pixels };
        });
        const selection = scope.selection ? snapSelection(state) : null;
        bytes += canvasBytes(selection ? selection.mask : null);
        const entry: HistoryEntry = { id: ++this.counter, label, w: state.width, h: state.height, activeLayerId: state.activeLayerId, layers, selection, scope, bytes };
        if (this.debugVerify) entry.check = documentFingerprint(state);
        return entry;
    }

    /** Call BEFORE the action changes anything. Inside a group the first push makes the entry, later ones add to its scope. */
    push(state: AppState, label: string | undefined, scope: HistoryScope = SCOPE_ALL) {
        this.redoStack = [];
        if (this.groupDepth > 0) {
            if (!this.groupEntry) {
                this.groupEntry = this.snapshot(state, this.groupLabel, scope);
                this.stack.push(this.groupEntry);
            } else {
                this.extend(this.groupEntry, state, scope);
            }
        } else {
            const stateId = this.counter + 1;
            this.stack.push(this.snapshot(state, label || `Action ${stateId}`, scope));
        }
        this.trim();
        this.onChange();
    }

    /** Adds to a group entry what a later action of the group may change: pixels of layers that existed at the group
     *  start and were not in scope yet (unchanged until now, so the current pixels are the "before" pixels). */
    private extend(entry: HistoryEntry, state: AppState, scope: HistoryScope) {
        entry.layers.forEach(snap => {
            if (snap.pixels || !inScope(scope, snap.props.id)) return;
            const live = state.layers.find(l => l.id === snap.props.id);
            if (!live) return;
            snap.pixels = Layers.copyCanvas(live.canvas);
            entry.bytes += canvasBytes(snap.pixels);
        });
        if (scope.selection && !entry.selection) {
            entry.selection = snapSelection(state);
            entry.bytes += canvasBytes(entry.selection.mask);
        }
        const ids = entry.scope.pixels === 'all' || scope.pixels === 'all' ? 'all' : entry.scope.pixels.concat(scope.pixels);
        entry.scope = { pixels: ids, selection: !!(entry.scope.selection || scope.selection) };
    }

    /** Actions between begin and end make one undo step (macro run). Nesting allowed. */
    begin(label: string) {
        if (this.groupDepth++ === 0) { this.groupEntry = null; this.groupLabel = label; }
    }
    end() {
        if (this.groupDepth > 0 && --this.groupDepth === 0) this.groupEntry = null;
    }

    canUndo() { return this.stack.length > 0; }
    canRedo() { return this.redoStack.length > 0; }

    /** Restores the last entry into `state`; the current state of the same scope goes to redo. Returns the entry. */
    undo(state: AppState): HistoryEntry | null {
        const entry = this.stack.pop();
        if (!entry) return null;
        this.redoStack.push(this.snapshot(state, entry.label, entry.scope));
        this.restore(state, entry);
        this.verify('undo', entry, state);
        this.trim();
        this.onChange();
        return entry;
    }

    redo(state: AppState): HistoryEntry | null {
        const entry = this.redoStack.pop();
        if (!entry) return null;
        this.stack.push(this.snapshot(state, entry.label, entry.scope));
        this.restore(state, entry);
        this.verify('redo', entry, state);
        this.trim();
        this.onChange();
        return entry;
    }

    clear() {
        this.stack = [];
        this.redoStack = [];
        this.groupDepth = 0;
        this.groupEntry = null;
        this.onChange();
    }

    /** Pixels of a layer as they were at entry `entryId` (before its action), or null. Shared canvas: do not draw on it. */
    materialize(entryId: number, layerId: number, state: AppState): HTMLCanvasElement | null {
        const i = this.stack.findIndex(e => e.id === entryId);
        if (i < 0) return null;
        for (let k = i; k < this.stack.length; k++) {
            const snap = this.stack[k].layers.find(x => x.props.id === layerId);
            if (!snap) return null;
            if (snap.pixels) return snap.pixels;
        }
        const live = state.layers.find(l => l.id === layerId);
        return live ? live.canvas : null;
    }

    /** Selection as it was at entry `entryId` (mask not copied). */
    materializeSelection(entryId: number, state: AppState): SelectionSnap {
        const i = this.stack.findIndex(e => e.id === entryId);
        for (let k = Math.max(0, i); i >= 0 && k < this.stack.length; k++) {
            const sel = this.stack[k].selection;
            if (sel) return sel;
        }
        return { active: state.selection.active, layerId: state.selection.layerId, mask: state.selection.mask };
    }

    /** Puts an entry into `state` (layers, selection, size, active id). The entry's canvases move into the document. */
    private restore(state: AppState, entry: HistoryEntry) {
        const current: Record<number, Layer> = {};
        state.layers.forEach(l => current[l.id] = l);
        state.layers = entry.layers.map(snap => {
            const live = current[snap.props.id];
            const l: Layer = live || ({ ...snap.props } as Layer);
            Object.keys(snap.props).forEach(k => { if (k !== 'canvas' && k !== 'ctx') l[k] = snap.props[k]; });
            if (snap.pixels) {
                Layers.setCanvas(l, snap.pixels);
            } else if (!live) {
                // Only with a too narrow scope: the layer is gone and its pixels were not kept
                console.error(`History: layer ${snap.props.id} missing and not in the scope of "${entry.label}"`);
            } else {
                const def = Layers.get(l.type);   // derived canvases (text) follow their restored props
                if (def && def.update && l.type !== 'raster') def.update(l, {});
            }
            return l;
        });
        if (entry.selection) {
            const s = state.selection;
            s.active = entry.selection.active;
            s.layerId = entry.selection.layerId;
            s.mask = entry.selection.mask;
            s.ctx = entry.selection.mask ? entry.selection.mask.getContext('2d', { willReadFrequently: true }) : null;
            s.outline = null;
        }
        state.width = entry.w;
        state.height = entry.h;
        if (entry.activeLayerId !== null && state.layers.some(l => l.id === entry.activeLayerId)) state.activeLayerId = entry.activeLayerId;
        else if (!state.layers.some(l => l.id === state.activeLayerId)) state.activeLayerId = state.layers.length ? state.layers[0].id : null;
    }

    private verify(kind: string, entry: HistoryEntry, state: AppState) {
        if (!entry.check) return;
        const now = documentFingerprint(state);
        const diff = entry.check.filter(x => now.indexOf(x) < 0).concat(now.filter(x => entry.check!.indexOf(x) < 0).map(x => 'now: ' + x));
        if (diff.length) {
            const msg = `History check failed after ${kind} of "${entry.label}": ${diff.join(' | ')}`;
            this.checkFailures.push(msg);
            console.error(msg);
        }
    }

    private trim() {
        let total = this.bytes;
        while (this.stack.length > 1 && (total > this.budgetBytes || this.stack.length + this.redoStack.length > this.maxEntries)) {
            const dropped = this.stack.shift()!;
            total -= dropped.bytes;
        }
    }
}

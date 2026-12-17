// Filter menu entry (runFilter) and the preview dialog (showFilterDialog).
import { App } from '~/app';
import { UI } from '~/ui/ui';
import type { Layer } from '~/core/layers';
import { Filters, type FilterDef, type FilterDialog, type CanvasPoint, type CanvasPointerHandlers, type ParamRows } from '~/core/filter-registry';
import { FilterEngine, type FilterDraft } from '~/core/filter-engine';
import { FilterWorker } from '~/core/filter-worker';
import { cloneValues } from '~/core/filter-params';
import { buildParams } from '~/ui/filter-params';

/** A preview slower than this waits for the mouse release while a control is dragged (showFilterDialog). */
const SLOW_PREVIEW_MS = 100;

export function runFilter(id: string) {
    const def = Filters.registry[id];
    if (!def) return console.error(`Filter ${id} not found`);
    
    const l = App.utils.getActive();
    if(!l || !App.utils.layerIs(l, 'filterable')) { alert('This layer type cannot be filtered. Rasterize it first.'); return; }

    if (def.effects?.selection === 'required' && !FilterEngine.resolveSelection(l)) { alert('Select an area on this layer first.'); return; }

    if (def.fullscreen) {
        // Interactive result is not replayable → not recorded; history is saved by the workspace on Apply
        FilterEngine.applyEffect(l, def, {}, false);
        return;
    }

    if(!def.params && !def.ui) {
        const scope = FilterEngine.historyScope(def, l);
        if (!scope) return;   // writes nothing
        App.actions.saveState(def.name, scope);
        FilterEngine.applyFinal(l, def, {}, true);
        return;
    }
    showFilterDialog(def, l);
}


/** Previews run on a fresh draft (FilterEngine.createDraft) shown by App.render: the real document is not touched
 *  until Apply, so Cancel only drops the draft. Apply applies to the real document (history step, macro line).
 *  Pixel filters compute previews and Apply in the filter worker (core/filter-worker.ts) unless `mainThreadOnly`. */
export function showFilterDialog(def: FilterDef, layer: Layer) {
    const writes = FilterEngine.writesOf(def);
    const p = App.popup!;
    const session = writes === 'pixels' ? FilterWorker.open(def, layer) : null;
    const inWorker = (vals: any) => !!session && session.accepts(vals);
    let workerDraft: FilterDraft | null = null;   // one draft reused for every worker result
    let committing = false;                        // Apply is waiting for the worker: no more previews
    let previewInWorker = false;                   // the latest preview went to the worker (else its results are stale)

    // Slow-preview guard: while a mouse button is held inside the dialog (slider, angle dial, custom control) and
    // the last preview took longer than SLOW_PREVIEW_MS, only the latest values are kept and computed once on release.
    // The time is measured on the real image, so the same filter stays live on small images.
    let lastPreviewMs = 0;
    let pointerHeld = false;
    let pendingValues: any = null;
    const onPointerDown = () => { pointerHeld = true; };
    const onPointerUp = () => {
        if (!pointerHeld) return;
        pointerHeld = false;
        // A slider's 'change' (released) usually calls preview itself right after pointerup; run the kept values only if nothing did
        setTimeout(() => {
            if (!pendingValues) return;
            const v = pendingValues;
            pendingValues = null;
            runPreview(v);
        }, 0);
    };
    p.window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerUp, true);

    // Clear the draft, overlay, the filter's own cleanup (dlg.onDispose) and the guard listeners on close
    const disposers: Array<() => void> = [];
    let closed = false;
    const originalClose = p.close.bind(p);
    p.close = () => {
        closed = true;
        if (session) session.close();
        disposers.splice(0).forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
        App.state.filterDraft = null;
        App.state.customOverlay = null;
        p.window.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('pointerup', onPointerUp, true);
        pendingValues = null;
        p.close = originalClose;
        originalClose();
        App.render();
    };

    p.setHtml(`
        <h2>${def.name}</h2>
        <div id="filter-ui-root"></div>
        <div id="filter-status" style="display:none; font-size:11px; color:#aaa; margin:4px 0 8px;"></div>
        <div class="popup-actions" style="justify-content:space-between; align-items:center;">
            <div style="display:flex; gap:15px; align-items:center;">
                <label class="ui-checkbox-label" style="font-size:13px; margin:0;">
                    <input type="checkbox" id="chk-preview" class="ui-checkbox" checked> Preview
                </label>
                <label class="ui-checkbox-label" style="font-size:13px; margin:0;">
                    <input type="checkbox" id="chk-new-layer" class="ui-checkbox"> New layer
                </label>
            </div>
            <div style="display:flex; gap:10px;">
                <button class="btn cancel-btn" id="btn-cancel">Cancel</button>
                <button class="btn" id="btn-ok">Apply</button>
            </div>
        </div>
    `);

    if (def.dialogOptions) {
        p.setWidth(def.dialogOptions.width, def.dialogOptions.maxWidth);
    }

    const root = p.getById('filter-ui-root')!;
    const chkPreview = p.getById('chk-preview') as HTMLInputElement;
    // The dialog owns the values (a deep copy of the defaults): rows, ui() code, previews and Apply all use this object
    const values: any = cloneValues(def.defaults || {});
    let isPreview = true;

    const runPreview = (vals: any) => {
        const t0 = performance.now();
        if (writes === 'none') { lastPreviewMs = 0; return; }   // analysis-only filter: nothing changes
        previewInWorker = isPreview && inWorker(vals);
        if (previewInWorker) { session!.request(vals); return; }   // the result arrives in onResult
        if (isPreview) {
            const draft = FilterEngine.createDraft(layer, writes);
            App.state.filterDraft = draft;
            FilterEngine.applyEffect(draft.layers.get(layer.id)!, def, vals, false, draft);
        } else {
            App.state.filterDraft = null;
            App.render();
        }
        lastPreviewMs = performance.now() - t0;
    };

    if (session) {
        session.onBusy = busy => p.setStatus(busy ? 'Computing...' : '');   // in the title bar: the footer stays put
        session.onResult = data => {
            if (closed || !isPreview || committing || !previewInWorker) return;
            if (!workerDraft) workerDraft = FilterEngine.createDraft(layer, writes);
            const dl = workerDraft.layers.get(layer.id)!;
            dl.ctx.putImageData(new ImageData(new Uint8ClampedArray(data), dl.canvas.width, dl.canvas.height), 0, 0);
            App.state.filterDraft = workerDraft;
            App.render();
        };
        session.onFail = () => { if (!closed && !committing) runPreview(values); };   // continue on the main thread
    }

    const hooks = {
        preview: (vals: any) => {
            if (committing) return;
            // Worker previews are always live (latest values win); the guard is for main-thread previews only
            if (pointerHeld && lastPreviewMs > SLOW_PREVIEW_MS && !inWorker(vals)) { pendingValues = vals; return; }
            pendingValues = null;
            runPreview(vals);
        },
        commit: (vals: any) => {
            if (committing) return;
            pendingValues = null;
            const chkNewLayer = p.getById('chk-new-layer') as HTMLInputElement;
            const newLayer = !!(chkNewLayer && chkNewLayer.checked);
            const scope = FilterEngine.historyScope(def, layer, newLayer);
            if (!scope) { p.close(); return; }   // writes nothing: no undo step, no macro line

            // result: pixels from the worker for exactly these values; null = compute here (main thread)
            const finish = (result: Uint8ClampedArray | null) => {
                if (closed) return;   // Cancel while waiting
                App.state.filterDraft = null;
                App.actions.saveState(def.name, scope);
                const v = newLayer ? { ...vals, _newLayer: true } : vals;
                FilterEngine.applyFinal(layer, def, v, true, result);
                p.close();
            };
            if (!inWorker(vals)) { finish(null); return; }
            // Wait for the worker (the last preview is reused when its values match); Cancel stays available
            committing = true;
            (p.getById('btn-ok') as HTMLButtonElement).disabled = true;
            session!.finalResult(vals).then(finish);
        }
    };
    
    chkPreview.onchange = (e: Event) => {
        isPreview = (e.target as HTMLInputElement).checked;
        hooks.preview(values);
    };

    // Pointer over the main image: the dialog's full-screen overlay already gets every event outside the window
    let pointer: CanvasPointerHandlers | null = null;
    const pointAt = (e: MouseEvent): CanvasPoint => {
        const pos = App.utils.getPos(e);
        const lx = Math.floor(App.utils.toLocal(layer, pos.x, 'x'));
        const ly = Math.floor(App.utils.toLocal(layer, pos.y, 'y'));
        const inside = lx >= 0 && ly >= 0 && lx < layer.canvas.width && ly < layer.canvas.height;
        const color = inside ? Array.from(layer.ctx.getImageData(lx, ly, 1, 1).data) as [number, number, number, number] : null;
        return { x: pos.x, y: pos.y, lx, ly, inside, color, event: e };
    };
    const statusEl = p.getById('filter-status') as HTMLElement;
    const rowSets: ParamRows[] = [];

    const dlg: FilterDialog<any> = {
        values,
        layer,
        popup: p,
        set(patch, opts) {
            Object.assign(values, patch);
            dlg.refresh();
            if (!opts || opts.preview !== false) dlg.preview();
        },
        preview() { if (!closed) hooks.preview(values); },
        params(target, specs) {
            const rows = buildParams(target, specs, dlg);
            rowSets.push(rows);
            return rows;
        },
        refresh() { rowSets.forEach(r => r.refresh()); },
        status(text) { statusEl.textContent = text; statusEl.style.display = text ? 'block' : 'none'; },
        onDispose(fn) { disposers.push(fn); },
        overlay(draw) { App.state.customOverlay = draw; App.render(); },
        canvasPointer(handlers, cursor = 'crosshair') {
            pointer = handlers;
            if (!handlers) { p.setOverlayEvents(null); return; }
            p.setOverlayEvents({
                mousemove: e => { if (pointer && pointer.move) pointer.move(pointAt(e as MouseEvent)); },
                mousedown: e => { if (pointer && pointer.down) pointer.down(pointAt(e as MouseEvent)); },
                mouseup: e => { if (pointer && pointer.up) pointer.up(pointAt(e as MouseEvent)); }
            }, cursor);
        },
        pickPoint(cursor = 'crosshair') {
            return new Promise<CanvasPoint | null>(resolve => {
                const before = pointer;
                let done = false;
                const finish = (pt: CanvasPoint | null) => {
                    if (done) return;
                    done = true;
                    window.removeEventListener('keydown', onKey, true);
                    if (!closed) dlg.canvasPointer(before);
                    resolve(pt);
                };
                // Esc ends picking only (capture phase, before the dialog's own Esc closes it)
                const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(null); } };
                window.addEventListener('keydown', onKey, true);
                disposers.push(() => finish(null));
                dlg.canvasPointer({ move: before ? before.move : undefined, down: pt => { pt.event.preventDefault(); finish(pt); } }, cursor);
            });
        },
        commit() { hooks.commit(values); },
        cancel() { p.close(); }
    };

    if (def.ui) {
        // `ui` builds anything in root; the first preview runs after it (values may be set from the layer there)
        setTimeout(() => { if (closed) return; def.ui!.call(def, root, dlg); dlg.preview(); }, 1);
    } else if (def.params) {
        dlg.params(root, def.params);
        dlg.preview();
    }

    p.onClick('btn-ok', () => hooks.commit(values));
    p.onClick('btn-cancel', () => {
        p.close();   // drops the draft and renders the untouched document
    });
    p.show();
}

// Applying filters: selection ownership, masking, New layer, recording, declared after-effects.
// Menu entry and dialog: ui/filter-dialog.ts. Definitions: core/filter-registry.ts.
import { App } from '~/app';
import { Layers, type Layer } from '~/core/layers';
import type { FilterContext, FilterDef, FilterEffects } from '~/core/filter-registry';
import { SCOPE_ALL, type HistoryScope } from '~/core/history';
import { fillDefaults } from '~/core/filter-params';
import { processMasked } from '~/core/filter-pixels';

/** Preview state of a filter dialog: copies of the layers the filter may write (by layer id) and the document size.
 *  `App.render` shows it instead of the real layers; the real document stays untouched until Apply. */
export interface FilterDraft {
    layers: Map<number, Layer>;
    width: number;
    height: number;
}


export const FilterEngine = {
    /** What the filter may write: declared on unified defs, pixels (default) or nothing on pixel/css defs. */
    writesOf(def: FilterDef): FilterEffects['writes'] {
        if (def.mode === 'unified') return def.effects.writes;
        return (def.effects && def.effects.writes) || 'pixels';
    },

    /** History scope of a final apply on `layer`, from the declared effects; null = writes nothing (no undo step). */
    historyScope(def: FilterDef, layer: Layer, newLayer = false): HistoryScope | null {
        const writes = FilterEngine.writesOf(def);
        if (writes === 'none') return null;
        if (writes === 'document') return SCOPE_ALL;
        const dropsSelection = !!(def.effects && def.effects.selectionAfter === 'drop');
        return { pixels: [layer.id], selection: dropsSelection || newLayer };
    },

    /** Fresh draft from the real document: the target layer, or every layer when the filter writes the document. */
    createDraft(target: Layer, writes: FilterEffects['writes']): FilterDraft {
        const layers = new Map<number, Layer>();
        const source = writes === 'document' ? App.state.layers : [target];
        source.forEach(l => layers.set(l.id, Layers.clone(l)));
        return { layers, width: App.state.width, height: App.state.height };
    },

    /** Selection owned by `layer` and matching its pixel size, else null: a foreign or stale mask is never used. */
    resolveSelection(layer: Layer): { mask: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
        const s = App.state.selection;
        if (!s.active || !s.mask || !s.ctx || s.layerId !== layer.id) return null;
        if (s.mask.width !== layer.canvas.width || s.mask.height !== layer.canvas.height) return null;
        return { mask: s.mask, ctx: s.ctx };
    },

    /** Final apply (dialog Apply, filters without a dialog, macro replay) = applyEffect + the declared after-effects.
     *  Previews call applyEffect only, so Cancel still finds the selection. `result`: pixels already computed by the
     *  filter worker for these values (pixel filters, see applyEffect). */
    applyFinal(l: Layer, def: FilterDef, values: any, record: boolean, result: Uint8ClampedArray | null = null) {
        if (def.effects?.selection === 'required' && !FilterEngine.resolveSelection(l)) throw new Error(`${def.name}: select an area on the active layer first`);
        const sel = App.state.selection;
        const owner = App.state.layers.find(x => x.id === sel.layerId);
        const ownerCanvas = owner ? owner.canvas : null;
        const target = FilterEngine.applyEffect(l, def, values, record, null, result);
        if (def.effects?.selectionAfter === 'drop') {
            // The mask is in its layer's pixels: stale once that layer was the target or got a new canvas
            const now = App.state.layers.find(x => x.id === sel.layerId);
            if (now && (now === target || (now === owner && now.canvas !== ownerCanvas))) App.actions.dropSelection();
        }
    },

    /** Applies to layer `l`. With a draft (dialog preview) `l` is the draft's copy, nothing real changes and nothing is recorded.
     *  `result` (pixel filters): the target's new pixels, already masked, computed by the filter worker; used instead of
     *  running `process` when it has the target's pixel size. */
    applyEffect(l: Layer, def: FilterDef, values: any, record = true, draft: FilterDraft | null = null,
                result: Uint8ClampedArray | null = null): Layer {
        const startTime = performance.now();
        // Keys missing in values (macro written before a parameter existed, or partial api.applyFilter) come from defaults
        if (values && def.defaults) fillDefaults(values, def.defaults);
        let targetLayer = l;
        const hasNewLayer = values && values._newLayer;
        
        if (hasNewLayer) {
            const newL = Layers.clone(l, { id: Date.now() + Math.random(), name: `${l.name} (${def.name})` });

            // Ensure selection moves with the new layer
            if (App.state.selection.layerId === l.id) {
                App.state.selection.layerId = newL.id;
            }

            // Insert above original layer
            const idx = App.state.layers.indexOf(l);
            if (idx >= 0) {
                App.state.layers.splice(idx, 0, newL);
            } else {
                App.state.layers.unshift(newL);
            }

            App.actions.setActiveLayer(newL.id);   // part of api.applyFilter(..., { newLayer: true }): no line of its own
            targetLayer = newL;
        }

        const owned = FilterEngine.resolveSelection(targetLayer);
        const context: FilterContext = {
            layer: targetLayer,
            values: values,
            selection: {
                active: !!owned,
                mask: owned ? owned.mask : null,
                ctx: owned ? owned.ctx : null
            },
            layers: draft ? App.state.layers.map(x => draft.layers.get(x.id) || x) : App.state.layers,
            width: draft ? draft.width : App.state.width,
            height: draft ? draft.height : App.state.height,
            setDocSize: draft ? (w, h) => { draft.width = w; draft.height = h; } : (w, h) => App.actions.resizeCanvas(w, h),
            processPixels: (fn) => FilterEngine.processPixels(targetLayer, fn)
        };

        const masked = def.effects?.selection !== 'ignore';
        if (def.mode === 'unified' && def.apply) {
            def.apply(context);
        } else if (def.mode === 'css') {
            const tmp = document.createElement('canvas');
            tmp.width = targetLayer.canvas.width; tmp.height = targetLayer.canvas.height;
            tmp.getContext('2d')!.drawImage(targetLayer.canvas, 0, 0);
            const filtered = document.createElement('canvas');
            filtered.width = targetLayer.width; filtered.height = targetLayer.height;
            const fCtx = filtered.getContext('2d')!;
            fCtx.filter = def.filter!(values);
            fCtx.drawImage(tmp, 0, 0);
            fCtx.filter = 'none';
            FilterEngine.processPixels(targetLayer, (data: Uint8ClampedArray, w: number, h: number) => {
                const fData = fCtx.getImageData(0,0,w,h).data;
                for(let i=0; i<data.length; i++) data[i] = fData[i];
            }, masked);
        } 
        else if (def.mode === 'pixel' && def.process) {
            const cw = targetLayer.canvas.width, ch = targetLayer.canvas.height;
            if (result && result.length === cw * ch * 4) {
                targetLayer.ctx.putImageData(new ImageData(new Uint8ClampedArray(result), cw, ch), 0, 0);
            } else {
                FilterEngine.processPixels(targetLayer, (data: Uint8ClampedArray, w: number, h: number) => def.process!(data, w, h, values), masked);
            }
        }

        if (record) {
            // Filter out transient or non-serializable parameters before recording
            const cleanValues: Record<string, any> = {};
            for (const key in values) {
                if (key.startsWith('orig') || key.startsWith('_') || values[key] instanceof HTMLCanvasElement || values[key] instanceof HTMLElement) {
                    continue;
                }
                cleanValues[key] = values[key];
            }
            const filterId = def.id || 'unknown';
            App.record('applyFilter', filterId, cleanValues, hasNewLayer ? { newLayer: true } : undefined);
        }

        App.render();
        if (!draft) App.ui.refreshLayers();   // thumbnails show the real layers: only after real changes

        const duration = performance.now() - startTime;
        if (duration > 200) {
            console.log(`Filter ${def.name} took ${(duration).toFixed(1)} ms`);
        }
        return targetLayer;
    },

    processPixels(layer: Layer, fn: Function, masked = true) {
        const w = layer.canvas.width, h = layer.canvas.height;
        const imgData = layer.ctx.getImageData(0, 0, w, h);
        // Mask: only a selection owned by this layer with its pixel size
        const owned = masked ? FilterEngine.resolveSelection(layer) : null;
        const mask = owned ? owned.ctx.getImageData(0, 0, w, h).data : null;
        processMasked(imgData.data, w, h, mask, fn as (data: Uint8ClampedArray, w: number, h: number) => void);
        layer.ctx.putImageData(imgData, 0, 0);
    },
};

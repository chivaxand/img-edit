import { App, type AppActions } from '~/app';
import { UI } from '~/ui/ui';
import { Lib } from '~/libs/index';
import { Layers, type Layer } from '~/core/layers';
import { selectionEdges } from '~/core/overlay';
import { Commands } from '~/core/commands';

export const selectionActions: Pick<AppActions,
    'deselect' | 'dropSelection' | 'selectAll' | 'selectPolygon' | 'selectRect' | 'deleteSelection' | 'inverseSelection' | 'updateSelectionOutline' |
    'saveSelection' | 'loadSelection' | 'openSaveSelectionDialog' | 'openLoadSelectionDialog'
> = {
    deselect() {
        if (App.state.selection.active) {
            App.actions.saveState("Deselect", { pixels: [], selection: true });
        }
        App.actions.dropSelection();
    },

    dropSelection() {
        const sel = App.state.selection;
        sel.active = false; sel.mask = null; sel.ctx = null; sel.layerId = null; sel.outline = null;
        App.render();
    },

    // Fill a polygon (active layer pixel coords) into the selection mask; used by the lasso tools and api.lassoSelect
    selectPolygon(points: { x: number; y: number }[], mode: 'new' | 'add' | 'sub' = 'new') {
        const l = App.utils.getActive();
        if (!l) return;

        App.actions.saveState('Lasso Select', { pixels: [], selection: true });

        const sel = App.state.selection;
        if (!sel.mask || sel.layerId !== l.id) {
            const { canvas: mask, ctx: mCtx } = Layers.newCanvas(l.canvas.width, l.canvas.height);
            sel.layerId = l.id;
            sel.mask = mask;
            sel.ctx = mCtx;
            sel.outline = null;
        }

        const ctx = sel.ctx!;
        ctx.save();
        if (mode === 'new') {
            ctx.clearRect(0, 0, l.canvas.width, l.canvas.height);
            sel.active = true;
        } else if (mode === 'add') {
            sel.active = true;
        } else {
            ctx.globalCompositeOperation = 'destination-out';
        }
        ctx.fillStyle = '#ffffff';
        if (points.length > 0) {
            ctx.beginPath();
            ctx.moveTo(points[0].x, points[0].y);
            for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();

        sel.outline = null;
        App.render();
    },

    selectRect(x: number, y: number, w: number, h: number, mode: 'new' | 'add' | 'sub' = 'new') {
        const l = App.utils.getActive();
        if (!l || w < 1 || h < 1) return;
        App.actions.saveState('Rectangle Select', { pixels: [], selection: true });
        const sel = App.state.selection;
        // The mask lives in the active layer's pixels: a mask of another layer is replaced
        if (!sel.mask || sel.layerId !== l.id) {
            sel.layerId = l.id;
            const { canvas: mask, ctx: mCtx } = Layers.newCanvas(l.canvas.width, l.canvas.height);
            sel.mask = mask;
            sel.ctx = mCtx;
        }
        // Document rect → layer pixels
        const lx = App.utils.toLocal(l, x, 'x');
        const ly = App.utils.toLocal(l, y, 'y');
        const lw = w * (l.canvas.width / l.width);
        const lh = h * (l.canvas.height / l.height);
        const ctx = sel.ctx!;
        ctx.fillStyle = '#ffffff';
        if (mode === 'sub') {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillRect(lx, ly, lw, lh);
            ctx.globalCompositeOperation = 'source-over';
        } else {
            if (mode === 'new') ctx.clearRect(0, 0, l.canvas.width, l.canvas.height);
            ctx.fillRect(lx, ly, lw, lh);
            sel.active = true;
        }
        sel.outline = null;
        App.render();
    },

    selectAll() {
        const l = App.utils.getActive();
        if (!l) return;
        App.actions.saveState("Select All", { pixels: [], selection: true });

        if (!App.state.selection.mask || App.state.selection.layerId !== l.id) {
            App.state.selection.layerId = l.id;
            const { canvas: mask, ctx: mCtx } = Layers.newCanvas(l.canvas.width, l.canvas.height);
            App.state.selection.mask = mask;
            App.state.selection.ctx = mCtx;
            App.state.selection.outline = null;
        }

        const mCtx = App.state.selection.ctx!;
        const imgData = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height);
        const data = imgData.data;
        const maskData = mCtx.createImageData(l.canvas.width, l.canvas.height);
        const mData = maskData.data;

        // Copy alpha channel values directly to select layer content boundary
        for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            mData[i] = 255;
            mData[i + 1] = 255;
            mData[i + 2] = 255;
            mData[i + 3] = a;
        }

        mCtx.putImageData(maskData, 0, 0);

        App.state.selection.active = true;
        App.state.selection.outline = null;
        App.actions.updateSelectionOutline();
        App.render();
    },

    deleteSelection() {
        const sel = App.state.selection;
        if (!sel.active || !sel.mask) return;
        const l = App.utils.getActive();
        if (!l || !l.visible || l.id !== sel.layerId) return;
        if (l.type === 'text') { alert('Rasterize text layer to delete selection.'); return; }
        App.actions.saveState("Delete Selection", { pixels: [App.state.selection.layerId as number] });
        l.ctx.save();
        l.ctx.globalCompositeOperation = 'destination-out';
        l.ctx.drawImage(sel.mask, 0, 0);
        l.ctx.restore();
        sel.outline = null;
        App.emit('layer:content');
    },

    inverseSelection() {
        App.actions.saveState("Inverse Selection", { pixels: [], selection: true });
        const sel = App.state.selection;
        if (!sel.active || !sel.mask) {
            const l = App.utils.getActive();
            if (!l) return;
            const { canvas: maskCanvas, ctx: mCtx } = Layers.newCanvas(l.canvas.width, l.canvas.height);
            mCtx.fillStyle = 'rgba(255, 255, 255, 255)';
            mCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
            sel.active = true;
            sel.mask = maskCanvas;
            sel.ctx = mCtx;
            sel.layerId = l.id;
            sel.outline = null;
            App.actions.updateSelectionOutline();
            App.render();
            return;
        }

        const w = sel.mask.width;
        const h = sel.mask.height;
        const maskCtx = sel.mask.getContext('2d')!;
        const imgData = maskCtx.getImageData(0, 0, w, h);
        const data = imgData.data;

        for (let i = 0; i < data.length; i += 4) {
            data[i + 3] = 255 - data[i + 3];
            data[i] = 255;
            data[i + 1] = 255;
            data[i + 2] = 255;
        }

        maskCtx.putImageData(imgData, 0, 0);
        sel.outline = null;
        App.actions.updateSelectionOutline();
        App.render();
    },

    /** Rebuilds the marching-ants edges of the mask (`selection.outline`); App.renderOverlay calls it when null. */
    updateSelectionOutline() {
        const sel = App.state.selection;
        if (!sel.active || !sel.mask) return;
        sel.outline = selectionEdges(sel.mask);
    },

    saveSelection(mode: 'content' | 'mask' = 'content', inverse: boolean = false) {
        const sel = App.state.selection;
        if (!sel.active || !sel.mask) {
            alert("No active selection to save.");
            return;
        }
        const selLayer = App.state.layers.find(x => x.id === sel.layerId);
        const activeLayer = App.utils.getActive();

        if (mode === 'content') {
            const l = activeLayer || selLayer;
            if (!l) return;
            const { canvas: c, ctx } = Lib.canvas.create(l.canvas.width, l.canvas.height);
            ctx.drawImage(l.canvas, 0, 0);
            ctx.globalCompositeOperation = inverse ? 'destination-out' : 'destination-in';
            
            const offX = selLayer ? (selLayer.x - l.x) : 0;
            const offY = selLayer ? (selLayer.y - l.y) : 0;
            ctx.drawImage(sel.mask, offX, offY);

            const newLayer = App.actions.createLayer(`${l.name} Selection`, c);
            if (newLayer) {
                newLayer.x = l.x;
                newLayer.y = l.y;
                App.actions.addLayer(newLayer);
            }
        } else {
            const { canvas: c, ctx: cCtx } = Lib.canvas.create(sel.mask.width, sel.mask.height);
            const maskCtx = sel.mask.getContext('2d')!;
            const maskData = maskCtx.getImageData(0, 0, sel.mask.width, sel.mask.height).data;
            const outImgData = cCtx.createImageData(sel.mask.width, sel.mask.height);
            const dst = outImgData.data;

            for (let i = 0; i < maskData.length; i += 4) {
                const val = maskData[i + 3];
                const finalVal = inverse ? (255 - val) : val;
                dst[i] = finalVal;
                dst[i + 1] = finalVal;
                dst[i + 2] = finalVal;
                dst[i + 3] = 255;
            }
            cCtx.putImageData(outImgData, 0, 0);

            const newLayer = App.actions.createLayer('Selection Mask', c);
            if (newLayer) {
                newLayer.x = selLayer ? selLayer.x : 0;
                newLayer.y = selLayer ? selLayer.y : 0;
                App.actions.addLayer(newLayer);
            }
        }
        App.render();
        App.ui.refreshLayers();
    },

    loadSelection(layerIndex: number = 0, mode: 'auto' | 'alpha' | 'grayscale' = 'auto', inverse: boolean = false, targetLayer?: Layer) {
        const layer = App.state.layers[layerIndex];
        if (!layer) return;

        App.actions.saveState("Load Selection", { pixels: [], selection: true });

        const { canvas: maskCanvas, ctx: mCtx } = Layers.newCanvas(layer.canvas.width, layer.canvas.height);
        const imgData = layer.ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
        const data = imgData.data;
        const maskData = mCtx.createImageData(layer.canvas.width, layer.canvas.height);
        const mData = maskData.data;

        let resolvedMode: 'alpha' | 'grayscale' = 'alpha';
        if (mode === 'auto') {
            let hasTransparency = false;
            for (let i = 3; i < data.length; i += 4) {
                if (data[i] < 255) {
                    hasTransparency = true;
                    break;
                }
            }
            resolvedMode = hasTransparency ? 'alpha' : 'grayscale';
        } else {
            resolvedMode = mode;
        }

        if (resolvedMode === 'alpha') {
            for (let i = 0; i < data.length; i += 4) {
                const a = data[i + 3];
                mData[i] = 255;
                mData[i + 1] = 255;
                mData[i + 2] = 255;
                mData[i + 3] = inverse ? (255 - a) : a;
            }
        } else {
            for (let i = 0; i < data.length; i += 4) {
                const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
                const lum = Math.round((0.299 * r + 0.587 * g + 0.114 * b) * (a / 255));
                mData[i] = 255;
                mData[i + 1] = 255;
                mData[i + 2] = 255;
                mData[i + 3] = inverse ? (255 - lum) : lum;
            }
        }

        mCtx.putImageData(maskData, 0, 0);

        let finalMask = maskCanvas;
        let finalCtx = mCtx;
        let selectionLayerId = layer.id;

        // Map the source mask to target layer space taking relative shift and size into account
        if (targetLayer && targetLayer.id !== layer.id) {
            const { canvas: targetMaskCanvas, ctx: targetMCtx } = Layers.newCanvas(targetLayer.canvas.width, targetLayer.canvas.height);
            const destX = (layer.x - targetLayer.x) * (targetLayer.canvas.width / targetLayer.width);
            const destY = (layer.y - targetLayer.y) * (targetLayer.canvas.height / targetLayer.height);
            const destW = layer.width * (targetLayer.canvas.width / targetLayer.width);
            const destH = layer.height * (targetLayer.canvas.height / targetLayer.height);
            targetMCtx.drawImage(maskCanvas, destX, destY, destW, destH);
            finalMask = targetMaskCanvas;
            finalCtx = targetMCtx;
            selectionLayerId = targetLayer.id;
        }

        App.state.selection.active = true;
        App.state.selection.mask = finalMask;
        App.state.selection.ctx = finalCtx;
        App.state.selection.layerId = selectionLayerId;
        App.state.selection.outline = null;
        App.actions.updateSelectionOutline();
        App.render();
    },

    openSaveSelectionDialog() {
        const sel = App.state.selection;
        if (!sel.active || !sel.mask) {
            alert("No active selection to save.");
            return;
        }
        let mode: 'content' | 'mask' = 'content';
        const radioGroup = UI.createRadioGroup({
            label: 'Save Mode',
            options: [
                { value: 'content', label: 'Copy layer content' },
                { value: 'mask', label: 'Alpha mask (grayscale layer)' }
            ],
            value: mode,
            onChange: (v: any) => { mode = v; }
        });

        let inverse = false;
        const inverseCheckbox = UI.createCheckbox({
            label: 'Inverse Selection',
            value: inverse,
            onChange: (v: boolean) => { inverse = v; }
        });

        const layout = UI.createNode('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
            UI.createHint('Convert current selection to a new layer.'),
            radioGroup,
            inverseCheckbox,
            UI.createNode('div', { className: 'popup-actions' },
                UI.createButton({ label: 'Cancel', className: 'btn cancel-btn', onClick: () => App.popup!.close() }),
                UI.createButton({ label: 'Save', onClick: () => {
                    App.popup!.close();
                    Commands.run('selection.save', mode, inverse);
                }})
            )
        );

        App.popup!.setHtml('<h3>Save Selection</h3>');
        App.popup!.content.innerHTML = '';
        App.popup!.content.appendChild(layout);
        App.popup!.show();
    },

    openLoadSelectionDialog() {
        if (App.state.layers.length === 0) {
            alert("No layers available to load selection from.");
            return;
        }

        const activeLayer = App.utils.getActive();
        let selectedLayerIndex = activeLayer ? App.state.layers.indexOf(activeLayer) : 0;
        if (selectedLayerIndex < 0) selectedLayerIndex = 0;
        let selectedMode: 'auto' | 'alpha' | 'grayscale' = 'auto';

        const layerOptions = App.state.layers.map((l, idx) => ({
            value: idx,
            text: `${idx + 1}. ${l.name}`
        }));

        const selectRow = UI.createSelectRow({
            label: 'Source Layer',
            options: layerOptions,
            value: selectedLayerIndex,
            onChange: (v: string) => { selectedLayerIndex = parseInt(v, 10); }
        });

        const radioGroup = UI.createRadioGroup({
            label: 'Load Mode',
            options: [
                { value: 'auto', label: 'Auto (Detect)' },
                { value: 'alpha', label: 'Alpha Channel' },
                { value: 'grayscale', label: 'Grayscale Mask' }
            ],
            value: selectedMode,
            onChange: (v: any) => { selectedMode = v; }
        });

        let inverse = false;
        const inverseCheckbox = UI.createCheckbox({
            label: 'Inverse Selection',
            value: inverse,
            onChange: (v: boolean) => { inverse = v; }
        });

        const layout = UI.createNode('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
            UI.createHint('Create a selection mask based on a layer.'),
            selectRow,
            radioGroup,
            inverseCheckbox,
            UI.createNode('div', { className: 'popup-actions' },
                UI.createButton({ label: 'Cancel', className: 'btn cancel-btn', onClick: () => App.popup!.close() }),
                UI.createButton({ label: 'Load', onClick: () => {
                    App.popup!.close();
                    Commands.run('selection.load', selectedLayerIndex, selectedMode, inverse);
                }})
            )
        );

        App.popup!.setHtml('<h3>Load Selection</h3>');
        App.popup!.content.innerHTML = '';
        App.popup!.content.appendChild(layout);
        App.popup!.show();
    }
};

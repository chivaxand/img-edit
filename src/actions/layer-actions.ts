import { App, type AppActions } from '~/app';
import { Layers, type Layer } from '~/core/layers';
import { Lib } from '~/libs/index';
import { Formats } from '~/formats/registry';

export const layersActions: Pick<AppActions,
    'createLayer' | 'addEmptyLayer' | 'addLayer' | 'addTextLayer' |
    'updateLayer' | 'rasterizeLayer' | 'deleteLayer' | 'setActiveLayer' |
    'toggleVis' | 'setLayerProp' | 'transformLayer' | 'centerActiveLayer' | 'transformActiveLayer' |
    'handleFiles' | 'mergeAll' | 'duplicateLayer' | 'moveLayer' | 'mergeLayerDown'
> = {
    createLayer(name: string, img?: HTMLImageElement | HTMLCanvasElement, type = 'raster') {
        return Layers.create(type, { name, img, width: App.state.width, height: App.state.height });
    },

    addEmptyLayer() { 
        App.actions.addLayer(App.actions.createLayer(`Layer ${App.state.layers.length+1}`)!); 
    },

    addLayer(l: Layer) { 
        App.actions.saveState("Add Layer", { pixels: [] }); 
        App.state.layers.unshift(l); 
        App.actions.setActiveLayer(l.id); 
    },

    addTextLayer(x: number, y: number, options: any = {}) {
        // options: any TEXT_DEFAULTS key (core/layers.ts); color always comes from the foreground color
        const l = Layers.create('text', { ...options, color: App.state.fg, x, y });
        if(l) App.actions.addLayer(l);   // tool stays (text tool keeps editing; move tool drags)
    },

    updateLayer(l: Layer, props: any) {
        const def = Layers.get(l.type);
        if(def && def.update) {
            def.update(l, props);
            App.emit('layer:content');
        }
    },

    rasterizeLayer(id: number) {
        const l = App.state.layers.find(x=>x.id===id);
        if(!l || l.type !== 'text') return;
        App.actions.saveState("Rasterize Text Layer", { pixels: [id] });
        const newL = Layers.create('raster', { name:l.name, img:l.canvas })!;
        Object.assign(newL, { x:l.x, y:l.y, opacity:l.opacity, blend:l.blend, visible:l.visible, id:l.id });
        const idx = App.state.layers.indexOf(l);
        App.state.layers[idx] = newL;
        App.actions.setActiveLayer(newL.id);
    },

    deleteLayer() {
        if(App.state.layers.length<=1) return;
        App.actions.saveState("Delete Layer", { pixels: [App.state.activeLayerId as number], selection: true });
        App.state.layers = App.state.layers.filter(l => l.id !== App.state.activeLayerId);
        App.actions.setActiveLayer(App.state.layers[0].id);
    },

    setActiveLayer(id: number) {
        const currentTool = App.getTool();
        if (currentTool && currentTool.finishOnLayerSwitch && App.state.activeLayerId !== id) {
            App.actions.setTool('pointer');
        }
        App.state.activeLayerId = id;
        App.emit('layers:structure');
    },

    toggleVis(id: number) { 
        const l = App.state.layers.find(x=>x.id===id); 
        if(l) { 
            l.visible = !l.visible; 
            App.emit('layers:structure');
        } 
    },

    setLayerProp(k: string, v: any) { 
        const l = App.utils.getActive(); 
        if(l) { 
            l[k]=v; 
            App.emit('layer:props'); 
        } 
    },

    transformLayer(k: string, v: string) { 
        const l = App.utils.getActive(); 
        if(l) { 
            l[k]=parseFloat(v)||0; 
            App.emit('layer:props'); 
        } 
    },

    centerActiveLayer() {
        const l = App.utils.getActive();
        if (!l) return;
        App.actions.saveState("Center Active Layer", { pixels: [] });
        l.x = Math.round((App.state.width - l.width) / 2);
        l.y = Math.round((App.state.height - l.height) / 2);
        App.emit('layer:props');
        App.render();
    },

    transformActiveLayer(x: number, y: number, w: number, h: number, angleRad: number) {
        const l = App.utils.getActive();
        if (!l || !App.utils.layerIs(l, 'editable')) return;
        // New canvas = bounding box of the rotated rect
        const cos = Math.abs(Math.cos(angleRad)), sin = Math.abs(Math.sin(angleRad));
        const nw = Math.max(1, Math.ceil(w * cos + h * sin));
        const nh = Math.max(1, Math.ceil(w * sin + h * cos));
        const { canvas: nc, ctx } = Layers.newCanvas(nw, nh);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.translate(nw / 2, nh / 2);
        ctx.rotate(angleRad);
        ctx.drawImage(l.canvas, -w / 2, -h / 2, w, h);
        ctx.setTransform(1, 0, 0, 1, 0, 0);

        const sel = App.state.selection;
        const dropSel = !!(sel.active && sel.layerId === l.id);   // the mask is in this layer's old pixels
        App.actions.saveState('Free Transform', { pixels: [l.id], selection: dropSel });
        if (dropSel) App.actions.dropSelection();
        Layers.setCanvas(l, nc);
        l.width = nw;
        l.height = nh;
        l.x = x + w / 2 - nw / 2;
        l.y = y + h / 2 - nh / 2;
        App.emit('layer:props');
        App.emit('layer:content');
    },

    handleFiles(files: FileList) {
        Formats.openFiles(files);
    },

    mergeAll() {
        App.actions.saveState("Merge All Layers");
        const c = Layers.renderMerged(App.state.layers, App.state.width, App.state.height);
        const newLayer = App.actions.createLayer('Merged', c);
        if (newLayer) {
            App.state.layers = [newLayer];
            App.actions.setActiveLayer(newLayer.id);
        }
    },

    duplicateLayer() {
        const l = App.utils.getActive();
        if (!l) return;
        App.actions.saveState("Duplicate Layer", { pixels: [] });

        const newL = Layers.clone(l, { id: Date.now() + Math.random(), name: l.name + ' copy' });

        // Placing above current layer
        const idx = App.state.layers.indexOf(l);
        App.state.layers.splice(idx, 0, newL);
        
        App.actions.setActiveLayer(newL.id);
    },

    moveLayer(dir: number) {
        // dir: -1 (Up/Top), 1 (Down/Bottom)
        const l = App.utils.getActive();
        if (!l) return;
        
        const i = App.state.layers.indexOf(l);
        const ni = i + dir;

        if (ni < 0 || ni >= App.state.layers.length) return;

        App.actions.saveState(dir === -1 ? "Move Layer Up" : "Move Layer Down", { pixels: [] });

        // Swap
        [App.state.layers[i], App.state.layers[ni]] = [App.state.layers[ni], App.state.layers[i]];
        
        App.emit('layers:structure');
    },

    // Merge the active layer into the one below, regardless of visibility (explicit user action; mergeAll skips hidden).
    // Result: new raster layer over the union of both rects (no clipping, text rasterized); bottom gives
    // id/name/opacity/blend and is drawn as-is, top is composited with its opacity/blend.
    mergeLayerDown() {
        const top = App.utils.getActive();
        if (!top) return;
        const idx = App.state.layers.indexOf(top);
        if (idx < 0 || idx >= App.state.layers.length - 1) return;
        const bottom = App.state.layers[idx + 1];

        App.actions.saveState("Merge Layer Down", { pixels: [top.id, bottom.id], selection: true });

        const drawn = [bottom, top];
        const minX = Math.floor(Math.min(...drawn.map(x => x.x)));
        const minY = Math.floor(Math.min(...drawn.map(x => x.y)));
        const maxX = Math.ceil(Math.max(...drawn.map(x => x.x + x.width)));
        const maxY = Math.ceil(Math.max(...drawn.map(x => x.y + x.height)));
        const { canvas, ctx } = Lib.canvas.create(Math.max(1, maxX - minX), Math.max(1, maxY - minY));
        ctx.translate(-minX, -minY);
        drawn.forEach(x => {
            ctx.save();
            if (x === top) {
                ctx.globalAlpha = x.opacity;
                ctx.globalCompositeOperation = (x.blend || 'source-over') as GlobalCompositeOperation;
            }
            Layers.render(ctx, x);
            ctx.restore();
        });
        const result = Layers.create('raster', { name: bottom.name, img: canvas })!;
        Object.assign(result, {
            id: bottom.id, x: minX, y: minY, opacity: bottom.opacity, blend: bottom.blend,
            visible: bottom.visible || top.visible
        });

        // Mask geometry no longer matches the merged pixels
        const sel = App.state.selection;
        if (sel.layerId === top.id || sel.layerId === bottom.id) {
            sel.active = false; sel.mask = null; sel.ctx = null; sel.layerId = null; sel.outline = null;
        }

        App.state.layers.splice(idx, 2, result);
        App.actions.setActiveLayer(result.id);
        App.emit('layers:structure');
    },
};

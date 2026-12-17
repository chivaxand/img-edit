// --- Global Interfaces ---
export interface Layer {
    id: number;
    type: string;
    name: string;
    visible: boolean;
    opacity: number;
    blend: string;
    x: number;
    y: number;
    width: number;
    height: number;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    [key: string]: any; // For text, font, color, etc.
}

export interface LayerDef {
    traits?: Record<string, boolean>;
    fonts?: string[];
    init?: (l: any, params: any) => void;
    update?: (l: Layer, props?: any) => void;
    draw?: (ctx: CanvasRenderingContext2D, l: Layer) => void;
    buildUI?: (container: HTMLElement, state: any, onChange: (k: string, v: any) => void) => void;
    renderSettings?: (panel: HTMLElement, l: Layer, actions: any) => void;
}

export const Layers = {
    registry: {} as Record<string, LayerDef>,
    register(id: string, def: LayerDef) { this.registry[id] = def; },

    /** New pixel buffer for a layer: 2D context with willReadFrequently (CPU raster). Every layer canvas comes from
     *  here (or copyCanvas). A plain context rasterizes on the GPU until its first getImageData, so drawing on it would
     *  depend on earlier readbacks (soft edges differ: a recorded macro would replay with other pixels). */
    newCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
    },

    /** Pixel copy of a canvas (2D context with willReadFrequently, like layer canvases). */
    copyCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
        const { canvas, ctx } = Layers.newCanvas(src.width, src.height);
        ctx.drawImage(src, 0, 0);
        return canvas;
    },

    /** Gives a layer a new pixel canvas (any size; set width/height/x/y yourself). Make it with `newCanvas`:
     *  a canvas that already has a plain context is copied into one (safety net, costs a copy). */
    setCanvas(l: Layer, canvas: HTMLCanvasElement) {
        let ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        if (ctx.getContextAttributes && ctx.getContextAttributes().willReadFrequently === false) {
            canvas = Layers.copyCanvas(canvas);
            ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        }
        l.canvas = canvas;
        l.ctx = ctx;
    },

    /** Copy of a layer with its own canvas; `props` override fields (e.g. a new id and name for a duplicate). */
    clone(l: Layer, props: Partial<Layer> = {}): Layer {
        const canvas = Layers.copyCanvas(l.canvas);
        return { ...l, ...props, canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! } as Layer;
    },
    get(id: string) { return this.registry[id]; },

    create(type: string, params: any): Layer | null {
        const def = this.get(type);
        if(!def) return null;
        const l: any = { 
            id: Date.now() + Math.random(), type, 
            visible: true, opacity: 1, blend: 'source-over', 
            x:0, y:0, width:0, height:0 
        };
        if(def.init) def.init(l, params);
        return l as Layer;
    },

    /** Flattens `layers` (index 0 = top) into a new canvas of the document size; hidden layers skipped.
     *  forExport: text layers re-rendered through their LayerDef (`render`), else drawn from their canvas. */
    renderMerged(layers: Layer[], width: number, height: number, options: { bgColor?: string; forExport?: boolean } = {}): HTMLCanvasElement {
        const c = document.createElement('canvas');
        c.width = width; c.height = height;
        const ctx = c.getContext('2d')!;
        if (options.bgColor) {
            ctx.fillStyle = options.bgColor;
            ctx.fillRect(0, 0, width, height);
        }
        for (let i = layers.length - 1; i >= 0; i--) {
            const l = layers[i];
            if (!l.visible) continue;
            ctx.save();
            ctx.globalAlpha = l.opacity;
            ctx.globalCompositeOperation = (l.blend || 'source-over') as GlobalCompositeOperation;
            if (options.forExport) {
                this.render(ctx, l);
            } else {
                ctx.drawImage(l.canvas, l.x, l.y, l.width, l.height);
            }
            ctx.restore();
        }
        return c;
    },

    render(ctx: CanvasRenderingContext2D, l: Layer) {
        const def = this.get(l.type);
        if(def && def.draw) def.draw(ctx, l);
        else if(l.canvas) ctx.drawImage(l.canvas, l.x, l.y, l.width, l.height);
    }
};

Layers.register('raster', {
    traits: { editable: true, filterable: true, transformable: true },
    
    init(l: any, { name, img, width, height }: any) {
        l.name = name || 'Layer';
        const { canvas, ctx } = Layers.newCanvas(img ? img.width : width, img ? img.height : height);
        l.canvas = canvas;
        l.ctx = ctx;
        l.width = canvas.width;
        l.height = canvas.height;
        if(img) ctx.drawImage(img, 0, 0);
    }
});

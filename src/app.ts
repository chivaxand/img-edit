import { Popup } from '~/ui/popup';
import { FullScreenWorkspace, InteractiveViewport } from '~/ui/fullscreen';
import { Layers, type Layer } from '~/core/layers';
import type { FilterDraft } from '~/core/filter-engine';
import { History, type HistoryScope } from '~/core/history';
import { Overlay, drawSelectionDim, drawMarchingAnts, type ScreenView, type MaskPlacement } from '~/core/overlay';
import { parseKeys, eventCombos } from '~/core/keys';
import type { ScriptApi } from '~/core/script-api';

/** Pointer state kept by core/input.ts (`App.pointer`); tools read it, never write it. */
export interface AppPointer {
    /** Document point under the pointer; null outside the image */
    pos: { x: number; y: number } | null;
    /** Gesture in progress: a tool drag, a pan (middle button / Space) or a Ctrl/Cmd+drag selection move */
    gesture: 'tool' | 'pan' | 'selection-move' | null;
}

/** Gesture control from core/input.ts (`App.input`), set by `init`; no-op before that. */
export interface AppInput {
    /** Ends the gesture in progress as a release (the tool gets onMouseUp): tool switch, Esc, global keybinds */
    endGesture(): void;
}

/** Events of `App.on` / `App.emit`. No payloads yet; a payload type here makes `emit` require it. */
export interface AppEvents {
    'render': void;              // redraw the main canvas only
    'layers:structure': void;    // add/remove/reorder/visibility/active layer
    'layer:props': void;         // opacity/blend/position
    'layer:content': void;       // pixels changed (thumbnails)
    'tool:change': void;
    'zoom:change': void;
    'canvas:resize': void;
    'history:update': void;
    'record:update': void;
    'keys:change': void;         // user shortcuts changed (menus read them on open)
}
export type AppEventName = keyof AppEvents;

/** DOM refs set in `App.init` (main canvas and workspace exist from then on; the canvas-size inputs once the UI is built). */
export interface AppEls {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    workspace: HTMLDivElement;
    /** Screen overlay over the workspace (#ui-overlay): tool and selection UI → core/overlay.ts */
    overlay: HTMLCanvasElement;
    cvW?: HTMLInputElement;
    cvH?: HTMLInputElement;
}

export interface AppState {
    width: number;
    height: number;
    layers: Layer[];
    activeLayerId: number | null;
    tool: ToolId;
    fg: string;
    bg: string;
    settings: Record<string, any>;
    zoom: number;
    recording: boolean;
    recordedSteps: string[];
    /** Opened file: default export name and source format (formats/registry.ts) */
    filename?: string | null;
    docMeta?: { format: string; fileName: string } | null;
    selection: { 
        active: boolean; 
        mask: HTMLCanvasElement | null; 
        ctx: CanvasRenderingContext2D | null; 
        layerId: number | null;
        /** Edge runs of the mask for the marching ants (`selectionEdges`); set to null after changing the mask */
        outline: Float32Array | null;
        antOffset: number;
        animating: boolean;
        showBorder: boolean;
    };
    clipboard?: {
        canvas: HTMLCanvasElement;
        width: number;
        height: number;
        displayW: number;
        displayH: number;
        offsetX: number;
        offsetY: number;
        name: string;
    } | null;
    /** Drawn on the screen overlay after the selection, before the tool UI (filter dialogs: `dlg.overlay`) */
    customOverlay?: ((ctx: CanvasRenderingContext2D, view: ScreenView) => void) | null;
    /** Open filter dialog's preview: `render` shows it instead of the real layers and document size */
    filterDraft?: FilterDraft | null;
    /** A tool's live preview of one layer (Free Transform): `render` calls `draw` in that layer's place, with its opacity and blend */
    layerPreview?: { layerId: number; draw: (ctx: CanvasRenderingContext2D) => void; hideFrame?: boolean } | null;
}

declare global { interface ToolRegistry { /* Dynamically extended by tools */ } }
export type ToolId = keyof ToolRegistry;

export interface ToolDef {
    id: ToolId;
    /** Drawing in the icon language (ui/icons.ts), 24 x 24 box centred on 0,0 */
    icon: string;
    title: string;
    /** Shortcut that selects the tool (core/keys.ts format, e.g. 'b'); none assigned yet. Shown in the tooltip. */
    keys?: string;
    sortOrder: number;
    settings?: any;
    finishOnLayerSwitch?: boolean;
    isSelectionTool?: boolean;
    requiresEditableLayer?: boolean;
    onSelect?: (panel: HTMLElement) => void;
    onDeselect?: () => void;
    /** Pointer Events (mouse, pen, touch) from core/input.ts: down on the image, then moves and up of that one pointer
     *  (the gesture); moves without a gesture are hover. Read high-rate stroke points with `strokeEvents(e)` (tools.ts). */
    onMouseDown?: (e: PointerEvent) => void;
    onMouseMove?: (e: PointerEvent) => void;
    onMouseUp?: (e: PointerEvent) => void;
    onDoubleClick?: (e: MouseEvent) => void;
    onKeyDown?: (e: KeyboardEvent) => boolean;
    onContextMenu?: (e: MouseEvent) => void;
    /** Tool UI on the screen overlay (CSS px, see ScreenView): redrawn on every render, hover, zoom and scroll */
    drawUI?: (ctx: CanvasRenderingContext2D, view: ScreenView) => void;
    /** Return true to consume the wheel event (no zoom); brushes: Ctrl+wheel = size */
    onWheel?: (e: WheelEvent) => boolean;
}

/** Panels refreshed by events and actions (`App.ui`). */
export interface AppUi {
    refreshLayers(): void;
    updateProps(): void;
    updateToolSettings(): void;
}

/** Everything around the canvas, given to `App.init` by main.ts (ui/shell.ts, core/input.ts import App, never the reverse). */
export interface AppShell {
    ui: AppUi;
    /** Toolbar, colors, canvas-size inputs, layer buttons, overscroll; event → panel refresh wiring */
    build(): void;
    /** Wheel, keys (tool keys + global keybinds), pointer routing, drag & drop, clipboard */
    bindInput(): void;
    input: AppInput;
}

export interface AppActions {
    /** Call BEFORE a change; `scope` = what it may change (default: everything) */
    saveState(label?: string, scope?: HistoryScope): void;
    undo(): void;
    redo(): void;
    resizeCanvas(w: string | number | null, h: string | number | null): void;
    fitCanvasToLayers(): void;
    centerActiveLayer(): void;
    /** Free Transform result: the active layer drawn into rect x, y, w, h (document px) rotated by angleRad about its center */
    transformActiveLayer(x: number, y: number, w: number, h: number, angleRad: number): void;
    createLayer(name: string, img?: HTMLImageElement | HTMLCanvasElement, type?: string): Layer | null;
    addEmptyLayer(): void;
    addLayer(l: Layer): void;
    addTextLayer(x: number, y: number, options?: any): void;
    updateLayer(l: Layer, props: any): void;
    rasterizeLayer(id: number): void;
    deleteLayer(): void;
    setActiveLayer(id: number): void;
    toggleVis(id: number): void;
    setTool(t: ToolId): void;
    setColor(type: string, val: string): void;
    setLayerProp(k: string, v: any): void;
    transformLayer(k: string, v: string): void;
    handleFiles(files: FileList): void;
    download(): void;
    deselect(): void;
    /** Clears the selection without a history step or macro line (the caller already saved state). */
    dropSelection(): void;
    selectAll(): void;
    selectPolygon(points: { x: number; y: number }[], mode?: 'new' | 'add' | 'sub'): void;
    /** Rectangle in document px into the active layer's mask */
    selectRect(x: number, y: number, w: number, h: number, mode?: 'new' | 'add' | 'sub'): void;
    /** anchor = client point that stays fixed on screen (default: center of the visible workspace) */
    setZoom(level: string | number, anchor?: { x: number; y: number }): void;
    stepZoom(dir: number, anchor?: { x: number; y: number }): void;
    exportBase64(): void;
    deleteSelection(): void;
    inverseSelection(): void;
    updateSelectionOutline(): void;
    saveSelection(mode?: 'content' | 'mask', inverse?: boolean): void;
    loadSelection(layerIndex?: number, mode?: 'auto' | 'alpha' | 'grayscale', inverse?: boolean, targetLayer?: Layer): void;
    openSaveSelectionDialog(): void;
    openLoadSelectionDialog(): void;
    moveLayer(dir: number): void;
    openResizeDialog(): void;
    openTransformDialog(): void;
    openFlipRotateDialog(): void;
    openLayerCanvasSizeDialog(): void;
    openMacroRunner(): void;
    toggleRecording(): void;
    clearRecording(): void;
    mergeAll(): void;
    duplicateLayer(): void;
    mergeLayerDown(): void;
    copy(): void;
    paste(e?: ClipboardEvent): Promise<void>;
    closeImage(): void;
    openRevertHistoryDialog(): void;
}

let overlayQueued = false;
// App.batch: render / renderOverlay calls inside it run once at its end
let batchDepth = 0, batchRender = false, batchOverlay = false;

export const App = {
    state: {
        width: 800, height: 600,
        layers: [],
        activeLayerId: null,
        tool: 'pointer',
        fg: '#ee1010', bg: '#ffffff',
        settings: {}, 
        zoom: 1,
        recording: false,
        recordedSteps: [],
        selection: { 
            active: false, 
            mask: null, 
            ctx: null, 
            layerId: null,
            outline: null,
            antOffset: 0,
            animating: false,
            showBorder: true
        },
        customOverlay: null
    } as AppState,
    els: {} as AppEls,
    /** Pointer position and gesture, kept by core/input.ts */
    pointer: { pos: null, gesture: null } as AppPointer,
    tools: [] as ToolDef[],
    macroCommands: {} as Record<string, Function>,
    registerMacroCommand(name: string, fn: Function) {
        this.macroCommands[name] = fn;
    },
    listeners: {} as { [K in AppEventName]?: Array<(data: AppEvents[K]) => void> },
    popup: null as Popup | null,
    FullScreenWorkspace: FullScreenWorkspace,
    InteractiveViewport: InteractiveViewport,

    /** Shortcut → handler. Commands bind their `keys` here (core/commands.ts); matching is exact per combo
     *  (core/keys.ts: Ctrl = Cmd, physical letter fallback for other layouts). */
    keybinds: {
        bindings: {} as Record<string, Function>,
        register(keys: string, action: Function) {
            parseKeys(keys).forEach(k => this.bindings[k] = action);
        },
        /** The action bound to this key event, or null (typing in a field never matches) */
        match(e: KeyboardEvent): Function | null {
            const target = e.target as HTMLElement;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return null;
            const combos = eventCombos(e);
            for (let i = 0; i < combos.length; i++) if (this.bindings[combos[i]]) return this.bindings[combos[i]];
            return null;
        },
        handle(e: KeyboardEvent) {
            const action = this.match(e);
            if (action) {
                e.preventDefault();
                action(e);
                return true;
            }
            return false;
        }
    },

    /** Undo / redo with scoped entries and a byte budget (core/history.ts) */
    history: new History((): void => { App.emit('history:update'); }),

    // Event Bus
    on<K extends AppEventName>(event: K, fn: (data: AppEvents[K]) => void) {
        const list = (this.listeners[event] || (this.listeners[event] = [])) as Array<(data: AppEvents[K]) => void>;
        list.push(fn);
    },
    emit<K extends AppEventName>(event: K, ...data: AppEvents[K] extends void ? [] : [AppEvents[K]]) {
        const list = (this.listeners[event] || []) as Array<(data: AppEvents[K]) => void>;
        list.forEach(fn => fn(data[0] as AppEvents[K]));
    },

    /** Macro line `api.<name>(args)` while recording (args as JSON; trailing undefined args dropped). Commands with
     *  `api` record themselves; tools and dialogs that do the work call this once per finished step. */
    record<K extends keyof ScriptApi>(name: K, ...args: Parameters<ScriptApi[K]>) {
        if (!this.state.recording) return;
        const a: any[] = (args as any[]).slice();
        while (a.length && a[a.length - 1] === undefined) a.pop();
        this.state.recordedSteps.push(`api.${name}(${a.map(v => JSON.stringify(v)).join(', ')});`);
        this.emit('record:update');
    },

    /** A step a macro cannot replay (brush stroke, paste, revert, open): a comment line so the gap is visible.
     *  Repeats of the same note collapse into one line with a count. */
    recordNote(what: string) {
        if (!this.state.recording) return;
        const steps = this.state.recordedSteps;
        const head = `// not recorded: ${what}`;
        const last = steps.length ? steps[steps.length - 1] : '';
        const m = last.indexOf(head) === 0 ? /^ x(\d+)$/.exec(last.slice(head.length) || ' x1') : null;
        if (m) steps[steps.length - 1] = `${head} x${parseInt(m[1]) + 1}`;
        else steps.push(head);
        this.emit('record:update');
    },

    registerTool(toolDef: ToolDef) { this.tools.push(toolDef); },
    getTool<K extends ToolId = never>(id?: K): [K] extends [never] ? ToolDef : (K extends keyof ToolRegistry ? ToolRegistry[K] : ToolDef) {
        const targetId = id || this.state.tool;
        return this.tools.find(t => t.id === targetId) as any;
    },

    init(shell: AppShell) {
        this.els.canvas = document.getElementById('main-canvas') as HTMLCanvasElement;
        this.els.ctx = this.els.canvas.getContext('2d')!;
        this.els.workspace = document.getElementById('workspace') as HTMLDivElement;
        
        this.els.overlay = document.getElementById('ui-overlay') as HTMLCanvasElement;
        Overlay.init(this.els.overlay, this.els.workspace, this.els.canvas);
        
        this.popup = new Popup();

        // Shell (panels, toolbar, event → panel wiring) and input come from main.ts: the core never imports them
        this.ui = shell.ui;
        this.input = shell.input;
        shell.build();

        this.actions.resizeCanvas(800, 600);
        this.actions.addEmptyLayer();
        this.utils.centerView();

        shell.bindInput();

        // Select default tool
        this.actions.setTool('pointer');
    },

    /** Panels (ui/shell.ts), set by `init`; no-ops before that */
    ui: { refreshLayers() {}, updateProps() {}, updateToolSettings() {} } as AppUi,

    /** Gesture control (core/input.ts), set by `init`; no-op before that */
    input: { endGesture() {} } as AppInput,

    actions: {} as AppActions,

    utils: {
        getActive: () => App.state.layers.find(l => l.id === App.state.activeLayerId),
        /** Scrolls the document center to the workspace center (new or opened document). */
        centerView: () => {
            App.els.workspace.scrollLeft = App.state.width * App.state.zoom / 2;
            App.els.workspace.scrollTop = App.state.height * App.state.zoom / 2;
        },
        layerIs: (l: Layer, trait: string) => {
            if (!l) return false;
            const def = Layers.get(l.type);
            return def && def.traits && def.traits[trait];
        },
        isMainWorkspaceActive: () => {
            if (document.querySelector('.popup-overlay') || document.querySelector('.fs-workspace-overlay')) {
                return false;
            }
            const ae = document.activeElement;
            if (ae) {
                const tag = ae.tagName.toLowerCase();
                if (tag === 'input' || tag === 'textarea' || tag === 'select' || (ae as HTMLElement).isContentEditable) {
                    return false;
                }
            }
            return true;
        },
        /** Client point of a pointer / mouse event → document (canvas) coords, zoom-aware; may be out of the image */
        getPos: (e: { clientX: number; clientY: number }) => {
            const r = App.els.canvas.getBoundingClientRect();
            return { x: (e.clientX - r.left) * (App.els.canvas.width / r.width), y: (e.clientY - r.top) * (App.els.canvas.height / r.height) };
        },
        toLocal: (l: Layer, val: number, axis: 'x' | 'y') => (val - (axis==='x'?l.x:l.y)) * (l.canvas[axis==='x'?'width':'height'] / l[axis==='x'?'width':'height']),
        isEmpty: (c: HTMLCanvasElement) => { const b = document.createElement('canvas'); b.width=c.width; b.height=c.height; return c.toDataURL()===b.toDataURL(); },
        prepCtx: (ctx: CanvasRenderingContext2D, settings: any = {}) => {
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = App.state.fg; ctx.strokeStyle = App.state.fg;
            ctx.lineWidth = settings.stroke || 2;
            if (settings.fontSize && settings.font) {
                ctx.font = `${settings.fontSize}px ${settings.font}`;
            }
        },
        hexToRgb: (hex: string) => {
            const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
            return result ? { r: parseInt(result[1], 16), g: parseInt(result[2], 16), b: parseInt(result[3], 16) } : null;
        },
        rgbToHex: (r: number, g: number, b: number) => "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1),
        colorsMatch: (r1: number, g1: number, b1: number, a1: number, r2: number, g2: number, b2: number, a2: number, tol: number) => {
            return Math.abs(r1 - r2) <= tol && Math.abs(g1 - g2) <= tol && Math.abs(b1 - b2) <= tol && Math.abs(a1 - a2) <= tol;
        }
    },

    /** Runs `fn` with render / renderOverlay calls deferred to its end, at most one each (input handlers: one
     *  composite per pointer event however often a tool and the core ask for it). Export renders are never deferred. */
    batch(fn: () => void) {
        batchDepth++;
        try { fn(); } finally {
            if (--batchDepth === 0) {
                const full = batchRender, ui = batchOverlay;
                batchRender = batchOverlay = false;
                if (full) App.render(); else if (ui) App.renderOverlay();
            }
        }
    },

    render(options: any = {}) {
        if (batchDepth > 0 && !options.forExport) { batchRender = true; return; }
        const ctx = App.els.ctx;
        // A filter preview shows its draft: copies of the layers it writes and its document size
        const draft = App.state.filterDraft || null;
        const shown = (l: Layer) => (draft && draft.layers.get(l.id)) || l;
        const docW = draft ? draft.width : App.state.width, docH = draft ? draft.height : App.state.height;
        if (App.els.canvas.width !== docW || App.els.canvas.height !== docH) {
            App.els.canvas.width = docW; App.els.canvas.height = docH;
            App.emit('zoom:change');
        }
        ctx.clearRect(0, 0, docW, docH);
        const preview = draft || options.forExport ? null : App.state.layerPreview || null;
        for (let i = App.state.layers.length - 1; i >= 0; i--) {
            const l = shown(App.state.layers[i]);
            if (!l.visible) continue;
            ctx.save();
            ctx.globalAlpha = l.opacity;
            ctx.globalCompositeOperation = l.blend as GlobalCompositeOperation;
            if (preview && preview.layerId === l.id) preview.draw(ctx);
            else Layers.render(ctx, l);
            ctx.restore();
        }
        if (!options.forExport) App.renderOverlay();
    },

    /** Redraws only the screen overlay (UI): hover, ants, zoom, scroll. `App.render()` includes it. */
    renderOverlay() {
        if (batchDepth > 0) { batchOverlay = true; return; }
        const o = Overlay.begin();
        if (!o) return;
        const { ctx, view } = o;
        const draft = App.state.filterDraft || null;
        const shown = (l: Layer) => (draft && draft.layers.get(l.id)) || l;
        const docW = draft ? draft.width : App.state.width, docH = draft ? draft.height : App.state.height;
        const placement = (l: Layer): MaskPlacement => ({ x: l.x, y: l.y, width: l.width, height: l.height, pw: l.canvas.width, ph: l.canvas.height });
        const step = (draw: () => void) => { ctx.save(); draw(); ctx.restore(); view.screen(ctx); };

        // Selection: dim outside it, then (after the layer frame) the marching ants
        const sel = App.state.selection;
        const selLayer = sel.active && sel.mask ? App.state.layers.find(x => x.id === sel.layerId) : undefined;
        const selShown = !!(selLayer && selLayer.visible && sel.mask && sel.mask.width === selLayer.canvas.width && sel.mask.height === selLayer.canvas.height);
        if (selShown) step(() => drawSelectionDim(ctx, view, sel.mask!, placement(selLayer!), docW, docH));

        // Active layer frame (a previewed layer with hideFrame gets its frame from the tool)
        const active = App.utils.getActive();
        const l = active ? shown(active) : undefined;
        const preview = draft ? null : App.state.layerPreview || null;
        if (l && l.visible && !(preview && preview.hideFrame && preview.layerId === l.id)) step(() => {
            const r = view.rect(l.x, l.y, l.width, l.height);
            ctx.strokeStyle = '#007acc'; ctx.lineWidth = 1; ctx.setLineDash([5, 5]);
            ctx.strokeRect(r.x, r.y, r.w, r.h);
        });

        if (selShown && sel.showBorder !== false) {
            if (!sel.outline) App.actions.updateSelectionOutline();
            if (sel.outline) step(() => drawMarchingAnts(ctx, view, sel.outline!, placement(selLayer!), sel.antOffset || 0));
            if (!sel.animating) {
                sel.animating = true;
                const animate = () => {
                    if (!sel.active || sel.showBorder === false) { sel.animating = false; return; }
                    sel.antOffset = (sel.antOffset + 1) % 8;
                    App.renderOverlay();
                    setTimeout(() => requestAnimationFrame(animate), 60);
                };
                requestAnimationFrame(animate);
            }
        }

        // Filter dialog overlay (e.g. a grid), then the active tool's UI
        const custom = App.state.customOverlay;
        if (custom) step(() => custom(ctx, view));
        const t = App.getTool();
        if (t && t.drawUI) step(() => t.drawUI!(ctx, view));
    },

    /** Overlay redraw on the next frame (coalesced): scroll, zoom, workspace resize. */
    requestOverlay() {
        if (overlayQueued) return;
        overlayQueued = true;
        requestAnimationFrame(() => { overlayQueued = false; App.renderOverlay(); });
    }
};

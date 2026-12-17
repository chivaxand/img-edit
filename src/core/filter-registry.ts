// Filter definitions and their registry. No App, UI or Menu imports: filter files load anywhere (Node tests too).
// Running filters: core/filter-engine.ts (apply, selection, recording) and ui/filter-dialog.ts (menu entry, dialog).
import type { Layer } from '~/core/layers';
import type { Popup } from '~/ui/popup';
import type { ScreenView } from '~/core/overlay';

type Key<V> = Extract<keyof V, string>;
type Option = string | number | { value: any; text: string };

interface ParamRowBase<V> {
    /** Value in `dlg.values` this row edits */
    key: Key<V>;
    label: string;
    /** Row shown only while true; re-evaluated after every change */
    visibleIf?: (v: V) => boolean;
    /** Runs after the value is stored, before the preview: redraw a graph, update another value, rebuild data */
    onChange?: (value: any, dlg: FilterDialog<V>) => void;
    /** false: a change runs `onChange` only, no preview */
    preview?: boolean;
    /** Text colour of the row (label and value), e.g. channel names */
    textColor?: string;
    /** Raw control value → stored value (default: numbers for range/number/angle, strings for select) */
    parse?: (raw: any) => any;
}

/** One dialog row bound to `dlg.values[key]`, or a layout item. Rows use the usual UI builders (same look). */
export type ParamSpec<V = any> =
    | (ParamRowBase<V> & { type: 'range'; min: number; max: number; step?: number; format?: (v: number) => string;
        /** true: the value is taken on release (slider `change`), for controls that make the filter much slower */
        heavy?: boolean })
    | (ParamRowBase<V> & { type: 'angle'; min?: number; max?: number; step?: number; mode?: '360' | '180'; heavy?: boolean })
    | (ParamRowBase<V> & { type: 'number'; min?: number; max?: number; step?: number })
    | (ParamRowBase<V> & { type: 'select'; options: Option[] })
    | (ParamRowBase<V> & { type: 'radio'; options: Option[]; layout?: 'row' | 'column' })
    | (ParamRowBase<V> & { type: 'checkbox' })
    | (ParamRowBase<V> & { type: 'color' })
    | (ParamRowBase<V> & { type: 'palette' })
    /** Random seed: number field + Rand button; draws a new seed each time the dialog opens (the value is recorded) */
    | (ParamRowBase<V> & { type: 'seed' })
    /** Expandable section (`collapsed`: starts closed) */
    | { type: 'group'; label: string; collapsed?: boolean; params: ParamSpec<V>[]; visibleIf?: (v: V) => boolean }
    /** Framed section with a title */
    | { type: 'section'; label: string; params: ParamSpec<V>[]; visibleIf?: (v: V) => boolean }
    | { type: 'heading'; label: string; color?: string; visibleIf?: (v: V) => boolean }
    | { type: 'hint'; label: string; visibleIf?: (v: V) => boolean }
    /** Any element, placed in order among the rows (escape hatch inside a params list) */
    | { type: 'custom'; render: (dlg: FilterDialog<V>) => HTMLElement; visibleIf?: (v: V) => boolean };

/** A point on the main image while a dialog is open (`dlg.canvasPointer`, `dlg.pickPoint`). */
export interface CanvasPoint {
    /** Document pixels (fractional) */
    x: number;
    y: number;
    /** Pixel of the dialog's layer under the pointer (integers, may be outside) */
    lx: number;
    ly: number;
    /** Inside the layer */
    inside: boolean;
    /** RGBA of the real layer (not the preview) at lx, ly; null outside */
    color: [number, number, number, number] | null;
    event: MouseEvent;
}

export interface CanvasPointerHandlers {
    move?: (p: CanvasPoint) => void;
    down?: (p: CanvasPoint) => void;
    up?: (p: CanvasPoint) => void;
}

/** Rows built by `dlg.params`. */
export interface ParamRows {
    /** Re-read every bound control from `dlg.values` and re-evaluate `visibleIf` (after direct writes) */
    refresh(): void;
    /** The element of the row editing `key` */
    row(key: string): HTMLElement | undefined;
    /** Change the bounds of a `range` / `number` row at run time (e.g. a maximum known after an analysis) */
    setRange(key: string, bounds: { min?: number; max?: number; step?: number }): void;
}

/** The filter dialog given to `ui(root, dlg)`. It owns the values (a deep copy of `def.defaults`). */
export interface FilterDialog<V = any> {
    /** Live values: read and write directly (a direct write does not preview; call `preview()` or use `set`) */
    readonly values: V;
    /** The real layer: untouched during previews (read its pixels for the UI) */
    readonly layer: Layer;
    /** Assign, refresh the rows, preview (unless `{ preview: false }`) */
    set(patch: Partial<V>, opts?: { preview?: boolean }): void;
    /** Preview now with the current values (honours the Preview checkbox; slow previews wait for the mouse release) */
    preview(): void;
    /** Standard rows bound to `values`, appended to `root` */
    params(root: HTMLElement, specs: ParamSpec<V>[]): ParamRows;
    /** Refresh every row built by `params` */
    refresh(): void;
    /** Text in the dialog's status line ('' hides it) */
    status(text: string): void;
    /** Runs when the dialog closes (Apply, Cancel, Esc): remove listeners, stop timers */
    onDispose(fn: () => void): void;
    /** Drawn over the main canvas after the layers (document coordinates); null removes it. Cleared on close. */
    overlay(draw: ((ctx: CanvasRenderingContext2D, view: ScreenView) => void) | null): void;
    /** Pointer over the main image while the dialog is open: hover (`move`) and clicks (`down`/`up`) apart; null stops */
    canvasPointer(handlers: CanvasPointerHandlers | null, cursor?: string): void;
    /** One click on the main image → its point (null on Esc or close). Hover handlers stay active meanwhile. */
    pickPoint(cursor?: string): Promise<CanvasPoint | null>;
    /** Apply with the current values and close */
    commit(): void;
    /** Close without applying */
    cancel(): void;
    /** Escape hatch: the dialog window itself */
    readonly popup: Popup;
}

export interface FilterContext<V = any> {
    layer: Layer;
    values: V;
    /** Only a selection owned by `layer` with its pixel size (FilterEngine.resolveSelection); otherwise inactive. */
    selection: {
        active: boolean;
        mask: HTMLCanvasElement | null;
        ctx: CanvasRenderingContext2D | null;
    };
    /** All layers as the filter sees them (in a preview: draft copies where the filter may write) */
    layers: Layer[];
    /** Document size as the filter sees it */
    width: number;
    height: number;
    /** Changes the document size (`writes: 'document'`); in a preview only the draft */
    setDocSize: (w: number, h: number) => void;
    processPixels: (fn: (data: Uint8ClampedArray, w: number, h: number) => void) => void;
}

/** What a filter reads and writes, declared instead of implied. The engine uses `selection` for masking and the
 *  required check, `selectionAfter` on Apply. */
export interface FilterEffects {
    /** 'none': analysis only. 'pixels': the target layer's pixels at the same size. 'layer': also its canvas size,
     *  position or display size. 'document': other layers and/or the document size. */
    writes: 'none' | 'pixels' | 'layer' | 'document';
    /** 'mask' (default): the engine blends a pixel/css result by the selection. 'own': the filter reads `ctx.selection` itself.
     *  'required': 'own', and the filter refuses to run without a selection on its layer. 'ignore': the selection is not
     *  used (output not aligned with the image, e.g. a spectrum plot, or the whole layer is transformed). */
    selection?: 'mask' | 'own' | 'required' | 'ignore';
    /** 'drop': Apply clears the selection when its layer's pixel geometry changed (resize, rotate, canvas size). Default 'keep'. */
    selectionAfter?: 'keep' | 'drop';
    /** 'none': interactive result (fullscreen workspace), no macro line. Default 'values': `api.applyFilter(id, values)`. */
    replay?: 'values' | 'none';
}

/** Pixel and css filters always write pixels of their layer (default) or nothing. */
export type PixelEffects = Omit<FilterEffects, 'writes'> & { writes?: 'pixels' | 'none' };

interface FilterDefBase<V> {
    name: string;
    /** Set by `Filters.register`: the macro/API id */
    id?: string;
    menu?: { path: string; label?: string; order?: number };
    /** Initial dialog values; also fill missing keys of replayed macro values */
    defaults?: V;
    /** Dialog rows built from this list when there is no `ui` (simple filters: no UI code) */
    params?: ParamSpec<V>[];
    /** Own dialog UI: anything in `root`, standard rows via `dlg.params`; called with `this` = the def */
    ui?: (root: HTMLElement, dlg: FilterDialog<V>) => void;
    dialogOptions?: { width?: string; maxWidth?: string };
    /** Helper methods on the def (`this.computeELA` inside `process`); new filters use module functions instead. */
    [key: string]: any;
}

/** `process` mutates the RGBA pixels of the layer canvas in place; the engine masks by the selection and records. */
export interface PixelFilterDef<V = any> extends FilterDefBase<V> {
    mode: 'pixel';
    process: (data: Uint8ClampedArray, w: number, h: number, values: V) => void;
    effects?: PixelEffects;
    /** `process` needs the page (canvas, Image) for these values: dialog previews and Apply run it on the main thread
     *  instead of the filter worker (core/filter-worker.ts). Default: the worker. */
    mainThreadOnly?: boolean | ((values: V) => boolean);
}

/** Canvas CSS filter string, e.g. `values => 'brightness(120%)'`. */
export interface CssFilterDef<V = any> extends FilterDefBase<V> {
    mode: 'css';
    filter: (values: V) => string;
    effects?: PixelEffects;
}

/** The filter owns everything (geometry, several layers, selection-driven, fullscreen workspaces) and must declare it. */
export interface UnifiedFilterDef<V = any> extends FilterDefBase<V> {
    mode: 'unified';
    apply: (ctx: FilterContext<V>) => void;
    effects: FilterEffects;
    /** Opens a FullScreenWorkspace: run() skips saveState and macro recording; the workspace calls saveState in onApply. */
    fullscreen?: boolean;
}

export type FilterDef<V = any> = PixelFilterDef<V> | CssFilterDef<V> | UnifiedFilterDef<V>;

export const Filters = {
    registry: {} as Record<string, FilterDef>,

    /** Called by filter files at import time; the menu item (def.menu) is created by Menu.init. */
    register(id: string, def: FilterDef) {
        def.id = id;
        this.registry[id] = def;
    }
};

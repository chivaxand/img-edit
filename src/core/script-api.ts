// Macro API contract (`api.*` in Macro Runner scripts and recorded lines). Types only plus the list of methods that
// commands serve (core/commands.ts): `App.record(name, ...args)` is typed by `ScriptApi`, so a recorded line always
// names an existing method with fitting arguments. Implementations: actions/macro-runner.ts (hand-written) and
// commands with `api` (actions/commands.ts). Names are public (saved macros): never rename, only add.

export type SelectMode = 'new' | 'add' | 'sub';

/** Text layer fields settable by `api.addTextLayer` / `api.setTextProps` (layer-types/text.ts TEXT_DEFAULTS). */
export interface TextProps {
    text?: string; font?: string; fontSize?: number; color?: string; align?: string; lineHeight?: number;
    boxMode?: string; boxW?: number; boxH?: number; strokeWidth?: number; strokeColor?: string; strokePos?: string;
}

export interface ScriptApi {
    setTool(t: string): void;
    resizeCanvas(w: number, h: number): void;
    increaseCanvasSize(percent: number): void;
    fitCanvasToLayers(): void;

    addEmptyLayer(): void;
    duplicateActiveLayer(): void;
    deleteActiveLayer(): void;
    /** 0 = top layer */
    setActiveLayerIndex(index: number): void;
    setLayerVisible(index: number, visible: boolean): void;
    /** 0..1 (values above 1 are read as percent) */
    setActiveLayerOpacity(op: number): void;
    setActiveLayerBlend(blend: string): void;
    setActiveLayerName(name: string): void;
    setActiveLayerPosition(x: number, y: number): void;
    translateActiveLayer(dx: number, dy: number): void;
    centerActiveLayer(): void;
    mergeActiveLayerDown(): void;
    mergeAllLayers(): void;
    /** -1 = up, 1 = down */
    moveActiveLayer(dir: number): void;
    rasterizeActiveLayer(): void;
    /** Free Transform: the layer drawn into the rect (document px) rotated by `angleRad` about its center */
    transformActiveLayer(x: number, y: number, w: number, h: number, angleRad: number): void;
    addTextLayer(x: number, y: number, props?: TextProps): void;
    setTextProps(props: TextProps): void;

    selectNone(): void;
    selectAll(): void;
    /** Rectangle in document px */
    rectSelect(x: number, y: number, w: number, h: number, mode?: SelectMode): void;
    /** Polygon in active layer pixels */
    lassoSelect(points: { x: number; y: number }[], mode?: SelectMode): void;
    /** Shift the mask by whole layer pixels */
    moveSelection(dx: number, dy: number): void;
    selectLayerAlpha(): void;
    deleteSelection(): void;
    inverseSelection(): void;
    saveSelection(mode?: 'content' | 'mask', inverse?: boolean): void;
    /** toActiveLayer: map the mask onto the active layer (Ctrl+click on a layer thumbnail), else it belongs to the source layer */
    loadSelection(layerIndex?: number, mode?: 'auto' | 'alpha' | 'grayscale', inverse?: boolean, toActiveLayer?: boolean): void;
    growSelection(px: number): void;
    fillSelection(colorHex: string): void;

    applyFilter(filterId: string, params?: Record<string, any>, options?: { newLayer?: boolean }): void;
    setColor(type: 'fg' | 'bg', val: string): void;
    floodFill(x: number, y: number, colorHex: string, tolerance: number, contiguous: boolean, smooth: boolean, cut?: boolean): void;
    magicWandSelect(x: number, y: number, tolerance: number, contiguous: boolean, smooth: boolean): void;
    crop(x: number, y: number, w: number, h: number): void;
    cropAll(x: number, y: number, w: number, h: number): void;
    cropActiveLayer(x: number, y: number, w: number, h: number): void;
    drawLine(sx: number, sy: number, ex: number, ey: number, strokeWidth: number, startCap: string, endCap: string, colorHex: string): void;
    drawShape(type: 'rect' | 'circle', sx: number, sy: number, ex: number, ey: number, strokeWidth: number, fill: boolean, useStroke: boolean, radius: number): void;
    drawGradient(type: 'linear' | 'radial', colors: 'fg-bg' | 'fg-trans', strict: boolean, sx: number, sy: number, ex: number, ey: number): void;

    exportPNG(): void;
    exportJPEG(quality: number, bgColor: string): void;
    exportGIF(loop: number, frames: Array<{ id: number; include: boolean; delay: number }>): void;
    exportICO(sizes?: number[]): void;
    exportICOLayers(): void;
    exportSVG(settings: {
        width?: number; height?: number; unit?: 'mm' | 'cm' | 'in' | 'mil' | 'px'; dpi?: number; keepRatio?: boolean;
        format?: 'image/png' | 'image/jpeg'; quality?: number; bgColor?: string;
    }): void;
}

/** Methods served by commands (`api` field): running the command from the UI records the line, replay runs the command. */
export const COMMAND_API_NAMES = [
    'resizeCanvas', 'fitCanvasToLayers',
    'addEmptyLayer', 'duplicateActiveLayer', 'deleteActiveLayer', 'setActiveLayerIndex', 'setLayerVisible', 'centerActiveLayer',
    'mergeActiveLayerDown', 'mergeAllLayers', 'moveActiveLayer', 'rasterizeActiveLayer', 'transformActiveLayer',
    'selectNone', 'selectAll', 'rectSelect', 'lassoSelect', 'deleteSelection', 'inverseSelection', 'saveSelection', 'loadSelection',
    'setColor'
] as const;
export type CommandApiName = typeof COMMAND_API_NAMES[number];
export type ScriptApiName = keyof ScriptApi;

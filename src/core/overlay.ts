// Screen overlay: a canvas over the visible workspace for tool and selection UI (handles, frames, brush rings,
// marching ants). It has the workspace's screen size at devicePixelRatio, so UI keeps 1 screen px lines at any zoom;
// the document canvas below holds only pixels (layers and previews). pointer-events: none, below dialogs.
// No App import: App.renderOverlay (app.ts) decides what to draw, this module owns the canvas, the view and caches.

/** Document ↔ overlay mapping for one overlay frame. Overlay units are CSS px; the context is pre-scaled by `dpr`. */
export interface ScreenView {
    /** Screen (CSS) px per document px: the zoom */
    readonly scale: number;
    /** Device px per CSS px */
    readonly dpr: number;
    /** Overlay size in CSS px */
    readonly width: number;
    readonly height: number;
    /** Document → overlay CSS px */
    x(docX: number): number;
    y(docY: number): number;
    /** `n` screen px in document units (hit zones and sizes in document math) */
    px(n: number): number;
    /** Overlay CSS px → the nearest position where a 1 px line is crisp (device-pixel aligned) */
    crisp(v: number): number;
    /** Document rect → crisp overlay rect for 1 px strokes */
    rect(docX: number, docY: number, docW: number, docH: number): { x: number; y: number; w: number; h: number };
    /** Context transform for document coords (paths, mask images). Call `screen(ctx)` before `stroke()` so line
     *  widths and dashes stay in screen px. */
    doc(ctx: CanvasRenderingContext2D): void;
    /** Context transform for overlay CSS px (the default when a drawer is called) */
    screen(ctx: CanvasRenderingContext2D): void;
}

class View implements ScreenView {
    scale = 1; dpr = 1; width = 0; height = 0;
    ox = 0; oy = 0;   // document origin in overlay CSS px
    x(docX: number) { return this.ox + docX * this.scale; }
    y(docY: number) { return this.oy + docY * this.scale; }
    px(n: number) { return n / this.scale; }
    crisp(v: number) {
        const off = (Math.round(this.dpr) % 2) / 2;   // odd device width: centre on a device pixel
        return (Math.round(v * this.dpr - off) + off) / this.dpr;
    }
    rect(docX: number, docY: number, docW: number, docH: number) {
        const x0 = this.crisp(this.x(docX)), y0 = this.crisp(this.y(docY));
        const x1 = this.crisp(this.x(docX + docW)), y1 = this.crisp(this.y(docY + docH));
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    doc(ctx: CanvasRenderingContext2D) {
        const k = this.dpr * this.scale;
        ctx.setTransform(k, 0, 0, k, this.ox * this.dpr, this.oy * this.dpr);
    }
    screen(ctx: CanvasRenderingContext2D) { ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); }
}

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let workspace: HTMLElement | null = null;
let docCanvas: HTMLCanvasElement | null = null;
const view = new View();

export const Overlay = {
    init(overlay: HTMLCanvasElement, ws: HTMLElement, doc: HTMLCanvasElement) {
        canvas = overlay; workspace = ws; docCanvas = doc;
        ctx = overlay.getContext('2d')!;
    },

    get view(): ScreenView { return view; },

    /** Places the overlay over the workspace's client box (scrollbars excluded), sizes it for the current dpr,
     *  reads the document canvas position, clears it. Null before init or while the workspace is not laid out. */
    begin(): { ctx: CanvasRenderingContext2D; view: ScreenView } | null {
        if (!canvas || !ctx || !workspace || !docCanvas) return null;
        const parent = canvas.offsetParent as HTMLElement | null;
        const wr = workspace.getBoundingClientRect();
        const pr = parent ? parent.getBoundingClientRect() : { left: 0, top: 0 };
        const left = wr.left + workspace.clientLeft, top = wr.top + workspace.clientTop;
        const w = workspace.clientWidth, h = workspace.clientHeight;
        if (w <= 0 || h <= 0) return null;
        const dpr = window.devicePixelRatio || 1;
        const st = canvas.style, l = `${left - pr.left}px`, t = `${top - pr.top}px`;
        if (st.left !== l) st.left = l;
        if (st.top !== t) st.top = t;
        if (st.width !== `${w}px`) st.width = `${w}px`;
        if (st.height !== `${h}px`) st.height = `${h}px`;
        const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
        if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }

        const cr = docCanvas.getBoundingClientRect();
        view.dpr = dpr; view.width = w; view.height = h;
        view.scale = docCanvas.width ? cr.width / docCanvas.width : 1;
        view.ox = cr.left - left; view.oy = cr.top - top;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cw, ch);
        view.screen(ctx);
        return { ctx, view };
    }
};

/** Square handle centred on (x, y) overlay px, `size` screen px, crisp edges. */
export function drawHandle(c: CanvasRenderingContext2D, x: number, y: number, size: number, fill: string, stroke: string | null = '#007acc') {
    const half = size / 2;
    const x0 = Math.round(x - half), y0 = Math.round(y - half);
    c.fillStyle = fill;
    c.fillRect(x0, y0, size, size);
    if (stroke) {
        c.lineWidth = 1;
        c.strokeStyle = stroke;
        c.strokeRect(x0 + 0.5, y0 + 0.5, size - 1, size - 1);
    }
}

/** Selection edges: boundary runs between selected and unselected mask pixels (alpha ≥ 128), in mask pixels,
 *  4 numbers per run (x0, y0, x1, y1), axis-aligned. Built once per mask change (`selection.outline`). */
export function selectionEdges(mask: HTMLCanvasElement): Float32Array {
    const w = mask.width, h = mask.height;
    const out: number[] = [];
    if (!w || !h) return new Float32Array(0);
    const a = mask.getContext('2d')!.getImageData(0, 0, w, h).data;
    const on = new Uint8Array(w * h);
    for (let i = 0, j = 3; i < on.length; i++, j += 4) on[i] = a[j] >= 128 ? 1 : 0;
    const at = (x: number, y: number) => (x >= 0 && x < w && y >= 0 && y < h) ? on[y * w + x] : 0;
    // Horizontal boundaries (between rows y-1 and y), merged along x
    for (let y = 0; y <= h; y++) {
        let start = -1;
        for (let x = 0; x <= w; x++) {
            const edge = x < w && at(x, y - 1) !== at(x, y);
            if (edge && start < 0) start = x;
            else if (!edge && start >= 0) { out.push(start, y, x, y); start = -1; }
        }
    }
    // Vertical boundaries (between columns x-1 and x), merged along y, row-major with one open run per column
    const open = new Int32Array(w + 1).fill(-1);
    for (let y = 0; y <= h; y++) {
        for (let x = 0; x <= w; x++) {
            const edge = y < h && at(x - 1, y) !== at(x, y);
            if (edge && open[x] < 0) open[x] = y;
            else if (!edge && open[x] >= 0) { out.push(x, open[x], x, y); open[x] = -1; }
        }
    }
    return new Float32Array(out);
}

/** Where a selection mask sits in the document: the owning layer's display rect and pixel size. */
export interface MaskPlacement { x: number; y: number; width: number; height: number; pw: number; ph: number }

/** 50% black over the document outside the selection. */
export function drawSelectionDim(c: CanvasRenderingContext2D, v: ScreenView, mask: HTMLCanvasElement, at: MaskPlacement, docW: number, docH: number) {
    c.save();
    c.fillStyle = 'rgba(0, 0, 0, 0.5)';
    c.fillRect(v.x(0), v.y(0), docW * v.scale, docH * v.scale);
    c.globalCompositeOperation = 'destination-out';
    c.imageSmoothingEnabled = v.scale < 2;   // match the document canvas (pixelated from 200%)
    v.doc(c);
    c.drawImage(mask, at.x, at.y, at.width, at.height);
    c.restore();
}

// Marching ants: the edges stroked once per view into `antsLine` (1 screen px), then every frame the moving
// stripe pattern is cut to that line in `antsFrame` and drawn on the overlay.
let antsLine: HTMLCanvasElement | null = null;
let antsFrame: HTMLCanvasElement | null = null;
let antsKey = '';
let antsEdges: Float32Array | null = null;
let antsPattern: { dpr: number; canvas: HTMLCanvasElement } | null = null;

export function drawMarchingAnts(c: CanvasRenderingContext2D, v: ScreenView, edges: Float32Array, at: MaskPlacement, offset: number) {
    const cw = c.canvas.width, ch = c.canvas.height;
    if (!antsLine) antsLine = document.createElement('canvas');
    if (!antsFrame) antsFrame = document.createElement('canvas');
    const key = [cw, ch, v.dpr, v.scale, v.x(0), v.y(0), at.x, at.y, at.width, at.height, at.pw, at.ph].join(',');
    if (key !== antsKey || edges !== antsEdges || antsLine.width !== cw || antsLine.height !== ch) {
        antsKey = key; antsEdges = edges;
        if (antsLine.width !== cw || antsLine.height !== ch) { antsLine.width = cw; antsLine.height = ch; }
        const lc = antsLine.getContext('2d')!;
        lc.setTransform(1, 0, 0, 1, 0, 0);
        lc.clearRect(0, 0, cw, ch);
        // Device px; segment ends rounded, the line itself centred for crispness
        const d = v.dpr, lw = Math.max(1, Math.round(d)), off = (lw % 2) / 2;
        const sx = at.width / at.pw, sy = at.height / at.ph;
        const X = (lx: number) => (v.x(at.x + lx * sx)) * d, Y = (ly: number) => (v.y(at.y + ly * sy)) * d;
        lc.lineWidth = lw; lc.lineCap = 'square'; lc.strokeStyle = '#fff';
        lc.beginPath();
        for (let i = 0; i < edges.length; i += 4) {
            let x0 = X(edges[i]), y0 = Y(edges[i + 1]), x1 = X(edges[i + 2]), y1 = Y(edges[i + 3]);
            if ((x0 < -lw && x1 < -lw) || (y0 < -lw && y1 < -lw) || (x0 > cw + lw && x1 > cw + lw) || (y0 > ch + lw && y1 > ch + lw)) continue;
            if (y0 === y1) { y0 = y1 = Math.round(y0 - off) + off; x0 = Math.round(x0); x1 = Math.round(x1); }
            else { x0 = x1 = Math.round(x0 - off) + off; y0 = Math.round(y0); y1 = Math.round(y1); }
            lc.moveTo(x0, y0); lc.lineTo(x1, y1);
        }
        lc.stroke();
    }
    if (!antsPattern || antsPattern.dpr !== v.dpr) {
        // 8 x 8 screen px diagonal stripes, black on white
        const n = Math.max(8, Math.round(8 * v.dpr)), k = n / 8;
        const p = document.createElement('canvas');
        p.width = n; p.height = n;
        const pc = p.getContext('2d')!;
        pc.fillStyle = '#fff'; pc.fillRect(0, 0, n, n);
        pc.fillStyle = '#000';
        pc.beginPath(); pc.moveTo(0, 4 * k); pc.lineTo(4 * k, 0); pc.lineTo(8 * k, 0); pc.lineTo(0, 8 * k); pc.closePath(); pc.fill();
        pc.beginPath(); pc.moveTo(4 * k, 8 * k); pc.lineTo(8 * k, 4 * k); pc.lineTo(8 * k, 8 * k); pc.closePath(); pc.fill();
        antsPattern = { dpr: v.dpr, canvas: p };
    }
    if (antsFrame.width !== cw || antsFrame.height !== ch) { antsFrame.width = cw; antsFrame.height = ch; }
    const fc = antsFrame.getContext('2d')!;
    fc.setTransform(1, 0, 0, 1, 0, 0);
    fc.globalCompositeOperation = 'source-over';
    fc.clearRect(0, 0, cw, ch);
    fc.drawImage(antsLine, 0, 0);
    fc.globalCompositeOperation = 'source-in';
    const o = offset * (antsPattern.canvas.width / 8);
    fc.translate(o, o);
    fc.fillStyle = fc.createPattern(antsPattern.canvas, 'repeat')!;
    fc.fillRect(-o, -o, cw, ch);
    fc.setTransform(1, 0, 0, 1, 0, 0);
    fc.globalCompositeOperation = 'source-over';
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(antsFrame, 0, 0);
    c.restore();
}

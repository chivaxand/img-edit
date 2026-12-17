// ICO import/export adapter: each icon image ↔ one layer. Codec (pure, tested): formats/ico-codec.ts.
// Lossless: import stores raw entry/payload + pixel hash in layer.meta.ico; export writes the original bytes
// when the layer is unchanged and its spec (size/depth/kind) was not changed, otherwise re-encodes → docs-ai/formats/ARCH.md.
import { App } from '~/app';
import { UI } from '~/ui/ui';
import { Lib } from '~/libs/index';
import { Layers, type Layer } from '~/core/layers';
import { Formats, type ImportedDoc, type ImportedLayer } from './registry';
import {
    type IcoDirEntry, type IcoImage, type IcoKind, isIco, isPng, parseIco, writeIco, entrySize, decodeDib, encodeDib,
    buildPalette, hashRgba, icoLayerName, parseIcoLayerName, type DibHeader, type DibHints
} from './ico-codec';

// Stored per layer on import (replace whole object, never mutate)
export interface IcoLayerMeta {
    entry: IcoDirEntry;
    data: Uint8Array;
    padBefore?: Uint8Array;
    file: { type: number; trailing?: Uint8Array };
    width: number;
    height: number;
    bpp: number;
    kind: IcoKind;
    hash: string;                // hashRgba of the layer pixels right after import (canvas read-back)
    dibHeader?: DibHeader;
    dibHints?: DibHints;
    palette?: Uint8Array;
}

// Export decision per layer
export interface IcoRowSpec {
    include: boolean;
    width: number;               // output size; dialog offers square SIZES + the layer's own size
    height: number;
    bpp: number;
    kind: IcoKind;
    recognized: 'meta' | 'name' | 'none';
}

const SIZES = [16, 20, 24, 32, 40, 48, 64, 72, 96, 128, 256];
const DEPTHS = [32, 24, 8, 4, 1];

function readRgba(c: HTMLCanvasElement): Uint8ClampedArray {
    return c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
}

function canvasFromRgba(rgba: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
    const { canvas, ctx } = Lib.canvas.create(w, h);
    const img = ctx.createImageData(w, h);
    img.data.set(rgba);
    ctx.putImageData(img, 0, 0);
    return canvas;
}

async function decodePng(data: Uint8Array): Promise<HTMLCanvasElement> {
    const bmp = await createImageBitmap(new Blob([data as any], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const { canvas, ctx } = Lib.canvas.create(bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0);
    return canvas;
}

function encodePng(c: HTMLCanvasElement): Promise<Uint8Array> {
    return new Promise((resolve, reject) => c.toBlob(b => {
        if (!b) return reject(new Error('PNG encoding failed'));
        b.arrayBuffer().then(buf => resolve(new Uint8Array(buf)), reject);
    }, 'image/png'));
}

export const IcoFormat = {
    selectedSizes: [16, 32, 48, 64, 128, 256],
    mode: 'layers' as 'layers' | 'flatten',
    rows: {} as Record<number, IcoRowSpec>,   // by layer id, rebuilt on every dialog open

    // ---------------- Import ----------------

    async importBytes(bytes: Uint8Array): Promise<ImportedDoc> {
        const file = parseIco(bytes);
        const fileInfo = { type: file.type, trailing: file.trailing };
        const layers: ImportedLayer[] = [];
        for (const im of file.images) {
            let canvas: HTMLCanvasElement, bpp: number, kind: IcoKind, dibHeader: DibHeader | undefined, dibHints: DibHints | undefined, palette: Uint8Array | undefined;
            if (isPng(im.data)) {
                canvas = await decodePng(im.data);
                bpp = 32;   // PNG entries are treated as 32-bit (cursor entries reuse bitCount for the hotspot)
                kind = 'PNG';
            } else {
                const d = decodeDib(im.data);
                canvas = canvasFromRgba(d.rgba, d.width, d.height);
                bpp = d.bpp; kind = 'BMP'; dibHeader = d.header; dibHints = d.hints;
                palette = d.bpp <= 8 ? d.palette : undefined;
            }
            const meta: IcoLayerMeta = {
                entry: im.entry, data: im.data, padBefore: im.padBefore, file: fileInfo,
                width: canvas.width, height: canvas.height, bpp, kind, hash: hashRgba(readRgba(canvas)), dibHeader, dibHints, palette
            };
            layers.push({ name: icoLayerName(canvas.width, canvas.height, bpp, kind, palette && palette.length / 4), canvas, meta: { ico: meta } });
        }
        // Only the largest image is visible (ties → higher depth → first)
        let best = 0;
        layers.forEach((l, i) => {
            const a = l.canvas.width * l.canvas.height, b = layers[best].canvas.width * layers[best].canvas.height;
            if (a > b || (a === b && l.meta!.ico.bpp > layers[best].meta!.ico.bpp)) best = i;
        });
        layers.forEach((l, i) => l.visible = i === best);
        return {
            width: Math.max(...layers.map(l => l.canvas.width)),
            height: Math.max(...layers.map(l => l.canvas.height)),
            layers
        };
    },

    // ---------------- Export: layers mode ----------------

    // Default spec: ICO metadata → name "WxH [N-bit] [png|bmp]" matching the layer pixel size → not recognized (skipped)
    defaultSpec(l: Layer): IcoRowSpec {
        const m: IcoLayerMeta | undefined = l.meta && l.meta.ico;
        if (m && m.width === l.canvas.width && m.height === l.canvas.height) {
            return { include: true, width: m.width, height: m.height, bpp: m.bpp, kind: m.kind, recognized: 'meta' };
        }
        const n = parseIcoLayerName(l.name || '');
        if (n && n.width === l.canvas.width && n.height === l.canvas.height && n.width <= 256 && n.height <= 256) {
            const kind = n.kind || (n.width >= 256 ? 'PNG' : 'BMP');
            return { include: true, width: n.width, height: n.height, bpp: kind === 'PNG' ? 32 : (n.bpp || 32), kind, recognized: 'name' };
        }
        const side = Math.min(256, Math.max(l.canvas.width, l.canvas.height));
        const size = SIZES.filter(s => s <= side).pop() || 16;
        return { include: false, width: size, height: size, bpp: 32, kind: size >= 256 ? 'PNG' : 'BMP', recognized: 'none' };
    },

    async encodeLayer(l: Layer, spec: IcoRowSpec): Promise<{ image: IcoImage; passthrough: boolean; reusedPalette?: boolean }> {
        const m: IcoLayerMeta | undefined = l.meta && l.meta.ico;
        let src = l.canvas;
        if (src.width !== spec.width || src.height !== spec.height) {
            const { canvas, ctx } = Lib.canvas.create(spec.width, spec.height);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(src, 0, 0, spec.width, spec.height);
            src = canvas;
        }
        const rgba = readRgba(src);
        const sameSpec = !!m && m.width === spec.width && m.height === spec.height && m.bpp === spec.bpp && m.kind === spec.kind;
        if (m && sameSpec && hashRgba(rgba) === m.hash) {
            return { image: { entry: m.entry, data: m.data, padBefore: m.padBefore }, passthrough: true };
        }
        const entry: IcoDirEntry = sameSpec ? m!.entry
            : { width: spec.width >= 256 ? 0 : spec.width, height: spec.height >= 256 ? 0 : spec.height, colorCount: spec.bpp < 8 ? 1 << spec.bpp : 0, reserved: 0, planes: 1, bitCount: spec.bpp };
        if (spec.kind === 'PNG') {
            return { image: { entry, data: await encodePng(src), padBefore: m && m.padBefore }, passthrough: false };
        }
        let palette: Uint8Array | undefined, reusedPalette: boolean | undefined;
        if (spec.bpp <= 8) {
            const r = buildPalette(rgba, spec.bpp, m && m.bpp === spec.bpp ? m.palette : undefined);
            palette = r.palette; reusedPalette = r.reused;
        }
        // Original conventions only while the original palette is kept (maskIndex refers to it)
        const hints = sameSpec && (spec.bpp > 8 || reusedPalette) ? m!.dibHints : undefined;
        const data = encodeDib({ width: spec.width, height: spec.height, bpp: spec.bpp, rgba, palette, template: sameSpec ? m!.dibHeader : undefined, hints });
        return { image: { entry, data, padBefore: m && m.padBefore }, passthrough: false, reusedPalette };
    },

    // All layers top → bottom (hidden too); rows[] overrides per layer id
    async exportLayers(rows: Record<number, IcoRowSpec> = {}) {
        const images: IcoImage[] = [];
        let fileInfo: IcoLayerMeta['file'] | undefined;
        for (const l of App.state.layers) {
            const spec = rows[l.id] || this.defaultSpec(l);
            if (!spec.include) continue;
            if (!fileInfo && l.meta && l.meta.ico) fileInfo = l.meta.ico.file;
            images.push((await this.encodeLayer(l, spec)).image);
        }
        if (!images.length) { alert('No layers selected for the ICO file.'); return; }
        const bytes = writeIco({ type: fileInfo ? fileInfo.type : 1, images, trailing: fileInfo && fileInfo.trailing });
        Formats.download(bytes, Formats.baseName('favicon') + '.ico', 'image/x-icon');
        App.record('exportICOLayers');
        if (App.popup) App.popup.close();
    },

    // ---------------- Export: flatten mode (generate sizes from the merged image) ----------------

    async generate(sizes: number[] = [16, 32, 48, 64, 128, 256]) {
        if (sizes.length === 0) { alert('Please select at least one resolution.'); return; }
        const master = Layers.renderMerged(App.state.layers, App.state.width, App.state.height, { forExport: true });
        const sorted = sizes.slice().sort((a, b) => a - b);
        const images: IcoImage[] = [];
        for (const sz of sorted) {
            const { canvas, ctx } = Lib.canvas.create(sz, sz);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(master, 0, 0, sz, sz);
            const raw = sz >= 256 ? 0 : sz;
            const entry: IcoDirEntry = { width: raw, height: raw, colorCount: 0, reserved: 0, planes: 1, bitCount: 32 };
            const data = sz >= 256 ? await encodePng(canvas) : encodeDib({ width: sz, height: sz, bpp: 32, rgba: readRgba(canvas) });
            images.push({ entry, data });
        }
        Formats.download(writeIco({ type: 1, images }), Formats.baseName('favicon') + '.ico', 'image/x-icon');
        App.record('exportICO', sorted);
        if (App.popup) App.popup.close();
    },

    // ---------------- Dialog ----------------

    openExportDialog() {
        this.rows = {};
        App.state.layers.forEach(l => this.rows[l.id] = this.defaultSpec(l));
        const anyRecognized = App.state.layers.some(l => this.rows[l.id].recognized !== 'none');
        this.mode = anyRecognized ? 'layers' : 'flatten';
        this.renderDialog();
    },

    renderDialog() {
        const content = UI.createNode('div', { style: 'display:flex; flex-direction:column; gap:12px; padding:5px;' });
        content.appendChild(UI.createRadioGroup({
            label: null,
            value: this.mode,
            options: [{ value: 'layers', label: 'Layers as icon images' }, { value: 'flatten', label: 'Generate sizes from image' }],
            onChange: (v: 'layers' | 'flatten') => { this.mode = v; this.renderDialog(); }
        }));

        if (this.mode === 'flatten') {
            content.appendChild(UI.createHint('Merged visible layers, resized to each selected size (32-bit, 256 as PNG).'));
            content.appendChild(UI.createGrid(2, [16, 32, 48, 64, 128, 256].map(sz => UI.createCheckbox({
                label: `${sz} x ${sz}`,
                value: this.selectedSizes.indexOf(sz) >= 0,
                onChange: (v: boolean) => {
                    if (v && this.selectedSizes.indexOf(sz) < 0) this.selectedSizes.push(sz);
                    else if (!v) this.selectedSizes = this.selectedSizes.filter(s => s !== sz);
                }
            }))));
        } else {
            content.appendChild(UI.createHint('All layers top → bottom, hidden included. Unchanged imported images are written byte-for-byte; edited ones are re-encoded (indexed: original palette if colors fit, else a new one). Layers not recognized by ICO data or name "WxH" are off until you choose a size.'));
            const list = UI.createNode('div', { style: 'display:flex; flex-direction:column; gap:4px; max-height:50vh; overflow:auto;' });
            App.state.layers.forEach(l => list.appendChild(this.renderRow(l)));
            content.appendChild(list);
        }

        const btnRow = UI.createNode('div', { className: 'popup-actions' });
        btnRow.appendChild(UI.createNode('button', { className: 'btn cancel-btn', textContent: 'Cancel', on: { click: () => App.popup!.close() } }));
        btnRow.appendChild(UI.createNode('button', {
            className: 'btn', textContent: 'Export ICO',
            on: { click: () => this.mode === 'flatten' ? this.generate(this.selectedSizes) : this.exportLayers(this.rows) }
        }));
        content.appendChild(btnRow);

        App.popup!.setHtml('<h3>Export ICO</h3>');
        const body = App.popup!.content;
        body.innerHTML = '';
        body.appendChild(content);
        if (this.mode === 'layers') App.popup!.setWidth('760px', '95vw');
        else App.popup!.setWidth('420px', '95vw');
        App.popup!.show();
    },

    renderRow(l: Layer): HTMLElement {
        const spec = this.rows[l.id];
        const m: IcoLayerMeta | undefined = l.meta && l.meta.ico;
        const select = (opts: Array<{ value: string; text: string }>, value: string, onChange: (v: string) => void) => {
            const sel = UI.createNode('select', { className: 'ui-select', style: 'width:auto;', on: { change: (e: Event) => onChange((e.target as HTMLSelectElement).value) } });
            opts.forEach(o => sel.appendChild(UI.createNode('option', { value: o.value, textContent: o.text, selected: o.value === value })));
            return sel;
        };
        const status = UI.createNode('span', { style: 'font-size:11px; opacity:0.7; min-width:90px;' });
        const updateStatus = () => {
            const same = m && m.width === spec.width && m.height === spec.height && m.bpp === spec.bpp && m.kind === spec.kind;
            status.textContent = !spec.include ? (spec.recognized === 'none' ? 'not recognized' : 'skipped')
                : same ? 'original if unchanged' : spec.recognized === 'none' ? 'manual' : 're-encode';
        };
        const update = () => { updateStatus(); };
        const kindSel = select([{ value: 'BMP', text: 'BMP' }, { value: 'PNG', text: 'PNG' }], spec.kind, v => {
            spec.kind = v as IcoKind;
            if (spec.kind === 'PNG') { spec.bpp = 32; (depthSel as HTMLSelectElement).value = '32'; }
            update();
        });
        const depthSel = select(DEPTHS.map(d => ({ value: String(d), text: `${d}-bit` })), String(spec.bpp), v => {
            spec.bpp = parseInt(v);
            if (spec.bpp !== 32 && spec.kind === 'PNG') { spec.kind = 'BMP'; (kindSel as HTMLSelectElement).value = 'BMP'; }
            update();
        });
        const own = `${l.canvas.width}x${l.canvas.height}`;
        const sizes = SIZES.map(s => `${s}x${s}`);
        if (l.canvas.width <= 256 && l.canvas.height <= 256 && sizes.indexOf(own) < 0) sizes.unshift(own);
        const cur = `${spec.width}x${spec.height}`;
        if (sizes.indexOf(cur) < 0) sizes.unshift(cur);
        const sizeSel = select(sizes.map(s => ({ value: s, text: s.replace('x', '×') })), cur, v => {
            const p = v.split('x');
            spec.width = parseInt(p[0]); spec.height = parseInt(p[1]);
            update();
        });
        const chk = UI.createNode('input', { type: 'checkbox', checked: spec.include, on: { change: (e: Event) => { spec.include = (e.target as HTMLInputElement).checked; update(); } } });
        const label = UI.createNode('span', { style: 'flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;', title: l.name, textContent: (l.visible ? '' : '(hidden) ') + l.name });
        updateStatus();
        return UI.createNode('div', { style: 'display:flex; gap:6px; align-items:center;' }, chk, label, sizeSel, depthSel, kindSel, status);
    }
};

Formats.register({
    id: 'ico', name: 'Windows Icon', extensions: ['.ico'],
    sniff: isIco,
    import: (bytes: Uint8Array) => IcoFormat.importBytes(bytes),
    export: { label: 'Export ICO...', order: 13, open: () => IcoFormat.openExportDialog() }
});

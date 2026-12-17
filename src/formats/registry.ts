// File format registry: import (File → layers) and export menu entries. One FileFormatDef per format.
// Codecs stay pure in separate files (formats/ico-codec.ts); defs adapt them to layers/canvas → docs-ai/formats/ARCH.md.
import { App } from '~/app';
import { Layers, type Layer } from '~/core/layers';
import { Commands } from '~/core/commands';

export interface ImportedLayer {
    name: string;
    canvas: HTMLCanvasElement;
    x?: number;
    y?: number;
    visible?: boolean;
    meta?: Record<string, any>;   // format data for lossless export (e.g. meta.ico); replace, never mutate in place
}

export interface ImportedDoc {
    width: number;
    height: number;
    layers: ImportedLayer[];      // index 0 = top, like App.state.layers
}

export interface FileFormatDef {
    id: string;
    name: string;
    extensions: string[];         // lowercase with dot: ['.ico']
    sniff?: (bytes: Uint8Array) => boolean;
    import?: (bytes: Uint8Array, fileName: string) => Promise<ImportedDoc>;
    export?: { label: string; order: number; open: () => void };   // File menu entry
}

export const Formats = {
    registry: {} as Record<string, FileFormatDef>,

    register(def: FileFormatDef) {
        this.registry[def.id] = def;
        const exp = def.export;
        if (exp) Commands.register({ id: 'export.' + def.id, title: exp.label, menu: { path: 'File', order: exp.order },
            enabled: () => App.state.layers.length > 0, run: () => exp.open() });
    },

    // Signature first (handles wrong extensions), then extension
    findImporter(fileName: string, bytes: Uint8Array): FileFormatDef | null {
        const defs = Object.keys(this.registry).map(k => this.registry[k]).filter(d => d.import);
        const bySniff = defs.filter(d => d.sniff && d.sniff(bytes));
        if (bySniff.length) return bySniff[0];
        const ext = fileName.toLowerCase().slice(fileName.lastIndexOf('.'));
        return defs.filter(d => d.extensions.indexOf(ext) >= 0)[0] || null;
    },

    // Open / drop: registered importer, else browser image decoding (PNG, JPEG, WebP, GIF first frame, ...)
    async openFiles(files: FileList | File[]) {
        for (const f of Array.from(files)) {
            try {
                const bytes = new Uint8Array(await f.arrayBuffer());
                const fmt = this.findImporter(f.name, bytes);
                if (fmt) this.applyImport(await fmt.import!(bytes, f.name), f.name, fmt.id);
                else if (f.type.startsWith('image/')) this.applyImport(await this.decodeWithBrowser(f), f.name, 'image');
            } catch (e: any) {
                console.error(e);
                alert(`Cannot open ${f.name}: ${e && e.message ? e.message : e}`);
            }
        }
    },

    decodeWithBrowser(f: File): Promise<ImportedDoc> {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(f);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                const c = document.createElement('canvas');
                c.width = img.width; c.height = img.height;
                c.getContext('2d')!.drawImage(img, 0, 0);
                resolve({ width: img.width, height: img.height, layers: [{ name: f.name, canvas: c }] });
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image decoding failed')); };
            img.src = url;
        });
    },

    // One undo step. Empty document (single blank layer) → replaced and resized; otherwise layers are added on top.
    applyImport(doc: ImportedDoc, fileName: string, formatId: string) {
        App.actions.saveState(`Open ${fileName}`);
        App.recordNote(`Open ${fileName}`);
        const replace = App.state.layers.length === 1 && App.utils.isEmpty(App.state.layers[0].canvas);
        if (replace) {
            App.actions.resizeCanvas(doc.width, doc.height);
            App.state.layers = [];
            App.state.filename = fileName;   // default export name (jpeg/svg)
            App.state.docMeta = { format: formatId, fileName };
            App.utils.centerView();
        }
        const created: Layer[] = doc.layers.map(il => {
            const l = Layers.create('raster', { name: il.name, img: il.canvas })!;
            l.x = il.x || 0;
            l.y = il.y || 0;
            if (il.visible === false) l.visible = false;
            if (il.meta) l.meta = il.meta;
            return l;
        });
        App.state.layers.unshift(...created);
        const active = created.filter(l => l.visible)[0] || created[0];
        if (active) App.actions.setActiveLayer(active.id);
        App.emit('layers:structure');
        App.actions.setTool('move');
    },

    download(data: Uint8Array | Blob, fileName: string, mime = 'application/octet-stream') {
        const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    },

    // File name without extension for exports: imported file name, else fallback
    baseName(fallback = 'export'): string {
        const n = App.state.docMeta && App.state.docMeta.fileName;
        if (!n) return fallback;
        const i = n.lastIndexOf('.');
        return i > 0 ? n.slice(0, i) : n;
    }
};

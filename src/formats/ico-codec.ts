// ICO container + DIB (BMP payload) codec. Pure: no DOM/App → unit-tested in Node (tests/ico-codec-tests.ts).
// Lossless round trip: parseIco keeps every raw field, payload, padding and trailing bytes; writeIco(parseIco(x)) === x
// (except files whose payloads are not in directory order).
// PNG payloads stay as bytes (decode/encode them in the browser adapter, formats/ico.ts).
import { quantize, type RGB } from '~/libs/quantize';

// Raw ICONDIRENTRY fields (width/height 0 = 256). For cursors (type 2) planes/bitCount hold the hotspot.
export interface IcoDirEntry {
    width: number;
    height: number;
    colorCount: number;
    reserved: number;
    planes: number;
    bitCount: number;
}

export interface IcoImage {
    entry: IcoDirEntry;
    data: Uint8Array;   // raw payload: PNG file or DIB (BITMAPINFOHEADER + palette + XOR + AND)
    padBefore?: Uint8Array;  // bytes between the previous payload (or directory) and this one, e.g. 4-byte alignment
}

export interface IcoFile {
    type: number;       // 1 = icon, 2 = cursor
    images: IcoImage[];
    trailing?: Uint8Array;   // bytes after the last payload
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function isPng(d: Uint8Array): boolean {
    if (d.length < 8) return false;
    for (let i = 0; i < 8; i++) if (d[i] !== PNG_SIG[i]) return false;
    return true;
}

function view(d: Uint8Array) { return new DataView(d.buffer, d.byteOffset, d.byteLength); }

export function isIco(bytes: Uint8Array): boolean {
    if (bytes.length < 6) return false;
    const v = view(bytes);
    const type = v.getUint16(2, true), count = v.getUint16(4, true);
    return v.getUint16(0, true) === 0 && (type === 1 || type === 2) && count > 0 && 6 + 16 * count <= bytes.length;
}

export function parseIco(bytes: Uint8Array): IcoFile {
    if (!isIco(bytes)) throw new Error('Not an ICO/CUR file');
    const v = view(bytes);
    const type = v.getUint16(2, true);
    const count = v.getUint16(4, true);
    const images: IcoImage[] = [];
    let end = 6 + 16 * count;   // gaps are measured in directory order; out-of-order files lose them
    for (let i = 0; i < count; i++) {
        const o = 6 + 16 * i;
        const size = v.getUint32(o + 8, true), offset = v.getUint32(o + 12, true);
        if (offset + size > bytes.length) throw new Error(`ICO entry ${i} points outside the file`);
        images.push({
            entry: {
                width: v.getUint8(o), height: v.getUint8(o + 1), colorCount: v.getUint8(o + 2),
                reserved: v.getUint8(o + 3), planes: v.getUint16(o + 4, true), bitCount: v.getUint16(o + 6, true)
            },
            data: bytes.slice(offset, offset + size),
            padBefore: offset > end ? bytes.slice(end, offset) : undefined
        });
        end = Math.max(end, offset + size);
    }
    return { type, images, trailing: end < bytes.length ? bytes.slice(end) : undefined };
}

// Payloads in entry order after the directory, each preceded by its padBefore; then trailing bytes.
export function writeIco(file: IcoFile): Uint8Array {
    const n = file.images.length;
    let offset = 6 + 16 * n;
    const trailing = file.trailing || new Uint8Array(0);
    const total = file.images.reduce((s, im) => s + im.data.length + (im.padBefore ? im.padBefore.length : 0), offset) + trailing.length;
    const out = new Uint8Array(total);
    const v = view(out);
    v.setUint16(0, 0, true);
    v.setUint16(2, file.type, true);
    v.setUint16(4, n, true);
    file.images.forEach((im, i) => {
        const o = 6 + 16 * i, e = im.entry;
        if (im.padBefore) { out.set(im.padBefore, offset); offset += im.padBefore.length; }
        v.setUint8(o, e.width); v.setUint8(o + 1, e.height); v.setUint8(o + 2, e.colorCount); v.setUint8(o + 3, e.reserved);
        v.setUint16(o + 4, e.planes, true); v.setUint16(o + 6, e.bitCount, true);
        v.setUint32(o + 8, im.data.length, true); v.setUint32(o + 12, offset, true);
        out.set(im.data, offset);
        offset += im.data.length;
    });
    out.set(trailing, offset);
    return out;
}

export function entrySize(e: IcoDirEntry): { width: number; height: number } {
    return { width: e.width || 256, height: e.height || 256 };
}

// ---------------- DIB ----------------

// BITMAPINFOHEADER fields (first 40 bytes). height is doubled in icons (XOR + AND).
export interface DibHeader {
    size: number; width: number; height: number; planes: number; bitCount: number; compression: number;
    sizeImage: number; xPelsPerMeter: number; yPelsPerMeter: number; clrUsed: number; clrImportant: number;
}

// Encoder conventions observed in the original payload; passing them back makes re-encoding byte-identical
export interface DibHints {
    maskIndex?: number;      // indexed: palette index stored under transparent (AND-masked) pixels (most frequent)
    andThreshold?: number;   // 32-bit with alpha: AND bit set when alpha < threshold (1 = only alpha 0)
    noAlpha?: boolean;       // 32-bit legacy: alpha bytes all 0, transparency only in the AND mask
}

export interface DibImage {
    header: DibHeader;
    headerBytes: Uint8Array;   // full raw header (may be > 40 bytes)
    width: number;
    height: number;
    bpp: number;
    palette: Uint8Array;       // raw BGRA quads as stored (bpp <= 8), else empty
    rgba: Uint8ClampedArray;   // top-down RGBA
    hints: DibHints;
}

const stride = (w: number, bpp: number) => ((w * bpp + 31) >> 5) * 4;

function readHeader(d: Uint8Array): DibHeader {
    const v = view(d);
    return {
        size: v.getUint32(0, true), width: v.getInt32(4, true), height: v.getInt32(8, true),
        planes: v.getUint16(12, true), bitCount: v.getUint16(14, true), compression: v.getUint32(16, true),
        sizeImage: v.getUint32(20, true), xPelsPerMeter: v.getInt32(24, true), yPelsPerMeter: v.getInt32(28, true),
        clrUsed: v.getUint32(32, true), clrImportant: v.getUint32(36, true)
    };
}

export function paletteCount(h: DibHeader): number {
    return h.bitCount <= 8 ? (h.clrUsed || (1 << h.bitCount)) : 0;
}

export function decodeDib(data: Uint8Array): DibImage {
    const h = readHeader(data);
    if (h.compression !== 0) throw new Error(`DIB compression ${h.compression} not supported`);
    const bpp = h.bitCount;
    if ([1, 4, 8, 24, 32].indexOf(bpp) < 0) throw new Error(`DIB ${bpp}-bit not supported`);
    const w = h.width, ht = Math.abs(h.height) >> 1;
    const palN = paletteCount(h);
    const palette = data.slice(h.size, h.size + palN * 4);
    const xorOff = h.size + palN * 4, xs = stride(w, bpp);
    const andOff = xorOff + xs * ht, as = stride(w, 1);
    const rgba = new Uint8ClampedArray(w * ht * 4);
    const andBit = (x: number, y: number) => {
        const p = andOff + (ht - 1 - y) * as + (x >> 3);
        return p < data.length ? (data[p] >> (7 - (x & 7))) & 1 : 0;
    };
    const idxAt = (row: number, x: number) => {
        const bitPos = x * bpp;
        return (data[row + (bitPos >> 3)] >> (8 - bpp - (bitPos & 7))) & ((1 << bpp) - 1);
    };

    let anyAlpha = false;
    for (let y = 0; y < ht; y++) {
        const row = xorOff + (ht - 1 - y) * xs;   // bottom-up
        for (let x = 0; x < w; x++) {
            const o = (y * w + x) * 4;
            if (bpp === 32) {
                const p = row + x * 4;
                rgba[o] = data[p + 2]; rgba[o + 1] = data[p + 1]; rgba[o + 2] = data[p]; rgba[o + 3] = data[p + 3];
                if (data[p + 3]) anyAlpha = true;
            } else if (bpp === 24) {
                const p = row + x * 3;
                rgba[o] = data[p + 2]; rgba[o + 1] = data[p + 1]; rgba[o + 2] = data[p]; rgba[o + 3] = 255;
            } else {
                const idx = idxAt(row, x);
                rgba[o] = palette[idx * 4 + 2] || 0; rgba[o + 1] = palette[idx * 4 + 1] || 0; rgba[o + 2] = palette[idx * 4] || 0;
                rgba[o + 3] = 255;
            }
        }
    }
    // AND mask: transparency for <32-bit, and for 32-bit images without any alpha (legacy)
    const hints: DibHints = {};
    if (bpp < 32 || !anyAlpha) {
        const maskCounts: Record<number, number> = {};
        for (let y = 0; y < ht; y++) {
            for (let x = 0; x < w; x++) {
                const bit = andBit(x, y);
                rgba[(y * w + x) * 4 + 3] = bit ? 0 : 255;
                if (bit && bpp <= 8) {
                    const i = idxAt(xorOff + (ht - 1 - y) * xs, x);
                    maskCounts[i] = (maskCounts[i] || 0) + 1;
                }
            }
        }
        if (bpp === 32) hints.noAlpha = true;
        if (bpp <= 8) {
            let best = 0, bestN = -1;
            Object.keys(maskCounts).forEach(k => { if (maskCounts[+k] > bestN) { bestN = maskCounts[+k]; best = +k; } });
            hints.maskIndex = best;
        }
    } else {
        // Smallest threshold T with AND = (alpha < T) for every pixel; 1 (alpha 0 only) if the mask is not a threshold
        let maxMasked = -1, minClear = 256;
        for (let y = 0; y < ht; y++) {
            for (let x = 0; x < w; x++) {
                const a = rgba[(y * w + x) * 4 + 3];
                if (andBit(x, y)) { if (a > maxMasked) maxMasked = a; } else if (a < minClear) minClear = a;
            }
        }
        hints.andThreshold = maxMasked < minClear ? maxMasked + 1 : 1;
    }
    return { header: h, headerBytes: data.slice(0, h.size), width: w, height: ht, bpp, palette, rgba, hints };
}

export interface EncodeDibOptions {
    width: number;
    height: number;
    bpp: number;                  // 1 | 4 | 8 | 24 | 32
    rgba: ArrayLike<number>;      // top-down RGBA
    palette?: Uint8Array;         // BGRA quads, required for bpp <= 8 (see buildPalette)
    template?: DibHeader;         // original header: keeps sizeImage policy, pels per meter, clrUsed, clrImportant
    hints?: DibHints;             // original encoder conventions (decodeDib().hints); only with the original palette
}

// sizeImage conventions seen in the wild: 0, XOR only, XOR + AND
function sizeImageFor(t: DibHeader | undefined, xorSize: number, andSize: number): number {
    if (!t) return xorSize + andSize;
    const tx = stride(t.width, t.bitCount) * (Math.abs(t.height) >> 1);
    if (t.sizeImage === 0) return 0;
    if (t.sizeImage === tx) return xorSize;
    return xorSize + andSize;
}

export function encodeDib(o: EncodeDibOptions): Uint8Array {
    const { width: w, height: ht, bpp, rgba } = o;
    const palN = bpp <= 8 ? (o.palette ? o.palette.length / 4 : 0) : 0;
    if (bpp <= 8 && !palN) throw new Error('Palette required for indexed DIB');
    const xs = stride(w, bpp), as = stride(w, 1);
    const xorSize = xs * ht, andSize = as * ht;
    const hdr = 40, xorOff = hdr + palN * 4, andOff = xorOff + xorSize;
    const out = new Uint8Array(andOff + andSize);
    const v = view(out);
    const t = o.template;
    const hints = o.hints || {};
    const andT = hints.andThreshold !== undefined ? hints.andThreshold : 1;
    v.setUint32(0, hdr, true); v.setInt32(4, w, true); v.setInt32(8, ht * 2, true);
    v.setUint16(12, 1, true); v.setUint16(14, bpp, true); v.setUint32(16, 0, true);
    v.setUint32(20, sizeImageFor(t, xorSize, andSize), true);
    v.setInt32(24, t ? t.xPelsPerMeter : 0, true); v.setInt32(28, t ? t.yPelsPerMeter : 0, true);
    // clrUsed: keep the template's value when it still describes the palette (0 = full 1 << bpp)
    const keepClr = t && (t.clrUsed === palN || (t.clrUsed === 0 && palN === (1 << bpp)));
    v.setUint32(32, keepClr ? t!.clrUsed : (palN === (1 << bpp) ? 0 : palN), true);
    v.setUint32(36, t ? t.clrImportant : 0, true);
    if (palN) out.set(o.palette!, hdr);

    // Exact palette lookup, nearest as fallback
    const pal: RGB[] = [];
    const exact: Record<number, number> = {};
    for (let i = 0; i < palN; i++) {
        const c: RGB = [o.palette![i * 4 + 2], o.palette![i * 4 + 1], o.palette![i * 4]];
        pal.push(c);
        const k = (c[0] << 16) | (c[1] << 8) | c[2];
        if (exact[k] === undefined) exact[k] = i;
    }

    for (let y = 0; y < ht; y++) {
        const row = xorOff + (ht - 1 - y) * xs;
        const arow = andOff + (ht - 1 - y) * as;
        for (let x = 0; x < w; x++) {
            const s = (y * w + x) * 4;
            const r = rgba[s], g = rgba[s + 1], b = rgba[s + 2], a = rgba[s + 3];
            const transparent = bpp === 32 && !hints.noAlpha ? a < andT : a < 128;
            if (transparent) out[arow + (x >> 3)] |= 0x80 >> (x & 7);
            if (bpp === 32) {
                const p = row + x * 4;
                out[p] = b; out[p + 1] = g; out[p + 2] = r; out[p + 3] = hints.noAlpha ? 0 : a;
            } else if (bpp === 24) {
                const p = row + x * 3;
                if (!transparent) { out[p] = b; out[p + 1] = g; out[p + 2] = r; }
            } else {
                let idx = hints.maskIndex || 0;
                if (!transparent) {
                    const k = (r << 16) | (g << 8) | b;
                    idx = exact[k] !== undefined ? exact[k] : quantize.nearest(pal, r, g, b);
                }
                const bitPos = x * bpp;
                out[row + (bitPos >> 3)] |= idx << (8 - bpp - (bitPos & 7));
            }
        }
    }
    return out;
}

// Palette (BGRA quads, length 1 << bpp) for an indexed DIB. Reuses the original palette when every
// opaque color is in it; otherwise median cut. Index 0 also backs transparent pixels (masked by AND).
export function buildPalette(rgba: ArrayLike<number>, bpp: number, original?: Uint8Array): { palette: Uint8Array; reused: boolean } {
    const n = 1 << bpp;
    if (original && original.length) {
        const have: Record<number, true> = {};
        for (let i = 0; i < original.length; i += 4) have[(original[i + 2] << 16) | (original[i + 1] << 8) | original[i]] = true;
        let fits = true;
        for (let i = 0; i < rgba.length && fits; i += 4) {
            if (rgba[i + 3] < 128) continue;
            if (!have[(rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]]) fits = false;
        }
        if (fits) return { palette: original, reused: true };
    }
    const colors = quantize.medianCut(rgba, n);
    const palette = new Uint8Array(n * 4);
    colors.forEach((c, i) => { palette[i * 4] = c[2]; palette[i * 4 + 1] = c[1]; palette[i * 4 + 2] = c[0]; });
    return { palette, reused: false };
}

// Fast content hash of RGBA pixels (two FNV-1a variants) → detects "layer unchanged since import"
export function hashRgba(d: ArrayLike<number>): string {
    let h1 = 0x811c9dc5, h2 = 0x01000193 ^ d.length;
    for (let i = 0; i < d.length; i++) {
        h1 = Math.imul(h1 ^ d[i], 0x01000193);
        h2 = Math.imul(h2 + d[i], 0x5bd1e995) ^ (h2 >>> 15);
    }
    return (h1 >>> 0).toString(16) + ':' + (h2 >>> 0).toString(16) + ':' + d.length;
}

// ---------------- Layer naming ----------------

export type IcoKind = 'PNG' | 'BMP';

// "64×64 · 4-bit (16) · BMP" — written on import, parsed back for layers without ICO metadata.
// colors = palette entries actually stored (clrUsed), default 1 << bpp
export function icoLayerName(w: number, h: number, bpp: number, kind: IcoKind, colors?: number): string {
    return `${w}×${h} · ${bpp}-bit${bpp <= 8 ? ` (${colors || (1 << bpp)})` : ''} · ${kind}`;
}

// Size is required ("32x32", "32×32"); depth ("8-bit", "8 bit") and kind (png/bmp) optional → null if absent
export function parseIcoLayerName(name: string): { width: number; height: number; bpp: number | null; kind: IcoKind | null } | null {
    const s = name.match(/(\d+)\s*[x×]\s*(\d+)/i);
    if (!s) return null;
    const b = name.match(/(\d+)\s*-?\s*bit/i);
    const k = name.match(/\b(png|bmp)\b/i);
    const bpp = b ? parseInt(b[1]) : null;
    return {
        width: parseInt(s[1]), height: parseInt(s[2]),
        bpp: bpp !== null && [1, 4, 8, 24, 32].indexOf(bpp) >= 0 ? bpp : null,
        kind: k ? (k[1].toUpperCase() as IcoKind) : null
    };
}

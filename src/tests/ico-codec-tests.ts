// ICO/DIB codec + quantizer. Fixture-based (test-data/ico/*): needs env.readFixture (Node runner), skipped in browser.
import { type TestRunner, type TestEnv, assertAll, expectEqual, expectArrayClose } from './test-helpers';
import { isIco, isPng, parseIco, writeIco, entrySize, decodeDib, encodeDib, buildPalette, hashRgba, icoLayerName, parseIcoLayerName } from '~/formats/ico-codec';
import { quantize } from '~/libs/quantize';

export function runIcoCodecTests(runner: TestRunner, env: TestEnv) {
    // Pure tests (no fixture)
    runner.test('quantize: exact colors kept when they fit', () => {
        const px = [255, 0, 0, 255, 0, 255, 0, 255, 255, 0, 0, 255, 9, 9, 9, 0];
        const pal = quantize.medianCut(px, 16);
        return expectEqual(pal, [[255, 0, 0], [0, 255, 0]]);
    });

    runner.test('quantize: median cut limits palette size', () => {
        const px: number[] = [];
        for (let i = 0; i < 1000; i++) px.push(i % 256, (i * 7) % 256, (i * 13) % 256, 255);
        const pal = quantize.medianCut(px, 16);
        return expectEqual(pal.length, 16, 'palette size');
    });

    runner.test('DIB: encode → decode round trip (4/8/24/32-bit)', () => {
        const w = 5, h = 3, rgba: number[] = [];
        for (let i = 0; i < w * h; i++) rgba.push(i === 4 ? 0 : 200, (i * 40) % 256, 10, i === 4 ? 0 : 255);
        const results = [4, 8, 24, 32].map(bpp => {
            const palette = bpp <= 8 ? buildPalette(rgba, bpp).palette : undefined;
            const dec = decodeDib(encodeDib({ width: w, height: h, bpp, rgba, palette }));
            // transparent pixel colour is not stored in indexed/24-bit → compare alpha everywhere, RGB where opaque
            const exp = rgba.slice(), act = Array.from(dec.rgba);
            if (bpp < 32) for (let i = 0; i < exp.length; i += 4) if (exp[i + 3] === 0) { exp[i] = act[i]; exp[i + 1] = act[i + 1]; exp[i + 2] = act[i + 2]; }
            return expectArrayClose(act, exp, 0, `${bpp}-bit`);
        });
        return assertAll(...results);
    });

    runner.test('hashRgba: one changed byte changes the hash', () => {
        const a = new Uint8Array(64 * 64 * 4), b = a.slice();
        b[1000] = 1;
        return expectEqual(hashRgba(a) !== hashRgba(b), true);
    });

    runner.test('ICO layer names: written names parse back, size-only names recognized', () => assertAll(
        expectEqual(parseIcoLayerName(icoLayerName(64, 64, 4, 'BMP')), { width: 64, height: 64, bpp: 4, kind: 'BMP' }, 'own name'),
        expectEqual(parseIcoLayerName('icon 32x32'), { width: 32, height: 32, bpp: null, kind: null }, 'size only'),
        expectEqual(parseIcoLayerName('48 × 48 8 bit png'), { width: 48, height: 48, bpp: 8, kind: 'PNG' }, 'loose'),
        expectEqual(parseIcoLayerName('Layer 1'), null, 'no size')
    ));

    if (!env.readFixture) {
        console.log('ICO fixture tests skipped (no fixture reader; run ./test.sh)');
        return;
    }
    const read = env.readFixture;
    const bytes = read('ico/synthetic-edge-cases.ico');   // entries documented in test-data/ico/README.md
    const syn = parseIco(bytes);
    const same = (x: Uint8Array, y: Uint8Array) => {
        if (x.length !== y.length) return { equal: false, firstDiff: Math.min(x.length, y.length), len: [x.length, y.length] };
        for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return { equal: false, firstDiff: i, len: [x.length, y.length] };
        return { equal: true };
    };

    runner.test('ICO: writeIco(parseIco(x)) is byte-identical (gap + trailing bytes kept)', () => {
        const r = same(writeIco(syn), bytes);
        return { pass: r.equal, details: r };
    });

    runner.test('ICO: every BMP entry re-encodes byte-identically (decodeDib + encodeDib + hints)', () => {
        const diffs: any[] = [];
        syn.images.forEach((im, i) => {
            if (isPng(im.data)) return;
            const d = decodeDib(im.data);
            const re = encodeDib({ width: d.width, height: d.height, bpp: d.bpp, rgba: d.rgba, palette: d.bpp <= 8 ? d.palette : undefined, template: d.header, hints: d.hints });
            const r = same(re, im.data);
            if (!r.equal) diffs.push({ entry: i, bpp: d.bpp, size: `${d.width}x${d.height}`, hints: d.hints, ...r });
        });
        return { pass: diffs.length === 0, details: diffs };
    });

    runner.test('ICO: detect by signature', () => assertAll(
        expectEqual(isIco(bytes), true, 'ico'),
        expectEqual(isIco(syn.images[8].data), false, 'png is not ico'),
        expectEqual(isPng(syn.images[8].data), true, 'entry 8 is png')
    ));

    runner.test('ICO: directory, gap and trailing bytes', () => assertAll(
        expectEqual(syn.images.map(im => {
            const s = entrySize(im.entry);
            return `${s.width}x${s.height}:${isPng(im.data) ? 'png' : decodeDib(im.data).bpp}`;
        }), ['16x16:1', '20x20:4', '24x24:8', '22x22:24', '32x32:32', '48x32:32', '32x32:png', '64x64:png', '256x256:png', '32x32:8', '32x32:32'], 'entries'),
        expectEqual(!!syn.images[4].padBefore && syn.images[4].padBefore.length, 2, 'gap before entry 4'),
        expectEqual(syn.trailing ? Array.from(syn.trailing) : null, [69, 78, 68], 'trailing "END"')
    ));

    runner.test('DIB hints: mask index, AND threshold, legacy 32-bit', () => {
        const legacy = decodeDib(syn.images[4].data);
        let legacyTransparent = 0;
        for (let i = 3; i < legacy.rgba.length; i += 4) if (legacy.rgba[i] === 0) legacyTransparent++;
        return assertAll(
            expectEqual(decodeDib(syn.images[1].data).hints.maskIndex, 0, '4-bit mask index'),
            expectEqual(decodeDib(syn.images[9].data).hints.maskIndex, 1, '8-bit mask index 1'),
            expectEqual(decodeDib(syn.images[5].data).hints.andThreshold, 1, '32-bit AND = alpha 0'),
            expectEqual((decodeDib(syn.images[10].data).hints.andThreshold || 0) > 64, true, '32-bit AND threshold covers alpha 64'),
            expectEqual(legacy.hints.noAlpha, true, 'legacy noAlpha'),
            expectEqual(legacyTransparent > 0 && legacyTransparent < 32 * 32, true, 'legacy alpha from AND mask')
        );
    });

    runner.test('DIB: palette sizes (1-bit, short 8-bit clrUsed 20)', () => assertAll(
        expectEqual(decodeDib(syn.images[0].data).palette.length / 4, 2, '1-bit'),
        expectEqual(decodeDib(syn.images[2].data).palette.length / 4, 20, '8-bit clrUsed 20')
    ));

    runner.test('DIB: original palette is reused for unchanged indexed pixels', () => {
        const d = decodeDib(syn.images[1].data);   // 20×20 4-bit
        const r = buildPalette(d.rgba, 4, d.palette);
        return assertAll(expectEqual(r.reused, true, 'reused'), expectEqual(r.palette.length, 64, 'bytes'));
    });

    runner.test('DIB: new palette when colours do not fit (4-bit)', () => {
        const d = decodeDib(syn.images[5].data);   // 48×32 32-bit gradient, many colours
        const r = buildPalette(d.rgba, 4, decodeDib(syn.images[1].data).palette);
        const back = decodeDib(encodeDib({ width: d.width, height: d.height, bpp: 4, rgba: d.rgba, palette: r.palette }));
        let maskOk = true;
        for (let i = 0; i < d.rgba.length; i += 4) if ((d.rgba[i + 3] < 128) !== (back.rgba[i + 3] === 0)) { maskOk = false; break; }
        return assertAll(expectEqual(r.reused, false, 'reused'), expectEqual(maskOk, true, 'mask preserved'));
    });
}

import type { Layer } from '~/core/layers';
import { image } from '~/libs/image';
import { computeFeatheredMask } from './utils';

// Exemplar inpainting after Criminisi, Pérez, Toyama (2004): the hole is filled from its border, edges first, each patch
// copied from the best matching known patch. Own additions: coarse-to-fine levels whose results steer the layout as a
// draft, a color offset per patch and Seam Smoothing (re-matched votes).
export namespace ExemplarFill {
    /** Largest color shift per channel a copied patch gets (0..255 scale) */
    const MAX_OFFSET = 48;
    /** Refinement: passes, source shift tried around a used source (pixels), used sources tried per window */
    const REFINE_PASSES = 2;
    const REFINE_SHIFT = 2;
    const MAX_BASES = 8;
    /** Weight of the draft (layout) term for the unknown part of a patch (every 2nd pixel); scaled down along edges except on the coarsest level */
    const GUIDE_WEIGHT = 5;
    /** Coarse levels: halve while the hole is deeper than COARSE_DEPTH half-patches and the image stays COARSE_MIN patches wide */
    const COARSE_DEPTH = 3;
    const COARSE_MIN = 4;

    export interface Options {
        /** Patch side in pixels; even values are rounded up to odd, minimum 3 */
        patchSize: number;
        /** Search square half side, counted from the hole edge */
        searchRadius: number;
        /** 0..1: share of the refinement votes (0 = greedy fill only) */
        smoothing: number;
    }

    /** Fills `hole[i] = 1` pixels of `rgba` in place; other pixels never change. Wide holes are filled coarse to fine. */
    export function fill(rgba: Uint8ClampedArray, w: number, h: number, hole: Uint8Array, opts: Options): void {
        const side = 2 * Math.max(1, Math.floor(Math.max(3, Math.round(opts.patchSize)) / 2)) + 1;
        const levels = [{ rgba, w, h, hole }];
        for (;;) {
            const L = levels[levels.length - 1];
            const d = holeDepth(L.hole, L.w, L.h);
            let maxD = 0;
            for (let i = 0; i < d.length; i++) if (d[i] > maxD) maxD = d[i];
            if (maxD * 2 <= COARSE_DEPTH * (side - 1) || Math.min(L.w, L.h) < 2 * COARSE_MIN * side) break;
            levels.push(downsample(L.rgba, L.w, L.h, L.hole));
        }
        // The filled coarser level, upsampled, is the draft of the next finer one
        let guide: Float32Array | null = null;
        for (let l = levels.length - 1; l >= 0; l--) {
            const L = levels[l];
            const coarsest = l > 0 && l === levels.length - 1;
            fillLevel(L.rgba, L.w, L.h, L.hole, { ...opts, searchRadius: Math.max(1, opts.searchRadius / (1 << l)) }, guide, coarsest);
            if (l > 0) guide = upsampleFeatures(L.rgba, L.w, L.h, levels[l - 1].w, levels[l - 1].h);
        }
    }

    function fillLevel(rgba: Uint8ClampedArray, w: number, h: number, hole: Uint8Array, opts: Options, guide: Float32Array | null, coarsest: boolean): void {
        const n = w * h;
        let remaining = 0;
        for (let i = 0; i < n; i++) if (hole[i]) remaining++;
        if (remaining === 0) return;
        const half = Math.max(1, Math.floor(Math.max(3, Math.round(opts.patchSize)) / 2));
        const side = 2 * half + 1;
        const area = side * side;
        // Structure tensor weights around p (sigma = half / 2)
        const gs = Math.max(1, half >> 1);
        const gw = new Float32Array(area);
        for (let dy = -half; dy <= half; dy++)
            for (let dx = -half; dx <= half; dx++) gw[(dy + half) * side + dx + half] = Math.exp(-(dx * dx + dy * dy) / (2 * gs * gs));
        const smoothing = Math.max(0, Math.min(1, opts.smoothing || 0));

        // Matching features: Lab + alpha (scaled to the L range); luminance for the data term
        const lab = image.convertRgbToLab(rgba, w, h);
        const feat = new Float32Array(n * 4);
        const lum = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            feat[i * 4] = lab[i * 3]; feat[i * 4 + 1] = lab[i * 3 + 1]; feat[i * 4 + 2] = lab[i * 3 + 2];
            feat[i * 4 + 3] = rgba[i * 4 + 3] * (100 / 255);
            lum[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
        }

        const known = new Uint8Array(n);
        const conf = new Float32Array(n);
        for (let i = 0; i < n; i++) if (!hole[i]) { known[i] = 1; conf[i] = 1; }

        // Layout draft of the hole (the coarser level, else a smooth average of the surroundings) and source features
        // blurred to its scale: the unknown part of a candidate must roughly agree with it, so rock does not grow into the sky
        const draft = guide || pushPull(feat, known, w, h);
        const blurred = blurKnown(feat, known, w, h, guide ? 1 : half);

        // Summed-area table of the hole: a source patch must not contain any pixel of the original hole
        const W1 = w + 1;
        const sat = new Int32Array(W1 * (h + 1));
        for (let y = 0; y < h; y++) {
            let row = 0;
            for (let x = 0; x < w; x++) {
                row += hole[y * w + x];
                sat[(y + 1) * W1 + x + 1] = sat[y * W1 + x + 1] + row;
            }
        }
        const holeIn = (x0: number, y0: number, x1: number, y1: number) =>
            sat[(y1 + 1) * W1 + x1 + 1] - sat[y0 * W1 + x1 + 1] - sat[(y1 + 1) * W1 + x0] + sat[y0 * W1 + x0];

        // Distance of each hole pixel to the known area: widens the search
        const depth = holeDepth(hole, w, h);

        // Source of every filled pixel as a shift (source - target); 0, 0 = none (nearest-color fallback)
        const srcDX = new Int32Array(n), srcDY = new Int32Array(n);
        // Vote weight by distance from the window centre (Gaussian, sigma = half the patch)
        const pw = new Float32Array(area);
        for (let dy = -half; dy <= half; dy++)
            for (let dx = -half; dx <= half; dx++) pw[(dy + half) * side + dx + half] = Math.exp(-(dx * dx + dy * dy) / (2 * half * half));

        // Coherence of the structure around a border point (0 texture or flat .. 1 line or edge)
        const coh = new Float32Array(n);
        const knownAt = (x: number, y: number) => {
            x = x < 0 ? 0 : x >= w ? w - 1 : x;
            y = y < 0 ? 0 : y >= h ? h - 1 : y;
            return known[y * w + x];
        };
        const onFront = (i: number) => {
            if (known[i]) return false;
            const x = i % w, y = (i - x) / w;
            return (x > 0 && known[i - 1] === 1) || (x < w - 1 && known[i + 1] === 1) ||
                (y > 0 && known[i - w] === 1) || (y < h - 1 && known[i + w] === 1);
        };
        const priority = (i: number) => {
            const x = i % w, y = (i - x) / w;
            const x0 = Math.max(0, x - half), x1 = Math.min(w - 1, x + half);
            const y0 = Math.max(0, y - half), y1 = Math.min(h - 1, y + half);
            // Confidence: trusted data in the patch
            let c = 0, jxx = 0, jxy = 0, jyy = 0, jw = 0;
            for (let yy = y0; yy <= y1; yy++) {
                for (let xx = x0; xx <= x1; xx++) {
                    const j = yy * w + xx;
                    if (!known[j]) continue;
                    c += conf[j];
                    // Structure tensor near p (Gaussian weights): an edge elsewhere in the patch does not pull its neighbours ahead
                    if (xx > 0 && xx < w - 1 && yy > 0 && yy < h - 1 && known[j - 1] && known[j + 1] && known[j - w] && known[j + w]) {
                        const ax = lum[j + 1] - lum[j - 1], ay = lum[j + w] - lum[j - w];
                        const g = gw[(yy - y + half) * side + xx - x + half];
                        jxx += g * ax * ax; jxy += g * ax * ay; jyy += g * ay * ay; jw += g;
                    }
                }
            }
            // Normal of the border: gradient of the known/unknown indicator (Sobel), points into the known area
            const nx = knownAt(x + 1, y - 1) + 2 * knownAt(x + 1, y) + knownAt(x + 1, y + 1)
                - knownAt(x - 1, y - 1) - 2 * knownAt(x - 1, y) - knownAt(x - 1, y + 1);
            const ny = knownAt(x - 1, y + 1) + 2 * knownAt(x, y + 1) + knownAt(x + 1, y + 1)
                - knownAt(x - 1, y - 1) - 2 * knownAt(x, y - 1) - knownAt(x + 1, y - 1);
            const nl = Math.sqrt(nx * nx + ny * ny);
            // Data term: coherent gradient energy (lambda1 - lambda2: texture scores low, lines and edges high)
            // times how much the isophote (dominant gradient turned 90°) crosses the border
            const tr = jxx + jyy;
            coh[i] = tr > 1e-6 ? Math.sqrt((jxx - jyy) * (jxx - jyy) + 4 * jxy * jxy) / tr : 0;
            let d = 0;
            if (nl > 0 && jw > 0) {
                const th = 0.5 * Math.atan2(2 * jxy, jxx - jyy);
                const coherent = Math.sqrt((jxx - jyy) * (jxx - jyy) + 4 * jxy * jxy);
                d = Math.sqrt(coherent / jw) * Math.abs(-Math.sin(th) * nx + Math.cos(th) * ny) / (nl * 255);
            }
            return (c / area) * (d + 0.001);
        };

        // Border of the hole: list + flag (removed entries are dropped lazily)
        const inFront = new Uint8Array(n);
        const prio = new Float32Array(n);
        let front: number[] = [];
        for (let i = 0; i < n; i++) if (onFront(i)) { inFront[i] = 1; front.push(i); }
        for (let k = 0; k < front.length; k++) prio[front[k]] = priority(front[k]);

        // Per placement: offsets (index deltas) and features of the known target pixels
        const kOff = new Int32Array(area);
        const kFeat = new Float32Array(area * 4);
        const uOff = new Int32Array(area);
        const uFeat = new Float32Array(area * 4);
        const maxR = Math.max(w, h);

        while (remaining > 0) {
            let p = -1, pBest = -1, live = 0;
            for (let k = 0; k < front.length; k++) {
                const i = front[k];
                if (!inFront[i]) continue;
                front[live++] = i;
                if (prio[i] > pBest) { pBest = prio[i]; p = i; }
            }
            front.length = live;
            if (p < 0) break;
            const px = p % w, py = (p - px) / w;
            const ox0 = Math.max(0, px - half) - px, ox1 = Math.min(w - 1, px + half) - px;
            const oy0 = Math.max(0, py - half) - py, oy1 = Math.min(h - 1, py + half) - py;
            let kc = 0;
            for (let dy = oy0; dy <= oy1; dy++) {
                for (let dx = ox0; dx <= ox1; dx++) {
                    const t = p + dy * w + dx;
                    if (!known[t]) continue;
                    kOff[kc] = dy * w + dx;
                    kFeat[kc * 4] = feat[t * 4]; kFeat[kc * 4 + 1] = feat[t * 4 + 1];
                    kFeat[kc * 4 + 2] = feat[t * 4 + 2]; kFeat[kc * 4 + 3] = feat[t * 4 + 3];
                    kc++;
                }
            }
            let uc = 0;
            // The draft decides the layout of texture and flat areas; along lines and edges the known part leads,
            // except on the coarsest level, which only lays out the regions
            const gEff = coarsest ? GUIDE_WEIGHT : GUIDE_WEIGHT * (1 - coh[p]) * (1 - coh[p]);
            if (gEff > 0) {
                for (let dy = oy0; dy <= oy1; dy++) {
                    for (let dx = ox0; dx <= ox1; dx++) {
                        const t = p + dy * w + dx;
                        if (known[t] || ((dx + half) | (dy + half)) & 1) continue;
                        uOff[uc] = dy * w + dx;
                        uFeat[uc * 4] = draft[t * 4]; uFeat[uc * 4 + 1] = draft[t * 4 + 1];
                        uFeat[uc * 4 + 2] = draft[t * 4 + 2]; uFeat[uc * 4 + 3] = draft[t * 4 + 3];
                        uc++;
                    }
                }
            }

            // Best fully known source patch: grow the search square until one fits
            let q = -1;
            for (let R = Math.max(1, Math.round(opts.searchRadius)) + Math.max(0, depth[p] - 1); q < 0; R *= 2) {
                const cx0 = Math.max(-ox0, px - R), cx1 = Math.min(w - 1 - ox1, px + R);
                const cy0 = Math.max(-oy0, py - R), cy1 = Math.min(h - 1 - oy1, py + R);
                let bestD = Infinity, bestDist = Infinity;
                for (let qy = cy0; qy <= cy1; qy++) {
                    for (let qx = cx0; qx <= cx1; qx++) {
                        if (holeIn(qx + ox0, qy + oy0, qx + ox1, qy + oy1) > 0) continue;
                        const qi = qy * w + qx;
                        let d = 0;
                        for (let k = 0; k < kc; k++) {
                            const s = (qi + kOff[k]) * 4, t = k * 4;
                            const d0 = feat[s] - kFeat[t], d1 = feat[s + 1] - kFeat[t + 1];
                            const d2 = feat[s + 2] - kFeat[t + 2], d3 = feat[s + 3] - kFeat[t + 3];
                            d += d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
                            if (d > bestD) break;
                        }
                        for (let k = 0; k < uc && d <= bestD; k++) {
                            const s = (qi + uOff[k]) * 4, t = k * 4;
                            const d0 = blurred[s] - uFeat[t], d1 = blurred[s + 1] - uFeat[t + 1];
                            const d2 = blurred[s + 2] - uFeat[t + 2], d3 = blurred[s + 3] - uFeat[t + 3];
                            d += gEff * (d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3);
                        }
                        if (d > bestD) continue;
                        const dist = (qx - px) * (qx - px) + (qy - py) * (qy - py);
                        if (d < bestD || dist < bestDist) { bestD = d; bestDist = dist; q = qi; }
                    }
                }
                if (R >= maxR) break;
            }
            if (q < 0) break;

            // Color offset: mean (target - source) over the known pixels, damped when few are known
            let o0 = 0, o1 = 0, o2 = 0;
            for (let k = 0; k < kc; k++) {
                const t = (p + kOff[k]) * 4, s = (q + kOff[k]) * 4;
                o0 += rgba[t] - rgba[s]; o1 += rgba[t + 1] - rgba[s + 1]; o2 += rgba[t + 2] - rgba[s + 2];
            }
            const damp = Math.min(1, kc / (area / 2)) / kc;
            o0 = clampOffset(o0 * damp); o1 = clampOffset(o1 * damp); o2 = clampOffset(o2 * damp);

            // Copy the unknown pixels
            const c = priorityConfidence(p);
            const qx = q % w, shiftX = qx - px, shiftY = (q - qx) / w - py;
            for (let dy = oy0; dy <= oy1; dy++) {
                for (let dx = ox0; dx <= ox1; dx++) {
                    const off = dy * w + dx, t = p + off;
                    if (known[t]) continue;
                    const s = q + off;
                    rgba[t * 4] = rgba[s * 4] + o0; rgba[t * 4 + 1] = rgba[s * 4 + 1] + o1;
                    rgba[t * 4 + 2] = rgba[s * 4 + 2] + o2; rgba[t * 4 + 3] = rgba[s * 4 + 3];
                    srcDX[t] = shiftX; srcDY[t] = shiftY;
                    if (o0 === 0 && o1 === 0 && o2 === 0) {
                        feat[t * 4] = feat[s * 4]; feat[t * 4 + 1] = feat[s * 4 + 1]; feat[t * 4 + 2] = feat[s * 4 + 2];
                        lum[t] = lum[s];
                    } else {
                        const L = image.rgbToLab(rgba[t * 4], rgba[t * 4 + 1], rgba[t * 4 + 2]);
                        feat[t * 4] = L[0]; feat[t * 4 + 1] = L[1]; feat[t * 4 + 2] = L[2];
                        lum[t] = 0.299 * rgba[t * 4] + 0.587 * rgba[t * 4 + 1] + 0.114 * rgba[t * 4 + 2];
                    }
                    feat[t * 4 + 3] = feat[s * 4 + 3];
                    known[t] = 1;
                    conf[t] = c;
                    inFront[t] = 0;
                    remaining--;
                }
            }

            // Border and priorities near the patch
            const m = half + 2;
            const ux0 = Math.max(0, px + ox0 - m), ux1 = Math.min(w - 1, px + ox1 + m);
            const uy0 = Math.max(0, py + oy0 - m), uy1 = Math.min(h - 1, py + oy1 + m);
            for (let y = uy0; y <= uy1; y++) {
                for (let x = ux0; x <= ux1; x++) {
                    const i = y * w + x;
                    if (onFront(i)) {
                        if (!inFront[i]) { inFront[i] = 1; front.push(i); }
                        prio[i] = priority(i);
                    } else inFront[i] = 0;
                }
            }
        }

        // Confidence of the pixels filled from the patch at p
        function priorityConfidence(p: number): number {
            const x = p % w, y = (p - x) / w;
            let c = 0;
            for (let yy = Math.max(0, y - half); yy <= Math.min(h - 1, y + half); yy++)
                for (let xx = Math.max(0, x - half); xx <= Math.min(w - 1, x + half); xx++)
                    if (known[yy * w + xx]) c += conf[yy * w + xx];
            return c / area;
        }

        // No fully known patch fits anywhere: nearest known color, breadth first
        if (remaining > 0) {
            let queue: number[] = [];
            for (let i = 0; i < n; i++) if (known[i]) queue.push(i);
            while (queue.length > 0 && remaining > 0) {
                const next: number[] = [];
                for (const i of queue) {
                    const x = i % w, y = (i - x) / w;
                    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
                    for (const j of nb) {
                        if (j < 0 || known[j]) continue;
                        rgba[j * 4] = rgba[i * 4]; rgba[j * 4 + 1] = rgba[i * 4 + 1];
                        rgba[j * 4 + 2] = rgba[i * 4 + 2]; rgba[j * 4 + 3] = rgba[i * 4 + 3];
                        known[j] = 1;
                        remaining--;
                        next.push(j);
                    }
                }
                queue = next;
            }
        }

        if (smoothing > 0) refine();

        function refine() {
            let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
            for (let i = 0; i < n; i++) {
                if (!hole[i]) continue;
                const x = i % w, y = (i - x) / w;
                if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
            }
            const step = Math.max(1, Math.round(half / 2));
            const centers: number[] = [];
            for (let y = Math.max(0, by0 - half); y <= Math.min(h - 1, by1 + half); y += step)
                for (let x = Math.max(0, bx0 - half); x <= Math.min(w - 1, bx1 + half); x += step)
                    if (holeIn(Math.max(0, x - half), Math.max(0, y - half), Math.min(w - 1, x + half), Math.min(h - 1, y + half)) > 0) centers.push(y * w + x);
            const greedy = new Uint8ClampedArray(rgba);
            const acc = new Float32Array(n * 4), accW = new Float32Array(n), topW = new Float32Array(n);
            const nextDX = new Int32Array(n), nextDY = new Int32Array(n);
            const bases = new Int32Array(MAX_BASES * 2);
            for (let pass = 0; pass < REFINE_PASSES; pass++) {
                acc.fill(0); accW.fill(0); topW.fill(0);
                for (const c of centers) {
                    const cx = c % w, cy = (c - cx) / w;
                    const ox0 = Math.max(0, cx - half) - cx, ox1 = Math.min(w - 1, cx + half) - cx;
                    const oy0 = Math.max(0, cy - half) - cy, oy1 = Math.min(h - 1, cy + half) - cy;
                    // Sources the window's hole pixels use now
                    let nb = 0;
                    for (let dy = oy0; dy <= oy1 && nb < MAX_BASES; dy++) {
                        for (let dx = ox0; dx <= ox1 && nb < MAX_BASES; dx++) {
                            const t = c + dy * w + dx;
                            if (!hole[t] || (srcDX[t] === 0 && srcDY[t] === 0)) continue;
                            let seen = false;
                            for (let b = 0; b < nb; b++) if (bases[b * 2] === srcDX[t] && bases[b * 2 + 1] === srcDY[t]) { seen = true; break; }
                            if (!seen) { bases[nb * 2] = srcDX[t]; bases[nb * 2 + 1] = srcDY[t]; nb++; }
                        }
                    }
                    let bestD = Infinity, bestShift = Infinity, bx = 0, by = 0, found = false;
                    for (let b = 0; b < nb; b++) {
                        for (let ry = -REFINE_SHIFT; ry <= REFINE_SHIFT; ry++) {
                            for (let rx = -REFINE_SHIFT; rx <= REFINE_SHIFT; rx++) {
                                const sx = bases[b * 2] + rx, sy = bases[b * 2 + 1] + ry;
                                const qx = cx + sx, qy = cy + sy;
                                if (qx + ox0 < 0 || qx + ox1 >= w || qy + oy0 < 0 || qy + oy1 >= h) continue;
                                if (holeIn(qx + ox0, qy + oy0, qx + ox1, qy + oy1) > 0) continue;
                                let d = 0;
                                for (let dy = oy0; dy <= oy1 && d <= bestD; dy++) {
                                    for (let dx = ox0; dx <= ox1; dx++) {
                                        const t = (c + dy * w + dx) * 4, s = (c + (sy + dy) * w + sx + dx) * 4;
                                        const d0 = feat[s] - feat[t], d1 = feat[s + 1] - feat[t + 1];
                                        const d2 = feat[s + 2] - feat[t + 2], d3 = feat[s + 3] - feat[t + 3];
                                        d += d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
                                    }
                                }
                                const shift = sx * sx + sy * sy;
                                if (d < bestD || (d === bestD && shift < bestShift)) { bestD = d; bestShift = shift; bx = sx; by = sy; found = true; }
                            }
                        }
                    }
                    if (!found) continue;
                    // Color offset anchored on the window's original known pixels
                    let o0 = 0, o1 = 0, o2 = 0, kn = 0;
                    for (let dy = oy0; dy <= oy1; dy++) {
                        for (let dx = ox0; dx <= ox1; dx++) {
                            const t = c + dy * w + dx;
                            if (hole[t]) continue;
                            const s = t + by * w + bx;
                            o0 += rgba[t * 4] - rgba[s * 4]; o1 += rgba[t * 4 + 1] - rgba[s * 4 + 1]; o2 += rgba[t * 4 + 2] - rgba[s * 4 + 2];
                            kn++;
                        }
                    }
                    if (kn > 0) {
                        const damp = Math.min(1, kn / (area / 2)) / kn;
                        o0 = clampOffset(o0 * damp); o1 = clampOffset(o1 * damp); o2 = clampOffset(o2 * damp);
                    }
                    for (let dy = oy0; dy <= oy1; dy++) {
                        for (let dx = ox0; dx <= ox1; dx++) {
                            const t = c + dy * w + dx;
                            if (!hole[t]) continue;
                            const s = (t + by * w + bx) * 4, wt = pw[(dy + half) * side + dx + half];
                            acc[t * 4] += (rgba[s] + o0) * wt; acc[t * 4 + 1] += (rgba[s + 1] + o1) * wt;
                            acc[t * 4 + 2] += (rgba[s + 2] + o2) * wt; acc[t * 4 + 3] += rgba[s + 3] * wt;
                            accW[t] += wt;
                            if (wt > topW[t]) { topW[t] = wt; nextDX[t] = bx; nextDY[t] = by; }
                        }
                    }
                }
                for (let i = 0; i < n; i++) {
                    if (!hole[i] || accW[i] <= 0) continue;
                    for (let ch = 0; ch < 4; ch++) rgba[i * 4 + ch] = acc[i * 4 + ch] / accW[i];
                    srcDX[i] = nextDX[i]; srcDY[i] = nextDY[i];
                    const L = image.rgbToLab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
                    feat[i * 4] = L[0]; feat[i * 4 + 1] = L[1]; feat[i * 4 + 2] = L[2]; feat[i * 4 + 3] = rgba[i * 4 + 3] * (100 / 255);
                }
            }
            for (let i = 0; i < n; i++) {
                if (!hole[i]) continue;
                for (let ch = 0; ch < 4; ch++) {
                    const k = i * 4 + ch;
                    rgba[k] = greedy[k] + (rgba[k] - greedy[k]) * smoothing;
                }
            }
        }
    }

    /** Chessboard distance of each hole pixel to the nearest known pixel (two passes) */
    function holeDepth(hole: Uint8Array, w: number, h: number): Int32Array {
        const n = w * h, depth = new Int32Array(n);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                if (!hole[i]) continue;
                let d = n;
                if (x > 0) d = Math.min(d, depth[i - 1] + 1);
                if (y > 0) {
                    d = Math.min(d, depth[i - w] + 1);
                    if (x > 0) d = Math.min(d, depth[i - w - 1] + 1);
                    if (x < w - 1) d = Math.min(d, depth[i - w + 1] + 1);
                }
                depth[i] = d;
            }
        }
        for (let y = h - 1; y >= 0; y--) {
            for (let x = w - 1; x >= 0; x--) {
                const i = y * w + x;
                if (!hole[i]) continue;
                let d = depth[i];
                if (x < w - 1) d = Math.min(d, depth[i + 1] + 1);
                if (y < h - 1) {
                    d = Math.min(d, depth[i + w] + 1);
                    if (x < w - 1) d = Math.min(d, depth[i + w + 1] + 1);
                    if (x > 0) d = Math.min(d, depth[i + w - 1] + 1);
                }
                depth[i] = d;
            }
        }
        return depth;
    }

    /** Half size: a pixel is known only if its 2x2 block is fully known (then the block mean) */
    function downsample(rgba: Uint8ClampedArray, w: number, h: number, hole: Uint8Array) {
        const cw = (w + 1) >> 1, ch = (h + 1) >> 1;
        const out = new Uint8ClampedArray(cw * ch * 4), outHole = new Uint8Array(cw * ch);
        for (let cy = 0; cy < ch; cy++) {
            for (let cx = 0; cx < cw; cx++) {
                const j = cy * cw + cx;
                let r = 0, g = 0, b = 0, a = 0;
                for (let k = 0; k < 4; k++) {
                    const i = Math.min(h - 1, 2 * cy + (k >> 1)) * w + Math.min(w - 1, 2 * cx + (k & 1));
                    if (hole[i]) outHole[j] = 1;
                    r += rgba[i * 4]; g += rgba[i * 4 + 1]; b += rgba[i * 4 + 2]; a += rgba[i * 4 + 3];
                }
                if (outHole[j]) continue;
                out[j * 4] = r / 4; out[j * 4 + 1] = g / 4; out[j * 4 + 2] = b / 4; out[j * 4 + 3] = a / 4;
            }
        }
        return { rgba: out, w: cw, h: ch, hole: outHole };
    }

    /** Matching features (Lab + scaled alpha) of a coarse image, bilinear at twice the size (fw x fh) */
    function upsampleFeatures(rgba: Uint8ClampedArray, w: number, h: number, fw: number, fh: number): Float32Array {
        const lab = image.convertRgbToLab(rgba, w, h);
        const f = new Float32Array(w * h * 4);
        for (let i = 0; i < w * h; i++) {
            f[i * 4] = lab[i * 3]; f[i * 4 + 1] = lab[i * 3 + 1]; f[i * 4 + 2] = lab[i * 3 + 2]; f[i * 4 + 3] = rgba[i * 4 + 3] * (100 / 255);
        }
        const out = new Float32Array(fw * fh * 4);
        for (let y = 0; y < fh; y++) {
            const sy = Math.min(h - 1, Math.max(0, (y + 0.5) / 2 - 0.5)), y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), ay = sy - y0;
            for (let x = 0; x < fw; x++) {
                const sx = Math.min(w - 1, Math.max(0, (x + 0.5) / 2 - 0.5)), x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), ax = sx - x0;
                const o = (y * fw + x) * 4;
                for (let k = 0; k < 4; k++) {
                    out[o + k] = (f[(y0 * w + x0) * 4 + k] * (1 - ax) + f[(y0 * w + x1) * 4 + k] * ax) * (1 - ay)
                        + (f[(y1 * w + x0) * 4 + k] * (1 - ax) + f[(y1 * w + x1) * 4 + k] * ax) * ay;
                }
            }
        }
        return out;
    }

    /** Push-pull: averages of the known pixels on a pyramid; empty pixels take the coarser level (bilinear) */
    function pushPull(f: Float32Array, m: Uint8Array, w: number, h: number): Float32Array {
        let lw = w, lh = h, v = new Float32Array(w * h * 4), c = new Float32Array(w * h);
        for (let i = 0; i < w * h; i++) if (m[i]) { c[i] = 1; for (let k = 0; k < 4; k++) v[i * 4 + k] = f[i * 4 + k]; }
        const levels = [{ w: lw, h: lh, v, c }];
        while (lw > 1 || lh > 1) {
            const nw = (lw + 1) >> 1, nh = (lh + 1) >> 1, nv = new Float32Array(nw * nh * 4), nc = new Float32Array(nw * nh);
            for (let y = 0; y < lh; y++) {
                for (let x = 0; x < lw; x++) {
                    const i = y * lw + x;
                    if (!c[i]) continue;
                    const j = (y >> 1) * nw + (x >> 1);
                    nc[j] += c[i];
                    for (let k = 0; k < 4; k++) nv[j * 4 + k] += v[i * 4 + k];
                }
            }
            lw = nw; lh = nh; v = nv; c = nc;
            levels.push({ w: lw, h: lh, v, c });
        }
        for (const L of levels) for (let i = 0; i < L.w * L.h; i++) if (L.c[i] > 0) for (let k = 0; k < 4; k++) L.v[i * 4 + k] /= L.c[i];
        for (let l = levels.length - 2; l >= 0; l--) {
            const L = levels[l], U = levels[l + 1];
            for (let y = 0; y < L.h; y++) {
                for (let x = 0; x < L.w; x++) {
                    const i = y * L.w + x;
                    if (L.c[i] > 0) continue;
                    const fx = Math.min(U.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5)), fy = Math.min(U.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
                    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(U.w - 1, x0 + 1), y1 = Math.min(U.h - 1, y0 + 1);
                    const ax = fx - x0, ay = fy - y0;
                    for (let k = 0; k < 4; k++) {
                        L.v[i * 4 + k] = (U.v[(y0 * U.w + x0) * 4 + k] * (1 - ax) + U.v[(y0 * U.w + x1) * 4 + k] * ax) * (1 - ay)
                            + (U.v[(y1 * U.w + x0) * 4 + k] * (1 - ax) + U.v[(y1 * U.w + x1) * 4 + k] * ax) * ay;
                    }
                }
            }
        }
        return levels[0].v;
    }

    /** Box blur (radius r) of 4-channel features over the known pixels only */
    function blurKnown(f: Float32Array, m: Uint8Array, w: number, h: number, r: number): Float32Array {
        const tv = new Float32Array(w * h * 4), tc = new Float32Array(w * h), out = new Float32Array(w * h * 4);
        const sv = [0, 0, 0, 0];
        for (let y = 0; y < h; y++) {
            let sc = 0; sv[0] = sv[1] = sv[2] = sv[3] = 0;
            for (let x = -r; x < w; x++) {
                const a = x + r, b = x - r - 1;
                if (a < w) { const i = y * w + a; if (m[i]) { sc++; for (let k = 0; k < 4; k++) sv[k] += f[i * 4 + k]; } }
                if (b >= 0) { const i = y * w + b; if (m[i]) { sc--; for (let k = 0; k < 4; k++) sv[k] -= f[i * 4 + k]; } }
                if (x >= 0) { const i = y * w + x; tc[i] = sc; for (let k = 0; k < 4; k++) tv[i * 4 + k] = sv[k]; }
            }
        }
        for (let x = 0; x < w; x++) {
            let sc = 0; sv[0] = sv[1] = sv[2] = sv[3] = 0;
            for (let y = -r; y < h; y++) {
                const a = y + r, b = y - r - 1;
                if (a < h) { const i = a * w + x; sc += tc[i]; for (let k = 0; k < 4; k++) sv[k] += tv[i * 4 + k]; }
                if (b >= 0) { const i = b * w + x; sc -= tc[i]; for (let k = 0; k < 4; k++) sv[k] -= tv[i * 4 + k]; }
                if (y >= 0 && sc > 0) { const i = y * w + x; for (let k = 0; k < 4; k++) out[i * 4 + k] = sv[k] / sc; }
            }
        }
        return out;
    }

    function clampOffset(v: number) { return v < -MAX_OFFSET ? -MAX_OFFSET : v > MAX_OFFSET ? MAX_OFFSET : v; }

    /** Inpaint adapter: hole = mask alpha > 0; the result is blended in by the feathered mask (`softness`). */
    export function inpaint(layer: Layer, maskCanvas: HTMLCanvasElement, patchSize = 9, searchRadius = 50, smoothing = 80, softness = 0) {
        const w = layer.canvas.width;
        const h = layer.canvas.height;
        const imgData = layer.ctx.getImageData(0, 0, w, h);
        const pixels = imgData.data;
        const m = maskCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
        const hole = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) hole[i] = m[i * 4 + 3] > 0 ? 1 : 0;
        const filled = new Uint8ClampedArray(pixels);
        fill(filled, w, h, hole, { patchSize, searchRadius, smoothing: smoothing / 100 });
        const weight = computeFeatheredMask(maskCanvas, w, h, softness);
        for (let i = 0; i < w * h; i++) {
            const a = weight[i];
            if (a <= 0) continue;
            for (let ch = 0; ch < 4; ch++) {
                const k = i * 4 + ch;
                pixels[k] = Math.round(pixels[k] * (1 - a) + filled[k] * a);
            }
        }
        layer.ctx.putImageData(imgData, 0, 0);
    }
}

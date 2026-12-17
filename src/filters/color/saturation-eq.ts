import { Filters, type FilterDialog } from '~/core/filter-registry';
import { UI } from '~/ui/ui';
import type { Layer } from '~/core/layers';

/** Dialog values: the EQ state plus `_luts` (derived from it before every preview, not recorded) */
type EQValues = EQState & { _luts?: ReturnType<typeof generateLUTs> };

Filters.register('saturation-eq', {
    name: 'Saturation Equalizer',
    mode: 'pixel',
    menu: {
        path: 'Color',
        label: 'Saturation EQ...',
        order: 103
    },

    defaults: {
        mode: 'hueSat',
        tapsCount: 6,
        smoothness: 1.0,
        skinProtect: false,
        soloPreview: false,
        hueSatTaps: createDefaultTaps(6, 360),
        hueHueTaps: createDefaultTaps(6, 360),
        lumSatTaps: createDefaultTaps(6, 255),
        satSatTaps: createDefaultTaps(6, 255)
    },

    ui(root: HTMLElement, dlg: FilterDialog<EQValues>) {
        const state = dlg.values;
        const layer = dlg.layer;

        let selectedTapIndex = -1;
        let isDragging = false;

        // Every change: LUTs from the new values, then preview and graph
        const refreshLuts = () => { state._luts = generateLUTs(state); };
        const update = () => {
            refreshLuts();
            dlg.preview();
            drawCanvas();
        };

        root.appendChild(UI.createHint('Drag handles up/down to adjust. Scroll wheel over handles adjusts width (Q-factor). Double-click resets a handle.'));

        // Mode Switcher Tabs
        const tabContainer = UI.createNode('div', { style: 'display: flex; gap: 4px; margin-bottom: 8px;' });
        const tabs: Array<{ mode: EQMode; label: string }> = [
            { mode: 'hueSat', label: 'Hue → Sat' },
            { mode: 'hueHue', label: 'Hue → Shift' },
            { mode: 'lumSat', label: 'Lum → Sat' },
            { mode: 'satSat', label: 'Sat → Sat' }
        ];

        const tabButtons: HTMLButtonElement[] = [];
        tabs.forEach(t => {
            const btn = UI.createButton({
                label: t.label,
                className: 'btn',
                style: { flex: '1', fontSize: '11px', padding: '4px 2px' },
                onClick: () => {
                    state.mode = t.mode;
                    selectedTapIndex = -1;
                    tabButtons.forEach(b => b.style.opacity = '0.6');
                    btn.style.opacity = '1.0';
                    update();
                }
            });
            if (t.mode !== state.mode) btn.style.opacity = '0.6';
            tabButtons.push(btn);
            tabContainer.appendChild(btn);
        });
        root.appendChild(tabContainer);

        // Canvas Equalizer Graph
        const cvsWidth = 340;
        const cvsHeight = 140;
        const graphObj = UI.createCanvas({
            width: cvsWidth,
            height: cvsHeight,
            style: { border: '1px solid #555', borderRadius: '4px', cursor: 'crosshair', width: '100%', display: 'block', marginBottom: '8px' }
        });
        const cvs = graphObj.element;
        const ctx = graphObj.ctx!;

        root.appendChild(graphObj.element);

        // Thumbnail with Dropper
        const thumbObj = UI.createCanvas({
            source: layer.canvas,
            maxW: 340,
            maxH: 90,
            style: { border: '1px solid #444', borderRadius: '4px', cursor: 'pointer', margin: '0 auto 8px auto', display: 'block' },
            on: {
                click: (e: Event) => {
                    const r = thumbObj.element.getBoundingClientRect();
                    if (r.width === 0 || r.height === 0) return;
                    const x = Math.max(0, Math.min(thumbObj.element.width - 1, Math.floor(((e as MouseEvent).clientX - r.left) * (thumbObj.element.width / r.width))));
                    const y = Math.max(0, Math.min(thumbObj.element.height - 1, Math.floor(((e as MouseEvent).clientY - r.top) * (thumbObj.element.height / r.height))));
                    const p = thumbObj.ctx!.getImageData(x, y, 1, 1).data;

                    const max = Math.max(p[0], p[1], p[2]);
                    const min = Math.min(p[0], p[1], p[2]);
                    const d = max - min;

                    let hue = 0;
                    if (d !== 0) {
                        if (max === p[0]) hue = ((p[1] - p[2]) / d) % 6;
                        else if (max === p[1]) hue = (p[2] - p[0]) / d + 2;
                        else hue = (p[0] - p[1]) / d + 4;
                        hue *= 60;
                        if (hue < 0) hue += 360;
                    }

                    const activeTaps = getActiveTaps();
                    const maxVal = (state.mode === 'hueSat' || state.mode === 'hueHue') ? 360 : 255;
                    let targetVal = hue;

                    if (state.mode === 'lumSat') {
                        targetVal = 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
                    } else if (state.mode === 'satSat') {
                        targetVal = (max === 0 ? 0 : d / max) * 255;
                    }

                    let closestIdx = 0;
                    let minDist = Infinity;
                    activeTaps.forEach((t, idx) => {
                        let dist = Math.abs(t.hue - targetVal);
                        if (maxVal === 360 && dist > 180) dist = 360 - dist;
                        if (dist < minDist) {
                            minDist = dist;
                            closestIdx = idx;
                        }
                    });

                    selectedTapIndex = closestIdx;
                    drawCanvas();
                }
            }
        });
        root.appendChild(UI.createRow('Target Picker', thumbObj.element));

        function getActiveTaps(): EQTap[] {
            if (state.mode === 'hueSat') return state.hueSatTaps;
            if (state.mode === 'hueHue') return state.hueHueTaps;
            if (state.mode === 'lumSat') return state.lumSatTaps;
            return state.satSatTaps;
        }

        function drawCanvas() {
            if (!ctx) return;
            ctx.clearRect(0, 0, cvsWidth, cvsHeight);

            // 1. Draw Background Gradient
            const maxVal = (state.mode === 'hueSat' || state.mode === 'hueHue') ? 360 : 255;
            const bgGrad = ctx.createLinearGradient(0, 0, cvsWidth, 0);

            if (state.mode === 'hueSat' || state.mode === 'hueHue') {
                for (let i = 0; i <= 360; i += 60) {
                    bgGrad.addColorStop(i / 360, `hsl(${i}, 80%, 45%)`);
                }
            } else if (state.mode === 'lumSat') {
                bgGrad.addColorStop(0, '#111');
                bgGrad.addColorStop(1, '#eee');
            } else {
                bgGrad.addColorStop(0, '#666');
                bgGrad.addColorStop(1, '#ff1144');
            }

            ctx.fillStyle = bgGrad;
            ctx.globalAlpha = 0.25;
            ctx.fillRect(0, 0, cvsWidth, cvsHeight);
            ctx.globalAlpha = 1.0;

            // 2. Draw Spectrum Histogram
            const hist = computeSpectrumHistogram(layer, state.mode);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
            for (let i = 0; i < 256; i++) {
                const hVal = hist[i] * (cvsHeight - 20);
                const x = (i / 255) * cvsWidth;
                ctx.fillRect(x, cvsHeight - hVal, cvsWidth / 256 + 1, hVal);
            }

            // 3. Draw Center Baseline
            ctx.strokeStyle = '#666';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, cvsHeight / 2);
            ctx.lineTo(cvsWidth, cvsHeight / 2);
            ctx.stroke();

            // 4. Draw Calculated Curve
            const luts = generateLUTs(state);
            let activeLut = luts.lutHueSat;
            if (state.mode === 'hueHue') activeLut = luts.lutHueHue;
            if (state.mode === 'lumSat') activeLut = luts.lutLumSat;
            if (state.mode === 'satSat') activeLut = luts.lutSatSat;

            ctx.strokeStyle = '#00ffcc';
            ctx.lineWidth = 2;
            ctx.beginPath();

            for (let x = 0; x < cvsWidth; x++) {
                const i = Math.floor((x / cvsWidth) * 255);
                let gainVal = 0;
                if (state.mode === 'hueHue') {
                    gainVal = activeLut[i] / 180; // Scale -180..180 to -1..1
                } else {
                    gainVal = activeLut[i] - 1.0; // Scale 0..2 to -1..1
                }

                const y = cvsHeight / 2 - gainVal * (cvsHeight / 2 - 12);
                if (x === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();

            // 5. Draw Tap Handles
            const taps = getActiveTaps();
            taps.forEach((t, idx) => {
                const handleX = (t.hue / maxVal) * cvsWidth;
                let normGain = t.gain;
                if (state.mode === 'hueHue') normGain = t.gain / 180;

                const handleY = cvsHeight / 2 - normGain * (cvsHeight / 2 - 12);

                ctx.beginPath();
                ctx.arc(handleX, handleY, 6, 0, Math.PI * 2);
                ctx.fillStyle = idx === selectedTapIndex ? '#ffaa00' : '#ffffff';
                ctx.fill();
                ctx.strokeStyle = '#000000';
                ctx.lineWidth = 1.5;
                ctx.stroke();
            });
        }

        // Canvas Mouse Events
        cvs.addEventListener('mousedown', (e: MouseEvent) => {
            const r = cvs.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            const clickX = ((e.clientX - r.left) / r.width) * cvsWidth;
            const clickY = ((e.clientY - r.top) / r.height) * cvsHeight;
            const taps = getActiveTaps();
            const maxVal = (state.mode === 'hueSat' || state.mode === 'hueHue') ? 360 : 255;

            let closestIdx = -1;
            let minDist = 15;

            taps.forEach((t, idx) => {
                const hX = (t.hue / maxVal) * cvsWidth;
                let normGain = t.gain;
                if (state.mode === 'hueHue') normGain = t.gain / 180;
                const hY = cvsHeight / 2 - normGain * (cvsHeight / 2 - 12);

                const dist = Math.hypot(clickX - hX, clickY - hY);
                if (dist < minDist) {
                    minDist = dist;
                    closestIdx = idx;
                }
            });

            if (closestIdx !== -1) {
                selectedTapIndex = closestIdx;
                isDragging = true;
                drawCanvas();
            }
        });

        // Dragging continues outside the canvas: window listeners, removed when the dialog closes
        const onMouseMove = (e: MouseEvent) => {
            if (!isDragging || selectedTapIndex === -1) return;
            const r = cvs.getBoundingClientRect();
            if (r.height === 0) return;
            const clickY = ((e.clientY - r.top) / r.height) * cvsHeight;
            const taps = getActiveTaps();
            const t = taps[selectedTapIndex];

            const normY = (cvsHeight / 2 - clickY) / (cvsHeight / 2 - 12);
            let clampedGain = Math.max(-1.0, Math.min(1.0, normY));

            if (state.mode === 'hueHue') {
                t.gain = Math.round(clampedGain * 180);
            } else {
                t.gain = parseFloat(clampedGain.toFixed(2));
            }

            update();
        };
        const onMouseUp = () => {
            if (isDragging) {
                isDragging = false;
            }
        };
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        dlg.onDispose(() => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        });

        cvs.addEventListener('wheel', (e: WheelEvent) => {
            if (selectedTapIndex === -1) return;
            e.preventDefault();
            const taps = getActiveTaps();
            const t = taps[selectedTapIndex];
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            t.width = Math.max(0.2, Math.min(3.0, (t.width ?? 1.0) + delta));
            update();
        });

        cvs.addEventListener('dblclick', () => {
            if (selectedTapIndex !== -1) {
                const taps = getActiveTaps();
                taps[selectedTapIndex].gain = 0;
                taps[selectedTapIndex].width = 1.0;
                update();
            }
        });

        // Control rows: the dialog stores the value and previews; LUTs and graph follow first
        const rowChanged = () => { refreshLuts(); drawCanvas(); };
        dlg.params(root, [
            { key: 'smoothness', type: 'range', label: 'Smoothness', min: 0.2, max: 2.5, step: 0.05, onChange: rowChanged },
            { key: 'tapsCount', type: 'select', label: 'Taps Band Count', options: [
                { value: '6', text: '6 Bands' },
                { value: '12', text: '12 Bands' },
                { value: '24', text: '24 Bands' }
            ], parse: (v: string) => parseInt(v), onChange: (count: number) => {
                state.hueSatTaps = createDefaultTaps(count, 360);
                state.hueHueTaps = createDefaultTaps(count, 360);
                state.lumSatTaps = createDefaultTaps(count, 255);
                state.satSatTaps = createDefaultTaps(count, 255);
                selectedTapIndex = -1;
                rowChanged();
            } },
            { key: 'skinProtect', type: 'checkbox', label: 'Protect Skin Tones (15° - 45°)', onChange: rowChanged },
            { key: 'soloPreview', type: 'checkbox', label: 'Solo / Mask Preview', onChange: rowChanged }
        ]);

        // The dialog previews after ui() returns
        refreshLuts();
        drawCanvas();
    },

    process(data: Uint8ClampedArray, w: number, h: number, values: any) {
        const { lutHueSat, lutHueHue, lutLumSat, lutSatSat } = values._luts || generateLUTs(values);
        const solo = values.soloPreview;

        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];

            const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
            const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
            const d = max - min;

            let hue = 0;
            if (d !== 0) {
                if (max === r) hue = ((g - b) / d) % 6;
                else if (max === g) hue = (b - r) / d + 2;
                else hue = (r - g) / d + 4;
                hue *= 60;
                if (hue < 0) hue += 360;
            }

            const sat = max === 0 ? 0 : d / max;
            const val = max;
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;

            const hueIdx = Math.floor((hue / 360) * 255) & 255;
            const hueShift = lutHueHue ? lutHueHue[hueIdx] : 0;

            let shiftedHue = hue + hueShift;
            if (shiftedHue < 0) shiftedHue += 360;
            if (shiftedHue >= 360) shiftedHue %= 360;

            const shiftedHueIdx = Math.floor((shiftedHue / 360) * 255) & 255;
            const mHue = lutHueSat ? lutHueSat[shiftedHueIdx] : 1.0;

            const lumIdx = Math.floor(lum) & 255;
            const mLum = lutLumSat ? lutLumSat[lumIdx] : 1.0;

            const satIdx = Math.floor(sat * 255) & 255;
            const mSat = lutSatSat ? lutSatSat[satIdx] : 1.0;

            const totalMult = mHue * mLum * mSat;
            const newSat = Math.min(1.0, Math.max(0.0, sat * totalMult));

            const c = val * newSat;
            const x = c * (1 - Math.abs(((shiftedHue / 60) % 2) - 1));
            const m = val - c;

            let nr = 0, ng = 0, nb = 0;
            if (shiftedHue < 60) { nr = c; ng = x; nb = 0; }
            else if (shiftedHue < 120) { nr = x; ng = c; nb = 0; }
            else if (shiftedHue < 180) { nr = 0; ng = c; nb = x; }
            else if (shiftedHue < 240) { nr = 0; ng = x; nb = c; }
            else if (shiftedHue < 300) { nr = x; ng = 0; nb = c; }
            else { nr = c; ng = 0; nb = x; }

            let finalR = nr + m;
            let finalG = ng + m;
            let finalB = nb + m;

            if (solo) {
                const diff = Math.abs(totalMult - 1.0) + Math.abs(hueShift) / 60;
                const factor = Math.min(1.0, diff * 2.5);
                finalR = lum * (1 - factor) + finalR * factor;
                finalG = lum * (1 - factor) + finalG * factor;
                finalB = lum * (1 - factor) + finalB * factor;
            }

            data[i]     = Math.max(0, Math.min(255, Math.round(finalR)));
            data[i + 1] = Math.max(0, Math.min(255, Math.round(finalG)));
            data[i + 2] = Math.max(0, Math.min(255, Math.round(finalB)));
        }
    }
});


export interface EQTap {
    hue: number;      // Position along axis (0..360 for Hue, 0..255 for Lum/Sat)
    gain: number;     // -1.0 .. +1.0 for multipliers, or -180 .. +180 for Hue Shift
    width?: number;   // Local Q-Factor / Smoothness multiplier (0.2 .. 3.0)
}

export type EQMode = 'hueSat' | 'hueHue' | 'lumSat' | 'satSat';

export interface EQState {
    mode: EQMode;
    tapsCount: number;
    smoothness: number;
    skinProtect: boolean;
    soloPreview: boolean;
    hueSatTaps: EQTap[];
    hueHueTaps: EQTap[];
    lumSatTaps: EQTap[];
    satSatTaps: EQTap[];
}

function createDefaultTaps(count: number, maxVal: number): EQTap[] {
    const taps: EQTap[] = [];
    const step = maxVal / (count === 1 ? 1 : (maxVal === 360 ? count : count - 1));
    for (let i = 0; i < count; i++) {
        const pos = maxVal === 360 ? i * step : Math.min(maxVal, i * step);
        taps.push({ hue: pos, gain: 0, width: 1.0 });
    }
    return taps;
}

function generateLUTs(state: EQState) {
    const lutHueSat = new Float32Array(256);
    const lutHueHue = new Float32Array(256);
    const lutLumSat = new Float32Array(256);
    const lutSatSat = new Float32Array(256);

    lutHueSat.fill(1.0);
    lutHueHue.fill(0.0);
    lutLumSat.fill(1.0);
    lutSatSat.fill(1.0);

    // 1. Hue -> Saturation
    const stepHS = 360 / Math.max(1, state.hueSatTaps.length);
    const sigmaHS = state.smoothness * stepHS * 0.7;
    for (let i = 0; i < 256; i++) {
        const h = (i / 255) * 360;
        let totalGain = 0;
        for (const pt of state.hueSatTaps) {
            let dist = Math.abs(h - pt.hue);
            if (dist > 180) dist = 360 - dist;
            const ptSigma = Math.max(1.0, sigmaHS * (pt.width ?? 1.0));
            const w = Math.exp(-(dist * dist) / (2 * ptSigma * ptSigma));
            totalGain += pt.gain * w;
        }

        if (state.skinProtect) {
            let skinDist = Math.abs(h - 30);
            if (skinDist > 180) skinDist = 360 - skinDist;
            const skinDamp = 1.0 - Math.exp(-(skinDist * skinDist) / (2 * 20 * 20));
            if (totalGain > 0) totalGain *= skinDamp;
        }

        lutHueSat[i] = Math.max(0, 1.0 + totalGain);
    }

    // 2. Hue -> Hue Shift
    const stepHH = 360 / Math.max(1, state.hueHueTaps.length);
    const sigmaHH = state.smoothness * stepHH * 0.7;
    for (let i = 0; i < 256; i++) {
        const h = (i / 255) * 360;
        let totalShift = 0;
        for (const pt of state.hueHueTaps) {
            let dist = Math.abs(h - pt.hue);
            if (dist > 180) dist = 360 - dist;
            const ptSigma = Math.max(1.0, sigmaHH * (pt.width ?? 1.0));
            const w = Math.exp(-(dist * dist) / (2 * ptSigma * ptSigma));
            totalShift += pt.gain * w;
        }
        lutHueHue[i] = totalShift;
    }

    // 3. Luminance -> Saturation
    const stepLS = 255 / Math.max(1, state.lumSatTaps.length - 1);
    const sigmaLS = state.smoothness * stepLS * 0.7;
    for (let i = 0; i < 256; i++) {
        let totalGain = 0;
        for (const pt of state.lumSatTaps) {
            const dist = Math.abs(i - pt.hue);
            const ptSigma = Math.max(1.0, sigmaLS * (pt.width ?? 1.0));
            const w = Math.exp(-(dist * dist) / (2 * ptSigma * ptSigma));
            totalGain += pt.gain * w;
        }
        lutLumSat[i] = Math.max(0, 1.0 + totalGain);
    }

    // 4. Saturation -> Saturation
    const stepSS = 255 / Math.max(1, state.satSatTaps.length - 1);
    const sigmaSS = state.smoothness * stepSS * 0.7;
    for (let i = 0; i < 256; i++) {
        let totalGain = 0;
        for (const pt of state.satSatTaps) {
            const dist = Math.abs(i - pt.hue);
            const ptSigma = Math.max(1.0, sigmaSS * (pt.width ?? 1.0));
            const w = Math.exp(-(dist * dist) / (2 * ptSigma * ptSigma));
            totalGain += pt.gain * w;
        }
        lutSatSat[i] = Math.max(0, 1.0 + totalGain);
    }

    return { lutHueSat, lutHueHue, lutLumSat, lutSatSat };
}

function computeSpectrumHistogram(layer: Layer, mode: EQMode): Float32Array {
    const hist = new Float32Array(256);
    const ctx = layer.ctx;
    const w = layer.canvas.width;
    const h = layer.canvas.height;
    const step = Math.max(1, Math.floor((w * h) / 12000));
    const data = ctx.getImageData(0, 0, w, h).data;

    let maxCount = 1;
    for (let i = 0; i < data.length; i += 4 * step) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        let idx = 0;

        if (mode === 'hueSat' || mode === 'hueHue') {
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const d = max - min;
            if (d > 8) {
                let hDeg = 0;
                if (max === r) hDeg = ((g - b) / d) % 6;
                else if (max === g) hDeg = (b - r) / d + 2;
                else hDeg = (r - g) / d + 4;
                hDeg *= 60;
                if (hDeg < 0) hDeg += 360;
                idx = Math.floor((hDeg / 360) * 255);
            } else {
                continue;
            }
        } else if (mode === 'lumSat') {
            idx = Math.floor(0.299 * r + 0.587 * g + 0.114 * b);
        } else {
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const s = max === 0 ? 0 : (max - min) / max;
            idx = Math.floor(s * 255);
        }

        idx = Math.max(0, Math.min(255, idx));
        hist[idx]++;
        if (hist[idx] > maxCount) maxCount = hist[idx];
    }

    for (let i = 0; i < 256; i++) {
        hist[i] /= maxCount;
    }

    return hist;
}

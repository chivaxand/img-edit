import { Filters, type FilterDialog } from '~/core/filter-registry';
import { UI } from '~/ui/ui';

interface ForensicValues {
    mode: string;          // 'ela', 'noise', 'sweep', 'gradient', 'highpass', 'variance', 'bits', 'channel'
    scale: number;         // Amplification (ELA/Noise/HighPass)
    quality: number;       // JPEG Quality for ELA
    _refData: Uint8ClampedArray | null;   // Reference data for ELA (set by the dialog, not recorded)
    hpUseSqrt: boolean;
    hpColorScale: number;
    sweepPos: number;
    sweepWidth: number;
    gradSource: string;    // 'luma', 'hue', 'sat', 'cb', 'cr'
    gradScale: number;
    gradNormalize: boolean;
    gradRaw: boolean;
    gradSatMask: number;
    varScale: number;
    varWindow: number;
    bitLayer: number;
    bitChannel: string;    // 'all', 'gray', 'r', 'g', 'b'
    inspectCh: string;     // 'r','g','b','a','l','cb','cr'
}

Filters.register('forensic', {
    name: 'Forensic Analysis',
    mode: 'pixel',
    mainThreadOnly: (v: any) => v.mode === 'ela',   // ELA re-encodes a JPEG through a canvas and an Image
    menu: {
        path: 'Analyze',
        label: 'Forensic...',
        order: 1
    },

    defaults: {
        mode: 'ela',
        scale: 20,
        quality: 0.95,
        _refData: null,

        // High Pass
        hpUseSqrt: true,   // Square root scaling
        hpColorScale: 4.0, // Color contrast boost

        // Level Sweep
        sweepPos: 0.5,     // 0.0 - 1.0
        sweepWidth: 32,    // Window width

        // Gradient / Map Analysis
        gradSource: 'luma',
        gradScale: 5.0,     // Gradient intensity
        gradNormalize: true,// Normalize vector
        gradRaw: false,     // Show raw map instead of gradient
        gradSatMask: 0.01,  // Min saturation for Hue

        // Variance
        varScale: 10.0,    // Amplification
        varWindow: 1,      // Window radius (1 = 3x3)

        // Bit Plane
        bitLayer: 3,       // 0-7
        bitChannel: 'all',

        // Channel Inspector
        inspectCh: 'r'
    } as ForensicValues,

    ui(root: HTMLElement, dlg: FilterDialog<ForensicValues>) {
        const v = dlg.values;
        const w = dlg.layer.canvas.width;
        const h = dlg.layer.canvas.height;
        // Own hint-styled status line inside the dialog body (looks different from dlg.status)
        const status = UI.createNode('div', { className: 'popup-hint', style: 'white-space: pre-wrap;' }, 'Ready');

        // ELA reference: the layer re-encoded as JPEG at v.quality (sync encode, about 10 ms per megapixel, then an async
        // decode), so dragging JPEG Q stays live. One decode at a time: values arriving meanwhile collapse into one rerun
        // with the latest Q; nothing lands after close. (toBlob is not used: Chrome runs it late, near a second per image.)
        const ref = document.createElement('canvas');
        ref.width = w; ref.height = h;
        const refCtx = ref.getContext('2d', { willReadFrequently: true })!;
        let closed = false, busy = false, again = false;
        dlg.onDispose(() => { closed = true; });
        const generateReference = () => {
            if (v.mode !== 'ela') {
                v._refData = null;
                dlg.preview();
                return;
            }
            if (busy) { again = true; return; }
            busy = true;
            again = false;
            const q = v.quality;
            if (!v._refData) status.textContent = 'Generating re-compressed reference...';
            const done = () => {
                busy = false;
                if (again && !closed) generateReference();
            };
            const img = new Image();
            img.onload = () => {
                if (!closed && v.mode === 'ela') {
                    refCtx.clearRect(0, 0, w, h);
                    refCtx.drawImage(img, 0, 0);
                    v._refData = refCtx.getImageData(0, 0, w, h).data;
                    status.textContent = `ELA Reference: JPEG Q${Math.round(q * 100)}`;
                    dlg.preview();
                }
                done();
            };
            img.onerror = done;
            img.src = dlg.layer.canvas.toDataURL('image/jpeg', q);   // the real layer is untouched by previews
        };

        // Dynamic hints
        const updateStatus = () => {
            const m = v.mode;
            if (m === 'sweep') status.textContent = 'Sweeps intensity levels to find hidden noise/details.';
            else if (m === 'gradient') {
                const s = v.gradSource;
                if (v.gradRaw) status.textContent = `Visualizing raw ${s} channel.`;
                else status.textContent = `Visualizing ${s} gradient (Edges/Direction).`;
            }
            else if (m === 'noise') status.textContent = 'Separates noise from structure via Median Filter.';
            else if (m === 'highpass') status.textContent = 'Isolates High-Frequency details (Edges/Noise).';
            else if (m === 'variance') status.textContent = 'Local Variance (Complexity). Bright = Texture.';
            else if (m === 'bits') status.textContent = 'Visualizes specific bits of color data.';
            else if (m === 'channel') status.textContent = 'Inspects individual color channels.';
            else status.textContent = 'Amplifies compression artifact differences.';
        };

        const inMode = (...modes: string[]) => (s: ForensicValues) => modes.indexOf(s.mode) >= 0;
        dlg.params(root, [
            // Mode change previews itself (generateReference: at once, or after the ELA reference is ready)
            { key: 'mode', type: 'select', label: 'Mode', preview: false, onChange: () => { updateStatus(); generateReference(); }, options: [
                { value: 'ela', text: 'Error Level Analysis (ELA)' },
                { value: 'highpass', text: 'High Pass Filter' },
                { value: 'noise', text: 'Noise Analysis (Median)' },
                { value: 'variance', text: 'Local Variance' },
                { value: 'sweep', text: 'Level Sweep' },
                { value: 'gradient', text: 'Gradient / Map Analysis' },
                { value: 'channel', text: 'Channel Inspection' },
                { value: 'bits', text: 'Bit Plane Slicing' }
            ] },

            // ELA / Noise / High Pass
            { key: 'scale', type: 'range', label: 'Amplify', min: 1, max: 100, step: 1, visibleIf: inMode('ela', 'noise', 'highpass') },
            // Live: each change rebuilds the reference (async, latest wins), which then previews
            { key: 'quality', type: 'range', label: 'JPEG Q', min: 0.5, max: 0.99, step: 0.01, preview: false,
                onChange: () => generateReference(), visibleIf: inMode('ela') },

            // High Pass
            { key: 'hpColorScale', type: 'range', label: 'Color Contrast', min: 0, max: 10, step: 0.1, visibleIf: inMode('highpass') },
            { key: 'hpUseSqrt', type: 'checkbox', label: 'Sqrt Scaling', visibleIf: inMode('highpass') },

            // Gradient
            { key: 'gradSource', type: 'select', label: 'Source', onChange: updateStatus, visibleIf: inMode('gradient'), options: [
                { value: 'luma', text: 'Luminance' },
                { value: 'hue', text: 'Hue' },
                { value: 'sat', text: 'Saturation' },
                { value: 'cb', text: 'Cb (Blue Diff)' },
                { value: 'cr', text: 'Cr (Red Diff)' },
            ] },
            { key: 'gradScale', type: 'range', label: 'Intensity', min: 1, max: 50, step: 1, visibleIf: inMode('gradient') },
            { key: 'gradNormalize', type: 'checkbox', label: 'Normalize (Surface)', visibleIf: inMode('gradient') },
            { key: 'gradRaw', type: 'checkbox', label: 'Show Raw Map', onChange: updateStatus, visibleIf: inMode('gradient') },
            // Hue mask: only for the Hue source
            { key: 'gradSatMask', type: 'range', label: 'Min Saturation', min: 0.0, max: 0.5, step: 0.01, visibleIf: s => s.mode === 'gradient' && s.gradSource === 'hue' },

            // Sweep
            { key: 'sweepPos', type: 'range', label: 'Sweep', min: 0, max: 1, step: 0.01, visibleIf: inMode('sweep') },
            { key: 'sweepWidth', type: 'range', label: 'Width', min: 2, max: 128, step: 1, visibleIf: inMode('sweep') },

            // Variance
            { key: 'varScale', type: 'range', label: 'Scale', min: 1, max: 50, step: 1, visibleIf: inMode('variance') },
            { key: 'varWindow', type: 'range', label: 'Radius', min: 1, max: 5, step: 1, visibleIf: inMode('variance') },

            // Bits
            { key: 'bitLayer', type: 'range', label: 'Layer', min: 0, max: 7, step: 1, visibleIf: inMode('bits'), format: x => {
                const i = parseInt(String(x));
                if (i === 0) return '0 (LSB)';
                if (i === 7) return '7 (MSB)';
                return String(i);
            } },
            { key: 'bitChannel', type: 'select', label: 'Channel', visibleIf: inMode('bits'), options: [
                { value: 'all', text: 'All (RGB)' },
                { value: 'gray', text: 'Gray' },
                { value: 'r', text: 'Red' },
                { value: 'g', text: 'Green' },
                { value: 'b', text: 'Blue' }
            ] },

            // Channel Inspector
            { key: 'inspectCh', type: 'select', label: 'Channel', visibleIf: inMode('channel'), options: [
                { value: 'r', text: 'Red' },
                { value: 'g', text: 'Green' },
                { value: 'b', text: 'Blue' },
                { value: 'a', text: 'Alpha' },
                { value: 'l', text: 'Luminance' },
                { value: 'cb', text: 'Cb (Blue-Diff)' },
                { value: 'cr', text: 'Cr (Red-Diff)' }
            ] },

            { type: 'custom', render: () => status }
        ]);

        updateStatus();
        generateReference();
    },

    process(this: any, data: Uint8ClampedArray, w: number, h: number, params: any) {
        const { mode, scale, _refData } = params;
        const len = w * h;
        
        if (mode === 'ela' && _refData && _refData.length === data.length) {
            this.computeELA(data, _refData, scale);
        } 
        else if (mode === 'noise') {
            this.computeNoise(data, w, h, scale);
        }
        else if (mode === 'highpass') {
            const { hpUseSqrt, hpColorScale } = params;
            this.computeHighPass(data, w, h, scale, hpUseSqrt, hpColorScale);
        }
        else if (mode === 'gradient') {
            this.computeGradientMap(data, w, h, params);
        }
        else if (mode === 'variance') {
            const { varWindow, varScale } = params;
            this.computeVariance(data, w, h, varWindow, varScale);
        }
        else if (mode === 'sweep') {
            const { sweepPos, sweepWidth } = params;
            this.computeSweep(data, len, sweepPos, sweepWidth);
        }
        else if (mode === 'bits') {
            const { bitLayer, bitChannel } = params;
            this.computeBitPlane(data, len, bitLayer, bitChannel);
        }
        else if (mode === 'channel') {
            const { inspectCh } = params;
            this.inspectChannel(data, len, inspectCh);
        }
    },

    // --- Core Processing Methods ---

    computeELA(data: Uint8ClampedArray, ref: Uint8ClampedArray, scale: number) {
        const len = data.length;
        for (let i = 0; i < len; i += 4) {
            const rD = Math.abs(data[i] - ref[i]) * scale;
            const gD = Math.abs(data[i+1] - ref[i+1]) * scale;
            const bD = Math.abs(data[i+2] - ref[i+2]) * scale;
            data[i]   = rD > 255 ? 255 : rD; 
            data[i+1] = gD > 255 ? 255 : gD; 
            data[i+2] = bD > 255 ? 255 : bD; 
            data[i+3] = 255;
        }
    },

    computeNoise(data: Uint8ClampedArray, w: number, h: number, scale: number) {
        const src = new Uint8ClampedArray(data);
        const neighbors = new Uint8Array(9);
        
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const idx = (y * w + x) * 4;
                for (let c = 0; c < 3; c++) {
                    let nCount = 0;
                    for (let ky = -1; ky <= 1; ky++) {
                        const ny = y + ky;
                        if(ny < 0 || ny >= h) continue;
                        const rowOff = ny * w * 4;
                        for (let kx = -1; kx <= 1; kx++) {
                            const nx = x + kx;
                            if(nx < 0 || nx >= w) continue;
                            neighbors[nCount++] = src[rowOff + nx * 4 + c];
                        }
                    }
                    const subarray = neighbors.subarray(0, nCount);
                    subarray.sort();
                    const median = subarray[Math.floor(nCount / 2)];
                    const diff = Math.abs(src[idx + c] - median) * scale;
                    data[idx + c] = diff > 255 ? 255 : diff;
                }
                data[idx+3] = 255;
            }
        }
    },

    computeHighPass(data: Uint8ClampedArray, w: number, h: number, scale: number, useSqrt: boolean, colorContrast: number) {
        const src = new Uint8ClampedArray(data);
        const stride = w * 4;
        const effScale = useSqrt ? scale : (scale / 5.0);

        const getKernelVal = (i: number) => {
            const center = src[i] * 8;
            const surround = 
                src[i - stride - 4] + src[i - stride] + src[i - stride + 4] +
                src[i - 4]          +                   src[i + 4] +
                src[i + stride - 4] + src[i + stride] + src[i + stride + 4];
            const diff = Math.abs(center - surround);
            return (useSqrt ? Math.sqrt(diff) : diff) * effScale;
        };

        const clamp = (v: number) => v < 0 ? 0 : (v > 255 ? 255 : v);

        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                const i = (y * w + x) * 4;
                let r = getKernelVal(i);
                let g = getKernelVal(i + 1);
                let b = getKernelVal(i + 2);

                // Apply Color Contrast
                if (colorContrast !== 1.0) {
                    const avg = (r + g + b) / 3;
                    r = avg + (r - avg) * colorContrast;
                    g = avg + (g - avg) * colorContrast;
                    b = avg + (b - avg) * colorContrast;
                }

                data[i] = clamp(r);
                data[i + 1] = clamp(g);
                data[i + 2] = clamp(b);
                data[i + 3] = 255;
            }
        }
    },

    computeGradientMap(this: any, data: Uint8ClampedArray, w: number, h: number, params: any) {
        const { gradSource, gradScale, gradNormalize, gradRaw, gradSatMask } = params;
        const len = w * h;
        const map = new Float32Array(len);
        const satMap = (gradSource === 'hue') ? new Float32Array(len) : null;
        
        // 1. Extract Map
        this.getMap(data, len, gradSource, map, satMap);

        // 2. Render Raw OR Gradient
        if (gradRaw) {
            if (gradSource === 'hue') {
                // Render Rainbow for Hue
                for (let i = 0; i < len; i++) {
                    const idx = i * 4;
                    if (satMap && satMap[i] < gradSatMask) {
                        continue; // Keep original
                    }
                    const rgb = this.hsvToRgb(map[i], 1, 1);
                    data[idx] = rgb[0];
                    data[idx+1] = rgb[1];
                    data[idx+2] = rgb[2];
                    data[idx+3] = 255;
                }
            } else {
                // Render Grayscale
                const mult = (gradSource === 'sat') ? 255 : 1; // Sat is 0..1, others 0..255
                for (let i = 0; i < len; i++) {
                    const idx = i * 4;
                    const v = map[i] * mult;
                    data[idx] = data[idx+1] = data[idx+2] = v;
                    data[idx+3] = 255;
                }
            }
        } else {
            // Compute Gradient
            const inputMax = (gradSource === 'hue' || gradSource === 'sat') ? 1.0 : 255.0;
            const isCircular = (gradSource === 'hue');

            // Render Gradient to temporary buffer
            const gradBuffer = new Uint8ClampedArray(len * 4);
            this.computeGradient(map, gradBuffer, w, h, {
                scale: gradScale,
                normalize: gradNormalize,
                inputMax,
                isCircular
            });

            // Copy to data (handling masks if any)
            for (let i = 0; i < len; i++) {
                const idx = i * 4;
                // Hue mask logic
                if (gradSource === 'hue' && satMap && satMap[i] < gradSatMask) {
                    continue; // Skip low saturation
                }
                data[idx]   = gradBuffer[idx];
                data[idx+1] = gradBuffer[idx+1];
                data[idx+2] = gradBuffer[idx+2];
                data[idx+3] = 255;
            }
        }
    },

    computeGradient(src: Float32Array, dest: Uint8ClampedArray, w: number, h: number, { scale, normalize, inputMax, isCircular }: any) {
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                const i = y * w + x;
                const idx = i * 4;
                
                // Calculate Derivatives
                const vL = src[i - 1];
                const vR = src[i + 1];
                const vU = src[i - w];
                const vD = src[i + w];

                let dx, dy;

                if (isCircular) {
                    // Shortest distance on circular domain (0..inputMax)
                    const half = inputMax * 0.5;
                    // Horizontal
                    let dxRaw = vR - vL;
                    if (dxRaw > half) dxRaw -= inputMax;
                    if (dxRaw < -half) dxRaw += inputMax;
                    dx = dxRaw;
                    // Vertical
                    let dyRaw = vD - vU;
                    if (dyRaw > half) dyRaw -= inputMax;
                    if (dyRaw < -half) dyRaw += inputMax;
                    dy = dyRaw;
                } else {
                    dx = vR - vL;
                    dy = vD - vU;
                }

                // Normalize input domain to 0..1
                dx /= inputMax;
                dy /= inputMax;

                let dz, len;
                if (normalize) {
                    dz = 0.5; 
                    const magSq = dx * dx + dy * dy + dz * dz;
                    len = (magSq > 0) ? 1.0 / Math.sqrt(magSq) : 0;
                } else {
                    dz = -1.0;
                    len = 1.0;
                }

                const r = 127.5 + (dx * len * 255 * scale);
                const g = 127.5 + (dy * len * 255 * scale);
                const b = 127.5 + (dz * len * 255 * scale);
                
                dest[idx]   = r < 0 ? 0 : (r > 255 ? 255 : r);
                dest[idx+1] = g < 0 ? 0 : (g > 255 ? 255 : g);
                dest[idx+2] = b < 0 ? 0 : (b > 255 ? 255 : b);
                dest[idx+3] = 255;
            }
        }
    },

    getMap(this: any, data: Uint8ClampedArray, len: number, type: string, map: Float32Array, satMap: Float32Array | null) {
        for (let i = 0; i < len; i++) {
            const idx = i * 4;
            const r = data[idx], g = data[idx+1], b = data[idx+2];
            
            if (type === 'luma') {
                map[i] = r * 0.299 + g * 0.587 + b * 0.114;
            } else if (type === 'cb') {
                map[i] = 128 + (-0.1687 * r - 0.3313 * g + 0.5 * b);
            } else if (type === 'cr') {
                map[i] = 128 + (0.5 * r - 0.4187 * g - 0.0813 * b);
            } else if (type === 'hue' || type === 'sat') {
                const max = Math.max(r, g, b);
                const min = Math.min(r, g, b);
                const d = max - min;
                const sat = max === 0 ? 0 : d / max;
                
                if (satMap) satMap[i] = sat;

                if (type === 'sat') {
                    map[i] = sat;
                } else {
                    let hue = 0;
                    if (max !== min) {
                        switch (max) {
                            case r: hue = (g - b) / d + (g < b ? 6 : 0); break;
                            case g: hue = (b - r) / d + 2; break;
                            case b: hue = (r - g) / d + 4; break;
                        }
                        hue /= 6;
                    }
                    map[i] = hue;
                }
            }
        }
    },

    computeVariance(data: Uint8ClampedArray, w: number, h: number, radius: number, scale: number) {
        const src = new Uint8ClampedArray(data);
        const size = (2 * radius + 1) * (2 * radius + 1);

        for (let y = radius; y < h - radius; y++) {
            for (let x = radius; x < w - radius; x++) {
                const i = (y * w + x) * 4;
                for (let c = 0; c < 3; c++) {
                    let sum = 0;
                    for (let ky = -radius; ky <= radius; ky++) {
                        for (let kx = -radius; kx <= radius; kx++) {
                            const off = ((y + ky) * w + (x + kx)) * 4 + c;
                            sum += src[off];
                        }
                    }
                    const mean = sum / size;
                    let varSum = 0;
                    for (let ky = -radius; ky <= radius; ky++) {
                        for (let kx = -radius; kx <= radius; kx++) {
                            const off = ((y + ky) * w + (x + kx)) * 4 + c;
                            const diff = src[off] - mean;
                            varSum += diff * diff;
                        }
                    }
                    const stdDev = Math.sqrt(varSum / size);
                    let val = stdDev * scale;
                    data[i + c] = val > 255 ? 255 : val;
                }
                data[i + 3] = 255;
            }
        }
    },

    computeSweep(data: Uint8ClampedArray, len: number, sweepPos: number, sweepWidth: number) {
        const start = sweepPos * (255 - sweepWidth);
        const factor = 255 / sweepWidth;

        for (let i = 0; i < len * 4; i += 4) {
            for (let c = 0; c < 3; c++) {
                let val = data[i+c];
                val = (val - start) * factor;
                data[i+c] = val < 0 ? 0 : (val > 255 ? 255 : val);
            }
            data[i+3] = 255;
        }
    },

    computeBitPlane(data: Uint8ClampedArray, len: number, bitLayer: number, bitChannel: string) {
        const shift = bitLayer; 
        for (let i = 0; i < len * 4; i += 4) {
            const r = (data[i] >> shift) & 1;
            const g = (data[i+1] >> shift) & 1;
            const b = (data[i+2] >> shift) & 1;
            const bits = { r, g, b };
            if (bitChannel === 'all') {
                data[i] = r * 255;
                data[i+1] = g * 255;
                data[i+2] = b * 255;
            } else {
                let val;
                if (bitChannel === 'gray') {
                    val = (r * 0.2126 + g * 0.7152 + b * 0.0722) >= 0.5 ? 255 : 0;
                } else {
                    val = (bits as any)[bitChannel] * 255;
                }
                data[i] = data[i+1] = data[i+2] = val;
            }
            data[i+3] = 255;
        }
    },

    inspectChannel(data: Uint8ClampedArray, len: number, inspectCh: string) {
        for (let i = 0; i < len * 4; i += 4) {
            let v = 0;
            const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
            if (inspectCh === 'r') v = r;
            else if (inspectCh === 'g') v = g;
            else if (inspectCh === 'b') v = b;
            else if (inspectCh === 'a') v = a;
            else if (inspectCh === 'l') v = r * 0.299 + g * 0.587 + b * 0.114;
            else if (inspectCh === 'cb') v = 128 + (-0.1687*r - 0.3313*g + 0.5*b);
            else if (inspectCh === 'cr') v = 128 + (0.5*r - 0.4187*g - 0.0813*b);
            
            data[i] = data[i+1] = data[i+2] = v;
            data[i+3] = 255;
        }
    },

    hsvToRgb(h: number, s: number, v: number) {
        let r = 0, g = 0, b = 0;
        const i = Math.floor(h * 6);
        const f = h * 6 - i;
        const p = v * (1 - s);
        const q = v * (1 - f * s);
        const t = v * (1 - (1 - f) * s);
        switch (i % 6) {
            case 0: r = v; g = t; b = p; break;
            case 1: r = q; g = v; b = p; break;
            case 2: r = p; g = v; b = t; break;
            case 3: r = p; g = q; b = v; break;
            case 4: r = t; g = p; b = v; break;
            case 5: r = v; g = p; b = q; break;
        }
        return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
    }
});
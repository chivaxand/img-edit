import { Filters } from '~/core/filter-registry';
import { random } from '~/libs/random';

Filters.register('noise', {
    name: 'Generate Noise',
    mode: 'pixel',
    menu: {
        path: 'Generate',
        label: 'Noise (White)...',
        order: 2
    },

    defaults: {
        type: 'gray',    // bw, gray, rgb
        dist: 'uniform', // uniform, gaussian
        blend: 'mix',    // replace, mix, overlay, multiply, add
        opacity: 100,    // 0-100
        min: 0,
        max: 255,
        sigma: 20,
        seed: 1          // the dialog starts with a random seed (seed row); 1 = macros recorded before seeds
    },
    params: [
        { key: 'type', type: 'select', label: 'Type', options: [
            { value: 'bw', text: 'Binary (Min/Max)' },
            { value: 'gray', text: 'Grayscale' },
            { value: 'rgb', text: 'Color (RGB)' }
        ] },
        { key: 'dist', type: 'select', label: 'Dist', options: [
            { value: 'uniform', text: 'Uniform' },
            { value: 'gaussian', text: 'Gaussian' }
        ] },

        // --- Values ---
        { type: 'heading', label: 'Values' },
        { key: 'min', type: 'range', label: 'Min / C1', min: 0, max: 255 },
        { key: 'max', type: 'range', label: 'Max / C2', min: 0, max: 255 },
        { key: 'sigma', type: 'range', label: 'Sigma', min: 1, max: 100, visibleIf: v => v.dist === 'gaussian' },
        { key: 'seed', type: 'seed', label: 'Seed' },

        // --- Blending Controls ---
        { type: 'heading', label: 'Blending' },
        { key: 'blend', type: 'select', label: 'Mode', options: [
            { value: 'replace', text: 'Replace (Generator)' },
            { value: 'mix', text: 'Mix (Normal)' },
            { value: 'overlay', text: 'Overlay (Grain)' },
            { value: 'multiply', text: 'Multiply' },
            { value: 'add', text: 'Add (Linear Dodge)' }
        ] },
        { key: 'opacity', type: 'range', label: 'Opacity', min: 0, max: 100 }
    ],

    process(this: any, data: Uint8ClampedArray, w: number, h: number, params: any) {
        const { type, dist, min, max, sigma, blend, opacity, seed = 1 } = params;
        const rand = random.seeded(seed);   // same seed, same noise: previews, worker and replay agree
        const range = max - min;
        const mean = min + range / 2;
        const alpha = opacity / 100;
        let gaussStoredVal: number | null = null;

        const gauss = () => {
            if (gaussStoredVal !== null) {
                const val = gaussStoredVal;
                gaussStoredVal = null;
                return val;
            }
            let u = 0, v = 0;
            while(u === 0) u = rand();
            while(v === 0) v = rand();
            // Box-Muller transform
            const mul = Math.sqrt(-2.0 * Math.log(u));
            gaussStoredVal = mul * Math.sin(2.0 * Math.PI * v);
            return mul * Math.cos(2.0 * Math.PI * v);
        };

        const getNoiseVal = () => {
            let val;
            if (dist === 'uniform') {
                val = Math.floor(rand() * (range + 1)) + min;
            } else {
                // Gaussian centered between Min/Max
                val = mean + gauss() * sigma;
            }
            val = val < 0 ? 0 : (val > 255 ? 255 : val);
            if (type === 'bw') { return val < mean ? min : max; }
            return val;
        };

        const applyBlend = (bg: number, fg: number) => {
            if (blend === 'replace') return fg;
            let res = 0;
            if (blend === 'mix') {
                res = fg; 
            } else if (blend === 'add') {
                res = bg + fg;
            } else if (blend === 'multiply') {
                res = (bg * fg) / 255;
            } else if (blend === 'overlay') {
                res = bg < 128 
                    ? (2 * bg * fg / 255) 
                    : (255 - 2 * (255 - bg) * (255 - fg) / 255);
            }
            return bg * (1 - alpha) + res * alpha;
        };

        for (let i = 0; i < data.length; i += 4) {
            // Generate noise
            let nR, nG, nB;
            if (type === 'rgb') {
                nR = getNoiseVal(); nG = getNoiseVal(); nB = getNoiseVal();
            } else {
                const v = getNoiseVal();
                nR = v; nG = v; nB = v;
            }

            // Blend with image
            if (blend === 'replace' && alpha === 1) {
                data[i] = nR; data[i+1] = nG; data[i+2] = nB; data[i+3] = 255;
            } else {
                data[i]     = applyBlend(data[i], nR);
                data[i + 1] = applyBlend(data[i+1], nG);
                data[i + 2] = applyBlend(data[i+2], nB);
                if (blend === 'replace') data[i+3] = 255; 
            }
        }
    }
});

import { Filters } from '~/core/filter-registry';
import { Lib } from '~/libs/index';

Filters.register('guided', {
    name: 'Guided Filter',
    mode: 'pixel',
    menu: {
        path: 'Filter/Blur',
        label: 'Guided Filter...',
        order: 4
    },

    defaults: {
        radius: 4,
        eps: 0.02
    },
    params: [
        { type: 'hint', label: 'Edge-preserving smoothing using the image structure itself as a guidance map. Extremely fast and avoids gradient reversal artifacts.' },
        { key: 'radius', type: 'range', label: 'Radius', min: 1, max: 20, step: 1 },
        { key: 'eps', type: 'range', label: 'Regularization (Eps)', min: 0.001, max: 0.5, step: 0.001 }
    ],

    process(data: Uint8ClampedArray, w: number, h: number, { radius, eps }: any) {
        if (radius <= 0) return;

        const N = w * h;
        const R = new Float32Array(N);
        const G = new Float32Array(N);
        const B = new Float32Array(N);

        // Normalize color channels to 0-1 for stability
        for (let i = 0; i < N; i++) {
            R[i] = data[i * 4] / 255.0;
            G[i] = data[i * 4 + 1] / 255.0;
            B[i] = data[i * 4 + 2] / 255.0;
        }

        const outR = new Float32Array(N);
        const outG = new Float32Array(N);
        const outB = new Float32Array(N);

        // Perform self-guided filtering on each channel
        filterChannel(R, w, h, radius, eps, outR);
        filterChannel(G, w, h, radius, eps, outG);
        filterChannel(B, w, h, radius, eps, outB);

        for (let i = 0; i < N; i++) {
            data[i * 4] = Math.max(0, Math.min(255, Math.round(outR[i] * 255.0)));
            data[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(outG[i] * 255.0)));
            data[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(outB[i] * 255.0)));
        }
    }
});

function filterChannel(I: Float32Array, w: number, h: number, r: number, eps: number, out: Float32Array) {
    const N = w * h;
    const I_sq = new Float32Array(N);
    for (let i = 0; i < N; i++) {
        I_sq[i] = I[i] * I[i];
    }

    // 'valid': windows cut by the image border average only inside pixels (no edge bias)
    const mean_I = Lib.image.boxFilter(I, w, h, r, 'valid');
    const mean_II = Lib.image.boxFilter(I_sq, w, h, r, 'valid');

    const a = new Float32Array(N);
    const b = new Float32Array(N);
    for (let i = 0; i < N; i++) {
        const var_I = Math.max(0, mean_II[i] - mean_I[i] * mean_I[i]);
        a[i] = var_I / (var_I + eps);
        b[i] = mean_I[i] - a[i] * mean_I[i];
    }

    const mean_a = Lib.image.boxFilter(a, w, h, r, 'valid');
    const mean_b = Lib.image.boxFilter(b, w, h, r, 'valid');

    for (let i = 0; i < N; i++) {
        out[i] = mean_a[i] * I[i] + mean_b[i];
    }
}

import { Filters } from '~/core/filter-registry';
import { UI } from '~/ui/ui';
import { Lib } from '~/libs/index';
import { INTERPOLATION_PARAM } from './common';

(function() {
    // --- Filter Registrations ---

    Filters.register('distort-lens-correction', {
        name: 'Lens Correction',
        mode: 'pixel',
        menu: {
            path: 'Filter/Distort',
            label: 'Lens Correction...',
            order: 1
        },

        dialogOptions: { width: '90%', maxWidth: '600px' },

        defaults: {
            k1: 0, k2: 0, k3: 0,
            p1: 0, p2: 0,
            scale: 1.0,
            interpolation: 'bilinear',
            iterations: 1,
            antialiasing: false
        },
        params: [
            { type: 'custom', render: () => UI.createNode('div', { className: 'popup-hint' },
                'Brown-Conrady model. Uses multi-pass coordinate refinement to preserve quality.') },
            { type: 'heading', label: 'Radial Distortion' },
            { key: 'k1', type: 'range', label: 'k1', min: -1.0, max: 1.0, step: 0.001 },
            { key: 'k2', type: 'range', label: 'k2', min: -1.0, max: 1.0, step: 0.001 },
            { key: 'k3', type: 'range', label: 'k3', min: -1.0, max: 1.0, step: 0.001 },
            { type: 'heading', label: 'Tangential Distortion' },
            { key: 'p1', type: 'range', label: 'p1', min: -0.2, max: 0.2, step: 0.001 },
            { key: 'p2', type: 'range', label: 'p2', min: -0.2, max: 0.2, step: 0.001 },
            { type: 'heading', label: 'View' },
            { key: 'scale', type: 'range', label: 'Scale', min: 0.5, max: 1.5, step: 0.01 },
            { type: 'heading', label: 'Refinement' },
            { key: 'iterations', type: 'range', label: 'Iterations', min: 1, max: 20, step: 1 },
            INTERPOLATION_PARAM,
            { key: 'antialiasing', type: 'checkbox', label: 'Antialiasing (Super-sampling)' }
        ],

        process(data: Uint8ClampedArray, w: number, h: number, { k1, k2, k3, p1, p2, scale, interpolation, iterations, antialiasing }: any) {
            const norm = Math.min(w, h) / 2;
            const invNorm = 1.0 / norm;
            const iter = Math.max(1, iterations || 1);

            // Divide parameters for sequential integration
            // This spreads the distortion over 'iter' steps to maintain monotonicity
            const s_k1 = k1 / iter;
            const s_k2 = k2 / iter;
            const s_k3 = k3 / iter;
            const s_p1 = p1 / iter;
            const s_p2 = p2 / iter;
            // Scale applies geometrically
            const s_scale = Math.pow(scale, 1 / iter);

            const imageWrapper = { data, width: w, height: h };
            // Calculate coordinate mapping in a single pass using the consolidated deform pipeline
            Lib.image.deform(imageWrapper, imageWrapper, (x: number, y: number, cx: number, cy: number) => {
                // Start with normalized ideal coordinates
                let u_curr = (x - cx) * invNorm;
                let v_curr = (y - cy) * invNorm;

                // Apply distortion formula iteratively on coordinates ONLY
                // This prevents pixel resampling degradation
                for (let i = 0; i < iter; i++) {
                    const r2 = u_curr * u_curr + v_curr * v_curr;
                    const r4 = r2 * r2;
                    const r6 = r4 * r2;

                    // Radial component
                    const radial = 1 + s_k1 * r2 + s_k2 * r4 + s_k3 * r6;

                    // Tangential component
                    const du_tan = 2 * s_p1 * u_curr * v_curr + s_p2 * (r2 + 2 * u_curr * u_curr);
                    const dv_tan = s_p1 * (r2 + 2 * v_curr * v_curr) + 2 * s_p2 * u_curr * v_curr;

                    // Update coordinates for next pass
                    let u_next = u_curr * radial + du_tan;
                    let v_next = v_curr * radial + dv_tan;

                    // Apply incremental scale
                    u_curr = u_next / s_scale;
                    v_curr = v_next / s_scale;
                }

                // Map final normalized coordinate back to pixel space
                // The image sampler runs only once here
                return {
                    u: cx + u_curr * norm,
                    v: cy + v_curr * norm
                };
            }, { interpolation: interpolation || 'bilinear', boundary: 'constant', antialiasing });
        }
    });
})();

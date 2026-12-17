import { Filters } from '~/core/filter-registry';
import { UI } from '~/ui/ui';
import { Lib } from '~/libs/index';
import type { InterpolationType, BoundaryMode } from '~/libs/image';
import { INTERPOLATION_PARAM, BOUNDARY_PARAM } from './common';

(function() {
    // --- Filter Registrations ---
    Filters.register('distort-spherize', {
        name: 'Spherize / Pinch',
        mode: 'pixel',
        menu: {
            path: 'Filter/Distort',
            label: 'Spherize / Pinch...',
            order: 5
        },

        defaults: {
            amount: 50,
            radius: 0,
            interpolation: 'bilinear' as InterpolationType,
            boundary: 'constant' as BoundaryMode,
            antialiasing: false
        },
        params: [
            { type: 'custom', render: () => UI.createNode('div', { className: 'popup-hint' },
                'Positive = Sphere, Negative = Pinch') },
            { key: 'amount', type: 'range', label: 'Amount', min: -100, max: 100, step: 1 },
            { key: 'radius', type: 'range', label: 'Radius', min: 0, max: 1000, step: 10, format: v => v === 0 ? 'Auto' : String(v) },
            INTERPOLATION_PARAM,
            BOUNDARY_PARAM,
            { key: 'antialiasing', type: 'checkbox', label: 'Antialiasing (Super-sampling)' }
        ],

        process(data: Uint8ClampedArray, w: number, h: number, { amount, radius, interpolation, boundary, antialiasing }: any) {
            const strength = amount / 100;
            const effectRadius = radius > 0 ? radius : Math.min(w, h) / 2;
            const rSq = effectRadius * effectRadius;

            const imageWrapper = { data, width: w, height: h };
            Lib.image.deform(imageWrapper, imageWrapper, (x: number, y: number, cx: number, cy: number) => {
                const dx = x - cx;
                const dy = y - cy;
                const distSq = dx * dx + dy * dy;

                if (distSq >= rSq) return { u: x, v: y };

                const dist = Math.sqrt(distSq);
                const t = dist / effectRadius;
                
                let factor;
                if (strength > 0) {
                    factor = 1.0 - strength * (1.0 - t * t);
                } else {
                    factor = 1.0 + Math.abs(strength) * (1.0 - t);
                }

                const u = cx + dx * factor;
                const v = cy + dy * factor;

                return { u, v };
            }, { interpolation, boundary, antialiasing });
        }
    });
})();

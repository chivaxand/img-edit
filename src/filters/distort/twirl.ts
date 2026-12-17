import { Filters } from '~/core/filter-registry';
import { Lib } from '~/libs/index';
import type { InterpolationType, BoundaryMode } from '~/libs/image';
import { INTERPOLATION_PARAM, BOUNDARY_PARAM } from './common';

(function() {
    // --- Filter Registrations ---
    Filters.register('distort-twirl', {
        name: 'Twirl',
        mode: 'pixel',
        menu: {
            path: 'Filter/Distort',
            label: 'Twirl...',
            order: 2
        },

        defaults: { radius: 200, angle: 180, interpolation: 'bilinear' as InterpolationType, boundary: 'constant' as BoundaryMode, antialiasing: false },
        params: [
            { key: 'radius', type: 'range', label: 'Radius', min: 10, max: 1000, step: 10 },
            { key: 'angle', type: 'range', label: 'Angle', min: -720, max: 720, step: 10 },
            INTERPOLATION_PARAM,
            BOUNDARY_PARAM,
            { key: 'antialiasing', type: 'checkbox', label: 'Antialiasing (Super-sampling)' }
        ],

        process(data: Uint8ClampedArray, w: number, h: number, { radius, angle, interpolation, boundary, antialiasing }: any) {
            const rad = angle * (Math.PI / 180);
            const imageWrapper = { data, width: w, height: h };
            Lib.image.deform(imageWrapper, imageWrapper, (x: number, y: number, cx: number, cy: number) => {
                const dx = x - cx;
                const dy = y - cy;
                const dist = Math.sqrt(dx * dx + dy * dy);
                
                if (dist > radius) return { u: x, v: y };

                const factor = (1.0 - dist / radius);
                const a = Math.atan2(dy, dx) + factor * factor * rad;
                
                return {
                    u: cx + Math.cos(a) * dist,
                    v: cy + Math.sin(a) * dist
                };
            }, { interpolation, boundary, antialiasing });
        }
    });
})();

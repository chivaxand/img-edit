import { Filters } from '~/core/filter-registry';
import { Lib } from '~/libs/index';
import type { InterpolationType, BoundaryMode } from '~/libs/image';
import { INTERPOLATION_PARAM, BOUNDARY_PARAM } from './common';

(function() {
    // --- Filter Registrations ---
    Filters.register('distort-ripple', {
        name: 'Ripple',
        mode: 'pixel',
        menu: {
            path: 'Filter/Distort',
            label: 'Ripple...',
            order: 3
        },

        defaults: {
            mode: 'radial',
            amplitude: 20,
            frequency: 20,
            phase: 0,
            interpolation: 'bilinear' as InterpolationType,
            boundary: 'constant' as BoundaryMode,
            antialiasing: false
        },
        params: [
            { key: 'mode', type: 'select', label: 'Type', options: [
                { value: 'radial', text: 'Radial / Circular' },
                { value: 'linear-x', text: 'Linear Horizontal' },
                { value: 'linear-y', text: 'Linear Vertical' }
            ] },
            { key: 'amplitude', type: 'range', label: 'Amplitude', min: 0, max: 100, step: 1 },
            { key: 'frequency', type: 'range', label: 'Frequency', min: 1, max: 100, step: 1 },
            { key: 'phase', type: 'range', label: 'Phase', min: 0, max: 360, step: 10 },
            INTERPOLATION_PARAM,
            BOUNDARY_PARAM,
            { key: 'antialiasing', type: 'checkbox', label: 'Antialiasing (Super-sampling)' }
        ],

        process(data: Uint8ClampedArray, w: number, h: number, { mode, amplitude, frequency, phase, interpolation, boundary, antialiasing }: any) {
            const freq = frequency / 1000; 
            const ph = phase * (Math.PI / 180);
            
            const imageWrapper = { data, width: w, height: h };
            Lib.image.deform(imageWrapper, imageWrapper, (x: number, y: number, cx: number, cy: number) => {
                if (mode === 'radial') {
                    const dx = x - cx;
                    const dy = y - cy;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist > 0.01) {
                        const amount = Math.sin(dist * freq * Math.PI * 2 + ph) * amplitude;
                        return {
                            u: x + (dx / dist) * amount,
                            v: y + (dy / dist) * amount
                        };
                    }
                    return { u: x, v: y };
                } else if (mode === 'linear-y') {
                    return {
                        u: x,
                        v: y + Math.sin(x * freq * Math.PI * 2 + ph) * amplitude
                    };
                } else {
                    return {
                        u: x + Math.sin(y * freq * Math.PI * 2 + ph) * amplitude,
                        v: y
                    };
                }
            }, { interpolation, boundary, antialiasing });
        }
    });
})();

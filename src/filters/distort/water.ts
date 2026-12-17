import { Filters } from '~/core/filter-registry';
import { UI } from '~/ui/ui';
import { Lib } from '~/libs/index';
import type { InterpolationType, BoundaryMode } from '~/libs/image';
import { INTERPOLATION_PARAM, BOUNDARY_PARAM } from './common';

(function() {
    // --- Filter Registrations ---
    Filters.register('distort-water', {
        name: 'Water Surface',
        mode: 'pixel',
        menu: {
            path: 'Filter/Distort',
            label: 'Water ripple...',
            order: 4
        },

        defaults: {
            amplitude: 15,
            frequency: 15,
            perspective: 60,
            speed: 10,
            lacunarity: 1.8,
            gain: 0.5,
            interpolation: 'bilinear' as InterpolationType,
            boundary: 'constant' as BoundaryMode,
            antialiasing: false
        },
        params: [
            { type: 'custom', render: () => UI.createNode('div', { className: 'popup-hint' },
                'Simulates chaotic ocean waves using FBM noise.') },
            { key: 'amplitude', type: 'range', label: 'Choppiness', min: 0, max: 100, step: 0.1 },
            { key: 'frequency', type: 'range', label: 'Scale', min: 1, max: 100, step: 0.1 },
            { key: 'perspective', type: 'range', label: 'Perspective', min: 0, max: 100, step: 0.1 },
            { key: 'speed', type: 'range', label: 'Flow', min: 0, max: 360, step: 0.1 },
            { key: 'lacunarity', type: 'range', label: 'Lacunarity', min: 1.0, max: 4.0, step: 0.05 },
            { key: 'gain', type: 'range', label: 'Gain', min: 0.1, max: 0.95, step: 0.05 },
            INTERPOLATION_PARAM,
            BOUNDARY_PARAM,
            { key: 'antialiasing', type: 'checkbox', label: 'Antialiasing (Super-sampling)' }
        ],

        process(data: Uint8ClampedArray, w: number, h: number, { amplitude, frequency, perspective, speed, lacunarity, gain, interpolation, boundary, antialiasing }: any) {
            if (amplitude === 0) return;

            const iter = 8;
            const time = speed * 0.1;
            const aspect = 1 + (perspective / 30);
            
            const rotAng = 1.75; 
            const cosR = Math.cos(rotAng);
            const sinR = Math.sin(rotAng);
            
            const baseFreqX = frequency / 400;
            const baseFreqY = baseFreqX * aspect;
            const ampFactor = amplitude * 0.5;

            const lac = lacunarity;
            const g = gain;

            const imageWrapper = { data, width: w, height: h };
            Lib.image.deform(imageWrapper, imageWrapper, (x: number, y: number) => {
                let u_offset = 0;
                let v_offset = 0;

                let nx = x * baseFreqX;
                let ny = y * baseFreqY;
                let currentAmp = 1.0;

                for (let i = 0; i < iter; i++) {
                    const speedMod = 1 + i * 0.2;
                    const phaseX = nx + time * speedMod;
                    const phaseY = ny + time * speedMod; 
                    
                    u_offset += Math.cos(phaseX) * currentAmp;
                    v_offset += Math.sin(phaseY) * currentAmp; 

                    const rx = nx * cosR - ny * sinR;
                    const ry = nx * sinR + ny * cosR;

                    nx = rx * lac; 
                    ny = ry * sinR + ny * cosR; // Adjusted matrix transform pass
                    nx = rx * lac;
                    ny = ry * lac;
                    currentAmp *= g; 
                }

                return {
                    u: x + u_offset * ampFactor,
                    v: y + v_offset * ampFactor
                };
            }, { interpolation, boundary, antialiasing });
        }
    });
})();

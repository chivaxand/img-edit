import { Filters, type FilterContext, type ParamSpec } from '~/core/filter-registry';
import type { Layer } from '~/core/layers';

import { Diffusion } from './biharmonic-diffusion';
import { SolidColor } from './solid-color';
import { TeleaFMM } from './telea-fmm';
import { CoherenceTransportFMM } from './coherence-transport-fmm';
import { ExemplarFill } from './exemplar-fill';

export interface InpaintParameter {
    id: string;
    label: string;
    type: 'slider' | 'select' | 'color';
    min?: number;
    max?: number;
    step?: number;
    options?: { value: string; text: string }[];
    condition?: (settings: any) => boolean;
}

export interface InpaintAlgorithm {
    id: string;
    name: string;
    parameters: InpaintParameter[];
    defaultSettings: Record<string, any>;
    apply: (layer: Layer, maskCanvas: HTMLCanvasElement, settings: any, softness: number) => void;
}

export const INPAINT_ALGORITHMS: InpaintAlgorithm[] = [
    {
        id: 'bct',
        name: 'Coherence Transport (BCT)',
        defaultSettings: { bctRadius: 10, bctTensorRadius: 3 },
        parameters: [
            { id: 'bctRadius', label: 'Search Radius', type: 'slider', min: 2, max: 30, step: 1 },
            { id: 'bctTensorRadius', label: 'Coherence Scale', type: 'slider', min: 1, max: 7, step: 1 }
        ],
        apply: (layer, mask, settings, softness) => CoherenceTransportFMM.inpaint(layer, mask, settings.bctRadius, 25.0, 1.41, settings.bctTensorRadius, softness)
    },
    {
        id: 'biharmonic',
        name: 'Biharmonic Diffusion',
        defaultSettings: { biharmonicSolver: 'bicgstab', biharmonicIterations: 300 },
        parameters: [
            { id: 'biharmonicSolver', label: 'Solver', type: 'select', options: [{ value: 'spsolve', text: 'Direct (Sparse LU)' }, { value: 'bicgstab', text: 'Iterative (BiCGStab)' }] },
            { id: 'biharmonicIterations', label: 'Iterations', type: 'slider', min: 10, max: 500, step: 5, condition: (s) => s.biharmonicSolver === 'bicgstab' }
        ],
        apply: (layer, mask, settings, softness) => Diffusion.inpaintBiharmonic(layer, mask, settings.biharmonicSolver, settings.biharmonicIterations, softness)
    },
    {
        id: 'harmonic',
        name: 'Harmonic Diffusion',
        defaultSettings: { harmonicIterations: 100, harmonicOmega: 1.1 },
        parameters: [
            { id: 'harmonicIterations', label: 'Iterations', type: 'slider', min: 10, max: 500, step: 5 },
            { id: 'harmonicOmega', label: 'SOR Omega', type: 'slider', min: 0.5, max: 1.95, step: 0.05 }
        ],
        apply: (layer, mask, settings, softness) => Diffusion.inpaintHarmonic(layer, mask, settings.harmonicIterations, settings.harmonicOmega, softness)
    },
    {
        id: 'exemplar_fill',
        name: 'Exemplar Fill',
        defaultSettings: { exemplarPatchSize: 9, exemplarSearchRadius: 50, exemplarSmoothing: 80 },
        parameters: [
            { id: 'exemplarPatchSize', label: 'Patch Size', type: 'slider', min: 5, max: 21, step: 2 },
            { id: 'exemplarSearchRadius', label: 'Search Radius', type: 'slider', min: 10, max: 200, step: 5 },
            { id: 'exemplarSmoothing', label: 'Seam Smoothing', type: 'slider', min: 0, max: 100, step: 5 }
        ],
        apply: (layer, mask, settings, softness) => ExemplarFill.inpaint(layer, mask, settings.exemplarPatchSize, settings.exemplarSearchRadius, settings.exemplarSmoothing, softness)
    },
    {
        id: 'telea',
        name: 'Telea FMM',
        defaultSettings: { teleaRadius: 10 },
        parameters: [
            { id: 'teleaRadius', label: 'Search Radius', type: 'slider', min: 2, max: 15, step: 1 }
        ],
        apply: (layer, mask, settings, softness) => TeleaFMM.inpaint(layer, mask, settings.teleaRadius, softness)
    },
    {
        id: 'solid',
        name: 'Solid Color Fill',
        defaultSettings: { solidColor: '#ffffff' },
        parameters: [
            { id: 'solidColor', label: 'Fill Color', type: 'color' }
        ],
        apply: (layer, mask, settings, softness) => SolidColor.inpaint(layer, mask, settings.solidColor, softness)
    }
];

// Dialog values: method, softness and the settings of every algorithm (rows of other algorithms are hidden)
function inpaintDefaults(): Record<string, any> {
    const values: Record<string, any> = { method: 'bct', softness: 0 };
    INPAINT_ALGORITHMS.forEach(algo => Object.assign(values, algo.defaultSettings));
    return values;
}

function inpaintParamSpec(algo: InpaintAlgorithm, param: InpaintParameter): ParamSpec<any> {
    const visibleIf = (v: any) => v.method === algo.id && (!param.condition || param.condition(v));
    if (param.type === 'slider') return { key: param.id, type: 'range', label: param.label, min: param.min!, max: param.max!, step: param.step!, visibleIf };
    if (param.type === 'select') return { key: param.id, type: 'select', label: param.label, options: param.options!, visibleIf };
    return { key: param.id, type: 'color', label: param.label, visibleIf };
}

function inpaintParams(): ParamSpec<any>[] {
    const specs: ParamSpec<any>[] = [
        { key: 'method', type: 'select', label: 'Method', options: INPAINT_ALGORITHMS.map(a => ({ value: a.id, text: a.name })) }
    ];
    INPAINT_ALGORITHMS.forEach(algo => algo.parameters.forEach(param => specs.push(inpaintParamSpec(algo, param))));
    specs.push({ key: 'softness', type: 'range', label: 'Edge Softness', min: 0, max: 50, step: 1 });
    return specs;
}

Filters.register('inpaint', {
    effects: { writes: 'pixels', selection: 'required' },
    name: 'Inpaint Selection',
    mode: 'unified',
    menu: {
        path: 'Generate',
        label: 'Inpaint Selection...',
        order: 11
    },

    apply(context: FilterContext) {
        const { layer, values, selection } = context;
        if (!selection.active || !selection.mask) {
            alert('Please select an area first.');
            return;
        }

        const method = values.method || 'bct';
        const softness = values.softness !== undefined ? values.softness : 0;
        const algo = INPAINT_ALGORITHMS.find(a => a.id === method);
        // An unknown method stops a macro instead of silently using another method
        if (!algo) throw new Error(`Unknown inpaint method: ${method}`);
        algo.apply(layer, selection.mask, values, softness);
    },

    defaults: inpaintDefaults(),
    params: inpaintParams()
});

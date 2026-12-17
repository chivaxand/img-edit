// Dialog rows shared by the distort filters (twirl, spherize, ripple, water).
import type { ParamSpec } from '~/core/filter-registry';

export const INTERPOLATION_PARAM: ParamSpec<any> = {
    key: 'interpolation', type: 'select', label: 'Interpolation',
    options: [
        { value: 'nearest', text: 'Nearest Neighbor' },
        { value: 'bilinear', text: 'Bilinear' },
        { value: 'bicubic', text: 'Bicubic' },
        { value: 'lanczos3', text: 'Lanczos3' }
    ]
};

export const BOUNDARY_PARAM: ParamSpec<any> = {
    key: 'boundary', type: 'select', label: 'Boundary Mode',
    options: [
        { value: 'constant', text: 'Constant (Transparent)' },
        { value: 'clamp', text: 'Clamp (Repeat Edge)' },
        { value: 'wrap', text: 'Wrap (Tiled)' },
        { value: 'reflect', text: 'Reflect' }
    ]
};

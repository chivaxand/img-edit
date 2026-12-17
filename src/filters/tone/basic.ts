import { Filters, type FilterContext } from '~/core/filter-registry';

Filters.register('brightness', {
    name: 'Brightness',
    mode: 'css',
    defaults: { level: 100 },
    params: [
        { key: 'level', label: 'Level (%)', type: 'range', min: 0, max: 200 }
    ],
    filter: (v: any) => `brightness(${v.level}%)`,
    menu: { path: 'Tone', label: 'Brightness...', order: 1 }
});

Filters.register('contrast', {
    name: 'Contrast',
    mode: 'css',
    defaults: { level: 100 },
    params: [
        { key: 'level', label: 'Level (%)', type: 'range', min: 0, max: 200 }
    ],
    filter: (v: any) => `contrast(${v.level}%)`,
    menu: { path: 'Tone', label: 'Contrast...', order: 2 }
});
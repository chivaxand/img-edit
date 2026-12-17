import { App } from '~/app';
import { Formats } from './registry';

// PNG: import via browser decoding (registry fallback); export = flattened canvas (actions/core.ts download)
Formats.register({
    id: 'png',
    name: 'PNG',
    extensions: ['.png'],
    export: { label: 'Export PNG', order: 10, open: () => App.actions.download() }
});

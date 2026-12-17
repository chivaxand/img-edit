// App commands: menus File / Edit / Select / Layer / Script, shortcuts, panel buttons, macro methods with `api`.
// Filters (ui/menu.ts), tools (ui/shell.ts) and export formats (formats/registry.ts) register their own commands.
// Menu orders: File 1-2 + 14 (formats 10-19), Edit 1-5, Select 1-6, Layer 1-5 (filter Layer Size = 3), Script 1-3.
import { App } from '~/app';
import { Commands } from '~/core/commands';
import { openCommandPalette } from '~/ui/command-palette';
import { openShortcutsDialog } from '~/ui/shortcuts-dialog';

const active = () => App.utils.getActive();
const hasActive = () => !!active();
const hasLayers = () => App.state.layers.length > 0;
const activeIndex = () => { const l = active(); return l ? App.state.layers.indexOf(l) : -1; };
const hasSelection = () => !!(App.state.selection.active && App.state.selection.mask);

// File
Commands.register({ id: 'file.open', title: 'Open...', menu: { path: 'File', order: 1 }, run: () => document.getElementById('file-upload')!.click() });
Commands.register({ id: 'file.close', title: 'Close', menu: { path: 'File', order: 2 }, run: () => App.actions.closeImage() });
Commands.register({ id: 'file.exportBase64', title: 'Export Base64', menu: { path: 'File', order: 14 }, enabled: hasLayers, run: () => App.actions.exportBase64() });

// Edit
Commands.register({ id: 'edit.undo', title: 'Undo', menu: { path: 'Edit', order: 1 }, keys: 'ctrl+z', enabled: () => App.history.canUndo(), run: () => App.actions.undo() });
Commands.register({ id: 'edit.redo', title: 'Redo', menu: { path: 'Edit', order: 2 }, keys: 'ctrl+shift+z, ctrl+y', enabled: () => App.history.canRedo(), run: () => App.actions.redo() });
// Ctrl+C / Ctrl+V arrive as the browser's copy / paste events (core/input.ts): shown here, not bound
Commands.register({ id: 'edit.copy', title: 'Copy', menu: { path: 'Edit', order: 3 }, shortcut: 'ctrl+c', enabled: hasActive, run: () => App.actions.copy() });
Commands.register({ id: 'edit.paste', title: 'Paste', menu: { path: 'Edit', order: 4 }, shortcut: 'ctrl+v', run: () => { App.actions.paste(); } });
Commands.register({ id: 'edit.revert', title: 'Revert to History State...', menu: { path: 'Edit', order: 5 }, enabled: () => App.history.canUndo(), run: () => App.actions.openRevertHistoryDialog() });
Commands.register({ id: 'edit.shortcuts', title: 'Keyboard Shortcuts...', menu: { path: 'Edit', order: 20 }, run: () => openShortcutsDialog() });
// Delete / Backspace: an active text layer is deleted (any tool), else the selected pixels are cleared
Commands.register({ id: 'edit.delete', title: 'Delete', hidden: true, keys: 'delete, backspace', run: () => {
    const l = active();
    if (l && l.type === 'text') Commands.run('layer.delete');
    else Commands.run('selection.delete');
} });
Commands.register({ id: 'edit.escape', title: 'Deselect and Pointer Tool', hidden: true, keys: 'escape', run: () => {
    Commands.run('selection.deselect');
    Commands.run('tool.pointer');
} });

// Select
Commands.register({ id: 'selection.all', title: 'Select All', menu: { path: 'Select', order: 1 }, keys: 'ctrl+a', api: 'selectAll', enabled: hasActive, run: () => App.actions.selectAll() });
Commands.register({ id: 'selection.deselect', title: 'Deselect', menu: { path: 'Select', order: 2 }, keys: 'ctrl+d', api: 'selectNone', enabled: () => App.state.selection.active, run: () => App.actions.deselect() });
Commands.register({ id: 'selection.inverse', title: 'Inverse Selection', menu: { path: 'Select', order: 3 }, api: 'inverseSelection', enabled: hasActive, run: () => App.actions.inverseSelection() });
Commands.register({ id: 'selection.delete', title: 'Delete Selection', menu: { path: 'Select', order: 4 }, shortcut: 'delete', api: 'deleteSelection',
    enabled: () => hasSelection() && App.state.layers.some(l => l.id === App.state.selection.layerId), run: () => App.actions.deleteSelection() });
Commands.register({ id: 'selection.saveDialog', title: 'Save Selection...', menu: { path: 'Select', order: 5 }, enabled: hasSelection, run: () => App.actions.openSaveSelectionDialog() });
Commands.register({ id: 'selection.loadDialog', title: 'Load Selection...', menu: { path: 'Select', order: 6 }, enabled: hasLayers, run: () => App.actions.openLoadSelectionDialog() });
Commands.register({ id: 'selection.save', title: 'Save Selection', hidden: true, api: 'saveSelection', enabled: hasSelection,
    run: (mode = 'content', inverse = false) => App.actions.saveSelection(mode, inverse) });
Commands.register({ id: 'selection.load', title: 'Load Selection', hidden: true, api: 'loadSelection', enabled: hasLayers,
    run: (layerIndex = 0, mode = 'auto', inverse = false, toActiveLayer = false) => App.actions.loadSelection(layerIndex, mode, inverse, toActiveLayer ? active() || undefined : undefined) });
Commands.register({ id: 'selection.rect', title: 'Rectangle Select', hidden: true, api: 'rectSelect', enabled: hasActive,
    run: (x, y, w, h, mode = 'new') => App.actions.selectRect(x, y, w, h, mode) });
Commands.register({ id: 'selection.polygon', title: 'Lasso Select', hidden: true, api: 'lassoSelect', enabled: hasActive,
    run: (points, mode = 'new') => App.actions.selectPolygon(points, mode) });

// Layer (Layer Size... is the filter layer-resize, order 3)
Commands.register({ id: 'layer.new', title: 'New Empty Layer', menu: { path: 'Layer', order: 1 }, api: 'addEmptyLayer', run: () => App.actions.addEmptyLayer() });
Commands.register({ id: 'layer.duplicate', title: 'Duplicate Layer', menu: { path: 'Layer', order: 2 }, api: 'duplicateActiveLayer', enabled: hasActive, run: () => App.actions.duplicateLayer() });
Commands.register({ id: 'layer.mergeDown', title: 'Merge Layer Down', menu: { path: 'Layer', order: 4 }, api: 'mergeActiveLayerDown',
    enabled: () => { const i = activeIndex(); return i >= 0 && i < App.state.layers.length - 1; }, run: () => App.actions.mergeLayerDown() });
Commands.register({ id: 'layer.mergeAll', title: 'Merge All Layers', menu: { path: 'Layer', order: 5 }, api: 'mergeAllLayers', enabled: hasLayers, run: () => App.actions.mergeAll() });
Commands.register({ id: 'layer.delete', title: 'Delete Layer', category: 'Layer', api: 'deleteActiveLayer', enabled: () => hasActive() && App.state.layers.length > 1, run: () => App.actions.deleteLayer() });
Commands.register({ id: 'layer.up', title: 'Move Layer Up', category: 'Layer', enabled: () => activeIndex() > 0, run: () => Commands.run('layer.move', -1) });
Commands.register({ id: 'layer.down', title: 'Move Layer Down', category: 'Layer', enabled: () => { const i = activeIndex(); return i >= 0 && i < App.state.layers.length - 1; },
    run: () => Commands.run('layer.move', 1) });
Commands.register({ id: 'layer.move', title: 'Move Layer', hidden: true, api: 'moveActiveLayer', enabled: hasActive, run: (dir) => App.actions.moveLayer(dir) });
Commands.register({ id: 'layer.activate', title: 'Select Layer', hidden: true, api: 'setActiveLayerIndex',
    run: (index) => { const l = App.state.layers[index]; if (!l) return false; App.actions.setActiveLayer(l.id); } });
// Visibility is not an undo step (by design) but changes merges and exports: recorded
Commands.register({ id: 'layer.visible', title: 'Layer Visibility', hidden: true, api: 'setLayerVisible',
    run: (index, visible) => { const l = App.state.layers[index]; if (!l || l.visible === visible) return false; App.actions.toggleVis(l.id); } });
Commands.register({ id: 'layer.center', title: 'Center Layer', category: 'Layer', api: 'centerActiveLayer', enabled: hasActive, run: () => App.actions.centerActiveLayer() });
Commands.register({ id: 'layer.rasterize', title: 'Rasterize Text Layer', category: 'Layer', api: 'rasterizeActiveLayer',
    enabled: () => { const l = active(); return !!l && l.type === 'text'; }, run: () => App.actions.rasterizeLayer(active()!.id) });
Commands.register({ id: 'layer.transform', title: 'Free Transform', hidden: true, api: 'transformActiveLayer', enabled: hasActive,
    run: (x, y, w, h, angleRad) => App.actions.transformActiveLayer(x, y, w, h, angleRad) });

// Canvas
Commands.register({ id: 'canvas.fit', title: 'Fit Canvas to Layers', category: 'Canvas', api: 'fitCanvasToLayers', enabled: hasLayers, run: () => App.actions.fitCanvasToLayers() });
Commands.register({ id: 'canvas.resize', title: 'Canvas Size', hidden: true, api: 'resizeCanvas', run: (w, h) => {
    w = Math.round(w); h = Math.round(h);
    if (!(w >= 1 && h >= 1) || (w === App.state.width && h === App.state.height)) return false;
    App.actions.saveState('Canvas Size', { pixels: [] });
    App.actions.resizeCanvas(w, h);
} });

// View (zoom keys: plain and with Ctrl / Cmd, as the browser's own zoom keys)
Commands.register({ id: 'view.zoomIn', title: 'Zoom In', category: 'View', keys: '+, =, ctrl++, ctrl+=', run: () => App.actions.stepZoom(1) });
Commands.register({ id: 'view.zoomOut', title: 'Zoom Out', category: 'View', keys: '-, ctrl+-', run: () => App.actions.stepZoom(-1) });
Commands.register({ id: 'view.zoom100', title: 'Zoom 100%', category: 'View', keys: '0, *, ctrl+0', run: () => App.actions.setZoom(1) });
Commands.register({ id: 'view.palette', title: 'Command Palette', hidden: true, keys: 'ctrl+k', run: () => openCommandPalette() });

// Colors
Commands.register({ id: 'color.set', title: 'Set Color', hidden: true, api: 'setColor', run: (type, val) => App.actions.setColor(type, val) });
Commands.register({ id: 'color.swap', title: 'Swap Colors', category: 'Color', run: () => {
    const fg = App.state.fg, bg = App.state.bg;
    Commands.run('color.set', 'fg', bg);
    Commands.run('color.set', 'bg', fg);
} });

// Script
Commands.register({ id: 'script.runner', title: 'Macro Runner...', menu: { path: 'Script', order: 1 }, run: () => App.actions.openMacroRunner() });
Commands.register({ id: 'script.record', title: 'Start/Stop Recording', menu: { path: 'Script', order: 2 }, checked: () => App.state.recording, run: () => App.actions.toggleRecording() });
Commands.register({ id: 'script.clear', title: 'Clear Recording', menu: { path: 'Script', order: 3 }, enabled: () => App.state.recordedSteps.length > 0, run: () => App.actions.clearRecording() });

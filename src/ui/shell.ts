// The shell around the canvas: toolbar, color box, panels (layers, layer props, tool settings, status), the wiring
// from App events to panel refreshes, and the workspace overscroll. Given to App.init by main.ts.
import { App, type AppShell, type AppUi, type AppEventName } from '~/app';
import { UI } from '~/ui/ui';
import { Layers, type Layer } from '~/core/layers';
import { createIcon, ICONS, ICON_COLORS, type IconView } from '~/ui/icons';
import { bindInput, endGesture } from '~/core/input';
import { Commands } from '~/core/commands';

/** Toolbar icons by tool id: repainted white for the active tool. */
const toolIcons: Record<string, IconView> = {};

/** Buttons that run a command: disabled while it cannot run (refreshed on layer, history, tool and selection changes). */
const commandButtons: Array<{ el: HTMLButtonElement; id: string }> = [];
/** Buttons whose tooltip names a command's shortcut ("Pen (B)"): retitled on `keys:change`. */
const keyTooltips: Array<{ el: HTMLElement; id: string }> = [];
function bindCommandButton(el: HTMLElement, id: string) {
    el.title = Commands.tooltip(id);
    el.onclick = () => Commands.run(id);
    commandButtons.push({ el: el as HTMLButtonElement, id });
    keyTooltips.push({ el, id });
}
function refreshCommandButtons() {
    commandButtons.forEach(b => { b.el.disabled = !Commands.isEnabled(b.id); });
}

/** Layer properties panel built by `App.ui.updateProps` for the active layer (`key` = layer id), updated in place by `sync`. */
let layerPropsPanel: { key: string; root: HTMLElement; sync: (l: Layer) => void } | null = null;

const ui: AppUi = {
    refreshLayers() {
        const list = document.getElementById('layer-list')!;
        list.innerHTML = '';
        [...App.state.layers].forEach(l => {
            const item = UI.createNode('div', {
                className: `layer-item ${l.id===App.state.activeLayerId?'active':''}`,
                on: {
                    click: (e: Event) => {
                        const me = e as MouseEvent;
                        if (me.ctrlKey || me.metaKey) {
                            me.preventDefault();
                            me.stopPropagation();
                            // Ctrl/Cmd+click: the layer's alpha (or gray) as a selection on the active layer
                            const idx = App.state.layers.indexOf(l);
                            if (App.utils.getActive() && idx >= 0) Commands.run('selection.load', idx, 'auto', false, true);
                            return;
                        }
                        Commands.run('layer.activate', App.state.layers.indexOf(l));
                    }
                }
            },
                UI.createNode('div', { className:`layer-vis ${l.visible?'visible':''}`, title: l.visible ? 'Hide' : 'Show',
                    on: { click: (e: Event) => { e.stopPropagation(); Commands.run('layer.visible', App.state.layers.indexOf(l), !l.visible); } } },
                    createIcon(l.visible ? ICONS.eye : ICONS.eyeOff, 14, l.visible ? '#dddddd' : ICON_COLORS.dim).node),
                UI.createNode('span', { className: 'layer-type-icon', title: l.type==='text' ? 'Text layer' : '' }, l.type==='text' ? createIcon(ICONS.text, 12).node : null),
                UI.createNode('img', { className:'layer-thumb', src: l.canvas.toDataURL() }),
                UI.createNode('div', { style:{flex:'1', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}, textContent: l.name })
            );
            list.appendChild(item);
        });
    },
    updateProps() {
        // Built once per active layer, then updated in place: every opacity/position change emits 'layer:props',
        // and rebuilding would replace the slider or field the user is dragging or typing in.
        const lp = document.getElementById('layer-props')!;
        const l = App.utils.getActive();
        const key = l ? String(l.id) : '';
        if (l && layerPropsPanel && layerPropsPanel.key === key && lp.contains(layerPropsPanel.root)) {
            layerPropsPanel.sync(l);
            return;
        }
        lp.innerHTML = '';
        layerPropsPanel = null;
        lp.appendChild(UI.createNode('div', { className:'panel-header' }, 'Layer Properties'));
        if(!l) return;
        const root = UI.createNode('div', {});
        lp.appendChild(root);

        // One undo step per edit, saved before the first change: a slider drag / key press, or typing until Enter/blur
        let opacityEdit = false, posEdit = false;
        const opacity = UI.createSlider({
            min: 0, max: 1, value: l.opacity,
            onInput: (v: string) => {
                if (!opacityEdit) { App.actions.saveState('Opacity', { pixels: [] }); opacityEdit = true; }
                App.actions.setLayerProp('opacity', parseFloat(v));
            },
            onChange: () => { opacityEdit = false; App.record('setActiveLayerOpacity', l.opacity); }
        });
        root.appendChild(UI.createRow('Opacity', opacity.container));

        const blendRow = UI.createSelectRow({
            label: 'Blend',
            options: [
                'source-over', 
                'multiply', 'screen', 'overlay', 
                'darken', 'lighten', 
                'color-dodge', 'color-burn', 
                'hard-light', 'soft-light', 
                'difference', 'exclusion', 
                'hue', 'saturation', 'color', 'luminosity'
            ],
            value: l.blend,
            onChange: (v: string) => { App.actions.saveState('Blend', { pixels: [] }); App.actions.setLayerProp('blend', v); App.record('setActiveLayerBlend', v); }
        });
        root.appendChild(blendRow);
        const blend = blendRow.querySelector('select') as HTMLSelectElement;

        const posInput = (k: 'x' | 'y', v: number) => {
            const inp = UI.createInput('number', { placeholder: k.toUpperCase(), value: Math.round(v) }, (t: HTMLInputElement) => {
                if (!posEdit) { App.actions.saveState('Move Layer', { pixels: [] }); posEdit = true; }
                App.actions.transformLayer(k, t.value);
            });
            inp.addEventListener('change', () => { posEdit = false; App.record('setActiveLayerPosition', l.x, l.y); });
            return inp;
        };
        const lx = posInput('x', l.x), ly = posInput('y', l.y);
        root.appendChild(UI.createRow('Pos', UI.createNode('div', {style:{display:'flex', gap:'5px'}}, lx, ly)));

        // Center Layer Button
        root.appendChild(UI.createNode('button', {
            className: 'btn',
            style: 'width:100%; margin-top:5px;',
            textContent: 'Center Layer',
            title: Commands.tooltip('layer.center'),
            on: { click: () => Commands.run('layer.center') }
        }));

        // Show Selection Border Checkbox
        root.appendChild(UI.createCheckbox({
            label: 'Show Selection Border',
            value: App.state.selection.showBorder !== false,
            onChange: (v: boolean) => {
                App.state.selection.showBorder = v;
                App.render();
            }
        }));

        // A focused field is never overwritten (the user is typing in it)
        const setIdle = (el: HTMLInputElement | HTMLSelectElement, v: string) => { if (document.activeElement !== el && el.value !== v) el.value = v; };
        layerPropsPanel = {
            key, root,
            sync: (layer: Layer) => {
                if (document.activeElement !== opacity.input && opacity.input.value !== String(layer.opacity)) opacity.setValue(layer.opacity);
                setIdle(blend, layer.blend);
                setIdle(lx, String(Math.round(layer.x)));
                setIdle(ly, String(Math.round(layer.y)));
            }
        };
    },
    updateToolSettings() {
        const p = document.getElementById('tool-settings')!;
        p.innerHTML = '';
        p.appendChild(UI.createNode('div', { className:'panel-header' }, 'Tool Settings'));
        const l = App.utils.getActive();
        const lDef = l ? Layers.get(l.type) : null;
        if (lDef && lDef.renderSettings) { lDef.renderSettings(p, l!, App.actions); return; }
        const tool = App.getTool();
        if (tool && tool.onSelect) { tool.onSelect(p); } 
        else { p.appendChild(UI.createNode('div', {style:{padding:'5px', color:'#666'}}, 'No settings')); }
    }
};

function bindEvents() {
    App.on('render', () => App.render());
    
    const updateStatus = () => {
        const z = App.state.zoom;
        const l = App.utils.getActive();
        let text = `${App.state.width} x ${App.state.height}`;
        if (l) text += ` [Layer: ${l.width} x ${l.height}]`;
        text += ` @ ${Math.round(z*100)}%`;
        if (App.state.recording) text += ` [RECORDING...]`;
        const sb = document.getElementById('status-bar');
        if(sb) sb.textContent = text;
    };

    const refreshOn: AppEventName[] = ['layers:structure', 'history:update', 'tool:change', 'canvas:resize'];
    refreshOn.forEach(ev => App.on(ev, refreshCommandButtons));
    App.on('keys:change', () => keyTooltips.forEach(b => { b.el.title = Commands.tooltip(b.id); }));

    App.on('tool:change', () => {
        document.querySelectorAll('.icon-btn').forEach(b => {
            const id = (b as HTMLElement).dataset.tool || '';
            const on = id === App.state.tool;
            b.classList.toggle('active', on);
            if (toolIcons[id]) toolIcons[id].paint(on ? ICON_COLORS.active : ICON_COLORS.normal);
        });
        App.ui.updateToolSettings();
        App.render();
    });
    App.on('zoom:change', () => {
        const z = App.state.zoom;
        // The canvas element has the displayed document's size (a filter preview may differ from state)
        App.els.canvas.style.width = `${App.els.canvas.width * z}px`;
        App.els.canvas.style.height = `${App.els.canvas.height * z}px`;
        // Sharp pixels from 200% (pixel work), smooth below
        App.els.canvas.style.imageRendering = z >= 2 ? 'pixelated' : '';
        updateStatus();
        if (App.state.tool === 'zoom') App.ui.updateToolSettings();
        // The overlay (handles, frames, ants) follows on the next frame, after setZoom's scroll adjust
        App.requestOverlay();
    });
    // Layer Structure Changed (Add/Remove/Reorder)
    App.on('layers:structure', () => {
        App.ui.refreshLayers();
        App.ui.updateProps();
        App.ui.updateToolSettings(); 
        updateStatus();
        App.render();
    });
    // Layer Properties Changed (Opacity/Blend/Transform)
    App.on('layer:props', () => {
        App.ui.updateProps();
        updateStatus();
        App.render();
    });
    // Layer Content Changed (Draw/Filter)
    App.on('layer:content', () => {
        App.ui.refreshLayers(); // Updates thumbnail
        App.render();
    });
    App.on('canvas:resize', () => {
        if(App.els.cvW) App.els.cvW.value = String(App.state.width);
        if(App.els.cvH) App.els.cvH.value = String(App.state.height);
        App.emit('zoom:change');
        App.render();
    });
    App.on('history:update', () => {
        // Only tool panels list history states (history brush). Layer settings panels (text) are skipped:
        // a rebuild there would drop focus while typing (saveState fires on the first keystroke).
        const l = App.utils.getActive();
        const lDef = l ? Layers.get(l.type) : null;
        if (lDef && lDef.renderSettings) return;
        App.ui.updateToolSettings();
    });
    App.on('record:update', () => {
        const headerEl = document.getElementById('app-header') || document.getElementById('header-controls') || document.querySelector('.header');
        if (headerEl) {
            (headerEl as HTMLElement).style.backgroundColor = App.state.recording ? '#4c1d1d' : '';
        }
        updateStatus();
    });
}

function buildUI() {
    // Header
    const h = document.getElementById('header-controls')!;
    const undo = h.appendChild(UI.createNode('button', { className: 'btn', textContent: 'Undo' }));
    const redo = h.appendChild(UI.createNode('button', { className: 'btn', textContent: 'Redo' }));
    bindCommandButton(undo, 'edit.undo');
    bindCommandButton(redo, 'edit.redo');

    // Toolbar
    const tb = document.getElementById('toolbar')!;
    App.tools.sort((a, b) => (a.sortOrder ?? 1000) - (b.sortOrder ?? 1000));
    App.tools.forEach(t => {
        // Command per tool (palette, future shortcuts: ToolDef.keys); not recorded, a tool switch changes no pixels
        const id = 'tool.' + t.id;
        Commands.register({ id, title: t.title, category: 'Tool', keys: t.keys, checked: () => App.state.tool === t.id, run: () => App.actions.setTool(t.id) });
        const active = t.id === App.state.tool;
        const icon = createIcon(t.icon, 20, active ? ICON_COLORS.active : ICON_COLORS.normal);
        toolIcons[t.id] = icon;
        const btn = UI.createNode('button', {
            className: `icon-btn ${active?'active':''}`,
            title: Commands.tooltip(id), dataset: { tool: t.id },
            on: { click: () => Commands.run(id) }
        }, icon.node);
        tb.appendChild(btn);
        keyTooltips.push({ el: btn, id });
    });

    // Colors: live while the picker is dragged, one macro line when it is committed ('change')
    const colorInput = (type: 'fg' | 'bg', value: string) => {
        const inp = UI.createInput('color', { value }, (t: HTMLInputElement) => App.actions.setColor(type, t.value));
        inp.addEventListener('change', () => App.record('setColor', type, inp.value));
        return inp;
    };
    const swapBtn = UI.createNode('button', { className: 'btn', style:{position:'absolute', top:'-15px', right:'-5px', padding:'1px'} }, createIcon(ICONS.swap, 12, ICON_COLORS.active).node);
    bindCommandButton(swapBtn, 'color.swap');
    const cBox = UI.createNode('div', { className: 'color-box' },
        swapBtn,
        UI.createNode('div', { id:'bg-wrap', className:'c-swatch', style:{bottom:'0', right:'0', background:'#fff'} }, colorInput('bg', '#ffffff')),
        UI.createNode('div', { id:'fg-wrap', className:'c-swatch', style:{top:'0', left:'0', background:'#ee1010'} }, colorInput('fg', '#ee1010'))
    );
    tb.appendChild(cBox);

    // Sidebar: Canvas Props
    const cp = document.getElementById('canvas-props')!;
    cp.appendChild(UI.createNode('div', { className:'panel-header' }, 'Canvas Size'));
    // Committed on Enter / blur ('change'): one undo step and one macro line per size, not one per keystroke
    const wInp = UI.createInput('number', { value: 800 }, () => {});
    const hInp = UI.createInput('number', { value: 600 }, () => {});
    const commitSize = () => {
        if (!Commands.run('canvas.resize', parseInt(wInp.value), parseInt(hInp.value))) {
            wInp.value = String(App.state.width);
            hInp.value = String(App.state.height);
        }
    };
    wInp.addEventListener('change', commitSize);
    hInp.addEventListener('change', commitSize);
    App.els.cvW = wInp; App.els.cvH = hInp;
    cp.appendChild(UI.createRow(null, UI.createNode('div', {style:{display:'flex', gap:'5px'}}, wInp, UI.createNode('span',{},'x'), hInp)));
    
    // Fit Canvas Button
    const fit = cp.appendChild(UI.createNode('button', {
        className: 'btn',
        style: 'width:100%; margin-top:5px;',
        textContent: 'Fit to Layers'
    }));
    bindCommandButton(fit, 'canvas.fit');

    // Sidebar Buttons (Layer Actions)
    // Layer buttons (index.html) get their icons here
    const layerButtons: Array<[string, string]> = [['btn-merge-down', ICONS.mergeDown], ['btn-layer-up', ICONS.up], ['btn-layer-down', ICONS.down],
        ['btn-add-layer', ICONS.add], ['btn-dup-layer', ICONS.duplicate], ['btn-del-layer', ICONS.remove]];
    layerButtons.forEach(([id, src]) => { const b = document.getElementById(id)!; b.textContent = ''; b.appendChild(createIcon(src, 14, ICON_COLORS.active).node); });
    const layerCommands: Array<[string, string]> = [['btn-layer-up', 'layer.up'], ['btn-layer-down', 'layer.down'], ['btn-merge-down', 'layer.mergeDown'],
        ['btn-add-layer', 'layer.new'], ['btn-dup-layer', 'layer.duplicate'], ['btn-del-layer', 'layer.delete'], ['btn-open', 'file.open']];
    layerCommands.forEach(([el, id]) => bindCommandButton(document.getElementById(el)!, id));
    refreshCommandButtons();
    document.getElementById('file-upload')!.onchange = (e: Event) => App.actions.handleFiles((e.target as HTMLInputElement).files!);
}

// Overscroll: margins of half the visible workspace around the canvas, so any image edge can be scrolled
// to the workspace center (then scrollLeft/Top = canvas CSS position at the center, whatever the window size).
// Re-run when the workspace or its scrollbars change size.
function bindOverscroll() {
    const ws = App.els.workspace;
    const updateOverscroll = () => {
        App.els.canvas.parentElement!.style.margin = `${Math.round(ws.clientHeight / 2)}px ${Math.round(ws.clientWidth / 2)}px`;
    };
    updateOverscroll();
    new ResizeObserver(() => { updateOverscroll(); App.requestOverlay(); }).observe(ws);
    // The screen overlay maps document coords through the canvas position: follow every scroll (pan, wheel, bars)
    ws.addEventListener('scroll', () => App.requestOverlay(), { passive: true });
}

export const Shell: AppShell = {
    ui,
    build() {
        buildUI();
        bindEvents();
        bindOverscroll();
    },
    bindInput,
    input: { endGesture: () => endGesture() }
};

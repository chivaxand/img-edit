// Dialog rows built from ParamSpec lists (dlg.params): the usual UI builders, so the look is the same as hand-made
// rows. Every value row is bound to `values[key]`; `refresh()` re-reads the controls and re-evaluates `visibleIf`.
import { UI } from '~/ui/ui';
import { plot, type PaletteName } from '~/libs/plot';
import { random } from '~/libs/random';
import type { FilterDialog, ParamRows, ParamSpec } from '~/core/filter-registry';
import { coerceParam } from '~/core/filter-params';

interface Built {
    el: HTMLElement;
    /** Re-read the control from the values */
    sync: () => void;
}

export function buildParams<V>(root: HTMLElement, specs: ParamSpec<V>[], dlg: FilterDialog<V>): ParamRows {
    const values = dlg.values as any;
    const syncs: Array<() => void> = [];
    const visibility: Array<{ el: HTMLElement; shown: string; test: (v: V) => boolean }> = [];
    const rows: Record<string, HTMLElement> = {};

    const refreshVisibility = () => visibility.forEach(x => { x.el.style.display = x.test(dlg.values) ? x.shown : 'none'; });

    const changed = (spec: ParamSpec<V>, raw: any) => {
        if (!('key' in spec)) return;
        const value = coerceParam(spec, raw);
        values[spec.key] = value;
        if (spec.onChange) spec.onChange(value, dlg);
        refreshVisibility();
        if (spec.preview !== false) dlg.preview();
    };

    const build = (spec: ParamSpec<V>): Built => {
        switch (spec.type) {
            case 'range': {
                const live = !spec.heavy;
                const slider = UI.createSlider({
                    min: spec.min, max: spec.max, step: spec.step ?? null, value: values[spec.key],
                    formatter: spec.format ? (x: string | number) => spec.format!(Number(x)) : undefined,   // always a number (input events give strings)
                    onInput: live ? (v: string) => changed(spec, v) : undefined,
                    onChange: live ? undefined : (v: string) => changed(spec, v)
                });
                return { el: UI.createRow(spec.label, slider.container), sync: () => slider.setValue(values[spec.key]) };
            }
            case 'angle': {
                const live = !spec.heavy;
                const row = UI.createAngleRow({
                    label: spec.label, value: values[spec.key], min: spec.min, max: spec.max, step: spec.step, mode: spec.mode,
                    onInput: live ? (v: number) => changed(spec, v) : undefined,
                    onChange: live ? undefined : (v: number) => changed(spec, v)
                });
                return { el: row, sync: () => row.setValue(values[spec.key]) };
            }
            case 'number': {
                const input = UI.createInput('number', { value: values[spec.key], min: spec.min, max: spec.max, step: spec.step }, t => changed(spec, t.value));
                return { el: UI.createRow(spec.label, input), sync: () => { if (document.activeElement !== input) input.value = String(values[spec.key]); } };
            }
            case 'select': {
                const row = UI.createSelectRow({ label: spec.label, options: spec.options, value: values[spec.key], onChange: v => changed(spec, v) });
                const sel = row.querySelector('select') as HTMLSelectElement;
                return { el: row, sync: () => { sel.value = String(values[spec.key]); } };
            }
            case 'radio': {
                const row = UI.createRadioGroup({ label: spec.label, options: spec.options, value: values[spec.key], layout: spec.layout, onChange: v => changed(spec, v) });
                return { el: row, sync: () => row.querySelectorAll('input').forEach(r => { r.checked = r.value === String(values[spec.key]); }) };
            }
            case 'checkbox': {
                const row = UI.createCheckbox({ label: spec.label, value: !!values[spec.key], onChange: v => changed(spec, v) });
                const input = row.querySelector('input') as HTMLInputElement;
                return { el: row, sync: () => { input.checked = !!values[spec.key]; } };
            }
            case 'color': {
                const row = UI.createColorRow({ label: spec.label, value: values[spec.key], onChange: v => changed(spec, v) });
                const input = row.querySelector('input') as HTMLInputElement;
                const swatch = row.querySelector('.c-swatch') as HTMLElement;
                return { el: row, sync: () => { input.value = values[spec.key]; swatch.style.background = values[spec.key]; } };
            }
            case 'palette': {
                const row = UI.createPaletteSelectRow({ label: spec.label, value: values[spec.key], onChange: v => changed(spec, v) });
                const sel = row.querySelector('select') as HTMLSelectElement;
                const preview = row.querySelector('canvas') as HTMLCanvasElement;
                return { el: row, sync: () => { sel.value = values[spec.key]; plot.drawPalettePreview(preview, values[spec.key] as PaletteName); } };
            }
            case 'seed': {
                // A new seed each time the dialog opens (before the first preview); Apply records it, so replay is exact
                values[spec.key] = random.randomSeed();
                const input = UI.createInput('number', { value: values[spec.key], min: 0, step: 1, style: { width: '80px' } }, t => changed(spec, t.value));
                const rand = UI.createNode('button', { className: 'btn', textContent: 'Rand', style: 'margin:0; padding:4px 8px;',
                    on: { click: () => { const seed = random.randomSeed(); input.value = String(seed); changed(spec, seed); } } });
                return {
                    el: UI.createRow(spec.label, UI.createNode('div', { style: { display: 'flex', gap: '5px' } }, input, rand)),
                    sync: () => { if (document.activeElement !== input) input.value = String(values[spec.key]); }
                };
            }
            case 'group': {
                const children = spec.params.map(build);
                return { el: UI.createExpandableSection({ title: spec.label, initiallyExpanded: !spec.collapsed }, ...children.map(c => c.el)), sync: () => children.forEach(c => c.sync()) };
            }
            case 'section': {
                const children = spec.params.map(build);
                return { el: UI.createSection(spec.label, ...children.map(c => c.el)), sync: () => children.forEach(c => c.sync()) };
            }
            case 'heading': return { el: UI.createSubheading(spec.label, spec.color), sync: () => {} };
            case 'hint': return { el: UI.createHint(spec.label), sync: () => {} };
            case 'custom': return { el: spec.render(dlg), sync: () => {} };
        }
    };

    const register = (spec: ParamSpec<V>, built: Built) => {
        if ('key' in spec && spec.key) rows[spec.key] = built.el;
        if ('textColor' in spec && spec.textColor) built.el.style.color = spec.textColor;
        // Shown = the element's own inline display (a section is flex); an inline 'none' would hide it for good
        if (spec.visibleIf) visibility.push({ el: built.el, shown: built.el.style.display === 'none' ? '' : built.el.style.display, test: spec.visibleIf });
        if (spec.type === 'group' || spec.type === 'section') spec.params.forEach((child, i) => registerNested(child, built.el, i));
    };
    // Children of groups/sections were built inside; find their elements for keys, colours and visibility
    const registerNested = (spec: ParamSpec<V>, parent: HTMLElement, index: number) => {
        const container = parent.tagName === 'DETAILS' ? parent.lastElementChild! : parent;
        const offset = parent.tagName === 'DETAILS' ? 0 : 1;   // createSection puts its title first
        const el = container.children[index + offset] as HTMLElement | undefined;
        if (el) register(spec, { el, sync: () => {} });
    };

    specs.forEach(spec => {
        const built = build(spec);
        root.appendChild(built.el);
        syncs.push(built.sync);
        register(spec, built);
    });
    refreshVisibility();

    return {
        refresh() { syncs.forEach(s => s()); refreshVisibility(); },
        row: (key: string) => rows[key],
        setRange(key: string, bounds: { min?: number; max?: number; step?: number }) {
            const input = rows[key] && rows[key].querySelector('input[type=range], input[type=number]') as HTMLInputElement | null;
            if (!input) return;
            if (bounds.min !== undefined) input.min = String(bounds.min);
            if (bounds.max !== undefined) input.max = String(bounds.max);
            if (bounds.step !== undefined) input.step = String(bounds.step);
        }
    };
}

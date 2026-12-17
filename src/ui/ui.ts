import { plot, type PaletteName } from '~/libs/plot';
import { canvas as CanvasLib } from '~/libs/canvas';

export interface UIProps {
    id?: string;
    className?: string;
    style?: string | Partial<CSSStyleDeclaration>;
    on?: Record<string, EventListenerOrEventListenerObject>;
    classList?: string[];
    dataset?: Record<string, string>;
    textContent?: string;
    innerHTML?: string;
    value?: string | number;
    checked?: boolean;
    type?: string;
    placeholder?: string;
    title?: string;
    disabled?: boolean;
    [key: string]: any; // Fallback for other HTML attributes
}

// Strictly typed options interfaces for optimal compile-time safety and IDE autocompletion
interface UISliderOpts {
    min: number;
    max: number;
    value: number | string;
    step?: number | null;
    onInput?: (val: string) => void;
    onChange?: (val: string) => void;
    formatter?: (val: string | number) => string;
    label?: string | null;
    [k: string]: any;
}

interface UICheckboxOpts {
    label: string;
    value: boolean;
    onChange: (val: boolean) => void;
    props?: UIProps;
    [k: string]: any;
}

interface UISelectOption<T = any> {
    value: T;
    text: string;
}

interface UISelectOpts<T = any> {
    label: string | null;
    options: Array<string | number | UISelectOption<T>>;
    value: T;
    onChange: (val: string) => void;
    [k: string]: any;
}

interface UIPaletteSelectOpts {
    label: string | null;
    value: PaletteName;
    onChange: (val: PaletteName) => void;
    [k: string]: any;
}

interface UIAngleOpts {
    label: string | null;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    mode?: '360' | '180';
    onInput?: (val: number) => void;
    onChange?: (val: number) => void;
    style?: string | Partial<CSSStyleDeclaration>;
    [k: string]: any;
}

interface UIRadioOption<T = any> {
    value: T;
    label?: string;
    text?: string;
}

interface UIRadioOpts<T = any> {
    label: string | null;
    options: Array<string | number | UIRadioOption<T>>;
    value: T;
    name?: string;
    layout?: 'row' | 'column';
    onChange: (val: T) => void;
    [k: string]: any;
}

interface UIColorOpts {
    label: string | null;
    value: string;
    onChange: (val: string) => void;
    [k: string]: any;
}

export interface UIMultiSliderHandle {
    id: string;
    value: number | [number, number];
    color?: string;
    shape?: 'triangle' | 'left-half' | 'right-half';
    label?: string;
    splittable?: boolean;
}

export interface UIMultiSliderOpts {
    label: string | null;
    min: number;
    max: number;
    step?: number;
    precision?: number;
    handles: UIMultiSliderHandle[];
    background?: string | string[];
    onInput?: (values: Record<string, number | [number, number]>, handles: UIMultiSliderHandle[]) => void;
    onChange?: (values: Record<string, number | [number, number]>, handles: UIMultiSliderHandle[]) => void;
    [k: string]: any;
}

interface UIButtonOpts {
    label: string;
    onClick: (e: Event) => void;
    className?: string;
    style?: string | Partial<CSSStyleDeclaration>;
    [k: string]: any;
}

interface UICanvasOpts {
    width?: number;
    height?: number;
    source?: HTMLCanvasElement;
    maxW?: number;
    maxH?: number;
    bg?: 'grid' | string;
    on?: Record<string, EventListenerOrEventListenerObject>;
    style?: string | Partial<CSSStyleDeclaration>;
    [k: string]: any;
}

interface UILayoutOpts {
    style?: string | Partial<CSSStyleDeclaration>;
    className?: string;
    hidden?: boolean;
}

interface UIInterface {
    createNode<K extends keyof HTMLElementTagNameMap>(
        tag: K,
        props?: UIProps,
        ...children: Array<Node | string | number | boolean | null | undefined>
    ): HTMLElementTagNameMap[K];
    createNode(
        tag: string,
        props?: UIProps,
        ...children: Array<Node | string | number | boolean | null | undefined>
    ): HTMLElement;
    createRow(label: string | null, content: HTMLElement): HTMLElement;
    createInput(type: string, props: UIProps, onInput: (target: HTMLInputElement) => void): HTMLInputElement;
    createButton(opts: UIButtonOpts): HTMLButtonElement;
    createSlider(opts: UISliderOpts): { container: HTMLDivElement; input: HTMLInputElement; setValue: (v: number | string) => void };
    createSliderRow(opts: UISliderOpts): HTMLElement;
    createAngleRow(opts: UIAngleOpts): HTMLElement & { setValue: (v: number) => void };
    createCheckbox(opts: UICheckboxOpts): HTMLLabelElement;
    createHint(text: string, props?: UIProps): HTMLElement;
    createSelectRow<T = any>(opts: UISelectOpts<T>): HTMLElement;
    createPaletteSelectRow(opts: UIPaletteSelectOpts): HTMLElement;
    createRadioGroup<T = any>(opts: UIRadioOpts<T>): HTMLElement;
    createColorRow(opts: UIColorOpts): HTMLElement;
    createMultiSlider(opts: UIMultiSliderOpts): HTMLElement;
    createCanvas(opts?: UICanvasOpts): { element: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null };
    toggle(element: HTMLElement, isVisible: boolean, displayMode?: string): void;
    createSection(title: string, ...children: any[]): HTMLElement;
    createSubheading(text: string, color?: string): HTMLElement;
    createExpandableSection(opts: { title: string; initiallyExpanded?: boolean; style?: string | Partial<CSSStyleDeclaration> }, ...children: any[]): HTMLElement;
    createGrid(cols: number, children: any[], opts?: UILayoutOpts): HTMLElement;
    createStack(orientation: 'horizontal' | 'vertical', children: any[], opts?: UILayoutOpts): HTMLElement;
    createSplitRow(leftContent: HTMLElement, rightContent: HTMLElement, opts?: UILayoutOpts): HTMLElement;
}

export const UI: UIInterface = {
    createNode(tag: string, props: UIProps = {}, ...children: any[]): any {
        const el = document.createElement(tag);
        Object.keys(props || {}).forEach(key => {
            const val = (props as any)[key];
            if (key === 'on') { 
                Object.keys(val || {}).forEach(e => {
                    el.addEventListener(e, val[e]);
                });
            }
            else if (key === 'style') {
                if (typeof val === 'string') el.style.cssText = val;
                else Object.assign(el.style, val);
            }
            else if (key === 'classList') { (val as string[]).forEach(c => el.classList.add(c)); }
            else if (key === 'dataset') { Object.assign(el.dataset, val); }
            else if (key in el) { (el as any)[key] = val;  }
            else { el.setAttribute(key, String(val)); }
        });
        children.forEach(c => c && el.appendChild(c instanceof Node ? c : document.createTextNode(String(c))));
        return el;
    },
    
    createRow(label: string | null, content: HTMLElement): HTMLElement {
        return UI.createNode('div', { className: 'ui-row' }, 
            label ? UI.createNode('label', {}, label) : null, 
            content
        );
    },
    
    createInput(type: string, props: UIProps, onInput: (target: HTMLInputElement) => void): HTMLInputElement {
        const className = type === 'checkbox' ? 'ui-checkbox' : type === 'radio' ? 'ui-radio' : type === 'range' ? 'ui-range' : type === 'color' ? 'ui-color' : 'ui-input';
        const combinedClass = props.className ? `${className} ${props.className}` : className;
        return UI.createNode('input', { type, ...props, className: combinedClass, on: { [type === 'checkbox' || type === 'radio' ? 'change' : 'input']: (e: Event) => onInput(e.target as HTMLInputElement) } });
    },
    
    createButton(opts: UIButtonOpts): HTMLButtonElement {
        const { label, onClick, className = 'btn', style, ...rest } = opts;
        return this.createNode('button', { className, style, on: { click: onClick as EventListener }, ...rest }, label);
    },
    
    createSlider({ min, max, value, step = null, onInput, onChange, formatter }: UISliderOpts): { container: HTMLDivElement; input: HTMLInputElement; setValue: (v: number | string) => void } {
        const s = step !== null ? step : (Number(max) <= 1 ? 0.01 : 1);
        const formatValue = (v: any) => formatter ? formatter(v) : String(v);
        const disp = UI.createNode('span', { style: { width:'55px', textAlign:'right', fontSize:'10px', fontFamily:'monospace' } }, formatValue(value));
        const inp = UI.createNode('input', { 
            type: 'range', className: 'ui-range', min, max, step: s, value: value, 
            on: { 
                input: (e: Event) => { 
                    const target = e.target as HTMLInputElement;
                    disp.textContent = formatValue(target.value); 
                    if(onInput) onInput(target.value); 
                },
                change: (e: Event) => { 
                    const target = e.target as HTMLInputElement;
                    if(onChange) onChange(target.value); 
                } 
            }
        });
        return { 
            container: UI.createNode('div', { style:{display:'flex', width:'100%', alignItems:'center'} }, inp, disp), 
            input: inp,
            // Update from code (no input/change events): value and the number display
            // (the number shows the value itself even if it falls between slider steps)
            setValue: (v: number | string) => { inp.value = String(v); disp.textContent = formatValue(v); }
        };
    },

    // --- High-Level UI Helpers ---

    createSliderRow(opts: UISliderOpts): HTMLElement {
        return this.createRow(opts.label || null, this.createSlider(opts).container);
    },

    createAngleRow(opts: UIAngleOpts): HTMLElement & { setValue: (v: number) => void } {
        const min = opts.min ?? 0;
        const max = opts.max ?? 360;
        const step = opts.step ?? 1;
        const mode = opts.mode ?? '360';
        let currentVal = opts.value;
        const slider = this.createSlider({
            min, max, step, value: currentVal,
            onInput: (v: string) => {
                currentVal = parseFloat(v);
                draw();
                if (opts.onInput) opts.onInput(currentVal);
            },
            onChange: (v: string) => {
                currentVal = parseFloat(v);
                draw();
                if (opts.onChange) opts.onChange(currentVal);
            }
        });
        const cvs = this.createNode('canvas', { width: 24, height: 24, style: 'margin-left: 8px; cursor: ew-resize; border-radius: 50%; background: #222; border: 1px solid #555; flex-shrink: 0;' }) as HTMLCanvasElement;
        const ctx = cvs.getContext('2d');
        const draw = () => {
            if (!ctx) return;
            ctx.clearRect(0, 0, 24, 24);
            ctx.beginPath();
            ctx.arc(12, 12, 10, 0, 2 * Math.PI);
            ctx.strokeStyle = '#555';
            ctx.lineWidth = 1;
            ctx.stroke();
            const rad = currentVal * Math.PI / 180;
            const dx = Math.cos(rad) * 10;
            const dy = Math.sin(rad) * 10;
            ctx.beginPath();
            if (mode === '180') {
                ctx.moveTo(12 - dx, 12 - dy);
            } else {
                ctx.moveTo(12, 12);
            }
            ctx.lineTo(12 + dx, 12 + dy);
            ctx.strokeStyle = '#0f0';
            ctx.lineWidth = 2;
            ctx.stroke();
        };
        draw();
        let isDragging = false;
        let startX = 0, startY = 0, startVal = 0;
        const onMove = (e: MouseEvent) => {
            if (!isDragging) return;
            const dx = e.clientX - startX;
            const dy = startY - e.clientY; 
            let delta = (dx + dy) * 0.5;
            let newVal = startVal + delta;
            if (newVal > max) newVal = max;
            if (newVal < min) newVal = min;
            newVal = Math.round(newVal / step) * step;
            if (newVal !== currentVal) {
                currentVal = newVal;
                slider.input.value = String(currentVal);
                slider.input.dispatchEvent(new Event('input'));
            }
        };
        const onUp = () => {
            if (isDragging) {
                isDragging = false;
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                if (opts.onChange) opts.onChange(currentVal);
            }
        };
        cvs.addEventListener('mousedown', (e) => {
            isDragging = true;
            startX = e.clientX;
            startY = e.clientY;
            startVal = currentVal;
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
            e.preventDefault();
        });
        const row = this.createRow(opts.label || null, this.createNode('div', { style: 'display: flex; align-items: center; width: 100%;' }, slider.container, cvs)) as HTMLElement & { setValue: (v: number) => void };
        if (opts.style) {
            if (typeof opts.style === 'string') row.style.cssText = opts.style;
            else Object.assign(row.style, opts.style);
        }
        // Update from code (no input/change events): value, number display and dial
        row.setValue = (v: number) => { currentVal = v; slider.setValue(v); draw(); };
        return row;
    },
    
    createCheckbox({ label, value, onChange, props = {} }: UICheckboxOpts): HTMLLabelElement {
        const input = this.createInput('checkbox', { checked: value, ...props }, t => onChange(t.checked));
        return this.createNode('label', { className: 'ui-checkbox-label' },
            input,
            this.createNode('span', {}, label)
        );
    },

    createHint(text: string, props: UIProps = {}): HTMLElement {
        const defaultStyle: Partial<CSSStyleDeclaration> = { fontSize: '11px', color: '#aaa', marginBottom: '10px', lineHeight: '1.4' };
        const userStyle = props.style;
        const style = typeof userStyle === 'string' ? userStyle : { ...defaultStyle, ...userStyle };
        return this.createNode('div', { className: 'popup-hint', innerHTML: text, ...props, style });
    },
    
    createSelectRow<T = any>({ label, options, value, onChange }: UISelectOpts<T>): HTMLElement {
        const sel = this.createNode('select', { className: 'ui-select', on: { change: (e: Event) => onChange((e.target as HTMLSelectElement).value) } });
        options.forEach((o: any) => {
            const isObj = o && typeof o === 'object';
            const v = isObj ? o.value : o;
            const t = isObj ? o.text : o; 
            sel.appendChild(this.createNode('option', { value: String(v), textContent: String(t), selected: String(v) === String(value) }));
        });
        return this.createRow(label, sel);
    },

    createPaletteSelectRow({ label, value, onChange }: UIPaletteSelectOpts): HTMLElement {
        const sel = this.createNode('select', {
            className: 'ui-select',
            on: { change: (e: Event) => {
                const val = (e.target as HTMLSelectElement).value as PaletteName;
                plot.drawPalettePreview(canvas, val);
                onChange(val);
            }}
        });
        Object.keys(plot.palettes).forEach(p => {
            sel.appendChild(this.createNode('option', { value: p, textContent: p.charAt(0).toUpperCase() + p.slice(1), selected: p === value }));
        });
        const canvas = this.createNode('canvas', {
            width: 80, height: 18,
            style: 'border: 1px solid #555; border-radius: 2px; margin-left: 8px; flex-shrink: 0;'
        });
        plot.drawPalettePreview(canvas, value);
        return this.createRow(label, this.createNode('div', { style: 'display: flex; align-items: center; width: 100%;' }, sel, canvas));
    },
    
    createRadioGroup<T = any>({ label, options, value, name, layout = 'column', onChange }: UIRadioOpts<T>): HTMLElement {
        const uniqueName = name || ('radio_' + Math.random().toString(36).substr(2, 9));
        const groupContainer = UI.createNode('div', {
            style: layout === 'row' ? 'display:flex; gap:10px; flex-wrap:wrap; flex:1;' : 'display:flex; flex-direction:column; gap:0px; flex:1;'
        });
        options.forEach((opt: any) => {
            const isObj = opt && typeof opt === 'object';
            const val = isObj ? opt.value : opt;
            const text = isObj ? (opt.label || opt.text) : opt;
            const radio = UI.createInput('radio', { name: uniqueName, value: String(val), checked: val === value }, (t) => { if(t.checked) onChange(val); });
            const lbl = UI.createNode('span', {}, String(text));
            const wrapper = UI.createNode('label', { className: 'ui-radio-label' }, radio, lbl);
            groupContainer.appendChild(wrapper);
        });
        const row = UI.createRow(label, groupContainer);
        if (layout === 'column') {
            row.style.alignItems = 'flex-start';
        }
        return row;
    },
    
    createColorRow({ label, value, onChange }: UIColorOpts): HTMLElement {
        const swatch = this.createNode('div', { className:'c-swatch', style:`background:${value}; width:100%; height:25px; border:1px solid #555;` });
        const box = this.createNode('div', { className:'color-box', style:'width:100%; margin:0;' }, 
            swatch,
            this.createInput('color', { value: value }, t => {
                swatch.style.background = t.value;
                onChange(t.value);
            })
        );
        return this.createRow(label, box);
    },

    createMultiSlider(opts: UIMultiSliderOpts): HTMLElement {
        const min = opts.min;
        const max = opts.max;
        const step = opts.step ?? 1;
        const bg = opts.background ?? ['#000', '#fff'];
        const getPrecision = (s: number) => {
            if (Math.floor(s) === s) return 0;
            const str = s.toString();
            const dot = str.indexOf('.');
            return dot === -1 ? 0 : str.length - dot - 1;
        };
        const precision = opts.precision !== undefined ? opts.precision : getPrecision(step);
        const handles: UIMultiSliderHandle[] = [];
        opts.handles.forEach(h => {
            const isSplittable = h.splittable || Array.isArray(h.value);
            if (isSplittable) {
                if (Array.isArray(h.value)) {
                    const valMin = h.value[0];
                    const valMax = h.value[1];
                    const leftHalf: UIMultiSliderHandle = { id: `${h.id}_left`, value: valMin, color: h.color, shape: 'left-half', label: h.label ? `${h.label} Min` : 'Min', splittable: true };
                    const rightHalf: UIMultiSliderHandle = { id: `${h.id}_right`, value: valMax, color: h.color, shape: 'right-half', label: h.label ? `${h.label} Max` : 'Max', splittable: true };
                    (leftHalf as any).originalId = h.id;
                    (leftHalf as any).originalLabel = h.label;
                    (leftHalf as any).originalSplittable = true;
                    (rightHalf as any).originalId = h.id;
                    (rightHalf as any).originalLabel = h.label;
                    (rightHalf as any).originalSplittable = true;
                    handles.push(leftHalf, rightHalf);
                } else {
                    const unified: UIMultiSliderHandle = { id: h.id, value: h.value as number, color: h.color, shape: 'triangle', label: h.label, splittable: true };
                    (unified as any).originalId = h.id;
                    (unified as any).originalLabel = h.label;
                    (unified as any).originalSplittable = true;
                    handles.push(unified);
                }
            } else {
                const standard: UIMultiSliderHandle = { id: h.id, value: h.value as number, color: h.color, shape: h.shape || 'triangle', label: h.label, splittable: false };
                (standard as any).originalId = h.id;
                (standard as any).originalLabel = h.label;
                (standard as any).originalSplittable = false;
                handles.push(standard);
            }
        });
        const getStructuredValues = () => {
            const result: Record<string, number | [number, number]> = {};
            opts.handles.forEach(origH => {
                const id = origH.id;
                const isSplittable = origH.splittable || Array.isArray(origH.value);
                if (isSplittable) {
                    const left = handles.find(h => (h as any).originalId === id && h.shape === 'left-half');
                    const right = handles.find(h => (h as any).originalId === id && h.shape === 'right-half');
                    if (left && right) {
                        result[id] = [left.value as number, right.value as number];
                    } else {
                        const unified = handles.find(h => h.id === id || (h as any).originalId === id);
                        const val = unified ? (unified.value as number) : (Array.isArray(origH.value) ? origH.value[0] : origH.value as number);
                        result[id] = [val, val];
                    }
                } else {
                    const h = handles.find(h => h.id === id);
                    result[id] = h ? (h.value as number) : (origH.value as number);
                }
            });
            return result;
        };
        const container = UI.createNode('div', { style: 'display: flex; flex-direction: column; width: 100%; gap: 0px; margin-bottom: 8px;' });
        const trackWrapper = UI.createNode('div', { style: 'display: flex; align-items: center; gap: 5px; position: relative; width: 100%;' });
        const canvasHeight = 26;
        const cvs = UI.createNode('canvas', { style: 'cursor: pointer; display: block; width: 100%; height: 26px; border-radius: 2px;' }) as HTMLCanvasElement;
        const ctx = cvs.getContext('2d')!;
        const padding = 8;
        let currentLayoutWidth = 240;
        const valToX = (val: number) => {
            const ratio = (val - min) / (max - min);
            return padding + ratio * (currentLayoutWidth - 2 * padding);
        };
        const xToVal = (x: number) => {
            const ratio = (x - padding) / (currentLayoutWidth - 2 * padding);
            let val = min + ratio * (max - min);
            val = Math.max(min, Math.min(max, val));
            return parseFloat((Math.round(val / step) * step).toFixed(precision));
        };
        const checkAndMergeHandles = () => {
            let mergedAny = false;
            for (let i = 0; i < handles.length; i++) {
                const h1 = handles[i];
                if (h1.shape === 'left-half') {
                    const origId = (h1 as any).originalId;
                    if (!origId) continue;
                    const rightIdx = handles.findIndex(h => h.shape === 'right-half' && (h as any).originalId === origId);
                    if (rightIdx !== -1) {
                        const h2 = handles[rightIdx];
                        if (h1.value === h2.value) {
                            const mergedHandle: UIMultiSliderHandle = { id: origId, value: h1.value, color: h1.color, shape: 'triangle', label: (h1 as any).originalLabel, splittable: (h1 as any).originalSplittable };
                            (mergedHandle as any).originalId = origId;
                            (mergedHandle as any).originalLabel = (h1 as any).originalLabel;
                            (mergedHandle as any).originalSplittable = (h1 as any).originalSplittable;
                            const idx1 = i;
                            const idx2 = rightIdx;
                            if (idx1 < idx2) {
                                handles.splice(idx2, 1); handles.splice(idx1, 1, mergedHandle);
                            } else {
                                handles.splice(idx1, 1); handles.splice(idx2, 1, mergedHandle);
                            }
                            if (activeHandle?.id === h1.id || activeHandle?.id === h2.id) {
                                activeHandle = mergedHandle;
                            }
                            mergedAny = true;
                            break;
                        }
                    }
                }
            }
            if (mergedAny) {
                rebuildInputs();
                if (opts.onInput) opts.onInput(getStructuredValues(), handles);
            }
        };
        const draw = () => {
            ctx.clearRect(0, 0, currentLayoutWidth, canvasHeight);
            CanvasLib.drawSliderTrack(ctx, padding, 2, currentLayoutWidth - 2 * padding, 10, bg);
            ctx.strokeStyle = '#444';
            ctx.lineWidth = 1;
            ctx.strokeRect(padding, 2, currentLayoutWidth - 2 * padding, 10);
            handles.forEach(h => {
                const x = valToX(h.value as number);
                const fillColor = h.color ?? '#ccc';
                const strokeColor = activeHandle?.id === h.id ? '#0f0' : '#333';
                CanvasLib.drawHandle(ctx, x, 12, 12, 12, h.shape || 'triangle', fillColor, strokeColor);
            });
        };
        const inputsRow = UI.createNode('div', { style: 'display: flex; gap: 5px; width: 100%; flex-wrap: wrap;' });
        const rebuildInputs = () => {
            inputsRow.innerHTML = '';
            handles.forEach(h => {
                const colorMarker = UI.createNode('div', { style: `width: 8px; height: 8px; border-radius: 50%; background: ${h.color ?? '#ccc'}; margin-right: 4px; display: inline-block;` });
                const wrapper = UI.createNode('div', { style: 'display: flex; align-items: center; background: #2d2d2d; padding: 2px 6px; border-radius: 3px; flex: 1; min-width: 70px;' });
                const labelText = h.label ? `${h.label}: ` : '';
                const labelSpan = labelText ? UI.createNode('span', { textContent: labelText, style: 'font-size: 10px; color: #888; margin-right: 4px; white-space: nowrap;' }) : null;
                const numInput = UI.createInput('number', {
                    value: (h.value as number).toFixed(precision),  min: min, max: max, step: step,
                    style: 'background: transparent; border: none; color: #fff; width: 100%; font-size: 11px; outline: none; padding: 0;'
                }, (target) => {
                    let val = parseFloat(target.value);
                    if (isNaN(val)) val = min;
                    val = Math.max(min, Math.min(max, val));
                    h.value = parseFloat(val.toFixed(precision));
                    checkAndMergeHandles();
                    draw();
                    if (opts.onInput) opts.onInput(getStructuredValues(), handles);
                });
                (h as any).textInputElement = numInput;
                wrapper.appendChild(colorMarker);
                if (labelSpan) wrapper.appendChild(labelSpan);
                wrapper.appendChild(numInput);
                inputsRow.appendChild(wrapper);
            });
        };
        let activeHandle: UIMultiSliderHandle | null = null;
        let isDragging = false;
        const handleMouseDown = (e: MouseEvent) => {
            const rect = cvs.getBoundingClientRect();
            const clickX = ((e.clientX - rect.left) / rect.width) * currentLayoutWidth;
            let closest: UIMultiSliderHandle | null = null;
            let minDist = Infinity;
            for (const h of handles) {
                const hX = valToX(h.value as number);
                const dist = Math.abs(clickX - hX);
                if (dist < minDist) {
                    minDist = dist;
                    closest = h;
                }
            }
            if (e.altKey && closest && closest.shape === 'triangle' && closest.splittable) {
                const c = closest;
                const leftHalf: UIMultiSliderHandle = { id: `${c.id}_left`, value: c.value, color: c.color, shape: 'left-half', label: c.label ? `${c.label} Min` : 'Min', splittable: c.splittable };
                const rightHalf: UIMultiSliderHandle = { id: `${c.id}_right`, value: c.value, color: c.color, shape: 'right-half', label: c.label ? `${c.label} Max` : 'Max', splittable: c.splittable };
                (leftHalf as any).originalId = c.id;
                (leftHalf as any).originalLabel = c.label;
                (leftHalf as any).originalSplittable = c.splittable;
                (rightHalf as any).originalId = c.id;
                (rightHalf as any).originalLabel = c.label;
                (rightHalf as any).originalSplittable = c.splittable;
                const idx = handles.indexOf(c);
                if (idx !== -1) {
                    handles.splice(idx, 1, leftHalf, rightHalf);
                    const handleX = valToX(c.value as number);
                    if (clickX >= handleX) {
                        closest = rightHalf;
                    } else {
                        closest = leftHalf;
                    }
                    rebuildInputs();
                    if (opts.onInput) opts.onInput(getStructuredValues(), handles);
                }
            }
            if (closest && minDist < 15) {
                activeHandle = closest;
                isDragging = true;
                const handleX = valToX(activeHandle.value as number);
                const clickOffset = clickX - handleX;
                draw();
                const onMouseMove = (moveEvent: MouseEvent) => {
                    if (!isDragging || !activeHandle) return;
                    const moveRect = cvs.getBoundingClientRect();
                    const moveX = ((moveEvent.clientX - moveRect.left) / moveRect.width) * currentLayoutWidth;
                    activeHandle.value = xToVal(moveX - clickOffset);
                    if ((activeHandle as any).textInputElement) {
                        (activeHandle as any).textInputElement.value = (activeHandle.value as number).toFixed(precision);
                    }
                    draw();
                    if (opts.onInput) opts.onInput(getStructuredValues(), handles);
                };
                const onMouseUp = () => {
                    isDragging = false;
                    checkAndMergeHandles();
                    draw();
                    if (opts.onChange) opts.onChange(getStructuredValues(), handles);
                    window.removeEventListener('mousemove', onMouseMove);
                    window.removeEventListener('mouseup', onMouseUp);
                };
                window.addEventListener('mousemove', onMouseMove);
                window.addEventListener('mouseup', onMouseUp);
            }
        };
        cvs.addEventListener('mousedown', handleMouseDown);
        rebuildInputs();
        trackWrapper.appendChild(cvs);
        CanvasLib.setupDynamicResolution(cvs, (w, h, dpr) => {
            currentLayoutWidth = w;
            draw();
        }, canvasHeight);
        if (opts.label) {
            container.appendChild(UI.createRow(opts.label, trackWrapper));
        } else {
            container.appendChild(trackWrapper);
        }
        container.appendChild(inputsRow);
        return container;
    },
    
    createCanvas(opts: UICanvasOpts = {}): { element: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
        const { width, height, source, maxW=300, maxH=200, bg, on, ...props } = opts;
        let w = width, h = height;
        if (source && (!w || !h)) {
            const scale = Math.min(maxW / source.width, maxH / source.height);
            w = Math.round(source.width * scale);
            h = Math.round(source.height * scale);
        }
        const style: Partial<CSSStyleDeclaration> = {};
        if (typeof props.style === 'string') {
            props.style.split(';').forEach((r: string) => {
                const [k,v] = r.split(':');
                if(k&&v) (style as any)[k.trim()] = v.trim();
            });
        } else if (props.style && typeof props.style === 'object') {
            Object.assign(style, props.style);
        }
        if (bg === 'grid') {
            style.backgroundImage = 'linear-gradient(45deg, #333 25%, transparent 25%), linear-gradient(-45deg, #333 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #333 75%), linear-gradient(-45deg, transparent 75%, #333 75%)';
            style.backgroundSize = '10px 10px';
        } else if (bg) {
            style.background = bg;
        }
        const cvs = this.createNode('canvas', { className: 'popup-preview', width: w||300, height: h||150, style, ...props });
        if (on) {
            Object.keys(on).forEach(e => {
                cvs.addEventListener(e, (on as any)[e] as EventListener);
            });
        }
        const ctx = cvs.getContext('2d');
        if (source && ctx) ctx.drawImage(source, 0, 0, cvs.width, cvs.height);
        return { element: cvs, ctx };
    },

    toggle(element: HTMLElement, isVisible: boolean, displayMode: string = 'flex'): void {
        element.style.display = isVisible ? displayMode : 'none';
    },

    createSection(title: string, ...children: any[]): HTMLElement {
        return this.createNode('div', { style: { display: 'flex', flexDirection: 'column', gap: '5px', border: '1px solid #444', padding: '10px', borderRadius: '4px', margin: '10px 0px' } },
            this.createNode('div', { style: { fontWeight: 'bold', fontSize: '12px', color: '#aaa', marginBottom: '5px' } }, title),
            ...children
        );
    },

    createSubheading(text: string, color: string = '#eee'): HTMLElement {
        return this.createNode('div', { style: { fontWeight: 'bold', color: color, fontSize: '12px',  marginTop: '10px', marginBottom: '10px' } }, text);
    },

    createExpandableSection(opts: { title: string; initiallyExpanded?: boolean; style?: string | Partial<CSSStyleDeclaration> }, ...children: any[]): HTMLElement {
        const details = this.createNode('details', { style: { border: '1px solid #444', borderRadius: '4px', backgroundColor: '#1c1c1c', marginBottom: '10px', padding: '5px' } }) as HTMLDetailsElement;
        if (opts.initiallyExpanded) { details.open = true; }
        const summary = this.createNode('summary', { textContent: opts.title, style: { fontWeight: 'bold', fontSize: '12px', color: '#aaa', cursor: 'pointer', padding: '5px 8px', outline: 'none', userSelect: 'none' } });
        const contentContainer = this.createNode('div', { style: { padding: '8px 5px 5px 5px', display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid #333', marginTop: '5px' } });
        children.forEach(c => { if (c) { contentContainer.appendChild(c instanceof Node ? c : document.createTextNode(String(c))); } });
        details.appendChild(summary);
        details.appendChild(contentContainer);
        if (opts.style) {
            if (typeof opts.style === 'string') {
                details.style.cssText += opts.style;
            } else {
                Object.assign(details.style, opts.style);
            }
        }
        return details;
    },

    createGrid(cols: number, children: any[], opts?: UILayoutOpts): HTMLElement {
        const grid = this.createNode('div', { style: { display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: '8px', width: '100%', marginBottom: '8px' } });
        children.forEach(c => { if (c) grid.appendChild(c instanceof Node ? c : document.createTextNode(String(c))); });
        if (opts) {
            if (opts.style) {
                if (typeof opts.style === 'string') grid.style.cssText += opts.style;
                else Object.assign(grid.style, opts.style);
            }
            if (opts.className) grid.classList.add(opts.className);
            if (opts.hidden === true) grid.style.display = 'none';
        }
        return grid;
    },

    createStack(orientation: 'horizontal' | 'vertical', children: any[], opts?: UILayoutOpts): HTMLElement {
        const isRow = orientation === 'horizontal';
        const stack = this.createNode('div', { style: { display: 'flex', flexDirection: isRow ? 'row' : 'column', alignItems: isRow ? 'center' : 'stretch', justifyContent: isRow ? 'flex-start' : 'initial', gap: '0px', width: '100%', marginBottom: '8px' } });
        children.forEach(c => { if (c) stack.appendChild(c instanceof Node ? c : document.createTextNode(String(c))); });
        if (opts) {
            if (opts.style) {
                if (typeof opts.style === 'string') stack.style.cssText += opts.style;
                else Object.assign(stack.style, opts.style);
            }
            if (opts.className) stack.classList.add(opts.className);
            if (opts.hidden === true) stack.style.display = 'none';
        }
        return stack;
    },

    createSplitRow(leftContent: HTMLElement, rightContent: HTMLElement, opts?: UILayoutOpts): HTMLElement {
        const row = this.createNode('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', width: '100%', marginBottom: '8px' } }, leftContent, rightContent);
        if (opts) {
            if (opts.style) {
                if (typeof opts.style === 'string') row.style.cssText += opts.style;
                else Object.assign(row.style, opts.style);
            }
            if (opts.className) row.classList.add(opts.className);
            if (opts.hidden === true) row.style.display = 'none';
        }
        return row;
    }
};

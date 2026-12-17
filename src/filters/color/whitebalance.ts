import { App } from '~/app';
import { Filters, type FilterDialog } from '~/core/filter-registry';
import { UI } from '~/ui/ui';
import { Lib } from '~/libs/index';

interface WhiteBalanceValues { color: string; temp: number; tint: number; manR: number; manG: number; manB: number; preserveLuma: boolean }

Filters.register('whitebalance', {
    name: 'White Balance / Color Correction',
    mode: 'pixel',
    menu: {
        path: 'Color',
        label: 'White Balance...',
        order: 101
    },

    defaults: { color: '#ffffff', temp: 0, tint: 0, manR: 0, manG: 0, manB: 0, preserveLuma: false },

    ui(root: HTMLElement, dlg: FilterDialog<WhiteBalanceValues>) {
        // Thumbnail with eye dropper
        const { element: cvs, ctx } = UI.createCanvas({
            source: dlg.layer.canvas,
            on: { click: (e: Event) => pickThumb(e as MouseEvent) }
        });
        root.appendChild(UI.createNode('div', {className:'popup-hint'}, 'Pick a neutral color to auto-correct, or use sliders below.'));
        root.appendChild(cvs);

        // Current reference display
        const swatch = UI.createNode('div', { className:'c-swatch', style:`background:${dlg.values.color}; display:inline-block; position:static; width:20px; height:20px; border:1px solid #555; vertical-align:middle;` });
        const valLabel = UI.createNode('span', { style:'margin-left:10px; font-family:monospace; color:#fff;' }, 'Reference');
        let label = 'Reference';
        const show = (hex: string, text: string) => { swatch.style.background = hex; valLabel.textContent = text; };
        const usePixel = (p: ArrayLike<number>) => {
            const hex = App.utils.rgbToHex(p[0], p[1], p[2]);
            label = `R${p[0]} G${p[1]} B${p[2]}`;
            show(hex, label);
            dlg.set({ color: hex });
        };
        // The thumbnail can be shown smaller than its pixels (narrow dialog): map the click by the shown size
        const pickThumb = (e: MouseEvent) => {
            if (!ctx) return;
            const r = cvs.getBoundingClientRect();
            const x = Math.min(cvs.width - 1, Math.floor((e.clientX - r.left) * cvs.width / r.width));
            const y = Math.min(cvs.height - 1, Math.floor((e.clientY - r.top) * cvs.height / r.height));
            usePixel(ctx.getImageData(x, y, 1, 1).data);
        };
        // Or a click on the main image (full resolution): hovering shows the color under the pointer first
        const pickOnImage = UI.createButton({ label: 'Pick on image', onClick: async () => {
            dlg.canvasPointer({ move: p => { if (p.color) show(App.utils.rgbToHex(p.color[0], p.color[1], p.color[2]), `R${p.color[0]} G${p.color[1]} B${p.color[2]}`); } });
            const pt = await dlg.pickPoint();
            dlg.canvasPointer(null);
            if (pt && pt.color) usePixel(pt.color);
            else show(dlg.values.color, label);
        } });
        root.appendChild(UI.createRow('Picker', UI.createNode('div', { style: 'display:flex; align-items:center; gap:10px; width:100%;' },
            UI.createNode('div', {}, swatch, valLabel), pickOnImage)));

        dlg.params(root, [
            { type: 'heading', label: 'Global Temperature' },
            { key: 'temp', type: 'range', label: 'Temp', min: -100, max: 100 },
            { key: 'tint', type: 'range', label: 'Tint', min: -100, max: 100 },
            { type: 'heading', label: 'Manual Channels' },
            { key: 'manR', type: 'range', label: 'Red', min: -100, max: 100, textColor: '#ff8888' },
            { key: 'manG', type: 'range', label: 'Green', min: -100, max: 100, textColor: '#88ff88' },
            { key: 'manB', type: 'range', label: 'Blue', min: -100, max: 100, textColor: '#8888ff' },
            { key: 'preserveLuma', type: 'checkbox', label: 'Preserve Luminosity' }
        ]);
    },
    
    process(data: Uint8ClampedArray, w: number, h: number, { color, temp, tint, manR, manG, manB, preserveLuma }: any) {
        const rgb = App.utils.hexToRgb(color)!;
        
        // Calculate Base Multipliers (Picker)
        // Goal: Bring the picked color to Neutral White (255, 255, 255)
        const sr = Math.max(rgb.r, 1);
        const sg = Math.max(rgb.g, 1);
        const sb = Math.max(rgb.b, 1);
        
        // Using 255 as target essentially "Exposes to the right" based on the picked pixel
        let gr = 255 / sr;
        let gg = 255 / sg;
        let gb = 255 / sb;
        
        // Apply Temp / Tint
        // Temp: +Warm (Boost R, Cut B)
        const t = temp / 100;
        const tn = tint / 100;

        gr *= Math.pow(1.2, t);
        gb *= Math.pow(1.2, -t);
        gg *= Math.pow(1.2, -tn); // Tint: Green vs Magenta

        // Apply Manual Channel Gains
        // Mapping: -100 -> 0.5x, 0 -> 1x, 100 -> 2x
        const getManMult = (v: number) => v >= 0 ? (1 + v/100) : (1 / (1 + Math.abs(v)/100));
        gr *= getManMult(manR);
        gg *= getManMult(manG);
        gb *= getManMult(manB);

        // Normalize Gains for "Default" Exposure behavior
        if (!preserveLuma) {
            const lumaSrc = sr*0.299 + sg*0.587 + sb*0.114;
            const lumaDst = (sr*gr)*0.299 + (sg*gg)*0.587 + (sb*gb)*0.114;
            const norm = lumaDst > 0 ? (lumaSrc / lumaDst) : 1;
            gr *= norm;
            gg *= norm;
            gb *= norm;
        }

        // Apply to Pixels
        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i+1];
            const b = data[i+2];

            let nr = r * gr;
            let ng = g * gg;
            let nb = b * gb;

            if (preserveLuma) {
                const lo = r*0.299 + g*0.587 + b*0.114;
                const ln = nr*0.299 + ng*0.587 + nb*0.114;
                
                if (ln > 0.1) {
                    const scale = lo / ln;
                    nr *= scale;
                    ng *= scale;
                    nb *= scale;
                }
            }

            data[i]   = Math.min(255, nr);
            data[i+1] = Math.min(255, ng);
            data[i+2] = Math.min(255, nb);
        }
    }
});

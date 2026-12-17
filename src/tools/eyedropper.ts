import { App } from '~/app';
import { UI } from '~/ui/ui';

export const EyedropperTool = {
    id: 'eyedropper' as const,
    icon: 'b; m:-8.84,8.84; l:-4.81,7.21,2.97,-0.57,0.57,-2.97,-7.21,4.81; z; S; b; m:-0.64,-4.17; l:0.85,-5.66,5.66,-0.85,4.17,0.64; z; F; S; b; m:1.56,-4.95; l:4.38,-7.78; q:6.79,-10.18,8.49,-8.49; q:10.18,-6.79,7.78,-4.38; l:4.95,-1.56; z; F; S',
    title: 'Eyedropper',
    sortOrder: 80,

    onSelect(panel: HTMLElement) {
        panel.appendChild(UI.createHint('Left-click for FG, Right-click for BG color.'));
        if (App.els.canvas) App.els.canvas.oncontextmenu = (e: Event) => e.preventDefault();
    },

    onDeselect() {
        if (App.els.canvas) App.els.canvas.oncontextmenu = null;
    },
    
    onMouseDown(e: MouseEvent) {
        const pos = App.utils.getPos(e);
        // The document canvas holds only the visible image (all UI is on the screen overlay): sample it
        const x = Math.floor(pos.x), y = Math.floor(pos.y);
        if (x < 0 || y < 0 || x >= App.els.canvas.width || y >= App.els.canvas.height) return;
        const p = App.els.ctx.getImageData(x, y, 1, 1).data;
        const hex = App.utils.rgbToHex(p[0], p[1], p[2]);
        
        if (e.button === 2 || e.altKey) {
            App.actions.setColor('bg', hex);
        } else {
            App.actions.setColor('fg', hex);
        }
    }
};


declare global {
    interface ToolRegistry {
        eyedropper: typeof EyedropperTool;
    }
}

App.registerTool(EyedropperTool);
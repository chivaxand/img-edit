import { App } from '~/app';
import { UI } from '~/ui/ui';

export const PointerTool = {
    id: 'pointer' as const,
    icon: 'b; m:-5,-10; l:-5,6,-1,2.5,2,9,4.8,7.8,1.8,1.5,7,1.5; z; S',
    title: 'Pointer',
    requiresEditableLayer: false,
    sortOrder: 1,

    onSelect: (panel: HTMLElement) => {
        panel.appendChild(UI.createHint('Pointer tool. Safe mode, does not modify any layers or selections.'));
    }
};

declare global {
    interface ToolRegistry {
        pointer: typeof PointerTool;
    }
}

App.registerTool(PointerTool);
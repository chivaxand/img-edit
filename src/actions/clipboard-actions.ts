import { App, type AppActions } from '~/app';
import { Lib } from '~/libs/index';

export const clipboardActions: Pick<AppActions, 'copy' | 'paste'> = {
    copy() {
        if (!App.utils.isMainWorkspaceActive()) return;
        const l = App.utils.getActive();
        if (!l) return;

        const sel = App.state.selection;
        let clipData: any = null;

        // Case 1: An active selection mask exists on the current layer
        if (sel.active && sel.mask && sel.layerId === l.id) {
            const maskCanvas = sel.mask;
            const maskCtx = maskCanvas.getContext('2d')!;
            const w = maskCanvas.width;
            const h = maskCanvas.height;

            const bbox = Lib.canvas.getContentBoundingBox(maskCanvas, 10);
            if (!bbox) return;

            const { canvas: maskedCanvas, ctx: mCtx } = Lib.canvas.create(l.canvas.width, l.canvas.height);
            mCtx.drawImage(l.canvas, 0, 0);
            mCtx.save();
            mCtx.globalCompositeOperation = 'destination-in';
            mCtx.drawImage(maskCanvas, 0, 0);
            mCtx.restore();

            const { canvas: croppedCanvas, ctx: cCtx } = Lib.canvas.create(bbox.w, bbox.h);
            cCtx.drawImage(maskedCanvas, bbox.x, bbox.y, bbox.w, bbox.h, 0, 0, bbox.w, bbox.h);

            const scaleX = l.width / l.canvas.width;
            const scaleY = l.height / l.canvas.height;

            clipData = {
                canvas: croppedCanvas,
                width: bbox.w,
                height: bbox.h,
                displayW: bbox.w * scaleX,
                displayH: bbox.h * scaleY,
                offsetX: bbox.x * scaleX + l.x,
                offsetY: bbox.y * scaleY + l.y,
                name: `${l.name} (Cropped Copy)`
            };
        } else {
            clipData = {
                canvas: Lib.canvas.clone(l.canvas),
                width: l.canvas.width,
                height: l.canvas.height,
                displayW: l.width,
                displayH: l.height,
                offsetX: l.x,
                offsetY: l.y,
                name: `${l.name} (Copy)`
            };
        }

        // Commit to internal application clipboard
        App.state.clipboard = clipData;

        // Attempt writing image directly to native system clipboard
        if (navigator.clipboard && navigator.clipboard.write) {
            clipData.canvas.toBlob((blob: Blob | null) => {
                if (blob) {
                    navigator.clipboard.write([
                        new ClipboardItem({ 'image/png': blob })
                    ]).catch(err => console.warn('Native system clipboard write blocked:', err));
                }
            }, 'image/png');
        }
    },

    async paste(e?: ClipboardEvent) {
        if (!App.utils.isMainWorkspaceActive()) return;
        let imageFile: File | null = null;

        // Try reading synchronous ClipboardEvent data (Ctrl+V context)
        if (e && e.clipboardData) {
            const items = e.clipboardData.items;
            for (let i = 0; i < items.length; i++) {
                if (items[i].type.startsWith('image/')) {
                    imageFile = items[i].getAsFile();
                    break;
                }
            }
        }

        // Fallback to async navigator.clipboard (such as triggering paste via Edit Menu click)
        if (!imageFile && !e && navigator.clipboard && navigator.clipboard.read) {
            try {
                const clipboardItems = await navigator.clipboard.read();
                for (const item of clipboardItems) {
                    for (const type of item.types) {
                        if (type.startsWith('image/')) {
                            const blob = await item.getType(type);
                            imageFile = new File([blob], 'pasted-system-image.png', { type });
                            break;
                        }
                    }
                    if (imageFile) break;
                }
            } catch (err) {
                console.warn('System clipboard read denied, utilizing app clipboard buffer fallback:', err);
            }
        }

        if (imageFile) {
            // Case A: Creating a new layer from a native clipboard image file/blob
            const reader = new FileReader();
            reader.onload = (event) => {
                const img = new Image();
                img.onload = () => {
                    const newLayer = App.actions.createLayer(imageFile!.name || 'Pasted Layer', img);
                    if (newLayer) {
                        // Position pasted item centered on workspace
                        newLayer.x = Math.round((App.state.width - newLayer.width) / 2);
                        newLayer.y = Math.round((App.state.height - newLayer.height) / 2);
                        App.actions.addLayer(newLayer);
                        App.recordNote('Paste');
                        App.render();
                        App.ui.refreshLayers();
                    }
                };
                img.src = event.target?.result as string;
            };
            reader.readAsDataURL(imageFile);
        } else if (App.state.clipboard) {
            // Case B: Pasting from internal app clipboard (retains original dimensions and visual offsets)
            const clip = App.state.clipboard;
            const newLayer = App.actions.createLayer(clip.name, clip.canvas);
            if (newLayer) {
                newLayer.width = clip.displayW;
                newLayer.height = clip.displayH;
                newLayer.x = Math.round(clip.offsetX);
                newLayer.y = Math.round(clip.offsetY);

                App.actions.addLayer(newLayer);
                App.recordNote('Paste');
                App.render();
                App.ui.refreshLayers();
            }
        }
    }
};

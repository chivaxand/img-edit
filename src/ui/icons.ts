// Icons: drawings in a small vector language on a canvas (one stroke colour per state), the same in every OS and
// font, instead of emoji / Unicode symbols. A drawing lives in a 24 x 24 box centred on 0,0.
//
// Language: commands separated by ';', arguments by ','.
//   s:color stroke, f:color fill, w:width, cap:round|butt|square, join:round|miter|bevel,
//   b begin path, z close path, m:x,y move, l:x,y,... lines, rr:x,y,w,h,r rounded rect,
//   a:x,y,r[,start,end,ccw] arc (radians, default full circle), q:cx,cy,x,y quadratic, c:c1x,c1y,c2x,c2y,x,y bezier,
//   S stroke, F fill.

/** Icon colours per state (dark UI). */
export const ICON_COLORS = {
    normal: '#b4b4b4',   // toolbar, panels
    active: '#ffffff',   // selected tool, icons on accent buttons
    dim: '#5c5c5c'       // off state (hidden layer)
};

export function drawIcon(ctx: CanvasRenderingContext2D, source: string) {
    ctx.save();
    ctx.strokeStyle = ICON_COLORS.normal;
    ctx.fillStyle = ICON_COLORS.normal;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const cmd of source.split(';').map(s => s.trim()).filter(Boolean)) {
        const sep = cmd.indexOf(':');
        const op = (sep < 0 ? cmd : cmd.slice(0, sep)).trim();
        const raw = sep < 0 ? [] : cmd.slice(sep + 1).split(',').map(v => v.trim());
        const n = raw.map(Number);
        switch (op) {
            case 's': ctx.strokeStyle = raw[0]; break;
            case 'f': ctx.fillStyle = raw[0]; break;
            case 'w': ctx.lineWidth = n[0]; break;
            case 'cap': ctx.lineCap = raw[0] as CanvasLineCap; break;
            case 'join': ctx.lineJoin = raw[0] as CanvasLineJoin; break;
            case 'b': ctx.beginPath(); break;
            case 'z': ctx.closePath(); break;
            case 'm': ctx.moveTo(n[0], n[1]); break;
            case 'l': for (let i = 0; i + 1 < n.length; i += 2) ctx.lineTo(n[i], n[i + 1]); break;
            case 'rr': {
                const [x, y, w, h, r = 0] = n;
                const rx = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
                ctx.moveTo(x + rx, y);
                ctx.arcTo(x + w, y, x + w, y + h, rx);
                ctx.arcTo(x + w, y + h, x, y + h, rx);
                ctx.arcTo(x, y + h, x, y, rx);
                ctx.arcTo(x, y, x + w, y, rx);
                ctx.closePath();
                break;
            }
            case 'a': ctx.moveTo(n[0] + n[2] * Math.cos(n[3] || 0), n[1] + n[2] * Math.sin(n[3] || 0));
                ctx.arc(n[0], n[1], n[2], n[3] || 0, raw.length > 4 ? n[4] : Math.PI * 2, raw[5] === '1'); break;
            case 'q': ctx.quadraticCurveTo(n[0], n[1], n[2], n[3]); break;
            case 'c': ctx.bezierCurveTo(n[0], n[1], n[2], n[3], n[4], n[5]); break;
            case 'S': ctx.stroke(); break;
            case 'F': ctx.fill(); break;
        }
    }
    ctx.restore();
}

export interface IconView {
    node: HTMLCanvasElement;
    /** Redraws in another colour (state change). */
    paint: (color: string) => void;
}

/** Canvas icon of `size` CSS px, sharp on high-DPI screens; clicks go to the parent element. */
export function createIcon(source: string, size: number, color = ICON_COLORS.normal): IconView {
    const dpr = window.devicePixelRatio || 1;
    const node = document.createElement('canvas');
    node.width = Math.round(size * dpr);
    node.height = Math.round(size * dpr);
    node.className = 'ui-icon';
    node.style.width = size + 'px';
    node.style.height = size + 'px';
    const ctx = node.getContext('2d')!;
    const paint = (c: string) => {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, node.width, node.height);
        const k = node.width / 24;
        ctx.setTransform(k, 0, 0, k, node.width / 2, node.height / 2);
        drawIcon(ctx, `s:${c}; f:${c}; ${source}`);
    };
    paint(color);
    return { node, paint };
}

/** Shared icons (tools keep their own drawing in `ToolDef.icon`). */
export const ICONS = {
    eye:       'b; m:-10,0; q:0,-11,10,0; q:0,11,-10,0; z; S; b; a:0,0,3; F',
    eyeOff:    'b; m:-10,0; q:0,-11,10,0; q:0,11,-10,0; z; S; b; m:-8,8; l:8,-8; S',
    up:        'b; m:0,9; l:0,-8; m:-6,-2; l:0,-8,6,-2; S',
    down:      'b; m:0,-9; l:0,8; m:-6,2; l:0,8,6,2; S',
    add:       'b; m:0,-8; l:0,8; m:-8,0; l:8,0; S',
    remove:    'b; m:-8,0; l:8,0; S',
    duplicate: 'b; rr:-9,-3,12,12,2; S; b; m:-4,-6; l:-4,-8; q:-4,-9,-3,-9; l:8,-9; q:9,-9,9,-8; l:9,3; q:9,4,8,4; l:6,4; S',
    mergeDown: 'b; m:0,-9; l:0,1; m:-4,-3; l:0,1,4,-3; S; b; m:-9,4; l:0,9,9,4; S',
    swap:      'b; m:-8,-3; l:8,-3; m:4,-7; l:8,-3,4,1; S; b; m:8,4; l:-8,4; m:-4,0; l:-8,4,-4,8; S',
    zoomIn:    'b; a:-2,-2,7; S; b; m:3,3; l:9,9; S; b; m:-2,-5.5; l:-2,1.5; m:-5.5,-2; l:1.5,-2; S',
    zoomOut:   'b; a:-2,-2,7; S; b; m:3,3; l:9,9; S; b; m:-5.5,-2; l:1.5,-2; S',
    grip:      'b; m:-7,-5; l:7,-5; m:-7,0; l:7,0; m:-7,5; l:7,5; S',
    text:      'b; m:-7,-8; l:7,-8; m:0,-8; l:0,9; S'
};

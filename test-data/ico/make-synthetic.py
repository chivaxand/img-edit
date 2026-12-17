#!/usr/bin/env python3
"""Generate test-data/ico/synthetic-edge-cases.ico: original content (no third-party art), one entry per
ICO/DIB edge case the codec must handle. Deterministic. Needs Pillow only for the PNG entries.
Usage: python3 make-synthetic.py [out.ico]"""
import io, struct, sys
from PIL import Image

def pattern(w, h):
    """RGBA rows top-down: diagonal gradient, transparent corners, semi-transparent rings (alpha 64 and 128)."""
    px = []
    for y in range(h):
        row = []
        for x in range(w):
            dx, dy = (x + 0.5) / w - 0.5, (y + 0.5) / h - 0.5
            d = (dx * dx + dy * dy) ** 0.5
            a = 0 if d > 0.5 else (64 if d > 0.46 else (128 if d > 0.42 else 255))
            row.append((int(255 * x / max(1, w - 1)), int(255 * y / max(1, h - 1)), (x * 37 + y * 11) % 256, a))
        px.append(row)
    return px

def stride(w, bpp): return ((w * bpp + 31) // 32) * 4

def dib(w, h, bpp, *, palette=None, clr_used=0, size_image='xor', legacy32=False, mask_index=0, and_threshold=1):
    """BITMAPINFOHEADER + palette + XOR (bottom-up) + AND mask. Indexed: nearest palette entry, AND = alpha < 128,
    mask_index = palette index written under transparent pixels. 32-bit: AND = alpha < and_threshold."""
    px = pattern(w, h)
    pal = palette or []
    def idx(c):
        return min(range(len(pal)), key=lambda i: sum((c[k] - pal[i][k]) ** 2 for k in range(3)))
    xs, ands = stride(w, bpp), stride(w, 1)
    xor, andm = bytearray(xs * h), bytearray(ands * h)
    for y in range(h):
        ro, ao = (h - 1 - y) * xs, (h - 1 - y) * ands
        for x in range(w):
            r, g, b, a = px[y][x]
            transparent = (a < and_threshold) if (bpp == 32 and not legacy32) else (a < 128)
            if transparent: andm[ao + x // 8] |= 0x80 >> (x % 8)
            if bpp == 32:
                xor[ro + 4 * x: ro + 4 * x + 4] = bytes((b, g, r, 0 if legacy32 else a))
            elif bpp == 24:
                if not transparent: xor[ro + 3 * x: ro + 3 * x + 3] = bytes((b, g, r))
            else:
                i = mask_index if transparent else idx((r, g, b))
                bit = x * bpp
                xor[ro + bit // 8] |= i << (8 - bpp - bit % 8)
    si = {'0': 0, 'xor': len(xor), 'xor+and': len(xor) + len(andm)}[size_image]
    hdr = struct.pack('<IiiHHIIiiII', 40, w, h * 2, 1, bpp, 0, si, 2835, 2835, clr_used, 0)
    pb = b''.join(bytes((c[2], c[1], c[0], 0)) for c in pal)
    return hdr + pb + bytes(xor) + bytes(andm)

def png(w, h, mode='RGBA'):
    im = Image.new('RGBA', (w, h))
    im.putdata([c for row in pattern(w, h) for c in row])
    if mode == 'P': im = im.convert('RGB').quantize(16)
    buf = io.BytesIO(); im.save(buf, 'PNG', optimize=False); return buf.getvalue()

gray16 = [(i * 17, i * 17, 255 - i * 17) for i in range(16)]
ramp256 = [((i * 7) % 256, (255 - i) % 256, (i * 3) % 256) for i in range(256)]
ramp20 = [(i * 13, 255 - i * 13, (i * 50) % 256) for i in range(20)]
entries = [
    # (w, h, colorCount, planes, bitCount, payload, padBefore)
    (16, 16, 2, 1, 1, dib(16, 16, 1, palette=[(0, 0, 0), (255, 255, 255)], size_image='0'), b''),
    (20, 20, 16, 1, 4, dib(20, 20, 4, palette=gray16, clr_used=16), b''),            # row padding
    (24, 24, 0, 1, 8, dib(24, 24, 8, palette=ramp20, clr_used=20, size_image='xor+and'), b''),  # short palette
    (22, 22, 0, 1, 24, dib(22, 22, 24), b''),                                          # 24-bit, padding
    (32, 32, 0, 1, 32, dib(32, 32, 32, legacy32=True, size_image='xor+and'), b'\0\0'),  # legacy 32-bit + gap
    (48, 32, 0, 1, 32, dib(48, 32, 32), b''),                                          # non-square
    (32, 32, 0, 0, 0, png(32, 32, 'P'), b''),                                          # palette PNG, zero fields
    (64, 64, 0, 1, 32, png(64, 64), b''),                                              # small PNG
    (0, 0, 0, 1, 32, png(256, 256), b''),                                              # 256 PNG
    # Encoder variants: palette index 1 under transparent pixels, AND mask by alpha threshold
    (32, 32, 0, 1, 8, dib(32, 32, 8, palette=ramp256, clr_used=256, mask_index=1), b''),
    (32, 32, 0, 1, 32, dib(32, 32, 32, and_threshold=128), b''),
]
trailing = b'END'

out = bytearray(struct.pack('<HHH', 0, 1, len(entries)))
off = 6 + 16 * len(entries)
blobs = b''
for w, h, cc, pl, bc, data, pad in entries:
    off += len(pad)
    out += struct.pack('<BBBBHHII', w, h, cc, 0, pl, bc, len(data), off)
    blobs += pad + data
    off += len(data)
out += blobs + trailing
open(sys.argv[1] if len(sys.argv) > 1 else 'synthetic-edge-cases.ico', 'wb').write(out)

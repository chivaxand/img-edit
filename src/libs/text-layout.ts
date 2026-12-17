// Pure text line layout for text layers: paragraph split + greedy word wrap.
// Width measuring is injected (canvas measureText in app, fake measure in tests).

export type MeasureFn = (s: string) => number;

export interface TextLine {
    text: string;   // line text without trailing whitespace
    width: number;  // measured width of `text`
}

function trimEnd(s: string): string { return s.replace(/\s+$/, ''); }

// Split a word wider than maxWidth into chunks (at least 1 char per chunk). Surrogate-safe.
function breakWord(word: string, maxWidth: number, measure: MeasureFn): string[] {
    const chars = Array.from(word);
    const out: string[] = [];
    let cur = '';
    for (let i = 0; i < chars.length; i++) {
        const next = cur + chars[i];
        if (cur && measure(next) > maxWidth) { out.push(cur); cur = chars[i]; }
        else cur = next;
    }
    if (cur) out.push(cur);
    return out;
}

// Wrap one paragraph (no '\n'). Leading indent is kept; whitespace at wrap points and line ends is dropped.
function wrapParagraph(para: string, maxWidth: number, measure: MeasureFn): string[] {
    const tokens = para.split(/(\s+)/); // even index: word (may be ''), odd index: whitespace run
    const lines: string[] = [];
    let line = '';
    let hasWord = false;
    let sep = '';
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (i % 2 === 1) { sep = t; continue; }
        if (!t) continue;
        const candidate = line + sep + t;
        sep = '';
        if (measure(candidate) <= maxWidth) { line = candidate; hasWord = true; continue; }
        let start = candidate; // first word keeps the indent
        if (hasWord) { lines.push(line); start = t; }
        if (measure(start) <= maxWidth) { line = start; hasWord = true; continue; }
        const parts = breakWord(start, maxWidth, measure);
        for (let p = 0; p < parts.length - 1; p++) lines.push(parts[p]);
        line = parts[parts.length - 1];
        hasWord = true;
    }
    lines.push(trimEnd(line));
    return lines;
}

// maxWidth null/<=0 → no wrapping (lines only split by '\n').
export function layoutLines(text: string, maxWidth: number | null, measure: MeasureFn): TextLine[] {
    const paras = (text || '').split(/\r\n|\r|\n/);
    const out: TextLine[] = [];
    paras.forEach(p => {
        const lines = (maxWidth && maxWidth > 0) ? wrapParagraph(p, maxWidth, measure) : [trimEnd(p)];
        lines.forEach(t => out.push({ text: t, width: t ? measure(t) : 0 }));
    });
    return out;
}

export const textLayout = { layoutLines };

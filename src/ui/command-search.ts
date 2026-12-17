// Command palette search (ui/command-palette.ts). Pure, unit-tested (tests/commands-tests.ts).

/** Rank of a title + path for the query: lower is better, null = no match. Every query word must occur. */
export function matchScore(query: string, title: string, path: string): number | null {
    const q = query.trim().toLowerCase();
    if (!q) return 0;
    const words = q.split(/\s+/);
    const t = title.toLowerCase();
    const hay = t + ' ' + path.toLowerCase();
    for (let i = 0; i < words.length; i++) if (hay.indexOf(words[i]) < 0) return null;
    if (t.indexOf(q) === 0) return 0;
    if (t.indexOf(q) > 0) return 1;
    const starts = t.split(/[^a-z0-9]+/);
    if (words.every(w => starts.some(s => s.indexOf(w) === 0))) return 2;
    return 3;
}

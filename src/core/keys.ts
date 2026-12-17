// Keyboard shortcut strings: parse, match against key events, show to the user. Pure (no imports), unit-tested.
// Format: lowercase combos, comma-separated alternatives: 'ctrl+shift+z, ctrl+y'. 'ctrl' = Ctrl or Cmd. The ',' key is 'comma'.
// Modifier order in a normalized combo: ctrl, alt, shift, then the key ('delete', 'escape', 'z', '+', ...).

/** The fields of a KeyboardEvent the matcher reads (plain objects work in tests). */
export interface KeyEventLike {
    key: string;
    code?: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
}

const MODS = ['ctrl', 'alt', 'shift'];

/** 'Shift+Ctrl+Z' → 'ctrl+shift+z'. A combo ending in '+' keeps it as the key ('ctrl++'). */
export function normalizeCombo(combo: string): string {
    let s = combo.trim().toLowerCase().replace(/\s+/g, '');
    let key = '';
    if (s === '+' || /\+\+$/.test(s)) { key = '+'; s = s.slice(0, -1); }
    const parts = s.split('+').filter(p => p !== '');
    if (!key) key = parts.pop() || '';
    const mods = MODS.filter(m => parts.indexOf(m) >= 0 || (m === 'ctrl' && (parts.indexOf('cmd') >= 0 || parts.indexOf('meta') >= 0)));
    return mods.concat([key]).join('+');
}

/** 'ctrl+z, ctrl+y' → ['ctrl+z', 'ctrl+y'] (normalized; '+' alone stays a key). */
export function parseKeys(keys: string): string[] {
    const out: string[] = [];
    // Split on commas that separate combos; a ',' key would be written 'comma'
    keys.split(',').forEach(k => { if (k.trim()) out.push(normalizeCombo(k)); });
    return out;
}

const isLetter = (k: string) => /^[a-z]$/.test(k);

/** Combos a key event matches, best first: by `key`, then (other layouts, Alt on Mac) by physical `code` for letters
 *  and digits, so Ctrl+Z works on a Cyrillic layout. Shift is dropped for single non-letter characters: it is part of
 *  typing them ('+' is Shift+= on many layouts). */
export function eventCombos(e: KeyEventLike): string[] {
    const k = (e.key || '').toLowerCase();
    if (k === 'control' || k === 'shift' || k === 'alt' || k === 'meta') return [];
    const build = (key: string) => {
        const mods: string[] = [];
        if (e.ctrlKey || e.metaKey) mods.push('ctrl');
        if (e.altKey) mods.push('alt');
        const printable = key.length === 1 && !isLetter(key);
        if (e.shiftKey && !printable) mods.push('shift');
        return mods.concat([key === ' ' ? 'space' : key === ',' ? 'comma' : key]).join('+');
    };
    const out = [build(k)];
    const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code || '');
    if (m) {
        const phys = (m[1] || m[2]).toLowerCase();
        if (phys !== k) {
            const alt = build(phys);
            if (out.indexOf(alt) < 0) out.push(alt);
        }
    }
    return out;
}

const NAMES: Record<string, string> = { delete: 'Del', backspace: 'Backspace', escape: 'Esc', enter: 'Enter', space: 'Space', tab: 'Tab', comma: ',',
    arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' };

/** First combo of `keys` for display: 'Ctrl+Shift+Z' (Mac: '⇧⌘Z'). Empty for no keys. */
export function formatKeys(keys: string | undefined, mac: boolean): string {
    if (!keys) return '';
    const combo = parseKeys(keys)[0];
    if (!combo) return '';
    let key = '';
    let rest = combo;
    if (/\+\+$/.test(combo) || combo === '+') { key = '+'; rest = combo.slice(0, -1); }
    const parts = rest.split('+').filter(p => p !== '');
    if (!key) key = parts.pop() || '';
    const shown = NAMES[key] || key.toUpperCase();
    if (mac) {
        const sym: Record<string, string> = { ctrl: '⌘', alt: '⌥', shift: '⇧' };
        // Mac order: ⌥ ⇧ ⌘
        return ['alt', 'shift', 'ctrl'].filter(m => parts.indexOf(m) >= 0).map(m => sym[m]).join('') + shown;
    }
    const word: Record<string, string> = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' };
    return parts.map(m => word[m]).concat([shown]).join('+');
}

/** Every combo of `keys` for display, in order ('Ctrl+Shift+Z', 'Ctrl+Y'). */
export function formatEach(keys: string | undefined, mac: boolean): string[] {
    return keys ? parseKeys(keys).map(c => formatKeys(c, mac)) : [];
}

/** The combo the shortcut editor stores for a key press, or null (a lone modifier, a dead key). Letters are stored by
 *  physical key (Shift+B, not И on a Cyrillic layout), so a shortcut set on one layout works on every other; digits
 *  too when Alt changes the typed character (Mac). */
export function comboFromEvent(e: KeyEventLike): string | null {
    const k = (e.key || '').toLowerCase();
    if (!k || k === 'dead' || k === 'unidentified' || k === 'process') return null;
    const all = eventCombos(e);
    if (!all.length) return null;
    const code = e.code || '';
    const physical = /^Key[A-Z]$/.test(code) || (/^Digit[0-9]$/.test(code) && !!e.altKey);
    return physical && all.length > 1 ? all[1] : all[0];
}

const BROWSER = 'the browser keeps it, the page never gets it';
const RESERVED: Record<string, string> = {
    space: 'it pans the image', escape: 'it closes dialogs and cancels tool actions', enter: 'it applies dialogs and tool actions',
    tab: 'it moves the focus', 'shift+tab': 'it moves the focus',
    'ctrl+c': 'it is the browser copy key (Edit → Copy)', 'ctrl+v': 'it is the browser paste key (Edit → Paste)',
    'ctrl+n': BROWSER, 'ctrl+shift+n': BROWSER, 'ctrl+t': BROWSER, 'ctrl+shift+t': BROWSER, 'ctrl+w': BROWSER, 'ctrl+shift+w': BROWSER,
    'ctrl+tab': BROWSER, 'ctrl+shift+tab': BROWSER, 'ctrl+q': BROWSER
};

/** Why `combo` cannot be given to a command in the shortcut editor ('it pans the image'), or null. Defaults may still use some (Esc). */
export function reservedReason(combo: string): string | null {
    return RESERVED[normalizeCombo(combo)] || null;
}

/** `keys` with `combo` appended (once). */
export function addCombo(keys: string, combo: string): string {
    const list = parseKeys(keys);
    const c = normalizeCombo(combo);
    if (list.indexOf(c) < 0) list.push(c);
    return list.join(', ');
}

/** `keys` without `combo`. */
export function removeCombo(keys: string, combo: string): string {
    const c = normalizeCombo(combo);
    return parseKeys(keys).filter(k => k !== c).join(', ');
}

/** Same combos in the same order (the first one is shown in menus). */
export function sameKeys(a: string | undefined, b: string | undefined): boolean {
    return parseKeys(a || '').join(', ') === parseKeys(b || '').join(', ');
}

/** Stored user shortcuts → `{ commandId: keys }` ('' = no keys); anything malformed is dropped. */
export function sanitizeOverrides(raw: unknown): Record<string, string> {
    const out: Record<string, string> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw as object).forEach(id => {
        const v = (raw as any)[id];
        if (typeof v === 'string') out[id] = parseKeys(v).join(', ');
    });
    return out;
}

// Command table: every user command in one place. Menus (ui/menu.ts), keyboard shortcuts (App.keybinds), toolbar and
// panel buttons (ui/shell.ts), the command palette (ui/command-palette.ts) and the macro API read it.
// A command with `api` records `api.<name>(args)` when it runs and serves that method to macros (core/script-api.ts).
// `keys` are the defaults; the user's changes (Edit → Keyboard Shortcuts) are stored in the browser as differences.
import { App } from '~/app';
import { COMMAND_API_NAMES, type CommandApiName, type ScriptApi } from '~/core/script-api';
import { formatKeys, normalizeCombo, parseKeys, sameKeys, sanitizeOverrides } from '~/core/keys';

interface CommandBase {
    /** 'group.name' ('layer.mergeDown', 'filter.blur', 'tool.pen') */
    id: string;
    /** Menu label and palette title */
    title: string;
    /** Menu placement: path of nested menus ('Filter/Blur'); items sort by order, then title */
    menu?: { path: string; order?: number };
    /** Palette group for commands without a menu ('Layer', 'Tool') */
    category?: string;
    /** Default shortcuts, comma-separated alternatives (core/keys.ts format); the first is shown. The user may change
     *  them: read the bound ones with `Commands.keysOf(id)` */
    keys?: string;
    /** Shown only: the key is handled elsewhere (Ctrl+C / Ctrl+V by the browser's copy / paste events) */
    shortcut?: string;
    /** false = greyed out in menus and buttons, skipped by keys and the palette (macros call `run` directly) */
    enabled?: () => boolean;
    /** Check mark in menus (Recording) */
    checked?: () => boolean;
    /** Not listed in the palette: needs arguments or is a key-only helper */
    hidden?: boolean;
}

/** `run` returns false when it did nothing (no macro line). With `api`, `run` has that method's signature. */
type ApiCommand = { [K in CommandApiName]: { api: K; run: (...args: Parameters<ScriptApi[K]>) => unknown } }[CommandApiName];
export type CommandDef = CommandBase & ({ api?: undefined; run: (...args: any[]) => unknown } | ApiCommand);

const list: CommandDef[] = [];
const byId: Record<string, CommandDef> = {};
const byApi: Record<string, CommandDef> = {};
export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

/** User shortcuts: command id → keys ('' = none), only where they differ from the defaults. Ids of commands that do not
 *  exist (renamed, dev-only) are kept and ignored. */
let overrides: Record<string, string> = {};
const STORE_KEY = 'img-edit.shortcuts';

const effectiveKeys = (c: CommandDef): string => c.id in overrides ? overrides[c.id] : (c.keys || '');
const bind = (c: CommandDef) => {
    const keys = effectiveKeys(c);
    if (keys) App.keybinds.register(keys, () => { Commands.run(c.id); });
};
/** Rebuilds every key binding from the table, saves the user's shortcuts, tells menus and buttons. */
function keysChanged() {
    App.keybinds.bindings = {};
    list.forEach(bind);
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, keys: overrides })); } catch (e) { console.warn('Shortcuts not saved', e); }
    App.emit('keys:change');
}

export const Commands = {
    /** Adds (or replaces, same id) a command; its keys are bound at once. */
    register(def: CommandDef) {
        if (byId[def.id]) list.splice(list.indexOf(byId[def.id]), 1);
        list.push(def);
        byId[def.id] = def;
        if (def.api) byApi[def.api] = def;
        bind(def);
    },
    get(id: string): CommandDef | null { return byId[id] || null; },
    all(): CommandDef[] { return list.slice(); },
    /** The command serving macro method `name` (ScriptAPI), or null */
    forApi(name: string): CommandDef | null { return byApi[name] || null; },

    isEnabled(id: string): boolean {
        const c = byId[id];
        return !!c && (!c.enabled || c.enabled());
    },
    isChecked(id: string): boolean {
        const c = byId[id];
        return !!c && !!c.checked && c.checked();
    },

    /** Runs a user command: skipped when disabled; records its macro line when it has `api` and did something.
     *  Returns whether it ran. */
    run(id: string, ...args: any[]): boolean {
        const c = byId[id];
        if (!c) { console.error('Unknown command: ' + id); return false; }
        if (c.enabled && !c.enabled()) return false;
        const result = (c.run as (...a: any[]) => unknown)(...args);
        if (c.api && result !== false) (App.record as (name: string, ...a: any[]) => void)(c.api, ...args);
        return true;
    },

    /** Shortcut text for menus, tooltips and the palette ('Ctrl+Z', '⌘Z'); '' without keys. */
    keyText(id: string): string {
        const c = byId[id];
        return c ? formatKeys(effectiveKeys(c) || c.shortcut, IS_MAC) : '';
    },

    /** Bound keys of a command: the user's or the default ('' = none). */
    keysOf(id: string): string {
        const c = byId[id];
        return c ? effectiveKeys(c) : '';
    },
    /** The user changed this command's keys. */
    isCustomKeys(id: string): boolean { return id in overrides; },
    /** The command a combo is bound to ('ctrl+d' → 'selection.deselect'), or null. */
    ownerOf(combo: string): string | null {
        const n = normalizeCombo(combo);
        const c = list.find(x => parseKeys(effectiveKeys(x)).indexOf(n) >= 0);
        return c ? c.id : null;
    },
    /** Sets the keys of a command (equal to the defaults = no user change), rebinds, saves, emits `keys:change`. */
    setKeys(id: string, keys: string) {
        const c = byId[id];
        if (!c) return;
        if (sameKeys(keys, c.keys)) delete overrides[id];
        else overrides[id] = parseKeys(keys).join(', ');
        keysChanged();
    },
    /** Back to the default keys: one command, or every command without an id. */
    resetKeys(id?: string) {
        if (id) delete overrides[id];
        else overrides = {};
        keysChanged();
    },
    /** Startup (main.ts, after App.init): applies the shortcuts saved in this browser. */
    loadUserKeys() {
        try { overrides = sanitizeOverrides((JSON.parse(localStorage.getItem(STORE_KEY) || 'null') || {}).keys); }
        catch (e) { overrides = {}; }
        App.keybinds.bindings = {};
        list.forEach(bind);
        App.emit('keys:change');
    },

    /** 'Title (Ctrl+Z)' for button tooltips */
    tooltip(id: string): string {
        const c = byId[id];
        if (!c) return '';
        const k = Commands.keyText(id);
        return k ? `${c.title} (${k})` : c.title;
    },

    /** Startup check: every macro method listed as command-served has its command (else replay would throw). */
    verifyApi(): string[] {
        const missing = COMMAND_API_NAMES.filter(n => !byApi[n]).map(n => 'api.' + n + ' has no command');
        missing.forEach(m => console.error(m));
        return missing;
    }
};

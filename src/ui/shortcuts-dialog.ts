// Edit → Keyboard Shortcuts... (command edit.shortcuts): every command with its keys. "+" then a key press adds a
// shortcut, × removes one, Reset returns one command to its defaults, Reset All every command. Changes apply at once
// and are saved in this browser (Commands.setKeys). A key used by another command asks before it moves (Replace).
// App keys are off while the dialog is open (isMainWorkspaceActive), so pressing a combo here never runs it.
import { App } from '~/app';
import { UI } from '~/ui/ui';
import { Commands, IS_MAC, type CommandDef } from '~/core/commands';
import { addCombo, comboFromEvent, formatKeys, parseKeys, removeCombo, reservedReason } from '~/core/keys';
import { matchScore } from '~/ui/command-search';

const GROUPS = ['File', 'Edit', 'Select', 'Layer', 'Canvas', 'View', 'Tool', 'Transform', 'Tone', 'Color', 'Filter', 'Generate', 'Analyze', 'Script'];
const GROUP_TITLES: Record<string, string> = { Tool: 'Tools' };

const groupOf = (c: CommandDef) => {
    if (c.menu) return c.menu.path.split('/')[0];
    if (c.category) return c.category;
    const area = c.id.split('.')[0];
    return area.charAt(0).toUpperCase() + area.slice(1);
};
const pathOf = (c: CommandDef) => c.menu ? c.menu.path.split('/').join(' › ') : (c.category || '');
const show = (combo: string) => formatKeys(combo, IS_MAC);
/** Menu items first in menu order (submenus by path), then the rest by title */
const byMenu = (a: CommandDef, b: CommandDef) => {
    if (!!a.menu !== !!b.menu) return a.menu ? -1 : 1;
    if (a.menu && b.menu) return a.menu.path.localeCompare(b.menu.path) || (a.menu.order ?? 1000) - (b.menu.order ?? 1000) || a.title.localeCompare(b.title);
    return a.title.localeCompare(b.title);
};
/** Listed: everything the palette lists, plus hidden commands that have default keys (Delete, Esc, Ctrl+K). */
const listed = (c: CommandDef) => !c.hidden || !!c.keys;

export function openShortcutsDialog() {
    injectCSS();
    const p = App.popup!;
    p.setHtml('<h3>Keyboard Shortcuts</h3>');
    p.setWidth('620px', '95vw');

    const search = UI.createInput('text', { placeholder: 'Search commands', className: 'sc-search' }, () => render());
    const list = UI.createNode('div', { className: 'sc-list' });
    const status = UI.createNode('div', { className: 'sc-status' });
    const setStatus = (text: string, ...buttons: HTMLElement[]) => { status.textContent = text; buttons.forEach(b => status.appendChild(b)); };

    // Capture: the "+" button of one row waits for a key press
    let capture: { id: string; btn: HTMLButtonElement } | null = null;
    const stopCapture = () => {
        if (!capture) return;
        capture.btn.textContent = '+';
        capture.btn.classList.remove('sc-capturing');
        capture = null;
    };

    const add = (c: CommandDef, combo: string) => {
        Commands.setKeys(c.id, addCombo(Commands.keysOf(c.id), combo));
        setStatus(`${show(combo)} → ${c.title}`);
        render();
    };

    const onCaptureKey = (c: CommandDef, e: KeyboardEvent) => {
        // Every key goes to the capture: no Esc-closes-dialog, no Tab focus move, no button click
        e.preventDefault();
        e.stopPropagation();
        const combo = comboFromEvent(e);
        if (!combo) return;   // a modifier alone: wait for the key
        if (combo === 'escape') { stopCapture(); setStatus(''); return; }
        const why = reservedReason(combo);
        if (why) { setStatus(`${show(combo)} cannot be used: ${why}. Press another key, or Esc.`); return; }
        stopCapture();
        const owner = Commands.ownerOf(combo);
        if (owner === c.id) { setStatus(`${show(combo)} is already a shortcut of ${c.title}.`); return; }
        if (!owner) { add(c, combo); return; }
        const other = Commands.get(owner)!;
        setStatus(`${show(combo)} is used by ${other.title}. `,
            UI.createButton({ label: 'Replace', className: 'btn sc-small', onClick: () => {
                Commands.setKeys(owner, removeCombo(Commands.keysOf(owner), combo));
                add(c, combo);
                setStatus(`${show(combo)} moved from ${other.title} to ${c.title}.`);
            } }),
            UI.createButton({ label: 'Cancel', className: 'btn cancel-btn sc-small', onClick: () => setStatus('') }));
    };

    const resetOne = (c: CommandDef) => {
        // A default key given to another command meanwhile goes back here
        const taken: string[] = [];
        parseKeys(c.keys || '').forEach(combo => {
            const owner = Commands.ownerOf(combo);
            if (owner && owner !== c.id) {
                Commands.setKeys(owner, removeCombo(Commands.keysOf(owner), combo));
                taken.push(`${show(combo)} from ${Commands.get(owner)!.title}`);
            }
        });
        Commands.resetKeys(c.id);
        setStatus(`${c.title}: default keys${taken.length ? ' (taken back: ' + taken.join(', ') + ')' : ''}.`);
        render();
    };

    const row = (c: CommandDef) => {
        const keys = parseKeys(Commands.keysOf(c.id));
        const chips = keys.map(combo => UI.createNode('span', { className: 'sc-key' }, show(combo),
            UI.createNode('button', { className: 'sc-x', title: 'Remove', textContent: '×', on: { click: () => {
                Commands.setKeys(c.id, removeCombo(Commands.keysOf(c.id), combo));
                setStatus(`${show(combo)} removed from ${c.title}.`);
                render();
            } } })));
        // A key handled outside the table (browser copy / paste, Delete via edit.delete): shown, not editable here
        if (c.shortcut && !keys.length) chips.push(UI.createNode('span', { className: 'sc-key sc-fixed', title: 'Handled elsewhere: not editable' }, show(c.shortcut)));
        const plus = UI.createNode('button', { className: 'sc-add', title: 'Add a shortcut: click, then press the keys', textContent: '+' }) as HTMLButtonElement;
        plus.addEventListener('click', () => {
            if (capture && capture.btn === plus) return;
            stopCapture();
            capture = { id: c.id, btn: plus };
            plus.textContent = 'Press keys...';
            plus.classList.add('sc-capturing');
            setStatus('Press the new shortcut for ' + c.title + ' (Esc cancels).');
        });
        plus.addEventListener('keydown', e => { if (capture && capture.btn === plus) onCaptureKey(c, e); });
        plus.addEventListener('blur', () => { if (capture && capture.btn === plus) { stopCapture(); setStatus(''); } });
        const reset = Commands.isCustomKeys(c.id)
            ? UI.createButton({ label: 'Reset', className: 'btn cancel-btn sc-small', onClick: () => resetOne(c) })
            : UI.createNode('span', { className: 'sc-reset-gap' });
        const sub = pathOf(c);
        return UI.createNode('div', { className: 'sc-row' + (Commands.isCustomKeys(c.id) ? ' sc-custom' : '') },
            UI.createNode('div', { className: 'sc-name' }, c.title, sub && sub !== groupOf(c) ? UI.createNode('span', { className: 'sc-path' }, sub) : ''),
            UI.createNode('div', { className: 'sc-keys' }, ...chips, plus),
            reset);
    };

    const render = () => {
        stopCapture();
        const scroll = list.scrollTop;
        list.innerHTML = '';
        const q = (search as HTMLInputElement).value.trim();
        const cmds = Commands.all().filter(listed).filter(c => !q || matchScore(q, c.title, pathOf(c)) !== null);
        const groups: Record<string, CommandDef[]> = {};
        cmds.forEach(c => { const g = groupOf(c); (groups[g] = groups[g] || []).push(c); });
        const names = Object.keys(groups).sort((a, b) => {
            const ia = GROUPS.indexOf(a), ib = GROUPS.indexOf(b);
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
        });
        names.forEach(g => {
            list.appendChild(UI.createNode('div', { className: 'sc-group' }, GROUP_TITLES[g] || g));
            groups[g].sort(byMenu).forEach(c => list.appendChild(row(c)));
        });
        if (!names.length) list.appendChild(UI.createNode('div', { className: 'sc-empty' }, 'No command matches.'));
        list.scrollTop = scroll;
    };

    const resetAll = UI.createButton({ label: 'Reset All', className: 'btn cancel-btn', onClick: () => {
        if (!confirm('Reset every shortcut to its default?')) return;
        Commands.resetKeys();
        setStatus('All shortcuts are back to their defaults.');
        render();
    } });
    const close = UI.createButton({ label: 'Close', className: 'btn', onClick: () => p.close() });
    close.id = 'btn-cancel';   // Esc (outside a capture) closes

    p.content.appendChild(UI.createNode('div', { className: 'sc-root' },
        UI.createHint('Click + and press the keys. Changes apply at once and are saved in this browser.'),
        search, list, status,
        UI.createNode('div', { className: 'popup-actions sc-actions' }, resetAll, UI.createNode('div', { style: { flex: '1' } }), close)));
    render();
    p.show();
    (search as HTMLInputElement).focus();
}

let cssDone = false;
function injectCSS() {
    if (cssDone) return;
    cssDone = true;
    const style = document.createElement('style');
    style.textContent = `
        .sc-root { display: flex; flex-direction: column; gap: 8px; }
        .sc-search { width: 100%; box-sizing: border-box; }
        .sc-list { max-height: 55vh; overflow-y: auto; border: 1px solid #333; border-radius: 4px; }
        .sc-group { position: sticky; top: 0; z-index: 1; background: #2d2d30; color: #9cdcfe; font-size: 12px; font-weight: 600; padding: 4px 8px; }
        .sc-row { display: flex; align-items: center; gap: 8px; padding: 3px 8px; border-top: 1px solid #2a2a2a; min-height: 26px; }
        .sc-row:hover { background: #2a2d2e; }
        .sc-name { flex: 1; min-width: 0; font-size: 13px; color: #ddd; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .sc-custom .sc-name { color: #fff; font-weight: 600; }
        .sc-path { margin-left: 8px; color: #777; font-size: 11px; font-weight: normal; }
        .sc-keys { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; align-items: center; }
        .sc-key { display: inline-flex; align-items: center; gap: 2px; background: #3c3c3c; border: 1px solid #555; border-radius: 3px; padding: 1px 2px 1px 6px; font-size: 12px; color: #eee; white-space: nowrap; }
        .sc-key.sc-fixed { padding-right: 6px; color: #999; border-style: dashed; }
        .sc-x { background: none; border: none; color: #999; cursor: pointer; font-size: 13px; line-height: 1; padding: 0 3px; }
        .sc-x:hover { color: #fff; }
        .sc-small { margin: 0; padding: 1px 8px; font-size: 12px; min-height: 0; }
        .sc-add { background: transparent; border: 1px dashed #555; border-radius: 3px; color: #999; font-size: 12px; height: 20px; padding: 0 8px; cursor: pointer; white-space: nowrap; }
        .sc-add:hover, .sc-add:focus { color: #fff; border-color: #888; outline: none; }
        .sc-add.sc-capturing { background: #0e639c; border: 1px solid #0e639c; color: #fff; }
        .sc-reset-gap { display: inline-block; width: 52px; }
        .sc-status { min-height: 22px; font-size: 12px; color: #ccc; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
        .sc-empty { padding: 10px; color: #888; font-size: 13px; }
        .sc-actions { margin-top: 4px; }
    `;
    document.head.appendChild(style);
}

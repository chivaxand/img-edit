// Command palette (Ctrl/Cmd+K, command view.palette): search every listed command (menus, tools, filters, exports,
// layer and view commands) by words of its title and menu path; Enter or a click runs it through Commands.run.
// Focus stays in the search field while it is open, so app shortcuts and tool keys are off (isMainWorkspaceActive).
import { Commands, type CommandDef } from '~/core/commands';
import { matchScore } from '~/ui/command-search';

interface Row { cmd: CommandDef; path: string; keys: string; enabled: boolean }

const recent: string[] = [];   // ids of the last run commands, newest first (shown first for an empty query)
let openEl: HTMLElement | null = null;

const pathOf = (c: CommandDef) => c.menu ? c.menu.path.split('/').join(' › ') : (c.category || '');

export function openCommandPalette() {
    if (openEl) return;
    injectCSS();
    const rows: Row[] = Commands.all().filter(c => !c.hidden).map(c => ({ cmd: c, path: pathOf(c), keys: Commands.keyText(c.id), enabled: Commands.isEnabled(c.id) }));

    const backdrop = document.createElement('div');
    backdrop.className = 'cmdp-backdrop';
    const box = document.createElement('div');
    box.className = 'cmdp';
    const input = document.createElement('input');
    input.className = 'cmdp-input';
    input.placeholder = 'Type a command...';
    input.spellcheck = false;
    const list = document.createElement('div');
    list.className = 'cmdp-list';
    box.appendChild(input);
    box.appendChild(list);
    backdrop.appendChild(box);
    document.body.appendChild(backdrop);
    openEl = backdrop;

    let shown: Row[] = [];
    let sel = 0;
    const close = () => {
        if (!openEl) return;
        backdrop.remove();
        openEl = null;
    };
    const run = (r: Row | undefined) => {
        if (!r || !r.enabled) return;
        close();
        const i = recent.indexOf(r.cmd.id);
        if (i >= 0) recent.splice(i, 1);
        recent.unshift(r.cmd.id);
        if (recent.length > 6) recent.pop();
        Commands.run(r.cmd.id);
    };
    const select = (i: number) => {
        if (!shown.length) return;
        sel = (i + shown.length) % shown.length;
        Array.prototype.forEach.call(list.children, (el: HTMLElement, k: number) => el.classList.toggle('sel', k === sel));
        const el = list.children[sel] as HTMLElement | undefined;
        if (el) el.scrollIntoView({ block: 'nearest' });
    };
    const update = () => {
        const q = input.value;
        const scored: Array<{ r: Row; s: number; i: number }> = [];
        rows.forEach((r, i) => {
            const s = matchScore(q, r.cmd.title, r.path);
            if (s === null) return;
            const ri = q.trim() ? -1 : recent.indexOf(r.cmd.id);
            scored.push({ r, s: ri >= 0 ? ri - 100 : s, i });
        });
        scored.sort((a, b) => a.s - b.s || a.i - b.i);
        shown = scored.map(x => x.r);
        list.innerHTML = '';
        shown.forEach((r, k) => {
            const item = document.createElement('div');
            item.className = 'cmdp-item' + (r.enabled ? '' : ' disabled');
            const left = document.createElement('div');
            left.className = 'cmdp-text';
            left.appendChild(Object.assign(document.createElement('span'), { className: 'cmdp-title', textContent: r.cmd.title }));
            if (r.path) left.appendChild(Object.assign(document.createElement('span'), { className: 'cmdp-path', textContent: r.path }));
            item.appendChild(left);
            if (r.keys) item.appendChild(Object.assign(document.createElement('span'), { className: 'cmdp-keys', textContent: r.keys }));
            item.onmousemove = () => { if (sel !== k) select(k); };
            item.onclick = () => run(r);
            list.appendChild(item);
        });
        if (!shown.length) list.appendChild(Object.assign(document.createElement('div'), { className: 'cmdp-empty', textContent: 'No matching command' }));
        select(0);
    };

    input.addEventListener('input', update);
    input.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'ArrowDown') select(sel + 1);
        else if (e.key === 'ArrowUp') select(sel - 1);
        else if (e.key === 'Enter') run(shown[sel]);
        else if (e.key === 'Escape') close();
        else return;
        e.preventDefault();
        e.stopPropagation();
    });
    // Clicks in the list keep the focus in the field (else app shortcuts would act while the palette is open)
    box.addEventListener('mousedown', e => { if (e.target !== input) e.preventDefault(); });
    backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
    input.addEventListener('blur', () => setTimeout(() => { if (openEl && document.activeElement !== input) close(); }, 0));
    update();
    input.focus();
}

let cssDone = false;
function injectCSS() {
    if (cssDone) return;
    cssDone = true;
    const style = document.createElement('style');
    style.textContent = `
        .cmdp-backdrop { position: fixed; inset: 0; z-index: 3000; background: rgba(0,0,0,0.25); }
        .cmdp { position: absolute; top: 12vh; left: 50%; transform: translateX(-50%); width: min(560px, 92vw); background: #252526;
            border: 1px solid #3e3e42; box-shadow: 0 8px 24px rgba(0,0,0,0.5); display: flex; flex-direction: column; }
        .cmdp-input { margin: 8px; padding: 7px 9px; background: #1e1e1e; color: #eee; border: 1px solid #007acc; outline: none; font-size: 14px; }
        .cmdp-list { max-height: 52vh; overflow-y: auto; padding-bottom: 4px; }
        .cmdp-item { display: flex; align-items: center; justify-content: space-between; padding: 6px 12px; cursor: pointer; color: #ccc; font-size: 13px; }
        .cmdp-item.sel { background: #04395e; color: #fff; }
        .cmdp-item.disabled { color: #666; cursor: default; }
        .cmdp-text { display: flex; align-items: baseline; gap: 10px; min-width: 0; overflow: hidden; white-space: nowrap; }
        .cmdp-path { color: #888; font-size: 11px; overflow: hidden; text-overflow: ellipsis; }
        .cmdp-keys { color: #999; font-size: 12px; margin-left: 16px; white-space: nowrap; }
        .cmdp-empty { padding: 10px 12px; color: #888; font-size: 13px; }
    `;
    document.head.appendChild(style);
}

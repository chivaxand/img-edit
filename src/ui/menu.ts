// Top menu bar, built from the command table (core/commands.ts): every command with `menu` becomes an item in its
// path; the shortcut shows on the right, disabled commands are greyed and checked ones get a mark (states are read
// when a root opens). Filters become commands here (`filter.<id>`, from FilterDef.menu).
import { App } from '~/app';
import { Filters } from '~/core/filter-registry';
import { Commands } from '~/core/commands';

export interface MenuItemDef {
    label?: string;
    type?: 'separator';
    /** Command id of a leaf item */
    command?: string;
    items?: MenuItemDef[];
    submenu?: MenuItemDef[];
    order?: number;
}

/** Built items of the open root: refreshed from their commands when it opens */
interface BuiltItem { el: HTMLElement; id: string; check: HTMLElement | null; key: HTMLElement }

export const Menu = {
    // Roots in bar order and fixed submenus / separators; command items are merged in by `init`
    structure: [
        { label: 'File', items: [] },
        { label: 'Edit', items: [] },
        { label: 'Select', items: [] },
        { label: 'Transform', items: [] },
        { label: 'Generate', items: [] },
        { label: 'Analyze', items: [] },
        {
            label: 'Filter',
            items: [
                { label: 'Blur', submenu: [], order: 1 },
                { label: 'Denoise', submenu: [], order: 2 },
                { label: 'Enhance', submenu: [], order: 3 },
                { label: 'Edge Detection', submenu: [], order: 4 },
                { label: 'Segmentation', submenu: [], order: 5 },
                { label: 'Photo', submenu: [], order: 6 },
                { label: 'Stylize', submenu: [], order: 7 },
                { label: 'Distort', submenu: [], order: 8 }
            ]
        },
        { label: 'Tone', items: [{ type: 'separator', order: 3 }, { type: 'separator', order: 10 }] },
        { label: 'Color', items: [{ type: 'separator', order: 100 }] },
        { label: 'Layer', items: [] },
        { label: 'Script', items: [] }
    ] as MenuItemDef[],

    activeRoot: null as HTMLElement | null,
    built: new Map<HTMLElement, BuiltItem[]>(),

    /** Puts an item into the menu path ('Filter/Blur'), creating missing nodes; a list sorts by order, then label. */
    insert(path: string, item: MenuItemDef, order = 1000) {
        const parts = path.split('/');
        let list = this.structure;
        parts.forEach((part, i) => {
            let node = list.find(x => x.label === part);
            if (!node) {
                node = i === 0 ? { label: part, items: [] } : { label: part, submenu: [] };
                list.push(node);
            }
            if (!node.items && !node.submenu) node.submenu = [];
            list = (node.items || node.submenu)!;
        });
        item.order = order;
        list.push(item);
        list.sort((a, b) => {
            const oa = a.order !== undefined ? a.order : 1000, ob = b.order !== undefined ? b.order : 1000;
            return oa !== ob ? oa - ob : (a.label || '').localeCompare(b.label || '');
        });
    },

    /** Registers filter commands, merges every menu command into the structure and builds the bar. */
    init(runFilter: (id: string) => void) {
        Object.keys(Filters.registry).forEach(id => {
            const def = Filters.registry[id];
            if (def.menu) Commands.register({ id: 'filter.' + id, title: def.menu.label || def.name, menu: { path: def.menu.path, order: def.menu.order },
                enabled: () => !!App.utils.getActive(), run: () => runFilter(id) });
        });
        Commands.all().forEach(c => { if (c.menu) this.insert(c.menu.path, { label: c.title, command: c.id }, c.menu.order); });
        Commands.verifyApi();

        this.injectCSS();
        const container = document.getElementById('app-header')!;
        const menuBar = document.createElement('div');
        menuBar.className = 'menu-bar';
        document.addEventListener('click', e => {
            if (!menuBar.contains(e.target as Node)) this.closeAll();
        });
        this.structure.forEach(root => {
            const built: BuiltItem[] = [];
            const rootEl = this.createItem(root, true, built, false);
            this.built.set(rootEl, built);
            menuBar.appendChild(rootEl);
        });
        container.insertBefore(menuBar, container.children[1]);

        // Expose globally for console debugging
        (window as any).Menu = Menu;
    },

    print() {
        console.log(JSON.stringify(this.structure, null, 2));
    },

    createItem(def: MenuItemDef, isRoot: boolean, built: BuiltItem[], checkColumn: boolean): HTMLElement {
        const el = document.createElement('div');
        el.className = def.type === 'separator' ? 'menu-separator' : 'menu-item';
        if (def.type === 'separator') return el;

        const children = def.items || def.submenu;
        if (isRoot) el.textContent = def.label || '';
        else {
            const check = checkColumn ? el.appendChild(Object.assign(document.createElement('span'), { className: 'menu-check' })) : null;
            el.appendChild(Object.assign(document.createElement('span'), { className: 'menu-label', textContent: def.label || '' }));
            if (def.command) {
                const key = el.appendChild(Object.assign(document.createElement('span'), { className: 'menu-key', textContent: Commands.keyText(def.command) }));
                built.push({ el, id: def.command, check, key });
                const id = def.command;
                el.onclick = (e) => {
                    e.stopPropagation();
                    if (!Commands.isEnabled(id)) return;
                    this.closeAll();
                    Commands.run(id);
                };
            }
        }

        if (children) {
            el.classList.add('has-submenu');
            const drop = document.createElement('div');
            drop.className = 'menu-dropdown';
            const checks = children.some(c => !!c.command && !!(Commands.get(c.command) || {} as any).checked);
            children.forEach(sub => drop.appendChild(this.createItem(sub, false, built, checks)));
            el.appendChild(drop);

            if (isRoot) {
                el.onclick = (e) => {
                    e.stopPropagation();
                    if (this.activeRoot === el) this.closeAll();
                    else this.openRoot(el);
                };
                el.onmouseenter = () => {
                    if (this.activeRoot && this.activeRoot !== el) this.openRoot(el);
                };
            }
        }
        return el;
    },

    /** Reads enabled / checked / shortcut (the user may change it) of every command item under the root */
    refresh(rootEl: HTMLElement) {
        (this.built.get(rootEl) || []).forEach(b => {
            b.el.classList.toggle('disabled', !Commands.isEnabled(b.id));
            b.key.textContent = Commands.keyText(b.id);
            if (b.check) b.check.textContent = Commands.isChecked(b.id) ? '✓' : '';
        });
    },

    openRoot(el: HTMLElement) {
        this.closeAll();
        this.refresh(el);
        this.activeRoot = el;
        el.classList.add('open');
    },

    closeAll() {
        if (this.activeRoot) {
            this.activeRoot.classList.remove('open');
            this.activeRoot = null;
        }
    },

    injectCSS() {
        const style = document.createElement('style');
        style.textContent = `
            .menu-bar { display: flex; height: 100%; align-items: center; margin-left: 10px; }
            .menu-item { position: relative; padding: 0 10px; height: 30px; display: flex; align-items: center; cursor: pointer; color: #ccc; font-size: 13px; }
            .menu-item:hover { background: #333; color: #fff; }
            .menu-item.open { background: #333; color: #fff; }
            .menu-item.disabled { color: #666; cursor: default; }
            .menu-item.disabled:hover { background: transparent; color: #666; }
            .menu-separator { height: 1px; background: #444; margin: 4px 0; }
            .menu-dropdown { display: none; position: absolute; top: 100%; left: 0; background: #252526; border: 1px solid #3e3e42; min-width: 190px; z-index: 2000; box-shadow: 0 4px 6px rgba(0,0,0,0.3); padding: 4px 0; }

            /* Root Menu Logic */
            .menu-item.open > .menu-dropdown { display: block; }

            /* Items: [check] label ... shortcut; nested submenus open on hover */
            .menu-dropdown .menu-item { padding: 6px 15px; height: auto; white-space: nowrap; }
            .menu-label { flex: 1; }
            .menu-check { width: 16px; flex: none; color: #4fc1ff; }
            .menu-key { margin-left: 28px; color: #888; font-size: 12px; }
            .menu-key:empty { display: none; }
            .menu-item.disabled .menu-key { color: #555; }
            .menu-dropdown .menu-item.has-submenu:after { content: '▸'; margin-left: 10px; color: #888; }
            .menu-dropdown .menu-item > .menu-dropdown { top: 0; left: 100%; margin-left: -1px; }
            .menu-dropdown .menu-item:hover > .menu-dropdown { display: block; }
        `;
        document.head.appendChild(style);
    }
};

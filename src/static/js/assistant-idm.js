// The IDM Locator's marks and swap list (src/assistant_areas/idm.py).
// Written as app-assistant.js says.
import { colorOk, count, forPerson } from './hand-controls.js';
import { DEFAULT_COLOR, idmApplyMark, idmBlockOf, idmClearQuestion, idmLockedBy, idmMarkCount, idmMarkGroups, idmSwappedCount, idmSwappedGroups } from './idm-core.js';

const marks = (l) => idmMarkCount(l) + idmSwappedCount(l);

// A screen of a group is held by a member's lock here, as by hand.
function free(ctx, list) {
    const held = list.flatMap(l => idmLockedBy(ctx.app.project, l));
    if (held.length) ctx.refuseLocked([...new Set(held)]);
}

function swapRows(groups, ids, swapped) {
    return groups.flatMap(g => g.rows).filter(r => ids.has(r.layer.id)).map(r => ({
        screen: r.layer.name, screen_id: r.layer.id, column: r.panel.col + 1, row: r.panel.row + 1, module_column: r.mx + 1, module_row: r.my + 1,
        cabinet: r.cabinet, module: r.module, mark: r.style, color: r.color.toUpperCase(), swapped,
    }));
}

export const tools = {
    get_swap_list(args, ctx) {
        const r = window.canvasRenderer;
        const p = ctx.app.project;
        const list = ctx.screens(args);
        const ids = new Set(list.map(l => l.id));
        const rows = [...(args.show === 'swapped' ? [] : swapRows(idmMarkGroups(r, p), ids, false)),
                      ...(args.show === 'to_swap' ? [] : swapRows(idmSwappedGroups(r, p), ids, true))];
        return {
            ...ctx.page(rows, args, 'modules', x => x),
            screens: list.filter(l => args.screens || marks(l)).slice(0, 100).map(l => {
                const n = r.idmCounts(l);
                return { ...ctx.ref(l), modules_across: n.x, modules_down: n.y, to_swap: idmMarkCount(l), swapped: idmSwappedCount(l) };
            }),
        };
    },

    mark_modules(args, ctx) {
        const app = ctx.app;
        const r = window.canvasRenderer;
        const { list: [layer] } = ctx.editable({ screens: [args.screen] });
        free(ctx, [layer]);
        colorOk(ctx, args.color, 'color');
        const { mark } = args;
        if (args.color && mark !== 'color' && mark !== 'x') ctx.refuse(`color goes with mark "color" or "x", not "${mark}".`);
        const drawn = mark === 'color' || mark === 'x';
        if (drawn || mark === 'none') {
            if (app._idmSwapLit()) ctx.refuse('Swap mode or Whole wall is on in the IDM Locator, and marks are held while it is. Ask the person to turn it off.');
        }
        const n = r.idmCounts(layer);
        const seen = r._idmVisibleLookup(layer);
        const at = new Map((layer.panels || []).map(p => [`${p.col},${p.row}`, p]));
        const block = idmBlockOf(r, layer);
        const swapped = block.swapped || {};
        const want = { style: mark, color: String(args.color || DEFAULT_COLOR).toLowerCase() };
        const keys = [], items = [];
        args.modules.forEach(m => {
            const where = `Cabinet column ${m.column}, row ${m.row}`;
            const panel = at.get(`${m.column - 1},${m.row - 1}`);
            if (!panel) ctx.refuse(`${where}: ${layer.name} is ${layer.columns} cabinets across and ${layer.rows} down.`);
            const cells = r.idmModuleCells(layer, panel, n.x, n.y, seen);
            if (!cells.length) ctx.refuse(`${where} is hidden or blank, so it has no modules.`);
            const hit = cells.filter(c => (m.module_column ?? c.mx + 1) === c.mx + 1 && (m.module_row ?? c.my + 1) === c.my + 1);
            if (!hit.length) ctx.refuse(`${where} has no module in column ${m.module_column ?? 'any'}, row ${m.module_row ?? 'any'}: its cabinets have ${n.x} across and ${n.y} down.`);
            hit.forEach(c => {
                const key = r.idmCellKey(panel, c);
                const is = block.marks[key];
                const whole = m.module_column === undefined || m.module_row === undefined;
                if (mark === 'swapped' && !is) { if (whole || swapped[key]) return; ctx.refuse(`${where}, module column ${c.mx + 1}, row ${c.my + 1} has no mark, so there is nothing to check off.`); }
                if (mark === 'not_swapped' && !swapped[key]) { if (whole || is) return; ctx.refuse(`${where}, module column ${c.mx + 1}, row ${c.my + 1} is not on the swapped list.`); }
                if (mark === 'none' && !is) return;
                if (drawn && is && is.style === want.style && is.color === want.color) return;
                if (keys.includes(key)) return;
                keys.push(key);
                items.push({ column: m.column, row: m.row, module_column: c.mx + 1, module_row: c.my + 1 });
            });
        });
        const say = { color: 'Mark', x: 'Mark', none: 'Clear the marks of', swapped: 'Check off', not_swapped: 'Put back' }[mark];
        return {
            label: `${say} ${items.length} module${items.length === 1 ? '' : 's'} on ${layer.name}`, items, refused: [],
            async apply() {
                if (drawn || mark === 'none') {
                    const l = ctx.screen(layer.id);
                    const own = app._idmEnsureBlock(l);
                    keys.forEach(k => idmApplyMark(own, k, drawn ? 'mark' : 'clear', want.style, want.color));
                    app.updateLayers([l], true, drawn ? 'Mark Modules' : 'Clear Module Marks');
                    r.render();
                } else {
                    for (const k of keys) { app._idmSetSwapped(layer.id, k, mark === 'swapped'); await ctx.settled(); }
                }
                await ctx.settled();
                const now = ctx.screen(layer.id).idm || {};
                const ok = (k) => (mark === 'none' ? !(now.marks || {})[k] : mark === 'swapped' ? !!(now.swapped || {})[k] : !!(now.marks || {})[k]);
                if (!keys.every(ok)) ctx.refuse('The app did not keep all of those marks.');
            },
        };
    },

    set_modules(args, ctx) {
        const app = ctx.app;
        const r = window.canvasRenderer;
        const { list, refused } = ctx.editable(args);
        if (!args.across && !args.down) ctx.refuse('Say how many: across, down or both.');
        const todo = list.map(layer => {
            const is = r.idmCounts(layer);
            return { layer, is, nx: args.across ?? is.x, ny: args.down ?? is.y };
        }).filter(c => c.nx !== c.is.x || c.ny !== c.is.y);
        free(ctx, todo.map(c => c.layer));
        const losing = todo.map(c => c.layer).filter(marks);
        return {
            label: `Modules of ${count(todo.map(c => c.layer))}`, refused,
            items: todo.map(c => ({ ...ctx.ref(c.layer), from_to: [[c.is.x, c.is.y], [c.nx, c.ny]] })),
            ...(losing.length ? { ask: { kind: 'clear_marks', message: forPerson(() => app._idmModulesQuestion(losing, losing.reduce((sum, l) => sum + marks(l), 0))) } } : {}),
            async apply() {
                app._idmSetModules(todo.map(c => ({ ...c, layer: ctx.screen(c.layer.id) })));
                await ctx.settled();
                todo.forEach(c => {
                    const now = r.idmCounts(ctx.screen(c.layer.id));
                    if (now.x !== c.nx || now.y !== c.ny) ctx.refuse(`${c.layer.name}: the app kept ${now.x} by ${now.y} modules.`);
                });
            },
        };
    },

    clear_marks(args, ctx) {
        const app = ctx.app;
        const r = window.canvasRenderer;
        const { list, refused } = ctx.editable(args);
        const todo = list.filter(marks);
        free(ctx, todo);
        return {
            label: `Clear the marks of ${count(todo)}`, refused,
            items: todo.map(l => ({ ...ctx.ref(l), to_swap: idmMarkCount(l), swapped: idmSwappedCount(l) })),
            ask: { kind: 'clear_marks', message: forPerson(() => idmClearQuestion(app.project, r, todo)) },
            async apply() {
                app._idmClearLayers(todo.map(l => ctx.screen(l.id)), 'Clear Screen Marks');
                await ctx.settled();
            },
        };
    },
};

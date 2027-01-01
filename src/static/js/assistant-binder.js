// The binder (src/assistant_areas/binder.py): what it prints, its title
// block, its revisions and its pages, by the actions of the Export dialog and
// Show Paperwork. Written as app-assistant.js says.
import { count, en } from './fiber-tree.js';
import { findPage, pageSay, planPages, unitsOf } from './paper-pages.js';

// A sheet's name here, and the app's own.
const SHEETS = { cover: 'cover', facts: 'facts', pull_sheet: 'pull', hardware: 'hardware', simple_maps: 'simpleMaps', wiring: 'wiring',
                 fiber: 'fiber', header_footer: 'rigging', network: 'network' };
const ORDERS = { name: 'alpha', list: 'layers', list_up: 'layers-up', first_port: 'data', first_circuit: 'power' };
const SIDES = { power: 'power', data: 'data', header_footer: 'rigging' };
const back = (table, value) => Object.keys(table).find(k => table[k] === value);

// Each screen group that can print as one sheet or a sheet a screen: its
// names are set to Both, or its bars are.
function groupSheets(app) {
    const answers = app.getBinderInfo().groupSheets;
    const out = [];
    for (const g of app._bGroupPlans({ groupSheets: answers }).values()) {
        for (const side of ['power', 'data']) if (g.asks[side]) out.push({ id: g.id, name: g.name, side, prints: g.mode[side] });
    }
    for (const g of app._bRigGroupPlans({ groupSheets: answers }).values()) {
        if (g.asks) out.push({ id: g.id, name: g.name, side: 'header_footer', prints: g.mode });
    }
    return out;
}

function settings(app) {
    const c = app.binderChoices();
    const info = app.getBinderInfo();
    return {
        mode: c.mode, colors: c.palette === 'printer' ? 'printer' : 'color', maps: c.maps,
        sheets: Object.fromEntries(Object.entries(SHEETS).map(([k, own]) => [k, c[own]])),
        language: c.lang || 'the app\'s own', qr_code: c.fiberCode === true, ...(c.fiberCodeIp ? { qr_address: c.fiberCodeIp } : {}),
        view: info.view, screen_order: back(ORDERS, info.screenOrder),
        group_sheets: groupSheets(app).map(({ name, side, prints }) => ({ group: name, side, prints })),
        title_block: { venue: info.venue, dates: info.dates, designer: info.designer, project_manager: info.projectManager, drafter: info.drafter },
        paper: { sheet: app.getBinderSheet(), frame_and_title_block: app.getBinderTitleBlock() },
        revision: app.getPullSheetSettings().rev,
        revisions: info.revisions.map(r => ({ no: r.no, revision: r.rev, date: r.date, by: r.by, note: r.description })),
    };
}

// The choices a call asks for, as the show keeps them, or null where they
// are as they were.
function choicesOf(ctx, set) {
    const app = ctx.app;
    const now = app.binderChoices();
    const c = { ...now };
    delete c.saved;
    if (set.mode) c.mode = set.mode;
    if (set.colors) c.palette = set.colors === 'printer' ? 'printer' : 'colour';
    if (set.maps) c.maps = set.maps;
    for (const [k, on] of Object.entries(set.sheets || {})) c[SHEETS[k]] = on;
    if (set.qr_code !== undefined) c.fiberCode = set.qr_code;
    if (set.qr_address !== undefined) {
        const why = set.qr_address && app.fiberCodeIpProblem(set.qr_address);
        if (why) ctx.refuse(`set.qr_address: ${lrdI18n.toEnglish(why)}`);
        c.fiberCodeIp = set.qr_address || undefined;
    }
    if (set.language !== undefined) {
        const codes = [...document.getElementById('export-language').options].map(o => o.value).filter(Boolean);
        if (set.language && !codes.includes(set.language)) ctx.refuse(`set.language: "${set.language}" was sent; "" (the app's own) or one of ${codes.join(', ')} is allowed.`);
        c.lang = set.language || undefined;
    }
    if (c.mode === 'simple' && !c.simpleMaps && !c.wiring) {
        ctx.refuse('A Simple binder prints the maps (simple_maps), the wiring drawings (wiring) or both. Leave one of them on.');
    }
    const opts = { ...c, scope: { kind: 'show' }, sides: { power: c.maps !== 'data', data: c.maps !== 'power' } };
    return JSON.stringify(app._binderChoicesOf(opts)) === JSON.stringify(app._binderChoicesOf({
        ...now, sides: { power: now.maps !== 'data', data: now.maps !== 'power' } })) ? null : opts;
}

// Show Paperwork, where it is open, shows what was done.
const redraw = (app) => app._paperworkEdited();

// The pages in English, as they stand.
const readPages = async (ctx) => {
    const { all } = await planPages(ctx, { lang: 'en' });
    return { all, units: unitsOf(all) };
};

export const tools = {
    async get_binder(args, ctx) {
        const app = ctx.app;
        const part = args.part || 'settings';
        if (part === 'settings') return en(() => settings(app));
        const { units } = await readPages(ctx);
        const parts = (u) => {
            const made = u.sheets[0].combined;
            return made ? { combines: made.members.map(m => m.title || m.sheetTitle || m.unit) } : {};
        };
        return ctx.page(units, args, 'pages', u => ({ ...pageSay(u), ...parts(u) }));
    },

    set_binder(args, ctx) {
        const app = ctx.app;
        const { set } = args;
        if (!Object.keys(set).length) ctx.refuse('set: say what to change.');
        const items = [], work = [];
        const choices = choicesOf(ctx, set);
        if (choices) {
            const before = settings(app);
            for (const k of ['mode', 'colors', 'maps', 'language', 'qr_code', 'qr_address']) {
                if (set[k] !== undefined && set[k] !== before[k]) items.push({ setting: k, from_to: [before[k] === undefined ? null : before[k], set[k]] });
            }
            for (const [k, on] of Object.entries(set.sheets || {})) if (on !== before.sheets[k]) items.push({ setting: `sheets.${k}`, from_to: [before.sheets[k], on] });
            work.push(() => {
                app._stageBinderChoices(choices);
                app.saveState('Remember Binder Sheets');
                app._persistBinderInfo();
                app._seedBinderChoices();
            });
        }
        const info = app.getBinderInfo();
        const field = (name, path, from, to) => {
            if (to === undefined || from === String(to).trim()) return;
            items.push({ setting: name, from_to: [from, to] });
            work.push(() => app.setBinderField(path, to));
        };
        field('view', 'view', info.view, set.view);
        field('screen_order', 'screenOrder', info.screenOrder, set.screen_order && ORDERS[set.screen_order]);
        for (const k of ['venue', 'dates', 'designer', 'drafter']) field(k, k, info[k], set[k]);
        for (const [k, v] of Object.entries(set.project_manager || {})) field(`project_manager.${k}`, `projectManager.${k}`, info.projectManager[k], v);
        const all = groupSheets(app);
        for (const [i, g] of (set.group_sheets || []).entries()) {
            const mine = all.filter(x => x.side === g.side);
            if (!mine.length) {
                ctx.refuse(`set.group_sheets[${i}]: no screen group asks that on its ${g.side} sheets. It is asked where the tab's names are set to Both and the group is wired as one.`);
            }
            const at = ctx.find(mine, g.group, `screen group with that choice on its ${g.side} sheets`);
            if (at.prints === g.prints) continue;
            items.push({ setting: 'group_sheets', group: at.name, side: g.side, from_to: [at.prints, g.prints] });
            work.push(() => app.setBinderGroupSheet(at.id, SIDES[g.side], g.prints));
        }
        return { label: 'Set the binder', items, refused: [], apply() { work.forEach(fn => fn()); redraw(app); } };
    },

    set_binder_revision(args, ctx) {
        const app = ctx.app;
        const rev = args.revision.trim();
        if (!rev) ctx.refuse('revision: that is empty.');
        const list = app.getBinderInfo().revisions;
        const now = app.getPullSheetSettings().rev;
        const at = list.map(r => r.rev).lastIndexOf(rev);
        const noted = args.note !== undefined && (at < 0 || list[at].description !== args.note.trim());
        const logged = at >= 0;
        if (noted && !logged && now === rev) {
            ctx.refuse(`The show is on revision ${rev}, and its first binder export writes that row in the list. Send a new revision, or export first.`);
        }
        return {
            label: `Set revision ${rev}`,
            items: now === rev && !noted ? [] : [{ revision: rev, from: now, ...(noted ? { note: args.note } : {}), new_row: !logged }], refused: [],
            apply() {
                // (what the person typed in the dialog's note is theirs)
                const note = document.getElementById('export-binder-revision-note');
                const typed = note ? note.value : '';
                if (note) note.value = '';
                try { app.commitBinderRev(rev); } finally { if (note) note.value = typed; }
                const i = app.getBinderInfo().revisions.map(r => r.rev).lastIndexOf(rev);
                if (noted && i >= 0) app.editBinderRevision(i, 'description', args.note);
                redraw(app);
            },
        };
    },

    update_binder_revisions(args, ctx) {
        const app = ctx.app;
        const list = app.getBinderInfo().revisions;
        const seen = new Set();
        const fields = { date: 'date', by: 'by', note: 'description' };
        const jobs = args.updates.map((u, i) => {
            const row = list[u.no - 1];
            if (!row) ctx.refuse(`updates[${i}].no: there is no revision row ${u.no}; the list has ${list.length}.`);
            if (seen.has(u.no)) ctx.refuse(`updates[${i}]: row ${u.no} is named twice. Send one entry a row.`);
            seen.add(u.no);
            const sent = Object.keys(fields).filter(k => u[k] !== undefined);
            if (u.remove ? sent.length : !sent.length) ctx.refuse(`updates[${i}]: send date, by or note, or remove: true by itself.`);
            return { u, row, sent: sent.filter(k => row[fields[k]] !== u[k].trim()) };
        }).filter(j => j.u.remove || j.sent.length);
        return {
            label: 'Change the binder\'s revisions',
            items: jobs.map(j => ({ no: j.u.no, revision: j.row.rev, ...Object.fromEntries(j.sent.map(k => [k, j.u[k]])), ...(j.u.remove ? { removed: true } : {}) })),
            refused: [],
            apply() {
                for (const j of jobs) for (const k of j.sent) app.editBinderRevision(j.u.no - 1, fields[k], j.u[k]);
                jobs.filter(j => j.u.remove).sort((a, b) => b.u.no - a.u.no).forEach(j => app.removeBinderRevision(j.u.no - 1));
                redraw(app);
            },
        };
    },

    async arrange_binder_pages(args, ctx) {
        const app = ctx.app;
        const ways = ['moves', 'remove', 'put_back'].filter(k => args[k] !== undefined);
        if (args.reset ? ways.length : !ways.length) ctx.refuse('Send moves, remove or put_back, or reset: true by itself.');
        if (args.reset) {
            const has = app._binderHasPageEdits(app.getBinderPageEdits());
            return {
                label: 'Reset the binder\'s page order', items: has ? [{ reset: true }] : [], refused: [],
                apply() { app.resetBinderPageOrder(); redraw(app); },
            };
        }
        const { all, units } = await readPages(ctx);
        const moves = (args.moves || []).map((m, i) => {
            const spots = ['before', 'after', 'to'].filter(k => m[k] !== undefined);
            if (spots.length !== 1) ctx.refuse(`moves[${i}]: send one of before, after or to.`);
            const page = findPage(ctx, units, m.page);
            if (page.removed) ctx.refuse(`moves[${i}]: ${page.name} is not in the binder. Put it back first.`);
            if (m.to) return { page, to: m.to };
            const at = findPage(ctx, units, m[spots[0]]);
            if (at === page) ctx.refuse(`moves[${i}]: a page cannot go ${spots[0]} itself.`);
            return { page, [spots[0]]: at };
        });
        const take = (args.remove || []).map(p => findPage(ctx, units, p)).filter(u => !u.removed);
        const put = (args.put_back || []).map(p => findPage(ctx, units, p)).filter(u => u.removed);
        return {
            label: !moves.length && !put.length ? `Take ${count(take.length, 'binder page')} out` : 'Arrange the binder\'s pages',
            items: [...put.map(u => ({ page: u.name, put_back: true })),
                    ...moves.map(m => ({ page: m.page.name, ...(m.to ? { to: m.to } : m.before ? { before: m.before.name } : { after: m.after.name }) })),
                    ...take.map(u => ({ page: u.name, removed: true }))],
            refused: [],
            apply() {
                put.forEach(u => app.putBackBinderPage(u.id, all));
                for (const m of moves) {
                    if (!m.to) { app.moveBinderPage(m.page.id, m.before ? { before: m.before.id } : { after: m.after.id }, all); continue; }
                    const keys = [...new Set(all.map(p => p.unit))];
                    const saved = app.getBinderPageEdits();
                    const order = app._bApplyMoves(keys, saved.moves).filter(k => !saved.removed.includes(k) && k !== m.page.id);
                    if (order.length) app.moveBinderPage(m.page.id, m.to === 'start' ? { before: order[0] } : { after: order[order.length - 1] }, all);
                }
                if (take.length) app.removeBinderPages(take.map(u => u.id), all);
                redraw(app);
            },
        };
    },

    async combine_binder_pages(args, ctx) {
        const app = ctx.app;
        const { units } = await readPages(ctx);
        const pages = [...new Set(args.pages.map(p => findPage(ctx, units, p)))];
        const out = pages.find(u => u.removed);
        if (out) ctx.refuse(`${out.name} is not in the binder. Put it back first.`);
        const keys = pages.map(u => u.id);
        const tried = app.binderCombinePages(keys, { shrink: args.shrink === true, look: true });
        if (!tried.ok) ctx.refuse(`${lrdI18n.toEnglish(tried.message)}${tried.shrinkOffer ? ' With shrink: true they are drawn smaller to fit.' : ''}`);
        return {
            label: `Put ${count(pages.length, 'binder page')} on one`,
            items: [{ pages: pages.map(u => u.name), shrunk: tried.shrunk }],
            refused: tried.message ? [{ why: lrdI18n.toEnglish(tried.message) }] : [],
            apply() {
                const done = app.binderCombinePages(keys, { shrink: args.shrink === true });
                if (!done.ok) ctx.refuse(lrdI18n.toEnglish(done.message));
                redraw(app);
            },
        };
    },

    async split_binder_pages(args, ctx) {
        const app = ctx.app;
        const { units } = await readPages(ctx);
        const pages = [...new Set(args.pages.map(p => findPage(ctx, units, p)))];
        const whole = pages.find(u => u.kind !== 'combined');
        if (whole) ctx.refuse(`${whole.name} is one page already. Only pages put together with combine_binder_pages split.`);
        return {
            label: `Split ${count(pages.length, 'binder page')}`, items: pages.map(u => ({ page: u.name })), refused: [],
            apply() {
                if (!app.splitBinderPages(pages.map(u => u.id)).ok) ctx.refuse('The app did not split that page.');
                redraw(app);
            },
        };
    },

    async set_binder_paper(args, ctx) {
        const app = ctx.app;
        if (args.sheet === undefined && args.frame_and_title_block === undefined) ctx.refuse('Say what to change: sheet or frame_and_title_block.');
        if (args.sheet !== undefined) await app.setBinderSheet(args.sheet);
        if (args.frame_and_title_block !== undefined) await app.setBinderTitleBlock(args.frame_and_title_block);
        app.syncBinderControls();
        redraw(app);
        return { sheet: app.getBinderSheet(), frame_and_title_block: app.getBinderTitleBlock() };
    },
};

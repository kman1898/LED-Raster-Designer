// The pull sheet (src/assistant_areas/pullsheet.py), edited by the actions of
// the app's own editor (app-pull-sheet-editor.js, app-pull-list.js). Written
// as app-assistant.js says.
import { CABLE_STOCK_ALL, CABLE_STOCK_FIBER, CABLE_STOCK_KINDS } from './app-cable-units.js';
import { count, en } from './fiber-tree.js';

const FIELDS = ['qty', 'label', 'notes'];
const unitWord = (app) => (app.cableUnit() === 'm' ? 'meters' : 'feet');

// Every row of every position: what the show says (`engine`), the person's
// edit of it, the rows typed in by hand, and the edits whose row the show no
// longer has (`gone`).
function readSheet(app) {
    const engine = app.buildPullList();
    const edits = app.getPullSheetEdits(engine);
    const positions = engine.positions.map(p => {
        const key = app.pullPositionKey(p);
        const pe = edits.positions[key] || { rows: [], added: [] };
        const rows = p.rows.map(r => {
            const id = app.pullRowKey(r);
            return { id, posKey: key, position: p.name, engine: r, edit: pe.rows.find(e => e.key === id) || null, type: r.type, length: r.length || '' };
        });
        pe.added.forEach((a, i) => rows.push({ id: `added:${i}`, posKey: key, position: p.name, index: i, added: a, type: a.type, length: a.length || '' }));
        return { id: key, name: p.name, rows };
    });
    const names = new Map(positions.map(p => [p.id, p]));
    for (const s of app.pullSheetStaleEdits(engine)) {
        const at = names.get(s.positionKey);
        const [type, length] = app._pullStaleKeyText(s.key, []);
        const row = { id: s.key, posKey: s.positionKey, position: at ? at.name : '(no longer in the show)', gone: true, edit: s.edit, type, length };
        if (at) at.rows.push(row);
        else {
            const old = { id: s.positionKey, name: row.position, rows: [row] };
            names.set(s.positionKey, old);
            positions.push(old);
        }
    }
    return positions;
}

const has = (edit, f) => !!edit && edit[f] !== undefined && edit[f] !== null;

// A row as the sheet prints it, and what the show itself says where that was
// changed by hand.
function say(app, r) {
    const from = r.added || r.engine || {};
    const now = Object.fromEntries(FIELDS.map(f => [f, has(r.edit, f) ? r.edit[f] : from[f]]));
    const show = r.engine ? Object.fromEntries(FIELDS.filter(f => has(r.edit, f)).map(f => [f, r.engine[f] || ''])) : {};
    return {
        row: r.id, position: r.position, type: app.pullTypeText(r.type), length: r.length,
        ...(r.gone ? Object.fromEntries(FIELDS.filter(f => has(r.edit, f)).map(f => [f, r.edit[f]]))
            : { qty: now.qty, label: now.label || '', notes: now.notes || '' }),
        ...(Object.keys(show).length ? { the_show_says: show } : {}),
        ...(r.added ? { added_by_hand: true } : {}),
        ...(r.edit && r.edit.removed ? { hidden: true } : {}),
        ...(r.gone ? { no_longer_in_the_show: true } : {}),
    };
}

const edited = (r) => !!(r.edit || r.added);

// The open editor shows what was done.
function redraw(app) {
    if (app.isPullSheetEditorOpen()) app.renderPullSheetEditor();
}

const findPosition = (ctx, positions, wanted) => ctx.find(positions, wanted, 'position on the pull sheet');

export const tools = {
    get_pull_sheet(args, ctx) {
        const app = ctx.app;
        return en(() => {
            const unit = unitWord(app);
            if (args.part === 'names') return { unit, ...readNames(app) };
            if (args.part === undefined && args.position === undefined || args.part === 'totals') {
                if (args.position !== undefined) ctx.refuse('The totals are for the whole show: leave position out, or ask for part "positions".');
                const row = (r) => ({ type: app.pullTypeText(r.type), length: r.length, qty: r.qty, label: r.label || '', notes: r.notes || '' });
                return { unit, ...ctx.page(app.buildPullSheet().totals, args, 'rows', row) };
            }
            const all = readSheet(app);
            const at = args.position === undefined ? all : [findPosition(ctx, all, args.position)];
            let rows = at.flatMap(p => p.rows);
            rows = args.part === 'edits' ? rows.filter(edited) : rows.filter(r => !r.gone && !(r.edit && r.edit.removed));
            return { unit, ...ctx.page(rows, args, 'rows', r => say(app, r)) };
        });
    },

    add_pull_sheet_rows(args, ctx) {
        const app = ctx.app;
        const positions = readSheet(app).filter(p => p.rows.some(r => !r.gone) || !p.rows.length);
        if (!positions.length) ctx.refuse('The pull sheet has no position yet: the show has no screens.');
        const jobs = args.add.map((a, i) => {
            const at = a.position === undefined && positions.length === 1 ? positions[0]
                : a.position === undefined ? ctx.refuse(`add[${i}].position: say where it goes: ${positions.slice(0, 20).map(p => p.name).join(', ')}.`)
                    : findPosition(ctx, positions, a.position);
            const type = a.type.trim();
            if (!type) ctx.refuse(`add[${i}].type: that is empty.`);
            return { at, row: { type, length: a.length || '', qty: a.qty || 1, label: a.label || '', notes: a.notes || '' } };
        });
        return {
            label: `Add ${count(jobs.length, 'pull sheet row')}`,
            items: jobs.map(j => ({ position: j.at.name, ...j.row })), refused: [],
            apply() {
                for (const j of jobs) app.addPullSheetRow(j.at.id, j.row);
                redraw(app);
            },
        };
    },

    update_pull_sheet_rows(args, ctx) {
        const app = ctx.app;
        const positions = readSheet(app);
        const seen = new Set();
        const jobs = args.updates.map((u, i) => {
            const at = findPosition(ctx, positions, u.position);
            const row = ctx.find(at.rows, u.row, `row on ${at.name}`, r => `${app.pullTypeText(r.type)} ${r.length}`.trim());
            const field = `updates[${i}]`;
            if (seen.has(row)) ctx.refuse(`${field}: that row is named twice. Send one entry a row.`);
            seen.add(row);
            const set = ['type', 'length', ...FIELDS].filter(f => u[f] !== undefined);
            const ways = ['hidden', 'reset', 'remove'].filter(f => u[f] !== undefined);
            if (!set.length && !ways.length) ctx.refuse(`${field}: say what to change.`);
            if (!row.added) {
                if (u.remove) ctx.refuse(`${field}.remove: the show itself has that row. Hide it with hidden: true.`);
                if (u.type !== undefined || u.length !== undefined) {
                    ctx.refuse(`${field}: type and length come from the show on that row. Change the cable or the gear itself, or hide the row and add one.`);
                }
            } else if (u.hidden !== undefined || u.reset !== undefined) {
                ctx.refuse(`${field}: that row was added by hand. Take it off with remove: true.`);
            }
            if (row.gone && !u.reset) ctx.refuse(`${field}: the show no longer has that row, so only reset: true does something to it.`);
            if (u.reset && (set.length || u.hidden)) ctx.refuse(`${field}: reset takes every edit off the row, so send it by itself.`);
            if (u.remove && set.length) ctx.refuse(`${field}: remove takes the row off, so send it by itself.`);
            if (u.type !== undefined && !u.type.trim()) ctx.refuse(`${field}.type: that is empty.`);
            return { u, row, patch: Object.fromEntries(set.map(f => [f, u[f]])) };
        }).filter(({ u, row, patch }) => {
            const now = { ...(row.engine || row.added), ...(row.edit || {}) };
            return Object.keys(patch).some(f => String(now[f] === undefined ? '' : now[f]) !== String(patch[f]))
                || u.remove || (u.reset && row.edit) || (u.hidden !== undefined && u.hidden !== !!(row.edit && row.edit.removed));
        });
        return {
            label: jobs.length && jobs.every(j => j.u.hidden) ? `Hide ${count(jobs.length, 'pull sheet row')}` : `Change ${count(jobs.length, 'pull sheet row')}`,
            items: jobs.map(({ u, row, patch }) => ({ position: row.position, row: row.id, type: app.pullTypeText(row.type), length: row.length, ...patch,
                ...Object.fromEntries(['hidden', 'reset', 'remove'].filter(f => u[f] !== undefined).map(f => [f, u[f]])) })),
            refused: [],
            apply() {
                for (const { u, row, patch } of jobs) {
                    if (row.added) {
                        if (!u.remove) app.updatePullSheetAddedRow(row.posKey, row.index, patch);
                        continue;
                    }
                    if (u.reset) { app.resetPullSheetRow(row.posKey, row.id); continue; }
                    if (Object.keys(patch).length) app.setPullSheetRowEdit(row.posKey, row.id, patch, row.engine);
                    if (u.hidden === true) app.removePullSheetRow(row.posKey, row.id);
                    if (u.hidden === false) app.restorePullSheetRow(row.posKey, row.id);
                }
                // (from the last one up: taking one off moves the ones after it)
                jobs.filter(j => j.u.remove).sort((a, b) => b.row.index - a.row.index)
                    .forEach(j => app.removePullSheetAddedRow(j.row.posKey, j.row.index));
                redraw(app);
            },
        };
    },

    set_pull_sheet_names(args, ctx) {
        const app = ctx.app;
        const keys = { data_jumper: 'dataJumpName', true1_jumper: 'powerJumpNameTrue1', powercon_jumper: 'powerJumpNamePowercon' };
        const sent = Object.keys(keys).filter(k => args[k] !== undefined);
        if (!sent.length && args.cable_unit === undefined) ctx.refuse('Say what to change.');
        const now = app.getPullSheetSettings();
        const other = app.getPullSheetDefaults();
        const jobs = sent.map(k => ({ name: k, key: keys[k], from: now[keys[k]], to: args[k].trim() || other[keys[k]] })).filter(j => j.from !== j.to);
        const unit = args.cable_unit === undefined ? null : args.cable_unit === 'meters' ? 'm' : 'ft';
        const turn = unit && unit !== app.cableUnit();
        if (turn && app.typedCableLengthCount() > 0) {
            const held = ctx.allScreens.filter(l => app._layerLocked(l));
            if (held.length) ctx.refuseLocked(held);
        }
        return {
            label: 'Change the pull sheet names',
            items: [...jobs.map(j => ({ name: j.name, from_to: [j.from, j.to] })),
                    ...(turn ? [{ name: 'cable_unit', from_to: [unitWord(app), args.cable_unit], lengths_that_keep_their_number: app.typedCableLengthCount() }] : [])],
            refused: [],
            apply() {
                jobs.forEach(j => app.setPullSheetSetting(j.key, j.to));
                if (turn) app.setCableUnit(unit, false);
                redraw(app);
            },
        };
    },

    set_cable_stock(args, ctx) {
        const app = ctx.app;
        const unit = args.unit === undefined ? app.cableUnit() : args.unit === 'meters' ? 'm' : 'ft';
        const before = app.cableStock() || app.normalizeCableStock({});
        const next = JSON.parse(JSON.stringify(before));
        const lists = args.lists || {};
        const kinds = Object.keys(lists);
        if (!kinds.length && args.per_kind === undefined) ctx.refuse('Say what to change: lists, or per_kind.');
        if (args.per_kind !== undefined) next.perKind = args.per_kind;
        for (const k of kinds) next[unit][k] = lists[k];
        const own = kinds.filter(k => CABLE_STOCK_KINDS.includes(k));
        if (own.length && !next.perKind) ctx.refuse(`The show keeps one list for every copper cable ("all"). To give ${own[0]} a list of its own, send per_kind: true too.`);
        const say = (s) => [CABLE_STOCK_ALL, ...CABLE_STOCK_KINDS, CABLE_STOCK_FIBER].filter(k => s[unit][k].length).map(k => `${k} ${s[unit][k].join(', ')}`);
        const clean = app.normalizeCableStock(next);
        const same = JSON.stringify(app._storableCableStock(clean)) === JSON.stringify(app._storableCableStock(before));
        return {
            label: 'Set the cable stock',
            items: same ? [] : [{ unit: unit === 'm' ? 'meters' : 'feet', from: say(before), to: say(clean) }], refused: [],
            apply() {
                app.setCableStock(next);
                redraw(app);
            },
        };
    },
};

function readNames(app) {
    const s = app.getPullSheetSettings();
    const stock = app.cableStock();
    const u = app.cableUnit();
    return {
        names: { data_jumper: s.dataJumpName, true1_jumper: s.powerJumpNameTrue1, powercon_jumper: s.powerJumpNamePowercon },
        cable_stock: stock ? { per_kind: stock.perKind, ...Object.fromEntries(Object.entries(stock[u]).filter(([, v]) => v.length)) } : null,
    };
}

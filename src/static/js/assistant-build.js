// Building the wall (src/assistant_areas/build.py): the panel library, new
// screens, copies, deleting, and the cabinets inside a screen. Written as
// app-assistant.js says.
import { count, forPerson, pick, same, type } from './app-assistant-hand.js';
import { tools as screenTools } from './assistant-screens.js';

const SAVED = 'saved|';
const num = (v) => (Number(v) > 0 ? Number(v) : null);

// One panel of the library as an answer says it.
function panelOut(app, p) {
    return {
        id: app.catalogModelId(p._mfr, p), width_mm: p.width_mm, height_mm: p.height_mm,
        cabinet_width: p.pixels_w ?? null, cabinet_height: p.pixels_h ?? null,
        pitch_mm: num(p.pitch_mm), weight_kg: num(p.weight_kg),
        watts_max: num(p.watts_max), watts_average: num(p.watts_ave), checked: app._isPanelVerified(p),
    };
}

// What a hand's pick of a panel gives a screen.
async function panelData(ctx, id) {
    const app = ctx.app;
    if (id.startsWith(SAVED)) {
        const name = id.slice(SAVED.length);
        const data = await app.fetchPreset(name).catch(() => null);
        if (!data) ctx.refuse(`There is no saved preset called "${name}". search_panels with saved true lists them.`);
        return { ...data, _presetName: name };
    }
    await app._ensurePanelCatalogData();
    const all = app._panelCatalogFlat || [];
    const want = id.trim().toLowerCase();
    const p = all.find(x => app.catalogModelId(x._mfr, x).toLowerCase() === want);
    if (!p) {
        const near = all.filter(x => want.split(/[\s|_]+/).every(w => x._searchKey.replace(/_/g, ' ').includes(w))).slice(0, 5);
        ctx.refuse(`There is no panel "${id}" in the library. ${near.length ? `Is it one of: ${near.map(x => app.catalogModelId(x._mfr, x)).join(', ')}?`
            : 'Find its id with search_panels.'}`);
    }
    if (!(p.pixels_w > 0 && p.pixels_h > 0)) ctx.refuse(`The library has no pixel size for ${id}, so a screen cannot be made of it. Pick another.`);
    return app._pickedPanelPresetData(p);
}
const panelName = (d) => d.panelModelName || d._presetName || null;

const box = (l) => window.canvasRenderer._withTurn('pixel', () => window.canvasRenderer.getLayerFootprintBounds(l));

// What other tools' handlers plan, done here as part of this one.
async function also(ctx, updates) {
    const plan = screenTools.update_screens({ updates }, ctx);
    if (plan.items.length) await plan.apply();
}

// Screens with their own setting of hidden and half cabinets, by number.
function span(list, size) {
    if (!list) return [1, size];
    const at = list.map(n => (n < 0 ? size + 1 + n : n));
    return [Math.min(...at), Math.max(...at)];
}

export const tools = {
    async search_panels(args, ctx) {
        const app = ctx.app;
        const words = (args.query || '').toLowerCase().split(/[\s|_]+/).filter(Boolean);
        const near = (a, b) => b === undefined || Math.abs(Number(a) - b) < 0.051;
        if (args.saved) {
            const all = (await app.fetchPresetEntries()).filter(e => words.every(w => e.name.toLowerCase().includes(w)));
            return ctx.page(all, args, 'panels', e => ({ id: SAVED + e.name, ...e }));
        }
        await app._ensurePanelCatalogData();
        const all = (app._panelCatalogFlat || []).filter(p => words.every(w => p._searchKey.replace(/_/g, ' ').includes(w))
            && near(p.pitch_mm, args.pitch_mm) && near(p.width_mm, args.width_mm) && near(p.height_mm, args.height_mm));
        return ctx.page(all, args, 'panels', p => panelOut(app, p));
    },

    async create_screens(args, ctx) {
        const app = ctx.app;
        const p = app.project;
        if (!!args.screens === !!args.grid) ctx.refuse('Send screens (one entry a screen), or grid (many of one size).');
        const canvas = ctx.find(p.canvases || [], args.canvas === undefined ? p.active_canvas_id : args.canvas, 'canvas');
        const fallback = args.panel ? await panelData(ctx, args.panel) : app._lastScreenPanelData();
        const jobs = [];
        if (args.screens) {
            for (const s of args.screens) {
                const data = s.panel ? await panelData(ctx, s.panel) : fallback;
                if (!data) ctx.refuse('Say which panel: panel, an id from search_panels. The show has no screen to take one from.');
                if ((s.x === undefined) !== (s.y === undefined)) ctx.refuse('Send x and y together, or neither.');
                jobs.push({ data, columns: s.columns, rows: s.rows, name: s.name, x: s.x, y: s.y });
            }
        } else {
            const g = args.grid;
            if (!fallback) ctx.refuse('Say which panel: panel, an id from search_panels. The show has no screen to take one from.');
            if (g.count > 1 && g.name && !g.name.includes('*')) ctx.refuse('grid.name: put a * where the number goes, like "SL *".');
            const across = Math.min(g.across || g.count, g.count);
            const w = g.columns * fallback.cabinet_width + (g.gap_x || 0);
            const h = g.rows * fallback.cabinet_height + (g.gap_y || 0);
            let at = { x: g.x, y: g.y };
            if (g.x === undefined || g.y === undefined) {
                // the free place a screen as big as the whole grid would get
                const was = p.active_canvas_id;
                p.active_canvas_id = canvas.id;
                try {
                    const free = app._newScreenSpot({ columns: 1, rows: 1, cabinet_width: Math.max(1, w * across - (g.gap_x || 0)),
                        cabinet_height: Math.max(1, h * Math.ceil(g.count / across) - (g.gap_y || 0)) }, {});
                    at = { x: g.x ?? free.x, y: g.y ?? free.y };
                } finally { p.active_canvas_id = was; }
            }
            for (let i = 0; i < g.count; i++) {
                jobs.push({ data: fallback, columns: g.columns, rows: g.rows,
                    name: g.name && g.name.replace('*', String((g.first ?? 1) + i)),
                    x: at.x + (i % across) * w, y: at.y + Math.floor(i / across) * h });
            }
        }
        const items = jobs.map(j => ({
            ...(j.name ? { name: j.name } : {}), canvas: canvas.name, panel: panelName(j.data), columns: j.columns, rows: j.rows,
            width: j.columns * j.data.cabinet_width, height: j.rows * j.data.cabinet_height,
            ...(j.x === undefined ? {} : { x: j.x, y: j.y }) }));
        return {
            label: items.length === 1 ? `Create ${items[0].name || 'a screen'}` : `Create ${items.length} screens`,
            items, refused: [],
            async apply() {
                const was = app.project.active_canvas_id;
                if (was !== canvas.id) await app.setActiveCanvas(canvas.id);
                for (let i = 0; i < jobs.length; i++) {
                    const j = jobs[i];
                    const had = new Set(ctx.layers.map(l => l.id));
                    await app.addLayer({ ...j.data, columns: j.columns, rows: j.rows });
                    await ctx.settled();
                    const made = ctx.allScreens.find(l => !had.has(l.id));
                    if (!made) ctx.refuse('The app did not add the screen.');
                    await also(ctx, [{ screen: made.id, ...(j.name ? { name: j.name } : {}), ...(j.x === undefined ? {} : { x: j.x, y: j.y }) }]);
                    const l = ctx.allScreens.find(x => x.id === made.id);
                    if (l.columns !== j.columns || l.rows !== j.rows || l.canvas_id !== canvas.id) ctx.refuse('The app made another screen than was asked for.');
                    const b = box(l);
                    items[i] = Object.assign(items[i], ctx.ref(l), { x: b.x, y: b.y });
                }
                if (was !== canvas.id) await app.setActiveCanvas(was);
                await ctx.settled();
            },
        };
    },

    async change_panel(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const data = await panelData(ctx, args.panel);
        const want = app._cabinetFieldsFrom(data);
        const SAY = { panelModelName: 'panel', cabinet_width: 'cabinet_width', cabinet_height: 'cabinet_height', panel_width_mm: 'panel_width_mm',
                      panel_height_mm: 'panel_height_mm', panel_weight: 'panel_weight', panelWatts: 'watts_a_cabinet' };
        const items = list.map(l => {
            const change = {};
            Object.entries(SAY).forEach(([k, say]) => {
                if (k in want && !same(l[k] ?? null, want[k] ?? null)) change[say] = [l[k] ?? null, want[k] ?? null];
            });
            return { ...ctx.ref(l), from_to: change };
        }).filter(i => Object.keys(i.from_to).length);
        return {
            label: `Change the panel of ${count(items)}`, items, refused,
            async apply() {
                const ids = items.map(i => i.id);
                pick(ctx, list.filter(l => ids.includes(l.id)));
                app.changeCabinetForLayers(ids, data);
                await ctx.settled();
                const off = ctx.allScreens.find(l => ids.includes(l.id) && Number(l.cabinet_width) !== Number(want.cabinet_width));
                if (off) ctx.refuse(`The app did not change the panel of ${off.name}.`);
            },
        };
    },

    set_wall_size(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const sized = args.width !== undefined || args.height !== undefined;
        if (!!args.off === sized) ctx.refuse('Send width, height and unit, or off: true.');
        if (sized && (!args.width || !args.height || !args.unit)) ctx.refuse('Send width, height and unit together.');
        const items = [], todo = [];
        list.forEach(l => {
            const was = l.sizeByDimensions ? { width: l.targetWidth, height: l.targetHeight, unit: l.targetUnit } : null;
            const now = args.off ? null : { width: args.width, height: args.height, unit: args.unit };
            if (JSON.stringify(was) === JSON.stringify(now)) return;
            const fit = args.off ? { columns: l.columns, rows: l.rows }
                : app.computeTilesForWall({ ...l, sizeByDimensions: true, targetWidth: args.width, targetHeight: args.height, targetUnit: args.unit });
            if (!fit.columns || !fit.rows) ctx.refuse(`${l.name}: its panel has no size in millimeters, so the wall cannot be worked out. Set panel_width_mm and panel_height_mm first.`);
            items.push({ ...ctx.ref(l), columns: [l.columns, fit.columns], rows: [l.rows, fit.rows] });
            todo.push(l);
        });
        return {
            label: args.off ? `Stop sizing ${count(items)} by the wall` : `Size ${count(items)} by the wall`, items, refused,
            async apply() {
                pick(ctx, todo);
                type(ctx, 'size-by-dimensions', !args.off);
                await ctx.settled();
                if (!args.off) {
                    for (const [id, v] of [['target-unit', args.unit], ['target-width', args.width], ['target-height', args.height]]) {
                        type(ctx, id, v);
                        await ctx.settled();
                    }
                }
                for (const i of items) {
                    const l = ctx.screen(i.id);
                    if (!!l.sizeByDimensions === !!args.off || l.columns !== i.columns[1] || l.rows !== i.rows[1]) {
                        ctx.refuse(`${l.name}: the app made it ${l.columns} by ${l.rows}.`);
                    }
                }
            },
        };
    },

    duplicate_screens(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const far = args.dx !== undefined || args.dy !== undefined;
        if (args.direction && far) ctx.refuse('Send direction and gap, or dx and dy.');
        if (args.gap !== undefined && !args.direction) ctx.refuse('gap needs a direction.');
        const boxes = list.map(box);
        const wide = Math.max(...boxes.map(b => b.x + b.width)) - Math.min(...boxes.map(b => b.x));
        const high = Math.max(...boxes.map(b => b.y + b.height)) - Math.min(...boxes.map(b => b.y));
        const gap = args.gap || 0;
        const [dx, dy] = args.direction
            ? { right: [wide + gap, 0], left: [-wide - gap, 0], down: [0, high + gap], up: [0, -high - gap] }[args.direction]
            : far ? [args.dx || 0, args.dy || 0] : [50, 50];
        // a whole group is one thing to copy, as in the app
        const units = [];
        list.forEach(l => {
            const g = l.group_id && app.groupMembersOf(l).every(m => list.includes(m)) && app.groupMembersOf(l).length > 1 ? l.group_id : null;
            if (!g) units.push({ of: [l] });
            else if (!units.some(u => u.group === g)) units.push({ group: g, of: app.groupMembersOf(l).slice() });
        });
        const copies = args.copies || 1;
        const items = units.map(u => ({ copy_of: u.of.map(l => l.name), copies }));
        return {
            label: `Duplicate ${count(list.map(l => ctx.ref(l)))}`, items, refused, count: list.length * copies,
            async apply() {
                items.forEach(i => { i.made = []; });
                for (let n = 1; n <= copies; n++) {
                    for (let u = 0; u < units.length; u++) {
                        const unit = units[u];
                        const had = new Set(ctx.layers.map(l => l.id));
                        const src = unit.of.map(o => ctx.allScreens.find(l => l.id === o.id));
                        const at = { x: Math.min(...src.map(l => box(l).x)), y: Math.min(...src.map(l => box(l).y)) };
                        if (unit.group) await app.duplicateGroup(unit.group);
                        else { pick(ctx, src); await app.duplicateLayer(src[0]); }
                        await ctx.settled();
                        const made = ctx.allScreens.filter(l => !had.has(l.id));
                        if (made.length !== src.length) ctx.refuse(`The app did not copy ${src.map(l => l.name).join(', ')}.`);
                        await also(ctx, [{ screen: made[0].id, x: at.x + dx * n, y: at.y + dy * n }]);
                        ctx.allScreens.filter(l => !had.has(l.id)).forEach(l => items[u].made.push(ctx.ref(l)));
                    }
                }
            },
        };
    },

    delete_screens(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const { ids, locked } = app._deletableLayerIds(list.map(l => l.id));
        if (locked.length) ctx.refuseLocked(locked);
        if (ids.length >= ctx.layers.length) ctx.refuse('A show keeps at least one layer. Leave one out.');
        const names = list.map(l => l.name);
        return {
            label: `Delete ${count(list.map(l => ctx.ref(l)))}`, items: list.map(l => ctx.ref(l)), refused,
            ask: { kind: 'delete', message: forPerson(() => _tn('Delete {n} screen: {names}?', 'Delete {n} screens: {names}?', names.length, { names: _tList(names) })) },
            async apply() {
                pick(ctx, list);
                app.deleteCurrentLayer();
                do { await ctx.settled(); } while (app.deletionInProgress);
                const left = ctx.layers.filter(l => ids.includes(l.id));
                if (left.length) ctx.refuse(`The app did not delete ${left.map(l => l.name).join(', ')}.`);
            },
        };
    },

    get_cabinets(args, ctx) {
        const l = ctx.screen(args.screen);
        const odd = (l.panels || []).filter(p => p.hidden || (p.halfTile && p.halfTile !== 'none'));
        return { ...ctx.ref(l), columns: l.columns, rows: l.rows, ...ctx.page(odd, args, 'cabinets', p => ({
            column: p.col + 1, row: p.row + 1, ...(p.hidden ? { hidden: true } : {}),
            ...(p.halfTile && p.halfTile !== 'none' ? { half: p.halfTile } : {}) })) };
    },

    set_cabinets(args, ctx) {
        const app = ctx.app;
        if (args.hidden === undefined && args.half === undefined) ctx.refuse('Say what to do with them: hidden, or half.');
        const { list, refused } = ctx.editable(args);
        // The cabinets of the areas, each once, as they are now.
        const taken = (l) => {
            const out = new Set();
            args.areas.forEach(a => {
                const [c1, c2] = span(a.columns, l.columns), [r1, r2] = span(a.rows, l.rows);
                (l.panels || []).forEach(p => { if (p.col + 1 >= c1 && p.col + 1 <= c2 && p.row + 1 >= r1 && p.row + 1 <= r2) out.add(p); });
            });
            return [...out];
        };
        const half = (p) => p.halfTile || 'none';
        const changes = (p) => (args.hidden !== undefined && !!p.hidden !== args.hidden)
            || (args.half !== undefined && (args.half === 'auto' ? half(p) === 'none' : half(p) !== args.half));
        const items = list.map(l => ({ ...ctx.ref(l), in_areas: taken(l).length, cabinets: taken(l).filter(changes).length }));
        if (items.every(i => !i.in_areas)) ctx.refuse(`areas: no cabinet is there. ${list[0].name} has ${list[0].columns} columns and ${list[0].rows} rows, counted from 1.`);
        const change = items.filter(i => i.cabinets);
        return {
            label: `${args.hidden === true ? 'Hide' : args.hidden === false ? 'Show' : 'Half'} cabinets in ${count(change)}`,
            items: change, refused, count: change.reduce((n, i) => n + i.cabinets, 0),
            async apply() {
                const ids = new Set(change.map(i => i.id));
                const now = () => ctx.allScreens.filter(l => ids.has(l.id)).flatMap(l => taken(l).filter(changes));
                pick(ctx, list.filter(l => ids.has(l.id)));
                if (args.half !== undefined) {
                    await app.setPanelsHalfTileBulk(now().filter(p => (args.half === 'auto' ? half(p) === 'none' : half(p) !== args.half)), args.half);
                    await ctx.settled();
                }
                if (args.hidden !== undefined) {
                    await app.setPanelsBlankBulk(now().filter(p => !!p.hidden !== args.hidden), args.hidden);
                    await ctx.settled();
                }
                const left = now().length;
                if (left) ctx.refuse(`The app left ${left} cabinets as they were.`);
            },
        };
    },
};

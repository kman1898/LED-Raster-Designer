// The other signals on the show's fiber (src/assistant_areas/signals.py),
// by the app's own requests (routes_processors.py, fiber signals).
import { count, en, fiberName, findFiber, strandsOf } from './fiber-tree.js';
import { fiberSignalType } from './fiber-strands.js';

const signals = (app) => (app.project.fiberSignals || []);
const nameOf = (s) => s.name || fiberSignalType(s.type).name;

// Where a signal starts or ends: a location's id, or a screen's.
function placeOf(ctx, ref) {
    const app = ctx.app;
    const all = [...app.getBeaches().map(b => ({ id: b.id, name: b.name, place: b.id })),
                 ...ctx.allScreens.map(l => ({ id: l.id, name: l.name, place: `screen:${l.id}`, layer: l }))];
    const at = ctx.find(all, ref, 'location or screen');
    return { place: at.place, layer: at.layer };
}
const placeName = (ctx, place) => en(() => (place ? ctx.app._fpPlaceWords(place) : null));
const sayEnd = (ctx, e = {}) => ({ at: placeName(ctx, e.place), ...(e.device ? { device: e.device } : {}), ...(e.port ? { port: e.port } : {}) });

const say = (ctx, s) => ({
    id: s.id, name: nameOf(s), type: s.type, strands: s.count || fiberSignalType(s.type).strands, from: sayEnd(ctx, s.from), to: sayEnd(ctx, s.to),
    run: (s.legs || []).map(l => ({ fiber: fiberName(ctx.app, l.cable), strands: (l.strands || []).map(Number), ...(l.at ? { barrel_at: placeName(ctx, l.at) } : {}) })),
});

// The request a call's fields ask for. A locked screen at either end refuses.
function bodyOf(ctx, a, held) {
    const body = {};
    for (const k of ['type', 'count']) if (a[k] !== undefined) body[k] = a[k];
    if (a.name !== undefined) body.name = a.name.trim();
    for (const end of ['from', 'to']) {
        if (a[end] === undefined) continue;
        const { place, layer } = placeOf(ctx, a[end].at);
        if (layer && ctx.app._layerLocked(layer)) held.push(layer);
        body[end] = { place, ...(a[end].device ? { device: a[end].device } : {}), ...(a[end].port ? { port: a[end].port } : {}) };
    }
    if (a.run) {
        body.legs = a.run.map(l => {
            const c = findFiber(ctx, l.fiber);
            return { cable: c.id, ...(l.strands ? { strands: strandsOf(ctx, c, l.strands) } : {}),
                     ...(l.barrel_at !== undefined ? { at: ctx.find(ctx.app.getBeaches(), l.barrel_at, 'location (beach)').id } : {}) };
        });
    }
    return body;
}
// The locked screens a signal starts or ends at.
const heldBy = (ctx, s) => [s.from, s.to].map(e => ctx.allScreens.find(l => e && e.place === `screen:${l.id}`)).filter(l => l && ctx.app._layerLocked(l));
const find = (ctx, ref) => ctx.find(signals(ctx.app), ref, 'signal', nameOf);

export const tools = {
    list_signals(args, ctx) {
        return ctx.page(signals(ctx.app), args, 'signals', s => say(ctx, s));
    },

    add_signals(args, ctx) {
        const app = ctx.app, held = [];
        const jobs = args.add.map(a => ({ ...bodyOf(ctx, a, held), ...(a.copies > 1 ? { copies: a.copies } : {}) }));
        if (held.length) ctx.refuseLocked([...new Set(held)]);
        const items = jobs.map(j => ({ name: j.name || fiberSignalType(j.type).name, type: j.type, ...(j.copies ? { copies: j.copies } : {}) }));
        return {
            label: items.length === 1 ? `Add ${items[0].name}` : `Add ${count(items.length, 'signal')}`, items, refused: [],
            async apply() {
                for (const [i, body] of jobs.entries()) {
                    const had = new Set(signals(app).map(s => s.id));
                    await app._processorRequest('/api/fiber-signals', 'POST', body, 'Add Signal');
                    await ctx.settled();
                    items[i].ids = signals(app).filter(s => !had.has(s.id)).map(s => s.id);
                }
            },
        };
    },

    update_signals(args, ctx) {
        const app = ctx.app, held = [], jobs = [], items = [];
        for (const u of args.updates) {
            const s = find(ctx, u.signal);
            const { signal: _s, ...rest } = u;
            const body = bodyOf(ctx, rest, held);
            if (!Object.keys(body).length) continue;
            held.push(...heldBy(ctx, s));
            items.push({ id: s.id, name: nameOf(s), set: Object.keys(rest) });
            jobs.push({ id: s.id, body });
        }
        if (held.length) ctx.refuseLocked([...new Set(held)]);
        return {
            label: items.length === 1 ? `Change ${items[0].name}` : `Change ${count(items.length, 'signal')}`, items, refused: [],
            async apply() {
                for (const j of jobs) { await app._processorRequest(`/api/fiber-signals/${encodeURIComponent(j.id)}`, 'PUT', j.body, 'Edit Signal'); await ctx.settled(); }
            },
        };
    },

    delete_signals(args, ctx) {
        const app = ctx.app;
        const list = [...new Set(args.signals.map(r => find(ctx, r)))];
        const held = list.flatMap(s => heldBy(ctx, s));
        if (held.length) ctx.refuseLocked([...new Set(held)]);
        const names = list.map(nameOf);
        return {
            label: names.length === 1 ? `Delete ${names[0]}` : `Delete ${count(names.length, 'signal')}`, items: list.map((s, i) => ({ id: s.id, name: names[i] })), refused: [],
            ask: { kind: 'delete', message: `Delete ${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}?` },
            async apply() {
                for (const s of list) { await app._processorRequest(`/api/fiber-signals/${encodeURIComponent(s.id)}`, 'DELETE', undefined, 'Delete Signal'); await ctx.settled(); }
            },
        };
    },
};

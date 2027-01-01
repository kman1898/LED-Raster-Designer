// Where things stand on the Fiber Plan (src/assistant_areas/fiberplan.py),
// with the tab's own moves (app-fiber-plan.js _fpMoveUnits, _fpPlace,
// _fpAlign), its tab open or not.
import { count, en, findLocation, lockedOn, locationName, oneByOne, ready } from './fiber-tree.js';

const KIND = { proc: 'processor', box: 'box', barrel: 'barrel', screen: 'screen', cable: 'fiber', zone: 'location' };
const HOW = { space_across: 'space-h', space_down: 'space-v' };

// What is drawn: [{ id, name, kind, key, beachId, rect }], as it stands with
// every port folded, which is what the show keeps.
function units(app) {
    const m = en(() => app._fpModel());
    const procs = new Map(m.procs.map(p => [p.key, p])), cables = new Map(m.cables.map(c => [c.id, c]));
    const bars = new Map(app._fpAllBarrels().map(b => [b.id, b]));
    return en(() => app._fpUnits(app._fpFolded())).map(u => {
        const p = procs.get(u.id), b = m.byBox.get(u.id), bar = bars.get(u.id), c = cables.get(u.id);
        const layer = u.kind === 'screen' ? app.project.layers.find(l => String(l.id) === u.id) : null;
        const on = { proc: p, box: b, barrel: bar }[u.kind];
        const name = u.kind === 'proc' ? p.name : u.kind === 'box' ? b.title : u.kind === 'barrel' ? bar.name || bar.id
            : u.kind === 'cable' ? c.name || app.fiberCableTypeText(c) : u.kind === 'screen' ? layer && layer.name : app._fpBeachName(u.id);
        return { id: u.key, name: name || u.key, kind: u.kind, key: u.id, backup: !!(p && p.backup), beachId: (on && on.beachId) || null, layer, rect: u.rect };
    });
}
const say = (app, u) => ({ id: u.id, kind: KIND[u.kind], name: u.name, ...(['proc', 'box', 'barrel'].includes(u.kind) ? { location: locationName(app, u.beachId) } : {}),
                           x: Math.round(u.rect.x), y: Math.round(u.rect.y), width: Math.round(u.rect.w), height: Math.round(u.rect.h) });

// A locked screen's own tile stays where it is, and so does the gear that
// feeds it.
const heldBy = (app, u) => (u.layer ? [u.layer].filter(l => app._layerLocked(l)) : u.kind === 'box' ? lockedOn(app, [u.key])
    : u.kind === 'proc' ? lockedOn(app, app._fiberAllBoxes().filter(b => b.proc.id === u.key.replace(/:backup$/, '')).map(b => b.box.id)) : []);

export const tools = {
    async get_fiber_plan(args, ctx) {
        await ready(ctx);
        return ctx.page(units(ctx.app), args, 'units', u => say(ctx.app, u));
    },

    async move_on_fiber_plan(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const all = units(app);
        const jobs = [], items = [], held = [];
        for (const [i, a] of args.moves.entries()) {
            const u = ctx.find(all, a.unit, 'thing on the Fiber Plan');
            const from_to = {};
            const dx = a.x === undefined ? 0 : Math.round(a.x - u.rect.x), dy = a.y === undefined ? 0 : Math.round(a.y - u.rect.y);
            if (dx) from_to.x = [Math.round(u.rect.x), Math.round(a.x)];
            if (dy) from_to.y = [Math.round(u.rect.y), Math.round(a.y)];
            let to;
            if (a.location !== undefined) {
                if (!['proc', 'box', 'barrel'].includes(u.kind)) ctx.refuse(`moves[${i}].location: only a processor, a box or a barrel is at a location, and ${u.name} is a ${KIND[u.kind]}.`);
                if (u.backup) ctx.refuse(`moves[${i}].location: a backup unit stands where its main processor does.`);
                to = findLocation(ctx, a.location);
                if (to !== u.beachId) from_to.location = [locationName(app, u.beachId), locationName(app, to)];
            }
            if (!Object.keys(from_to).length) continue;
            held.push(...heldBy(app, u));
            items.push({ id: u.id, name: u.name, from_to });
            jobs.push({ u, to: from_to.location ? to : undefined, x: a.x, y: a.y });
        }
        if (held.length) ctx.refuseLocked([...new Set(held)]);
        return {
            label: items.length === 1 ? `Move ${items[0].name} on the Fiber Plan` : `Move ${count(items.length, 'thing')} on the Fiber Plan`, items, refused: [],
            apply: () => oneByOne(ctx, jobs, async ({ u, to, x, y }) => {
                if (to !== undefined) {
                    await app._fpGesture(null, () => app._fpPlace(u.kind, u.key, to));
                    await ready(ctx);
                }
                const now = units(app).find(k => k.id === u.id);
                if (now) app._fpMoveUnits([u.id], x === undefined ? 0 : Math.round(x - now.rect.x), y === undefined ? 0 : Math.round(y - now.rect.y));
            }),
        };
    },

    async align_on_fiber_plan(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const all = units(app);
        const list = [...new Set(args.units.map(r => ctx.find(all, r, 'thing on the Fiber Plan')))];
        if (list.length < 2) ctx.refuse('units: send two or more things to line up.');
        const held = list.flatMap(u => heldBy(app, u));
        if (held.length) ctx.refuseLocked([...new Set(held)]);
        return {
            label: args.how === 'reset' ? 'Reset positions on the Fiber Plan' : 'Line up on the Fiber Plan', items: list.map(u => ({ id: u.id, name: u.name })), refused: [],
            async apply() {
                await ready(ctx);
                const st = app._fpState(), picked = st.multi;
                st.multi = new Set(list.map(u => u.id));
                try { app._fpAlign(HOW[args.how] || args.how); } finally { st.multi = picked; }
                await ctx.settled();
            },
        };
    },
};

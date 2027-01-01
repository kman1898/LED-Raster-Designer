// The other signals on the show's fiber (src/assistant_areas/signals.py),
// by the app's own requests (routes_processors.py, fiber signals). A change
// here is what the Fiber Plan lets a person change of one.
import { boxesOn, count, en, fiberName, lengthOf, lockedOn, oneByOne, ready, typedLength } from './fiber-tree.js';
import { fiberSignalType } from './fiber-strands.js';

const signals = (app) => (app.project.fiberSignals || []);
const nameOf = (s) => s.name || fiberSignalType(s.type).name;

const placeName = (ctx, place) => en(() => (place ? ctx.app._fpPlaceWords(place) : null));
const sayEnd = (ctx, e = {}) => ({ at: placeName(ctx, e.place), ...(e.device ? { device: e.device } : {}), ...(e.port ? { port: e.port } : {}),
                                 ...(e.patchFt ? { patch: typedLength(ctx.app, e.patchFt) } : {}) });

const say = (ctx, s) => ({
    id: s.id, name: nameOf(s), type: s.type, strands: s.count || fiberSignalType(s.type).strands, from: sayEnd(ctx, s.from), to: sayEnd(ctx, s.to),
    run: (s.legs || []).map(l => ({ fiber: fiberName(ctx.app, l.cable), strands: (l.strands || []).map(Number), ...(l.at ? { barrel_at: placeName(ctx, l.at) } : {}) })),
});

// The locked screens that hold a signal as it is: one it starts or ends at,
// or one fed over a fiber it runs on.
const heldBy = (ctx, s) => [
    ...ctx.allScreens.filter(l => ctx.app._layerLocked(l) && [s.from, s.to].some(e => e && e.place === `screen:${l.id}`)),
    ...lockedOn(ctx.app, (s.legs || []).flatMap(l => { const c = ctx.app.getFiberCable(l.cable); return c ? boxesOn(ctx.app, c) : []; }))];

// Whether an end of a signal has a patch cable: its fiber there is an MTP.
const meetsMtp = (app, s, end) => {
    const leg = (s.legs || [])[end === 'from' ? 0 : (s.legs || []).length - 1];
    const c = leg && app.getFiberCable(leg.cable);
    return !!c && app.fiberMtpEnds(c.id).some(e => e.links.some(l => l.signal && l.signal.id === s.id && l.side === end));
};
const find = (ctx, ref) => ctx.find(signals(ctx.app), ref, 'signal', nameOf);

export const tools = {
    list_signals(args, ctx) {
        return ctx.page(signals(ctx.app), args, 'signals', s => say(ctx, s));
    },

    async update_signals(args, ctx) {
        const app = ctx.app, held = [], jobs = [], items = [];
        await ready(ctx);
        for (const [i, u] of args.updates.entries()) {
            const s = find(ctx, u.signal), from_to = {}, patches = {};
            for (const [field, end] of [['start_patch', 'from'], ['end_patch', 'to']]) {
                if (u[field] === undefined) continue;
                const was = typedLength(app, (s[end] || {}).patchFt), to = lengthOf(ctx, `updates[${i}].${field}`, u[field]);
                if (was === to) continue;
                if (!meetsMtp(app, s, end)) ctx.refuse(`updates[${i}].${field}: ${nameOf(s)} does not meet an MTP there, so it has no patch cable.`);
                patches[end] = to;
                from_to[field] = [was, to];
            }
            if (!Object.keys(from_to).length) continue;
            held.push(...heldBy(ctx, s));
            items.push({ id: s.id, name: nameOf(s), from_to });
            jobs.push({ id: s.id, patches });
        }
        if (held.length) ctx.refuseLocked([...new Set(held)]);
        return {
            label: items.length === 1 ? `Change ${items[0].name}` : `Change ${count(items.length, 'signal')}`, items, refused: [],
            apply: () => oneByOne(ctx, jobs, j => app._processorRequest(`/api/fiber-signals/${encodeURIComponent(j.id)}`, 'PUT', { patches: j.patches }, 'Set Patch Cable Length')),
        };
    },
};

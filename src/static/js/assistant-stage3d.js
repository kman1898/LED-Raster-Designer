// Where screens stand on the 3D stage (src/assistant_areas/stage3d.py).
// Written as app-assistant.js says. The app keeps millimeters.
import { count, pick } from './app-assistant-hand.js';

const KEYS = { x_m: 'x', y_m: 'y', z_m: 'z', pitch: 'pitch', yaw: 'yaw', roll: 'roll' };
const MM = (k) => (k.endsWith('_m') ? 1000 : 1);
const say = (p) => Object.fromEntries(Object.entries(KEYS).map(([k, own]) => [k, Math.round((p[own] / MM(k)) * 1e4) / 1e4 || 0]));

// Work on one screen picked alone, as a click on it in the list does, or
// with its whole group. What was picked comes back.
function picked(app, layer, alone, work) {
    const was = [app._listPickedLayerId, app.currentLayer, app.selectedLayerIds];
    app._listPickedLayerId = alone ? layer.id : null;
    app.currentLayer = layer;
    app.selectedLayerIds = new Set([layer.id]);
    try { return work(); } finally { [app._listPickedLayerId, app.currentLayer, app.selectedLayerIds] = was; }
}
const placeOf = (app, l, alone) => picked(app, l, alone, () => say(app._s3dPanelShown(l)));
const mates = (app, l) => [l, ...app._s3dGroupPeers(l)];

// Each wall once: a group is one, by the first of its screens that was asked.
function unitsOf(app, layers, alone) {
    const seen = new Set();
    return layers.filter(l => {
        if (seen.has(l.id)) return false;
        (alone ? [l] : mates(app, l)).forEach(m => seen.add(m.id));
        return true;
    });
}

export const tools = {
    get_3d_positions(args, ctx) {
        const app = ctx.app;
        return ctx.page(unitsOf(app, ctx.screens(args), false), args, 'walls', l => {
            const all = mates(app, l);
            if (all.length < 2) return { ...ctx.ref(l), ...placeOf(app, l, true) };
            return { group: ctx.ref(app.getGroupOfLayer(l)), ...placeOf(app, l, false),
                     screens: all.map(m => ({ ...ctx.ref(m), ...placeOf(app, m, true) })) };
        });
    },

    place_in_3d(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        if (['set', 'move', 'reset'].filter(k => args[k]).length !== 1) ctx.refuse('Send one of set, move and reset.');
        const given = args.set || args.move || {};
        const keys = Object.keys(KEYS).filter(k => given[k] !== undefined);
        if (!args.reset && !keys.length) ctx.refuse(`Say what to change: ${Object.keys(KEYS).join(', ')}.`);
        const alone = args.out_of_group === true;
        const units = unitsOf(app, list, alone);
        const held = alone ? [] : units.flatMap(l => mates(app, l)).filter(l => l.locked);
        if (held.length) ctx.refuseLocked(held);
        const items = [];
        units.forEach(l => {
            const g = !alone && mates(app, l).length > 1 && app.getGroupOfLayer(l);
            const named = { ...ctx.ref(l), ...(g ? { group: g.name } : {}) };
            if (args.reset) { if (mates(app, l).some(m => m.stage3d)) items.push({ ...named, reset: args.reset }); return; }
            const now = placeOf(app, l, alone);
            const to = Object.fromEntries(keys.map(k => [k, args.set ? given[k] : now[k] + given[k]]));
            const from_to = {};
            keys.forEach(k => { if (Math.abs(now[k] - to[k]) > 1e-4) from_to[k] = [now[k], Math.round(to[k] * 1e4) / 1e4]; });
            if (Object.keys(from_to).length) items.push({ ...named, from_to });
        });
        return {
            label: `${args.reset ? 'Reset' : 'Place'} ${count(items, 'wall')} in 3D`, items, refused,
            async apply() {
                try {
                    for (const i of items) {
                        const l = ctx.screen(i.id);
                        pick(ctx, [l]);
                        app._listPickedLayerId = alone ? l.id : null;
                        if (args.reset) ({ position: () => app._s3dResetPosition(), rotation: () => app._s3dResetRotation(), all: () => app._s3dReset() })[args.reset]();
                        else app._s3dFieldCommitValues(l, Object.fromEntries(Object.entries(i.from_to).map(([k, v]) => [KEYS[k], v[1] * MM(k)])));
                        await ctx.settled();
                        const now = placeOf(app, ctx.screen(i.id), alone);
                        Object.entries(i.from_to || {}).forEach(([k, v]) => {
                            const off = Math.abs(now[k] - v[1]) % 360;
                            if (Math.min(off, 360 - off) > 0.002) ctx.refuse(`${i.name}: the app has ${k} at ${now[k]}, not ${v[1]}.`);
                        });
                        i.now = now;
                    }
                } finally {
                    app._listPickedLayerId = null;
                }
            },
        };
    },
};

// Walls that are not flat (src/assistant_areas/shapes.py): the curve, angles,
// corners and lock positions. Written as app-assistant.js says. An angle here
// has the sign the person sees under Angles: minus turns the pixels closer
// together. The app keeps it the other way around.
import { count, pick, same, worked } from './hand-controls.js';

const turned = (a) => Math.round(-a * 1000) / 1000 || 0;
const ENTRY = { percent: 'percent', degrees: 'degrees', radius_m: 'radius' };

// The wall a screen is in: the app's row, its screens, and its name.
function wallOf(ctx, layer) {
    const row = ctx.app._curveRow(layer);
    return { row, layer, all: row ? ctx.app._curveAll(row) : [layer], name: row ? ctx.app._curveWallName(row) : layer.name };
}
function walls(ctx, layers) {
    const out = [];
    layers.forEach(l => { if (!out.some(w => w.all.includes(l))) out.push(wallOf(ctx, l)); });
    return out;
}
// The same, for a change: none of their screens may be locked.
function freeWalls(ctx, layers) {
    const list = walls(ctx, layers);
    const held = list.flatMap(w => w.all).filter(l => l.locked);
    if (held.length) ctx.refuseLocked(held);
    return list;
}

const settingsOf = (ctx, w) => (w.row ? ctx.app._curveRowSettings(w.row) : ctx.app.riggingCurveOf(w.layer));

// How a curve, or one side of a wall with corners, came out.
function builtOf(r) {
    return !r ? {} : {
        sweep_degrees: Math.round(r.achieved.sweep_deg * 10) / 10, off_the_drawing_mm: Math.round(r.max_arc_deviation_m * 1000),
        build: r.chosen_option_id,
        builds: r.options.map(o => ({ id: o.id, angles: o.used_angles_deg, off_the_drawing_mm: Math.round(o.deviation_m * 1000) })),
    };
}

function curveOf(ctx, w) {
    const s = settingsOf(ctx, w);
    const out = s.on ? ctx.app.riggingCurveCached(w.row ? w.row.layers[0] : w.layer) : null;
    return {
        on: s.on, [Object.keys(ENTRY).find(k => ENTRY[k] === s.entry)]: Math.round(s.value * 1000) / 1000, bend: s.bend, fit: s.goal,
        build_from: s.from, close_enough_mm: Math.round(s.toleranceMm * 10) / 10,
        ...(out ? { bars: out.bars, ...(out.errors.length ? { not_laid: out.errors } : {}), ...(out.warnings.length ? { notes: out.warnings } : {}) } : {}),
        ...builtOf(out && out.result),
        ...(out && out.sides ? { sides: out.sides.map((sd, i) => ({ side: i + 1, panels: sd.panels, ...builtOf(sd.out.result) })) } : {}),
    };
}

const anglesOf = (ctx, w) => (w.row ? ctx.app.riggingAnglesOf(w.row) : [])
    .map((a, j) => ({ after_panel: j + 1, degrees: turned(a) })).filter(x => x.degrees);
const locksOf = (ctx, w) => (w.row ? ctx.app._curveRowLocks(w.row) : ctx.app.curveLocksOf(w.layer).list);
const cornersOf = (ctx, l) => ctx.app._cornerListOf(l).map(c => ({ at: c.at, turn: c.side }));

export const tools = {
    get_shapes(args, ctx) {
        return ctx.page(walls(ctx, ctx.screens(args)), args, 'walls', w => {
            const locks = (locksOf(ctx, w) || []).map(turned).sort((a, b) => a - b);
            const why = ctx.app._curveCannot(w.layer, true);
            return {
                name: w.name, screens: w.all.map(l => {
                    const corners = cornersOf(ctx, l);
                    return { ...ctx.ref(l), ...(corners.length ? { corners } : {}) };
                }),
                panels_across: w.row ? w.row.width : Number(w.layer.columns), curve: curveOf(ctx, w), angles: anglesOf(ctx, w),
                locks_at: locks, ...(locks.length ? {} : { lock_positions: 'none known for this panel: set_lock_positions' }),
                ...(why ? { cannot_bend: why } : {}),
            };
        });
    },

    set_curves(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const all = freeWalls(ctx, list);
        const amounts = Object.keys(ENTRY).filter(k => args[k] !== undefined);
        if (amounts.length > 1) ctx.refuse(`Send one of ${amounts.join(' and ')}: each says how much the wall curves.`);
        const want = { bend: args.bend, goal: args.fit, from: args.build_from, toleranceMm: args.close_enough_mm,
                       ...(amounts.length ? { entry: ENTRY[amounts[0]], value: args[amounts[0]] } : {}), on: args.on };
        const keys = Object.keys(want).filter(k => want[k] !== undefined);
        if (args.side && args.build === undefined) ctx.refuse('side goes with build: the build to pick for that side.');
        if (!keys.length && args.build === undefined) ctx.refuse('Say what to change: on, one of percent, degrees and radius_m, bend, fit, build_from, close_enough_mm or build.');
        const todo = [];
        const items = [];
        all.forEach(w => {
            const s = settingsOf(ctx, w);
            const on = args.on ?? s.on;
            if (args.on) {
                const why = app._curveCannot(w.layer);
                if (why) ctx.refuse(`${w.name} cannot take a curve: ${why}.`);
                const locks = (locksOf(ctx, w) || []).filter(a => a);
                if (!locks.length) ctx.refuse(`${w.name}: this panel has no lock positions yet, so the app cannot curve it. Ask the person for the angles its frame locks at, then set_lock_positions.`);
            }
            if (args.build !== undefined && !on) ctx.refuse(`${w.name} is not curved: a build is picked on a curved wall.`);
            const change = {};
            keys.forEach(k => { if (!same(s[k], want[k])) change[k] = [s[k], want[k]]; });
            if (args.build !== undefined) change.build = args.build;
            if (!Object.keys(change).length) return;
            todo.push({ id: w.layer.id, change });
            items.push({ name: w.name, screens: w.all.map(l => ctx.ref(l)) });
        });
        const inches = app._curveSystem() === 'imperial';
        return {
            label: args.on === false ? `Curve off on ${count(items, 'wall')}` : `Curve ${count(items, 'wall')}`, items, refused,
            async apply() {
                for (let i = 0; i < todo.length; i++) {
                    const { id, change } = todo[i];
                    const w = () => wallOf(ctx, ctx.screen(id));
                    const set = async (key, raw, side = null) => { pick(ctx, [ctx.screen(id)]); app.setRiggingCurveField(key, raw, side); await worked(ctx); };
                    if (change.entry) {
                        // a flat amount has no radius to turn into
                        if (!settingsOf(ctx, w()).value) await set('value', 10);
                        await set('entry', want.entry);
                    }
                    if (change.entry || change.value) await set('value', want.entry === 'radius' && inches ? want.value / 0.3048 : want.value);
                    for (const k of ['bend', 'goal', 'from']) if (change[k]) await set(k, want[k]);
                    if (change.toleranceMm) await set('tolerance', inches ? want.toleranceMm / 25.4 : want.toleranceMm);
                    if (change.on) { pick(ctx, [ctx.screen(id)]); app.setRiggingCurveOn(want.on); await worked(ctx); }
                    if (change.build) {
                        const { builds: whole, sides } = curveOf(ctx, w());
                        if (sides && !args.side) ctx.refuse(`${w().name} has corners, and each of its ${sides.length} sides is built on its own. Send side with build.`);
                        if (args.side && !(sides && sides[args.side - 1])) ctx.refuse(`${w().name} has ${sides ? `${sides.length} sides` : 'no corners, so no sides'}.`);
                        const builds = ((args.side ? sides[args.side - 1].builds : whole) || []).map(b => b.id);
                        if (change.build !== 'auto' && !builds.includes(change.build)) ctx.refuse(`${w().name} has no build ${change.build}. It has: ${builds.join(', ') || 'none'}.`);
                        await set('pick', change.build, args.side ? args.side - 1 : null);
                    }
                    const now = settingsOf(ctx, w());
                    const off = keys.find(k => !(k === 'value' ? Math.abs(now.value - want.value) < 1e-3
                        : k === 'toleranceMm' ? Math.abs(now.toleranceMm - want.toleranceMm) < 1e-3 : same(now[k], want[k])));
                    if (off) ctx.refuse(`${w().name}: the app kept ${off} at ${JSON.stringify(now[off])}.`);
                    const curve = curveOf(ctx, w());
                    if (curve.not_laid) ctx.refuse(`${w().name} was not curved: ${curve.not_laid.join(' ')}`);
                    const built = args.side ? curve.sides[args.side - 1] : curve;
                    if (change.build && change.build !== 'auto' && built.build !== change.build) ctx.refuse(`${w().name}: the app kept build ${built.build}.`);
                    [curve, ...(curve.sides || [])].forEach(x => delete x.builds);
                    Object.assign(items[i], { curve, angles: anglesOf(ctx, w()) });
                }
            },
        };
    },

    set_angles(args, ctx) {
        const app = ctx.app;
        const { list } = ctx.editable({ screens: [args.screen] });
        const [w] = freeWalls(ctx, list);
        const curved = !!w.row && app.riggingCurveRowCurved(w.row);
        const across = w.row ? w.row.width : Number(w.layer.columns) || 0;
        const now = w.row ? app.riggingAnglesOf(w.row) : [];
        const locks = (locksOf(ctx, w) || []).map(turned);
        const todo = [];
        args.angles.forEach((a, i) => {
            const at = `angles[${i}]`;
            if (a.after_panel >= across) ctx.refuse(`${at}.after_panel: ${w.name} is ${across} panels across, so its last seam is after panel ${across - 1}.`);
            if ((a.degrees === undefined) === !a.auto) ctx.refuse(`${at}: send degrees or auto: true.`);
            if (a.auto && !curved) ctx.refuse(`${at}.auto: ${w.name} is not curved. Send degrees; 0 is flat.`);
            if (a.degrees && !locks.some(x => Math.abs(x - a.degrees) < 1e-6)) {
                ctx.refuse(locks.length ? `${at}.degrees: this panel does not lock at ${a.degrees}. It locks at ${locks.filter(x => x).sort((p, q) => p - q).join(', ')}.`
                    : `${w.name}: this panel has no lock positions yet. Ask the person for the angles its frame locks at, then set_lock_positions.`);
            }
            const was = turned(now[a.after_panel - 1] || 0);
            if (a.auto || !same(was, a.degrees) || curved) todo.push({ ...a, was });
        });
        if (!curved && todo.some(a => a.degrees)) {
            const why = app._bendCannot(w.layer);
            if (why) ctx.refuse(`${w.name} cannot bend: ${why}.`);
        }
        const items = todo.map(a => ({ after_panel: a.after_panel, from_to: [a.was, a.auto ? 'auto' : a.degrees] }));
        return {
            label: `Angles on ${w.name}`, items, refused: [],
            async apply() {
                for (const a of todo) {
                    pick(ctx, [ctx.screen(w.layer.id)]);
                    const j = a.after_panel - 1;
                    if (curved) app.setRiggingCurveJoint(j, a.auto ? null : turned(a.degrees));
                    else app.setRiggingBend(ctx.screen(w.layer.id), j, turned(a.degrees));
                    await worked(ctx);
                    const is = wallOf(ctx, ctx.screen(w.layer.id));
                    const got = turned(app.riggingAnglesOf(is.row)[j] || 0);
                    if (!a.auto && !same(got, a.degrees)) ctx.refuse(`The app kept the seam after panel ${a.after_panel} at ${got}, not ${a.degrees}.`);
                }
            },
        };
    },

    set_corners(args, ctx) {
        const app = ctx.app;
        const { list: [layer] } = ctx.editable({ screens: [args.screen] });
        const spots = app._cornerSpotsOf(layer);
        const now = cornersOf(ctx, layer);
        const items = [];
        args.corners.forEach((c, i) => {
            if (!spots.includes(c.at)) ctx.refuse(`corners[${i}].at: ${layer.name} can have a corner from ${spots[0]} to ${spots[spots.length - 1]}, at a whole panel or a half (the seam).`);
            const held = app._cornerTouches(layer, c.at).filter(l => l.locked);
            if (held.length) ctx.refuseLocked(held);
            const was = (now.find(x => x.at === c.at) || { turn: 'none' }).turn;
            if (was !== c.turn) items.push({ at: c.at, turn: [was, c.turn] });
        });
        // the ones that go first: they may be in the way of the others
        const order = items.slice().sort((a, b) => (b.turn[1] === 'none') - (a.turn[1] === 'none'));
        return {
            label: `Corners on ${layer.name}`, items, refused: [],
            async apply() {
                for (const c of order) {
                    pick(ctx, [ctx.screen(layer.id)]);
                    app.setRiggingCornerAt(ctx.screen(layer.id), c.at, c.turn[1]);
                    await worked(ctx);
                    const got = (cornersOf(ctx, ctx.screen(layer.id)).find(x => x.at === c.at) || { turn: 'none' }).turn;
                    if (got !== c.turn[1]) ctx.refuse(`The app kept ${got === 'none' ? 'no corner' : `an ${got} corner`} at ${c.at}.`);
                }
            },
        };
    },

    set_lock_positions(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        if (!!args.degrees === !!args.reset) ctx.refuse('Send degrees, or reset: true.');
        const want = args.reset ? null : [...new Set([0, ...args.degrees.map(turned)])].sort((a, b) => a - b);
        if (want && want.length < 2) ctx.refuse('degrees: flat is always a position. Send at least one more.');
        const panels = new Map(list.map(l => [app.curveLockKey(l), l]));
        const say = (locks) => (locks || []).map(turned).sort((a, b) => a - b);
        const items = [...panels].filter(([, l]) => {
            const is = app.curveLocksOf(l);
            return want ? !same(is.list, want) : is.source === 'user';
        }).map(([key, l]) => ({ panel: l.panelModelName || `the panel of ${l.name}`, key,
                                from_to: [say(app.curveLocksOf(l).list), want ? say(want) : 'the panel library'] }));
        return {
            label: 'Curve lock positions', items, refused,
            async apply() {
                for (const i of items) {
                    app.setPanelCurveLocks(i.key, want);
                    await worked(ctx);
                    if (want && !same(app.curveLocksOf(panels.get(i.key)).list, want)) ctx.refuse(`The app did not keep these positions for ${i.panel}.`);
                }
            },
        };
    },
};

// The power of the breakout boxes (src/assistant_areas/boxpower.py). Written
// as app-assistant.js says, each change tried first (assistant-distros.js),
// with the actions behind the right-click of a circuit, an output and a box.
import { distroOf, fig, planned } from './assistant-distros.js';
import { circuitLines, circuitOf, ownerNamed, ownersFor } from './assistant-circuits.js';

const english = (fn) => lrdI18n.within('en', fn);
const boxesOf = (app) => english(() => app.boxPowerBoxes().map(({ box, card }) => ({ id: box.id, name: app.boxPowerTitle(box), box, card })));
const boxOf = (ctx, wanted) => ctx.find(boxesOf(ctx.app), wanted, 'breakout box');

// What powers each box, in words; null for none.
const seeBoxes = (app) => () => new Map(boxesOf(app).map(b => {
    const e = app.boxPowerOf(b.id);
    return [b.id, { name: b.name, from: e ? app.boxPowerWhereText(e) : null }];
}));
const boxItems = (was, now) => [...now].filter(([id, b]) => (was.get(id) || {}).from !== b.from)
    .map(([id, b]) => ({ box: id, name: b.name, powered_from: [was.get(id).from, b.from] }));

function sayBox(ctx, b) {
    const app = ctx.app;
    const e = app.boxPowerOf(b.id);
    const spec = app.boxPowerSpec(b.box);
    const p = app.boxPowerPlacements().find(x => x.chain.some(c => c.box.id === b.id));
    const lost = app.boxPowerLost().find(x => x.boxId === b.id);
    const at = e && e.at;
    const layer = at && ctx.allScreens.find(l => String(l.id) === String(at.layerId));
    const d = at && at.kind === 'distro' && app.getDistros().find(x => String(x.id) === String(at.distroId));
    return {
        id: b.id, name: b.name, daisy_chains: app.boxPowerHasThru(b.box),
        powered_from: !e ? null : {
            in_words: app.boxPowerWhereText(e),
            ...(layer ? { screen: layer.name, circuit: at.circuit, at: at.kind, ...(app.boxPowerEndRun(e) ? { run: app.boxPowerEndRun(e) } : {}) } : {}),
            ...(d ? { distro: app.distroLabel(d), output: Number(at.number), socket: Number(at.tail) } : {}),
            ...(at.kind === 'chain' ? { after: at.from } : {}),
        },
        ...(p ? { volts: fig(p.volts, 0) } : {}), watts: fig(app.boxPowerWattsAt(spec, p ? p.volts : 120), 1),
        ...(spec ? {} : { takes_no_power: true }), ...(lost ? { lost_its_power: lost.text } : {}),
    };
}

// One entry of power_boxes as the app keeps a spot; what it names is found
// before anything is done.
function spotOf(ctx, v, i) {
    const app = ctx.app;
    const ways = ['screen', 'distro', 'after'].filter(k => v[k] !== undefined);
    if (ways.length !== 1) ctx.refuse(`boxes[${i}]: send one of screen (with circuit and at), distro (with output), after.`);
    if (v.screen !== undefined) {
        const l = ownerNamed(ctx, v.screen);
        if (!v.circuit || !v.at) ctx.refuse(`boxes[${i}]: a screen needs circuit, and at: start or end.`);
        const num = circuitOf(ctx, l, v.circuit);
        const at = { kind: v.at, layerId: l.id, circuit: num };
        if (v.at === 'end') {
            const runs = app._boxPowerCircuitRuns(l, num);
            const run = runs[(v.run || 1) - 1];
            if (!run) ctx.refuse(`boxes[${i}].run: circuit ${num} of ${l.name} has ${runs.length} run${runs.length === 1 ? '' : 's'}.`);
            at.panel = run.tail;
        }
        return at;
    }
    if (v.after !== undefined) return { kind: 'chain', from: boxOf(ctx, v.after).id };
    const d = distroOf(ctx, v.distro);
    if (!v.output) ctx.refuse(`boxes[${i}]: a distro needs output.`);
    const face = app.faceBox(d, v.output);
    if (!app.boxPowerDistroOffered(d, v.output)) {
        ctx.refuse(`A breakout box takes an output with one circuit, or a spare circuit of a multi that runs to a screen already. Output ${v.output} of ${app.distroLabel(d)} is neither.`);
    }
    const size = face ? face.size : 6;
    const tail = v.socket || (size === 1 ? 1 : ctx.refuse(`boxes[${i}]: say which socket of output ${v.output}, 1 to ${size}.`));
    if (tail > size) ctx.refuse(`boxes[${i}].socket: output ${v.output} of ${app.distroLabel(d)} has ${size} circuit${size === 1 ? '' : 's'}.`);
    return { kind: 'distro', distroId: d.id, number: v.output, tail };
}

// The circuits past what they may carry: a box may not make one, nor add to one.
const over = (ctx) => english(() => new Map(ctx.allScreens.flatMap(l => circuitLines(ctx, l)).filter(c => c.over)
    .map(c => [`${c.screen_id}:${c.circuit}`, c])));

export const tools = {
    list_box_power: (args, ctx) => english(() => ctx.page(boxesOf(ctx.app), args, 'boxes', b => sayBox(ctx, b))),

    power_boxes(args, ctx) {
        const app = ctx.app;
        const spots = args.boxes.map((v, i) => spotOf(ctx, v, i));
        const jobs = args.boxes.map((v, i) => {
            const b = boxOf(ctx, v.box);
            if (!app.boxPowerSpec(b.box)) ctx.refuse(`${b.name} has no power in the app.`);
            return { id: b.id, name: b.name, box: b.box, at: spots[i] };
        });
        const before = over(ctx);
        return planned(ctx, {
            label: jobs.length === 1 ? `Power ${jobs[0].name}` : `Power ${jobs.length} breakout boxes`,
            look: seeBoxes(app), items: boxItems, count: (items) => items.filter(i => i.box).length,
            work(said) {
                jobs.forEach(j => {
                    if (j.at.kind === 'chain') {
                        const from = app.boxPowerOf(j.at.from);
                        const up = boxesOf(app).find(b => b.id === j.at.from);
                        const no = [j, up].find(b => !app.boxPowerHasThru(b.box));
                        if (no) ctx.refuse(`${no.name} cannot be daisy chained. Only the XD and XD-T can.`);
                        if (!from) ctx.refuse(`${up.name} has no power itself. Power it first, in this call or before.`);
                        const next = app.boxPowerChild(j.at.from);
                        if (next && next.box.id !== j.id) ctx.refuse(`${up.name} has ${app.boxPowerTitle(next.box)} after it already. Chain ${j.name} after the last one.`);
                        if (next) return;
                        if (!app.chainBoxPower(j.at.from, j.id)) planned.stop(ctx, said, `${j.name} cannot go after ${up.name}: a chain cannot run in a circle.`);
                    } else if (!app.setBoxPower(j.id, { ...j.at })) planned.stop(ctx, said, `The app did not take ${j.name} there.`);
                });
                app._circuitTailCache = null;
                const now = [...over(ctx)].filter(([k, c]) => !before.has(k) || c.amps > before.get(k).amps).map(([, c]) => c);
                if (now.length) {
                    ctx.refuse(`${now.map(c => `${c.name} of ${c.screen} would carry ${c.amps} A of ${c.may_carry_a} A`).join('; ')}. Nothing was changed. `
                        + 'Power the box from a circuit with room, or from a spare one of a distro.');
                }
            },
        });
    },

    unpower_boxes(args, ctx) {
        const app = ctx.app;
        const some = args.screens || args.where;
        if (!!some === !!args.boxes) ctx.refuse('Send boxes, or screens or where for every box on the circuits of those screens.');
        let refused = [], list;
        if (args.boxes) {
            list = [...new Set(args.boxes.map(b => boxOf(ctx, b).id))].map(id => boxesOf(app).find(b => b.id === id));
            const off = list.find(b => !app.boxPowerOf(b.id));
            if (off) ctx.refuse(`${off.name} has no power to take off.`);
        } else {
            const got = ownersFor(ctx, args);
            refused = got.refused;
            const ids = new Set(got.owners.map(l => String(l.id)));
            const on = new Set(app.boxPowerPlacements().filter(p => p.layer && ids.has(String(p.layer.id))).map(p => p.head.box.id));
            list = boxesOf(app).filter(b => on.has(b.id));
        }
        return planned(ctx, {
            label: list.length === 1 ? `Take the power off ${list[0].name}` : `Take the power off ${list.length} breakout boxes`, refused,
            look: seeBoxes(app), items: boxItems, count: (items) => items.filter(i => i.box).length,
            work: (said) => list.forEach(b => {
                // (gone already with the box before it)
                if (app.boxPowerOf(b.id) && !app.removeBoxPower(b.id)) planned.stop(ctx, said, `The power of ${b.name} did not come off.`);
            }),
        });
    },
};

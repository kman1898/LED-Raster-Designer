// The show's fiber as the assistant's tools name it: links, processor
// outputs, fibers, barrels and locations, each found by its id or by the
// name the app shows, and the locked screens that hold one. Used by
// assistant-fiber.js, assistant-patch.js, assistant-fiberplan.js and
// assistant-signals.js.
//
// The tools use the Fiber Plan's own actions (app-fiber-plan.js), which read
// the plan as it was last drawn. That tab may never have been opened, so a
// tool calls ready() first and redrawn() between two actions.

// Names in an answer are English, whatever the app's language.
export const en = (fn) => lrdI18n.within('en', fn);

// The plan drawn from the show as it is now, its tab open or not.
export async function ready(ctx) {
    await ctx.app._fpLoadManifest();
    redrawn(ctx.app);
}

export function redrawn(app) {
    const st = app._fpState();
    if (!st.drag && (!st.model || !st.layout || st.sig !== app._fpSignature())) app._fpRender();
}

// The length a text says, in the show's unit, or null for none.
export function lengthOf(ctx, field, text) {
    const read = ctx.app.parseTypedCableLength(text);
    if (read.bad) ctx.refuse(`${field}: "${text}" is no length. Send one like "300" or "300 ft".`);
    return read.n;
}
export const typedLength = (app, v) => (v === undefined || v === null || v === '' ? null : app.parseCableLength(v));

// ---- links and outputs -------------------------------------------------------

// Every box input: { id, name, b, inp, out }, `out` the output that feeds it
// (an entry of outputs()), or null.
export function links(app) {
    const m = en(() => app._fpModel());
    const outs = new Map(outputsOf(m).map(o => [o.id, o]));
    return m.boxes.flatMap(b => b.inputs.map(inp => ({
        id: `${b.id}:${inp.key}`, name: `${b.title} ${inp.title}`, b, inp, out: inp.from ? outs.get(inp.from.out.id) : null,
    })));
}

// Every processor output: { id, name, proc, link }, `link` the id of the box
// input it feeds, or null.
export const outputs = (app) => outputsOf(en(() => app._fpModel()));
const outputsOf = (m) => m.procs.flatMap(p => p.outputs.map(o => ({
    id: o.id, name: `${p.name} ${o.title}`, proc: p, link: o.boxId ? `${o.boxId}:${o.linkKey}` : null })));

export const findLink = (ctx, ref) => ctx.find(links(ctx.app), ref, 'fiber link');
export const findOutput = (ctx, ref) => ctx.find(outputs(ctx.app), ref, 'fiber output');

export function findBox(ctx, ref) {
    return ctx.find(en(() => ctx.app._fpModel()).boxes.map(b => ({ ...b, name: b.title })), ref, 'breakout box');
}

// ---- fibers, barrels, locations ------------------------------------------------

const nameOfFiber = (app, c) => c.name || en(() => app.fiberCableTypeText(c));
export const fiberName = (app, id) => { const c = app.getFiberCable(id); return c ? nameOfFiber(app, c) : ''; };
export const findFiber = (ctx, ref) => ctx.find(ctx.app.getFiberCables(), ref, 'fiber', c => nameOfFiber(ctx.app, c));
export const findFibers = (ctx, list) => [...new Set(list.map(f => findFiber(ctx, f)))];

export function findBarrel(ctx, ref) {
    const list = ctx.app._fpAllBarrels();
    const hit = list.find(b => b.id === String(ref));
    return hit || ctx.refuse(`There is no barrel with the id "${ref}". Read list_barrels again.`);
}

export const findLocation = (ctx, ref) => (ref === null ? null : ctx.find(ctx.app.getBeaches(), ref, 'location (beach)').id);
export const locationName = (app, id) => (id ? app._fpBeachName(id) || null : null);

// The strands a call names, each of them one the fiber has.
export function strandsOf(ctx, cable, list, field = 'strands') {
    const have = ctx.app._fpPositions(cable);
    const odd = list.find(n => !have.includes(n));
    if (odd !== undefined) {
        ctx.refuse(`${field}: ${nameOfFiber(ctx.app, cable)} has no ${ctx.app._fpLane(cable)} ${odd}. It has ${ctx.app.fiberStrandRangeText(have)}.`);
    }
    return [...new Set(list)];
}

// ---- locked screens ------------------------------------------------------------

// The locked screens these boxes feed.
export function lockedOn(app, boxIds) {
    const all = new Map(app._fiberAllBoxes().map(b => [b.box.id, b.box]));
    return [...new Set([...new Set(boxIds)].filter(id => all.has(id))
        .flatMap(id => app._fpBoxLayers(all.get(id), true)).filter(l => app._layerLocked(l)))];
}

export function refuseIfHeld(ctx, boxIds) {
    const held = lockedOn(ctx.app, boxIds);
    if (held.length) ctx.refuseLocked(held);
}

// The boxes a fiber, or some strands of it, runs to.
export const boxesOn = (app, cable, strands = null) => app._fpBoxesOfRun(cable.id, strands || app._fpPositions(cable));

// One action of the plan after another, each on the plan the one before left.
export async function oneByOne(ctx, list, act) {
    for (const [i, x] of list.entries()) {
        redrawn(ctx.app);
        await act(x, i);
        await ctx.settled();
    }
    redrawn(ctx.app);
}

// "1 fiber", "3 fibers".
export const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// hardware-tree: the processors, cards, breakout boxes and ports of the
// show, as an assistant's tools name them (assistant-processors.js,
// assistant-cards.js, assistant-ports.js, assistant-snakes.js,
// assistant-data_check.js). It reads the resolved tree the dock draws
// (_processorsResolved) and the placements (_assignment), and holds no rule
// of its own.
//
// A UNIT is what ports sit on: a card, a breakout box, or a processor that
// is its one card. { id, name, proc, card, box, owner }: `owner` is how the
// app's own port functions name it (_dataPortOwner). A port is a unit and
// the number printed beside the socket there.

// Words an assistant reads are English whatever the page's language.
export const en = (fn) => lrdI18n.within('en', fn);
// ...and what the person is asked is in the page's.
export const theirs = (fn) => lrdI18n.within(lrdI18n.page(), fn);

export const processors = (app) => app._processorsResolved || [];
export const cardsOf = (proc) => (proc.slots || []).map(s => s.card).filter(Boolean);
export const procName = (app, proc) => app._bProcessorTitle(proc);

function cardUnit(app, proc, card) {
    return { id: card.id, name: app.dataUnitTitle(proc, card).title, proc, card, box: null,
             owner: app._dataCableOwner('card', card.id) };
}
function boxUnit(app, proc, card, box) {
    return { id: box.id, name: box.displayTitle || box.name || box.deviceName, proc, card, box,
             owner: app._dataCableOwner('cvt', box.id) };
}

// A processor whose one card is its own face: the two are one unit.
export const isOneUnit = (proc) => cardsOf(proc).some(c => c.fixed);

// Every card, each followed by its boxes, in the order of the tray.
export function units(app) {
    return processors(app).flatMap(p => cardsOf(p).flatMap(c =>
        [cardUnit(app, p, c), ...(c.cvts || []).map(b => boxUnit(app, p, c, b))]));
}

export const findProcessor = (ctx, wanted) => en(() =>
    ctx.find(processors(ctx.app), wanted, 'processor', p => procName(ctx.app, p)));

// One card or box. A processor with no slots is meant by its own name.
function unitChoices(app, all) {
    return all.flatMap(u => (!u.box && u.card.fixed
        ? [{ id: u.proc.id, name: u.name, unit: u }, { id: u.id, name: '', unit: u }]
        : [{ id: u.id, name: u.name, unit: u }]));
}
export const findUnit = (ctx, wanted, only = null) => en(() => {
    const all = units(ctx.app).filter(u => !only || (only === 'box') === !!u.box);
    const word = only === 'box' ? 'breakout box' : only === 'card' ? 'card or one-piece processor' : 'card, breakout box or one-piece processor';
    return ctx.find(named(unitChoices(ctx.app, all), wanted), wanted, word).unit;
});
// A card "FIBER" of processor MAIN is "MAIN FIBER" on the tray: what was
// typed on the card itself is taken too, where no whole name fits.
function named(choices, wanted) {
    const text = String(wanted).trim().toLowerCase();
    if (choices.some(c => String(c.id) === String(wanted) || c.name.toLowerCase() === text)) return choices;
    return choices.map(c => {
        const own = c.unit && String((c.unit.box || c.unit.card).name || '');
        return own && own.toLowerCase() === text ? { ...c, name: own } : c;
    });
}

// A processor, card or box as the units to fill, in order.
export const findUnits = (ctx, wanted) => en(() => {
    const app = ctx.app;
    const all = units(app);
    const racks = processors(app).filter(p => !isOneUnit(p))
        .map(p => ({ id: p.id, name: procName(app, p), units: all.filter(u => u.proc === p && !u.box) }));
    const hit = ctx.find(named([...racks, ...unitChoices(app, all)], wanted), wanted, 'processor, card or breakout box');
    return hit.units || [hit.unit];
});

// The ports of a unit: [{ n, number, label, port }]. `n` is the number beside
// the socket on that unit, `number` the card's own count, which the app keys
// everything by.
export function ports(app, unit) {
    const list = (unit.box || unit.card).ports || [];
    return list.map(p => ({ n: app.dataSocketLocal(unit.owner, p.number), number: p.number,
                            label: app.dataSocketLabel(unit.owner, p.number), port: p }));
}

// One port of a unit, by its number or its label.
export const findPort = (ctx, unit, wanted) => en(() => {
    const all = ports(ctx.app, unit);
    const text = String(wanted).trim();
    const hit = all.find(p => String(p.n) === text)
        || all.find(p => String(p.label).toLowerCase() === text.toLowerCase());
    if (hit) return hit;
    const nums = all.map(p => p.n);
    return ctx.refuse(nums.length ? `${unit.name} has no port ${text}. Its ports are ${span(nums)}.`
        : `${unit.name} has no ports${unit.card.boxFed ? ' of its own: they are on breakout boxes. Add one with add_boxes' : ''}.`);
});

// The unit a port is on, as an answer names it.
export function unitOfPort(app, cardId, number) {
    const owner = app._dataPortOwner(cardId, number);
    const found = app._dockFindCard(cardId);
    if (!owner || !found) return null;
    return owner.kind === 'cvt' ? boxUnit(app, found.proc, found.card, owner.rec) : cardUnit(app, found.proc, found.card);
}
export function portWords(app, cardId, number) {
    const u = unitOfPort(app, cardId, number);
    return u ? { unit: { id: u.id, name: u.name }, port: app.dataSocketLocal(u.owner, number) } : null;
}

// The other end of a backup, as a port's record names it (backedBy, backsUp).
export function endWords(app, end) {
    const u = units(app).find(x => x.id === (end.cvtId || end.cardId));
    return { on: u ? u.name : end.boxTitle || end.cardTitle, port: end.localPort || end.port };
}

// "1-4, 7": numbers as a person reads them.
export function span(numbers) {
    const runs = [];
    [...new Set(numbers)].sort((a, b) => a - b).forEach(n => {
        const last = runs[runs.length - 1];
        if (last && n === last[1] + 1) last[1] = n;
        else runs.push([n, n]);
    });
    return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');
}

// What a screen's port carries and may carry: { percent, over } or null.
export function load(app, cardId, number) {
    const f = app._dockPortFill(cardId, number);
    if (!f || f.unknown || f.frac === undefined) return null;
    const pct = Math.round(f.frac * 100);
    return { percent: f.over ? Math.max(101, pct) : Math.min(100, pct), over: f.over };
}

// The locked screens with a port, main or backup, on these sockets of a
// card (every one of its, with none named). Nothing of theirs is on the
// screen's own record, so each tool asks here first.
export function lockedOn(app, cardId, numbers = null) {
    const mine = (n) => !numbers || numbers.includes(Number(n));
    const ids = new Set();
    const on = ((app._assignment && app._assignment.occupancy) || {})[cardId] || {};
    Object.keys(on).filter(mine).forEach(n => on[n].forEach(o => ids.add(String(o.layerId))));
    const pins = (app.project.port_assignments && app.project.port_assignments.pins) || [];
    pins.forEach(p => { if (p && p.cardId === cardId && mine(p.port)) ids.add(String(p.layerId)); });
    return app.project.layers.filter(l => ids.has(String(l.id)) && app._layerLocked(l));
}
export const lockedOnUnit = (app, unit) => lockedOn(app, unit.card.id,
    unit.box ? (unit.box.ports || []).map(p => Number(p.number)) : null);

export function refuseIfLocked(ctx, layers) {
    const held = [...new Set(layers)];
    if (held.length) ctx.refuseLocked(held);
}

// A placement the app turns down is said on the tray, not in a toast: read
// here, after each one.
export async function placing(ctx, run) {
    const app = ctx.app;
    app._assignmentError = null;
    await run();
    await ctx.settled();
    const why = app._assignmentError;
    if (!why) return;
    app._assignmentError = null;
    ctx.refuse(`${lrdI18n.toEnglish(String(why))} Nothing was changed.`);
}

// The beach a processor or a box stands on, by name, and the one asked for:
// { id, from_to } where it is another.
export const beachName = (app, rec) => (app.beachById(rec.beachId) || {}).name || null;
export function beachChange(ctx, rec, wanted) {
    const to = wanted === null ? null : ctx.find(ctx.app.getBeaches(), wanted, 'beach');
    const was = ctx.app.beachById(rec.beachId);
    return (was ? was.id : null) === (to ? to.id : null) ? null
        : { id: to ? to.id : null, from_to: [was ? was.name : null, to ? to.name : null] };
}

// A model of the catalog by its name or its id. `offered` are the ones that
// fit where it goes.
export const findModel = (ctx, offered, wanted, where) => {
    const text = String(wanted).trim().toLowerCase();
    const hit = offered.find(d => d.id === wanted) || offered.find(d => d.name.toLowerCase() === text);
    if (hit) return hit;
    const some = offered.slice(0, 30).map(d => d.name);
    return ctx.refuse(`There is no model called "${wanted}" ${where}. `
        + (some.length ? `There ${some.length === 1 ? 'is' : 'are'}: ${some.join(', ')}.` : 'None fits there.'));
};

export const processorModels = (app) => app._processorDevices('processor');
export function cardModels(app, proc) {
    const accepts = (app._processorDevice(proc.deviceId) || {}).accepts || [];
    return app._processorDevices('card').filter(d => accepts.includes(d.family));
}

// Puts a card in a slot (0-based), as the slot's own picker does.
export const putCard = (app, procId, slot, model, name) => app._processorRequest(
    `/api/processors/${procId}/slots/${slot}`, 'PUT', { deviceId: model.id, ...(name ? { name } : {}) }, 'Change Slot Card');

// A model change, asked about first as the gear does: what the new model
// would be past is the server's answer.
export async function modelCheck(ctx, url, wanted, accept) {
    const { models } = await (await fetch(`${url}/model`)).json();
    const model = findModel(ctx, (models || []).filter(m => !m.current), wanted, 'this can become');
    if (model.reason) ctx.refuse(`It cannot become ${model.name}. The app says: ${lrdI18n.toEnglish(String(model.detail || model.reason)).replace(/\.$/, '')}.`);
    const body = { deviceId: model.id, screens: ctx.app._assignmentScreens({ limits: true }) };
    const res = await fetch(`${url}/model/check`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const said = await res.json();
    if (!res.ok) ctx.refuse(said.error || 'That model cannot go there.');
    if ((said.over || []).length && !accept) {
        ctx.refuse(`${model.name} would be over its limits: ${said.over.join(' ')} Tell the person; `
            + 'send accept_over_limits: true only if they want it all the same.');
    }
    return { model, over: said.over || [] };
}

// What removing hardware asks the person.
export const askRemove = (names) => ({
    kind: 'delete',
    message: theirs(() => _t('Remove {names} from the show? Every screen port plugged in there comes off.', { names: _tList(names) })),
});

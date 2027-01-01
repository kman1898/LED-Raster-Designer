// The services and the distros (src/assistant_areas/distros.py), and what
// every power area shares: trying a change before it is made. Written as
// app-assistant.js says.
//
// A POWER CHANGE IS TRIED FIRST (trial). What plugging, a setting or a new
// breaker does to the circuits is only known by doing it, and a plan may
// change nothing. So the plan does the work on the show itself with
// everything that saves, draws or asks held still, reads what came of it, and
// puts every record back, in one turn of the page: nothing is sent, nothing is
// drawn, no step is made. It is how the app tries a drop itself
// (_holdPowerRecords). What the app would refuse is then a refusal of the
// plan, a dry run included, and circuits it would lay out again are in the
// answer before they are.
import { Refused } from './app-assistant.js';

const english = (fn) => lrdI18n.within('en', fn);
export const fig = (v, places = 1) => (Number.isFinite(Number(v)) ? +Number(v).toFixed(places) : null);

// ---- the circuits as they are, and what moved ------------------------------

// Every screen's circuits and multis: what a change is told by.
export function powerNow(app) {
    return english(() => {
        app._circuitTailCache = null;
        const distros = new Map(app.getDistros().map(d => [d.id, d]));
        return new Map([...app._replanRead(true)].map(([id, r]) => {
            const multis = new Map(Object.entries(r.multis).map(([i, m]) => {
                const d = distros.get(m.distroId);
                return [Number(i), {
                    name: m.name, circuits: r.circuits.filter(c => String(c.multi) === i).map(c => c.label),
                    ...(d ? { distro: app.distroLabel(d), output: m.number } : {}),
                }];
            }));
            const on = new Map(r.circuits.map(c => {
                const m = multis.get(Number(c.multi));
                return [c.key, { label: c.label, at: m && m.distro ? `${m.distro} ${m.output}.${c.tail}` : null }];
            }));
            const fed = new Map([...on].flatMap(([key, c]) => key.split(' ').map(k => [k, c.at])));
            return [id, { sig: r.sig, count: r.circuits.length, multis, on, fed }];
        }));
    });
}

// The circuits of a screen laid out again, said plainly: the ones that were
// and the ones there are now, [name, cabinets] each. Null where circuits only
// came or only went, or kept their cabinets.
function laidOutAgain(l, a, b) {
    const other = (x, y) => [...x.on].filter(([key]) => !y.on.has(key)).map(([key, c]) => [c.label, key.split(' ').length]);
    const were = other(a, b), now = other(b, a);
    if (!were.length || !now.length) return null;
    return { says: `${were.length} circuit${were.length === 1 ? '' : 's'} of ${l.name} laid out again as ${now.length}: `
                + 'they carry other cabinets than before, so the cabling changes.', were, now };
}

// One entry for each screen whose circuits or plugging differ.
export function powerMoved(ctx, was, now) {
    const out = [];
    for (const l of ctx.allScreens) {
        const a = was.get(l.id), b = now.get(l.id);
        if (!a || !b) continue;
        const item = {};
        if (a.sig !== b.sig) item.circuits = [a.count, b.count];
        const again = a.sig !== b.sig && laidOutAgain(l, a, b);
        if (again) item.laid_out_again = again;
        const text = (m) => JSON.stringify([m.distro || null, m.output || null, m.circuits.length, m.name]);
        const same = new Set([...a.multis.values()].map(text));
        const plugged = [...b.multis.values()].filter(m => m.distro && !same.has(text(m)));
        if (plugged.length) item.plugged = plugged.map(m => ({ multi: m.name, distro: m.distro, output: m.output, circuits: m.circuits }));
        const off = [...a.on].filter(([key, c]) => c.at && key.split(' ').some(k => !b.fed.get(k))).map(([, c]) => c.label);
        if (off.length) item.unplugged = off;
        const moved = [...b.on].filter(([key, c]) => c.at && (a.on.get(key) || {}).at && a.on.get(key).at !== c.at);
        if (moved.length) item.moved = moved.map(([key, c]) => [c.label, a.on.get(key).at, c.at]);
        const named = [...b.on].filter(([key, c]) => a.on.has(key) && a.on.get(key).label !== c.label);
        if (named.length) item.renamed = named.map(([key, c]) => [a.on.get(key).label, c.label]);
        if (Object.keys(item).length) out.push({ ...ctx.ref(l), ...item });
    }
    return out;
}

// What the app says is wrong with the distros and circuits, in its own words.
export function powerWarnings(app) {
    return [...new Set([...app.getDistros().flatMap(d => app.distroChecks(d).map(c => c.text)),
        ...app.breakerOverLines(app.breakerOverChecks()).map(c => c.text || String(c)),
        ...app.getDistroLoads().filter(l => l.over).map(l => `${l.name} carries ${fig(l.amps)} A and is held to ${fig(l.limitA)} A.`),
        ...app.getServiceLoads().filter(s => s.over).map(s => `${s.name} carries ${fig(s.amps)} A and is held to ${fig(s.limitA)} A.`)])];
}

// ---- trying a change ---------------------------------------------------------

// Nothing of these runs in a trial: they save, draw, or write the page.
const HELD = ['_persistDistros', '_persistBoxPower', '_persistSupplyHarmonics', 'saveClientSideProperties',
    'debouncedSaveState', '_flushPendingSaveState', '_takeStep', '_replanRecord', '_noteUnsavedState', '_watchRepack',
    'updateUI', 'renderLayers', 'loadLayerToInputs', 'renderHardwareDock', 'refreshSocaRuns', 'refreshDistroPanel',
    'refreshSplitterPanel', 'updatePowerLabelEditor', 'updatePowerCapacityDisplay', 'updatePortCapacityDisplay',
    'syncCustomModeControls', 'updateCustomPowerUI', '_syncCustomFillReadout', '_notePowerRedraw', '_rebuildAfterGesture',
    '_restateNaming', 'boxPowerRefreshViews', '_syncMirrorScreens', '_s3dFollowFooters'];

// What the app says no with, whichever way it says it.
function listen(app, said, trying) {
    const own = new Map();
    const put = (name, fn) => {
        own.set(name, Object.getOwnPropertyDescriptor(app, name));
        app[name] = fn;
    };
    const plain = (t) => lrdI18n.toEnglish(String(t));
    const toast = app._toast;
    put('_toast', (msg, isError, ms) => {
        if (isError) said.errors.push(plain(msg));
        return trying ? document.createElement('div') : toast.call(app, msg, isError, ms);
    });
    put('_dockSay', (msg) => { if (msg) said.notes.push(plain(msg)); });
    // Plugged into standard breakers, the circuits are laid out again: the
    // tool asks that itself, before (repackAsk).
    put('_askPlug80', (info, again) => { said.repack.push(info); app._plug80Again(again); });
    put('_askCrowding', (d, made) => {
        const list = english(() => made.map(m => `${app._crowdWho(m.members)} on ${m.where}`));
        said.errors.push(`That output would become one circuit, and it has more on it: ${list.join('; ')}. `
            + 'Take them off first with unplug_circuits.');
        return Promise.resolve('cancel');
    });
    // A locked screen the app holds still while the rest changes is listed
    // as refused (stays); any other ends the change.
    const shut = app._showLockedError;
    put('_showLockedError', (layers, why, ...more) => {
        if (said.stays && !why) return undefined;
        if (!trying) return shut.call(app, layers, why, ...more);
        return void said.locked.push(...(layers || []));
    });
    if (trying) {
        put('appAsk', (o = {}) => {
            said.errors.push(`The app asks first: "${plain(o.message || o.title || '')}" The person has to do this one in the app.`);
            return new Promise(() => {});
        });
        put('_putLayer', () => new Promise(() => {}));
        put('updateLayers', (layers, step = false, action = 'Update Layers') => {
            app._circuitTailCache = null;
            if (step) app.saveState(action);
        });
        HELD.forEach(k => { if (typeof app[k] === 'function') put(k, () => (k === '_s3dFollowFooters' ? [] : undefined)); });
    }
    return () => own.forEach((desc, name) => { if (desc) Object.defineProperty(app, name, desc); else delete app[name]; });
}

const heard = (trying = false) => ({ errors: [], notes: [], locked: [], repack: [], held: [], trying });

// `run` changes the rest and leaves the locked ones of `layers` as they are,
// as the app does by hand: they go in the answer's refused, with `why`.
function stays(app, said, layers, why, run) {
    said.held.push(...layers.filter(l => app._layerLocked(l)).map(l => ({ id: l.id, name: l.name, why })));
    said.stays = true;
    try { return run(); } finally { said.stays = false; }
}

// Ends a change that did not happen, in the app's own words where it gave any.
function stop(ctx, said, otherwise) {
    if (said.locked.length) ctx.refuseLocked([...new Set(said.locked)]);
    const why = [...new Set([...said.errors, ...said.notes])].join(' ');
    throw new Refused(`${why || otherwise || 'The app did not take that change.'} Nothing was changed.`);
}

// Every record of `thing` but the ones `skip` names, to be put back in place.
function hold(thing, skip) {
    const was = Object.keys(thing).filter(k => !skip(k)).map(k => {
        const v = thing[k];
        return [k, v, v && typeof v === 'object' && k[0] !== '_' ? JSON.stringify(v) : null];
    });
    const names = new Set(was.map(([k]) => k));
    return () => {
        Object.keys(thing).forEach(k => { if (!skip(k) && !names.has(k)) delete thing[k]; });
        was.forEach(([k, v, text]) => {
            if (text !== null && JSON.stringify(v) !== text) thing[k] = JSON.parse(text);
            else if (thing[k] !== v) thing[k] = v;
        });
    };
}

// The app's own fields, its sets and maps with what was in them.
function holdApp(app) {
    const was = Object.keys(app).filter(k => 'value' in Object.getOwnPropertyDescriptor(app, k)).map(k => [k, app[k]]);
    const filled = was.filter(([, v]) => v instanceof Set || v instanceof Map).map(([, v]) => [v, [...v]]);
    const names = new Set(was.map(([k]) => k));
    return () => {
        Object.keys(app).forEach(k => { if (!names.has(k)) delete app[k]; });
        was.forEach(([k, v]) => { if (app[k] !== v) app[k] = v; });
        filled.forEach(([set, all]) => {
            const now = [...set];
            if (now.length === all.length && now.every((x, i) => x === all[i]
                || (Array.isArray(x) && Array.isArray(all[i]) && x[0] === all[i][0] && x[1] === all[i][1]))) return;
            set.clear();
            all.forEach(x => (set instanceof Map ? set.set(x[0], x[1]) : set.add(x)));
        });
    };
}

// `work` done on the show and taken back, all in this turn of the page:
// { said, result, seen }, `seen` what `look` read while it stood. A refusal of
// the app's is thrown.
export function trial(ctx, work, look) {
    const app = ctx.app, project = app.project, view = window.canvasRenderer;
    const said = heard(true);
    const order = project.distros;              // (a new order is a new list)
    const back = [holdApp(app), app._holdPowerRecords(), () => { project.distros = order; },
        hold(project, k => ['layers', 'distros', 'pullSheetEdits'].includes(k)),
        ...project.layers.map(l => hold(l, k => k.startsWith('power') || k === 'panels' || k === 'imageData'))];
    const hear = listen(app, said, true);
    const fetched = window.fetch;
    const drawn = Object.getOwnPropertyDescriptor(view, 'render');
    window.fetch = () => new Promise(() => {});
    navigator.sendBeacon = () => true;          // no line of the log for what did not happen
    view.render = () => {};
    try {
        const result = work(said);
        if (said.errors.length || said.locked.length) stop(ctx, said);
        app._circuitTailCache = null;
        return { said, result, seen: look() };
    } finally {
        hear();
        if (drawn) Object.defineProperty(view, 'render', drawn); else delete view.render;
        delete navigator.sendBeacon;
        window.fetch = fetched;
        back.reverse().forEach(put => put());
        app._circuitTailCache = null;
    }
}

// What the person is asked where plugging in lays circuits out again: the
// app's own question (_askPlug80), in the page's language.
function repackAsk(app, list) {
    return lrdI18n.within(lrdI18n.page(), () => list.map(({ d, layer, wall, from, to, cap }) => {
        const group = wall.length > 1 ? app.getGroupOfLayer(layer) : null;
        const screen = (group && group.name) || layer.name;
        const breaker = fig(cap.breakerA, 2);
        return `${_t('{distro} fills each {breaker} A circuit to {usable} A (80%).',
            { distro: app.distroLabel(d), breaker, usable: fig(breaker * 0.8, 2) })} `
            + (from === to
                ? _tn("{screen}'s circuits have to be laid out again: its {n} circuit carries other cabinets, and the cabling changes.",
                    "{screen}'s circuits have to be laid out again: its {n} circuits carry other cabinets, and the cabling changes.",
                    from, { screen })
                : _tn("{screen}'s circuits have to be laid out again: {n} circuit becomes {to}, and the cabling changes.",
                    "{screen}'s circuits have to be laid out again: {n} circuits become {to}, and the cabling changes.",
                    from, { screen, to }));
    }).join('\n'));
}

// A PLAN for a power change. `work(said)` does it with the app's own actions,
// in one turn, and throws (stop) where the app did not take it; it is run once
// on trial and once for real. `look()` reads what this tool changes besides
// the circuits, and `items(was, now, result)` says it; the screens whose
// circuits moved follow by themselves, and last what the app finds wrong that
// it did not before ({ now_wrong }).
export function planned(ctx, { label, work, look = () => null, items = () => [], refused = [], count, ask, screens = true }) {
    const app = ctx.app;
    const see = () => english(() => ({ power: screens ? powerNow(app) : null, own: look(), wrong: powerWarnings(app) }));
    const tell = (was, now, result) => english(() => {
        const list = [...items(was.own, now.own, result), ...(screens ? powerMoved(ctx, was.power, now.power) : [])];
        const wrong = now.wrong.filter(w => !was.wrong.includes(w));
        return list.length && wrong.length ? [...list, { now_wrong: wrong.slice(0, 20) }] : list;
    });
    const many = (list) => (count ? count(list) : list.filter(i => !i.now_wrong).length);
    const first = see();
    const t = trial(ctx, work, see);
    const list = tell(first, t.seen, t.result);
    t.said.held.forEach(h => { if (!refused.some(r => r.id === h.id)) refused.push(h); });
    const asked = ask || (t.said.repack.length ? { kind: 'repack', message: repackAsk(app, t.said.repack) } : null);
    const plan = {
        label: typeof label === 'function' ? label(list) : label, items: list, refused,
        count: many(list), ...(asked ? { ask: asked } : {}),
        async apply() {
            const was = see();
            const said = heard();
            const end = listen(app, said, false);
            let result;
            try {
                result = work(said);
                await ctx.settled();
            } finally {
                end();
            }
            app._circuitTailCache = null;
            plan.items = tell(was, see(), result);
            if (!plan.items.length) stop(ctx, said);
            plan.count = many(plan.items);
        },
    };
    return plan;
}
planned.stop = stop;
planned.stays = stays;

// ---- the distros -------------------------------------------------------------

const wireWord = (c) => (c === 'll' ? 'line_to_line' : 'line_to_neutral');

// The things of `list` a call names, * for any letters; `loose` holds the
// ones only a * took in.
function named(ctx, list, wanted, word, nameOf) {
    const hits = new Set(), exact = new Set();
    wanted.forEach(w => {
        if (typeof w === 'string' && w.includes('*')) {
            const some = list.filter(t => ctx.matches(w, nameOf(t)));
            if (!some.length) ctx.refuse(`No ${word} is called "${w}".`);
            some.forEach(t => hits.add(t));
        } else {
            const t = ctx.find(list, w, word, nameOf);
            hits.add(t);
            exact.add(t);
        }
    });
    return { all: list.filter(t => hits.has(t)), exact };
}
export const distroOf = (ctx, wanted) => ctx.find(ctx.app.getDistros(), wanted, 'distro', d => ctx.app.distroLabel(d));
const serviceOf = (ctx, wanted) => ctx.find(ctx.app.getServices(), wanted, 'service', s => s.name || s.id);

// The locked screens a distro feeds.
export const lockedOn = (ctx, d) => ctx.allScreens.filter(l => ctx.app._layerLocked(l)
    && Object.values(l.powerSocaDistro || {}).includes(d.id));

// The distros a change is for, as ctx.editable has the screens: one that
// feeds a locked screen refuses the call where it is named, and is left out
// where a * took it in.
export function editable(ctx, wanted) {
    const { all, exact } = named(ctx, ctx.app.getDistros(), wanted, 'distro', d => ctx.app.distroLabel(d));
    const held = all.map(d => [d, lockedOn(ctx, d)]).filter(([, by]) => by.length);
    if (held.some(([d]) => exact.has(d)) || (held.length && held.length === all.length)) {
        ctx.refuseLocked([...new Set(held.flatMap(([, by]) => by))]);
    }
    return { list: all.filter(d => !held.some(([h]) => h === d)),
             refused: held.map(([d, by]) => ({ id: d.id, name: ctx.app.distroLabel(d), why: `it feeds ${by.map(l => l.name).join(', ')}, locked` })) };
}

// A distro's settings in the words of the tool.
function settings(app, d) {
    const feeder = app.distroFeeder(d);
    const beach = app.beachById(d.beachId);
    return {
        name: app.distroLabel(d), type: d.typeName || '', system: app._distroSystemId(d), power_in: d.input || null,
        rating_a: Number(d.ratingA) || null, breakers_100_rated: !!d.breakers100, main_100_rated: !!d.main100,
        neutral_200: !!d.neutral200, accept_overload: !!d.overloadAccepted,
        beach: beach ? beach.name : null, service: feeder.service ? feeder.service.name || feeder.service.id : null,
        powered_thru: feeder.from ? app.distroLabel(feeder.from) : null, leg_order: d.phasing || null,
        single_outputs_paired: d.directPhasing === 'paired', two_fer_outputs: app.distroTwoferOutputs(d),
        // (rows of outputs say it themselves, and the app hides the list)
        ...(app.distroFace(d) ? {} : { offers: app.distroOutputs(d).map(t => t.id) }),
        outputs: app.distroRows(d).map(r => ({
            row: r.id, connector: r.connector, count: r.count, wired: wireWord(r.coupling), breaker_a: r.breakerA,
            ...(r.connectorA ? { connector_a: r.connectorA } : {}), ...(r.edisonType ? { edison: r.edisonType } : {}),
            ...(r.pairedWith ? { same_circuits_as: r.pairedWith } : {}),
        })),
    };
}
const changes = (was, now) => Object.fromEntries(Object.keys(now)
    .filter(k => JSON.stringify((was || {})[k]) !== JSON.stringify(now[k])).map(k => [k, [was ? was[k] : null, now[k]]]));

const presets = (app) => [
    ...app.builtInDistroPresets().map(p => ({ id: p.id, name: p.name, saved: false, preset: p })),
    ...(app._customDistroPresets || []).map(p => ({ id: p.name, name: p.name, saved: true, preset: p })),
];
// The saved presets, read before a plan that names one.
const needsPresets = (sets) => sets.some(v => v && v.preset !== undefined);

// The rows of `outputs` as the app keeps them, held to what the system takes.
function rows(ctx, list, sys) {
    const app = ctx.app;
    const ids = new Set();
    return list.map((r, i) => {
        const conn = app.distroConnector(r.connector);
        const offered = app.connectorCouplings(conn, sys).map(o => o.coupling);
        if (!offered.length) ctx.refuse(`outputs[${i}]: ${conn.short} does not go with a ${sys.id} distro. Read list_distro_choices.`);
        const want = r.wired === undefined ? offered[0] : r.wired === 'line_to_line' ? 'll' : 'ln';
        if (!offered.includes(want)) ctx.refuse(`outputs[${i}]: ${conn.short} on ${sys.id} is ${offered.map(wireWord).join(' or ')}.`);
        if (r.row !== undefined && (!/^r\d+$/.test(r.row) || ids.has(r.row))) ctx.refuse(`outputs[${i}].row: "${r.row}" is no row id of its own. Send one like "r1", or leave it out.`);
        if (r.row) ids.add(r.row);
        if (r.edison !== undefined && r.connector !== 'edison') ctx.refuse(`outputs[${i}].edison: only for an edison row.`);
        if (r.same_circuits_as !== undefined && !list.some(o => o !== r && o.row === r.same_circuits_as)) {
            ctx.refuse(`outputs[${i}].same_circuits_as: no other row sent is called "${r.same_circuits_as}". Give that row its row id.`);
        }
        return { ...(r.row ? { id: r.row } : {}), connector: r.connector, count: r.count, coupling: want,
                 ...(r.breaker_a !== undefined ? { breakerA: r.breaker_a } : {}), ...(r.connector_a !== undefined ? { connectorA: r.connector_a } : {}),
                 ...(r.connector === 'edison' ? { edisonType: r.edison || '5-15' } : {}),
                 ...(r.same_circuits_as ? { pairedWith: r.same_circuits_as } : {}) };
    });
}

// The settings `v` put on distro `id`, each with the action behind its own
// control on the distro's gear.
function setUp(ctx, said, id, v) {
    const app = ctx.app;
    const live = () => app.getDistros().find(d => d.id === id);
    const must = (ok, why) => { if (!ok) stop(ctx, said, why); };
    const wants = (key, now) => v[key] !== undefined && v[key] !== now;
    const service = v.service ? serviceOf(ctx, v.service) : null;
    const thru = v.powered_thru ? distroOf(ctx, v.powered_thru) : null;
    // off the old ones first: they hold the system
    const on = app.distroService(live()), from = app.distroFeeder(live()).from;
    if (v.service !== undefined && on && (!service || service.id !== on.id)) app.setDistroService(id, null);
    if (v.powered_thru !== undefined && from && (!thru || thru.id !== from.id)) app.setDistroFeeder(id, { from: 'service' });
    if (v.preset !== undefined) {
        const p = ctx.find(presets(app), v.preset, 'preset');
        must(app.applyDistroPreset(id, p.preset), 'The app did not take that preset.');
    }
    const d = live();
    const sys = (v.system && app.distroSystemById(v.system)) || app.distroSystem(d);
    const patch = {};
    if (wants('name', d.name)) patch.name = v.name;
    if (wants('type', d.typeName || '')) patch.typeName = v.type;
    if (wants('system', app._distroSystemId(d))) patch.system = v.system;
    if (wants('power_in', d.input || null)) {
        const input = v.power_in === null ? null : app.distroInputs().find(i => i.id === v.power_in);
        if (input === undefined || (input && sys && !input.systems.includes(sys.id))) {
            ctx.refuse(`power_in: "${v.power_in}" does not go with ${sys ? sys.id : 'this distro'}. These do: `
                + `${app.distroInputs().filter(i => !sys || i.systems.includes(sys.id)).map(i => i.id).join(', ')}.`);
        }
        patch.input = input ? input.id : null;
        if (input) patch.ratingA = input.ratingA;
    }
    if (v.rating_a !== undefined) patch.ratingA = v.rating_a;
    if (wants('breakers_100_rated', !!d.breakers100)) patch.breakers100 = v.breakers_100_rated;
    if (wants('main_100_rated', !!d.main100)) patch.main100 = v.main_100_rated;
    if (wants('neutral_200', !!d.neutral200)) patch.neutral200 = v.neutral_200;
    if (wants('accept_overload', !!d.overloadAccepted)) patch.overloadAccepted = v.accept_overload;

    if (v.beach !== undefined) patch.beachId = v.beach === null ? null : ctx.find(app.getBeaches(), v.beach, 'beach').id;
    if (wants('leg_order', d.phasing || null)) {
        const ids = app.powerPhasingSchemes().map(s => s.id).concat(app.distroRegion({ ...d, ...(sys ? { system: sys.id } : {}) }) === 'eu' ? ['whole-ln'] : []);
        if (v.leg_order !== null && !ids.includes(v.leg_order)) ctx.refuse(`leg_order: "${v.leg_order}" is none of ${ids.join(', ')}.`);
        patch.phasing = v.leg_order;
    }
    if (wants('single_outputs_paired', d.directPhasing === 'paired')) patch.directPhasing = v.single_outputs_paired ? 'paired' : null;
    if (v.outputs !== undefined) {
        if (!sys) ctx.refuse('Give the distro a system first: outputs follow it.');
        patch.outputRows = rows(ctx, v.outputs, sys);
    }
    if (v.offers !== undefined) {
        if (v.outputs === undefined ? app.distroFace(d) : v.outputs.length) {
            ctx.refuse(`offers is for a distro with no fixed outputs, and ${app.distroLabel(d)} has rows of them. Change outputs, or send outputs [] with offers.`);
        }
        const has = app.distroOutputs(d).map(t => t.id), want = new Set(v.offers);
        if (has.length !== want.size || !has.every(t => want.has(t))) patch.outputs = [...want];
    }
    if (Object.keys(patch).length) must(app.updateDistro(id, patch, 'Edit Distro'), 'The app did not take those settings.');
    if (v.outputs !== undefined) {
        const kept = app.distroRows(live());
        const lost = v.outputs.filter(r => r.same_circuits_as && !kept.some(k => k.pairedWith === r.same_circuits_as));
        if (lost.length) ctx.refuse('same_circuits_as: both rows need the same number of circuits, wired the same, and neither may share with a third.');
    }
    if (service && (app.distroService(live()) || {}).id !== service.id) must(app.setDistroService(id, service.id));
    if (thru && (app.distroFeeder(live()).from || {}).id !== thru.id) {
        if (!app.feederSources(live()).some(x => x.id === thru.id)) {
            ctx.refuse(`${app.distroLabel(live())} cannot be powered thru ${app.distroLabel(thru)}: both need the same system, and no circle of distros.`);
        }
        must(app.setDistroFeeder(id, { from: thru.id }));
    }
    if (v.two_fer_outputs !== undefined) {
        const has = app.distroTwoferOutputs(live());
        has.filter(n => !v.two_fer_outputs.includes(n)).forEach(n => {
            app.removeTwofer(id, n);
            if (app.distroTwoferOutputs(live()).includes(n)) stop(ctx, said, `The two-fer on output ${n} did not come off.`);
        });
        v.two_fer_outputs.filter(n => !has.includes(n)).forEach(n => must(app.addTwofer(id, n)));
    }
}

const seeDistros = (app) => () => new Map(app.getDistros().map(d => [d.id, settings(app, d)]));
const distroItems = (was, now) => [...now].map(([id, s]) => {
    const from_to = changes(was.get(id), s);
    return was.has(id) ? { distro: id, name: s.name, from_to } : { distro: id, name: s.name, added: true, settings: s };
}).filter(i => i.added || Object.keys(i.from_to).length);

// One list of jobs from `set` with the things it is for, or from `updates`.
function jobsOf(ctx, args, { many, one, pick, take }) {
    if (!!args.updates === !!args.set) ctx.refuse(`Send set (with ${many}), or updates (one entry a ${one}).`);
    if (args.updates && args[many]) ctx.refuse(`updates names its own ${many}. Leave ${many} out.`);
    if (args.set && !args[many]) ctx.refuse(`Say which: ${many}, a list of names or ids.`);
    const jobs = args.set ? [] : args.updates.map(({ [one]: wanted, ...values }) => ({ id: pick(wanted).id, values }));
    const refused = [];
    if (args.set) {
        const got = take(args[many]);
        refused.push(...got.refused);
        got.list.forEach(t => jobs.push({ id: t.id, values: args.set }));
    }
    if (jobs.some(j => !Object.keys(j.values).length)) ctx.refuse('Say what to change.');
    // (what a job names is found before an earlier one renames it)
    jobs.forEach(j => {
        const v = j.values = { ...j.values };
        if (many === 'distros' && v.service) v.service = serviceOf(ctx, v.service).id;
        if (v.powered_thru) v.powered_thru = distroOf(ctx, v.powered_thru).id;
    });
    return { jobs, refused };
}

// ---- what is read --------------------------------------------------------------

const legsOf = (load) => (load && load.legs ? load.legs.names.map((k, i) => ({
    leg: load.legs.labels[i], amps: fig(load.legs[k].amps), percent: fig(load.legs[k].pct, 0) })) : undefined);

const loadOf = (load) => ({
    watts: fig(load.watts, 0), amps: fig(load.amps), percent: fig(load.pct, 0), rating_a: fig(load.ratingA),
    limit_a: fig(load.limitA), ...(load.over ? { over: true } : {}), legs: legsOf(load),
    ...(load.legs ? { imbalance_percent: fig(load.imbalancePct, 0) } : {}),
});

function distroLine(ctx, d, load) {
    const app = ctx.app;
    const s = settings(app, d);
    const face = app.distroFace(d);
    const on = app._distroMultiNumbers(d.id);
    return {
        id: d.id, name: s.name, ...(s.type ? { type: s.type } : {}), system: s.system, ...loadOf(load),
        ...(d.overloadAccepted ? { overload_accepted: true } : {}),
        ...(load.neutral && load.neutral.amps !== undefined ? { neutral_amps: fig(load.neutral.amps) } : {}),
        outputs_used: on.size, outputs: face ? face.boxes.filter(b => !b.paired).length : null,
        ...(s.service ? { service: s.service } : {}), ...(s.powered_thru ? { powered_thru: s.powered_thru } : {}),
        ...(s.beach ? { beach: s.beach } : {}),
        screens: ctx.allScreens.filter(l => Object.values(l.powerSocaDistro || {}).includes(d.id)).map(l => l.name),
    };
}

// Every circuit in use on a distro: output number -> its circuits.
export function circuitsOn(ctx, d) {
    const app = ctx.app;
    const out = new Map();
    for (const l of ctx.allScreens) {
        for (const s of app.getSocaPlan(l)) {
            if (s.distroId !== d.id) continue;
            const pos = app.socaCircuitPositions(l, s.soca, s.legs.length);
            s.legs.forEach((g, i) => {
                const info = app.distroCircuitLegs(d, l, s, i, pos);
                if (!out.has(s.number)) out.set(s.number, []);
                out.get(s.number).push({
                    socket: pos[i] || i + 1, screen: l.name, screen_id: l.id, circuit: g.circuit, label: g.label,
                    amps: fig(g.readsAvg ? g.ampsAvg : g.amps), legs: (info.legs || []).map(k => app.distroLegLabel(d, k)).join(''),
                });
            });
        }
    }
    return out;
}

const legText = (l) => JSON.stringify(legsOf(l));

const serviceSettings = (s) => ({ name: s.name || s.id, rating_a: Number(s.ratingA) || null, system: s.system || null, main_100_rated: !!s.main100 });
const seeServices = (app) => () => new Map(app.getServices().map(s => [s.id, serviceSettings(s)]));
const serviceItems = (was, now) => [...now].map(([id, s]) => (was.has(id) ? { service: id, name: s.name, from_to: changes(was.get(id), s) }
    : { service: id, name: s.name, added: true, settings: s })).filter(i => i.added || Object.keys(i.from_to).length);

function setService(ctx, said, id, v) {
    const app = ctx.app;
    const s = serviceSettings(app.serviceById(id));
    const sys = app.distroSystemById(v.system || s.system);
    if (v.main_100_rated && sys && sys.region !== 'us') ctx.refuse('main_100_rated is for North American services: a European one may always carry its whole rating.');
    const patch = {};
    if (v.name !== undefined && v.name !== s.name) patch.name = v.name;
    if (v.rating_a !== undefined && v.rating_a !== s.rating_a) patch.ratingA = v.rating_a;
    if (v.system !== undefined && v.system !== s.system) patch.system = v.system;
    if (v.main_100_rated !== undefined && v.main_100_rated !== s.main_100_rated) patch.main100 = v.main_100_rated;
    if (Object.keys(patch).length && !app.updateService(id, patch)) stop(ctx, said);
}

export const tools = {
    list_distros(args, ctx) {
        const app = ctx.app;
        const loads = app.getDistroLoads();
        const loose = loads.find(l => l.id === null);
        return {
            services: app.getServiceLoads().map(s => ({
                id: s.id, name: s.name, system: s.system, ...loadOf(s), main_100_rated: s.main100,
                distros: app.serviceFedDistros(s.id).map(({ distro, thru }) => app.distroLabel(distro) + (thru ? ` (thru ${app.distroLabel(thru)})` : '')),
            })),
            on_no_distro: loose ? { watts: fig(loose.watts, 0), multis: loose.socas.length, screens: [...new Set(loose.socas.map(s => s.layer))] } : null,
            ...ctx.page(app.getDistros(), args, 'distros', d => distroLine(ctx, d, loads.find(l => l.id === d.id))),
        };
    },

    get_distro(args, ctx) {
        const app = ctx.app;
        const d = distroOf(ctx, args.distro);
        const face = app.distroFace(d);
        const on = circuitsOn(ctx, d);
        const numbers = [...new Set([...(face ? face.boxes.map(b => b.number) : []), ...on.keys()])].sort((a, b) => a - b);
        const line = distroLine(ctx, d, app.getDistroLoads().find(l => l.id === d.id));
        const { outputs: rowsOf, ...rest } = settings(app, d);
        return {
            ...line, settings: rest, rows: rowsOf,
            outputs: numbers.map(n => {
                const box = app.faceBox(d, n);
                const used = (on.get(n) || []).sort((a, b) => a.socket - b.socket);
                const taken = new Set([...used.map(c => c.socket), ...app.boxPowerTailsOn(d.id, n)]);
                return {
                    output: n, name: app.distroBoxName(d, n),
                    ...(box ? { connector: box.conn.id, volts: box.volts, breaker_a: box.breakerA, row: box.rowId,
                                free: Array.from({ length: box.size }, (_, i) => i + 1).filter(t => !taken.has(t)) }
                        : face ? { not_on_the_face: true } : {}),
                    circuits: used,
                };
            }),
            checks: app.distroChecks(d).map(c => c.text),
        };
    },

    async list_distro_choices(args, ctx) {
        const app = ctx.app;
        await app.loadCustomDistroPresets(true);
        return english(() => ({
            systems: app.distroSystems().map(s => ({ id: s.id, name: s.name, legs: s.legs.length || 1 })),
            power_ins: app.distroInputs().map(i => ({ id: i.id, name: i.name, rating_a: i.ratingA, systems: i.systems })),
            connectors: app.distroConnectors().map(c => ({
                id: c.id, name: c.name, circuits: c.circuits,
                wired: Object.fromEntries(app.distroSystems().map(s => [s.id, app.connectorCouplings(c, s).map(o => wireWord(o.coupling))])
                    .filter(([, w]) => w.length)) })),
            offers: app.getDistroOutputTypes().map(t => ({ id: t.id, name: t.name, circuits: t.boxSize, volts: t.volts, goes_to: t.sub })),
            leg_orders: [...app.powerPhasingSchemes().map(s => ({ id: s.id, name: s.name })),
                         { id: 'whole-ln', name: 'Whole multi on one leg (230/400 only)' }],
            beaches: app.getBeaches().map(b => b.name),
            presets: presets(app).map(({ id, name, saved, preset }) => {
                const p = preset.distro || preset;
                return { id, name, saved, system: p.system, power_in: p.input || null, rating_a: p.ratingA };
            }),
        }));
    },

    async add_distro(args, ctx) {
        const app = ctx.app;
        const v = args.set || {};
        if (needsPresets([v])) await app.loadCustomDistroPresets();
        return planned(ctx, {
            label: `Add distro${args.name ? ` ${args.name}` : ''}`,
            work(said) {
                const d = app.addDistro({ ...(args.name ? { name: args.name } : {}), ...(v.system ? { system: v.system } : {}) });
                setUp(ctx, said, d.id, v);
            },
            look: seeDistros(app), items: distroItems, count: () => 1,
        });
    },

    async update_distros(args, ctx) {
        const app = ctx.app;
        const { jobs, refused } = jobsOf(ctx, args, { many: 'distros', one: 'distro',
            pick: (w) => editable(ctx, [distroOf(ctx, w).id]).list[0], take: (list) => editable(ctx, list) });
        if (needsPresets(jobs.map(j => j.values))) await app.loadCustomDistroPresets();
        return planned(ctx, {
            label: (items) => {
                const all = items.filter(i => i.distro);
                return all.length === 1 ? `Change distro ${all[0].name}` : `Change ${all.length} distros`;
            },
            work: (said) => jobs.forEach(j => setUp(ctx, said, j.id, j.values)),
            look: seeDistros(app), items: distroItems, count: (items) => items.filter(i => i.distro).length, refused,
        });
    },

    order_distros(args, ctx) {
        const app = ctx.app;
        const ids = args.distros.map(w => distroOf(ctx, w).id);
        const twice = ids.find((id, i) => ids.indexOf(id) !== i);
        if (twice) ctx.refuse(`${app.distroLabel(app.getDistros().find(d => d.id === twice))} is in the list twice.`);
        return planned(ctx, {
            label: 'Reorder distros',
            work: () => ids.forEach((id, i) => app._dockReorderDistros(id, i)),
            look: () => new Map(app.getDistros().map((d, i) => [d.id, { name: app.distroLabel(d), place: i + 1 }])),
            count: (items) => items.filter(i => i.distro).length,
            items: (was, now) => [...now].filter(([id, d]) => d.place !== was.get(id).place)
                .map(([id, d]) => ({ distro: id, name: d.name, place: [was.get(id).place, d.place] })),
        });
    },

    delete_distros(args, ctx) {
        const app = ctx.app;
        const { list, refused } = editable(ctx, args.distros);
        const names = list.map(d => app.distroLabel(d));
        return planned(ctx, {
            label: names.length === 1 ? `Remove distro ${names[0]}` : `Remove ${names.length} distros`,
            ask: { kind: 'delete', message: lrdI18n.within(lrdI18n.page(), () => `${_t('Remove distro')}: ${_tList(names)}`) },
            work: (said) => list.map(d => d.id).forEach(id => { if (!app.removeDistro(id)) stop(ctx, said, 'The app kept that distro.'); }),
            look: seeDistros(app), refused, count: (items) => items.filter(i => i.distro).length,
            items: (was, now) => [...was].filter(([id]) => !now.has(id)).map(([id, s]) => ({ distro: id, name: s.name, removed: true })),
        });
    },

    add_service(args, ctx) {
        const app = ctx.app;
        const v = args.set || {};
        return planned(ctx, {
            label: `Add service${args.name ? ` ${args.name}` : ''}`,
            work(said) {
                const s = app.addService({ name: args.name, ratingA: v.rating_a, system: v.system });
                if (!s) stop(ctx, said);
                setService(ctx, said, s.id, { main_100_rated: v.main_100_rated });
            },
            look: seeServices(app), items: serviceItems, screens: false,
        });
    },

    update_services(args, ctx) {
        const app = ctx.app;
        const { jobs, refused } = jobsOf(ctx, args, { many: 'services', one: 'service', pick: (w) => serviceOf(ctx, w),
            take: (list) => ({ list: named(ctx, app.getServices(), list, 'service', s => s.name || s.id).all, refused: [] }) });
        return planned(ctx, {
            label: (items) => (items.length === 1 ? `Change service ${items[0].name}` : `Change ${items.length} services`),
            work: (said) => jobs.forEach(j => setService(ctx, said, j.id, j.values)),
            look: seeServices(app), items: serviceItems, refused, screens: false,
        });
    },

    delete_services(args, ctx) {
        const app = ctx.app;
        const { all } = named(ctx, app.getServices(), args.services, 'service', s => s.name || s.id);
        const names = all.map(s => s.name || s.id);
        return planned(ctx, {
            label: names.length === 1 ? `Remove service ${names[0]}` : `Remove ${names.length} services`,
            ask: { kind: 'delete', message: lrdI18n.within(lrdI18n.page(), () => `${_t('Remove service')}: ${_tList(names)}`) },
            work: (said) => all.map(s => s.id).forEach(id => { if (!app.removeService(id)) stop(ctx, said, 'The app kept that service.'); }),
            look: seeServices(app), screens: false,
            items: (was, now) => [...was].filter(([id]) => !now.has(id)).map(([id, s]) => ({ service: id, name: s.name, removed: true })),
        });
    },

    balance_distros(args, ctx) {
        const app = ctx.app;
        const list = named(ctx, app.getDistros(), args.distros, 'distro', d => app.distroLabel(d)).all;
        const refused = [];
        const found = args.back_to_order ? [] : list.map(d => [d, app.suggestPhaseBalance(d.id)]);
        // a locked screen keeps its circuits where they are and the rest
        // moves around it; with nothing else there, there is no rest
        const shut = list.filter(d => lockedOn(ctx, d).length);
        const only = (d) => ctx.allScreens.every(l => app._layerLocked(l) || !Object.values(l.powerSocaDistro || {}).includes(d.id));
        if (shut.length && list.every(d => shut.includes(d) && only(d)) && !found.some(([, r]) => r.moves.length)) {
            ctx.refuseLocked([...new Set(shut.flatMap(d => lockedOn(ctx, d)))]);
        }
        found.filter(([, r]) => !r.moves.length).forEach(([d, r]) => refused.push({
            id: d.id, name: app.distroLabel(d), why: r.before === undefined || r.before === null ? 'nothing on it to balance' : app._balanceNoneText(r) }));
        return planned(ctx, {
            label: args.back_to_order ? 'Undo leg balance' : list.length === 1 ? `Balance ${app.distroLabel(list[0])}` : `Balance ${list.length} distros`,
            work: (said) => stays(app, said, [...new Set(shut.flatMap(d => lockedOn(ctx, d)))], 'locked, so its circuits stay where they are', () => {
                if (args.back_to_order) list.forEach(d => app.clearPhaseBalance(d.id));
                found.filter(([, r]) => r.moves.length).forEach(([, r]) => app.applyPhaseBalance(r.moves));
            }),
            look: () => new Map(app.getDistroLoads().filter(l => l.id).map(l => [l.id, l])), refused,
            items: (was, now) => list.map(d => d.id).filter(id => legText(was.get(id)) !== legText(now.get(id))).map(id => ({
                distro: id, name: now.get(id).name, busiest_leg_amps: [fig(was.get(id).amps), fig(now.get(id).amps)],
                imbalance_percent: [fig(was.get(id).imbalancePct, 0), fig(now.get(id).imbalancePct, 0)], legs: legsOf(now.get(id)) })),
        });
    },

    async save_distro_preset(args, ctx) {
        const app = ctx.app;
        const d = distroOf(ctx, args.distro);
        await app.loadCustomDistroPresets(true);
        if (presets(app).some(p => p.name.toLowerCase() === args.name.trim().toLowerCase())) {
            ctx.refuse(`There is a preset called "${args.name.trim()}" already. Use another name, or delete_distro_preset first.`);
        }
        try {
            await app.saveDistroPreset(d.id, args.name);
        } catch (e) { ctx.refuse(lrdI18n.toEnglish(e.message)); }
        return { saved: args.name.trim(), distro: app.distroLabel(d) };
    },

    async delete_distro_preset(args, ctx) {
        const app = ctx.app;
        await app.loadCustomDistroPresets(true);
        const p = ctx.find(presets(app), args.name, 'preset');
        if (!p.saved) ctx.refuse(`"${p.name}" is one of the app's own presets. Only saved ones can be deleted.`);
        await ctx.ask('delete', `${_t('Delete preset')}: ${p.name}`);
        try {
            await app.deleteDistroPreset(p.name);
        } catch (e) { ctx.refuse(lrdI18n.toEnglish(e.message)); }
        return { deleted: p.name };
    },
};

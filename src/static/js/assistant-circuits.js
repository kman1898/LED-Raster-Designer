// The multis and the circuits (src/assistant_areas/circuits.py). Written as
// app-assistant.js says, each change tried first (assistant-distros.js): a
// circuit plugged in, let go or drawn can move the ones after it, and only
// the app's own plan knows which.
//
// What a call names is found before anything is done and held by a circuit's
// number: a multi's own index moves as others split and join.
import { Refused } from './app-assistant.js';
import { circuitsOn, distroOf, editable as distrosFor, fig, planned } from './assistant-distros.js';

const english = (fn) => lrdI18n.within('en', fn);
const live = (app, id) => app.project.layers.find(l => l.id === id);
const fresh = (app) => { app._circuitTailCache = null; return app; };
const numbers = (app, l) => fresh(app).screenCircuits(l).map(c => c.num);
const tooMuch = (ctx, text) => ctx.refuse(`${text} Nothing was changed.`);

// The screen that holds the circuits feeding `layer`: itself, or the one its
// group's circuits are counted on.
export function ownerOf(app, layer) {
    const wall = app.powerPathOwner(layer);
    if (wall !== layer || app.screenCircuits(layer).length) return wall;
    const group = app.getGroupOfLayer(layer);
    return (group ? app.getGroupMembers(group) : [])
        .find(m => m !== layer && app.screenCircuits(m).some(c => (c.layers || []).includes(layer))) || layer;
}

// The owners of the screens a change is for, each once.
export function ownersFor(ctx, args) {
    const { list, refused } = ctx.editable(args);
    const owners = [...new Set(list.map(l => ownerOf(ctx.app, l)))];
    const held = owners.filter(l => ctx.app._layerLocked(l));
    if (held.length) ctx.refuseLocked(held);
    return { owners, refused };
}
export function ownerNamed(ctx, wanted) {
    const l = ownerOf(ctx.app, ctx.screen(wanted));
    if (ctx.app._layerLocked(l)) ctx.refuseLocked([l]);
    return l;
}

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
export function circuitOf(ctx, l, wanted) {
    const all = ctx.app.screenCircuits(l).map(c => [c.num, ctx.app.getPowerCircuitLabel(l, c.num)]);
    const hit = all.filter(([n, name]) => (typeof wanted === 'number' ? n === wanted : same(name, wanted)));
    const found = hit.length ? hit : all.filter(([n]) => String(n) === String(wanted).trim());
    if (found.length === 1) return found[0][0];
    if (!all.length) ctx.refuse(`${l.name} has no circuits.`);
    return ctx.refuse(`${l.name} has ${found.length ? 'more than one' : 'no'} circuit "${wanted}". It has ${all.length}: `
        + `${all.slice(0, 12).map(([n, name]) => `${n} (${name})`).join(', ')}${all.length > 12 ? ' and more; read list_circuits' : ''}.`);
}
const plan = (app, l) => english(() => fresh(app).getSocaPlan(l));
function multiOf(ctx, l, wanted) {
    const all = plan(ctx.app, l);
    const hit = all.find(s => (typeof wanted === 'number' ? s.soca === wanted : same(s.name, wanted)))
        || all.find(s => String(s.soca) === String(wanted).trim());
    return hit || ctx.refuse(`${l.name} has no multi "${wanted}". It has: ${all.map(s => `${s.soca} (${s.name})`).join(', ') || 'none'}.`);
}
// The multi a circuit is on now.
function multiAt(app, l, num) {
    const nm = fresh(app)._powerNaming(l);
    const slot = nm.slots.get(num);
    return slot ? { rec: nm.socas.get(slot.multi), tail: slot.tail } : { rec: null };
}

// ---- reading -----------------------------------------------------------------

const at = (p) => `R${p.row + 1}C${p.col + 1}`;
// Cabinets as draw_circuits takes them: a straight line is one entry.
function lines(owner, hits) {
    const out = [];
    hits.forEach(({ layer, panel }) => {
        const last = out[out.length - 1];
        const step = last && last.layer === layer && [panel.row - last.to.row, panel.col - last.to.col];
        if (step && Math.abs(step[0]) + Math.abs(step[1]) === 1
                && (!last.step || (last.step[0] === step[0] && last.step[1] === step[1]))) {
            last.to = panel;
            last.step = step;
        } else out.push({ layer, from: panel, to: panel, step: null });
    });
    return out.map(r => `${r.layer === owner ? '' : `${r.layer.name} `}${at(r.from)}${r.from === r.to ? '' : `-${at(r.to)}`}`);
}
const takesPower = (p) => !p.hidden && !p.blank;

// The cabinets of a screen that no circuit feeds.
export function unfed(app, layer) {
    const all = (layer.panels || []).filter(takesPower);
    const owner = ownerOf(app, layer);
    if (app.isCustomPower(owner) && !app.usesCustomCircuits(owner)) return all.length;
    const fed = new Set(app.getPathScopeLayers(owner).flatMap(m => (app.isCustomPower(m) && !app.usesCustomCircuits(m) ? []
        : app.screenCircuits(m).flatMap(c => c.panels))));
    return all.filter(p => !fed.has(p)).length;
}

const breakoutOf = (app, l, s) => (s.spec && s.spec.breakout) || app.getPowerBreakout(l) || {};
const ampsOf = (g) => (g.readsAvg && g.ampsAvg != null ? g.ampsAvg : g.amps);

// Every circuit of one screen, as list_circuits gives it.
export function circuitLines(ctx, l, withCabinets = false) {
    const app = fresh(ctx.app);
    const byNum = new Map(app.screenCircuits(l).map(c => [c.num, c]));
    return app.getSocaPlan(l).flatMap(s => {
        const d = app.getDistros().find(x => x.id === s.distroId);
        const pos = app.socaCircuitPositions(l, s.soca, s.legs.length);
        const limit = app.legLimitA(l, s);
        return s.legs.map((g, i) => {
            const c = byNum.get(g.circuit) || { panels: [] };
            const ways = (c.runIds || []).length;
            const amps = ampsOf(g);
            return {
                screen: l.name, screen_id: l.id, circuit: g.circuit, name: g.label, cabinets: g.tiles,
                watts: fig(g.readsAvg && g.wattsAvg != null ? g.wattsAvg : g.watts, 0), amps: fig(amps, 2), may_carry_a: fig(limit, 2),
                ...(g.readsAvg ? { planned_by_average: true, full_amps: fig(g.amps, 2) } : {}),
                ...(limit > 0 && amps > limit + 1e-9 ? { over: true } : {}), multi: s.name,
                plugged_in: d ? { distro: app.distroLabel(d), output: s.number, socket: pos[i] || i + 1,
                                  legs: (app.distroCircuitLegs(d, l, s, i, pos).legs || []).map(k => app.distroLegLabel(d, k)).join('') } : null,
                ...(ways > 1 ? { shared: `${ways}fer` } : {}),
                ...(app.isCustomPower(l) || app.isRunOverridden(l, 'power', g.circuit) ? { drawn_by_hand: true } : {}),
                ...(g.boxWatts ? { box_watts: fig(g.boxWatts, 0) } : {}),
                ...(withCabinets ? { runs: lines(l, app.usesCustomCircuits(l) ? app._customRunHits(l, 'power', g.circuit)
                    : app._runSeedHits(l, 'power', g.circuit)) } : {}),
            };
        });
    });
}

// ---- plugging ------------------------------------------------------------------

const plugTitle = (app, d, output) => english(() => app.distroBoxName(d, output) || `${app.distroLabel(d)} ${output}`);
const loose = (app, l) => plan(app, l).filter(s => !s.distroId).flatMap(s => s.legs.map(g => g.circuit));

// Every circuit of a screen on no distro, onto the free outputs of one, as
// its plug dragged onto the screen again and again.
function plugScreen(ctx, said, id, did, connector) {
    const app = ctx.app;
    const d = () => app.getDistros().find(x => x.id === did);
    const name = app.distroLabel(d());
    let left = loose(app, live(app, id)).length;
    for (let turn = 0; left && turn < 500; turn++) {
        const l = live(app, id);
        const face = app.distroFace(d());
        if (!face) {
            if (connector) ctx.refuse(`${name} has no outputs of its own, so leave connector out.`);
            app._dockDropDistro({ type: 'distro', distroId: did, title: name }, { kind: 'screen', layerId: id });
        } else {
            const all = [...face.rowInfo.values()].filter(r => !r.row.pairedWith && (connector ? r.conn.id === connector : r.conn.kind === 'multi'));
            if (!all.length) ctx.refuse(`${name} has no ${connector || 'multi'} outputs. Read get_distro, and send connector for the kind to use.`);
            const fits = connector ? all : all.filter(r => app.faceBoxEligible(d(), r.boxes[0], l).ok);
            const group = (fits.length ? fits : all.slice(0, 1)).map(r => `face:${r.row.id}`);
            app._dockDropPlug({ type: 'plug', distroId: did, output: group[0], group, title: name }, { kind: 'screen', layerId: id });
        }
        const now = loose(app, live(app, id)).length;
        if (now >= left) {
            said.errors.unshift(`${now} circuit${now === 1 ? '' : 's'} of ${l.name} found no place on ${name}.`);
            planned.stop(ctx, said);
        }
        left = now;
    }
}

// One multi onto an output: dropped there, or moved from where it is.
function plugMulti(ctx, said, { id, num, did, output }) {
    const app = ctx.app;
    const l = live(app, id);
    const d = app.getDistros().find(x => x.id === did);
    const { rec } = multiAt(app, l, num);
    if (!rec) ctx.refuse(`Circuit ${num} of ${l.name} is gone after what came before it in this call. Send it on its own.`);
    const name = rec.name, nums = rec.circuits.slice();
    const last = nums[nums.length - 1];
    const ordinal = app.screenCircuits(l).findIndex(c => c.num === last) + 1;
    if (app.distroFace(d) && !app.faceBox(d, output)) ctx.refuse(`${app.distroLabel(d)} has no output ${output}. Read get_distro.`);
    const why = english(() => app._dockPowerVoltageRefusal(did, output, l, ordinal));
    if (why) tooMuch(ctx, why);
    if (!rec.distroId) {
        app._dockDropSlot({ type: 'slot', distroId: did, number: output, title: plugTitle(app, d, output) },
            { kind: 'run', layerId: id, num: last, socaIndex: rec.index });
    } else if (rec.distroId !== did || Number(rec.number) !== output) {
        const free = freeOn(ctx, d, output, l, rec.index);
        if (free < nums.length) {
            tooMuch(ctx, `Output ${output} of ${app.distroLabel(d)} has ${free} free circuit${free === 1 ? '' : 's'} and ${name} has ${nums.length}.`);
        }
        app._plug80Gate(l, [[rec.index, did, output]], () => {});
        app._watchRepack([l], 'Plug in');
        const shared = app._lockedPowerTrial();
        const touched = new Set([l, ...app.setSocaDistro(l, rec.index, did, false)]);
        app.setSocaNumber(l, rec.index, output, false).forEach(x => touched.add(x));
        if (!shared()) app.updateLayers([...touched], true, 'Assign Multi Distro');
        app._restateNaming();
    } else ctx.refuse(`${name} is on output ${output} of ${app.distroLabel(d)} already.`);
    const on = nums.filter(n => numbers(app, live(app, id)).includes(n)).filter(n => {
        const r = multiAt(app, live(app, id), n).rec;
        return !r || r.distroId !== did || Number(r.number) !== output;
    });
    if (on.length) planned.stop(ctx, said, `${name} did not go onto output ${output} whole.`);
}

// The circuits an output has free for a multi.
function freeOn(ctx, d, output, l, index) {
    const app = ctx.app;
    const box = app.faceBox(d, output);
    const size = box ? box.size : app.socaBoxSize(l, index);
    const own = new Set(plan(app, l).filter(s => s.soca === index).flatMap(s => s.legs.map(g => g.circuit)));
    const used = (circuitsOn(ctx, d).get(output) || []).filter(c => !(c.screen_id === l.id && own.has(c.circuit)));
    return size - new Set([...used.map(c => c.socket), ...app.boxPowerTailsOn(d.id, output)]).size;
}

// One circuit onto one socket, as its own chip dropped on it.
function plugOne(ctx, said, { id, num, did, output, socket }) {
    const app = ctx.app;
    const d = app.getDistros().find(x => x.id === did);
    if (app.distroFace(d) && !app.faceBox(d, output)) ctx.refuse(`${app.distroLabel(d)} has no output ${output}. Read get_distro.`);
    app._dockDropTail({ type: 'tail', distroId: did, number: output, tail: socket, title: `${plugTitle(app, d, output)} ${socket}` },
        { kind: 'run', layerId: id, num });
    const { rec, tail } = multiAt(app, live(app, id), num);
    if (!rec || rec.distroId !== did || Number(rec.number) !== output || tail !== socket) {
        planned.stop(ctx, said, `Circuit ${num} did not go onto output ${output}, socket ${socket}.`);
    }
}

// ---- what the circuits look like, for the answers ---------------------------------

// What a screen's circuits are besides their plugs and names.
const seeDrawn = (app, ids) => () => new Map(ids().map(id => {
    const l = live(app, id);
    const list = fresh(app).screenCircuits(l);
    const name = (c) => app.getPowerCircuitLabel(l, c.num);
    const wall = app.getPathScopeLayers(l);
    return [id, {
        by_hand: app.isCustomPower(l),
        drawn: app.isCustomPower(l) ? (app.usesCustomCircuits(l) ? list.map(name) : [])
            : list.filter(c => app.isRunOverridden(l, 'power', c.num)).map(name),
        shared: list.filter(c => (c.runIds || []).length > 1).map(c => [name(c), `${c.runIds.length}fer`]),
        cabinets_on_no_circuit: wall.reduce((n, m) => n + unfed(app, m), 0),
    }];
}));
const drawnItems = (ctx) => (was, now) => [...now].map(([id, s]) => {
    const a = was.get(id) || {};
    const item = {};
    if (a.by_hand !== s.by_hand) item.drawn_by_hand = [a.by_hand, s.by_hand];
    if (JSON.stringify(a.drawn) !== JSON.stringify(s.drawn)) item.circuits_by_hand = s.drawn;
    if (JSON.stringify(a.shared) !== JSON.stringify(s.shared)) item.shared = s.shared;
    if (a.cabinets_on_no_circuit !== s.cabinets_on_no_circuit) item.cabinets_on_no_circuit = [a.cabinets_on_no_circuit, s.cabinets_on_no_circuit];
    return Object.keys(item).length ? { ...ctx.ref(live(ctx.app, id)), ...item } : null;
}).filter(Boolean);
const screensIn = (items) => new Set(items.filter(i => !i.now_wrong).map(i => i.id)).size;
const names = (app, ids, what) => (ids.length === 1 ? `${what} ${live(app, ids[0]).name}` : `${what} ${ids.length} screens`);

// "SL 2 R1C1-R1C8" as cabinets of the owner's wall: [{ layer, panel }].
function cabinetsOf(ctx, owner, entries) {
    const scope = ctx.app.getPathScopeLayers(owner);
    const out = entries.flatMap(text => {
        const m = /^(?:(.+?)\s+)?R(\d+)C(\d+)(?:\s*-\s*R(\d+)C(\d+))?$/i.exec(text.trim());
        if (!m) ctx.refuse(`cabinets: "${text}" was sent. Write "R1C1", or "R1C1-R1C8" for a straight line.`);
        const layer = m[1] ? ctx.find(scope, m[1], 'screen on this wall') : owner;
        const [r1, c1, r2, c2] = [m[2], m[3], m[4] || m[2], m[5] || m[3]].map(n => Number(n) - 1);
        if (r1 !== r2 && c1 !== c2) ctx.refuse(`cabinets: "${text}" is not one straight line. Send a line for each row or column.`);
        if (Math.max(r1, r2) >= layer.rows || Math.max(c1, c2) >= layer.columns || Math.min(r1, r2, c1, c2) < 0) {
            ctx.refuse(`cabinets: "${text}" goes past ${layer.name}, which is ${layer.rows} rows and ${layer.columns} columns.`);
        }
        if (ctx.app._layerLocked(layer)) ctx.refuseLocked([layer]);
        // (a hidden or blank cabinet takes no power: a line runs past it)
        return Array.from({ length: Math.max(Math.abs(r2 - r1), Math.abs(c2 - c1)) + 1 }, (_, i) => {
            const [row, col] = [r1 + Math.sign(r2 - r1) * i, c1 + Math.sign(c2 - c1) * i];
            return { layer, panel: (layer.panels || []).find(p => p.row === row && p.col === col) };
        }).filter(h => h.panel && takesPower(h.panel));
    });
    if (!out.length) ctx.refuse(`No cabinet of ${owner.name} that takes power is in ${entries.join(', ')}.`);
    return out;
}

// ---- drawing ----------------------------------------------------------------------

const pick = (app, id) => {
    app._assistantSelect({ ids: [id], current: id });
    app.powerCustomSelection.clear();
    return live(app, id);
};
const press = (id) => document.getElementById(id).click();

// One circuit's drawing cut back to the cabinet it starts at now: drawn on
// from there it keeps its plug, its name and its cable, which clearing it
// would take.
function startAt(ctx, l, c) {
    const app = ctx.app, first = c.hits[0], on = live(app, first.layer.id);
    l.powerCustomPaths[c.num] = [app.makePathEntry(l, on, on.panels.find(p => p.row === first.panel.row && p.col === first.panel.col))];
}
function startIsFree(ctx, l, c) {
    const app = ctx.app, first = c.hits[0];
    const other = app._findPanelOwnerCircuit(l, first.panel, c.num, live(app, first.layer.id));
    if (other) ctx.refuse(`${first.layer.name} ${at(first.panel)} is on ${english(() => app._describePathConflict(other, 'circuit'))}. Draw that one in the same call, or clear it first.`);
}

// The cabinets of one circuit clicked in order.
function clickThrough(ctx, said, id, num, hits) {
    const app = ctx.app;
    hits.forEach(h => {
        const on = live(app, h.layer.id);
        app.addPanelToCustomPowerPath(on.panels.find(p => p.row === h.panel.row && p.col === h.panel.col), on, {});
    });
    const got = (live(app, id).powerCustomPaths[num] || []).length;
    if (got !== hits.length) planned.stop(ctx, said, `Circuit ${num} took ${got} of its ${hits.length} cabinets.`);
}

function draw(ctx, said, j) {
    const app = ctx.app;
    let l = pick(app, j.id);
    if (j.custom && !app.isCustomPower(l)) {
        app.toggleCustomPowerMode(true);
        l = live(app, j.id);
        if (!app.isCustomPower(l)) planned.stop(ctx, said, `${l.name} did not go to drawing by hand.`);
    }
    if (j.custom) {
        // (all of them cut back first: they may take each other's cabinets)
        app.ensureCustomPowerState(l);
        const mine = j.circuits.filter(c => (l.powerCustomPaths[c.num] || []).length);
        const shared = app._lockedPowerTrial();
        mine.forEach(c => startAt(ctx, l, c));
        fresh(app);
        if (shared()) planned.stop(ctx, said);
        mine.forEach(c => startIsFree(ctx, l, c));
        j.circuits.forEach(c => {
            live(app, j.id).powerCustomIndex = c.num;
            clickThrough(ctx, said, j.id, c.num, c.hits);
        });
    } else if (j.circuits.length) {
        // as "Redraw circuit" does: the cabinets it lets go of go back to
        // the automatic circuits, a cleared number is drawn where it was
        j.circuits.forEach(c => {
            l = live(app, j.id);
            if (app.clearedRunNums(l, 'power').includes(c.num)) app._openClearedRun(l, 'power', c.num, null);
            else if (app.isRunOverridden(l, 'power', c.num)) app.beginOverrideEdit(l, 'power', c.num);
            else app.overrideRun(l, 'power', c.num);
            l = live(app, j.id);
            if (!app.isRunOverridden(l, 'power', c.num)) planned.stop(ctx, said, `Circuit ${c.num} of ${l.name} did not open for drawing.`);
            const shared = app._lockedPowerTrial();
            startAt(ctx, l, c);
            fresh(app);
            if (shared()) planned.stop(ctx, said);
            startIsFree(ctx, l, c);
            clickThrough(ctx, said, j.id, c.num, c.hits);
        });
        app.endOverrideEdit();
    }
    if (j.fill) {
        l = live(app, j.id);
        j.fill.hits.forEach(h => app.powerCustomSelection.add(app.getScopedPanelKey(h.layer.id, h.panel)));
        if (j.fill.from) l.powerCustomIndex = j.fill.from;
        const ok = app._applyPatternFill('power', j.fill.pattern, j.fill.whole ? { refill: true } : {});
        app.powerCustomSelection.clear();
        if (!ok) planned.stop(ctx, said);
    }
}

// What draw_circuits was sent for one screen, held to what it can be.
function drawing(ctx, d) {
    const app = ctx.app;
    const l = ownerNamed(ctx, d.screen);
    if (!d.circuits && !d.fill) ctx.refuse(`Say what to draw on ${l.name}: circuits, or fill.`);
    const custom = d.custom || app.isCustomPower(l);
    const seen = new Set();
    const circuits = (d.circuits || []).map(c => ({ num: c.circuit, hits: cabinetsOf(ctx, l, c.cabinets) })).sort((a, b) => a.num - b.num);
    circuits.forEach(c => c.hits.forEach(h => {
        const k = app.getScopedPanelKey(h.layer.id, h.panel);
        if (seen.has(k)) ctx.refuse(`${h.layer.name} ${at(h.panel)} is in this drawing twice. A cabinet is on one circuit.`);
        seen.add(k);
    }));
    if (new Set(circuits.map(c => c.num)).size !== circuits.length) ctx.refuse(`${l.name} has a circuit in this call twice.`);
    if (!custom) {
        if (d.fill) ctx.refuse(`fill is for a screen drawn by hand. Send custom: true with it, or set the pattern of ${l.name} with set_screen_power.`);
        const have = [...new Set([...app._allRunSeeds(l, 'power').keys(), ...app.clearedRunNums(l, 'power')])].sort((a, b) => a - b);
        const odd = circuits.find(c => !have.includes(c.num));
        if (odd) ctx.refuse(`${l.name} has circuits ${have[0]} to ${have[have.length - 1]}, so there is no circuit ${odd.num} to draw. Send custom: true to draw the whole screen by hand, with as many circuits as it takes.`);
    }
    if (!d.fill) return { id: l.id, custom, circuits };
    const whole = !d.fill.cabinets;
    if (whole && (circuits.length || d.fill.from_circuit)) ctx.refuse('fill over the whole screen lays every circuit new. Send its cabinets with circuits or from_circuit.');
    const hits = whole ? l.panels.filter(takesPower).map(panel => ({ layer: l, panel })) : cabinetsOf(ctx, l, d.fill.cabinets);
    const used = d.custom && !app.isCustomPower(l) ? [] : Object.keys(l.powerCustomPaths || {}).map(Number).filter(n => (l.powerCustomPaths[n] || []).length);
    const from = whole ? null : d.fill.from_circuit || Math.max(0, ...used, ...circuits.map(c => c.num)) + 1;
    return { id: l.id, custom, circuits, fill: { pattern: d.fill.pattern, hits, whole, from } };
}

function clear(ctx, said, { id, nums, all }, auto) {
    const app = ctx.app;
    const l = pick(app, id);
    if (app.isCustomPower(l)) {
        if (auto) app.toggleCustomPowerMode(false);
        else if (all) press('power-custom-clear-all');
        else nums.forEach(n => { live(app, id).powerCustomIndex = n; press('power-custom-clear-circuit'); });
    } else if (auto) {
        nums.forEach(n => app.returnRunToAuto(live(app, id), 'power', n));
    } else {
        if (!app.clearRuns(l, 'power', nums)) planned.stop(ctx, said);
        app.endOverrideEdit();
    }
}

// ---- sharing ------------------------------------------------------------------------

// The app's own "3fer this screen" (or "them"): the entry of its menu, and
// why not where it is not offered.
function shareEntry(ctx, l, nums, ways) {
    const app = ctx.app;
    return english(() => {
        const custom = app.usesCustomCircuits(l);
        const wall = custom && app._customPowerWall(l);
        const refs = !wall ? null : nums ? nums.map(num => ({ layerId: l.id, num })) : app._wallRefs(l);
        const some = nums || numbers(app, l);
        const sharing = app.getPowerSplitters(l);
        const menu = !nums && !custom && !sharing.enabled
            ? app._withWallSharingOn(l, () => app._batchMenuEntries(l, numbers(app, l), null, 'screen', true))
            : app._batchMenuEntries(l, some, refs, nums ? 'selection' : 'screen');
        if (ways === 1) return menu && menu.unshare ? { run: menu.unshare.run } : { none: true };
        if (ways > sharing.maxWays) return { why: `its largest splitter is a ${sharing.maxWays}fer. Set max_splitter with set_screen_power first` };
        const hit = menu && menu.entries.find(e => e.label.startsWith(`${ways}fer `));
        if (!hit) return { why: `no ${ways} neighboring runs there fit on one circuit together` };
        return hit.disabled ? { why: hit.title } : { run: hit.run };
    });
}

export const tools = {
    list_multis(args, ctx) {
        const app = ctx.app;
        const list = ctx.screens(args).flatMap(l => plan(app, l).map(s => [l, s]));
        return ctx.page(list, args, 'multis', ([l, s]) => {
            const d = app.getDistros().find(x => x.id === s.distroId);
            const b = breakoutOf(app, l, s);
            return {
                screen: l.name, screen_id: l.id, multi: s.soca, name: s.name, breakout: b.name || null,
                plugged_in: d ? { distro: app.distroLabel(d), output: s.number,
                                  ...(app.distroFace(d) ? {} : { output_type: app.distroBoxType(d, s.number).type.id }) } : null,
                circuits: s.legs.map(g => g.label), sockets: app.socaBoxSize(l, s.soca), watts: fig(s.watts, 0),
                busiest_circuit_a: fig(Math.max(0, ...s.legs.map(ampsOf))), may_carry_a: fig(app.legLimitA(l, s), 2),
            };
        });
    },

    list_circuits(args, ctx) {
        const app = ctx.app;
        const screens = ctx.screens(args);
        const list = screens.flatMap(l => circuitLines(ctx, l, !!args.with_cabinets))
            .filter(c => !args.only || (args.only === 'over' ? c.over : args.only === 'plugged' ? c.plugged_in : !c.plugged_in));
        const dark = screens.map(l => ({ ...ctx.ref(l), cabinets: unfed(app, l) })).filter(x => x.cabinets);
        return { ...(dark.length ? { cabinets_on_no_circuit: dark.slice(0, 50) } : {}), ...ctx.page(list, args, 'circuits') };
    },

    plug_circuits(args, ctx) {
        const app = ctx.app;
        const whole = args.screens || args.where || args.distro;
        if (!!whole === !!args.plugs) ctx.refuse('Send distro with screens or where, or send plugs (one entry for each thing to plug).');
        if (args.plugs) {
            const jobs = args.plugs.flatMap((p, i) => {
                const l = ownerNamed(ctx, p.screen);
                const did = distroOf(ctx, p.distro).id;
                if (!!p.multi === !!p.circuits) ctx.refuse(`plugs[${i}]: send multi, or circuits with the socket of the first.`);
                if (p.multi) {
                    if (p.socket) ctx.refuse(`plugs[${i}].socket: only with circuits. A multi takes the first free sockets.`);
                    return [{ id: l.id, num: multiOf(ctx, l, p.multi).legs[0].circuit, did, output: p.output }];
                }
                return p.circuits.map((c, k) => ({ id: l.id, num: circuitOf(ctx, l, c), did, output: p.output, socket: (p.socket || 1) + k }));
            });
            return planned(ctx, {
                label: names(app, [...new Set(jobs.map(j => j.id))], 'Plug in'), count: screensIn,
                work: (said) => jobs.forEach(j => (j.socket ? plugOne : plugMulti)(ctx, said, j)),
            });
        }
        if (!args.distro) ctx.refuse('distro: say which one to plug them into.');
        const { owners, refused } = ownersFor(ctx, args);
        const did = distroOf(ctx, args.distro).id;
        const ids = owners.map(l => l.id).filter(id => loose(app, live(app, id)).length);
        owners.filter(l => !ids.includes(l.id)).forEach(l => refused.push({ ...ctx.ref(l), why: numbers(app, l).length
            ? 'everything on it is plugged in already; unplug_circuits first, or name its multis in plugs' : 'it has no circuits' }));
        if (!ids.length) ctx.refuse(`Nothing to plug in: ${refused.map(r => `${r.name}: ${r.why}`).join('. ')}.`);
        return planned(ctx, {
            label: names(app, ids, 'Plug in'), refused, count: screensIn,
            work: (said) => ids.forEach(id => plugScreen(ctx, said, id, did, args.connector)),
        });
    },

    unplug_circuits(args, ctx) {
        const app = ctx.app;
        const ways = [args.screens || args.where, args.distros, args.plugs].filter(Boolean);
        if (ways.length !== 1) ctx.refuse('Send one of: screens or where, distros, plugs.');
        let refused = [], multis = [], single = [];
        const all = (l) => plan(app, l).filter(s => s.distroId).map(s => ({ id: l.id, num: s.legs[0].circuit }));
        if (args.distros) {
            const got = distrosFor(ctx, args.distros);
            refused = got.refused;
            const ids = new Set(got.list.map(d => d.id));
            multis = ctx.allScreens.flatMap(l => plan(app, l).filter(s => ids.has(s.distroId)).map(s => ({ id: l.id, num: s.legs[0].circuit })));
        } else if (args.plugs) {
            args.plugs.forEach((p, i) => {
                const l = ownerNamed(ctx, p.screen);
                if (p.multi && p.circuits) ctx.refuse(`plugs[${i}]: send multi or circuits, not both.`);
                if (p.multi) multis.push({ id: l.id, num: multiOf(ctx, l, p.multi).legs[0].circuit });
                else if (p.circuits) p.circuits.forEach(c => single.push({ id: l.id, num: circuitOf(ctx, l, c) }));
                else multis.push(...all(l));
            });
        } else {
            const got = ownersFor(ctx, args);
            refused = got.refused;
            multis = got.owners.flatMap(all);
        }
        const off = [...multis, ...single].find(j => !(multiAt(app, live(app, j.id), j.num).rec || {}).distroId);
        if (off) ctx.refuse(`${app.getPowerCircuitLabel(live(app, off.id), off.num)} of ${live(app, off.id).name} is not plugged in. Read list_circuits.`);
        const ids = [...new Set([...multis, ...single].map(j => j.id))];
        return planned(ctx, {
            label: ids.length ? names(app, ids, 'Unplug') : 'Unplug', refused, count: screensIn,
            work(said) {
                if (multis.length) {
                    const list = new Map(multis.map(j => { const soca = multiAt(app, live(app, j.id), j.num).rec.index; return [`${j.id}:${soca}`, { layerId: j.id, soca }]; }));
                    if (!app._clearMultis([...list.values()], args.distros ? 'Clear Distro' : 'Unplug Multi')) planned.stop(ctx, said);
                }
                single.forEach(j => {
                    const l = live(app, j.id);
                    app._clearCircuitChip(l, multiAt(app, l, j.num).rec.index, j.num);
                    if ((multiAt(app, live(app, j.id), j.num).rec || {}).distroId) planned.stop(ctx, said, `Circuit ${j.num} of ${l.name} did not come off.`);
                });
            },
        });
    },

    update_multis(args, ctx) {
        const app = ctx.app;
        const jobs = args.updates.map((u, i) => {
            const { screen, multi, ...v } = u;
            if (!Object.keys(v).length) ctx.refuse(`updates[${i}]: say what to change.`);
            if (v.split_after && v.join_next) ctx.refuse(`updates[${i}]: send split_after or join_next, not both.`);
            const l = ownerNamed(ctx, screen);
            const s = multiOf(ctx, l, multi);
            if (v.split_after >= s.legs.length) ctx.refuse(`updates[${i}].split_after: ${s.name} has ${s.legs.length} circuit${s.legs.length === 1 ? '' : 's'}.`);
            if (v.output_type !== undefined) {
                const d = app.getDistros().find(x => x.id === s.distroId);
                if (!d) ctx.refuse(`updates[${i}].output_type: ${s.name} is not plugged in.`);
                if (app.distroFace(d)) ctx.refuse(`updates[${i}].output_type: ${app.distroLabel(d)} has outputs of its own, and they say what they are. Change them with update_distros.`);
                const by = (app._distroMultiNumbers(d.id).get(Number(s.number)) || []).map(m => live(app, m.layerId)).filter(x => app._layerLocked(x));
                if (by.length) ctx.refuseLocked(by);
            }
            return { id: l.id, num: s.legs[0].circuit, name: s.name, v };
        });
        const ids = [...new Set(jobs.map(j => j.id))];
        const look = () => new Map(ids.map(id => [id, plan(app, live(app, id)).map(s => {
            const d = app.getDistros().find(x => x.id === s.distroId);
            return { multi: s.soca, name: s.name, circuits: s.legs.map(g => g.label),
                     ...(d && !app.distroFace(d) ? { output_type: app.distroBoxType(d, s.number).type.id } : {}) };
        })]));
        return planned(ctx, {
            label: jobs.length === 1 ? `Change multi ${jobs[0].name}` : `Change ${jobs.length} multis`, look, count: () => jobs.length,
            items: (was, now) => ids.map(id => {
                const had = new Set(was.get(id).map(m => JSON.stringify(m)));
                return { ...ctx.ref(live(app, id)), multis: now.get(id).filter(m => !had.has(JSON.stringify(m))) };
            }).filter(i => i.multis.length),
            work: (said) => jobs.forEach(({ id, num, name, v }) => {
                const l = live(app, id);
                const rec = multiAt(app, l, num).rec;
                if (v.name !== undefined) app.setSocaName(l, rec.index, v.name);
                if (v.output_type !== undefined && !app.setDistroBoxType(rec.distroId, rec.number, v.output_type)) planned.stop(ctx, said);
                if (v.split_after && !app.splitSocaAfter(l, rec.index, v.split_after)) planned.stop(ctx, said, `${name} did not split there.`);
                if (v.join_next && !app.unsplitSocaAfter(l, rec.index)) planned.stop(ctx, said, `No multi was split off ${name}, so there is none to join.`);
                app._restateNaming();
            }),
        });
    },

    name_circuits(args, ctx) {
        const app = ctx.app;
        const jobs = args.names.map(n => {
            const l = ownerNamed(ctx, n.screen);
            return { id: l.id, nums: n.circuits ? n.circuits.map(c => circuitOf(ctx, l, c)) : numbers(app, l), name: n.name.trim() };
        });
        const ids = [...new Set(jobs.map(j => j.id))];
        return planned(ctx, {
            label: names(app, ids, 'Name circuits of'), count: (items) => items.reduce((n, i) => n + (i.renamed || []).length, 0),
            work() {
                jobs.forEach(({ id, nums, name }) => {
                    const l = live(app, id);
                    if (!l.powerLabelOverrides) l.powerLabelOverrides = {};
                    nums.forEach((n, i) => {
                        if (name) l.powerLabelOverrides[n] = name.replace('#', i + 1);
                        else delete l.powerLabelOverrides[n];
                    });
                });
                fresh(app).saveClientSideProperties();
                app.updateLayers(ids.map(id => live(app, id)), true, 'Apply Power Labels');
                app._restateNaming();
            },
        });
    },

    share_circuits(args, ctx) {
        const app = ctx.app;
        if (!!args.screen !== !!args.circuits) ctx.refuse('Send screen with circuits together, or screens or where for whole screens.');
        if (!!args.screen === !!(args.screens || args.where)) ctx.refuse('Send screens or where for whole screens, or screen with circuits.');
        const jobs = [];
        let refused = [];
        if (args.screen) {
            const l = ownerNamed(ctx, args.screen);
            const nums = args.circuits.map(c => circuitOf(ctx, l, c));
            if (args.ways > 1) {
                const e = nums.length > 1 ? shareEntry(ctx, l, nums, args.ways) : { why: 'it takes two circuits or more' };
                if (e.why) ctx.refuse(`${l.name}: ${e.why}.`.replace(/\.\.$/, '.'));
            }
            jobs.push({ id: l.id, nums });
        } else {
            const got = ownersFor(ctx, args);
            refused = got.refused;
            got.owners.forEach(l => {
                const e = shareEntry(ctx, l, null, args.ways);
                if (e.why) refused.push({ ...ctx.ref(l), why: e.why });
                else if (!e.none) jobs.push({ id: l.id });
            });
            if (!jobs.length && refused.length) ctx.refuse(refused.map(r => `${r.name}: ${r.why}`).join('. '));
        }
        const ids = jobs.map(j => j.id);
        return planned(ctx, {
            label: jobs.length ? names(app, ids, args.ways === 1 ? 'Unshare circuits of' : `${args.ways}fer`) : 'Unshare circuits', refused, count: screensIn,
            look: seeDrawn(app, () => ids), items: drawnItems(ctx),
            work: (said) => jobs.forEach(({ id, nums }) => {
                const l = live(app, id);
                if (nums && args.ways === 1) { app.splitSplitterCircuits(l, nums, 'Remove Share'); return; }
                const e = shareEntry(ctx, l, nums || null, args.ways);
                if (!e.run) planned.stop(ctx, said, e.why);
                e.run();
            }),
        });
    },

    draw_circuits(args, ctx) {
        const jobs = args.drawings.map(d => drawing(ctx, d));
        const ids = jobs.map(j => j.id);
        if (new Set(ids).size !== ids.length) ctx.refuse('A screen is in this call twice. Send all of its circuits in one entry.');
        return planned(ctx, {
            label: names(ctx.app, ids, 'Draw circuits of'), count: screensIn,
            look: seeDrawn(ctx.app, () => ids), items: drawnItems(ctx),
            work: (said) => jobs.forEach(j => draw(ctx, said, j)),
        });
    },

    clear_circuits(args, ctx) {
        const app = ctx.app;
        const { owners, refused } = ownersFor(ctx, args);
        const auto = args.to === 'automatic';
        const jobs = [];
        owners.forEach(l => {
            const custom = app.isCustomPower(l);
            if (args.circuits && custom && auto) ctx.refuse(`${l.name} is drawn by hand as a whole, so single circuits cannot go back to automatic. Leave circuits out.`);
            const have = custom && !app.usesCustomCircuits(l) ? [] : numbers(app, l);
            const byHand = custom ? have : app.getOverrideNums(l, 'power').filter(n => have.includes(n));
            const nums = args.circuits ? args.circuits.map(c => circuitOf(ctx, l, c)) : auto ? byHand : have;
            const not = auto && args.circuits && nums.find(n => !byHand.includes(n));
            if (not) ctx.refuse(`Circuit ${not} of ${l.name} is not drawn by hand.`);
            if (auto && !custom && !args.circuits && app.clearedUnwiredHits(l, 'power').length) {
                refused.push({ ...ctx.ref(l), why: 'it has cleared cabinets on no circuit. Draw them with draw_circuits, or undo the clearing' });
            }
            if (nums.length || (auto && custom)) jobs.push({ id: l.id, nums, all: !args.circuits });
        });
        const ids = jobs.map(j => j.id);
        if (!ids.length && refused.length) throw new Refused(`${refused.map(r => `${r.name}: ${r.why}`).join('. ')}. Nothing was changed.`);
        return planned(ctx, {
            label: ids.length ? names(app, ids, 'Clear circuits of') : 'Clear circuits', refused, count: screensIn,
            look: seeDrawn(app, () => ids), items: drawnItems(ctx),
            work: (said) => jobs.forEach(j => clear(ctx, said, j, auto)),
        });
    },
};

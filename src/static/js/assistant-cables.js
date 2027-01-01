// The cables (src/assistant_areas/cables.py). Written as app-assistant.js
// says.
//
// One list, everyCable(), is what both the reader and the setter work from:
// each entry is one cable the show runs, with its length, the screens it
// feeds, and the app's own action for the field a hand types that length
// in: `set` (one request), `power` (on the screens, sent together), or
// `port` (setPorts). None makes an undo step: the call makes the one. Data and snakes come off the pull sheet's own walk
// (pullCables), so a port no screen is on is not a cable here either.

import { fiberLinkLegs } from './fiber-strands.js';

const len = (app, v) => (v === undefined || v === null || v === '' ? null : app.parseCableLength(v));

function everyCable(ctx) {
    const app = ctx.app;
    const out = [];
    const boxLayers = new Map();
    const byBox = new Map(app._fiberAllBoxes().map(b => [b.box.id, b.box]));
    const feeds = (boxIds) => {
        const ids = new Set();
        for (const id of boxIds) {
            if (!boxLayers.has(id)) {
                const b = byBox.get(id);
                boxLayers.set(id, b ? app._fpBoxLayers(b, true).map(l => l.id) : []);
            }
            boxLayers.get(id).forEach(l => ids.add(l));
        }
        return [...ids];
    };

    // data, and the snakes
    const seen = new Set();
    for (const c of app.pullCables()) {
        const key = c.key.replace(/\+\d+$/, '');
        if (c.owner && !seen.has(key)) {
            seen.add(key);
            const socket = key.split(':').pop();
            out.push({
                key, kind: 'data', name: c.name, backup: c.backup, layerIds: c.layerIds,
                length: len(app, ((c.owner.rec.portCables || {})[socket] || {}).ft), port: { owner: c.owner, socket } });
        } else if (c.snake && c.kind === 'snake') {
            const s = app.getShowSnake(c.snake);
            out.push({ key, kind: 'data_snake', name: c.name, backup: c.backup, layerIds: c.layerIds, length: len(app, s.ft),
                       set: (ft) => app.setSnake(s.id, { ft }, null) });
        }
    }

    // power: each distro's power in, a multi once however many screens share
    // it (and the home run of a two-fer it leaves), and each circuit's own
    const typed = (ft) => (ft === null ? '' : String(ft));
    const distros = new Map(app.getDistros().map(d => [d.id, d]));
    for (const d of distros.values()) {
        const on = ctx.allScreens.filter(l => Object.values(l.powerSocaDistro || {}).includes(d.id));
        out.push({ key: `power_in:${d.id}`, kind: 'power_in', name: app.distroLabel(d), layerIds: on.map(l => l.id),
                   length: len(app, app.distroFeeder(d).ft), set: (ft) => app.setDistroFeeder(d.id, { ft: typed(ft) }) });
    }
    const multis = new Map();
    for (const layer of ctx.allScreens) {
        for (const s of app.getSocaPlan(layer)) {
            const direct = s.distroId && app._isDirectBox(s.distroId, s.number);
            if (s.distroId && !direct) {
                const key = `multi:${s.distroId}:${s.number}`;
                const at = multis.get(key) || { key, kind: 'power_multi', name: s.name, layerIds: [], length: null, on: [] };
                if (!multis.has(key)) { multis.set(key, at); out.push(at); }
                at.on.push([layer, s.soca]);
                at.layerIds.push(layer.id);
                if (at.length === null) at.length = len(app, s.length);
                at.power = (ft) => at.on.forEach(([l, n]) => app.setSocaLength(l, n, typed(ft), false));
                const d = distros.get(s.distroId);
                const tw = d && app.twoferOf(d, s.number);
                if (tw) {
                    const k = `twofer:${d.id}:${tw.output}`;
                    const run = multis.get(k) || { key: k, kind: 'power_multi', name: app.twoferName(d, tw.output), layerIds: [],
                                                   length: app.twoferHomeRunFt(d, tw.output) || null,
                                                   set: (ft) => app.setTwoferHomeRun(d.id, s.number, typed(ft)) };
                    if (!multis.has(k)) { multis.set(k, run); out.push(run); }
                    run.layerIds.push(layer.id);
                }
            }
            // a circuit no distro feeds has no cable to pull
            if (!s.distroId) continue;
            for (const leg of s.legs) {
                const own = (layer.powerCircuitCables || {})[leg.circuit];
                out.push({
                    key: `circuit:${layer.id}:${leg.circuit}`, kind: 'power_circuit', name: leg.label, layerIds: [layer.id],
                    length: own ? len(app, own.ft) : direct ? len(app, s.length) : null,
                    power: (ft) => {
                        app.setCircuitCable(layer, leg.circuit, ft === null ? null
                            : { ft, connector: ((layer.powerCircuitCables || {})[leg.circuit] || {}).connector }, false);
                        // (a direct output's length can stand on its output instead)
                        if (direct && ft === null) app.setSocaLength(layer, s.soca, '', false);
                    } });
            }
        }
    }

    // fiber, and the patch cables of its MTP ends
    const index = app.fiberLegIndex();
    const riding = new Map();          // a fiber cable -> the boxes whose links ride it, past any barrel
    for (const box of byBox.values()) {
        for (const l of app.fiberBoxLinks(box)) {
            if (!l.link || l.copper) continue;
            [l.link.cable, ...fiberLinkLegs(l.link, index).map(g => g.cable)].forEach(id => {
                if (id) riding.set(id, (riding.get(id) || new Set()).add(box.id));
            });
        }
    }
    for (const c of app.project.fiberCables || []) {
        out.push({ key: `fiber:${c.id}`, kind: 'fiber', name: c.name || app.fiberCableTypeText(c), layerIds: feeds([...(riding.get(c.id) || [])]),
                   length: len(app, c.ft), set: (ft) => app.setFiberCable(c.id, { ft }, null) });
    }
    for (const box of byBox.values()) {
        for (const l of app.fiberBoxLinks(box)) {
            if (!l.copper) continue;
            out.push({ key: `copper:${box.id}:${l.key}`, kind: 'data', name: app.copperLinkName(l.copper), backup: l.backup,
                       layerIds: feeds([box.id]), length: len(app, l.copper.ft),
                       set: (ft) => app.setFiberLink(box, l.key, { copper: l.copper.copper, ft }, null) });
        }
    }
    for (const e of app.fiberMtpEnds()) {
        const processor = e.end === 'processor';
        for (const l of e.links) {
            const ft = len(app, l.patch && l.patch.ft);
            const kind = processor ? 'processor_patch' : 'box_patch';
            if (l.signal) {
                out.push({ key: `patch:signal:${l.signal.id}:${l.side}`, kind, name: l.title, layerIds: [], length: ft,
                           set: (n) => app._processorRequest(`/api/fiber-signals/${l.signal.id}`, 'PUT',
                               { patches: { [l.side]: n } }, null) });
                continue;
            }
            const box = l.box.displayTitle || l.box.name || l.box.deviceName || l.box.id;
            out.push({ key: `patch:${e.end}:${l.box.id}:${l.key}`, kind, name: `${box} ${l.title}`,
                       backup: l.backup, layerIds: feeds([l.box.id]), length: ft,
                       set: (n) => app.setMtpPatchLength(l.box, l.key, processor ? 'processor' : 'box', n, null) });
        }
    }
    // (one link's two ends can be listed by two ends of the walk)
    const keys = new Set();
    return out.filter(c => !keys.has(c.key) && keys.add(c.key));
}

function picked(ctx, args) {
    let list = everyCable(ctx);
    if (args.cables) {
        if (['kinds', 'name', 'screens', 'where', 'missing_length'].some(k => args[k] !== undefined)) {
            ctx.refuse('cables names them one by one. Leave the filters out, or leave cables out.');
        }
        const by = new Map(list.map(c => [c.key, c]));
        const none = args.cables.filter(k => !by.has(k));
        if (none.length) ctx.refuse(`There is no cable with the key ${none.slice(0, 5).join(', ')}. Read list_cables again.`);
        return [...new Set(args.cables)].map(k => by.get(k));
    }
    if (args.kinds) list = list.filter(c => args.kinds.includes(c.kind));
    if (args.name !== undefined) list = list.filter(c => ctx.matches(args.name, c.name));
    if (args.screens || args.where) {
        const ids = new Set(ctx.screens(args).map(l => l.id));
        list = list.filter(c => c.layerIds.some(id => ids.has(id)));
    }
    if (args.missing_length !== undefined) list = list.filter(c => (c.length === null) === args.missing_length);
    return list;
}

const screensOf = (ctx, c) => ctx.allScreens.filter(l => c.layerIds.includes(l.id));
const said = (ctx, c) => ({ key: c.key, kind: c.kind, name: c.name, length: c.length, ...(c.backup ? { backup: true } : {}),
                            screens: screensOf(ctx, c).map(l => l.name) });

// The locked screens that hold a cable as it is.
const heldBy = (ctx, c) => [...new Set([
    ...screensOf(ctx, c).filter(l => ctx.app._layerLocked(l)),
    ...(c.port ? ctx.app._snakeMembersLockedBy([ctx.app.snakeMember(c.port.owner, c.port.socket.replace('r', ''))]) : [])])];

// The lengths of many ports: one request a card or box, which holds them all
// in one record, as the sheet's own Fill does (fillTickedPortCables).
async function setPorts(app, list, ft) {
    const owners = new Map();
    list.forEach(({ port: { owner, socket } }) => {
        const k = `${owner.kind}:${owner.id}`;
        if (!owners.has(k)) owners.set(k, { owner, stores: app._dataCableStores(owner) });
        const cables = owners.get(k).stores.portCables;
        const { ft: _was, ...rest } = cables[socket] || {};
        if (ft !== null) cables[socket] = { ...rest, ft };
        else if (rest.connector) cables[socket] = rest;
        else delete cables[socket];
    });
    for (const { owner, stores } of owners.values()) await app._dataCablePut(owner, stores, null);
}

export const tools = {
    list_cables(args, ctx) {
        const unit = ctx.app.cableUnit() === 'm' ? 'meters' : 'feet';
        return { unit, ...ctx.page(picked(ctx, args), args, 'cables', c => said(ctx, c)) };
    },

    list_fiber_links(args, ctx) {
        const app = ctx.app;
        const index = app.fiberLegIndex();
        const procs = app._processorsResolved || [];
        const one = args.processor && ctx.find(procs, args.processor, 'processor', p => app._bProcessorTitle(p));
        const list = app._fiberAllBoxes().filter(b => !one || b.proc.id === one.id)
            .flatMap(({ box, proc }) => app.fiberBoxLinks(box).map(l => ({ l, box, proc })))
            .filter(({ l }) => args.without_fiber === undefined || !l.link === args.without_fiber);
        const ft = (p) => len(app, p && p.ft);
        return {
            unit: app.cableUnit() === 'm' ? 'meters' : 'feet',
            ...ctx.page(list, args, 'links', ({ l, box, proc }) => {
                const near = app.fiberLinkProcessorPatch(l, index);
                const far = app.fiberLinkExtension(l);
                return {
                    processor: app._bProcessorTitle(proc), box: box.displayTitle || box.name || box.deviceName, box_id: box.id,
                    link: l.key, title: l.title, ...(l.backup ? { backup: true } : {}),
                    ...(l.copper ? { copper: app.copperLinkName(l.copper), length: len(app, l.copper.ft) } : {}),
                    ...(l.cable ? { fiber: l.cable.name || '', fiber_key: `fiber:${l.cable.id}`, type: app.fiberCableTypeText(l.cable),
                                    strands: (l.link.strands || []).map(Number), length: len(app, l.cable.ft) } : {}),
                    ...(near ? { processor_patch: ft(near), processor_patch_key: `patch:processor:${box.id}:${l.key}` } : {}),
                    ...(far && far.mtp ? { box_patch: ft(far), box_patch_key: `patch:box:${box.id}:${l.key}` } : {}),
                    ...(!l.link ? { no_cable: true } : {}),
                };
            }),
        };
    },

    set_cable_lengths(args, ctx) {
        const app = ctx.app;
        if (!['cables', 'kinds', 'name', 'screens', 'where', 'missing_length'].some(k => args[k] !== undefined)) {
            ctx.refuse('Say which cables: cables (keys from list_cables), or a filter such as kinds.');
        }
        const read = app.parseTypedCableLength(args.length);
        if (read.bad) ctx.refuse(`length: "${args.length}" is no length. Send one like "5" or "5 ft".`);
        const ft = read.n;
        const all = picked(ctx, args);
        if (!all.length) ctx.refuse('No cable fits that.');
        const refused = [], list = [];
        const held = new Set();
        for (const c of all) {
            const by = c.length === ft ? [] : heldBy(ctx, c);
            if (by.length) {
                by.forEach(l => held.add(l));
                refused.push({ key: c.key, name: c.name, why: `${by.map(l => l.name).join(', ')} locked` });
            } else if (c.length !== ft) list.push(c);
        }
        if (refused.length && (args.cables || args.screens || !list.length)) ctx.refuseLocked([...held]);
        const unit = app.cableUnit() === 'm' ? ' m' : ' ft';
        return {
            label: ft === null ? `Take off ${list.length} cable lengths` : `Set ${list.length} cable length${list.length === 1 ? '' : 's'} to ${ft}${unit}`,
            items: list.map(c => ({ key: c.key, name: c.name, from_to: [c.length, ft] })), refused,
            async apply() {
                await setPorts(app, list.filter(c => c.port), ft);
                const power = list.filter(c => c.power);
                power.forEach(c => c.power(ft));
                const ids = new Set(power.flatMap(c => c.layerIds));
                if (ids.size) app.updateLayers(ctx.allScreens.filter(l => ids.has(l.id)), true, 'Set Cable Lengths');
                for (const c of list) if (c.set) await c.set(ft);
                await ctx.settled();
                const now = new Map(everyCable(ctx).map(c => [c.key, c.length]));
                const kept = list.filter(c => now.has(c.key) && now.get(c.key) !== ft);
                if (kept.length) ctx.refuse(`The app did not take the length on ${kept.slice(0, 5).map(c => `${c.name} (${c.key})`).join(', ')}.`);
            },
        };
    },
};

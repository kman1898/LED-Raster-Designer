// The ports (src/assistant_areas/ports.py): what each feeds, plugging
// screens in and out, and a port's own name, backup and plug. Written as
// app-assistant.js says; the hardware is named through hardware-tree.js.
//
// Filling is a drop of the card or box on the screen (_dockDropCardOrBox),
// one port is a drop on the socket (_placePort), and unplugging is the
// tray's own Clear. The app says a refusal of these on the tray, which
// placing() reads.
import {
    en, endWords, findPort, findUnit, findUnits, load, lockedOn, lockedOnUnit, placing, portWords, ports, refuseIfLocked, units,
} from './hardware-tree.js';

const placedOf = (app, layer) => ((app._assignment && app._assignment.screens) || []).find(s => s.layerId === String(layer.id));
const nameOfScreen = (app, id) => (app.project.layers.find(l => String(l.id) === String(id)) || {}).name || String(id);

// What is on a port: screens' runs, and by what part where it is not the
// run's own feed.
const feeds = (app, cardId, n) => app._portOccupants(cardId, n).map(o => ({
    screen: nameOfScreen(app, o.layerId), id: Number(o.layerId) || o.layerId, screen_port: o.number,
    ...(o.role === 'return' ? { as: 'backup' } : o.source === 'mirror' ? { as: 'mirror' } : {}),
}));

function sayPort(app, { unit, p }) {
    const { port } = p;
    const card = unit.card.id;
    const on = feeds(app, card, p.number);
    const full = on.length ? load(app, card, p.number) : null;
    const snake = app.dataPortSnake(unit.owner, p.number);
    const back = port.backedBy;
    return {
        on: unit.name, on_id: unit.id, port: p.n, name: p.label,
        feeds: on, ...(full ? { load_percent: full.percent, ...(full.over ? { over: true } : {}) } : {}),
        ...(back ? { backup: endWords(app, back) } : {}),
        ...(port.backsUp ? { backs_up: endWords(app, port.backsUp) } : {}),
        ...(port.mirrorOf ? { copies: endWords(app, { cardId: card, cvtId: (app._dataPortOwner(card, port.mirrorOf) || {}).id, port: port.mirrorOf, localPort: portWords(app, card, port.mirrorOf).port }) } : {}),
        ...(snake ? { snake: snake.name } : {}), ...(port.plug ? { plug: port.plug } : {}),
    };
}

// Free to a fill: nothing on it, and no backup's or mirror's socket.
const isFree = (app, unit, p) => !p.port.backsUp && !p.port.mirrorOf && !app._portOccupants(unit.card.id, p.number).length;

// Whether this screen can go on this unit at all.
function refuseMismatch(ctx, scr, unit) {
    const card = (ctx.app._assignment.cards || []).find(c => c.cardId === unit.card.id);
    if (card && card.platforms && scr.platform && !card.platforms.includes(scr.platform)) {
        ctx.refuse(`${scr.name} is set to processor type ${scr.platform}, and ${unit.name} (${(unit.box || unit.card).deviceName}) runs `
            + `${card.platforms.join(', ')}. Change the screen's type with set_screen_data, or use another unit.`);
    }
}
// The screen as the placements know it, where it may take ports of its own.
function placeable(ctx, layer) {
    const app = ctx.app;
    if (app._layerLocked(layer)) ctx.refuseLocked([layer]);
    const scr = placedOf(app, layer);
    if (!scr || !scr.required) ctx.refuse(`${layer.name} needs no ports of its own: it has no cabinets, or its group runs its data as one screen from another one.`);
    const why = app.mirrorSourceOf(layer) && lrdI18n.toEnglish(app._mirrorErrorText(layer));
    if (why) ctx.refuse(why);
    return scr;
}
const dropOf = (app, unit) => (unit.box
    ? { type: 'box', cardId: unit.card.id, boxId: unit.box.id, title: unit.name, beyondTrunks: app.boxPastTrunks(unit.box),
        first: Math.min(...unit.box.portNumbers), last: Math.max(...unit.box.portNumbers) }
    : { type: 'card', cardId: unit.card.id, title: unit.name });
const spots = (app, scr) => (scr.ports || []).filter(p => p.cardId)
    .map(p => { const at = portWords(app, p.cardId, p.port); return at && { screen_port: p.number, on: at.unit.name, port: at.port }; }).filter(Boolean);

// The unit's Clear with the locked screens' ports left out, or null where
// nothing else is on it.
function allBut(app, unit) {
    const drop = dropOf(app, unit);
    const here = (n) => !unit.box || (n >= drop.first && n <= drop.last);
    const pins = ((app._assignment && app._assignment.screens) || [])
        .filter(scr => !app._layerLocked(app.project.layers.find(l => String(l.id) === scr.layerId)))
        .flatMap(scr => (scr.ports || []).filter(p => p.cardId === unit.card.id && here(p.port)).map(p => ({ layerId: scr.layerId, index: p.index })));
    if (!pins.length) return null;
    const picks = Object.keys(unit.card.backupPorts || {}).map(Number).filter(n => here(n) && !app._lockedOnSocket(unit.card.id, n).length);
    const nums = (unit.box ? [unit.box] : [unit.card, ...(unit.card.cvts || [])]).flatMap(u => (u.ports || []).map(p => p.number));
    return () => app._dockClearPinsAndPicks(app._dockCardById(unit.card.id), pins, picks,
        [{ cardId: unit.card.id, ports: [...new Set(nums)] }], 'Release Ports', 'Clear Card');
}

// Filling: each screen takes what is free, unit by unit.
function fill(ctx, args) {
    const app = ctx.app;
    const { list, refused } = ctx.editable(args);
    const to = [...new Map(args.to.flatMap(u => findUnits(ctx, u)).map(u => [u.id, u])).values()].filter(u => ports(app, u).length);
    if (!to.length) ctx.refuse('None of these has a port. Add breakout boxes with add_boxes, and fill those.');
    const room = new Map(to.map(u => [u.id, ports(app, u).filter(p => isFree(app, u, p))]));
    const taken = new Set();
    const items = [], jobs = [];
    for (const layer of list) {
        const scr = placedOf(app, layer);
        if (app.mirrorSourceOf(layer)) { refused.push({ ...ctx.ref(layer), why: 'mirrors another screen' }); continue; }
        if (!scr || !scr.required) { refused.push({ ...ctx.ref(layer), why: 'needs no ports of its own' }); continue; }
        const left = [...scr.unplaced];
        if (!left.length) { refused.push({ ...ctx.ref(layer), why: 'every port is plugged in already' }); continue; }
        const plugs = [];
        for (const u of to) {
            refuseMismatch(ctx, scr, u);
            const free = room.get(u.id).filter(p => !taken.has(`${u.card.id}:${p.number}`));
            while (left.length && free.length) {
                const p = free.shift();
                taken.add(`${u.card.id}:${p.number}`);
                plugs.push({ screen_port: left.shift() + 1, on: u.name, port: p.n });
            }
        }
        items.push({ ...ctx.ref(layer), plugged: plugs, ...(left.length ? { not_plugged: left.map(i => i + 1) } : {}) });
        jobs.push(layer.id);
    }
    if (jobs.length && !items.some(i => i.plugged.length)) {
        const copy = to.some(u => app._copyDropPlan(dropOf(app, u), jobs[0]));
        if (!copy) ctx.refuse(`There is no free port on ${to.map(u => u.name).join(', ')}. list_ports with show "used" says what is on them.`);
    }
    return {
        label: items.length === 1 ? `Plug in ${items[0].name}` : `Plug in ${items.length} screens`,
        items, refused,
        async apply() {
            const live = (id) => app.project.layers.find(l => l.id === id);
            for (const [i, id] of jobs.entries()) {
                let why = null;
                for (const was of to) {
                    const scr = placedOf(app, live(id));
                    if (!scr || !scr.unplaced.length || app.mirrorSourceOf(live(id))) break;
                    const unit = units(app).find(u => u.id === was.id);
                    const drop = dropOf(app, unit);
                    // (full, or its ports are another screen's copy)
                    const copy = app._copyDropPlan(drop, id);
                    if (copy && !copy.ok) { why = copy.message; continue; }
                    if (!copy && !app._dockDataTakePlan(drop, id, null).ok) continue;
                    await placing(ctx, () => app._dockDropCardOrBox(drop, { kind: 'screen', layerId: id }));
                }
                const layer = live(id);
                const from = app.mirrorSourceOf(layer);
                const scr = placedOf(app, layer);
                const before = new Set(items[i].plugged.map(p => p.screen_port));
                items[i].plugged = en(() => spots(app, scr)).filter(p => before.has(p.screen_port) || from);
                delete items[i].not_plugged;
                if (from) items[i].mirrors = from.name;
                else if (scr.unplaced.length) items[i].not_plugged = scr.unplaced.map(n => n + 1);
                if (why && !items[i].plugged.length) ctx.refuse(`${lrdI18n.toEnglish(String(why))} Nothing was changed.`);
            }
        },
    };
}

// Single ports. What moves out of the way in the same call is not in it.
function place(ctx, patches) {
    const app = ctx.app;
    const jobs = patches.map(q => {
        const layer = ctx.screen(q.screen);
        const scr = placeable(ctx, layer);
        if (q.screen_port > scr.required) ctx.refuse(`${layer.name} has ${scr.required} ports, so there is no port ${q.screen_port} of it.`);
        const unit = findUnit(ctx, q.on);
        refuseMismatch(ctx, scr, unit);
        const p = findPort(ctx, unit, q.port);
        if (p.port.backsUp) ctx.refuse(`${unit.name} port ${p.n} is the backup of another port, so nothing else goes on it.`);
        if (p.port.mirrorOf) ctx.refuse(`${unit.name} port ${p.n} copies another port for a mirror screen, so nothing else goes on it.`);
        return { layer, scr, n: q.screen_port, unit, p, share: !!q.share, at: `${unit.card.id}:${p.number}`, spot: `${layer.id}:${q.screen_port}` };
    });
    const moving = new Set(jobs.map(j => j.spot));
    const twice = jobs.find((j, i) => jobs.some((k, m) => m < i && (k.spot === j.spot || (k.at === j.at && !j.share))));
    if (twice) ctx.refuse(`${twice.layer.name} port ${twice.n}, or ${twice.unit.name} port ${twice.p.n}, is in this call twice.`);
    const items = [], going = [];
    jobs.forEach(j => {
        refuseIfLocked(ctx, app._lockedOnSocket(j.unit.card.id, j.p.number));
        const there = app._portOccupants(j.unit.card.id, j.p.number).filter(o => !o.role);
        if (there.some(o => `${o.layerId}:${o.number}` === j.spot)) return;
        const held = there.filter(o => !moving.has(`${o.layerId}:${o.number}`));
        if (held.length && !j.share) {
            ctx.refuse(`${j.unit.name} port ${j.p.n} has ${held.map(o => `${nameOfScreen(app, o.layerId)} port ${o.number}`).join(', ')} on it. `
                + 'Use a free port (list_ports with show "free"), or send share: true if the person wants both on it.');
        }
        const was = (j.scr.ports || []).find(p => p.number === j.n && p.cardId);
        const from = was && portWords(app, was.cardId, was.port);
        items.push({ ...ctx.ref(j.layer), screen_port: j.n, on: j.unit.name, port: j.p.n, ...(from ? { from: { on: from.unit.name, port: from.port } } : {}) });
        going.push(j);
    });
    return {
        label: items.length === 1 ? `Plug in ${items[0].name} port ${items[0].screen_port}` : `Plug in ${items.length} ports`,
        items, refused: [],
        async apply() {
            for (const j of going) {
                // (asked about by hand where the port is in use: this was, above)
                await placing(ctx, () => app._placePort({ layerId: String(j.layer.id), index: j.n - 1, cardId: j.unit.card.id, port: j.p.number }, true));
            }
            const lost = going.find(j => !app._portOccupants(j.unit.card.id, j.p.number).some(o => `${o.layerId}:${o.number}` === j.spot));
            if (lost) ctx.refuse(`${lost.layer.name} port ${lost.n} did not go on ${lost.unit.name} port ${lost.p.n}. Nothing was changed.`);
        },
    };
}

export const tools = {
    list_ports(args, ctx) {
        const app = ctx.app;
        const from = args.on ? [...new Map(args.on.flatMap(w => {
            const hit = findUnits(ctx, w);
            // a card with boxes is asked about with them
            return hit.flatMap(u => (u.box ? [u] : [u, ...units(app).filter(b => b.box && b.card === u.card)]));
        }).map(u => [u.id, u])).values()] : units(app);
        let list = from.flatMap(unit => ports(app, unit)
            // a port on a box is that box's, not the card's again
            .filter(p => unit.box || !p.port.cvtId || p.port.plug === 'card')
            .map(p => ({ unit, p })));
        if (args.screens || args.where) {
            const ids = new Set(ctx.screens(args).map(l => String(l.id)));
            list = list.filter(x => app._portOccupants(x.unit.card.id, x.p.number).some(o => ids.has(String(o.layerId))));
        }
        if (args.show === 'free') list = list.filter(x => isFree(app, x.unit, x.p));
        if (args.show === 'used') list = list.filter(x => app._portOccupants(x.unit.card.id, x.p.number).length);
        if (args.show === 'over') list = list.filter(x => (load(app, x.unit.card.id, x.p.number) || {}).over);
        return ctx.page(list, args, 'ports', x => sayPort(app, x));
    },

    patch_ports(args, ctx) {
        const wide = args.screens || args.where || args.to;
        if (!wide === !args.patches) ctx.refuse('Send either screens (or where) with to, or patches.');
        if (args.patches) return place(ctx, args.patches);
        if (!args.to) ctx.refuse('to is missing: the processors, cards or boxes to fill.');
        return fill(ctx, args);
    },

    unplug_ports(args, ctx) {
        const app = ctx.app;
        const wide = !!(args.screens || args.where);
        if (!wide && !args.on && !args.ports) ctx.refuse('Say what to unplug: screens (or where), on, or ports.');
        if (args.screen_ports && !wide) ctx.refuse('screen_ports goes with screens or where.');
        const items = [], jobs = [];
        let refused = [];
        if (wide) {
            const picked = ctx.editable(args);
            refused = picked.refused;
            const pins = [];
            picked.list.forEach(layer => {
                const scr = placedOf(app, layer);
                if (app.mirrorSourceOf(layer)) { refused.push({ ...ctx.ref(layer), why: 'mirrors another screen: set mirror_of to null with set_screen_data' }); return; }
                const off = ((scr && scr.ports) || []).filter(p => p.cardId && (!args.screen_ports || args.screen_ports.includes(p.number)));
                if (!off.length) return;
                off.forEach(p => pins.push({ layerId: scr.layerId, index: p.index }));
                items.push({ ...ctx.ref(layer), unplugged: spots(app, { ports: off }) });
            });
            if (pins.length) jobs.push(() => app._dockReleasePins(pins, 'Release Ports', null));
        }
        const clear = (payload) => jobs.push(() => {
            const menu = app._clearMenuForDock(payload);
            return menu && !menu.disabled ? menu.run() : null;
        });
        const held = new Set();
        (args.on ? args.on.flatMap(w => findUnits(ctx, w)) : []).forEach(u => {
            const locked = lockedOnUnit(app, u);
            if (locked.length) {
                // as the tray's own Clear does: the locked ones stay in
                locked.forEach(l => held.add(l));
                const rest = allBut(app, u);
                if (!rest) return;
                items.push({ id: u.id, name: u.name, unplugged: `everything on it but ${locked.map(l => l.name).join(', ')}` });
                jobs.push(rest);
                return;
            }
            const menu = app._clearMenuForDock(dropOf(app, u));
            if (!menu || menu.disabled) return;
            items.push({ id: u.id, name: u.name, unplugged: 'everything on it' });
            clear(dropOf(app, u));
        });
        (args.ports || []).forEach(q => {
            const u = findUnit(ctx, q.on);
            q.ports.forEach(w => {
                const p = findPort(ctx, u, w);
                refuseIfLocked(ctx, lockedOn(app, u.card.id, [p.number]));
                const payload = { type: 'port', cardId: u.card.id, port: p.number, title: p.label };
                const menu = app._clearMenuForDock(payload);
                if (p.port.backsUp && menu.disabled) ctx.refuse(`${lrdI18n.toEnglish(menu.title)} Unplug that port instead.`);
                if (menu.disabled) return;
                items.push({ on: u.name, port: p.n, unplugged: feeds(app, u.card.id, p.number) });
                clear(payload);
            });
        });
        if (held.size && !items.length) ctx.refuseLocked([...held]);
        refused.push(...[...held].filter(l => !refused.some(r => r.id === l.id)).map(l => ({ ...ctx.ref(l), why: 'locked' })));
        return {
            label: items.length === 1 ? `Unplug ${items[0].name || `${items[0].on} port ${items[0].port}`}` : 'Unplug ports',
            items, refused, count: items.length,
            async apply() {
                const snakes = app.getShowSnakes().map(s => ({ id: s.id, snake: s.name }));
                for (const job of jobs) await placing(ctx, job);
                const left = new Set(app.getShowSnakes().map(s => s.id));
                items.push(...snakes.filter(s => !left.has(s.id)).map(s => ({ ...s, removed: 'no port of it is in use' })));
            },
        };
    },

    update_ports(args, ctx) {
        const app = ctx.app;
        const jobs = [], items = [], held = [];
        args.updates.forEach(u => {
            const unit = findUnit(ctx, u.on);
            const p = findPort(ctx, unit, u.port);
            const { port } = p;
            const body = {}, from_to = {};
            const named = port.labelSource === 'manual' ? p.label : '';
            if (u.name !== undefined && u.name.trim() !== named) {
                from_to.name = [p.label, u.name.trim()];
                body.name = u.name.trim();
            }
            if (u.backup_name !== undefined && !(u.backup_name.trim() === '' && port.returnDerived) && u.backup_name.trim() !== port.returnLabel) {
                from_to.backup_name = [port.returnLabel, u.backup_name.trim()];
                body.returnName = u.backup_name.trim();
            }
            if (u.backup !== undefined) {
                const shape = unit.card.redundancyShape;
                if (!shape || shape.mode !== 'manual') {
                    ctx.refuse(`${unit.name} does not take a backup picked port by port. Turn on redundancy with update_processors, `
                        + 'then set redundancy by_hand on the card with update_cards.');
                }
                const now = (unit.card.backupPorts || {})[String(p.number)];
                const to = u.backup && findUnit(ctx, u.backup.on);
                const at = to && findPort(ctx, to, u.backup.port);
                if (!(now ? to && now.cardId === to.card.id && Number(now.port) === at.number : !to)) {
                    const was = now && portWords(app, now.cardId, Number(now.port));
                    from_to.backup = [was ? { on: was.unit.name, port: was.port } : null, to ? { on: to.name, port: at.n } : null];
                    body.backup = to ? { cardId: to.card.id, port: at.number } : null;
                    if (to) held.push(...lockedOn(app, to.card.id, [at.number]));
                }
            }
            if (u.plug !== undefined && u.plug !== port.plug) {
                if (!port.plug) ctx.refuse(`${unit.name} port ${p.n} has one place to plug in only.`);
                from_to.plug = [port.plug, u.plug];
                body.plug = u.plug;
            }
            if (!Object.keys(body).length) return;
            held.push(...lockedOn(app, unit.card.id, [p.number]));
            items.push({ on: unit.name, port: p.n, from_to });
            jobs.push([unit, p.number, body]);
        });
        refuseIfLocked(ctx, held);
        return {
            label: items.length === 1 ? `Change ${items[0].on} port ${items[0].port}` : `Change ${items.length} ports`,
            items, refused: [],
            async apply() {
                for (const [unit, number, body] of jobs) {
                    await app._processorRequest(`/api/processors/${unit.proc.id}/cards/${unit.card.id}/ports/${number}`, 'PUT', body,
                        body.backup !== undefined ? 'Change Port Backup' : 'Rename Processor Port');
                    await ctx.settled();
                }
            },
        };
    },
};

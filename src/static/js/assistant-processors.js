// The processors (src/assistant_areas/processors.py): the list, the catalog,
// and what a processor's own gear sets on it. Written as app-assistant.js
// says; the hardware is named and read through hardware-tree.js.
//
// Every change is the request the tray sends (_processorRequest and the
// gear's own functions), so the server's rules and its refusals are the ones
// a person meets.
import {
    askRemove, beachChange, beachName, cardModels, cardsOf, en, findModel, findProcessor, findUnit, isOneUnit, lockedOn, modelCheck,
    procName, processorModels, processors, putCard, refuseIfLocked, units,
} from './hardware-tree.js';

const NET = { ip: 'ip', subnet: 'subnet', gateway: 'gateway', network_note: 'note' };
const heldBy = (app, proc) => cardsOf(proc).flatMap(c => lockedOn(app, c.id));

// { used, of }: a card's or a box's ports with something on them.
const usedOf = (app, cardId, boxId) => {
    const t = app.socketsTaken(cardId, boxId);
    return t ? { used: t.taken, of: t.of } : undefined;
};

function sayBox(app, u) {
    const b = u.box;
    return {
        id: u.id, name: u.name, model: b.deviceName, inputs: b.trunksIn,
        ports: usedOf(app, u.card.id, b.id) || { of: (b.ports || []).length },
        ...(b.inputLabels ? { uplink: b.inputLabels[b.trunksIn] } : {}),
        ...(b.copyRole ? { copy_output: b.copyRole } : {}), ...(beachName(app, b) ? { beach: beachName(app, b) } : {}),
        ...(app.boxPastTrunks(b) ? { not_delivered: 'there is no output left on the card for it' } : {}),
    };
}
function sayCard(app, u, all) {
    const c = u.card;
    const slot = (u.proc.slots || []).find(s => s.card === c);
    const mode = (c.modes || []).find(m => m.id === c.mode);
    const boxes = all.filter(x => x.box && x.card === c);
    return {
        id: u.id, name: u.name, ...(c.fixed ? {} : { model: c.deviceName, slot: slot.index + 1 }),
        ports: usedOf(app, c.id) || {},
        ...((c.modes || []).length > 1 ? { mode: mode ? mode.label || mode.id : null } : {}),
        ...(c.trunks ? { box_outputs: c.trunks, box_outputs_free: c.trunksFree } : {}),
        ...(c.backupFor ? { backs_up: c.backupFor.title || c.backupFor.cardId } : {}),
        ...(boxes.length ? { boxes: boxes.map(b => sayBox(app, b)) } : {}),
    };
}
// The level the gear's bar shows, in the words update_processors takes.
const LEVEL = { fixed: 'on', unit: 'on', backup: 'is a backup' };
const levelOf = (app, proc) => { const l = app._procRedundancyLevel(proc); return LEVEL[l] || l; };

function sayNetwork(app, procId, slot) {
    const u = app.networkUnits().find(x => x.procId === procId && x.slot === slot);
    if (!u) return {};
    return Object.fromEntries(Object.entries({ ip: u.ip, subnet: u.subnet, gateway: u.gateway, network_note: u.note }).filter(e => e[1]));
}

function sayProcessor(app, proc) {
    const all = units(app).filter(u => u.proc === proc);
    const empty = (proc.slots || []).filter(s => !s.card).map(s => s.index + 1);
    return {
        id: proc.id, name: procName(app, proc), model: proc.deviceName,
        redundancy: levelOf(app, proc), ...(beachName(app, proc) ? { beach: beachName(app, proc) } : {}),
        ...(proc.redundancy && proc.redundancyPairs ? { backup_pairs: proc.redundancyPairs } : {}),
        ...sayNetwork(app, proc.id, 'main'),
        ...(proc.backupUnit ? { backup_processor: { name: proc.backupUnit.name || `${procName(app, proc)} BU`, ...sayNetwork(app, proc.id, 'bu') } } : {}),
        cards: all.filter(u => !u.box).map(u => sayCard(app, u, all)),
        ...(empty.length ? { empty_slots: empty } : {}),
    };
}

const KINDS = { processor: 'processor', card: 'card', box: 'cvt' };
function sayModel(d) {
    const modes = ((d.ports || {}).modes || []).map(m => ({ ...(m.label ? { mode: m.label } : {}), ports: m.count }));
    return {
        id: d.id, name: d.name, maker: d.vendor, kind: d.kind === 'cvt' ? 'box' : d.kind,
        ...(modes.length === 1 ? { ports: modes[0].ports } : modes.length ? { modes } : {}),
        ...(d.slots ? { slots: d.slots.count } : {}),
        ...(d.trunks ? { box_outputs: d.trunks } : {}),
        ...(d.kind === 'cvt' ? { inputs: d.addInputs || d.defaultInputs || d.trunksIn || 1 } : {}),
    };
}

export const tools = {
    list_processors(args, ctx) {
        const list = args.processors ? [...new Set(args.processors.map(p => findProcessor(ctx, p)))] : processors(ctx.app);
        return { ...ctx.page(list, args, 'processors', p => sayProcessor(ctx.app, p)),
                 ...(Object.keys(ctx.app.networkShowDefaults()).length ? { network_for_all: { ...ctx.app.networkShowDefaults() } } : {}) };
    },

    find_hardware(args, ctx) {
        const app = ctx.app;
        let list = app._processorDevices().filter(d => !d.legacy);
        if (args.fits !== undefined) {
            const racks = processors(app).filter(p => !isOneUnit(p));
            const rack = racks.find(p => p.id === args.fits || procName(app, p).toLowerCase() === String(args.fits).trim().toLowerCase());
            // (a box with one output left for it reads "CVT4K-S (1 OPT)" in the picker)
            list = rack ? cardModels(app, rack) : app._cardBoxFits(findUnit(ctx, args.fits, 'card').card)
                .map(f => ({ ...f, name: (app._processorDevice(f.id) || f).name }));
        }
        if (args.kind) list = list.filter(d => d.kind === KINDS[args.kind]);
        if (args.for_this_show) list = app._devicesForPlatforms(list);
        const words = String(args.search || '').toLowerCase().split(/\s+/).filter(Boolean);
        list = list.filter(d => words.every(w => `${d.vendor} ${d.name}`.toLowerCase().includes(w)));
        return ctx.page(list, args, 'models', sayModel);
    },

    add_processors(args, ctx) {
        const app = ctx.app;
        const jobs = args.add.map(a => {
            const model = findModel(ctx, processorModels(app), a.model, 'among the processors');
            const takes = a.cards ? cardModels(app, { deviceId: model.id }) : [];
            const cards = (a.cards || []).map(c => findModel(ctx, takes, c, `for a ${model.name}`));
            const slots = (model.slots || {}).count || 0;
            if (cards.length > slots) ctx.refuse(`${model.name} has ${slots} slots, and ${cards.length} cards were sent.`);
            return { model, name: (a.name || '').trim(), cards };
        });
        const items = jobs.map(j => ({ name: j.name || j.model.name, model: j.model.name, ...(j.cards.length ? { cards: j.cards.map(c => c.name) } : {}) }));
        return {
            label: items.length === 1 ? `Add ${items[0].name}` : `Add ${items.length} processors`,
            items, refused: [],
            async apply() {
                for (const [i, j] of jobs.entries()) {
                    const had = new Set(processors(app).map(p => p.id));
                    await app._processorRequest('/api/processors', 'POST', { deviceId: j.model.id, name: j.name }, 'Add Processor');
                    await ctx.settled();
                    const made = processors(app).find(p => !had.has(p.id));
                    if (!made) ctx.refuse(`${j.model.name} was not added. Nothing was changed.`);
                    for (const [slot, card] of j.cards.entries()) {
                        await putCard(app, made.id, slot, card);
                        await ctx.settled();
                    }
                    items[i].id = made.id;
                }
            },
        };
    },

    async update_processors(args, ctx) {
        const app = ctx.app;
        if (!args.updates && !args.network_for_all) ctx.refuse('Send updates (one entry a processor) or network_for_all.');
        const wrongAddress = (v) => Object.entries(NET).forEach(([key, field]) => {
            const why = v[key] !== undefined && field !== 'note' && en(() => NetworkIp.problem(field, v[key]));
            if (why) ctx.refuse(`${key}: "${v[key]}" was sent. ${why.split('. It still')[0].replace(/\.$/, '')}.`);
        });
        const items = [], jobs = [], gone = [];
        for (const u of args.updates || []) {
            const proc = findProcessor(ctx, u.processor);
            const was = en(() => ({ name: procName(app, proc), level: levelOf(app, proc), at: processors(app).indexOf(proc) + 1 }));
            const url = `/api/processors/${proc.id}`;
            const from_to = {};
            const set = (key, a, b) => { if (String(a ?? '') !== String(b ?? '')) from_to[key] = [a ?? '', b]; };
            const job = { proc: proc.id, steps: [] };
            const send = (body, action) => job.steps.push(() => app._processorRequest(url, 'PUT', body, action));
            if (u.name !== undefined) {
                set('name', proc.name || '', u.name.trim());
                if (from_to.name) send({ name: u.name.trim() }, 'Rename Processor');
            }
            wrongAddress(u);
            const network = (values, slot, mark) => {
                const own = (slot === 'bu' ? (proc.backupUnit || {}) : proc).network || {};
                Object.entries(NET).filter(([key]) => values[key] !== undefined).forEach(([key, field]) => {
                    const before = Object.keys(from_to).length;
                    set(mark + key, own[field] || '', values[key].trim());
                    if (Object.keys(from_to).length > before) job.steps.push(() => app.setUnitNetworkField(proc.id, slot, field, values[key]));
                });
            };
            network(u, 'main', '');
            if (u.redundancy !== undefined || u.backup_pairs) {
                const marks = proc.redundancyPairMarks || [];
                const want = u.redundancy || 'on';
                const level = redundancyLevel(ctx, app, proc, want, was.name);
                if (u.backup_pairs) {
                    if (!marks.length) ctx.refuse(`${was.name} has no pairs to pick. Leave backup_pairs out.`);
                    if (want !== 'on') ctx.refuse('backup_pairs goes with redundancy on.');
                    const on = [...new Set(u.backup_pairs.map(m => m.trim().toUpperCase()))];
                    const odd = on.find(m => !marks.includes(m));
                    if (odd) ctx.refuse(`backup_pairs: "${odd}" was sent; one of ${marks.join(', ')} is allowed.`);
                    const now = proc.redundancy ? (proc.redundancyPairs || marks) : [];
                    const next = marks.filter(m => on.includes(m));
                    set('backup_pairs', now.join(', '), next.join(', '));
                    if (from_to.backup_pairs) {
                        send({ redundancy: true, redundancyPairs: next.length === marks.length ? null : next }, 'Set Redundancy Backups');
                    }
                } else if (was.level !== want || (marks.length && want === 'on' && proc.redundancyPairs)) {
                    from_to.redundancy = [was.level, want];
                    if (marks.length) send({ redundancy: want === 'on', redundancyPairs: null }, 'Set Redundancy Backups');
                    else job.steps.push(() => app._setRedundancyLevel(processors(app).find(p => p.id === proc.id), level));
                }
            }
            if (u.backup_processor !== undefined) {
                const b = u.backup_processor;
                if (b === null) {
                    if (proc.backupUnit) {
                        from_to.backup_processor = [proc.backupUnit.name || 'on', null];
                        gone.push(proc.backupUnit.name || `${was.name} BU`);
                        send({ backupUnit: null }, 'Change Backup Unit');
                    }
                } else {
                    wrongAddress(b);
                    if (!proc.backupUnit) {
                        from_to.backup_processor = [null, b.name || `${was.name} BU`];
                        send({ backupUnit: b.name ? { name: b.name.trim() } : {} }, 'Add Backup Processor');
                    } else if (b.name !== undefined) {
                        set('backup_name', proc.backupUnit.name || '', b.name.trim());
                        if (from_to.backup_name) send({ backupUnit: { name: b.name.trim() } }, 'Rename Backup Processor');
                    }
                    network(b, 'bu', 'backup_');
                }
            }
            if (u.model !== undefined && !sameModel(proc.deviceId, proc.deviceName, u.model)) {
                const { model, over } = await modelCheck(ctx, url, u.model, u.accept_over_limits);
                from_to.model = [proc.deviceName, model.name];
                if (over.length) from_to.over_limits = [null, over];
                job.steps.push(() => app._processorRequest(`${url}/model`, 'PUT', { deviceId: model.id }, 'Change Processor Model'));
            }
            if (u.position !== undefined) {
                const to = Math.min(u.position, processors(app).length);
                if (to !== was.at) {
                    from_to.position = [was.at, to];
                    job.steps.push(() => {
                        const ids = processors(app).map(p => p.id).filter(id => id !== proc.id);
                        ids.splice(to - 1, 0, proc.id);
                        return app._processorRequest('/api/processors/order', 'PUT', { ids }, 'Reorder Processors');
                    });
                }
            }
            const beach = u.beach === undefined ? null : beachChange(ctx, proc, u.beach);
            if (beach) {
                from_to.beach = beach.from_to;
                send({ beachId: beach.id }, 'Set Processor Location');
            }
            if (!Object.keys(from_to).length) continue;
            // Addresses and the order change nothing on a screen; the rest
            // can change what its ports are called, what backs them up, or
            // where its cables are pulled from.
            if (Object.keys(from_to).some(k => k !== 'position' && !(k.replace(/^backup_/, '') in NET))) {
                refuseIfLocked(ctx, heldBy(app, proc));
            }
            items.push({ id: proc.id, name: was.name, from_to });
            jobs.push(job);
        }
        if (args.network_for_all) {
            wrongAddress(args.network_for_all);
            const now = app.networkShowDefaults();
            Object.entries(args.network_for_all).filter(([k, v]) => (now[k] || '') !== v.trim()).forEach(([k, v]) => {
                items.push({ name: 'every processor', from_to: { [k]: [now[k] || '', v.trim()] } });
                jobs.push({ steps: [() => app.setShowNetworkField(k, v)] });
            });
        }
        return {
            label: items.length === 1 ? `Change ${items[0].name}` : `Change ${items.length} processors`,
            items, refused: [], ...(gone.length ? { ask: askRemove(gone) } : {}),
            async apply() {
                for (const job of jobs) {
                    for (const step of job.steps) { await step(); await ctx.settled(); }
                }
            },
        };
    },

    remove_processors(args, ctx) {
        const app = ctx.app;
        const list = [...new Set(args.processors.map(p => findProcessor(ctx, p)))];
        refuseIfLocked(ctx, list.flatMap(p => heldBy(app, p)));
        const names = list.map(p => procName(app, p));
        return {
            label: names.length === 1 ? `Remove ${names[0]}` : `Remove ${names.length} processors`,
            items: list.map((p, i) => ({ id: p.id, name: names[i], model: p.deviceName })), refused: [], ask: askRemove(names),
            async apply() {
                for (const p of list) {
                    await app._processorRequest(`/api/processors/${p.id}`, 'DELETE', undefined, 'Remove Processor');
                    await ctx.settled();
                }
            },
        };
    },
};

const sameModel = (id, name, wanted) => id === wanted || name.toLowerCase() === String(wanted).trim().toLowerCase();

// A wanted level as the gear's bar names it, where this processor has it.
function redundancyLevel(ctx, app, proc, want, name) {
    if (app._backupUnitMainId(proc)) ctx.refuse(`${name} is the backup of another processor, so it has no redundancy of its own.`);
    if (want === 'off') return 'off';
    const has = (proc.redundancyPairMarks || []).length || app._procPairingFixed(proc) ? ['on']
        : proc.form === 'chassis' ? ['card', 'port', ...(app._procMixable(proc) ? ['mixed'] : [])] : ['on', 'port'];
    if (!proc.redundancySupported) ctx.refuse(`${name} (${proc.deviceName}) has no redundancy to set.`);
    if (!has.includes(want)) ctx.refuse(`redundancy: "${want}" was sent; ${name} takes off, ${has.join(', ')}.`);
    return want === 'on' && !app._procPairingFixed(proc) ? 'unit' : want;
}

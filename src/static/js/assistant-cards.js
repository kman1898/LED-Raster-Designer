// The cards and breakout boxes (src/assistant_areas/cards.py): adding them,
// what their own gears set, and taking them out. Written as app-assistant.js
// says; the hardware is named and read through hardware-tree.js.
//
// A box that lands on a copy output is asked about by hand (Mirror or
// Backup, askCopyRole); here the call has to say it, and the same request
// goes out.
import {
    askRemove, beachChange, cardModels, en, findModel, findProcessor, findUnit, lockedOn, lockedOnUnit, modelCheck, procName, putCard,
    refuseIfLocked, units,
} from './hardware-tree.js';

const SHAPES = { another_card: '1to1', every_other_port: 'sequential', halves: 'halves', by_hand: 'manual' };
const shapeWord = (mode) => Object.keys(SHAPES).find(k => SHAPES[k] === mode) || 'off';
const cardUrl = (u) => `/api/processors/${u.proc.id}/cards/${u.card.id}`;
const boxUrl = (u) => `/api/processors/${u.proc.id}/cvts/${u.box.id}`;
const live = (app, id) => units(app).find(u => u.id === id);

// Where one more box of `model` goes on a card now, and what it takes:
// the request's body. Read off the card as it stands, box by box.
function boxBody(ctx, unit, job) {
    const app = ctx.app;
    const { card } = unit;
    if (!card.trunks) ctx.refuse(`${unit.name} (${card.deviceName}) has no output for a breakout box.`);
    const fits = app._cardBoxFits(card);
    const full = `${unit.name} has ${card.trunksFree} of ${card.trunks} outputs free`;
    if (!fits.length && !job.copy_output) ctx.refuse(`${full}, and no breakout box fits. Remove one first, or use another card.`);
    let body, landing;
    if (job.copy_output) {
        const places = app._dockCopyPlacements(card, fits);
        if (!places.length) ctx.refuse(`${unit.name} has no free copy output for a box. Leave copy_output out.`);
        const fit = findModel(ctx, places.map(p => ({ id: p.fit.id, name: (app._processorDevice(p.fit.id) || p.fit).name, p })), job.model, `for a copy output of ${unit.name}`).p;
        body = { deviceId: fit.fit.id, trunk: fit.trunk, ...(fit.inputs ? { inputs: fit.inputs } : {}) };
        landing = card.copyTrunks === 'per-box' ? app.boxCopyLanding(card, fit.inputs || fit.fit.defaultInputs || fit.fit.trunksIn || 1, fit.trunk) : null;
    } else {
        const by = fits.map(f => ({ id: f.id, name: (app._processorDevice(f.id) || f).name, f }));
        const fit = findModel(ctx, by, job.model, `that fits ${unit.name}`).f;
        body = app._boxFitBody(fit);
        landing = card.nextBoxOnCopy ? app.boxCopyLanding(card, fit.addInputs || fit.defaultInputs || fit.trunksIn || 1) : null;
    }
    if (landing && !job.copy_role) {
        ctx.refuse(`A box ${landing.pair ? 'added there brings a second one, which ' : 'there '}goes on ${landing.title}, which copies ${landing.copies}. `
            + 'Say what it does: copy_role "backup" or "mirror".');
    }
    return { ...body, ...(landing ? { copyRole: job.copy_role } : {}), ...(job.name ? { name: job.name } : {}) };
}

// The ports a box takes over from its card, which delivers them itself now:
// the ones of the outputs it goes on.
function takesOver(app, card, body) {
    const device = app._processorDevice(body.deviceId) || {};
    const takes = body.inputs || device.defaultInputs || device.trunksIn || 1;
    const at = body.trunk === undefined ? app._cardNextTrunk(card, takes) : body.trunk;
    const per = card.portsPerTrunk;
    if (at === null || !per) return [];
    return ownPorts(card).filter(n => n > at * per && n <= (at + takes) * per);
}
const ownPorts = (card) => (card.ports || []).filter(p => !p.cvtId).map(p => Number(p.number));

// Where the ports of locked screens are and what they are called: a box
// takes ports over from its card, and a locked screen's keep their place.
function lockedFaces(app) {
    const held = app.project.layers.filter(l => app._layerLocked(l));
    return new Map(((app._assignment && app._assignment.screens) || [])
        .map(s => [held.find(l => String(l.id) === s.layerId), JSON.stringify((s.ports || []).filter(p => p.cardId)
            .map(p => [p.index, p.cardId, p.port, p.label, p.returnLabel, (app._dataPortOwner(p.cardId, p.port) || {}).id]))])
        .filter(e => e[0]));
}

// A mode of a card by its name or its id.
function modeOf(ctx, unit, wanted) {
    const modes = unit.card.modes || [];
    const text = String(wanted).trim().toLowerCase();
    const hit = modes.find(m => m.id.toLowerCase() === text) || modes.find(m => String(m.label || '').toLowerCase() === text);
    if (hit && modes.length > 1) return hit;
    return ctx.refuse(modes.length > 1 ? `mode: "${wanted}" was sent; ${unit.name} takes ${modes.map(m => m.label || m.id).join(', ')}.`
        : `${unit.name} (${unit.card.deviceName}) has one mode only.`);
}

// The fields a card and a box share: what is sent, and what it was.
const NAMES = { name: 'name', port_names: 'portLabelTemplate', backup_port_names: 'returnLabelTemplate' };
function names(u, node, from_to) {
    const body = {};
    Object.entries(NAMES).filter(([k]) => u[k] !== undefined && u[k].trim() !== (node[NAMES[k]] || '')).forEach(([k, field]) => {
        from_to[k] = [node[field] || '', u[k].trim()];
        body[field] = u[k].trim();
    });
    return body;
}

const done = (jobs, what) => ({
    label: jobs.length === 1 ? `Change ${jobs[0].unit.name}` : `Change ${jobs.length} ${what}`,
    items: jobs.map(j => ({ id: j.unit.id, name: j.unit.name, from_to: j.from_to })), refused: [],
});
async function run(ctx, jobs) {
    for (const j of jobs) for (const step of j.steps) { await step(); await ctx.settled(); }
}

export const tools = {
    add_cards(args, ctx) {
        const app = ctx.app;
        const taken = new Map();
        const jobs = args.add.map(a => {
            const proc = findProcessor(ctx, a.processor);
            const name = procName(app, proc);
            if (proc.form !== 'chassis') ctx.refuse(`${name} (${proc.deviceName}) takes no cards: its ports are built in.`);
            const model = findModel(ctx, cardModels(app, proc), a.model, `for a ${proc.deviceName}`);
            const used = taken.get(proc.id) || new Set(proc.slots.filter(s => s.card).map(s => s.index));
            const slot = a.slot ? proc.slots.find(s => s.index === a.slot - 1) : proc.slots.find(s => !used.has(s.index));
            if (!slot) ctx.refuse(a.slot ? `${name} has ${proc.slots.length} slots, so there is no slot ${a.slot}.` : `${name} has no empty slot: all ${proc.slots.length} are used.`);
            if (used.has(slot.index)) ctx.refuse(`Slot ${slot.index + 1} of ${name} has a card already. Leave slot out for the next empty one, or change that card with update_cards.`);
            used.add(slot.index);
            taken.set(proc.id, used);
            return { proc: proc.id, slot: slot.index, model, name: (a.name || '').trim(), on: name };
        });
        const items = jobs.map(j => ({ processor: j.on, slot: j.slot + 1, model: j.model.name, ...(j.name ? { name: j.name } : {}) }));
        return {
            label: jobs.length === 1 ? `Add ${jobs[0].model.name} to ${jobs[0].on}` : `Add ${jobs.length} cards`,
            items, refused: [],
            async apply() {
                for (const [i, j] of jobs.entries()) {
                    await putCard(app, j.proc, j.slot, j.model, j.name);
                    await ctx.settled();
                    const made = units(app).find(u => !u.box && u.proc.id === j.proc && u.proc.slots[j.slot] && u.proc.slots[j.slot].card === u.card);
                    if (!made) ctx.refuse(`${j.model.name} was not added to ${j.on}. Nothing was changed.`);
                    items[i].id = made.id;
                    items[i].name = en(() => live(app, made.id).name);
                }
            },
        };
    },

    add_boxes(args, ctx) {
        const app = ctx.app;
        const jobs = args.add.flatMap(a => {
            const unit = findUnit(ctx, a.on, 'card');
            return Array.from({ length: a.count || 1 }, () => ({ ...a, name: (a.name || '').trim(), unit }));
        });
        // The first box of each card is held to its room now, the ones after
        // it as they come: each changes what is left.
        const seen = new Set();
        const items = jobs.map(j => {
            const { card } = j.unit;
            if (!seen.has(j.unit.id)) refuseIfLocked(ctx, lockedOn(app, card.id, takesOver(app, card, boxBody(ctx, j.unit, j))));
            seen.add(j.unit.id);
            const held = ctx.call.args.dry_run ? lockedOn(app, card.id, ownPorts(card)).map(l => l.name) : [];
            return { on: j.unit.name, model: j.model, ...(held.length ? { not_checked: `${held.join(', ')} ${held.length === 1 ? 'is' : 'are'} `
                + `locked and plugged into ${j.unit.name} itself. If a box moves one of those ports, the real call is refused.` } : {}) };
        });
        return {
            label: jobs.length === 1 ? `Add a box to ${jobs[0].unit.name}` : `Add ${jobs.length} boxes`,
            items, refused: [],
            async apply() {
                const faces = lockedFaces(app);
                for (const [i, j] of jobs.entries()) {
                    const had = new Set(units(app).map(u => u.id));
                    const body = en(() => boxBody(ctx, live(app, j.unit.id), j));
                    await app._processorRequest(`${cardUrl(j.unit)}/cvts`, 'POST', body, 'Add Breakout Box');
                    await ctx.settled();
                    const made = en(() => units(app).filter(u => !had.has(u.id)));
                    if (!made.length) ctx.refuse(`The box was not added to ${j.unit.name}. Nothing was changed.`);
                    Object.assign(items[i], { id: made[0].id, name: made[0].name, model: made[0].box.deviceName },
                        made[1] ? { backup_box: { id: made[1].id, name: made[1].name } } : {});
                }
                const now = lockedFaces(app);
                refuseIfLocked(ctx, [...faces].filter(([l, was]) => now.get(l) !== was).map(e => e[0]));
            },
        };
    },

    update_cards(args, ctx) {
        const app = ctx.app;
        const jobs = [], gone = [];
        for (const u of args.updates) {
            const unit = findUnit(ctx, u.card, 'card');
            const { proc, card } = unit;
            const from_to = {}, steps = [];
            const send = (body, action) => steps.push(() => app._processorRequest(cardUrl(unit), 'PUT', body, action));
            if (u.name !== undefined && card.fixed) {
                // a one-piece unit has one name, the processor's
                if (u.name.trim() !== (proc.name || '')) {
                    from_to.name = [proc.name || '', u.name.trim()];
                    steps.push(() => app._processorRequest(`/api/processors/${proc.id}`, 'PUT', { name: u.name.trim() }, 'Rename Processor'));
                }
            }
            const body = names(card.fixed ? { ...u, name: undefined } : u, card, from_to);
            if (Object.keys(body).length) send(body, body.name !== undefined ? 'Rename Card' : 'Edit Card Label Template');
            if (u.mode !== undefined) {
                const mode = modeOf(ctx, unit, u.mode);
                if (mode.id !== card.mode) {
                    from_to.mode = [(card.modes.find(m => m.id === card.mode) || {}).label || card.mode, mode.label || mode.id];
                    send({ mode: mode.id }, 'Change Card Mode');
                }
            }
            if (u.redundancy !== undefined || u.backup_card !== undefined) {
                const shape = card.redundancyShape;
                if (!proc.redundancy) ctx.refuse(`Redundancy is off on ${procName(app, proc)}. Turn it on first with update_processors.`);
                if (!shape || shape.forced) ctx.refuse(`The maker fixes how the ports of ${unit.name} are backed up, so there is nothing to pick.`);
                const want = u.redundancy || 'another_card';
                const backup = u.backup_card === undefined ? undefined : u.backup_card === null ? null : findUnit(ctx, u.backup_card, 'card');
                if (backup && want !== 'another_card') ctx.refuse('backup_card goes with redundancy another_card.');
                const sent = {};
                if (SHAPES[want] !== shape.mode) { from_to.redundancy = [shapeWord(shape.mode), want]; sent.redundancyMode = SHAPES[want]; }
                if (backup !== undefined && (backup ? backup.card.id : null) !== (card.backupCardId || null)) {
                    const was = card.backupCardId && live(app, card.backupCardId);
                    from_to.backup_card = [was ? was.name : null, backup ? backup.name : null];
                    sent.backupCardId = backup ? backup.card.id : null;
                    if (backup) refuseIfLocked(ctx, lockedOnUnit(app, backup));
                }
                // a card set on its own leaves the others as they are
                if (Object.keys(sent).length) send({ ...sent, ...(app._procMixable(proc) && (proc.redundancyMixed || sent.redundancyMode) ? { redundancyMixed: true } : {}) }, 'Change Card Redundancy');
            }
            if (u.boxes_in_order && card.boxOrder) {
                from_to.boxes_in_order = [false, true];
                steps.push(() => app._processorRequest(`${cardUrl(unit)}/box-order`, 'POST', {}, 'Put Boxes in List Order'));
            }
            if (u.model !== undefined) {
                if (card.fixed) ctx.refuse(`${unit.name} is a processor with no slots. Change its model with update_processors.`);
                const model = findModel(ctx, cardModels(app, proc), u.model, `for a ${proc.deviceName}`);
                if (model.id !== card.deviceId) {
                    from_to.model = [card.deviceName, model.name];
                    gone.push(unit.name);
                    const slot = proc.slots.find(s => s.card === card).index;
                    const name = u.name !== undefined ? u.name.trim() : card.name;
                    steps.push(() => putCard(app, proc.id, slot, model, name));
                }
            }
            if (!steps.length) continue;
            refuseIfLocked(ctx, lockedOnUnit(app, unit));
            jobs.push({ unit, from_to, steps });
        }
        return { ...done(jobs, 'cards'), ...(gone.length ? { ask: askRemove(gone) } : {}), apply: () => run(ctx, jobs) };
    },

    async update_boxes(args, ctx) {
        const app = ctx.app;
        const jobs = [];
        for (const u of args.updates) {
            const unit = findUnit(ctx, u.box, 'box');
            const { box } = unit;
            const from_to = {}, steps = [];
            const send = (body, action) => steps.push(() => app._processorRequest(boxUrl(unit), 'PUT', body, action));
            const body = names(u, box, from_to);
            if (Object.keys(body).length) send(body, body.name !== undefined ? 'Rename Breakout Box' : 'Edit Box Label Template');
            if (u.model !== undefined && u.model !== box.deviceId && u.model.trim().toLowerCase() !== box.deviceName.toLowerCase()) {
                const { model, over } = await modelCheck(ctx, boxUrl(unit), u.model, u.accept_over_limits);
                from_to.model = [box.deviceName, model.name];
                if (over.length) from_to.over_limits = [null, over];
                steps.push(() => app._processorRequest(`${boxUrl(unit)}/model`, 'PUT', { deviceId: model.id }, 'Change Box Model'));
            }
            if (u.inputs !== undefined && u.inputs !== box.trunksIn) {
                from_to.inputs = [box.trunksIn, u.inputs];
                steps.push(() => app._processorRequest(boxUrl(unit), 'PUT', { inputs: u.inputs,
                    ...(box.linkCapPorts ? { screens: app._assignmentScreens({ limits: true }) } : {}) }, 'Set Box Inputs'));
            }
            if (u.copy_role !== undefined && u.copy_role !== box.copyRole) {
                if (!box.copyRoleChoice) ctx.refuse(`${unit.name} is not on a copy output that takes a pick, so it has no copy_role.`);
                from_to.copy_role = [box.copyRole || null, u.copy_role];
                send({ copyRole: u.copy_role }, 'Set Box Copy');
            }
            const beach = u.beach === undefined ? null : beachChange(ctx, box, u.beach);
            if (beach) {
                from_to.beach = beach.from_to;
                send({ beachId: beach.id }, 'Set Box Beach');
            }
            if (!steps.length) continue;
            refuseIfLocked(ctx, lockedOnUnit(app, unit));
            jobs.push({ unit, from_to, steps });
        }
        return { ...done(jobs, 'boxes'), apply: () => run(ctx, jobs) };
    },

    remove_cards_and_boxes(args, ctx) {
        const app = ctx.app;
        const picked = [...new Map(args.units.map(w => findUnit(ctx, w)).map(u => [u.id, u])).values()];
        const fixed = picked.find(u => !u.box && u.card.fixed);
        if (fixed) ctx.refuse(`${fixed.name} is a processor with no slots. Remove it with remove_processors.`);
        refuseIfLocked(ctx, picked.flatMap(u => lockedOnUnit(app, u)));
        const names = picked.map(u => u.name);
        return {
            label: names.length === 1 ? `Remove ${names[0]}` : `Remove ${names.length} cards and boxes`,
            items: picked.map(u => ({ id: u.id, name: u.name, model: (u.box || u.card).deviceName })), refused: [], ask: askRemove(names),
            async apply() {
                for (const u of picked) {
                    // (a box goes with its card, and a backup box may go with its first)
                    if (!live(app, u.id)) continue;
                    if (u.box) await app._processorRequest(boxUrl(u), 'DELETE', undefined, 'Remove Breakout Box');
                    else await app._processorRequest(`/api/processors/${u.proc.id}/slots/${u.proc.slots.find(s => s.card === u.card).index}`, 'PUT', { deviceId: null }, 'Change Slot Card');
                    await ctx.settled();
                }
            },
        };
    },
};

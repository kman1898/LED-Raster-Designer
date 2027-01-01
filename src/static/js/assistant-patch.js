// What is patched to the fiber (src/assistant_areas/patch.py): links,
// outputs, barrels and Cat cables, each by the action the Fiber Plan runs
// for a hand (app-fiber-plan.js), one plan after another (fiber-tree.js).
import { fiberLinkLegs } from './fiber-strands.js';
import {
    boxesOn, count, en, fiberName, findBarrel, findBox, findFiber, findFibers, findLink, findLocation, findOutput, lengthOf, links,
    locationName, lockedOn, oneByOne, outputs, ready, refuseIfHeld, strandsOf, typedLength,
} from './fiber-tree.js';

const SIGNAL = { as_set: 'auto', duplex: 'duplex', bidi: 'bidi' };
const signalOf = (args) => SIGNAL[args.signal || 'as_set'];
const byId = (app, id) => links(app).find(l => l.id === id);
const unitWord = (app) => (app.cableUnit() === 'm' ? 'meters' : 'feet');
const range = (app, list) => app.fiberStrandRangeText(list);

// What a link is on, in words: "TAC A 1-2", "Cat6A 1", or null.
function onWords(app, l) {
    const { inp } = l;
    if (inp.copper) return en(() => app.copperLinkName(inp.copper));
    return inp.cable ? `${fiberName(app, inp.cable.id)} ${range(app, (inp.link.strands || []).map(Number))}` : null;
}
const endOf = (app, outId) => app.fiberPlanEnds().find(e => e.out === outId) || null;
const endWords = (app, outId) => { const e = endOf(app, outId); return e ? `${fiberName(app, e.cable)} ${range(app, e.strands.map(Number))}` : null; };

// Whether a link is on a fiber already, both its ends (on any leg of its
// run), and on the strand asked for.
function isOn(app, l, cable, strand) {
    const { inp } = l;
    if (!inp.cable || inp.copper || app._fpOutApart(inp) || !app._fpOutputOn(inp)) return false;
    const leg = fiberLinkLegs(inp.link, app.fiberLegIndex()).find(g => g.cable === cable.id);
    return !!leg && (strand === undefined || leg.strands.map(Number).includes(strand));
}

const label = (items, one, many) => (items.length === 1 ? one : many);

export const tools = {
    async list_fiber_links(args, ctx) {
        const app = ctx.app;
        const index = app.fiberLegIndex();
        const procs = app._processorsResolved || [];
        const one = args.processor && ctx.find(procs, args.processor, 'processor', p => app._bProcessorTitle(p));
        const list = links(app).filter(l => !one || l.b.proc.id === one.id)
            .filter(l => args.without_fiber === undefined || !l.inp.link === args.without_fiber);
        const ft = (p) => typedLength(app, p && p.ft);
        return {
            unit: unitWord(app),
            ...ctx.page(list, args, 'links', (x) => en(() => {
                const l = x.inp, box = x.b.box;
                const near = app.fiberLinkProcessorPatch(l, index), far = app.fiberLinkExtension(l);
                const cat = app._fpLinkCat(l);
                return {
                    id: x.id, name: x.name, processor: app._bProcessorTitle(x.b.proc), box: x.b.title, box_id: box.id, title: l.title,
                    ...(l.backup ? { backup: true } : {}), output: x.out ? x.out.name : null,
                    ...(cat ? {} : { signal: app._fpLinkBidi(box, l.key) ? 'bidi' : 'duplex' }),
                    ...(l.copper ? { cat: app.copperLinkName(l.copper), length: typedLength(app, l.copper.ft) } : {}),
                    ...(l.cable ? { fiber: l.cable.name || '', fiber_key: `fiber:${l.cable.id}`, type: app.fiberCableTypeText(l.cable),
                                    strands: (l.link.strands || []).map(Number), length: typedLength(app, l.cable.ft) } : {}),
                    ...(near ? { processor_patch: ft(near), processor_patch_key: `patch:processor:${x.id}` } : {}),
                    ...(far && far.mtp ? { box_patch: ft(far), box_patch_key: `patch:box:${x.id}` }
                        : far ? { fan_out: ft(far), fan_out_key: `fan_out:${x.id}` } : {}),
                    ...(!l.link ? { no_cable: true } : {}),
                };
            })),
        };
    },

    list_fiber_outputs(args, ctx) {
        const app = ctx.app;
        const all = new Map(links(app).map(l => [l.id, l]));
        const one = args.processor && ctx.find(app._processorsResolved || [], args.processor, 'processor', p => app._bProcessorTitle(p));
        const list = outputs(app).filter(o => (!one || o.proc.id === one.id) && (args.without_box === undefined || !o.link === args.without_box));
        return ctx.page(list, args, 'outputs', (o) => {
            const l = o.link && all.get(o.link), e = endOf(app, o.id);
            const leg = !e && l && l.inp.cable && !l.inp.copper && app._fpOutputOn(l.inp) ? app._fpRunFirstLeg(l.inp) : null;
            const on = e || leg;
            return { id: o.id, name: o.name, processor: o.proc.name, feeds: l ? l.name : null, feeds_id: o.link,
                     fiber: on ? fiberName(app, on.cable) : null, ...(on ? { strands: on.strands.map(Number) } : {}) };
        });
    },

    list_barrels(args, ctx) {
        const app = ctx.app;
        return ctx.page(app._fpAllBarrels(), args, 'barrels', b => ({
            id: b.id, location: locationName(app, b.beachId), from: fiberName(app, b.from), from_strands: app._fpBarrelMap(b).map(Number),
            to: b.to ? fiberName(app, b.to) : null, ...(b.to ? { to_strands: app._fpBarrelLands(b).map(Number) } : {}),
        }));
    },

    async patch_fiber(args, ctx) {
        const app = ctx.app, signal = signalOf(args);
        await ready(ctx);
        const items = [], jobs = [];
        for (const [i, p] of args.patch.entries()) {
            if ((p.link === undefined) === (p.output === undefined)) ctx.refuse(`patch[${i}]: send link or output, one of them.`);
            const cable = findFiber(ctx, p.fiber);
            if (p.strand !== undefined) strandsOf(ctx, cable, [p.strand], `patch[${i}].strand`);
            const o = p.output === undefined ? null : findOutput(ctx, p.output);
            const l = o ? (o.link ? byId(app, o.link) : null) : findLink(ctx, p.link);
            if (l && isOn(app, l, cable, p.strand) && signal === 'auto') continue;
            const t = l ? app._fpTakes(l.id, null, signal) : app._fpTakesOut(o.id, signal);
            const why = en(() => app._fpCatWhy([t], cable) || (t.b && app.fiberLinkModeRefusal(t.b.box, cable)));
            if (why) ctx.refuse(`patch[${i}]: ${why}`);
            refuseIfHeld(ctx, [...(l ? [l.b.id, ...(l.inp.cable ? boxesOn(app, l.inp.cable, l.inp.link.strands.map(Number)) : [])] : []),
                               ...(p.strand !== undefined ? boxesOn(app, cable, [p.strand]) : [])]);
            items.push({ ...(l ? { link: l.name } : { output: o.name }), from_to: [l ? onWords(app, l) : endWords(app, o.id), fiberName(app, cable.id)] });
            jobs.push({ linkId: l ? l.id : null, outId: o ? o.id : null, cable: cable.id, at: p.strand === undefined ? null : p.strand, item: items[items.length - 1] });
        }
        return {
            label: label(items, `Patch ${(items[0] || {}).link || (items[0] || {}).output} to ${items.length ? items[0].from_to[1] : ''}`, `Patch ${count(items.length, 'link')}`),
            items, refused: [],
            apply: () => oneByOne(ctx, jobs, async (j) => {
                const cable = app.getFiberCable(j.cable);
                const t = j.linkId ? app._fpTakes(j.linkId, null, signal) : app._fpTakesOut(j.outId, signal);
                const leg = app._fpFirstLeg(t);
                // (a link that is on another fiber moves as Change fiber moves
                // it: its barrels go along)
                const moves = leg && leg.cable !== cable.id && j.at === null && !app._fpIsSnake(cable) && !app._fpIsSnake(app.getFiberCable(leg.cable));
                await app._fpGesture(null, () => (moves ? app._fpChangeFiber([t], cable.id, null)
                    : j.linkId ? app._fpDropInput(j.linkId, cable, j.at, signal) : app._fpDropOutput(j.outId, cable, j.at, signal)));
                await ctx.settled();
                const now = j.linkId ? onWords(app, byId(app, j.linkId)) : endWords(app, j.outId);
                if (!now) ctx.refuse(`${j.item.link || j.item.output} did not go on ${fiberName(app, cable.id)}.`);
                j.item.from_to[1] = now;
            }),
        };
    },

    async unpatch_fiber(args, ctx) {
        const app = ctx.app;
        if (!['links', 'outputs', 'fibers', 'strands'].some(k => args[k])) ctx.refuse('Say what to unpatch: links, outputs, fibers or strands.');
        if (args.end && !args.links) ctx.refuse('end goes with links.');
        await ready(ctx);
        const items = [], jobs = [], touched = [];
        for (const l of [...new Set((args.links || []).map(r => findLink(ctx, r).id))].map(id => byId(app, id))) {
            const { inp } = l;
            if (inp.copper) ctx.refuse(`${l.name} is on a Cat cable of its own. Delete that with set_cat_cables.`);
            const e = l.out && endOf(app, l.out.id);
            if (!inp.cable && !e) continue;
            const strands = inp.cable ? inp.link.strands.map(Number) : e.strands.map(Number), cable = inp.cable ? inp.cable.id : e.cable;
            const [boxId, key] = l.id.split(':');
            const first = inp.cable ? app._fpRunFirstLeg(inp) : e;
            const end = args.end || 'run';
            if (end === 'box' && !inp.cable) continue;
            jobs.push(end === 'run' ? [{ kind: 'link', boxId, key, cable, strands }, 'run'] : end === 'box' ? [{ kind: 'link', boxId, key, cable, strands }, 'jump']
                : [{ kind: 'leg', leg: 'out', cable: (e || first).cable, strands: (e || first).strands.map(Number) }, 'jump']);
            touched.push(boxId, ...boxesOn(app, { id: cable }, strands));
            items.push({ link: l.name, from_to: [onWords(app, l) || endWords(app, l.out.id), null] });
        }
        for (const o of [...new Set((args.outputs || []).map(r => findOutput(ctx, r).id))].map(id => outputs(app).find(x => x.id === id))) {
            const e = endOf(app, o.id) || (o.link && byId(app, o.link).inp.cable ? app._fpRunFirstLeg(byId(app, o.link).inp) : null);
            if (!e) continue;
            jobs.push([{ kind: 'leg', leg: 'out', cable: e.cable, strands: e.strands.map(Number) }, 'jump']);
            touched.push(...(o.link ? [o.link.split(':')[0]] : []), ...boxesOn(app, { id: e.cable }, e.strands.map(Number)));
            items.push({ output: o.name, from_to: [`${fiberName(app, e.cable)} ${range(app, e.strands.map(Number))}`, null] });
        }
        const used = (id) => app._fpUsedStrands(app._fpState().model, app.getFiberCable(id));
        for (const c of findFibers(ctx, args.fibers || [])) {
            if (!used(c.id).size) continue;
            jobs.push([{ kind: 'cable', cable: c.id, strands: [] }, 'fiber']);
            touched.push(...boxesOn(app, c));
            items.push({ fiber: fiberName(app, c.id), strands: [...used(c.id)].map(Number).sort((a, b) => a - b) });
        }
        for (const [i, s] of (args.strands || []).entries()) {
            const c = findFiber(ctx, s.fiber);
            const list = strandsOf(ctx, c, s.strands, `strands[${i}].strands`).filter(n => used(c.id).has(n));
            if (!list.length) continue;
            jobs.push([{ kind: 'strand', cable: c.id, strands: list }, 'strand']);
            touched.push(...boxesOn(app, c, list));
            items.push({ fiber: fiberName(app, c.id), strands: list });
        }
        refuseIfHeld(ctx, touched);
        return {
            label: label(items, `Unpatch ${Object.values(items[0] || {})[0]}`, `Unpatch ${count(items.length, 'thing')}`), items, refused: [],
            apply: () => oneByOne(ctx, jobs, ([target, mode]) => app._fpUnpatch(target, mode)),
        };
    },

    async auto_patch(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const only = args.boxes ? new Set(args.boxes.map(r => findBox(ctx, r).id)) : null;
        const bare = () => app._fpUnpatched().filter(x => !only || only.has(x.b.id));
        const todo = bare().map(x => byId(app, `${x.b.id}:${x.inp.key}`));
        const held = todo.filter(l => lockedOn(app, [l.b.id]).length);
        if (held.length && (args.boxes || held.length === todo.length)) ctx.refuseLocked(lockedOn(app, held.map(l => l.b.id)));
        const list = todo.filter(l => !held.includes(l)), ids = new Set(list.map(l => l.id));
        const items = list.map(l => ({ link: l.name, output: l.out.name }));
        return {
            label: 'Auto patch', items, refused: held.map(l => ({ link: l.name, why: `${lockedOn(app, [l.b.id]).map(s => s.name).join(', ')} locked` })),
            async apply() {
                await ready(ctx);
                await app._fpGesture('Auto Patch', () => app._fpAutoPatchNow(bare().filter(x => ids.has(`${x.b.id}:${x.inp.key}`)), { mode: signalOf(args) }));
                await ctx.settled();
                list.forEach((l, i) => { items[i].on = onWords(app, byId(app, l.id)); });
            },
        };
    },

    async set_auto_patch(args, ctx) {
        const app = ctx.app;
        await app._fpSaveSettings({ autoPatch: { on: args.on, ...(args.signal ? { mode: signalOf(args) } : {}) } });
        app._fpSyncToolbar();
        const now = app.fiberPlanSettings().autoPatch;
        return { on: now.on, signal: Object.keys(SIGNAL).find(k => SIGNAL[k] === now.mode) };
    },

    async set_duplex_or_bidi(args, ctx) {
        const app = ctx.app, want = args.signal === 'bidi';
        if (!args.links === !args.boxes) ctx.refuse('Send links or boxes, one of them.');
        await ready(ctx);
        const boxes = args.boxes ? new Set(args.boxes.map(r => findBox(ctx, r).id)) : null;
        const all = links(app);
        const list = (boxes ? all.filter(l => boxes.has(l.b.id)) : [...new Set(args.links.map(r => findLink(ctx, r).id))].map(id => all.find(l => l.id === id)))
            .filter(l => !(boxes && app._fpLinkCat(l.inp)) && app._fpLinkBidi(l.b.box, l.inp.key) !== want);
        const not = list.find(l => app._fpLinkCat(l.inp) || (want && !l.b.box.bidiAllowed));
        if (not) ctx.refuse(app._fpLinkCat(not.inp) ? `${not.name} is on Cat, which is neither Duplex nor BiDi.` : `${not.b.title} (${not.b.box.deviceName}) has no BiDi.`);
        refuseIfHeld(ctx, list.map(l => l.b.id));
        return {
            label: label(list, `Set ${(list[0] || {}).name} ${want ? 'BiDi' : 'Duplex'}`, `Set ${count(list.length, 'link')} ${want ? 'BiDi' : 'Duplex'}`),
            items: list.map(l => ({ link: l.name, from_to: want ? ['duplex', 'bidi'] : ['bidi', 'duplex'] })), refused: [],
            async apply() {
                await ready(ctx);
                if (boxes) await app._fpSetFiberMode([...boxes].map(id => app._fpState().model.byBox.get(id)), want);
                else await oneByOne(ctx, list, l => app._fpSetLinkMode(l.id, want));
            },
        };
    },

    async set_fan_outs(args, ctx) {
        const app = ctx.app;
        const list = [...new Set(args.links.map(r => findLink(ctx, r).id))].map(id => byId(app, id));
        const bad = list.find(l => l.inp.copper || !l.inp.cable || l.inp.cable.kind !== 'tac');
        if (bad) {
            ctx.refuse(!bad.inp.cable ? `${bad.name} is on no fiber yet.` : bad.inp.cable.kind === 'mtp'
                ? `${bad.name} is on an MTP, which has an MTP breakout there. Its connector is box_breakout of update_fibers, its patch cable a length in set_cable_lengths.`
                : `${bad.name} is on ${fiberName(app, bad.inp.cable.id)}, which takes no fan-out.`);
        }
        const body = args.kind === null ? null : {
            ...(args.kind ? { kind: args.kind } : {}), ...(args.length !== undefined ? { ft: lengthOf(ctx, 'length', args.length) } : {}),
            ...(args.trunk_end !== undefined ? { trunkEnd: args.trunk_end } : {}), ...(args.box_end !== undefined ? { boxEnd: args.box_end } : {}) };
        if (body && !Object.keys(body).length) ctx.refuse('Say what to set: kind, length, trunk_end or box_end.');
        const said = (l) => { const x = app.fiberLinkExtension(l.inp); return x ? en(() => app.fiberExtensionText(x, l.inp.cable)) : null; };
        const todo = list.filter(l => body || said(l));
        refuseIfHeld(ctx, todo.map(l => l.b.id));
        const items = todo.map(l => ({ link: l.name, from_to: [said(l), body ? args.kind || 'changed' : null] }));
        return {
            label: label(items, `Set the fan-out of ${(items[0] || {}).link}`, `Set ${count(items.length, 'fan-out')}`), items, refused: [],
            async apply() {
                await oneByOne(ctx, todo, l => app.setFiberExtension(app.fiberBoxById(l.b.id), l.inp.key, body, 'Set Fan-out'));
                todo.forEach((l, i) => { items[i].from_to[1] = said(byId(app, l.id)); });
            },
        };
    },

    async set_cat_cables(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const items = [], jobs = [], gone = [];
        for (const [i, u] of args.updates.entries()) {
            const l = findLink(ctx, u.link), now = l.inp.copper;
            if (!l.b.box.copperLinks) ctx.refuse(`updates[${i}]: ${l.b.title} takes fiber only on its links.`);
            if (u.cat === null) {
                if (!now) continue;
                gone.push(onWords(app, l));
                items.push({ link: l.name, from_to: [onWords(app, l), null] });
                jobs.push({ l, gone: true });
                continue;
            }
            const copper = u.cat || (now && now.copper);
            if (!copper) ctx.refuse(`updates[${i}].cat: ${l.name} is on no Cat cable yet. Say which: Cat6A, Cat6 or Cat5e.`);
            const body = { copper, ft: u.length !== undefined ? lengthOf(ctx, `updates[${i}].length`, u.length) : now ? typedLength(app, now.ft) : null,
                           ...(u.name !== undefined ? { name: u.name.trim() } : {}) };
            if (now && now.copper === copper && typedLength(app, now.ft) === body.ft && (body.name === undefined || body.name === (now.name || ''))) continue;
            items.push({ link: l.name, from_to: [onWords(app, l), `${body.name || copper}${body.ft === null ? '' : `, ${body.ft} ${unitWord(app)}`}`] });
            jobs.push({ l, body, now: !!now });
        }
        refuseIfHeld(ctx, jobs.map(j => j.l.b.id));
        return {
            label: label(items, `Set the Cat cable of ${(items[0] || {}).link}`, `Set ${count(items.length, 'Cat cable')}`), items, refused: [],
            ...(gone.length ? { ask: { kind: 'delete', message: `Delete ${gone.slice(0, 6).join(', ')}${gone.length > 6 ? ` and ${gone.length - 6} more` : ''}?` } } : {}),
            apply: () => oneByOne(ctx, jobs, async ({ l, body, now, gone: del }) => {
                if (del) await app._fpDeleteCat(l.id);
                else if (now) await app.setFiberLink(app.fiberBoxById(l.b.id), l.inp.key, body, 'Edit Cat Cable');
                else await app._fpGesture('Set Cat Cable', () => app._fpPutCat([l.id], body));
            }),
        };
    },

    async add_barrels(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const jobs = [], items = [], touched = [];
        for (const [i, a] of args.add.entries()) {
            const from = findFiber(ctx, a.from), to = a.to === undefined ? null : findFiber(ctx, a.to), where = `add[${i}]`;
            const snake = [from, to].find(c => c && app.fiberCableIsSnake(c));
            if (snake) ctx.refuse(`${where}: ${fiberName(app, snake.id)} is a Cat snake. A barrel joins fiber.`);
            if (from === to) ctx.refuse(`${where}: a barrel joins two different fibers.`);
            if (a.to_strand !== undefined && !to) ctx.refuse(`${where}.to_strand goes with to.`);
            const land = to && a.to_strand !== undefined ? strandsOf(ctx, to, [a.to_strand], `${where}.to_strand`)[0] : null;
            const taken = new Set(app._fpAllBarrels().filter(b => b.from === from.id).flatMap(b => app._fpBarrelMap(b).map(Number)));
            let strands = a.strands ? strandsOf(ctx, from, a.strands, `${where}.strands`) : null;
            if (!strands && to) strands = app._fpPositions(from).filter(n => !taken.has(n)).slice(0, app._fpPositions(to).filter(n => n >= (land || 1)).length);
            if (!strands) strands = [...new Set(app.fiberPlanEnds().filter(e => e.cable === from.id).flatMap(e => e.strands.map(Number)))].filter(n => !taken.has(n)).sort((x, y) => x - y);
            if (!strands.length) ctx.refuse(to ? `${where}: every strand of ${fiberName(app, from.id)} is at a barrel already.` : `${where}.strands: say which strands of ${fiberName(app, from.id)} end there.`);
            const clash = strands.find(n => taken.has(n));
            if (clash !== undefined) ctx.refuse(`${where}.strands: strand ${clash} of ${fiberName(app, from.id)} is at a barrel already.`);
            touched.push(...boxesOn(app, from, strands), ...(to ? boxesOn(app, to) : []));
            const beachId = findLocation(ctx, a.location);
            items.push({ from: fiberName(app, from.id), from_strands: strands, to: to ? fiberName(app, to.id) : null, location: locationName(app, beachId) });
            jobs.push({ from: from.id, to: to ? to.id : null, beachId, strands, land });
        }
        refuseIfHeld(ctx, touched);
        return {
            label: label(items, `Add a barrel on ${(items[0] || {}).from}`, `Add ${count(items.length, 'barrel')}`), items, refused: [],
            apply: () => oneByOne(ctx, jobs, (j, i) => app._fpGesture('Add Barrel', async () => {
                const ids = app._fpBarrelIds();
                let n = ids.size + 1;
                while (ids.has(`bar${n}`)) n++;
                const bar = { id: `bar${n}`, from: j.from, to: j.to, beachId: j.beachId, fromStrands: j.strands, ...(j.land > 1 ? { toStart: j.land } : {}) };
                if (await app._fpSaveBarrels([...app.fiberPlanBarrels(), bar], 'Add Barrel') === false) return;
                items[i].id = bar.id;
                if (!j.to) return;
                // the links on the next fiber are on this one too now, and the
                // outputs on this one go on to their boxes
                await app._fpFinish(app._fpOutsInto(bar));
                await app._fpOutputsFollow(links(app).filter(l => l.inp.cable && l.inp.cable.id === j.to && !l.inp.copper && l.out).map(l => l.id));
            })),
        };
    },

    async update_barrels(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const items = [], jobs = [], touched = [];
        for (const [i, u] of args.updates.entries()) {
            const b = findBarrel(ctx, u.barrel), from_to = {}, job = { id: b.id };
            if (u.location !== undefined) {
                const at = findLocation(ctx, u.location);
                if (at !== (b.beachId || null)) { from_to.location = [locationName(app, b.beachId), locationName(app, at)]; job.at = at; }
            }
            if (u.to !== undefined) {
                const to = findFiber(ctx, u.to);
                if (b.to) ctx.refuse(`updates[${i}].to: ${b.id} goes on to ${fiberName(app, b.to)} already. Remove it and add another.`);
                job.to = to.id;
                job.land = u.to_strand === undefined ? null : strandsOf(ctx, to, [u.to_strand], `updates[${i}].to_strand`)[0];
                from_to.to = [null, fiberName(app, to.id)];
                touched.push(...app._fpOutsInto(b).flatMap(o => app._fpBoxesOfOut(o)), ...boxesOn(app, to));
            } else if (u.to_strand !== undefined) ctx.refuse(`updates[${i}].to_strand goes with to.`);
            if (!Object.keys(from_to).length) continue;
            touched.push(...boxesOn(app, { id: b.from }, app._fpBarrelMap(b)));
            items.push({ id: b.id, from_to });
            jobs.push(job);
        }
        refuseIfHeld(ctx, touched);
        return {
            label: `Change ${count(items.length, 'barrel')}`, items, refused: [],
            apply: () => oneByOne(ctx, jobs, j => app._fpGesture('Edit Barrel', async () => {
                if (j.at !== undefined) await app._fpPlace('barrel', j.id, j.at);
                if (j.to) await app._fpCloseBarrel(j.id, j.to, 0, j.land);
            })),
        };
    },

    async remove_barrels(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const list = [...new Set(args.barrels.map(r => findBarrel(ctx, r)))], gone = new Set(list.map(b => b.id));
        refuseIfHeld(ctx, app._fpBoxesOfBarrels(app._fpAllBarrels(), app._fpAllBarrels().filter(b => !gone.has(b.id))));
        return {
            label: `Remove ${count(list.length, 'barrel')}`, items: list.map(b => ({ id: b.id, location: locationName(app, b.beachId), from: fiberName(app, b.from), to: b.to ? fiberName(app, b.to) : null })), refused: [],
            async apply() {
                await ready(ctx);
                await app._fpGesture(null, () => app._fpSaveBarrels(app.fiberPlanBarrels().filter(b => !gone.has(b.id)), 'Remove Barrel', app._fpOpenBarrels().filter(b => !gone.has(b.id))));
            },
        };
    },
};

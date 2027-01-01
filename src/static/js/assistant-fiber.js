// The fiber cables (src/assistant_areas/fiber.py). Written as
// app-assistant.js says; fibers, strands and locks are read through
// fiber-tree.js.
import { fiberBadStrands, fiberGoodFree, fiberLinkLegs } from './fiber-strands.js';
import {
    boxesOn, count, en, fiberName, findFiber, findFibers, lengthOf, links, locationName, oneByOne, outputs, ready, refuseIfHeld,
    strandsOf, typedLength,
} from './fiber-tree.js';

const KIND = { tac: 'TAC', mtp: 'MTP', 'opticalcon-duo': 'opticalCON DUO', 'opticalcon-quad': 'opticalCON QUAD', 'cat-snake': 'Cat snake' };
const COUNTED = ['tac', 'mtp', 'cat-snake'];
const LANES = (app, c) => app._fpPositions(c);

// What a fiber has in hand on each strand: Map strand -> [words], off every
// link, output, signal and barrel on it.
function onStrands(app, cable) {
    const on = new Map();
    const put = (strands, run, words) => strands.forEach(n => {
        if (!on.has(n)) on.set(n, new Map());
        if (!on.get(n).has(run)) on.get(n).set(run, words);
    });
    const index = app.fiberLegIndex();
    const all = links(app);
    for (const l of all) {
        if (!l.inp.cable || l.inp.copper) continue;
        for (const leg of fiberLinkLegs(l.inp.link, index)) if (leg.cable === cable.id) put(leg.strands.map(Number), l.id, l.name);
    }
    const outs = new Map(outputs(app).map(o => [o.id, o]));
    for (const e of app.fiberPlanEnds()) {
        const o = outs.get(e.out);
        if (e.cable === cable.id && o) put(e.strands.map(Number), o.link || o.id, o.name);
    }
    for (const s of app.project.fiberSignals || []) {
        for (const leg of s.legs || []) if (leg.cable === cable.id) put((leg.strands || []).map(Number), `signal:${s.id}`, s.name || 'a signal');
    }
    for (const b of app._fpAllBarrels()) {
        const at = locationName(app, b.beachId);
        const mine = b.from === cable.id ? app._fpBarrelMap(b) : b.to === cable.id ? app._fpBarrelLands(b) : [];
        for (const n of mine.map(Number)) if (!on.has(n)) put([n], `barrel:${b.id}`, `a barrel${at ? ` at ${at}` : ''}, nothing patched through it`);
    }
    return on;
}

function sayFiber(app, c, full) {
    const snake = app.fiberCableIsSnake(c);
    const on = onStrands(app, c);
    const bad = fiberBadStrands(c).map(Number);
    return en(() => ({
        id: c.id, name: c.name || '', type: c.kind, strands: LANES(app, c).length,
        ...(snake ? { cat: c.copper } : {}),
        ...(c.kind === 'tac' ? { ends: c.connector || '' } : {}),
        ...(c.kind === 'mtp' ? { polarity: app.fiberMtpPolarity(c), processor_breakout: app.fiberMtpBreakoutTo(c, 'processor'), box_breakout: app.fiberMtpBreakoutTo(c, 'box') } : {}),
        ...(c.labels === 'numbers' ? { labels: 'numbers' } : {}),
        length: typedLength(app, c.ft),
        ...(app.fiberCableMode(c) ? { mode: app.fiberCableMode(c) } : {}),
        free: fiberGoodFree(c, on).length, ...(bad.length ? { bad } : {}),
        ...(app._fpRouteName(c.id) ? { route: app._fpRouteName(c.id) } : {}),
        ...(full ? { on_strands: [...on.keys()].sort((a, b) => a - b).map(n => ({
            strand: n, label: app.fiberStrandName(n, c), carries: [...on.get(n).values()], ...(bad.includes(n) ? { bad: true } : {}) })) } : {}),
    }));
}

// ---- what can be wrong -----------------------------------------------------------

function problems(app) {
    const out = [];
    const all = links(app);
    for (const l of all) {
        const { b, inp } = l;
        if (!inp.link && inp.from) out.push({ kind: 'unpatched', link: l.id, message: `${l.name} has no cable. ${l.out.name} feeds it.` });
        if (inp.copper) {
            const over = app.copperOverText(inp.copper);
            if (over) out.push({ kind: 'too_long', link: l.id, message: `The Cat cable of ${l.name}: ${over}.` });
        }
        if (!inp.cable || inp.copper || app.fiberCableIsSnake(inp.cable)) continue;
        const on = (inp.link.strands || []).map(Number), want = app._fpLinkBidi(b.box, inp.key) ? 1 : 2;
        if (on.length < want) out.push({ kind: 'half_pair', link: l.id, fiber: inp.cable.id, message: `${l.name} is Duplex and has one strand, ${on[0]} of ${fiberName(app, inp.cable.id)}.` });
    }
    for (const x of app._fpApart()) out.push({ kind: 'ends_apart', link: x.linkId, fiber: x.cable.id, message: app._fpApartWhy(x) });
    for (const c of app.getFiberCables()) {
        const bad = new Set(fiberBadStrands(c).map(Number));
        const two = new Map(), hurt = new Map();
        const note = (map, key, n) => map.set(key, [...(map.get(key) || []), n]);
        for (const [n, runs] of onStrands(app, c)) {
            const who = [...runs.values()].join(' and ');
            if (runs.size > 1) note(two, who, n);
            if (bad.has(n)) note(hurt, who, n);
        }
        const at = (list) => `${app._fpLane(c)}${list.length === 1 ? '' : 's'} ${app.fiberStrandRangeText(list)}`;
        for (const [who, list] of two) out.push({ kind: 'doubled_strand', fiber: c.id, strands: list, message: `${who} are both on ${at(list)} of ${fiberName(app, c.id)}.` });
        for (const [who, list] of hurt) out.push({ kind: 'bad_strand', fiber: c.id, strands: list, message: `${who} is on bad ${at(list)} of ${fiberName(app, c.id)}.` });
        const over = app.fiberCableOverText(c);
        if (over) out.push({ kind: 'too_long', fiber: c.id, message: `${fiberName(app, c.id)}: ${over}.` });
    }
    for (const b of app._fpOpenBarrels()) {
        out.push({ kind: 'open_barrel', barrel: b.id, fiber: b.from, message: `Strands ${app.fiberStrandRangeText(app._fpBarrelMap(b))} of ${fiberName(app, b.from)} end at ${locationName(app, b.beachId) || 'a barrel'}, and nothing goes on from there.` });
    }
    return out;
}

// ---- adding and changing -----------------------------------------------------------

// What a new fiber's fields ask for, refused where its type has no such thing.
function bodyOf(ctx, a, kind, where) {
    const only = { ends: ['tac'], plugs: ['tac'], polarity: ['mtp'], processor_breakout: ['mtp'], box_breakout: ['mtp'], cat: ['cat-snake'],
                   labels: ['tac', 'mtp', 'opticalcon-duo', 'opticalcon-quad'], strand_names: ['tac', 'mtp', 'opticalcon-duo', 'opticalcon-quad'], strands: COUNTED };
    const odd = Object.keys(only).find(k => a[k] !== undefined && !only[k].includes(kind));
    if (odd) ctx.refuse(`${where}.${odd}: ${/^[aeiou]/.test(KIND[kind]) ? 'an' : 'a'} ${KIND[kind]} has none to set.`);
    const body = {};
    if (a.strands !== undefined) body.strands = a.strands;
    if (a.ends !== undefined) body.connector = a.ends;
    if (a.plugs !== undefined) body.duplex = a.plugs === 'duplex';
    if (a.polarity !== undefined) body.polarity = a.polarity;
    if (a.labels !== undefined) body.labels = a.labels;
    if (a.cat !== undefined) body.copper = a.cat;
    if (a.length !== undefined) body.ft = lengthOf(ctx, `${where}.length`, a.length);
    if (a.name !== undefined) body.name = a.name.trim();
    return body;
}

// What a fiber holds now under the names of update_fibers.
const nowOf = (app, c) => ({ name: c.name || '', type: c.kind, strands: LANES(app, c).length, length: typedLength(app, c.ft), ends: c.connector || '',
                             polarity: c.polarity || 'A', labels: c.labels === 'numbers' ? 'numbers' : 'colors', cat: c.copper || '',
                             plugs: c.duplex ? 'duplex' : 'single', processor_breakout: app.fiberMtpBreakoutTo(c, 'processor'), box_breakout: app.fiberMtpBreakoutTo(c, 'box') });

const made = (app, had) => app.getFiberCables().filter(c => !had.has(c.id));
const ids = (app) => new Set(app.getFiberCables().map(c => c.id));

export const tools = {
    list_fibers(args, ctx) {
        const list = args.fibers ? findFibers(ctx, args.fibers) : ctx.app.getFiberCables();
        return { unit: ctx.app.cableUnit() === 'm' ? 'meters' : 'feet', ...ctx.page(list, args, 'fibers', c => sayFiber(ctx.app, c, args.with_strands)) };
    },

    async check_fiber(args, ctx) {
        await ready(ctx);
        return ctx.page(en(() => problems(ctx.app)), args, 'problems');
    },

    add_fibers(args, ctx) {
        const app = ctx.app;
        const jobs = args.add.map((a, i) => {
            if (COUNTED.includes(a.type) && a.strands === undefined) ctx.refuse(`add[${i}].strands: say how many ${a.type === 'cat-snake' ? 'channels' : 'strands'} the ${KIND[a.type]} has.`);
            return { kind: a.type, ...(a.type === 'tac' ? { connector: 'LC duplex' } : a.type === 'cat-snake' ? { copper: 'Cat6A' } : {}), ...bodyOf(ctx, a, a.type, `add[${i}]`) };
        });
        const items = jobs.map(j => ({ name: j.name || '(the next name)', type: j.kind, ...(j.strands ? { strands: j.strands } : {}) }));
        return {
            label: items.length === 1 ? `Add ${jobs[0].name || KIND[jobs[0].kind]}` : `Add ${count(items.length, 'fiber')}`, items, refused: [],
            async apply() {
                await ready(ctx);
                await app._fpGesture('Add Fibers', async () => {
                    for (const [i, body] of jobs.entries()) {
                        const c = await app._fpNewFiber(body, 'Add Fiber');
                        if (!c) return;
                        Object.assign(items[i], { id: c.id, name: c.name || '' });
                    }
                });
            },
        };
    },

    async update_fibers(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const items = [], jobs = [];
        for (const [i, u] of args.updates.entries()) {
            const c = findFiber(ctx, u.fiber), now = nowOf(app, c), where = `updates[${i}]`;
            const kind = u.type || c.kind;
            if (u.type && app.fiberCableIsSnake(c)) ctx.refuse(`${where}.type: ${fiberName(app, c.id)} is a Cat snake, and never becomes a fiber.`);
            const sent = bodyOf(ctx, u, kind, where);
            const body = {}, from_to = {};
            const field = { connector: 'ends', duplex: 'plugs', copper: 'cat', ft: 'length' };
            for (const [k, v] of Object.entries(sent)) {
                const f = field[k] || k, was = now[f], is = k === 'duplex' ? u.plugs : v;
                if (kind === c.kind && was === is) continue;
                body[k] = v;
                from_to[f] = [was, is];
            }
            if (kind !== c.kind) {
                if (COUNTED.includes(kind) && !body.strands) body.strands = LANES(app, c).length;
                body.kind = kind;
                if (kind === 'tac' && !body.connector) body.connector = 'LC duplex';
                from_to.type = [c.kind, kind];
            }
            for (const [f, end] of [['processor_breakout', 'processor'], ['box_breakout', 'box']]) {
                if (u[f] === undefined || (kind === c.kind && now[f] === u[f])) continue;
                body.breakouts = { ...(body.breakouts || {}), [end]: u[f] };
                from_to[f] = [now[f], u[f]];
            }
            const names = (u.strand_names || []).filter(s => String((c.strandNames || {})[s.strand] || '') !== s.name.trim());
            if (names.length) from_to.strand_names = [null, names.length];
            if (!Object.keys(from_to).length) continue;
            refuseIfHeld(ctx, boxesOn(app, c));
            items.push({ id: c.id, name: c.name || '', from_to });
            jobs.push({ id: c.id, body, names });
        }
        return {
            label: items.length === 1 ? `Change ${items[0].name || 'a fiber'}` : `Change ${count(items.length, 'fiber')}`, items, refused: [],
            apply: () => oneByOne(ctx, jobs, async (j) => {
                // (what an MTP breakout becomes is asked of a fiber that is an MTP by then)
                const { breakouts, ...rest } = j.body;
                if (Object.keys(rest).length) await app.setFiberCable(j.id, rest, null);
                if (breakouts) await app.setFiberCable(j.id, { breakouts }, null);
                for (const s of j.names) await app.setFiberCable(j.id, { strandName: { strand: s.strand, name: s.name.trim() } }, null);
                app.saveState('Edit Fiber Cable');
            }),
        };
    },

    duplicate_fibers(args, ctx) {
        const app = ctx.app;
        const list = findFibers(ctx, args.fibers);
        const from = list.flatMap(c => Array.from({ length: args.copies || 1 }, () => app._fpCopySource(c.id).find(s => s.id === c.id)));
        const items = from.map(s => ({ copy_of: fiberName(app, s.id) }));
        return {
            label: items.length === 1 ? `Duplicate ${items[0].copy_of}` : `Duplicate ${count(items.length, 'fiber')}`, items, refused: [],
            async apply() {
                await ready(ctx);
                const had = ids(app);
                await app._fpCopies(from, 'Duplicate Fiber');
                made(app, had).forEach((c, i) => Object.assign(items[i], { id: c.id, name: c.name || '' }));
            },
        };
    },

    async delete_fibers(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const list = findFibers(ctx, args.fibers);
        refuseIfHeld(ctx, list.flatMap(c => boxesOn(app, c)));
        const names = list.map(c => fiberName(app, c.id));
        const on = list.reduce((n, c) => n + new Set([...onStrands(app, c).values()].flatMap(m => [...m.keys()])).size, 0);
        return {
            label: names.length === 1 ? `Delete ${names[0]}` : `Delete ${count(names.length, 'fiber')}`,
            items: list.map((c, i) => ({ id: c.id, name: names[i] })), refused: [],
            ask: { kind: 'delete', message: `Delete ${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}?${on ? ` ${count(on, 'link')} on ${names.length === 1 ? 'it' : 'them'} will be unpatched.` : ''}` },
            apply: async () => { await ready(ctx); await app._fpDeleteCables(list.map(c => c.id)); },
        };
    },

    async mark_strands(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const c = findFiber(ctx, args.fiber);
        if (app.fiberCableIsSnake(c)) ctx.refuse(`${fiberName(app, c.id)} is a Cat snake. Only strands of fiber are marked.`);
        const bad = new Set(fiberBadStrands(c).map(Number));
        const list = strandsOf(ctx, c, args.strands).filter(n => bad.has(n) !== args.bad);
        if (list.length) refuseIfHeld(ctx, boxesOn(app, c, list));
        return {
            label: `Mark ${count(list.length, 'strand')} of ${fiberName(app, c.id)} ${args.bad ? 'bad' : 'good'}`,
            items: list.map(n => ({ fiber: fiberName(app, c.id), strand: n, from_to: { bad: [!args.bad, args.bad] } })), refused: [],
            apply: () => oneByOne(ctx, list, n => app.markStrand(c.id, n, args.bad)),
        };
    },

    async swap_strands(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const c = findFiber(ctx, args.fiber);
        if (app.fiberCableIsSnake(c)) ctx.refuse(`${fiberName(app, c.id)} is a Cat snake. Use patch_fiber to move a link to another channel.`);
        const from = strandsOf(ctx, c, args.from, 'from'), to = strandsOf(ctx, c, args.to, 'to');
        if (from.length !== to.length) ctx.refuse(`to: ${to.length} sent for ${from.length} in from. Send as many.`);
        refuseIfHeld(ctx, boxesOn(app, c, [...from, ...to]));
        const said = (l) => app.fiberStrandRangeText(l);
        return {
            label: `Swap strands on ${fiberName(app, c.id)}`, items: [{ fiber: fiberName(app, c.id), from_to: [said(from), said(to)] }], refused: [],
            async apply() { await ready(ctx); await app.swapStrands(c.id, from, to); },
        };
    },
};

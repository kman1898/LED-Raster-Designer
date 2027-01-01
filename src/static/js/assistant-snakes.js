// The data snakes (src/assistant_areas/snakes.py). Written as
// app-assistant.js says; the ports are named through hardware-tree.js, and
// every change is the tray's own (snakePorts, addPortsToSnake, setSnake,
// combineSnakes, loosenPorts).
import { findPort, findUnit, refuseIfLocked, theirs } from './hardware-tree.js';

const findSnake = (ctx, wanted) => ctx.find(ctx.app.getShowSnakes(), wanted, 'snake');
const key = (m) => `${m.kind}:${m.id}:${m.socket}`;

// { on, ports } entries as the app's snake members.
const membersOf = (ctx, list) => [...new Map(list.flatMap(q => {
    const unit = findUnit(ctx, q.on);
    return q.ports.map(w => ctx.app.snakeMember(unit.owner, findPort(ctx, unit, w).number));
}).map(m => [key(m), m])).values()];

// Members as unit by unit port numbers.
function sayMembers(app, members) {
    const by = new Map();
    members.forEach(m => {
        const at = app._dataCableOwner(m.kind, m.id);
        if (!at) return;
        const on = app.dataOwnerTitle(at);
        by.set(on, [...(by.get(on) || []), app.dataSocketLocal(at, m.socket)]);
    });
    return [...by].map(([on, ports]) => ({ on, ports: ports.sort((a, b) => a - b) }));
}

function connectorOf(ctx, wanted) {
    const text = wanted.trim().toLowerCase();
    if (!text) return null;
    const all = ctx.app.getDataCableConnectors();
    const hit = all.find(c => c.id === text || c.name.toLowerCase() === text);
    return hit ? hit.id : ctx.refuse(`connector: "${wanted}" was sent; one of ${all.map(c => c.name).join(', ')} is allowed.`);
}
const wordOf = (app, id) => (id ? app.dataCableConnectorName(id) : '');
const refuseHeld = (ctx, members) => refuseIfLocked(ctx, ctx.app._snakeMembersLockedBy(members));

export const tools = {
    list_snakes(args, ctx) {
        const app = ctx.app;
        return { unit: app.cableUnit() === 'm' ? 'meters' : 'feet', ...ctx.page(app.getShowSnakes(), args, 'snakes', s => ({
            id: s.id, name: s.name, size: (s.members || []).length, ports: sayMembers(app, s.members || []),
            ...(s.connector ? { connector: wordOf(app, s.connector) } : {}), length: app.parseCableLength(s.ft),
        })) };
    },

    make_snakes(args, ctx) {
        const app = ctx.app;
        const seen = new Set();
        const jobs = args.snakes.map(s => {
            const members = membersOf(ctx, s.ports);
            const twice = members.find(m => seen.has(key(m)));
            if (twice) ctx.refuse(`${sayMembers(app, [twice]).map(x => `${x.on} port ${x.ports[0]}`)[0]} is in two of these snakes. A port rides one.`);
            members.forEach(m => seen.add(key(m)));
            const into = s.add_to === undefined ? null : findSnake(ctx, s.add_to);
            if (into && (s.name !== undefined || s.connector !== undefined)) ctx.refuse('name and connector are for a new snake. Change one that is there with update_snakes.');
            // a port leaves the snake it was on, so that one changes too
            refuseHeld(ctx, [...members, ...(into ? into.members : [])]);
            const fresh = into ? members.filter(m => !into.members.some(x => key(x) === key(m))) : members;
            return { members: fresh, into: into && into.id, name: (s.name || '').trim(),
                     connector: s.connector === undefined ? undefined : connectorOf(ctx, s.connector),
                     item: { ...(into ? { id: into.id, name: into.name } : { name: (s.name || '').trim() || 'the next letter' }), added: sayMembers(app, fresh) } };
        }).filter(j => j.members.length);
        return {
            label: jobs.length === 1 && jobs[0].into ? `Add to snake ${jobs[0].item.name}` : jobs.length === 1 ? 'Make a snake' : `Make ${jobs.length} snakes`,
            items: jobs.map(j => j.item), refused: [],
            async apply() {
                for (const j of jobs) {
                    const id = j.into ? (await app.addPortsToSnake(j.members, j.into) && j.into) : await app.snakePorts(j.members);
                    await ctx.settled();
                    if (!id || !app.getShowSnake(id)) ctx.refuse('The snake was not made. Nothing was changed.');
                    const patch = { ...(j.name ? { name: j.name } : {}), ...(j.connector !== undefined ? { connector: j.connector } : {}) };
                    if (Object.keys(patch).length) {
                        await app.setSnake(id, patch, 'Rename Snake');
                        await ctx.settled();
                    }
                    j.item.id = id;
                    j.item.name = app.getShowSnake(id).name;
                }
            },
        };
    },

    update_snakes(args, ctx) {
        const app = ctx.app;
        const jobs = [];
        args.updates.forEach(u => {
            const s = findSnake(ctx, u.snake);
            const from_to = {}, patch = {};
            if (u.name !== undefined && u.name.trim() !== s.name) { from_to.name = [s.name, u.name.trim()]; patch.name = u.name.trim(); }
            if (u.connector !== undefined) {
                const next = connectorOf(ctx, u.connector);
                if (next !== (s.connector || null)) { from_to.connector = [wordOf(app, s.connector), wordOf(app, next)]; patch.connector = next; }
            }
            const into = u.combine_into === undefined ? null : findSnake(ctx, u.combine_into);
            if (into === s) ctx.refuse(`${s.name} cannot go on itself.`);
            if (into) from_to.combined_into = [null, into.name];
            if (!Object.keys(from_to).length) return;
            refuseHeld(ctx, [...s.members, ...(into ? into.members : [])]);
            jobs.push({ id: s.id, patch, into: into && into.id, item: { id: s.id, name: s.name, from_to } });
        });
        return {
            label: jobs.length === 1 ? `Change snake ${jobs[0].item.name}` : `Change ${jobs.length} snakes`,
            items: jobs.map(j => j.item), refused: [],
            async apply() {
                for (const j of jobs) {
                    if (Object.keys(j.patch).length) { await app.setSnake(j.id, j.patch, 'Rename Snake'); await ctx.settled(); }
                    if (j.into) { await app.combineSnakes(j.id, j.into); await ctx.settled(); }
                }
            },
        };
    },

    unsnake(args, ctx) {
        const app = ctx.app;
        if (!args.snakes && !args.ports) ctx.refuse('Say which: snakes (whole ones) or ports.');
        const whole = [...new Set((args.snakes || []).map(s => findSnake(ctx, s)))];
        const members = (args.ports ? membersOf(ctx, args.ports) : []).filter(m => {
            const snake = app.dataPortSnake(app._dataCableOwner(m.kind, m.id), m.socket);
            return snake && !whole.includes(snake);
        });
        refuseHeld(ctx, [...whole.flatMap(s => s.members), ...members]);
        const items = [...whole.map(s => ({ id: s.id, name: s.name, ports: sayMembers(app, s.members) })),
                       ...sayMembers(app, members).map(x => ({ on: x.on, ports: [x] }))];
        const names = whole.map(s => s.name);
        return {
            label: whole.length === 1 && !members.length ? `Unsnake ${names[0]}` : 'Unsnake ports',
            items, refused: [],
            ...(names.length ? { ask: { kind: 'delete', message: theirs(() => _t('Take apart {names}? The ports stay plugged in, each with its own home run.', { names: _tList(names) })) } } : {}),
            async apply() {
                for (const s of whole) { await app.loosenPorts(null, s.id); await ctx.settled(); }
                if (members.length) { await app.loosenPorts(members); await ctx.settled(); }
            },
        };
    },
};

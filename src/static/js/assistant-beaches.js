// Beaches (src/assistant_areas/beaches.py): the places gear is pulled to.
// Written as app-assistant.js says.
import { count, pick } from './app-assistant-hand.js';

const beach = (ctx, wanted) => ctx.find(ctx.app.getBeaches(), wanted, 'beach');

export const tools = {
    list_beaches(args, ctx) {
        const on = (id) => ctx.allScreens.filter(l => (l.beachId || null) === id).map(l => l.name);
        const none = ctx.allScreens.filter(l => !ctx.app.beachById(l.beachId)).map(l => l.name);
        return { beaches: ctx.app.getBeaches().map(b => ({ ...ctx.ref(b), screens: on(b.id) })), screens_on_no_beach: none };
    },

    set_beaches(args, ctx) {
        const app = ctx.app;
        if (!args.add && !args.rename && !args.remove && !args.order) ctx.refuse('Say what to do: add, rename, remove or order.');
        const taken = (name) => app.getBeaches().find(b => b.name.toLowerCase() === name.toLowerCase());
        const gone = (args.remove || []).map(b => beach(ctx, b));
        const add = [...new Set((args.add || []).map(n => n.trim()))].filter(n => n && !taken(n));
        const rename = (args.rename || []).map(r => ({ of: beach(ctx, r.beach), name: r.name.trim() })).filter(r => r.of.name !== r.name);
        const held = ctx.allScreens.filter(l => l.locked && gone.some(b => b.id === l.beachId));
        if (held.length) ctx.refuseLocked(held);
        const items = [...rename.map(r => ({ id: r.of.id, name: [r.of.name, r.name] })), ...add.map(name => ({ name, added: true })),
                       ...gone.map(b => ({ ...ctx.ref(b), removed: true }))];
        // The names as they will be, for the order.
        const then = app.getBeaches().filter(b => !gone.includes(b)).map(b => ({ id: b.id, name: (rename.find(r => r.of === b) || b).name }))
            .concat(add.map(name => ({ id: `new ${name}`, name })));
        let order = null;
        if (args.order) {
            order = [...new Set(args.order.map(b => ctx.find(then, b, 'beach').name))];
            const left = then.filter(b => !order.includes(b.name));
            if (left.length) ctx.refuse(`order: name every beach. ${left.map(b => b.name).join(', ')} ${left.length === 1 ? 'is' : 'are'} missing.`);
            if (order.join('\n') !== then.map(b => b.name).join('\n')) items.push({ order });
        }
        return {
            label: items.length === 1 && add.length ? `Add the beach ${add[0]}` : 'Change the beaches', items, refused: [],
            async apply() {
                for (const r of rename) { await app.renameBeach(r.of.id, r.name); await ctx.settled(); }
                for (const name of add) {
                    const made = await app.createBeach(name);
                    await ctx.settled();
                    if (!made) ctx.refuse(`The app did not add ${name}.`);
                    items.find(i => i.added && i.name === name).id = made.id;
                }
                for (const b of gone) {
                    await app.removeBeach(b.id);
                    await ctx.settled();
                    if (app.beachById(b.id)) ctx.refuse(`The app did not remove ${b.name}.`);
                }
                const ids = order && order.map(name => taken(name).id);
                if (ids && ids.join() !== app.getBeaches().map(b => b.id).join()) { await app.reorderBeaches(ids); await ctx.settled(); }
            },
        };
    },

    put_screens_on_beach(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const to = args.beach === null ? null : beach(ctx, args.beach);
        const nameOf = (id) => (app.beachById(id) || { name: null }).name;
        const todo = list.filter(l => nameOf(l.beachId) !== (to && to.name));
        const items = todo.map(l => ({ ...ctx.ref(l), beach: [nameOf(l.beachId), to && to.name] }));
        return {
            label: to ? `Put ${count(items)} on ${to.name}` : `Take ${count(items)} off the beach`, items, refused,
            async apply() {
                pick(ctx, todo);
                app.putSelectionOnBeach(to && to.id);
                await ctx.settled();
                const ids = items.map(i => i.id);
                const off = ctx.allScreens.find(l => ids.includes(l.id) && (l.beachId || null) !== (to ? to.id : null));
                if (off) ctx.refuse(`The app did not move ${off.name}.`);
            },
        };
    },
};

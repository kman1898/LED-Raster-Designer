// Where the screens are (src/assistant_areas/arrange.py): moving, lining up,
// turning, their order, hidden or shown, and the canvas they are on. Written
// as app-assistant.js says.
import { around, boxOf, count, field, pick, settingsPlan } from './app-assistant-hand.js';
import { tools as screenTools } from './assistant-screens.js';

const TURN = {
    turn: field('screen-rotation', l => Number(l.rotation) || 0),
    labels_turn: field('screen-rotate-labels', l => !!l.rotateLabels),
    width_and_height_turn: field('screen-rotate-xy', l => !!l.rotateXY),
    show_turn: {
        get: l => (l.showRotation === null || l.showRotation === undefined ? 'same' : Number(l.showRotation)),
        set: (ctx, v) => ctx.app.setShowRotation(v === 'same' ? null : v),
    },
};

// The list as the person sees it, top first.
const shown = (ctx) => ctx.layers.map(l => l.id).reverse();

export const tools = {
    arrange_screens(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const show = args.layout === 'show_look';
        if (!args.move && !args.align && !args.space) ctx.refuse('Say what to do: move, align or space.');
        if (args.gap !== undefined && !args.space) ctx.refuse('gap needs space: "across" or "down".');
        // a group is one block
        const blocks = [];
        list.forEach(l => {
            const members = l.group_id ? app.groupMembersOf(l) : [];
            const of = members.length > 1 ? members : [l];
            if (!blocks.some(b => b.of.includes(l))) blocks.push({ of, ...around(of.map(m => boxOf(m, show))) });
        });
        const from = blocks.map(b => ({ x: b.x, y: b.y }));
        if (args.move) blocks.forEach(b => { b.x += args.move.x || 0; b.y += args.move.y || 0; });
        if (args.align) {
            const all = around(blocks);
            const within = (b) => {
                if (args.to !== 'canvas') return all;
                const l = b.of[0];
                const c = (app.project.canvases || []).find(k => k.id === ((show && l.show_canvas_id) || l.canvas_id));
                if (!c) ctx.refuse(`${l.name} is on no canvas.`);
                return { x: 0, y: 0, width: (show && c.show_raster_width) || c.raster_width, height: (show && c.show_raster_height) || c.raster_height };
            };
            blocks.forEach(b => {
                const w = within(b);
                if (args.align === 'left') b.x = w.x;
                if (args.align === 'right') b.x = w.x + w.width - b.width;
                if (args.align === 'top') b.y = w.y;
                if (args.align === 'bottom') b.y = w.y + w.height - b.height;
                if (args.align === 'center' || args.align === 'both') b.x = Math.round(w.x + (w.width - b.width) / 2);
                if (args.align === 'middle' || args.align === 'both') b.y = Math.round(w.y + (w.height - b.height) / 2);
            });
        }
        if (args.space) {
            const [at, size] = args.space === 'across' ? ['x', 'width'] : ['y', 'height'];
            const row = blocks.slice().sort((a, b) => a[at] - b[at]);
            const free = around(row)[size] - row.reduce((n, b) => n + b[size], 0);
            const gap = args.gap !== undefined ? args.gap : row.length > 1 ? free / (row.length - 1) : 0;
            let next = row[0][at];
            row.forEach(b => { b[at] = args.gap !== undefined ? next : Math.round(next); next += b[size] + gap; });
        }
        const [x, y] = show ? ['show_x', 'show_y'] : ['x', 'y'];
        const moves = blocks.map((b, i) => ({ b, was: from[i] })).filter(({ b, was }) => b.x !== was.x || b.y !== was.y);
        const items = moves.map(({ b, was }) => ({ ...ctx.ref(b.of[0]), ...(b.of.length > 1 ? { with: b.of.slice(1).map(l => l.name) } : {}),
            from_to: { ...(b.x !== was.x ? { [x]: [was.x, b.x] } : {}), ...(b.y !== was.y ? { [y]: [was.y, b.y] } : {}) } }));
        return {
            label: `${args.space ? 'Space out' : args.align ? 'Line up' : 'Move'} ${count(moves.flatMap(m => m.b.of.map(l => ctx.ref(l))))}`, items, refused,
            count: moves.reduce((n, m) => n + m.b.of.length, 0),
            async apply() {
                const updates = items.map(i => ({ screen: i.id, ...Object.fromEntries(Object.entries(i.from_to).map(([k, v]) => [k, v[1]])) }));
                await screenTools.update_screens({ updates }, ctx).apply();
            },
        };
    },

    turn_screens(args, ctx) {
        const { list, refused } = ctx.editable(args);
        return settingsPlan(ctx, { layers: list, refused, set: args.set, table: TURN, label: n => `Turn ${n}` });
    },

    order_screens(args, ctx) {
        const app = ctx.app;
        const { list } = ctx.editable({ screens: args.screens });
        const near = args.place === 'above' || args.place === 'below';
        if (near !== (args.beside !== undefined)) ctx.refuse(near ? 'beside: say which screen they go next to.' : 'beside goes with place above or below.');
        const moved = list.map(l => l.id);
        const beside = near ? ctx.screen(args.beside) : null;
        if (beside && moved.includes(beside.id)) ctx.refuse(`${beside.name} cannot go next to itself.`);
        const was = shown(ctx);
        const rest = was.filter(id => !moved.includes(id));
        const at = args.place === 'top' ? 0 : args.place === 'bottom' ? rest.length
            : rest.indexOf(beside.id) + (args.place === 'below' ? 1 : 0);
        const want = app.normalizeGroupBlocks([...rest.slice(0, at), ...moved, ...rest.slice(at)]);
        const same = want.every((id, i) => id === was[i]);
        return {
            label: `Order ${count(list.map(l => ctx.ref(l)))}`, refused: [],
            items: same ? [] : list.map(l => ({ ...ctx.ref(l), place: [was.indexOf(l.id) + 1, want.indexOf(l.id) + 1] })),
            async apply() {
                app.applyDisplayOrder(want, 'Reorder Layers');
                await ctx.settled();
                if (shown(ctx).some((id, i) => id !== want[i])) ctx.refuse('The app did not take that order.');
            },
        };
    },

    set_screens_visible(args, ctx) {
        const { list, refused } = ctx.editable(args);
        const todo = list.filter(l => (l.visible !== false) !== args.visible);
        const items = todo.map(l => ({ ...ctx.ref(l), visible: args.visible }));
        return {
            label: `${args.visible ? 'Show' : 'Hide'} ${count(items)}`, items, refused,
            async apply() {
                for (const i of items) {
                    ctx.app.toggleLayerVisibility(i.id);
                    await ctx.settled();
                }
            },
        };
    },

    move_screens_to_canvas(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const show = args.layout === 'show_look';
        const to = ctx.find(app.project.canvases || [], args.canvas, 'canvas');
        const on = (l) => (show && l.show_canvas_id) || l.canvas_id;
        const nameOf = (id) => ((app.project.canvases || []).find(c => c.id === id) || {}).name || id;
        const todo = list.filter(l => on(l) !== to.id);
        const plan = app._canvasMovePlan(todo.map(l => l.id), to.id, { show });
        if (plan.locked.length) ctx.refuseLocked(plan.locked);
        const items = todo.map(l => ({ ...ctx.ref(l), [show ? 'show_canvas' : 'canvas']: [nameOf(on(l)), to.name] }));
        return {
            label: `Move ${count(items)} to ${to.name}`, items, refused,
            async apply() {
                const was = app.project.active_canvas_id;
                const ids = items.map(i => i.id);
                pick(ctx, todo);
                if (show) await app.moveLayersShowCanvas(ids, to.id);
                else await app.moveLayersCrossCanvas(ids, to.id, 'move');
                await ctx.settled();
                const off = ctx.allScreens.find(l => ids.includes(l.id) && on(l) !== to.id);
                if (off) ctx.refuse(`The app did not move ${off.name}.`);
                if (app.project.active_canvas_id !== was) await app.setActiveCanvas(was);
                await ctx.settled();
            },
        };
    },
};

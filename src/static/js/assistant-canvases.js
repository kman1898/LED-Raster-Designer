// The canvases (src/assistant_areas/canvases.py): the list, adding, size and
// place, order, a copy, deleting. Written as app-assistant.js says.
import { count, forPerson, inView, same } from './app-assistant-hand.js';

const canvases = (ctx) => (ctx.app.project.canvases || []);
const canvas = (ctx, wanted) => ctx.find(canvases(ctx), wanted, 'canvas');

// A setting's key on the canvas. The Show Look size of 0 is the other one's.
const KEYS = {
    name: 'name', color: 'color', visible: 'visible', width: 'raster_width', height: 'raster_height',
    show_width: 'show_raster_width', show_height: 'show_raster_height', x: 'workspace_x', y: 'workspace_y',
    show_x: 'show_workspace_x', show_y: 'show_workspace_y', data_seen_from: 'data_flow_perspective', power_seen_from: 'power_perspective',
};
const get = (c, k) => {
    if (k === 'visible') return c.visible !== false;
    if (k === 'show_width' || k === 'show_height') return Number(c[KEYS[k]]) || Number(c[KEYS[k.slice(5)]]) || 0;
    if (k === 'show_x' || k === 'show_y') return Number(c[KEYS[k]] ?? c[KEYS[k.slice(5)]]) || 0;
    if (k === 'data_seen_from' || k === 'power_seen_from') return c[KEYS[k]] || 'front';
    return ['name', 'color'].includes(k) ? c[KEYS[k]] || '' : Number(c[KEYS[k]]) || 0;
};

// Work the app does on the active canvas, done on this one. What is active
// does not change: the work reads it at once, and it is back before any
// other code runs.
function on(ctx, c, work) {
    const p = ctx.app.project;
    const was = p.active_canvas_id;
    p.active_canvas_id = c.id;
    try { return work(); } finally { p.active_canvas_id = was; }
}
const fits = (ctx, c, view) => on(ctx, c, () => inView(view, () => ctx.app._matchScreensSize()));

function colorOk(ctx, value, where) {
    if (value !== undefined && !/^#[0-9a-f]{6}$/i.test(value)) ctx.refuse(`${where}: "${value}" was sent; a color like #33AAFF is allowed.`);
}

async function put(ctx, c, values) {
    const app = ctx.app;
    const size = {}, show = {}, rest = {};
    Object.entries(values).forEach(([k, v]) => {
        if (k === 'width' || k === 'height') size[k] = v;
        else if (k === 'show_width' || k === 'show_height') show[k.slice(5)] = v;
        else rest[KEYS[k]] = v;
    });
    const now = () => canvases(ctx).find(x => x.id === c.id);
    if (Object.keys(size).length) await on(ctx, c, () => app._writeToolbarRasterSize(size, false));
    if (Object.keys(show).length) await on(ctx, now(), () => app._writeToolbarRasterSize(show, true));
    if (Object.keys(rest).length) await app.updateCanvas(c.id, rest);
    await ctx.settled();
    for (const [k, v] of Object.entries(values)) {
        if (!same(get(now(), k), v)) ctx.refuse(`${now().name}: the app kept ${k} at ${get(now(), k)}, not ${v}.`);
    }
    app.syncRasterFromProject();
}

export const tools = {
    list_canvases(args, ctx) {
        const p = ctx.app.project;
        return { canvases: canvases(ctx).map(c => {
            const fit = fits(ctx, c, 'pixel-map');
            return {
                ...ctx.ref(c), ...(c.id === p.active_canvas_id ? { active: true } : {}), ...(c.visible === false ? { hidden: true } : {}),
                width: get(c, 'width'), height: get(c, 'height'), show_width: get(c, 'show_width'), show_height: get(c, 'show_height'),
                fits: fit ? { width: fit.width, height: fit.height } : null,
                color: get(c, 'color'), x: get(c, 'x'), y: get(c, 'y'), show_x: get(c, 'show_x'), show_y: get(c, 'show_y'),
                data_seen_from: get(c, 'data_seen_from'), power_seen_from: get(c, 'power_seen_from'),
                screens: ctx.allScreens.filter(l => l.canvas_id === c.id).length,
            };
        }) };
    },

    add_canvases(args, ctx) {
        const app = ctx.app;
        args.canvases.forEach((c, i) => colorOk(ctx, c.color, `canvases[${i}].color`));
        const items = args.canvases.map(c => ({ ...c }));
        return {
            label: items.length === 1 ? `Add canvas${items[0].name ? ` ${items[0].name}` : ''}` : `Add ${items.length} canvases`,
            items, refused: [],
            async apply() {
                for (let i = 0; i < args.canvases.length; i++) {
                    const had = new Set(canvases(ctx).map(c => c.id));
                    await app.addCanvas();
                    await ctx.settled();
                    const made = canvases(ctx).find(c => !had.has(c.id));
                    if (!made) ctx.refuse('The app did not add the canvas.');
                    if (Object.keys(args.canvases[i]).length) await put(ctx, made, args.canvases[i]);
                    const c = canvases(ctx).find(x => x.id === made.id);
                    Object.assign(items[i], { ...ctx.ref(c), width: get(c, 'width'), height: get(c, 'height') });
                }
            },
        };
    },

    update_canvases(args, ctx) {
        const jobs = args.updates.map(({ canvas: wanted, fit_screens: fit, ...values }, i) => {
            const c = canvas(ctx, wanted);
            colorOk(ctx, values.color, `updates[${i}].color`);
            if (fit) {
                if (['width', 'height', 'show_width', 'show_height'].some(k => k in values)) {
                    ctx.refuse(`updates[${i}]: fit_screens finds the size itself. Send it, or a width and height.`);
                }
                const size = fits(ctx, c, fit === 'show_look' ? 'show-look' : 'pixel-map');
                if (!size) ctx.refuse(`${c.name} has no shown screens to fit. Put screens on it first.`);
                if (size.width < 1 || size.height < 1) ctx.refuse(`The shown screens of ${c.name} all sit above or left of 0,0. Move them first.`);
                Object.assign(values, fit === 'show_look' ? { show_width: size.width, show_height: size.height }
                    : { width: size.width, height: size.height });
            }
            const change = Object.fromEntries(Object.entries(values).filter(([k, v]) => !same(get(c, k), v)));
            return { c, change };
        });
        const items = jobs.filter(j => Object.keys(j.change).length).map(({ c, change }) => ({
            ...ctx.ref(c), from_to: Object.fromEntries(Object.entries(change).map(([k, v]) => [k, [get(c, k), v]])) }));
        return {
            label: `Change ${count(items, 'canvas', 'canvases')}`, items, refused: [],
            async apply() {
                for (const { c, change } of jobs) if (Object.keys(change).length) await put(ctx, c, change);
            },
        };
    },

    order_canvases(args, ctx) {
        const want = args.canvases.map(w => canvas(ctx, w));
        const now = canvases(ctx);
        const left = now.filter(c => !want.includes(c));
        if (left.length || want.length !== now.length) {
            ctx.refuse(`canvases: name every canvas once. ${left.length ? `Missing: ${left.map(c => c.name).join(', ')}.` : 'One is named twice.'}`);
        }
        const moved = want.some((c, i) => c !== now[i]);
        return {
            label: 'Order the canvases', items: moved ? want.map(c => ctx.ref(c)) : [], refused: [],
            async apply() {
                for (let i = 1; i < want.length; i++) await ctx.app.reorderCanvasBeforeTarget(want[i].id, want[i - 1].id, true);
                await ctx.settled();
                if (canvases(ctx).some((c, i) => c.id !== want[i].id)) ctx.refuse('The app did not take that order.');
            },
        };
    },

    duplicate_canvas(args, ctx) {
        const c = canvas(ctx, args.canvas);
        const item = { copy_of: ctx.ref(c), screens: ctx.allScreens.filter(l => l.canvas_id === c.id).length };
        return {
            label: `Duplicate canvas ${c.name}`, items: [item], refused: [],
            async apply() {
                const had = new Set(canvases(ctx).map(x => x.id));
                const layers = new Set(ctx.layers.map(l => l.id));
                await ctx.app.duplicateCanvas(c.id);
                await ctx.settled();
                const made = canvases(ctx).find(x => !had.has(x.id));
                if (!made) ctx.refuse('The app did not copy the canvas.');
                if (args.name && args.name !== made.name) await put(ctx, made, { name: args.name });
                Object.assign(item, ctx.ref(canvases(ctx).find(x => x.id === made.id)),
                    { made: ctx.layers.filter(l => !layers.has(l.id)).map(l => ctx.ref(l)) });
            },
        };
    },

    delete_canvases(args, ctx) {
        const app = ctx.app;
        const list = [...new Set(args.canvases.map(w => canvas(ctx, w)))];
        const going = ctx.layers.filter(l => list.some(c => c.id === l.canvas_id));
        const held = going.filter(l => app._layerLocked(l));
        if (held.length) ctx.refuseLocked(held);
        if (list.length >= canvases(ctx).length) ctx.refuse('A show keeps at least one canvas. Leave one out.');
        return {
            label: `Delete ${count(list, 'canvas', 'canvases')}`, refused: [],
            items: list.map(c => ({ ...ctx.ref(c), screens: going.filter(l => l.canvas_id === c.id).map(l => l.name) })),
            ask: { kind: 'delete', message: forPerson(() => list.map(c => app._deleteCanvasConfirmText(c)).join('\n')) },
            async apply() {
                for (const c of list) {
                    await app.deleteCanvas(c.id);
                    await ctx.settled();
                    if (canvases(ctx).some(x => x.id === c.id)) ctx.refuse(`The app did not delete ${c.name}.`);
                }
            },
        };
    },

    async set_active_canvas(args, ctx) {
        const c = canvas(ctx, args.canvas);
        await ctx.app.setActiveCanvas(c.id);
        await ctx.settled();
        return { active: ctx.ref(c) };
    },
};

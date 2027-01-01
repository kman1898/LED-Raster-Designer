// Text and picture layers (src/assistant_areas/layers.py). Written as
// app-assistant.js says.
import { colorOk, count, field, forPerson, inView, pick, settingsPlan, type } from './app-assistant-hand.js';

const kind = (l) => l.type || 'screen';
const WORD = { text: 'text layer', image: 'picture' };
const TABS = { pixel_map: ['pixel-map', 'PixelMap'], cabinet_id: ['cabinet-id', 'CabinetId'], show_look: ['show-look', 'ShowLook'],
               data: ['data-flow', 'DataFlow'], power: ['power', 'Power'] };
const LIVE = ['input', 'change'];                       // a field that follows the typing
const on = (k, otherwise = false) => (l) => (l[k] === undefined || l[k] === null ? otherwise : !!l[k]);
const size = (k, otherwise) => (l) => Number(l[k] ?? otherwise);
const color = (id, k, otherwise) => field(id, l => String(l[k] || otherwise).toUpperCase());
const button = (id, k) => ({ get: on(k), set: () => document.getElementById(id).click() });

const spot = (id, axis, show) => field(id, l => {
    const o = window.canvasRenderer.getLayerFootprintOffset(l, show ? 'show' : undefined);
    const own = show ? l[`showOffset${axis.toUpperCase()}`] : undefined;
    return Math.round((Number(own ?? l[`offset_${axis}`]) || 0) + o[`d${axis}`]);
});
const SET = {
    name: {
        get: l => l.name || '',
        set(ctx, v, layers) {
            layers.forEach(l => { ctx.screenless(l).name = v; ctx.app._putLayer(l.id, { name: v }); });
            ctx.app.saveState('Rename Layer');
            ctx.app.renderLayers();
        },
    },
    canvas: {
        get: l => l.canvas_id,
        async set(ctx, v, layers) {
            const was = ctx.app.project.active_canvas_id;
            await ctx.app.moveLayersCrossCanvas(layers.map(l => l.id), v, 'move');
            await ctx.settled();
            if (ctx.app.project.active_canvas_id !== was) await ctx.app.setActiveCanvas(was);
        },
    },
    x: spot('offset-x', 'x'), y: spot('offset-y', 'y'), show_x: spot('show-offset-x', 'x', true), show_y: spot('show-offset-y', 'y', true),
    rotation: { get: l => Number(l.layerAngle) || 0, set: (ctx, v) => ctx.app._applyLayerTurn(v, true) },
    visible: {
        get: l => l.visible !== false,
        async set(ctx, v, layers) {
            for (const { id } of layers) {
                if ((ctx.layers.find(l => l.id === id).visible !== false) !== v) ctx.app.toggleLayerVisibility(id);
                await ctx.settled();
            }
        },
    },
    order: {
        get: l => (window.app.project.layers.indexOf(l) === window.app.project.layers.length - 1 ? 'front' : window.app.project.layers.indexOf(l) === 0 ? 'back' : 'between'),
        set(ctx, v, layers) {
            const ids = layers.map(l => l.id);
            const rest = ctx.layers.map(l => l.id).reverse().filter(id => !ids.includes(id));
            ctx.app.applyDisplayOrder(ctx.app.normalizeGroupBlocks(v === 'front' ? [...ids, ...rest] : [...rest, ...ids]), 'Reorder Layers');
        },
    },
};

// The words of one tab. Empty: the shared ones again.
const wordsOn = (tab) => {
    const [view, name] = TABS[tab];
    return {
        get: l => (l[`textContentOverride${name}`] ? l[`textContent${name}`] || '' : ''),
        set: (ctx, v) => inView(view, () => {
            type(ctx, 'text-layer-content-override', !!v);
            if (v) type(ctx, 'text-layer-content', v, LIVE);
        }),
    };
};
const TEXT = {
    text: {
        get: l => l.textContent || '',
        set(ctx, v, layers) {
            // the box writes to the tab in view, so to one that shares
            const tab = Object.values(TABS).find(([, name]) => !layers.some(l => l[`textContentOverride${name}`]));
            if (!tab) ctx.refuse('Every tab has words of its own. Send text_on, with an empty text for a tab that should share again.');
            inView(tab[0], () => type(ctx, 'text-layer-content', v, LIVE));
        },
    },
    ...Object.fromEntries(Object.keys(TABS).map(t => [`text_on.${t}`, wordsOn(t)])),
    font_size: field('text-layer-font-size', size('fontSize', 24), LIVE),
    font_color: color('text-layer-font-color-hex', 'fontColor', '#FFFFFF'),
    bold: button('text-layer-bold', 'fontBold'), italic: button('text-layer-italic', 'fontItalic'), underline: button('text-layer-underline', 'fontUnderline'),
    align: field('text-layer-align', l => l.textAlign || 'left'),
    width: field('text-layer-width', size('textWidth', 400), LIVE), height: field('text-layer-height', size('textHeight', 100), LIVE),
    padding: field('text-layer-padding', size('textPadding', 12), LIVE),
    background: color('text-layer-bg-color-hex', 'bgColor', '#000000'),
    background_opacity: { get: l => Math.round(Number(l.bgOpacity ?? 0.7) * 100), set: (ctx, v) => type(ctx, 'text-layer-bg-opacity', v / 100, LIVE) },
    border: field('text-layer-show-border', on('showBorder', true)),
    'adds.canvas_size': field('text-layer-show-raster-size', on('showRasterSize')),
    'adds.show_name': field('text-layer-show-project-name', on('showProjectName')),
    'adds.date': field('text-layer-show-date', on('showDate')),
    'adds.primary_ports': field('text-layer-show-primary-ports', on('showPrimaryPorts')),
    'adds.backup_ports': field('text-layer-show-backup-ports', on('showBackupPorts')),
    'adds.circuits': field('text-layer-show-circuits', on('showCircuits')),
    'adds.single_phase': field('text-layer-show-single-phase', on('showSinglePhase')),
    'adds.three_phase': field('text-layer-show-three-phase', on('showThreePhase')),
    adds_count: field('text-layer-dynamic-info-scope', l => l.dynamicInfoScope || 'project'),
    'shows_on.pixel_map': field('text-layer-show-pixel-map', on('showOnPixelMap', true)),
    'shows_on.cabinet_id': field('text-layer-show-cabinet-id', on('showOnCabinetId', true)),
    'shows_on.show_look': field('text-layer-show-show-look', on('showOnShowLook', true)),
    'shows_on.data': field('text-layer-show-data-flow', on('showOnDataFlow', true)),
    'shows_on.power': field('text-layer-show-power', on('showOnPower', true)),
};
const PICTURE = {
    scale: {
        get: l => Math.round((Number(l.imageScale) || 1) * 100),
        async set(ctx, v, layers) {                     // the field sets one picture
            for (const { id } of layers) { pick(ctx, [ctx.layers.find(l => l.id === id)]); type(ctx, 'image-scale', v, LIVE); await ctx.settled(); }
            pick(ctx, layers.map(({ id }) => ctx.layers.find(l => l.id === id)));
        },
    },
    opacity: field('image-opacity-range', size('imageOpacity', 100), LIVE),
    shadow: field('image-shadow-enabled', on('imageShadowEnabled')),
    shadow_color: color('image-shadow-color-hex', 'imageShadowColor', '#000000'),
    shadow_opacity: field('image-shadow-opacity', size('imageShadowOpacity', 75)),
    shadow_angle: field('image-shadow-angle', size('imageShadowAngle', 120)),
    shadow_distance: field('image-shadow-distance', size('imageShadowDistance', 10)),
    shadow_spread: field('image-shadow-spread', size('imageShadowSpread', 0)),
    shadow_size: field('image-shadow-size', size('imageShadowSize', 10)),
};
// In the order they are set: a place is the corner of the box as it is
// turned, so its size and its turn come first.
const { name: NAME, canvas: CANVAS, rotation: ROTATION, ...PLACE } = SET;
const ALL = { name: NAME, canvas: CANVAS, ...TEXT, ...PICTURE, rotation: ROTATION, ...PLACE };

// { adds: { date: true } } as { 'adds.date': true }.
const flat = (o = {}) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object'
    ? Object.entries(v).map(([n, x]) => [`${k}.${n}`, x]) : [[k, v]])));
// ... and the other way, for an answer.
function grouped(table, l) {
    const out = {};
    Object.entries(table).forEach(([k, s]) => {
        const [a, b] = k.split('.');
        const v = s.get(l);
        if (!b) out[a] = v;
        else if (v !== '') (out[a] = out[a] || {})[b] = v;
    });
    return out;
}

const others = (ctx) => ctx.layers.filter(l => kind(l) !== 'screen');
function editable(ctx, wanted) {
    const list = [...new Set(wanted.map(w => ctx.find(others(ctx), w, 'text or picture layer')))];
    const held = list.filter(l => ctx.app._layerLocked(l));
    if (held.length) ctx.refuseLocked(held);
    return list;
}
function checked(ctx, set) {
    Object.entries(set).forEach(([k, v]) => { if (/color$|^background$/.test(k)) colorOk(ctx, v, k); });
    if (set.canvas !== undefined) set.canvas = ctx.find(ctx.app.project.canvases || [], set.canvas, 'canvas').id;
    return set;
}
// The picture on show as the person left it: adding and copying fit the view.
async function still(work) {
    const r = window.canvasRenderer;
    const { zoom, panX, panY } = r;
    try { return await work(); } finally { Object.assign(r, { zoom, panX, panY }); r.render(); }
}
// The layer an action of the app adds, when its answer is in.
async function made(ctx, work) {
    const had = new Set(ctx.layers.map(l => l.id));
    await work();
    for (let i = 0; i < 200; i++) {
        await ctx.settled();
        const l = ctx.layers.find(x => !had.has(x.id));
        if (l) return l;
        await new Promise(r => setTimeout(r, 20));
    }
    return ctx.refuse('The app did not add it.');
}
const plan = (ctx, layers, set, label) => {
    ctx.screenless = (l) => ctx.layers.find(x => x.id === l.id);
    return settingsPlan(ctx, { layers, set, table: ALL, label, thing: 'layer' });
};

export const tools = {
    list_layers(args, ctx) {
        const nameOf = (id) => ((ctx.app.project.canvases || []).find(c => c.id === id) || {}).name || id;
        return ctx.page(others(ctx), args, 'layers', l => ({
            ...ctx.ref(l), kind: kind(l) === 'text' ? 'text' : 'picture', ...grouped(SET, l), canvas: nameOf(l.canvas_id),
            ...(l.locked ? { locked: true } : {}),
            ...(kind(l) === 'text' ? grouped(TEXT, l) : { own_size: [l.imageWidth, l.imageHeight], ...grouped(PICTURE, l) }),
        }));
    },

    add_text(args, ctx) {
        const sets = args.texts.map(t => checked(ctx, flat(t)));
        const items = sets.map(s => ({ name: s.name || 'Text', set: Object.keys(s) }));
        return {
            label: `Add ${count(items, 'text layer')}`, items, refused: [],
            apply: () => still(async () => {
                for (let i = 0; i < sets.length; i++) {
                    const l = await made(ctx, () => ctx.app.addTextLayer());
                    if (Object.keys(sets[i]).length) {
                        const p = plan(ctx, [l], sets[i], n => n);
                        if (p.items.length) await p.apply();
                    }
                    delete items[i].set;
                    Object.assign(items[i], ctx.ref(ctx.layers.find(x => x.id === l.id)));
                }
            }),
        };
    },

    update_layers(args, ctx) {
        const list = editable(ctx, args.layers);
        for (const [part, own] of [['text', 'text'], ['picture', 'image']]) {
            const wrong = args[part] && list.find(l => kind(l) !== own);
            if (wrong) ctx.refuse(`${part}: ${wrong.name} is a ${WORD[kind(wrong)]}. Send settings both have in set.`);
        }
        const set = checked(ctx, { ...flat(args.set), ...flat(args.text), ...flat(args.picture) });
        if (!Object.keys(set).length) ctx.refuse('Say what to change, in set, text or picture.');
        if (set.order && list.length > 1) ctx.refuse('order is for one layer at a time.');
        return plan(ctx, list, set, n => `Change ${n}`);
    },

    duplicate_layers(args, ctx) {
        const list = args.layers.map(w => ctx.find(others(ctx), w, 'text or picture layer'));
        const items = list.map(l => ctx.ref(l));
        return {
            label: `Duplicate ${count(items, 'layer')}`, items, refused: [],
            apply: () => still(async () => {
                for (let i = 0; i < list.length; i++) {
                    const l = ctx.layers.find(x => x.id === list[i].id);
                    pick(ctx, [l]);
                    items[i].made = ctx.ref(await made(ctx, () => ctx.app.duplicateLayer(l)));
                }
            }),
        };
    },

    delete_layers(args, ctx) {
        const app = ctx.app;
        const list = editable(ctx, args.layers);
        if (list.length >= ctx.layers.length) ctx.refuse('A show keeps at least one layer. Leave one out.');
        const names = list.map(l => l.name);
        const ids = list.map(l => l.id);
        return {
            label: `Delete ${count(list.map(l => ctx.ref(l)), 'layer')}`, items: list.map(l => ctx.ref(l)), refused: [],
            ask: { kind: 'delete', message: forPerson(() => _tn('Delete {n} layer: {names}?', 'Delete {n} layers: {names}?', names.length, { names: _tList(names) })) },
            async apply() {
                pick(ctx, list);
                app.deleteCurrentLayer();
                do { await ctx.settled(); } while (app.deletionInProgress);
                const left = ctx.layers.filter(l => ids.includes(l.id));
                if (left.length) ctx.refuse(`The app did not delete ${left.map(l => l.name).join(', ')}.`);
            },
        };
    },
};

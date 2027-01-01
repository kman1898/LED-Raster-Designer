// How screens are drawn (src/assistant_areas/looks.py): the labels, colors
// and grid of the Pixel Map, Cabinet ID, Show Look and Header/Footer. Written
// as app-assistant.js says.
import { colorOk, field, hexOf, inView, pick, radio, readAll, settingsPlan } from './app-assistant-hand.js';
import { showLookMatchesPixelMap } from './helpers.js';

const on = (k, otherwise) => (l) => (l[k] === undefined ? otherwise : !!l[k]);
const named = (k) => (l) => (l[k] !== undefined ? !!l[k] : on('showLabelName', true)(l));
const size = (k, otherwise) => (l) => Number(l[k]) || otherwise;
const color = (id, get) => ({ get: l => hexOf({ app: window.app }, get(l)), set: (ctx, v) => field(id).set(ctx, v) });

const PIXEL_MAP = {
    name: field('show-label-name', on('showLabelName', true)),
    size_in_pixels: field('show-label-size-px', on('showLabelSizePx', false)),
    size_in_meters: field('show-label-size-m', on('showLabelSizeM', false)),
    size_in_feet: field('show-label-size-ft', on('showLabelSizeFt', false)),
    fractional_inches: field('use-fractional-inches', on('useFractionalInches', false)),
    weight: field('show-label-weight', on('showLabelWeight', false)),
    info: field('show-label-info', on('showLabelInfo', false)),
    info_size: field('info-label-size', size('infoLabelSize', 14)),
    label_size: field('labels-fontsize', size('labelsFontSize', 30)),
    label_color: color('labels-color-hex', l => l.labelsColor || '#FFFFFF'),
    place_top_left: field('show-offset-tl', on('showOffsetTL', false)),
    place_top_right: field('show-offset-tr', on('showOffsetTR', false)),
    place_bottom_left: field('show-offset-bl', on('showOffsetBL', false)),
    place_bottom_right: field('show-offset-br', on('showOffsetBR', false)),
    grid: field('show-panel-borders', on('show_panel_borders', true)),
    grid_width: field('panel-border-width', l => Number(l.panel_border_width ?? 2)),
    grid_color: color('border-color-hex', l => l.border_color_pixel || l.border_color || '#FFFFFF'),
    circle_with_x: field('show-circle-with-x', on('show_circle_with_x', true)),
};

// A gradient's value as the app keeps it, given to the action its own
// controls call.
const gradient = (key, otherwise, percent) => ({
    get: l => (percent ? Math.round(Number(l[key] ?? otherwise) * 100) : l[key] ?? otherwise),
    set: (ctx, v) => ctx.app._applyGradient({ [key]: percent ? v / 100 : v }, true),
});
const STOPS = [{ pos: 0, color: '#1d9e75' }, { pos: 1, color: '#2145dc' }];
const FILL = {
    see_through: field('transparent-fill', on('transparentFill', false)),
    color1: color('color1-hex', l => l.color1 || '#404680'),
    color2: color('color2-hex', l => l.color2 || '#959CB8'),
    pattern: field('panel-color-mode', l => l.panelColorMode || 'checker'),
    pattern_colors: {
        get: l => (l.panelColors || []).map(c => c.toUpperCase()),
        set: (ctx, v) => ctx.app._applyPanelColors({ panelColors: v }, true),
    },
    gradient: field('gradient-enabled', on('gradientEnabled', false)),
    gradient_type: gradient('gradientType', 'linear'),
    gradient_over: gradient('gradientScope', 'screen'),
    gradient_alternate: gradient('gradientPanelAlternate', false),
    gradient_angle: gradient('gradientAngle', 0),
    gradient_opacity: gradient('gradientOpacity', 0.6, true),
    gradient_blend: gradient('gradientBlend', 'normal'),
    gradient_center_x: gradient('gradientRadialCenterX', 0.5, true),
    gradient_center_y: gradient('gradientRadialCenterY', 0.5, true),
    gradient_radius: gradient('gradientRadialRadius', 1, true),
    gradient_stops: {
        get: l => (Array.isArray(l.gradientStops) && l.gradientStops.length > 1 ? l.gradientStops : STOPS)
            .map(s => ({ at: Math.round(s.pos * 10000) / 100, color: s.color.toUpperCase() })),
        set: (ctx, v) => ctx.app._applyGradient({ gradientStops: v.map(s => ({ pos: s.at / 100, color: s.color })) }, true),
    },
};

const STYLES = { 'row-column': 'A1 A2 A3', 'row-col': '1,1 1,2 1,3', 'column-row': 'A1 B1 C1' };
const styled = radio('cabinet-id-style');
const CABINET_ID = {
    name: field('show-label-name-cabinet', named('showLabelNameCabinet')),
    name_size: field('screen-name-size-cabinet', size('screenNameSizeCabinet', 30)),
    numbers: field('show-numbers', on('show_numbers', true)),
    number_style: {
        get: l => STYLES[l.cabinetIdStyle || 'column-row'],
        set: (ctx, v) => styled.set(ctx, Object.keys(STYLES).find(k => STYLES[k] === v)),
    },
    number_place: radio('cabinet-id-position', l => l.cabinetIdPosition || 'center'),
    number_size: field('number-size', size('number_size', 24)),
    number_color: color('cabinet-id-color-hex', l => l.cabinetIdColor || '#FFFFFF'),
    grid_color: color('border-color-cabinet-hex', l => l.border_color_cabinet || l.border_color || '#FFFFFF'),
};
const SHOW_LOOK = {
    size_in_pixels: field('show-label-size-show-look', on('showLabelSizePxShowLook', false)),
    place: field('show-offset-show-look', on('showOffsetTLShowLook', false)),
};
const HEADER_FOOTER = {
    name: field('show-label-name-rigging', named('showLabelNameRigging')),
    name_size: field('screen-name-size-rigging', size('screenNameSizeRigging', 30)),
    bar_color: color('rigging-color-hex', l => l.riggingColor || '#000000'),
    bar_text_color: color('rigging-text-color-hex', l => l.riggingTextColor || '#FFFFFF'),
};
const TABLES = { pixel_map: PIXEL_MAP, fill: FILL, cabinet_id: CABINET_ID, show_look: SHOW_LOOK, header_footer: HEADER_FOOTER };
const ALL = Object.assign({}, ...Object.entries(TABLES).map(([g, t]) => Object.fromEntries(Object.entries(t).map(([k, s]) => [`${g}.${k}`, s]))));

const TABS = { pixel_map: 'pixel-map', cabinet_id: 'cabinet-id', show_look: 'show-look', data: 'data-flow', power: 'power', header_footer: 'rigging' };
const fieldsOf = (what, tab) => inView(TABS[tab], () => window.canvasRenderer._labelBlockOffsetFields(what, TABS[tab]));

export const tools = {
    get_looks(args, ctx) {
        return ctx.page(ctx.screens(args), args, 'screens', l => {
            const moved = {};
            Object.keys(TABS).forEach(tab => ['name', 'lines', 'info'].forEach(what => {
                const f = fieldsOf(what, tab);
                if (f && (Number(l[f.x]) || Number(l[f.y]))) moved[`${tab}.${what}`] = { x: Number(l[f.x]) || 0, y: Number(l[f.y]) || 0 };
            }));
            return { ...ctx.ref(l), ...Object.fromEntries(Object.entries(TABLES).map(([g, t]) => [g, readAll(t, l)])),
                     ...(Object.keys(moved).length ? { labels_moved: moved } : {}) };
        });
    },

    set_looks(args, ctx) {
        const { list, refused } = ctx.editable(args);
        const set = {};
        Object.keys(TABLES).forEach(g => Object.entries(args[g] || {}).forEach(([k, v]) => {
            if (/color[12]?$/.test(k)) colorOk(ctx, v, `${g}.${k}`);
            set[`${g}.${k}`] = v;
        }));
        if (!Object.keys(set).length) ctx.refuse(`Say what to change, in one of: ${Object.keys(TABLES).join(', ')}.`);
        (set['fill.pattern_colors'] || []).forEach((c, i) => colorOk(ctx, c, `fill.pattern_colors[${i}]`));
        (set['fill.gradient_stops'] || []).forEach((s, i, all) => {
            colorOk(ctx, s.color, `fill.gradient_stops[${i}].color`);
            if (i && s.at < all[i - 1].at) ctx.refuse('fill.gradient_stops: put them in order, from 0 to 100.');
        });
        if (set['fill.pattern_colors'] && !set['fill.pattern'] && list.some(l => (l.panelColorMode || 'checker') === 'checker')) {
            ctx.refuse('fill.pattern_colors are not used by the checker pattern. Send fill.pattern too, or color1 and color2.');
        }
        return settingsPlan(ctx, { layers: list, refused, set, table: ALL, label: n => `Change the look of ${n}` });
    },

    place_labels(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const what = args.what || 'name';
        const f = fieldsOf(what, args.tab);
        if (!f) ctx.refuse(`The ${args.tab} tab has no ${what} to move${what === 'info' ? '; the info line is on the pixel_map' : ''}.`);
        if (!!args.reset === (args.x !== undefined || args.y !== undefined)) ctx.refuse('Send x and y, or reset: true.');
        const owners = [...new Set(list.map(l => inView(TABS[args.tab], () => window.canvasRenderer._labelBlockOwner(l)) || l))];
        const held = owners.filter(l => app._layerLocked(l));
        if (held.length) ctx.refuseLocked(held);
        const home = what === 'name' ? 0 : null;
        const want = (l, k) => (args.reset ? home : args[k] ?? (l[f[k]] || 0));
        const items = owners.filter(l => (l[f.x] || 0) !== (want(l, 'x') || 0) || (l[f.y] || 0) !== (want(l, 'y') || 0))
            .map(l => ({ ...ctx.ref(l), from_to: { x: [l[f.x] || 0, want(l, 'x') || 0], y: [l[f.y] || 0, want(l, 'y') || 0] } }));
        return {
            label: args.reset ? 'Put labels back' : 'Move labels', items, refused,
            async apply() {
                const layers = items.map(i => ctx.screen(i.id));
                layers.forEach(l => { const x = want(l, 'x'), y = want(l, 'y'); l[f.x] = x; l[f.y] = y; });
                app.saveState('Move Label');
                app.updateLayers(layers, false);
                app.saveClientSideProperties();
                window.canvasRenderer.render();
                await ctx.settled();
            },
        };
    },

    reset_show_look(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const button = () => { app._refreshShowLookReset(list.map(l => ctx.screen(l.id))); return document.getElementById('show-look-reset'); };
        const off = list.filter(l => !showLookMatchesPixelMap(l));
        const items = (button().disabled ? [] : off.length ? off : list).map(l => ctx.ref(l));
        return {
            label: 'Show Look back to the Pixel Map', items, refused,
            async apply() {
                pick(ctx, list);
                button().click();
                await ctx.settled();
                const left = list.map(l => ctx.screen(l.id)).filter(l => !showLookMatchesPixelMap(l));
                if (left.length) ctx.refuse(`The app left ${left.map(l => l.name).join(', ')} as it was.`);
            },
        };
    },

    async set_cabinet_id_layout(args, ctx) {
        ctx.app.setCabinetIdLook(args.layout === 'show_look' ? 'hung' : 'pixel');
        await ctx.settled();
        return { cabinet_id_layout: args.layout };
    },
};

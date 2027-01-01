// How the Data tab draws a screen (src/assistant_areas/datalook.py): the
// colors, arrows, tags and sizes of its panel, and the names typed for a
// screen's own ports. Written as app-assistant.js says, and every value goes
// through the panel's own fields and buttons (hand-controls.js).
import { colorOk, count, field, pick, readAll, settingsPlan } from './hand-controls.js';

const on = (k) => (l) => !!l[k];
const size = (k, otherwise) => (l) => Number(l[k]) || otherwise;
const color = (id, k, otherwise) => field(id, l => String(l[k] || otherwise).toUpperCase());

const LOOK = {
    show_name: field('show-label-name-data', l => (l.showLabelNameDataFlow ?? l.showLabelName ?? true) !== false),
    name_size: field('screen-name-size', size('screenNameSizeDataFlow', 30)),
    port_info: field('show-data-flow-port-info', on('showDataFlowPortInfo')),
    port_load: field('show-data-flow-port-load', on('showDataFlowPortLoad')),
    cable_tags: field('show-data-cable-tags', on('showDataCableTags')),
    line_color: color('data-flow-color-hex', 'dataFlowColor', '#FFFFFF'),
    random_colors: field('random-colors', on('randomDataColors')),
    arrow_color: color('arrow-color-hex', 'arrowColor', '#0042AA'),
    line_width: field('arrow-line-width', size('arrowLineWidth', 6)),
    label_size: field('label-size', size('dataFlowLabelSize', 30)),
    port_color: color('primary-color-hex', 'primaryColor', '#00FF00'),
    port_text_color: color('primary-text-color-hex', 'primaryTextColor', '#000000'),
    backup_color: color('backup-color-hex', 'backupColor', '#FF0000'),
    backup_text_color: color('backup-text-color-hex', 'backupTextColor', '#FFFFFF'),
};

// The two sets of typed names: the field they are typed in, and where a
// screen keeps them.
const TYPED = {
    names: { input: 'port-label-bulk-primary', key: 'portLabelOverridesPrimary' },
    backup_names: { input: 'port-label-bulk-return', key: 'portLabelOverridesReturn' },
};
const typed = (l, key) => Object.fromEntries(Object.entries(l[key] || {}).filter(e => e[1]));
// { 1: 'A1', 2: 'A2' } as "A1 to A2"
const said = (names) => {
    const all = Object.values(names);
    return !all.length ? null : all.length === 1 ? all[0] : `${all[0]} to ${all[all.length - 1]}`;
};

export const tools = {
    get_data_look: (args, ctx) => ctx.page(ctx.screens(args), args, 'screens', l => ({
        ...ctx.ref(l), ...readAll(LOOK, l),
        ...Object.fromEntries(Object.entries(TYPED).map(([k, t]) => [`typed_${k}`, typed(l, t.key)]).filter(([, v]) => Object.keys(v).length)),
    })),

    set_data_look(args, ctx) {
        const { list, refused } = ctx.editable(args);
        Object.entries(args.set).filter(([k]) => k.endsWith('_color')).forEach(([k, v]) => colorOk(ctx, v, `set.${k}`));
        return settingsPlan(ctx, { layers: list, refused, set: args.set, table: LOOK, label: n => `Data look of ${n}` });
    },

    name_screen_ports(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const keys = Object.keys(TYPED).filter(k => args[k] !== undefined);
        if (!!args.clear === keys.length > 0) ctx.refuse('Send names or backup_names, or clear: true.');
        const items = [], want = new Map();
        list.forEach(l => {
            const n = app.getLayerPortsRequired(l);
            const from_to = {};
            const next = {};
            Object.entries(TYPED).filter(([k]) => args.clear || keys.includes(k)).forEach(([k, t]) => {
                if (!args.clear && n > 1 && !args[k].includes('#')) ctx.refuse(`${k}: "${args[k]}" has no #, so all ${n} ports of ${l.name} would have one name.`);
                const now = typed(l, t.key);
                next[t.key] = args.clear ? Object.fromEntries(Object.entries(now).filter(e => Number(e[0]) > n))
                    : { ...now, ...Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, args[k].trim().replace('#', i + 1)])) };
                if (!app._sameJson(now, next[t.key])) from_to[k] = [said(now), said(next[t.key])];
            });
            if (!Object.keys(from_to).length) return;
            items.push({ ...ctx.ref(l), ports: n, from_to });
            want.set(l.id, next);
        });
        return {
            label: `${args.clear ? 'Clear the port names of' : 'Name the ports of'} ${count(items)}`, items, refused,
            async apply() {
                // (one screen at a time: the button counts the ports of the
                // screen shown, and names the others with the same count)
                for (const i of items) {
                    pick(ctx, [ctx.screen(i.id)]);
                    Object.entries(TYPED).forEach(([k, t]) => { document.getElementById(t.input).value = args[k] || ''; });
                    document.getElementById(args.clear ? 'port-label-clear-selected' : 'port-label-apply-selected').click();
                    Object.values(TYPED).forEach(t => { document.getElementById(t.input).value = ''; });
                    await ctx.settled();
                    const l = ctx.screen(i.id);
                    if (Object.entries(want.get(i.id)).some(([key, v]) => !app._sameJson(typed(l, key), v))) ctx.refuse(`The app left the port names of ${i.name} as they were.`);
                }
            },
        };
    },
};

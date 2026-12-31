// The screens (src/assistant_areas/screens.py): the list, one screen, and
// what Screen Info sets on them. Written as app-assistant.js says.
//
// A change goes through the fields of Screen Info itself: the screens are
// picked, the values typed into the fields, and the app takes them as it
// takes a hand's (updateLayerFromInputs), with every rule it has for them -
// a group that moves as one, a saved panel forgotten, a canvas too full.
// The person's own selection comes back afterwards (app-assistant.js).

// Each value's field, and how it reads off a screen.
const px = (layer, axis, show) => {
    const o = window.canvasRenderer.getLayerFootprintOffset(layer, show ? 'show' : undefined);
    const own = show ? layer[axis === 'x' ? 'showOffsetX' : 'showOffsetY'] : undefined;
    return (Number(own !== undefined && own !== null ? own : layer[axis === 'x' ? 'offset_x' : 'offset_y']) || 0)
        + (axis === 'x' ? o.dx : o.dy);
};
const FIELDS = {
    columns: ['screen-columns', l => l.columns],
    rows: ['screen-rows', l => l.rows],
    cabinet_width: ['cabinet-width', l => l.cabinet_width],
    cabinet_height: ['cabinet-height', l => l.cabinet_height],
    panel_width_mm: ['panel-width-mm', l => l.panel_width_mm],
    panel_height_mm: ['panel-height-mm', l => l.panel_height_mm],
    panel_weight: ['panel-weight-kg', l => Number(l.panel_weight) || 0],
    weight_unit: ['panel-weight-unit', l => l.weight_unit || 'kg'],
    panel_name: ['panel-model-name', l => l.panelModelName || ''],
    x: ['offset-x', l => px(l, 'x')],
    y: ['offset-y', l => px(l, 'y')],
    show_x: ['show-offset-x', l => px(l, 'x', true)],
    show_y: ['show-offset-y', l => px(l, 'y', true)],
};
// The place fields go in one at a time: with several screens picked the app
// takes the one last typed (updateLayerFromInputs).
const PLACE = ['x', 'y', 'show_x', 'show_y'];
const same = (a, b) => (typeof a === 'number' || typeof b === 'number' ? Math.abs(Number(a) - Number(b)) < 1e-6 : a === b);

// Where a screen's place is read: its own corner, or its group's.
function placed(ctx, layer, key) {
    const at = FIELDS[key][1];
    const group = layer.group_id && ctx.app.groupMembersOf(layer);
    return group && group.length > 1 ? Math.min(...group.map(at)) : at(layer);
}
const read = (ctx, layer, key) => (key === 'name' ? layer.name || ''
    : PLACE.includes(key) ? placed(ctx, layer, key) : FIELDS[key][1](layer));

function type(app, layers, values) {
    app._assistantSelect({ ids: layers.map(l => l.id), current: layers[0].id });
    const keys = Object.keys(values);
    // columns and rows typed on a wall sized by its dimensions: by hand the
    // fields are gray until that is turned off
    if ((keys.includes('columns') || keys.includes('rows')) && layers.some(l => l.sizeByDimensions)) {
        document.getElementById('size-by-dimensions').checked = false;
        document.getElementById('size-by-dimensions').indeterminate = false;
        app._lastChangedInputId = 'size-by-dimensions';
        app.updateLayerFromInputs();
    }
    const typed = (some) => {
        if (!some.length) return;
        some.forEach(k => { document.getElementById(FIELDS[k][0]).value = String(values[k]); });
        app._lastChangedInputId = FIELDS[some[some.length - 1]][0];
        app.updateLayerFromInputs();
    };
    typed(keys.filter(k => FIELDS[k] && !PLACE.includes(k)));
    PLACE.filter(k => keys.includes(k)).forEach(k => typed([k]));
}

const brief = (ctx, l) => {
    const p = ctx.app.project;
    const group = (p.groups || []).find(g => g.id === l.group_id);
    return {
        ...ctx.ref(l),
        canvas: ((p.canvases || []).find(c => c.id === l.canvas_id) || {}).name || null,
        ...(group ? { group: group.name || group.id } : {}),
        columns: l.columns, rows: l.rows,
        width: l.columns * l.cabinet_width, height: l.rows * l.cabinet_height,
        x: px(l, 'x'), y: px(l, 'y'),
        ...(ctx.app._layerLocked(l) ? { locked: true } : {}),
        ...(l.visible === false ? { hidden: true } : {}),
    };
};

export const tools = {
    list_screens(args, ctx) {
        return ctx.page(ctx.screens({ where: args.where }), args, 'screens', l => brief(ctx, l));
    },

    get_screen(args, ctx) {
        const app = ctx.app;
        const l = ctx.screen(args.screen);
        const out = brief(ctx, l);
        Object.keys(FIELDS).filter(k => !(k in out)).forEach(k => { out[k] = FIELDS[k][1](l); });
        return {
            ...out,
            size_by_wall_dimensions: !!l.sizeByDimensions,
            rotation: Number(l.rotation) || 0,
            hidden_cabinets: (l.panels || []).filter(p => p.hidden).length,
            blank_cabinets: (l.panels || []).filter(p => p.blank && !p.hidden).length,
            half_cabinets: (l.panels || []).filter(p => p.halfTile && p.halfTile !== 'none').length,
            data: { processor_type: l.processorType || null, pattern: l.flowPattern || null, ports: Number(l._portsRequired) || null,
                    bit_depth: l.bitDepth || 8, frame_rate: l.frameRate || 60 },
            power: { voltage: Number(l.powerVoltage) || null, amperage: Number(l.powerAmperage) || null,
                     watts_a_cabinet: Number(l.panelWatts) || null, circuits: app.screenCircuits(l).length },
        };
    },

    update_screens(args, ctx) {
        const app = ctx.app;
        if (!!args.updates === !!args.set) ctx.refuse('Send set (with screens or where), or updates (one entry a screen).');
        if (args.updates && (args.screens || args.where)) ctx.refuse('updates names its own screens. Leave screens and where out.');
        const refused = [];
        let jobs;
        if (args.set) {
            const e = ctx.editable(args);
            refused.push(...e.refused);
            jobs = [{ layers: e.list, values: args.set }];
        } else {
            jobs = args.updates.map(({ screen, ...values }) => ({ layers: ctx.editable({ screens: [screen] }).list, values }));
        }
        if (jobs.some(j => !Object.keys(j.values).length)) ctx.refuse('Say what to change: name, columns, rows, x, y and so on.');
        const items = [];
        for (const job of jobs) {
            for (const l of job.layers) {
                const change = {};
                Object.entries(job.values).forEach(([k, v]) => {
                    const was = read(ctx, l, k);
                    if (!same(was, v)) change[k] = [was, v];
                });
                if (Object.keys(change).length) items.push({ ...ctx.ref(l), from_to: change });
            }
        }
        const only = [...new Set(items.flatMap(i => Object.keys(i.from_to)))];
        const what = only.length === 1 && only[0] === 'name' ? 'Rename' : 'Change';
        return {
            label: items.length === 1 ? `${what} ${items[0].name}` : `${what} ${items.length} screens`,
            items, refused,
            async apply() {
                for (const { layers, values } of jobs) {
                    const { name, ...rest } = values;
                    if (name !== undefined && name !== layers[0].name) {
                        layers[0].name = name;
                        app._putLayer(layers[0].id, { name });
                        app.saveState('Rename Layer');
                    }
                    if (Object.keys(rest).length) type(app, layers, rest);
                    await ctx.settled();
                }
                // what the app kept is said, not taken for done
                for (const { layers, values } of jobs) {
                    for (const id of layers.map(l => l.id)) {
                        const l = ctx.layers.find(x => x.id === id);
                        for (const [k, v] of Object.entries(values)) {
                            if (!same(read(ctx, l, k), v)) ctx.refuse(`${l.name}: the app kept ${k} at ${read(ctx, l, k)}, not ${v}.`);
                        }
                    }
                }
                app.renderLayers();
                window.canvasRenderer.render();
            },
        };
    },

    set_screens_locked(args, ctx) {
        const app = ctx.app;
        const all = app._withWholeGroups(args.screens.map(s => ctx.screen(s)));
        const list = all.filter(l => !!l.locked !== args.locked);
        const names = list.map(l => l.name);
        return {
            label: `${args.locked ? 'Lock' : 'Unlock'} ${names.length > 3 ? `${names.length} screens` : names.join(', ')}`,
            items: list.map(l => ({ ...ctx.ref(l), locked: args.locked })), refused: [],
            async apply() {
                app._assistantSelect({ ids: list.map(l => l.id), current: list[0].id });
                app.setLockOnSelected(args.locked);
            },
        };
    },
};

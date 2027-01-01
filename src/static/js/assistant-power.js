// The Power Settings of the screens (src/assistant_areas/power.py). Written
// as app-assistant.js says, each change tried first (assistant-distros.js).
//
// A setting goes in through its own control: the screens are picked, the
// field is set and says it changed, as a hand's would, so the app's rules for
// it are the ones met - a group set as one, a breakout that does not go with
// a voltage, the cables that stay with their cabinets.
import { fig, planned } from './assistant-distros.js';
import { ownerOf } from './assistant-circuits.js';

const el = (id) => document.getElementById(id);
const says = (e) => e.dispatchEvent(new Event('change', { bubbles: true }));
const put = (id, v) => { el(id).value = v === null ? '' : String(v); says(el(id)); };
const check = (id, v) => { el(id).checked = v; says(el(id)); };
// A list with a box of its own for any other figure.
const figure = (id) => (app, v) => {
    const list = el(`${id}-select`) || el(id);
    const box = el(`${id}-custom`);
    if ([...list.options].some(o => o.value === String(v))) put(list.id, v);
    else { list.value = 'custom'; put(box.id, v); }
};
const num = (v) => (Number(v) > 0 ? Number(v) : null);
const box = (key, id, plain = false) => [l => (l[key] === undefined ? plain : !!l[key]), (app, v) => check(id, v)];

function supplyOf(app, l) {
    const h = app.screenSupplyHarmonics(l);
    return !h.own ? 'same_as_show' : h.id === 'custom' ? h.pct : h.id;
}

// Each setting: how it reads off a screen, and how a hand sets it on the
// screens picked. In the order they go in: what decides another first.
const SETTINGS = {
    voltage: [l => num(l.powerVoltage), figure('power-voltage')],
    breakout: [(l, app) => app.getPowerBreakout(l).id, (app, v) => put('power-breakout-type', v)],
    panel_input: [(l, app) => app.panelInput(l).id, (app, v) => put('power-panel-input', v)],
    amperage: [l => num(l.powerAmperage), figure('power-amperage')],
    watts: [l => num(l.panelWatts), (app, v) => put('power-panel-watts', v)],
    average_watts: [l => num(l.panelWattsAvg), (app, v) => put('power-panel-watts-avg', v)],
    idle_watts: [l => num(l.panelWattsIdle), (app, v) => put('power-panel-watts-idle', v)],
    brightness: [(l, app) => app.screenBrightnessPct(l), (app, v) => put('power-brightness', v)],
    plan_by_average: box('powerPlanAverage', 'power-plan-average'),
    fill: [l => (l.powerMaximize ? 'maximize' : l.powerOrganized ? 'organized' : 'walk'), (app, v) => {
        if (v === 'walk') { check('power-organized', false); check('power-maximize', false); } else check(`power-${v}`, true);
    }],
    numbering: [(l, app) => app.powerNumberOrder(l), (app, v) => document.querySelector(`#power-number-order-row [data-order="${v}"]`).click()],
    pattern: [l => l.powerFlowPattern || 'tl-h', (app, v) => document.querySelector(`.power-flow-pattern-btn[data-pattern="${v}"]`).click()],
    sharing: [(l, app) => app.getPowerSplitters(l).enabled, (app, v) => check('power-splitters-enabled', v)],
    max_splitter: [(l, app) => app.getPowerSplitters(l).maxWays, (app, v) => {
        // (the list makes 5 of Custom first, the box takes any number)
        if ([2, 3, 4].includes(v)) put('power-splitters-maxways', v); else put('power-splitters-maxways-custom', v);
    }],
    label_template: [l => l.powerLabelTemplate || 'S1-#', (app, v) => put('power-label-template', v)],
    supply: [(l, app) => supplyOf(app, l), (app, v) => app.setScreenSupplyHarmonics(app.getSettingsLayers(), v === 'same_as_show' ? null : v)],
    line_width: [l => l.powerLineWidth || 8, (app, v) => put('power-line-width', v)],
    label_size: [l => l.powerLabelSize || 14, (app, v) => put('power-label-size', v)],
    random_colors: box('powerRandomColors', 'power-random-colors'),
    color_by_circuit: box('powerColorCodedView', 'power-color-coded-view'),
    circuit_colors: [(l, app) => app.normalizePowerCircuitColors(l.powerCircuitColors), (app, v) => {
        // (its own list of boxes to check is there only with the color view on)
        app.applyToSelectedLayers(l => {
            const colors = app.normalizePowerCircuitColors(l.powerCircuitColors);
            Object.keys(v).forEach(k => { colors[k] = app.normalizeHexColor(v[k], colors[k]); });
            l.powerCircuitColors = colors;
        });
        app.saveClientSideProperties();
        app.updateLayers(app.getSettingsLayers(), true, 'Change Circuit Colors');
    }],
    jumper_vertical: [(l, app) => app.screenJumperLengths(l).power.v, (app, v) => put('power-jump-v', v)],
    jumper_horizontal: [(l, app) => app.screenJumperLengths(l).power.h, (app, v) => put('power-jump-h', v)],
    show_names: box('showPowerCircuitInfo', 'show-power-circuit-info'),
    show_splitter_tags: box('showPowerNferTags', 'show-power-nfer-tags', true),
    show_amps: box('showPowerCircuitAmps', 'show-power-circuit-amps'),
    show_cable_tags: box('showPowerCableTags', 'show-power-cable-tags'),
    show_brackets: box('showSocaBrackets', 'show-soca-brackets'),
};
const settingsOf = (app, l) => Object.fromEntries(Object.entries(SETTINGS).map(([k, [read]]) => [k, read(l, app)]));
const text = (v) => JSON.stringify(v);

// What the call asks of each setting, as it reads once it is set: 0 watts is
// none, a color is #RRGGBB and the other circuits keep theirs.
function wanted(app, l, key, v) {
    if (key.endsWith('watts')) return num(v);
    if (key !== 'circuit_colors') return v;
    const colors = SETTINGS.circuit_colors[0](l, app);
    Object.keys(v).forEach(k => { colors[k] = app.normalizeHexColor(v[k], colors[k]); });
    return colors;
}

// The fields of the Power tab as they are, put back after a trial.
function holdFields() {
    const all = [...document.querySelectorAll('[id^="power-"], [id^="show-"], .power-flow-pattern-btn')]
        .map(e => [e, e.value, e.checked, e.indeterminate, e.className, e.style.cssText]);
    return () => all.forEach(([e, value, checked, mixed, cls, css]) => {
        if (e.value !== value) e.value = value;
        if (e.checked !== checked) e.checked = checked;
        if (e.indeterminate !== mixed) e.indeterminate = mixed;
        if (e.className !== cls) e.className = cls;
        if (e.style.cssText !== css) e.style.cssText = css;
    });
}

function sayScreen(ctx, l) {
    const app = ctx.app;
    const owner = ownerOf(app, l);
    const cap = app.circuitCapacity(l);
    const one = app.customRunCapacity(l, 'power');
    const plan = app.getSocaPlan(l);
    const legs = plan.flatMap(s => s.legs);
    const watts = legs.reduce((n, g) => n + g.watts, 0);
    const why = app._socaPlanEmptyReason(l);
    const group = app.getGroupOfLayer(l);
    return {
        ...ctx.ref(l), ...(group ? { group: group.name } : {}), ...settingsOf(app, l),
        ...(app.isCustomPower(l) ? { pattern: null, drawn_by_hand: true } : {}),
        a_circuit: { may_carry_a: fig(cap.amps, 2), may_carry_w: fig(cap.watts, 0), ...(one.known ? { cabinets: one.count } : {}),
                     ...(cap.cap ? { why: cap.cap.why } : {}) },
        ...(owner !== l ? { on_the_circuits_of: owner.name } : {
            circuits: legs.length, multis: plan.length, total_watts: fig(watts, 0),
            ...(legs.some(g => g.wattsAvg != null) ? { total_average_watts: fig(legs.reduce((n, g) => n + (g.wattsAvg != null ? g.wattsAvg : g.watts), 0), 0) } : {}),
        }),
        ...(why ? { no_circuits_because: why } : {}),
    };
}

export const tools = {
    get_screen_power: (args, ctx) => lrdI18n.within('en', () => {
        ctx.app._circuitTailCache = null;
        return ctx.page(ctx.screens(args), args, 'screens', l => sayScreen(ctx, l));
    }),

    set_screen_power(args, ctx) {
        const app = ctx.app;
        const set = args.set || {};
        const keys = Object.keys(SETTINGS).filter(k => set[k] !== undefined);
        const show = args.show_supply;
        if (!keys.length && show === undefined) ctx.refuse('Say what to change: set, or show_supply.');
        if (show === 'same_as_show') ctx.refuse('show_supply: same_as_show is for a screen. Send pfc, nopfc or a percent.');
        const { list, refused } = keys.length ? ctx.editable(args) : { list: [], refused: [] };
        if (set.pattern) {
            const hand = list.find(l => app.isCustomPower(l));
            if (hand) ctx.refuse(`${hand.name} is drawn by hand, so a pattern does not lay out its circuits. Use draw_circuits with fill, or clear_circuits with to "automatic" first.`);
        }
        if (set.panel_input) {
            const fixed = list.find(l => !app.breakoutHasPanelInputChoice(set.breakout
                ? app.getPowerBreakoutTypes().find(b => b.id === set.breakout) : app.getPowerBreakout(l)) && app.panelInput(l).id !== set.panel_input);
            if (fixed) ctx.refuse(`panel_input: the breakout of ${fixed.name} says what plugs into the panels. Set breakout instead.`);
        }
        const odd = Object.entries(set.circuit_colors || {}).find(([, v]) => !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v));
        if (odd) ctx.refuse(`circuit_colors.${odd[0]}: "${odd[1]}" is no color. Write it like "#FF0000".`);
        const ids = list.map(l => l.id);
        const live = () => ids.map(id => app.project.layers.find(l => l.id === id));
        const supply = () => { const h = app.showSupplyHarmonics(); return h.id === 'custom' ? h.pct : h.id; };
        const title = ids.length === 1 ? list[0].name : `${ids.length} screens`;
        return planned(ctx, {
            label: ids.length ? `Power settings of ${title}` : 'Set the LED supplies of the show', refused,
            look: () => ({ show: supply(), of: new Map(ctx.allScreens.map(l => [l.id, settingsOf(app, l)])) }),
            count: (items) => new Set(items.filter(i => i.id !== undefined).map(i => i.id)).size + (items.some(i => i.show_supply) ? 1 : 0),
            items: (was, now) => [
                ...(was.show !== now.show ? [{ show_supply: [was.show, now.show] }] : []),
                ...ctx.allScreens.map(l => {
                    const a = was.of.get(l.id), b = now.of.get(l.id);
                    const from_to = Object.fromEntries(Object.keys(b).filter(k => text(a[k]) !== text(b[k])).map(k => [k, [a[k], b[k]]]));
                    return Object.keys(from_to).length ? { ...ctx.ref(l), from_to } : null;
                }).filter(Boolean)],
            work(said) {
                const back = said.trying ? holdFields() : () => {};
                try {
                    if (show !== undefined) app.setShowSupplyHarmonics(show);
                    for (const k of keys) {
                        const off = live().filter(l => text(SETTINGS[k][0](l, app)) !== text(wanted(app, l, k, set[k])));
                        if (!off.length) continue;
                        const want = new Map(off.map(l => [l.id, text(wanted(app, l, k, set[k]))]));
                        app._assistantSelect({ ids: off.map(l => l.id), current: off[0].id });
                        // idle watts are the panel's: every screen with the same one takes them, but a locked one
                        if (k === 'idle_watts') {
                            const same = [...new Set(off.flatMap(l => app.samePanelScreens(l)))].filter(l => num(l.panelWattsIdle) !== num(set[k]));
                            planned.stays(app, said, same, 'locked, so its idle watts stay as they are', () => SETTINGS[k][1](app, set[k]));
                        } else SETTINGS[k][1](app, set[k]);
                        app._circuitTailCache = null;
                        const kept = live().find(l => want.has(l.id) && text(SETTINGS[k][0](l, app)) !== want.get(l.id));
                        if (kept) planned.stop(ctx, said, `The app kept ${kept.name} at ${k} ${text(SETTINGS[k][0](kept, app))}.`);
                    }
                } finally { back(); }
            },
        });
    },
};

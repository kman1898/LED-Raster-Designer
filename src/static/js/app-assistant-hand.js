// app-assistant-hand: an assistant's tools at the app's own controls
// (assistant-<area>.js). A tool picks the screens and sets the real field or
// presses the real button, so every rule the app has for a hand holds for it
// too; what the app then kept is read back, never taken for done.

// Screens, text or pictures picked, as by clicks. The person's own selection
// comes back after the call (app-assistant.js).
export function pick(ctx, layers) {
    ctx.app._assistantSelect({ ids: layers.map(l => l.id), current: layers[0].id });
}

// A value typed, chosen or checked in a field. Most fields listen to
// 'change'; the ones that follow the typing, to 'input' as well.
export function type(ctx, id, value, events = ['change']) {
    const field = document.getElementById(id);
    if (!field) throw new Error(`no field ${id}`);
    if (field.disabled) ctx.refuse(`The app has this setting turned off for what was picked (${id}).`);
    if (field.type === 'checkbox' || field.type === 'radio') {
        field.indeterminate = false;
        field.checked = value;
    } else {
        field.value = String(value);
        if (field.tagName === 'SELECT' && field.value !== String(value)) ctx.refuse(`The app does not offer ${value} here (${id}).`);
    }
    ctx.app._lastChangedInputId = id;
    events.forEach(kind => field.dispatchEvent(new Event(kind, { bubbles: true })));
}

// What a table of settings holds: how a setting reads off a screen, and how
// a hand sets it. { name: { get(layer), set(ctx, value, layers) } }
export const field = (id, get, events) => ({ get, set: (ctx, v) => type(ctx, id, v, events) });
export const radio = (name, get) => ({
    get,
    set(ctx, v) {
        const dot = document.querySelector(`input[name="${name}"][value="${v}"]`);
        if (!dot) throw new Error(`no choice ${name} ${v}`);
        dot.checked = true;
        dot.dispatchEvent(new Event('change', { bubbles: true }));
    },
});

// A color as #RRGGBB, or a refusal that names the field.
export function colorOk(ctx, value, where) {
    if (value !== undefined && !/^#[0-9a-f]{6}$/i.test(value)) ctx.refuse(`${where}: "${value}" was sent; a color like #33AAFF is allowed.`);
}

export const hexOf = (ctx, c) => (c && typeof c === 'object'
    ? ctx.app.rgbToHex(Number(c.r) || 0, Number(c.g) || 0, Number(c.b) || 0) : String(c || '')).toUpperCase();

export function same(a, b) {
    if (typeof a === 'number' || typeof b === 'number') return Math.abs(Number(a) - Number(b)) < 1e-6;
    if (typeof a === 'string' && typeof b === 'string') return a[0] === '#' ? a.toUpperCase() === b.toUpperCase() : a === b;
    return a === b || JSON.stringify(a) === JSON.stringify(b);
}

// "SL 1", or "4 screens".
export const count = (items, thing = 'screen', things = `${thing}s`) => (items.length === 1
    ? items[0].name || `1 ${thing}` : `${items.length} ${things}`);

// A text for the person, in the page's language: a plan is made in English.
export const forPerson = (build) => lrdI18n.within(lrdI18n.page(), build);

// Every setting of a table, as it is on a layer.
export const readAll = (table, layer) => Object.fromEntries(
    Object.entries(table).map(([k, s]) => [k, s.get(layer)]).filter(([, v]) => v !== undefined));

// A plan that sets the same settings on several layers, in the table's own
// order. `label` takes count()'s words.
export function settingsPlan(ctx, { layers, refused = [], set, table, label, thing = 'screen' }) {
    const keys = Object.keys(table).filter(k => k in (set || {}));
    if (!keys.length) ctx.refuse(`set: say what to change. It can be: ${Object.keys(table).join(', ')}.`);
    const items = [];
    for (const l of layers) {
        const change = {};
        keys.forEach(k => {
            const was = table[k].get(l);
            if (!same(was, set[k])) change[k] = [was === undefined ? null : was, set[k]];
        });
        if (Object.keys(change).length) items.push({ ...ctx.ref(l), from_to: change });
    }
    return {
        label: label(count(items, thing)), items, refused,
        async apply() {
            const ids = new Set(items.map(i => i.id));
            const todo = layers.filter(l => ids.has(l.id));
            pick(ctx, todo);
            for (const k of keys.filter(key => items.some(i => key in i.from_to))) {
                await table[k].set(ctx, set[k], todo);
                await ctx.settled();
            }
            for (const l of ctx.layers.filter(x => ids.has(x.id))) {
                for (const k of keys) {
                    const now = table[k].get(l);
                    if (!same(now, set[k])) ctx.refuse(`${l.name}: the app kept ${k} at ${JSON.stringify(now)}, not ${JSON.stringify(set[k])}.`);
                }
            }
        },
    };
}

// Everything landed, a curve too: it is worked out beside the page, then
// drawn.
export async function worked(ctx) {
    await ctx.settled();
    while (ctx.app.riggingCurveBusy()) await new Promise(r => setTimeout(r, 20));
    await ctx.settled();
}

// The drawing read as another tab draws it (sizes and places differ between
// the Pixel Map and the Show Look). Nothing is drawn.
export function inView(view, build) {
    const r = window.canvasRenderer;
    const was = r.viewMode;
    r.viewMode = view;
    try { return build(); } finally { r.viewMode = was; }
}

// A screen's box, turned as it is drawn: on the Pixel Map, or in the Show Look.
export function boxOf(layer, show = false) {
    const r = window.canvasRenderer;
    const o = r.getLayerFootprintOffset(layer, show ? 'show' : 'pixel');
    const b = r._withTurn(show ? 'hung' : 'pixel', () => r.getLayerFootprintBounds(layer));
    const at = (own, pixel) => Number(show && own !== undefined && own !== null ? own : pixel) || 0;
    return { x: at(layer.showOffsetX, layer.offset_x) + o.dx, y: at(layer.showOffsetY, layer.offset_y) + o.dy, width: b.width, height: b.height };
}
export const around = (boxes) => {
    const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
    return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
};

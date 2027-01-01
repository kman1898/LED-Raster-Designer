// The binder's pages as an assistant's tools name and read them
// (assistant-binder.js, assistant-paperwork.js, assistant-exports.js),
// planned as Show Paperwork plans them (app-paperwork.js _paperworkPaint).

// What the show's binder prints, and every page of it: { opts, all, dry }.
// `over` in place of the show's own choices.
export async function planPages(ctx, over = {}) {
    const app = ctx.app;
    app.seedBinderChoicesIfNew();
    await app._hardwareReady();
    await app._ensureBinderLogo();
    try { await app._fpPreloadSprites(); } catch (_) { /* drawn as boxes then */ }
    const opts = { ...app.binderPageOptions(), ...over };
    await app._paperLanguageReady(opts);
    await app._paperFontsReady(opts);
    if (app.fiberCodePrints(opts)) await app._loadFiberCodeInfo();
    return { opts, ...app.planBinderPages(opts) };
}

// The pages by what moves together: one entry a unit, in the binder's order,
// those removed last. { id, name, kind, sheets: [the entries of its pages] }
export function unitsOf(all) {
    const units = new Map();
    for (const p of all) {
        if (!units.has(p.unit)) {
            const head = [p.title, p.sheetTitle].filter((s, i, a) => s && a.indexOf(s) === i).join(', ');
            units.set(p.unit, { id: p.unit, name: head || p.kind, kind: p.kind, removed: p.removed, at: p.at, sheets: [] });
        }
        units.get(p.unit).sheets.push(p);
    }
    const last = (u) => (u.removed || u.at === null ? Infinity : u.at);
    return [...units.values()].sort((a, b) => (last(a) === last(b) ? 0 : last(a) - last(b)));
}

// The page `wanted` names: its id, its number ("3.2") or its name.
export function findPage(ctx, units, wanted) {
    const text = String(wanted).trim();
    const numbered = units.find(u => !u.removed && u.sheets.some(s => s.number === text));
    return numbered || ctx.find(units, wanted, 'page in the binder');
}

export const pageSay = (u) => ({
    id: u.id, ...(u.removed ? { removed: true } : { number: u.sheets[0].number }), name: u.name, kind: u.kind,
    ...(u.sheets.length > 1 ? { sheets: u.sheets.length } : {}),
});

// Header and footer bars (src/assistant_areas/bars.py). Written as
// app-assistant.js says.
import { count, pick, same, worked } from './app-assistant-hand.js';

const barsOf = (row) => row.placed.map(b => ({ from_panel: b.start + 1, size: b.size }));

// The walls of these screens, each once: a group's screens edge to edge are
// one. A screen with a header and a footer is two.
function wallsOf(ctx, layers) {
    const out = [];
    layers.forEach(l => ctx.app.riggingRowsOf(l).forEach(row => { if (!out.some(r => r.key === row.key)) out.push(row); }));
    return out;
}

// The screens of these walls and of their groups, none of them locked.
function free(ctx, layers) {
    const all = ctx.app._riggingWithGroups(layers);
    const held = all.concat(all.flatMap(l => ctx.app.riggingRowsOf(l).flatMap(r => ctx.app._riggingRowScreens(r)))).filter(l => l.locked);
    if (held.length) ctx.refuseLocked([...new Set(held)]);
    return all;
}

const said = (ctx, row) => (row.problem ? ctx.app.riggingMisfitLine(ctx.app._riggingMisfitOf(row), false) : '');

// The sizes buttons choose what Auto uses, or in Custom the bar a click
// lays. The person's own choice between the two stays as it is.
async function inAuto(app, work) {
    app._riggingToolNow = () => 'auto';
    try { await work(); } finally { delete app._riggingToolNow; }
}

export const tools = {
    get_header_footer(args, ctx) {
        const app = ctx.app;
        return ctx.page(wallsOf(ctx, ctx.screens(args)), args, 'walls', row => {
            const problem = said(ctx, row);
            const over = app._riggingRowScreens(row).flatMap(l => app.riggingOverhangs(l).map(o => app.riggingOverhangLine(l, o)));
            return {
                name: app._riggingRowName(row), screens: app._riggingRowScreens(row).map(l => ctx.ref(l)), side: row.kind,
                panels_across: row.width, sizes: app._riggingSizesOf(row.layers[0]), by_hand: row.custom, bars: barsOf(row),
                ...(row.pieces.length ? { corner_bars: row.pieces.map(p => ({ from_panel: p.start + 1, size: p.size })) } : {}),
                ...(problem ? { does_not_fit: problem } : {}), ...(over.length ? { notes: over } : {}),
            };
        });
    },

    set_header_footer(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const { side, bars } = args;
        if (!side && !args.sizes && !bars) ctx.refuse('Say what to change: side, sizes or bars.');
        const sizes = args.sizes && [...new Set(args.sizes)].sort((a, b) => a - b);
        const all = free(ctx, list);
        const both = all.filter(l => app.riggingSideOf(l) === 'both');
        if (both.length && !side && bars !== 'none') ctx.refuse(`${both[0].name} has a header and a footer. Send side to keep one of them.`);
        const items = [];
        wallsOf(ctx, all).forEach(row => {
            const of = app._riggingRowScreens(row);
            if (items.some(i => i.ids.some(id => of.some(l => l.id === id)))) return;      // a header and a footer: one item
            const change = {};
            const is = app.riggingSideOf(of[0]);
            if (side && of.some(l => app.riggingSideOf(l) !== side)) change.side = [is, side];
            if (sizes && of.some(l => !same(app._riggingSizesOf(l), sizes))) change.sizes = [app._riggingSizesOf(of[0]), sizes];
            const any = row.placed.length || row.pieces.length || is === 'both';
            const laid = row.placed.length && !row.custom && !row.problem && row.pieces.length === row.spots.length;
            if (bars === 'none' && any) change.bars = 'none';
            if (bars === 'auto' && (!laid || change.side || change.sizes)) change.bars = 'auto';
            if (Object.keys(change).length) items.push({ name: app._riggingRowName(row), ids: of.map(l => l.id), change });
        });
        return {
            label: bars === 'none' ? `Take the bars off ${count(items, 'wall')}` : `${side === 'footer' ? 'Footer' : side ? 'Header' : 'Header and footer'} bars of ${count(items, 'wall')}`,
            items, refused,
            async apply() {
                for (const i of items) {
                    const of = () => i.ids.map(id => ctx.screen(id));
                    if (i.change.bars === 'none') { pick(ctx, of()); app.clearRiggingBars(); await worked(ctx); }
                    if (i.change.side) {
                        for (const l of of()) if (app.riggingSideOf(l) === 'both') { app.keepRiggingSide(l.id, side); await worked(ctx); }
                        pick(ctx, of());
                        app.setRiggingSide(side);
                        await worked(ctx);
                    }
                    for (const id of i.change.sizes ? i.ids : []) {
                        const has = () => app._riggingSizesOf(ctx.screen(id));
                        const todo = sizes.filter(s => !has().includes(s)).concat(has().filter(s => !sizes.includes(s)));
                        for (const s of todo) {
                            pick(ctx, [ctx.screen(id)]);
                            await inAuto(app, async () => { app.toggleRiggingSize(s); await worked(ctx); });
                        }
                    }
                    if (i.change.bars === 'auto') { pick(ctx, of()); app.applyAutoRigging(); await worked(ctx); }
                    const rows = wallsOf(ctx, of());
                    // (bars Auto could not lay stay as they were, in the sizes they had)
                    const auto = i.change.bars === 'auto';
                    const bad = rows.find(r => r.problem || (auto && ((!r.placed.length && !r.pieces.length)
                        || r.placed.some(b => !app._riggingSizesOf(b.owner).includes(b.size)))));
                    if (bad && auto) {
                        ctx.refuse(`${i.name} is ${bad.width} panels across, and bars of ${app._riggingSizesOf(bad.layers[0]).join(', ') || 'no'} panels cannot cover that. ${said(ctx, bad)}`);
                    }
                    const l = of().find(x => (side && app.riggingSideOf(x) !== side) || (sizes && !same(app._riggingSizesOf(x), sizes)));
                    if (l) ctx.refuse(`The app kept the bars of ${l.name} as they were.`);
                    i.bars = rows.flatMap(barsOf);
                    if (bad) i.does_not_fit = said(ctx, bad);
                }
            },
        };
    },

    lay_bars(args, ctx) {
        const app = ctx.app;
        const { list: [layer] } = ctx.editable({ screens: [args.screen] });
        free(ctx, [layer]);
        const side = app.riggingSideOf(layer);
        if (side === 'both') ctx.refuse(`${layer.name} has a header and a footer. Keep one of them first: set_header_footer with side.`);
        const wall = () => app.riggingRow(ctx.screen(layer.id), side);
        const row = wall();
        const want = args.bars.slice().sort((a, b) => a.from_panel - b.from_panel);
        want.forEach((b, i) => {
            const end = b.from_panel + b.size - 1;
            if (end > row.width) ctx.refuse(`A bar of ${b.size} from panel ${b.from_panel} runs past the wall, which is ${row.width} panels across.`);
            if (i && want[i - 1].from_panel + want[i - 1].size > b.from_panel) ctx.refuse(`Two bars cover panel ${b.from_panel}.`);
        });
        const has = (bars, b) => bars.some(x => x.from_panel === b.from_panel && x.size === b.size);
        const now = barsOf(row);
        const items = [...now.filter(b => !has(want, b)).map(b => ({ ...b, change: 'taken off' })),
                       ...want.filter(b => !has(now, b)).map(b => ({ ...b, change: 'added' }))];
        return {
            label: `${side === 'footer' ? 'Footer' : 'Header'} bars of ${app._riggingRowName(row)}`, items, refused: [],
            async apply() {
                const size = app._riggingCustomSize;
                const typed = new Set(app._riggingTypedSizes());
                try {
                    for (const b of items.filter(x => x.change === 'taken off')) {
                        const r = wall();
                        const bar = r.placed.find(x => x.start === b.from_panel - 1 && x.size === b.size);
                        app._riggingPicked = { layerId: bar.owner.id, kind: r.kind, start: bar.start - app.riggingOffsetIn(r, bar.owner) };
                        app.removePickedRiggingBar();
                        await worked(ctx);
                    }
                    for (const b of items.filter(x => x.change === 'added')) {
                        const r = wall();
                        const at = b.from_panel - 1;
                        const on = r.layers.find(l => app.riggingOnEdge(r, l, at)) || ctx.refuse(`Panel ${b.from_panel} is not on the edge of the wall.`);
                        app._riggingTypedSizes().add(b.size);
                        app._riggingCustomSize = b.size;
                        const d = app.riggingBeginPlace(on, r.kind, at - app.riggingOffsetIn(r, on));
                        if (d) app.riggingEndDrag(d);
                        await worked(ctx);
                    }
                    const got = barsOf(wall());
                    if (!same(got, want)) ctx.refuse(`The app laid ${got.map(b => `${b.size} from panel ${b.from_panel}`).join(', ') || 'no bars'}, not what was sent.`);
                } finally {
                    app._riggingCustomSize = size;
                    app._riggingTypedSizes().clear();
                    typed.forEach(s => app._riggingTypedSizes().add(s));
                }
            },
        };
    },
};

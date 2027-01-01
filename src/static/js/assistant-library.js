// What the person keeps for every show (src/assistant_areas/library.py):
// presets, favorite panels, palettes and gradients. Written as
// app-assistant.js says.
import { count, forPerson, hexOf, pick, same } from './hand-controls.js';
import { panelOf } from './assistant-build.js';

const pairsOf = (ctx) => ctx.app.getQuickPalettes().map(p => p.map(c => c.toUpperCase()));
const gradientsOf = (ctx) => [
    ...ctx.app._builtinGradientPresets().map(g => ({ id: `builtin:${g.name}`, name: g.name, stops: g.gradientStops })),
    ...ctx.app._userGradientPresets().map(g => ({ id: `user:${g.name}`, name: g.name, stops: g.gradientStops })),
];
const stopsOf = (stops) => (stops || []).map(s => [Number(s.pos), String(s.color).toUpperCase()]);

// The app's own words when it did not take it.
const why = (err) => (err && (err.error || err.message)) || 'the app gave no reason';

export const tools = {
    get_palettes(args, ctx) {
        return {
            quick: pairsOf(ctx).map(([color1, color2], i) => ({ number: i + 1, color1, color2 })),
            gradients: gradientsOf(ctx).map(g => ({ id: g.id, name: g.name, saved: g.id.startsWith('user:'), colors: g.stops.map(s => String(s.color).toUpperCase()) })),
        };
    },

    apply_palette(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        if ((args.quick === undefined) === (args.gradient === undefined)) ctx.refuse('Send quick (a number) or gradient (a name), one of them.');
        const pairs = pairsOf(ctx);
        const pair = args.quick && pairs[args.quick - 1];
        if (args.quick && !pair) ctx.refuse(`quick: ${args.quick} was sent; 1 to ${pairs.length} is allowed.`);
        const g = args.gradient !== undefined && ctx.find(gradientsOf(ctx), args.gradient, 'gradient preset');
        const has = (l) => (pair ? hexOf(ctx, l.color1) === pair[0] && hexOf(ctx, l.color2) === pair[1]
            && (l.panelColorMode || 'checker') === 'checker' && !l.transparentFill
            : !!l.gradientEnabled && same(stopsOf(l.gradientStops), stopsOf(g.stops)));
        // (a saved gradient brings its shape along, so it goes on again)
        const todo = list.filter(l => !has(l) || (g && g.id.startsWith('user:')));
        return {
            label: `${pair ? `Palette ${args.quick}` : g.name} on ${count(todo)}`, refused,
            items: todo.map(l => ({ ...ctx.ref(l), ...(pair ? { color1: pair[0], color2: pair[1] } : { gradient: g.name }) })),
            async apply() {
                pick(ctx, todo.map(l => ctx.screen(l.id)));
                if (pair) {
                    // picking screens builds another set of pairs around them
                    app.getQuickPalettes = () => pairs;
                    try { app.applyQuickPalette(args.quick - 1); } finally { delete app.getQuickPalettes; }
                } else app.applyGradientPreset(g.id);
                await ctx.settled();
                const not = todo.map(l => ctx.screen(l.id)).find(l => !has(l));
                if (not) ctx.refuse(`The app kept the colors of ${not.name}.`);
            },
        };
    },

    async save_preset(args, ctx) {
        const app = ctx.app;
        const layer = ctx.screen(args.screen);
        const name = args.name.trim();
        if (!name) ctx.refuse('name: say what the preset is called.');
        const gradient = args.what === 'gradient';
        if (gradient && !layer.gradientEnabled) ctx.refuse(`${layer.name} has no gradient to save. set_looks or apply_palette gives it one.`);
        const there = gradient ? app._userGradientPresets().some(g => g.name === name)
            : (await app.fetchPresetEntries()).some(e => e.name === name);
        await ctx.ask('save_preset', [
            gradient ? _t('Save the gradient of {screen} as the preset "{name}"?', { screen: layer.name, name })
                : _t('Save {screen} as the preset "{name}"?', { screen: layer.name, name }),
            there ? _t('A preset named "{name}" already exists. Overwrite it?', { name }) : ''].filter(Boolean).join(' '));
        const now = ctx.screen(layer.id);
        if (gradient) app.storeGradientPreset(now, name);
        else await app.savePresetToServer(name, app.serializeLayerAsPreset(now)).catch(err => ctx.refuse(`The preset was not saved: ${why(err)}`));
        return { saved: name, what: gradient ? 'gradient' : 'screen', ...(gradient ? {} : { panel: `saved|${name}` }), wrote_over: there };
    },

    async delete_preset(args, ctx) {
        const app = ctx.app;
        const gradient = args.what === 'gradient';
        const all = gradient ? app._userGradientPresets() : await app.fetchPresetEntries();
        const { name } = ctx.find(all, args.name, gradient ? 'saved gradient preset' : 'saved preset');
        await ctx.ask('delete_preset', _t('Delete preset "{name}"?', { name }));
        if (gradient) app.removeGradientPreset(name);
        else await app.deletePresetOnServer(name).catch(err => ctx.refuse(`The preset was not deleted: ${why(err)}`));
        return { deleted: name };
    },

    async set_favorite_panels(args, ctx) {
        const app = ctx.app;
        const panels = [];
        for (const id of args.panels) panels.push(await panelOf(ctx, id));
        const todo = panels.filter((p, i) => panels.indexOf(p) === i && app._isCatalogFavorited(p._mfr, p.name) !== args.favorite);
        const names = todo.map(p => `${p._mfr} ${p.name}`);
        if (todo.length) {
            await ctx.ask('favorites', args.favorite ? _t('Add to your favorite panels: {names}?', { names: _tList(names) })
                : _t('Take off your favorite panels: {names}?', { names: _tList(names) }));
            todo.forEach(p => app._toggleCatalogFavorite(p));
        }
        return { changed: names, favorites: app.getAddLayerFavorites().length };
    },
};

// Pictures of the show and its paperwork (src/assistant_areas/paperwork.py).
// Written as app-assistant.js says.
import { findPage, pageSay, planPages, unitsOf } from './paper-pages.js';

const WALL = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging', 'idm'];
const WIRING = { 'data-wiring': 'data', 'power-wiring': 'power' };
// A picture goes back as text in the answer: this many letters at most.
const PICTURE_MAX = 4000000;

// `source` (a canvas or an image) no wider than `width`, as a PNG; smaller
// where it would be too long to send.
function png(source, w, h, width) {
    let scale = Math.min(1, width / w, width / h);
    for (;;) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0, c.width, c.height);
        const data = c.toDataURL('image/png').split(',')[1] || '';
        if (data.length <= PICTURE_MAX || scale < 0.05) return { data, width: c.width, height: c.height };
        scale *= 0.7;
    }
}

const loaded = (blob) => createImageBitmap(blob);

// Sheet `p` of a planned binder, painted.
const sheet = (ctx, { opts, dry }, p) => ctx.app._inPaperLanguage(opts, () => ctx.app.renderBinderPage(opts, 0, { dry, gen: p.gen })).canvas;

export const tools = {
    async get_picture(args, ctx) {
        const app = ctx.app;
        const r = window.canvasRenderer;
        const width = args.width || 1200;
        let made, of;
        if (args.page !== undefined) {
            if (args.screen !== undefined || args.view !== undefined) ctx.refuse('A page of the binder is a picture of its own: send page without screen and view.');
            const named = findPage(ctx, unitsOf((await planPages(ctx, { lang: 'en' })).all), args.page);
            // (as it prints: in the binder's own language)
            const set = await planPages(ctx);
            const sheets = set.all.filter(p => p.unit === named.id);
            const n = args.sheet || 1;
            if (!sheets[n - 1]) ctx.refuse(`sheet: ${n} was sent; that page has ${sheets.length}.`);
            const c = sheet(ctx, set, sheets[n - 1]);
            made = png(c, c.width, c.height, width);
            of = { page: pageSay(named), ...(sheets.length > 1 ? { sheet: n } : {}) };
        } else if (WIRING[args.view]) {
            if (args.screen === undefined) ctx.refuse('screen: a wiring drawing is one screen\'s. Say which.');
            const layer = ctx.screen(args.screen);
            const side = WIRING[args.view];
            const set = await planPages(ctx, { mode: 'full', wiring: true, sides: { power: true, data: true }, titleBlock: false,
                                               scope: { kind: 'screen', layerId: String(layer.id) } });
            const p = set.all.find(q => q.kind === 'wiring' && q.sides && q.sides[side]);
            if (!p) ctx.refuse(`${layer.name} has no ${side} wiring to draw yet.`);
            const c = sheet(ctx, set, p);
            made = png(c, c.width, c.height, width);
            of = { screen: ctx.ref(layer), view: args.view };
        } else if (args.view === 'fiber-plan' || (!args.view && args.screen === undefined && r.viewMode === 'fiber-plan')) {
            if (args.screen !== undefined) ctx.refuse('The Fiber Plan is of the whole show. Leave screen out.');
            await app._hardwareReady();
            try { await app._fpPreloadSprites(); } catch (_) { /* drawn as boxes then */ }
            const c = app.fiberPlanPicture(width);
            if (!c) ctx.refuse('Nothing stands on the Fiber Plan yet: no processor and no breakout box has fiber.');
            made = png(c, c.width, c.height, width);
            of = { view: 'fiber-plan' };
        } else if (args.screen !== undefined) {
            const layer = ctx.screen(args.screen);
            if (args.view === '3d') ctx.refuse('One screen by itself is not drawn in 3D. Leave screen out, or pick another view.');
            const view = args.view || app.screenPngView();
            let drawn;
            try { drawn = app.renderScreenPng(layer, view); } catch (err) { ctx.refuse(lrdI18n.toEnglish(String((err && err.message) || err))); }
            const bits = await loaded(drawn.blob);
            made = png(bits, drawn.width, drawn.height, width);
            of = { screen: ctx.ref(layer), view, full_size: [drawn.width, drawn.height] };
        } else if (args.view === '3d' || (!args.view && r.viewMode === '3d')) {
            let drawn;
            try {
                drawn = await app.stage3dPngRender({ view: 'current', width, height: Math.round(width * 9 / 16), background: 'view' });
            } catch (err) { ctx.refuse(lrdI18n.toEnglish(String((err && err.message) || err))); }
            made = png(await loaded(drawn.blob), drawn.width, drawn.height, width);
            of = { view: '3d' };
        } else {
            if (args.view && args.view !== r.viewMode) ctx.refuse('Another tab is drawn one screen at a time: send screen too.');
            if (!WALL.includes(r.viewMode)) ctx.refuse(`There is no picture of the ${r.viewMode} tab. Send a screen, or another view.`);
            r.render();
            made = png(r.canvas, r.canvas.width, r.canvas.height, width);
            of = { view: r.viewMode };
        }
        if (!made.data) ctx.refuse('The picture could not be made.');
        return { ...of, width: made.width, height: made.height, image: { data: made.data, mimeType: 'image/png' } };
    },
};

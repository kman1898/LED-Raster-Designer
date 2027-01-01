// The paperwork (src/assistant_areas/paperwork.py): the pull sheet, and
// pictures. Written as app-assistant.js says.

const WALL = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging', 'idm'];
const TAB_WORDS = { 'fiber-plan': 'Fiber Plan' };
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

export const tools = {
    get_pull_sheet(args, ctx) {
        const app = ctx.app;
        const sheet = app.buildPullSheet();
        const row = (r) => ({ type: app.pullTypeText(r.type), length: r.length, qty: r.qty, label: r.label || '', notes: r.notes || '' });
        const unit = app.cableUnit() === 'm' ? 'meters' : 'feet';
        if (args.position === undefined && args.part !== 'positions') return { unit, ...ctx.page(sheet.totals, args, 'rows', row) };
        const at = args.position === undefined ? sheet.positions
            : [ctx.find(sheet.positions.map(p => ({ ...p, id: p.key })), args.position, 'position')];
        const rows = at.flatMap(p => p.rows.map(r => ({ position: p.name, ...row(r) })));
        return { unit, ...ctx.page(rows, args, 'rows') };
    },

    async get_picture(args, ctx) {
        const app = ctx.app;
        const r = window.canvasRenderer;
        const width = args.width || 1200;
        let made, of;
        if (args.screen !== undefined) {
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
            if (!WALL.includes(r.viewMode)) {
                ctx.refuse(`There is no picture of the ${TAB_WORDS[r.viewMode] || r.viewMode} tab. Read it with the fiber tools, or send a screen.`);
            }
            r.render();
            made = png(r.canvas, r.canvas.width, r.canvas.height, width);
            of = { view: r.viewMode };
        }
        if (!made.data) ctx.refuse('The picture could not be made.');
        return { ...of, width: made.width, height: made.height, image: { data: made.data, mimeType: 'image/png' } };
    },
};

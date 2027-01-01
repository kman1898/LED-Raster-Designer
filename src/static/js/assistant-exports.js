// The files the app saves (src/assistant_areas/exports.py), made by its own
// exports. A tool sends no path: the files go into the folder the app's own
// Save window starts in for this show (show_file.py export_start), and the
// person is asked before one there is written over. Written as
// app-assistant.js says.

const WALL = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging'];
const words = (err) => lrdI18n.toEnglish(String((err && err.message) || err));

// The files `make` saves, kept in hand: the app's own exports hand them to
// saveBlobWithPicker, which asks here first (app._exportsTaken). What the app
// says on screen on the way goes in the answer.
async function filesOf(ctx, make) {
    const app = ctx.app;
    const files = [], said = [];
    const at = app.historyIndex;
    const end = app._assistantHold(said);
    app._exportsTaken = (file) => { files.push(file); };
    try {
        await make();
    } catch (err) {
        ctx.refuse(`The app could not make that: ${[...new Set([...said, words(err)])].join(' ')}`);
    } finally {
        delete app._exportsTaken;
        end();
    }
    // (a binder writes its revision in the list the first time it is made)
    if (app.historyIndex > at) app.history[app.historyIndex].action = `Assistant: ${app.history[app.historyIndex].action}`;
    // (two screens of one name: two files)
    const names = new Set();
    for (const f of files) {
        const [, stem, ext] = f.filename.match(/^(.*?)(\.[^.]*)?$/);
        for (let n = 2; names.has(f.filename.toLowerCase()); n++) f.filename = `${stem} (${n})${ext || ''}`;
        names.add(f.filename.toLowerCase());
    }
    if (!files.length) ctx.refuse(said.length ? [...new Set(said)].join(' ') : 'The app made no file.');
    return { files, warnings: [...new Set(said)] };
}

async function send(file, over) {
    const body = new FormData();
    body.append('name', file.filename);
    if (over) body.append('over', '1');
    body.append('file', file.blob, file.filename);
    return (await fetch('/api/assistant/export', { method: 'POST', body })).json();
}

// The files written, those already there only once the person allowed it.
async function write(ctx, { files, warnings }) {
    const app = ctx.app;
    const { folder } = await (await fetch('/api/assistant/export')).json();
    if (!folder) noFolder(ctx);
    const written = [];
    // (asked before anything is written, so a no leaves the folder as it was)
    const names = new Set((await (await fetch('/api/assistant/export/there', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names: files.map(f => f.filename) }) })).json()).there);
    if (names.size) {
        await ctx.ask('overwrite', _t('Save over {names} in {folder}?', { names: _tList([...names]), folder }));
    }
    for (const f of files) {
        const r = await send(f, names.has(f.filename));
        if (!r.ok) {
            ctx.refuse(`${f.filename} was not saved. ${r.error || ''}`.trim()
                + (written.length ? ` These were: ${written.map(w => w.file).join(', ')}.` : ''));
        }
        written.push({ file: f.filename, bytes: f.blob.size });
    }
    app._toast(_tn('An assistant exported {n} file to {folder}.', 'An assistant exported {n} files to {folder}.', written.length, { folder }), false, 5000);
    return { saved: true, folder, files: written, ...(warnings.length ? { the_app_says: warnings } : {}) };
}

function noFolder(ctx) {
    ctx.refuse('The app has no folder for this show\'s exports yet: the show was never saved or exported on this computer. '
        + 'Ask the person to save the show, or to export once by hand; after that it can be done from here.');
}

async function ready(ctx) {
    const modal = document.getElementById('export-modal');
    if (modal && modal.style.display === 'block') ctx.refuse('The person has the Export window open. Ask them to close it, then try again.');
    const { folder } = await (await fetch('/api/assistant/export')).json();
    if (!folder) noFolder(ctx);
    await ctx.app._hardwareReady();
}

// The Export dialog's controls as an export reads them, put back after.
async function withControls(values, run) {
    const was = Object.keys(values).map(id => document.getElementById(id)).filter(Boolean)
        .map(el => [el, el.type === 'checkbox' ? 'checked' : 'value', el.type === 'checkbox' ? el.checked : el.value]);
    try {
        for (const [el, prop] of was) el[prop] = values[el.id];
        return await run();
    } finally {
        was.forEach(([el, prop, v]) => { el[prop] = v; });
    }
}

export const tools = {
    async export_files(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const name = (args.name || app.project.name || 'Project').trim();
        const ways = {
            pull_sheet: () => app.exportPullSheet(name),
            async binder() {
                app.seedBinderChoicesIfNew();
                const opts = { ...app.readBinderOptions(), scope: { kind: 'show' } };
                if (app.fiberCodePrints(opts)) {
                    await app._loadFiberCodeInfo();
                    const why = app.fiberCodeIpProblem(opts.fiberCodeIp || app._fiberCodeOwnIp());
                    if (why) throw new Error(why);
                }
                return app.exportBinder(name, { opts });
            },
            cable_labels: () => app.exportCableLabels('pdf'),
            cable_labels_sheet: () => app.exportCableLabels('csv'),
            obj: () => app.exportObj(name),
            'resolume-xml': () => app.exportResolumeXml(name),
        };
        return write(ctx, await filesOf(ctx, ways[args.what]));
    },

    async export_pictures(args, ctx) {
        const app = ctx.app;
        await ready(ctx);
        const name = (args.name || app.project.name || 'Project').trim();
        const format = args.format || 'png';
        const views = args.views || ['pixel-map'];
        if (args.screens || args.where) {
            if (format !== 'png') ctx.refuse('format: one screen by itself is saved as png only.');
            if (args.canvases) ctx.refuse('canvases and screens were both sent. Send one of them.');
            if (views.includes('3d')) ctx.refuse('views: one screen by itself is not drawn in 3D.');
            const list = ctx.screens(args);
            if (!list.length) ctx.refuse('No screen fits that filter.');
            return write(ctx, await filesOf(ctx, async () => {
                for (const layer of list) {
                    for (const view of views) {
                        app._exportsTaken({ filename: app.screenPngFileName(layer, view), blob: app.renderScreenPng(layer, view).blob });
                    }
                }
            }));
        }
        if (views.includes('3d')) {
            if (views.length > 1 || format !== 'png') ctx.refuse('views: 3d is a picture of its own, and a png. Send it by itself.');
            const opts = { view: args.look_from || 'current', width: args.width || 1920, height: args.height || 1080,
                           background: args.transparent ? 'transparent' : 'view' };
            return write(ctx, await filesOf(ctx, async () => {
                await app.stage3dPngCheck(opts);
                await app.exportStage3dPng(name, opts);
            }));
        }
        const all = app.project.canvases || [];
        const ids = args.canvases ? [...new Set(args.canvases.map(c => ctx.find(all, c, 'canvas').id))]
            : all.length ? all.filter(c => c.visible !== false).map(c => c.id) : [null];
        if (!ids.length) ctx.refuse('Every canvas is hidden. Say which: canvases.');
        return write(ctx, await filesOf(ctx, () => {
            app.populateExportCanvasesList();
            app.loadExportSuffixesToUI();
            return withControls({ ...(args.transparent === undefined ? {} : { 'export-transparent-bg': args.transparent }), 'export-scale': String(args.scale || 1),
                                  'export-psd-layers': args.psd_elements ? 'elements' : 'screens' },
                () => app.performExport(name, format, views.filter(v => WALL.includes(v)), ids));
        }));
    },
};

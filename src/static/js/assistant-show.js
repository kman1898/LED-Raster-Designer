// The show itself (src/assistant_areas/show.py): what is open, saving it,
// and the undo history. Written as app-assistant.js says.

// The screens one step of the history unlocks, going from `now` to `then`.
function unlocks(now, then) {
    const was = new Map(((then && then.layers) || []).map(l => [l.id, l]));
    return ((now && now.layers) || []).filter(l => l.locked && was.has(l.id) && !was.get(l.id).locked).map(l => l.name);
}

async function step(ctx, args, way) {
    const app = ctx.app;
    const done = [];
    for (let i = 0; i < (args.steps || 1); i++) {
        const to = app.historyIndex + (way === 'undo' ? -1 : 1);
        if (to < 0 || to >= app.history.length) break;
        const names = unlocks(app.project, app.history[to].project);
        if (names.length) {
            const why = `the next step would unlock ${names.join(', ')}. Unlock only if the person asks for it, with set_screens_locked.`;
            if (!done.length) ctx.refuse(`Nothing was ${way === 'undo' ? 'undone' : 'put back'}: ${why}`);
            return { [way === 'undo' ? 'undone' : 'redone']: done, stopped: why };
        }
        const what = app.history[way === 'undo' ? app.historyIndex : to].action;
        app[way]();
        await ctx.settled();
        if (app.historyIndex !== to) ctx.refuse(`The app did not ${way} that step.`);
        done.push(what);
    }
    if (!done.length) ctx.refuse(`There is nothing to ${way}.`);
    return { [way === 'undo' ? 'undone' : 'redone']: done };
}

const LATE = 'The person did not answer within a minute, so nothing was done. Ask them, then try again.';

// The open show is about to make room for another: the person allows it, and
// is offered a save of what is not saved.
async function makeRoom(ctx, what, question) {
    const app = ctx.app;
    await ctx.ask(what, question);
    if (app.projectHasUnsavedChanges()) {
        app._assistantWaits(ctx.call);
        const answer = await app._askAboutChanges(what, { timeout: 60000, timeoutValue: 'late' });
        if (answer === 'late') ctx.refuse(LATE);
        if (answer === 'cancel') ctx.refuse('The person wants to stay with the open show. Nothing was done.');
        if (answer === 'save') await saveFirst(ctx);
    }
    // (an answer that came after the call was given up on)
    if (ctx.call.dropped) ctx.refuse('That took too long, so nothing was done. Try again.');
    await ctx.settled();
}

// Over the show's own file, or where the person says in the Save window.
async function saveFirst(ctx) {
    const { path } = await (await fetch('/api/assistant/show-file')).json();
    let why = '';
    if (path) {
        const said = await (await fetch('/api/assistant/show-file', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) })).json();
        if (said.ok) return;
        why = ` ${said.error || ''}`;
    } else {
        ctx.app._assistantWaits(ctx.call);
        ctx.app._assistantWaits(ctx.call);
        const saved = await ctx.app.saveProjectToFile();
        if (saved && saved.saved) return;
    }
    ctx.refuse(`The open show was not saved, so it stays open.${why}`);
}

// Recent Files as its menu lists them.
const recent = (app) => {
    const list = app.getRecentFiles();
    const names = app.recentFileLabels(list);
    return list.map((file, i) => ({ id: app.recentFileKey(file), name: names[i], file }));
};

const opened = (app) => ({ name: app.project.name || '', screens: app.project.layers.filter(l => (l.type || 'screen') === 'screen').length });

export const tools = {
    list_recent_shows(args, ctx) {
        return ctx.page(recent(ctx.app), args, 'shows', s => ({
            id: s.id, name: s.name, screens: s.file.screenCount,
            last_used: new Date(s.file.timestamp || s.file.savedAt || 0).toISOString(),
            ...(s.file.path ? { file: s.file.path } : { a_copy_kept_in_the_app: true }) }));
    },

    async open_recent_show(args, ctx) {
        const app = ctx.app;
        const show = ctx.find(recent(app), args.show, 'show in Recent Files');
        if (show.file.path) {
            const read = await app.nativeReadFile(show.file.path);
            if (read.missing) ctx.refuse(`${show.name} is not at ${show.file.path} any more: it was moved, renamed or deleted. Ask the person where it is.`);
            if (!read.ok) ctx.refuse(`${show.name} could not be read: ${lrdI18n.toEnglish(String(read.error))}`);
        }
        await makeRoom(ctx, 'open', _t('Open {name} in place of this show?', { name: show.name }));
        if (!(await app.openRecentFile(show.file))) ctx.refuse(`${show.name} did not open. The app says why on screen.`);
        await ctx.settled();
        return { opened: true, ...opened(app) };
    },

    async start_new_show(args, ctx) {
        const app = ctx.app;
        await makeRoom(ctx, 'new', _t('Start a new show in place of this one?'));
        const before = app.project;
        await app.startNewProject({ pick: false });
        if (app.project === before) ctx.refuse('The new show was not started.');
        app.closeStartPage();
        await ctx.settled();
        return { started: true, ...opened(app) };
    },

    async get_show(args, ctx) {
        const app = ctx.app;
        const p = app.project;
        const { path } = await (await fetch('/api/assistant/show-file')).json();
        return lrdI18n.within('en', () => ({
            name: p.name || '',
            file: path,
            unsaved_changes: app.projectHasUnsavedChanges(),
            screens: ctx.allScreens.length,
            locked_screens: ctx.allScreens.filter(l => app._layerLocked(l)).length,
            other_layers: ctx.layers.length - ctx.allScreens.length,
            canvases: (p.canvases || []).map(c => ({
                ...ctx.ref(c), width: c.raster_width, height: c.raster_height, hidden: c.visible === false,
                screens: ctx.allScreens.filter(l => l.canvas_id === c.id).length })),
            groups: (p.groups || []).map(g => ({ ...ctx.ref(g), screens: (g.layer_ids || []).length })),
            processors: (app._processorsResolved || []).map(q => ({ id: q.id, name: app._bProcessorTitle(q) })),
            distros: (p.distros || []).map(d => ctx.ref(d)),
            cable_length_unit: app.cableUnit() === 'm' ? 'meters' : 'feet',
            tab: window.canvasRenderer.viewMode,
            picked_screens: [...(app.selectedLayerIds || [])].map(id => ctx.ref(ctx.layers.find(l => l.id === id))).filter(Boolean),
        }));
    },

    async save_show(args, ctx) {
        const { path } = await (await fetch('/api/assistant/show-file')).json();
        if (!path) {
            ctx.refuse('This show has no file yet, or its folder is not there. Ask the person to save it once with File, Save; '
                + 'after that it can be saved from here.');
        }
        await ctx.ask('save', _t('Save the show over {path}?', { path }));
        const said = await (await fetch('/api/assistant/show-file', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) })).json();
        if (!said.ok) ctx.refuse(`The show was not saved. ${said.error || ''}`.trim());
        ctx.app._toast(_t('An assistant saved the show.'), false, 4000);
        return { saved: true, file: said.path };
    },

    undo: async (args, ctx) => step(ctx, args, 'undo'),
    redo: async (args, ctx) => step(ctx, args, 'redo'),

    get_history(args, ctx) {
        const { history, historyIndex } = ctx.app;
        const steps = history.map((h, i) => ({ action: h.action, at: new Date(h.timestamp).toISOString(),
                                               ...(i > historyIndex ? { undone: true } : {}) }));
        // (the first entry is the show as it was opened, no step)
        return { steps: steps.slice(1).reverse().slice(0, args.limit || 20), can_undo: historyIndex, can_redo: history.length - 1 - historyIndex };
    },
};

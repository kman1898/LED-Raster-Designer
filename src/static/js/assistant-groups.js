// Screen groups (src/assistant_areas/groups.py): the list, making, changing
// and taking apart. Written as app-assistant.js says.
import { count, pick, same } from './app-assistant-hand.js';

const TABS = { pixel_map: 'pixel-map', cabinet_id: 'cabinet-id', show_look: 'show-look', data: 'data-flow', power: 'power', header_footer: 'rigging' };
const SETTING = { processorType: 'processor type', bitDepth: 'bit depth', frameRate: 'frame rate', lowLatency: 'low latency',
                  powerVoltage: 'voltage', powerAmperage: 'amperage' };

const groups = (ctx) => (ctx.app.project.groups || []);
const group = (ctx, wanted) => ctx.find(groups(ctx), wanted, 'screen group');

// The settings these screens do not share, or a refusal that names them.
// `from` is the screen whose figures the call says to take.
function agree(ctx, screens, from) {
    const { ok, conflicts } = ctx.app.validateGroupSettings(screens);
    if (ok) return null;
    if (from === undefined) {
        ctx.refuse(`These screens differ in ${Object.entries(conflicts).map(([k, v]) => `${SETTING[k] || k} (${v.join(', ')})`).join('; ')}. `
            + 'A group shares them. Ask the person which to keep, and name the screen that has it in settings_from.');
    }
    const source = ctx.screen(from);
    if (!screens.includes(source)) ctx.refuse(`settings_from: ${source.name} is not one of the screens of this group.`);
    return source;
}

// Runs a grouping, and answers the app's own Match Settings window the way
// the call said to.
async function withSettings(ctx, from, work) {
    const app = ctx.app;
    const done = work();
    await ctx.settled();
    if (app._groupSettingsResolve) {
        if (!from) { app.closeGroupSettingsDialog(null); ctx.refuse('The app asks which settings these screens should share. Name a screen in settings_from.'); }
        const row = (k) => document.querySelector(`#group-settings-conflicts .group-settings-select[data-field="${k}"]`);
        for (const k of app.GROUP_SHARED_SETTINGS) {           // the processor first: it decides what the others may be
            const at = ((app._groupSettingsChoices || {})[k] || []).findIndex(v => same(v, app._groupSettingValueOf(from, k)));
            if (!row(k) || at < 0) continue;
            row(k).value = String(at);
            row(k).dispatchEvent(new Event('change', { bubbles: true }));
        }
        app._confirmGroupSettingsDialog();
    }
    const out = await done;
    await ctx.settled();
    return out;
}

const inIt = (ctx, id) => ctx.app.getGroupMembers(ctx.app.resolveGroup(id)).map(l => l.id);

export const tools = {
    list_groups(args, ctx) {
        const app = ctx.app;
        return ctx.page(groups(ctx), args, 'groups', g => {
            const of = app.getGroupMembers(g);
            const t = app.getGroupTotals(g);
            return {
                ...ctx.ref(g), screens: of.map(l => ctx.ref(l)), ...(of.some(l => l.locked) ? { locked: true } : {}),
                route_data_as_one: g.routeDataAsOne !== false && app._groupCanRouteDataAsOne(g),
                names_shown: Object.fromEntries(Object.entries(TABS).map(([k, v]) => [k, app.groupNameDisplayFor(v, g)])),
                totals: { cabinets: t.cabinets, pixels: t.pixels, weight_kg: Math.round(t.weightKg * 10) / 10, watts: Math.round(t.watts),
                          data_ports: t.portsPrimary, circuits: t.circuits },
            };
        });
    },

    make_groups(args, ctx) {
        const app = ctx.app;
        const named = new Set();
        const jobs = args.groups.map((g, i) => {
            const { list } = ctx.editable({ screens: g.screens });
            if (list.length < 2) ctx.refuse(`groups[${i}].screens: a group needs two screens or more.`);
            list.forEach(l => { if (named.has(l.id)) ctx.refuse(`${l.name} is named in two groups.`); named.add(l.id); });
            const canvases = new Set(list.map(l => l.canvas_id));
            if (canvases.size > 1) ctx.refuse(`groups[${i}]: the screens of a group are on one canvas. Move them first (move_screens_to_canvas).`);
            return { list, name: g.name, from: agree(ctx, list, g.settings_from) };
        });
        const items = jobs.map(j => ({ ...(j.name ? { name: j.name } : {}), screens: j.list.map(l => l.name),
                                       ...(j.from ? { settings_from: j.from.name } : {}) }));
        return {
            label: `Group ${items.length === 1 ? count(jobs[0].list.map(l => ctx.ref(l))) : `screens into ${items.length} groups`}`, items, refused: [],
            async apply() {
                for (let i = 0; i < jobs.length; i++) {
                    const ids = jobs[i].list.map(l => l.id);
                    pick(ctx, jobs[i].list);
                    const id = await withSettings(ctx, jobs[i].from, () => app.groupSelectedLayers());
                    if (!id || !same(inIt(ctx, id).sort(), ids.slice().sort())) ctx.refuse(`The app did not group ${jobs[i].list.map(l => l.name).join(', ')}.`);
                    if (jobs[i].name) { await app.renameGroup(id, jobs[i].name); await ctx.settled(); }
                    Object.assign(items[i], ctx.ref(app.resolveGroup(id)));
                }
            },
        };
    },

    update_groups(args, ctx) {
        const app = ctx.app;
        const jobs = args.updates.map((u, i) => {
            const add = u.add ? ctx.editable({ screens: u.add }).list : [];
            const remove = u.remove ? ctx.editable({ screens: u.remove }).list : [];
            const g = group(ctx, u.group);
            const members = app.getGroupMembers(g);
            if (members.some(l => app._layerLocked(l))) ctx.refuseLocked(members.filter(l => l.locked));
            const off = remove.find(l => l.group_id !== g.id);
            if (off) ctx.refuse(`updates[${i}].remove: ${off.name} is not in ${g.name}.`);
            const joins = add.filter(l => l.group_id !== g.id);
            const from = joins.length ? agree(ctx, members.concat(joins), u.settings_from) : null;
            const change = {};
            if (u.name !== undefined && u.name.trim() !== g.name) change.name = [g.name, u.name.trim()];
            if (joins.length) change.add = joins.map(l => l.name);
            if (remove.length) change.remove = remove.map(l => l.name);
            if (u.route_data_as_one !== undefined && u.route_data_as_one !== (g.routeDataAsOne !== false)) {
                change.route_data_as_one = [g.routeDataAsOne !== false, u.route_data_as_one];
            }
            Object.entries(u.names_shown || {}).forEach(([k, v]) => {
                const was = app.groupNameDisplayFor(TABS[k], g);
                if (was !== v) change[`names_shown.${k}`] = [was, v];
            });
            return { id: g.id, g, u, joins, remove, from, change };
        });
        const items = jobs.filter(j => Object.keys(j.change).length).map(j => ({ ...ctx.ref(j.g), change: j.change }));
        return {
            label: `Change ${count(items, 'group')}`, items, refused: [],
            async apply() {
                for (const { id, u, joins, remove, from, change } of jobs) {
                    const g = () => app.resolveGroup(id);
                    if (joins.length) {
                        pick(ctx, joins);
                        const ok = await withSettings(ctx, from, () => app.addSelectedToGroup(id));
                        if (!ok || joins.some(l => !inIt(ctx, id).includes(l.id))) ctx.refuse(`The app did not add ${joins.map(l => l.name).join(', ')}.`);
                    }
                    if (change.name) { await app.renameGroup(id, u.name); await ctx.settled(); }
                    if (change.route_data_as_one) {
                        if (u.route_data_as_one && !app._groupCanRouteDataAsOne(g())) {
                            ctx.refuse(`${g().name} cannot run as one screen: its cabinets differ, or one of its screens is wired by hand.`);
                        }
                        await app.toggleGroupRouteDataAsOne(id);
                        await ctx.settled();
                    }
                    for (const [k, v] of Object.entries(u.names_shown || {})) {
                        if (app.groupNameDisplayFor(TABS[k], g()) === v) continue;
                        pick(ctx, app.getGroupMembers(g()));
                        document.querySelector(`.name-display-btn[data-name-view="${TABS[k]}"][data-name-display="${v}"]`).click();
                        await ctx.settled();
                        if (app.groupNameDisplayFor(TABS[k], g()) !== v) ctx.refuse(`The app did not change the names of ${g().name}.`);
                    }
                    if (remove.length) {
                        pick(ctx, remove);
                        if (!await app.removeSelectedFromGroup(id)) ctx.refuse(`The app did not take ${remove.map(l => l.name).join(', ')} out.`);
                        await ctx.settled();
                    }
                }
            },
        };
    },

    ungroup(args, ctx) {
        const app = ctx.app;
        if (!!args.groups === !!args.screens) ctx.refuse('Send groups, or screens that are in them.');
        const list = args.groups ? args.groups.map(g => group(ctx, g))
            : ctx.editable({ screens: args.screens }).list.map(l => app.getGroupOfLayer(l) || ctx.refuse(`${l.name} is in no group.`));
        const all = [...new Set(list)];
        const held = all.flatMap(g => app.getGroupMembers(g)).filter(l => l.locked);
        if (held.length) ctx.refuseLocked(held);
        const items = all.map(g => ({ ...ctx.ref(g), screens: app.getGroupMembers(g).map(l => l.name) }));
        return {
            label: `Ungroup ${count(items, 'group')}`, items, refused: [],
            async apply() {
                for (const i of items) {
                    await app.ungroupSelectedLayers(i.id);
                    await ctx.settled();
                    if (app.resolveGroup(i.id)) ctx.refuse(`The app did not ungroup ${i.name}.`);
                }
            },
        };
    },
};

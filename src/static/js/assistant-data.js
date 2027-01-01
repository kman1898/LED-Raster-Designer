// A screen's data (src/assistant_areas/data.py): its Data Settings, its
// ports, and the ports drawn by hand. Written as app-assistant.js says.
//
// The settings go through the fields of Data Settings, as Screen Info's do
// in assistant-screens.js: picked, set, and read back. A port is drawn the
// way a person clicks it, cabinet by cabinet (addPanelToCustomPath), so the
// app's own rules for a wired cabinet and a full port are the ones met.
import { portWords, span } from './hardware-tree.js';

const el = (id) => document.getElementById(id);
const pick = (id, value) => {
    el(id).value = String(value);
    el(id).dispatchEvent(new Event('change', { bubbles: true }));
};
const typeOf = (l) => l.processorType || 'novastar-armor';
const RATES = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 72, 100, 120, 144, 150, 180, 192, 200, 240, 250];
function ratesOf(app, type) {
    const published = app.publishedFrameRates(type);
    return published ? RATES.filter(r => published.has(Math.round(r))) : RATES;
}

// Each setting: how it reads off a screen, and how a hand sets it on the
// screens picked. In the order they go in: the type decides what the two
// after it may be.
const SETTINGS = {
    processor_type: [typeOf, (app, v) => pick('processor-type', v)],
    bit_depth: [l => l.bitDepth || 8, (app, v) => pick('bit-depth', v)],
    frame_rate: [l => l.frameRate || 60, (app, v) => pick('frame-rate', v)],
    low_latency: [l => !!l.lowLatency, (app, v) => { el('low-latency').checked = v; el('low-latency').dispatchEvent(new Event('change', { bubbles: true })); }],
    pattern: [l => l.flowPattern || 'tl-h', (app, v) => document.querySelector(`.flow-pattern-btn:not(.power-flow-pattern-btn)[data-pattern="${v}"]`).click()],
    mapping: [l => l.portMappingMode || 'organized', (app, v) => el(`mapping-${v}`).click()],
    port_order: [(l, app) => app.portNumberOrderOf(l), (app, v) => el(`port-number-${v}`).click()],
    port_names: [l => l.portLabelTemplatePrimary || 'P#', (app, v) => pick('port-label-template-primary', v)],
    backup_port_names: [l => l.portLabelTemplateReturn || 'R#', (app, v) => pick('port-label-template-return', v)],
    jumper_vertical: [(l, app) => app.screenJumperLengths(l).data.v, (app, v) => pick('data-jump-v', v === null ? '' : v)],
    jumper_horizontal: [(l, app) => app.screenJumperLengths(l).data.h, (app, v) => pick('data-jump-h', v === null ? '' : v)],
};
const placedOf = (app, layer) => ((app._assignment && app._assignment.screens) || []).find(s => s.layerId === String(layer.id));
const live = (app, id) => app.project.layers.find(l => l.id === id);

// The cabinets of one port in order: [{ layer, panel }].
const steps = (app, layer, n) => (app.isCustomFlow(layer) ? app._customRunHits(layer, 'data', n) : app._runSeedHits(layer, 'data', n));
const at = (p) => `R${p.row + 1}C${p.col + 1}`;

// Steps as draw_ports takes them: a straight line is one entry.
function lines(owner, hits) {
    const out = [];
    hits.forEach(({ layer, panel }) => {
        const last = out[out.length - 1];
        const step = last && last.layer === layer && [panel.row - last.to.row, panel.col - last.to.col];
        const near = step && Math.abs(step[0]) + Math.abs(step[1]) === 1;
        if (near && (!last.step || (last.step[0] === step[0] && last.step[1] === step[1]))) {
            last.to = panel;
            last.step = step;
        } else out.push({ layer, from: panel, to: panel, step: null });
    });
    return out.map(r => `${r.layer === owner ? '' : `${r.layer.name} `}${at(r.from)}${r.from === r.to ? '' : `-${at(r.to)}`}`);
}

function sayPort(app, layer, scr, n, args) {
    const p = ((scr && scr.ports) || []).find(x => x.number === n);
    const hits = steps(app, layer, n);
    const stats = hits.length ? window.canvasRenderer.getPortLoadStats(layer, hits.map(h => h.panel)) : null;
    const on = p && p.cardId ? portWords(app, p.cardId, p.port) : null;
    return {
        port: n, plugged_in: on ? { on: on.unit.name, port: on.port, name: p.label } : null,
        ...(on && p.returnLabel ? { backup_end: p.returnLabel } : {}), cabinets: hits.length,
        ...(stats ? { load_percent: stats.shown, ...(stats.state === 'over' ? { over: true } : {}) } : {}),
        ...(app.isRunOverridden(layer, 'data', n) ? { drawn: true } : {}),
        ...(args.with_cabinets ? { runs: lines(layer, hits) } : {}),
    };
}

function sayScreen(ctx, layer, args) {
    const app = ctx.app;
    const scr = placedOf(app, layer);
    const source = app.mirrorSourceOf(layer);
    const group = app.getGroupOfLayer(layer);
    const needs = app.getLayerPortsRequired(layer);
    const unwired = app.clearedUnwiredHits(layer, 'data').length;
    return {
        ...ctx.ref(layer), ...Object.fromEntries(Object.entries(SETTINGS).map(([k, [read]]) => [k, read(layer, app)])),
        ...(group ? { group: group.name, group_as_one: group.routeDataAsOne !== false } : {}),
        ...(source ? { mirror_of: source.name } : {}), ports_needed: needs,
        ...(unwired ? { cabinets_with_no_port: unwired } : {}),
        ports: Array.from({ length: needs }, (_, i) => sayPort(app, layer, scr, i + 1, args)),
    };
}

// Values a processor type does not have, said before anything is set: the
// app itself would move the setting to the nearest it has.
function checkSet(ctx, list, set) {
    const app = ctx.app;
    list.forEach(l => {
        const type = set.processor_type || typeOf(l);
        const allowed = (key, now, offered) => {
            const v = set[key] === undefined ? now : set[key];
            if (offered.includes(v)) return;
            ctx.refuse(set[key] === undefined
                ? `${l.name} is at ${key} ${v}, which ${type} does not have. Send ${key} too, one of ${offered.join(', ')}.`
                : `${key}: ${v} was sent; ${type} takes ${offered.join(', ')}.`);
        };
        if (set.processor_type || set.bit_depth) allowed('bit_depth', l.bitDepth || 8, app.getSupportedBitDepths(type));
        if (set.processor_type || set.frame_rate) allowed('frame_rate', l.frameRate || 60, ratesOf(app, type));
        if (set.low_latency && !app.getLowLatencyProfile(type)) ctx.refuse(`low_latency: ${type} has none.`);
        if (set.pattern && app.isCustomFlow(l)) ctx.refuse(`${l.name} is drawn by hand, so a pattern does not change it. Use clear_drawn_ports with to "automatic" first.`);
        // (its own cables are all a mirror does not take from the other)
        if (set.mirror_of === undefined && app.mirrorSourceOf(l) && !Object.keys(set).every(k => k.startsWith('jumper_'))) ctx.refuse(lrdI18n.toEnglish(app._mirrorErrorText(l)));
    });
}

// What a screen to mirror `source` has other than it, where the app would
// ask to match them: refused unless the call said so.
function mirrorDiffers(ctx, layer, source, set) {
    const app = ctx.app;
    const no = app._mirrorDropRefusal(layer, source);
    if (no) ctx.refuse(no);
    const taken = ['processor_type', 'bit_depth', 'frame_rate', 'low_latency', 'pattern', 'mapping', 'port_order'].filter(k => set[k] !== undefined);
    if (taken.length) ctx.refuse(`A mirror takes ${taken.join(', ')} from the screen it copies. Leave ${taken.length === 1 ? 'it' : 'them'} out.`);
    const differs = app._mirrorSettingDifferences(source, layer);
    if (differs.length && !set.match) {
        ctx.refuse(`${layer.name} cannot mirror ${source.name} while their settings differ: ${differs.join('; ')}. `
            + `Tell the person; match: true gives ${layer.name} the settings of ${source.name} first.`);
    }
    return differs;
}

// "SL 2 R1C1-R1C8" as cabinets of the owner's wall: [{ layer, panel }].
function cabinetsOf(ctx, owner, entries) {
    const app = ctx.app;
    const scope = app.getPathScopeLayers(owner);
    const out = entries.flatMap(text => {
        const m = /^(?:(.+?)\s+)?R(\d+)C(\d+)(?:\s*-\s*R(\d+)C(\d+))?$/i.exec(text.trim());
        if (!m) ctx.refuse(`cabinets: "${text}" was sent. Write "R1C1", or "R1C1-R1C8" for a straight line.`);
        const layer = m[1] ? ctx.find(scope, m[1], 'screen on this wall') : owner;
        const [r1, c1, r2, c2] = [m[2], m[3], m[4] || m[2], m[5] || m[3]].map(n => Number(n) - 1);
        if (r1 !== r2 && c1 !== c2) ctx.refuse(`cabinets: "${text}" is not one straight line. Send a line for each row or column.`);
        const n = Math.max(Math.abs(r2 - r1), Math.abs(c2 - c1));
        if (Math.max(r1, r2) >= layer.rows || Math.max(c1, c2) >= layer.columns) ctx.refuse(`cabinets: "${text}" goes past ${layer.name}, which is ${layer.rows} rows and ${layer.columns} columns.`);
        return Array.from({ length: n + 1 }, (_, i) => {
            const [row, col] = [r1 + Math.sign(r2 - r1) * i, c1 + Math.sign(c2 - c1) * i];
            return { layer, panel: (layer.panels || []).find(p => p.row === row && p.col === col) };
            // a hidden or blank cabinet takes no data: a line runs past it
        }).filter(h => h.panel && !app.isPanelDataDark(h.panel));
    });
    if (!out.length) ctx.refuse(`No cabinet of ${owner.name} that takes data is in ${entries.join(', ')}.`);
    return out;
}

// The cabinets clicked one by one on the port that is open, up to the first
// the app does not take; it says why.
const addSteps = (app, hits, drawn) => hits.every((h, i) => {
    const on = live(app, h.layer.id);
    app.addPanelToCustomPath(on.panels.find(x => x.row === h.panel.row && x.col === h.panel.col), on, { more: i < hits.length - 1 });
    return drawn() === i + 1;
});
// What the screen needs now, and the cabinets left with no port.
function sayDrawn(app, job) {
    const layer = live(app, job.id);
    job.item.ports_needed = app.getLayerPortsRequired(layer);
    const fed = new Set(app._dockBuildDataMap().keys());
    const dark = layer.panels.filter(x => !app.isPanelDataDark(x) && !fed.has(x)).length;
    if (dark) job.item.cabinets_with_no_port = dark;
}

const numbersOf = (l) => Object.keys(l.customPortPaths || {}).map(Number).filter(n => (l.customPortPaths[n] || []).length);

export const tools = {
    get_screen_data: (args, ctx) => ctx.page(ctx.screens(args), args, 'screens', l => sayScreen(ctx, l, args)),

    set_screen_data(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const { set } = args;
        if (!Object.keys(set).length) ctx.refuse('set is empty. Say what to change.');
        if (set.mirror_of !== undefined && list.length !== 1) ctx.refuse('mirror_of is for one screen at a time.');
        if (set.match && !set.mirror_of) ctx.refuse('match goes with mirror_of.');
        checkSet(ctx, list, set);
        const groups = set.group_as_one === undefined ? [] : [...new Set(list.map(l => app.getGroupOfLayer(l) || ctx.refuse(`${l.name} is in no group, so group_as_one does not fit it.`)))];
        const source = set.mirror_of === undefined ? undefined : set.mirror_of === null ? null : ctx.screen(set.mirror_of);
        const keys = Object.keys(SETTINGS).filter(k => set[k] !== undefined);
        const differs = source && app.mirrorSourceOf(list[0]) !== source ? mirrorDiffers(ctx, list[0], source, set) : [];
        const items = [];
        list.forEach(l => {
            const from_to = {};
            keys.forEach(k => { const was = SETTINGS[k][0](l, app); if (was !== set[k]) from_to[k] = [was, set[k]]; });
            const g = app.getGroupOfLayer(l);
            if (groups.length && (g.routeDataAsOne !== false) !== set.group_as_one) from_to.group_as_one = [!set.group_as_one, set.group_as_one];
            const now = app.mirrorSourceOf(l);
            if (source !== undefined && (now || null) !== source) from_to.mirror_of = [now ? now.name : null, source ? source.name : null];
            if (differs.length && from_to.mirror_of) from_to.matched = [differs, `the settings of ${source.name}`];
            if (Object.keys(from_to).length) items.push({ ...ctx.ref(l), from_to });
        });
        const needed = (l) => app.getLayerPortsRequired(l);
        return {
            label: items.length === 1 ? `Data settings of ${items[0].name}` : `Data settings of ${items.length} screens`,
            items, refused,
            async apply() {
                const before = new Map(items.map(i => [i.id, needed(live(app, i.id))]));
                const ids = items.filter(i => keys.some(k => i.from_to[k])).map(i => i.id);
                for (const k of keys.filter(x => items.some(i => i.from_to[x]))) {
                    app._assistantSelect({ ids, current: ids[0] });
                    app._assignmentError = null;
                    SETTINGS[k][1](app, set[k]);
                    await ctx.settled();
                    const kept = ids.map(id => live(app, id)).find(l => SETTINGS[k][0](l, app) !== set[k]);
                    if (kept) {
                        const why = app._assignmentError;
                        app._assignmentError = null;
                        ctx.refuse(why ? `${lrdI18n.toEnglish(String(why))} Nothing was changed.` : `The app kept ${kept.name} at ${k} ${SETTINGS[k][0](kept, app)}. Nothing was changed.`);
                    }
                }
                for (const g of groups.filter(x => (x.routeDataAsOne !== false) !== set.group_as_one)) {
                    await app.toggleGroupRouteDataAsOne(g.id);
                    await ctx.settled();
                }
                if (source !== undefined && items.length && items[0].from_to.mirror_of) {
                    const l = live(app, items[0].id);
                    await (differs.length ? app._mirrorMatchTo(l, live(app, source.id)) : app.setLayerMirror(l, source ? source.id : null));
                    await ctx.settled();
                }
                items.forEach(i => { i.ports_needed = needed(live(app, i.id)); if (before.get(i.id) !== i.ports_needed) i.ports_needed_before = before.get(i.id); });
            },
        };
    },

    draw_ports(args, ctx) {
        const app = ctx.app;
        const jobs = args.drawings.map(d => {
            const layer = ctx.screen(d.screen);
            if (app._layerLocked(layer)) ctx.refuseLocked([layer]);
            const mirror = app.mirrorSourceOf(layer) && app._mirrorErrorText(layer);
            if (mirror) ctx.refuse(lrdI18n.toEnglish(mirror));
            const seen = new Set();
            const ports = d.ports.map(p => ({ n: p.port, hits: cabinetsOf(ctx, layer, p.cabinets) })).sort((a, b) => a.n - b.n);
            ports.forEach(p => p.hits.forEach(h => {
                const k = app.getScopedPanelKey(h.layer.id, h.panel);
                if (seen.has(k)) ctx.refuse(`${h.layer.name} ${at(h.panel)} is in this drawing twice. A cabinet is on one port.`);
                seen.add(k);
            }));
            if (new Set(ports.map(p => p.n)).size !== ports.length) ctx.refuse(`${layer.name} has a port in this call twice.`);
            const custom = d.custom || app.isCustomFlow(layer);
            const have = new Set(custom ? numbersOf(layer) : [...app._allRunSeeds(layer, 'data').keys(), ...app.clearedRunNums(layer, 'data')]);
            if (custom) {
                const all = [...new Set([...have, ...ports.map(p => p.n)])].sort((a, b) => a - b);
                const gap = all.findIndex((n, i) => n !== i + 1);
                if (gap >= 0) ctx.refuse(`${layer.name} would have no port ${gap + 1}. Ports drawn by hand are numbered 1, 2, 3 with no gaps.`);
            } else {
                const odd = ports.find(p => !have.has(p.n));
                if (odd) ctx.refuse(`${layer.name} has port${have.size === 1 ? '' : 's'} ${span([...have])}, so there is no port ${odd.n} to draw. Send custom: true to draw the whole screen by hand, with as many ports as it takes.`);
            }
            return { id: layer.id, custom, ports, item: { ...ctx.ref(layer), ...(custom && !app.isCustomFlow(layer) ? { from_to: { custom: [false, true] } } : {}), drawn: ports.map(p => ({ port: p.n, cabinets: p.hits.length })) } };
        });
        return {
            label: jobs.length === 1 ? `Draw ports of ${jobs[0].item.name}` : `Draw ports of ${jobs.length} screens`,
            items: jobs.map(j => j.item), refused: [],
            async apply() {
                for (const j of jobs) {
                    const pickIt = () => { app._assistantSelect({ ids: [j.id], current: j.id }); app.customSelection.clear(); return live(app, j.id); };
                    let layer = pickIt();
                    if (j.custom && !app.isCustomFlow(layer)) {
                        app.toggleCustomFlowMode(true);
                        await ctx.settled();
                        layer = pickIt();
                    }
                    if (j.custom) j.ports.forEach(p => app.clearCustomRun(layer, 'data', p.n));
                    else {
                        const runs = app._allRunSeeds(layer, 'data');
                        const mine = j.ports.map(p => p.n).filter(n => runs.has(n));
                        if (mine.length) app.clearRuns(layer, 'data', mine);
                    }
                    for (const p of j.ports) {
                        layer = live(app, j.id);
                        if (j.custom) layer.customPortIndex = p.n;
                        else app._openClearedRun(layer, 'data', p.n, null);
                        const drawn = () => (live(app, j.id).customPortPaths[p.n] || []).length;
                        addSteps(app, p.hits, drawn);
                        await ctx.settled();
                        if (drawn() !== p.hits.length) ctx.refuse(`Port ${p.n} of ${j.item.name} took ${drawn()} of ${p.hits.length} cabinets. Nothing was changed.`);
                    }
                    if (!j.custom) app.endOverrideEdit();
                    await ctx.settled();
                    sayDrawn(app, j);
                }
            },
        };
    },

    redraw_ports_as_one(args, ctx) {
        const app = ctx.app;
        if (app._mergeRedrawLive()) ctx.refuse('The person is drawing several ports as one in the app. Wait until they are done.');
        const jobs = args.redraws.map(r => {
            const layer = ctx.screen(r.screen);
            const nums = [...new Set(r.ports)].sort((a, b) => a - b);
            const runs = nums.map(n => steps(app, layer, n));
            const freed = app._mergePickedCabinets(layer, nums);
            const held = [...new Set([layer, ...freed.map(h => h.layer)])].filter(l => app._layerLocked(l));
            if (held.length) ctx.refuseLocked(held);
            const mirror = app.mirrorSourceOf(layer) && app._mirrorErrorText(layer);
            if (mirror) ctx.refuse(lrdI18n.toEnglish(mirror));
            if (nums.length < 2) ctx.refuse(`${layer.name}: send two or more different ports.`);
            const none = nums.find((n, i) => !runs[i].length);
            if (none) ctx.refuse(`${layer.name} has no port ${none} with cabinets on it.`);
            const full = app._mergeCapacityRefusal(layer, nums, freed);
            if (full) ctx.refuse(lrdI18n.toEnglish(full));
            const hits = r.cabinets ? cabinetsOf(ctx, layer, r.cabinets) : runs.flat();
            return { id: layer.id, nums, hits, item: { ...ctx.ref(layer), from_to: { ports: [nums, nums[0]] }, cabinets: hits.length } };
        });
        if (new Set(jobs.map(j => j.id)).size !== jobs.length) ctx.refuse('A screen is in this call twice. Its ports are numbered anew after each: send one call for each.');
        return {
            label: jobs.length === 1 ? `Redraw ports of ${jobs[0].item.name} as one` : `Redraw ports of ${jobs.length} screens as one`,
            items: jobs.map(j => j.item), refused: [],
            async apply() {
                try {
                    for (const j of jobs) {
                        app._assistantSelect({ ids: [j.id], current: j.id });
                        app.customSelection.clear();
                        const first = j.nums[0];
                        const begun = app.beginMergeRedraw(live(app, j.id), j.nums);
                        await ctx.settled();
                        if (!begun || !(app._mergeRedrawLive() || {}).ready) ctx.refuse(`The ports of ${j.item.name} were not freed. Nothing was changed.`);
                        const drawn = () => (live(app, j.id).customPortPaths[first] || []).length;
                        addSteps(app, j.hits, drawn);
                        await ctx.settled();
                        if (drawn() !== j.hits.length) ctx.refuse(`Port ${first} of ${j.item.name} took ${drawn()} of ${j.hits.length} cabinets. Nothing was changed.`);
                        // (it is kept by itself with the last of their cabinets)
                        if (app._mergeRedrawLive()) app.finishMergeRedraw();
                        await ctx.settled();
                        sayDrawn(app, j);
                    }
                } finally {
                    app._mergeRedraw = null;
                }
            },
        };
    },

    clear_drawn_ports(args, ctx) {
        const app = ctx.app;
        const { list, refused } = ctx.editable(args);
        const auto = args.to === 'automatic';
        const jobs = [];
        list.forEach(l => {
            if (app.mirrorSourceOf(l)) { refused.push({ ...ctx.ref(l), why: 'mirrors another screen' }); return; }
            const custom = app.isCustomFlow(l);
            const byHand = numbersOf(l).filter(n => custom || app.isRunOverridden(l, 'data', n));
            if (args.ports && custom && auto) ctx.refuse(`${l.name} is drawn by hand as a whole, so single ports cannot go back to automatic. Leave ports out.`);
            const all = custom || auto ? byHand : [...app._allRunSeeds(l, 'data').keys()];
            const nums = args.ports ? args.ports.filter(n => all.includes(n)) : byHand;
            // (the app's own way back from emptied cabinets is to draw them)
            if (auto && !custom && !nums.length && app.clearedUnwiredHits(l, 'data').length) {
                ctx.refuse(`${l.name} has cabinets that were emptied, and those do not go back to automatic. Draw them with draw_ports, or undo what emptied them.`);
            }
            if (!nums.length && !(auto && custom && !args.ports)) return;
            jobs.push({ id: l.id, custom, nums, item: { ...ctx.ref(l), cleared: nums, to: args.to } });
        });
        return {
            label: jobs.length === 1 ? `Clear drawn ports of ${jobs[0].item.name}` : `Clear drawn ports of ${jobs.length} screens`,
            items: jobs.map(j => j.item), refused,
            async apply() {
                for (const j of jobs) {
                    app._assistantSelect({ ids: [j.id], current: j.id });
                    const layer = () => live(app, j.id);
                    if (auto && j.custom) app.toggleCustomFlowMode(false);
                    else if (args.ports && auto) for (const n of j.nums) { app.returnRunToAuto(layer(), 'data', n); await ctx.settled(); }
                    else if (!args.ports && (auto || j.custom)) el('custom-clear-all').click();
                    else if (j.custom) {
                        // (the button clears the port being drawn)
                        for (const n of j.nums) { layer().customPortIndex = n; el('custom-clear-port').click(); await ctx.settled(); }
                    } else { app.clearRuns(layer(), 'data', j.nums); app.endOverrideEdit(); }
                    await ctx.settled();
                    j.item.ports_needed = app.getLayerPortsRequired(layer());
                    const open = app.clearedUnwiredHits(layer(), 'data').length;
                    if (open) j.item.cabinets_with_no_port = open;
                }
            },
        };
    },
};

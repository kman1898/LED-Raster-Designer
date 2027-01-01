// The data problems of the show (src/assistant_areas/checks.py). Written as
// app-assistant.js says. Nothing is judged here: the placements' own issues
// (port_assignment.py), the load on each port, the ports with no backup and
// the addresses used twice, each as the app itself shows it.
import { load, ports, procName, processors, span, units } from './hardware-tree.js';

const english = (text) => lrdI18n.toEnglish(String(text || ''));

// More on a run than a port carries, plugged in or not, and a port several
// runs share that together is over.
function overloads(ctx) {
    const app = ctx.app;
    const out = [];
    const said = new Set();
    for (const unit of units(app)) {
        for (const p of ports(app, unit)) {
            const at = `${unit.card.id}:${p.number}`;
            const full = !said.has(at) && load(app, unit.card.id, p.number);
            if (!full || !full.over) continue;
            said.add(at);
            const on = app._portOccupants(unit.card.id, p.number);
            out.push({ kind: 'over_capacity', on: unit.name, port: p.n, load_percent: full.percent,
                       message: `${unit.name} port ${p.n} carries ${full.percent}% of what it can: ${on.map(o => `${app.project.layers.find(l => String(l.id) === String(o.layerId)).name} port ${o.number}`).join(', ')}.` });
        }
    }
    for (const scr of (app._assignment && app._assignment.screens) || []) {
        const layer = app.project.layers.find(l => String(l.id) === scr.layerId);
        for (const i of scr.unplaced || []) {
            const stats = window.canvasRenderer.getPortLoadStats(layer, app._dockRunPanels(layer, i + 1));
            if (stats && stats.state === 'over') {
                out.push({ kind: 'over_capacity', screen: ctx.ref(layer), screen_port: i + 1, load_percent: stats.shown,
                           message: `${layer.name} port ${i + 1} has ${stats.shown}% of what a port can carry.` });
            }
        }
    }
    return out;
}

// Ports in use with no backup, where there is meant to be one: redundancy is
// on, or a box set to back them up does not reach them.
function unbacked(app) {
    return units(app).flatMap(unit => {
        const meant = unit.proc.redundancy && !unit.proc.backupUnit;
        const missed = (unit.box && unit.box.unbackedPorts) || [];
        const nums = ports(app, unit).filter(p => (unit.box || !p.port.cvtId) && !p.port.backedBy && !p.port.backsUp && !p.port.mirrorOf
            && (missed.includes(p.n) || (meant && app._portOccupants(unit.card.id, p.number).length))).map(p => p.n);
        return nums.length ? [{ kind: 'no_backup', on: unit.name, ports: nums, message: `${unit.name} port${nums.length === 1 ? '' : 's'} ${span(nums)} ${nums.length === 1 ? 'has' : 'have'} no backup.` }] : [];
    });
}

export const tools = {
    check_data(args, ctx) {
        const app = ctx.app;
        const a = app._assignment || { screens: [], issues: [] };
        const layerOf = (id) => app.project.layers.find(l => String(l.id) === String(id));
        const list = [
            ...a.screens.filter(s => (s.unplaced || []).length && !s.mirrorOf).map(s => {
                const nums = s.unplaced.map(i => i + 1);
                return { kind: 'not_plugged_in', screen: ctx.ref(layerOf(s.layerId)), screen_ports: nums,
                         message: `${s.name} port${nums.length === 1 ? '' : 's'} ${span(nums)} of ${s.required} ${nums.length === 1 ? 'is' : 'are'} not plugged in.` };
            }),
            ...overloads(ctx),
            // (what did not fit is the same ports as not_plugged_in)
            ...a.issues.filter(i => i.kind !== 'overflow').map(i => ({
                kind: i.kind.replace(/-/g, '_'), ...(layerOf(i.layerId) ? { screen: ctx.ref(layerOf(i.layerId)) } : {}), message: english(i.message),
            })),
            ...unbacked(app),
            ...units(app).filter(u => u.box && app.boxPastTrunks(u.box)).map(u => ({
                kind: 'box_not_delivered', on: u.name, message: `There is no output left for ${u.name}, so its ports carry nothing.` })),
            ...app.networkDuplicates().map(d => ({ kind: 'same_ip', message: english(NetworkIp.duplicateText(d)) })),
        ];
        return { ...ctx.page(list, args, 'problems'), processors: processors(app).map(p => procName(app, p)) };
    },
};

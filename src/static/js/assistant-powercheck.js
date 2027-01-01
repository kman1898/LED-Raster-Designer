// The power problems of the show (src/assistant_areas/powercheck.py).
// Written as app-assistant.js says. Nothing is judged here: the lines are the
// ones over the Power tray, the circuits and the legs read as they are drawn.
import { fig } from './assistant-distros.js';
import { circuitLines, unfed } from './assistant-circuits.js';

// What the tray would say: its own render, onto nothing.
function trayWarnings(app) {
    const keep = ['_dockPowerWarnings', '_dockBreakerOver', '_dockBreakerOverKeys', '_dockTwoferOver', '_dockColPick', 'currentLayer'];
    const was = keep.map(k => [k, app[k]]);
    app.currentLayer = null;      // (it tells a screen with no circuits only while picked; all are told below)
    try {
        app._dockRenderPower(document.createElement('div'));
        return app._dockPowerWarnings.slice();
    } finally {
        was.forEach(([k, v]) => { app[k] = v; });
    }
}

// "1 to 2, 5 to 9" of a list of numbers in order.
function span(nums) {
    const runs = [];
    nums.forEach(n => {
        const last = runs[runs.length - 1];
        if (last && last[1] === n - 1) last[1] = n; else runs.push([n, n]);
    });
    return runs.map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`)).join(', ');
}

export const tools = {
    check_power: (args, ctx) => lrdI18n.within('en', () => {
        const app = ctx.app;
        app._circuitTailCache = null;
        const problem = (kind, message, more) => ({ kind, level: 'problem', message, ...more });
        const note = (kind, message, more) => ({ kind, level: 'warning', message, ...more });
        const out = [];
        for (const w of trayWarnings(app)) out.push((w.mild ? note : problem)(w.boxLost || w.boxChain ? 'breakout_box' : 'distro', w.text));
        for (const l of ctx.allScreens) {
            const screen = { screen: ctx.ref(l) };
            const why = app.getSocaPlan(l).length ? null : app._socaPlanEmptyReason(l);
            if (why) { out.push(problem('no_circuits', `No circuits on ${l.name}: ${why}`, screen)); continue; }
            if (!(Number(l.panelWatts) > 0)) out.push(note('no_watts', `${l.name} has no watts for its panels, so its load is not counted.`, screen));
            const dark = unfed(app, l);
            if (dark) out.push(problem('cabinets_on_no_circuit', `${dark} cabinet${dark === 1 ? '' : 's'} of ${l.name} ${dark === 1 ? 'is' : 'are'} on no circuit.`, { ...screen, cabinets: dark }));
            // one entry for the circuits of a screen held to one figure
            const over = circuitLines(ctx, l).filter(c => c.over);
            for (const limit of new Set(over.map(c => c.may_carry_a))) {
                const some = over.filter(c => c.may_carry_a === limit);
                const most = Math.max(...some.map(c => c.amps)), nums = some.map(c => c.circuit).sort((a, b) => a - b);
                out.push(problem('circuit_over', `${l.name} circuit${nums.length === 1 ? '' : 's'} ${span(nums)} ${nums.length === 1 ? 'carries' : 'carry up to'} ${most} A and may carry ${limit} A.`,
                    { ...screen, circuits: nums }));
            }
        }
        for (const s of (app._dockFlagState('power') || { screens: [] }).screens) {
            out.push(note('not_plugged_in', `${s.name}: circuit${s.numbers.length === 1 ? '' : 's'} ${span(s.numbers)} of ${s.total} ${s.numbers.length === 1 ? 'is' : 'are'} on no distro.`,
                { screen: { id: s.layerId, name: s.name }, circuits: s.numbers }));
        }
        // red and amber as the legs on the distro's header are, and what
        // Balance has to offer: nothing, once it is as even as its multis let it be
        for (const d of app.getDistroLoads().filter(x => x.id && x.legs && x.imbalancePct > 10)) {
            const even = app.suggestPhaseBalance(d.id);
            out.push((d.imbalancePct > 20 ? problem : note)('unbalanced',
                `${d.name}: its legs are ${fig(d.imbalancePct, 0)}% out of balance (${d.legs.names.map((k, i) => `${d.legs.labels[i]} ${fig(d.legs[k].amps)} A`).join(', ')}). ${even.moves.length
                    ? `balance_distros takes that to ${fig(even.after, 0)}%.`
                    : 'Moving its circuits does not even them out more; filling its short multis would.'}`,
                { distro: { id: d.id, name: d.name } }));
        }
        const rank = (x) => (x.level === 'problem' ? 0 : 1);
        return ctx.page(out.sort((a, b) => rank(a) - rank(b)), args, 'problems');
    }),
};

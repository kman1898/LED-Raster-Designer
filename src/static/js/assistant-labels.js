// The cable labels (src/assistant_areas/labels.py): which cables get one, and
// on what sheet, as the Cable Labels window keeps it (app-cable-labels.js).
// Written as app-assistant.js says.
import { count, en } from './fiber-tree.js';

const KINDS = ['data', 'snake', 'fiber', 'multi'];

// The sheets there are, read once, as the window reads them.
async function sheetsOf(app) {
    if (!app._cableLabelSheets) app._cableLabelSheets = await (await fetch('/api/cable-labels/sheets')).json();
    return app._cableLabelSheets;
}

const lineText = (l) => (typeof l === 'string' ? l : `${l.lead || ''}${l.items.join(', ')}`);

export const tools = {
    async list_cable_labels(args, ctx) {
        const app = ctx.app;
        await app._hardwareReady();
        const sheets = await sheetsOf(app);
        return en(() => {
            const c = app.cableLabelChoices();
            const skip = new Set(c.skip);
            const all = app.cableLabelRecords().filter(r => !args.kinds || args.kinds.includes(r.group));
            const sheet = sheets.find(s => s.id === c.sheet) || sheets[0];
            return {
                kinds_printed: KINDS.filter(k => c.kinds[k]), sheet: sheet.id, labels_a_sheet: sheet.per_page,
                sheets: sheets.map(s => ({ id: s.id, name: s.name })), start_at: c.start,
                ...ctx.page(all, args, 'labels', r => ({
                    id: r.key, kind: r.group, name: r.name, lines: r.lines.map(lineText), prints: c.kinds[r.group] && !skip.has(r.key) })),
            };
        });
    },

    async set_cable_labels(args, ctx) {
        const app = ctx.app;
        if (!['kinds', 'sheet', 'start_at', 'leave_out', 'put_back'].some(k => args[k] !== undefined)) ctx.refuse('Say what to change.');
        if (app.isCableLabelsOpen()) ctx.refuse('The person has the Cable Labels window open, and it keeps its own choices until it closes. Ask them to close it, then try again.');
        await app._hardwareReady();
        const sheets = await sheetsOf(app);
        const now = app.cableLabelChoices();
        const next = JSON.parse(JSON.stringify(now));
        const items = [];
        if (args.kinds) {
            for (const k of KINDS) next.kinds[k] = args.kinds.includes(k);
            items.push({ kinds: KINDS.filter(k => next.kinds[k]) });
        }
        if (args.sheet !== undefined) {
            if (!sheets.some(s => s.id === args.sheet)) ctx.refuse(`sheet: "${args.sheet}" was sent; one of ${sheets.map(s => `${s.id} (${s.name})`).join(', ')} is allowed.`);
            if (args.sheet !== now.sheet) next.start = 1;
            next.sheet = args.sheet;
            items.push({ sheet: args.sheet });
        }
        const sheet = sheets.find(s => s.id === next.sheet) || sheets[0];
        if (args.start_at !== undefined) {
            if (args.start_at > sheet.per_page) ctx.refuse(`start_at: ${args.start_at} was sent; that sheet has ${sheet.per_page} labels.`);
            next.start = args.start_at;
            items.push({ start_at: args.start_at });
        }
        const records = en(() => app.cableLabelRecords());
        const keys = (list) => (list || []).map(x => ctx.find(records.map(r => ({ id: r.key, name: r.name })), x, 'cable with a label'));
        const out = keys(args.leave_out), back = keys(args.put_back);
        const both = out.find(o => back.some(b => b.id === o.id));
        if (both) ctx.refuse(`${both.name} stands in leave_out and in put_back. Send it in one of them.`);
        next.skip = [...new Set([...next.skip, ...out.map(r => r.id)])].filter(k => !back.some(r => r.id === k));
        out.filter(r => !now.skip.includes(r.id)).forEach(r => items.push({ cable: r.name, prints: false }));
        back.filter(r => now.skip.includes(r.id)).forEach(r => items.push({ cable: r.name, prints: true }));
        const changed = JSON.stringify(next) !== JSON.stringify(now);
        return {
            label: out.length && items.every(i => i.prints === false) ? `Leave out ${count(out.length, 'cable label')}` : 'Set the cable labels',
            items: changed ? items : [], refused: [],
            apply() { app.setCableLabelChoices(next); },
        };
    },
};

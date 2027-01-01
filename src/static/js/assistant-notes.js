// The show's notes and their checklist (src/assistant_areas/notes.py).
// Written as app-assistant.js says.
import { type } from './hand-controls.js';

const textOf = (ctx) => String(ctx.app.project.notes || '');
const listOf = (ctx) => ctx.app._notesChecklistItems();

export const tools = {
    get_notes(args, ctx) {
        return { text: textOf(ctx), checklist: listOf(ctx).map(i => ({ id: i.id, text: i.text, done: !!i.done })) };
    },

    edit_notes(args, ctx) {
        const app = ctx.app;
        if (args.text !== undefined && args.add_text !== undefined) ctx.refuse('Send text (the whole of it) or add_text (lines under it), not both.');
        const was = textOf(ctx);
        const text = args.text !== undefined ? args.text
            : args.add_text !== undefined ? (was.trim() ? `${was.replace(/\n+$/, '')}\n${args.add_text}` : args.add_text) : was;
        const items = [];
        if (text !== was) items.push({ notes: args.add_text !== undefined ? 'added to' : text ? 'written' : 'emptied' });
        const edits = (args.items || []).map(e => {
            const i = ctx.find(listOf(ctx), e.id, 'checklist item', x => x.text);
            const at = listOf(ctx).indexOf(i);
            const change = { ...(e.text !== undefined && e.text !== i.text ? { text: [i.text, e.text] } : {}),
                             ...(e.done !== undefined && e.done !== !!i.done ? { done: [!!i.done, e.done] } : {}),
                             ...(e.place !== undefined && e.place !== at + 1 ? { place: [at + 1, e.place] } : {}) };
            if (e.place > listOf(ctx).length) ctx.refuse(`place ${e.place}: the checklist has ${listOf(ctx).length} items.`);
            return { ...e, id: i.id, name: i.text, change: e.remove ? 'taken off' : change };
        }).filter(e => e.remove || Object.keys(e.change).length);
        edits.forEach(e => items.push({ id: e.id, item: e.name, change: e.change }));
        (args.add_items || []).forEach(t => items.push({ item: t, change: 'added' }));
        if (!args.items && !args.add_items && args.text === undefined && args.add_text === undefined) {
            ctx.refuse('Say what to change: text, add_text, add_items or items.');
        }
        return {
            label: edits.length || args.add_items ? 'Notes checklist' : 'Notes', items, refused: [],
            async apply() {
                if (text !== was) { type(ctx, 'project-notes', text, ['input']); await ctx.settled(); }
                for (const e of edits) {
                    if (e.change.text) app.setNotesChecklistText(e.id, e.text);
                    if (e.change.done) app.setNotesChecklistDone(e.id, e.done);
                    if (e.change.place) app.moveNotesChecklistItem(e.id, e.place - 1);
                    if (e.remove) app.removeNotesChecklistItem(e.id);
                }
                for (const t of args.add_items || []) {
                    const made = app.addNotesChecklistItem(t);
                    Object.assign(items.find(i => i.change === 'added' && !i.id && i.item === t), { id: made.id });
                }
                await ctx.settled();
                if (textOf(ctx) !== text) ctx.refuse('The app kept the notes as they were.');
            },
        };
    },
};

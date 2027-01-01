// app-assistant: what an assistant on this computer asks of the show, done
// in the page (the server's half: assistant_tools.py, routes_mcp.py).
//
// The app's rules, its undo history and most of its paperwork live in the
// page, so a tool does its work here, with the same actions a hand uses.
// The server sends one call at a time over this page's socket
// ('assistant_call') and gets the answer as a request.
//
// WRITING A TOOL. src/static/js/assistant-<area>.js holds
//
//     export const tools = { name: handler, ... };
//
// one handler for each tool of src/assistant_areas/<area>.py. It is called
// as handler(args, ctx): `args` already fits the tool's schema, `ctx` is a
// _Context below (this app, the show's things by name or id, the "where"
// filter, pages of a list). To say no, throw: ctx.refuse('why').
//
//   read     returns the answer, a plain object.
//   change   returns a PLAN and changes nothing itself:
//                { label,        what the undo step says: 'Rename 4 screens'
//                  items,        what will change, one plain object each
//                  refused,      what is left as it is: [{ ..., why }]
//                  ask,          { kind, message } where the person must
//                                allow it first (kind: 'delete', 'save' ...)
//                  apply }       the work: async, with the app's own actions
//            A dry_run is the plan without its apply, so it can never
//            change a thing. `apply` need not make an undo step, or may make
//            several: they become one.
//   act      does it and returns the answer (undo, a save): no step of its
//            own. It asks first with ctx.ask.
//
// WHAT EVERY CHANGE GETS, WHATEVER ITS TOOL (_assistantChange):
// * it waits for the person: mid-drag, typing, a question standing
// * their hand is held off while it runs, a second or two at most
// * a refusal the app would show (a locked screen, a canvas too full) is
//   the tool's error, and everything the call did so far is put back
// * a locked screen that changed anyway is a refusal too
// * all it did is one undo step, "Assistant: <label>"
import { LEDRasterApp, LIVE_WRITES, SERVER_LINK } from './app-core.js';
import { holdInput } from './app-server-link.js';
import { sendClientLog } from './helpers.js';

const BUSY_MS = 8000;            // the person is given this long to finish
const TYPING_MS = 3000;          // a key this recent is somebody typing
const SETTLE_MS = 45000;
const FROM_START_PAGE = ['list_recent_shows', 'open_recent_show', 'start_new_show'];
const ASK_MS = 60000;            // assistant_tools.py ASK_S
const MOST_ITEMS = 100;          // of what changed, in one answer
// One load of the page: a call it was working on when it was reloaded is
// never answered (assistant_tools.page_here).
const RUN = Math.random().toString(36).slice(2) + Date.now().toString(36);

const LOCKED_NEXT = 'Nothing was changed. Tell the person what is locked and ask what to do. '
    + 'Unlock (set_screens_locked) only if they ask for it.';

// A refusal in words an assistant can act on. Anything else thrown is a
// mistake of the app's.
export class Refused extends Error {}

// The next turn of the page. Not a timer: a page behind another window has
// its timers held back for up to a minute.
const turn = () => new Promise((resolve) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => { c.port1.close(); resolve(); };
    c.port2.postMessage(0);
});
const isScreen = (l) => !!l && (l.type || 'screen') === 'screen';
const isAsync = (fn) => !!fn && fn.constructor && fn.constructor.name === 'AsyncFunction';
const english = (fn) => lrdI18n.within('en', fn);

let typedAt = 0;
if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
        const el = e.target;
        if (e.isTrusted && el && el.matches && (el.matches('input, textarea, select') || el.isContentEditable)) {
            typedAt = Date.now();
        }
    }, true);
}

// What a handler is given beside its arguments.
class _Context {
    constructor(app, call) {
        this.app = app;
        this.call = call;
    }

    refuse(why) {
        throw new Refused(why);
    }

    get layers() {
        return (this.app.project && this.app.project.layers) || [];
    }

    // Every screen, in the order of the Screens list.
    get allScreens() {
        return this.layers.filter(isScreen);
    }

    // { id, name }: how a thing is named in an answer.
    ref(thing) {
        return thing ? { id: thing.id, name: String(thing.name || '') } : null;
    }

    // "SL *" against a name; * stands for any letters.
    matches(pattern, name) {
        const re = String(pattern).split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
        return new RegExp(`^${re}$`, 'is').test(String(name || '').trim());
    }

    // The one thing of `list` that `wanted` names: its id, else its name,
    // capitals counting only where they tell two apart. `what` is the word
    // for it: 'screen'.
    find(list, wanted, what, nameOf = (t) => t.name) {
        const text = String(wanted).trim();
        const named = (t) => String(nameOf(t) || '').trim();
        const byId = list.filter(t => String(t.id) === text);
        const same = list.filter(t => named(t) === text);
        const alike = same.length ? same : list.filter(t => named(t).toLowerCase() === text.toLowerCase());
        // (a screen may be NAMED "2": then its name counts, a number its id)
        const hits = typeof wanted === 'string' && alike.length ? alike : byId.length ? byId : alike;
        if (hits.length === 1) return hits[0];
        if (hits.length) {
            return this.refuse(`${hits.length} are called "${text}". Use the id: `
                + `${hits.slice(0, 20).map(t => `${JSON.stringify(t.id)} (${named(t)})`).join(', ')}.`);
        }
        const some = list.slice(0, 20).map(t => named(t) || t.id);
        return this.refuse(`There is no ${what} called "${text}". `
            + (some.length ? `There ${list.length === 1 ? 'is' : 'are'}: ${some.join(', ')}${list.length > 20 ? ', and more' : ''}.`
                : `The show has none.`));
    }

    screen(wanted) {
        return this.find(this.allScreens, wanted, 'screen');
    }

    // The ids of the screens with a port on a processor.
    _onProcessor(proc) {
        const app = this.app;
        const ids = new Set();
        const cards = (proc.slots || []).map(s => s.card).filter(Boolean);
        cards.forEach(card => {
            const ports = [...(card.ports || []), ...(card.cvts || []).flatMap(b => b.ports || [])];
            new Set(ports.map(p => Number(p.number)))
                .forEach(n => app._portOccupants(card.id, n).forEach(o => ids.add(String(o.layerId))));
        });
        const pins = (app.project.port_assignments && app.project.port_assignments.pins) || [];
        pins.forEach(p => { if (p && cards.some(c => c.id === p.cardId)) ids.add(String(p.layerId)); });
        return ids;
    }

    // The screens a `where` filter takes.
    where(w) {
        const app = this.app;
        const p = app.project || {};
        const tests = [];
        if (w.name !== undefined) tests.push(l => this.matches(w.name, l.name));
        if (w.group !== undefined) {
            const g = this.find(p.groups || [], w.group, 'screen group');
            tests.push(l => (g.layer_ids || []).includes(l.id));
        }
        if (w.canvas !== undefined) {
            const c = this.find(p.canvases || [], w.canvas, 'canvas');
            tests.push(l => l.canvas_id === c.id);
        }
        if (w.processor !== undefined) {
            const all = app._processorsResolved || [];
            const proc = english(() => this.find(all, w.processor, 'processor', q => app._bProcessorTitle(q)));
            const ids = this._onProcessor(proc);
            tests.push(l => ids.has(String(l.id)));
        }
        if (w.distro !== undefined) {
            const d = this.find(p.distros || [], w.distro, 'distro');
            tests.push(l => Object.values(l.powerSocaDistro || {}).includes(d.id));
        }
        if (w.locked !== undefined) tests.push(l => app._layerLocked(l) === w.locked);
        if (w.visible !== undefined) tests.push(l => (l.visible !== false) === w.visible);
        return this.allScreens.filter(l => tests.every(t => t(l)));
    }

    // The screens of { screens, where }, either or neither (every screen).
    screens({ screens, where } = {}) {
        if (screens && where) this.refuse('screens and where were both sent. Send one of them.');
        if (screens) return [...new Set(screens.map(s => this.screen(s)))];
        return where ? this.where(where) : this.allScreens;
    }

    // The screens a change is for, the locked ones apart: { list, refused }.
    // A locked screen the call NAMES refuses the whole call; one a filter
    // happens to take in is left out, and said in the answer.
    editable({ screens, where } = {}) {
        if (!screens && !where) this.refuse('Say which screens: screens (a list) or where (a filter; {} is every screen).');
        const all = this.screens({ screens, where });
        if (!all.length) this.refuse('No screen fits that filter.');
        const locked = all.filter(l => this.app._layerLocked(l));
        if (locked.length && (screens || locked.length === all.length)) this.refuseLocked(locked);
        return { list: all.filter(l => !locked.includes(l)),
                 refused: locked.map(l => ({ ...this.ref(l), why: 'locked' })) };
    }

    refuseLocked(layers) {
        const names = english(() => this.app._lockedErrorNames(layers));
        this.refuse(`${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} locked. ${LOCKED_NEXT}`);
    }

    // One page of a long list: { total, <key>, next_cursor? }. `say` makes
    // an entry from a thing, for the ones on this page only.
    page(list, { limit, cursor } = {}, key = 'items', say = (x) => x) {
        const from = cursor === undefined ? 0 : /^at\d+$/.test(cursor) ? Number(cursor.slice(2)) : NaN;
        if (!(from <= list.length)) this.refuse('cursor: that is not one from an answer before. Leave it out to start again.');
        const some = list.slice(from, from + (limit || 50));
        const at = from + some.length;
        return { total: list.length, [key]: some.map(say), ...(at < list.length ? { next_cursor: `at${at}` } : {}) };
    }

    // The person's yes, for a tool that is no undo step.
    ask(kind, message) {
        return this.app._assistantAsk(this.call, [{ kind, message }]);
    }

    settled() {
        return this.app._assistantSettled();
    }
}

class _Assistant {
    // connectWebSocket: this page can be asked, and says when it comes to
    // the front (the page asked is the one last in front).
    _wireAssistant() {
        if (this._assistantWired || !this.socket) return;
        this._assistantWired = true;
        const here = (front) => this.socket.emit('assistant_page', { page: this.launchPageId(), run: RUN, front });
        this.socket.on('connect', () => here(document.hasFocus()));
        if (this.socket.connected) here(document.hasFocus());
        window.addEventListener('focus', () => here(true));
        document.addEventListener('visibilitychange', () => { if (!document.hidden) here(true); });
        this._assistantCalls = new Map();
        this.socket.on('assistant_call', (call) => {
            this._assistantCalls.set(call.id, call);
            const run = () => this._assistantAnswer(call);
            this._assistantChain = (this._assistantChain || Promise.resolve()).then(run, run);
        });
        this.socket.on('assistant_drop', (d) => {
            const call = d && this._assistantCalls.get(d.id);
            if (call) call.dropped = true;
        });
    }

    async _assistantAnswer(call) {
        let out;
        const at = Date.now();
        try {
            out = { result: await this._assistantRun(call) };
        } catch (err) {
            if (err instanceof Refused) {
                out = { error: err.message };
            } else {
                const what = String((err && err.message) || err);
                sendClientLog('assistant_tool_failed', { tool: call.tool, error: what, stack: String((err && err.stack) || '').slice(0, 1500) },
                    { area: 'app', level: 'error', msg: `Assistant: ${call.tool} failed: ${what}` });
                out = { error: `LED Raster Designer could not do that (${what}). Nothing was changed.` };
            }
        }
        this._assistantCalls.delete(call.id);
        sendClientLog('assistant_call_done', { tool: call.tool, ms: Date.now() - at, refused: out.error ? out.error.slice(0, 300) : null },
            { area: 'app', msg: `Assistant: ${call.tool}: ${out.error ? `refused: ${out.error.slice(0, 200)}` : 'done'}` });
        try {
            await fetch('/api/assistant/answer', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: call.id, ...out }),
            });
        } catch (_) { /* the app is gone, and says so itself */ }
    }

    async _assistantHandler(call) {
        if (!/^[a-z0-9_]+$/.test(call.area)) throw new Error('no such area');
        const { tools } = await import(`./assistant-${call.area}.js`);
        const handler = tools[call.tool];
        if (typeof handler !== 'function') throw new Error(`${call.tool} is not in this page; reload it`);
        return handler;
    }

    async _assistantRun(call) {
        const no = this._assistantClosed(call.tool);
        if (no) throw new Refused(no);
        if (call.steps || call.kind === 'change') return this._assistantChange(call);
        const handler = await this._assistantHandler(call);
        const ctx = new _Context(this, call);
        if (call.kind === 'read') return this._assistantPlan(handler, call.args, ctx);
        await this._assistantTurn(call);
        return handler(call.args, ctx);
    }

    // A reader or a planner, its words English whatever the page's language.
    async _assistantPlan(handler, args, ctx) {
        return isAsync(handler) ? handler(args, ctx) : english(() => handler(args, ctx));
    }

    // Why nothing can be asked of this page now, or ''. The start page is in
    // the way of every tool but those that put a show in its place.
    _assistantClosed(tool) {
        const start = document.getElementById('start-page-modal');
        if (SERVER_LINK.gone || !this.project || !this._initialLoadComplete) return 'LED Raster Designer is still opening. Try again in a moment.';
        if (start && start.style.display !== 'none' && !FROM_START_PAGE.includes(tool)) {
            return 'LED Raster Designer is on its start page. Open a show first: open_recent_show or start_new_show, or ask the person to.';
        }
        if (this._guideRunningElsewhere() || this._guideHoldsWindow()) {
            return 'A guide is running in LED Raster Designer, and it holds the show. Ask the person to finish or close it, then try again.';
        }
        return '';
    }

    // What the person is in the middle of, or ''.
    _assistantBusy() {
        const el = document.activeElement;
        const typing = el && el.matches && (el.matches('input, textarea, select') || el.isContentEditable);
        if (this._gestureHeld() || this._numberHold) return 'dragging or pressing something';
        if (typing && document.hasFocus() && Date.now() - typedAt < TYPING_MS) return 'typing';
        if (document.querySelector('.app-ask-modal')) return 'answering a question in the app';
        if (SERVER_LINK.working > 0) return 'saving or exporting';
        if (this._historyStepLanding()) return 'making a change';
        return '';
    }

    async _assistantTurn(call) {
        const until = Date.now() + BUSY_MS;
        let why;
        while ((why = this._assistantBusy())) {
            if (Date.now() >= until) {
                throw new Refused(`The person is ${why} in LED Raster Designer. Nothing was changed. Wait a moment, then try again.`);
            }
            await new Promise(r => setTimeout(r, 100));
        }
        if (call.dropped) throw new Refused('The request was given up on.');
        const no = this._assistantClosed(call.tool);
        if (no) throw new Refused(no);
        // A value typed and left in its field is the person's own change: it
        // lands, as its own step, before the assistant's.
        const field = document.activeElement;
        if (field && field.matches && field.matches('input, textarea')) {
            field.blur();
            if (field.isConnected) field.focus({ preventScroll: true });
        }
        this._endNumberHold();
        this._flushPendingSaveState();
        await this._assistantSettled();
    }

    // Everything on its way to the server has landed, and what its answers
    // set off has too.
    async _assistantSettled() {
        const until = Date.now() + SETTLE_MS;
        let quiet = 0;
        while (quiet < 3) {
            await this._layerSavesSettled();
            await Promise.all([...LIVE_WRITES.pending].map(p => p.catch(() => {})));
            this._flushPendingSaveState();
            await turn();
            const out = LIVE_WRITES.pending.size || this._historyStepLanding() || this._restorePutPending;
            quiet = out ? 0 : quiet + 1;
            if (SERVER_LINK.gone) throw new Error('the app stopped');
            if (out && Date.now() > until) throw new Error('its saves did not finish');
            if (out && !LIVE_WRITES.pending.size) await new Promise(r => setTimeout(r, 10));
        }
    }

    // ---- a change ------------------------------------------------------------

    async _assistantChange(call) {
        const dry = call.args.dry_run === true;
        const steps = call.steps || [call];
        const work = [];
        for (const step of steps) {
            work.push({ step, handler: await this._assistantHandler(step), ctx: new _Context(this, call) });
        }
        const at = (i, why) => (call.steps ? `calls[${i}] (${steps[i].tool}): ${why}` : why);
        const plan = async (i) => {
            const w = work[i];
            try {
                return await this._assistantPlan(w.handler, w.step.args, w.ctx);
            } catch (err) {
                if (err instanceof Refused) throw new Refused(at(i, err.message));
                throw err;
            }
        };
        const answer = (plans, step) => this._assistantChanged(call, steps, plans, step, dry);
        if (dry) {
            // (each step of a batch reads the show as it is now)
            const plans = [];
            for (let i = 0; i < work.length; i++) plans.push(await plan(i));
            return answer(plans, null);
        }
        await this._assistantTurn(call);
        // What the person is asked is asked once, before anything changes. A
        // step that reads what an earlier one makes cannot be planned yet,
        // and is refused when its turn comes if it has something to ask.
        const asks = [];
        for (let i = 0; i < work.length; i++) {
            try {
                const p = await plan(i);
                if (steps[i].kind === 'change' && p.ask && p.items.length) asks.push(p.ask);
            } catch (err) {
                if (!i || !(err instanceof Refused)) throw err;
            }
        }
        const granted = new Set(asks.map(a => `${a.kind} ${a.message}`));
        if (asks.length) {
            await this._assistantAsk(call, asks);
            await this._assistantTurn(call);
        }
        const plans = [], notes = [];
        const label = await this._assistantOneStep(async (check) => {
            for (let i = 0; i < work.length; i++) {
                const p = await plan(i);
                plans.push(p);
                if (steps[i].kind !== 'change' || !p.items.length) continue;
                if (p.ask && !granted.has(`${p.ask.kind} ${p.ask.message}`) && !(call.allowed || []).includes(p.ask.kind)) {
                    throw new Refused(at(i, 'the person has to allow this, and is asked before a batch starts. Call it on its own.'));
                }
                try {
                    await p.apply();
                    await check();
                } catch (err) {
                    if (err instanceof Refused) throw new Refused(at(i, err.message));
                    throw err;
                }
            }
            if (!call.steps) return plans[0].label;
            const made = plans.filter((p, i) => steps[i].kind === 'change' && p.items.length);
            return call.args.name || (made.length === 1 ? made[0].label : `${made.length} changes`);
        }, { unlocks: call.tool === 'set_screens_locked', notes });
        const out = { ...answer(plans, label), ...(notes.length ? { notes: [...new Set(notes)] } : {}) };
        if (out.changed && !label) {
            throw new Refused('LED Raster Designer did not take that change. Nothing was changed.');
        }
        if (label) {
            this._toast(_tn('An assistant changed {n} thing. Undo takes it back.',
                'An assistant changed {n} things. Undo takes them all back.', out.changed), false, 4000);
        }
        return out;
    }

    _assistantChanged(call, steps, plans, step, dry) {
        const items = [], refused = [];
        let changed = 0;
        plans.forEach((p, i) => {
            if (steps[i].kind !== 'change') {
                items.push({ tool: steps[i].tool, answer: p });
                return;
            }
            changed += p.count !== undefined ? p.count : p.items.length;
            if (call.steps) {
                items.push({ tool: steps[i].tool, changed: p.items.length, items: p.items.slice(0, 10) });
                (p.refused || []).forEach(r => refused.push({ tool: steps[i].tool, ...r }));
            } else {
                items.push(...p.items);
                refused.push(...(p.refused || []));
            }
        });
        const most = { ...(items.length > MOST_ITEMS ? { items_left_out: items.length - MOST_ITEMS } : {}),
                       ...(refused.length > MOST_ITEMS ? { refused_left_out: refused.length - MOST_ITEMS } : {}) };
        return { changed, items: items.slice(0, MOST_ITEMS), refused: refused.slice(0, MOST_ITEMS), step, dry_run: dry, ...most };
    }

    // Runs `work` and makes one undo step of all it did, or puts the show
    // back as it was and throws. Resolves to the step's name, or null when
    // nothing changed. `work` is given a check to call after each action.
    // `notes` takes what the app warned of without refusing anything.
    async _assistantOneStep(work, { unlocks = false, notes = [] } = {}) {
        const history = this.history.slice();
        const index = this.historyIndex;
        const tip = history[index];
        const held = unlocks ? null : this._assistantLockedShow();
        const picked = this._assistantSelection();
        const said = [];
        const end = this._assistantHold(said, notes);
        const check = async () => {
            await this._assistantSettled();
            if (said.length) {
                const why = [...new Set(said)].join(' ');
                throw new Refused(`${why} ${/\blocked\b/.test(why) ? LOCKED_NEXT : 'Nothing was changed.'}`);
            }
            const moved = held && this._assistantLockedMoved(held);
            if (moved && moved.length) {
                throw new Refused(`${moved.join(', ')} ${moved.length === 1 ? 'is' : 'are'} locked, and this would change `
                    + `${moved.length === 1 ? 'it' : 'them'}. ${LOCKED_NEXT}`);
            }
        };
        try {
            const label = `Assistant: ${await work(check)}`;
            this.saveState(label);           // what no action of the work made a step of
            await check();
            const last = this.history[this.historyIndex];
            if (last === tip) return null;
            // (the colors before the call, for the Hue slider's undo)
            const first = this.history[this.history.indexOf(tip) + 1];
            if (last.quickPalette && first && first.quickPalette) last.quickPalette.before = first.quickPalette.before;
            last.action = label;
            this.history = history.slice(0, index + 1).concat(last).slice(-this.maxHistory);
            this.historyIndex = this.history.length - 1;
            return label;
        } catch (err) {
            await this._assistantPutBack(history, index);
            // What the app itself said on screen tells more than what the
            // tool then found not done.
            if (err instanceof Refused && said.length && !said.some(s => err.message.includes(s))) {
                throw new Refused(`${[...new Set(said)].join(' ')} ${err.message}`);
            }
            throw err;
        } finally {
            end();
            this._assistantSelect(picked);
        }
    }

    // The show as it was before a change that did not go through: the
    // history as it was, with what was done as its last step, undone.
    async _assistantPutBack(history, index) {
        try { await this._assistantSettled(); } catch (_) { /* as far as it got */ }
        this.saveState('Assistant');
        const last = this.history[this.historyIndex];
        if (last !== history[index]) {
            this.history = history.slice(0, index + 1).concat(last);
            this.historyIndex = index + 1;
            this.undo();
            try { await this._assistantSettled(); } catch (_) { /* said by the app itself */ }
        }
        this.history = history;
        this.historyIndex = index;
        this._noteUnsavedState();
        sendClientLog('assistant_put_back', { changed: last !== history[index] }, { area: 'app' });
    }

    // While an assistant's change runs: the person's hand is held off, what
    // the app would refuse on screen is collected in `said`, and a question
    // it would ask is one the tool should have settled first.
    _assistantHold(said, notes) {
        holdInput(true);
        const shield = document.createElement('div');
        shield.id = 'assistant-working';
        shield.innerHTML = `<div role="status">${_h('An assistant is changing the show…')}</div>`;
        document.body.appendChild(shield);
        const own = ['_toast', 'appAsk'].map(k => [k, Object.getOwnPropertyDescriptor(this, k)]);
        const toast = this._toast;
        this._toast = (msg, isError, ms, { warns = false } = {}) => {
            if (!isError) return toast.call(this, msg, isError, ms);
            const text = lrdI18n.toEnglish(String(msg));
            if (warns) { notes.push(text); return toast.call(this, msg, isError, ms); }
            said.push(text);
            sendClientLog('assistant_refusal', { message: text.slice(0, 500) }, { area: 'app' });
            return document.createElement('div');
        };
        this.appAsk = (opts = {}) => {
            said.push(`The app asks first: "${lrdI18n.toEnglish(String(opts.message || opts.title || ''))}" The person has to do this one in the app.`);
            return Promise.resolve(Object.prototype.hasOwnProperty.call(opts, 'cancel') ? opts.cancel : false);
        };
        return () => {
            own.forEach(([k, d]) => { if (d) Object.defineProperty(this, k, d); else delete this[k]; });
            shield.remove();
            holdInput(false);
        };
    }

    // The locked screens as they are, for _assistantLockedMoved.
    _assistantLockedShow() {
        return ((this.project && this.project.layers) || []).filter(l => this._layerLocked(l))
            .map(l => ({ id: l.id, name: l.name, was: JSON.parse(JSON.stringify(l, this._snapshotReplacer)) }));
    }

    // The names of the ones that are not: gone, or a field of theirs other
    // (the eye is no change to a screen, _holdLockedLayers). A field that is
    // missing stands for the page's own figure: an answer of the server's
    // that leaves it out, or the page filling it in, changes nothing.
    _assistantLockedMoved(held) {
        const empty = (v) => v === undefined || v === null || (typeof v === 'object' && !Object.keys(v).length);
        const differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].some(k => k !== 'visible'
            && !(empty(a[k]) && empty(b[k])) && !this._sameJson(a[k], b[k]));
        const filled = (l) => { const c = JSON.parse(JSON.stringify(l)); this._fillLayerDefaults(c); return c; };
        return held.filter(({ id, was }) => {
            const now = (this.project.layers || []).find(l => l.id === id);
            if (!now) return true;
            const is = JSON.parse(JSON.stringify(now, this._snapshotReplacer));
            return differ(was, is) && differ(filled(was), filled(is));
        }).map(h => h.name || `Screen ${h.id}`);
    }

    // The selection, put back after a tool that had to pick screens.
    _assistantSelection() {
        return { ids: [...(this.selectedLayerIds || [])], current: this.currentLayer ? this.currentLayer.id : null,
                 last: this.lastSelectedLayerId, anchor: this.selectionAnchorLayerId };
    }

    _assistantSelect({ ids, current, last = null, anchor = null }) {
        const layers = (this.project && this.project.layers) || [];
        const has = (id) => layers.some(l => l.id === id);
        this.selectedLayerIds = new Set(ids.filter(has));
        this.currentLayer = layers.find(l => l.id === current) || null;
        this.lastSelectedLayerId = has(last) ? last : current;
        this.selectionAnchorLayerId = has(anchor) ? anchor : current;
        this._reconcileSelectionAfterRestore();
        if (this.currentLayer) this.loadLayerToInputs();
    }

    // ---- the person's yes -----------------------------------------------------

    // The person has a question to answer: the call may take that much longer.
    _assistantWaits(call) {
        this.socket.emit('assistant_waiting', { id: call.id, seconds: ASK_MS / 1000 });
    }

    // Asks in the app, and throws where the answer is no or none came.
    // "Allow until I quit" answers its kind for this run of the app.
    async _assistantAsk(call, asks) {
        const allowed = call.allowed || [];
        const left = asks.filter(a => !allowed.includes(a.kind));
        if (!left.length) return;
        this._assistantWaits(call);
        const title = document.title;
        document.title = _t('Waiting for your answer');
        let answer;
        try {
            answer = await this.appAsk({
                id: 'assistant-ask', title: _t('An assistant is asking'),
                message: [...new Set(left.map(a => a.message))].join('\n'),
                buttons: [
                    { label: _t('Do not allow'), value: 'no', focus: true },
                    { label: _t('Allow until I quit'), value: 'always' },
                    { label: _t('Allow'), value: 'yes' },
                ],
                cancel: 'no', timeout: ASK_MS, timeoutValue: 'late',
            });
        } finally {
            document.title = title;
        }
        if (answer === 'late') throw new Refused('The person did not answer within a minute, so nothing was done. Ask them, then try again.');
        if (answer === 'no') throw new Refused('The person did not allow it. Nothing was done.');
        if (answer === 'always') {
            for (const kind of new Set(left.map(a => a.kind))) {
                await fetch('/api/assistant/allow', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) });
            }
        }
    }
}

for (const k of Object.getOwnPropertyNames(_Assistant.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Assistant.prototype, k));
    }
}

// idm-phone: the IDM Locator on a phone (templates/idm_phone.html). A tech
// walking the wall moves the live highlight, marks and clears modules, checks
// off the swap list and changes the field from here, by touch or with a
// game controller paired to the phone.
//
// One set of rules: stepping, the next screen and canvas, module names, the
// swap list and the locked check are idm-core.js (the tab runs the same);
// the controller map is idm-pad.js (the computer reads the same table). The
// module geometry is the renderer's own (canvas.js, canvas-labels.js,
// canvas-idm.js), on a renderer that never draws.
//
// Every change goes the way the tab sends it: a mark, or a Swapped checkbox
// (the module's mark leaves the wall and its row moves to the Swapped list
// under the open one, newest first; an uncheck puts both back), is a PUT of
// the screen's idm block (PUT /api/layer/<id>, the page named as
// ?client=, so each computer keeps it as one undo step of its own), the
// field is PUT /api/project/idm-field, the highlight the `idm_highlight`
// socket event. All of it is saved with the show and reaches every device
// and the wall output. The page follows the show live: another device's
// highlight, marks and field, a screen added or removed, a show opened or
// replaced.
//
// Holding an arrow repeats it, faster the longer it is held (owner,
// 2026-11-24; idm-pad.js idmHoldStart, the computer's arrow keys and a
// held D-pad alike): every repeat is the single step a tap makes, and it
// stops the moment the finger lifts, the touch is canceled or the page
// is put away. The highlight goes to the computer at most every SEND_MS,
// the newest last.
//
// Undo here takes back this phone's own last change (a mark, a paint, a
// check), and only while the screen still holds what the phone left: a
// screen changed since by another device is left alone, with a note.
// Redo (owner, 2026-11-24) puts back what this phone's Undo took back, the
// same way: a PUT of the screen's block, one step on the computer. It is
// there only while the screen still holds what the Undo left, so it goes
// gray the moment another device changes that screen (an undo or a redo
// on the computer too) and comes back if that change is taken back. A new
// change here ends the redo steps, as it does on the computer.
//
// Swap mode (owner, 2026-11-24) is switched in the swap list's Options,
// with its colors and Whole wall under it (owner, 2026-11-30): the wall
// goes black but for the modules still to swap, or with Whole wall every
// module is lit (PUT /api/project/idm-swap, `idm_swap_updated`,
// one undo step on the computer and on this phone's Undo). It stays on
// until it is switched off, wherever the phone goes: a tag on the main
// screen says so (a tap opens the options at its switch), and the arrows, Mark, Next
// screen, Change canvas and a tap on a row move and mark nothing. Whole
// wall works with Swap mode off too (owner, 2026-12-02): every module lit
// in the color and nothing else, the tag reading Whole wall; the arrows
// and Mark stay live so a tap says why they wait (swapRefuses). Neither
// switch ever moves the other.
//
// The controls keep to the canvas the highlight is on (owner, 2026-11-17);
// Change canvas in the menu (and View / Share on a controller) takes it to
// the next one.
//
// The main screen is the controls alone: the step switch, the arrows, Mark,
// Undo and Redo. The swap list opens as a sheet over it (owner,
// 2026-11-17), with Undo and Redo of its own under the list and Clear
// list to empty it when the job is done (owner, 2026-11-30), and so does
// the menu (owner, 2026-11-24), which holds what
// jumps the highlight, takes it off or repaints the wall, so a thumb on
// the arrows never hits it: Next screen, Change canvas, Clear highlight,
// the field colors, while one is paired the controller's button list, and
// Clear all marks (owner, 2026-11-30), last. The phone's own back gesture
// closes a sheet. The page is dark unless this
// phone picked light (owner, 2026-11-17), kept per device.
//
// The swap list's page is its rows (owner, 2026-12-22): Swap mode, its
// colors, Whole wall, Front / Back and each screen's Rows from are behind
// its Options button, closed each time the list opens. Closed, one small
// line says what is not the usual (renderOptions), and a heading says so
// where its rows count from the bottom (listGroup).
import {
    idmHighlightOf, idmTargetOf, idmStepFrom, idmStartModule, idmNextScreenFrom, idmNextCanvasFrom,
    idmCanvasList, idmActiveCanvas, idmCanvasIdOf, idmDescribe, idmMarkGroups, idmLockedBy, idmLockedMessage,
    idmBlockOf, idmApplyMark, idmApplySwapped, idmApplyUnswapped, idmSwappedGroups, idmCanonical,
    idmFieldSanitize, idmColor, DEFAULT_COLOR, idmRowsFrom, idmRowsFromPicks, idmRowsFromPeers, ROWS_FROM, idmSwapOf,
    idmClearListPlan,
} from './idm-core.js';
import {
    FIELD_CYCLE, PAD_BUTTONS, idmPadFrame, idmPadDispatch, idmPadName, idmPadFillHelp, idmHoldStart,
} from './idm-pad.js';
import {
    $, ORIGIN, logTurns, phoneMessage, phoneSocket, plog, readStore, setTheme, showTheme, themeNow, toast, writeStore,
} from './phone-page.js';

const SIDE_KEY = 'lrdIdmListSide';
const STEP_KEY = 'lrdIdmPhoneStep';
const UNDO_MAX = 50;
// The live highlight: the least time between two sends to the computer
// (25 a second, the tab's own rate), so a held arrow never floods it.
const SEND_MS = 40;

// The renderer the geometry runs on: never drawn, in the IDM Locator's view.
const r = Object.create(window.CanvasRenderer ? window.CanvasRenderer.prototype : Object.prototype);
r.viewMode = 'idm';
r.zoom = 1;

// What the renderer's mixins ask of the app: the show, its groups.
const app = {
    project: null,
    getProjectFont() { return 'Arial'; },
    resolveGroup(group) {
        if (typeof group === 'string') {
            const groups = (this.project && this.project.groups) || [];
            return groups.find(g => g && g.id === group) || null;
        }
        return group || null;
    },
    getGroupMembers(group) {
        const g = this.resolveGroup(group);
        if (!g || !Array.isArray(g.layer_ids)) return [];
        const byId = new Map(((this.project && this.project.layers) || []).map(l => [l.id, l]));
        const out = [];
        g.layer_ids.forEach(id => { const l = byId.get(id); if (l && !out.includes(l)) out.push(l); });
        return out;
    },
};
window.app = app;

const S = {
    connected: false, guide: false, showOpen: true,
    canvas: null,                 // the canvas last used here
    cabinet: readStore(STEP_KEY) === 'cabinet',
    side: readStore(SIDE_KEY) === 'back' ? 'back' : 'front',
    sheet: null,                  // 'menu' | 'swap' | 'pad' while one is open
    options: false,               // the swap list's options, open
    optionsFrom: 0,               // where the rows stood when they opened
    stroke: null,                 // a paint under way (A held)
    undo: [],                     // this phone's own changes: {layerId, before, after, action}, or
                                  // {kind: 'swap', before, after, action} for Swap mode
    redo: [],                     // the changes its Undo took back, newest last
    seq: 0,
    putSent: new Map(),           // per screen: the number of this phone's newest save of it
                                  // (sent, or waiting its turn)
    putEchoed: new Map(),         // per screen: the newest of those whose echo is in (putLayer)
    putChains: new Map(),         // per screen: this phone's last save of it, its turn (putLayer)
    show: null,                   // the show the phone holds, as the computer names it (noteShow)
    rev: 0,                       // the newest whole-project message taken in (refetch)
    showFloor: 0,                 // this phone's saves up to this number were made for an
                                  // older show: their answers and echoes are let go (noteShow)
    pads: new Map(), padNames: new Map(), frame: 0,
    hold: null,                   // a held arrow: {stop, live}
    confirm: null,                // the open confirm's answer: (yes) => {}
    press: null,                  // the finger's touch that has made no tap yet: {x, y, t}
    tap: null,                    // the last tap that counted: {x, y, t, what, moved} (oneTap)
    sendTimer: null, lastSend: 0,
};

// ── the show ──────────────────────────────────────────────────────────────

function layers() {
    return (app.project && Array.isArray(app.project.layers)) ? app.project.layers : [];
}

function layerById(id) {
    return layers().find(l => l && l.id === id) || null;
}

function hl() {
    return idmHighlightOf(app.project && app.project.idmHighlight);
}

function target() {
    return idmTargetOf(r, app.project, hl());
}

function activeCanvas() {
    return idmActiveCanvas(r, app.project, hl(), S.canvas);
}

function adopt(project) {
    if (!project || typeof project !== 'object') return;
    delete project._replace;
    delete project._rev;
    app.project = project;
    if (S.stroke && !layerById(S.stroke.layerId)) S.stroke = null;
    else if (S.stroke) restroke();
    render();
}

// The show as the computer holds it now, and which show it is. A read
// that a newer whole-project message overtook on the socket is let go.
async function refetch() {
    try {
        const res = await fetch('/api/project', { cache: 'no-store' });
        if (res.ok) {
            const rev = Number(res.headers.get('X-Project-Rev'));
            const project = await res.json();
            if (!(Number.isFinite(rev) && rev < S.rev)) {
                if (Number.isFinite(rev)) S.rev = rev;
                noteShow(res.headers.get('X-Project-Show'));
                adopt(project);
            }
        }
    } catch (_) { /* the socket's next message brings it */ }
    checkShow();
}

// The show the phone now holds (routes_project show_token). Another one
// than before (2026-11-29: the computer opened another show while a save
// of the phone's was still waiting its turn, and it landed on the new
// show's screen of the same number): the saves still queued are dropped at
// their turn (putLayer), the computer refuses one already on its way, and
// this phone's Undo and Redo, and a paint under way, belong to the old
// show and go with it. The new show is taken in by the caller.
function noteShow(token) {
    if (typeof token !== 'string' || !token) return;
    const was = S.show;
    S.show = token;
    if (was === null || was === token) return;
    S.showFloor = S.seq;
    S.undo = [];
    S.redo = [];
    S.stroke = null;
    plog('idm_phone_show_changed', { queued: S.putChains.size },
        { msg: 'Phone follows the show the computer opened; its own undo steps and any save still waiting were dropped' });
}

// Is a show open on the computer: the launch's question answered, or a
// show past its untouched startup state.
async function checkShow() {
    try {
        const res = await fetch('/api/idm-phone/show', { cache: 'no-store' });
        if (res.ok) {
            const data = await res.json();
            S.showOpen = !!data.open;
            render();
        }
    } catch (_) { /* keep what we knew */ }
}

// A save of a screen. Its answer comes back by its own way, apart from the
// socket, and can land after newer news of the screen the socket brought:
// the save's own echo, another device's change, an undo on the computer
// (2026-11-25: the computer undid the phone's changes, the answer to the
// phone's Undo landed after it and put the screen from before the undo
// back on the phone, a mark the show no longer had, with a Redo for it).
// So the answer is taken in only while nothing newer of the screen is
// here: no later save of it from this phone, and its echo not yet in. The
// echo comes on the socket in order with everything else, so once it is
// in, the socket's copy is the newer one.
//
// One screen's saves go to the computer one after another, in the order
// they were made, each once the one before it is answered (2026-11-27):
// a save carries the screen's whole mark list, and the threaded server
// can finish two at once out of order, so a fast Undo and Redo let the
// Undo's copy land last and the show lost the mark the Redo put back.
// The computer keeps its own saves in order the same way (app-core.js
// _queueLayerWrite). Only the send waits: the phone's screen took the
// change on the tap, and the body is taken now.
//
// Each save names the show it was made for (?show=, noteShow): one whose
// turn comes after the computer opened another show is dropped, and the
// computer refuses one that was on its way (routes_layers
// _phone_save_refusal). A save the computer refuses for any reason says
// why and the screen goes back as the show holds it (refusedSave);
// `onRefused` puts back what the caller did around it.
const OTHER_SHOW = 'The computer opened another show, so this change was not saved.';
const DROPPED = { dropped: true };

function putLayer(layer, idm, onRefused) {
    S.seq += 1;
    const seq = S.seq, id = layer.id, show = S.show;
    S.putSent.set(id, seq);
    const url = `/api/layer/${id}?edited=1&seq=${seq}&client=${encodeURIComponent(ORIGIN)}`
        + (show ? `&show=${encodeURIComponent(show)}` : '');
    const body = JSON.stringify({ idm });
    const prev = S.putChains.get(id) || Promise.resolve();
    const sent = prev.then(() => ((show && show !== S.show) ? DROPPED : fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body,
    })));
    const turn = sent.then(() => undefined, () => undefined);
    S.putChains.set(id, turn);
    turn.then(() => { if (S.putChains.get(id) === turn) S.putChains.delete(id); });
    return sent.then(res => {
        if (res === DROPPED) {
            toast(OTHER_SHOW);
            plog('idm_phone_save_dropped', { layerId: id, seq },
                { level: 'warn', msg: `Phone change to screen #${id} was not sent: the computer opened another show` });
            return null;
        }
        return res.ok ? res.json() : refusedSave(res, id, seq, show, onRefused);
    }).then(saved => {
        if (saved && saved.id === layer.id) {
            if (seq > S.showFloor && S.putSent.get(saved.id) === seq && (S.putEchoed.get(saved.id) || 0) < seq) {
                const i = layers().findIndex(l => l && l.id === saved.id);
                if (i >= 0) app.project.layers[i] = saved;
            } else {
                plog('idm_phone_answer_older', { layerId: saved.id, seq },
                    { level: 'debug', msg: `Phone kept screen #${saved.id} as it is: the answer to its save landed after newer news of it` });
            }
            render();
        }
        return saved;
    }).catch((err) => {
        toast('The change did not reach the computer. Check the connection.');
        plog('idm_phone_save_failed', { layerId: layer.id, error: String((err && err.message) || err) },
            { level: 'warn', msg: `Phone change to screen #${layer.id} did not reach the computer` });
        return null;
    });
}

// A save the computer refused (a locked screen, another show open, the
// screen gone): said in plain words, the computer's own where it gives
// them, and the screen put back as the show holds it, unless a newer save
// of it from this phone follows (its answer settles the screen). Another
// show: the phone follows the show the computer has open.
async function refusedSave(res, id, seq, show, onRefused) {
    let data = null;
    try { data = await res.json(); } catch (_) { /* no words with it */ }
    const words = data && typeof data.error === 'string' ? data.error.trim() : '';
    const why = res.status === 404 ? 'That screen is no longer in the show, so the change was not saved.'
        : (words || 'The computer did not save the change.');
    toast(why);
    plog('idm_phone_save_refused', { layerId: id, seq, status: res.status, why },
        { level: 'warn', msg: `Phone change to screen #${id} was refused: ${why}` });
    if (data && data.showChanged) {
        await refetch();
        return null;
    }
    if (typeof onRefused === 'function') onRefused();
    if (S.putSent.get(id) !== seq || show !== S.show) return null;
    try {
        const got = await fetch('/api/project', { cache: 'no-store' });
        if (!got.ok) return null;
        const project = await got.json();
        if (S.putSent.get(id) !== seq || !app.project) return null;
        if (got.headers.get('X-Project-Show') !== S.show) {
            await refetch();
            return null;
        }
        const now = (Array.isArray(project.layers) ? project.layers : []).find(l => l && l.id === id);
        if (now) {
            const i = layers().findIndex(l => l && l.id === id);
            if (i >= 0) app.project.layers[i] = now;
            if (S.stroke && S.stroke.layerId === id) {
                S.stroke.base = idmBlockOf(r, now);
                restroke();
            }
        } else {
            app.project.layers = layers().filter(l => l && l.id !== id);
            if (S.stroke && S.stroke.layerId === id) S.stroke = null;
        }
        plog('idm_phone_put_back', { layerId: id, seq, there: !!now },
            { msg: `Phone put screen #${id} back as the show holds it` });
        render();
    } catch (_) { /* the socket's next news of the screen brings it */ }
    return null;
}

// ── the highlight ─────────────────────────────────────────────────────────

function setHighlight(next) {
    if (!app.project) return;
    const value = next ? { layerId: next.layerId, key: next.key } : null;
    app.project.idmHighlight = value;
    if (value) {
        const l = layerById(value.layerId);
        if (l) S.canvas = idmCanvasIdOf(r, l);
    }
    sendHighlight();
    render();
}

// Throttled: at most one send per SEND_MS, the newest position last.
function sendHighlight() {
    if (!socket || S.sendTimer) return;
    const flush = () => {
        S.sendTimer = null;
        S.lastSend = Date.now();
        if (!socket) return;
        const h = app.project ? idmHighlightOf(app.project.idmHighlight) : null;
        socket.emit('idm_highlight', { layerId: h ? h.layerId : null, key: h ? h.key : null, origin: ORIGIN });
    };
    const wait = SEND_MS - (Date.now() - S.lastSend);
    if (wait <= 0) flush();
    else S.sendTimer = setTimeout(flush, wait);
}

// A finger on an arrow: one step at once, then the repeat while it stays.
function holdArrow(dir) {
    holdStop();
    S.hold = idmHoldStart(() => jobs.move(dir, false), { still: () => !blocked() && !S.sheet });
}

function holdStop() {
    const h = S.hold;
    S.hold = null;
    if (h) h.stop();
}

function blocked() {
    return !S.connected || S.guide || !app.project || !S.showOpen || !idmCanvasList(r, app.project).length;
}

const jobs = {
    move(dir, cabinet) {
        if (blocked() || swapRefuses()) return;
        const t = target();
        if (!t) {
            const start = idmStartModule(r, { canvasId: activeCanvas() });
            if (start) setHighlight(start);
            return;
        }
        const pick = idmStepFrom(r, t, dir, cabinet || S.cabinet);
        if (pick) setHighlight(pick);
        paintHere();
    },
    mark: {
        press() { startMark(); },
        release() { endMark(); },
    },
    undo() { undo(); },
    redo() { redo(); },
    fieldColor() {
        const cur = fieldNow().color;
        const i = FIELD_CYCLE.indexOf(cur);
        setField(FIELD_CYCLE[(i + 1) % FIELD_CYCLE.length]);
    },
    nextScreen() {
        if (blocked() || swapRefuses()) return;
        const next = idmNextScreenFrom(r, hl(), activeCanvas());
        if (next) setHighlight(next);
    },
    nextCanvas() {
        if (blocked() || swapRefuses()) return;
        const next = idmNextCanvasFrom(r, app.project, activeCanvas());
        if (!next) {
            toast('This show has one canvas with screens.');
            return;
        }
        S.canvas = next.canvasId;
        setHighlight(next);
        const c = idmCanvasList(r, app.project).find(x => x.id === next.canvasId);
        toast(`Canvas: ${(c && c.name) || 'Canvas'}`);
    },
    clearHighlight() {
        if (!app.project) return;
        setHighlight(null);
    },
};

// ── marking ───────────────────────────────────────────────────────────────

function lockedNote(layer) {
    const by = idmLockedBy(app.project, layer);
    if (!by.length) return false;
    toast(idmLockedMessage(by));
    return true;
}

// A press of Mark (or A / Cross): the highlighted module marked or cleared,
// the paint begun. With no highlight, it starts one.
function startMark() {
    if (blocked() || S.stroke || swapRefuses()) return;
    const t = target();
    if (!t) {
        jobs.move('right', false);
        return;
    }
    if (lockedNote(t.layer)) return;
    const base = idmBlockOf(r, t.layer);
    S.stroke = {
        layerId: t.layer.id, base, touched: [t.key],
        mode: base.marks[t.key] ? 'clear' : 'mark',
    };
    restroke();
    render();
}

// A move with the paint on: the module reached takes the paint's change, on
// the paint's own screen.
function paintHere() {
    const st = S.stroke;
    const t = target();
    if (!st || !t || t.layer.id !== st.layerId || st.touched.includes(t.key)) return;
    st.touched.push(t.key);
    restroke();
    render();
}

// The paint over the screen as it stands (another device's change that
// landed meanwhile is the new base).
function restroke() {
    const st = S.stroke;
    const layer = st && layerById(st.layerId);
    if (!layer) return;
    const block = JSON.parse(JSON.stringify(st.base));
    st.touched.forEach(k => idmApplyMark(block, k, st.mode, 'color', DEFAULT_COLOR));
    layer.idm = block;
}

// Mark let go: the paint is one change, one undo step.
function endMark() {
    const st = S.stroke;
    S.stroke = null;
    if (!st) return;
    const layer = layerById(st.layerId);
    if (!layer) return;
    const before = st.base;
    const after = layer.idm;
    if (idmCanonical(before) === idmCanonical(after)) return;
    const action = st.mode === 'clear'
        ? (st.touched.length > 1 ? 'Clear Module Marks' : 'Clear Module Mark')
        : (st.touched.length > 1 ? 'Mark Modules' : 'Mark Module');
    commit(layer, before, after, action);
}

function commit(layer, before, after, action) {
    const modules = (b) => Object.keys((b && b.marks) || {});
    const was = new Set(modules(before)), now = new Set(modules(after));
    const changed = [...new Set([...was, ...now])].filter(k => was.has(k) !== now.has(k));
    putLayer(layer, after).then(saved => {
        plog('idm_phone_mark', {
            action, layerId: layer.id, name: layer.name || '', modules: changed.length, keys: changed.slice(0, 8),
            marked: now.size, saved: !!saved,
        }, { level: saved ? 'info' : 'warn',
            msg: `Phone: ${action} on ${layer.name || 'Screen'} (#${layer.id}), ${changed.length} module${changed.length === 1 ? '' : 's'}`
                + (saved ? `, ${now.size} marked` : ', not saved') });
        if (!saved) return;
        S.undo.push({ layerId: layer.id, before, after: saved.idm === undefined ? null : saved.idm, action });
        if (S.undo.length > UNDO_MAX) S.undo.shift();
        // a new change ends the redo steps, as it does on the computer
        S.redo = [];
        render();
    });
    render();
}

// A Swapped checkbox (`on`): the module's mark leaves the wall and its row
// moves to the Swapped list on every device; an uncheck there puts both
// back. Undo takes either back.
function setSwapped(layerId, key, on = true) {
    if (blocked()) { render(); return; }
    const layer = layerById(layerId);
    const map = layer && layer.idm && (on ? layer.idm.marks : layer.idm.swapped);
    if (!layer || !map || !map[key]) { render(); return; }
    if (lockedNote(layer)) { render(); return; }
    const before = idmBlockOf(r, layer);
    const after = idmBlockOf(r, layer);
    if (!(on ? idmApplySwapped(after, key) : idmApplyUnswapped(after, key))) return;
    layer.idm = after;
    commit(layer, before, after, on ? 'Module Swapped' : 'Module Not Swapped');
}

// Clear list (owner, 2026-11-30): the swap list emptied when the job is
// done, every free screen's open marks and Swapped list, after a confirm
// that says how many of each and what a lock keeps. One undo step here
// ({kind: 'many', items}) and one on the computer.
// Clear all marks in the Menu (owner, 2026-11-30) is the same clear with
// the computer's words: `all` picks its confirm and undo name, and it
// closes the Menu once it has cleared.
function clearList(all = false) {
    if (blocked()) { render(); return; }
    const plan = idmClearListPlan(app.project, r);
    if (!plan.free.length) {
        if (plan.locked) toast(plan.locked);
        render();
        return;
    }
    const action = all ? 'Clear All Marks' : 'Clear Swap List';
    askConfirm(all ? plan.allText : plan.text, 'Clear').then(yes => {
        if (!yes || blocked()) return;
        // the screens as they are now, a lock taken since kept out
        const now = idmClearListPlan(app.project, r);
        const items = now.free.map(layer => {
            const before = idmBlockOf(r, layer);
            const after = { ...idmBlockOf(r, layer), marks: {} };
            delete after.swapped;
            layer.idm = after;
            return { layer, before, after };
        });
        if (!items.length) return;
        if (all && S.sheet === 'menu') closeSheet();
        render();
        Promise.all(items.map(it => putLayer(it.layer, it.after))).then(saved => {
            const done = [];
            items.forEach((it, i) => {
                const s = saved[i];
                if (s) done.push({ layerId: it.layer.id, before: it.before, after: s.idm === undefined ? null : s.idm });
            });
            plog(all ? 'idm_phone_clear_all' : 'idm_phone_clear_list', { swapped: now.swapped, open: now.open,
                screens: done.length, held: now.held.map(l => l.id) }, { level: done.length ? 'info' : 'warn',
                msg: (all ? 'Phone cleared all marks' : 'Phone cleared the swap list')
                    + `: ${now.swapped} swapped, ${now.open} still to swap`
                    + (done.length < items.length ? `, ${items.length - done.length} screen(s) not saved` : '') });
            if (!done.length) return;
            S.undo.push({ kind: 'many', items: done, action });
            if (S.undo.length > UNDO_MAX) S.undo.shift();
            S.redo = [];
            render();
        });
    });
}

// A small confirm in the middle of the screen: `text`, then `ok` or
// Cancel (a tap off the box is Cancel). Resolves true on `ok`.
function askConfirm(text, ok) {
    if (S.confirm) S.confirm(false);
    return new Promise(resolve => {
        $('ph-confirm-text').textContent = text;
        $('ph-confirm-ok').textContent = ok;
        $('ph-confirm').hidden = false;
        S.confirm = (yes) => {
            S.confirm = null;
            $('ph-confirm').hidden = true;
            resolve(!!yes);
        };
    });
}

// This phone's Undo of a change to several screens (Clear list), while
// every one of them still is what it left.
function undoMany(entry) {
    const live = entry.items.map(it => layerById(it.layerId));
    const same = (l, idm) => !!l && idmCanonical(l.idm === undefined ? null : l.idm) === idmCanonical(idm);
    if (live.some((l, i) => !same(l, entry.items[i].after))) {
        S.undo = [];
        toast('A screen was changed on another device since, so it was left as it is.');
        plog('idm_phone_undo_refused', { action: entry.action, why: 'changed on another device' },
            { level: 'warn', msg: `Phone undo of ${entry.action} refused: a screen changed on another device` });
        render();
        return;
    }
    if (live.some(l => lockedNote(l))) {
        S.undo.push(entry);
        return;
    }
    S.redo.push(entry);
    entry.items.forEach((it, i) => {
        live[i].idm = it.before;
        putLayer(live[i], it.before, () => moveStep(S.redo, S.undo, entry)).then(saved => {
            if (saved) it.before = saved.idm === undefined ? null : saved.idm;
            render();
        });
    });
    plog('idm_phone_undo', { action: entry.action, layers: entry.items.map(it => it.layerId) },
        { msg: `Phone undid ${entry.action} on ${entry.items.length} screen${entry.items.length === 1 ? '' : 's'}` });
    toast(`Undone: ${entry.action}`);
    render();
}

function undo() {
    if (S.stroke) return;
    const entry = S.undo.pop();
    if (!entry) {
        toast('Nothing to undo from this phone.');
        return;
    }
    if (entry.kind === 'swap') {
        undoSwap(entry);
        return;
    }
    if (entry.kind === 'many') {
        undoMany(entry);
        return;
    }
    const layer = layerById(entry.layerId);
    if (!layer) {
        toast('That screen is gone, so there is nothing to undo there.');
        return;
    }
    if (idmCanonical(layer.idm === undefined ? null : layer.idm) !== idmCanonical(entry.after)) {
        S.undo = [];
        toast('That screen was changed on another device since, so it was left as it is.');
        plog('idm_phone_undo_refused', { layerId: layer.id, action: entry.action, why: 'changed on another device' },
            { level: 'warn', msg: `Phone undo of ${entry.action} refused: the screen changed on another device` });
        return;
    }
    if (lockedNote(layer)) {
        S.undo.push(entry);
        return;
    }
    layer.idm = entry.before;
    S.redo.push(entry);
    putLayer(layer, entry.before, () => moveStep(S.redo, S.undo, entry)).then(saved => {
        // what the screen holds now, as the computer keeps it, is what
        // Redo looks for
        if (saved) entry.before = saved.idm === undefined ? null : saved.idm;
        render();
    });
    plog('idm_phone_undo', { layerId: layer.id, action: entry.action },
        { msg: `Phone undid ${entry.action} on ${layer.name || 'Screen'} (#${layer.id})` });
    toast(`Undone: ${entry.action}`);
    render();
}

// An Undo or Redo the computer refused: its step goes back where it was,
// as the screen does (refusedSave).
function moveStep(from, to, entry) {
    const i = from.lastIndexOf(entry);
    if (i < 0) return;
    from.splice(i, 1);
    to.push(entry);
}

// The redo step at hand, while its screen still holds what this phone's
// Undo left there; otherwise null.
function redoNext() {
    const entry = S.redo[S.redo.length - 1];
    if (entry && entry.kind === 'swap') return idmCanonical(swapNow()) === idmCanonical(entry.before) ? entry : null;
    if (entry && entry.kind === 'many') {
        return entry.items.every(it => {
            const l = layerById(it.layerId);
            return !!l && idmCanonical(l.idm === undefined ? null : l.idm) === idmCanonical(it.before);
        }) ? entry : null;
    }
    const layer = entry && layerById(entry.layerId);
    if (!layer) return null;
    return idmCanonical(layer.idm === undefined ? null : layer.idm) === idmCanonical(entry.before) ? entry : null;
}

function redo() {
    if (S.stroke) return;
    const entry = redoNext();
    if (!entry) {
        toast(S.redo.length ? 'That screen was changed on another device since, so it was left as it is.'
            : 'Nothing to redo from this phone.');
        render();
        return;
    }
    if (entry.kind === 'swap') {
        S.redo.pop();
        S.undo.push(entry);
        putSwap(entry.after).then(saved => {
            if (saved) entry.after = saved;
            render();
        });
        plog('idm_phone_redo', { action: entry.action }, { msg: `Phone redid ${entry.action}` });
        toast(`Redone: ${entry.action}`);
        render();
        return;
    }
    if (entry.kind === 'many') {
        const live = entry.items.map(it => layerById(it.layerId));
        if (live.some(l => lockedNote(l))) return;
        S.redo.pop();
        S.undo.push(entry);
        entry.items.forEach((it, i) => {
            live[i].idm = it.after;
            putLayer(live[i], it.after, () => moveStep(S.undo, S.redo, entry)).then(saved => {
                if (saved) it.after = saved.idm === undefined ? null : saved.idm;
                render();
            });
        });
        plog('idm_phone_redo', { action: entry.action, layers: entry.items.map(it => it.layerId) },
            { msg: `Phone redid ${entry.action} on ${entry.items.length} screen${entry.items.length === 1 ? '' : 's'}` });
        toast(`Redone: ${entry.action}`);
        render();
        return;
    }
    const layer = layerById(entry.layerId);
    if (lockedNote(layer)) return;
    S.redo.pop();
    layer.idm = entry.after;
    S.undo.push(entry);
    putLayer(layer, entry.after, () => moveStep(S.undo, S.redo, entry)).then(saved => {
        if (saved) entry.after = saved.idm === undefined ? null : saved.idm;
        render();
    });
    plog('idm_phone_redo', { layerId: layer.id, action: entry.action },
        { msg: `Phone redid ${entry.action} on ${layer.name || 'Screen'} (#${layer.id})` });
    toast(`Redone: ${entry.action}`);
    render();
}

// ── Swap mode ─────────────────────────────────────────────────────────────

function swapNow() {
    return idmSwapOf(app.project && app.project.idmSwap);
}

// A move or a mark tried while Swap mode or Whole wall is on: refused,
// with a note that names which.
function swapRefuses() {
    const sw = swapNow();
    if (!sw.on && !sw.whole) return false;
    toast(`${sw.on ? 'Swap mode' : 'Whole wall'} is on. Turn it off in the swap list's Options to move or mark.`);
    return true;
}

// Swap mode as `swap`, on the computer and every device. The answer is
// the server's copy, or null when it did not get there.
function putSwap(swap) {
    app.project.idmSwap = swap;
    render();
    return fetch('/api/project/idm-swap', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ swap, origin: ORIGIN }),
    }).then(res => (res.ok ? res.json() : null)).then(data => {
        const saved = data && data.idmSwap ? idmSwapOf(data.idmSwap) : null;
        if (saved && app.project) app.project.idmSwap = saved;
        return saved;
    }).catch((err) => {
        toast('The change did not reach the computer. Check the connection.');
        plog('idm_phone_save_failed', { what: 'swap mode', error: String((err && err.message) || err) },
            { level: 'warn', msg: 'Phone Swap mode change did not reach the computer' });
        return null;
    });
}

// The switch, a color or Whole wall from the swap list: one change, one
// undo step here and on the computer.
function setSwap(patch) {
    if (blocked()) { render(); return; }
    const before = swapNow();
    const after = idmSwapOf({
        on: typeof patch.on === 'boolean' ? patch.on : before.on,
        color: idmColor(patch.color) || before.color,
        whole: typeof patch.whole === 'boolean' ? patch.whole : before.whole === true,
    });
    if (idmCanonical(before) === idmCanonical(after)) { render(); return; }
    const action = after.color !== before.color ? 'Swap Mode Color'
        : !!after.whole !== !!before.whole ? (after.whole ? 'Whole Wall On' : 'Whole Wall Off')
            : (after.on ? 'Swap Mode On' : 'Swap Mode Off');
    plog('idm_phone_swap', { on: after.on, color: after.color, whole: after.whole === true },
        { msg: `Phone turned Swap mode ${after.on ? 'on' : 'off'}, ${after.whole ? 'the whole wall' : 'modules to swap'} lit in ${after.color}` });
    putSwap(after).then(saved => {
        if (!saved) return;
        S.undo.push({ kind: 'swap', before, after: saved, action });
        if (S.undo.length > UNDO_MAX) S.undo.shift();
        S.redo = [];
        render();
    });
}

// This phone's Undo of its own Swap mode change, while Swap mode still is
// what it left.
function undoSwap(entry) {
    if (idmCanonical(swapNow()) !== idmCanonical(entry.after)) {
        S.undo = [];
        toast('Swap mode was changed on another device since, so it was left as it is.');
        plog('idm_phone_undo_refused', { action: entry.action, why: 'changed on another device' },
            { level: 'warn', msg: `Phone undo of ${entry.action} refused: Swap mode changed on another device` });
        render();
        return;
    }
    S.redo.push(entry);
    putSwap(entry.before).then(saved => {
        if (saved) entry.before = saved;
        render();
    });
    plog('idm_phone_undo', { action: entry.action }, { msg: `Phone undid ${entry.action}` });
    toast(`Undone: ${entry.action}`);
    render();
}

// ── the field ─────────────────────────────────────────────────────────────

function fieldNow() {
    return idmFieldSanitize(app.project && app.project.idmField);
}

function setField(color) {
    if (blocked()) return;
    const c = idmColor(color);
    if (!c) return;
    const field = { ...fieldNow(), color: c };
    if (field.color !== fieldNow().color) {
        plog('idm_phone_field', { color: c }, { msg: `Phone set the IDM field to ${c}` });
    }
    app.project.idmField = field;
    fetch('/api/project/idm-field', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ field, origin: ORIGIN }),
    }).catch(() => toast('The change did not reach the computer. Check the connection.'));
    render();
}

// A screen's Rows from picked on the swap list (owner, 2026-11-24): kept
// with the show for that screen, on every device, never an undo step (it
// rides in the field, as the tab sends it). Grouped screens touching it
// count as one screen and take the same pick (owner, 2026-12-03).
function setRowsFrom(layerId, value) {
    if (blocked() || !Number.isInteger(layerId) || !ROWS_FROM.includes(value)) return;
    const cur = fieldNow();
    const layer = layerById(layerId);
    const ids = layer ? idmRowsFromPeers(r, app.project, layer).map(l => l.id) : [layerId];
    const picks = { ...(idmRowsFromPicks(cur.rowsFrom) || {}) };
    ids.forEach(id => { picks[String(id)] = value; });
    const field = { ...cur, rowsFrom: picks };
    plog('idm_phone_rows_from', { layerId, rowsFrom: value },
        { msg: `Phone counts the rows of ${(layer && layer.name) || 'Screen'} (#${layerId}) from the ${value}` });
    app.project.idmField = field;
    fetch('/api/project/idm-field', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ field, origin: ORIGIN }),
    }).catch(() => toast('The change did not reach the computer. Check the connection.'));
    render();
}

// ── the page ──────────────────────────────────────────────────────────────

// What stands in the way of the controls, in plain words, or ''.
function messageNow() {
    const wait = phoneMessage({ connected: S.connected, guide: S.guide, loaded: !!app.project, showOpen: S.showOpen });
    if (wait) return wait;
    if (!idmCanvasList(r, app.project).length) {
        return layers().some(l => l && (l.type || 'screen') === 'screen')
            ? 'No screen is shown on the wall to step through. Show a screen on the computer.'
            : 'This show has no screens yet. Add one on the computer.';
    }
    return '';
}

function render() {
    const under = underTap();
    const msg = messageNow();
    // what stands in the way of the controls, when it changes
    if (msg !== S.saidMessage) {
        S.saidMessage = msg;
        plog('idm_phone_message', { message: msg }, {
            level: S.everConnected ? 'info' : 'debug',
            msg: msg ? `Phone page shows: ${msg}` : 'Phone page controls are up' });
    }
    const conn = $('ph-conn');
    if (conn) {
        conn.textContent = S.connected ? ((app.project && app.project.name) || 'Connected') : 'Not connected';
        conn.classList.toggle('on', S.connected);
    }
    renderTheme();
    $('ph-message').textContent = msg;
    $('ph-message').hidden = !msg;
    $('ph-controls').hidden = !!msg;
    if (msg) holdStop();
    $('ph-swap-open').hidden = !!msg;
    $('ph-menu-open').hidden = !!msg;
    if (msg) $('ph-swap-tag').hidden = true;
    // an open confirm goes with them
    if (msg && S.confirm) S.confirm(false);
    // the swap list and the menu wait behind a message like the controls do
    if (msg && (S.sheet === 'swap' || S.sheet === 'menu')) closeSheet();
    renderSheets();
    if (msg) return;
    renderReadout();
    renderField();
    renderSwap();
    renderList();
    renderOptions();
    if (S.tap && underTap() !== under) S.tap.moved = performance.now();
}

// Swap mode: the switch, its colors and Whole wall in the options, the
// tag on the main screen, and the arrows and Mark waiting while it is on.
function renderSwap() {
    const sw = swapNow();
    document.querySelectorAll('[data-ph-swap="on"], [data-ph-swap="off"]').forEach(b => {
        b.setAttribute('aria-pressed', (b.dataset.phSwap === 'on') === sw.on ? 'true' : 'false');
    });
    document.querySelectorAll('[data-ph-whole]').forEach(b => {
        b.setAttribute('aria-pressed', (b.dataset.phWhole === 'on') === !!sw.whole ? 'true' : 'false');
    });
    document.querySelectorAll('[data-ph-swap-color]').forEach(b => {
        b.setAttribute('aria-pressed', b.dataset.phSwapColor === sw.color ? 'true' : 'false');
    });
    $('ph-swap-tag').hidden = !sw.on && !sw.whole;
    $('ph-swap-tag-main').textContent = !sw.on ? 'Whole wall is on'
        : sw.whole ? 'Swap mode is on · Whole wall' : 'Swap mode is on';
    $('ph-swap-tag-sub').textContent = sw.whole
        ? 'Every module is lit in one color. Tap to go to its switch.'
        : 'Only the modules still to swap are lit. Tap to go to its switch.';
    // Swap mode waits with the arrows and Mark grayed; Whole wall alone
    // leaves them live, and a tap says Whole wall is on (swapRefuses).
    document.querySelectorAll('[data-ph-move], #ph-mark, [data-ph-step]').forEach(b => { b.disabled = sw.on; });
    if (sw.on || sw.whole) holdStop();
}

// The swap list's options, open or closed, and with them closed the line
// that says what is not the usual: nothing when it reads from the front
// with Swap mode and Whole wall off.
function renderOptions() {
    const sw = swapNow();
    const said = [];
    if (S.side === 'back') said.push('From the back');
    if (sw.on) said.push('Swap mode on');
    if (sw.whole) said.push('Whole wall on');
    const text = said.join(' \u00b7 ');
    const line = $('ph-swap-status');
    line.textContent = text;
    line.setAttribute('aria-label', `${text}. Open Options.`);
    line.hidden = S.options || !text;
    $('ph-swap-panel').hidden = !S.options;
    $('ph-swap-options').setAttribute('aria-expanded', S.options ? 'true' : 'false');
}

// The options open at the top, over the rows; closed, the rows are back
// where they stood. From the line or the main screen's tag they open at
// the switch that is on (`land`).
function setOptions(open, land = false) {
    const box = $('ph-swap-scroll');
    if (open && !S.options) S.optionsFrom = box.scrollTop;
    const shut = !open && S.options;
    S.options = open;
    renderOptions();
    if (shut) box.scrollTop = S.optionsFrom;
    if (!open) return;
    box.scrollTop = 0;
    if (!land) return;
    const sw = swapNow();
    const at = document.querySelector(sw.on ? '[data-ph-swap="on"]' : sw.whole ? '[data-ph-whole="on"]'
        : `[data-ph-side="${S.side}"]`);
    at.focus({ preventScroll: true });
    at.scrollIntoView({ block: 'nearest' });
}

// ── the theme and the sheets ──────────────────────────────────────────────

function renderTheme() {
    const light = themeNow() === 'light';
    showTheme();
    const btn = $('ph-theme');
    if (btn) {
        const label = light ? 'Dark mode' : 'Light mode';
        btn.setAttribute('aria-label', label);
        btn.title = label;
    }
}

const SHEETS = { menu: 'ph-menu-sheet', swap: 'ph-swap-sheet', pad: 'ph-pad-sheet' };

function renderSheets() {
    Object.keys(SHEETS).forEach(name => { $(SHEETS[name]).hidden = S.sheet !== name; });
    // the controls underneath are out of reach while a sheet covers them
    const app = $('ph-app');
    if (S.sheet) app.setAttribute('aria-hidden', 'true');
    else app.removeAttribute('aria-hidden');
}

// A sheet opens as a step of the phone's history, so its own back
// gesture (or the browser's Back) closes it, as Back on the sheet does.
// The controller's list opens from the menu as a step past it: Back
// returns to the menu.
function openSheet(name) {
    if (S.sheet === name || !SHEETS[name]) return;
    const replace = !!S.sheet && !(S.sheet === 'menu' && name === 'pad');
    S.sheet = name;
    S.options = false;
    try {
        if (replace) history.replaceState({ phSheet: name }, '');
        else history.pushState({ phSheet: name }, '');
    } catch (_) { /* no history: Back on the sheet still closes it */ }
    render();
    const sheet = $(SHEETS[name]);
    const back = sheet && sheet.querySelector('.ph-back');
    if (back) back.focus({ preventScroll: true });
}

function closeSheet() {
    if (!S.sheet) return;
    const pushed = !!(history.state && history.state.phSheet);
    S.sheet = null;
    render();
    if (pushed) {
        try { history.back(); } catch (_) { /* closed already */ }
    }
}

// The place reads whole on its one line: on a narrow phone, or a wider
// system font, the type steps down until it fits rather than being cut
// short ("Col 1, Row 1 · Bottom right mod…").
const PLACE_PX = 18, PLACE_MIN_PX = 11;
function fitPlace() {
    const el = $('ph-place');
    if (!el) return;
    el.style.fontSize = '';
    for (let px = PLACE_PX; px > PLACE_MIN_PX && el.scrollWidth > el.clientWidth; px--) {
        el.style.fontSize = `${px - 1}px`;
    }
}
window.addEventListener('resize', fitPlace);

function renderReadout() {
    const t = target();
    // Where it is first, read from the side the swap list is set to, then
    // its screen, Cabinet ID and Module ID.
    const back = S.side === 'back';
    const bottom = !!t && idmRowsFrom(app.project, t.layer, r) === 'bottom';
    const d = t ? idmDescribe(r, t.layer, t.key, { back, bottom, project: app.project }) : null;
    const mark = t && t.layer.idm && t.layer.idm.marks ? t.layer.idm.marks[t.key] : null;
    $('ph-place').textContent = d ? d.place : 'No module highlighted';
    fitPlace();
    $('ph-ids').textContent = d
        ? `${back ? 'From the back · ' : ''}${bottom ? 'Rows from the bottom · ' : ''}${d.screen} · ${d.ids}`
        : 'Tap an arrow to start.';
    const state = $('ph-state');
    state.textContent = mark ? 'Marked' : '';
    state.classList.toggle('marked', !!mark);
    $('ph-mark').textContent = mark ? 'Clear mark' : 'Mark';
    // The menu: where the highlight is, and the canvas the controls are
    // on; Change canvas goes to the next one. With one canvas it only
    // names it.
    $('ph-menu-where').textContent = d ? `Highlight on ${d.screen} · ${d.place}` : 'No module highlighted';
    const canvases = idmCanvasList(r, app.project);
    const cid = activeCanvas();
    const c = canvases.find(x => x.id === cid);
    const name = (c && c.name) || 'Canvas';
    $('ph-canvas-name').textContent = name;
    $('ph-canvas-one').hidden = canvases.length >= 2;
    const canvasBtn = $('ph-canvas-next');
    canvasBtn.disabled = canvases.length < 2;
    canvasBtn.setAttribute('aria-label', canvases.length < 2
        ? `Canvas: ${name}, the only canvas with screens` : `Change canvas. Now on ${name}.`);
    document.querySelectorAll('[data-ph-step]').forEach(b => {
        b.setAttribute('aria-pressed', (b.dataset.phStep === 'cabinet') === S.cabinet ? 'true' : 'false');
    });
    // the main screen's pair and the swap list's, the same way
    const canUndo = S.undo.length > 0, canRedo = !!redoNext();
    ['ph-undo', 'ph-swap-undo'].forEach(id => { $(id).disabled = !canUndo; });
    ['ph-redo', 'ph-swap-redo'].forEach(id => { $(id).disabled = !canRedo; });
    $('ph-clear').disabled = !hl();
    // Clear all marks: there while any screen has a mark or a Swapped
    // entry, as Clear list is on the swap list
    const toClear = idmClearListPlan(app.project, r);
    $('ph-clear-marks').hidden = !(toClear.free.length + toClear.held.length);
}

function renderField() {
    const f = fieldNow();
    document.querySelectorAll('[data-ph-field]').forEach(b => {
        b.setAttribute('aria-pressed', b.dataset.phField === f.color ? 'true' : 'false');
    });
}

function renderList() {
    const host = $('ph-list');
    const groups = idmMarkGroups(r, app.project, { back: S.side === 'back' });
    const done = idmSwappedGroups(r, app.project, { back: S.side === 'back' });
    const h = hl();
    document.querySelectorAll('[data-ph-side]').forEach(b => {
        b.setAttribute('aria-pressed', b.dataset.phSide === S.side ? 'true' : 'false');
    });
    // how the rows read: one way for every screen listed, or each its own.
    // Col 1 is the same column from either side (owner, 2026-12-02), so
    // from behind it is on the right.
    const ways = new Set(groups.concat(done).map(g => g.rowsFrom));
    const face = S.side === 'back' ? 'back' : 'front';
    const side = S.side === 'back' ? 'right' : 'left';
    $('ph-side-label').textContent = ways.size > 1
        ? `Columns counted from the ${side} as you face the ${face} of the wall; rows from the top or bottom, as set for each screen below.`
        : `Counted from the ${ways.has('bottom') ? 'bottom' : 'top'} ${side} as you face the ${face} of the wall.`;
    // the count is what is left to swap; the Swapped list counts its own
    const total = groups.reduce((n, g) => n + g.rows.length, 0);
    const swapped = done.reduce((n, g) => n + g.rows.length, 0);
    $('ph-count').textContent = total ? `(${total})` : '';
    $('ph-swap-open').textContent = total ? `Swap list (${total})` : 'Swap list';
    renderRowsFrom(groups.concat(done));
    const mixed = ways.size > 1;
    host.innerHTML = '';
    // with every row checked, "All swapped" and Clear list say it all
    if (!groups.length && !swapped) {
        const empty = document.createElement('div');
        empty.className = 'ph-empty';
        empty.textContent = 'No marks yet. Mark a bad module and it is listed here.';
        host.appendChild(empty);
    }
    groups.forEach(g => listGroup(host, g, h, false, mixed));
    // Clear list: there while the list has a row; with nothing left to
    // swap it is the next step, beside "All swapped"
    const allDone = !!swapped && !total;
    $('ph-clear-bar').hidden = !(total + swapped);
    $('ph-clear-bar').classList.toggle('done', allDone);
    $('ph-all-swapped').hidden = !allDone;
    $('ph-swapped').hidden = !swapped;
    $('ph-swapped-count').textContent = swapped ? `(${swapped})` : '';
    const list = $('ph-swapped-list');
    list.innerHTML = '';
    done.forEach(g => listGroup(list, g, h, true, mixed));
}

// Rows from in the options: one line for each screen (or joined wall) on
// either list, its Top / Bottom switch beside its name; Bottom is for a
// wall stacked on the ground. A screen has one, though both lists head it.
function renderRowsFrom(groups) {
    const host = $('ph-rows-from');
    host.innerHTML = '';
    host.hidden = !groups.length;
    if (!groups.length) return;
    const title = document.createElement('div');
    title.className = 'ph-rows-title';
    title.textContent = 'Rows from';
    host.appendChild(title);
    const seen = new Set();
    groups.forEach(g => {
        if (seen.has(g.layer.id)) return;
        seen.add(g.layer.id);
        const name = g.name || g.layer.name || 'Screen';
        const rows = document.createElement('div');
        rows.className = 'ph-rows';
        const word = document.createElement('span');
        word.className = 'ph-rows-name';
        word.textContent = name;
        const seg = document.createElement('div');
        seg.className = 'ph-seg';
        seg.setAttribute('role', 'group');
        seg.setAttribute('aria-label', `${name}: rows counted from the`);
        ROWS_FROM.forEach(v => {
            const b = document.createElement('button');
            b.type = 'button';
            b.dataset.phRows = v;
            b.dataset.phLayer = String(g.layer.id);
            b.setAttribute('aria-pressed', g.rowsFrom === v ? 'true' : 'false');
            b.textContent = v === 'bottom' ? 'Bottom' : 'Top';
            seg.appendChild(b);
        });
        rows.appendChild(word);
        rows.appendChild(seg);
        host.appendChild(rows);
    });
}

// One heading's rows in a list: its name (a screen's, or the group's for
// grouped screens that touch, one joined wall; idm-core listHeadings),
// then a row per module with its Swapped checkbox (checked on the Swapped list).
// The heading says which way its rows count when that is from the bottom,
// or when the screens listed differ (`mixed`).
function listGroup(host, g, h, swapped, mixed) {
    const name = g.name || g.layer.name || 'Screen';
    const head = document.createElement('div');
    head.className = 'ph-group';
    const label = document.createElement('span');
    label.className = 'ph-group-name';
    label.textContent = name;
    head.appendChild(label);
    head.dataset.phRowsFrom = g.rowsFrom;
    if (mixed || g.rowsFrom === 'bottom') {
        const way = document.createElement('span');
        way.className = 'ph-group-rows';
        way.textContent = `Rows from the ${g.rowsFrom}`;
        head.appendChild(way);
    }
    host.appendChild(head);
    g.rows.forEach(x => {
        const words = `${name} · ${x.place}`;
        const row = document.createElement('div');
        row.className = 'ph-row' + (swapped ? ' done' : '')
            + (h && h.layerId === x.layer.id && h.key === x.key ? ' here' : '');
        row.dataset.phLayer = String(x.layer.id);
        row.dataset.phKey = x.key;
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'ph-row-go';
        const chip = document.createElement('span');
        chip.className = 'ph-chip' + (x.style === 'x' ? ' x' : '');
        if (x.style === 'x') chip.style.setProperty('--chip', x.color);
        else chip.style.background = x.color;
        const text = document.createElement('span');
        text.className = 'ph-row-text';
        // where it is first, then its Cabinet ID and Module ID
        text.textContent = x.place;
        const where = document.createElement('span');
        where.className = 'ph-row-where';
        where.textContent = x.ids;
        text.appendChild(where);
        go.appendChild(chip);
        go.appendChild(text);
        go.setAttribute('aria-label', `Go to ${words}`);
        const tick = document.createElement('label');
        tick.className = 'ph-swap';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = swapped;
        box.dataset.phSwap = '1';
        box.setAttribute('aria-label', `Swapped: ${words}`);
        tick.appendChild(box);
        tick.appendChild(document.createTextNode('Swapped'));
        row.appendChild(go);
        row.appendChild(tick);
        host.appendChild(row);
    });
}

// ── a game controller paired with the phone ──────────────────────────────

function padList() {
    try {
        return Array.from((typeof navigator.getGamepads === 'function' && navigator.getGamepads()) || [])
            .filter(p => p && p.connected !== false);
    } catch (_) { return []; }
}

// The menu's Controller buttons shows while one is connected; it opens
// the button list.
function padHelp() {
    const none = S.padNames.size === 0;
    $('ph-pad-open').hidden = none;
    $('ph-pad-name').textContent = [...S.padNames.values()].join(', ');
    if (none && S.sheet === 'pad') closeSheet();
}

function padRun() {
    const want = S.padNames.size > 0 && document.visibilityState !== 'hidden';
    if (want && !S.frame) {
        const tick = () => {
            S.frame = 0;
            if (!padTick()) return;
            S.frame = requestAnimationFrame(tick);
        };
        S.frame = requestAnimationFrame(tick);
    } else if (!want && S.frame) {
        cancelAnimationFrame(S.frame);
        S.frame = 0;
    }
    if (!want) {
        if (S.stroke) endMark();
        S.pads.clear();
    }
}

function padTick(now = performance.now()) {
    if (!S.padNames.size || document.visibilityState === 'hidden') return false;
    for (const pad of padList()) {
        if (!S.padNames.has(pad.index)) {
            S.padNames.set(pad.index, idmPadName(pad.id));
            padHelp();
        }
        const { state, actions } = idmPadFrame(S.pads.get(pad.index), pad, now);
        S.pads.set(pad.index, state);
        for (const a of actions) idmPadDispatch(jobs, a);
    }
    return true;
}

window.addEventListener('gamepadconnected', (e) => {
    const pad = e && e.gamepad;
    if (!pad) return;
    S.padNames.set(pad.index, idmPadName(pad.id));
    plog('idm_phone_pad', { connected: true, name: idmPadName(pad.id), buttons: (pad.buttons || []).length },
        { msg: `Phone controller connected: ${idmPadName(pad.id)}` });
    toast(`Controller connected: ${idmPadName(pad.id)}`);
    padHelp();
    padRun();
});
window.addEventListener('gamepaddisconnected', (e) => {
    const pad = e && e.gamepad;
    const index = pad ? pad.index : -1;
    const name = S.padNames.get(index) || idmPadName(pad && pad.id);
    S.padNames.delete(index);
    const held = S.pads.get(index);
    S.pads.delete(index);
    if (held && held.buttons[PAD_BUTTONS.A]) endMark();
    plog('idm_phone_pad', { connected: false, name }, { msg: `Phone controller disconnected: ${name}` });
    toast(`Controller disconnected: ${name}`);
    padHelp();
    padRun();
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') holdStop();
    padRun();
});

// ── one tap, one row ─────────────────────────────────────────────────────

// A checked row leaves the list and the next one slides in under the
// finger, so a quick double tap checked two modules (owner, 2026-12-22:
// "Stop a quick double tap"). On the swap list and its confirm, a second
// tap at the first one's spot, soon after it or after the redraw that slid
// something else in there, does nothing: on a row, or on a button that was
// not under the first tap. The title's bar is left out: Options comes up
// where Swap list was, and opening it does no harm. A tap anywhere else counts however fast it is,
// and so does a keyboard's or a screen reader's press, which has no
// finger's spot.
const TAP = { ms: 500, px: 40 };

// What a tap would land on: a row, wherever on it, or a Rows from button
// by name (each redraw makes them anew), any other button itself, or null.
function tapTarget(el) {
    const row = el && el.closest('[data-ph-key]');
    if (row) return `row ${row.dataset.phLayer}:${row.dataset.phKey}`;
    const at = el && el.closest('button');
    if (!at) return null;
    return at.dataset.phRows ? `rows ${at.dataset.phLayer}:${at.dataset.phRows}` : at;
}

// What is under the last tap's spot now, while the swap list is open.
function underTap() {
    if (!S.tap || S.sheet !== 'swap') return null;
    return tapTarget(document.elementFromPoint(S.tap.x, S.tap.y));
}

function oneTap() {
    document.addEventListener('pointerdown', (e) => {
        if (e.isPrimary) S.press = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    }, true);
    document.addEventListener('pointercancel', () => { S.press = null; }, true);
    document.addEventListener('click', (e) => {
        // a checkbox's label clicks its box in turn: the same tap, let by
        const press = S.press;
        S.press = null;
        if (!press || !e.detail) return;
        const what = tapTarget(e.target);
        const last = S.tap;
        const isRow = (w) => typeof w === 'string' && w.startsWith('row ');
        if (last && e.target.closest('#ph-swap-scroll, .ph-sheet-actions, #ph-confirm')
            && Math.hypot(press.x - last.x, press.y - last.y) <= TAP.px
            && press.t - Math.max(last.t, last.moved) < TAP.ms
            && ((isRow(what) && isRow(last.what))
                || (what && tapTarget(document.elementFromPoint(last.x, last.y)) !== last.what))) {
            e.preventDefault();
            e.stopImmediatePropagation();
            plog('idm_phone_double_tap', { on: typeof what === 'string' ? what : what.id || what.textContent.trim() },
                { level: 'debug', msg: 'Phone let a quick second tap at the same spot go by' });
            return;
        }
        S.tap = { x: press.x, y: press.y, t: e.timeStamp, what, moved: 0 };
    }, true);
}

// ── no zooming ────────────────────────────────────────────────────────────

// The page never zooms (owner, 2026-12-22). The viewport's limits and the
// touch-action (idm_phone.html) do it on most phones; an iPhone pinches
// past the limits, so its gesture events and a two finger move are stopped
// here. One finger is never touched: the lists scroll and the arrows hold
// as they did.
const ZOOM_TRIES = 3;
function noZoom() {
    const stop = (e) => { if (e.cancelable) e.preventDefault(); };
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, stop, { passive: false }));
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) stop(e); }, { passive: false });
    const view = window.visualViewport;
    const meta = document.querySelector('meta[name="viewport"]');
    if (!view || !meta) return;
    // A page the browser brings back zoomed in (a tab reopened, the phone
    // turned): its limits set again put it at its own size. A few tries,
    // so a browser that will not is left alone until it is right again.
    const limits = meta.content;
    let tries = 0;
    const unzoom = () => {
        if (view.scale <= 1.01) { tries = 0; return; }
        if (tries >= ZOOM_TRIES) return;
        tries += 1;
        plog('idm_phone_unzoom', { scale: Math.round(view.scale * 100) / 100, tries },
            { level: 'warn', msg: `Phone page was zoomed to ${view.scale.toFixed(2)}, put back to its own size` });
        meta.content = limits.replace('maximum-scale=1,', 'maximum-scale=1.001,');
        requestAnimationFrame(() => { meta.content = limits; });
    };
    view.addEventListener('resize', unzoom);
    window.addEventListener('pageshow', unzoom);
    document.addEventListener('visibilitychange', () => { tries = 0; if (document.visibilityState !== 'hidden') unzoom(); });
    unzoom();
}

// ── wiring ────────────────────────────────────────────────────────────────

let socket = null;

function wire() {
    document.querySelectorAll('[data-ph-move]').forEach(b => {
        // A press starts the hold; the finger lifting, the touch being
        // canceled (a scroll, a call) or the button losing it ends it.
        b.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            try { b.setPointerCapture(e.pointerId); } catch (_) { /* an older phone: the ends below still fire */ }
            holdArrow(b.dataset.phMove);
        });
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => b.addEventListener(ev, holdStop));
        // the keyboard's Enter or Space on a focused arrow: one step
        b.addEventListener('click', (e) => { if (e.detail === 0) jobs.move(b.dataset.phMove, false); });
        b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    window.addEventListener('blur', holdStop);
    window.addEventListener('pagehide', holdStop);
    $('ph-mark').addEventListener('click', () => { startMark(); endMark(); });
    ['ph-undo', 'ph-swap-undo'].forEach(id => $(id).addEventListener('click', () => jobs.undo()));
    ['ph-redo', 'ph-swap-redo'].forEach(id => $(id).addEventListener('click', () => jobs.redo()));
    $('ph-clear-list').addEventListener('click', () => clearList());
    $('ph-clear-marks').addEventListener('click', () => clearList(true));
    // the confirm: its buttons, or a tap off its box, answer it
    $('ph-confirm-ok').addEventListener('click', () => { if (S.confirm) S.confirm(true); });
    $('ph-confirm-cancel').addEventListener('click', () => { if (S.confirm) S.confirm(false); });
    $('ph-confirm').addEventListener('click', (e) => { if (e.target === e.currentTarget && S.confirm) S.confirm(false); });
    $('ph-next-screen').addEventListener('click', () => jobs.nextScreen());
    $('ph-canvas-next').addEventListener('click', () => jobs.nextCanvas());
    $('ph-clear').addEventListener('click', () => jobs.clearHighlight());
    document.querySelectorAll('[data-ph-step]').forEach(b => {
        b.addEventListener('click', () => {
            S.cabinet = b.dataset.phStep === 'cabinet';
            writeStore(STEP_KEY, S.cabinet ? 'cabinet' : 'module');
            render();
        });
    });
    document.querySelectorAll('[data-ph-field]').forEach(b => {
        b.addEventListener('click', () => setField(b.dataset.phField));
    });
    $('ph-theme').addEventListener('click', () => {
        setTheme(themeNow() === 'light' ? 'dark' : 'light');
        renderTheme();
    });
    $('ph-swap-open').addEventListener('click', () => openSheet('swap'));
    $('ph-menu-open').addEventListener('click', () => openSheet('menu'));
    $('ph-menu-close').addEventListener('click', () => closeSheet());
    $('ph-swap-close').addEventListener('click', () => closeSheet());
    $('ph-pad-open').addEventListener('click', () => openSheet('pad'));
    $('ph-pad-close').addEventListener('click', () => closeSheet());
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && S.sheet) closeSheet();
    });
    window.addEventListener('popstate', (e) => {
        const want = e.state && e.state.phSheet;
        if (want === S.sheet) return;
        S.sheet = SHEETS[want] ? want : null;
        S.options = false;
        render();
    });
    // Swap mode: its switch, a color, Whole wall, and the main screen's
    // tag, which opens the swap list's options at the switch.
    document.querySelectorAll('[data-ph-swap]').forEach(b => {
        b.addEventListener('click', () => setSwap({ on: b.dataset.phSwap === 'on' }));
    });
    document.querySelectorAll('[data-ph-swap-color]').forEach(b => {
        b.addEventListener('click', () => setSwap({ color: b.dataset.phSwapColor }));
    });
    document.querySelectorAll('[data-ph-whole]').forEach(b => {
        b.addEventListener('click', () => setSwap({ whole: b.dataset.phWhole === 'on' }));
    });
    $('ph-swap-tag').addEventListener('click', () => { openSheet('swap'); setOptions(true, true); });
    $('ph-swap-options').addEventListener('click', () => setOptions(!S.options));
    $('ph-swap-status').addEventListener('click', () => setOptions(true, true));
    $('ph-rows-from').addEventListener('click', (e) => {
        const b = e.target.closest('[data-ph-rows]');
        if (b) setRowsFrom(Number(b.dataset.phLayer), b.dataset.phRows);
    });
    document.querySelectorAll('[data-ph-side]').forEach(b => {
        b.addEventListener('click', () => {
            S.side = b.dataset.phSide === 'back' ? 'back' : 'front';
            writeStore(SIDE_KEY, S.side);
            render();
        });
    });
    // the open list and the Swapped list: a row's words find the module,
    // its checkbox moves it from one list to the other
    ['ph-list', 'ph-swapped-list'].forEach(id => {
        const list = $(id);
        list.addEventListener('click', (e) => {
            if (e.target.closest('.ph-swap')) return;
            const row = e.target.closest('[data-ph-key]');
            if (!row || blocked() || swapRefuses()) return;
            setHighlight({ layerId: Number(row.dataset.phLayer), key: row.dataset.phKey });
        });
        list.addEventListener('change', (e) => {
            const box = e.target.closest('[data-ph-swap]');
            const row = box && box.closest('[data-ph-key]');
            if (!row) return;
            setSwapped(Number(row.dataset.phLayer), row.dataset.phKey, box.checked);
        });
    });
    idmPadFillHelp($('ph-pad-map'));

    socket = phoneSocket('idm_phone', {
        connect() {
            S.everConnected = true;
            S.connected = true;
            render();
            checkShow();
        },
        disconnect() {
            S.connected = false;
            // a server started again numbers its messages from the start
            S.rev = 0;
            if (S.stroke) S.stroke = null;
            render();
        },
        guide(running) {
            S.guide = running;
            render();
        },
        // A connect's copy of the show, then which show it is (noteShow).
        project(p) { adopt(p); checkShow(); },
        show: noteShow,
        replaced(p) {
            if (typeof p._rev === 'number') S.rev = Math.max(S.rev, p._rev);
            noteShow(p._replace.show);
            adopt(p);
            checkShow();
        },
        cleared() { refetch(); },
    });
    if (!socket) {
        render();
        return;
    }
    socket.on('layer_updated', (layer) => {
        if (!layer) return;
        // the echo of this phone's own save: its answer, if still on the
        // way, is older than this (putLayer)
        const echo = layer._echo;
        delete layer._echo;
        const own = !!(echo && echo.client === ORIGIN && Number.isInteger(echo.seq));
        if (own) {
            S.putEchoed.set(layer.id, Math.max(S.putEchoed.get(layer.id) || 0, echo.seq));
        }
        if (!app.project) return;
        const i = layers().findIndex(l => l && l.id === layer.id);
        if (i < 0) return;
        // The echo of an older save of this phone's own, a newer save of
        // the screen made since: the screen as that older save left it,
        // which would put it back over the newer change already on this
        // phone. Fast taps (2026-11-27): an Undo, then a Redo before the
        // Undo's echo came; the late echo put the Undo's copy back, and
        // the next Undo was refused as another device's change, the
        // phone's undo steps cleared. Dropped, as the computer drops its
        // own (app-core.js _onSocketLayerUpdated); the newest save's echo
        // is taken in, the server's copy of everything this phone sent.
        if (own && echo.seq < (S.putSent.get(layer.id) || 0)) {
            plog('idm_phone_echo_older', { layerId: layer.id, seq: echo.seq },
                { level: 'debug', msg: `Phone kept screen #${layer.id} as it is: the echo of its save came after a newer save of it` });
            return;
        }
        // The echo of a save made for the show before this one, landing
        // after the computer opened another: the old show's screen, not
        // this one's (noteShow).
        if (own && echo.seq <= S.showFloor) {
            plog('idm_phone_echo_other_show', { layerId: layer.id, seq: echo.seq },
                { level: 'debug', msg: `Phone kept screen #${layer.id} as it is: the echo was of a save made for the show before` });
            return;
        }
        app.project.layers[i] = layer;
        if (S.stroke && S.stroke.layerId === layer.id) {
            S.stroke.base = idmBlockOf(r, layer);
            restroke();
        }
        render();
    });
    socket.on('layer_added', (layer) => {
        if (!layer || !app.project) return;
        if (!layers().some(l => l && l.id === layer.id)) app.project.layers.push(layer);
        render();
    });
    socket.on('layer_deleted', (data) => {
        if (!app.project || !data) return;
        app.project.layers = layers().filter(l => l && l.id !== data.id);
        if (S.stroke && S.stroke.layerId === data.id) S.stroke = null;
        render();
    });
    socket.on('idm_highlight', (data) => {
        if (!data || data.origin === ORIGIN || !app.project) return;
        app.project.idmHighlight = idmHighlightOf(data);
        render();
    });
    socket.on('idm_swap_updated', (data) => {
        if (!data || data.origin === ORIGIN || !app.project) return;
        app.project.idmSwap = idmSwapOf(data.swap);
        render();
    });
    socket.on('idm_field_updated', (data) => {
        if (!data || data.origin === ORIGIN || !app.project) return;
        app.project.idmField = idmFieldSanitize(data.field);
        render();
    });
    render();
}

// For the tests: the page's state and its jobs.
window.idmPhone = {
    S, jobs, app, renderer: r, origin: ORIGIN, render, setSwapped, setSwap, padTick, openSheet, closeSheet, holdStop, TAP,
    socket: () => socket,
};

// A reload while a sheet was open lands on the controls.
try {
    if (history.state && history.state.phSheet) history.replaceState(null, '');
} catch (_) { /* nothing to tidy */ }
logTurns('idm_phone');
noZoom();
oneTap();
wire();
// A pad paired before the page loaded shows once a button is pressed.
for (const pad of padList()) S.padNames.set(pad.index, idmPadName(pad.id));
padHelp();
padRun();

// fiber-phone: the fiber patch page on a phone (templates/fiber_phone.html).
// One tech stands at the processor, one at the breakout boxes, and each
// checks off the plugs at their end of a fiber cable as they go in. What one
// checks the other sees, and so does the computer.
//
// Three screens (owner, 2026-12-16). Pick the fiber and the end you are at;
// that end's plugs, a row each, checked off with a tap anywhere on the row;
// and, over the list, the sheet that marks a strand bad, opened by holding a
// row or by its three dots. The page reads one compact answer with every
// name already worded (routes_fiber_phone.py fiber_cards) and reads it again
// whenever the show changes. Every change goes through the server's fiber
// routes and is one undo step on the computer.
//
// A strand is shown where it sits at THIS end, read by the rule the binder
// and the box's cable sheet read (mtp-polarity.js fiberStrandsAtBox): at the
// breakout a TAC's pair is flipped, an MTP's are the legs it really comes out
// on, and an opticalCON's are as they went in, crossing inside. The page
// keeps the cable's own strand under each, so a leg tapped at the breakout
// marks the strand the cable knows it by, and every word about it, Now and
// New and the notes, is in the numbers of the end it is read at.
//
// What a bad strand will do is worked out here for the sheet's Now and New
// by the rules the server moves it by (fiber-strands.js); the server has the
// last word, and the note afterwards says what it did.
//
// A ROW IS ONE LEG of a run on this cable (routes_fiber_phone.py
// fiber_cards): a box's link, a leg of one that crosses barrels, or a leg of
// a signal. Each row reads its own way round, `processor` the end toward the
// processor (a signal's start) and `breakout` the one toward the box; a row
// that rides the cable the other way (`flip`) is turned round to the end the
// phone is at (rowEnd). A cable with a barrel or a signal on it names its two
// ends by their places ("Video World end"), and a signal's leg is checked off
// only where the signal plugs in, never at a barrel (`checks`).
//
// The place, a fiber and an end, is in the page's address, so a reload, or
// a phone that let the page go while it was in a pocket, comes back to it.
//
// THE CODE ON PAPER (app-fiber-code.js) opens the list of fibers, and names
// the show it was printed for in ?show=, by the show's own code. Where the
// computer has another show open, the page says so over that show's list,
// until a fiber is picked or the paper's own show is opened.
//
// Undo takes back this phone's own last change, and only while the plug
// still is as this phone left it, as the IDM Locator's page does.
import { badStrandMove, fiberBadStrands, fiberPlugIsDuplex } from './fiber-strands.js';
import { MTP_SEE_MAP, fiberFarStrand, fiberStrandsAtBox } from './mtp-polarity.js';
import {
    $, ORIGIN, TAP, inEnglish, logTurns, noZoom, oneTap, phoneMessage, phoneSocket, plog, setTheme, showTheme, themeNow, toast,
} from './phone-page.js';

const UNDO_MAX = 50;
// A finger resting this long on a row opens the bad strand sheet; one that
// slides further than this is a scroll and neither holds nor checks.
const HOLD_MS = 450;
const SLIDE_PX = 10;
// How long the computer may be out of reach before the page says so: a
// phone waking up is back well inside it.
const LOST_MS = 1200;
// Longer asleep than this and the socket may be dead without knowing it, so
// the page connects afresh when it is looked at again.
const ASLEEP_MS = 10000;
const ANSWER_MS = 10000;
const RETRY_MS = 2000;
const LONG_TOAST_MS = 7000;
const SCROLL_KEY = 'lrdFiberPhoneScroll';
const NOT_SENT = _tk('The change did not reach the computer. Check the connection.');
const CHANGED = _tk('That plug was changed on another device since, so it was left as it is.');

const ENDS = { processor: _tk('Processor end'), breakout: _tk('Breakout end') };
const otherEnd = (end) => (end === 'processor' ? 'breakout' : 'processor');
// A cable's end as the page names it: "Processor end", or by its place.
const endName = (cable, end) => (cable && cable.ends && cable.ends[end]) || _t(ENDS[end]);
// ...and mid sentence: "the processor end", "the Video World end".
const endWords = (cable, end) => {
    const name = endName(cable, end);
    return name !== _t(ENDS[end]) ? name : end === 'processor' ? _t('processor end') : _t('breakout end');
};
// The row's own end at the cable's end `end`.
const rowEnd = (row, end) => (row.flip ? otherEnd(end) : end);
// Whether the row can be checked off at its own end `end`.
const canCheck = (row, end) => !row.checks || row.checks[end] !== false;

const S = {
    connected: false,
    lost: false,          // out of reach long enough to say so
    guide: false,
    view: null,           // the server's answer (fiber_cards), with the show it is of
    place: null,          // {cable, end, name, show, showName}; end null: the picker, that cable first
    paper: '',            // the show the paper this page was opened from is for, until a fiber is picked
    pending: new Map(),   // a check this phone made, by link and end, until an answer holds it:
                          // {value, seq, settled}
    seq: 0,
    chains: new Map(),    // per link: this phone's last change to it, its turn
    undo: [],             // this phone's own changes, newest last
    moved: new Map(),     // links that went to other strands while the page was up: id -> the strands before
    ownMoves: new Set(),  // the ones this phone moved itself, which its own note tells
    sheet: null,          // 'menu' | 'bad'
    bad: null,            // the open bad strand sheet: {id, cable, strands, pick, busy}
    loading: false, loadAgain: false, retry: null,
};

// ── what the page holds ───────────────────────────────────────────────────

const cables = () => (S.view ? S.view.cables : []);
const cableById = (id) => cables().find(c => c.id === id) || null;
const cableHere = () => (S.place && S.place.end ? cableById(S.place.cable) : null);

function rowById(id) {
    for (const cable of cables()) {
        const row = cable.rows.find(r => r.id === id);
        if (row) return { cable, row };
    }
    return null;
}

const pendingKey = (id, end) => `${id}|${end}`;

// Whether an end is patched as this phone knows it: its own check that is
// still on its way, else the computer's.
function isPatched(row, end) {
    const mine = S.pending.get(pendingKey(row.id, end));
    return mine ? mine.value : row.patched[end];
}

// The plugs in the order each end is walked: the breakout boxes as the show
// lists them, or a processor's outputs and then its backup's.
function inOrder(cable, end) {
    if (end === 'breakout') return cable.rows;
    return cable.rows.map((row, i) => [row, i])
        .sort(([a, i], [b, j]) => (a.order[0] - b.order[0]) || (a.order[1] - b.order[1]) || (i - j))
        .map(([row]) => row);
}

// Whether this end's numbers are known: not at the breakout of an MTP whose
// count and polarity have no documented map. The processor's are shown there
// instead, and said to be.
const mapped = (cable, end) => end !== 'breakout' || fiberFarStrand(cable.names[0].n, cable) !== null;

// The number strand `n` of the cable goes by at this end.
const shownAs = (cable, n, end) => (end === 'breakout' && mapped(cable, end) ? fiberFarStrand(n, cable) : n);

// A link's strands, the cable's own, in the order they sit at this end.
function strandsAt(cable, strands, end) {
    if (end !== 'breakout' || !mapped(cable, end)) return strands.slice();
    return fiberStrandsAtBox(strands, cable).map(leg => strands.find(n => fiberFarStrand(n, cable) === leg));
}

const sameStrands = (a, b) => a.length === b.length && a.every((s, i) => s === b[i]);
const strandOf = (cable, n) => cable.names.find(s => s.n === n)
    || { n, num: String(n), word: '', unit: '', text: _t('strand {n}', { n }) };
const cap = (text) => text.slice(0, 1).toUpperCase() + text.slice(1);
// A strand, or several, as a sentence says them at this end.
const strandText = (cable, n, end) => strandOf(cable, shownAs(cable, n, end)).text;
const strandsText = (cable, list, end) => _tList(list.map(n => strandText(cable, n, end)));

// A plug by what it goes into at the row's own end `end`: "USR · Trunk A",
// "XD USR A · X1", a signal by its name and type. The server words it.
function titleAt(row, end) {
    if (row.at) return row.at[end].title;
    return end === 'processor' ? [row.unit, cap(row.output)].filter(Boolean).join(' · ') : `${row.title} · ${row.input}`;
}

// The line under it: where the plug goes from here, or the barrel it is in.
const toAt = (row, end) => (row.at ? row.at[end].to : end === 'processor' ? _t('To {place}', { place: `${row.title} · ${row.input}` }) : '');

// Whether the row's own end `end` is checked off, as this phone knows it.
const doneAt = (row, end) => canCheck(row, end) && isPatched(row, end);

// The rows that can be checked off at the cable's end `end`.
const checkable = (cable, end) => cable.rows.filter(r => canCheck(r, rowEnd(r, end)));

// ── the computer ──────────────────────────────────────────────────────────

// One request, with a limit on the wait: on a phone that lost its network a
// request can hang far longer than anyone stands there.
async function ask(url, method = 'GET', body = undefined) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ANSWER_MS);
    try {
        const res = await fetch(url, {
            method, cache: 'no-store', signal: stop.signal,
            headers: { 'X-LRD-Lang': lrdI18n.page(), ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-LRD-Page': ORIGIN }) },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        let data = null;
        try { data = await res.json(); } catch (_) { /* no words with it */ }
        return { ok: res.ok, status: res.status, data: data || {} };
    } catch (err) {
        return { ok: false, status: 0, data: {}, error: String((err && err.message) || err) };
    } finally {
        clearTimeout(timer);
    }
}

// Every change names the show it was made for; the computer refuses one that
// arrives after it opened another.
const withShow = (url, show) => `${url}?show=${encodeURIComponent(show)}`;

// The cables as the computer holds them now. One read at a time; news that
// comes while one is out makes one more after it, so the last read always
// starts after the last news.
async function load() {
    if (S.loading) {
        S.loadAgain = true;
        return;
    }
    S.loading = true;
    clearTimeout(S.retry);
    try {
        do {
            S.loadAgain = false;
            // the checks answered before this read went are in it
            const held = [...S.pending].filter(([, p]) => p.settled).map(([key, p]) => [key, p.seq]);
            const res = await ask('/api/fiber-phone/cables');
            if (!res.ok || !Array.isArray(res.data.cables)) {
                S.retry = setTimeout(() => { if (document.visibilityState !== 'hidden') load(); }, RETRY_MS);
                return;
            }
            held.forEach(([key, seq]) => {
                const p = S.pending.get(key);
                if (p && p.seq === seq) S.pending.delete(key);
            });
            adopt(res.data);
        } while (S.loadAgain);
    } finally {
        S.loading = false;
    }
}

function adopt(view) {
    const was = S.view;
    S.view = view;
    if (was && was.show !== view.show) {
        // this phone's undo steps, and a check on its way, were the old show's
        S.undo = [];
        S.pending.clear();
        S.moved.clear();
        S.ownMoves.clear();
        plog('fiber_phone_show_changed', { cables: view.cables.length },
            { msg: 'Phone follows the show the computer opened; its own undo steps were dropped' });
    } else if (was) {
        noteMoves(was, view);
    }
    settlePlace();
    settleSheet();
    render();
    restoreScroll();
}

// Links that went to other strands since the last answer: told on the page,
// because a plug that was in is now in the wrong place.
function noteMoves(was, view) {
    const before = new Map();
    was.cables.forEach(c => c.rows.forEach(r => before.set(r.id, { cable: c.id, strands: r.strands })));
    const told = [];
    view.cables.forEach(c => c.rows.forEach(r => {
        const b = before.get(r.id);
        if (!b || b.cable !== c.id || sameStrands(b.strands, r.strands)) return;
        const from = S.moved.get(r.id) || b.strands;
        if (sameStrands(from, r.strands)) S.moved.delete(r.id);
        else S.moved.set(r.id, from);
        const own = S.ownMoves.delete(r.id);
        if (!own && S.place && S.place.end && S.place.cable === c.id) told.push([c, r]);
    }));
    if (!told.length) return;
    const [c, r] = told[0];
    const end = rowEnd(r, S.place.end);
    toast(told.length === 1
        ? _t('{plug} moved to {strands}.', { plug: titleAt(r, end), strands: strandsText(c, strandsAt(c, r.strands, end), end) })
        : _tn('{n} plug moved to other strands.', '{n} plugs moved to other strands.', told.length), LONG_TOAST_MS);
}

// ── the place ─────────────────────────────────────────────────────────────

function placeUrl(place) {
    if (!place) return window.location.pathname + (S.paper ? `?show=${encodeURIComponent(S.paper)}` : '');
    return `${window.location.pathname}?cable=${encodeURIComponent(place.cable)}${place.end ? `&end=${place.end}` : ''}`;
}

// A step of the phone's history holds the place, whether this page made the
// step before it (`inside`) and the sheet over it, if one is.
function setHistory(how, place, extra = {}) {
    try { history[how]({ ...extra, fp: place }, '', placeUrl(place)); } catch (_) { /* the page works without it */ }
}

// The place the phone's history, or the address a code opened, names.
function placeFrom(state) {
    if (state && 'fp' in state) return state.fp;
    const q = new URLSearchParams(window.location.search);
    const cable = q.get('cable');
    return cable ? { cable, end: ENDS[q.get('end')] ? q.get('end') : null } : null;
}

// The place held against the show: a fiber that went, or another show,
// sends the page back to the list of fibers with a word on why. The same
// show opened again, after the app was restarted, keeps it.
function settlePlace() {
    const place = S.place;
    if (!place || !S.view || !S.view.open) return;
    const cable = cableById(place.cable);
    const other = !!place.show && place.show !== S.view.show
        && !(place.showName === S.view.name && cable && cable.name === place.name);
    if (cable && !other) {
        if (place.name !== cable.name || place.show !== S.view.show || place.showName !== S.view.name) {
            S.place = { cable: cable.id, end: place.end, name: cable.name, show: S.view.show, showName: S.view.name };
            setHistory('replaceState', S.place, history.state || {});
        }
        return;
    }
    const why = () => (other ? _t('The computer opened another show. Pick the fiber again.')
        : _t('{fiber} is no longer used in this show. Pick another.', { fiber: place.name || _t('That fiber') }));
    plog('fiber_phone_place_lost', { cable: place.cable, name: place.name || '', other },
        { msg: `Phone went back to the list of fibers: ${inEnglish(why)}` });
    S.place = null;
    S.sheet = null;
    S.bad = null;
    setHistory('replaceState', null);
    window.scrollTo(0, 0);
    toast(why(), LONG_TOAST_MS);
}

// What to say of paper that is another show's, '' for this one's or none.
function paperNote() {
    return S.paper && S.view && S.view.open && S.paper !== S.view.code
        ? _t('This code was printed for another show, not the one open on the computer now.') : '';
}

function goTo(cable, end) {
    S.paper = '';
    S.place = { cable: cable.id, end, name: cable.name, show: S.view.show, showName: S.view.name };
    setHistory('pushState', S.place, { inside: true });
    plog('fiber_phone_end', { cable: cable.id, name: cable.name, end },
        { msg: `Phone is at the ${endWords(cable, end)} of ${cable.name}` });
    render();
    window.scrollTo(0, 0);
}

// Back to the fibers: the step before this one where this page made it, so
// the phone's own back gesture and the button agree.
function goBack() {
    if (history.state && history.state.inside) {
        history.back();
        return;
    }
    S.place = null;
    setHistory('replaceState', null);
    render();
    window.scrollTo(0, 0);
}

// Kept through a reload: how far down the list it was.
let scrollToRestore = null;
function saveScroll() {
    try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify([placeUrl(S.place), window.scrollY])); } catch (_) { /* starts at the top */ }
}
function restoreScroll() {
    if (!scrollToRestore || messageNow()) return;
    const [url, y] = scrollToRestore;
    scrollToRestore = null;
    if (url === placeUrl(S.place)) window.scrollTo(0, y);
}

// ── checking a plug off ───────────────────────────────────────────────────

// One link's changes go to the computer one after another, in the order
// they were made: the server can finish two at once out of order.
function inTurn(id, job) {
    const prev = S.chains.get(id) || Promise.resolve();
    const run = prev.then(job);
    const turn = run.then(() => undefined, () => undefined);
    S.chains.set(id, turn);
    turn.then(() => { if (S.chains.get(id) === turn) S.chains.delete(id); });
    return run;
}

// What checking the row's own end `end` sends: a box link's end, on the leg
// of a run that crosses barrels; a signal's start or finish.
function checkBody(cable, row, end, value) {
    const seen = { cable: cable.id, strands: row.strands.slice() };
    if (row.kind === 'signal') {
        return { patched: { [end === 'processor' ? 'from' : 'to']: value }, leg: row.leg, ...seen };
    }
    return { end, patched: value, ...seen, ...(row.legs > 1 ? { leg: row.leg } : {}) };
}

// One end of a plug (the row's own `end`) checked or cleared, here at once
// and then on the computer. The request says which strands were on the row
// that was tapped, so a plug that moved meanwhile is not checked off where
// nobody patched it. `value` is what the phone showed it change to, never a
// flip of what the computer holds, so two phones that tap the same row each
// get what they saw. `onRefused` puts back what the caller did around it.
function putCheck(cable, row, end, value, onRefused) {
    const key = pendingKey(row.id, end);
    S.seq += 1;
    const mine = { value, seq: S.seq, settled: false };
    S.pending.set(key, mine);
    const body = checkBody(cable, row, end, value);
    const show = S.view.show;
    const words = titleAt(row, end);
    const at = endWords(cable, rowEnd(row, end));
    inTurn(row.id, () => ask(withShow(row.url, show), 'PUT', body)).then(res => {
        if (res.ok) {
            mine.settled = true;
            plog('fiber_phone_check', { cable: cable.id, link: row.id, end, patched: value },
                { msg: `Phone ${value ? 'checked off' : 'cleared'} ${words} at the ${at} of ${cable.name}` });
        } else {
            if (S.pending.get(key) === mine) S.pending.delete(key);
            refused(res, `check of ${words}`);
            if (S.view.show === show) onRefused();
            render();
        }
        load();
    });
    render();
}

// A change the computer refused, or that never reached it, in plain words.
function refused(res, what) {
    const said = () => (res.status === 0 ? _t(NOT_SENT) : _tError(res.data, _t('The computer did not save the change.')));
    const why = inEnglish(said);
    toast(said(), LONG_TOAST_MS);
    plog(res.status ? 'fiber_phone_refused' : 'fiber_phone_not_sent', { status: res.status, why, error: res.error || '' },
        { level: 'warn', msg: `Phone ${what} was not saved: ${why}` });
}

function pushUndo(entry) {
    S.undo.push(entry);
    if (S.undo.length > UNDO_MAX) S.undo.shift();
}

// True, with a word on why, while something stands in the way of a change.
function waits() {
    const msg = messageNow();
    if (msg) toast(msg);
    return !!msg;
}

function buzz(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) { /* a phone that will not */ }
}

function press(id) {
    if (waits()) return;
    const cable = cableHere();
    const row = cable && cable.rows.find(r => r.id === id);
    if (!row) return;
    const end = rowEnd(row, S.place.end);
    if (!canCheck(row, end)) {
        toast(row.kind === 'link' ? _t('No output is on it, so there is nothing to check at this end.')
            : _t('{plug} is checked off where it plugs in, not at a barrel.', { plug: titleAt(row, end) }));
        return;
    }
    const before = isPatched(row, end);
    const entry = { kind: 'check', id, cable: cable.id, strands: row.strands.slice(), end, before, after: !before };
    pushUndo(entry);
    if (!before) S.moved.delete(id);
    buzz(before ? 25 : 12);
    putCheck(cable, row, end, !before, () => {
        const i = S.undo.lastIndexOf(entry);
        if (i >= 0) S.undo.splice(i, 1);
    });
    // a thumb that brushed a row that was done hears about it
    if (before) toast(_t('{plug} is no longer checked off.', { plug: titleAt(row, end) }));
}

// ── undo ──────────────────────────────────────────────────────────────────

function undoRefused(entry, data = null) {
    S.undo = [];
    const said = () => _tError(data, _t(CHANGED));
    const why = inEnglish(said);
    toast(said(), LONG_TOAST_MS);
    plog('fiber_phone_undo_refused', { kind: entry.kind, why },
        { level: 'warn', msg: `Phone undo refused: ${why}` });
    render();
}

function undo() {
    if (waits()) return;
    const entry = S.undo.pop();
    if (!entry) {
        toast(_t('Nothing to undo from this phone.'));
        return;
    }
    if (entry.kind === 'check') undoCheck(entry);
    else undoStrand(entry);
}

function undoCheck(entry) {
    const at = rowById(entry.id);
    if (!at || at.cable.id !== entry.cable || !sameStrands(at.row.strands, entry.strands)
            || isPatched(at.row, entry.end) !== entry.after) {
        undoRefused(entry);
        return;
    }
    putCheck(at.cable, at.row, entry.end, entry.before, () => S.undo.push(entry));
    // the cable's end the check was made at, the row turned round
    const cableEnd = rowEnd(at.row, entry.end);
    const here = S.place && S.place.end === cableEnd && S.place.cable === entry.cable;
    const said = () => {
        const names = { plug: titleAt(at.row, entry.end), end: endWords(at.cable, cableEnd), fiber: at.cable.name };
        if (here) return entry.before ? _t('Undone: {plug} is checked off again.', names) : _t('Undone: {plug} is no longer checked off.', names);
        return entry.before ? _t('Undone: {plug} is checked off again, at the {end} of {fiber}.', names)
            : _t('Undone: {plug} is no longer checked off, at the {end} of {fiber}.', names);
    };
    toast(said());
    plog('fiber_phone_undo', { kind: 'check', link: entry.id, end: entry.end }, { msg: `Phone: ${inEnglish(said)}` });
}

// A strand marked bad or good put back as it was, and the plug that moved
// off it with it, in one step on the computer (put-back).
function undoStrand(entry) {
    const cable = cableById(entry.cable);
    if (!cable) {
        undoRefused(entry);
        return;
    }
    const id = entry.link ? entry.row : '';
    if (id) S.ownMoves.add(id);
    const show = S.view.show;
    const body = { cable: entry.cable, strand: entry.strand, bad: entry.wasBad, link: entry.link };
    const name = cap(strandText(cable, entry.strand, entry.end));
    inTurn(id, () => ask(withShow('/api/fiber-phone/put-back', show), 'POST', body)).then(res => {
        if (res.ok) {
            const said = () => (entry.wasBad ? _t('Undone: {strand} is marked bad again.', { strand: name })
                : entry.link ? _t('Undone: {strand} is good again and its plug is back on it.', { strand: name })
                    : _t('Undone: {strand} is good again.', { strand: name }));
            toast(said(), LONG_TOAST_MS);
            plog('fiber_phone_undo', { kind: 'strand', cable: entry.cable, strand: entry.strand }, { msg: `Phone: ${inEnglish(said)}` });
        } else {
            S.ownMoves.delete(id);
            // (a locked screen only holds it back: unlocked, it can be taken back)
            if (res.status === 409 && !res.data.showChanged && !res.data.locked) {
                undoRefused(entry, res.data);
            } else {
                refused(res, 'undo');
                if (S.view.show === show) S.undo.push(entry);
            }
        }
        render();
        load();
    });
    render();
}

// ── a bad strand ──────────────────────────────────────────────────────────

// What marking strand `n` bad does to the link on `row`, as the server will
// do it: where it goes (null: nowhere, no good ones are left) and the words.
function planFor(cable, row, n, end) {
    const taken = new Set();
    cable.rows.forEach(r => { if (r !== row) r.strands.forEach(s => taken.add(s)); });
    const to = badStrandMove(cable, row.strands, n, taken);
    const bad = fiberBadStrands(cable);
    const already = bad.includes(n);
    const name = strandText(cable, n, end);
    const pair = row.strands.length === 2 && fiberPlugIsDuplex(cable);
    const again = doneAt(row, 'processor') || doneAt(row, 'breakout');
    if (!to) {
        const names = { fiber: cable.name, strand: already ? cap(name) : name };
        const none = pair ? _t('{strand} is already marked bad, and {fiber} has no good free pair to move to.', names)
            : _t('{strand} is already marked bad, and {fiber} has no good free strand to move to.', names);
        const stays = pair ? _t('{fiber} has no good free pair left, so this plug stays on {strand}. Once one is free, come back here to move it.', names)
            : _t('{fiber} has no good free strand left, so this plug stays on {strand}. Once one is free, come back here to move it.', names);
        return { to, already, go: already ? _t('No good strands left') : _t('Mark {strand} bad', { strand: name }), why: already ? none : stays };
    }
    const partner = row.strands.find(s => s !== n);
    const other = partner === undefined ? '' : cap(strandText(cable, partner, end));
    const fresh = strandsText(cable, strandsAt(cable, to, end).filter(s => !row.strands.includes(s)), end);
    const move = { from: name, to: fresh };
    const why = (pair ? [again ? _t('Both ends move to the next good pair and need patching again.') : _t('Both ends move to the next good pair.'),
        bad.includes(partner) ? '' : _t('{strand} becomes a spare.', { strand: other })]
        : [again ? _t('Both ends move from {from} to {to} and need patching again.', move) : _t('Both ends move from {from} to {to}.', move),
            other ? _t('{strand} stays where it is.', { strand: other }) : '']).filter(Boolean).join(' ');
    return { to, already, why, go: already ? _t('Move off {strand}', { strand: name }) : _t('Mark {strand} bad and move', { strand: name }) };
}

// What the server did, in this end's numbers: its own note is in the
// cable's, which at the far end of an MTP are not the ones on the plug.
function badNote(cable, row, n, did, end, again) {
    const name = cap(strandText(cable, n, end));
    const title = titleAt(row, end);
    const marked = _t('{strand} is marked bad.', { strand: name });
    if (!did.from) return marked;
    if (!did.moved) {
        const pair = did.from.length === 2 && fiberPlugIsDuplex(cable);
        const names = { strand: name, fiber: cable.name, plug: title };
        return pair ? _t('{strand} is marked bad, but {fiber} has no good free pair left, so {plug} is still on it.', names)
            : _t('{strand} is marked bad, but {fiber} has no good free strand left, so {plug} is still on it.', names);
    }
    const to = strandsAt(cable, did.to, end).filter(s => !did.from.includes(s));
    const spare = did.from.filter(s => s !== n && !did.to.includes(s) && !fiberBadStrands(cable).includes(s));
    return [marked, _t('{plug} moved to {strands}.', { plug: title, strands: strandsText(cable, to, end) }),
        spare.length ? _t('{strand} is a spare.', { strand: cap(strandsText(cable, spare, end)) }) : '',
        again ? _t('Patch both ends again.') : ''].filter(Boolean).join(' ');
}

// Whether the leg the mark moved had an end checked off before it moved:
// a box link's leg by its own two ends, a signal by the ends this leg
// plugs in at.
function wasChecked(row, was) {
    const w = was || {};
    if (row.kind === 'signal') return !!((canCheck(row, 'processor') && w.from) || (canCheck(row, 'breakout') && w.to));
    return !!(w.processor || w.breakout);
}

function openBad(id) {
    if (S.sheet || waits()) return;
    if (backing) {
        if (!backing.length) backing.push(() => openBad(id));
        return;
    }
    const cable = cableHere();
    const row = cable && cable.rows.find(r => r.id === id);
    if (!row) return;
    S.bad = { id, cable: cable.id, strands: row.strands.slice(), busy: false, pick: onlyStrand(row) };
    openSheet('bad');
}

// A link on one strand leaves nothing to choose.
const onlyStrand = (row) => (row.strands.length === 1 ? row.strands[0] : null);

// The open sheet against the newest answer: its plug gone closes it, its
// plug on other strands starts the choice again.
function settleSheet() {
    if (!S.bad) return;
    const at = rowById(S.bad.id);
    if (!at || at.cable.id !== S.bad.cable) {
        toast(_t('That plug is no longer on this fiber.'), LONG_TOAST_MS);
        closeSheet();
    } else if (!sameStrands(at.row.strands, S.bad.strands) && !S.bad.busy) {
        S.bad.strands = at.row.strands.slice();
        S.bad.pick = onlyStrand(at.row);
    }
}

function markBad() {
    const bad = S.bad;
    const at = bad && rowById(bad.id);
    if (!at || bad.pick === null || bad.busy || waits()) return;
    bad.busy = true;
    const { cable, row } = at;
    const n = bad.pick;
    const end = rowEnd(row, S.place.end);
    const wasBad = fiberBadStrands(cable).includes(n);
    const show = S.view.show;
    S.ownMoves.add(row.id);
    // after this phone's own checks of the plug, so none lands on top of it
    inTurn(row.id, () => ask(withShow(`/api/fiber-cables/${encodeURIComponent(cable.id)}/strands/${n}`, show), 'PUT', { bad: true }))
        .then(res => {
            bad.busy = false;
            const did = (res.ok && res.data.strand) || {};
            if (!did.moved) S.ownMoves.delete(row.id);
            if (!res.ok) {
                refused(res, `mark of ${strandText(cable, n, end)} bad`);
                render();
                load();
                return;
            }
            if (S.view.show === show && (did.moved || !wasBad)) {
                const run = did.signalId ? { signal: did.signalId } : { box: did.boxId, key: did.key };
                pushUndo({ kind: 'strand', cable: cable.id, strand: n, end, wasBad, row: row.id,
                    link: did.moved ? { ...run, from: did.from, to: did.to, patched: res.data.wasPatched } : null });
            }
            plog('fiber_phone_bad', { cable: cable.id, strand: n, moved: !!did.moved }, { msg: `Phone: ${res.data.note}` });
            toast(badNote(cable, row, n, did, end, wasChecked(row, res.data.wasPatched)), LONG_TOAST_MS);
            if (S.bad === bad) closeSheet();
            load();
        });
    render();
}

function markGood(n) {
    if (waits()) return;
    const cable = cableHere();
    if (!cable || !fiberBadStrands(cable).includes(n)) return;
    const show = S.view.show;
    const { end } = S.place;
    ask(withShow(`/api/fiber-cables/${encodeURIComponent(cable.id)}/strands/${n}`, show), 'PUT', { bad: false }).then(res => {
        if (res.ok) {
            if (S.view.show === show) pushUndo({ kind: 'strand', cable: cable.id, strand: n, end, wasBad: true, link: null });
            toast(_t('{strand} is marked good.', { strand: cap(strandText(cable, n, end)) }));
            plog('fiber_phone_good', { cable: cable.id, strand: n }, { msg: `Phone: ${res.data.note}` });
        } else {
            refused(res, `mark of ${strandText(cable, n, end)} good`);
        }
        render();
        load();
    });
}

// ── the sheets ────────────────────────────────────────────────────────────

// A sheet is a step of the phone's history, so its back gesture closes it.
// Closing one takes that step back, which the browser does a moment later;
// until then this holds what waits for it, so a sheet opened right away does
// not lose its own step.
let backing = null;

function openSheet(name) {
    if (backing) {
        // the one waiting longest opens; a second tap meanwhile adds nothing
        if (!backing.length) backing.push(() => openSheet(name));
        return;
    }
    S.sheet = name;
    setHistory('pushState', S.place, { sheet: name, inside: !!(history.state && history.state.inside) });
    render();
    $(name === 'bad' ? 'fp-sheet-title' : 'fp-menu-close').focus({ preventScroll: true });
}

function closeSheet() {
    if (!S.sheet) return;
    const pushed = !!(history.state && history.state.sheet) && !backing;
    S.sheet = null;
    S.bad = null;
    render();
    if (!pushed) return;
    backing = [];
    history.back();
}

window.addEventListener('popstate', (e) => {
    const after = backing || [];
    backing = null;
    const place = placeFrom(e.state);
    const same = placeUrl(place) === placeUrl(S.place);
    if (!same) {
        S.place = place;
        settlePlace();
    }
    S.sheet = e.state && e.state.sheet === 'menu' ? 'menu' : null;
    S.bad = null;
    render();
    if (!same) window.scrollTo(0, 0);
    after.forEach(job => job());
});

// ── drawing ───────────────────────────────────────────────────────────────

// Every name a user typed goes in as text, never as markup.
function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(cls, text) {
    const b = el('button', cls, text);
    b.type = 'button';
    return b;
}

// Draws `host` again only when what it shows has changed, so news from the
// other end never takes a button out from under a thumb.
function redraw(host, shown, draw) {
    const sig = JSON.stringify(shown);
    if (host.dataset.sig === sig) return;
    host.dataset.sig = sig;
    host.textContent = '';
    draw();
}

// Strand `n` of the cable as it reads at this end: its swatch, its number
// and its name.
function strandLine(cable, n, end, bad = false) {
    const s = strandOf(cable, shownAs(cable, n, end));
    const line = el('span', `fp-strand${bad ? ' bad' : ''}`);
    if (s.base) {
        const chip = el('span', 'fp-chip');
        chip.style.setProperty('--c', s.base);
        chip.style.setProperty('--t', s.tracer || s.base);
        line.appendChild(chip);
    }
    line.appendChild(el('span', 'fp-num', s.num));
    if (s.word) line.appendChild(el('span', 'fp-word', s.word));
    if (s.unit) line.appendChild(el('span', 'fp-aside', s.unit));
    if (bad) line.appendChild(el('span', 'fp-aside', _t('bad')));
    return line;
}

function newRow(id) {
    const node = el('div', 'fp-row');
    node.dataset.link = id;
    node.appendChild(el('div', 'fp-info'));
    const side = el('div', 'fp-side');
    side.appendChild(button('fp-more', '⋮'));
    const check = button('fp-check');
    check.setAttribute('role', 'checkbox');
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 36 36');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svgNs, 'path');
    path.setAttribute('d', 'M7 18.5 L15 27 L29 10');
    svg.appendChild(path);
    check.appendChild(svg);
    side.appendChild(check);
    node.appendChild(side);
    return node;
}

// `at` is the cable's end the phone is at; the row reads at its own end there.
function drawRow(node, cable, row, at) {
    const end = rowEnd(row, at);
    const can = canCheck(row, end);
    const done = doneAt(row, end);
    const farCan = canCheck(row, otherEnd(end));
    const far = doneAt(row, otherEnd(end));
    const bad = fiberBadStrands(cable);
    const moved = S.moved.has(row.id) && !done;
    const order = strandsAt(cable, row.strands, end);
    const title = titleAt(row, end);
    const crosses = end === 'breakout' && row.strands.length === 2 && cable.kind.startsWith('opticalcon');
    const farName = endName(cable, otherEnd(at));
    const note = [end === 'breakout' ? row.extension : row.processorExtension || '', crosses ? _t('Crosses inside') : '',
        mapped(cable, end) ? '' : `${_t('Processor legs')} · ${_t(MTP_SEE_MAP)}`,
        farCan ? (far ? _t('{end} patched', { end: farName }) : _t('{end} open', { end: farName })) : ''].filter(Boolean).join(' · ');
    const to = toAt(row, end);
    const info = node.querySelector('.fp-info');
    redraw(info, [title, to, note, far, moved, end, cable.kind, cable.polarity, cable.strands,
        order.map(n => [strandOf(cable, shownAs(cable, n, end)), bad.includes(n)])], () => {
        const name = el('div', 'fp-name', title);
        if (moved) name.appendChild(el('span', 'fp-tag', _t('Moved')));
        info.appendChild(name);
        order.forEach(n => info.appendChild(strandLine(cable, n, end, bad.includes(n))));
        if (to) info.appendChild(el('div', 'fp-to', to));
        info.appendChild(el('div', `fp-note${far ? ' on' : ''}`, note));
    });
    node.classList.toggle('done', done);
    node.classList.toggle('fp-nocheck', !can);
    const check = node.querySelector('.fp-check');
    if (can) check.removeAttribute('aria-hidden');
    else check.setAttribute('aria-hidden', 'true');
    check.setAttribute('aria-checked', done ? 'true' : 'false');
    check.setAttribute('aria-label', _t('{plug} patched', { plug: title }));
    node.querySelector('.fp-more').setAttribute('aria-label', _t('Mark a strand of {plug} bad', { plug: title }));
}

function renderList(cable, end) {
    const host = $('fp-rows');
    const have = new Map([...host.children].map(n => [n.dataset.link, n]));
    inOrder(cable, end).forEach((row, i) => {
        const node = have.get(row.id) || newRow(row.id);
        have.delete(row.id);
        drawRow(node, cable, row, end);
        if (host.children[i] !== node) host.insertBefore(node, host.children[i] || null);
    });
    have.forEach(node => node.remove());
    renderBadList(cable, end);
}

function renderBadList(cable, end) {
    const on = new Map();
    cable.rows.forEach(r => r.strands.forEach(n => on.set(n, titleAt(r, rowEnd(r, end)))));
    const list = fiberBadStrands(cable);
    const host = $('fp-bad-list');
    $('fp-bad').hidden = !list.length;
    redraw(host, [cable.id, end, list.map(n => [strandOf(cable, shownAs(cable, n, end)), on.get(n) || ''])], () => list.forEach(n => {
        const line = el('div', 'fp-bad-row');
        const what = el('div', 'fp-bad-what');
        what.appendChild(strandLine(cable, n, end));
        what.appendChild(el('div', 'fp-note', on.has(n) ? _t('Still carries {plug}', { plug: on.get(n) }) : _t('Not used')));
        line.appendChild(what);
        const good = button('ph-btn', _t('Mark good'));
        good.dataset.good = String(n);
        good.setAttribute('aria-label', _t('Mark {strand} good', { strand: strandText(cable, n, end) }));
        line.appendChild(good);
        host.appendChild(line);
    }));
}

const countDone = (cable, end) => cable.rows.filter(r => doneAt(r, rowEnd(r, end))).length;

// "2 of 5 patched"; an end where every row is a signal's barrel has none.
const patchedWords = (done, total) => (total ? _t('{done} of {total} patched', { done, total }) : _t('Only barrels here'));

function cableCard(cable) {
    const box = el('div', 'fp-card');
    box.appendChild(el('h2', '', cable.name));
    box.appendChild(el('p', 'fp-about', cable.about));
    const ends = el('div', 'fp-ends');
    Object.keys(ENDS).forEach(end => {
        const done = countDone(cable, end);
        const total = checkable(cable, end).length;
        const b = button('ph-btn fp-end');
        b.dataset.cable = cable.id;
        b.dataset.end = end;
        b.appendChild(el('span', 'fp-end-name', endName(cable, end)));
        b.appendChild(el('span', 'fp-end-count', patchedWords(done, total)));
        const bar = el('span', 'fp-bar');
        const fill = el('i');
        fill.style.width = `${total ? (done / total) * 100 : 0}%`;
        bar.appendChild(fill);
        b.appendChild(bar);
        ends.appendChild(b);
    });
    box.appendChild(ends);
    return box;
}

// The fibers. A code that opened the page at one puts that one first, on
// its own, with the rest under it.
function renderPick() {
    const host = $('fp-pick');
    const first = S.place ? cableById(S.place.cable) : null;
    const rest = cables().filter(c => c !== first);
    const paper = paperNote();
    redraw(host, [paper, first && first.id, cables().map(c => [c.id, c.name, c.about, c.ends, c.rows.length,
        countDone(c, 'processor'), countDone(c, 'breakout'), checkable(c, 'processor').length,
        checkable(c, 'breakout').length])], () => {
        const group = (lead, list) => {
            host.appendChild(el('p', 'fp-lead', lead));
            const grid = el('div', 'fp-cards');
            list.forEach(c => grid.appendChild(cableCard(c)));
            host.appendChild(grid);
        };
        if (paper) {
            const said = el('div', 'ph-message fp-paper', paper);
            said.setAttribute('role', 'status');
            host.appendChild(said);
        }
        if (first) group(_t('Pick the end you are at'), [first]);
        if (rest.length) group(first ? _t('Other fibers') : _t('Pick the fiber and the end you are at'), rest);
    });
}

function renderSheet() {
    $('fp-menu').hidden = S.sheet !== 'menu';
    const at = S.sheet === 'bad' && S.bad ? rowById(S.bad.id) : null;
    $('fp-shade').hidden = !at;
    // what is under a sheet is out of reach and does not scroll
    if (S.sheet) $('fp-app').setAttribute('aria-hidden', 'true');
    else $('fp-app').removeAttribute('aria-hidden');
    document.body.style.overflow = S.sheet ? 'hidden' : '';
    if (!at) return;
    const { cable, row } = at;
    const end = rowEnd(row, S.place.end);
    const { pick, busy } = S.bad;
    const order = strandsAt(cable, row.strands, end);
    const bad = fiberBadStrands(cable);
    $('fp-sheet-title').textContent = titleAt(row, end);
    $('fp-ask').textContent = [order.length === 1 ? _t('Is this strand bad?') : _t('Which strand is bad?'),
        mapped(cable, end) ? '' : _t('These are the processor legs. Read the legs here off the cable’s own map.')].filter(Boolean).join(' ');
    const picks = $('fp-picks');
    redraw(picks, [end, order.map(n => [n, strandOf(cable, shownAs(cable, n, end)), bad.includes(n)])], () => order.forEach(n => {
        const b = button('ph-btn fp-pick');
        b.setAttribute('role', 'radio');
        b.dataset.pick = String(n);
        b.appendChild(strandLine(cable, n, end, bad.includes(n)));
        picks.appendChild(b);
    }));
    picks.querySelectorAll('[data-pick]').forEach(b => {
        b.setAttribute('aria-checked', Number(b.dataset.pick) === pick ? 'true' : 'false');
    });
    const plan = pick === null ? null : planFor(cable, row, pick, end);
    $('fp-plan').hidden = !plan;
    $('fp-new').hidden = $('fp-new-label').hidden = !(plan && plan.to);
    const strands = (host, list) => {
        host.textContent = '';
        list.forEach(n => host.appendChild(strandLine(cable, n, end)));
    };
    strands($('fp-now'), order);
    strands($('fp-new'), plan && plan.to ? strandsAt(cable, plan.to, end) : []);
    $('fp-why').textContent = plan ? plan.why : _t('Pick it to see where this plug goes. Nothing changes until you mark it.');
    const go = $('fp-go');
    go.textContent = busy ? _t('Marking it bad') : plan ? plan.go : _t('Mark bad and move');
    go.disabled = busy || !plan || (plan.already && !plan.to);
}

// What stands in the way of the page, in plain words, or ''.
function messageNow() {
    const wait = phoneMessage({ connected: !S.lost, guide: S.guide, loaded: !!S.view, showOpen: !!(S.view && S.view.open) });
    if (wait) return wait;
    return cables().length ? '' : [paperNote(),
        _t('No fiber to patch yet. On the computer, put a breakout box on a TAC, an MTP or an opticalCON.')].filter(Boolean).join(' ');
}

function render() {
    const under = taps.under();
    const msg = messageNow();
    if (msg !== S.saidMessage) {
        S.saidMessage = msg;
        const said = inEnglish(messageNow);
        plog('fiber_phone_message', { message: said }, {
            level: S.view ? 'info' : 'debug',
            msg: msg ? `Phone page shows: ${said}` : 'Phone page controls are up' });
    }
    showTheme();
    const light = themeNow() === 'light';
    $('fp-theme-name').textContent = light ? _t('Dark mode') : _t('Light mode');
    $('fp-theme-why').textContent = light ? _t('Easier on the eyes in a dark room') : _t('Easier to read in daylight');
    $('fp-message').textContent = msg;
    $('fp-message').hidden = !msg;
    // out of reach, the list stays up to read from, grayed, its taps refused
    // with a word; anything else in the way puts it away
    const show = !msg || (S.lost && !!S.view && S.view.open && cables().length > 0);
    if (!show && S.sheet === 'bad') closeSheet();
    const cable = show ? cableHere() : null;
    $('fp-app').classList.toggle('lost', S.lost);
    $('fp-pick').hidden = !show || !!cable;
    $('fp-list').hidden = !cable;
    $('fp-back').hidden = !cable;
    $('fp-undo').hidden = !cable;
    $('fp-undo').disabled = !S.undo.length;
    $('fp-menu-open').hidden = !!cable;
    const sub = $('fp-sub');
    if (cable) {
        const { end } = S.place;
        const done = countDone(cable, end);
        const total = checkable(cable, end).length;
        $('fp-title').textContent = `${cable.name} · ${endName(cable, end)}`;
        sub.textContent = patchedWords(done, total);
        sub.classList.toggle('on', total > 0 && done === total);
        renderList(cable, end);
    } else {
        $('fp-title').textContent = _t('Fiber patch');
        sub.textContent = S.connected ? _t('Connected') : S.lost ? _t('Not connected') : _t('Connecting');
        sub.classList.toggle('on', S.connected);
        if (show) renderPick();
    }
    renderSheet();
    taps.redrawn(under);
}

// ── touch ─────────────────────────────────────────────────────────────────

// A tap anywhere on a row checks it. A finger that slides is scrolling, and
// one that rests opens the bad strand sheet; neither may also check the row
// when it lifts, so the click that follows is let go.
let finger = null;
let letGoOfClick = false;

// What a tap would land on, by name where a redraw makes it anew: a row's
// three dots or the row itself, a fiber's end, a strand to pick or to mark
// good, any other button itself, the shade beside a sheet, or null.
function tapTarget(el) {
    if (!el) return null;
    if (el.id === 'fp-shade') return 'shade';
    const row = el.closest('.fp-row');
    if (row) return `${el.closest('.fp-more') ? 'dots' : 'row'} ${row.dataset.link}`;
    const at = el.closest('button');
    if (!at) return null;
    const { end, cable, pick, good } = at.dataset;
    return end ? `end ${cable} ${end}` : pick ? `pick ${pick}` : good ? `good ${good}` : at;
}

// A quick double tap is one tap everywhere here (phone-page.js oneTap): on
// a plug it checked it and cleared it again, and one that opened or closed
// something went on to what came up under the finger.
const taps = oneTap('fiber_phone', { what: tapTarget });

function fingerOff() {
    if (finger) clearTimeout(finger.timer);
    finger = null;
}

function wireRows() {
    const host = $('fp-rows');
    document.addEventListener('pointerdown', () => {
        fingerOff();
        letGoOfClick = false;
    }, true);
    host.addEventListener('pointerdown', (e) => {
        const node = e.target.closest('.fp-row');
        if (!node || e.button > 0 || e.target.closest('.fp-more')) return;
        const { clientX: x, clientY: y } = e;
        finger = { x, y, timer: setTimeout(() => {
            fingerOff();
            letGoOfClick = true;
            buzz(30);
            taps.held(x, y);
            openBad(node.dataset.link);
        }, HOLD_MS) };
    });
    host.addEventListener('pointermove', (e) => {
        if (!finger || Math.hypot(e.clientX - finger.x, e.clientY - finger.y) <= SLIDE_PX) return;
        fingerOff();
        letGoOfClick = true;
    });
    ['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, fingerOff));
    window.addEventListener('scroll', fingerOff, { passive: true });
    // (on the window, so it is let go before oneTap takes it for a tap)
    window.addEventListener('click', (e) => {
        if (!letGoOfClick) return;
        letGoOfClick = false;
        e.preventDefault();
        e.stopPropagation();
    }, true);
    // the phone's own long-press menu, or a right click on a computer
    host.addEventListener('contextmenu', (e) => {
        const node = e.target.closest('.fp-row');
        if (!node) return;
        e.preventDefault();
        fingerOff();
        if (!S.sheet) taps.held(e.clientX, e.clientY);
        openBad(node.dataset.link);
    });
    host.addEventListener('click', (e) => {
        const node = e.target.closest('.fp-row');
        if (!node) return;
        if (e.target.closest('.fp-more')) openBad(node.dataset.link);
        else press(node.dataset.link);
    });
}

function wire() {
    wireRows();
    $('fp-pick').addEventListener('click', (e) => {
        const b = e.target.closest('[data-end]');
        const cable = b && cableById(b.dataset.cable);
        if (cable) goTo(cable, b.dataset.end);
    });
    $('fp-back').addEventListener('click', goBack);
    $('fp-undo').addEventListener('click', undo);
    $('fp-menu-open').addEventListener('click', () => openSheet('menu'));
    $('fp-menu-close').addEventListener('click', closeSheet);
    $('fp-theme').addEventListener('click', () => {
        setTheme(themeNow() === 'light' ? 'dark' : 'light');
        render();
    });
    $('fp-bad-list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-good]');
        if (b) markGood(Number(b.dataset.good));
    });
    $('fp-picks').addEventListener('click', (e) => {
        const b = e.target.closest('[data-pick]');
        if (!b || !S.bad || S.bad.busy) return;
        S.bad.pick = Number(b.dataset.pick);
        render();
    });
    $('fp-go').addEventListener('click', markBad);
    $('fp-cancel').addEventListener('click', closeSheet);
    $('fp-shade').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeSheet(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
    window.addEventListener('pagehide', saveScroll);
}

// ── staying connected ─────────────────────────────────────────────────────

let socket = null;
let lostTimer = null;

function outOfReach() {
    S.connected = false;
    clearTimeout(lostTimer);
    lostTimer = setTimeout(() => {
        S.lost = !S.connected;
        render();
    }, LOST_MS);
    render();
}

// The page looked at again after the phone slept: read the show now, and
// where it was long enough for the connection to have died quietly, make a
// new one rather than wait for the old one to be found out.
let hiddenAt = 0;
function wake() {
    if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        saveScroll();
        return;
    }
    const slept = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (socket && (!socket.connected || slept > ASLEEP_MS)) {
        socket.disconnect();
        socket.connect();
    }
    load();
}

function connect() {
    socket = phoneSocket('fiber_phone', {
        connect() {
            S.connected = true;
            S.lost = false;
            clearTimeout(lostTimer);
            // a guide that ended while the page was away said so to nobody
            // here; one still running says so again right after this
            S.guide = false;
            render();
            load();
        },
        disconnect: outOfReach,
        guide(running) {
            S.guide = running;
            render();
            load();
        },
        project: load,
        show: load,
        replaced: load,
        cleared: load,
    });
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pageshow', (e) => { if (e.persisted) wake(); });
    window.addEventListener('online', wake);
    outOfReach();
}

// For the tests: the page's state and its socket.
window.fiberPhone = { S, load, TAP, socket: () => socket };

try { history.scrollRestoration = 'manual'; } catch (_) { /* the browser's own way */ }
try { scrollToRestore = JSON.parse(sessionStorage.getItem(SCROLL_KEY)); } catch (_) { scrollToRestore = null; }
S.place = placeFrom(history.state);
if (!S.place) S.paper = new URLSearchParams(window.location.search).get('show') || '';
// a reload while a sheet was open lands on the page under it
if (history.state && history.state.sheet) setHistory('replaceState', S.place, { inside: !!history.state.inside });
logTurns('fiber_phone');
noZoom('fiber_phone');
wire();
connect();
load();

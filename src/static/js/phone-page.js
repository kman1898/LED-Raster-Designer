// phone-page: what every phone page does the same way, kept in one place
// for the IDM Locator's page (idm-phone.js) and the fiber patch page
// (fiber-phone.js): its line in the app log, what it keeps on the phone,
// its light or dark theme, the note at the foot of the screen, the guards
// against a quick double tap and against zooming, its connection to the
// computer and the plain words for what stands in its way.
// The page's id, theme and log are set up before this loads, by
// templates/phone_boot.html; the look they share is phone_style.html.

// The page id: the one its log lines carry (phone_boot.html lrdPhonePage).
export const ORIGIN = window.lrdPhonePage || ('phone' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
// phone_boot.html reads this before the first paint, so a page never
// flashes the other theme. One pick for every phone page on this phone.
const THEME_KEY = 'lrdIdmPhoneTheme';
const TOAST_MS = 3200;

export const $ = (id) => document.getElementById(id);

// A sentence as the app log keeps it: made in English, whatever language
// the phone is in.
export const inEnglish = (sentence) => lrdI18n.within('en', sentence);

// A line of the app log (phone_boot.html window.lrdPhoneLog): what the
// tech did here and what the page could not do, area 'phone'.
export function plog(action, details, opts) {
    try {
        if (typeof window.lrdPhoneLog === 'function') window.lrdPhoneLog(action, details || {}, opts || null);
    } catch (_) { /* the log never stops the page */ }
}

export function readStore(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
}
export function writeStore(key, value) {
    try { localStorage.setItem(key, value); } catch (_) { /* per device only */ }
}

// ── the phone's screen ────────────────────────────────────────────────────

// The phone's screen as the page sees it: its size, the window's, the
// pixel ratio and which way it is held.
export function screenNow() {
    const w = window.innerWidth || 0, h = window.innerHeight || 0;
    let orientation = w > h ? 'landscape' : 'portrait';
    try { if (screen.orientation && screen.orientation.type) orientation = screen.orientation.type; } catch (_) { /* older phone */ }
    return { screen: [screen.width || 0, screen.height || 0], window: [w, h],
        dpr: window.devicePixelRatio || 1, orientation };
}

// The phone turned: its new screen in the log, once it settles.
export function logTurns(prefix) {
    const wayNow = (sn) => (sn.window[0] > sn.window[1] ? 'landscape' : 'portrait');
    let held = wayNow(screenNow());
    let timer = null;
    window.addEventListener('resize', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            const sn = screenNow();
            const way = wayNow(sn);
            if (way === held) return;
            held = way;
            plog(`${prefix}_screen`, sn, { msg: `Phone turned to ${way}, ${sn.window[0]}x${sn.window[1]}` });
        }, 600);
    });
}

// ── the theme: dark unless this phone picked light ────────────────────────

let theme = readStore(THEME_KEY) === 'light' ? 'light' : 'dark';

export function themeNow() {
    return theme;
}

export function showTheme() {
    document.documentElement.setAttribute('data-theme', theme);
}

export function setTheme(next) {
    theme = next === 'light' ? 'light' : 'dark';
    writeStore(THEME_KEY, theme);
    showTheme();
}

// ── the note at the foot of the screen ────────────────────────────────────

let toastTimer = null;

export function toast(text, ms = TOAST_MS) {
    const el = $('ph-toast');
    if (!el) return;
    el.textContent = text;
    placeToast(el);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// The note stands just above the Undo and Redo pair on show (the main
// screen's or the swap list's), so it never hides their words (1.7.0 QA);
// with neither on show, or the pair at the top (the swap list on a phone
// on its side), at the foot of the page.
function placeToast(el) {
    let top = null;
    document.querySelectorAll('.ph-actions').forEach(bar => {
        const b = bar.getBoundingClientRect();
        if (!b.height || !b.width || b.top < window.innerHeight / 2) return;
        // the pair on top here, not one under an open sheet
        const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        if (at && bar.contains(at)) top = top === null ? b.top : Math.min(top, b.top);
    });
    el.style.bottom = top === null ? '' : `${Math.max(16, Math.round(window.innerHeight - top + 8))}px`;
}

// ── one tap at a time ─────────────────────────────────────────────────────

// A tap often changes what is under the finger: a checked module leaves the
// swap list and the next one slides in, a picked fiber opens its plugs, a
// sheet comes up or goes. The second half of a quick double tap then did
// something nobody asked for (owner, 2026-12-22: "Stop a quick double
// tap"). So a second tap at the first one's spot does nothing when it comes
// this soon after it, or after the redraw that put something else there. A
// tap anywhere else counts however fast it is, and so does a keyboard's or
// a screen reader's press, which has no finger's spot.
export const TAP = { ms: 500, px: 40 };

// Puts the guard on the page, whose log lines start with `prefix`. `what`
// names what a tap on an element would do, or gives null where it does
// nothing; by name, since a redraw makes its rows anew. Then, if wanted:
// `within`, the only part of the page held back; `twice(name)`, true for
// what may be pressed twice at once while it stays put; `watching()`, false
// while a redraw need not be looked at. What comes back is for the page:
//   under(), redrawn(before)  around a redraw: did it change the spot?
//   held(x, y)                a finger resting there did something itself
export function oneTap(prefix, { what, within = '', twice = () => false, watching = () => true }) {
    let press = null;   // the touch that has made no tap yet: {x, y, t}
    let last = null;    // the last tap that counted: {x, y, t, on, under, moved, resting}
    const at = (x, y) => what(document.elementFromPoint(x, y));
    const under = () => (last && watching() ? at(last.x, last.y) : null);
    document.addEventListener('pointerdown', (e) => {
        if (!e.isPrimary) return;
        press = { x: e.clientX, y: e.clientY, t: e.timeStamp };
        if (last) last.resting = false;
    }, true);
    document.addEventListener('pointercancel', () => { press = null; }, true);
    // a resting finger's half second starts when it lifts
    ['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, (e) => {
        if (!last || !last.resting) return;
        last.t = e.timeStamp;
        last.resting = false;
    }, true));
    document.addEventListener('click', (e) => {
        // a checkbox's label clicks its box in turn: the same tap, let by
        const tap = press;
        press = null;
        if (!tap || !e.detail) return;
        const on = what(e.target);
        if (on && last && (!within || e.target.closest(within))
            && Math.hypot(tap.x - last.x, tap.y - last.y) <= TAP.px
            && tap.t - Math.max(last.t, last.moved) < TAP.ms
            && (at(last.x, last.y) !== last.under || (on === last.on && !twice(on)))) {
            e.preventDefault();
            e.stopImmediatePropagation();
            plog(`${prefix}_double_tap`, { on: typeof on === 'string' ? on : on.id || on.textContent.trim() },
                { level: 'debug', msg: 'Phone let a quick second tap at the same spot go by' });
            return;
        }
        last = { x: tap.x, y: tap.y, t: e.timeStamp, on, under: at(tap.x, tap.y), moved: 0, resting: false };
    }, true);
    return {
        under,
        redrawn(before) { if (last && under() !== before) last.moved = performance.now(); },
        held(x, y) {
            const on = at(x, y);
            press = null;
            last = { x, y, t: performance.now(), on, under: on, moved: 0, resting: true };
        },
    };
}

// ── no zooming ────────────────────────────────────────────────────────────

// A phone page never zooms (owner, 2026-12-22). The viewport's limits (each
// page's own) and the touch-action (phone_style.html) do it on most phones;
// an iPhone pinches past the limits, so its gesture events and a two finger
// move are stopped here. One finger is never touched: lists scroll and a
// held button or row holds as it did.
const ZOOM_TRIES = 3;
export function noZoom(prefix) {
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
        plog(`${prefix}_unzoom`, { scale: Math.round(view.scale * 100) / 100, tries },
            { level: 'warn', msg: `Phone page was zoomed to ${view.scale.toFixed(2)}, put back to its own size` });
        meta.content = limits.replace('maximum-scale=1,', 'maximum-scale=1.001,');
        requestAnimationFrame(() => { meta.content = limits; });
    };
    view.addEventListener('resize', unzoom);
    window.addEventListener('pageshow', unzoom);
    document.addEventListener('visibilitychange', () => { tries = 0; if (document.visibilityState !== 'hidden') unzoom(); });
    unzoom();
}

// ── the connection ────────────────────────────────────────────────────────

// What stands in the way of any phone page, in plain words, or ''.
export function phoneMessage({ connected, guide, loaded, showOpen }) {
    if (!connected) {
        return _t('Not connected to the computer. Keep this phone on the same network as the computer; it connects again by itself.');
    }
    if (guide) return _t('A guide is running on the computer. This page waits until it ends.');
    if (!loaded) return _t('Waiting for the show from the computer.');
    if (!showOpen) return _t('No show is open on the computer yet. Open or start one there.');
    return '';
}

// The page's socket, with what every phone page hears on it, or null where
// there is none. `on` takes: connect(), disconnect(), guide(running),
// project(show) - a connect's copy of the show, show(token) - which show it
// is, replaced(show) - a whole show sent since, whatever changed it, and
// cleared(). The log's lines start with `prefix`.
export function phoneSocket(prefix, on) {
    const socket = window.io ? window.io() : null;
    if (!socket) return null;
    let again = false;
    socket.on('connect', () => {
        const sn = screenNow();
        plog(`${prefix}_connect`, { reconnect: again, ...sn },
            { msg: `Phone page ${again ? 'connected again' : 'connected'}, ${sn.window[0]}x${sn.window[1]} ${sn.orientation}` });
        again = true;
        on.connect();
    });
    socket.on('disconnect', (why) => {
        plog(`${prefix}_disconnect`, { why: String(why || '') },
            { level: 'warn', msg: `Phone page lost the computer (${String(why || 'no reason given')})` });
        on.disconnect();
    });
    socket.on('guide_state', (data) => on.guide(!!(data && typeof data.page === 'string' && data.page)));
    socket.on('project_data', (p) => on.project(p));
    socket.on('project_show', (data) => on.show(data && data.show));
    socket.on('project_updated', (p) => { if (p && p._replace) on.replaced(p); });
    socket.on('project_cleared', () => on.cleared());
    return socket;
}

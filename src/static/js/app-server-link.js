// WHEN THE APP IS NOT RUNNING (owner, 2026-11-10).
//
// "when the app is closed the web interface is still usable. it doesnt
// die. that is not proper functionality". Once the app has really stopped,
// every open page, the host's and any tablet's, dims with "LED Raster
// Designer isn't running. Start it to keep working." and takes no input
// behind it: no clicks, no keys, and no saves held back to send later.
// When the app is running again the page reloads by itself and joins the
// show as the server holds it, the way any page joining the live show does
// (app-start-page.js _claimLaunchPage, _takeReloadPlace). The page's own
// copy is never written over the server's: from the moment it finds the
// app gone, every write it would send is refused before it leaves
// (app-core.js SERVER_LINK).
//
// Gone means the socket dropped (or a request could not reach the server)
// and, GRACE_MS later, the server still does not answer. A blip the
// socket recovers from inside the grace shows nothing. The app's own Quit
// tells every page first ('app_quitting', launcher_window _announce_quit),
// and those pages dim at once. A write that was on its way, or failed on
// its way, when the app went makes the overlay say so.
//
// A BUSY PAGE IS NOT A STOPPED APP (2026-12-16). A page whose main thread
// is busy (a binder being drawn) answers none of the socket's pings, so
// the server lets the socket go after ping_timeout (20 s). Busy again
// while it asked whether the app was there, the page found its 1.5 s timer
// due before it got to the answer, dimmed, and reloaded at the next one:
// the export and the undo history went with it, and the app had been up
// all along. So only what the page finds out while it is AWAKE counts
// (_linkProbe): a request that failed with no stall in it, or a whole
// PROBE_TIMEOUT_MS without an answer and without a stall. And when the
// same run of the app answers after all (a false alarm: a tablet's network
// gone for a while, a quit that did not happen) the page carries on where
// it was (_linkResume): no reload, the undo history kept, the writes
// refused meanwhile sent, and the socket's reconnect brings the rest. Only
// a new run of the app reloads the page.
//
// Not the guide lock: a guide running in another window holds the show
// with a toast and its own refusals (app-core.js _refuseWhileGuideElsewhere);
// this is the app itself being gone.
import { LEDRasterApp, SERVER_LINK } from './app-core.js';
import { sendClientLog } from './helpers.js';

const GRACE_MS = 3000;
// No answer for this long, the page awake all the while, is an app that is
// gone: its computer is off, or the network to it. An app that stopped on a
// computer still running refuses the request at once.
const PROBE_TIMEOUT_MS = 3000;
// A request out this long is joined by another: one sent on a connection
// that died while the computer slept never hears back.
const ASK_AGAIN_MS = 1500;
const MAX_ASKS = 3;
// The page looks at the clock this often while it waits; a look that comes
// this late says the page was stalled in between.
const BEAT_MS = 100;
const STALL_MS = 500;
// Between tries while the app is gone: quick at first, then every 5 s.
const RETRY_MS = [1000, 1500, 2000, 3000, 5000];
// After a Quit, a server still answering with the same run for this long
// did not quit after all: the page follows it again.
const QUIT_SETTLE_MS = 15000;

export const SERVER_GONE_TEXT = _tk("LED Raster Designer isn't running. Start it to keep working.");
const UPDATING_TEXT = _tk('LED Raster Designer is updating. This page comes back by itself when it opens again.');
const LOST_TEXT = _tk('Your last changes may not have been saved.');
const WAIT_TEXT = _tk('This page reconnects by itself when the app is running again.');

// ── Nothing the person does reaches the page behind the overlay ──────────
//
// Registered at import, on window in the capture phase, ahead of every
// handler the app adds later, so a key or a click stops here.
const BLOCKED_EVENTS = ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'paste', 'cut',
    'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu',
    'pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'wheel',
    'dragstart', 'dragover', 'drop', 'submit'];
let blocking = false;
// The person's own input stops here while an assistant's change runs too
// (app-assistant.js); what a script does goes through.
let held = false;
export function holdInput(on) { held = on; }

// A button or a key held down when the overlay comes up still ends when it
// is let go: the page may carry on afterwards (_linkResume), and a drag
// whose end it never heard would hang on the pointer.
const PRESS = { mousedown: 'mouse', pointerdown: 'pointer', keydown: 'key', touchstart: 'touch' };
const RELEASE = { mouseup: 'mouse', pointerup: 'pointer', keyup: 'key', touchend: 'touch' };
const pressed = new Set();
function pressName(kind, e) {
    return kind === 'touch' ? kind : `${kind}:${kind === 'key' ? e.code : kind === 'mouse' ? e.button : e.pointerId}`;
}

function swallow(e) {
    const stop = blocking || (held && e.isTrusted);
    if (!stop && PRESS[e.type]) pressed.add(pressName(PRESS[e.type], e));
    if (RELEASE[e.type] && pressed.delete(pressName(RELEASE[e.type], e))) return;
    if (!stop) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
}

if (typeof window !== 'undefined') {
    BLOCKED_EVENTS.forEach((type) => {
        window.addEventListener(type, swallow, { capture: true, passive: false });
    });
}

// A beacon is a write too (the unsaved answer a closing page sends): only
// the page's log goes out while the app is gone.
(function gateBeacons() {
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function'
            || navigator.sendBeacon.__lrdGated) return;
    const native = navigator.sendBeacon.bind(navigator);
    const gated = function (url, data) {
        if (SERVER_LINK.gone) {
            let path = null;
            try { path = new URL(url, window.location.href).pathname; } catch (_) { path = null; }
            if (path !== '/api/log') return false;
        }
        return native(url, data);
    };
    gated.__lrdGated = true;
    try { navigator.sendBeacon = gated; } catch (_) { /* left as it was */ }
})();

class _ServerLink {
    // connectWebSocket: watch the socket and the requests for the app
    // going away.
    _wireServerLink() {
        if (this._serverLinkWired) return;
        this._serverLinkWired = true;
        SERVER_LINK.onTrouble = () => this._linkSuspect('request');
        const s = this.socket;
        if (!s) return;
        s.on('disconnect', (reason) => {
            // this page's own disconnect (_linkDown) says nothing new
            if (reason === 'io client disconnect') return;
            this._linkSuspect(`socket:${reason}`);
        });
        s.on('connect', () => this._linkConnected());
        s.on('app_quitting', () => this._linkQuitting('server'));
    }

    // Is the overlay up?
    serverGone() {
        return !!SERVER_LINK.gone;
    }

    // Something looked wrong: check again once the grace has passed.
    _linkSuspect(why) {
        if (SERVER_LINK.gone || this._linkTimer || this._linkProbing) return;
        sendClientLog('server_link_suspect', { why });
        this._linkTimer = setTimeout(() => {
            this._linkTimer = null;
            this._linkCheck();
        }, GRACE_MS);
    }

    async _linkCheck() {
        if (SERVER_LINK.gone) return;
        const { session, why } = await this._linkProbe();
        if (SERVER_LINK.gone) return;
        if (!session) {
            this._linkDown(why);
            return;
        }
        // The app went and came back inside the grace: it is a new run,
        // so this page follows it.
        if (this._serverSessionId && session !== this._serverSessionId) {
            this._linkFollow('new_session');
            return;
        }
        // The server answers but the socket is still away: keep watching.
        // A socket the server let go (a restart on a new interface) does
        // not retry by itself.
        if (this.socket && !this.socket.connected) {
            if (!this.socket.active) {
                try { this.socket.connect(); } catch (_) { /* tried again next check */ }
            }
            this._linkSuspect('still_disconnected');
        }
    }

    // The socket is back (a blip, or socket.io's own retry): the same run
    // carries on; a new one is followed.
    _linkConnected() {
        if (SERVER_LINK.gone) return;
        if ((this._socketConnects || 0) <= 1) return;
        this._linkProbe().then(({ session }) => {
            if (SERVER_LINK.gone) return;
            if (session && this._serverSessionId && session !== this._serverSessionId) {
                this._linkFollow('new_session');
            } else if (!session || (this.socket && !this.socket.connected)) {
                // gone again meanwhile: a drop during a probe starts no
                // check of its own (_linkSuspect)
                this._linkSuspect('dropped_again');
            }
        });
    }

    // Is the app there? `session`, its run's id, once it answers; null,
    // and `why`, once the page knows that it does not:
    //
    // * 'refused': a request failed, or something else answered. One is
    //   enough when the page was awake all through it; after a stall (the
    //   computer slept, its network not back yet) a second has to fail too.
    // * 'silent': PROBE_TIMEOUT_MS without an answer. A stall starts the
    //   wait again, because the answer may have come while the page was
    //   not looking. So does an export of this page's the app still holds
    //   (SERVER_LINK.working): it may be too busy with it to answer, and
    //   were it gone the export would have failed.
    //
    // Two who ask at once share one probe.
    _linkProbe() {
        if (this._linkProbing) return this._linkProbing;
        const asks = new Set();
        let last = Date.now();    // the last look at the clock
        let awake = last;         // awake since
        let stalls = 0;
        let failures = 0;
        let askedAt = 0;
        let timer = null;
        let answer = null;        // resolves the probe, once
        // The time now, a stall since the last look noted (the clock set
        // back reads as one: nothing is known of the time between).
        const look = () => {
            const now = Date.now();
            const late = now - last > STALL_MS || now < last;
            last = now;
            if (late) { stalls += 1; awake = now; }
            return now;
        };
        const ask = async () => {
            askedAt = Date.now();
            if (asks.size >= MAX_ASKS) {
                const oldest = asks.values().next().value;
                asks.delete(oldest);
                oldest.abort();
            }
            const ctl = new AbortController();
            asks.add(ctl);
            const before = stalls;
            let session = null;
            try {
                const res = await fetch('/api/server-session', { cache: 'no-store', signal: ctl.signal });
                const data = res.ok ? await res.json() : null;
                session = data && data.session_id ? String(data.session_id) : null;
            } catch (_) { /* no answer */ }
            // given up on (the probe is over, or a newer request took over)
            if (!asks.delete(ctl) || !answer) return;
            if (session) { answer({ session }); return; }
            look();
            failures += 1;
            if (stalls === before || failures > 1) answer({ session: null, why: 'refused' });
            else askedAt = 0;   // again at the next look
        };
        this._linkProbing = new Promise((resolve) => {
            answer = (out) => {
                answer = null;
                clearInterval(timer);
                asks.forEach((ctl) => ctl.abort());
                asks.clear();
                this._linkProbing = null;
                if (stalls) sendClientLog('server_link_probe_stalled', { stalls, session: !!out.session, why: out.why });
                resolve(out);
            };
        });
        const probing = this._linkProbing;
        timer = setInterval(() => {
            const now = look();
            if (SERVER_LINK.working > 0) awake = now;
            if (now - awake >= PROBE_TIMEOUT_MS) answer({ session: null, why: 'silent' });
            else if (now - askedAt >= ASK_AGAIN_MS) ask();
        }, BEAT_MS);
        ask();
        return probing;
    }

    // The app is quitting: this page's own File > Quit, or the server
    // telling every page (launcher_window _announce_quit).
    _linkQuitting(source) {
        if (SERVER_LINK.gone) return;
        this._linkQuit = { session: this._serverSessionId || null, at: Date.now() };
        this._linkDown(`quit:${source}`);
    }

    // The app is gone: refuse every write from here on, stop the socket's
    // own retries (their first connect would hand the page a show to merge
    // into its stale copy), dim the page and wait for the app.
    _linkDown(why) {
        if (this._linkTimer) { clearTimeout(this._linkTimer); this._linkTimer = null; }
        SERVER_LINK.gone = true;
        try {
            if (this.socket) {
                if (this.socket.io && typeof this.socket.io.reconnection === 'function') this.socket.io.reconnection(false);
                this.socket.sendBuffer = [];
                this.socket.disconnect();
            }
        } catch (_) { /* gone either way */ }
        const status = document.getElementById('status-message');
        if (status) status.textContent = _t('Not running');
        this._linkShowOverlay();
        sendClientLog('server_link_down', { why, lost: SERVER_LINK.writeLost() });
        this._linkWait(0);
    }

    _linkWait(attempt) {
        const delay = RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)];
        this._linkWaitTimer = setTimeout(async () => {
            const { session } = await this._linkProbe();
            if (!session) {
                this._linkWait(attempt + 1);
                return;
            }
            if (!this._serverSessionId || session !== this._serverSessionId) {
                this._linkFollow('back');
                return;
            }
            // Just quit and still answering: the process has not gone yet.
            const q = this._linkQuit;
            if (q && Date.now() - q.at < QUIT_SETTLE_MS) {
                this._linkWait(attempt + 1);
                return;
            }
            this._linkResume();
        }, delay);
    }

    // A false alarm: the same run of the app answers, so the page is as
    // good as it was and carries on. The writes refused meanwhile go
    // first, in their order; then the socket connects, and its copy of the
    // show (app-core.js project_data) brings what other pages changed.
    async _linkResume() {
        const { sent, unsaved } = await SERVER_LINK.sendHeld();
        // `gone` went down with the last of them (sendHeld), so nothing the
        // page writes from here can overtake one.
        this._linkQuit = null;
        this._linkHideOverlay();
        const status = document.getElementById('status-message');
        if (status) status.textContent = _t('Disconnected');
        sendClientLog('server_link_resumed', { sent, unsaved });
        if (unsaved && typeof this._toast === 'function') this._toast(_t(LOST_TEXT), true, 12000);
        if (!this.socket) return;
        if (this.socket.io && typeof this.socket.io.reconnection === 'function') this.socket.io.reconnection(true);
        this.socket.connect();
        this._linkSuspect('resumed');
    }

    // A new run of the app: load the show as it now stands. The page reloads
    // and joins like any other page; writes stay refused until it goes, so
    // the reload's own goodbye (the unsaved answer, a pending step) cannot
    // land on the app that just started.
    _linkFollow(why) {
        SERVER_LINK.gone = true;
        if (!blocking) this._linkShowOverlay();
        sendClientLog('server_link_back', { why });
        window.__lrdLeaving = true;
        try { window.location.reload(); } catch (_) { /* nothing else to do */ }
    }

    _linkShowOverlay() {
        blocking = true;
        let el = document.getElementById('server-gone-overlay');
        if (!el) {
            ensureStyles();
            el = document.createElement('div');
            el.id = 'server-gone-overlay';
            el.setAttribute('role', 'alertdialog');
            el.setAttribute('aria-modal', 'true');
            el.setAttribute('aria-labelledby', 'server-gone-text');
            el.innerHTML = `<div class="server-gone-card">
                <div id="server-gone-text" class="server-gone-text"></div>
                <div id="server-gone-lost" class="server-gone-lost" hidden></div>
                <div id="server-gone-wait" class="server-gone-wait"></div>
            </div>`;
            document.body.appendChild(el);
        }
        const updating = typeof window !== 'undefined' && window.__lrdUpdateInstalling === true;
        el.querySelector('#server-gone-text').textContent = _t(updating ? UPDATING_TEXT : SERVER_GONE_TEXT);
        el.querySelector('#server-gone-wait').textContent = updating ? '' : _t(WAIT_TEXT);
        const lost = el.querySelector('#server-gone-lost');
        lost.textContent = _t(LOST_TEXT);
        const sayLost = () => { lost.hidden = !SERVER_LINK.writeLost(); };
        sayLost();
        // A write refused after the overlay went up (a debounced save
        // firing) is said too.
        if (!this._linkLostWatch) this._linkLostWatch = setInterval(sayLost, 250);
        // Everything else on the page is out of reach: no focus, no
        // clicks, nothing for assistive tech to act on.
        if (document.activeElement && typeof document.activeElement.blur === 'function') {
            try { document.activeElement.blur(); } catch (_) { /* nothing focused */ }
        }
        if (!this._linkInert) this._linkInert = [];
        [...document.body.children].forEach((child) => {
            if (child === el || child.tagName === 'SCRIPT' || child.inert) return;
            child.inert = true;
            this._linkInert.push(child);
        });
    }

    _linkHideOverlay() {
        blocking = false;
        clearInterval(this._linkLostWatch);
        this._linkLostWatch = null;
        const el = document.getElementById('server-gone-overlay');
        if (el) el.remove();
        (this._linkInert || []).forEach((child) => { child.inert = false; });
        this._linkInert = null;
    }
}

function ensureStyles() {
    if (document.getElementById('server-gone-style')) return;
    const style = document.createElement('style');
    style.id = 'server-gone-style';
    style.textContent = `
#server-gone-overlay { position: fixed; inset: 0; z-index: 2147483000; display: flex;
    align-items: center; justify-content: center; padding: 16px; box-sizing: border-box;
    background: rgba(0, 0, 0, 0.62); cursor: default; }
#server-gone-overlay .server-gone-card { box-sizing: border-box; width: 440px; max-width: 100%;
    padding: 18px 20px; background: var(--ps-panel, #2e2e2e); color: var(--ps-text, #f0f0f0);
    border: 1px solid var(--ps-dark, #131313); border-left: 3px solid var(--ps-accent, #e22330);
    border-radius: 4px; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
    font-family: var(--font-ps, system-ui, sans-serif); }
#server-gone-overlay .server-gone-text { font-size: 15px; font-weight: 600; line-height: 1.4; }
#server-gone-overlay .server-gone-lost { margin-top: 10px; font-size: 13px; line-height: 1.45;
    color: var(--ps-accent-hi, #ef3340); font-weight: 600; }
#server-gone-overlay .server-gone-wait { margin-top: 10px; font-size: 12px; line-height: 1.45;
    color: var(--ps-faint, #969696); }
#server-gone-overlay .server-gone-wait:empty { display: none; }`;
    document.head.appendChild(style);
}

for (const k of Object.getOwnPropertyNames(_ServerLink.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_ServerLink.prototype, k));
    }
}

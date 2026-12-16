"""A busy page never takes itself for one whose app is gone.

CI, 2026-12-16: a page in the middle of binder work reloaded itself while
the server was up the whole time. A page whose main thread is busy answers
none of the socket's pings, so the server lets the socket go after
ping_timeout (20 s as shipped). The page then asked the server once
whether it was still there and gave it 1.5 s by a timer; busy again during
those 1.5 s, the page found the timer due before it got to the answer,
took the app for stopped, put up the "isn't running" overlay, refused
every write and, at the next answer, reloaded: the export in progress and
the undo history went with it.

Now (app-server-link.js) only what the page finds out while it is awake
counts: a request that really failed, or PROBE_TIMEOUT_MS without an
answer and without a stall. And where the same run of the app answers
after all, the page carries on: no reload, the writes refused meanwhile
are sent, and the socket's reconnect brings what other pages changed.

The server is a process of its own (test_app_quit.AppProcess). Its socket
pings are shortened so a busy stretch of a few seconds is enough to be let
go; one test keeps the shipped timings.

Run locally:
    python -m pytest tests/test_busy_page_link.py -v --browser chromium
"""

import json
import time
import urllib.request

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_app_quit import (  # noqa: E402
    AppProcess, GONE_TEXT, LOST_TEXT, OVERLAY_UP, SERVER_CODE, _names, _overlay, _page)
from test_binder import SEED_JS as BINDER_SEED_JS  # noqa: E402

# The app's server, its pings a second apart and let go a second after one
# is missed; /test/quitting says what the launcher's quit says, and the
# process stays.
QUICK_PINGS = SERVER_CODE.replace('from app import app, socketio\n', '''from app import app, socketio
import launcher_window
launcher_window._socketio = socketio
app.add_url_rule('/test/quitting', 'test_quitting',
                 lambda: (launcher_window._announce_quit(), 'ok')[1], methods=['POST'])
socketio.server.eio.ping_interval = 1
socketio.server.eio.ping_timeout = 1
''')

# Busy: the main thread does nothing else for `ms`. Every stretch starts
# from a timer, so the call that asks for it returns at once. And for each
# entry of __busyAtProbe, the page is busy again from the moment it asks
# the server whether it is there.
BUSY = """
    window.__busy = (ms) => { const t = performance.now(); while (performance.now() - t < ms); };
    window.__busyDone = 0;
    window.__busyFor = (stretches, after = 50) => {
        const next = () => {
            if (!stretches.length) { window.__busyDone += 1; return; }
            window.__busy(stretches.shift());
            setTimeout(next, 0);
        };
        setTimeout(next, after);
    };
    window.__busyAtProbe = [];
    window.__probes = 0;
    window.__askedAt = [];
    window.__drops = 0;
    const native = window.fetch;
    window.fetch = function (url, init) {
        const out = native.call(this, url, init);
        if (String(url).includes('/api/server-session')) {
            window.__probes += 1;
            window.__askedAt.push(performance.now());
            // the first stretch right here, before the answer can come
            if (window.__busyAtProbe.length) {
                window.__busy(window.__busyAtProbe.shift());
                window.__busyFor(window.__busyAtProbe.splice(0), 0);
            }
        }
        return out;
    };
"""


@pytest.fixture
def quick(tmp_path_factory):
    proc = AppProcess(str(tmp_path_factory.mktemp('busy-page-server')), QUICK_PINGS)
    yield proc
    proc.stop()


@pytest.fixture
def shipped(tmp_path_factory):
    proc = AppProcess(str(tmp_path_factory.mktemp('busy-page-shipped')))
    yield proc
    proc.stop()


def _open(pw_browser, url):
    context, page = _page(pw_browser, url, init=BUSY)
    # this document, and no other, has __stay
    page.evaluate("""() => { window.__stay = true;
        window.app.socket.on('disconnect', () => { window.__drops += 1; }); }""")
    return context, page


def _rename(page, name):
    page.evaluate("""(name) => { const l = window.app.project.layers[0];
        l.name = name; window.app.updateLayers([l], true, 'Rename Screen'); }""", name)


def _add_screen(proc, name):
    """Another page's change to the show: the server tells every page."""
    body = {'name': name, 'columns': 2, 'rows': 2, 'cabinet_width': 128, 'cabinet_height': 128, 'offset_x': 600}
    req = urllib.request.Request(proc.url + '/api/layer/add', json.dumps(body).encode(),
                                 {'Content-Type': 'application/json', 'X-LRD-Page': 'another-page'})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=10) as r:
        assert r.status == 200


def _until(page, read, want, seconds=15):
    deadline = time.time() + seconds
    got = None
    while time.time() < deadline:
        got = read()
        if got == want:
            return
        page.wait_for_timeout(100)
    assert got == want


def _server_names(proc):
    return [l['name'] for l in proc.project()[0]['layers']]


def _history(page):
    return page.evaluate("() => [window.app.history.length, window.app.historyIndex]")


def _same_page_never_dimmed(page):
    state = page.evaluate("""() => ({ stay: window.__stay === true, seen: window.__overlaySeen,
        gone: window.app.serverGone() })""")
    assert state == {'stay': True, 'seen': 0, 'gone': False}


# Work in pieces all through the check: the old one's timer came due in a
# moment between two of them, the answer half read.
PIECES = [900] * 6


def _busy_while_another_page_edits(proc, pw_browser, stretches, at_probe, wait=60):
    """The page edits, goes busy for `stretches` (and again for `at_probe`
    while it asks for the server), another page edits meanwhile, and the
    first carries on as if nothing had happened."""
    proc.start(['One'])
    context, page = _open(pw_browser, proc.url)
    other_ctx, other = _open(pw_browser, proc.url)
    try:
        _rename(page, 'Before')
        _until(page, lambda: _server_names(proc), ['Before'])
        before = page.evaluate("() => window.app.history.map(h => h.action)")
        page.evaluate("([s, p]) => { window.__busyAtProbe = p; window.__busyFor(s); }",
                      [list(stretches), list(at_probe)])
        # one change while the socket is still up (it waits in the browser),
        # and one once the server has let it go: that one never comes
        other.wait_for_timeout(1000)
        _add_screen(proc, 'Meanwhile')
        other.wait_for_timeout(sum(stretches) - 2500)
        _add_screen(proc, 'Missed')
        done = 2 if at_probe else 1
        page.wait_for_function("(n) => window.__busyDone >= n", arg=done, timeout=wait * 1000)
        # the server really let the socket go, and the page asked for it
        assert page.evaluate("window.__drops") >= 1
        page.wait_for_function("() => window.app.socket && window.app.socket.connected", timeout=20000)
        # what the page missed
        _until(page, lambda: _names(page), ['Before', 'Meanwhile', 'Missed'])
        # past the check, its grace and its answer
        page.wait_for_timeout(6000)
        _same_page_never_dimmed(page)
        assert page.evaluate("window.__probes") >= 2   # the load's own read, and the check
        assert page.evaluate("() => window.app.history.map(h => h.action)")[:len(before)] == before
        # an edit made now is saved, and undone
        _rename(page, 'After')
        _until(page, lambda: _server_names(proc), ['After', 'Meanwhile', 'Missed'])
        _until(other, lambda: _names(other), ['After', 'Meanwhile', 'Missed'])
        page.evaluate("() => window.app.undo()")
        _until(page, lambda: _names(page)[0], 'Before')
        _until(page, lambda: _server_names(proc)[0], 'Before')
        _same_page_never_dimmed(page)
    finally:
        other_ctx.close()
        context.close()


@pytest.mark.parametrize('stretches, at_probe', [
    # one long stretch, and the page free from then on
    ([6000], []),
    # the same, and busy again all through the check
    ([6000], PIECES),
    # work in pieces: a moment free between them, never long enough
    ([2500] * 4, PIECES),
], ids=['one_long', 'across_the_check', 'in_pieces'])
def test_a_busy_page_carries_on(quick, pw_browser, stretches, at_probe):
    _busy_while_another_page_edits(quick, pw_browser, stretches, at_probe)


def test_a_busy_page_carries_on_with_the_shipped_timings(shipped, pw_browser):
    """ping_interval 25 s, ping_timeout 20 s: busy for 48 s, whenever the
    last ping went, the server has let the socket go."""
    _busy_while_another_page_edits(shipped, pw_browser, [48000], PIECES, wait=90)


def test_a_binder_export_on_a_big_show_runs_to_its_end(quick, pw_browser):
    """The real export: planned, drawn, sent to the server, its PDF back,
    busy for longer than the server waits for its pings."""
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    context.route('**/api/native-dialog/**', lambda r: r.fulfill(
        status=200, content_type='application/json', body=json.dumps({'ok': False, 'cancelled': True})))
    try:
        page.evaluate(BINDER_SEED_JS)
        page.evaluate("""async () => {
            for (let i = 0; i < 8; i++) {
                await fetch('/api/layer/add', {method: 'POST', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({name: 'WALL ' + i, columns: 24, rows: 14, cabinet_width: 200,
                        cabinet_height: 200, offset_x: i * 5000, offset_y: 3000, powerVoltage: 208,
                        powerAmperage: 20, panelWatts: 200, flowPattern: 'tl-h', powerFlowPattern: 'tl-h',
                        processorType: 'novastar-armor'})});
            }
            window.app.project = await fetch('/api/project').then(r => r.json());
            window.app.dedupeProjectLayers('busy_page');
            window.app.saveState('Walls');
        }""")
        before = _history(page)
        page.evaluate("""() => {
            const app = window.app;
            const draw = app.renderBinderPages, save = app.saveBlobWithPicker;
            window.__export = null;
            app.renderBinderPages = function (...a) {
                const t = performance.now();
                const out = draw.apply(this, a);
                window.__drew = { pages: out.length, ms: performance.now() - t };
                // a longer show than this one, on a slower computer
                if (window.__drew.ms < 6000) window.__busy(6000 - window.__drew.ms);
                return out;
            };
            app.saveBlobWithPicker = async (blob) => {
                window.__pdf = { size: blob.size, head: await blob.slice(0, 4).text() };
                // the file on its way out: base64 and the write are work too
                for (let i = 0; i < 12; i++) { window.__busy(700); await new Promise(r => setTimeout(r, 0)); }
                return { saved: true, how: 'test' };
            };
            window.__busyAtProbe = [900, 900, 900, 900, 900, 900];
            app.exportBinder('Big Show').then(r => { window.__export = r; }, e => { window.__export = { error: String(e) }; });
        }""")
        page.wait_for_function("() => window.__export !== null", timeout=180000)
        out = page.evaluate("() => ({ out: window.__export, pdf: window.__pdf, drew: window.__drew, drops: window.__drops })")
        assert out['out']['pages'] == out['drew']['pages'] > 10, out
        assert out['pdf']['head'] == '%PDF' and out['pdf']['size'] > 10000, out
        assert out['drops'] >= 1, out
        page.wait_for_function("() => window.app.socket.connected", timeout=20000)
        page.wait_for_timeout(6000)
        _same_page_never_dimmed(page)
        assert _history(page)[0] >= before[0]
    finally:
        context.close()


def test_a_request_that_fails_while_the_page_is_stalled_is_asked_again(quick, pw_browser):
    """A computer waking from sleep: what was on its way fails, and the
    next request gets through."""
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    failed = []

    def once(route):
        if failed:
            route.continue_()
        else:
            failed.append(1)
            route.abort()
    try:
        page.route('**/api/server-session', once)
        page.evaluate("() => { window.__busyAtProbe = [2000, 100]; window.__busyFor([5000]); }")
        page.wait_for_function("() => window.__busyDone >= 2", timeout=30000)
        page.wait_for_function("() => window.app.socket.connected", timeout=20000)
        page.wait_for_timeout(6000)
        assert failed == [1]
        _same_page_never_dimmed(page)
    finally:
        context.close()


def test_a_false_alarm_lifts_without_a_reload_and_sends_what_was_refused(quick, pw_browser):
    """The server out of reach for a while with the page awake (a tablet's
    network gone and back): the page dims, as it should, and when the same
    run answers it carries on where it was."""
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    other_ctx, other = _open(pw_browser, quick.url)
    held = []
    try:
        _rename(page, 'Before')
        _until(page, lambda: _server_names(quick), ['Before'])
        before = _history(page)
        page.evaluate("() => { document.getElementById('raster-width')?.focus(); }")
        # no answer at all: neither refused nor served
        page.route('**/api/server-session', lambda route: held.append(route))
        page.evaluate("() => { window.__askedAt = []; window.app.socket.io.engine.close(); }")
        page.wait_for_function(OVERLAY_UP, timeout=15000)
        # one whole window without an answer, however often it asked
        silent = page.evaluate("performance.now() - window.__askedAt[0]")
        assert 2900 <= silent <= 9000
        assert page.evaluate("window.__askedAt.length") >= 2
        assert _overlay(page)['text'] == GONE_TEXT
        assert page.evaluate("document.getElementById('app').inert") is True

        _add_screen(quick, 'Meanwhile')
        # a save the page itself makes late: refused, kept, and said
        _rename(page, 'Late save')
        page.wait_for_function("() => !document.getElementById('server-gone-lost').hidden", timeout=5000)
        page.wait_for_timeout(500)
        assert _server_names(quick) == ['Before', 'Meanwhile']

        page.unroute('**/api/server-session')
        page.wait_for_function("() => !document.getElementById('server-gone-overlay')", timeout=20000)
        page.wait_for_function("() => window.app.socket.connected", timeout=20000)
        _until(page, lambda: _server_names(quick), ['Late save', 'Meanwhile'])
        _until(page, lambda: _names(page), ['Late save', 'Meanwhile'])
        state = page.evaluate("""() => ({ stay: window.__stay === true, gone: window.app.serverGone(),
            inert: document.getElementById('app').inert,
            status: document.getElementById('status-message').textContent,
            toast: (document.getElementById('app-toast-host') || {}).textContent || '' })""")
        assert state['stay'] and not state['gone'] and not state['inert'], state
        assert state['status'] == 'Connected'
        assert LOST_TEXT not in state['toast']
        # its history is there (the late save took its own step), and the
        # page works: the menu opens, an edit is saved, an undo goes back
        assert _history(page) == [before[0] + 1, before[1] + 1]
        page.click('#menu-bar .menu-item[data-menu="file"]')
        assert page.evaluate("getComputedStyle(document.getElementById('menu-file')).display") == 'block'
        _rename(page, 'After')
        _until(other, lambda: _names(other), ['After', 'Meanwhile'])
        page.evaluate("() => window.app.undo()")
        _until(page, lambda: _server_names(quick)[0], 'Late save')
        # and the next time the app really goes is noticed again
        quick.stop()
        page.wait_for_function(OVERLAY_UP, timeout=10000)
    finally:
        other_ctx.close()
        context.close()


def test_edits_on_their_way_when_the_socket_comes_back_are_kept(quick, pw_browser):
    """A page busy for long finds its own clicks and the socket's reconnect
    due together: one save on its way, the next waiting behind it. The
    connect's copy of the show knows neither; both land, and what another
    page changed is taken in after them."""
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    held = []
    try:
        page.route('**/api/layer/1?*', lambda route: route.continue_() if held else held.append(route))
        _rename(page, 'First')
        _rename(page, 'Second')
        page.evaluate("() => window.app.socket.io.engine.close()")
        page.wait_for_function("() => window.app.socket.connected === false", timeout=5000)
        _add_screen(quick, 'Meanwhile')
        page.wait_for_function("() => window.app.socket.connected === true", timeout=20000)
        page.wait_for_timeout(1000)
        assert len(held) == 1
        held[0].continue_()
        _until(page, lambda: _server_names(quick), ['Second', 'Meanwhile'])
        _until(page, lambda: _names(page), ['Second', 'Meanwhile'])
        _same_page_never_dimmed(page)
    finally:
        context.close()


def test_a_show_opened_meanwhile_is_never_written_over(quick, pw_browser):
    """What the page refused was an edit of the show it had; another page
    has opened another since. It is not sent, and the page says so."""
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    other_ctx, other = _open(pw_browser, quick.url)
    held = []
    try:
        page.route('**/api/server-session', lambda route: held.append(route))
        page.evaluate("() => window.app.socket.io.engine.close()")
        page.wait_for_function(OVERLAY_UP, timeout=15000)
        _rename(page, 'Old show edit')
        other.evaluate("""async () => {
            const p = await fetch('/api/project').then(r => r.json());
            p.name = 'Another show'; p.layers[0].name = 'Another wall';
            await fetch('/api/project?reason=open', {method: 'PUT',
                headers: {'Content-Type': 'application/json'}, body: JSON.stringify(p)});
        }""")
        page.unroute('**/api/server-session')
        page.wait_for_function("() => !document.getElementById('server-gone-overlay')", timeout=20000)
        _until(page, lambda: _names(page), ['Another wall'])
        page.wait_for_timeout(1000)
        assert _server_names(quick) == ['Another wall']
        assert LOST_TEXT in page.evaluate("document.getElementById('app-toast-host').textContent")
    finally:
        other_ctx.close()
        context.close()


def test_a_press_held_when_the_page_dims_still_ends(quick, pw_browser):
    """The page may carry on after the overlay, so the end of a drag begun
    before it is heard; nothing begun behind it is."""
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    held = []
    try:
        page.evaluate("""() => { window.__heard = [];
            ['mousedown', 'mouseup', 'keydown', 'keyup'].forEach(t => window.addEventListener(t, () => window.__heard.push(t))); }""")
        page.mouse.move(700, 400)
        page.mouse.down()
        page.keyboard.down('Shift')
        page.route('**/api/server-session', lambda route: held.append(route))
        page.evaluate("() => window.app.socket.io.engine.close()")
        page.wait_for_function(OVERLAY_UP, timeout=15000)
        page.mouse.up()
        page.keyboard.up('Shift')
        page.mouse.down()
        page.mouse.up()
        page.keyboard.press('Delete')
        assert page.evaluate("window.__heard") == ['mousedown', 'keydown', 'mouseup', 'keyup']
        assert _names(page) == ['One']
    finally:
        context.close()


def test_a_server_at_work_on_an_export_is_not_a_stopped_one(quick, pw_browser):
    """While the app holds an export this page asked for, no answer to the
    check proves nothing: were the app gone, the export would have failed."""
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    held, exports = [], []
    try:
        page.route('**/api/server-session', lambda route: held.append(route))
        page.route('**/api/export/pdf-from-pages', lambda route: exports.append(route))
        page.evaluate("""() => { window.__exported = null;
            fetch('/api/export/pdf-from-pages', {method: 'POST', body: '{}'})
                .then(() => { window.__exported = 'answered'; }, () => { window.__exported = 'failed'; });
            window.app.socket.io.engine.close(); }""")
        page.wait_for_timeout(10000)
        assert len(held) >= 2
        _same_page_never_dimmed(page)
        # the export ends and there is still no answer: now it counts
        exports[0].fulfill(status=200, body='{}')
        page.wait_for_function(OVERLAY_UP, timeout=8000)
        assert page.evaluate("window.__exported") == 'answered'
    finally:
        context.close()


def test_an_app_killed_while_the_page_is_busy_is_still_noticed(quick, pw_browser):
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    try:
        page.evaluate("() => window.__busyFor([5000])")
        quick.stop()
        page.wait_for_function("() => window.__busyDone >= 1", timeout=20000)
        free = time.time()
        page.wait_for_function(OVERLAY_UP, timeout=10000)
        assert time.time() - free <= 7.5
        assert _overlay(page)['text'] == GONE_TEXT
        assert page.evaluate("document.getElementById('app').inert") is True
    finally:
        context.close()


def test_an_app_started_again_while_the_page_is_busy_is_followed(quick, pw_browser):
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    try:
        page.evaluate("() => window.__busyFor([15000])")
        quick.stop()
        second = quick.start(['Two'])
        deadline = time.time() + 40
        session = None
        while time.time() < deadline and session != second:
            try:
                session = page.evaluate("() => window.app && window.app._initialLoadComplete ? window.app._serverSessionId : null")
            except Exception:
                pass    # the page is between documents
            page.wait_for_timeout(200)
        assert session == second
        assert page.evaluate("window.__stay === undefined")
        assert _names(page) == ['Two']
        assert _server_names(quick) == ['Two']
    finally:
        context.close()


def test_a_quit_dims_at_once_and_one_that_never_happened_lifts(quick, pw_browser):
    """Every page dims the moment the app says it is quitting, and waits
    for it to go. Still the same run QUIT_SETTLE_MS later: it did not."""
    quick.start(['One'])
    context, page = _open(pw_browser, quick.url)
    try:
        page.evaluate("""() => { const el = new MutationObserver(() => {
                if (!window.__dimAt && document.getElementById('server-gone-overlay')) window.__dimAt = performance.now(); });
            el.observe(document.documentElement, { childList: true, subtree: true });
            window.app.socket.on('app_quitting', () => { window.__saidAt = performance.now(); });
            fetch('/test/quitting', { method: 'POST' }); }""")
        page.wait_for_function(OVERLAY_UP, timeout=5000)
        assert page.evaluate("window.__dimAt - window.__saidAt") < 500
        page.wait_for_timeout(8000)
        assert page.evaluate(OVERLAY_UP) is True
        page.wait_for_function("() => !document.getElementById('server-gone-overlay')", timeout=20000)
        page.wait_for_function("() => window.app.socket.connected", timeout=10000)
        assert page.evaluate("window.__stay") is True
        _rename(page, 'Still here')
        _until(page, lambda: _server_names(quick), ['Still here'])
    finally:
        context.close()

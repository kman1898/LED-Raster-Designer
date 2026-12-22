"""The wall output keeps up while the designer page is hidden.

Owner, 2026-12-10, at a show: the designer was behind another window while
the crew marked modules and checked swaps from the IDM phone page, and "no
changes were happening" on the wall until the page came back in focus.

A hidden page gets no animation frames, its timers wait for the browser's
throttled wake-ups (once a second, then once a minute after a while hidden,
or never while the browser has frozen the page to save power) and a canvas's
toBlob waits for idle time it may not get. The output's frames came from a
120 ms timer, encoded by toBlob, so the wall waited with them.

Pinned here, with the designer hidden (a page whose timers run once a
minute and whose animation frames never come, the worst the browser does to
a hidden page short of freezing it): a phone's mark, its Undo, Swap mode
and a Swapped checkbox reach the native output within a few seconds, the
designer takes each in as it comes (the server, the page and its undo steps
agree, nothing waits for the page to be shown), a hidden frame is encoded
at once rather than in idle time, and while an output is open the page
holds what keeps the browser from freezing it, let go with the last output.
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))

from conftest import settled  # noqa: E402
from test_idm_field_highlight import (  # noqa: E402
    _new_page, reset_project, set_layout, served_idm, marks_of, pixel,
)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project exactly as this module found it
    (see conftest.server_project_guard)."""


# The designer hidden, as the browser treats a hidden page at its worst
# short of freezing it: document.hidden, no animation frames until it is
# shown, and every timer set meanwhile held for a minute (intensive
# throttling's one wake-up a minute).
HIDE_SCRIPT = """(() => {
    let hidden = false;
    let held = [];
    const realTimeout = window.setTimeout.bind(window);
    const realInterval = window.setInterval.bind(window);
    const realFrame = window.requestAnimationFrame.bind(window);
    Object.defineProperty(Document.prototype, 'visibilityState',
        {configurable: true, get() { return hidden ? 'hidden' : 'visible'; }});
    Object.defineProperty(Document.prototype, 'hidden', {configurable: true, get() { return hidden; }});
    window.setTimeout = function (fn, ms, ...rest) {
        return realTimeout(fn, hidden ? Math.max(Number(ms) || 0, 60000) : ms, ...rest);
    };
    window.setInterval = function (fn, ms, ...rest) {
        return realInterval(fn, hidden ? Math.max(Number(ms) || 0, 60000) : ms, ...rest);
    };
    window.requestAnimationFrame = function (cb) {
        if (hidden) { held.push(cb); return 0; }
        return realFrame(cb);
    };
    window.__lrdHide = (on) => {
        hidden = !!on;
        document.dispatchEvent(new Event('visibilitychange'));
        if (!hidden) { const q = held; held = []; q.forEach(cb => realFrame(cb)); }
    };
})();"""


class _FakeNativeHost:
    """The launcher's native output host (output_native.NativeOutputHost)
    without its windows: the test opens the output's address itself."""

    def __init__(self):
        self.opened = []
        self._open = set()
        self.on_closed = None
        self._displays = [
            {'index': 0, 'name': 'Built-in Display', 'x': 0, 'y': 0, 'width': 1512, 'height': 982,
             'scale': 2.0, 'main': True},
            {'index': 1, 'name': 'LED Processor', 'x': 1512, 'y': 0, 'width': 1920, 'height': 1080,
             'scale': 1.0, 'main': False},
        ]

    def displays(self):
        return self._displays

    def open(self, output_id, display, path, title):
        self.opened.append({'id': output_id, 'display': display, 'path': path})
        self._open.add(output_id)
        return self._displays[display]

    def close(self, output_id):
        self._open.discard(output_id)
        return True

    def open_ids(self):
        return list(self._open)


@pytest.fixture
def native_host():
    import routes_output
    host = _FakeNativeHost()
    routes_output.set_native_host(host)
    yield host
    routes_output.set_native_host(None)


@pytest.fixture
def designer(e2e_server, pw_browser):
    context, pg = _new_page(pw_browser, e2e_server)
    context.add_init_script(HIDE_SCRIPT)
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function("() => window.app && window.app._initialLoadComplete === true", timeout=60000)
    pg.wait_for_function("() => window.app.socket && window.app.socket.connected", timeout=15000)
    assert pg.evaluate("typeof window.__lrdHide") == 'function'
    yield pg
    try:
        pg.evaluate("() => { window.__lrdHide(false); window.app.closeAllOutputDisplays(); }")
    except Exception:
        pass
    context.close()


def _open_native_idm(pg, host, e2e_server, pw_browser, cid):
    """The IDM Locator out to a native window: the app's window stood in for
    by a page of its own browser context (never hidden)."""
    n = len(host.opened)
    pg.evaluate("(id) => window.app.openOutputDisplay({canvasId: id, view: 'idm',"
                " screen: {native: true, index: 1, label: 'LED Processor'}})", cid)
    settled(pg, lambda: len(host.opened), lambda k: k > n, 8000)
    assert len(host.opened) > n, 'the app was never asked for the window'
    ctx = pw_browser.new_context(viewport={'width': 1920, 'height': 1080})
    out = ctx.new_page()
    out.goto(e2e_server + host.opened[-1]['path'], wait_until='domcontentloaded')
    settled(out, lambda: _frames(out), lambda k: k >= 1, 8000)
    assert _frames(out) >= 1, 'the output never got a frame'
    return ctx, out


def _frames(out):
    return out.evaluate("() => Number(document.body.dataset.frames || 0)")


def _open_phone(pw_browser, base):
    context = pw_browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True,
                                     has_touch=True, device_scale_factor=2)
    ph = context.new_page()
    ph._errors = []
    ph.on('pageerror', lambda err: ph._errors.append(str(err)))
    ph.goto(base.rstrip('/') + '/idm-phone', wait_until='domcontentloaded')
    ph.wait_for_function("() => window.idmPhone && window.idmPhone.S.connected && window.idmPhone.app.project",
                         timeout=15000)
    return context, ph


def red(px):
    return px is not None and px[0] > 200 and px[1] < 80 and px[2] < 80


def black(px):
    return px is not None and max(px) < 30


def white(px):
    return px is not None and min(px) > 200


def _on_wall(out, x, y, ok, what, timeout=3000):
    got = settled(out, lambda: pixel(out, x, y), ok, timeout)
    assert ok(got), f'{what}: the wall still shows {got} at {x},{y} after {timeout} ms with the designer hidden'
    return got


def test_phone_changes_reach_the_wall_while_the_designer_is_hidden(designer, e2e_server, pw_browser, native_host):
    pg = designer
    cid = reset_project(pg)
    set_layout(pg, 'IdmA', 2, 2)
    octx, out = _open_native_idm(pg, native_host, e2e_server, pw_browser, cid)
    pctx, ph = _open_phone(pw_browser, e2e_server)
    try:
        # the highlight onto IdmA's cabinet A1, module B2 (x 64..128, y 64..128)
        ph.tap('[data-ph-move="down"]')
        ph.tap('[data-ph-move="right"]')
        ph.tap('[data-ph-move="down"]')
        settled(pg, lambda: pg.evaluate("() => (window.app._idmHl() || {}).key"), lambda k: k == '0,0,1,1')
        # its middle and another module's: the field, white
        _on_wall(out, 96, 96, white, 'the field before anything')
        _on_wall(out, 288, 160, white, 'the field before anything')
        h0 = pg.evaluate("() => window.app.historyIndex")

        pg.evaluate("() => window.__lrdHide(true)")
        assert pg.evaluate("document.visibilityState") == 'hidden'
        hidden_toblob = pg.evaluate("""() => {
            window.__toBlobs = 0;
            const real = HTMLCanvasElement.prototype.toBlob;
            HTMLCanvasElement.prototype.toBlob = function (...a) { window.__toBlobs += 1; return real.apply(this, a); };
            return true;
        }""")
        assert hidden_toblob

        # Mark: on the wall within a few seconds
        ph.tap('#ph-mark')
        _on_wall(out, 96, 96, red, 'a mark from the phone')
        # the phone's Undo takes it off the wall
        ph.tap('#ph-undo')
        _on_wall(out, 96, 96, white, "the phone's Undo")
        # marked again, then Swap mode: the wall black but for it
        ph.tap('#ph-mark')
        _on_wall(out, 96, 96, red, 'a mark from the phone')
        ph.tap('#ph-swap-open')
        ph.wait_for_selector('#ph-swap-sheet', state='visible')
        ph.tap('#ph-swap-options')
        ph.tap('[data-ph-swap="on"]')
        _on_wall(out, 288, 160, black, 'Swap mode on')
        assert not black(pixel(out, 96, 96))
        # Swapped: the module goes dark with the rest
        ph.tap('#ph-list .ph-row[data-ph-key="0,0,1,1"] input')
        _on_wall(out, 96, 96, black, 'a Swapped checkbox')
        # Swap mode off: the field again, the swapped module unmarked
        ph.tap('[data-ph-swap="off"]')
        _on_wall(out, 288, 160, white, 'Swap mode off')
        _on_wall(out, 96, 96, white, 'Swap mode off')

        # every frame went out without waiting for idle time
        assert pg.evaluate("window.__toBlobs") == 0
        # the designer took each change in while hidden: the server's show
        # and the page's agree, each one an undo step of its own
        served = served_idm(pg, 'IdmA')
        assert served['marks'] == {} and '0,0,1,1' in (served.get('swapped') or {}), served
        assert settled(pg, lambda: marks_of(pg, 'IdmA'), lambda m: m == {}) == {}
        assert pg.evaluate("() => Object.keys((window.app.project.layers.find(l => l.name === 'IdmA').idm"
                           " || {}).swapped || {})") == ['0,0,1,1']
        assert pg.evaluate("() => !!(window.app.project.idmSwap && !window.app.project.idmSwap.on)")
        # other devices' changes one after another are one undo step here
        # (app-core _recordForeignStep), and it already holds the last of them
        tip = pg.evaluate("""() => {
            const h = window.app.history[window.app.historyIndex];
            const l = h.project.layers.find(x => x.name === 'IdmA');
            return {index: window.app.historyIndex, swapped: Object.keys((l.idm || {}).swapped || {}),
                    marks: Object.keys((l.idm || {}).marks || {}), swapOn: !!(h.project.idmSwap || {}).on};
        }""")
        assert tip == {'index': h0 + 1, 'swapped': ['0,0,1,1'], 'marks': [], 'swapOn': False}, tip
        assert pg.evaluate("document.visibilityState") == 'hidden'

        # shown again: nothing changes, nothing was waiting
        before = _frames(out)
        pg.evaluate("() => window.__lrdHide(false)")
        pg.wait_for_timeout(600)
        _on_wall(out, 96, 96, white, 'after the designer is shown')
        assert _frames(out) - before <= 2
        assert not ph._errors and not pg._errors, (ph._errors, pg._errors)
    finally:
        pctx.close()
        octx.close()


def test_an_open_output_keeps_the_designer_from_being_frozen(designer, e2e_server, pw_browser, native_host):
    """While an output is open the designer holds a data channel to itself
    (the browser does not freeze a page with a live one, and runs its timers
    on time); the last output closing lets it go. Shown again, or woken
    from a freeze, the outputs are brought up to date at once."""
    pg = designer
    cid = reset_project(pg)
    assert pg.evaluate("() => window.app._outputDisplayAwake || null") is None
    octx, out = _open_native_idm(pg, native_host, e2e_server, pw_browser, cid)
    try:
        assert pg.evaluate("() => !!(window.app._outputDisplayAwake && window.app._outputDisplayAwake.a)")
        # a page woken from a freeze sends a fresh frame whatever changed
        before = _frames(out)
        pg.evaluate("() => document.dispatchEvent(new Event('resume'))")
        settled(out, lambda: _frames(out), lambda k: k > before, 3000)
        assert _frames(out) > before
        pg.evaluate("() => window.app.closeAllOutputDisplays()")
        assert pg.evaluate("() => window.app._outputDisplayAwake || null") is None
    finally:
        octx.close()

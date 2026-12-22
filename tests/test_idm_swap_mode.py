"""The IDM Locator's Swap mode (owner, 2026-11-24; app-idm-locator.js,
canvas-idm.js, idm-phone.js, idm-core.js, routes_project.py).

What this file pins:

* The server: project.idmSwap = {on, color} held to its shape
  (app.sanitize_idm_swap) on its own route and in both project funnels;
  the route stores it, tells every page (`idm_swap_updated`, with the
  sender's origin) and ends a pristine project (it is an edit); a show
  without the key opens with it off. The Black field color is gone: a
  show saved with it opens on the default field, on the server and in the
  browser, and no Black swatch is left on the tab or the phone.
* The wall: switched on from the computer, every screen goes pure black
  and the modules still to swap (marked, not checked Swapped) are filled
  solid in one color, white by default, an X mark too. Nothing else
  draws: no field, borders, Module IDs or highlight, on the wall output or
  in the view (where only a faint line round each screen shows). The
  color picked on its swatch applies; a check turns that module black and
  an uncheck lights it again. The arrow keys, the pad's arrows and a click
  move and mark nothing and say why. It stays on through a reload, the
  tag at the top of the panel says so, and switching it and changing its
  color are undo steps (undo and redo, on the server too).
* Whole wall and the quick colors (owner, 2026-11-30): White, Red,
  Green and Blue beside the custom swatch, on the computer and the phone,
  set idmSwap.color; Whole wall (idmSwap.whole, kept only while true)
  lights every module of every screen in it, is an undo step, and the
  log says so. The phone's swap list has its own Undo and Redo.
* Whole wall on its own (owner, 2026-12-02): with Swap mode off it still
  lights every module solid in the color with nothing else drawn, the
  quick colors apply, the tag reads "Whole wall is on" on the computer
  and the phone, Mark and the arrows do nothing and say so (the phone's
  buttons stay live, never grayed), and switching it off brings back the
  wall exactly as it was, marks and highlight included. Neither switch
  ever moves the other, and the phone and the computer agree.
* The swap list's order (owner, 2026-11-30): column by column from stage
  right, down each column (up it with Rows from Bottom), each cabinet's
  modules the same way; Front or Back never changes it.
* Clear list (owner, 2026-11-30): on the computer and the phone it asks
  first with how many of each, empties both lists on every free screen as
  one undo step (Undo and Redo, the phone's list page too), keeps a locked
  screen's rows and says so, and shows only while the list has a row.
* Clear all marks in the phone's Menu (owner, 2026-11-30): the same clear
  in the computer's words ("Clear all 3 marks and 1 swapped module on 2
  screens?"), last in the Menu, only while a screen has something to
  clear; Cancel changes nothing, Clear closes the Menu, the computer sees
  it, the phone's Undo brings it back and Redo clears again, and a locked
  screen keeps its marks and the confirm says so.
* The phone: its swap list's options have the same switch and the colors
  under it; the
  computer and the phone follow each other live; closing the swap list
  leaves it on; while it is on a tag on the main screen says so (a tap
  opens the options at its switch) and the arrows and Mark wait; a check there darkens
  the module on the wall; its change is one undo step on the computer and
  its own Undo takes it back.
* The log: the view's render_view line and the output's output_frame line
  say Swap mode is on, its color and how many modules it lit.

Run locally:
    python -m pytest tests/test_idm_swap_mode.py -n 4 --dist loadfile --browser chromium
"""
import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'src'))
sys.path.insert(0, HERE)

from conftest import settled, replaces_show, open_app  # noqa: E402

import app as app_module  # noqa: E402
from app import app as flask_app, socketio  # noqa: E402


# ── 1. The server (no browser) ────────────────────────────────────────────

def test_the_swap_sanitizer_holds_on_and_color():
    s = app_module.sanitize_idm_swap
    assert s({'on': True, 'color': '#FF0000'}) == {'on': True, 'color': '#ff0000'}
    # only a real true turns it on; a color that is not one is white
    assert s({'on': 'yes', 'color': 'red'}) == {'on': False, 'color': '#ffffff'}
    assert s({}) == app_module.IDM_SWAP_DEFAULT == {'on': False, 'color': '#ffffff'}
    assert s({'on': True, 'color': 'abc', 'stray': 1}) == {'on': True, 'color': '#aabbcc'}
    assert s(None) is None and s('on') is None and s([True]) is None
    clean = s({'on': True, 'color': '#00ff00'})
    assert s(clean) == clean   # idempotent


def test_the_swap_sanitizer_keeps_whole_wall_only_when_it_is_true():
    """Whole wall (owner, 2026-11-30) is kept only as a real true, so a show
    from before it, or with it off, keeps the {on, color} it had."""
    s = app_module.sanitize_idm_swap
    on = s({'on': True, 'color': '#F00', 'whole': True})
    assert on == {'on': True, 'color': '#ff0000', 'whole': True}
    assert s(on) == on   # idempotent
    # set while Swap mode is off: kept, so it is there when Swap mode comes on
    assert s({'on': False, 'whole': True}) == {'on': False, 'color': '#ffffff', 'whole': True}
    for junk in (False, 'yes', 1, None, [True], {'on': True}):
        assert s({'on': True, 'color': '#00ff00', 'whole': junk}) == {'on': True, 'color': '#00ff00'}, junk


def test_the_swap_route_and_the_funnels_carry_whole_wall(client):
    app_module.current_project.pop('idmSwap', None)
    sock = socketio.test_client(flask_app, flask_test_client=client)
    try:
        sock.get_received()
        resp = client.put('/api/project/idm-swap', json={'swap': {'on': True, 'color': '#0000FF', 'whole': True},
                                                          'origin': 'tab1'})
        want = {'on': True, 'color': '#0000ff', 'whole': True}
        assert resp.get_json() == {'idmSwap': want}
        assert app_module.current_project['idmSwap'] == want
        got = [r for r in sock.get_received() if r['name'] == 'idm_swap_updated']
        assert got and got[0]['args'][0] == {'swap': want, 'origin': 'tab1'}, got
        # off again: the key goes
        resp = client.put('/api/project/idm-swap', json={'swap': {'on': True, 'color': '#0000ff', 'whole': False}})
        assert resp.get_json() == {'idmSwap': {'on': True, 'color': '#0000ff'}}
        project = client.get('/api/project').get_json()
        project['idmSwap'] = {'on': True, 'color': '#0f0', 'whole': True}
        assert client.put('/api/project', json=project).get_json()['idmSwap'] == {
            'on': True, 'color': '#00ff00', 'whole': True}
        project['idmSwap'] = {'on': True, 'color': '#0f0', 'whole': 'yes'}
        assert client.post('/api/project', json=project).status_code == 200
        assert app_module.current_project['idmSwap'] == {'on': True, 'color': '#00ff00'}
    finally:
        sock.disconnect()
        app_module.current_project.pop('idmSwap', None)


def test_the_swap_route_stores_broadcasts_and_is_an_edit(client):
    app_module.current_project.pop('idmSwap', None)
    app_module.current_project['is_pristine'] = True
    sock = socketio.test_client(flask_app, flask_test_client=client)
    try:
        sock.get_received()
        resp = client.put('/api/project/idm-swap', json={'swap': {'on': True, 'color': '#00FF00'}, 'origin': 'tab1'})
        assert resp.status_code == 200
        assert resp.get_json() == {'idmSwap': {'on': True, 'color': '#00ff00'}}
        assert app_module.current_project['idmSwap'] == {'on': True, 'color': '#00ff00'}
        # an edit: the pristine startup project is pristine no more
        assert app_module.current_project['is_pristine'] is False
        got = [r for r in sock.get_received() if r['name'] == 'idm_swap_updated']
        assert got and got[0]['args'][0] == {'swap': {'on': True, 'color': '#00ff00'}, 'origin': 'tab1'}, got
        # junk is refused and the stored one kept
        assert client.put('/api/project/idm-swap', json={'swap': 'on'}).status_code == 400
        assert client.put('/api/project/idm-swap', json=[1]).status_code == 400
        assert app_module.current_project['idmSwap'] == {'on': True, 'color': '#00ff00'}
    finally:
        sock.disconnect()
        app_module.current_project.pop('idmSwap', None)


def test_the_funnels_hold_swap_mode_and_an_old_show_opens_with_it_off(client):
    project = client.get('/api/project').get_json()
    project['idmSwap'] = {'on': 1, 'color': '#F0F'}
    restored = client.put('/api/project', json=project).get_json()
    assert restored['idmSwap'] == {'on': False, 'color': '#ff00ff'}
    project['idmSwap'] = 'on'
    restored = client.put('/api/project', json=project).get_json()
    assert 'idmSwap' not in restored
    # the save funnel too
    project['idmSwap'] = {'on': True, 'color': '#123'}
    assert client.post('/api/project', json=project).status_code == 200
    assert app_module.current_project['idmSwap'] == {'on': True, 'color': '#112233'}
    # a show from before it: no key, and none added
    del project['idmSwap']
    restored = client.put('/api/project', json=project).get_json()
    assert 'idmSwap' not in restored
    assert app_module.normalize_idm_swap(restored) is False


def test_a_show_saved_with_the_black_field_opens_on_the_default(client):
    """Owner, 2026-11-24: the Black field color was held only for what Swap
    mode does; it is gone, and a show that had it opens on white."""
    s = app_module.sanitize_idm_field
    assert s({'color': '#000000', 'border': 'lines'})['color'] == '#ffffff'
    assert s({'color': '#000', 'border': 'lines'})['color'] == '#ffffff'
    # a dark color of the crew's own is kept as it is
    assert s({'color': '#0a0a0a'})['color'] == '#0a0a0a'
    project = client.get('/api/project').get_json()
    project['idmField'] = {'color': '#000000', 'border': 'ticks', 'moduleIds': True}
    restored = client.put('/api/project', json=project).get_json()
    assert restored['idmField'] == {'color': '#ffffff', 'border': 'ticks', 'moduleIds': True}
    # the field's own route too
    got = client.put('/api/project/idm-field', json={'field': {'color': '#000000', 'border': 'none'}}).get_json()
    assert got['idmField']['color'] == '#ffffff'


def test_the_front_tooltip_says_rows_follow_rows_from():
    """1.7.0 QA: the Front button said rows count from the top left, even
    on a screen set to Rows from Bottom."""
    with open(os.path.join(ROOT, 'src', 'templates', 'index.html'), encoding='utf-8') as fh:
        html = fh.read()
    tip = re.search(r'data-idm-side="front"[^>]*data-tooltip="([^"]*)"', html).group(1)
    assert 'counted from the top left' not in tip, tip
    assert 'counted from the left' in tip and 'Rows from' in tip, tip


def test_no_black_swatch_is_left_on_the_tab_or_the_phone():
    for name in ('index.html', 'idm_phone.html'):
        with open(os.path.join(ROOT, 'src', 'templates', name), encoding='utf-8') as fh:
            html = fh.read()
        assert 'data-idm-field="#000000"' not in html and 'data-ph-field="#000000"' not in html, name
        assert 'aria-label="Black"' not in html, name
    with open(os.path.join(ROOT, 'src', 'static', 'js', 'idm-pad.js'), encoding='utf-8') as fh:
        pad = fh.read()
    assert "FIELD_CYCLE = ['#ffffff', '#ff0000', '#00ff00', '#0000ff'];" in pad


def test_no_displayed_swap_mode_text_has_a_dash():
    """Plain words: no em or en dash in anything Swap mode shows."""
    files = [('src', 'templates', 'index.html'), ('src', 'templates', 'idm_phone.html'),
             ('src', 'static', 'js', 'app-idm-locator.js'), ('src', 'static', 'js', 'idm-phone.js')]
    for parts in files:
        with open(os.path.join(ROOT, *parts), encoding='utf-8') as fh:
            for line in fh:
                if 'Swap mode' in line and ("'" in line or '"' in line or '>' in line):
                    assert '—' not in line and '–' not in line, (parts[-1], line)


# ── 2. In the browser ─────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_idm_field_highlight import (  # noqa: E402
    _new_page, reset_project, set_layout, served_idm, served_field, marks_of, hl, open_output, pixel,
    wait_pixel, point, open_tab,
)
from test_idm_phone import (  # noqa: E402
    open_phone, open_swap, close_swap, open_options, next_tap, history_index, put_marks, tab_rows, phone_rows, swapped_phone,
    open_menu, close_menu, toast_clear_of,
)


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project exactly as this module found it
    (see conftest.server_project_guard)."""


# Every client log line the page sends, from now on (sendBeacon spied).
LOG_SPY_JS = """() => {
    window.__swLogs = [];
    if (window.__swLogReal) return;
    const real = navigator.sendBeacon.bind(navigator);
    window.__swLogReal = real;
    navigator.sendBeacon = (url, blob) => {
        try {
            blob.text().then(t => {
                try { const p = JSON.parse(t); window.__swLogs.push({action: p.action, details: p.details}); }
                catch (_) { /* not JSON */ }
            });
        } catch (_) { /* not a blob */ }
        return real(url, blob);
    };
}"""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = _new_page(pw_browser, e2e_server)
    pg.route('**/api/native-dialog/**', lambda route: route.fulfill(
        status=200, content_type='application/json', body='{"ok": false, "cancelled": true}'))
    yield pg
    context.close()


def logs(pg, action):
    return pg.evaluate("(a) => (window.__swLogs || []).filter(e => e.action === a).map(e => e.details)", action)


def served_swap(pg):
    return pg.evaluate("async () => (await (await fetch('/api/project')).json()).idmSwap || null")


def swap_of(pg):
    return pg.evaluate("() => window.app._idmSwapNow()")


# IdmA (3 x 2 cabinets of 128, 2 x 2 modules of 64) carries three marks:
#   0,0,0,0  an X       x 0..64,    y 0..64
#   1,0,1,1  a red fill x 192..256, y 64..128
#   2,1,0,0  a red fill x 256..320, y 128..192
MARKS = {'0,0,0,0': {'style': 'x', 'color': '#00ffff'},
         '1,0,1,1': {'style': 'color', 'color': '#ff1a1a'},
         '2,1,0,0': {'style': 'color', 'color': '#ff1a1a'}}
LIT = [(10, 50), (32, 32), (224, 96), (200, 70), (288, 160)]
DARK = [(96, 32), (32, 96), (160, 32), (0, 96), (127, 64), (224, 32), (352, 224), (700, 50), (500, 32)]


def fresh(pg):
    """The tab's show, with Swap mode gone from the server first."""
    pg.evaluate(replaces_show("""async () => {
        const p = await (await fetch('/api/project')).json();
        delete p.idmSwap;
        await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(p)});
    }"""))
    cid = reset_project(pg)
    set_layout(pg, 'IdmA', 2, 2)
    pg.evaluate("""(marks) => {
        const app = window.app, l = app.project.layers.find(x => x.name === 'IdmA');
        l.idm = {modulesX: 2, modulesY: 2, marks: JSON.parse(JSON.stringify(marks))};
        app.updateLayers([l], true, 'Mark Modules');
        window.canvasRenderer.render();
    }""", MARKS)
    settled(pg, lambda: served_idm(pg, 'IdmA'), lambda v: v and len(v['marks']) == 3)
    return cid


def region_max(out, x, y, w, h):
    """The brightest channel in a rectangle of the output."""
    return out.evaluate("""([x, y, w, h]) => {
        const d = document.getElementById('output-canvas').getContext('2d').getImageData(x, y, w, h).data;
        let m = 0;
        for (let i = 0; i < d.length; i += 4) m = Math.max(m, d[i], d[i + 1], d[i + 2]);
        return m;
    }""", [x, y, w, h])


# A pixel of the designer's own view at a workspace point (one canvas at 0, 0).
VIEW_PX_JS = """([x, y]) => {
    const r = window.canvasRenderer;
    const X = Math.round(Math.round(r.panX) + x * r.zoom), Y = Math.round(Math.round(r.panY) + y * r.zoom);
    return Array.from(r.ctx.getImageData(X, Y, 1, 1).data.slice(0, 3));
}"""


def view_px(pg, x, y):
    return pg.evaluate(VIEW_PX_JS, [x, y])


def wall_is(out, colour):
    for x, y in LIT:
        wait_pixel(out, x, y, colour, tol=0)
    for x, y in DARK:
        wait_pixel(out, x, y, (0, 0, 0), tol=0)


def set_swap_colour(pg, colour):
    """The swatch beside the switch, as the app's color picker writes it."""
    pg.evaluate("""(c) => { const el = document.getElementById('idm-swap-color');
        el.value = c; el.dispatchEvent(new Event('input', {bubbles: true}));
        el.dispatchEvent(new Event('change', {bubbles: true})); }""", colour)


def test_swap_mode_lights_only_the_modules_still_to_swap(page):
    cid = fresh(page)
    page.evaluate(LOG_SPY_JS)
    # Module IDs on and a highlight on an unmarked module: both go in Swap mode
    page.evaluate("() => window.app._idmSetField({moduleIds: true})")
    page.evaluate("""() => { const l = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(l.id, '0,0,1,0'); }""")
    out = open_output(page, cid)
    try:
        # before: the field, the highlight and the labels on the wall
        assert region_max(out, 64, 0, 64, 64) > 200
        assert not page.is_visible('#idm-swap-tag')
        h0 = history_index(page)
        page.click('#idm-swap-mode')
        assert page.get_attribute('#idm-swap-mode', 'aria-pressed') == 'true'
        assert settled(page, lambda: served_swap(page), lambda v: v and v['on']) == {'on': True, 'color': '#ffffff'}
        # one undo step
        assert history_index(page) == h0 + 1
        assert page.evaluate("() => window.app.history[window.app.historyIndex].action") == 'Swap Mode On'
        # the wall: pure black but for the open marks, solid white (the X too)
        wall_is(out, (255, 255, 255))
        # nothing else: the highlighted, labeled module and a whole cabinet
        # with no mark are pure black, edges and all
        assert region_max(out, 64, 0, 64, 64) == 0
        assert region_max(out, 128, 0, 128, 64) == 0
        assert region_max(out, 600, 0, 320, 320) == 0
        # the lit module is lit to its edges, solid
        assert out.evaluate("""() => {
            const d = document.getElementById('output-canvas').getContext('2d').getImageData(192, 64, 64, 64).data;
            for (let i = 0; i < d.length; i += 4) if (d[i] !== 255 || d[i + 1] !== 255 || d[i + 2] !== 255) return false;
            return true;
        }""")
        # the view draws the same: black, the open marks lit, no highlight
        assert view_px(page, 224, 96) == [255, 255, 255]
        assert view_px(page, 96, 32) == [0, 0, 0]
        assert view_px(page, 32, 96) == [0, 0, 0]
        assert page.evaluate("() => window.canvasRenderer.renderIdmHighlight()") is None
        # the tag at the top of the panel says so; a click goes to the switch
        assert page.is_visible('#idm-swap-tag') and page.inner_text('#idm-swap-tag') == 'Swap mode is on'
        page.click('#idm-swap-tag')
        assert settled(page, lambda: page.evaluate("() => document.activeElement && document.activeElement.id"),
                       lambda v: v == 'idm-swap-mode') == 'idm-swap-mode'
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        # the log says what was drawn: Swap mode, its color, three lit
        view = settled(page, lambda: [d for d in logs(page, 'render_view')
                                      if d.get('view') == 'idm' and d['counts'].get('swapMode') == 'on'],
                       lambda v: len(v) >= 1, 6000)
        assert view and view[-1]['counts']['lit'] == 3 and view[-1]['counts']['swapColor'] == '#ffffff', view
        assert 'Swap mode on, 3 lit in #ffffff' in view[-1]['_msg'], view[-1]
        frame = settled(page, lambda: [d for d in logs(page, 'output_frame') if d.get('swapMode') == 'on'],
                        lambda v: len(v) >= 1, 6000)
        assert frame and frame[-1]['lit'] == 3 and frame[-1]['swapColor'] == '#ffffff', frame
        # the color: picked on the swatch, one undo step, the wall follows
        h1 = history_index(page)
        set_swap_colour(page, '#00ff00')
        wall_is(out, (0, 255, 0))
        assert settled(page, lambda: served_swap(page), lambda v: v and v['color'] == '#00ff00')['on'] is True
        assert settled(page, lambda: history_index(page), lambda v: v == h1 + 1) == h1 + 1
        assert page.evaluate("() => window.app.history[window.app.historyIndex].action") == 'Swap Mode Color'
        # a check: that module goes black; an uncheck lights it again
        page.click('#idm-list .idm-row[data-idm-key="1,0,1,1"] input[data-idm-swap]')
        wait_pixel(out, 224, 96, (0, 0, 0), tol=0)
        wait_pixel(out, 288, 160, (0, 255, 0), tol=0)
        assert '1,0,1,1' not in marks_of(page, 'IdmA')
        assert view_px(page, 224, 96) == [0, 0, 0]
        page.click('#idm-swapped-list .idm-row[data-idm-key="1,0,1,1"] input[data-idm-swap]')
        wait_pixel(out, 224, 96, (0, 255, 0), tol=0)
        assert '1,0,1,1' in marks_of(page, 'IdmA')
        # ... and once more, the next check goes dark too
        page.click('#idm-list .idm-row[data-idm-key="2,1,0,0"] input[data-idm-swap]')
        wait_pixel(out, 288, 160, (0, 0, 0), tol=0)
        wait_pixel(out, 224, 96, (0, 255, 0), tol=0)
        assert not page._errors, page._errors
    finally:
        out.close()


def test_the_arrows_a_click_and_the_pad_change_nothing_in_swap_mode(page):
    cid = fresh(page)
    page.evaluate("""() => { const l = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(l.id, '0,0,1,0'); }""")
    page.click('#idm-swap-mode')
    settled(page, lambda: served_swap(page), lambda v: v and v['on'])
    out = open_output(page, cid)
    try:
        wall_is(out, (255, 255, 255))
        page.evaluate("() => { document.activeElement && document.activeElement.blur();"
                      " const t = document.getElementById('app-toast-host'); if (t) t.innerHTML = ''; }")
        marks = marks_of(page, 'IdmA')
        h0 = history_index(page)
        # the arrow keys, held and tapped, Shift too
        page.mouse.move(5, 5)
        for key in ('ArrowRight', 'ArrowDown', 'Shift+ArrowLeft'):
            page.keyboard.press(key)
        page.keyboard.down('ArrowRight')
        page.wait_for_timeout(600)
        page.keyboard.up('ArrowRight')
        assert hl(page) == ['IdmA', '0,0,1,0']
        said = 'Swap mode is on. Turn it off to move the highlight or mark modules.'
        assert said in settled(page, lambda: page.inner_text('#app-toast-host'), lambda t: said in t, 3000)
        # the pad's arrows, Mark and a press of Space mark or move nothing
        page.click('[data-idm-step="down"]')
        page.click('#idm-pad-mark')
        page.keyboard.press('Space')
        # a click on an unmarked module, and a hover, neither marks nor moves
        pt = point(page, 'IdmA', 1, 0, 0, 0)
        page.mouse.move(pt['x'], pt['y'])
        page.mouse.click(pt['x'], pt['y'])
        page.wait_for_timeout(300)
        assert hl(page) == ['IdmA', '0,0,1,0']
        assert marks_of(page, 'IdmA') == marks
        assert history_index(page) == h0
        # a row of the swap list keeps the highlight where it is too
        page.click('#idm-list .idm-row[data-idm-key="2,1,0,0"] .idm-row-go')
        page.wait_for_timeout(200)
        assert hl(page) == ['IdmA', '0,0,1,0']
        # the wall is as it was: nothing moved on it
        wall_is(out, (255, 255, 255))
        assert region_max(out, 64, 0, 64, 64) == 0
        assert page.evaluate("() => window.app._idmPointerFor('')") is None
        # off again: the highlight is back where it was, and the arrows move it
        page.click('#idm-swap-mode')
        settled(page, lambda: served_swap(page), lambda v: v and not v['on'])
        assert not page.is_visible('#idm-swap-tag')
        assert settled(out, lambda: region_max(out, 64, 0, 64, 64), lambda v: v > 200) > 200
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        page.mouse.move(5, 5)
        page.keyboard.press('ArrowRight')
        assert settled(page, lambda: hl(page), lambda v: v == ['IdmA', '1,0,0,0']) == ['IdmA', '1,0,0,0']
        assert not page._errors, page._errors
    finally:
        out.close()


def test_swap_mode_is_undone_and_redone_and_survives_a_reload(page):
    cid = fresh(page)
    h0 = history_index(page)
    page.click('#idm-swap-mode')
    settled(page, lambda: served_swap(page), lambda v: v and v['on'])
    set_swap_colour(page, '#ff0000')
    settled(page, lambda: served_swap(page), lambda v: v and v['color'] == '#ff0000')
    settled(page, lambda: history_index(page), lambda v: v == h0 + 2)
    out = open_output(page, cid)
    try:
        wall_is(out, (255, 0, 0))
        # undo the color: white again, on the server too
        page.evaluate("() => window.app.undo()")
        assert swap_of(page) == {'on': True, 'color': '#ffffff'}
        assert settled(page, lambda: served_swap(page), lambda v: v and v['color'] == '#ffffff')['on'] is True
        wall_is(out, (255, 255, 255))
        # undo the switch: the field and the marks are back
        page.evaluate("() => window.app.undo()")
        assert swap_of(page)['on'] is False
        assert settled(page, lambda: served_swap(page), lambda v: not v or not v['on']) in (None, {'on': False, 'color': '#ffffff'})
        wait_pixel(out, 96, 32, (217, 217, 217))
        wait_pixel(out, 224, 96, (255, 26, 26))
        assert page.get_attribute('#idm-swap-mode', 'aria-pressed') == 'false'
        assert not page.is_visible('#idm-swap-tag')
        # redo both
        page.evaluate("() => window.app.redo()")
        settled(page, lambda: served_swap(page), lambda v: v and v['on'])
        wall_is(out, (255, 255, 255))
        assert page.is_visible('#idm-swap-tag')
        page.evaluate("() => window.app.redo()")
        settled(page, lambda: served_swap(page), lambda v: v and v['color'] == '#ff0000')
        wall_is(out, (255, 0, 0))
    finally:
        out.close()
    # a reload keeps it on, in its color, with the tag
    open_app(page)
    open_tab(page)
    assert swap_of(page) == {'on': True, 'color': '#ff0000'}
    assert page.is_visible('#idm-swap-tag')
    assert page.get_attribute('#idm-swap-mode', 'aria-pressed') == 'true'
    assert page.input_value('#idm-swap-color') == '#ff0000'
    assert view_px(page, 224, 96) == [255, 0, 0]
    assert view_px(page, 96, 32) == [0, 0, 0]
    # another tab of the app and back: still on
    page.click('.view-tab[data-mode="pixel-map"]')
    page.wait_for_timeout(200)
    open_tab(page)
    assert page.is_visible('#idm-swap-tag')
    page.click('#idm-swap-mode')
    settled(page, lambda: served_swap(page), lambda v: v and not v['on'])
    assert not page._errors, page._errors


def test_an_old_show_with_the_black_field_opens_on_the_default(page):
    cid = fresh(page)
    page.evaluate(replaces_show("""async () => {
        const p = await (await fetch('/api/project')).json();
        p.idmField = {color: '#000000', border: 'lines', moduleIds: false};
        await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(p)});
        window.app.loadProject();
    }"""))
    settled(page, lambda: page.evaluate("() => (window.app.project.idmField || {}).border"), lambda v: v == 'lines')
    assert served_field(page)['color'] == '#ffffff'
    assert page.evaluate("() => window.app._idmFieldNow().color") == '#ffffff'
    assert page.evaluate("() => window.canvasRenderer.idmFieldSpec().color") == '#ffffff'
    # a copy still holding black (a page that never reloaded) draws white too
    page.evaluate("() => { window.app.project.idmField = {color: '#000000', border: 'lines'}; window.canvasRenderer.render(); }")
    assert page.evaluate("() => window.canvasRenderer.idmFieldSpec().color") == '#ffffff'
    page.evaluate("() => window.app._idmSyncField(true)")
    assert page.get_attribute('[data-idm-field="#ffffff"]', 'aria-pressed') == 'true'
    assert page.locator('[data-idm-field="#000000"]').count() == 0
    out = open_output(page, cid)
    try:
        wait_pixel(out, 96, 96, (255, 255, 255))
    finally:
        out.close()
    page.evaluate("() => window.app._idmSetField({color: '#ffffff', border: 'shade'})")
    assert not page._errors, page._errors


def test_the_phone_and_the_computer_follow_each_other(page, e2e_server, pw_browser):
    cid = fresh(page)
    out = open_output(page, cid)
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        # off: no tag on the phone, its arrows free
        assert not ph.is_visible('#ph-swap-tag')
        assert ph.is_enabled('[data-ph-move="up"]')
        # the computer turns it on: the phone's tag shows and its arrows wait
        page.click('#idm-swap-mode')
        settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: v)
        assert 'Swap mode is on' in ph.inner_text('#ph-swap-tag')
        assert ph.is_disabled('[data-ph-move="up"]') and ph.is_disabled('#ph-mark')
        hl0 = hl(page)
        ph.evaluate("() => window.idmPhone.jobs.move('right', false)")
        assert 'Swap mode is on' in ph.inner_text('#ph-toast')
        assert hl(page) == hl0
        # the tag opens the swap list's options, where the switch reads On
        ph.tap('#ph-swap-tag')
        ph.wait_for_selector('#ph-swap-sheet', state='visible')
        assert ph.get_attribute('[data-ph-swap="on"]', 'aria-pressed') == 'true'
        # the phone turns it off: the computer, the server and the wall follow,
        # and it is one undo step on the computer
        h0 = history_index(page)
        next_tap(ph)
        ph.tap('[data-ph-swap="off"]')
        assert settled(page, lambda: swap_of(page)['on'], lambda v: v is False) is False
        assert settled(page, lambda: history_index(page), lambda v: v == h0 + 1) == h0 + 1
        assert page.get_attribute('#idm-swap-mode', 'aria-pressed') == 'false'
        wait_pixel(out, 96, 32, (217, 217, 217))
        # and on again from the phone
        ph.tap('[data-ph-swap="on"]')
        assert settled(page, lambda: swap_of(page)['on'], lambda v: v is True) is True
        wall_is(out, (255, 255, 255))
        # a color from the row under the switch: the computer's quick color
        # and the wall follow
        assert ph.is_visible('#ph-swap-colors')
        ph.tap('[data-ph-swap-color="#ff0000"]')
        assert settled(page, lambda: swap_of(page)['color'], lambda v: v == '#ff0000') == '#ff0000'
        assert settled(page, lambda: page.input_value('#idm-swap-color'), lambda v: v == '#ff0000') == '#ff0000'
        assert page.get_attribute('[data-idm-swap-color="#ff0000"]', 'aria-pressed') == 'true'
        wall_is(out, (255, 0, 0))
        assert ph.get_attribute('[data-ph-swap-color="#ff0000"]', 'aria-pressed') == 'true'
        # the phone's own Undo takes the color back
        ph.tap('#ph-swap-close')
        ph.wait_for_selector('#ph-swap-sheet', state='hidden')
        ph.tap('#ph-undo')
        assert settled(page, lambda: swap_of(page), lambda v: v['color'] == '#ffffff') == {'on': True, 'color': '#ffffff'}
        assert 'Undone: Swap Mode Color' in ph.inner_text('#ph-toast')
        wall_is(out, (255, 255, 255))
        # closing the swap list left it on; so does the phone's back gesture
        assert served_swap(page)['on'] is True and ph.is_visible('#ph-swap-tag')
        open_swap(ph)
        ph.go_back()
        ph.wait_for_selector('#ph-swap-sheet', state='hidden')
        assert served_swap(page)['on'] is True and ph.is_visible('#ph-swap-tag')
        # a check on the phone darkens that module on the wall
        open_swap(ph)
        ph.tap('#ph-list .ph-row[data-ph-key="1,0,1,1"] input')
        wait_pixel(out, 224, 96, (0, 0, 0), tol=0)
        wait_pixel(out, 288, 160, (255, 255, 255), tol=0)
        # uncheck it there: lit again
        ph.tap('#ph-swapped-list .ph-row[data-ph-key="1,0,1,1"] input')
        wait_pixel(out, 224, 96, (255, 255, 255), tol=0)
        # a row tapped moves no highlight
        ph.tap('#ph-list .ph-row[data-ph-key="2,1,0,0"] .ph-row-go')
        page.wait_for_timeout(200)
        assert hl(page) == hl0
        close_swap(ph)
        # the computer turns it off: the phone's tag goes and its arrows are back
        page.click('#idm-swap-mode')
        settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: not v)
        assert ph.is_enabled('[data-ph-move="up"]') and ph.is_enabled('#ph-mark')
        # a computer undo turns it on again, on the phone too
        page.evaluate("() => window.app.undo()")
        settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: v)
        page.evaluate("() => window.app.redo()")
        settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: not v)
        assert not ph._errors, ph._errors
        assert not page._errors, page._errors
    finally:
        ctx.close()
        out.close()


FIT_JS = """() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const doc = document.documentElement;
    const tag = document.getElementById('ph-swap-tag').getBoundingClientRect();
    const pad = Array.from(document.querySelectorAll('.ph-pad button')).map(b => b.getBoundingClientRect());
    return {scrolls: doc.scrollHeight > vh + 1 || doc.scrollWidth > vw + 1,
            tagIn: tag.top >= 0 && tag.bottom <= vh && tag.height >= 48,
            padIn: pad.every(r => r.bottom <= vh + 0.5 && r.height >= 44)};
}"""


@pytest.mark.parametrize('size', [(390, 844), (375, 667)])
def test_the_phone_tag_fits_the_main_screen(page, e2e_server, pw_browser, size):
    fresh(page)
    page.click('#idm-swap-mode')
    settled(page, lambda: served_swap(page), lambda v: v and v['on'])
    ctx, ph = open_phone(pw_browser, e2e_server, scheme='light', size=size)
    try:
        settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: v)
        # dark by default, whatever the phone's own setting
        assert ph.evaluate("() => document.documentElement.getAttribute('data-theme')") == 'dark'
        got = ph.evaluate(FIT_JS)
        assert got == {'scrolls': False, 'tagIn': True, 'padIn': True}, got
        open_swap(ph)
        # the list its room, with the options closed
        room = ph.evaluate("() => document.querySelector('#ph-swap-sheet .ph-scroll').clientHeight")
        assert room >= size[1] * 0.75 - 38, room
        open_options(ph)
        sizes = ph.evaluate("""() => ['[data-ph-swap="off"]', '[data-ph-swap="on"]', '[data-ph-whole="off"]',
                '[data-ph-whole="on"]', '[data-ph-swap-color="#ff0000"]', '#ph-swap-undo', '#ph-swap-redo'].map(s => {
            const r = document.querySelector(s).getBoundingClientRect(); return [s, r.width, r.height, r.bottom]; })""")
        vh = size[1]
        assert all(w >= 44 and h >= 44 and b <= vh + 0.5 for _, w, h, b in sizes), sizes
        close_swap(ph)
        assert not ph._errors, ph._errors
    finally:
        ctx.close()
        page.click('#idm-swap-mode')
        settled(page, lambda: served_swap(page), lambda v: v and not v['on'])


# ── 3. Whole wall, the quick colors, the order (owner, 2026-11-30) ───────

# IdmA (3 x 2 cabinets of 128 at 0, 0) and IdmB (2 x 2 of 160 at 600, 0),
# each module lit with Whole wall; between them is off the screens.
SCREENS = [(0, 0, 384, 256), (600, 0, 320, 320)]
QUICK = [('#ff0000', (255, 0, 0)), ('#00ff00', (0, 255, 0)), ('#0000ff', (0, 0, 255)), ('#ffffff', (255, 255, 255))]


def off_colour(out, x, y, w, h, rgb):
    """How many pixels of a rectangle of the output are not `rgb`."""
    return out.evaluate("""([x, y, w, h, c]) => {
        const d = document.getElementById('output-canvas').getContext('2d').getImageData(x, y, w, h).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] !== c[0] || d[i + 1] !== c[1] || d[i + 2] !== c[2]) n++;
        return n;
    }""", [x, y, w, h, list(rgb)])


def whole_is(out, rgb):
    """Whole wall: every pixel of every screen in the one color, nothing
    else on them (no borders, IDs or highlight), off the screens black."""
    for box in SCREENS:
        assert settled(out, lambda: off_colour(out, *box, rgb), lambda n: n == 0, 6000) == 0, (box, rgb)
    wait_pixel(out, 500, 32, (0, 0, 0), tol=0)


def last_action(pg):
    return pg.evaluate("() => window.app.history[window.app.historyIndex].action")


def test_whole_wall_and_the_quick_colors_on_the_computer(page):
    cid = fresh(page)
    page.evaluate(LOG_SPY_JS)
    # Module IDs and a highlight: neither shows on the whole wall
    page.evaluate("() => window.app._idmSetField({moduleIds: true})")
    page.evaluate("""() => { const l = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(l.id, '0,0,1,0'); }""")
    out = open_output(page, cid)
    try:
        # switched while Swap mode is off: kept, one undo step, the whole
        # wall lit on its own (owner, 2026-12-02), Swap mode left off
        h0 = history_index(page)
        page.click('#idm-swap-whole')
        assert settled(page, lambda: served_swap(page), lambda v: v and v.get('whole')) == \
            {'on': False, 'color': '#ffffff', 'whole': True}
        assert history_index(page) == h0 + 1 and last_action(page) == 'Whole Wall On'
        assert page.get_attribute('#idm-swap-whole', 'aria-pressed') == 'true'
        assert page.get_attribute('#idm-swap-mode', 'aria-pressed') == 'false'
        whole_is(out, (255, 255, 255))
        assert page.inner_text('#idm-swap-tag') == 'Whole wall is on'
        # Swap mode on: every module of every screen white, the tag says so
        page.click('#idm-swap-mode')
        settled(page, lambda: served_swap(page), lambda v: v and v['on'])
        whole_is(out, (255, 255, 255))
        assert page.inner_text('#idm-swap-tag') == 'Swap mode is on · Whole wall'
        assert view_px(page, 96, 32) == [255, 255, 255]
        # each quick color: one undo step, the wall follows, its button alone pressed
        for hexc, rgb in QUICK:
            h1 = history_index(page)
            page.click(f'[data-idm-swap-color="{hexc}"]')
            assert settled(page, lambda: served_swap(page)['color'], lambda v: v == hexc) == hexc
            whole_is(out, rgb)
            assert settled(page, lambda: history_index(page), lambda v: v == h1 + 1) == h1 + 1
            assert last_action(page) == 'Swap Mode Color'
            pressed = page.eval_on_selector_all('[data-idm-swap-color][aria-pressed="true"]',
                                                'els => els.map(e => e.dataset.idmSwapColor)')
            assert pressed == [hexc], pressed
            assert page.input_value('#idm-swap-color') == hexc
        # the custom swatch is the fifth: none of the four pressed then
        set_swap_colour(page, '#123456')
        settled(page, lambda: served_swap(page)['color'], lambda v: v == '#123456')
        whole_is(out, (0x12, 0x34, 0x56))
        assert page.eval_on_selector_all('[data-idm-swap-color][aria-pressed="true"]', 'els => els.length') == 0
        assert page.evaluate("() => document.getElementById('idm-swap-color')"
                             ".closest('.idm-swatch-custom').classList.contains('active')")
        page.click('[data-idm-swap-color="#ff0000"]')
        whole_is(out, (255, 0, 0))
        # a check still works: the row moves to Swapped, the wall stays whole
        page.click('#idm-list .idm-row[data-idm-key="1,0,1,1"] input[data-idm-swap]')
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,1,1' not in v)
        assert page.locator('#idm-swapped-list .idm-row[data-idm-key="1,0,1,1"]').count() == 1
        whole_is(out, (255, 0, 0))
        page.click('#idm-swapped-list .idm-row[data-idm-key="1,0,1,1"] input[data-idm-swap]')
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,1,1' in v)
        # the log says whole wall, and how many modules it lit
        view = settled(page, lambda: [d for d in logs(page, 'render_view')
                                      if d.get('view') == 'idm' and d['counts'].get('swapWhole') == 'on'],
                       lambda v: len(v) >= 1, 6000)
        assert view and view[-1]['counts']['lit'] >= 28 and 'Swap mode on, whole wall' in view[-1]['_msg'], view[-1]
        frame = settled(page, lambda: [d for d in logs(page, 'output_frame') if d.get('swapWhole') == 'on'],
                        lambda v: len(v) >= 1, 6000)
        assert frame and frame[-1]['lit'] >= 28 and frame[-1]['swapColor'] == '#ff0000', frame
        # Whole wall off: the modules still to swap alone again
        page.click('#idm-swap-whole')
        assert settled(page, lambda: served_swap(page), lambda v: v and 'whole' not in v) == \
            {'on': True, 'color': '#ff0000'}
        assert last_action(page) == 'Whole Wall Off'
        wall_is(out, (255, 0, 0))
        assert page.inner_text('#idm-swap-tag') == 'Swap mode is on'
        # undo and redo carry it
        page.evaluate("() => window.app.undo()")
        assert swap_of(page) == {'on': True, 'color': '#ff0000', 'whole': True}
        whole_is(out, (255, 0, 0))
        page.evaluate("() => window.app.redo()")
        wall_is(out, (255, 0, 0))
        # it stays as set when Swap mode goes off and on again, and the
        # wall stays whole through it
        page.click('#idm-swap-whole')
        settled(page, lambda: served_swap(page), lambda v: v and v.get('whole'))
        page.click('#idm-swap-mode')
        assert settled(page, lambda: served_swap(page), lambda v: v and not v['on']) == \
            {'on': False, 'color': '#ff0000', 'whole': True}
        whole_is(out, (255, 0, 0))
        assert page.inner_text('#idm-swap-tag') == 'Whole wall is on'
        page.click('#idm-swap-mode')
        settled(page, lambda: served_swap(page), lambda v: v and v['on'])
        whole_is(out, (255, 0, 0))
        assert page.inner_text('#idm-swap-tag') == 'Swap mode is on · Whole wall'
        assert not page._errors, page._errors
    finally:
        out.close()
        page.evaluate("() => window.app._idmSetField({moduleIds: false})")


def test_the_phone_picks_the_color_and_whole_wall(page, e2e_server, pw_browser):
    cid = fresh(page)
    out = open_output(page, cid)
    page.click('#idm-swap-mode')
    settled(page, lambda: served_swap(page), lambda v: v and v['on'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        open_swap(ph)
        open_options(ph)
        assert ph.is_visible('#ph-swap-colors')
        assert ph.get_attribute('[data-ph-whole="off"]', 'aria-pressed') == 'true'
        # each color from the phone: the computer, its buttons and the wall follow
        for hexc, rgb in QUICK:
            ph.tap(f'[data-ph-swap-color="{hexc}"]')
            assert settled(page, lambda: swap_of(page)['color'], lambda v: v == hexc) == hexc
            assert settled(page, lambda: page.get_attribute(f'[data-idm-swap-color="{hexc}"]', 'aria-pressed'),
                           lambda v: v == 'true') == 'true'
            assert ph.get_attribute(f'[data-ph-swap-color="{hexc}"]', 'aria-pressed') == 'true'
            wall_is(out, rgb)
        # Whole wall from the phone: one undo step on the computer
        h0 = history_index(page)
        ph.tap('[data-ph-whole="on"]')
        assert settled(page, lambda: swap_of(page), lambda v: v.get('whole') is True) == \
            {'on': True, 'color': '#ffffff', 'whole': True}
        assert settled(page, lambda: history_index(page), lambda v: v == h0 + 1) == h0 + 1
        assert settled(page, lambda: page.get_attribute('#idm-swap-whole', 'aria-pressed'), lambda v: v == 'true') == 'true'
        assert ph.get_attribute('[data-ph-whole="on"]', 'aria-pressed') == 'true'
        whole_is(out, (255, 255, 255))
        close_swap(ph)
        assert ph.inner_text('#ph-swap-tag-main') == 'Swap mode is on · Whole wall'
        # the phone's Undo takes it back
        ph.tap('#ph-undo')
        assert settled(page, lambda: swap_of(page), lambda v: 'whole' not in v) == {'on': True, 'color': '#ffffff'}
        assert 'Undone: Whole Wall On' in ph.inner_text('#ph-toast')
        wall_is(out, (255, 255, 255))
        assert ph.inner_text('#ph-swap-tag-main') == 'Swap mode is on'
        # the computer's switch: the phone follows
        page.click('#idm-swap-whole')
        assert settled(ph, lambda: ph.get_attribute('[data-ph-whole="on"]', 'aria-pressed'),
                       lambda v: v == 'true') == 'true'
        # Swap mode off from the phone leaves Whole wall on, and the wall
        # whole; the tags on both say Whole wall
        open_swap(ph)
        open_options(ph)
        ph.tap('[data-ph-swap="off"]')
        assert settled(page, lambda: swap_of(page), lambda v: not v['on']) == \
            {'on': False, 'color': '#ffffff', 'whole': True}
        whole_is(out, (255, 255, 255))
        assert ph.get_attribute('[data-ph-whole="on"]', 'aria-pressed') == 'true'
        assert settled(page, lambda: page.inner_text('#idm-swap-tag'), lambda v: v == 'Whole wall is on') == \
            'Whole wall is on'
        close_swap(ph)
        assert ph.is_visible('#ph-swap-tag') and ph.inner_text('#ph-swap-tag-main') == 'Whole wall is on'
        # a color from the phone with Swap mode off: the whole wall follows
        open_swap(ph)
        open_options(ph)
        ph.tap('[data-ph-swap-color="#00ff00"]')
        assert settled(page, lambda: swap_of(page)['color'], lambda v: v == '#00ff00') == '#00ff00'
        whole_is(out, (0, 255, 0))
        # Whole wall off from the phone: the field and the marks are back
        ph.tap('[data-ph-whole="off"]')
        assert settled(page, lambda: swap_of(page), lambda v: 'whole' not in v) == {'on': False, 'color': '#00ff00'}
        wait_pixel(out, 224, 96, (255, 26, 26))
        assert settled(page, lambda: page.is_visible('#idm-swap-tag'), lambda v: not v) is False
        close_swap(ph)
        assert not ph.is_visible('#ph-swap-tag')
        assert not ph._errors, ph._errors
        assert not page._errors, page._errors
    finally:
        ctx.close()
        out.close()


# ── 3b. Whole wall on its own (owner, 2026-12-02) ─────────────────────────

# A print of the whole output: its size and an FNV-1a over every pixel, so
# "the wall as it was" is checked to the pixel.
OUT_PRINT_JS = """() => {
    const c = document.getElementById('output-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 0x811c9dc5;
    for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 0x01000193) >>> 0; }
    return c.width + 'x' + c.height + ':' + h.toString(16);
}"""


def steady_print(out):
    """The output's print once two reads a moment apart agree."""
    last = None
    for _ in range(40):
        now = out.evaluate(OUT_PRINT_JS)
        if now == last:
            return now
        last = now
        out.wait_for_timeout(150)
    raise AssertionError('the output never settled')


def test_whole_wall_alone_lights_every_module_and_off_restores_the_wall(page):
    """Owner, 2026-12-02: Whole wall works with Swap mode off. Every
    module solid in the color and nothing else, the quick colors apply,
    the switches never move each other, and off brings the wall back to
    the pixel."""
    cid = fresh(page)
    page.evaluate(LOG_SPY_JS)
    # Module IDs and a highlight on the wall before
    page.evaluate("() => window.app._idmSetField({moduleIds: true})")
    page.evaluate("""() => { const l = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(l.id, '0,0,1,0'); }""")
    out = open_output(page, cid)
    try:
        assert settled(out, lambda: region_max(out, 128, 0, 128, 64), lambda v: v > 200, 6000) > 200
        before = steady_print(out)
        marks = marks_of(page, 'IdmA')
        # on with Swap mode off: every module of every screen white, no
        # field, borders, IDs, marks or highlight; Swap mode stays off
        page.click('#idm-swap-whole')
        got = settled(page, lambda: served_swap(page), lambda v: v and v.get('whole'))
        assert got == {'on': False, 'color': '#ffffff', 'whole': True}, got
        whole_is(out, (255, 255, 255))
        assert page.get_attribute('#idm-swap-mode', 'aria-pressed') == 'false'
        assert page.get_attribute('#idm-swap-whole', 'aria-pressed') == 'true'
        assert view_px(page, 96, 32) == [255, 255, 255]
        assert view_px(page, 224, 96) == [255, 255, 255]
        assert page.evaluate("() => window.canvasRenderer.renderIdmHighlight()") is None
        # the tag says Whole wall; a click goes to the Whole wall switch
        assert page.is_visible('#idm-swap-tag') and page.inner_text('#idm-swap-tag') == 'Whole wall is on'
        page.click('#idm-swap-tag')
        assert settled(page, lambda: page.evaluate("() => document.activeElement && document.activeElement.id"),
                       lambda v: v == 'idm-swap-whole') == 'idm-swap-whole'
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        # the quick colors and the swatch, Swap mode still off
        for hexc, rgb in QUICK:
            page.click(f'[data-idm-swap-color="{hexc}"]')
            assert settled(page, lambda: served_swap(page)['color'], lambda v: v == hexc) == hexc
            whole_is(out, rgb)
            assert served_swap(page)['on'] is False
            assert last_action(page) == 'Swap Mode Color'
        set_swap_colour(page, '#123456')
        settled(page, lambda: served_swap(page)['color'], lambda v: v == '#123456')
        whole_is(out, (0x12, 0x34, 0x56))
        page.click('[data-idm-swap-color="#ffffff"]')
        whole_is(out, (255, 255, 255))
        # the log: whole wall, no Swap mode, every module lit
        view = settled(page, lambda: [d for d in logs(page, 'render_view')
                                      if d.get('view') == 'idm' and d['counts'].get('swapWhole') == 'on'],
                       lambda v: len(v) >= 1, 6000)
        assert 'swapMode' not in view[-1]['counts'] and view[-1]['counts']['lit'] >= 28, view[-1]
        assert 'Whole wall, ' in view[-1]['_msg'], view[-1]
        frame = settled(page, lambda: [d for d in logs(page, 'output_frame') if d.get('swapWhole') == 'on'],
                        lambda v: len(v) >= 1, 6000)
        assert 'swapMode' not in frame[-1] and frame[-1]['lit'] >= 28, frame
        # off: the wall exactly as it was, marks, IDs and highlight included
        page.click('#idm-swap-whole')
        got = settled(page, lambda: served_swap(page), lambda v: v and 'whole' not in v)
        assert got == {'on': False, 'color': '#ffffff'}, got
        assert not page.is_visible('#idm-swap-tag')
        assert settled(out, lambda: steady_print(out), lambda v: v == before, 6000) == before
        assert marks_of(page, 'IdmA') == marks and hl(page) == ['IdmA', '0,0,1,0']
        # the two switches never move each other
        page.click('#idm-swap-mode')
        got = settled(page, lambda: served_swap(page), lambda v: v and v['on'])
        assert got == {'on': True, 'color': '#ffffff'}, got
        assert page.get_attribute('#idm-swap-whole', 'aria-pressed') == 'false'
        page.click('#idm-swap-whole')
        got = settled(page, lambda: served_swap(page), lambda v: v and v.get('whole'))
        assert got == {'on': True, 'color': '#ffffff', 'whole': True}, got
        page.click('#idm-swap-mode')
        got = settled(page, lambda: served_swap(page), lambda v: v and not v['on'])
        assert got == {'on': False, 'color': '#ffffff', 'whole': True}, got
        assert page.get_attribute('#idm-swap-whole', 'aria-pressed') == 'true'
        whole_is(out, (255, 255, 255))
        page.click('#idm-swap-whole')
        got = settled(page, lambda: served_swap(page), lambda v: v and 'whole' not in v)
        assert got == {'on': False, 'color': '#ffffff'}, got
        assert page.get_attribute('#idm-swap-mode', 'aria-pressed') == 'false'
        assert settled(out, lambda: steady_print(out), lambda v: v == before, 6000) == before
        assert not page._errors, page._errors
    finally:
        out.close()
        page.evaluate("() => window.app._idmSetField({moduleIds: false})")


def test_mark_and_the_arrows_wait_while_whole_wall_is_on(page, e2e_server, pw_browser):
    """Owner, 2026-12-02: with Whole wall on and Swap mode off, Mark, the
    arrows and a click change nothing on the computer and the phone, and
    say Whole wall is on; the phone's buttons stay live so the tap can say
    why. Off again, Mark works."""
    cid = fresh(page)
    page.evaluate("""() => { const l = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(l.id, '0,0,1,0'); }""")
    page.click('#idm-swap-whole')
    settled(page, lambda: served_swap(page), lambda v: v and v.get('whole'))
    out = open_output(page, cid)
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        whole_is(out, (255, 255, 255))
        page.evaluate("() => { document.activeElement && document.activeElement.blur();"
                      " const t = document.getElementById('app-toast-host'); if (t) t.innerHTML = ''; }")
        marks = marks_of(page, 'IdmA')
        h0 = history_index(page)
        # the computer: the arrows, Space, the pad's Mark and a click
        page.mouse.move(5, 5)
        page.keyboard.press('ArrowRight')
        page.keyboard.press('Space')
        page.click('#idm-pad-mark')
        pt = point(page, 'IdmA', 1, 0, 0, 0)
        page.mouse.click(pt['x'], pt['y'])
        page.wait_for_timeout(300)
        said = 'Whole wall is on. Turn it off to move the highlight or mark modules.'
        assert said in settled(page, lambda: page.inner_text('#app-toast-host'), lambda t: said in t, 3000)
        assert hl(page) == ['IdmA', '0,0,1,0']
        assert marks_of(page, 'IdmA') == marks
        assert history_index(page) == h0
        # the phone: its tag says Whole wall, Mark and the arrows are live
        # and a tap says why it waits
        settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: v)
        assert ph.inner_text('#ph-swap-tag-main') == 'Whole wall is on'
        assert ph.is_enabled('#ph-mark') and ph.is_enabled('[data-ph-move="right"]')
        ph.tap('#ph-mark')
        note = 'Whole wall is on. Turn it off in the swap list\'s Options to move or mark.'
        assert note in settled(ph, lambda: ph.inner_text('#ph-toast'), lambda t: note in t, 3000)
        ph.tap('[data-ph-move="right"]')
        page.wait_for_timeout(300)
        assert hl(page) == ['IdmA', '0,0,1,0']
        assert marks_of(page, 'IdmA') == marks
        whole_is(out, (255, 255, 255))
        # off: the pad's Mark marks the highlighted module again ...
        page.click('#idm-swap-whole')
        settled(page, lambda: served_swap(page), lambda v: v and 'whole' not in v)
        settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: not v)
        page.click('#idm-pad-mark')
        assert '0,0,1,0' in settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '0,0,1,0' in v)
        # ... and so does the phone's: a second press clears it
        ph.tap('#ph-mark')
        assert '0,0,1,0' not in settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '0,0,1,0' not in v)
        assert not ph._errors, ph._errors
        assert not page._errors, page._errors
    finally:
        ctx.close()
        out.close()


def test_the_phone_swap_list_has_its_own_undo_and_redo(page, e2e_server, pw_browser):
    """Owner, 2026-11-30: a check on the phone's swap list is undone and
    redone from the list itself, the main screen's pair under it."""
    fresh(page)
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        open_swap(ph)
        assert ph.inner_text('#ph-swap-undo') == 'Undo' and ph.inner_text('#ph-swap-redo') == 'Redo'
        assert ph.is_disabled('#ph-swap-undo') and ph.is_disabled('#ph-swap-redo')
        ph.tap('#ph-list .ph-row[data-ph-key="1,0,1,1"] input')
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,1,1' not in v)
        assert settled(ph, lambda: ph.is_enabled('#ph-swap-undo'), lambda v: v) is True
        assert ph.is_disabled('#ph-swap-redo')
        # Undo on the list: the row and the mark are back, the list still open
        ph.tap('#ph-swap-undo')
        assert settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,1,1' in v)['1,0,1,1']['color'] == '#ff1a1a'
        assert 'Undone: Module Swapped' in ph.inner_text('#ph-toast')
        # the note stands above the list's Undo and Redo, never over their
        # words (1.7.0 QA)
        assert toast_clear_of(ph, '#ph-swap-undo')
        assert ph.is_visible('#ph-swap-sheet')
        assert settled(ph, lambda: [r['key'] for r in phone_rows(ph)], lambda v: '1,0,1,1' in v)
        assert swapped_phone(ph) == []
        assert settled(ph, lambda: ph.is_enabled('#ph-swap-redo'), lambda v: v) is True
        # the main screen's pair says the same
        assert ph.evaluate("() => [document.getElementById('ph-undo').disabled,"
                           " document.getElementById('ph-redo').disabled]") == [True, False]
        # Redo on the list checks it again
        ph.tap('#ph-swap-redo')
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,1,1' not in v)
        assert settled(ph, lambda: [r['key'] for r in swapped_phone(ph)], lambda v: v == ['1,0,1,1']) == ['1,0,1,1']
        assert ph.is_visible('#ph-swap-sheet')
        assert settled(ph, lambda: ph.is_disabled('#ph-swap-redo'), lambda v: v) is True
        assert ph.is_enabled('#ph-swap-undo')
        close_swap(ph)
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


# Marks in every corner of IdmA's 2 x 2 module cabinets (3 x 2 cabinets),
# and IdmB's whole-cabinet modules (2 x 2), listed in reading order they
# would come out differently.
ORDER_A = ['2,0,0,0', '0,1,1,0', '0,0,1,1', '0,0,0,1', '1,1,0,0', '1,0,1,0', '0,0,0,0']
ORDER_B = ['1,0,0,0', '0,1,0,0', '0,0,0,0']
# Rows from Top: stage right column first, down it (cabinet by cabinet,
# each cabinet's module columns from the front's left, down each one).
DOWN_A = ['0,0,0,0', '0,0,0,1', '0,0,1,1', '0,1,1,0', '1,0,1,0', '1,1,0,0', '2,0,0,0']
DOWN_B = ['0,0,0,0', '0,1,0,0', '1,0,0,0']
# Rows from Bottom: the same columns, up each one.
UP_A = ['0,1,1,0', '0,0,0,1', '0,0,0,0', '0,0,1,1', '1,1,0,0', '1,0,1,0', '2,0,0,0']
UP_B = ['0,1,0,0', '0,0,0,0', '1,0,0,0']

ORDER_JS = """async (back) => {
    const c = await import('/static/js/idm-core.js');
    return c.idmMarkGroups(window.canvasRenderer, window.app.project, {back})
        .map(g => [g.layer.name, g.rows.map(r => r.key)]);
}"""


def lists_read(page, ph, a, b):
    """The order in idm-core, on the tab and on the phone, front and back."""
    want = [['IdmA', a], ['IdmB', b]]
    rule = 'the swap list runs column by column from stage right, front or back'
    for side in ('front', 'back'):
        page.click(f'[data-idm-side="{side}"]')
        open_options(ph)
        ph.tap(f'[data-ph-side="{side}"]')
        assert page.evaluate(ORDER_JS, side == 'back') == want, (rule, side)
        assert settled(page, lambda: [r['key'] for r in tab_rows(page)], lambda v: v == a + b) == a + b, (rule, side)
        assert settled(ph, lambda: [r['key'] for r in phone_rows(ph)], lambda v: v == a + b) == a + b, (rule, side)


def test_the_swap_list_runs_column_by_column_from_stage_right(page, e2e_server, pw_browser):
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    set_layout(page, 'IdmB', 1, 1)
    put_marks(page, 'IdmA', 2, 2, ORDER_A)
    put_marks(page, 'IdmB', 1, 1, ORDER_B)
    ids = page.evaluate("() => Object.fromEntries(window.app.project.layers.map(l => [l.name, l.id]))")
    for name in ('IdmA', 'IdmB'):
        page.evaluate("([id]) => window.app._idmSetRowsFrom(id, 'top')", [ids[name]])
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        open_swap(ph)
        lists_read(page, ph, DOWN_A, DOWN_B)
        # the first row is stage right, Col 1, from either side (owner,
        # 2026-12-02: "Col 1 is col one regardless of what side you are
        # on"); from behind only the module's words swap
        page.click('[data-idm-side="front"]')
        assert tab_rows(page)[0]['text'] == 'Col 1, Row 1 · Top left module'
        page.click('[data-idm-side="back"]')
        assert tab_rows(page)[0]['text'] == 'Col 1, Row 1 · Top right module'
        assert [r['text'].split(' · ')[0] for r in tab_rows(page)][:7] == [
            'Col 1, Row 1', 'Col 1, Row 1', 'Col 1, Row 1', 'Col 1, Row 2',
            'Col 2, Row 1', 'Col 2, Row 2', 'Col 3, Row 1'], 'from behind the Col numbers still ascend'
        # IdmA counted from the bottom: up each column, its cabinets'
        # modules too; IdmB keeps its own
        page.click(f'#idm-list [data-idm-rows="bottom"][data-idm-layer="{ids["IdmA"]}"]')
        settled(page, lambda: (served_field(page) or {}).get('rowsFrom'),
                lambda v: v and v.get(str(ids['IdmA'])) == 'bottom')
        lists_read(page, ph, UP_A, DOWN_B)
        page.click('[data-idm-side="back"]')
        assert tab_rows(page)[0]['text'] == 'Col 1, Row 1 · Top left module'
        # IdmB from the bottom too
        page.click(f'#idm-list [data-idm-rows="bottom"][data-idm-layer="{ids["IdmB"]}"]')
        settled(page, lambda: (served_field(page) or {}).get('rowsFrom'),
                lambda v: v and v.get(str(ids['IdmB'])) == 'bottom')
        lists_read(page, ph, UP_A, UP_B)
        close_swap(ph)
        assert not ph._errors, ph._errors
        assert not page._errors, page._errors
    finally:
        ctx.close()
        page.click('[data-idm-side="front"]')
        for name in ('IdmA', 'IdmB'):
            page.evaluate("([id]) => window.app._idmSetRowsFrom(id, 'top')", [ids[name]])


# ── 4. Clear list (owner, 2026-11-30) ────────────────────────────────────

def served_lists(pg):
    """Each screen's open marks and Swapped list as the server holds them."""
    return pg.evaluate("""async () => {
        const p = await (await fetch('/api/project')).json(), out = {};
        p.layers.forEach(l => { const i = l.idm || {};
            out[l.name] = [Object.keys(i.marks || {}).sort(), Object.keys(i.swapped || {}).sort()]; });
        return out;
    }""")


def lock(pg, name, on):
    pg.evaluate("""([name, on]) => { const app = window.app, l = app.project.layers.find(x => x.name === name);
        l.locked = on; app.updateLayers([l], true, on ? 'Lock Screen' : 'Unlock Screen'); }""", [name, on])
    settled(pg, lambda: pg.evaluate("""async (n) => (await (await fetch('/api/project')).json())
        .layers.find(x => x.name === n).locked === true""", name), lambda v: v is on)


def toast_of(pg):
    return pg.inner_text('#app-toast-host')


FULL = {'IdmA': [['0,0,0,0', '2,1,0,0'], ['1,0,1,1']], 'IdmB': [['0,0,0,0'], []]}
EMPTY = {'IdmA': [[], []], 'IdmB': [[], []]}


def test_clear_list_on_the_computer_asks_first_and_is_one_undo_step(page):
    cid = fresh(page)
    put_marks(page, 'IdmB', 1, 1, ['0,0,0,0'])
    page.click('#idm-list .idm-row[data-idm-key="1,0,1,1"] input[data-idm-swap]')
    assert settled(page, lambda: served_lists(page), lambda v: v == FULL) == FULL
    assert page.is_visible('#idm-clear-list') and not page.is_visible('#idm-all-swapped')
    page.click('#idm-swap-mode')
    settled(page, lambda: served_swap(page), lambda v: v and v['on'])
    out = open_output(page, cid)
    try:
        wait_pixel(out, 32, 32, (255, 255, 255), tol=0)
        h0 = history_index(page)
        # it asks first, with how many of each; Cancel changes nothing
        page.click('#idm-clear-list')
        page.wait_for_selector('#idm-clear-list-confirm', state='visible')
        assert 'Clear the swap list? 1 swapped, 3 still to swap.' in page.inner_text('#idm-clear-list-confirm')
        page.click('#idm-clear-list-confirm >> text=Cancel')
        page.wait_for_timeout(300)
        assert served_lists(page) == FULL and history_index(page) == h0
        # Clear: both lists empty on every screen, one undo step
        page.click('#idm-clear-list')
        page.click('#idm-clear-list-confirm .btn-primary')
        assert settled(page, lambda: served_lists(page), lambda v: v == EMPTY) == EMPTY
        assert history_index(page) == h0 + 1 and last_action(page) == 'Clear Swap List'
        assert settled(page, lambda: page.is_visible('#idm-clear-bar'), lambda v: not v) is False
        assert 'No marks' in page.inner_text('#idm-list') and not page.is_visible('#idm-swapped')
        # Swap mode lights nothing now
        for box in SCREENS:
            assert settled(out, lambda: region_max(out, *box), lambda v: v == 0, 6000) == 0, box
        # Undo brings it all back, the wall too; Redo clears it again
        page.evaluate("() => window.app.undo()")
        assert settled(page, lambda: served_lists(page), lambda v: v == FULL) == FULL
        wait_pixel(out, 32, 32, (255, 255, 255), tol=0)
        assert page.is_visible('#idm-clear-list')
        page.evaluate("() => window.app.redo()")
        assert settled(page, lambda: served_lists(page), lambda v: v == EMPTY) == EMPTY
        wait_pixel(out, 32, 32, (0, 0, 0), tol=0)
        assert not page._errors, page._errors
    finally:
        out.close()


def test_clear_list_keeps_a_locked_screen_and_says_so(page, e2e_server, pw_browser):
    fresh(page)
    put_marks(page, 'IdmB', 1, 1, ['0,0,0,0'])
    lock(page, 'IdmB', True)
    try:
        page.click('#idm-clear-list')
        page.wait_for_selector('#idm-clear-list-confirm', state='visible')
        said = page.inner_text('#idm-clear-list-confirm')
        assert 'Clear the swap list? 3 still to swap. IdmB is locked, so its rows stay.' in said, said
        page.click('#idm-clear-list-confirm .btn-primary')
        want = {'IdmA': [[], []], 'IdmB': [['0,0,0,0'], []]}
        assert settled(page, lambda: served_lists(page), lambda v: v == want) == want
        # only the locked screen left: no confirm, the locked error
        page.evaluate("() => { const t = document.getElementById('app-toast-host'); if (t) t.innerHTML = ''; }")
        page.click('#idm-clear-list')
        said = 'IdmB is locked. Unlock it to change it.'
        assert said in settled(page, lambda: toast_of(page), lambda t: said in t, 3000)
        assert not page.is_visible('#idm-clear-list-confirm')
        # the phone says the same
        ctx, ph = open_phone(pw_browser, e2e_server)
        try:
            open_swap(ph)
            ph.tap('#ph-clear-list')
            assert said in settled(ph, lambda: ph.inner_text('#ph-toast'), lambda t: said in t, 3000)
            assert not ph.is_visible('#ph-confirm')
            assert served_lists(page) == want
            assert not ph._errors, ph._errors
        finally:
            ctx.close()
    finally:
        lock(page, 'IdmB', False)


def test_clear_list_on_the_phone_with_its_undo_and_redo(page, e2e_server, pw_browser):
    fresh(page)
    put_marks(page, 'IdmB', 1, 1, ['0,0,0,0'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        open_swap(ph)
        # every row checked: All swapped, with Clear list the next step
        for name, k in (('IdmA', '0,0,0,0'), ('IdmA', '1,0,1,1'), ('IdmA', '2,1,0,0'), ('IdmB', '0,0,0,0')):
            lid = page.evaluate("(n) => window.app.project.layers.find(x => x.name === n).id", name)
            next_tap(ph)
            ph.tap(f'#ph-list .ph-row[data-ph-layer="{lid}"][data-ph-key="{k}"] input')
            settled(page, lambda: served_lists(page)[name][0], lambda v, k=k: k not in v)
        done = {'IdmA': [[], ['0,0,0,0', '1,0,1,1', '2,1,0,0']], 'IdmB': [[], ['0,0,0,0']]}
        assert settled(page, lambda: served_lists(page), lambda v: v == done) == done
        assert settled(ph, lambda: ph.is_visible('#ph-all-swapped'), lambda v: v) is True
        assert 'done' in ph.get_attribute('#ph-clear-bar', 'class')
        assert settled(page, lambda: page.is_visible('#idm-all-swapped'), lambda v: v) is True
        # it asks first in the middle of the screen; Cancel changes nothing
        next_tap(ph)
        ph.tap('#ph-clear-list')
        assert ph.is_visible('#ph-confirm')
        assert ph.inner_text('#ph-confirm-text') == 'Clear the swap list? 4 swapped.'
        box = ph.evaluate("""() => { const r = document.querySelector('.ph-confirm-box').getBoundingClientRect();
            return [r.left + r.width / 2, r.top + r.height / 2, window.innerWidth / 2, window.innerHeight / 2]; }""")
        assert abs(box[0] - box[2]) <= 2 and abs(box[1] - box[3]) <= 2, box
        ph.tap('#ph-confirm-cancel')
        assert not ph.is_visible('#ph-confirm')
        page.wait_for_timeout(300)
        assert served_lists(page) == done
        # Clear: both screens empty, on the computer too
        next_tap(ph)
        ph.tap('#ph-clear-list')
        next_tap(ph)
        ph.tap('#ph-confirm-ok')
        assert settled(page, lambda: served_lists(page), lambda v: v == EMPTY) == EMPTY
        assert settled(ph, lambda: ph.is_visible('#ph-clear-bar'), lambda v: not v) is False
        assert 'No marks yet' in ph.inner_text('#ph-list')
        assert settled(page, lambda: page.is_visible('#idm-clear-bar'), lambda v: not v) is False
        # the list page's Undo brings both screens back in one step
        ph.tap('#ph-swap-undo')
        assert settled(page, lambda: served_lists(page), lambda v: v == done) == done
        assert 'Undone: Clear Swap List' in ph.inner_text('#ph-toast')
        assert settled(ph, lambda: ph.is_visible('#ph-all-swapped'), lambda v: v) is True
        # ... and its Redo clears them again
        assert settled(ph, lambda: ph.is_enabled('#ph-swap-redo'), lambda v: v) is True
        ph.tap('#ph-swap-redo')
        assert settled(page, lambda: served_lists(page), lambda v: v == EMPTY) == EMPTY
        assert 'Redone: Clear Swap List' in ph.inner_text('#ph-toast')
        close_swap(ph)
        assert not ph._errors, ph._errors
        assert not page._errors, page._errors
    finally:
        ctx.close()


# ── 5. Clear all marks in the phone's Menu (owner, 2026-11-30) ───────────

MENU_LAST_JS = """() => Array.from(document.querySelectorAll('#ph-menu-sheet button'))
    .filter(b => b.offsetParent).map(b => b.id || b.getAttribute('aria-label')).pop()"""


def test_clear_all_marks_in_the_phone_menu_with_its_undo_and_redo(page, e2e_server, pw_browser):
    fresh(page)
    put_marks(page, 'IdmB', 1, 1, ['0,0,0,0'])
    page.click('#idm-list .idm-row[data-idm-key="1,0,1,1"] input[data-idm-swap]')
    assert settled(page, lambda: served_lists(page), lambda v: v == FULL) == FULL
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        open_menu(ph)
        # last in the Menu, finger sized, with what it does under it
        assert settled(ph, lambda: ph.is_visible('#ph-clear-marks'), lambda v: v) is True
        assert ph.evaluate(MENU_LAST_JS) == 'ph-clear-marks'
        assert ph.inner_text('#ph-clear-marks .ph-menu-main') == 'Clear all marks'
        w, h = ph.evaluate("() => { const r = document.getElementById('ph-clear-marks').getBoundingClientRect();"
                           " return [r.width, r.height]; }")
        assert w >= 44 and h >= 44
        # it asks first, in the middle of the screen, in the computer's words
        h0 = history_index(page)
        ph.tap('#ph-clear-marks')
        assert ph.is_visible('#ph-confirm')
        assert ph.inner_text('#ph-confirm-text') == 'Clear all 3 marks and 1 swapped module on 2 screens?'
        assert ph.inner_text('#ph-confirm-ok') == 'Clear' and ph.inner_text('#ph-confirm-cancel') == 'Cancel'
        box = ph.evaluate("""() => { const r = document.querySelector('.ph-confirm-box').getBoundingClientRect();
            return [r.left + r.width / 2, r.top + r.height / 2, window.innerWidth / 2, window.innerHeight / 2]; }""")
        assert abs(box[0] - box[2]) <= 2 and abs(box[1] - box[3]) <= 2, box
        # Cancel changes nothing and leaves the Menu open
        next_tap(ph)
        ph.tap('#ph-confirm-cancel')
        assert not ph.is_visible('#ph-confirm')
        page.wait_for_timeout(300)
        assert served_lists(page) == FULL and history_index(page) == h0
        assert ph.is_visible('#ph-menu-sheet')
        # Clear: every mark and Swapped entry on every screen, the Menu closed
        ph.tap('#ph-clear-marks')
        next_tap(ph)
        ph.tap('#ph-confirm-ok')
        assert settled(page, lambda: served_lists(page), lambda v: v == EMPTY) == EMPTY
        ph.wait_for_selector('#ph-menu-sheet', state='hidden')
        assert ph.is_visible('#ph-controls')
        # the computer sees it: both lists empty there too
        assert settled(page, lambda: page.is_visible('#idm-clear-bar'), lambda v: not v) is False
        assert 'No marks' in page.inner_text('#idm-list') and not page.is_visible('#idm-swapped')
        assert settled(page, lambda: marks_of(page, 'IdmA'), lambda v: v == {}) == {}
        # nothing left to clear: the Menu item is gone
        open_menu(ph)
        assert settled(ph, lambda: ph.is_visible('#ph-clear-marks'), lambda v: not v) is False
        close_menu(ph)
        # the phone's Undo brings both screens back in one step
        assert settled(ph, lambda: ph.is_enabled('#ph-undo'), lambda v: v) is True
        ph.tap('#ph-undo')
        assert settled(page, lambda: served_lists(page), lambda v: v == FULL) == FULL
        assert 'Undone: Clear All Marks' in ph.inner_text('#ph-toast')
        open_menu(ph)
        assert settled(ph, lambda: ph.is_visible('#ph-clear-marks'), lambda v: v) is True
        close_menu(ph)
        # ... and its Redo clears them again
        assert settled(ph, lambda: ph.is_enabled('#ph-redo'), lambda v: v) is True
        ph.tap('#ph-redo')
        assert settled(page, lambda: served_lists(page), lambda v: v == EMPTY) == EMPTY
        assert 'Redone: Clear All Marks' in ph.inner_text('#ph-toast')
        assert not ph._errors, ph._errors
        assert not page._errors, page._errors
    finally:
        ctx.close()


def test_clear_all_marks_in_the_phone_menu_keeps_a_locked_screen(page, e2e_server, pw_browser):
    fresh(page)
    put_marks(page, 'IdmB', 1, 1, ['0,0,0,0'])
    lock(page, 'IdmB', True)
    try:
        ctx, ph = open_phone(pw_browser, e2e_server)
        try:
            open_menu(ph)
            ph.tap('#ph-clear-marks')
            said = 'Clear all 3 marks on 1 screen? IdmB is locked, so its marks stay.'
            assert ph.inner_text('#ph-confirm-text') == said
            next_tap(ph)
            ph.tap('#ph-confirm-ok')
            want = {'IdmA': [[], []], 'IdmB': [['0,0,0,0'], []]}
            assert settled(page, lambda: served_lists(page), lambda v: v == want) == want
            ph.wait_for_selector('#ph-menu-sheet', state='hidden')
            # only the locked screen left: still offered, no confirm, the locked error
            open_menu(ph)
            assert settled(ph, lambda: ph.is_visible('#ph-clear-marks'), lambda v: v) is True
            ph.tap('#ph-clear-marks')
            said = 'IdmB is locked. Unlock it to change it.'
            assert said in settled(ph, lambda: ph.inner_text('#ph-toast'), lambda t: said in t, 3000)
            assert not ph.is_visible('#ph-confirm')
            page.wait_for_timeout(300)
            assert served_lists(page) == want
            close_menu(ph)
            assert not ph._errors, ph._errors
        finally:
            ctx.close()
    finally:
        lock(page, 'IdmB', False)


def test_black_picked_for_the_field_says_why_and_keeps_the_color(page):
    """1.7.0 QA: pure black from the custom field swatch did nothing and
    said nothing (the field's sanitizer puts black back to white). The
    field is never black (owner, 2026-11-24): a note says why, and the
    field and the swatch keep the color they had."""
    fresh(page)
    page.evaluate("() => { const h = document.getElementById('app-toast-host'); if (h) h.innerHTML = ''; }")
    page.evaluate("() => window.app._idmSetField({color: '#ff0000'})")
    assert settled(page, lambda: (served_field(page) or {}).get('color'), lambda v: v == '#ff0000') == '#ff0000'
    # the app's color picker commits a color as an input and a change
    page.evaluate("""() => { const i = document.getElementById('idm-field-custom'); i.value = '#000000';
        i.dispatchEvent(new Event('input', {bubbles: true}));
        i.dispatchEvent(new Event('change', {bubbles: true})); }""")
    notes = page.evaluate("() => [...document.querySelectorAll('#app-toast-host > div')].map(e => e.textContent)")
    assert notes == ["Black can't be the field color: the modules would not show. Pick another color."], notes
    assert page.evaluate("() => window.app._idmFieldNow().color") == '#ff0000'
    assert page.input_value('#idm-field-custom') == '#ff0000'
    page.wait_for_timeout(400)
    assert (served_field(page) or {}).get('color') == '#ff0000'
    # any other color, however dark, is the field's
    page.evaluate("""() => { const i = document.getElementById('idm-field-custom'); i.value = '#0a0a0a';
        i.dispatchEvent(new Event('input', {bubbles: true}));
        i.dispatchEvent(new Event('change', {bubbles: true})); }""")
    assert settled(page, lambda: (served_field(page) or {}).get('color'), lambda v: v == '#0a0a0a') == '#0a0a0a'
    page.evaluate("() => window.app._idmSetField({color: '#ffffff'})")
    assert not page._errors, page._errors

"""A launch shows a blank canvas until the start page is answered (1.7.0).

Owner, 2026-12-01: "when you first open the app it shows a default panel
before the choose show or new screen pops up. it is supposed to be blank
remember?" (and 2026-11-17: a new project has no screen until a panel is
picked).

The server's launch project holds a stand-in screen (app.index) that the
start page and the panel picker stand over: it marks the question as open
for every page, and the first answer takes it out (app-presets.js
_dropStartupScreen). It was drawn: the canvas showed an 8 x 5 Screen1 from
the project's first read until the start page came up, and dimmed behind
the start page and the picker after that, and the Screens list and Screen
Info showed it too.

Now a page that asks how the project starts never shows the stand-in
(app-start-page.js _standInOutOfView): the canvas, the Screens list,
Screen Info and the totals read the project as empty, a press on the canvas
finds nothing (only a pan goes through) and no shortcut reaches it. The
project itself is unchanged, so the server's rules for the question (a
page that joins asks too, the first answer wins, Save and Export wait)
stand as they were. A pick shows its new screen at once.

Each test checks two things for every paint: the renderer drew no cabinet
and no screen label of the stand-in, and the Screens list listed none.
The page's project read is held until the probe is in place
(tests/test_initial_fit.py HOLD_THE_LOAD), so the first paint is counted
on any machine.

Run locally (each session takes its own free port):
    python -m pytest tests/test_blank_start.py -v --browser chromium
"""

import json
import urllib.request

import pytest

from conftest import new_server_run, settled

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


QUIET = "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
START_PAGE = QUIET + "window.__lrdStartPage = true;"
PICKER = QUIET + "window.__lrdStartupPicker = true;"

# The page's first reads wait until the test lets them go.
HOLD_THE_LOAD = """(() => {
    const send = window.fetch;
    let open;
    const held = new Promise((resolve) => { open = resolve; });
    window.__releaseProject = open;
    window.fetch = function (url, opts) {
        const read = !(opts && opts.method && opts.method !== 'GET');
        const path = String(url).split('?')[0];
        if (read && (path.endsWith('/api/project') || path.endsWith('/api/server-session'))) {
            return held.then(() => send.call(window, url, opts));
        }
        return send.apply(this, arguments);
    };
})();"""

# Every cabinet and every screen label the renderer draws, and the Screens
# list on every frame, with what was asking at the time.
PROBE = """() => {
    const r = window.canvasRenderer;
    const asking = () => {
        const s = document.getElementById('start-page-modal');
        const p = document.getElementById('preset-picker-modal');
        return (s && s.style.display === 'block' ? 'start' : '')
            + (p && p.style.display === 'block' ? 'picker' : '');
    };
    window.__drawn = [];
    window.__listed = [];
    const panel = r.renderPanel;
    r.renderPanel = function (p, layer) {
        window.__drawn.push({what: 'cabinet', layer: layer ? layer.name : null, asking: asking()});
        return panel.apply(this, arguments);
    };
    const labels = r.renderLayerLabels;
    r.renderLayerLabels = function (layer) {
        window.__drawn.push({what: 'label', layer: layer ? layer.name : null, asking: asking()});
        return labels.apply(this, arguments);
    };
    window.__frames = 0;
    const look = () => {
        window.__frames += 1;
        const items = [...document.querySelectorAll('#layers-list .layer-item')];
        if (items.length) {
            window.__listed.push({rows: items.length, asking: asking(),
                                  ids: items.map(el => Number(el.dataset.layerId))});
        }
        window.__looking = requestAnimationFrame(look);
    };
    look();
}"""

SEEN = "() => ({drawn: window.__drawn.slice(), listed: window.__listed.slice(), frames: window.__frames})"
FORGET = "() => { window.__drawn = []; window.__listed = []; }"

SCREEN_INFO_EMPTY = """() => {
    const panel = document.querySelector('#left-sidebar .tab-panel[data-tab="pixel-map"]');
    return !!panel && panel.classList.contains('lrd-no-screen');
}"""

PICK_PANEL_JS = """async () => {
    const app = window.app;
    for (let i = 0; i < 200 && !(app._panelCatalogFlat && app._panelCatalogFlat.length); i++) {
        await new Promise(r => setTimeout(r, 50));
    }
    const p = app._panelCatalogFlat.find(x => x.pixels_w && x.pixels_h && x.name);
    const search = document.getElementById('panel-catalog-search');
    search.value = p.name;
    search.dispatchEvent(new Event('input', {bubbles: true}));
    let row = null;
    for (let i = 0; i < 100 && !row; i++) {
        await new Promise(r => setTimeout(r, 50));
        row = [...document.querySelectorAll('#panel-catalog-list .panel-catalog-row')]
            .find(el => el.dataset.mfr === p._mfr && el.dataset.name === p.name) || null;
    }
    row.click();
    return p.name;
}"""


def _launch_project():
    """What the app finds when it starts: the server's own fresh project,
    which the first page load gives its stand-in screen (app.index)."""
    import app as app_module
    import routes_project
    app_module.current_project = app_module._build_initial_project()
    app_module.next_layer_id = 1
    routes_project.set_project_unsaved(False)
    new_server_run()


def _server_project(url):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(url + '/api/project', timeout=10) as reply:
        return json.loads(reply.read().decode('utf-8'))


def _open(pw_browser, url, init=START_PAGE):
    """A page whose first paint is counted: its project read waits until
    the probe is in place."""
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script(init + HOLD_THE_LOAD)
    pg = context.new_page()
    problems = []
    pg.on('pageerror', lambda e: problems.append('pageerror: ' + str(e)))
    pg.goto(url, wait_until='domcontentloaded')
    pg.wait_for_function("() => !!(window.canvasRenderer && window.app)")
    pg.evaluate(PROBE)
    pg.evaluate("() => window.__releaseProject()")
    pg.wait_for_function("() => window.app._initialLoadComplete === true", timeout=20000)
    return context, pg, problems


def _start_up(pg):
    return pg.evaluate("() => { const m = document.getElementById('start-page-modal');"
                       " return !!m && m.style.display === 'block'; }")


def _wait_start(pg, timeout=15000):
    pg.wait_for_function("() => { const m = document.getElementById('start-page-modal');"
                         " return !!m && m.style.display === 'block'; }", timeout=timeout)


def _wait_picker(pg, timeout=10000):
    pg.wait_for_function("() => document.getElementById('preset-picker-modal').style.display === 'block'"
                         " && window.app._pickerMode === 'startup'", timeout=timeout)


def _nothing_shown(pg, where, before=None):
    """Nothing drawn or listed since the probe last forgot. `before` is
    the (name, id) of the screen of a show this page held until the
    question was asked: its own last paints, before the new project
    arrived, are not the stand-in."""
    seen = pg.evaluate(SEEN)
    assert seen['frames'] > 0, where
    name, ident = before or (None, None)
    drawn = [d for d in seen['drawn'] if d['layer'] != name]
    listed = [r for r in seen['listed'] if r['ids'] != [ident]]
    assert drawn == [], (where, drawn[:6])
    assert listed == [], (where, listed[:6])
    assert pg.evaluate(SCREEN_INFO_EMPTY), where


def test_a_launch_draws_no_screen_before_or_under_the_start_page(e2e_server, pw_browser):
    _launch_project()
    context, pg, problems = _open(pw_browser, e2e_server)
    try:
        # the stand-in is there, as the start page's rules need it
        srv = _server_project(e2e_server)
        assert srv['is_pristine'] is True and [l['name'] for l in srv['layers']] == ['Screen1'], srv['layers']
        _wait_start(pg)
        pg.wait_for_timeout(400)
        _nothing_shown(pg, 'from the first paint to the start page')

        # New: the picker, over nothing
        pg.locator('#start-page-new').click()
        _wait_picker(pg)
        pg.wait_for_timeout(300)
        _nothing_shown(pg, 'under the picker')

        # its Cancel: back to the start page, still nothing
        pg.locator('#preset-picker-cancel').click()
        _wait_start(pg)
        pg.wait_for_timeout(300)
        _nothing_shown(pg, 'back on the start page')

        # a pick: its screen shows at once
        pg.locator('#start-page-new').click()
        _wait_picker(pg)
        pg.evaluate(PICK_PANEL_JS)
        pg.locator('#preset-picker-add').click()
        seen = settled(pg, lambda: pg.evaluate(SEEN),
                       lambda s: any(d['what'] == 'cabinet' for d in s['drawn']) and s['listed'], 10000)
        assert any(d['what'] == 'cabinet' and d['layer'] == 'Screen1' and not d['asking']
                   for d in seen['drawn']), seen['drawn'][:6]
        assert seen['listed'] and seen['listed'][-1]['rows'] == 1, seen['listed'][-3:]
        assert pg.evaluate(SCREEN_INFO_EMPTY) is False
        assert pg.evaluate("() => window.app.currentLayer && window.app.currentLayer.name") == 'Screen1'
        assert problems == [], problems
    finally:
        context.close()


def test_nothing_on_the_canvas_reaches_the_stand_in_before_the_start_page(e2e_server, pw_browser):
    """The moment between the first paint and the start page (the server's
    answer to the launch claim held here): a drag over where the stand-in
    sits and a Delete find nothing, and the start page then comes up over
    the stand-in as the server made it."""
    _launch_project()
    hold_claim = """(() => {
        const send = window.fetch;
        let open;
        const held = new Promise((resolve) => { open = resolve; });
        window.__releaseClaim = open;
        window.fetch = function (url, opts) {
            if (String(url).split('?')[0].endsWith('/api/launch/claim')) {
                return held.then(() => send.call(window, url, opts));
            }
            return send.apply(this, arguments);
        };
    })();"""
    context, pg, problems = _open(pw_browser, e2e_server, init=START_PAGE + hold_claim)
    try:
        pg.wait_for_timeout(500)
        assert not _start_up(pg)
        _nothing_shown(pg, 'before the start page')
        # where the stand-in's middle is on the screen
        spot = pg.evaluate("""() => {
            const r = window.canvasRenderer, l = window.app.project.layers[0];
            const box = r.canvas.getBoundingClientRect();
            const x = (l.offset_x + l.columns * l.cabinet_width / 2) * r.zoom + r.panX;
            const y = (l.offset_y + l.rows * l.cabinet_height / 2) * r.zoom + r.panY;
            return {x: box.left + x, y: box.top + y};
        }""")
        pg.mouse.move(spot['x'], spot['y'])
        pg.mouse.down()
        pg.mouse.move(spot['x'] + 120, spot['y'] + 80, steps=6)
        pg.mouse.up()
        pg.keyboard.press('Delete')
        pg.wait_for_timeout(300)
        _nothing_shown(pg, 'after a drag and a Delete')
        pg.evaluate("() => window.__releaseClaim()")
        _wait_start(pg)
        srv = _server_project(e2e_server)
        assert srv['is_pristine'] is True and len(srv['layers']) == 1, srv['layers']
        assert (srv['layers'][0]['offset_x'], srv['layers'][0]['offset_y']) == (0, 0), srv['layers'][0]
        # the start page stands over it, so its X empties the project
        assert pg.evaluate("() => window.app._startupTargetId") == srv['layers'][0]['id']
        pg.locator('#start-page-close').click()
        srv = settled(pg, lambda: _server_project(e2e_server), lambda p: p['layers'] == [])
        assert srv['layers'] == [], srv['layers']
        _nothing_shown(pg, 'after the X')
        assert problems == [], problems
    finally:
        context.close()


def test_a_page_that_joins_and_a_reload_draw_no_stand_in(e2e_server, pw_browser):
    _launch_project()
    first, pg, problems = _open(pw_browser, e2e_server)
    second = None
    try:
        _wait_start(pg)
        # another tab while the question is open: its start page, over nothing
        second, other, other_problems = _open(pw_browser, e2e_server)
        _wait_start(other)
        other.wait_for_timeout(300)
        _nothing_shown(other, 'on the page that joined')
        # the launch page reloaded with its start page up
        pg.reload(wait_until='domcontentloaded')
        pg.wait_for_function("() => !!(window.canvasRenderer && window.app)")
        pg.evaluate(PROBE)
        pg.evaluate("() => window.__releaseProject()")
        pg.wait_for_function("() => window.app._initialLoadComplete === true", timeout=20000)
        _wait_start(pg)
        pg.wait_for_timeout(300)
        _nothing_shown(pg, 'after the reload')
        assert problems == [] and other_problems == [], (problems, other_problems)
    finally:
        if second is not None:
            second.close()
        first.close()


def test_file_new_shows_the_picker_over_nothing(e2e_server, pw_browser):
    # a show somebody made, saved: File > New asks nothing first
    _launch_project()
    import routes_project
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    req = urllib.request.Request(e2e_server + '/api/layer/add', method='POST',
                                 data=json.dumps({'name': 'Wall', 'columns': 4, 'rows': 3,
                                                  'cabinet_width': 128, 'cabinet_height': 128}).encode('utf-8'),
                                 headers={'Content-Type': 'application/json'})
    with opener.open(req, timeout=10) as reply:
        assert reply.status == 200
        wall = json.loads(reply.read().decode('utf-8'))['id']
    routes_project.set_project_unsaved(False)
    context, pg, problems = _open(pw_browser, e2e_server, init=PICKER)
    try:
        seen = settled(pg, lambda: pg.evaluate(SEEN), lambda s: s['listed'] and s['drawn'])
        assert seen['listed'] and seen['drawn'], 'the show is drawn and listed'
        pg.evaluate(FORGET)
        pg.locator('#menu-bar .menu-item[data-menu="file"]').click()
        pg.wait_for_timeout(150)
        pg.locator('#menu-file .menu-option[data-action="new"]').click()
        _wait_picker(pg)
        srv = _server_project(e2e_server)
        assert srv['is_pristine'] is True and len(srv['layers']) == 1, srv['layers']
        pg.wait_for_timeout(300)
        _nothing_shown(pg, 'under the File > New picker', before=('Wall', wall))
        # its Cancel: an empty project
        pg.locator('#preset-picker-cancel').click()
        srv = settled(pg, lambda: _server_project(e2e_server), lambda p: p['layers'] == [])
        assert srv['layers'] == [], srv['layers']
        _nothing_shown(pg, 'after the Cancel', before=('Wall', wall))
        assert problems == [], problems
    finally:
        context.close()

"""The Data map keeps its plan through a pan; a pick off the Power tab waits.

Two speed-ups, each with what must not go stale:

  - a Data redraw walked every screen's ports (calculatePortAssignments) and
    measured its long jumpers (jumperLongLinkMap) on every frame of a pan,
    a zoom or a hover. A render that moves only the view (renderView, from
    the pan, the wheel, the zoom buttons and the Alt highlight) now draws
    from the plan the last full render made (canvas-data.js _dataPlan).
    Every other render plans afresh, and a view render does too once the
    world it was made in has changed: the history moved, a screen's
    fields or cabinets changed, the processors, cards or ports did, the
    show's unit or the jumper settings did;
  - picking a screen rebuilt the whole power plan for the Power panel
    (updatePowerCapacityDisplay, with its breaker checks and a tray
    rebuild) on every tab. Off the Power tab the figures now wait until
    the panel shows (app-screen-info.js _loadPickToInputs), and a pick
    that moves to another canvas draws once, not twice.

Counted with wrappers, never timed: the plan is walked on a full render
and not on a pan or a zoom; an edit by any road shows on the next view
render exactly as a full render draws it (the two canvases are compared
byte for byte); the Power panel reads what a fresh pass reads, picked on
the Power tab or picked elsewhere and opened after.

Run locally:
    python -m pytest tests/test_data_view_cache.py -v --browser chromium
"""

import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Wall A (Canvas 1): 8 x 4 cabinets of 256 x 256 on a Brompton SX40, its
# ports in order on the boxes with 25' cables, data cable tags on - four
# ports of a row each at 60 Hz. Wall B (Canvas 2): 6 x 4 at 110 V on an
# Edison breakout behind a 30 A breaker, which the Power panel calls OVER.
SEED_JS = replaces_show(r"""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const app = window.app;
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits;
    proj.canvases = proj.canvases.slice(0, 1);
    Object.assign(proj.canvases[0], {name: 'One', raster_width: 4096, raster_height: 2160,
        show_raster_width: 4096, show_raster_height: 2160});
    const c1 = proj.canvases[0].id;
    proj.active_canvas_id = c1;
    proj.raster_width = 4096; proj.raster_height = 2160;
    proj.show_raster_width = 4096; proj.show_raster_height = 2160;
    await j('PUT', '/api/project', proj);
    const a = await j('POST', '/api/layer/add', {name: 'Wall A', columns: 8, rows: 4,
        cabinet_width: 256, cabinet_height: 256, offset_x: 0, offset_y: 0, canvas_id: c1});
    await j('PUT', `/api/layer/${a.id}`, {processorType: 'brompton', bitDepth: 8, frameRate: 60,
        flowPattern: 'tl-h', showDataCableTags: true, dataFlowLabelSize: 40,
        panelWatts: 200, powerVoltage: 208, powerAmperage: 20});
    let st = await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name: 'A SX40'});
    const proc = st.processors[st.processors.length - 1];
    const card = proc.slots[0].card;
    for (let i = 0; i < card.cvts.length; i++) {
        const r1 = await j('PUT', `/api/processors/${proc.id}/cvts/${card.cvts[i].id}`,
                           {name: `A ${'ABCD'[i]}`});
        const box = (r1.resolved || []).find(p => p.id === proc.id).slots[0].card.cvts[i];
        const pc = {};
        for (const p of box.ports || []) pc[String(p.number)] = {ft: 25, connector: 'ethercon'};
        await j('PUT', `/api/processors/${proc.id}/cvts/${card.cvts[i].id}`, {portCables: pc});
    }
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
        {layerId: String(a.id), cardId: card.id}, null, 'Fill Ports In Order');
    const c2 = (await j('POST', '/api/canvas', {name: 'Two', raster_width: 3840, raster_height: 2160,
        show_raster_width: 3840, show_raster_height: 2160})).active_canvas_id;
    const b = await j('POST', '/api/layer/add', {name: 'Wall B', columns: 6, rows: 4,
        cabinet_width: 128, cabinet_height: 128, offset_x: 0, offset_y: 0, canvas_id: c2});
    await j('PUT', `/api/layer/${b.id}`, {processorType: 'brompton', panelWatts: 300,
        powerVoltage: 110, powerAmperage: 30, powerBreakoutType: 'soca-edison'});
    await j('PUT', `/api/canvas/${c1}/active`);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('data_view_cache_seed');
    app.project.active_canvas_id = c1;
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    const A = app.project.layers.find(l => l.name === 'Wall A');
    app.selectLayer(A);
    app.syncRasterFromProject();
    app.renderLayers();
    window.canvasRenderer.render();
    window.canvasRenderer.fitToView();
    if (typeof app._flushPendingSaveState === 'function') app._flushPendingSaveState();
    return {a: A.id, b: app.project.layers.find(l => l.name === 'Wall B').id, c1, c2,
            proc: proc.id, cvt: card.cvts[0].id};
}""")

# Counters on the page: the two plans, the Power figures, the breaker
# checks and the main canvas's renders. Own properties on the app shadow
# its methods; `off` takes them away again.
COUNT_JS = r"""() => {
    const app = window.app, R = window.canvasRenderer;
    if (window.__dvc) window.__dvc.off();
    const c = window.__dvc = {n: {}, undo: []};
    const wrap = (obj, name, key) => {
        const own = Object.prototype.hasOwnProperty.call(obj, name);
        const f = obj[name];
        obj[name] = function (...args) { c.n[key] = (c.n[key] || 0) + 1; return f.apply(this, args); };
        c.undo.push(() => { if (own) obj[name] = f; else delete obj[name]; });
    };
    wrap(app, 'calculatePortAssignments', 'ports');
    wrap(app, 'jumperLongLinkMap', 'jumpers');
    wrap(app, 'updatePowerCapacityDisplay', 'figures');
    wrap(app, 'breakerOverChecks', 'breakers');
    wrap(R, 'render', 'renders');
    c.reset = () => { c.n = {}; };
    c.get = () => Object.assign({ports: 0, jumpers: 0, figures: 0, breakers: 0, renders: 0}, c.n);
    c.off = () => { c.undo.reverse().forEach(f => f()); c.undo = []; };
    return true;
}"""

READOUT_JS = r"""() => {
    const ids = ['power-watts-per-circuit', 'power-panels-per-circuit', 'power-circuits-required',
                 'power-total-amps-1ph', 'power-total-amps-3ph', 'power-amperage-over',
                 'power-amperage-usable', 'power-panel-watts-note'];
    return Object.fromEntries(ids.map(id => {
        const el = document.getElementById(id);
        return [id, el ? [el.textContent, el.title || '', el.style.display] : null];
    }));
}"""

SNAP_JS = "() => window.canvasRenderer.canvas.toDataURL('image/png')"


def _cancelled(route):
    route.fulfill(status=200, content_type='application/json',
                  body=json.dumps({'ok': False, 'cancelled': True}))


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    # No real Windows dialog may open on the owner's desktop.
    for path in ('save-file', 'open-file', 'select-directory'):
        pg.route(f'**/api/native-dialog/{path}', _cancelled)
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg, errors
    context.close()


def _tab(pg, mode):
    pg.locator(f'#view-tabs .view-tab[data-mode="{mode}"]').click()
    pg.wait_for_timeout(250)


def _seed(pg, view):
    _tab(pg, 'pixel-map')
    ids = pg.evaluate(SEED_JS)
    pg.wait_for_timeout(400)
    if view != 'pixel-map':
        _tab(pg, view)
    pg.evaluate("() => { window.canvasRenderer.fitToView(); window.canvasRenderer.render(); }")
    pg.evaluate(COUNT_JS)
    return ids


def _counts(pg):
    return pg.evaluate("() => window.__dvc.get()")


def _reset(pg):
    pg.evaluate("() => window.__dvc.reset()")


def _select(pg, layer_id):
    pg.evaluate("(id) => window.app.selectLayer(window.app.project.layers.find(l => l.id === id))", layer_id)
    pg.wait_for_timeout(250)


def _pan_and_zoom(pg):
    box = pg.locator('#main-canvas').bounding_box()
    cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    pg.mouse.move(cx, cy)
    pg.mouse.down(button='middle')
    for i in range(1, 6):
        pg.mouse.move(cx + i * 12, cy + i * 6)
    pg.mouse.up(button='middle')
    for dy in (-100, -100, 100, 100):
        pg.mouse.wheel(0, dy)
        pg.wait_for_timeout(30)
    pg.evaluate("() => { window.canvasRenderer.zoomIn(); window.canvasRenderer.zoomOut(); }")
    pg.wait_for_timeout(100)


def test_a_pan_or_zoom_draws_from_the_plan(page):
    pg, errors = page
    ids = _seed(pg, 'data-flow')
    try:
        _reset(pg)
        pg.evaluate("() => window.canvasRenderer.render()")
        full = _counts(pg)
        assert full['ports'] >= 1 and full['jumpers'] >= 1, \
            f'a full render walks the ports and measures the jumpers: {full}'

        _reset(pg)
        view = pg.evaluate("() => window.canvasRenderer.viewKey()")
        _pan_and_zoom(pg)
        moved = _counts(pg)
        assert pg.evaluate("() => window.canvasRenderer.viewKey()") != view, 'the view moved'
        assert moved['renders'] >= 8, f'every pan step and wheel tick drew: {moved}'
        assert moved['ports'] == 0 and moved['jumpers'] == 0, \
            f'a pan, a wheel and the zoom buttons drew from the plan: {moved}'

        # A pan after a full render the plan was dropped for (another
        # screen picked) walks once, then not again.
        _select(pg, ids['a'])
        _reset(pg)
        _pan_and_zoom(pg)
        assert _counts(pg)['ports'] == 0
        assert not errors, errors
    finally:
        pg.evaluate("() => window.__dvc.off()")


# Each edit is made with no render after it, then the canvas is drawn by a
# view render and by a full render at the same view: the two must be the
# same bytes, and differ from the map before the edit where the edit shows.
EDITS = {
    # a port: twice the frame rate, half the pixels a port: eight ports
    'port': ("(A) => { A.frameRate = 120; }", "(A) => { A.frameRate = 60; }", True),
    # a cabinet hidden mid-run: the run jumps it on a long jumper, tagged
    'jumper': ("(A) => { A.panels.find(p => p.row === 0 && p.col === 3).hidden = true; }",
               "(A) => { A.panels.find(p => p.row === 0 && p.col === 3).hidden = false; }", True),
    # the screen's jumper lengths (short links: not on the map)
    'jumper-length': ("(A) => { A.dataJumpV = 7; A.dataJumpH = 9; }",
                      "(A) => { delete A.dataJumpV; delete A.dataJumpH; }", False),
    # the jumper preferences, as the Preferences page stores them
    'jumper-preference': (
        "(A) => { window.__dvcPrefs = window.app._serverPreferences;"
        " window.app._serverPreferences = Object.assign({}, window.__dvcPrefs || {},"
        " {dataJumpLength: 6, dataJumpLengthH: 6}); }",
        "(A) => { window.app._serverPreferences = window.__dvcPrefs; }", False),
    # the processors: the box's name the binder and the tray read
    'card': ("(A) => { const c = window.app.project.processors[0].slots[0].card;"
             " window.__dvcCard = c.cvts[0].name; c.cvts[0].name = 'Renamed'; }",
             "(A) => { window.app.project.processors[0].slots[0].card.cvts[0].name = window.__dvcCard; }",
             False),
    # locked
    'lock': ("(A) => { A.locked = true; }", "(A) => { A.locked = false; }", False),
}


@pytest.mark.parametrize('kind', list(EDITS))
def test_an_edit_shows_on_the_next_view_render(page, kind):
    pg, errors = page
    ids = _seed(pg, 'data-flow')
    make, undo, shows = EDITS[kind]
    run = """async ([id, fn]) => {
        const A = window.app.project.layers.find(l => l.id === id);
        (0, eval)(fn)(A);
    }"""
    try:
        before = pg.evaluate(SNAP_JS)
        _reset(pg)
        pg.evaluate(run, [ids['a'], make])
        pg.evaluate("() => window.canvasRenderer.renderView()")
        viewed = pg.evaluate(SNAP_JS)
        walked = _counts(pg)
        pg.evaluate("() => window.canvasRenderer.render()")
        full = pg.evaluate(SNAP_JS)
        assert viewed == full, f'{kind}: the view render drew a stale map'
        assert walked['ports'] >= 1, f'{kind}: the view render planned afresh: {walked}'
        if shows:
            assert viewed != before, f'{kind}: the edit shows on the map'
        pg.evaluate(run, [ids['a'], undo])
        pg.evaluate("() => window.canvasRenderer.renderView()")
        back = pg.evaluate(SNAP_JS)
        pg.evaluate("() => window.canvasRenderer.render()")
        assert back == pg.evaluate(SNAP_JS) == before, f'{kind}: put back, the map is what it was'
        assert not errors, errors
    finally:
        pg.evaluate("() => window.__dvc.off()")


def test_a_port_cable_and_an_undo_show_on_the_next_pan(page):
    """By the real roads: a box port's cable changed through the API and
    read back (the tag reads the new length), then an edit undone."""
    pg, errors = page
    ids = _seed(pg, 'data-flow')
    try:
        before = pg.evaluate(SNAP_JS)
        pg.evaluate("""async ([procId, cvtId]) => {
            const j = (method, url, body) => fetch(url, {method,
                headers: {'Content-Type': 'application/json'},
                body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
            const app = window.app;
            const pc = {};
            for (let n = 1; n <= 16; n++) pc[String(n)] = {ft: 50, connector: 'ethercon'};
            await j('PUT', `/api/processors/${procId}/cvts/${cvtId}`, {portCables: pc});
            app.project = await j('GET', '/api/project');
            await app.refreshProcessors();
            await app.refreshPortAssignment();
        }""", [ids['proc'], ids['cvt']])
        pg.wait_for_timeout(300)
        _pan_and_zoom(pg)
        viewed = pg.evaluate(SNAP_JS)
        pg.evaluate("() => window.canvasRenderer.render()")
        assert viewed == pg.evaluate(SNAP_JS), 'the pan drew the cables as they are now'

        # an edit taken into history, then undone, then a pan
        pg.evaluate("() => window.canvasRenderer.fitToView()")
        pg.evaluate("() => window.app.saveState('Port Cables')")
        pg.evaluate("""(id) => {
            const app = window.app;
            const A = app.project.layers.find(l => l.id === id);
            A.frameRate = 120;
            app.saveState('Set Frame Rate');
            window.canvasRenderer.render();
        }""", ids['a'])
        edited = pg.evaluate(SNAP_JS)
        pg.evaluate("() => window.app.undo()")
        pg.wait_for_timeout(400)
        _pan_and_zoom(pg)
        pg.evaluate("() => window.canvasRenderer.fitToView()")
        pg.evaluate("() => window.canvasRenderer.renderView()")
        viewed = pg.evaluate(SNAP_JS)
        pg.evaluate("() => window.canvasRenderer.render()")
        assert viewed == pg.evaluate(SNAP_JS) != edited, 'the undone edit is gone from the pan'
        assert pg.evaluate("(id) => window.app.project.layers.find(l => l.id === id).frameRate",
                           ids['a']) == 60
        assert before  # drawn
        assert not errors, errors
    finally:
        pg.evaluate("() => window.__dvc.off()")


def _fresh_readout(pg):
    """What the Power panel reads after a pass of its own, run now."""
    pg.evaluate("() => { window.app.updatePowerCapacityDisplay(); }")
    return pg.evaluate(READOUT_JS)


def test_a_pick_on_the_power_tab_shows_its_figures_and_warnings(page):
    pg, errors = page
    ids = _seed(pg, 'power')
    try:
        _reset(pg)
        _select(pg, ids['b'])
        n = _counts(pg)
        assert n['figures'] >= 1 and n['breakers'] >= 1, f'the panel is on screen: {n}'
        rb = pg.evaluate(READOUT_JS)
        assert rb['power-amperage-over'][0].startswith('OVER'), rb
        assert rb['power-amperage-over'][2] != 'none', rb
        assert rb == _fresh_readout(pg), 'the pick shows what a fresh pass shows'

        _select(pg, ids['a'])
        ra = pg.evaluate(READOUT_JS)
        assert ra['power-amperage-over'][2] == 'none', ra
        assert ra != rb, 'the two walls read differently'
        assert ra == _fresh_readout(pg)
        assert pg.evaluate("() => window.app._powerFiguresWaiting") is False
        assert not errors, errors
    finally:
        pg.evaluate("() => window.__dvc.off()")


@pytest.mark.parametrize('elsewhere', ['pixel-map', 'data-flow'])
def test_power_opened_after_a_pick_elsewhere_shows_fresh_figures(page, elsewhere):
    pg, errors = page
    ids = _seed(pg, 'power')
    try:
        _select(pg, ids['b'])
        rb = pg.evaluate(READOUT_JS)
        _select(pg, ids['a'])
        ra = pg.evaluate(READOUT_JS)
        assert ra != rb

        _tab(pg, elsewhere)
        _select(pg, ids['a'])
        _reset(pg)
        _select(pg, ids['b'])
        n = _counts(pg)
        assert n['figures'] == 0 and n['breakers'] == 0, \
            f'a pick with the Power panel hidden leaves its figures: {n}'
        assert pg.evaluate("() => window.app._powerFiguresWaiting") is True
        # the panel, hidden, still reads Wall A
        assert pg.evaluate(READOUT_JS) == ra

        _tab(pg, 'power')
        assert pg.evaluate(READOUT_JS) == rb, 'Power opens on the picked wall\'s figures'
        assert pg.evaluate("() => window.app._powerFiguresWaiting") is False
        assert pg.evaluate(READOUT_JS) == _fresh_readout(pg)
        assert not errors, errors
    finally:
        pg.evaluate("() => window.__dvc.off()")


@pytest.mark.parametrize('view', ['pixel-map', 'data-flow', 'power'])
def test_a_pick_on_another_canvas_draws_once(page, view):
    pg, errors = page
    ids = _seed(pg, view)
    try:
        for target, canvas in ((ids['b'], ids['c2']), (ids['a'], ids['c1'])):
            _reset(pg)
            _select(pg, target)
            assert pg.evaluate("() => window.app.project.active_canvas_id") == canvas
            n = _counts(pg)
            assert n['renders'] == 1, f'one pick, one draw: {n}'
        assert not errors, errors
    finally:
        pg.evaluate("() => window.__dvc.off()")


def test_the_data_tray_is_not_left_behind_by_a_pick(page):
    """The Data tray used to be rebuilt behind every pick by the Power
    figures; it does not follow the pick, so what it shows after one is
    what a fresh build shows."""
    pg, errors = page
    ids = _seed(pg, 'data-flow')
    try:
        for target in (ids['b'], ids['a']):
            _select(pg, target)
            pg.wait_for_timeout(200)
            shown = pg.evaluate("() => document.getElementById('hardware-dock-body').innerHTML")
            pg.evaluate("() => window.app.renderHardwareDock()")
            assert shown == pg.evaluate("() => document.getElementById('hardware-dock-body').innerHTML")
            assert shown.strip(), 'the tray is drawn'
        assert not errors, errors
    finally:
        pg.evaluate("() => window.__dvc.off()")


def test_the_view_render_is_wired_where_only_the_view_moves():
    """The pan, the wheel, the zoom buttons and the Alt highlight draw by
    renderView; nothing else does, so every other render plans afresh."""
    js = os.path.join(os.path.dirname(HERE), 'src', 'static', 'js')
    seen = {}
    for name in sorted(os.listdir(js)):
        if name.endswith('.js'):
            with open(os.path.join(js, name), encoding='utf-8') as fh:
                n = fh.read().count('.renderView()')
            if n:
                seen[name] = n
    assert seen == {'canvas-input.js': 3, 'canvas.js': 3, 'app-run-overrides.js': 1}, seen

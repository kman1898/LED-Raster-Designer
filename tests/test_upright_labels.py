"""Writing on a turned screen reads upright, unless the screen's "Turn
labels with the screen" tick is on (owner, 2026-12-01: "by default we want
them to not rotate but we should have the option to rotate them if we so
choose").

A screen's rotation turns its picture: the cabinets, borders, runs, bars
and the bracket lines. Its writing keeps its spot on the turned screen and
reads the right way up, on every tab and in everything drawn from the same
renderer:

* every piece of type the renderer puts down for a turned screen stands
  upright on the page at 90, 180 and 270, and a rotation the app does not
  turn by (45, or -90 and 450, which are 270 and 90) draws the same way;
* the name, the info bar, a Cabinet ID, a Module ID, a multi's band and its
  leg marks each stand upright, and with the tick on each turns with the
  screen by its rotation;
* on a Back view the type still reads, never mirrored;
* the Cabinet IDs ride their cabinets, fitted to them as drawn, and a long
  name wraps to the width the turned screen has on the page;
* a dragged name moves under the pointer on a turned screen, keeps its spot
  on the screen when the tick goes on, and Reset position puts it back;
* the tick in Screen Info writes that field alone to every selected screen,
  shows a mixed selection as mixed, and a locked screen refuses it;
* the tick is saved: it survives a reload, an undo takes it back, and a
  copy, a paste and a duplicate carry it;
* the binder's Data sheet and the SVG export draw what the tab draws.

Run locally (the venv python, through the repo's runner):
    scripts/run_tests.py --files tests/test_upright_labels.py
"""

import json
import math
import os
import re
import sys
import xml.etree.ElementTree as ET

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, settled  # noqa: E402

TURNS = [90, 180, 270]
# Rotations a file may hold that the app does not turn by, or that are
# another way of writing a quarter turn.
ODD = [45, -90, 450]
VIEWS = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging', 'idm']
SVG_NS = {'svg': 'http://www.w3.org/2000/svg'}
# Short enough to stay one line on the turned screen's 192 px width.
NAME = 'TWALL'
LOCK_MSG = 'locked. Unlock'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _cancelled(route):
    route.fulfill(status=200, content_type='application/json',
                  body=json.dumps({'ok': False, 'cancelled': True}))


# One 1920 x 1080 canvas. TURNED WALL: 4 x 2 wide cabinets (192 x 96) in
# its middle, every label switch on, on a soca of the distro SR with its
# brackets shown and on an H9's card. Turned a quarter it is 192 wide and
# 768 tall on the page, still inside the raster. SECOND: a small screen in
# the top left corner, for the multi-select checks.
SEED_JS = """async (name) => {
    const app = window.app, r = window.canvasRenderer;
    if (typeof app._layerSavesSettled === 'function') await app._layerSavesSettled();
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(x => x.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits; delete proj.binder;
    delete proj.groupNameDisplay; delete proj.groupNameDisplayByView;
    const base = proj.canvases[0];
    proj.canvases = [Object.assign({}, base, {id: 'c1', name: 'Main', workspace_x: 0, workspace_y: 0,
        raster_width: 1920, raster_height: 1080, show_raster_width: 1920, show_raster_height: 1080,
        data_flow_perspective: 'front', power_perspective: 'front'})];
    proj.active_canvas_id = 'c1';
    await j('PUT', '/api/project', proj);
    const look = {show_numbers: true, showLabelName: true, showLabelSizePx: true, showLabelInfo: true,
        showLabelSizePxShowLook: true, showDataFlowPortInfo: true, showPowerCircuitInfo: true,
        showLabelNameDataFlow: true, showLabelNamePower: true,
        powerVoltage: 208, powerAmperage: 20, panelWatts: 1000, powerFlowPattern: 'tl-v',
        powerOrganized: true, flowPattern: 'tl-h', processorType: 'novastar-armor'};
    const l = await j('POST', '/api/layer/add', Object.assign({name, offset_x: 640, offset_y: 300,
        columns: 4, rows: 2, cabinet_width: 192, cabinet_height: 96, canvas_id: 'c1'}, look));
    await j('PUT', `/api/layer/${l.id}`, Object.assign({showOffsetX: 640, showOffsetY: 300}, look));
    const s = await j('POST', '/api/layer/add', Object.assign({name: 'SECOND', offset_x: 0, offset_y: 0,
        columns: 2, rows: 2, cabinet_width: 192, cabinet_height: 96, canvas_id: 'c1'}, look));
    await j('PUT', `/api/layer/${s.id}`, Object.assign({showOffsetX: 0, showOffsetY: 0}, look));
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('upright_labels_seed');
    app.project.active_canvas_id = 'c1';
    app.project.idmField = {color: '#ffffff', border: 'none', moduleIds: true};
    const wall = app.project.layers.find(x => x.id === l.id);
    app.selectLayer(wall);
    const d = app.addDistro({name: 'SR'});
    app.setSocaDistro(wall, 1, d.id); app.setSocaNumber(wall, 1, 1); app.setSocaLength(wall, 1, '100');
    wall.showSocaBrackets = true;
    app.updateLayers([wall]);
    await Promise.all([...(app._inflightLayerPuts || [])]);
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                                 {layerId: String(l.id), cardId});
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.syncRasterFromProject();
    app.renderLayers();
    app.updateUI();
    app.resetHistory('Upright Labels Seed');
    r.zoom = 0.75; r.panX = 20; r.panY = 20;
    r.render();
    return {wall: l.id, second: s.id};
}"""

# Every fillText / strokeText on the renderer's canvas (the working canvas,
# or the binder's map bitmap while it paints) while window.__ftLog is an
# array, with the transform it was drawn under.
SPY_JS = """() => {
    if (window.__ftSpy) return;
    const P = CanvasRenderingContext2D.prototype;
    for (const name of ['fillText', 'strokeText']) {
        const orig = P[name];
        P[name] = function (t, x, y, ...rest) {
            if (window.__ftLog && this.canvas === window.canvasRenderer.canvas) {
                const m = this.getTransform();
                const p = m.transformPoint(new DOMPoint(x, y));
                window.__ftLog.push({t: String(t), a: m.a, b: m.b, c: m.c, d: m.d, x: p.x, y: p.y,
                                     font: this.font});
            }
            return orig.call(this, t, x, y, ...rest);
        };
    }
    window.__ftSpy = true;
}"""

TOASTS_JS = """() => {
    if (window.__toastSpy) return;
    window.__toastSpy = true;
    window.__toasts = [];
    const app = window.app, orig = app._toast;
    app._toast = function (msg) {
        window.__toasts.push(String(msg));
        return orig.apply(this, arguments);
    };
}"""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');"
        "localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    pg = context.new_page()
    for path in ('save-file', 'open-file', 'select-directory'):
        pg.route(f'**/api/native-dialog/{path}', _cancelled)
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.evaluate("() => { const s = document.querySelector('#start-page'); if (s) s.style.display = 'none'; }")
    ids = pg.evaluate(SEED_JS, NAME)
    pg.evaluate(SPY_JS)
    pg.evaluate(TOASTS_JS)
    pg.wait_for_timeout(500)
    yield pg, ids, errors
    context.close()


def _reset(pg, ids):
    """The wall back as seeded: unturned, the tick off, unlocked, front
    views, both screens' labels at home, the wall alone selected and SECOND
    hidden (it is drawn only where a test shows it), magnetic snap off."""
    pg.evaluate("""async (ids) => {
        const app = window.app, r = window.canvasRenderer;
        const settle = async () => {
            if (typeof app._layerSavesSettled === 'function') await app._layerSavesSettled();
            await Promise.all([...(app._inflightLayerPuts || [])]);
        };
        // a save still on its way would bring an old value back
        await settle();
        r.magneticSnap = false;
        const both = [ids.wall, ids.second].map(id => app.project.layers.find(x => x.id === id));
        for (const l of both) {
            l.rotation = 0; l.locked = false; l.rotateLabels = false;
            l.visible = l.id === ids.wall;
            l.cabinetIdPosition = 'center';
            for (const k of Object.keys(l)) {
                if (/^screenNameOffset/.test(k)) l[k] = 0;
                if (/^(labelLinesOffset|labelInfoOffset)/.test(k)) l[k] = null;
            }
        }
        app.updateLayers(both);
        await settle();
        const c = app.project.canvases.find(x => x.id === 'c1');
        c.data_flow_perspective = 'front'; c.power_perspective = 'front';
        app.setSelectedLayersByIds([ids.wall], ids.wall);
        window.__toasts = [];
        r.zoom = 0.75; r.panX = 20; r.panY = 20;
        r.render();
    }""", ids)


def _view(pg, view):
    pg.evaluate("""(view) => {
        const r = window.canvasRenderer;
        const tab = document.querySelector(`[data-mode="${view}"]`);
        if (tab && r.viewMode !== view) tab.click();
    }""", view)
    pg.wait_for_function("(v) => window.canvasRenderer.viewMode === v", arg=view)


# The wall turned `deg` (the tick as given) and shown on `view`, drawn once
# with the spy and the label registry on: what was written and the boxes.
DRAW_JS = """([id, deg, tick, pos, back]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.id === id);
    l.rotation = deg;
    l.rotateLabels = tick;
    l.cabinetIdPosition = pos;
    const c = app.project.canvases.find(x => x.id === 'c1');
    c.data_flow_perspective = back ? 'back' : 'front';
    c.power_perspective = back ? 'back' : 'front';
    r.zoom = 0.75; r.panX = 20; r.panY = 20;
    window.__ftLog = [];
    r.startLabelProbe();
    let boxes;
    try { r.render(); } finally { boxes = r.endLabelProbe(); }
    const texts = window.__ftLog;
    window.__ftLog = null;
    const foot = r.getLayerFootprintBounds(l);
    return {view: r.viewMode, texts, boxes, zoom: r.zoom,
            foot: {x: foot.x * r.zoom + r.panX, y: foot.y * r.zoom + r.panY,
                   w: foot.width * r.zoom, h: foot.height * r.zoom}};
}"""


def _draw(pg, ids, view, deg, tick=False, pos='center', back=False):
    _view(pg, view)
    return pg.evaluate(DRAW_JS, [ids['wall'], deg, tick, pos, back])


def _upright(t):
    return abs(t['b']) < 1e-6 and abs(t['c']) < 1e-6 and t['a'] > 0 and t['d'] > 0


def _turn_of(t):
    """The turn (degrees, 0 to 360) the type was drawn under."""
    return round(math.degrees(math.atan2(t['b'], t['a']))) % 360


def _not_upright(out):
    return ['%r a=%.3f b=%.3f c=%.3f d=%.3f' % (t['t'], t['a'], t['b'], t['c'], t['d'])
            for t in out['texts'] if t['t'].strip() and not _upright(t)]


@pytest.fixture()
def turned(page):
    pg, ids, errors = page
    _reset(pg, ids)
    errors.clear()
    yield pg, ids, errors
    _reset(pg, ids)
    _view(pg, 'pixel-map')


# ── upright by default ──────────────────────────────────────────────────

@pytest.mark.parametrize('deg', TURNS + ODD)
@pytest.mark.parametrize('view', VIEWS)
def test_every_label_on_a_turned_screen_reads_upright(turned, view, deg):
    """Every piece of type a turned screen's tab draws stands upright, the
    screen's name among it, at a quarter turn and at a rotation the app
    does not turn by."""
    pg, ids, errors = turned
    out = _draw(pg, ids, view, deg)
    assert out['view'] == view, out['view']
    written = [t['t'] for t in out['texts']]
    assert written, 'nothing written on %s' % view
    if view != 'idm':
        assert NAME in written, (view, written[:20])
    else:
        assert any(re.fullmatch(r'[A-Z]+\d+', t) for t in written), written[:20]
    bad = _not_upright(out)
    assert not bad, '%s at %d: turned type:\n%s' % (view, deg, '\n'.join(bad[:20]))
    assert errors == []


# Each kind of writing, found by its text on its tab.
KINDS = {
    'name': ('pixel-map', lambda t: t == NAME),
    'info bar': ('pixel-map', lambda t: t.startswith('4 Columns') or 'Resolution:' in t),
    'Cabinet ID': ('cabinet-id', lambda t: t == 'A1'),
    'Module ID': ('idm', lambda t: re.fullmatch(r'[A-Z]+\d+', t) is not None),
    'multi band': ('power', lambda t: t.startswith('SR') and t.endswith('A')),
    'leg mark': ('power', lambda t: re.fullmatch(r'L\d', t) is not None),
    'port line': ('data-flow', lambda t: 'Ports' in t or 'Mains' in t),
}


@pytest.mark.parametrize('deg', TURNS)
@pytest.mark.parametrize('kind', list(KINDS))
def test_each_kind_stands_upright_and_the_tick_turns_it(turned, kind, deg):
    """The name, the info bar, a Cabinet ID, a Module ID, a multi's band and
    leg mark and the port line: upright by default; with the screen's tick
    on, turned with the screen by its rotation."""
    pg, ids, errors = turned
    view, match = KINDS[kind]
    up = [t for t in _draw(pg, ids, view, deg)['texts'] if match(t['t'])]
    assert up, '%s: no %s drawn' % (view, kind)
    assert all(_upright(t) for t in up), (kind, deg, up[:4])
    with_it = [t for t in _draw(pg, ids, view, deg, tick=True)['texts'] if match(t['t'])]
    assert with_it, '%s: no %s drawn with the tick on' % (view, kind)
    assert all(_turn_of(t) == deg for t in with_it), (kind, deg, with_it[:4])
    assert errors == []


@pytest.mark.parametrize('deg', TURNS)
@pytest.mark.parametrize('view', ['data-flow', 'power'])
def test_a_back_view_still_reads(turned, view, deg):
    """On a Back view a turned screen's type is upright and never mirrored."""
    pg, ids, errors = turned
    out = _draw(pg, ids, view, deg, back=True)
    assert NAME in [t['t'] for t in out['texts']]
    bad = _not_upright(out)
    assert not bad, '%s back at %d:\n%s' % (view, deg, '\n'.join(bad[:20]))
    assert errors == []


def test_the_power_labels_stand_off_the_screen_on_a_quarter_turn(turned):
    """Turned a quarter, a multi's band stands upright beside the screen
    as drawn, clear of its cabinets, and its leg marks between the band
    and the cabinets."""
    pg, ids, errors = turned
    for deg in (90, 270):
        out = _draw(pg, ids, 'power', deg)
        band = [b for b in out['boxes'] if b['kind'] == 'band']
        legs = [b for b in out['boxes'] if b['kind'] == 'rulerLabel']
        assert band and legs, (deg, len(band), len(legs))
        # the wall as drawn, in the bitmap's pixels
        x1 = out['foot']['x']
        x2 = x1 + out['foot']['w']
        for b in band + legs:
            # wider than tall: the band reads across the page
            if b in band:
                assert b['w'] > b['h'], (deg, b)
            clear = b['x'] + b['w'] <= x1 + 0.5 or b['x'] >= x2 - 0.5
            assert clear, ('over the cabinets', deg, b, x1, x2)
    assert errors == []


# ── fit ─────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('pos', ['center', 'top-left'])
@pytest.mark.parametrize('deg', [0] + TURNS)
def test_cabinet_ids_ride_their_cabinets_upright(turned, deg, pos):
    """Each id lies inside the cabinet it names as drawn, noted the way its
    upright ink lands: "A1" is wider than tall in a turned screen too. A
    top-left id sits at the drawn cabinet's top-left."""
    pg, ids, errors = turned
    out = _draw(pg, ids, 'cabinet-id', deg, pos=pos)
    cabs = {b['text']: b for b in out['boxes'] if b['kind'] == 'cabinet' and b['text']}
    mine = [b for b in out['boxes'] if b['kind'] == 'cabinetId']
    ids_ = [b for b in mine if b['text'] in cabs]
    assert len(ids_) >= 8, (len(ids_), len(cabs))
    for b in ids_:
        home = cabs[b['text']]
        assert b['w'] > b['h'], ('id noted turned', deg, b)
        assert (b['x'] >= home['x'] - 0.5 and b['y'] >= home['y'] - 0.5
                and b['x'] + b['w'] <= home['x'] + home['w'] + 0.5
                and b['y'] + b['h'] <= home['y'] + home['h'] + 0.5), ('id leaves its cabinet', deg, b, home)
        if pos == 'top-left':
            assert b['x'] - home['x'] < home['w'] * 0.25, ('not at the left', deg, b, home)
            assert b['y'] - home['y'] < home['h'] * 0.25, ('not at the top', deg, b, home)
    assert errors == []


@pytest.mark.parametrize('deg', [90, 270])
def test_a_long_name_and_the_info_bar_fit_the_turned_width(turned, deg):
    """Turned a quarter, the screen is 192 wide on the page (144 px at this
    zoom): its name and its info bar wrap to that width, every line inside
    the screen as drawn, instead of the unturned 768."""
    pg, ids, errors = turned
    pg.evaluate("""(id) => { window.app.project.layers.find(l => l.id === id).name = 'A RATHER LONG TURNED WALL NAME'; }""",
                ids['wall'])
    try:
        out = _draw(pg, ids, 'pixel-map', deg)
        widths = pg.evaluate("""(lines) => {
            const ctx = window.canvasRenderer.ctx;
            return lines.map(l => { ctx.save(); ctx.font = l.font; const w = ctx.measureText(l.t).width; ctx.restore(); return w; });
        }""", out['texts'])
        words = {'A', 'RATHER', 'LONG', 'TURNED', 'WALL', 'NAME'}
        name_lines = [(t, w) for t, w in zip(out['texts'], widths) if t['t'] and set(t['t'].split()) <= words]
        info_lines = [(t, w) for t, w in zip(out['texts'], widths)
                      if 'Columns' in t['t'] or 'Resolution' in t['t'] or 'Cabinets Total' in t['t']]
        assert len(name_lines) >= 2, [t['t'] for t, _ in name_lines]
        assert len(info_lines) >= 2, [t['t'] for t, _ in info_lines]
        for t, w in name_lines + info_lines:
            assert _upright(t), t
            half = w * out['zoom'] / 2
            assert t['x'] - half >= out['foot']['x'] - 1, (t, out['foot'])
            assert t['x'] + half <= out['foot']['x'] + out['foot']['w'] + 1, (t, out['foot'])
        # the figures are the screen's own, unturned
        assert any('Resolution: 768 X 192' in t['t'] for t, _ in info_lines), [t['t'] for t, _ in info_lines]
    finally:
        pg.evaluate("""([id, n]) => { window.app.project.layers.find(l => l.id === id).name = n; }""",
                    [ids['wall'], NAME])
    assert errors == []


@pytest.mark.parametrize('deg', TURNS)
def test_module_ids_stand_upright_inside_their_modules(turned, deg):
    """The IDM Locator's labels of a turned screen: upright, each one's
    screen-frame box the type's own box turned (its sides traded on a
    quarter turn)."""
    pg, ids, errors = turned
    out = _draw(pg, ids, 'idm', deg)
    sites = pg.evaluate("""(id) => {
        const r = window.canvasRenderer, l = window.app.project.layers.find(x => x.id === id);
        const L = r.idmModuleLabels(l, {scale: 1});
        return L.sites.map(s => ({t: s.text, w: s.w, h: s.h, tw: s.tw, th: s.th}));
    }""", ids['wall'])
    assert sites, 'no module labels'
    for s in sites:
        if deg in (90, 270):
            assert (s['w'], s['h']) == (s['th'], s['tw']), s
        else:
            assert (s['w'], s['h']) == (s['tw'], s['th']), s
    ink = [t for t in out['texts'] if re.fullmatch(r'[A-Z]+\d+', t['t'])]
    assert ink and all(_upright(t) for t in ink), _not_upright(out)
    assert errors == []


# ── a dragged label keeps its spot on the screen ────────────────────────

NAME_RECT_JS = """(id) => {
    const r = window.canvasRenderer, l = window.app.project.layers.find(x => x.id === id);
    r.render();
    const h = l._screenNameHitRect, b = r.canvas.getBoundingClientRect();
    if (!h) return null;
    const c = r.labelDrawnCenter(h);
    return {cx: b.left + c.x * r.zoom + r.panX, cy: b.top + c.y * r.zoom + r.panY,
            wx: c.x, wy: c.y, zoom: r.zoom,
            ox: l.screenNameOffsetXPixelMap || 0, oy: l.screenNameOffsetYPixelMap || 0};
}"""


# Where the name is drawn with no offset of its own (its home: the middle
# of the stack it heads), the offsets put back after.
NAME_HOME_JS = """(id) => {
    const r = window.canvasRenderer, l = window.app.project.layers.find(x => x.id === id);
    const keep = [l.screenNameOffsetXPixelMap, l.screenNameOffsetYPixelMap];
    l.screenNameOffsetXPixelMap = 0; l.screenNameOffsetYPixelMap = 0;
    r.render();
    const c = r.labelDrawnCenter(l._screenNameHitRect);
    l.screenNameOffsetXPixelMap = keep[0]; l.screenNameOffsetYPixelMap = keep[1];
    r.render();
    return {wx: c.x, wy: c.y};
}"""


def _away(pg, id_):
    """How far the name is drawn from its home, in world units."""
    at = pg.evaluate(NAME_RECT_JS, id_)
    home = pg.evaluate(NAME_HOME_JS, id_)
    return at['wx'] - home['wx'], at['wy'] - home['wy']


def _drag(pg, pt, dx, dy):
    pg.mouse.move(pt['cx'], pt['cy'])
    pg.mouse.down()
    pg.mouse.move(pt['cx'] + dx / 2, pt['cy'] + dy / 2, steps=4)
    pg.mouse.move(pt['cx'] + dx, pt['cy'] + dy, steps=4)
    pg.mouse.up()
    pg.wait_for_timeout(400)


@pytest.mark.parametrize('deg', TURNS)
def test_a_dragged_name_moves_under_the_pointer_and_keeps_its_spot(turned, deg):
    pg, ids, errors = turned
    _view(pg, 'pixel-map')
    pg.evaluate("""([id, deg]) => {
        const app = window.app, r = window.canvasRenderer;
        app.project.layers.find(l => l.id === id).rotation = deg;
        r.zoom = 0.75; r.panX = 20; r.panY = 20;
        r.render();
    }""", [ids['wall'], deg])
    before = pg.evaluate(NAME_RECT_JS, ids['wall'])
    assert before, 'no name drawn'
    # inside the room the plate has on the page at every turn
    dx, dy = 12, 30
    _drag(pg, before, dx, dy)
    after = pg.evaluate(NAME_RECT_JS, ids['wall'])
    z = before['zoom']
    # under the pointer
    assert abs((after['wx'] - before['wx']) * z - dx) < 1.5, (before, after)
    assert abs((after['wy'] - before['wy']) * z - dy) < 1.5, (before, after)
    # stored in the screen's own frame: the page move turned back by the
    # screen's rotation
    rad = math.radians(deg)
    wx, wy = dx / z, dy / z
    want = (wx * math.cos(rad) + wy * math.sin(rad), -wx * math.sin(rad) + wy * math.cos(rad))
    assert abs(after['ox'] - want[0]) < 1 and abs(after['oy'] - want[1]) < 1, (after, want)
    # the tick on: the name turns with the screen and its offset puts it
    # the same way from its home (the stack it heads turns too, so the
    # home itself moves with the turn)
    away = _away(pg, ids['wall'])
    pg.evaluate("(id) => { window.app.project.layers.find(l => l.id === id).rotateLabels = true; }", ids['wall'])
    ticked = pg.evaluate(NAME_RECT_JS, ids['wall'])
    assert (ticked['ox'], ticked['oy']) == (after['ox'], after['oy']), (after, ticked)
    away_ticked = _away(pg, ids['wall'])
    assert abs(away_ticked[0] - away[0]) < 1 and abs(away_ticked[1] - away[1]) < 1, (away, away_ticked)
    # and a drag there still follows the pointer
    _drag(pg, ticked, -10, -12)
    again = pg.evaluate(NAME_RECT_JS, ids['wall'])
    assert abs((again['wx'] - ticked['wx']) * z + 10) < 1.5, (ticked, again)
    assert abs((again['wy'] - ticked['wy']) * z + 12) < 1.5, (ticked, again)
    # Reset position puts it back on the screen's middle
    pg.mouse.click(again['cx'], again['cy'], button='right')
    pg.wait_for_timeout(250)
    pg.locator('#context-menu .menu-option[data-action="label-reset"]').click()
    pg.wait_for_timeout(300)
    home = pg.evaluate(NAME_RECT_JS, ids['wall'])
    assert home['ox'] == 0 and home['oy'] == 0, home
    back = _away(pg, ids['wall'])
    assert all(abs(v) < 0.5 for v in back), back
    assert errors == []


# ── the tick in Screen Info ─────────────────────────────────────────────

def _layer(pg, id_, *fields):
    return pg.evaluate("""([id, f]) => { const l = window.app.project.layers.find(x => x.id === id);
        return Object.fromEntries(f.map(k => [k, l[k] === undefined ? null : l[k]])); }""", [id_, list(fields)])


def _server(pg, id_, *fields):
    return pg.evaluate("""([id, f]) => fetch('/api/project').then(r => r.json()).then(j => {
        const l = j.layers.find(x => x.id === id);
        return Object.fromEntries(f.map(k => [k, l[k] === undefined ? null : l[k]])); })""", [id_, list(fields)])


def _box(pg):
    return pg.evaluate("""() => { const el = document.getElementById('screen-rotate-labels');
        return {checked: el.checked, mixed: el.indeterminate, shown: el.offsetParent !== null}; }""")


def _select(pg, ids_, primary):
    pg.evaluate("""([ids, p]) => { const a = window.app; a.setSelectedLayersByIds(ids, p);
        a.loadLayerToInputs(); }""", [ids_, primary])
    pg.wait_for_timeout(150)


OTHER = ['name', 'rotation', 'offset_x', 'offset_y', 'columns', 'rows', 'cabinet_width',
         'transparentFill', 'showLabelName']


def test_the_tick_sits_in_screen_info_and_reads_off_for_an_older_show(turned):
    pg, ids, errors = turned
    _view(pg, 'pixel-map')
    # a screen from a show saved before the tick: no field at all
    pg.evaluate("(id) => { const l = window.app.project.layers.find(x => x.id === id); delete l.rotateLabels; l.rotation = 90; }",
                ids['wall'])
    _select(pg, [ids['wall']], ids['wall'])
    box = _box(pg)
    assert box == {'checked': False, 'mixed': False, 'shown': True}, box
    label = pg.evaluate("() => document.querySelector('label[for=\"screen-rotate-labels\"]').textContent")
    assert label == 'Turn labels with the screen'
    assert pg.evaluate("(id) => window.canvasRenderer._layerLabelsUpright(window.app.project.layers.find(x => x.id === id))",
                       ids['wall']) is True
    assert errors == []


def test_mixed_selection_shows_mixed_and_writes_only_the_tick(turned):
    pg, ids, errors = turned
    _view(pg, 'pixel-map')
    pg.evaluate("(id) => { window.app.project.layers.find(l => l.id === id).rotateLabels = true; }", ids['second'])
    _select(pg, [ids['wall'], ids['second']], ids['wall'])
    assert _box(pg)['mixed'] is True
    before = {k: _layer(pg, k, *OTHER) for k in (ids['wall'], ids['second'])}
    n = pg.evaluate("() => window.app.historyIndex")
    pg.locator('#screen-rotate-labels').click()
    for k in (ids['wall'], ids['second']):
        got = settled(pg, lambda k=k: _server(pg, k, 'rotateLabels'), lambda v: v['rotateLabels'] is True)
        assert got['rotateLabels'] is True, got
        assert _layer(pg, k, *OTHER) == before[k]
    assert _box(pg) == {'checked': True, 'mixed': False, 'shown': True}
    assert pg.evaluate("() => window.app.historyIndex") == n + 1
    # off for both, again one field
    pg.locator('#screen-rotate-labels').click()
    for k in (ids['wall'], ids['second']):
        got = settled(pg, lambda k=k: _server(pg, k, 'rotateLabels'), lambda v: v['rotateLabels'] is False)
        assert got['rotateLabels'] is False, got
    assert errors == []


def test_a_locked_screen_refuses_the_tick(turned):
    pg, ids, errors = turned
    _view(pg, 'pixel-map')
    pg.evaluate("(id) => { const l = window.app.project.layers.find(x => x.id === id); l.locked = true; }", ids['wall'])
    _select(pg, [ids['wall'], ids['second']], ids['wall'])
    pg.evaluate("() => { window.__toasts = []; }")
    pg.locator('#screen-rotate-labels').click()
    got = settled(pg, lambda: _server(pg, ids['second'], 'rotateLabels'), lambda v: v['rotateLabels'] is True)
    assert got['rotateLabels'] is True, 'the unlocked screen did not take the tick'
    assert not _layer(pg, ids['wall'], 'rotateLabels')['rotateLabels']
    assert not _server(pg, ids['wall'], 'rotateLabels')['rotateLabels']
    toasts = settled(pg, lambda: pg.evaluate("() => window.__toasts.slice()"), lambda t: len(t) > 0)
    assert any(NAME in t and LOCK_MSG in t for t in toasts), toasts
    # the field shows the selection as it really is: mixed
    assert settled(pg, lambda: _box(pg)['mixed'], lambda v: v is True) is True
    assert errors == []


def test_the_tick_is_saved_undone_and_reopened(turned):
    pg, ids, errors = turned
    _view(pg, 'pixel-map')
    _select(pg, [ids['wall']], ids['wall'])
    pg.locator('#screen-rotate-labels').click()
    got = settled(pg, lambda: _server(pg, ids['wall'], 'rotateLabels'), lambda v: v['rotateLabels'] is True)
    assert got['rotateLabels'] is True
    # undo takes it back, redo puts it on again
    pg.evaluate("() => window.app.undo()")
    assert settled(pg, lambda: _layer(pg, ids['wall'], 'rotateLabels')['rotateLabels'],
                   lambda v: not v) in (None, False)
    pg.evaluate("() => window.app.redo()")
    assert settled(pg, lambda: _layer(pg, ids['wall'], 'rotateLabels')['rotateLabels'],
                   lambda v: v is True) is True
    settled(pg, lambda: _server(pg, ids['wall'], 'rotateLabels'), lambda v: v['rotateLabels'] is True)
    # a reload reads it back from the show
    open_app(pg)
    pg.evaluate("() => { const s = document.querySelector('#start-page'); if (s) s.style.display = 'none'; }")
    pg.evaluate(SPY_JS)
    pg.evaluate(TOASTS_JS)
    assert _layer(pg, ids['wall'], 'rotateLabels')['rotateLabels'] is True
    _view(pg, 'pixel-map')
    _select(pg, [ids['wall']], ids['wall'])
    assert _box(pg)['checked'] is True
    assert errors == []


@pytest.mark.parametrize('how', ['paste', 'duplicate'])
def test_a_copy_carries_the_tick(turned, how):
    pg, ids, errors = turned
    _view(pg, 'pixel-map')
    before = pg.evaluate("""(id) => { const app = window.app;
        const l = app.project.layers.find(x => x.id === id);
        l.rotation = 90; l.rotateLabels = true; app.updateLayers([l]);
        return app.project.layers.map(x => x.id); }""", ids['wall'])
    pg.wait_for_timeout(500)
    pg.evaluate("""([id, how]) => { const app = window.app;
        const l = app.project.layers.find(x => x.id === id);
        app.currentLayer = l;
        if (how === 'paste') { app.copyLayer(); app.pasteLayer(); } else app.duplicateLayer(l);
    }""", [ids['wall'], how])
    copy = settled(pg, lambda: pg.evaluate("""(before) => fetch('/api/project').then(r => r.json()).then(p => {
            const fresh = p.layers.filter(l => !before.includes(l.id));
            return fresh.length === 1 ? {rotateLabels: fresh[0].rotateLabels, rotation: fresh[0].rotation, id: fresh[0].id} : null; })""",
                                         before), lambda v: v and v['rotateLabels'] is True, timeout_ms=8000)
    assert copy and copy['rotateLabels'] is True, copy
    pg.evaluate("""(id) => { const app = window.app; const l = app.project.layers.find(x => x.id === id);
        if (l) app.deleteLayer(l.id); }""", copy['id'])
    pg.wait_for_timeout(300)
    assert errors == []


# ── what is drawn from the same renderer ────────────────────────────────

BINDER_JS = """([id, deg, tick, view]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.id === id);
    const was = [l.rotation, l.rotateLabels];
    l.rotation = deg; l.rotateLabels = tick;
    const opts = {sheet: 'tabloid', palette: 'colour', sides: {power: true, data: true},
                  scope: {kind: 'show'}, cover: false, pull: false, hardware: false,
                  fiber: false, network: false, rigging: false, wiring: false,
                  titleBlock: true, view, mode: 'full'};
    try {
        const plan = app.planBinder(opts);
        const out = {};
        plan.forEach((p, i) => {
            if (!['data', 'power'].includes(p.kind) || !p.title.startsWith(l.name + ' - ')) return;
            window.__ftLog = [];
            let res = null;
            try { res = app.renderBinderPage(opts, i); } finally {
                out[p.kind] = window.__ftLog; window.__ftLog = null;
            }
            out[p.kind + ':map'] = res ? res.mapTexts.map(String) : null;
            out[p.kind + ':title'] = p.title;
        });
        return out;
    } finally {
        l.rotation = was[0]; l.rotateLabels = was[1];
        r.render();
    }
}"""


@pytest.mark.parametrize('view', ['front', 'rear'])
@pytest.mark.parametrize('deg', [90, 180])
def test_the_binder_follows_the_tick(turned, deg, view):
    """The binder's Data and Power maps print a turned screen's name and its
    lines upright, and turned with it when the tick is on."""
    pg, ids, errors = turned
    up = pg.evaluate(BINDER_JS, [ids['wall'], deg, False, view])
    assert {'data', 'power'} <= set(up), sorted(up)
    up = {k: v for k, v in up.items() if ':' not in k}
    # the Data map prints the name plate; both maps' writing is upright
    assert [t for t in up['data'] if t['t'] == NAME], [t['t'] for t in up['data']][:20]
    for kind, texts in up.items():
        assert texts, kind
        bad = [t for t in texts if t['t'].strip() and not _upright(t)]
        assert not bad, (kind, view, deg, bad[:6])
    with_it = pg.evaluate(BINDER_JS, [ids['wall'], deg, True, view])
    with_it = {k: v for k, v in with_it.items() if ':' not in k}
    name = [t for t in with_it['data'] if t['t'] == NAME]
    assert name and all(not _upright(t) for t in name), (view, deg, name)
    assert errors == []


# The export through performExport, the save path stubbed to hand the
# file back (the SVG export's own harness, tests/test_export_svg.py).
EXPORT_JS = """async ([id, views, deg, tick]) => {
    const app = window.app;
    const l = app.project.layers.find(x => x.id === id);
    l.rotation = deg; l.rotateLabels = tick;
    l.cabinetIdPosition = 'top-left';
    const files = [];
    const keep = { one: app.saveBlobWithPicker, many: app.saveMultipleFiles };
    app.saveBlobWithPicker = async (blobOrFn, filename) => {
        const blob = typeof blobOrFn === 'function' ? await blobOrFn() : blobOrFn;
        files.push({ filename, text: await blob.text() });
    };
    app.saveMultipleFiles = async (list) => {
        for (const f of list) files.push({ filename: f.filename, text: await f.blob.text() });
    };
    try {
        await app.performExport('Show', 'svg', views, [app.project.active_canvas_id]);
    } finally {
        app.saveBlobWithPicker = keep.one;
        app.saveMultipleFiles = keep.many;
    }
    return files;
}"""


def _svg_text_turns(f):
    root = ET.fromstring(f['text'])
    out = []
    for t in root.findall('.//svg:text', SVG_NS):
        tf = t.get('transform') or ''
        m = re.match(r'matrix\(([^)]*)\)', tf)
        if not m:
            assert not tf, tf
            out.append((t.text, 0))
            continue
        a, b, c, d = (float(v) for v in m.group(1).split()[:4])
        upright = abs(b) < 1e-6 and abs(c) < 1e-6 and a > 0 and d > 0
        out.append((t.text, 0 if upright else round(math.degrees(math.atan2(b, a))) % 360))
    return out


@pytest.mark.parametrize('deg', TURNS)
def test_the_svg_export_writes_what_the_tab_draws(turned, deg):
    """The SVG export's <text> for a turned screen carries no turn, and the
    screen's turn with the tick on."""
    pg, ids, errors = turned
    files = pg.evaluate(EXPORT_JS, [ids['wall'], ['pixel-map', 'cabinet-id'], deg, False])
    assert len(files) == 2, [f['filename'] for f in files]
    for f in files:
        turns = _svg_text_turns(f)
        assert NAME in [t for t, _ in turns], f['filename']
        bad = [(t, k) for t, k in turns if k]
        assert not bad, (f['filename'], bad[:10])
    files = pg.evaluate(EXPORT_JS, [ids['wall'], ['pixel-map'], deg, True])
    turns = _svg_text_turns(files[0])
    assert [k for t, k in turns if t == NAME] == [deg], turns[:10]
    assert errors == []

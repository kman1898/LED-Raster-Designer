"""Export PNG of this screen (app-screen-png.js), in the real app.

The owner's ruling (2026-12-23): right-click any screen on any tab and save
a PNG of that screen alone; a 1152 x 1536 screen is a 1152 x 1536 file.

What this file pins:

* The file is the screen's own width x height, whatever the zoom, the
  screen's place, its canvas, its Show Look turn or the display's pixel
  ratio.
* It is the drawing of the tab that is open: pixel for pixel the same
  region of the ordinary PNG export for a screen that stands alone.
* Nothing of a touching or an overlapping neighbor is in it, nor a
  selection; blank cabinets are transparent.
* Header/Footer: the file grows by its bars, the cabinets still 1:1.
* 3D, IDM Locator and Fiber Plan offer the item and save the Pixel Map.
* The show, the view, the selection and the undo steps are left alone; a
  locked and a hidden screen can both be saved.
* A picture that cannot be made says so and saves nothing.

Run locally (the venv python, through the repo's runner):
    scripts/run_tests.py --files tests/test_screen_png.py
"""
import base64
import io
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show, settled  # noqa: E402

VIEWS = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power']
SUFFIX = {'pixel-map': 'Pixel Map', 'cabinet-id': 'Cabinet Map', 'show-look': 'Show Look',
          'data-flow': 'Data Map', 'power': 'Power Map', 'rigging': 'Header_Footer'}
ITEM = '#context-menu [data-action="export-screen-png"]'

# Canvas Main: LEFT and RIGHT touch, 1152 x 1536 each; OVER lies over
# LEFT's lower corner; TURN hangs turned 90 in Show Look; LONE stands clear
# of everything. Canvas Side: NEG starts left of and above its canvas.
SEED_JS = replaces_show("""async () => {
    const app = window.app, r = window.canvasRenderer;
    if (typeof app._layerSavesSettled === 'function') await app._layerSavesSettled();
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(x => x.json());
    const proj = await j('GET', '/api/project');
    proj.name = 'Demo Show';
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'pullSheetEdits', 'binder', 'cabinetIdLook',
                     'idmField', 'stage3dCamera']) delete proj[k];
    const canvas = (id, name, x, w, h) => Object.assign({}, proj.canvases[0], {id, name, workspace_x: x, workspace_y: 0,
        visible: true, raster_width: w, raster_height: h, show_raster_width: w, show_raster_height: h,
        data_flow_perspective: 'front', power_perspective: 'front'});
    proj.canvases = [canvas('c1', 'Main', 0, 5200, 2200), canvas('c2', 'Side', 5600, 1920, 1080)];
    proj.active_canvas_id = 'c1';
    await j('PUT', '/api/project', proj);
    const look = {powerVoltage: 208, powerAmperage: 20, panelWatts: 190, powerFlowPattern: 'tl-h', powerOrganized: true,
        flowPattern: 'tl-h', processorType: 'novastar-armor', cabinet_width: 192, cabinet_height: 192,
        panel_width_mm: 500, panel_height_mm: 500, canvas_id: 'c1'};
    const ids = {};
    for (const s of [
        {name: 'LEFT', columns: 6, rows: 8, offset_x: 100, offset_y: 50},
        {name: 'RIGHT', columns: 6, rows: 8, offset_x: 1252, offset_y: 50},
        {name: 'OVER', columns: 3, rows: 2, offset_x: 0, offset_y: 1400},
        {name: 'TURN', columns: 4, rows: 2, offset_x: 2600, offset_y: 400},
        {name: 'LONE', columns: 6, rows: 4, offset_x: 3700, offset_y: 300},
        {name: 'NEG', columns: 4, rows: 3, offset_x: -200, offset_y: -100, canvas_id: 'c2'},
    ]) ids[s.name] = (await j('POST', '/api/layer/add', {...look, ...s})).id;
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    st = await j('PUT', `/api/processors/${st.processors[0].id}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    // NEG hangs on a breakout box on fiber, so the Fiber Plan draws it
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/1`, {deviceId: 'novastar-card-h-4xfiber'});
    const fiberCard = st.processors[0].slots[1].card.id;
    if (!(st.processors[0].slots[1].card.cvts || []).length) {
        await j('POST', `/api/processors/${pid}/cards/${fiberCard}/cvts`, {deviceId: 'novastar-cvt4k-s'});
    }
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('screen_png_seed');
    const L = (id) => app.project.layers.find(x => x.id === id);
    L(ids.TURN).showRotation = 90;
    app.updateLayers([L(ids.TURN)]);
    const d = app.addDistro({name: 'SR'});
    let n = 1;
    for (const l of [L(ids.LONE), L(ids.LEFT), L(ids.RIGHT)]) {
        app._circuitTailCache = null;
        for (const s of app.getSocaPlan(l)) { app.setSocaDistro(l, s.soca, d.id); app.setSocaNumber(l, s.soca, n++); }
    }
    await Promise.all([...(app._inflightLayerPuts || [])]);
    await app.refreshProcessors();
    for (const [id, card] of [[ids.LONE, cardId], [ids.LEFT, cardId], [ids.NEG, fiberCard]]) {
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(id), cardId: card});
    }
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.syncRasterFromProject();
    app.renderLayers();
    app.updateUI();
    app.resetHistory('Screen PNG Seed');
    r.render();
    return ids;
}""")

# The save dialog's place: the file handed over is kept on the page.
CATCH_JS = """() => {
    window.__files = []; window.__toasts = [];
    const app = window.app, toast = app._toast;
    window.__b64 = async (blob) => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return btoa(s);
    };
    app.saveBlobWithPicker = async (blobOrFn, filename, mime) => {
        const blob = typeof blobOrFn === 'function' ? await blobOrFn() : blobOrFn;
        window.__files.push({filename, mime, data: await window.__b64(blob)});
        return {saved: true, cancelled: false, how: 'test', path: null};
    };
    app._toast = function (msg) { window.__toasts.push(String(msg)); return toast.apply(this, arguments); };
}"""

# The ordinary export of one view of one canvas, transparent.
FULL_JS = """async ([view, canvasId]) => {
    const app = window.app, files = [], keep = app.saveBlobWithPicker;
    app.saveBlobWithPicker = async (blobOrFn) => {
        files.push(typeof blobOrFn === 'function' ? await blobOrFn() : blobOrFn);
        return {saved: true};
    };
    document.getElementById('export-transparent-bg').checked = true;
    try { await app.performExport('Show', 'png', [view], [canvasId]); } finally { app.saveBlobWithPicker = keep; }
    return window.__b64(files[0]);
}"""

# Where a point of the screen's drawn footprint is in the window.
AT_JS = """([id, fx, fy]) => {
    const r = window.canvasRenderer, l = window.app.project.layers.find(x => x.id === id);
    const f = r.getLayerFootprintInActiveView(l), {wx, wy} = r._layerCanvasOffset(l);
    const box = r.canvas.getBoundingClientRect();
    return [box.left + r.panX + (wx + f.x + f.width * fx) * r.zoom,
            box.top + r.panY + (wy + f.y + f.height * fy) * r.zoom];
}"""

# Set fields of screens on the page alone, and draw.
SET_JS = """([ids, fields]) => {
    for (const l of window.app.project.layers) if (ids.includes(l.id)) Object.assign(l, fields);
    window.app.renderLayers();
    window.canvasRenderer.render();
}"""

STATE_JS = """() => {
    const app = window.app, r = window.canvasRenderer;
    return JSON.stringify({project: app.project, steps: app.history.length, at: app.historyIndex, view: r.viewMode,
        zoom: r.zoom, pan: [r.panX, r.panY], picked: [...app.selectedLayerIds], current: app.currentLayer && app.currentLayer.id,
        exportMode: r.exportMode, solo: r.soloScreen || null, dialog: document.getElementById('export-modal').style.display});
}"""
SERVER_JS = "async () => JSON.stringify(await (await fetch('/api/project')).json())"


def _image(data):
    from PIL import Image
    return Image.open(io.BytesIO(base64.b64decode(data))).convert('RGBA')


def _alpha(img):
    import numpy as np
    return np.asarray(img)[..., 3]


# A sloped line's edge is blended by where it stands on its canvas: the same
# line at 0, 0 of a small canvas and at 3700, 300 of a large one differs by up
# to 24 of 255 along its edge (2026-12-23, plain canvas calls, none of the
# app's). Anything more is another drawing.
SLOPED_EDGE = 40


def _differ(a, b, by=2):
    """How many pixels of two pictures differ by more than `by` of 255, seen
    on black (a clear pixel's color says nothing)."""
    import numpy as np
    assert a.size == b.size, (a.size, b.size)
    x, y = (np.asarray(i).astype(int) for i in (a, b))
    x, y = (np.concatenate([v[..., :3] * v[..., 3:] // 255, v[..., 3:]], axis=2) for v in (x, y))
    return int((abs(x - y).max(axis=2) > by).sum())


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


class App:
    """The app on a page of its own, worked with the mouse."""

    def __init__(self, pw_browser, url, **context):
        self.context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000}, **context)
        self.context.add_init_script(
            "try{localStorage.setItem('lrd_quickstart_first_run_done','1');"
            "localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
        self.pg = self.context.new_page()
        self.errors = []
        self.pg.on('pageerror', lambda e: self.errors.append(str(e)))
        self.pg.route('**/api/native-dialog/**', lambda route: route.fulfill(status=503, body='{}'))
        open_app(self.pg, url)
        self.pg.evaluate("() => { const s = document.querySelector('#start-page'); if (s) s.style.display = 'none'; }")
        self.ids = self.pg.evaluate(SEED_JS)
        self.pg.evaluate(CATCH_JS)

    def view(self, mode):
        self.pg.click(f'#view-tabs .view-tab[data-mode="{mode}"]')
        self.pg.wait_for_timeout(200)
        if mode not in ('3d', 'fiber-plan'):
            self.pg.evaluate("() => { window.canvasRenderer.fitToView(); window.canvasRenderer.render(); }")

    def set(self, names, **fields):
        self.pg.evaluate(SET_JS, [[self.ids[n] for n in names], fields])

    def select(self, *names):
        ids = [self.ids[n] for n in names]
        self.pg.evaluate("(ids) => { window.app.setSelectedLayersByIds(ids, ids[0]); window.canvasRenderer.render(); }", ids)

    def item(self):
        """The open menu's item, by what it says when hovered."""
        item = self.pg.locator(ITEM)
        return item.get_attribute('title') if item.is_visible() else None

    def menu(self, name, fx=0.6, fy=0.4):
        """Right-click the screen where it is drawn (LEFT's lower left
        corner has OVER on it)."""
        x, y = self.pg.evaluate(AT_JS, [self.ids[name], fx, fy])
        self.pg.mouse.click(x, y, button='right')
        return self.item()

    def row_menu(self, name):
        row = self.pg.locator(f'#layers-list .layer-item[data-layer-id="{self.ids[name]}"]')
        row.scroll_into_view_if_needed()
        row.click(button='right', position={'x': 6, 'y': 6})
        return self.item()

    def save(self, pick=ITEM):
        """Click the item: (the file's name, the picture)."""
        n = self.pg.evaluate("() => window.__files.length")
        self.pg.click(pick)
        self.pg.wait_for_function("(n) => window.__files.length > n", arg=n)
        f = self.pg.evaluate("() => window.__files[window.__files.length - 1]")
        assert f['mime'] == 'image/png'
        return f['filename'], _image(f['data'])

    def png(self, name, **at):
        assert self.menu(name, **at), name
        return self.save()

    def refused(self, click):
        """The toast a click gives when it saves nothing."""
        n = self.pg.evaluate("() => { window.__toasts = []; return window.__files.length; }")
        click()
        toasts = settled(self.pg, lambda: self.pg.evaluate("() => window.__toasts"), lambda t: len(t) > 0)
        assert self.pg.evaluate("() => window.__files.length") == n
        return toasts


@pytest.fixture(scope="module")
def shared(e2e_server, pw_browser):
    a = App(pw_browser, e2e_server)
    yield a
    a.context.close()


@pytest.fixture
def app(shared):
    yield shared
    shared.pg.keyboard.press('Escape')
    errors, shared.errors[:] = list(shared.errors), []
    assert errors == []


# ── the size ─────────────────────────────────────────────────────────────

@pytest.mark.parametrize('view', VIEWS)
def test_the_file_is_the_screens_own_size_on_every_tab(app, view):
    app.view(view)
    name, img = app.png('LEFT')
    assert img.size == (1152, 1536)
    assert name == f'Demo Show - LEFT - {SUFFIX[view]}.png'


@pytest.mark.parametrize('zoom', [0.173, 0.37])
def test_zoom_and_pan_do_not_reach_the_file(app, zoom):
    app.view('pixel-map')
    _, fitted = app.png('LEFT')
    app.pg.evaluate("(z) => { const r = window.canvasRenderer; r.zoom = z; r.panX = 31.7; r.panY = -12.3; r.render(); }", zoom)
    _, img = app.png('LEFT', fx=0.9, fy=0.3)
    assert img.size == (1152, 1536) and _differ(img, fitted) == 0


def test_a_display_with_two_pixels_to_one(e2e_server, pw_browser, shared):
    a = App(pw_browser, e2e_server, device_scale_factor=2)
    try:
        a.view('pixel-map')
        assert a.pg.evaluate("() => window.devicePixelRatio") == 2
        assert a.png('LEFT')[1].size == (1152, 1536)
        assert a.errors == []
    finally:
        a.context.close()
        # the seed replaced the show the shared page works on
        shared.ids = shared.pg.evaluate(SEED_JS)


@pytest.mark.parametrize('view', VIEWS)
def test_a_screen_off_its_canvas_edge_on_a_second_canvas_is_whole(app, view):
    """NEG starts at -200, -100 on the second canvas: no part is cut off."""
    app.view(view)
    _, img = app.png('NEG')
    assert img.size == (768, 576)
    assert (_alpha(img) == 255).all()


@pytest.mark.parametrize('view', VIEWS)
def test_a_screen_turned_in_show_look_is_saved_upright(app, view):
    """The wall as it is built, not as it hangs: the picture it gives with
    no turn at all."""
    app.view(view)
    _, img = app.png('TURN')
    assert img.size == (768, 384)
    assert (_alpha(img) == 255).all()
    app.set(['TURN'], showRotation=None)
    try:
        _, level = app.png('TURN')
    finally:
        app.set(['TURN'], showRotation=90)
    assert _differ(img, level, SLOPED_EDGE) == 0


# ── the drawing ──────────────────────────────────────────────────────────

@pytest.mark.parametrize('view', VIEWS)
def test_it_is_the_same_pixels_as_the_whole_canvas_export(app, view):
    """LONE stands clear of everything at 3700, 300."""
    app.view(view)
    _, img = app.png('LONE')
    whole = _image(app.pg.evaluate(FULL_JS, [view, 'c1']))
    assert whole.size == (5200, 2200)
    assert _differ(img, whole.crop((3700, 300, 3700 + 1152, 300 + 768)), SLOPED_EDGE) == 0


@pytest.mark.parametrize('view,field', [('data-flow', 'data_flow_perspective'), ('power', 'power_perspective')])
def test_seen_from_the_back_it_is_the_mirrored_drawing(app, view, field):
    """On a tab set to Back, LONE stands at 5200 - 3700 - 1152 = 348."""
    side = "([k, v]) => { window.app.project.canvases[0][k] = v; window.canvasRenderer.render(); }"
    app.view(view)
    app.pg.evaluate(side, [field, 'back'])
    try:
        x, y = app.pg.evaluate("(id) => { const l = window.app.project.layers.find(k => k.id === id), r = window.canvasRenderer;"
                               " const b = r.canvas.getBoundingClientRect(); return [b.left + r.panX + 924 * r.zoom, b.top + r.panY + 684 * r.zoom]; }",
                               app.ids['LONE'])
        app.pg.mouse.click(x, y, button='right')
        assert app.item()
        name, img = app.save()
        whole = _image(app.pg.evaluate(FULL_JS, [view, 'c1']))
    finally:
        app.pg.evaluate(side, [field, 'front'])
    assert name == f'Demo Show - LONE - {SUFFIX[view]}_back.png'
    assert _differ(img, whole.crop((348, 300, 348 + 1152, 300 + 768)), SLOPED_EDGE) == 0


def test_each_tab_gives_its_own_drawing(app):
    seen = {}
    for view in VIEWS:
        app.view(view)
        seen[view] = app.png('LONE')[1]
    for i, a in enumerate(VIEWS):
        for b in VIEWS[i + 1:]:
            assert _differ(seen[a], seen[b]) > 500, (a, b)


@pytest.mark.parametrize('view', VIEWS)
def test_nothing_of_a_neighbor_is_in_it(app, view):
    """LEFT with RIGHT touching it and OVER lying on its corner is the
    picture it gives with both of them hidden."""
    app.view(view)
    _, among = app.png('LEFT')
    app.set(['RIGHT', 'OVER'], visible=False)
    try:
        _, alone = app.png('LEFT')
    finally:
        app.set(['RIGHT', 'OVER'], visible=True)
    assert _differ(among, alone) == 0


@pytest.mark.parametrize('view', ['pixel-map', 'show-look', 'data-flow'])
def test_a_selection_is_not_in_it(app, view):
    app.view(view)
    app.select('LONE')
    _, none = app.png('LEFT')
    app.select('LEFT', 'RIGHT')
    _, picked = app.png('LEFT')
    assert _differ(none, picked) == 0


def test_blank_cabinets_are_transparent(app):
    blank = """([id, on]) => {
        const l = window.app.project.layers.find(x => x.id === id);
        for (const p of l.panels) if (p.row === 0 && p.col < 2) p.hidden = on;
        window.canvasRenderer.render();
    }"""
    app.view('pixel-map')
    app.pg.evaluate(blank, [app.ids['LONE'], True])
    try:
        _, img = app.png('LONE')
    finally:
        app.pg.evaluate(blank, [app.ids['LONE'], False])
    alpha = _alpha(img)
    assert img.size == (1152, 768)
    # (a neighbor's border and the corner's figures may stand on the edge)
    assert (alpha[60:186, 60:378] == 0).mean() > 0.95
    assert (alpha[196:, :] == 255).all() and (alpha[:, 388:] == 255).all()


def test_header_footer_holds_the_bars(app):
    app.view('rigging')
    app.set(['LONE'], riggingBars=[2, 2, 2], riggingFooterBars=[2, 2, 2])
    try:
        name, img = app.png('LONE')
        x, y, w, h = app.pg.evaluate("""(id) => window.app.renderScreenPng(
            window.app.project.layers.find(l => l.id === id), 'rigging').screen""", app.ids['LONE'])
    finally:
        app.set(['LONE'], riggingBars=None, riggingFooterBars=None)
    assert name == 'Demo Show - LONE - Header_Footer.png'
    assert (w, h) == (1152, 768)
    assert y > 20 and img.size[1] > y + h + 20 and img.size[0] >= x + w
    alpha = _alpha(img)
    # no empty room round it: something drawn on each outermost line
    assert alpha[0].any() and alpha[-1].any() and alpha[:, 0].any() and alpha[:, -1].any()
    assert (alpha[y:y + h, x:x + w] == 255).all()


# ── where it is offered ──────────────────────────────────────────────────

def test_the_menu_items_and_what_they_say(app):
    app.view('pixel-map')
    assert app.menu('LEFT') == 'Save LEFT by itself, 1152 \u00d7 1536 pixels.'
    items = app.pg.evaluate("""() => [...document.querySelectorAll('#context-menu > div')].filter(e => e.offsetParent)
        .map(e => e.classList.contains('menu-divider') ? '-' : e.textContent.trim())""")
    i = items.index('Export PNG of this screen')
    assert items[i - 1] == '-' and items[i + 1] == "Export this screen's binder\u2026", items


def test_it_is_the_screen_under_the_pointer_not_the_selected_one(app):
    app.view('data-flow')
    app.select('LEFT')
    assert app.png('LONE')[0] == 'Demo Show - LONE - Data Map.png'


def test_an_empty_part_of_the_canvas_does_not_offer_it(app):
    app.view('data-flow')
    assert app.menu('LONE', fy=1.6) is None
    assert app.pg.locator('#context-menu').is_visible()


@pytest.mark.parametrize('key,value', [('visible', False), ('locked', True)])
def test_a_hidden_and_a_locked_screen_from_the_screens_list(app, key, value):
    app.view('pixel-map')
    _, seen = app.png('LONE')
    app.set(['LONE'], **{key: value})
    try:
        assert app.row_menu('LONE')
        _, img = app.save()
        kept = app.pg.evaluate("([id, k]) => window.app.project.layers.find(l => l.id === id)[k]", [app.ids['LONE'], key])
        assert kept is value
        if key == 'locked':
            assert _differ(app.png('LONE')[1], seen) == 0
    finally:
        app.set(['LONE'], **{key: not value})
    assert _differ(img, seen) == 0
    assert app.pg.evaluate("() => window.__toasts") == []


@pytest.mark.parametrize('view', VIEWS)
def test_a_group_member_is_that_one_screen(app, view):
    group = """([ids, id]) => {
        const app = window.app;
        for (const l of app.project.layers) if (ids.includes(l.id)) l.group_id = id;
        app.project.groups = id ? [{id, name: 'WALL', layer_ids: ids}] : [];
        window.canvasRenderer.render();
    }"""
    ids = [app.ids['LEFT'], app.ids['RIGHT']]
    app.pg.evaluate(group, [ids, 'g1'])
    try:
        app.view(view)
        name, img = app.png('RIGHT')
    finally:
        app.pg.evaluate(group, [ids, None])
    assert name == f'Demo Show - RIGHT - {SUFFIX[view]}.png'
    assert img.size == (1152, 1536) and (_alpha(img) == 255).all()


@pytest.mark.parametrize('view', VIEWS + ['rigging'])
def test_a_member_of_a_turned_wall_is_saved_upright(app, view):
    """LEFT and RIGHT as one wall, wired as one, a run crossing the seam:
    turned 90 in Show Look as one piece, RIGHT's file is the one it gives
    with the wall level."""
    wall = """async ([ids, on, turned]) => {
        const app = window.app;
        const [a, b] = ids.map(id => app.project.layers.find(l => l.id === id));
        for (const l of [a, b]) {
            l.group_id = on ? 'g1' : null;
            l.showRotation = turned ? 90 : null;
            l.showOffsetX = l.offset_x; l.showOffsetY = l.offset_y;
            l.riggingBars = on ? [2, 2, 2] : null;
        }
        if (turned) { b.showOffsetX = a.showOffsetX; b.showOffsetY = a.showOffsetY + 1152; }
        app.project.groups = on ? [{id: 'g1', name: 'WALL', layer_ids: ids, routeDataAsOne: true, routePowerAsOne: true}] : [];
        await app.refreshPortAssignment();
        window.canvasRenderer.render();
    }"""
    ids = [app.ids['LEFT'], app.ids['RIGHT']]
    app.set(['OVER', 'TURN'], visible=False)
    try:
        app.view(view)
        app.pg.evaluate(wall, [ids, True, False])
        _, level = app.png('RIGHT')
        app.pg.evaluate(wall, [ids, True, True])
        _, turned = app.png('RIGHT')
    finally:
        app.pg.evaluate(wall, [ids, False, False])
        app.set(['OVER', 'TURN'], visible=True)
    assert _differ(turned, level, SLOPED_EDGE) == 0


def test_the_3d_tab_saves_the_pixel_map(app):
    app.view('pixel-map')
    _, flat = app.png('LONE')
    app.view('3d')
    dbg = lambda: app.pg.evaluate('window.app._s3dDebug()')  # noqa: E731
    got = settled(app.pg, dbg, lambda d: d['loaded'] and len(d['screens']) == 6 and all(s['tex'] for s in d['screens']), 20000)
    assert got['loaded'] and got['webgl'], got['message']
    app.pg.click('[data-s3d-view="front"]')
    settled(app.pg, dbg, lambda d: not d['gliding'], 3000)
    spot = app.pg.evaluate("""(id) => {
        const box = document.getElementById('s3d-view').getBoundingClientRect(), on = [];
        for (let y = box.top + 10; y < box.bottom - 10; y += 8) for (let x = box.left + 10; x < box.right - 10; x += 8) {
            const el = document.elementFromPoint(x, y), h = el && el.closest('#s3d-view') && window.app._s3dPick(x, y);
            if (h && h.layerId === id) on.push([x, y]);
        }
        return on[on.length >> 1] || null;
    }""", app.ids['LONE'])
    assert spot, 'LONE is nowhere in the 3D view'
    app.pg.mouse.click(*spot, button='right')
    assert app.item()
    name, img = app.save()
    assert name == 'Demo Show - LONE - Pixel Map.png' and _differ(img, flat) == 0


def test_the_idm_locator_saves_the_pixel_map(app):
    app.view('pixel-map')
    _, flat = app.png('LONE')
    app.view('idm')
    name, img = app.png('LONE')
    assert name == 'Demo Show - LONE - Pixel Map.png' and _differ(img, flat) == 0


def test_the_fiber_plan_saves_the_pixel_map(app):
    app.view('pixel-map')
    _, flat = app.png('NEG')
    app.view('fiber-plan')
    drawn = f'#fp-stage [data-fp-kind="screen"][data-fp-id="{app.ids["NEG"]}"]'
    app.pg.wait_for_selector(drawn)
    app.pg.evaluate("() => window.app._fpFit()")
    app.pg.wait_for_timeout(300)
    app.pg.click(drawn, button='right')
    item = app.pg.locator('#fp-ctx [data-m="screen-png"]')
    assert item.inner_text().strip() == 'Export PNG of this screen'
    name, img = app.save('#fp-ctx [data-m="screen-png"]')
    assert name == 'Demo Show - NEG - Pixel Map.png' and _differ(img, flat) == 0
    assert app.pg.locator('#fp-ctx').count() == 0


# ── what it leaves alone ─────────────────────────────────────────────────

@pytest.mark.parametrize('view', VIEWS + ['rigging'])
def test_the_show_and_the_view_are_left_alone(app, view):
    app.view(view)
    app.menu('NEG')
    server = app.pg.evaluate(SERVER_JS)
    before = json.loads(app.pg.evaluate(STATE_JS))
    shot = app.pg.evaluate("() => { window.canvasRenderer.render(); return window.canvasRenderer.canvas.toDataURL(); }")
    app.save()
    assert json.loads(app.pg.evaluate(STATE_JS)) == before
    assert app.pg.evaluate("() => window.canvasRenderer.canvas.toDataURL()") == shot
    assert app.pg.evaluate(SERVER_JS) == server


# ── when it cannot ───────────────────────────────────────────────────────

def test_a_screen_with_every_cabinet_blank_says_so(app):
    hide = """([id, on]) => { for (const p of window.app.project.layers.find(x => x.id === id).panels) p.hidden = on;
        window.canvasRenderer.render(); }"""
    app.view('pixel-map')
    app.pg.evaluate(hide, [app.ids['LONE'], True])
    try:
        assert app.row_menu('LONE')
        toasts = app.refused(lambda: app.pg.click(ITEM))
    finally:
        app.pg.evaluate(hide, [app.ids['LONE'], False])
    assert toasts == ['Every cabinet of LONE is blank, so there is no picture to save.']


def test_a_picture_too_large_says_so_and_saves_nothing(app):
    """The browser's canvas limit, stood in for: a context that keeps
    nothing it is given. The next picture is whole again."""
    app.view('pixel-map')
    assert app.menu('LONE')
    app.pg.evaluate("""() => { const P = CanvasRenderingContext2D.prototype; window.__read = P.getImageData;
        P.getImageData = () => ({data: new Uint8ClampedArray(4)}); }""")
    try:
        toasts = app.refused(lambda: app.pg.click(ITEM))
    finally:
        app.pg.evaluate("() => { CanvasRenderingContext2D.prototype.getImageData = window.__read; }")
    assert toasts == ['The picture of LONE, 1152 \u00d7 768 pixels, is too large for this browser to make. Nothing was saved.']
    assert app.png('LONE')[1].size == (1152, 768)

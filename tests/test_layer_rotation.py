"""Rotation for image and text layers, any angle (owner, 2026-12-05).

A logo or a text label carries `layerAngle`, degrees clockwise about its own
centre, set from Rotation (deg) and its 0 / 90 / 180 / 270 buttons in the
image section (#image-rotation) and the text label panel
(#text-layer-rotation). app-layer-turn.js is the field; canvas-images.js
turns the draw, so every 2D tab, every export and the binder turn alike.

Checked on real pixels wherever a picture comes out (the canvas, the PNG and
Show Look exports, Output to Display), and on the file or the transform where
it does not (the SVG's elements, the PSD's layer rectangles, the binder's map
render). Each of those fails with the turn taken out of the draw.

Run locally:
    "C:/Users/Blue Iris/.venvs/led-raster/Scripts/python.exe" scripts/run_tests.py --files tests/test_layer_rotation.py
"""

import math
import os
import re
import sys
import xml.etree.ElementTree as ET

import pytest
from conftest import open_app, replaces_show

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project as this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.route('**/api/native-dialog/**', lambda route: route.fulfill(status=403, body='{}'))
    open_app(pg, e2e_server)
    yield pg, errors
    context.close()


# A solid red 200 x 40 logo at (300, 300), centre (400, 320), and a solid
# green 200 x 40 text label at (600, 300), centre (700, 320), on a screen
# kept clear of both (it sits below them).
IMG = dict(x=300, y=300, w=200, h=40)
TXT = dict(x=600, y=300, w=200, h=40)

RESET_JS = replaces_show("""async () => {
    const app = window.app;
    const r = window.canvasRenderer;
    const j = (m, u, b) => fetch(u, {method: m, headers: {'Content-Type': 'application/json'},
        body: b === undefined ? undefined : JSON.stringify(b)}).then(x => x.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = [];
    await j('PUT', '/api/project', proj);
    await new Promise(res => setTimeout(res, 400));
    await j('POST', '/api/layer/add', {name: 'WALL', columns: 4, rows: 2, cabinet_width: 100,
        cabinet_height: 100, offset_x: 0, offset_y: 600});
    const c = document.createElement('canvas'); c.width = 200; c.height = 40;
    const x = c.getContext('2d'); x.fillStyle = '#ff0000'; x.fillRect(0, 0, 200, 40);
    await j('POST', '/api/layer/add-image', {name: 'LOGO', imageData: c.toDataURL('image/png'),
        imageWidth: 200, imageHeight: 40, offset_x: 300, offset_y: 300});
    await j('POST', '/api/layer/add-text', {name: 'LABEL', textContent: 'TURNED', offset_x: 600,
        offset_y: 300, textWidth: 200, textHeight: 40, bgColor: '#00ff00', bgOpacity: 1,
        showBorder: false, fontColor: '#00ff00'});
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('layer_rotation_reset');
    const logo = app.project.layers.find(l => l.name === 'LOGO');
    app.selectLayer(logo);
    r.viewMode = 'pixel-map';
    r.zoom = 1; r.panX = 0; r.panY = 0; r.showGrid = false;
    if (typeof app._flushPendingSaveState === 'function') app._flushPendingSaveState();
    app.renderLayers();
    r.render();
    const img = logo._imageObj;
    if (img && !img.complete) await new Promise(res => { img.onload = res; setTimeout(res, 2000); });
    app.resetHistory('Rotation Reset');
    r.render();
    return Object.fromEntries(app.project.layers.map(l => [l.name, l.id]));
}""")

SET_JS = """async ([name, props]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    for (const [k, v] of Object.entries(props)) { if (v === null) delete l[k]; else l[k] = v; }
    r.zoom = 1; r.panX = 0; r.panY = 0;
    r.render();
    await new Promise(res => requestAnimationFrame(res));
    r.render();
    return true;
}"""

SAMPLE_JS = """(pts) => {
    const r = window.canvasRenderer;
    return pts.map(([wx, wy]) => {
        const d = r.ctx.getImageData(Math.round(wx * r.zoom + r.panX), Math.round(wy * r.zoom + r.panY), 1, 1).data;
        return [d[0], d[1], d[2]];
    });
}"""


def reset(pg):
    ids = pg.evaluate(RESET_JS)
    pg.wait_for_timeout(300)
    return ids


def set_props(pg, name, **props):
    pg.evaluate(SET_JS, [name, props])


def sample(pg, pts):
    return pg.evaluate(SAMPLE_JS, pts)


def red(px):
    return px[0] > 200 and px[1] < 60 and px[2] < 60


def green(px):
    return px[1] > 200 and px[0] < 60 and px[2] < 60


def along(cx, cy, deg, d):
    """The point d along the layer's long axis from its centre, turned deg."""
    a = math.radians(deg)
    return [cx + d * math.cos(a), cy + d * math.sin(a)]


# Probes for the red logo: its own end at 0 deg, its turned end at 30 and 90.
LOGO_C = (IMG['x'] + IMG['w'] / 2, IMG['y'] + IMG['h'] / 2)
TXT_C = (TXT['x'] + TXT['w'] / 2, TXT['y'] + TXT['h'] / 2)


def server_layer(pg, name):
    return pg.evaluate("""async (n) => (await (await fetch('/api/project')).json()).layers
        .find(l => l.name === n)""", name)


def select(pg, name):
    pg.evaluate("(n) => { const a = window.app; a.selectLayer(a.project.layers.find(l => l.name === n)); }", name)
    pg.wait_for_timeout(150)


def type_angle(pg, field, value):
    pg.fill(field, str(value))
    pg.press(field, 'Enter')
    pg.wait_for_timeout(500)


def angle(pg, name):
    return pg.evaluate("(n) => window.app.project.layers.find(l => l.name === n).layerAngle", name)


# ── the field ────────────────────────────────────────────────────────────

def test_typed_angles_are_normalised_one_step_each_and_reach_the_server(page):
    pg, errors = page
    reset(pg)
    select(pg, 'LOGO')
    assert pg.is_visible('#image-rotation') and pg.input_value('#image-rotation') == '0'
    for typed, kept in (('-30', 330), ('400', 40), ('359.94', 359.9), ('720', 0), ('30', 30)):
        before = pg.evaluate("() => window.app.history.length")
        type_angle(pg, '#image-rotation', typed)
        assert angle(pg, 'LOGO') == kept, typed
        assert pg.input_value('#image-rotation') == str(kept), typed
        hist = pg.evaluate("() => window.app.history.map(h => h.action)")
        assert len(hist) == before + 1 and hist[-1] == 'Rotate Layer', (typed, hist)
    assert server_layer(pg, 'LOGO')['layerAngle'] == 30
    # one undo takes back exactly the last turn; redo puts it back
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(500)
    assert angle(pg, 'LOGO') == 0
    pg.evaluate("() => window.app.redo()")
    pg.wait_for_timeout(500)
    assert angle(pg, 'LOGO') == 30
    assert errors == []


def test_quick_buttons_turn_every_selected_label_in_one_step(page):
    pg, errors = page
    ids = reset(pg)
    pg.evaluate("""async () => {
        const app = window.app;
        const src = app.project.layers.find(l => l.name === 'LABEL');
        const t = await (await fetch('/api/layer/add-text', {method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({name: 'LABEL 2', textContent: 'TWO', offset_x: 900, offset_y: 300})})).json();
        app.upsertProjectLayer(t);
        app.selectLayer(src);
        app.setSelectedLayersByIds([src.id, t.id], src.id);
        app.loadLayerToInputs();
        app.loadTextLayerToInputs();
        app.resetHistory('Two labels');
    }""")
    pg.wait_for_timeout(300)
    pg.click('[data-layer-turn-for="text-layer-rotation"] [data-layer-turn="90"]')
    pg.wait_for_timeout(600)
    assert angle(pg, 'LABEL') == 90 and angle(pg, 'LABEL 2') == 90
    hist = pg.evaluate("() => window.app.history.map(h => h.action)")
    assert hist == ['Two labels', 'Rotate Layer'], hist
    assert pg.get_attribute('[data-layer-turn-for="text-layer-rotation"] [data-layer-turn="90"]', 'class').split().count('active') == 1
    assert server_layer(pg, 'LABEL 2')['layerAngle'] == 90
    # at different angles the field shows neither
    pg.evaluate("() => { const a = window.app; a.project.layers.find(l => l.name === 'LABEL 2').layerAngle = 45; a._syncLayerTurnFields(); }")
    assert pg.input_value('#text-layer-rotation') == ''
    assert pg.locator('[data-layer-turn-for="text-layer-rotation"] .layer-turn-btn.active').count() == 0
    assert ids and errors == []


def test_a_locked_layer_keeps_its_angle_and_says_why(page):
    pg, errors = page
    reset(pg)
    pg.evaluate("""() => {
        const a = window.app;
        a.project.layers.find(l => l.name === 'LOGO').locked = true;
        window.__toasts = [];
        a._toast = (m) => window.__toasts.push(m);
    }""")
    select(pg, 'LOGO')
    before = pg.evaluate("() => window.app.history.length")
    pg.click('[data-layer-turn-for="image-rotation"] [data-layer-turn="90"]')
    pg.wait_for_timeout(400)
    assert not angle(pg, 'LOGO')
    toasts = pg.evaluate("() => window.__toasts")
    assert any('LOGO is locked' in t for t in toasts), toasts
    assert pg.evaluate("() => window.app.history.length") == before
    assert pg.input_value('#image-rotation') == '0'
    pg.evaluate("() => { delete window.app._toast; }")
    assert errors == []


# ── the draw ─────────────────────────────────────────────────────────────

def test_the_logo_turns_about_its_centre_on_the_canvas(page):
    pg, errors = page
    reset(pg)
    end0 = along(*LOGO_C, 0, 85)
    end30 = along(*LOGO_C, 30, 85)
    end90 = along(*LOGO_C, 90, 85)
    set_props(pg, 'LOGO', layerAngle=None)
    missing = sample(pg, [end0, end30, end90, list(LOGO_C)])
    set_props(pg, 'LOGO', layerAngle=0)
    assert sample(pg, [end0, end30, end90, list(LOGO_C)]) == missing, 'an old show (no angle) draws as 0'
    assert red(missing[0]) and not red(missing[1]) and not red(missing[2])
    set_props(pg, 'LOGO', layerAngle=30)
    p = sample(pg, [end0, end30, end90, list(LOGO_C)])
    assert not red(p[0]) and red(p[1]) and not red(p[2]) and red(p[3]), p
    set_props(pg, 'LOGO', layerAngle=90)
    p = sample(pg, [end0, end30, end90, list(LOGO_C)])
    assert not red(p[0]) and not red(p[1]) and red(p[2]) and red(p[3]), p
    assert errors == []


def test_a_text_label_turns_with_its_writing(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LABEL', layerAngle=90)
    p = sample(pg, [along(*TXT_C, 90, 85), along(*TXT_C, 0, 85)])
    assert green(p[0]) and not green(p[1]), p
    # the writing is drawn in the turned frame: its transform at fillText
    turns = pg.evaluate("""() => {
        const r = window.canvasRenderer, seen = [];
        const keep = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (t, ...rest) {
            if (t === 'TURNED') { const m = this.getTransform(); seen.push(Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI)); }
            return keep.call(this, t, ...rest);
        };
        try { r.render(); } finally { CanvasRenderingContext2D.prototype.fillText = keep; }
        return seen;
    }""")
    assert turns == [90], turns
    assert errors == []


@pytest.mark.parametrize('tab', ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging'])
def test_every_2d_tab_draws_the_turn(page, tab):
    pg, errors = page
    reset(pg)
    pg.evaluate("(t) => { window.canvasRenderer.viewMode = t; }", tab)
    set_props(pg, 'LOGO', layerAngle=90)
    p = sample(pg, [along(*LOGO_C, 90, 85), along(*LOGO_C, 0, 85)])
    pg.evaluate("() => { window.canvasRenderer.viewMode = 'pixel-map'; }")
    assert red(p[0]) and not red(p[1]), (tab, p)
    assert errors == []


def test_the_shadow_keeps_its_light_on_the_page(page):
    """Turned, the drop shadow still falls the way its Angle says on the
    page (120: down and to the right), not turned with the logo."""
    pg, errors = page
    reset(pg)
    shadow = dict(imageShadowEnabled=True, imageShadowColor='#ffffff', imageShadowOpacity=100,
                  imageShadowAngle=180, imageShadowDistance=30, imageShadowSpread=100, imageShadowSize=2)
    set_props(pg, 'LOGO', layerAngle=90, **shadow)
    # angle 180: light from the west, the shadow 30 px east of the logo
    east, west = sample(pg, [[LOGO_C[0] + 35, LOGO_C[1]], [LOGO_C[0] - 35, LOGO_C[1]]])
    assert min(east) > 200, east
    assert max(west) < 120, west
    assert errors == []


# ── selection, hit test, snapping ───────────────────────────────────────

def test_a_click_hits_the_turned_shape_not_its_empty_corners(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=45)
    hit = pg.evaluate("""(pts) => pts.map(([x, y]) => {
        const l = window.canvasRenderer.getLayerAt(x, y); return l ? l.name : null; })""",
        [list(LOGO_C), along(*LOGO_C, 45, 90), [LOGO_C[0] - 70, LOGO_C[1] + 60], [IMG['x'] + 5, IMG['y'] + 5]])
    assert hit == ['LOGO', 'LOGO', None, None], hit
    # the footprint is the box around the turned logo
    fp = pg.evaluate("() => window.canvasRenderer.getLayerFootprintBounds(window.app.project.layers.find(l => l.name === 'LOGO'))")
    side = (200 + 40) * math.cos(math.radians(45))
    assert abs(fp['width'] - side) < 1e-6 and abs(fp['height'] - side) < 1e-6, fp
    assert abs(fp['x'] + fp['width'] / 2 - LOGO_C[0]) < 1e-6
    assert errors == []


def test_snapping_puts_the_turned_box_on_the_edge(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=30)
    out = pg.evaluate("""() => {
        const r = window.canvasRenderer;
        r.magneticSnap = true;
        const l = window.app.project.layers.find(x => x.name === 'LOGO');
        const fp0 = r.getLayerFootprintOffset(l);
        // a drag that brings the turned box's left edge 3 px from the canvas edge
        const s = r.calculateMagneticSnap(3 - fp0.dx, 100, l);
        return { left: s.x + fp0.dx, x: s.x };
    }""")
    assert abs(out['left']) < 1e-9, out
    # ...and that edge is the turned logo's outermost point: the offset sits
    # half the difference between the logo and the box around it inside it
    fw = 200 * math.cos(math.radians(30)) + 40 * math.sin(math.radians(30))
    assert abs(out['x'] + (200 - fw) / 2) < 1e-9, out
    assert errors == []


def test_the_marquee_picks_by_the_turned_box(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=90)
    # a box over the turned logo's top end, wholly above its unturned box
    picked = pg.evaluate("""() => {
        const a = window.app;
        a.selectLayersInRect({x1: 390, y1: 225, x2: 410, y2: 240});
        return [...a.selectedLayerIds].map(id => a.project.layers.find(l => l.id === id).name);
    }""")
    assert picked == ['LOGO'], picked
    assert errors == []


# ── it is kept ───────────────────────────────────────────────────────────

def test_the_angle_survives_a_reload(page, e2e_server):
    pg, errors = page
    reset(pg)
    select(pg, 'LOGO')
    type_angle(pg, '#image-rotation', 30)
    select(pg, 'LABEL')
    type_angle(pg, '#text-layer-rotation', 300)
    pg.wait_for_timeout(500)
    open_app(pg)
    got = pg.evaluate("() => window.app.project.layers.filter(l => l.type !== 'screen').map(l => [l.name, l.layerAngle])")
    assert sorted(got) == [['LABEL', 300], ['LOGO', 30]], got
    assert errors == []


def test_duplicate_and_paste_carry_the_angle(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=30)
    set_props(pg, 'LABEL', layerAngle=200)
    pg.evaluate("() => window.app.updateLayers(window.app.project.layers)")
    pg.wait_for_timeout(500)
    for name in ('LOGO', 'LABEL'):
        before = pg.evaluate("() => window.app.project.layers.map(l => l.id)")
        pg.evaluate("(n) => window.app.duplicateLayer(window.app.project.layers.find(l => l.name === n))", name)
        pg.wait_for_timeout(1000)
        before2 = pg.evaluate("() => window.app.project.layers.map(l => l.id)")
        pg.evaluate("""(n) => { const a = window.app; a.currentLayer = a.project.layers.find(l => l.name === n);
            a.copyLayer(); a.pasteLayer(); }""", name)
        pg.wait_for_timeout(1000)
        served = pg.evaluate("async () => (await (await fetch('/api/project')).json()).layers")
        dup = [l for l in served if l['id'] not in before and l['id'] in before2]
        pasted = [l for l in served if l['id'] not in before2]
        want = 30 if name == 'LOGO' else 200
        assert [l.get('layerAngle') for l in dup] == [want], (name, dup)
        assert [l.get('layerAngle') for l in pasted] == [want], (name, pasted)
    assert errors == []


# ── exports ──────────────────────────────────────────────────────────────

PNG_JS = """async (view) => {
    const app = window.app;
    const captured = [];
    const keep = app.downloadRenderedPNGs;
    app.downloadRenderedPNGs = async (items) => { captured.push(...items); };
    try {
        const ids = (app.project.canvases || []).map(c => c.id);
        await app.performExport('Turn', 'png', [view], ids.length ? ids : [null]);
    } finally { app.downloadRenderedPNGs = keep; }
    return captured[0].dataUrl;
}"""

PIXELS_JS = """async ([url, pts]) => {
    const im = new Image();
    await new Promise((res, rej) => { im.onload = res; im.onerror = rej; im.src = url; });
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    return pts.map(([px, py]) => { const d = x.getImageData(Math.round(px), Math.round(py), 1, 1).data; return [d[0], d[1], d[2]]; });
}"""


def test_the_png_export_turns_both(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=30)
    set_props(pg, 'LABEL', layerAngle=90)
    url = pg.evaluate(PNG_JS, 'pixel-map')
    p = pg.evaluate(PIXELS_JS, [url, [along(*LOGO_C, 30, 85), along(*LOGO_C, 0, 85),
                                      along(*TXT_C, 90, 85), along(*TXT_C, 0, 85)]])
    assert red(p[0]) and not red(p[1]) and green(p[2]) and not green(p[3]), p
    assert errors == []


def test_the_show_look_export_turns_it_at_its_show_place(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=90, showOffsetX=1000, showOffsetY=300)
    url = pg.evaluate(PNG_JS, 'show-look')
    c = (1100, 320)
    p = pg.evaluate(PIXELS_JS, [url, [along(*c, 90, 85), along(*c, 0, 85)]])
    assert red(p[0]) and not red(p[1]), p
    assert errors == []


SVG_JS = """async () => {
    const app = window.app;
    const files = [];
    const keep = { one: app.saveBlobWithPicker, many: app.saveMultipleFiles };
    app.saveBlobWithPicker = async (b) => { const blob = typeof b === 'function' ? await b() : b; files.push(await blob.text()); };
    app.saveMultipleFiles = async (list) => { for (const f of list) files.push(await f.blob.text()); };
    try {
        const ids = (app.project.canvases || []).map(c => c.id);
        await app.performExport('Turn', 'svg', ['pixel-map'], ids.length ? ids : [null]);
    } finally { app.saveBlobWithPicker = keep.one; app.saveMultipleFiles = keep.many; }
    return files[0];
}"""

NS = {'svg': 'http://www.w3.org/2000/svg'}


def _matrix(el):
    m = re.match(r'matrix\(([^)]*)\)', el.get('transform') or '')
    return [float(v) for v in m.group(1).split()] if m else None


def test_the_svg_carries_the_turn_as_a_transform_and_keeps_the_text_editable(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=30)
    set_props(pg, 'LABEL', layerAngle=90)
    root = ET.fromstring(pg.evaluate(SVG_JS))
    image = root.find('.//svg:image', NS)
    m = _matrix(image)
    assert m and abs(math.degrees(math.atan2(m[1], m[0])) - 30) < 0.01, image.attrib
    text = [t for t in root.iter('{http://www.w3.org/2000/svg}text') if t.text == 'TURNED']
    assert len(text) == 1, 'the label is still real text'
    tm = _matrix(text[0])
    assert tm and abs(math.degrees(math.atan2(tm[1], tm[0])) - 90) < 0.01, text[0].attrib
    # the writing fits its box: no clip rides on it
    assert text[0].get('clip-path') is None
    assert errors == []


def test_the_psd_layer_is_the_box_around_the_turned_logo(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=90)
    layers = pg.evaluate("""async () => {
        const app = window.app, bodies = [];
        const realFetch = window.fetch, keep = app.saveBlobWithPicker;
        window.fetch = async (u, init) => {
            if (String(u).includes('/api/export/psd-from-image')) { bodies.push(JSON.parse(init.body)); return new Response(new Blob(['x'])); }
            return realFetch(u, init);
        };
        app.saveBlobWithPicker = async () => {};
        try {
            const c = (app.project.canvases || [])[0];
            await app.downloadAsPsd('Turn', [{ view: 'pixel-map', canvasId: c ? c.id : null, dataUrl: 'data:,', suffix: 'Pixel Map', scale: 1 }]);
        } finally { window.fetch = realFetch; app.saveBlobWithPicker = keep; }
        return bodies[0].layers;
    }""")
    logo = [l for l in layers if l['name'] == 'LOGO'][0]
    assert (logo['offset_x'], logo['offset_y'], logo['width'], logo['height']) == (380, 220, 40, 200), logo
    assert errors == []


def test_the_binder_map_draws_them_turned(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=30)
    set_props(pg, 'LABEL', layerAngle=90)
    seen = pg.evaluate("""() => {
        const app = window.app;
        const opts = {sheet: 'tabloid', palette: 'colour', sides: {power: true, data: false}, scope: {kind: 'show'},
                      cover: true, pull: false, hardware: false, wiring: false, titleBlock: true};
        const plan = app.planBinder(opts);
        const i = plan.findIndex(p => p.title === 'Overview');
        const logo = app.project.layers.find(l => l.name === 'LOGO')._imageObj;
        const seen = { image: [], text: [] };
        const turn = (c) => { const m = c.getTransform(); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); };
        const P = CanvasRenderingContext2D.prototype, di = P.drawImage, ft = P.fillText;
        P.drawImage = function (im, ...rest) { if (im === logo) seen.image.push(turn(this)); return di.call(this, im, ...rest); };
        P.fillText = function (t, ...rest) { if (t === 'TURNED') seen.text.push(turn(this)); return ft.call(this, t, ...rest); };
        try { app.renderBinderPage(opts, i); } finally { P.drawImage = di; P.fillText = ft; }
        return { i, seen };
    }""")
    assert seen['i'] >= 0, seen
    assert seen['seen']['image'] and set(seen['seen']['image']) == {30}, seen
    assert seen['seen']['text'] and set(seen['seen']['text']) == {90}, seen
    assert errors == []


def test_output_to_display_sends_them_turned(page):
    pg, errors = page
    reset(pg)
    set_props(pg, 'LOGO', layerAngle=90)
    set_props(pg, 'LABEL', layerAngle=90)
    url = pg.evaluate("""() => {
        const app = window.app;
        let frame = null;
        const c = (app.project.canvases || [])[0];
        app._outputDisplayRenderEntry({ view: 'pixel-map', canvasId: c ? c.id : null, native: false,
            win: { closed: false, lrdOutput: { present: (cv) => { frame = cv.toDataURL('image/png'); }, missing: () => {} } } });
        return frame;
    }""")
    assert url, 'no frame'
    p = pg.evaluate(PIXELS_JS, [url, [along(*LOGO_C, 90, 85), along(*LOGO_C, 0, 85),
                                      along(*TXT_C, 90, 85), along(*TXT_C, 0, 85)]])
    assert red(p[0]) and not red(p[1]) and green(p[2]) and not green(p[3]), p
    assert errors == []

"""A screen's Show Look rotation, how it hangs (owner, 2026-12-05: "maybe
the pixel map is rotated but maybe the show output is not. And all cabling
is normal").

* A screen has its Pixel Map rotation (the processor's turn) and its own
  Show Look rotation. One never set (null, or absent in an older show)
  follows the Pixel Map rotation, through later changes too, so an older
  show draws as it did.
* The Show Look tab's Rotation field sets it: every selected screen, one
  undo step, saved, a locked screen refused; Same as Pixel Map goes back
  to following, and names the turn it follows. Show Offset X / Y read the
  footprint the Show Look rotation draws.
* Show Look, Data, Power and Header/Footer (and their binder sheets) draw
  a screen by its Show Look rotation; the Pixel Map by its Pixel Map
  rotation.
* Cabinet ID and the IDM Locator each have a Match Show Look checkbox, off
  (the Pixel Map look) by default, shown only while a screen's two turns
  differ, saved with the show and never an undo step. Checked lays the
  screens out as Show Look does, places and turns. The IDM's Col and Row
  on a grouped wall, and the phone page, follow it.
* The IDM Locator's Output to Display is always the Pixel Map look, so a
  module lights where it is on the wall; the tab says so while the checkbox
  is on and an output is open.
* The binder's overview frames and outlines every screen whole, turned the
  way the show output shows it (1.7.0 framed a screen turned 90 by its
  unturned box: about 6 of its 16 rows showed and its outline ran across
  its neighbors), and a Power or Data sheet draws the screen by its Show
  Look rotation.
* No displayed text says "as it hangs" (owner, 2026-12-05).

Run locally (the venv python, through the repo's runner):
    scripts/run_tests.py --files tests/test_show_look_rotation.py
"""

import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)


# ── the server: the field, the switches ──────────────────────────────────

def test_the_idm_field_keeps_its_look_only_when_hung():
    import app as app_module
    base = {'color': '#ff0000', 'border': 'lines', 'moduleIds': True}
    assert app_module.sanitize_idm_field({**base, 'look': 'hung'})['look'] == 'hung'
    for other in ('pixel', 'HUNG', 1, None):
        assert 'look' not in app_module.sanitize_idm_field({**base, 'look': other}), other
    assert 'look' not in app_module.sanitize_idm_field(base)


def test_the_cabinet_id_switch_is_saved_with_the_show(client):
    resp = client.put('/api/project/cabinet-id-look', json={'look': 'hung'})
    assert resp.status_code == 200 and resp.get_json() == {'cabinetIdLook': 'hung'}
    assert client.get('/api/project').get_json()['cabinetIdLook'] == 'hung'
    # anything else is the Pixel Map look
    assert client.put('/api/project/cabinet-id-look', json={'look': 'sideways'}).get_json() == {
        'cabinetIdLook': 'pixel'}
    assert client.get('/api/project').get_json()['cabinetIdLook'] == 'pixel'
    assert client.put('/api/project/cabinet-id-look', json=[1]).status_code == 400


def test_the_show_rotation_rides_a_copy(client):
    """The add route (duplicate, paste) keeps it, and a null too."""
    for value in (90, None):
        made = client.post('/api/layer/add', json={'name': f'Copy {value}', 'columns': 2, 'rows': 2,
                                                   'rotation': 90, 'showRotation': value}).get_json()
        assert 'showRotation' in made and made['showRotation'] == value


def test_no_displayed_text_says_as_it_hangs():
    """The owner, 2026-12-05: "As it hangs is horrible name". The page,
    the guides and What's New never say it; the checkbox is Match Show Look."""
    root = os.path.join(os.path.dirname(HERE), 'src')
    for rel in ('templates/index.html', 'static/js/quickstart.js', 'static/js/whatsnew_content.js',
                'static/js/app-look-turn.js'):
        text = open(os.path.join(root, rel), encoding='utf-8').read()
        if rel.endswith('.js'):
            # the strings the page shows, not the comments
            text = ' '.join(line for line in text.splitlines() if not line.lstrip().startswith('//'))
        assert 'as it hangs' not in text.lower(), rel
    html = open(os.path.join(root, 'templates/index.html'), encoding='utf-8').read()
    assert html.count('>Match Show Look</label>') == 2


# ── the app ──────────────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, settled  # noqa: E402

LOCK_MSG = 'locked. Unlock'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _cancelled(route):
    route.fulfill(status=200, content_type='application/json',
                  body=json.dumps({'ok': False, 'cancelled': True}))


# One 1920 x 1080 canvas. PROC: 8 x 4 cabinets of 128, turned 90 on the
# Pixel Map (its footprint 512 x 1024 at 0,0). BOTH: the same, its
# footprint at 600,0. Both on a distro's multi and an H9's card.
SEED_JS = """async () => {
    const app = window.app, r = window.canvasRenderer;
    if (typeof app._layerSavesSettled === 'function') await app._layerSavesSettled();
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(x => x.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits; delete proj.binder; delete proj.cabinetIdLook; delete proj.idmField;
    const base = proj.canvases[0];
    proj.canvases = [Object.assign({}, base, {id: 'c1', name: 'Main', workspace_x: 0, workspace_y: 0,
        raster_width: 1920, raster_height: 1080, show_raster_width: 1920, show_raster_height: 1080,
        data_flow_perspective: 'front', power_perspective: 'front'})];
    proj.active_canvas_id = 'c1';
    await j('PUT', '/api/project', proj);
    const look = {powerVoltage: 208, powerAmperage: 20, panelWatts: 190, powerFlowPattern: 'tl-h',
        powerOrganized: true, flowPattern: 'tl-h', processorType: 'novastar-armor',
        cabinet_width: 128, cabinet_height: 128, columns: 8, rows: 4, canvas_id: 'c1'};
    const a = await j('POST', '/api/layer/add', Object.assign({name: 'PROC', offset_x: -256, offset_y: 256, rotation: 90}, look));
    const b = await j('POST', '/api/layer/add', Object.assign({name: 'BOTH', offset_x: 344, offset_y: 256, rotation: 90}, look));
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('show_look_rotation_seed');
    app.project.active_canvas_id = 'c1';
    const L = (id) => app.project.layers.find(x => x.id === id);
    const d = app.addDistro({name: 'SR'});
    let n = 1;
    for (const l of [L(a.id), L(b.id)]) {
        app._circuitTailCache = null;
        for (const s of app.getSocaPlan(l)) { app.setSocaDistro(l, s.soca, d.id); app.setSocaNumber(l, s.soca, n++); }
    }
    await Promise.all([...(app._inflightLayerPuts || [])]);
    await app.refreshProcessors();
    for (const id of [a.id, b.id]) {
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(id), cardId});
    }
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.syncRasterFromProject();
    app.renderLayers();
    app.updateUI();
    app.resetHistory('Show Look Rotation Seed');
    r.render();
    return {a: a.id, b: b.id};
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
    ids = pg.evaluate(SEED_JS)
    pg.evaluate("""() => {
        window.__toasts = [];
        const app = window.app, orig = app._toast;
        app._toast = function (msg) { window.__toasts.push(String(msg)); return orig.apply(this, arguments); };
    }""")
    yield pg, ids, errors, e2e_server
    context.close()


def _reset(pg, ids, view='pixel-map', show=None):
    """Both screens turned 90 on the Pixel Map, at their seeded places,
    unlocked; PROC's Show Look rotation `show` (None: following); both
    switches on the Pixel Map look; `view` open, PROC alone selected."""
    pg.evaluate("""async ([ids, show]) => {
        const app = window.app, r = window.canvasRenderer;
        const settle = async () => {
            if (typeof app._layerSavesSettled === 'function') await app._layerSavesSettled();
            await Promise.all([...(app._inflightLayerPuts || [])]);
        };
        await settle();
        const a = app.project.layers.find(x => x.id === ids.a), b = app.project.layers.find(x => x.id === ids.b);
        a.offset_x = -256; a.offset_y = 256; a.showOffsetX = -256; a.showOffsetY = 256;
        b.offset_x = 344; b.offset_y = 256; b.showOffsetX = 344; b.showOffsetY = 256;
        for (const l of [a, b]) { l.rotation = 90; l.locked = false; l.showRotation = null; l.group_id = null; l.visible = true; }
        a.showRotation = show;
        app.project.groups = [];
        app.updateLayers([a, b]);
        await settle();
        app.setCabinetIdLook('pixel');
        app.setIdmLook('pixel');
        app.resetHistory('Show Look Rotation Reset');
        window.__toasts = [];
    }""", [ids, show])
    pg.locator(f'[data-mode="{view}"]').click()
    pg.evaluate("(id) => window.app.setSelectedLayersByIds([id], id)", ids['a'])
    pg.wait_for_timeout(300)


# PROC hung level at the right of the show, clear of BOTH: its footprint
# there, and where the Pixel Map has it (turned, at 0,0).
SHOW_FP = {'x': 800, 'y': 560, 'width': 1024, 'height': 512}
PIXEL_FP = {'x': 0, 'y': 0, 'width': 512, 'height': 1024}


def _place_proc(pg, ids):
    pg.evaluate("""async (id) => { const app = window.app;
        const l = app.project.layers.find(x => x.id === id);
        l.showOffsetX = 800; l.showOffsetY = 560;
        app.updateLayers([l]);
        if (typeof app._layerSavesSettled === 'function') await app._layerSavesSettled();
        app.resetHistory('Placed'); window.canvasRenderer.render(); }""", ids['a'])


def _fp(pg, layer_id):
    return pg.evaluate("""(id) => { const f = window.canvasRenderer.getLayerFootprintInActiveView(
        window.app.project.layers.find(x => x.id === id));
        return {x: f.x, y: f.y, width: f.width, height: f.height}; }""", layer_id)


def _turns(pg, ids):
    """Each view's turn and drawn footprint for PROC and BOTH."""
    return pg.evaluate("""(ids) => {
        const app = window.app, r = window.canvasRenderer, was = r.viewMode;
        const out = {};
        try {
            for (const v of ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging', 'idm']) {
                r.viewMode = v;
                out[v] = [ids.a, ids.b].map(id => {
                    const l = app.project.layers.find(x => x.id === id);
                    const f = r.getLayerFootprintInActiveView(l);
                    return {deg: r._layerRotationDeg(l), w: f.width, h: f.height};
                });
            }
        } finally { r.viewMode = was; }
        return out;
    }""", ids)


def _server(pg, layer_id):
    return pg.evaluate("""(id) => fetch('/api/project').then(r => r.json())
        .then(p => { const l = p.layers.find(x => x.id === id); return {showRotation: l.showRotation === undefined ? 'absent' : l.showRotation,
                                                                    rotation: l.rotation}; })""", layer_id)


def test_an_older_show_draws_every_view_as_it_did(page):
    """No Show Look rotation: every 2D view turns it by its Pixel Map
    rotation, as 1.7.0 did, and no switch shows."""
    pg, ids, errors, _ = page
    _reset(pg, ids)
    pg.evaluate("(id) => { delete window.app.project.layers.find(x => x.id === id).showRotation; window.canvasRenderer.render(); }", ids['a'])
    turns = _turns(pg, ids)
    for view, pair in turns.items():
        assert [p['deg'] for p in pair] == [90, 90], (view, pair)
    assert pg.evaluate("() => [document.getElementById('cabinet-look-row').hidden, document.getElementById('idm-look-row').hidden]") == [True, True]
    assert not errors


def test_each_view_draws_its_own_turn(page):
    """Turned 90 on the Pixel Map, hung level: Show Look, Data, Power and
    Header/Footer draw it level (1024 wide), the Pixel Map turned, and the
    screen whose two turns agree is turned everywhere."""
    pg, ids, errors, _ = page
    _reset(pg, ids, show=0)
    turns = _turns(pg, ids)
    for view in ('show-look', 'data-flow', 'power', 'rigging'):
        assert turns[view][0] == {'deg': 0, 'w': 1024, 'h': 512}, (view, turns[view])
    for view in ('pixel-map', 'cabinet-id', 'idm'):
        assert turns[view][0] == {'deg': 90, 'w': 512, 'h': 1024}, (view, turns[view])
    for view, pair in turns.items():
        assert pair[1] == {'deg': 90, 'w': 512, 'h': 1024}, (view, pair)
    assert not errors


def test_following_the_pixel_map_carries_later_turns(page):
    """A screen never set on its own follows the Pixel Map rotation when
    it changes; one set on its own keeps its turn."""
    pg, ids, errors, _ = page
    _reset(pg, ids)
    pg.select_option('#screen-rotation', '180')
    pg.wait_for_timeout(300)
    turns = _turns(pg, ids)
    assert turns['show-look'][0]['deg'] == 180 and turns['power'][0]['deg'] == 180
    _reset(pg, ids, show=0)
    pg.select_option('#screen-rotation', '180')
    pg.wait_for_timeout(300)
    turns = _turns(pg, ids)
    assert turns['pixel-map'][0]['deg'] == 180 and turns['show-look'][0]['deg'] == 0
    assert not errors


def test_the_show_look_field_sets_saves_and_undoes(page):
    pg, ids, errors, _ = page
    _reset(pg, ids, view='show-look')
    field = pg.locator('#show-rotation')
    assert field.is_visible()
    assert field.input_value() == ''
    assert pg.evaluate("() => { const s = document.getElementById('show-rotation'); return s.options[s.selectedIndex].text; }") \
        == 'Same as Pixel Map (90°)'
    # the footprint's top-left, turned
    assert [pg.input_value('#show-offset-x'), pg.input_value('#show-offset-y')] == ['0', '0']
    steps = pg.evaluate("() => window.app.history.length")
    pg.select_option('#show-rotation', '0')
    got = settled(pg, lambda: _server(pg, ids['a']), lambda v: v['showRotation'] == 0)
    assert got == {'showRotation': 0, 'rotation': 90}
    assert _server(pg, ids['b'])['showRotation'] in (None, 'absent'), 'an unselected screen took it'
    assert pg.evaluate("() => window.app.history.length") == steps + 1
    # level now: Show Offset X / Y read the level footprint's top-left
    assert [pg.input_value('#show-offset-x'), pg.input_value('#show-offset-y')] == ['-256', '256']
    # the switches show now that the two turns differ
    assert pg.evaluate("() => [document.getElementById('cabinet-look-row').hidden, document.getElementById('idm-look-row').hidden]") == [False, False]
    # a typed Show Offset lands the level footprint there
    pg.fill('#show-offset-x', '100')
    pg.press('#show-offset-x', 'Enter')
    pg.wait_for_timeout(400)
    fp = pg.evaluate("(id) => window.canvasRenderer.getLayerFootprintInActiveView(window.app.project.layers.find(x => x.id === id))", ids['a'])
    assert (fp['x'], fp['width']) == (100, 1024), fp
    # one undo takes the offset back, the next the turn
    pg.evaluate("() => window.app.undo()")
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(500)
    assert pg.evaluate("(id) => window.app.project.layers.find(x => x.id === id).showRotation", ids['a']) in (None,)
    assert field.input_value() == ''
    pg.evaluate("() => window.app.redo()")
    pg.wait_for_timeout(500)
    assert pg.evaluate("(id) => window.app.project.layers.find(x => x.id === id).showRotation", ids['a']) == 0
    assert field.input_value() == '0'
    # Same as Pixel Map goes back to following, on the server too
    pg.select_option('#show-rotation', '')
    got = settled(pg, lambda: _server(pg, ids['a']), lambda v: v['showRotation'] is None)
    assert got['showRotation'] is None
    assert not errors


def test_the_field_edits_every_selected_screen_and_a_locked_one_refuses(page):
    pg, ids, errors, _ = page
    _reset(pg, ids, view='show-look')
    pg.evaluate("(ids) => window.app.setSelectedLayersByIds([ids.a, ids.b], ids.a)", ids)
    pg.select_option('#show-rotation', '180')
    for key in ('a', 'b'):
        assert settled(pg, lambda k=key: _server(pg, ids[k]), lambda v: v['showRotation'] == 180)['showRotation'] == 180
    _reset(pg, ids, view='show-look')
    pg.evaluate("(id) => { const l = window.app.project.layers.find(x => x.id === id); l.locked = true; window.app.updateLayers([l]); window.app.resetHistory('Locked'); }", ids['a'])
    pg.wait_for_timeout(300)
    steps = pg.evaluate("() => window.app.history.length")
    pg.select_option('#show-rotation', '0')
    pg.wait_for_timeout(500)
    assert any(LOCK_MSG in t for t in pg.evaluate("() => window.__toasts")), pg.evaluate("() => window.__toasts")
    assert pg.evaluate("(id) => window.app.project.layers.find(x => x.id === id).showRotation", ids['a']) is None
    assert _server(pg, ids['a'])['showRotation'] in (None, 'absent')
    assert pg.evaluate("() => window.app.history.length") == steps
    assert pg.input_value('#show-rotation') == '', 'the field kept the refused turn'
    pg.evaluate("(id) => { const l = window.app.project.layers.find(x => x.id === id); l.locked = false; window.app.updateLayers([l]); }", ids['a'])
    assert not errors


def test_the_switches_turn_cabinet_id_and_the_idm_locator(page):
    """Pixel Map look by default; Match Show Look lays the tab's screens out
    as Show Look does: their Show Look places and turns, so nothing
    overlaps. Saved with the show, never an undo step, kept through a
    reload."""
    pg, ids, errors, base = page
    _reset(pg, ids, view='cabinet-id', show=0)
    _place_proc(pg, ids)
    row = pg.locator('#cabinet-look-row')
    assert row.is_visible()
    assert pg.locator('label[for="cabinet-match-show-look"]').text_content().strip() == 'Match Show Look'
    assert not pg.locator('#cabinet-match-show-look').is_checked()
    steps = pg.evaluate("() => window.app.history.length")
    pg.locator('#cabinet-match-show-look').check()
    pg.wait_for_timeout(300)
    turns = _turns(pg, ids)
    assert turns['cabinet-id'][0] == {'deg': 0, 'w': 1024, 'h': 512}
    assert turns['idm'][0]['deg'] == 90, 'the IDM switch moved with the Cabinet ID one'
    assert turns['pixel-map'][0]['deg'] == 90
    # where Cabinet ID stands it now: its Show Look place
    assert _fp(pg, ids['a']) == SHOW_FP, _fp(pg, ids['a'])
    assert pg.evaluate("() => window.canvasRenderer.rasterWidth") == 1920
    assert pg.evaluate("() => window.app.history.length") == steps, 'the switch made an undo step'
    assert settled(pg, lambda: pg.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.cabinetIdLook)"),
                   lambda v: v == 'hung') == 'hung'
    # the IDM Locator's own switch, in its field
    pg.locator('[data-mode="idm"]').click()
    pg.wait_for_timeout(300)
    assert pg.locator('#idm-look-row').is_visible()
    pg.locator('#idm-match-show-look').check()
    pg.wait_for_timeout(300)
    assert _turns(pg, ids)['idm'][0]['deg'] == 0
    assert _fp(pg, ids['a']) == SHOW_FP
    # a click there finds the screen; where the Pixel Map has it, nothing
    hit = "([x, y]) => { const h = window.canvasRenderer.idmHitAt(x, y); return h ? h.layer.name : null; }"
    assert pg.evaluate(hit, [1500, 800]) == 'PROC'
    assert pg.evaluate(hit, [100, 900]) is None
    assert settled(pg, lambda: pg.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => (p.idmField || {}).look)"),
                   lambda v: v == 'hung') == 'hung'
    # an undo leaves both switches where they are
    pg.evaluate("() => { window.app.saveState('Something Else'); window.app.undo(); }")
    pg.wait_for_timeout(300)
    assert pg.evaluate("() => [window.app.project.cabinetIdLook, window.app.project.idmField.look]") == ['hung', 'hung']
    # kept through a reload
    open_app(pg, base)
    pg.locator('[data-mode="cabinet-id"]').click()
    pg.wait_for_timeout(300)
    assert _turns(pg, ids)['cabinet-id'][0]['deg'] == 0
    assert pg.locator('#cabinet-match-show-look').is_checked()
    # the two turns agree again: no switch
    pg.evaluate("""(id) => { const app = window.app; app.setSelectedLayersByIds([id], id); }""", ids['a'])
    pg.locator('[data-mode="show-look"]').click()
    pg.select_option('#show-rotation', '')
    pg.wait_for_timeout(300)
    assert pg.evaluate("() => [document.getElementById('cabinet-look-row').hidden, document.getElementById('idm-look-row').hidden]") == [True, True]
    pg.evaluate("""() => { window.__toasts = []; const app = window.app, orig = app._toast;
        app._toast = function (msg) { window.__toasts.push(String(msg)); return orig.apply(this, arguments); }; }""")
    assert not errors


def test_the_idm_col_and_row_and_the_phone_follow_the_switch(page, pw_browser):
    """A grouped wall's Col and Row count across it as the IDM tab draws
    it; the phone page's renderer turns and places the screens the same
    way."""
    pg, ids, errors, base = page
    _reset(pg, ids, view='idm', show=0)
    _place_proc(pg, ids)
    bands = pg.evaluate("""(id) => {
        const r = window.canvasRenderer, l = window.app.project.layers.find(x => x.id === id);
        return ['pixel', 'hung'].map(t => r.wallBands([l], 'show-look', 'x', t).bands.length);
    }""", ids['a'])
    assert bands == [4, 8], bands
    ph = pw_browser.new_page(viewport={'width': 390, 'height': 844})
    try:
        ph.goto(base + '/idm-phone', wait_until='domcontentloaded')
        ph.wait_for_function("() => window.idmPhone && window.idmPhone.S.connected && window.idmPhone.app.project",
                             timeout=15000)
        deg = """(id) => { const P = window.idmPhone, l = P.app.project.layers.find(x => x.id === id);
            const f = P.renderer.getLayerFootprintInActiveView(l);
            return [P.renderer._layerRotationDeg(l), f.x, f.y]; }"""
        assert settled(ph, lambda: ph.evaluate(deg, ids['a']), lambda v: v == [90, 0, 0]) == [90, 0, 0]
        pg.locator('#idm-match-show-look').check()
        assert settled(ph, lambda: ph.evaluate(deg, ids['a']), lambda v: v == [0, 800, 560]) == [0, 800, 560]
        pg.locator('#idm-match-show-look').uncheck()
        assert settled(ph, lambda: ph.evaluate(deg, ids['a']), lambda v: v == [90, 0, 0]) == [90, 0, 0]
    finally:
        ph.close()
    assert not errors


def _binder_maps(pg):
    """Every Power and Data sheet's map rect, and the overview's screens."""
    return pg.evaluate("""() => {
        const app = window.app;
        app.setBinderSheet('tabloid');
        const o = app.readBinderOptions();
        const plan = app.planBinder(o);
        const out = {overview: null, sheets: []};
        plan.forEach((p, i) => {
            if (p.kind !== 'overview' && p.kind !== 'power' && p.kind !== 'data') return;
            const res = app.renderBinderPage(o, i);
            if (p.kind === 'overview') out.overview = res.map;
            else out.sheets.push({title: p.title, kind: p.kind, w: res.map.w, h: res.map.h});
        });
        return out;
    }""")


def test_the_binder_overview_shows_every_screen_whole_as_it_hangs(page):
    """1.7.0 framed a turned screen by its unturned box. Each screen's
    outline is now the box it is drawn in, the map holds them all, and no
    two outlines cross."""
    pg, ids, errors, _ = page
    _reset(pg, ids)                         # both turned 90 everywhere
    pg.evaluate("""(ids) => { const app = window.app;
        const a = app.project.layers.find(x => x.id === ids.a), b = app.project.layers.find(x => x.id === ids.b);
        a.showOffsetX = -256; b.showOffsetX = 344; window.canvasRenderer.render(); }""", ids)
    m = _binder_maps(pg)['overview']
    rects = {s['name']: s for s in m['screens']}
    for name in ('PROC', 'BOTH'):
        s = rects[name]
        assert s['h'] > s['w'] * 1.9, (name, s)             # standing, 512 x 1024
        assert m['x'] - 0.5 <= s['x'] and s['x'] + s['w'] <= m['x'] + m['w'] + 0.5, (name, s, m)
        assert m['y'] - 0.5 <= s['y'] and s['y'] + s['h'] <= m['y'] + m['h'] + 0.5, (name, s, m)
    a, b = rects['PROC'], rects['BOTH']
    assert a['x'] + a['w'] <= b['x'] + 0.5, 'the outlines cross'
    # PROC hung level, beside BOTH: the overview turns it with the show
    _reset(pg, ids, show=0)
    pg.evaluate("(id) => { const l = window.app.project.layers.find(x => x.id === id); l.showOffsetX = 600; l.showOffsetY = 0; }", ids['b'])
    pg.evaluate("(id) => { const l = window.app.project.layers.find(x => x.id === id); l.showOffsetX = -2000; l.showOffsetY = 1600; window.canvasRenderer.render(); }", ids['a'])
    m = _binder_maps(pg)['overview']
    rects = {s['name']: s for s in m['screens']}
    assert rects['PROC']['w'] > rects['PROC']['h'] * 1.9, rects['PROC']
    assert rects['BOTH']['h'] > rects['BOTH']['w'] * 1.9, rects['BOTH']
    assert not errors


def test_power_and_data_sheets_draw_the_screen_as_it_hangs(page):
    """Turned 90 on the Pixel Map, hung level: its Power and Data sheets
    draw it level; BOTH's sheets stand it on end."""
    pg, ids, errors, _ = page
    _reset(pg, ids, show=0)
    sheets = _binder_maps(pg)['sheets']
    proc = [s for s in sheets if s['title'].startswith('PROC')]
    both = [s for s in sheets if s['title'].startswith('BOTH')]
    assert len(proc) == 2 and len(both) == 2, [s['title'] for s in sheets]
    for s in proc:
        assert s['w'] > s['h'] * 1.9, (s['title'], s['w'], s['h'])
    for s in both:
        assert s['h'] > s['w'] * 1.9, (s['title'], s['w'], s['h'])
    assert not errors


def test_the_show_look_resets_put_the_turn_back_to_following(page):
    """Reset Selected to Pixel Map (the selected screens) and Reset All to
    Pixel Map (every screen) mirror the Pixel Map again, turn included."""
    pg, ids, errors, _ = page
    for button in ('#show-look-reset', '#show-look-reset-all'):
        _reset(pg, ids, view='show-look', show=0)
        pg.locator(button).scroll_into_view_if_needed()
        pg.locator(button).click()
        got = settled(pg, lambda: _server(pg, ids['a']), lambda v: v['showRotation'] is None)
        assert got['showRotation'] is None, button
        assert _turns(pg, ids)['show-look'][0]['deg'] == 90, button
        pg.evaluate("() => window.app.undo()")
        pg.wait_for_timeout(400)
        assert pg.evaluate("(id) => window.app.project.layers.find(x => x.id === id).showRotation", ids['a']) == 0, button
    assert not errors


def test_the_idm_output_always_sends_the_pixel_map_look(page):
    """With Match Show Look the tab draws PROC level at its Show Look place, but
    the wall's output keeps the Pixel Map look: lit where the Pixel Map
    has PROC, dark where the tab shows it. The tab's note says so while
    the output is open; the mouse on the wall is carried to the same spot
    of the same screen."""
    pg, ids, errors, _ = page
    _reset(pg, ids, view='idm', show=0)
    _place_proc(pg, ids)
    pg.locator('#idm-match-show-look').check()
    pg.wait_for_timeout(300)
    assert _fp(pg, ids['a']) == SHOW_FP
    note = pg.locator('#idm-look-note')
    assert not note.is_visible()
    pg.evaluate("window.app.handleMenuAction('output-to-display')")
    pg.wait_for_selector('#output-display-modal', state='visible')
    pg.select_option('#output-display-canvas', 'c1')
    pg.select_option('#output-display-view', 'idm')
    with pg.expect_popup() as info:
        pg.click('#output-display-open')
    out = info.value
    try:
        out.wait_for_load_state('domcontentloaded')
        frames = lambda: out.evaluate("() => Number(document.body.dataset.frames || 0)")  # noqa: E731
        settled(out, frames, lambda n: n >= 1, 8000)
        pg.evaluate("window.app.closeOutputDisplayDialog()")
        px = """([x, y]) => { const c = document.getElementById('output-canvas');
            return Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)).reduce((a, b) => a + b, 0); }"""
        # force a fresh frame, then read it
        pg.evaluate("() => window.canvasRenderer.render()")
        lit_pm = settled(out, lambda: out.evaluate(px, [100, 900]), lambda v: v > 300, 5000)
        assert lit_pm > 300, 'the output does not draw PROC where the Pixel Map has it'
        assert out.evaluate(px, [1500, 800]) < 30, 'the output drew PROC at its Show Look place'
        assert settled(pg, lambda: note.is_visible(), lambda v: v, 3000), 'no note on what the wall shows'
        # the mouse over PROC's middle on the tab goes to PROC's middle on the wall
        moved = pg.evaluate("([x, y]) => window.canvasRenderer.idmPointToPixelLook(x, y)", [800 + 512, 560 + 256])
        assert moved == {'canvasId': 'c1', 'x': 256, 'y': 512}, moved
        assert pg.evaluate("([x, y]) => window.canvasRenderer.idmPointToPixelLook(x, y)", [1900, 100]) is None
        # on Pixel Map the note goes
        assert note.inner_text().strip() == 'The output to the wall always uses the Pixel Map.'
        pg.locator('#idm-match-show-look').uncheck()
        assert settled(pg, lambda: note.is_visible(), lambda v: not v, 3000) is False
    finally:
        out.close()
    pg.wait_for_timeout(300)
    assert not errors

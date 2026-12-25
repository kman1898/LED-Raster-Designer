"""Brightness and idle power (owner, 2026-12-25, #133).

  - A screen's Brightness (powerBrightness, whole percent 0 to 100) lowers
    the power the app plans with. One panel at brightness b draws
        idle + b x (full - idle)
    where full is the figure the app plans with (Watts per Panel, or
    Average Watts on a screen planned by average) and idle the panel's
    Idle power per panel (panelWattsIdle, watts, blank by default). Left
    blank, idle is taken as 16% of the panel's max watts (owner,
    2026-12-25), never stored, in both max and average planning, held to
    the full figure; 0% is then never 0 W, and at 100% it is exactly today's figure.
    A typed idle figure replaces it. A show saved before the fields plans
    exactly as it did.
  - The lowered draw also fills circuits: an automatic screen at 60% lays
    out fewer circuits. A hand-drawn screen keeps its circuits; only the
    amps it reads change.
  - Locked screens never change: refused on the page and on the server,
    with the designer's error. Several screens picked: a typed brightness
    goes to every one; the box is blank when they differ. One undo step.
  - Idle power per panel is the panel's: typed on one screen it goes to
    every screen hanging the same panel, and it survives save and reopen.
  - Wherever a lowered figure shows, a short note says it is an estimate,
    not verified: Screen Info, the totals, the binder's power sheet and
    the power map.

Run locally (each session takes its own free port):
    python -m pytest tests/test_brightness_power.py -v --browser chromium
"""

import json

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)")
    pg.wait_for_function("() => window.app && window.app.project "
                         "&& typeof window.app.brightnessWatts === 'function' && window.canvasRenderer")
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(300)
    yield pg, errors, e2e_server
    context.close()


# GP WALL: 9 across and 4 down, the last row half tiles (27 full, 9 half),
# 208 V / 20 A, 250 W max and 125 W average a full tile, panel "TEST PANEL
# 250". GP TWO: a 2 x 2 wall of the same panel. OTHER: a 2 x 2 wall of
# another panel, 200 W.
SEED_JS = """async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet;
    await j('PUT', '/api/project', proj);
    const power = {powerVoltage: 208, powerVoltageCustom: 208, powerAmperage: 20, powerAmperageCustom: 20};
    const gp = await j('POST', '/api/layer/add', {name: 'GP WALL', columns: 9, rows: 4,
        cabinet_width: 192, cabinet_height: 384, panel_width_mm: 500, panel_height_mm: 1000,
        panel_weight: 8.6, weight_unit: 'kg', halfLastRow: true, offset_x: 0, offset_y: 0});
    await j('PUT', `/api/layer/${gp.id}`, {halfLastRow: true, panelWatts: 250, panelWattsAvg: 125,
        panelModelName: 'TEST PANEL 250', ...power});
    const two = await j('POST', '/api/layer/add', {name: 'GP TWO', columns: 2, rows: 2,
        cabinet_width: 192, cabinet_height: 384, panel_width_mm: 500, panel_height_mm: 1000,
        panel_weight: 8.6, weight_unit: 'kg', offset_x: 2400, offset_y: 0});
    await j('PUT', `/api/layer/${two.id}`, {panelWatts: 250, panelWattsAvg: 125,
        panelModelName: 'TEST PANEL 250', ...power});
    const other = await j('POST', '/api/layer/add', {name: 'OTHER', columns: 2, rows: 2,
        cabinet_width: 200, cabinet_height: 200, panel_width_mm: 500, panel_height_mm: 500,
        panel_weight: 10, weight_unit: 'kg', offset_x: 4000, offset_y: 0});
    await j('PUT', `/api/layer/${other.id}`, {panelWatts: 200, panelWattsAvg: null,
        panelModelName: 'ANOTHER PANEL', ...power});
    const p = await j('GET', '/api/project');
    app.project = p;
    app.dedupeProjectLayers('brightness_seed');
    const wall = app.project.layers.find(l => l.name === 'GP WALL');
    app.selectLayer(wall);
    app.renderLayers();
    window.canvasRenderer.render();
    app.resetHistory('Brightness Seed');
    return { gp: gp.id, two: two.id, other: other.id };
}"""

# GP WALL's power laid out: `hand` draws one circuit by hand (27 full tiles
# and 3 half tiles of the last row), `breakers100` plugs its multi into a
# 120/208 distro whose Socapex outputs are 20 A with 100% rated breakers
# (null: on no distro, where a circuit takes its whole 20 A breaker).
SETUP_JS = """(o) => {
    const app = window.app;
    const gp = app.project.layers.find(l => l.name === 'GP WALL');
    const path = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) path.push({ row: r, col: c });
    for (let c = 0; c < 3; c++) path.push({ row: 3, col: c });
    Object.assign(gp, {
        powerVoltage: 208, powerAmperage: 20, panelWatts: 250, panelWattsAvg: 125,
        powerPlanAverage: false, powerOrganized: true, powerMaximize: false,
        showPowerCircuitAmps: false, showPowerCircuitInfo: true,
        powerFlowPattern: o.hand ? 'custom' : 'tl-h',
        powerCustomPaths: o.hand ? { '1': path } : {}, powerCustomIndex: o.hand ? 2 : 1,
        powerSocaDistro: {}, powerSocaNumber: {}, powerSocaPhasePos: {}, powerSocaSplits: [],
        powerBreakoutType: 'soca-true1', locked: false,
    }, o.wall || {});
    delete gp.powerBrightness;
    delete gp.panelWattsIdle;
    if (o.wall && 'powerBrightness' in o.wall) gp.powerBrightness = o.wall.powerBrightness;
    if (o.wall && 'panelWattsIdle' in o.wall) gp.panelWattsIdle = o.wall.panelWattsIdle;
    app.project.distros = [];
    if (o.breakers100) {
        app.project.distros = [{ id: 'd1', name: 'PD', ratingA: 400, system: '120/208',
            breakers100: true,
            outputRows: [{ id: 'r1', connector: 'soca', count: 4, coupling: 'll', breakerA: 20 }] }];
        gp.powerSocaDistro = { '1': 'd1', '2': 'd1', '3': 'd1' };
        gp.powerSocaNumber = { '1': 1, '2': 2, '3': 3 };
    }
    app.normalizePowerBreakout(gp);
    app._circuitTailCache = null;
    app._distroFaceMemo = null;
    app.getDistros();
    app.selectLayer(gp);
    app.loadLayerToInputs();
    return gp.id;
}"""


def ev(pg, body, arg=None):
    return pg.evaluate(
        "(arg) => { const app = window.app; "
        "const GP = app.project.layers.find(l => l.name === 'GP WALL'); "
        "const TWO = app.project.layers.find(l => l.name === 'GP TWO'); "
        "const OTHER = app.project.layers.find(l => l.name === 'OTHER'); "
        f"{body} }}", arg)


def setup(pg, **o):
    pg.wait_for_timeout(200)
    return pg.evaluate(SETUP_JS, o)


# What GP WALL plans: its circuits, each circuit's tiles and amps, its
# state, the screen's own load and the show's totals.
PLAN_JS = """
    app._circuitTailCache = null;
    app._distroFaceMemo = null;
    const legs = app.getSocaPlan(GP).flatMap(s => s.legs);
    const counts = app.getPowerCounts();
    return {
        circuits: app.screenCircuits(GP).length,
        tiles: legs.map(l => l.tiles),
        amps: legs.map(l => +l.amps.toFixed(4)),
        states: legs.map(l => app.circuitState(GP, l.amps, l.ampsAvg, l.readsAvg)),
        facts: +app._bScreenFacts(GP).watts.toFixed(4),
        total: +counts.totalWatts.toFixed(4),
        totalAvg: +counts.totalWattsAvg.toFixed(4),
        lowered: counts.lowered,
    };
"""

# Type `value` into the box `sel` and commit it the way Enter or Tab does.
TYPE_JS = """async ([sel, value]) => {
    const app = window.app;
    const box = document.getElementById(sel);
    box.focus();
    box.value = value;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    box.blur();
    await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
    await new Promise(r => setTimeout(r, 300));
    return box.value;
}"""


def type_into(pg, sel, value):
    return pg.evaluate(TYPE_JS, [sel, value])


def server_layer(pg, name):
    return pg.evaluate("""async (name) => {
        await (window.app._layerSavesSettled ? window.app._layerSavesSettled() : Promise.resolve());
        const p = await fetch('/api/project').then(r => r.json());
        return p.layers.find(l => l.name === name) || null;
    }""", name)


# ── the formula ─────────────────────────────────────────────────────────

def test_the_formula(page):
    pg, errors, _ = page
    out = ev(pg, """
        const w = (full, l) => +app.brightnessWatts(full, l).toFixed(6);
        return {
            plain60: w(250, { powerBrightness: 60 }),
            typed60: w(250, { powerBrightness: 60, panelWattsIdle: 30 }),
            avgBlank60: +app.panelDrawWattsAvg({ panelWatts: 250, panelWattsAvg: 125,
                                                 powerBrightness: 60 }).toFixed(6),
            idle60: w(250, { powerBrightness: 60, panelWattsIdle: 40 }),
            full100: app.brightnessWatts(250.3, { powerBrightness: 100, panelWattsIdle: 40 }),
            none: app.brightnessWatts(250.3, {}),
            zeroIdle: w(250, { powerBrightness: 0, panelWattsIdle: 30 }),
            full100Blank: app.brightnessWatts(250.3, { powerBrightness: 100 }),
            avgLow60: +app.panelDrawWattsAvg({ panelWatts: 250, panelWattsAvg: 30, powerBrightness: 60 }).toFixed(6),
            avgLow100: app.panelDrawWattsAvg({ panelWatts: 250, panelWattsAvg: 30, powerBrightness: 100 }),
            noMax50: +app.brightnessWatts(100, { powerBrightness: 50 }).toFixed(6),
            zeroPlain: w(250, { powerBrightness: 0 }),
            idleOverFull: w(250, { powerBrightness: 50, panelWattsIdle: 400 }),
            avg60: +app.panelDrawWattsAvg({ panelWatts: 250, panelWattsAvg: 125,
                                            powerBrightness: 60, panelWattsIdle: 40 }).toFixed(6),
            max60: +app.panelDrawWatts({ panelWatts: 250, powerBrightness: 60, panelWattsIdle: 40 }).toFixed(6),
            pcts: [undefined, null, '', '60', 59.6, 150, -5, 'x'].map(v => app.screenBrightnessPct({ powerBrightness: v })),
        };""")
    assert out['plain60'] == 166, out                    # blank: 16% of 250 = 40, 40 + 0.6 x 210
    assert out['typed60'] == 162, out                    # typed 30 replaces it: 30 + 0.6 x 220
    assert out['avgBlank60'] == 91, out                  # on the average, idle still 16% of MAX: 40 + 0.6 x 85
    assert out['avgLow60'] == 30 and out['avgLow100'] == 30, out   # idle held to an average below it
    assert out['noMax50'] == 58, out                     # no max figure: 16% of the figure planned, 16 + 0.5 x 84
    assert out['idle60'] == 166, out                     # 40 + 0.6 x 210
    assert out['full100'] == 250.3 and out['none'] == 250.3, out   # exactly today's
    assert out['full100Blank'] == 250.3, out
    assert out['zeroIdle'] == 30, out                    # 0% is the typed idle figure
    assert out['zeroPlain'] == 40, out                   # blank: 16% of max, never 0 W
    assert out['idleOverFull'] == 250, out               # never more than full
    assert out['avg60'] == 91, out                       # 40 + 0.6 x 85, on the average
    assert out['max60'] == 166, out
    assert out['pcts'] == [100, 100, 100, 60, 60, 100, 0, 100], out
    assert errors == [], errors


# ── a saved show without the fields plans exactly as before ─────────────

def test_a_show_without_the_fields_plans_identically(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    for kw in ({'hand': False, 'breakers100': None}, {'hand': True, 'breakers100': True},
               {'hand': False, 'breakers100': True, 'wall': {'powerPlanAverage': True}}):
        setup(pg, **kw)
        bare = ev(pg, PLAN_JS)
        wall = dict(kw.get('wall') or {}, powerBrightness=100, panelWattsIdle=40)
        setup(pg, **dict(kw, wall=wall))
        at100 = ev(pg, PLAN_JS)
        assert bare == at100, (kw, bare, at100)
        assert bare['lowered'] == [], bare


def test_an_older_show_opens_at_100_and_nothing_is_written(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    out = ev(pg, """return (async () => {
        const j = (method, url, body) => fetch(url, {method,
            headers: {'Content-Type': 'application/json'},
            body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const proj = await j('GET', '/api/project');
        for (const l of proj.layers) { delete l.powerBrightness; delete l.panelWattsIdle; }
        await j('PUT', '/api/project', proj);
        const was = app.project;
        app.loadProject();
        for (let i = 0; i < 200 && app.project === was; i++) await new Promise(r => setTimeout(r, 50));
        await new Promise(r => setTimeout(r, 500));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const G = app.project.layers.find(l => l.name === 'GP WALL');
        app.selectLayer(G);
        app.loadLayerToInputs();
        app.updatePowerCapacityDisplay();
        const after = await j('GET', '/api/project');
        const note = document.getElementById('power-brightness-note');
        return { pct: app.screenBrightnessPct(G),
                 box: document.getElementById('power-brightness').value,
                 idle: document.getElementById('power-panel-watts-idle').value,
                 note: note.style.display === 'none' ? '' : note.textContent,
                 written: after.layers.filter(l => 'powerBrightness' in l || 'panelWattsIdle' in l).length };
    })();""")
    assert out == {'pct': 100, 'box': '100', 'idle': '', 'note': '', 'written': 0}, out
    assert errors == [], errors


# ── circuit fill ─────────────────────────────────────────────────────────

def test_an_automatic_screen_at_60_percent_lays_out_fewer_circuits(page):
    """On no distro a circuit takes the whole 20 A at 208 V, 4,160 W. At
    250 W a tile, Organized lays a row a circuit and the last full row
    with the half row (3 circuits); at 60% with no idle figure (16% idle:
    166 W a tile) two rows fit on one circuit (2 circuits).
    Typed in Screen Info, it
    is one undo step, and the server holds it."""
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=False, breakers100=None)
    before = ev(pg, PLAN_JS)
    assert before['circuits'] == 3, before
    shown = type_into(pg, 'power-brightness', '60')
    assert shown == '60'
    after = ev(pg, PLAN_JS)
    assert after['circuits'] == 2 and after['circuits'] < before['circuits'], (before, after)
    assert after['facts'] == pytest.approx(before['facts'] * 166 / 250), (before, after)
    assert all(s is None for s in after['states']), after
    assert server_layer(pg, 'GP WALL')['powerBrightness'] == 60
    # the note, and the hint that idle power makes it closer
    notes = ev(pg, """
        const n = document.getElementById('power-brightness-note');
        const h = document.getElementById('power-brightness-hint');
        return [n.style.display !== 'none' ? n.textContent : '', h.style.display !== 'none' ? h.textContent : ''];""")
    assert notes == ['At 60% brightness: an estimate, not verified. Worked out from the panel\'s full power, with 16% of its max at idle.',
                     'This assumes the panel idles at 16% of its max power. Type its real idle power to make it closer.'], notes
    # one undo step puts it back
    back = ev(pg, """return (async () => {
        app.undo();
        await new Promise(r => setTimeout(r, 400));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const G = app.project.layers.find(l => l.name === 'GP WALL');
        app._circuitTailCache = null;
        return { pct: app.screenBrightnessPct(G), circuits: app.screenCircuits(G).length };
    })();""")
    assert back == {'pct': 100, 'circuits': 3}, back
    # past 0 to 100, or not a number: the figure in force goes back
    assert type_into(pg, 'power-brightness', '150') == '100'
    assert ev(pg, "return app.screenBrightnessPct(GP);") == 100
    assert errors == [], errors


def test_a_hand_drawn_screen_keeps_its_circuits(page):
    """One circuit drawn by hand, 30 tiles: 34.3 A at 100%, OVER on a 20 A
    100% rated distro. At 50% (16% idle: 145 W a tile) the same circuit,
    the same tiles, reads 19.9 A and is within its limit. Nothing is redrawn."""
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True)
    paths = ev(pg, "return JSON.stringify(GP.powerCustomPaths);")
    before = ev(pg, PLAN_JS)
    assert before['circuits'] == 1 and before['states'] == ['over'], before
    type_into(pg, 'power-brightness', '50')
    after = ev(pg, PLAN_JS)
    assert ev(pg, "return JSON.stringify(GP.powerCustomPaths);") == paths
    assert after['circuits'] == 1 and after['tiles'] == before['tiles'], (before, after)
    assert after['amps'][0] == pytest.approx(before['amps'][0] * 145 / 250), (before, after)
    assert round(after['amps'][0], 1) == 19.9 and after['states'] == [None], after
    assert errors == [], errors


def test_a_screen_planned_by_average_takes_idle_from_the_max(page):
    """Plan circuits by average power: the circuits read their average,
    and at 60% with no idle figure each tile is 40 W idle (16% of its 250 W
    max, not of its 125 W average) + 0.6 x 85 = 91 W, so every circuit's
    average amps are 91/125 of today's and the packer lays at 91 W. The
    blank Idle box's hover gives the 40 W it uses. A typed idle replaces
    it the same way in both modes."""
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    read = """
        app._circuitTailCache = null;
        app._distroFaceMemo = null;
        app.updatePowerCapacityDisplay();
        const legs = app.getSocaPlan(GP).flatMap(s => s.legs);
        return { reads: legs.map(l => l.readsAvg === true), avg: legs.reduce((s, l) => s + l.ampsAvg, 0),
                 pack: +app.packPanelWatts(GP).toFixed(6),
                 title: document.getElementById('power-panel-watts-idle').title };"""
    setup(pg, hand=True, breakers100=True, wall={'powerPlanAverage': True})
    full = ev(pg, read)
    assert all(full['reads']) and full['pack'] == 125, full
    setup(pg, hand=True, breakers100=True, wall={'powerPlanAverage': True, 'powerBrightness': 60})
    dim = ev(pg, read)
    assert all(dim['reads']) and dim['pack'] == 91, dim
    assert dim['avg'] == pytest.approx(full['avg'] * 91 / 125), (full, dim)
    assert '40 W a panel' in dim['title'] and '16% of the panel\'s max power' in dim['title'], dim['title']
    setup(pg, hand=True, breakers100=True, wall={'powerPlanAverage': True, 'powerBrightness': 60,
                                                 'panelWattsIdle': 30})
    typed = ev(pg, read)
    assert typed['pack'] == 87, typed                    # 30 + 0.6 x 95
    assert errors == [], errors


# ── locked screens ───────────────────────────────────────────────────────

def test_a_locked_screen_refuses_brightness_on_the_page(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=False, breakers100=None, wall={'locked': True})
    out = ev(pg, """return (async () => {
        await fetch(`/api/layer/${GP.id}`, { method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ locked: true }) });
        const said = [];
        const orig = app._toast;
        app._toast = function (m) { said.push(m); return orig.apply(this, arguments); };
        const box = document.getElementById('power-brightness');
        box.value = '60';
        box.dispatchEvent(new Event('change', { bubbles: true }));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        await new Promise(r => setTimeout(r, 300));
        app._toast = orig;
        const server = (await fetch('/api/project').then(r => r.json())).layers.find(l => l.id === GP.id);
        return { pct: app.screenBrightnessPct(GP), said, box: box.value,
                 server: server.powerBrightness === undefined ? null : server.powerBrightness };
    })();""")
    assert out['pct'] == 100 and out['server'] is None, out
    assert 'GP WALL is locked. Unlock it to change it.' in out['said'], out
    assert out['box'] == '100', out
    assert errors == [], errors


def test_a_locked_screen_refuses_brightness_on_the_server(page):
    pg, errors, _ = page
    ids = pg.evaluate(SEED_JS)
    out = pg.evaluate("""async (id) => {
        const put = (body) => fetch(`/api/layer/${id}`, { method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body) })
            .then(async r => ({ status: r.status, body: await r.json() }));
        const stored = [];
        stored.push((await put({ powerBrightness: 150 })).body.powerBrightness);
        stored.push((await put({ powerBrightness: 59.6 })).body.powerBrightness);
        await put({ powerBrightness: 100 });
        await put({ locked: true });
        const bright = await put({ powerBrightness: 60 });
        const idle = await put({ panelWattsIdle: 30 });
        const same = await put({ powerBrightness: 100, panelWattsIdle: null });
        const unlock = await put({ locked: false, powerBrightness: 70 });
        return { stored, bright: [bright.status, bright.body.locked, bright.body.error],
                 idle: [idle.status, idle.body.locked], same: same.status,
                 unlock: [unlock.status, unlock.body.powerBrightness] };
    }""", ids['gp'])
    assert out['stored'] == [100, 60], out
    assert out['bright'] == [409, True, 'GP WALL is locked. Unlock it to change it.'], out
    assert out['idle'] == [409, True], out
    assert out['same'] == 200, out
    assert out['unlock'] == [200, 70], out
    assert errors == [], errors


# ── several screens picked ───────────────────────────────────────────────

def test_several_screens_take_a_typed_brightness_in_one_step(page):
    pg, errors, _ = page
    ids = pg.evaluate(SEED_JS)
    out = ev(pg, """return (async (ids) => {
        GP.powerBrightness = 80;
        app.updateLayers([GP]);
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        app.resetHistory('Brightness Mixed');
        app.setSelectedLayersByIds([ids.gp, ids.two], ids.gp);
        app.loadLayerToInputs();
        const box = document.getElementById('power-brightness');
        const mixed = [box.value, box.placeholder];
        box.value = '70';
        box.dispatchEvent(new Event('change', { bubbles: true }));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        await new Promise(r => setTimeout(r, 300));
        const typed = [app.screenBrightnessPct(GP), app.screenBrightnessPct(TWO), app.screenBrightnessPct(OTHER)];
        const server = (await fetch('/api/project').then(r => r.json())).layers
            .filter(l => l.id === ids.gp || l.id === ids.two).map(l => l.powerBrightness);
        app.loadLayerToInputs();
        const same = box.value;
        app.undo();
        await new Promise(r => setTimeout(r, 400));
        const G = app.project.layers.find(l => l.name === 'GP WALL');
        const T = app.project.layers.find(l => l.name === 'GP TWO');
        return { mixed, typed, server, same, undone: [app.screenBrightnessPct(G), app.screenBrightnessPct(T)] };
    })(arg);""", ids)
    assert out['mixed'] == ['', '-'], out
    assert out['typed'] == [70, 70, 100], out
    assert out['server'] == [70, 70], out
    assert out['same'] == '70', out
    assert out['undone'] == [80, 100], out
    assert errors == [], errors


# ── idle power per panel ─────────────────────────────────────────────────

def test_idle_power_typed_in_screen_info_changes_the_estimate_and_survives_reopen(page):
    pg, errors, _ = page
    ids = pg.evaluate(SEED_JS)
    setup(pg, hand=False, breakers100=None, wall={'powerBrightness': 60})
    before = ev(pg, "return +app.panelDrawWatts(GP).toFixed(6);")
    assert before == 166                                  # blank: 16% of 250 at idle
    assert ev(pg, "return document.getElementById('power-panel-watts-idle').placeholder;") == '16% of max'
    assert type_into(pg, 'power-panel-watts-idle', '30') == '30'
    out = ev(pg, """
        const n = document.getElementById('power-brightness-note');
        const h = document.getElementById('power-brightness-hint');
        return { draw: +app.panelDrawWatts(GP).toFixed(6), gp: GP.panelWattsIdle, two: TWO.panelWattsIdle,
                 other: OTHER.panelWattsIdle === undefined ? null : OTHER.panelWattsIdle,
                 note: n.textContent, hint: h.style.display };""")
    assert out == {'draw': 162, 'gp': 30, 'two': 30, 'other': None,
                   'note': 'At 60% brightness: an estimate, not verified. Worked out from the panel\'s idle and full power.',
                   'hint': 'none'}, out
    assert server_layer(pg, 'GP WALL')['panelWattsIdle'] == 30
    assert server_layer(pg, 'GP TWO')['panelWattsIdle'] == 30
    # saved to a file and opened again
    text = pg.evaluate("""async () => {
        await window.app._layerSavesSettled();
        return JSON.stringify(await (await fetch('/api/project')).json());
    }""")
    assert pg.evaluate("(t) => window.app._openProjectText(t, { source: 'file' })", text) is True
    pg.wait_for_timeout(800)
    reopened = ev(pg, """
        app.selectLayer(GP);
        app.loadLayerToInputs();
        return { idle: GP.panelWattsIdle, pct: app.screenBrightnessPct(GP),
                 box: document.getElementById('power-panel-watts-idle').value,
                 bright: document.getElementById('power-brightness').value,
                 draw: +app.panelDrawWatts(GP).toFixed(6) };""")
    assert reopened == {'idle': 30, 'pct': 60, 'box': '30', 'bright': '60', 'draw': 162}, reopened
    # cleared, it is blank again on every screen of the panel
    assert type_into(pg, 'power-panel-watts-idle', '') == ''
    cleared = ev(pg, "return [GP.panelWattsIdle, TWO.panelWattsIdle, +app.panelDrawWatts(GP).toFixed(6), "
                     "document.getElementById('power-panel-watts-idle').placeholder];")
    assert cleared == [None, None, 166, '16% of max'], cleared
    assert errors == [], errors


def test_idle_power_holds_back_a_locked_screen_of_the_same_panel(page):
    """As Watts per Panel does: the unlocked screens take it, the locked
    one keeps its figure and is named in the error."""
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=False, breakers100=None, wall={'powerBrightness': 60})
    out = ev(pg, """return (async () => {
        TWO.locked = true;
        const said = [];
        const orig = app._toast;
        app._toast = function (m) { said.push(m); return orig.apply(this, arguments); };
        const box = document.getElementById('power-panel-watts-idle');
        box.value = '30';
        box.dispatchEvent(new Event('change', { bubbles: true }));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        await new Promise(r => setTimeout(r, 300));
        app._toast = orig;
        TWO.locked = false;
        return { gp: GP.panelWattsIdle, two: TWO.panelWattsIdle === undefined ? null : TWO.panelWattsIdle, said };
    })();""")
    assert out['gp'] == 30 and out['two'] is None, out
    assert 'GP TWO is locked. Unlock it to change it.' in out['said'], out
    assert errors == [], errors


# ── where the lowered figures show ───────────────────────────────────────

BINDER_OPTS = {'sheet': 'letter', 'palette': 'colour', 'sides': {'power': True, 'data': False},
               'scope': {'kind': 'show'}, 'cover': True, 'pull': True, 'hardware': True,
               'fiber': False, 'network': False, 'rigging': False, 'wiring': False, 'titleBlock': True}


def test_the_binder_power_sheet_says_the_estimate_and_prints_the_lower_figures(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)

    def sheet():
        return pg.evaluate("""(opts) => {
            const app = window.app;
            app._circuitTailCache = null;
            const GP = app.project.layers.find(l => l.name === 'GP WALL');
            const leg = app.getSocaPlan(GP)[0].legs[0];
            const plan = app.planBinder(opts);
            const i = plan.findIndex(p => p.kind === 'power' && /GP WALL/.test(p.title || ''));
            const texts = i >= 0 ? app.renderBinderPage(opts, i).texts : [];
            const facts = plan.findIndex(p => p.kind === 'facts');
            const factTexts = facts >= 0 ? app.renderBinderPage(opts, facts).texts : [];
            const ov = plan.findIndex(p => p.kind === 'overview');
            const overview = ov >= 0 ? app.renderBinderPage(opts, ov).texts : [];
            return { found: i >= 0, text: texts.join(' '), facts: factTexts.join(' '),
                     overview: overview.join(' '), cell: app._bAmpsCell(GP, leg.amps, leg.ampsAvg, leg),
                     watts: app._bScreenFacts(GP).watts };
        }""", BINDER_OPTS)

    setup(pg, hand=True, breakers100=True)
    full = sheet()
    assert full['found'], full
    assert 'brightness' not in full['text'].lower(), full['text']
    setup(pg, hand=True, breakers100=True, wall={'powerBrightness': 50})
    half = sheet()
    assert half['watts'] == pytest.approx(full['watts'] * 145 / 250), (full['watts'], half['watts'])
    assert half['cell'] != full['cell'] and half['cell'] in half['text'], (full['cell'], half['cell'])
    note = 'At 50% brightness: an estimate, not verified.'
    squash = lambda s: ' '.join(s.split())
    assert note in squash(half['text']), half['text']
    assert note in squash(half['facts']), half['facts']
    assert note in squash(half['overview']), half['overview']
    assert errors == [], errors


def test_the_power_map_and_the_totals_say_the_estimate(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=False, breakers100=None, wall={'powerBrightness': 60})
    out = ev(pg, """
        const drawn = [];
        const orig = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (t) { drawn.push(String(t)); return orig.apply(this, arguments); };
        try { window.canvasRenderer.render(); } finally { CanvasRenderingContext2D.prototype.fillText = orig; }
        app.refreshTotalsSidebar();
        const el = document.getElementById('power-totals-project-brightness');
        return { map: drawn.join(' '), totals: el.style.display === 'none' ? '' : el.textContent,
                 lowered: app.getPowerCounts().lowered };""")
    assert 'At 60% brightness: an estimate, not verified.' in ' '.join(out['map'].split()), out['map']
    assert out['totals'].startswith('At 60% brightness: an estimate, not verified.'), out
    assert out['lowered'] == [ev(pg, "return GP.id;")], out
    assert '\u2014' not in json.dumps(out) and '\u2013' not in json.dumps(out)
    assert errors == [], errors

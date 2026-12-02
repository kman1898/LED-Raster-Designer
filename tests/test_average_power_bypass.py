"""Average power and BYPASS (owner, 2026-12-01).

"bottom left totals needs to show average power. also when calculating
power and a circuit overflows but doesnt overflow average power we need to
show that as a bypass. i use GP 2.6 all the time and have done 20%
brightness and ran 27 full and 3 half tiles on one circuit for example".

  - A screen carries its panel's AVERAGE watts (panelWattsAvg), filled from
    the library's watts_ave on a pick (Graphite GP2.6 (4 in 1): 250 W max,
    125 W average), editable beside Watts per Panel, blank where the sheet
    gives none. It travels like panelWatts: save and open, copy and paste,
    undo. An older show opens with it blank and nothing written.
  - A circuit over its limit at max (80% of the breaker, or the whole
    breaker on a distro with 100% rated breakers) that fits within that
    same limit at average power is BYPASS, amber; over it even at average
    (or with no average figure) it stays OVER. Matt's circuit, 27 full and
    3 half GP2.6 at 208 V on 20 A, draws 34.3 A at max and 17.1 A at
    average: BYPASS on a 100% rated distro, OVER on an ordinary one.
  - The Power tab's Totals show watts and amps at max and at average, the
    BYPASS count, and name a screen left out of the average.
  - Plan circuits by average power (per screen, off by default) packs the
    automatic circuits at the average; they then read BYPASS.

Run locally (each session takes its own free port):
    python -m pytest tests/test_average_power_bypass.py -v --browser chromium
"""

import json
import urllib.request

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
                         "&& typeof window.app.distroFace === 'function' && window.canvasRenderer")
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(300)
    yield pg, errors, e2e_server
    context.close()


# GP WALL: Graphite GP2.6 (4 in 1), 9 across and 4 down, the last row half
# tiles (27 full, 9 half), 208 V / 20 A, 250 W max and 125 W average a full
# tile. NO AVG: a 2 x 2 wall of 200 W panels with no average figure.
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
    const gp = await j('POST', '/api/layer/add', {name: 'GP WALL', columns: 9, rows: 4,
        cabinet_width: 192, cabinet_height: 384, panel_width_mm: 500, panel_height_mm: 1000,
        panel_weight: 8.6, weight_unit: 'kg', halfLastRow: true,
        offset_x: 0, offset_y: 0});
    await j('PUT', `/api/layer/${gp.id}`, {halfLastRow: true, panelWatts: 250, panelWattsAvg: 125,
        powerVoltage: 208, powerVoltageCustom: 208, powerAmperage: 20, powerAmperageCustom: 20});
    const na = await j('POST', '/api/layer/add', {name: 'NO AVG', columns: 2, rows: 2,
        cabinet_width: 200, cabinet_height: 200, panel_width_mm: 500, panel_height_mm: 500,
        panel_weight: 10, weight_unit: 'kg', offset_x: 4000, offset_y: 0});
    await j('PUT', `/api/layer/${na.id}`, {panelWatts: 200, panelWattsAvg: null,
        powerVoltage: 208, powerVoltageCustom: 208, powerAmperage: 20, powerAmperageCustom: 20});
    const p = await j('GET', '/api/project');
    app.project = p;
    app.dedupeProjectLayers('average_power_seed');
    const wall = app.project.layers.find(l => l.name === 'GP WALL');
    app.selectLayer(wall);
    app.renderLayers();
    window.canvasRenderer.render();
    app.resetHistory('Average Power Seed');
    return { gp: gp.id, na: na.id };
}"""

# The screen's power laid out: `hand` draws Matt's circuit by hand (27 full
# tiles, rows 1 to 3, and 3 half tiles of the last row), `breakers100`
# plugs its multi into a 120/208 distro whose Socapex outputs are 20 A,
# with or without 100% rated breakers (null: on no distro).
SETUP_JS = """(o) => {
    const app = window.app;
    const gp = app.project.layers.find(l => l.name === 'GP WALL');
    const path = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) path.push({ row: r, col: c });
    for (let c = 0; c < 3; c++) path.push({ row: 3, col: c });
    Object.assign(gp, {
        powerVoltage: 208, powerAmperage: 20, panelWatts: 250, panelWattsAvg: 125,
        powerPlanAverage: false, powerOrganized: true, powerMaximize: false,
        powerFlowPattern: o.hand ? 'custom' : 'tl-h',
        powerCustomPaths: o.hand ? { '1': path } : {}, powerCustomIndex: o.hand ? 2 : 1,
        powerSocaDistro: {}, powerSocaNumber: {}, powerSocaPhasePos: {}, powerSocaSplits: [],
        powerBreakoutType: 'soca-true1', locked: false,
    }, o.wall || {});
    app.project.distros = [];
    if (o.breakers100 !== null && o.breakers100 !== undefined) {
        app.project.distros = [{ id: 'd1', name: 'PD', ratingA: 400, system: '120/208',
            breakers100: !!o.breakers100,
            outputRows: [{ id: 'r1', connector: 'soca', count: 4, coupling: 'll', breakerA: 20 }] }];
        gp.powerSocaDistro = { '1': 'd1', '2': 'd1', '3': 'd1' };
        gp.powerSocaNumber = { '1': 1, '2': 2, '3': 3 };
    }
    app.normalizePowerBreakout(gp);
    app._circuitTailCache = null;
    app._distroFaceMemo = null;
    app.getDistros();
    app.selectLayer(gp);
    return gp.id;
}"""


def ev(pg, body, arg=None):
    return pg.evaluate(
        "(arg) => { const app = window.app; "
        "const GP = app.project.layers.find(l => l.name === 'GP WALL'); "
        "const NA = app.project.layers.find(l => l.name === 'NO AVG'); "
        f"{body} }}", arg)


def setup(pg, **o):
    pg.wait_for_timeout(200)
    return pg.evaluate(SETUP_JS, o)


# Matt's circuit as the app reads it everywhere the OVER test is read.
CIRCUIT_JS = """
    const s = app.getSocaPlan(GP)[0];
    const leg = s.legs[0];
    const cap = app.circuitCapacity(GP);
    app.renderHardwareDock && app.renderHardwareDock();
    const chip = document.querySelector('.hw-dock-tile[data-lrd-bypass]');
    const flags = window.canvasRenderer._circuitFlags(GP);
    const gang = flags.find(g => g.num === leg.circuit) || null;
    return {
        tiles: leg.tiles, amps: +leg.amps.toFixed(1), ampsAvg: +leg.ampsAvg.toFixed(1),
        limit: cap.amps, state: app.circuitState(GP, leg.amps, leg.ampsAvg),
        cell: app._bAmpsCell(GP, leg.amps, leg.ampsAvg),
        hover: app.circuitBypassText(GP, leg.ampsAvg),
        chip: chip ? chip.querySelector('.hw-dock-chip-bypass').textContent : null,
        chipTitle: chip ? chip.querySelector('.lrd-tile-face').title : null,
        tag: gang ? window.canvasRenderer._nferTagText(GP, gang) : null,
        tagFill: gang ? window.canvasRenderer._nferTagColors(gang).fill : null,
        distroLines: (app.project.distros[0] ? app.distroChecks(app.project.distros[0]) : [])
            .map(w => [w.text, !!w.mild]).filter(w => /BYPASS|OVER|over the 80/.test(w[0])),
        counts: app.getPowerCounts().bypassCircuits,
    };
"""


def test_the_library_fills_the_average_and_a_pick_without_one_leaves_it_blank(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    out = ev(pg, """return (async () => {
        await app._ensurePanelCatalogData();
        const find = (name) => {
            for (const [mfr, list] of Object.entries(app._panelCatalog)) {
                const p = list.find(x => x.name === name);
                if (p) return { ...p, _mfr: mfr };
            }
            return null;
        };
        const gp = app._panelToPresetData(find('Graphite GP2.6 (4 in 1) Full Tile'));
        let none = null;
        for (const [mfr, list] of Object.entries(app._panelCatalog)) {
            const p = list.find(x => Number(x.watts_max) > 0 && x.watts_ave == null);
            if (p) { none = app._panelToPresetData({ ...p, _mfr: mfr }); break; }
        }
        app.changeCabinetForLayers([NA.id], gp);
        const after = NA.panelWattsAvg;
        app.changeCabinetForLayers([NA.id], none);
        return { gp: [gp.panelWatts, gp.panelWattsAvg], none: none.panelWattsAvg,
                 after, cleared: NA.panelWattsAvg, last: app._lastScreenPanelData().panelWattsAvg };
    })();""")
    assert out['gp'] == [250, 125], out
    assert out['none'] is None, out
    # Change cabinet to the GP2.6 takes its average; to a panel with none
    # leaves none, never the old panel's
    assert out['after'] == 125, out
    assert out['cleared'] is None, out
    assert errors == [], errors


def test_matts_circuit_is_bypass_on_a_100_percent_distro(page):
    """27 full and 3 half GP2.6 (4 in 1), hand-drawn on one circuit at 208 V
    on a 20 A breaker of a distro with 100% rated breakers: 34.3 A at max,
    past the 20 A it carries, and 17.1 A at average, within it. BYPASS,
    amber, everywhere OVER would show."""
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True)
    out = ev(pg, CIRCUIT_JS)
    assert out['tiles'] == 30, out
    assert out['amps'] == 34.3 and out['ampsAvg'] == 17.1, out
    assert out['limit'] == 20, out
    assert out['state'] == 'bypass', out
    assert out['cell'] == '34.3 · BYPASS', out
    assert out['hover'] == 'Over at max, fits at average power (17.1 A of 20 A, 100% rated)', out
    # the tray's chip: amber, flagged and explained
    assert out['chip'] == 'BYPASS', out
    assert out['chipTitle'].startswith('Over at max, fits at average power (17.1 A of 20 A, 100% rated)'), out
    # the circuit's tag on the wall
    assert out['tag'] == 'BYPASS' and out['tagFill'] == '#e8a030', out
    # the distro card: a BYPASS line, mild, and no OVER line
    assert out['distroLines'] == [[
        'PD output 1 circuit 1 BYPASS: 34.3 A at max, 17.1 A at average power, within 20 A, 100% rated', True]] \
        or (len(out['distroLines']) == 1 and 'BYPASS: 34.3 A at max, 17.1 A at average power, within 20 A, '
            '100% rated' in out['distroLines'][0][0] and out['distroLines'][0][1]), out
    assert out['counts'] == 1, out
    assert errors == [], errors


def test_matts_circuit_is_over_on_an_ordinary_distro(page):
    """The same circuit on an ordinary US distro is held to 80% of its
    20 A breaker, 16 A: 17.1 A at average is over that too, so it stays
    OVER, red, with no BYPASS anywhere."""
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    for where in (False, None):          # an 80% distro, and no distro at all
        setup(pg, hand=True, breakers100=where)
        out = ev(pg, CIRCUIT_JS)
        assert out['limit'] == 16, (where, out)
        assert out['state'] == 'over', (where, out)
        assert out['cell'] == '34.3 · OVER', (where, out)
        assert out['chip'] is None, (where, out)
        assert out['tag'] == 'OVER' and out['tagFill'] == '#d05a52', (where, out)
        assert not [w for w in out['distroLines'] if 'BYPASS' in w[0]], (where, out)
        assert out['counts'] == 0, (where, out)
    assert ev(pg, "return app.circuitLimitWords(GP);") == '16 A, 80% of 20 A'
    assert errors == [], errors


def test_a_circuit_over_even_at_average_stays_over(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    # 200 W average: 27 x 200 + 3 x 100 = 5,700 W, 27.4 A, past 20 A
    setup(pg, hand=True, breakers100=True, wall={'panelWattsAvg': 200})
    out = ev(pg, CIRCUIT_JS)
    assert out['ampsAvg'] == 27.4 and out['state'] == 'over', out
    assert out['cell'] == '34.3 · OVER' and out['tag'] == 'OVER', out
    # and with no average figure there is nothing to fit: OVER
    setup(pg, hand=True, breakers100=True, wall={'panelWattsAvg': None})
    out = ev(pg, """
        const leg = app.getSocaPlan(GP)[0].legs[0];
        return [leg.ampsAvg, app.circuitState(GP, leg.amps, leg.ampsAvg), app._bAmpsCell(GP, leg.amps, leg.ampsAvg)];""")
    assert out[0] is None and out[1] == 'over' and out[2] == '34.3 · OVER', out
    assert errors == [], errors


def test_the_binder_says_bypass_apart_from_over(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True)
    out = ev(pg, """
        const opts = Object.assign(app.readBinderOptions(), { scope: { kind: 'show' },
                                   sides: { power: true, data: false } });
        return { warn: app.binderOverWarning(opts), over: app.binderOverCircuits(opts).length };""")
    # a BYPASS circuit is not over: the export does not warn about it
    assert out == {'warn': '', 'over': 0}, out
    assert errors == [], errors


def test_the_totals_show_max_and_average_and_name_a_screen_without_one(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True)
    out = ev(pg, """
        app.refreshTotalsSidebar();
        const p = app.getPowerCounts();
        const cell = (id) => (document.getElementById(id) || {}).textContent;
        return { watts: Math.round(p.totalWatts), wattsAvg: Math.round(p.totalWattsAvg),
                 amps1: +p.singlePhaseAmps.toFixed(2), amps1Avg: +p.singlePhaseAmpsAvg.toFixed(2),
                 amps3Avg: +p.threePhaseAmpsAvg.toFixed(2), avgUnset: p.avgUnset, bypass: p.bypassCircuits,
                 dom: [cell('power-totals-project-watts'), cell('power-totals-project-watts-avg'),
                       cell('power-totals-project-1ph'), cell('power-totals-project-1ph-avg'),
                       cell('power-totals-project-3ph-avg')],
                 heads: [...document.querySelectorAll('#power-totals-project-grid .power-totals-head')]
                     .map(e => e.textContent),
                 bypassText: cell('power-totals-project-bypass'),
                 note: cell('power-totals-project-avg-unset') };""")
    # GP WALL: 27 x 250 + 9 x 125 = 7,875 W at max, 3,937.5 W at average;
    # NO AVG: 800 W at max, and left out of the average
    assert out['watts'] == 7875 + 800, out
    assert out['wattsAvg'] == 3938, out
    assert out['amps1'] == round((7875 + 800) / 208, 2), out
    assert out['amps1Avg'] == round(3937.5 / 208, 2), out
    assert out['amps3Avg'] == round(3937.5 / (208 * 1.73), 2), out
    assert out['avgUnset'] == [ev(pg, "return NA.id;")], out
    assert out['bypass'] == 1, out
    assert out['heads'] == ['Max', 'Average'], out
    assert out['dom'] == ['8,675 W', '3,938 W', f"{(7875 + 800) / 208:.2f} A", f"{3937.5 / 208:.2f} A",
                          f"{3937.5 / (208 * 1.73):.2f} A"], out
    assert out['bypassText'] == ' · 1 BYPASS', out
    assert out['note'] == 'No average figure: NO AVG', out
    assert '—' not in json.dumps(out) and '–' not in json.dumps(out)
    assert errors == [], errors


def test_plan_by_average_packs_at_the_average_and_reads_bypass(page):
    """The automatic circuits pack at max until the screen's own switch is
    on; then at the average, fewer circuits, each over at max and within
    its limit at average: BYPASS."""
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    read = """
        app._circuitTailCache = null;
        const legs = app.getSocaPlan(GP).flatMap(s => s.legs);
        return { circuits: app.screenCircuits(GP).length,
                 states: legs.map(l => app.circuitState(GP, l.amps, l.ampsAvg)),
                 bypass: app.getPowerCounts().bypassCircuits };"""
    setup(pg, hand=False, breakers100=True)
    off = ev(pg, read)
    assert all(s is None for s in off['states']) and off['bypass'] == 0, off
    setup(pg, hand=False, breakers100=True, wall={'powerPlanAverage': True})
    on = ev(pg, read)
    assert on['circuits'] < off['circuits'], (off, on)
    assert 'bypass' in on['states'] and 'over' not in on['states'], on
    assert on['bypass'] == on['states'].count('bypass'), on
    # the checkbox is the screen's own and starts off; ticking it is one
    # undoable step
    setup(pg, hand=False, breakers100=True)
    ticked = ev(pg, """return (async () => {
        app.loadLayerToInputs();
        const box = document.getElementById('power-plan-average');
        const was = box.checked;
        box.click();
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const now = GP.powerPlanAverage;
        app.undo();
        await new Promise(r => setTimeout(r, 300));
        const G = app.project.layers.find(l => l.name === 'GP WALL');
        return [was, now, !!G.powerPlanAverage];
    })();""")
    assert ticked == [False, True, False], ticked
    assert errors == [], errors


def test_the_average_travels_with_the_screen(page):
    """Typed in the box, panelWattsAvg reaches the server (so a saved show
    keeps it), undoes, and a copy carries it."""
    pg, errors, server = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True)
    out = ev(pg, """return (async () => {
        app.selectLayer(GP);
        app.loadLayerToInputs();
        const box = document.getElementById('power-panel-watts-avg');
        const shown = box.value;
        box.value = '100';
        box.dispatchEvent(new Event('change', { bubbles: true }));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const typed = app.project.layers.find(l => l.name === 'GP WALL').panelWattsAvg;
        const server = (await fetch('/api/project').then(r => r.json()))
            .layers.find(l => l.name === 'GP WALL').panelWattsAvg;
        app.undo();
        await new Promise(r => setTimeout(r, 300));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const undone = app.project.layers.find(l => l.name === 'GP WALL').panelWattsAvg;
        const G = app.project.layers.find(l => l.name === 'GP WALL');
        app.selectLayer(G);
        app.copyLayer();
        const before = app.project.layers.length;
        app.pasteLayer();
        for (let i = 0; i < 100 && app.project.layers.length === before; i++) {
            await new Promise(r => setTimeout(r, 50));
        }
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const copy = app.project.layers[app.project.layers.length - 1];
        const copyServer = (await fetch('/api/project').then(r => r.json()))
            .layers.find(l => l.id === copy.id);
        return { shown, typed, server, undone, copy: copy.panelWattsAvg,
                 copyServer: copyServer ? copyServer.panelWattsAvg : 'missing' };
    })();""")
    assert out['shown'] == '125', out
    assert out['typed'] == 100 and out['server'] == 100, out
    assert out['undone'] == 125, out
    assert out['copy'] == 125 and out['copyServer'] == 125, out
    assert errors == [], errors


def test_an_older_show_opens_with_no_average_and_nothing_written(page):
    pg, errors, server = page
    pg.evaluate(SEED_JS)
    out = ev(pg, """return (async () => {
        const j = (method, url, body) => fetch(url, {method,
            headers: {'Content-Type': 'application/json'},
            body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const proj = await j('GET', '/api/project');
        for (const l of proj.layers) { delete l.panelWattsAvg; delete l.powerPlanAverage; }
        await j('PUT', '/api/project', proj);
        const was = app.project;
        app.loadProject();
        for (let i = 0; i < 200 && app.project === was; i++) await new Promise(r => setTimeout(r, 50));
        await new Promise(r => setTimeout(r, 500));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const G = app.project.layers.find(l => l.name === 'GP WALL');
        app.selectLayer(G);
        app.loadLayerToInputs();
        const after = await j('GET', '/api/project');
        return { client: G.panelWattsAvg === undefined || G.panelWattsAvg === null,
                 box: document.getElementById('power-panel-watts-avg').value,
                 plan: !!G.powerPlanAverage,
                 written: after.layers.filter(l => 'panelWattsAvg' in l || 'powerPlanAverage' in l).length };
    })();""")
    assert out == {'client': True, 'box': '', 'plan': False, 'written': 0}, out
    assert errors == [], errors


def test_the_log_names_a_bypass_circuit(page):
    pg, errors, _ = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True)
    out = ev(pg, "return app._powerBypassList(GP);")
    assert len(out) == 1, out
    b = out[0]
    line = f"{b['label']} BYPASS: {b['amps']} A at max, {b['ampsAvg']} A at average, within {b['limit']}"
    assert line.endswith('BYPASS: 34.3 A at max, 17.1 A at average, within 20 A (100% rated)'), line
    assert errors == [], errors

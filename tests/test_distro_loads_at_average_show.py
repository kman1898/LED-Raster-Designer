"""A show-sized check of distro loads at average (owner, 2026-12-17).

1,089 tiles at 250 W max and 125 W average on two walls, 61 and 60 columns
of 9 tiles, 208 V and 20 A circuits laid out by the automatic packer with
3fers (splitters up to three ways), "Plan circuits by average power" on.
Each wall's multis go on its own 400 A 120/208 distro with 100% rated
breakers, each distro on its own 400 A service. 136 kW a distro at max:
about 378 A a leg, past the 320 A limit (80% of 400 A), so at max both
distros and both services read OVER. Every circuit reads at average, so
the legs are exactly half that, about 189 A: not OVER anywhere.

The Totals box keeps its Max and Average columns as they were.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_distro_loads_at_average_show.py
"""

import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402
from test_distro_loads_at_average import CLIENT_LOG, READ_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


SEED_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.services; delete proj.port_assignments; delete proj.pullSheet;
    await j('PUT', '/api/project', proj);
    for (const [name, columns, y] of [['WALL L', 61, 0], ['WALL R', 60, 3000]]) {
        await j('POST', '/api/layer/add', {name, columns, rows: 9,
            cabinet_width: 192, cabinet_height: 192, panel_width_mm: 500, panel_height_mm: 500,
            panel_weight: 8, weight_unit: 'kg', offset_x: 0, offset_y: y});
    }
    const p = await j('GET', '/api/project');
    const app = window.app;
    app.project = p;
    app.dedupeProjectLayers && app.dedupeProjectLayers('distro_loads_show_seed');
    app.currentLayer = p.layers[0];
    app.selectedLayerIds = new Set([p.layers[0].id]);
    app.renderLayers();
    return p.layers.map(l => l.name);
}""")

# Both walls' power, each wall's multis on its own distro (every multi of
# the plan the packer lays once it is on the 100% rated distro).
SETUP_JS = """(o) => {
    const app = window.app;
    app.project.distros = ['d1', 'd2'].map((id, i) => ({ id, name: id.toUpperCase(), ratingA: 400,
        system: '120/208', breakers100: true, serviceId: `s${i + 1}` }));
    app.project.services = ['s1', 's2'].map(id => ({ id, name: `HOUSE ${id.toUpperCase()}`, ratingA: 400,
        system: '120/208', voltage: 208, phase: 3 }));
    const walls = [['WALL L', 'd1'], ['WALL R', 'd2']];
    for (const [name] of walls) {
        const l = app.project.layers.find(x => x.name === name);
        Object.assign(l, { visible: true, locked: false, powerVoltage: 208, powerAmperage: 20,
            panelWatts: 250, panelWattsAvg: 125, powerPlanAverage: o.avg !== false,
            powerFlowPattern: 'tl-v', powerOrganized: true, powerMaximize: false,
            powerCustomPaths: {}, powerCustomIndex: 1,
            powerSplitters: { enabled: true, maxWays: 3, manual: { merge: [], split: [] } },
            powerSocaDistro: {}, powerSocaNumber: {}, powerSocaPhasePos: {}, powerSocaLengths: {},
            powerSocaNames: {}, powerSocaSplits: [], powerBreakoutType: null });
        app.normalizePowerBreakout(l);
    }
    app._circuitTailCache = null;
    app._distroFaceMemo = null;
    app.getDistros();
    for (let pass = 0; pass < 3; pass++) {
        for (const [name, id] of walls) {
            const l = app.project.layers.find(x => x.name === name);
            l.powerSocaDistro = {};
            for (const s of app.getSocaPlan(l)) l.powerSocaDistro[s.soca] = id;
            app._circuitTailCache = null;
        }
    }
    app.updateLayers(app.project.layers);
    app._persistDistros();
    app._restateNaming();
    app.renderHardwareDock();
    app.resetHistory('Distro Loads Show Seed');
    return walls.map(([name]) => {
        const l = app.project.layers.find(x => x.name === name);
        const legs = app.getSocaPlan(l).flatMap(s => s.legs);
        return { circuits: legs.length, atAvg: legs.filter(g => g.readsAvg).length,
                 tiles: legs.reduce((t, g) => t + g.tiles, 0),
                 onDistro: app.getSocaPlan(l).every(s => l.powerSocaDistro[s.soca]) };
    });
}"""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
                            + CLIENT_LOG)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.route('**/api/native-dialog/**', lambda r: r.fulfill(status=503, body='{}'))
    open_app(pg, e2e_server)
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(600)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(400)
    yield pg, errors
    context.close()


def setup(pg, **o):
    pg.wait_for_timeout(300)
    out = pg.evaluate(SETUP_JS, o)
    pg.evaluate("async () => { await window.app._layerSavesSettled(); }")
    pg.wait_for_timeout(300)
    return out


def test_the_show_reads_over_at_max_and_within_its_limits_at_average(page):
    pg, errors = page
    walls = setup(pg)
    assert sum(w['tiles'] for w in walls) == 1089, walls
    assert all(w['onDistro'] and w['circuits'] == w['atAvg'] for w in walls), walls
    out = pg.evaluate(READ_JS)
    for i in ('d1', 'd2'):
        d = out['distros'][i]
        assert d['limitA'] == 320, d
        assert d['max']['over'] is True and d['ampsMax'] > 320, d
        assert d['over'] is False and d['amps'] < 320, d
        # every circuit at average: the busiest leg exactly half
        assert abs(d['amps'] * 2 - d['ampsMax']) < 0.01, d
        for k in 'XYZ':
            assert abs(d['legs'][k]['amps'] * 2 - d['max']['legs'][k]['amps']) < 0.01, d['legs']
        assert d['card']['over'] is False and d['card']['use'] == f"{d['amps']:.1f}/320 A", d['card']
        assert f"At max: {d['ampsMax']:.1f} A worst leg " in d['card']['useTitle'], d['card']
        assert 'over its 320 A limit' in d['card']['useTitle'], d['card']
    for i in ('s1', 's2'):
        s = out['services'][i]
        assert s['over'] is False and s['max']['over'] is True, s
        assert abs(s['amps'] * 2 - s['max']['amps']) < 0.01, s
    assert not [w for w in out['strip'] if 'OVER' in w['text']], out['strip']
    assert errors == [], errors


def test_the_same_show_planned_by_max_reads_over_as_before(page):
    """The switch off: the packer lays the walls at max, every circuit
    reads at max, the distros and services OVER, and no `max` rides along."""
    pg, errors = page
    walls = setup(pg, avg=False)
    assert all(w['atAvg'] == 0 for w in walls), walls
    out = pg.evaluate(READ_JS)
    for i in ('d1', 'd2'):
        d = out['distros'][i]
        assert d['over'] is True and d['max'] is None and 'max' not in d['keys'], d
    for i in ('s1', 's2'):
        assert out['services'][i]['over'] is True and out['services'][i]['max'] is None
    assert len([w for w in out['strip'] if w['text'].endswith('OVER')]) >= 4, out['strip']
    assert errors == [], errors


def test_the_totals_keep_their_max_and_average_columns(page):
    pg, errors = page
    setup(pg)
    t = pg.evaluate("() => { const c = window.app.getPowerCounts();"
                    " return { watts: c.totalWatts, avg: c.totalWattsAvg, a3: c.threePhaseAmps, a3avg: c.threePhaseAmpsAvg }; }")
    assert t['watts'] == 1089 * 250 and t['avg'] == 1089 * 125, t
    assert abs(t['a3'] - 1089 * 250 / (208 * 1.73)) < 0.01, t
    assert abs(t['a3avg'] - 1089 * 125 / (208 * 1.73)) < 0.01, t
    assert errors == [], errors

"""Distro and service loads read at average for screens planned by average
(owner, 2026-12-17).

A circuit that reads at average (circuitReadsAverage: its screen plans
circuits by average power and has an average figure, and every cabinet on
it does too) counts at its AVERAGE watts in its distro's load and in the
service's: the legs, the busiest leg, the imbalance, the main limit and
OVER, the tray's distro and service cards, the warnings strip, the binder's
Distro and Service sheets and phase balance. Every other circuit counts at
its max, as always. No new mark on the card: the max is in the hover, and
the log carries both figures. A show with no screen planned by average
reads exactly as it did.

The walls here are 6 x 6 tiles, 250 W max and 125 W average a tile, each
circuit drawn by hand as one row of six tiles (so planning by average does
not repack them): 1,500 W a circuit, 7.21 A at 208 V, 3.61 A at average.
Six circuits make one full multi; on a 120/208 distro its circuits ride
the leg pairs XY YZ ZX XY YZ ZX, so each leg carries 2 x 7.21 x 1.732 =
24.98 A at max, 12.49 A at average.

Two walls on one 60 A distro (80% limit 48 A), AVG planned by average and
MAX planned by max: each leg 12.49 + 24.98 = 37.47 A, within 48 A; at max
49.96 A, OVER.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_distro_loads_at_average.py
"""

import math
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402
from test_paper_r4 import BINDER_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Every line the page sends to the app log, kept in window.__clog.
CLIENT_LOG = (
    "window.__clog = [];"
    "(function () { const send = navigator.sendBeacon && navigator.sendBeacon.bind(navigator);"
    " navigator.sendBeacon = (u, b) => { try { b.text().then(t => { const j = JSON.parse(t);"
    " window.__clog.push({ action: j.action, details: j.details }); }); } catch (e) {}"
    " return send ? send(u, b) : true; }; })();"
)

I_MAX = 1500 / 208
I_AVG = 750 / 208
LEG_MAX = 2 * I_MAX * math.sqrt(3)      # one full 208 V multi, each leg
LEG_AVG = 2 * I_AVG * math.sqrt(3)

# Three 6 x 6 walls: AVG and MAX with an average figure, NOAVG without one.
SEED_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.services; delete proj.port_assignments; delete proj.pullSheet;
    await j('PUT', '/api/project', proj);
    for (const [name, x] of [['AVG', 0], ['MAX', 2000], ['NOAVG', 4000]]) {
        await j('POST', '/api/layer/add', {name, columns: 6, rows: 6,
            cabinet_width: 200, cabinet_height: 200, panel_width_mm: 500, panel_height_mm: 500,
            panel_weight: 8, weight_unit: 'kg', offset_x: x, offset_y: 0});
    }
    const p = await j('GET', '/api/project');
    const app = window.app;
    app.project = p;
    app.dedupeProjectLayers && app.dedupeProjectLayers('distro_loads_avg_seed');
    app.currentLayer = p.layers[0];
    app.selectedLayerIds = new Set([p.layers[0].id]);
    app.renderLayers();
    return p.layers.map(l => l.name);
}""")

# The show reshaped in the page. `walls` names the walls in the show (the
# rest are hidden, so they load nothing): each with its own fields, and
#   per: tiles a circuit, drawn by hand in rows (serpentine)
#   distro: the distro every multi of it goes on
#   numbers: { soca: output number } pinned
#   cross: [[row, col]] of a PEER wall's tiles its last circuit carries
#          too (a group wall's crossing circuit), with `peer` its name
# `distros`, `services`, `groups` as stored. History starts here.
SETUP_JS = """(o) => {
    const app = window.app;
    app.project.groups = (o.groups || []).map(g => JSON.parse(JSON.stringify(g)));
    const byName = (n) => app.project.layers.find(l => l.name === n);
    for (const l of app.project.layers) {
        const w = (o.walls || {})[l.name];
        Object.assign(l, {
            visible: !!w, locked: false, group_id: null,
            powerVoltage: 208, powerAmperage: 20, panelWatts: 250,
            panelWattsAvg: l.name === 'NOAVG' ? null : 125, powerPlanAverage: false,
            powerOrganized: true, powerMaximize: false,
            powerFlowPattern: 'custom', powerCustomPaths: {}, powerCustomIndex: 1,
            powerSocaDistro: {}, powerSocaNumber: {}, powerSocaPhasePos: {}, powerSocaLengths: {},
            powerSocaNames: {}, powerSocaSplits: [], powerBreakoutType: null,
        });
        if (!w) continue;
        const fields = Object.assign({}, w);
        ['per', 'distro', 'numbers', 'cross', 'peer', 'skip'].forEach(k => delete fields[k]);
        Object.assign(l, fields);
        // the tiles in rows, serpentine, `per` to a circuit
        const cells = [];
        for (let r = 0; r < l.rows; r++) {
            for (let c = 0; c < l.columns; c++) {
                const col = r % 2 ? l.columns - 1 - c : c;
                if (!(w.skip || []).some(([sr, sc]) => sr === r && sc === col)) cells.push({ row: r, col });
            }
        }
        const paths = {};
        const per = w.per || 6;
        for (let i = 0; i * per < cells.length; i++) paths[String(i + 1)] = cells.slice(i * per, (i + 1) * per);
        if (w.cross) {
            const peer = byName(w.peer);
            const last = String(Object.keys(paths).length);
            paths[last] = paths[last].concat(w.cross.map(([row, col]) => ({ row, col, layerId: peer.id })));
        }
        l.powerCustomPaths = paths;
        l.powerCustomIndex = Object.keys(paths).length + 1;
        app.normalizePowerBreakout(l);
    }
    for (const g of app.project.groups) {
        for (const id of g.layer_ids) { const l = app.project.layers.find(x => x.id === id); if (l) l.group_id = g.id; }
    }
    app.project.distros = (o.distros || []).map(d => JSON.parse(JSON.stringify(d)));
    if (o.services) app.project.services = o.services.map(s => JSON.parse(JSON.stringify(s)));
    else delete app.project.services;
    app._circuitTailCache = null;
    app._distroFaceMemo = null;
    app.getDistros();
    for (const [name, w] of Object.entries(o.walls || {})) {
        const l = byName(name);
        if (!w.distro) continue;
        for (const s of app.getSocaPlan(l)) l.powerSocaDistro[s.soca] = w.distro;
        Object.assign(l.powerSocaNumber, w.numbers || {});
    }
    app._circuitTailCache = null;
    app.updateLayers(app.project.layers);
    app._persistDistros();
    app._restateNaming();
    app.renderHardwareDock();
    app.resetHistory('Distro Loads Average Seed');
    return Object.fromEntries(Object.keys(o.walls || {}).map(n => [n, app.getSocaPlan(byName(n)).map(s => s.legs.length)]));
}"""

# Every figure of the distro and service loads, and what the tray shows.
READ_JS = """() => {
    const app = window.app;
    app._circuitTailCache = null;
    app.renderHardwareDock();
    const r1 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
    const legsOf = (L) => (L && L.legs ? Object.fromEntries(L.legs.names.map(k =>
        [k, { amps: r1(L.legs[k].amps), watts: r1(L.legs[k].watts), over: !!L.legs[k].over }])) : null);
    const figs = (L) => (L ? {
        watts: r1(L.watts), amps: r1(L.amps), balancedAmps: r1(L.balancedAmps), amps3: r1(L.amps3),
        worstLeg: L.worstLeg || null, pct: r1(L.pct), over: !!L.over, imbalancePct: r1(L.imbalancePct),
        legs: legsOf(L), neutral: L.neutral ? r1(L.neutral.amps) : null,
        thru: L.thru ? { amps: r1(L.thru.amps), over: !!L.thru.over,
                         legs: L.thru.legs ? Object.fromEntries(Object.entries(L.thru.legs).map(([k, a]) => [k, r1(a)])) : null } : null,
    } : null);
    const card = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const use = el.querySelector('.hw-dock-unit-use');
        const legs = el.querySelector('.hw-dock-legs');
        return {
            use: use ? use.textContent : null, useTitle: use ? use.title : null,
            over: !!el.querySelector('.hw-dock-unit-flag'),
            legs: legs ? legs.textContent : null, legsTitle: legs ? legs.title : null,
            thruTitle: el.querySelector('.hw-dock-thru') ? el.querySelector('.hw-dock-thru').title : null,
        };
    };
    const distros = {};
    for (const L of app.getDistroLoads()) {
        if (!L.id) continue;
        distros[L.id] = Object.assign(figs(L), {
            limitA: L.limitA, keys: Object.keys(L).sort(), accepted: !!L.overloadAccepted,
            max: L.max ? figs(L.max) : null, wattsMax: L.wattsMax == null ? null : r1(L.wattsMax),
            ampsMax: L.ampsMax == null ? null : r1(L.ampsMax),
            socas: L.socas.map(s => ({ name: s.name, layer: s.layer, watts: r1(s.watts),
                                       wattsMax: s.wattsMax == null ? null : r1(s.wattsMax), keys: Object.keys(s).sort() })),
            card: card(`[data-lrd-distro="${L.id}"]`),
            atMax: app.loadAtMaxText(L, app.getDistros().find(d => d.id === L.id)),
        });
    }
    const services = {};
    for (const S of app.getServiceLoads()) {
        services[S.id] = Object.assign(figs(S), {
            limitA: S.limitA, keys: Object.keys(S).sort(),
            max: S.max ? figs(S.max) : null,
            card: card(`[data-lrd-service="${S.id}"]`),
        });
    }
    return {
        distros, services,
        strip: (app._dockPowerWarnings || []).map(w => ({ text: w.text, mild: !!w.mild, title: w.title || null,
                                                          offer: w.offer ? w.offer.label : null })),
        stripTitles: [...document.querySelectorAll('.hw-dock-issue')].map(r => r.title),
    };
}"""

# A 120/208 distro of `rating` amps, as stored.
def us208(i='d1', rating=60, **kw):
    return dict({'id': i, 'name': i.upper(), 'ratingA': rating, 'system': '120/208'}, **kw)


def svc(i='s1', rating=60, system='120/208', **kw):
    return dict({'id': i, 'name': 'HOUSE ' + i.upper(), 'ratingA': rating, 'system': system,
                 'voltage': {'120/208': 208, '120/240': 240, '230/400': 400}.get(system, 120),
                 'phase': 3 if system in ('120/208', '230/400') else 1}, **kw)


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
    pg.evaluate("() => { window.app._hwPopoverClose && window.app._hwPopoverClose(); }")
    n = pg.evaluate(SETUP_JS, o)
    pg.evaluate("async () => { await window.app._layerSavesSettled(); }")
    pg.wait_for_timeout(200)
    return n


def read(pg):
    return pg.evaluate(READ_JS)


def near(a, b, tol=0.01):
    return a is not None and b is not None and abs(a - b) <= tol


# The fields a distro record carries in a show with no screen planned by
# average: exactly what it carried before.
PLAIN_KEYS = sorted(['id', 'name', 'location', 'ratingA', 'voltage', 'phase', 'system', 'watts', 'amps',
                     'balancedAmps', 'amps3', 'worstLeg', 'pct', 'limitA', 'limitPct', 'main100', 'over',
                     'overloadAccepted', 'legs', 'imbalancePct', 'neutral', 'legPhasor', 'socas', 'boxes'])

TWO = {'AVG': {'powerPlanAverage': True, 'distro': 'd1'}, 'MAX': {'distro': 'd1'}}


def _same_figures(a, b, tol=0.002):
    """Two figs() records alike, figure by figure."""
    for k in ('watts', 'amps', 'balancedAmps', 'amps3', 'pct', 'imbalancePct', 'neutral'):
        if a[k] is None or b[k] is None:
            assert a[k] == b[k], (k, a, b)
        else:
            assert abs(a[k] - b[k]) <= tol * max(1, abs(b[k])), (k, a[k], b[k])
    assert a['over'] == b['over'], (a, b)
    assert (a['legs'] is None) == (b['legs'] is None), (a, b)
    for k in (a['legs'] or {}):
        assert abs(a['legs'][k]['amps'] - b['legs'][k]['amps']) <= tol * max(1, b['legs'][k]['amps']), (k, a, b)
        assert a['legs'][k]['over'] == b['legs'][k]['over'], (k, a, b)


# ── the distro ────────────────────────────────────────────────────────────

def test_the_distro_legs_add_the_average_circuits_at_average_and_the_max_circuits_at_max(page):
    pg, errors = page
    plan = setup(pg, walls=TWO, distros=[us208()])
    assert plan == {'AVG': [6], 'MAX': [6]}, plan
    d = read(pg)['distros']['d1']
    for k in ('X', 'Y', 'Z'):
        assert near(d['legs'][k]['amps'], LEG_AVG + LEG_MAX), d['legs']
        assert near(d['max']['legs'][k]['amps'], 2 * LEG_MAX), d['max']['legs']
    assert near(d['watts'], 6 * 750 + 6 * 1500) and near(d['wattsMax'], 12 * 1500), d
    assert near(d['amps'], LEG_AVG + LEG_MAX) and near(d['ampsMax'], 2 * LEG_MAX), d
    assert d['limitA'] == 48, d
    # within 48 A at average; OVER at max
    assert d['over'] is False and d['max']['over'] is True, d
    assert not any(d['legs'][k]['over'] for k in 'XYZ'), d
    assert all(d['max']['legs'][k]['over'] for k in 'XYZ'), d
    assert d['imbalancePct'] < 0.01 and d['max']['imbalancePct'] < 0.01, d
    assert near(d['pct'], (LEG_AVG + LEG_MAX) / 60 * 100), d
    assert errors == [], errors


def test_the_average_figures_are_the_same_show_at_its_average_watts(page):
    """The figures at average are what the same circuits read with the
    average screen's tiles typed at 125 W and planned by max; the figures
    at max are the show planned by max, as dev/draft reads it."""
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208()])
    got = read(pg)['distros']['d1']
    setup(pg, walls={'AVG': {'panelWatts': 125, 'distro': 'd1'}, 'MAX': {'distro': 'd1'}}, distros=[us208()])
    at_avg = read(pg)['distros']['d1']
    setup(pg, walls={'AVG': {'distro': 'd1'}, 'MAX': {'distro': 'd1'}}, distros=[us208()])
    at_max = read(pg)['distros']['d1']
    _same_figures(got, at_avg)
    _same_figures(got['max'], at_max)
    assert at_max['max'] is None and at_avg['max'] is None
    assert errors == [], errors


def test_the_multi_rows_carry_the_figure_they_count_at_and_the_max_beside_it(page):
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208()])
    socas = {s['layer']: s for s in read(pg)['distros']['d1']['socas']}
    assert near(socas['AVG']['watts'], 4500) and near(socas['AVG']['wattsMax'], 9000), socas
    assert near(socas['MAX']['watts'], 9000) and socas['MAX']['wattsMax'] is None, socas
    assert 'wattsMax' not in socas['MAX']['keys'], socas
    assert errors == [], errors


def test_a_show_with_no_screen_planned_by_average_reads_exactly_as_before(page):
    """Pinned figures and the record's own fields: no `max`, no
    `wattsMax`, nothing added to a multi's row."""
    pg, errors = page
    setup(pg, walls={'AVG': {'distro': 'd1'}, 'MAX': {'distro': 'd1'}}, distros=[us208(serviceId='s1')],
          services=[svc(rating=60)])
    out = read(pg)
    d = out['distros']['d1']
    assert d['keys'] == PLAIN_KEYS, d['keys']
    assert d['max'] is None and d['wattsMax'] is None and d['ampsMax'] is None, d
    assert all('wattsMax' not in s['keys'] for s in d['socas']), d['socas']
    for k in 'XYZ':
        assert near(d['legs'][k]['amps'], 2 * LEG_MAX, 0.001), d['legs']
    assert near(d['watts'], 18000, 1e-6) and d['over'] is True, d
    assert near(d['amps3'], 18000 / (208 * 1.73), 0.001), d
    assert near(d['balancedAmps'], 18000 / (208 * 1.73), 0.001), d
    s = out['services']['s1']
    assert 'max' not in s['keys'] and 'wattsMax' not in s['keys'], s['keys']
    assert near(s['amps'], 2 * LEG_MAX, 0.001) and s['over'] is True, s
    # the hover says nothing new
    assert 'At max' not in (d['card']['useTitle'] or ''), d['card']
    assert 'At max' not in (d['card']['legsTitle'] or ''), d['card']
    assert d['atMax'] == '', d
    assert errors == [], errors


def test_a_screen_planned_by_average_with_no_average_figure_reads_at_max(page):
    pg, errors = page
    setup(pg, walls={'NOAVG': {'powerPlanAverage': True, 'distro': 'd1'}, 'MAX': {'distro': 'd1'}},
          distros=[us208()])
    d = read(pg)['distros']['d1']
    assert d['max'] is None and 'max' not in d['keys'], d
    for k in 'XYZ':
        assert near(d['legs'][k]['amps'], 2 * LEG_MAX), d['legs']
    assert d['over'] is True, d
    assert errors == [], errors


def test_over_at_average_is_still_over_and_the_strip_and_its_hover_say_both(page):
    """A 40 A distro (32 A limit): 37.5 A at average is over. The strip
    reads the average with the max in the row's hover, and Accept overload
    is offered."""
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208(rating=40)])
    out = read(pg)
    d = out['distros']['d1']
    assert d['over'] is True and near(d['amps'], LEG_AVG + LEG_MAX), d
    rows = [w for w in out['strip'] if w['text'].startswith('D1') and 'OVER' in w['text']]
    assert len(rows) == 1, out['strip']
    assert f"{LEG_AVG + LEG_MAX:.1f} A / 32 A" in rows[0]['text'], rows
    assert rows[0]['offer'] == 'Accept overload', rows
    assert rows[0]['title'].startswith(f"At max: {2 * LEG_MAX:.1f} A worst leg "), rows
    assert 'over its 32 A limit' in rows[0]['title'], rows
    assert rows[0]['title'] in out['stripTitles'], out['stripTitles']
    assert errors == [], errors


def test_over_at_max_but_within_at_average_is_not_over_anywhere(page):
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208()])
    out = read(pg)
    d = out['distros']['d1']
    assert d['over'] is False and d['card']['over'] is False, d
    assert not [w for w in out['strip'] if w['text'].startswith('D1')], out['strip']
    # the card's face reads the average, the max in the hover only
    assert d['card']['use'] == f"{LEG_AVG + LEG_MAX:.1f}/48 A", d['card']
    assert f"At max: {2 * LEG_MAX:.1f} A worst leg " in d['card']['useTitle'], d['card']
    assert 'over its 48 A limit' in d['card']['useTitle'], d['card']
    assert 'Screens planned by average power count at their average.' in d['card']['useTitle'], d['card']
    assert 'At max' not in d['card']['use'] and 'max' not in d['card']['legs'], d['card']
    n = round(LEG_AVG + LEG_MAX)
    assert d['card']['legs'].startswith(f'LEGSX {n}AY {n}AZ {n}A'), d['card']
    m = round(2 * LEG_MAX)
    assert d['card']['legsTitle'].endswith(f'At max: X {m} A · Y {m} A · Z {m} A.'), d['card']
    assert errors == [], errors


def test_main_100_percent_rated_holds_the_legs_to_the_whole_rating(page):
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208(rating=48, main100=True)])
    d = read(pg)['distros']['d1']
    assert d['limitA'] == 48, d
    assert d['over'] is False and d['max']['over'] is True, d
    assert 'over its 48 A limit' in d['card']['useTitle'], d['card']
    setup(pg, walls=TWO, distros=[us208(rating=60, main100=True)])
    d = read(pg)['distros']['d1']
    assert d['limitA'] == 60 and d['over'] is False and d['max']['over'] is False, d
    assert 'within its 60 A limit' in d['card']['useTitle'], d['card']
    assert errors == [], errors


def test_an_accepted_overload_reads_amber_with_the_max_in_the_hover(page):
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208(rating=40, overloadAccepted=True)])
    out = read(pg)
    d = out['distros']['d1']
    assert d['over'] is True and d['accepted'] is True, d
    rows = [w for w in out['strip'] if w['text'].startswith('D1')]
    assert len(rows) == 1 and rows[0]['mild'] and rows[0]['text'].endswith(': over, accepted'), rows
    assert rows[0]['title'].startswith('At max: '), rows
    # accepted, and within its limit at average: no line at all
    setup(pg, walls=TWO, distros=[us208(rating=60, overloadAccepted=True)])
    out = read(pg)
    assert not [w for w in out['strip'] if w['text'].startswith('D1')], out['strip']
    assert errors == [], errors


def test_imbalance_and_the_worst_leg_read_at_average(page):
    """AVG's four circuits (XY YZ ZX XY) beside a balanced MAX multi: X
    and Y carry an extra circuit; the imbalance is figured on the legs as
    they read."""
    pg, errors = page
    setup(pg, walls={'AVG': {'powerPlanAverage': True, 'per': 9, 'distro': 'd1'}, 'MAX': {'distro': 'd1'}},
          distros=[us208()])
    setup_avg = read(pg)['distros']['d1']
    setup(pg, walls={'AVG': {'panelWatts': 125, 'per': 9, 'distro': 'd1'}, 'MAX': {'distro': 'd1'}},
          distros=[us208()])
    oracle = read(pg)['distros']['d1']
    _same_figures(setup_avg, oracle)
    assert setup_avg['worstLeg'] == oracle['worstLeg'], (setup_avg, oracle)
    assert setup_avg['imbalancePct'] > 1, setup_avg
    # the max reads a different imbalance: AVG's share doubles
    assert abs(setup_avg['max']['imbalancePct'] - setup_avg['imbalancePct']) > 0.5, setup_avg
    assert errors == [], errors


# ── mixed circuits ────────────────────────────────────────────────────────

def test_a_multi_shared_by_a_screen_planned_by_average_and_one_by_max(page):
    """Three circuits of each wall pinned to output 1: one box, its row the
    average circuits at average and the max ones at max."""
    pg, errors = page
    setup(pg, walls={'AVG': {'powerPlanAverage': True, 'per': 12, 'distro': 'd1', 'numbers': {'1': 1}},
                     'MAX': {'per': 12, 'distro': 'd1', 'numbers': {'1': 1}}},
          distros=[us208()])
    d = read(pg)['distros']['d1']
    assert len(d['socas']) == 1, d['socas']
    row = d['socas'][0]
    assert near(row['watts'], 3 * 1500 + 3 * 3000), row
    assert near(row['wattsMax'], 6 * 3000), row
    assert near(d['watts'], 13500) and near(d['wattsMax'], 18000), d
    assert errors == [], errors


GROUP_JS = """async (g) => {
    const app = window.app;
    app.project.groups = g ? [g] : [];
    for (const l of app.project.layers) l.group_id = g && g.layer_ids.includes(l.id) ? g.id : null;
    await app._commitGroupChange(g ? 'Group Walls' : 'Ungroup Walls');
    app._circuitTailCache = null;
}"""


def test_a_circuit_shared_by_a_screen_planned_by_max_reads_at_max(page):
    """AVG and MAX grouped; AVG's last circuit carries three of MAX's
    tiles too. That circuit reads at max (circuitReadsAverage), so the
    distro counts it at max; AVG's other circuits count at average."""
    pg, errors = page
    ids = pg.evaluate("() => Object.fromEntries(window.app.project.layers.map(l => [l.name, l.id]))")
    group = {'id': 'g1', 'name': 'WALL', 'layer_ids': [ids['AVG'], ids['MAX']]}
    walls = {'AVG': {'powerPlanAverage': True, 'distro': 'd1', 'cross': [[0, 0], [0, 1], [0, 2]], 'peer': 'MAX'},
             'MAX': {'skip': [[0, 0], [0, 1], [0, 2]], 'per': 33}}
    try:
        pg.evaluate(GROUP_JS, group)
        setup(pg, groups=[group], walls=walls, distros=[us208()])
        legs = pg.evaluate("""() => { const app = window.app;
            const l = app.project.layers.find(x => x.name === 'AVG');
            return app.getSocaPlan(l).flatMap(s => s.legs.map(g => [g.circuit, g.watts, g.wattsAvg == null ? null : g.wattsAvg, !!g.readsAvg])); }""")
        assert len(legs) == 6, legs
        assert all(g[3] for g in legs[:5]) and legs[5][3] is False, legs
        assert legs[5][1] == 1500 + 750, legs
        d = read(pg)['distros']['d1']
        assert near(d['watts'], 5 * 750 + 2250), d
        assert near(d['wattsMax'], 5 * 1500 + 2250), d
    finally:
        pg.evaluate(GROUP_JS, None)
        setup(pg, walls={})
    assert errors == [], errors


# ── services ──────────────────────────────────────────────────────────────

def test_the_service_sums_its_distros_at_average_and_carries_the_max(page):
    pg, errors = page
    setup(pg, walls={'AVG': {'powerPlanAverage': True, 'distro': 'd1'}, 'MAX': {'distro': 'd1'},
                     'NOAVG': {'distro': 'd2'}},
          distros=[us208('d1', serviceId='s1'), us208('d2', serviceId='s1')], services=[svc(rating=80)])
    out = read(pg)
    s, d1, d2 = out['services']['s1'], out['distros']['d1'], out['distros']['d2']
    for k in 'XYZ':
        assert near(s['legs'][k]['amps'], d1['legs'][k]['amps'] + d2['legs'][k]['amps']), s
        assert near(s['max']['legs'][k]['amps'], d1['max']['legs'][k]['amps'] + d2['max']['legs'][k]['amps']), s
    assert near(s['amps'], LEG_AVG + 2 * LEG_MAX) and near(s['max']['amps'], 3 * LEG_MAX), s
    assert s['limitA'] == 64, s
    # 62.5 A within 64 A (80% of 80 A) at average; 74.9 A over it at max
    assert s['over'] is False and s['max']['over'] is True, s
    # d2 has nothing at average: its max is its figure
    _same_figures(d2['max'], d2)
    assert d2['atMax'] == '', d2
    assert errors == [], errors


def test_the_service_within_its_limit_at_average_is_not_over_and_its_card_hover_has_the_max(page):
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208('d1', serviceId='s1')], services=[svc(rating=60)])
    out = read(pg)
    s = out['services']['s1']
    assert s['over'] is False and s['max']['over'] is True, s
    assert s['card']['use'] == f"{LEG_AVG + LEG_MAX:.1f}/48 A" and s['card']['over'] is False, s['card']
    assert f"At max: {2 * LEG_MAX:.1f} A worst leg " in s['card']['useTitle'], s['card']
    assert 'over its 48 A limit' in s['card']['useTitle'], s['card']
    m = round(2 * LEG_MAX)
    assert s['card']['legsTitle'].endswith(f'At max: X {m} A · Y {m} A · Z {m} A.'), s['card']
    assert not [w for w in out['strip'] if 'service' in w['text'].lower()], out['strip']
    assert errors == [], errors


def test_a_distro_powered_thru_another_counts_once_on_the_service_at_average(page):
    pg, errors = page
    setup(pg, walls={'AVG': {'powerPlanAverage': True, 'distro': 'd2'}, 'MAX': {'distro': 'd1'}},
          distros=[us208('d1', rating=100, serviceId='s1', feeder={'ft': 50}),
                   us208('d2', feeder={'ft': 25, 'from': 'd1'})],
          services=[svc(rating=100)])
    out = read(pg)
    d1, s = out['distros']['d1'], out['services']['s1']
    assert d1['thru'] is not None, d1
    assert near(d1['thru']['amps'], LEG_AVG + LEG_MAX), d1['thru']
    assert near(d1['max']['thru']['amps'], 2 * LEG_MAX), d1['max']
    # the service counts each distro once
    assert near(s['amps'], LEG_AVG + LEG_MAX) and near(s['max']['amps'], 2 * LEG_MAX), s
    assert f"At max: {2 * LEG_MAX:.1f} A" in (d1['card']['thruTitle'] or ''), d1['card']
    assert errors == [], errors


def test_the_service_log_line_carries_both_figures(page):
    pg, errors = page
    pg.evaluate("() => { window.__clog.length = 0; }")
    setup(pg, walls=TWO, distros=[us208('d1', serviceId='slog')], services=[svc('slog', rating=40)])
    read(pg)
    pg.wait_for_function("() => window.__clog.some(x => x.action === 'service_load_warning')", timeout=10000)
    line = pg.evaluate("() => window.__clog.filter(x => x.action === 'service_load_warning').pop().details")
    assert line['over'] is True, line
    assert line['amps'] == round(LEG_AVG + LEG_MAX, 1), line
    assert line['ampsMax'] == round(2 * LEG_MAX, 1) and line['overMax'] is True, line
    assert f"(at max)" not in line['_msg'] and f"({2 * LEG_MAX:.1f} A at max)" in line['_msg'], line
    assert errors == [], errors


# ── the binder ────────────────────────────────────────────────────────────

def _binder_pairs(pg, title):
    b = pg.evaluate(BINDER_JS, {'cover': False})
    return b, [dict(k['pairs']) for k in b['kv'] if k['title'] == title]


def test_the_binder_service_and_distro_sheets_read_the_average(page):
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208('d1', serviceId='s1')], services=[svc(rating=60)])
    b, services = _binder_pairs(pg, 'Service')
    a = f"{LEG_AVG + LEG_MAX:.1f}"
    assert services, b['plan']
    load = services[0]['Load']
    assert load.startswith(f"X {a} · Y {a} · Z {a} A"), load
    assert '13.5 kW' in load and 'OVER' not in load, load
    tables = [t for t in b['tables'] if t['cols'][:2] == ['distro', 'rating']]
    assert tables and tables[0]['rows'][-1] == ['total', '60 A', a, a, a], tables
    distros = [p for p in (dict(k['pairs']) for k in b['kv'] if k['title'] == 'Distro') if 'Load' in p]
    assert distros and distros[0]['Load'].startswith(f"X {a} · Y {a} · Z {a} A"), distros
    assert 'OVER' not in distros[0]['Load'], distros
    logged = ' '.join(t for p in b['pages'] for t in p['logged'])
    assert '—' not in logged and '–' not in logged
    assert errors == [], errors


def test_the_binder_facts_power_in_reads_each_screen_at_the_figure_it_counts_at(page):
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208()])
    cells = pg.evaluate("""() => { const app = window.app;
        const book = app._binderBook(app.readBinderOptions(), { dry: true });
        const by = (n) => app.project.layers.find(l => l.name === n);
        return { avg: app._bFactsPowerIn(book, by('AVG')).text, max: app._bFactsPowerIn(book, by('MAX')).text }; }""")
    a, m = f"{LEG_AVG:.1f}", f"{LEG_MAX:.1f}"
    assert cells['avg'] == f"D1 · X {a} · Y {a} · Z {a}", cells
    assert cells['max'] == f"D1 · X {m} · Y {m} · Z {m}", cells
    assert errors == [], errors


# ── phase balance ─────────────────────────────────────────────────────────

def test_balance_scores_the_legs_as_they_read(page):
    """AVG's four circuits alone on the distro: Balance's figures before
    are the LEGS line's own, at average."""
    pg, errors = page
    setup(pg, walls={'AVG': {'powerPlanAverage': True, 'per': 9, 'distro': 'd1'}}, distros=[us208()])
    d = read(pg)['distros']['d1']
    r = pg.evaluate("() => { const r = window.app.suggestPhaseBalance('d1');"
                    " return { before: r.before, after: r.after, busiest: r.beforeBusiest, afterBusiest: r.afterBusiest,"
                    " moves: r.moves.length }; }")
    worst = max(d['legs'][k]['amps'] for k in 'XYZ')
    assert near(r['busiest'], worst), (r, d)
    assert near(r['before'], d['imbalancePct']), (r, d)
    # at average, half what the same legs read at max
    assert near(worst * 2, max(d['max']['legs'][k]['amps'] for k in 'XYZ'), 0.02), d
    assert r['afterBusiest'] <= r['busiest'] + 1e-6, r
    assert errors == [], errors


def test_the_balance_log_lines_give_the_legs_at_max_beside_them(page):
    pg, errors = page
    setup(pg, walls={'AVG': {'powerPlanAverage': True, 'per': 9, 'distro': 'd1'}}, distros=[us208()])
    out = pg.evaluate("() => { const app = window.app; const legs = app._balanceLegsForLog(null);"
                      " return { legs, text: app._balanceLegsText(legs) }; }")
    rec = out['legs']['D1']
    assert set(rec['atMax']) == {'X', 'Y', 'Z'}, rec
    assert all(near(rec['atMax'][k], 2 * rec[k], 0.11) for k in 'XYZ'), rec
    assert '(at max X ' in out['text'], out
    # a show with nothing at average: the line as it was
    setup(pg, walls={'AVG': {'per': 9, 'distro': 'd1'}}, distros=[us208()])
    out = pg.evaluate("() => { const app = window.app; const legs = app._balanceLegsForLog(null);"
                      " return { legs, text: app._balanceLegsText(legs) }; }")
    assert 'atMax' not in out['legs']['D1'] and 'at max' not in out['text'], out
    assert errors == [], errors


# ── the switch, live ──────────────────────────────────────────────────────

def test_checking_plan_by_average_moves_the_figures_live_and_undo_redo_put_them_back(page):
    pg, errors = page
    setup(pg, walls={'AVG': {'distro': 'd1'}, 'MAX': {'distro': 'd1'}},
          distros=[us208('d1', serviceId='s1')], services=[svc(rating=60)])
    before = read(pg)
    pg.evaluate("""async () => { const app = window.app;
        const l = app.project.layers.find(x => x.name === 'AVG');
        app.selectLayer(l);
        app.loadLayerToInputs();
        document.getElementById('power-plan-average').click();
        await app._layerSavesSettled(); }""")
    pg.wait_for_timeout(300)
    on = read(pg)
    assert on['distros']['d1']['over'] is False and before['distros']['d1']['over'] is True, (before, on)
    assert near(on['distros']['d1']['amps'], LEG_AVG + LEG_MAX), on['distros']['d1']
    assert near(on['services']['s1']['amps'], LEG_AVG + LEG_MAX), on['services']['s1']
    _same_figures(on['distros']['d1']['max'], before['distros']['d1'])
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(500)
    undone = read(pg)
    _same_figures(undone['distros']['d1'], before['distros']['d1'], tol=1e-9)
    _same_figures(undone['services']['s1'], before['services']['s1'], tol=1e-9)
    assert undone['distros']['d1']['max'] is None, undone['distros']['d1']
    pg.evaluate("() => window.app.redo()")
    pg.wait_for_timeout(500)
    redone = read(pg)
    _same_figures(redone['distros']['d1'], on['distros']['d1'], tol=1e-9)
    _same_figures(redone['services']['s1'], on['services']['s1'], tol=1e-9)
    _same_figures(redone['distros']['d1']['max'], on['distros']['d1']['max'], tol=1e-9)
    assert errors == [], errors


# ── the binder's outputs column and Balance's rows (owner, 2026-12-14) ────

def _distro_sheet(pg):
    b = pg.evaluate(BINDER_JS, {'cover': False})
    table = [t for t in b['tables'] if t['cols'] == ['name', 'type', 'home run', 'screens', 'circuits', 'amps']]
    loads = [p['Load'] for p in (dict(k['pairs']) for k in b['kv'] if k['title'] == 'Distro') if 'Load' in p]
    assert table and loads, b['plan']
    return [r for r in table[0]['rows'] if r[0] != 'none'], loads[0]


def test_the_binder_distro_outputs_column_adds_up_to_its_load_line(page):
    """Each output's amps are its circuits at the figures they count at:
    AVG's multi 6 x 3.61 = 21.6 A, MAX's 6 x 7.21 = 43.3 A; at 208 V that
    is the Load line's 13.5 kW."""
    pg, errors = page
    setup(pg, walls=TWO, distros=[us208()])
    rows, load = _distro_sheet(pg)
    amps = {r[3]: float(r[5]) for r in rows}
    assert amps == {'AVG': round(6 * I_AVG, 1), 'MAX': round(6 * I_MAX, 1)}, rows
    kw = float(load.split(' kW')[0].split(' · ')[-1])
    assert kw == 13.5 and abs(sum(amps.values()) * 208 / 1000 - kw) < 0.05, (amps, load)
    assert errors == [], errors


def test_on_a_one_hot_distro_the_outputs_column_sums_to_the_load(page):
    """120 V, one hot: AVG 37.5 A, MAX 75.0 A, and the Load line's 112.5 A."""
    pg, errors = page
    setup(pg, walls={'AVG': {'powerVoltage': 120, 'powerPlanAverage': True, 'distro': 'd1'},
                     'MAX': {'powerVoltage': 120, 'distro': 'd1'}},
          distros=[{'id': 'd1', 'name': 'D1', 'ratingA': 200, 'system': '120'}])
    rows, load = _distro_sheet(pg)
    amps = {r[3]: float(r[5]) for r in rows}
    assert amps == {'AVG': 37.5, 'MAX': 75.0}, rows
    assert load.startswith('112.5 A'), load
    assert abs(sum(amps.values()) - 112.5) < 1e-9, amps
    assert errors == [], errors


def test_a_show_with_no_screen_planned_by_average_keeps_its_outputs_column(page):
    pg, errors = page
    setup(pg, walls={'AVG': {'distro': 'd1'}, 'MAX': {'distro': 'd1'}}, distros=[us208()])
    rows, load = _distro_sheet(pg)
    assert {r[3]: r[5] for r in rows} == {'AVG': f'{6 * I_MAX:.1f}', 'MAX': f'{6 * I_MAX:.1f}'}, rows
    assert '18.0 kW' in load, load
    assert errors == [], errors


# Two partly filled multis, four circuits each (XY YZ ZX XY): X and Y
# carry one more circuit than Z. MAX is locked, so Balance holds it and
# offers to move AVG's circuits.
FOUR_EACH = {'AVG': {'powerPlanAverage': True, 'per': 9, 'distro': 'd1'},
             'MAX': {'per': 9, 'distro': 'd1', 'locked': True}}

BALANCE_JS = """() => {
    const app = window.app;
    app._circuitTailCache = null;
    const targets = app._balanceTargets('d1').map(t => ({ layer: t.layerName || (t.layer && t.layer.name),
        amps: t.amps.map(a => Math.round(a * 1000) / 1000),
        ampsMax: (t.ampsMax || []).map(a => Math.round(a * 1000) / 1000) }));
    app.showBalanceDialog('d1');
    const modal = document.getElementById('balance-modal');
    const rows = modal ? [...modal.querySelectorAll('tr.balance-circuit-move')].map(tr => ({
        text: tr.cells[0].textContent.replace(/\\s+/g, ' ').trim(), title: tr.getAttribute('title') })) : [];
    const moves = app.suggestPhaseBalance('d1').moves.map(m => m.layerName);
    if (modal) modal.remove();
    return { targets, rows, moves };
}"""


def test_balance_rows_read_each_circuit_at_its_counted_figure_with_the_max_in_the_hover(page):
    pg, errors = page
    setup(pg, walls=FOUR_EACH, distros=[us208()])
    out = pg.evaluate(BALANCE_JS)
    t = {x['layer']: x for x in out['targets']}
    full_avg, full_max = 9 * 125 / 208, 9 * 250 / 208
    assert all(near(a, full_avg, 0.001) for a in t['AVG']['amps']), t
    assert all(near(a, full_max, 0.001) for a in t['AVG']['ampsMax']), t
    assert all(near(a, full_max, 0.001) for a in t['MAX']['amps']), t
    assert out['moves'] and out['rows'], out
    assert any(r['title'] for r in out['rows']), out
    for row in out['rows']:
        if row['text'].endswith(f'({full_avg:.1f} A)'):
            assert row['title'] == (f'At max: {full_max:.1f} A. Planned by average power, '
                                    'it counts at its average.'), row
        else:
            assert row['text'].endswith(f'({full_max:.1f} A)') and row['title'] is None, row
    assert errors == [], errors


def test_balance_rows_of_a_show_with_no_screen_planned_by_average_are_unchanged(page):
    pg, errors = page
    setup(pg, walls={'AVG': {'per': 9, 'distro': 'd1'}, 'MAX': {'per': 9, 'distro': 'd1'}}, distros=[us208()])
    out = pg.evaluate(BALANCE_JS)
    full_max = 9 * 250 / 208
    for x in out['targets']:
        assert x['amps'] == x['ampsMax'] and all(near(a, full_max, 0.001) for a in x['amps']), x
    assert out['rows'], out
    assert all(r['title'] is None and r['text'].endswith(f'({full_max:.1f} A)') for r in out['rows']), out
    assert errors == [], errors

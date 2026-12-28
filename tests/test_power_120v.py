"""The 110V screen voltage is 120V (owner, 2026-12-04: "They will all use
120v then" / "120v on all. Set 110 to 120v").

  * The Voltage lists (the sidebar and Preferences) offer 120V where they
    offered 110V, and a new screen, the Preferences default and the
    server's own default are 120V.
  * Every line-to-neutral circuit of a 120/208 service is 120V: a 1,500 W
    circuit is 12.5 A (it read 1,500 / 110 = 13.6 A), and an 18,000 W wall
    is 50.0 A on each leg and 50.0 A 3φ (it read 54.5 A).
  * A show saved before it opens with its 110V screens at 120V, every
    figure read at 120V, and its circuits as they were packed at 110V
    until the screen's power is edited; then they pack at 120V. A Custom
    figure typed in this build, 110 included, stays as typed.
  * An old Preferences record and an old panel preset at 110 read 120.

Every expected figure is worked by hand beside its assert.

Run locally:
    "C:/Users/Blue Iris/.venvs/led-raster/Scripts/python.exe" scripts/run_tests.py --files tests/test_power_120v.py
"""

import json

import pytest
from conftest import replaces_show

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


FETCH_COUNT_JS = """(() => {
    const real = window.fetch;
    let out = 0;
    Object.defineProperty(window, '__lrdFetchesOut', { get: () => out, configurable: true });
    window.fetch = function (...args) {
        out++;
        const p = real.apply(this, args);
        p.then(() => { out--; }, () => { out--; });
        return p;
    };
})()"""


def _settle(pg):
    """Every fetch the page made has answered and every layer save landed."""
    pg.wait_for_function("() => window.__lrdFetchesOut === 0")
    pg.evaluate("async () => { await window.app._layerSavesSettled(); }")
    pg.wait_for_function("() => window.__lrdFetchesOut === 0 && !window.app._saveStateTimer")


def _ready(pg, url):
    pg.goto(url, wait_until='domcontentloaded')
    pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)")
    _settle(pg)
    pg.locator('[data-mode="power"]').click()
    _settle(pg)


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(FETCH_COUNT_JS)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    _ready(pg, e2e_server)
    yield pg, errors, e2e_server
    context.close()


# A show built on the server, every wall 10 x 6 cabinets of 200 px, tl-h,
# not Organized, its own power fields from `screens`, stamped with `rules`
# (None: no stamp, a show from before the 2026-11-12 rules) and saved by
# `version`.
SHOW_JS = replaces_show("""async ({ screens, distros, rules, version }) => {
    const j = (method, url, body) => fetch(url, { method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) }).then(r => r.json());
    await window.app._layerSavesSettled();
    await fetch('/api/project/new', { method: 'POST' });
    const ids = [];
    for (let i = 0; i < screens.length; i++) {
        const made = await j('POST', '/api/layer/add', {
            name: screens[i].name, columns: screens[i].columns || 10, rows: screens[i].rows || 6,
            cabinet_width: 200, cabinet_height: 200, offset_x: i * 2200, offset_y: 0 });
        ids.push(made.id);
    }
    const p = await j('GET', '/api/project');
    p.layers = p.layers.filter(l => ids.includes(l.id));
    screens.forEach((s, i) => {
        const l = p.layers.find(x => x.id === ids[i]);
        const spec = Object.assign({}, s);
        delete spec.columns;
        delete spec.rows;
        Object.assign(l, {
            powerFlowPattern: 'tl-h', lastPowerFlowPattern: 'tl-h', powerCustomPath: false,
            powerOrganized: false, powerMaximize: false, powerCustomPaths: {},
            powerSocaDistro: {}, powerSocaNumber: {}, powerSocaSplits: [], powerSocaKeying: 'index',
            powerBreakoutType: 'soca-true1', locked: false,
        }, spec);
    });
    p.distros = distros || [];
    p.name = 'Older 110V Show';
    p.app_version = version;
    if (rules == null) delete p.powerRules;
    else p.powerRules = rules;
    return p;
}""")


def show(pg, screens, rules=2, version='1.7.0-beta.12', distros=None):
    project = pg.evaluate(SHOW_JS, {'screens': screens, 'distros': distros or [],
                                    'rules': rules, 'version': version})
    _settle(pg)
    return project


def open_file(pg, project, name='older-110v-show.json'):
    """File > Open with the show, the way the user does."""
    pg.evaluate("""() => {
        window.__loaded = false;
        const el = document.getElementById('status-message');
        const mo = new MutationObserver(() => {
            if (el.textContent === 'Project loaded') { window.__loaded = true; mo.disconnect(); }
        });
        mo.observe(el, { childList: true, characterData: true, subtree: true });
    }""")
    with pg.expect_file_chooser() as chooser:
        pg.evaluate("() => window.app.loadProjectFromFile()")
    chooser.value.set_files({'name': name, 'mimeType': 'application/json',
                             'buffer': json.dumps(project).encode('utf-8')})
    pg.wait_for_function("() => window.__loaded === true")
    _settle(pg)


# Each screen as the app has it: voltage (and the server's), the cabinets
# of every circuit, each circuit's amps, the mark and the sidebar's line.
READ_JS = """async () => {
    const app = window.app;
    app._circuitTailCache = null;
    const server = await (await fetch('/api/project')).json();
    const out = { _rules: app.project.powerRules, _serverRules: server.powerRules };
    app.project.layers.filter(l => (l.type || 'screen') === 'screen').forEach(l => {
        const srv = server.layers.find(x => x.id === l.id) || {};
        const circuits = app.screenCircuits(l);
        const amps = [];
        app.getSocaPlan(l).forEach(s => s.legs.forEach(g => amps.push(+g.amps.toFixed(4))));
        const mark = l.powerOldRules || null;
        out[l.name] = {
            volts: l.powerVoltage, serverVolts: srv.powerVoltage,
            n: circuits.map(c => c.panels.length),
            amps,
            mark: mark ? { at110: !!mark.at110, newRules: !!mark.newRules } : null,
            serverMark: !!(srv.powerOldRules && srv.powerOldRules.sig),
            line: app.powerBreakerSourceText(l),
            cap: app.circuitCapacity(l).watts,
        };
    });
    return out;
}"""


def read(pg):
    return pg.evaluate(READ_JS)


def select(pg, name):
    pg.evaluate("""(name) => {
        const app = window.app;
        const l = app.project.layers.find(x => x.name === name);
        app.selectLayer(l);
        app.loadLayerToInputs && app.loadLayerToInputs();
        app.updatePowerCapacityDisplay();
    }""", name)


def sidebar(pg):
    return pg.evaluate("""() => ({
        select: document.getElementById('power-voltage-select').value,
        custom: document.getElementById('power-voltage-custom').value,
        customShown: document.getElementById('power-voltage-custom').style.display !== 'none',
        watts: document.getElementById('power-watts-per-circuit').textContent,
        panels: document.getElementById('power-panels-per-circuit').textContent,
    })""")


# ── the lists and the defaults ──────────────────────────────────────────

def test_the_voltage_lists_offer_120_and_never_110(page):
    pg, errors, _ = page
    out = pg.evaluate("""async () => {
        const app = window.app;
        const opts = (id) => [...document.getElementById(id).options]
            .filter(o => !o.dataset.mixed).map(o => [o.value, o.textContent.trim()]);
        const made = await (await fetch('/api/layer/add', { method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'DEFAULT', columns: 2, rows: 2 }) })).json();
        await fetch('/api/layer/' + made.id, { method: 'DELETE' });
        return { side: opts('power-voltage-select'), prefs: opts('pref-power-voltage-select'),
                 stock: app._stockScreenVoltages(), dflt: app.getPreferencesDefaults().powerVoltage,
                 server: [made.powerVoltage, made.powerVoltageCustom] };
    }""")
    want = [['120', '120V'], ['208', '208V'], ['220', '220V'], ['230', '230V'],
            ['240', '240V'], ['custom', 'Custom']]
    assert out['side'] == want, out
    assert out['prefs'] == want, out
    assert out['stock'] == [120, 208, 220, 230, 240], out
    assert out['dflt'] == 120, out
    assert out['server'] == [120, 120], out
    _settle(pg)
    assert errors == [], errors


# ── the figures at 120V ─────────────────────────────────────────────────
#
# SHOW120 is a show this build saved: A120 is 10 x 6 cabinets at 300 W on
# 120V, 16 A, no distro. A circuit holds the whole 16 A (owner,
# 2026-12-17), 16 x 120 = 1,920 W, 6 cabinets (1,800 W): 10 circuits of 6,
# each 1,800 / 120 = 15.0 A. B120 is 3 x 4 cabinets at 500 W, Organized
# off: 1,920 / 500 = 3 cabinets, 4 circuits of 1,500 W, each 1,500 / 120 =
# 12.5 A (13.64 A at 110V).

def test_a_1500_w_circuit_reads_12_5_a(page):
    pg, errors, _ = page
    open_file(pg, show(pg, [
        {'name': 'A120', 'powerVoltage': 120, 'powerAmperage': 16, 'panelWatts': 300},
        {'name': 'B120', 'columns': 3, 'rows': 4, 'powerVoltage': 120, 'powerAmperage': 16,
         'panelWatts': 500},
    ], rules=4, version='1.8.0'), 'show-120.json')
    got = read(pg)
    assert got['A120']['n'] == [6] * 10, got['A120']
    assert got['A120']['amps'] == [15.0] * 10, got['A120']
    assert got['B120']['n'] == [3] * 4, got['B120']
    assert got['B120']['amps'] == [12.5] * 4, got['B120']
    assert got['A120']['mark'] is None and got['B120']['mark'] is None
    select(pg, 'B120')
    s = sidebar(pg)
    assert s['select'] == '120' and not s['customShown'], s
    assert s['watts'] == '1,920' and s['panels'] == '3', s
    assert errors == [], errors


# WALL A, 10 x 12 panels at 150 W = 18,000 W at 120V on a 120/208 distro,
# 20 A: a circuit holds 1,920 W, 12 panels, one row of ten (1,500 W) a
# circuit, 12 circuits on two multis, each leg four of them: 6,000 W /
# 120 = 50.0 A a leg, and the 3φ figure what each leg carries,
# 18,000 / (3 x 120) = 50.0 A (54.5 A at 110V).
LEGS_JS = """() => {
    const app = window.app;
    const l = app.project.layers[0];
    app._circuitTailCache = null;
    app.getSocaPlan(l).forEach(s => { l.powerSocaDistro[s.soca] = 'd1'; });
    app._circuitTailCache = null;
    app.selectLayer(l);
    app.updatePowerCapacityDisplay();
    app.refreshTotalsSidebar();
    const load = app.getDistroLoads().find(x => x.id === 'd1');
    return { legs: load.legs.names.map(k => +load.legs[k].amps.toFixed(4)),
             a3: l._powerTotalAmps3, distro3: load.amps3,
             side: document.getElementById('power-total-amps-3ph').textContent,
             total: (document.getElementById('power-totals-project-3ph') || {}).textContent || null };
}"""


def test_18000_w_at_120v_is_50_a_a_leg_and_50_a_3_phase(page):
    pg, errors, _ = page
    d1 = {'id': 'd1', 'name': 'D1', 'ratingA': 400, 'system': '120/208', 'input': 'cam400',
          'outputRows': [{'id': 'r1', 'connector': 'soca', 'count': 4, 'coupling': 'ln',
                          'breakerA': 20}]}
    open_file(pg, show(pg, [
        {'name': 'WALL A', 'columns': 10, 'rows': 12, 'powerVoltage': 120, 'powerAmperage': 20,
         'panelWatts': 150, 'powerOrganized': True},
    ], rules=3, version='1.7.0', distros=[d1]), 'show-18kw.json')
    out = pg.evaluate(LEGS_JS)
    assert out['legs'] == [50.0, 50.0, 50.0], out
    assert out['a3'] == pytest.approx(50.0, abs=1e-9), out
    assert out['distro3'] == pytest.approx(50.0, abs=1e-9), out
    assert out['side'] == '50.00 A', out
    assert out['total'] == '50.00 A', out
    assert errors == [], errors


# ── an older show ────────────────────────────────────────────────────────
#
# Saved by 1.7.0 beta 12 (powerRules 2, the 2026-11-12 rules already in):
#   W110   110V TRUE1, 20 A, 300 W, no distro. At 110V a circuit held
#          80%, 16 x 110 = 1,760 W, 5 cabinets: 12 circuits of 5 (1,500 W).
#          Today it holds the whole 20 A at 120V (owner, 2026-12-17),
#          2,400 W, 8 cabinets: 7 of 8 + 4.
#   SAME   110V, 15 A, 1,000 W: 12 x 110 = 1,320 W then and 15 x 120 =
#          1,800 W now both hold one cabinet, 60 circuits of 1. Nothing to
#          keep.
#   W208   208V, 20 A, 400 W: 80% then, 3,328 W, 8 cabinets, 7 of 8 + 4;
#          the whole 20 A now, 4,160 W, 10 cabinets: kept.
OLD = [
    {'name': 'W110', 'powerVoltage': 110, 'powerVoltageCustom': 110, 'powerAmperage': 20,
     'panelWatts': 300},
    {'name': 'SAME', 'powerVoltage': 110, 'powerVoltageCustom': 110, 'powerAmperage': 15,
     'panelWatts': 1000},
    {'name': 'W208', 'powerVoltage': 208, 'powerAmperage': 20, 'panelWatts': 400},
]
KEPT_LINE = ('Kept as the show was saved: 16 A a circuit. '
             "Any change to this screen's power packs them to 20 A.")


def test_a_110v_show_opens_at_120v_with_its_circuits_kept(page):
    pg, errors, url = page
    open_file(pg, show(pg, OLD))
    got = read(pg)
    assert got['_rules'] == 5 and got['_serverRules'] == 5, got
    for name in ('W110', 'SAME'):
        assert got[name]['volts'] == 120 and got[name]['serverVolts'] == 120, (name, got[name])
    assert got['W208']['volts'] == 208
    # W110's circuits as saved, 5 cabinets each, and every one read at
    # 120V: 1,500 / 120 = 12.5 A (13.6 A at 110V)
    assert got['W110']['n'] == [5] * 12, got['W110']
    assert got['W110']['amps'] == [12.5] * 12, got['W110']
    assert got['W110']['mark'] == {'at110': True, 'newRules': True}, got['W110']
    assert got['W110']['serverMark'], got['W110']
    assert got['W110']['cap'] == pytest.approx(1760), got['W110']
    assert got['W110']['line'] == KEPT_LINE, got['W110']
    # SAME packs the same either way: no mark, at 120V all the same
    assert got['SAME']['n'] == [1] * 60 and got['SAME']['mark'] is None, got['SAME']
    assert got['SAME']['amps'][0] == pytest.approx(1000 / 120, abs=1e-4), got['SAME']
    # W208 kept at 80% on no distro, as the show was saved
    assert got['W208']['n'] == [8] * 7 + [4], got['W208']
    assert got['W208']['mark'] == {'at110': False, 'newRules': True}, got['W208']
    select(pg, 'W110')
    s = sidebar(pg)
    assert s['select'] == '120' and not s['customShown'], s
    assert s['panels'] == '5', s
    shown = pg.evaluate("() => document.getElementById('power-amperage-source').textContent")
    assert shown == KEPT_LINE
    # saved and opened again, and the page reloaded: still as saved
    saved = json.loads(pg.evaluate("() => window.app.serializeProjectForFile()"))
    assert saved['powerRules'] == 5
    by = {l['name']: l for l in saved['layers']}
    assert by['W110']['powerVoltage'] == 120 and by['W110']['powerOldRules']['at110'] is True
    open_file(pg, saved, 'saved-again.json')
    again = read(pg)
    assert again['W110']['n'] == [5] * 12 and again['W110']['mark'], again['W110']
    _ready(pg, url)
    again = read(pg)
    assert again['W110']['n'] == [5] * 12 and again['W110']['mark'], again['W110']
    assert errors == [], errors


def test_the_next_power_edit_packs_at_120v(page):
    """W110's watts taken to 240 W: at 120V a circuit holds the whole
    20 A, 2,400 / 240 = 10 cabinets, 6 of 10 (kept at 110V and 80% it
    would be 1,760 / 240 = 7, 8 of 7 + 4). Undo puts the kept circuits
    back, mark and all. A voltage picked on the sidebar is an edit too."""
    pg, errors, _ = page
    open_file(pg, show(pg, OLD))
    pg.evaluate("""() => {
        const app = window.app;
        const l = app.project.layers.find(x => x.name === 'W110');
        l.panelWatts = 240;
        app._circuitTailCache = null;
        app.updateLayers([l], true, 'Change Panel Watts');
    }""")
    _settle(pg)
    got = read(pg)
    assert got['W110']['n'] == [10] * 6, got['W110']
    assert got['W110']['mark'] is None and not got['W110']['serverMark'], got['W110']
    assert got['W110']['cap'] == pytest.approx(2400)
    assert got['W110']['line'] == ''
    pg.evaluate("() => window.app.undo()")
    _settle(pg)
    got = read(pg)
    assert got['W110']['n'] == [5] * 12 and got['W110']['mark'], got['W110']
    # 208V on the sidebar and back to 120V: packed at 120V and 20 A,
    # 2,400 / 300 = 8, 7 of 8 + 4
    select(pg, 'W110')
    pg.select_option('#power-voltage-select', '208')
    _settle(pg)
    pg.select_option('#power-voltage-select', '120')
    _settle(pg)
    got = read(pg)
    assert got['W110']['volts'] == 120 and got['W110']['n'] == [8] * 7 + [4], got['W110']
    assert got['W110']['mark'] is None, got['W110']
    assert errors == [], errors


def test_a_show_from_before_the_1112_rules_keeps_both(page):
    """No stamp at all (a 1.6.0 show): P110 is 110V on 15 A at 300 W,
    plugged into VX's 20 A Socapex. Kept, it packs on its Amperage at
    110V, 12 x 110 = 1,320 W, 4 cabinets, 15 circuits of 4, read at
    120V (1,200 / 120 = 10 A). The next edit packs it at 120V on the
    output's 20 A, held to its 15 A Amperage: 1,800 W, 6 cabinets, 10 of 6."""
    pg, errors, _ = page
    vx = {'id': 'g1', 'name': 'VX', 'system': '120/208', 'voltage': 208, 'phase': 3,
          'input': 'cam400', 'ratingA': 400,
          'outputRows': [{'id': 'r1', 'connector': 'soca', 'count': 4, 'coupling': 'ln',
                          'breakerA': 20}]}
    open_file(pg, show(pg, [
        {'name': 'P110', 'powerVoltage': 110, 'powerAmperage': 15, 'panelWatts': 300,
         'powerSocaDistro': {'1': 'g1'}, 'powerSocaNumber': {'1': 1}},
    ], rules=None, version='1.6.0', distros=[vx]))
    got = read(pg)
    assert got['P110']['volts'] == 120, got['P110']
    assert got['P110']['n'] == [4] * 15, got['P110']
    assert got['P110']['amps'][0] == pytest.approx(10.0, abs=1e-4), got['P110']
    assert got['P110']['mark'] == {'at110': True, 'newRules': False}, got['P110']
    assert got['P110']['line'] == ('Kept as the show was saved: 12 A a circuit. '
                                   "Any change to this screen's power packs them to 15 A.")
    pg.evaluate("""() => {
        const app = window.app;
        const l = app.project.layers.find(x => x.name === 'P110');
        app.setSocaDistro(l, 2, 'g1');
    }""")
    _settle(pg)
    got = read(pg)
    assert got['P110']['n'] == [6] * 10, got['P110']
    assert got['P110']['mark'] is None, got['P110']
    assert errors == [], errors


def test_a_custom_110_typed_in_this_build_stays_110(page):
    """A show this build saved (powerRules 5) with a screen at 110V: the
    110 was typed in the Custom box, so it opens at 110V, Custom, and
    packs at 110V (the whole 20 A, 2,200 W, 7 cabinets: 8 of 7 + 4,
    2,100 / 110 = 19.09 A). Typing 110 in the Custom box on a 120V screen
    commits 110."""
    pg, errors, _ = page
    open_file(pg, show(pg, OLD[:1], rules=5, version='1.8.0'), 'typed-110.json')
    got = read(pg)
    assert got['W110']['volts'] == 110 and got['W110']['mark'] is None, got['W110']
    assert got['W110']['n'] == [7] * 8 + [4], got['W110']
    assert got['W110']['amps'][0] == pytest.approx(2100 / 110, abs=1e-4), got['W110']
    select(pg, 'W110')
    s = sidebar(pg)
    assert s['select'] == 'custom' and s['customShown'] and s['custom'] == '110', s
    # a 120V screen typed to 110
    pg.select_option('#power-voltage-select', '120')
    _settle(pg)
    assert read(pg)['W110']['volts'] == 120
    pg.select_option('#power-voltage-select', 'custom')
    pg.fill('#power-voltage-custom', '110')
    pg.dispatch_event('#power-voltage-custom', 'change')
    _settle(pg)
    got = read(pg)
    assert got['W110']['volts'] == 110 and got['W110']['serverVolts'] == 110, got['W110']
    saved = json.loads(pg.evaluate("() => window.app.serializeProjectForFile()"))
    open_file(pg, saved, 'typed-110-again.json')
    assert read(pg)['W110']['volts'] == 110
    assert errors == [], errors


def test_an_old_preference_and_an_old_preset_read_120(page):
    pg, errors, _ = page
    out = pg.evaluate("""async () => {
        const app = window.app;
        const keep = app._serverPreferences;
        const read = (rec) => { app._serverPreferences = rec; return app.getPreferences().powerVoltage; };
        let old, typed, other;
        try {
            old = read({ powerVoltage: 110 });
            typed = read({ powerVoltage: 110, powerVoltage120: true });
            other = read({ powerVoltage: 208 });
        } finally { app._serverPreferences = keep; }
        const preset = app.presetAt120({ powerVoltage: 110, powerVoltageCustom: 110, panelWatts: 200 });
        const typedPreset = app.presetAt120({ powerVoltage: 110, powerVoltage120: true });
        const marked = app.serializeLayerAsPreset(app.project.layers[0]);
        return { old, typed, other, preset: [preset.powerVoltage, preset.powerVoltageCustom],
                 typedPreset: typedPreset.powerVoltage, marked: marked.powerVoltage120 };
    }""")
    assert out['old'] == 120 and out['typed'] == 110 and out['other'] == 208, out
    assert out['preset'] == [120, 120] and out['typedPreset'] == 110, out
    assert out['marked'] is True, out
    # a new screen from an old preset is a 120V screen, and the preset's
    # mark stays off the screen
    made = pg.evaluate("""async () => {
        const app = window.app;
        const before = new Set(app.project.layers.map(l => l.id));
        await app.addLayer({ columns: 2, rows: 2, cabinet_width: 200, cabinet_height: 200,
                             panelWatts: 200, powerVoltage: 110, powerVoltageCustom: 110,
                             _presetName: 'OLD 110' });
        await app._layerSavesSettled();
        const l = app.project.layers.find(x => !before.has(x.id));
        const srv = await (await fetch('/api/project')).json();
        const s = srv.layers.find(x => x.id === l.id);
        return { volts: l.powerVoltage, server: s.powerVoltage, mark: 'powerVoltage120' in l };
    }""")
    _settle(pg)
    assert made == {'volts': 120, 'server': 120, 'mark': False}, made
    assert errors == [], errors

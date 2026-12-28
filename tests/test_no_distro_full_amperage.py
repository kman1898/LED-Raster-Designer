"""A screen on no distro packs to its full Amperage (owner, 2026-12-17).

"If I choose 20 amp, it should be drawn as 20 amp." A screen whose multis
are on no distro packs its circuits to 100% of the breaker in its Amperage
box, at every voltage and in every region. Once any of its multis (or its
wall's) is plugged into a distro, the distro decides as before: 80% on a
standard US distro, the breaker with "100% rated breakers" checked, the
breaker on a UK/EU distro.

A show saved before the rule (powerRules 3 and under) never repacks on
open (owner, 2026-11-14): a screen it packed to 80% on no distro keeps
those circuits, marked `at80`, until the next edit of its power; a locked
one keeps them whatever moves under it. A show this build saves never
migrates on its next open.

The walls are the nfer module's: 5 rows of cabinets, cabled top-down
(tl-v), 208 V x 20 A unless a test says. A 208 V x 20 A circuit carries
4,160 W at the breaker and 3,328 W at 80%.

Run locally:
    PYTHONIOENCODING=utf-8 "/c/Users/Blue Iris/.venvs/led-raster/Scripts/python.exe" scripts/run_tests.py --files tests/test_no_distro_full_amperage.py
"""

import json
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import replaces_show  # noqa: E402
from test_nfer_custom_rulings import (  # noqa: E402,F401 - fixtures
    _guard, page, landed, make, circuits, history,
)

SHARING_OFF = {'powerSplitters': {'enabled': False, 'maxWays': 3,
                                  'manual': {'merge': [], 'split': []}}}


def sharing(ways):
    return {'powerSplitters': {'enabled': True, 'maxWays': ways,
                               'manual': {'merge': [], 'split': []}}}


def _distro(id_, name, system='120/208', **extra):
    d = {'id': id_, 'name': name, 'ratingA': 400, 'system': system,
         'outputRows': [{'connector': 'soca', 'count': 6, 'coupling': 'll',
                         'breakerA': 20}]}
    d.update(extra)
    return d


def set_distros(page, distros, feeds=None):
    """Put `distros` on the project and each {layerId: {multi: distroId}}
    of `feeds` on its screen, as a show opened with them would be."""
    page.evaluate("""([ds, feeds]) => {
        const app = window.app;
        app.project.distros = JSON.parse(JSON.stringify(ds));
        app._distroFaceMemo = null;
        app.getDistros();
        Object.entries(feeds || {}).forEach(([id, map]) => {
            window.__nf.layer(Number(id)).powerSocaDistro = map;
        });
        app._circuitTailCache = null;
        app.resetHistory('Initial State');
    }""", [distros, {str(k): {str(n): v for n, v in m.items()}
                     for k, m in (feeds or {}).items()}])


def runs(page, layer_id):
    return [c['runs'] for c in circuits(page, layer_id)]


def sizes(page, layer_id):
    return [sum(r) for r in runs(page, layer_id)]


def capacity(page, layer_id):
    """The figures the sidebar shows for the screen, and the circuit's own."""
    return page.evaluate("""(id) => {
        const app = window.app, l = window.__nf.layer(id);
        app._circuitTailCache = null;
        app.currentLayer = l;
        app.updatePowerCapacityDisplay();
        const cap = app.circuitCapacity(l);
        const el = document.getElementById('power-amperage-usable');
        return { pct: cap.pct, amps: cap.amps, breakerA: cap.breakerA, us: cap.us,
                 usable: el && el.textContent, usableTip: el && el.title,
                 watts: document.getElementById('power-watts-per-circuit').textContent,
                 wattsTip: document.getElementById('power-watts-per-circuit').title,
                 why: app.circuitPctReason(l), kept: app.powerBreakerSourceText(l) };
    }""", layer_id)


def leg_amps(page, layer_id):
    return page.evaluate("""(id) => {
        const app = window.app; app._circuitTailCache = null;
        return app.getSocaPlan(window.__nf.layer(id))
            .flatMap(s => s.legs.map(g => +Number(g.amps || 0).toFixed(2)));
    }""", layer_id)


def errors_seen(page):
    return list(page._nf_errors)


NO_DISTRO = ('A screen on no distro packs to its full Amperage. Plugged into a distro, a '
             'circuit carries 80% of the breaker, or all of it on 100% rated breakers, and never more '
             'than the Amperage.')


# ── 1. on no distro, the full Amperage ────────────────────────────────────

def test_an_unplugged_208v_20a_screen_packs_to_20_amps(page):
    """33 tiles of 125 W (seven columns, two cabinets blank) are 4,125 W,
    19.8 A at 208 V: one circuit at the breaker. At 80% (16 A, 3,328 W) it
    would take two."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 7, 'blank': [[4, 5], [4, 6]],
                           'props': dict(SHARING_OFF, panelWatts=125, powerOrganized=False)}])
    assert sizes(page, wall) == [33], runs(page, wall)
    amps = leg_amps(page, wall)
    assert amps == [19.83], amps
    cap = capacity(page, wall)
    assert (cap['pct'], cap['amps'], cap['breakerA']) == (1, 20, 20), cap
    assert cap['usable'] == '20 A breaker · 20 A usable', cap
    assert cap['watts'] == '4,160', cap
    assert errors_seen(page) == []


@pytest.mark.parametrize('volts', [120, 208, 240, 230])
def test_every_voltage_and_breaker_packs_to_the_full_amperage(page, volts):
    """120, 208 and 240 V (US) and 230 V (UK/EU), on 15, 20 and 30 A: the
    circuit carries the whole breaker. The region stays what it was (a
    connector rating still reads it)."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 4,
                           'props': dict(SHARING_OFF, powerVoltage=volts)}])
    for amps in (15, 20, 30):
        page.evaluate("([id, a]) => { window.__nf.layer(id).powerAmperage = a; }", [wall, amps])
        cap = capacity(page, wall)
        assert (cap['pct'], cap['amps']) == (1, amps), (volts, amps, cap)
        assert cap['usable'] == f'{amps} A breaker · {amps} A usable', cap
        assert cap['watts'] == f'{volts * amps:,}', cap
        assert cap['why'] == NO_DISTRO, cap
        assert cap['us'] is (volts != 230), cap
    assert errors_seen(page) == []


def test_a_screen_planned_by_average_packs_its_average_to_the_full_amperage(page):
    """250 W max, 125 W average, planned by average: the same 33 tiles fit
    one circuit at 20 A, as their average watts."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 7, 'blank': [[4, 5], [4, 6]],
                           'props': dict(SHARING_OFF, panelWatts=250, panelWattsAvg=125,
                                         powerPlanAverage=True, powerOrganized=False)}])
    assert sizes(page, wall) == [33], runs(page, wall)
    # by max the same wall packs to 16 cabinets a circuit (4,160 / 250)
    page.evaluate("(id) => { window.__nf.layer(id).powerPlanAverage = false; }", wall)
    assert max(sizes(page, wall)) == 16, runs(page, wall)
    assert errors_seen(page) == []


def test_3fers_share_a_circuit_to_the_full_amperage(page):
    """Nine 5-cabinet columns of 250 W (1,250 W a column): three columns
    are 3,750 W, under 4,160 W, so each circuit is a 3fer. At 80% (3,328
    W) only two would fit."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 9, 'props': dict(sharing(3), panelWatts=250)}])
    assert runs(page, wall) == [[5, 5, 5]] * 3, runs(page, wall)
    assert errors_seen(page) == []


def test_2fers_share_a_circuit_to_the_full_amperage(page):
    (wall,) = make(page, [{'name': 'Wall', 'columns': 9, 'props': dict(sharing(2), panelWatts=250)}])
    assert runs(page, wall) == [[5, 5]] * 4 + [[5]], runs(page, wall)
    assert errors_seen(page) == []


def test_organized_on_and_off_both_fill_to_the_breaker(page):
    """125 W cabinets, no sharing: Organized keeps whole columns, six of
    five (30 cabinets, 3,750 W); off, a circuit takes 33 (4,125 W). At 80%
    it would be five columns, or 26 cabinets."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 12,
                           'props': dict(SHARING_OFF, panelWatts=125, powerOrganized=True)}])
    assert sizes(page, wall) == [30, 30], runs(page, wall)
    page.evaluate("(id) => { window.__nf.layer(id).powerOrganized = false; }", wall)
    assert sizes(page, wall) == [33, 27], runs(page, wall)
    assert errors_seen(page) == []


def test_half_tiles_and_blank_cabinets_keep_their_share_at_the_breaker(page):
    """Half tiles draw half the watts and blank cabinets none, so a circuit
    of 250 W cabinets takes more of them than 16 and stays at or under
    20 A."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 6, 'blank': [[0, 0], [1, 0]],
                           'props': dict(SHARING_OFF, panelWatts=250, powerOrganized=False)}])
    page.evaluate("""(id) => {
        const l = window.__nf.layer(id);
        l.panels.filter(p => p.col === 1).forEach(p => { p.halfTile = 'width'; p.width = p.width / 2; });
        window.app._circuitTailCache = null;
    }""", wall)
    amps = leg_amps(page, wall)
    assert max(amps) <= 20 and max(amps) > 16, amps
    first = sizes(page, wall)[0]
    # 16 full cabinets fill a circuit; the halves and the blanks let it
    # carry more
    assert first > 16, runs(page, wall)
    assert errors_seen(page) == []


# ── 2. plugged in, the distro decides ─────────────────────────────────────

def test_plugged_into_a_standard_us_distro_the_screen_packs_to_16_amps(page):
    (wall,) = make(page, [{'name': 'Wall', 'columns': 9, 'props': dict(sharing(3), panelWatts=250)}])
    set_distros(page, [_distro('d1', 'SL')], {wall: {1: 'd1'}})
    cap = capacity(page, wall)
    assert (cap['pct'], cap['amps']) == (0.8, 16), cap
    assert cap['usable'] == '20 A breaker · 16 A usable', cap
    assert runs(page, wall) == [[5, 5]] * 4 + [[5]], runs(page, wall)
    assert cap['why'] == ('A US circuit carries a continuous load to 80% of its breaker. '
                          'A US distro marked "100% rated breakers" packs to the breaker.'), cap
    assert errors_seen(page) == []


def test_plugged_into_a_100_percent_rated_distro_the_screen_stays_at_20_amps(page):
    (wall,) = make(page, [{'name': 'Wall', 'columns': 9, 'props': dict(sharing(3), panelWatts=250)}])
    set_distros(page, [_distro('d1', 'SL', breakers100=True)], {wall: {1: 'd1'}})
    cap = capacity(page, wall)
    assert (cap['pct'], cap['amps']) == (1, 20), cap
    assert runs(page, wall) == [[5, 5, 5]] * 3, runs(page, wall)
    assert cap['why'] == 'Its distro has 100% rated breakers, so it packs to the breaker.', cap
    assert errors_seen(page) == []


def test_a_uk_eu_distro_packs_to_the_breaker(page):
    (wall,) = make(page, [{'name': 'Wall', 'columns': 9,
                           'props': dict(sharing(3), panelWatts=250, powerVoltage=230)}])
    set_distros(page, [{'id': 'eu', 'name': 'EU', 'ratingA': 63, 'system': '230/400'}],
                {wall: {1: 'eu'}})
    cap = capacity(page, wall)
    assert cap['pct'] == 1, cap
    assert errors_seen(page) == []


def test_a_wall_packs_as_one_on_the_strictest_distro(page):
    """A two-screen wall: on no distro both members pack to the breaker;
    its first multi plugged into a standard US distro, the wall packs as
    one, so both pack to 80%. Split across a 100% rated and a standard
    distro, the strictest wins; on a 100% rated one alone both are back at
    the breaker."""
    a, b = make(page, [{'name': 'A', 'columns': 15, 'props': dict(sharing(3), panelWatts=250)},
                       {'name': 'B', 'columns': 9, 'x': 2000,
                        'props': dict(sharing(3), panelWatts=250)}], group=True)
    assert capacity(page, b)['pct'] == 1
    set_distros(page, [_distro('d1', 'SL')], {a: {1: 'd1'}})
    assert capacity(page, a)['pct'] == 0.8 and capacity(page, b)['pct'] == 0.8
    # the wall's multis are dealt across it: multi 1 on a 100% rated
    # distro, multi 2 (which the wall has at 80%) on a standard one
    set_distros(page, [_distro('d1', 'SL', breakers100=True), _distro('d2', 'SR')],
                {a: {1: 'd1', 2: 'd2'}})
    assert capacity(page, a)['pct'] == 0.8, 'the strictest distro of the wall wins'
    assert capacity(page, b)['pct'] == 0.8
    set_distros(page, [_distro('d1', 'SL', breakers100=True)], {a: {1: 'd1'}})
    assert capacity(page, a)['pct'] == 1 and capacity(page, b)['pct'] == 1
    assert errors_seen(page) == []


def test_the_circuit_limit_words_follow_the_rule(page):
    (wall,) = make(page, [{'name': 'Wall', 'columns': 4, 'props': SHARING_OFF}])
    words = page.evaluate("(id) => window.app.circuitLimitWords(window.__nf.layer(id))", wall)
    assert words == '20 A', words
    set_distros(page, [_distro('d1', 'SL')], {wall: {1: 'd1'}})
    words = page.evaluate("(id) => window.app.circuitLimitWords(window.__nf.layer(id))", wall)
    assert words == '16 A, 80% of 20 A', words
    assert errors_seen(page) == []


# ── 3. the sidebar says the rule ──────────────────────────────────────────

def test_the_sidebar_reads_the_new_rule(page):
    (wall,) = make(page, [{'name': 'Wall', 'columns': 4, 'props': SHARING_OFF}])
    cap = capacity(page, wall)
    assert cap['usable'] == '20 A breaker · 20 A usable', cap
    assert cap['usableTip'] == NO_DISTRO, cap
    assert cap['wattsTip'] == ('What one circuit carries: 208 V × 20 A usable (100% of the 20 A breaker). '
                               + NO_DISTRO), cap
    tip = page.evaluate("""() => document.getElementById('power-amperage-select')
        .closest('.info-row').getAttribute('data-tooltip')""")
    assert 'A screen on no distro uses the whole breaker.' in tip, tip
    assert ('Plugged into a US distro, a circuit carries a continuous load to 80% of the breaker, '
            'so a 20 A breaker gives 16 A usable, unless the distro has 100% rated breakers.') in tip, tip
    for text in (cap['usableTip'], tip):
        assert '—' not in text and '–' not in text
    assert errors_seen(page) == []


PLAN_JS = """(id) => {
    const app = window.app, l = window.__nf.layer(id);
    app._circuitTailCache = null;
    app.currentLayer = l;
    app.updatePowerCapacityDisplay();
    const pull = app.buildPullSheet().byScreen[l.id] || {};
    return { circuits: app.screenCircuits(l).length,
             required: Number(document.getElementById('power-circuits-required').textContent),
             multis: app.getSocaPlan(l).length,
             pullBoxes: (pull.boxes || []).length };
}"""


def test_the_sidebar_and_the_pull_sheet_count_the_full_amperage_circuits(page):
    """36 columns of 250 W in 3fers: 12 circuits and two multis on no
    distro; on a standard US distro (2fers at 16 A) 18 circuits and three
    multis. The sidebar's Circuits Required, the multis and the pull
    sheet's boxes all read the same plan."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 36, 'props': dict(sharing(3), panelWatts=250)}])
    got = page.evaluate(PLAN_JS, wall)
    assert got == {'circuits': 12, 'required': 12, 'multis': 2, 'pullBoxes': 2}, got
    set_distros(page, [_distro('d1', 'SL')], {wall: {1: 'd1', 2: 'd1', 3: 'd1'}})
    got = page.evaluate(PLAN_JS, wall)
    assert got == {'circuits': 18, 'required': 18, 'multis': 3, 'pullBoxes': 3}, got
    assert errors_seen(page) == []


# ── 4. unplugging repacks to the full Amperage, and the log says so ────────

LOG_JS = """() => {
    if (window.__logs) return;
    window.__logs = [];
    const real = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, blob) => {
        if (String(url).endsWith('/api/log') && blob && blob.text) {
            blob.text().then(t => { try { window.__logs.push(JSON.parse(t)); } catch (e) { /* not JSON */ } });
        }
        return real(url, blob);
    };
}"""


def logs(page, action):
    page.wait_for_timeout(50)
    return page.evaluate("(a) => (window.__logs || []).filter(x => x.action === a)", action)


def test_unplugging_from_a_standard_distro_repacks_to_the_full_amperage(page):
    page.evaluate(LOG_JS)
    (wall,) = make(page, [{'name': 'Wall', 'columns': 9, 'props': dict(sharing(3), panelWatts=250)}])
    set_distros(page, [_distro('d1', 'SL')], {wall: {1: 'd1', 2: 'd1'}})
    assert len(runs(page, wall)) == 5
    page.evaluate("() => { window.__logs.length = 0; }")
    page.evaluate("""(id) => {
        const app = window.app, l = window.__nf.layer(id);
        app._clearMultis([{ layerId: id, soca: 1 }, { layerId: id, soca: 2 }], 'Unplug Multi');
    }""", wall)
    landed(page)
    assert runs(page, wall) == [[5, 5, 5]] * 3, runs(page, wall)
    said = logs(page, 'circuits_repacked')
    assert said and said[-1]['details']['screens'][0]['from'] == 5, said
    assert said[-1]['details']['screens'][0]['to'] == 3, said
    assert 'Wall repacked from 5 circuits at 16 A to 3 circuits at 20 A' in said[-1]['details']['_msg'], said
    # one undo puts it back on the distro at 16 A
    page.evaluate("() => window.app.undo()")
    landed(page)
    assert len(runs(page, wall)) == 5
    assert errors_seen(page) == []


# ── 5. an older show keeps its circuits ────────────────────────────────────

SHOW_JS = replaces_show("""async ({ screens, rules, distros }) => {
    const j = (method, url, body) => fetch(url, { method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) }).then(r => r.json());
    await fetch('/api/project/new', { method: 'POST' });
    const ids = [];
    for (let i = 0; i < screens.length; i++) {
        const made = await j('POST', '/api/layer/add', {
            name: screens[i].name, columns: screens[i].columns || 9, rows: 5,
            cabinet_width: 200, cabinet_height: 200, offset_x: i * 2200, offset_y: 0 });
        ids.push(made.id);
    }
    const p = await j('GET', '/api/project');
    p.layers = p.layers.filter(l => ids.includes(l.id));
    screens.forEach((s, i) => {
        const l = p.layers.find(x => x.id === ids[i]);
        const spec = Object.assign({}, s);
        delete spec.columns;
        Object.assign(l, {
            powerFlowPattern: 'tl-v', lastPowerFlowPattern: 'tl-v', powerCustomPath: false,
            powerOrganized: true, powerMaximize: false, powerCustomPaths: {},
            powerVoltage: 208, powerAmperage: 20, panelWatts: 250,
            powerSplitters: { enabled: true, maxWays: 3, manual: { merge: [], split: [] } },
            powerSocaDistro: {}, powerSocaNumber: {}, locked: false,
        }, spec);
    });
    p.groups = [];
    p.distros = distros || [];
    p.name = 'Older No Distro Show';
    if (rules == null) delete p.powerRules; else p.powerRules = rules;
    return p;
}""")


def open_file(page, project, name='older-no-distro.json'):
    """File > Open with the show, the way the user does."""
    page.evaluate("""() => {
        window.__loaded = false;
        const el = document.getElementById('status-message');
        const mo = new MutationObserver(() => {
            if (el.textContent === 'Project loaded') { window.__loaded = true; mo.disconnect(); }
        });
        mo.observe(el, { childList: true, characterData: true, subtree: true });
    }""")
    with page.expect_file_chooser() as chooser:
        page.evaluate("() => window.app.loadProjectFromFile()")
    chooser.value.set_files({'name': name, 'mimeType': 'application/json',
                             'buffer': json.dumps(project).encode('utf-8')})
    page.wait_for_function("() => window.__loaded === true")
    landed(page)


READ_JS = """() => {
    const app = window.app;
    app._circuitTailCache = null;
    const out = { _rules: app.project.powerRules };
    app.project.layers.filter(l => (l.type || 'screen') === 'screen').forEach(l => {
        out[l.name] = {
            n: app.screenCircuits(l).map(c => c.panels.length),
            pct: app.circuitCapacity(l).pct,
            mark: l.powerOldRules ? { at80: !!l.powerOldRules.at80, newRules: !!l.powerOldRules.newRules } : null,
            line: app.powerBreakerSourceText(l),
            why: app.circuitPctReason(l),
        };
    });
    return out;
}"""


def read(page):
    return page.evaluate(READ_JS)


def older_show(page, rules=3, screens=None, distros=None):
    screens = screens or [{'name': 'OPEN'}, {'name': 'HELD', 'locked': True}]
    return page.evaluate(SHOW_JS, {'screens': screens, 'rules': rules, 'distros': distros})


KEPT_LINE = ('Kept as the show was saved: 16 A a circuit. '
             "Any change to this screen's power packs them to 20 A.")
KEPT_WHY = ('This screen keeps the circuits the show was saved with: a screen on no distro packed to '
            '80% of its breaker then. Any change to its power packs it to its full Amperage.')


def test_an_older_show_opens_with_its_unplugged_screens_kept_at_80_percent(page):
    open_file(page, older_show(page))
    got = read(page)
    assert got['_rules'] == 5, got
    for name in ('OPEN', 'HELD'):
        assert got[name]['n'] == [10, 10, 10, 10, 5], (name, got[name])
        assert got[name]['pct'] == 0.8, got[name]
        assert got[name]['mark'] == {'at80': True, 'newRules': True}, got[name]
        assert got[name]['line'] == KEPT_LINE, got[name]
        assert got[name]['why'] == KEPT_WHY, got[name]
    assert errors_seen(page) == []


def test_a_show_from_before_the_2026_11_12_rules_keeps_80_percent_too(page):
    open_file(page, older_show(page, rules=None))
    got = read(page)
    assert got['OPEN']['n'] == [10, 10, 10, 10, 5], got['OPEN']
    assert got['OPEN']['mark'] == {'at80': False, 'newRules': False}, got['OPEN']
    assert got['OPEN']['line'] == KEPT_LINE, got['OPEN']
    assert errors_seen(page) == []


def test_a_screen_that_fits_either_way_takes_no_mark(page):
    """Four 125 W columns are 2,500 W: one 3fer... at 80% too. Nothing
    moves, so nothing is marked."""
    screens = [{'name': 'SMALL', 'columns': 3, 'panelWatts': 125}]
    open_file(page, older_show(page, screens=screens))
    got = read(page)
    assert got['SMALL']['mark'] is None, got['SMALL']
    assert got['SMALL']['pct'] == 1, got['SMALL']
    assert errors_seen(page) == []


def test_a_plugged_screen_of_an_older_show_takes_no_mark(page):
    screens = [{'name': 'ON', 'powerSocaDistro': {'1': 'd1', '2': 'd1'}}]
    open_file(page, older_show(page, screens=screens, distros=[_distro('d1', 'SL')]))
    got = read(page)
    assert got['ON']['mark'] is None and got['ON']['pct'] == 0.8, got['ON']
    assert got['ON']['n'] == [10, 10, 10, 10, 5], got['ON']
    assert errors_seen(page) == []


def test_the_first_power_edit_of_a_kept_screen_packs_it_to_the_full_amperage(page):
    open_file(page, older_show(page))
    # a move is no power edit
    page.evaluate("""() => {
        const app = window.app;
        const l = app.project.layers.find(x => x.name === 'OPEN');
        l.offset_y = 40;
        app.updateLayers([l], true, 'Move');
    }""")
    landed(page)
    assert read(page)['OPEN']['n'] == [10, 10, 10, 10, 5]
    # its panel watts edited: 240 W, the full Amperage, 3fers
    page.evaluate("""() => {
        const app = window.app;
        const l = app.project.layers.find(x => x.name === 'OPEN');
        l.panelWatts = 240;
        app.updateLayers([l], true, 'Panel Watts');
    }""")
    landed(page)
    got = read(page)
    assert got['OPEN']['n'] == [15, 15, 15], got['OPEN']
    assert got['OPEN']['pct'] == 1 and got['OPEN']['mark'] is None, got['OPEN']
    assert got['OPEN']['line'] == '', got['OPEN']
    # the locked one keeps its circuits whatever moved elsewhere
    assert got['HELD']['n'] == [10, 10, 10, 10, 5] and got['HELD']['pct'] == 0.8, got['HELD']
    # one undo puts the kept screen back, mark and all
    page.evaluate("() => window.app.undo()")
    landed(page)
    got = read(page)
    assert got['OPEN']['n'] == [10, 10, 10, 10, 5] and got['OPEN']['mark'], got['OPEN']
    assert errors_seen(page) == []


def test_a_locked_kept_screen_stays_kept_through_its_own_power_edit(page):
    open_file(page, older_show(page))
    page.evaluate("""() => {
        const app = window.app;
        const l = app.project.layers.find(x => x.name === 'HELD');
        l.panelWatts = 240;
        app.pruneOldPowerRules();
    }""")
    got = read(page)
    assert got['HELD']['n'] == [10, 10, 10, 10, 5] and got['HELD']['mark']['at80'], got['HELD']
    assert errors_seen(page) == []


def test_a_show_this_build_saves_reopens_unchanged(page):
    open_file(page, older_show(page))
    first = read(page)
    saved = json.loads(page.evaluate("() => window.app.serializeProjectForFile()"))
    assert saved['powerRules'] == 5
    open_file(page, saved, 'saved-again.json')
    again = read(page)
    assert again == first, (again, first)
    # a new screen of this build, saved and reopened: the full Amperage,
    # no mark
    (wall,) = make(page, [{'name': 'NEW', 'columns': 9, 'props': dict(sharing(3), panelWatts=250)}])
    mine = json.loads(page.evaluate("() => window.app.serializeProjectForFile()"))
    open_file(page, mine, 'this-build.json')
    got = read(page)
    assert got['NEW']['n'] == [15, 15, 15] and got['NEW']['mark'] is None, got['NEW']
    assert errors_seen(page) == []

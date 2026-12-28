"""A screen's Amperage holds on a distro too (owner, 2026-12-27).

"The app should treat 100% on the distro as the amps set on the screen. So
if I have 1 breakout on two different amps we need to account for that."

Until then a screen plugged into a distro was laid out again at the
output's breaker, whatever its Amperage said: a 10 A screen on 20 A
Socapex outputs got half the circuits, each at twice the load, and only
from the moment one of its multis had an output picked.

Every wall is 10 x 6 cabinets of 400 W at 208 V, tl-h, not Organized. VX
is a 120/208 distro of 20 A Socapex 208V outputs, 100% rated breakers
unless a test says otherwise. What a circuit holds:
  10 A  2,080 W, 5 cabinets: 12 circuits of 5 (2 multis)
  15 A  3,120 W, 7 cabinets: 8 of 7 + 4
  16 A  3,328 W, 8 cabinets: 7 of 8 + 4   (80% of 20 A)
  20 A  4,160 W, 10 cabinets: 6 of 10     (1 multi)

Run locally:
    "C:/Users/Blue Iris/.venvs/led-raster/Scripts/python.exe" -m pytest tests/test_amperage_holds_on_a_distro.py -n 4 --dist loadfile
"""

import json
import os

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import private_fixture  # noqa: E402
from test_power_120v import (  # noqa: E402,F401 - fixtures
    _guard, page, show, open_file, select, _settle, _ready,
)

AT10 = [5] * 12
AT15 = [7] * 8 + [4]
AT16 = [8] * 7 + [4]
AT20 = [10] * 6


def vx(rated=True, breaker=20, count=8, rows=None, id_='g1'):
    return {'id': id_, 'name': 'VX', 'system': '120/208', 'voltage': 208, 'phase': 3,
            'input': 'cam400', 'ratingA': 400, 'breakers100': rated,
            'outputRows': rows or [{'id': 'r1', 'connector': 'soca', 'count': count,
                                    'coupling': 'll', 'breakerA': breaker}]}


def wall(name, amps, **o):
    return dict({'name': name, 'powerVoltage': 208, 'powerAmperage': amps,
                 'powerAmperageCustom': amps, 'panelWatts': 400}, **o)


READ = """async () => {
    const app = window.app;
    app._circuitTailCache = null;
    const server = await (await fetch('/api/project')).json();
    const out = { rules: app.project.powerRules };
    app.project.layers.filter(l => (l.type || 'screen') === 'screen').forEach(l => {
        const srv = server.layers.find(x => x.id === l.id) || {};
        const cap = app.circuitCapacity(l);
        out[l.name] = {
            n: app.screenCircuits(l).map(c => c.panels.length), amps: cap.amps, breakerA: cap.breakerA,
            line: app.powerBreakerSourceText(l), mark: l.powerOldRules || null,
            serverMark: srv.powerOldRules || null,
        };
    });
    return out;
}"""

TOASTS = """() => {
    if (window.__toasts) { window.__toasts.length = 0; return; }
    window.__toasts = [];
    const app = window.app, real = app._toast.bind(app);
    app._toast = (m, err, ms) => { window.__toasts.push({ m, err: !!err }); return real(m, err, ms); };
}"""


def plug(pg, name, index, number=None, distro='g1'):
    pg.evaluate("""([name, index, distro, number]) => {
        const app = window.app;
        const l = app.project.layers.find(x => x.name === name);
        app.setSocaDistro(l, index, distro);
        if (number) app.setSocaNumber(l, index, number);
    }""", [name, index, distro, number])
    _settle(pg)


def test_a_10a_screen_keeps_its_circuits_through_every_plug(page):
    """The way it went wrong on site: the first multi on the distro, the
    second, an output picked for each, then both off again."""
    pg, errors, _ = page
    open_file(pg, show(pg, [wall('A', 10)], rules=5, version='1.8.0', distros=[vx()]))
    assert pg.evaluate(READ)['A']['n'] == AT10
    for step in ((1, None, 'g1'), (2, None, 'g1'), (1, 3, 'g1'), (2, 4, 'g1'),
                 (1, None, None), (2, None, None)):
        plug(pg, 'A', step[0], step[1], step[2])
        got = pg.evaluate(READ)['A']
        assert got['n'] == AT10 and got['amps'] == pytest.approx(10), (step, got)
        assert got['mark'] is None, (step, got)
    # and dragging an output chip onto it, with the Amperage said beside it
    pg.evaluate("""() => { const app = window.app;
        app._plug80Again(() => app._dockDropPlug({ type: 'plug', distroId: 'g1', output: 'face:r1', title: 'S' },
            { kind: 'screen', layerId: app.project.layers[0].id })); }""")
    _settle(pg)
    got = pg.evaluate(READ)['A']
    assert got['n'] == AT10 and got['breakerA'] == 20, got
    assert got['line'].endswith("Its circuits are on 20 A breakers, held to the screen's 10 A Amperage."), got
    assert errors == [], errors


@pytest.mark.parametrize('amps,rated,breaker,want', [
    (15, True, 20, AT15),    # the Amperage, on 100% rated breakers
    (15, False, 20, AT15),   # the Amperage, under the standard breaker's 16 A
    (20, True, 20, AT20),    # the two agree
    (20, False, 20, AT16),   # 80% of a standard 20 A breaker holds it lower
    (20, True, 10, AT10),    # a smaller breaker holds it lower
])
def test_the_lower_of_the_amperage_and_the_breaker_holds(page, amps, rated, breaker, want):
    pg, errors, _ = page
    open_file(pg, show(pg, [wall('A', amps)], rules=5, version='1.8.0',
                       distros=[vx(rated, breaker)]))
    plug(pg, 'A', 1, 1)
    got = pg.evaluate(READ)['A']
    assert got['n'] == want, got
    assert errors == [], errors


@pytest.mark.parametrize('amps,want', [(10, AT10), (20, AT16), (30, [12] * 5)])
def test_a_distro_with_no_output_rows_yet_never_moves_a_circuit(page, amps, want):
    """A distro as + Distro makes it, standard 80% breakers: its multis
    count on the breaker the rows will have, 20 A, or one the size of a
    larger Amperage (30 A: 24 A, 4,992 W, 12 cabinets). The show saved and
    opened, which gives it its rows, and an output picked: the same
    circuits every time."""
    pg, errors, url = page
    bare = {'id': 'g1', 'name': 'NEW', 'system': '120/208', 'voltage': 208, 'phase': 3, 'ratingA': 400}
    open_file(pg, show(pg, [wall('A', amps)], rules=5, version='1.8.0', distros=[bare]))
    plug(pg, 'A', 1)
    assert not pg.evaluate("() => window.app.getDistros()[0].outputRows")
    assert pg.evaluate(READ)['A']['n'] == want
    saved = json.loads(pg.evaluate("() => window.app.serializeProjectForFile()"))
    open_file(pg, saved, 'again.json')
    rows = pg.evaluate("() => window.app.getDistros()[0].outputRows.map(r => r.breakerA)")
    assert rows == [max(20, amps)], rows
    assert pg.evaluate(READ)['A']['n'] == want
    _ready(pg, url)
    assert pg.evaluate(READ)['A']['n'] == want
    plug(pg, 'A', 1, 1)
    assert pg.evaluate(READ)['A']['n'] == want
    assert errors == [], errors


def test_an_unpicked_multi_counts_on_the_smallest_breaker_that_covers_it(page):
    """30 A and 20 A outputs on one distro: the 10 A wall stays at 10 A
    before an output is picked and on either of them."""
    pg, errors, _ = page
    rows = [{'id': 'r1', 'connector': 'soca', 'count': 2, 'coupling': 'll', 'breakerA': 30},
            {'id': 'r2', 'connector': 'soca', 'count': 2, 'coupling': 'll', 'breakerA': 20}]
    open_file(pg, show(pg, [wall('A', 10)], rules=5, version='1.8.0', distros=[vx(False, rows=rows)]))
    for number, breaker in ((None, 20), (1, 30), (3, 20)):
        plug(pg, 'A', 1, number)
        got = pg.evaluate(READ)['A']
        assert got['n'] == AT10 and got['breakerA'] == breaker, (number, got)
    assert errors == [], errors


def test_a_second_kind_of_source_is_held_to_the_amperage_too(page):
    """A 10 A wall whose second multi is fed 120V: those circuits hold
    10 A as well, 1,200 W, 3 cabinets, never the 16 A of the output."""
    pg, errors, _ = page
    rows = [{'id': 'r1', 'connector': 'soca', 'count': 2, 'coupling': 'll', 'breakerA': 20},
            {'id': 'r2', 'connector': 'soca', 'count': 4, 'coupling': 'ln', 'breakerA': 20}]
    open_file(pg, show(pg, [wall('A', 10)], rules=5, version='1.8.0', distros=[vx(False, rows=rows)]))
    for row in ('face:r1', 'face:r2'):
        pg.evaluate("""(output) => { const app = window.app;
            app._plug80Again(() => app._dockDropPlug({ type: 'plug', distroId: 'g1', output, title: 'S' },
                { kind: 'screen', layerId: app.project.layers[0].id })); }""", row)
        _settle(pg)
    out = pg.evaluate("""() => { const app = window.app, l = app.project.layers[0];
        app._circuitTailCache = null;
        return { sources: (l.powerSources || []).length, n: app.screenCircuits(l).map(c => c.panels.length),
                 most: Math.max(...app.getSocaPlan(l).flatMap(s => s.legs.map(g => g.amps))) }; }""")
    assert out['sources'] >= 1, out
    assert out['n'][:6] == [5] * 6 and out['n'][6:12] == [3] * 6, out
    assert out['most'] <= 10 + 1e-9, out
    assert errors == [], errors


def test_every_figure_reads_the_amperage_plugged_in_or_not(page):
    """The amps tag on the map, a circuit planned by average and the
    watts tooltip: "of 10 A" on a 10 A wall, on 20 A breakers too."""
    pg, errors, _ = page
    open_file(pg, show(pg, [wall('A', 10, showPowerCircuitAmps=True)], rules=5, version='1.8.0',
                       distros=[vx(False)]))
    reading = """() => { const app = window.app, l = app.project.layers[0]; app._circuitTailCache = null;
        const leg = app.getSocaPlan(l)[0].legs[0];
        app.selectLayer(l); app.updatePowerCapacityDisplay();
        return { tag: window.canvasRenderer._circuitAmpsReading(l, leg, null).ampsText,
                 of: app.circuitCapacity(l).circuitA,
                 tip: document.getElementById('power-watts-per-circuit').title }; }"""
    off = pg.evaluate(reading)
    assert off['tag'] == '9.6 A of 10 A' and off['of'] == 10, off
    plug(pg, 'A', 1, 1)
    on = pg.evaluate(reading)
    assert on['tag'] == off['tag'] and on['of'] == 10, on
    assert '10 A usable on the 20 A breaker.' in on['tip'] and '80% of the 20 A' not in on['tip'], on
    assert errors == [], errors


# LOW is 10 A and HIGH 20 A, three circuits each on VX output 1: LOW's on
# circuits 1 to 3 (5 cabinets, 2,000 W, 9.6 A), HIGH's on 4 to 6 (10
# cabinets, 4,000 W, 19.2 A). The box carries 3 x 10 + 3 x 20 = 90 A and
# holds 3 x 9.615 + 3 x 19.231 = 86.5 A.
MIXED = [
    wall('LOW', 10, columns=5, rows=3, powerSocaDistro={'1': 'g1'}, powerSocaNumber={'1': 1},
         powerSocaPhasePos={'1': [1, 2, 3]}),
    wall('HIGH', 20, columns=10, rows=3, powerSocaDistro={'1': 'g1'}, powerSocaNumber={'1': 1},
         powerSocaPhasePos={'1': [4, 5, 6]}),
]

HEADER = """() => {
    const head = document.querySelector('[data-hwdock="slot-g1-1"]');
    const bar = head && head.querySelector('.hw-dock-headbar i');
    return bar ? { width: parseFloat(bar.style.width), over: bar.classList.contains('hw-dock-bar-over') } : null;
}"""


def test_two_amperages_on_one_breakout_each_count_at_their_own(page):
    pg, errors, _ = page
    open_file(pg, show(pg, MIXED, rules=5, version='1.8.0', distros=[vx()]))
    got = pg.evaluate(READ)
    assert got['LOW']['n'] == [5] * 3 and got['LOW']['amps'] == pytest.approx(10), got
    assert got['HIGH']['n'] == [10] * 3 and got['HIGH']['amps'] == pytest.approx(20), got
    pg.wait_for_function("() => !!document.querySelector('[data-hwdock=\"slot-g1-1\"] .hw-dock-headbar i')")
    head = pg.evaluate(HEADER)
    assert head['width'] == pytest.approx(100 * (3 * 2000 + 3 * 4000) / 208 / 90, abs=0.1), head
    assert not head['over'], head
    checks = pg.evaluate("() => window.app.distroChecks(window.app.getDistros()[0]).map(c => c.text)")
    assert checks == [], checks
    # HIGH taken to 10 A: it lays out at 10 A, LOW never moves
    select(pg, 'HIGH')
    pg.evaluate("""() => { const app = window.app;
        const l = app.project.layers.find(x => x.name === 'HIGH');
        l.powerAmperage = l.powerAmperageCustom = 10;
        app._circuitTailCache = null;
        app.updateLayers([l], true, 'Edit Power'); }""")
    _settle(pg)
    got = pg.evaluate(READ)
    assert got['HIGH']['n'] == [5] * 6 and got['LOW']['n'] == [5] * 3, got
    assert errors == [], errors


def test_balance_reads_each_circuit_s_own_amps(page):
    """The distro's legs with both walls on: 208 V circuits pair up two
    legs each, and the balance never lays a circuit out again."""
    pg, errors, _ = page
    open_file(pg, show(pg, MIXED, rules=5, version='1.8.0', distros=[vx()]))
    out = pg.evaluate("""() => {
        const app = window.app;
        app._circuitTailCache = null;
        const amps = () => { app._circuitTailCache = null;
            return app.project.layers.map(l => app.getSocaPlan(l)
                .flatMap(s => s.legs.map(g => +g.amps.toFixed(3)))); };
        const before = amps();
        const res = app.suggestPhaseBalance('g1');
        const moves = (res && res.moves) || [];
        if (moves.length) app.applyPhaseBalance(moves);
        const load = app.getDistroLoads().find(x => x.id === 'g1');
        return { before, after: amps(), watts: load.watts, moves: moves.length };
    }""")
    low, high = 2000 / 208, 4000 / 208
    assert out['before'][0] == pytest.approx([low] * 3, abs=1e-2), out
    assert out['before'][1] == pytest.approx([high] * 3, abs=1e-2), out
    assert out['after'] == out['before'], out
    assert out['watts'] == pytest.approx(18000), out
    _settle(pg)
    assert errors == [], errors


def test_the_panel_never_counts_a_hand_drawn_screen_s_automatic_circuits(page):
    """HAND is one row of 10 cabinets drawn as five circuits of 2; laid out
    by the app it would be one of 10. Selecting it must leave the five the
    draw read, which the log's circuit count adds up."""
    pg, errors, _ = page
    paths = {str(i + 1): [{'row': 0, 'col': 2 * i}, {'row': 0, 'col': 2 * i + 1}] for i in range(5)}
    open_file(pg, show(pg, [wall('HAND', 20, columns=10, rows=1, powerCustomPath=True,
                                 powerFlowPattern='custom', powerCustomPaths=paths)],
                       rules=5, version='1.8.0', distros=[vx()]))
    count = "() => window.app.project.layers[0]._powerCircuits.length"
    pg.evaluate("() => window.canvasRenderer.render()")
    assert pg.evaluate(count) == 5
    select(pg, 'HAND')
    assert pg.evaluate(count) == 5
    assert errors == [], errors


# ── a show saved while plugging in packed to the breaker ─────────────────

def test_an_older_show_is_kept_until_its_power_is_edited(page):
    """Nothing on KEPT says it was wired for 12 circuits, so it opens as it
    was saved, at 20 A, through a save, a reopen and a reload. The line
    says what an edit does; one plugs it at 10 A."""
    pg, errors, url = page
    one = {'powerSocaDistro': {'1': 'g1'}, 'powerSocaNumber': {'1': 1},
           'powerCircuitCables': {'1': {'ft': 25}, '6': {'ft': 25}}}
    open_file(pg, show(pg, [wall('KEPT', 10, **one)], rules=4, version='1.8.0', distros=[vx()]))
    got = pg.evaluate(READ)
    assert got['rules'] == 5 and got['KEPT']['n'] == AT20, got
    assert got['KEPT']['mark']['atBreaker'] and got['KEPT']['serverMark']['atBreaker'], got
    assert got['KEPT']['line'] == ('Circuits 1 to 6 use VX output 1 (Socapex, 20 A). '
                                   'Kept as the show was saved: 20 A a circuit. '
                                   "Any change to this screen's power packs them to 10 A."), got
    saved = json.loads(pg.evaluate("() => window.app.serializeProjectForFile()"))
    open_file(pg, saved, 'again.json')
    assert pg.evaluate(READ)['KEPT']['n'] == AT20
    _ready(pg, url)
    assert pg.evaluate(READ)['KEPT']['n'] == AT20
    plug(pg, 'KEPT', 1, 2)
    got = pg.evaluate(READ)['KEPT']
    assert got['n'] == AT10 and got['mark'] is None, got
    assert errors == [], errors


WIRED = {'powerSocaDistro': {'1': 'g1', '2': 'g1'}, 'powerSocaNumber': {'1': 1},
         'powerCircuitCables': {str(i): {'ft': 25} for i in range(1, 13)}}


def test_a_show_wired_for_its_amperage_opens_on_it_and_says_so(page):
    """Cables on 12 circuits and a second multi: the wall was wired at 10 A
    and laid out again behind its owner's back. It opens with its 12
    circuits, the app names it, and its save opens the same with nothing
    said."""
    pg, errors, _ = page
    project = show(pg, [wall('WIRED', 10, **WIRED)], rules=4, version='1.8.0', distros=[vx()])
    pg.evaluate(TOASTS)
    open_file(pg, project)
    got = pg.evaluate(READ)['WIRED']
    assert got['n'] == AT10 and got['mark'] is None and got['serverMark'] is None, got
    said = [t for t in pg.evaluate("() => window.__toasts") if 'Amperage' in t['m']]
    assert said == [{'m': "Circuits are back on each screen's Amperage. WIRED: 12 circuits at 10 A. "
                          'Check the power pages and export them again.', 'err': False}], said
    saved = json.loads(pg.evaluate("() => window.app.serializeProjectForFile()"))
    pg.evaluate(TOASTS)
    open_file(pg, saved, 'again.json')
    assert pg.evaluate(READ)['WIRED']['n'] == AT10
    assert not [t for t in pg.evaluate("() => window.__toasts") if 'Amperage' in t['m']]
    assert errors == [], errors


def test_a_locked_screen_is_never_put_back(page):
    pg, errors, _ = page
    project = show(pg, [wall('LOCKED', 10, locked=True, **WIRED)], rules=4, version='1.8.0',
                   distros=[vx()])
    pg.evaluate(TOASTS)
    open_file(pg, project)
    got = pg.evaluate(READ)['LOCKED']
    assert got['n'] == AT20 and got['mark']['atBreaker'], got
    assert not [t for t in pg.evaluate("() => window.__toasts") if 'Amperage' in t['m']]
    assert errors == [], errors


LIVE_SHOW = private_fixture('live-show-o.json', 'LRD_LIVE_SHOW_O_JSON')


@pytest.mark.skipif(not os.path.exists(LIVE_SHOW), reason='private show not on this machine')
def test_the_show_this_was_found_on_opens_with_its_circuits_back(page):
    pg, errors, _ = page
    with open(LIVE_SHOW, encoding='utf-8') as f:
        project = json.load(f)
    pg.evaluate(TOASTS)
    open_file(pg, project)
    out = pg.evaluate("""() => { const app = window.app; app._circuitTailCache = null;
        return app.project.layers.filter(l => (l.type || 'screen') === 'screen').map(l => ({
            n: app.screenCircuits(l).length, a: Number(l.powerAmperage),
            max: Math.max(0, ...app.getSocaPlan(l).flatMap(s => s.legs.map(g => g.amps))) })); }""")
    over = [s for s in out if s['max'] > s['a'] + 1e-6]
    assert over == [], over
    assert sorted((s['n'] for s in out), reverse=True)[:1] == [24], out
    assert [t for t in pg.evaluate("() => window.__toasts") if 'Amperage' in t['m']]
    assert errors == [], errors

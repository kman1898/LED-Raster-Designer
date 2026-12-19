"""Circuits planned by average power read their average amps (owner, 2026-12-14).

"In situations where we use average we need to be calculating using that."
When a screen plans circuits by average power, the circuit figures on the
power map, the distro card and the binder read at average power and show
how much room is left under the breaker, "17.1 A of 20 A", so the crew sees
how far over or under each circuit is.

  - A circuit whose every screen plans by average (powerPlanAverage on, with
    an average figure) reads its average amps against its breaker: the
    map's tag ("17.1 A of 20 A", with Show Circuit Amps checked since
    2026-12-18, tests/test_show_circuit_amps.py), the tray's chip (a line over its bar, the
    bar filled to the average), the binder's AMPS cell, the distro card's
    line when it is over, and the app log's line.
  - It is judged on that figure (owner, 2026-12-14): within its limit it is
    plain, past it OVER. Fitting on a distro with 100% rated breakers (17.1 A
    within 20 A), OVER on an ordinary one (17.1 A past 16 A, 80% of 20 A).
    Being over at max marks it nowhere; the max is in the hover and the log.
  - A screen planned by max reads at max: over at max is OVER. A circuit
    carrying a screen planned by max reads at max. A screen with no average
    figure cannot plan by average: it reads at max, OVER where it is over.

The circuit: 27 full and 3 half Graphite GP2.6 (4 in 1) tiles, 250 W max and
125 W average a full tile, on one 20 A circuit at 208 V: 34.3 A at max,
17.1 A at average.

Run locally (each session takes its own free port):
    python -m pytest tests/test_average_power_figures.py -v --browser chromium
"""

import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_average_power import SEED_JS, ev, setup  # noqa: E402
from test_paper_r4 import BINDER_JS  # noqa: E402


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
    yield pg, errors
    context.close()


# Everything the app shows for the wall's first circuit: the plan's leg,
# the map's tag (and the pills the map really drew), the tray's chip, the
# binder's cell, the distro card's line and the log's entry.
READ_JS = """
    app._circuitTailCache = null;
    const s = app.getSocaPlan(GP)[0];
    const leg = s.legs[0];
    app.renderHardwareDock && app.renderHardwareDock();
    const r = window.canvasRenderer;
    const drawn = [];
    const orig = r.drawCableTag;
    r.drawCableTag = function (text, x, y, size, colors, opts, kind) {
        if (kind === 'gang') drawn.push(String(text));
        return orig.apply(this, arguments);
    };
    try { r.render(); } finally { r.drawCableTag = orig; }
    const gang = r._circuitFlags(GP).find(g => g.num === leg.circuit) || null;
    const tile = [...document.querySelectorAll('.hw-dock-tile')]
        .find(t => t.querySelector('.lrd-tile-face') && /GP WALL/.test(t.querySelector('.lrd-tile-face').title)) || null;
    const face = tile ? tile.querySelector('.lrd-tile-face') : null;
    const avgLine = tile ? tile.querySelector('.hw-dock-chip-avg') : null;
    const flag = tile ? tile.querySelector('.hw-dock-chip-over') : null;
    const circuit = { readsAvg: leg.readsAvg, breakerA: leg.breakerA };
    return {
        keys: Object.keys(leg).sort(),
        readsAvg: leg.readsAvg === true, breakerA: leg.breakerA === undefined ? null : leg.breakerA,
        amps: +leg.amps.toFixed(1), ampsAvg: leg.ampsAvg == null ? null : +leg.ampsAvg.toFixed(1),
        state: app.circuitState(GP, leg.amps, leg.ampsAvg, leg.readsAvg),
        tag: gang ? r._nferTagText(GP, gang) : null,
        tagFill: gang ? r._nferTagColors(gang).fill : null,
        drawn,
        chipLine: avgLine ? avgLine.textContent : null,
        chipFlag: flag ? flag.textContent : null,
        chipTitle: face ? face.title : null,
        chipBar: tile && tile.querySelector('.hw-dock-bar > i') ? tile.querySelector('.hw-dock-bar > i').style.width : null,
        cell: app._bAmpsCell(GP, leg.amps, leg.ampsAvg, leg.readsAvg ? circuit : null),
        distroLines: (app.project.distros[0] ? app.distroChecks(app.project.distros[0]) : [])
            .map(w => w.text).filter(t => /OVER|over the 80/.test(t)),
        log: app._powerCircuitList(GP).map(b => app._powerCircuitWords(b)),
    };
"""


def test_planned_by_average_the_circuit_reads_its_average_against_the_breaker(page):
    """On a 100% rated distro the circuit fits at average: every place reads
    a plain 17.1 A of 20 A, with no mark for being over at max; the hover
    and the log carry the max."""
    pg, errors = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True, wall={'powerPlanAverage': True})
    # Show Circuit Amps off (the default, owner 2026-12-18): no tag at all
    # on a circuit of one run within its limit
    out = ev(pg, READ_JS)
    assert out['tag'] is None and out['drawn'] == [], out
    setup(pg, hand=True, breakers100=True, wall={'powerPlanAverage': True, 'showPowerCircuitAmps': True})
    out = ev(pg, READ_JS)
    assert out['readsAvg'] and out['breakerA'] == 20, out
    assert out['amps'] == 34.3 and out['ampsAvg'] == 17.1, out
    assert out['state'] is None, out
    # the map's tag in the ordinary pill colors, and the pill really drawn
    assert out['tag'] == '17.1 A of 20 A', out
    assert out['tagFill'] not in ('#d05a52', '#e8a030'), out
    assert '17.1 A of 20 A' in out['drawn'] and not [d for d in out['drawn'] if 'OVER' in d], out
    # the tray's chip: the figure on it, no mark, the max in the hover
    assert out['chipLine'] == '17.1 A of 20 A', out
    assert out['chipFlag'] is None, out
    assert out['chipTitle'].endswith(' · 17.1 A of 20 A at average power, 34.3 A at max'), out
    # the bar fills to the average: 3,562.5 W / 208 V / 20 A
    assert abs(float(out['chipBar'].rstrip('%')) - 3562.5 / 208 / 20 * 100) < 0.01, out
    # the binder's cell
    assert out['cell'] == '17.1 A of 20 A', out
    # the distro card: a circuit that fits says nothing
    assert out['distroLines'] == [], out
    # the log says what the map shows, and the max
    assert len(out['log']) == 1, out
    assert out['log'][0].endswith(': 17.1 A of 20 A at average, 34.3 A at max, within 20 A (100% rated)'), out
    assert ' OVER' not in out['log'][0], out
    assert errors == [], errors


def test_planned_by_average_on_an_ordinary_distro_it_stays_over(page):
    """80% of 20 A is 16 A: 17.1 A at average is past it, so OVER, red,
    still read at average."""
    pg, errors = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=False, wall={'powerPlanAverage': True})
    # Show Circuit Amps off: OVER alone, still red
    out = ev(pg, READ_JS)
    assert out['tag'] == 'OVER' and out['tagFill'] == '#d05a52' and out['drawn'] == ['OVER'], out
    setup(pg, hand=True, breakers100=False, wall={'powerPlanAverage': True, 'showPowerCircuitAmps': True})
    out = ev(pg, READ_JS)
    assert out['readsAvg'] and out['state'] == 'over', out
    assert out['tag'] == '17.1 A of 20 A · OVER' and out['tagFill'] == '#d05a52', out
    assert '17.1 A of 20 A · OVER' in out['drawn'], out
    assert out['chipLine'] == '17.1 A of 20 A', out
    assert out['chipFlag'] is None, out
    assert '17.1 A of 20 A at average power, 34.3 A at max' in out['chipTitle'], out
    assert out['cell'] == '17.1 A of 20 A · OVER', out
    assert len(out['distroLines']) == 1, out
    assert out['distroLines'][0].endswith(
        'draws 17.1 A of 20 A at average power (34.3 A at max), over the 80% continuous limit (16 A)'), out
    assert len(out['log']) == 1, out
    assert out['log'][0].endswith(
        ' OVER: 17.1 A of 20 A at average, 34.3 A at max, past 16 A (80% of 20 A)'), out
    assert errors == [], errors


def test_the_binder_prints_the_average_in_its_circuits_table(page):
    pg, errors = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True, wall={'powerPlanAverage': True})
    b = pg.evaluate(BINDER_JS, {'kinds': ['power'], 'cover': False})
    rows = [r for t in b['tables'] if t['title'] == 'Circuits' for r in t['rows']]
    gp = [r for r in rows if r[2] == '30']
    assert gp and all(r[3] == '17.1 A of 20 A' for r in gp), rows
    logged = ' '.join(t for p in b['pages'] for t in p['logged'])
    assert '17.1 A of 20 A' in logged, logged
    # nothing in the Facts notes for a circuit that fits at average
    b = pg.evaluate(BINDER_JS, {'kinds': ['facts'], 'cover': False})
    notes = [r for t in b['tables'] if t['title'] == 'Notes' for r in t['rows']]
    assert not [r for r in notes if r[1].startswith('Over:')], notes
    assert '—' not in logged and '–' not in logged
    assert errors == [], errors


def test_planned_by_max_over_at_max_is_over(page):
    """The same circuit with the switch off: the leg has its old shape, and
    over at max it is OVER everywhere, its average no help (owner,
    2026-12-14); the chip has no figure line and its hover the old note."""
    pg, errors = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True)
    out = ev(pg, READ_JS)
    assert not out['readsAvg'] and out['breakerA'] is None, out
    assert 'readsAvg' not in out['keys'] and 'breakerA' not in out['keys'], out
    assert out['state'] == 'over', out
    assert out['tag'] == 'OVER' and out['tagFill'] == '#d05a52', out
    assert out['drawn'] == ['OVER'], out
    assert out['chipLine'] is None, out
    assert out['chipTitle'].endswith(' · 34.3 A / 20 A'), out
    assert out['chipBar'] == '100%', out
    assert out['cell'] == '34.3 · OVER', out
    assert len(out['distroLines']) == 1, out
    assert out['distroLines'][0].endswith('draws 34.3 A on a 20 A breaker: OVER'), out
    assert len(out['log']) == 1, out
    assert out['log'][0].endswith(' OVER: 34.3 A at max, past 20 A (100% rated)'), out
    # an automatic plan at max, under its limit: no tag on any circuit
    setup(pg, hand=False, breakers100=True)
    auto = ev(pg, "app._circuitTailCache = null; return window.canvasRenderer._circuitFlags(GP).length;")
    assert auto == 0, auto
    # with Show Circuit Amps checked (owner, 2026-12-18) the circuit planned
    # by max reads its max against its breaker, OVER after it
    setup(pg, hand=True, breakers100=True, wall={'showPowerCircuitAmps': True})
    out = ev(pg, READ_JS)
    assert out['tag'] == '34.3 A of 20 A · OVER' and out['drawn'] == ['34.3 A of 20 A · OVER'], out
    assert 'readsAvg' not in out['keys'] and 'breakerA' not in out['keys'], out
    assert errors == [], errors


def test_every_automatic_circuit_planned_by_average_wears_its_figure(page):
    """An automatic plan by average with Show Circuit Amps checked (owner,
    2026-12-18): each circuit's tag reads its average against the breaker,
    and the log's plan line reads the same amps."""
    pg, errors = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=False, breakers100=True, wall={'powerPlanAverage': True})
    assert ev(pg, "app._circuitTailCache = null; return window.canvasRenderer._circuitFlags(GP).length;") == 0
    setup(pg, hand=False, breakers100=True, wall={'powerPlanAverage': True, 'showPowerCircuitAmps': True})
    out = ev(pg, """
        app._circuitTailCache = null;
        const legs = app.getSocaPlan(GP).flatMap(s => s.legs);
        const r = window.canvasRenderer;
        const flags = r._circuitFlags(GP);
        const plan = app._powerPlanSummary(GP);
        return { legs: legs.map(l => [l.circuit, +l.ampsAvg.toFixed(1), l.readsAvg === true, l.breakerA]),
                 tags: flags.map(g => [g.num, r._nferTagText(GP, g)]),
                 per: plan.details.perCircuit.map(p => p[2]), of: plan.details.ampsAtAverageOf };""")
    assert out['legs'] and all(l[2] and l[3] == 20 for l in out['legs']), out
    tags = dict((n, t) for n, t in out['tags'])
    for num, avg, _, _ in out['legs']:
        assert tags[num].startswith(f'{avg:.1f} A of 20 A'), (num, out)
    assert out['per'] == [avg for _, avg, _, _ in out['legs']][:24], out
    assert out['of'] == 20, out
    assert errors == [], errors


def test_a_circuit_carrying_a_screen_planned_by_max_reads_at_max(page):
    """A group wall routed as one can put two screens' cabinets on one
    circuit; where one of them plans by max (here NO AVG, with no average
    figure) the circuit reads at max, the safe figure."""
    pg, errors = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True, wall={'powerPlanAverage': True})
    out = ev(pg, """
        NA.powerPlanAverage = true;
        const panels = app.screenCircuits(GP)[0].panels.filter(p => p && !p.blank).slice(0, 4);
        const both = [GP, GP, NA, NA];
        const own = [GP, GP, GP, GP];
        return [app.circuitReadsAverage(GP, panels, own), app.circuitReadsAverage(GP, panels, both),
                app.plansByAverage(NA)];""")
    assert out == [True, False, False], out
    assert errors == [], errors


def test_a_screen_with_no_average_figure_reads_at_max(page):
    """The switch on and no average figure: nothing to plan by, so it packs
    and reads at max, OVER where it is over, exactly as with the switch off."""
    pg, errors = page
    pg.evaluate(SEED_JS)
    setup(pg, hand=True, breakers100=True, wall={'powerPlanAverage': True, 'panelWattsAvg': None})
    out = ev(pg, READ_JS)
    assert not out['readsAvg'] and 'readsAvg' not in out['keys'], out
    assert out['state'] == 'over', out
    assert out['tag'] == 'OVER' and out['drawn'] == ['OVER'], out
    assert out['chipLine'] is None, out
    assert out['cell'] == '34.3 · OVER', out
    assert errors == [], errors

"""Distro loads at average on every system (owner, 2026-12-17).

The same rule on every distro: a circuit that reads at average counts at
its average watts in the distro's legs and the service's, any other at its
max. Each case puts AVG (planned by average) and MAX (planned by max) on
one distro, then checks the figures three ways:

  - pinned by hand, the legs at average and at max;
  - the figures at average are the same show with AVG's tiles typed at
    their 125 W average and planned by max (every leg, the busiest, the
    imbalance, the neutral, the limit and OVER);
  - the figures at max (`max`) are the show planned by max, as dev/draft
    read it.

Each wall is 6 x 6 tiles at 250 W (125 W average), one row of six tiles a
circuit drawn by hand, six circuits a multi: 1,500 W a circuit.

  120/208, 208 V circuits: leg pairs, 2 x 7.21 x 1.732 = 24.98 A a leg a
    multi at max.
  120/208, 120 V circuits: one leg each, X Y Z X Y Z, 2 x 12.5 = 25 A a leg.
  120/208, 110 V circuits: one leg each, 2 x 13.64 = 27.27 A a leg.
  120/240, 240 V circuits: both legs, 6 x 6.25 = 37.5 A a leg.
  120/240, 120 V circuits: one leg each, X Y X Y X Y, 3 x 12.5 = 37.5 A.
  120 V, one hot: every circuit on it, 6 x 12.5 = 75 A.
  230/400, 230 V circuits: one leg each, 2 x 6.52 = 13.04 A a leg, the
    whole rating the limit (EU).

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_distro_loads_at_average_systems.py
"""

import math
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_distro_loads_at_average import (  # noqa: E402,F401
    _guard, _same_figures, near, page, read, setup, svc)

ROOT3 = math.sqrt(3)

# id, system, circuit volts, breaker, rating, legs, at max a leg (one wall)
CASES = [
    ('208 on 120/208', '120/208', 208, 20, 60, 'XYZ', 2 * 1500 / 208 * ROOT3),
    ('120 on 120/208', '120/208', 120, 20, 60, 'XYZ', 2 * 1500 / 120),
    ('110 on 120/208', '120/208', 110, 20, 60, 'XYZ', 2 * 1500 / 110),
    ('240 on 120/240', '120/240', 240, 20, 100, 'XY', 6 * 1500 / 240),
    ('120 on 120/240', '120/240', 120, 20, 100, 'XY', 3 * 1500 / 120),
    ('120 on one hot', '120', 120, 20, 200, '', 6 * 1500 / 120),
    ('230 on 230/400', '230/400', 230, 16, 25, 'XYZ', 2 * 1500 / 230),
]


def _distro(system, rating, **kw):
    return dict({'id': 'd1', 'name': 'D1', 'ratingA': rating, 'system': system}, **kw)


def _walls(volts, amps, avg_fields):
    base = {'powerVoltage': volts, 'powerAmperage': amps, 'distro': 'd1'}
    return {'AVG': dict(base, **avg_fields), 'MAX': dict(base)}


@pytest.mark.parametrize('case', CASES, ids=[c[0] for c in CASES])
def test_on_every_system_the_legs_read_the_average_circuits_at_average(page, case):
    pg, errors = page
    _, system, volts, amps, rating, legs, leg_max = case
    plan = setup(pg, walls=_walls(volts, amps, {'powerPlanAverage': True}), distros=[_distro(system, rating)])
    assert plan == {'AVG': [6], 'MAX': [6]}, plan
    d = read(pg)['distros']['d1']
    read_leg, max_leg = leg_max / 2 + leg_max, 2 * leg_max
    if legs:
        assert sorted(d['legs']) == sorted(legs), d['legs']
        for k in legs:
            assert near(d['legs'][k]['amps'], read_leg, 0.02), (k, d['legs'])
            assert near(d['max']['legs'][k]['amps'], max_leg, 0.02), (k, d['max']['legs'])
    else:
        assert d['legs'] is None, d
    assert near(d['amps'], read_leg, 0.02) and near(d['ampsMax'], max_leg, 0.02), d
    assert near(d['watts'], 6 * 750 + 6 * 1500) and near(d['wattsMax'], 12 * 1500), d
    assert errors == [], errors


@pytest.mark.parametrize('case', CASES, ids=[c[0] for c in CASES])
def test_on_every_system_the_figures_match_the_show_typed_at_its_average_and_at_its_max(page, case):
    pg, errors = page
    _, system, volts, amps, rating, _, _ = case
    setup(pg, walls=_walls(volts, amps, {'powerPlanAverage': True}), distros=[_distro(system, rating)])
    got = read(pg)['distros']['d1']
    setup(pg, walls=_walls(volts, amps, {'panelWatts': 125}), distros=[_distro(system, rating)])
    at_avg = read(pg)['distros']['d1']
    setup(pg, walls=_walls(volts, amps, {}), distros=[_distro(system, rating)])
    at_max = read(pg)['distros']['d1']
    _same_figures(got, at_avg)
    _same_figures(got['max'], at_max)
    assert got['limitA'] == at_max['limitA'], (got, at_max)
    assert got['worstLeg'] == at_avg['worstLeg'] and got['max']['worstLeg'] == at_max['worstLeg'], (got, at_max)
    assert at_max['max'] is None and at_max['wattsMax'] is None, at_max
    assert errors == [], errors


def test_the_eu_distro_holds_its_legs_to_the_whole_rating_at_average(page):
    """230/400 at 25 A a leg: 19.6 A at average is within; 26.1 A at max
    would be past it."""
    pg, errors = page
    setup(pg, walls=_walls(230, 16, {'powerPlanAverage': True}), distros=[_distro('230/400', 25)])
    d = read(pg)['distros']['d1']
    assert d['limitA'] == 25, d
    assert d['over'] is False and d['max']['over'] is True, d
    assert 'over its 25 A limit' in d['card']['useTitle'], d['card']
    assert d['card']['legs'].startswith('LEGSL1 20AL2 20AL3 20A'), d['card']
    assert d['card']['legsTitle'].endswith('At max: L1 26 A · L2 26 A · L3 26 A.'), d['card']
    assert errors == [], errors


def test_the_one_hot_distro_reads_its_circuits_amps_at_average(page):
    """120 V, one hot, 140 A (112 A limit): 112.5 A at average is just
    past it, OVER, and the hover gives the 150 A at max."""
    pg, errors = page
    setup(pg, walls=_walls(120, 20, {'powerPlanAverage': True}), distros=[_distro('120', 140)])
    d = read(pg)['distros']['d1']
    assert near(d['amps'], 112.5) and d['limitA'] == 112, d
    assert d['over'] is True and d['max']['over'] is True, d
    assert d['card']['use'] == '112.5/112 A', d['card']
    assert d['atMax'].startswith('At max: 150.0 A, over its 112 A limit.'), d
    assert errors == [], errors


def test_the_neutral_reads_at_average_with_the_max_in_its_hover(page):
    """120 V circuits on 120/208: the power in's neutral (LED supply
    harmonics) is figured off the circuits as they count; AVG alone, every
    circuit at half its max, so the neutral is half too."""
    pg, errors = page
    setup(pg, walls={'AVG': {'powerVoltage': 120, 'powerPlanAverage': True, 'distro': 'd1'}},
          distros=[_distro('120/208', 60)])
    d = read(pg)['distros']['d1']
    assert d['neutral'] is not None and d['max']['neutral'] is not None, d
    assert near(d['neutral'] * 2, d['max']['neutral'], 0.01), d
    chip = pg.evaluate("() => { const el = document.querySelector('[data-lrd-neutral=\"d1\"]'); return el ? el.title : null; }")
    assert chip and chip.endswith(f"At max: about {d['max']['neutral']:.1f} A."), chip
    assert errors == [], errors


def test_a_split_phase_service_sums_its_distros_at_average(page):
    pg, errors = page
    setup(pg, walls={'AVG': {'powerVoltage': 240, 'powerPlanAverage': True, 'distro': 'd1'},
                     'MAX': {'powerVoltage': 240, 'distro': 'd2'}},
          distros=[_distro('120/240', 100, serviceId='s1'), dict(_distro('120/240', 100, serviceId='s1'), id='d2', name='D2')],
          services=[svc(rating=100, system='120/240')])
    out = read(pg)
    s = out['services']['s1']
    for k in 'XY':
        assert near(s['legs'][k]['amps'], 18.75 + 37.5), s['legs']
        assert near(s['max']['legs'][k]['amps'], 75), s['max']['legs']
    assert s['limitA'] == 80 and s['over'] is False and s['max']['over'] is False, s
    assert errors == [], errors

"""An older fiber plan brought in keeps what the show says of its own
cables, counts its barrels by the one rule, starts its cables the way the
tray does, and says what it leaves as it is.

  - A show cable the plan mirrors (lrdCable) takes the plan's ends, mode,
    length and name only where the show has none, and never loses a value
    the show has.
  - Its barrels are the Fiber Plan's records, counted by fiber_barrel_count
    and fiber_barrel_totals: one barrel for every strand, LC duplex
    included (owner, 2026-12-21), so an LC duplex TAC 4 off a home run is
    four barrels.
  - A TAC it brings in starts on single plugs (no `duplex`), the way a new
    TAC made in the tray does (owner, 2026-12-17), LC duplex ends or not.
  - A box link the show keeps on a strand the plan marks bad is named in
    the note: it stays on it, never moved quietly.

tests/data/fiber_plan_show.json is the made-up show test_fiber_plan_import.py
reads; each test here changes a copy of it.

Run: "<venv python>" scripts/run_tests.py --files tests/test_fiber_plan_import_fixes.py
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

import processor_catalog as catalog  # noqa: E402

FIXTURE = os.path.join(HERE, 'data', 'fiber_plan_show.json')


def _show():
    with open(FIXTURE, encoding='utf-8') as fh:
        return json.load(fh)


def _plan_cable(show, plan_id):
    return next(c for c in show['fiberPlan']['cables'] if c['id'] == plan_id)


def _cable(show, name):
    return next(c for c in show['fiberCables'] if c.get('name') == name)


def _box(show, box_id='cvt2'):
    for proc in show['processors']:
        for slot in proc['slots']:
            for box in (slot.get('card') or {}).get('cvts') or []:
                if box['id'] == box_id:
                    return box
    return None


# ── (a) a mirrored cable takes the plan's values only where it has none ──

def test_a_mirrored_cable_takes_the_plans_ends_mode_and_length_where_blank():
    show = _show()
    _plan_cable(show, 'c-wall')['length'] = 25
    wall = show['fiberCables'][0]
    assert 'connector' not in wall and 'mode' not in wall and 'ft' not in wall
    catalog.migrate_fiber_plan(show)
    wall = next(c for c in show['fiberCables'] if c['id'] == 'fib3')
    assert (wall['connector'], wall['mode'], wall['ft']) == ('LC duplex', 'single', 25)
    # its own name stays: the show had one
    assert wall['name'] == 'TAC 4 Wall'


def test_a_mirrored_cable_never_loses_a_value_it_has():
    show = _show()
    wall = show['fiberCables'][0]
    wall.update({'connector': 'ST', 'mode': 'multi', 'ft': 40})
    _plan_cable(show, 'c-wall')['length'] = 25
    catalog.migrate_fiber_plan(show)
    wall = next(c for c in show['fiberCables'] if c['id'] == 'fib3')
    assert (wall['connector'], wall['mode'], wall['ft'], wall['name']) == ('ST', 'multi', 40, 'TAC 4 Wall')


def test_a_mirrored_cable_with_no_name_takes_the_plans():
    show = _show()
    show['fiberCables'][0]['name'] = ''
    catalog.migrate_fiber_plan(show)
    wall = next(c for c in show['fiberCables'] if c['id'] == 'fib3')
    assert wall['name'] == _plan_cable(_show(), 'c-wall')['name']


# ── (b) barrels: the Fiber Plan's records, counted by the one rule ───────

def test_an_lc_duplex_breakout_counts_a_barrel_a_strand():
    show = _show()
    _plan_cable(show, 'c-trunk')['connA'] = 'LC duplex'
    note = catalog.migrate_fiber_plan(show)
    assert note['counts']['runsWithBarrels'] == 2
    trunk = _cable(show, 'Video World → Mid Truss')
    plan = show['fiberPlan']
    assert [(b['from'], b['to'], b['fromStrands'], b.get('toStart', 1)) for b in plan['barrels']] == [
        (trunk['id'], 'fib3', [1, 2], 1), (trunk['id'], 'fib3', [3, 4], 3)]
    # barrels are one per strand, LC duplex included (owner, 2026-12-21):
    # two strands a record, four at Mid Truss
    totals = catalog.fiber_barrel_totals(show)
    assert [(t['type'], t['per'], t['qty']) for t in totals] == [('LC duplex barrel', 'strand', 4)]
    rows = catalog.fiber_barrels(show)[0]['barrels']
    assert [r['qty'] for r in rows] == [2, 2]
    # and no run stores its legs on the link
    assert all('via' not in link for link in _box(show)['fiberLinks'].values())


def test_single_plug_ends_count_a_barrel_a_strand():
    show = _show()           # the trunk ends in ST: a hybrid, one a strand
    catalog.migrate_fiber_plan(show)
    assert [(t['type'], t['qty']) for t in catalog.fiber_barrel_totals(show)] == [
        ('ST / LC duplex hybrid barrel', 4)]


# ── (c) a new cable starts on the tray's plugs ───────────────────────────

def test_an_imported_tac_starts_on_single_plugs_like_the_trays(client):
    show = _show()
    catalog.migrate_fiber_plan(show)
    side = _cable(show, 'Video World → Side Screen')
    assert side['connector'] == 'LC duplex' and 'duplex' not in side
    # the tray's own new LC duplex TAC starts the same way
    made = client.post('/api/fiber-cables', json={'kind': 'tac', 'strands': 12,
                                                  'connector': 'LC duplex'}).get_json()
    tray = made['fiberCables'][-1]
    assert tray['connector'] == 'LC duplex' and 'duplex' not in tray
    assert catalog.fiber_plug_is_duplex(side) is catalog.fiber_plug_is_duplex(tray) is False
    # the mirrored cable's plugs are the show's own, never the plan's
    wall = next(c for c in show['fiberCables'] if c['id'] == 'fib3')
    assert 'duplex' not in wall


# ── (e) a bad strand under a box leg the show keeps is said ──────────────

def test_a_bad_strand_under_a_kept_box_leg_is_in_the_note():
    show = _show()
    _plan_cable(show, 'c-wall')['bad'] = [1]
    note = catalog.migrate_fiber_plan(show)
    wall = next(c for c in show['fiberCables'] if c['id'] == 'fib3')
    assert wall['badStrands'] == [1]
    # the link stays where the show has it
    assert _box(show)['fiberLinks']['p1']['strands'] == [1, 2]
    said = [p for p in note['problems'] if 'is bad, and the link is still on it' in p]
    assert len(said) == 1, note['problems']
    assert 'TAC 4 Wall strand 1 Blue is bad' in said[0]
    # plain words: no dashes, never "loop"
    for text in note['problems']:
        assert '\u2014' not in text and '\u2013' not in text and 'loop' not in text.lower()


# ── the Fiber Plan's own record is never brought in again ────────────────

def test_the_record_it_leaves_is_the_fiber_plans_and_a_second_pass_keeps_it():
    show = _show()
    catalog.migrate_fiber_plan(show)
    plan = json.loads(json.dumps(show['fiberPlan']))
    assert not catalog.fiber_plan_is_old(plan) and catalog.fiber_plan_record(show) is not None
    assert catalog.migrate_fiber_plan(show) is None
    assert show['fiberPlan'] == plan

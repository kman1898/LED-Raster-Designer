"""PUT /api/project/fiber-plan (routes_project.put_fiber_plan): the Fiber
Plan tab's own record, checked before it is stored.

* autoPatch: an object, `on` true or false, `mode` auto, duplex or bidi;
  a key not sent keeps what was stored.
* barrels: a list; each with its own id, joining two different fibers of
  the show (an open barrel, `to` null, names the strands that end at it);
  a location of the show or none; toStart a strand of the next fiber;
  fromStrands strands of the home run, each once, no more than the run has;
  no two barrels landing on one strand of a fiber, none sharing a strand of
  a home run; a name trimmed to 80 characters.
* ends: a list; each output on one fiber end, a fiber of the show, one or
  two strands of it, no strand shared by two outputs.
* A refusal stores nothing, and a key the body does not send - the checks
  on legs before a barrel (`patched`) among them - is kept as it was; a
  check on a strand no leg before a barrel holds any more goes.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_put.py
"""
import copy
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

import app as app_module  # noqa: E402

URL = '/api/project/fiber-plan'


def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def _refused(resp, code=400):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()['error']


@pytest.fixture()
def show(client):
    """A location and three TACs: a 12 (the home run), a 4 and a 2."""
    beach = _ok(client.post('/api/beaches', json={'name': 'HL Truss'}), 201)['beach']['id']
    ids = []
    for name, n in (('HOME', 12), ('RUN', 4), ('JUMP', 2)):
        cables = _ok(client.post('/api/fiber-cables', json={'kind': 'tac', 'strands': n, 'name': name}), 201)['fiberCables']
        ids.append(cables[-1]['id'])
    return {'beach': beach, 'home': ids[0], 'run': ids[1], 'jump': ids[2]}


def _stored():
    return copy.deepcopy(app_module.current_project.get('fiberPlan') or {})


# ── Auto patch ──────────────────────────────────────────────────────────

def test_auto_patch_is_a_switch_and_a_mode(client, show):
    assert _ok(client.put(URL, json={'autoPatch': {'on': True}}))['fiberPlan']['autoPatch'] == {'on': True, 'mode': 'auto'}
    assert _ok(client.put(URL, json={'autoPatch': {'mode': 'bidi'}}))['fiberPlan']['autoPatch'] == {'on': True, 'mode': 'bidi'}
    assert _refused(client.put(URL, json={'autoPatch': 'on'})) == 'autoPatch must be an object'
    assert _refused(client.put(URL, json={'autoPatch': {'on': 1}})) == 'autoPatch.on must be true or false'
    assert _refused(client.put(URL, json={'autoPatch': {'mode': 'sdi'}})) == 'autoPatch.mode must be auto, duplex or bidi'
    assert _stored()['autoPatch'] == {'on': True, 'mode': 'bidi'}


# ── Barrels ─────────────────────────────────────────────────────────────

def test_a_barrel_is_stored_as_sent(client, show):
    bar = {'id': 'bar1', 'from': show['home'], 'to': show['run'], 'beachId': show['beach'],
           'fromStrands': [5, 6, 7, 8], 'name': '  ' + 'X' * 90 + '  '}
    got = _ok(client.put(URL, json={'barrels': [bar]}))['fiberPlan']['barrels']
    assert got == [{'id': 'bar1', 'from': show['home'], 'to': show['run'], 'beachId': show['beach'],
                    'fromStrands': [5, 6, 7, 8], 'name': 'X' * 80}]
    # an open barrel: a fiber's end at a location, its strands named
    got = _ok(client.put(URL, json={'barrels': [{'id': 'bar2', 'from': show['home'], 'to': None,
                                                  'beachId': None, 'fromStrands': [1, 2]}]}))['fiberPlan']['barrels']
    assert got == [{'id': 'bar2', 'from': show['home'], 'to': None, 'beachId': None, 'fromStrands': [1, 2]}]
    # further along the next fiber
    got = _ok(client.put(URL, json={'barrels': [{'id': 'b', 'from': show['home'], 'to': show['run'],
                                                  'beachId': None, 'fromStrands': [1, 2], 'toStart': 3}]}))
    assert got['fiberPlan']['barrels'][0]['toStart'] == 3


@pytest.mark.parametrize('barrels, why', [
    ('bar1', 'barrels must be a list'),
    ([{'from': 'HOME', 'to': 'RUN'}], 'Every barrel needs its own id'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN'}, {'id': 'a', 'from': 'HOME', 'to': 'JUMP'}], 'Every barrel needs its own id'),
    ([{'id': 'a', 'from': 'nope', 'to': 'RUN'}], 'A barrel joins two different fibers of the show'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'nope'}], 'A barrel joins two different fibers of the show'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'HOME'}], 'A barrel joins two different fibers of the show'),
    ([{'id': 'a', 'from': 'HOME', 'to': None}], 'An open barrel names the strands that end at it'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'beachId': 'b99'}], 'Unknown location'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'toStart': 0}], 'A barrel lands on a strand of the next fiber'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'toStart': True}], 'A barrel lands on a strand of the next fiber'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'toStart': 5}], 'A barrel lands on a strand of the next fiber'),
    ([{'id': 'a', 'from': 'HOME', 'to': None, 'fromStrands': [1], 'toStart': 2}], 'A barrel lands on a strand of the next fiber'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'fromStrands': []}], "A barrel's strands must be strands of its home run, each once, no more than its run has"),
    ([{'id': 'a', 'from': 'HOME', 'to': 'JUMP', 'fromStrands': [1, 2, 3]}], "A barrel's strands must be strands of its home run, each once, no more than its run has"),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'fromStrands': [13]}], "A barrel's strands must be strands of its home run, each once, no more than its run has"),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'fromStrands': [1, 1]}], "A barrel's strands must be strands of its home run, each once, no more than its run has"),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'fromStrands': [True]}], "A barrel's strands must be strands of its home run, each once, no more than its run has"),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'fromStrands': [1, 2]},
      {'id': 'b', 'from': 'JUMP', 'to': 'RUN', 'fromStrands': [1]}], 'Two barrels cannot land on the same strand of a fiber'),
    ([{'id': 'a', 'from': 'HOME', 'to': 'RUN', 'fromStrands': [1, 2]},
      {'id': 'b', 'from': 'HOME', 'to': 'JUMP', 'fromStrands': [2, 3]}], 'Two barrels on one home run cannot share a strand'),
])
def test_a_barrel_that_does_not_hold_is_refused_and_nothing_stored(client, show, barrels, why):
    names = {'HOME': show['home'], 'RUN': show['run'], 'JUMP': show['jump']}
    if isinstance(barrels, list):
        barrels = [{k: names.get(v, v) if k in ('from', 'to') else v for k, v in b.items()} for b in barrels]
    _ok(client.put(URL, json={'barrels': [{'id': 'keep', 'from': show['home'], 'to': show['jump'],
                                           'beachId': None, 'fromStrands': [11, 12]}]}))
    was = _stored()
    assert _refused(client.put(URL, json={'barrels': barrels})) == why
    assert _stored() == was


# ── Ends ────────────────────────────────────────────────────────────────

def test_an_output_takes_one_or_two_strands_of_a_fiber_end(client, show):
    ends = [{'out': 'proc1:card1:0', 'cable': show['home'], 'strands': [1, 2]},
            {'out': 'proc1:card1:1', 'cable': show['home'], 'strands': [3]}]
    assert _ok(client.put(URL, json={'ends': ends}))['fiberPlan']['ends'] == ends


@pytest.mark.parametrize('ends, why', [
    ({}, 'ends must be a list'),
    ([{'cable': 'HOME', 'strands': [1]}], 'Each output is patched to one fiber end'),
    ([{'out': 'o', 'cable': 'HOME', 'strands': [1]}, {'out': 'o', 'cable': 'RUN', 'strands': [1]}], 'Each output is patched to one fiber end'),
    ([{'out': 'o', 'cable': 'nope', 'strands': [1]}], 'That fiber is not in the show'),
    ([{'out': 'o', 'cable': 'HOME', 'strands': []}], 'An output takes one or two strands of its fiber'),
    ([{'out': 'o', 'cable': 'HOME', 'strands': [1, 2, 3]}], 'An output takes one or two strands of its fiber'),
    ([{'out': 'o', 'cable': 'HOME', 'strands': [1, 1]}], 'An output takes one or two strands of its fiber'),
    ([{'out': 'o', 'cable': 'JUMP', 'strands': [3]}], 'An output takes one or two strands of its fiber'),
    ([{'out': 'o', 'cable': 'HOME', 'strands': [False]}], 'An output takes one or two strands of its fiber'),
    ([{'out': 'o', 'cable': 'HOME', 'strands': [1, 2]}, {'out': 'p', 'cable': 'HOME', 'strands': [2, 3]}], 'Two outputs cannot share a strand'),
])
def test_an_end_that_does_not_hold_is_refused(client, show, ends, why):
    names = {'HOME': show['home'], 'RUN': show['run'], 'JUMP': show['jump']}
    if isinstance(ends, list):
        ends = [{k: names.get(v, v) if k == 'cable' else v for k, v in e.items()} for e in ends]
    was = _stored()
    assert _refused(client.put(URL, json={'ends': ends})) == why
    assert _stored() == was


# ── What the body does not send stays ──────────────────────────────────

def test_a_key_not_sent_is_kept_the_leg_checks_among_them(client, show):
    # a box on RUN 1-2, so HOME 1-2 is a leg before the barrel
    sx = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40', 'name': 'S1'}), 201)['processors'][-1]
    box = sx['slots'][0]['card']['cvts'][0]['id']
    _ok(client.put(f"/api/processors/{sx['id']}/cvts/{box}/fiber-links/p1", json={'cable': show['run'], 'strands': [1, 2]}))
    _ok(client.put(URL, json={'autoPatch': {'on': True, 'mode': 'duplex'},
                              'ends': [{'out': 'o', 'cable': show['home'], 'strands': [1, 2]}]}))
    checks = {show['home']: {'processor': [1, 2]}}
    bar = {'id': 'bar1', 'from': show['home'], 'to': show['run'], 'beachId': show['beach'], 'fromStrands': [1, 2]}
    _ok(client.put(URL, json={'barrels': [bar]}))
    app_module.current_project['fiberPlan']['patched'] = copy.deepcopy(checks)
    plan = _ok(client.put(URL, json={'barrels': [dict(bar, name='B1')]}))['fiberPlan']
    assert plan['patched'] == checks
    assert plan['autoPatch'] == {'on': True, 'mode': 'duplex'}
    assert plan['ends'] == [{'out': 'o', 'cable': show['home'], 'strands': [1, 2]}]
    assert len(plan['barrels']) == 1
    assert _stored()['patched'] == checks
    # the barrel moved onto HOME 3-4: no leg holds 1-2 now, so their check goes
    plan = _ok(client.put(URL, json={'barrels': [dict(bar, fromStrands=[3, 4])]}))['fiberPlan']
    assert 'patched' not in plan and 'patched' not in _stored()


# ── The arrangement ─────────────────────────────────────────────────────

def test_the_arrangement_rides_the_show(client, show):
    layout = {'cab:fib1': {'dx': 12.4, 'dy': -30}, 'zone:b1': {'dx': 0, 'dy': 0}, 'box:cvt1': {'dx': 0, 'dy': 7}}
    plan = _ok(client.put(URL, json={'layout': layout}))['fiberPlan']
    # whole pixels, and a unit moved nowhere is no entry
    assert plan['layout'] == {'cab:fib1': {'dx': 12, 'dy': -30}, 'box:cvt1': {'dx': 0, 'dy': 7}}
    # kept when not sent
    _ok(client.put(URL, json={'autoPatch': {'on': True}}))
    assert _stored()['layout'] == plan['layout']
    # an empty one is no key at all
    # and each unit's place, as the tab keeps them now, 0 among them
    places = {'cab:fib1': {'x': 480.4, 'y': 0}, 'zone:b1': {'x': -4, 'y': 90, 'w': 270}}
    plan = _ok(client.put(URL, json={'layout': places}))['fiberPlan']
    assert plan['layout'] == {'cab:fib1': {'x': 480, 'y': 0}, 'zone:b1': {'x': -4, 'y': 90, 'w': 270}} == _stored()['layout']
    _ok(client.put(URL, json={'layout': {}}))
    assert 'layout' not in _stored()


@pytest.mark.parametrize('layout, why', [
    ('cab:1', 'layout must map each moved unit to its {dx, dy}'),
    ({'cab:1': 5}, 'layout must map each moved unit to its {dx, dy}'),
    ({'': {'dx': 1, 'dy': 1}}, 'layout must map each moved unit to its {dx, dy}'),
    ({'cab:1': {'dx': '4', 'dy': 1}}, 'A unit moves by whole pixels, dx and dy'),
    ({'cab:1': {'dx': True, 'dy': 1}}, 'A unit moves by whole pixels, dx and dy'),
    ({'cab:1': {'dx': 1}}, 'A unit moves by whole pixels, dx and dy'),
    ({'cab:1': {'dx': 1e9, 'dy': 1}}, 'A unit moves by whole pixels, dx and dy'),
    ({'cab:1': {'x': 1}}, 'A unit stands at whole pixels, x and y'),
    ({'cab:1': {'x': 1, 'y': '2'}}, 'A unit stands at whole pixels, x and y'),
    ({'cab:1': {'x': 1, 'y': 2, 'w': True}}, 'A unit stands at whole pixels, x and y'),
])
def test_an_arrangement_that_is_not_one_is_refused(client, show, layout, why):
    before = _stored()
    assert _refused(client.put(URL, json={'layout': layout})) == why
    assert _stored() == before

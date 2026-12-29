"""Runs over several cables, joined by the Fiber Plan's barrels.

A box's link stores its box leg, the fiber that lands on the box. The
legs before it are read back through the Fiber Plan's barrel records
(project.fiberPlan.barrels: {id, from, to, beachId, fromStrands?,
toStart?}), the one barrel record (owner, 2026-12-20), by fiber_link_legs
with a FiberLegIndex. A processor sits at a location (processor.beachId),
and a trunk no run takes yet may say where it is laid.

The rules are processor_catalog's; the page's twins (fiber-strands.js) are
pinned to them at the end, under node.
"""

import copy
import glob
import json
import os
import pathlib
import random
import shutil
import subprocess
import sys

import pytest

HERE = os.path.dirname(__file__)
ROOT = os.path.dirname(os.path.abspath(HERE))
sys.path.insert(0, os.path.join(ROOT, 'src'))

import processor_catalog as catalog  # noqa: E402
from conftest import NODE  # noqa: E402


def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def _refused(resp, code=400):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()['error']


def _beach(client, name):
    return _ok(client.post('/api/beaches', json={'name': name}), 201)['beach']['id']


def _sx40(client, name='S1', beach=None):
    """An SX40, its XD ids (A, B, C, D), at `beach` where given."""
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40', 'name': name}), 201)
    sx = st['processors'][-1]
    if beach:
        _ok(client.put(f"/api/processors/{sx['id']}", json={'beachId': beach}))
    return sx['id'], [b['id'] for b in sx['slots'][0]['card']['cvts']]


def _cable(client, kind='tac', strands=12, **kw):
    body = dict(kind=kind, **kw)
    if kind in ('tac', 'mtp', 'cat-snake'):
        body['strands'] = strands
    return _ok(client.post('/api/fiber-cables', json=body), 201)['fiberCables'][-1]['id']


def _link(client, pid, box, key='p1', **body):
    return client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/{key}', json=body)


def _put_barrels(client, barrels):
    return _ok(client.put('/api/project/fiber-plan', json={'barrels': barrels}))['fiberPlan']


def _state(client):
    return client.get('/api/processors').get_json()


def _barrels(client):
    return client.get('/api/fiber-signals').get_json()['barrels']


def _raw_link(client, box, key='p1'):
    for proc in _state(client)['processors']:
        for slot in proc['slots']:
            for b in (slot.get('card') or {}).get('cvts') or []:
                if b['id'] == box:
                    return (b.get('fiberLinks') or {}).get(key)
    return None


def _project(client):
    return client.get('/api/project').get_json()


def _legs(client, box, key='p1'):
    project = _project(client)
    return catalog.fiber_link_legs(_raw_link(client, box, key), catalog.FiberLegIndex(project))


def _plan(client):
    return _project(client).get('fiberPlan') or {}


def _two_leg(client, from_strands=(1, 2)):
    """The sheet's case: a processor at Video World, a TAC 12 to HL Truss,
    a barrel there, a TAC 4 on to XD A. Returns the ids."""
    vw, truss = _beach(client, 'Video World'), _beach(client, 'HL Truss')
    pid, xds = _sx40(client, beach=vw)
    trunk = _cable(client, connector='LC duplex', duplex=True, name='VW to Truss')
    tail = _cable(client, strands=4, connector='LC duplex', duplex=True, name='Truss to C')
    _ok(_link(client, pid, xds[0], cable=tail))
    bar = {'id': 'bar1', 'from': trunk, 'to': tail, 'beachId': truss}
    if from_strands is not None:
        bar['fromStrands'] = list(from_strands)
    _put_barrels(client, [bar])
    return {'vw': vw, 'truss': truss, 'pid': pid, 'xds': xds, 'trunk': trunk, 'tail': tail}


# ── an old show ──────────────────────────────────────────────────────────

def test_a_show_from_before_saves_byte_for_byte(client):
    """A 1.8 show has no Fiber Plan, no signals and no processor beach: it
    passes the load funnel and the settle untouched, every key as it was."""
    pid, xds = _sx40(client)
    tac = _cable(client)
    _ok(_link(client, pid, xds[0], cable=tac))
    _ok(_link(client, pid, xds[1], cable=tac, strands=[5, 6]))
    old = copy.deepcopy(_project(client))
    assert 'fiberSignals' not in old and 'beachId' not in old['processors'][0]
    assert 'fiberPlan' not in old
    project = copy.deepcopy(old)
    assert catalog.settle_fiber(project) is False
    assert json.dumps(project) == json.dumps(old)
    _ok(client.post('/api/project', json=old))
    again = _project(client)
    for key in ('processors', 'fiberCables', 'beaches'):
        assert json.dumps(again.get(key)) == json.dumps(old.get(key)), key
    assert 'fiberSignals' not in again and 'fiberPlan' not in again
    _ok(client.put('/api/project', json=old))
    again = _project(client)
    assert json.dumps(again['processors']) == json.dumps(old['processors'])
    assert json.dumps(again['fiberCables']) == json.dumps(old['fiberCables'])
    # with no barrels a run is its box leg, read with or without the plan
    link = old['processors'][0]['slots'][0]['card']['cvts'][0]['fiberLinks']['p1']
    assert catalog.fiber_link_legs(link) == [{'cable': tac, 'strands': [1, 2]}]
    assert catalog.fiber_link_legs(link, catalog.FiberLegIndex(old)) == [{'cable': tac, 'strands': [1, 2]}]


# ── a processor at a location ────────────────────────────────────────────

def test_a_processor_sits_at_a_beach(client):
    vw = _beach(client, 'Video World')
    pid, _xds = _sx40(client, beach=vw)
    st = _state(client)
    assert st['processors'][0]['beachId'] == vw and st['resolved'][0]['beachId'] == vw
    assert _refused(client.put(f'/api/processors/{pid}', json={'beachId': 'b99'})) == 'Unknown beach'
    assert _state(client)['processors'][0]['beachId'] == vw
    _ok(client.put(f'/api/processors/{pid}', json={'beachId': None}))
    assert 'beachId' not in _state(client)['processors'][0]


def test_a_processor_beach_is_held_on_load_and_cleared_on_delete(client):
    vw = _beach(client, 'Video World')
    pid, _xds = _sx40(client, beach=vw)
    project = _project(client)
    project['processors'][0]['beachId'] = 'b77'
    _ok(client.put('/api/project', json=project))
    assert _project(client)['processors'][0]['beachId'] is None
    _ok(client.put(f'/api/processors/{pid}', json={'beachId': vw}))
    _ok(client.delete(f'/api/beaches/{vw}'))
    assert _project(client)['processors'][0]['beachId'] is None


# ── a run over two cables ────────────────────────────────────────────────

def test_a_run_over_a_barrel_reads_its_earlier_leg_from_the_plan(client):
    ids = _two_leg(client)
    link = _raw_link(client, ids['xds'][0])
    # the link stores its box leg only
    assert link == {'cable': ids['tail'], 'strands': [1, 2]}
    legs = _legs(client, ids['xds'][0])
    assert legs == [{'cable': ids['trunk'], 'strands': [1, 2], 'at': ids['truss'], 'barrels': ['bar1']},
                    {'cable': ids['tail'], 'strands': [1, 2]}]
    # the trunk's next link takes the strands after the run's
    _ok(_link(client, ids['pid'], ids['xds'][1], cable=ids['trunk']))
    assert _raw_link(client, ids['xds'][1])['strands'] == [3, 4]
    # nothing can take a strand a leg before the barrel holds
    why = _refused(_link(client, ids['pid'], ids['xds'][2], cable=ids['trunk'], strands=[1, 2]))
    assert 'already used by' in why and 'X1' in why
    assert catalog.fiber_cables_in_use(_project(client)) == {ids['trunk'], ids['tail']}


def test_a_barrels_own_strands_are_taken_before_a_link_rides_them(client):
    """A barrel joins its strands whether a box link runs through them yet
    or not: no link is put on one."""
    ids = _two_leg(client)
    _put_barrels(client, _plan(client)['barrels'] + [
        {'id': 'bar2', 'from': ids['trunk'], 'to': ids['tail'], 'beachId': ids['truss'],
         'fromStrands': [7, 8], 'toStart': 3}])
    why = _refused(_link(client, ids['pid'], ids['xds'][1], cable=ids['trunk'], strands=[7, 8]))
    assert 'already used by the barrel at HL Truss' in why
    project = _project(client)
    taken = catalog.fiber_strands_taken(catalog.fiber_box_index(project['processors'], project=project))
    assert taken[(ids['trunk'], 1)] == (ids['xds'][0], 'p1', 0)
    assert taken[(ids['trunk'], 7)] == ('bar2', catalog.FIBER_BARREL_HOLDER, 0)
    # a link onto the barrel's far strands runs through it
    _ok(_link(client, ids['pid'], ids['xds'][1], cable=ids['tail']))
    assert _raw_link(client, ids['xds'][1])['strands'] == [3, 4]
    assert _legs(client, ids['xds'][1])[0]['strands'] == [7, 8]


def test_a_via_sent_is_never_stored(client):
    """Runs over barrels are the Fiber Plan's: a new cable's link never
    keeps a `via` it is sent."""
    vw, truss = _beach(client, 'Video World'), _beach(client, 'HL Truss')
    pid, xds = _sx40(client, beach=vw)
    trunk = _cable(client)
    _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 4,
        'link': {'boxId': xds[0], 'key': 'p1', 'via': [{'cable': trunk, 'at': truss}]}}), 201)
    assert 'via' not in _raw_link(client, xds[0])
    assert 'fiberPlan' not in _project(client)


def test_the_run_follows_its_box_leg(client):
    """The legs before a barrel are read off the fiber the box leg is on:
    moved to another fiber, the run is that fiber's; moved back, it runs
    through the barrel again. The barrel stays where it was laid."""
    ids = _two_leg(client)
    other = _cable(client, strands=4, connector='LC duplex', duplex=True)
    _ok(_link(client, ids['pid'], ids['xds'][0], cable=other))
    assert _legs(client, ids['xds'][0]) == [{'cable': other, 'strands': [1, 2]}]
    assert [b['id'] for b in _plan(client)['barrels']] == ['bar1']
    _ok(_link(client, ids['pid'], ids['xds'][0], cable=ids['tail'], strands=[1, 2]))
    assert [l['cable'] for l in _legs(client, ids['xds'][0])] == [ids['trunk'], ids['tail']]


# ── barrels ──────────────────────────────────────────────────────────────

def test_the_barrels_are_listed_per_location(client):
    ids = _two_leg(client)
    # every change's reply carries them, and so does the signals' read
    st = _ok(_link(client, ids['pid'], ids['xds'][0], cable=ids['tail'], strands=[1, 2]))
    assert st['fiberBarrels'] == [{'at': ids['truss'], 'name': 'HL Truss', 'barrels': [{
        'id': 'bar1', 'n': 'B1', 'type': 'LC duplex', 'hybrid': False, 'per': 'pair',
        'ends': ['LC duplex', 'LC duplex'], 'qty': 2,
        'from': {'cable': ids['trunk'], 'strands': [1, 2]},
        'to': {'cable': ids['tail'], 'strands': [1, 2]}}]}]
    assert st['fiberPlan']['barrels'][0]['id'] == 'bar1'
    assert _barrels(client) == st['fiberBarrels']
    assert 'fiberBarrels' not in _state(client) and catalog.fiber_barrels_at(_project(client), ids['truss']) == 1


@pytest.mark.parametrize('near, far, want', [
    ({'kind': 'tac', 'connector': 'LC duplex'}, {'kind': 'tac', 'connector': 'LC duplex'},
     {'type': 'LC duplex', 'hybrid': False, 'per': 'pair'}),
    ({'kind': 'tac', 'connector': 'ST'}, {'kind': 'tac', 'connector': 'ST'},
     {'type': 'ST', 'hybrid': False, 'per': 'strand'}),
    ({'kind': 'tac', 'connector': 'ST'}, {'kind': 'tac', 'connector': 'LC duplex'},
     {'type': 'ST / LC duplex hybrid', 'hybrid': True, 'per': 'strand'}),
    ({'kind': 'mtp'}, {'kind': 'mtp'}, {'type': 'MTP', 'hybrid': False, 'per': 'cable'}),
    ({'kind': 'mtp'}, {'kind': 'tac', 'connector': 'LC duplex'},
     {'type': 'MTP / LC duplex hybrid', 'hybrid': True, 'per': 'pair'}),
    ({'kind': 'tac'}, {'kind': 'tac', 'duplex': True}, {'type': '', 'hybrid': False, 'per': 'strand'}),
    ({'kind': 'tac', 'duplex': True}, {'kind': 'tac', 'duplex': True}, {'type': '', 'hybrid': False, 'per': 'pair'}),
    # an end nobody named takes the named duplex plug across from it
    ({'kind': 'tac'}, {'kind': 'tac', 'connector': 'LC duplex'},
     {'type': 'LC duplex', 'hybrid': False, 'per': 'pair'}),
    ({'kind': 'tac', 'connector': 'LC duplex'}, {'kind': 'tac'},
     {'type': 'LC duplex', 'hybrid': False, 'per': 'pair'}),
    ({'kind': 'tac', 'connector': 'ST'}, {'kind': 'tac'}, {'type': 'ST', 'hybrid': False, 'per': 'strand'}),
])
def test_a_barrels_type_and_count_come_from_the_two_ends(near, far, want):
    got = catalog.fiber_barrel_join(dict(near, strands=12), dict(far, strands=12))
    assert {k: got[k] for k in want} == want


def test_one_rule_counts_a_barrel_a_strand_or_a_coupler(client):
    """fiber_barrel_count: one barrel for every strand, LC duplex included
    (owner, 2026-12-21: "barrels are one per strand, always"); one coupler
    where an MTP meets an MTP; fiber_barrel_totals adds the records up."""
    vw, truss = _beach(client, 'Video World'), _beach(client, 'HL Truss')
    pid, xds = _sx40(client, beach=vw)
    st_a, st_b = _cable(client, connector='ST'), _cable(client, connector='ST')
    m1, m2 = _cable(client, 'mtp', 12), _cable(client, 'mtp', 12)
    lc_a = _cable(client, strands=24, connector='LC duplex')
    lc_b = _cable(client, strands=4, connector='LC duplex')
    lc_c = _cable(client, strands=4, connector='LC duplex')
    _ok(_link(client, pid, xds[0], cable=st_b))
    _ok(_link(client, pid, xds[1], cable=m2))
    _ok(_link(client, pid, xds[2], cable=m2))
    _put_barrels(client, [
        {'id': 'bar1', 'from': st_a, 'to': st_b, 'beachId': truss, 'fromStrands': [1, 2]},
        {'id': 'bar2', 'from': m1, 'to': m2, 'beachId': truss},
        # a TAC 4 breakout off a home run, all four strands: four barrels
        {'id': 'bar3', 'from': lc_a, 'to': lc_b, 'beachId': truss, 'fromStrands': [5, 6, 7, 8]},
        # two BiDi records on one pair of another breakout: two strands, two
        {'id': 'bar4', 'from': lc_a, 'to': lc_c, 'beachId': vw, 'fromStrands': [1]},
        {'id': 'bar5', 'from': lc_a, 'to': lc_c, 'beachId': vw, 'fromStrands': [2], 'toStart': 2},
    ])
    rows = {r['id']: r for at in _barrels(client) for r in at['barrels']}
    assert [(i, rows[i]['type'], rows[i]['qty']) for i in ('bar1', 'bar2', 'bar3', 'bar4', 'bar5')] == [
        ('bar1', 'ST', 2), ('bar2', 'MTP', 1), ('bar3', 'LC duplex', 4),
        ('bar4', 'LC duplex', 1), ('bar5', 'LC duplex', 1)]
    totals = catalog.fiber_barrel_totals(_project(client))
    assert [(t['barrels'], t['type'], t['qty']) for t in totals] == [
        (['bar1'], 'ST barrel', 2), (['bar2'], 'MTP coupler', 1), (['bar3'], 'LC duplex barrel', 4),
        (['bar4', 'bar5'], 'LC duplex barrel', 2)]
    # an open barrel joins nothing yet
    assert catalog.fiber_barrel_count({'id': 'x', 'from': lc_a, 'to': None, 'fromStrands': [9]},
                                      {'kind': 'tac', 'strands': 24}, None)['qty'] == 0


# ── TX and RX across a barrel ────────────────────────────────────────────

def test_tx_and_rx_read_the_same_on_every_leg(client):
    """The sheet: OPT 1 on 5 Slate and 6 White of the TAC 12, a barrel at
    HL Truss onto 1 Blue and 2 Orange of a TAC 4. Each TAC flips its pair
    and the barrel joins the strands in order, so the first strand is TX at
    the processor, RX into the barrel, TX out of it and RX at the box: the
    box end of a two-leg run reads what a one-leg run's does."""
    ids = _two_leg(client, from_strands=(5, 6))
    link = _raw_link(client, ids['xds'][0])
    roles = catalog.fiber_leg_roles(link, catalog.FiberLegIndex(_project(client)))
    assert roles == [
        {'cable': ids['trunk'], 'at': ids['truss'], 'strands': [
            {'strand': 5, 'near': 'TX', 'far': 'RX'}, {'strand': 6, 'near': 'RX', 'far': 'TX'}]},
        {'cable': ids['tail'], 'strands': [
            {'strand': 1, 'near': 'TX', 'far': 'RX'}, {'strand': 2, 'near': 'RX', 'far': 'TX'}]}]
    one_leg = catalog.fiber_leg_roles({'cable': ids['tail'], 'strands': [1, 2]})
    assert roles[-1] == one_leg[-1]
    # the barrel joins 5 to 1 and 6 to 2: what arrives (RX) goes on (TX)
    row = _barrels(client)[0]['barrels'][0]
    assert (row['from']['strands'], row['to']['strands']) == ([5, 6], [1, 2])
    assert catalog.fiber_leg_roles({'cable': 'x', 'strands': [3]})[0]['strands'][0] == \
        {'strand': 3, 'near': 'TX/RX', 'far': 'TX/RX'}


# ── bad strands and swaps across a barrel ────────────────────────────────

def test_a_bad_strand_moves_only_its_own_leg(client):
    """A bad strand on the leg before the barrel moves that leg by the
    trunk's plug - the barrel takes the new strands - and clears only that
    leg's checks; the box leg stays, checks and all."""
    ids = _two_leg(client, from_strands=None)        # the whole TAC 4 joined, 1-4 to 1-4
    pid, box = ids['pid'], ids['xds'][0]
    for leg, end in ((None, 'processor'), (None, 'breakout'), (0, 'processor'), (0, 'breakout')):
        body = {'end': end, 'patched': True}
        if leg is not None:
            body['leg'] = leg
        _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/p1/patched', json=body))
    # the leg's checks are the Fiber Plan's, by its strands
    assert _plan(client)['patched'] == {ids['trunk']: {'processor': [1, 2], 'breakout': [1, 2]}}
    assert _legs(client, box)[0]['patched'] == {'processor': True, 'breakout': True}
    st = _ok(client.put(f"/api/fiber-cables/{ids['trunk']}/strands/1", json={'bad': True}))
    # the duplex plug moved the pair past the barrel's own 3 and 4
    assert st['strand']['leg'] == 0 and st['strand']['to'] == [5, 6]
    assert st['wasPatched'] == {'processor': True, 'breakout': True}
    assert _plan(client)['barrels'][0]['fromStrands'] == [5, 6, 3, 4]
    assert 'patched' not in _plan(client)
    assert _legs(client, box)[0] == {'cable': ids['trunk'], 'strands': [5, 6], 'at': ids['truss'],
                                     'barrels': ['bar1']}
    link = _raw_link(client, box)
    assert link['strands'] == [1, 2] and link['patched'] == {'processor': True, 'breakout': True}
    # a single plug moves only the bad strand: the box leg here, through the
    # same barrel
    _ok(client.put(f"/api/fiber-cables/{ids['tail']}", json={'duplex': False}))
    st = _ok(client.put(f"/api/fiber-cables/{ids['tail']}/strands/2", json={'bad': True}))
    assert st['strand']['leg'] == 1 and _raw_link(client, box)['strands'] == [1, 3]
    assert 'patched' not in _raw_link(client, box)
    assert _legs(client, box)[0]['strands'] == [5, 3]


def test_a_swap_moves_the_leg_on_that_cable(client):
    ids = _two_leg(client)
    _ok(_link(client, ids['pid'], ids['xds'][1], cable=ids['trunk']))
    st = _ok(client.post(f"/api/fiber-cables/{ids['trunk']}/swap", json={'from': [1, 2], 'to': [3, 4]}))
    # a run over a barrel says which leg; a link on one cable reads as it always did
    assert [(m['boxId'], m.get('leg'), m['to']) for m in st['moves']] == [
        (ids['xds'][0], 0, [3, 4]), (ids['xds'][1], None, [1, 2])]
    assert _plan(client)['barrels'][0]['fromStrands'] == [3, 4]
    assert _legs(client, ids['xds'][0])[0]['strands'] == [3, 4]
    assert _raw_link(client, ids['xds'][0])['strands'] == [1, 2]
    assert _raw_link(client, ids['xds'][1])['strands'] == [1, 2]
    assert 'swapped strands' in st['note']


def test_bidi_refits_the_box_leg_and_the_run_follows(client):
    truss = _beach(client, 'HL Truss')
    st = _ok(client.post('/api/processors', json={'deviceId': 'novastar-h9'}), 201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/0', json={'deviceId': 'novastar-card-h-4xfiber'}))
    cid = st['processors'][-1]['slots'][0]['card']['id']
    st = _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                         json={'deviceId': 'novastar-cvt10', 'pair': False}), 201)
    box = st['processors'][-1]['slots'][0]['card']['cvts'][0]['id']
    trunk, tail = _cable(client), _cable(client, strands=4)
    _ok(_link(client, pid, box, cable=tail))
    _put_barrels(client, [{'id': 'bar1', 'from': trunk, 'to': tail, 'beachId': truss}])
    _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber', json={'bidi': True}))
    assert _raw_link(client, box) == {'cable': tail, 'strands': [1]}
    assert [l['strands'] for l in _legs(client, box)] == [[1], [1]]
    _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber', json={'bidi': False}))
    assert _raw_link(client, box) == {'cable': tail, 'strands': [1, 2]}
    assert [l['strands'] for l in _legs(client, box)] == [[1, 2], [1, 2]]


# ── unused trunks ────────────────────────────────────────────────────────

def test_an_unused_trunk_keeps_its_places_until_a_run_takes_it(client):
    vw, foh = _beach(client, 'Video World'), _beach(client, 'FOH')
    pid, xds = _sx40(client, beach=vw)
    st = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 24, 'fromBeachId': vw, 'toBeachId': foh}), 201)
    trunk = st['fiberCables'][-1]
    assert (trunk['fromBeachId'], trunk['toBeachId']) == (vw, foh)
    assert _refused(client.post('/api/fiber-cables', json={'kind': 'tac', 'strands': 4,
                                                           'fromBeachId': 'b99'})) == 'Unknown beach'
    other = _ok(client.post('/api/fiber-cables', json={'kind': 'tac', 'strands': 4, 'fromBeachId': foh}),
                201)['fiberCables'][-1]['id']
    # a run takes it: its runs say where it goes now
    _ok(_link(client, pid, xds[0], cable=trunk['id']))
    placed = next(c for c in _state(client)['fiberCables'] if c['id'] == trunk['id'])
    assert 'fromBeachId' not in placed and 'toBeachId' not in placed
    assert 'in use' in _refused(client.put(f"/api/fiber-cables/{trunk['id']}", json={'toBeachId': foh}))
    # the last run lets go of it: with no places it goes, the way it always did
    _ok(_link(client, pid, xds[0], cable=None))
    assert trunk['id'] not in {c['id'] for c in _state(client)['fiberCables']}
    # one with places stays
    _ok(client.put(f'/api/fiber-cables/{other}', json={'toBeachId': vw}))
    assert next(c for c in _state(client)['fiberCables'] if c['id'] == other)['toBeachId'] == vw


def test_settle_lets_go_of_a_via_and_of_checks_no_leg_holds(client):
    ids = _two_leg(client)
    project = _project(client)
    link = project['processors'][0]['slots'][0]['card']['cvts'][0]['fiberLinks']['p1']
    # a `via` left on a link is no longer read: settle drops it
    bad = copy.deepcopy(project)
    bad['processors'][0]['slots'][0]['card']['cvts'][0]['fiberLinks']['p1'] = dict(
        link, via=[{'cable': ids['trunk'], 'strands': [1, 2], 'at': ids['truss']}])
    assert catalog.settle_fiber(bad) is True
    assert bad['processors'][0]['slots'][0]['card']['cvts'][0]['fiberLinks']['p1'] == link
    # a check on a strand no leg before a barrel holds goes; one that does stays
    checked = copy.deepcopy(project)
    checked['fiberPlan']['patched'] = {ids['trunk']: {'processor': [1, 2, 9], 'breakout': [11]}}
    assert catalog.settle_fiber(checked) is True
    assert checked['fiberPlan']['patched'] == {ids['trunk']: {'processor': [1, 2]}}
    good = copy.deepcopy(project)
    assert catalog.settle_fiber(good) is False and good == project
    gone = copy.deepcopy(project)
    gone['fiberCables'].append({'id': 'fib900', 'kind': 'tac', 'strands': 4,
                                'fromBeachId': ids['vw'], 'toBeachId': 'b99'})
    assert catalog.settle_fiber(gone) is True
    assert gone['fiberCables'][-1] == {'id': 'fib900', 'kind': 'tac', 'strands': 4,
                                       'fromBeachId': ids['vw']}


# ── deleting a location ──────────────────────────────────────────────────

def test_a_beach_with_barrels_or_a_locked_screen_is_not_deleted(client):
    ids = _two_leg(client)
    why = _refused(client.delete(f"/api/beaches/{ids['truss']}"))
    assert 'HL Truss has 1 barrel' in why
    lid = client.post('/api/layer/add', json={'name': 'Screen L', 'columns': 2, 'rows': 2,
                                              'cabinet_width': 100, 'cabinet_height': 100}).get_json()['id']
    stage = _beach(client, 'Stage')
    _ok(client.put(f'/api/layer/{lid}', json={'beachId': stage}))
    _ok(client.put(f'/api/layer/{lid}', json={'locked': True}))
    # a locked screen refuses with its own words, even with {unpatch: true}
    for body in (None, {'unpatch': True}):
        resp = client.delete(f'/api/beaches/{stage}', json=body)
        assert resp.status_code == 409 and resp.get_json()['locked'] is True
        assert resp.get_json()['error'] == 'Screen L is locked. Unlock it to change it.'
    assert stage in {b['id'] for b in _project(client)['beaches']}
    # the Fiber Plan's Delete location: the barrels go with it, in one request
    _ok(client.delete(f"/api/beaches/{ids['truss']}", json={'unpatch': True}))
    assert ids['truss'] not in {b['id'] for b in _project(client)['beaches']}
    assert _plan(client)['barrels'] == []
    assert [l['cable'] for l in _legs(client, ids['xds'][0])] == [ids['tail']]
    _ok(client.delete(f"/api/beaches/{ids['vw']}"))
    assert _project(client)['processors'][0]['beachId'] is None


# ── a real show ──────────────────────────────────────────────────────────

LOCAL = sorted(glob.glob(os.path.join(ROOT, 'tests', 'fixtures-local', 'live-show-*.json')))


@pytest.mark.skipif(not LOCAL, reason='no private shows here')
@pytest.mark.parametrize('path', LOCAL, ids=[os.path.basename(p) for p in LOCAL])
def test_a_private_show_opens_as_it_was(client, path):
    with open(path, encoding='utf-8') as fh:
        show = json.load(fh)
    _ok(client.put('/api/project', json=show))
    again = _project(client)
    # an older planner's copy under fiberPlan is brought in on open
    # (test_fiber_plan_import.py); the Fiber Plan's own record stays
    assert not catalog.fiber_plan_is_old(again.get('fiberPlan'))
    if not catalog.fiber_plan_is_old(show.get('fiberPlan')):
        assert (again.get('fiberPlan') or {}).get('barrels') == (show.get('fiberPlan') or {}).get('barrels')
    want = [(p.get('id'), p.get('beachId')) for p in show.get('processors') or []]
    assert [(p.get('id'), p.get('beachId')) for p in again.get('processors') or []] == want
    project = copy.deepcopy(again)
    assert catalog.settle_fiber(project) is False
    assert isinstance(_barrels(client), list)


# ── the page's twins ─────────────────────────────────────────────────────

needs_node = pytest.mark.skipif(shutil.which('node') is None, reason='node is not installed')


@needs_node
def test_the_js_and_python_layout_rules_agree(tmp_path):
    rng = random.Random(1219)
    cables, links, roles = [], [], []
    for _ in range(200):
        kind = rng.choice(['tac', 'tac', 'tac', 'mtp', 'opticalcon-duo', 'opticalcon-quad'])
        cable = {'id': 'f', 'kind': kind, 'strands': rng.choice([4, 12, 24])}
        if kind == 'tac':
            conn = rng.choice(['ST', 'LC', 'LC duplex', 'SC duplex', '', ' ST '])
            if conn:
                cable['connector'] = conn
            if rng.random() < 0.5:
                cable['duplex'] = rng.random() < 0.7
        cables.append(cable)
    # shows of a few fibers joined by barrels, and links on them
    shows = []
    for _ in range(40):
        fibers = [{'id': f'c{i}', 'kind': rng.choice(['tac', 'tac', 'mtp', 'opticalcon-quad']),
                   'strands': rng.choice([2, 4, 12, 24]),
                   'connector': rng.choice(['LC duplex', 'ST', ''])} for i in range(4)]
        barrels = []
        for j in range(rng.choice([0, 1, 2, 3, 4])):
            a, b = rng.sample(range(4), 2)
            bar = {'id': f'bar{j + 1}', 'from': f'c{a}', 'to': rng.choice([f'c{b}', f'c{b}', None]),
                   'beachId': rng.choice(['b1', 'b2', None])}
            if rng.random() < 0.7 or bar['to'] is None:
                bar['fromStrands'] = rng.sample(range(1, 13), rng.choice([1, 2, 4]))
            if bar['to'] and rng.random() < 0.3:
                bar['toStart'] = rng.choice([1, 2, 3])
            barrels.append(bar)
        patched = {f'c{rng.randrange(4)}': {'processor': rng.sample(range(1, 9), 3)}}
        show = {'fiberCables': fibers, 'fiberPlan': {'barrels': barrels, 'patched': patched}}
        n = rng.choice([1, 2])
        start = rng.choice([1, 2, 3])
        show_links = [{'cable': f'c{rng.randrange(4)}', 'strands': list(range(start, start + n))}
                      for _ in range(3)]
        shows.append({'show': show, 'links': show_links})
    # 8 fiber MTPs, their strands 1-4 and 9-12, on both sides of a barrel
    for i in range(24):
        near, far = [('mtp', 8), ('mtp', 8), ('tac', 12)][i % 3], [('mtp', 8), ('tac', 8), ('mtp', 8)][i % 3]
        fibers = [{'id': f'c{j}', 'kind': k, 'strands': n} for j, (k, n) in enumerate((near, far))]
        have = [catalog.fiber_cable_positions(c) for c in fibers]
        bar = {'id': 'bar1', 'from': 'c0', 'to': 'c1', 'beachId': 'b1'}
        if i % 2:
            bar['fromStrands'] = rng.sample(have[0], rng.choice([2, 4]))
        if i % 4 > 1:
            bar['toStart'] = have[1][rng.choice([2, 4])]
        shows.append({'show': {'fiberCables': fibers, 'fiberPlan': {'barrels': [bar]}},
                      'links': [{'cable': 'c1', 'strands': have[1][k:k + 2]} for k in (0, 2, 4, 6)]})
    for _ in range(50):
        n = rng.choice([1, 2])
        legs = [{'cable': f'v{i}', 'strands': list(range(1, n + 1)), 'at': f'b{i}'}
                for i in range(rng.choice([0, 0, 1, 2]))]
        links.append(rng.choice([{'cable': 'box', 'strands': list(range(1, n + 1))},
                                 {'copper': 'Cat6A'}, {'type': 'sdi', 'legs': legs}]))
    for flow in list(catalog.FIBER_SIGNAL_FLOWS) + ['nonsense']:
        roles.append([flow, rng.choice([0, 1, 2, 3, 8])])
    pairs = [[rng.choice(cables), rng.choice(cables)] for _ in range(200)]

    def counts(show):
        cab = {c['id']: c for c in show['fiberCables']}
        return [{k: v for k, v in catalog.fiber_barrel_count(b, cab.get(b['from']), cab.get(b['to'])).items()
                 if k != 'join'} for b in show['fiberPlan']['barrels']]

    def totals(show):
        return [{k: r[k] for k in ('at', 'from', 'to', 'qty', 'type', 'per', 'barrels')}
                for r in catalog.fiber_barrel_totals(show)]
    want = {
        'ends': [catalog.fiber_cable_end(c) for c in cables],
        'joins': [catalog.fiber_barrel_join(a, b) for a, b in pairs],
        'legs': [catalog.fiber_link_legs(l) for l in links],
        'plans': [[catalog.fiber_link_legs(l, catalog.FiberLegIndex(s['show'])) for l in s['links']]
                  for s in shows],
        'counts': [counts(s['show']) for s in shows],
        'totals': [totals(s['show']) for s in shows],
        'roles': [catalog.fiber_strand_roles(f, n) for f, n in roles],
    }
    # the cases are worth their name: some runs cross a barrel
    assert any(len(legs) > 1 for plan in want['plans'] for legs in plan)
    script = tmp_path / 'parity.mjs'
    module = pathlib.Path(ROOT, 'src', 'static', 'js', 'fiber-strands.js').resolve().as_uri()
    data = tmp_path / 'cases.json'
    data.write_text(json.dumps({'cables': cables, 'pairs': pairs, 'links': links, 'roles': roles,
                                'shows': shows}), encoding='utf-8')
    script.write_text(f"""
import {{ readFileSync }} from 'node:fs';
import * as m from '{module}';
const c = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const counts = (s) => s.fiberPlan.barrels.map(b => {{
    const cab = new Map(s.fiberCables.map(x => [x.id, x]));
    const {{ join, ...rest }} = m.fiberBarrelCount(b, cab.get(b.from) || null, cab.get(b.to) || null);
    return rest;
}});
console.log(JSON.stringify({{
    ends: c.cables.map(m.fiberCableEnd),
    joins: c.pairs.map(([a, b]) => m.fiberBarrelJoin(a, b)),
    legs: c.links.map(l => m.fiberLinkLegs(l)),
    plans: c.shows.map(s => {{ const ix = m.fiberLegIndex(s.show); return s.links.map(l => m.fiberLinkLegs(l, ix)); }}),
    counts: c.shows.map(s => counts(s.show)),
    totals: c.shows.map(s => m.fiberBarrelTotals(s.show).map(r => ({{ at: r.at, from: r.from, to: r.to, qty: r.qty, type: r.type, per: r.per, barrels: r.barrels }}))),
    roles: c.roles.map(([f, n]) => m.fiberStrandRoles(f, n)),
}}));
""", encoding='utf-8')
    out = subprocess.run([*NODE, str(script), str(data)], capture_output=True, text=True,
                         encoding='utf-8', timeout=120)
    assert out.returncode == 0, out.stderr[-2000:]
    got = json.loads(out.stdout.strip().splitlines()[-1])
    want = json.loads(json.dumps(want))
    for key in want:
        assert got[key] == want[key], key

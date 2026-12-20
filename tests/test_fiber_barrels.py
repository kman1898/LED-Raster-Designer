"""Layout View's model: runs over several cables joined by barrels.

A box's link may reach it over more than one cable: link.via holds the legs
before the box leg, in order from the processor, each with the location of
the barrel after it (processor_catalog's Layout View section). Barrels are
derived per location, never stored. A processor sits at a location
(processor.beachId), and a trunk no run takes yet may say where it is laid.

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


def _two_leg(client):
    """The sheet's case: a processor at Video World, a TAC 12 to HL Truss,
    a barrel there, a TAC 4 on to XD A. Returns the ids."""
    vw, truss = _beach(client, 'Video World'), _beach(client, 'HL Truss')
    pid, xds = _sx40(client, beach=vw)
    trunk = _cable(client, connector='LC duplex', duplex=True, name='VW to Truss')
    tail = _cable(client, strands=4, connector='LC duplex', duplex=True, name='Truss to C')
    _ok(_link(client, pid, xds[0], cable=tail, via=[{'cable': trunk, 'at': truss}]))
    return {'vw': vw, 'truss': truss, 'pid': pid, 'xds': xds, 'trunk': trunk, 'tail': tail}


# ── an old show ──────────────────────────────────────────────────────────

def test_a_show_from_before_saves_byte_for_byte(client):
    """A 1.8 show has no via, no signals and no processor beach: it passes
    the load funnel and the settle untouched, every key as it was."""
    pid, xds = _sx40(client)
    tac = _cable(client)
    _ok(_link(client, pid, xds[0], cable=tac))
    _ok(_link(client, pid, xds[1], cable=tac, strands=[5, 6]))
    old = copy.deepcopy(_project(client))
    assert 'fiberSignals' not in old and 'beachId' not in old['processors'][0]
    project = copy.deepcopy(old)
    assert catalog.settle_fiber(project) is False
    assert json.dumps(project) == json.dumps(old)
    _ok(client.post('/api/project', json=old))
    again = _project(client)
    for key in ('processors', 'fiberCables', 'beaches'):
        assert json.dumps(again.get(key)) == json.dumps(old.get(key)), key
    assert 'fiberSignals' not in again
    _ok(client.put('/api/project', json=old))
    again = _project(client)
    assert json.dumps(again['processors']) == json.dumps(old['processors'])
    assert json.dumps(again['fiberCables']) == json.dumps(old['fiberCables'])
    # and a reader that knows nothing of barrels still finds the box leg
    assert catalog.fiber_link_legs(old['processors'][0]['slots'][0]['card']['cvts'][0]
                                   ['fiberLinks']['p1']) == [{'cable': tac, 'strands': [1, 2]}]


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

def test_a_run_over_a_barrel_is_one_link_with_its_earlier_leg(client):
    ids = _two_leg(client)
    link = _raw_link(client, ids['xds'][0])
    assert link == {'cable': ids['tail'], 'strands': [1, 2],
                    'via': [{'cable': ids['trunk'], 'strands': [1, 2], 'at': ids['truss']}]}
    legs = catalog.fiber_link_legs(link)
    assert [l['cable'] for l in legs] == [ids['trunk'], ids['tail']]
    # the trunk's next link takes the strands after the run's
    _ok(_link(client, ids['pid'], ids['xds'][1], cable=ids['trunk']))
    assert _raw_link(client, ids['xds'][1])['strands'] == [3, 4]
    # nothing can take a strand a leg before the barrel holds
    why = _refused(_link(client, ids['pid'], ids['xds'][2], cable=ids['trunk'], strands=[1, 2]))
    assert 'already used by' in why and 'X1' in why
    assert catalog.fiber_cables_in_use(_project(client)) == {ids['trunk'], ids['tail']}


def test_one_request_makes_the_cable_its_link_and_its_run(client):
    vw, truss = _beach(client, 'Video World'), _beach(client, 'HL Truss')
    pid, xds = _sx40(client, beach=vw)
    trunk = _cable(client, connector='LC duplex', duplex=True)
    st = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 4, 'connector': 'LC duplex',
        'link': {'boxId': xds[0], 'key': 'p1', 'via': [{'cable': trunk, 'at': truss}]}}), 201)
    tail = st['fiberCables'][-1]['id']
    assert _raw_link(client, xds[0])['via'] == [{'cable': trunk, 'strands': [1, 2], 'at': truss}]
    # a leg with no cable gets one made like the new one
    st = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 4, 'connector': 'ST',
        'link': {'boxId': xds[1], 'key': 'p1', 'via': [{'at': truss}]}}), 201)
    made = st['fiberCables'][-2:]
    assert [c['connector'] for c in made] == ['ST', 'ST'] and made[0]['name'] != made[1]['name']
    assert _raw_link(client, xds[1])['via'][0]['cable'] == made[1]['id']
    # a refusal stores no cable at all
    before = _project(client)['fiberCables']
    _refused(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 4,
        'link': {'boxId': xds[2], 'key': 'p1', 'via': [{'at': 'b99'}]}}))
    _refused(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 4,
        'link': {'boxId': xds[2], 'key': 'p1', 'via': [{'cable': trunk, 'at': truss, 'strands': [1, 2]}]}}))
    assert _project(client)['fiberCables'] == before
    assert tail in {c['id'] for c in before}


def test_the_via_refusals_say_why_and_store_nothing(client):
    ids = _two_leg(client)
    snake = _cable(client, 'cat-snake', 4, copper='Cat6A')
    before = copy.deepcopy(_project(client)['processors'])
    pid, box = ids['pid'], ids['xds'][0]
    cases = [
        ({'via': [{'cable': ids['tail'], 'at': ids['truss']}]}, 'twice'),
        ({'via': [{'cable': 'fib999', 'at': ids['truss']}]}, 'not in this project'),
        ({'via': [{'cable': snake, 'at': ids['truss']}]}, 'Cat snake'),
        ({'via': [{'cable': ids['trunk']}]}, 'Pick the location'),
        ({'via': [{'cable': ids['trunk'], 'at': 'b99'}]}, 'not in this show'),
        ({'via': [{'cable': ids['trunk'], 'at': ids['truss'], 'strands': [1]}]}, 'each of its legs takes 2'),
        ({'via': [{'cable': ids['trunk'], 'at': ids['truss'], 'strands': [13, 14]}]}, 'no strand 13'),
        ({'via': 'x'}, 'via must be'),
    ]
    for body, words in cases:
        assert words in _refused(_link(client, pid, box, **body)), body
    assert _project(client)['processors'] == before
    # and the barrels come out with null
    _ok(_link(client, pid, box, via=None))
    assert 'via' not in _raw_link(client, box)


def test_a_box_leg_moved_keeps_its_run_and_copper_drops_it(client):
    ids = _two_leg(client)
    other = _cable(client, strands=4, connector='LC duplex', duplex=True)
    _ok(_link(client, ids['pid'], ids['xds'][0], cable=other))
    link = _raw_link(client, ids['xds'][0])
    assert link['cable'] == other and link['via'][0]['cable'] == ids['trunk']
    # the box leg cannot go onto the cable its run already takes
    assert 'takes each cable once' in _refused(
        _link(client, ids['pid'], ids['xds'][0], cable=ids['trunk']))


# ── barrels ──────────────────────────────────────────────────────────────

def test_the_barrels_are_derived_per_location(client):
    ids = _two_leg(client)
    # every change's reply carries them, and so does the signals' read
    st = _ok(_link(client, ids['pid'], ids['xds'][0], via=[{'cable': ids['trunk'], 'at': ids['truss']}]))
    assert st['fiberBarrels'] == [{'at': ids['truss'], 'name': 'HL Truss', 'barrels': [{
        'n': 'B1', 'type': 'LC duplex', 'hybrid': False, 'per': 'pair',
        'ends': ['LC duplex', 'LC duplex'],
        'from': {'cable': ids['trunk'], 'strands': [1, 2]},
        'to': {'cable': ids['tail'], 'strands': [1, 2]},
        'runs': [{'boxId': ids['xds'][0], 'key': 'p1', 'leg': 0}]}]}]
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
])
def test_a_barrels_type_and_count_come_from_the_two_ends(near, far, want):
    got = catalog.fiber_barrel_join(dict(near, strands=12), dict(far, strands=12))
    assert {k: got[k] for k in want} == want


def test_st_ends_take_a_barrel_a_strand_and_mtp_one_a_cable_pair(client):
    vw, truss = _beach(client, 'Video World'), _beach(client, 'HL Truss')
    pid, xds = _sx40(client, beach=vw)
    st_a, st_b = _cable(client, connector='ST'), _cable(client, connector='ST')
    m1, m2 = _cable(client, 'mtp', 12), _cable(client, 'mtp', 12)
    _ok(_link(client, pid, xds[0], cable=st_b, via=[{'cable': st_a, 'at': truss}]))
    _ok(_link(client, pid, xds[1], cable=m2, via=[{'cable': m1, 'at': truss}]))
    _ok(_link(client, pid, xds[2], cable=m2, via=[{'cable': m1, 'at': truss}]))
    rows = _barrels(client)[0]['barrels']
    assert [(r['n'], r['type'], r['from']['strands']) for r in rows] == [
        ('B1', 'ST', [1]), ('B2', 'ST', [2]), ('B3', 'MTP', [1, 2, 3, 4])]
    assert len(rows[2]['runs']) == 2


# ── TX and RX across a barrel ────────────────────────────────────────────

def test_tx_and_rx_read_the_same_on_every_leg(client):
    """The sheet: OPT 1 on 5 Slate and 6 White of the TAC 12, a barrel at
    HL Truss onto 1 Blue and 2 Orange of a TAC 4. Each TAC flips its pair
    and the barrel joins strand k to strand k, so the first strand is TX at
    the processor, RX into the barrel, TX out of it and RX at the box: the
    box end of a two-leg run reads what a one-leg run's does."""
    ids = _two_leg(client)
    _ok(_link(client, ids['pid'], ids['xds'][0], cable=ids['tail'], strands=[1, 2],
              via=[{'cable': ids['trunk'], 'strands': [5, 6], 'at': ids['truss']}]))
    link = _raw_link(client, ids['xds'][0])
    roles = catalog.fiber_leg_roles(link)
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
    ids = _two_leg(client)
    pid, box = ids['pid'], ids['xds'][0]
    for leg, end in ((None, 'processor'), (None, 'breakout'), (0, 'processor'), (0, 'breakout')):
        body = {'end': end, 'patched': True}
        if leg is not None:
            body['leg'] = leg
        _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/p1/patched', json=body))
    st = _ok(client.put(f"/api/fiber-cables/{ids['trunk']}/strands/1", json={'bad': True}))
    assert st['strand']['leg'] == 0 and st['strand']['to'] == [3, 4]
    assert st['wasPatched'] == {'processor': True, 'breakout': True}
    link = _raw_link(client, box)
    # the duplex plug moved the pair on the trunk; the box leg stayed, checks and all
    assert link['via'] == [{'cable': ids['trunk'], 'strands': [3, 4], 'at': ids['truss']}]
    assert link['strands'] == [1, 2] and link['patched'] == {'processor': True, 'breakout': True}
    # a single plug moves only the bad strand
    _ok(client.put(f"/api/fiber-cables/{ids['tail']}", json={'duplex': False}))
    st = _ok(client.put(f"/api/fiber-cables/{ids['tail']}/strands/2", json={'bad': True}))
    assert st['strand']['leg'] == 1 and _raw_link(client, box)['strands'] == [1, 3]
    assert 'patched' not in _raw_link(client, box)


def test_a_swap_moves_the_leg_on_that_cable(client):
    ids = _two_leg(client)
    _ok(_link(client, ids['pid'], ids['xds'][1], cable=ids['trunk']))
    st = _ok(client.post(f"/api/fiber-cables/{ids['trunk']}/swap", json={'from': [1, 2], 'to': [3, 4]}))
    # a run over a barrel says which leg; a link on one cable reads as it always did
    assert [(m['boxId'], m.get('leg'), m['to']) for m in st['moves']] == [
        (ids['xds'][0], 0, [3, 4]), (ids['xds'][1], None, [1, 2])]
    assert _raw_link(client, ids['xds'][0])['via'][0]['strands'] == [3, 4]
    assert _raw_link(client, ids['xds'][0])['strands'] == [1, 2]
    assert 'swapped strands' in st['note']


def test_bidi_refits_every_leg(client):
    truss = _beach(client, 'HL Truss')
    st = _ok(client.post('/api/processors', json={'deviceId': 'novastar-h9'}), 201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/0', json={'deviceId': 'novastar-card-h-4xfiber'}))
    cid = st['processors'][-1]['slots'][0]['card']['id']
    st = _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                         json={'deviceId': 'novastar-cvt10', 'pair': False}), 201)
    box = st['processors'][-1]['slots'][0]['card']['cvts'][0]['id']
    trunk, tail = _cable(client), _cable(client, strands=4)
    _ok(_link(client, pid, box, cable=tail, via=[{'cable': trunk, 'at': truss}]))
    _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber', json={'bidi': True}))
    assert _raw_link(client, box) == {'cable': tail, 'strands': [1],
                                      'via': [{'cable': trunk, 'strands': [1], 'at': truss}]}
    _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber', json={'bidi': False}))
    assert _raw_link(client, box) == {'cable': tail, 'strands': [1, 2],
                                      'via': [{'cable': trunk, 'strands': [1, 2], 'at': truss}]}


# ── cutting a cable with a barrel ────────────────────────────────────────

def test_a_barrel_cuts_every_run_on_a_cable_in_one_request(client):
    vw, truss = _beach(client, 'Video World'), _beach(client, 'HL Truss')
    pid, xds = _sx40(client, beach=vw)
    tac = _cable(client, connector='LC duplex', duplex=True, name='TAC A')
    _ok(_link(client, pid, xds[0], cable=tac))
    _ok(_link(client, pid, xds[1], cable=tac, strands=[5, 6]))
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/fiber-links/p1',
                   json={'extension': {'kind': 'patch', 'ft': 50}}))
    for end in ('processor', 'breakout'):
        _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/fiber-links/p1/patched',
                       json={'end': end, 'patched': True}))
    st = _ok(client.post(f'/api/fiber-cables/{tac}/barrel',
                         json={'at': truss, 'cable': {'ft': 150}}), 201)
    new = st['cable']
    made = next(c for c in st['fiberCables'] if c['id'] == new)
    assert made['strands'] == 12 and made.get('connector') == 'LC duplex' and made['ft'] == 150
    assert 'HL Truss' in st['note']
    a, b = _raw_link(client, xds[0]), _raw_link(client, xds[1])
    assert a['cable'] == new and a['strands'] == [1, 2] and a['extension']['ft'] == 50
    assert a['patched'] == {'processor': False, 'breakout': True}
    assert a['via'] == [{'cable': tac, 'strands': [1, 2], 'at': truss,
                         'patched': {'processor': True, 'breakout': False}}]
    assert b == {'cable': new, 'strands': [5, 6], 'via': [{'cable': tac, 'strands': [5, 6], 'at': truss}]}
    # a smaller cable past the barrel takes its next free strands
    _ok(client.post(f'/api/fiber-cables/{new}/barrel', json={'at': _beach(client, 'Screen'),
                                                            'cable': {'kind': 'tac', 'strands': 4}}), 201)
    assert [l['strands'] for l in catalog.fiber_link_legs(_raw_link(client, xds[1]))] == [[5, 6], [5, 6], [3, 4]]


def test_the_barrel_refusals_say_why(client):
    vw, truss = _beach(client, 'Video World'), _beach(client, 'HL Truss')
    pid, xds = _sx40(client, beach=vw)
    tac = _cable(client, name='TAC A')
    snake = _cable(client, 'cat-snake', 4, copper='Cat6A')
    _ok(_link(client, pid, xds[0], cable=tac))
    assert 'already starts on TAC A at Video World' in _refused(
        client.post(f'/api/fiber-cables/{tac}/barrel', json={'at': vw}))
    assert 'not in this show' in _refused(client.post(f'/api/fiber-cables/{tac}/barrel', json={'at': 'b99'}))
    assert 'Pick the location' in _refused(client.post(f'/api/fiber-cables/{tac}/barrel', json={}))
    assert 'Cat snake' in _refused(client.post(f'/api/fiber-cables/{snake}/barrel', json={'at': truss}))
    _ok(_link(client, pid, xds[1], cable=tac))
    _ok(_link(client, pid, xds[2], cable=tac))
    before = _project(client)
    assert 'room' in _refused(client.post(f'/api/fiber-cables/{tac}/barrel', json={
        'at': truss, 'cable': {'kind': 'tac', 'strands': 4}}))
    assert _project(client)['fiberCables'] == before['fiberCables']
    assert _project(client)['processors'] == before['processors']
    assert _refused(client.post('/api/fiber-cables/fib999/barrel', json={'at': truss}), 404)


# ── unused trunks ────────────────────────────────────────────────────────

def test_an_unused_trunk_keeps_its_places_until_a_run_takes_it(client):
    vw, truss, foh = _beach(client, 'Video World'), _beach(client, 'HL Truss'), _beach(client, 'FOH')
    pid, xds = _sx40(client, beach=vw)
    st = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 24, 'fromBeachId': vw, 'toBeachId': foh}), 201)
    trunk = st['fiberCables'][-1]
    assert (trunk['fromBeachId'], trunk['toBeachId']) == (vw, foh)
    assert _refused(client.post('/api/fiber-cables', json={'kind': 'tac', 'strands': 4,
                                                           'fromBeachId': 'b99'})) == 'Unknown beach'
    # cut in the middle: each half keeps its own end
    st = _ok(client.post(f"/api/fiber-cables/{trunk['id']}/barrel", json={'at': truss}), 201)
    halves = {c['id']: c for c in st['fiberCables']}
    assert (halves[trunk['id']]['fromBeachId'], halves[trunk['id']]['toBeachId']) == (vw, truss)
    assert (halves[st['cable']]['fromBeachId'], halves[st['cable']]['toBeachId']) == (truss, foh)
    # a run takes it: its runs say where it goes now
    _ok(_link(client, pid, xds[0], cable=trunk['id']))
    placed = next(c for c in _state(client)['fiberCables'] if c['id'] == trunk['id'])
    assert 'fromBeachId' not in placed and 'toBeachId' not in placed
    assert 'in use' in _refused(client.put(f"/api/fiber-cables/{trunk['id']}", json={'toBeachId': foh}))
    # the last run lets go of it: with no places it goes, the way it always did
    _ok(_link(client, pid, xds[0], cable=None))
    assert trunk['id'] not in {c['id'] for c in _state(client)['fiberCables']}
    # one with places stays
    other = st['cable']
    _ok(client.put(f'/api/fiber-cables/{other}', json={'toBeachId': vw}))
    assert next(c for c in _state(client)['fiberCables'] if c['id'] == other)['toBeachId'] == vw


def test_settle_drops_a_run_that_no_longer_holds(client):
    ids = _two_leg(client)
    project = _project(client)
    link = project['processors'][0]['slots'][0]['card']['cvts'][0]['fiberLinks']['p1']
    for broken in ([{'cable': ids['trunk'], 'strands': [1], 'at': ids['truss']}],
                   [{'cable': ids['trunk'], 'strands': [1, 2], 'at': 'b99'}],
                   [{'cable': ids['tail'], 'strands': [3, 4], 'at': ids['truss']}],
                   [{'cable': 'fib999', 'strands': [1, 2], 'at': ids['truss']}],
                   'nonsense'):
        bad = copy.deepcopy(project)
        bad['processors'][0]['slots'][0]['card']['cvts'][0]['fiberLinks']['p1'] = dict(link, via=broken)
        assert catalog.settle_fiber(bad) is True
        kept = bad['processors'][0]['slots'][0]['card']['cvts'][0]['fiberLinks']['p1']
        assert kept == {'cable': ids['tail'], 'strands': [1, 2]}, broken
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
    resp = client.delete(f'/api/beaches/{stage}')
    assert resp.status_code == 409 and resp.get_json()['locked'] is True
    assert resp.get_json()['error'] == 'Screen L is locked. Unlock it to change it.'
    assert stage in {b['id'] for b in _project(client)['beaches']}
    # with the barrel taken out, the location goes and the processor's is cleared
    _ok(_link(client, ids['pid'], ids['xds'][0], via=None))
    _ok(client.delete(f"/api/beaches/{ids['truss']}"))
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
    # a plan saved under fiberPlan is brought in on open and the key goes
    # (test_fiber_plan_import.py)
    assert 'fiberPlan' not in again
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
    for _ in range(50):
        n = rng.choice([1, 2])
        via = [{'cable': f'v{i}', 'strands': list(range(1, n + 1)), 'at': f'b{i}'}
               for i in range(rng.choice([0, 0, 1, 2]))]
        link = {'cable': 'box', 'strands': list(range(1, n + 1))}
        if via:
            link['via'] = via
        links.append(rng.choice([link, {'copper': 'Cat6A'}, {'type': 'sdi', 'legs': via}]))
    for flow in list(catalog.FIBER_SIGNAL_FLOWS) + ['nonsense']:
        roles.append([flow, rng.choice([0, 1, 2, 3, 8])])
    pairs = [[rng.choice(cables), rng.choice(cables)] for _ in range(200)]
    want = {
        'ends': [catalog.fiber_cable_end(c) for c in cables],
        'joins': [catalog.fiber_barrel_join(a, b) for a, b in pairs],
        'legs': [catalog.fiber_link_legs(l) for l in links],
        'roles': [catalog.fiber_strand_roles(f, n) for f, n in roles],
    }
    script = tmp_path / 'parity.mjs'
    module = pathlib.Path(ROOT, 'src', 'static', 'js', 'fiber-strands.js').resolve().as_uri()
    data = tmp_path / 'cases.json'
    data.write_text(json.dumps({'cables': cables, 'pairs': pairs, 'links': links, 'roles': roles}),
                    encoding='utf-8')
    script.write_text(f"""
import {{ readFileSync }} from 'node:fs';
import * as m from '{module}';
const c = JSON.parse(readFileSync(process.argv[2], 'utf8'));
console.log(JSON.stringify({{
    ends: c.cables.map(m.fiberCableEnd),
    joins: c.pairs.map(([a, b]) => m.fiberBarrelJoin(a, b)),
    legs: c.links.map(m.fiberLinkLegs),
    roles: c.roles.map(([f, n]) => m.fiberStrandRoles(f, n)),
}}));
""", encoding='utf-8')
    out = subprocess.run(['node', str(script), str(data)], capture_output=True, text=True,
                         encoding='utf-8', timeout=120)
    assert out.returncode == 0, out.stderr[-2000:]
    got = json.loads(out.stdout.strip().splitlines()[-1])
    assert got == json.loads(json.dumps(want))

"""Layout View's signals: a video input, a network line, an intercom... on
the show's fiber.

project.fiberSignals = [{id, name, type, count?, from: {place, device?,
port?}, to: {...}, legs: [{cable, strands, at?}], patched?}]: a type (its
strands and how they run), two places (a location, or screen:<layerId>),
and the legs it rides, each but the last with the location of its barrel.
Signals ride free strands: the one strand-taken map holds box links and
signals both, so nothing double-books a strand. The rules are
processor_catalog's Layout View section.
"""

import copy
import os
import sys

HERE = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

import processor_catalog as catalog  # noqa: E402


def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def _refused(resp, code=400):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()['error']


def _beach(client, name):
    return _ok(client.post('/api/beaches', json={'name': name}), 201)['beach']['id']


def _cable(client, strands=12, kind='tac', **kw):
    body = dict(kind=kind, **kw)
    if kind in ('tac', 'mtp', 'cat-snake'):
        body['strands'] = strands
    return _ok(client.post('/api/fiber-cables', json=body), 201)['fiberCables'][-1]['id']


def _sx40(client):
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40'}), 201)
    sx = st['processors'][-1]
    return sx['id'], [b['id'] for b in sx['slots'][0]['card']['cvts']]


def _signals(client):
    return client.get('/api/fiber-signals').get_json()['signals']


def _signal(client, sid):
    return next(s for s in _signals(client) if s['id'] == sid)


def _made(client, **body):
    st = _ok(client.post('/api/fiber-signals', json=body), 201)
    return st['signals']


def _places(client):
    return _beach(client, 'Video World'), _beach(client, 'FOH'), _beach(client, 'HL Truss')


# ── what a signal can be ─────────────────────────────────────────────────

def test_the_types_and_flows():
    names = [t['name'] for t in catalog.FIBER_SIGNAL_TYPES]
    assert names == ['SDI', '12G-SDI', '3G-SDI', 'SDI transceiver', 'SFP', 'BiDi SFP', 'QSFP',
                     'Network', 'Dante', 'MADI', 'Analog audio', 'Intercom', 'Camera / CCU',
                     'LED Duplex', 'LED BiDi', 'opticalCON DUO', 'opticalCON QUAD', 'KVM',
                     'Tally / GPIO', 'Other']
    assert set(catalog.FIBER_SIGNAL_FLOWS) == {'duplex', 'one-way', 'bidi', 'straight'}
    assert all(t['flow'] in catalog.FIBER_SIGNAL_FLOWS for t in catalog.FIBER_SIGNAL_TYPES)
    by = {t['id']: t for t in catalog.FIBER_SIGNAL_TYPES}
    assert (by['sdi']['strands'], by['sdi']['flow']) == (1, 'one-way')
    assert (by['qsfp']['strands'], by['camera']['flow']) == (8, 'straight')
    assert catalog.fiber_signal_type('nonsense')['id'] == 'other'
    for text in names + list(catalog.FIBER_SIGNAL_FLOWS.values()):
        assert '\u2014' not in text and '\u2013' not in text


def test_the_list_is_served(client):
    got = client.get('/api/fiber-signals').get_json()
    assert got['signals'] == [] and got['barrels'] == []
    assert [t['id'] for t in got['types']][:2] == ['sdi', 'sdi-12g']
    assert got['flows']['bidi'].startswith('BiDi')


# ── adding one ───────────────────────────────────────────────────────────

def test_a_signal_rides_free_strands_beside_the_box_links(client):
    vw, foh, _truss = _places(client)
    pid, xds = _sx40(client)
    tac = _cable(client, name='TAC A')
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/fiber-links/p1', json={'cable': tac}))
    ids = _made(client, type='network', name='Comms',
                **{'from': {'place': vw, 'device': ' Switch 1 ', 'port': '24'},
                   'to': {'place': foh}}, legs=[{'cable': tac}])
    sig = _signal(client, ids[0])
    assert sig == {'id': ids[0], 'name': 'Comms', 'type': 'network',
                   'from': {'place': vw, 'device': 'Switch 1', 'port': '24'},
                   'to': {'place': foh}, 'legs': [{'cable': tac, 'strands': [3, 4]}]}
    assert ids[0].startswith('sig')
    # a box link can no more take a signal's strands than another link's
    why = _refused(client.put(f'/api/processors/{pid}/cvts/{xds[1]}/fiber-links/p1',
                              json={'cable': tac, 'strands': [3, 4]}))
    assert 'already used by Comms' in why
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[1]}/fiber-links/p1', json={'cable': tac}))
    st = client.get('/api/project').get_json()
    box = st['processors'][0]['slots'][0]['card']['cvts'][1]
    assert box['fiberLinks']['p1']['strands'] == [5, 6]
    taken = catalog.fiber_strands_taken(catalog.fiber_box_index(st['processors']),
                                        signals=st['fiberSignals'])
    assert taken[(tac, 3)] == (ids[0], None, 0)
    # and the next signal goes on past them both
    again = _made(client, type='sdi', **{'from': {'place': vw}, 'to': {'place': foh}},
                  legs=[{'cable': tac}])
    assert _signal(client, again[0])['legs'][0]['strands'] == [7]


def test_a_run_over_a_barrel_and_whole_pairs_for_eight(client):
    vw, foh, truss = _places(client)
    trunk = _cable(client, 24, connector='LC duplex', duplex=True)
    tail = _cable(client, 12, connector='LC duplex', duplex=True)
    ids = _made(client, type='qsfp', **{'from': {'place': vw}, 'to': {'place': foh}},
                legs=[{'cable': trunk, 'at': truss}, {'cable': tail}])
    legs = _signal(client, ids[0])['legs']
    assert legs == [{'cable': trunk, 'strands': [1, 2, 3, 4, 5, 6, 7, 8], 'at': truss},
                    {'cable': tail, 'strands': [1, 2, 3, 4, 5, 6, 7, 8]}]
    # the barrels listed are the Fiber Plan's records only (the one barrel
    # record, LED fiber for 1.8): a signal's join is on its legs
    assert client.get('/api/fiber-signals').get_json()['barrels'] == []
    assert catalog.fiber_barrels_at(client.get('/api/project').get_json(), truss) == 1
    roles = catalog.fiber_leg_roles(_signal(client, ids[0]))
    assert [r['near'] for r in roles[1]['strands'][:2]] == ['TX', 'RX']


def test_copies_are_one_request_each_on_strands_of_its_own(client):
    vw, foh, _ = _places(client)
    tac = _cable(client, 12)
    ids = _made(client, type='sdi', name='Cam 1', copies=3,
                **{'from': {'place': vw}, 'to': {'place': foh}}, legs=[{'cable': tac}])
    sigs = [_signal(client, i) for i in ids]
    assert [s['name'] for s in sigs] == ['Cam 1', 'Cam 2', 'Cam 3']
    assert [s['legs'][0]['strands'] for s in sigs] == [[1], [2], [3]]
    ids = _made(client, type='sdi', name='Program', copies=2,
                **{'from': {'place': vw}, 'to': {'place': foh}})
    assert [_signal(client, i)['name'] for i in ids] == ['Program 1', 'Program 2']
    assert _signal(client, ids[0])['legs'] == []


def test_the_refusals_say_why_and_store_nothing(client):
    vw, foh, truss = _places(client)
    tac, small = _cable(client, 12, name='TAC A'), _cable(client, 1, name='One')
    snake = _cable(client, 4, 'cat-snake', copper='Cat6A')
    lid = client.post('/api/layer/add', json={'name': 'L', 'columns': 2, 'rows': 2,
                                              'cabinet_width': 100, 'cabinet_height': 100}).get_json()['id']
    ends = {'from': {'place': vw}, 'to': {'place': foh}}
    cases = [
        (dict(ends, type='hdmi'), 'type must be one of'),
        (dict(type='sdi', to={'place': foh}), 'from must be'),
        (dict(type='sdi', **{'from': {'place': 'b99'}, 'to': {'place': foh}}), 'Pick where the signal starts'),
        (dict(type='sdi', **{'from': {'place': vw}, 'to': {'place': 'screen:999'}}), 'Pick where the signal ends'),
        (dict(type='sdi', **{'from': {'place': vw}, 'to': {'place': vw}}), 'two different places'),
        (dict(ends, type='sdi', legs=[{'cable': tac}, {'cable': tac}]), 'Pick the location'),
        (dict(ends, type='sdi', legs=[{'cable': tac, 'at': truss}, {'cable': tac}]), 'twice'),
        (dict(ends, type='sdi', legs=[{'cable': snake}]), 'Cat snake'),
        (dict(ends, type='network', legs=[{'cable': small}]), 'has 1 free strand'),
        (dict(ends, type='network', legs=[{'cable': tac, 'strands': [1]}]), 'each of its legs takes 2'),
        (dict(ends, type='sdi', copies=2, legs=[{'cable': tac, 'strands': [1]}]), 'strands of its own'),
        (dict(ends, type='sdi', copies=0), 'copies must be'),
        (dict(ends, type='sdi', count=0), 'count must be'),
        (dict(ends, type='sdi', name=5), 'name must be text'),
    ]
    before = copy.deepcopy(client.get('/api/project').get_json())
    for body, words in cases:
        assert words in _refused(client.post('/api/fiber-signals', json=body)), body
    after = client.get('/api/project').get_json()
    assert 'fiberSignals' not in after and after['fiberCables'] == before['fiberCables']
    # a screen is a place
    ids = _made(client, type='sdi', **{'from': {'place': vw}, 'to': {'place': f'screen:{lid}'}})
    assert _signal(client, ids[0])['to'] == {'place': f'screen:{lid}'}


# ── changing one ─────────────────────────────────────────────────────────

def test_a_new_type_repicks_its_strands_and_checks_follow_the_ends(client):
    vw, foh, truss = _places(client)
    trunk, tail = _cable(client, 12, name='Trunk'), _cable(client, 4, name='Tail')
    sid = _made(client, type='sdi', **{'from': {'place': vw}, 'to': {'place': foh}},
                legs=[{'cable': trunk, 'at': truss}, {'cable': tail}])[0]
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'patched': {'from': True, 'to': True}}))
    assert _signal(client, sid)['patched'] == {'from': True, 'to': True}
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'type': 'network', 'name': 'Net'}))
    sig = _signal(client, sid)
    assert [l['strands'] for l in sig['legs']] == [[1, 2], [1, 2]] and sig['name'] == 'Net'
    assert 'patched' not in sig
    # moving the last leg clears only the end it plugs in at
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'patched': {'from': True, 'to': True}}))
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'legs': [
        {'cable': trunk, 'strands': [1, 2], 'at': truss}, {'cable': tail, 'strands': [3, 4]}]}))
    assert _signal(client, sid)['patched'] == {'from': True, 'to': False}
    # a count of its own, and back to the type's
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'type': 'other', 'count': 4}))
    sig = _signal(client, sid)
    assert sig['count'] == 4 and len(sig['legs'][0]['strands']) == 4
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'count': None}))
    assert 'count' not in _signal(client, sid)
    assert _refused(client.put('/api/fiber-signals/sig999', json={}), 404)
    assert 'no fiber yet' in _refused(client.put(
        f"/api/fiber-signals/{_made(client, type='sdi', **{'from': {'place': vw}, 'to': {'place': foh}})[0]}",
        json={'patched': {'from': True}}))


def test_a_bad_strand_and_a_swap_move_a_signals_leg(client):
    vw, foh, truss = _places(client)
    trunk = _cable(client, 12, name='Trunk')
    tail = _cable(client, 4, name='Tail')
    sid = _made(client, type='network', name='Net', **{'from': {'place': vw}, 'to': {'place': foh}},
                legs=[{'cable': trunk, 'at': truss}, {'cable': tail}])[0]
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'patched': {'from': True, 'to': True}}))
    st = _ok(client.put(f'/api/fiber-cables/{trunk}/strands/2', json={'bad': True}))
    assert st['strand']['signalId'] == sid and st['strand']['leg'] == 0
    assert st['wasPatched'] == {'from': True, 'to': True}
    assert 'Net moved to' in st['note']
    sig = _signal(client, sid)
    # single plugs: only the bad strand moved; only the from end needs patching
    assert sig['legs'][0]['strands'] == [1, 3] and sig['legs'][1]['strands'] == [1, 2]
    assert sig['patched'] == {'from': False, 'to': True}
    st = _ok(client.post(f'/api/fiber-cables/{tail}/swap', json={'from': [1, 2], 'to': [3, 4]}))
    assert st['moves'] == [{'signalId': sid, 'leg': 1, 'from': [1, 2], 'to': [3, 4]}]
    assert _signal(client, sid)['legs'][1]['strands'] == [3, 4]
    assert 'patched' not in _signal(client, sid)


def test_deleting_one_lets_go_of_a_cable_only_it_rode(client):
    """The last run off a cable takes it, as the last link off a TAC
    always has; a trunk laid between two locations and never ridden
    stays."""
    vw, foh, _ = _places(client)
    tac, shared = _cable(client, 12), _cable(client, 12)
    laid = _ok(client.post('/api/fiber-cables', json={'kind': 'tac', 'strands': 12,
                                                      'fromBeachId': vw, 'toBeachId': foh}),
               201)['fiberCables'][-1]['id']
    ends = {'from': {'place': vw}, 'to': {'place': foh}}
    a = _made(client, type='sdi', **ends, legs=[{'cable': tac}])[0]
    b = _made(client, type='sdi', **ends, legs=[{'cable': shared}])[0]
    _made(client, type='sdi', **ends, legs=[{'cable': shared}])
    _ok(client.delete(f'/api/fiber-signals/{a}'))
    _ok(client.delete(f'/api/fiber-signals/{b}'))
    cables = {c['id'] for c in client.get('/api/processors').get_json()['fiberCables']}
    assert tac not in cables and laid in cables and shared in cables
    assert _refused(client.delete(f'/api/fiber-signals/{a}'), 404)


# ── the show around it ───────────────────────────────────────────────────

def test_undo_puts_the_signals_back_and_ids_are_never_reused(client):
    vw, foh, _ = _places(client)
    tac = _cable(client, 12)
    sid = _made(client, type='sdi', **{'from': {'place': vw}, 'to': {'place': foh}}, legs=[{'cable': tac}])[0]
    before = copy.deepcopy(client.get('/api/project').get_json())
    st = _ok(client.delete(f'/api/fiber-signals/{sid}'))
    # the page's copy: the signals the reply carried, folded onto the project
    assert st['fiberSignals'] == []
    _ok(client.put('/api/project', json=before))
    assert _signal(client, sid)['legs'] == [{'cable': tac, 'strands': [1]}]
    project = client.get('/api/project').get_json()
    project.pop('next_processor_seq', None)
    _ok(client.put('/api/project', json=project))
    new = _made(client, type='sdi', **{'from': {'place': vw}, 'to': {'place': foh}})[0]
    assert new != sid and int(new[3:]) > int(sid[3:])


def test_a_hand_edited_signal_is_held_to_the_rules(client):
    vw, foh, truss = _places(client)
    tac = _cable(client, 4)
    _made(client, type='sdi', **{'from': {'place': vw}, 'to': {'place': foh}}, legs=[{'cable': tac}])
    project = client.get('/api/project').get_json()
    project['fiberSignals'] += [
        {'id': 'sig50', 'type': 'sdi', 'from': {'place': vw}, 'to': {'place': 'b99'},
         'legs': [{'cable': tac, 'strands': [1]}], 'patched': {'from': True}},
        {'id': 'sig51', 'type': 'mystery', 'count': 1, 'name': 'X', 'from': {'place': vw}, 'to': {'place': foh},
         'legs': [{'cable': tac, 'strands': [2], 'at': truss}]},
        {'id': 'sig51', 'type': 'sdi'},
        'junk',
    ]
    _ok(client.put('/api/project', json=project))
    sigs = client.get('/api/project').get_json()['fiberSignals']
    assert [s['id'] for s in sigs] == [sigs[0]['id'], 'sig50', 'sig51']
    # strand 1 is the first signal's: the second loses its legs and its checks
    assert sigs[1]['legs'] == [] and 'patched' not in sigs[1] and sigs[1]['to']['place'] is None
    assert sigs[2]['type'] == 'other' and sigs[2]['count'] == 1
    assert sigs[2]['legs'] == [{'cable': tac, 'strands': [2]}]
    stored = copy.deepcopy(client.get('/api/project').get_json())
    assert catalog.settle_fiber(stored) is False


def test_a_deleted_location_clears_signal_ends_but_never_a_barrel(client):
    vw, foh, truss = _places(client)
    trunk, tail = _cable(client, 12), _cable(client, 4)
    sid = _made(client, type='sdi', **{'from': {'place': vw}, 'to': {'place': foh}},
                legs=[{'cable': trunk, 'at': truss}, {'cable': tail}])[0]
    assert 'barrel' in _refused(client.delete(f'/api/beaches/{truss}'))
    _ok(client.delete(f'/api/beaches/{foh}'))
    sig = _signal(client, sid)
    assert sig['to'] == {'place': None} and len(sig['legs']) == 2

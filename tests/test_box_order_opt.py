"""A box's place in its card's list decides its OPT, after a model change.

The owner (2026-12-23), after two CVT4K-S on an H_4xfiber were made
CVT10-S and a third CVT10-S landed between them on OPT 2: "They should go
in the place they are. cvt 10 in position 2 would be opt 2 by default in
this example."

So (src/model_swap.py _Layout, _move_along): behind a box that takes fewer
OPTs the boxes after it close up, for one that takes more they make room
where there is some, and a box that moves takes everything on it along.
Held where they are: a box put straight on a copy OPT and a gap a box
delete left. Backup boxes follow their primaries, a primary waits for its
mirror box, and a box a locked screen is on never moves.
"""

import copy
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import app as app_module  # noqa: E402
import port_assignment as assignment  # noqa: E402

CVT4K = 'novastar-cvt4k-s'
CVT10 = 'novastar-cvt10'
UHD_JR_CONVERTER = 'novastar-novapro-uhd-jr-converter'   # takes 2 OPTs
VX2000_CONVERTER = 'novastar-vx2000-pro-converter'       # takes 2 OPTs
H4 = 'novastar-card-h-4xfiber'
H4E = 'novastar-card-h-4xfiber-enhanced'
MX40 = 'novastar-mx40-pro'
RS12, GSM = 'megapixel-rs12', 'megapixel-gsm4210p'


# ── helpers ──────────────────────────────────────────────────────────────

def _ok(resp):
    assert resp.status_code < 300, resp.get_data(as_text=True)[:600]
    return resp.get_json()


def _project():
    return app_module.current_project


def _h9(client, *cards):
    """An H9 with `cards` (device, mode): (processor id, [card ids])."""
    st = _ok(client.post('/api/processors', json={'deviceId': 'novastar-h9'}))
    pid, cids = st['processors'][-1]['id'], []
    for slot, (device, mode) in enumerate(cards):
        st = _ok(client.put(f'/api/processors/{pid}/slots/{slot}',
                            json={'deviceId': device}))
        cids.append(st['processors'][-1]['slots'][slot]['card']['id'])
        _ok(client.put(f'/api/processors/{pid}/cards/{cids[-1]}',
                       json={'mode': mode}))
    return pid, cids


def _unit(client, device, mode=None):
    st = _ok(client.post('/api/processors', json={'deviceId': device}))
    pid = st['processors'][-1]['id']
    cid = st['processors'][-1]['slots'][0]['card']['id']
    if mode:
        _ok(client.put(f'/api/processors/{pid}/cards/{cid}',
                       json={'mode': mode}))
    return pid, cid


def _add(client, pid, cid, name, device, **body):
    st = _ok(client.post(
        f'/api/processors/{pid}/cards/{cid}/cvts',
        json=dict({'deviceId': device, 'name': name, 'pair': False}, **body)))
    return _raw(st, cid)['cvts'][-1]['id']


def _raw(state, cid):
    return next(s['card'] for p in state['processors'] for s in p['slots']
                if (s.get('card') or {}).get('id') == cid)


def _card(client, cid):
    return next(s['card'] for p in
                client.get('/api/processors').get_json()['resolved']
                for s in p['slots'] if (s.get('card') or {}).get('id') == cid)


def _at(client, cid):
    """{box name: the OPTs it is on, as the tray says them}."""
    return {b['name']: b['trunkTitle'] for b in _card(client, cid)['cvts']}


def _swap(client, pid, box, device):
    return client.put(f'/api/processors/{pid}/cvts/{box}/model',
                      json={'deviceId': device})


def _model(client, pid, box, device):
    models = _ok(client.get(
        f'/api/processors/{pid}/cvts/{box}/model'))['models']
    return next(m for m in models if m['id'] == device)


def _screen(client, name):
    return str(_ok(client.post('/api/layer/add', json={
        'name': name, 'columns': 8, 'rows': 2, 'cabinet_width': 128,
        'cabinet_height': 128}))['id'])


def _layer(lid):
    return next(l for l in _project()['layers'] if str(l['id']) == lid)


def _place(client, lid, name, cid, first, last):
    _ok(client.post('/api/port-assignments/place-overflow', json={
        'layerId': lid, 'cardId': cid, 'firstPort': first, 'lastPort': last,
        'screens': [{'layerId': lid, 'name': name,
                     'ports': last - first + 1}]}))


def _ports(lid):
    return sorted(p['port'] for p in
                  _project()[assignment.STATE_KEY]['pins']
                  if p['layerId'] == lid)


def _faces(client, cid, lid):
    """The screen's sockets as a person reads them: (box, its own port)."""
    card = _card(client, cid)
    ports = {p['number']: p for p in card['ports']}
    names = {b['id']: b['name'] for b in card['cvts']}
    return [(names[ports[n]['cvtId']], ports[n]['localNumber'])
            for n in _ports(lid)]


# ── the owner's own sequence ─────────────────────────────────────────────

@pytest.mark.parametrize('which', [0, 1], ids=['primary-card', 'backup-card'])
def test_two_cvt4ks_made_cvt10s_and_a_third_go_1_2_3(client, which):
    pid, cids = _h9(client, (H4, 'independent'), (H4, 'independent'))
    for name, cid in zip('PB', cids):
        for n in (1, 2):
            _add(client, pid, cid, f'{name}{n}', CVT4K)
    _ok(client.put(f'/api/processors/{pid}/cards/{cids[0]}',
                   json={'backupCardId': cids[1]}))
    cid, letter, other = cids[which], 'PB'[which], cids[1 - which]
    one, two = (b['id'] for b in _card(client, cid)['cvts'])
    first, second, third = (f'{letter}{n}' for n in (1, 2, 3))
    assert _at(client, cid) == {first: 'OPT 1-2', second: 'OPT 3-4'}
    beside = _at(client, other)

    body = _ok(_swap(client, pid, one, CVT10))
    # what adding a CVT10-S and then a CVT4K-S gives
    assert _at(client, cid) == {first: 'OPT 1', second: 'OPT 2-3'}
    assert body['note'] == (f'Swapped {first} to CVT10-S. {second} moved to '
                            f'OPT 2-3.')
    body = _ok(_swap(client, pid, two, CVT10))
    assert _at(client, cid) == {first: 'OPT 1', second: 'OPT 2'}
    assert body['note'] == f'Swapped {second} to CVT10-S.'
    _add(client, pid, cid, third, CVT10)
    assert _at(client, cid) == {first: 'OPT 1', second: 'OPT 2',
                                third: 'OPT 3'}
    assert _at(client, other) == beside
    # nothing holds a trunk: the next change goes by the list too
    assert all('trunk' not in b for b in _raw(_project(), cid)['cvts'])


@pytest.mark.parametrize('boxes,n', [
    ((CVT4K, CVT4K), 0), ((CVT4K, CVT10, CVT10), 0), ((CVT10, CVT4K, CVT10), 1),
    ((CVT10, CVT10, CVT4K), 2)], ids=['4k-4k', '4k-10-10', '10-4k-10',
                                      '10-10-4k'])
def test_a_swap_reads_as_the_same_boxes_added_in_that_order(client, boxes, n):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    ids = [_add(client, pid, cid, f'X{i}', b) for i, b in enumerate(boxes)]
    _ok(_swap(client, pid, ids[n], CVT10))
    fresh, (did,) = _h9(client, (H4, 'independent'))
    for i, b in enumerate(boxes):
        _add(client, fresh, did, f'X{i}', CVT10 if i == n else b)
    assert _at(client, cid) == _at(client, did)
    assert [p['number'] for p in _card(client, cid)['ports']] \
        == [p['number'] for p in _card(client, did)['ports']]


# ── everything on the box goes along ─────────────────────────────────────

def _full_rig(client):
    """P1 and P2 (CVT4K-S) with a screen on each, and on P2 one of
    everything that is stored under a card-wide port number or an output."""
    pid, (cid, other) = _h9(client, (H4, 'independent'), (H4, 'independent'))
    p1 = _add(client, pid, cid, 'P1', CVT4K)
    p2 = _add(client, pid, cid, 'P2', CVT4K)
    _add(client, pid, other, 'Q1', CVT4K)
    left, right = _screen(client, 'LEFT'), _screen(client, 'RIGHT')
    _place(client, left, 'LEFT', cid, 7, 10)       # P1's 7 to 10
    _place(client, right, 'RIGHT', cid, 17, 20)    # P2's 1 to 4
    _ok(client.put(f'/api/processors/{pid}/cvts/{p2}', json={
        'portCables': {'17': {'ft': 50}, '25': {'ft': 75}}}))
    _ok(client.post('/api/snakes', json={'name': 'RED', 'ft': 100, 'members': [
        {'kind': 'cvt', 'id': p2, 'socket': n} for n in (17, 18, 19)]}))
    port = f'/api/processors/{pid}/cards/{cid}/ports'
    _ok(client.put(f'{port}/9', json={'name': 'ONE'}))
    _ok(client.put(f'{port}/18', json={'name': 'SPARE',
                                       'returnName': 'SPARE BACK'}))
    _raw(_project(), cid)['backupPorts'] = {
        '17': {'cardId': cid, 'port': 25}, '9': {'cardId': cid, 'port': 26}}
    _raw(_project(), other)['backupPorts'] = {
        '1': {'cardId': cid, 'port': 27}, '2': {'cardId': cid, 'port': 10}}
    tac = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12}))['fiberCables'][-1]['id']
    for box, key, strands in ((p1, 'p1', [1, 2]), (p1, 'p2', [3, 4]),
                              (p2, 'p1', [5, 6]), (p2, 'p2', [7, 8])):
        _ok(client.put(
            f'/api/processors/{pid}/cvts/{box}/fiber-links/{key}',
            json={'cable': tac, 'strands': strands}))
    _ok(client.put('/api/project/fiber-plan', json={'ends': [
        {'out': f'{pid}:{cid}:{t}', 'cable': tac,
         'strands': [2 * t + 1, 2 * t + 2]} for t in range(4)]}))
    return {'pid': pid, 'cid': cid, 'other': other, 'p1': p1, 'p2': p2,
            'left': left, 'right': right, 'tac': tac}


def test_a_box_that_moves_takes_everything_on_it_along(client):
    r = _full_rig(client)
    cid = r['cid']
    links = copy.deepcopy(_raw(_project(), cid)['cvts'][1]['fiberLinks'])
    on = _faces(client, cid, r['right'])
    assert on == [('P2', n) for n in (1, 2, 3, 4)]
    body = _ok(_swap(client, r['pid'], r['p1'], CVT10))
    assert body['note'].startswith(
        'Swapped P1 to CVT10-S. P2 moved to OPT 2-3 with its screen. Ports 9 '
        'and 10 were unplugged: LEFT ports 3 and 4.'), body['note']

    # the screens: P2's on the same sockets of the box, P1's 7 and 8 kept
    assert _faces(client, cid, r['right']) == on
    assert _ports(r['right']) == [9, 10, 11, 12]
    assert _ports(r['left']) == [7, 8]
    # the reply carries the pins the page shows and takes its undo step of
    assert body['portAssignments'] == _project()[assignment.STATE_KEY]

    raw = _raw(_project(), cid)
    p1, p2 = raw['cvts']
    assert p2['portCables'] == {'9': {'ft': 50}, '17': {'ft': 75}}
    assert _project()['snakes'][0]['members'] == [
        {'kind': 'cvt', 'id': r['p2'], 'socket': n} for n in (9, 10, 11)]
    assert [m['socket'] for m in body['snakes'][0]['members']] == [9, 10, 11]
    # P2's name for its port 2, not P1's for the 9 it lost
    assert raw['portNames'] == {'10': 'SPARE'}
    assert raw['returnPortNames'] == {'10': 'SPARE BACK'}
    # the picks: a main and its backup port, here and on another card; the
    # ones on the sockets P1 lost are cleared and said
    assert raw['backupPorts'] == {'9': {'cardId': cid, 'port': 17}}
    assert _raw(_project(), r['other'])['backupPorts'] == {
        '1': {'cardId': cid, 'port': 19}}
    assert '2 hand-picked backup ports on it were cleared.' in body['note']
    # the fiber: the links stay on the box, their outputs go along
    assert p2['fiberLinks'] == links
    assert list(p1['fiberLinks']) == ['p1']
    assert body['fiberPlan']['ends'] == [
        {'out': f'{r["pid"]}:{cid}:{t}', 'cable': r['tac'], 'strands': s}
        for t, s in ((0, [1, 2]), (1, [5, 6]), (2, [7, 8]))]


def test_undo_and_redo_put_every_store_back(client):
    r = _full_rig(client)
    before = copy.deepcopy(client.get('/api/project').get_json())
    _ok(_swap(client, r['pid'], r['p1'], CVT10))
    after = copy.deepcopy(client.get('/api/project').get_json())
    keys = ('processors', 'snakes', 'fiberPlan', assignment.STATE_KEY)
    assert all(before[k] != after[k] for k in keys)
    for snapshot in (before, after, before):
        _ok(client.put('/api/project', json=copy.deepcopy(snapshot)))
        now = client.get('/api/project').get_json()
        assert {k: now[k] for k in keys} == {k: snapshot[k] for k in keys}


def test_a_saved_show_with_a_gap_opens_as_it_was(client):
    """A show saved when the boxes held their OPTs: opening it moves
    nothing."""
    pid, (cid,) = _h9(client, (H4, 'independent'))
    for name in ('P1', 'P2'):
        _add(client, pid, cid, name, CVT10)
    show = copy.deepcopy(client.get('/api/project').get_json())
    for box, trunk in zip(_raw(show, cid)['cvts'], (0, 2)):
        box['trunk'] = trunk
    _ok(client.put('/api/project', json=copy.deepcopy(show)))
    assert _at(client, cid) == {'P1': 'OPT 1', 'P2': 'OPT 3'}
    assert _raw(client.get('/api/project').get_json(), cid) == _raw(show, cid)


def test_the_log_line_says_what_moved(client, monkeypatch):
    import routes_processors
    pid, (cid,) = _h9(client, (H4, 'independent'))
    p1 = _add(client, pid, cid, 'P1', CVT4K)
    _add(client, pid, cid, 'P2', CVT4K)
    _place(client, _screen(client, 'WALL'), 'WALL', cid, 17, 18)
    seen = []
    monkeypatch.setattr(routes_processors, 'log_event',
                        lambda action, details=None, **kw:
                        seen.append((action, details, kw)))
    _ok(_swap(client, pid, p1, CVT10))
    _action, details, kw = next(s for s in seen
                                if s[0] == 'processor_model_swap')
    assert details['moved'] == [{'box': 'P2', 'to': 'OPT 2-3', 'screens': 1}]
    assert kw['msg'] == ('Model swap: P1 CVT4K-S to CVT10-S; moved P2 to '
                         'OPT 2-3; nothing unplugged')


# ── a box that takes more ────────────────────────────────────────────────

def test_a_bigger_box_moves_the_ones_after_it_along(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a, _b, _c = (_add(client, pid, cid, n, CVT10) for n in 'ABC')
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 15, 18)
    on = _faces(client, cid, wall)
    assert on == [('B', 7), ('B', 8), ('C', 1), ('C', 2)]
    assert _model(client, pid, a, UHD_JR_CONVERTER)['reason'] == ''
    body = _ok(_swap(client, pid, a, UHD_JR_CONVERTER))
    assert _at(client, cid) == {'A': 'OPT 1-2', 'B': 'OPT 3', 'C': 'OPT 4'}
    assert _faces(client, cid, wall) == on
    assert ('B moved to OPT 3 with its screen. C moved to OPT 4 with its '
            'screen.') in body['note'], body['note']


def test_a_bigger_box_takes_up_a_gap_before_it_moves_anyone(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a, b, _c = (_add(client, pid, cid, n, CVT10) for n in 'ABC')
    _ok(client.delete(f'/api/processors/{pid}/cvts/{b}'))
    _ok(_swap(client, pid, a, UHD_JR_CONVERTER))
    assert _at(client, cid) == {'A': 'OPT 1-2', 'C': 'OPT 3'}


def test_a_bigger_box_with_no_room_is_refused_and_says_why(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a, *_rest = [_add(client, pid, cid, n, CVT10) for n in 'ABCD']
    assert _model(client, pid, a, UHD_JR_CONVERTER)['reason'] \
        == 'Needs 2 OPTs, 1 free'
    # OPT 5-8 are free, but they are copies: a primary never goes there
    pid, (cid,) = _h9(client, (H4E, 'backup'))
    a, *_rest = [_add(client, pid, cid, n, CVT10) for n in 'ABCD']
    before = copy.deepcopy(_project())
    assert _model(client, pid, a, VX2000_CONVERTER)['reason'] \
        == 'No room to move the boxes after it'
    resp = _swap(client, pid, a, VX2000_CONVERTER)
    assert resp.status_code == 400
    assert 'No room to move the boxes after it' in resp.get_json()['error']
    assert _project() == before


# ── what holds still ─────────────────────────────────────────────────────

def test_a_box_put_on_a_copy_opt_stays_there(client):
    """A CVT10-S put straight on OPT 4 for the MX40 Pro's own ports: the
    box on OPT 1-2 shrinks and the next box goes on OPT 2."""
    pid, cid = _unit(client, MX40, '20-port')
    _add(client, pid, cid, 'COPY', CVT10, trunk=3)
    main = _add(client, pid, cid, 'MAIN', CVT4K)
    assert _at(client, cid) == {'COPY': 'OPT 4', 'MAIN': 'OPT 1-2'}
    body = _ok(_swap(client, pid, main, CVT10))
    assert body['note'] == 'Swapped MAIN to CVT10-S.'
    _add(client, pid, cid, 'NEXT', CVT10)
    assert _at(client, cid) == {'COPY': 'OPT 4', 'MAIN': 'OPT 1',
                                'NEXT': 'OPT 2'}


def test_a_gap_a_delete_left_stays(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    b = _add(client, pid, cid, 'B', CVT10)
    _add(client, pid, cid, 'C', CVT10)
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 25, 27)
    _ok(client.delete(f'/api/processors/{pid}/cvts/{b}'))
    assert _at(client, cid) == {'A': 'OPT 1-2', 'C': 'OPT 4'}
    _ok(_swap(client, pid, a, CVT10))
    assert _at(client, cid) == {'A': 'OPT 1', 'C': 'OPT 4'}
    assert _ports(wall) == [25, 26, 27]


def test_boxes_past_a_gap_still_close_up_behind_a_changed_one(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT10)
    b = _add(client, pid, cid, 'B', CVT4K)
    _add(client, pid, cid, 'C', CVT10)
    _ok(client.delete(f'/api/processors/{pid}/cvts/{a}'))
    _ok(_swap(client, pid, b, CVT10))
    assert _at(client, cid) == {'B': 'OPT 2', 'C': 'OPT 3'}
    _add(client, pid, cid, 'NEW', CVT10)
    assert _at(client, cid)['NEW'] == 'OPT 1'


def test_a_screen_on_the_units_own_port_gives_way_and_is_listed(client):
    """An MX40 Pro in 40-port mode: 19 and 20 are the unit's own RJ45s
    until a CVT10-S with a screen on its ninth port moves to OPT 2."""
    pid, cid = _unit(client, MX40, '40-port')
    a = _add(client, pid, cid, 'A', CVT4K)
    _add(client, pid, cid, 'B', CVT10)
    ports = {p['number']: p['cvtId'] for p in _card(client, cid)['ports']}
    loose = [n for n in range(1, 21) if ports[n] is None]
    assert loose, 'the CVT4K-S covers all twenty: nothing to test'
    n = loose[0]
    own, wall = _screen(client, 'OWN'), _screen(client, 'WALL')
    _place(client, own, 'OWN', cid, n, n)
    _place(client, wall, 'WALL', cid, n + 10, n + 10)
    on = _faces(client, cid, wall)
    assert on[0][0] == 'B'
    body = _ok(_swap(client, pid, a, CVT10))
    assert _faces(client, cid, wall) == on
    assert _ports(wall) == [n] and _ports(own) == []
    assert f'Port {n} was unplugged: OWN port 1.' in body['note'], \
        body['note']


def test_a_helios_switch_keeps_its_screens_when_the_one_before_it_shrinks(
        client):
    """An RS12 on 20G and the switch after it: a GSM4210P in its place takes
    one output and gives fewer ports, and the next switch follows with its
    screen on the same sockets."""
    pid, cid = _unit(client, 'megapixel-helios-8k')
    for box in _card(client, cid)['cvts']:
        _ok(client.delete(f'/api/processors/{pid}/cvts/{box["id"]}'))
    a = _add(client, pid, cid, 'A', RS12, inputs=2)
    _add(client, pid, cid, 'B', RS12)
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 13, 15)
    on = _faces(client, cid, wall)
    assert on == [('B', 1), ('B', 2), ('B', 3)]
    assert _at(client, cid) == {'A': 'trunk A-B', 'B': 'trunk C'}
    body = _ok(_swap(client, pid, a, GSM))
    assert _at(client, cid) == {'A': 'trunk A', 'B': 'trunk B'}
    assert _faces(client, cid, wall) == on
    assert 'B moved to trunk B with its screen.' in body['note']


# ── backup and copy modes ────────────────────────────────────────────────

def _pairs(client, mode, linked=False):
    """Two CVT4K-S on OPT 1-4 of an enhanced card and two on OPT 5-8, each
    pair joined on the record as the default pair is, or by OPT alone."""
    pid, (cid,) = _h9(client, (H4E, mode))
    ids = {n: _add(client, pid, cid, n, CVT4K)
           for n in ('P1', 'P2', 'C1', 'C2')}
    if linked:
        for box, n in zip(_raw(_project(), cid)['cvts'][2:], ('P1', 'P2')):
            box['backupOf' if mode == 'backup' else 'copyOf'] = ids[n]
    assert _at(client, cid) == {'P1': 'OPT 1-2', 'P2': 'OPT 3-4',
                                'C1': 'OPT 5-6', 'C2': 'OPT 7-8'}
    return pid, cid, ids


@pytest.mark.parametrize('order', [
    ('P1', 'P2', 'C1', 'C2'), ('P1', 'C1', 'P2', 'C2'),
    ('C1', 'C2', 'P1', 'P2'), ('C2', 'P2', 'C1', 'P1')], ids='-'.join)
@pytest.mark.parametrize('linked', [False, True], ids=['by-opt', 'linked'])
@pytest.mark.parametrize('mode', ['backup', 'copy'])
def test_the_copies_end_behind_their_primaries_in_any_order(client, mode,
                                                            linked, order):
    pid, cid, ids = _pairs(client, mode, linked)
    for name in order:
        _ok(_swap(client, pid, ids[name], CVT10))
    assert _at(client, cid) == {'P1': 'OPT 1', 'P2': 'OPT 2',
                                'C1': 'OPT 5', 'C2': 'OPT 6'}
    boxes = {b['name']: b for b in _card(client, cid)['cvts']}
    pair = 'backupOf' if mode == 'backup' else 'mirrorOf'
    assert boxes['C1'][pair] == ids['P1'] and boxes['C2'][pair] == ids['P2']
    _add(client, pid, cid, 'NEXT', CVT10)
    assert _at(client, cid)['NEXT'] == 'OPT 3'


def test_a_backup_follows_once_there_is_room(client):
    pid, cid, ids = _pairs(client, 'backup')
    body = _ok(_swap(client, pid, ids['P1'], CVT10))
    assert _at(client, cid) == {'P1': 'OPT 1', 'P2': 'OPT 2-3',
                                'C1': 'OPT 5-6', 'C2': 'OPT 7-8'}
    assert body['note'] == (
        'Swapped P1 to CVT10-S. P2 moved to OPT 2-3. C2, the backup of P2, '
        'stays on OPT 7-8 until it has room to follow.')
    body = _ok(_swap(client, pid, ids['C1'], CVT10))
    assert body['note'] == 'Swapped C1 to CVT10-S. C2 moved to OPT 6-7.'
    assert _card(client, cid)['cvts'][3]['backupOf'] == ids['P2']


def test_a_primary_waits_for_its_mirror_box(client):
    """Copy mode: a mirror box carries a screen's own cables, so P2 and the
    box that mirrors it move together, with both screens."""
    pid, cid, ids = _pairs(client, 'copy')
    source, mirror = _screen(client, 'SOURCE'), _screen(client, 'MIRROR')
    _place(client, source, 'SOURCE', cid, 21, 23)
    _ok(client.put(f'/api/layer/{mirror}', json={'dataMirrorOf': source}))
    assert _card(client, cid)['mirrorSockets']['21'] == 61
    body = _ok(_swap(client, pid, ids['P1'], CVT10))
    assert _at(client, cid)['P2'] == 'OPT 3-4'
    assert body['note'] == (
        'Swapped P1 to CVT10-S. P2 stays on OPT 3-4 until its mirror box C2 '
        'has room to move with it.')
    body = _ok(_swap(client, pid, ids['C1'], CVT10))
    assert _at(client, cid) == {'P1': 'OPT 1', 'P2': 'OPT 2-3',
                                'C1': 'OPT 5', 'C2': 'OPT 6-7'}
    assert body['note'] == (
        'Swapped C1 to CVT10-S. P2 moved to OPT 2-3 with its screen. C2 '
        'moved to OPT 6-7 with its screen.')
    assert _faces(client, cid, source) == [('P2', 1), ('P2', 2), ('P2', 3)]
    card = _card(client, cid)
    ports = {p['number']: p for p in card['ports']}
    copies = [ports[card['mirrorSockets'][str(n)]] for n in _ports(source)]
    assert [(p['cvtId'], p['localNumber']) for p in copies] \
        == [(ids['C2'], n) for n in (1, 2, 3)]
    assert str(_layer(mirror)['dataMirrorOf']) == source


# ── locked screens ───────────────────────────────────────────────────────

def test_a_locked_screen_on_a_box_that_would_move_refuses_the_swap(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    p1 = _add(client, pid, cid, 'P1', CVT4K)
    p2 = _add(client, pid, cid, 'P2', CVT4K)
    sl = _screen(client, 'SL')
    _place(client, sl, 'SL', cid, 17, 19)
    _layer(sl)['locked'] = True
    message = 'P2 would move. SL is locked. Unlock it to change it.'
    assert _model(client, pid, p1, CVT10)['reason'] == message
    before = copy.deepcopy(_project())
    resp = _swap(client, pid, p1, CVT10)
    assert resp.status_code == 409
    assert resp.get_json() == {'error': message, 'locked': True}
    check = client.post(f'/api/processors/{pid}/cvts/{p1}/model/check',
                        json={'deviceId': CVT10})
    assert check.status_code == 409 and check.get_json()['error'] == message
    assert _project() == before
    # P2's own model: its screen stays on its sockets and nothing moves
    assert _model(client, pid, p2, CVT10)['reason'] == ''
    _layer(sl)['locked'] = False
    _ok(_swap(client, pid, p1, CVT10))
    assert _at(client, cid) == {'P1': 'OPT 1', 'P2': 'OPT 2-3'}


def test_a_locked_mirror_screen_holds_its_box_too(client):
    pid, cid, ids = _pairs(client, 'copy')
    source, mirror = _screen(client, 'SOURCE'), _screen(client, 'MIRROR')
    _place(client, source, 'SOURCE', cid, 21, 23)
    _ok(client.put(f'/api/layer/{mirror}', json={'dataMirrorOf': source}))
    _ok(_swap(client, pid, ids['P1'], CVT10))
    _layer(mirror)['locked'] = True
    assert _model(client, pid, ids['C1'], CVT10)['reason'] == (
        'C2 would move. MIRROR is locked. Unlock it to change it.')

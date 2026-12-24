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

A box's input switch (2 OPT to 1, 1 to 2) is the same change (section 7).
A processor's new model keeps every box's screens on that box, and a box
it does not take is unplugged with its screens (section 8). A fiber end on
an OPT a box gives up comes off with it (section 9).
A snake outlives every one of these changes and a mode switch (section 10).

No screen is left on a port that is gone, or on one it was not put on,
without the reply saying so: a mode switch (section 11), a box removed
(section 12) and a box changed on a unit with RJ45s of its own (section 13).

"Put boxes in list order" (src/box_order.py), in the card's gear, closes the
gaps that hold on purpose, when asked (section 14).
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
MCTRL4K = 'novastar-mctrl4k'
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


def _set_inputs(client, pid, box, n):
    return client.put(f'/api/processors/{pid}/cvts/{box}', json={'inputs': n})


# The two ways a CVT4K-S on OPT 1-2 comes down to OPT 1, and what the reply
# calls each.
SHRINK = {
    'model': (lambda client, pid, box: _swap(client, pid, box, CVT10),
              'Swapped {} to CVT10-S.'),
    'inputs': (lambda client, pid, box: _set_inputs(client, pid, box, 1),
               'Set {} to 1 OPT.'),
}
shrinks = pytest.mark.parametrize('how', list(SHRINK))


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

def _ends(client, pid, cid, cable, trunks):
    """Outputs `trunks` patched onto a fiber on the Fiber Plan, each on its
    own pair: OPT 1 on strands 1 and 2, OPT 2 on 3 and 4."""
    _ok(client.put('/api/project/fiber-plan', json={'ends': [
        {'out': f'{pid}:{cid}:{t}', 'cable': cable,
         'strands': [2 * t + 1, 2 * t + 2]} for t in trunks]}))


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
    _ends(client, pid, cid, tac, range(4))
    return {'pid': pid, 'cid': cid, 'other': other, 'p1': p1, 'p2': p2,
            'left': left, 'right': right, 'tac': tac}


@shrinks
def test_a_box_that_moves_takes_everything_on_it_along(client, how):
    change, said = SHRINK[how]
    r = _full_rig(client)
    cid = r['cid']
    links = copy.deepcopy(_raw(_project(), cid)['cvts'][1]['fiberLinks'])
    on = _faces(client, cid, r['right'])
    assert on == [('P2', n) for n in (1, 2, 3, 4)]
    body = _ok(change(client, r['pid'], r['p1']))
    assert body['note'].startswith(
        f'{said.format("P1")} P2 moved to OPT 2-3 with its screen. Ports 9 '
        f'and 10 were unplugged: LEFT ports 3 and 4.'), body['note']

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
    # P1's own second end, on the OPT it gave up, is said
    assert 'OPT 2 was unpatched from TAC A on the Fiber Plan.' \
        in body['note'], body['note']


@shrinks
def test_an_output_taken_off_its_run_goes_with_its_box(client, how):
    """The Fiber Plan's record of an output off a run (`open:<output>`):
    P2's moves with it to its new OPT; the one of the OPT P1 gives up goes,
    and as no fiber was on that output nothing says it was unpatched."""
    change, _said = SHRINK[how]
    r = _full_rig(client)
    pid, cid = r['pid'], r['cid']
    plan = _project()['fiberPlan']
    for e in plan['ends']:
        if e['out'] in (f'{pid}:{cid}:1', f'{pid}:{cid}:2'):
            e['out'] = f'open:{e["out"]}'
    body = _ok(change(client, pid, r['p1']))
    assert body['fiberPlan']['ends'] == [
        {'out': f'{pid}:{cid}:0', 'cable': r['tac'], 'strands': [1, 2]},
        {'out': f'open:{pid}:{cid}:1', 'cable': r['tac'], 'strands': [5, 6]},
        {'out': f'{pid}:{cid}:2', 'cable': r['tac'], 'strands': [7, 8]}]
    assert 'on the Fiber Plan' not in body['note'], body['note']


@shrinks
def test_undo_and_redo_put_every_store_back(client, how):
    r = _full_rig(client)
    before = copy.deepcopy(client.get('/api/project').get_json())
    _ok(SHRINK[how][0](client, r['pid'], r['p1']))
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


# ── 7. a box's input switch ──────────────────────────────────────────────

def test_the_input_switch_puts_the_next_box_on_the_next_opt(client):
    """2 OPT to 1 and back: the box after it closes up and then makes room,
    with its screen, and a third box lands on the third OPT."""
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    _add(client, pid, cid, 'B', CVT10)
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 19, 21)
    on = _faces(client, cid, wall)
    assert on == [('B', 3), ('B', 4), ('B', 5)]
    body = _ok(_set_inputs(client, pid, a, 1))
    assert body['note'] == 'Set A to 1 OPT. B moved to OPT 2 with its screen.'
    assert body['portAssignments'] == _project()[assignment.STATE_KEY]
    assert _at(client, cid) == {'A': 'OPT 1', 'B': 'OPT 2'}
    assert _faces(client, cid, wall) == on
    body = _ok(_set_inputs(client, pid, a, 2))
    assert body['note'] == 'Set A to 2 OPT. B moved to OPT 3 with its screen.'
    assert _at(client, cid) == {'A': 'OPT 1-2', 'B': 'OPT 3'}
    assert _faces(client, cid, wall) == on
    assert _ports(wall) == [19, 20, 21]


def test_the_input_switch_never_leaves_a_screen_on_a_port_that_is_gone(
        client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 7, 10)
    body = _ok(_set_inputs(client, pid, a, 1))
    assert body['note'] == ('Set A to 1 OPT. Ports 9 and 10 were unplugged: '
                            'WALL ports 3 and 4. Place them again.')
    assert _ports(wall) == [7, 8]


def test_the_input_switch_says_nothing_where_nothing_else_changed(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    for n in (1, 2, 2):
        body = _ok(_set_inputs(client, pid, a, n))
        assert 'note' not in body and 'portAssignments' not in body


def test_the_input_switch_with_no_room_is_refused_and_says_why(client):
    """OPT 5-8 are free on a card in backup mode, but they are copies."""
    pid, (cid,) = _h9(client, (H4E, 'backup'))
    a = _add(client, pid, cid, 'A', CVT4K, inputs=1)
    for name in 'BCD':
        _add(client, pid, cid, name, CVT10)
    before = copy.deepcopy(_project())
    resp = client.put(f'/api/processors/{pid}/cvts/{a}',
                      json={'inputs': 2, 'name': 'SHOULD NOT LAND'})
    assert resp.status_code == 400
    assert resp.get_json()['error'] \
        == 'CVT4K-S on 2 OPT: No room to move the boxes after it'
    assert _project() == before


def test_a_locked_screen_refuses_the_input_switch(client):
    """One the switch would unplug, and one on a box that would move."""
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    _add(client, pid, cid, 'B', CVT10)
    sl, sr = _screen(client, 'SL'), _screen(client, 'SR')
    _place(client, sl, 'SL', cid, 17, 18)
    _place(client, sr, 'SR', cid, 9, 9)
    for lid, message in (
            (sl, 'B would move. SL is locked. Unlock it to change it.'),
            (sr, 'SR is locked. Unlock it to change it.')):
        _layer(lid)['locked'] = True
        before = copy.deepcopy(_project())
        resp = _set_inputs(client, pid, a, 1)
        assert resp.status_code == 409
        assert resp.get_json() == {'error': message, 'locked': True}
        assert _project() == before
        _layer(lid)['locked'] = False
    _ok(_set_inputs(client, pid, a, 1))


def test_a_20g_switch_set_to_10g_takes_the_next_one_along(client):
    """A HELIOS numbers its ports switch after switch, so the ports stay;
    the switch after it goes to the next output, with its fiber."""
    pid, cid = _unit(client, 'megapixel-helios-8k')
    for box in _card(client, cid)['cvts']:
        _ok(client.delete(f'/api/processors/{pid}/cvts/{box["id"]}'))
    a = _add(client, pid, cid, 'A', RS12, inputs=2)
    _add(client, pid, cid, 'B', RS12)
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 13, 15)
    on = _faces(client, cid, wall)
    tac = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12}))['fiberCables'][-1]['id']
    _ends(client, pid, cid, tac, range(3))
    body = _ok(_set_inputs(client, pid, a, 1))
    assert _at(client, cid) == {'A': 'trunk A', 'B': 'trunk B'}
    assert _faces(client, cid, wall) == on and _ports(wall) == [13, 14, 15]
    assert [(e['out'].rpartition(':')[2], e['strands'])
            for e in body['fiberPlan']['ends']] == [('0', [1, 2]),
                                                    ('1', [5, 6])]


def test_the_input_switch_writes_the_log_line(client, monkeypatch):
    import routes_processors
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    _add(client, pid, cid, 'B', CVT10)
    seen = []
    monkeypatch.setattr(routes_processors, 'log_event',
                        lambda action, details=None, **kw:
                        seen.append((action, details, kw)))
    _ok(_set_inputs(client, pid, a, 1))
    _action, details, kw = next(s for s in seen
                                if s[0] == 'processor_box_inputs')
    assert details['moved'] == [{'box': 'B', 'to': 'OPT 2', 'screens': 0}]
    assert kw['msg'] == ('Box inputs: A 2 OPT to 1 OPT; moved B to OPT 2; '
                         'nothing unplugged')


# ── 8. a processor's new model ───────────────────────────────────────────

def _mx40_with_a_box_the_mctrl4k_refuses(client):
    """An MX40 Pro with a converter on OPT 1-2, which a MCTRL4K does not
    take, and two CVT10-S after it, a screen on each of the three."""
    pid, cid = _unit(client, MX40, '40-port')
    ids = {'X': _add(client, pid, cid, 'X', VX2000_CONVERTER),
           'B': _add(client, pid, cid, 'B', CVT10),
           'C': _add(client, pid, cid, 'C', CVT10)}
    lids = {}
    for name, first, last in (('ONX', 3, 4), ('ONB', 28, 29), ('ONC', 33, 34)):
        lids[name] = _screen(client, name)
        _place(client, lids[name], name, cid, first, last)
    assert _at(client, cid) == {'X': 'OPT 1-2', 'B': 'OPT 3', 'C': 'OPT 4'}
    return pid, cid, ids, lids


def test_a_kept_box_keeps_its_screens_and_a_dropped_ones_are_listed(client):
    pid, cid, ids, lids = _mx40_with_a_box_the_mctrl4k_refuses(client)
    _ok(client.put(f'/api/processors/{pid}/cvts/{ids["B"]}', json={
        'portCables': {'21': {'ft': 50}, '30': {'ft': 75}}}))
    _ok(client.post('/api/snakes', json={'name': 'RED', 'ft': 100, 'members': [
        {'kind': 'cvt', 'id': ids['C'], 'socket': n} for n in (33, 34)]}))
    port = f'/api/processors/{pid}/cards/{cid}/ports'
    _ok(client.put(f'{port}/22', json={'name': 'SPARE'}))
    _ok(client.put(f'{port}/5', json={'name': 'ON X'}))
    tac = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12}))['fiberCables'][-1]['id']
    _ends(client, pid, cid, tac, range(4))
    assert _faces(client, cid, lids['ONB']) == [('B', 8), ('B', 9)]
    assert _faces(client, cid, lids['ONC']) == [('C', 3), ('C', 4)]
    before = copy.deepcopy(client.get('/api/project').get_json())

    body = _ok(client.put(f'/api/processors/{pid}/model',
                          json={'deviceId': MCTRL4K}))
    assert _at(client, cid) == {'B': 'OPT 1', 'C': 'OPT 2'}
    # 8 ports an OPT now: B's ninth is gone and said, the rest is where it
    # was, and nothing of X's is on B
    assert _faces(client, cid, lids['ONB']) == [('B', 8)]
    assert _faces(client, cid, lids['ONC']) == [('C', 3), ('C', 4)]
    assert _ports(lids['ONX']) == []
    assert body['note'].startswith(
        'Swapped MX40 Pro to MCTRL4K. B moved to OPT 1 with its screen. C '
        'moved to OPT 2 with its screen. Box X was unplugged. Ports 3, 4 '
        'and 29 were unplugged: ONX ports 1 and 2 and ONB port 2.'), \
        body['note']
    assert body['note'].endswith('Place them again.')
    assert body['portAssignments'] == _project()[assignment.STATE_KEY]
    raw = _raw(_project(), cid)
    assert raw['cvts'][0]['portCables'] == {'1': {'ft': 50}}
    assert [m['socket'] for m in _project()['snakes'][0]['members']] \
        == [11, 12]
    assert raw['portNames'] == {'2': 'SPARE'}
    assert body['fiberPlan']['ends'] == [
        {'out': f'{pid}:{cid}:0', 'cable': tac, 'strands': [5, 6]},
        {'out': f'{pid}:{cid}:1', 'cable': tac, 'strands': [7, 8]}]
    assert 'OPT 1 and OPT 2 were unpatched from TAC A on the Fiber Plan.' \
        in body['note']

    _ok(client.put('/api/project', json=copy.deepcopy(before)))
    now = client.get('/api/project').get_json()
    for key in ('processors', 'snakes', 'fiberPlan', assignment.STATE_KEY):
        assert now[key] == before[key], key


def test_a_locked_screen_on_a_box_a_new_model_moves_refuses_it(client):
    pid, cid, _ids, lids = _mx40_with_a_box_the_mctrl4k_refuses(client)
    _layer(lids['ONC'])['locked'] = True
    message = 'C would move. ONC is locked. Unlock it to change it.'
    models = _ok(client.get(f'/api/processors/{pid}/model'))['models']
    assert next(m for m in models if m['id'] == MCTRL4K)['reason'] == message
    before = copy.deepcopy(_project())
    resp = client.put(f'/api/processors/{pid}/model',
                      json={'deviceId': MCTRL4K})
    assert resp.status_code == 409
    assert resp.get_json() == {'error': message, 'locked': True}
    assert _project() == before


def test_a_primary_that_only_backs_up_now_gives_its_screens_up(client):
    """An MX40 Pro's OPT 3 carries ports of its own in 40-port mode; a
    MCTRL4K's copies OPT 1. The box stays, its screen comes off and is
    listed: it never lands on the box it backs up."""
    pid, cid = _unit(client, MX40, '40-port')
    for name in 'ABC':
        _add(client, pid, cid, name, CVT10)
    a, c = _screen(client, 'ONA'), _screen(client, 'ONC')
    _place(client, a, 'ONA', cid, 1, 2)
    _place(client, c, 'ONC', cid, 23, 24)
    body = _ok(client.put(f'/api/processors/{pid}/model',
                          json={'deviceId': MCTRL4K}))
    assert _at(client, cid) == {'A': 'OPT 1', 'B': 'OPT 2', 'C': 'OPT 3'}
    assert _faces(client, cid, a) == [('A', 1), ('A', 2)]
    assert _ports(c) == []
    assert 'Ports 23 and 24 were unplugged: ONC ports 1 and 2.' \
        in body['note'], body['note']


def test_a_model_with_no_boxes_keeps_the_screens_its_own_ports_have(client):
    """An SX40 made an S8: the S8 takes no boxes, and the screens on ports
    1 to 8 stay on its ports 1 to 8, as an S8 made an SX40 keeps them."""
    pid, cid = _unit(client, 'brompton-sx40')
    wall = _screen(client, 'WALL')
    _layer(wall)['processorType'] = 'brompton'
    _place(client, wall, 'WALL', cid, 7, 11)
    body = _ok(client.put(f'/api/processors/{pid}/model',
                          json={'deviceId': 'brompton-s8'}))
    assert _ports(wall) == [7, 8]
    assert 'Ports 9-11 were unplugged: WALL ports 3-5.' in body['note']


# ── 9. a fiber end on an OPT a box gives up ──────────────────────────────

@shrinks
def test_the_next_box_never_picks_up_the_last_boxs_fiber_end(client, how):
    change, said = SHRINK[how]
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    tac = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12}))['fiberCables'][-1]['id']
    _ends(client, pid, cid, tac, (0, 1, 3))
    # its backup unit's output is patched too
    _project()['fiberPlan']['ends'].append(
        {'out': f'{pid}:{cid}:1:b', 'cable': tac, 'strands': [9, 10]})
    before = copy.deepcopy(client.get('/api/project').get_json())
    body = _ok(change(client, pid, a))
    assert body['note'] == (
        f'{said.format("A")} OPT 2 and OPT 2 of the backup unit were '
        f'unpatched from TAC A on the Fiber Plan.')
    # OPT 4's end was never this box's
    kept = [f'{pid}:{cid}:0', f'{pid}:{cid}:3']
    assert [e['out'] for e in body['fiberPlan']['ends']] == kept
    _add(client, pid, cid, 'NEXT', CVT10)
    assert _at(client, cid)['NEXT'] == 'OPT 2'
    assert [e['out'] for e in _project()['fiberPlan']['ends']] == kept
    _ok(client.put('/api/project', json=copy.deepcopy(before)))
    assert client.get('/api/project').get_json()['fiberPlan'] \
        == before['fiberPlan']


# ── 10. a snake outlives the change ──────────────────────────────────────
#
# The owner (2026-12-23): snakes go when hardware is removed, "Unless
# hardware is converted".

def _snake(client, name, ft, *ports):
    """A snake on `ports`, (box id, card-wide number) pairs."""
    _ok(client.post('/api/snakes', json={'name': name, 'ft': ft, 'members': [
        {'kind': 'cvt', 'id': box, 'socket': n} for box, n in ports]}))


def _snakes():
    """{name: (length, [(box id, card-wide number)])} as stored."""
    return {s['name']: (s['ft'], [(m['id'], m['socket'])
                                  for m in s['members']])
            for s in _project().get('snakes') or []}


@shrinks
def test_a_snake_stays_and_only_an_empty_one_goes_by_name(client, how):
    change, said = SHRINK[how]
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    b = _add(client, pid, cid, 'B', CVT10)
    # no screen anywhere: a snake is the loom's, not the screen's
    _snake(client, 'RED', 100, (a, 7), (a, 8), (a, 9), (b, 17))
    _snake(client, 'BLUE', 50, (a, 15), (b, 18), (b, 19))
    _snake(client, 'GONE', 25, (a, 11), (a, 12))
    before = copy.deepcopy(client.get('/api/project').get_json())
    body = _ok(change(client, pid, a))
    assert _snakes() == {'RED': (100, [(a, 7), (a, 8), (b, 9)]),
                         'BLUE': (50, [(b, 10), (b, 11)])}
    assert [s['name'] for s in body['snakes']] == ['RED', 'BLUE']
    assert body['note'] == (
        f'{said.format("A")} B moved to OPT 2. Snake GONE was removed: it '
        f'has no port left.')
    _ok(client.put('/api/project', json=copy.deepcopy(before)))
    assert client.get('/api/project').get_json()['snakes'] \
        == before['snakes']


def test_two_snakes_that_go_are_both_named(client):
    """A name that says snake already does not say it twice."""
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a = _add(client, pid, cid, 'A', CVT4K)
    _snake(client, '', 25, (a, 11))
    _snake(client, 'GONE', 25, (a, 12))
    assert list(_snakes()) == ['SNAKE A', 'GONE']
    body = _ok(_set_inputs(client, pid, a, 1))
    assert body['note'] == ('Set A to 1 OPT. SNAKE A and snake GONE were '
                            'removed: they have no port left.')


def test_a_new_processor_model_keeps_the_snakes(client):
    """A port of the box it drops leaves its snake; a snake of nothing else
    goes by name; the kept boxes' own follow them."""
    pid, cid, ids, _lids = _mx40_with_a_box_the_mctrl4k_refuses(client)
    x, b, c = ids['X'], ids['B'], ids['C']
    _snake(client, 'RED', 100, (x, 3), (b, 22), (c, 33))
    _snake(client, 'GONE', 50, (x, 5), (x, 6))
    body = _ok(client.put(f'/api/processors/{pid}/model',
                          json={'deviceId': MCTRL4K}))
    assert _snakes() == {'RED': (100, [(b, 2), (c, 11)])}
    assert 'Snake GONE was removed: it has no port left.' in body['note']
    assert 'RED' not in body['note']


def test_a_port_keeps_its_place_though_its_screen_comes_off(client):
    """The MCTRL4K's OPT 3 copies OPT 1: C's screen comes off (section 8),
    and its sockets, the backups of 1 to 8 now, stay in their snake."""
    pid, cid = _unit(client, MX40, '40-port')
    c = [_add(client, pid, cid, name, CVT10) for name in 'ABC'][-1]
    wall = _screen(client, 'ONC')
    _place(client, wall, 'ONC', cid, 23, 24)
    _snake(client, 'RED', 100, (c, 23), (c, 24))
    body = _ok(client.put(f'/api/processors/{pid}/model',
                          json={'deviceId': MCTRL4K}))
    assert _ports(wall) == []
    assert _snakes() == {'RED': (100, [(c, 3), (c, 4)])}
    assert 'nake' not in body['note']


def test_a_mode_switch_keeps_the_snakes_there_and_back(client):
    """An H_4xfiber's OPT 3 gives ports 17 to 24 in Independent and the
    backups of 1 to 8 in Backup, out of the same sockets."""
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a, _b, c = [_add(client, pid, cid, name, CVT10) for name in 'ABC']
    _snake(client, 'RED', 100, (a, 8), (c, 17), (c, 18))
    _snake(client, 'BLUE', 50, (c, 24))
    was = _snakes()
    card = f'/api/processors/{pid}/cards/{cid}'
    body = _ok(client.put(card, json={'mode': 'backup'}))
    assert _snakes() == {'RED': (100, [(a, 8), (c, 1), (c, 2)]),
                         'BLUE': (50, [(c, 8)])}
    assert 'note' not in body
    _ok(client.put(card, json={'mode': 'independent'}))
    assert _snakes() == was


def test_mirror_or_backup_keeps_the_boxs_snakes(client):
    pid, cid = _unit(client, MX40, '20-port')
    c = [_add(client, pid, cid, name, CVT10) for name in 'ABC'][-1]
    _snake(client, 'RED', 100, (c, 3), (c, 4))
    for role, ports in (('mirror', [23, 24]), ('backup', [3, 4])):
        _ok(client.put(f'/api/processors/{pid}/cvts/{c}',
                       json={'copyRole': role}))
        assert _snakes() == {'RED': (100, [(c, n) for n in ports])}


def test_a_mode_switch_names_the_snake_it_empties(client):
    """A GSM4210P's port 9 is its copper SFP, there in that mode only."""
    pid, cid = _unit(client, GSM, 'copper-sfp')
    for box in _card(client, cid)['cvts']:
        _ok(client.delete(f'/api/processors/{pid}/cvts/{box["id"]}'))
    _ok(client.post('/api/snakes', json={'name': 'RED', 'members': [
        {'kind': 'card', 'id': cid, 'socket': 9}]}))
    body = _ok(client.put(f'/api/processors/{pid}/cards/{cid}',
                          json={'mode': 'base'}))
    assert _snakes() == {}
    assert body['note'].startswith('Set ')
    assert body['note'].endswith(
        '. Snake RED was removed: it has no port left.')


def test_a_backup_output_never_takes_a_port_from_another_snake(client):
    """A CVT4K-S on an MCTRL R5 has ports 1 to 8 and their backups. The
    second half's snake cannot stand on ports 1 to 8 beside the first
    half's, so it leaves, whichever is first in the list."""
    pid, cid = _unit(client, MCTRL4K)
    a = _add(client, pid, cid, 'A', CVT4K)
    _snake(client, 'LATE', 50, (a, 11), (a, 12))
    _snake(client, 'FIRST', 100, (a, 3), (a, 4))
    body = _ok(client.put(f'/api/processors/{pid}/model',
                          json={'deviceId': 'novastar-mctrl-r5'}))
    assert _snakes() == {'FIRST': (100, [(a, 3), (a, 4)])}
    assert 'Snake LATE was removed: it has no port left.' in body['note']


# ── 11. a mode switch ────────────────────────────────────────────────────

def _mode(client, pid, cid, mode):
    return client.put(f'/api/processors/{pid}/cards/{cid}',
                      json={'mode': mode})


def _cables(box_id):
    return next(b.get('portCables') or {} for p in _project()['processors']
                for s in p['slots'] if s.get('card')
                for b in s['card']['cvts'] if b['id'] == box_id)


def _set_cables(client, pid, box, **by_port):
    _ok(client.put(f'/api/processors/{pid}/cvts/{box}', json={
        'portCables': {n.lstrip('p'): {'ft': ft}
                       for n, ft in by_port.items()}}))


def test_a_mode_switch_unplugs_the_screens_on_the_ports_that_go(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    a, _b, c = [_add(client, pid, cid, name, CVT10) for name in 'ABC']
    sl, sr = _screen(client, 'SL'), _screen(client, 'SR')
    _place(client, sl, 'SL', cid, 7, 8)
    _place(client, sr, 'SR', cid, 17, 19)
    _set_cables(client, pid, a, p7=25)
    _set_cables(client, pid, c, p17=50, p24=75)
    before = copy.deepcopy(client.get('/api/project').get_json())
    body = _ok(_mode(client, pid, cid, 'backup'))
    label = next(m['label'] for m in _card(client, cid)['modes']
                 if m['id'] == 'backup')
    assert body['note'].startswith('Set ')
    assert body['note'].endswith(
        f' to {label}. Ports 17-19 were unplugged: SR ports 1-3. Place them '
        f'again.'), body['note']
    assert (_ports(sl), _ports(sr)) == ([7, 8], [])
    assert body['portAssignments'] == _project()[assignment.STATE_KEY]
    assert _cables(a) == {'7': {'ft': 25}} and _cables(c) == {}
    _ok(client.put('/api/project', json=copy.deepcopy(before)))
    now = client.get('/api/project').get_json()
    for key in ('processors', assignment.STATE_KEY):
        assert now[key] == before[key], key


def test_a_locked_screen_on_a_port_that_would_go_refuses_the_mode(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    for name in 'ABC':
        _add(client, pid, cid, name, CVT10)
    sl, sr = _screen(client, 'SL'), _screen(client, 'SR')
    _place(client, sl, 'SL', cid, 7, 8)
    _place(client, sr, 'SR', cid, 17, 19)
    _layer(sr)['locked'] = True
    before = copy.deepcopy(_project())
    resp = _mode(client, pid, cid, 'backup')
    assert resp.status_code == 409
    assert resp.get_json() == {
        'error': 'SR is locked. Unlock it to change it.', 'locked': True}
    assert _project() == before
    # one on a port that stays holds nothing up
    _layer(sr)['locked'] = False
    _layer(sl)['locked'] = True
    _ok(_mode(client, pid, cid, 'backup'))


def test_a_mode_switch_with_nothing_on_those_ports_says_nothing(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    for name in 'ABC':
        _add(client, pid, cid, name, CVT10)
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 7, 8)
    body = _ok(_mode(client, pid, cid, 'backup'))
    assert 'note' not in body and _ports(wall) == [7, 8]


def test_a_box_a_mode_switch_moves_takes_its_screens_along(client):
    """Each backup listed right behind its main: OPT 1 and 3, 2 and 4 in
    Backup, and 1 to 4 down the list in Independent."""
    pid, (cid,) = _h9(client, (H4, 'backup'))
    a = _add(client, pid, cid, 'A', CVT10)
    _add(client, pid, cid, 'A2', CVT10, backupOf=a)
    b = _add(client, pid, cid, 'B', CVT10)
    _add(client, pid, cid, 'B2', CVT10, backupOf=b)
    if _at(client, cid) != {'A': 'OPT 1', 'A2': 'OPT 3', 'B': 'OPT 2',
                            'B2': 'OPT 4'}:
        raw = _raw(_project(), cid)['cvts']
        raw[1]['backupOf'], raw[3]['backupOf'] = a, b
    assert _at(client, cid) == {'A': 'OPT 1', 'A2': 'OPT 3', 'B': 'OPT 2',
                                'B2': 'OPT 4'}
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 9, 10)
    _set_cables(client, pid, b, p9=50)
    on = _faces(client, cid, wall)
    body = _ok(_mode(client, pid, cid, 'independent'))
    now = _at(client, cid)
    assert _faces(client, cid, wall) == on == [('B', 1), ('B', 2)]
    assert now['B'] != 'OPT 2'
    assert f'B moved to {now["B"]} with its screen.' in body['note']
    assert _cables(b) == {str(_ports(wall)[0]): {'ft': 50}}


def test_an_mx40_pro_in_20_port_mode_lets_go_of_21_to_40(client):
    pid, cid = _unit(client, MX40, '40-port')
    for name in 'ABC':
        _add(client, pid, cid, name, CVT10)
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 20, 22)
    body = _ok(_mode(client, pid, cid, '20-port'))
    assert _ports(wall) == [20]
    assert 'Ports 21 and 22 were unplugged: WALL ports 2 and 3.' \
        in body['note'], body['note']


# ── 12. a box removed ────────────────────────────────────────────────────

def _remove(client, pid, box):
    return client.delete(f'/api/processors/{pid}/cvts/{box}')


def test_a_box_removed_from_an_mx40_pro_takes_the_next_ones_up(client):
    """A unit with RJ45s of its own closes up, and each box that moves up
    keeps everything on it."""
    pid, cid = _unit(client, MX40, '40-port')
    a, b, c = [_add(client, pid, cid, name, CVT10) for name in 'ABC']
    lids = {}
    for name, first, last in (('ONA', 3, 4), ('ONB', 13, 14), ('ONC', 21, 22)):
        lids[name] = _screen(client, name)
        _place(client, lids[name], name, cid, first, last)
    _set_cables(client, pid, b, p13=50)
    _snake(client, 'RED', 100, (b, 13), (c, 21))
    port = f'/api/processors/{pid}/cards/{cid}/ports'
    _ok(client.put(f'{port}/14', json={'name': 'KEEP'}))
    tac = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12}))['fiberCables'][-1]['id']
    _ends(client, pid, cid, tac, range(3))
    before = copy.deepcopy(client.get('/api/project').get_json())

    title = next(x['displayTitle'] for x in _card(client, cid)['cvts']
                 if x['id'] == a)
    body = _ok(_remove(client, pid, a))
    assert _at(client, cid) == {'B': 'OPT 1', 'C': 'OPT 2'}
    assert _ports(lids['ONA']) == []
    assert _faces(client, cid, lids['ONB']) == [('B', 3), ('B', 4)]
    assert _faces(client, cid, lids['ONC']) == [('C', 1), ('C', 2)]
    assert body['note'] == (
        f'Removed box {title}: 2 ports of ONA are unplaced again. B moved to '
        f'OPT 1 with its screen. C moved to OPT 2 with its screen. OPT 1 was '
        f'unpatched from TAC A on the Fiber Plan.')
    assert body['portAssignments'] == _project()[assignment.STATE_KEY]
    assert _cables(b) == {'3': {'ft': 50}}
    assert _snakes() == {'RED': (100, [(b, 3), (c, 11)])}
    assert _raw(_project(), cid)['portNames'] == {'4': 'KEEP'}
    assert body['fiberPlan']['ends'] == [
        {'out': f'{pid}:{cid}:0', 'cable': tac, 'strands': [3, 4]},
        {'out': f'{pid}:{cid}:1', 'cable': tac, 'strands': [5, 6]}]

    _ok(client.put('/api/project', json=copy.deepcopy(before)))
    now = client.get('/api/project').get_json()
    for key in ('processors', 'snakes', 'fiberPlan', assignment.STATE_KEY):
        assert now[key] == before[key], key


def test_a_box_that_moves_up_never_takes_a_screen_off_an_rj45(client):
    """The VX600 Pro converter on OPT 1 gives fewer than the MX40 Pro's 1
    to 10, so a screen can be on its RJ45 10. The CVT10-S that moves up
    gives 10 too: the screen comes off and is named."""
    pid, cid = _unit(client, MX40, '40-port')
    a = _add(client, pid, cid, 'A', 'novastar-vx600-pro-converter')
    _add(client, pid, cid, 'B', CVT10)
    ports = {p['number']: p.get('cvtId') for p in _card(client, cid)['ports']}
    free = max(n for n in ports if n <= 10 and not ports[n])
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, free, free)
    body = _ok(_remove(client, pid, a))
    assert _at(client, cid) == {'B': 'OPT 1'}
    assert _ports(wall) == []
    assert '1 port of WALL is unplaced again' in body['note'], body['note']


def test_a_removed_boxs_screens_go_to_the_units_own_ports_and_it_says_so(
        client):
    """C is the last box, so nothing takes its numbers: a card's OPTs carry
    its own RJ45s, and the screens are on those from here on."""
    pid, (cid,) = _h9(client, ('novastar-card-h-16xrj45-2xfiber', None))
    box = _add(client, pid, cid, 'A', CVT4K)
    sl, sr = _screen(client, 'SL'), _screen(client, 'SR')
    _place(client, sl, 'SL', cid, 1, 4)
    _place(client, sr, 'SR', cid, 5, 5)
    before = copy.deepcopy(_project()[assignment.STATE_KEY])
    _layer(sr)['locked'] = True
    resp = _remove(client, pid, box)
    assert (resp.status_code, resp.get_json()) == (409, {
        'error': 'SR is locked. Unlock it to change it.', 'locked': True})
    _layer(sr)['locked'] = False
    body = _ok(_remove(client, pid, box))
    assert body['note'] == (
        "Removed box A. SL ports 1-4 and SR port 1 are on the card's own "
        "ports 1-5 now.")
    assert _project()[assignment.STATE_KEY] == before


def test_a_smaller_box_that_moves_up_leaves_the_rest_on_the_rj45s(client):
    """B gives fewer ports than A did: a screen on one B gives now comes
    off, one on a number it does not give is on the unit's own."""
    pid, cid = _unit(client, MX40, '40-port')
    a = _add(client, pid, cid, 'A', CVT10)
    _add(client, pid, cid, 'B', 'novastar-vx600-pro-converter')
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 1, 10)
    body = _ok(_remove(client, pid, a))
    own = [p['number'] for p in _card(client, cid)['ports']
           if p['number'] <= 10 and not p.get('cvtId')]
    assert own and _ports(wall) == own
    assert f'{10 - len(own)} ports of WALL are unplaced again' in body['note']
    assert "on the processor's own port" in body['note']


def test_a_gap_stays_a_gap_and_its_fiber_end_goes(client):
    """An H_4xfiber's ports are all in its boxes: C stays on OPT 3."""
    pid, (cid,) = _h9(client, (H4, 'independent'))
    _a, b, _c = [_add(client, pid, cid, name, CVT10) for name in 'ABC']
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 17, 18)
    tac = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12}))['fiberCables'][-1]['id']
    _ends(client, pid, cid, tac, range(4))
    before = copy.deepcopy(client.get('/api/project').get_json())
    body = _ok(_remove(client, pid, b))
    assert _at(client, cid) == {'A': 'OPT 1', 'C': 'OPT 3'}
    assert _ports(wall) == [17, 18]
    kept = [f'{pid}:{cid}:{t}' for t in (0, 2, 3)]
    assert [e['out'] for e in body['fiberPlan']['ends']] == kept
    assert body['note'].endswith(
        '. OPT 2 was unpatched from TAC A on the Fiber Plan.')
    _add(client, pid, cid, 'D', CVT10)
    assert _at(client, cid)['D'] == 'OPT 2'
    assert [e['out'] for e in _project()['fiberPlan']['ends']] == kept
    _ok(client.put('/api/project', json=copy.deepcopy(before)))
    assert client.get('/api/project').get_json()['fiberPlan'] \
        == before['fiberPlan']


@pytest.mark.parametrize('on,message', [
    (3, 'SL is locked. Unlock it to change it.'),
    (13, 'B would move. SL is locked. Unlock it to change it.')],
    ids=['on-the-box', 'on-one-that-moves'])
def test_a_locked_screen_refuses_the_removal(client, on, message):
    pid, cid = _unit(client, MX40, '40-port')
    a = [_add(client, pid, cid, name, CVT10) for name in 'AB'][0]
    sl = _screen(client, 'SL')
    _place(client, sl, 'SL', cid, on, on)
    _layer(sl)['locked'] = True
    before = copy.deepcopy(_project())
    resp = _remove(client, pid, a)
    assert resp.status_code == 409
    assert resp.get_json() == {'error': message, 'locked': True}
    assert _project() == before


# ── 13. a box changed on a unit with RJ45s of its own ────────────────────

@shrinks
def test_a_lost_port_never_lands_on_the_units_own(client, how):
    """The NovaPro UHD Jr has RJ45s 1 to 16. A CVT4K-S on OPT 1-2 gives the
    same 16; on OPT 1 alone it gives 1 to 8, and a screen on its 9 to 11 was
    never put on the unit's."""
    change, said = SHRINK[how]
    pid, cid = _unit(client, 'novastar-novapro-uhd-jr')
    a = _add(client, pid, cid, 'A', CVT4K)
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 7, 11)
    assert _faces(client, cid, wall)[-1] == ('A', 11)
    body = _ok(change(client, pid, a))
    assert _ports(wall) == [7, 8]
    assert body['note'] == (f'{said.format("A")} Ports 9-11 were unplugged: '
                            f'WALL ports 3-5. Place them again.')
    assert body['portAssignments'] == _project()[assignment.STATE_KEY]


# ── 14. "Put boxes in list order" ────────────────────────────────────────

def _offer(client, cid):
    """The gear's entry: None where it is left out."""
    return _card(client, cid).get('boxOrder')


def _put_in_order(client, pid, cid):
    return client.post(f'/api/processors/{pid}/cards/{cid}/box-order')


def _out_of_order(client, pid, cid, letter):
    """The owner's card: 1 on OPT 1, 2 on OPT 3, and 3 added later on OPT 2.
    Returns the box ids in the order they are listed."""
    one, two, three = [_add(client, pid, cid, f'{letter}{n}', CVT10)
                       for n in (1, 0, 2)]
    _ok(_remove(client, pid, two))
    new = _add(client, pid, cid, f'{letter}3', CVT10)
    assert _at(client, cid) == {f'{letter}1': 'OPT 1', f'{letter}2': 'OPT 3',
                                f'{letter}3': 'OPT 2'}
    return one, three, new


def _pair(client, *names):
    """Card 1 backed up port for port by Card 2, both out of order."""
    pid, cids = _h9(client, (H4, 'independent'), (H4, 'independent'))
    boxes = [_out_of_order(client, pid, cid, letter)
             for cid, letter in zip(cids, 'PB')]
    _ok(client.put(f'/api/processors/{pid}', json={'redundancy': True}))
    _ok(client.put(f'/api/processors/{pid}/cards/{cids[0]}',
                   json={'backupCardId': cids[1]}))
    return pid, cids, boxes


def _backs(client, cid):
    """{(box, its port): (backup box, its port)} for a card's ports."""
    names = {b['id']: b['name'] for p in _project()['processors']
             for s in p['slots'] if s.get('card') for b in s['card']['cvts']}
    return {(names[p['cvtId']], p['localNumber']):
            (names[p['backedBy']['cvtId']], p['backedBy']['localPort'])
            for p in _card(client, cid)['ports'] if p.get('backedBy')}


@pytest.mark.parametrize('asked', [0, 1], ids=['on-the-main', 'on-the-backup'])
def test_one_click_puts_both_cards_in_order(client, monkeypatch, asked):
    pid, (main, back), ((_p1, p2, p3), (_b1, b2, b3)) = _pair(client)
    sl, sr = _screen(client, 'SL'), _screen(client, 'SR')
    _place(client, sl, 'SL', main, 17, 19)      # P2 1 to 3
    _place(client, sr, 'SR', main, 9, 10)       # P3 1 and 2
    _set_cables(client, pid, p2, p17=50)
    _set_cables(client, pid, b2, p18=75)
    _snake(client, 'RED', 100, (p2, 17), (p3, 9), (b2, 17), (b3, 10))
    _ok(client.put(f'/api/processors/{pid}/cards/{main}/ports/18',
                   json={'name': 'KEEP'}))
    tac = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12}))['fiberCables'][-1]['id']
    _ends(client, pid, main, tac, range(3))
    on, backs = [_faces(client, main, i) for i in (sl, sr)], \
        _backs(client, main)
    assert backs[('P2', 1)] == ('B2', 1) and backs[('P3', 8)] == ('B3', 8)
    assert _offer(client, main) == {'why': '', 'pair': 'Card 2'}
    assert _offer(client, back) == {'why': '', 'pair': 'Card 1'}
    before = copy.deepcopy(client.get('/api/project').get_json())
    said = []
    import routes_processors
    monkeypatch.setattr(routes_processors, 'log_event',
                        lambda action, details=None, **kw:
                        said.append((action, kw.get('msg'))))

    body = _ok(_put_in_order(client, pid, (main, back)[asked]))
    assert _at(client, main) == {'P1': 'OPT 1', 'P2': 'OPT 2', 'P3': 'OPT 3'}
    assert _at(client, back) == {'B1': 'OPT 1', 'B2': 'OPT 2', 'B3': 'OPT 3'}
    assert body['note'] == (
        'P2 moved to OPT 2, P3 moved to OPT 3, with their screens. Card 2 '
        'backs up Card 1, so its boxes moved to match: B2 to OPT 2 and B3 to '
        'OPT 3.')
    assert said == [('processor_box_order', body['note'])]
    assert [_faces(client, main, i) for i in (sl, sr)] == on
    assert (_ports(sl), _ports(sr)) == ([9, 10, 11], [17, 18])
    assert body['portAssignments'] == _project()[assignment.STATE_KEY]
    assert _backs(client, main) == backs
    assert _cables(p2) == {'9': {'ft': 50}}
    assert _cables(b2) == {'10': {'ft': 75}}
    assert _snakes() == {'RED': (100, [(p2, 9), (p3, 17), (b2, 9), (b3, 18)])}
    assert _raw(_project(), main)['portNames'] == {'10': 'KEEP'}
    assert {e['out']: e['strands'] for e in body['fiberPlan']['ends']} == {
        f'{pid}:{main}:0': [1, 2], f'{pid}:{main}:2': [3, 4],
        f'{pid}:{main}:1': [5, 6]}
    # nothing holds an OPT any more, and there is nothing left to offer
    assert all('trunk' not in b for c in (main, back)
               for b in _raw(_project(), c)['cvts'])
    assert _offer(client, main) is None and _offer(client, back) is None

    _ok(client.put('/api/project', json=copy.deepcopy(before)))
    now = client.get('/api/project').get_json()
    for key in ('processors', 'snakes', 'fiberPlan', assignment.STATE_KEY):
        assert now[key] == before[key], key


def test_hand_picked_backups_go_along(client):
    pid, (cid, other) = _h9(client, (H4, 'independent'), (H4, 'independent'))
    _out_of_order(client, pid, cid, 'P')
    for name in 'XYZ':
        _add(client, pid, other, name, CVT10)
    _ok(client.put(f'/api/processors/{pid}', json={'redundancy': True}))
    _ok(client.put(f'/api/processors/{pid}/cards/{cid}',
                   json={'redundancyMode': 'manual'}))
    for n, to in ((17, 9), (9, 3)):                 # P2 1 on Y 1, P3 1 on X 3
        _ok(client.put(f'/api/processors/{pid}/cards/{cid}/ports/{n}',
                       json={'backup': {'cardId': other, 'port': to}}))
    picks = _backs(client, cid)
    assert picks == {('P2', 1): ('Y', 1), ('P3', 1): ('X', 3)}
    _ok(_put_in_order(client, pid, cid))
    assert _backs(client, cid) == picks


def test_boxes_that_do_not_match_the_backup_cards_move_alone(client):
    pid, (main, back) = _h9(client, (H4, 'independent'), (H4, 'independent'))
    _out_of_order(client, pid, main, 'P')
    _add(client, pid, back, 'B1', CVT4K)
    _ok(client.put(f'/api/processors/{pid}', json={'redundancy': True}))
    _ok(client.put(f'/api/processors/{pid}/cards/{main}',
                   json={'backupCardId': back}))
    assert _offer(client, main) == {'why': '', 'pair': ''}
    body = _ok(_put_in_order(client, pid, main))
    assert _at(client, main) == {'P1': 'OPT 1', 'P2': 'OPT 2', 'P3': 'OPT 3'}
    assert _at(client, back) == {'B1': 'OPT 1-2'}
    assert body['note'] == (
        'P2 moved to OPT 2. P3 moved to OPT 3. Card 2 backs up Card 1, but '
        'their boxes do not match, so the boxes on Card 2 stayed where they '
        'are.')


def test_a_gap_closes_and_boxes_in_order_offer_nothing(client):
    pid, (cid,) = _h9(client, (H4, 'independent'))
    _a, b, _c = [_add(client, pid, cid, name, CVT10) for name in 'ABC']
    assert _offer(client, cid) is None
    resp = _put_in_order(client, pid, cid)
    assert (resp.status_code, resp.get_json()) == (
        409, {'error': 'The boxes are in list order already.'})
    _ok(_remove(client, pid, b))
    wall = _screen(client, 'WALL')
    _place(client, wall, 'WALL', cid, 17, 18)
    assert _offer(client, cid) == {'why': '', 'pair': ''}
    body = _ok(_put_in_order(client, pid, cid))
    assert body['note'] == 'C moved to OPT 2 with its screen.'
    assert _ports(wall) == [9, 10]
    assert _card(client, cid)['gaps'] == []


@pytest.mark.parametrize('mode', ['backup', 'copy'])
def test_a_box_on_a_copy_opt_stays_on_one_with_its_main(client, mode):
    """An enhanced H_4xfiber: OPT 5 to 8 copy OPT 1 to 4. A2 goes with A."""
    pid, (cid,) = _h9(client, (H4E, mode))
    a = _add(client, pid, cid, 'A0', CVT10)
    b = _add(client, pid, cid, 'A', CVT10)
    raw = _raw(_project(), cid)['cvts']
    _add(client, pid, cid, 'A2', CVT10, backupOf=b)
    raw[2]['trunk'] = 5
    _ok(_remove(client, pid, a))
    assert _at(client, cid) == {'A': 'OPT 2', 'A2': 'OPT 6'}
    _ok(_put_in_order(client, pid, cid))
    assert _at(client, cid) == {'A': 'OPT 1', 'A2': 'OPT 5'}
    assert _offer(client, cid) is None


def test_boxes_the_unit_pairs_by_output_are_grayed_with_the_reason(client):
    """An SX40 backs A up with B and C with D: XD 3 on C, put on B, would
    become the backup of XD 1."""
    pid, cid = _unit(client, 'brompton-sx40')
    _ok(client.put(f'/api/processors/{pid}', json={'redundancy': True}))
    have = _card(client, cid)['cvts']
    for b in have:
        _ok(_remove(client, pid, b['id']))
    ids = [_add(client, pid, cid, f'XD {n}', 'brompton-xd') for n in range(3)]
    _ok(_remove(client, pid, ids[1]))
    why = _offer(client, cid)['why']
    assert why.startswith('The boxes back each other up by ')
    before = copy.deepcopy(_project())
    resp = _put_in_order(client, pid, cid)
    assert (resp.status_code, resp.get_json()) == (409, {'error': why})
    assert _project() == before


def test_a_locked_screen_on_a_box_that_would_move_refuses(client):
    pid, (main, _back), _boxes = _pair(client)
    sl = _screen(client, 'SL')
    _place(client, sl, 'SL', main, 17, 19)
    _layer(sl)['locked'] = True
    before = copy.deepcopy(_project())
    resp = _put_in_order(client, pid, main)
    assert resp.status_code == 409
    assert resp.get_json() == {
        'error': 'P2 would move. SL is locked. Unlock it to change it.',
        'locked': True}
    assert _project() == before
    # one on a box that stays holds nothing up
    _layer(sl)['locked'] = False
    kept = _screen(client, 'KEPT')
    _place(client, kept, 'KEPT', main, 1, 2)
    _layer(kept)['locked'] = True
    _ok(_put_in_order(client, pid, main))
    assert _ports(kept) == [1, 2]

"""Bad strands, swapping strands, and checking a link off as patched.

Owner, 2026-12-16. A strand marked bad is never offered, picked or counted
as a spare, and the link on it moves: where the cable's plug is duplex (LC
duplex, opticalCON, MTP / MPO) the whole pair goes to the next good pair
and its partner becomes a spare; where the ends are single plugs (ST,
plain LC, any end nobody says is duplex) only the bad strand is replaced.
Two links can trade strands, or one move to a spare. Each end of a link is
checked off as it is patched, and both checks clear when its strands or
its cable change.

The rules are processor_catalog's (bad-strand section); the page's copy is
static/js/fiber-strands.js, and the last test pins that the two agree.
"""

import copy
import os
import random
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import processor_catalog as catalog  # noqa: E402

H4 = 'novastar-card-h-4xfiber'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:300]
    return resp.get_json()


def _refused(resp, code=400):
    assert resp.status_code == code, resp.get_data(as_text=True)[:300]
    return resp.get_json()['error']


def _sx40(client, backup=None, name='S1'):
    """An SX40 and the ids of its XDs (A, B, C, D)."""
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40', 'name': name}), 201)
    sx = st['processors'][-1]
    if backup:
        _ok(client.put(f"/api/processors/{sx['id']}", json={'backupUnit': {'name': backup}}))
    return sx['id'], [b['id'] for b in sx['slots'][0]['card']['cvts']]


def _cvts(client, count=3):
    """An H9 with an H_4xfiber and COUNT CVT10s, one link each."""
    st = _ok(client.post('/api/processors', json={'deviceId': 'novastar-h9'}), 201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/0', json={'deviceId': H4}))
    cid = st['processors'][-1]['slots'][0]['card']['id']
    for _ in range(count):
        st = _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                             json={'deviceId': 'novastar-cvt10', 'pair': False}), 201)
    return pid, [b['id'] for b in st['processors'][-1]['slots'][0]['card']['cvts']]


def _cable(client, kind='tac', strands=12, **kw):
    body = dict(kind=kind, **kw)
    if kind in ('tac', 'mtp', 'cat-snake'):
        body['strands'] = strands
    return _ok(client.post('/api/fiber-cables', json=body), 201)['fiberCables'][-1]['id']


def _link(client, pid, box, key, cable, strands=None):
    body = {'cable': cable}
    if strands is not None:
        body['strands'] = strands
    return client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/{key}', json=body)


def _mark(client, cable, n, bad=True):
    return client.put(f'/api/fiber-cables/{cable}/strands/{n}', json={'bad': bad})


def _swap(client, cable, frm, to):
    return client.post(f'/api/fiber-cables/{cable}/swap', json={'from': frm, 'to': to})


def _patch(client, pid, box, key, end, on=True):
    return client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/{key}/patched',
                      json={'end': end, 'patched': on})


def _box(client, box, tree='resolved'):
    for proc in client.get('/api/processors').get_json()[tree]:
        for slot in proc['slots']:
            for b in (slot.get('card') or {}).get('cvts') or []:
                if b['id'] == box:
                    return b
    return None


def _strands(client, box, key='p1'):
    return _box(client, box)['fiberLinks'][key]['strands']


def _bad(client, cable):
    return next(c for c in client.get('/api/processors').get_json()['fiberCables']
                if c['id'] == cable)['badStrands']


def _project(client):
    return client.get('/api/project').get_json()


def _tree(client):
    """What a refused request must leave as it was."""
    p = _project(client)
    return copy.deepcopy((p.get('processors'), p.get('fiberCables')))


# ── a bad strand ─────────────────────────────────────────────────────────

def test_a_duplex_plug_moves_the_whole_pair_and_leaves_the_partner_a_spare(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    for xd in xds[:3]:
        _ok(_link(client, pid, xd, 'p1', tac))
    st = _ok(_mark(client, tac, 3))
    assert _strands(client, xds[1]) == [7, 8]
    assert _bad(client, tac) == [3]
    assert st['strand'] == {'strand': 3, 'bad': True, 'moved': True, 'boxId': xds[1],
                            'key': 'p1', 'from': [3, 4], 'to': [7, 8]}
    title = _box(client, xds[1])['displayTitle']
    assert st['note'] == (f'3 Green is marked bad. {title} X1 moved to 7 Red and 8 Black, '
                          'and 4 Brown is a spare.')
    # the others stayed
    assert _strands(client, xds[0]) == [1, 2] and _strands(client, xds[2]) == [5, 6]
    # the next link takes a whole pair, never 4 with the next free one
    _ok(_link(client, pid, xds[3], 'p1', tac))
    assert _strands(client, xds[3]) == [9, 10]


@pytest.mark.parametrize('ends', ['ST', 'LC', '', 'LC duplex'])
def test_single_plugs_replace_only_the_bad_strand(client, ends):
    pid, xds = _sx40(client)
    tac = _cable(client, connector=ends)
    for xd in xds[:2]:
        _ok(_link(client, pid, xd, 'p1', tac))
    st = _ok(_mark(client, tac, 1))
    # the strand's place in the pair is kept: the first is TX at the processor
    assert _strands(client, xds[0]) == [5, 2]
    assert st['note'].endswith('X1 moved to 5 Slate.'), st['note']
    _ok(_mark(client, tac, 2))
    assert _strands(client, xds[0]) == [5, 6]
    assert _bad(client, tac) == [1, 2]


def test_a_tac_is_single_until_it_is_set_to_duplex():
    """Whatever its ends say; an opticalCON and an MTP are always duplex."""
    def duplex(kind, conn=None, **kw):
        return catalog.fiber_plug_is_duplex({'kind': kind, 'connector': conn, 'strands': 12, **kw})
    for ends in ('LC duplex', 'LC', 'ST', '', None):
        assert not duplex('tac', ends) and duplex('tac', ends, duplex=True), ends
    assert all(duplex(k) for k in ('mtp', 'opticalcon-duo', 'opticalcon-quad'))
    assert not duplex('cat-snake')


def test_duplex_is_set_on_the_tac_saved_and_undone(client):
    """Set on a TAC and the next bad strand takes its pair; back to single
    and no key is left. A show from before opens single. Only a TAC takes it."""
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex')
    _ok(_link(client, pid, xds[0], 'p1', tac))

    def stored():
        return next(c for c in _project(client)['fiberCables'] if c['id'] == tac)
    assert 'duplex' not in stored()
    st = _ok(client.put(f'/api/fiber-cables/{tac}', json={'duplex': True}))
    assert next(c for c in st['fiberCables'] if c['id'] == tac)['duplex'] is True
    _ok(client.put('/api/project', json=_project(client)))
    assert stored()['duplex'] is True
    _ok(_mark(client, tac, 1))
    assert _strands(client, xds[0]) == [3, 4]
    _ok(client.put(f'/api/fiber-cables/{tac}', json={'duplex': False}))
    assert 'duplex' not in stored()
    _ok(_mark(client, tac, 3))
    assert _strands(client, xds[0]) == [2, 4]
    assert 'true or false' in _refused(client.put(f'/api/fiber-cables/{tac}', json={'duplex': 'yes'}))
    mtp = _cable(client, kind='mtp')
    assert _refused(client.put(f'/api/fiber-cables/{mtp}', json={'duplex': True})) == 'Only a TAC is set to single or duplex.'


def test_with_nothing_good_left_the_link_stays_and_the_reply_says_so(client):
    pid, xds = _sx40(client)
    tac = _cable(client, strands=5, connector='LC duplex', duplex=True, name='TAC Z')
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_link(client, pid, xds[1], 'p1', tac))
    st = _ok(_mark(client, tac, 1))
    title = _box(client, xds[0])['displayTitle']
    assert st['note'] == ('1 Blue is marked bad, but TAC Z has no good free pair left, '
                          f'so {title} X1 is still on it.')
    assert st['strand']['moved'] is False and st['strand']['to'] == [1, 2]
    assert _strands(client, xds[0]) == [1, 2] and _bad(client, tac) == [1]
    # it holds through any later request, and through save and reopen
    _ok(client.put('/api/project', json=_project(client)))
    assert _strands(client, xds[0]) == [1, 2] and _bad(client, tac) == [1]
    # with room again, marking it once more moves it
    _ok(client.put(f'/api/fiber-cables/{tac}', json={'strands': 12}))
    assert _ok(_mark(client, tac, 1))['strand']['moved'] is True
    assert _strands(client, xds[0]) == [5, 6]


def test_single_plugs_with_no_spare_say_strand(client):
    pid, xds = _sx40(client)
    tac = _cable(client, strands=2, connector='ST')
    _ok(_link(client, pid, xds[0], 'p1', tac))
    assert 'has no good free strand left' in _ok(_mark(client, tac, 2))['note']
    assert _strands(client, xds[0]) == [1, 2]


def test_marking_good_moves_nothing_back(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_mark(client, tac, 2))
    assert _strands(client, xds[0]) == [3, 4]
    st = _ok(_mark(client, tac, 2, False))
    assert st['note'] == '2 Orange is marked good.' and st['strand']['moved'] is False
    assert _strands(client, xds[0]) == [3, 4] and _bad(client, tac) == []
    # absent in the file when there are none
    assert 'badStrands' not in _project(client)['fiberCables'][-1]


def test_a_bad_strand_is_never_offered_picked_or_counted(client):
    pid, xds = _sx40(client)
    tac = _cable(client, strands=6, connector='ST', name='TAC Q')
    for n in (1, 2, 4):
        _ok(_mark(client, tac, n))
    _ok(_link(client, pid, xds[0], 'p1', tac))
    assert _strands(client, xds[0]) == [3, 5]
    why = _refused(_link(client, pid, xds[0], 'p1', tac, [3, 4]))
    assert why == 'TAC Q strand 4 Brown is bad. Pick another strand.'
    why = _refused(_link(client, pid, xds[1], 'p1', tac))
    assert why == 'TAC Q has 1 free strand and this link needs 2.'
    _ok(_mark(client, tac, 6))
    why = _refused(_link(client, pid, xds[1], 'p1', tac))
    assert why == 'TAC Q is full: every good strand is in use.'


def test_a_bidi_link_moves_its_one_strand(client):
    pid, boxes = _cvts(client)
    for b in boxes:
        _ok(client.put(f'/api/processors/{pid}/cvts/{b}/fiber', json={'bidi': True}))
    quad = _cable(client, kind='opticalcon-quad')
    for b in boxes:
        _ok(_link(client, pid, b, 'p1', quad))
    st = _ok(_mark(client, quad, 2))
    assert _strands(client, boxes[1]) == [4]
    assert 'moved to 4 Brown.' in st['note'] and 'spare' not in st['note']
    assert 'no good free strand left' in _ok(_mark(client, quad, 1))['note']


def test_an_opticalcon_moves_by_the_pair(client):
    pid, xds = _sx40(client)
    quad = _cable(client, kind='opticalcon-quad')
    _ok(_link(client, pid, xds[0], 'p1', quad))
    _ok(_mark(client, quad, 1))
    assert _strands(client, xds[0]) == [3, 4]
    assert 'no good free pair left' in _ok(_mark(client, quad, 4))['note']


def test_an_8_fiber_mtp_pairs_by_its_own_positions(client):
    pid, xds = _sx40(client)
    mtp = _cable(client, kind='mtp', strands=8)
    _ok(_link(client, pid, xds[0], 'p1', mtp))
    _ok(_mark(client, mtp, 4))
    _ok(_mark(client, mtp, 1))
    assert _strands(client, xds[0]) == [9, 10]
    assert 'there is no strand 5' in _refused(_mark(client, mtp, 5))
    assert _bad(client, mtp) == [1, 4]


def test_a_backup_processors_link_moves_like_its_mains(client):
    pid, xds = _sx40(client, backup='S1 BU')
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_link(client, pid, xds[0], 'b1', tac))
    st = _ok(_mark(client, tac, 4))
    assert st['strand']['key'] == 'b1' and ' X2 moved' in st['note']
    links = _box(client, xds[0])['fiberLinks']
    assert (links['p1']['strands'], links['b1']['strands']) == ([1, 2], [5, 6])


def test_a_links_extension_rides_the_move(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/fiber-links/p1',
                   json={'extension': {'ft': 10}}))
    _ok(_mark(client, tac, 1))
    link = _box(client, xds[0])['fiberLinks']['p1']
    assert link['strands'] == [3, 4] and link['extension']['ft'] == 10


def test_changing_the_count_drops_a_bad_strand_past_it(client):
    tac = _cable(client, strands=12)
    _ok(_mark(client, tac, 3))
    _ok(_mark(client, tac, 11))
    _ok(client.put(f'/api/fiber-cables/{tac}', json={'strands': 8}))
    assert _bad(client, tac) == [3]
    _ok(client.put(f'/api/fiber-cables/{tac}', json={'strands': 12}))
    assert _bad(client, tac) == [3]


def test_switching_bidi_never_lands_on_a_bad_strand(client):
    pid, boxes = _cvts(client)

    def bidi(box, on):
        _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber', json={'bidi': on}))
    # duplex plugs: off takes a whole good pair
    tac = _cable(client, connector='LC duplex', duplex=True)
    bidi(boxes[0], True)
    _ok(_link(client, pid, boxes[0], 'p1', tac))
    _ok(_mark(client, tac, 2))
    assert _strands(client, boxes[0]) == [1]
    bidi(boxes[0], False)
    assert _strands(client, boxes[0]) == [3, 4]
    # single plugs: it keeps its own strand and takes the next good one
    st = _cable(client, connector='ST')
    bidi(boxes[1], True)
    _ok(_link(client, pid, boxes[1], 'p1', st))
    _ok(_mark(client, st, 2))
    bidi(boxes[1], False)
    assert _strands(client, boxes[1]) == [1, 3]
    # on: the good strand of the two stays where the first is bad
    two = _cable(client, strands=2, connector='ST')
    _ok(_link(client, pid, boxes[2], 'p1', two))
    _ok(_mark(client, two, 1))
    assert _strands(client, boxes[2]) == [1, 2]
    bidi(boxes[2], True)
    assert _strands(client, boxes[2]) == [2]


def test_the_strand_refusals_store_nothing(client):
    tac = _cable(client, strands=4)
    snake = _cable(client, kind='cat-snake', copper='Cat6A', strands=4)
    before = _tree(client)
    _refused(client.put('/api/fiber-cables/nope/strands/1', json={'bad': True}), 404)
    assert 'there is no strand 9' in _refused(_mark(client, tac, 9))
    for body in ({}, {'bad': 'yes'}, {'bad': None}):
        assert _refused(client.put(f'/api/fiber-cables/{tac}/strands/1', json=body)) \
            == 'bad must be true or false.'
    assert 'channels, not strands' in _refused(_mark(client, snake, 1))
    assert 'channels, not strands' in _refused(_swap(client, snake, [1], [2]))
    assert _tree(client) == before


# ── swapping ─────────────────────────────────────────────────────────────

def test_a_swap_trades_two_links_and_a_spare_takes_one(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_link(client, pid, xds[1], 'p1', tac, [4, 3]))
    st = _ok(_swap(client, tac, [1, 2], [3, 4]))
    # each strand trades with the one across from it, so each keeps its order
    assert _strands(client, xds[0]) == [3, 4] and _strands(client, xds[1]) == [2, 1]
    a, b = (_box(client, x)['displayTitle'] for x in xds[:2])
    assert st['note'] == f'{a} X1 and {b} X1 swapped strands.'
    assert [m['boxId'] for m in st['moves']] == [xds[0], xds[1]]
    st = _ok(_swap(client, tac, [3, 4], [11, 12]))
    assert _strands(client, xds[0]) == [11, 12] and _strands(client, xds[1]) == [2, 1]
    assert st['note'] == f'{a} X1 moved to 11 Rose and 12 Aqua.'


def test_a_swap_never_lands_on_a_bad_strand_and_can_leave_one(client):
    pid, xds = _sx40(client)
    tac = _cable(client, strands=6, connector='LC duplex', duplex=True)
    for xd in xds[:2]:
        _ok(_link(client, pid, xd, 'p1', tac))
    _ok(_mark(client, tac, 5))
    assert _refused(_swap(client, tac, [1, 2], [5, 6])) == '5 Slate is bad. Pick another strand.'
    _ok(_mark(client, tac, 1))      # nothing free: stays on 1
    assert _refused(_swap(client, tac, [1, 2], [3, 4])) == '1 Blue is bad. Pick another strand.'
    assert _strands(client, xds[0]) == [1, 2] and _strands(client, xds[1]) == [3, 4]
    _ok(_mark(client, tac, 5, False))
    _ok(_swap(client, tac, [1, 2], [5, 6]))
    assert _strands(client, xds[0]) == [5, 6]


def test_the_swap_refusals_say_why(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True, name='TAC Q', strands=8)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_mark(client, tac, 7))
    before = _tree(client)
    assert 'duplex plug moves as a pair' in _refused(_swap(client, tac, [1], [5]))
    assert 'named twice' in _refused(_swap(client, tac, [1, 2], [2, 3]))
    assert 'as many strands' in _refused(_swap(client, tac, [1, 2], [3]))
    assert 'there is no strand 11' in _refused(_swap(client, tac, [1, 2], [11, 12]))
    assert 'spares' in _refused(_swap(client, tac, [3, 4], [5, 6]))
    assert _refused(_swap(client, tac, [7, 8], [5, 6])) == '7 Red is bad.'
    for body in ({}, {'from': 1, 'to': 2}, {'from': [], 'to': []}, {'from': ['1'], 'to': ['2']}):
        assert 'lists of strand numbers' in _refused(
            client.post(f'/api/fiber-cables/{tac}/swap', json=body))
    _refused(_swap(client, 'nope', [1], [2]), 404)
    assert _tree(client) == before


def test_single_plugs_swap_one_strand_at_a_time(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='ST')
    for xd in xds[:2]:
        _ok(_link(client, pid, xd, 'p1', tac))
    _ok(_swap(client, tac, [1], [3]))
    assert _strands(client, xds[0]) == [3, 2] and _strands(client, xds[1]) == [1, 4]


# ── patched ──────────────────────────────────────────────────────────────

NONE = {'processor': False, 'breakout': False}


def test_each_end_is_checked_off_and_clears_when_the_strands_change(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_link(client, pid, xds[1], 'p1', tac))

    def shown(box):
        return _box(client, box)['fiberLinks']['p1']['patched']

    def again():
        for end in ('processor', 'breakout'):
            _ok(_patch(client, pid, xds[0], 'p1', end))
    assert shown(xds[0]) == NONE
    _ok(_patch(client, pid, xds[0], 'p1', 'processor'))
    assert shown(xds[0]) == {'processor': True, 'breakout': False}
    _ok(_patch(client, pid, xds[0], 'p1', 'breakout'))
    # the same cable and strands again keep both, and an extension does
    _ok(_link(client, pid, xds[0], 'p1', tac, [1, 2]))
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/fiber-links/p1',
                   json={'extension': {'ft': 25}}))
    assert shown(xds[0]) == {'processor': True, 'breakout': True}
    # unchecked, nothing is left in the file
    _ok(_patch(client, pid, xds[1], 'p1', 'breakout'))
    _ok(_patch(client, pid, xds[1], 'p1', 'breakout', False))
    assert 'patched' not in _box(client, xds[1], 'processors')['fiberLinks']['p1']
    # a bad strand, a swap, strands picked by hand, flipped, another cable
    assert _ok(_mark(client, tac, 2))['note'].endswith('Patch both ends again.')
    assert shown(xds[0]) == NONE
    again()
    assert _ok(_swap(client, tac, [5, 6], [3, 4]))['note'].endswith('Patch both ends again.')
    assert shown(xds[0]) == NONE
    again()
    _ok(_link(client, pid, xds[0], 'p1', tac, [9, 10]))
    assert shown(xds[0]) == NONE
    again()
    _ok(_link(client, pid, xds[0], 'p1', tac, [10, 9]))
    assert shown(xds[0]) == NONE
    again()
    _ok(_link(client, pid, xds[0], 'p1', _cable(client), [9, 10]))
    assert shown(xds[0]) == NONE


def test_bidi_clears_the_checks_of_a_link_it_changes(client):
    pid, boxes = _cvts(client, 1)
    tac = _cable(client)
    _ok(_link(client, pid, boxes[0], 'p1', tac))
    for on in (True, False):
        _ok(_patch(client, pid, boxes[0], 'p1', 'processor'))
        _ok(client.put(f'/api/processors/{pid}/cvts/{boxes[0]}/fiber', json={'bidi': on}))
        assert _box(client, boxes[0])['fiberLinks']['p1']['patched'] == NONE, on


def test_the_patched_refusals(client):
    pid, xds = _sx40(client)
    tac = _cable(client)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    assert 'no fiber to patch' in _refused(_patch(client, pid, xds[1], 'p1', 'processor'))
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[2]}/fiber-links/p1', json={'copper': 'Cat6A'}))
    assert 'no fiber to patch' in _refused(_patch(client, pid, xds[2], 'p1', 'processor'))
    assert 'must be {end' in _refused(_patch(client, pid, xds[0], 'p1', 'middle'))
    assert 'must be {end' in _refused(_patch(client, pid, xds[0], 'p1', 'breakout', 'yes'))
    _refused(_patch(client, pid, 'nope', 'p1', 'breakout'), 404)
    _refused(_patch(client, 'nope', xds[0], 'p1', 'breakout'), 404)


def test_a_cards_own_link_is_patched_at_its_cards_url(client):
    """A QD-S is cabled to its SQ200 on a link of its own."""
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sq200'}), 201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/0', json={'deviceId': 'brompton-card-qd-s'}))
    cid = st['processors'][-1]['slots'][0]['card']['id']
    tac = _cable(client)
    url = f'/api/processors/{pid}/cards/{cid}/fiber-links/p1'
    _ok(client.put(url, json={'cable': tac}))
    st = _ok(client.put(url + '/patched', json={'end': 'processor', 'patched': True}))
    card = st['resolved'][-1]['slots'][0]['card']
    assert card['fiberLinks']['p1']['patched'] == {'processor': True, 'breakout': False}
    st = _ok(_mark(client, tac, 1))
    card = st['resolved'][-1]['slots'][0]['card']
    assert card['fiberLinks']['p1'] == {'cable': tac, 'strands': [3, 2], 'patched': NONE}


# ── the show around it ───────────────────────────────────────────────────

def test_save_reopen_undo_and_redo_keep_all_of_it(client):
    """Undo and redo put a whole show back, the page's copy of it: its
    cables as they resolve, with an empty list where none is bad."""
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_patch(client, pid, xds[0], 'p1', 'processor'))
    before = copy.deepcopy(_project(client))
    before['fiberCables'] = client.get('/api/processors').get_json()['fiberCables']
    assert before['fiberCables'][-1]['badStrands'] == []
    _ok(_mark(client, tac, 1))
    after = copy.deepcopy(_project(client))
    _ok(client.put('/api/project', json=before))
    assert _strands(client, xds[0]) == [1, 2] and _bad(client, tac) == []
    assert _box(client, xds[0])['fiberLinks']['p1']['patched']['processor'] is True
    assert 'badStrands' not in _project(client)['fiberCables'][-1]
    _ok(client.put('/api/project', json=after))
    assert _strands(client, xds[0]) == [3, 4] and _bad(client, tac) == [1]


def test_deleting_a_box_or_processor_keeps_the_bad_strands_of_a_shared_cable(client):
    pid, xds = _sx40(client)
    other, theirs = _sx40(client, name='S2')
    tac = _cable(client, connector='LC duplex', duplex=True)
    for p, b in ((pid, xds[0]), (other, theirs[0]), (pid, xds[1])):
        _ok(_link(client, p, b, 'p1', tac))
    _ok(_mark(client, tac, 8))
    _ok(client.delete(f'/api/processors/{pid}/cvts/{xds[0]}'))
    _ok(_mark(client, tac, 1))
    assert _bad(client, tac) == [1, 8]
    _ok(client.delete(f'/api/processors/{pid}'))
    assert _bad(client, tac) == [1, 8] and _strands(client, theirs[0]) == [3, 4]


def test_a_model_swap_keeps_the_links_strands_and_checks(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_mark(client, tac, 1))
    _ok(_patch(client, pid, xds[0], 'p1', 'breakout'))
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/model',
                   json={'deviceId': 'brompton-xd-s'}))
    link = _box(client, xds[0])['fiberLinks']['p1']
    assert link == {'cable': tac, 'strands': [3, 4],
                    'patched': {'processor': False, 'breakout': True}}
    assert _bad(client, tac) == [1]


def test_an_old_show_is_left_as_it_was(client):
    """A show from before any of this stores none of it, and reads as no
    bad strands and nothing patched."""
    pid, xds = _sx40(client)
    tac = _cable(client)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    stored = copy.deepcopy(_project(client))
    assert catalog.settle_fiber(stored) is False
    assert 'badStrands' not in stored['fiberCables'][-1]
    assert _box(client, xds[0], 'processors')['fiberLinks']['p1'] == {'cable': tac, 'strands': [1, 2]}
    assert _bad(client, tac) == []


def test_a_hand_edited_list_is_held_to_the_cables_strands():
    project = {'processors': [], 'fiberCables': [
        {'id': 'fib1', 'kind': 'tac', 'strands': 4, 'badStrands': [4, 2, 2, 9, 'x', True]},
        {'id': 'fib2', 'kind': 'mtp', 'strands': 8, 'badStrands': [5, 9]},
        {'id': 'fib3', 'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 4, 'badStrands': [1]},
        {'id': 'fib4', 'kind': 'tac', 'strands': 4, 'badStrands': 'no'}]}
    catalog.settle_fiber(project)
    assert [c.get('badStrands') for c in project['fiberCables']] == [[2, 4], [9], None, None]


def test_the_pull_sheet_words_tell_lc_from_lc_duplex():
    def text(conn):
        return catalog.fiber_cable_type_text({'kind': 'tac', 'strands': 12, 'connector': conn})
    assert (text('LC'), text('LC duplex')) == ('TAC 12 · LC', 'TAC 12 · LC duplex')


# ── the page's copy of the rules ─────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


def test_the_js_and_python_rules_agree(e2e_server, pw_browser):
    rng = random.Random(1216)
    cases = []
    for _ in range(300):
        kind = rng.choice(['tac', 'tac', 'tac', 'mtp', 'opticalcon-quad', 'opticalcon-duo'])
        cable = {'id': 'f', 'kind': kind, 'strands': rng.choice([2, 4, 5, 8, 12])}
        if kind.startswith('opticalcon'):
            cable['strands'] = catalog.FIBER_KIND_FIBERS[kind]
        if kind == 'tac':
            cable['connector'] = rng.choice(['ST', 'LC', 'LC duplex', ''])
            if rng.random() < 0.5:
                cable['duplex'] = rng.random() < 0.8
        have = catalog.fiber_cable_positions(cable)
        cable['badStrands'] = sorted(rng.sample(have, rng.randint(0, len(have) // 2)))
        mine = rng.sample(have, rng.choice([1, 2]))
        rest = [s for s in have if s not in mine]
        cases.append({'cable': cable, 'mine': mine, 'n': mine[0], 'need': rng.choice([1, 2]),
                      'taken': sorted(rng.sample(rest, rng.randint(0, len(rest))))})
    want = []
    for c in cases:
        taken = {('f', s): True for s in c['taken']}
        want.append([catalog.fiber_plug_is_duplex(c['cable']),
                     catalog.fiber_good_free(c['cable'], taken),
                     catalog.fiber_next_free(c['cable'], taken, c['need']),
                     catalog.bad_strand_move(c['cable'], {'strands': c['mine']}, c['n'], taken)])
    context = pw_browser.new_context()
    page = context.new_page()
    page.goto(e2e_server + '/api/processors')
    page.add_script_tag(url=e2e_server + '/static/js/i18n.js')      # (every page of the app has it)
    got = page.evaluate("""async (cases) => {
        const m = await import('/static/js/fiber-strands.js');
        return cases.map(c => {
            const taken = new Set(c.taken);
            return [m.fiberPlugIsDuplex(c.cable), m.fiberGoodFree(c.cable, taken),
                    m.fiberNextFree(c.cable, taken, c.need),
                    m.badStrandMove(c.cable, c.mine, c.n, taken)];
        });
    }""", cases)
    context.close()
    assert got == want

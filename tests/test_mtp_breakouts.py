"""An MTP's breakouts and patch cables (owner, 2026-12-24: "MTP by itself
cannot patch directly into processing. It needs extensions on every end.
And will be typically patched through some sort of breakout box that will
convert the MTP into either LC fiber, ST fiber, opticalCON DUO, opticalCON
QUAD"; processor_catalog's MTP BREAKOUTS section).

What this file pins:

* Where an MTP's end meets ports it plugs into ONE MTP breakout, and a
  patch cable runs from it to each output or input: read off the runs
  (mtp_breakout_ends), so they come the moment the MTP is patched. One
  breakout per MTP at the processor end however many outputs it serves;
  one per MTP and box location at the box end.
* Every new breakout is MTP to LC duplex; each end's is picked apart (LC
  duplex, ST, opticalCON DUO, opticalCON QUAD) and refused otherwise, and
  the fiber that feeds a locked screen keeps its own.
* The patch cables' lengths: one length for every cable at an end in one
  request, or one link's own; an MTP's patch cable at the box never goes
  and is never a fan-out.
* A change of type: TAC to MTP gives it its breakouts (a fan-out at the
  box becomes the link's patch cable, its length kept), MTP to TAC takes
  them off, and the note says both.
* Two MTPs meeting at a barrel meet on a coupler: no breakout there; an MTP
  meeting a TAC meets it on the hybrid barrel, no breakout either.
* Off an opticalCON QUAD breakout one QUAD patch cable carries two duplex
  links to one device (the same box, or the same processor), paired in the
  order of their strands; a DUO, LC duplex or ST breakout takes one per link.
* A signal riding an MTP gets a breakout and a patch cable at each end it
  meets the MTP, the same as a box run: its start joins the processor end's
  breakout at the same place, its finish the box end's, else its own.
* A show saved before opens with its MTP ends added and a note saying how
  many; a fan-out stored at an MTP's box end stays as the patch cable.
* The Fiber Plan draws the breakouts, the selected fiber's panel picks the
  connector per end in one undo step without moving anything, the Data
  tab's hardware tray shows each end on the link, and the pull list
  counts one breakout per end and the patch cables.

Run:
    <venv python> scripts/run_tests.py --files tests/test_mtp_breakouts.py
"""
import copy
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

import processor_catalog as catalog  # noqa: E402

H4 = 'novastar-card-h-4xfiber'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the server, through the Flask client ─────────────────────────────────

def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:300]
    return resp.get_json()


def _refused(resp, code=400):
    assert resp.status_code == code, resp.get_data(as_text=True)[:300]
    return resp.get_json()['error']


def _boxes(client, n=2):
    st = _ok(client.post('/api/processors', json={'deviceId': 'novastar-h9'}), 201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/0', json={'deviceId': H4}))
    cid = next(p for p in st['processors'] if p['id'] == pid)['slots'][0]['card']['id']
    for _ in range(n):
        st = _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                             json={'deviceId': 'novastar-cvt10'}), 201)
    card = next(p for p in st['processors'] if p['id'] == pid)['slots'][0]['card']
    return pid, [b['id'] for b in card['cvts']]


def _cable(client, cid):
    st = client.get('/api/processors').get_json()
    return next(c for c in st['fiberCables'] if c['id'] == cid)


def _raw_cable(client, cid):
    return next(c for c in client.get('/api/project').get_json()['fiberCables'] if c['id'] == cid)


def _links(client, box):
    st = client.get('/api/processors').get_json()
    for proc in st['processors']:
        for slot in proc['slots']:
            for b in (slot.get('card') or {}).get('cvts') or []:
                if b['id'] == box:
                    return b.get('fiberLinks') or {}
    return {}


def _new(client, **body):
    return _ok(client.post('/api/fiber-cables', json=body), 201)['fiberCables'][-1]


def _link(client, pid, box, key, body):
    return client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/{key}', json=body)


def _ends(client, cid):
    """The MTP's ends as (end, location, connector, [box ids])."""
    import app as app_module
    return [(e['end'], e['at'], e['connector'], [b for b, _k in e['links']])
            for e in catalog.mtp_breakout_ends(app_module.current_project) if e['cable'] == cid]


def _beach(client, name):
    resp = client.post('/api/beaches', json={'name': name})
    assert resp.status_code in (200, 201), resp.get_data(as_text=True)[:200]
    return resp.get_json()['beach']['id']


def test_dates_are_never_what_two_binder_paints_differ_by():
    """tests/test_binder_fiber_qr.py masks the title block's date before
    it compares two paints, which can straddle midnight."""
    from test_binder_fiber_qr import _undated
    page = {'ops': [{'op': 'text', 'text': 'Dec 24, 2026'}, {'op': 'text', 'text': '12/25/26'},
                    {'op': 'text', 'text': 'TAC 12'}, {'op': 'rect', 'x': 0}]}
    assert [o.get('text') for o in _undated([page])[0]['ops']] == ['DATE', 'DATE', 'TAC 12', None]


def test_patching_an_mtp_gives_both_ends_a_breakout_to_lc_duplex(client, monkeypatch):
    import routes_processors
    seen = []
    real = routes_processors.log_event
    monkeypatch.setattr(routes_processors, 'log_event',
                        lambda name, data=None, *a, **k: (seen.append((name, data)), real(name, data, *a, **k)))
    pid, (a, _b) = _boxes(client)
    mtp = _new(client, kind='mtp', strands=12, name='TRUNK')
    assert 'breakouts' not in _raw_cable(client, mtp['id']), 'nothing patched, nothing yet'
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id'], 'strands': [1, 2]}))
    assert _raw_cable(client, mtp['id'])['breakouts'] == {'processor': 'LC duplex', 'box': 'LC duplex'}
    assert _cable(client, mtp['id'])['breakouts'] == {'processor': 'LC duplex', 'box': 'LC duplex'}
    assert _ends(client, mtp['id']) == [('processor', None, 'LC duplex', [a]), ('box', None, 'LC duplex', [a])]
    # the link itself stores nothing until a length is typed
    assert _links(client, a)['p1'] == {'cable': mtp['id'], 'strands': [1, 2]}
    (added,) = [d for n, d in seen if n == 'mtp_breakouts_added']
    assert added == {'cable': mtp['id'], 'name': 'TRUNK', 'breakouts': 2, 'patches': 2}


def test_several_outputs_share_one_breakout_at_the_processor(client):
    """Two boxes on one MTP: one breakout at the processor with a patch cable
    to each output, one at the boxes with a patch cable to each input; boxes
    at two locations take one breakout each."""
    pid, (a, b) = _boxes(client)
    mtp = _new(client, kind='mtp', strands=12)
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id']}))
    _ok(_link(client, pid, b, 'p1', {'cable': mtp['id']}))
    assert _ends(client, mtp['id']) == [('processor', None, 'LC duplex', [a, b]),
                                        ('box', None, 'LC duplex', [a, b])]
    assert catalog.mtp_ends_count([{'cable': 'x', 'patches': [[1], [2]]}, {'cable': 'x', 'patches': [[1]]}]) == (2, 3)
    truss = _beach(client, 'MTP Truss')
    _ok(client.put(f'/api/processors/{pid}/cvts/{b}', json={'beachId': truss}))
    assert _ends(client, mtp['id']) == [('processor', None, 'LC duplex', [a, b]),
                                        ('box', None, 'LC duplex', [a]),
                                        ('box', truss, 'LC duplex', [b])]


def test_each_end_picks_its_connector(client, monkeypatch):
    pid, (a, _b) = _boxes(client)
    mtp = _new(client, kind='mtp', strands=12)
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id']}))
    url = f'/api/fiber-cables/{mtp["id"]}'
    _ok(client.put(url, json={'breakouts': {'processor': 'ST'}}))
    assert _cable(client, mtp['id'])['breakouts'] == {'processor': 'ST', 'box': 'LC duplex'}
    _ok(client.put(url, json={'breakouts': {'box': 'opticalCON QUAD'}}))
    assert _cable(client, mtp['id'])['breakouts'] == {'processor': 'ST', 'box': 'opticalCON QUAD'}
    assert _ends(client, mtp['id'])[0][2] == 'ST' and _ends(client, mtp['id'])[1][2] == 'opticalCON QUAD'
    assert _refused(client.put(url, json={'breakouts': {'box': 'LC'}})) == (
        'An MTP breakout turns the MTP into LC duplex, ST, opticalCON DUO or opticalCON QUAD.')
    assert _refused(client.put(url, json={'breakouts': {'middle': 'ST'}})) == 'breakouts must be {processor, box}.'
    tac = _new(client, kind='tac', strands=6)
    assert _refused(client.put(f'/api/fiber-cables/{tac["id"]}', json={'breakouts': {'box': 'ST'}})) \
        == 'Only an MTP has MTP breakouts.'
    # the fiber that feeds a locked screen keeps its breakouts
    import routes_processors
    monkeypatch.setattr(routes_processors, '_fiber_locked', lambda boxes, cid: 'LED A is locked. Unlock it to change it.')
    resp = client.put(url, json={'breakouts': {'box': 'ST'}})
    assert resp.status_code == 409 and resp.get_json()['locked'] is True
    assert _cable(client, mtp['id'])['breakouts']['box'] == 'opticalCON QUAD'


def test_patch_cable_lengths_per_end_and_per_link(client):
    pid, (a, b) = _boxes(client)
    mtp = _new(client, kind='mtp', strands=12)
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id']}))
    _ok(_link(client, pid, b, 'p1', {'cable': mtp['id']}))
    url = f'/api/fiber-cables/{mtp["id"]}'
    # every patch cable at the box end in one request
    _ok(client.put(url, json={'mtpPatch': {'end': 'box', 'ft': 10}}))
    assert [_links(client, x)['p1']['extension'] for x in (a, b)] == [{'kind': 'patch', 'ft': 10}] * 2
    _ok(client.put(url, json={'mtpPatch': {'end': 'processor', 'ft': 3}}))
    assert [_links(client, x)['p1']['processorExtension'] for x in (a, b)] == [{'kind': 'patch', 'ft': 3}] * 2
    # one link's own
    _ok(_link(client, pid, b, 'p1', {'processorExtension': {'ft': 6}}))
    _ok(_link(client, pid, b, 'p1', {'extension': {'ft': 12}}))
    assert _links(client, b)['p1']['processorExtension'] == {'kind': 'patch', 'ft': 6}
    assert _links(client, b)['p1']['extension'] == {'kind': 'patch', 'ft': 12}
    _ok(_link(client, pid, b, 'p1', {'processorExtension': None}))
    assert 'processorExtension' not in _links(client, b)['p1']
    # moving strands keeps both lengths with the run
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id'], 'strands': [9, 10]}))
    assert _links(client, a)['p1']['processorExtension'] == {'kind': 'patch', 'ft': 3}
    # an MTP's patch cable at the box never goes, and is never a fan-out
    assert 'always has an MTP breakout and a patch cable' in _refused(_link(client, pid, a, 'p1', {'extension': None}))
    assert 'never a fan-out' in _refused(_link(client, pid, a, 'p1', {'extension': {'kind': 'fanout'}}))
    assert '0 or more' in _refused(client.put(url, json={'mtpPatch': {'end': 'box', 'ft': -2}}))
    assert 'mtpPatch must be' in _refused(client.put(url, json={'mtpPatch': {'end': 'middle', 'ft': 2}}))
    # a TAC run has no processor end patch cable
    tac = _new(client, kind='tac', strands=6)
    _ok(_link(client, pid, b, 'p1', {'cable': tac['id']}))
    assert 'does not start on an MTP' in _refused(_link(client, pid, b, 'p1', {'processorExtension': {'ft': 2}}))


def test_a_new_mtp_extension_is_a_patch_cable(client):
    assert catalog.merge_fiber_extension(None, {}, {'kind': 'mtp'}) == {'kind': 'patch'}
    assert catalog.merge_fiber_extension({'kind': 'fanout', 'boxEnd': 'ST', 'ft': 9}, {}, {'kind': 'mtp'}) \
        == {'kind': 'patch', 'ft': 9}
    assert catalog.merge_fiber_extension(None, {}, {'kind': 'tac'}) == {'kind': 'fanout', 'boxEnd': 'LC duplex'}


def test_a_type_change_adds_and_takes_off_the_breakouts_and_says_so(client):
    pid, (a, b) = _boxes(client)
    tac = _new(client, kind='tac', strands=12, connector='LC duplex', name='SR TRUNK')
    _ok(_link(client, pid, a, 'p1', {'cable': tac['id']}))
    _ok(_link(client, pid, b, 'p1', {'cable': tac['id']}))
    _ok(_link(client, pid, a, 'p1', {'extension': {'ft': 25}}))
    url = f'/api/fiber-cables/{tac["id"]}'
    st = _ok(client.put(url, json={'kind': 'mtp', 'strands': 12}))
    assert st['note'] == (
        'SR TRUNK is an MTP 12 now. An MTP cannot plug straight into a processor or a box, so it has '
        '2 MTP breakouts and 4 patch cables now, each breakout MTP to LC duplex. The fan-out at the box '
        'is its patch cable now, the length kept.')
    assert _links(client, a)['p1']['extension'] == {'kind': 'patch', 'ft': 25}
    assert _cable(client, tac['id'])['breakouts'] == {'processor': 'LC duplex', 'box': 'LC duplex'}
    _ok(client.put(url, json={'breakouts': {'processor': 'ST'}}))
    _ok(_link(client, pid, b, 'p1', {'processorExtension': {'ft': 4}}))
    st = _ok(client.put(url, json={'kind': 'tac', 'strands': 12}))
    assert st['note'] == ('SR TRUNK is a TAC 12 now. Its 2 MTP breakouts and 4 patch cables are gone, '
                          'since a TAC plugs in without them.')
    c = _raw_cable(client, tac['id'])
    assert 'breakouts' not in c
    assert [_links(client, x)['p1'] for x in (a, b)] == [
        {'cable': tac['id'], 'strands': [1, 2]}, {'cable': tac['id'], 'strands': [3, 4]}]


def test_two_mtps_at_a_barrel_meet_on_a_coupler_with_no_breakout(client):
    """HOME (MTP) at the processor, a barrel onto RUN (MTP) at the box: the
    breakouts stand at HOME's processor end and RUN's box end only."""
    pid, (a, _b) = _boxes(client)
    home = _new(client, kind='mtp', strands=12, name='MTP HOME')
    run = _new(client, kind='mtp', strands=12, name='MTP RUN')
    _ok(_link(client, pid, a, 'p1', {'cable': run['id'], 'strands': [1, 2]}))
    st = _ok(client.put('/api/project/fiber-plan', json={
        'barrels': [{'id': 'mbar', 'from': home['id'], 'to': run['id'], 'beachId': None}]}))
    assert _ends(client, home['id']) == [('processor', None, 'LC duplex', [a])]
    assert _ends(client, run['id']) == [('box', None, 'LC duplex', [a])]
    import app as app_module
    (row,) = [r for r in catalog.fiber_barrel_totals(app_module.current_project) if r['to'] == run['id']]
    assert (row['type'], row['qty']) == ('MTP coupler', 1)
    # an MTP meeting a TAC: the hybrid barrel turns it into the TAC's plugs
    tac = _new(client, kind='tac', strands=12, connector='LC duplex', name='TAC HOME')
    _ok(client.put('/api/project/fiber-plan', json={
        'barrels': [{'id': 'mbar', 'from': tac['id'], 'to': run['id'], 'beachId': None}]}))
    assert _ends(client, run['id']) == [('box', None, 'LC duplex', [a])]
    assert _ends(client, home['id']) == []
    assert st['fiberPlan']['barrels'][0]['id'] == 'mbar'
    _ok(client.put('/api/project/fiber-plan', json={'barrels': []}))


def test_an_old_show_opens_with_its_mtp_ends_and_says_how_many(client):
    pid, (a, b) = _boxes(client)
    mtp = _new(client, kind='mtp', strands=12, name='OLD MTP')
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id']}))
    _ok(_link(client, pid, b, 'p1', {'cable': mtp['id']}))
    old = copy.deepcopy(client.get('/api/project').get_json())
    # as a show saved before: no breakouts, a fan-out at one box end
    cab = next(c for c in old['fiberCables'] if c['id'] == mtp['id'])
    cab.pop('breakouts')
    for proc in old['processors']:
        for slot in proc.get('slots') or []:
            for box in (slot.get('card') or {}).get('cvts') or []:
                if box['id'] == a:
                    box['fiberLinks']['p1']['extension'] = {'kind': 'fanout', 'boxEnd': 'LC duplex', 'ft': 30}
    others = [c['id'] for c in old['fiberCables'] if c.get('kind') == 'mtp' and c['id'] != mtp['id']]
    assert all('breakouts' in c for c in old['fiberCables'] if c['id'] in others)
    got = _ok(client.put('/api/project', json=old))
    assert got['_mtp_breakouts_notice'] == (
        'An MTP cannot plug straight into a processor or a box, so 2 MTP breakouts and 4 patch cables were '
        'added to this MTP (OLD MTP), each breakout MTP to LC duplex. Change the connector or the lengths '
        'on the fiber. 1 fan-out at the box is now its link’s patch cable, the length kept.')
    assert _raw_cable(client, mtp['id'])['breakouts'] == {'processor': 'LC duplex', 'box': 'LC duplex'}
    assert _links(client, a)['p1']['extension'] == {'kind': 'patch', 'ft': 30}
    # never kept on the show, and an undo of a show that has them says nothing
    assert '_mtp_breakouts_notice' not in client.get('/api/project').get_json()
    again = _ok(client.put('/api/project', json=client.get('/api/project').get_json()))
    assert '_mtp_breakouts_notice' not in again


def test_the_settle_is_idempotent_and_leaves_tacs_alone(client):
    import app as app_module
    pid, (a, b) = _boxes(client)
    mtp = _new(client, kind='mtp', strands=12)
    tac = _new(client, kind='tac', strands=12)
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id']}))
    _ok(_link(client, pid, b, 'p1', {'cable': tac['id']}))
    project = copy.deepcopy(app_module.current_project)
    first = catalog.settle_mtp_breakouts(project)
    assert first == {'added': [], 'converted': []}
    assert project == app_module.current_project
    # a breakouts record on a cable that is no MTP goes
    tac = next(c for c in project['fiberCables'] if c.get('kind') == 'tac')
    tac['breakouts'] = {'processor': 'ST', 'box': 'ST'}
    catalog.settle_mtp_breakouts(project)
    assert 'breakouts' not in tac


def _patches(client, cid):
    """Each end's patch cables as (end, [[box or signal id, ...], ...])."""
    import app as app_module
    return [(e['end'], [[r[1] for r in grp] for grp in e['patches']])
            for e in catalog.mtp_breakout_ends(app_module.current_project) if e['cable'] == cid]


def test_an_opticalcon_quad_patch_cable_carries_two_links_to_one_device(client):
    """Three boxes of one processor on one MTP: off QUAD breakouts the
    processor end takes two QUAD patch cables (strands 1-4 to the first two
    links, 5-6 to the third), the box end one a box, since one QUAD cable
    goes to one box; off DUO breakouts every link has its own."""
    pid, (a, b, c) = _boxes(client, 3)
    mtp = _new(client, kind='mtp', strands=12, name='QUAD MTP')
    for box in (a, b, c):
        _ok(_link(client, pid, box, 'p1', {'cable': mtp['id']}))
    url = f'/api/fiber-cables/{mtp["id"]}'
    _ok(client.put(url, json={'breakouts': {'processor': 'opticalCON QUAD', 'box': 'opticalCON QUAD'}}))
    assert _patches(client, mtp['id']) == [('processor', [[a, b], [c]]), ('box', [[a], [b], [c]])]
    import app as app_module
    assert catalog.mtp_ends_count(catalog.mtp_breakout_ends(app_module.current_project), mtp['id']) == (2, 5)
    _ok(client.put(url, json={'breakouts': {'processor': 'opticalCON DUO', 'box': 'opticalCON DUO'}}))
    assert _patches(client, mtp['id']) == [('processor', [[a], [b], [c]]), ('box', [[a], [b], [c]])]
    # the pairing itself: one device's links in strand order, four strands
    # a QUAD cable (BiDi links, one strand each, four to a cable)
    item = lambda dev, *strands: {'dev': dev, 'strands': list(strands)}
    groups = catalog.mtp_patch_groups([item('x', 5, 6), item('x', 1, 2), item('y', 3, 4), item('x', 7, 8)],
                                      'opticalCON QUAD')
    assert [[i['strands'] for i in g] for g in groups] == [[[1, 2], [5, 6]], [[3, 4]], [[7, 8]]]
    groups = catalog.mtp_patch_groups([item('x', n) for n in range(1, 6)], 'opticalCON QUAD')
    assert [len(g) for g in groups] == [4, 1]
    assert len(catalog.mtp_patch_groups([item('x', 1, 2), item('x', 3, 4)], 'LC duplex')) == 2


def test_a_signal_on_an_mtp_gets_its_breakouts_and_patch_cables(client):
    """A Network signal from Video World to FOH rides an MTP a box run
    takes from a processor at Video World: its start joins that processor
    end breakout (a patch cable of its own there), its finish has a
    breakout of its own at FOH. Its patch cable lengths are set on it, one
    for every cable at an end in one request too, and go with the MTP."""
    vw, foh = _beach(client, 'SIG Video World'), _beach(client, 'SIG FOH')
    pid, (a, _b) = _boxes(client)
    _ok(client.put(f'/api/processors/{pid}', json={'beachId': vw}))
    mtp = _new(client, kind='mtp', strands=12, name='SIG MTP')
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id']}))
    st = _ok(client.post('/api/fiber-signals', json={
        'type': 'network', 'name': 'Comms', 'from': {'place': vw, 'device': 'Switch 1'},
        'to': {'place': foh}, 'legs': [{'cable': mtp['id']}]}), 201)
    sid = st['signals'][0]
    import app as app_module
    ends = [(e['end'], e['at'], e['links'], e['signals']) for e in
            catalog.mtp_breakout_ends(app_module.current_project) if e['cable'] == mtp['id']]
    assert ends == [('processor', vw, [(a, 'p1')], [(sid, 'from')]), ('box', None, [(a, 'p1')], []),
                    ('box', foh, [], [(sid, 'to')])]
    assert _patches(client, mtp['id']) == [('processor', [[a], [sid]]), ('box', [[a]]), ('box', [[sid]])]
    # its patch cables' lengths
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'patches': {'to': 25}}))
    _ok(client.put(f'/api/fiber-cables/{mtp["id"]}', json={'mtpPatch': {'end': 'processor', 'ft': 4}}))
    sig = next(s for s in client.get('/api/fiber-signals').get_json()['signals'] if s['id'] == sid)
    assert (sig['from'].get('patchFt'), sig['to'].get('patchFt')) == (4, 25)
    # renaming the signal's end keeps it
    _ok(client.put(f'/api/fiber-signals/{sid}', json={'to': {'place': foh, 'device': 'Desk'}}))
    sig = next(s for s in client.get('/api/fiber-signals').get_json()['signals'] if s['id'] == sid)
    assert sig['to'] == {'place': foh, 'device': 'Desk', 'patchFt': 25}
    assert 'patches must be' in _refused(client.put(f'/api/fiber-signals/{sid}', json={'patches': {'via': 3}}))
    # the phone page says them at both its ends
    cards = client.get('/api/fiber-phone/cables').get_json()['cables']
    (card,) = [c for c in cards if c['id'] == mtp['id']]
    row = next(r for r in card['rows'] if r['kind'] == 'signal')
    assert row['processorExtension'] == "Through the MTP breakout, 4' LC duplex patch cable"
    assert row['extension'] == "Through the MTP breakout, 25' LC duplex patch cable"
    # an MTP no more: they go, said in the count
    st = _ok(client.put(f'/api/fiber-cables/{mtp["id"]}', json={'kind': 'tac', 'strands': 12}))
    assert 'Its 3 MTP breakouts and 4 patch cables are gone' in st['note'], st['note']
    sig = next(s for s in client.get('/api/fiber-signals').get_json()['signals'] if s['id'] == sid)
    assert 'patchFt' not in sig['from'] and 'patchFt' not in sig['to'], sig


def test_the_phone_page_says_the_breakout_and_patch_cable(client):
    pid, (a, _b) = _boxes(client)
    mtp = _new(client, kind='mtp', strands=12, name='PHONE MTP')
    _ok(_link(client, pid, a, 'p1', {'cable': mtp['id']}))
    _ok(_link(client, pid, a, 'p1', {'extension': {'ft': 10}}))
    _ok(client.put(f'/api/fiber-cables/{mtp["id"]}', json={'breakouts': {'processor': 'ST'}}))
    cards = client.get('/api/fiber-phone/cables').get_json()
    cards = cards.get('cables', cards) if isinstance(cards, dict) else cards
    (card,) = [c for c in cards if c['id'] == mtp['id']]
    (row,) = card['rows']
    assert row['extension'] == "Through the MTP breakout, 10' LC duplex patch cable"
    assert row['processorExtension'] == 'MTP breakout to ST'


# ── in the browser: the Fiber Plan, the tray, the pull list ─────────────

from conftest import open_app, settled  # noqa: E402
from test_fiber_plan_tab import _open, _quiet, _steps, _undo  # noqa: E402


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1900, 'height': 1100})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    context.close()


# The Fiber Plan tab's show (two SX40s at Video World, RUN A behind a barrel
# at HL Truss off the HOME TAC), RUN A made an MTP, and a new MTP 12, TRUNK,
# straight from SX B to its XD.
TRUNK_JS = """async (ids) => {
    const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url}: ${out.error || r.status}`);
            return out;
        });
    await j('PUT', `/api/fiber-cables/${ids.runA}`, {kind: 'mtp', strands: 4});
    const st = await j('POST', '/api/fiber-cables', {kind: 'mtp', strands: 12, name: 'TRUNK'});
    const trunk = st.fiberCables[st.fiberCables.length - 1].id;
    const p = ids.procs[1];
    await j('PUT', `/api/processors/${p.id}/cvts/${p.box}/fiber-links/p1`, {cable: trunk, strands: [1, 2]});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('mtp_breakouts');
    await app.refreshProcessors();
    app.resetHistory && app.resetHistory('MTP breakouts test');
    app._fpRender();
    return trunk;
}"""


def _mtp_page(page, e2e_server):
    ids = _open(page, e2e_server)
    ids['trunk'] = page.evaluate(TRUNK_JS, ids)
    page.wait_for_function("(id) => (window.app.getFiberCable(id) || {}).breakouts", arg=ids['trunk'])
    return ids


def _patch_lengths(page, cable, ft=10):
    """Every patch cable of an MTP given a length, at both ends: one with
    none is not pulled (tests/test_mtp_patch_blank.py)."""
    page.evaluate("""async ([c, ft]) => { const a = window.app;
        for (const e of a.fiberMtpEnds(c)) for (const l of e.links) {
            if (l.signal) await a._processorRequest(`/api/fiber-signals/${l.signal.id}`, 'PUT', {patches: {[l.side]: ft}}, 'Set Patch Cable Length');
            else await a.setMtpPatchLength(l.box, l.key, e.end, ft);
        } }""", [cable, ft])
    _quiet(page)


def _places(page):
    page.wait_for_function("() => window.app._fp.drag || window.app._fp.sig === window.app._fpSignature()")
    return page.evaluate("""() => Object.fromEntries(window.app._fpUnits()
        .filter(u => u.kind !== 'zone' || u.id).map(u => [u.key, [Math.round(u.rect.x), Math.round(u.rect.y)]]))""")


def test_the_fiber_plan_draws_and_picks_each_end(page, e2e_server):
    ids = _mtp_page(page, e2e_server)
    ends = page.evaluate("""(ids) => [ids.trunk, ids.runA].map(c => window.app.fiberMtpEnds(c)
        .map(e => [e.end, e.connector, e.links.length]))""", ids)
    # TRUNK plugs in at both ends; RUN A meets HOME's TAC on the hybrid
    # barrel at HL Truss, so it has a breakout at its box end only
    assert ends == [[['processor', 'LC duplex', 1], ['box', 'LC duplex', 1]], [['box', 'LC duplex', 1]]]
    drawn = page.evaluate("""() => [...document.querySelectorAll('#fp-stage .fp-mtp-bo')].map(n => n.dataset.fpMtpBo)""")
    assert sorted(drawn) == sorted([f"{ids['trunk']}:processor", f"{ids['trunk']}:box", f"{ids['runA']}:box"])
    page.evaluate("(c) => window.app._fpSelect('cable', c)", ids['trunk'])
    sel = '#fp-inspector [data-fp-mtpto="processor"]'
    page.wait_for_selector(sel)
    assert page.input_value(sel) == 'LC duplex'
    assert page.locator('#fp-inspector [data-fp-mtpto="processor"] option').all_inner_texts() == [
        'LC duplex', 'ST', 'opticalCON DUO', 'opticalCON QUAD']
    at, before = _places(page), _steps(page)
    page.select_option(sel, 'opticalCON DUO')
    settled(page, lambda: page.evaluate("(c) => window.app.getFiberCable(c).breakouts.processor", ids['trunk']),
            lambda v: v == 'opticalCON DUO', 8000)
    _quiet(page)
    assert page.evaluate("(c) => window.app.getFiberCable(c).breakouts.box", ids['trunk']) == 'LC duplex'
    assert _steps(page) == before + 1, 'one undo step'
    assert page.evaluate("() => window.app.history[window.app.historyIndex].action") == 'Change MTP Breakout'
    assert _places(page) == at, 'nothing on the tab moved'
    # one length for the box end's patch cables
    page.fill('#fp-inspector [data-fp-mtpft="box"]', '15')
    page.press('#fp-inspector [data-fp-mtpft="box"]', 'Tab')
    box = ids['procs'][1]['box']
    settled(page, lambda: page.evaluate("""(b) => { for (const p of window.app.project.processors) for (const s of p.slots || [])
        for (const x of ((s.card || {}).cvts || [])) if (x.id === b) return ((x.fiberLinks || {}).p1 || {}).extension || null; }""", box),
        lambda e: e == {'kind': 'patch', 'ft': 15}, 8000)
    _quiet(page)
    assert _steps(page) == before + 2
    _undo(page)
    _undo(page)
    assert page.evaluate("(c) => window.app.getFiberCable(c).breakouts.processor", ids['trunk']) == 'LC duplex'
    assert page.errors == []


def test_the_pull_list_counts_one_breakout_per_end_and_the_patch_cables(page, e2e_server):
    ids = _mtp_page(page, e2e_server)
    totals = page.evaluate("""() => { window.app._circuitTailCache = null;
        return JSON.parse(JSON.stringify(window.app.buildPullList().totals)); }""")
    count = lambda t: sum(r['qty'] for r in totals if r['type'] == t)
    # TRUNK's two ends and RUN A's box end
    assert count('MTP breakout · MTP to LC duplex') == 3, [r for r in totals if 'MTP' in r['type']]
    # no patch cable has a length yet, so none is pulled
    assert count('Patch cable · LC duplex') == 0, [r for r in totals if 'atch' in r['type']]
    _patch_lengths(page, ids['trunk'])
    _patch_lengths(page, ids['runA'])
    totals = page.evaluate("""() => { window.app._circuitTailCache = null;
        return JSON.parse(JSON.stringify(window.app.buildPullList().totals)); }""")
    # TRUNK's patch cable at the processor and at the box, RUN A's at the box
    assert count('Patch cable · LC duplex') == 3, [r for r in totals if 'atch' in r['type']]
    # the selected fiber's panel says the same for its own
    page.evaluate("(c) => window.app._fpSelect('cable', c)", ids['trunk'])
    page.wait_for_selector('#fp-inspector .fp-note')
    note = page.inner_text('#fp-inspector .fp-note')
    assert '1 × MTP breakout · MTP to LC duplex · processor end' in note
    assert '1 × MTP breakout · MTP to LC duplex · box end' in note
    assert "2 × Patch cable · LC duplex · 10'" in note
    assert page.errors == []


def test_a_quad_and_a_signal_are_counted_as_the_cables_are(page, e2e_server):
    """SX B's second XD on TRUNK too, its processor end breakout to
    opticalCON QUAD: one QUAD patch cable carries both links there, the box
    end has one a box. A signal riding TRUNK adds its breakouts and patch
    cables. The pull list, the binder's pick list and the fiber's panel all
    count the same."""
    ids = _mtp_page(page, e2e_server)
    page.evaluate("""async (ids) => {
        const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)}).then(r => r.json());
        const p = ids.procs[1];
        const proc = window.app._processorsResolved.find(x => x.id === p.id);
        const second = proc.slots[0].card.cvts[1].id;
        await j('PUT', `/api/processors/${p.id}/cvts/${second}/fiber-links/p1`, {cable: ids.trunk});
        await j('PUT', `/api/fiber-cables/${ids.trunk}`, {breakouts: {processor: 'opticalCON QUAD'}});
        const st = await j('POST', '/api/fiber-signals', {type: 'network', name: 'Comms', from: {place: ids.vw},
            to: {place: ids.truss}, legs: [{cable: ids.trunk}]});
        window.app.project.fiberSignals = st.fiberSignals;
        await window.app.refreshProcessors();
    }""", ids)
    page.wait_for_function("(id) => (window.app.project.fiberSignals || []).length === 1", arg=ids['trunk'])
    ends = page.evaluate("""(id) => window.app.fiberMtpEnds(id).map(e => [e.end, e.connector, e.links.length, e.patches.length])""",
                         ids['trunk'])
    # SX B stands at Video World: the signal's start joins its breakout
    assert ends == [['processor', 'opticalCON QUAD', 3, 2], ['box', 'LC duplex', 2, 2], ['box', 'LC duplex', 1, 1]], ends
    _patch_lengths(page, ids['trunk'])
    _patch_lengths(page, ids['runA'])
    totals = page.evaluate("""() => { window.app._circuitTailCache = null;
        return JSON.parse(JSON.stringify(window.app.buildPullList().totals)); }""")
    count = lambda t: sum(r['qty'] for r in totals if r['type'] == t)
    assert count('MTP breakout · MTP to opticalCON QUAD') == 1, [r for r in totals if 'MTP' in r['type']]
    assert count('MTP breakout · MTP to LC duplex') == 3, [r for r in totals if 'MTP' in r['type']]
    assert count('Patch cable · opticalCON QUAD') == 2, [r for r in totals if 'atch' in r['type']]
    # TRUNK's two box ends and the signal's, RUN A's
    assert count('Patch cable · LC duplex') == 4, [r for r in totals if 'atch' in r['type']]
    pick = page.evaluate("(id) => window.app.fiberPickRows(id).breakouts.map(r => [r.qty, r.type])", ids['trunk'])
    assert sum(q for q, t in pick if t.startswith('Patch cable · opticalCON QUAD')) == 2, pick
    assert sum(q for q, t in pick if t.startswith('Patch cable · LC duplex')) == 3, pick
    assert sum(q for q, t in pick if t.startswith('MTP breakout')) == 3, pick
    page.evaluate("(c) => window.app._fpSelect('cable', c)", ids['trunk'])
    page.wait_for_selector('#fp-inspector .fp-note')
    note = page.inner_text('#fp-inspector .fp-note')
    assert "2 × Patch cable · opticalCON QUAD · 10'" in note, note
    assert "3 × Patch cable · LC duplex · 10'" in note, note
    assert page.errors == []


def test_the_hardware_tray_shows_each_end_on_the_link(page, e2e_server):
    ids = _mtp_page(page, e2e_server)
    page.click('[data-mode="data-flow"]')
    box = ids['procs'][1]['box']
    from test_cat_snake import ROW_JS
    page.evaluate(ROW_JS, [box, 'p1'])
    for end in ('processor', 'box'):
        page.locator(f'[data-lrd-mtp-end="{box}:p1:{end}"]').wait_for()
    assert page.locator(f'[data-lrd-field="fiber-ext-kind-{box}-p1"]').count() == 0, 'no fan-out pick on an MTP'
    assert page.locator(f'[data-lrd-field="fiber-ext-add-{box}-p1"]').count() == 0, 'nothing to add'
    sel = f'[data-lrd-field="fiber-mtp-to-{box}-p1-box"]'
    before = _steps(page)
    page.select_option(sel, 'ST')
    settled(page, lambda: page.evaluate("(c) => window.app.getFiberCable(c).breakouts.box", ids['trunk']),
            lambda v: v == 'ST', 8000)
    page.wait_for_timeout(300)
    assert _steps(page) == before + 1
    assert page.errors == []

"""Changing a processor's or a breakout box's model in place.

The owner (2026-12-01): "we should also add the ability to change CVT or
processor type on any hardware item ... a CVT 4k being used on a UHD Jr
can be swapped to a UHD JR ... or a UHD JR can be substituted for a MCTRL
4k as a processor", "or XD can be subbed for XD S", and then: "All XD's
can swap not just the examples i gave", "same with matching processors
etc", and for NovaStar boxes "they have to match on that list".

So (src/model_swap.py, GET and PUT .../model):
* a box lists exactly what the + Box list offers behind its sender
  (processor_catalog.can_add_cvt), greyed where its trunk rate or the room
  on the trunks refuses it; another vendor's box, or a fiber converter the
  maker's table does not list behind that sender, is not listed at all;
* a processor lists every processor of its kind, greyed where a screen on
  it may not map to it (the platform wall);
* the swap always goes through: the record keeps its id, name, screens on
  the same port numbers, links, cables, pairing and IP, and what the new
  model cannot hold is unplugged and named in the reply's note;
* a swap that would unplug a locked screen is refused with the locked
  message, and the model reads greyed with it;
* one undo (the whole-project PUT of the prior snapshot) puts it all back.
"""

import copy
import itertools
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import app as app_module  # noqa: E402
import port_assignment as assignment  # noqa: E402
import processor_catalog as catalog  # noqa: E402

XD, XD_S, XD_T = 'brompton-xd', 'brompton-xd-s', 'brompton-xd-t'
XD_FAMILY = (XD, XD_S, XD_T)
UHD_JR = 'novastar-novapro-uhd-jr'
MCTRL4K = 'novastar-mctrl4k'
CVT4K = 'novastar-cvt4k-s'
CVT10 = 'novastar-cvt10'
UHD_JR_CONVERTER = 'novastar-novapro-uhd-jr-converter'
LEGACY = 'novastar-armor'


# ── helpers ──────────────────────────────────────────────────────────────

def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:600]
    return resp.get_json()


def _unit(client, device_id, name=''):
    st = _ok(client.post('/api/processors',
                         json={'deviceId': device_id, 'name': name}), 201)
    proc = st['processors'][-1]
    return proc['id'], proc['slots'][0]['card']['id']


def _sq200(client, boxes):
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sq200'}),
             201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/0',
                        json={'deviceId': 'brompton-card-qd-s'}))
    cid = st['processors'][-1]['slots'][0]['card']['id']
    for box in st['processors'][-1]['slots'][0]['card']['cvts']:
        _ok(client.delete(f'/api/processors/{pid}/cvts/{box["id"]}'))
    for device in boxes:
        _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                        json={'deviceId': device, 'pair': False}), 201)
    return pid, cid


def _layer(client, name, platform=None):
    resp = _ok(client.post('/api/layer/add', json={
        'name': name, 'columns': 8, 'rows': 2, 'cabinet_width': 500,
        'cabinet_height': 500}), 200)
    lid = str(resp['id'])
    if platform:
        _layer_raw(lid)['processorType'] = platform
    return lid


def _layer_raw(lid):
    return next(l for l in app_module.current_project['layers']
                if str(l.get('id')) == str(lid))


def _place(client, lid, name, cid, first, last, platform=None):
    sc = [{'layerId': lid, 'name': name, 'ports': last - first + 1,
           'platform': platform}]
    _ok(client.post('/api/port-assignments/place-overflow', json={
        'layerId': lid, 'cardId': cid, 'screens': sc,
        'firstPort': first, 'lastPort': last}))


def _pins(client):
    state = client.get('/api/project').get_json().get(assignment.STATE_KEY)
    return sorted((p['layerId'], p['index'], p['cardId'], p['port'])
                  for p in (state or {}).get('pins') or [])


def _res_card(client, cid):
    for proc in client.get('/api/processors').get_json()['resolved']:
        for slot in proc['slots']:
            if (slot.get('card') or {}).get('id') == cid:
                return slot['card']
    raise AssertionError(f'no card {cid}')


def _raw_proc(client, pid):
    return next(p for p in client.get('/api/processors').get_json()['processors']
                if p['id'] == pid)


def _models(client, pid, box=None):
    url = (f'/api/processors/{pid}/cvts/{box}/model' if box
           else f'/api/processors/{pid}/model')
    return {m['id']: m for m in _ok(client.get(url))['models']}


def _swap(client, pid, device, box=None):
    url = (f'/api/processors/{pid}/cvts/{box}/model' if box
           else f'/api/processors/{pid}/model')
    return client.put(url, json={'deviceId': device})


def _offered(models):
    return {i for i, m in models.items() if not m['reason'] and not m['current']}


# ── Matt's examples ──────────────────────────────────────────────────────

def test_xd_to_xd_s_keeps_every_port(client):
    """An XD made an XD-S behind a QD-S: 10 ports become 12, every screen
    port stays on its socket, nothing is unplugged."""
    pid, cid = _sq200(client, [XD, XD])
    wall = _layer(client, 'WALL')
    _place(client, wall, 'WALL', cid, 1, 10)
    before = _pins(client)
    box = _res_card(client, cid)['cvts'][0]
    assert box['deviceName'] == 'XD'
    body = _ok(_swap(client, pid, XD_S, box['id']))
    assert body['note'] == f'Swapped {box["displayTitle"]} to XD-S.'
    assert _pins(client) == before
    after = _res_card(client, cid)['cvts']
    assert [b['id'] for b in after] == [box['id'], after[1]['id']]
    assert after[0]['deviceName'] == 'XD-S' and len(after[0]['ports']) == 12
    # the box beside it did not move
    assert [p['number'] for p in after[1]['ports']][0] == 13


def test_xd_s_with_11_used_to_xd_unplugs_11_and_12_and_says_so(client):
    """The owner's own sentence: "Swapped SRO A to XD. Ports 11 and 12 were
    unplugged: SL OUTBOARD ports 8 and 9. Place them again." """
    pid, cid = _sq200(client, [XD_S, XD_S])
    box = _res_card(client, cid)['cvts'][0]
    _ok(client.put(f'/api/processors/{pid}/cvts/{box["id"]}',
                   json={'name': 'SRO'}))
    title = _res_card(client, cid)['cvts'][0]['displayTitle']
    sl = _layer(client, 'SL OUTBOARD')
    _place(client, sl, 'SL OUTBOARD', cid, 4, 12)
    other = _layer(client, 'OTHER')
    _place(client, other, 'OTHER', cid, 13, 16)
    body = _ok(_swap(client, pid, XD, box['id']))
    assert body['note'] == (f'Swapped {title} to XD. Ports 11 and 12 were '
                            f'unplugged: SL OUTBOARD ports 8 and 9. Place '
                            f'them again.')
    pins = _pins(client)
    assert [p[3] for p in pins if p[0] == sl] == list(range(4, 11))
    assert [p[3] for p in pins if p[0] == other] == [13, 14, 15, 16]
    # the reply carries the pruned pins, for the client's undo snapshot
    assert len(body['portAssignments']['pins']) == len(pins)
    raw = _raw_proc(client, pid)['slots'][0]['card']['cvts'][0]
    assert raw['id'] == box['id'] and raw['name'] == 'SRO'
    assert raw['deviceId'] == XD


def test_uhd_jr_to_mctrl4k_keeps_everything(client):
    """Both have 16 ports and 4 x 10G OPTs: the name, the screens, the box,
    its fiber, the port cables and the IP all carry over."""
    pid, cid = _unit(client, UHD_JR, 'FOH')
    st = _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                         json={'deviceId': CVT4K, 'pair': False}), 201)
    box_id = st['processors'][-1]['slots'][0]['card']['cvts'][0]['id']
    _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12, 'link': {'boxId': box_id, 'key': 'p1'}}),
        201)
    _ok(client.put(f'/api/processors/{pid}/cards/{cid}',
                   json={'portCables': {'3': {'ft': 50}}}))
    _ok(client.put(f'/api/processors/{pid}',
                   json={'network': {'ip': '10.0.0.10'}}))
    wall = _layer(client, 'WALL', LEGACY)
    _place(client, wall, 'WALL', cid, 1, 16, LEGACY)
    before = _pins(client)
    models = _models(client, pid)
    assert models[UHD_JR]['current'] and MCTRL4K in _offered(models)

    body = _ok(_swap(client, pid, MCTRL4K))
    assert body['note'] == 'Swapped FOH to MCTRL4K.'
    assert _pins(client) == before
    raw = _raw_proc(client, pid)
    assert raw['deviceId'] == MCTRL4K and raw['name'] == 'FOH'
    assert raw['network']['ip'] == '10.0.0.10'
    card = raw['slots'][0]['card']
    assert card['id'] == cid and card['deviceId'] == MCTRL4K
    assert card['portCables']['3']['ft'] == 50
    assert [b['id'] for b in card['cvts']] == [box_id]
    assert 'p1' in card['cvts'][0]['fiberLinks']
    assert body['fiberCables'], 'the TAC went with the swap'


def test_a_uhd_jr_with_legacy_screens_never_offers_brompton_or_coex(client):
    pid, cid = _unit(client, UHD_JR)
    wall = _layer(client, 'WALL', LEGACY)
    _place(client, wall, 'WALL', cid, 1, 4, LEGACY)
    models = _models(client, pid)
    for device_id, m in models.items():
        family = catalog.get_device(device_id).get('family')
        if family in ('brompton', 'novastar-mx', 'novastar-cx', 'megapixel'):
            assert m['reason'] == 'NovaStar (Legacy) screens on it', m
    resp = _swap(client, pid, 'brompton-s8')
    assert resp.status_code == 400
    assert 'NovaStar (Legacy) screens on it' in resp.get_json()['error']
    assert _raw_proc(client, pid)['deviceId'] == UHD_JR


def test_a_locked_screen_refuses_the_swap_and_greys_the_model(client):
    pid, cid = _sq200(client, [XD_S])
    box = _res_card(client, cid)['cvts'][0]['id']
    sl = _layer(client, 'SL')
    _place(client, sl, 'SL', cid, 1, 12)
    _layer_raw(sl)['locked'] = True
    message = 'SL is locked. Unlock it to change it.'
    assert _models(client, pid, box)[XD]['reason'] == message
    # an XD-T keeps all 12, so it unplugs nothing and stays offered
    assert XD_T in _offered(_models(client, pid, box))
    before = _pins(client)
    resp = _swap(client, pid, XD, box)
    assert resp.status_code == 409
    assert resp.get_json() == {'error': message, 'locked': True}
    assert _pins(client) == before
    assert _res_card(client, cid)['cvts'][0]['deviceName'] == 'XD-S'


def test_one_undo_puts_the_old_model_and_its_ports_back(client):
    pid, cid = _sq200(client, [XD_S])
    box = _res_card(client, cid)['cvts'][0]['id']
    wall = _layer(client, 'WALL')
    _place(client, wall, 'WALL', cid, 1, 12)
    snapshot = copy.deepcopy(client.get('/api/project').get_json())
    before = _pins(client)
    _ok(_swap(client, pid, XD, box))
    assert len(_pins(client)) == 10
    _ok(client.put('/api/project', json=snapshot))
    assert _pins(client) == before
    assert _res_card(client, cid)['cvts'][0]['deviceName'] == 'XD-S'


def test_the_swap_writes_one_log_line(client, monkeypatch):
    import routes_processors
    seen = []
    real = routes_processors.log_event
    monkeypatch.setattr(routes_processors, 'log_event',
                        lambda action, details=None, **kw: (
                            seen.append((action, details, kw)),
                            real(action, details, **kw)))
    pid, cid = _sq200(client, [XD_S])
    box = _res_card(client, cid)['cvts'][0]
    wall = _layer(client, 'WALL')
    _place(client, wall, 'WALL', cid, 1, 12)
    _ok(_swap(client, pid, XD, box['id']))
    swaps = [s for s in seen if s[0] == 'processor_model_swap']
    assert len(swaps) == 1
    _action, details, kw = swaps[0]
    assert details['from'] == 'XD-S' and details['to'] == 'XD'
    assert details['item'] == box['displayTitle']
    assert [p['port'] for p in details['unplugged']['pins']] == [11, 12]
    assert kw['msg'] == (f'Model swap: {box["displayTitle"]} XD-S to XD; '
                         f'unplugged 2 screen ports')


# ── The general rule: boxes are the + Box list behind their sender ──────

@pytest.mark.parametrize('unit', ['brompton-sx40', 'brompton-sq200'])
@pytest.mark.parametrize('a,b', list(itertools.permutations(XD_FAMILY, 2)))
def test_every_xd_family_box_can_become_any_other(client, unit, a, b):
    if unit == 'brompton-sq200':
        pid, cid = _sq200(client, [a])
    else:
        pid, cid = _unit(client, unit)
        for box in _res_card(client, cid)['cvts']:
            _ok(client.delete(f'/api/processors/{pid}/cvts/{box["id"]}'))
        _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                        json={'deviceId': a, 'pair': False}), 201)
    box = _res_card(client, cid)['cvts'][0]['id']
    models = _models(client, pid, box)
    assert models[a]['current']
    assert set(XD_FAMILY) - {a} <= _offered(models), models
    # Brompton boxes only: no NovaStar or Megapixel box is listed
    assert {catalog.get_device(i)['vendor'] for i in models} == {'Brompton'}
    _ok(_swap(client, pid, b, box))
    assert _res_card(client, cid)['cvts'][0]['deviceId'] == b
    assert _res_card(client, cid)['cvts'][0]['id'] == box


def _novastar_senders():
    """Every NovaStar unit or card with trunks, as (processor, card) device
    ids to build it from."""
    out = []
    for d in catalog.devices('processor'):
        if d.get('vendor') == 'NovaStar' and d.get('trunks') \
                and not catalog.is_chassis(d):
            out.append((d['id'], None))
    for d in catalog.devices('card'):
        if d.get('vendor') == 'NovaStar' and d.get('trunks'):
            chassis = next(c for c in catalog.devices('processor')
                           if d.get('family') in (c.get('accepts') or []))
            out.append((chassis['id'], d['id']))
    return out


def _addable(card_raw):
    """What + Box offers on the empty card: a box on all its inputs, or on
    one where its sheet documents one (the CVT4K-S's "1 OPT" offer)."""
    empty = dict(card_raw, cvts=[])
    return {d['id'] for d in catalog.devices('cvt')
            if catalog.can_add_cvt(empty, d['id'])[0]
            or (catalog.single_input(d)
                and catalog.can_add_cvt(empty, d['id'], 1)[0])}


@pytest.mark.parametrize('proc_id,card_id', _novastar_senders())
def test_a_novastar_box_offers_exactly_what_plus_box_offers(client, proc_id,
                                                            card_id):
    """For every NovaStar sender and every box that goes on it alone, the
    models offered are every other box the + Box list offers on that
    sender (can_add_cvt on the empty card: rate, vendor and, where the
    fiber converters are in the catalog, NovaStar's combination table)."""
    st = _ok(client.post('/api/processors', json={'deviceId': proc_id}), 201)
    pid = st['processors'][-1]['id']
    if card_id:
        st = _ok(client.put(f'/api/processors/{pid}/slots/0',
                            json={'deviceId': card_id}))
    raw = st['processors'][-1]['slots'][0]['card']
    cid = raw['id']
    addable = _addable(raw)
    assert addable, f'nothing goes on {card_id or proc_id}'
    for a in sorted(addable):
        for box in _res_card(client, cid)['cvts']:
            _ok(client.delete(f'/api/processors/{pid}/cvts/{box["id"]}'))
        resp = client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                           json={'deviceId': a, 'pair': False})
        if resp.status_code == 400:
            resp = client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                               json={'deviceId': a, 'pair': False,
                                     'inputs': 1})
        _ok(resp, 201)
        box = _res_card(client, cid)['cvts'][0]['id']
        models = _models(client, pid, box)
        assert _offered(models) == addable - {a}, (a, models)
        # whatever is listed and not offered is greyed for its rate or room
        for m in models.values():
            if m['reason']:
                assert ' box, this ' in m['reason'] \
                    or m['reason'].startswith('Needs '), m


def test_a_40g_card_greys_the_10g_boxes_and_refuses_them(client):
    st = _ok(client.post('/api/processors',
                         json={'deviceId': 'novastar-mx6000-pro'}), 201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/0',
                        json={'deviceId': 'novastar-card-mx-1x40g'}))
    cid = st['processors'][-1]['slots'][0]['card']['id']
    _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                    json={'deviceId': 'novastar-cvt8-5g', 'pair': False}), 201)
    box = _res_card(client, cid)['cvts'][0]['id']
    models = _models(client, pid, box)
    assert models[CVT10]['reason'] == '10G box, this card is 40G'
    resp = _swap(client, pid, CVT10, box)
    assert resp.status_code == 400
    assert _res_card(client, cid)['cvts'][0]['deviceName'] == 'CVT8-5G'


def test_another_vendors_box_is_refused(client):
    pid, cid = _unit(client, UHD_JR)
    _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                    json={'deviceId': CVT10, 'pair': False}), 201)
    box = _res_card(client, cid)['cvts'][0]['id']
    assert XD not in _models(client, pid, box)
    assert _swap(client, pid, XD, box).status_code == 400


@pytest.mark.skipif(catalog.get_device(UHD_JR_CONVERTER) is None,
                    reason='the processors working as fiber converters '
                           '(wip/fiber-converter-mode) are not in the '
                           'catalog yet')
def test_a_cvt4k_on_a_uhd_jr_can_become_a_uhd_jr_fiber_converter(client):
    """The owner's own example, and the table's other half: a converter
    NovaStar does not list behind the UHD Jr is not listed at all."""
    pid, cid = _unit(client, UHD_JR)
    _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                    json={'deviceId': CVT4K, 'pair': False}), 201)
    wall = _layer(client, 'WALL')
    _place(client, wall, 'WALL', cid, 1, 16)
    before = _pins(client)
    box = _res_card(client, cid)['cvts'][0]['id']
    models = _models(client, pid, box)
    assert UHD_JR_CONVERTER in _offered(models)
    unlisted = [d['id'] for d in catalog.devices('cvt')
                if (d.get('converterPorts') or {})
                and not (d['converterPorts'].get(UHD_JR) or [])]
    for device_id in unlisted:
        assert device_id not in models, device_id
    _ok(_swap(client, pid, UHD_JR_CONVERTER, box))
    assert _pins(client) == before


# ── The general rule: processors the screens may map to ────────────────

@pytest.mark.parametrize('start,platform', [
    (UHD_JR, LEGACY), ('brompton-s8', 'brompton'),
    ('novastar-mx40-pro', 'novastar-coex-1g'), ('megapixel-helios-jr',
                                                'megapixel-1g')])
def test_a_processor_offers_every_model_its_screens_may_map_to(client, start,
                                                               platform):
    pid, cid = _unit(client, start)
    wall = _layer(client, 'WALL', platform)
    _place(client, wall, 'WALL', cid, 1, 1, platform)
    models = _models(client, pid)
    want = {d['id'] for d in catalog.devices('processor')
            if not catalog.is_chassis(d) and d['id'] != start
            and (assignment.accepted_platforms(d['id']) is None
                 or platform in assignment.accepted_platforms(d['id']))}
    assert _offered(models) == want
    assert not any(catalog.is_chassis(catalog.get_device(i)) for i in models)


def test_a_chassis_becomes_a_chassis_and_unplugs_the_slots_it_lacks(client):
    st = _ok(client.post('/api/processors', json={'deviceId': 'novastar-h9'}),
             201)
    pid = st['processors'][-1]['id']
    card16 = 'novastar-card-h-16xrj45-2xfiber'
    for slot in (0, 4):
        st = _ok(client.put(f'/api/processors/{pid}/slots/{slot}',
                            json={'deviceId': card16}))
    cards = [s['card']['id'] for s in st['processors'][-1]['slots'] if s['card']]
    wall = _layer(client, 'WALL')
    _place(client, wall, 'WALL', cards[1], 1, 6)
    models = _models(client, pid)
    assert all(catalog.is_chassis(catalog.get_device(i)) for i in models)
    body = _ok(_swap(client, pid, 'novastar-h5'))
    assert body['note'] == ('Swapped H9 to H5. Card 5 was unplugged: WALL '
                            'ports 1-6. Place them again.')
    raw = _raw_proc(client, pid)
    assert [s['index'] for s in raw['slots']] == [0, 1, 2]
    assert raw['slots'][0]['card']['id'] == cards[0]
    assert _pins(client) == []


def test_a_model_that_takes_no_boxes_says_its_boxes_were_removed(client):
    """An SX40 made an M2 (1.7.0 QA): the M2 has no trunks, so its XDs
    are not waiting to be placed again. The note says they were removed,
    never "Place them again"."""
    pid, cid = _unit(client, 'brompton-sx40', 'SX')
    titles = [b['displayTitle'] for b in _res_card(client, cid)['cvts']]
    assert len(titles) == 4
    body = _ok(_swap(client, pid, 'brompton-m2'))
    assert body['note'] == (f'Swapped SX to M2. The M2 takes no boxes, so '
                            f'{titles[0]}, {titles[1]}, {titles[2]} and '
                            f'{titles[3]} were removed.')
    assert 'again' not in body['note']
    assert _res_card(client, cid)['cvts'] == []


def test_one_box_on_a_model_with_no_boxes_reads_was_removed(client):
    pid, cid = _unit(client, 'brompton-sx40', 'SX')
    boxes = _res_card(client, cid)['cvts']
    for box in boxes[1:]:
        _ok(client.delete(f'/api/processors/{pid}/cvts/{box["id"]}'))
    body = _ok(_swap(client, pid, 'brompton-s8'))
    assert body['note'] == (f'Swapped SX to S8. The S8 takes no boxes, so '
                            f'{boxes[0]["displayTitle"]} was removed.')


def test_a_box_the_new_model_could_take_another_of_keeps_place_them_again(
        client):
    """A CVT10 on a UHD Jr, the unit made a CX80 Pro: its trunks are 40G,
    so the 10G box goes, but a 40G box could go in its place, and the note
    keeps asking for it to be placed again."""
    pid, cid = _unit(client, UHD_JR, 'JR')
    _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                    json={'deviceId': CVT10, 'pair': False}), 201)
    title = _res_card(client, cid)['cvts'][0]['displayTitle']
    body = _ok(_swap(client, pid, 'novastar-cx80-pro'))
    assert body['note'] == (f'Swapped JR to CX80 Pro. Box {title} was '
                            f'unplugged. Place them again.')


# ── Over the new model's limits: warned first (owner, 2026-12-02) ───────
#
# "warn first then have to click allow or cancel": POST .../model/check
# lists, one plain line each, what the new model would be past - its
# canvas, a box's link cap - off the screens the page sends measured the
# way a placement sends them (portRects, portPixels). Read-only; the PUT
# is unchanged. Only limits the catalog documents are ever named.

S8, S4, SX40, SQ200 = ('brompton-s8', 'brompton-s4', 'brompton-sx40',
                       'brompton-sq200')
S4_TAKES = '1920 x 1080, 1080 x 1920, 1600 x 1200, 2880 x 720 or 720 x 2880'


def _check(client, pid, device, screens, box=None):
    url = (f'/api/processors/{pid}/cvts/{box}/model/check' if box
           else f'/api/processors/{pid}/model/check')
    return client.post(url, json={'deviceId': device, 'screens': screens})


def _measured(lid, name, rects, ull=False):
    return [{'layerId': lid, 'name': name, 'ports': len(rects),
             'platform': 'brompton', 'portRects': rects, 'lowLatency': ull}]


def _s8_with_a_wide_screen(client):
    """An S8 carrying SR CENTER on port 1, 3000 x 150 px."""
    pid, cid = _unit(client, S8, 'FOH')
    lid = _layer(client, 'SR CENTER', 'brompton')
    _place(client, lid, 'SR CENTER', cid, 1, 1, 'brompton')
    return pid, cid, lid, _measured(lid, 'SR CENTER', [[0, 0, 3000, 150]])


def test_a_swap_past_the_new_canvas_lists_the_screen_and_the_figures(client):
    pid, _cid, _lid, screens = _s8_with_a_wide_screen(client)
    assert S4 in _offered(_models(client, pid))
    before = copy.deepcopy(client.get('/api/project').get_json())
    body = _ok(_check(client, pid, S4, screens))
    assert body == {'over': [f'SR CENTER: canvas 3000 x 150, the S4 takes '
                             f'{S4_TAKES}.'], 'to': 'S4'}
    # read-only: the check changed nothing
    assert client.get('/api/project').get_json() == before
    assert _raw_proc(client, pid)['deviceId'] == S8


def test_a_swap_within_the_new_canvas_lists_nothing(client):
    pid, _cid, _lid, screens = _s8_with_a_wide_screen(client)
    assert _ok(_check(client, pid, SX40, screens))['over'] == []


def test_without_measured_screens_nothing_is_over(client):
    pid, _cid, lid, _screens = _s8_with_a_wide_screen(client)
    assert _ok(_check(client, pid, S4, []))['over'] == []
    bare = [{'layerId': lid, 'name': 'SR CENTER', 'ports': 1,
             'platform': 'brompton'}]
    assert _ok(_check(client, pid, S4, bare))['over'] == []


def test_a_model_with_no_published_canvas_is_never_warned(client):
    """NovaStar publishes no canvas in the catalog: no figure, no warning
    (no hardware assumptions)."""
    pid, cid = _unit(client, UHD_JR, 'FOH')
    lid = _layer(client, 'WALL')
    _place(client, lid, 'WALL', cid, 1, 2)
    wide = [{'layerId': lid, 'name': 'WALL', 'ports': 2,
             'portRects': [[0, 0, 8000, 500], [0, 500, 8000, 1000]]}]
    assert _ok(_check(client, pid, MCTRL4K, wide))['over'] == []


def test_the_canvas_is_measured_on_the_ports_the_new_model_keeps(client):
    """Screens on ports 1 and 8 of an S8: the S4 has four ports, so port 8
    is unplugged by the swap and its rect is not on the new canvas. On
    ports 1 and 2 the span is both."""
    rects = {'A': [[0, 0, 1000, 500]], 'B': [[3000, 0, 4000, 500]]}
    for b_port, want in ((8, []), (2, [
            f'A and B: canvas 4000 x 500, the S4 takes {S4_TAKES}.'])):
        pid, cid = _unit(client, S8, f'FOH {b_port}')
        a = _layer(client, 'A', 'brompton')
        b = _layer(client, 'B', 'brompton')
        _place(client, a, 'A', cid, 1, 1, 'brompton')
        _place(client, b, 'B', cid, b_port, b_port, 'brompton')
        screens = (_measured(a, 'A', rects['A'])
                   + _measured(b, 'B', rects['B']))
        assert _ok(_check(client, pid, S4, screens))['over'] == want


def test_low_latency_is_said_with_the_lower_canvas(client):
    pid, cid = _unit(client, S8, 'FOH')
    lid = _layer(client, 'SL', 'brompton')
    _place(client, lid, 'SL', cid, 1, 1, 'brompton')
    screens = _measured(lid, 'SL', [[0, 0, 3000, 2100]], ull=True)
    assert _ok(_check(client, pid, SX40, screens))['over'] == [
        'SL: canvas 3000 x 2100, with low latency on, the SX40 takes up to '
        '4094 wide and 2047 tall within 9,000,000 px.']


def test_the_canvas_words_for_each_published_shape():
    import model_swap
    take = model_swap.canvas_takes_text
    assert take(catalog.canvas_spec(catalog.get_device(S4))) == S4_TAKES
    assert take(catalog.canvas_spec(catalog.get_device(S8))) == (
        '4096 x 2160, or up to 4094 wide and 4095 tall within 9,000,000 px')
    assert take(catalog.canvas_spec(catalog.get_device(SQ200))) == (
        'up to 65,535 wide or tall')


def test_the_link_cap_line_names_the_screens_the_box_and_the_figures():
    import model_swap
    rec = {'title': 'XD-S A', 'rate': '10G', 'load': 6_400_000,
           'cap': 5_250_000, 'settings': (8, 60, False),
           'screens': ['SL', 'SR']}
    assert model_swap._link_line(rec) == (
        'SL and SR on box XD-S A: 6.4M px, its 10G link takes up to 5.25M '
        'px at 8-bit 60 Hz.')


def test_a_box_swap_that_leaves_a_link_no_fuller_is_not_warned(client):
    """A box already past its QD-S link: a swap that only unplugs ports
    makes it no worse, so it is not warned (a placement's own rule)."""
    pid, cid = _sq200(client, [XD_S])
    box = _res_card(client, cid)['cvts'][0]['id']
    sl = _layer(client, 'SL', 'brompton')
    _place(client, sl, 'SL', cid, 1, 12, 'brompton')
    screens = [{'layerId': sl, 'name': 'SL', 'ports': 12,
                'platform': 'brompton', 'portPixels': [525000] * 12,
                'bitDepth': 8, 'frameRate': 60}]
    loads = assignment.link_loads(
        client.get('/api/processors').get_json()['processors'], screens,
        client.get('/api/project').get_json()[assignment.STATE_KEY])
    assert loads[box]['load'] > loads[box]['cap']
    assert loads[box]['screens'] == ['SL']
    assert _ok(_check(client, pid, XD, screens, box))['over'] == []


def test_the_check_refuses_what_the_swap_refuses(client):
    pid, cid = _sq200(client, [XD_S])
    box = _res_card(client, cid)['cvts'][0]['id']
    sl = _layer(client, 'SL')
    _place(client, sl, 'SL', cid, 1, 12)
    _layer_raw(sl)['locked'] = True
    resp = _check(client, pid, XD, [], box)
    assert resp.status_code == 409
    assert resp.get_json() == {'error': 'SL is locked. Unlock it to change '
                                        'it.', 'locked': True}
    assert _check(client, pid, XD_S, [], box).status_code == 400
    assert _check(client, 'nope', XD, []).status_code == 404

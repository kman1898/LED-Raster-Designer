"""A HELIOS Standard 8K drives 12 ports on every RS12 it feeds, up to 96.

The catalog's 8 for the 8K is its fiber OUTPUTS - "8x 10Gb fiber SFP+,
each feeding an RS12 that fans out to 12 copper ports" - and the source
table counts Megapixel at that tier. Read as a port ceiling, it stopped an
8K at 8 ports: one RS12 listed 12 sockets and a 12-port wall placed 8 of
them. The owner, 2026-12-19: "Fix it". So:

* the catalog count stays the catalog's (port_capacity, 8), and the ports
  the unit drives are every output times the ports each carries
  (port_limit / drive_count, `countsOutputs`): 8 x 12 = 96;
* one RS12 places a 12-port wall whole; eight give 96; a ninth box has no
  output to plug into and is refused;
* the 1:1 backup check and the per-port backup pick read the same 96;
* a show saved under the old cap opens with every box numbered as it was
  and every port placed where it was. It only gains room.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_helios_drive_limit.py
"""

import copy
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import port_assignment as assignment  # noqa: E402
import processor_catalog as catalog  # noqa: E402

HELIOS_8K = 'megapixel-helios-8k'
RS12 = 'megapixel-rs12'


# ── helpers ───────────────────────────────────────────────────────────────

def add_layer(client, name):
    resp = client.post('/api/layer/add', json={
        'name': name, 'columns': 4, 'rows': 3,
        'cabinet_width': 200, 'cabinet_height': 200})
    assert resp.status_code in (200, 201), resp.get_data(as_text=True)
    return str(resp.get_json()['id'])


def add_8k(client):
    resp = client.post('/api/processors', json={'deviceId': HELIOS_8K})
    assert resp.status_code == 201, resp.get_data(as_text=True)
    proc = resp.get_json()['resolved'][-1]
    return proc['id'], proc['slots'][0]['card']['id']


def add_box(client, pid, cid):
    return client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                       json={'deviceId': RS12})


def the_card(client, cid):
    for proc in client.get('/api/processors').get_json()['resolved']:
        for slot in proc['slots']:
            if slot['card'] and slot['card']['id'] == cid:
                return proc, slot['card']
    raise AssertionError(f'no card {cid}')


def screens(lid, n):
    return [{'layerId': lid, 'name': 'WALL', 'ports': n,
             'platform': 'megapixel-1g'}]


def place(client, lid, cid, n, last=None):
    body = {'layerId': lid, 'cardId': cid, 'screens': screens(lid, n)}
    if last is not None:
        body['lastPort'] = last
    resp = client.post('/api/port-assignments/place-overflow', json=body)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    return resp.get_json()['resolution']


def resolve(client, lid, n):
    resp = client.post('/api/port-assignments/resolve',
                       json={'screens': screens(lid, n)})
    assert resp.status_code == 200, resp.get_data(as_text=True)
    return resp.get_json()['resolution']


def wall(res, lid):
    scr = next(s for s in res['screens'] if s['layerId'] == lid)
    return [p['port'] for p in scr['ports']], scr['unplaced']


def kinds(res):
    return [i['kind'] for i in res.get('issues') or []]


def pins(client):
    state = client.get('/api/project').get_json().get(assignment.STATE_KEY)
    return sorted((p['layerId'], p['index'], p['port'])
                  for p in (state or {}).get('pins') or [])


def numbering(card):
    return {b['id']: [p['number'] for p in b['ports']] for b in card['cvts']}


def old_catalog():
    """The catalog as it was before the fix: the 8K's count read as ports."""
    cat = copy.deepcopy(catalog.load_catalog())
    for d in cat['devices']:
        d.pop('countsOutputs', None)
    return cat


# ── The count ─────────────────────────────────────────────────────────────

def test_the_8k_drives_eight_outputs_of_twelve():
    device = catalog.get_device(HELIOS_8K)
    assert catalog.counts_outputs(device)
    # the catalog's own number, as the source table states it, is unchanged
    assert catalog.port_capacity(HELIOS_8K)['count'] == 8
    assert catalog.port_limit(HELIOS_8K)['count'] == 96
    assert catalog.drive_count(device, None) is None
    # only a device whose count is its outputs is read this way
    flagged = [d['id'] for d in catalog.devices() if d.get('countsOutputs')]
    assert flagged == [HELIOS_8K, 'megapixel-helios-4k'], flagged
    assert catalog.port_limit('megapixel-helios-4k')['count'] == 24
    for device_id in ('brompton-sx40', 'novastar-card-h-4xfiber',
                      'novastar-mx40-pro', 'megapixel-helios-jr',
                      RS12):
        assert (catalog.port_limit(device_id)['count']
                == catalog.port_capacity(device_id)['count']), device_id


# ── One RS12, eight, a ninth ─────────────────────────────────────────────

def test_one_rs12_places_a_12_port_wall_whole(client):
    lid = add_layer(client, 'WALL')
    pid, cid = add_8k(client)
    assert add_box(client, pid, cid).status_code == 201
    _proc, card = the_card(client, cid)
    assert [p['number'] for p in card['ports']] == list(range(1, 13))
    assert not any(p['beyondCeiling'] for p in card['ports'])
    assert card['ceiling'] == 12 and card['modeCeiling'] == 96
    assert card['over'] is False and card['shortfall'] is None

    res = place(client, lid, cid, 12)
    assert wall(res, lid) == (list(range(1, 13)), [])
    assert 'overflow' not in kinds(res), res.get('issues')
    summary = next(c for c in res['cards'] if c['cardId'] == cid)
    assert summary['capacity'] == 12 and summary['taken'] == 12


def test_eight_rs12s_give_96_and_a_ninth_is_refused(client):
    lid = add_layer(client, 'WALL')
    pid, cid = add_8k(client)
    for _ in range(8):
        resp = add_box(client, pid, cid)
        assert resp.status_code == 201, resp.get_data(as_text=True)
    proc, card = the_card(client, cid)
    assert [p['number'] for p in card['ports']] == list(range(1, 97))
    assert [b['firstPort'] for b in card['cvts']] == \
        [1, 13, 25, 37, 49, 61, 73, 85]
    assert card['ceiling'] == 96 and proc['ceiling'] == 96
    assert card['trunksFree'] == 0 and card['over'] is False

    resp = add_box(client, pid, cid)
    assert resp.status_code == 400
    assert resp.get_json()['error'] == (
        'All 8 trunks on HELIOS Standard 8K / 8K Extreme are used. Remove a '
        'box before adding another.')
    assert len(the_card(client, cid)[1]['cvts']) == 8

    res = place(client, lid, cid, 96)
    assert wall(res, lid) == (list(range(1, 97)), [])
    assert 'overflow' not in kinds(res), res.get('issues')


# ── The backup checks read the same count ────────────────────────────────

def test_the_backup_checks_read_96(client):
    a_pid, a_cid = add_8k(client)
    b_pid, b_cid = add_8k(client)
    client.put(f'/api/processors/{a_pid}', json={'redundancy': True})
    # two 8Ks match port for port, at 96
    resp = client.put(f'/api/processors/{a_pid}/cards/{a_cid}',
                      json={'backupCardId': b_cid})
    assert resp.status_code == 200, resp.get_data(as_text=True)
    client.put(f'/api/processors/{a_pid}/cards/{a_cid}',
               json={'backupCardId': ''})
    # an SX40 is 40, and the refusal says 96
    resp = client.post('/api/processors', json={'deviceId': 'brompton-sx40'})
    sx_cid = resp.get_json()['resolved'][-1]['slots'][0]['card']['id']
    resp = client.put(f'/api/processors/{a_pid}/cards/{a_cid}',
                      json={'backupCardId': sx_cid})
    assert resp.status_code == 400
    why = resp.get_json()['error']
    assert 'has 40 ports' in why and 'has 96' in why, why
    # a hand-picked backup port is checked against 96, not 8
    client.put(f'/api/processors/{a_pid}/cards/{a_cid}',
               json={'redundancyMode': 'manual'})
    resp = client.put(f'/api/processors/{a_pid}/cards/{a_cid}/ports/1',
                      json={'backup': {'cardId': b_cid, 'port': 97}})
    assert resp.status_code == 400
    assert resp.get_json()['error'] == (
        'HELIOS Standard 8K / 8K Extreme has 96 ports, so there is no '
        'port 97 on it.'), resp.get_json()
    resp = client.put(f'/api/processors/{a_pid}/cards/{a_cid}/ports/1',
                      json={'backup': {'cardId': b_cid, 'port': 9}})
    assert 'has 8 ports' not in resp.get_data(as_text=True)


# ── A show saved under the old cap ───────────────────────────────────────

def test_an_old_8k_show_opens_unchanged_and_only_gains_room(
        client, monkeypatch):
    real = catalog.load_catalog()
    monkeypatch.setattr(catalog, '_catalog_cache', old_catalog())
    lid = add_layer(client, 'WALL')
    pid, cid = add_8k(client)
    for _ in range(3):
        assert add_box(client, pid, cid).status_code == 201
    # the middle box goes: the third holds its trunk
    middle = the_card(client, cid)[1]['cvts'][1]['id']
    assert client.delete(
        f'/api/processors/{pid}/cvts/{middle}').status_code == 200
    res = place(client, lid, cid, 12)
    placed_before, unplaced_before = wall(res, lid)
    assert placed_before == list(range(1, 9)) + [None] * 4, placed_before
    assert unplaced_before == [8, 9, 10, 11]
    _proc, card = the_card(client, cid)
    numbers_before = numbering(card)
    pins_before = pins(client)
    saved = client.get('/api/project').get_json()

    # the same file opens under the fix
    monkeypatch.setattr(catalog, '_catalog_cache', real)
    resp = client.put('/api/project', json=saved)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    _proc, card = the_card(client, cid)
    assert numbering(card) == numbers_before, 'a saved box was renumbered'
    assert pins(client) == pins_before, 'a placed port moved'
    placed_after, _unplaced = wall(resolve(client, lid, 12), lid)
    for i, port in enumerate(placed_before):
        if port is not None:
            assert placed_after[i] == port, (i, placed_before, placed_after)
    # and the four the cap left out now have room
    res = place(client, lid, cid, 12)
    placed, unplaced = wall(res, lid)
    assert unplaced == [], res.get('issues')
    assert placed[:8] == placed_before[:8]
    assert 'overflow' not in kinds(res)

"""The HELIOS Standard 4K has two fiber outputs.

Megapixel HELIOS brochure 2025 p.11, 4K Pre-Configured Kits: "OUTPUTS
2 x 10Gb Fiber SFP+". Each output goes straight to one RS12 / MSM4214X,
and the kit ships two MSM4214X switches. The 2023 spec sheet p.2 said 3;
the owner settled it on 2026-12-19: "Add 2 fiber outputs".

So the 4K is modeled the way the HELIOS Standard 8K is - trunks with 12
ports each, box-fed - with two trunks:

* it counts 2 fiber outputs, named the way the 8K's are (no trunkWord on
  either: a word there would rename the 8K's outputs in saved shows);
* an RS12 goes on behind it and brings its 12 sockets, a second brings
  13-24, and a third has nothing to plug into and is refused;
* a show saved before - with the count unsettled, the 2025 count or the
  2023 sheet's 3 picked - opens with its unit, its name and its (empty)
  port list as they were, reading the settled 2.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_helios_4k_fiber.py
"""

import copy
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import processor_catalog as catalog  # noqa: E402

HELIOS_4K = 'megapixel-helios-4k'
HELIOS_8K = 'megapixel-helios-8k'
RS12 = 'megapixel-rs12'


def add_processor(client, device_id):
    resp = client.post('/api/processors', json={'deviceId': device_id})
    assert resp.status_code == 201, resp.get_data(as_text=True)
    return resp.get_json()


def only_card(state):
    assert len(state['resolved']) == 1, state['resolved']
    proc = state['resolved'][0]
    return proc, proc['slots'][0]['card']


def add_box(client, pid, cid, device_id=RS12):
    return client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                       json={'deviceId': device_id})


def sockets(card):
    return [p['number'] for p in card['ports']]


# ── The catalog ───────────────────────────────────────────────────────────

def test_the_4k_counts_two_fiber_outputs_the_way_the_8k_counts_eight():
    four = catalog.get_device(HELIOS_4K)
    eight = catalog.get_device(HELIOS_8K)
    assert (four['trunks'], four['portsPerTrunk']) == (2, 12)
    assert eight['portsPerTrunk'] == four['portsPerTrunk']
    assert four['requiresDistribution'] is True
    assert catalog.is_box_fed(four)
    # the fields the 8K does not carry, the 4K does not either
    for key in ('trunkWord', 'defaultCvt', 'trunkRate'):
        assert key not in four and key not in eight, key
    # outputs named the way the 8K's have always been named
    assert [catalog._trunk_title(four, None, i) for i in range(2)] == \
        ['trunk A', 'trunk B']
    assert catalog._trunk_title(eight, None, 7) == 'trunk H'
    # the settled count, cited, and read as outputs: 2 x 12 = 24 ports
    assert catalog.port_capacity(HELIOS_4K)['count'] == 2
    assert catalog.counts_outputs(four)
    assert catalog.port_limit(HELIOS_4K)['count'] == 24
    assert 'HELIOS brochure 2025 p.11' in four['modesNote']


def test_an_rs12_goes_on_a_4k_and_other_vendors_boxes_do_not():
    card = catalog.new_card(HELIOS_4K, 't1', fixed=True)
    assert catalog.can_add_cvt(card, RS12) == (True, '')
    ok, why = catalog.can_add_cvt(card, 'novastar-cvt10')
    assert not ok and 'own vendor' in why, why
    # a fresh 4K arrives bare, like the 8K: the catalog names no default box
    proc = catalog.new_processor(HELIOS_4K, 9)
    assert proc['slots'][0]['card']['cvts'] == []


# ── Boxes behind it ──────────────────────────────────────────────────────

def test_two_rs12s_bring_24_sockets_and_a_third_is_refused(client):
    state = add_processor(client, HELIOS_4K)
    proc, card = only_card(state)
    pid, cid = proc['id'], card['id']
    assert card['boxFed'] is True
    assert card['trunks'] == 2 and card['portsPerTrunk'] == 12
    assert card['trunksFree'] == 2
    assert card['cvts'] == [] and sockets(card) == []

    resp = add_box(client, pid, cid)
    assert resp.status_code == 201, resp.get_data(as_text=True)
    _proc, card = only_card(resp.get_json())
    assert len(card['cvts']) == 1
    assert sockets(card) == list(range(1, 13))
    assert [p['number'] for p in card['cvts'][0]['ports']] == \
        list(range(1, 13))

    resp = add_box(client, pid, cid)
    assert resp.status_code == 201, resp.get_data(as_text=True)
    proc, card = only_card(resp.get_json())
    assert len(card['cvts']) == 2
    assert sockets(card) == list(range(1, 25))
    assert [p['number'] for p in card['cvts'][1]['ports']] == \
        list(range(13, 25))
    assert card['trunksFree'] == 0
    # every one of the 24 is a port the unit drives
    assert not any(p['beyondCeiling'] for p in card['ports'])
    assert card['ceiling'] == 24 and proc['ceiling'] == 24
    assert card['over'] is False
    lid = client.post('/api/layer/add', json={
        'name': 'WALL', 'columns': 6, 'rows': 4, 'cabinet_width': 200,
        'cabinet_height': 200}).get_json()['id']
    resp = client.post('/api/port-assignments/place-overflow', json={
        'layerId': str(lid), 'cardId': cid,
        'screens': [{'layerId': str(lid), 'name': 'WALL', 'ports': 24,
                     'platform': 'megapixel-1g'}]})
    assert resp.status_code == 200, resp.get_data(as_text=True)
    res = resp.get_json()['resolution']
    wall = next(s for s in res['screens'] if s['layerId'] == str(lid))
    assert [p['port'] for p in wall['ports']] == list(range(1, 25))
    assert wall['unplaced'] == []
    assert 'overflow' not in [i['kind'] for i in res.get('issues') or []]

    resp = add_box(client, pid, cid)
    assert resp.status_code == 400
    assert resp.get_json()['error'] == (
        'Both trunks on HELIOS Standard 4K are used. Remove a box before '
        'adding another.')
    _proc, card = only_card(client.get('/api/processors').get_json())
    assert len(card['cvts']) == 2 and sockets(card) == list(range(1, 25))


# ── Shows saved before ───────────────────────────────────────────────────

@pytest.mark.parametrize('saved_mode', [None, 'docs-2025', 'sheet-2023'])
def test_an_old_show_with_a_4k_opens_unchanged(client, saved_mode):
    """Before 2026-12-19 a 4K had no trunks, so no box could go on it and
    its port list was always empty. A show saved then - its count left
    unsettled, or set to either document's - opens through the file-load
    funnel with the unit, its name and that empty list as they were, and
    reads the settled 2 (the 2023 sheet's id is an alias of it)."""
    add_processor(client, HELIOS_4K)
    project = client.get('/api/project').get_json()
    proc = project['processors'][0]
    proc['name'] = 'FOH 4K'
    proc['slots'][0]['card']['mode'] = saved_mode
    saved = copy.deepcopy(proc)
    resp = client.put('/api/project', json=project)
    assert resp.status_code == 200, resp.get_data(as_text=True)

    raw = client.get('/api/project').get_json()['processors'][0]
    assert raw['id'] == saved['id'] and raw['name'] == 'FOH 4K'
    assert raw['deviceId'] == HELIOS_4K
    card = raw['slots'][0]['card']
    assert card['id'] == saved['slots'][0]['card']['id']
    assert card['cvts'] == []
    assert card.get('mode') == (None if saved_mode is None else 'docs-2025')

    proc, card = only_card(client.get('/api/processors').get_json())
    assert proc['ceilingKnown'] is True
    assert sockets(card) == [] and card['cvts'] == []
    assert card['trunks'] == 2
    # and the old unit now takes its RS12
    resp = add_box(client, proc['id'], card['id'])
    assert resp.status_code == 201, resp.get_data(as_text=True)
    assert sockets(only_card(resp.get_json())[1]) == list(range(1, 13))

"""HELIOS switches, 20G and the pixel limits.

What Megapixel publishes, and what the app does with it:

* THE SWITCHES. Behind a HELIOS go the RS12 / MSM4214X (12 ports) and the
  older 8-port GSM4210P - the two switches the release notes give
  firmware for ("M4200 (GSM4210P) Switch", "M4250 (MSM4214X) Switch").
  No HELIOS starts with a box: the add opens the picker (owner,
  2026-12-20: "we need to be given the option of what's available").
* 20G, PER SWITCH. HELIOS Release Notes v24.03.0 p.13: "Connect an
  additional 10G link to a M4250 switch to get twice the bandwidth" and
  "ports 1-6 using the first 10G link and ports 7-12 using the second".
  An RS12 is "10G (one fiber)" by default and "20G (two fibers)" when set:
  it then takes two HELIOS outputs and has two fiber links. "NOT available
  with the older 8-port M4200 switches", so the GSM4210P has no setting.
  A box saved before reads 10G.
* THE LINK. Each 10G link carries 10 x the HELIOS 1G per-port figure at
  the screen's bit depth and frame rate (System Capacity Basics: "485,000
  (1 Gb/s link) x 10 (fiber link is 10 Gb/s) = 4,850,000"), never more
  than 8.5M ("Pixel max bandwidth limit capped to 8.5M pixels per 10G
  link"). A 10G switch is one link; a 20G switch's ports 1-6 and 7-12 are
  each a link.
* THE TOTAL. A HELIOS 8K processes "35M pixels" (Quickstart 2024-10-18
  p.15), and a HELIOS 4K "Up to 4K (4096 x 2160)" (brochure 2025 p.11),
  8,847,360 pixels (owner, 2026-12-21). Both are held the same way.

Over a link or the total is REFUSED with the screens named, and said in
the red toast (`toast`), like the Brompton canvas. An edit that leaves an
already-over show no worse goes through, so an old show opens as it was.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_helios_20g_and_limits.py
"""

import copy
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import port_assignment as assignment  # noqa: E402
import processor_catalog as catalog  # noqa: E402
from conftest import open_app, replaces_show  # noqa: E402
from test_binder_fiber_drawings import PAGES_JS, _opts  # noqa: E402

HELIOS_8K = 'megapixel-helios-8k'
HELIOS_4K = 'megapixel-helios-4k'
RS12 = 'megapixel-rs12'
GSM = 'megapixel-gsm4210p'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── helpers ───────────────────────────────────────────────────────────────

def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def add_unit(client, device_id):
    st = _ok(client.post('/api/processors', json={'deviceId': device_id}), 201)
    proc = st['resolved'][-1]
    return proc['id'], proc['slots'][0]['card']['id']


def add_box(client, pid, cid, device_id=RS12, **body):
    return client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                       json=dict(body, deviceId=device_id))


def set_inputs(client, pid, box, n, screens=None):
    body = {'inputs': n}
    if screens is not None:
        body['screens'] = screens
    return client.put(f'/api/processors/{pid}/cvts/{box}', json=body)


def the_card(client, cid):
    for proc in client.get('/api/processors').get_json()['resolved']:
        for slot in proc['slots']:
            if slot['card'] and slot['card']['id'] == cid:
                return slot['card']
    raise AssertionError(f'no card {cid}')


def raw_box(client, box_id):
    for proc in client.get('/api/processors').get_json()['processors']:
        for slot in proc['slots']:
            for box in (slot.get('card') or {}).get('cvts') or []:
                if box['id'] == box_id:
                    return box
    raise AssertionError(f'no box {box_id}')


def screen(lid, name, pixels, bit=12, rate=50):
    return {'layerId': lid, 'name': name, 'ports': len(pixels),
            'portPixels': list(pixels), 'bitDepth': bit, 'frameRate': rate,
            'lowLatency': False, 'platform': 'megapixel-1g'}


def pins_on(cid, lid, ports):
    """Port i of the screen on card socket ports[i]."""
    return {'pins': [{'layerId': lid, 'index': i, 'cardId': cid, 'port': p}
                     for i, p in enumerate(ports)]}


def processors(client):
    return client.get('/api/project').get_json()['processors']


# ── 1. The switches and the starting boxes ───────────────────────────────

def test_the_switches_megapixel_supports_and_their_20g():
    rs12, gsm = catalog.get_device(RS12), catalog.get_device(GSM)
    # every Megapixel switch the picker can offer behind a HELIOS
    offered = sorted(d['id'] for d in catalog.devices('cvt')
                     if d.get('vendor') == 'Megapixel' and not d.get('legacy'))
    assert offered == [GSM, RS12]
    assert catalog.port_capacity(RS12)['count'] == 12
    assert catalog.port_capacity(GSM)['count'] == 8
    # the RS12: one fiber by default, two when set; ports split 6 and 6
    assert catalog.box_inputs_allowed(rs12) == (1, 2)
    assert catalog.default_inputs(rs12) == 1
    assert catalog.box_input_labels(rs12) == {
        1: '10G (one fiber)', 2: '20G (two fibers)'}
    assert rs12['portsPerInput'] == 6
    assert 'HELIOS_Release_Notes_v24.03.0.pdf' in rs12['inputsSource']
    # the GSM4210P: one fiber only, no setting
    assert catalog.box_inputs_allowed(gsm) == (1,)
    assert catalog.box_input_labels(gsm) is None
    assert 'NOT available with the older 8-port M4200' in gsm['inputsNote']
    # no HELIOS starts with a box: the add opens the picker
    for device_id in (HELIOS_8K, HELIOS_4K):
        assert 'defaultCvt' not in catalog.get_device(device_id)
        proc = catalog.new_processor(device_id, 7)
        assert proc['slots'][0]['card']['cvts'] == []
        card = catalog.new_card(device_id, 't', fixed=True)
        assert catalog.can_add_cvt(card, RS12) == (True, '')
        assert catalog.can_add_cvt(card, GSM) == (True, '')


def test_a_new_helios_arrives_bare_and_an_old_show_gains_no_box(client):
    pid, cid = add_unit(client, HELIOS_8K)
    assert the_card(client, cid)['cvts'] == []
    saved = client.get('/api/project').get_json()
    _ok(client.put('/api/project', json=saved))
    assert the_card(client, cid)['cvts'] == []


# ── 2. 20G per switch ────────────────────────────────────────────────────

def test_an_rs12_runs_on_one_fiber_until_set_to_two(client):
    pid, cid = add_unit(client, HELIOS_4K)
    resp = add_box(client, pid, cid)
    assert resp.status_code == 201, resp.get_data(as_text=True)
    box = the_card(client, cid)['cvts'][0]
    assert 'inputs' not in raw_box(client, box['id'])
    assert box['trunksIn'] == 1 and box['inputsDefault'] == 1
    assert box['inputLabels'] == {'1': '10G (one fiber)',
                                  '2': '20G (two fibers)'}
    assert box['fiberLinkKeys'] == ['p1']
    assert [p['number'] for p in box['ports']] == list(range(1, 13))
    assert the_card(client, cid)['trunksFree'] == 1

    # 20G: two of the 4K's outputs, two fiber links, the same 12 ports
    _ok(set_inputs(client, pid, box['id'], 2))
    assert raw_box(client, box['id'])['inputs'] == 2
    card = the_card(client, cid)
    box = card['cvts'][0]
    assert box['trunksIn'] == 2 and box['fiberLinkKeys'] == ['p1', 'p2']
    assert [p['number'] for p in box['ports']] == list(range(1, 13))
    assert card['trunksFree'] == 0
    # a 4K on one 20G switch has no output left
    resp = add_box(client, pid, cid)
    assert resp.status_code == 400
    assert 'Both trunks on HELIOS Standard 4K are used' in \
        resp.get_json()['error']
    # back to 10G drops the key: absent is the default
    _ok(set_inputs(client, pid, box['id'], 1))
    assert 'inputs' not in raw_box(client, box['id'])
    assert the_card(client, cid)['cvts'][0]['fiberLinkKeys'] == ['p1']


def test_20g_with_no_free_output_is_refused_and_the_8k_takes_four(client):
    pid, cid = add_unit(client, HELIOS_8K)
    for _ in range(8):
        assert add_box(client, pid, cid).status_code == 201
    boxes = [b['id'] for b in the_card(client, cid)['cvts']]
    resp = set_inputs(client, pid, boxes[0], 2)
    assert resp.status_code == 400
    assert resp.get_json()['error'] == (
        'RS12 / MSM4214X on 20G (two fibers) takes 2 outputs, and all 8 '
        'outputs on HELIOS Standard 8K / 8K Extreme are used. Remove a box '
        'or set another to 10G (one fiber) first.')
    assert 'inputs' not in raw_box(client, boxes[0])

    # four 20G switches fill an 8K: 48 ports, and a fifth box is refused
    pid, cid = add_unit(client, HELIOS_8K)
    for _ in range(4):
        resp = add_box(client, pid, cid, inputs=2)
        assert resp.status_code == 201, resp.get_data(as_text=True)
    card = the_card(client, cid)
    assert [b['trunksIn'] for b in card['cvts']] == [2, 2, 2, 2]
    assert [p['number'] for p in card['ports']] == list(range(1, 49))
    assert card['trunksFree'] == 0
    assert add_box(client, pid, cid).status_code == 400
    assert add_box(client, pid, cid, device_id=GSM).status_code == 400


def test_the_gsm4210p_has_no_20g(client):
    pid, cid = add_unit(client, HELIOS_8K)
    assert add_box(client, pid, cid, device_id=GSM).status_code == 201
    box = the_card(client, cid)['cvts'][0]
    assert box['singleInput'] is False and box['inputLabels'] is None
    resp = set_inputs(client, pid, box['id'], 2)
    assert resp.status_code == 400


def test_a_20g_switch_has_two_fiber_links_on_its_cable(client):
    pid, cid = add_unit(client, HELIOS_4K)
    resp = add_box(client, pid, cid, inputs=2)
    assert resp.status_code == 201, resp.get_data(as_text=True)
    box = the_card(client, cid)['cvts'][0]['id']
    st = _ok(client.post('/api/fiber-cables', json={
        'kind': 'tac', 'strands': 12, 'link': {'boxId': box, 'key': 'p1'}}),
        201)
    tac = st['fiberCables'][-1]['id']
    _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/p2',
                   json={'cable': tac}))
    links = raw_box(client, box)['fiberLinks']
    assert links['p1']['cable'] == tac and links['p2']['cable'] == tac
    assert links['p1']['strands'] == [1, 2]
    assert links['p2']['strands'] == [3, 4]
    # set back to 10G, the second fiber's link goes with it
    _ok(set_inputs(client, pid, box, 1))
    assert set(raw_box(client, box).get('fiberLinks') or {}) == {'p1'}


def test_an_old_show_reads_10g(client):
    pid, cid = add_unit(client, HELIOS_8K)
    for _ in range(2):
        add_box(client, pid, cid)
    saved = client.get('/api/project').get_json()
    for box in saved['processors'][-1]['slots'][0]['card']['cvts']:
        box.pop('inputs', None)
    _ok(client.put('/api/project', json=saved))
    card = the_card(client, cid)
    assert [b['trunksIn'] for b in card['cvts']] == [1, 1]
    assert [b['fiberLinkKeys'] for b in card['cvts']] == [['p1'], ['p1']]
    assert [p['number'] for p in card['ports']] == list(range(1, 25))
    assert all('inputs' not in b for b in
               client.get('/api/project').get_json()['processors'][-1]
               ['slots'][0]['card']['cvts'])


# ── 3. The link limit ────────────────────────────────────────────────────

def test_one_fiber_carries_10x_the_1g_figure_floored_and_never_past_8_5m():
    # 12-bit 50 Hz: 485,000 x 10 (System Capacity Basics' own figure)
    assert assignment.calculate_port_capacity(12, 50, 'megapixel-1g') \
        * 10 == 4_850_000
    # 10-bit 24 Hz: 1,237,000 x 10 is past the 8.5M every link stops at
    assert assignment.calculate_port_capacity(10, 24, 'megapixel-1g') \
        * 10 == 12_370_000


def _helios_with(client, device_id, boxes, inputs=None):
    pid, cid = add_unit(client, device_id)
    for _ in range(boxes):
        body = {'inputs': inputs} if inputs else {}
        assert add_box(client, pid, cid, **body).status_code == 201
    return pid, cid


def test_a_10g_switch_past_its_link_is_refused_with_the_screens_named(client):
    _pid, cid = _helios_with(client, HELIOS_8K, 1)
    procs = processors(client)
    empty = {'pins': []}
    # twelve ports of 410,000 at 12-bit 50 Hz: 4.92M on one link of 4.85M
    wall = screen('1', 'WALL', [410_000] * 12)
    found = assignment.link_cap_check(procs, [wall], empty, [wall],
                                      pins_on(cid, '1', range(1, 13)))
    assert found and found['toast'] is True, found
    assert found['error'] == (
        'RS12 / MSM4214X would carry 4.92M px from WALL, over its 10G '
        'link\'s 4.85M at 12-bit 50 Hz. Move ports to another switch, or '
        'lower the frame rate or bit depth.'), found
    # eleven of them fit
    assert assignment.link_cap_check(procs, [wall], empty, [wall],
                                     pins_on(cid, '1', range(1, 12))) is None
    # two screens on it are both named
    left = screen('2', 'LEFT', [410_000] * 6)
    right = screen('3', 'RIGHT', [410_000] * 6)
    state = {'pins': pins_on(cid, '2', range(1, 7))['pins']
             + pins_on(cid, '3', range(7, 13))['pins']}
    found = assignment.link_cap_check(procs, [left, right], empty,
                                      [left, right], state)
    assert 'from LEFT and RIGHT' in found['error'], found


def test_no_link_carries_more_than_8_5m(client):
    _pid, cid = _helios_with(client, HELIOS_8K, 1)
    procs = processors(client)
    # 10-bit 24 Hz: 12.37M by the table, held to 8.5M
    over = screen('1', 'WALL', [710_000] * 12, bit=10, rate=24)     # 8.52M
    found = assignment.link_cap_check(procs, [over], {'pins': []}, [over],
                                      pins_on(cid, '1', range(1, 13)))
    assert found and "link's 8.5M at 10-bit 24 Hz" in found['error'], found
    fits = screen('1', 'WALL', [700_000] * 12, bit=10, rate=24)     # 8.4M
    assert assignment.link_cap_check(procs, [fits], {'pins': []}, [fits],
                                     pins_on(cid, '1', range(1, 13))) is None


def test_a_20g_switch_checks_each_half_against_its_own_link(client):
    _pid, cid = _helios_with(client, HELIOS_4K, 1, inputs=2)
    procs = processors(client)
    empty = {'pins': []}
    # 4.92M over twelve ports is 2.46M a link: fine on two fibers
    wall = screen('1', 'WALL', [410_000] * 12)
    assert assignment.link_cap_check(procs, [wall], empty, [wall],
                                     pins_on(cid, '1', range(1, 13))) is None
    # ports 1-6 at 830,000 is 4.98M on the first link alone
    heavy = screen('1', 'WALL', [830_000] * 6 + [100_000] * 6)
    found = assignment.link_cap_check(procs, [heavy], empty, [heavy],
                                      pins_on(cid, '1', range(1, 13)))
    assert found and found['error'].startswith(
        'RS12 / MSM4214X link 1 would carry 4.98M px from WALL'), found
    # ...and the same load on ports 7-12 is the second link's
    heavy = screen('1', 'WALL', [100_000] * 6 + [830_000] * 6)
    found = assignment.link_cap_check(procs, [heavy], empty, [heavy],
                                      pins_on(cid, '1', range(1, 13)))
    assert found['error'].startswith('RS12 / MSM4214X link 2 would carry')


def test_a_placement_past_a_link_is_refused_by_the_route(client):
    pid, cid = _helios_with(client, HELIOS_8K, 1)
    lid = str(client.post('/api/layer/add', json={
        'name': 'WALL', 'columns': 4, 'rows': 3, 'cabinet_width': 200,
        'cabinet_height': 200}).get_json()['id'])
    wall = screen(lid, 'WALL', [410_000] * 12)
    resp = client.post('/api/port-assignments/place-overflow', json={
        'layerId': lid, 'cardId': cid, 'screens': [wall]})
    assert resp.status_code == 409, resp.get_data(as_text=True)
    body = resp.get_json()
    assert body['toast'] is True and body['linkCap'] is True
    assert 'from WALL' in body['error']
    state = client.get('/api/project').get_json().get(assignment.STATE_KEY)
    assert not (state or {}).get('pins'), 'a refused placement left pins'
    # the same wall lighter goes on
    wall = screen(lid, 'WALL', [400_000] * 12)
    resp = client.post('/api/port-assignments/place-overflow', json={
        'layerId': lid, 'cardId': cid, 'screens': [wall]})
    assert resp.status_code == 200, resp.get_data(as_text=True)
    # and a frame rate that would push it over is refused (/link-check)
    hotter = screen(lid, 'WALL', [400_000] * 12, rate=60)   # 4.01M cap
    resp = client.post('/api/port-assignments/link-check', json={
        'before': [wall], 'screens': [hotter]})
    assert resp.status_code == 409 and resp.get_json()['toast'] is True


def test_20g_back_to_10g_is_refused_where_one_fiber_cannot_carry_it(client):
    pid, cid = _helios_with(client, HELIOS_4K, 1, inputs=2)
    lid = str(client.post('/api/layer/add', json={
        'name': 'WALL', 'columns': 4, 'rows': 3, 'cabinet_width': 200,
        'cabinet_height': 200}).get_json()['id'])
    wall = screen(lid, 'WALL', [600_000] * 12)              # 3.6M a link
    resp = client.post('/api/port-assignments/place-overflow', json={
        'layerId': lid, 'cardId': cid, 'screens': [wall]})
    assert resp.status_code == 200, resp.get_data(as_text=True)
    box = the_card(client, cid)['cvts'][0]['id']
    resp = set_inputs(client, pid, box, 1, screens=[wall])
    assert resp.status_code == 409, resp.get_data(as_text=True)
    assert resp.get_json()['error'].startswith(
        'RS12 / MSM4214X would carry 7.2M px from WALL')
    assert raw_box(client, box)['inputs'] == 2
    # a lighter wall may go back to one fiber
    light = screen(lid, 'WALL', [300_000] * 12)
    _ok(set_inputs(client, pid, box, 1, screens=[light]))


# ── 4. The total ─────────────────────────────────────────────────────────

def test_the_8k_is_held_to_35m(client):
    assert catalog.pixel_limit(catalog.get_device(HELIOS_8K)) == 35_000_000
    assert 'Maximum pixels per Processor 35M pixels' in \
        catalog.get_device(HELIOS_8K)['pixelLimitNote']
    _pid, cid = _helios_with(client, HELIOS_8K, 8)
    procs = processors(client)
    # 10-bit 24 Hz: 12 x 370,000 = 4.44M a link, 96 ports = 35.52M
    wall = screen('1', 'WALL', [370_000] * 48, bit=10, rate=24)
    side = screen('2', 'SIDE', [370_000] * 48, bit=10, rate=24)
    state = {'pins': pins_on(cid, '1', range(1, 49))['pins']
             + pins_on(cid, '2', range(49, 97))['pins']}
    found = assignment.link_cap_check(procs, [wall, side], {'pins': []},
                                      [wall, side], state)
    assert found and found['toast'] is True, found
    assert found['error'] == (
        'HELIOS Standard 8K / 8K Extreme would process 35.52M px from WALL '
        'and SIDE, over its 35M px limit. Move a screen to another '
        'processor.'), found
    # 360,000 a port is 34.56M: under
    wall = screen('1', 'WALL', [360_000] * 48, bit=10, rate=24)
    side = screen('2', 'SIDE', [360_000] * 48, bit=10, rate=24)
    assert assignment.link_cap_check(procs, [wall, side], {'pins': []},
                                     [wall, side], state) is None


HELIOS_4K_LIMIT = 4096 * 2160          # 8,847,360


def test_the_4k_is_held_to_4096_by_2160(client):
    assert catalog.pixel_limit(catalog.get_device(HELIOS_4K)) \
        == HELIOS_4K_LIMIT == 8_847_360
    assert 'Up to 4K (4096 x 2160)' in \
        catalog.get_device(HELIOS_4K)['pixelLimitNote']
    _pid, cid = _helios_with(client, HELIOS_4K, 2)
    procs = processors(client)
    # 10-bit 24 Hz: 24 ports of 368,640 is 8,847,360 exactly, 4.42M a
    # link, so only the total can refuse it
    wall = screen('1', 'WALL', [368_640] * 12, bit=10, rate=24)
    side = screen('2', 'SIDE', [368_640] * 12, bit=10, rate=24)
    state = {'pins': pins_on(cid, '1', range(1, 13))['pins']
             + pins_on(cid, '2', range(13, 25))['pins']}
    totals = assignment.pixel_totals(procs, [wall, side], state)
    assert [(r['load'], r['limit']) for r in totals.values()] == [
        (HELIOS_4K_LIMIT, HELIOS_4K_LIMIT)], totals
    # at the limit: accepted
    assert assignment.link_cap_check(procs, [wall, side], {'pins': []},
                                     [wall, side], state) is None
    # one pixel past it: refused, the screens named, in the toast
    side = screen('2', 'SIDE', [368_640] * 11 + [368_641], bit=10, rate=24)
    found = assignment.link_cap_check(procs, [wall, side], {'pins': []},
                                      [wall, side], state)
    assert found and found['toast'] is True, found
    assert found['error'] == (
        'HELIOS Standard 4K would process 8,847,361 px from WALL and SIDE, '
        'over its 8,847,360 px limit. Move a screen to another '
        'processor.'), found


def test_a_placement_past_the_4k_total_is_refused_by_the_route(client):
    _pid, cid = _helios_with(client, HELIOS_4K, 2)
    lid = str(client.post('/api/layer/add', json={
        'name': 'WALL', 'columns': 6, 'rows': 4, 'cabinet_width': 200,
        'cabinet_height': 200}).get_json()['id'])
    # 24 ports one pixel past the total, each link well under its 8.5M
    over = screen(lid, 'WALL', [368_640] * 23 + [368_641], bit=10, rate=24)
    resp = client.post('/api/port-assignments/place-overflow', json={
        'layerId': lid, 'cardId': cid, 'screens': [over]})
    assert resp.status_code == 409, resp.get_data(as_text=True)
    body = resp.get_json()
    assert body['toast'] is True and body['linkCap'] is True
    assert body['error'] == (
        'HELIOS Standard 4K would process 8,847,361 px from WALL, over its '
        '8,847,360 px limit. Move a screen to another processor.'), body
    state = client.get('/api/project').get_json().get(assignment.STATE_KEY)
    assert not (state or {}).get('pins'), 'a refused placement left pins'
    # the same wall at the limit goes on
    at = screen(lid, 'WALL', [368_640] * 24, bit=10, rate=24)
    resp = client.post('/api/port-assignments/place-overflow', json={
        'layerId': lid, 'cardId': cid, 'screens': [at]})
    assert resp.status_code == 200, resp.get_data(as_text=True)
    state = client.get('/api/project').get_json()[assignment.STATE_KEY]
    assert len([p for p in state['pins'] if p['layerId'] == lid]) == 24


def test_an_old_show_already_over_opens_and_edits_that_add_nothing_go(client):
    """A show saved before the limits with an 8K over a link: it opens as
    it was, and an edit that leaves it no fuller is not refused."""
    _pid, cid = _helios_with(client, HELIOS_8K, 1)
    lid = str(client.post('/api/layer/add', json={
        'name': 'WALL', 'columns': 4, 'rows': 3, 'cabinet_width': 200,
        'cabinet_height': 200}).get_json()['id'])
    procs = processors(client)
    wall = screen(lid, 'WALL', [500_000] * 12)                # 6M on 4.85M
    over = pins_on(cid, lid, range(1, 13))
    # the same state before and after: nothing is refused
    assert assignment.link_cap_check(procs, [wall], over, [wall], over) is None
    # one port taken off: still over, but lighter - goes through
    lighter = pins_on(cid, lid, range(1, 12))
    assert assignment.link_cap_check(procs, [wall], over, [wall],
                                     lighter) is None
    saved = client.get('/api/project').get_json()
    saved[assignment.STATE_KEY] = dict(saved.get(assignment.STATE_KEY) or {},
                                       pins=copy.deepcopy(over['pins']))
    _ok(client.put('/api/project', json=saved))
    reread = client.get('/api/project').get_json()
    assert reread[assignment.STATE_KEY]['pins'] == over['pins']
    assert 'inputs' not in reread['processors'][-1]['slots'][0]['card'][
        'cvts'][0]


# ── a switch sits on the outputs it takes ────────────────────────────────
#
# A HELIOS's switches are numbered past the block model (beyondTrunks),
# yet each hangs on real outputs (onOutputs): it keeps them when a switch
# beside it goes, and it may become the other switch.

def test_a_switch_keeps_its_output_when_the_one_before_it_goes(client):
    pid, cid = _helios_with(client, HELIOS_4K, 2)
    first, second = [b['id'] for b in the_card(client, cid)['cvts']]
    assert [(b['trunkIndex'], b['onOutputs'])
            for b in the_card(client, cid)['cvts']] == [(0, True), (1, True)]
    _ok(client.delete(f'/api/processors/{pid}/cvts/{first}'))
    left = the_card(client, cid)['cvts']
    assert [(b['id'], b['trunkIndex']) for b in left] == [(second, 1)], left
    # its ports still read 1-12, and the freed output takes the next switch
    assert left[0]['firstPort'] == 1 and left[0]['portCount'] == 12, left
    assert add_box(client, pid, cid).status_code == 201
    assert sorted(b['trunkIndex'] for b in the_card(client, cid)['cvts']) \
        == [0, 1]


def test_each_switch_names_the_outputs_it_takes(client):
    """The binder's box band, its Breakout boxes table and the wiring
    sheet print a box's trunkTitle: a HELIOS's switch names its outputs
    there, and two of a model wear those letters in their names
    (test_helios_switch_letters.py)."""
    pid, cid = _helios_with(client, HELIOS_8K, 1, inputs=2)
    assert add_box(client, pid, cid).status_code == 201
    boxes = the_card(client, cid)['cvts']
    assert [(b['trunkTitle'], b['displayTitle']) for b in boxes] == [
        ('trunk A-B', 'RS12 / MSM4214X A-B'),
        ('trunk C', 'RS12 / MSM4214X C')], boxes


@pytest.mark.parametrize('unit', [HELIOS_8K, HELIOS_4K])
@pytest.mark.parametrize('inputs', [1, 2])
def test_an_rs12_on_a_helios_may_become_the_gsm4210p(client, unit, inputs):
    pid, cid = _helios_with(client, unit, 1, inputs=inputs if inputs > 1 else None)
    box = the_card(client, cid)['cvts'][0]['id']
    models = {m['id']: m for m in _ok(client.get(
        f'/api/processors/{pid}/cvts/{box}/model'))['models']}
    assert models[GSM]['reason'] == '', models[GSM]
    _ok(client.put(f'/api/processors/{pid}/cvts/{box}/model',
                   json={'deviceId': GSM}))
    now = the_card(client, cid)['cvts'][0]
    assert (now['deviceId'], now['trunkIndex'], now['onOutputs']) \
        == (GSM, 0, True), now


# ── the binder, the Fiber Plan and the pull list show both fibers ────────

SEED_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits;
    await j('PUT', '/api/project', proj);
    let st = await j('POST', '/api/processors', {deviceId: 'megapixel-helios-4k', name: 'HX'});
    const hx = st.processors[st.processors.length - 1];
    const card = hx.slots[0].card.id;
    st = await j('POST', `/api/processors/${hx.id}/cards/${card}/cvts`,
                 {deviceId: 'megapixel-rs12', inputs: 2});
    const box = st.processors[st.processors.length - 1].slots[0].card.cvts[0].id;
    st = await j('POST', '/api/fiber-cables', {kind: 'tac', strands: 12, ft: 300,
                 connector: 'LC duplex', link: {boxId: box, key: 'p1'}});
    const tac = st.fiberCables[st.fiberCables.length - 1].id;
    await j('PUT', `/api/processors/${hx.id}/cvts/${box}/fiber-links/p2`, {cable: tac});
    // a screen on the switch, so the Fiber sheet carries the processor
    const layer = await j('POST', '/api/layer/add', {name: 'WALL', columns: 4, rows: 3,
                                                    cabinet_width: 200, cabinet_height: 200});
    await j('PUT', `/api/layer/${layer.id}`, {processorType: 'megapixel-1g'});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    const screens = app._assignmentScreens({limits: true});
    const placed = await j('POST', '/api/port-assignments/place-overflow',
            {layerId: String(layer.id), cardId: card, screens});
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('HELIOS 20G Seed');
    const page = app.binderFiberPage();
    const proc = (app._processorsResolved || [])[0];
    const every = app._bFiberConnectionRows(proc, app._bProcessorTitle(proc));
    const rows = every.filter(r => r.link && r.link.cable).map(r => r.cells);
    const pull = app.buildPullSheet();
    return {rows, outputs: every.map(r => r.cells[0]), procs: page.procs,
            pull: (pull.positions || []).flatMap(p => p.rows || []).map(r => ({type: r.type})),
            placed: placed.error || 'ok',
            totals: (pull.totals || []).map(r => r.type),
            tac: app.fiberCableTypeText(app.getFiberCables()[0])};
}""")


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg, errors
    context.close()


def test_the_binder_and_pull_list_show_both_fibers_of_a_20g_switch(page):
    pg, errors = page
    got = pg.evaluate(SEED_JS)
    assert got['placed'] == 'ok', got['placed']
    # the processor page's fiber table: one row a fiber, the two outputs
    # and the switch's two links
    assert len(got['rows']) == 2, got['rows']
    assert [r[0] for r in got['rows']] == ['trunk A', 'trunk B'], got['rows']
    # ...and no row calls an output the switch takes unused
    assert got['outputs'] == ['trunk A', 'trunk B'], got['outputs']
    assert [r[3] for r in got['rows']] == ['Link 1 on RS12 / MSM4214X',
                                           'Link 2 on RS12 / MSM4214X'], got['rows']
    assert all(r[1].startswith('TAC A') for r in got['rows']), got['rows']
    # the Fiber sheet draws both
    links = [x for p in got['procs'] for x in p['links']]
    assert [x['breakout'] for x in links] == [r[3] for r in got['rows']], links
    # and the pull list pulls the cable they ride
    assert got['tac'] in got['totals'], got
    assert got['tac'] in [r['type'] for r in got['pull']], got
    assert not errors, errors


# The same switch at a location, its two fibers on a TAC from the truss,
# barreled there onto the TAC home from the processor: the Fiber Plan tab,
# the strand maps and the run sheets each carry both fibers.
RUN_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url}: ${out.error || r.status}`);
            return out;
        });
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables; delete proj.fiberSignals;
    delete proj.pullSheetEdits; delete proj.binder; delete proj.fiberPlan;
    await j('PUT', '/api/project', proj);
    const beaches = [];
    for (const name of ['Video World', 'Truss', 'Stage']) beaches.push((await j('POST', '/api/beaches', {name})).beach.id);
    const last = (list) => list[list.length - 1];
    const hx = last((await j('POST', '/api/processors', {deviceId: 'megapixel-helios-4k', name: 'HX'})).processors);
    await j('PUT', `/api/processors/${hx.id}`, {beachId: beaches[0]});
    const card = hx.slots[0].card.id;
    let st = await j('POST', `/api/processors/${hx.id}/cards/${card}/cvts`,
                     {deviceId: 'megapixel-rs12', inputs: 2});
    const box = last(st.processors).slots[0].card.cvts[0].id;
    await j('PUT', `/api/processors/${hx.id}/cvts/${box}`, {beachId: beaches[2]});
    const tac = (name, from, to) => ({kind: 'tac', strands: 12, ft: 200, connector: 'LC duplex', duplex: true,
                                      name, fromBeachId: beaches[from], toBeachId: beaches[to]});
    const home = last((await j('POST', '/api/fiber-cables', tac('VW-TRUSS', 0, 1))).fiberCables).id;
    const drop = last((await j('POST', '/api/fiber-cables', tac('TRUSS-STAGE', 1, 2))).fiberCables).id;
    const strands = [];
    for (const key of ['p1', 'p2']) {
        st = await j('PUT', `/api/processors/${hx.id}/cvts/${box}/fiber-links/${key}`, {cable: drop});
        for (const pr of st.resolved) for (const s of pr.slots) for (const b of (s.card && s.card.cvts) || []) {
            if (b.id === box) strands.push(...b.fiberLinks[key].strands);
        }
    }
    await j('PUT', '/api/project/fiber-plan', {barrels: [
        {id: 'bar1', from: home, to: drop, beachId: beaches[1], fromStrands: strands}]});
    const layer = await j('POST', '/api/layer/add', {name: 'WALL', columns: 4, rows: 3,
                                                    cabinet_width: 200, cabinet_height: 200});
    await j('PUT', `/api/layer/${layer.id}`, {processorType: 'megapixel-1g'});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    const screens = app._assignmentScreens({limits: true});
    await j('POST', '/api/port-assignments/place-overflow', {layerId: String(layer.id), cardId: card, screens});
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('HELIOS 20G Run Seed');
    await app._fpLoadManifest();
    await app._fpPreloadSprites();
    const model = app._fpModel();
    const page = app.binderFiberPage();
    return {
        strands,
        outputs: model.procs.map(p => p.outputs.map(o => ({title: o.title, box: o.boxId === box,
                                                           key: o.linkKey, input: o.input ? o.input.title : null}))),
        inputs: model.boxes.filter(b => b.id === box).map(b => b.inputs.map(i => ({key: i.key, title: i.title,
            from: i.from ? i.from.out.title : null, cable: i.cable ? i.cable.name : null}))),
        screens: model.screens.map(s => s.layer.name),
        cables: page.cables.map(c => ({name: c.name, strands: c.strands.filter(s => s.box)
            .map(s => ({n: s.n, output: s.output, box: s.box, input: s.input}))})),
        runs: page.runs,
    };
}""")


def test_the_fiber_plan_strand_maps_and_run_sheets_show_both_fibers(page):
    pg, errors = page
    got = pg.evaluate(RUN_JS)
    # the Fiber Plan tab: both HELIOS outputs hang the one switch, each on
    # its own link, and the switch's two inputs come from them
    assert len(got['outputs']) == 1 and len(got['outputs'][0]) == 2, got['outputs']
    outs = got['outputs'][0]
    assert [o['box'] for o in outs] == [True, True], outs
    assert [o['key'] for o in outs] == ['p1', 'p2'], outs
    assert [i['key'] for i in got['inputs'][0]] == ['p1', 'p2'], got['inputs']
    assert [i['from'] for i in got['inputs'][0]] == [o['title'] for o in outs], got['inputs']
    assert [i['cable'] for i in got['inputs'][0]] == ['TRUSS-STAGE'] * 2, got['inputs']
    assert got['screens'] == ['WALL'], got['screens']
    # the strand maps: both fibers' four strands on both cables. The home
    # run's leave the HELIOS's two outputs for the barrel; the drop's leave
    # the barrel for the switch's two links, strand for strand
    assert len(got['strands']) == 4, got['strands']
    home = next(c['strands'] for c in got['cables'] if c['name'] == 'VW-TRUSS')
    drop = next(c['strands'] for c in got['cables'] if c['name'] == 'TRUSS-STAGE')
    assert len(home) == 4 and len(drop) == 4, (home, drop)
    assert sorted({r['output'].lower() for r in home}) == sorted(o['title'].lower() for o in outs), home
    assert {r['box'] for r in home} == {'Barrel at Truss'}, home
    assert {r['box'] for r in drop} == {'RS12 / MSM4214X'}, drop
    assert sorted({r['input'] for r in drop}) == sorted(i['title'] for i in got['inputs'][0]), drop
    via = {r['n']: r['output'].lower() for r in home}
    into = {r['n']: r['input'] for r in drop}
    assert all(r['output'].startswith(f"VW-TRUSS {r['n']} ") for r in drop), drop
    assert {(via[n], into[n]) for n in via} == {
        (o['title'].lower(), i['title']) for o, i in zip(outs, got['inputs'][0])}, (home, drop)
    # the run sheets: one run through the barrel for each fiber
    assert [r['runs'] for r in got['runs']] == [2], got['runs']
    pages = pg.evaluate(PAGES_JS, _opts())
    kinds = [p['fiber']['page'] for p in pages]
    assert kinds.count('run-sheet') == 1 and kinds.count('barrel-run') == 1, kinds
    run = next(p for p in pages if p['fiber']['page'] == 'barrel-run')
    words = [str(o['text']) for o in run['ops'] if o['op'] == 'text']
    for o in outs:
        assert any(o['title'] in w for w in words), (o['title'], words)
    assert not errors, errors


# The processor panel and the Hardware tray, for an RS12 on each HELIOS at
# 10G and 20G: the switch's ⚙ says its ports with no "no trunk left for
# this box", and a screen dropped on the switch in the tray lands on it.
PANEL_DOCK_JS = replaces_show("""async ([unit, inputs]) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits;
    await j('PUT', '/api/project', proj);
    let st = await j('POST', '/api/processors', {deviceId: unit, name: 'HX'});
    const hx = st.processors[st.processors.length - 1];
    const cardId = hx.slots[0].card.id;
    st = await j('POST', `/api/processors/${hx.id}/cards/${cardId}/cvts`,
                 inputs > 1 ? {deviceId: 'megapixel-rs12', inputs} : {deviceId: 'megapixel-rs12'});
    const layer = await j('POST', '/api/layer/add', {name: 'WALL', columns: 4, rows: 3,
                                                    cabinet_width: 200, cabinet_height: 200});
    await j('PUT', `/api/layer/${layer.id}`, {processorType: 'megapixel-1g'});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('HELIOS Panel Seed');
    const proc = app._processorsResolved.find(p => p.id === hx.id);
    const card = proc.slots[0].card;
    const box = card.cvts[0];
    const gear = app._buildBoxGearContent(proc, card, box).textContent;
    const band = app._bBoxBandText(box);
    app.renderHardwareDock();
    const payloads = [...document.querySelectorAll('[data-hwdock-payload]')]
        .map(el => JSON.parse(el.dataset.hwdockPayload))
        .filter(p => p.type === 'box' && p.boxId === box.id);
    if (!payloads.length) return {gear, band, payloads: 0, past: [], said: [], pins: 0, need: 0};
    const said = [];
    const say = app._dockSay;
    app._dockSay = (text) => { said.push(text); };
    try {
        await app._dockDropCardOrBox(payloads[0], {kind: 'screen', layerId: String(layer.id)});
    } finally {
        app._dockSay = say;
    }
    const after = await j('GET', '/api/project');
    const pins = ((after.port_assignments || {}).pins || []).filter(p => p.layerId === String(layer.id));
    return {gear, band, payloads: payloads.length, past: payloads.map(p => p.beyondTrunks), said,
            pins: pins.length, need: app.getLayerPortsRequired(app.project.layers[0])};
}""")


def _panel_and_tray(pg, unit, inputs):
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    return pg.evaluate(PANEL_DOCK_JS, [unit, inputs])


@pytest.mark.parametrize('unit', [HELIOS_8K, HELIOS_4K])
@pytest.mark.parametrize('inputs', [1, 2])
def test_the_panel_says_an_rs12s_ports_and_no_missing_trunk(page, unit, inputs):
    pg, errors = page
    got = _panel_and_tray(pg, unit, inputs)
    assert 'no trunk left for this box' not in got['gear'], got['gear']
    assert 'ports 1-12' in got['gear'], got['gear']
    # ...and the binder's band names the outputs it is on
    assert f"· {'trunk A-B' if inputs == 2 else 'trunk A'} ·" in got['band'], got['band']
    assert not errors, errors


@pytest.mark.parametrize('unit', [HELIOS_8K, HELIOS_4K])
@pytest.mark.parametrize('inputs', [1, 2])
def test_a_screen_dropped_on_an_rs12_in_the_tray_lands(page, unit, inputs):
    pg, errors = page
    got = _panel_and_tray(pg, unit, inputs)
    assert got['payloads'] >= 1, got
    assert got['said'] == [], got['said']
    assert got['need'] >= 1 and got['pins'] == got['need'], got
    assert not any(got['past']), got
    assert not errors, errors

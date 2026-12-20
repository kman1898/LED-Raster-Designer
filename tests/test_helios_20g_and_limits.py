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
  p.15). Megapixel publishes none for the 4K, so it has none.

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

def test_the_8k_is_held_to_35m_and_the_4k_has_no_total(client):
    assert catalog.pixel_limit(catalog.get_device(HELIOS_8K)) == 35_000_000
    assert catalog.pixel_limit(catalog.get_device(HELIOS_4K)) is None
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


def test_the_4k_has_no_total_limit(client):
    _pid, cid = _helios_with(client, HELIOS_4K, 2)
    procs = processors(client)
    wall = screen('1', 'WALL', [700_000] * 24, bit=10, rate=24)   # 16.8M
    state = pins_on(cid, '1', range(1, 25))
    assert assignment.pixel_totals(procs, [wall], state) == {}
    assert assignment.link_cap_check(procs, [wall], {'pins': []}, [wall],
                                     state) is None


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


# ── the binder and the pull list show both fibers ────────────────────────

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
    const rows = app._bFiberConnectionRows(proc, app._bProcessorTitle(proc))
        .filter(r => r.link && r.link.cable).map(r => r.cells);
    const pull = app.buildPullSheet();
    return {rows, procs: page.procs, pull: page.pull,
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

"""The assistant's tools that read and set the show's cables, its pull sheet
and its pictures (assistant-cables.js, assistant-paperwork.js), and the
guide and ready requests (assistant_guide.py)."""
import base64
import glob
import io
import json
import os
import re

import pytest
from PIL import Image

import assistant_guide
import assistant_link
import assistant_rig as rig
import fiber_plan_rig
import mcp_server
from conftest import PRIVATE_FIXTURES, open_app

SHOW = {
    'procs': [{'name': 'MAIN', 'device': fiber_plan_rig.H5, 'cards': [
        {'device': fiber_plan_rig.H4F, 'boxes': [{'device': fiber_plan_rig.CVT}] * n} for n in (2, 1)]}],
    'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}, {'kind': 'tac', 'strands': 12, 'name': 'TAC B'}],
    'links': [[0, 'p1', 0, [1, 2]], [1, 'p1', 0, [3, 4]], [2, 'p1', 1, [1, 2]]],
}


@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    yield rig.Assistant(e2e_server)
    assistant_link.set_on(False)


@pytest.fixture(scope='module')
def page(pw_browser, e2e_server, a):
    context, p = fiber_plan_rig.new_page(pw_browser, open_app, e2e_server)
    yield p
    assert p.errors == []
    context.close()


@pytest.fixture()
def fiber(page):
    rig.reset()
    return fiber_plan_rig.build(page, SHOW, tab=False)


@pytest.fixture()
def wall(page):
    """Two screens on a distro and on a processor, one of them locked."""
    rig.reset()
    rig.make_screens(page, [{'name': 'SL 1', 'columns': 8, 'rows': 6, 'panelWatts': 300},
                            {'name': 'SR 1', 'columns': 8, 'rows': 6, 'panelWatts': 300, 'offset_x': 1200}])
    page.evaluate("""async () => {
        const app = window.app;
        const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)}).then(r => r.json());
        await j('POST', '/api/processors', {deviceId: 'novastar-vx1000', name: 'VX'});
        await app.refreshProcessors(); await app.refreshPortAssignment();
        const card = app._processorsResolved[0].slots[0].card;
        for (const l of app.project.layers) {
            await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', { layerId: String(l.id), cardId: card.id });
        }
        app.project.distros = [{id: 'd1', name: 'PD 1'}];
        for (const l of app.project.layers) { l.powerSocaDistro = {1: 'd1', 2: 'd1'}; }
        app.updateLayers(app.project.layers, true, 'plug');
        await app._assistantSettled();
        app.resetHistory('Initial State');
    }""")


def test_the_patch_cables_of_every_processor_end_in_one_call(page, a, fiber):
    """The one this started with: every processor end patch cable to 5 feet."""
    links = a.call('list_fiber_links')
    assert links['total'] == 6 and links['unit'] == 'feet'       # a main and a backup a box
    assert a.call('list_fiber_links', without_fiber=True)['total'] == 3
    def run():
        return a.call('list_fiber_links', without_fiber=False, processor='MAIN')['links']
    first = run()[0]
    assert first['processor'] == 'MAIN' and first['fiber'] == 'MTP A' and first['strands'] == [1, 2]
    assert first['processor_patch'] is None and first['box_patch'] is None
    assert 'processor_patch' not in run()[2]           # a TAC has loose ends, no patch cable
    got = a.call('set_cable_lengths', kinds=['processor_patch'], length='5 ft')
    assert got['changed'] == 2 and got['step'] == 'Assistant: Set 2 cable lengths to 5 ft'
    assert rig.steps(page) == ['Assistant: Set 2 cable lengths to 5 ft']
    now = run()
    assert [n.get('processor_patch') for n in now] == [5, 5, None] and now[0]['box_patch'] is None
    server = page.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => JSON.stringify(p.processors))")
    assert server.count('"processorExtension":{"ft":5') == 2
    a.call('undo')
    assert [n.get('processor_patch') for n in run()] == [None] * 3


def test_cables_are_picked_by_key_name_and_kind(page, a, fiber):
    both = a.call('list_cables', kinds=['fiber'])
    assert [(c['name'], c['length']) for c in both['cables']] == [('MTP A', None), ('TAC B', None)]
    a.call('set_cable_lengths', cables=[both['cables'][0]['key']], length='150')
    a.call('set_cable_lengths', kinds=['fiber'], missing_length=True, length='200')
    assert [c['length'] for c in a.call('list_cables', kinds=['fiber'])['cables']] == [150, 200]
    assert a.call('set_cable_lengths', name='tac *', length='')['changed'] == 1
    assert [c['name'] for c in a.call('list_cables', kinds=['fiber'], missing_length=True)['cables']] == ['TAC B']
    # a length said in the other unit is turned into the show's
    a.call('set_cable_lengths', name='TAC B', length='30 m')
    assert a.call('list_cables', name='TAC B')['cables'][0]['length'] == pytest.approx(98.4, abs=0.1)


def test_what_it_will_not_take(page, a, fiber):
    assert '"soon" is no length' in a.refused('set_cable_lengths', kinds=['fiber'], length='soon')
    assert 'Say which cables' in a.refused('set_cable_lengths', length='5')
    assert 'no cable with the key nope' in a.refused('set_cable_lengths', cables=['nope'], length='5')
    assert 'No cable fits that' in a.refused('set_cable_lengths', kinds=['data_snake'], length='5')
    assert rig.steps(page) == []


def test_data_and_power_cables(page, a, wall):
    kinds = {c['kind'] for c in a.call('list_cables', limit=200)['cables']}
    assert kinds == {'data', 'power_in', 'power_multi', 'power_circuit'}
    assert a.call('set_cable_lengths', kinds=['power_in'], length='50')['changed'] == 1
    assert page.evaluate("() => window.app.project.distros[0].feeder") == {'ft': 50}
    assert a.call('set_cable_lengths', kinds=['data'], length='100')['changed'] >= 2
    assert a.call('set_cable_lengths', kinds=['power_multi'], length='75')['changed'] >= 1
    circuits = a.call('set_cable_lengths', kinds=['power_circuit'], screens=['SL 1'], length='10')
    assert circuits['changed'] == a.call('get_screen', screen='SL 1')['power']['circuits']
    now = a.call('list_cables', limit=200)['cables']
    assert {c['length'] for c in now if c['kind'] == 'data'} == {100}
    assert {c['length'] for c in now if c['kind'] == 'power_multi'} == {75}
    assert {c['length'] for c in now if c['kind'] == 'power_circuit' and c['screens'] == ['SL 1']} == {10}
    assert {c['length'] for c in now if c['kind'] == 'power_circuit' and c['screens'] == ['SR 1']} == {None}
    assert len(rig.steps(page)) == 4
    server = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    assert server['distros'][0]['feeder'] == {'ft': 50} and server['layers'][0]['powerCircuitCables']['12']['ft'] == 10
    sheet = a.call('get_pull_sheet')
    assert any(re.match(r"100", str(r['length'])) for r in sheet['rows']) and sheet['unit'] == 'feet'
    where = a.call('get_pull_sheet', part='positions')['rows']
    assert {'SL 1', 'SR 1'} & {r['position'] for r in where}


def test_a_length_that_was_not_taken_is_said(page, a, wall):
    before = rig.steps(page)
    page.evaluate("() => { window.app.setDistroFeeder = () => false; }")
    try:
        assert 'did not take the length on' in a.refused('set_cable_lengths', kinds=['power_in', 'power_multi'], length='61')
    finally:
        page.evaluate("() => { delete window.app.setDistroFeeder; }")
    assert rig.steps(page) == before
    assert {c['length'] for c in a.call('list_cables', kinds=['power_in', 'power_multi'])['cables']} == {None}


def test_a_two_fer_s_home_run_and_its_legs(page, a, wall):
    page.evaluate("() => { window.app.project.distros[0].twofers = {1: {homeRun: ''}}; window.app._persistDistros(); }")
    cables = a.call('list_cables', kinds=['power_multi'])['cables']
    run = [c for c in cables if c['key'] == 'twofer:d1:1']
    assert len(run) == 1 and len(cables) == len({c['key'] for c in cables}) > 1
    a.call('set_cable_lengths', cables=['twofer:d1:1'], length='80')
    assert page.evaluate("() => window.app.project.distros[0].twofers[1].homeRun") == '80'
    assert {c['key']: c['length'] for c in a.call('list_cables', kinds=['power_multi'])['cables']} \
        == {c['key']: 80 if c['key'] == 'twofer:d1:1' else None for c in cables}


def test_a_single_cat_cable_to_a_box(page, a):
    rig.reset()
    # (it comes with its boxes on)
    box = fiber_plan_rig.build(page, {'procs': [{'name': 'SX', 'device': fiber_plan_rig.SX40}]}, tab=False)['boxes'][0]
    page.evaluate("""async (b) => { const app = window.app;
        await app.setFiberLink(app._fiberAllBoxes().find(x => x.box.id === b.id).box, 'p1', {copper: 'Cat6A'}); }""", box)
    key = f"copper:{box['id']}:p1"
    assert [(c['key'], c['length']) for c in a.call('list_cables', kinds=['data'])['cables']] == [(key, None)]
    a.call('set_cable_lengths', cables=[key], length='120')
    link = [x for x in a.call('list_fiber_links')['links'] if x['id'] == f"{box['id']}:p1"][0]
    assert link['length'] == 120 and 'Cat6A' in link['cat']


def test_the_cables_of_a_locked_screen_stay(page, a, wall):
    a.call('set_screens_locked', screens=['SR 1'], locked=True)
    before = rig.show_json(page)['server'][1]
    said = a.refused('set_cable_lengths', screens=['SR 1'], length='10')
    assert 'SR 1 is locked.' in said
    got = a.call('set_cable_lengths', kinds=['data', 'power_circuit'], length='10')
    assert got['changed'] and got['refused'] and all('SR 1 locked' in r['why'] for r in got['refused'])
    assert rig.show_json(page)['server'][1] == before
    assert {c['length'] for c in a.call('list_cables', screens=['SR 1'], limit=200)['cables']} == {None}


def _picture(out):
    image = [c for c in out['content'] if c['type'] == 'image'][0]
    assert image['mimeType'] == 'image/png' and 'image' not in out['structuredContent']
    return Image.open(io.BytesIO(base64.b64decode(image['data']))).convert('RGB')


def test_pictures(page, a, wall):
    page.click('[data-mode="pixel-map"]')
    tab = a.result('get_picture', {'width': 600})
    pic = _picture(tab)
    assert pic.width <= 600 and tab['structuredContent']['view'] == 'pixel-map'
    assert len(pic.getcolors(1 << 24)) > 5
    one = a.result('get_picture', {'screen': 'SL 1', 'width': 2000})
    assert _picture(one).size == (1024, 768) and one['structuredContent']['full_size'] == [1024, 768]
    data = a.result('get_picture', {'screen': 'SL 1', 'view': 'data-flow', 'width': 512})
    assert _picture(data).size == (512, 384)
    assert _picture(data).tobytes() != _picture(one).resize((512, 384)).tobytes()
    page.click('[data-mode="fiber-plan"]')
    try:
        plan = a.result('get_picture', {'width': 600})
        assert plan['structuredContent']['view'] == 'fiber-plan' and _picture(plan).width <= 600
    finally:
        page.click('[data-mode="pixel-map"]')
    assert rig.steps(page) == []


def test_every_cable_of_a_whole_show(page, a):
    """Each cable once, each in the pull sheet's own number, and set in one
    step; then taken back whole."""
    shows = sorted(glob.glob(os.path.join(PRIVATE_FIXTURES, '*.json')), key=os.path.getsize)
    shows = [s for s in shows if (json.load(open(s, encoding='utf-8')) or {}).get('layers')]
    if not shows:
        pytest.skip('private show fixtures are on one computer only')
    path = shows[-1]
    rig.reset()
    fiber_plan_rig.load(page, path, tab=False)
    page.evaluate("() => window.app._assistantSettled()")
    first = a.call('list_cables', limit=200)
    cables = first['cables']
    while 'next_cursor' in first:
        first = a.call('list_cables', limit=200, cursor=first['next_cursor'])
        cables += first['cables']
    assert len(cables) == first['total'] == len({c['key'] for c in cables})
    before = rig.show_json(page)['server']
    todo = [c for c in cables if c['length'] != 7]
    got = a.call('set_cable_lengths', kinds=sorted({c['kind'] for c in cables}), length='7')
    assert got['changed'] + len(got['refused']) + got.get('refused_left_out', 0) == len(todo)
    assert len(rig.steps(page)) == 1
    a.call('undo')
    assert rig.show_json(page)['server'] == before


# ── The guide and the ready requests ──────────────────────────────────────

def _rpc(method, **params):
    status, body = mcp_server.handle(json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params}),
                                     {'MCP-Protocol-Version': '2025-11-25'})
    return body


def test_the_guide_is_a_resource():
    listed = _rpc('resources/list')['result']['resources']
    assert [r['uri'] for r in listed] == ['lrd://guide'] and 'lrd://guide' in assistant_guide.INSTRUCTIONS
    got = _rpc('resources/read', uri='lrd://guide')['result']['contents'][0]
    assert got['mimeType'] == 'text/markdown' and len(got['text'].encode()) == listed[0]['size']
    assert _rpc('resources/read', uri='file:///etc/passwd')['error']['code'] == -32602


def test_the_ready_requests():
    listed = _rpc('prompts/list')['result']['prompts']
    assert [p['name'] for p in listed] == ['check_this_show', 'rename_screens', 'prepare_the_pull_sheet']
    for p in listed:
        args = {x['name']: 'left to right {rule}' for x in p.get('arguments', [])}
        got = _rpc('prompts/get', name=p['name'], arguments=args)['result']['messages']
        assert got[0]['role'] == 'user' and len(got[0]['content']['text']) > 100
    assert 'left to right {rule}' in _rpc('prompts/get', name='rename_screens',
                                          arguments={'rule': 'left to right {rule}'})['result']['messages'][0]['content']['text']
    assert 'Missing rule' in _rpc('prompts/get', name='rename_screens')['error']['message']
    assert _rpc('prompts/get', name='nope')['error']['code'] == -32602


def test_what_it_is_told_reads_well():
    from assistant_tools import all_tools
    said = json.dumps([assistant_guide.INSTRUCTIONS, assistant_guide.GUIDE, assistant_guide._PROMPTS], ensure_ascii=False)
    assert not re.search('[–—]|colour|centre|grey|metres', said)
    # no tool is spoken of that is not there
    for name in re.findall(r'\b(?:list|get|set|update|run|save)_[a-z_]+', said):
        assert name in all_tools(), name

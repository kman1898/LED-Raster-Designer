"""Whole jobs, the way a program does them: every step over /mcp, across the
areas, on a show that is made up. What each tool does by itself is in the
tests of its area; here it is that one tool's answer is enough to make the
next call, and that undo takes a day's work back."""
import json

import pytest

import app as app_module
import assistant_link
import assistant_rig as rig
import fiber_plan_rig as fpr
import show_file
from conftest import open_app

ASK = '#assistant-ask'


@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    yield rig.Assistant(e2e_server)
    assistant_link.set_on(False)
    show_file.reset()


@pytest.fixture(scope='module')
def page(pw_browser, e2e_server, a):
    context, p = fpr.new_page(pw_browser, open_app, e2e_server)
    yield p
    assert p.errors == []
    context.close()


def allowed(page, a, tool, **args):
    """A call the person is asked about, and allows."""
    later = a.start(tool, **args)
    page.locator(f'{ASK} button').get_by_text('Allow', exact=True).click()
    out = later.result(60)
    assert not out['isError'], out
    return out['structuredContent']


def whole(page):
    """All of the show as the server has it. Left out: whether it was ever
    touched, which undo does not take back, and lists with nothing in them,
    the same as none."""
    return page.evaluate("""async () => {
        await window.app._assistantSettled();
        const p = await fetch('/api/project').then(r => r.json());
        const drop = (k, v) => (k.length > 1 && k[0] === '_' ? undefined : v);
        delete p.is_pristine;
        return JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(p).filter(([, v]) => !Array.isArray(v) || v.length)), drop));
    }""")


def took(answer, n=None):
    """A change that did all it was asked."""
    assert answer['refused'] == [] and answer['step'], answer
    assert n is None or answer['changed'] == n, answer
    return answer


def test_a_show_from_nothing_and_back(page, a, e2e_server, tmp_path):
    """By a program that has the short list: every tool that is not on it is
    found in plain words and run as it is told (assistant_finder.py)."""
    a = rig.ByTheShortList(e2e_server)
    rig.reset()
    show_file.reset()
    rig.make_screens(page, [{'name': 'Old'}])
    assert allowed(page, a, 'start_new_show')['screens'] == 1
    first = a.call('get_show')
    empty = whole(page)

    # the canvas, a panel, three walls side by side
    took(a.call('update_canvases', updates=[{'canvas': first['canvases'][0]['name'], 'name': 'Main', 'width': 3840, 'height': 2160}]), 1)
    panel = a.call('search_panels', width_mm=500, height_mm=500, pitch_mm=2.6)['panels'][0]
    old = a.call('list_screens')['screens'][0]
    took(a.call('change_panel', screens=[old['name']], panel=panel['id']), 1)
    took(a.call('update_screens', updates=[{'screen': old['id'], 'name': 'Center', 'columns': 8, 'rows': 6}]), 1)
    took(a.call('create_screens', panel=panel['id'], screens=[{'name': 'SL', 'columns': 4, 'rows': 6}, {'name': 'SR', 'columns': 4, 'rows': 6}]), 2)
    took(a.call('order_screens', screens=['SL', 'Center', 'SR'], place='top'))
    took(a.call('update_screens', updates=[{'screen': 'SL', 'x': 0, 'y': 0}, {'screen': 'Center', 'x': 900, 'y': 0}, {'screen': 'SR', 'x': 2600, 'y': 0}]), 3)
    took(a.call('arrange_screens', where={}, space='across', gap=0))
    at = {s['name']: s for s in a.call('list_screens')['screens']}
    assert [at[n]['x'] for n in ('SL', 'Center', 'SR')] == [0, at['SL']['width'], at['SL']['width'] + at['Center']['width']]
    took(a.call('set_beaches', add=['Stage Left']))
    took(a.call('put_screens_on_beach', where={}, beach='Stage Left'), 3)

    # data: a processor with a box on its fiber, every port in
    took(a.call('set_screen_data', where={}, set={'processor_type': 'novastar-coex-1g', 'frame_rate': 60, 'bit_depth': 8}), 3)
    took(a.call('add_processors', add=[{'model': 'MX40 Pro', 'name': 'FOH'}]), 1)
    boxes = a.call('find_hardware', fits='FOH', kind='box')['models']
    took(a.call('add_boxes', add=[{'on': 'FOH', 'model': boxes[0]['id'], 'name': 'Deck'}]))
    assert {c['kind'] for c in a.call('check_data')['problems']} == {'not_plugged_in'}
    took(a.call('patch_ports', where={}, to=['Deck']))
    assert a.call('check_data')['problems'] == []

    # power: a service, a distro from a preset, every circuit in
    took(a.call('add_service', name='House', set={'rating_a': 400}))
    presets = a.call('list_distro_choices')['presets']
    took(a.call('add_distro', name='PD 1', set={'preset': presets[0]['name'], 'service': 'House'}))
    took(a.call('set_screen_power', where={}, set={'voltage': 208, 'amperage': 20}))
    took(a.call('plug_circuits', where={}, distro='PD 1'))
    assert a.call('list_circuits', only='unplugged')['circuits'] == []

    # fiber, and a length on everything
    took(a.call('add_fibers', add=[{'type': 'mtp', 'strands': 24, 'name': 'MTP A'}]))
    links = a.call('list_fiber_links', without_fiber=True)['links']
    took(a.call('patch_fiber', patch=[{'link': x['id'], 'fiber': 'MTP A'} for x in links]), len(links))
    assert a.call('auto_patch')['changed'] == 0
    assert a.call('list_fiber_links', without_fiber=True)['links'] == []
    assert a.call('check_fiber')['problems'] == []
    short = {'processor_patch': '5', 'box_patch': '5', 'power_circuit': '10'}
    left = a.call('list_cables', missing_length=True, limit=500)['cables']
    took(a.call('run_batch', name='Lengths', calls=[
        {'tool': 'set_cable_lengths', 'arguments': {'kinds': [k], 'length': short.get(k, '100')}} for k in sorted({c['kind'] for c in left})]),
        len(left))
    assert a.call('list_cables', missing_length=True)['total'] == 0

    # the paper
    found = a.call('check_power')['problems']
    assert {p['kind'] for p in found} == {'unbalanced'} and 'balance_distros' in found[0]['message']
    took(a.call('balance_distros', distros=[found[0]['distro']['name']]))
    # (what is left is said to be as good as it gets, so nobody tries again)
    assert all('balance_distros' not in p['message'] for p in a.call('check_power')['problems'])
    took(a.call('add_pull_sheet_rows', add=[{'type': 'TRUE1 Power Jump', 'length': "3'", 'qty': 5, 'notes': 'Spare'}]), 1)
    sheet = a.call('get_pull_sheet', limit=500)['rows']
    assert any('Spare' in str(r) for r in sheet) and any('MTP' in str(r) for r in sheet)
    took(a.call('set_binder', set={'venue': 'Hall A'}))
    assert 'no folder for this show' in a.refused('export_files', what='pull_sheet')
    path = tmp_path / 'Hall.json'
    path.write_text('{}', encoding='utf-8')
    show_file.note_saved(json.loads(json.dumps(app_module.current_project)), str(path))
    got = a.call('export_files', what='pull_sheet')['files'][0]
    assert (tmp_path / got['file']).read_bytes()[:2] == b'PK'

    # and all of it back, a step a call
    steps = rig.steps(page)
    assert all(s.startswith('Assistant: ') for s in steps)
    a.call('undo', steps=len(steps))
    assert rig.steps(page) == [] and whole(page) == empty
    a.call('redo', steps=len(steps))
    assert a.call('list_cables', missing_length=True)['total'] == 0 and a.call('check_data')['problems'] == []

    assert len(a.found) > 20 and {t['call'] for t in a.found.values()} >= {'use_read_tool', 'use_change_tool', 'use_delete_tool'}


def test_the_same_to_many_at_once(page, a):
    """30 screens named by a rule, every processor end patch cable 5 feet,
    and what has no length found: each in one call."""
    rig.reset()
    rig.make_screens(page, [{'name': f'Screen{i}', 'columns': 2, 'rows': 2, 'offset_x': 300 * (i % 10), 'offset_y': 300 * (i // 10)}
                            for i in range(30)])
    listed = sorted(a.call('list_screens', limit=100)['screens'], key=lambda s: (s['y'], s['x']))
    new = {s['id']: f'IMAG {i + 1}' for i, s in enumerate(listed)}
    took(a.call('update_screens', updates=[{'screen': i, 'name': n} for i, n in new.items()]), 30)
    assert {s['id']: s['name'] for s in a.call('list_screens', limit=100)['screens']} == new
    assert len(a.call('list_screens', where={'name': 'IMAG 1*'}, limit=100)['screens']) == 11
    assert len(rig.steps(page)) == 1

    fpr.build(page, {'procs': [{'name': 'MAIN', 'device': fpr.H5, 'cards': [
        {'device': fpr.H4F, 'boxes': [{'device': fpr.CVT}] * n} for n in (2, 2)]}],
        'cables': [{'kind': 'mtp', 'strands': 24, 'name': f'MTP {k}'} for k in 'AB']}, tab=False)
    links = a.call('list_fiber_links', without_fiber=True, limit=100)['links']
    took(a.call('patch_fiber', patch=[{'link': x['id'], 'fiber': 'MTP A'} for x in links]), len(links))
    ends = a.call('list_cables', kinds=['processor_patch'], missing_length=True)
    assert ends['total'] > 1
    took(a.call('set_cable_lengths', kinds=['processor_patch'], length='5'), ends['total'])
    assert a.call('list_cables', kinds=['processor_patch'], missing_length=True)['total'] == 0
    left = a.call('list_cables', missing_length=True)
    assert {c['kind'] for c in left['cables']} == {'fiber', 'box_patch'}, left

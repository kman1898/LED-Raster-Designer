"""The assistant's tools for the multis and the circuits
(assistant_areas/circuits.py, assistant-circuits.js), each called for real."""
import pytest

import assistant_power_rig as power
import assistant_rig as rig
from assistant_power_rig import _guard, a, page  # noqa: F401 (the fixtures)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


def layer(page, screen):
    return page.evaluate("(id) => window.app.project.layers.find(l => l.id === id)", screen)


def plugs(page, screen):
    return [c[2] for c in power.circuits(page, screen)]


def test_reading_the_multis_and_the_circuits(page, a):
    sl, sr, roof = power.build(page, plugged=True)
    got = a.call('list_multis')
    assert got['total'] == 3
    one, two, three = got['multis']
    assert one['screen_id'] == sl and one['plugged_in'] == {'distro': 'PD 1', 'output': 1}
    assert len(one['circuits']) == 5 and one['sockets'] == 6 and one['watts'] == 48 * 300 and one['may_carry_a'] == 16
    assert two['screen'] == 'SR' and two['plugged_in'] is None and two['may_carry_a'] == 20
    assert three['plugged_in'] == {'distro': 'PD 3', 'output': 1, 'output_type': 'soca208'}

    got = a.call('list_circuits', screens=['SL'])
    held = power.circuits(page, sl)
    assert [[c['name'], c['cabinets'], f"PD 1 1.{c['plugged_in']['socket']}"] for c in got['circuits']] == held
    first = got['circuits'][0]
    assert first['circuit'] == 1 and first['watts'] == 11 * 300 and first['amps'] == 15.87 and len(first['plugged_in']['legs']) == 2
    assert 'over' not in first and 'cabinets_on_no_circuit' not in got
    runs = a.call('list_circuits', screens=['SL'], with_cabinets=True)['circuits'][0]['runs']
    assert runs == ['R1C1-R1C8', 'R2C8-R2C6']
    assert a.call('list_circuits', only='unplugged')['total'] == len(power.circuits(page, sr)) == 4
    assert a.call('list_circuits', only='over')['total'] == 0
    assert a.call('list_circuits', limit=3)['next_cursor'] == 'at3' and rig.steps(page) == []


def test_plugging_whole_screens_into_a_distro(page, a):
    sl, sr, roof = power.build(page, rated=True)
    before = power.whole(page)
    got = power.do(page, a, 'plug_circuits', distro='PD 1', screens=['SL', 'SR'])
    assert got['changed'] == 2 and got['step'] == 'Assistant: Plug in 2 screens'
    assert got['items'][0]['plugged'] == [{'multi': 'PD 1-1', 'distro': 'PD 1', 'output': 1,
                                           'circuits': [c[0] for c in power.circuits(page, sl)]}]
    assert plugs(page, sl) == [f'PD 1 1.{n}' for n in (1, 2, 3, 4)] and plugs(page, sr) == [f'PD 1 2.{n}' for n in (1, 2, 3, 4)]
    assert a.call('get_distro', distro='PD 1')['outputs'][1]['circuits'][0]['screen'] == 'SR'
    said = a.refused('plug_circuits', distro='PD 1', screens=['SL'])
    assert 'everything on it is plugged in already' in said
    power.same_after_undo(page, before)
    assert plugs(page, sl) == [None] * 4

    # a distro with no outputs of its own takes them too
    got = power.do(page, a, 'plug_circuits', distro='PD 2', where={'name': 'S*'})
    assert got['changed'] == 2 and plugs(page, sr)[0] == 'PD 2 2.1'
    said = a.refused('plug_circuits', distro='PD 2', screens=['SL'], plugs=[{'screen': 'SL', 'distro': 'PD 2', 'output': 1, 'multi': 1}])
    assert 'Send distro with screens or where, or send plugs' in said


def test_standard_breakers_are_asked_about_first(page, a):
    sl, sr, roof = power.build(page)
    got = power.do(page, a, 'plug_circuits', ask="SL's circuits have to be laid out again: 4 circuits become 5", distro='PD 1', screens=['SL'])
    assert got['items'][0]['circuits'] == [4, 5] and plugs(page, sl) == [f'PD 1 1.{n}' for n in (1, 2, 3, 4, 5)]
    # no is no
    before = power.whole(page)
    out = power.allow(page, a.start('plug_circuits', distro='PD 1', screens=['SR']), button='Do not allow')
    assert out['isError'] and power.whole(page) == before


def test_what_a_plug_cannot_be(page, a):
    power.build(page, rated=True)
    before = power.whole(page)
    for args, why in (
            ({'distro': 'PD 1', 'screens': ['SL'], 'connector': 'stagepin'}, 'PD 1 has no stagepin outputs'),
            ({'distro': 'PD 2', 'screens': ['SL'], 'connector': 'soca'}, 'PD 2 has no outputs of its own'),
            ({'plugs': [{'screen': 'SL', 'multi': 1, 'distro': 'PD 1', 'output': 77}]}, 'PD 1 has no output 77'),
            ({'plugs': [{'screen': 'SL', 'circuits': [1], 'distro': 'PD 1', 'output': 5}]}, 'SL'),
            ({'plugs': [{'screen': 'SL', 'circuits': [1], 'distro': 'PD 1', 'output': 1, 'socket': 7}]}, 'has 6 circuits'),
            ({'plugs': [{'screen': 'SL', 'circuits': [9], 'distro': 'PD 1', 'output': 1}]}, 'SL has no circuit "9". It has 4: 1 (S1-1)'),
            ({'plugs': [{'screen': 'SL', 'multi': 4, 'distro': 'PD 1', 'output': 1}]}, 'SL has no multi "4"'),
            ({'plugs': [{'screen': 'SL', 'distro': 'PD 1', 'output': 1}]}, 'send multi, or circuits')):
        said = a.refused('plug_circuits', **args)
        assert why in said, (args, said)
    assert power.whole(page) == before and rig.steps(page) == []


def test_one_multi_or_circuit_at_a_time(page, a):
    sl, sr, roof = power.build(page, rated=True)
    got = power.do(page, a, 'plug_circuits', plugs=[{'screen': 'SL', 'multi': 1, 'distro': 'PD 1', 'output': 3},
                                                   {'screen': 'SR', 'circuits': [2, 1], 'distro': 'PD 1', 'output': 4, 'socket': 5},
                                                   {'screen': 'SR', 'circuits': [3], 'distro': 'PD 1', 'output': 4, 'socket': 2}])
    assert got['changed'] == 2
    assert plugs(page, sl) == [f'PD 1 3.{n}' for n in (1, 2, 3, 4)] and plugs(page, sr) == ['PD 1 4.6', 'PD 1 4.5', 'PD 1 4.2', None]
    # moved to another output, its name with it
    got = power.do(page, a, 'plug_circuits', plugs=[{'screen': 'SL', 'multi': 1, 'distro': 'PD 1', 'output': 2}])
    assert plugs(page, sl) == [f'PD 1 2.{n}' for n in (1, 2, 3, 4)] and got['items'][0]['moved'][0][1:] == ['PD 1 3.1', 'PD 1 2.1']
    said = a.refused('plug_circuits', plugs=[{'screen': 'SL', 'multi': 1, 'distro': 'PD 1', 'output': 4}])
    assert 'Output 4 of PD 1 has 3 free circuits and PD 1-2 has 4.' in said
    assert 'is held by SR' in a.refused('plug_circuits', plugs=[{'screen': 'SR', 'circuits': [4], 'distro': 'PD 1', 'output': 4, 'socket': 6}])


def test_unplugging(page, a):
    sl, sr, roof = power.build(page, rated=True)
    a.call('plug_circuits', distro='PD 1', screens=['SL', 'SR'])
    before = power.whole(page)
    got = power.do(page, a, 'unplug_circuits', plugs=[{'screen': 'SL', 'circuits': [4]}])
    assert plugs(page, sl)[3] is None and plugs(page, sl)[0] == 'PD 1 1.1' and len(got['items'][0]['unplugged']) == 1
    power.same_after_undo(page, before)
    power.do(page, a, 'unplug_circuits', plugs=[{'screen': 'SR', 'multi': 1}])
    assert plugs(page, sr) == [None] * 4 and plugs(page, sl)[0]
    power.same_after_undo(page, before)
    got = power.do(page, a, 'unplug_circuits', distros=['PD *'])
    assert got['changed'] == 2 and [r['name'] for r in got['refused']] == ['PD 3']
    assert 'is not plugged in' in a.refused('unplug_circuits', plugs=[{'screen': 'SL', 'circuits': [1]}])
    assert 'Roof is locked.' in a.refused('unplug_circuits', distros=['PD 3'])
    power.same_after_undo(page, before)
    assert power.do(page, a, 'unplug_circuits', screens=['SL'])['step'] == 'Assistant: Unplug SL'
    assert plugs(page, sl) == [None] * 4


def test_changing_the_multis(page, a):
    sl, sr, roof = power.build(page, rated=True)
    a.call('plug_circuits', distro='PD 2', screens=['SL'])
    got = power.do(page, a, 'update_multis', updates=[{'screen': 'SL', 'multi': 1, 'name': 'Left', 'output_type': 'l2130'}])
    assert got['changed'] == 1 and got['items'][0]['multis'][0]['name'] == 'Left' and got['items'][0]['multis'][0]['output_type'] == 'l2130'
    assert power.circuits(page, sl)[0][0].startswith('Left')
    got = power.do(page, a, 'update_multis', updates=[{'screen': 'SR', 'multi': 1, 'split_after': 2}])
    assert [len(m['circuits']) for m in a.call('list_multis', screens=['SR'])['multis']] == [2, 2]
    power.do(page, a, 'update_multis', updates=[{'screen': 'SR', 'multi': 1, 'join_next': True}])
    assert [len(m['circuits']) for m in a.call('list_multis', screens=['SR'])['multis']] == [4]
    assert 'so there is none to join' in a.refused('update_multis', updates=[{'screen': 'SR', 'multi': 1, 'join_next': True}])
    assert 'is not plugged in' in a.refused('update_multis', updates=[{'screen': 'SR', 'multi': 1, 'output_type': 'soca120'}])
    power.do(page, a, 'update_multis', updates=[{'screen': 'SL', 'multi': 'left', 'name': ''}])
    assert power.circuits(page, sl)[0][0].startswith('PD 2')


def test_naming_circuits(page, a):
    sl, sr, roof = power.build(page)
    got = power.do(page, a, 'name_circuits', names=[{'screen': 'SL', 'circuits': [1, 3], 'name': 'L#'}, {'screen': 'SR', 'name': 'R#'}])
    assert got['changed'] == 6 and [c[0] for c in power.circuits(page, sl)] == ['L1', 'S1-2', 'L2', 'S1-4']
    assert [c[0] for c in power.circuits(page, sr)] == ['R1', 'R2', 'R3', 'R4']
    power.do(page, a, 'name_circuits', names=[{'screen': 'SL', 'circuits': ['L2'], 'name': ''}])
    assert [c[0] for c in power.circuits(page, sl)] == ['L1', 'S1-2', 'S1-3', 'S1-4']


def test_sharing_circuits(page, a):
    sl, sr, roof = power.build(page, panelWatts=150, powerOrganized=True, powerMaximize=False)
    ways = "(id) => window.app.screenCircuits(window.app.project.layers.find(l => l.id === id)).map(c => (c.runIds || [1]).length)"
    assert page.evaluate(ways, sl) == [1, 1]   # three whole rows each, no splitter
    before = power.whole(page)
    got = power.do(page, a, 'share_circuits', screens=['SL'], ways=3)
    assert got['step'] == 'Assistant: 3fer SL' and page.evaluate(ways, sl) == [3, 3]
    assert got['items'][0]['shared'] == [[c['name'], '3fer'] for c in a.call('list_circuits', screens=['SL'])['circuits']]
    # some of them apart, then the whole screen
    power.do(page, a, 'share_circuits', screen='SL', circuits=[1], ways=1)
    assert sorted(page.evaluate(ways, sl)) == [1, 1, 1, 3]
    power.do(page, a, 'share_circuits', screens=['SL'], ways=1)
    assert page.evaluate(ways, sl) == [1] * 6
    power.do(page, a, 'share_circuits', screen='SL', circuits=[1, 2], ways=2)
    assert sorted(page.evaluate(ways, sl)) == [1, 1, 1, 1, 2]
    assert 'Set max_splitter' in a.refused('share_circuits', screens=['SL'], ways=4)
    assert 'Sharing is off for SR' in a.refused('share_circuits', screen='SR', circuits=[1, 2], ways=2)
    for _ in range(3):
        page.evaluate("() => window.app.undo()")
    power.same_after_undo(page, before)


def test_drawing_on_an_automatic_screen(page, a):
    sl, sr, roof = power.build(page, rated=True)
    a.call('plug_circuits', distro='PD 1', screens=['SL'])
    before = power.whole(page)
    got = power.do(page, a, 'draw_circuits', drawings=[{'screen': 'SL', 'circuits': [{'circuit': 2, 'cabinets': ['R6C1-R1C1', 'R1C2-R6C2']}]}])
    assert got['changed'] == 1 and got['items'][0]['circuits_by_hand']
    two = a.call('list_circuits', screens=['SL'], with_cabinets=True)['circuits'][1]
    assert two['runs'] == ['R6C1-R1C1', 'R1C2-R6C2'] and two['drawn_by_hand'] and two['plugged_in']['output'] == 1
    assert sum(c[1] for c in power.circuits(page, sl)) == 48   # the rest stays on the automatic circuits
    assert a.call('list_circuits', only='over')['total'] == 0
    # given back
    power.do(page, a, 'clear_circuits', screens=['SL'], to='automatic')
    assert layer(page, sl).get('powerCustomOverrides') in (None, [])
    # cleared and left on nothing
    assert [c[1] for c in power.circuits(page, sl)] == [13, 13, 13, 9]
    got = power.do(page, a, 'clear_circuits', screens=['SL'], circuits=[1], to='empty')
    assert got['items'][0]['cabinets_on_no_circuit'] == [0, 13]
    assert a.call('list_circuits', screens=['SL'])['cabinets_on_no_circuit'] == [{'id': sl, 'name': 'SL', 'cabinets': 13}]
    power.do(page, a, 'draw_circuits', drawings=[{'screen': 'SL', 'circuits': [{'circuit': 1, 'cabinets': ['R1C1-R1C8', 'R2C8-R2C4']}]}])
    assert 'cabinets_on_no_circuit' not in a.call('list_circuits', screens=['SL'])
    for _ in range(3):
        page.evaluate("() => window.app.undo()")
    power.same_after_undo(page, before)


def test_what_a_drawing_cannot_be(page, a):
    power.build(page)
    before = power.whole(page)
    for drawing, why in (
            ({'circuits': [{'circuit': 1, 'cabinets': ['R1C1-R2C8']}]}, 'is not one straight line'),
            ({'circuits': [{'circuit': 1, 'cabinets': ['R9C1']}]}, 'goes past SL, which is 6 rows and 8 columns'),
            ({'circuits': [{'circuit': 1, 'cabinets': ['R1C1', 'R1C1']}]}, 'is in this drawing twice'),
            ({'circuits': [{'circuit': 12, 'cabinets': ['R1C1']}]}, 'SL has circuits 1 to 4'),
            ({'circuits': [{'circuit': 1, 'cabinets': ['R1C1-R1C8', 'R2C8-R2C1']}]}, 'full'),
            ({'fill': {'pattern': 'tl-v'}}, 'fill is for a screen drawn by hand')):
        said = a.refused('draw_circuits', drawings=[{'screen': 'SL', **drawing}])
        assert why in said, (drawing, said)
    assert 'Roof is locked.' in a.refused('draw_circuits', drawings=[{'screen': 'Roof', 'circuits': [{'circuit': 1, 'cabinets': ['R1C1']}]}])
    assert power.whole(page) == before and rig.steps(page) == []


def test_drawing_a_whole_screen_by_hand(page, a):
    sl, sr, roof = power.build(page, rated=True)
    before = power.whole(page)
    got = power.do(page, a, 'draw_circuits', drawings=[{'screen': 'SL', 'custom': True, 'circuits': [
        {'circuit': 1, 'cabinets': ['R1C1-R1C8']}, {'circuit': 2, 'cabinets': ['R2C1-R2C8']}]}])
    assert got['items'][0]['drawn_by_hand'] == [False, True] and got['items'][0]['cabinets_on_no_circuit'] == [0, 32]
    assert [c[1] for c in power.circuits(page, sl)] == [8, 8]
    a.call('plug_circuits', distro='PD 1', screens=['SL'])
    a.call('name_circuits', names=[{'screen': 'SL', 'circuits': [1], 'name': 'Top'}])
    # drawn again they keep their plugs and names, also where they swap cabinets
    power.do(page, a, 'draw_circuits', drawings=[{'screen': 'SL', 'circuits': [
        {'circuit': 1, 'cabinets': ['R2C8-R2C1']}, {'circuit': 2, 'cabinets': ['R1C8-R1C3']}]}])
    assert power.circuits(page, sl) == [['Top', 8, 'PD 1 1.1'], ['PD 1-1-2', 6, 'PD 1 1.2']]
    assert 'Draw that one in the same call, or clear it first' in a.refused('draw_circuits', drawings=[{'screen': 'SL', 'circuits': [
        {'circuit': 1, 'cabinets': ['R1C8']}]}])
    # the rest by a pattern, then everything new by another
    power.do(page, a, 'draw_circuits', drawings=[{'screen': 'SL', 'fill': {'pattern': 'tl-h', 'cabinets': ['R3C1-R3C8', 'R4C1-R4C8', 'R5C1-R5C8', 'R6C1-R6C8']}}])
    assert [c[1] for c in power.circuits(page, sl)] == [8, 6, 13, 13, 6] and a.call('list_circuits', only='over')['total'] == 0
    power.do(page, a, 'draw_circuits', drawings=[{'screen': 'SL', 'fill': {'pattern': 'bl-v'}}])
    assert sum(c[1] for c in power.circuits(page, sl)) == 48
    assert a.call('list_circuits', screens=['SL'], with_cabinets=True)['circuits'][0]['runs'][0] == 'R6C1-R1C1'
    got = power.do(page, a, 'clear_circuits', screens=['SL'], circuits=[2], to='empty')
    assert got['items'][0]['cabinets_on_no_circuit'][1] > 0
    got = power.do(page, a, 'clear_circuits', screens=['SL'], to='automatic')
    assert got['items'][0]['drawn_by_hand'] == [True, False] and [c[1] for c in power.circuits(page, sl)] == [13, 13, 13, 9]
    while rig.steps(page)[1:]:
        page.evaluate("() => window.app.undo()")
    power.same_after_undo(page, before)


def test_a_group_is_one_wall(page, a):
    sl, sr, roof = power.build(page, rated=True)
    page.evaluate("(id) => { window.app.project.layers.find(l => l.id === id).offset_x = 1024; }", sr)
    power.group(page, [sl, sr])
    before = power.whole(page)
    # drawn by hand, a circuit of the one runs onto the other
    got = power.do(page, a, 'draw_circuits', drawings=[{'screen': 'SL', 'custom': True, 'circuits': [
        {'circuit': 1, 'cabinets': ['R1C1-R1C8', 'SR R1C1-R1C4']}, {'circuit': 2, 'cabinets': ['SR R2C1-R2C8']}]}])
    assert got['items'][0]['cabinets_on_no_circuit'] == [0, 96 - 20]
    runs = [c['runs'] for c in a.call('list_circuits', screens=['SL'], with_cabinets=True)['circuits']]
    assert runs == [['R1C1-R1C8', 'SR R1C1-R1C4'], ['SR R2C1-R2C8']]
    assert {x['name']: x['cabinets'] for x in a.call('list_circuits')['cabinets_on_no_circuit']} == {'SL': 40, 'SR': 36}
    # either screen names the wall's circuits
    power.do(page, a, 'name_circuits', names=[{'screen': 'SR', 'circuits': [2], 'name': 'Two'}])
    assert [c[0] for c in power.circuits(page, sl)][1] == 'Two'
    got = power.do(page, a, 'plug_circuits', distro='PD 1', screens=['SL', 'SR'])
    assert got['changed'] == 1 and plugs(page, sl) == ['PD 1 1.1', 'PD 1 1.2']
    for _ in range(2):
        page.evaluate("() => window.app.undo()")
    power.same_after_undo(page, before)


def test_outputs_of_another_voltage(page, a):
    sl, sr, roof = power.build(page, rated=True)
    # as its Edison outputs dragged onto the screen: the circuits are laid out for 120 V
    got = a.result('plug_circuits', {'distro': 'PD 1', 'screens': ['SR'], 'connector': 'edison', 'dry_run': True})
    print(got)
    assert got['isError'] and 'found no place on PD 1' in got['content'][0]['text']
    assert rig.steps(page) == []

"""The assistant's tools for a screen's data: its settings and the ports
drawn by hand (assistant-data.js)."""
import pytest

import assistant_link
import assistant_rig as rig
from conftest import open_app


@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    yield rig.Assistant(e2e_server)
    assistant_link.set_on(False)


@pytest.fixture(scope='module')
def page(pw_browser, e2e_server, a):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 900})
    p = context.new_page()
    p.errors = []
    p.on('pageerror', lambda e: p.errors.append(str(e)))
    open_app(p, e2e_server)
    yield p
    assert p.errors == []
    context.close()


@pytest.fixture()
def wall(page):
    """SL 1 and SR 1 of several ports, IMAG of one, SL 1 and SR 1 plugged in."""
    rig.reset()
    page.bring_to_front()
    ids = rig.make_screens(page, [
        {'name': 'SL 1', 'columns': 12, 'rows': 6}, {'name': 'SR 1', 'columns': 12, 'rows': 6, 'offset_x': 1600},
        {'name': 'IMAG', 'offset_y': 1000}])
    rig.plug_in(page, 'novastar-mctrl4k', 'ONE', ids[:2])
    return ids


def data(a, screen='SL 1', **args):
    return a.call('get_screen_data', screens=[screen], **args)['screens'][0]


def stored(page, i):
    """Screen `i` as the page and the server hold it, which are the same."""
    both = rig.show_json(page)
    drawn = ('flowPattern', 'customPortPaths', 'customPortOverrides', 'bitDepth', 'frameRate', 'processorType')
    assert [{k: l.get(k) for k in drawn} for l in both['page']] == [{k: l.get(k) for k in drawn} for l in both['server']]
    return both['server'][i]


def test_a_screens_data_is_read(page, a, wall):
    got = data(a, with_cabinets=True)
    assert got['processor_type'] == 'novastar-armor' and got['pattern'] == 'tl-h' and got['bit_depth'] == 8
    assert got['ports_needed'] == len(got['ports']) > 1
    first = got['ports'][0]
    assert first['plugged_in']['on'] == 'ONE' and first['runs'][0].startswith('R1C1-') and 0 < first['load_percent'] <= 100
    assert sum(p['cabinets'] for p in got['ports']) == 72
    assert data(a, 'IMAG')['ports'][0]['plugged_in'] is None


def test_settings_of_many_screens_in_one_step(page, a, wall):
    before = rig.show_json(page)
    put = {'bit_depth': 10, 'frame_rate': 50, 'pattern': 'br-v', 'mapping': 'max-capacity', 'port_order': 'down', 'port_names': 'D#'}
    dry = a.call('set_screen_data', where={}, set=put, dry_run=True)
    assert dry['changed'] == 3 and rig.show_json(page) == before
    got = a.call('set_screen_data', where={}, set=put)
    assert got['changed'] == 3 and got['items'][0]['from_to']['bit_depth'] == [8, 10]
    assert got['step'] == 'Assistant: Data settings of 3 screens' and len(rig.steps(page)) == 1
    for name in ('SL 1', 'SR 1', 'IMAG'):
        now = data(a, name)
        assert {k: now[k] for k in put} == put, name
    l = stored(page, 0)
    assert (l['bitDepth'], l['frameRate'], l['flowPattern'], l['portMappingMode']) == (10, 50, 'br-v', 'max-capacity')
    a.call('undo')
    assert rig.show_json(page)['server'] == before['server']


def test_jumper_lengths(page, a, wall):
    assert [data(a)[k] for k in ('jumper_vertical', 'jumper_horizontal')] == [6, 6]
    got = a.call('set_screen_data', screens=['SL 1', 'SR 1'], set={'jumper_vertical': 2.5, 'jumper_horizontal': None})
    assert got['changed'] == 2 and got['items'][0]['from_to'] == {'jumper_vertical': [6, 2.5], 'jumper_horizontal': [6, None]}
    assert [(l.get('dataJumpV'), l.get('dataJumpH')) for l in rig.show_json(page)['server']] == [(2.5, None), (2.5, None), (None, None)]
    sheet = a.call('get_pull_sheet', part='positions', position='SL 1', limit=200)['rows']
    assert any(str(r['length']).startswith('2.5') for r in sheet), sheet
    a.call('undo')
    assert data(a)['jumper_horizontal'] == 6 and len(rig.steps(page)) == 0
    # the cables of a mirror are its own
    a.call('update_screens', screens=['IMAG'], set={'columns': 12, 'rows': 6})
    a.call('set_screen_data', screens=['IMAG'], set={'mirror_of': 'SL 1', 'match': True})
    assert a.call('set_screen_data', screens=['IMAG'], set={'jumper_vertical': 3})['changed'] == 1


def test_a_processor_type_takes_only_what_it_has(page, a, wall):
    assert 'IMAG is at bit_depth 8, which megapixel-1g does not have. Send bit_depth too, one of 10, 12' in a.refused(
        'set_screen_data', screens=['IMAG'], set={'processor_type': 'megapixel-1g'})
    said = a.refused('set_screen_data', screens=['IMAG'], set={'processor_type': 'brompton', 'frame_rate': 999})
    assert 'frame_rate: 999 was sent; brompton takes' in said
    a.call('set_screen_data', screens=['IMAG'], set={'processor_type': 'brompton', 'bit_depth': 10, 'frame_rate': 60})
    assert data(a, 'IMAG')['processor_type'] == 'brompton' and stored(page, 2)['processorType'] == 'brompton'
    assert 'is in no group' in a.refused('set_screen_data', screens=['IMAG'], set={'group_as_one': False})
    assert 'set is empty' in a.refused('set_screen_data', screens=['IMAG'], set={})


def test_one_port_is_drawn_and_the_rest_stay_automatic(page, a, wall):
    was = data(a, with_cabinets=True)
    server = rig.show_json(page)['server']
    n = was['ports'][0]['cabinets']
    assert n == 36                          # three rows of twelve
    row = ['R1C12-R1C1', 'R2C1-R2C12', 'R3C12-R3C1']
    got = a.call('draw_ports', drawings=[{'screen': 'SL 1', 'ports': [{'port': 1, 'cabinets': row}]}])
    assert got['items'][0]['drawn'] == [{'port': 1, 'cabinets': n}] and len(rig.steps(page)) == 1
    now = data(a, with_cabinets=True)
    assert now['ports'][0]['runs'] == row and now['ports'][0]['drawn'] is True
    assert now['ports'][1]['runs'] == was['ports'][1]['runs'] and now['ports'][0]['plugged_in'] == was['ports'][0]['plugged_in']
    assert stored(page, 0)['customPortOverrides'] == [1]
    # a cabinet another port has is refused, and nothing is left half drawn
    said = a.refused('draw_ports', drawings=[{'screen': 'SL 1', 'ports': [{'port': 1, 'cabinets': ['R1C1', 'R6C12']}]}])
    assert 'is already wired to' in said and 'R6C12' in said
    assert data(a, with_cabinets=True) == now
    a.call('clear_drawn_ports', screens=['SL 1'], to='automatic', ports=[1])
    assert data(a, with_cabinets=True)['ports'] == was['ports']
    a.call('undo')
    a.call('undo')
    assert rig.show_json(page)['server'] == server


def test_a_whole_screen_is_drawn_by_hand(page, a, wall):
    server = rig.show_json(page)['server']
    drawing = {'screen': 'IMAG', 'custom': True, 'ports': [
        {'port': 1, 'cabinets': ['R1C1-R1C4', 'R2C4-R2C1']}, {'port': 2, 'cabinets': ['R3C1-R3C3']}]}
    got = a.call('draw_ports', drawings=[drawing])
    assert got['items'][0]['cabinets_with_no_port'] == 1 and got['items'][0]['ports_needed'] == 2
    l = stored(page, 2)
    assert l['flowPattern'] == 'custom' and [len(l['customPortPaths'][k]) for k in ('1', '2')] == [8, 3]
    assert [p['runs'] for p in data(a, 'IMAG', with_cabinets=True)['ports']] == [['R1C1-R1C4', 'R2C4-R2C1'], ['R3C1-R3C3']]
    a.call('undo')
    assert rig.show_json(page)['server'] == server
    a.call('redo')
    more = a.call('draw_ports', drawings=[{'screen': 'IMAG', 'ports': [{'port': 2, 'cabinets': ['R3C1-R3C4']}]}])
    assert 'cabinets_with_no_port' not in more['items'][0]
    a.call('clear_drawn_ports', screens=['IMAG'], to='empty', ports=[2])
    assert data(a, 'IMAG')['ports_needed'] == 1
    assert 'drawn by hand, so a pattern' in a.refused('set_screen_data', screens=['IMAG'], set={'pattern': 'tl-v'})
    a.call('clear_drawn_ports', screens=['IMAG'], to='automatic')
    assert data(a, 'IMAG')['pattern'] == 'tl-h' and data(a, 'IMAG')['ports'][0]['cabinets'] == 12


def test_what_cannot_be_drawn(page, a, wall):
    def no(screen='IMAG', **d):
        return a.refused('draw_ports', drawings=[{'screen': screen, **d}])
    cab = ['R1C1']
    assert 'no gaps' in no(custom=True, ports=[{'port': 2, 'cabinets': cab}])
    assert 'Send custom: true' in no(ports=[{'port': 2, 'cabinets': cab}])
    assert 'in this drawing twice' in no(custom=True, ports=[{'port': 1, 'cabinets': ['R1C1-R1C2', 'R1C2']}])
    assert 'goes past IMAG' in no(ports=[{'port': 1, 'cabinets': ['R1C1-R1C9']}])
    assert 'not one straight line' in no(ports=[{'port': 1, 'cabinets': ['R1C1-R2C2']}])
    assert 'Write "R1C1"' in no(ports=[{'port': 1, 'cabinets': ['top row']}])
    assert 'is full' in no('SL 1', custom=True, ports=[{'port': 1, 'cabinets': [f'R{r}C1-R{r}C12' for r in range(1, 7)]}])
    assert rig.steps(page) == [] and not stored(page, 0).get('customPortPaths')


def test_emptied_ports_wait_to_be_drawn(page, a, wall):
    was = data(a)
    a.call('clear_drawn_ports', screens=['SL 1'], to='empty', ports=[1])
    assert data(a)['cabinets_with_no_port'] == was['ports'][0]['cabinets']
    assert 'do not go back to automatic' in a.refused('clear_drawn_ports', screens=['SL 1'], to='automatic')
    a.call('draw_ports', drawings=[{'screen': 'SL 1', 'ports': [{'port': 1, 'cabinets': ['R1C1-R1C12', 'R2C12-R2C1', 'R3C1-R3C12']}]}])
    now = data(a)
    assert 'cabinets_with_no_port' not in now and now['ports'][1] == was['ports'][1]
    assert now['ports'][0] == {**was['ports'][0], 'drawn': True}


def test_a_mirror_is_matched_when_asked(page, a, wall):
    a.call('unplug_ports', screens=['SR 1'])
    a.call('set_screen_data', screens=['SR 1'], set={'frame_rate': 30, 'pattern': 'br-v'})
    before, n = rig.show_json(page)['server'], len(rig.steps(page))
    for dry in (True, False):
        said = a.refused('set_screen_data', screens=['SR 1'], set={'mirror_of': 'SL 1'}, dry_run=dry)
        assert 'SR 1 cannot mirror SL 1 while their settings differ: SR 1 runs at 30 fps and SL 1 at 60' in said and 'match: true' in said
    assert 'from the screen it copies' in a.refused('set_screen_data', screens=['SR 1'], set={'mirror_of': 'SL 1', 'match': True, 'frame_rate': 50})
    assert 'match goes with mirror_of' in a.refused('set_screen_data', screens=['SR 1'], set={'match': True})
    assert '4 x 3' in a.refused('set_screen_data', screens=['IMAG'], set={'mirror_of': 'SL 1', 'match': True})
    got = a.call('set_screen_data', screens=['SR 1'], set={'mirror_of': 'SL 1', 'match': True})
    assert len(got['items'][0]['from_to']['matched'][0]) == 2
    now = data(a, 'SR 1')
    assert (now['mirror_of'], now['frame_rate'], now['pattern']) == ('SL 1', 60, 'tl-h') and len(rig.steps(page)) == n + 1
    a.call('undo')
    assert rig.show_json(page)['server'] == before


def test_ports_redrawn_as_one(page, a, wall):
    # three short ports drawn by hand, the first two made one
    rows = [{'port': n, 'cabinets': [f'R{n}C1-R{n}C4']} for n in (1, 2, 3)]
    a.call('draw_ports', drawings=[{'screen': 'IMAG', 'custom': True, 'ports': rows}])
    before, n = rig.show_json(page)['server'], len(rig.steps(page))
    args = {'redraws': [{'screen': 'IMAG', 'ports': [2, 1]}]}
    assert a.call('redraw_ports_as_one', **args, dry_run=True)['items'][0]['from_to'] == {'ports': [[1, 2], 1]}
    assert rig.show_json(page)['server'] == before
    got = a.call('redraw_ports_as_one', **args)
    assert got['items'][0]['cabinets'] == 8 and got['items'][0]['ports_needed'] == 2 and len(rig.steps(page)) == n + 1
    assert [p['runs'] for p in data(a, 'IMAG', with_cabinets=True)['ports']] == [['R1C1-R1C4', 'R2C1-R2C4'], ['R3C1-R3C4']]
    a.call('undo')
    assert rig.show_json(page)['server'] == before
    # in an order of its own, and with some left out
    snake = ['R1C1-R1C4', 'R2C4-R2C2']
    got = a.call('redraw_ports_as_one', redraws=[{'screen': 'IMAG', 'ports': [1, 2], 'cabinets': snake}])
    assert got['items'][0]['cabinets_with_no_port'] == 1
    assert data(a, 'IMAG', with_cabinets=True)['ports'][0]['runs'] == snake
    a.call('undo')
    assert rig.show_json(page)['server'] == before
    assert 'has no port 9' in a.refused('redraw_ports_as_one', redraws=[{'screen': 'IMAG', 'ports': [1, 9]}])
    assert 'one port takes' in a.refused('redraw_ports_as_one', redraws=[{'screen': 'SL 1', 'ports': [1, 2]}])
    assert 'already wired' in a.refused('redraw_ports_as_one', redraws=[{'screen': 'IMAG', 'ports': [1, 2], 'cabinets': ['R1C1-R1C4', 'R3C1']}])
    assert rig.show_json(page)['server'] == before and not page.evaluate('() => !!window.app._mergeRedraw')


def test_ports_of_an_automatic_screen_redrawn_as_one(page, a, wall):
    a.call('draw_ports', drawings=[{'screen': 'SL 1', 'ports': [{'port': n, 'cabinets': [f'R{n}C1-R{n}C4']} for n in (1, 2)]}])
    was = data(a)
    before, plugged = rig.show_json(page)['server'], rig.hardware(page)
    a.call('redraw_ports_as_one', redraws=[{'screen': 'SL 1', 'ports': [1, 2]}])
    now = data(a, with_cabinets=True)
    assert now['ports_needed'] == was['ports_needed'] - 1 and now['ports'][0]['drawn']
    assert now['ports'][0]['runs'] == ['R1C1-R1C4', 'R2C1-R2C4']
    a.call('undo')
    assert rig.show_json(page)['server'] == before and rig.hardware(page) == plugged


def test_how_the_data_tab_draws(page, a, wall):
    before = rig.show_json(page)['server']
    was = a.call('get_data_look', screens=['SL 1'])['screens'][0]
    look = {'show_name': False, 'name_size': 44, 'port_info': True, 'port_load': True, 'cable_tags': True, 'line_color': '#112233',
            'random_colors': True, 'arrow_color': '#445566', 'line_width': 3, 'label_size': 50, 'port_color': '#010203',
            'port_text_color': '#FFEEDD', 'backup_color': '#0A0B0C', 'backup_text_color': '#ABCDEF'}
    assert set(was) == {'id', 'name', *look} and was['show_name'] is True
    dry = a.call('set_data_look', where={'name': 'S*'}, set=look, dry_run=True)
    assert rig.show_json(page)['server'] == before
    got = a.call('set_data_look', where={'name': 'S*'}, set=look)
    assert got['items'] == dry['items'] and got['changed'] == 2 and rig.steps(page) == ['Assistant: Data look of 2 screens']
    for l in a.call('get_data_look', where={'name': 'S*'})['screens']:
        assert {k: l[k] for k in look} == look
    both = rig.show_json(page)
    assert all(l['showLabelNameDataFlow'] is False and l['dataFlowColor'] == '#112233' for l in both['server'][:2])
    assert both['server'][2] == before[2]
    a.call('undo')
    assert rig.show_json(page)['server'] == before
    assert 'set.line_color: "#GG0000" was sent' in a.refused('set_data_look', screens=['SL 1'], set={'line_color': '#GG0000'})


def test_names_typed_for_a_screens_own_ports(page, a, wall):
    before = rig.show_json(page)['server']
    got = a.call('name_screen_ports', screens=['IMAG', 'SL 1'], names='A#', backup_names='B#')
    n = data(a)['ports_needed']
    assert [i['from_to']['names'] for i in got['items']] == [[None, 'A1'], [None, f'A1 to A{n}']]
    assert rig.steps(page) == ['Assistant: Name the ports of 2 screens']
    look = a.call('get_data_look', screens=['SL 1', 'IMAG'])['screens']
    assert look[0]['typed_names'] == {str(i): f'A{i}' for i in range(1, n + 1)} and look[1]['typed_backup_names'] == {'1': 'B1'}
    a.call('name_screen_ports', where={}, clear=True)
    assert 'typed_names' not in a.call('get_data_look', screens=['SL 1'])['screens'][0]
    a.call('undo')
    a.call('undo')
    assert rig.show_json(page)['server'] == before
    assert f'all {n} ports of SL 1' in a.refused('name_screen_ports', screens=['SL 1'], names='MAIN')
    assert 'or clear: true' in a.refused('name_screen_ports', screens=['SL 1'])


def test_a_mirror_and_a_group(page, a, wall):
    a.call('unplug_ports', screens=['SR 1'])
    a.call('set_screen_data', screens=['SR 1'], set={'mirror_of': 'SL 1'})
    assert data(a, 'SR 1')['mirror_of'] == 'SL 1'
    assert 'mirrors SL 1' in a.refused('set_screen_data', screens=['SR 1'], set={'bit_depth': 10})
    a.call('set_screen_data', screens=['SR 1'], set={'mirror_of': None})
    assert 'mirror_of' not in data(a, 'SR 1')
    assert 'one screen at a time' in a.refused('set_screen_data', where={}, set={'mirror_of': None})
    page.evaluate("""async (ids) => {
        window.app._assistantSelect({ ids, current: ids[0] });
        await window.app.groupSelectedLayers();
        await window.app._assistantSettled();
    }""", wall[:2])
    as_one = data(a, with_cabinets=True)
    assert as_one['group_as_one'] is True
    got = a.call('set_screen_data', screens=['SL 1'], set={'group_as_one': False})
    assert got['items'][0]['from_to'] == {'group_as_one': [True, False]} and data(a)['group_as_one'] is False
    # a port drawn across the two, named the way it is read back
    wall_run = ['R1C11-R1C12', 'SR 1 R1C1-R1C2']
    a.call('draw_ports', drawings=[{'screen': 'SL 1', 'custom': True, 'ports': [{'port': 1, 'cabinets': wall_run}]}])
    assert data(a, with_cabinets=True)['ports'][0]['runs'] == wall_run

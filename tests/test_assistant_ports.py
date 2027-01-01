"""The assistant's tools for the ports, the snakes and the data checks
(assistant-ports.js, assistant-snakes.js, assistant-checks.js)."""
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
    """SL 1 and SR 1 of several ports, IMAG of one, and two processors with
    nothing on them."""
    rig.reset()
    page.bring_to_front()
    ids = rig.make_screens(page, [
        {'name': 'SL 1', 'columns': 12, 'rows': 6, 'processorType': 'novastar-armor'}, {'name': 'SR 1', 'columns': 12, 'rows': 6, 'offset_x': 1600},
        {'name': 'IMAG', 'offset_y': 1000}])
    rig.plug_in(page, 'novastar-mctrl4k', 'ONE')
    rig.plug_in(page, 'novastar-mctrl4k', 'TWO')
    return ids


def where(a, screen):
    """{the screen's port: (unit, port)}"""
    got = a.call('get_screen_data', screens=[screen])['screens'][0]
    return {p['port']: p['plugged_in'] and (p['plugged_in']['on'], p['plugged_in']['port']) for p in got['ports']}


def test_screens_are_filled_in_order(page, a, wall):
    before = rig.hardware(page)
    dry = a.call('patch_ports', where={'name': 'S*'}, to=['ONE', 'TWO'], dry_run=True)
    assert rig.hardware(page) == before and rig.steps(page) == []
    got = a.call('patch_ports', where={'name': 'S*'}, to=['ONE', 'TWO'])
    assert got['items'] == dry['items'] and got['step'] == 'Assistant: Plug in 2 screens'
    n = len(where(a, 'SL 1'))
    assert n > 1 and where(a, 'SL 1') == {i: ('ONE', i) for i in range(1, n + 1)}
    assert where(a, 'SR 1') == {i: ('ONE', n + i) for i in range(1, n + 1)}
    used = a.call('list_ports', show='used')
    assert used['total'] == 2 * n
    first = used['ports'][0]
    assert first['feeds'] == [{'screen': 'SL 1', 'id': wall[0], 'screen_port': 1}] and 0 < first['load_percent'] <= 100
    assert a.call('list_ports', show='free', on=['ONE'])['total'] == 16 - 2 * n
    assert a.call('list_ports', screens=['SR 1'])['total'] == n
    a.call('undo')
    assert rig.hardware(page) == before


def test_one_port_at_a_time_moves_swaps_and_shares(page, a, wall):
    a.call('patch_ports', screens=['SL 1'], to=['ONE'])
    n = len(rig.steps(page))
    before = rig.hardware(page)
    got = a.call('patch_ports', patches=[{'screen': 'SL 1', 'screen_port': 1, 'on': 'TWO', 'port': 9}])
    assert got['items'][0]['from'] == {'on': 'ONE', 'port': 1} and where(a, 'SL 1')[1] == ('TWO', 9)
    assert len(rig.steps(page)) == n + 1
    a.call('undo')
    assert rig.hardware(page) == before
    a.call('patch_ports', patches=[{'screen': 'SL 1', 'screen_port': 1, 'on': 'ONE', 'port': 2},
                                   {'screen': 'SL 1', 'screen_port': 2, 'on': 'ONE', 'port': 1}])
    assert where(a, 'SL 1')[1] == ('ONE', 2) and where(a, 'SL 1')[2] == ('ONE', 1)
    onto = {'screen': 'IMAG', 'screen_port': 1, 'on': 'ONE', 'port': 1}
    assert 'has SL 1 port 2 on it' in a.refused('patch_ports', patches=[onto])
    a.call('patch_ports', patches=[{**onto, 'share': True}])
    assert len(a.call('list_ports', on=['ONE'], limit=1)['ports'][0]['feeds']) == 2
    assert 'overlap' in [p['kind'] for p in a.call('check_data')['problems']]


def test_what_cannot_be_plugged_in(page, a, wall):
    before = rig.hardware(page)
    rig.plug_in(page, 'novastar-mx40-pro', 'MX')
    assert 'runs novastar-coex-1g' in a.refused('patch_ports', screens=['SL 1'], to=['MX'])
    one = {'screen': 'SL 1', 'screen_port': 1, 'on': 'ONE', 'port': 1}
    assert 'has no port 17. Its ports are 1-16' in a.refused('patch_ports', patches=[{**one, 'port': 17}])
    assert 'so there is no port 99 of it' in a.refused('patch_ports', patches=[{**one, 'screen_port': 99}])
    assert 'in this call twice' in a.refused('patch_ports', patches=[one, {**one, 'screen_port': 2}])
    assert 'to is missing' in a.refused('patch_ports', screens=['SL 1'])
    assert 'either screens' in a.refused('patch_ports', screens=['SL 1'], to=['ONE'], patches=[one])
    assert rig.hardware(page)['pins'] == before['pins'] and rig.steps(page) == []


def test_a_second_screen_on_a_copying_processor_mirrors_the_first(page, a, wall):
    rig.plug_in(page, 'novastar-vx1000', 'VX')
    a.call('update_cards', updates=[{'card': 'VX', 'mode': 'Copy'}])
    a.call('add_boxes', add=[{'on': 'VX', 'model': 'CVT10-S', 'name': 'DECK'}, {'on': 'VX', 'model': 'CVT10-S', 'name': 'COPY'}])
    before = rig.show_json(page)['server']
    n = len(rig.steps(page))
    got = a.call('patch_ports', screens=['SL 1', 'SR 1'], to=['VX'])
    assert got['items'][1]['mirrors'] == 'SL 1' and len(rig.steps(page)) == n + 1
    copy = a.call('list_ports', on=['COPY'], show='used')['ports'][0]
    assert copy['feeds'][0]['as'] == 'mirror' and copy['copies'] == {'on': 'DECK', 'port': 1}
    assert a.call('unplug_ports', screens=['SR 1'])['refused'][0]['why'].startswith('mirrors another screen')
    a.call('undo')
    assert rig.show_json(page)['server'] == before


def test_unplugging(page, a, wall):
    a.call('patch_ports', where={}, to=['ONE'])
    full = rig.hardware(page)
    n = len(where(a, 'SL 1'))
    def back(**args):
        got = a.call('unplug_ports', **args)
        state = (where(a, 'SL 1'), where(a, 'IMAG'))
        a.call('undo')
        assert rig.hardware(page) == full
        return got, state
    assert a.call('unplug_ports', on=['ONE'], dry_run=True)['changed'] == 1 and rig.hardware(page) == full
    _, (sl, imag) = back(screens=['SL 1'])
    assert set(sl.values()) == {None} and imag[1]
    _, (sl, imag) = back(screens=['SL 1'], screen_ports=[2])
    assert sl[2] is None and sl[1] == ('ONE', 1)
    _, (sl, imag) = back(ports=[{'on': 'ONE', 'ports': [1]}])
    assert sl[1] is None and sl[2]
    got, (sl, imag) = back(on=['ONE'])
    assert got['items'] == [{'id': got['items'][0]['id'], 'name': 'ONE', 'unplugged': 'everything on it'}]
    assert set(sl.values()) | set(imag.values()) == {None}
    assert a.call('unplug_ports', on=['TWO'])['changed'] == 0
    assert 'Say what to unplug' in a.refused('unplug_ports')
    assert n > 1


def test_a_port_has_its_own_name_and_backup(page, a, wall):
    got = a.call('update_ports', updates=[{'on': 'ONE', 'port': 3, 'name': 'SPARE', 'backup_name': 'SPARE B'}])
    assert got['items'][0]['from_to']['name'][1] == 'SPARE'
    assert a.call('list_ports', on=['ONE'], limit=3)['ports'][2]['name'] == 'SPARE'
    a.call('update_ports', updates=[{'on': 'ONE', 'port': 'spare', 'name': ''}])
    assert a.call('list_ports', on=['ONE'], limit=3)['ports'][2]['name'] != 'SPARE'
    by_hand = {'on': 'ONE', 'port': 1, 'backup': {'on': 'TWO', 'port': 5}}
    assert 'does not take a backup picked port by port' in a.refused('update_ports', updates=[by_hand])
    a.call('update_processors', updates=[{'processor': 'ONE', 'redundancy': 'port'}])
    a.call('update_cards', updates=[{'card': 'ONE', 'redundancy': 'by_hand'}])
    a.call('patch_ports', screens=['SL 1'], to=['ONE'])
    a.call('update_ports', updates=[by_hand])
    port = a.call('list_ports', on=['ONE'], limit=1)['ports'][0]
    assert port['backup'] == {'on': 'TWO', 'port': 5}
    there = a.call('list_ports', on=['TWO'], limit=5)['ports'][4]
    assert there['backs_up'] == {'on': 'ONE', 'port': 1} and there['feeds'][0]['as'] == 'backup'
    assert 'is the backup of another port' in a.refused(
        'patch_ports', patches=[{'screen': 'IMAG', 'screen_port': 1, 'on': 'TWO', 'port': 5}])
    # the rest of SL 1 has none yet, and the check says so
    missing = [p for p in a.call('check_data')['problems'] if p['kind'] == 'no_backup']
    assert missing[0]['on'] == 'ONE' and 1 not in missing[0]['ports'] and 2 in missing[0]['ports']
    a.call('update_ports', updates=[{'on': 'ONE', 'port': 1, 'backup': None}])
    assert 'backup' not in a.call('list_ports', on=['ONE'], limit=1)['ports'][0]


def test_snakes(page, a, wall):
    a.call('patch_ports', where={}, to=['ONE'])
    before = rig.hardware(page)
    n = len(rig.steps(page))
    got = a.call('make_snakes', snakes=[{'ports': [{'on': 'ONE', 'ports': [1, 2]}], 'name': 'SL', 'connector': 'etherCON'},
                                        {'ports': [{'on': 'ONE', 'ports': [3, 4]}]}])
    assert got['changed'] == 2 and len(rig.steps(page)) == n + 1
    sl, other = a.call('list_snakes')['snakes']
    assert sl['name'] == 'SL' and sl['size'] == 2 and sl['ports'] == [{'on': 'ONE', 'ports': [1, 2]}] and sl['connector'] == 'etherCON'
    assert a.call('list_ports', on=['ONE'], limit=1)['ports'][0]['snake'] == 'SL'
    a.call('undo')
    assert rig.hardware(page) == before
    a.call('redo')
    a.call('make_snakes', snakes=[{'ports': [{'on': 'ONE', 'ports': [3]}], 'add_to': 'SL'}])
    assert [s['size'] for s in a.call('list_snakes')['snakes']] == [3, 1]
    a.call('update_snakes', updates=[{'snake': 'SL', 'name': 'Stage Left', 'connector': ''}])
    assert a.call('list_snakes')['snakes'][0]['name'] == 'Stage Left' and 'connector' not in a.call('list_snakes')['snakes'][0]
    a.call('update_snakes', updates=[{'snake': other['name'], 'combine_into': 'stage left'}])
    assert [s['size'] for s in a.call('list_snakes')['snakes']] == [4]
    a.call('unsnake', ports=[{'on': 'ONE', 'ports': [4]}])
    assert [s['size'] for s in a.call('list_snakes')['snakes']] == [3]
    assert a.call('unsnake', ports=[{'on': 'ONE', 'ports': [4]}])['changed'] == 0
    later = a.start('unsnake', snakes=['Stage Left'])
    page.locator('#assistant-ask').wait_for()
    assert 'Take apart Stage Left?' in page.locator('#assistant-ask').inner_text()
    page.locator('#assistant-ask button', has_text='Allow').last.click()
    assert not later.result(60)['isError'] and a.call('list_snakes')['snakes'] == []
    assert rig.hardware(page)['pins'] == before['pins']
    assert 'Cat6, etherCON' in a.refused('make_snakes', snakes=[{'ports': [{'on': 'ONE', 'ports': [1]}], 'connector': 'XLR'}])
    assert 'in two of these snakes' in a.refused('make_snakes', snakes=[{'ports': [{'on': 'ONE', 'ports': [1]}]}] * 2)


def test_the_checks(page, a, wall):
    kinds = [p['kind'] for p in a.call('check_data')['problems']]
    assert kinds.count('not_plugged_in') == 3
    a.call('patch_ports', where={}, to=['ONE'])
    assert a.call('check_data')['problems'] == []
    a.call('update_processors', updates=[{'processor': 'ONE', 'ip': '10.0.0.1'}, {'processor': 'TWO', 'ip': '10.0.0.1'}])
    assert [p['kind'] for p in a.call('check_data')['problems']] == ['same_ip']
    # IMAG's run beside a full one is more than a port carries
    a.call('patch_ports', patches=[{'screen': 'IMAG', 'screen_port': 1, 'on': 'ONE', 'port': 1, 'share': True}])
    over = [p for p in a.call('check_data')['problems'] if p['kind'] == 'over_capacity']
    assert over and over[0]['port'] == 1 and over[0]['load_percent'] > 100
    assert a.call('list_ports', show='over')['total'] == 1


def test_a_locked_screen_keeps_its_ports(page, a, wall):
    a.call('patch_ports', screens=['SL 1'], to=['ONE'])
    a.call('make_snakes', snakes=[{'ports': [{'on': 'ONE', 'ports': [1, 2]}], 'name': 'SL'}])
    a.call('set_screens_locked', screens=['SL 1'], locked=True)
    before = rig.hardware(page)
    for name, args in {
            'patch_ports': {'patches': [{'screen': 'IMAG', 'screen_port': 1, 'on': 'ONE', 'port': 1, 'share': True}]},
            'unplug_ports': {'ports': [{'on': 'ONE', 'ports': [1]}]}, 'update_ports': {'updates': [{'on': 'ONE', 'port': 1, 'name': 'X'}]},
            'update_snakes': {'updates': [{'snake': 'SL', 'name': 'X'}]}, 'unsnake': {'snakes': ['SL']}}.items():
        assert 'SL 1 is locked.' in a.refused(name, **args), name
    assert rig.hardware(page) == before
    # a whole unit: the rest comes off, the locked one stays plugged in
    a.call('patch_ports', screens=['IMAG', 'SR 1'], to=['ONE'])
    a.call('make_snakes', snakes=[{'ports': [{'on': 'ONE', 'ports': [len(where(a, 'SL 1')) + 1]}], 'name': 'IMAG'}])
    mixed = rig.hardware(page)
    args = {'on': ['ONE', 'TWO']}
    dry = a.call('unplug_ports', **args, dry_run=True)
    assert rig.hardware(page) == mixed
    got = a.call('unplug_ports', **args)
    assert got['refused'] == dry['refused'] == [{'id': wall[0], 'name': 'SL 1', 'why': 'locked'}] and got['changed'] == 1
    assert got['items'][0]['unplugged'] == 'everything on it but SL 1'
    assert [i['snake'] for i in got['items'][1:]] == ['IMAG']
    now = rig.hardware(page)
    assert {p['layerId'] for p in now['pins']} == {str(wall[0])} and now['pins'] == before['pins'] and now['snakes'] == before['snakes']
    a.call('undo')
    assert rig.hardware(page) == mixed
    a.call('undo')
    a.call('undo')
    assert rig.hardware(page) == before
    assert 'SL 1 is locked.' in a.refused('unplug_ports', on=['ONE'])
    # a filter leaves it out and says so
    got = a.call('patch_ports', where={}, to=['ONE'])
    assert {'id': wall[0], 'name': 'SL 1', 'why': 'locked'} in got['refused'] and got['changed'] == 2

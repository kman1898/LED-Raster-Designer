"""An assistant's tools that build the wall (assistant_areas/build.py)."""
import assistant_rig as rig
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)


def both(page):
    """The show's screens by name, the same in the page and on the server."""
    got = rig.show_json(page)
    by = {l['name']: l for l in got['server']}
    for l in got['page']:
        for k in ('columns', 'rows', 'offset_x', 'offset_y', 'cabinet_width', 'panelModelId', 'canvas_id', 'group_id'):
            assert by[l['name']].get(k) == l.get(k), (l['name'], k)
    return by


def spots(by, *names):
    return [(by[n]['offset_x'], by[n]['offset_y']) for n in names]


def test_finding_a_panel(page, a, show):
    some = a.call('search_panels', width_mm=500, height_mm=500, limit=3)
    assert some['total'] > 3 and len(some['panels']) == 3
    p = some['panels'][0]
    assert p['width_mm'] == 500 and p['cabinet_width'] and isinstance(p['checked'], bool)
    words = p['id'].replace('|', ' ').replace('_', ' ').upper()
    assert p['id'] in [x['id'] for x in a.call('search_panels', query=words)['panels']]
    assert a.call('search_panels', query='no such panel at all')['total'] == 0
    assert isinstance(a.call('search_panels', saved=True)['panels'], list)


def test_a_grid_of_new_screens(page, a, show):
    p = a.call('search_panels', width_mm=500, height_mm=500, limit=1)['panels'][0]
    w, h = p['cabinet_width'] * 4, p['cabinet_height'] * 3
    got = a.call('create_screens', panel=p['id'], grid={
        'name': 'IMAG *', 'count': 3, 'columns': 4, 'rows': 3, 'across': 2, 'gap_x': 10, 'gap_y': 20, 'x': 100, 'y': 2000})
    assert got['changed'] == 3 and got['step'] == 'Assistant: Create 3 screens'
    assert [i['name'] for i in got['items']] == ['IMAG 1', 'IMAG 2', 'IMAG 3'] and all(i['id'] for i in got['items'])
    by = both(page)
    assert spots(by, 'IMAG 1', 'IMAG 2', 'IMAG 3') == [(100, 2000), (110 + w, 2000), (100, 2020 + h)]
    one = by['IMAG 2']
    assert (one['columns'], one['rows'], one['cabinet_width'], one['panelModelId']) == (4, 3, p['cabinet_width'], p['id'])
    assert len(one['panels']) == 12 and len(by) == 7
    assert rig.steps(page) == ['Assistant: Create 3 screens']
    a.call('undo')
    assert set(both(page)) == {'SL 1', 'SL 2', 'SR 1', 'Roof'}


def test_new_screens_one_by_one(page, a, show):
    """Without a panel the last screen's is used, without a place the next
    free spot, and another canvas is as good as the active one."""
    a.call('add_canvases', canvases=[{'name': 'Side'}])
    main = [c for c in a.call('list_canvases')['canvases'] if not c.get('active')][0]
    got = a.call('create_screens', canvas=main['id'], screens=[
        {'name': 'A', 'columns': 2, 'rows': 2}, {'columns': 1, 'rows': 5, 'x': -50, 'y': 70}])
    by = both(page)
    made = [l for n, l in by.items() if n not in ('SL 1', 'SL 2', 'SR 1', 'Roof')]
    assert len(made) == 2 and {l['canvas_id'] for l in made} == {main['id']}
    assert by['A']['cabinet_width'] == 128 and by['A']['columns'] == 2
    assert (made[1]['rows'], made[1]['offset_x'], made[1]['offset_y']) == (5, -50, 70)
    assert got['items'][1]['name'] == made[1]['name']
    assert [c['name'] for c in a.call('list_canvases')['canvases'] if c.get('active')] == ['Side']
    assert 'x and y together' in a.refused('create_screens', screens=[{'columns': 1, 'rows': 1, 'x': 4}])
    assert 'search_panels' in a.refused('create_screens', panel='No|Such', screens=[{'columns': 1, 'rows': 1}])
    assert 'put a *' in a.refused('create_screens', grid={'count': 2, 'columns': 1, 'rows': 1, 'name': 'X'})
    dry = a.call('create_screens', grid={'count': 2, 'columns': 1, 'rows': 1, 'name': 'X *'}, dry_run=True)
    assert dry['changed'] == 2 and len(both(page)) == 6


def test_another_panel_and_a_wall_by_its_size(page, a, show):
    p = next(x for x in a.call('search_panels', width_mm=500, height_mm=1000, limit=50)['panels']
             if x['cabinet_width'] not in (None, 128))
    got = a.call('change_panel', where={'name': 'S*'}, panel=p['id'])
    assert got['changed'] == 3 and got['items'][0]['from_to']['cabinet_width'] == [128, p['cabinet_width']]
    by = both(page)
    assert all(by[n]['panelModelId'] == p['id'] and by[n]['panel_height_mm'] == 1000 for n in ('SL 1', 'SL 2', 'SR 1'))
    assert by['Roof']['cabinet_width'] == 128
    assert a.call('change_panel', screens=['SL 1'], panel=p['id'])['changed'] == 0
    got = a.call('set_wall_size', screens=['SL 1'], width=5, height=4, unit='m')
    assert got['items'][0]['columns'] == [4, 10] and got['items'][0]['rows'] == [3, 4]
    one = both(page)['SL 1']
    assert (one['columns'], one['rows'], one['sizeByDimensions'], one['targetUnit']) == (10, 4, True, 'm')
    assert a.call('set_wall_size', screens=['SL 1'], off=True)['changed'] == 1
    one = both(page)['SL 1']
    assert (one['columns'], one['sizeByDimensions']) == (10, False)
    assert len(rig.steps(page)) == 3
    a.call('undo', steps=3)
    assert both(page)['SL 1']['cabinet_width'] == 128


def test_copies(page, a, show):
    got = a.call('duplicate_screens', screens=['SL 1'], copies=2, direction='down', gap=28)
    assert got['changed'] == 2 and len(got['items'][0]['made']) == 2
    by = both(page)
    made = [m['name'] for m in got['items'][0]['made']]
    assert spots(by, *made) == [(0, 412), (0, 824)] and by[made[0]]['columns'] == 4
    a.call('undo')
    got = a.call('duplicate_screens', screens=['SL 1', 'SL 2'], dx=0, dy=2000)
    made = [m['name'] for i in got['items'] for m in i['made']]
    assert spots(both(page), *made) == [(0, 2000), (600, 2000)]
    assert rig.steps(page) == ['Assistant: Duplicate 2 screens']


def test_copying_a_whole_group_makes_a_group(page, a, show):
    page.evaluate("""async (ids) => {
        const app = window.app;
        app._assistantSelect({ids, current: ids[0]});
        await app.groupSelectedLayers();
        await app._assistantSettled();
    }""", show[:2])
    got = a.call('duplicate_screens', screens=['SL 1', 'SL 2'], direction='down')
    assert [len(i['made']) for i in got['items']] == [2]
    by = both(page)
    made = [by[m['name']] for m in got['items'][0]['made']]
    assert len({l['group_id'] for l in made}) == 1 and made[0]['group_id'] and made[0]['group_id'] != by['SL 1']['group_id']
    assert sorted((l['offset_x'], l['offset_y']) for l in made) == [(0, 384), (600, 384)]


def test_deleting_asks_first(page, a, show):
    later = a.start('delete_screens', where={'name': 'S*'})
    box = page.locator('.app-ask-modal')
    box.wait_for()
    assert 'Delete 3 screens: SL 1, SL 2 and SR 1?' in box.inner_text()
    page.get_by_role('button', name='Do not allow').click()
    assert later.result(30)['isError'] and len(both(page)) == 4
    later = a.start('delete_screens', screens=['SL 1', 'SL 2'])
    page.get_by_role('button', name='Allow', exact=True).click()
    got = later.result(30)
    assert not got['isError'], got
    assert got['structuredContent']['changed'] == 2 and set(both(page)) == {'SR 1', 'Roof'}
    assert rig.steps(page) == ['Assistant: Delete 2 screens']
    a.call('undo')
    assert len(rig.show_json(page)['server']) == 4


def cells(by, name, key):
    return sorted((p['col'] + 1, p['row'] + 1, p.get(key)) for p in by[name]['panels'] if p.get(key) not in (None, False, 'none'))


def test_cabinets_out_and_half(page, a, show):
    corners = [{'columns': [1], 'rows': [-1]}, {'columns': [-1], 'rows': [-1]}]
    got = a.call('set_cabinets', screens=['SL 1', 'SL 2'], areas=corners, hidden=True)
    assert got['changed'] == 4 and got['items'][0]['cabinets'] == 2
    assert cells(both(page), 'SL 1', 'hidden') == [(1, 3, True), (4, 3, True)]
    a.call('set_cabinets', screens=['SL 1'], areas=[{'rows': [1, 2], 'columns': [4]}], half='width')
    assert cells(both(page), 'SL 1', 'halfTile') == [(4, 1, 'width'), (4, 2, 'width')]
    read = a.call('get_cabinets', screen='SL 1')
    assert read['total'] == 4 and {'column': 4, 'row': 1, 'half': 'width'} in read['cabinets']
    assert {'column': 1, 'row': 3, 'hidden': True} in read['cabinets']
    a.call('set_cabinets', where={}, areas=[{}], hidden=False, half='none')
    assert a.call('get_cabinets', screen='SL 1')['total'] == 0
    assert 'no cabinet is there' in a.refused('set_cabinets', screens=['SL 1'], areas=[{'rows': [9]}], hidden=True)
    assert len(rig.steps(page)) == 3
    a.call('undo', steps=2)
    assert len(cells(both(page), 'SL 2', 'hidden')) == 2

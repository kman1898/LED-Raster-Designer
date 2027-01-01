"""An assistant's tools that place screens (assistant_areas/arrange.py)."""
import assistant_rig as rig
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)


def both(page, *keys):
    """{name: the values of keys}, the same in the page and on the server."""
    got = rig.show_json(page)
    say = lambda ls: {l['name']: tuple(l.get(k) for k in keys) for l in ls}   # noqa: E731
    assert say(got['page']) == say(got['server'])
    return say(got['server'])


def group(page, ids):
    page.evaluate("""async (ids) => {
        const app = window.app;
        app._assistantSelect({ids, current: ids[0]});
        await app.groupSelectedLayers();
        await app._assistantSettled();
    }""", ids)


def test_moving_and_lining_up(page, a, show):
    at = ('offset_x', 'offset_y')
    got = a.call('arrange_screens', screens=['SL 1', 'SR 1'], move={'x': 20, 'y': -7})
    assert got['changed'] == 2 and got['items'][0]['from_to'] == {'x': [0, 20], 'y': [0, -7]}
    assert both(page, *at)['SR 1'] == (1220, -7)
    a.call('arrange_screens', where={'name': 'S*'}, align='bottom')
    assert [p[1] for n, p in both(page, *at).items() if n != 'Roof'] == [0, 0, 0]
    a.call('arrange_screens', where={'name': 'S*'}, space='across', gap=10)
    assert [both(page, *at)[n][0] for n in ('SL 1', 'SL 2', 'SR 1')] == [20, 542, 1064]
    # evenly between the outer two
    a.call('update_screens', updates=[{'screen': 'SR 1', 'x': 2000}])
    a.call('arrange_screens', where={'name': 'S*'}, space='across')
    assert [both(page, *at)[n][0] for n in ('SL 1', 'SL 2', 'SR 1')] == [20, 1010, 2000]
    # the canvas is 1920 x 1080 and the screen 512 x 384
    a.call('update_canvases', updates=[{'canvas': 'c1', 'width': 1920, 'height': 1080}])
    a.call('arrange_screens', screens=['SL 1'], align='both', to='canvas')
    assert both(page, *at)['SL 1'] == (704, 348)
    steps = len(rig.steps(page))
    assert a.call('arrange_screens', screens=['SL 1'], align='both', to='canvas')['changed'] == 0
    assert len(rig.steps(page)) == steps
    a.call('undo')
    assert both(page, *at)['SL 1'] == (20, 0)


def test_the_show_look_moves_on_its_own(page, a, show):
    a.call('arrange_screens', screens=['SL 1'], layout='show_look', move={'x': 5})
    got = both(page, 'offset_x', 'showOffsetX', 'showLookMoved')['SL 1']
    assert got == (0, 5, True)


def test_a_group_moves_as_one_block(page, a, show):
    group(page, show[:2])
    got = a.call('arrange_screens', screens=['SL 1', 'SL 2', 'SR 1'], space='across', gap=0)
    assert got['changed'] == 1 and got['items'][0]['name'] == 'SR 1'      # the block is 1112 wide
    assert both(page, 'offset_x') == {'SL 1': (0,), 'SL 2': (600,), 'SR 1': (1112,), 'Roof': (0,)}
    got = a.call('arrange_screens', screens=['SL 2'], move={'y': 50})
    assert got['changed'] == 2 and got['items'][0]['with'] == ['SL 2']
    assert both(page, 'offset_y') == {'SL 1': (50,), 'SL 2': (50,), 'SR 1': (0,), 'Roof': (500,)}


def test_turning(page, a, show):
    got = a.call('turn_screens', screens=['SL 1', 'SL 2'], set={'turn': 90, 'labels_turn': True, 'show_turn': 0})
    assert got['changed'] == 2 and got['items'][0]['from_to'] == {
        'turn': [0, 90], 'labels_turn': [False, True], 'show_turn': ['same', 0]}
    assert both(page, 'rotation', 'rotateLabels', 'showRotation')['SL 1'] == (90, True, 0)
    assert a.call('get_screen', screen='SL 1')['rotation'] == 90
    a.call('turn_screens', screens=['SL 1'], set={'show_turn': 'same', 'width_and_height_turn': True})
    assert both(page, 'rotateXY', 'showRotation')['SL 1'] == (True, None)
    assert 'one of 0, 90, 180, 270' in a.refused('turn_screens', screens=['SL 1'], set={'turn': 45})
    a.call('undo', steps=2)
    assert both(page, 'rotation', 'rotateXY')['SL 1'][0] in (0, None)


def order(page):
    got = rig.show_json(page)
    names = [l['name'] for l in reversed(got['server'])]
    assert names == [l['name'] for l in reversed(got['page'])]
    assert names == page.evaluate("""() => [...document.querySelectorAll('#layers-list .layer-item')]
        .map(el => window.app.project.layers.find(l => String(l.id) === el.dataset.layerId)).filter(Boolean).map(l => l.name)""")
    return names


def test_the_order_of_the_list(page, a, show):
    assert order(page) == ['Roof', 'SR 1', 'SL 2', 'SL 1']
    got = a.call('order_screens', screens=['SL 1', 'SL 2'], place='top')
    assert got['items'] == [{'id': show[0], 'name': 'SL 1', 'place': [4, 1]}, {'id': show[1], 'name': 'SL 2', 'place': [3, 2]}]
    assert order(page) == ['SL 1', 'SL 2', 'Roof', 'SR 1']
    a.call('order_screens', screens=['SL 1'], place='below', beside='Roof')
    assert order(page) == ['SL 2', 'Roof', 'SL 1', 'SR 1']
    assert 'say which screen' in a.refused('order_screens', screens=['SL 1'], place='above')
    a.call('undo', steps=2)
    assert order(page) == ['Roof', 'SR 1', 'SL 2', 'SL 1']


def test_hiding_and_showing(page, a, show):
    got = a.call('set_screens_visible', where={'name': 'SL *'}, visible=False)
    assert got['changed'] == 2 and got['step'] == 'Assistant: Hide 2 screens'
    assert both(page, 'visible') == {'SL 1': (False,), 'SL 2': (False,), 'SR 1': (True,), 'Roof': (True,)}
    assert a.call('set_screens_visible', where={}, visible=True)['changed'] == 2
    assert both(page, 'visible')['SL 1'] == (True,)
    a.call('undo')
    assert both(page, 'visible')['SL 1'] == (False,)


def test_to_another_canvas(page, a, show):
    a.call('add_canvases', canvases=[{'name': 'Wings'}])
    a.call('set_active_canvas', canvas=a.call('get_screen', screen='Roof')['canvas'])
    got = a.call('move_screens_to_canvas', screens=['SL 1', 'SL 2'], canvas='Wings')
    assert got['changed'] == 2 and got['step'] == 'Assistant: Move 2 screens to Wings'
    assert {s['name'] for s in a.call('list_screens', where={'canvas': 'Wings'})['screens']} == {'SL 1', 'SL 2'}
    assert both(page, 'offset_x')['SL 2'] == (600,)
    assert next(c for c in a.call('list_canvases')['canvases'] if c.get('active'))['name'] != 'Wings'
    a.call('move_screens_to_canvas', screens=['SR 1'], canvas='Wings', layout='show_look')
    where = both(page, 'canvas_id', 'show_canvas_id')
    assert where['SR 1'] == (where['Roof'][0], where['SL 1'][0])
    a.call('undo', steps=2)
    assert a.call('list_screens', where={'canvas': 'Wings'})['total'] == 0

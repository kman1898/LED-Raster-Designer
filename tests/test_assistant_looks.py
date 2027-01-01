"""An assistant's tools for how screens are drawn (assistant_areas/looks.py)."""
import assistant_rig as rig
import assistant_tools
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)

# One value for every setting, none of them what a new screen has.
WANT = {
    'pixel_map': {
        'name': False, 'size_in_pixels': False, 'size_in_meters': True, 'size_in_feet': True, 'fractional_inches': True,
        'weight': True, 'info': True, 'info_size': 22, 'label_size': 41, 'label_color': '#112233', 'place_top_left': True,
        'place_top_right': True, 'place_bottom_left': True, 'place_bottom_right': True, 'grid': False, 'grid_width': 5,
        'grid_color': '#445566', 'circle_with_x': False},
    'fill': {
        'color1': '#AA0000', 'color2': '#00BB00', 'see_through': True, 'pattern': 'row', 'pattern_colors': ['#010203', '#040506', '#070809'],
        'gradient': True, 'gradient_type': 'radial', 'gradient_over': 'panel', 'gradient_alternate': True, 'gradient_angle': 45,
        'gradient_opacity': 35, 'gradient_blend': 'multiply', 'gradient_center_x': 20, 'gradient_center_y': 130, 'gradient_radius': 250,
        'gradient_stops': [{'at': 0, 'color': '#000000'}, {'at': 40, 'color': '#FF0000'}, {'at': 100, 'color': '#FFFFFF'}]},
    'cabinet_id': {
        'name': False, 'name_size': 33, 'numbers': False, 'number_style': '1,1 1,2 1,3', 'number_place': 'top-left',
        'number_size': 44, 'number_color': '#ABCDEF', 'grid_color': '#123456'},
    'show_look': {'size_in_pixels': True, 'place': True},
    'header_footer': {'name': False, 'name_size': 52, 'bar_color': '#101010', 'bar_text_color': '#EFEFEF'},
}


def test_every_setting_takes(page, a, show):
    """Each one set, read back from the page and from the saved show, and
    taken back in one step."""
    takes = assistant_tools.find('set_looks').input['properties']
    for g, values in WANT.items():
        assert set(takes[g]['properties']) == set(values), g
    first = a.call('get_looks', screens=['SL 1'])['screens'][0]
    for g, values in WANT.items():
        assert set(first[g]) == set(values)
        assert [k for k, v in values.items() if first[g][k] == v] == [], g
    got = a.call('set_looks', screens=['SL 1', 'SL 2'], **WANT)
    assert got['changed'] == 2 and len(got['items'][0]['from_to']) == sum(len(v) for v in WANT.values())
    for s in a.call('get_looks', screens=['SL 1', 'SL 2'])['screens']:
        assert {g: s[g] for g in WANT} == WANT
    now = rig.show_json(page)
    fields = ('showLabelName', 'labelsColor', 'infoLabelSize', 'panel_border_width', 'color1', 'panelColors', 'gradientStops',
              'gradientOpacity', 'cabinetIdStyle', 'number_size', 'showLabelSizePxShowLook', 'riggingColor', 'screenNameSizeRigging')
    for l in range(2):
        assert {k: now['server'][l].get(k) for k in fields} == {k: now['page'][l].get(k) for k in fields}
    assert now['server'][0]['color1'] == {'r': 170, 'g': 0, 'b': 0} and now['server'][0]['gradientOpacity'] == 0.35
    assert rig.steps(page) == ['Assistant: Change the look of 2 screens']
    assert a.call('set_looks', screens=['SL 1'], **WANT)['changed'] == 0
    a.call('undo')
    assert a.call('get_looks', screens=['SL 1'])['screens'][0] == first


def test_what_makes_no_sense_is_said(page, a, show):
    assert 'a color like' in a.refused('set_looks', screens=['SL 1'], fill={'color1': 'purple!'})
    assert 'not used by the checker' in a.refused('set_looks', screens=['SL 1'], fill={'pattern_colors': ['#000000']})
    assert 'put them in order' in a.refused('set_looks', screens=['SL 1'], fill={
        'gradient_stops': [{'at': 50, 'color': '#000000'}, {'at': 0, 'color': '#000000'}]})
    assert 'Say what to change' in a.refused('set_looks', screens=['SL 1'])


def test_moving_labels(page, a, show):
    got = a.call('place_labels', screens=['SL 1', 'SL 2'], tab='pixel_map', x=30, y=-12)
    assert got['changed'] == 2 and got['items'][0]['from_to'] == {'x': [0, 30], 'y': [0, -12]}
    a.call('place_labels', screens=['SL 1'], tab='power', what='lines', x=4)
    now = rig.show_json(page)
    for one in (now['page'][0], now['server'][0]):
        assert (one['screenNameOffsetXPixelMap'], one['screenNameOffsetYPixelMap']) == (30, -12)
        assert (one['labelLinesOffsetXPower'], one['labelLinesOffsetYPower']) == (4, 0)
    assert a.call('get_looks', screens=['SL 1'])['screens'][0]['labels_moved'] == {
        'pixel_map.name': {'x': 30, 'y': -12}, 'power.lines': {'x': 4, 'y': 0}}
    assert a.call('place_labels', where={'name': 'S*'}, tab='pixel_map', reset=True)['changed'] == 2
    assert 'pixel_map.name' not in a.call('get_looks', screens=['SL 1'])['screens'][0]['labels_moved']
    assert 'has no lines' in a.refused('place_labels', screens=['SL 1'], tab='cabinet_id', what='lines', x=1)
    a.call('undo', steps=3)
    assert 'labels_moved' not in a.call('get_looks', screens=['SL 1'])['screens'][0]


def test_the_show_look_back_to_the_pixel_map(page, a, show):
    a.call('update_screens', screens=['SL 2'], set={'show_x': 900, 'show_y': 30})
    a.call('turn_screens', screens=['SL 2'], set={'show_turn': 90})
    got = a.call('reset_show_look', screens=['SL 1', 'SL 2'])
    assert [i['name'] for i in got['items']] == ['SL 2']
    one = rig.show_json(page)['server'][1]
    assert (one['showOffsetX'], one['showOffsetY'], one['showLookMoved'], one.get('showRotation')) == (600, 0, False, None)
    a.call('undo')
    one = rig.show_json(page)['server'][1]
    assert one['showRotation'] == 90 and one['showLookMoved'] is True


def test_the_cabinet_id_layout_is_the_show_s(page, a, show):
    for layout, look in (('show_look', 'hung'), ('pixel_map', 'pixel')):
        a.call('set_cabinet_id_layout', layout=layout)
        assert page.evaluate("async () => [window.app.project.cabinetIdLook, (await fetch('/api/project').then(r => r.json())).cabinetIdLook]") == [look, look]
    assert rig.steps(page) == []

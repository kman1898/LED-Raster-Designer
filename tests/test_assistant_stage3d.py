"""An assistant's tools for the 3D stage (assistant_areas/stage3d.py)."""
import assistant_rig as rig
import pytest
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)


def placed(page, i):
    """A screen's own 3D placement, the same in the page and on the server."""
    got = rig.show_json(page)
    assert got['page'][i].get('stage3d') == got['server'][i].get('stage3d')
    return got['server'][i].get('stage3d')


def test_placing_screens(page, a, show):
    home = a.call('get_3d_positions', screens=['SL 1'])['walls'][0]
    assert placed(page, 0) is None and home['yaw'] == 0
    got = a.call('place_in_3d', screens=['SL 1', 'SL 2'], set={'y_m': 2.5, 'yaw': 30})
    assert got['changed'] == 2 and got['items'][0]['now'] == {**{k: v for k, v in home.items() if k not in ('id', 'name')}, 'y_m': 2.5, 'yaw': 30}
    assert placed(page, 0)['yaw'] == 30 and placed(page, 1)['yaw'] == 30
    a.call('place_in_3d', screens=['SL 1'], move={'x_m': -1.25, 'yaw': 15})
    now = a.call('get_3d_positions', screens=['SL 1'])['walls'][0]
    assert now['x_m'] == pytest.approx(home['x_m'] - 1.25, abs=1e-3) and now['yaw'] == 45
    a.call('place_in_3d', screens=['SL 1'], reset='rotation')
    assert a.call('get_3d_positions', screens=['SL 1'])['walls'][0]['yaw'] == 0
    a.call('place_in_3d', screens=['SL 1'], reset='position')
    assert a.call('get_3d_positions', screens=['SL 1'])['walls'][0]['x_m'] == home['x_m']
    a.call('place_in_3d', screens=['SL 1'], reset='all')
    assert placed(page, 0) is None and len(rig.steps(page)) == 5
    a.call('undo', steps=5)
    assert placed(page, 1) is None
    assert 'Send one of' in a.refused('place_in_3d', screens=['SL 1'], set={'yaw': 1}, reset='all')


def test_a_group_stands_as_one(page, a, show):
    a.call('make_groups', groups=[{'name': 'Wall', 'screens': ['SL 1', 'SL 2']}])
    walls = a.call('get_3d_positions', screens=['SL 1', 'SL 2'])['walls']
    assert len(walls) == 1 and walls[0]['group']['name'] == 'Wall' and len(walls[0]['screens']) == 2
    a.call('place_in_3d', screens=['SL 2'], move={'x_m': 1})
    after = a.call('get_3d_positions', screens=['SL 1'])['walls'][0]
    assert after['x_m'] == pytest.approx(walls[0]['x_m'] + 1, abs=1e-3)
    for was, now in zip(sorted(walls[0]['screens'], key=lambda s: s['id']), sorted(after['screens'], key=lambda s: s['id'])):
        assert now['x_m'] == pytest.approx(was['x_m'] + 1, abs=1e-3)
    a.call('place_in_3d', screens=['SL 2'], move={'x_m': 1}, out_of_group=True)
    last = {s['name']: s for s in a.call('get_3d_positions', screens=['SL 1'])['walls'][0]['screens']}
    first = {s['name']: s for s in after['screens']}
    assert last['SL 1'] == first['SL 1'] and last['SL 2']['x_m'] == pytest.approx(first['SL 2']['x_m'] + 1, abs=1e-3)
    a.call('set_screens_locked', screens=['SL 1'], locked=True)
    assert 'locked' in a.refused('place_in_3d', screens=['SL 2'], move={'x_m': 1})

"""An assistant's tools for walls that are not flat (assistant_areas/shapes.py)."""
import assistant_rig as rig
import pytest
from conftest import wait_live
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)


@pytest.fixture
def wide(page, show):   # noqa: F811
    """A screen 12 panels across whose panel has no lock positions yet."""
    page.evaluate("""async () => {
        const one = window.app.project.layers[0];
        await fetch('/api/layer/' + one.id, {method: 'PUT', headers: {'Content-Type': 'application/json'},
                                             body: JSON.stringify({...one, columns: 12})});
        await fetch('/api/project', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({panelCurveLocks: {}})});
        await window.app.loadProject();
        window.app.project.layers.forEach(l => { if (l.name !== 'SL 1') l.offset_y = 5000; });
        window.app.updateLayers(window.app.project.layers.filter(l => !l.locked), false);
        await window.app._assistantSettled();
        window.app.resetHistory('Initial State');
    }""")


class Live:
    """The assistant's calls while the browser's driver keeps reading: a curve
    is worked out in a worker, and the worker's own files come through the
    driver, which waits for this thread (conftest.wait_live)."""
    def __init__(self, a):
        self.a = a

    def _out(self, name, args):
        later = self.a.start(name, **args)
        while not later.done():
            wait_live(0.02)
        return later.result()

    def call(self, name, /, **args):
        out = self._out(name, args)
        assert not out['isError'], out['content'][0]['text']
        return out['structuredContent']

    def refused(self, name, /, **args):
        out = self._out(name, args)
        assert out['isError'], out
        return out['content'][0]['text']


@pytest.fixture
def live(a):   # noqa: F811
    return Live(a)


def one(page):
    """The screen, the same in the page and on the server."""
    got = rig.show_json(page)
    keys = ('riggingCurve', 'riggingBends', 'riggingCorners', 'stage3d', 'riggingHeaderBars', 'riggingHeaderStarts')
    here, there = ({k: got[s][0].get(k) for k in keys} for s in ('page', 'server'))
    assert here == there
    return there


def test_curving_a_wall(page, live, wide):
    a = live
    assert 'has no lock positions yet' in a.refused('set_curves', screens=['SL 1'], on=True, degrees=30)
    assert a.call('get_shapes', screens=['SL 1'])['walls'][0]['lock_positions'].startswith('none known')
    got = a.call('set_lock_positions', screens=['SL 1'], degrees=[-5, -2.5, 5])
    assert got['items'][0]['from_to'] == [[], [-5, -2.5, 0, 5]]
    assert page.evaluate('() => Object.values(window.app.project.panelCurveLocks)') == [[-5, 0, 2.5, 5]]
    got = a.call('set_curves', screens=['SL 1'], on=True, degrees=30, bend='concave', fit='even', build_from=4.5, close_enough_mm=10)
    wall = got['items'][0]
    assert wall['curve']['on'] is True and wall['curve']['degrees'] == 30 and sum(wall['curve']['bars']) == 12
    assert 25 <= wall['curve']['sweep_degrees'] <= 35 and {x['degrees'] for x in wall['angles']} <= {-5, -2.5}
    kept = one(page)
    assert (kept['riggingCurve']['on'], kept['riggingCurve']['entry'], kept['riggingCurve']['value'], kept['riggingCurve']['goal'],
            kept['riggingCurve']['from'], kept['riggingCurve']['toleranceMm']) == (True, 'degrees', 30, 'even', 4.5, pytest.approx(10))
    assert {j for j in kept['stage3d']['jointsCol'].values() if j} == {-x['degrees'] for x in wall['angles']}
    assert rig.steps(page) == ['Assistant: Curve lock positions', 'Assistant: Curve SL 1']
    shape = a.call('get_shapes', screens=['SL 1'])['walls'][0]
    assert shape['angles'] == wall['angles'] and shape['curve']['build'] in [b['id'] for b in shape['curve']['builds']]
    # another build, by its id
    other = next(b['id'] for b in shape['curve']['builds'] if b['id'] != shape['curve']['build'])
    assert a.call('set_curves', screens=['SL 1'], build=other)['items'][0]['curve']['build'] == other
    a.call('undo')
    # one seam by hand, then back to the app
    after = wall['angles'][0]['after_panel']
    a.call('set_angles', screen='SL 1', angles=[{'after_panel': after, 'degrees': 0}])
    assert after not in [x['after_panel'] for x in a.call('get_shapes', screens=['SL 1'])['walls'][0]['angles']]
    a.call('set_angles', screen='SL 1', angles=[{'after_panel': after, 'auto': True}])
    # as a radius, then flat
    got = a.call('set_curves', screens=['SL 1'], radius_m=9.5)
    assert got['items'][0]['curve']['radius_m'] == pytest.approx(9.5, abs=0.001)
    a.call('set_curves', screens=['SL 1'], on=False)
    assert one(page)['riggingCurve']['on'] is False and not any((one(page)['stage3d'].get('jointsCol') or {}).values())
    a.call('undo')
    assert one(page)['riggingCurve']['on'] is True


def test_angles_by_hand(page, live, wide):
    a = live
    assert 'has no lock positions yet' in a.refused('set_angles', screen='SL 1', angles=[{'after_panel': 4, 'degrees': -5}])
    a.call('set_lock_positions', screens=['SL 1'], degrees=[-5, 5])
    before = one(page)
    a.call('set_angles', screen='SL 1', angles=[{'after_panel': 4, 'degrees': -5}, {'after_panel': 8, 'degrees': 5}])
    assert one(page)['riggingBends'] == {'3': 5, '7': -5}
    assert a.call('get_shapes', screens=['SL 1'])['walls'][0]['angles'] == [
        {'after_panel': 4, 'degrees': -5}, {'after_panel': 8, 'degrees': 5}]
    assert rig.steps(page)[-1] == 'Assistant: Angles on SL 1' and len(rig.steps(page)) == 2
    assert 'does not lock at 7' in a.refused('set_angles', screen='SL 1', angles=[{'after_panel': 4, 'degrees': 7}])
    assert 'its last seam is after panel 11' in a.refused('set_angles', screen='SL 1', angles=[{'after_panel': 12, 'degrees': 5}])
    assert 'is not curved' in a.refused('set_angles', screen='SL 1', angles=[{'after_panel': 4, 'auto': True}])
    a.call('set_angles', screen='SL 1', angles=[{'after_panel': 4, 'degrees': 0}])
    assert one(page)['riggingBends'] == {'7': -5}
    a.call('undo', steps=2)
    assert one(page) == before
    a.call('set_lock_positions', screens=['SL 1'], reset=True)
    assert page.evaluate('() => window.app.project.panelCurveLocks') == {}


def test_corners(page, live, wide):
    a = live
    a.call('set_corners', screen='SL 1', corners=[{'at': 4.5, 'turn': 'interior'}, {'at': 9, 'turn': 'exterior'}])
    assert [(c['at'], c['side'], c['angle']) for c in one(page)['riggingCorners']] == [(4.5, 'interior', 90), (9, 'exterior', 90)]
    assert a.call('get_shapes', screens=['SL 1'])['walls'][0]['screens'][0]['corners'] == [
        {'at': 4.5, 'turn': 'interior'}, {'at': 9, 'turn': 'exterior'}]
    said = a.refused('set_corners', screen='SL 1', corners=[{'at': 5, 'turn': 'interior'}])
    assert 'too close to another corner' in said
    assert 'from 1 to 12' in a.refused('set_corners', screen='SL 1', corners=[{'at': 30, 'turn': 'interior'}])
    a.call('set_corners', screen='SL 1', corners=[{'at': 5, 'turn': 'interior'}, {'at': 4.5, 'turn': 'none'}])
    assert [c['at'] for c in one(page)['riggingCorners']] == [5, 9] and len(rig.steps(page)) == 2
    a.call('undo', steps=2)
    assert not one(page)['riggingCorners']


def test_a_build_for_one_side_of_a_wall_with_corners(page, live, wide):
    a = live
    a.call('set_lock_positions', screens=['SL 1'], degrees=[-5, -2.5, 5])
    a.call('set_corners', screen='SL 1', corners=[{'at': 6.5, 'turn': 'interior'}])
    a.call('set_curves', screens=['SL 1'], on=True, degrees=25)
    curve = a.call('get_shapes', screens=['SL 1'])['walls'][0]['curve']
    first, second = curve['sides']
    assert (first['side'], second['side'], first['panels'] + second['panels']) == (1, 2, 12) and 'builds' not in curve
    other = next(b['id'] for b in second['builds'] if b['id'] != second['build'])
    before = one(page)
    got = a.call('set_curves', screens=['SL 1'], build=other, side=2)
    assert [s['build'] for s in got['items'][0]['curve']['sides']] == [first['build'], other]
    now = a.call('get_shapes', screens=['SL 1'])['walls'][0]['curve']['sides']
    assert [s['build'] for s in now] == [first['build'], other]
    picks = one(page)['riggingCurve']['sidePicks']
    assert picks[0] is None and picks[1]['id'] == other
    assert 'Send side with build' in a.refused('set_curves', screens=['SL 1'], build=other)
    assert 'has 2 sides' in a.refused('set_curves', screens=['SL 1'], build=other, side=3)
    assert 'side goes with build' in a.refused('set_curves', screens=['SL 1'], side=1)
    assert 'has no build x' in a.refused('set_curves', screens=['SL 1'], build='x', side=1)
    a.call('undo')
    assert one(page) == before
    a.call('set_curves', screens=['SL 1'], build=other, side=2)
    a.call('set_curves', screens=['SL 1'], build='auto', side=2)
    assert a.call('get_shapes', screens=['SL 1'])['walls'][0]['curve']['sides'][1]['build'] == second['build']

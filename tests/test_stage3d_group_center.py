"""A grouped wall in 3D is placed from its own middle, or one screen at a time.

A center wall of two screens, 13 and 12 cabinets wide, was grouped and its X
typed to 0. Both halves moved, but the 0 went to the middle of the half that
was picked, so the wall stood off center, and there was no way on the 3D tab
to say "this half only".

The owner's rulings, 2026-12-11:

* "A grouped screen needs to be able to be adjusted in 3D by group or
  individual screens": a Group | This screen switch at the top of the
  panel. On This screen a click on the other half in the view picks that
  half and the switch stays where it is.
* "A grouped screen center point needs to be the center of it when using
  via group", measured like any other screen: on Group, X, Y, Z and the
  turn are the WHOLE wall's, from the middle of its bottom edge.

What this file pins:

* X 0 puts the middle of the wall at 0 with either half picked, the seam
  closed, one undo step; both halves read the same figures.
* The point and the handles are one point, through a turn, a tilt, a drag
  on a field, the rings and the arrows.
* 30 and back to 0 puts every screen back; forty turns do not walk the
  wall away.
* Stacked screens, screens of different heights, a footer, a screen turned
  alone beforehand, a wall folded round a corner and a curved wall.
* Reset position, Reset rotation, the field menu and Reset to Show Look.
* The switch, the Screens list and the click in the view agree.
* A screen on its own reads and moves exactly as it did.

Run locally:
    python scripts/run_tests.py --files tests/test_stage3d_group_center.py
"""

import math
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from conftest import settled, open_app  # noqa: E402

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_curve_obj import act, open_rigging, reset as curve_reset, singles_only  # noqa: E402
from test_stage3d import (  # noqa: E402
    FT, _context, dbg, group_two, history_len, open_3d, reset, rotation_menu, screen, set_bars, stored,
    type_field, undo, view_from,
)
from test_stage3d_member_alone import click_on_stage, list_pick, note, picked  # noqa: E402
from test_stage3d_pivot import corners, grip_drag  # noqa: E402

KEYS = ('x', 'y', 'z', 'pitch', 'yaw', 'roll')

# 13 and 12 cabinets of 500 mm, edge to edge: a seam at 6.5 m of 12.5 m.
HALVES = [{'name': 'Left half', 'columns': 13, 'rows': 4, 'offset_x': 0, 'offset_y': 0},
          {'name': 'Right half', 'columns': 12, 'rows': 4, 'offset_x': 13 * 128, 'offset_y': 0}]


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project exactly as this module found it
    (see conftest.server_project_guard)."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = _context(pw_browser)
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda err: pg.errors.append(str(err)))
    open_app(pg, e2e_server)
    pg.route('**/api/native-dialog/**', lambda r: r.fulfill(status=503, body='{}'))
    yield pg
    context.close()


# ── set up and read ──────────────────────────────────────────────────────

def pick(page, layer_id):
    page.evaluate(f"window.app.setSelectedLayersByIds([{layer_id}], {layer_id})")
    page.wait_for_timeout(250)


def wall(page, specs=HALVES, grouped=None, curve_locks=False):
    ids = (curve_reset if curve_locks else reset)(page, specs)
    group_two(page, ids[:grouped] if grouped else ids)
    pick(page, ids[0])
    return ids


def figures(page):
    """The panel's point and turn, in mm and degrees, unrounded."""
    got = page.evaluate("""() => { const a = window.app, f = a._s3dPanelShown(a.currentLayer);
        return ['x', 'y', 'z', 'pitch', 'yaw', 'roll'].map(k => f[k]); }""")
    return dict(zip(KEYS, got))


def fields(page):
    return {k: float(page.input_value(f'#s3d-{k}')) for k in KEYS}


def span(page, ids):
    """The stage box round every cabinet of `ids`: (low, high) corners."""
    pts = all_corners(page, ids)
    return [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]


def all_corners(page, ids):
    return [c for i in ids for q in corners(page, i) for c in q['corners']]


def seam_gap(page, left, right):
    """How far apart the two screens' edges stand at the seam, at the foot."""
    cols = page.evaluate(f"window.app.project.layers.find(l => l.id === {left}).columns")
    data = page.evaluate(f"() => [{left}, {right}].map(id => window.app._s3dDebugCorners(id))")
    row = max(q['row'] for q in data[0])
    br = next(q['corners'][2] for q in data[0] if q['row'] == row and q['col'] == cols - 1)
    row = max(q['row'] for q in data[1])
    bl = next(q['corners'][3] for q in data[1] if q['row'] == row and q['col'] == 0)
    return math.dist(br, bl)


def pivot(page):
    h = settled(page, lambda: dbg(page)['handles'], lambda v: v and v['shown'], 3000)
    return h['pivot']


def near(a, b, tol=0.01):
    return all(abs(x - y) <= tol for x, y in zip(a, b))


def apart(a, b):
    return max(math.dist(p, q) for p, q in zip(a, b))


def scope(page):
    """Which side of the switch is lit, or None when it is not shown."""
    return page.evaluate("""() => { const h = document.getElementById('s3d-scope');
        if (h.hidden || h.offsetParent === null) return null;
        return [...h.querySelectorAll('[data-s3d-scope].active')].map(b => b.dataset.s3dScope).join(); }""")


def name_of(page):
    return page.evaluate("document.getElementById('s3d-screen-name').textContent")


# ── the reported case ────────────────────────────────────────────────────

@pytest.mark.parametrize('which', [0, 1])
def test_x_0_centers_the_whole_wall_whichever_half_is_picked(page, which):
    ids = wall(page)
    open_3d(page, 2)
    pick(page, ids[which])
    steps = history_len(page)
    type_field(page, 's3d-x', '0')
    lo, hi = span(page, ids)
    assert hi[0] - lo[0] == pytest.approx(25 * 500, abs=0.01)
    assert (lo[0] + hi[0]) / 2 == pytest.approx(0, abs=0.01), 'the wall is off center'
    assert lo[1] == pytest.approx(0, abs=0.01)
    assert seam_gap(page, *ids) < 0.01
    assert history_len(page) == steps + 1
    assert scope(page) == 'group'
    # the other half reads the same
    a = fields(page)
    pick(page, ids[1 - which])
    assert fields(page) == a and a['x'] == 0 and a['y'] == 0
    undo(page)
    assert stored(page, ids[0]) is None and stored(page, ids[1]) is None
    assert page.errors == []


def test_a_turn_is_about_the_middle_of_the_wall_and_comes_back(page):
    ids = wall(page)
    open_3d(page, 2)
    type_field(page, 's3d-x', '0')
    before = all_corners(page, ids)
    at = [figures(page)[k] for k in 'xyz']
    for key, value in (('yaw', '30'), ('pitch', '20'), ('roll', '-15')):
        type_field(page, f's3d-{key}', value)
        now = figures(page)
        assert near([now[k] for k in 'xyz'], at), (key, now)
        assert now[key] == float(value)
        assert near(pivot(page), at), key
        assert seam_gap(page, *ids) < 0.01
        pick(page, ids[1])
        assert near([figures(page)[k] for k in KEYS], [now[k] for k in KEYS], 1e-3)
        pick(page, ids[0])
    for key in ('roll', 'pitch', 'yaw'):
        type_field(page, f's3d-{key}', '0')
    assert apart(all_corners(page, ids), before) < 0.01
    for i in ids:
        assert all(stored(page, i)[k] == 0 for k in ('pitch', 'yaw', 'roll')), stored(page, i)
    assert page.errors == []


def test_many_turns_do_not_walk_the_wall_away(page):
    ids = wall(page)
    open_3d(page, 2)
    type_field(page, 's3d-x', '0')
    before = all_corners(page, ids)
    page.evaluate("""() => { const a = window.app;
        for (let i = 1; i <= 40; i++) {
            a._s3dFieldCommitValues(a.currentLayer, { yaw: (i % 40) * 9 });
            if (i % 2) a.currentLayer = a.project.layers.find(l => l !== a.currentLayer);
        } }""")
    page.wait_for_timeout(400)
    assert figures(page)['yaw'] == 0
    assert apart(all_corners(page, ids), before) < 0.1
    pick(page, ids[0])


def test_a_single_screen_reads_and_moves_as_before(page):
    ids = reset(page, [HALVES[0], {'name': 'Loose', 'columns': 5, 'rows': 2, 'offset_x': 0, 'offset_y': 900}])
    open_3d(page, 2)
    pick(page, ids[1])
    assert scope(page) is None and name_of(page) == 'Loose'
    assert page.evaluate("""() => { const a = window.app, l = a.currentLayer;
        return a._s3dGroupFrame(l) === null
            && JSON.stringify(a._s3dPanelShown(l)) === JSON.stringify(a._s3dShownOf(l, a._s3dPlacementOf(l))); }""")
    type_field(page, 's3d-x', '3')
    type_field(page, 's3d-yaw', '40')
    p = stored(page, ids[1])
    assert p['x'] == round(3 * FT, 3) and p['yaw'] == 40
    assert near(pivot(page), [p['x'], p['y'], p['z']], 1e-3)
    assert stored(page, ids[0]) is None


# ── every way of editing ─────────────────────────────────────────────────

def test_a_drag_on_a_field_previews_and_keeps_the_whole_wall(page):
    ids = wall(page)
    open_3d(page, 2)
    type_field(page, 's3d-x', '0')
    type_field(page, 's3d-yaw', '25')
    at = [figures(page)[k] for k in 'xyz']
    box = page.locator('#s3d-yaw').bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    steps = history_len(page)
    page.mouse.move(x, y)
    page.mouse.down()
    for i in range(1, 9):
        page.mouse.move(x + i * 5, y)
        page.wait_for_timeout(15)
    # live: the screens, the seam and the handles have turned already
    assert seam_gap(page, *ids) < 0.02
    assert near(pivot(page), at, 0.02)
    live = float(page.input_value('#s3d-yaw'))
    assert live == 45
    page.mouse.up()
    page.wait_for_timeout(400)
    assert history_len(page) == steps + 1
    now = figures(page)
    assert now['yaw'] == 45 and near([now[k] for k in 'xyz'], at)
    assert [stored(page, i)['yaw'] for i in ids] == [45, 45]
    undo(page)
    assert figures(page)['yaw'] == 25


def test_the_keys_the_steps_and_the_menu_move_the_wall_by_its_middle(page):
    ids = wall(page)
    open_3d(page, 2)
    type_field(page, 's3d-x', '0')
    page.click('#s3d-x')
    page.keyboard.press('ArrowUp')
    page.keyboard.press('ArrowUp')
    page.keyboard.press('Enter')
    page.wait_for_timeout(300)
    assert figures(page)['x'] == pytest.approx(2 * 25.4, abs=0.001)
    page.evaluate("window.app._s3dFieldStep('x', -1, false)")
    page.wait_for_timeout(200)
    assert figures(page)['x'] == pytest.approx(25.4, abs=0.001)
    rotation_menu(page, 'yaw', '+90')
    now = figures(page)
    assert now['yaw'] == 90 and now['x'] == pytest.approx(25.4, abs=0.001)
    lo, hi = span(page, ids)
    assert (lo[2] + hi[2]) / 2 == pytest.approx(0, abs=0.01), 'turned about one half'
    rotation_menu(page, 'yaw', '-90')
    assert figures(page)['yaw'] == 0
    # the arrow keys over the view
    page.evaluate("document.activeElement && document.activeElement.blur()")
    view_from(page, 'front')
    page.mouse.move(5, 5)
    page.keyboard.press('ArrowRight')
    got = settled(page, lambda: stored(page, ids[0])['x'], lambda v: abs(v + 3000 - 50.8) < 0.01, 3000)
    assert got == pytest.approx(50.8 - 3000, abs=0.01)
    assert figures(page)['x'] == pytest.approx(50.8, abs=0.001)
    assert seam_gap(page, *ids) < 0.01


def test_the_resets_put_the_whole_wall_back(page):
    ids = wall(page)
    open_3d(page, 2)
    home = figures(page)
    start = all_corners(page, ids)
    type_field(page, 's3d-yaw', '50')
    type_field(page, 's3d-x', '40')
    type_field(page, 's3d-z', '7')
    pick(page, ids[1])
    page.click('#s3d-reset-position')
    page.wait_for_timeout(300)
    now = figures(page)
    assert near([now[k] for k in 'xyz'], [home[k] for k in 'xyz']) and now['yaw'] == 50
    page.click('#s3d-reset-rotation')
    page.wait_for_timeout(300)
    assert apart(all_corners(page, ids), start) < 0.01
    # nothing left to reset: no step
    steps = history_len(page)
    page.click('#s3d-reset-position')
    page.click('#s3d-reset-rotation')
    page.wait_for_timeout(300)
    assert history_len(page) == steps
    # one field's own Reset
    type_field(page, 's3d-x', '-12')
    rotation_menu(page, 'x', 'reset')
    assert figures(page)['x'] == pytest.approx(home['x'], abs=0.01)
    # and all the way back to Show Look
    type_field(page, 's3d-yaw', '50')
    page.click('#s3d-reset')
    page.wait_for_timeout(400)
    assert [stored(page, i) for i in ids] == [None, None]
    assert near([figures(page)[k] for k in KEYS], [home[k] for k in KEYS])


def test_the_handles_stand_on_the_walls_point_and_turn_it_there(page):
    ids = wall(page)
    open_3d(page, 2)
    type_field(page, 's3d-x', '0')
    type_field(page, 's3d-yaw', '20')
    view_from(page, 'iso')
    at = [figures(page)[k] for k in 'xyz']
    assert near(pivot(page), at)
    page.click('#s3d-tool-rotate')
    page.wait_for_timeout(200)
    seen = {}
    steps = history_len(page)
    grip_drag(page, 'yaw', (60, 0), before_up=lambda: seen.update(fields(page)))
    now = figures(page)
    assert abs(now['yaw'] - 20) > 3, now
    assert seen['yaw'] == pytest.approx(now['yaw'], abs=0.01), 'the fields did not follow the ring'
    assert seen['x'] == pytest.approx(now['x'] / FT, abs=0.01)
    assert near([now[k] for k in 'xyz'], at)
    assert [stored(page, i)['yaw'] for i in ids] == [pytest.approx(now['yaw'])] * 2
    assert seam_gap(page, *ids) < 0.01
    assert history_len(page) == steps + 1
    page.click('#s3d-tool-move')
    page.wait_for_timeout(200)
    grip_drag(page, 'x', (50, 10), before_up=lambda: seen.update(fields(page)))
    moved = figures(page)
    assert abs(moved['x'] - at[0]) > 50
    assert seen['x'] == pytest.approx(moved['x'] / FT, abs=0.01)
    assert near(pivot(page), [moved[k] for k in 'xyz'])
    assert page.errors == []


# ── other shapes of group ────────────────────────────────────────────────

def test_stacked_and_uneven_screens_measure_from_the_lowest_edge(page):
    ids = wall(page, [
        {'name': 'Tall', 'columns': 4, 'rows': 6, 'offset_x': 0, 'offset_y': 0},
        {'name': 'Short', 'columns': 2, 'rows': 2, 'offset_x': 512, 'offset_y': 0},
        {'name': 'Cap', 'columns': 6, 'rows': 1, 'offset_x': 0, 'offset_y': -128},
    ])
    open_3d(page, 3)
    for i in ids:
        pick(page, i)
        type_field(page, 's3d-x', '0')
        type_field(page, 's3d-y', '2')
        lo, hi = span(page, ids)
        assert (lo[0] + hi[0]) / 2 == pytest.approx(0, abs=0.01)
        assert lo[1] == pytest.approx(2 * FT, abs=0.01)
        type_field(page, 's3d-x', '9')
    shape = all_corners(page, ids)
    type_field(page, 's3d-yaw', '70')
    type_field(page, 's3d-yaw', '0')
    assert apart(all_corners(page, ids), shape) < 0.01


def test_y_0_stands_the_walls_footer_on_the_floor(page):
    ids = wall(page)
    for i in ids:
        set_bars(page, i, [], [1] * page.evaluate(f"window.app.project.layers.find(l => l.id === {i}).columns"))
    open_3d(page, 2)
    type_field(page, 's3d-y', '4')
    assert span(page, ids)[0][1] == pytest.approx(4 * FT + 152.4, abs=0.01)
    type_field(page, 's3d-y', '0')
    assert span(page, ids)[0][1] == pytest.approx(152.4, abs=0.01)
    assert pivot(page)[1] == pytest.approx(0, abs=0.01)


def test_a_screen_turned_alone_rides_with_the_wall(page):
    """Three in a row, the last turned alone: the wall still faces the way
    the other two do, and moves and turns as one piece."""
    ids = wall(page, [{'name': n, 'columns': 3, 'rows': 2, 'offset_x': i * 384, 'offset_y': 0}
                      for i, n in enumerate(('A', 'B', 'C'))])
    open_3d(page, 3)
    list_pick(page, ids[0])
    type_field(page, 's3d-yaw', '35')
    page.click('#s3d-scope-group')
    page.wait_for_timeout(300)
    start = all_corners(page, ids)
    now = figures(page)
    assert now['yaw'] == 0, 'one screen turned alone turned the wall'
    # the same whichever is picked
    for i in ids:
        pick(page, i)
        assert near([figures(page)[k] for k in KEYS], [now[k] for k in KEYS], 1e-3)
    type_field(page, 's3d-yaw', '-60')
    assert stored(page, ids[0])['yaw'] == pytest.approx(-25, abs=1e-4)
    assert stored(page, ids[1])['yaw'] == -60
    assert near([figures(page)[k] for k in 'xyz'], [now[k] for k in 'xyz'])
    type_field(page, 's3d-yaw', '0')
    assert apart(all_corners(page, ids), start) < 0.01


def test_a_wall_folded_round_a_corner_turns_about_the_middle_of_its_length(page):
    ids = wall(page, [{'name': 'Main', 'columns': 8, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
                      {'name': 'Return', 'columns': 4, 'rows': 2, 'offset_x': 1024, 'offset_y': 0}])
    page.evaluate(f"""() => {{ const a = window.app;
        a.setRiggingCornerAt(a.project.layers.find(l => l.id === {ids[0]}), 8.5, 'interior'); }}""")
    page.wait_for_timeout(500)
    assert page.evaluate(f"window.app.project.layers.find(l => l.id === {ids[0]}).riggingCorners.length") == 1
    open_3d(page, 2)
    for i in ids:
        pick(page, i)
        now = figures(page)
        # the middle of 12 cabinets is 6 along the main wall, which faces
        # the audience still
        assert near([now['pitch'], now['yaw'], now['roll']], [0, 0, 0], 1e-3), now
        type_field(page, 's3d-x', '0')
        lo, hi = span(page, [ids[0]])
        assert lo[0] == pytest.approx(-6 * 500, abs=0.01)
        assert near(pivot(page), [figures(page)[k] for k in 'xyz'])
        type_field(page, 's3d-x', '8')
    start = all_corners(page, ids)
    at = [figures(page)[k] for k in 'xyz']
    type_field(page, 's3d-yaw', '45')
    assert near([figures(page)[k] for k in 'xyz'], at)
    assert near(pivot(page), at)
    type_field(page, 's3d-yaw', '0')
    assert apart(all_corners(page, ids), start) < 0.01


def test_a_curved_wall_faces_the_way_its_middle_does(page):
    ids = wall(page, [{'name': n, 'columns': 4, 'rows': 2, 'offset_x': i * 512, 'offset_y': 0}
                      for i, n in enumerate(('C1', 'C2', 'C3'))], curve_locks=True)
    open_rigging(page)
    pick(page, ids[1])
    page.evaluate("window.app.refreshRiggingPanel()")
    singles_only(page)
    act(page, lambda: page.check('#rigging-curve-on'))
    open_3d(page, 3)
    assert abs(stored(page, ids[0])['yaw']) > 0.5, 'the wall did not curve'
    for i in ids:
        pick(page, i)
        type_field(page, 's3d-x', '0')
        now = figures(page)
        assert near([now['pitch'], now['yaw'], now['roll'], now['x']], [0, 0, 0, 0], 0.001), now
        lo, hi = span(page, ids)
        assert (lo[0] + hi[0]) / 2 == pytest.approx(0, abs=0.05)
        type_field(page, 's3d-x', '5')
    start = all_corners(page, ids)
    at = [figures(page)[k] for k in 'xyz']
    type_field(page, 's3d-yaw', '33')
    now = figures(page)
    assert now['yaw'] == pytest.approx(33, abs=1e-3) and near([now[k] for k in 'xyz'], at)
    assert near(pivot(page), at)
    page.click('#s3d-reset-rotation')
    page.wait_for_timeout(300)
    assert apart(all_corners(page, ids), start) < 0.05
    steps = history_len(page)
    page.click('#s3d-reset-rotation')
    page.wait_for_timeout(300)
    assert history_len(page) == steps
    assert page.errors == []


# ── the switch ───────────────────────────────────────────────────────────

def test_the_switch_the_list_and_the_view_agree(page):
    ids = wall(page, HALVES + [{'name': 'Loose', 'columns': 3, 'rows': 2, 'offset_x': 0, 'offset_y': 900}], grouped=2)
    left, right, loose = ids
    group = page.evaluate("window.app.project.groups[0].name")
    open_3d(page, 3)
    view_from(page, 'front')
    steps = history_len(page)
    assert scope(page) == 'group' and name_of(page) == group
    assert note(page)[0].startswith('Moves the whole group')
    page.click('#s3d-scope-one')
    page.wait_for_timeout(300)
    assert scope(page) == 'one' and picked(page) == left and name_of(page) == 'Left half'
    assert note(page)[0] == 'Moves only Left half in its group.'
    assert dbg(page)['handles']['ids'] == [left]

    # the other half clicked in the view: that half, the switch unmoved
    click_on_stage(page, right)
    assert scope(page) == 'one' and picked(page) == right and name_of(page) == 'Right half'
    was = screen(page, left)['placement']
    type_field(page, 's3d-z', '3')
    assert stored(page, right)['z'] == pytest.approx(3 * FT, abs=0.001)
    assert stored(page, left) is None and screen(page, left)['placement'] == was
    assert fields(page)['z'] == 3

    # a loose screen has no switch, and leaves it as it was
    click_on_stage(page, loose)
    assert scope(page) is None and picked(page) is None and name_of(page) == 'Loose'
    click_on_stage(page, left)
    assert scope(page) == 'one' and picked(page) == left

    # the Screens list shows the same pick, and Pixel Map's fields too
    list_pick(page, right)
    assert scope(page) == 'one' and name_of(page) == 'Right half'
    said = page.evaluate("document.querySelector('[data-group-move-note]').dataset.groupMove")
    assert said == 'one'

    page.click('#s3d-scope-group')
    page.wait_for_timeout(300)
    assert scope(page) == 'group' and picked(page) is None and name_of(page) == group
    assert page.evaluate("document.querySelector('[data-group-move-note]').dataset.groupMove") == 'group'
    assert sorted(dbg(page)['handles']['ids']) == sorted([left, right])
    click_on_stage(page, left)
    assert scope(page) == 'group' and picked(page) is None

    # several screens at once move by their groups
    page.click('#s3d-scope-one')
    page.wait_for_timeout(200)
    at = screen(page, right)['at']
    page.keyboard.down('Shift')
    page.mouse.click(at[0], at[1])
    page.keyboard.up('Shift')
    page.wait_for_timeout(400)
    assert scope(page) == 'group' and picked(page) is None
    # picking is no edit: only the typed Z made a step
    assert history_len(page) == steps + 1
    undo(page)
    assert stored(page, right) is None
    assert page.errors == []


def test_opening_the_tab_and_the_switch_save_nothing(page):
    ids = wall(page)
    steps = history_len(page)
    open_3d(page, 2)
    page.click('#s3d-scope-one')
    page.click('#s3d-scope-group')
    page.wait_for_timeout(400)
    assert history_len(page) == steps
    assert [stored(page, i) for i in ids] == [None, None]
    served = page.evaluate("async () => JSON.stringify(await (await fetch('/api/project')).json())")
    assert 'scope' not in served and '"one"' not in served


def lit(page):
    """The screens whose seams are drawn in the accent colour."""
    return page.evaluate("""() => { const st = window.app._s3dState();
        return [...st.entries.values()].filter(e => e.lineMat.color.getHex() !== 0x0a0a0a)
            .map(e => e.id).sort((a, b) => a - b); }""")


def test_what_moves_is_what_is_outlined(page):
    ids = wall(page, HALVES + [{'name': 'Loose', 'columns': 3, 'rows': 2, 'offset_x': 0, 'offset_y': 900}], grouped=2)
    left, right, loose = ids
    open_3d(page, 3)
    view_from(page, 'front')
    both = sorted([left, right])
    assert settled(page, lambda: lit(page), lambda v: v == both, 3000) == both
    for i in (right, left):
        click_on_stage(page, i)
        assert settled(page, lambda: lit(page), lambda v: v == both, 2000) == both
    page.click('#s3d-scope-one')
    assert settled(page, lambda: lit(page), lambda v: v == [left], 2000) == [left]
    click_on_stage(page, right)
    assert settled(page, lambda: lit(page), lambda v: v == [right], 2000) == [right]
    list_pick(page, left)
    assert settled(page, lambda: lit(page), lambda v: v == [left], 2000) == [left]
    page.click('#s3d-scope-group')
    assert settled(page, lambda: lit(page), lambda v: v == both, 2000) == both
    click_on_stage(page, loose)
    assert settled(page, lambda: lit(page), lambda v: v == [loose], 2000) == [loose]
    # adding corners: the one screen a corner would go on
    click_on_stage(page, left)
    page.click('#s3d-corners')
    assert settled(page, lambda: lit(page), lambda v: v == [left], 2000) == [left]
    page.click('#s3d-corners')
    assert settled(page, lambda: lit(page), lambda v: v == both, 2000) == both
    assert page.errors == []

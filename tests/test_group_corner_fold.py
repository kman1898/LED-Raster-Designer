"""A corner on one screen of a group folds the whole wall in 3D, and the 3D
panel says only what is laid (app-curve.js riggingCornerChain,
app-stage3d-panel.js _s3dCurveText), in the real app.

QA of 2026-12-03 grouped two 6 x 2 screens L and R edge to edge and added a
corner to L. In 3D, L folded about its own middle and R stayed put: L's
folded end stood about 0.4 m short of R and 1 m in front of it. With the
Curve on at a size the tab refuses, the 3D panel then read the 45 degrees
of that open seam as a curve joint that was never laid.

The owner's ruling (2026-12-03): "R follows the fold". A group is one
wall, so the screens past the corner move and turn with the folded end and
the seam stays closed, like a real wall built round a corner. With no
Curve, the middle of the whole wall stays where it stood, as the middle of
a screen does.

What this file pins:

* Add corner on one member (the tab's button): every seam of the group
  meets, the corner's seam turns 90, every other joint stays flat, the
  middle of the group stands where it stood, one undo step, and undo and
  redo bring each back. The Corners block says the group's middle stays
  put. Taking the corner off stands the wall straight again, joined.
* The OBJ of the group follows: the members' faces meet at the seam and
  the folded end stands where 3D stands it.
* Three screens, a corner down the middle of a panel of the middle one:
  the whole wall joins round it.
* The Curve on at a size the tab refuses lays nothing, and the 3D panel
  says the Curve cannot be laid, in the tab's own words, never a joint
  angle.

Run locally:
    python -m pytest tests/test_group_corner_fold.py
"""
import math
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from conftest import settled, open_app  # noqa: E402

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_curve_obj import (  # noqa: E402
    act, group_two, history_len, idle, layer, obj_files, open_rigging, read_obj, reset,
)
from test_curve_group import joined, turns, wall_edges  # noqa: E402
from test_stage3d import open_3d  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project as this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda err: pg.errors.append(str(err)))
    pg.route('**/api/native-dialog/**', lambda r: r.fulfill(status=503, body='{}'))
    open_app(pg, e2e_server)
    yield pg
    context.close()


# L and R, 6 x 2 of 500 mm panels (128 px cabinets), edge to edge.
PAIR = [{'name': 'L', 'columns': 6, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
        {'name': 'R', 'columns': 6, 'rows': 2, 'offset_x': 768, 'offset_y': 0}]


def select(page, layer_id):
    page.evaluate(f"window.app.setSelectedLayersByIds([{layer_id}], {layer_id})")
    page.evaluate("window.app.refreshRiggingPanel()")
    page.wait_for_timeout(150)


def corners_of(page, layer_id):
    return [(c['at'], c['side']) for c in (layer(page, layer_id).get('riggingCorners') or [])]


def close(a, b, tol=0.01):
    return all(abs(x - y) < tol for x, y in zip(a, b))


def pair(page):
    ids = reset(page, PAIR)
    group_two(page, ids)
    page.evaluate("window.app.resetHistory('Test Pair')")
    open_rigging(page)
    select(page, ids[0])
    return ids


def obj_points(obj, index):
    """Every vertex of object `index` of an OBJ, in plan (x, z), meters."""
    out = set()
    for face in obj['objects'][index]['faces']:
        for k in face:
            v = obj['v'][k[0] - 1]
            out.add((v[0], v[2]))
    return out


def has_point(points, at, tol=1e-5):
    return any(math.dist(p, at) < tol for p in points)


def test_a_corner_on_one_member_folds_the_whole_group_from_its_middle(page):
    left, right = pair(page)
    flat = wall_edges(page, [left, right])
    seam = flat[1][0]
    assert close(flat[0][-1], seam)
    n = history_len(page)
    page.click('#rigging-corner-add')
    page.wait_for_timeout(300)
    assert corners_of(page, left) == [(3.5, 'interior')] and corners_of(page, right) == []
    assert history_len(page) == n + 1
    edges = wall_edges(page, [left, right])
    pts = joined(edges)                       # every seam meets
    got = turns(pts)
    assert len(got) == 11
    assert abs(got[2] - 90) < 1e-3, got       # the corner's seam
    assert all(abs(t) < 1e-3 for j, t in enumerate(got) if j != 2), got
    # the middle of the group (the seam between L and R) stands where it
    # stood, so R, all past it, stands where it stood; L's left half folds
    assert close(edges[1][0], seam), (edges[1][0], seam)
    assert all(close(a, b) for a, b in zip(edges[1], flat[1])), (edges[1], flat[1])
    assert abs(edges[0][0][1] - flat[0][0][1]) > 1000      # folded toward the audience
    assert 'the middle of the group stays put' in page.inner_text('#rigging-corner-hold')
    # one undo step: the corner and the fold go together, and come back
    page.evaluate("window.app.undo()")
    page.wait_for_timeout(300)
    assert corners_of(page, left) == []
    assert all(close(a, b) for e, f in zip(wall_edges(page, [left, right]), flat) for a, b in zip(e, f))
    page.evaluate("window.app.redo()")
    page.wait_for_timeout(300)
    assert corners_of(page, left) == [(3.5, 'interior')]
    assert all(close(a, b) for e, f in zip(wall_edges(page, [left, right]), edges) for a, b in zip(e, f))
    # the OBJ of the group: the members meet at the seam, the folded end
    # where 3D stands it
    files = obj_files(page)
    obj = read_obj(files['Test_Show_Group_1.obj'])
    assert [o['name'] for o in obj['objects']] == ['L', 'R']
    at = (seam[0] / 1000, seam[1] / 1000)
    assert has_point(obj_points(obj, 0), at) and has_point(obj_points(obj, 1), at)
    end = (edges[0][0][0] / 1000, edges[0][0][1] / 1000)
    assert has_point(obj_points(obj, 0), end), end
    # the corner off: one straight wall again, joined, the middle in place
    page.click('#rigging-corner-list [data-corner-remove]')
    page.wait_for_timeout(300)
    assert corners_of(page, left) == []
    back = wall_edges(page, [left, right])
    assert all(abs(t) < 1e-3 for t in turns(joined(back)))
    assert all(close(a, b) for e, f in zip(back, flat) for a, b in zip(e, f))
    assert page.errors == []


def test_three_screens_join_round_a_fold_down_the_middle_of_a_panel(page):
    ids = reset(page, [dict(PAIR[0], name=f'M{i + 1}', offset_x=768 * i) for i in range(3)])
    group_two(page, ids)
    page.evaluate("window.app.resetHistory('Test Three')")
    flat = wall_edges(page, ids)
    middle = flat[1][3]                        # the middle of M2, the wall's
    open_rigging(page)
    select(page, ids[1])
    page.evaluate(f"""() => {{ const a = window.app;
        a.setRiggingCornerAt(a.project.layers.find(l => l.id === {ids[1]}), 2, 'exterior'); }}""")
    page.wait_for_timeout(300)
    edges = wall_edges(page, ids)
    pts = joined(edges)
    got = turns(pts)
    # M2's panel 2 folds 90 down its middle (two half panels), all else flat
    folds = [t for t in got if abs(t) > 1e-3]
    assert len(folds) == 1 and abs(abs(folds[0]) - 90) < 1e-3, got
    # (the folded panel is two half panels, one point more before the middle)
    assert close(edges[1][4], middle), (edges[1][4], middle)
    assert page.errors == []


def test_a_curve_the_tab_refuses_is_said_in_3d_never_read_off_the_seams(page):
    left, right = pair(page)
    page.click('#rigging-corner-add')
    page.wait_for_timeout(300)
    page.evaluate("window.app.setRiggingCurveField('entry', 'percent')")
    page.evaluate("window.app.setRiggingCurveField('value', 20)")
    act(page, lambda: page.check('#rigging-curve-on'))
    out = page.evaluate(f"""() => {{ const a = window.app; const l = a.project.layers.find(x => x.id === {left});
        return a.riggingCurveSolve(l).errors; }}""")
    assert out and 'at each joint' in out[0], out
    assert page.is_visible('#rigging-curve-errors')
    # nothing laid: no joint bends on either screen
    for i in (left, right):
        table = (layer(page, i).get('stage3d') or {}).get('jointsCol') or {}
        assert not any(table.values()), table
    open_3d(page, 2)
    page.evaluate(f"window.app.selectLayer(window.app.project.layers.find(l => l.id === {left}))")
    text = settled(page, lambda: page.inner_text('#s3d-curve-info'),
                   lambda t: t.startswith('The Curve is on but cannot be laid.'), 5000)
    assert text == f'The Curve is on but cannot be laid. {out[0]} Every joint stands flat.', text
    assert '45' not in text
    idle(page)
    assert page.errors == []


def test_the_corner_side_picked_is_lit(page):
    """QA, 2026-12-03: Interior and Exterior never showed which was picked.
    The picked one is lit like every other picked toggle in the panel."""
    left, _ = pair(page)
    page.click('#rigging-corner-add')
    page.wait_for_timeout(300)
    look = """(sel) => { const s = getComputedStyle(document.querySelector(sel));
        return [s.backgroundImage, s.backgroundColor, s.color]; }"""
    lit = page.evaluate(look, '#rigging-tool-picker .rigging-tool-btn.active')
    unlit = page.evaluate(look, '#rigging-tool-picker .rigging-tool-btn:not(.active)')
    assert lit != unlit
    inside = '#rigging-corner-list [data-corner-side="interior"]'
    outside = '#rigging-corner-list [data-corner-side="exterior"]'
    assert page.evaluate(look, inside) == lit and page.evaluate(look, outside) == unlit
    page.click(outside)
    page.wait_for_timeout(300)
    assert corners_of(page, left) == [(3.5, 'exterior')]
    assert page.evaluate(look, outside) == lit and page.evaluate(look, inside) == unlit
    assert page.errors == []


# ── Reset to Show Look, a grid, a show saved un-joined (QA round 2) ────────

def reset_3d(page, layer_id):
    """The 3D tab's Reset to Show Look with `layer_id` clicked (the whole
    group picked, as a click on the wall picks it)."""
    page.evaluate(f"window.app.selectLayer(window.app.project.layers.find(l => l.id === {layer_id}))")
    page.wait_for_timeout(150)
    page.click('#s3d-reset')
    page.wait_for_timeout(300)


def same_edges(a, b):
    return all(close(p, q) for e, f in zip(a, b) for p, q in zip(e, f))


def test_reset_to_show_look_keeps_a_cornered_group_joined(page):
    """QA round 2: Reset to Show Look tore a cornered pair apart: L folded
    about its own middle and R stood where Show Look stands it, 1148 mm
    off. The group stays joined (owner, 2026-12-03): the reset stands it
    round the fold as the corner edit does, the middle of the group where
    the middle of the flat wall stands, and the OBJ follows. A screen
    picked alone in the Screens list goes back to its own place on that
    joined wall."""
    left, right = pair(page)
    flat = wall_edges(page, [left, right])
    page.click('#rigging-corner-add')
    page.wait_for_timeout(300)
    folded = wall_edges(page, [left, right])
    open_3d(page, 2)
    for picked in (left, right):
        # moved off first, so the reset has something to put back
        page.evaluate(f"""() => {{ const a = window.app;
            a.project.layers.forEach(l => {{ if (l.stage3d) l.stage3d = {{ ...l.stage3d, z: l.stage3d.z + 2000 }}; }});
            a.updateLayers(a.project.layers, true, 'Test Move'); }}""")
        page.wait_for_timeout(200)
        n = history_len(page)
        reset_3d(page, picked)
        assert history_len(page) == n + 1
        edges = wall_edges(page, [left, right])
        got = turns(joined(edges))
        assert abs(got[2] - 90) < 1e-3 and all(abs(t) < 1e-3 for j, t in enumerate(got) if j != 2), got
        assert same_edges(edges, folded), (picked, edges, folded)
        assert close(edges[1][0], flat[1][0])
    files = obj_files(page)
    obj = read_obj(files['Test_Show_Group_1.obj'])
    seam = (folded[1][0][0] / 1000, folded[1][0][1] / 1000)
    assert has_point(obj_points(obj, 0), seam) and has_point(obj_points(obj, 1), seam)
    end = (folded[0][0][0] / 1000, folded[0][0][1] / 1000)
    assert has_point(obj_points(obj, 0), end), end
    # R picked alone in the Screens list and moved, then reset: back to its
    # place on the joined wall, L where it stands
    page.evaluate(f"""() => {{ const a = window.app; const r = a.project.layers.find(l => l.id === {right});
        r.stage3d = {{ ...r.stage3d, x: r.stage3d.x + 3000 }}; a.updateLayers([r], true, 'Test Move'); }}""")
    page.wait_for_timeout(200)
    page.evaluate(f"""() => {{ const a = window.app; const r = a.project.layers.find(l => l.id === {right});
        a.selectLayer(r); a._listPickedMember = () => r; }}""")
    try:
        page.click('#s3d-reset')
        page.wait_for_timeout(300)
    finally:
        page.evaluate("() => { delete window.app._listPickedMember; }")
    assert same_edges(wall_edges(page, [left, right]), folded)
    assert page.errors == []


def test_a_pair_saved_unjoined_opens_as_saved_and_a_reset_joins_it(page):
    """A show saved by a beta with a corner on one grouped screen and the
    other left where it stood opens as saved (owner, 2026-12-03); Reset to
    Show Look stands it joined, its screens never placed in 3D too."""
    left, right = pair(page)
    flat = wall_edges(page, [left, right])
    page.evaluate(f"""() => {{ const a = window.app; const l = a.project.layers.find(x => x.id === {left});
        l.riggingCorners = [{{ at: 3.5, angle: 90, side: 'interior' }}];
        a.updateLayers([l], true, 'Saved By A Beta'); }}""")
    page.wait_for_timeout(300)
    edges = wall_edges(page, [left, right])
    assert math.dist(edges[0][-1], edges[1][0]) > 500        # as saved: apart
    assert not layer(page, left).get('stage3d') and not layer(page, right).get('stage3d')
    open_3d(page, 2)
    reset_3d(page, left)
    edges = wall_edges(page, [left, right])
    got = turns(joined(edges))
    assert abs(got[2] - 90) < 1e-3, got
    assert close(edges[1][0], flat[1][0])
    assert page.errors == []


# Four 4 x 2 screens of 500 mm panels in a 2 x 2 grid.
GRID = [{'name': 'TL', 'columns': 4, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
        {'name': 'TR', 'columns': 4, 'rows': 2, 'offset_x': 512, 'offset_y': 0},
        {'name': 'BL', 'columns': 4, 'rows': 2, 'offset_x': 0, 'offset_y': 256},
        {'name': 'BR', 'columns': 4, 'rows': 2, 'offset_x': 512, 'offset_y': 256}]


def grid(page, specs=GRID):
    ids = reset(page, specs)
    group_two(page, ids)
    page.evaluate("window.app.resetHistory('Test Grid')")
    open_rigging(page)
    select(page, ids[0])
    return ids


def grid_joined(page, ids):
    """Each row of the grid joined, and the bottom row folded under the top
    one: (top edges, bottom edges)."""
    tl, tr, bl, br = ids
    top = wall_edges(page, [tl, tr])
    bottom = wall_edges(page, [bl, br])
    joined(top)
    joined(bottom)
    assert same_edges(top, bottom), (top, bottom)
    return top, bottom


def test_a_corner_on_one_screen_of_a_grid_folds_its_whole_column(page):
    """QA round 2: in a 2 x 2 group a corner on the top left screen folded
    it alone about its own middle, apart from the top right and floating
    over the bottom left. Owner, 2026-12-03, "Groups are together": the
    screens stacked with it fold at the same place, so the grid stands as
    one joined wall, and moving, turning over and taking the corner off
    follow too, each one undo step. Reset to Show Look keeps it joined."""
    tl, tr, bl, br = ids = grid(page)
    flat, _ = grid_joined(page, ids)
    n = history_len(page)
    page.click('#rigging-corner-add')
    page.wait_for_timeout(300)
    assert history_len(page) == n + 1
    assert corners_of(page, tl) == [(2.5, 'interior')] and corners_of(page, bl) == [(2.5, 'interior')]
    assert corners_of(page, tr) == [] and corners_of(page, br) == []
    top, _ = grid_joined(page, ids)
    got = turns(joined(top))
    assert abs(got[1] - 90) < 1e-3 and all(abs(t) < 1e-3 for j, t in enumerate(got) if j != 1), got
    assert close(top[1][0], flat[1][0])                     # the middle stays put
    assert 'the middle of the group stays put' in page.inner_text('#rigging-corner-hold')
    # undo takes the corner off both, redo puts it on both
    page.evaluate("window.app.undo()")
    page.wait_for_timeout(300)
    assert corners_of(page, tl) == [] and corners_of(page, bl) == []
    page.evaluate("window.app.redo()")
    page.wait_for_timeout(300)
    assert corners_of(page, bl) == [(2.5, 'interior')]
    # moved on the bottom screen: the top one follows
    select(page, bl)
    page.evaluate("window.app.setRiggingCorner(2.5, 'at', '1.5')")
    page.wait_for_timeout(300)
    assert corners_of(page, tl) == [(1.5, 'interior')] and corners_of(page, bl) == [(1.5, 'interior')]
    grid_joined(page, ids)
    # turned over from the 3D tab's picker on the top one
    page.evaluate(f"""() => {{ const a = window.app;
        a.setRiggingCornerAt(a.project.layers.find(l => l.id === {tl}), 1.5, 'exterior'); }}""")
    page.wait_for_timeout(300)
    assert corners_of(page, bl) == [(1.5, 'exterior')]
    grid_joined(page, ids)
    # reset to Show Look: still one joined wall
    open_3d(page, 4)
    reset_3d(page, tl)
    top, _ = grid_joined(page, ids)
    assert close(top[1][0], flat[1][0])
    # taken off: straight again, joined
    open_rigging(page)
    select(page, tl)
    page.evaluate("window.app.removeRiggingCorner(1.5)")
    page.wait_for_timeout(300)
    assert corners_of(page, tl) == [] and corners_of(page, bl) == []
    top, _ = grid_joined(page, ids)
    assert all(abs(t) < 1e-3 for t in turns(joined(top)))
    assert page.errors == []


def test_a_grid_saved_folded_on_one_screen_joins_on_its_next_corner_edit(page):
    """A show saved by a beta with the corner on the top left only opens
    as saved, and the tab says why it cannot fold as one wall; the next
    corner edit lays the corner down the whole column and joins it."""
    tl, tr, bl, br = ids = grid(page)
    page.evaluate(f"""() => {{ const a = window.app; const l = a.project.layers.find(x => x.id === {tl});
        l.riggingCorners = [{{ at: 2.5, angle: 90, side: 'interior' }}];
        a.updateLayers([l], true, 'Saved By A Beta'); }}""")
    page.wait_for_timeout(300)
    assert corners_of(page, bl) == []
    select(page, tl)
    hold = page.inner_text('#rigging-corner-hold')
    assert 'cannot fold as one joined wall' in hold and 'corners of BL' in hold, hold
    page.click('#rigging-corner-list [data-corner-side="exterior"]')
    page.wait_for_timeout(300)
    assert corners_of(page, tl) == [(2.5, 'exterior')] and corners_of(page, bl) == [(2.5, 'exterior')]
    grid_joined(page, ids)
    assert 'cannot fold' not in page.inner_text('#rigging-corner-hold')
    assert page.errors == []


def test_a_stacked_screen_whose_panels_do_not_line_up_keeps_its_corners(page):
    """Different panel widths: a 1000 mm panel screen under a 500 mm one
    folds with it where the place is one of its own seams, and where the
    place falls inside one of its panels it keeps its corners and the tab
    says so."""
    specs = [dict(GRID[0]), {'name': 'WIDE', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 256,
                             'cabinet_width': 256, 'panel_width_mm': 1000}]
    top, wide = ids = reset(page, specs)
    group_two(page, ids)
    page.evaluate("window.app.resetHistory('Test Wide')")
    open_rigging(page)
    select(page, top)
    page.evaluate("() => { const h = document.getElementById('app-toast-host'); if (h) h.innerHTML = ''; }")
    # the seam between panels 2 and 3 is WIDE's seam between 1 and 2
    page.click('#rigging-corner-add')
    page.wait_for_timeout(300)
    assert corners_of(page, top) == [(2.5, 'interior')] and corners_of(page, wide) == [(1.5, 'interior')]
    # the middle of panel 1 falls inside WIDE's first panel
    page.evaluate("window.app.setRiggingCorner(2.5, 'at', '1')")
    page.wait_for_timeout(300)
    assert corners_of(page, top) == [(1, 'interior')] and corners_of(page, wide) == []
    said = page.inner_text('#app-toast-host')
    assert 'WIDE stands stacked with it in the group, but its panels do not line up with the corner' in said, said
    assert page.errors == []

"""A corner on the seam between two screens of a group, in the real app
(app-corners.js, app-rigging.js riggingSeamCornerOf, app-curve.js
riggingCornerChain).

The owner's ruling (2026-12-04, "Like a seam inside one screen"): a main
wall and its return grouped side by side are one wall, and the seam between
them is the natural place for the 90. Until 1.7.1 the corner picker only
offered spots inside one screen. The seam between two grouped screens
standing edge to edge in one row of bars now takes a corner exactly as a
seam inside one screen does.

What this file pins:

* Set from the 3D tab's picker (a click on the seam) or from either
  screen's Corners rows, the corner is kept on the screen on the left. The
  group folds 90 there in 3D, the middle of the wall staying put, one undo
  step, and undo and redo bring each back. Picked from the screen on the
  right it is the same corner.
* Header/Footer: Auto lays one "Header Bar, Corner (2 panel)" across the
  seam, a panel on each screen, counted once on the tab's totals, the pull
  list and the binder's Header/Footer sheet. The 3D stage stands half of it
  on each screen.
* A spot whose piece would share a panel with the seam corner's is grayed
  out on both screens; a corner moves onto the seam and off it.
* With the Curve on, each side curves on its own and the seam takes no
  curve angle, only the 90; turned over, the screens past it stand round
  the other way. The OBJ follows.
* A locked screen on either side refuses it, named.
* Saved and opened again, it is there.
* Ungrouped, the screens moved apart or the right one deleted: the corner
  is kept on the left screen but no longer built or counted, the tab says
  so and offers Remove, as a corner past a screen's last column is.
* A corner inside one screen of a curved group turned over (a 1.7.0 bug:
  the screen with the corner folded the other way and the others stood
  where they were, the wall torn apart at the seam) re-stands the group
  joined, every curve angle as laid (app-curve.js _curveRowTurnOver).

Run locally:
    python -m pytest tests/test_group_seam_corner.py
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
    act, group_two, history_len, idle, layer, obj_files, open_rigging, read_obj, reset, toast_says,
)
from test_curve_group import joined, turns, wall_edges  # noqa: E402
from test_stage3d import dbg, open_3d, view_from  # noqa: E402
from test_corner_bars import binder_texts, pull_rig  # noqa: E402
from test_group_corner_fold import GRID, grid, grid_joined  # noqa: E402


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


# MAIN, 6 x 2 of 500 mm panels, and its RETURN, 4 x 2, edge to edge.
PAIR = [{'name': 'MAIN', 'columns': 6, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
        {'name': 'RETURN', 'columns': 4, 'rows': 2, 'offset_x': 768, 'offset_y': 0}]
SEAM = 6.5          # on MAIN: the seam after its last panel
SEAM_TURN = 5       # the joined wall's joint there (after 6 of 10 panels)


def select(page, layer_id):
    page.evaluate(f"window.app.setSelectedLayersByIds([{layer_id}], {layer_id})")
    page.evaluate("window.app.refreshRiggingPanel()")
    page.wait_for_timeout(150)


def corners_of(page, layer_id):
    return [(c['at'], c['side']) for c in (layer(page, layer_id).get('riggingCorners') or [])]


def close(a, b, tol=0.01):
    return all(abs(x - y) < tol for x, y in zip(a, b))


def same_edges(a, b):
    return all(close(p, q) for e, f in zip(a, b) for p, q in zip(e, f))


def set_at(page, layer_id, at, side):
    return page.evaluate(f"""() => {{ const a = window.app;
        return a.setRiggingCornerAt(a.project.layers.find(l => l.id === {layer_id}), {at}, {side!r}); }}""")


def spots_of(page, layer_id):
    return page.evaluate(f"""() => {{ const a = window.app;
        return a._cornerSpotsOf(a.project.layers.find(l => l.id === {layer_id})); }}""")


def pair(page):
    ids = reset(page, PAIR)
    group_two(page, ids)
    page.evaluate("window.app.resetHistory('Test Pair')")
    open_rigging(page)
    select(page, ids[0])
    return ids


def auto(page):
    page.click('#rigging-tool-picker [data-tool="auto"]')
    page.wait_for_timeout(300)


def pieces(page, layer_id):
    return page.evaluate("""(id) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        return a.riggingCornerPiecesOf(l).map(p => [p.at, p.start, p.size]); }""", layer_id)


def folded(page, ids, turn=90):
    """The pair joined in 3D, its seam turned `turn`, every other joint flat."""
    edges = wall_edges(page, ids)
    got = turns(joined(edges))
    assert len(got) == 9, got
    assert abs(got[SEAM_TURN] - turn) < 1e-3, got
    assert all(abs(t) < 1e-3 for j, t in enumerate(got) if j != SEAM_TURN), got
    return edges


def test_the_seam_between_main_and_return_takes_a_corner_and_folds_the_group(page):
    main, ret = ids = pair(page)
    flat = wall_edges(page, ids)
    # the seam is a spot on both screens: MAIN's right end, RETURN's left
    assert SEAM in spots_of(page, main) and 0.5 in spots_of(page, ret)
    auto(page)
    n = history_len(page)
    assert set_at(page, main, SEAM, 'interior') is True
    page.wait_for_timeout(300)
    assert history_len(page) == n + 1
    # kept on the screen on the left, once
    assert corners_of(page, main) == [(SEAM, 'interior')] and corners_of(page, ret) == []
    edges = folded(page, ids)
    # the middle of the whole wall (5 of its 10 panels) stands put
    assert close(edges[0][5], flat[0][5]), (edges[0][5], flat[0][5])
    # the Corners rows of both screens show it, named by the other screen
    select(page, main)
    assert page.inner_text('#rigging-corner-list [data-corner="6.5"] [data-corner-at] option:checked') == 'Seam with RETURN'
    select(page, ret)
    assert page.inner_text('#rigging-corner-list [data-corner="0.5"] [data-corner-at] option:checked') == 'Seam with MAIN'
    assert 'the middle of the group stays put' in page.inner_text('#rigging-corner-hold')
    # one undo step: the corner and the fold go together, and come back
    page.evaluate("window.app.undo()")
    page.wait_for_timeout(300)
    assert corners_of(page, main) == []
    assert same_edges(wall_edges(page, ids), flat)
    page.evaluate("window.app.redo()")
    page.wait_for_timeout(300)
    assert corners_of(page, main) == [(SEAM, 'interior')]
    assert same_edges(wall_edges(page, ids), edges)
    # picked from RETURN's side it is the same corner: turned over
    assert set_at(page, ret, 0.5, 'exterior') is True
    page.wait_for_timeout(300)
    assert corners_of(page, main) == [(SEAM, 'exterior')] and corners_of(page, ret) == []
    folded(page, ids, -90)
    # taken off from RETURN's row: one straight wall again, joined
    select(page, ret)
    page.click('#rigging-corner-list [data-corner="0.5"] [data-corner-remove]')
    page.wait_for_timeout(300)
    assert corners_of(page, main) == []
    back = wall_edges(page, ids)
    assert all(abs(t) < 1e-3 for t in turns(joined(back)))
    assert same_edges(back, flat)
    assert page.errors == []


def test_the_seam_corner_takes_one_2_panel_corner_bar_counted_once(page):
    main, ret = ids = pair(page)
    auto(page)
    assert set_at(page, main, SEAM, 'interior') is True
    page.wait_for_timeout(300)
    # its piece: MAIN's last panel and RETURN's first, laid, on MAIN
    assert pieces(page, main) == [[SEAM, 5, 2]] and pieces(page, ret) == []
    bars = page.evaluate(f"""() => {{ const a = window.app; const l = a.project.layers.find(x => x.id === {main});
        const row = a.riggingRow(l, 'header');
        return [row.placed.map(b => [b.start, b.size]), row.pieces.map(p => [p.start, p.size]), !!row.problem]; }}""")
    placed, laid, problem = bars
    assert laid == [[5, 2]] and not problem, bars
    # no bar runs onto the corner's panels; each side is covered
    assert all(b + s <= 5 or b >= 7 for b, s in placed), placed
    assert sum(s for _, s in placed) == 8, placed
    # counted once: the tab's totals, the pull list, the binder
    assert 'Corner (2 panel): 1' in page.inner_text('#rigging-total-breakdown').split('\n')
    assert ['Header Bar, Corner (2 panel)', 1] in pull_rig(page)
    out = binder_texts(page)
    head = out['sheet'][out['sheet'].index('HEADER BARS'):]
    two = head.index('Header Bar, Corner (2 panel)')
    assert head[two + 1:two + 3] == ['2', '1'], head
    assert head.count('Header Bar, Corner (2 panel)') == 1, head
    assert 'Header Bar, Corner (2 panel)' in out['pull']
    # the 3D stage stands half of it on each screen, both marked Corner
    halves = page.evaluate(f"""() => {{ const a = window.app;
        return [{main}, {ret}].map(id => a.riggingStageSlices(a.project.layers.find(l => l.id === id))[0].bars
            .filter(b => b.corner).map(b => [b.start, b.size])); }}""")
    assert halves == [[[5, 2]], [[-1, 2]]], halves
    assert page.errors == []


def test_spots_beside_the_seam_corner_are_grayed_and_corners_move_on_and_off_it(page):
    main, ret = pair(page)
    auto(page)
    # an Interior corner in the middle of MAIN, moved onto the seam
    page.click('#rigging-corner-add')
    page.wait_for_timeout(300)
    assert corners_of(page, main) == [(3.5, 'interior')]
    page.evaluate(f"window.app.setRiggingCorner(3.5, 'at', '{SEAM}')")
    page.wait_for_timeout(300)
    assert corners_of(page, main) == [(SEAM, 'interior')]
    assert pieces(page, main) == [[SEAM, 5, 2]]
    # on RETURN the spots its piece covers are too close
    free = page.evaluate(f"""() => {{ const a = window.app; const r = a.project.layers.find(l => l.id === {ret});
        return [1, 1.5, 2].map(at => a._cornerFreeAt(r, at)); }}""")
    assert free == [False, False, True], free
    assert set_at(page, ret, 1, 'interior') is False
    said = toast_says(page, 'too close')
    assert 'Middle of panel 1 is too close to another corner on RETURN' in said, said
    # from RETURN's row, moved off the seam onto its own panel 2
    select(page, ret)
    opts = page.evaluate("""() => [...document.querySelectorAll('#rigging-corner-list [data-corner="0.5"] option')]
        .map(o => [o.value, o.disabled])""")
    # (the corner moving leaves its own panels free)
    assert opts[0] == ['0.5', False] and ['1', False] in opts and opts[-1] == ['4', False], opts
    page.evaluate("window.app.setRiggingCorner(0.5, 'at', '2')")
    page.wait_for_timeout(300)
    assert corners_of(page, main) == [] and corners_of(page, ret) == [(2, 'interior')]
    assert pieces(page, ret) == [[2, 1, 1]]
    # and back onto the seam: kept on MAIN again
    page.evaluate("window.app.setRiggingCorner(2, 'at', '0.5')")
    page.wait_for_timeout(300)
    assert corners_of(page, main) == [(SEAM, 'interior')] and corners_of(page, ret) == []
    # another corner on RETURN: in its row the seam has a corner and the
    # spots its piece covers are too close
    assert set_at(page, ret, 3, 'interior') is True
    page.wait_for_timeout(300)
    select(page, ret)
    opts = page.evaluate("""() => [...document.querySelectorAll('#rigging-corner-list [data-corner="3"] option')]
        .map(o => [o.value, o.disabled, o.textContent])""")
    assert opts[:4] == [['0.5', True, 'Seam with MAIN, has a corner'], ['1', True, 'Middle of panel 1, too close'],
                        ['1.5', True, 'Between panels 1 and 2, too close'], ['2', False, 'Middle of panel 2']], opts
    assert page.errors == []


def test_a_click_on_the_seam_in_3d_offers_the_corner(page):
    main, ret = ids = pair(page)
    open_3d(page, 2)
    if not dbg(page).get('corners'):
        page.click('#s3d-corners')
    settled(page, lambda: dbg(page)['corners'], lambda v: v is True)
    view_from(page, 'front')
    page.evaluate(f"window.app.selectLayer(window.app.project.layers.find(l => l.id === {main}))")
    page.wait_for_timeout(200)
    n = history_len(page)
    pt = page.evaluate(f"window.app._s3dDebugSpot({main}, {SEAM})")
    assert pt, 'the seam is not in the view'
    page.mouse.click(pt[0], pt[1])
    page.wait_for_timeout(300)
    assert dbg(page)['corner'] == {'layerId': main, 'at': SEAM}
    assert page.inner_text('#s3d-corner-pop-title') == 'Corner, seam with RETURN'
    # marked on both screens
    assert page.evaluate(f"!!window.app._s3dState().entries.get({main}).seam")
    assert page.evaluate(f"!!window.app._s3dState().entries.get({ret}).seam")
    page.click('#s3d-corner-pop [data-s3d-corner="interior"]')
    page.wait_for_timeout(400)
    assert history_len(page) == n + 1
    assert corners_of(page, main) == [(SEAM, 'interior')]
    folded(page, ids)
    assert 'Seam with RETURN: Interior 90°' in page.inner_text('#s3d-corner-info')
    # the OBJ of the group: the two meet at the seam, RETURN turned 90
    edges = wall_edges(page, ids)
    files = obj_files(page)
    obj = read_obj(files['Test_Show_Group_1.obj'])
    assert [o['name'] for o in obj['objects']] == ['MAIN', 'RETURN']
    pts = [set((obj['v'][k[0] - 1][0], obj['v'][k[0] - 1][2]) for f in o['faces'] for k in f) for o in obj['objects']]
    at = (edges[1][0][0] / 1000, edges[1][0][1] / 1000)
    end = (edges[1][-1][0] / 1000, edges[1][-1][1] / 1000)
    assert any(math.dist(p, at) < 1e-5 for p in pts[0]) and any(math.dist(p, at) < 1e-5 for p in pts[1])
    assert any(math.dist(p, end) < 1e-5 for p in pts[1]), end
    # a click on the seam from RETURN's side picks the same corner
    page.evaluate(f"window.app.selectLayer(window.app.project.layers.find(l => l.id === {ret}))")
    page.wait_for_timeout(200)
    pt = page.evaluate(f"window.app._s3dDebugSpot({ret}, 0.5)")
    page.mouse.click(pt[0], pt[1])
    page.wait_for_timeout(300)
    assert dbg(page)['corner'] == {'layerId': ret, 'at': 0.5}
    assert page.inner_text('#s3d-corner-pop-title') == 'Corner, seam with MAIN'
    assert page.evaluate("document.querySelector('#s3d-corner-pop [data-s3d-corner=\"interior\"]').classList.contains('active')")
    page.click('#s3d-corner-pop [data-s3d-corner="none"]')
    page.wait_for_timeout(400)
    assert corners_of(page, main) == []
    idle(page)
    assert page.errors == []


def test_a_grid_folds_its_whole_wall_at_the_top_rows_seam(page):
    """A 2 x 2 group: the corner on the seam between the top two screens
    (the row its header bars run along) folds the whole wall there, the
    bottom row with it, and a wide screen under the seam folds there too."""
    tl, tr, bl, br = ids = grid(page)
    flat, _ = grid_joined(page, ids)
    assert 4.5 in spots_of(page, tl) and 0.5 in spots_of(page, tr)
    assert set_at(page, tl, 4.5, 'interior') is True
    page.wait_for_timeout(300)
    assert corners_of(page, tl) == [(4.5, 'interior')]
    assert all(corners_of(page, i) == [] for i in (tr, bl, br))
    top, _ = grid_joined(page, ids)
    got = turns(joined(top))
    assert abs(got[3] - 90) < 1e-3 and all(abs(t) < 1e-3 for j, t in enumerate(got) if j != 3), got
    assert close(top[1][0], flat[1][0])                  # the middle stays put
    # a single wide screen under the two: it folds at the same place
    specs = [dict(GRID[0]), dict(GRID[1]), {'name': 'WIDE', 'columns': 8, 'rows': 2, 'offset_x': 0, 'offset_y': 256}]
    top_l, top_r, wide = ids = grid(page, specs)
    assert set_at(page, top_l, 4.5, 'exterior') is True
    page.wait_for_timeout(300)
    assert corners_of(page, wide) == [(4.5, 'exterior')]
    top = wall_edges(page, [top_l, top_r])
    bottom = wall_edges(page, [wide])
    assert same_edges([joined(top)], bottom), (top, bottom)
    assert 'cannot fold' not in page.inner_text('#rigging-corner-hold')
    assert page.errors == []


def test_with_the_curve_on_each_side_curves_and_the_seam_takes_only_the_90(page):
    main, ret = ids = pair(page)
    page.evaluate("window.app.setRiggingCurveField('entry', 'degrees')")
    page.evaluate("window.app.setRiggingCurveField('value', 20)")
    act(page, lambda: page.check('#rigging-curve-on'))
    act(page, lambda: set_at(page, main, SEAM, 'interior'))
    out = page.evaluate(f"""() => {{ const a = window.app; const l = a.project.layers.find(x => x.id === {main});
        const o = a.riggingCurveSolve(l); return {{ errors: o.errors, joints: o.joints, sides: (o.sides || []).length }}; }}""")
    assert out['errors'] == [] and out['sides'] == 2, out
    assert out['joints'][SEAM_TURN] == 0, out
    edges = wall_edges(page, ids)
    got = turns(joined(edges))
    assert abs(got[SEAM_TURN] - 90) < 1e-3, got
    # each side bends somewhere, never past the Curve's 20 a joint
    assert any(abs(t) > 1e-3 for t in got[:SEAM_TURN]) and any(abs(t) > 1e-3 for t in got[SEAM_TURN + 1:]), got
    assert all(abs(t) <= 20 + 1e-6 for j, t in enumerate(got) if j != SEAM_TURN), got
    # the 3D panel's curve reading leaves the corner out
    across = page.evaluate(f"""() => {{ const a = window.app;
        return a.riggingCurveAcross(a.project.layers.find(l => l.id === {main})).angles; }}""")
    assert len(across) == 8 and all(abs(a) <= 20 + 1e-6 for a in across), across
    # turned over: the seam turns the other way, every curve angle as laid
    act(page, lambda: set_at(page, main, SEAM, 'exterior'))
    flipped = turns(joined(wall_edges(page, ids)))
    assert abs(flipped[SEAM_TURN] + 90) < 1e-3, flipped
    assert all(abs(a - b) < 1e-3 for j, (a, b) in enumerate(zip(got, flipped)) if j != SEAM_TURN), (got, flipped)
    assert page.errors == []


def test_a_locked_screen_on_either_side_refuses_it(page):
    main, ret = pair(page)
    page.evaluate(f"() => {{ window.app.project.layers.find(l => l.id === {ret}).locked = true; }}")
    n = history_len(page)
    assert set_at(page, main, SEAM, 'interior') is False
    said = toast_says(page, 'locked')
    assert 'RETURN' in said and 'locked' in said, said
    assert corners_of(page, main) == [] and history_len(page) == n
    page.evaluate(f"""() => {{ const a = window.app; a.project.layers.find(l => l.id === {ret}).locked = false;
        a.project.layers.find(l => l.id === {main}).locked = true; }}""")
    assert set_at(page, ret, 0.5, 'interior') is False
    assert corners_of(page, main) == [] and history_len(page) == n
    page.evaluate(f"() => {{ window.app.project.layers.find(l => l.id === {main}).locked = false; }}")
    assert page.errors == []


def test_saved_and_opened_again_the_seam_corner_is_there(page, e2e_server):
    main, ret = ids = pair(page)
    auto(page)
    assert set_at(page, main, SEAM, 'exterior') is True
    page.wait_for_timeout(300)
    page.evaluate("async () => { await window.app._layerSavesSettled(); }")
    before = wall_edges(page, ids)
    page.reload(wait_until='domcontentloaded')
    page.wait_for_function("() => window.app && window.app._initialLoadComplete === true", timeout=30000)
    assert corners_of(page, main) == [(SEAM, 'exterior')]
    assert pieces(page, main) == [[SEAM, 5, 2]]
    assert same_edges(wall_edges(page, ids), before)
    assert page.errors == []


def test_apart_the_seam_corner_is_kept_but_not_built_and_can_be_removed(page):
    main, ret = ids = pair(page)
    auto(page)
    assert set_at(page, main, SEAM, 'interior') is True
    page.wait_for_timeout(300)
    # ungrouped: kept on MAIN, but no piece, nothing counted, said
    page.evaluate(f"window.app.setSelectedLayersByIds({ids}, {main})")
    page.evaluate("async () => { await window.app.ungroupSelectedLayers(); }")
    settled(page, lambda: layer(page, ret).get('group_id'), lambda g: not g)
    page.wait_for_timeout(300)
    select(page, main)
    assert corners_of(page, main) == [(SEAM, 'interior')]
    assert pieces(page, main) == [] and SEAM not in spots_of(page, main)
    assert ['Header Bar, Corner (2 panel)', 1] not in pull_rig(page)
    note = page.inner_text('#rigging-corner-list .rigging-corner-apart')
    assert 'not built' in note and 'Remove' in note, note
    assert not page.query_selector('#rigging-corner-list [data-corner="6.5"] [data-corner-at]')
    # undo the ungroup: built again
    page.evaluate("window.app.undo()")
    page.wait_for_timeout(400)
    assert pieces(page, main) == [[SEAM, 5, 2]]
    folded(page, ids)
    # RETURN deleted: the same, and Remove takes it off
    page.evaluate("(id) => window.app.deleteLayer(id)", ret)
    settled(page, lambda: page.evaluate(f"!window.app.project.layers.some(l => l.id === {ret})"), bool)
    page.wait_for_timeout(300)
    select(page, main)
    assert corners_of(page, main) == [(SEAM, 'interior')] and pieces(page, main) == []
    n = history_len(page)
    page.click('#rigging-corner-list .rigging-corner-apart [data-corner-remove]')
    page.wait_for_timeout(300)
    assert corners_of(page, main) == [] and history_len(page) == n + 1
    assert not page.query_selector('#rigging-corner-list .rigging-corner-apart')
    assert page.errors == []


def test_a_corner_turned_over_inside_one_screen_of_a_curved_group_keeps_the_group_joined(page):
    """A corner inside MAIN of a curved group, turned over from Interior to
    Exterior: the screens past it stand round the other way, joined, every
    curve angle as laid."""
    main, ret = ids = pair(page)
    page.evaluate("window.app.setRiggingCurveField('entry', 'degrees')")
    page.evaluate("window.app.setRiggingCurveField('value', 20)")
    act(page, lambda: page.check('#rigging-curve-on'))
    act(page, lambda: set_at(page, main, 3.5, 'interior'))
    got = turns(joined(wall_edges(page, ids)))
    assert abs(got[2] - 90) < 1e-3, got
    n = history_len(page)
    act(page, lambda: set_at(page, main, 3.5, 'exterior'))
    assert history_len(page) == n + 1
    flipped = turns(joined(wall_edges(page, ids)))
    assert abs(flipped[2] + 90) < 1e-3, flipped
    assert all(abs(a - b) < 1e-3 for j, (a, b) in enumerate(zip(got, flipped)) if j != 2), (got, flipped)
    assert page.errors == []

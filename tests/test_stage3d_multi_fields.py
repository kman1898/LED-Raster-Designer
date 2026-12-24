"""Several screens picked on the 3D tab: every one takes the panel's figures
(the owner's ruling, 2026-12-24, "all take the figure").

A box select caught three screens and a figure typed in the 3D Placement
panel moved only one of them, while the move and turn handles moved them
all. What this file pins (app-stage3d-panel.js _s3dMultiUnits and
_s3dCommitUnits):

* A typed figure (Z, Pitch, X) goes to every picked screen, as one undo
  step that one undo takes back from all of them.
* A field shows its figure when every picked screen has it and is blank,
  saying Mixed, when they differ.
* The > arrow and Up / Down step each picked screen the same amount from
  its own figure; the right-click +90 turns each; Reset position puts each
  back to its own Show Look place.
* A picked screen of a group moves its whole group about the group's own
  point, and two picked screens of one group move it once.
* A locked pick stays put and is named in the locked error; the others
  still take the figure.
* A hidden pick takes nothing, is not counted and never makes a field
  read Mixed, as the handles carry only screens drawn on the stage.

Run locally:
    scripts/run_tests.py --files tests/test_stage3d_multi_fields.py
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from conftest import open_app, settled  # noqa: E402

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_stage3d import (  # noqa: E402
    FT, _context, dbg, group_two, history_len, open_3d, reset, rotation_menu, screen, set_locked,
    stored, toast_says, type_field, undo, view_from,
)

THREE = [
    {'name': 'Left', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
    {'name': 'Middle', 'columns': 2, 'rows': 2, 'offset_x': 600, 'offset_y': 0},
    {'name': 'Right', 'columns': 2, 'rows': 2, 'offset_x': 1200, 'offset_y': 0},
]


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
    yield pg
    context.close()


def field(page, key):
    return page.input_value(f'#s3d-{key}')


def placeholder(page, key):
    return page.evaluate(f"document.getElementById('s3d-{key}').placeholder")


def clear_toasts(page):
    page.evaluate("(() => { const h = document.getElementById('app-toast-host'); if (h) h.innerHTML = ''; })()")


def selected(page):
    return page.evaluate("[...window.app.selectedLayerIds].sort((a, b) => a - b)")


def box_select_all(page, ids):
    """A left drag on empty space in the front view, round every screen."""
    view_from(page, 'front')
    rect = page.evaluate("document.getElementById('s3d-canvas').getBoundingClientRect().toJSON()")
    ats = [screen(page, i)['at'] for i in ids]
    start = (rect['left'] + 20, rect['top'] + 20)
    end = (min(max(a[0] for a in ats) + 40, rect['right'] - 5), min(max(a[1] for a in ats) + 40, rect['bottom'] - 5))
    page.mouse.move(*start)
    page.mouse.down()
    for i in range(1, 13):
        page.mouse.move(start[0] + (end[0] - start[0]) * i / 12, start[1] + (end[1] - start[1]) * i / 12)
        page.wait_for_timeout(15)
    page.mouse.up()
    page.wait_for_timeout(400)
    assert selected(page) == sorted(ids)


def figures(page, ids, key):
    return [(stored(page, i) or {}).get(key) for i in ids]


def test_every_picked_screen_takes_a_typed_figure_as_one_undo_step(page):
    ids = reset(page, THREE)
    open_3d(page, 3)
    home_x = [screen(page, i)['placement']['x'] for i in ids]
    assert len(set(home_x)) == 3
    box_select_all(page, ids)
    assert page.evaluate("document.getElementById('s3d-screen-name').textContent") == '3 screens'
    # X differs: blank, saying so; Z and Pitch they share
    assert field(page, 'x') == '' and placeholder(page, 'x') == 'Mixed'
    assert field(page, 'z') == '0.00' and placeholder(page, 'z') == ''
    assert field(page, 'pitch') == '0'

    start = history_len(page)
    type_field(page, 's3d-z', '35.85')
    assert figures(page, ids, 'z') == [pytest.approx(35.85 * FT)] * 3
    assert figures(page, ids, 'x') == [pytest.approx(x, abs=0.01) for x in home_x], 'only Z changed'
    assert history_len(page) == start + 1
    # one undo takes it back from all three
    undo(page)
    assert [stored(page, i) for i in ids] == [None, None, None]

    type_field(page, 's3d-z', '35.85')
    type_field(page, 's3d-pitch', '9')
    assert figures(page, ids, 'pitch') == [9, 9, 9]
    assert figures(page, ids, 'z') == [pytest.approx(35.85 * FT)] * 3
    assert field(page, 'pitch') == '9' and field(page, 'x') == ''
    assert history_len(page) == start + 2

    # the > arrow: each X one inch on from its own
    page.evaluate("document.documentElement.style.setProperty('--lrd-left-w', '460px')")
    try:
        page.wait_for_timeout(300)
        x0 = figures(page, ids, 'x')
        page.hover('#s3d-x')
        page.click('#s3d-x ~ .s3d-nudge-up')
        page.wait_for_timeout(400)
        assert [b - a for a, b in zip(x0, figures(page, ids, 'x'))] == [pytest.approx(25.4)] * 3
        assert history_len(page) == start + 3
    finally:
        page.evaluate("document.documentElement.style.removeProperty('--lrd-left-w')")

    # Up twice in Z, then Enter: each two inches up, one step
    page.click('#s3d-z')
    page.keyboard.press('ArrowUp')
    page.keyboard.press('ArrowUp')
    page.keyboard.press('Enter')
    page.wait_for_timeout(400)
    assert figures(page, ids, 'z') == [pytest.approx(35.85 * FT + 50.8, abs=1e-3)] * 3
    assert history_len(page) == start + 4

    # X 40 lines them up, and the field shows it
    type_field(page, 's3d-x', '40')
    assert figures(page, ids, 'x') == [pytest.approx(40 * FT)] * 3
    assert field(page, 'x') == '40.00' and placeholder(page, 'x') == ''
    undo(page)
    assert len({round(x, 3) for x in figures(page, ids, 'x')}) == 3
    page.wait_for_timeout(300)
    assert field(page, 'x') == '' and placeholder(page, 'x') == 'Mixed'

    # the right-click +90 turns each; Reset position puts each back home
    rotation_menu(page, 'yaw', '+90')
    assert figures(page, ids, 'yaw') == [pytest.approx(90)] * 3
    page.click('#s3d-reset-position')
    page.wait_for_timeout(400)
    assert figures(page, ids, 'x') == [pytest.approx(x, abs=0.01) for x in home_x]
    assert figures(page, ids, 'yaw') == [pytest.approx(90)] * 3, 'Reset position keeps the rotation'
    assert page.errors == []


def test_a_picked_group_moves_whole_once_beside_a_loose_screen(page):
    ids = reset(page, [
        {'name': 'Left', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
        {'name': 'Right', 'columns': 2, 'rows': 2, 'offset_x': 256, 'offset_y': 0},
        {'name': 'Loose', 'columns': 2, 'rows': 2, 'offset_x': 1200, 'offset_y': 0},
    ])
    group_two(page, ids[:2])
    open_3d(page, 3)
    gap = screen(page, ids[1])['placement']['x'] - screen(page, ids[0])['placement']['x']
    assert gap == pytest.approx(1000)
    # both screens of the group caught, and the loose one
    box_select_all(page, ids)
    assert page.evaluate("document.getElementById('s3d-group-note').textContent").startswith('Each one takes the figures.')
    start = history_len(page)

    type_field(page, 's3d-z', '5')
    assert figures(page, ids, 'z') == [pytest.approx(5 * FT)] * 3
    a, b = stored(page, ids[0]), stored(page, ids[1])
    assert b['x'] - a['x'] == pytest.approx(gap), 'the group kept its shape'
    assert history_len(page) == start + 1

    # a turn: the group about its own point, once (twice would be 180)
    type_field(page, 's3d-yaw', '90')
    a, b, c = (stored(page, i) for i in ids)
    assert a['yaw'] == pytest.approx(90) and b['yaw'] == pytest.approx(90) and c['yaw'] == pytest.approx(90)
    assert b['x'] == pytest.approx(a['x'], abs=0.01)
    assert b['z'] - a['z'] == pytest.approx(-gap, abs=0.01)
    assert history_len(page) == start + 2

    # Reset rotation: each back to facing the audience, one step
    page.click('#s3d-reset-rotation')
    page.wait_for_timeout(400)
    assert figures(page, ids, 'yaw') == [pytest.approx(0, abs=1e-6)] * 3
    a, b = stored(page, ids[0]), stored(page, ids[1])
    assert b['x'] - a['x'] == pytest.approx(gap, abs=0.01)
    assert history_len(page) == start + 3
    undo(page)
    assert figures(page, ids, 'yaw') == [pytest.approx(90)] * 3
    assert page.errors == []


def test_a_locked_pick_stays_put_and_the_others_take_the_figure(page):
    ids = reset(page, THREE)
    set_locked(page, ids[1])
    open_3d(page, 3)
    box_select_all(page, ids)
    clear_toasts(page)
    start = history_len(page)
    said = 'Middle is locked. Unlock it to change it.'
    type_field(page, 's3d-z', '7')
    assert said in toast_says(page, said)
    assert figures(page, [ids[0], ids[2]], 'z') == [pytest.approx(7 * FT)] * 2
    assert stored(page, ids[1]) is None
    assert history_len(page) == start + 1
    assert page.errors == []


def test_a_hidden_pick_takes_nothing_and_is_not_counted(page):
    """As the handles, which carry only screens drawn on the stage: a hidden
    picked screen takes no figure, is left out of the count and never makes
    a field read Mixed. Picked on its own it is edited as it always was."""
    ids = reset(page, THREE)
    open_3d(page, 3)
    # the middle one at Z 3 on its own, then hidden
    page.evaluate(f"window.app.setSelectedLayersByIds([{ids[1]}], {ids[1]})")
    page.wait_for_timeout(300)
    type_field(page, 's3d-z', '3')
    assert stored(page, ids[1])['z'] == pytest.approx(3 * FT)
    page.evaluate("""(id) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        l.visible = false; a.updateLayers([l], true, 'Hide'); }""", ids[1])
    assert settled(page, lambda: dbg(page), lambda d: len(d['screens']) == 2)['screens']
    # all three picked, the hidden one current
    page.evaluate(f"window.app.setSelectedLayersByIds({ids}, {ids[1]})")
    assert settled(page, lambda: page.evaluate("document.getElementById('s3d-screen-name').textContent"),
                   lambda v: v == '2 screens') == '2 screens'
    assert field(page, 'z') == '0.00' and placeholder(page, 'z') == '', 'the hidden one made Z read Mixed'
    start = history_len(page)
    type_field(page, 's3d-z', '6')
    assert figures(page, [ids[0], ids[2]], 'z') == [pytest.approx(6 * FT)] * 2
    assert stored(page, ids[1])['z'] == pytest.approx(3 * FT), 'the hidden pick took the figure'
    assert history_len(page) == start + 1
    # picked on its own, hidden, it is edited as before
    page.evaluate(f"window.app.setSelectedLayersByIds([{ids[1]}], {ids[1]})")
    page.wait_for_timeout(300)
    type_field(page, 's3d-z', '4')
    assert stored(page, ids[1])['z'] == pytest.approx(4 * FT)
    assert figures(page, [ids[0], ids[2]], 'z') == [pytest.approx(6 * FT)] * 2
    assert page.errors == []

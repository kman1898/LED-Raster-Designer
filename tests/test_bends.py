"""Bends at picked seams on the Header/Footer tab, and every wall's angles
on paper (owner, 2026-12-22: "i want to be able to put a degree change on a
panel in specific spots ... and have it represented on the header/footer.
same with when i do a curved wall. so the binder is accurate").

What is held here:
- A bend is one seam set to one of the panel's lock positions, - turns the
  pixels closer together, + farther apart (app-bends.js). One undo step each; saved, back
  after a reload; copies keep them; a group edge to edge bends as one wall.
- A bar never crosses a bend. Set under a bar, the bars move: Auto's are
  laid again on each side, and of bars laid by hand only the one in the way
  is replaced. Sizes that cannot do it refuse, and nothing changes.
- The drawing shows the angle at every seam that bends, bent by hand or by
  the Curve, clear of the bars and of each other, on the tab and in the
  binder, with a view from above and a line for the crew. A flat wall's
  sheet carries none of it.
- The 3D tab and Export OBJ build the bends.

Run locally:
    python -m pytest tests/test_bends.py -n 4 --dist loadfile
"""
import math
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from conftest import settled, open_app  # noqa: E402
from test_binder_sheet_bounds import _opts  # noqa: E402
from test_corners import OBJ_FILES_JS, open_3d, plan_turns, read_obj, reset, s3d_quads, served  # noqa: E402
from test_curve_obj import act, group_two, history_len, idle, layer, open_rigging, toast_says  # noqa: E402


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


WALL = {'name': 'WALL', 'columns': 12, 'rows': 4, 'offset_x': 200, 'offset_y': 400, 'extra': {'riggingSizes': [1, 2]}}
LEFT = {'name': 'LEFT', 'columns': 6, 'rows': 4, 'offset_x': 100, 'offset_y': 300, 'extra': {'riggingSizes': [1, 2]}}
RIGHT = dict(LEFT, name='RIGHT', offset_x=100 + 6 * 128)


def start(page, specs=(WALL,), group=False):
    """The screens alone in the show, on the Header/Footer tab, on Auto."""
    page.evaluate("() => { const h = document.getElementById('app-toast-host'); if (h) h.innerHTML = ''; }")
    ids = reset(page, specs)
    if group:
        group_two(page, ids)
    open_rigging(page)
    page.evaluate("() => { if (window.app._riggingToolNow() === 'custom') window.app.setRiggingTool('auto'); }")
    page.evaluate(f"window.app.setSelectedLayersByIds([{ids[0]}], {ids[0]})")
    return ids


def auto(page):
    act(page, lambda: page.click('#rigging-tool-picker [data-tool="auto"]'))


def put(page, layer_id, fields):
    page.evaluate("""([id, fields]) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        Object.assign(l, fields); a.updateLayers([l], true, 'Test'); window.canvasRenderer.render(); }""", [layer_id, fields])
    idle(page)


def bend(page, layer_id, j, angle):
    ok = page.evaluate("([id, j, a]) => window.app.setRiggingBend(window.app.project.layers.find(l => l.id === id), j, a)",
                       [layer_id, j, angle])
    idle(page)
    return ok


def bends(page, layer_id):
    return layer(page, layer_id).get('riggingBends') or {}


def placed(lay, kind='rigging'):
    bars = lay.get(f'{kind}Bars') or []
    starts = lay.get(f'{kind}BarStarts')
    out, at = [], 0
    for i, n in enumerate(bars):
        s = starts[i] if starts else at
        out.append([s, n])
        at = s + n
    return out


def tags(page):
    """The angles on the drawing, left to right on the canvas, each with its
    box, and every bar's box."""
    return page.evaluate("""() => { const r = window.canvasRenderer; r.render();
        const box = (h) => { const m = h.f.inv.inverse(); const a = m.transformPoint(new DOMPoint(h.lx0, h.ly0));
            const b = m.transformPoint(new DOMPoint(h.lx1, h.ly1));
            return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)]; };
        return { tags: r._riggingTags.map(t => ({ j: t.j, layer: t.layerId, box: box(t) })).sort((p, q) => p.box[0] - q.box[0]),
                 bars: r._riggingHits.map(box) }; }""")


def apart(a, b):
    return a[2] <= b[0] + .01 or b[2] <= a[0] + .01 or a[3] <= b[1] + .01 or b[3] <= a[1] + .01


def clear_of_each_other(shown):
    boxes = [t['box'] for t in shown['tags']]
    for i, a in enumerate(boxes):
        assert all(apart(a, b) for b in boxes[i + 1:]), 'two angles overlap'
        assert all(apart(a, b) for b in shown['bars']), 'an angle sits on a bar'


SHEET_JS = """(o) => { const a = window.app; return a.planBinder(o)
    .map((p, i) => [p.sheetTitle || '', i]).filter(([t]) => /HEADER.FOOTER/.test(t))
    .map(([t, i]) => { const r = a.renderBinderPage(o, i); return { title: t, texts: r.texts, map: r.mapTexts }; }); }"""


def sheets(page, **kw):
    return page.evaluate(SHEET_JS, _opts(**kw))


def crew(sheet):
    """The crew's words on a sheet, its lines put together again."""
    words = ' '.join(sheet['texts']).replace('\u00a0', ' ')
    return words[words.index('Lock '):] if 'Lock ' in words else ''


# ── setting one ──────────────────────────────────────────────────────────

def test_add_bend_a_seam_and_an_angle_bends_the_wall_in_one_step(page):
    ids = start(page)
    auto(page)
    n = history_len(page)
    assert page.inner_text('#rigging-bend-add') == 'Add angle'
    page.click('#rigging-bend-add')
    assert 'Click the seam' in page.inner_text('#rigging-bend-note')
    spot = page.evaluate("""() => { const r = window.canvasRenderer, l = window.app.project.layers[0];
        const c = r.canvas.getBoundingClientRect();
        return [c.left + r.panX + (l.offset_x + 3 * 128 + 9) * r.zoom, c.top + r.panY + (l.offset_y + 200) * r.zoom]; }""")
    page.mouse.move(*spot)
    assert settled(page, lambda: page.inner_text('#rigging-bend-note'), lambda t: 'panels 3 and 4' in t), 'the seam is not named'
    page.mouse.click(*spot)
    page.wait_for_selector('#rigging-bend-pop:not([hidden])')
    # only the panel's lock positions, both ways, and flat
    offered = page.eval_on_selector_all('#rigging-bend-pop [data-bend-angle]', 'els => els.map(e => Number(e.dataset.bendAngle))')
    assert offered == [2.5, 5, 7.5, 10, -2.5, -5, -7.5, -10, 0]
    assert history_len(page) == n
    page.click('#rigging-bend-pop [data-bend-angle="5"]')
    idle(page)
    assert bends(page, ids[0]) == {'2': 5}
    assert history_len(page) == n + 1
    assert page.is_hidden('#rigging-bend-pop')
    assert page.inner_text('#rigging-bend-head') == 'Lock 1 joint at -5°. - turns the pixels closer together; + turns them farther apart.'
    assert page.locator('#rigging-bend-plan svg [data-bend-dot]').count() == 1
    # its row changes it, the × takes it off, one step each
    page.click('#rigging-bend-list [data-bend="2"]')
    page.click('#rigging-bend-pop [data-bend-angle="-10"]')
    idle(page)
    assert bends(page, ids[0]) == {'2': -10} and history_len(page) == n + 2
    page.click('#rigging-bend-list [data-bend-remove="2"]')
    idle(page)
    assert bends(page, ids[0]) == {} and history_len(page) == n + 3
    page.evaluate('window.app.undo()')
    assert settled(page, lambda: bends(page, ids[0]), lambda b: b == {'2': -10}) == {'2': -10}
    page.evaluate('window.app.undo()')
    assert settled(page, lambda: bends(page, ids[0]), lambda b: b == {'2': 5}) == {'2': 5}
    page.evaluate('window.app.undo()')
    assert settled(page, lambda: bends(page, ids[0]), lambda b: not b) == {}
    assert page.errors == []


def test_esc_calls_off_the_pick_and_a_click_on_an_angle_changes_it(page):
    ids = start(page)
    auto(page)
    page.click('#rigging-bend-add')
    page.keyboard.press('Escape')
    assert page.inner_text('#rigging-bend-add') == 'Add angle'
    bend(page, ids[0], 5, 5)
    t = tags(page)['tags'][0]
    at = page.evaluate("""([x0, y0, x1, y1]) => { const c = window.canvasRenderer.canvas.getBoundingClientRect();
        return [c.left + (x0 + x1) / 2, c.top + (y0 + y1) / 2]; }""", t['box'])
    page.mouse.click(*at)
    page.wait_for_selector('#rigging-bend-pop:not([hidden])')
    assert page.locator('#rigging-bend-pop [data-bend-angle="5"].active').count() == 1
    page.keyboard.press('Escape')
    assert page.is_hidden('#rigging-bend-pop')
    assert bends(page, ids[0]) == {'5': 5}
    assert page.errors == []


def test_bends_are_saved_and_back_after_a_reload_and_a_copy_keeps_them(page):
    ids = start(page)
    auto(page)
    assert bend(page, ids[0], 2, 5) and bend(page, ids[0], 8, -7.5)
    want = {'2': 5, '8': -7.5}
    assert settled(page, lambda: served(page, ids[0]).get('riggingBends'), lambda b: b == want) == want
    open_app(page)
    assert bends(page, ids[0]) == want
    page.evaluate("async (id) => { const a = window.app; await a.duplicateLayer(a.project.layers.find(l => l.id === id)); }", ids[0])
    copy = settled(page, lambda: page.evaluate("(id) => (window.app.project.layers.find(l => l.id !== id) || {}).riggingBends", ids[0]),
                   lambda b: b == want)
    assert copy == want
    # a panel preset carries them, as it does the Curve's settings
    assert page.evaluate("() => window.app.serializeLayerAsPreset(window.app.project.layers[0]).riggingBends") == want
    assert page.errors == []


def test_a_bend_refuses_a_lock_an_angle_off_the_list_a_corner_and_a_curve(page):
    ids = start(page)
    auto(page)
    n = history_len(page)
    # an angle the panel does not lock at
    assert bend(page, ids[0], 2, 6) is False
    assert toast_says(page, 'does not lock at -6°')
    # a locked screen
    page.evaluate("(id) => { window.app.project.layers.find(l => l.id === id).locked = true; }", ids[0])
    was = layer(page, ids[0])
    assert bend(page, ids[0], 2, 5) is False
    page.click('#rigging-bend-add')
    assert page.inner_text('#rigging-bend-add') == 'Add angle'
    assert toast_says(page, 'locked')
    assert layer(page, ids[0]) == was and history_len(page) == n
    page.evaluate("(id) => { window.app.project.layers.find(l => l.id === id).locked = false; }", ids[0])
    # a corner's seam
    put(page, ids[0], {'riggingCorners': [{'at': 6.5, 'angle': 90, 'side': 'interior'}]})
    assert bend(page, ids[0], 5, 5) is False
    assert toast_says(page, 'a corner takes no bend')
    put(page, ids[0], {'riggingCorners': []})
    # the Curve sets every joint of its wall, and the bends wait for it
    assert bend(page, ids[0], 2, 5)
    act(page, lambda: page.check('#rigging-curve-on'))
    assert bend(page, ids[0], 4, 5) is False
    assert toast_says(page, 'The Curve sets every joint')
    assert page.is_hidden('#rigging-bend-add')
    assert 'comes back when it goes off' in page.inner_text('#rigging-bend-note')
    act(page, lambda: page.uncheck('#rigging-curve-on'))
    assert bends(page, ids[0]) == {'2': 5}
    assert [t['j'] for t in tags(page)['tags']] == [2]
    assert page.errors == []


def test_a_panel_with_no_lock_positions_says_so_and_opens_their_list(page):
    ids = start(page)
    page.evaluate("() => { const a = window.app; a.project.panelCurveLocks = {}; a.refreshRiggingPanel(); }")
    page.click('#rigging-bend-add')
    assert page.inner_text('#rigging-bend-add') == 'Add angle'
    assert toast_says(page, 'lock positions')
    assert page.is_visible('#rigging-curve-lock-input')
    assert bends(page, ids[0]) == {}
    page.evaluate("() => window.app.closeCurveLockEditor()")
    assert page.errors == []


# ── the bars make way ────────────────────────────────────────────────────

def test_auto_lays_the_bars_again_on_each_side_of_a_bend(page):
    ids = start(page)
    auto(page)
    assert placed(layer(page, ids[0])) == [[i, 2] for i in range(0, 12, 2)]
    n = history_len(page)
    assert bend(page, ids[0], 4, 5)
    bars = placed(layer(page, ids[0]))
    assert sum(s for _, s in bars) == 12 and not any(a < 5 < a + s for a, s in bars), bars
    assert not layer(page, ids[0]).get('riggingCustom')
    assert history_len(page) == n + 1
    assert toast_says(page, 'The bars moved so two meet after panel 5')
    # Auto again keeps two bars meeting there
    auto(page)
    assert not any(a < 5 < a + s for a, s in placed(layer(page, ids[0])))
    # taken off, Auto's own row again
    assert bend(page, ids[0], 4, 0)
    assert placed(layer(page, ids[0])) == [[i, 2] for i in range(0, 12, 2)]
    assert page.errors == []


def test_only_the_hand_laid_bar_in_the_way_is_replaced(page):
    ids = start(page)
    put(page, ids[0], {'riggingBars': [2, 1, 2, 2], 'riggingBarStarts': [0, 3, 6, 10], 'riggingCustom': True,
                       'riggingSizes': [1, 2]})
    assert placed(layer(page, ids[0])) == [[0, 2], [3, 1], [6, 2], [10, 2]]
    assert bend(page, ids[0], 6, 5)
    lay = layer(page, ids[0])
    assert placed(lay) == [[0, 2], [3, 1], [6, 1], [7, 1], [10, 2]] and lay['riggingCustom'] is True
    # a seam no bar crosses moves none
    assert bend(page, ids[0], 1, 5)
    assert placed(layer(page, ids[0])) == placed(lay)
    # and no bar is laid by hand over a bend
    was = layer(page, ids[0])
    assert page.evaluate("""(id) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        const row = a.riggingRow(l, 'header'); return a.riggingBendCovers(row, [{ start: 6, size: 2 }]); }""", ids[0]) is True
    assert toast_says(page, 'would run across the -5° bend after panel 7')
    assert layer(page, ids[0]) == was
    assert page.errors == []


def test_sizes_that_cannot_make_way_refuse_and_change_nothing(page):
    ids = start(page, [dict(WALL, extra={'riggingSizes': [2]})])
    auto(page)
    was, n = layer(page, ids[0]), history_len(page)
    assert bend(page, ids[0], 4, 5) is False
    assert toast_says(page, 'Turn on more sizes, then set the bend again. Nothing was changed.')
    assert layer(page, ids[0]) == was and history_len(page) == n
    # a seam where two bars meet already is fine
    assert bend(page, ids[0], 3, 5)
    assert placed(layer(page, ids[0])) == placed(was)
    assert page.errors == []


# ── groups ───────────────────────────────────────────────────────────────

def test_a_group_edge_to_edge_bends_as_one_wall_its_seam_too(page):
    ids = start(page, [LEFT, RIGHT], group=True)
    auto(page)
    assert bend(page, ids[0], 5, 5) and bend(page, ids[1], 8, -5)
    assert bends(page, ids[0]) == {'5': 5} and bends(page, ids[1]) == {'2': -5}
    row = page.evaluate("""(id) => { const a = window.app; const w = a.riggingBentWall(a.project.layers.find(l => l.id === id));
        return { angles: w.angles, line: a.riggingCrewLine(w), right: a.riggingCrewLine(w, a.project.layers[1]) }; }""", ids[0])
    assert row['angles'] == [0, 0, 0, 0, 0, 5, 0, 0, -5, 0, 0]
    assert row['line'] == ('Lock 1 joint at -5° (after panel 6) '
                           'and 1 at +5° (after panel 9). - turns the pixels closer together; + turns them farther apart.')
    assert '(before panel 1)' in row['right'] and '(after panel 3)' in row['right']
    assert sorted(t['j'] for t in tags(page)['tags']) == [5, 8]
    # a copy of the left screen alone has no seam beside it to bend
    assert page.evaluate("() => window.app.riggingBendsAlone(window.app.project.layers[0])") == {}
    # pulled apart, the seam's bend is out of the way; its own stays
    page.evaluate("""() => { const l = window.app.project.layers[1]; l.offset_x += 256;
        l.panels.forEach(p => { p.x += 256; });
        if (l.showOffsetX != null) l.showOffsetX += 256; }""")
    own = page.evaluate("() => window.app.riggingBendList(window.app._curveRow(window.app.project.layers[0]))")
    assert 5 not in own, own
    assert page.evaluate("() => window.app.riggingBendList(window.app._curveRow(window.app.project.layers[1]))").count(-5) == 1
    assert page.errors == []


def test_a_stacked_group_bends_down_its_whole_height_with_the_angles_at_the_bars(page):
    top = {'name': 'TOP', 'columns': 8, 'rows': 2, 'offset_x': 100, 'offset_y': 300, 'extra': {'riggingSizes': [1, 2]}}
    low = {'name': 'LOW L', 'columns': 4, 'rows': 2, 'offset_x': 100, 'offset_y': 556}
    ids = start(page, [top, low, dict(low, name='LOW R', offset_x=100 + 4 * 128)], group=True)
    auto(page)
    assert bend(page, ids[0], 1, 5) and bend(page, ids[0], 4, 5)
    assert [bends(page, i) for i in ids] == [{'1': 5, '4': 5}, {'1': 5}, {'0': 5}]
    shown = tags(page)
    assert [(t['j'], t['layer']) for t in shown['tags']] == [(1, ids[0]), (4, ids[0])]
    clear_of_each_other(shown)
    assert page.errors == []


# ── the angles on the drawing ────────────────────────────────────────────

def test_the_angles_sit_at_their_seams_clear_of_the_bars_and_turn_with_rear(page):
    ids = start(page)
    auto(page)
    for j, a in ((1, 5), (3, 10), (7, -5)):
        assert bend(page, ids[0], j, a)
    shown = tags(page)
    assert [t['j'] for t in shown['tags']] == [1, 3, 7]
    clear_of_each_other(shown)
    edge = page.evaluate("""() => { const r = window.canvasRenderer, l = window.app.project.layers[0];
        return [r.panX + l.offset_x * r.zoom, 128 * r.zoom]; }""")
    for t in shown['tags']:
        middle = (t['box'][0] + t['box'][2]) / 2
        assert middle == pytest.approx(edge[0] + (t['j'] + 1) * edge[1], abs=1.5)
    # every seam of a long wall, both ways: still none on another
    put(page, ids[0], {'riggingBends': {str(j): (5 if j % 2 else -2.5) for j in range(11)}, 'riggingBars': [1] * 12,
                       'riggingBarStarts': None})
    shown = tags(page)
    assert len(shown['tags']) == 11
    clear_of_each_other(shown)
    assert page.errors == []


def test_a_wall_with_no_bars_still_shows_its_angles(page):
    ids = start(page)
    assert bend(page, ids[0], 5, 5)
    shown = tags(page)
    assert [t['j'] for t in shown['tags']] == [5] and shown['bars'] == []
    out = sheets(page)
    assert len(out) == 1 and out[0]['map'].count('-5°') == 1
    assert crew(out[0]).startswith('Lock 1 joint at -5° (after panel 6). - turns the pixels closer together; + turns them farther apart.')
    assert '..' not in crew(out[0])
    assert page.errors == []


def test_a_curved_wall_shows_the_angles_its_curve_locks(page):
    ids = start(page, [dict(WALL, extra={'riggingSizes': [1]})])
    act(page, lambda: page.check('#rigging-curve-on'))
    table = layer(page, ids[0])['stage3d']['jointsCol']
    want = sorted(int(j) for j, a in table.items() if a)
    assert want
    assert [t['j'] for t in tags(page)['tags']] == want
    out = sheets(page)
    assert len([w for w in out[0]['map'] if '°' in w]) == len(want)
    assert f'Lock {len(want)} joints at ' in crew(out[0])
    assert page.errors == []


# ── the binder ───────────────────────────────────────────────────────────

@pytest.mark.parametrize('kw', [{}, {'view': 'rear'}, {'mode': 'simple'}, {'mode': 'simple', 'view': 'rear'}])
def test_the_sheet_prints_the_angles_a_view_from_above_and_the_crew_line(page, kw):
    ids = start(page)
    auto(page)
    flat = sheets(page, **kw)
    assert len(flat) == 1
    words = ' '.join(flat[0]['texts'] + flat[0]['map'])
    assert '°' not in words and 'Lock ' not in words and 'from above' not in words.lower() and 'Audience' not in words
    for j, a in ((2, 5), (5, 5), (8, 5), (10, 2.5)):
        assert bend(page, ids[0], j, a)
    out = sheets(page, **kw)
    assert len(out) == 1
    assert sorted(w for w in out[0]['map'] if '°' in w) == ['-2.5°', '-5°', '-5°', '-5°']
    assert crew(out[0]).startswith('Lock 3 joints at -5° (after panels 3, 6 and 9) and 1 at -2.5° (after panel 11). - turns the pixels closer together; + turns them farther apart.')
    assert '..' not in crew(out[0])
    assert 'Audience' in out[0]['texts']
    assert page.errors == []


def test_the_crew_line_in_words(page):
    say = lambda bends, opts=None: page.evaluate(
        "([b, o]) => window.riggingBendMath.bendCrewLine(b.map(([a, p]) => ({ a, p })), o)", [bends, opts or {}])
    assert say([]) == ''
    assert say([[5, 3], [5, 6], [5, 9]]) == 'Lock 3 joints at -5°. - turns the pixels closer together; + turns them farther apart.'
    assert say([[5, 3], [2.5, 6], [5, 9]], {'where': True}) == 'Lock 2 joints at -5° (after panels 3 and 9) and 1 at -2.5° (after panel 6). - turns the pixels closer together; + turns them farther apart.'
    assert say([[-5, 3]]) == 'Lock 1 joint at +5°. - turns the pixels closer together; + turns them farther apart.'
    assert say([[5, 1], [-5, 2]]) == 'Lock 1 joint at -5° and 1 at +5°. - turns the pixels closer together; + turns them farther apart.'
    # too many to name
    assert say([[5, p] for p in range(1, 12)], {'where': True}) == 'Lock 11 joints at -5°. - turns the pixels closer together; + turns them farther apart.'


# ── 3D and the OBJ ───────────────────────────────────────────────────────

def test_the_3d_tab_and_the_obj_build_the_bends(page):
    ids = start(page)
    auto(page)
    assert bend(page, ids[0], 2, 10) and bend(page, ids[0], 7, -5)
    want = [0, 0, 10, 0, 0, 0, 0, -5, 0, 0, 0]
    quads = page.evaluate("""async (id) => { const m = await import('/static/js/app-stage3d.js');
        const l = window.app.project.layers.find(x => x.id === id);
        return m.s3dBuild(l, window.app._s3dPlacementOf(l)).quads.map(q => ({ row: q.row, col: q.col, bl: q.bl, br: q.br })); }""", ids[0])
    assert [round(t, 3) for t in plan_turns(quads, 0)[1]] == want
    open_3d(page, 1)
    assert len(settled(page, lambda: s3d_quads(page, ids[0]), lambda q: q and len(q) == 48)) == 48
    files = page.evaluate(OBJ_FILES_JS, 'Test Show')
    obj = read_obj(next(t for f, t in files.items() if f.endswith('.obj')))
    base = min(v[1] for v in obj['v'])
    edges = [(obj['v'][f[0][0] - 1], obj['v'][f[1][0] - 1]) for f in obj['objects'][0]['faces']]
    edges = sorted(((a, b) for a, b in edges if abs(a[1] - base) < 1e-6 and abs(b[1] - base) < 1e-6), key=lambda e: e[0][0])
    heads = [math.degrees(math.atan2(b[2] - a[2], b[0] - a[0])) for a, b in edges]
    assert [round(q - p, 3) + 0 for p, q in zip(heads, heads[1:])] == want
    assert page.errors == []


def test_a_show_without_bends_opens_and_looks_with_nothing_written(page):
    ids = start(page, [LEFT, RIGHT])
    before = {i: served(page, i) for i in ids}
    assert all('riggingBends' not in l for l in before.values())
    open_app(page)
    n = history_len(page)
    open_rigging(page)
    for i in ids:
        page.evaluate(f"window.app.setSelectedLayersByIds([{i}], {i})")
    page.wait_for_timeout(300)
    open_3d(page, 2)
    assert {i: served(page, i) for i in ids} == before
    assert history_len(page) == n
    assert page.errors == []

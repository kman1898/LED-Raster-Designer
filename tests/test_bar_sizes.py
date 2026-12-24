"""Header and footer bars of any size (owner, 2026-12-23: "we need to be able
to add whatever sized header bars that we want. Some companies use 123456").

What is held here:
- The picker lists 1 to 6, 3 and up behind the +, and a box beside them adds
  any other whole number of panels: on the list for every screen of the show,
  lit, in Auto and in Custom. Anything else typed is refused, said why.
- The list is read off the show: a size switched off and laid nowhere goes.
- Nothing changes by itself: a show saved with a 5 or a 6 lit keeps its bars
  as saved until Auto is pressed.
- Every size works where 1 to 4 do: Auto, a group's seams, Custom, edges,
  corners, the Curve, bends, copies, Header and Footer, undo, 3D, the
  totals, the pull sheet and the binder.
- From 5 up a bar reads "Header Bar, 5 wide"; a pull sheet edit saved on the
  old "5-way" still finds its row.

Run locally:
    python -m pytest tests/test_bar_sizes.py -n 2 --dist loadfile
"""
import json

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_header_footer_custom import (  # noqa: E402,F401
    OPTS, _fields, _new_layer, COPY_PASTE, auto, bar_point, bars, clear_toasts, click_at, drag, lay, pg, pull_rig,
    redo, reopen, sel, steps, tab, toasts, total, undo, view, zone_point,
)


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def listed(p):
    """The sizes the picker offers, in order, and the ones lit."""
    return p.evaluate("""() => { const all = [...document.querySelectorAll('#rigging-size-picker [data-size]')];
        return { all: all.map(b => Number(b.dataset.size)),
                 lit: all.filter(b => b.classList.contains('active')).map(b => Number(b.dataset.size)) }; }""")


def open_more(p):
    if not p.locator('#rigging-size-extra').is_visible():
        p.locator('#rigging-size-more').click()


def type_size(p, text):
    open_more(p)
    box = p.locator('#rigging-size-other')
    box.fill(str(text))
    box.press('Enter')
    p.wait_for_timeout(300)


def pick(p, size):
    if size > 2:
        open_more(p)
    p.locator(f'#rigging-size-picker [data-size="{size}"]').click()
    p.wait_for_timeout(300)


def custom_tool(p):
    p.locator('#rigging-tool-picker [data-tool="custom"]').click()
    p.wait_for_timeout(150)


def put(p, name, fields):
    p.evaluate("""([id, f]) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        Object.assign(l, f); a.updateLayers([l], true, 'Test'); a.refreshRiggingPanel(); }""", [p.ids[name], fields])
    p.wait_for_timeout(300)


# ── The picker ───────────────────────────────────────────────────────────

def test_the_list_is_one_to_six_with_three_and_up_behind_the_plus(pg):
    p = pg
    tab(p)
    sel(p, 'A')
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6], 'lit': [1, 2]}
    assert not p.locator('#rigging-size-extra').is_visible()
    assert not p.locator('#rigging-size-other').is_visible()
    p.locator('#rigging-size-more').click()
    for n in (3, 4, 5, 6):
        assert p.locator(f'#rigging-size-picker [data-size="{n}"]').is_visible()
    assert p.locator('#rigging-size-other').is_visible()


def test_a_typed_size_joins_the_list_lit_on_every_screen_and_leaves_when_off(pg):
    p = pg
    tab(p)
    sel(p, 'A')
    n = steps(p)
    type_size(p, 8)
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6, 8], 'lit': [1, 2, 8]}
    assert lay(p, 'A', 'riggingSizes') == {'riggingSizes': [1, 2, 8]}
    assert steps(p) == n + 1
    assert p.locator('#rigging-size-other').input_value() == ''
    assert p.evaluate("() => (document.activeElement || {}).id || ''") != 'rigging-size-other'
    # typed again it stays lit
    type_size(p, 8)
    assert listed(p)['lit'] == [1, 2, 8] and steps(p) == n + 1
    # offered, unlit, on another screen, which it does not change
    sel(p, 'PL')
    open_more(p)
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6, 8], 'lit': [1, 2]}
    assert not lay(p, 'PL', 'riggingSizes')['riggingSizes']
    # there after a reload
    ids = p.ids
    reopen(p)
    p.ids = ids
    tab(p)
    sel(p, 'PL')
    assert listed(p)['all'] == [1, 2, 3, 4, 5, 6, 8]
    # switched off with no wall carrying one, it leaves the list
    sel(p, 'A')
    pick(p, 8)
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6], 'lit': [1, 2]}


def test_a_size_from_the_list_typed_lights_it(pg):
    p = pg
    tab(p)
    sel(p, 'A')
    type_size(p, ' 5 ')
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6], 'lit': [1, 2, 5]}


@pytest.mark.parametrize('typed, said', [
    ('0', 'Type a whole number of panels, 1 or more, like 8.'),
    ('2.5', 'Type a whole number of panels, 1 or more, like 8.'),
    ('-3', 'Type a whole number of panels, 1 or more, like 8.'),
    ('six', 'Type a whole number of panels, 1 or more, like 8.'),
    ('501', 'A wall is up to 500 panels across, so a bar cannot be wider. Type a smaller number.'),
])
def test_anything_but_a_whole_number_of_panels_is_refused_and_said(pg, typed, said):
    p = pg
    tab(p)
    sel(p, 'A')
    n = steps(p)
    clear_toasts(p)
    type_size(p, typed)
    assert [t for t in toasts(p) if said in t], toasts(p)
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6], 'lit': [1, 2]} and steps(p) == n
    # what was typed stays to be fixed, and leaving the box lets it go, said once
    assert p.locator('#rigging-size-other').input_value() == typed
    clear_toasts(p)
    p.locator('#rigging-size-other').blur()
    assert p.locator('#rigging-size-other').input_value() == '' and not toasts(p)


def test_a_locked_screen_takes_no_size(pg):
    p = pg
    tab(p)
    sel(p, 'A')
    p.evaluate("() => window.app.setLockOnSelected(true)")
    p.wait_for_timeout(200)
    clear_toasts(p)
    type_size(p, 8)
    assert any('A is locked' in t for t in toasts(p)), toasts(p)
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6], 'lit': [1, 2]}


def test_a_size_typed_in_custom_is_the_one_laid_and_stays_on_the_list(pg):
    p = pg
    tab(p)
    view(p)
    sel(p, 'A')
    custom_tool(p)
    n = steps(p)
    type_size(p, 9)
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6, 9], 'lit': [9]} and steps(p) == n
    hint = p.locator('#rigging-custom-hint').text_content()
    assert 'to drop a 9 wide bar, or drag' in hint, hint
    pick(p, 2)
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6, 9], 'lit': [2]}
    pick(p, 9)
    click_at(p, zone_point(p, 'A', 1))
    assert bars(p, 'A') == [[1, 9]]
    # Auto lists it, off, and lays what it laid before
    p.evaluate("() => window.app.setRiggingTool('auto')")
    assert listed(p) == {'all': [1, 2, 3, 4, 5, 6, 9], 'lit': [1, 2]}


# ── Nothing changes by itself ────────────────────────────────────────────

@pytest.mark.parametrize('rotation', [0, 90])
def test_a_show_saved_with_a_lit_five_keeps_its_bars_until_auto(pg, rotation):
    p = pg
    # as an older show saved it: a 6 lit, never used, doubles laid (and on a
    # turned wall, laid across its rows as those shows did)
    laid = [2] * 6 if not rotation else [2] * 3
    doc = p.evaluate("""([id, laid, rot]) => { const pr = JSON.parse(JSON.stringify(window.app.project));
        const l = pr.layers.find(x => x.id === id);
        l.riggingSizes = [2, 5, 6]; l.riggingBars = laid; l.rotation = rot; return pr; }""", [p.ids['A'], laid, rotation])
    p.evaluate("""async (doc) => {
        const a = window.app;
        await fetch('/api/project', { method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(doc) });
        a.project = await (await fetch('/api/project')).json();
        a.riggingRelayTurnedOnOpen();
        a.resetHistory('Initial State'); a.updateUI(); }""", doc)
    tab(p)
    sel(p, 'A')
    assert [n for _s, n in bars(p, 'A')] == laid
    assert listed(p)['lit'] == [2, 5, 6]
    p.locator('#rigging-tool-picker [data-tool="auto"]').click()
    p.wait_for_timeout(300)
    assert bars(p, 'A') == [[0, 6], [6, 6]]


# ── Laying them ──────────────────────────────────────────────────────────

def test_auto_lays_the_fewest_across_a_wall_and_a_groups_seams(pg):
    p = pg
    tab(p)
    sel(p, 'A')
    pick(p, 6)
    p.locator('#rigging-tool-picker [data-tool="auto"]').click()
    p.wait_for_timeout(300)
    assert bars(p, 'A') == [[0, 6], [6, 6]]
    assert p.locator('#rigging-total-breakdown').text_content() == '6 wide: 2'
    # 9 + 18 + 9: 36 panels with a typed 8 and quads, a mirror across the seams
    sel(p, 'TL')
    p.evaluate("""() => { const a = window.app;
        a._riggingWithGroups(a._riggingScreens()).forEach(l => { l.riggingSizes = [4, 8]; }); a.refreshRiggingPanel(); }""")
    p.locator('#rigging-tool-picker [data-tool="auto"]').click()
    p.wait_for_timeout(300)
    assert bars(p, 'TL') == [[0, 8], [8, 8]]
    assert bars(p, 'TM') == [[7, 4], [11, 8]] and bars(p, 'TR') == [[1, 8]]
    # a relay from the sizes: the wall's bars follow a size switched on
    sel(p, 'A')
    type_size(p, 12)
    assert bars(p, 'A') == [[0, 12]]
    undo(p)
    assert bars(p, 'A') == [[0, 6], [6, 6]] and listed(p)['all'][-1] == 8
    redo(p)
    assert bars(p, 'A') == [[0, 12]] and listed(p)['all'][-1] == 12


def test_custom_lays_drags_moves_and_trades_sixes(pg):
    p = pg
    tab(p)
    view(p)
    sel(p, 'A')
    custom_tool(p)
    pick(p, 6)
    drag(p, zone_point(p, 'A', 0), zone_point(p, 'A', 11))
    assert bars(p, 'A') == [[0, 6], [6, 6]]
    # a click near the end pulls the bar in to the wall's edge
    pick(p, 5)
    click_at(p, zone_point(p, 'A', 10, edge='outer'))
    assert bars(p, 'A') == [[0, 6], [7, 5]]
    undo(p)
    # the edge between two bars: a panel goes over, both still on the list
    pick(p, 4)
    drag(p, zone_point(p, 'A', 0, edge='outer'), zone_point(p, 'A', 11, edge='outer'))
    assert bars(p, 'A') == [[0, 4], [4, 4], [8, 4]]
    edge = p.evaluate("""(id) => { const r = window.canvasRenderer; r.render(); const e = r._riggingEdges.find(x => x.layerId === id);
        const b = r.canvas.getBoundingClientRect(); return { x: b.left + e.x, y: b.top + (e.y0 + e.y1) / 2, u: e.unitPx }; }""",
                      p.ids['A'])
    drag(p, edge, {'x': edge['x'] + 2 * edge['u'], 'y': edge['y']})
    assert bars(p, 'A') == [[0, 6], [6, 2], [8, 4]]
    # its middle past the double: a move
    pt = bar_point(p, 'A', 0)
    drag(p, pt, {'x': pt['x'] + 2 * edge['u'], 'y': pt['y']})
    assert bars(p, 'A') == [[0, 2], [2, 6], [8, 4]]
    # Remove Bar on the menu names it
    pt = bar_point(p, 'A', 1)
    p.mouse.click(pt['x'], pt['y'], button='right')
    p.wait_for_timeout(200)
    item = p.locator('#context-menu [data-action="rigging-remove-bar"]')
    assert item.is_visible()
    item.click()
    p.wait_for_timeout(250)
    assert bars(p, 'A') == [[0, 2], [8, 4]]


def test_a_wide_bar_across_a_seam_header_to_footer_and_copies(pg):
    p = pg
    tab(p)
    view(p)
    sel(p, 'PL')
    custom_tool(p)
    pick(p, 6)
    drag(p, zone_point(p, 'PL', 8), zone_point(p, 'PR', 4))
    assert bars(p, 'PL') == [[8, 6]] and bars(p, 'PR') == []
    p.locator('.rigging-mode-btn[data-mode="footer"]').click()
    p.wait_for_timeout(300)
    assert bars(p, 'PL', 'footer') == [[8, 6]] and bars(p, 'PL') == []
    assert pull_rig(p) == [['Footer Bar, 6 wide', 1]] and total(p, 'footer') == 1
    # each member's sheet says it runs on, with the right article
    p.evaluate("""([id]) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        l.riggingFooterBars = [8]; l.riggingFooterBarStarts = [8]; }""", [p.ids['PL']])
    out = p.evaluate("""(o) => { const a = window.app; a.project.groupNameDisplayByView = { rigging: 'screens' };
        const plan = a.planBinder(o); const i = plan.findIndex(x => x.title === 'PL - Header/Footer - Front View');
        return a.renderBinderPage(o, i).texts; }""", OPTS)
    assert 'An 8 wide footer bar runs from PL onto PR. It is counted on PL.' in out, out
    # a copy of a screen on its own keeps every bar
    put(p, 'A', {'riggingBars': [6, 6], 'riggingSizes': [6]})
    sel(p, 'A')
    f = _fields(p, _new_layer(p, COPY_PASTE))
    assert (f['bars'], f['starts'], f['misfit']) == ([6, 6], None, 0), f


def test_a_wall_made_narrower_says_its_sixes_no_longer_fit(pg):
    p = pg
    tab(p)
    auto(p, 'A', size=6)
    p.evaluate("""async (id) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        l.columns = 9; await a.updateLayers([l], true, 'Columns'); }""", p.ids['A'])
    p.wait_for_timeout(600)
    assert 'header bars cover 12 panels, the wall is 9' in p.locator('#rigging-fit-text').text_content()


# ── Bends, corners and the Curve ─────────────────────────────────────────

LOCKS = [-5, -3, 0, 3, 5]


def _locks(p):
    p.evaluate("""([id, locks]) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        a.setPanelCurveLocks(a.curveLockKey(l), locks); }""", [p.ids['A'], LOCKS])
    p.wait_for_timeout(300)


def _idle(p):
    p.wait_for_function("() => !window.app.riggingCurveBusy()", timeout=30000)
    p.evaluate("async () => { await window.app._layerSavesSettled(); }")
    p.wait_for_function("() => !window.app.riggingCurveBusy()", timeout=30000)


def test_a_bend_under_a_six_moves_the_bars_and_a_bar_across_one_is_refused(pg):
    p = pg
    tab(p)
    view(p)
    _locks(p)
    auto(p, 'A', size=6)
    ok = "([id, j, a]) => window.app.setRiggingBend(window.app.project.layers.find(l => l.id === id), j, a)"
    # only sixes: neither side of panel 8 can be made, and the words say so
    clear_toasts(p)
    assert p.evaluate(ok, [p.ids['A'], 7, 5]) is False
    assert any('(6 wide)' in t for t in toasts(p)), toasts(p)
    pick(p, 4)
    pick(p, 2)
    assert p.evaluate(ok, [p.ids['A'], 7, 5]) is True
    p.wait_for_timeout(300)
    assert bars(p, 'A') == [[0, 4], [4, 4], [8, 4]]
    # a six laid by hand stops at the bend
    custom_tool(p)
    pick(p, 6)
    drag(p, zone_point(p, 'A', 0, edge='outer'), zone_point(p, 'A', 11, edge='outer'))
    assert all(not (s <= 7 < s + n - 1) for s, n in bars(p, 'A')), bars(p, 'A')
    assert [2, 6] in bars(p, 'A') or [0, 6] in bars(p, 'A')


def test_a_corner_keeps_its_own_part_between_wide_bars(pg):
    p = pg
    tab(p)
    put(p, 'A', {'riggingCorners': [{'at': 6.5, 'angle': 90, 'side': 'interior'}], 'riggingSizes': [5]})
    auto(p, 'A')
    assert bars(p, 'A') == [[0, 5], [7, 5]]
    assert pull_rig(p) == [['Header Bar, 5 wide', 2], ['Header Bar, Corner (2 panel)', 1]]


def test_the_curve_lays_fives_and_sixes_and_bends_only_between_bars(pg):
    p = pg
    tab(p)
    _locks(p)
    sel(p, 'A')
    p.evaluate("""(id) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
        l.riggingSizes = [6]; l.riggingCurve = { entry: 'degrees', value: 6, on: false }; a.refreshRiggingPanel(); }""", p.ids['A'])
    p.check('#rigging-curve-on')
    _idle(p)
    assert bars(p, 'A') == [[0, 6], [6, 6]]
    joints = p.evaluate("(id) => window.app.project.layers.find(l => l.id === id).stage3d.jointsCol", p.ids['A'])
    assert [int(j) for j, a in joints.items() if a] == [5], joints
    # Ways to build it lists its builds
    assert p.locator('#rigging-curve-ways .rigging-curve-way').count() >= 1
    # a size typed on a curved wall lays the curve again from it
    type_size(p, 12)
    _idle(p)
    assert sum(n for _s, n in bars(p, 'A')) == 12


# ── On paper and in 3D ───────────────────────────────────────────────────

def test_the_names_on_the_pull_sheet_the_binder_and_the_old_edit(pg):
    p = pg
    tab(p)
    put(p, 'A', {'riggingBars': [5, 6, 1], 'riggingSizes': [1, 5, 6]})
    assert pull_rig(p) == [['Header Bar, 5 wide', 1], ['Header Bar, 6 wide', 1], ['Header Bar, Single', 1]]
    assert p.locator('#rigging-total-breakdown').text_content() == '6 wide: 1\n5 wide: 1\nSingle: 1'
    texts = p.evaluate("""(o) => { const a = window.app; const plan = a.planBinder(o);
        const i = plan.findIndex(x => x.title === 'A - Header/Footer - Front View');
        return a.renderBinderPage(o, i).texts; }""", OPTS)
    i = texts.index('Header Bar, 6 wide')
    assert texts[i + 1:i + 3] == ['6', '1'], texts
    # an edit saved on the bar's old name, dash or comma, is its row's
    for old in ('Header Bar, 5-way|EA', 'Header Bar - 5-way|EA'):
        p.evaluate("""([id, key]) => { const app = window.app; delete app.project.pullSheetEdits;
            const pos = app.buildPullList().positions.find(q => (q.layerIds || q.memberIds || []).includes(id) || q.layerId === id);
            app.project.pullSheetEdits = { positions: { [app.pullPositionKey(pos)]: {
                rows: [{ key, qty: 9 }], added: [] } } }; }""", [p.ids['A'], old])
        assert ['Header Bar, 5 wide', 9] in pull_rig(p), (old, pull_rig(p))
        assert p.evaluate("() => window.app.pullSheetStaleEdits()") == []


def test_3d_stands_each_bar_over_its_panels(pg):
    p = pg
    tab(p)
    auto(p, 'A', size=6)
    tab(p, '3d')
    d = None
    for _ in range(40):
        d = p.evaluate("() => window.app._s3dDebug()")
        if d['loaded'] and len(d['screens']) >= 8:
            break
        p.wait_for_timeout(250)
    row = next(s for s in d['screens'] if s['name'] == 'A')['bars'][0]
    assert row['bars'] == [6, 6] and row['starts'] == [0, 6] and row['slots'] == 12 and row['fits']


def test_a_two_digit_size_never_runs_past_its_bar(pg):
    """Zoomed all the way out, and where only one panel of the bar is over a
    screen on its own sheet, the number still fits; a one digit size is
    lettered as it always was."""
    p = pg
    tab(p)
    out = p.evaluate("""() => { const r = window.canvasRenderer; const ctx = r.ctx;
        const wide = (span, w, barH, style) => { const f = r._riggingSizeFont(span, w, barH, style);
            ctx.save(); ctx.font = `bold ${f}px sans-serif`; const t = ctx.measureText(String(span)).width; ctx.restore(); return t; };
        const out = [];
        for (const w of [8, 12, 20, 60, 200]) for (const min of [10, 40]) for (const n of [10, 12, 48, 120])
            out.push([n, w, min, wide(n, w, 96, { minFont: min })]);
        return { out, one: [8, 40].map(w => r._riggingSizeFont(6, w, 96, { minFont: 10 })) }; }""")
    assert all(t <= w for _n, w, _m, t in out['out']), json.dumps(out['out'])
    assert out['one'] == [10, 20]

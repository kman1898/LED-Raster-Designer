"""Show Look follows the Pixel Map until it is moved there, and Reset
Selected to Pixel Map resets every selected screen.

The owner's ruling: a screen's Show Look place starts as a copy of its
Pixel Map place and FOLLOWS it until the user sets it on Show Look itself.

A show came back with most of its screens on Show Look on a cascade
(+50, +50 a screen) that never followed their Pixel Map moves, though the
Show Look had never been opened. The cause (canvas-input.js): a Pixel Map
drag wrote the Show Look place on every mouse move, but the drop wrote
only the Pixel Map place. Whenever the release landed a few pixels from
the last move (a quick drop does), the two came apart, and "follows" was
read off the numbers being equal, so from then on the screen never
followed again. Every copy made of it carried its stale Show Look place
on, 50 px further each time. Now `showLookMoved` says whether a screen's
Show Look place was set on its own, written only by the Show Look moves
and cleared by the two resets; every other screen follows, whatever way
it was added or moved.

The owner's ruling on the buttons: "Reset selected screen to pixel map
and reset all should be the options." Reset Selected to Pixel Map (it read
Reset to Pixel Map Position) acts on every selected screen as one undo
step, a locked one refuses with the locked error, and the button is off,
saying why, when every selected screen already matches the Pixel Map.
Reset All to Pixel Map (it read Reset Entire Show Look) does every screen,
one undo step, a locked one refused the same way.

A show saved before the flag has only its numbers: a screen whose two
places are equal follows, and one whose Show Look place differs keeps it
(nothing says whether it was set on purpose). The private fixture is such
a show; it skips where the file is absent (CI).

The color check of the render log reads a cabinet at two points; a label
plate over BOTH (a small cabinet under its corner X, Y readout, its
name plate or its size block) was logged as a wrong color.
The points under a label plate the frame drew are now left out.

Run locally:
    python -m pytest tests/test_show_look_follows_pixel_map.py -v
"""

import json

import pytest
from conftest import open_app, private_fixture, private_fixture_missing, replaces_show, settled

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

SHOW_G = private_fixture('live-show-g.json', 'LRD_LIVE_SHOW_G_JSON')


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_first_run_done','1');"
                            "localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    body = json.dumps({'ok': False, 'cancelled': True})
    context.route('**/api/native-dialog/**',
                  lambda route: route.fulfill(status=200, content_type='application/json', body=body))
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)", timeout=20000)
    yield pg, errors
    context.close()


# A new show with `screens` ({name, columns, rows, offset_x, offset_y, ...})
# on its canvas, 100 x 100 px cabinets, built on the server through the
# add route (as + Add > Screen makes them), then the page reloads.
SHOW_JS = replaces_show("""async (screens) => {
    const send = (method, url, body) => fetch(url, { method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) });
    await send('POST', '/api/project/new');
    const p = await (await fetch('/api/project')).json();
    for (const l of p.layers) await send('DELETE', `/api/layer/${l.id}`);
    for (const s of screens) {
        await send('POST', '/api/layer/add', Object.assign({
            cabinet_width: 100, cabinet_height: 100 }, s));
    }
}""")

# A saved show put in place whole, as File > Open does.
LOAD_JS = replaces_show("""async (project) => {
    await fetch('/api/project', { method: 'PUT',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(project) });
}""")


def _reload(pg):
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)", timeout=20000)
    pg.evaluate("() => window.app._layerSavesSettled()")


def _show(pg, screens):
    pg.evaluate(SHOW_JS, screens)
    _reload(pg)
    return {n: i for n, i in pg.evaluate("""() => window.app.project.layers
        .filter(l => (l.type || 'screen') === 'screen').map(l => [l.name, l.id])""")}


def _view(pg, mode):
    pg.click(f'#view-tabs .view-tab[data-mode="{mode}"]')
    pg.wait_for_function(f"() => window.canvasRenderer.viewMode === '{mode}'")
    pg.evaluate("() => { window.canvasRenderer.fitToView(); window.canvasRenderer.render(); }")
    pg.wait_for_timeout(150)


def _select(pg, ids):
    pg.evaluate("""(ids) => { const a = window.app;
        a.setSelectedLayersByIds(ids, ids[ids.length - 1]); a.updateUI(); }""", ids)


# [offset_x, offset_y, showOffsetX, showOffsetY, showLookMoved] of every
# screen, on the page and on the server, once the page's saves are in.
PLACES_JS = """async () => {
    const a = window.app;
    await a._layerSavesSettled();
    const row = l => [l.offset_x, l.offset_y, l.showOffsetX, l.showOffsetY, l.showLookMoved];
    const served = (await (await fetch('/api/project')).json()).layers;
    const out = { page: {}, server: {} };
    a.project.layers.forEach(l => { out.page[l.name] = row(l); });
    served.forEach(l => { out.server[l.name] = row(l); });
    return out;
}"""


def _places(pg):
    return pg.evaluate(PLACES_JS)


def _follows(row):
    return row[0] == row[2] and row[1] == row[3] and row[4] is False


def _near(got, want):
    """A dragged place, to the pixel: a synthetic mouse event's client
    X, Y are whole pixels, so a world point can land one pixel off."""
    return len(got) == len(want) and all(abs(a - b) <= 1 for a, b in zip(got, want))


# A Shift+drag of screen `id` on the current view, in world pixels: the
# press at `start`, the last mouse move the canvas sees at `move`, the
# release at `drop`. A quick drop releases away from the last move the
# page handled (the browser hands moves over once a frame, the release at
# once); the canvas listens for moves and the window for the release.
DRAG_JS = """async ([id, start, move, drop]) => {
    const r = window.canvasRenderer, a = window.app;
    a.selectLayer(a.project.layers.find(x => x.id === id));
    const rect = r.canvas.getBoundingClientRect();
    const at = ([wx, wy]) => ({ clientX: rect.left + r.panX + wx * r.zoom,
                                clientY: rect.top + r.panY + wy * r.zoom });
    const fire = (type, p, target) => target.dispatchEvent(new MouseEvent(type, Object.assign({
        bubbles: true, cancelable: true, button: 0, buttons: type === 'mouseup' ? 0 : 1,
        shiftKey: true }, at(p))));
    fire('mousedown', start, r.canvas);
    fire('mousemove', move, r.canvas);
    fire('mouseup', drop, window);
    await a._layerSavesSettled();
}"""


def _drag(pg, layer_id, start, move, drop=None):
    pg.evaluate(DRAG_JS, [layer_id, start, move, drop or move])


def _no_snap(pg):
    pg.evaluate("() => { window.canvasRenderer.magneticSnap = false; }")


def test_the_server_settles_a_body_with_no_flag_by_what_it_says():
    """A script's PUT (no showLookMoved): a Pixel Map move of a screen that
    follows takes its Show Look along; a Show Look place named in the body
    sets it on its own; a screen set on its own stays so; the page's flag
    is taken at its word."""
    import app as app_module
    settle, place = app_module.settle_show_look, app_module.show_look_place

    def layer(**kw):
        out = {'offset_x': 0, 'offset_y': 0, 'showOffsetX': 0, 'showOffsetY': 0,
               'canvas_id': 'c1', 'showLookMoved': False}
        out.update(kw)
        return out

    moved = layer()
    before = place(moved)
    moved.update(offset_x=500, offset_y=40)
    settle(moved, {'offset_x': 500, 'offset_y': 40}, before)
    assert (moved['showOffsetX'], moved['showOffsetY'], moved['showLookMoved']) == (500, 40, False)

    named = layer()
    before = place(named)
    named.update(offset_x=777, showOffsetX=999)
    settle(named, {'offset_x': 777, 'showOffsetX': 999}, before)
    assert (named['showOffsetX'], named['showLookMoved']) == (999, True)

    own = layer(showOffsetX=300, showLookMoved=True)
    before = place(own)
    own.update(offset_x=50)
    settle(own, {'offset_x': 50}, before)
    assert (own['showOffsetX'], own['showLookMoved']) == (300, True)

    told = layer()
    before = place(told)
    told.update(offset_x=20, showOffsetX=5)
    settle(told, {'offset_x': 20, 'showOffsetX': 5, 'showLookMoved': False}, before)
    assert (told['showOffsetX'], told['showLookMoved']) == (20, False)

    # a show saved before the flag: a place that differs is kept
    old = {'offset_x': 0, 'offset_y': 0, 'showOffsetX': 2484, 'showOffsetY': 1420}
    assert app_module.show_look_own(old) is True
    assert app_module.show_look_own(dict(old, showOffsetX=0, showOffsetY=0)) is False


def test_a_quick_drop_on_the_pixel_map_keeps_show_look_following(page):
    """The drift itself: the release lands 37 px from the last move. The
    Show Look place lands with the Pixel Map place, and the next drag
    still takes it along."""
    pg, errors = page
    ids = _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0}])
    _view(pg, 'pixel-map')
    _no_snap(pg)
    _drag(pg, ids['A'], [100, 100], [400, 300], [437, 337])
    got = _places(pg)
    assert got['page']['A'][:2] == got['page']['A'][2:4], got
    assert _follows(got['server']['A']), got
    first = got['server']['A']
    _drag(pg, ids['A'], [500, 400], [900, 500])
    got = _places(pg)
    assert _follows(got['page']['A']) and _follows(got['server']['A']), got
    moved = [got['server']['A'][0] - first[0], got['server']['A'][1] - first[1]]
    assert abs(moved[0] - 400) <= 1 and abs(moved[1] - 100) <= 1, got
    assert errors == []


def test_every_add_path_follows_the_pixel_map(page):
    """+ Add > Screen, Duplicate, Copy and Paste, and a wall's Duplicate:
    each new screen follows its Pixel Map place, and keeps following when
    it is dragged, typed or centered there."""
    pg, errors = page
    ids = _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
                     {'name': 'B', 'columns': 2, 'rows': 2, 'offset_x': 300, 'offset_y': 0}])
    _view(pg, 'pixel-map')
    _no_snap(pg)
    made = pg.evaluate("""async (ids) => {
        const a = window.app;
        const find = id => a.project.layers.find(l => l.id === id);
        const fresh = () => a.project.layers[a.project.layers.length - 1].name;
        const out = {};
        await a.addLayer({ columns: 2, rows: 1, cabinet_width: 100, cabinet_height: 100 });
        out.added = fresh();
        await a.duplicateLayer(find(ids.A));
        out.duplicated = fresh();
        a.selectLayer(find(ids.B));
        a.copyLayer();
        const n = a.project.layers.length;
        a.pasteLayer();
        const t0 = Date.now();
        while (a.project.layers.length === n && Date.now() - t0 < 5000) await new Promise(r => setTimeout(r, 25));
        out.pasted = fresh();
        await a._layerSavesSettled();
        return out;
    }""", ids)
    got = _places(pg)
    for name in made.values():
        assert _follows(got['page'][name]) and _follows(got['server'][name]), (name, got)
    # dragged, typed, centered: each one's Show Look goes along
    new_ids = pg.evaluate("""(names) => names.map(n => window.app.project.layers.find(l => l.name === n).id)""",
                          list(made.values()))
    for lid in new_ids:
        _drag(pg, lid, [10, 10], [1010, 610], [1003, 604])
    pg.evaluate("""(id) => { const a = window.app;
        a.selectLayer(a.project.layers.find(l => l.id === id));
        const x = document.getElementById('offset-x'); x.value = '1500';
        x.dispatchEvent(new Event('change')); }""", new_ids[0])
    pg.evaluate("""(id) => { const a = window.app;
        a.selectLayer(a.project.layers.find(l => l.id === id)); a.centerLayersOnCanvas('y'); }""", new_ids[1])
    got = _places(pg)
    for name in made.values():
        assert _follows(got['page'][name]) and _follows(got['server'][name]), (name, got)
    assert got['server'][made['added']][0] == 1500, got
    assert errors == []


def test_a_wall_duplicate_follows_and_a_moved_screen_copies_its_own_place(page):
    pg, errors = page
    ids = _show(pg, [{'name': 'L', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
                     {'name': 'R', 'columns': 2, 'rows': 2, 'offset_x': 200, 'offset_y': 0},
                     {'name': 'S', 'columns': 1, 'rows': 1, 'offset_x': 800, 'offset_y': 0}])
    _view(pg, 'pixel-map')
    _no_snap(pg)
    pg.evaluate("""async (ids) => { const a = window.app;
        a.setSelectedLayersByIds([ids.L, ids.R], ids.R);
        await a.groupSelectedLayers(); await a._layerSavesSettled(); }""", ids)
    # S is set on its own on Show Look
    _view(pg, 'show-look')
    _drag(pg, ids['S'], [850, 50], [1250, 450])
    _view(pg, 'pixel-map')
    got = _places(pg)
    assert _near(got['server']['S'][2:4], [1200, 400]) and got['server']['S'][4] is True, got
    s_show = got['server']['S'][2:4]
    names = pg.evaluate("""async (ids) => { const a = window.app;
        const g = a.project.layers.find(l => l.id === ids.L).group_id;
        const before = new Set(a.project.layers.map(l => l.id));
        await a.duplicateGroup(g);
        await a.duplicateLayer(a.project.layers.find(l => l.id === ids.S));
        await a._layerSavesSettled();
        return a.project.layers.filter(l => !before.has(l.id)).map(l => l.name); }""", ids)
    assert len(names) == 3, names
    got = _places(pg)
    wall = [n for n in names if got['server'][n][4] is False]
    own = [n for n in names if n not in wall]
    assert len(wall) == 2 and all(_follows(got['server'][n]) for n in wall), got
    assert len(own) == 1 and got['server'][own[0]][2:] == [s_show[0] + 50, s_show[1] + 50, True], got
    # a Pixel Map move leaves a screen set on its own where it is on Show Look
    _drag(pg, ids['S'], [850, 50], [850, 650])
    got = _places(pg)
    assert _near(got['server']['S'][:2], [800, 600]) and got['server']['S'][2:] == s_show + [True], got
    assert errors == []


def test_undo_takes_a_followed_move_back_whole(page):
    pg, errors = page
    ids = _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0}])
    _view(pg, 'pixel-map')
    _no_snap(pg)
    _drag(pg, ids['A'], [100, 100], [600, 100], [611, 104])
    assert _follows(_places(pg)['server']['A'])
    pg.evaluate("() => window.app.undo()")
    got = settled(pg, lambda: _places(pg), lambda v: v['server']['A'][0] == 0)
    assert got['server']['A'] == [0, 0, 0, 0, False], got
    assert errors == []


RESET_STATE_JS = """() => { const b = document.getElementById('show-look-reset');
    return { disabled: b.disabled, tip: b.dataset.tooltip || b.getAttribute('data-tooltip') }; }"""


def test_the_show_look_tab_offers_the_two_resets(page):
    pg, errors = page
    _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0}])
    _view(pg, 'show-look')
    labels = pg.evaluate("""() => [...document.querySelectorAll('#show-look-reset, #show-look-reset-all')]
        .map(b => [b.id, b.textContent.trim(), b.dataset.tooltip])""")
    assert [l[:2] for l in labels] == [['show-look-reset', 'Reset Selected to Pixel Map'],
                                       ['show-look-reset-all', 'Reset All to Pixel Map']], labels
    assert labels[1][2].startswith('Reset All to Pixel Map, '), labels
    assert errors == []


def test_reset_selected_to_pixel_map_resets_every_selected_screen_in_one_step(page):
    pg, errors = page
    ids = _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
                     {'name': 'B', 'columns': 2, 'rows': 2, 'offset_x': 300, 'offset_y': 0},
                     {'name': 'C', 'columns': 2, 'rows': 2, 'offset_x': 600, 'offset_y': 0}])
    _view(pg, 'show-look')
    _no_snap(pg)
    _drag(pg, ids['B'], [350, 50], [350, 850])
    _drag(pg, ids['C'], [650, 50], [1250, 450])
    before = _places(pg)['server']
    assert before['B'][4] is True and before['C'][4] is True, before
    # A alone matches: the button is off and says why
    _select(pg, [ids['A']])
    state = pg.evaluate(RESET_STATE_JS)
    assert state['disabled'] is True, state
    assert 'already match' in state['tip'] and 'Pixel Map' in state['tip'], state
    _select(pg, [ids['A'], ids['B'], ids['C']])
    state = pg.evaluate(RESET_STATE_JS)
    assert state['disabled'] is False, state
    steps = pg.evaluate("() => window.app.historyIndex")
    pg.locator('#show-look-reset').scroll_into_view_if_needed()
    pg.locator('#show-look-reset').click()
    got = settled(pg, lambda: _places(pg), lambda v: all(_follows(v['server'][n]) for n in 'ABC'))
    assert all(_follows(got['server'][n]) for n in 'ABC'), got
    assert pg.evaluate("() => window.app.historyIndex") == steps + 1
    assert pg.evaluate(RESET_STATE_JS)['disabled'] is True
    # one undo puts both back
    pg.evaluate("() => window.app.undo()")
    got = settled(pg, lambda: _places(pg), lambda v: v['server']['C'] == before['C'])
    assert got['server']['B'] == before['B'], got
    assert got['server']['C'] == before['C'], got
    assert pg.evaluate(RESET_STATE_JS)['disabled'] is False
    assert errors == []


def _reset_reads(pg, on):
    """The button within a moment is on (`on`) or off, and its tooltip
    says the same."""
    state = settled(pg, lambda: pg.evaluate(RESET_STATE_JS), lambda s: s['disabled'] is not on, 1500)
    assert state['disabled'] is not on, state
    assert ('already match' in state['tip']) is not on, state


def _type(pg, field, text):
    pg.locator(field).fill(text)
    pg.keyboard.press('Enter')


def _one_on_show_look(pg):
    ids = _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 100, 'offset_y': 0}])
    _view(pg, 'show-look')
    _no_snap(pg)
    _select(pg, [ids['A']])
    _reset_reads(pg, False)
    return ids


def test_reset_selected_follows_a_typed_show_look_offset_at_once(page):
    """On as soon as the typed place differs from the Pixel Map's, off
    again when the typed place matches it, and through undo and redo."""
    pg, errors = page
    _one_on_show_look(pg)
    for field, away, home in (('#show-offset-x', '500', '100'), ('#show-offset-y', '70', '0')):
        _type(pg, field, away)
        _reset_reads(pg, True)
        _type(pg, field, home)
        _reset_reads(pg, False)
    _type(pg, '#show-offset-x', '640')
    _reset_reads(pg, True)
    pg.evaluate("() => document.activeElement && document.activeElement.blur()")
    pg.evaluate("() => window.app.undo()")
    _reset_reads(pg, False)
    pg.evaluate("() => window.app.redo()")
    _reset_reads(pg, True)
    pg.locator('#show-look-reset').click()
    _reset_reads(pg, False)
    got = settled(pg, lambda: _places(pg), lambda v: _follows(v['server']['A']))
    assert _follows(got['server']['A']), got
    assert errors == []


def test_reset_selected_follows_a_show_look_drag_and_center_on_canvas(page):
    pg, errors = page
    ids = _one_on_show_look(pg)
    _drag(pg, ids['A'], [150, 50], [450, 250])
    _reset_reads(pg, True)
    pg.locator('#show-look-reset').click()
    _reset_reads(pg, False)
    pg.evaluate("() => { window.canvasRenderer.fitToView(); window.canvasRenderer.render(); }")
    at = pg.evaluate("""() => { const r = window.canvasRenderer, b = r.canvas.getBoundingClientRect();
        return [b.left + 150 * r.zoom + r.panX, b.top + 50 * r.zoom + r.panY]; }""")
    pg.mouse.click(at[0], at[1], button='right')
    pg.locator('#context-menu [data-action="center-both"]').click()
    _reset_reads(pg, True)
    pg.evaluate("() => window.app.undo()")
    _reset_reads(pg, False)
    assert errors == []


def test_reset_selected_follows_a_change_from_another_computer(page, e2e_server, pw_browser):
    pg, errors = page
    ids = _one_on_show_look(pg)
    context = pw_browser.new_context(viewport={'width': 1200, 'height': 800})
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_first_run_done','1');"
                            "localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    try:
        other = context.new_page()
        open_app(other, e2e_server)
        _view(other, 'show-look')
        _select(other, [ids['A']])
        for x, on in (('800', True), ('100', False)):
            _type(other, '#show-offset-x', x)
            pg.wait_for_function("x => window.app.project.layers[0].showOffsetX === Number(x)", arg=x, timeout=8000)
            _reset_reads(pg, on)
    finally:
        context.close()
    assert errors == []


def test_a_locked_screen_refuses_the_reset_and_says_why(page):
    pg, errors = page
    ids = _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
                     {'name': 'B', 'columns': 2, 'rows': 2, 'offset_x': 300, 'offset_y': 0}])
    _view(pg, 'show-look')
    _no_snap(pg)
    _drag(pg, ids['A'], [50, 50], [50, 650])
    _drag(pg, ids['B'], [350, 50], [350, 650])
    a_before = _places(pg)['server']['A']
    assert a_before[4] is True, a_before
    pg.evaluate("""async (id) => { const a = window.app, l = a.project.layers.find(x => x.id === id);
        l.locked = true; a.updateLayers([l]); await a._layerSavesSettled(); }""", ids['A'])
    pg.evaluate("""() => { const a = window.app; window.__toasts = [];
        const t = a._toast; a._toast = function (msg) { window.__toasts.push(String(msg)); return t.apply(this, arguments); }; }""")
    _select(pg, [ids['A'], ids['B']])
    pg.locator('#show-look-reset').scroll_into_view_if_needed()
    pg.locator('#show-look-reset').click()
    got = settled(pg, lambda: _places(pg), lambda v: _follows(v['server']['B']))
    assert _follows(got['server']['B']), got
    assert got['server']['A'] == a_before, got
    toasts = pg.evaluate("() => window.__toasts")
    assert any('A is locked' in t for t in toasts), toasts
    assert errors == []


def test_reset_all_to_pixel_map_resets_every_screen_in_one_step(page):
    """Every screen, selected or not, back on its Pixel Map place, its
    Show Look rotation back to following; a locked one stays and is named;
    one undo puts them all back."""
    pg, errors = page
    ids = _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
                     {'name': 'B', 'columns': 2, 'rows': 2, 'offset_x': 300, 'offset_y': 0},
                     {'name': 'C', 'columns': 2, 'rows': 2, 'offset_x': 600, 'offset_y': 0}])
    _view(pg, 'show-look')
    _no_snap(pg)
    _drag(pg, ids['A'], [50, 50], [50, 650])
    _drag(pg, ids['B'], [350, 50], [350, 850])
    _drag(pg, ids['C'], [650, 50], [1250, 450])
    pg.evaluate("""async (ids) => { const a = window.app;
        const b = a.project.layers.find(x => x.id === ids.B);
        b.showRotation = 90; a.updateLayers([b]);
        const c = a.project.layers.find(x => x.id === ids.C);
        c.locked = true; a.updateLayers([c]); await a._layerSavesSettled();
        window.__toasts = [];
        const t = a._toast; a._toast = function (msg) { window.__toasts.push(String(msg)); return t.apply(this, arguments); }; }""", ids)
    before = _places(pg)['server']
    _select(pg, [ids['A']])
    steps = pg.evaluate("() => window.app.historyIndex")
    pg.locator('#show-look-reset-all').scroll_into_view_if_needed()
    pg.locator('#show-look-reset-all').click()
    got = settled(pg, lambda: _places(pg), lambda v: _follows(v['server']['A']) and _follows(v['server']['B']))
    assert _follows(got['server']['A']) and _follows(got['server']['B']), got
    assert got['server']['C'] == before['C'], got
    assert pg.evaluate("""async (id) => (await (await fetch('/api/project')).json())
        .layers.find(l => l.id === id).showRotation""", ids['B']) is None
    assert any('C is locked' in t for t in pg.evaluate("() => window.__toasts")), pg.evaluate("() => window.__toasts")
    assert pg.evaluate("() => window.app.historyIndex") == steps + 1
    pg.evaluate("() => window.app.undo()")
    got = settled(pg, lambda: _places(pg), lambda v: v['server']['B'] == before['B'])
    assert got['server']['A'] == before['A'] and got['server']['B'] == before['B'], got
    assert errors == []


def test_a_show_saved_before_the_flag_keeps_a_show_look_place_that_differs(page):
    """Nothing in an older show says whether a Show Look place that differs
    was set on purpose: it is kept. One that matches follows."""
    pg, errors = page
    ids = _show(pg, [{'name': 'A', 'columns': 2, 'rows': 2, 'offset_x': 0, 'offset_y': 0},
                     {'name': 'B', 'columns': 2, 'rows': 2, 'offset_x': 300, 'offset_y': 0}])
    project = pg.evaluate("async () => (await fetch('/api/project')).json()")
    for layer in project['layers']:
        layer.pop('showLookMoved', None)
        if layer['name'] == 'B':
            layer['showOffsetX'], layer['showOffsetY'] = 1300, 700
    pg.evaluate(LOAD_JS, project)
    _reload(pg)
    got = _places(pg)
    assert got['server']['A'] == [0, 0, 0, 0, False], got
    assert got['server']['B'] == [300, 0, 1300, 700, True], got
    _view(pg, 'pixel-map')
    _no_snap(pg)
    _drag(pg, ids['A'], [50, 50], [50, 450])
    _drag(pg, ids['B'], [350, 50], [350, 450])
    got = _places(pg)
    assert _follows(got['server']['A']) and _near(got['server']['A'][:2], [0, 400]), got
    assert _near(got['server']['B'][:2], [300, 400]) and got['server']['B'][2:] == [1300, 700, True], got
    assert errors == []


# The render log's color reads for the selected screen, once the view is
# quiet: every render_view line the page sends from here on.
LOG_JS = """() => { window.__rv = [];
    const send = window.sendClientLog;
    window.sendClientLog = function (action, details) {
        if (action === 'render_view') window.__rv.push(JSON.parse(JSON.stringify(details || {})));
        return send.apply(this, arguments); }; }"""


def test_a_label_over_both_reads_of_a_cabinet_is_not_a_wrong_color(page):
    """A small screen whose top-left X, Y readout, name plate and size block
    sit over both points the check reads of its first cabinets: no
    wrong-color warning, and the cabinets it can read are still read."""
    pg, errors = page
    ids = _show(pg, [{'name': 'Tower', 'columns': 3, 'rows': 2, 'cabinet_width': 84,
                      'cabinet_height': 168, 'offset_x': 400, 'offset_y': 300}])
    _view(pg, 'pixel-map')
    pg.evaluate("""async (id) => { const a = window.app, l = a.project.layers.find(x => x.id === id);
        a.selectLayer(l);
        Object.assign(l, { showLabelName: true, showLabelSizePx: true, labelsFontSize: 30,
            show_circle_with_x: false, gradientEnabled: false, transparentFill: false });
        a.updateLayers([l]); await a._layerSavesSettled(); }""", ids['Tower'])
    pg.wait_for_timeout(1300)
    pg.evaluate(LOG_JS)
    pg.evaluate("""() => { const b = document.getElementById('show-offset-tl');
        b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); }""")
    lines = settled(pg, lambda: pg.evaluate("() => window.__rv"),
                    lambda v: any(d.get('view') == 'pixel-map' for d in v), 5000)
    lines = [d for d in lines if d.get('view') == 'pixel-map']
    assert lines, lines
    for line in lines:
        assert 'wrong color' not in line.get('_msg', ''), line
        assert line['colours'].get('mismatch', []) == [], line
    assert errors == []


def test_the_private_show_opens_with_its_screens_where_they_were_and_resets_whole(page):
    """The show this was reported on (git-ignored, CI skips): the screens
    whose Show Look matched their Pixel Map follow it; the ones on the
    cascade keep their saved places, since nothing in the file says they
    were not set on purpose. Selecting every screen and clicking Reset Selected to
    Pixel Map puts them all back as one step."""
    missing = private_fixture_missing(SHOW_G)
    if missing:
        pytest.skip(missing)
    pg, errors = page
    with open(SHOW_G, encoding='utf-8') as fh:
        project = json.load(fh)
    saved = {l['id']: l for l in project['layers'] if (l.get('type') or 'screen') == 'screen'}
    pg.evaluate(LOAD_JS, project)
    _reload(pg)
    served = {l['id']: l for l in pg.evaluate("async () => (await (await fetch('/api/project')).json()).layers")}
    matched = [i for i, l in saved.items() if (l['showOffsetX'], l['showOffsetY']) == (l['offset_x'], l['offset_y'])]
    differ = [i for i in saved if i not in matched]
    assert matched and differ, (matched, differ)
    for i in matched:
        assert served[i]['showLookMoved'] is False, served[i]
    for i in differ:
        assert served[i]['showLookMoved'] is True, served[i]
        assert (served[i]['showOffsetX'], served[i]['showOffsetY']) == \
            (saved[i]['showOffsetX'], saved[i]['showOffsetY'])
    _view(pg, 'show-look')
    # the screen the button was pressed on: it already matches, and says so
    _select(pg, [matched[0]])
    assert pg.evaluate(RESET_STATE_JS)['disabled'] is True
    _select(pg, sorted(saved))
    assert pg.evaluate(RESET_STATE_JS)['disabled'] is False
    steps = pg.evaluate("() => window.app.historyIndex")
    pg.locator('#show-look-reset').scroll_into_view_if_needed()
    pg.locator('#show-look-reset').click()

    def all_follow():
        layers = pg.evaluate("async () => { await window.app._layerSavesSettled();"
                             " return (await (await fetch('/api/project')).json()).layers; }")
        return {l['id']: l for l in layers}

    got = settled(pg, all_follow, lambda v: all(v[i]['showLookMoved'] is False for i in saved))
    for i in saved:
        assert (got[i]['showOffsetX'], got[i]['showOffsetY']) == (got[i]['offset_x'], got[i]['offset_y']), got[i]
        assert got[i]['showLookMoved'] is False
    assert pg.evaluate("() => window.app.historyIndex") == steps + 1
    # and a screen moved on the Pixel Map now takes Show Look along
    _view(pg, 'pixel-map')
    _no_snap(pg)
    first = saved[differ[0]]
    x, y = first['offset_x'] + 10, first['offset_y'] + 10
    _drag(pg, differ[0], [x, y], [x + 40, y + 30], [x + 47, y + 33])
    got = all_follow()[differ[0]]
    assert (got['showOffsetX'], got['showOffsetY']) == (got['offset_x'], got['offset_y']), got
    # (a whole client pixel is several world pixels at this zoom)
    assert abs(got['offset_x'] - first['offset_x'] - 47) <= 4 and abs(got['offset_y'] - first['offset_y'] - 33) <= 4, got
    # the color check on the selected tower with its corner readout on
    pg.evaluate("(id) => window.app.selectLayer(window.app.project.layers.find(l => l.id === id))",
                max(saved))
    pg.wait_for_timeout(1300)
    pg.evaluate(LOG_JS)
    on = pg.evaluate("() => document.getElementById('show-offset-tl').checked")
    pg.evaluate("""(on) => { const b = document.getElementById('show-offset-tl');
        b.checked = !on; b.dispatchEvent(new Event('change', { bubbles: true })); }""", on)
    lines = settled(pg, lambda: pg.evaluate("() => window.__rv"),
                    lambda v: any(d.get('view') == 'pixel-map' for d in v), 5000)
    for line in [d for d in lines if d.get('view') == 'pixel-map']:
        assert 'wrong color' not in line.get('_msg', ''), line
    assert errors == []

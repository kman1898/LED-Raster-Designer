"""A dragged label locks onto the center of the other labels.

The owner (2026-12-01): "when moving a label with click and drag we should
have it magnetic lock with other labels and the snap will control it too.
it will be to the center point of course". His rulings:

  Lines up, slides along  While a label is dragged its center locks onto
                          another label's center column (same X) and,
                          separately, onto another label's center row (same
                          Y); locked on one, it still slides along the
                          other. Screens side by side and screens above and
                          below alike: any label anywhere on the tab.
  What it locks to        Every other label drawn on the tab (names, the
                          lines under a name, Pixel Map's info bars), where
                          it is drawn now; never itself.
  Same snap rules         The lines and the info bar still drag on their
                          own, and with Snap on each also snaps onto its own
                          screen's center and edges, as the name does.
  Snap turns it all off   Snap off is free dragging.

While a lock holds, a thin guide line runs along the shared row or column;
it is drawn only during the drag, never saved, exported or printed. Each
drag is one undo step. Everything is matched where it is seen (canvas
pixels), so a Back view and a turned screen lock where the eye sees them.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_label_lock.py
"""

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Three walls on one canvas: A (4 x 2), B beside it and taller (4 x 3), so
# their names sit on different rows, and C under A and wider (6 x 2), so
# their names sit in different columns. Every label is on, so each wall
# draws its name, the lines under it and (Pixel Map) its info bar.
SEED_JS = """async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    proj.canvases = proj.canvases.slice(0, 1); proj.active_canvas_id = proj.canvases[0].id;
    proj.canvases[0].data_flow_perspective = 'front';
    delete proj.port_assignments; delete proj.pullSheet; delete proj.pullSheetEdits;
    delete proj.binder; delete proj.groupNameDisplay; delete proj.groupNameDisplayByView;
    await j('PUT', '/api/project', proj);
    const wall = {cabinet_width: 200, cabinet_height: 200, panelWatts: 200,
                  flowPattern: 'tl-h', processorType: 'novastar-armor'};
    await j('POST', '/api/layer/add', {...wall, columns: 4, rows: 2, name: 'A'});
    await j('POST', '/api/layer/add', {...wall, columns: 4, rows: 3, name: 'B', offset_x: 1000});
    await j('POST', '/api/layer/add', {...wall, columns: 6, rows: 2, name: 'C', offset_y: 600});
    let p = await j('GET', '/api/project');
    p.layers.forEach(l => Object.assign(l, {showLabelSizePx: true, showLabelInfo: true}));
    await j('PUT', '/api/project', p);
    p = await j('GET', '/api/project');
    app.project = p;
    app.dedupeProjectLayers('label_lock_setup');
    app.renderLayers();
    const r = window.canvasRenderer;
    r.magneticSnap = true;
    window.canvasRenderer.render();
    app.resetHistory('Label Lock Seed');
    return Object.fromEntries(app.project.layers.map(l => [l.name, l.id]));
}"""

NAME_KEY = '_screenNameHitRect'
KEYS = {'name': NAME_KEY, 'lines': '_labelLinesHitRect', 'info': '_labelInfoHitRect'}
REACH = 20   # canvas pixels


@pytest.fixture(scope="module")
def browser_page(e2e_server, pw_browser):
    ctx = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    ctx.add_init_script("try{localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    for kind in ('save-file', 'open-file', 'select-directory'):
        page.route('**/api/native-dialog/' + kind, lambda r: r.fulfill(json={'path': None}))
    open_app(page, e2e_server)
    page.evaluate("() => { const s = document.querySelector('#start-page'); if (s) s.style.display = 'none'; }")
    page.errors = errors
    yield page
    ctx.close()


@pytest.fixture()
def pg(browser_page):
    p = browser_page
    tab(p, 'pixel-map')
    p.ids = p.evaluate(SEED_JS)
    frame(p)
    p.errors.clear()
    yield p
    p.evaluate("() => { window.canvasRenderer.magneticSnap = true; }")
    assert not p.errors, p.errors


def tab(p, mode):
    p.locator(f'.view-tab[data-mode="{mode}"]').click()
    p.wait_for_function("(m) => window.canvasRenderer.viewMode === m", arg=mode)


def frame(p):
    """Zoom 0.5 with every wall on the canvas, so the reach (20 canvas
    pixels) is 40 raster pixels everywhere below."""
    p.evaluate("""() => { const r = window.canvasRenderer;
        r.zoom = 0.5; r.panX = 60; r.panY = 60; r.render(); }""")


def sel(p, name):
    p.evaluate("(id) => window.app.setSelectedLayersByIds([id], id)", p.ids[name])
    p.wait_for_function("(id) => window.app.currentLayer && window.app.currentLayer.id === id",
                        arg=p.ids[name])


def spot(p, name, which):
    """Where a label is seen after a fresh render, in canvas pixels: its
    drawn center (canvas.js labelDrawnCenter, a Back view turned round as
    the eye sees it) and size, its screen's center and size, and the
    client point at its center."""
    return p.evaluate(SPOT_JS, [p.ids[name], KEYS[which]])


SPOT_JS = """([id, key]) => {
    const r = window.canvasRenderer, l = window.app.project.layers.find(x => x.id === id);
    r.render();
    const h = l[key];
    if (!h || h.viewMode !== r.viewMode) return null;
    const px = (x, y) => { const s = r._labelLockSeen(x, y);
        return { x: s.x * r.zoom + Math.round(r.panX), y: s.y * r.zoom + Math.round(r.panY) }; };
    const c = r.labelDrawnCenter(h), at = px(c.x, c.y);
    const bx = r._labelLockScreenBox(l, key);
    const a = px(bx.x1, bx.y1), b = px(bx.x2, bx.y2);
    const box = r.canvas.getBoundingClientRect();
    return { x: at.x, y: at.y, w: (h.x2 - h.x1) * r.zoom, h: (h.y2 - h.y1) * r.zoom,
             screen: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) },
             cx: box.left + at.x, cy: box.top + at.y }; }"""


def guides(p):
    return p.evaluate("""() => { const g = window.canvasRenderer._labelLockGuides;
        if (!g) return null;
        const name = o => (o && o.name) || null;
        return g.guides.map(x => ({ axis: x.axis, owner: name(x.owner), key: x.key })); }""")


def press(p, pt):
    p.mouse.move(pt['cx'], pt['cy'])
    p.mouse.down()


def glide(p, pt, x, y):
    """Move the held mouse to the client point (x, y), by way of a point
    well clear of it, so the press is a drag before it gets there."""
    p.mouse.move(pt['cx'] + 3, pt['cy'] + 3, steps=2)
    p.mouse.move(x, y, steps=6)


def release(p):
    p.mouse.up()
    p.wait_for_function("() => !window.canvasRenderer.isDraggingScreenName"
                        " && !window.canvasRenderer.isDraggingLabelBlock")


def steps(p):
    return p.evaluate("() => window.app.historyIndex")


def offsets(p, name, *fields):
    return p.evaluate("""([id, f]) => { const l = window.app.project.layers.find(x => x.id === id);
        return Object.fromEntries(f.map(k => [k, l[k] === undefined ? null : l[k]])); }""",
                      [p.ids[name], list(fields)])


def clear_of(value, targets, margin=REACH + 4):
    return all(abs(value - t) > margin for t in targets)


def all_spots(p):
    """Every label on the tab (canvas-input.js _labelLockPieces), its
    center in canvas pixels as seen."""
    return p.evaluate("""() => { const r = window.canvasRenderer; r.render();
        return r._labelLockPieces().map(q => { const c = r.labelDrawnCenter(q.rect);
            const s = r._labelLockSeen(c.x, c.y);
            return { owner: q.owner.name, key: q.key,
                     x: s.x * r.zoom + Math.round(r.panX), y: s.y * r.zoom + Math.round(r.panY) }; }); }""")


# ── lines up, slides along ───────────────────────────────────────────────

def test_a_name_locks_onto_the_row_of_a_name_beside_it_and_slides_along(pg):
    p = pg
    sel(p, 'A')
    a, b = spot(p, 'A', 'name'), spot(p, 'B', 'name')
    assert abs(a['y'] - b['y']) > REACH + 4, (a, b)   # B's name is on a row of its own
    n = steps(p)
    press(p, a)
    # 6 canvas pixels under B's name row, 50 to the right of where it was
    to_x, to_y = a['cx'] + 50, a['cy'] + (b['y'] - a['y']) + 6
    others = [s for s in all_spots(p) if not (s['owner'] == 'A' and s['key'] == NAME_KEY)]
    assert clear_of(a['x'] + 50, [s['x'] for s in others] + [a['screen']['x']]), others
    glide(p, a, to_x, to_y)
    held = spot(p, 'A', 'name')
    assert abs(held['y'] - b['y']) < 0.6, (held, b)        # locked on B's row
    assert abs(held['x'] - (a['x'] + 50)) < 0.6, (held, a)  # and slid along it
    assert {'axis': 'y', 'owner': 'B', 'key': NAME_KEY} in (guides(p) or []), guides(p)
    # it slides along the row with the lock held
    p.mouse.move(to_x - 30, to_y - 3, steps=3)
    held2 = spot(p, 'A', 'name')
    assert abs(held2['y'] - b['y']) < 0.6 and abs(held2['x'] - (held['x'] - 30)) < 0.6, (held2, held)
    release(p)
    done = spot(p, 'A', 'name')
    assert abs(done['y'] - b['y']) < 0.6, (done, b)
    assert guides(p) is None
    assert steps(p) == n + 1


def test_a_name_locks_onto_the_column_of_a_name_below_it(pg):
    p = pg
    sel(p, 'A')
    a, c = spot(p, 'A', 'name'), spot(p, 'C', 'name')
    assert abs(a['x'] - c['x']) > REACH + 4, (a, c)   # C's name is in a column of its own
    press(p, a)
    to_x, to_y = a['cx'] + (c['x'] - a['x']) - 7, a['cy'] - 30
    others = [s for s in all_spots(p) if not (s['owner'] == 'A' and s['key'] == NAME_KEY)]
    assert clear_of(a['y'] - 30, [s['y'] for s in others] + [a['screen']['y']]), others
    glide(p, a, to_x, to_y)
    held = spot(p, 'A', 'name')
    assert abs(held['x'] - c['x']) < 0.6, (held, c)
    assert abs(held['y'] - (a['y'] - 30)) < 0.6, (held, a)
    assert {'axis': 'x', 'owner': 'C', 'key': NAME_KEY} in (guides(p) or []), guides(p)
    release(p)
    assert abs(spot(p, 'A', 'name')['x'] - c['x']) < 0.6


def test_an_info_bar_locks_onto_another_screens_name(pg):
    p = pg
    sel(p, 'A')
    info, b = spot(p, 'A', 'info'), spot(p, 'B', 'name')
    n = steps(p)
    press(p, info)
    to_x, to_y = info['cx'] + 40, info['cy'] + (b['y'] - info['y']) - 8
    glide(p, info, to_x, to_y)
    held = spot(p, 'A', 'info')
    assert abs(held['y'] - b['y']) < 0.6, (held, b)
    assert {'axis': 'y', 'owner': 'B', 'key': NAME_KEY} in (guides(p) or []), guides(p)
    release(p)
    assert abs(spot(p, 'A', 'info')['y'] - b['y']) < 0.6
    got = offsets(p, 'A', 'labelInfoOffsetXPixelMap', 'labelInfoOffsetYPixelMap')
    assert got['labelInfoOffsetYPixelMap'] < 0, got       # moved up, on its own fields
    assert steps(p) == n + 1


def test_an_info_bar_snaps_to_its_own_screens_center_and_edges(pg):
    p = pg
    sel(p, 'A')
    info = spot(p, 'A', 'info')
    sc = info['screen']
    # flush with the left edge: 7 canvas pixels short of it
    press(p, info)
    flush_x = sc['x'] - sc['w'] / 2 + info['w'] / 2
    glide(p, info, info['cx'] + (flush_x - info['x']) + 7, info['cy'] - 60)
    release(p)
    got = spot(p, 'A', 'info')
    assert abs((got['x'] - got['w'] / 2) - (sc['x'] - sc['w'] / 2)) < 0.6, (got, sc)
    # flush with the top edge
    press(p, got)
    flush_y = sc['y'] - sc['h'] / 2 + got['h'] / 2
    glide(p, got, got['cx'], got['cy'] + (flush_y - got['y']) + 6)
    release(p)
    got2 = spot(p, 'A', 'info')
    assert abs((got2['y'] - got2['h'] / 2) - (sc['y'] - sc['h'] / 2)) < 0.6, (got2, sc)
    # back onto the center column, from 8 pixels right of it
    press(p, got2)
    glide(p, got2, got2['cx'] + (sc['x'] - got2['x']) + 8, got2['cy'] + 30)
    release(p)
    got3 = spot(p, 'A', 'info')
    assert abs(got3['x'] - sc['x']) < 0.6, (got3, sc)


def test_the_lines_block_snaps_like_the_name(pg):
    p = pg
    sel(p, 'A')
    lines, c = spot(p, 'A', 'lines'), spot(p, 'C', 'name')
    press(p, lines)
    glide(p, lines, lines['cx'] + (c['x'] - lines['x']) + 9, lines['cy'] + 25)
    held = spot(p, 'A', 'lines')
    assert abs(held['x'] - c['x']) < 0.6, (held, c)
    release(p)
    got = offsets(p, 'A', 'labelLinesOffsetXPixelMap', 'screenNameOffsetXPixelMap')
    assert got['labelLinesOffsetXPixelMap'] and not got['screenNameOffsetXPixelMap'], got


# ── Snap off ─────────────────────────────────────────────────────────────

def test_snap_off_is_free_dragging(pg):
    p = pg
    sel(p, 'A')
    p.evaluate("() => { window.canvasRenderer.magneticSnap = false; }")
    # an info bar, 5 pixels under its own screen's center row
    info = spot(p, 'A', 'info')
    sc = info['screen']
    press(p, info)
    glide(p, info, info['cx'], info['cy'] + (sc['y'] - info['y']) + 5)
    release(p)
    assert abs(spot(p, 'A', 'info')['y'] - (sc['y'] + 5)) < 0.6
    # a name, 6 pixels under the row of the name beside it
    a, b = spot(p, 'A', 'name'), spot(p, 'B', 'name')
    press(p, a)
    glide(p, a, a['cx'] + 50, a['cy'] + (b['y'] - a['y']) + 6)
    held = spot(p, 'A', 'name')
    assert abs(held['y'] - (b['y'] + 6)) < 0.6, (held, b)
    assert guides(p) is None
    release(p)
    assert abs(spot(p, 'A', 'name')['y'] - (b['y'] + 6)) < 0.6


# ── the guide line ───────────────────────────────────────────────────────

def test_the_guide_line_shows_only_during_the_drag_and_is_never_saved(pg):
    p = pg
    sel(p, 'A')
    a, b = spot(p, 'A', 'name'), spot(p, 'B', 'name')
    press(p, a)
    glide(p, a, a['cx'] + 50, a['cy'] + (b['y'] - a['y']) + 5)
    assert guides(p), 'no lock while lined up'
    # drawn on the working canvas: a magenta pixel along B's row, halfway
    # between the two names
    px = p.evaluate("""([x, y]) => { const r = window.canvasRenderer; r.render();
        return Array.from(r.ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data); }""",
                    [(a['x'] + 50 + b['x']) / 2, b['y']])
    assert px[0] > 200 and px[2] > 170 and px[1] < 140, px
    # an export render, with the lock held, never draws it
    calls = p.evaluate("""() => { const r = window.canvasRenderer, f = r._drawLabelLockGuides;
        let n = 0; r._drawLabelLockGuides = function () { n++; return f.apply(this, arguments); };
        try { r.exportMode = true; try { r.render(); } finally { r.exportMode = false; }
              const inExport = n; r.render(); return [inExport, n]; }
        finally { delete r._drawLabelLockGuides; } }""")
    assert calls == [0, 1], calls
    release(p)
    assert guides(p) is None
    # nothing of the lock rides the show, in the page or on the server
    p.wait_for_timeout(300)  # the layer PUT the drag's end sends
    keys = p.evaluate("""() => fetch('/api/project').then(r => r.json()).then(j =>
        [JSON.stringify(window.app.project), JSON.stringify(j)])""")
    for k in keys:
        assert 'labelLock' not in k


# ── one undo step ────────────────────────────────────────────────────────

def test_a_locked_drag_is_one_undo_step(pg):
    p = pg
    sel(p, 'A')
    a, b = spot(p, 'A', 'name'), spot(p, 'B', 'name')
    before = offsets(p, 'A', 'screenNameOffsetXPixelMap', 'screenNameOffsetYPixelMap')
    n = steps(p)
    press(p, a)
    glide(p, a, a['cx'] + 50, a['cy'] + (b['y'] - a['y']) - 6)
    p.mouse.move(a['cx'] + 20, a['cy'] + (b['y'] - a['y']) + 4, steps=4)
    release(p)
    assert steps(p) == n + 1
    p.evaluate("() => window.app.undo()")
    p.wait_for_function("(n) => window.app.historyIndex === n", arg=n)
    assert offsets(p, 'A', 'screenNameOffsetXPixelMap', 'screenNameOffsetYPixelMap') == before
    assert abs(spot(p, 'A', 'name')['y'] - a['y']) < 0.6


# ── a Back view and a turned screen lock where they are seen ────────────

def test_a_back_view_locks_where_it_is_seen(pg):
    p = pg
    p.evaluate("""() => { const c = window.app.project.canvases[0];
        c.data_flow_perspective = 'back'; }""")
    tab(p, 'data-flow')
    frame(p)
    sel(p, 'A')
    a, c = spot(p, 'A', 'name'), spot(p, 'C', 'name')
    assert abs(a['x'] - c['x']) > REACH + 4, (a, c)
    press(p, a)
    glide(p, a, a['cx'] + (c['x'] - a['x']) + 7, a['cy'] - 20)
    held = spot(p, 'A', 'name')
    assert abs(held['x'] - c['x']) < 0.6, (held, c)
    release(p)
    assert abs(spot(p, 'A', 'name')['x'] - c['x']) < 0.6


@pytest.mark.parametrize('turn_labels', [False, True], ids=['upright', 'turned-with-it'])
def test_a_turned_screens_name_locks_where_it_is_seen(pg, turn_labels):
    """A quarter-turned screen, its writing upright (the default) or
    turned with it (the "Turn labels with the screen" checkbox): its name
    locks onto the row of the name beside it where the eye sees it."""
    p = pg
    tab(p, 'cabinet-id')
    p.evaluate("""([id, tick]) => { const l = window.app.project.layers.find(x => x.id === id);
        l.rotation = 90; l.rotateLabels = tick; }""", [p.ids['A'], turn_labels])
    frame(p)
    sel(p, 'A')
    a, b = spot(p, 'A', 'name'), spot(p, 'B', 'name')
    assert abs(a['y'] - b['y']) > REACH + 4, (a, b)
    press(p, a)
    # A is turned a quarter: its name's offset runs along the screen's own
    # axes. Move the mouse well clear, then on until the name is seen 6
    # pixels off B's row, whichever way the turn carries it.
    p.mouse.move(a['cx'] + 3, a['cy'] + 3, steps=2)
    got = None
    for d in range(0, 160, 4):
        for sx, sy in ((d, 0), (-d, 0), (0, d), (0, -d)):
            p.mouse.move(a['cx'] + sx, a['cy'] + sy)
            got = spot(p, 'A', 'name')
            if abs(got['y'] - b['y']) < 0.6:
                break
        else:
            continue
        break
    assert got and abs(got['y'] - b['y']) < 0.6, (got, b)
    assert {'axis': 'y', 'owner': 'B', 'key': NAME_KEY} in (guides(p) or []), guides(p)
    release(p)
    assert abs(spot(p, 'A', 'name')['y'] - b['y']) < 0.6

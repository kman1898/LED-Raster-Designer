"""Clear circuits (Power) and Clear panels of ports (Data) on an automatic
screen, then draw the cleared panels again by hand.

The owner, 2026-12-24, on an automatic screen of 13 circuits: he wanted
circuits S3-4 to S4-2 redrawn as several circuits of his own shape, and
could not: a redraw refuses a cabinet on another circuit, and Redraw as one
refuses more panels than one circuit takes. "I do not want to draw them as
one, but I cannot draw over ones that are already drawn. So maybe we add a
clear drawn panels and then I can manually add this section just like we
can with custom mode." His rulings, pinned here in a real browser with
real mouse and keyboard events (app-clear-runs.js):

* PICK - right-click a circuit for "Clear circuit S1-2"; with several picked
  by an Alt+drag sweep, "Clear circuits S1-5 to S2-1". Data: "Clear panels
  of port P3". Never on whole-screen custom (its own Clear Circuit stays).
* CLEARED - the panels carry no circuit, the toast says how many are
  unwired, the binder warns. The other circuits stay automatic: "So they
  should rewrite. Let's say I have three circuits, can I rewrite the first
  two to combine them? The third circuit should become two." While the
  cleared numbers are not drawn every other circuit keeps its label and
  distro seat (the cleared places are held on their multis).
* NUMBERS - the circuits drawn on the cleared panels take the cleared
  numbers in order (Enter ends one and opens the next); a number left
  unused closes up once every cleared panel is drawn, a typed name moving
  with its cabinets.
* RULES - one undo step, save and reopen keep it, a locked screen is
  refused with the locked error, a circuit across a grouped wall clears on
  both members, a circuit drawn on a cleared place on a distro takes its
  socket back.

The power wall is synthetic: 4 x 5 cabinets of 900 W on 208 V x 20 A,
cabled top-down (tl-v), Organized, Circuit order Across first. A column is
4,500 W, past one circuit's 4,160 W, so each column cuts into its top four
cabinets and a one-cabinet leftover: the tops are circuits 1-4 and the
leftovers 5-8 (S1-1 to S1-6, then S2-1 and S2-2).

Run locally:
    python -m pytest tests/test_clear_circuits.py -v --browser chromium
"""

import json

import pytest
from conftest import replaces_show

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

CAB = 200


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1440, 'height': 900})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)")
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'power'")
    yield pg
    context.close()


# `o`: { kind: 'power'|'data', custom, group, locked, distro, pattern,
#        labels: {num: text}, cols, rows, overrides, paths, watts,
#        distroIdle (the distro there, nothing plugged), mixed (an older
#        distro, nothing plugged, for an L21-30 Edison box) }.
# Power: the 4 x 5 wall above (a group is two 2 x 5 screens side by side,
# the same wall cut in two). `distro`: both multis on one distro.
# Data: 16 x 3 cabinets of 192 x 384 on NovaStar Legacy at 8-bit 60 Hz,
# eight cabinets to a port, walked tl-h, numbered across: each row is two
# ports, P1-P6.
SETUP_JS = replaces_show("""async (o) => {
    const app = window.app, r = window.canvasRenderer;
    const j = (method, url, body) => fetch(url, { method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) }).then(x => x.json());
    await app._layerSavesSettled();
    if (app._mergeRedraw) app._mergeRedraw = null;
    app._overrideEditing = null;
    app._powerHeld = null;
    app._overrideHeld = null;
    await fetch('/api/project/new', { method: 'POST' });
    const data = o.kind === 'data';
    const specs = data ? [['DataWall', 16, 3, 0]]
        : (o.group ? [['WallA', 2, 5, 0], ['WallB', 2, 5, 400]]
            : [['Wall', o.cols || 4, o.rows || 5, 0]]);
    const ids = [];
    for (const [name, columns, rows, x] of specs) {
        const made = await j('POST', '/api/layer/add', { name, columns, rows,
            cabinet_width: data ? 192 : 200, cabinet_height: data ? 384 : 200,
            offset_x: x, offset_y: 0 });
        ids.push(made.id);
    }
    const shape = (l) => Object.assign(l, data ? {
        flowPattern: o.custom ? 'custom' : 'tl-h', lastFlowPattern: 'tl-h',
        portMappingMode: 'organized', portNumberOrder: 'across',
        processorType: 'novastar-armor', bitDepth: 8, frameRate: 60, lowLatency: false,
        customPortPaths: {}, customPortOverrides: [], customPortIndex: 1,
        portLabelOverridesPrimary: {}, portLabelOverridesReturn: {},
    } : {
        powerFlowPattern: o.custom ? 'custom' : (o.pattern || 'tl-v'),
        lastPowerFlowPattern: o.pattern || 'tl-v',
        powerCustomPath: false, powerOrganized: true, powerMaximize: false,
        powerNumberOrder: 'across',
        powerVoltage: 208, powerAmperage: 20, panelWatts: o.watts || 900,
        powerCustomPaths: JSON.parse(JSON.stringify(o.paths || {})), powerCustomIndex: 1,
        powerCustomOverrides: (o.overrides || []).slice(),
        powerSplitters: { enabled: false, maxWays: 3, manual: { merge: [], split: [] } },
        powerLabelOverrides: {}, powerCircuitCables: {},
    }, { locked: !!o.locked },
       o.group ? { group_id: 'gW' } : {},
       o.distro ? { powerSocaDistro: { 1: 'd1', 2: 'd1' }, powerSocaNumber: {} } : {});
    const apply = (layers) => ids.forEach(id => {
        const l = layers.find(x => x.id === id);
        if (l) shape(l);
    });
    const p = await j('GET', '/api/project');
    p.layers = p.layers.filter(l => ids.includes(l.id));
    apply(p.layers);
    p.groups = o.group ? [{ id: 'gW', name: 'WALL', layer_ids: ids }] : [];
    p.port_assignments = { auto: false, autoRetired: true, pins: [] };
    if (o.distro || o.distroIdle) {
        p.distros = [{ id: 'd1', name: 'SL', ratingA: 400, system: '120/208',
                       voltage: 208, phase: 3, breakers100: true }];
    }
    if (o.mixed) p.distros = [{ id: 'd1', name: 'SL', ratingA: 400, voltage: 208, phase: 3 }];
    await j('PUT', '/api/project', p);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('clear_circuits');
    apply(app.project.layers);
    const wall = app.project.layers.find(l => l.id === ids[0]);
    app.currentLayer = wall;
    app.selectedLayerIds = new Set([wall.id]);
    app.lastSelectedLayerId = wall.id;
    app._sweepSelection = null;
    app._portPicks = null;
    if (app.powerCustomSelection) app.powerCustomSelection.clear();
    if (app.customSelection) app.customSelection.clear();
    if (typeof app.hideContextMenu === 'function') app.hideContextMenu();
    app._circuitTailCache = null;
    r.viewMode = data ? 'data-flow' : 'power';
    r.zoom = o.zoom || (data ? 0.12 : 0.25); r.panX = 80; r.panY = 80;
    app.renderLayers();
    app.loadLayerToInputs();
    if (o.custom && !data) {
        const keys = [];
        app.getSelectionScopeLayers(wall).forEach(m => (m.panels || []).forEach(
            pn => keys.push(app.getScopedPanelKey(m.id, pn))));
        app.powerCustomSelection.clear();
        keys.forEach(k => app.powerCustomSelection.add(k));
        app._applyPatternFill('power', 'tl-v', { refill: true });
        app.powerCustomSelection.clear();
    }
    Object.entries(o.labels || {}).forEach(([n, t]) => { wall.powerLabelOverrides[n] = t; });
    if (Object.keys(o.labels || {}).length) app.updateLayers([wall]);
    app.resetHistory('Initial State');
    r.render();
    if (!app.__clearToasts) {
        const real = app._toast;
        app._toast = function (msg, ...rest) {
            window.__toastsSaid.push({ msg: String(msg), error: !!rest[0] });
            return real.call(this, msg, ...rest);
        };
        app.__clearToasts = true;
    }
    window.__toastsSaid = [];
    return ids;
}""")


# The wall as the app reads it: each run's number, label and cabinets (row,
# col and the screen), the multis' seats, the cleared store, the unwired
# count, the history and the redraw open.
READ_JS = """([id, kind]) => {
    const app = window.app;
    app._circuitTailCache = null;
    const l = app.project.layers.find(x => x.id === id);
    const name = (lid) => (app.project.layers.find(x => x.id === lid) || {}).name;
    let runs;
    if (kind === 'data') {
        const by = {};
        (app.calculatePortAssignments(l) || []).forEach(it => {
            (by[it.port] = by[it.port] || []).push([it.panel.row, it.panel.col, name(it.layerId || l.id)]);
        });
        runs = Object.keys(by).map(Number).sort((a, b) => a - b)
            .map(n => ({ num: n, label: 'P' + n, cabs: by[n] }));
    } else {
        runs = app.screenCircuits(l).map(c => ({
            num: c.num, label: app.getPowerCircuitLabel(l, c.num),
            cabs: c.panels.map((p, i) => [p.row, p.col,
                name(((c.layers && c.layers[i]) || l).id)]),
        }));
    }
    const seats = {};
    if (kind !== 'data') {
        for (const rec of app._powerNaming(l).socas.values()) {
            (rec.circuits || []).forEach((c, i) => {
                seats[c] = rec.distroId ? `${rec.distroId}:${rec.number}:${(rec.positions || [])[i]}` : '-';
            });
        }
    }
    const ed = app._overrideEditing;
    return {
        runs, seats,
        cleared: (kind === 'data' ? l.customPortCleared : l.powerCleared) || null,
        unwired: app.clearedUnwiredHits(l, kind).length,
        labels: Object.assign({}, l.powerLabelOverrides || {}),
        history: app.history.slice(0, app.historyIndex + 1).map(e => e && e.action),
        editing: ed ? ed.num : null,
    };
}"""


def setup(pg, **o):
    ids = pg.evaluate(SETUP_JS, o)
    pg.wait_for_timeout(300)
    return ids


def read(pg, lid, kind='power'):
    return pg.evaluate(READ_JS, [lid, kind])


def toasts(pg):
    return pg.evaluate("() => (window.__toastsSaid || []).slice()")


def said(pg):
    return [t['msg'] for t in toasts(pg)]


def errors(pg):
    return [t['msg'] for t in toasts(pg) if t['error']]


def client_xy(pg, wx, wy):
    return pg.evaluate("""([wx, wy]) => {
        const r = window.canvasRenderer;
        const rect = r.canvas.getBoundingClientRect();
        return [rect.left + wx * r.zoom + r.panX, rect.top + wy * r.zoom + r.panY];
    }""", [wx, wy])


def cab(pg, row, col, w=CAB, h=CAB):
    return client_xy(pg, col * w + w / 2, row * h + h / 2)


def dcab(pg, row, col):
    return cab(pg, row, col, 192, 384)


def drag(pg, a, b, key):
    x0, y0 = cab(pg, *a)
    x1, y1 = cab(pg, *b)
    pg.mouse.move(x0, y0)
    pg.keyboard.down(key)
    pg.mouse.down()
    for i in range(1, 11):
        pg.mouse.move(x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10)
    pg.mouse.up()
    pg.keyboard.up(key)
    pg.wait_for_timeout(250)


def click_at(pg, xy):
    pg.mouse.click(*xy)
    pg.wait_for_timeout(200)


def alt_click_at(pg, xy):
    pg.mouse.move(*xy)
    pg.keyboard.down('Alt')
    pg.mouse.down()
    pg.mouse.up()
    pg.keyboard.up('Alt')
    pg.wait_for_timeout(250)


def press(pg, key):
    pg.keyboard.press(key)
    pg.wait_for_timeout(300)


def open_menu_at(pg, xy):
    """Right-click a point; the visible menu items' texts."""
    pg.mouse.click(*xy, button='right')
    pg.wait_for_timeout(300)
    return pg.evaluate("""() => [...document.querySelectorAll('#context-menu .menu-option')]
        .filter(el => el.offsetParent !== null && getComputedStyle(el).display !== 'none'
            && !el.classList.contains('menu-disabled'))
        .map(el => el.textContent.trim())""")


def pick_menu(pg, text):
    pg.locator('#context-menu .menu-option', has_text=text).first.click()
    pg.wait_for_timeout(400)


def clears(items):
    return [t for t in items if t.startswith('Clear')]


def cabs_of(state, num):
    return next((c['cabs'] for c in state['runs'] if c['num'] == num), None)


def nums(state):
    return [c['num'] for c in state['runs']]


def runs_but(state, gone):
    return {c['num']: c['cabs'] for c in state['runs'] if c['num'] not in gone}


# ── Power ─────────────────────────────────────────────────────────────────

def labels_of(state, nums_=None):
    return {c['num']: c['label'] for c in state['runs'] if nums_ is None or c['num'] in nums_}


def test_the_wall_is_what_the_docstring_says(page):
    (wall,) = setup(page)
    s = read(page, wall)
    assert nums(s) == list(range(1, 9))
    assert [c['label'] for c in s['runs']] == [
        'S1-1', 'S1-2', 'S1-3', 'S1-4', 'S1-5', 'S1-6', 'S2-1', 'S2-2']
    for col in range(4):
        assert cabs_of(s, col + 1) == [[r, col, 'Wall'] for r in range(4)]
        assert cabs_of(s, col + 5) == [[4, col, 'Wall']]


def test_clear_one_circuit_leaves_its_panels_unwired(page):
    """Cabled across (tl-h) each row of four is a circuit: S1-1 to S1-5."""
    (wall,) = setup(page, pattern='tl-h')
    before = read(page, wall)
    assert nums(before) == [1, 2, 3, 4, 5]
    items = open_menu_at(page, cab(page, 1, 1))
    assert 'Clear circuit S1-2' in items, items
    pick_menu(page, 'Clear circuit S1-2')
    s = read(page, wall)
    assert 2 not in nums(s), s['runs']
    assert runs_but(s, [2]) == runs_but(before, [2])
    assert labels_of(s) == labels_of(before, [1, 3, 4, 5])
    assert s['unwired'] == 4
    assert s['cleared']['nums'] == [2]
    assert s['history'][-1] == 'Clear Circuits'
    assert s['editing'] == 2, 'S1-2 opens for drawing'
    msg = said(page)[-1]
    assert 'Circuit S1-2 is cleared: 4 panels are unwired.' in msg, msg
    assert 'Draw S1-2 on the cleared panels' in msg, msg
    # The binder warns while it is not drawn.
    notes = page.evaluate("(id) => window.app.clearedRunsNotes([window.app.project.layers.find(l => l.id === id)], 'power')", wall)
    assert notes and '4 panels cleared from circuits are not drawn yet' in notes[0], notes


def test_drawing_after_a_clear_reuses_the_number_and_settles(page):
    (wall,) = setup(page, pattern='tl-h')
    before = read(page, wall)
    open_menu_at(page, cab(page, 1, 1))
    pick_menu(page, 'Clear circuit S1-2')
    # right to left this time
    for col in (3, 2, 1, 0):
        click_at(page, cab(page, 1, col))
    assert not [m for m in errors(page) if 'already wired' in m], errors(page)
    s = read(page, wall)
    assert cabs_of(s, 2) == [[1, c, 'Wall'] for c in (3, 2, 1, 0)]
    press(page, 'Enter')
    s = read(page, wall)
    assert s['cleared'] is None, 'every cleared panel drawn: the store goes'
    assert s['editing'] is None
    assert runs_but(s, [2]) == runs_but(before, [2])
    assert labels_of(s) == labels_of(before)
    assert s['history'][-1] == 'Close Up Circuits'


def test_the_owners_example_the_third_circuit_becomes_two_and_stays_automatic(page):
    """"Let's say I have three circuits, can I rewrite the first two to
    combine them? The third circuit should become two." Four cabinets in a
    row, column 1 already redrawn by hand as circuit 2: the walk lays column
    0 as circuit 1 and columns 2-3 as circuit 3."""
    (wall,) = setup(page, cols=4, rows=1, overrides=[2], paths={'2': [{'row': 0, 'col': 1}]})
    before = read(page, wall)
    assert {c['num']: [x[:2] for x in c['cabs']] for c in before['runs']} == {
        1: [[0, 0]], 2: [[0, 1]], 3: [[0, 2], [0, 3]]}, before['runs']
    drag(page, (0, 0), (0, 1), 'Alt')
    items = open_menu_at(page, cab(page, 0, 0))
    assert 'Clear circuits S1-1 and S1-2' in items, items
    pick_menu(page, 'Clear circuits S1-1 and S1-2')
    s = read(page, wall)
    assert nums(s) == [3], s['runs']
    assert labels_of(s) == {3: 'S1-3'}, 'circuit 3 keeps its label while the others are drawn'
    click_at(page, cab(page, 0, 0))
    click_at(page, cab(page, 0, 1))
    press(page, 'Enter')
    s = read(page, wall)
    assert s['cleared'] is None
    assert {c['num']: [x[:2] for x in c['cabs']] for c in s['runs']} == {
        1: [[0, 0], [0, 1]], 2: [[0, 2], [0, 3]]}, s['runs']
    assert labels_of(s) == {1: 'S1-1', 2: 'S1-2'}
    assert page.evaluate("(id) => window.app.getOverrideNums(window.app.project.layers.find(l => l.id === id), 'power')", wall) == [1], (
        'the old circuit 3 is still automatic')
    # A smaller circuit lays it again, as automatic circuits always are.
    page.evaluate("""(id) => {
        const app = window.app, l = app.project.layers.find(x => x.id === id);
        l.powerAmperage = 8;
        app._circuitTailCache = null;
        app.updateLayers([l]);
        window.canvasRenderer.render();
    }""", wall)
    page.wait_for_timeout(300)
    s = read(page, wall)
    assert {c['num']: [x[:2] for x in c['cabs']] for c in s['runs']} == {
        1: [[0, 0], [0, 1]], 2: [[0, 2]], 3: [[0, 3]]}, s['runs']


def test_every_untouched_label_stays_until_the_close_up(page):
    """Clearing the leftovers S1-5, S1-6 and S2-1: S1-1 to S1-4 and S2-2
    read the same before the Clear, after it and while drawing, and the
    number being drawn reads a label no other circuit shows."""
    (wall,) = setup(page)
    before = labels_of(read(page, wall), [1, 2, 3, 4, 8])
    assert before == {1: 'S1-1', 2: 'S1-2', 3: 'S1-3', 4: 'S1-4', 8: 'S2-2'}
    drag(page, (4, 0), (4, 2), 'Alt')
    open_menu_at(page, cab(page, 4, 0))
    pick_menu(page, 'Clear circuits S1-5 to S2-1')
    s = read(page, wall)
    assert labels_of(s, [1, 2, 3, 4, 8]) == before
    drawing = page.evaluate("(id) => window.app.getPowerCircuitLabel(window.app.project.layers.find(l => l.id === id), 5)", wall)
    assert drawing == 'S1-5' and drawing not in labels_of(s).values(), (drawing, labels_of(s))
    assert 'Draw S1-5 on the cleared panels' in said(page)[-1], said(page)
    click_at(page, cab(page, 4, 2))
    press(page, 'Enter')                       # S1-5 drawn, S1-6 open
    s = read(page, wall)
    assert s['editing'] == 6
    assert labels_of(s, [1, 2, 3, 4, 8]) == before
    assert labels_of(s, [5]) == {5: 'S1-5'}
    click_at(page, cab(page, 4, 0))
    s = read(page, wall)
    assert labels_of(s, [1, 2, 3, 4, 8]) == before, 'mid-draw'
    click_at(page, cab(page, 4, 1))
    press(page, 'Escape')                      # S2-1 unused: the close-up
    s = read(page, wall)
    assert s['cleared'] is None
    assert labels_of(s) == {1: 'S1-1', 2: 'S1-2', 3: 'S1-3', 4: 'S1-4',
                            5: 'S1-5', 6: 'S1-6', 7: 'S2-1'}
    assert cabs_of(s, 7) == [[4, 3, 'Wall']]


def test_alt_sweep_clears_several_and_fewer_drawn_close_up(page):
    (wall,) = setup(page, labels={'8': 'LAST'})
    before = read(page, wall)
    drag(page, (4, 0), (4, 2), 'Alt')
    items = open_menu_at(page, cab(page, 4, 0))
    assert 'Clear circuits S1-5 to S2-1' in items, items
    assert len(clears(items)) == 1, items
    pick_menu(page, 'Clear circuits S1-5 to S2-1')
    s = read(page, wall)
    assert nums(s) == [1, 2, 3, 4, 8]
    assert runs_but(s, [5, 6, 7]) == runs_but(before, [5, 6, 7])
    assert s['unwired'] == 3 and s['editing'] == 5
    # One circuit takes all three: 6 and 7 go unused.
    for col in (0, 1, 2):
        click_at(page, cab(page, 4, col))
    press(page, 'Enter')
    s = read(page, wall)
    assert s['cleared'] is None
    assert cabs_of(s, 5) == [[4, 0, 'Wall'], [4, 1, 'Wall'], [4, 2, 'Wall']]
    assert cabs_of(s, 6) == [[4, 3, 'Wall']], 'circuit 8 closed up onto 6'
    assert nums(s) == [1, 2, 3, 4, 5, 6]
    assert s['labels'] == {'6': 'LAST'}, 'the typed name went with its cabinet'
    assert any('were not used' in m for m in said(page)), said(page)


def test_enter_opens_the_next_cleared_number_in_order(page):
    (wall,) = setup(page)
    drag(page, (4, 0), (4, 2), 'Alt')
    open_menu_at(page, cab(page, 4, 0))
    pick_menu(page, 'Clear circuits S1-5 to S2-1')
    click_at(page, cab(page, 4, 2))
    press(page, 'Enter')
    s = read(page, wall)
    assert s['editing'] == 6, 'Enter ends S1-5 and opens the next cleared number'
    assert cabs_of(s, 5) == [[4, 2, 'Wall']]
    click_at(page, cab(page, 4, 0))
    click_at(page, cab(page, 4, 1))
    press(page, 'Escape')
    s = read(page, wall)
    assert s['cleared'] is None
    assert cabs_of(s, 6) == [[4, 0, 'Wall'], [4, 1, 'Wall']]
    assert cabs_of(s, 7) == [[4, 3, 'Wall']], 'S2-1 unused: circuit 8 moved down'


def test_esc_then_alt_click_a_cleared_panel_starts_the_next(page):
    (wall,) = setup(page)
    drag(page, (4, 0), (4, 2), 'Alt')
    open_menu_at(page, cab(page, 4, 0))
    pick_menu(page, 'Clear circuits S1-5 to S2-1')
    click_at(page, cab(page, 4, 0))
    press(page, 'Escape')
    s = read(page, wall)
    assert s['editing'] is None and s['unwired'] == 2
    assert any('2 panels are unwired. Alt+click a cleared panel to draw S1-6.' in m
               for m in said(page)), said(page)
    alt_click_at(page, cab(page, 4, 1))
    s = read(page, wall)
    assert s['editing'] == 6
    assert cabs_of(s, 6) == [[4, 1, 'Wall']]


def test_a_drawn_circuit_keeps_one_circuits_limit(page):
    """Five of the cleared panels are more than one circuit takes."""
    (wall,) = setup(page)
    drag(page, (0, 1), (0, 2), 'Alt')
    open_menu_at(page, cab(page, 0, 1))
    pick_menu(page, 'Clear circuits S1-2 and S1-3')
    for (r, c) in ((0, 1), (1, 1), (2, 1), (3, 1), (0, 2)):
        click_at(page, cab(page, r, c))
    s = read(page, wall)
    assert len(cabs_of(s, 2)) == 4, s['runs']
    assert errors(page), 'the fifth cabinet is refused out loud'


def test_undo_takes_the_clear_back_in_one_step(page):
    (wall,) = setup(page)
    before = read(page, wall)
    open_menu_at(page, cab(page, 1, 1))
    pick_menu(page, 'Clear circuit S1-2')
    press(page, 'Escape')
    page.keyboard.press('Control+z')
    page.wait_for_timeout(500)
    s = read(page, wall)
    assert s['runs'] == before['runs']
    assert s['cleared'] is None


def test_save_and_reopen_keeps_the_cleared_panels(page):
    (wall,) = setup(page, pattern='tl-h')
    before = read(page, wall)
    open_menu_at(page, cab(page, 1, 1))
    pick_menu(page, 'Clear circuit S1-2')
    click_at(page, cab(page, 1, 0))
    press(page, 'Escape')
    text = page.evaluate("""async () => {
        await window.app._layerSavesSettled();
        return JSON.stringify(await (await fetch('/api/project')).json());
    }""")
    stored = next(l for l in json.loads(text)['layers'] if l['id'] == wall)
    assert stored['powerCleared']['nums'] == [2], stored.get('powerCleared')
    assert page.evaluate("(t) => window.app._openProjectText(t, { source: 'file' })", text) is True
    page.wait_for_timeout(800)
    s = read(page, wall)
    assert s['unwired'] == 3
    assert cabs_of(s, 2) == [[1, 0, 'Wall']]
    assert runs_but(s, [2]) == runs_but(before, [2])
    assert labels_of(s) == labels_of(before)
    # and drawing goes on where it stopped: S1-2 reopened with Alt+click
    alt_click_at(page, cab(page, 1, 0))
    assert read(page, wall)['editing'] == 2
    for col in (1, 2, 3):
        click_at(page, cab(page, 1, col))
    press(page, 'Escape')
    s = read(page, wall)
    assert s['cleared'] is None
    assert s['runs'] == before['runs']


def test_a_locked_screen_is_refused_with_the_locked_error(page):
    (wall,) = setup(page, locked=True)
    before = read(page, wall)
    open_menu_at(page, cab(page, 1, 1))
    pick_menu(page, 'Clear circuit S1-2')
    s = read(page, wall)
    assert s['runs'] == before['runs'] and s['cleared'] is None
    assert any('locked' in m.lower() for m in errors(page)), errors(page)
    assert s['history'] == ['Initial State']


def test_a_circuit_across_a_grouped_wall_clears_on_both_members(page):
    a, b = setup(page, group=True, pattern='tl-h')
    before = read(page, a)
    row1 = cabs_of(before, 2)
    assert {c[2] for c in row1} == {'WallA', 'WallB'}, before['runs']
    open_menu_at(page, cab(page, 1, 0))
    pick_menu(page, 'Clear circuit')
    s = read(page, a)
    assert 2 not in nums(s)
    assert runs_but(s, [2]) == runs_but(before, [2])
    unwired = page.evaluate("""([a, b]) => {
        const app = window.app, L = id => app.project.layers.find(l => l.id === id);
        return [app.clearedRingPanels(L(a), 'power').length, app.clearedRingPanels(L(b), 'power').length];
    }""", [a, b])
    assert unwired == [2, 2], unwired
    for col in (3, 2, 1, 0):
        click_at(page, cab(page, 1, col))
    press(page, 'Escape')
    s = read(page, a)
    assert s['cleared'] is None
    assert cabs_of(s, 2) == [[1, 1, 'WallB'], [1, 0, 'WallB'], [1, 1, 'WallA'], [1, 0, 'WallA']]


def test_a_circuit_on_a_distro_keeps_its_place_and_socket(page):
    """Every other circuit keeps its multi and socket; the cleared numbers
    hold their places, and a circuit drawn there takes the socket back."""
    (wall,) = setup(page, distro=True)
    before = read(page, wall)
    assert before['seats']['5'] == 'd1:1:5' and before['seats']['8'] == 'd1:2:2', before['seats']
    drag(page, (4, 0), (4, 1), 'Alt')
    items = open_menu_at(page, cab(page, 4, 0))
    label = [t for t in items if t.startswith('Clear circuits')]
    assert label, items
    pick_menu(page, label[0])
    s = read(page, wall)
    assert set(s['seats']) == {'1', '2', '3', '4', '7', '8'}, s['seats']
    for n, seat in s['seats'].items():
        assert seat == before['seats'][n], (n, s['seats'], before['seats'])
    assert labels_of(s) == labels_of(before, [1, 2, 3, 4, 7, 8])
    click_at(page, cab(page, 4, 0))
    s = read(page, wall)
    assert s['seats']['5'] == before['seats']['5']
    for n, seat in s['seats'].items():
        assert seat == before['seats'][n], (n, s['seats'], before['seats'])


def test_whole_screen_custom_offers_no_second_clear(page):
    (wall,) = setup(page, custom=True)
    items = open_menu_at(page, cab(page, 1, 1))
    page.keyboard.press('Escape')
    assert not [t for t in items if t.startswith('Clear circuit')], items


# ── Multis while a clear is pending ───────────────────────────────────────

# The multi gestures a person makes, as the tray and the menus run them:
# plug a multi (the drop of a box on a circuit, takeSocaOnto), split a
# multi (splitSocaAfter), unplug one circuit (the chip's Unplug,
# _clearCircuitChip).
GESTURES_JS = """([id, steps]) => {
    const app = window.app, l = app.project.layers.find(x => x.id === id);
    const ord = (num) => app.screenCircuits(l).findIndex(c => Number(c.num) === num) + 1;
    const multiOf = (num) => [...app._powerNaming(l).socas.values()].find(r => r.circuits.includes(num));
    for (const s of steps) {
        app._circuitTailCache = null;
        if (s[0] === 'plug') app.takeSocaOnto(l, ord(s[1]), 'd1', s[2], 'Assign Multi Distro');
        else if (s[0] === 'split') app.splitSocaAfter(l, multiOf(s[1]).index, s[2]);
        else if (s[0] === 'unplug') app._clearCircuitChip(l, multiOf(s[1]).index, s[1]);
    }
    app._circuitTailCache = null;
    return true;
}"""

STEPS = [['plug', 8, 2], ['split', 1, 2], ['plug', 2, 1], ['unplug', 8]]


def _seated(pg, wall):
    s = read(pg, wall)
    return {'seats': s['seats'], 'labels': labels_of(s)}


def test_multi_gestures_with_a_clear_pending_land_where_they_would_without_it(page):
    """The same four gestures (plug multi 2 onto SL 2, split multi 1 after
    its 2nd circuit, plug the first part onto SL 1, unplug circuit 8) on
    the wall as it is, and on the wall with S1-5 and S1-6 cleared and drawn
    back after: every circuit ends on the same multi and socket with the
    same label."""
    (wall,) = setup(page, distroIdle=True)
    page.evaluate(GESTURES_JS, [wall, STEPS])
    page.wait_for_timeout(300)
    want = _seated(page, wall)
    assert want['seats']['1'].startswith('d1:') and want['seats']['7'].startswith('d1:'), want
    (wall,) = setup(page, distroIdle=True)
    drag(page, (4, 0), (4, 1), 'Alt')
    open_menu_at(page, cab(page, 4, 0))
    pick_menu(page, 'Clear circuits S1-5 and S1-6')
    press(page, 'Escape')
    page.evaluate(GESTURES_JS, [wall, STEPS])
    page.wait_for_timeout(300)
    mid = _seated(page, wall)
    for n in ('1', '2', '3', '4', '7', '8'):
        assert mid['seats'][n] == want['seats'][n], (n, mid, want)
        assert mid['labels'][int(n)] == want['labels'][int(n)], (n, mid, want)
    alt_click_at(page, cab(page, 4, 0))
    press(page, 'Enter')                       # S1-5 drawn, S1-6 open
    click_at(page, cab(page, 4, 1))
    press(page, 'Escape')
    s = read(page, wall)
    assert s['cleared'] is None
    got = _seated(page, wall)
    assert got == want, json.dumps({'got': got, 'want': want})


def test_a_multi_split_on_a_held_place_keeps_every_circuit_where_it_was(page):
    """Split multi 1 after its 3rd circuit while S1-5 and S1-6 are held:
    the cut lands after circuit 3, the held places stay with circuit 4."""
    (wall,) = setup(page)
    page.evaluate(GESTURES_JS, [wall, [['split', 1, 3]]])
    page.wait_for_timeout(300)
    want = _seated(page, wall)
    (wall,) = setup(page)
    drag(page, (4, 0), (4, 1), 'Alt')
    open_menu_at(page, cab(page, 4, 0))
    pick_menu(page, 'Clear circuits S1-5 and S1-6')
    press(page, 'Escape')
    page.evaluate(GESTURES_JS, [wall, [['split', 1, 3]]])
    page.wait_for_timeout(300)
    assert labels_of(read(page, wall), [1, 2, 3, 4, 7, 8]) == {k: v for k, v in want['labels'].items()
                                                              if k in (1, 2, 3, 4, 7, 8)}
    alt_click_at(page, cab(page, 4, 0))
    press(page, 'Enter')
    click_at(page, cab(page, 4, 1))
    press(page, 'Escape')
    got = _seated(page, wall)
    assert got == want, json.dumps({'got': got, 'want': want})


def test_a_multi_plugged_with_a_clear_pending_keeps_its_sockets_through_the_close_up(page):
    """Plug multi 1 (S1-1 to S1-4, with S1-5 and S1-6 held) onto SL 1 (the
    box dropped on S1-4 takes S1-1 to S1-4) and
    multi 2 onto SL 2 while the clear is pending; draw one circuit over
    both cleared panels. It takes socket 5 of SL 1, S1-6 goes unused, and
    the circuits after it move down a number on the sockets they had."""
    (wall,) = setup(page, distroIdle=True)
    drag(page, (4, 0), (4, 1), 'Alt')
    open_menu_at(page, cab(page, 4, 0))
    pick_menu(page, 'Clear circuits S1-5 and S1-6')
    press(page, 'Escape')
    page.evaluate(GESTURES_JS, [wall, [['plug', 4, 1], ['plug', 8, 2]]])
    page.wait_for_timeout(300)
    mid = read(page, wall)
    assert [mid['seats'][str(n)] for n in (1, 2, 3, 4)] == ['d1:1:1', 'd1:1:2', 'd1:1:3', 'd1:1:4'], mid['seats']
    assert mid['seats']['7'] == 'd1:2:1' and mid['seats']['8'] == 'd1:2:2', mid['seats']
    alt_click_at(page, cab(page, 4, 0))
    click_at(page, cab(page, 4, 1))
    press(page, 'Escape')
    s = read(page, wall)
    assert s['cleared'] is None
    assert cabs_of(s, 5) == [[4, 0, 'Wall'], [4, 1, 'Wall']]
    assert [s['seats'][str(n)] for n in (1, 2, 3, 4, 5)] == [
        'd1:1:1', 'd1:1:2', 'd1:1:3', 'd1:1:4', 'd1:1:5'], s['seats']
    assert s['seats']['6'] == 'd1:2:1' and s['seats']['7'] == 'd1:2:2', s['seats']
    assert cabs_of(s, 6) == cabs_of(mid, 7) and cabs_of(s, 7) == cabs_of(mid, 8)


# ── A screen fed from several kinds of source ─────────────────────────────

def test_a_screen_fed_from_two_sources_holds_its_labels_too(page):
    """Rows of four 800 W cabinets (one 208 V circuit each, cabled across:
    nine rows, multis 1-6 and 7-9), an L21-30 Edison box dropped on circuit
    7: from there each 120 V circuit takes one cabinet. Clearing S1-6 (the
    screen's own) and the first Edison circuit leaves every other
    circuit's label and source as they were while drawing, and after."""
    (wall,) = setup(page, mixed=True, pattern='tl-h', rows=9, watts=800)
    page.evaluate("""(id) => {
        const app = window.app, l = app.project.layers.find(x => x.id === id);
        const rec = [...app._powerNaming(l).socas.values()].find(r => r.circuits.includes(7));
        app._plug80Again(() => app._dockDropSlot({ type: 'slot', distroId: 'd1', number: 2,
            output: 'l2130e', title: 'BOX' }, { kind: 'run', layerId: id, socaIndex: rec.index, num: 7 }));
        app._circuitTailCache = null;
    }""", wall)
    page.wait_for_timeout(400)
    page.evaluate("() => window.app.resetHistory('Initial State')")
    volts = """(id) => { const app = window.app, l = app.project.layers.find(x => x.id === id);
        app._circuitTailCache = null;
        return Object.fromEntries(app.screenCircuits(l).map(c => [c.num, app.circuitPowerSpec(l, c.num).volts])); }"""
    before = read(page, wall)
    vb = page.evaluate(volts, wall)
    assert vb['6'] == 208 and vb['7'] == 120, vb
    assert len(before['runs']) == 18, before['runs']
    page.evaluate("(id) => window.app.clearRuns(window.app.project.layers.find(l => l.id === id), 'power', [6, 7])", wall)
    page.wait_for_timeout(300)
    s = read(page, wall)
    assert labels_of(s) == labels_of(before, [n for n in range(1, 19) if n not in (6, 7)]), (labels_of(s), labels_of(before))
    vm = page.evaluate(volts, wall)
    assert all(vm[k] == vb[k] for k in vm), (vm, vb)
    drawing = page.evaluate("(id) => window.app.getPowerCircuitLabel(window.app.project.layers.find(l => l.id === id), 6)", wall)
    assert drawing == labels_of(before)[6], drawing
    for col in range(4):
        click_at(page, cab(page, 5, col))
    press(page, 'Enter')                       # S1-6 drawn, the Edison one open
    s = read(page, wall)
    assert s['editing'] == 7
    assert labels_of(s, [n for n in range(1, 19) if n != 7]) == labels_of(before, [n for n in range(1, 19) if n != 7])
    click_at(page, cab(page, 6, 0))
    press(page, 'Escape')
    s = read(page, wall)
    assert s['cleared'] is None
    assert labels_of(s) == labels_of(before)
    assert page.evaluate(volts, wall) == vb


# ── Every path onto a held place takes it ─────────────────────────────────

def _clear_leftovers_on_distro(page):
    (wall,) = setup(page, distro=True)
    before = read(page, wall)
    drag(page, (4, 0), (4, 1), 'Alt')
    items = open_menu_at(page, cab(page, 4, 0))
    pick_menu(page, [t for t in items if t.startswith('Clear circuits')][0])
    return wall, before


def test_a_held_place_drawn_by_pattern_fill_takes_its_socket(page):
    """S1-5 drawn by selecting its cabinet and pressing a pattern button,
    not by a click: it takes the socket it had, like a click."""
    wall, before = _clear_leftovers_on_distro(page)
    page.evaluate("""(id) => {
        const app = window.app, l = app.project.layers.find(x => x.id === id);
        app.powerCustomSelection.clear();
        app.powerCustomSelection.add(app.getScopedPanelKey(l.id, app.getPanelByRowCol(l, 4, 0)));
        app._applyPatternFill('power', 'tl-h');
        app.powerCustomSelection.clear();
    }""", wall)
    page.wait_for_timeout(300)
    s = read(page, wall)
    assert cabs_of(s, 5) == [[4, 0, 'Wall']], s['runs']
    assert s['seats']['5'] == before['seats']['5'], (s['seats'], before['seats'])
    for n in ('1', '2', '3', '4', '7', '8'):
        assert s['seats'][n] == before['seats'][n], (n, s['seats'], before['seats'])


def test_a_held_place_written_by_any_path_takes_its_socket_at_the_next_step(page):
    """A path written straight onto the cleared number (a paste, a copied
    pattern) takes the place when the step is recorded."""
    wall, before = _clear_leftovers_on_distro(page)
    page.evaluate("""(id) => {
        const app = window.app, l = app.project.layers.find(x => x.id === id);
        l.powerCustomPaths[6] = [{ row: 4, col: 1 }];
        if (!app.getOverrideNums(l, 'power').includes(6)) l.powerCustomOverrides = [...l.powerCustomOverrides, 6];
        app.saveState('Power Custom Path Edit');
    }""", wall)
    s = read(page, wall)
    assert s['seats']['6'] == before['seats']['6'], (s['seats'], before['seats'])
    for n in ('1', '2', '3', '4', '7', '8'):
        assert s['seats'][n] == before['seats'][n], (n, s['seats'], before['seats'])
    assert labels_of(s, [6]) == labels_of(before, [6])


def test_a_circuit_emptied_mid_draw_gets_its_place_back(page):
    """S1-5 drawn, then Clear Circuit in the sidebar while it is redrawn:
    it is a held place again on its socket, and drawn once more it takes
    that socket back."""
    wall, before = _clear_leftovers_on_distro(page)
    click_at(page, cab(page, 4, 0))
    assert read(page, wall)['seats']['5'] == before['seats']['5']
    page.evaluate("() => document.getElementById('power-custom-clear-circuit').click()")
    page.wait_for_timeout(300)
    s = read(page, wall)
    assert 5 not in nums(s), s['runs']
    for n in ('1', '2', '3', '4', '7', '8'):
        assert s['seats'][n] == before['seats'][n], (n, s['seats'], before['seats'])
        assert labels_of(s, [int(n)]) == labels_of(before, [int(n)])
    held = page.evaluate("(id) => window.app.getPowerCircuitLabel(window.app.project.layers.find(l => l.id === id), 5)", wall)
    assert held == labels_of(before)[5], held
    click_at(page, cab(page, 4, 0))
    s = read(page, wall)
    assert s['seats']['5'] == before['seats']['5'], (s['seats'], before['seats'])



def test_more_circuits_than_cleared_take_the_next_socket_and_the_rest_move_down(page):
    """Sixteen rows, one circuit each; multi 2 split after its 4th circuit
    (S2-1 to S2-4), the box grid making S3 (11-12) and S4 (13-16) after it.
    Clearing S2-4 and drawing two circuits on its row: the second takes the
    number after it and the next socket in wall order (S3-1, after the
    split), and every circuit after it moves down one socket, onto the next
    multi where one fills, as the walk would lay them; numbers move up one,
    each typed name with its circuit."""
    (wall,) = setup(page, pattern='tl-h', rows=16, zoom=0.15, labels={'11': 'ELEVEN'})
    page.evaluate(GESTURES_JS, [wall, [['split', 7, 4]]])
    page.wait_for_timeout(300)
    page.evaluate("() => window.app.resetHistory('Initial State')")
    before = read(page, wall)
    assert labels_of(before, [7, 10, 12, 13, 16]) == {7: 'S2-1', 10: 'S2-4', 12: 'S3-2', 13: 'S4-1', 16: 'S4-4'}, labels_of(before)
    page.evaluate("(id) => window.app.clearRuns(window.app.project.layers.find(l => l.id === id), 'power', [10])", wall)
    page.wait_for_timeout(300)
    click_at(page, cab(page, 9, 0))
    click_at(page, cab(page, 9, 1))
    press(page, 'Enter')
    s = read(page, wall)
    assert s['editing'] == 11, s
    assert s['labels'] == {'12': 'ELEVEN'}, s['labels']
    held = page.evaluate("(id) => window.app.getPowerCircuitLabel(window.app.project.layers.find(l => l.id === id), 11)", wall)
    assert held == 'S3-1', held
    # each circuit after it: its cabinets one number up, one socket down
    order = ['S3-1', 'S3-2', 'S4-1', 'S4-2', 'S4-3', 'S4-4', 'S4-5']
    for n in range(11, 17):
        assert cabs_of(s, n + 1) == cabs_of(before, n), n
        if n != 11:
            assert labels_of(s, [n + 1])[n + 1] == order[order.index(labels_of(before, [n])[n]) + 1], (
                n, labels_of(s), labels_of(before))
    click_at(page, cab(page, 9, 2))
    click_at(page, cab(page, 9, 3))
    press(page, 'Escape')
    s = read(page, wall)
    assert s['cleared'] is None
    assert cabs_of(s, 10) == [[9, 0, 'Wall'], [9, 1, 'Wall']]
    assert cabs_of(s, 11) == [[9, 2, 'Wall'], [9, 3, 'Wall']]
    assert labels_of(s, [10, 11]) == {10: 'S2-4', 11: 'S3-1'}
    for n in range(11, 17):
        assert cabs_of(s, n + 1) == cabs_of(before, n), n


def test_more_circuits_than_cleared_on_a_full_plugged_multi_move_the_rest_down_plugged(page):
    """Eight rows cabled across, one circuit each, both multis on SL: S1
    full (circuits 1-6), S2 holding 7-8. Clearing S1-3 and S1-4 and drawing
    three circuits on their rows: the third takes socket 5 of S1, old 5
    moves to socket 6, old 6 onto S2's socket 1 and old 7 and 8 down one
    socket each, all still plugged into SL, a typed name with its circuit."""
    (wall,) = setup(page, pattern='tl-h', rows=8, zoom=0.2, distro=True, labels={'7': 'SEVEN'})
    before = read(page, wall)
    assert [before['seats'][str(n)] for n in range(1, 9)] == [
        'd1:1:1', 'd1:1:2', 'd1:1:3', 'd1:1:4', 'd1:1:5', 'd1:1:6', 'd1:2:1', 'd1:2:2'], before['seats']
    page.evaluate("(id) => window.app.clearRuns(window.app.project.layers.find(l => l.id === id), 'power', [3, 4])", wall)
    page.wait_for_timeout(300)
    click_at(page, cab(page, 2, 0))
    click_at(page, cab(page, 2, 1))
    press(page, 'Enter')
    click_at(page, cab(page, 2, 2))
    click_at(page, cab(page, 2, 3))
    press(page, 'Enter')
    s = read(page, wall)
    assert s['editing'] == 5, s
    for col in range(4):
        click_at(page, cab(page, 3, col))
    press(page, 'Escape')
    s = read(page, wall)
    assert s['cleared'] is None
    assert [cabs_of(s, n) for n in (3, 4, 5)] == [
        [[2, 0, 'Wall'], [2, 1, 'Wall']], [[2, 2, 'Wall'], [2, 3, 'Wall']],
        [[3, c, 'Wall'] for c in range(4)]], s['runs']
    for n in (5, 6, 7, 8):
        assert cabs_of(s, n + 1) == cabs_of(before, n), n
    assert [s['seats'][str(n)] for n in range(1, 10)] == [
        'd1:1:1', 'd1:1:2', 'd1:1:3', 'd1:1:4', 'd1:1:5', 'd1:1:6',
        'd1:2:1', 'd1:2:2', 'd1:2:3'], s['seats']
    assert s['labels'] == {'8': 'SEVEN'}, s['labels']


def test_all_of_one_sources_circuits_cleared_keep_their_own_source(page):
    """Seven rows of four 800 W cabinets, an L21-30 Edison box dropped on
    circuit 7 (its row laid again at one cabinet a circuit: 7 to 10).
    Clearing every Edison circuit: while none is drawn their places read
    the Edison box's labels, and drawn again they are on it at 120 V."""
    (wall,) = setup(page, mixed=True, pattern='tl-h', rows=7, watts=800)
    page.evaluate("""(id) => {
        const app = window.app, l = app.project.layers.find(x => x.id === id);
        const rec = [...app._powerNaming(l).socas.values()].find(r => r.circuits.includes(7));
        app._plug80Again(() => app._dockDropSlot({ type: 'slot', distroId: 'd1', number: 2,
            output: 'l2130e', title: 'BOX' }, { kind: 'run', layerId: id, socaIndex: rec.index, num: 7 }));
        app._circuitTailCache = null;
    }""", wall)
    page.wait_for_timeout(400)
    page.evaluate("() => window.app.resetHistory('Initial State')")
    volts = """(id) => { const app = window.app, l = app.project.layers.find(x => x.id === id);
        app._circuitTailCache = null;
        return Object.fromEntries(app.screenCircuits(l).map(c => [c.num, app.circuitPowerSpec(l, c.num).volts])); }"""
    label = "([id, n]) => window.app.getPowerCircuitLabel(window.app.project.layers.find(l => l.id === id), n)"
    before = read(page, wall)
    vb = page.evaluate(volts, wall)
    assert nums(before) == list(range(1, 11)) and [vb[str(n)] for n in (6, 7, 10)] == [208, 120, 120], (nums(before), vb)
    page.evaluate("(id) => window.app.clearRuns(window.app.project.layers.find(l => l.id === id), 'power', [7, 8, 9, 10])", wall)
    page.wait_for_timeout(300)
    s = read(page, wall)
    assert labels_of(s) == labels_of(before, [1, 2, 3, 4, 5, 6])
    for n in (7, 8, 9, 10):
        assert page.evaluate(label, [wall, n]) == labels_of(before)[n], n
    for col in range(4):
        click_at(page, cab(page, 6, col))
        press(page, 'Enter')
    press(page, 'Escape')
    s = read(page, wall)
    assert s['cleared'] is None
    assert labels_of(s) == labels_of(before)
    assert page.evaluate(volts, wall) == vb


# ── Data ──────────────────────────────────────────────────────────────────

def test_data_the_wall_is_six_ports(page):
    (wall,) = setup(page, kind='data')
    s = read(page, wall, 'data')
    assert nums(s) == [1, 2, 3, 4, 5, 6]
    assert cabs_of(s, 3) == [[1, c, 'DataWall'] for c in range(8)]


def test_data_clear_ports_and_draw_them_again(page):
    (wall,) = setup(page, kind='data')
    before = read(page, wall, 'data')
    page.locator('[data-mode="data-flow"]').click()
    page.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    page.evaluate("() => { const r = window.canvasRenderer; r.zoom = 0.12; r.panX = 80; r.panY = 80; r.render(); }")
    page.evaluate("(id) => window.app._portPicks = { kind: 'data', layerId: id, nums: [3, 4] }", wall)
    items = open_menu_at(page, dcab(page, 1, 2))
    assert 'Clear panels of ports P3 and P4' in items, items
    pick_menu(page, 'Clear panels of ports P3 and P4')
    s = read(page, wall, 'data')
    assert nums(s) == [1, 2, 5, 6]
    assert runs_but(s, [3, 4]) == runs_but(before, [3, 4])
    assert s['unwired'] == 16 and s['editing'] == 3
    assert s['history'][-1] == 'Clear Ports'
    # P3 right to left over the row's right half, then P4 the left half
    for c in range(15, 7, -1):
        click_at(page, dcab(page, 1, c))
    press(page, 'Enter')
    s = read(page, wall, 'data')
    assert s['editing'] == 4
    for c in range(8):
        click_at(page, dcab(page, 1, c))
    press(page, 'Escape')
    s = read(page, wall, 'data')
    assert s['cleared'] is None
    assert cabs_of(s, 3) == [[1, c, 'DataWall'] for c in range(15, 7, -1)]
    assert cabs_of(s, 4) == [[1, c, 'DataWall'] for c in range(8)]
    assert runs_but(s, [3, 4]) == runs_but(before, [3, 4])
    page.locator('[data-mode="power"]').click()
    page.wait_for_function("() => window.canvasRenderer.viewMode === 'power'")


def _scr_wall(**extra):
    panels = []
    for r in range(3):
        for c in range(16):
            panels.append({'id': r * 16 + c + 1, 'number': r * 16 + c + 1, 'row': r, 'col': c,
                           'x': c * 192, 'y': r * 384, 'width': 192, 'height': 384,
                           'hidden': False, 'blank': False, 'halfTile': 'none'})
    layer = {'id': 7, 'name': 'DataWall', 'columns': 16, 'rows': 3,
             'cabinet_width': 192, 'cabinet_height': 384, 'offset_x': 0, 'offset_y': 0,
             'flowPattern': 'tl-h', 'portMappingMode': 'organized', 'portNumberOrder': 'across',
             'processorType': 'novastar-armor', 'bitDepth': 8, 'frameRate': 60, 'lowLatency': False,
             'customPortPaths': {}, 'customPortOverrides': [], 'panels': panels}
    layer.update(extra)
    return layer


def _scr_ports(layer):
    import scr_project
    by = {}
    for it in scr_project.calculate_port_assignments(layer):
        by.setdefault(it['port'], []).append([it['panel']['row'], it['panel']['col']])
    return by


def test_the_processor_export_walks_cleared_ports_as_the_app_does():
    """The SCR export (scr_project) holds the cleared numbers and leaves the
    cleared cabinets out, so its ports are the app's."""
    import os
    import sys
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))
    plain = _scr_ports(_scr_wall())
    assert sorted(plain) == [1, 2, 3, 4, 5, 6]
    held = _scr_ports(_scr_wall(customPortCleared={
        'nums': [3, 4], 'cells': [{'row': 1, 'col': c} for c in range(16)]}))
    assert sorted(held) == [1, 2, 5, 6], held.keys()
    for n in (1, 2, 5, 6):
        assert held[n] == plain[n], n
    # whole-screen custom keeps none of it
    import scr_project
    assert scr_project.cleared_ports(_scr_wall(flowPattern='custom', customPortCleared={
        'nums': [3], 'cells': []})) == ([], set())

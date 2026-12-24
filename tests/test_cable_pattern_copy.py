"""Copy cable pattern from <screen>, on the right-click menu of the Data and
Power tabs (app-cable-copy.js).

  * It is offered on the screen under the pointer, when the show has another
    one identical to it: the same columns, rows, cabinet in pixels and
    millimeters, half edges, hidden, blank and half cabinets, turned the same
    way. One match is a plain row naming it, several are a list.
  * The copy draws the same runs, whatever made them: a pattern, Organized or
    Max, the port or circuit order, runs drawn or redrawn by hand, 2fers and
    3fers. Whatever was left on the target by an earlier drawing is gone,
    here and on the server.
  * Feeds never travel. The target's own go the way a pattern tile leaves
    them: ports past the last let go, circuits that changed are unplugged.
  * Settings that differ (voltage, processor) stay as they are: a run by hand
    that would be past the limit refuses the copy, and a pattern that packs
    another way is copied and said.
  * A group is one wall. A locked screen is never written. One undo step.

Real right-clicks and clicks, except where a rule is asked of the verb.
"""

import pytest

from conftest import open_app, settled
from test_box_power_runs import POINT_JS, QUIET, ROWS_JS, SHOW_JS, col


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    context.add_init_script(QUIET)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg, errors
    pg.wait_for_timeout(50)
    context.close()


# Fields set on screens by name, here and on the server, and history started
# again there: what a test's show is before the copy.
EDIT_JS = """async (edits) => {
    const app = window.app;
    const send = (url, method, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}) }).then(r => r.json());
    for (const [name, fields] of Object.entries(edits)) {
        const l = app.project.layers.find(x => x.name === name);
        const { hide, blank, ...rest } = fields;
        const id = ([r, c]) => l.panels.find(p => p.row === r && p.col === c).id;
        if (hide) await send(`/api/layer/${l.id}/panels/set_hidden`, 'POST', { panels: hide.map(q => ({ id: id(q), hidden: true })) });
        for (const q of blank || []) await send(`/api/layer/${l.id}/panel/${id(q)}/toggle`, 'POST');
        await send(`/api/layer/${l.id}`, 'PUT', rest);
    }
    if (Object.keys(edits).length) {
        app.project = await (await fetch('/api/project')).json();
        app.dedupeProjectLayers('cable_pattern_copy');
        app.selectLayer(app.project.layers[0]);
        await app.refreshProcessors();
    }
    app._circuitTailCache = null;
    app.resetHistory('Initial State');
    app.loadLayerToInputs();
    window.canvasRenderer.render();
}"""

# A wall's runs as [run number, its cabinets in order], the group's screens
# by their place in it.
RUNS_JS = """([kind, names]) => {
    const app = window.app;
    app._circuitTailCache = null;
    const walls = names.map(n => app.project.layers.find(l => l.name === n));
    const at = new Map(walls.map((l, i) => [l.id, i]));
    const out = [];
    walls.forEach((l, i) => {
        if (kind === 'power') {
            app.screenCircuits(l).forEach(c => out.push([i, c.num, (c.runIds || [c.num]).length,
                c.panels.map((p, k) => [at.get(((c.layers && c.layers[k]) || l).id), p.row, p.col].join())]));
            return;
        }
        const ports = {};
        if (app.isCustomFlow(l)) Object.entries(l.customPortPaths || {}).forEach(([n, path]) => {
            ports[n] = app.getResolvedPathPanels(l, path, 'data').map(h => [at.get(h.layer.id), h.panel.row, h.panel.col].join()); });
        else app.calculatePortAssignments(l).forEach(a => { if (a.port) (ports[a.port] = ports[a.port] || [])
            .push([at.get(a.layerId ?? l.id), a.panel.row, a.panel.col].join()); });
        Object.entries(ports).forEach(([n, p]) => out.push([i, Number(n), 1, p]));
    });
    return out;
}"""

# Every stored field of a screen, nothing stored reading the same however it
# is written; `from` the page or the server.
STORED_JS = """async ([name, from]) => {
    if (from === 'server') await window.app._layerSavesSettled();
    const p = from === 'server' ? await (await fetch('/api/project')).json() : window.app.project;
    const l = p.layers.find(x => x.name === name), out = {};
    const bare = (v) => (v === null || v === undefined || v === '' || v === false
        || (typeof v === 'object' && !Object.keys(v).length));
    Object.keys(l).sort().forEach(k => { if (k[0] !== '_' && !bare(l[k])) out[k] = l[k]; });
    return JSON.parse(JSON.stringify(out));
}"""

TOASTS_JS = "() => [...document.querySelectorAll('#app-toast-host > div')].map(t => t.textContent)"
DATA = ('flowPattern', 'lastFlowPattern', 'portMappingMode', 'portNumberOrder', 'customPortPaths',
        'customPortIndex', 'customPortOverrides')
POWER = ('powerFlowPattern', 'lastPowerFlowPattern', 'powerOrganized', 'powerMaximize', 'powerNumberOrder',
         'powerCustomPath', 'powerCustomPaths', 'powerCustomIndex', 'powerCustomOverrides', 'powerSplitters')
FEEDS = ('powerSocaDistro', 'powerSocaNumber', 'powerSocaPhasePos', 'powerSocaPhaseOffset', 'powerSocaNames',
         'powerSocaLengths', 'powerCircuitCables', 'powerSocaSplits', 'powerLabelOverrides', 'powerSources')

STEPS = lambda *runs: {str(i + 1): [dict(zip(('row', 'col'), q)) for q in run]  # noqa: E731
                       for i, run in enumerate(runs)}
# Port and circuit runs drawn by hand on a 4 x 6 wall, two of them odd.
BY_HAND = STEPS([[0, 0], [0, 1], [1, 1], [1, 0]], [[0, 2], [0, 3]], col(2, 4, 2), col(3, 4, 2))
# What an earlier drawing left behind on the target.
LEFT = {
    'customPortPaths': STEPS(col(3, 6), [[5, 0]]), 'customPortOverrides': [2], 'customPortIndex': 5,
    'portNumberOrder': 'down', 'powerCustomPaths': STEPS(col(3, 6), [[5, 0]]), 'powerCustomOverrides': [2],
    'powerCustomIndex': 5, 'powerNumberOrder': 'down',
    'powerSplitters': {'enabled': True, 'maxWays': 2, 'manual': {'merge': [[1, 2]], 'split': [3], 'space': 'auto'}},
}


def show(pg, screens=None, edits=None, view='power', **o):
    """SR and SL, 4 x 6 and alike, unless `screens` says otherwise."""
    pg.evaluate("() => document.querySelectorAll('#app-toast-host > div').forEach(t => t.remove())")
    if screens is None:
        screens = [{'name': 'SR', 'cols': 4, 'rows': 6}, {'name': 'SL', 'cols': 4, 'rows': 6, 'x': 1000}]
    pg.evaluate(SHOW_JS, {'screens': screens, **o})
    pg.evaluate(EDIT_JS, edits or {})
    pg.locator(f'[data-mode="{view}"]').click()
    pg.wait_for_function('(m) => window.canvasRenderer.viewMode === m', arg=view)
    pg.evaluate("() => { window.canvasRenderer.fitToView(true); window.canvasRenderer.render(); }")
    pg.wait_for_timeout(100)


def right_click(pg, name, row=1, column=1):
    at = pg.evaluate(POINT_JS, [name, row, column])
    pg.mouse.click(at['x'], at['y'], button='right')
    pg.wait_for_timeout(80)
    return [r for r in pg.evaluate(ROWS_JS) if 'cable pattern' in r['label']]


def offered(pg, name, **at):
    rows = right_click(pg, name, **at)
    names = pg.evaluate("() => [...document.querySelectorAll('#cable-copy-submenu > .menu-option')].map(e => e.textContent)")
    pg.keyboard.press('Escape')
    labels = [r['label'] for r in rows]
    return labels + ([names] if names else [])


def copy(pg, name):
    """Right-click `name` and pick its one match."""
    rows = right_click(pg, name)
    assert [r['action'] for r in rows] == ['cable-copy-one'], rows
    pg.locator('#context-menu .cable-copy-one').click()
    assert pg.evaluate("() => document.getElementById('context-menu').style.display") == 'none'
    pg.wait_for_timeout(150)


def verb(pg, kind, source, target):
    done = pg.evaluate("""([kind, a, b]) => { const id = n => window.app.project.layers.find(l => l.name === n).id;
        return window.app.copyCablePattern(kind, id(a), id(b)); }""", [kind, source, target])
    pg.wait_for_timeout(100)
    return done


def runs(pg, kind, *names):
    return pg.evaluate(RUNS_JS, [kind, list(names)])


def stored(pg, name, where='page'):
    return pg.evaluate(STORED_JS, [name, where])


def toasts(pg):
    return pg.evaluate(TOASTS_JS)


def steps(pg):
    return pg.evaluate("() => window.app.historyIndex")


def undo(pg, redo=False):
    pg.evaluate("(r) => (r ? window.app.redo() : window.app.undo())", redo)
    pg.wait_for_timeout(250)


# ── where it is offered ───────────────────────────────────────────────────

@pytest.mark.parametrize('view', ['power', 'data-flow'])
def test_one_match_is_a_plain_row_and_a_screen_without_one_has_none(page, view):
    pg, errors = page
    show(pg, [{'name': 'SR', 'cols': 4, 'rows': 6}, {'name': 'SL', 'cols': 4, 'rows': 6, 'x': 1000},
              {'name': 'BIG', 'cols': 5, 'rows': 6, 'y': 1300}, {'name': 'ODD', 'cols': 4, 'rows': 6, 'x': 1100, 'y': 1300}],
         {'ODD': {'hide': [[0, 0]]}}, view=view)
    assert offered(pg, 'SL') == ['Copy cable pattern from SR']
    assert offered(pg, 'SR') == ['Copy cable pattern from SL']
    assert offered(pg, 'BIG') == [] and offered(pg, 'ODD') == []
    # empty canvas: no screen, no row, even with a screen selected
    pg.evaluate("() => window.app.selectLayer(window.app.project.layers[0])")
    at = pg.evaluate(POINT_JS, ['SL', 0, 3])
    pg.mouse.click(at['x'] + 120, at['y'], button='right')
    assert not [r for r in pg.evaluate(ROWS_JS) if 'cable pattern' in r['label']]
    pg.keyboard.press('Escape')
    assert not errors


@pytest.mark.parametrize('view', ['pixel-map', 'cabinet-id', 'show-look'])
def test_the_other_tabs_do_not_offer_it(page, view):
    pg, errors = page
    show(pg, view=view)
    assert offered(pg, 'SL') == [] and not errors


@pytest.mark.parametrize('other', [
    {'panel_width_mm': 500, 'panel_height_mm': 500}, {'blank': [[2, 2]]}, {'halfLastRow': True},
    {'showRotation': 90}, {'showRotation': 180}, {'visible': False}],
    ids=['another panel size', 'a blank cabinet', 'a half row', 'turned 90', 'turned 180', 'hidden'])
def test_a_screen_that_is_not_identical_is_not_offered(page, other):
    pg, errors = page
    show(pg, edits={'SR': other})
    assert offered(pg, 'SL', row=0, column=0) == [], other
    if 'visible' not in other:
        before = stored(pg, 'SL')
        assert verb(pg, 'power', 'SR', 'SL') is False
        assert stored(pg, 'SL') == before
        assert 'not the same size and layout' in toasts(pg)[-1]
    assert not errors


def test_two_alike_and_turned_alike_match_and_so_do_two_models_of_one_size(page):
    pg, errors = page
    show(pg, edits={'SR': {'showRotation': 90, 'panelWatts': 150, 'manufacturer': 'A'},
                    'SL': {'showRotation': 90, 'panelWatts': 100, 'manufacturer': 'B'}})
    assert offered(pg, 'SL', row=2, column=2) == ['Copy cable pattern from SR']
    assert not errors


def test_several_are_a_list_with_their_canvas_and_long_names_stay_short(page):
    pg, errors = page
    long = 'A wall with a name somebody typed the whole load plan into, twice over, and then the date'
    show(pg, [{'name': 'SR', 'cols': 4, 'rows': 6}, {'name': 'SL', 'cols': 4, 'rows': 6, 'x': 1000, 'flow': 'br-v'},
              {'name': 'FAR', 'cols': 4, 'rows': 6, 'canvas': 2, 'flow': 'tr-h'}, {'name': long, 'cols': 4, 'rows': 6, 'x': 2000}],
         canvases=2)
    rows = right_click(pg, 'SL')
    assert [(r['action'], r['label']) for r in rows] == [('cable-copy-menu', 'Copy cable pattern from')]
    pg.locator('#context-menu .cable-copy-many').hover()
    sub = pg.locator('#cable-copy-submenu > .menu-option')
    assert sub.all_text_contents() == ['SR', 'FAR (C2)', long]
    assert [e.get_attribute('data-action') for e in sub.all()] == ['cable-copy-0', 'cable-copy-1', 'cable-copy-2']
    # cut short with dots, the whole of it in the title
    box = sub.nth(2).evaluate('e => [e.getBoundingClientRect().width, e.scrollWidth > e.clientWidth, e.title]')
    assert box[0] <= 420 and box[1] and long in box[2]
    # no two rows of the menu act alike
    acts = pg.evaluate("() => [...document.querySelectorAll('#context-menu [data-action^=cable-copy]')].map(e => e.dataset.action)")
    assert len(acts) == len(set(acts)), acts
    sub.nth(1).click()
    pg.wait_for_timeout(150)
    assert stored(pg, 'SL')['powerFlowPattern'] == 'tr-h'
    assert runs(pg, 'power', 'SL') == runs(pg, 'power', 'FAR')
    assert not errors


# ── the same drawing ──────────────────────────────────────────────────────

SPLIT = {'enabled': True, 'maxWays': 3, 'manual': {'merge': [], 'split': []}}
SOURCES = {
    'power': {
        'a pattern': {'powerFlowPattern': 'br-h'},
        'a Z pattern': {'powerFlowPattern': 'tr-v-z'},
        'Max': {'powerFlowPattern': 'tl-v', 'powerOrganized': False, 'powerMaximize': True, 'panelWatts': 700},
        'the circuit order': {'powerFlowPattern': 'tl-h', 'powerNumberOrder': 'down', 'panelWatts': 1500},
        '3fers': {'powerFlowPattern': 'tl-v', 'powerSplitters': SPLIT},
        '2fers made by hand': {'powerFlowPattern': 'tl-v', 'powerSplitters': {
            'enabled': False, 'maxWays': 3, 'manual': {'merge': [[1, 2]], 'split': [], 'space': 'auto'}}},
        'drawn by hand': {'powerFlowPattern': 'custom', 'lastPowerFlowPattern': 'bl-v', 'powerCustomPath': True,
                          'powerCustomPaths': BY_HAND, 'powerCustomIndex': 5},
        'drawn by hand and shared': {
            'powerFlowPattern': 'custom', 'lastPowerFlowPattern': 'bl-v', 'powerCustomPath': True,
            'powerCustomPaths': BY_HAND, 'powerSplitters': {
                'enabled': True, 'maxWays': 3, 'manual': {'merge': [[1, 2]], 'split': [], 'space': 'custom'}}},
        'a circuit redrawn': {'powerFlowPattern': 'tl-v', 'powerCustomPaths': STEPS([[0, 0], [0, 1], [1, 1], [1, 0]]),
                              'powerCustomOverrides': [1]},
        'a drawing left over': {'powerFlowPattern': 'tl-v', 'powerCustomPaths': BY_HAND},
    },
    'data': {
        'a pattern': {'flowPattern': 'br-v'},
        'a Z pattern': {'flowPattern': 'tr-h-z'},
        'Max': {'flowPattern': 'tl-h', 'portMappingMode': 'max-capacity'},
        'the port order': {'flowPattern': 'tl-v', 'portNumberOrder': 'across'},
        'drawn by hand': {'flowPattern': 'custom', 'lastFlowPattern': 'tr-v', 'customPortPaths': BY_HAND,
                          'customPortIndex': 5},
        'a port redrawn': {'flowPattern': 'tl-h', 'customPortPaths': STEPS([[0, 0], [0, 1], [1, 1], [1, 0]]),
                           'customPortOverrides': [1]},
        'a drawing left over': {'flowPattern': 'tl-h', 'customPortPaths': BY_HAND},
    },
}
CASES = [(kind, name) for kind, d in SOURCES.items() for name in d]


@pytest.mark.parametrize('was', ['automatic', 'drawn'])
@pytest.mark.parametrize('kind,case', CASES, ids=[f'{k} {n}' for k, n in CASES])
def test_the_copy_draws_the_same_runs_here_and_on_the_server(page, kind, case, was):
    """The runs, their order and their numbers come out the source's, with
    nothing left of what the target had; the server holds the same; and one
    undo and one redo go back and forth exactly."""
    pg, errors = page
    source = SOURCES[kind][case]
    left = dict(LEFT, panelWatts=source.get('panelWatts', 100))
    if was == 'drawn':
        left.update(flowPattern='custom', powerFlowPattern='custom', powerCustomPath=True)
    show(pg, edits={'SR': source, 'SL': left}, view='power' if kind == 'power' else 'data-flow')
    fields, others = (POWER, DATA) if kind == 'power' else (DATA, POWER)
    before, src = stored(pg, 'SL'), stored(pg, 'SR')
    want = runs(pg, kind, 'SR')
    assert want and runs(pg, kind, 'SL') != want, 'they start apart'
    at = steps(pg)
    copy(pg, 'SL')
    assert runs(pg, kind, 'SL') == want
    assert steps(pg) == at + 1, 'one undo step'
    assert toasts(pg) == []
    after = stored(pg, 'SL')
    assert {k for k in {*before, *after} if before.get(k) != after.get(k)} <= set(fields)
    assert all(after.get(k) == before.get(k) for k in others)
    assert stored(pg, 'SR') == src, 'the source is not touched'
    server = stored(pg, 'SL', 'server')
    assert {k: server.get(k) for k in fields} == {k: after.get(k) for k in fields}
    undo(pg)
    assert stored(pg, 'SL') == before
    assert {k: stored(pg, 'SL', 'server').get(k) for k in fields} == {k: before.get(k) for k in fields}
    undo(pg, redo=True)
    assert stored(pg, 'SL') == after and runs(pg, kind, 'SL') == want
    # a second copy has nothing to do, and says so
    at = steps(pg)
    copy(pg, 'SL')
    assert steps(pg) == at
    assert toasts(pg) == ['SL already has the cable pattern of SR.']
    assert not errors


@pytest.mark.parametrize('kind', ['power', 'data'])
def test_the_picture_is_the_same(page, kind):
    """Pixel for pixel: the two walls drawn by hand, at a zoom where both
    stand on whole pixels, and the picture is still the same reloaded."""
    pg, errors = page
    show(pg, [{'name': 'SR', 'cols': 4, 'rows': 6, 'x': 200, 'y': 200}, {'name': 'SL', 'cols': 4, 'rows': 6, 'x': 1200, 'y': 200}],
         {'SR': SOURCES[kind]['drawn by hand'], 'SL': LEFT}, view='power' if kind == 'power' else 'data-flow')
    # one look for both (line widths, label sizes: the screen shown first has
    # the page's own filled in), the cabling left as it is
    pg.evaluate("""(cabling) => { const [a, b] = window.app.project.layers;
        Object.keys(a).forEach(k => { if (b[k] === undefined && !cabling.includes(k)) b[k] = JSON.parse(JSON.stringify(a[k])); }); }""",
                [*DATA, *POWER])
    grab = """() => { const app = window.app, r = window.canvasRenderer;
        app.selectedLayerIds.clear();
        const names = app.project.layers.map(l => l.name);
        app.project.layers.forEach(l => { l.name = 'W'; });
        r.zoom = 0.5; r.panX = 20; r.panY = 40; r.render();
        app.project.layers.forEach((l, i) => { l.name = names[i]; });
        const k = r.canvas.width / r.canvas.getBoundingClientRect().width;
        const shot = (x) => [...r.ctx.getImageData((20 + x / 2) * k, 140 * k, 400 * k, 600 * k).data];
        const a = shot(200), b = shot(1200);
        return a.filter((v, i) => Math.abs(v - b[i]) > 8).length; }"""
    assert pg.evaluate(grab) > 1000, 'they start apart'
    copy(pg, 'SL')
    assert pg.evaluate(grab) == 0
    want = runs(pg, kind, 'SR')
    pg.evaluate("() => window.app._layerSavesSettled()")
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function('() => window.app && window.app._initialLoadComplete')
    assert runs(pg, kind, 'SL') == want == runs(pg, kind, 'SR')
    assert not errors


# ── feeds ─────────────────────────────────────────────────────────────────

FED = {'powerSocaDistro': {'1': 'd1'}, 'powerSocaNumber': {'1': 2}, 'powerSocaNames': {'1': 'STAGE'},
       'powerSocaLengths': {'1': '150'}, 'powerCircuitCables': {'1': '25', '2': '50'}}


@pytest.mark.parametrize('case', ['a pattern', 'drawn by hand', 'a circuit redrawn'])
def test_the_sources_power_feeds_stay_with_it(page, case):
    pg, errors = page
    show(pg, edits={'SR': {**SOURCES['power'][case], **FED, 'powerLabelOverrides': {'1': 'DOOR'}}})
    want = runs(pg, 'power', 'SR')
    copy(pg, 'SL')
    got = stored(pg, 'SL')
    assert runs(pg, 'power', 'SL') == want
    assert not [k for k in FEEDS if k in got], got
    assert not errors


def test_circuits_that_changed_are_unplugged_and_the_rest_keep_their_seats(page):
    """As a pattern tile leaves them. SL's four columns are its circuits 1 to
    4 on output 2; SR draws columns 1 and 2 as they are and the other two as
    rows, so SL's circuits 3 and 4 let go and 1 and 2 stay, with their name
    and cables."""
    pg, errors = page
    rows = [[[r, 2], [r, 3]] for r in range(6)]
    show(pg, edits={
        'SR': {'powerFlowPattern': 'custom', 'powerCustomPath': True,
               'powerCustomPaths': STEPS(col(0, 6), col(1, 6), *rows)},
        'SL': {**FED, 'panelWatts': 500, 'powerCircuitCables': {'1': '25', '3': '50'},
               'powerLabelOverrides': {'2': 'DOOR', '4': 'BAR'}}})
    pg.evaluate("() => { window.app.project.layers[0].panelWatts = 500; window.app._circuitTailCache = null; }")
    seats = """() => { const a = window.app, l = a.project.layers[1]; a._circuitTailCache = null;
        return [...a._powerNaming(l).socas.values()].filter(r => r.distroId)
            .map(r => [r.number, r.name, r.circuits, r.positions]); }"""
    assert [r[2] for r in runs(pg, 'power', 'SL')] == [1, 1, 1, 1], 'a circuit a column'
    assert pg.evaluate(seats) == [[2, 'STAGE', [1, 2, 3, 4], [1, 2, 3, 4]]]
    before = stored(pg, 'SL')
    copy(pg, 'SL')
    assert runs(pg, 'power', 'SL') == runs(pg, 'power', 'SR')
    assert pg.evaluate(seats) == [[2, 'STAGE', [1, 2], [1, 2]]]
    after = stored(pg, 'SL')
    assert after['powerCircuitCables'] == {'1': '25'} and after['powerLabelOverrides'] == {'2': 'DOOR'}
    said = toasts(pg)
    assert len(said) == 1 and 'unplugged from STAGE' in said[0], said
    server = stored(pg, 'SL', 'server')
    assert all(server.get(k) == after.get(k) for k in FEEDS)
    undo(pg)
    assert stored(pg, 'SL') == before
    assert not errors


def test_an_automatic_pattern_leaves_the_feeds_as_its_tile_does(page):
    """SL plugged in, its pattern changed by the tile and then, the same show
    again, by the copy: every stored field reads the same."""
    pg, errors = page
    edits = {'SR': {'powerFlowPattern': 'br-h', 'panelWatts': 500}, 'SL': {**FED, 'panelWatts': 500}}
    show(pg, edits=edits)
    pg.evaluate("() => window.app.selectLayer(window.app.project.layers[1])")
    pg.locator('.power-flow-pattern-btn[data-pattern="br-h"]').click()
    pg.wait_for_timeout(200)
    tile, said = stored(pg, 'SL'), toasts(pg)
    show(pg, edits=edits)
    pg.evaluate("() => window.app.selectLayer(window.app.project.layers[1])")
    copy(pg, 'SL')
    got = stored(pg, 'SL')
    assert {k: got.get(k) for k in FEEDS} == {k: tile.get(k) for k in FEEDS}
    assert toasts(pg) == said and 'unplugged from STAGE' in said[0]
    assert not errors


def test_a_locked_screen_on_the_same_multi_is_never_dealt_again(page):
    """SL and the locked NEXT share output 2. Whatever the copy does, NEXT's
    circuits read as they did, and a copy that cannot leave them says so."""
    pg, errors = page
    screens = [{'name': 'SR', 'cols': 4, 'rows': 6}, {'name': 'SL', 'cols': 4, 'rows': 6, 'x': 1000},
               {'name': 'NEXT', 'cols': 2, 'rows': 6, 'x': 2000}]
    show(pg, screens, {'SR': {'powerFlowPattern': 'br-h', 'panelWatts': 1500}, 'SL': {**FED, 'panelWatts': 500},
                       'NEXT': {'powerSocaDistro': {'1': 'd1'}, 'powerSocaNumber': {'1': 2}, 'panelWatts': 500, 'locked': True}})
    facts = "() => { const a = window.app; a._circuitTailCache = null; return a._lockedPowerFacts(a.project.layers[2]); }"
    was, sl = pg.evaluate(facts), stored(pg, 'SL')
    copy(pg, 'SL')
    assert pg.evaluate(facts) == was
    if stored(pg, 'SL') == sl:
        assert 'NEXT is locked' in toasts(pg)[0], toasts(pg)
    assert not errors


def test_ports_past_the_last_let_go_and_the_rest_stay(page):
    pg, errors = page
    show(pg, edits={'SR': {'flowPattern': 'custom', 'customPortPaths': STEPS(col(0, 6), col(1, 6))}},
         view='data-flow')
    pg.evaluate("""async () => { const app = window.app, l = app.project.layers[1];
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
            { layerId: String(l.id), cardId: app._processorsResolved[0].slots[0].card.id });
        app.resetHistory('Initial State'); }""")
    pins = """() => ((window.app.project.port_assignments || {}).pins || [])
        .filter(p => String(p.layerId) === String(window.app.project.layers[1].id)).map(p => p.index).sort()"""
    had = pg.evaluate(pins)
    count = len(runs(pg, 'data', 'SL'))
    assert count > 0 and had == list(range(count)), had
    copy(pg, 'SL')
    left = settled(pg, lambda: pg.evaluate(pins), lambda v: v == [i for i in had if i < 2])
    assert left == [i for i in had if i < 2]
    assert not errors


# ── settings that differ ──────────────────────────────────────────────────

def test_a_run_by_hand_past_the_limit_refuses_the_copy_and_says_why(page):
    """Six 500 W cabinets are 3,000 W: inside 80% of 20 A at 208V (3,328 W)
    and past it at 120V (1,920 W)."""
    pg, errors = page
    show(pg, edits={'SR': {'panelWatts': 500, 'powerFlowPattern': 'custom', 'powerCustomPath': True,
                           'powerCustomPaths': STEPS(col(0, 6), col(1, 6))},
                    'SL': {'panelWatts': 500, 'powerVoltage': 120}})
    before, at = stored(pg, 'SL'), steps(pg)
    copy(pg, 'SL')
    assert stored(pg, 'SL') == before and steps(pg) == at
    assert stored(pg, 'SL', 'server')['powerFlowPattern'] == before['powerFlowPattern']
    assert toasts(pg) == ['Not copied: circuit 1 of SR (and 1 more) is more than one circuit of SL can carry. '
                          'SR is 208V and SL is 120V.']
    assert not errors


def test_a_refusal_names_the_distro_that_leaves_less_of_the_breaker(page):
    """Six 600 W cabinets are 3,600 W: inside SR's whole 20 A at 208V (4,160
    W), and past SL's, plugged into a distro that packs to 80% (3,328 W)."""
    pg, errors = page
    show(pg, edits={'SR': {'panelWatts': 600, 'powerFlowPattern': 'custom', 'powerCustomPath': True,
                           'powerCustomPaths': STEPS(col(0, 6))},
                    'SL': {**FED, 'panelWatts': 600}})
    before = stored(pg, 'SL')
    copy(pg, 'SL')
    assert stored(pg, 'SL') == before
    assert toasts(pg) == ['Not copied: circuit 1 of SR is more than one circuit of SL can carry. '
                          'SR is 20A and SL is 20A (16A usable).']
    assert not errors


def test_a_port_by_hand_past_the_limit_refuses_the_copy(page):
    pg, errors = page
    show(pg, edits={'SR': {'flowPattern': 'custom', 'customPortPaths': STEPS(col(0, 6) + col(1, 6))},
                    'SL': {'bitDepth': 12, 'frameRate': 120}}, view='data-flow')
    before = stored(pg, 'SL')
    copy(pg, 'SL')
    assert stored(pg, 'SL') == before
    said = toasts(pg)
    assert len(said) == 1 and said[0].startswith('Not copied: port 1 of SR is more than one port of SL can carry.')
    assert '8-bit, 60 Hz' in said[0] and '12-bit, 120 Hz' in said[0]
    assert not errors


def test_a_pattern_that_packs_another_way_is_copied_and_said(page):
    pg, errors = page
    show(pg, edits={'SR': {'panelWatts': 500, 'powerFlowPattern': 'br-v'},
                    'SL': {'panelWatts': 500, 'powerVoltage': 120}})
    copy(pg, 'SL')
    assert stored(pg, 'SL')['powerFlowPattern'] == 'br-v' and stored(pg, 'SL')['powerVoltage'] == 120
    a, b = len(runs(pg, 'power', 'SR')), len(runs(pg, 'power', 'SL'))
    assert a != b
    assert toasts(pg) == [f'Copied, but SL takes {b} circuits where SR takes {a}. SR is 208V and SL is 120V.']
    assert not errors


# ── locks, groups, mirrors, a redraw ──────────────────────────────────────

@pytest.mark.parametrize('kind', ['power', 'data'])
def test_a_locked_screen_stays_as_it_is_and_says_why(page, kind):
    pg, errors = page
    show(pg, edits={'SR': SOURCES[kind]['drawn by hand'], 'SL': {'locked': True}},
         view='power' if kind == 'power' else 'data-flow')
    before, at = stored(pg, 'SL'), steps(pg)
    copy(pg, 'SL')
    assert stored(pg, 'SL') == before and steps(pg) == at
    assert toasts(pg) == ['SL is locked. Unlock it to change it.']
    # a locked screen can still be copied from
    copy(pg, 'SR')
    assert runs(pg, kind, 'SR') == runs(pg, kind, 'SL')
    assert not errors


def test_only_the_screen_clicked_is_written_whatever_is_selected(page):
    pg, errors = page
    show(pg, [{'name': 'SR', 'cols': 4, 'rows': 6, 'flow': 'br-h'}, {'name': 'SL', 'cols': 4, 'rows': 6, 'x': 1000},
              {'name': 'MID', 'cols': 5, 'rows': 6, 'x': 2000}])
    pg.evaluate("""() => { const a = window.app; a.selectLayer(a.project.layers[2]);
        a.selectedLayerIds = new Set(a.project.layers.map(l => l.id)); }""")
    mid = stored(pg, 'MID')
    copy(pg, 'SL')
    assert stored(pg, 'SL')['powerFlowPattern'] == 'br-h' and stored(pg, 'MID') == mid
    assert not errors


def walls(gap=0, extra=()):
    """Two groups of a 4 x 6 beside a 2 x 6, the second one `gap` out."""
    return [{'name': 'A1', 'cols': 4, 'rows': 6, 'group': 'WEST'}, {'name': 'A2', 'cols': 2, 'rows': 6, 'x': 800, 'group': 'WEST'},
            {'name': 'B1', 'cols': 4, 'rows': 6, 'x': 1600, 'group': 'EAST'},
            {'name': 'B2', 'cols': 2, 'rows': 6, 'x': 2400, 'y': gap, 'group': 'EAST'}, *extra]


CROSSING = {'1': [{'row': 0, 'col': 2}, {'row': 0, 'col': 3}, {'row': 0, 'col': 0, 'layerId': 2}, {'row': 1, 'col': 0, 'layerId': 2}],
            '2': [{'row': 1, 'col': 3}, {'row': 1, 'col': 2}]}


@pytest.mark.parametrize('kind,fields', [
    ('power', {'powerFlowPattern': 'custom', 'powerCustomPath': True, 'powerCustomPaths': CROSSING}),
    ('data', {'flowPattern': 'custom', 'customPortPaths': CROSSING}),
    ('power', {'powerFlowPattern': 'br-h'}), ('data', {'flowPattern': 'br-h'})],
    ids=['power by hand', 'data by hand', 'power pattern', 'data pattern'])
def test_a_group_is_copied_whole_with_the_runs_that_cross(page, kind, fields):
    pg, errors = page
    rest = {k: v for k, v in fields.items() if not k.endswith('Paths')}
    show(pg, walls(extra=[{'name': 'LONE', 'cols': 4, 'rows': 6, 'y': 1300}]), {'A1': fields, 'A2': rest},
         view='power' if kind == 'power' else 'data-flow')
    # any screen of the group is the group; a loose screen is no match for one
    assert offered(pg, 'B1') == offered(pg, 'B2') == ['Copy cable pattern from WEST']
    assert offered(pg, 'LONE') == []
    want, at = runs(pg, kind, 'A1', 'A2'), steps(pg)
    before = [stored(pg, 'B1'), stored(pg, 'B2')]
    copy(pg, 'B2')
    assert runs(pg, kind, 'B1', 'B2') == want
    assert steps(pg) == at + 1
    assert stored(pg, 'B1', 'server') .get('powerCustomPaths') == stored(pg, 'B1').get('powerCustomPaths')
    undo(pg)
    assert [stored(pg, 'B1'), stored(pg, 'B2')] == before
    assert not errors


def test_a_group_with_a_locked_screen_or_standing_another_way(page):
    pg, errors = page
    show(pg, walls(), {'A1': {'powerFlowPattern': 'br-h'}, 'A2': {'powerFlowPattern': 'br-h'}, 'B2': {'locked': True}})
    before = [stored(pg, 'B1'), stored(pg, 'B2')]
    copy(pg, 'B1')
    assert [stored(pg, 'B1'), stored(pg, 'B2')] == before
    assert toasts(pg) == ['B2 is locked. Unlock it to change it.']
    show(pg, walls(gap=200))
    assert offered(pg, 'B1') == []
    assert not errors


def test_a_mirror_has_no_data_runs_to_give_or_take(page):
    pg, errors = page
    show(pg, [{'name': 'SR', 'cols': 4, 'rows': 6}, {'name': 'SL', 'cols': 4, 'rows': 6, 'x': 1000},
              {'name': 'MIR', 'cols': 4, 'rows': 6, 'x': 2000}], {'MIR': {'dataMirrorOf': 1}}, view='data-flow')
    assert offered(pg, 'MIR') == []
    assert offered(pg, 'SL') == ['Copy cable pattern from SR']
    # its power is its own
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(150)
    assert offered(pg, 'MIR') == ['Copy cable pattern from', ['SR', 'SL']]
    assert not errors


@pytest.mark.parametrize('kind', ['power', 'data'])
def test_a_run_open_for_redrawing_is_finished_first(page, kind):
    pg, errors = page
    show(pg, edits={'SR': SOURCES[kind]['a pattern']}, view='power' if kind == 'power' else 'data-flow')
    pg.evaluate("""(kind) => { const a = window.app; a.selectLayer(a.project.layers[1]);
        a.overrideRun(a.project.layers[1], kind, 1); }""", kind)
    pg.wait_for_timeout(150)
    assert pg.evaluate("() => !!window.app._overrideEditing")
    want = runs(pg, kind, 'SR')
    copy(pg, 'SL')
    assert pg.evaluate("() => !window.app._overrideEditing")
    assert runs(pg, kind, 'SL') == want
    assert not errors

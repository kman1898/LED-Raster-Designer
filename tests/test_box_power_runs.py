"""Breakout boxes on every run of a shared circuit, in chains of any length,
counted in every load (owner, 2026-12-15; app-box-power.js).

  * A circuit a 2fer, 3fer or wider splits has a run per leg, and EVERY
    run's last panel has a free power out: a right-click there offers the
    box, one box a run, and the box is drawn, wired and followed from that
    panel. Only the circuit's very last panel used to offer it.
  * A box is chained on from the spot it was put on, however many are
    there: 1, 2, 5, 6 (past the 5 a thru is rated for: gold, never
    refused) or 16.
  * A box on an open circuit counts in its multi's circuits and amps, the
    distro's and the service's load, the Totals panel (redrawn at once) and
    the binder, as one on a screen's circuit does, and Balance weighs it
    and keeps every circuit off it.

Every expected figure is worked beside it. An XD draws 0.4 A at 100 V down
to 0.2 A at 240 V on a straight line: at 208 V 0.4 - 0.2 x 108 / 140 =
0.245714 A, 51.1086 W.
"""

import json
import math

import pytest

from conftest import open_app, replaces_show

QUIET = "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
XD_A = 0.4 - 0.2 * 108 / 140
XD_W = 208 * XD_A


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1800, 'height': 1000})
    context.add_init_script(QUIET)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(300)
    yield pg, errors
    context.close()


# A show from plain words: o.screens [{ name, cols, rows, x, y, canvas (its
# number), paths (hand drawn circuits: lists of [row, col] or [row, col,
# screen number]), merge (drawn circuits that share), group, turn, size
# (label), watts, pos (sockets on its multi), number (its multi's output),
# ways (auto 2fer, 3fer), bands }], o.canvases (how many), o.back (the
# canvases seen from the back), o.outputs, o.twofer (output 1 a Soca
# two-fer), o.processors (SX40s, four XDs each).
SHOW_JS = replaces_show("""async (o) => {
    const app = window.app;
    const send = (url, method, body) => fetch(url, { method, headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body) }).then(r => r.json());
    const p = await (await fetch('/api/project')).json();
    const n = o.canvases || 1;
    const W = o.raster || [4000, 2400];
    p.canvases = Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, name: `C${i + 1}`, color: '#4A90E2', visible: true,
        raster_width: W[0], raster_height: W[1], show_raster_width: W[0], show_raster_height: W[1],
        workspace_x: i * W[0], workspace_y: 0, show_workspace_x: i * W[0], show_workspace_y: 0,
        data_flow_perspective: 'front', power_perspective: (o.back || []).includes(i + 1) ? 'back' : 'front' }));
    p.active_canvas_id = 'c1';
    const groups = new Map();
    p.layers = o.screens.map((s, i) => {
        const id = i + 1, cw = s.cw || 200;
        if (s.group) (groups.get(s.group) || groups.set(s.group, []).get(s.group)).push(id);
        const paths = {};
        (s.paths || []).forEach((run, k) => {
            paths[k + 1] = run.map(([row, col, on]) => ({ row, col, ...(on ? { layerId: on } : {}) }));
        });
        const l = { id, name: s.name, type: 'screen', visible: s.visible !== false, locked: false,
            columns: s.cols, rows: s.rows, cabinet_width: cw, cabinet_height: cw, offset_x: s.x || 0, offset_y: s.y || 0,
            showOffsetX: s.x || 0, showOffsetY: s.y || 0, rotation: s.turn || 0, showRotation: s.turn || 0,
            canvas_id: `c${s.canvas || 1}`, show_canvas_id: `c${s.canvas || 1}`, group_id: s.group || null,
            panel_weight: 20, weight_unit: 'kg', panelWatts: s.watts || 100, powerVoltage: 208, powerAmperage: 20,
            processorType: 'brompton', bitDepth: 8, frameRate: 60, flowPattern: 'tl-h', portMappingMode: 'organized',
            powerLabelSize: s.size || 24, powerFlowPattern: s.paths ? 'custom' : (s.flow || 'tl-v'),
            lastPowerFlowPattern: s.flow || 'tl-v', powerCustomPath: !!s.paths, powerCustomPaths: paths,
            powerCustomIndex: (s.paths || []).length + 1, powerCustomOverrides: [], powerOrganized: true, powerMaximize: false,
            powerBreakoutType: 'soca-true1', powerSplitters: { enabled: !!(s.ways || s.merge), maxWays: s.ways || 6,
                manual: { merge: s.merge || [], split: [] } },
            powerSocaDistro: s.number ? { 1: 'd1' } : {}, powerSocaNumber: s.number ? { 1: s.number } : {},
            powerSocaPhasePos: s.pos ? { 1: s.pos } : {}, powerSocaLengths: {}, powerCircuitCables: {}, powerSocaKeying: 'index',
            showSocaBrackets: !!s.bands };
        l.panels = [];
        for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) l.panels.push({ row: r, col: c,
            x: l.offset_x + c * cw, y: l.offset_y + r * cw, width: cw, height: cw, hidden: false, blank: false, halfTile: 'none' });
        return l;
    });
    p.groups = [...groups.entries()].map(([id, layer_ids]) => ({ id, name: id, layer_ids }));
    p.processors = [];
    delete p.port_assignments; delete p.boxPower; delete p.cableStock;
    p.distros = [{ id: 'd1', name: 'D', ratingA: 400, system: '120/208', voltage: 208, phase: 3,
        outputRows: o.outputs === null ? undefined : o.outputs || [{ id: 'r1', connector: 'soca', count: 4, coupling: 'll', breakerA: 20 },
                                  { id: 'r2', connector: 'true1', count: 2, coupling: 'll', breakerA: 20 }] }];
    if (o.twofer) p.distros[0].twofers = { 1: { homeRun: '' } };
    await send('/api/project', 'PUT', p);
    for (let i = 0; i < (o.processors || 1); i++) await send('/api/processors', 'POST', { deviceId: 'brompton-sx40' });
    app.project = await (await fetch('/api/project')).json();
    app.dedupeProjectLayers('box_power_runs');
    app.selectLayer(app.project.layers[0]);
    app._circuitTailCache = null; app._boxPowerMemo = null; app._boxPowerStandMemo = null; app._boxPowerCircuitIdx = null;
    if (app._distroFaceMemo) app._distroFaceMemo = new WeakMap();
    await app.refreshProcessors();
    // (each box by a name of its own: the four of every SX40 are A to D)
    app.boxPowerTitle = (box) => { const i = app.boxPowerBoxes().findIndex(b => b.box.id === (box && box.id));
        return `XD P${Math.floor(i / 4) + 1} ${'ABCD'[i % 4]}`; };
    app.resetHistory('Initial State');
    app.renderLayers();
    if (app.setHardwareDockMode) app.setHardwareDockMode('power');
    app.renderHardwareDock();
    app.refreshTotalsSidebar();
    window.canvasRenderer.fitToView(true);
    window.canvasRenderer.render();
    return app.boxPowerOffered().map(b => b.box.id);
}""")

# The client point over the middle of a cabinet, as drawn (a canvas seen from
# the back is mirrored about its raster's right edge).
POINT_JS = """([name, row, col]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    const q = l.panels.find(x => x.row === row && x.col === col);
    const at = r._drawnPoint(r._layerDrawFrame(l), q.x + q.width / 2, q.y + q.height / 2);
    const { dx, dy } = r.getLayerRenderOffset(l), { wx, wy } = r._layerCanvasOffset(l);
    const c = app.project.canvases.find(x => x.id === l.show_canvas_id);
    const x = at.x + dx, X = wx + (r._isCanvasMirrored(c) ? c.show_raster_width - x : x), Y = wy + at.y + dy;
    const rect = r.canvas.getBoundingClientRect();
    return { x: rect.left + r.panX + X * r.zoom, y: rect.top + r.panY + Y * r.zoom, page: [X, Y] };
}"""

# What a right-click on each cabinet of every screen offers: [screen, row,
# col, the circuit whose start, the circuit whose end].
OFFERS_JS = """() => {
    const app = window.app, r = window.canvasRenderer, point = """ + POINT_JS + """;
    const out = [];
    for (const l of app.project.layers) for (const q of l.panels) {
        const at = point([l.name, q.row, q.col]);
        const m = app._prepareBoxPowerMenu(at.x, at.y);
        const of = (w) => ((m && m.slots.find(s => s.label.startsWith(`Power a breakout box at the ${w} of `))) || { label: '' })
            .label.replace(`Power a breakout box at the ${w} of `, '');
        if (of('start') || of('end')) out.push([l.name, q.row, q.col, !!of('start'), !!of('end')]);
    }
    return out;
}"""

ROWS_JS = """() => [...document.querySelectorAll('#context-menu > .menu-option')]
    .filter(e => e.style.display !== 'none').map(e => ({ action: e.dataset.action,
        label: (e.querySelector('.menu-label-text') || e).textContent.trim() }))"""


def show(pg, **o):
    ids = pg.evaluate(SHOW_JS, o)
    pg.wait_for_timeout(120)
    return ids


def right_click(pg, at):
    pg.mouse.click(at['x'], at['y'], button='right')
    pg.wait_for_timeout(80)
    return pg.evaluate(ROWS_JS)


def pick(pg, rows, label, entry=0):
    """Hover the row and click its list's `entry`-th line that can be picked."""
    row = next(r for r in rows if r['label'].startswith(label))
    sel = f'#context-menu > [data-action="{row["action"]}"]'
    pg.hover(sel)
    pg.wait_for_timeout(60)
    pg.locator(f'{sel} > .menu-submenu > .menu-option:not(.menu-disabled)').nth(entry).click()
    pg.wait_for_timeout(120)


def col(c, rows, start=0, on=None):
    """A run down column `c`, `rows` cabinets long."""
    return [[r, c] + ([on] if on else []) for r in range(start, start + rows)]


def across(r, cols, start=0):
    return [[r, c] for c in range(start, start + cols)]


WALL = {'name': 'WALL', 'cols': 6, 'rows': 4, 'x': 800, 'y': 800}
SNAKE = [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]]

# name: (the screens, the runs of the one shared circuit, the other circuits'
# runs), a run as its cabinets in order, [row, col] or [row, col, screen
# number].
CASES = {
    'two runs': ([{**WALL}], [col(0, 4), col(1, 4)], []),
    'three runs': ([{**WALL}], [col(0, 4), col(1, 4), col(2, 4)], [col(3, 4)]),
    'four runs of four lengths': ([{**WALL}], [col(0, 4), col(1, 3), col(2, 2), col(3, 1)], [col(4, 4), col(5, 4)]),
    'six runs': ([{**WALL}], [col(c, 4) for c in range(6)], []),
    'six runs, some of one panel': ([{**WALL}], [col(0, 1), col(1, 4), col(2, 1), col(3, 2), col(4, 1), col(5, 3)], []),
    'runs across': ([{**WALL}], [across(0, 6), across(1, 4), across(2, 2), across(3, 1)], []),
    'snaked columns': ([{**WALL}], [SNAKE, [[r, c + 2] for r, c in SNAKE], [[r, c + 4] for r, c in SNAKE]], []),
    'the circuit not the first': ([{**WALL}], [col(2, 4), col(3, 4), col(4, 2)], [col(0, 4), col(1, 4)]),
    'runs on three member screens': (
        [{'name': 'M1', 'cols': 2, 'rows': 4, 'x': 800, 'y': 800, 'group': 'g1'},
         {'name': 'M2', 'cols': 2, 'rows': 3, 'x': 1200, 'y': 800, 'group': 'g1', 'paths': []},
         {'name': 'M3', 'cols': 2, 'rows': 4, 'x': 1600, 'y': 800, 'group': 'g1', 'paths': []}],
        [col(0, 4), col(0, 3, on=2), col(1, 2, on=3)],
        [col(1, 4), col(1, 3, on=2), col(0, 4, on=3), col(1, 2, 2, on=3)]),
}


def build(pg, case, **o):
    screens, runs, rest = CASES[case]
    screens = [dict(s) for s in screens]
    first = [runs[0]] if case != 'the circuit not the first' else None
    paths = (rest + runs) if first is None else (runs + rest)
    at = len(rest) + 1 if first is None else 1
    screens[0]['paths'] = paths
    screens[0]['merge'] = [list(range(at, at + len(runs)))]
    ids = show(pg, screens=screens, **o)
    name = lambda q: screens[(q[2] if len(q) > 2 else 1) - 1]['name']  # noqa: E731
    cells = [[(name(q), q[0], q[1]) for q in run] for run in runs]
    others = [[(name(q), q[0], q[1]) for q in run] for run in rest]
    return ids, cells, others


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', list(CASES))
def test_every_run_offers_its_start_and_its_end(page, case, back):
    """Every cabinet of the show, right-clicked: a run's first panel offers
    the circuit's start and that run's end, its last the end, and no other
    cabinet offers either. A circuit that is one run reads the same."""
    pg, errors = page
    _, runs, others = build(pg, case, back=[1] if back else [])
    want = {}
    for run in runs + others:
        want[run[-1]] = (False, True)
    for run in runs + others:
        want[run[0]] = (True, True)
    got = {(n, r, c): (s, e) for n, r, c, s, e in pg.evaluate(OFFERS_JS)}
    assert got == want
    assert not errors


SPOT_JS = """(id) => {
    const app = window.app, r = window.canvasRenderer;
    r.render();
    const p = app.boxPowerPlacements().find(x => x.head.box.id === id);
    const a = app.boxPowerAnchor(p);
    const on = app.project.layers.find(l => String(l.id) === String(a.layerId));
    const it = r._boxPowerPlan.items.find(x => x.p.head.box.id === id);
    return { at: p.at, store: app.project.boxPower[id], where: app.boxPowerWhereText(p.head),
             caption: app.boxPowerWiringCaption(p), anchor: [on.name, a.panel.row, a.panel.col],
             // its tag on the panel, or the line that leaves it there
             spot: it.on ? [it.on.x + it.on.w / 2, it.on.y + it.on.h / 2] : it.feed.slice(0, 2), drawnOn: it.layer.name };
}"""


@pytest.mark.parametrize('case', list(CASES))
def test_a_box_at_each_runs_end_stays_on_that_run(page, case):
    """A box put on every run's last panel in turn, by its own right-click:
    each keeps the panel clicked, is drawn and fed from it, says which run
    it is on, and none is refused for the one on another run."""
    pg, errors = page
    ids, runs, _ = build(pg, case, processors=2)
    for k, run in enumerate(runs):
        at = pg.evaluate(POINT_JS, list(run[-1]))
        pick(pg, right_click(pg, at), 'Power a breakout box at the end of', k)
    for k, run in enumerate(runs):
        got = pg.evaluate(SPOT_JS, ids[k])
        assert got['anchor'] == list(run[-1]), (k, got)
        assert got['drawnOn'] == run[-1][0]
        # its tag stands on the cabinet (or its line leaves it)
        assert got['spot'] == pytest.approx(pg.evaluate(POINT_JS, list(run[-1]))['page'], abs=70), (k, got)
        assert 'panel' not in got['at'] and got['store']['panel'], got
        assert got['where'].startswith(f'the end of run {k + 1} of '), got
        # (its cable blank, the box plugs straight in: nothing after the run)
        assert got['caption'].endswith(f' · breakout box at the end of run {k + 1}'), got
    # the panel clicked is the box it names: its own box, off again
    last = pg.evaluate(POINT_JS, list(runs[-1][-1]))
    rows = [r['label'] for r in right_click(pg, last)]
    assert rows.count('Remove breakout box power') == 1, rows
    pg.locator('#context-menu > .menu-option', has_text='Remove breakout box power').click()
    pg.wait_for_timeout(100)
    left = pg.evaluate("() => Object.keys(window.app.project.boxPower)")
    assert sorted(left) == sorted(ids[:len(runs) - 1])
    assert not errors


def test_runs_packed_by_the_app_and_merged_circuits(page):
    """The same on circuits nobody drew: columns the app packs into 2fers and
    3fers, and two circuits merged by the Power tray's own verb."""
    pg, errors = page
    for ways in (2, 3):
        # 4 panels x 100 W a column, 3,328 W a circuit: a circuit a 2fer (or
        # 3fer) of one column runs
        show(pg, screens=[{**WALL, 'ways': ways}])
        runs = pg.evaluate("""() => { const a = window.app; return a.screenCircuits(a.project.layers[0])
            .map(c => (c.branches || [c.panels]).map(b => [[b[0].row, b[0].col], [b[b.length - 1].row, b[b.length - 1].col]])); }""")
        assert [len(c) for c in runs] == [ways] * (6 // ways), runs
        got = {(r, c): (s, e) for _, r, c, s, e in pg.evaluate(OFFERS_JS)}
        assert got == {**{(0, c): (True, True) for c in range(6)}, **{(3, c): (False, True) for c in range(6)}}
    show(pg, screens=[{**WALL, 'paths': [col(c, 4) for c in range(6)]}])
    assert pg.evaluate("() => { const a = window.app; a.mergeSplitterCircuits(a.project.layers[0], [2, 3, 5]); "
                       "return a.screenCircuits(a.project.layers[0]).map(c => [c.num, (c.branches || [0]).length]); }") \
        == [[1, 1], [2, 3], [4, 1], [6, 1]]
    got = {(r, c): (s, e) for _, r, c, s, e in pg.evaluate(OFFERS_JS)}
    assert got == {**{(0, c): (True, True) for c in range(6)}, **{(3, c): (False, True) for c in range(6)}}
    assert not errors


def test_a_box_follows_its_own_run(page):
    """Boxes on the ends of runs 1 and 3 of a three run circuit. Un-shared,
    each run is a circuit of its own and each box rides its own run's; a
    longer run whose panel no longer ends it leaves the box without power,
    and only that one."""
    pg, errors = page
    ids, runs, _ = build(pg, 'three runs')
    for n, k in enumerate((0, 2)):
        pick(pg, right_click(pg, pg.evaluate(POINT_JS, list(runs[k][-1]))), 'Power a breakout box at the end of', n)
    a, b = ids[0], ids[1]
    got = pg.evaluate("""([a, b]) => {
        const app = window.app, l = app.project.layers[0];
        const num = (id) => app.project.boxPower[id] && [app.project.boxPower[id].at.circuit, !!app.project.boxPower[id].lost];
        const out = { shared: [num(a), num(b)] };
        l.powerSplitters.manual.merge = [];
        app._circuitTailCache = null;
        app.saveState('Un-share');
        out.apart = [num(a), num(b)];
        // run 1 drawn on to the fourth circuit's last panel
        l.powerCustomPaths[1] = [...l.powerCustomPaths[1], l.powerCustomPaths[4][3]];
        l.powerCustomPaths[4] = l.powerCustomPaths[4].slice(0, 3);
        app._circuitTailCache = null;
        app.saveState('Redraw');
        out.longer = [num(a), num(b)];
        return out;
    }""", [a, b])
    assert got['shared'] == [[1, False], [1, False]]
    assert got['apart'] == [[1, False], [3, False]]
    assert got['longer'] == [[1, True], [3, False]]
    assert not errors


def test_an_older_show_reads_as_before(page):
    """A box at the end of a shared circuit saved with no panel, or with the
    circuit's last panel, is on the last run; saved and opened again, a box
    on run 1 stays on run 1."""
    pg, errors = page
    ids, runs, _ = build(pg, 'two runs')
    out = pg.evaluate("""async ([id, cell]) => {
        const app = window.app, l = app.project.layers[0];
        const card = app.boxPowerBoxes().find(b => b.box.id === id).card.id;
        const read = () => { app._boxPowerMemo = null; app._boxPowerStandMemo = null; app._boxPowerCircuitIdx = null;
            const a = app.boxPowerAnchor(app.boxPowerPlacements()[0]); return [a.panel.row, a.panel.col]; };
        app.project.boxPower = { [id]: { cardId: card, at: { kind: 'end', layerId: l.id, circuit: 1 } } };
        const bare = read();
        app.project.boxPower[id].panel = app.getScopedPanelKey(l.id, l.panels.find(p => p.row === 3 && p.col === 1));
        const last = read();
        app.removeBoxPower(id);
        app.setBoxPower(id, { kind: 'end', layerId: l.id, circuit: 1,
                              panel: app.getScopedPanelKey(l.id, l.panels.find(p => p.row === cell[1] && p.col === cell[2])) });
        await app._distroPushQueue;
        const file = await (await fetch('/api/project')).json();
        await app._openProjectText(JSON.stringify(file), { source: 'file' });
        await app.refreshProcessors();
        return { bare, last, reopened: read(), where: app.boxPowerWhereText(app.boxPowerOf(id)) };
    }""", [ids[0], list(runs[0][-1])])
    assert out['bare'] == [3, 1] and out['last'] == [3, 1], out
    assert out['reopened'] == [3, 0] and out['where'].startswith('the end of run 1 of '), out
    pg.locator('[data-mode="power"]').click()
    assert not errors


def test_the_wiring_sheet_runs_from_the_clicked_run(page):
    """The Power Wiring sheet's dot stands on each run's own last panel, a
    one panel run's too (its circuit's label stands between the runs)."""
    pg, errors = page
    ids, runs, _ = build(pg, 'four runs of four lengths')
    for k, run in enumerate(runs):
        pick(pg, right_click(pg, pg.evaluate(POINT_JS, list(run[-1]))), 'Power a breakout box at the end of', k)
    out = pg.evaluate("""() => {
        const app = window.app;
        const opts = { ...app.readBinderOptions(), mode: 'full', sides: { power: true, data: false } };
        const i = app.planBinder(opts).findIndex(p => p.kind === 'wiring');
        const h = app.renderBinderPage(opts, i).wiring.halves[0];
        const at = new Map(h.discs.filter(d => d.end).map(d => [`${Math.round(d.x)}:${Math.round(d.y)}`, d.panel]));
        const w = h.discs.filter(d => d.end).map(d => d.panel);
        return { panels: w.map(p => [Math.round(p.x), Math.round(p.y), Math.round(p.w), Math.round(p.h)]), n: at.size };
    }""")
    assert out['n'] == 4, out
    # the four panels, as columns 0 to 3 and rows 3, 2, 1, 0 of one grid
    ps = sorted(out['panels'])
    w = ps[0][2]
    assert [round((p[0] - ps[0][0]) / w) for p in ps] == [0, 1, 2, 3], ps
    assert [round((p[1] - ps[3][1]) / w) for p in ps] == [3, 2, 1, 0], ps
    assert not errors


# ---- the load ---------------------------------------------------------------------

# WALL on output 1: six columns of four 400 W cabinets, 1,600 W and 7.6923 A
# a column, two columns a circuit (3,200 W of the 3,328 W a 20 A circuit at
# 80% carries): three circuits, 15.3846 A each, on sockets 1, 3 and 4.
LOAD = {'screens': [{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 3, 4]}], 'processors': 4}
C_A = 3200 / 208

READ_JS = """() => {
    const app = window.app, t = (id) => (document.getElementById(id) || {}).textContent;
    const head = document.querySelector(`#hardware-dock [data-hwdock='slot-d1-1']`);
    const L = app.getDistroLoads().find(x => x.id === 'd1');
    const b = (app.getServiceLoads() || [])[0] || null;
    return { head: head ? head.innerText.replace(/\\s+/g, ' ') : null,
             watts: t('power-totals-project-watts'), amps: t('power-totals-project-1ph'),
             amps3: t('power-totals-project-3ph'), circuits: t('power-totals-project-circuits'),
             canvas: (c => [c.circuits, c.totalWatts])(app.getPowerCounts('c1')),
             distro: L.watts, legs: [L.legs.X.amps, L.legs.Y.amps, L.legs.Z.amps], imb: L.imbalancePct,
             service: b ? b.watts : null, checks: app.boxPowerChainChecks().map(c => c.text) };
}"""

CHIP_JS = """([n, t]) => {
    const el = [...document.querySelectorAll('#hardware-dock [data-hwdock-payload]')].find(f => {
        try { const p = JSON.parse(f.dataset.hwdockPayload);
              return p.type === 'tail' && Number(p.number) === n && Number(p.tail) === t; } catch (_) { return false; } });
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: el.innerText, title: el.title,
             fits: [...el.querySelectorAll('.lrd-tile-line')].every(x => x.scrollWidth <= x.clientWidth + 1) };
}"""


def legs_of(circuits):
    """The leg amps of line-to-line circuits [(leg pair, amps)] on a 208 V wye:
    one current in both legs, 30 degrees ahead of the first leg's own phase
    and 30 behind the second's."""
    legs = {k: 0j for k in 'XYZ'}
    for (a, b), amps in circuits:
        legs[a] += amps * complex(math.cos(math.radians(30)), math.sin(math.radians(30)))
        legs[b] += amps * complex(math.cos(math.radians(-30)), math.sin(math.radians(-30)))
    return [abs(legs[k]) for k in 'XYZ']


PAIRS = [('X', 'Y'), ('X', 'Y'), ('Z', 'X'), ('Z', 'X'), ('Y', 'Z'), ('Y', 'Z')]


@pytest.mark.parametrize('spot', ['open circuit', 'screen circuit'])
def test_a_chain_of_any_length_counts_everywhere_at_once(page, spot):
    """One XD, then on to 16 from the same spot by its own right-click, on
    the open circuit 2 of output 1 and on the end of WALL's first circuit.
    At each length the multi's header, the Totals panel as it stands on
    screen, the distro, its legs and the service all carry N x 51.1 W. An
    open circuit is one circuit more, however many boxes are on it."""
    pg, errors = page
    ids = show(pg, **LOAD)
    assert len(ids) == 16
    opened = spot == 'open circuit'
    base = pg.evaluate(READ_JS)
    assert '3/6' in base['head'] and f'3 circuits · {3 * C_A:.1f} A' in base['head'], base
    assert base['watts'] == '9,600 W' and base['circuits'] == '3', base

    end = pg.evaluate("() => { const a = window.app, c = a.screenCircuits(a.project.layers[0])[0]; "
                      "const p = c.panels[c.panels.length - 1]; return [p.row, p.col]; }")
    for n in range(1, 17):
        at = pg.evaluate(CHIP_JS, [1, 2]) if opened else pg.evaluate(POINT_JS, ['WALL', *end])
        rows = right_click(pg, at)
        labels = [r['label'] for r in rows]
        if n == 1:
            pick(pg, rows, 'Power a breakout box from' if opened else 'Power a breakout box at the end of')
        else:
            titles = pg.evaluate("() => window.app.boxPowerPlacements()[0].chain.map(e => window.app.boxPowerTitle(e.box))")
            want = 'Daisy chain to' if n == 2 else f'Daisy chain after {titles[-1]}'
            assert want in labels, (n, labels)
            assert 'Remove breakout box power' in labels
            pick(pg, rows, want)
        if n not in (1, 2, 5, 6, 16):
            continue
        got = pg.evaluate(READ_JS)
        w, a = n * XD_W, n * XD_A
        used = 4 if opened else 3
        assert f'{used}/6' in got['head'] and f'{used} circuits · {3 * C_A + a:.1f} A' in got['head'], (n, got)
        assert got['watts'] == f'{9600 + w:,.0f} W', (n, got)
        assert got['circuits'] == str(used), (n, got)
        assert got['distro'] == pytest.approx(9600 + w) and got['service'] in (None, pytest.approx(9600 + w))
        on = [(PAIRS[s], C_A) for s in (0, 2, 3)]
        on = on + [(PAIRS[1], a)] if opened else [(PAIRS[0], C_A + a)] + on[1:]
        assert got['legs'] == pytest.approx(legs_of(on)), (n, got)
        # a box off the distro is on no canvas: the canvas keeps its own
        assert got['canvas'] == [3, pytest.approx(9600 + (0 if opened else w))], (n, got)
        # rated for 5: gold past it, never refused
        assert any('rated for 5.' in t for t in got['checks']) is (n > 5), (n, got['checks'])
        if opened:
            chip = pg.evaluate(CHIP_JS, [1, 2])
            titles = pg.evaluate("() => window.app.boxPowerPlacements()[0].chain.map(e => window.app.boxPowerTitle(e.box))")
            assert chip['title'].startswith(' + '.join(titles)), chip
            assert f'{w:.0f} W, {a:.2f} A of 16 A' in chip['title'], chip
            assert chip['fits'], chip
            short = titles[0] if n == 1 else ' + '.join(titles) if n == 2 else f'{titles[0]} + {n - 1} more'
            assert short in chip['text'], chip
    # undo takes the last box off on screen, redo puts it back
    for step, n in (('undo', 15), ('undo', 14), ('redo', 15)):
        pg.evaluate(f"() => window.app.{step}()")
        pg.wait_for_function("(t) => document.getElementById('power-totals-project-watts').textContent === t",
                             arg=f'{9600 + n * XD_W:,.0f} W', timeout=5000)
        assert f'{3 * C_A + n * XD_A:.1f} A' in pg.evaluate(READ_JS)['head']
    # off again at the head: the whole chain goes, and the figures with it
    rows = right_click(pg, pg.evaluate(CHIP_JS, [1, 2]) if opened else pg.evaluate(POINT_JS, ['WALL', *end]))
    pg.locator('#context-menu > .menu-option', has_text='Remove breakout box power').click()
    pg.wait_for_timeout(100)
    got = pg.evaluate(READ_JS)
    assert got['head'] == base['head'] and got['watts'] == '9,600 W' and got['circuits'] == '3', got
    assert not errors


FIGURES_JS = """() => {
    const app = window.app, r = window.canvasRenderer, t = (id) => document.getElementById(id).textContent;
    const said = [], real = r.ctx.fillText;
    r.ctx.fillText = function (s) { said.push(String(s)); return real.apply(this, arguments); };
    r.render();
    delete r.ctx.fillText;
    app.updatePowerCapacityDisplay();
    const pair = (s) => (s.match(/([\\d.,]+)A? 1φ \\/ ([\\d.,]+)A? 3φ/) || []).slice(1).map(Number);
    const a = app.project.layers[0];
    return { label: said.filter(s => /1φ/.test(s)).map(pair),
             box: [parseFloat(t('power-total-amps-1ph')), parseFloat(t('power-total-amps-3ph'))],
             totals: ['power-totals-project-1ph', 'power-totals-project-3ph'].map(i => parseFloat(t(i))),
             avg: ['watts', '1ph', '3ph'].map(k => t(`power-totals-project-${k}-avg`)) };
}"""


def test_a_screens_amps_read_the_same_everywhere(page):
    """WALL draws 9,600 W; three XDs on a circuit's end, 153.33 W: 9,753.33 W
    is 46.89 A 1φ and, over 208 x 1.73, 27.10 A 3φ - under the screen's name
    on the map, in the settings box and in the Totals alike; and as a group
    of two halves. No screen has an average figure, so the Totals' average
    cells stay blank, boxes or none; with one typed they carry it and the
    boxes."""
    pg, errors = page
    half = {'cols': 3, 'rows': 4, 'y': 800, 'watts': 400, 'group': 'g1'}
    for screens in ([{**WALL, 'watts': 400}], [{'name': 'H1', 'x': 800, **half}, {'name': 'H2', 'x': 1400, **half}]):
        ids = show(pg, screens=screens)
        pg.evaluate("""(ids) => { const app = window.app;
            app.project.layers.forEach(l => { l.showPowerCircuitInfo = true; l.showLabelName = true; });
            const l = app.project.layers.find(x => app.screenCircuits(x).length);
            app.selectLayer(l);
            app.setBoxPower(ids[0], { kind: 'end', layerId: l.id, circuit: app.screenCircuits(l)[0].num });
            app.chainBoxPower(ids[0], ids[1]); app.chainBoxPower(ids[1], ids[2]); }""", ids)
        got = pg.evaluate(FIGURES_JS)
        w = 9600 + 3 * XD_W
        want = [round(w / 208, 2), round(w / (208 * 1.73), 2)]
        assert got['totals'] == pytest.approx(want, abs=0.011), got
        assert got['label'] == [pytest.approx(want, abs=0.011)], got
        assert got['avg'] == ['', '', ''], got
        if len(screens) == 1:
            assert got['box'] == pytest.approx(want, abs=0.011), got
    # off the distro as well: still no average of the show
    pg.evaluate("(id) => window.app.setBoxPower(id, { kind: 'distro', distroId: 'd1', number: 1, tail: 5 })", ids[3])
    assert pg.evaluate(FIGURES_JS)['avg'] == ['', '', '']
    pg.evaluate("""() => { const app = window.app; app.project.layers.forEach(l => { l.panelWattsAvg = 200; });
        app.refreshTotalsSidebar(); }""")
    # 4,800 W at average, the four boxes at their own
    assert pg.evaluate(FIGURES_JS)['avg'][0] == f'{4800 + 4 * XD_W:,.0f} W'
    assert not errors


def test_the_binder_and_the_pull_sheet_count_a_chain(page):
    """Six XDs on output 1's open circuit 2, 306.65 W and 1.4743 A, and two
    on a TRUE1 output of their own (5), 102.2 W and 0.4914 A: the distro
    sheet's multi row reads 4 circuits and 46.1538 + 1.4743 = 47.6 A, the
    chain's own row stands under it with its amps and blank figures, the
    output's row counts itself, and the boxes are eight. The overview and
    the FACTS sheet count five circuits, 10,009 W. The pull sheet lists a
    TRUE1 per box once each has a length; blank, every one of them plugs
    straight in and none is listed (owner, 2026-12-15)."""
    pg, errors = page
    ids = show(pg, **LOAD)
    out = pg.evaluate("""(ids) => {
        const app = window.app;
        const chain = (at, list) => { app.setBoxPower(list[0], at);
            list.slice(1).forEach((b, i) => app.chainBoxPower(list[i], b)); };
        chain({ kind: 'distro', distroId: 'd1', number: 1, tail: 2 }, ids.slice(0, 6));
        chain({ kind: 'distro', distroId: 'd1', number: 5, tail: 1 }, ids.slice(6, 8));
        const real = app._bDistroBlocks;
        let seen = null;
        app._bDistroBlocks = function (book, d, load, boxes, counts, all) {
            seen = { boxes: boxes.map(b => b.cells), counts, all }; return real.apply(this, arguments); };
        const opts = { ...app.readBinderOptions(), mode: 'full', sides: { power: true, data: false } };
        const plan = app.planBinder(opts);
        const text = (kind) => { const i = plan.findIndex(p => p.kind === kind);
            return i < 0 ? null : app.renderBinderPage(opts, i).texts.map(x => (typeof x === 'string' ? x : x.text)).join(' | '); };
        const facts = text('facts'), power = text('power') || plan.map(p => `${p.kind}:${p.title}`).join(' | '),
            overview = text('overview');
        plan.forEach((p, i) => { if (p.kind === 'distro') app.renderBinderPage(opts, i); });
        app._bDistroBlocks = real;
        const off = app._pullProcOffPaper, hid = app._pullHiddenOnlyBox;
        app._pullProcOffPaper = () => false; app._pullHiddenOnlyBox = () => false;
        const count = () => app.buildPullList().totals.filter(r => r.type === 'TRUE1')
            .reduce((t, r) => t + r.qty, 0);
        const blank = count();
        ids.slice(0, 8).forEach(b => app.setBoxPowerCable(b, { ft: 17 }));
        const pull = count();
        app._pullProcOffPaper = off; app._pullHiddenOnlyBox = hid;
        return { seen, facts, power, overview, pull, blank };
    }""", ids)
    rows = {r[0]: r for r in out['seen']['boxes']}
    assert rows['D1'][4:] == ['4', f'{3 * C_A + 6 * XD_A:.1f}'], out['seen']
    own = next(r for k, r in rows.items() if 'circuit 2' in k)
    assert own[3].count('XD') == 6 and own[3].endswith('· 1.5 A') and own[4:] == ['', ''], own
    direct = next(r for r in out['seen']['boxes'] if 'breakout box' in r[3] and r is not own)
    assert direct[4:] == ['1', '0.5'], direct
    assert out['seen']['counts'].endswith('8 breakout boxes') and out['seen']['all'] == 5, out['seen']
    assert '8 breakout boxes on distros' in out['facts'] and f'{9600 + 8 * XD_W:,.0f}' in out['facts'], out['facts']
    assert out['pull'] == 8 and out['blank'] == 0, out
    assert not errors


def test_a_fed_leg_counts_the_boxes_on_its_output(page):
    """A 30 A L21-30 output, its leg held to 24 A (80%). WALL's two circuits,
    15.3846 A each, sit on X-Y and Y-Z: leg Y carries both, the currents 60
    degrees apart, 26.6 A, OVER as it stands; with one circuit on X-Y and
    sixteen XDs, 3.9314 A, on the open Y-Z, leg Y reads 17.7 A and is not."""
    pg, errors = page
    rows = [{'id': 'r1', 'connector': 'l2130', 'count': 2, 'coupling': 'll', 'breakerA': 20}]
    ids = show(pg, screens=[{**WALL, 'cols': 2, 'watts': 400, 'number': 1}], outputs=rows, processors=4)
    got = pg.evaluate("""(ids) => {
        const app = window.app, d = app.getDistros()[0];
        const fed = () => app.boxFeedLegAmps(d, [{ layer: app.project.layers[0],
            s: app.getSocaPlan(app.project.layers[0])[0] }], 1);
        const before = fed();
        const free = [1, 2, 3].find(t => !app.getSocaPlan(app.project.layers[0])[0].legs.some(g => g.leg === t));
        app.setBoxPower(ids[0], { kind: 'distro', distroId: 'd1', number: 1, tail: free });
        ids.slice(1).forEach((b, i) => app.chainBoxPower(ids[i], b));
        const L = app.getDistroLoads()[0].legs;
        return { before, after: fed(), distro: { X: L.X.amps, Y: L.Y.amps, Z: L.Z.amps } };
    }""", ids)
    assert got['after'] == pytest.approx(got['distro'])
    assert sum(got['before'].values()) == pytest.approx(2 * C_A)
    assert max(got['after'].values()) > max(got['before'].values())
    assert not errors


def test_a_soca_two_fer_breaker_carries_its_boxes(page):
    """Output 1 a Soca two-fer, WALL's circuit 1 (15.3846 A) on leg A's
    breaker 1. Three XDs on leg B's circuit 1, 0.7371 A, share it: 16.12 A,
    past the 16 A the 20 A breaker holds: OVER, the boxes named. Balance reads
    the same breaker and moves WALL's circuit off it."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'cols': 2, 'watts': 400, 'number': 1, 'pos': [1]},
                            {'name': 'B', 'cols': 1, 'rows': 1, 'x': 3000, 'y': 800, 'number': 1001, 'pos': [4]}],
               twofer=True)
    got = pg.evaluate("""(ids) => {
        const app = window.app, d = app.getDistros()[0];
        const read = () => app.twoferPairs(d).map(r => [r.output, r.tail, r.amps, r.over, r.text]);
        const before = read();
        app.setBoxPower(ids[0], { kind: 'distro', distroId: 'd1', number: 1001, tail: 1 });
        app.chainBoxPower(ids[0], ids[1]); app.chainBoxPower(ids[1], ids[2]);
        const after = read();
        const s = app.suggestPhaseBalance('d1');
        app.applyPhaseBalance(s.moves);
        app._circuitTailCache = null;
        return { before, after, balanced: read() };
    }""", ids)
    on = {(o, t): (a, over) for o, t, a, over, _ in got['before']}
    assert on[(1, 1)] == (pytest.approx(C_A), False)
    one = next(r for r in got['after'] if r[:2] == [1, 1])
    assert one[2] == pytest.approx(C_A + 3 * XD_A) and one[3] is True, one
    assert 'breakout box XD' in one[4] and 'and its chain' in one[4], one
    assert not any(r[3] for r in got['balanced']), got['balanced']
    assert not errors


# ---- Balance ------------------------------------------------------------------------

BALANCE_JS = """(apply) => {
    const app = window.app;
    const s = app._balanceSolve('d1');
    const L = app.getDistroLoads().find(x => x.id === 'd1');
    const r = app.suggestPhaseBalance('d1');
    if (apply) app.applyPhaseBalance(r.moves);
    app._circuitTailCache = null;
    const A = app.getDistroLoads().find(x => x.id === 'd1');
    return { model: [s.model.imb, s.model.busiest], real: [L.imbalancePct, L.legs.worstAmps], moves: r.moves.length,
             after: [A.imbalancePct, A.legs.worstAmps], said: [r.after, r.afterBusiest],
             tails: app.project.layers.map(l => app.getSocaPlan(l).flatMap(x => x.legs.map(g => g.leg))),
             boxes: app.boxPowerOnDistros().map(p => [p.at.number, p.at.tail]),
             clash: app.boxPowerDistroClashes(app.getDistros()[0]).length };
}"""


@pytest.mark.parametrize('spot', ['open circuit', 'screen circuit'])
@pytest.mark.parametrize('n', [1, 5, 16])
def test_balance_weighs_the_boxes_and_keeps_off_their_circuit(page, spot, n):
    """WALL's three circuits stand on sockets 1, 2 and 3 of output 1, the
    boxes on socket 5 (or on a screen's circuit). What Balance weighs is
    what the LEGS line reads, boxes and all, and what it promises is what
    Apply gives; no circuit lands on the boxes' socket. Socket 6 is as even
    as theirs, so the boxes, which need not move, do not."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 2, 3]}], processors=4)
    pg.evaluate("""([ids, n, open]) => {
        const app = window.app;
        app.setBoxPower(ids[0], open ? { kind: 'distro', distroId: 'd1', number: 1, tail: 5 }
            : { kind: 'end', layerId: 1, circuit: 2 });
        for (let i = 1; i < n; i++) app.chainBoxPower(ids[i - 1], ids[i]);
    }""", [ids, n, spot == 'open circuit'])
    got = pg.evaluate(BALANCE_JS, True)
    assert got['model'] == pytest.approx(got['real'])
    assert got['after'] == pytest.approx(got['said'])
    assert got['after'][0] <= got['real'][0] + 1e-9 and got['after'][1] <= got['real'][1] + 1e-9
    # the pairs go X-Y, X-Y, Z-X, Z-X, Y-Z, Y-Z: even needs one of each, and
    # with socket 5 taken the Y-Z one is socket 6
    assert got['moves'] == 1 and got['clash'] == 0, got
    tails = got['tails'][0]
    if spot == 'open circuit':
        assert 5 not in tails and 6 in tails and got['boxes'] == [[1, 5]], got
    assert sorted((t - 1) // 2 for t in tails) == [0, 1, 2], got
    assert not errors


def test_a_screens_circuit_takes_the_circuit_a_box_leaves(page):
    """Boxes on sockets 5 and 6, the only Y-Z pair: one of them leaves and
    WALL's third circuit takes its place, in the one solve (owner,
    2026-12-16). Two loads are never on one circuit, and a screen's circuit
    already on a box's comes off it."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 2, 3]}], processors=4)
    pg.evaluate("""(ids) => { const app = window.app;
        app.setBoxPower(ids[0], { kind: 'distro', distroId: 'd1', number: 1, tail: 5 });
        app.setBoxPower(ids[1], { kind: 'distro', distroId: 'd1', number: 1, tail: 6 }); }""", ids)
    for _ in range(2):
        got = pg.evaluate(BALANCE_JS, True)
        assert got['moves'] == 1 and got['clash'] == 0, got
        tails, boxes = got['tails'][0], [t for _, t in got['boxes']]
        assert len(set(tails) | set(boxes)) == 5, got
        assert sorted((t - 1) // 2 for t in tails) == [0, 1, 2], got
        assert got['after'] == pytest.approx(got['said']) and got['after'][0] < got['real'][0], got
        # then WALL dragged onto a box's socket, as an older show may have it
        pg.evaluate("""([a, b]) => { const app = window.app;
            app.project.layers[0].powerSocaPhasePos = { 1: [...new Set([a, b, 1, 2, 3])].slice(0, 3).sort() };
            app._circuitTailCache = null; }""", boxes)
    assert not errors


def test_reset_offsets_deals_around_a_box(page):
    """Balance's Reset offsets puts a multi back on sockets 1, 2, 3: with a
    box on socket 2 it takes 1, 3 and 4. It used to land on the box."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 4, 6]}])
    pg.evaluate("(id) => window.app.setBoxPower(id, { kind: 'distro', distroId: 'd1', number: 1, tail: 2 })", ids[0])
    got = pg.evaluate("""() => { const app = window.app; app.clearPhaseBalance('d1'); app._circuitTailCache = null;
        return { tails: app.getSocaPlan(app.project.layers[0]).flatMap(x => x.legs.map(g => g.leg)),
                 clash: app.boxPowerDistroClashes(app.getDistros()[0]).length }; }""")
    assert got == {'tails': [1, 3, 4], 'clash': 0}
    assert not errors


# What Balance does with the boxes on a circuit of their own (owner,
# 2026-12-16: "balancing can change ports on XD's connected directly on a
# circuit too"): a box moves along its own multi, placed with its circuits.

SOLVE_JS = """(o) => {
    const app = window.app;
    const legs = () => { app._circuitTailCache = null; const L = app.getDistroLoads().find(x => x.id === 'd1');
        return [L.imbalancePct, L.legs.worstAmps]; };
    const tails = () => app.project.layers.map(l => app.getSocaPlan(l).flatMap(x => x.legs.map(g => g.leg)));
    const boxes = () => Object.fromEntries(app.boxPowerOnDistros().map(p => [p.head.box.id, [Number(p.at.number), Number(p.at.tail)]]));
    const was = { legs: legs(), tails: tails(), boxes: boxes(), store: JSON.stringify(app.project.boxPower),
                  steps: app.history.length };
    const r = app.suggestPhaseBalance('d1');
    const same = JSON.stringify(app.project.boxPower) === was.store && JSON.stringify(tails()) === JSON.stringify(was.tails);
    app.showBalanceDialog('d1');
    const el = document.getElementById('balance-modal');
    const said = el.innerText.replace(/\\s+/g, ' ');
    const rows = [...el.querySelectorAll('.balance-box-move')].map(x => x.innerText.replace(/\\s+/g, ' ').trim());
    const held = [...el.querySelectorAll('.balance-boxes > div')].map(x => x.innerText.replace(/\\s+/g, ' ').trim());
    const btn = el.querySelector('.balance-apply');
    if (btn && (!o || o.apply !== false)) btn.click(); else el.remove();
    app._circuitTailCache = null;
    return { n: [r.searched, r.total, r.exhaustive], promised: [r.after, r.afterBusiest], said, rows, held, apply: !!btn, same, was,
             legs: legs(), tails: tails(), boxes: boxes(), store: JSON.stringify(app.project.boxPower),
             steps: app.history.length - was.steps, clash: app.boxPowerDistroClashes(app.getDistros()[0]).length };
}"""


def feed(pg, ids, spots):
    """Box i on (output, circuit) `spots[i]`; a list of boxes is a chain."""
    pg.evaluate("""([ids, spots]) => { const app = window.app; let k = 0;
        for (const [number, tail, n] of spots) {
            app.setBoxPower(ids[k], { kind: 'distro', distroId: 'd1', number, tail });
            for (let i = 1; i < (n || 1); i++) app.chainBoxPower(ids[k + i - 1], ids[k + i]);
            k += n || 1;
        } }""", [ids, [list(s) for s in spots]])


def holds(got):
    """What every answer of Balance promises."""
    assert got['same'], 'the suggestion wrote something'
    assert got['clash'] == 0, got
    assert got['legs'] == pytest.approx(got['promised'], abs=1e-6), got
    if got['apply']:
        assert got['legs'][0] < got['was']['legs'][0] and got['legs'][1] <= got['was']['legs'][1] + 1e-6, got
        assert got['steps'] == 1, got
    else:
        assert got['store'] == got['was']['store'] and got['tails'] == got['was']['tails'] and got['steps'] == 0, got
    # a box never leaves its output
    assert {k: v[0] for k, v in got['boxes'].items()} == {k: v[0] for k, v in got['was']['boxes'].items()}, got


# the four walls of five, four, five and four circuits, a box on a spare one
# of each, as on a show of the owner's
FOUR = [{'name': f'W{i + 1}', 'cols': n, 'rows': 4, 'x': 200 + i * 1400, 'y': 800, 'watts': 800, 'number': i + 1, 'pos': pos}
        for i, (n, pos) in enumerate([(5, [1, 3, 4, 5, 6]), (4, [1, 3, 5, 6]), (5, [1, 2, 3, 4, 5]), (4, [1, 2, 3, 4])])]
FOUR_BOXES = [(1, 2), (2, 2), (3, 6), (4, 5)]


def test_balance_tries_every_place_of_the_boxes_too(page):
    """A wall of five with a box on the sixth circuit has C(6,5) = 6
    arrangements, one of four with a box C(6,4) x 2 = 30: 6 x 30 x 6 x 30 =
    32,400, all tried. Adding the same up by load gives the same best. Undo
    and redo carry the circuits and the boxes as one step."""
    pg, errors = page
    ids = show(pg, screens=FOUR, processors=2)
    feed(pg, ids, FOUR_BOXES)
    merged = pg.evaluate("""() => {
        const app = window.app, d = app.getDistros()[0], s = app._balanceSolve('d1'), names = app.distroLegNames(d);
        const at = s.options.map((o, t) => o[s.choice[t]]);
        const zero = [0, 0, 0, 0, 0, 0], plus = (a, b) => a.map((x, i) => x + b[i]);
        let best = null, loads = 0;
        // (every circuit and box of this distro is in the search)
        const ok = app._balanceMergedSearch(s.options, new Map(), zero, (vec, moved, choice) => {
            loads += 1;
            const f = app._balanceFigures(vec, names);
            if (f.busiest <= s.before.busiest + 1e-6 && (!best || f.imb < best.imb - 1e-7
                || (f.imb < best.imb + 1e-7 && f.busiest < best.busiest - 1e-6))) best = { ...f, of: choice() };
        });
        const one = app._balanceFigures(at.reduce((v, o) => plus(v, o.vec), zero), names);
        const two = app._balanceFigures(best.of.reduce((v, i, t) => plus(v, s.options[t][i].vec), zero), names);
        return { ok, loads, one: [one.imb, one.busiest], two: [two.imb, two.busiest], best: [best.imb, best.busiest] };
    }""")
    assert merged['ok'] and 1 < merged['loads'] < 12000, merged
    assert merged['best'] == pytest.approx(merged['one'], abs=1e-5) and merged['two'] == pytest.approx(merged['one'], abs=1e-5), merged
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert got['n'] == [32400, 32400, True] and got['apply'], got['n']
    assert 'Checked all 32,400 arrangements of 4 multis and their breakout boxes.' in got['said'], got['said']
    assert 'stays where it is' not in got['said'] and not got['held'], got['said']
    state = """(w) => { const app = window.app; app._circuitTailCache = null;
        return JSON.stringify([app.project.layers.map(l => app.getSocaPlan(l).flatMap(x => x.legs.map(g => g.leg))),
                               JSON.stringify(app.project.boxPower)]) === w; }"""
    dump = lambda t, s: json.dumps([t, s], separators=(',', ':'))  # noqa: E731
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_function(state, arg=dump(got['was']['tails'], got['was']['store']), timeout=5000)
    pg.evaluate("() => window.app.redo()")
    pg.wait_for_function(state, arg=dump(got['tails'], got['store']), timeout=5000)
    assert not errors


def test_balance_moves_the_fewest_plugs(page):
    """The four walls again, each of the 32,400 arrangements weighed here one
    by one: none as good as the one offered (to a hundredth of a point and a
    thousandth of an amp) moves fewer plugs, and none with as few plugs
    moves fewer of the screens' circuits."""
    pg, errors = page
    ids = show(pg, screens=FOUR, processors=2)
    feed(pg, ids, FOUR_BOXES)
    got = pg.evaluate("""() => {
        const app = window.app, d = app.getDistros()[0], s = app._balanceSolve('d1'), names = app.distroLegNames(d);
        const count = (t, o) => [s.targets[t].fromFlat.filter((x, k) => x !== o.tails[k]).length,
            s.targets[t].boxes.filter((b, k) => b.tail !== o.boxTails[k]).length];
        const all = [];
        const walk = (t, vec, c, b) => {
            if (t === s.options.length) { all.push([app._balanceFigures(vec, names), c + b, c]); return; }
            for (const o of s.options[t]) { const [x, y] = count(t, o);
                walk(t + 1, vec.map((v, i) => v + o.vec[i]), c + x, b + y); }
        };
        walk(0, [0, 0, 0, 0, 0, 0], 0, 0);
        const ok = all.filter(x => x[0].busiest <= s.before.busiest + 1e-6);
        const least = Math.min(...ok.map(x => x[0].imb));
        const peak = Math.min(...ok.filter(x => x[0].imb <= least + 1e-7).map(x => x[0].busiest));
        const good = ok.filter(x => x[0].imb <= least + 0.01 && x[0].busiest <= peak + 0.001);
        const plugs = Math.min(...good.map(x => x[1]));
        const mine = s.options.map((o, t) => count(t, o[s.choice[t]]));
        return { n: all.length, good: good.length, plugs, circuits: Math.min(...good.filter(x => x[1] === plugs).map(x => x[2])),
                 mine: [mine.reduce((n, x) => n + x[0] + x[1], 0), mine.reduce((n, x) => n + x[0], 0)] };
    }""")
    assert got['n'] == 32400 and got['good'] > 1, got
    assert got['mine'] == [got['plugs'], got['circuits']], got
    assert not errors


def test_balance_names_each_screen_once(page):
    """Two multis of one screen on one output, and a grouped wall whose
    circuits run onto its second member: the heading names every screen the
    multi feeds, once."""
    pg, errors = page
    show(pg, screens=[{'name': 'M1', 'cols': 2, 'rows': 4, 'x': 800, 'y': 800, 'group': 'g1', 'watts': 800, 'number': 1,
                       'pos': [1, 2, 3], 'paths': [col(0, 4), col(1, 4), col(0, 4, on=2)]},
                      {'name': 'M2', 'cols': 2, 'rows': 4, 'x': 1200, 'y': 800, 'group': 'g1', 'watts': 800, 'paths': []},
                      {'name': 'B', 'cols': 4, 'rows': 4, 'x': 3000, 'y': 800, 'watts': 800, 'number': 2}])
    pg.evaluate("""() => { const app = window.app, b = app.project.layers[2];
        b.powerSocaSplits = [1]; b.powerSocaDistro = { 1: 'd1', 2: 'd1' }; b.powerSocaNumber = { 1: 2, 2: 2 };
        b.powerSocaPhasePos = { 1: [1], 2: [2, 3, 4] }; app._circuitTailCache = null; }""")
    got = pg.evaluate("() => window.app._balanceTargets('d1').map(t => [t.name, t.legs, t.layerName])")
    assert got == [['D1', 3, 'M1 + M2'], ['D2', 4, 'B']], got
    assert not errors


def test_balance_moves_one_box(page):
    """WALL's five circuits with a box on the sixth: nothing could move. Now
    the six places are tried."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'cols': 5, 'watts': 800, 'number': 1, 'pos': [1, 2, 3, 4, 5]}], processors=4)
    feed(pg, ids, [(1, 6, 8)])
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert got['n'] == [6, 6, True], got


def test_balance_moves_the_boxes_of_an_output_with_no_screen(page):
    """Boxes on circuits 1 and 2 of output 2, where no screen is: both on
    X-Y, so one moves. They are named with their circuits, in the form the
    circuit moves have; the chain, the cable and its length go with them."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 3, 5]}], processors=4)
    feed(pg, ids, [(2, 1, 8), (2, 2, 8)])
    pg.evaluate("(ids) => { window.app.setBoxPowerCable(ids[0], { ft: 75 }); window.app.setBoxPowerCable(ids[8], { ft: 50 }); }", ids)
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert got['apply'] and len(got['rows']) == 1 and got['n'][2] is True, got
    old, new = json.loads(got['was']['store']), json.loads(got['store'])
    moved = [k for k in old if old[k] != new[k]]
    assert len(moved) == 1 and moved[0] in (ids[0], ids[8]), got
    a, b = old[moved[0]], new[moved[0]]
    assert {**a, 'at': None} == {**b, 'at': None} and b['ft'] in (75, 50), (a, b)
    name = 'XD P1 A' if moved[0] == ids[0] else 'XD P3 A'
    assert got['rows'] == [f"{name} + 7 more (2.0 A) socket {a['at']['tail']} → socket {b['at']['tail']}"], got['rows']
    assert len(new) == 16 and 'breakout boxes along the same fan' in got['said'], got['said']
    # once balanced there is no more to gain
    again = pg.evaluate(SOLVE_JS)
    holds(again)
    assert not again['apply'], again
    assert not errors


def test_balance_places_two_boxes_on_a_shared_multi(page):
    """Two screens of two circuits on output 1 and two boxes beside them:
    C(6,4) x 2 = 30 arrangements, the boxes alike so C(6,4) = 15. The
    circuits keep wall order across the screens."""
    pg, errors = page
    two = [{**WALL, 'cols': 2, 'watts': 800, 'number': 1, 'pos': [1, 2]},
           {'name': 'B', 'cols': 2, 'rows': 4, 'x': 3000, 'y': 800, 'watts': 800, 'number': 1, 'pos': [3, 4]}]
    ids = show(pg, screens=two, processors=2)
    feed(pg, ids, [(1, 5), (1, 6)])
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert got['n'] == [15, 15, True] and got['apply'], got
    a, b = got['tails']
    assert len({*a, *b, *(t for _, t in got['boxes'].values())}) == 6 and max(a) < min(b), got
    # the same with boxes of two weights: which is where matters
    ids = show(pg, screens=two, processors=2)
    feed(pg, ids, [(1, 5), (1, 6, 3)])
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert got['n'] == [30, 30, True], got
    assert not errors


@pytest.mark.parametrize('shared', [False, True], ids=['its own multi', 'a shared multi'])
def test_a_locked_screen_holds_the_boxes_on_its_multi(page, shared):
    """WALL locked: its multi's boxes stay with it, and the dialog says which
    and why. A box on an output of its own may still move."""
    pg, errors = page
    walls = [{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 2, 3]}]
    if shared:
        walls.append({'name': 'B', 'cols': 1, 'rows': 4, 'x': 3000, 'y': 800, 'watts': 400, 'number': 1, 'pos': [4]})
    ids = show(pg, screens=walls, processors=4)
    feed(pg, ids, [(1, 5, 2), (2, 1, 5), (2, 2, 5)])
    pg.evaluate("() => { window.app.project.layers[0].locked = true; window.app._circuitTailCache = null; }")
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert got['tails'] == got['was']['tails'] and got['boxes'][ids[0]] == [1, 5], got
    assert got['held'] == ['· XD P1 A + XD P1 B (D1 circuit 5) stays where it is. WALL is locked.'], got
    # the same when nothing at all may move
    pg.evaluate("(ids) => { window.app.removeBoxPower(ids[2]); window.app.removeBoxPower(ids[7]); }", ids)
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert not got['apply'] and got['held'] == ['· XD P1 A + XD P1 B (D1 circuit 5) stays where it is. WALL is locked.'], got
    assert not errors


PAIRED = [{'id': 'r1', 'connector': 'soca', 'count': 2, 'coupling': 'll', 'breakerA': 20},
          {'id': 'r2', 'connector': 'soca', 'count': 2, 'coupling': 'll', 'breakerA': 20, 'pairedWith': 'r1'}]


def test_no_box_lands_on_a_paired_connectors_circuit(page):
    """Output 3 carries the same six circuits as output 1. WALL is on output
    1, two boxes on output 3: whatever Balance does, no circuit is used
    through both."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 2, 3]}], processors=4, outputs=PAIRED)
    assert pg.evaluate("() => window.app.distroFace(window.app.getDistros()[0]).boxes.some(b => b.paired)")
    feed(pg, ids, [(3, 5, 4), (3, 6)])
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert got['apply'], got
    used = got['tails'][0] + [t for _, t in got['boxes'].values()]
    assert len(set(used)) == 5, got
    assert not errors


def test_a_soca_two_fer_box_comes_off_an_over_breaker(page):
    """Output 1 a Soca two-fer, WALL full on leg A: every breaker carries
    15.3846 A but the last. Three XDs on leg B's circuit 1 put it over 16 A;
    the only circuit with room is 6, and the box goes there."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'cols': 5, 'watts': 800, 'number': 1, 'pos': [1, 2, 3, 4, 5]}], twofer=True)
    feed(pg, ids, [(1001, 1, 3)])
    pg.evaluate("() => { window.app.project.layers[0].locked = true; window.app._circuitTailCache = null; }")
    over = "() => window.app.twoferPairs(window.app.getDistros()[0]).filter(r => r.over).length"
    assert pg.evaluate(over) == 1
    got = pg.evaluate(SOLVE_JS)
    assert got['apply'] and got['boxes'][ids[0]] == [1001, 6] and got['clash'] == 0, got
    assert pg.evaluate(over) == 0
    assert 'is back within its breakers.' in got['said'], got['said']
    assert not errors


def test_a_direct_output_keeps_its_box(page):
    """A box on a TRUE1 output has nowhere else to go, and the dialog says
    so; Reset offsets leaves every box where Balance put it."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 2, 3]}], processors=4)
    feed(pg, ids, [(5, 1), (1, 5, 4), (1, 6, 4)])
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert got['boxes'][ids[0]] == [5, 1] and len(got['held']) == 1, got
    assert got['held'][0].startswith('· XD P1 A (') and got['held'][0].endswith('has one circuit.'), got
    after = pg.evaluate("""() => { const app = window.app; app.clearPhaseBalance('d1'); app._circuitTailCache = null;
        return { store: JSON.stringify(app.project.boxPower), clash: app.boxPowerDistroClashes(app.getDistros()[0]).length }; }""")
    assert after == {'store': got['store'], 'clash': 0}
    assert not errors


def test_a_balanced_show_opens_as_it_was_saved(page):
    """Apply, save, open again: the circuits and the boxes are where Balance
    put them, on the server too."""
    pg, errors = page
    ids = show(pg, screens=FOUR, processors=2)
    feed(pg, ids, FOUR_BOXES)
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert any(got['boxes'][k] != got['was']['boxes'][k] for k in got['boxes']), got
    back = pg.evaluate("""async () => { const app = window.app;
        await app._distroPushQueue; await new Promise(r => setTimeout(r, 400));
        const p = await (await fetch('/api/project')).json();
        app.project = p; app._circuitTailCache = null; app._boxPowerForget();
        return [JSON.stringify(p.boxPower), p.layers.map(l => app.getSocaPlan(l).flatMap(x => x.legs.map(g => g.leg)))]; }""")
    assert json.loads(back[0]) == json.loads(got['store']) and back[1] == got['tails'], (back, got)
    assert not errors


def test_balance_leaves_boxes_that_are_even_where_they_are(page):
    """A wall and three boxes, each one to a pair of legs: nothing is
    offered, and nothing that was tried is said to be held."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 3, 5]}], processors=2)
    feed(pg, ids, [(2, 1), (2, 3), (2, 5)])
    got = pg.evaluate(SOLVE_JS)
    holds(got)
    assert not got['apply'] and not got['held'] and 'None beats the current' in got['said'], got
    assert not errors


WAYS_JS = """([ids, tails]) => {
    const app = window.app, l = app.project.layers[0];
    const said = [], say = app._dockSay, toast = app._toast, crowd = app._sayCrowdRefusal;
    app._dockSay = (t) => said.push(t); app._toast = (t) => said.push(t); app._sayCrowdRefusal = (say) => said.push(say());
    const on = () => { app._circuitTailCache = null; return app.getSocaPlan(l).map(s => [s.distroId || null, s.number,
        s.legs.map(g => g.leg)]); };
    const clash = () => app.boxPowerDistroClashes(app.getDistros()[0]).length;
    const start = JSON.parse(JSON.stringify(l));
    const reset = () => { for (const k of Object.keys(l)) if (k.startsWith('powerSoca')) {
        if (start[k] === undefined) delete l[k]; else l[k] = JSON.parse(JSON.stringify(start[k])); }
        app._circuitTailCache = null; said.length = 0; };
    tails.forEach((tail, i) => app.setBoxPower(ids[i], { kind: 'distro', distroId: 'd1', number: 1, tail }));
    const out = {};
    const way = (name, fn) => { reset(); fn(); out[name] = { on: on(), clash: clash(), said: said.slice() }; };
    const run = { kind: 'run', layerId: l.id, num: 3, socaIndex: 1 };
    // one circuit dropped on the box's circuit, and on a free one
    way('circuit onto it', () => app._dockDropTail({ type: 'tail', distroId: 'd1', number: 1, tail: tails[0], title: `D1 circuit ${tails[0]}` },
        { kind: 'run', layerId: l.id, num: 1, socaIndex: 1 }));
    // the whole output dropped on the last circuit
    way('output onto the wall', () => app._dockDropSlot({ type: 'slot', distroId: 'd1', number: 1, title: 'D1' }, run));
    // pinned by number
    way('pinned', () => { app.setSocaDistro(l, 1, 'd1', false); app.setSocaNumber(l, 1, 1, false); });
    // Add <type> from...: the next output nothing is on
    way('added', () => { const p = app._plugDropPlan({ type: 'plug', distroId: 'd1', output: 'face:r1', title: 'D' }, l);
        out.adds = p.number; });
    // moved by hand onto it
    way('moved', () => { app.setSocaDistro(l, 1, 'd1', false); app.setSocaNumber(l, 1, 1, false); said.length = 0;
        app.setSocaCircuitPositions(l, 1, [1, 2, 3], 3); });
    reset();
    app._dockSay = say; app._toast = toast; app._sayCrowdRefusal = crowd;
    return out;
}"""


def test_no_gesture_lands_a_circuit_on_a_box(page):
    """Output 1's circuit 2 powers a box. WALL's three circuits, on no distro
    yet: one dropped on circuit 2 is refused, saying what is there; the
    output dropped on the wall, or the multi pinned to it, takes circuits 1,
    3 and 4; the menu's Add takes another output; a move onto 2 is refused."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400}])
    out = pg.evaluate(WAYS_JS, [ids, [2]])
    assert all(v['clash'] == 0 for k, v in out.items() if k != 'adds'), out
    one = out['circuit onto it']
    assert one['on'][0][0] is None and one['said'] == [
        'Circuit 2 powers breakout box XD P1 A. Remove its power first, or drop on a free circuit.'], one
    assert out['output onto the wall']['on'] == [['d1', 1, [1, 3, 4]]], out
    assert out['pinned']['on'] == [['d1', 1, [1, 3, 4]]], out
    assert out['adds'] == 2, out
    assert out['moved']['on'] == [['d1', 1, [1, 3, 4]]] and 'Circuit 2 powers breakout box XD P1 A.' in out['moved']['said'][0], out
    assert not errors


def test_an_output_the_boxes_fill_takes_what_is_left(page):
    """Boxes on four of output 1's six circuits: the output dropped on WALL's
    third circuit takes two and says so, and a pin of all three is refused.
    With all six it takes none, and says which circuits power what."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400}], processors=2)
    out = pg.evaluate(WAYS_JS, [ids, [2, 3, 5, 6]])
    took = out['output onto the wall']
    assert took['on'][0] == ['d1', 1, [1, 4]] and took['clash'] == 0 and 'had 2 free circuits and took 2' in took['said'][0], took
    pin = out['pinned']
    assert pin['on'][0][1] != 1 and pin['said'] == [
        "D1 has 2 free circuits for WALL's 3. Circuits 2, 3, 5 and 6 power breakout boxes XD P1 A, XD P1 B, XD P1 C and XD P1 D."], pin
    ids = show(pg, screens=[{**WALL, 'watts': 400}], processors=2)
    full = pg.evaluate(WAYS_JS, [ids, [1, 2, 3, 4, 5, 6]])['output onto the wall']
    assert full['on'][0][0] is None and full['said'][0].startswith('D1 has no free circuits:'), full
    assert 'Circuits 1, 2, 3, 4, 5 and 6 power breakout boxes' in full['said'][0], full
    assert not errors


def test_circuits_dealt_round_a_box_stay_when_it_goes(page):
    """A box on output 1's circuit 2, WALL's three circuits pinned there after
    it: 1, 3 and 4. A second screen on the output takes 5. The box taken off,
    they stay on 1, 3 and 4 (they are cabled). On a locked screen nothing may
    be written to hold them, so the box stays and the lock says why."""
    pg, errors = page
    two = [{**WALL, 'watts': 400}, {'name': 'B', 'cols': 2, 'rows': 4, 'x': 3000, 'y': 800, 'watts': 400}]
    for locked in (False, True):
        ids = show(pg, screens=two)
        got = pg.evaluate("""([id, locked]) => {
            const app = window.app, [l, b] = app.project.layers;
            const on = (x) => { app._circuitTailCache = null; return app.getSocaPlan(x).flatMap(s => s.legs.map(g => g.leg)); };
            app.setBoxPower(id, { kind: 'distro', distroId: 'd1', number: 1, tail: 2 });
            const pin = (x) => { app.setSocaDistro(x, 1, 'd1', false); app.setSocaNumber(x, 1, 1, false); };
            pin(l);
            const out = { at: on(l), stored: !!(l.powerSocaPhasePos || {})[1] };
            if (!locked) { pin(b); out.joined = [on(l), on(b)]; app.setSocaDistro(b, 1, null, false); delete l.powerSocaPhasePos[1]; }
            l.locked = locked;
            const errs = [], real = app._showLockedError;
            app._showLockedError = function (ls) { if (ls && ls.length) errs.push(ls.map(x => x.name)); };
            out.removed = app.removeBoxPower(id);
            app._showLockedError = real;
            out.after = on(l); out.left = Object.keys(app.project.boxPower).length; out.errs = errs;
            l.locked = false;
            return out;
        }""", [ids[0], locked])
        assert got['at'] == [1, 3, 4] and got['stored'] is False, got
        assert got['after'] == [1, 3, 4], got
        if locked:
            assert got['removed'] is False and got['left'] == 1 and got['errs'] == [['WALL']], got
        else:
            assert got['joined'] == [[1, 3, 4], [5]], got
            assert got['removed'] is True and got['left'] == 0 and not got['errs'], got
    assert not errors


def test_a_show_saved_with_a_clash_says_so(page):
    """A circuit stored on the box's own, as Balance used to leave it: the
    tray's chip reads clash, and the distro's checks name both."""
    pg, errors = page
    ids = show(pg, screens=[{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 3, 4]}])
    pg.evaluate("""(id) => { const app = window.app;
        app.setBoxPower(id, { kind: 'distro', distroId: 'd1', number: 1, tail: 2 });
        app.project.layers[0].powerSocaPhasePos = { 1: [1, 2, 4] };
        app._circuitTailCache = null;
        app.renderHardwareDock(); }""", ids[0])
    assert 'clash' in pg.evaluate(CHIP_JS, [1, 2])['text']
    texts = pg.evaluate("() => window.app._dockPowerWarnings.map(w => w.text)")
    assert any('is powered from D1 circuit 2, and' in t and 'is on that circuit too' in t for t in texts), texts
    # and a box is never put on a circuit a screen's is on
    assert pg.evaluate("(id) => window.app.setBoxPower(id, { kind: 'distro', distroId: 'd1', number: 1, tail: 4 })", ids[1]) is False
    assert not errors


# A circuit's chip in the tray: its two lines, its bar and its hover.
BOX_CHIP_JS = """([n, t]) => {
    const tile = [...document.querySelectorAll('#hardware-dock .hw-dock-tile')]
        .find(x => x.dataset.lrdBoxPower && x.querySelector('.lrd-tile-line').textContent.trim().startsWith(`${t} `));
    if (!tile) return null;
    const bar = tile.querySelector('.hw-dock-bar');
    return { lines: [...tile.querySelectorAll('.lrd-tile-line')].map(x => x.textContent.trim()),
             bar: parseFloat(bar.firstElementChild.style.width), px: bar.firstElementChild.getBoundingClientRect().width,
             fill: !!tile.querySelector('.hw-dock-fill'), hover: tile.querySelector('.lrd-tile-face').title };
}"""


@pytest.mark.parametrize('outputs', [None, 'built'])
@pytest.mark.parametrize('alone', [False, True])
def test_a_box_on_its_own_circuit_shows_its_load_on_every_distro(page, outputs, alone):
    """The chip of a circuit that feeds a box by itself is named like the
    ones beside it and shows the box's amps, in figures and on the bar,
    against a 20 A breaker at 80% (16 A) - on a distro with the standard
    outputs too, where the bar was empty, and on a multi no screen is on
    (owner, 2026-12-16)."""
    pg, errors = page
    o = {'screens': [{'name': 'WALL', 'cols': 4, 'rows': 4, 'number': 1}]}
    if outputs is None:
        o['outputs'] = None
    ids = pg.evaluate(SHOW_JS, o)
    n, t = (2, 3) if alone else (1, 6)
    pg.evaluate("""([id, at, next]) => {
        const app = window.app;
        app.setBoxPower(id, at);
        app.chainBoxPower(id, next);
        app.renderHardwareDock();
    }""", [ids[0], {'kind': 'distro', 'distroId': 'd1', 'number': n, 'tail': t}, ids[1]])
    assert pg.evaluate("() => !!window.app.distroFace(window.app.getDistros()[0])") == (outputs is not None)
    chip = pg.evaluate(BOX_CHIP_JS, [n, t])
    assert chip, pg.evaluate("() => document.querySelector('#hardware-dock').innerText")
    amps = 2 * XD_A
    assert chip['lines'][0] == f'{t} D{n}-{t} {amps:.1f} A', chip
    assert chip['bar'] == pytest.approx(amps / 16 * 100, abs=0.01) and chip['fill'] and chip['px'] >= 3, chip
    assert f'{amps:.2f} A of 16 A' in chip['hover'], chip
    assert errors == []

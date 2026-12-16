"""A power cable's tag is two lines, its length over its connector, and no
tag of the power map covers another one or a label disc (owner, 2026-12-15:
"cable tags are on top of each other", "remember we can wrap text", "can
wrap any of those tags if need be"; 2026-12-16: "we should probably have
most, if not all, cable tag text wrap because it saves more space and kind
of looks cleaner"; canvas-power.js cableTagLayout, placeTagHeads,
_clearTags, _planGroupTags, _planBoxPower).

The wall it was seen on: circuits run down in column pairs, each a 2fer with
its "2fer" pill under the disc and its cable under that, and the last
circuit one column wide with no splitter. Its "25' TRUE1" stood in the 2fer
pills' row, wider than its column, over the end of the "2fer" next door.

The rule held here:
  * every cable is its length over its connector, same type size, centered
    in one pill; a 2fer pill is one line, next to its disc;
  * one line is for a place two are too tall for, between a top row's discs
    and the screen's edge, and then the whole screen's cables are on one: the
    ruled side is kept, and a screen's tags look the same;
  * a map where nothing is covered is not laid out again;
  * a grouped wall's tags are laid out together, though a circuit that runs
    from one member to the next is drawn after both;
  * a breakout box tag goes on two lines only where the cable written on it
    pushes a tag out, folds a chain or leaves a line crossing a tag, and
    only where the tags end up closer in;
  * the picture files and the binder's sheets draw both lines, centered, and
    a right-click on a wrapped box tag lands on the tag as drawn.

Everything is read off the map's own label registry: what is tested is what
was drawn.
"""

import itertools
import json
import re

import pytest

from conftest import open_app, replaces_show
from test_box_power_runs import QUIET, SHOW_JS
from test_box_power_tags import check, lay, wall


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
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'power'")
    yield pg, errors
    context.close()


# o.screens [{ name, cols, rows, cw, ch, x, y, size (label), paths (circuits
# drawn by hand, lists of [row, col] or [row, col, screen number]), merge
# (circuits sharing one feed), cables { circuit: length }, group, turn, off
# (screen settings) }], o.back, o.stock (the cable stock's lengths), o.unit.
BUILD_JS = replaces_show("""async (o) => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, { method, headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body) }).then(r => r.json());
    const p = await j('GET', '/api/project');
    p.canvases = [{ id: 'c1', name: 'C1', color: '#4A90E2', visible: true, raster_width: 6000, raster_height: 4000,
        show_raster_width: 6000, show_raster_height: 4000, workspace_x: 0, workspace_y: 0, show_workspace_x: 0,
        show_workspace_y: 0, data_flow_perspective: o.back ? 'back' : 'front', power_perspective: o.back ? 'back' : 'front' }];
    p.active_canvas_id = 'c1';
    const groups = {};
    p.layers = o.screens.map((s, i) => {
        const id = i + 1, cw = s.cw || 200, ch = s.ch || 200, x = s.x || 0, y = s.y || 0;
        if (s.group) (groups[s.group] = groups[s.group] || []).push(id);
        const l = { id, name: s.name, type: 'screen', visible: true, columns: s.cols, rows: s.rows,
            cabinet_width: cw, cabinet_height: ch, offset_x: x, offset_y: y, showOffsetX: x, showOffsetY: y,
            rotation: s.turn || 0, showRotation: s.turn || 0, canvas_id: 'c1', show_canvas_id: 'c1',
            group_id: s.group || null, panel_weight: 20, weight_unit: 'kg', panelWatts: 50, powerVoltage: 208,
            powerAmperage: 20, processorType: 'brompton', bitDepth: 8, frameRate: 60, flowPattern: 'tl-h',
            powerLabelSize: s.size || 70, powerFlowPattern: 'custom', lastPowerFlowPattern: 'tl-v', powerCustomPath: true,
            powerCustomPaths: Object.fromEntries((s.paths || []).map((run, k) => [k + 1, run.map(([row, col, on]) =>
                ({ row, col, ...(on ? { layerId: on } : {}) }))])),
            powerCustomIndex: (s.paths || []).length + 1, powerCustomOverrides: [], powerOrganized: true,
            powerBreakoutType: 'soca-true1',
            powerSplitters: { enabled: true, maxWays: 6, manual: { merge: s.merge || [], split: [] } },
            powerSocaDistro: Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => [n, 'd1'])),
            powerCircuitCables: Object.fromEntries(Object.entries(s.cables || {}).map(([n, ft]) => [n, { ft }])),
            showPowerCableTags: true, showPowerNferTags: true, ...(s.off || {}), panels: [] };
        for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) l.panels.push({ row: r, col: c,
            x: x + c * cw, y: y + r * ch, width: cw, height: ch, hidden: false, blank: false, halfTile: 'none' });
        return l;
    });
    p.groups = Object.entries(groups).map(([id, layer_ids]) => ({ id, name: id, layer_ids }));
    p.processors = [];
    p.distros = [{ id: 'd1', name: 'D', ratingA: 400, system: '120/208', voltage: 208, phase: 3 }];
    delete p.port_assignments; delete p.boxPower; delete p.cableStock;
    p.cableUnit = o.unit || 'ft';
    if (o.stock) p.cableStock = { perKind: false, ft: { all: o.stock }, m: { all: [] } };
    await j('PUT', '/api/project', p);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('tags_wrap');
    app.selectLayer(app.project.layers[0]);
    app._circuitTailCache = null; app._boxPowerMemo = null; app._boxPowerStandMemo = null;
    await app.refreshProcessors();
    app.renderLayers();
    window.canvasRenderer.render();
}""")

# The map at `zoom`, in page units. `plain`: as it was before any tag was
# laid out again.
MAP_JS = """([zoom, plain]) => {
    const r = window.canvasRenderer, keep = [r.zoom, r.panX, r.panY];
    if (plain) { r._clearTags = () => {}; r._planGroupTags = () => {}; }
    [r.zoom, r.panX, r.panY] = [zoom, 300, 300];
    let boxes;
    try { r.startLabelProbe(); r.render(); boxes = r.endLabelProbe(); }
    finally { delete r._clearTags; delete r._planGroupTags; [r.zoom, r.panX, r.panY] = keep; r.render(); }
    return boxes.filter(b => ['tag', 'gang', 'disc', 'load', 'jump', 'box'].includes(b.kind)).map(b => ({ kind: b.kind, text: b.text,
        x: (b.x - 300) / zoom, y: (b.y - 300) / zoom, w: b.w / zoom, h: b.h / zoom,
        lines: (b.pill ? b.pill.lines : b.lines) || null, size: b.pill ? b.pill.size : null }));
}"""


def build(pg, *screens, **o):
    pg.evaluate(BUILD_JS, json.loads(json.dumps({'screens': list(screens), **o})))
    pg.wait_for_timeout(60)


def drawn(pg, zoom=0.5, plain=False):
    return pg.evaluate(MAP_JS, [zoom, plain])


def faults(boxes):
    """Every pill over another pill or over a disc, as lines."""
    pills = [b for b in boxes if b['kind'] != 'disc']
    out = []
    for a, b in itertools.combinations(pills, 2):
        if (min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x']) > 0.6
                and min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y']) > 0.6):
            out.append('%s over %s' % (a['text'], b['text']))
    for a in pills:
        for d in (b for b in boxes if b['kind'] == 'disc'):
            cx, cy, r = d['x'] + d['w'] / 2, d['y'] + d['h'] / 2, d['w'] / 2 - 0.6
            qx, qy = min(max(cx, a['x']), a['x'] + a['w']), min(max(cy, a['y']), a['y'] + a['h'])
            if (qx - cx) ** 2 + (qy - cy) ** 2 < r * r:
                out.append('%s over disc %s' % (a['text'], d['text']))
    return out


def off_disc(boxes):
    """The splitter pills hung under a cable tag that hangs under its disc
    (or over one over it): not next to their disc."""
    discs = [b for b in boxes if b['kind'] == 'disc']
    mid = lambda b: b['x'] + b['w'] / 2  # noqa: E731
    out = []
    for p in (b for b in boxes if b['kind'] == 'gang'):
        mine = [t for t in boxes if t['kind'] == 'tag' and abs(mid(t) - mid(p)) < 1 and abs(t['y'] - p['y']) < 3 * p['h']]
        d = min(discs, key=lambda d: abs(mid(d) - mid(p)) + abs(d['y'] - p['y']))
        if mine and abs(mid(d) - mid(p)) < d['w'] / 2 and abs(mine[0]['y'] - d['y']) < abs(p['y'] - d['y']):
            out.append(p)
    return out


def tags(boxes, kind='tag'):
    return sorted((b for b in boxes if b['kind'] == kind), key=lambda b: (b['x'], b['y']))


def rects(boxes):
    return sorted((b['kind'], b['text'], b['lines'], *[round(b[k], 1) for k in 'xywh']) for b in boxes)


def column(c, rows, up=False):
    run = [[r, c] for r in range(rows)]
    return run[::-1] if up else run


def across(r, cols, left=False):
    run = [[r, c] for c in range(cols)]
    return run[::-1] if left else run


def seen_wall(**o):
    """The wall it was seen on: two 2fers of two columns, and one column."""
    return {'name': 'SEEN', 'cols': 5, 'rows': 6, 'paths': [column(c, 6) for c in range(5)],
            'merge': [[1, 2], [3, 4]], 'cables': {1: 25, 3: 10, 5: 25}, **o}


# -- the wall it was seen on -------------------------------------------------

@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_the_wall_it_was_seen_on(page, back):
    """The single column's tag covered the 2fer pill beside it while its
    cable was on one line. On two, every cable and every 2fer pill has its
    own place."""
    pg, errors = page
    build(pg, seen_wall(), back=back)
    now = drawn(pg)
    assert faults(now) == []
    order = tags(now)[::-1] if back else tags(now)
    assert [t['lines'] for t in order] == [["25'", 'TRUE1'], ["10'", 'TRUE1'], ["25'", 'TRUE1']]
    assert all(p['lines'] == ['2fer'] for p in tags(now, 'gang'))
    # in its own row: the lone tag's top is the 2fer pills' top, and the
    # cable of a 2fer hangs centered under its pill
    pills = tags(now, 'gang')[::-1] if back else tags(now, 'gang')
    assert order[2]['y'] == pytest.approx(pills[0]['y'], abs=0.5)
    assert order[1]['x'] + order[1]['w'] / 2 == pytest.approx(pills[1]['x'] + pills[1]['w'] / 2, abs=0.5)
    assert order[1]['y'] > pills[1]['y'] + pills[1]['h']
    # the type is 85% of the map's label size
    assert {t['size'] for t in tags(now)} == {70 * 0.85}
    assert not errors


@pytest.mark.parametrize('zoom', [0.1, 0.37, 1, 2.5])
def test_it_is_laid_out_the_same_at_any_zoom(page, zoom):
    pg, errors = page
    build(pg, seen_wall())
    at = drawn(pg, zoom)
    assert faults(at) == []
    for a, b in zip(rects(at), rects(drawn(pg, 0.5))):
        assert a[:3] == b[:3] and all(abs(p - q) < 1 for p, q in zip(a[3:], b[3:])), (a, b)
    assert not errors


# -- other walls that covered their tags --------------------------------------

def narrow(step, cw=100, ch=200, **o):
    """Cabinets half as wide as they are tall, a circuit on each column or
    row, every length typed."""
    runs = {'down': [column(c, 5) for c in range(8)], 'up': [column(c, 5, up=True) for c in range(8)],
            'right': [across(r, 8) for r in range(5)], 'left': [across(r, 8, left=True) for r in range(5)]}[step]
    return {'name': 'NARROW', 'cols': 8, 'rows': 5, 'cw': cw, 'ch': ch, 'size': 30, 'paths': runs,
            'cables': {n + 1: [25, 10, 100][n % 3] for n in range(len(runs))}, **o}


CASES = {
    'one column between two 2fers': seen_wall(merge=[[1, 2], [4, 5]], cables={1: 25, 3: 100, 4: 25}, size=80),
    'one column at each end': seen_wall(merge=[[2, 3], [4, 5]], cables={1: 25, 2: 25, 4: 50}),
    'single columns, every one with a cable': seen_wall(merge=[], cables={n: 25 for n in range(1, 6)}),
    'a 3fer and two single columns': seen_wall(merge=[[1, 2, 3]], cables={1: 25, 4: 25, 5: 100}),
    '3fers of narrow columns': {'name': 'THREE', 'cols': 9, 'rows': 5, 'cw': 100, 'size': 50,
                                'paths': [column(c, 5) for c in range(9)], 'merge': [[1, 2, 3], [4, 5, 6], [7, 8, 9]],
                                'cables': {1: 25, 4: 100, 7: 25}},
    'long lengths': seen_wall(cables={1: 1000, 3: 1250, 5: 1000}),
    'run up from the foot': seen_wall(paths=[column(c, 6, up=True) for c in range(5)]),
    'narrow cabinets, down': narrow('down'),
    'narrow cabinets, up': narrow('up'),
    'narrow cabinets, right': narrow('right'),
    'narrow cabinets, left': narrow('left'),
    'low cabinets, right': narrow('right', cw=200, ch=90, size=30),
    'low cabinets, left': narrow('left', cw=200, ch=90, size=30),
    'turned a quarter': seen_wall(turn=90, x=1000, y=1000),
    'turned halfway': seen_wall(turn=180, x=1000, y=1000),
}


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', list(CASES))
def test_no_tag_covers_anything(page, case, back):
    """Nothing over anything, every tag still on the map, a screen's cables
    all on as many lines, and no tag broken anywhere but between its length
    and its connector."""
    pg, errors = page
    build(pg, CASES[case], back=back)
    was, now = drawn(pg, plain=True), drawn(pg)
    assert faults(now) == [], (faults(was), [(t['text'], t['lines']) for t in tags(now)])
    assert sorted((b['kind'], b['text']) for b in now) == sorted((b['kind'], b['text']) for b in was)
    for t in tags(now):
        if len(t['lines']) > 1:
            assert t['lines'] == t['text'].split(' '), t
    assert len({len(t['lines']) for t in tags(now)}) == 1, [(t['text'], t['lines']) for t in tags(now)]
    assert not off_disc(now), 'every 2fer pill next to its disc'
    if not faults(was) and not off_disc(was):
        assert rects(now) == rects(was)
    assert not errors


@pytest.mark.parametrize('up', [False, True], ids=['down', 'up'])
def test_one_line_where_two_are_too_tall(page, up):
    """Small lettering on a top row (or a foot row, run up): over the discs
    there is room for a cable on one line and not for two. The whole
    screen's go on one, on the ruled side, rather than all leave it. A cable
    on cabinets with the room for two is on two there."""
    pg, errors = page
    paths = [column(c, 6, up=up) for c in range(5)]
    for ch, lines in ((200, 1), (260, 2)):
        build(pg, seen_wall(size=30, ch=ch, merge=[], paths=paths, cables={n: 25 for n in range(1, 6)}))
        now = drawn(pg)
        discs = [b for b in now if b['kind'] == 'disc']
        assert [len(t['lines']) for t in tags(now)] == [lines] * 5, (ch, tags(now))
        if up:
            assert all(t['y'] > max(d['y'] + d['h'] for d in discs) for t in tags(now))
        else:
            assert all(t['y'] + t['h'] < min(d['y'] for d in discs) for t in tags(now))
        assert faults(now) == []
    assert not errors


def test_the_splitter_pills_keep_their_row(page):
    """Every 2fer pill stands next to its disc, in one row, and no head has
    left the others' side."""
    pg, errors = page
    build(pg, CASES['one column between two 2fers'])
    now = drawn(pg)
    assert any(len(t['lines']) > 1 for t in tags(now))
    assert len({round(p['y']) for p in tags(now, 'gang')}) == 1
    discs = [b for b in now if b['kind'] == 'disc']
    foot = max(d['y'] + d['h'] for d in discs)
    assert all(t['y'] > foot for t in tags(now) + tags(now, 'gang'))
    assert not errors


def test_an_over_pill_wraps_at_its_dot(page):
    """"2fer · OVER" is as wide as a cable tag: between two of them in narrow
    column pairs it goes on two lines, "2fer" over "OVER"."""
    pg, errors = page
    build(pg, seen_wall(cols=6, cw=100, size=60, paths=[column(c, 6) for c in range(6)], merge=[[1, 2], [3, 4], [5, 6]],
                        cables={}, off={'panelWatts': 400}))
    was, now = drawn(pg, plain=True), drawn(pg)
    assert {b['text'] for b in tags(was, 'gang')} == {'2fer · OVER'}
    assert faults(was) and faults(now) == [], (faults(was), faults(now))
    assert any(b['lines'] == ['2fer', 'OVER'] for b in tags(now, 'gang')), now
    assert all(b['lines'] in (['2fer', 'OVER'], ['2fer · OVER']) for b in tags(now, 'gang'))
    assert not errors


def test_a_stock_split_breaks_before_its_connector(page):
    """A length pulled as two stock pieces stays whole: "100'+25'" over
    "TRUE1", on a map that has the room and on one that has not."""
    pg, errors = page
    for merge in ([], [[1, 2], [3, 4]]):
        build(pg, seen_wall(cables={1: 125, 3: 125, 5: 125}, merge=merge), stock=[25, 100])
        now = drawn(pg)
        assert faults(now) == []
        assert [t['lines'] for t in tags(now)] == [["100'+25'", 'TRUE1']] * 3, now
    assert not errors


# -- a grouped wall ------------------------------------------------------------

def pair(**o):
    """Two members of three columns; circuit 3 is a 2fer over the seam, so it
    is drawn after both members, between its neighbors' tags."""
    a = {'name': 'A', 'cols': 3, 'rows': 6, 'group': 'g', 'paths': [column(0, 6), column(1, 6),
         [[r, 2] for r in range(6)], [[r, 0, 2] for r in range(6)]], 'merge': [[3, 4]],
         'cables': {1: 25, 2: 25, 3: 25}, **o}
    b = {'name': 'B', 'cols': 3, 'rows': 6, 'x': 600, 'group': 'g',
         'paths': [column(1, 6), column(2, 6)], 'cables': {1: 25, 2: 100}, **o}
    return a, b


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_a_groups_passes_are_laid_out_together(page, back):
    """A circuit over the seam is drawn in a pass of its own. Its tags and
    the members' keep clear of each other whichever was drawn first."""
    pg, errors = page
    build(pg, *pair(), back=back)
    assert pg.evaluate("() => { const r = window.canvasRenderer; r.render(); return !!r._groupTagPlan; }"), 'no run over the seam'
    was, now = drawn(pg, plain=True), drawn(pg)
    assert faults(was), 'the passes meet on this wall'
    assert faults(now) == [], (faults(was), faults(now))
    assert sorted((b['kind'], b['text']) for b in now) == sorted((b['kind'], b['text']) for b in was)
    assert not errors


def test_a_group_with_room_is_left_alone(page):
    """The same group on cabinets wide enough for its tags draws as it did."""
    pg, errors = page
    build(pg, *pair(size=30))
    was, now = drawn(pg, plain=True), drawn(pg)
    assert faults(was) == [] and rects(now) == rects(was)
    assert not errors


def test_a_group_is_planned_once_and_again_after_an_edit(page):
    """Panning a grouped wall redraws from the layout it has; a length typed
    on it lays the tags out again, on the canvas as in a file."""
    pg, errors = page
    build(pg, *pair())
    got = pg.evaluate("""async () => {
        const app = window.app, r = window.canvasRenderer;
        const real = { jobs: r._groupTagJobs, note: r._noteLabelBox };
        let plans = 0;
        const frame = () => new Promise(ok => requestAnimationFrame(ok));
        const live = () => {
            const out = [];
            r._noteLabelBox = (kind, text, x, y, w, h) => { out.push({ kind, text, x, y, w, h }); };
            try { r.render(); } finally { delete r._noteLabelBox; }
            return out.filter(b => b.kind === 'tag' || b.kind === 'gang');
        };
        r._groupTagJobs = function (...a) { plans += 1; return real.jobs.apply(this, a); };
        try {
            r.render();
            plans = 0;
            for (let i = 0; i < 5; i++) { r.panX += 10; r.render(); }
            const panned = plans, before = live();
            app.project.layers[1].powerCircuitCables = { 1: { ft: 1000 }, 2: { ft: 1000 } };
            r.render();
            for (let i = 0; i < 4; i++) await frame();
            const edited = plans, after = live();
            for (let i = 0; i < 4; i++) { r.render(); await frame(); }
            return { panned, edited, settled: plans, before, after };
        } finally { delete r._groupTagJobs; }
    }""")
    assert got['panned'] == 0 and got['edited'] == 1 and got['settled'] == 1, got
    assert faults(got['before']) == [] and faults(got['after']) == []
    assert sum(b['text'] == "1000' TRUE1" for b in got['after']) == 2
    key = lambda bs: sorted((b['text'], round(b['x']), round(b['y'])) for b in bs if b['kind'] in ('tag', 'gang'))  # noqa: E731
    assert key(got['after']) == key(drawn(pg))
    assert not errors


# -- walls with room -----------------------------------------------------------

ROOMY = {
    'pairs only': seen_wall(cols=4, paths=[column(c, 6) for c in range(4)], cables={1: 25, 3: 10}),
    'runs right': seen_wall(paths=[across(r, 5) for r in range(6)], merge=[[1, 2], [3, 4]], cables={1: 25, 3: 10, 5: 25}),
    'runs left': seen_wall(paths=[across(r, 5, left=True) for r in range(6)], merge=[], cables={1: 25, 3: 10, 5: 25}),
    'runs up': seen_wall(size=36, paths=[column(c, 6, up=True) for c in range(5)]),
    'small lettering': seen_wall(size=24),
    'no lengths': seen_wall(cables={}),
}


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', list(ROOMY))
def test_a_wall_with_room_draws_as_it_did(page, case, back):
    """Nothing covered, so nothing is laid out again: every cable on its two
    lines (one where the whole screen's are, between small discs and the
    edge), every 2fer pill on one."""
    pg, errors = page
    build(pg, ROOMY[case], back=back)
    was, now = drawn(pg, 1, plain=True), drawn(pg, 1)
    assert faults(was) == [] and rects(now) == rects(was)
    assert all(len(b['lines']) == 1 for b in tags(now, 'gang'))
    assert len({len(b['lines']) for b in tags(now)}) <= 1
    if 'size' not in ROOMY[case]:
        assert all(len(b['lines']) == 2 for b in tags(now))
    assert not errors


# -- what is drawn in the pill -------------------------------------------------

def test_both_lines_are_centered_in_the_pill(page):
    """The length over the connector, each centered, at the tag's own size
    and leading; on one line the text starts at the pill's edge as before."""
    pg, errors = page
    got = pg.evaluate("""() => {
        const r = window.canvasRenderer, ctx = r.ctx, texts = [], rects = [];
        const t = ctx.fillText, b = ctx.roundRect;
        ctx.fillText = function (s, x, y) { texts.push([s, x, y, ctx.textAlign]); return t.apply(ctx, arguments); };
        ctx.roundRect = function (x, y, w, h, c) { rects.push([x, y, w, h, c]); return b.apply(ctx, arguments); };
        try { r.drawCableTag("25' TRUE1", 100, 100, 40, undefined, { side: 'below' });
              r.drawCableTag("25' TRUE1", 100, 100, 40, undefined, { side: 'below', wrap: false }); }
        finally { ctx.fillText = t; ctx.roundRect = b; }
        return { texts, rects };
    }""")
    two, one = got['rects']
    size = 34
    assert [t[0] for t in got['texts']] == ["25'", 'TRUE1', "25' TRUE1"]
    for t in got['texts'][:2]:
        assert t[3] == 'center' and t[1] == pytest.approx(two[0] + two[2] / 2)
    assert got['texts'][1][2] - got['texts'][0][2] == pytest.approx(size)
    assert (two[3], one[3]) == (pytest.approx(2 * size + 4), pytest.approx(size + 4))
    assert two[4] == one[4] and two[2] < one[2]
    assert got['texts'][2][3] == 'left' and got['texts'][2][1] == pytest.approx(one[0] + size * 0.45)
    assert not errors


EXPORT_JS = """async (format) => {
    const app = window.app;
    let item = null;
    const names = ['downloadRenderedPNGs', 'downloadAsSvg'], keep = names.map(k => app[k]);
    names.forEach(k => { app[k] = async (...a) => { item = a[a.length - 1][0]; }; });
    const r = window.canvasRenderer, real = r._noteLabelBox, notes = [];
    r._noteLabelBox = function (kind, text, x, y, w, h, extra) {
        if (this.exportMode && (kind === 'tag' || kind === 'gang')) notes.push({ kind, text, x, y, w, h, lines: extra.pill.lines });
        return real.apply(this, arguments);
    };
    try { await app.performExport('Show', format, ['power'], ['c1']); }
    finally { delete r._noteLabelBox; names.forEach((k, i) => { app[k] = keep[i]; }); }
    return { notes, svg: item.svg || null };
}"""


@pytest.mark.parametrize('format', ['png', 'svg'])
def test_a_picture_file_draws_both_lines(page, format):
    """An export draws the canvas's own layout: nothing covered, every cable
    on two lines, each a text of its own in an SVG."""
    pg, errors = page
    build(pg, seen_wall())
    got = pg.evaluate(EXPORT_JS, format)
    assert [len(n['lines']) for n in got['notes'] if n['kind'] == 'tag'] == [2, 2, 2], got['notes']
    assert faults(got['notes']) == []
    if format == 'svg':
        texts = re.findall(r'<text ([^>]*)>([^<]*)</text>', got['svg'])
        for word, n in (("25'", 2), ("10'", 1), ('TRUE1', 3), ("25' TRUE1", 0)):
            at = [a for a, t in texts if t.replace('&apos;', "'").replace('&#39;', "'") == word]
            assert len(at) == n, (word, texts)
            assert all('text-anchor="middle"' in a for a in at), (word, at)
    assert not errors


BINDER_JS = """(mode) => {
    const app = window.app, r = window.canvasRenderer;
    const opts = { ...app.readBinderOptions(), mode, sides: { power: true, data: false }, wiring: true };
    const plan = app.planBinder(opts);
    const out = [];
    plan.forEach((p, i) => {
        if (!/power/i.test(p.title || '') && p.kind !== 'simple') return;
        const texts = [], pills = [], drawn = [];
        const own = { _bText: app._bText, _bwPill: app._bwPill };
        app._bText = function (book, t, x, y, o) { texts.push([String(t), x, (o && o.align) || 'left']); return own._bText.apply(this, arguments); };
        app._bwPill = function (ctx, x, y, w, h) { pills.push([x, y, w, h]); texts.push(['pill', x, w]); return own._bwPill.apply(this, arguments); };
        const note = r._noteLabelBox;
        r._noteLabelBox = function (kind, text, x, y, w, h, extra) {
            if ((kind === 'tag' || kind === 'gang') && !app._binderQuietPass) drawn.push({ kind, text, x, y, w, h, lines: extra.pill.lines, later: !!this.binderTagsLater });
            return note.apply(this, arguments);
        };
        try { app.renderBinderPage(opts, i); }
        finally { delete app._bText; delete app._bwPill; delete r._noteLabelBox; }
        if (drawn.length) out.push({ kind: p.kind, title: p.title, texts, pills, drawn });
    });
    return out;
}"""


@pytest.mark.parametrize('mode', ['simple', 'full'])
def test_the_binder_draws_both_lines(page, mode):
    """Every power sheet of the binder carries the cables on two lines,
    clear of everything. A wiring sheet paints the tags itself: both lines
    centered in the pill, a 2fer from the pill's edge."""
    pg, errors = page
    build(pg, seen_wall())
    pages = pg.evaluate(BINDER_JS, mode)
    assert pages
    wired = 0
    for p in pages:
        assert [len(n['lines']) for n in p['drawn'] if n['kind'] == 'tag'] == [2, 2, 2], p['title']
        assert faults(p['drawn']) == [], p['title']
        if not p['drawn'][0]['later']:
            continue
        wired += 1
        at = {}
        for i, pill in enumerate(p['texts']):
            if pill[0] != 'pill':
                continue
            one, two = p['texts'][i + 1], p['texts'][i + 2] if i + 2 < len(p['texts']) else None
            for t in ([one, two] if one[0] in ("25'", "10'") else [one]):
                at.setdefault(t[0], []).append((t, pill))
        assert len(at['TRUE1']) == 3 and len(at["10'"]) == 1 and len(at["25'"]) == 2, at
        for word in ('TRUE1', "10'", "25'"):
            for (_, x, align), (_, left, w) in at[word]:
                assert align == 'center' and x == pytest.approx(left + w / 2), (word, x, left, w)
        for (_, x, align), (_, left, w) in at['2fer']:
            assert align == 'left' and left < x < left + w * 0.2, (x, left, w)
    assert wired, [p['title'] for p in pages]
    assert not errors


# -- the breakout box tags -----------------------------------------------------

LENGTHS_JS = """(on) => {
    const app = window.app;
    app.project.layers.forEach(l => { l.showPowerCableTags = on; });
    for (const q of app.boxPowerPlacements()) for (const e of q.chain)
        app.setBoxPowerCable(e.box.id, { ft: on ? '25' : '' });
    window.canvasRenderer.render();
}"""

BOXES_JS = """(plain) => {
    const r = window.canvasRenderer;
    if (plain) r._boxPowerWraps = () => new Set();
    try { r.render(); } finally { delete r._boxPowerWraps; }
    const out = r._boxPowerPlan.items.map(i => ({ edge: i.edge, out: i.came.out, rows: i.came.rows, loose: i.came.loose,
        lines: i.pills.map(q => q.lines), rects: i.rects.map(q => [q.x, q.y, q.w, q.h].map(v => Math.round(v * 10) / 10)),
        texts: i.pills.map(q => q.text), size: i.size }));
    r.render();
    return out;
}"""


def reach(items):
    return sum(i['out'] for i in items)


BOX_CASES = {
    # two tags over a wall both fit on one line until their cables are on
    'a row further out': ([wall('A', 6, 4, 800, 900, size=40, ways=2)],
                          [[{'home': 'A', 'number': 1, 'tail': 5}, 1], [{'home': 'A', 'number': 1, 'tail': 6}, 1]]),
    'a chain that folds': ([wall('A', 5, 4, 800, 900, size=40, ways=2)],
                           [[{'home': 'A', 'number': 1, 'tail': 5}, 2]]),
}


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', list(BOX_CASES))
def test_a_box_tag_wraps_before_it_is_pushed_out(page, case, back):
    """With no length on them the tags stand in one row. A length on each
    would push one out; on two lines, broken at a " · " joint, they end up
    closer in, the pills' hit areas with them."""
    pg, errors = page
    screens, spots = BOX_CASES[case]
    lay(pg, screens, spots, back=[1] if back else [])
    pg.evaluate(LENGTHS_JS, False)
    bare = pg.evaluate(BOXES_JS, False)
    assert bare == pg.evaluate(BOXES_JS, True)
    pg.evaluate(LENGTHS_JS, True)
    was, now = pg.evaluate(BOXES_JS, True), pg.evaluate(BOXES_JS, False)
    assert reach(was) > reach(bare) + 40, 'the lengths push a tag out'
    assert reach(now) < reach(was) - 20, (reach(now), reach(was))
    wrapped = 0
    for i in now:
        for text, lines, r in zip(i['texts'], i['lines'], i['rects']):
            assert ' · '.join(lines) == text and len(lines) <= 2, (text, lines)
            wrapped += len(lines) > 1
            assert r[3] == pytest.approx(i['size'] * (2 + 1.2 * (len(lines) - 1)), abs=0.2)
    assert wrapped
    got = check(pg)         # nothing covered, and the hit areas are the pills
    assert len(got['tags']) == sum(len(i['texts']) for i in now)
    assert not errors


def test_box_tags_with_room_stay_on_one_line(page):
    """Lengths that push nothing out change nothing; nor does a second row
    the tags take without them."""
    pg, errors = page
    for cols, spots in ((16, [[{'home': 'A', 'number': 1, 'tail': 5}, 1], [{'home': 'A', 'number': 1, 'tail': 6}, 1]]),
                        (5, [[{'home': 'A', 'number': 1, 'tail': 5}, 2], [{'home': 'A', 'number': 1, 'tail': 6}, 2]])):
        lay(pg, [wall('A', cols, 4, 200, 1200, size=30, ways=2)], spots)
        for on in (False, True):
            pg.evaluate(LENGTHS_JS, on)
            now = pg.evaluate(BOXES_JS, False)
            assert now == pg.evaluate(BOXES_JS, True)
            assert all(len(x) == 1 for i in now for x in i['lines'])
            check(pg)
    assert not errors


def test_cable_tags_and_box_tags_keep_apart(page):
    """The seen wall with a box fed at both ends of its last circuit, cable
    tags on: wrapped cable tags on the wall, box tags round it, and none
    meets another."""
    pg, errors = page
    ids = pg.evaluate(SHOW_JS, {'screens': [wall('A', 5, 6, 800, 900, size=70, paths=[column(c, 6) for c in range(5)],
                                                  merge=[[1, 2], [3, 4]], number=1)], 'processors': 2})
    from test_box_power_tags import POWER_JS
    pg.evaluate(POWER_JS, [ids, [[{'screen': 'A', 'at': 'start', 'circuit': 5}, 2], [{'screen': 'A', 'at': 'end', 'circuit': 5}, 1]]])
    pg.evaluate("""() => { const l = window.app.project.layers[0];
        l.powerCircuitCables = { 1: { ft: 25 }, 3: { ft: 10 }, 5: { ft: 25 } }; l.showPowerNferTags = true; }""")
    pg.evaluate(LENGTHS_JS, True)
    now = drawn(pg)
    assert len(tags(now, 'box')) == 3 and len(tags(now)) == 3
    assert faults(now) == []
    check(pg)
    assert not errors

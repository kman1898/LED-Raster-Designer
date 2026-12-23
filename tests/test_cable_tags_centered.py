"""A cable tag is centered: its lines in the tag, the tag over its port.

The owner (2026-12-23): "we have non centered cable tags". Two things were
off:

  - a tag of more than one line ("SNAKE E" over "+10'") was written from
    its left edge. Every line of it is centered in the pill now, on every
    map and in the binder;
  - a tag over or under a port on a wall's first or last column slid back
    inside the wall, off its port. It is centered on the port wherever the
    part past the wall's edge lands on empty space: on one line, else on
    two ("we can wrap text"), and only where neither fits does it slide as
    before. Empty is clear of every other screen's cabinets, and inside
    the picture: the canvas on the maps, the sheet's own room beside the
    drawing in the binder, the screen itself in the PNG of one screen.
    Between two screens the room is shared, so their tags never meet.

A tag's text comes from the processor's cards and snakes; where it stands is
what is under test, so the probe hands the markers their texts.

Run locally (the venv python, through the repo's runner):
    scripts/run_tests.py --files tests/test_cable_tags_centered.py
"""

import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402

HAIR = 0.6

# Walls of 84 x 168 cabinets on a 3840 x 2160 canvas, a port and a circuit
# along each row, left to right (`only`: on that row alone). `hide`: [row,
# col] of blank cabinets.
BUILD_JS = replaces_show("""async ([walls, perspective]) => {
    const app = window.app;
    const layers = walls.map((w, i) => {
        const o = Object.assign({ columns: 6, rows: 3, x: 1000, y: 600, size: 27, rotation: 0, hide: [] }, w);
        const panels = [];
        for (let r = 0; r < o.rows; r++) for (let c = 0; c < o.columns; c++) {
            const hidden = o.hide.some(h => h[0] === r && h[1] === c);
            panels.push({ id: r * o.columns + c + 1, row: r, col: c, x: o.x + c * 84, y: o.y + r * 168, width: 84, height: 168,
                          hidden, blank: false, halfTile: 'none' });
        }
        const rows = Object.fromEntries(Array.from({ length: o.rows }, (_, r) => r)
            .filter(r => o.only === undefined || r === o.only).map((r, n) => [n + 1, panels.filter(p => p.row === r && !p.hidden).map(p => ({ row: r, col: p.col }))]));
        return { id: i + 1, name: o.name || 'WALL ' + (i + 1), type: 'screen', visible: true,
            columns: o.columns, rows: o.rows, offset_x: o.x, offset_y: o.y, cabinet_width: 84, cabinet_height: 168,
            panel_width_mm: 500, panel_height_mm: 1000, panel_weight: 20, weight_unit: 'kg', panelWatts: 100,
            powerVoltage: 208, powerAmperage: 20, powerBreakoutType: 'soca-powercon', processorType: 'brompton',
            bitDepth: 8, frameRate: 60, lowLatency: false, portMappingMode: 'organized', powerOrganized: true,
            powerMaximize: false, flowPattern: 'custom', customPortPaths: rows, powerFlowPattern: 'custom',
            powerCustomPaths: rows, powerCustomIndex: Object.keys(rows).length + 1,
            powerSplitters: { enabled: false, maxWays: 3, manual: { merge: [], split: [] } },
            powerSocaDistro: { 1: 'd1' }, powerSocaNames: { 1: 'S1' },
            powerCircuitCables: Object.fromEntries(Object.keys(rows).map(n => [n, { ft: 100 }])),
            showPowerCableTags: true, showDataCableTags: true, dataFlowLabelSize: o.size, powerLabelSize: o.size,
            rotation: o.rotation, group_id: null, panels };
    });
    const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const was = await j('GET', '/api/project');
    const canvas = Object.assign({}, (was.canvases || [])[0], { id: 'c1', name: 'Main', workspace_x: 0, workspace_y: 0,
        visible: true, raster_width: 3840, raster_height: 2160, show_raster_width: 3840, show_raster_height: 2160,
        data_flow_perspective: perspective || 'front', power_perspective: perspective || 'front' });
    layers.forEach(l => { l.canvas_id = 'c1'; });
    await j('PUT', '/api/project', { layers, groups: [], canvases: [canvas], active_canvas_id: 'c1', rack: [],
        distros: [{ id: 'd1', name: 'PD', ratingA: 200, system: '120/208', voltage: 208, phase: 3 }] });
    app.project = await j('GET', '/api/project');
    app.syncRasterFromProject();
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    return app.project.layers.map(l => l.id);
}""")

# What `how` draws, under the label probe: every box in the canvas's own
# pixels, each tag with the text calls it made and the size of the picture
# it was drawn on. 'map' is the tab, 'png' the PNG of the first screen,
# 'binder' the show's binder.
PROBE_JS = """async ([view, texts, how]) => {
    const r = window.canvasRenderer, app = window.app;
    const say = (layer, n) => { const t = texts[(n - 1) % texts.length]; return t ? { kind: 'snake', text: t } : null; };
    app.dataPortCableForScreen = say;
    app.dataPortBackupCableForScreen = say;
    app._circuitTailCache = null;
    const draw = r.drawCableTag, note = r._noteLabelBox, keep = app.saveBlobWithPicker;
    const mode = r.viewMode, was = [r.zoom, r.panX, r.panY];
    let words = null;
    r.drawCableTag = function () {
        const ctx = this.ctx, fill = ctx.fillText;
        const mine = words = [];
        ctx.fillText = function (t, x, y) {
            const m = ctx.getTransform(), w = ctx.measureText(t).width;
            const at = ctx.textAlign === 'center' ? x : x + w / 2;
            mine.push({ text: String(t), x: m.a * at + m.c * y + m.e, y: m.b * at + m.d * y + m.f });
            return fill.apply(ctx, arguments);
        };
        try { return draw.apply(this, arguments); } finally { delete ctx.fillText; words = null; }
    };
    r._noteLabelBox = function (kind) {
        const n = this.labelProbe ? this.labelProbe.length : 0;
        note.apply(this, arguments);
        if (this.labelProbe && this.labelProbe.length > n) {
            Object.assign(this.labelProbe[n], { words, page: [this.canvas.width, this.canvas.height] });
        }
    };
    let out;
    try {
        r.viewMode = view;
        r.zoom = 1; r.panX = 0; r.panY = 0;
        if (how === 'map') {
            r.startLabelProbe();
            r.render();
            out = [{ name: 'map', boxes: r.endLabelProbe() }];
        } else if (how === 'png') {
            app.saveBlobWithPicker = async () => ({ saved: true, cancelled: false });
            r.startLabelProbe();
            await app.exportScreenPng(app.project.layers[0]);
            // (the tab is drawn again after it: the file is the small one)
            out = [{ name: 'png', boxes: r.endLabelProbe().filter(b => b.page[0] !== r.canvas.width) }];
        } else {
            const opts = { sheet: 'tabloid', palette: 'colour', sides: { power: true, data: true }, scope: { kind: 'show' },
                           cover: false, pull: false, hardware: false, fiber: false, network: false, rigging: false,
                           wiring: true, titleBlock: true };
            out = [];
            app.planBinder(opts).forEach((p, i) => {
                r.startLabelProbe();
                app.renderBinderPage(opts, i);
                out.push({ name: p.number + ' ' + p.title, boxes: r.endLabelProbe() });
            });
        }
    } finally {
        r.labelProbe = null;
        delete r.drawCableTag; delete r._noteLabelBox;
        app.saveBlobWithPicker = keep;
        delete app.dataPortCableForScreen; delete app.dataPortBackupCableForScreen;
        r.viewMode = mode; [r.zoom, r.panX, r.panY] = was;
        r.render();
    }
    return out;
}"""

EXT = "SNAKE A +10'"


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950}, device_scale_factor=1)
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    context.close()
    assert errors == []


def _sheets(pg, walls, texts=(EXT, 'SNAKE B', 'SNAKE C'), view='data-flow', how='map', perspective='front'):
    pg.evaluate(BUILD_JS, [walls, perspective])
    pg.wait_for_timeout(200)
    return pg.evaluate(PROBE_JS, [view, list(texts), how])


def _tags(pg, walls, **kw):
    tags = [b for b in _sheets(pg, walls, **kw)[0]['boxes'] if b['kind'] == 'tag']
    assert tags, 'no tags drawn'
    return tags


def _off(t):
    """How far a tag stands off its port's center, sideways."""
    assert t['pill']['side'] in ('above', 'below'), t
    return t['x'] + t['w'] / 2 - t['pill']['anchor']['x']


def _over(a, b):
    return (min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x']) > HAIR
            and min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y']) > HAIR)


def _box(x, y, columns=6, rows=3):
    return {'x': x, 'y': y, 'w': columns * 84, 'h': rows * 168}


def _none_over(tags, *walls):
    for t in tags:
        for w in walls:
            assert not _over(t, w), (t['text'], t['x'], t['y'], w)


def _none_meet(tags):
    for i, a in enumerate(tags):
        for b in tags[i + 1:]:
            assert not _over(a, b), (a, b)


# -- the lines in the tag ----------------------------------------------------

@pytest.mark.parametrize('perspective', ['front', 'back'])
def test_every_line_is_centered_in_its_tag(page, perspective):
    tags = _tags(page, [{}], texts=[EXT, 'SNAKE B', 'SR PRIMARY SNAKE NUMBER TWO'], perspective=perspective)
    assert max(len(t['words']) for t in tags) == 3 and min(len(t['words']) for t in tags) == 1
    assert ["SNAKE A", "+10'"] in [[w['text'] for w in t['words']] for t in tags]
    for t in tags:
        for w in t['words']:
            assert w['x'] == pytest.approx(t['x'] + t['w'] / 2, abs=HAIR), t


# -- the tag over its port ---------------------------------------------------

@pytest.mark.parametrize('perspective', ['front', 'back'])
@pytest.mark.parametrize('view', ['data-flow', 'power'])
@pytest.mark.parametrize('rotation', [0, 180])
def test_with_empty_space_beside_a_tag_is_centered_on_its_port(page, view, perspective, rotation):
    """Rows of 84 pixel cabinets and tags half as wide again: the first and
    the last column's reach past the wall, and are drawn whole."""
    tags = _tags(page, [{'rotation': rotation}], view=view, perspective=perspective)
    # (a cable's two lines are too tall for the room over the top row)
    tags = [t for t in tags if t['pill']['side'] in ('above', 'below')]
    assert [round(_off(t), 1) for t in tags] == [0] * len(tags)
    left = 1000 if perspective == 'front' else 3840 - 1000 - 504
    past = [t for t in tags if t['x'] < left - 5 or t['x'] + t['w'] > left + 504 + 5]
    assert past, ('test premise broken: no tag reaches past the wall', tags)


def test_a_touching_screen_is_not_covered(page):
    """Screens side by side, no room between: a tag stays in its own."""
    walls = [_box(496, 600), _box(1000, 600), _box(1504, 600)]
    tags = _tags(page, [{'x': w['x']} for w in walls])
    assert len(tags) >= 9
    for t in tags:
        others = [w for w in walls if not w['x'] < t['pill']['anchor']['x'] < w['x'] + w['w']]
        assert len(others) == 2, t
        _none_over([t], *others)
    # the outer edges of the row have empty space beside them
    first = [t for t in tags if t['pill']['anchor']['x'] < 496 + 84]
    assert first and all(abs(_off(t)) < HAIR for t in first), first
    _none_meet(tags)


@pytest.mark.parametrize('gap', [10, 30, 42, 60, 84, 200])
def test_the_room_between_two_screens_is_shared(page, gap):
    a, b = _box(1000, 600), _box(1504 + gap, 600)
    tags = _tags(page, [{'x': a['x']}, {'x': b['x']}])
    _none_meet(tags)
    for t in tags:
        _none_over([t], b if t['pill']['anchor']['x'] < b['x'] else a)
    if gap >= 84:
        assert all(abs(_off(t)) < HAIR for t in tags), [(t['text'], _off(t)) for t in tags]


def test_between_two_stepped_edges_a_tag_has_the_blank_corner(page):
    """Boxes that touch, cabinets that do not: the second row of the first
    screen is one cabinet short, so there is room beside its last port."""
    tags = _tags(page, [{'hide': [[1, 5]]}, {'x': 1504, 'hide': [[1, 0]]}], texts=['SNAKE B'])
    row = [t for t in tags if abs(t['pill']['anchor']['y'] - 852) < 80]
    assert row and all(abs(_off(t)) < HAIR for t in row), row
    _none_meet(tags)


def test_a_screen_in_this_ones_blank_corner_is_not_covered(page):
    """The top row starts two cabinets in, and another screen stands in the
    corner that leaves: a tag there keeps off it, in either draw order."""
    big = {'hide': [[0, 0], [0, 1]]}
    corner = {'x': 1000 - 84, 'y': 600 - 168, 'columns': 3, 'rows': 2}
    for walls in ([big, corner], [corner, big]):
        tags = _tags(page, walls, texts=['SNAKE A'])
        mine = [t for t in tags if 1168 < t['pill']['anchor']['x'] < 1252 and 600 < t['y'] < 768]
        assert mine, tags
        _none_over(mine, _box(corner['x'], corner['y'], 3, 2))


def test_a_tag_goes_on_two_lines_to_stay_over_its_port(page):
    """One cabinet between the walls: too little for "SNAKE I +25'" on one
    line at this size, enough on two (owner, 2026-12-15: "we can wrap
    text"). With nothing beside the wall the same tag keeps its one line."""
    size = 32
    text = "SNAKE I +25'"
    alone = _tags(page, [{'size': size, 'only': 2}], texts=[text])
    assert {len(t['words']) for t in alone} == {1}, 'test premise broken: the tag wraps by its width'
    tags = _tags(page, [{'size': size, 'only': 2}, {'x': 1504 + 84, 'size': size, 'only': 2}], texts=[text])
    inner = [t for t in tags if 1420 < t['pill']['anchor']['x'] < 1504 or 1588 < t['pill']['anchor']['x'] < 1672]
    assert inner, tags
    for t in inner:
        assert [w['text'] for w in t['words']] == ['SNAKE I', "+25'"], t
        assert abs(_off(t)) < HAIR, t
        assert all(w['x'] == pytest.approx(t['x'] + t['w'] / 2, abs=HAIR) for w in t['words']), t
    _none_meet(tags)


# -- never cut ---------------------------------------------------------------

@pytest.mark.parametrize('view', ['data-flow', 'power'])
def test_the_canvas_edge_never_cuts_a_tag(page, view):
    """Walls at the canvas's left and right edge."""
    tags = _tags(page, [{'x': 0, 'size': 32}, {'x': 3840 - 504, 'size': 32}], view=view)
    for t in tags:
        assert t['x'] >= 0 and t['x'] + t['w'] <= 3840, t


@pytest.mark.parametrize('view', ['data-flow', 'power'])
def test_the_png_of_one_screen_never_cuts_a_tag(page, view):
    """The file is the screen's own size: nothing beside it to reach into."""
    (sheet,) = _sheets(page, [{'size': 32}], view=view, how='png')
    tags = [b for b in sheet['boxes'] if b['kind'] == 'tag']
    assert tags and tags[0]['page'] == [504, 504], tags
    for t in tags:
        assert t['x'] >= 0 and t['x'] + t['w'] <= 504 and t['y'] >= 0 and t['y'] + t['h'] <= 504, t


def test_the_binder_never_cuts_a_tag_and_centers_its_lines(page):
    """Its maps and its wiring sheets; on the Data map the end columns'
    tags stand over their ports, in the room beside the drawing."""
    sheets = _sheets(page, [{}, {'x': 1504}], how='binder')
    seen = 0
    for s in sheets:
        for t in [b for b in s['boxes'] if b['kind'] == 'tag']:
            seen += 1
            w, h = t['page']
            assert t['x'] >= 0 and t['x'] + t['w'] <= w and t['y'] >= 0 and t['y'] + t['h'] <= h, (s['name'], t)
            for word in t['words'] or []:
                if len(t['words']) > 1:
                    assert word['x'] == pytest.approx(t['x'] + t['w'] / 2, abs=1.5), (s['name'], t)
    assert seen, [s['name'] for s in sheets]
    data = [s for s in sheets if ' - Data - ' in s['name']]
    assert data, [s['name'] for s in sheets]
    for s in data:
        for t in [b for b in s['boxes'] if b['kind'] == 'tag']:
            if t['pill']['side'] in ('above', 'below'):
                d = min((b for b in s['boxes'] if b['kind'] == 'disc'),
                        key=lambda b: abs(b['x'] + b['w'] / 2 - t['x'] - t['w'] / 2) + abs(b['y'] - t['y']))
                assert abs(d['x'] + d['w'] / 2 - t['x'] - t['w'] / 2) < 2, (s['name'], t, d)

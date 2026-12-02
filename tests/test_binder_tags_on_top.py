"""A cable tag on a binder wiring sheet is never covered by a run (owner,
2026-12-02: "all the cable tags are covered").

The fault: a Data Wiring sheet whose ports all start on the wall's foot,
shoulder to shoulder, each with its length tag under its disc. No run in
the middle of the row had a clear way out of the wall - a side is a
neighbour's disc, the way up crosses one too - so each dropped down its own
column, through its own tag, and the line printed over the length ("2|5'").
The map's tags are pixels in its bitmap and every run is drawn after it, so
app-binder-wiring.js (_bwTagsOnTop) now paints each pill a run passes over
again, after the runs, from the paint the renderer noted with it: the run
goes behind the tag and comes out under it.

Held here:
  * ROW, 8 x 3 tall cabinets, one port per column climbing from the foot,
    a 100' tag under each disc: the two end ports leave by their sides and
    the six between them drop through their own tags (the case itself), and
    every tag a run passes over is painted again after every run line over
    it, its pill and its length - on the colour and the printer palette, on
    the Data Wiring sheet and on the Simple sheet, which draw with the same
    code;
  * every Data and Power Wiring sheet, full and simple, of a seeded show
    with circuits and ports: no run line over a tag or a 2fer pill is drawn
    after that pill.

Run locally:
    python -m pytest tests/test_binder_tags_on_top.py --browser chromium
"""
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402
from test_binder import _SHOW_JSON  # noqa: E402
from test_binder_wiring import _labels, _own_disc  # noqa: E402
from test_binder_sheet_bounds import WALLS_JS, _opts  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.route('**/api/native-dialog**', lambda route: route.fulfill(
        status=200, content_type='application/json', body='{"cancelled": true}'))
    yield pg, errors
    context.close()


# ROW: 8 columns x 3 rows of tall cabinets, port n climbing column n from
# the foot, every card port on a 100' etherCON with the tags shown - the
# discs shoulder to shoulder along the foot, a "100'" under each, a little
# wider than the room either side of the disc's middle, and the card under
# the wall.
ROW_SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    await j('PUT', '/api/project', proj);
    const cols = 8, rows = 3;
    await j('POST', '/api/layer/add', {name: 'ROW', columns: cols, rows: rows,
        cabinet_width: 128, cabinet_height: 256});
    const added = (await j('GET', '/api/project')).layers[0];
    const paths = {};
    for (let c = 0; c < cols; c++) {
        paths[c + 1] = [];
        for (let r = rows - 1; r >= 0; r--) paths[c + 1].push({row: r, col: c});
    }
    await j('PUT', `/api/layer/${added.id}`, {flowPattern: 'custom', processorType: 'novastar-armor',
        customPortPaths: paths, customPortIndex: cols, customPortOverrides: [],
        showDataCableTags: true});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    const pc = {};
    for (let n = 1; n <= 16; n++) pc[String(n)] = {ft: 100, connector: 'ethercon'};
    const put = await j('PUT', `/api/processors/${pid}/cards/${cardId}`, {portCables: pc});
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('tags_on_top_seed');
    const l = app.project.layers[0];
    app.selectLayer(l);
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(l.id), cardId});
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    window.canvasRenderer.render();
    return { error: put.error || null };
}""")


# Every wiring sheet of the set, painted with the renderer's label registry
# running: its halves as the sheet logged them, each with the map's own
# label boxes, and the sheet's display list in the order it was drawn.
SHEETS_JS = """([opts]) => {
    const app = window.app, r = window.canvasRenderer;
    const plan = app.planBinder(opts);
    const out = [];
    plan.forEach((p, idx) => {
        if (p.kind !== 'wiring') return;
        const marks = [];
        const render = r.render;
        r.startLabelProbe();
        r.render = function (...a) {
            if (r.labelProbe) marks.push(r.labelProbe.length);
            return render.apply(this, a);
        };
        let res = null, boxes = [];
        try { res = app.renderBinderPage(opts, idx); }
        finally { r.render = render; boxes = r.endLabelProbe() || []; }
        const halves = (res.wiring && res.wiring.halves) || [];
        out.push({ title: p.title, number: p.number,
            halves: halves.map((h, k) => ({ ...h,
                labels: boxes.slice(marks[k] == null ? 0 : marks[k],
                                    marks[k + 1] == null ? boxes.length : marks[k + 1]) })),
            ops: res.record.ops.map((o, i) => o.op === 'line'
                ? { i, op: 'line', points: o.points, width: o.width, stroke: o.stroke }
                : o.op === 'rect' ? { i, op: 'rect', x: o.x, y: o.y, w: o.w, h: o.h, fill: o.fill || null }
                : o.op === 'text' ? { i, op: 'text', text: o.text, x: o.x, y: o.y }
                : { i, op: o.op }) });
    });
    return out;
}"""


HAIR = 0.5


def _segments_over(o, k):
    """Whether any segment of line op `o`, at its stroke's width, lies on
    box `k` by more than a hair."""
    pad = (o['width'] or 0) / 2
    pts = o['points']
    for a, b in zip(pts, pts[1:]):
        box = {'x': min(a[0], b[0]) - pad, 'y': min(a[1], b[1]) - pad,
               'w': abs(a[0] - b[0]) + 2 * pad, 'h': abs(a[1] - b[1]) + 2 * pad}
        if (min(box['x'] + box['w'], k['x'] + k['w']) - max(box['x'], k['x']) > HAIR
                and min(box['y'] + box['h'], k['y'] + k['h']) - max(box['y'], k['y']) > HAIR):
            return True
    return False


def _run_ops(sheet, half):
    """The display list's lines that are the half's runs (each run is two:
    its white casing, then the run) - matched point for point."""
    def same(o, r):
        p, q = o['points'], r['points']
        return len(p) == len(q) and all(abs(a[0] - b[0]) < 0.05 and abs(a[1] - b[1]) < 0.05
                                        for a, b in zip(p, q))
    return [o for o in sheet['ops'] if o['op'] == 'line' and any(same(o, r) for r in half['runs'])]


def _check_tags_on_top(sheet):
    """Every tag or 2fer pill the map drew that a run line lies on is painted
    again AFTER the last such line - its pill's fill over its middle and its
    length - and no line of the sheet is drawn over it after that. Returns
    the pills the runs passed behind."""
    behind = []
    for h in sheet['halves']:
        lab = _labels(h)
        for d in h['discs']:
            assert [k for k in lab if _own_disc(k, d)], (
                'the sheet says there is a disc the map never drew', sheet['title'], d)
        pills = [k for k in lab if k['kind'] in ('tag', 'gang')]
        runs = _run_ops(sheet, h)
        assert len(runs) == 2 * len(h['runs']), (sheet['title'], len(runs), len(h['runs']))
        laid = h.get('tagsOnTop') or []
        spans = [(t['op0'], t['op1']) for t in laid]
        for k in pills:
            under = [o for o in runs if _segments_over(o, k)]
            if not under:
                continue
            behind.append(k)
            mine = [t for t in laid if abs(t['x'] - k['x']) < 0.05 and abs(t['y'] - k['y']) < 0.05
                    and abs(t['w'] - k['w']) < 0.05 and abs(t['h'] - k['h']) < 0.05]
            assert len(mine) == 1, ('a run passes over the %s "%s" and it is not laid over the run'
                                    % (k['kind'], k['text']), sheet['title'], k, laid)
            t = mine[0]
            last = max(o['i'] for o in under)
            assert t['op0'] > last, ('the %s "%s" is laid before a run over it' % (k['kind'], k['text']),
                                     sheet['title'], t, last)
            own = [o for o in sheet['ops'] if t['op0'] <= o['i'] < t['op1']]
            cx, cy = k['x'] + k['w'] / 2, k['y'] + k['h'] / 2
            assert [o for o in own if o['op'] == 'rect' and o['x'] - HAIR <= cx <= o['x'] + o['w'] + HAIR
                    and o['y'] - HAIR <= cy <= o['y'] + o['h'] + HAIR], (
                'the pill is filled over its middle', sheet['title'], k, own)
            words = ''.join(o['text'] for o in own if o['op'] == 'text').replace(' ', '')
            assert words == k['text'].replace(' ', ''), ('the length reads', sheet['title'], k['text'], own)
            # nothing drawn over it afterwards but the pills laid with it
            later = [o for o in sheet['ops'] if o['op'] == 'line' and o['i'] >= t['op1']
                     and not any(a <= o['i'] < b for a, b in spans) and _segments_over(o, k)]
            assert not later, ('a line drawn over the %s "%s" after it' % (k['kind'], k['text']),
                               sheet['title'], later[:3])
    return behind


def _sheets(pg, opts):
    return pg.evaluate(SHEETS_JS, [opts])


@pytest.mark.parametrize('palette', ['colour', 'printer'])
def test_a_row_of_ports_on_the_foot_reads_every_length(page, palette):
    pg, errors = page
    seeded = pg.evaluate(ROW_SEED_JS)
    assert seeded['error'] is None, seeded
    pg.wait_for_timeout(300)
    fill = '#ffffff' if palette == 'printer' else '#10202c'
    for mode in ('full', 'simple'):
        opts = {**json.loads(_SHOW_JSON), 'palette': palette, 'mode': mode,
                'sides': {'power': False, 'data': True}, 'wiring': True}
        sheets = _sheets(pg, opts)
        assert len(sheets) == 1, (mode, [s['title'] for s in sheets])
        sheet = sheets[0]
        (h,) = sheet['halves']
        tags = [k for k in _labels(h) if k['kind'] == 'tag']
        assert len(tags) == 8 and {k['text'] for k in tags} == {"100'"}, (mode, [k['text'] for k in tags])
        assert len(h['runs']) == 8, (mode, h['runs'])
        behind = _check_tags_on_top(sheet)
        # the case itself: the discs between the two ends are boxed in and
        # their runs go down through their own tags - now on top of them
        assert len(behind) >= 4, (mode, 'the runs no longer pass the tags: the case is gone', behind)
        laid = h['tagsOnTop']
        own = [o for o in sheet['ops'] if o['op'] == 'rect'
               and any(t['op0'] <= o['i'] < t['op1'] for t in laid)]
        assert own and all(o['fill'] == fill for o in own), (mode, palette, {o['fill'] for o in own})
    assert errors == [], errors


def test_no_run_is_drawn_over_a_tag_on_any_wiring_sheet(page):
    pg, errors = page
    out = pg.evaluate(WALLS_JS)
    assert out['layers'] == 4 and all(out['circuits']) and all(out['ports']), out
    seen = 0
    for mode in ('full', 'simple'):
        sheets = _sheets(pg, _opts(mode=mode, sheet='tabloid'))
        assert sheets, mode
        for s in sheets:
            _check_tags_on_top(s)
            seen += 1
    assert seen >= 8, seen
    assert errors == [], errors

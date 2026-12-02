"""A cable tag on a binder wiring sheet is never covered by a run (owner,
2026-12-02: "all the cable tags are covered"; "we can always have the tags
drawn after the wires?").

The fault: a Data Wiring sheet whose ports all start on the wall's foot,
shoulder to shoulder, each with its length tag under its disc. No run in
the middle of the row had a clear way out of the wall - a side is a
neighbour's disc, the way up crosses one too - so each dropped down its own
column, through its own tag, and the line printed over the length ("2|5'").
The map's tags were pixels in its bitmap and every run is drawn after it.
Now the map notes its cable tags and 2fer pills and does not paint them,
and the sheet paints EVERY one itself, once, after all its runs
(app-binder-wiring.js _bwTagsOnTop): a run goes behind every tag, whether
it reaches one or not. A pill standing past the map's bitmap is cut to it,
as the bitmap cut it. And a tag hung under its disc whose run leaves by
the disc's foot moves over the disc (one over it whose run leaves by its
head, under it) - "in fact the cable tags should be on the opposite side
of the label in those cases anyways" - unless that side is taken, when it
stays and is still painted over the run (_bwTagSides).

Held here:
  * ROW, 8 x 3 tall cabinets, one port per column climbing from the foot,
    a 100' tag under each disc: the two end ports leave by their sides and
    keep their tags; the six between them drop down their own columns, so
    their tags move over their discs and no run crosses a tag; each tag
    is on the sheet once; every tag is painted after the last run line, its
    pill and its length, nothing drawn over it after - on the colour and
    the printer palette, on the Data Wiring sheet and on the Simple sheet,
    which draw with the same code;
  * the same row with the far side taken (the screen's name standing over
    the discs): every tag stays under its disc and is painted over its run;
  * the map's bitmap carries no copy of a tag under the one the sheet
    paints;
  * a pill past the map's edge is cut to it: on the sheet's canvas, in the
    display list (its ops carry the map's rectangle as `clip`) and through
    the PDF export, which honours it;
  * every Data and Power Wiring sheet, full and simple, of the binder
    suite's seeded show with every tag switch on (its TRUE1 jumper tags and
    its 2fer pill): the same, for every cable tag and 2fer pill.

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
from test_binder import SEED_JS, _SHOW_JSON  # noqa: E402
from test_binder_wiring import _labels, _own_disc  # noqa: E402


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
    """Every cable tag and 2fer pill on the map is painted after the LAST
    run line on the sheet, whether a run reaches it or not - its pill's
    fill over its middle and its length - and no line of the sheet is drawn
    over it after that. A tag is found by where the map put it and read
    where the sheet painted it (moved to the far side of its disc or not).
    Returns the pills, where painted, that a run passes behind."""
    behind = []
    for h in sheet['halves']:
        lab = _labels(h)
        for d in h['discs']:
            assert [k for k in lab if _own_disc(k, d)], (
                'the sheet says there is a disc the map never drew', sheet['title'], d)
        pills = [k for k in lab if k['kind'] in ('tag', 'gang')]
        runs = _run_ops(sheet, h)
        assert len(runs) == 2 * len(h['runs']), (sheet['title'], len(runs), len(h['runs']))
        last = max([o['i'] for o in runs], default=-1)
        laid = h.get('tagsOnTop') or []
        assert len(laid) == len(pills), ('every pill on the map is laid by the sheet',
                                         sheet['title'], len(laid), len(pills))
        spans = [(t['op0'], t['op1']) for t in laid]
        for m in pills:
            mine = [t for t in laid if abs(t['from']['x'] - m['x']) < 0.05 and abs(t['from']['y'] - m['y']) < 0.05
                    and abs(t['w'] - m['w']) < 0.05 and abs(t['h'] - m['h']) < 0.05]
            assert len(mine) == 1, ('the %s "%s" is not laid by the sheet' % (m['kind'], m['text']),
                                    sheet['title'], m, laid)
            t = mine[0]
            k = {**m, 'x': t['x'], 'y': t['y']}
            if [o for o in runs if _segments_over(o, k)]:
                behind.append(k)
            assert t['op0'] > last, ('the %s "%s" is laid before the last run' % (k['kind'], k['text']),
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
        # their runs drop through where their tags hung - so the tags moved
        # over their discs, and no run passes a tag
        sides = h['tagSides']
        assert len(sides['moved']) == 6 and not sides['stayed'], (mode, sides)
        assert all(m['from'] == 'below' and m['to'] == 'above' for m in sides['moved']), sides
        discs = {d['text']: d for d in h['discs']}
        for m in sides['moved']:
            d = discs[m['disc']]
            assert m['y'] + m['h'] < d['y'] - d['r'], ('over its disc', m, d)
        assert behind == [], (mode, 'a run passes a tag', behind)
        laid = h['tagsOnTop']
        assert sorted(t['moved'] for t in laid) == [False] * 2 + [True] * 6, laid
        # each tag on the sheet once: one "100'" written per tag, on the map
        a = h['map']['area']
        on_map = [o for o in sheet['ops'] if o['op'] == 'text' and o['text'] == "100'"
                  and a['x'] <= o['x'] <= a['x'] + a['w'] and a['y'] <= o['y'] <= a['y'] + a['h']]
        assert len(on_map) == 8, (mode, len(on_map))
        own = [o for o in sheet['ops'] if o['op'] == 'rect'
               and any(t['op0'] <= o['i'] < t['op1'] for t in laid)]
        assert own and all(o['fill'] == fill for o in own), (mode, palette, {o['fill'] for o in own})
    assert errors == [], errors


# The same sheet with the screen's name reported standing over the bottom
# row of discs (a box from the map's head down to just over the tags): the
# far side of every disc is taken.
BLOCKED_JS = """([opts]) => {
    const app = window.app, r = window.canvasRenderer;
    const had = Object.prototype.hasOwnProperty.call(app, '_bwPaintMap');
    const orig = app._bwPaintMap;
    app._bwPaintMap = function (...a) {
        const out = orig.apply(this, a);
        const tags = (out.labels || []).filter(k => k.kind === 'tag');
        if (out.image && tags.length) {
            const top = Math.min(...tags.map(k => k.y));
            out.names = (out.names || []).concat([{ x: out.image.x, y: out.image.y,
                                                    w: out.image.w, h: top - 2 - out.image.y }]);
        }
        return out;
    };
    const out = [];
    try {
        const plan = app.planBinder(opts);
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
                overlays: res.overlays ? res.overlays.msg : null,
                ops: res.record.ops.map((o, i) => o.op === 'line'
                    ? { i, op: 'line', points: o.points, width: o.width, stroke: o.stroke }
                    : o.op === 'rect' ? { i, op: 'rect', x: o.x, y: o.y, w: o.w, h: o.h, fill: o.fill || null }
                    : o.op === 'text' ? { i, op: 'text', text: o.text, x: o.x, y: o.y }
                    : { i, op: o.op }) });
        });
    } finally {
        if (had) app._bwPaintMap = orig; else delete app._bwPaintMap;
    }
    return out;
}"""


def test_a_tag_whose_far_side_is_taken_stays_and_is_drawn_over_its_run(page):
    pg, errors = page
    seeded = pg.evaluate(ROW_SEED_JS)
    assert seeded['error'] is None, seeded
    pg.wait_for_timeout(300)
    opts = {**json.loads(_SHOW_JSON), 'palette': 'colour', 'sides': {'power': False, 'data': True},
            'wiring': True}
    (sheet,) = pg.evaluate(BLOCKED_JS, [opts])
    (h,) = sheet['halves']
    sides = h['tagSides']
    assert not sides['moved'] and len(sides['stayed']) == 6, sides
    assert all(s['why'] == 'the screen name' for s in sides['stayed']), sides
    behind = _check_tags_on_top(sheet)
    assert len(behind) == 6, ('the six runs pass behind their tags', behind)
    assert 'cable tags kept over runs 6' in sheet['overlays'], sheet['overlays']
    assert errors == [], errors


# The map's bitmap under the sheet: each image op's bitmap laid where the
# op lays it (a split map's JPEG and its PNG overlay in their order), and
# the colour at each tag's middle read off that alone - no vector on top.
BITMAP_AT_JS = """async ([opts, points]) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const i = plan.findIndex(p => p.kind === 'wiring');
    const rec = app.renderBinderPage(opts, i).record;
    const imgs = rec.ops.filter(o => o.op === 'image');
    const c = document.createElement('canvas');
    c.width = Math.ceil(rec.width); c.height = Math.ceil(rec.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    for (const o of imgs) {
        const im = new Image();
        await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = rec.images[o.id]; });
        ctx.drawImage(im, o.x, o.y, o.w, o.h);
    }
    return points.map(([x, y]) => Array.from(ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)));
}"""


def test_the_map_carries_no_copy_of_a_tag_under_the_one_the_sheet_paints(page):
    """The map notes its tags and leaves them off its bitmap: the sheet's
    pill is the only one: no second copy blends into its anti-aliased edge,
    and nothing of one is left under a run."""
    pg, errors = page
    seeded = pg.evaluate(ROW_SEED_JS)
    assert seeded['error'] is None, seeded
    pg.wait_for_timeout(300)
    opts = {**json.loads(_SHOW_JSON), 'palette': 'colour', 'sides': {'power': False, 'data': True},
            'wiring': True}
    (sheet,) = _sheets(pg, opts)
    (h,) = sheet['halves']
    tags = [k for k in _labels(h) if k['kind'] == 'tag']
    assert len(tags) == 8, tags
    # a little in from each pill's left end, clear of its run (which the
    # bitmap does not hold either) and of its text
    pts = [(k['x'] + k['w'] * 0.15, k['y'] + k['h'] / 2) for k in tags]
    got = pg.evaluate(BITMAP_AT_JS, [opts, pts])
    fill = (0x10, 0x20, 0x2c)
    near = [c for c in got if all(abs(a - b) <= 12 for a, b in zip(c, fill))]
    assert not near, ('the map bitmap still holds a tag pill under the sheet one', got)
    assert errors == [], errors


# The sheet painted with the map's bitmap reported smaller than it is, so
# its foot cuts through the first tag's middle (a pill standing past the
# map's edge, the way a right-hung tag on the wall's last column stands past
# a wall that fills the sheet's width): the pills it cuts, their ops, how
# many pill-fill pixels the canvas shows over and under the cut, and the
# PDF export's answer to the page.
CUT_JS = """async ([opts]) => {
    const app = window.app;
    const had = Object.prototype.hasOwnProperty.call(app, '_bwPaintMap');
    const orig = app._bwPaintMap;
    let cut = null;
    app._bwPaintMap = function (...a) {
        const out = orig.apply(this, a);
        const t = (out.labels || []).find(k => k.kind === 'tag');
        if (out.image && t) {
            cut = t.y + t.h / 2;
            out.image = { ...out.image, h: cut - out.image.y };
        }
        return out;
    };
    let res = null;
    try {
        const plan = app.planBinder(opts);
        res = app.renderBinderPage(opts, plan.findIndex(p => p.kind === 'wiring'));
    } finally {
        if (had) app._bwPaintMap = orig; else delete app._bwPaintMap;
    }
    const c = res.canvas, ctx = c.getContext('2d');
    const S = c.width / res.record.width;
    const fill = [0x10, 0x20, 0x2c];
    const count = (x0, y0, x1, y1) => {
        const d = ctx.getImageData(Math.round(x0 * S), Math.round(y0 * S),
                                   Math.max(1, Math.round((x1 - x0) * S)),
                                   Math.max(1, Math.round((y1 - y0) * S))).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
            if (Math.abs(d[i] - fill[0]) <= 8 && Math.abs(d[i + 1] - fill[1]) <= 8
                    && Math.abs(d[i + 2] - fill[2]) <= 8) n++;
        }
        return n;
    };
    const laid = res.wiring.halves[0].tagsOnTop;
    const pills = laid.map(t => ({ ...t,
        over: count(t.x + t.w * 0.2, t.y + t.h * 0.05, t.x + t.w * 0.8, Math.min(cut, t.y + t.h) - 1),
        under: count(t.x + t.w * 0.2, cut + 1, t.x + t.w * 0.8, t.y + t.h * 0.95),
        ops: res.record.ops.slice(t.op0, t.op1).map(o => ({ op: o.op, clip: o.clip || null })) }));
    const resp = await fetch('/api/export/pdf-from-pages', { method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ project_name: 'tags', pages: [res.record] }) });
    return { cut, pills, status: resp.status };
}"""


def test_a_tag_past_the_maps_edge_is_cut_to_it(page):
    pg, errors = page
    seeded = pg.evaluate(ROW_SEED_JS)
    assert seeded['error'] is None, seeded
    pg.wait_for_timeout(300)
    opts = {**json.loads(_SHOW_JSON), 'palette': 'colour', 'sides': {'power': False, 'data': True},
            'wiring': True}
    out = pg.evaluate(CUT_JS, [opts])
    assert out['cut'] is not None, out
    pills = out['pills']
    assert len(pills) == 8, pills
    # the six whose runs drop through them moved over their discs, clear of
    # the cut; the two at the ends stay on the line the map's foot now cuts
    assert sorted((p['moved'], p['cut']) for p in pills) == [(False, True)] * 2 + [(True, False)] * 6, \
        [(p['text'], p['moved'], p['cut']) for p in pills]
    for p in pills:
        if not p['cut']:
            assert p['ops'] and not any(o['clip'] for o in p['ops']), p
            continue
        # every op of the pill carries the map's rectangle, its foot the cut
        assert p['ops'] and all(o['clip'] for o in p['ops']), p
        foot = {round(o['clip']['y'] + o['clip']['h'], 1) for o in p['ops']}
        assert all(abs(y - out['cut']) < 0.05 for y in foot), (foot, out['cut'])
        # on the canvas: the pill over the cut, nothing of it under
        assert p['over'] > 20, p
        assert p['under'] == 0, p
    # and the PDF export takes the cut ops
    assert out['status'] == 200, out['status']
    assert errors == [], errors


class _Recorder:
    """A stand-in for reportlab's canvas that writes down what is done to it."""

    def __init__(self):
        self.calls = []

    def beginPath(self):
        rec = self

        class _Path:
            def rect(self, *a):
                rec.calls.append(('path.rect',) + tuple(round(v, 2) for v in a))

            def moveTo(self, *a):
                pass

            def lineTo(self, *a):
                pass
        return _Path()

    def __getattr__(self, name):
        return lambda *a, **k: self.calls.append((name,))


def test_the_pdf_writer_cuts_an_op_to_its_clip():
    """A clipped op is drawn inside saveState / clipPath / restoreState, the
    clip turned into PDF points like any rect; an op without one is drawn
    as it always was, and a clip that is not a rectangle is refused."""
    from reportlab.lib.colors import HexColor
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfbase import pdfmetrics
    from routes_export import _pdf_page_replay
    c = _Recorder()
    box = {'x': 90, 'y': 90, 'w': 100, 'h': 20}
    page = {'page_size': [792, 612], 'width': 2200, 'height': 1700, 'ops': [
        {'op': 'rect', 'x': 10, 'y': 10, 'w': 50, 'h': 20, 'fill': '#10202c'},
        {'op': 'rect', 'x': 100, 'y': 100, 'w': 50, 'h': 20, 'fill': '#10202c', 'clip': box},
        {'op': 'text', 'text': "25'", 'x': 110, 'y': 110, 'size': 20, 'weight': 700,
         'baseline': 'middle', 'color': '#cfeaff', 'clip': box},
    ], 'images': {}}
    _pdf_page_replay(c, page, ImageReader, pdfmetrics, HexColor)
    names = [k[0] for k in c.calls]
    first = names.index('rect')
    assert 'saveState' not in names[:first + 1], names
    s = 792 / 2200
    want = ('path.rect', round(90 * s, 2), round(612 - (90 + 20) * s, 2), round(100 * s, 2), round(20 * s, 2))
    assert c.calls.count(want) == 2, c.calls
    tail = names[first + 1:]
    assert tail.count('saveState') == 2 and tail.count('restoreState') == 2, tail
    assert tail.count('clipPath') == 2, tail
    i = tail.index('saveState')
    assert tail[i:i + 4] == ['saveState', 'path.rect', 'clipPath', 'setFillColor'], tail
    bad = {**page, 'ops': [{'op': 'rect', 'x': 1, 'y': 1, 'w': 1, 'h': 1, 'fill': '#000000',
                            'clip': [1, 2, 3, 4]}]}
    with pytest.raises(ValueError):
        _pdf_page_replay(_Recorder(), bad, ImageReader, pdfmetrics, HexColor)


# Every screen's cable tags and 2fer pills shown, on power and on data.
TAGS_ON_JS = """async () => {
    const app = window.app;
    for (const l of app.project.layers.filter(x => (x.type || 'screen') === 'screen')) {
        Object.assign(l, { showPowerCableTags: true, showDataCableTags: true, showPowerNferTags: true });
        await fetch(`/api/layer/${l.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'},
                                           body: JSON.stringify(l)});
    }
    window.canvasRenderer.render();
}"""


def test_no_run_is_drawn_over_a_tag_on_any_wiring_sheet(page):
    """The binder suite's seeded show (CENTER, WALL-A, WALL-B), every tag
    switch on: its Power Wiring sheets carry TRUE1 jumper tags and a 2fer
    pill. On every wiring sheet, full and simple, each is painted after the
    last run and nothing is drawn over it."""
    pg, errors = page
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(500)
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(1200)
    pg.evaluate(TAGS_ON_JS)
    seen, tags = 0, 0
    for mode in ('full', 'simple'):
        sheets = _sheets(pg, {**json.loads(_SHOW_JSON), 'mode': mode, 'wiring': True})
        assert sheets, mode
        for s in sheets:
            _check_tags_on_top(s)
            seen += 1
            tags += sum(len(h.get('tagsOnTop') or []) for h in s['halves'])
    assert seen >= 6, seen
    assert tags >= 8, ('the power sheets carry their tags', tags)
    assert errors == [], errors

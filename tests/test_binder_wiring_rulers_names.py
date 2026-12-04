"""Binder wiring and map sheets: the rulers, the name plate, the stacked
multi bands and the simple sheet's drawing size (release QA, 2026-12-03).

  * RULERS. A simple wiring sheet's home runs travelled along its column
    ruler and struck "1", "5", "10", "22"; a data sheet's runs left their
    discs straight through the row numbers 4, 7, 10. Now the layout keeps
    a band clear beside the wall for the rulers - its boxes, lanes and
    rails stand past it, so a run only crosses it straight on its way out
    of the wall - and a number a run does cross stands on a white pad laid
    after the runs, so it reads whole.
  * NAME PLATE. On a Power Wiring sheet a run crossed the plate and a disc
    with its OVER badge sat on it ("SR - MAIN" read "· MAIN"). Owner,
    2026-12-03: "Just put it on top. Keep plates where they are in the
    app." The plate prints exactly where its tab has it, default spot or
    dragged, and is drawn over everything else on the wall: on a wiring
    sheet it is drawn apart from the map and laid after the runs and the
    tags. It is never moved, and no run is laid round it.
  * BANDS. A power map whose multi bands stack a row higher (two brackets
    meeting end to end) had the second pill's glyphs cut off the top of
    the map. The map is framed with the rows over the gutter's one.
  * SIZE. A tall narrow wall's simple wiring sheet printed its wall a third
    of the sheet wide with its left and right thirds empty, the tables
    under it taking the height. Where the drawing on the whole height
    leaves a strip beside it, the tables stand there and the wall is as
    big as the Full set's wiring sheet draws it.

Run locally:
    python -m pytest tests/test_binder_wiring_rulers_names.py --browser chromium
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import replaces_show  # noqa: E402
from test_binder_sheet_bounds import WALLS_JS, _opts, page  # noqa: E402,F401


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def walls(page):
    pg, errors = page
    out = pg.evaluate(WALLS_JS)
    assert out['layers'] == 4 and all(out['circuits']) and all(out['ports']), out
    pg.wait_for_timeout(300)
    return pg, errors


HAIR = 0.5
COL_RULER_H = 30 + 16          # app-binder.js COL_RULER_H at SZ.ruler 22


def _meets(a, b, pad=HAIR):
    return (min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x']) > pad
            and min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y']) > pad)


# Every simple wiring sheet: its wall, its runs, and its display list with
# each text op's ink box (measured in the type it is set in).
SIMPLE_JS = """(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const mc = document.createElement('canvas').getContext('2d');
    const out = [];
    plan.forEach((p, i) => {
        if (p.kind !== 'wiring') return;
        const r = app.renderBinderPage(opts, i);
        const h = r.wiring && r.wiring.halves && r.wiring.halves[0];
        if (!h) return;
        const ops = r.record.ops.map((o, k) => {
            if (o.op === 'text') {
                mc.font = app._bFont(o.size, o.weight);
                const w = mc.measureText(String(o.text)).width;
                const x = o.align === 'center' ? o.x - w / 2 : o.align === 'right' ? o.x - w : o.x;
                return { k, op: 'text', text: String(o.text), size: o.size, weight: o.weight,
                         x, y: o.y - 0.72 * o.size, w, h: 0.72 * o.size };
            }
            if (o.op === 'rect') return { k, op: 'rect', x: o.x, y: o.y, w: o.w, h: o.h, fill: o.fill || null };
            if (o.op === 'line') return { k, op: 'line', points: o.points, width: o.width };
            return { k, op: o.op };
        });
        out.push({ title: p.sheetTitle, layout: p.layout, wall: h.map, runs: h.runs, names: h.names || [],
                   discs: h.discs, blocks: h.blocks, simple: r.simple, ops, knockouts: r.rulerKnockouts });
    });
    return out;
}"""


def _segments(run):
    pts = run['points']
    pad = (run['width'] or 0) / 2
    for a, b in zip(pts, pts[1:]):
        yield a, b, {'x': min(a[0], b[0]) - pad, 'y': min(a[1], b[1]) - pad,
                     'w': abs(a[0] - b[0]) + 2 * pad, 'h': abs(a[1] - b[1]) + 2 * pad}


def _run_ops(sheet):
    """The display list's lines that are the sheet's runs, matched point
    for point (each run is two: its casing, then the run)."""
    def same(o, r):
        p, q = o['points'], r['points']
        return len(p) == len(q) and all(abs(a[0] - b[0]) < 0.05 and abs(a[1] - b[1]) < 0.05
                                        for a, b in zip(p, q))
    return [o for o in sheet['ops'] if o['op'] == 'line' and any(same(o, r) for r in sheet['runs'])]


@pytest.mark.parametrize('sheet', ['tabloid', 'letter'])
def test_no_run_travels_a_ruler_or_strikes_its_number(walls, sheet):
    pg, errors = walls
    out = pg.evaluate(SIMPLE_JS, _opts(mode='simple', sheet=sheet))
    assert len(out) >= 6, [s['title'] for s in out]
    crossed = 0
    for s in out:
        wall = s['wall']
        runs = _run_ops(s)
        assert len(runs) == 2 * len(s['runs']), (s['title'], len(runs), len(s['runs']))
        last_run = max(o['k'] for o in runs)
        # the ruler numbers: bold digits over the wall and left of it
        nums = [o for o in s['ops'] if o['op'] == 'text' and o['text'].isdigit() and o['weight'] == 700
                and abs(o['size'] - 22) < 0.01
                and ((o['y'] + o['h'] <= wall['y'] and wall['x'] - 30 <= o['x'] <= wall['x'] + wall['w'] + 30)
                     or (o['x'] + o['w'] <= wall['x'] and wall['y'] - 30 <= o['y'] <= wall['y'] + wall['h'] + 30))]
        assert nums, (s['title'], 'no ruler numbers')
        top = min(o['y'] for o in nums if o['y'] + o['h'] <= wall['y']) if any(
            o['y'] + o['h'] <= wall['y'] for o in nums) else wall['y']
        left = min((o['x'] for o in nums if o['x'] + o['w'] <= wall['x']), default=wall['x'])
        for r in s['runs']:
            for a, b, box in _segments(r):
                horiz, vert = abs(a[1] - b[1]) < 0.01, abs(a[0] - b[0]) < 0.01
                # never ALONG the column ruler: no stretch of a run across the
                # band over the wall's head
                if horiz and top - 2 < a[1] < wall['y'] - 2:
                    over = min(max(a[0], b[0]), wall['x'] + wall['w']) - max(min(a[0], b[0]), wall['x'])
                    assert over <= 2 * box['h'], (sheet, s['title'], 'a run along the column ruler', a, b, top)
                # ...nor down the row ruler beside its left edge
                if vert and left - 2 < a[0] < wall['x'] - 2:
                    over = min(max(a[1], b[1]), wall['y'] + wall['h']) - max(min(a[1], b[1]), wall['y'])
                    assert over <= 2 * box['w'], (sheet, s['title'], 'a run down the row ruler', a, b, left)
        # and a number a run crosses on its way out stands on a white pad,
        # laid after the last run and before the number
        for n in nums:
            hit = [box for r in s['runs'] for _a, _b, box in _segments(r) if _meets(box, n)]
            if not hit:
                continue
            crossed += 1
            pads = [o for o in s['ops'] if o['op'] == 'rect' and o['fill'] == '#ffffff'
                    and last_run < o['k'] < n['k']
                    and o['x'] <= n['x'] + HAIR and o['y'] <= n['y'] + HAIR
                    and o['x'] + o['w'] >= n['x'] + n['w'] - HAIR and o['y'] + o['h'] >= n['y'] + n['h'] - HAIR]
            assert pads, (sheet, s['title'], 'ruler number %s struck by a run' % n['text'], n)
    assert crossed, 'the set has no run crossing a ruler number: the pad is not being tested'
    assert errors == [], errors


# The screen's name plate on a sheet, against the map's own lettering, in
# the map bitmap's pixels (the plate's own canvas, on a wiring sheet, is the
# same size and frame): each painting render's discs, cable tags, 2fer pills,
# load badges and box tags with the order the renderer noted them in, and
# each time the plate was drawn - its box, where it was drawn (the map's
# bitmap or a canvas of its own), the order, and the transform it was drawn
# under. With the sheet's runs and display list, each op's box measured.
# `set`: fields put on the screen for the paint (a dragged name offset).
PLATE_JS = """([opts, title, name, set]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    const keep = Object.keys(set).map(k => [k, l[k]]);
    Object.assign(l, set);
    const marks = [], plates = [];
    let seq = 0;
    const own = ['render', 'renderLayerLabels', '_noteLabelBox'].map(k => [k, Object.getOwnPropertyDescriptor(r, k)]);
    const note = r._noteLabelBox, labels = r.renderLayerLabels;
    const kinds = ['disc', 'tag', 'gang', 'load', 'box'];
    r._noteLabelBox = function (kind, text, ...rest) {
        const n = this.labelProbe ? this.labelProbe.length : -1;
        const out = note.call(this, kind, text, ...rest);
        if (!app._binderQuietPass && this.labelProbe && this.labelProbe.length > n && kinds.includes(kind)) {
            const b = this.labelProbe[this.labelProbe.length - 1];
            marks.push({ kind, text: String(text), x: b.x, y: b.y, w: b.w, h: b.h, seq: ++seq });
        }
        return out;
    };
    r.renderLayerLabels = function (...a) {
        const ctx = this.ctx;
        if (app._binderQuietPass || !ctx || a[1] || a[0] !== l) return labels.apply(this, a);
        const fr = ctx.fillRect;
        let first = true;
        ctx.fillRect = function (x, y, w, h) {
            if (first) {
                first = false;
                const m = ctx.getTransform();
                const pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]
                    .map(([px, py]) => [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f]);
                const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
                plates.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs),
                              h: Math.max(...ys) - Math.min(...ys), seq: ++seq, raw: [x, y, w, h],
                              onMap: ctx.canvas === app._binderMapCanvas });
            }
            return fr.apply(this, arguments);
        };
        try { return labels.apply(this, a); } finally { delete ctx.fillRect; }
    };
    let res = null;
    try {
        const idx = app.planBinder(opts).findIndex(p => p.title === title);
        res = idx < 0 ? null : app.renderBinderPage(opts, idx);
    } finally {
        for (const [k, d] of own) { delete r[k]; if (d) Object.defineProperty(r, k, d); }
        keep.forEach(([k, v]) => { if (v === undefined) delete l[k]; else l[k] = v; });
    }
    if (!res) return { found: false };
    const h = res.wiring && res.wiring.halves && res.wiring.halves[0];
    const mc = document.createElement('canvas').getContext('2d');
    const ops = res.record.ops.map((o, k) => {
        if (o.op === 'text') {
            mc.font = app._bFont(o.size, o.weight);
            const w = mc.measureText(String(o.text)).width;
            const x = o.align === 'center' ? o.x - w / 2 : o.align === 'right' ? o.x - w : o.x;
            return { k, op: 'text', text: String(o.text), x, y: o.y - 0.72 * o.size, w, h: 0.72 * o.size };
        }
        if (o.op === 'line') return { k, op: 'line', points: o.points, width: o.width || 0 };
        return { k, op: o.op, x: o.x, y: o.y, w: o.w, h: o.h, stroke: o.stroke || null, width: o.width || 0 };
    });
    return { found: true, marks, plates, laid: res.plates, names: h ? (h.names || []) : null,
             runs: h ? h.runs : null, map: h ? h.map : res.map, ops, mapTexts: res.mapTexts };
}"""

# The plate as the app itself draws it on that tab (its canvas, not an
# export), front or back as the sheet is: its box in the screen's own
# drawing frame, the first fillRect of the screen's label pass.
APP_PLATE_JS = """([name, view, set, side]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    const keep = Object.keys(set).map(k => [k, l[k]]);
    Object.assign(l, set);
    const ownL = Object.getOwnPropertyDescriptor(r, 'renderLayerLabels');
    const labels = r.renderLayerLabels;
    const got = [];
    r.renderLayerLabels = function (...a) {
        const ctx = this.ctx;
        if (!ctx || a[1] || a[0] !== l) return labels.apply(this, a);
        const fr = ctx.fillRect;
        let first = true;
        ctx.fillRect = function (x, y, w, h) {
            if (first) { first = false; got.push([x, y, w, h]); }
            return fr.apply(this, arguments);
        };
        try { return labels.apply(this, a); } finally { delete ctx.fillRect; }
    };
    const was = r.viewMode;
    try {
        r.viewMode = view;
        app._bWithPerspective(side, () => r.render());
    } finally {
        r.viewMode = was;
        delete r.renderLayerLabels; if (ownL) Object.defineProperty(r, 'renderLayerLabels', ownL);
        keep.forEach(([k, v]) => { if (v === undefined) delete l[k]; else l[k] = v; });
        r.render();
    }
    return got;
}"""


def _as_the_app_draws_it(sheet_plate, app_plates):
    """The sheet's plate is the app's in the screen's own frame, to the
    pixel each snaps its edges to (a world unit, or one of the sheet's
    bitmap pixels where that is more)."""
    raw = sheet_plate['raw']
    tol = max(1.0, raw[2] / max(1e-6, sheet_plate['w'])) + 0.01
    return len(app_plates) == 1 and all(abs(a - b) <= tol for a, b in zip(raw, app_plates[0]))


# Where, in the screen's own units from its middle, a mark of the map
# stands: the first circuit's (or port's) label disc - its first cabinet's
# middle.
DISC_AT_JS = """([name, view]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    const b = r.getLayerBounds(l);
    const panels = view === 'power' ? app.screenCircuits(l)[0].panels : null;
    const p = panels ? panels[0] : l.panels.find(q => q.row === 0 && q.col === 0);
    return { dx: p.x + p.width / 2 - (b.x + b.width / 2), dy: p.y + p.height / 2 - (b.y + b.height / 2) };
}"""


def _px_meets(a, b, pad=1.0):
    return _meets(a, b, pad)


def _nothing_over(out):
    """On a wiring sheet: the plate is laid once, as the sheet's last image,
    and no op after it puts ink on it (the stage line and the rulers stand
    outside the wall). The ops drawn after it that touch it."""
    laid = out['laid']
    assert len(laid) == 1, laid
    p = laid[0]
    imgs = [o for o in out['ops'] if o['op'] == 'image'
            and abs(o['x'] - p['x']) < 0.05 and abs(o['y'] - p['y']) < 0.05 and abs(o['w'] - p['w']) < 0.05]
    assert len(imgs) == 1, (p, [o for o in out['ops'] if o['op'] == 'image'])
    k = imgs[0]['k']
    return [o for o in out['ops'][k + 1:] if any(_meets(b, p, HAIR) for b in _ink(o))]


def _ink(op):
    """The boxes an op of the display list puts ink in (page units): a
    line's segments and a stroked rect's edges, at their width; a fill,
    a text or an image, its box."""
    if op['op'] == 'line':
        pad = op['width'] / 2
        pts = op['points']
        return [{'x': min(a[0], b[0]) - pad, 'y': min(a[1], b[1]) - pad,
                 'w': abs(a[0] - b[0]) + 2 * pad, 'h': abs(a[1] - b[1]) + 2 * pad} for a, b in zip(pts, pts[1:])]
    if op.get('w') is None or op.get('x') is None:
        return []
    if op['op'] == 'rect' and op.get('stroke'):
        x, y, w, h, t = op['x'], op['y'], op['w'], op['h'], op['width'] / 2
        return [{'x': x - t, 'y': y - t, 'w': w + 2 * t, 'h': 2 * t}, {'x': x - t, 'y': y + h - t, 'w': w + 2 * t, 'h': 2 * t},
                {'x': x - t, 'y': y - t, 'w': 2 * t, 'h': h + 2 * t}, {'x': x + w - t, 'y': y - t, 'w': 2 * t, 'h': h + 2 * t}]
    return [op]


@pytest.mark.parametrize('view,title,mode', [
    ('power', 'UPSTAGE CENTER WIDE BACKDROP WALL - Power - Front View', 'full'),
    ('power', 'UPSTAGE CENTER WIDE BACKDROP WALL - Power - Rear View', 'rear'),
    ('data-flow', 'UPSTAGE CENTER WIDE BACKDROP WALL - Data - Front View', 'full'),
    ('power', 'UPSTAGE CENTER WIDE BACKDROP WALL - Power Wiring', 'full'),
    ('power', 'UPSTAGE CENTER WIDE BACKDROP WALL - Power Wiring', 'rear'),
    ('power', 'UPSTAGE CENTER WIDE BACKDROP WALL - Power Wiring', 'simple'),
    ('power', 'UPSTAGE CENTER WIDE BACKDROP WALL - Power - Front View', 'simple-map'),
])
def test_the_name_plate_prints_where_its_tab_has_it_on_top(walls, view, title, mode):
    """Owner, 2026-12-03: "Just put it on top. Keep plates where they are
    in the app." The plate in its own spot, and dragged onto the first
    circuit's (or port's) disc, prints right where the app draws it on
    that tab, on every Power, Data, wiring and simple sheet, front and
    rear: still over the disc - never moved off it - and drawn after the
    disc, the tags and the badges. On a wiring sheet it is drawn apart
    from the map and laid after the runs and the tags, nothing after it
    putting ink on it."""
    pg, errors = walls
    name = 'UPSTAGE CENTER WIDE BACKDROP WALL'
    opts = _opts(sheet='tabloid', mode='simple' if mode.startswith('simple') else 'full',
                 view='rear' if mode == 'rear' else 'front', wiring=mode != 'simple-map')
    at = pg.evaluate(DISC_AT_JS, [name, view])
    key = 'Power' if view == 'power' else 'DataFlow'
    on = {'showLabelName' + key: True, 'showPowerCableTags': True}
    side = 'back' if mode == 'rear' else 'front'
    home = {**on, 'screenNameOffsetX' + key: 0, 'screenNameOffsetY' + key: 0}
    dragged = {**on, 'screenNameOffsetX' + key: at['dx'], 'screenNameOffsetY' + key: at['dy']}
    base = pg.evaluate(PLATE_JS, [opts, title, name, home])
    out = pg.evaluate(PLATE_JS, [opts, title, name, dragged])
    assert base['found'] and out['found'], title
    assert len(base['plates']) == 1 and len(out['plates']) == 1, ('one plate a sheet', base['plates'], out['plates'])
    p = out['plates'][0]
    for got, set_ in ((base['plates'][0], home), (p, dragged)):
        app_plates = pg.evaluate(APP_PLATE_JS, [name, view, set_, side])
        assert _as_the_app_draws_it(got, app_plates), (mode, title, 'not where the app has it', got, app_plates)
    assert base['plates'][0]['raw'] != p['raw'], 'the drag did not move the plate: the test proves nothing'
    # it covers the disc it was dragged onto: nothing moved it off
    discs = [m for m in out['marks'] if m['kind'] == 'disc']
    assert [m for m in discs if _px_meets(p, m)], (mode, title, p, discs[:4])
    # and it is drawn over the map's lettering
    wiring = mode != 'simple-map' and 'Wiring' in title
    if wiring:
        assert not p['onMap'], 'a wiring sheet draws the plate apart from the map'
        assert _nothing_over(out) == [], (mode, _nothing_over(out)[:4])
    else:
        assert p['onMap']
        assert all(m['seq'] < p['seq'] for m in out['marks']), (mode, title, 'lettering drawn after the plate')
    assert any(name.split()[0] in t for t in out['mapTexts']), out['mapTexts'][:20]
    assert errors == [], errors


@pytest.mark.parametrize('mode', ['full', 'simple'])
def test_a_plate_on_a_run_prints_there_and_the_runs_stay(walls, mode):
    """The plate dragged onto a run's way across the wall (its middle on the
    middle of a run's first stretch inside the wall) prints right there,
    over the run: the runs are laid exactly as with the plate in its own
    spot - none goes round it - and the plate is laid after them, nothing
    drawn on it after."""
    pg, errors = walls
    name = 'STAGE LEFT VERTICAL IMAG TOWER'
    title = name + ' - Power Wiring'
    opts = _opts(sheet='tabloid', mode=mode)
    on = {'showLabelNamePower': True, 'showPowerCableTags': True}
    first = pg.evaluate(PLATE_JS, [opts, title, name, {**on, 'screenNameOffsetXPower': 0, 'screenNameOffsetYPower': 0}])
    wall = first['map']
    # the middle of the first stretch of a run inside the wall (its stub
    # from the disc to the wall's edge, or its way along a seam)
    seg = None
    for r in first['runs']:
        for a, b, _box in _segments(r):
            x0, x1 = max(min(a[0], b[0]), wall['x']), min(max(a[0], b[0]), wall['x'] + wall['w'])
            y0, y1 = max(min(a[1], b[1]), wall['y']), min(max(a[1], b[1]), wall['y'] + wall['h'])
            if x1 >= x0 and y1 >= y0 and (x1 - x0) + (y1 - y0) > 2:
                seg = ((x0 + x1) / 2, (y0 + y1) / 2)
                break
        if seg:
            break
    assert seg, ('no run inside the wall to drag the plate onto', first['runs'][:3])
    zoom = wall['zoom']
    ox = (seg[0] - (wall['x'] + wall['w'] / 2)) / zoom
    oy = (seg[1] - (wall['y'] + wall['h'] / 2)) / zoom
    put = {**on, 'screenNameOffsetXPower': ox, 'screenNameOffsetYPower': oy}
    out = pg.evaluate(PLATE_JS, [opts, title, name, put])
    app_plates = pg.evaluate(APP_PLATE_JS, [name, 'power', put, 'front'])
    assert _as_the_app_draws_it(out['plates'][0], app_plates), (mode, out['plates'], app_plates)
    # the runs as they were: not one point moved for the plate
    assert [r['points'] for r in out['runs']] == [r['points'] for r in first['runs']], mode
    # it stands on a run, and is laid over it
    laid = out['laid'][0]
    struck = [r['from'] for r in out['runs'] for _a, _b, box in _segments(r) if _meets(box, laid, 1.0)]
    assert struck, ('the plate is not on a run', laid)
    assert _nothing_over(out) == [], (mode, _nothing_over(out)[:4])
    assert errors == [], errors


# A power map's multi bands, in the bitmap's pixels, against the bitmap:
# every band pill the painting render noted, and the bitmap's size.
BANDS_JS = """([opts, title, name]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    const keep = l.showSocaBrackets;
    l.showSocaBrackets = true;
    const probe = r.startLabelProbe();
    let res = null, size = null;
    try {
        const idx = app.planBinder(opts).findIndex(p => p.title === title);
        res = app.renderBinderPage(opts, idx);
        const c = app._binderMapCanvas;
        size = { w: c.width, h: c.height };
    } finally {
        r.endLabelProbe();
        if (keep === undefined) delete l.showSocaBrackets; else l.showSocaBrackets = keep;
    }
    return { bands: probe.filter(b => b.kind === 'band').map(b => ({ text: b.text, x: b.x, y: b.y, w: b.w, h: b.h })),
             size, lift: r.socaBandLift({ ...l, showSocaBrackets: true }) };
}"""


@pytest.mark.parametrize('mode', ['full', 'simple-map'])
def test_a_stacked_multi_band_stays_on_the_map(walls, mode):
    pg, errors = walls
    name = 'UPSTAGE CENTER WIDE BACKDROP WALL'
    title = name + ' - Power - Front View'
    opts = _opts(sheet='tabloid', mode='simple' if mode == 'simple-map' else 'full', wiring=False)
    out = pg.evaluate(BANDS_JS, [opts, title, name])
    assert out['lift'] > 0, ('the wall\'s bands must stack for this test', out)
    assert len({round(b['y']) for b in out['bands']}) >= 2, out['bands']
    for b in out['bands']:
        assert b['y'] >= -0.5 and b['y'] + b['h'] <= out['size']['h'] + 0.5, (mode, b, out['size'])
    assert errors == [], errors


# A show of two walls on one multi each: RETURN, 6 x 11 tall cabinets
# (a tall, narrow wall like a side screen's return), and WIDE, 20 x 4.
TALL_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.pullSheetEdits;
    delete proj.services; delete proj.cableStock; delete proj.fiberCables; delete proj.binder;
    await j('PUT', '/api/project', proj);
    const power = {powerVoltage: 208, powerAmperage: 20, panelWatts: 150, powerOrganized: true,
                   processorType: 'novastar-armor', powerFlowPattern: 'tl-h', flowPattern: 'tl-h'};
    await j('POST', '/api/layer/add', {name: 'RETURN', columns: 6, rows: 11, cabinet_width: 120,
                                       cabinet_height: 240, offset_x: 0, ...power});
    await j('POST', '/api/layer/add', {name: 'WIDE', columns: 20, rows: 4, cabinet_width: 120,
                                       cabinet_height: 120, offset_x: 1000, ...power});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[st.processors.length - 1].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors.find(x => x.id === pid).slots.find(x => x.index === 0).card.id;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('tall_wall_seed');
    const d = app.addDistro({name: 'SR'});
    let n = 0;
    for (const l of app.project.layers) {
        const multis = Math.ceil(app.screenCircuits(l).length / 6);
        for (let m = 1; m <= multis; m++) {
            app.setSocaDistro(l, m, d.id); app.setSocaNumber(l, m, ++n); app.setSocaLength(l, m, '125');
        }
        l.showPowerCableTags = true;
    }
    await Promise.all([...(app._inflightLayerPuts || [])]);
    await app.refreshProcessors();
    for (const l of app.project.layers) {
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                                     {layerId: String(l.id), cardId});
    }
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.selectLayer(app.project.layers[0]);
    app.renderLayers();
    window.canvasRenderer.render();
    app.resetHistory('Tall Wall Seed');
    return app.project.layers.map(l => [l.name, app.screenCircuits(l).length]);
}""")

# The wall each sheet drew for a screen: the Full set's wiring sheet and the
# simple one, with where the simple sheet's tables stand.
SIZE_JS = """([opts, simple, title]) => {
    const app = window.app;
    const at = (o) => {
        const plan = app.planBinder(o);
        const i = plan.findIndex(p => p.title === title);
        const r = app.renderBinderPage(o, i);
        return { wall: r.wiring.halves[0].map, half: r.wiring.halves[0], simple: r.simple,
                 da: app._bGeo({ w: r.record.width, h: r.record.height }, o.titleBlock !== false).da };
    };
    return { full: at(opts), simple: at(simple) };
}"""


def test_a_tall_walls_simple_sheet_draws_it_as_big_as_the_full_set(page):
    """The 6 x 11 return's simple power wiring on tabloid: its tables
    beside the drawing, on paper clear of every box, run and disc and of
    the wall, inside the drawing area; its wall as big as the Full set's
    wiring sheet's (to a twentieth). The wide wall keeps its tables under
    its drawing."""
    pg, errors = page
    seeded = pg.evaluate(TALL_JS)
    assert [c for _n, c in seeded] and all(0 < c <= 6 for _n, c in seeded), seeded
    pg.wait_for_timeout(300)
    for sheet in ('tabloid', 'letter'):
        wide = pg.evaluate(SIZE_JS, [_opts(sheet=sheet), _opts(sheet=sheet, mode='simple'),
                                     'WIDE - Power Wiring'])
        w = wide['simple']
        assert w['simple']['beside'] is False, (sheet, w['simple'])
        assert all(t['y'] >= w['wall']['y'] + w['wall']['h'] for t in w['simple']['tables']), (sheet, w['simple'])
        tall = pg.evaluate(SIZE_JS, [_opts(sheet=sheet), _opts(sheet=sheet, mode='simple'),
                                     'RETURN - Power Wiring'])
        s, f, da = tall['simple'], tall['full'], tall['simple']['da']
        # on tabloid the tables under it took a fifth of its height; on
        # letter they leave it all but a hair of the Full set's and stay under
        assert s['simple']['beside'] is (sheet == 'tabloid'), (sheet, s['simple'])
        assert s['wall']['h'] >= 0.95 * f['wall']['h'], (sheet, s['wall'], f['wall'])
        assert s['simple']['tables'], s['simple']
        if not s['simple']['beside']:
            assert all(t['y'] >= s['wall']['y'] + s['wall']['h'] for t in s['simple']['tables']), (sheet, s['simple'])
            continue
        ink = ([dict(s['wall'])] + [dict(b) for b in s['half']['blocks']]
               + [{'x': d['x'] - d['r'], 'y': d['y'] - d['r'], 'w': 2 * d['r'], 'h': 2 * d['r']}
                  for d in s['half']['discs']]
               + [box for r in s['half']['runs'] for _a, _b, box in _segments(r)])
        for t in s['simple']['tables']:
            assert not [k for k in ink if _meets(k, t)], (sheet, t, [k for k in ink if _meets(k, t)][:3])
            assert (t['x'] >= da['x'] - 0.5 and t['x'] + t['w'] <= da['x'] + da['w'] + 0.5
                    and t['y'] >= da['y'] - 0.5 and t['y'] + t['h'] <= da['y'] + da['h'] + 0.5), (sheet, t, da)
    assert errors == [], errors

"""A screen's name never hides a circuit's bubble or cable tag.

The fault (2026-12-28): on the Power pages of a binder the big name box in
the middle of a wall was drawn over a circuit's cable tag ("10' TRUE1"), so
the length could not be read. On Data and Power, on screen, in the binder
and in every export:

  A name at its automatic place steps the least distance to where it, and
  the port or circuit line under it, covers no bubble, cable tag, 2fer or
  3fer pill, port load or multi band (canvas-labels.js _nameStep). The step
  is worked out as the map is drawn and never stored.

  A name somebody dragged stays exactly where it was put, and whatever it
  covers is drawn over it (_marksOverNames, app-binder-wiring.js layPlates).

What is measured here is what was drawn: the plate as the renderer filled
it against the label registry's boxes, in the pixels of the canvas drawn on,
and the pixels themselves for what lies over a plate.

Run locally:
    python scripts/run_tests.py --files tests/test_names_off_tags.py
"""
import json
import os
import random

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import private_fixture, private_fixture_missing  # noqa: E402
from test_binder_sheet_bounds import WALLS_JS, _opts, page  # noqa: E402,F401
from test_binder_wiring import LOAD_JS  # noqa: E402

STEPPED_SHOW = private_fixture('live-show-o.json')
KINDS = ['disc', 'tag', 'gang', 'load', 'band', 'jump']
VIEWS = [('power', 'Power'), ('data-flow', 'DataFlow')]


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def walls(page):
    """Four walls, two of them a group, every circuit on a distro and every
    port on a card, with everything a name could cover switched on."""
    pg, errors = page
    pg.locator('[data-mode="power"]').click()
    out = pg.evaluate(WALLS_JS)
    assert out['layers'] == 4 and all(out['circuits']), out
    pg.evaluate("""() => {
        const r = window.canvasRenderer;
        window.app.project.layers.forEach(l => Object.assign(l, {
            showPowerCableTags: true, showDataCableTags: true, showPowerCircuitAmps: true,
            showDataFlowPortLoad: true, showSocaBrackets: true,
            showLabelNamePower: true, showLabelNameDataFlow: true }));
        r.magneticSnap = false;
    }""")
    pg.wait_for_timeout(300)
    errors.clear()
    yield pg, errors
    pg.evaluate("() => { window.canvasRenderer.magneticSnap = true; }")


# One pass of the renderer: every plate it filled for a name (and for the
# line under it), and every mark the label registry noted, both in canvas
# pixels. `set`: fields put on every screen for the pass; `still`: the step
# off the marks switched off, which draws the names where they stood before.
DRAW_JS = """([view, side, set, still]) => {
    const app = window.app, r = window.canvasRenderer;
    const keep = app.project.layers.map(l => [l, Object.keys(set).map(k => [k, l[k]])]);
    app.project.layers.forEach(l => Object.assign(l, set));
    const was = r.viewMode, labels = r.renderLayerLabels;
    const plates = [];
    r.renderLayerLabels = function (...a) {
        const ctx = this.ctx, fr = ctx.fillRect;
        // (the group's headline is drawn from inside a member's own call)
        if (ctx.canvas !== this.canvas || Object.hasOwn(ctx, 'fillRect')) return labels.apply(this, a);
        ctx.fillRect = function (x, y, w, h) {
            const m = ctx.getTransform();
            const p = [[x, y], [x + w, y + h]].map(([u, v]) => [m.a * u + m.c * v + m.e, m.b * u + m.d * v + m.f]);
            plates.push({ name: a[0].name, x: Math.min(p[0][0], p[1][0]), y: Math.min(p[0][1], p[1][1]),
                          w: Math.abs(p[0][0] - p[1][0]), h: Math.abs(p[0][1] - p[1][1]) });
            return fr.apply(this, arguments);
        };
        try { return labels.apply(this, a); } finally { delete ctx.fillRect; }
    };
    if (still) r._nameStep = () => ({ name: { dx: 0, dy: 0, k: 1 }, lines: { dx: 0, dy: 0 } });
    let marks = [];
    try {
        r.viewMode = view;
        app._bWithPerspective(side, () => {
            r.startLabelProbe();
            try { r.render(); } finally { marks = r.endLabelProbe(); }
        });
    } finally {
        delete r.renderLayerLabels;
        delete r._nameStep;
        r.viewMode = was;
        keep.forEach(([l, ks]) => ks.forEach(([k, v]) => { if (v === undefined) delete l[k]; else l[k] = v; }));
        r.render();
    }
    return { plates, zoom: r.zoom, marks: marks.filter(b => b.kind !== 'cabinet' && b.kind !== 'wallEdge')
        .map(b => ({ kind: b.kind, text: b.text, x: b.x, y: b.y, w: b.w, h: b.h })) };
}"""


def _over(a, b):
    return (min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x']),
            min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y']))


def _hits(out, hair=0.6):
    """Every plate over a mark, in the walls' own units past `hair`."""
    got = []
    for p in out['plates']:
        for m in out['marks']:
            if m['kind'] in KINDS:
                dx, dy = _over(p, m)
                if min(dx, dy) > hair * out['zoom']:
                    got.append((p['name'], m['kind'], m['text'], round(dx), round(dy)))
    return got


def _zoom_out(pg):
    """All four walls on the canvas."""
    pg.evaluate("""() => { const r = window.canvasRenderer;
        r.zoom = 0.12; r.panX = 20; r.panY = 20; r.render(); }""")


@pytest.mark.parametrize('side', ['front', 'back'])
@pytest.mark.parametrize('view,key', VIEWS)
def test_a_name_at_its_own_place_covers_no_bubble_or_tag(walls, view, key, side):
    """On screen, at several sizes, with and without the port or circuit
    line, on walls straight, turned a quarter and half round (labels
    upright, and turning with the screen), with the group's names shown each
    way: nothing covered, where standing still would cover plenty."""
    pg, errors = walls
    _zoom_out(pg)
    covered = 0
    for size in (24, 40, 64):
        for lines in (False, True):
            for turn, with_screen in ((0, False), (90, False), (180, False), (90, True)):
                for names in ('group', 'both', 'screens'):
                    if turn and (names != 'both' or (size == 64 and lines)):
                        continue
                    pg.evaluate("(m) => { window.app.project.groupNameDisplay = m; "
                                "delete window.app.project.groupNameDisplayByView; }", names)
                    put = {'screenNameSize' + key: size, 'showPowerCircuitInfo': lines, 'showDataFlowPortInfo': lines,
                           'rotation': turn, 'rotateLabels': with_screen}
                    out = pg.evaluate(DRAW_JS, [view, side, put, False])
                    assert len(out['plates']) >= (4 if names != 'group' else 3), out['plates']
                    what = (view, side, size, lines, turn, with_screen, names)
                    assert _hits(out) == [], what
                    if names == 'both':
                        both = [p for p in out['plates'] if p['name'].startswith('DOWNSTAGE')]
                        for i, a in enumerate(both):
                            for b in both[i + 1:]:
                                assert min(_over(a, b)) <= 0.6 * out['zoom'], (what, 'one name over another', a, b)
                    covered += len(_hits(pg.evaluate(DRAW_JS, [view, side, put, True])))
    assert covered > 20, f'standing still covers {covered}: nothing is being tested'
    assert errors == [], errors


def test_a_name_with_no_room_is_drawn_smaller_before_it_covers_anything(walls):
    """A quarter turn stands a wide wall on its end with a column of bubbles
    all the way down it: at 64 px the name reaches from edge to edge, so
    nowhere is clear. It is drawn smaller, down to 60%, and clear; the
    circuit line, as wide and with nowhere to go, has the bubbles over it."""
    pg, errors = walls
    _zoom_out(pg)
    name = 'UPSTAGE CENTER WIDE BACKDROP WALL'
    put = {'screenNameSizePower': 64, 'showPowerCircuitInfo': True, 'rotation': 90, 'rotateLabels': False}
    full, out = (next(p for p in pg.evaluate(DRAW_JS, ['power', 'front', put, still])['plates'] if p['name'] == name)
                 for still in (True, False))
    assert 0.6 - 1e-6 <= out['w'] / full['w'] <= 0.9 + 1e-6, (full, out)
    assert _hits({**pg.evaluate(DRAW_JS, ['power', 'front', put, False]), 'plates': [out]}) == []
    assert errors == [], errors


def test_nothing_is_stored_and_the_view_moving_moves_no_name(walls):
    """Drawing every tab writes nothing on a screen, and a pan, a zoom and a
    second pass draw each name on the same spot of its wall."""
    pg, errors = walls
    _zoom_out(pg)
    out = pg.evaluate("""() => {
        const app = window.app, r = window.canvasRenderer;
        const was = r.viewMode, bad = [];
        const stored = () => JSON.stringify([app.project.layers, app.project.groups],
            (k, v) => (k.startsWith('_') ? undefined : v));
        const spots = () => app.project.layers.flatMap(l => [l._screenNameHitRect, l._groupNameHitRect])
            .map(h => h && [h.x1, h.y1, h.x2, h.y2].map(v => Math.round(v * 100) / 100));
        const before = stored();
        let steps = 0;
        for (const view of ['power', 'data-flow', 'pixel-map', 'show-look', 'power']) {
            r.viewMode = view;
            r.render();
            const first = JSON.stringify(spots());
            steps += app.project.layers.filter(l => l._screenNameHitRect && l._screenNameHitRect.step).length;
            for (const [z, x, y] of [[0.12, 60, 45], [0.31, -205, 11], [0.0733, 9, -77], [1.7, -900, -300], [0.12, 20, 20]]) {
                r.zoom = z; r.panX = x; r.panY = y;
                r.renderView();
                if (JSON.stringify(spots()) !== first) bad.push([view, z, 'view', first, spots()]);
                r.render();
                if (JSON.stringify(spots()) !== first) bad.push([view, z, 'full', first, spots()]);
            }
        }
        r.viewMode = was;
        r.render();
        return { bad, steps, same: stored() === before };
    }""")
    assert out['bad'] == [], out['bad'][:2]
    assert out['steps'], 'no name stepped aside: nothing is being tested'
    assert out['same'], 'drawing the tabs changed the show'
    assert errors == [], errors


# A wall's middle, and the middle of a mark on it, as a stored name offset.
MARK_AT_JS = """([view, key, name, kind]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    r.render();
    const k = r._marks.list.find(m => m.kind === kind && m.owner === l);
    if (!k) return null;
    const ws = r._layerCanvasOffset(l), b = r.getLayerBounds(l);
    return { x: k.x + k.w / 2 - ws.wx - b.x - b.width / 2, y: k.y + k.h / 2 - ws.wy - b.y - b.height / 2, text: k.text };
}"""

# The pixels of every mark on the wall lying on its plate, drawn with the
# name and without it: how many marks, and which are not the same.
PIXELS_JS = """([view, side, name, set]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    const keep = Object.keys(set).map(k => [k, l[k]]), was = r.viewMode;
    Object.assign(l, set);
    const grab = () => r.ctx.getImageData(0, 0, r.canvas.width, r.canvas.height);
    let out = null;
    try {
        r.viewMode = view;
        app._bWithPerspective(side, () => {
            r.render();
            const on = grab(), h = l._screenNameHitRect;
            const list = r._marks.list.filter(m => m.owner === l && m.kind !== 'load');
            const ws = r._layerCanvasOffset(l), b = r.getLayerBounds(l);
            r.hideScreenNames = true;
            try { r.render(); } finally { r.hideScreenNames = false; }
            const off = grab();
            const w = app.project.canvases[0].raster_width;
            // the plate on the page: mirrored on a Back view, as the marks are
            const page = side === 'back' ? { x1: w - h.x2, x2: w - h.x1, y1: h.y1, y2: h.y2 } : h;
            const meets = [], bad = [];
            for (const m of list) {
                const x1 = Math.max(m.x, page.x1), x2 = Math.min(m.x + m.w, page.x2);
                const y1 = Math.max(m.y, page.y1), y2 = Math.min(m.y + m.h, page.y2);
                if (x2 - x1 < 6 || y2 - y1 < 6) continue;
                // inside the ink: a round mark's inner square, a pill's middle
                const s = m.kind === 'disc' ? m.w * 0.17 : 3;
                const X1 = Math.max(x1, m.x + s), X2 = Math.min(x2, m.x + m.w - s);
                const Y1 = Math.max(y1, m.y + s), Y2 = Math.min(y2, m.y + m.h - s);
                if (X2 <= X1 || Y2 <= Y1) continue;
                meets.push(m.kind + ' ' + m.text);
                let n = 0;
                for (let y = Math.ceil(Y1 * r.zoom + r.panY); y < Y2 * r.zoom + r.panY - 1; y++) {
                    for (let x = Math.ceil(X1 * r.zoom + r.panX); x < X2 * r.zoom + r.panX - 1; x++) {
                        const i = (y * on.width + x) * 4;
                        if ([0, 1, 2].some(c => Math.abs(on.data[i + c] - off.data[i + c]) > 12)) n++;
                    }
                }
                if (n) bad.push([m.kind, m.text, n]);
            }
            const c = { x: (h.x1 + h.x2) / 2 - ws.wx - b.x - b.width / 2, y: (h.y1 + h.y2) / 2 - ws.wy - b.y - b.height / 2 };
            let changed = 0;
            for (let i = 0; i < on.data.length; i += 4) if (on.data[i] !== off.data[i]) changed++;
            // where it is drawn with no step at all
            r._nameStep = () => ({ name: { dx: 0, dy: 0, k: 1 }, lines: { dx: 0, dy: 0 } });
            try { r.render(); } finally { delete r._nameStep; }
            const put = l._screenNameHitRect;
            const moved = Math.hypot(put.x1 - h.x1, put.y1 - h.y1) + Math.abs(put.x2 - put.x1 - h.x2 + h.x1);
            out = { meets, bad, c, changed, moved };
        });
    } finally {
        r.viewMode = was;
        keep.forEach(([k, v]) => { if (v === undefined) delete l[k]; else l[k] = v; });
        r.render();
    }
    return out;
}"""


@pytest.mark.parametrize('side', ['front', 'back'])
@pytest.mark.parametrize('view,key,kind', [('power', 'Power', 'disc'), ('power', 'Power', 'gang'),
                                           ('data-flow', 'DataFlow', 'disc')])
def test_a_dragged_name_stays_put_with_the_tags_over_it(walls, view, key, kind, side):
    """Put on a bubble or a pill, the name is drawn right there, and the
    bubbles and pills it lies on come out pixel for pixel as they do with no
    name on the map."""
    pg, errors = walls
    pg.evaluate("(v) => { window.canvasRenderer.viewMode = v; }", view)
    name = 'STAGE LEFT VERTICAL IMAG TOWER'
    pg.evaluate("""([name]) => { const r = window.canvasRenderer;
        const l = window.app.project.layers.find(x => x.name === name), b = r.getLayerBounds(l);
        r.zoom = (r.canvas.height - 40) / b.height; r.panX = 20; r.panY = 20; r.render(); }""", [name])
    at = pg.evaluate(MARK_AT_JS, [view, key, name, kind])
    assert at, f'no {kind} on the wall'
    if side == 'back':
        width = pg.evaluate("() => window.app.project.canvases[0].raster_width")
        zoom = pg.evaluate("() => window.canvasRenderer.zoom")
        wall = pg.evaluate("(n) => { const r = window.canvasRenderer; return r.getLayerBounds("
                           "window.app.project.layers.find(l => l.name === n)); }", name)
        # the wall stands at the other end of the page
        pg.evaluate("(x) => { window.canvasRenderer.panX = x; }", 20 - (width - wall['x'] - wall['width']) * zoom)
    x = -at['x'] if side == 'back' else at['x']
    out = pg.evaluate(PIXELS_JS, [view, side, name, {
        'screenNameSize' + key: 60, 'screenNameOffsetX' + key: x, 'screenNameOffsetY' + key: at['y']}])
    assert out['meets'], 'the name lies on nothing: nothing is being tested'
    assert any(m.startswith(kind) for m in out['meets']), out['meets']
    assert out['changed'] > 200, 'no name was drawn'
    assert out['bad'] == [], out
    # where it was put (the wall's edge holds it whole on the wall there)
    assert out['moved'] == 0, out
    assert errors == [], errors


def _screen_point(pg, name):
    return pg.evaluate("""(name) => { const r = window.canvasRenderer, l = window.app.project.layers.find(x => x.name === name);
        r.render();
        const h = l._screenNameHitRect, b = r.canvas.getBoundingClientRect();
        return { x: b.left + (h.x1 + h.x2) / 2 * r.zoom + r.panX, y: b.top + (h.y1 + h.y2) / 2 * r.zoom + r.panY,
                 step: h.step || null, x1: h.x1, y1: h.y1, zoom: r.zoom,
                 stored: [l.screenNameOffsetXPower === undefined ? null : l.screenNameOffsetXPower,
                          l.screenNameOffsetYPower === undefined ? null : l.screenNameOffsetYPower] }; }""", name)


def test_a_drag_starts_where_the_name_is_drawn_and_reset_gives_the_step_back(walls):
    """A name standing a step off a tag moves with the pointer from the
    first pixel, stays where it is dropped, on the middle of its wall too,
    and Reset position puts it back to its automatic place. A click on it
    stores nothing."""
    pg, errors = walls
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(300)
    name = pg.evaluate("""() => {
        const app = window.app, r = window.canvasRenderer;
        app.project.groupNameDisplay = 'screens';
        for (const l of app.project.layers) {
            delete l.screenNameOffsetXPower; delete l.screenNameOffsetYPower;
            l.showPowerCircuitInfo = false;
            app.setSelectedLayersByIds([l.id], l.id);
            const b = r.getLayerBounds(l);
            r.zoom = Math.min(r.canvas.width / b.width, r.canvas.height / b.height) * 0.8;
            r.panX = 40 - b.x * r.zoom; r.panY = 40 - b.y * r.zoom;
            for (let s = 24; s < 160; s += 6) {
                l.screenNameSizePower = s;
                r.render();
                if (l._screenNameHitRect.step) return l.name;
            }
        }
        return null;
    }""")
    assert name, 'no name ever had to step: nothing is being tested'
    home = _screen_point(pg, name)
    steps = pg.evaluate("() => window.app.historyIndex")
    # a click
    pg.mouse.move(home['x'], home['y'])
    pg.mouse.down()
    pg.mouse.up()
    pg.wait_for_timeout(200)
    still = _screen_point(pg, name)
    assert (still['x1'], still['y1']) == (home['x1'], home['y1'])
    assert all(not v for v in still['stored']) and pg.evaluate("() => window.app.historyIndex") == steps
    # a drag: from the first move the name keeps the pointer's distance
    pg.mouse.move(home['x'], home['y'])
    pg.mouse.down()
    for dx, dy in ((2, 0), (9, 14), (31, 40)):
        pg.mouse.move(home['x'] + dx, home['y'] + dy)
        now = _screen_point(pg, name)
        assert abs((now['x1'] - home['x1']) * home['zoom'] - dx) < 1.5, (dx, dy, home, now)
        assert abs((now['y1'] - home['y1']) * home['zoom'] - dy) < 1.5, (dx, dy, home, now)
    # dropped on the very middle of the wall
    step = home['step']
    pg.mouse.move(home['x'] - step['x'] * home['zoom'], home['y'] - step['y'] * home['zoom'])
    held = _screen_point(pg, name)
    pg.mouse.up()
    pg.wait_for_timeout(400)
    dropped = _screen_point(pg, name)
    assert abs(dropped['x1'] - held['x1']) < 0.1 and abs(dropped['y1'] - held['y1']) < 0.1, (held, dropped)
    assert dropped['step'] is None and any(dropped['stored']), dropped
    assert pg.evaluate("() => window.app.historyIndex") == steps + 1
    pg.mouse.click(dropped['x'], dropped['y'], button='right')
    pg.get_by_text('Reset position', exact=True).first.click()
    pg.wait_for_timeout(300)
    back = _screen_point(pg, name)
    assert back['step'] and abs(back['x1'] - home['x1']) < 0.1 and abs(back['y1'] - home['y1']) < 0.1, (home, back)
    assert errors == [], errors


# The sheets of the binder: for every map a sheet draws (a combined page has
# one a tile, each on a bitmap of its own), its name plates and its marks in
# that bitmap's pixels, and, on a wiring sheet, the ops that lay the plate
# and paint its tags.
SHEETS_JS = """([opts, set, still]) => {
    const app = window.app, r = window.canvasRenderer;
    const keep = app.project.layers.map(l => [l, Object.keys(set).map(k => [k, l[k]])]);
    app.project.layers.forEach(l => Object.assign(l, set));
    const labels = r.renderLayerLabels;
    let plates = [];
    r.renderLayerLabels = function (...a) {
        const ctx = this.ctx, fr = ctx.fillRect;
        if (app._binderQuietPass || !ctx.canvas || ctx.canvas.width < 10) return labels.apply(this, a);
        ctx.fillRect = function (x, y, w, h) {
            const m = ctx.getTransform();
            const p = [[x, y], [x + w, y + h]].map(([u, v]) => [m.a * u + m.c * v + m.e, m.b * u + m.d * v + m.f]);
            plates.push({ name: a[0].name, x: Math.min(p[0][0], p[1][0]), y: Math.min(p[0][1], p[1][1]),
                          w: Math.abs(p[0][0] - p[1][0]), h: Math.abs(p[0][1] - p[1][1]), u: Math.abs(m.a || m.b) });
            return fr.apply(this, arguments);
        };
        try { return labels.apply(this, a); } finally { if (fr === CanvasRenderingContext2D.prototype.fillRect) delete ctx.fillRect; else ctx.fillRect = fr; }
    };
    if (still) r._nameStep = () => ({ name: { dx: 0, dy: 0, k: 1 }, lines: { dx: 0, dy: 0 } });
    const out = [];
    let maps = [];
    const render = r.render;
    r.render = function (...a) {
        // (a plate drawn apart, and a map drawn again in parts, has no probe)
        if (r.labelProbe && !app._binderQuietPass) maps.push({ from: r.labelProbe.length, plate: plates.length });
        return render.apply(this, a);
    };
    try {
        app.planBinder(opts).forEach((p, i) => {
            if (!['power', 'data', 'wiring', 'combined'].includes(p.kind)) return;
            plates = [];
            maps = [];
            r.startLabelProbe();
            let res = null, marks = [];
            try { res = app.renderBinderPage(opts, i); } finally { marks = r.endLabelProbe(); }
            const tiles = maps.map((m, k) => ({
                plates: plates.slice(m.plate, (maps[k + 1] || { plate: plates.length }).plate),
                marks: marks.slice(m.from, (maps[k + 1] || { from: marks.length }).from)
                    .filter(b => b.kind !== 'cabinet' && b.kind !== 'wallEdge')
                    .map(b => ({ kind: b.kind, text: b.text, x: b.x, y: b.y, w: b.w, h: b.h })) }))
                .filter(t => t.plates.length).map(t => ({ ...t, zoom: t.plates[0].u }));
            const halves = (res.wiring && res.wiring.halves) || [];
            out.push({ title: p.title, kind: p.kind, tiles,
                halves: halves.map(h => ({ names: h.names || [], plate: h.plate || null, discs: h.discs,
                                           tagsOnTop: h.tagsOnTop })),
                images: res.record.ops.map((o, k) => ({ k, op: o.op, x: o.x, y: o.y, w: o.w, h: o.h }))
                    .filter(o => o.op === 'image') });
        });
    } finally {
        delete r.renderLayerLabels;
        delete r.render;
        delete r._nameStep;
        keep.forEach(([l, ks]) => ks.forEach(([k, v]) => { if (v === undefined) delete l[k]; else l[k] = v; }));
    }
    return out;
}"""


def _sheet_hits(s):
    return [h for t in s['tiles'] for h in _hits(t)]


@pytest.mark.parametrize('mode,side', [('full', 'front'), ('full', 'rear'), ('simple', 'front'), ('simple', 'rear')])
def test_no_binder_page_prints_a_name_over_a_bubble_or_tag(walls, mode, side):
    """Every Power, Data and wiring page, with the names big: none covers a
    mark of its map, and on a wiring sheet none of the tags the sheet itself
    paints, wherever it moved them to."""
    pg, errors = walls
    opts = _opts(mode=mode, view=side)
    put = {'screenNameSizePower': 60, 'screenNameSizeDataFlow': 60}
    sheets = pg.evaluate(SHEETS_JS, [opts, put, False])
    sheets = [s for s in sheets if s['tiles']]
    assert len(sheets) >= 12 if mode == 'full' else 6, [s['title'] for s in sheets]
    for s in sheets:
        assert _sheet_hits(s) == [], s['title']
        for h in s['halves']:
            for n in h['names']:
                boxes = [{'kind': 'tag', **t} for t in h['tagsOnTop'] if not t.get('overName')]
                assert [b for b in boxes if min(_over(n, b)) > 0.5] == [], s['title']
    assert any(_sheet_hits(s) for s in pg.evaluate(SHEETS_JS, [opts, put, True])), 'nothing is being tested'
    assert errors == [], errors


@pytest.mark.parametrize('side', ['front', 'rear'])
def test_a_wiring_sheet_paints_the_tags_over_a_dragged_name(walls, side):
    """The name dragged across the first circuits: its plate is laid once,
    where it was put, and the tags it meets are painted after it - each tag
    of the sheet still painted once."""
    pg, errors = walls
    pg.evaluate("() => { window.canvasRenderer.viewMode = 'power'; }")
    at = pg.evaluate(MARK_AT_JS, ['power', 'Power', 'UPSTAGE CENTER WIDE BACKDROP WALL', 'gang'])
    sheets = pg.evaluate(SHEETS_JS, [_opts(mode='simple', view=side), {
        'screenNameSizePower': 60, 'screenNameOffsetXPower': at['x'], 'screenNameOffsetYPower': at['y']}, False])
    sheet = next(s for s in sheets if s['title'] == 'UPSTAGE CENTER WIDE BACKDROP WALL - Power Wiring')
    h = sheet['halves'][0]
    plate = h['plate']
    assert plate, 'no plate laid'
    laid = [o for o in sheet['images'] if abs(o['x'] - plate['x']) < 0.05 and abs(o['y'] - plate['y']) < 0.05
            and abs(o['w'] - plate['w']) < 0.05]
    assert len(laid) == 1, sheet['images']
    over = [t for t in h['tagsOnTop'] if t.get('overName')]
    assert over, 'the plate meets no tag: nothing is being tested'
    for t in h['tagsOnTop']:
        meets = any(min(_over(n, t)) > 0.5 for n in h['names'])
        assert (t['op0'] > laid[0]['k']) == bool(t.get('overName')), t
        assert t.get('overName') or not meets, ('a tag under the plate', t)
    spots = [(t['text'], round(t['x'], 1), round(t['y'], 1)) for t in h['tagsOnTop']]
    assert len(spots) == len(set(spots)), 'a tag painted twice'
    assert errors == [], errors


def test_combined_pages_keep_the_names_off_too(walls):
    """Two walls' Power sheets on one page."""
    pg, errors = walls
    opts = _opts(mode='full', view='rear', sheet='tabloid')
    units = pg.evaluate("""(opts) => {
        const app = window.app;
        const units = app.planBinder(opts).filter(p => p.kind === 'power').slice(0, 2).map(p => p.unit);
        app.project.binder = { ...(app.project.binder || {}), pages: { ...((app.project.binder || {}).pages || {}),
            combined: [{ id: 'names', units, shrink: true }] } };
        return units;
    }""", opts)
    try:
        assert len(units) == 2 and all(units), units
        put = {'screenNameSizePower': 60, 'screenNameSizeDataFlow': 60}
        now, still = ([s for s in pg.evaluate(SHEETS_JS, [opts, put, off]) if s['kind'] == 'combined']
                      for off in (False, True))
        assert len(now) == 1 and len({p['name'] for t in now[0]['tiles'] for p in t['plates']}) == 2, now
        assert _sheet_hits(now[0]) == []
        assert _sheet_hits(still[0]), 'nothing is being tested'
    finally:
        pg.evaluate("() => { delete window.app.project.binder.pages.combined; }")
    assert errors == [], errors


def test_an_export_drawn_stage_by_stage_puts_the_name_where_the_whole_one_does(walls):
    """An export writes each element on a layer of its own: the pass that
    draws the names alone puts each on the same spot as the whole picture."""
    pg, errors = walls
    out = pg.evaluate("""() => {
        const app = window.app, r = window.canvasRenderer, was = r.viewMode;
        const labels = r.renderLayerLabels;
        const got = [];
        let plates = [];
        r.renderLayerLabels = function (...a) {
            const ctx = this.ctx, fr = ctx.fillRect;
            if (ctx.canvas !== this.canvas) return labels.apply(this, a);
            ctx.fillRect = function (x, y, w, h) { plates.push([a[0].name, x, y, w, h].join()); return fr.apply(this, arguments); };
            try { return labels.apply(this, a); } finally { delete ctx.fillRect; }
        };
        const keep = app.project.layers.map(l => [l.screenNameSizePower, l.screenNameSizeDataFlow]);
        app.project.layers.forEach(l => { l.screenNameSizePower = l.screenNameSizeDataFlow = 60; });
        try {
            r.exportMode = true;
            for (const view of ['power', 'data-flow']) {
                r.viewMode = view;
                for (const stages of [null, new Set(['Screen name'])]) {
                    r._nameSpots = null;
                    plates = [];
                    r.renderStages = stages;
                    r.render();
                    got.push(plates);
                }
            }
        } finally {
            r.renderStages = null;
            r.exportMode = false;
            r.viewMode = was;
            delete r.renderLayerLabels;
            app.project.layers.forEach((l, i) => { [l.screenNameSizePower, l.screenNameSizeDataFlow] = keep[i]; });
            r.render();
        }
        return got;
    }""")
    assert out[0] and out[2]
    assert out[0] == out[1] and out[2] == out[3]
    assert errors == [], errors


def test_the_spot_taken_is_the_nearest_clear_one(walls):
    """The search against a fine grid tried spot by spot: never over an
    obstacle, and none of the grid's clear spots is nearer."""
    pg, errors = walls
    rnd = random.Random(7)
    cases = []
    for _ in range(60):
        obs = [{'x1': x, 'y1': y, 'x2': x + rnd.randint(10, 90), 'y2': y + rnd.randint(10, 50)}
               for x, y in ((rnd.randint(0, 380), rnd.randint(0, 260)) for _ in range(rnd.randint(1, 22)))]
        cases.append({'w': rnd.randint(30, 160), 'h': rnd.randint(16, 60), 'obs': obs})
    got = pg.evaluate("""(cases) => cases.map(c => window.canvasRenderer._nearestClearSpot(c.w, c.h, 200, 150,
        { x1: 0, y1: 0, x2: 400, y2: 300 }, c.obs, 0, { cabinets: [], seams: [], step: 0.001 }))""", cases)
    clear = 0
    for c, p in zip(cases, got):
        def free(x, y):
            return not any(x - c['w'] / 2 < o['x2'] - 1e-6 and x + c['w'] / 2 > o['x1'] + 1e-6
                           and y - c['h'] / 2 < o['y2'] - 1e-6 and y + c['h'] / 2 > o['y1'] + 1e-6 for o in c['obs'])
        best = min((((x - 200) ** 2 + (y - 150) ** 2) ** 0.5
                    for x in range(-(-c['w'] // 2), 400 - c['w'] // 2, 2)
                    for y in range(-(-c['h'] // 2), 300 - c['h'] // 2, 2) if free(x, y)), default=None)
        if p is None:
            assert best is None, c
            continue
        clear += 1
        assert free(p['x'], p['y']), (c, p)
        if best is not None:
            assert ((p['x'] - 200) ** 2 + (p['y'] - 150) ** 2) ** 0.5 <= best + 0.5, (c, p, best)
    assert clear > 20
    assert errors == [], errors


@pytest.mark.skipif(bool(private_fixture_missing(STEPPED_SHOW)), reason=str(private_fixture_missing(STEPPED_SHOW)))
@pytest.mark.parametrize('side', ['front', 'rear'])
def test_smoke_a_real_show_with_a_stepped_wall(walls, side):
    """The show the fault was seen on: no name at its automatic place covers
    anything on any Power or Data page, and one dragged keeps its place."""
    pg, errors = walls
    with open(STEPPED_SHOW, encoding='utf-8') as fh:
        pg.evaluate(LOAD_JS, json.load(fh))
    pg.wait_for_timeout(800)
    try:
        held = pg.evaluate("""() => window.app.project.layers.filter(l => l.screenNameOffsetXPower || l.screenNameOffsetYPower
            || l.screenNameOffsetXDataFlow || l.screenNameOffsetYDataFlow).map(l => l.name)""")
        opts = _opts(mode='simple', view=side)
        now = pg.evaluate(SHEETS_JS, [opts, {}, False])
        for s in now:
            assert [h for h in _sheet_hits(s) if h[0] not in held] == [], s['title']
        auto = {'screenNameOffsetXPower': 0, 'screenNameOffsetYPower': 0,
                'screenNameOffsetXDataFlow': 0, 'screenNameOffsetYDataFlow': 0}
        assert [h for s in pg.evaluate(SHEETS_JS, [opts, auto, False]) for h in _sheet_hits(s)] == []
        assert [h for s in pg.evaluate(SHEETS_JS, [opts, auto, True]) for h in _sheet_hits(s)], 'nothing is being tested'
    finally:
        pg.evaluate(WALLS_JS)
    assert errors == [], errors

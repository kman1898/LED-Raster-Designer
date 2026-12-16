"""The breakout box tags on the power map never overlap (owner, 2026-12-15;
canvas-power.js _planBoxPower).

A tag kept clear of its own screen's tags only, so two walls side by side
covered each other's. Every tag of the map is laid out together now: none
lies on another, on a cabinet of any screen (but a box's at the end of a run,
on that run's last panel: test_box_power_spots), on a screen's name or a multi
band, whichever screen or canvas it belongs to; a taken row sends it a row
further out, never far along; the feed lines and the chains' links run clear
of other tags; the right-click lands on what is drawn; the layout is the
same at every zoom, whatever is selected and in whatever order the boxes
were powered; and an export or a binder page is made big enough to hold it.

The tags are read off the map's own label registry (_noteLabelBox), so what
is tested is what was drawn, in the page's own units.
"""

import itertools

import pytest

from conftest import open_app
from test_box_power_runs import QUIET, SHOW_JS, col, across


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


# Power boxes as o says: [[spot, n boxes], ...], spot { home: screen name,
# number, tail } for an open circuit of the distro (the tag stands by `home`),
# or { screen, at: 'start' | 'end', circuit, panel: [row, col] }.
POWER_JS = """([ids, list]) => {
    const app = window.app, by = (n) => app.project.layers.find(l => l.name === n);
    const homes = app.__homes = new Map();
    if (!app.__home) { app.__home = app.boxPowerHomeLayerId;
        app.boxPowerHomeLayerId = function (b) { return this.__homes && this.__homes.has(b.id) ? this.__homes.get(b.id) : null; }; }
    let k = 0;
    for (const [s, n] of list) {
        const mine = ids.slice(k, k + n); k += n;
        mine.forEach(id => homes.set(id, s.home ? by(s.home).id : null));
        const l = s.screen ? by(s.screen) : null;
        const ok = app.setBoxPower(mine[0], s.home ? { kind: 'distro', distroId: 'd1', number: s.number, tail: s.tail }
            : { kind: s.at, layerId: l.id, circuit: s.circuit,
                ...(s.panel ? { panel: app.getScopedPanelKey(by(s.on || s.screen).id,
                    by(s.on || s.screen).panels.find(p => p.row === s.panel[0] && p.col === s.panel[1])) } : {}) });
        if (!ok) throw new Error('not powered: ' + JSON.stringify(s));
        mine.slice(1).forEach((b, i) => app.chainBoxPower(mine[i], b));
    }
    window.canvasRenderer.fitToView(true);
    return k;
}"""

# The map drawn at `zoom`, in page units: the tags as the label registry
# notes them, every cabinet (as drawn), the discs, cable tags and bands, the
# feed lines and links, and the screens' names.
MAP_JS = """(zoom) => {
    const app = window.app, r = window.canvasRenderer;
    const keep = [r.zoom, r.panX, r.panY];
    if (zoom) { r.zoom = zoom; r.panX = 500; r.panY = 300; }
    r.startLabelProbe();
    r.render();
    const boxes = r.endLabelProbe();
    const px = Math.round(r.panX), py = Math.round(r.panY), z = r.zoom;
    const un = (b) => [(b.x - px) / z, (b.y - py) / z, b.w / z, b.h / z];
    const of = (...k) => boxes.filter(b => k.includes(b.kind)).map(b => ({ text: b.text, r: un(b) }));
    const cabinets = [];
    for (const l of app.project.layers.filter(x => x.visible !== false)) {
        const f = r._layerDrawFrame(l), { wx, wy } = r._layerCanvasOffset(l);
        const c = app.project.canvases.find(x => x.id === l.show_canvas_id);
        for (const p of l.panels) {
            const q = r._drawnPanelRect(f, p);
            const x = r._isCanvasMirrored(c) ? c.show_raster_width - q.x - q.width : q.x;
            cabinets.push([wx + x, wy + q.y, q.width, q.height]);
        }
    }
    const names = app.project.layers.map(l => l._nameLabelRect || l._labelRect || null).filter(Boolean);
    const items = r._boxPowerPlan ? r._boxPowerPlan.items : [];
    const out = { on: items.filter(i => i.on).map(i => i.pills[0].text), tags: of('box'), marks: of('disc', 'tag', 'gang', 'band'), cabinets,
                  feeds: items.filter(i => i.feed).map(i => ({ id: i.p.head.box.id, line: i.feed })),
                  links: items.flatMap(i => (i.links || []).map(line => ({ id: i.p.head.box.id, line }))),
                  chains: items.map(i => ({ id: i.p.head.box.id, texts: i.pills.map(q => q.text), edge: i.edge, layer: i.layer.name })),
                  hits: (r._boxPowerHits || []).map(h => { const m = h.inv.inverse();
                      const a = m.transformPoint(new DOMPoint(h.x, h.y)); return [h.boxId, (a.x - px) / z, (a.y - py) / z, h.w, h.h]; }) };
    [r.zoom, r.panX, r.panY] = keep;
    r.render();
    return out;
}"""


def meets(a, b, slack=0.5):
    return (min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]) > slack
            and min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]) > slack)


def thin(line):
    x1, y1, x2, y2 = line
    return [min(x1, x2) - 0.5, min(y1, y2) - 0.5, abs(x2 - x1) + 1, abs(y2 - y1) + 1]


def check(pg, lines=True):
    """No tag on a tag, a cabinet (but a box's on its run's last panel), a
    disc, a cable tag or a band; and with `lines`, no feed or link through a
    tag it does not join."""
    got = pg.evaluate(MAP_JS, None)
    tags = got['tags']
    assert tags and len(tags) == sum(len(c['texts']) for c in got['chains']), got['chains']
    for a, b in itertools.combinations(tags, 2):
        assert not meets(a['r'], b['r']), ('a tag on a tag', a, b)
    for t in tags:
        for c in got['cabinets'] if t['text'] not in got['on'] else []:
            assert not meets(t['r'], c), ('a tag on a cabinet', t, c)
        for m in got['marks']:
            assert not meets(t['r'], m['r']), ('a tag on a mark', t, m)
    if lines:
        owner = {}
        at = 0
        flat = {id(t): t for t in tags}
        assert flat
        for c in got['chains']:
            for text in c['texts']:
                owner.setdefault(text, c['id'])
                at += 1
        for kind in ('feeds', 'links'):
            for ln in got[kind]:
                seg = thin(ln['line'])
                for t in tags:
                    if owner[t['text']] != ln['id']:
                        assert not meets(t['r'], seg, 0.6), (kind, ln, t)
        # a feed line through no pill of its own chain past the first either
        for f in got['feeds']:
            mine = [t for t in tags if owner[t['text']] == f['id'] and t['text'] not in got['on']]
            assert sum(meets(t['r'], thin(f['line']), 1.2) for t in mine) == 0, (f, mine)
    # the right-click reads the pills where they are drawn
    drawn = sorted([round(v) for v in t['r']] for t in tags)
    assert sorted([round(v) for v in h[1:]] for h in got['hits']) == drawn
    return got


def wall(name, cols, rows, x, y, **o):
    return {'name': name, 'cols': cols, 'rows': rows, 'x': x, 'y': y, **o}


def cols_of(n, rows, on=None):
    return [col(c, rows, on=on) for c in range(n)]


# The owner's arrangement, on plain walls: four walls side by side, the two
# in the middle one grouped wall, the outer two on canvases of their own that
# touch it; their lettering of two sizes. Two-box chains on four open
# circuits over the middle, single boxes on open circuits over the outer two,
# and one at each end of four screen circuits.
def arrangement():
    w = 200
    side = {'rows': 10, 'cols': 18, 'size': 70}
    screens = [
        {'name': 'LEFT', **side, 'x': 0, 'y': 0, 'canvas': 1, 'ways': 2},
        {'name': 'MID L', 'rows': 14, 'cols': 13, 'x': 0, 'y': 0, 'canvas': 2, 'size': 62, 'ways': 2, 'group': 'gm'},
        {'name': 'MID R', 'rows': 14, 'cols': 12, 'x': 13 * w, 'y': 0, 'canvas': 2, 'size': 62, 'ways': 2, 'group': 'gm'},
        {'name': 'RIGHT', **side, 'x': 0, 'y': 0, 'canvas': 3, 'ways': 2},
    ]
    spots = [[{'home': 'MID L', 'number': 1, 'tail': 2}, 2], [{'home': 'MID L', 'number': 2, 'tail': 2}, 2],
             [{'home': 'MID R', 'number': 2, 'tail': 4}, 2], [{'home': 'MID R', 'number': 3, 'tail': 3}, 2],
             [{'home': 'RIGHT', 'number': 4, 'tail': 6}, 1], [{'home': 'RIGHT', 'number': 4, 'tail': 5}, 1],
             [{'home': 'LEFT', 'number': 1, 'tail': 3}, 1], [{'home': 'LEFT', 'number': 1, 'tail': 4}, 1],
             [{'screen': 'LEFT', 'at': 'end', 'circuit': 4}, 1], [{'screen': 'LEFT', 'at': 'start', 'circuit': 8}, 1],
             [{'screen': 'RIGHT', 'at': 'end', 'circuit': 4}, 1], [{'screen': 'RIGHT', 'at': 'start', 'circuit': 7}, 1]]
    return screens, spots


def lay(pg, screens, spots, **o):
    ids = pg.evaluate(SHOW_JS, {'screens': screens, 'processors': 4, **o})
    pg.wait_for_timeout(100)
    pg.evaluate(POWER_JS, [ids, spots])
    pg.wait_for_timeout(60)
    return ids


@pytest.mark.parametrize('back', [[], [2], [1, 2, 3]], ids=['front', 'middle from the back', 'all from the back'])
def test_the_owners_arrangement(page, back):
    """His show's layout, from the front and the back: no tag covers
    another. Each chain is one block within its own wall's width, and no tag
    stands further out than two rows."""
    pg, errors = page
    screens, spots = arrangement()
    lay(pg, screens, spots, canvases=3, raster=[5000, 2800], back=back)
    # the three canvases touching, as on his page: 3,600, 5,000 and 3,600 wide
    pg.evaluate("""() => { const c = window.app.project.canvases; [0, 3600, 8600].forEach((x, i) => {
        c[i].show_workspace_x = x; c[i].workspace_x = x; c[i].show_raster_width = c[i].raster_width = [3600, 5000, 3600][i]; });
        window.canvasRenderer.fitToView(true); }""")
    got = check(pg)
    assert len(got['tags']) == 16
    by = {t['text']: t['r'] for t in got['tags']}
    for c in got['chains']:
        rs = [by[t] for t in c['texts']]
        # out from the top or the bottom edge: at most two rows of pills
        out = [(-r[1]) if c['edge'] == 'top' else (r[1] + r[3] - 2000) for r in rs]
        assert max(out) < 2.6 * 140 + 80, (c, rs)
        if len(rs) > 1:
            assert rs[0][1] == rs[1][1], ('a chain stays in one row', c)
    assert not errors


TOUCHING = {
    # nine walls in a block, every tag fed at the middle one
    'walls on all sides': ([wall(f'W{r}{c}', 4, 4, 800 + c * 800, 800 + r * 800, ways=2) for r in range(3) for c in range(3)],
                           [[{'screen': 'W11', 'at': 'start', 'circuit': 1}, 2], [{'screen': 'W11', 'at': 'end', 'circuit': 1}, 1],
                            [{'screen': 'W11', 'at': 'start', 'circuit': 2}, 1], [{'home': 'W11', 'number': 1, 'tail': 1}, 3]]),
    'stacked walls': ([wall('TOP', 8, 3, 800, 800, ways=2), wall('LOW', 8, 3, 800, 1400, ways=2)],
                      [[{'screen': 'TOP', 'at': 'end', 'circuit': 1}, 1], [{'screen': 'LOW', 'at': 'start', 'circuit': 1}, 1],
                       [{'screen': 'LOW', 'at': 'start', 'circuit': 3}, 2], [{'home': 'LOW', 'number': 1, 'tail': 1}, 2],
                       [{'home': 'TOP', 'number': 1, 'tail': 2}, 2]]),
    'a wall a hair away': ([wall('A', 6, 4, 800, 800, ways=2), wall('B', 6, 4, 800, 1640, ways=2)],
                           [[{'screen': 'A', 'at': 'end', 'circuit': n}, 1] for n in (1, 2, 3)]
                           + [[{'screen': 'B', 'at': 'start', 'circuit': n}, 1] for n in (1, 2, 3)]),
    'turned a quarter': ([wall('T', 6, 3, 1200, 1200, turn=90, ways=2), wall('N', 4, 4, 2300, 900, ways=2)],
                         [[{'screen': 'T', 'at': 'start', 'circuit': 1}, 2], [{'screen': 'T', 'at': 'end', 'circuit': 2}, 1],
                          [{'home': 'T', 'number': 1, 'tail': 1}, 2], [{'screen': 'N', 'at': 'start', 'circuit': 1}, 1],
                          [{'home': 'N', 'number': 1, 'tail': 2}, 3]]),
    'turned halfway and back': ([wall('U', 6, 3, 1200, 1200, turn=180, ways=2), wall('V', 3, 6, 2600, 1000, turn=270, ways=2)],
                                [[{'screen': 'U', 'at': 'start', 'circuit': 1}, 1], [{'screen': 'U', 'at': 'end', 'circuit': 3}, 2],
                                 [{'screen': 'V', 'at': 'start', 'circuit': 1}, 2], [{'home': 'V', 'number': 2, 'tail': 1}, 1]]),
    'multi bands over the walls': ([wall('A', 12, 4, 800, 900, bands=True, number=1), wall('B', 6, 4, 3200, 900, bands=True, size=48)],
                                   [[{'screen': 'A', 'at': 'start', 'circuit': 1}, 1], [{'home': 'A', 'number': 1, 'tail': 6}, 3],
                                    [{'home': 'B', 'number': 2, 'tail': 1}, 2], [{'home': 'B', 'number': 2, 'tail': 2}, 1]]),
    'lettering bigger than the cabinets': ([wall('S', 10, 4, 800, 800, cw=50, size=40, ways=2)],
                                           [[{'screen': 'S', 'at': 'start', 'circuit': 1}, 1], [{'home': 'S', 'number': 1, 'tail': 1}, 2]]),
    'feeds on every column': ([wall('F', 8, 4, 800, 800, size=48, paths=cols_of(8, 4))],
                              [[{'screen': 'F', 'at': 'start', 'circuit': n}, 1] for n in range(1, 9)]
                              + [[{'screen': 'F', 'at': 'end', 'circuit': n}, 1] for n in range(1, 9)]),
    'chains fed on neighboring columns': ([wall('F', 8, 4, 800, 800, size=40, paths=cols_of(8, 4))],
                                          [[{'screen': 'F', 'at': 'end', 'circuit': n}, 4] for n in (2, 3, 4, 5)]),
    'runs across, fed at the sides': ([wall('R', 5, 6, 1200, 800, paths=[across(r, 5) for r in range(6)])],
                                      [[{'screen': 'R', 'at': 'end', 'circuit': n}, 1] for n in range(1, 7)]
                                      + [[{'screen': 'R', 'at': 'start', 'circuit': n}, 1] for n in range(1, 7)]),
    'a one panel run, start and end': ([wall('P', 3, 1, 800, 800, paths=[[[0, 0]], [[0, 1]], [[0, 2]]])],
                                       [[{'screen': 'P', 'at': 'start', 'circuit': 2}, 1], [{'screen': 'P', 'at': 'end', 'circuit': 2}, 1]]),
}


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', list(TOUCHING))
def test_no_tag_covers_anything(page, case, back):
    """Walls touching on every side, stacked, a hair apart, turned each way,
    with bands, with lettering bigger than their cabinets, and tags fed on
    every column of a wall: nothing is covered and no line runs through
    another tag."""
    pg, errors = page
    screens, spots = TOUCHING[case]
    lay(pg, screens, spots, back=[1] if back else [])
    check(pg)
    assert not errors


@pytest.mark.parametrize('n', [1, 2, 5, 6, 16])
def test_a_long_chain_folds_and_stays_by_its_screen(page, n):
    """A chain of n boxes on a wall narrower than it is long folds back over
    the wall, a row further out each time: no wider than the wall, each box
    next to the one it is fed from."""
    pg, errors = page
    for spot in ({'home': 'A', 'number': 1, 'tail': 1}, {'screen': 'A', 'at': 'start', 'circuit': 1},
                 {'screen': 'A', 'at': 'end', 'circuit': 2}):
        lay(pg, [wall('A', 6, 4, 800, 900, ways=2), wall('B', 6, 4, 2000, 900, ways=2)], [[spot, n]])
        got = check(pg)
        rs = [t['r'] for t in got['tags']]
        x1, x2 = min(r[0] for r in rs), max(r[0] + r[2] for r in rs)
        assert x2 - x1 <= max(1200, max(r[2] for r in rs)) + 1, (spot, n, rs)
        # (the first link off a box on its panel is that chain's line outside)
        assert len(got['links']) + (len(got['feeds']) if got['on'] else 0) == n - 1
        for ln in got['links']:
            x1, y1, x2, y2 = ln['line']
            assert abs(x1 - x2) + abs(y1 - y2) < 60, ('a link between neighbors', ln)
    assert not errors


def test_the_layout_is_the_shows_own(page):
    """The same tags in the same places at any zoom, with any screen
    selected, redrawn, and with the boxes powered in another order; a hidden
    screen's tags go, and leave their room to the others."""
    pg, errors = page
    screens, spots = arrangement()
    kw = {'canvases': 3, 'raster': [5000, 2800]}
    ids = lay(pg, screens, spots, **kw)
    read = lambda z=None: sorted((t['text'], [round(v, 1) for v in t['r']]) for t in pg.evaluate(MAP_JS, z)['tags'])  # noqa: E731
    first = read()
    near = lambda a, b: [x[0] for x in a] == [x[0] for x in b] and all(  # noqa: E731
        abs(p - q) < 1.5 for x, y in zip(a, b) for p, q in zip(x[1], y[1]))
    for z in (0.03, 0.2, 1, 3):
        assert near(read(z), first), z
    for i in range(4):
        pg.evaluate("(i) => { const a = window.app; a.selectLayer(a.project.layers[i]); }", i)
        assert read() == first
    pg.evaluate("() => { const a = window.app; a.project.boxPower = Object.fromEntries(Object.entries(a.project.boxPower).reverse());"
                " a._boxPowerMemo = null; a._boxPowerStandMemo = null; a._boxPowerCircuitIdx = null; }")
    assert read() == first
    pg.evaluate("() => { window.app.project.layers[1].visible = false; }")
    got = check(pg)
    assert not any(c['layer'] == 'MID L' for c in got['chains']) and len(got['tags']) == 12
    assert ids and not errors


EXPORT_JS = """async ([format, ids]) => {
    const app = window.app, r = window.canvasRenderer;
    let items = null;
    const names = ['downloadRenderedPNGs', 'downloadAsPdf', 'downloadAsPsd', 'downloadAsSvg'], keep = names.map(k => app[k]);
    names.forEach(k => { app[k] = async (...a) => { items = a[a.length - 1]; }; });
    const seen = [], real = r.renderBoxPower;
    r.renderBoxPower = function (l, pass) {
        if (pass === 'feeds' && this.exportMode) seen.length = 0;
        const out = real.call(this, l, pass);
        if (pass === 'boxes' && this.exportMode && this._boxPowerPlan) {
            const m = this.ctx.getTransform();
            this._boxPowerPlan.items.filter(i => i.layer === l).forEach(i => i.rects.forEach(q => seen.push(
                [m.a * q.x + m.e, m.d * q.y + m.f, q.w * m.a, q.h * m.d])));
        }
        return out;
    };
    const out = [];
    try {
        for (const id of ids) {
            await app.performExport('Show', format, ['power'], [id]);
            const it = items[0];
            const img = await new Promise(ok => { const i = new Image(); i.onload = () => ok([i.width, i.height]); i.src = it.dataUrl; });
            out.push({ size: [it.width, it.height], img, seen: seen.slice(), svg: it.svg ? JSON.stringify(it.svg).slice(0, 600) : null });
        }
    } finally { delete r.renderBoxPower; if (r.renderBoxPower !== real) r.renderBoxPower = real;
                names.forEach((k, i) => { app[k] = keep[i]; }); }
    return out;
}"""


@pytest.mark.parametrize('format', ['png', 'pdf', 'svg', 'psd'])
def test_an_export_grows_to_hold_the_tags(page, format):
    """Walls that fill their raster to its edges: the tags stand outside it,
    so a power export is that much bigger and every tag is inside the
    picture. A canvas with no box keeps its raster's own size."""
    pg, errors = page
    screens = [wall('A', 10, 5, 0, 0, ways=2), wall('B', 10, 5, 2000, 0, ways=2), wall('C', 10, 5, 0, 0, canvas=2)]
    lay(pg, screens, [[{'home': 'A', 'number': 1, 'tail': 1}, 6], [{'home': 'B', 'number': 1, 'tail': 2}, 5],
                      [{'screen': 'A', 'at': 'end', 'circuit': 1}, 1]], canvases=2, raster=[4000, 1000])
    a, c = pg.evaluate(EXPORT_JS, [format, ['c1', 'c2']])
    assert c['size'] == [4000, 1000] == c['img'] and not c['seen'], c
    assert a['size'] == a['img'] and a['size'][0] >= 4000 and a['size'][1] > 1000 + 48, a
    assert len(a['seen']) == 12, a['seen']
    for x, y, w, h in a['seen']:
        assert x >= 0 and y >= 0 and x + w <= a['size'][0] and y + h <= a['size'][1], (x, y, w, h, a['size'])
    if format == 'svg':
        assert str(a['size'][1]) in a['svg'], a['svg']
    assert not errors


def test_the_binder_map_holds_every_row(page):
    """A binder power page of one screen: every row of its tags is on the
    sheet's map, over the wall and under it, none cut off, and none of the
    neighbor's is there. The wiring sheet draws each box as a block and no
    tag."""
    pg, errors = page
    lay(pg, [wall('A', 6, 4, 0, 0, ways=2, number=1), wall('B', 6, 4, 1200, 0, ways=2)],
        [[{'home': 'A', 'number': 1, 'tail': 5}, 6], [{'screen': 'A', 'at': 'end', 'circuit': 1}, 2],
         [{'home': 'B', 'number': 2, 'tail': 1}, 3]])
    got = pg.evaluate("""() => {
        const app = window.app, r = window.canvasRenderer;
        const opts = { ...app.readBinderOptions(), mode: 'full', sides: { power: true, data: false } };
        const plan = app.planBinder(opts);
        const draw = (i) => {
            const notes = [];
            const real = r._noteLabelBox;
            r._noteLabelBox = function (kind, text, x, y, w, h) {
                if (kind === 'box' && !app._binderQuietPass) { const m = this.ctx.getTransform();
                    notes.push([text, m.a * x + m.e, m.d * y + m.f, m.a * w, m.d * h, this.ctx.canvas.width, this.ctx.canvas.height]); }
                return real.apply(this, arguments);
            };
            try { app.renderBinderPage(opts, i); } finally { delete r._noteLabelBox; if (r._noteLabelBox !== real) r._noteLabelBox = real; }
            return notes;
        };
        const at = (kind, name) => plan.findIndex(p => p.kind === kind && p.title.startsWith(name));
        return { titles: plan.map(p => `${p.kind}|${p.title}`),
                 a: draw(plan.findIndex(p => /^A - Power - /.test(p.title))),
                 b: draw(plan.findIndex(p => /^B - Power - /.test(p.title))),
                 wiring: draw(plan.findIndex(p => /^A - Power Wiring/.test(p.title))) };
    }""")
    assert len({n[0] for n in got['a']}) == 8, got
    assert len({n[0] for n in got['b']}) == 3, got
    assert got['wiring'] == [], got['wiring']
    for notes in (got['a'], got['b']):
        for text, x, y, w, h, cw, ch in notes:
            assert x >= 0 and y >= 0 and x + w <= cw and y + h <= ch, (text, x, y, w, h, cw, ch)
    assert not errors

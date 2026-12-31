"""Breakout box tags over a grouped wall on the power map (canvas-power.js
_boxPowerRuns): a group whose members stand side by side is one wall to its
boxes, as screens side by side in no group are. Every box on an open circuit
is in the one row over the wall, over the columns its ports feed, whichever
member those are on, and powering, chaining or unplugging one never sends the
others' tags to another edge.

The group's data runs as one here, so every port names the lead screen and
only the run itself says which member it feeds. The show is made up. Read off
the map's own plan, in page units: what is tested is what was drawn.
"""

import pytest

from conftest import open_app
from test_box_power_runs import QUIET, SHOW_JS
from test_box_power_spots import PLAN_JS, over
from test_box_power_tags import EXPORT_JS, check, wall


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


# The data: each owner's ports, down the columns given from the top, [screen,
# from, to], and what each box feeds, [port, owner]. Nothing is powered.
DATA_JS = """([ids, ports, feeds, offs]) => {
    const app = window.app, by = (n) => app.project.layers.find(l => l.name === n);
    const homes = app.__homes = new Map(), fed = app.__fed = new Map();
    if (!app.__home) {
        app.__home = app.boxPowerHomeLayerId;
        app.boxPowerHomeLayerId = function (b) { return this.__homes.has(b.id) ? this.__homes.get(b.id) : null; };
        app.boxPowerDataPorts = function (b) { return this.__fed.get(b.id) || []; };
    }
    for (const [owner, runs] of Object.entries(ports)) {
        const l = by(owner);
        l.flowPattern = 'custom';
        l.customPortPaths = {};
        runs.forEach(([on, c1, c2], i) => { const m = by(on), run = [];
            for (let c = c1; c < c2; c++) for (let r = 0; r < m.rows; r++) {
                run.push({ row: (c - c1) % 2 ? m.rows - 1 - r : r, col: c, layerId: m.id }); }
            l.customPortPaths[i + 1] = run; });
    }
    feeds.forEach((list, i) => {
        homes.set(ids[i], by(list[0][1]).id);
        fed.set(ids[i], list.map(([port, owner]) => ({ port, layerId: by(owner).id, back: false })));
    });
    for (const [n, [x, y]] of Object.entries(offs || {})) { by(n).showOffsetX = x; by(n).showOffsetY = y; }
    app.resetHistory('Initial State');
    window.canvasRenderer.fitToView(true);
    window.canvasRenderer.render();
}"""

OWN_JS = """([id, number]) => window.app.setBoxPower(id, { kind: 'distro', distroId: 'd1', number, tail: 6 })"""
CHAIN_JS = "([from, to]) => window.app.chainBoxPower(from, to)"


def three(**o):
    """A wall of three members side by side, 4, 4 and 3 columns."""
    side = {'size': 30, 'ways': 2, 'group': 'g', **o}
    return [wall('A', 4, 5, 800, 800, **side), wall('B', 4, 5, 1600, 800, **side), wall('C', 3, 5, 2400, 800, **side)]


# Port 1 and 2 on the first member, 3 and 4 on the second, 5 on the third,
# every one of them the first's.
AS_ONE = {'A': [['A', 0, 2], ['A', 2, 4], ['B', 0, 2], ['B', 2, 4], ['C', 0, 3]]}


def build(pg, screens, feeds, ports=None, offs=None, **o):
    ids = pg.evaluate(SHOW_JS, {'screens': screens, 'processors': 3, 'raster': [4400, 3000], **o})
    pg.wait_for_timeout(60)
    pg.evaluate(DATA_JS, [ids, ports or AS_ONE, [[f if isinstance(f, list) else [f, 'A'] for f in feed] for feed in feeds], offs])
    return ids


def own(pg, box, number):
    assert pg.evaluate(OWN_JS, [box, number])
    pg.wait_for_timeout(40)


def chain(pg, a, b):
    assert pg.evaluate(CHAIN_JS, [a, b])
    pg.wait_for_timeout(40)


def items(pg):
    check(pg)
    return {i['id']: i for i in pg.evaluate(PLAN_JS, [None, None])['items']}


def one_row(got, edge='top'):
    assert {i['edge'] for i in got.values()} == {edge}, {k: (i['edge'], i['rects']) for k, i in got.items()}
    assert len({round(r[1], 1) for i in got.values() for r in i['rects']}) == 1, 'one row'


def columns(x1, x2, back, total=4400):
    return [total - x2, total - x1] if back else [x1, x2]


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_powering_and_chaining_never_moves_the_row(page, back):
    """A box, one chained to it, a third, that undone, the third on a circuit
    of its own feeding the third member, a fourth chained to it: one row over
    the top at every step, each chain over the columns its first box feeds."""
    pg, errors = page
    a, b, c, d = build(pg, three(), [[1], [2], [5], [3]], back=[1] if back else [])[:4]
    left, right = columns(800, 1200, back), columns(2400, 3000, back)

    def look(**chains):
        got = items(pg)
        assert {k: len(i['rects']) for k, i in got.items()} == {ids: n for ids, n in chains.values()}
        one_row(got)
        for i, (x1, x2) in [(got[a], left)] + ([(got[c], right)] if c in got else []):
            assert over(i['span']) == pytest.approx([x1, x2], abs=20), i
            assert x1 < i['feed'][0] < x2, i
            assert i['rects'][0][0] < i['feed'][0] < i['rects'][0][0] + i['rects'][0][2], 'from its own tag'
            assert i['rects'][0][1] + i['rects'][0][3] < 800 and i['feed'][1] == pytest.approx(800), 'over the wall'
            assert i['apart'] == []
        return got

    own(pg, a, 1)
    look(one=(a, 1))
    chain(pg, a, b)
    two = look(one=(a, 2))
    chain(pg, b, c)
    look(one=(a, 3))
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(120)
    assert look(one=(a, 2)) == two, 'as it was'
    own(pg, c, 2)
    got = look(one=(a, 2), other=(c, 1))
    assert got[a]['rects'] == two[a]['rects'], 'the first chain has not moved'
    chain(pg, c, d)
    got = look(one=(a, 2), other=(c, 2))
    assert got[a]['rects'] == two[a]['rects']
    assert not errors


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_a_line_runs_over_the_seam(page, back):
    """A box whose ports feed the end of one member and the start of the next,
    and one run that crosses a seam: the line is one, over both."""
    pg, errors = page
    seam = {'A': [['A', 0, 2], ['A', 2, 4], ['B', 0, 2], ['B', 2, 4], ['C', 0, 3]]}
    a, b = build(pg, three(), [[2, 3], [4, 5]], ports=seam, back=[1] if back else [])[:2]
    own(pg, a, 1)
    own(pg, b, 2)
    got = items(pg)
    one_row(got)
    assert over(got[a]['span']) == pytest.approx(columns(1200, 2000, back), abs=20)
    assert over(got[b]['span']) == pytest.approx(columns(2000, 3000, back), abs=20)
    assert [i['apart'] for i in got.values()] == [[], []]
    pg.evaluate("""() => { const l = window.app.project.layers[0], p = l.customPortPaths;
        l.customPortPaths = { ...p, 1: [...p[2], ...p[3]] }; window.app.__fed.forEach((v, k) => { if (v[0].port === 2) v.splice(0, 2, { ...v[0], port: 1 }); });
        window.canvasRenderer.render(); }""")
    assert over(items(pg)[a]['span']) == pytest.approx(columns(1200, 2000, back), abs=20)
    assert not errors


def test_members_with_data_of_their_own(page):
    """Each member's ports are its own: a box on the first two has one line
    over both; one on the first and the third, with another box on the one
    between, has a line in two parts, none of it over the second."""
    pg, errors = page
    ports = {n: [[n, 0, k]] for n, k in (('A', 4), ('B', 4), ('C', 3))}
    a, b = build(pg, three(), [[[1, 'A'], [1, 'B']], [[1, 'C']]], ports=ports)[:2]
    own(pg, a, 1)
    own(pg, b, 2)
    got = items(pg)
    one_row(got)
    assert over(got[a]['span']) == pytest.approx([800, 2400], abs=20) and got[a]['apart'] == []
    assert over(got[b]['span']) == pytest.approx([2400, 3000], abs=20)
    a, b = build(pg, three(), [[[1, 'A'], [1, 'C']], [[1, 'B']]], ports=ports)[:2]
    own(pg, a, 1)
    own(pg, b, 2)
    got = items(pg)
    one_row(got)
    assert over(got[a]['span']) == pytest.approx([800, 1600], abs=20)
    assert [over(s) for s in got[a]['apart']] == [pytest.approx([2400, 3000], abs=20)]
    assert over(got[b]['span']) == pytest.approx([1600, 2400], abs=20)
    assert not errors


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', ['a gap', 'a step'])
def test_members_that_do_not_meet(page, case, back):
    """The third member stands apart from the first two, or lower: the box
    that feeds it is over that member alone, and powering it leaves the tags
    over the others where they were."""
    pg, errors = page
    screens = three()
    screens[2].update({'a gap': {'x': 2700}, 'a step': {'y': 1200}}[case])
    a, b, c = build(pg, screens, [[1], [3], [5]], back=[1] if back else [])[:3]
    own(pg, a, 1)
    own(pg, b, 2)
    before = items(pg)
    one_row(before)
    own(pg, c, 3)
    got = items(pg)
    assert {k: got[k]['rects'] for k in (a, b)} == {k: before[k]['rects'] for k in (a, b)}
    x, y = screens[2]['x'], screens[2]['y']
    x1, x2 = columns(x, x + 600, back)
    i = got[c]
    assert i['edge'] == 'top' and over(i['span']) == pytest.approx([x1, x2], abs=20), i
    assert i['feed'][1] == pytest.approx(y) and x1 < i['feed'][0] < x2, i
    (r,) = i['rects']
    assert x1 - 1 <= r[0] and r[0] + r[2] <= x2 + 1 and r[1] + r[3] < y, i
    assert not errors


def test_members_of_uneven_heights(page):
    """Their tops on one line, the second two rows shorter: one row over the
    top of all three."""
    pg, errors = page
    screens = three()
    screens[1]['rows'] = 3
    a, b = build(pg, screens, [[1], [5]])[:2]
    own(pg, a, 1)
    own(pg, b, 2)
    got = items(pg)
    one_row(got)
    assert over(got[b]['span']) == pytest.approx([2400, 3000], abs=20)
    assert not errors


@pytest.mark.parametrize('turn', [90, 180, 270])
def test_turned_members(page, turn):
    """Square members, each turned where it stands: still one wall, a tag
    over the member its box feeds."""
    pg, errors = page
    side = {'size': 30, 'ways': 2, 'group': 'g', 'turn': turn}
    screens = [wall(n, 5, 5, 800 + i * 1000, 800, **side) for i, n in enumerate('ABC')]
    ports = {'A': [['A', 0, 5], ['B', 0, 5], ['C', 0, 5]]}
    a, b, c = build(pg, screens, [[1], [2], [3]], ports=ports)[:3]
    own(pg, a, 1)
    before = items(pg)
    own(pg, c, 2)
    chain(pg, c, b)
    got = items(pg)
    one_row(got)
    assert got[a]['rects'] == before[a]['rects']
    for i, x in ((got[a], 800), (got[c], 2800)):
        assert x - 1 <= i['span'][0] < i['span'][2] <= x + 1001 and x < i['feed'][0] < x + 1000, i
    assert not errors


def test_the_show_look_places_count(page):
    """The Power map draws a group where the Show Look puts it: members
    apart on the Pixel Map and side by side in the Show Look are one wall,
    and those pulled apart in the Show Look are not."""
    pg, errors = page
    apart = three()
    for i, s in enumerate(apart):
        s.update(x=200 + i * 1100, y=200 + i * 300)
    a, b = build(pg, apart, [[1], [5]], offs={'A': [800, 800], 'B': [1600, 800], 'C': [2400, 800]})[:2]
    own(pg, a, 1)
    own(pg, b, 2)
    got = items(pg)
    one_row(got)
    assert over(got[b]['span']) == pytest.approx([2400, 3000], abs=20)
    a, b = build(pg, three(), [[1], [5]], offs={'C': [2900, 1500]})[:2]
    own(pg, a, 1)
    own(pg, b, 2)
    got = items(pg)
    assert got[a]['feed'][1] == pytest.approx(800) and got[b]['feed'][1] == pytest.approx(1500)
    assert over(got[b]['span']) == pytest.approx([2900, 3500], abs=20)
    assert not errors


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_more_boxes_than_a_row_holds(page, back):
    """Two boxes on each outer column of two members, eight in all, their
    lettering far wider than a column: they go a row further out over their
    own member, none of them to another edge."""
    pg, errors = page
    side = {'size': 80, 'ways': 2, 'group': 'g'}
    screens = [wall('A', 13, 5, 0, 800, **side), wall('B', 12, 5, 2600, 800, **side)]
    ports = {'A': [['A', 0, 1], ['A', 12, 13], ['B', 0, 1], ['B', 11, 12]]}
    ids = build(pg, screens, [[1], [2], [1], [2], [3], [4], [3], [4]], ports=ports, raster=[5000, 3000],
                back=[1] if back else [], outputs=[{'id': 'r1', 'connector': 'soca', 'count': 8, 'coupling': 'll', 'breakerA': 20}])
    for n, i in enumerate(ids[:8]):
        own(pg, i, n + 1)
    got = items(pg)
    assert {i['edge'] for i in got.values()} == {'top'}, {k: i['edge'] for k, i in got.items()}
    assert not errors


def test_boxes_on_circuits_are_as_they_were(page):
    """Boxes at a circuit's end and start on the same wall: not one of them
    is anywhere else for the group being one wall."""
    pg, errors = page
    ids = build(pg, three(), [[1], [3], [5]])
    pg.evaluate("""([a, b]) => { const app = window.app, l = app.project.layers.map(x => x.id);
        app.setBoxPower(a, { kind: 'end', layerId: l[0], circuit: 1 });
        app.setBoxPower(b, { kind: 'start', layerId: l[0], circuit: 2 }); }""", ids[:2])
    now = pg.evaluate(PLAN_JS, [None, None])
    pg.evaluate("() => { window.canvasRenderer._boxPowerRuns = () => {}; }")
    try:
        was = pg.evaluate(PLAN_JS, [None, None])
    finally:
        pg.evaluate("() => { delete window.canvasRenderer._boxPowerRuns; window.canvasRenderer.render(); }")
    assert len(now['items']) == 2 and now == was
    assert not errors


BINDER_JS = """(by) => {
    const app = window.app, R = Object.getPrototypeOf(window.canvasRenderer), seen = new Map();
    const g = app.project.groups[0];
    g.nameDisplayByView = { power: by, 'data-flow': by };
    const real = R._planBoxPower;
    let sheet = null;
    R._planBoxPower = function (layers, f) { const r = real.call(this, layers, f);
        if (sheet !== null && !this.boxPowerOff) seen.set(sheet, { only: this.boxPowerOnly ? [...this.boxPowerOnly] : null,
            items: this._boxPowerPlan ? this._boxPowerPlan.items.map(i => ({ id: i.p.head.box.id, edge: i.edge, span: i.spanLine, feed: i.feed,
                rects: i.rects.map(q => [q.x, q.y, q.w, q.h]) })) : [] });
        return r; };
    try {
        const opts = { ...app.readBinderOptions(), mode: 'full', sides: { power: true, data: false } };
        app.planBinder(opts).forEach((p, i) => { sheet = i; app.renderBinderPage(opts, i); });
    } finally { R._planBoxPower = real; }
    return [...seen.values()];
}"""


def test_the_binders_sheets(page):
    """The group's own sheet has the whole row; printed screen by screen,
    each sheet has the boxes that feed that member, over its own columns."""
    pg, errors = page
    a, b, c = build(pg, three(), [[1], [5], [3]])[:3]
    own(pg, a, 1)
    own(pg, b, 2)
    own(pg, c, 3)
    where = {a: [800, 1200], b: [2400, 3000], c: [1600, 2000]}
    sheets = [s for s in pg.evaluate(BINDER_JS, 'group') if s['only'] is None and len(s['items']) == 3]
    assert sheets
    for s in sheets:
        got = {i['id']: i for i in s['items']}
        one_row(got)
        for k, span in where.items():
            assert over(got[k]['span']) == pytest.approx(span, abs=20), s
    layers = pg.evaluate("() => window.app.project.layers.map(l => l.id)")
    got = {s['only'][0]: s['items'] for s in pg.evaluate(BINDER_JS, 'screens') if s['only']}
    assert set(got) == set(layers), got
    for layer, box in zip(layers, (a, c, b)):
        (i,) = got[layer]
        assert i['id'] == box and i['edge'] == 'top' and over(i['span']) == pytest.approx(where[box], abs=20), i
    assert not errors


@pytest.mark.parametrize('format', ['png', 'svg'])
def test_an_export_holds_the_row(page, format):
    """The wall fills its raster: the picture grows upward for the row, no
    wider, and every tag is inside it."""
    pg, errors = page
    side = {'size': 30, 'ways': 2, 'group': 'g'}
    screens = [wall('A', 4, 5, 0, 0, **side), wall('B', 4, 5, 800, 0, **side), wall('C', 3, 5, 1600, 0, **side)]
    a, b, c = build(pg, screens, [[1], [2], [5]], raster=[2200, 1000])[:3]
    own(pg, a, 1)
    chain(pg, a, b)
    own(pg, c, 2)
    (got,) = pg.evaluate(EXPORT_JS, [format, ['c1']])
    assert got['size'][0] == 2200 and got['size'][1] > 1040 and len(got['seen']) == 3, got
    for x, y, w, h in got['seen']:
        assert x >= 0 and y >= 0 and x + w <= got['size'][0] and y + h <= got['size'][1], (x, y, w, h, got['size'])
    assert len({round(q[1]) for q in got['seen']}) == 1
    assert not errors

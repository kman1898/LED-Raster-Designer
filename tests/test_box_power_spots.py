"""Where a powered breakout box's tag stands on the power map (owner,
2026-12-16; canvas-power.js _planBoxPower, _boxPowerOnPanels, _boxPowerRow,
_boxPowerSpans).

  * AT THE END OF A RUN, on the panel whose power out it takes: "the bottom
    circuit ones can be on top of the port too to be more obvious where it
    goes". Centered on the panel, inside the wall, "XD" over its name, its
    cable under that where Show Cable Tags is on. It covers its own run's
    last arrow and nothing else: no disc, no cable or 2fer tag, no name, no
    other box, no other run. Where that cannot be it goes outside the wall
    on a line, as it did. The boxes chained off it stand outside.
  * ON A FREE CIRCUIT, right over the wall: "XD USR A" over "VX3-2", a
    chained box "XD USR C" over "from A", one row of them, each chain near
    what its first box sends data to, with a line down to the wall's edge and
    one along the edge over those columns: all of them where the ports enter
    along the top or the bottom, the one they enter by where they come in
    from a side. A box that feeds several screens standing side by side has
    them all for its wall (_boxPowerRuns).
  * The binder can open the gap for its column ruler (`boxTagGap`) and say
    where its numbers stand (`boxTagClear`): no line passes through one.

Read off the map's own label registry and its plan, in page units: what is
tested is what was drawn.
"""

import itertools

import pytest

from conftest import open_app
from test_box_power_runs import QUIET, SHOW_JS, across, col
from test_box_power_tags import EXPORT_JS, MAP_JS, POWER_JS, check, wall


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


# What each box feeds, by its place in the list of chains: [[port, back], ...]
# on its home screen, [port, back, screen] on another (the ports are the screen's own, as its data map runs
# them); and the cables' lengths.
DRESS_JS = """([spots, ids, cables]) => {
    const app = window.app;
    if (!app.__ports) { app.__ports = app.boxPowerDataPorts;
        app.boxPowerDataPorts = function (b) { return (this.__feeds && this.__feeds.get(b.id)) || []; }; }
    app.__feeds = new Map();
    let k = 0;
    for (const [s, n, feeds] of spots) {
        if (feeds) { const l = app.project.layers.find(x => x.name === s.home);
            app.__feeds.set(ids[k], feeds.map(([port, back, on]) => ({ port, back: !!back,
                layerId: on ? app.project.layers.find(x => x.name === on).id : l.id }))); }
        k += n;
    }
    // (a port a row, left to right: the ports come in at the wall's left,
    // and their far ends, what a backup feeds, are at its right)
    app.project.layers.forEach(l => { l.showPowerCableTags = !!cables; l.flowPattern = 'custom'; l.customPortPaths = {};
        for (let r = 0; r < l.rows; r++) l.customPortPaths[r + 1] = Array.from({ length: l.columns }, (_, c) => ({ row: r, col: c })); });
    if (cables) for (const q of app.boxPowerPlacements()) for (const e of q.chain) app.setBoxPowerCable(e.box.id, { ft: cables });
    window.canvasRenderer.fitToView(true);
    window.canvasRenderer.render();
}"""

PLAN_JS = """([gap, clear]) => {
    const r = window.canvasRenderer;
    r.boxTagGap = gap || null; r.boxTagClear = clear || null;
    try { r.render(); } finally { r.boxTagGap = null; r.boxTagClear = null; }
    const plan = r._boxPowerPlan;
    const of = (q) => [q.x, q.y, q.w, q.h];
    const out = plan.items.map(i => ({ id: i.p.head.box.id, kind: i.p.at.kind, on: !!i.on, edge: i.edge, size: i.size,
        rows: i.came.rows, off: i.came.off, pills: i.pills.map(q => q.lines), rects: i.rects.map(of), feed: i.feed || null,
        span: i.spanLine || null, apart: i.spansApart || [], links: i.links || [], wall: of(i.f.wall),
        panel: i.panel ? of(i.f.rect(i.panel)) : null }));
    const b = plan.bounds;
    r.render();
    return { items: out, bounds: [b.x, b.y, b.w, b.h] };
}"""


def lay(pg, screens, spots, cables=None, **o):
    ids = pg.evaluate(SHOW_JS, {'screens': screens, 'processors': 5, **o})
    pg.wait_for_timeout(60)
    pg.evaluate(POWER_JS, [ids, [s[:2] for s in spots]])
    pg.evaluate(DRESS_JS, [spots, ids, cables])
    pg.wait_for_timeout(40)
    return ids


def plan(pg, gap=None, clear=None):
    return pg.evaluate(PLAN_JS, [gap, clear])


def mid(r):
    return r[0] + r[2] / 2, r[1] + r[3] / 2


def end(screen, circuit, n=1, **o):
    return [{'screen': screen, 'at': 'end', 'circuit': circuit, **o}, n]


def free(home, number, tail, n, *feeds):
    return [{'home': home, 'number': number, 'tail': tail}, n, [list(f) for f in feeds]]


# -- at the end of a run -------------------------------------------------------

@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_the_box_at_the_end_stands_on_its_panel(page, back):
    """Circuits of two columns, a box at the end of two of them: its tag is
    centered on the run's last panel, its model over its name, inside the
    wall, with no line to it, and the right-click lands on it."""
    pg, errors = page
    lay(pg, [wall('A', 8, 6, 800, 800, size=78, ways=2)], [end('A', 1), end('A', 3)], back=[1] if back else [])
    got = check(pg)
    items = plan(pg)['items']
    assert [i['on'] for i in items] == [True, True]
    for i in items:
        (r,), p, w = i['rects'], i['panel'], i['wall']
        assert i['pills'] == [['XD', i['pills'][0][1]]] and i['pills'][0][1].startswith('P1 '), i
        assert mid(r)[0] == pytest.approx(mid(p)[0], abs=0.5) and abs(mid(r)[1] - mid(p)[1]) < 12, (r, p)
        assert p[1] + p[3] == pytest.approx(w[1] + w[3]), 'the foot of the wall'
        assert r[0] >= w[0] and r[1] >= w[1] and r[0] + r[2] <= w[0] + w[2] and r[1] + r[3] <= w[1] + w[3]
        assert i['feed'] is None and i['span'] is None and i['links'] == []
        # within its own column but for the box's own sides
        assert r[2] < p[2] * 1.3
    assert len(got['hits']) == 2 and not errors


def test_its_cable_goes_under_its_name(page):
    """With Show Cable Tags on and a length typed: a line more, or two where
    one would reach over the runs beside it."""
    pg, errors = page
    for size, want in ((24, ['XD P1 A', "50' TRUE1"]), (78, ['XD P1 A', "50'", 'TRUE1'])):
        lay(pg, [wall('A', 8, 6, 800, 800, size=size, ways=2)], [end('A', 2)], cables='50')
        check(pg)
        (i,) = plan(pg)['items']
        assert i['on'] and i['pills'][0] == want, (size, i)
    assert not errors


def test_a_chain_off_it_stands_outside(page):
    """The first box on the panel, the others past the wall's edge, on a
    line from it, each naming the one it is fed from."""
    pg, errors = page
    lay(pg, [wall('A', 8, 6, 800, 800, size=60, ways=2)], [end('A', 2, 3)])
    check(pg)
    (i,) = plan(pg)['items']
    foot = i['wall'][1] + i['wall'][3]
    assert i['on'] and len(i['rects']) == 3
    assert i['rects'][0][1] + i['rects'][0][3] <= foot
    assert all(r[1] > foot for r in i['rects'][1:]) and i['rects'][1][1] == i['rects'][2][1]
    assert i['pills'][1:] == [['XD P1 B', 'from A'], ['XD P1 C', 'from B']]
    x1, y1, x2, y2 = i['feed']
    assert x1 == x2 == pytest.approx(mid(i['panel'])[0]) and y2 == pytest.approx(i['rects'][1][1])
    assert len(i['links']) == 1
    assert not errors


def test_no_room_on_the_panel(page):
    """Lettering far bigger than the cabinets: the tag would cover the runs
    beside it, so it goes outside on its line, one line of text, as it did."""
    pg, errors = page
    lay(pg, [wall('A', 8, 6, 800, 800, cw=60, size=50, paths=[col(c, 6) for c in range(8)])], [end('A', 3)])
    (i,) = plan(pg)['items']
    assert not i['on'] and i['pills'] == [['XD P1 A']] and i['feed']
    assert i['rects'][0][1] > i['wall'][1] + i['wall'][3]
    check(pg, lines=False)
    assert not errors


def up(c, rows):
    return col(c, rows)[::-1]


ENDS = {
    'one-column runs side by side': ([wall('A', 6, 5, 800, 800, size=60, paths=[col(c, 5) for c in range(6)])],
                                     [end('A', n) for n in range(1, 7)]),
    'runs that end at the top': ([wall('A', 6, 5, 800, 800, size=60, paths=[up(c, 5) for c in range(6)])],
                                 [end('A', n) for n in range(1, 7)]),
    'runs that end at the right': ([wall('A', 6, 5, 800, 800, size=60, paths=[across(r, 6) for r in range(5)])],
                                   [end('A', n) for n in range(1, 6)]),
    'runs that end at the left': ([wall('A', 6, 5, 800, 800, size=60, paths=[across(r, 6)[::-1] for r in range(5)])],
                                  [end('A', n) for n in range(1, 6)]),
    '3fers': ([wall('A', 9, 5, 800, 800, size=60, paths=[col(c, 5) for c in range(9)],
                    merge=[[1, 2, 3], [4, 5, 6], [7, 8, 9]])],
              [end('A', n, panel=[4, c]) for n, c in ((1, 0), (1, 1), (1, 2), (4, 4), (7, 8))]),
    'a run back up beside itself': ([wall('A', 6, 5, 800, 800, size=40,
                                          paths=[col(0, 5) + up(1, 5), col(2, 5) + up(3, 5), col(4, 5) + up(5, 5)])],
                                    [end('A', n) for n in (1, 2, 3)]),
    'chains side by side': ([wall('A', 8, 5, 800, 800, size=48, paths=[col(c, 5) for c in range(8)])],
                            [end('A', n, 2) for n in (2, 3, 5, 6)]),
    'turned a quarter': ([wall('A', 6, 5, 1400, 1400, size=60, turn=90, paths=[col(c, 5) for c in range(6)])],
                         [end('A', n) for n in (1, 3, 6)]),
    'turned halfway': ([wall('A', 6, 5, 1400, 1400, size=60, turn=180, paths=[col(c, 5) for c in range(6)])],
                       [end('A', n) for n in (1, 3, 6)]),
    'walls stacked': ([wall('A', 6, 4, 800, 800, size=60, ways=2), wall('B', 6, 4, 800, 1600, size=60, ways=2)],
                      [end('A', 1), end('A', 2), end('B', 1), end('B', 3)]),
}


@pytest.mark.parametrize('cables', [None, '25'], ids=['no lengths', 'lengths'])
@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', list(ENDS))
def test_end_tags_cover_nothing(page, case, back, cables):
    """Every way a run can end: each tag on its own panel, and none over a
    disc, a cable tag, a name, another box or another run. (With a cable on
    every one of them the lettering is smaller: bigger than that, a tag with
    no room on its panel goes outside, test_no_room_on_the_panel.)"""
    pg, errors = page
    screens, spots = ENDS[case]
    screens = [{**s, 'size': min(s['size'], 40) if cables else s['size']} for s in screens]
    lay(pg, screens, spots, cables=cables, back=[1] if back else [])
    check(pg)
    items = plan(pg)['items']
    for i in items:
        assert i['on'], (case, i)
        r, p = i['rects'][0], i['panel']
        assert r[0] < mid(p)[0] < r[0] + r[2] and r[1] < mid(p)[1] < r[1] + r[3], 'on its panel'
    for a, b in itertools.combinations(items, 2):
        assert a['panel'] != b['panel']
    # and off every run but its own, by more than a sliver of its arrows
    segs = pg.evaluate("""() => { const r = window.canvasRenderer; r.startLabelProbe(); r.render(); r.endLabelProbe();
        const frames = new Map(); const f = (l) => frames.get(l) || frames.set(l, r._boxPageFrame(l)).get(l);
        return r._boxPowerInk(f).lines.map(l => [...l.at, l.w]); }""")
    assert segs
    for i in items:
        x, y, w, h = i['rects'][0]
        px, py = mid(i['panel'])
        for x1, y1, x2, y2, lw in segs:
            own = (abs(x1 - px) < 2 and abs(x2 - px) < 2) or (abs(y1 - py) < 2 and abs(y2 - py) < 2)
            if case == 'a run back up beside itself' or own:
                continue
            assert not (min(x1, x2) < x + w + lw * 0.5 and max(x1, x2) > x - lw * 0.5
                        and min(y1, y2) < y + h + lw * 0.5 and max(y1, y2) > y - lw * 0.5), (case, i, (x1, y1, x2, y2))
    assert not errors


def test_a_box_at_the_end_of_a_run_over_the_seam(page):
    """A grouped wall's run from one member to the next, drawn after both:
    the tag is on its last panel, on the other member, over the run."""
    pg, errors = page
    a = wall('A', 4, 4, 800, 800, size=48, group='g', paths=[[[r, 3] for r in range(4)] + [[3, 0, 2], [2, 0, 2]], col(0, 4)])
    b = wall('B', 4, 4, 1600, 800, size=48, group='g', paths=[col(2, 4)])
    for back in ([], [1]):
        lay(pg, [a, b], [end('A', 1, on='B', panel=[2, 0]), end('A', 2), end('B', 1)], back=back)
        check(pg)
        items = plan(pg)['items']
        assert [i['on'] for i in items] == [True] * 3, items
    assert not errors


COLUMNS_JS = """(n) => {
    // the first screen's data in n ports side by side, each down its columns
    // from the top
    const l = window.app.project.layers[0], each = l.columns / n;
    l.customPortPaths = {};
    for (let p = 0; p < n; p++) { const run = [];
        for (let c = p * each; c < (p + 1) * each; c++) for (let r = 0; r < l.rows; r++) {
            run.push({ row: (c - p * each) % 2 ? l.rows - 1 - r : r, col: c });
        }
        l.customPortPaths[p + 1] = run; }
    window.canvasRenderer.render();
}"""


# -- on a free circuit ---------------------------------------------------------

def usc(**o):
    """The group wall it was drawn for: two members side by side, two chains
    of two boxes over each, all fed from the sides."""
    side = {'rows': 14, 'size': 70, 'ways': 2, 'group': 'g', **o}
    return [wall('SR', 13, y=800, x=400, **side), wall('SL', 12, y=800, x=3000, **side)]


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_four_chains_in_one_row(page, back):
    """Each chain's first tag over the column its ports enter by, the rest
    running away from its neighbor's, every tag two lines, all in one row
    right over the wall."""
    pg, errors = page
    # rows 1, 3, 5 enter at the left, 2, 4, 6 (fed back) at the right
    spots = [free('SR', 1, 2, 2, (1,), (2,)), free('SR', 2, 2, 2, (1, True), (2, True)),
             free('SL', 2, 4, 2, (1,), (2,)), free('SL', 3, 3, 2, (1, True), (2, True))]
    lay(pg, usc(), spots, back=[1] if back else [], raster=[6000, 4000])
    check(pg)
    items = plan(pg)['items']
    assert [i['pills'] for i in items] == [[['XD P1 A', 'D1-2'], ['XD P1 B', 'from A']], [['XD P1 C', 'D2-2'], ['XD P1 D', 'from C']],
                                           [['XD P2 A', 'D2-4'], ['XD P2 B', 'from A']], [['XD P2 C', 'D3-3'], ['XD P2 D', 'from C']]]
    assert {i['edge'] for i in items} == {'top'} and {i['rows'] for i in items} == {1}
    assert len({round(r[1], 1) for i in items for r in i['rects']}) == 1, 'one row'
    for i, at_left in zip(items, (True, False, True, False)):
        x0, _, w, _ = i['wall']
        at_left = at_left != back
        column = (x0, x0 + 200) if at_left else (x0 + w - 200, x0 + w)
        up_, span = i['feed'], i['span']
        assert up_[0] == up_[2] and column[0] < up_[0] < column[1], (i, column)
        assert column[0] <= span[0] < span[2] <= column[1], (i, column)
        first, second = i['rects']
        assert first[0] < up_[0] < first[0] + first[2]
        # away from the line: into its own wall
        assert (second[0] > first[0]) == at_left
        assert i['off'] < i['size'], 'right over the wall'
        assert first[1] + first[3] == pytest.approx(up_[3]) and up_[1] == pytest.approx(i['wall'][1])
        assert len(i['links']) == 1
    assert not errors


def test_a_line_over_every_column_it_feeds(page):
    """Ports that enter along the top: the line runs over all the columns
    their runs take, and the tag stands over the middle of it; its cable is
    a third line."""
    pg, errors = page
    screens = [wall('A', 18, 6, 400, 800, size=78, ways=2)]
    lay(pg, screens, [free('A', 1, 6, 1, (1,), (2,)), free('A', 2, 5, 1, (3,), (4,))], cables='50', raster=[6000, 4000])
    pg.evaluate("""() => { const a = window.app, l = a.project.layers[0];
        // four ports of columns, 1 to 9 and 10 to 18, down from the top
        l.customPortPaths = {};
        [[0, 5], [5, 9], [9, 14], [14, 18]].forEach(([c1, c2], n) => { const run = [];
            for (let c = c1; c < c2; c++) for (let r = 0; r < 6; r++) run.push({ row: (c - c1) % 2 ? 5 - r : r, col: c });
            l.customPortPaths[n + 1] = run; });
        window.canvasRenderer.render(); }""")
    check(pg)
    a, b = plan(pg)['items']
    assert a['pills'] == [['XD P1 A', 'D1-6', "50' TRUE1"]] and b['pills'] == [['XD P1 B', 'D2-5', "50' TRUE1"]]
    for i, (x1, x2) in ((a, (400, 2200)), (b, (2200, 4000))):
        assert i['span'][0] == pytest.approx(x1, abs=20) and i['span'][2] == pytest.approx(x2, abs=20), i
        assert mid(i['rects'][0])[0] == pytest.approx((x1 + x2) / 2, abs=1)
        assert 0 < i['wall'][1] - i['span'][1] < i['size'] * 0.3, 'on the edge, off the cabinets'
    assert a['span'][2] < b['span'][0]
    assert not errors


def test_two_boxes_on_the_same_columns(page):
    """A primary and a backup on one wall's columns: a line down from each,
    apart, and one line along the edge between them."""
    pg, errors = page
    lay(pg, [wall('A', 12, 6, 400, 800, size=60, ways=2)], [free('A', 1, 6, 2, (1,), (2,)), free('A', 2, 5, 2, (1,), (2,))])
    # (two ports, each six columns down from the top)
    pg.evaluate(COLUMNS_JS, 2)
    check(pg)
    a, b = plan(pg)['items']
    assert a['rects'][0][1] == b['rects'][0][1]
    assert abs(a['feed'][0] - b['feed'][0]) >= a['size'] * 0.4
    assert sum(1 for i in (a, b) if i['span']) == 1
    assert not errors


def test_a_box_that_feeds_nothing_here_has_no_line(page):
    pg, errors = page
    lay(pg, [wall('A', 12, 6, 400, 800, size=60, ways=2)], [free('A', 1, 6, 2)])
    check(pg)
    (i,) = plan(pg)['items']
    assert i['feed'] is None and i['span'] is None and i['pills'][0] == ['XD P1 A', 'D1-6']
    assert i['off'] < i['size']
    assert not errors


def test_a_second_row_only_when_one_cannot_hold_them(page):
    """Four chains over a wall wide enough for two: two rows, every line down
    clear of the tags under it. On a wall wide enough, one."""
    pg, errors = page
    spots = [free('A', 1, 5, 2, (1,)), free('A', 1, 6, 2, (2,)), free('A', 2, 1, 2, (3,)), free('A', 2, 2, 2, (4,))]
    for cols, rows in ((8, 2), (20, 1)):
        lay(pg, [wall('A', cols, 6, 400, 1200, size=60, ways=2)], spots, raster=[6000, 4000])
        pg.evaluate(COLUMNS_JS, 4)
        check(pg)
        items = plan(pg)['items']
        assert len({round(r[1]) for i in items for r in i['rects']}) == rows, (cols, items)
    assert not errors


# -- a box over several screens side by side ------------------------------------

@pytest.mark.parametrize('kind', ['screen', 'group'])
def test_a_centered_chain_reads_from_the_right_behind(page, kind):
    """A box that feeds a whole wall, two more chained to it, over its
    middle: from the left in front, from the right behind (the rear is the
    front seen from behind), on one screen and on a group alike."""
    pg, errors = page
    side = {'size': 36, 'ways': 2, **({'group': 'g'} if kind == 'group' else {})}
    screens = [wall('A', 8, 6, 800, 800, **side), *([wall('B', 8, 6, 2400, 800, **side)] if kind == 'group' else [])]
    way = []
    for back in (False, True):
        lay(pg, screens, [free('A', 1, 6, 3, (1,))], back=[1] if back else [])
        pg.evaluate(SNAKE_JS)
        check(pg)
        (i,) = plan(pg)['items']
        xs = [r[0] for r in i['rects']]
        assert i['edge'] == 'top' and len({r[1] for r in i['rects']}) == 1, i
        assert (min(xs) + max(r[0] + r[2] for r in i['rects'])) / 2 == pytest.approx(i['wall'][0] + 800, abs=1), i
        way.append(xs == sorted(xs))
    assert way == [True, False]
    assert not errors


# every screen's data in one port, up its first column from the foot, down the
# next and so on, drawn again
SNAKE_JS = """() => {
    for (const l of window.app.project.layers) l.customPortPaths = { 1: Array.from({ length: l.columns * l.rows }, (_, i) => {
        const col = Math.floor(i / l.rows), k = i % l.rows;
        return { row: col % 2 ? k : l.rows - 1 - k, col }; }) };
    window.canvasRenderer.fitToView(true);
    window.canvasRenderer.render();
}"""


def four(**o):
    """Four screens of two columns side by side, no group, as one wall."""
    return [wall(n, 2, 6, 800 + i * 400, 800, **{'size': 60, 'ways': 2, **o}) for i, n in enumerate('ABCD')]


def on(*names):
    """Port 1 of each of these screens."""
    return [(1, False, n) for n in names]


def over(span):
    """A line along the top as the columns it starts and ends at, in halves."""
    return [round(span[0]), round(span[2])]


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_a_box_on_four_screens_side_by_side(page, back):
    """One box feeds all four, a second chained to it: both tags in one row
    over the middle of the four, where they used to stack over the first,
    and the line along the edge over all eight columns. From behind it reads
    from the right, as the front does from the left."""
    pg, errors = page
    lay(pg, four(), [free('A', 1, 6, 2, *on('A', 'B', 'C', 'D'))], back=[1] if back else [])
    pg.evaluate(SNAKE_JS)
    check(pg)
    (i,) = plan(pg)['items']
    x1 = min(i['wall'][0], i['wall'][0] - (1200 if back else 0))
    assert i['edge'] == 'top' and i['rows'] == 1 and i['off'] < i['size'], i
    assert i['rects'][0][1] == i['rects'][1][1] and len(i['links']) == 1, 'side by side'
    assert (i['rects'][1][0] > i['rects'][0][0]) != back
    left = min(r[0] for r in i['rects'])
    right = max(r[0] + r[2] for r in i['rects'])
    assert (left + right) / 2 == pytest.approx(x1 + 800, abs=1), 'over the middle'
    assert over(i['span']) == pytest.approx([x1, x1 + 1600], abs=20)
    assert i['apart'] == []
    assert not errors


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_the_boxes_of_a_run_share_one_row(page, back):
    """One box on the first two screens, another on the last two, two chained
    on each; and one on each of the four beside one that feeds them all. No
    tag over another, and each line over its own screens."""
    pg, errors = page
    side = {'back': [1] if back else []}
    lay(pg, four(), [free('A', 1, 5, 2, *on('A', 'B')), free('C', 1, 6, 2, *on('C', 'D'))], **side)
    pg.evaluate(SNAKE_JS)
    check(pg)
    a, c = plan(pg)['items']
    assert len({round(r[1], 1) for i in (a, c) for r in i['rects']}) == 1, 'one row'
    for i in (a, c):
        x1 = i['wall'][0] - (400 if back else 0)
        assert over(i['span']) == pytest.approx([x1, x1 + 800], abs=20), i
        assert x1 < i['feed'][0] < x1 + 800
    # a chain of three on each pair: it no longer has to stay over its own
    lay(pg, four(), [free('A', 1, 5, 1, *on('A', 'B', 'C')), free('D', 1, 6, 3, *on('D'))], **side)
    pg.evaluate(SNAKE_JS)
    check(pg)
    a, d = plan(pg)['items']
    assert a['rows'] == d['rows'] == 1 and len({round(r[1], 1) for r in d['rects']}) == 1, d
    assert over(a['span']) == pytest.approx([a['wall'][0] - (800 if back else 0), a['wall'][0] + (400 if back else 1200)], abs=20)
    assert over(d['span']) == pytest.approx([d['wall'][0], d['wall'][0] + 400], abs=20)
    assert not errors


def test_a_screen_fed_by_another_box_is_not_under_the_line(page):
    """One box on the first and the third screen, another on the second: the
    first box's line is in two parts, none of it over the second screen."""
    pg, errors = page
    lay(pg, four(), [free('A', 1, 5, 1, *on('A', 'C')), free('B', 1, 6, 1, *on('B'))])
    pg.evaluate(SNAKE_JS)
    check(pg)
    a, b = plan(pg)['items']
    assert over(a['span']) == pytest.approx([800, 1200], abs=20) and over(b['span']) == pytest.approx([1200, 1600], abs=20)
    assert [over(s) for s in a['apart']] == [pytest.approx([1600, 2000], abs=20)] and b['apart'] == []
    assert not errors


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', ['a gap', 'a step'])
def test_screens_that_do_not_meet(page, case, back):
    """Two screens of one box with a gap between them, or the second lower
    than the first: the tags stay over the first, and the second has a line
    of its own along its top."""
    pg, errors = page
    b = {'a gap': (1500, 800), 'a step': (1200, 1000)}[case]
    lay(pg, [wall('A', 2, 6, 800, 800, size=36, ways=2), wall('B', 2, 6, *b, size=36, ways=2)],
        [free('A', 1, 6, 2, *on('A', 'B'))], back=[1] if back else [])
    pg.evaluate(SNAKE_JS)
    check(pg)
    (i,) = plan(pg)['items']
    x, y, w, _ = i['wall']
    assert all(r[0] >= x - 1 and r[0] + r[2] <= x + w + 1 for r in i['rects']), i
    assert over(i['span']) == pytest.approx([x, x + w], abs=20)
    ((x1, y1, x2, y2),) = i['apart']
    bx = x + (b[0] - 800) * (-1 if back else 1)
    assert [x1, x2] == pytest.approx([bx, bx + 400], abs=20), i
    assert y1 == y2 and y1 - i['span'][1] == pytest.approx(b[1] - 800), i
    assert not errors


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_a_screen_on_the_canvas_beside_is_no_part_of_it(page, back):
    """The second screen stands right against the first, on the next canvas:
    the row stays over the first, and so does the line."""
    pg, errors = page
    lay(pg, [wall('A', 2, 6, 3600, 800, size=36, ways=2), wall('B', 2, 6, 0, 800, size=36, ways=2, canvas=2)],
        [free('A', 1, 6, 2, *on('A', 'B'))], canvases=2, back=[1, 2] if back else [])
    pg.evaluate(SNAKE_JS)
    check(pg)
    (i,) = plan(pg)['items']
    x, _, w, _ = i['wall']
    assert all(r[0] >= x - 1 and r[0] + r[2] <= x + w + 1 for r in i['rects']), i
    assert over(i['span']) == pytest.approx([x, x + w], abs=20) and i['apart'] == []
    assert not errors


SINGLES = {
    'one screen': ([wall('A', 8, 6, 800, 800, size=60, ways=2)], [free('A', 1, 5, 3, (1,), (2,)), free('A', 1, 6, 2, (3, True))]),
    'two screens of a box each': ([wall('A', 2, 6, 800, 800, size=60, ways=2), wall('B', 2, 6, 1200, 800, size=60, ways=2)],
                                  [free('A', 1, 5, 2, (1,)), free('B', 1, 6, 2, (1,))]),
    'a group one box feeds': (usc(), [free('SR', 1, 2, 2, *on('SR', 'SL')), free('SL', 2, 4, 2, *on('SL'))]),
    'a screen beside a group': ([*usc(), wall('C', 4, 14, 5400, 800, size=70, ways=2)], [free('SR', 1, 2, 2, *on('SR', 'C'))]),
}


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
@pytest.mark.parametrize('case', list(SINGLES))
def test_single_screens_and_groups_are_as_they_were(page, case, back):
    """With the runs of screens left out of the layout: not a tag, a line or
    a link anywhere else."""
    pg, errors = page
    screens, spots = SINGLES[case]
    lay(pg, screens, spots, back=[1] if back else [], raster=[7000, 4000])
    pg.evaluate(SNAKE_JS)
    now = plan(pg)
    pg.evaluate("() => { const r = window.canvasRenderer; r._boxPowerRuns = () => {}; }")
    try:
        was = plan(pg)
    finally:
        pg.evaluate("() => { delete window.canvasRenderer._boxPowerRuns; window.canvasRenderer.render(); }")
    assert now == was and now['items'], case
    assert not errors


def test_a_screens_own_sheet_counts_its_columns_alone(page):
    """The binder's sheet of the first of four screens, and the export of
    their canvas: the sheet's line covers that screen alone, the tags and
    the line over all four are inside the export."""
    pg, errors = page
    lay(pg, four(size=36), [free('A', 1, 6, 2, *on('A', 'B', 'C', 'D'))])
    pg.evaluate(SNAKE_JS)
    got = pg.evaluate("""() => {
        const app = window.app, R = Object.getPrototypeOf(window.canvasRenderer), seen = [];
        const real = R._planBoxPower;
        R._planBoxPower = function (layers, f) { const r = real.call(this, layers, f);
            if (this._boxPowerPlan) seen.push({ layers: layers.map(l => l.name), items: this._boxPowerPlan.items.map(i => ({
                wall: [i.f.wall.x, i.f.wall.w], span: i.spanLine, apart: (i.spansApart || []).length,
                rects: i.rects.map(q => [q.x, q.y, q.w, q.h]) })) });
            return r; };
        try {
            const opts = { ...app.readBinderOptions(), mode: 'full', sides: { power: true, data: false } };
            app.planBinder(opts).forEach((p, i) => { if (['screen', 'power'].includes(p.kind) || /A$|^A/.test(p.title || '')) app.renderBinderPage(opts, i); });
        } finally { R._planBoxPower = real; }
        return seen;
    }""")
    own = [s for s in got if s['layers'] == ['A']]
    assert own, [s['layers'] for s in got]
    for s in own:
        (i,) = s['items']
        x, w = i['wall']
        assert i['apart'] == 0 and x - 1 <= i['span'][0] < i['span'][2] <= x + w + 1, i
    assert not errors


def test_the_binders_ruler_gets_its_room(page):
    """`boxTagGap` opens the gap to at least what it says, on every edge or
    on the ones named; `boxTagClear` keeps the lines off the ruler's
    numbers; and neither changes what the canvas draws."""
    pg, errors = page
    lay(pg, usc(), [free('SR', 1, 2, 2, (1,)), free('SR', 2, 2, 2, (1, True)), free('SL', 3, 3, 2, (1, True))], raster=[6000, 4000])
    small = plan(pg)
    for gap in (150, {'top': 150}):
        got = plan(pg, gap)
        assert all(i['off'] >= 150 - 0.01 for i in got['items'])
        assert got['bounds'][1] < small['bounds'][1] - 80, 'and the reach with it'
    assert [i['off'] for i in plan(pg, {'left': 150})['items']] == [i['off'] for i in small['items']]
    assert plan(pg)['items'] == small['items']
    assert not errors


@pytest.mark.parametrize('back', [False, True], ids=['front', 'back'])
def test_no_line_through_the_rulers_numbers(page, back):
    """One ruler runs straight through a group's sheet, so its numbers are
    measured from the group's corner as drawn, whichever member a box stands
    over and whatever else is on the canvas; on one member's own sheet, from
    that member's."""
    pg, errors = page
    spots = [free('SR', 1, 2, 2, (1,)), free('SR', 2, 2, 2, (1, True)), free('SL', 2, 4, 2, (1,)), free('SL', 3, 3, 2, (1, True))]
    # (a screen apart from the group, left of it)
    lay(pg, usc() + [wall('APART', 1, 2, 0, 3800, size=70)], spots, back=[1] if back else [], raster=[6000, 4000])

    def through(items, corner, nums):
        return [(i['pills'][0][0], i['feed'][0] - corner) for i in items
                if any(a < i['feed'][0] - corner < b for a, b in nums)]

    # the numbers where the lines stand without them: every line has to move
    bare = plan(pg, 150)['items']
    corner = min(i['wall'][0] for i in bare)
    nums = [[i['feed'][0] - corner - 30, i['feed'][0] - corner + 30] for i in bare]
    assert len(through(bare, corner, nums)) == 4
    got = plan(pg, 150, {'top': nums})['items']
    assert through(got, corner, nums) == []
    for i in got:
        assert i['rects'][0][0] < i['feed'][0] < i['rects'][0][0] + i['rects'][0][2], 'still from its own tag'
    # one member's own sheet
    for name in ('SR', 'SL'):
        only = pg.evaluate("(n) => { window.canvasRenderer.boxPowerOnly = new Set([window.app.project.layers.find(l => l.name === n).id]); }", name)
        assert only is None
        try:
            bare = plan(pg, 150)['items']
            corner = bare[0]['wall'][0]
            nums = [[i['feed'][0] - corner - 30, i['feed'][0] - corner + 30] for i in bare]
            assert len(through(bare, corner, nums)) == 2
            assert through(plan(pg, 150, {'top': nums})['items'], corner, nums) == []
        finally:
            pg.evaluate("() => { window.canvasRenderer.boxPowerOnly = null; }")
    assert not errors


@pytest.mark.parametrize('format', ['png', 'svg'])
def test_an_export_holds_them(page, format):
    """The walls fill their raster: the picture grows for the tags outside
    and not for one on its panel, and every tag is inside it."""
    pg, errors = page
    screens = [wall('A', 10, 5, 0, 0, ways=2, size=40)]
    lay(pg, screens, [end('A', 1), end('A', 3)], raster=[2000, 1000])
    (only,) = pg.evaluate(EXPORT_JS, [format, ['c1']])
    assert only['size'] == [2000, 1000] and len(only['seen']) == 2
    lay(pg, screens, [end('A', 1), end('A', 3), free('A', 1, 6, 2, (1,))], raster=[2000, 1000], cables='25')
    (got,) = pg.evaluate(EXPORT_JS, [format, ['c1']])
    assert got['size'][0] == 2000 and got['size'][1] > 1000 + 40 and len(got['seen']) == 4
    for x, y, w, h in got['seen']:
        assert x >= 0 and y >= 0 and x + w <= got['size'][0] and y + h <= got['size'][1], (x, y, w, h, got['size'])
    assert not errors


def test_panning_keeps_the_layout_and_an_edit_renews_it(page):
    """The walls are gone through once for the tags on them, not every
    frame; a run that changes puts its tag on its new last panel."""
    pg, errors = page
    lay(pg, [wall('A', 6, 5, 800, 800, size=60, paths=[col(c, 5) for c in range(6)])], [end('A', 3)])
    got = pg.evaluate("""async () => {
        const app = window.app, r = window.canvasRenderer, real = r._groupTagJobs;
        let n = 0;
        r._groupTagJobs = function (...a) { n += 1; return real.apply(this, a); };
        const frame = () => new Promise(ok => requestAnimationFrame(ok));
        try {
            r.render(); await frame(); n = 0;
            for (let i = 0; i < 5; i++) { r.panX += 8; r.render(); }
            const panned = n, l = app.project.layers[0];
            l.powerCustomPaths[4] = l.powerCustomPaths[4].slice(0, 3);     // the run beside it ends higher up
            app._circuitTailCache = null; app._boxPowerStandMemo = null;
            r.render();
            for (let i = 0; i < 4; i++) await frame();
            return { panned, edited: n, on: !!r._boxPowerPlan.items[0].on };
        } finally { delete r._groupTagJobs; }
    }""")
    assert got == {'panned': 0, 'edited': 1, 'on': True}, got
    assert not errors


def test_the_map_is_the_same_at_any_zoom(page):
    pg, errors = page
    lay(pg, usc(), [free('SR', 1, 2, 2, (1,)), free('SL', 3, 3, 2, (1, True)), end('SR', 2), end('SL', 1, 2)], raster=[6000, 4000])
    read = lambda z: sorted((t['text'], [round(v) for v in t['r']]) for t in pg.evaluate(MAP_JS, z)['tags'])  # noqa: E731
    first = read(0.5)
    for z in (0.05, 0.2, 1, 3):
        for a, b in zip(first, read(z)):
            assert a[0] == b[0] and all(abs(p - q) <= 1.5 for p, q in zip(a[1], b[1])), (z, a, b)
    assert not errors

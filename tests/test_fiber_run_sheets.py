"""The Fiber Plan's run sheets in the binder (app-fiber-plan.js
_bFiberRunSheet, owner 2026-12-21: they are the binder's run and barrel
pages): the whole show's drawing on one sheet, then every run through a
barrel end to end on a sheet of its own.

What this file pins, on a show LAYOUT_JS builds (test_binder_fiber_pull.py)
with two runs through barrels - the TAC 12 to HL Truss onto its TAC 4s, and
a home run to USR onto the TAC 24:

* one sheet per run, after the overview, before the strand maps; none at
  all for a show with no barrel;
* no wire runs through any lettering, no two words touch, and every sheet
  stays inside its drawing area, on letter, tabloid, A4 and ARCH D;
* a wire for every strand through a barrel, each leg in its own strand's
  color, ending at the strand's name by the barrel; every wire one line
  from end to end, never a stub round a word; every wire cased in ink so a
  white strand reads on white paper;
* each drawing fills its drawing area (the binder's "Bigger drawings"), and
  no word on a run sheet prints smaller than the smallest on the strand
  maps and the pull list of the same sheet, with the title block and
  without;
* the arrangement is the show's (project.fiberPlan.layout): two computers
  that each kept a different arrangement of their own print the same
  sheets once the first has put its arrangement in the show, and the
  second leaves its own alone;
* a move in the tab is kept with the show as one undo step;
* the sheets lay themselves out: what is moved on the tab stays on the
  tab, and nothing on a sheet sits on anything else;
* a location with barrels is centered on them, on the sheets and on the
  tab, where a barrel dragged aside stays where it was dropped;
* every column of a sheet (processors, fibers, locations, boxes, screens)
  rides on one middle line.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_run_sheets.py
"""
import copy
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app  # noqa: E402
from test_binder_fiber_drawings import PAGES_JS, TOUCH_JS, _opts  # noqa: E402
from test_binder_fiber_pull import LAYOUT_JS, MOCK, _tac  # noqa: E402
from test_binder_ink import RULE_JS, _struck  # noqa: E402
from test_binder_sheet_bounds import BOUNDS_JS, TOL, _offenders  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402

# The mockup's show and a second run: a TAC 12 home run to USR, barreled
# there onto the TAC 24 its two XDs ride.
TWO_RUNS = copy.deepcopy(MOCK)
TWO_RUNS['cables'] = TWO_RUNS['cables'] + [_tac(12, 'VW-USR', 200)]
TWO_RUNS['links'] = [l if l[0] != 2 else [l[0], l[1], l[2], l[3], [[4, 4]], *l[5:]] for l in TWO_RUNS['links']]

SHEETS = ('letter', 'tabloid', 'a4', 'archd')


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _context(pw_browser, local=None):
    """A browser of its own: `local` an arrangement it kept for the show
    before arrangements rode the show (lrd.fiberPlan.pos:<show name>)."""
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    script = "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
    context.add_init_script(script)
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    return context, pg


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = _context(pw_browser)
    open_app(pg, e2e_server)
    yield pg
    context.close()


def _build(pg, spec=TWO_RUNS):
    ids = pg.evaluate(LAYOUT_JS, spec)
    assert pg.evaluate(FEED_JS) == len(spec['procs'])
    pg.evaluate("async () => { await window.app._fpLoadManifest(); await window.app._fpPreloadSprites(); }")
    return ids


def _pages(pg, **kw):
    return pg.evaluate(PAGES_JS, _opts(**kw))


def _words(p):
    """A sheet's words, the drawing's own among them (its text ops)."""
    return [str(o['text']) for o in p['ops'] if o['op'] == 'text']


def _kinds(pages):
    return [p['fiber']['page'] for p in pages]


def test_one_sheet_per_run_after_the_overview(page):
    pg = page
    _build(pg)
    pages = _pages(pg)
    assert _kinds(pages) == ['run-sheet', 'barrel-run', 'barrel-run', 'strands', 'strands', 'strands', 'pull'], \
        [p['title'] for p in pages]
    assert [p['title'] for p in pages[:3]] == [
        'Fiber run sheet', 'Fiber run · HL CHAT, HL DELAY to XD A, XD B', 'Fiber run · USR to XD A, XD B']
    # each run's own fibers only, the overview every one
    assert 'VW-USR' in _words(pages[2]) and 'VW-USR' not in _words(pages[1])
    assert {'VW-USR', 'VW-HL TRUSS', 'TAC A'} <= set(_words(pages[0]))
    # numbered on with the other Fiber pages, each with its view bubble
    assert [p['number'] for p in pages] == sorted(p['number'] for p in pages)
    assert all(p['bubble'] and p['bubble']['note'] for p in pages[:3])
    # Simple prints them the same
    full = [(p['title'], _words(p)) for p in pages]
    assert [(p['title'], _words(p)) for p in _pages(pg, mode='simple', simpleMaps=True)] == full
    assert pg.errors == []


def test_a_show_with_no_barrel_has_no_run_sheet(page):
    pg = page
    spec = copy.deepcopy(MOCK)
    spec['links'] = [l[:4] + [[]] + l[5:] for l in spec['links']]
    _build(pg, spec)
    assert not [p for p in _pages(pg) if p['fiber']['page'] in ('run-sheet', 'barrel-run')]
    assert pg.errors == []


@pytest.mark.parametrize('sheet', SHEETS)
def test_no_wire_runs_through_a_word_and_every_sheet_fits(page, sheet):
    pg = page
    _build(pg)
    for kw in ({'sheet': sheet}, {'sheet': sheet, 'titleBlock': True, 'palette': 'printer'}):
        opts = _opts(**kw)
        runs = [p for p in pg.evaluate(RULE_JS, [opts]) if p['kind'] == 'fiber' and 'run' in p['title'].lower()]
        assert len(runs) == 3, [p['title'] for p in runs]
        assert not _struck(runs), (kw, _struck(runs)[:6])
        touching = [t for t in pg.evaluate(TOUCH_JS, opts) if t.lower().startswith('fiber run')]
        assert not touching, (kw, touching[:6])
        off = _offenders([p for p in pg.evaluate(BOUNDS_JS, [opts, TOL]) if p['kind'] == 'fiber'])
        assert not off, (kw, off)
        texts = [t for p in _pages(pg, **kw) for t in _words(p)]
        assert not [t for t in texts if '…' in t or '—' in t or '–' in t or 'loop' in t.lower()], kw
    assert pg.errors == []


# Each Fiber page's words and marks: per page its kind, the room a run
# sheet's drawing has (r.fiber.room), the box its marks fill inside that
# room (words measured as the binder sets them) and the smallest word on
# the sheet left of the title block.
FILL_JS = """([opts, tbX]) => {
    const app = window.app;
    const mc = document.createElement('canvas').getContext('2d');
    return app.planBinder(opts).map((p, i) => ({p, i})).filter(x => x.p.kind === 'fiber').map(({p, i}) => {
        const r = app.renderBinderPage(opts, i);
        const ops = r.record.ops;
        const room = r.fiber && r.fiber.room;
        const inRoom = (x, y) => room && x >= room.x - 1 && x <= room.x + room.w + 1 && y >= room.y - 1 && y <= room.y + room.h + 1;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const take = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
        const words = [];
        for (const o of ops) {
            if (o.op === 'text') {
                if (!String(o.text).trim() || o.x >= tbX) continue;
                if (room && !inRoom(o.x, o.y)) continue;
                words.push(o.size);
                mc.font = app._bFont(o.size, o.weight);
                const w = mc.measureText(o.text).width;
                const x = o.align === 'center' ? o.x - w / 2 : o.align === 'right' ? o.x - w : o.x;
                take(x, o.y - o.size * 0.74); take(x + w, o.y + o.size * 0.2);
            } else if (room && o.points) {
                o.points.filter(([x, y]) => inRoom(x, y)).forEach(([x, y]) => take(x, y));
            } else if (room && o.w != null && o.h != null && inRoom(o.x, o.y)) {
                take(o.x, o.y); take(o.x + o.w, o.y + o.h);
            }
        }
        return {title: p.title, page: p.fiber.page, room, fiber: r.fiber,
                drawn: room ? {x: x0, y: y0, w: x1 - x0, h: y1 - y0} : null,
                least: words.length ? Math.min(...words) : null};
    });
}"""

INCHES = {'letter': (11, 8.5), 'tabloid': (17, 11), 'a4': (11.69, 8.27), 'archd': (36, 24)}


@pytest.mark.parametrize('sheet', SHEETS)
def test_each_run_sheet_fills_its_drawing_area_in_type_the_binder_prints(page, sheet):
    """The binder's "Bigger drawings": the drawing scaled up until it meets
    the room's width or its height (85% of the one that limits it, the
    margin round the drawing and the drawing's own shape the rest), never
    past it; and no word on a run sheet printed smaller than the smallest
    on the strand maps and the pull list of the same sheet."""
    pg = page
    _build(pg)
    for block in (False, True):
        tb_x = INCHES[sheet][0] * 200 - 50 - (480 if block else 0)
        pages = pg.evaluate(FILL_JS, [_opts(sheet=sheet, titleBlock=block), tb_x])
        runs = [p for p in pages if p['page'] in ('run-sheet', 'barrel-run')]
        others = [p for p in pages if p['page'] in ('strands', 'pull')]
        assert len(runs) == 3 and others, [p['title'] for p in pages]
        least = min(p['least'] for p in others)
        for p in runs:
            room, drawn = p['room'], p['drawn']
            fill = max(drawn['w'] / room['w'], drawn['h'] / room['h'])
            assert fill >= 0.85, (sheet, block, p['title'], round(fill, 3), drawn, room)
            assert drawn['x'] >= room['x'] - 1 and drawn['x'] + drawn['w'] <= room['x'] + room['w'] + 1, (sheet, block, p['title'])
            assert drawn['y'] >= room['y'] - 1 and drawn['y'] + drawn['h'] <= room['y'] + room['h'] + 1, (sheet, block, p['title'])
            assert p['least'] >= least - 0.01, (sheet, block, p['title'], p['least'], least, p['fiber'])
            # the sheet says what it set: its smallest word, and a run's the
            # size it was after (the whole show's overview takes the most
            # type steps there are, and a big show's prints smaller: each
            # run has its own sheet)
            if p['page'] == 'barrel-run':
                assert p['fiber']['type'] >= p['fiber']['want'] - 0.01, (sheet, block, p['title'], p['fiber'])
            assert abs(p['least'] - p['fiber']['type']) < 0.05, (sheet, block, p['title'], p['least'], p['fiber'])
    assert pg.errors == []


# Every wire of every run sheet, and the strands' names by each barrel
# (the sheet's own display list: a wire is a colored stroke over an ink
# casing along the same points):
#   wires:  {color, width, casing, dash, length} each
#   labels: a strand's name by a barrel, `side` 'in' (the home run's side)
#           or 'out', the colors of the wires that end at its open side
#           (`wires`) and the color its name says (`want`)
#   zones:  each barrel location, its name, the strands through it (names
#           on the home run's side) and the wires into it, the names on the
#           far side and the wires out of it
#   loose:  a wire's end at no port, no fiber's box, no strand's name and
#           no other wire: in mid-air
WIRES_JS = """(opts) => {
    const app = window.app;
    const mc = document.createElement('canvas').getContext('2d');
    const INK = '#111111';
    const out = [];
    app.planBinder(opts).forEach((p, i) => {
        if (p.kind !== 'fiber' || !/run/.test((p.fiber || {}).page || '')) return;
        const r0 = app.renderBinderPage(opts, i);
        const ops = r0.record.ops;
        const scale = (r0.fiber || {}).scale || 1;
        const same = (a, b) => a.length === b.length && a.every(([x, y], k) => x === b[k][0] && y === b[k][1]);
        const len = (pts) => pts.slice(1).reduce((s, [x, y], k) => s + Math.hypot(x - pts[k][0], y - pts[k][1]), 0);
        // a wire: a colored stroke over an ink casing along the same points
        const wires = [];
        ops.forEach((o, k) => {
            if (o.op !== 'line' || o.stroke === INK) return;
            const casing = ops.slice(0, k).reverse().find(c => c.op === 'line' && c.stroke === INK && c.width > o.width && same(c.points, o.points));
            if (casing) wires.push({color: o.stroke, width: o.width, casing: casing.width, dash: (o.dash || []).length > 0,
                                    pts: o.points, length: len(o.points)});
        });
        const word = (o) => {
            mc.font = app._bFont(o.size, o.weight);
            const w = mc.measureText(o.text).width;
            const x = o.align === 'center' ? o.x - w / 2 : o.align === 'right' ? o.x - w : o.x;
            return {t: o.text, x0: x, x1: x + w, mid: o.y - o.size * 0.34, size: o.size};
        };
        const texts = ops.filter(o => o.op === 'text' && String(o.text).trim());
        // each barrel (a framed BARREL, COUPLER or SAME ... word) and the
        // strands' names on its two sides
        const frames = ops.filter(o => o.op === 'rect' && o.stroke && o.stroke !== '#b07d00');
        const barrels = frames.filter(r => texts.some(t => /BARREL|COUPLER/.test(t.text) && t.x > r.x && t.x < r.x + r.w && t.y > r.y && t.y < r.y + r.h + 2));
        const labels = [];
        for (const r of barrels) {
            for (const t of texts) {
                if (t.y < r.y - 2 || t.y > r.y + r.h + t.size) continue;
                if (t.align === 'right' && t.x <= r.x && t.x > r.x - 3 * t.size) labels.push({...word(t), side: 'in', bar: r});
                if (t.align === 'left' && t.x >= r.x + r.w && t.x < r.x + r.w + 3 * t.size) labels.push({...word(t), side: 'out', bar: r});
            }
        }
        const uniq = [];
        for (const l of labels) if (!uniq.some(m => m.side === l.side && m.x0 === l.x0 && m.mid === l.mid)) uniq.push(l);
        // the wires that end at a name's open side
        const ends = (w) => [w.pts[0], w.pts[w.pts.length - 1]];
        for (const l of uniq) {
            l.wires = wires.filter(w => !w.dash && ends(w).some(([x, y]) => Math.abs(y - l.mid) < l.size * 0.3
                && (l.side === 'in' ? x < l.x0 && x > l.x0 - l.size : x > l.x1 && x < l.x1 + l.size))).map(w => w.color);
            const m = /^[A-L]?(\\d+)\\s/.exec(l.t);
            l.want = m ? app.fiberStrandSwatch(Number(m[1]), {}).base : null;
        }
        // the barrels' locations, and the names in each
        const zones = ops.filter(o => o.op === 'rect' && o.stroke === '#b07d00').map(z => {
            const inZ = uniq.filter(l => l.x0 >= z.x && l.x1 <= z.x + z.w && l.mid >= z.y && l.mid <= z.y + z.h);
            const name = texts.find(t => t.color === '#8a6200' && t.x >= z.x && t.x <= z.x + z.w && t.y >= z.y && t.y <= z.y + z.h);
            return {name: name ? name.text : null, strands: inZ.filter(l => l.side === 'in').length,
                    wiresIn: inZ.filter(l => l.side === 'in').reduce((s, l) => s + l.wires.length, 0),
                    namesOut: inZ.filter(l => l.side === 'out').length,
                    wiresOut: inZ.filter(l => l.side === 'out').reduce((s, l) => s + l.wires.length, 0)};
        });
        // every wire's two ends: at a port, at a fiber's box, at a strand's
        // name or where another wire goes on (a fan-out), never in mid-air
        const dots = ops.filter(o => o.op === 'rect' && o.fill === INK && Math.abs(o.w - 8 * scale) < 0.5 && Math.abs(o.w - o.h) < 0.5);
        const near = (x, y, r, m) => x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m;
        const onEdge = (x, y, r) => y >= r.y - 1 && y <= r.y + r.h + 1 && (Math.abs(x - r.x) < 1.5 || Math.abs(x - r.x - r.w) < 1.5);
        const loose = [];
        for (const w of wires) {
            for (const [x, y] of ends(w)) {
                const ok = dots.some(d => near(x, y, d, 3)) || frames.some(r => onEdge(x, y, r))
                    || uniq.some(l => Math.abs(y - l.mid) < l.size * 0.3 && (x < l.x0 && x > l.x0 - l.size || x > l.x1 && x < l.x1 + l.size))
                    || wires.some(v => v !== w && ends(v).some(([a, b]) => Math.hypot(a - x, b - y) < 1));
                if (!ok) { const t = texts.map(o => ({...word(o), y: o.y})).sort((a, b) => Math.hypot((a.x0 + a.x1) / 2 - x, a.mid - y) - Math.hypot((b.x0 + b.x1) / 2 - x, b.mid - y))[0]; loose.push([w.color, Math.round(x), Math.round(y), t ? t.t : null]); }
            }
        }
        out.push({title: p.title, page: p.fiber.page, wires: wires.map(({pts, ...w}) => w), loose,
                  labels: uniq.map(({bar, ...l}) => l), zones});
    });
    return out;
}"""


def _wires(pg, **kw):
    return pg.evaluate(WIRES_JS, _opts(**kw))


@pytest.mark.parametrize('sheet', SHEETS)
def test_a_wire_for_every_strand_through_a_barrel_each_leg_in_its_own_color(page, sheet):
    """Barrels are one per strand (owner), each strand named on both sides,
    and every strand has its own wire: from its home run to its name, and
    from its name on the far side on to the next fiber, each in the color
    of its own strand (owner, 2026-12-21: a leg was drawn in the color of
    the strand after the barrel, and the second strand of a pair had no
    wire at all)."""
    pg = page
    _build(pg)
    through = pg.evaluate("""() => {
        const app = window.app, out = {};
        for (const b of app._fpAllBarrels()) {
            const name = String(app._fpBeachName(b.beachId) || 'No location').toUpperCase();
            out[name] = (out[name] || 0) + app._fpBarrelMap(b).length;
        }
        return out;
    }""")
    assert through and sum(through.values()) >= 6, through
    for block in (False, True):
        pages = _wires(pg, sheet=sheet, titleBlock=block)
        assert len(pages) == 3, [p['title'] for p in pages]
        for p in pages:
            assert p['labels'], (sheet, p['title'])
            for lab in p['labels']:
                # one wire ends at each strand's name, in the color it names
                assert lab['want'] and lab['wires'] == [lab['want'].lower()], (sheet, block, p['title'], lab)
            for z in p['zones']:
                assert z['wiresIn'] == z['strands'] and z['wiresOut'] == z['namesOut'] == z['strands'], (sheet, p['title'], z)
        # the whole show's sheet: as many wires into each location as
        # strands go through it
        assert {z['name']: z['wiresIn'] for z in pages[0]['zones'] if z['strands']} == through, (sheet, pages[0]['zones'])
    assert pg.errors == []


@pytest.mark.parametrize('sheet', SHEETS)
def test_every_wire_reads_as_one_line_from_end_to_end(page, sheet):
    """No wire stops in mid-air or breaks into stubs round a word (owner,
    2026-12-21): each runs whole from a port, a fiber's box or a strand's
    name to the next, and ends at a strand's name on its open side rather
    than through it."""
    pg = page
    _build(pg)
    for kw in ({'sheet': sheet}, {'sheet': sheet, 'titleBlock': True, 'palette': 'printer'}):
        for p in _wires(pg, **kw):
            assert p['wires'], (kw, p['title'])
            assert not p['loose'], (kw, p['title'], p['loose'][:6])
            short = [round(w['length'], 1) for w in p['wires'] if w['length'] < 12]
            assert not short, (kw, p['title'], short)
    assert pg.errors == []


def test_a_white_strand_reads_on_white_paper(page):
    """Every wire is cased in ink, at least one page unit (1/200 in) each
    side of its core on every sheet, so a white strand prints as a white
    line between two dark ones."""
    pg = page
    _build(pg)
    white = pg.evaluate("() => window.app.fiberStrandSwatch(6, {}).base.toLowerCase()")
    for sheet in SHEETS:
        pages = _wires(pg, sheet=sheet)
        whites = [w for p in pages for w in p['wires'] if w['color'] == white]
        assert whites, (sheet, sorted({w['color'] for p in pages for w in p['wires']}))
        for p in pages:
            for w in p['wires']:
                assert w['casing'] - w['width'] >= 2, (sheet, p['title'], w)
                assert w['width'] >= 2, (sheet, p['title'], w)
    assert pg.errors == []


SHEET_OPS_JS = """(opts) => {
    const app = window.app;
    return app.planBinder(opts).map((p, i) => ({p, i}))
        .filter(x => x.p.kind === 'fiber' && /run/i.test(x.p.title))
        .map(({p, i}) => ({title: p.title,
                           ops: JSON.stringify(app.renderBinderPage(opts, i).record.ops.map(o => {
                               const out = {};
                               for (const [k, v] of Object.entries(o)) out[k] = typeof v === 'number' ? Math.round(v * 10) / 10 : v;
                               return out;
                           }))}));
}"""


def test_two_computers_print_the_same_sheets_once_the_layout_rides_the_show(page, e2e_server, pw_browser):
    pg = page
    ids = _build(pg)
    name = pg.evaluate("() => window.app.project.name || ''")
    key = f'lrd.fiberPlan.pos:{name}'
    # what each browser kept for the show before: two different arrangements
    kept_a = {f'cab:{ids["cables"][0]}': {'dx': 40, 'dy': 120}, f'zone:{ids["beaches"][1]}': {'dx': 0, 'dy': 90}}
    kept_b = {f'cab:{ids["cables"][0]}': {'dx': -60, 'dy': -30}}
    assert pg.evaluate("() => !(window.app.project.fiberPlan || {}).layout")
    sheets = []
    for kept in (kept_a, kept_b):
        context, other = _context(pw_browser)
        try:
            other.goto(e2e_server, wait_until='domcontentloaded')
            other.evaluate("([k, v]) => localStorage.setItem(k, JSON.stringify(v))", [key, kept])
            open_app(other)
            other.evaluate("async () => { await window.app._fpLoadManifest(); await window.app._fpPreloadSprites(); }")
            # opening the tab takes this browser's arrangement only where
            # the show has none
            other.click('[data-mode="fiber-plan"]')
            other.wait_for_function("() => window.app._fp && window.app._fp.active && window.app._fp.model")
            other.wait_for_function("() => !!(window.app.project.fiberPlan || {}).layout")
            other.wait_for_timeout(500)
            sheets.append(other.evaluate(SHEET_OPS_JS, _opts()))
            left = other.evaluate("(k) => localStorage.getItem(k)", key)
            sheets[-1] = (sheets[-1], left)
            assert other.errors == []
        finally:
            context.close()
    (a, left_a), (b, left_b) = sheets
    assert len(a) == 3 and a == b
    # the first browser's arrangement is the show's now, taken once, every
    # unit's place as it was drawn with it
    stored = pg.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.fiberPlan.layout)")
    assert set(kept_a) <= set(stored) and all('x' in v and 'y' in v and 'dx' not in v for v in stored.values()), stored
    assert left_a is None
    # the second kept its own, unused: the show had one
    assert left_b is not None


def test_a_move_in_the_tab_is_kept_with_the_show_as_one_undo_step(page):
    pg = page
    ids = _build(pg)
    pg.evaluate("() => window.app.resetHistory && window.app.resetHistory('Run sheets test')")
    pg.click('[data-mode="fiber-plan"]')
    pg.wait_for_function("() => window.app._fp && window.app._fp.active && window.app._fp.model")
    at = pg.evaluate("() => window.app.historyIndex")
    unit = f'cab:{ids["cables"][1]}'
    was = pg.evaluate("() => Object.fromEntries(window.app._fpTakePlaces())")
    pg.evaluate("(k) => window.app._fpMoveUnits([k], 30, 50)", unit)
    pg.wait_for_function("(k) => ((window.app.project.fiberPlan || {}).layout || {})[k]", arg=unit)
    pg.wait_for_function("() => !(window.app._historyWritesOut > 0)")
    assert pg.evaluate("() => window.app.historyIndex") == at + 1
    stored = pg.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.fiberPlan.layout)")
    # its new place, and every other unit's as it was
    assert stored == {**was, unit: {'x': was[unit]['x'] + 30, 'y': was[unit]['y'] + 50}}
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_function("(k) => !((window.app.project.fiberPlan || {}).layout || {})[k]", arg=unit)
    pg.click('[data-mode="pixel-map"]')
    assert pg.errors == []


# ── the sheets lay themselves out ────────────────────────────────────────

# One straight run: a processor's output on a TAC 12 to the truss, a barrel
# there onto a TAC 4 to the one box at its screen.
STRAIGHT = {
    'beaches': ['Video World', 'Truss', 'Screen H'],
    'procs': [{'name': 'DELAY', 'beach': 0, 'boxes': {'0': {'beach': 2}}}],
    'cables': [_tac(12, 'VW-TRUSS', 300), _tac(4, 'TRUSS-H', 120)],
    'links': [[0, 0, 'p1', 1, [[0, 1]]]],
}


def _open_tab(pg):
    pg.click('[data-mode="fiber-plan"]')
    pg.wait_for_function("() => window.app._fp && window.app._fp.active && window.app._fp.model")


def _settled(pg):
    """The tab's moves kept with the show."""
    pg.wait_for_function("() => Object.keys((window.app.project.fiberPlan || {}).layout || {}).length > 0")
    pg.wait_for_function("() => !(window.app._historyWritesOut > 0)")


def test_run_sheets_lay_themselves_out_whatever_is_moved_on_the_tab(page):
    """A move on the Fiber Plan tab stays on the tab: every fiber and barrel
    dragged onto the first processor there, the tab draws them on it, and
    the sheets print as they did before the moves, nothing on anything
    else."""
    pg = page
    _build(pg)
    plain = pg.evaluate(SHEET_OPS_JS, _opts())
    assert len(plain) == 3
    _open_tab(pg)
    moved = pg.evaluate("""() => {
        const app = window.app;
        const of = (kind) => app._fpUnits().filter(u => u.kind === kind).map(u => u.key);
        const onto = app._fpUnits().find(u => u.kind === 'proc').rect;
        // (the barrels first: a fiber's box stands beside the barrel it meets)
        const keys = [...of('barrel'), ...of('cable')];
        for (const k of keys) {
            const r = app._fpUnits().find(u => u.key === k).rect;
            app._fpMoveUnits([k], onto.x - r.x, onto.y - r.y);
        }
        return {keys, onto};
    }""")
    assert len(moved['keys']) >= 6, moved
    _settled(pg)
    # the tab draws every one where it was dropped
    at = pg.evaluate("""(keys) => {
        const units = window.app._fpUnits();
        return keys.map(k => units.find(u => u.key === k)).map(u => [Math.round(u.rect.x), Math.round(u.rect.y)]);
    }""", moved['keys'])
    onto = [round(moved['onto']['x']), round(moved['onto']['y'])]
    assert all(abs(x - onto[0]) <= 1 and abs(y - onto[1]) <= 1 for x, y in at), (at, onto)
    pg.click('[data-mode="pixel-map"]')
    # the sheets do not
    assert pg.evaluate(SHEET_OPS_JS, _opts()) == plain
    for kw in ({}, {'sheet': 'tabloid', 'titleBlock': True}):
        opts = _opts(**kw)
        runs = [p for p in pg.evaluate(RULE_JS, [opts]) if p['kind'] == 'fiber' and 'run' in p['title'].lower()]
        assert len(runs) == 3 and not _struck(runs), (kw, _struck(runs)[:6])
        touching = [t for t in pg.evaluate(TOUCH_JS, opts) if t.lower().startswith('fiber run')]
        assert not touching, (kw, touching[:6])
    assert pg.errors == []


# Each barrel location on the run sheets: its frame's middle across and its
# barrels' (the framed BARREL and COUPLER words in it).
CENTERS_JS = """(opts) => {
    const app = window.app, out = [];
    app.planBinder(opts).forEach((p, i) => {
        if (p.kind !== 'fiber' || !/run/.test((p.fiber || {}).page || '')) return;
        const ops = app.renderBinderPage(opts, i).record.ops;
        const texts = ops.filter(o => o.op === 'text' && /BARREL|COUPLER/.test(String(o.text)));
        const bars = ops.filter(o => o.op === 'rect' && o.stroke && o.stroke !== '#b07d00'
            && texts.some(t => t.x > o.x && t.x < o.x + o.w && t.y > o.y && t.y < o.y + o.h + 2));
        for (const z of ops.filter(o => o.op === 'rect' && o.stroke === '#b07d00')) {
            const inZ = bars.filter(b => b.x >= z.x && b.x + b.w <= z.x + z.w && b.y >= z.y && b.y + b.h <= z.y + z.h);
            if (!inZ.length) continue;
            out.push({title: p.title, zone: z.x + z.w / 2, barrels: inZ.reduce((t, b) => t + b.x + b.w / 2, 0) / inZ.length,
                      scale: p.scale || 1});
        }
    });
    return out;
}"""


def test_a_location_with_barrels_is_centered_on_them(page):
    """On paper and on the tab a location's frame is centered on its
    barrels, grown out the same each side; on the tab a barrel dragged
    aside stays where it was dropped and its location grows round it."""
    pg = page
    _build(pg)
    for kw in ({}, {'sheet': 'archd', 'titleBlock': True}):
        found = pg.evaluate(CENTERS_JS, _opts(**kw))
        assert len(found) >= 4, (kw, found)
        for z in found:
            assert abs(z['zone'] - z['barrels']) <= 1, (kw, z)
    _open_tab(pg)
    probe = """() => {
        const L = window.app._fp.layout || window.app._fpState().layout;
        return L.barrels.map(k => ({id: k.bar.id, at: k.bar.beachId || '', x: k.node.x, w: k.node.w}))
            .map(b => ({...b, zone: L.mids.filter(z => !z.down && (z.beachId || '') === b.at).map(z => ({x: z.x, w: z.w}))[0]}));
    }"""
    before = pg.evaluate(probe)
    bar = before[0]
    pg.evaluate("(k) => window.app._fpMoveUnits([k], 180, 0)", f"bar:{bar['id']}")
    _settled(pg)
    after = pg.evaluate(probe)
    moved = next(b for b in after if b['id'] == bar['id'])
    assert abs(moved['x'] - (bar['x'] + 180)) <= 1, (bar, moved)
    for b in after:
        if b['at'] != bar['at']:
            continue
        same = [c for c in after if c['at'] == bar['at']]
        mid = sum(c['x'] + c['w'] / 2 for c in same) / len(same)
        z = b['zone']
        assert abs(z['x'] + z['w'] / 2 - mid) <= 1, (z, mid)
        assert z['x'] <= b['x'] and b['x'] + b['w'] <= z['x'] + z['w'], (z, b)
    # the other locations are as they were
    for b, was in zip(after, before):
        if b['at'] != bar['at']:
            assert b == was
    pg.click('[data-mode="pixel-map"]')
    assert pg.errors == []


# Every column of each run sheet's drawing (as the sheet lays it out, at
# its first type step): its top and bottom, the words over it taken in.
COLUMNS_JS = """() => {
    const app = window.app;
    const model = app._fpPrinting(null, () => app._fpModel());
    const runs = [{name: 'whole show', sel: null, model}].concat(
        app._fpPrinting(null, () => app._fpBarrelRuns(model)).map(run => ({name: run.name, sel: run.sel,
            model: app._fpPrinting(run.sel, () => app._fpRunModel(model, run))})));
    return runs.map(run => app._fpPrinting(run.sel, () => {
        const L = app._fpLayout(run.model);
        const cols = {};
        const take = (key, y0, y1) => {
            const c = cols[key] || (cols[key] = [Infinity, -Infinity]);
            c[0] = Math.min(c[0], y0); c[1] = Math.max(c[1], y1);
        };
        for (const z of L.zones) take('processors', z.y, z.y + z.h);
        for (const z of L.mids) if (!z.down) take('locations', z.y, z.y + z.h);
        for (const z of L.mids) if (z.down) take('boxes', z.y, z.y + z.h);
        for (const k of L.boxes) {
            if (k.header) { take('boxes', k.y - 4, k.y + 14); continue; }
            const r = app._fpUnitRect('box', k);
            take(k.inZone && !k.down ? 'locations' : 'boxes', r.y, r.y + r.h);
        }
        const u = app._fpU();
        for (const s of L.screens) take('screens', s.y - 22 * u - ((s.lines || [1]).length - 1) * 15 * u, s.y + s.h);
        for (const c of L.cables) take(`fibers at ${Math.round(c.x)}`, c.y, c.y + c.h);
        return {name: run.name, cols: Object.fromEntries(Object.entries(cols).map(([k, [a, b]]) => [k, (a + b) / 2]))};
    }, 1));
}"""


@pytest.mark.parametrize('spec', [TWO_RUNS, STRAIGHT], ids=['two-runs', 'straight'])
def test_every_column_of_a_run_sheet_rides_on_one_middle_line(page, spec):
    """Processors, fibers, locations, boxes and screens each centered on
    one middle line, so a run reads across the sheet rather than from one
    column's top to the next."""
    pg = page
    _build(pg, spec)
    sheets = pg.evaluate(COLUMNS_JS)
    assert len(sheets) == (3 if spec is TWO_RUNS else 2), sheets
    for s in sheets:
        cols = s['cols']
        assert {'processors', 'locations', 'screens'} <= set(cols) and len(cols) >= 5, s
        mids = sorted(cols.values())
        assert mids[-1] - mids[0] <= 1, s
    assert pg.errors == []

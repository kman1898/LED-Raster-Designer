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
* each drawing fills its drawing area (the binder's "Bigger drawings"), and
  no word on a run sheet prints smaller than the smallest on the strand
  maps and the pull list of the same sheet, with the title block and
  without;
* the arrangement is the show's (project.fiberPlan.layout): two computers
  that each kept a different arrangement of their own print the same
  sheets once the first has put its arrangement in the show, and the
  second leaves its own alone;
* a move in the tab is kept with the show as one undo step.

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
    # the first browser's arrangement is the show's now, taken once
    stored = pg.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.fiberPlan.layout)")
    assert stored == kept_a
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
    pg.evaluate("(k) => window.app._fpMoveUnits([k], 30, 50)", unit)
    pg.wait_for_function("(k) => ((window.app.project.fiberPlan || {}).layout || {})[k]", arg=unit)
    pg.wait_for_function("() => !(window.app._historyWritesOut > 0)")
    assert pg.evaluate("() => window.app.historyIndex") == at + 1
    stored = pg.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.fiberPlan.layout)")
    assert stored == {unit: {'dx': 30, 'dy': 50}}
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_function("(k) => !((window.app.project.fiberPlan || {}).layout || {})[k]", arg=unit)
    pg.click('[data-mode="pixel-map"]')
    assert pg.errors == []

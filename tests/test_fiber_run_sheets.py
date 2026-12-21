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

"""A fiber's far end dragged over a location puts a barrel there, and on to
a box input patches the rest; a barrel let go on a fiber lands where the
box on it already sits (owner, 2026-12-23, his screen recordings: a drag from
TAC F's end over Mid House Camera Riser did nothing, and the barrels he made
by hand went on TAC G's strands 3 and 4 while CVT 6 sat on its 1 and 2, so
the signal never got there).

The show is test_fiber_plan_tab's, with SX B's output on RUN B and its XD
on RUN B too: the plan the owner had before he started.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_through_location.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import replaces_show, settled  # noqa: E402
from test_fiber_plan_hand_patching import _cab, _dot, _drag, _loc, page, show  # noqa: E402,F401
from test_fiber_plan_tab import _plan, _quiet, _steps, _undo  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# SX B's output runs on RUN B (strands 1-2) and its XD takes RUN B (1-2) too;
# SPARE is a TAC 4 of its own.
PUT_B_JS = replaces_show("""async (ids) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const b = ids.procs[1];
    const plan = (await j('GET', '/api/project')).fiberPlan || {};
    await j('PUT', '/api/project/fiber-plan', {barrels: plan.barrels || [],
        ends: [...(plan.ends || []), {out: `${b.id}:${b.card}:0`, cable: ids.runB, strands: [1, 2]}]});
    await j('PUT', `/api/processors/${b.id}/cvts/${b.box}/fiber-links/p1`, {cable: ids.runB, strands: [1, 2]});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    app.renderLayers();
    app.resetHistory && app.resetHistory('through location');
    return true;
}""")


def _make_fiber(page):
    """The 'Add a new fiber?' question, answered with its default."""
    page.wait_for_selector('.fp-modal')
    page.locator('.fp-modal button', has_text='Make fiber').first.click()


def test_a_fibers_end_dragged_over_a_location_to_a_box_puts_a_barrel_there(page, show):
    page.evaluate(PUT_B_JS, show)
    page.evaluate("() => { window.app._fpRender(); window.app._fpFit(); }")
    page.wait_for_timeout(400)
    before_plan = _plan(page)
    n = _steps(page)
    # RUN B's far end, over HL Truss, let go on the XD's input
    end = _dot(page, f"cab:{show['runB']}:r:0")
    _drag(page, end, _loc(page, show['truss']), _dot(page, show['in_b']))
    _make_fiber(page)
    plan = settled(page, lambda: _plan(page), lambda p: any(b.get('from') == show['runB'] for b in p.get('barrels', [])), 8000)
    _quiet(page)
    bars = [b for b in plan['barrels'] if b['from'] == show['runB']]
    assert len(bars) == 1 and bars[0]['beachId'] == show['truss'], plan['barrels']
    down = bars[0]['to']
    assert down and down not in (show['runA'], show['runB'], show['home'])
    # the XD is on the new fiber, on the strands the barrel lands on
    link = page.evaluate("""([p, b]) => { const pr = window.app.project.processors.find(x => x.id === p);
        return pr.slots[0].card.cvts[0].fiberLinks.p1; }""", [show['procs'][1]['id'], 0])
    lands = page.evaluate("(b) => window.app._fpBarrelLands(window.app._fpAllBarrels().find(x => x.id === b))", bars[0]['id'])
    assert link['cable'] == down
    assert [int(s) for s in link['strands']] == [int(s) for s in lands], (link, lands)
    # the output is still on RUN B, and it was one undo step
    assert any(e['cable'] == show['runB'] for e in plan['ends'])
    assert _steps(page) == n + 1
    _undo(page)
    assert _plan(page).get('barrels') == before_plan.get('barrels')
    assert page.errors == []


def test_a_fibers_end_let_go_on_the_location_is_a_barrel_there_and_no_more(page, show):
    page.evaluate(PUT_B_JS, show)
    page.evaluate("() => { window.app._fpRender(); window.app._fpFit(); }")
    page.wait_for_timeout(400)
    end = _dot(page, f"cab:{show['runB']}:r:0")
    _drag(page, end, _loc(page, show['truss']))
    plan = settled(page, lambda: _plan(page), lambda p: any(b.get('from') == show['runB'] for b in p.get('barrels', [])), 8000)
    _quiet(page)
    bars = [b for b in plan['barrels'] if b['from'] == show['runB']]
    assert len(bars) == 1 and not bars[0].get('to')
    assert page.errors == []


def test_a_barrel_let_go_on_a_fiber_lands_where_the_box_on_it_already_sits(page, show):
    """The owner's TAC G: the XD on its strands 1 and 2, nothing feeding
    them; the barrel landed on 3 and 4 and the signal stopped there."""
    page.evaluate(PUT_B_JS, show)
    # the XD moves to SPARE (RUN A is taken): a new TAC 4 with the box on 1-2
    spare = page.evaluate("""async (ids) => {
        const j = (method, url, body) => fetch(url, {method,
            headers: {'Content-Type': 'application/json'},
            body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
        const made = (await j('POST', '/api/fiber-cables', {kind: 'tac', strands: 4, connector: 'LC duplex', name: 'SPARE'})).fiberCables;
        const id = made[made.length - 1].id, b = ids.procs[1];
        await j('PUT', `/api/processors/${b.id}/cvts/${b.box}/fiber-links/p1`, {cable: id, strands: [1, 2]});
        window.app.project = await j('GET', '/api/project');
        await window.app.refreshProcessors();
        window.app.renderLayers();
        return id;
    }""", show)
    page.evaluate("() => { window.app._fpRender(); window.app._fpFit(); }")
    page.wait_for_timeout(400)
    # RUN B's end onto the location: an open barrel of both strands
    _drag(page, _dot(page, f"cab:{show['runB']}:r:0"), _loc(page, show['truss']))
    plan = settled(page, lambda: _plan(page), lambda p: any(b.get('from') == show['runB'] for b in p.get('barrels', [])), 8000)
    _quiet(page)
    bar = [b for b in plan['barrels'] if b['from'] == show['runB']][0]
    # ... and its dot let go on SPARE
    _drag(page, _dot(page, f"barr:{bar['id']}:0"), _cab(page, spare))
    plan = settled(page, lambda: _plan(page), lambda p: any(b.get('to') == spare for b in p.get('barrels', [])), 8000)
    _quiet(page)
    closed = [b for b in plan['barrels'] if b.get('to') == spare]
    assert closed
    lands = page.evaluate("(id) => window.app._fpBarrelLands(window.app._fpAllBarrels().find(x => x.id === id)).map(Number)", closed[0]['id'])
    assert lands[:2] == [1, 2], (closed, lands)
    assert page.errors == []

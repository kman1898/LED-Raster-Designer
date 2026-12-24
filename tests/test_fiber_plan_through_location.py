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


def _drag_over(page, *points):
    """A drag held a moment on each point it goes by, as a hand does on the
    strand it means."""
    page.mouse.move(*points[0])
    page.mouse.down()
    for x, y in points[1:]:
        page.mouse.move(x, y, steps=10)
        page.wait_for_timeout(160)


def _link(page, ids, n):
    return page.evaluate("""(b) => { const pr = window.app.project.processors.find(x => x.id === b.id);
        return pr.slots[0].card.cvts.find(c => c.id === b.box).fiberLinks.p1; }""", ids['procs'][n])


def _open_all(page):
    page.evaluate("""() => { const a = window.app;
        for (const c of a.getFiberCables()) a._fp.expanded.add('cab:' + c.id);
        a._fpRender(); a._fpFit(); }""")
    page.wait_for_timeout(300)


def _lit(page):
    return sorted(page.evaluate("() => [...document.querySelectorAll('.fp-dot-pick')].map(e => e.getAttribute('data-fp-dot'))"))


def test_a_strand_held_on_lights_up_and_is_the_one_patched(page, show):
    ids = show
    _open_all(page)
    n = _steps(page)
    # SX B's output over RUN B's third strand, and on to its XD
    _drag_over(page, _dot(page, ids['out_b']), _dot(page, f"cab:{ids['runB']}:l:2"), _dot(page, ids['in_b']))
    assert _lit(page) == [f"cab:{ids['runB']}:l:2", f"cab:{ids['runB']}:r:2"]
    page.mouse.up()
    settled(page, lambda: _steps(page), lambda k: k > n, 8000)
    _quiet(page)
    assert _lit(page) == []
    assert _steps(page) == n + 1
    assert _link(page, ids, 1) == {'cable': ids['runB'], 'strands': [3, 4]}
    assert [e['strands'] for e in _plan(page)['ends'] if e['cable'] == ids['runB']] == [[3, 4]]
    assert page.errors == []


def test_a_strand_picked_past_a_location_is_where_the_barrel_lands(page, show):
    ids = show
    page.evaluate(PUT_B_JS, ids)
    page.evaluate("async () => { const a = window.app; await a._fpMakeFiber('tac-12', 'FAR'); }")
    _quiet(page)
    _open_all(page)
    far = page.evaluate("() => window.app.getFiberCables().find(c => c.name === 'FAR').id")
    n = _steps(page)
    _drag_over(page, _dot(page, f"cab:{ids['runB']}:r:0"), _loc(page, ids['truss']), _dot(page, f"cab:{far}:l:4"), _dot(page, ids['in_b']))
    page.mouse.up()
    settled(page, lambda: _steps(page), lambda k: k > n, 8000)
    _quiet(page)
    assert page.locator('#fp-modal-host .fp-modal').count() == 0
    bar = [b for b in _plan(page)['barrels'] if b['from'] == ids['runB']]
    assert len(bar) == 1 and bar[0]['to'] == far and bar[0]['beachId'] == ids['truss']
    assert page.evaluate("(id) => window.app._fpBarrelLands(window.app._fpAllBarrels().find(b => b.id === id))", bar[0]['id']) == [5, 6]
    assert _link(page, ids, 1) == {'cable': far, 'strands': [5, 6]}
    assert _steps(page) == n + 1


def test_a_chain_let_go_on_a_strand_past_a_location_ends_there(page, show):
    ids = show
    page.evaluate(PUT_B_JS, ids)
    page.evaluate("async () => { const a = window.app; await a._fpMakeFiber('tac-12', 'FAR'); }")
    _quiet(page)
    _open_all(page)
    far = page.evaluate("() => window.app.getFiberCables().find(c => c.name === 'FAR').id")
    n = _steps(page)
    _drag_over(page, _dot(page, f"cab:{ids['runB']}:r:0"), _loc(page, ids['truss']), _dot(page, f"cab:{far}:l:6"))
    page.mouse.up()
    settled(page, lambda: _steps(page), lambda k: k > n, 8000)
    _quiet(page)
    bar = [b for b in _plan(page)['barrels'] if b['from'] == ids['runB']]
    assert len(bar) == 1 and bar[0]['to'] == far and bar[0]['toStart'] == 7


def test_a_strand_in_use_is_left_alone_and_said(page, show):
    """HOME's first pair is SX A's: picked for SX B, it stays SX A's."""
    ids = show
    _open_all(page)
    ends = [e for e in _plan(page)['ends'] if e['cable'] == ids['home']]
    a = _link(page, ids, 0)
    n = _steps(page)
    _drag_over(page, _dot(page, ids['out_b']), _dot(page, f"cab:{ids['home']}:l:0"), _dot(page, ids['in_b']))
    page.mouse.up()
    settled(page, lambda: _steps(page), lambda k: k > n, 8000)
    said = page.evaluate("() => document.body.innerText")
    _quiet(page)
    assert 'is not open, so this went on' in said
    now = _plan(page)['ends']
    assert all(e in now for e in ends) and _link(page, ids, 0) == a
    assert _link(page, ids, 1) == {'cable': ids['home'], 'strands': [3, 4]}


def test_an_open_barrel_over_a_strand_to_a_box_goes_on_that_strand(page, show):
    ids = show
    page.evaluate(PUT_B_JS, ids)
    page.evaluate("async () => { const a = window.app; await a._fpMakeFiber('tac-12', 'FAR'); }")
    _quiet(page)
    _drag(page, _dot(page, f"cab:{ids['runB']}:r:0"), _loc(page, ids['truss']))
    plan = settled(page, lambda: _plan(page), lambda p: any(b['from'] == ids['runB'] for b in p['barrels']), 8000)
    _quiet(page)
    _open_all(page)
    bar = [b for b in plan['barrels'] if b['from'] == ids['runB']][0]['id']
    far = page.evaluate("() => window.app.getFiberCables().find(c => c.name === 'FAR').id")
    n = _steps(page)
    _drag_over(page, _dot(page, f"barr:{bar}:0"), _dot(page, f"cab:{far}:l:2"), _dot(page, ids['in_b']))
    assert _lit(page) == [f"cab:{far}:l:2", f"cab:{far}:r:2"]
    page.mouse.up()
    settled(page, lambda: _steps(page), lambda k: k > n, 8000)
    _quiet(page)
    assert _link(page, ids, 1) == {'cable': far, 'strands': [3, 4]}
    assert _steps(page) == n + 1


def test_the_green_line_is_round_the_box_not_round_a_wire(page, show):
    """Owner, 2026-12-23: "sometimes that green highlight doesn't match the
    box size": a fiber with wires had it round the first of them."""
    ids = show
    page.mouse.move(*_dot(page, ids['out_b']))
    page.mouse.down()
    for to in (_cab(page, ids['home']), _loc(page, ids['truss'])):
        page.mouse.move(*to, steps=10)
    got = page.evaluate("() => [...document.querySelectorAll('.fp-via')].map(e => e.classList.contains('fp-bubble') ? 'fiber' : e.hasAttribute('data-fp-mid') ? 'location' : e.tagName)")
    page.mouse.move(*_dot(page, ids['out_b']), steps=4)
    page.mouse.up()
    _quiet(page)
    assert sorted(got) == ['fiber', 'location'], got


ADDS_JS = """() => [...document.querySelectorAll('#fp-stage [data-fp-barrel-add]')].map(b => {
    const r = b.getBoundingClientRect(), z = document.querySelector(`[data-fp-mid="${b.dataset.fpBeach}"]`).getBoundingClientRect();
    const bars = [...document.querySelectorAll('[data-fp-kind="barrel"]')].map(e => e.getBoundingClientRect()).filter(k => k.x >= z.x && k.right <= z.right && k.y >= z.y && k.y <= z.bottom);
    return { at: b.dataset.fpBeach, x: r.x + r.width / 2, y: r.y + r.height / 2, inside: r.x >= z.x && r.right <= z.right && r.y >= z.y && r.bottom <= z.bottom,
             under: bars.every(k => k.bottom <= r.y + 1), bars: bars.length }; })"""


def test_each_location_has_one_plus_barrel_and_a_new_one_starts_with_it(page, show):
    """Owner, 2026-12-23: "there should only be one +barrel per location, and
    the location just start with a +barrel in it"."""
    ids = show
    _open_all(page)
    page.evaluate("""async (ids) => { const a = window.app;
        await a._fpSaveBarrels(a.fiberPlanBarrels(), 'Add Barrel', [5, 6, 7].map(s => ({id: `bar${s}0`, from: ids.home, to: null, beachId: ids.truss, fromStrands: [s]}))); }""", ids)
    _quiet(page)
    new = page.evaluate("""() => new Promise(done => { const a = window.app; a._fpAddLocation(b => done(b.id));
        setTimeout(() => { const m = document.querySelector('.fp-modal'); if (!m) return;
            const i = m.querySelector('input'); if (i) { i.value = 'FOH'; i.dispatchEvent(new Event('input', {bubbles: true})); }
            [...m.querySelectorAll('button')].pop().click(); }, 300); })""")
    _quiet(page)
    page.evaluate("() => window.app._fpFit()")
    page.wait_for_timeout(300)
    adds = {a['at']: a for a in page.evaluate(ADDS_JS)}
    assert set(adds) >= {ids['truss'], new} and len(adds) == len(page.evaluate(ADDS_JS)) == page.locator('#fp-stage [data-fp-mid]').count()
    assert all(a['inside'] and a['under'] for a in adds.values()), adds
    assert adds[ids['truss']]['bars'] >= 4 and adds[new]['bars'] == 0
    # a strand let go on the empty location's makes its first barrel
    n = _steps(page)
    _drag(page, _dot(page, f"cab:{ids['home']}:r:7"), (adds[new]['x'], adds[new]['y']))
    settled(page, lambda: _steps(page), lambda k: k > n, 8000)
    _quiet(page)
    assert [b['fromStrands'] for b in _plan(page)['barrels'] if b.get('beachId') == new] == [[8]]
    assert page.errors == []


def test_on_paper_a_wire_past_a_location_runs_clear_of_it(page, show):
    """Owner, 2026-12-23, his printed plan: "lots of overlap on this". SX B's
    run on RUN B goes past HOME and HL Truss, and touches neither."""
    page.evaluate(PUT_B_JS, show)
    got = page.evaluate("""(ids) => { const a = window.app;
        return a._fpPrinting(null, () => {
            const m = a._fpModel(), L = a._fpLayout(m), b = ids.procs[1];
            const from = L.dots.get(`${b.id}:${b.card}:0`), bub = L.cables.find(c => c.cable.id === ids.runB);
            const rects = [...L.mids.filter(z => !z.down && !z.empty), L.cables.find(c => c.cable.id === ids.home)].map(r => ({x: r.x, y: r.y, w: r.w, h: r.h}));
            const hits = [];
            for (const s of [1, 2]) { const y2 = a._fpSlotY(bub, s), dx = (bub.x - from.x) / 2;
                for (let i = 0; i <= 200; i++) { const t = i / 200, v = 1 - t;
                    const x = v*v*v*from.x + 3*v*v*t*(from.x+dx) + 3*v*t*t*(bub.x-dx) + t*t*t*bub.x, y = (v*v*v+3*v*v*t)*from.y + (3*v*t*t+t*t*t)*y2;
                    if (rects.some(r => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h)) hits.push([x, y]); } }
            // the barrels went along with their location
            const inside = L.barrels.every(k => { const z = L.mids.find(q => q.beachId === (k.bar.beachId || '')); return k.node.y > z.y && k.node.y < z.y + z.h; });
            return { past: rects.every(r => bub.x > r.x + r.w), rects: rects.length, hits: hits.length, inside };
        }); }""", show)
    assert got == {'past': True, 'rects': 2, 'hits': 0, 'inside': True}

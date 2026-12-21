"""The Fiber Plan tab (app-fiber-plan.js) in the browser, on a made-up show:
two SX40s at Video World, each XD feeding a screen of its own; a TAC 12
home run, a barrel at HL Truss onto a TAC 4 to the first XD, and a spare
TAC 4.

What this file pins:

* The tab is there (its button and its view), and it draws the processors,
  the locations, the barrel, the fibers, the boxes and the screens.
* A drag from the second SX40's output over the home run and the HL Truss
  location, let go on its XD, makes exactly the barrel record it should
  (the home run's next free strands onto the spare TAC 4) and the output's
  end, as ONE undo step.
* Unpatch, Delete fiber, Delete location and Auto patch are each one undo
  step, and Undo puts the show back.
* A box that feeds a locked screen keeps its fiber: an unpatch, a delete
  and a BiDi switch are refused with the designer's locked error, nothing
  changes and no step is taken.
* Pan and zoom move the drawing without drawing it again.
* Auto patch never follows an Undo or a Redo: a box an undo brings back
  stays as it was, and the Redo is still there and works.
* Auto patch on or off and its mode are a setting, not an edit: Undo and
  Redo past the moment it was switched leave it as it is, on the page and
  in the show the server holds, and take no step of their own.
* Barrels are one per strand, LC duplex included (owner, 2026-12-21):
  two one-strand barrels on one pair are two barrels in the drawing, in
  the panel and on the pull list, and the tab's count adds up to the pull
  list's.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_tab.py
"""
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show, settled  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    context.close()


# Two SX40s at Video World, a screen fed by each one's first XD, the HL
# Truss location, a TAC 12 home run, a TAC 4 to SX A's XD through a barrel
# at HL Truss (home run strands 1-2 onto its 1-2), and a spare TAC 4.
SHOW_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url}: ${out.error || r.status}`);
            return out;
        });
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'fiberSignals', 'fiberPlan', 'pullSheetEdits', 'binder']) delete proj[k];
    await j('PUT', '/api/project', proj);
    const vw = (await j('POST', '/api/beaches', {name: 'Video World'})).beach.id;
    const truss = (await j('POST', '/api/beaches', {name: 'HL Truss'})).beach.id;
    const last = (list) => list[list.length - 1];
    const procs = [];
    for (const name of ['SX A', 'SX B']) {
        const made = last((await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name})).processors);
        await j('PUT', `/api/processors/${made.id}`, {beachId: vw});
        procs.push({id: made.id, card: made.slots[0].card.id, box: made.slots[0].card.cvts[0].id});
    }
    const cable = async (name, strands) => last((await j('POST', '/api/fiber-cables',
        {kind: 'tac', strands, connector: 'LC duplex', name})).fiberCables).id;
    const home = await cable('HOME', 12), runA = await cable('RUN A', 4), runB = await cable('RUN B', 4);
    await j('PUT', `/api/processors/${procs[0].id}/cvts/${procs[0].box}/fiber-links/p1`, {cable: runA, strands: [1, 2]});
    await j('PUT', '/api/project/fiber-plan', {barrels: [{id: 'bar1', from: home, to: runA, beachId: truss, fromStrands: [1, 2]}],
                                              ends: [{out: `${procs[0].id}:${procs[0].card}:0`, cable: home, strands: [1, 2]}]});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_plan_tab');
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.resetHistory ? app.resetHistory('Fiber Plan test') : null;
    return {vw, truss, home, runA, runB, procs};
}""")


def _open(page, e2e_server):
    open_app(page)
    page.errors.clear()
    ids = page.evaluate(SHOW_JS)
    fed = page.evaluate(FEED_JS)
    assert fed == 2, f'both XDs feed a screen ({fed})'
    page.evaluate("() => { window.app.resetHistory && window.app.resetHistory('Fiber Plan test'); }")
    page.click('[data-mode="fiber-plan"]')
    page.wait_for_function("() => { const a = window.app; return a._fp && a._fp.active && a._fp.model && document.querySelectorAll('#fp-stage .fp-proc').length >= 2; }")
    return ids


def _steps(page):
    return page.evaluate("() => window.app.historyIndex")


def _plan(page):
    return page.evaluate("() => JSON.parse(JSON.stringify(window.app.project.fiberPlan || {}))")


def _links(page):
    return page.evaluate("""() => {
        const out = {};
        for (const p of window.app.project.processors || []) for (const s of p.slots || [])
            for (const b of ((s.card || {}).cvts || [])) if (b.fiberLinks) out[b.id] = JSON.parse(JSON.stringify(b.fiberLinks));
        return out;
    }""")


def _cables(page):
    return page.evaluate("() => (window.app.project.fiberCables || []).map(c => c.name)")


def _quiet(page):
    """Every request of the gesture answered and its step taken."""
    page.wait_for_function("() => !(window.app._fp && window.app._fp.gesture) && !(window.app._historyWritesOut > 0)")


def _undo(page):
    page.evaluate("() => window.app.undo()")
    page.wait_for_timeout(300)
    _quiet(page)


def test_the_tab_is_there_and_draws_the_show(page, e2e_server):
    ids = _open(page, e2e_server)
    assert page.is_visible('#fp-view')
    assert page.locator('.view-tab[data-mode="fiber-plan"]').inner_text().strip() == 'Fiber Plan'
    drawn = page.evaluate("""(ids) => {
        const q = (sel) => [...document.querySelectorAll('#fp-stage ' + sel)];
        return {
            procs: q('.fp-proc .fp-dev-name').map(n => n.textContent),
            zones: q('.fp-zone-name').map(n => n.textContent),
            barrels: q('[data-fp-kind="barrel"]').map(n => n.getAttribute('data-fp-id')),
            chips: q('.fp-barrel-ch').length,
            cables: q('[data-fp-kind="cable"]').map(n => n.getAttribute('data-fp-id')),
            boxes: q('.fp-box').length,
            screens: q('.fp-screen-name').map(n => n.textContent),
            wires: q('path.fp-wire[data-fp-link]').length,
        };
    }""", ids)
    assert any('SX A' in t for t in drawn['procs']) and any('SX B' in t for t in drawn['procs'])
    assert 'VIDEO WORLD' in [z.upper() for z in drawn['zones']] and 'HL TRUSS' in [z.upper() for z in drawn['zones']]
    assert drawn['barrels'] == ['bar1']
    # one barrel for every strand, LC duplex included: strands 1-2 are two
    assert drawn['chips'] == 2
    assert {ids['home'], ids['runA']} <= set(drawn['cables'])
    assert drawn['boxes'] >= 2
    assert len([s for s in drawn['screens'] if s.startswith('FEED')]) == 2
    assert drawn['wires'] > 0
    # the panel says how the barrel counts, the pull list's way
    page.evaluate("() => { window.app._fpSelect('barrel', 'bar1'); }")
    text = page.locator('#fp-inspector').inner_text()
    assert '2 × LC duplex barrels' in text and 'one for every strand' in text


def test_a_drag_through_a_location_makes_the_barrel_record(page, e2e_server):
    ids = _open(page, e2e_server)
    sx_b = ids['procs'][1]
    out = f"{sx_b['id']}:{sx_b['card']}:0"
    box_in = f"{sx_b['box']}:p1"
    before = _steps(page)

    def center(sel):
        b = page.locator(sel).first.bounding_box()
        assert b, sel
        return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2

    page.evaluate("() => window.app._fpFit()")
    x0, y0 = center(f'[data-fp-dot="{out}"]')
    hx, hy = center(f'[data-fp-kind="cable"][data-fp-id="{ids["home"]}"]')
    mx, my = center(f'[data-fp-mid="{ids["truss"]}"]')
    bx, by = center(f'[data-fp-dot="{box_in}"]')
    page.mouse.move(x0, y0)
    page.mouse.down()
    for (x, y) in ((hx, hy), (mx, my), (bx, by)):
        page.mouse.move(x, y, steps=12)
    page.mouse.up()
    settled(page, lambda: len(_plan(page).get('barrels', [])), lambda n: n == 2, 8000)
    _quiet(page)
    plan = _plan(page)
    assert plan['barrels'] == [
        {'id': 'bar1', 'from': ids['home'], 'to': ids['runA'], 'beachId': ids['truss'], 'fromStrands': [1, 2]},
        {'id': 'bar2', 'from': ids['home'], 'to': ids['runB'], 'beachId': ids['truss'], 'fromStrands': [3, 4]},
    ]
    assert {'out': out, 'cable': ids['home'], 'strands': [3, 4]} in plan['ends']
    assert _links(page)[sx_b['box']]['p1'] == {'cable': ids['runB'], 'strands': [1, 2]}
    assert _steps(page) == before + 1, 'the drag is one undo step'
    _undo(page)
    assert len(_plan(page)['barrels']) == 1
    assert 'p1' not in (_links(page).get(sx_b['box']) or {})


@pytest.mark.parametrize('gesture', ['unpatch', 'delete-fiber', 'delete-location', 'auto-patch'])
def test_each_gesture_is_one_undo_step(page, e2e_server, gesture):
    ids = _open(page, e2e_server)
    sx_a = ids['procs'][0]
    plan0, links0, cables0 = _plan(page), _links(page), _cables(page)
    before = _steps(page)
    if gesture == 'unpatch':
        page.evaluate("(c) => window.app._fpUnpatch({ kind: 'cable', cable: c, strands: [1, 2] }, 'run')", ids['runA'])
    elif gesture == 'delete-fiber':
        page.evaluate("(c) => window.app._fpDeleteCables([c])", ids['home'])
    elif gesture == 'delete-location':
        page.evaluate("(b) => window.app._fpDeleteLocationNow(b, window.app.beachById(b))", ids['truss'])
    else:
        page.evaluate("() => window.app._fpAutoPatchAll(true)")
    settled(page, lambda: (_plan(page), _links(page), _cables(page)), lambda now: now != (plan0, links0, cables0), 8000)
    _quiet(page)
    page.wait_for_timeout(300)
    if gesture == 'unpatch':
        assert 'p1' not in (_links(page).get(sx_a['box']) or {})
        assert _plan(page).get('barrels') == [] and _plan(page).get('ends') == []
    elif gesture == 'delete-fiber':
        assert 'HOME' not in _cables(page) and _plan(page).get('barrels') == []
    elif gesture == 'delete-location':
        assert page.evaluate("(b) => !window.app.beachById(b)", ids['truss'])
        assert _plan(page).get('barrels') == []
    else:
        assert _links(page)[ids['procs'][1]['box']]['p1']['cable']
    assert _steps(page) == before + 1, f'{gesture} is one undo step'
    _undo(page)
    assert (_plan(page).get('barrels'), _links(page), _cables(page)) == (plan0.get('barrels'), links0, cables0)


def test_a_box_that_feeds_a_locked_screen_keeps_its_fiber(page, e2e_server):
    ids = _open(page, e2e_server)
    sx_a = ids['procs'][0]
    screen = page.evaluate("""(boxId) => {
        const app = window.app;
        const b = app._fpState().model.byBox.get(boxId);
        const l = app._fpBoxLayers(b.box, true)[0];
        return { id: l.id, name: l.name };
    }""", sx_a['box'])
    page.evaluate("""async (id) => {
        await fetch(`/api/layer/${id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})});
        const l = window.app.project.layers.find(x => String(x.id) === String(id)); l.locked = true;
    }""", screen['id'])
    plan0, links0, cables0 = _plan(page), _links(page), _cables(page)
    before = _steps(page)
    want = f"{screen['name']} is locked. Unlock it to change it."
    for js in ["(c) => window.app._fpUnpatch({ kind: 'cable', cable: c, strands: [1, 2] }, 'run')",
               "(c) => window.app._fpDeleteCables([c])",
               "(c) => window.app._fpSetLinkMode(`${window.app._fpState().model.boxes[0].id}:p1`, true)"]:
        page.evaluate("() => { const h = document.getElementById('app-toast-host'); if (h) h.innerHTML = ''; }")
        page.evaluate(js, ids['runA'] if 'Unpatch' in js else ids['home'])
        page.wait_for_timeout(400)
        toast = page.evaluate("() => (document.getElementById('app-toast-host') || {}).innerText || ''")
        assert want in toast, js
    assert (_plan(page), _links(page), _cables(page)) == (plan0, links0, cables0)
    assert _steps(page) == before


def test_pan_and_zoom_never_draw_the_plan_again(page, e2e_server):
    _open(page, e2e_server)
    renders = page.evaluate("""async () => {
        const a = window.app; let n = 0;
        const ren = a._fpRender; a._fpRender = function (...x) { n++; return ren.apply(this, x); };
        const host = document.getElementById('fp-canvas'); const r = host.getBoundingClientRect();
        const at = { clientX: r.left + 300, clientY: r.top + 300, bubbles: true, cancelable: true };
        for (let i = 0; i < 20; i++) {
            host.dispatchEvent(new WheelEvent('wheel', { ...at, deltaY: -20, ctrlKey: true }));
            host.dispatchEvent(new WheelEvent('wheel', { ...at, deltaX: 8, deltaY: 5 }));
            await new Promise(res => requestAnimationFrame(res));
        }
        a._fpRender = ren;
        return n;
    }""")
    assert renders == 0
    zoom0 = page.evaluate("() => window.app._fp.zoom")
    box = page.locator('#fp-canvas').bounding_box()
    page.evaluate("() => { window.__fpRenders = 0; const a = window.app; const ren = a._fpRender; a.__fpRen = ren; a._fpRender = function (...x) { window.__fpRenders++; return ren.apply(this, x); }; }")
    pan0 = page.evaluate("() => [window.app._fp.panX, window.app._fp.panY]")
    page.mouse.move(box['x'] + 500, box['y'] + 400)
    page.mouse.down(button='middle')
    page.mouse.move(box['x'] + 650, box['y'] + 480, steps=20)
    page.mouse.up(button='middle')
    pan1 = page.evaluate("() => [window.app._fp.panX, window.app._fp.panY]")
    n = page.evaluate("() => { const a = window.app; a._fpRender = a.__fpRen; return window.__fpRenders; }")
    assert n == 0
    assert pan1 != pan0 and zoom0 != 1


def _redo(page):
    page.evaluate("() => window.app.redo()")
    page.wait_for_timeout(300)
    _quiet(page)


def _can_redo(page):
    return page.evaluate("() => window.app.historyIndex < window.app.history.length - 1")


def test_auto_patch_never_follows_an_undo_or_a_redo(page, e2e_server):
    ids = _open(page, e2e_server)
    sx_b = ids['procs'][1]
    # Auto patch on (a setting: no undo puts it back, and every step's copy
    # of the show holds it too)
    page.evaluate("() => window.app._fpSaveSettings({ autoPatch: { on: true, mode: 'auto' } })")
    page.wait_for_function("() => window.app.fiberPlanSettings().autoPatch.on")
    page.evaluate("() => window.app.resetHistory('Fiber Plan test')")
    page.wait_for_timeout(1500)                       # a poll has seen the boxes
    # Auto patch, then undo it and redo it: the Redo works
    page.evaluate("() => window.app._fpAutoPatchAll(true)")
    settled(page, lambda: _links(page).get(sx_b['box']), lambda now: bool(now), 8000)
    _quiet(page)
    patched = _links(page)[sx_b['box']]['p1']
    _undo(page)
    page.wait_for_timeout(1500)
    assert 'p1' not in (_links(page).get(sx_b['box']) or {}) and _can_redo(page)
    _redo(page)
    assert _links(page)[sx_b['box']]['p1'] == patched
    _undo(page)
    # a box taken out (a real edit), then brought back by Undo: it comes
    # back bare, as it was, and Auto patch leaves it so - the Redo stays
    at = _steps(page)
    page.evaluate("(b) => window.app._processorRequest(`/api/processors/${b.id}/cvts/${b.box}`, 'DELETE', undefined, 'Remove Box')", sx_b)
    settled(page, lambda: page.evaluate("(b) => !!window.app.fiberBoxById(b)", sx_b['box']), lambda now: not now, 8000)
    _quiet(page)
    assert _steps(page) == at + 1
    page.wait_for_timeout(1500)
    _undo(page)
    assert page.evaluate("(b) => !!window.app.fiberBoxById(b)", sx_b['box'])
    page.wait_for_timeout(2500)                       # several polls
    assert _steps(page) == at and _can_redo(page), 'an Undo was followed by an Auto patch'
    assert 'p1' not in (_links(page).get(sx_b['box']) or {})
    _redo(page)
    page.wait_for_timeout(1500)
    assert not page.evaluate("(b) => !!window.app.fiberBoxById(b)", sx_b['box'])
    assert _steps(page) == at + 1
    page.evaluate("() => window.app._fpSaveSettings({ autoPatch: { on: false } })")


def _stored_auto_patch(page):
    return page.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => (p.fiberPlan || {}).autoPatch || null)")


def test_auto_patch_stays_as_it_is_through_undo_and_redo(page, e2e_server):
    ids = _open(page, e2e_server)
    home, run_a, run_b, truss = ids['home'], ids['runA'], ids['runB'], ids['truss']
    base = _steps(page)
    # an edit, then Auto patch switched on (Duplex), then another edit
    page.evaluate("""([home, runB, truss]) => window.app._fpSaveBarrels([...window.app.fiberPlanBarrels(),
        { id: 'barA', from: home, to: runB, beachId: truss, fromStrands: [3, 4] }], 'Add Barrel')""",
                  [home, run_b, truss])
    settled(page, lambda: len(_plan(page).get('barrels', [])), lambda n: n == 2, 8000)
    _quiet(page)
    assert _steps(page) == base + 1
    page.evaluate("() => window.app._fpSaveSettings({ autoPatch: { on: true, mode: 'duplex' } })")
    page.wait_for_function("() => window.app.fiberPlanSettings().autoPatch.on")
    want = {'on': True, 'mode': 'duplex'}
    assert _stored_auto_patch(page) == want
    assert _steps(page) == base + 1, 'switching Auto patch is no undo step'
    page.evaluate("(c) => window.app._fpUnpatch({ kind: 'cable', cable: c, strands: [1, 2] }, 'run')", run_a)
    settled(page, lambda: _plan(page).get('ends'), lambda now: now == [], 8000)
    _quiet(page)
    assert _steps(page) == base + 2
    after = {k: v for k, v in _plan(page).items() if k != 'autoPatch'}
    length = page.evaluate("() => window.app.history.length")
    # back past the moment it was switched on: the edits go, the setting stays
    _undo(page)
    _undo(page)
    page.wait_for_timeout(1500)                       # several polls: no Auto patch step follows
    _quiet(page)
    assert _steps(page) == base and _can_redo(page)
    assert page.evaluate("() => window.app.history.length") == length
    assert len(_plan(page).get('barrels', [])) == 1 and _plan(page).get('ends')
    assert page.evaluate("() => window.app.fiberPlanSettings().autoPatch") == want
    assert _stored_auto_patch(page) == want
    # and forward again
    _redo(page)
    _redo(page)
    page.wait_for_timeout(1500)
    _quiet(page)
    assert _steps(page) == base + 2 and page.evaluate("() => window.app.history.length") == length
    assert {k: v for k, v in _plan(page).items() if k != 'autoPatch'} == after
    assert page.evaluate("() => window.app.fiberPlanSettings().autoPatch") == want
    assert _stored_auto_patch(page) == want
    # switched off, it stays off through Undo the same way
    page.evaluate("() => window.app._fpSaveSettings({ autoPatch: { on: false, mode: 'auto' } })")
    page.wait_for_function("() => !window.app.fiberPlanSettings().autoPatch.on")
    _undo(page)
    assert page.evaluate("() => window.app.fiberPlanSettings().autoPatch") == {'on': False, 'mode': 'auto'}
    assert _stored_auto_patch(page) == {'on': False, 'mode': 'auto'}
    assert page.errors == []


def test_barrels_are_one_per_strand_in_the_tab_and_on_the_pull_list(page, e2e_server):
    ids = _open(page, e2e_server)
    home, run_b, truss = ids['home'], ids['runB'], ids['truss']
    page.evaluate("""([home, runB, truss]) => window.app._fpSaveBarrels([...window.app.fiberPlanBarrels(),
        { id: 'barA', from: home, to: runB, beachId: truss, fromStrands: [3] },
        { id: 'barB', from: home, to: runB, beachId: truss, fromStrands: [4], toStart: 2 }], 'Add Barrel')""",
                  [home, run_b, truss])
    _quiet(page)
    page.wait_for_function("() => (window.app.project.fiberPlan.barrels || []).length === 3")
    page.evaluate("() => window.app._fpRender()")
    # bar1 joins two strands (two barrels), barA and barB one each
    marks = page.eval_on_selector_all('#fp-stage .fp-barrel-ch', 'els => els.map(e => e.textContent)')
    assert marks == ['BARREL'] * 4, marks
    counts = page.evaluate("""() => {
        const a = window.app, out = {};
        for (const b of a.fiberPlanBarrels()) { const r = a.fiberBarrelPull(b); out[b.id] = [r.qty, r.shared]; }
        return out;
    }""")
    assert counts == {'bar1': [2, 0], 'barA': [1, 0], 'barB': [1, 0]}, counts
    # the tab's count adds up to the pull list's, through the same rule
    assert sum(q for q, _ in counts.values()) == page.evaluate("() => window.app.fiberPickRows().counts.barrels") == 4
    page.evaluate("() => { const a = window.app; a._fp.selected = { kind: 'barrel', id: 'barB' }; a._fpRender(); }")
    panel = page.text_content('#fp-inspector')
    assert 'one for every strand' in panel and 'Shared' not in panel, panel
    assert page.evaluate("() => window.app.fiberBarrelPullText({ id: 'barB' })") == '1 × LC duplex barrel'

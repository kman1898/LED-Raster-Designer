"""The Fiber Plan tab finds each box's screens once, not on every redraw.

The owner, on a show of eleven processors: "i am noticing major lag on my
fiber page on this show similar to that of the power stuff. so we need to
optimize this a ton". One click there took half a second, and a unit being
dragged moved twice a second: to say which screens a box feeds, every
redraw walked a screen's whole port plan (calculatePortAssignments) again
for every port of every box, and a drag redraws on every frame.

What this module holds, with real gestures:

  - the first drawing walks each wall once, however many ports its boxes
    have; a click, a unit dragged across the plan, a pan and a zoom after
    it walk none;
  - after each edit the tab reads what a fresh look finds, never the
    screens from before it: a screen hidden and shown again, renamed, its
    port order and bit depth, the cabinets of a group's screen hidden and
    the group taken apart, the ports taken off, undo and redo, another
    copy of the show put in place, and a lock (its boxes refuse, the
    screen hidden or not);
  - a screen hidden or shown with its eye button redraws the open tab;
  - the moving light holds still while the plan is panned (fp-panning) and
    runs on as the button comes up, as a scroll comes to rest and as a zoom
    starts.

Counts, not clocks: nothing here times anything.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_speed.py
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app, replaces_show  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Two walls of 8 x 4 on an SX40 each, its ports in order on its XDs.
SEED_JS = replaces_show(r"""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const app = window.app;
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'fiberPlan', 'pullSheetEdits', 'binder']) delete proj[k];
    await j('PUT', '/api/project', proj);
    const out = {screens: [], cards: []};
    for (const [n, name] of ['Wall A', 'Wall B'].entries()) {
        const l = await j('POST', '/api/layer/add', {name, columns: 8, rows: 4,
            cabinet_width: 256, cabinet_height: 256, offset_x: n * 2100, offset_y: 0});
        await j('PUT', `/api/layer/${l.id}`, {processorType: 'brompton', bitDepth: 8, frameRate: 60, flowPattern: 'tl-h'});
        const st = await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name: `SX ${n + 1}`});
        out.screens.push(l.id);
        out.cards.push(st.processors[st.processors.length - 1].slots[0].card.id);
        app.project = await j('GET', '/api/project');
        await app.refreshProcessors();
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
            {layerId: String(l.id), cardId: out.cards[n]}, null, 'Fill Ports In Order');
    }
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_plan_speed');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.resetHistory('Initial State');
    return out;
}""")

# Port plans walked by the Fiber Plan (inside its model), and the redraws.
COUNT_JS = """() => {
    if (window.__fps) return;
    const a = window.app, c = window.__fps = {walks: 0, renders: 0, in: 0};
    const wrap = (name, before, after) => { const f = a[name];
        a[name] = function (...x) { before(); try { return f.apply(this, x); } finally { if (after) after(); } }; };
    wrap('_fpModel', () => { c.in += 1; }, () => { c.in -= 1; });
    wrap('calculatePortAssignments', () => { if (c.in) c.walks += 1; });
    wrap('_fpRender', () => { c.renders += 1; });
}"""

# Each box's screens as the tab has them, and as a fresh look finds them.
READ_JS = """() => {
    const a = window.app, names = (list) => list.map(l => l.name).join('+');
    const boxes = a._fiberAllBoxes().map(b => b.box);
    const read = (f) => boxes.map(b => `${b.id}:${names(f(b, false))}|${names(f(b, true))}`);
    const live = new Set(a.project.layers);
    return {kept: read((b, all) => a._fpBoxLayers(b, all)),
            fresh: read((b, all) => a._fpBoxLayersNow(b, all, new Map())),
            own: boxes.every(b => a._fpBoxLayers(b, true).every(l => live.has(l)))};
}"""


@pytest.fixture(scope="module")
def world(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    pg.evaluate(COUNT_JS)
    yield pg
    assert pg.errors == [], pg.errors
    context.close()


@pytest.fixture
def page(world):
    world.click('[data-mode="pixel-map"]')
    world.ids = world.evaluate(SEED_JS)
    rig.open_tab(world)
    return world


def _reset(page):
    page.evaluate("() => { window.__fps.walks = 0; window.__fps.renders = 0; }")


def _count(page):
    return page.evaluate("() => [window.__fps.walks, window.__fps.renders]")


def _true(page):
    """The tab's screens, after checking a fresh look finds the same."""
    got = page.evaluate(READ_JS)
    assert got['kept'] == got['fresh']
    assert got['own'], 'a screen of the show before was handed back'
    return got['kept']


def _put(page, screen, fields):
    page.evaluate("""async ([id, fields]) => {
        const l = window.app.project.layers.find(x => x.id === id);
        Object.assign(l, fields);
        await window.app.updateLayers([l]);
    }""", [screen, fields])
    rig.quiet(page)


def _sprite(page, n):
    return page.locator('#fp-stage .fp-box .fp-sprite').nth(n)


def test_a_wall_is_walked_once_and_then_not_again(page):
    fed = [s for s in _true(page) if 'Wall' in s]
    assert len(fed) >= 2, 'the walls are on their boxes'
    # the show changed: the next drawing walks each wall once
    page.evaluate("() => { window.app._fp.runs = null; }")
    _reset(page)
    page.evaluate("() => window.app._fpRender()")
    walks, renders = _count(page)
    assert renders == 1 and walks == 2

    _reset(page)
    for n in range(3):
        _sprite(page, n).click()
    x, y = rig.at(page, '#fp-stage .fp-proc .fp-sprite')
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 60, y + 40, steps=12)
    page.wait_for_timeout(60)
    mid = _count(page)
    page.mouse.move(x, y, steps=4)
    page.mouse.up()
    rig.quiet(page)
    assert mid[1] >= 6, 'the unit is drawn as it is dragged'
    assert _count(page)[0] == 0
    _reset(page)
    page.mouse.move(x + 300, y + 200)
    page.mouse.down(button='middle')
    page.mouse.move(x + 380, y + 260, steps=8)
    page.mouse.up(button='middle')
    page.mouse.wheel(0, 60)
    page.wait_for_timeout(300)
    assert _count(page) == [0, 0], 'a pan redraws nothing'


def test_every_edit_shows(page):
    a, b = page.ids['screens']
    start = _true(page)
    seen = [start]

    def changed(why):
        now = _true(page)
        assert now != seen[-1], why
        seen.append(now)
        return now

    page.evaluate("(id) => window.app.toggleLayerVisibility(id)", a)
    rig.quiet(page)
    now = changed('a hidden screen')
    assert not any('Wall A' in s.split('|')[0] for s in now), 'it is off the drawing'
    page.evaluate("(id) => window.app.toggleLayerVisibility(id)", a)
    rig.quiet(page)
    assert changed('shown again') == start

    # plans that may or may not move a box: read right either way
    for fields in ({'flowPattern': 'br-v'}, {'bitDepth': 12}, {'portMappingMode': 'max-capacity'},
                   {'flowPattern': 'tl-h', 'bitDepth': 8, 'portMappingMode': 'organized'}):
        _put(page, b, fields)
        _true(page)

    # Wall A renamed: the name comes off the screen as it is now
    _put(page, a, {'name': 'Wall Z'})
    assert any('Wall Z' in s for s in changed('a new name'))


# The two walls as one group of 6 x 4 each, side by side, its ports filled to
# the brim so they cross from one screen to the other, on the first SX40.
GROUP_JS = replaces_show(r"""async ([a, b, card]) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const app = window.app;
    for (const [n, id] of [a, b].entries()) await j('PUT', `/api/layer/${id}`,
        {columns: 6, portMappingMode: 'max-capacity', offset_x: n * 1536, offset_y: 0});
    for (const id of [a, b]) await j('POST', '/api/port-assignments/unpin', {layerId: String(id)});
    const proj = await j('GET', '/api/project');
    proj.groups = [{id: 'g1', name: 'Wall', layer_ids: [a, b]}];
    await j('PUT', '/api/project', proj);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_plan_speed_group');
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
        {layerId: String(a), cardId: card}, null, 'Fill Ports In Order');
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_plan_speed_group');
    await app.refreshPortAssignment();
    app.resetHistory('Initial State');
}""")


def test_a_grouped_wall_whose_ports_cross_its_screens(page):
    a, b = page.ids['screens']
    page.evaluate(GROUP_JS, [a, b, page.ids['cards'][0]])
    rig.open_tab(page)
    both = _true(page)
    assert any('Wall A' in s and 'Wall B' in s for s in both), 'a box feeds both screens'
    hide = """([id, on]) => window.app.project.layers.find(l => l.id === id)
        .panels.forEach(p => { p.hidden = on; })"""
    page.evaluate(hide, [b, True])
    one = _true(page)
    assert any('Wall A' in s for s in one) and not any('Wall B' in s for s in one)
    page.evaluate(hide, [b, False])
    assert _true(page) == both
    page.evaluate("() => { window.app.project.groups[0].layer_ids.reverse(); }")
    _true(page)
    page.evaluate("() => { window.app.project.groups = []; }")
    assert _true(page) != both, 'on its own, each screen has its own ports'


def test_moved_ports_undo_and_another_copy_of_the_show(page):
    a, _ = page.ids['screens']
    start = _true(page)
    # every port of Wall A off its card
    page.evaluate("""async (id) => {
        await window.app._assignmentRequest('/api/port-assignments/unpin', 'POST', {layerId: String(id)}, null, 'Clear Ports');
    }""", a)
    rig.quiet(page)
    gone = _true(page)
    if gone == start:
        pytest.fail('the ports did not come off')
    rig.undo(page)
    assert _true(page) == start
    rig.redo(page)
    assert _true(page) == gone
    rig.undo(page)
    # the same show read again: new objects, the same answers
    page.evaluate("""async () => {
        const app = window.app;
        app.project = JSON.parse(JSON.stringify(app.project));
        app.dedupeProjectLayers('fiber_plan_speed_copy');
    }""")
    assert _true(page) == start


def test_a_lock_made_after_the_drawing_holds(page):
    a, _ = page.ids['screens']
    box = page.evaluate("""(id) => window.app._fp.model.boxes.find(b => b.layers.some(l => l.id === id)).id""", a)
    assert page.evaluate("(b) => window.app._fpLockedFor([b]).map(l => l.name)", box) == []
    page.evaluate("(id) => { window.app.project.layers.find(l => l.id === id).locked = true; }", a)
    assert page.evaluate("(b) => window.app._fpLockedFor([b]).map(l => l.name)", box) == ['Wall A']


def test_the_eye_button_redraws_the_open_tab(page):
    a, _ = page.ids['screens']
    tile = page.locator(f'#fp-stage [data-fp-kind="screen"][data-fp-id="{a}"]')
    assert tile.count() == 1
    eye = page.locator(f'.layer-visibility-btn[onclick*="({a})"]')
    eye.click()
    tile.wait_for(state='detached', timeout=5000)
    _true(page)
    eye.click()
    tile.wait_for(state='attached', timeout=5000)
    _true(page)


def test_a_locked_screen_holds_its_fiber_while_it_is_hidden(page):
    """Hidden with its eye button, a locked screen is off the drawing and
    still never changes: its box's fiber is refused with the locked error."""
    a, _ = page.ids['screens']
    box = page.evaluate("(id) => window.app._fp.model.boxes.find(b => b.layers.some(l => l.id === id)).id", a)
    held = "(b) => window.app._fpLockedFor([b]).map(l => l.name)"
    page.evaluate("(id) => window.app.createFiberCable({ kind: 'tac', strands: 12, connector: 'LC duplex' }).then(() => window.app.toggleLayerVisibility(id))", a)
    rig.quiet(page)
    assert page.evaluate(held, box) == [], 'hidden and not locked'
    _put(page, a, {'locked': True})
    rig.open_tab(page)
    assert page.evaluate(held, box) == ['Wall A']
    assert not any('Wall A' in s.split('|')[0] for s in _true(page)), 'it stays off the drawing'
    out, box_in = next(o for o in rig.outs(page) if o[1] and o[1].startswith(f'{box}:'))
    cable = page.evaluate("() => window.app.getFiberCables()[0].id")
    before = rig.show(page)
    for start in (out, box_in):
        rig.hush(page)
        rig.drag(page, rig.dot(start), rig.bubble(cable))
        assert 'Wall A is locked. Unlock it to change it.' in rig.toast(page)
        assert rig.show(page) == before
    # shown again, and unlocked while hidden: the kept answers follow
    page.evaluate("(id) => window.app.toggleLayerVisibility(id)", a)
    rig.quiet(page)
    assert page.evaluate(held, box) == ['Wall A']
    assert any('Wall A' in s.split('|')[0] for s in _true(page))
    page.evaluate("(id) => window.app.toggleLayerVisibility(id)", a)
    rig.quiet(page)
    _put(page, a, {'locked': False})
    assert page.evaluate(held, box) == []


def test_the_light_holds_still_through_a_pan(page):
    lit = "() => getComputedStyle(document.querySelector('#fp-stage')).willChange"
    assert page.evaluate(lit) == 'opacity'
    on = "() => document.getElementById('fp-canvas').classList.contains('fp-panning')"
    # empty plan, clear of every unit
    b = page.locator('#fp-canvas').bounding_box()
    x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
    page.mouse.move(x, y)
    page.mouse.down(button='middle')
    page.mouse.move(x + 40, y + 10, steps=3)
    assert page.evaluate(on)
    page.mouse.up(button='middle')
    assert not page.evaluate(on)
    page.mouse.wheel(0, 30)
    page.wait_for_function(on)
    page.wait_for_function(f"() => !({on})()")
    page.mouse.wheel(0, 30)
    page.wait_for_function(on)
    page.keyboard.down('Control')
    page.mouse.wheel(0, -30)
    page.keyboard.up('Control')
    page.wait_for_function(f"() => !({on})()")

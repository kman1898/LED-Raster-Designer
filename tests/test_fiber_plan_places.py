"""Nothing on the Fiber Plan tab moves but what the person moves.

The owner, 2026-12-21: "Also, the fiber jumps every time I add it." The show
kept each unit's move from its automatic place, and that place changes with
every patch; it keeps the places themselves now
(project.fiberPlan.layout, {unit: {x, y}}).

What this file pins, with real pointer drags (fiber_plan_rig):

* Patching, unpatching, adding a fiber, folding and unfolding spares, a mode
  change and Auto patch leave every unit's top left within a pixel of where
  it was, dragged there or not, and the pan and zoom too. Undo and Redo as
  well, and save and reopen.
* The places are part of the patch's own undo step, never one of their own.
* What is new gets clear space; what the Data tab adds or takes away moves
  nothing that has its place.
* A show from before ({dx, dy}) opens as it was left, with nothing unsaved,
  and then keeps its places the same way.
* Ports opened with a processor's arrow move what is below them down, and
  back as they are folded: nothing saved, no undo step, and a drag or an
  align made meanwhile lands where it is let go.
* An untouched show opens with nothing written and nothing unsaved.
* Reset gives the automatic arrangement; paper never reads the places.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_places.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app, private_fixture, private_fixture_missing  # noqa: E402
from fiber_plan_rig import CVT, H4F, H5, SX40, at, bubble, dot, drag, ends, links, mode, outs, quiet, redo, steps, strand, undo  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402

LIVE = private_fixture('live-show-h.json', 'LRD_LIVE_SHOW_H_JSON')


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


SHOW = {
    'beaches': ['Truss'],
    'procs': [{'name': 'MAIN', 'device': H5, 'cards': [
        {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]},
        {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}]},
        {'name': 'SX', 'device': SX40}],
    'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A', 'ft': 300}, {'kind': 'tac', 'strands': 12, 'name': 'TAC A'}],
    'bidi': [0, 1],
    'links': [[0, 'p1', 0, [1]], [0, 'p2', 0, [2]], [1, 'p1', 0, [3]], [1, 'p2', 0, [4]]],
}

# where every unit stands, as drawn on the page (screen pixels over the
# zoom, less the pan), the view, and the whole drawing's own record
PLACES_JS = """() => {
    const out = {};
    const st = window.app._fp, stage = document.getElementById('fp-stage').getBoundingClientRect();
    const put = (key, el) => { const r = el.getBoundingClientRect(); out[key] = [(r.left - stage.left) / st.zoom, (r.top - stage.top) / st.zoom]; };
    document.querySelectorAll('#fp-stage .fp-bubble').forEach(e => put('cab:' + e.getAttribute('data-fp-id'), e));
    document.querySelectorAll('#fp-stage .fp-proc').forEach(e => put('proc:' + e.getAttribute('data-fp-id'), e));
    document.querySelectorAll('#fp-stage .fp-box').forEach(e => put('box:' + e.getAttribute('data-fp-id'), e));
    document.querySelectorAll('#fp-stage .fp-screen').forEach(e => put('scr:' + e.getAttribute('data-fp-id'), e));
    document.querySelectorAll('#fp-stage .fp-barrel-set').forEach(e => put('bar:' + e.getAttribute('data-fp-id'), e));
    document.querySelectorAll('#fp-stage [data-fp-zone], #fp-stage [data-fp-mid]').forEach(e => put('zone:' + (e.getAttribute('data-fp-zone') || e.getAttribute('data-fp-mid')), e));
    return out;
}"""


def places(page):
    return page.evaluate(PLACES_JS)


def view(page):
    return page.evaluate("() => { const s = window.app._fp; return [s.panX, s.panY, s.zoom]; }")


def held(was, now, less=()):
    """Every unit that was there is where it was."""
    off = {k: (was[k], now.get(k)) for k in was if k not in less
           and (k not in now or max(abs(was[k][0] - now[k][0]), abs(was[k][1] - now[k][1])) > 1)}
    assert not off, off


def apart(page):
    """No two units of the plan on one another (locations hold units)."""
    return page.evaluate("""() => { const u = window.app._fpUnits().filter(x => x.kind !== 'zone'); const bad = [];
        for (let i = 0; i < u.length; i++) for (let j = i + 1; j < u.length; j++) {
            const a = u[i].rect, b = u[j].rect;
            if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) bad.push([u[i].key, u[j].key]);
        } return bad; }""")


def build(page, feed=True):
    ids = rig.build(page, SHOW)
    if feed:
        page.evaluate(FEED_JS)
        page.evaluate("() => window.app.resetHistory('Initial State')")
        rig.open_tab(page)
    return ids


@pytest.mark.parametrize('dragged', [True, False], ids=['dragged', 'never-dragged'])
def test_patching_moves_nothing(page, dragged):
    ids = build(page)
    page.evaluate("() => window.app.createFiberCable({ kind: 'mtp', strands: 24 })")
    page.wait_for_function("() => window.app.getFiberCables().length === 3")
    quiet(page)
    rig.redrawn(page)
    page.evaluate("() => { const s = window.app._fp; s.zoom = 0.62; s.panX = 40; s.panY = 6; window.app._fpApplyView(); }")
    b = page.evaluate("() => window.app.getFiberCables()[2].id")
    if dragged:
        x, y = at(page, bubble(b))
        was0 = places(page)
        drag(page, bubble(b), (x + 70, y - 55))
        held(was0, places(page), less=[f'cab:{b}'])
    mode(page, 'bidi')
    back = outs(page)[4:8]
    was, look = places(page), view(page)
    n0 = steps(page)
    for out, _ in back:
        drag(page, dot(out), bubble(b))
        held(was, places(page))
    for out, box_in in back:
        drag(page, dot(box_in), strand(b, ends(page)[out][1][0], 'r'))
        held(was, places(page))
    assert len(ends(page)) == 4 and len(links(page)) == 8
    assert steps(page) == n0 + 8, 'each patch is its one step, its places in it'
    assert view(page) == look
    # its spares out and in: it grows down, and nothing else moves
    for _ in range(2):
        page.click(f'[data-fp-more="cab:{b}"]')
        held(was, places(page))
    for _ in range(8):
        undo(page)
        held(was, places(page))
    assert not ends(page) and steps(page) == n0
    for _ in range(8):
        redo(page)
        held(was, places(page))
    # a mode change of a whole processor, an unpatched fiber, Auto patch
    page.evaluate("() => { const a = window.app, m = a._fp.model; a._fpSetFiberMode(a._fpProcBoxes(m.procs[0]), false); }")
    quiet(page)
    held(was, places(page))
    page.mouse.click(*at(page, bubble(ids['cables'][0])), button='right')
    page.click('#fp-ctx [data-m="fiber"]')
    quiet(page)
    held(was, places(page))
    page.evaluate("() => { window.app._fpAutoPatchAll(true); }")
    page.wait_for_function("() => !window.app._fpUnpatched().length")
    quiet(page)
    held(was, places(page))
    assert view(page) == look and page.errors == []
    # saved and opened again: as it was left
    saved = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    now = places(page)
    page.evaluate(rig.LOAD_JS, saved)
    rig.open_tab(page)
    held(now, places(page))


def test_new_units_find_clear_space_and_push_nothing(page):
    ids = build(page)
    mode(page, 'auto')
    a = ids['cables'][1]
    x, y = at(page, bubble(a))
    drag(page, bubble(a), (x + 40, y + 30))
    was = places(page)
    # the toolbar's fibers, a location, a barrel run through it
    page.click('[data-fp-tool="tac-24"]')
    quiet(page)
    held(was, places(page))
    page.click('[data-fp-tool="tac-12"]')
    quiet(page)
    held(was, places(page))
    was = places(page)
    page.click('[data-fp-tool="add-location"]')
    page.fill('#fp-modal-host #fp-prompt', 'FOH')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    page.wait_for_function("() => window.app.getBeaches().length === 2")
    quiet(page)
    held(was, places(page))
    assert not apart(page), apart(page)
    # the Data tab: a processor and a box more, then the box gone
    was = places(page)
    page.click('[data-mode="data-flow"]')
    page.evaluate("(p) => window.app._processorRequest('/api/processors', 'POST', { deviceId: 'brompton-sx40', name: 'NEW' }, 'Add Processor')", None)
    quiet(page)
    page.click('[data-mode="fiber-plan"]')
    page.wait_for_function("() => window.app._fp.active && window.app._fp.model.procs.length === 3 && window.app._fp.sig === window.app._fpSignature()")
    held(was, places(page))
    assert not apart(page), apart(page)
    page.evaluate("(b) => window.app._processorRequest(`/api/processors/${b.proc}/cvts/${b.id}`, 'DELETE', undefined, 'Remove Box')", ids['boxes'][2])
    quiet(page)
    rig.redrawn(page)
    held(was, places(page), less=[f"box:{ids['boxes'][2]['id']}"])


def test_a_run_through_a_location_leaves_the_rest_and_its_fiber_in_clear_space(page):
    ids = build(page)
    mode(page, 'bidi')
    page.click('[data-fp-tool="tac-24"]')
    quiet(page)
    page.evaluate("() => window.app._fpFit()")
    home = page.evaluate("() => window.app.getFiberCables().slice(-1)[0].id")
    was = places(page)
    n0 = steps(page)
    out, box_in = outs(page)[4]
    drag(page, dot(out), bubble(home), f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]', dot(box_in))
    page.wait_for_timeout(200)
    if page.locator('#fp-modal-host .fp-modal').count():
        page.click('#fp-modal-host [data-fp-m="ok"]')
    page.wait_for_function("(k) => { const [b, i] = k.split(':'); const x = window.app.fiberBoxById(b); return x.fiberLinks && x.fiberLinks[i]; }", arg=box_in)
    quiet(page)
    held(was, places(page))
    assert steps(page) == n0 + 1 and not apart(page), apart(page)
    undo(page)
    held(was, places(page))


def test_a_show_from_before_opens_as_it_was_left(page):
    """Moves from the automatic place ({dx, dy}), as 1.8.0-beta.1 kept them."""
    ids = build(page)
    auto = places(page)
    a, p = ids['cables'][0], ids['procs'][1]['id']
    old = {f'cab:{a}': {'dx': 35, 'dy': 140}, f'proc:{p}': {'dx': 0, 'dy': 60}, f"zone:{ids['beaches'][0]}": {'dx': 25, 'dy': 90}}
    saved = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    saved.setdefault('fiberPlan', {})['layout'] = old
    page.evaluate(rig.LOAD_JS, saved)
    rig.open_tab(page)
    now = places(page)
    held({k: [auto[k][0] + v['dx'], auto[k][1] + v['dy']] for k, v in old.items()}, now)
    held(auto, now, less=[*old, 'zone:'])
    assert not page.evaluate("() => window.app.projectHasUnsavedChanges()") and steps(page) == 0
    mode(page, 'bidi')
    drag(page, dot(outs(page)[4][0]), bubble(a))
    held(now, places(page))
    undo(page)
    held(now, places(page))
    assert not page.evaluate("() => window.app.projectHasUnsavedChanges()")


def test_an_untouched_show_keeps_no_places(page):
    build(page)
    page.wait_for_timeout(700)
    assert page.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => (p.fiberPlan || {}).layout || null)") is None
    assert not page.evaluate("() => window.app.projectHasUnsavedChanges()") and steps(page) == 0


def test_reset_gives_the_automatic_arrangement(page):
    ids = build(page)
    auto = places(page)
    for k in (bubble(ids['cables'][0]), f'#fp-stage .fp-proc[data-fp-id="{ids["procs"][1]["id"]}"]'):
        x, y = at(page, k)
        drag(page, k, (x + 60, y + 35))
    drag(page, dot(outs(page)[4][0]), bubble(ids['cables'][1]))
    undo(page)
    c = page.locator('#fp-canvas').bounding_box()
    page.evaluate("() => { const s = window.app._fp; s.zoom *= 0.7; s.panX = 60; s.panY = 40; window.app._fpApplyView(); }")
    drag(page, (c['x'] + 6, c['y'] + 6), (c['x'] + c['width'] - 330, c['y'] + c['height'] - 6))
    assert page.evaluate("() => window.app._fpUnits().every(u => window.app._fp.multi.has(u.key))")
    page.click('[data-fp-align="reset"]')
    quiet(page)
    page.keyboard.press('Escape')
    held(auto, places(page))
    assert page.evaluate("() => (window.app.project.fiberPlan || {}).layout || null") is None


# ── a processor's ports opened with its arrow ─────────────────────────────

# MAIN has four ports nothing is on, SX stands under it and FAR under that,
# at a location of its own.
ROOM = {
    'beaches': ['Stage Left'],
    'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}, {'device': H4F, 'boxes': [{'device': CVT}]}]},
              {'name': 'SX', 'device': SX40}, {'name': 'FAR', 'device': SX40, 'beach': 0}],
    'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}],
    'links': [[0, 'p1', 0, [1, 2]]],
}


def _sprite(proc):
    return f'#fp-stage .fp-proc[data-fp-id="{proc}"] .fp-sprite'


def _arrow(page, proc):
    page.click(f'#fp-stage [data-fp-more="proc:{proc}"]')
    page.wait_for_timeout(50)


def _kept(page):
    """What the show holds of the arrangement, its undo steps, and whether
    it has anything unsaved."""
    return page.evaluate("""() => fetch('/api/project').then(r => r.json()).then(p => [(p.fiberPlan || {}).layout || null,
        window.app.historyIndex, window.app.projectHasUnsavedChanges()])""")


def _room(page, dragged=True):
    """(MAIN, SX, FAR, FAR's location) of ROOM, with every place kept."""
    ids = rig.build(page, ROOM)
    main, sx, far = [p['id'] for p in ids['procs']]
    if dragged:
        x, y = at(page, _sprite(sx))
        drag(page, _sprite(sx), (x + 25, y + 6))
    return main, sx, far, f"zone:{ids['beaches'][0]}", ids['cables'][0]


def _shifted(was, now, keys):
    """Every one of `keys` straight down by one and the same amount, and
    nothing else moved; the amount."""
    held(was, now, less=keys)
    by = {k: (round(now[k][0] - was[k][0]), round(now[k][1] - was[k][1])) for k in keys}
    assert len(set(by.values())) == 1, by
    (dx, dy), = set(by.values())
    assert dx == 0 and dy > 20, by
    return dy


@pytest.mark.parametrize('dragged', [True, False], ids=['dragged', 'never-dragged'])
def test_opened_ports_move_what_is_below_only_while_open(page, dragged):
    main, sx, far, zone, cable = _room(page, dragged)
    below = [f'proc:{sx}', f'proc:{far}', zone]
    was, kept = places(page), _kept(page)
    assert (kept[0] is not None) == dragged
    for _ in range(2):
        _arrow(page, main)
        assert not apart(page), apart(page)
        _shifted(was, places(page), below)
        assert _kept(page) == kept, 'nothing saved and no step'
        frames = page.evaluate("() => window.app._fp.layout.zones.map(z => [z.y, z.y + z.h])")
        assert frames[0][1] < frames[1][0], 'and the locations stand clear'
        _arrow(page, main)
        held(was, places(page))
        assert _kept(page) == kept
    # patched while they are open: nothing moves, and what is kept is where
    # each stands with them folded
    _arrow(page, main)
    now = places(page)
    drag(page, dot(outs(page)[4][0]), bubble(cable))
    assert ends(page)
    held(now, places(page))
    _arrow(page, main)
    held(was, places(page))
    undo(page)
    held(was, places(page))
    assert _kept(page)[0] == kept[0] and page.errors == []


def test_units_dragged_while_ports_are_open(page):
    main, sx, far, zone, _ = _room(page)
    look = "() => window.app._fp.zoom"
    below = [f'proc:{sx}', f'proc:{far}', zone]
    was = places(page)
    _arrow(page, main)
    open_ = places(page)
    dy = _shifted(was, open_, below)

    # one under the opened ports: with the pointer, and it stays where it
    # was let go; folded, it is up by what it was moved down
    x, y = at(page, _sprite(sx))
    z = page.evaluate(look)
    move = (40 / z, 9 / z)
    mid = []

    def live():
        page.wait_for_timeout(60)
        mid.append(places(page))

    page.keyboard.down('Alt')      # (a free placing: without Alt it latches to the units near it)
    drag(page, _sprite(sx), (x + 40, y + 9), hold=live)
    page.keyboard.up('Alt')
    want = {**open_, f'proc:{sx}': [open_[f'proc:{sx}'][0] + move[0], open_[f'proc:{sx}'][1] + move[1]]}
    held(want, mid[0])
    held(want, places(page))
    assert not apart(page), apart(page)
    _arrow(page, main)
    held({k: ([v[0], v[1] - dy] if k in below else v) for k, v in want.items()}, places(page))
    undo(page)
    held(was, places(page))

    # out from under them: it stays where it was let go, folded too
    _arrow(page, main)
    page.evaluate("() => window.app._fpFit()")
    clear = page.evaluate("""() => { const a = window.app, r = document.getElementById('fp-stage').getBoundingClientRect();
        const L = a._fp.layout, c = L.cables[0]; return [r.left + (c.x + c.w / 2) * a._fp.zoom, r.top + (Math.max(...a._fpUnits().filter(u => u.kind === 'cable').map(u => u.rect.y + u.rect.h)) + 200) * a._fp.zoom]; }""")
    open_ = places(page)
    drag(page, _sprite(sx), clear, hold=live)
    now = places(page)
    held({f'proc:{sx}': mid[1][f'proc:{sx}']}, now)
    held(open_, now, less=[f'proc:{sx}', zone])
    _arrow(page, main)
    held({f'proc:{sx}': now[f'proc:{sx}']}, places(page))
    held(was, places(page), less=[f'proc:{sx}'])
    undo(page)
    held(was, places(page))

    # the opened one itself: what is below stands still under the drag
    # (the frame round it goes with it)
    _arrow(page, main)
    open_ = places(page)
    x, y = at(page, _sprite(main))
    drag(page, _sprite(main), (x + 30, y + 4), hold=live)
    held(open_, mid[2], less=[f'proc:{main}', 'zone:null'])
    held(mid[2], places(page))
    _arrow(page, main)
    held(was, places(page), less=[f'proc:{main}', 'zone:null'])
    undo(page)

    # a whole location
    _arrow(page, main)
    open_ = places(page)
    name = f'#fp-stage [data-fp-zone-move="{zone[5:]}"]'
    x, y = at(page, name)
    z = page.evaluate(look)
    drag(page, name, (x + 20, y + 15))
    now = places(page)
    held({k: [open_[k][0] + 20 / z, open_[k][1] + 15 / z] for k in (f'proc:{far}', zone)}, now)
    held(open_, now, less=[f'proc:{far}', zone])
    undo(page)
    _arrow(page, main)
    held(was, places(page))
    assert page.errors == []


def test_picked_and_lined_up_while_ports_are_open(page):
    main, sx, far, zone, _ = _room(page)
    was = places(page)
    _arrow(page, main)
    dy = _shifted(was, places(page), [f'proc:{sx}', f'proc:{far}', zone])
    # a box drawn round SX where it is drawn now picks SX alone
    r = page.evaluate("""(k) => { const s = window.app._fp, b = document.getElementById('fp-stage').getBoundingClientRect();
        const q = window.app._fpUnits().find(u => u.key === k).rect;
        return [b.left + (q.x + q.w - 6) * s.zoom, b.top + (q.y + 4) * s.zoom, b.left + (q.x + q.w + 30) * s.zoom, b.top + (q.y + q.h - 6) * s.zoom]; }""", f'proc:{sx}')
    drag(page, (r[2], r[1]), (r[0], r[3]))
    assert page.evaluate("() => [...window.app._fp.multi]") == [f'proc:{sx}']
    page.keyboard.down('Shift')
    page.click(_sprite(main))
    page.keyboard.up('Shift')
    page.click('[data-fp-align="left"]')
    quiet(page)
    left = {**was, f'proc:{sx}': was[f'proc:{sx}']}
    lx = min(was[f'proc:{sx}'][0], was[f'proc:{main}'][0])
    left[f'proc:{sx}'] = [lx, was[f'proc:{sx}'][1]]
    left[f'proc:{main}'] = [lx, was[f'proc:{main}'][1]]
    held({k: ([v[0], v[1] + dy] if k in (f'proc:{sx}', f'proc:{far}', zone) else v) for k, v in left.items()}, places(page))
    page.keyboard.press('Escape')
    _arrow(page, main)
    held(left, places(page))
    undo(page)
    held(was, places(page))


@pytest.mark.skipif(bool(private_fixture_missing(LIVE)), reason=str(private_fixture_missing(LIVE)))
def test_the_owners_show_stands_still(page):
    rig.load(page, LIVE)
    page.evaluate("() => window.app.createFiberCable({ kind: 'mtp', strands: 24 })")
    page.wait_for_function("() => window.app.getFiberCables().length === 2")
    quiet(page)
    rig.redrawn(page)
    page.evaluate("() => window.app._fpFit()")
    one, two = page.evaluate("() => window.app.getFiberCables().map(c => c.id)")
    x, y = at(page, bubble(two))
    drag(page, bubble(two), (x + 25, y - 20))
    mode(page, 'bidi')
    was, look = places(page), view(page)
    back = outs(page)[4:]
    n0 = steps(page)
    for out, _ in back:
        drag(page, dot(out), bubble(two))
        held(was, places(page))
    for out, box_in in back:
        drag(page, dot(box_in), strand(two, ends(page)[out][1][0], 'r'))
        held(was, places(page))
    for c in (two, one):
        page.mouse.click(*at(page, bubble(c)), button='right')
        page.click('#fp-ctx [data-m="fiber"]')
        quiet(page)
        held(was, places(page))
    page.evaluate("() => { window.app._fpAutoPatchAll(true); }")
    page.wait_for_function("() => !window.app._fpUnpatched().length")
    quiet(page)
    held(was, places(page), less=())
    assert steps(page) == n0 + 11 and view(page) == look
    for _ in range(11):
        undo(page)
        held(was, places(page))
    assert page.errors == []

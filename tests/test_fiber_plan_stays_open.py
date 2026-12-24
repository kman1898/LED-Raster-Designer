"""A fiber with nothing on it shows every strand, and patching it leaves it
that way: its first link does not fold it. Its arrow still folds it, and one
folded stays folded. And a patch of any kind moves no other unit on the tab.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_stays_open.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
from fiber_plan_rig import bubble, dot, drag, quiet, strand  # noqa: E402
from test_fiber_plan_two_ends import SHOW as TWO, links, outs, page, undo  # noqa: E402,F401


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


SHOW = {**TWO, 'cables': [{'kind': 'tac', 'strands': 12, 'name': 'HOME'}, {'kind': 'tac', 'strands': 12, 'name': 'RUN'},
                         {'kind': 'tac', 'strands': 12, 'name': 'SPARE'}]}


def shown(page, cable):
    """How many strands of a fiber stand on the canvas."""
    return page.locator(f'#fp-stage [data-fp-dot^="cab:{cable}:l:"]').count()


def stands(page):
    """Where every fiber, processor and box stands and how high it is."""
    return page.evaluate("""() => { const L = window.app._fp.layout; return Object.fromEntries([
        ...L.cables.map(c => [c.cable.id, [c.x, c.y]]), ...L.procs.map(k => [k.p.key, [k.x, k.y]]),
        ...L.boxes.filter(k => k.b).map(k => [k.b.id, [k.x, k.y]])]); }""")


def test_a_drag_through_two_fibers_leaves_both_open(page):
    ids = rig.build(page, SHOW)
    home, run, spare = ids['cables']
    out, box_in = [p for p in outs(page) if p[1]][0]
    truss = f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'
    assert [shown(page, c) for c in (home, run, spare)] == [12, 12, 12]
    was = stands(page)
    drag(page, dot(out), bubble(home), truss, bubble(run), dot(box_in))
    assert links(page)[box_in][0] == run
    assert [shown(page, c) for c in (home, run, spare)] == [12, 12, 12]
    assert stands(page) == was, 'patching moved something'
    # a second one on it, and an undo, change nothing of that
    out2, in2 = [p for p in outs(page) if p[1]][1]
    drag(page, dot(out2), bubble(home), truss, bubble(run), dot(in2))
    assert [shown(page, c) for c in (home, run)] == [12, 12]
    undo(page)
    undo(page)
    assert [shown(page, c) for c in (home, run)] == [12, 12]


FOURS = {**SHOW, 'cables': [{'kind': 'tac', 'strands': 4, 'name': n} for n in ('ONE', 'TWO', 'THREE')]}


def rects(page):
    """Top and bottom of each fiber's box and arrow on the screen."""
    return page.evaluate("""() => Object.fromEntries([...document.querySelectorAll('#fp-stage .fp-bubble, #fp-stage .fp-cab-more')].map(e => {
        const r = e.getBoundingClientRect(); return [e.getAttribute('data-fp-id') || e.getAttribute('data-fp-more'), [r.top, r.bottom]]; }))""")


def test_one_left_open_covers_nothing_under_it(page):
    """A TAC of 4 would grow by its ends' names: with fibers right under it,
    it keeps them on one line, and nothing moves."""
    ids = rig.build(page, FOURS)
    one, two, three = ids['cables']
    was = stands(page)
    out, box_in = [p for p in outs(page) if p[1]][0]
    for port in (out, box_in):
        drag(page, dot(port), bubble(one))
        assert stands(page) == was
    assert [shown(page, c) for c in (one, two, three)] == [4, 4, 4]
    r = rects(page)
    assert r[one][1] <= r[two][0] and r[two][1] <= r[three][0], r
    assert r[f'cab:{one}'][1] <= r[two][0], 'its arrow covers nothing under it'
    # the two ends' names are still on it
    assert page.locator(f'#fp-stage .fp-bubble[data-fp-id="{one}"] .fp-rline').inner_text().strip()


def auto_patch(page, on):
    page.evaluate("(on) => window.app._fpSaveSettings({ autoPatch: { on, mode: 'auto' } })", on)
    quiet(page)


@pytest.mark.parametrize('auto', [False, True], ids=['by-hand', 'auto-patch'])
@pytest.mark.parametrize('spec', [FOURS, SHOW], ids=['tac-4', 'tac-12'])
def test_a_patch_moves_no_other_unit(page, spec, auto):
    """Whatever is patched, every unit stands where it stood: a first link,
    a second one, a jump through fibers and a location, a fiber just added,
    and each of them undone."""
    ids = rig.build(page, spec)
    one, two, three = ids['cables']
    truss = f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'
    ports = [p for p in outs(page) if p[1]]
    auto_patch(page, auto)
    was, n = stands(page), rig.steps(page)
    # (with Auto patch on, the output let go on a fiber goes on to its box)
    drag(page, dot(ports[0][0]), bubble(one))
    assert stands(page) == was, 'the first link'
    assert rig.steps(page) == n + 1
    if not auto:
        drag(page, dot(ports[0][1]), bubble(one))
        assert stands(page) == was, 'the other end'
    assert links(page)[ports[0][1]][0] == one
    drag(page, dot(ports[1][0]), bubble(two), truss, bubble(three), dot(ports[1][1]))
    assert stands(page) == was, 'a jump through two fibers and a location'
    assert links(page)[ports[1][1]][0] == three
    # a fiber just added, and a patch on it
    made = page.evaluate("async () => (await window.app._fpAddLooseFiber('tac-4'), window.app.getFiberCables().at(-1).id)")
    quiet(page)
    now = stands(page)
    assert {k: v for k, v in now.items() if k != made} == was, 'a fiber added'
    drag(page, dot(ports[2][0]), bubble(made))
    assert stands(page) == now, 'a link on the one just added'
    while rig.steps(page) > n:
        undo(page)
        left = stands(page)
        assert {k: v for k, v in left.items() if k in was} == was, 'undone'


def test_a_patch_with_one_opened_by_its_arrow_moves_nothing(page):
    """One opened by its arrow makes room; a patch on it, or beside it, while
    it is open moves nothing, and shut it gives the room back exactly."""
    ids = rig.build(page, {**SHOW, 'links': [[0, 'p1', 0, [1]], [0, 'p2', 1, [1]]]})
    home, run, _ = ids['cables']
    was, high = stands(page), rects(page)
    page.click(f'[data-fp-more="cab:{home}"]')
    now = stands(page)
    assert now != was and now[home] == was[home]
    ports = [p for p in outs(page) if p[1]][2:]
    drag(page, dot(ports[0][1]), strand(home, 6, 'r'))
    assert stands(page) == now
    drag(page, dot(ports[0][0]), strand(home, 6))
    assert stands(page) == now
    drag(page, dot(ports[1][0]), bubble(run))
    assert stands(page) == now
    page.click(f'[data-fp-more="cab:{home}"]')
    assert stands(page) == was, (high, rects(page))


def test_a_folded_fiber_stays_folded(page):
    ids = rig.build(page, {**SHOW, 'links': [[0, 'p1', 0, [1]]]})
    home, run, _ = ids['cables']
    assert shown(page, home) == 1
    out, box_in = [p for p in outs(page) if p[1]][1]
    drag(page, dot(box_in), bubble(home))
    assert shown(page, home) == len({s for c, ss in links(page).values() if c == home for s in ss}) < 12
    # one that patching left open folds by its arrow, and the next link
    # does not open it again
    out3, in3 = [p for p in outs(page) if p[1]][2]
    drag(page, dot(in3), strand(run, 1, 'r'))
    assert shown(page, run) == 12
    page.click(f'[data-fp-more="cab:{run}"]')
    few = shown(page, run)
    assert few < 12
    drag(page, dot(out3), bubble(run))
    assert shown(page, run) <= few + 2
    quiet(page)

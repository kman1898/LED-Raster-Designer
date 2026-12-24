"""A fiber with nothing on it shows every strand, and patching it leaves it
that way (owner, 2026-12-23, his screen recording: TAC G showed its four
strands till the first link went on it, then folded to "3 spare", "the act
of patching was causing some fibers to close"). Its arrow still folds it,
and one folded stays folded.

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


def test_one_left_open_covers_nothing_under_it(page):
    """A TAC of 4 grows by its ends' names: the fibers under it make way
    for as much as it and its arrow take, and nothing else moves."""
    ids = rig.build(page, {**SHOW, 'cables': [{'kind': 'tac', 'strands': 4, 'name': n} for n in ('ONE', 'TWO', 'THREE')]})
    one, two, three = ids['cables']
    was = stands(page)
    out, box_in = [p for p in outs(page) if p[1]][0]
    for port in (out, box_in):
        drag(page, dot(port), bubble(one))
    assert [shown(page, c) for c in (one, two, three)] == [4, 4, 4]
    rects = page.evaluate("""() => Object.fromEntries([...document.querySelectorAll('#fp-stage .fp-bubble, #fp-stage .fp-cab-more')].map(e => {
        const r = e.getBoundingClientRect(); return [e.getAttribute('data-fp-id') || 'arrow', [r.top, r.bottom]]; }))""")
    assert rects[one][1] <= rects['arrow'][0] and rects['arrow'][1] <= rects[two][0] and rects[two][1] <= rects[three][0], rects
    now = stands(page)
    assert {k for k in was if was[k] != now[k]} <= {two, three}, (was, now)
    assert now[two][1] - was[two][1] == now[three][1] - was[three][1]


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

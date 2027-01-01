"""A Duplex link let go on a strand takes that strand's own pair.

Let go on strand 2 of an empty TAC 4 it went on 2 and 3, and split both
pairs. Strand 1 or 2 is the pair 1-2, strand 3 or 4 the pair 3-4, by the
fiber's own positions (an 8 fiber MTP's third pair is 9-10).

* an output or a box input let go on a strand, a strand dragged to a port,
  several outputs at once, a strand held on the way through a fiber;
* where the pair's other strand is bad or in use, the free one beside it, as
  before; BiDi takes the one strand; a fiber's box, its first free pair;
* a strand let go on a barrel's row takes its pair onto that row's pair, a
  link's two strands stay together, and BiDi takes the one row;
* what lights up during the drag is what gets patched.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_pairs.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app  # noqa: E402
from fiber_plan_rig import CVT, H4F, H5, SX40, at, bubble, dot, drag, ends, links, outs, quiet, steps, strand, toast, undo  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


TAC4 = {'kind': 'tac', 'strands': 4, 'name': 'TAC A'}
PAIR = {1: [1, 2], 2: [1, 2], 3: [3, 4], 4: [3, 4]}


def show(page, cable=TAC4, bad=None, **kw):
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': SX40}], 'cables': [cable], **kw})
    if bad:
        page.evaluate("""async ([c, n]) => { const a = window.app;
            await fetch(`/api/fiber-cables/${c}/strands/${n}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({bad: true})});
            a.project = await fetch('/api/project').then(r => r.json()); a._fpRender(); a.resetHistory('Initial State'); }""", [ids['cables'][0], bad])
        quiet(page)
        rig.redrawn(page)
    return ids


NOVA = {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}]}]}


def of_box(page, ids, n):
    """The first output that feeds box `n`, and the input it feeds."""
    return next(p for p in outs(page) if p[1] and p[1].split(':')[0] == ids['boxes'][n]['id'])


def unfold(page, c):
    """The fiber's own arrow: every strand of it drawn."""
    page.evaluate("(c) => { const a = window.app; a._fpState().expanded.add(`cab:${c}`); a._fpRender(); }", c)
    rig.redrawn(page)


def lit(page):
    """The strands lit as the ones a drag let go here would take."""
    return page.evaluate("""() => [...new Set([...document.querySelectorAll('.fp-dot-will')].map(e => {
        const m = /^cab:(.+):[lr]:(\\d+)$/.exec(e.getAttribute('data-fp-dot')); return Number(m[2]) + 1; }))].sort((a, b) => a - b)""")


@pytest.mark.parametrize('side', ['l', 'r'])
@pytest.mark.parametrize('n', [1, 2, 3, 4])
@pytest.mark.parametrize('port', ['output', 'input'])
def test_a_drop_on_a_strand_takes_its_pair(page, port, n, side):
    ids = show(page)
    c = ids['cables'][0]
    out, inp = outs(page)[0]
    seen = drag(page, dot(out if port == 'output' else inp), strand(c, n, side), hold=lambda: lit(page))
    assert ends(page) == {out: [c, PAIR[n]]} and links(page) == {inp: [c, PAIR[n]]}, n
    assert seen == PAIR[n] and lit(page) == []
    assert steps(page) == 1 and page.errors == []


@pytest.mark.parametrize('n', [1, 2, 3, 4])
@pytest.mark.parametrize('port', ['output', 'input'])
def test_a_strand_dragged_to_a_port_brings_its_pair(page, port, n):
    ids = show(page)
    c = ids['cables'][0]
    out, inp = outs(page)[0]
    seen = drag(page, strand(c, n, 'l' if port == 'output' else 'r'), dot(out if port == 'output' else inp), hold=lambda: lit(page))
    assert links(page) == {inp: [c, PAIR[n]]} and ends(page) == {out: [c, PAIR[n]]}, n
    assert seen == PAIR[n] and page.errors == []


@pytest.mark.parametrize('bad, n, takes', [(1, 2, [2, 3]), (2, 3, [3, 4]), (3, 4, None), (4, 3, [2, 3])])
def test_beside_a_bad_strand_the_free_one(page, bad, n, takes):
    """As before: the strand over it, else the one under it."""
    ids = show(page, bad=bad)
    c = ids['cables'][0]
    out, inp = outs(page)[0]
    seen = drag(page, dot(out), strand(c, n), hold=lambda: lit(page))
    assert ends(page) == ({out: [c, takes]} if takes else {}) and seen == (takes or [])
    if not takes:
        assert 'No strand beside' in toast(page)
    assert page.errors == []


@pytest.mark.parametrize('port', ['output', 'input'])
def test_beside_a_strand_in_use_the_free_one(page, port):
    """Strand 1 has a BiDi link on it: 2 goes with 3, never onto 1."""
    ids = show(page, bidi=[0], links=[[0, 'p1', 0, [1]]], **NOVA)
    c = ids['cables'][0]
    out, inp = of_box(page, ids, 1)
    unfold(page, c)
    drag(page, dot(out if port == 'output' else inp), strand(c, 2))
    assert links(page)[inp] == [c, [2, 3]] and ends(page)[out] == [c, [2, 3]] and page.errors == []


def test_bidi_and_a_fibers_box_are_as_they_were(page):
    ids = show(page, bidi=[0], **NOVA)
    c = ids['cables'][0]
    one, two = of_box(page, ids, 0), of_box(page, ids, 1)
    seen = drag(page, dot(one[0]), strand(c, 2), hold=lambda: lit(page))
    assert ends(page) == {one[0]: [c, [2]]} and seen == [2]
    drag(page, dot(two[0]), bubble(c))
    assert ends(page)[two[0]] == [c, [3, 4]]
    assert page.errors == []


def test_a_link_let_go_again_on_its_own_fiber(page):
    """From 1-2 to strand 3 and back to 2, and on the strands it has: the
    pair there."""
    ids = show(page, links=[[0, 'p1', 0, [1, 2]]])
    c = ids['cables'][0]
    out, inp = outs(page)[0]
    unfold(page, c)
    for n in (3, 2, 1, 4):
        drag(page, dot(inp), strand(c, n, 'r'))
        assert links(page)[inp] == [c, PAIR[n]], n
    # one saved across two pairs stays until it is moved
    ids = show(page, links=[[0, 'p1', 0, [2, 3]]])
    c = ids['cables'][0]
    out, inp = outs(page)[0]
    assert links(page)[inp] == [c, [2, 3]]
    unfold(page, c)
    drag(page, dot(inp), strand(c, 2, 'r'))
    assert links(page)[inp] == [c, [1, 2]] and page.errors == []


@pytest.mark.parametrize('cable, n, takes', [
    ({'kind': 'mtp', 'strands': 8, 'name': 'MTP A'}, 6, [9, 10]),
    ({'kind': 'mtp', 'strands': 12, 'name': 'MTP A'}, 6, [5, 6]),
    ({'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}, 14, [13, 14]),
    ({'kind': 'opticalcon-quad', 'name': 'QUAD 1'}, 2, [1, 2]),
    ({'kind': 'opticalcon-quad', 'name': 'QUAD 1'}, 4, [3, 4]),
], ids=['mtp8', 'mtp12', 'mtp24', 'quad-2', 'quad-4'])
def test_pairs_by_the_fibers_own_positions(page, cable, n, takes):
    """`n`: which of the fiber's strands, counted along it."""
    ids = show(page, cable)
    c = ids['cables'][0]
    out, inp = outs(page)[0]
    where = page.evaluate("([c, n]) => { const a = window.app; return a.fiberStrandPositions(a.getFiberCable(c))[n - 1]; }", [c, n])
    drag(page, dot(out), strand(c, where))
    assert ends(page) == {out: [c, takes]} and links(page) == {inp: [c, takes]} and page.errors == []


@pytest.mark.parametrize('n, takes', [(1, [[1, 2], [3, 4]]), (2, [[1, 2], [3, 4]]), (3, [[3, 4], [5, 6]]), (4, [[3, 4], [5, 6]])])
def test_several_outputs_at_once_start_on_the_pair(page, n, takes):
    ids = show(page, {'kind': 'tac', 'strands': 8, 'name': 'TAC A'})
    c = ids['cables'][0]
    two = [o for o, i in outs(page) if i][:2]
    page.keyboard.down('Shift')
    for o in two:
        page.mouse.click(*at(page, dot(o)))
    page.keyboard.up('Shift')
    seen = drag(page, dot(two[0]), strand(c, n), hold=lambda: lit(page))
    assert sorted(v[1] for v in ends(page).values()) == takes and seen == sorted(takes[0] + takes[1])
    assert page.errors == []


def test_a_strand_held_on_the_way_takes_its_pair(page):
    ids = show(page)
    c = ids['cables'][0]
    out, inp = outs(page)[0]
    x, y = at(page, dot(out))
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(*at(page, strand(c, 2)), steps=8)
    page.wait_for_function("() => document.querySelectorAll('.fp-dot-pick').length")
    held = page.evaluate("() => [...new Set([...document.querySelectorAll('.fp-dot-pick')].map(e => Number(e.getAttribute('data-fp-dot').split(':').pop()) + 1))].sort()")
    page.mouse.move(*at(page, dot(inp)), steps=8)
    page.mouse.up()
    quiet(page)
    assert held == [1, 2]
    assert ends(page) == {out: [c, [1, 2]]} and links(page) == {inp: [c, [1, 2]]} and steps(page) == 1
    undo(page)
    assert ends(page) == {} and links(page) == {} and page.errors == []


@pytest.mark.parametrize('n', [1, 2, 3, 4])
def test_through_a_barrel_the_pair_of_the_strand_let_go_on(page, n):
    """A home run joined to the next fiber: a box input let go on a strand of
    it goes on through the barrel, its output on that strand's pair."""
    ids = rig.build(page, {
        'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': SX40}],
        'cables': [{**TAC4, 'name': 'HOME'}, {'kind': 'tac', 'strands': 6, 'name': 'JUMP'}]})
    home, jump = ids['cables']
    page.evaluate("""async ([h, j]) => { const a = window.app;
        const b = (a.project.beaches || [])[0];
        const r = await fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({barrels: [{id: 'b1', from: h, to: j, beachId: b ? b.id : null, fromStrands: [1, 2, 3, 4], toStart: 2}]})});
        const d = await r.json(); if (!r.ok) throw new Error(JSON.stringify(d));
        a.project = await fetch('/api/project').then(x => x.json()); a._fpRender(); a.resetHistory('Initial State'); }""", [home, jump])
    quiet(page)
    rig.redrawn(page)
    out, inp = outs(page)[0]
    drag(page, dot(inp), strand(home, n))
    assert ends(page) == {out: [home, PAIR[n]]} and links(page) == {inp: [jump, [s + 1 for s in PAIR[n]]]}
    undo(page)
    rig.redrawn(page)
    drag(page, dot(out), strand(home, n))
    assert ends(page) == {out: [home, PAIR[n]]} and links(page) == {inp: [jump, [s + 1 for s in PAIR[n]]]} and page.errors == []


@pytest.mark.parametrize('n', [2, 3])
def test_a_barrel_let_go_on_the_next_fibers_strand(page, n):
    ids = rig.build(page, {
        'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': SX40}],
        'cables': [{**TAC4, 'name': 'HOME'}, {**TAC4, 'name': 'JUMP'}]})
    home, jump = ids['cables']
    out, inp = outs(page)[0]
    drag(page, dot(out), strand(home, 1))
    page.evaluate("(h) => { const a = window.app; return a._fpGesture('Fiber to Location', () => a._fpOpenBarrelAt(a.getFiberCable(h), 0, (a.project.beaches || [{}])[0].id || null)); }", home)
    quiet(page)
    rig.redrawn(page)
    barr = page.evaluate("() => document.querySelector('#fp-stage [data-fp-dot^=\"barr:\"]').getAttribute('data-fp-dot')")
    drag(page, dot(barr), strand(jump, n))
    assert ends(page) == {out: [home, [1, 2]]} and links(page) == {inp: [jump, PAIR[n]]} and page.errors == []


# ---- a strand let go on a barrel's row -------------------------------------

def barrel(page, rows, to=None, land=1, size=8, links=(), **kw):
    """HOME and JUMP, and a barrel `b1` at Truss with `rows` of HOME, on to
    JUMP from `land` on where `to`; HOME's strands all drawn."""
    ids = rig.build(page, {
        'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': SX40}],
        'cables': [{'kind': 'tac', 'strands': size, 'name': 'HOME'}, {'kind': 'tac', 'strands': size, 'name': 'JUMP'}], **kw})
    home, jump = ids['cables']
    for i, strands in enumerate(links):
        drag(page, dot(outs(page)[i][0]), strand(home, strands[0]))
        assert ends(page)[outs(page)[i][0]] == [home, strands]
    page.evaluate("""async ([h, j, rows, land]) => { const a = window.app, b = a.project.beaches[0];
        const bar = {id: 'b1', from: h, to: j, beachId: b.id, fromStrands: rows, ...(j && land > 1 ? {toStart: land} : {})};
        const r = await fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({barrels: [bar]})});
        const d = await r.json(); if (!r.ok || d.error) throw new Error(JSON.stringify(d));
        a.project = await fetch('/api/project').then(x => x.json()); a._fpRender(); a.resetHistory('Initial State'); }""",
                  [home, jump if to else None, list(rows), land])
    quiet(page)
    page.evaluate("() => window.app._fpRender()")     # (a show just put up folds what stood open)
    unfold(page, home)
    unfold(page, jump)
    return ids


def onto(page, cable, n, row):
    """A real drag of strand `n`'s far end onto row `row` (from 1) of `b1`;
    the strands of `cable` lit just before it was let go."""
    spot = page.evaluate("""(row) => { const a = window.app, k = a._fp.layout.barrels.find(x => x.bar.id === 'b1');
        const r = document.querySelector('[data-fp-kind="barrel"][data-fp-id="b1"]').getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2 + (a._fpBarrelRowY(k, row) - k.node.y) * a._fp.zoom]; }""", row)
    return drag(page, strand(cable, n, 'r'), tuple(spot), hold=lambda: page.evaluate("""(c) => [...document.querySelectorAll('.fp-dot-will')]
        .map(e => e.getAttribute('data-fp-dot').split(':')).filter(p => p[0] === 'cab' && p[1] === c && p[2] === 'r').map(p => Number(p[3]) + 1).sort((a, b) => a - b)""", cable))


def rows(page):
    """{barrel: [from, to, its rows, the first strand it lands on]}."""
    return {b['id']: [b['from'], b.get('to'), b['fromStrands'], b.get('toStart') or 1] for b in
            page.evaluate("() => window.app.project.fiberPlan.barrels || []")}


@pytest.mark.parametrize('to', [False, True], ids=['open', 'closed'])
@pytest.mark.parametrize('row', [1, 2, 3, 4])
@pytest.mark.parametrize('n', [5, 6])
def test_a_strand_on_a_barrels_row_brings_its_pair(page, n, row, to):
    ids = barrel(page, [1, 2, 3, 4], to=to)
    home, jump = ids['cables']
    seen = onto(page, home, n, row)
    want = [5, 6, 3, 4] if row < 3 else [1, 2, 5, 6]
    assert rows(page) == {'b1': [home, jump if to else None, want, 1]} and seen == [5, 6]
    assert lit(page) == [] and steps(page) == 1
    undo(page)
    assert rows(page)['b1'][2] == [1, 2, 3, 4] and page.errors == []


@pytest.mark.parametrize('n, row', [(7, 1), (7, 2), (8, 1), (8, 2)])
def test_a_duplex_link_at_a_barrel_goes_on_to_the_pair_of_the_strand(page, n, row):
    """An output on 1-2, through the barrel: strand 7 or 8 let go on either
    row puts it on 7-8, where one of its two strands was left behind."""
    ids = barrel(page, [1, 2], to=True, links=[[1, 2]])
    home, jump = ids['cables']
    out = outs(page)[0][0]
    seen = onto(page, home, n, row)
    assert rows(page) == {'b1': [home, jump, [7, 8], 1]} and seen == [7, 8]
    assert steps(page) == 1 and page.errors == []
    undo(page)
    assert rows(page) == {'b1': [home, jump, [1, 2], 1]} and ends(page) == {out: [home, [1, 2]]}


@pytest.mark.parametrize('bad, n, takes', [(5, 6, [6, 7]), (6, 5, [5]), (8, 7, [6, 7])])
def test_on_a_barrels_row_beside_a_bad_strand(page, bad, n, takes):
    """The pair's other strand bad: the free one beside it; with none, the
    strand by itself, as before."""
    ids = barrel(page, [1, 2, 3, 4], to=True)
    home, jump = ids['cables']
    page.evaluate("""async ([c, n]) => { const a = window.app;
        for (const s of n) await fetch(`/api/fiber-cables/${c}/strands/${s}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({bad: true})});
        a.project = await fetch('/api/project').then(r => r.json()); a._fpRender(); a.resetHistory('Initial State'); }""", [home, [bad]])
    quiet(page)
    rig.redrawn(page)
    seen = onto(page, home, n, 1)
    assert rows(page)['b1'][2] == (takes + [1, 2, 3, 4][len(takes):]) and seen == takes and page.errors == []


def test_on_a_barrels_row_beside_a_strand_in_use(page):
    """An output on 5-6: strand 7 goes with 8, and what is patched stays."""
    ids = barrel(page, [1, 2, 3, 4], to=True, links=[[5, 6]])
    home, jump = ids['cables']
    assert onto(page, home, 7, 2) == [7, 8]
    assert rows(page)['b1'][2] == [7, 8, 3, 4] and ends(page) == {outs(page)[0][0]: [home, [5, 6]]} and page.errors == []


@pytest.mark.parametrize('n', [3, 4])
def test_strands_that_are_at_the_barrel_change_places_in_pairs(page, n):
    ids = barrel(page, [1, 2, 3, 4], to=True)
    home = ids['cables'][0]
    assert onto(page, home, n, 1) == [3, 4]
    assert rows(page)['b1'][2] == [3, 4, 1, 2] and page.errors == []


def test_a_bidi_strand_takes_the_one_row(page):
    """The toolbar on BiDi with nothing patched, and a row with one BiDi
    output's strand on it whatever the toolbar says."""
    ids = barrel(page, [1, 2, 3, 4], to=True)
    home = ids['cables'][0]
    rig.mode(page, 'bidi')
    assert onto(page, home, 6, 2) == [6]
    assert rows(page)['b1'][2] == [1, 6, 3, 4]
    rig.mode(page, 'duplex')
    ids = barrel(page, [1, 2], to=True, bidi=[0], procs=NOVA['procs'])
    home = ids['cables'][0]
    out = of_box(page, ids, 0)[0]
    page.evaluate("""([c, out]) => { const a = window.app; return a._fpSaveEnds([{out, cable: c, strands: [1]}], 'x'); }""", [home, out])
    quiet(page)
    rig.redrawn(page)
    assert onto(page, home, 6, 1) == [6]
    assert rows(page)['b1'][2] == [6, 2] and page.errors == []


def test_another_fibers_strand_on_a_row_brings_its_pair(page):
    ids = barrel(page, [1, 2, 3, 4])
    home, jump = ids['cables']
    assert onto(page, jump, 6, 4) == [5, 6]
    got = sorted((v[0], v[2]) for v in rows(page).values())
    assert got == sorted([(home, [1, 2]), (jump, [5, 6])]) and page.errors == []

"""An 8 fiber MTP on the Fiber Plan tab: strands 1 to 4 and 9 to 12.

The whole app numbers an 8 fiber MTP by its plug positions (owner,
2026-11-18: "8-fiber MTP uses the standard"; mtp-polarity.js
MTP_BASE8_POSITIONS), and the tab counted it 1 to 8. What this module holds,
with real drags (fiber_plan_rig):

  - its dots, colors, names, free and spare counts and the side panel's
    strand grid are 1, 2, 3, 4, 9, 10, 11, 12, and a drag onto the box or a
    dot, or from a dot, patches those strands: the third pair is 9 and 10;
  - a run through a barrel onto one, off one and between two reads the same
    strands on the tab, on the server and on the run sheet, and a box input
    let go on the home run lands past the barrel;
  - Auto patch, Change fiber, Unpatch, undo and redo keep to them;
  - a show 1.8.0-beta.1 or beta.2 saved with 5 to 8 opens on 9 to 12, the
    page and the server alike, and opens the same again;
  - a TAC of 8 beside it is 1 to 8 as ever.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_mtp8.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
import processor_catalog as catalog  # noqa: E402
from conftest import open_app  # noqa: E402
from fiber_plan_rig import (CVT, H4F, H5, at, bubble, dot, drag, ends, links, mode, outs, quiet, redo,  # noqa: E402
                            steps, strand, undo)

HAVE = [1, 2, 3, 4, 9, 10, 11, 12]


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    assert pg.errors == [], pg.errors
    context.close()


CARD = {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}
SHOW = {'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': H5, 'cards': [CARD, CARD]}],
        'cables': [{'kind': 'mtp', 'strands': 8, 'name': 'MTP A'}, {'kind': 'tac', 'strands': 8, 'name': 'TAC A'}]}


def open_spares(page, *cables):
    page.evaluate("(ids) => { ids.forEach(c => window.app._fp.expanded.add(`cab:${c}`)); window.app._fpRender(); window.app._fpFit(); }", list(cables))


def drawn(page, cable):
    """The strands a fiber's box shows: [(number, title, its color)]."""
    return page.evaluate("""(c) => [...document.querySelectorAll(`#fp-stage [data-fp-dot^="cab:${c}:l:"]`)].map(e =>
        [Number(e.getAttribute('data-fp-dot').split(':')[3]) + 1, e.title, e.style.borderColor])""", cable)


def grid(page, cable):
    """The side panel's strand grid for a fiber: [(name, in use)]."""
    page.mouse.click(*at(page, bubble(cable)))
    quiet(page)
    return page.evaluate("() => [...document.querySelectorAll('#fp-inspector .fp-strands .fp-strand')].map(e => [e.title, e.classList.contains('on')])")


def bars(page):
    return page.evaluate("() => ((window.app.project.fiberPlan || {}).barrels || []).map(b => [b.id, b.from, b.to, b.fromStrands || null, b.toStart || 1]).sort().map(b => b.slice(1))")


def saved(page):
    return page.evaluate("() => fetch('/api/project').then(r => r.json())")


def legs(page, box_in):
    """A box input's legs, as the page reads them and as the server does."""
    box, key = box_in.split(':')
    here = page.evaluate("""([b, k]) => { const a = window.app;
        return a.fiberRunLegs(a.fiberBoxById(b).fiberLinks[k]).map(l => [l.cable, l.strands]); }""", [box, key])
    project = saved(page)
    index = catalog.FiberLegIndex(project)
    link = next(b for p in project['processors'] for s in p['slots'] if s.get('card')
                for b in s['card'].get('cvts') or [] if b['id'] == box)['fiberLinks'][key]
    assert here == [[l['cable'], l['strands']] for l in catalog.fiber_link_legs(link, index)]
    return here


def test_its_strands_are_drawn_named_and_taken_by_their_positions(page):
    ids = rig.build(page, SHOW)
    mtp, tac = ids['cables']
    now = drawn(page, mtp)
    assert [n for n, *_ in now] == HAVE and [n for n, *_ in drawn(page, tac)] == list(range(1, 9))
    want = page.evaluate("""([c, have]) => { const a = window.app, f = a.getFiberCable(c), e = document.createElement('i');
        return have.map(n => { e.style.borderColor = a.fiberStrandSwatch(n, f).base; return [`${n} ${a.fiberStrandName(n, f)} (free)`, e.style.borderColor]; }); }""", [mtp, HAVE])
    assert [(t.split(' \u00b7 ', 1)[1], c) for _, t, c in now] == [tuple(w) for w in want]
    assert 'Yellow' in now[4][1] and 'Aqua' in now[7][1]
    ports = outs(page)
    mode(page, 'duplex')
    for out, _ in ports[:4]:
        drag(page, dot(out), bubble(mtp))
    assert [ends(page)[o] for o, _ in ports[:4]] == [[mtp, [1, 2]], [mtp, [3, 4]], [mtp, [9, 10]], [mtp, [11, 12]]]
    assert saved(page)['fiberPlan']['ends'] == page.evaluate("() => window.app.project.fiberPlan.ends")
    assert steps(page) == 4
    # full: the fifth output finds no strand
    rig.hush(page)
    drag(page, dot(ports[4][0]), bubble(mtp))
    assert ports[4][0] not in ends(page) and 'is full' in rig.toast(page)
    # the box inputs on the same strands, then the side panel's grid
    for _, box_in in ports[:3]:
        drag(page, dot(box_in), bubble(mtp))
    assert [links(page)[i] for _, i in ports[:3]] == [[mtp, [1, 2]], [mtp, [3, 4]], [mtp, [9, 10]]]
    cells = grid(page, mtp)
    assert [int(t.split()[0]) for t, _ in cells] == HAVE and [on for _, on in cells] == [True] * 6 + [False] * 2
    page.keyboard.press('Escape')
    undo(page)
    undo(page)
    assert links(page) == {ports[0][1]: [mtp, [1, 2]]}
    redo(page)
    redo(page)
    assert links(page)[ports[2][1]] == [mtp, [9, 10]]
    # the third pair let go: patching left the fiber open, so its strands
    # are still drawn; folded, three pairs are, and two spare said
    page.mouse.click(*at(page, strand(mtp, 9)), button='right')
    assert page.inner_text('#fp-ctx .fp-ctx-h') == 'MTP A \u00b7 strand 9 Yellow'
    page.click('#fp-ctx [data-m="strand"]')
    quiet(page)
    assert ports[2][1] not in links(page) and ports[2][0] not in ends(page)
    assert [n for n, *_ in drawn(page, mtp)] == HAVE
    page.click(f'[data-fp-more="cab:{mtp}"]')
    assert [n for n, *_ in drawn(page, mtp)] == [1, 2, 3, 4, 11, 12]
    assert page.inner_text(f'[data-fp-more="cab:{mtp}"]').strip().endswith('2 spare')
    undo(page)
    assert [n for n, *_ in drawn(page, mtp)] == HAVE


def test_a_drag_onto_a_dot_and_from_one(page):
    ids = rig.build(page, SHOW)
    mtp, tac = ids['cables']
    ports = outs(page)
    mode(page, 'bidi')
    drag(page, dot(ports[0][0]), strand(mtp, 9))
    assert ends(page)[ports[0][0]] == [mtp, [9]]
    open_spares(page, mtp, tac)
    drag(page, strand(mtp, 9, 'r'), dot(ports[0][1]))
    assert links(page)[ports[0][1]] == [mtp, [9]]
    mode(page, 'duplex')
    drag(page, strand(mtp, 11), dot(ports[1][0]))
    drag(page, strand(tac, 5), dot(ports[2][0]))
    assert ends(page)[ports[1][0]] == [mtp, [11, 12]] and ends(page)[ports[2][0]] == [tac, [5, 6]]


def test_auto_patch_and_change_fiber(page):
    ids = rig.build(page, {**SHOW, 'bidi': [0, 1, 2, 3], 'links': [[0, 'p1', 0, [1]]]})
    mtp, tac = ids['cables']
    ports = [p for p in outs(page) if p[1]]
    assert len(ports) == 8
    page.click('#fp-auto-on')
    page.wait_for_function("() => !window.app._fpUnpatched().length")
    quiet(page)
    assert [links(page)[i] for _, i in ports] == [[mtp, [n]] for n in HAVE]
    page.mouse.click(*at(page, f'#fp-stage .fp-box[data-fp-id="{ids["boxes"][3]["id"]}"]'), button='right')
    r = page.locator('#fp-ctx [data-fp-change]').first
    r.hover()
    r.locator('[data-fp-to]', has_text='TAC A').first.click()
    quiet(page)
    assert [links(page)[i] for _, i in ports[6:]] == [[tac, [1]], [tac, [2]]]
    # and back: the two strands it left
    page.mouse.click(*at(page, f'#fp-stage .fp-box[data-fp-id="{ids["boxes"][3]["id"]}"]'), button='right')
    r = page.locator('#fp-ctx [data-fp-change]').first
    r.hover()
    line = r.locator('[data-fp-to]', has_text='MTP A').first
    assert '2 free' in line.inner_text()
    line.click()
    quiet(page)
    assert [links(page)[i] for _, i in ports[6:]] == [[mtp, [11]], [mtp, [12]]]
    page.click('#fp-auto-on')
    quiet(page)


RUNS = {**SHOW, 'cables': [{'kind': 'mtp', 'strands': 8, 'name': 'HOME'}, {'kind': 'mtp', 'strands': 8, 'name': 'RUN'}, {'kind': 'tac', 'strands': 4, 'name': 'SHORT'}]}


def test_a_run_through_barrels_onto_one_and_off_one(page):
    ids = rig.build(page, RUNS)
    home, run, short = ids['cables']
    truss = f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'
    ports = outs(page)
    mode(page, 'duplex')
    for out, _ in ports[:3]:
        drag(page, dot(out), bubble(home))
    # each pair let go on the location, and on from there
    for n in (1, 3, 9):
        # (on a barrel that is there a strand swaps; the + barrel under it makes one more)
        drag(page, strand(home, n, 'r'), '#fp-stage [data-fp-barrel-add]' if page.locator('#fp-stage [data-fp-barrel-add]').count() else truss)
    names = page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-xs-l')].map(e => e.textContent)")
    assert sorted(names) == sorted(['1 Blue', '2 Orange', '3 Green', '4 Brown', '9 Yellow', '10 Violet'])
    for bar in sorted(b['id'] for b in saved(page)['fiberPlan']['barrels']):
        drag(page, dot(f'barr:{bar}:0'), bubble(run))
    assert bars(page) == [[home, run, [1, 2], 1], [home, run, [3, 4], 3], [home, run, [9, 10], 9]]
    assert saved(page)['fiberPlan']['barrels'] == page.evaluate("() => window.app.project.fiberPlan.barrels")
    names = page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-xs-r')].map(e => e.textContent)")
    assert {'9 Yellow', '10 Violet'} <= set(names) and not {n for n in names if n.split()[0] in '5678'}
    # a box input let go on the home run goes on past its barrel
    for _, box_in in ports[:3]:
        drag(page, dot(box_in), bubble(home))
    assert links(page)[ports[2][1]] == [run, [9, 10]]
    assert legs(page, ports[2][1]) == [[home, [9, 10]], [run, [9, 10]]]
    # the third pair of the home run is the last in use: two spare
    assert page.evaluate("(c) => [...window.app._fpUsedStrands(window.app._fp.model, window.app.getFiberCable(c))].sort((a, b) => a - b)", home) == [1, 2, 3, 4, 9, 10]
    # the run sheet says the same strands by the barrels
    rows = page.evaluate("""() => { const a = window.app; return a._fpPrinting(null, () => { const m = a._fpModel(), L = a._fpLayout(m), ctx = document.createElement('canvas').getContext('2d');
        return L.barrels.map(k => a._fpBarrelRows(k, ctx, () => {}).map(r => [r.f, r.ds, r.left.text, r.right.text])); }); }""")
    assert [r[:2] for r in rows[2]] == [[9, 9], [10, 10]] and rows[2][0][2:] == ['9 Yellow', '9 Yellow']
    # one pair unpatched end to end, and back
    before = steps(page)
    page.mouse.click(*at(page, strand(home, 9)), button='right')
    page.click('#fp-ctx [data-m="run"]')
    quiet(page)
    assert bars(page) == [[home, run, [1, 2], 1], [home, run, [3, 4], 3]] and ports[2][1] not in links(page)
    assert steps(page) == before + 1
    undo(page)
    assert bars(page)[2] == [home, run, [9, 10], 9] and links(page)[ports[2][1]] == [run, [9, 10]]
    # one drag through the location off it, onto a TAC of 4
    rig.build(page, RUNS)
    home, run, short = page.evaluate("() => window.app.getFiberCables().map(c => c.id)")
    ports = outs(page)
    truss = f'#fp-stage [data-fp-mid="{page.evaluate("() => window.app.getBeaches()[0].id")}"]'
    mode(page, 'duplex')
    drag(page, dot(ports[0][0]), strand(home, 9))
    drag(page, dot(ports[0][0]), bubble(home), truss, bubble(short), dot(ports[0][1]))
    assert bars(page) == [[home, short, [9, 10], 1]] and legs(page, ports[0][1]) == [[home, [9, 10]], [short, [1, 2]]]


def test_a_whole_mtp_to_a_whole_mtp(page):
    """+ Add barrel: a barrel of every strand, with no strands of its own
    named, joins 9 to 9."""
    ids = rig.build(page, {**SHOW, 'links': [[0, 'p1', 0, [9, 10]]]})
    mtp = ids['cables'][0]
    ports = outs(page)
    page.mouse.click(*at(page, bubble(mtp)))
    page.click('#fp-inspector [data-fp-act="add-barrel"]')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)
    (home, to, given, start), = bars(page)
    assert to == mtp and given is None and start == 1
    assert legs(page, ports[0][1]) == [[home, [9, 10]], [mtp, [9, 10]]]
    names = page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-xs-l')].map(e => parseInt(e.textContent, 10))")
    assert names == HAVE


def test_a_show_saved_with_5_to_8_opens_on_9_to_12(page):
    ids = rig.build(page, {**RUNS, 'links': [[0, 'p1', 1, [1, 2]], [1, 'p1', 1, [9, 10]]]})
    home, run, short = ids['cables']
    ports = [p for p in outs(page) if p[1]]
    old = saved(page)
    a, b = [next(p for p in ports if p[1] == f'{ids["boxes"][n]["id"]}:p1') for n in (0, 1)]
    old['fiberPlan'] = {
        'ends': [{'out': a[0], 'cable': home, 'strands': [3, 4]}, {'out': b[0], 'cable': home, 'strands': [5, 6]},
                 {'out': ports[-1][0], 'cable': short, 'strands': [3, 4]}],
        'barrels': [{'id': 'bar1', 'from': home, 'to': run, 'beachId': ids['beaches'][0], 'fromStrands': [3, 4]},
                    {'id': 'bar2', 'from': home, 'to': run, 'beachId': ids['beaches'][0], 'fromStrands': [5, 6], 'toStart': 5},
                    {'id': 'bar3', 'from': home, 'to': None, 'beachId': ids['beaches'][0], 'fromStrands': [7, 8]}]}
    for _ in range(2):
        page.evaluate(rig.LOAD_JS, old)
        rig.open_tab(page)
        assert ends(page) == {a[0]: [home, [3, 4]], b[0]: [home, [9, 10]], ports[-1][0]: [short, [3, 4]]}
        assert bars(page) == [[home, run, [3, 4], 1], [home, run, [9, 10], 9], [home, None, [11, 12], 1]]
        assert legs(page, b[1]) == [[home, [9, 10]], [run, [9, 10]]] and legs(page, a[1]) == [[home, [3, 4]], [run, [1, 2]]]
        assert [n for n, *_ in drawn(page, home)] == [3, 4, 9, 10, 11, 12]
        now = saved(page)
        assert now['fiberPlan'] == page.evaluate("() => window.app.project.fiberPlan")
        assert steps(page) == 0 and not page.evaluate("() => window.app.projectHasUnsavedChanges()")
        old = now
    # an edit after it is taken, and undone
    mode(page, 'duplex')
    drag(page, dot(a[0]), strand(short, 3))
    drag(page, dot(ports[-1][0]), bubble(run))
    assert ends(page)[ports[-1][0]] == [run, [3, 4]]
    undo(page)
    assert ends(page)[b[0]] == [home, [9, 10]]

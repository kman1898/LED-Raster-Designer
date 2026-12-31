"""An SX40's outputs each feed the box on their own letter and no other, so
on the Fiber Plan both ends of such a link go on a fiber together.

The owner: "it's a tac 4 so first two strands to A", and with Auto patch off
only the output's end was patched. The rule is a fact on the SX40's catalog
entry (outputsOwnBox) and holds with Auto patch off, which every test here
keeps off. What this module holds, with real drags (fiber_plan_rig):

  - an output let go on a fiber, on a strand of it, several picked at once or
    dragged through a location: its box input goes on the same strands, or on
    the ones they run on to past the barrels, in one undo step;
  - the box input let go first takes its output along the same way;
  - a half patched link from a saved show is finished by dropping its output
    again, and nothing else on the plan is touched;
  - a barrel let go on the next fiber takes the box on with it;
  - another output's strands, another output's box and a locked screen are
    refused whole, and said;
  - a NovaStar H is patched one end at a time, as before.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_own_box.py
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
from fiber_plan_rig import (CVT, H4F, H5, SX40, at, bubble, dot, drag, ends, hush, links, mode, outs, quiet, redo,  # noqa: E402
                            steps, strand, toast, undo)
from test_hidden_screen_binder import FEED_JS  # noqa: E402

TAC = {'kind': 'tac', 'strands': 4}
SX = {'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': SX40}],
      'cables': [{**TAC, 'name': 'TAC A'}, {**TAC, 'name': 'TAC B'}, {'kind': 'tac', 'strands': 12, 'name': 'HOME'}]}


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


@pytest.fixture(autouse=True)
def _off_and_no_errors(page):
    yield
    assert page.evaluate("() => window.app.fiberPlanSettings().autoPatch.on") is False
    assert page.errors == [], page.errors


def sx(page, word='duplex', **kw):
    """The SX40, its XDs A to D and the cables: ids, [[output, input]]."""
    ids = rig.build(page, {**SX, **kw})
    mode(page, word)
    return ids, [p for p in outs(page) if p[1]]


def both(page, port):
    """[the output's end, its box input's link]."""
    return [ends(page).get(port[0]), links(page).get(port[1])]


def boxes_on(page):
    """The box inputs' links as the server holds them."""
    procs = rig.show(page)[2]
    return {f"{b['id']}:{k}": [v['cable'], v['strands']] for p in procs for s in p['slots'] if s.get('card')
            for b in s['card'].get('cvts') or [] for k, v in (b.get('fiberLinks') or {}).items()}


def plan(page, **what):
    """The show's Fiber Plan record as a saved show would bring it."""
    page.evaluate("""(what) => fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(what)})
        .then(x => x.json()).then(d => { if (d.error) throw new Error(d.error); window.app.project.fiberPlan = d.fiberPlan; window.app.resetHistory('Fiber Plan test'); })""", what)
    rig.redrawn(page)


def barrels(page):
    return [(b['from'], b['to'], b['fromStrands']) for b in page.evaluate("() => window.app.project.fiberPlan.barrels || []")]


def truss(ids):
    return f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'


def pick_all(page, dots):
    page.keyboard.down('Shift')
    for d in dots:
        page.mouse.click(*at(page, d))
    page.keyboard.up('Shift')


# ── the fact ─────────────────────────────────────────────────────────────

def test_only_the_sx40_says_so():
    have = [d['id'] for d in catalog.load_catalog()['devices'] if d.get('outputsOwnBox')]
    assert have == [SX40]
    assert 'A B C or D port' in catalog.get_device(SX40)['outputsOwnBoxNote']


# ── an output let go on a fiber ──────────────────────────────────────────

@pytest.mark.parametrize('second', [2, 1], ids=['then-C', 'then-B'])
def test_a_tac_4_takes_a_on_1_and_2_and_the_next_on_3_and_4(page, second):
    """The owner's own case: Duplex, Auto patch off, an empty TAC 4."""
    ids, ports = sx(page)
    tac = ids['cables'][0]
    a, n = ports[0], ports[second]
    drag(page, dot(a[0]), bubble(tac))
    assert both(page, a) == [[tac, [1, 2]]] * 2 and steps(page) == 1
    drag(page, dot(n[0]), bubble(tac))
    assert both(page, n) == [[tac, [3, 4]]] * 2 and steps(page) == 2
    # those two links and no other, and the server has them
    assert set(ends(page)) == {a[0], n[0]} and set(links(page)) == {a[1], n[1]}
    assert boxes_on(page) == links(page)
    undo(page)
    assert both(page, n) == [None, None] and both(page, a) == [[tac, [1, 2]]] * 2
    undo(page)
    assert ends(page) == {} and links(page) == {} and boxes_on(page) == {}
    redo(page)
    assert both(page, a) == [[tac, [1, 2]]] * 2
    redo(page)
    assert both(page, n) == [[tac, [3, 4]]] * 2 and steps(page) == 2
    # a full fiber takes no third, and says so
    hush(page)
    c = next(p for p in ports if p not in (a, n))
    drag(page, dot(c[0]), bubble(tac))
    assert 'TAC A is full' in toast(page) and both(page, c) == [None, None] and steps(page) == 2


@pytest.mark.parametrize('word', ['auto', 'bidi'])
def test_the_signal_choice_leaves_it_a_pair(page, word):
    ids, ports = sx(page, word)
    hush(page)
    drag(page, dot(ports[1][0]), bubble(ids['cables'][0]))
    assert both(page, ports[1]) == [[ids['cables'][0], [1, 2]]] * 2
    assert ('has no BiDi' in toast(page)) == (word == 'bidi')


def test_on_a_strand_of_it_and_moved_to_another_fiber(page):
    ids, ports = sx(page)
    a, b, _ = ids['cables']
    drag(page, dot(ports[3][0]), strand(a, 3))
    assert both(page, ports[3]) == [[a, [3, 4]]] * 2 and steps(page) == 1
    drag(page, dot(ports[3][0]), bubble(b))
    assert both(page, ports[3]) == [[b, [1, 2]]] * 2 and steps(page) == 2


def test_a_channel_of_a_cat_snake(page):
    ids, ports = sx(page, cables=[{'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 4, 'name': 'Cat6A A'}])
    drag(page, dot(ports[2][0]), bubble(ids['cables'][0]))
    # (one cable end to end: the link says both ends)
    assert ends(page) == {} and links(page) == {ports[2][1]: [ids['cables'][0], [1]]} and steps(page) == 1


def test_the_whole_processor_at_once(page):
    ids, ports = sx(page)
    home = ids['cables'][2]
    pick_all(page, [dot(o) for o, _ in ports])
    drag(page, dot(ports[0][0]), bubble(home))
    want = {n: [home, [2 * n + 1, 2 * n + 2]] for n in range(4)}
    assert {n: ends(page)[o] for n, (o, _) in enumerate(ports)} == want
    assert {n: links(page)[i] for n, (_, i) in enumerate(ports)} == want
    assert steps(page) == 1
    undo(page)
    assert ends(page) == {} and links(page) == {}


def test_the_backup_processors_output_takes_its_own_input(page):
    ids = rig.build(page, {**SX, 'procs': [{'name': 'MAIN', 'device': SX40, 'backup': 'SPARE'}]})
    mode(page, 'duplex')
    tac = ids['cables'][0]
    a = f"{ids['boxes'][0]['id']}:b1"
    out = next(o for o, i in outs(page) if i == a)
    drag(page, dot(out), bubble(tac))
    assert ends(page) == {out: [tac, [1, 2]]} and links(page) == {a: [tac, [1, 2]]}


@pytest.mark.parametrize('device', ['brompton-xd-s', 'brompton-xd-t'])
def test_whatever_box_is_on_the_trunk(page, device):
    ids, _ = sx(page)
    page.evaluate("""([p, b, d]) => fetch(`/api/processors/${p}/cvts/${b}/model`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({deviceId: d})})
        .then(r => r.json()).then(async r => { if (r.error) throw new Error(r.error); const a = window.app;
            a.project = await fetch('/api/project').then(x => x.json()); await a.refreshProcessors(); await a.refreshPortAssignment(); a.resetHistory('Fiber Plan test'); })""",
                  [ids['procs'][0]['id'], ids['boxes'][0]['id'], device])
    rig.open_tab(page)
    port = outs(page)[0]
    assert page.evaluate("(b) => window.app.fiberBoxById(b).deviceId", port[1].split(':')[0]) == device
    drag(page, dot(port[0]), bubble(ids['cables'][0]))
    assert both(page, port) == [[ids['cables'][0], [1, 2]]] * 2


# ── the box input let go, and links half patched ─────────────────────────

def test_the_box_input_let_go_first(page):
    ids, ports = sx(page)
    tac = ids['cables'][0]
    drag(page, dot(ports[2][1]), bubble(tac))
    assert both(page, ports[2]) == [[tac, [1, 2]]] * 2 and steps(page) == 1
    drag(page, dot(ports[0][1]), strand(tac, 3, 'r'))
    assert both(page, ports[0]) == [[tac, [3, 4]]] * 2 and steps(page) == 2
    undo(page)
    undo(page)
    assert ends(page) == {} and links(page) == {}


def test_a_half_patched_output_let_go_there_again(page):
    """As beta.11 saved them: A and C on the fiber, their boxes bare."""
    ids, ports = sx(page)
    tac = ids['cables'][0]
    plan(page, ends=[{'out': ports[0][0], 'cable': tac, 'strands': [1, 2]}, {'out': ports[2][0], 'cable': tac, 'strands': [3, 4]}])
    saved = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    page.evaluate(rig.LOAD_JS, saved)
    rig.open_tab(page)
    # opening the show patches nothing
    page.wait_for_timeout(900)
    assert links(page) == {} and steps(page) == 0
    drag(page, dot(ports[2][0]), bubble(tac))
    assert both(page, ports[2]) == [[tac, [3, 4]]] * 2 and steps(page) == 1
    assert both(page, ports[0]) == [[tac, [1, 2]], None], 'only the link dragged'
    drag(page, dot(ports[0][0]), strand(tac, 1))
    assert both(page, ports[0]) == [[tac, [1, 2]]] * 2
    undo(page)
    undo(page)
    assert links(page) == {} and set(ends(page)) == {ports[0][0], ports[2][0]}


def test_the_fibers_far_end_onto_the_box_it_is_on_already(page):
    """The second drag it used to take: the backup input, bare, is not what
    it means, and there is nothing left to do or to refuse."""
    ids = rig.build(page, {**SX, 'beaches': [], 'cables': SX['cables'][:1], 'procs': [{'name': 'MAIN', 'device': SX40, 'backup': 'SPARE'}]})
    mode(page, 'duplex')
    tac = ids['cables'][0]
    a = outs(page)[0]
    drag(page, dot(a[0]), bubble(tac))
    hush(page)
    drag(page, strand(tac, 1, 'r'), f'#fp-stage .fp-box[data-fp-id="{a[1].split(":")[0]}"] img')
    assert both(page, a) == [[tac, [1, 2]]] * 2 and links(page) == {a[1]: [tac, [1, 2]]}
    assert steps(page) == 1 and not toast(page).strip()


def test_a_new_fiber_from_the_window_takes_both(page):
    ids, ports = sx(page)
    a = ports[0]
    plan(page, ends=[{'out': a[0], 'cable': ids['cables'][0], 'strands': [1, 2]}])
    drag(page, dot(a[0]), *rig.around(page, dot(a[0]), dot(a[1])))
    page.click('#fp-modal-host [data-fp-q="cable"][data-v="new"]')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)
    made = page.evaluate("() => window.app.getFiberCables().slice(-1)[0].id")
    assert made not in ids['cables'] and both(page, a) == [[made, [1, 2]]] * 2 and steps(page) == 1


def test_change_fiber_on_a_half_patched_output(page):
    ids, ports = sx(page)
    a, b, _ = ids['cables']
    plan(page, ends=[{'out': ports[0][0], 'cable': a, 'strands': [1, 2]}])
    page.mouse.click(*at(page, dot(ports[0][0])), button='right')
    row = page.locator('#fp-ctx .menu-submenu-parent, #fp-ctx [data-fp-change]').first
    row.hover()
    page.locator(f'#fp-ctx [data-fp-to="{b}"]').first.click()
    quiet(page)
    assert both(page, ports[0]) == [[b, [1, 2]]] * 2 and steps(page) == 1


# ── runs through barrels ─────────────────────────────────────────────────

def test_a_barrel_takes_the_box_on_to_the_next_fiber(page):
    """Hop by hop: output to home run, its far end to the truss, the barrel
    on to the next fiber."""
    ids, ports = sx(page)
    run, _, home = ids['cables']
    a = ports[0]
    drag(page, dot(a[0]), bubble(home))
    drag(page, dot(f'cab:{home}:r:0'), truss(ids))
    assert barrels(page) == [(home, None, [1, 2])]
    before = steps(page)
    drag(page, dot('barr:bar1:0'), bubble(run))
    assert barrels(page) == [(home, run, [1, 2])]
    assert both(page, a) == [[home, [1, 2]], [run, [1, 2]]] and steps(page) == before + 1
    undo(page)
    assert barrels(page) == [(home, None, [1, 2])] and both(page, a)[0] == [home, [1, 2]]
    redo(page)
    assert both(page, a) == [[home, [1, 2]], [run, [1, 2]]]


def test_a_barrel_let_go_on_the_boxs_picture(page):
    """The box is on the home run already, so none of its inputs is bare."""
    ids, ports = sx(page)
    home = ids['cables'][2]
    a = ports[0]
    drag(page, dot(a[0]), bubble(home))
    drag(page, dot(f'cab:{home}:r:0'), truss(ids))
    drag(page, dot('barr:bar1:0'), f'#fp-stage .fp-box[data-fp-id="{a[1].split(":")[0]}"] img')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)
    made = page.evaluate("() => window.app.getFiberCables().slice(-1)[0].id")
    assert barrels(page) == [(home, made, [1, 2])] and both(page, a) == [[home, [1, 2]], [made, [1, 2]]]


def test_onto_a_home_run_whose_barrels_are_there(page):
    ids, ports = sx(page)
    run, _, home = ids['cables']
    plan(page, barrels=[{'id': 'bar1', 'from': home, 'to': run, 'beachId': ids['beaches'][0], 'fromStrands': [5, 6, 7, 8]}])
    drag(page, dot(ports[1][0]), strand(home, 7))
    assert both(page, ports[1]) == [[home, [7, 8]], [run, [3, 4]]] and steps(page) == 1
    # and from the box's side, back through the barrel
    drag(page, dot(ports[0][1]), strand(run, 1, 'r'))
    assert both(page, ports[0]) == [[home, [5, 6]], [run, [1, 2]]] and steps(page) == 2
    undo(page)
    assert both(page, ports[0]) == [None, None]


def test_dragged_through_a_location_and_let_go_short_of_the_box(page):
    ids, ports = sx(page, cables=[{**TAC, 'name': 'TAC A'}, {'kind': 'tac', 'strands': 12, 'name': 'HOME'}])
    run, home = ids['cables']
    drag(page, dot(ports[0][0]), bubble(home), truss(ids), bubble(run))
    assert barrels(page) == [(home, run, [1, 2])]
    assert both(page, ports[0]) == [[home, [1, 2]], [run, [1, 2]]] and steps(page) == 1


def test_a_box_input_never_lands_on_another_outputs_run(page):
    """A saved show: A and B on the home run, a barrel on to the TAC 4, both
    boxes bare. B's box finds B's strands; A's strands are refused it."""
    ids, ports = sx(page)
    run, _, home = ids['cables']
    a, b = ports[:2]
    plan(page, barrels=[{'id': 'bar1', 'from': home, 'to': run, 'beachId': ids['beaches'][0], 'fromStrands': [1, 2, 3, 4]}],
         ends=[{'out': a[0], 'cable': home, 'strands': [1, 2]}, {'out': b[0], 'cable': home, 'strands': [3, 4]}])
    hush(page)
    drag(page, dot(b[1]), strand(run, 1, 'r'))
    assert links(page) == {} and steps(page) == 0 and toast(page).strip()
    drag(page, dot(b[1]), bubble(run))
    assert both(page, b) == [[home, [3, 4]], [run, [3, 4]]] and both(page, a) == [[home, [1, 2]], None] and steps(page) == 1


# ── refused ──────────────────────────────────────────────────────────────

def test_strands_another_box_holds_are_refused_whole(page):
    ids, ports = sx(page, links=[[1, 'p1', 0, [1, 2]]])
    tac = ids['cables'][0]
    hush(page)
    drag(page, dot(ports[0][0]), strand(tac, 1))
    assert both(page, ports[0]) == [None, None] and steps(page) == 0 and toast(page).strip()
    hush(page)
    drag(page, dot(ports[0][0]), strand(tac, 2))
    assert both(page, ports[0]) == [None, None] and steps(page) == 0 and toast(page).strip()
    drag(page, dot(ports[0][0]), bubble(tac))
    assert both(page, ports[0]) == [[tac, [3, 4]]] * 2


def test_another_outputs_box_is_refused(page):
    ids, ports = sx(page)
    hush(page)
    drag(page, dot(ports[2][0]), bubble(ids['cables'][0]), dot(ports[0][1]))
    assert ends(page) == {} and links(page) == {} and steps(page) == 0
    assert 'To feed another box from it, move the box onto that output' in toast(page)


def test_a_barrel_onto_another_outputs_box_is_refused(page):
    ids, ports = sx(page)
    home = ids['cables'][2]
    drag(page, dot(ports[0][0]), bubble(home))
    drag(page, dot(f'cab:{home}:r:0'), truss(ids))
    was = (ends(page), links(page), steps(page))
    hush(page)
    drag(page, dot('barr:bar1:0'), dot(ports[2][1]))
    assert 'To feed another box from it, move the box onto that output' in toast(page)
    assert not page.locator('#fp-modal-host .fp-modal').count() and (ends(page), links(page), steps(page)) == was


@pytest.mark.parametrize('side', ['output', 'input'])
def test_a_locked_screen_refuses_both_ends(page, side):
    ids, _ = sx(page)
    assert page.evaluate(FEED_JS) == 1
    page.evaluate("""async () => { const l = window.app.project.layers.find(x => x.name.startsWith('FEED'));
        await fetch(`/api/layer/${l.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})}); l.locked = true;
        window.app.resetHistory('Fiber Plan test'); }""")
    rig.open_tab(page)
    port = outs(page)[0]
    hush(page)
    drag(page, dot(port[0 if side == 'output' else 1]), bubble(ids['cables'][0]))
    assert ends(page) == {} and links(page) == {} and steps(page) == 0
    assert 'is locked. Unlock it to change it.' in toast(page)


# ── every other processor ────────────────────────────────────────────────

def test_a_novastar_h_is_patched_one_end_at_a_time(page):
    ids = rig.build(page, {**SX, 'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}]}]})
    mode(page, 'duplex')
    run, tac, home = ids['cables']
    a, b, c = [p for p in outs(page) if p[1]][:3]
    drag(page, dot(a[0]), bubble(tac))
    assert ends(page) == {a[0]: [tac, [1, 2]]} and links(page) == {}
    drag(page, dot(a[0]), bubble(tac))          # again: still that end only
    assert links(page) == {} and steps(page) == 1
    drag(page, dot(b[1]), strand(tac, 3, 'r'))
    assert links(page) == {b[1]: [tac, [3, 4]]} and set(ends(page)) == {a[0]}
    drag(page, dot(c[0]), bubble(home))
    drag(page, dot(f'cab:{home}:r:0'), truss(ids))
    drag(page, dot('barr:bar1:0'), bubble(run))
    assert barrels(page) == [(home, run, [1, 2])] and both(page, c) == [[home, [1, 2]], None]


def test_a_novastar_h_dragged_short_of_its_box_stops_there(page):
    ids = rig.build(page, {**SX, 'cables': [{**TAC, 'name': 'TAC A'}, {'kind': 'tac', 'strands': 12, 'name': 'HOME'}],
                           'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}]})
    mode(page, 'duplex')
    run, home = ids['cables']
    a = outs(page)[0]
    drag(page, dot(a[0]), bubble(home), truss(ids), bubble(run))
    assert barrels(page) == [(home, run, [1, 2])] and both(page, a) == [[home, [1, 2]], None]

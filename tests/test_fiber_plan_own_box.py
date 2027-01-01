"""An output and the breakout box it feeds go on a fiber together, on every
processor, with Auto patch on or off.

The owner: "it's a tac 4 so first two strands to A", for an SX40, whose
outputs were patched at that end only; then, 2026-12-31: "The same goes for
any processor paired with breakouts." Which box input an output feeds is
what the Data tab says; there is no list of gear. What this module holds,
with real drags (fiber_plan_rig):

  - an output let go on a fiber, on a strand of it, several picked at once or
    dragged through a location: its box input goes on the same strands, or on
    the ones they run on to past the barrels, in one undo step;
  - the box input let go first takes its output along the same way;
  - a half patched link from a saved show is finished by dropping either end
    again, one saved on two fibers comes together where the drop was, and
    nothing else on the plan is touched; opening a show patches nothing;
  - a barrel let go on the next fiber takes the box on with it;
  - another output's strands, another output's box and a locked screen are
    refused whole, and said;
  - all of it on every processor and card in the catalog that takes a box:
    two inputs on one box, a switch on two outputs, a backup processor and a
    backup box, fiber converters, BiDi and Duplex, every kind of fiber;
  - an output with no box yet goes on alone, and a link on copper is left.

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
from fiber_plan_rig import (CVT, H4F, H5, HELIOS, RS12, SX40, at, bidi, bubble, dot, drag, ends, hush, links, mode,  # noqa: E402
                            outs, plan, quiet, redo, steps, strand, toast, undo)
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


def barrels(page):
    return [(b['from'], b['to'], b.get('fromStrands')) for b in page.evaluate("() => (window.app.project.fiberPlan || {}).barrels || []")]


def truss(ids):
    return f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'


def pick_all(page, dots):
    page.keyboard.down('Shift')
    for d in dots:
        page.mouse.click(*at(page, d))
    page.keyboard.up('Shift')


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


def test_a_locked_screen_holds_the_fiber_of_a_unit_that_is_its_own_card(page):
    """An SQ200 feeds a QD-S, a unit with fiber of its own, and the screen is
    on a box behind it: the fiber between the two stays as it is."""
    ids = rig.build(page, {'procs': [{'name': 'SQ', 'device': 'brompton-sq200', 'cards': [{'device': QD, 'boxes': [{'device': 'brompton-xd'}]}]}],
                           'cables': [{**TAC, 'name': 'TAC A'}]})
    mode(page, 'duplex')
    tac, qd = ids['cables'][0], ids['procs'][0]['cards'][0]
    out = f"{ids['procs'][0]['id']}:{qd}:p1"
    drag(page, dot(out), bubble(tac))
    assert both(page, [out, f'{qd}:p1']) == [[tac, [1, 2]]] * 2
    assert page.evaluate(FEED_JS) == 1
    name = page.evaluate("""async () => { const l = window.app.project.layers.find(x => x.name.startsWith('FEED'));
        await fetch(`/api/layer/${l.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})}); l.locked = true;
        window.app.resetHistory('Fiber Plan test'); return l.name; }""")
    rig.open_tab(page)
    was = rig.show(page)
    want = f'{name} is locked. Unlock it to change it.'
    for act in ("(c) => window.app._fpDeleteCables([c])", "(c) => window.app._fpUnpatch({kind: 'cable', cable: c, strands: []}, 'fiber')",
                "(c) => window.app._fpChangeType(c, 'mtp:12')"):
        hush(page)
        page.evaluate(act, tac)
        quiet(page)
        assert want in toast(page), act
    hush(page)
    page.evaluate("([o, c]) => window.app._fpDropOutput(o, window.app.getFiberCable(c), 3)", [out, tac])
    quiet(page)
    assert want in toast(page)
    assert rig.show(page) == was and steps(page) == 0
    # and the server holds the same line
    said = page.evaluate("""async (c) => { const r = await fetch(`/api/fiber-cables/${c}`, {method: 'PUT',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify({kind: 'mtp', strands: 12})});
        return [r.status, (await r.json()).error]; }""", tac)
    assert said == [409, want]


# ── every processor with a box on it ─────────────────────────────────────

CVT10 = 'novastar-cvt10'
UHD_CONV = 'novastar-novapro-uhd-jr-converter'
QD = 'brompton-card-qd-s'
CAT = catalog.load_catalog()['devices']
HOME = [{'kind': 'tac', 'strands': 24, 'name': 'HOME'}, {'kind': 'tac', 'strands': 12, 'name': 'RUN'}, {'kind': 'tac', 'strands': 12, 'name': 'OTHER'}]
H = {'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}]}
HEL = {'name': 'HEL', 'device': HELIOS, 'cards': [{'boxes': [{'device': RS12}, {'device': RS12, 'inputs': 2}]}]}


def _gear():
    """(name, a processor with a box of its maker on it) for every fiber
    processor and fiber card in the catalog."""
    host = {'novastar-h': H5, 'novastar-mx': 'novastar-mx6000-pro', 'brompton': 'brompton-sq200'}
    box = {'NovaStar': CVT10, 'Megapixel': RS12}
    forty = next(d['id'] for d in CAT if d['kind'] == 'cvt' and d.get('trunkRate') == '40G')
    for d in CAT:
        if not d.get('trunks') or d['kind'] not in ('processor', 'card'):
            continue
        # (an SX40 is made with its boxes; a QD-S is itself the SQ200's box)
        boxes = {} if d['vendor'] == 'Brompton' else {'boxes': [{'device': forty if d.get('trunkRate') == '40G' else box[d['vendor']]}]}
        if d['kind'] == 'card':
            yield pytest.param({'name': 'MAIN', 'device': host[d['family']], 'cards': [{'device': d['id'], **boxes}]}, id=d['id'])
        else:
            yield pytest.param({'name': 'MAIN', 'device': d['id'], **({'cards': [boxes]} if boxes else {})}, id=d['id'])


def gear(page, proc, word='duplex', **kw):
    """`proc` and the cables HOME, RUN and OTHER: ids, [[output, input]]."""
    ids = rig.build(page, {'beaches': ['Truss'], 'procs': [proc], 'cables': HOME, **kw})
    mode(page, word)
    return ids, [p for p in outs(page) if p[1]]


@pytest.mark.parametrize('proc', _gear())
def test_every_processor_and_card_in_the_catalog(page, proc):
    ids, ports = gear(page, proc, 'auto')
    home, _, other = ids['cables']
    assert ports, 'an output that feeds a box'
    o, i = ports[0]
    drag(page, dot(o), bubble(home))
    assert both(page, (o, i)) == [[home, [1, 2]]] * 2 and steps(page) == 1
    assert boxes_on(page).get(i, [home, [1, 2]]) == [home, [1, 2]]
    undo(page)
    assert ends(page) == {} and links(page) == {}
    drag(page, dot(i), bubble(other))
    assert both(page, (o, i)) == [[other, [1, 2]]] * 2 and steps(page) == 1
    assert set(ends(page)) == {o} and set(links(page)) == {i}


@pytest.mark.parametrize('word', ['duplex', 'bidi'])
@pytest.mark.parametrize('proc, n', [
    (H, 4), (HEL, 3), ({**H, 'backup': 'SPARE'}, 8),
    ({'name': 'MCTRL', 'device': 'novastar-mctrl4k', 'cards': [{'boxes': [{'device': UHD_CONV}, {'device': CVT}]}]}, 4),
    ({'name': 'SQ', 'device': 'brompton-sq200', 'backup': 'SPARE', 'cards': [{'device': QD}]}, 2),
], ids=['h-two-opts-a-box', 'helios-20g', 'h-backup-processor', 'fiber-converter', 'sq200-backup'])
def test_each_output_pairs_with_its_own_input(page, proc, n, word):
    """Every output of it, dragged by turns from its end and its box's: two
    inputs on one box, and a backup processor's, never cross."""
    ids, ports = gear(page, proc, word)
    home = ids['cables'][0]
    assert len(ports) == n and len({i for _, i in ports}) == n, ports
    width = 1 if word == 'bidi' and 'brompton' not in proc['device'] else 2
    for k, p in enumerate(ports):
        drag(page, dot(p[k % 2]), bubble(home))
        assert both(page, p) == [[home, list(range(width * k + 1, width * (k + 1) + 1))]] * 2, k
        assert set(ends(page)) == {o for o, _ in ports[:k + 1]} and set(links(page)) == {i for _, i in ports[:k + 1]}
        assert steps(page) == k + 1 and (width == 1) == bidi(page, p[1])
    assert boxes_on(page).items() <= links(page).items()
    was = (ends(page), links(page))
    for _ in range(n):
        undo(page)
    assert ends(page) == {} and links(page) == {}
    for _ in range(n):
        redo(page)
    assert (ends(page), links(page)) == was


def test_a_card_in_backup_mode_pairs_each_box_with_its_own_opt(page):
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F}]}], 'cables': HOME})
    page.evaluate("""async ([p, c, cvt]) => { const j = (m, u, b) => fetch(u, {method: m, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b)}).then(r => r.json());
        await j('PUT', `/api/processors/${p}/cards/${c}`, {mode: 'backup'}); await j('POST', `/api/processors/${p}/cards/${c}/cvts`, {deviceId: cvt});
        const a = window.app; a.project = await fetch('/api/project').then(r => r.json()); await a.refreshProcessors(); await a.refreshPortAssignment(); a.resetHistory('Fiber Plan test'); }""",
                  [ids['procs'][0]['id'], ids['procs'][0]['cards'][0], CVT])
    rig.open_tab(page)
    mode(page, 'duplex')
    ports = [p for p in outs(page) if p[1]]
    far = page.evaluate("() => window.app._fpModel().boxes.map(b => [b.id, b.far])")
    assert len(ports) == 4 and far[1][1] == far[0][0], 'OPT 3 and 4 feed the backup box'
    home, other = ids['cables'][0], ids['cables'][2]
    drag(page, dot(ports[0][0]), bubble(home))
    drag(page, dot(ports[2][0]), bubble(other))
    assert both(page, ports[0]) == [[home, [1, 2]]] * 2 and both(page, ports[2]) == [[other, [1, 2]]] * 2
    assert len(links(page)) == 2


KINDS = [({'kind': 'opticalcon-duo'}, [1, 2]), ({'kind': 'opticalcon-quad'}, [1, 2]), ({'kind': 'tac', 'strands': 2}, [1, 2]),
         ({'kind': 'mtp', 'strands': 8}, [1, 2]), ({'kind': 'mtp', 'strands': 24}, [1, 2])]


@pytest.mark.parametrize('cable, taken', KINDS, ids=lambda x: f"{x['kind']}{x.get('strands', '')}" if isinstance(x, dict) else '')
def test_on_every_kind_of_fiber(page, cable, taken):
    ids, ports = gear(page, H, cables=[{**cable, 'name': 'THE FIBER'}])
    c = ids['cables'][0]
    drag(page, dot(ports[1][0]), bubble(c))
    assert both(page, ports[1]) == [[c, taken]] * 2
    drag(page, dot(ports[2][1]), bubble(c))
    room = page.evaluate("(c) => window.app.fiberStrandPositions(window.app.getFiberCable(c)).length", c) >= 4
    assert both(page, ports[2]) == ([[c, [3, 4]]] * 2 if room else [None, None])


@pytest.mark.parametrize('side', [0, 1], ids=['output', 'input'])
def test_a_cat_snake_is_refused_to_a_box_that_takes_fiber(page, side):
    ids, ports = gear(page, H, cables=[{'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 4, 'name': 'Cat6A A'}])
    hush(page)
    drag(page, dot(ports[0][side]), bubble(ids['cables'][0]))
    assert ends(page) == {} and links(page) == {} and steps(page) == 0 and 'takes fiber only on its links' in toast(page)


def test_an_output_with_no_box_yet_goes_on_alone(page):
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}], 'cables': HOME})
    mode(page, 'duplex')
    page.evaluate("() => { const a = window.app; a._fp.model.procs.forEach(p => a._fp.expanded.add(`proc:${p.key}`)); a._fpRender(); a._fpFit(); }")
    bare = [o for o, i in outs(page) if not i]
    drag(page, dot(bare[0]), bubble(ids['cables'][0]))
    assert ends(page) == {bare[0]: [ids['cables'][0], [1, 2]]} and links(page) == {} and steps(page) == 1


def test_a_link_on_copper_is_left_as_it_is(page):
    ids, ports = sx(page)
    home = ids['cables'][2]
    a, b = ports[:2]
    page.evaluate("([box]) => window.app.setFiberLink(window.app.fiberBoxById(box), 'p1', { copper: 'Cat6A' }, 'Set Cat Cable')", [a[1].split(':')[0]])
    quiet(page)
    rig.redrawn(page)
    cat = links(page)[a[1]]
    drag(page, dot(b[0]), bubble(home))
    drag(page, dot(f'cab:{home}:r:0'), truss(ids))
    drag(page, dot('barr:bar1:0'), bubble(ids['cables'][0]))
    assert links(page) == {a[1]: cat, b[1]: [ids['cables'][0], [1, 2]]} and set(ends(page)) == {b[0]}


def test_several_outputs_and_a_box_picture(page):
    ids, ports = gear(page, H, beaches=[])
    home, _, other = ids['cables']
    pick_all(page, [dot(o) for o, _ in ports[1:]])
    drag(page, dot(ports[1][0]), bubble(home))
    want = [[home, [2 * n + 1, 2 * n + 2]] for n in range(3)]
    assert [both(page, p) for p in ports[1:]] == [[w, w] for w in want] and steps(page) == 1
    # a strand's far end on the box's picture: the input its output feeds,
    # not the first bare one, so there is nothing to do or to refuse
    hush(page)
    drag(page, strand(home, 1, 'r'), f'#fp-stage .fp-box[data-fp-id="{ports[1][1].split(":")[0]}"] img')
    assert both(page, ports[1]) == [want[0]] * 2 and ports[0][1] not in links(page) and steps(page) == 1 and not toast(page).strip()
    # and an output through a fiber on to the picture of its box
    drag(page, dot(ports[3][0]), bubble(other), f'#fp-stage .fp-box[data-fp-id="{ports[3][1].split(":")[0]}"] img')
    assert both(page, ports[3]) == [[other, [1, 2]]] * 2 and steps(page) == 2


def test_a_barrel_let_go_on_the_picture_of_its_box(page):
    """OPT 2's run, on the box: its own input, not the box's first."""
    ids, ports = gear(page, H)
    home, run, _ = ids['cables']
    box = f'#fp-stage .fp-box[data-fp-id="{ports[1][1].split(":")[0]}"] img'
    plan(page, ends=[{'out': ports[1][0], 'cable': home, 'strands': [1, 2]}],
         barrels=[{'id': 'bar1', 'from': home, 'to': None, 'beachId': ids['beaches'][0], 'fromStrands': [1, 2]}])
    drag(page, dot('barr:bar1:0'), bubble(run), box)
    assert both(page, ports[1]) == [[home, [1, 2]], [run, [1, 2]]] and set(links(page)) == {ports[1][1]} and steps(page) == 1


@pytest.mark.parametrize('proc', [H, HEL], ids=['h', 'helios'])
def test_through_barrels_and_home_runs(page, proc):
    """Hop by hop, in one drag short of the box, and back from the box."""
    ids, ports = gear(page, proc)
    home, run, _ = ids['cables']
    a, b, c = ports[:3]
    drag(page, dot(a[0]), bubble(home))
    assert both(page, a) == [[home, [1, 2]]] * 2
    drag(page, dot(f'cab:{home}:r:0'), truss(ids))
    drag(page, dot('barr:bar1:0'), bubble(run))
    assert barrels(page) == [(home, run, [1, 2])] and both(page, a) == [[home, [1, 2]], [run, [1, 2]]] and steps(page) == 3
    drag(page, dot(b[0]), bubble(home), truss(ids), bubble(run))
    assert both(page, b) == [[home, [3, 4]], [run, [3, 4]]] and steps(page) == 4
    # a location with barrels on the next strands, from the box's side
    plan(page, ends=page.evaluate("() => window.app.project.fiberPlan.ends"),
         barrels=[{'id': 'bar1', 'from': home, 'to': run, 'beachId': ids['beaches'][0], 'fromStrands': [1, 2, 3, 4, 5, 6]}])
    drag(page, dot(c[1]), strand(run, 5, 'r'))
    assert both(page, c) == [[home, [5, 6]], [run, [5, 6]]] and steps(page) == 1
    undo(page)
    assert both(page, c) == [None, None] and both(page, a) == [[home, [1, 2]], [run, [1, 2]]]


def test_four_bidi_links_go_on_through_one_barrel_drag(page):
    ids, ports = gear(page, H, 'bidi')
    home, run, _ = ids['cables']
    pick_all(page, [dot(o) for o, _ in ports])
    drag(page, dot(ports[0][0]), bubble(home))
    drag(page, bubble(home), truss(ids))
    drag(page, dot('barr:bar1:0'), bubble(run))
    assert [both(page, p) for p in ports] == [[[home, [n]], [run, [n]]] for n in (1, 2, 3, 4)] and steps(page) == 3


# ── shows patched one end at a time ──────────────────────────────────────

@pytest.mark.parametrize('side', [0, 1], ids=['output', 'input'])
def test_a_half_patched_h_is_finished_from_either_end(page, side):
    ids, ports = gear(page, H)
    home = ids['cables'][0]
    a, b = ports[0], ports[2]
    plan(page, ends=[{'out': a[0], 'cable': home, 'strands': [1, 2]}, {'out': b[0], 'cable': home, 'strands': [3, 4]}])
    page.evaluate(rig.LOAD_JS, page.evaluate("() => fetch('/api/project').then(r => r.json())"))
    rig.open_tab(page)
    page.wait_for_timeout(900)
    assert links(page) == {} and steps(page) == 0, 'opening it patches nothing'
    drag(page, dot(b[side]), bubble(home))
    assert both(page, b) == [[home, [3, 4]]] * 2 and both(page, a) == [[home, [1, 2]], None] and steps(page) == 1


@pytest.mark.parametrize('proc', [H, {'name': 'MAIN', 'device': SX40}], ids=['h', 'sx40'])
@pytest.mark.parametrize('side', [0, 1], ids=['output', 'input'])
def test_two_ends_saved_on_different_fibers_meet_where_one_is_let_go(page, proc, side):
    """Let go again on the very fiber it is on: the other end comes to it,
    on its strands, and Undo puts it back."""
    ids, ports = gear(page, proc, links=[[0, 'p1', 1, [5, 6]]])
    home, run, _ = ids['cables']
    a = ports[0]
    plan(page, ends=[{'out': a[0], 'cable': home, 'strands': [3, 4]}])
    was = [[home, [3, 4]], [run, [5, 6]]]
    assert both(page, a) == was
    drag(page, dot(a[side]), bubble([home, run][side]))
    assert both(page, a) == [was[side]] * 2 and steps(page) == 1
    undo(page)
    assert both(page, a) == was


@pytest.mark.parametrize('proc', [H, {'name': 'MAIN', 'device': SX40}], ids=['h', 'sx40'])
def test_a_half_patched_output_let_go_on_a_location(page, proc):
    """The new home run takes the output off the fiber it was on, too."""
    ids, ports = gear(page, proc)
    a = ports[0]
    plan(page, ends=[{'out': a[0], 'cable': ids['cables'][0], 'strands': [1, 2]}])
    drag(page, dot(a[0]), *rig.around(page, dot(a[0]), truss(ids)))
    page.click('#fp-modal-host [data-fp-m="ok"]')
    page.wait_for_function("(n) => window.app.getFiberCables().length === n", arg=5)
    quiet(page)
    (home, run, _strands), = barrels(page)
    assert home not in ids['cables'] and both(page, a) == [[home, [1, 2]], [run, [1, 2]]] and steps(page) == 1


def test_patch_led_screen_via_a_location_takes_half_patched_outputs(page):
    ids = rig.build(page, {'beaches': ['Truss'], 'procs': [H], 'cables': HOME})
    assert page.evaluate(FEED_JS) == 1
    rig.open_tab(page)
    mode(page, 'duplex')
    a = next(p for p in outs(page) if p[1])
    plan(page, ends=[{'out': a[0], 'cable': ids['cables'][0], 'strands': [1, 2]}])
    page.click('[data-fp-tool="patch-screen"]')
    page.click(f'#fp-modal-host [data-fp-q="via"][data-v="{ids["beaches"][0]}"]')
    page.click(f'#fp-modal-host [data-fp-q="pcable"][data-v="{ids["cables"][1]}"]')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    page.wait_for_function("() => ((window.app.project.fiberPlan || {}).barrels || []).length === 1")
    quiet(page)
    (home, run, _strands), = barrels(page)
    assert run == ids['cables'][1] and both(page, a) == [[home, [1, 2]], [run, [1, 2]]] and steps(page) == 1


# ── refused, on the others ───────────────────────────────────────────────

NOT_ITS_BOX = 'To feed another box from it, move the box onto that output'


@pytest.mark.parametrize('proc, wrong', [(H, 2), (H, 1), (HEL, 2), ({**H, 'backup': 'SPARE'}, 4)],
                         ids=['another-box', 'the-same-boxs-other-opt', 'a-20g-switchs-second-link', 'the-backups-input'])
def test_an_input_it_does_not_feed_is_refused(page, proc, wrong):
    """Straight across it always was; through a fiber or on from a barrel it
    used to put one output and another's box on the same strands."""
    ids, ports = gear(page, proc)
    home, run, _ = ids['cables']
    a, z = ports[0], ports[wrong]
    for way in ([], [bubble(run)], [bubble(home), truss(ids), bubble(run)]):
        if not way and a[1].split(':')[0] == z[1].split(':')[0]:
            continue        # (that close to its own input, the line snaps to that)
        hush(page)
        drag(page, dot(a[0]), *(way or rig.around(page, dot(a[0]), dot(z[1]))[:2]), dot(z[1]))
        assert NOT_ITS_BOX in toast(page), way
        assert ends(page) == {} and links(page) == {} and barrels(page) == [] and steps(page) == 0
    drag(page, dot(a[0]), bubble(home))
    drag(page, dot(f'cab:{home}:r:0'), truss(ids))
    was = (ends(page), links(page), barrels(page), steps(page))
    for way in ([], [bubble(run)]):
        hush(page)
        drag(page, dot('barr:bar1:0'), *way, dot(z[1]))
        assert NOT_ITS_BOX in toast(page), way
        assert not page.locator('#fp-modal-host .fp-modal').count() and (ends(page), links(page), barrels(page), steps(page)) == was


def test_a_strand_another_box_holds_is_never_taken(page):
    """BiDi, one strand: the box alone on it, its output not saved."""
    ids, ports = gear(page, H, 'bidi', bidi=[0, 1], links=[[1, 'p1', 0, [1]]])
    home = ids['cables'][0]
    hush(page)
    drag(page, dot(ports[0][0]), strand(home, 1))
    assert both(page, ports[0]) == [None, None] and steps(page) == 0 and 'in use already' in toast(page)
    assert links(page) == {ports[2][1]: [home, [1]]}


def test_a_fiber_of_the_other_mode_refuses_both_ends(page):
    ids, ports = gear(page, {**H, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}, {'device': 'novastar-cvt4k-m'}]}]})
    home = ids['cables'][0]
    drag(page, dot(ports[0][0]), bubble(home))
    hush(page)
    for end in ports[2]:
        drag(page, dot(end), bubble(home))
        assert both(page, ports[2]) == [None, None] and steps(page) == 1 and 'multimode' in toast(page)


@pytest.mark.parametrize('side', ['output', 'input', 'through', 'barrel'])
def test_a_locked_screen_refuses_both_ends_on_an_h(page, side):
    ids = rig.build(page, {'beaches': ['Truss'], 'procs': [H], 'cables': HOME})
    assert page.evaluate(FEED_JS) == 1
    if side == 'barrel':
        plan(page, ends=[{'out': outs(page)[0][0], 'cable': ids['cables'][0], 'strands': [1, 2]}],
             barrels=[{'id': 'bar1', 'from': ids['cables'][0], 'to': None, 'beachId': ids['beaches'][0], 'fromStrands': [1, 2]}])
    page.evaluate("""async () => { const l = window.app.project.layers.find(x => x.name.startsWith('FEED'));
        await fetch(`/api/layer/${l.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})}); l.locked = true;
        window.app.resetHistory('Fiber Plan test'); }""")
    rig.open_tab(page)
    o, i = outs(page)[0]
    home, run, _ = ids['cables']
    was = (ends(page), links(page), barrels(page))
    hush(page)
    drag(page, *([dot('barr:bar1:0'), bubble(run)] if side == 'barrel' else [dot(o), bubble(home)] if side == 'output' else [dot(i), bubble(home)] if side == 'input' else [dot(o), bubble(home), truss(ids), bubble(run)]))
    assert (ends(page), links(page), barrels(page)) == was and links(page) == {} and steps(page) == 0
    assert 'is locked. Unlock it to change it.' in toast(page)


# ── with Auto patch on ───────────────────────────────────────────────────

def test_auto_patch_leaves_what_was_dragged(page):
    ids, ports = gear(page, H)
    home, _, other = ids['cables']
    drag(page, dot(ports[2][0]), bubble(other))
    page.click('#fp-auto-on')
    page.wait_for_function("() => !window.app._fpUnpatched().length")
    quiet(page)
    assert both(page, ports[2]) == [[other, [1, 2]]] * 2 and len(links(page)) == 4
    # on or off, a drag does the same
    drag(page, dot(ports[0][1]), bubble(home))
    assert both(page, ports[0]) == [[home, [1, 2]]] * 2 and both(page, ports[2]) == [[other, [1, 2]]] * 2
    page.click('#fp-auto-on')
    page.wait_for_function("() => !window.app.fiberPlanSettings().autoPatch.on")
    quiet(page)

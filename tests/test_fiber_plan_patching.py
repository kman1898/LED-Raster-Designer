"""How many strands a patch on the Fiber Plan tab takes, and which.

The owner, 2026-12-21, on an H series with two fiber cards: "I am set to
BiDi and when I drag to the MTP it is dragging two ports."

What this file pins, every gesture with a real pointer (fiber_plan_rig):

* An output let go on a fiber's box takes one strand for a BiDi link and a
  pair for a Duplex one, its strands drawn or folded away. The same on a
  strand's dot, for several outputs at once, for a box input, in the Add
  fiber window, in Patch LED screen and in Auto patch.
* The toolbar's setting (As set | Duplex | BiDi) sets the link being
  patched, in the same undo step; gear with no BiDi stays Duplex and says
  so; an output nothing hangs on yet follows it where its maker runs BiDi.
* The wire that follows the mouse is one line for BiDi, two for Duplex.
* Letting go again on the fiber it is on keeps the output's strands,
  another fiber lets go of the first.
* A BiDi output is on one strand, always (owner: "How can it be on 7
  through 8? It's a bidi."): one saved on two is repaired as the show
  opens, and a link switched to BiDi leaves both its ends on one.
* An output goes back on the strand its own box input is on.
* A fiber with one strand left takes a BiDi link and refuses a Duplex one.
* Auto patch puts a box input on the fiber its output is on already, on
  those strands; else on its box's fiber, its card's, its processor's; and
  never two links on one strand.
* An unpatched fiber stays on the tab (owner: "they need to both stay").
* A box that feeds a locked screen is refused.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_patching.py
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
from fiber_plan_rig import (CVT, H4F, H5, HELIOS, SX40, around, at, bidi, bubble, dot, drag, ends, hush, links, mode,  # noqa: E402
                            outs, plan, quiet, redo, steps, strand, toast, undo)
from test_hidden_screen_binder import FEED_JS  # noqa: E402

LIVE = private_fixture('live-show-h.json', 'LRD_LIVE_SHOW_H_JSON')
PAIRS = private_fixture('live-show-i.json', 'LRD_LIVE_SHOW_I_JSON')


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


# An H5 with two four-fiber cards of two boxes each: the first card's four
# links on MTP A, one strand each, the second card bare, and a spare MTP B.
TWO_CARDS = {
    'procs': [{'name': 'MAIN', 'device': H5, 'cards': [
        {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]},
        {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}]}],
    'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A', 'ft': 300, 'polarity': 'A'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP B', 'polarity': 'B'}],
    'bidi': [0, 1],
    'links': [[0, 'p1', 0, [1]], [0, 'p2', 0, [2]], [1, 'p1', 0, [3]], [1, 'p2', 0, [4]]],
}


def two_cards(page, **over):
    ids = rig.build(page, {**TWO_CARDS, **over})
    ports = outs(page)
    assert len(ports) == 8, ports
    return ids, ports[4:]


def bubbles(page):
    return page.evaluate("() => window.app._fp.layout.cables.map(c => c.cable.name)")


# ── the reported gesture ─────────────────────────────────────────────────

@pytest.mark.parametrize('word, taken, both', [
    ('bidi', [[1], [2], [3], [4]], True),
    ('duplex', [[1, 2], [3, 4], [5, 6], [7, 8]], False),
    ('auto', [[1, 2], [3, 4], [5, 6], [7, 8]], False),
])
def test_four_outputs_let_go_on_a_new_fiber(page, word, taken, both):
    ids, back = two_cards(page)
    mode(page, word)
    before = steps(page)
    for n, (out, box_in) in enumerate(back):
        drag(page, dot(out), bubble(ids['cables'][1]))
        assert ends(page)[out] == links(page)[box_in] == [ids['cables'][1], taken[n]], (word, n)
        assert bidi(page, box_in) is both
        assert steps(page) == before + n + 1, 'the switch and the patch are one step'
    # the drawing: one wire an output and a box input for BiDi, two for Duplex
    # (past the MTP's breakouts: the wires into the fiber and out of it)
    wires = page.evaluate("""([c, ins]) => { const a = window.app, L = a._fp.layout, k = L.cables.find(x => x.cable.id === c);
        const slot = (x, y, at) => Math.abs(x - at) < 0.01 && k.shown.find(s => Math.abs(a._fpSlotY(k, s) - y) < 0.01);
        return ins.map(i => { const d = [...document.querySelectorAll(`#fp-stage path.fp-wire[data-fp-link="${i}"]`)].map(p => p.getAttribute('d').match(/-?[0-9.]+/g).map(Number));
            return [d.map(n => slot(n[n.length - 2], n[n.length - 1], k.x)).filter(Boolean), d.map(n => slot(n[0], n[1], k.x + k.w)).filter(Boolean)]; }); }""",
                          [ids['cables'][1], [i for _, i in back]])
    assert wires == [[t, t] for t in taken]
    for n in range(4):
        undo(page)
        assert len(ends(page)) == 3 - n
    assert not any(bidi(page, i) for _, i in back)
    for _ in range(4):
        redo(page)
    assert [ends(page)[o][1] for o, _ in back] == taken and all(bidi(page, i) is both for _, i in back)
    assert page.errors == []


def test_as_set_follows_each_link_and_a_dot_or_the_box_reads_the_same(page):
    ids, back = two_cards(page, bidi=[0, 1, 2])
    b = ids['cables'][1]
    # the third box runs BiDi, the fourth Duplex; the strands folded and not
    drag(page, dot(back[0][0]), bubble(b))
    drag(page, dot(back[1][0]), bubble(b))
    drag(page, dot(back[2][0]), bubble(b))
    assert [ends(page)[o][1] for o, _ in back[:3]] == [[1], [2], [3, 4]]
    page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", b)
    drag(page, dot(back[3][0]), strand(b, 9))
    assert ends(page)[back[3][0]] == [b, [9, 10]]
    mode(page, 'bidi')
    drag(page, dot(back[3][0]), strand(b, 12))
    assert ends(page)[back[3][0]] == [b, [12]] and bidi(page, back[3][1])
    # only that link's switch: its box's other link is as it was
    assert not bidi(page, back[2][1]) and ends(page)[back[2][0]] == [b, [3, 4]]
    # the last strand of the fiber, for a pair: the one before it
    mode(page, 'duplex')
    drag(page, dot(back[3][0]), strand(b, 24))
    assert ends(page)[back[3][0]] == [b, [23, 24]] and not bidi(page, back[3][1])


def test_the_wire_that_follows_the_mouse(page):
    ids, back = two_cards(page)
    drawn = "() => ['fp-drag-line', 'fp-drag-line-2'].map(id => (document.getElementById(id).getAttribute('d') || '').length > 0)"
    for word, want in (('bidi', [True, False]), ('duplex', [True, True]), ('auto', [True, True])):
        mode(page, word)
        x, y = at(page, bubble(ids['cables'][1]))
        seen = drag(page, dot(back[0][0]), (x - 40, y + 260), hold=lambda: page.evaluate(drawn))
        assert seen == want, word
        # from the fiber's strand it is as many over the port
        page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", ids['cables'][1])
        seen = drag(page, strand(ids['cables'][1], 5), dot(back[0][0]), hold=lambda: page.evaluate(drawn))
        assert seen == want, word
        assert ends(page)[back[0][0]][1] == ([5] if word == 'bidi' else [5, 6])
        undo(page)


# ── letting go again, elsewhere, and after an unpatch ────────────────────

def test_let_go_again_keeps_its_strands_and_frees_the_extra_one(page):
    ids, back = two_cards(page)
    a, b = ids['cables']
    out, box_in = back[0]
    drag(page, dot(back[1][0]), bubble(b))
    drag(page, dot(out), bubble(b))
    assert ends(page)[out] == [b, [3, 4]]
    at_ = steps(page)
    drag(page, dot(out), bubble(b))
    assert ends(page)[out] == [b, [3, 4]] and steps(page) == at_, 'the same drop again changes nothing'
    # its link switched to BiDi anywhere in the app: the output is on one
    page.evaluate("(id) => { const a = window.app, [bx, k] = id.split(':'); return a.setBoxFiber(a.fiberBoxById(bx), { linkBidi: { [k]: true } }, 'Set BiDi'); }", box_in)
    quiet(page)
    rig.redrawn(page)
    assert bidi(page, box_in) and ends(page)[out] == [b, [3]]
    # another fiber: the first lets go
    drag(page, dot(out), bubble(a))
    assert ends(page)[out] == [a, [5]]
    undo(page)
    assert ends(page)[out] == [b, [3]]


def test_an_output_goes_back_on_the_strand_its_box_input_is_on(page):
    """His log: all four outputs unpatched with the box inputs still on the
    fiber, the first drop then took strand 2, its own input being on 1."""
    ids, back = two_cards(page)
    b = ids['cables'][1]
    mode(page, 'bidi')
    for out, box_in in back:
        drag(page, dot(out), bubble(b))
        drag(page, dot(box_in), bubble(b))
    assert [links(page)[i] for _, i in back] == [[b, [n]] for n in (1, 2, 3, 4)]
    page.evaluate("(outs) => outs.reduce((p, o) => p.then(() => window.app._fpClearEnd(o)), Promise.resolve())", [o for o, _ in back])
    quiet(page)
    assert not ends(page)
    for n, (out, _i) in enumerate(back):
        drag(page, dot(out), bubble(b))
        assert ends(page)[out] == [b, [n + 1]]


def test_a_box_input_let_go_on_a_fiber(page):
    ids, back = two_cards(page)
    b = ids['cables'][1]
    mode(page, 'bidi')
    before = steps(page)
    drag(page, dot(back[2][0]), bubble(b))
    drag(page, dot(back[2][1]), bubble(b))
    assert links(page)[back[2][1]] == [b, [1]], 'on its own output\'s strand'
    drag(page, dot(back[0][1]), bubble(b))
    assert links(page)[back[0][1]] == [b, [2]] and bidi(page, back[0][1])
    page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", b)
    drag(page, dot(back[1][1]), strand(b, 7, 'r'))
    assert links(page)[back[1][1]] == [b, [7]]
    mode(page, 'duplex')
    drag(page, dot(back[3][1]), strand(b, 9, 'r'))
    assert links(page)[back[3][1]] == [b, [9, 10]]
    # a strand something is on is refused, and nothing changes
    hush(page)
    drag(page, dot(back[3][1]), strand(b, 7, 'r'))
    assert 'has an output on it already' in toast(page) and links(page)[back[3][1]] == ends(page)[back[3][0]] == [b, [9, 10]]
    # (the third box's input was on its output's strand with the output's drag)
    assert steps(page) == before + 4


def test_a_nearly_full_fiber_takes_a_bidi_link_and_refuses_a_pair(page):
    ids, back = two_cards(page, cables=[{'kind': 'tac', 'strands': 5, 'name': 'FIVE'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP B'}])
    five = ids['cables'][0]
    before = steps(page)
    mode(page, 'duplex')
    hush(page)
    drag(page, dot(back[0][0]), bubble(five))
    assert 'FIVE has 1 free strand and this link needs 2.' in toast(page)
    assert not ends(page) and steps(page) == before
    drag(page, dot(back[0][1]), bubble(five))
    assert back[0][1] not in links(page) and steps(page) == before
    mode(page, 'bidi')
    drag(page, dot(back[0][0]), bubble(five))
    assert ends(page)[back[0][0]] == [five, [5]]
    hush(page)
    drag(page, dot(back[1][0]), bubble(five))
    assert 'FIVE is full' in toast(page) and len(ends(page)) == 1


# ── several at once, through a fiber, through a location ─────────────────

def _pick(page, *sels):
    page.keyboard.down('Shift')
    for s in sels:
        page.mouse.click(*at(page, s))
    page.keyboard.up('Shift')


def test_several_outputs_and_several_strands(page):
    ids, back = two_cards(page)
    b = ids['cables'][1]
    for word, taken in (('bidi', [[1], [2], [3], [4]]), ('duplex', [[1, 2], [3, 4], [5, 6], [7, 8]])):
        mode(page, word)
        before = steps(page)
        _pick(page, *[dot(o) for o, _ in back])
        drag(page, dot(back[0][0]), bubble(b))
        assert [ends(page)[o] for o, _ in back] == [[b, t] for t in taken], word
        assert steps(page) == before + 1
        undo(page)
        # the strands of the fiber onto the box, its inputs in order
        page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", b)
        n = len(taken[0]) * 2
        _pick(page, *[strand(b, s, 'r') for s in range(1, n + 1)])
        drag(page, strand(b, 1, 'r'), dot(back[0][1]))
        assert [links(page)[i] for _, i in back[:2]] == [[b, t] for t in taken[:2]], word
        assert steps(page) == before + 1
        undo(page)


def test_a_drag_through_a_fiber_and_through_a_location(page):
    ids, back = two_cards(page, beaches=['Truss'], cables=[{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'},
                                                          {'kind': 'mtp', 'strands': 24, 'name': 'MTP B'}, {'kind': 'tac', 'strands': 4, 'name': 'RUN'}])
    b, run = ids['cables'][1], ids['cables'][2]
    truss = f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'
    for word, taken in (('bidi', [1]), ('duplex', [1, 2])):
        mode(page, word)
        before = steps(page)
        out, box_in = back[0]
        drag(page, dot(out), bubble(b), dot(box_in))
        assert ends(page)[out] == [b, taken] and links(page)[box_in] == [b, taken], word
        assert steps(page) == before + 1
        # again: the strands it is on
        drag(page, dot(out), bubble(b), dot(box_in))
        assert ends(page)[out] == [b, taken] and steps(page) == before + 1
        undo(page)
        drag(page, dot(out), bubble(b), truss, dot(box_in))
        bar = page.evaluate("() => window.app.project.fiberPlan.barrels")
        assert [(x['from'], x['to'], x['fromStrands']) for x in bar] == [(b, run, taken)], (word, bar)
        assert ends(page)[out] == [b, taken] and links(page)[box_in] == [run, taken]
        assert steps(page) == before + 1
        undo(page)
        assert not ends(page) and back[0][1] not in links(page)


# ── gear with no BiDi, and no box yet ────────────────────────────────────

def test_gear_with_no_bidi_stays_a_pair_and_says_so(page):
    ids = rig.build(page, {'procs': [{'name': 'SX', 'device': SX40}], 'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}]})
    out, box_in = outs(page)[0]
    tac = ids['cables'][0]
    mode(page, 'bidi')
    hush(page)
    drag(page, dot(out), bubble(tac))
    assert ends(page)[out] == [tac, [1, 2]]
    assert 'has no BiDi, so this link takes a pair of strands.' in toast(page)
    drag(page, dot(box_in), bubble(tac))
    assert links(page)[box_in] == [tac, [1, 2]] and not bidi(page, box_in)


def test_an_output_with_no_box_yet_follows_its_maker(page):
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F}]}, {'name': 'HEL', 'device': HELIOS}],
                           'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}]})
    mtp = ids['cables'][0]
    page.evaluate("() => { const a = window.app; a._fp.model.procs.forEach(p => a._fp.expanded.add(`proc:${p.key}`)); a._fpRender(); a._fpFit(); }")
    ports = [o for o, box in outs(page) if box is None]
    nova = [o for o in ports if o.startswith(ids['procs'][0]['id'])]
    helios = [o for o in ports if o.startswith(ids['procs'][1]['id'])]
    mode(page, 'bidi')
    drag(page, dot(nova[0]), bubble(mtp))
    drag(page, dot(helios[0]), bubble(mtp))
    assert ends(page) == {nova[0]: [mtp, [1]], helios[0]: [mtp, [3, 4]]}
    mode(page, 'auto')
    drag(page, dot(nova[1]), bubble(mtp))
    assert ends(page)[nova[1]] == [mtp, [5, 6]]


# ── the windows and Auto patch ───────────────────────────────────────────

def test_the_add_fiber_window(page):
    ids, back = two_cards(page)
    b = ids['cables'][1]
    mode(page, 'bidi')
    out, box_in = back[0]
    before = steps(page)
    drag(page, dot(out), *around(page, dot(out), dot(box_in)))
    page.click(f'#fp-modal-host [data-fp-q="cable"][data-v="{b}"]')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)
    assert links(page)[box_in] == [b, [1]] and bidi(page, box_in) and steps(page) == before + 1
    # a new one
    drag(page, dot(back[1][0]), *around(page, dot(back[1][0]), dot(back[1][1])))
    page.click('#fp-modal-host [data-fp-q="cable"][data-v="new"]')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)
    made = page.evaluate("() => window.app.getFiberCables().slice(-1)[0].id")
    assert links(page)[back[1][1]] == [made, [1]] and steps(page) == before + 2
    assert page.evaluate("() => window.app.getFiberCables().length") == 3
    undo(page)
    assert page.evaluate("() => window.app.getFiberCables().length") == 2 and not bidi(page, back[1][1])


def test_auto_patch_goes_where_the_outputs_are(page):
    """His log, 20:03:11 to 20:03:18: all four outputs on the new MTP, and
    Auto patch put the four box inputs on the other card's. (A drag takes
    the box input along now: the outputs alone are as such a show was saved.)"""
    ids, back = two_cards(page, bidi=[0, 1, 2, 3])
    a, b = ids['cables']
    mode(page, 'bidi')
    plan(page, ends=[{'out': o, 'cable': b, 'strands': [n + 1]} for n, (o, _) in enumerate(back)])
    before = steps(page)
    page.click('#fp-auto-on')
    page.wait_for_function("() => window.app.fiberPlanSettings().autoPatch.on")
    page.wait_for_function("(n) => window.app.historyIndex === n", arg=before + 1)
    quiet(page)
    assert [links(page)[i] for _, i in back] == [[b, [n]] for n in (1, 2, 3, 4)]
    assert [links(page)[f"{ids['boxes'][n]['id']}:p{k}"] for n in (0, 1) for k in (1, 2)] == [[a, [n]] for n in (1, 2, 3, 4)]
    undo(page)
    assert not [i for _, i in back if i in links(page)]
    page.evaluate("() => window.app._fpSaveSettings({ autoPatch: { on: false } })")


@pytest.mark.parametrize('ends_on, want', [
    # one output on MTP B: its box's other input and the card's other box follow
    ([1], {0: 1, 1: 1, 2: 1, 3: 1}),
    # none: today's rule, the processor's first fiber with room
    ([], {0: 0, 1: 0, 2: 0, 3: 0}),
])
def test_auto_patch_keeps_a_card_on_its_own_fiber(page, ends_on, want):
    ids, back = two_cards(page)
    mode(page, 'bidi')
    for n in ends_on:
        drag(page, dot(back[n][0]), bubble(ids['cables'][1]))
    before = steps(page)
    page.evaluate("() => { window.app._fpAutoPatchAll(true); }")
    page.wait_for_function("(n) => window.app.historyIndex === n", arg=before + 1)
    quiet(page)
    got = links(page)
    assert {n: ids['cables'].index(got[i][0]) for n, (_, i) in enumerate(back)} == want
    held = [(c, s) for c, ss in got.values() for s in ss]
    assert len(held) == len(set(held)), got
    for n in ends_on:
        assert got[back[n][1]] == ends(page)[back[n][0]]


def test_patch_led_screen_takes_what_the_setting_says(page):
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}],
                           'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}]})
    assert page.evaluate(FEED_JS) == 1
    rig.open_tab(page)
    ports = outs(page)
    mode(page, 'bidi')
    page.click('[data-fp-tool="patch-screen"]')
    page.click(f'#fp-modal-host [data-fp-q="pcable"][data-v="{ids["cables"][0]}"]')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)
    assert [links(page)[i] for _, i in ports if i] == [[ids['cables'][0], [n + 1]] for n in range(len([i for _, i in ports if i]))]


def test_a_locked_screen_refuses_a_drop(page):
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}],
                           'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}]})
    assert page.evaluate(FEED_JS) == 1
    page.evaluate("""async () => { const l = window.app.project.layers.find(x => x.name.startsWith('FEED'));
        await fetch(`/api/layer/${l.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})}); l.locked = true;
        window.app.resetHistory('Fiber Plan test'); }""")
    rig.open_tab(page)
    mode(page, 'bidi')
    out, box_in = outs(page)[0]
    before = steps(page)
    for start in (out, box_in):
        hush(page)
        drag(page, dot(start), bubble(ids['cables'][0]))
        assert 'is locked. Unlock it to change it.' in toast(page)
    assert not ends(page) and not links(page) and not bidi(page, box_in) and steps(page) == before


# ── an output on one fiber, its box input on another ─────────────────────

# the fiber each wire that leaves an output's dot runs to, and the strand,
# as drawn; and the box input the wires that end at its dot come from
WIRES_JS = """([out, inp]) => {
    const a = window.app, L = a._fp.layout, o = L.dots.get(out), z = L.dots.get(inp);
    const nums = (p) => p.getAttribute('d').match(/-?[0-9.]+(?:e-?[0-9]+)?/g).map(Number);
    const paths = [...document.querySelectorAll('#fp-stage .fp-svg-wires path.fp-wire')].filter(p => !p.classList.contains('fp-need') && !p.classList.contains('fp-tracer')).map(nums);
    const near = (x, y) => { for (const c of L.cables) for (const s of c.shown) if (Math.abs(a._fpSlotY(c, s) - y) < 0.01 && (Math.abs(c.x - x) < 0.01 || Math.abs(c.x + c.w - x) < 0.01)) return [c.cable.id, s]; return null; };
    const from = paths.filter(n => Math.abs(n[0] - o.x) < 0.01 && Math.abs(n[1] - o.y) < 8).map(n => near(n[n.length - 2], n[n.length - 1]));
    const to = paths.filter(n => near(n[0], n[1]) && n[0] < z.x && Math.abs(n[n.length - 1] - z.y) < 8).map(n => near(n[0], n[1]));
    return [from, to];
}"""


def test_a_drop_on_another_fiber_shows_at_once(page):
    """Auto patch off: the output moves with its box input, and the plan
    draws both there; a show saved with the two on different fibers is drawn
    as it is saved."""
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, {'kind': 'tac', 'strands': 12, 'name': 'TAC B'}],
                           'links': [[0, 'p1', 0, [1, 2]], [0, 'p2', 0, [3, 4]]]})
    a, b = ids['cables']
    mode(page, 'auto')
    out, box_in = outs(page)[0]
    wires = lambda: page.evaluate(WIRES_JS, [out, box_in])  # noqa: E731
    whole = [[[a, 1], [a, 2]], [[a, 1], [a, 2]]]
    assert wires() == whole
    drag(page, dot(out), bubble(a))
    assert ends(page)[out] == [a, [1, 2]] and wires() == whole, 'on the strands of its link: one run, as before'
    n0 = steps(page)
    drag(page, dot(out), bubble(b))
    assert ends(page)[out] == links(page)[box_in] == [b, [1, 2]]
    assert wires() == [[[b, 1], [b, 2]], [[b, 1], [b, 2]]]
    assert steps(page) == n0 + 1
    # the other link of the box is as it was
    assert page.evaluate(WIRES_JS, outs(page)[1]) == [[[a, 3], [a, 4]], [[a, 3], [a, 4]]]
    undo(page)
    assert wires() == whole
    # onto other strands of the same fiber
    page.click(f'[data-fp-more="cab:{a}"]')
    drag(page, dot(out), strand(a, 7))
    assert ends(page)[out] == [a, [7, 8]] and wires() == [[[a, 7], [a, 8]], [[a, 7], [a, 8]]]
    undo(page)
    page.click(f'[data-fp-more="cab:{a}"]')
    # saved on two fibers: each end where it is, until one is let go again
    plan(page, ends=[{'out': out, 'cable': b, 'strands': [1, 2]}])
    assert links(page)[box_in] == [a, [1, 2]] and wires() == [[[b, 1], [b, 2]], [[a, 1], [a, 2]]]
    drag(page, dot(box_in), bubble(b))
    assert ends(page)[out] == [b, [1, 2]] and links(page)[box_in] == [b, [1, 2]]
    assert wires() == [[[b, 1], [b, 2]], [[b, 1], [b, 2]]]
    assert page.errors == []


def test_an_output_on_the_home_run_of_its_box_is_one_run(page):
    """Its box input past a barrel: the output is on the run's first fiber,
    which is where it is drawn."""
    ids = rig.build(page, {'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'HOME'}, {'kind': 'tac', 'strands': 12, 'name': 'NEXT'}, {'kind': 'tac', 'strands': 12, 'name': 'OTHER'}],
                           'links': [[0, 'p1', 1, [1, 2]]]}, tab=False)
    home, next_, other = ids['cables']
    out, box_in = outs(page)[0]
    page.evaluate("""async ([home, next, beach, out]) => { const a = window.app;
        await a._fpSaveBarrels([{ id: 'bar-1', from: home, to: next, beachId: beach, fromStrands: [5, 6] }], 'Add Barrel');
        await a._fpSaveEnds([{ out, cable: home, strands: [5, 6] }], 'Patch Output to Fiber'); }""", [home, next_, ids['beaches'][0], out])
    rig.open_tab(page)
    mode(page, 'auto')
    assert page.evaluate(WIRES_JS, [out, box_in]) == [[[home, 5], [home, 6]], [[next_, 1], [next_, 2]]]
    drag(page, dot(out), bubble(other))
    assert page.evaluate(WIRES_JS, [out, box_in]) == [[[other, 1], [other, 2]], [[other, 1], [other, 2]]]
    undo(page)
    # saved there with its box still past the barrel: drawn so
    plan(page, ends=[{'out': out, 'cable': other, 'strands': [1, 2]}])
    assert page.evaluate(WIRES_JS, [out, box_in]) == [[[other, 1], [other, 2]], [[next_, 1], [next_, 2]]]
    assert page.errors == []


# ── an emptied fiber stays ───────────────────────────────────────────────

def _unpatch(page, cable, act='fiber'):
    page.mouse.click(*at(page, bubble(cable)), button='right')
    page.click(f'#fp-ctx [data-m="{act}"]')
    quiet(page)


def _cables(page):
    return page.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => (p.fiberCables || [])"
                         ".map(c => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== null))))")


def _pull(page):
    return page.evaluate("() => window.app.fiberPickRows().cables.map(r => r.name || r.label || JSON.stringify(r))")


@pytest.mark.parametrize('order', [(1, 0), (0, 1)], ids=['B-then-A', 'A-then-B'])
def test_an_unpatched_fiber_stays_on_the_tab(page, order):
    """The owner, 2026-12-21: "I just unpatched Fiber B and A disappeared and
    B stayed. they need to both stay." A held links only, B links and ends."""
    ids, back = two_cards(page)
    b = ids['cables'][1]
    mode(page, 'bidi')
    for out, box_in in back:
        drag(page, dot(out), bubble(b))
        drag(page, dot(box_in), bubble(b))
    was = _cables(page)
    before = steps(page)
    for n in order:
        _unpatch(page, ids['cables'][n])
    assert _cables(page) == was, 'both fibers, with their names, lengths and types'
    assert not links(page) and not ends(page) and steps(page) == before + 2
    assert sorted(bubbles(page)) == ['MTP A', 'MTP B']
    undo(page)
    undo(page)
    assert len(links(page)) == 8 and _cables(page) == was
    redo(page)
    redo(page)
    assert _cables(page) == was and not links(page)
    # not swept up later: an unrelated edit, save and reopen
    page.evaluate("(p) => window.app._processorRequest(`/api/processors/${p}`, 'PUT', { name: 'OTHER' }, 'Rename Processor')", ids['procs'][0]['id'])
    quiet(page)
    assert _cables(page) == was
    saved = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    page.evaluate(rig.LOAD_JS, saved)
    rig.open_tab(page)
    assert _cables(page) == was
    # and patched again
    drag(page, dot(back[0][0]), bubble(ids['cables'][0]))
    assert ends(page)[back[0][0]] == [ids['cables'][0], [1]]


@pytest.mark.parametrize('what', ['jump', 'strand', 'move', 'after-barrel'])
def test_every_way_of_emptying_a_fiber_leaves_it(page, what):
    spec = {'procs': [{'name': 'SX', 'device': SX40}], 'beaches': ['Truss'],
            'cables': [{'kind': 'tac', 'strands': 12, 'name': 'HOME', 'ft': 100}, {'kind': 'tac', 'strands': 4, 'name': 'RUN'}, {'kind': 'opticalcon-duo', 'name': 'DUO 1'}],
            'links': [[0, 'p1', 2 if what == 'move' else 1, [1, 2]]]}
    ids = rig.build(page, spec)
    home, run, duo = ids['cables']
    out, box_in = outs(page)[0]
    if what == 'after-barrel':
        page.evaluate("""([h, r, b, o]) => fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({barrels: [{id: 'bar1', from: h, to: r, beachId: b, fromStrands: [1, 2]}], ends: [{out: o, cable: h, strands: [1, 2]}]})})
            .then(x => x.json()).then(d => { window.app.project.fiberPlan = d.fiberPlan; window.app.resetHistory('Fiber Plan test'); })""",
                      [home, run, ids['beaches'][0], out])
        rig.redrawn(page)
        _unpatch(page, run, 'run')
    elif what == 'jump':
        page.mouse.click(*at(page, dot(box_in)), button='right')
        page.click('#fp-ctx [data-m="jump"]')
    elif what == 'strand':
        page.mouse.click(*at(page, strand(run, 1)), button='right')
        page.click('#fp-ctx [data-m="strand"]')
    else:
        drag(page, dot(box_in), bubble(home))
        assert links(page)[box_in] == [home, [1, 2]]
    quiet(page)
    if what != 'move':
        assert not links(page)
    assert [c['name'] for c in _cables(page)] == ['HOME', 'RUN', 'DUO 1']
    assert sorted(bubbles(page)) == ['DUO 1', 'HOME', 'RUN']


def test_the_data_tab_still_lets_a_fiber_go_with_its_last_link(page):
    ids = rig.build(page, {'procs': [{'name': 'SX', 'device': SX40}], 'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}],
                           'links': [[0, 'p1', 0, [1, 2]]]})
    page.evaluate("(b) => window.app.setFiberLink(window.app.fiberBoxById(b), 'p1', { cable: null }, 'Clear Fiber Link')", ids['boxes'][0]['id'])
    quiet(page)
    assert _cables(page) == []


# ── a BiDi output saved on two strands ───────────────────────────────────

def _saved_pairs(page, spec=None):
    """Four outputs saved as 1.8.0-beta.1 wrote them, their box inputs on
    2, 3, 5 and 6, opened: the show, the ids and the ports."""
    ids, back = two_cards(page, bidi=[0, 1, 2, 3], links=[[2, 'p1', 1, [2]], [2, 'p2', 1, [3]], [3, 'p1', 1, [5]], [3, 'p2', 1, [6]]])
    b = ids['cables'][1]
    saved = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    saved.setdefault('fiberPlan', {})['ends'] = [{'out': o, 'cable': b, 'strands': s} for (o, _), s in zip(back, spec or [[2], [3, 4], [5, 6], [7, 8]])]
    return saved, b, back


def _open(page, project):
    page.evaluate(rig.LOAD_JS, project)
    rig.open_tab(page)


def test_a_bidi_output_saved_on_two_strands_is_repaired_as_the_show_opens(page):
    saved, b, back = _saved_pairs(page)
    _open(page, saved)
    want = {o: [b, [n]] for (o, _), n in zip(back, (2, 3, 5, 6))}
    assert ends(page) == want and {o: links(page)[i] for o, i in back} == want
    now = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    assert {e['out']: [e['cable'], e['strands']] for e in now['fiberPlan']['ends']} == want
    assert steps(page) == 0 and not page.evaluate("() => window.app.projectHasUnsavedChanges()")
    # opened again: nothing more to do
    _open(page, now)
    assert ends(page) == want


@pytest.mark.parametrize('spec, want', [
    # each its own box input's strand, on the second of its pair or past it
    ([[1, 2], [4, 5], [6, 7], [8, 9]], [2, 3, 5, 6]),
    # another output is on the second one's: the first of its own pair
    ([[3], [7, 8], [5, 6], [9, 10]], [3, 7, 5, 6]),
], ids=['its-inputs', 'needed-elsewhere'])
def test_which_strand_a_bidi_output_keeps(page, spec, want):
    saved, _b, back = _saved_pairs(page, spec)
    _open(page, saved)
    assert [ends(page)[o][1] for o, _ in back] == [[n] for n in want]


def test_a_duplex_output_and_one_with_no_box_stay_as_saved(page):
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}],
                           'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}]})
    ports = outs(page)
    saved = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    kept = [{'out': ports[0][0], 'cable': ids['cables'][0], 'strands': [1, 2]}, {'out': ports[2][0], 'cable': ids['cables'][0], 'strands': [3, 4]}]
    assert ports[0][1] and not ports[2][1]
    saved.setdefault('fiberPlan', {})['ends'] = kept
    _open(page, saved)
    assert page.evaluate("() => window.app.project.fiberPlan.ends") == kept


@pytest.mark.skipif(bool(private_fixture_missing(PAIRS)), reason=str(private_fixture_missing(PAIRS)))
def test_the_owners_saved_pairs(page):
    rig.load(page, PAIRS)
    back = outs(page)[4:]
    assert [ends(page)[o][1] for o, _ in back] == [[2], [3], [5], [6]]
    assert [links(page)[i] for _, i in back] == [ends(page)[o] for o, _ in back]
    assert steps(page) == 0 and not page.evaluate("() => window.app.projectHasUnsavedChanges()")


# ── the owner's show ─────────────────────────────────────────────────────

@pytest.mark.skipif(bool(private_fixture_missing(LIVE)), reason=str(private_fixture_missing(LIVE)))
def test_the_owners_show(page):
    rig.load(page, LIVE)
    one = page.evaluate("() => window.app.getFiberCables()[0].id")
    before_snakes = page.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.snakes)")
    page.evaluate("() => window.app.createFiberCable({ kind: 'mtp', strands: 24 })")
    page.wait_for_function("() => window.app.getFiberCables().length === 2")
    quiet(page)
    rig.redrawn(page)
    page.evaluate("() => window.app._fpFit()")
    two = page.evaluate("() => window.app.getFiberCables()[1].id")
    back = outs(page)[4:]
    mode(page, 'bidi')
    for n, (out, _) in enumerate(back):
        drag(page, dot(out), bubble(two))
        assert ends(page)[out] == [two, [n + 1]]
    for n, (_, box_in) in enumerate(back):
        drag(page, dot(box_in), bubble(two))
        assert links(page)[box_in] == [two, [n + 1]]
    _unpatch(page, two)
    _unpatch(page, one)
    assert [c['id'] for c in _cables(page)] == [one, two] and not links(page)
    # clearing fiber links leaves the data snakes as they were
    assert page.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.snakes)") == before_snakes
    assert page.errors == []

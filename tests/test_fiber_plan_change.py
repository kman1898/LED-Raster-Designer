"""Auto patch all the way, and Change fiber, on the Fiber Plan tab.

The owner, 2026-12-21: "since I have already connected processors to XD's
auto should auto connect cards and opt ports no?" and "if set to auto i
should be able to right click and change which fiber the card is going to?"

What this file pins, with real drags and right-clicks (fiber_plan_rig):

* Auto patch on: every output that feeds a box runs to it, for a card
  processor, a one-box processor and a HELIOS with its switches at 10G and
  20G. An output let go on a fiber takes its box input along, and a box
  input its output, one undo step each, with Auto patch on or off.
* An unpatched link stays unpatched with Auto patch on, a box added later
  included, until it is run again.
* The signal choice (As set | Duplex | BiDi) is not the switch.
* Change fiber, on a port, its wire, a processor and a box: one link, a
  whole card or processor, or a box, both ends and all of it or none, on
  the picked fiber's first free strands in OPT order, BiDi or Duplex as it
  is; a fiber with no room is listed with the reason; a new fiber; a run
  through a location changes its first fiber only.
* Auto patch run again leaves what the person placed; undo, redo, save and
  reopen; a locked screen refuses.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_change.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app, settled  # noqa: E402
from fiber_plan_rig import (CVT, H4F, H5, HELIOS, RS12, SX40, at, bidi, bubble, dot, drag, ends, hush, links, mode, outs,  # noqa: E402
                            quiet, redo, steps, toast, undo)
from test_hidden_screen_binder import FEED_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


CARD = {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}
# (the first box's first link on MTP A: Auto patch goes on from there)
TWO_CARDS = {'bidi': [0, 1, 2, 3], 'links': [[0, 'p1', 0, [1]]], 'procs': [{'name': 'MAIN', 'device': H5, 'cards': [CARD, CARD]}],
             'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP B'}]}


def auto(page, on=True):
    if page.evaluate("() => window.app.fiberPlanSettings().autoPatch.on") != on:
        page.click('#fp-auto-on')
        page.wait_for_function("(on) => window.app.fiberPlanSettings().autoPatch.on === on", arg=on)
        page.wait_for_timeout(150)
    quiet(page)


def menu(page, sel):
    """Right-click `sel`: the rows of its menu."""
    page.mouse.click(*at(page, sel), button='right')
    return page.evaluate("() => [...document.querySelectorAll('#fp-ctx [data-fp-change] > .menu-label-text')].map(e => e.textContent)")


def change(page, sel, row, to):
    """Right-click `sel`, hover the row that reads `row` and click the fiber
    whose line starts with `to`; the list's lines."""
    menu(page, sel)
    r = page.locator('#fp-ctx [data-fp-change]', has=page.locator(f'xpath=./span[text()="{row}"]'))
    r.hover()
    lines = r.locator('[data-fp-to]').all_inner_texts()
    if to:
        r.locator('[data-fp-to]', has_text=to).first.click()
        page.wait_for_timeout(80)
        if to != 'New fiber':
            quiet(page)
    return lines


def on(page, box_in):
    return links(page)[box_in]


# ── Auto patch, both ends ────────────────────────────────────────────────

def test_a_drop_with_auto_patch_on_takes_the_other_end_along(page):
    ids = rig.build(page, TWO_CARDS)
    a, b = ids['cables']
    ports = outs(page)
    mode(page, 'bidi')
    # off: both ends all the same
    drag(page, dot(ports[0][0]), bubble(a))
    assert ends(page)[ports[0][0]] == [a, [1]] and list(links(page)) == [ports[0][1]]
    drag(page, dot(ports[1][0]), bubble(a))
    assert ends(page)[ports[1][0]] == [a, [2]] and set(links(page)) == {ports[0][1], ports[1][1]} and on(page, ports[1][1]) == [a, [2]]
    undo(page)
    undo(page)
    auto(page)
    # turned on, the bare inputs are all patched; unpatch them to start bare
    settled(page, lambda: len(links(page)), lambda n: n == 8, 8000)
    quiet(page)
    page.evaluate("async () => { for (const c of window.app.getFiberCables()) await window.app._fpUnpatch({ kind: 'cable', cable: c.id, strands: [] }, 'fiber'); }")
    quiet(page)
    page.wait_for_timeout(1500)
    assert not links(page), 'an unpatched link stays unpatched'
    before = steps(page)
    drag(page, dot(ports[4][0]), bubble(b))
    assert ends(page)[ports[4][0]] == [b, [1]] and on(page, ports[4][1]) == [b, [1]]
    drag(page, dot(ports[5][1]), bubble(b))
    assert ends(page)[ports[5][0]] == [b, [2]] and on(page, ports[5][1]) == [b, [2]]
    assert steps(page) == before + 2 and len(links(page)) == 2
    undo(page)
    page.wait_for_timeout(1500)
    assert list(links(page)) == [ports[4][1]] and steps(page) == before + 1
    auto(page, False)


def test_a_box_added_later_is_patched_and_an_unpatched_one_stays_so(page):
    rig.build(page, {'procs': [{'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}],
                     'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}]})
    mode(page, 'bidi')
    auto(page)
    settled(page, lambda: len(links(page)), lambda n: n == 2, 8000)
    quiet(page)
    ports = outs(page)
    page.mouse.click(*at(page, dot(ports[0][1])), button='right')
    page.click('#fp-ctx [data-m="run"]')
    quiet(page)
    page.wait_for_timeout(1500)
    assert list(links(page)) == [ports[1][1]]
    proc = page.evaluate("() => { const p = window.app.project.processors[0]; return [p.id, p.slots[0].card.id]; }")
    page.evaluate("([p, c]) => window.app._processorRequest(`/api/processors/${p}/cards/${c}/cvts`, 'POST', { deviceId: 'novastar-cvt4k-s' }, 'Add Box')", proc)
    settled(page, lambda: len(links(page)), lambda n: n >= 3, 8000)
    quiet(page)
    assert ports[0][1] not in links(page) and len(links(page)) == 3
    # until Auto patch is run again
    auto(page, False)
    auto(page)
    settled(page, lambda: len(links(page)), lambda n: n == 4, 8000)
    assert ports[0][1] in links(page)
    auto(page, False)


@pytest.mark.parametrize('spec, n', [
    ({'procs': [{'name': 'SX', 'device': SX40}, {'name': 'SX 2', 'device': SX40}], 'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}]}, 8),
    ({'procs': [{'name': 'MX', 'device': 'novastar-mx40-pro', 'cards': [{'boxes': [{'device': 'novastar-cvt10'}]}]}], 'cables': []}, None),
    ({'procs': [{'name': 'HEL', 'device': HELIOS, 'cards': [{'boxes': [{'device': RS12}, {'device': RS12, 'inputs': 2}]}]}], 'cables': []}, 3),
], ids=['sx40', 'mx40-pro', 'helios-10g-20g'])
def test_auto_patch_leaves_no_output_that_feeds_a_box(page, spec, n):
    rig.build(page, spec)
    fed = [(o, i) for o, i in outs(page) if i]
    assert fed and (n is None or len(fed) == n), outs(page)
    before = steps(page)
    auto(page)
    settled(page, lambda: len(links(page)), lambda k: k == len(fed), 8000)
    quiet(page)
    got = links(page)
    assert set(got) == {i for _, i in fed} and steps(page) == before + 1
    held = [(c, s) for c, ss in got.values() for s in ss]
    assert len(held) == len(set(held)) and not page.evaluate("() => window.app._fpUnpatched().length")
    # drawn from the output on: no output that feeds a box is bare
    bare = page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-dot-out:not(.fp-dot-on)')].map(e => e.getAttribute('data-fp-dot'))")
    assert not set(bare) & {o for o, _ in fed}
    auto(page, False)


def test_a_barrel_let_go_on_a_fiber_with_auto_patch_on_reaches_the_box(page):
    ids = rig.build(page, {'beaches': ['Truss'], 'procs': [{'name': 'SX', 'device': SX40}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'HOME'}, {'kind': 'tac', 'strands': 4, 'name': 'RUN'}]})
    home, run = ids['cables']
    out, box_in = outs(page)[0]
    drag(page, dot(out), bubble(home))
    drag(page, dot(f'cab:{home}:r:0'), f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]')
    page.evaluate("() => window.app._fpSaveSettings({ autoPatch: { on: true } })")
    page.wait_for_function("() => window.app.fiberPlanSettings().autoPatch.on")
    before = steps(page)
    drag(page, dot('barr:bar1:0'), bubble(run))
    assert on(page, box_in) == [run, [1, 2]] and steps(page) == before + 1
    auto(page, False)


def test_the_signal_choice_is_not_the_switch(page):
    rig.build(page, TWO_CARDS)
    words = page.locator('#fp-toolbar .fp-seg button').all_inner_texts()
    assert words == ['As set', 'Duplex', 'BiDi']
    page.click('[data-fp-tool="mode-auto"]')
    page.wait_for_timeout(300)
    assert len(links(page)) == 1 and page.evaluate("() => window.app.fiberPlanSettings().autoPatch") == {'on': False, 'mode': 'auto'}
    tips = page.evaluate("() => [...document.querySelectorAll('#fp-toolbar .fp-seg button')].map(b => b.getAttribute('data-tooltip'))")
    assert all('drag' in t for t in tips)


# ── Change fiber ─────────────────────────────────────────────────────────

def _primary_and_backup(page):
    """The two cards on MTP A, BiDi, by Auto patch."""
    ids = rig.build(page, TWO_CARDS)
    mode(page, 'bidi')
    auto(page)
    settled(page, lambda: len(links(page)), lambda n: n == 8, 8000)
    quiet(page)
    return ids, outs(page)


def test_a_whole_card_to_another_fiber(page):
    ids, ports = _primary_and_backup(page)
    a, b = ids['cables']
    assert {c for c, _ in links(page).values()} == {a}
    was = links(page)
    second = [i for _, i in ports[4:]]
    before = steps(page)
    assert menu(page, dot(ports[4][0])) == ['Change fiber', 'Change fiber for Card 2, 4 OPTs']
    page.keyboard.press('Escape')
    lines = change(page, dot(ports[4][0]), 'Change fiber for Card 2, 4 OPTs', 'MTP B')
    assert lines == ['MTP A · on it now', 'MTP B · 24 free', 'New fiber...']
    assert [on(page, i) for i in second] == [[b, [n]] for n in (1, 2, 3, 4)] and all(bidi(page, i) for i in second)
    assert {i: v for i, v in links(page).items() if i not in second} == {i: v for i, v in was.items() if i not in second}
    assert steps(page) == before + 1
    # the strands it had are free again
    assert change(page, dot(ports[0][0]), 'Change fiber', None)[0:2] == ['MTP A · on it now', 'MTP B · 20 free']
    page.keyboard.press('Escape')
    # Auto patch run again leaves it, and so does turning it off and on
    page.evaluate("() => window.app._fpAutoPatchAll(true)")
    auto(page, False)
    auto(page)
    page.wait_for_timeout(300)
    moved = links(page)
    assert [on(page, i) for i in second] == [[b, [n]] for n in (1, 2, 3, 4)]
    undo(page)
    assert links(page) == was
    redo(page)
    assert links(page) == moved
    saved = page.evaluate("() => fetch('/api/project').then(r => r.json())")
    page.evaluate(rig.LOAD_JS, saved)
    rig.open_tab(page)
    assert links(page) == moved
    auto(page, False)


def test_one_opt_a_box_and_the_processor_itself(page):
    ids, ports = _primary_and_backup(page)
    a, b = ids['cables']
    auto(page, False)
    # one OPT, by its box input's dot, onto the first free strand there
    change(page, dot(ports[2][1]), 'Change fiber', 'MTP B')
    assert on(page, ports[2][1]) == [b, [1]] and [c for c, _ in links(page).values()].count(b) == 1
    # a box, by its picture
    box = ports[4][1].split(':')[0]
    title = page.evaluate("(id) => window.app._fp.model.byBox.get(id).title", box)
    sel = f'#fp-stage .fp-box[data-fp-id="{box}"]'
    assert menu(page, sel) == [f'Change fiber for {title}, 2 inputs']
    page.keyboard.press('Escape')
    change(page, sel, f'Change fiber for {title}, 2 inputs', 'MTP B')
    assert [on(page, i) for _, i in ports[4:6]] == [[b, [2]], [b, [3]]]
    # the processor: a row for each card; the one already there stays put
    sel = f'#fp-stage .fp-proc[data-fp-id="{ids["procs"][0]["id"]}"]'
    assert menu(page, sel) == ['Change fiber for Card 1, 4 OPTs', 'Change fiber for Card 2, 4 OPTs']
    page.keyboard.press('Escape')
    change(page, sel, 'Change fiber for Card 1, 4 OPTs', 'MTP B')
    assert [on(page, i) for _, i in ports[:4]] == [[b, [4]], [b, [5]], [b, [1]], [b, [6]]]
    # by a wire
    page.evaluate("""(l) => { const w = document.querySelector(`#fp-stage path[data-fp-link="${l}"]`); const r = w.getBoundingClientRect();
        w.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2, clientX: r.left + 5, clientY: r.top + 5 }));
        w.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); }""", ports[0][1])
    assert 'Change fiber' in page.locator('#fp-ctx').inner_text()
    page.keyboard.press('Escape')


def test_a_fiber_with_no_room_is_listed_with_the_reason(page):
    ids = rig.build(page, {**TWO_CARDS, 'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}, {'kind': 'tac', 'strands': 3, 'name': 'SMALL'}, {'kind': 'tac', 'strands': 2, 'name': 'PAIR'}]})
    ports = outs(page)
    for o, i in ports[4:]:
        drag(page, dot(o), bubble(ids['cables'][0]))
        drag(page, dot(i), bubble(ids['cables'][0]))
    drag(page, dot(ports[0][1]), bubble(ids['cables'][2]))
    drag(page, dot(ports[1][1]), bubble(ids['cables'][2]))
    was, before = links(page), steps(page)
    lines = change(page, dot(ports[4][0]), 'Change fiber for Card 2, 4 OPTs', None)
    assert lines == ['MTP A · on it now', 'SMALL · 3 free, needs 4', 'PAIR · full', 'New fiber...']
    row = page.locator('#fp-ctx [data-fp-to]', has_text='SMALL').last
    assert row.get_attribute('title') == 'SMALL has 3 free strands and this needs 4.'
    row.click()
    page.wait_for_timeout(200)
    assert links(page) == was and steps(page) == before, 'never half of it'
    page.keyboard.press('Escape')
    # said the same where the room went while the menu was up
    hush(page)
    page.evaluate("([o, c]) => window.app._fpChangeFiber(o.map(x => window.app._fpTakesOut(x, 'auto')), c, 'Card 2, 4 OPTs')", [[o for o, _ in ports[4:]], ids['cables'][1]])
    quiet(page)
    assert 'SMALL has 3 free strands and this needs 4.' in toast(page) and links(page) == was


def test_boxes_added_on_the_data_tab_are_patched_when_the_tab_opens(page):
    ids = rig.build(page, {**TWO_CARDS, 'procs': [{'name': 'MAIN', 'device': H5, 'cards': [CARD]}], 'bidi': [0, 1]})
    auto(page)
    settled(page, lambda: len(links(page)), lambda n: n == 4, 8000)
    quiet(page)
    page.click('[data-mode="data-flow"]')
    page.wait_for_timeout(800)
    page.evaluate("() => window.app._processorRequest('/api/processors', 'POST', { deviceId: 'brompton-sx40', name: 'SX' }, 'Add Processor')")
    quiet(page)
    before = steps(page)
    page.click('[data-mode="fiber-plan"]')
    settled(page, lambda: len(links(page)), lambda n: n == 8, 8000)
    quiet(page)
    assert len(links(page)) == 8 and steps(page) == before + 1 and ids
    # Undo takes them off, and they stay off through a look at another tab
    undo(page)
    page.click('[data-mode="data-flow"]')
    page.click('[data-mode="fiber-plan"]')
    page.wait_for_timeout(1500)
    assert len(links(page)) == 4 and steps(page) == before
    auto(page, False)


def test_a_new_fiber_from_the_menu(page):
    _, ports = _primary_and_backup(page)
    auto(page, False)
    before = steps(page)
    change(page, dot(ports[4][0]), 'Change fiber for Card 2, 4 OPTs', 'New fiber')
    page.click('#fp-modal-host [data-fp-q="kind"][data-v="mtp"]')
    page.fill('#fp-modal-host #fp-new-name', 'BACKUP MTP')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)
    made = page.evaluate("() => window.app.getFiberCables().slice(-1)[0]")
    assert made['name'] == 'BACKUP MTP' and made['kind'] == 'mtp'
    assert [on(page, i) for _, i in ports[4:]] == [[made['id'], [n]] for n in (1, 2, 3, 4)] and steps(page) == before + 1
    undo(page)
    assert page.evaluate("() => window.app.getFiberCables().length") == 2


def test_a_processor_with_no_cards_and_a_helios(page):
    ids = rig.build(page, {'procs': [{'name': 'SX', 'device': SX40},
                                     {'name': 'HEL', 'device': HELIOS, 'cards': [{'boxes': [{'device': RS12, 'inputs': 2}, {'device': RS12}]}]}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, {'kind': 'tac', 'strands': 24, 'name': 'TAC B'}],
                           'links': [[0, 'p1', 0, [1, 2]]]})
    a, b = ids['cables']
    sx, hel = (f'#fp-stage .fp-proc[data-fp-id="{p["id"]}"]' for p in ids['procs'])
    ports = {o: i for o, i in outs(page) if i}
    own = [i for o, i in ports.items() if o.startswith(ids['procs'][1]['id'])]
    assert len(own) == 3
    assert menu(page, sx) == ['Change fiber for SX, 4 OPTs'] and menu(page, hel) == ['Change fiber for HEL, 3 OPTs']
    page.keyboard.press('Escape')
    change(page, hel, 'Change fiber for HEL, 3 OPTs', 'TAC B')
    assert [on(page, i) for i in own] == [[b, [1, 2]], [b, [3, 4]], [b, [5, 6]]]
    change(page, sx, 'Change fiber for SX, 4 OPTs', 'TAC B')
    assert [on(page, i) for i in ports.values() if i not in own] == [[b, [n, n + 1]] for n in (7, 9, 11, 13)]
    assert page.evaluate("() => window.app.getFiberCables().map(c => c.id)") == [a, b], 'the emptied fiber stays'


def test_a_run_through_a_location_changes_its_first_fiber_only(page):
    ids = rig.build(page, {'beaches': ['Truss'], 'procs': [{'name': 'SX', 'device': SX40}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'HOME'}, {'kind': 'tac', 'strands': 4, 'name': 'RUN'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}],
                           'links': [[0, 'p1', 1, [1, 2]], [1, 'p1', 1, [3, 4]]]})
    home, run, mtp = ids['cables']
    ports = outs(page)
    page.evaluate("""([h, r, b, o1, o2]) => fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({barrels: [{id: 'bar1', from: h, to: r, beachId: b, fromStrands: [1, 2, 3, 4]}], ends: [{out: o1, cable: h, strands: [1, 2]}, {out: o2, cable: h, strands: [3, 4]}]})})
        .then(x => x.json()).then(d => { window.app.project.fiberPlan = d.fiberPlan; window.app.resetHistory('Fiber Plan test'); })""",
                  [home, run, ids['beaches'][0], ports[0][0], ports[1][0]])
    rig.redrawn(page)
    was = links(page)
    lines = change(page, dot(ports[1][0]), 'Change fiber', None)
    assert 'RUN · full' in lines or any('further along' in x for x in lines), lines
    page.keyboard.press('Escape')
    change(page, dot(ports[1][0]), 'Change fiber', 'MTP A')
    bars = page.evaluate("() => window.app.project.fiberPlan.barrels")
    assert [(b['from'], b['to'], b['fromStrands'], b.get('toStart', 1)) for b in bars] == [(home, run, [1, 2], 1), (mtp, run, [1, 2], 3)]
    assert ends(page) == {ports[0][0]: [home, [1, 2]], ports[1][0]: [mtp, [1, 2]]} and links(page) == was
    assert steps(page) == 1
    undo(page)
    assert len(page.evaluate("() => window.app.project.fiberPlan.barrels")) == 1


@pytest.mark.parametrize('name', ['SX', 'UPSTAGE CENTER WALL MAIN PROCESSOR RACK NUMBER TWO'])
def test_a_row_leaves_room_for_its_arrow(page, name):
    ids = rig.build(page, {'procs': [{'name': name, 'device': SX40}], 'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}]})
    menu(page, f'#fp-stage .fp-proc[data-fp-id="{ids["procs"][0]["id"]}"]')
    row = page.evaluate("""() => { const r = document.querySelector('#fp-ctx [data-fp-change]'), s = getComputedStyle(r);
        const b = r.getBoundingClientRect(), l = r.querySelector('.menu-label-text').getBoundingClientRect(), v = document.getElementById('fp-view').getBoundingClientRect();
        return { gap: b.right - parseFloat(s.paddingRight) - l.right, inside: b.right <= v.right }; }""")
    assert row['gap'] >= 20 and row['inside'], row
    page.keyboard.press('Escape')


def test_a_locked_screen_and_a_copper_link(page):
    ids = rig.build(page, {'procs': [{'name': 'SX', 'device': SX40}, {'name': 'SX 2', 'device': SX40}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, {'kind': 'tac', 'strands': 12, 'name': 'TAC B'}], 'links': [[0, 'p1', 0, [1, 2]]]})
    assert page.evaluate(FEED_JS) == 2
    page.evaluate("(b) => window.app.setFiberLink(window.app.fiberBoxById(b), 'p1', { copper: 'Cat6A' }, 'Set Copper Link')", ids['boxes'][1]['id'])
    quiet(page)
    page.evaluate("""async () => { const l = window.app.project.layers.find(x => x.name === 'FEED SX');
        await fetch(`/api/layer/${l.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})}); l.locked = true;
        window.app.resetHistory('Fiber Plan test'); }""")
    rig.open_tab(page)
    ports = outs(page)
    assert menu(page, dot(ports[1][0])) == ['Change fiber for SX, 3 OPTs'], 'a copper link has no fiber to change'
    page.keyboard.press('Escape')
    was = links(page)
    hush(page)
    change(page, dot(ports[0][0]), 'Change fiber', 'TAC B')
    assert 'FEED SX is locked. Unlock it to change it.' in toast(page)
    assert links(page) == was and steps(page) == 0 and page.errors == []


@pytest.mark.parametrize('side', ['right', 'left'])
def test_the_pointer_can_stop_between_change_fiber_and_its_list(page, side):
    """The list touches its row on either side it opens (owner, 2026-12-22,
    on Recent Files): nowhere between them closes it."""
    rig.build(page, TWO_CARDS)
    out, box_in = outs(page)[0]
    if side == 'left':              # a box near the tab's right edge: no room on the right
        page.set_viewport_size({'width': 1100, 'height': 900})
        page.wait_for_timeout(300)
        page.evaluate('() => window.app._fpFit()')
        page.wait_for_timeout(200)
    menu(page, dot(out if side == 'right' else box_in))
    row = page.locator('#fp-ctx [data-fp-change]').first
    row.hover()
    sub = row.locator(':scope > .menu-submenu')
    a, b = row.bounding_box(), sub.bounding_box()
    y = a['y'] + a['height'] / 2
    if side == 'right':
        assert b['x'] > a['x']
        x, end, step = a['x'] + a['width'] - 6, b['x'] + 8, 0.5
    else:
        assert b['x'] < a['x']
        x, end, step = a['x'] + 6, b['x'] + b['width'] - 8, -0.5
    while (end - x) * step >= 0:
        page.mouse.move(x, y)
        assert sub.is_visible(), f'closed at x {x}: the row {a}, the list {b}'
        x += step
    page.keyboard.press('Escape')


# ── everything of several at once ────────────────────────────────────────

GROUP_JS = """async (names) => { const a = window.app;
    const p = await (await fetch('/api/project')).json();
    const mine = p.layers.filter(l => names.includes(l.name));
    p.groups = [{id: 'g1', name: 'IMAG', layer_ids: mine.map(l => l.id), visible: true, collapsed: false, routeDataAsOne: false}];
    for (const l of mine) l.group_id = 'g1';
    await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(p)});
    a.project = await (await fetch('/api/project')).json();
    await a.refreshProcessors(); await a.refreshPortAssignment(); a.renderLayers(); a.resetHistory('Fiber Plan test'); }"""


def test_a_whole_group_changes_fiber_from_its_heading(page):
    """(owner, 2026-12-22: "a right click and change fiber to option on the
    groups themselves") A screen's heading, the screen itself, the whole
    screen group, a location and the units picked together."""
    ids = rig.build(page, {'beaches': ['TRUSS'], 'procs': [{'name': n, 'device': SX40} for n in 'ABC'],
                           'cables': [{'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP B'}, {'kind': 'tac', 'strands': 4, 'name': 'TAC A'}]})
    a, b, small = ids['cables']
    assert page.evaluate(FEED_JS) == 3
    page.evaluate(GROUP_JS, ['FEED A', 'FEED B'])
    rig.open_tab(page)
    page.evaluate("(c) => window.app._fpGesture('Test', () => window.app._fpPutLinks(window.app._fpState().model.boxes.flatMap(b => b.inputs.map(i => `${b.id}:${i.key}`)).slice(0, 12).map((k, n) => { const t = window.app._fpTakes(k); return { t, cable: window.app.getFiberCable(c), strands: [n * 2 + 1, n * 2 + 2].slice(0, t.width), link: true }; })))", a)
    quiet(page)
    was = links(page)
    assert len(was) == 12 and {v[0] for v in was.values()} == {a}
    first = {n: page.evaluate("(n) => { const m = window.app._fp.model; return m.boxes.filter(b => b.layers.some(l => l.name === n)).flatMap(b => b.inputs.map(i => `${b.id}:${i.key}`)); }", f'FEED {n}') for n in 'ABC'}
    assert all(len(v) == 1 for v in first.values())
    rig.steps(page)

    def head(name):
        ids = page.evaluate("(n) => [...document.querySelectorAll('#fp-stage .fp-group')].find(h => h.textContent === n).dataset.fpGroup", name)
        return f'#fp-stage .fp-group[data-fp-group="{ids}"]'

    # one screen's heading, and the whole group it is in
    assert menu(page, head('FEED A')) == ['Change fiber for FEED A, 1 link', 'Change fiber for all of IMAG, 2 links']
    assert menu(page, head('FEED C')) == ['Change fiber for FEED C, 1 link'], 'not in a group'
    n = steps(page)
    change(page, head('FEED A'), 'Change fiber for all of IMAG, 2 links', 'MTP B')
    now = links(page)
    assert [now[first[x][0]] for x in 'AB'] == [[b, [1, 2]], [b, [3, 4]]], 'in the order of the outputs'
    assert {k: v for k, v in now.items() if k not in first['A'] + first['B']} == {k: v for k, v in was.items() if k not in first['A'] + first['B']}
    assert steps(page) == n + 1
    undo(page)
    assert links(page) == was

    # the screen itself says the same
    screen = page.evaluate("() => `#fp-stage .fp-screen[data-fp-id=\"${window.app.project.layers.find(l => l.name === 'FEED B').id}\"]`")
    assert menu(page, screen) == ['Change fiber for FEED B, 1 link', 'Change fiber for all of IMAG, 2 links']
    page.keyboard.press('Escape')

    # units picked together: every link of them, once (boxes clear of the
    # align buttons, which come up over the top of the plan)
    page.evaluate("() => { const a = window.app, s = a._fp; s.multi = new Set(s.model.boxes.slice(5, 8).map(b => a._fpUnitKey('box', b.id))); a._fpRender(); }")
    box = page.evaluate("() => `#fp-stage .fp-box[data-fp-id=\"${window.app._fp.model.boxes[6].id}\"]`")
    assert menu(page, box)[0] == 'Change fiber for the 3 units selected, 3 links'
    lines = change(page, box, 'Change fiber for the 3 units selected, 3 links', None)
    assert any(x.startswith('TAC A') and 'needs 6' in x for x in lines), lines
    page.keyboard.press('Escape')
    page.evaluate("() => { const a = window.app; a._fp.multi.clear(); a._fpRender(); }")

    # a location: everything standing there
    page.evaluate("async ([p, at]) => { const a = window.app; a._fpPlace('proc', a._fp.model.procs[p].key, at); }", [2, ids['beaches'][0]])
    quiet(page)
    page.wait_for_function("(b) => document.querySelector(`#fp-stage [data-fp-zone-move=\"${b}\"]`)", arg=ids['beaches'][0])
    at_truss = f'#fp-stage [data-fp-zone-move="{ids["beaches"][0]}"] >> nth=0'
    page.locator(at_truss).click(button='right')
    said = page.evaluate("() => [...document.querySelectorAll('#fp-ctx [data-fp-change] > .menu-label-text')].map(e => e.textContent)")
    assert said == ['Change fiber for TRUSS, 4 links'], said
    page.keyboard.press('Escape')
    assert page.errors == []

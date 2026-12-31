"""Cat cables and Cat snakes on the Fiber Plan tab (app-fiber-cat.js).

The owner, 2026-12-22: "we need to be able to make cat cables/snakes on the
fiber plan like how they are here" (the Data tab), and of how they were
drawn: "cat cable doesn't need fiber color coding nor two port holes like it
is drawn here", "nor is it duplex".

What this file pins, with real drags, clicks and right-clicks
(fiber_plan_rig):

* + Cat snake makes one: kind, channels (2, 4, 6 or typed), length, the name
  the app gives, on nothing, one undo step;
* an output let go on a snake or on a channel, a channel let go on an XD
  input, several at once and a drag through it: ONE channel a link under As
  set, Duplex and BiDi; both ends with Auto patch on; a full snake and a
  channel in use say so; a box that takes no Cat says why, and nothing
  changes;
* Auto patch never picks Cat by itself, and finishes an output the person
  put on a snake there;
* the Add window, the side panel, a right-click and Patch LED screen offer a
  new Cat snake and a Cat cable where the box takes Cat, and only there;
* the drawing: one port dot at each end, no Duplex or BiDi, one gray and no
  strand color, the kind and size whole, "Ch 1" by each dot; a processor half
  on fiber keeps the pair and the tag on that half; no port moves;
* a Cat cable's name and length on its wire, its fields in the side panel,
  gone by Delete, never by an unpatch;
* past the kind's 10G length it warns, on both; no barrel ever joins Cat;
* a locked screen's box refuses with the locked error;
* what the tab makes is what the Data tab makes, so the pull list, the Cat
  snake page and the binder read it the same; the run sheet draws it gray.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_cat.py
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
from fiber_plan_rig import (CVT, H4F, H5, HELIOS, RS12, SX40, around, at, bubble, dot, drag, ends, hush, links, mode, outs,  # noqa: E402
                            quiet, redo, steps, strand, toast, undo)
from test_binder_fiber_drawings import PAGES_JS, _opts  # noqa: E402
from test_binder_ink import RULE_JS, _struck  # noqa: E402
from test_fiber_plan_change import auto, change, menu  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402

GRAY = '#c8c8c8'
SNAKE = {'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 2, 'ft': 150}


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


def sx(*cables, **kw):
    """An SX40 and its four XDs, and these cables."""
    return {'procs': [{'name': 'MAIN', 'device': SX40}], 'cables': list(cables), **kw}


def cables(page):
    return page.evaluate("() => window.app.getFiberCables().map(c => ({name: c.name, kind: c.kind, copper: c.copper, strands: c.strands, ft: c.ft == null ? null : c.ft}))")


def ok(page):
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)


def closed(page):
    return page.locator('#fp-modal-host .fp-modal').count() == 0


def pick(page, group, value):
    page.click(f'#fp-modal-host [data-fp-q="{group}"][data-v="{value}"]')


def placeholder(page, want):
    page.wait_for_function("(w) => { const n = document.querySelector('#fp-cat-name'); return n && n.placeholder === w; }", arg=want)


def dots(page, port):
    return page.locator(dot(port)).count()


def middle(page, port):
    """Where a port stands, on one dot or on two."""
    return page.evaluate("(id) => { const d = window.app._fp.layout.dots.get(id); return [Math.round(d.x), Math.round(d.y)]; }", port)


def tags(page):
    return page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-mode-tag')].map(e => e.textContent)")


def panel(page):
    return page.inner_text('#fp-inspector')


def actions(page):
    return page.evaluate("() => window.app.history.slice(1, window.app.historyIndex + 1).map(h => h.action)")


# ── making one ──────────────────────────────────────────────────────────

def test_the_toolbar_makes_a_snake_on_nothing(page):
    rig.build(page, sx())
    page.click('[data-fp-tool="cat-snake"]')
    placeholder(page, 'Cat6A snake A')
    assert page.evaluate("() => [...document.querySelectorAll('[data-fp-q=\"catkind\"] b')].map(b => b.textContent)") == ['Cat6A', 'Cat6', 'Cat5e']
    assert page.evaluate("() => [...document.querySelectorAll('[data-fp-q=\"channels\"]')].map(b => b.textContent)") == ['2', '4', '6']
    pick(page, 'catkind', 'Cat6')
    placeholder(page, 'Cat6 snake A')
    pick(page, 'catkind', 'Cat6A')
    # past its 10G length it says so as it is typed, and makes it all the same
    page.fill('#fp-cat-ft', '300')
    assert 'Cat6A runs 196.8 ft max at 10G' in page.inner_text('#fp-modal-host')
    page.fill('#fp-cat-ft', '150')
    assert 'max at 10G' not in page.inner_text('#fp-modal-host')
    ok(page)
    assert closed(page) and cables(page) == [{'name': 'Cat6A snake A', 'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 2, 'ft': 150}]
    assert actions(page) == ['New Cat Snake']
    assert 'Cat6A snake A added. Drag from one of its channels to an XD input' in toast(page)
    # drawn at once, on nothing, picked, a dot for each channel on both sides
    assert page.locator('#fp-stage .fp-bubble.fp-snake.fp-sel').count() == 1
    assert page.locator('#fp-stage .fp-cdot-cat').count() == 4
    undo(page)
    assert cables(page) == [] and page.locator('#fp-stage .fp-bubble').count() == 0
    redo(page)
    assert [c['name'] for c in cables(page)] == ['Cat6A snake A'] and page.locator('#fp-stage .fp-bubble').count() == 1
    assert page.errors == []


@pytest.mark.parametrize('made', [
    {'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 4, 'ft': 150},
    {'kind': 'tac', 'strands': 4, 'connector': 'LC duplex', 'ft': 150}], ids=['snake', 'tac'])
@pytest.mark.parametrize('way', ['data-tab', 'server'])
def test_one_made_elsewhere_with_no_link_is_drawn(page, made, way):
    """A Cat snake nothing is on yet has its box on the plan and on paper,
    with a dot for each channel on both sides, as a TAC has."""
    rig.build(page, sx())
    if way == 'data-tab':
        page.evaluate("(b) => window.app.createFiberCable(b, 'Add Cable')", made)
    else:
        page.evaluate("(b) => window.app._processorRequest('/api/fiber-cables', 'POST', b, 'Add Cable')", made)
    page.wait_for_function("() => document.querySelectorAll('#fp-stage .fp-bubble').length === 1")
    c = page.evaluate("() => window.app.getFiberCables()[0].id")
    assert page.locator(bubble(c)).is_visible()
    assert page.locator(f'#fp-stage [data-fp-dot^="cab:{c}:"]').count() == 8
    assert 'not on anything yet' in page.inner_text('#fp-stage').lower()
    # and has its place on the run sheet
    assert page.evaluate("() => { const a = window.app; return a._fpPrinting(null, () => a._fpLayout(a._fpModel()).loose.map(k => k.cable.id)); }") == [c]
    assert page.errors == []


def test_a_count_and_a_length_that_cannot_be_read_keep_the_window(page):
    rig.build(page, sx())
    page.click('[data-fp-tool="cat-snake"]')
    page.fill('#fp-cat-ch', 'two')
    hush(page)
    ok(page)
    assert 'Type a whole number of channels, 1 or more.' in toast(page) and not closed(page)
    page.fill('#fp-cat-ch', '8')
    page.fill('#fp-cat-ft', 'long')
    ok(page)
    assert '"long" is not a length.' in toast(page) and not closed(page) and cables(page) == []
    page.fill('#fp-cat-ft', '')
    page.fill('#fp-cat-name', 'DECK CAT')
    pick(page, 'catkind', 'Cat5e')
    ok(page)
    assert cables(page) == [{'name': 'DECK CAT', 'kind': 'cat-snake', 'copper': 'Cat5e', 'strands': 8, 'ft': None}]
    assert steps(page) == 1 and page.errors == []


def test_the_names_the_server_gives_for_cat(client):
    def cat():
        return client.get('/api/fiber-cables/names').get_json()['cat']
    assert cat() == {'snake': {k: f'{k} snake A' for k in ('Cat6A', 'Cat6', 'Cat5e')},
                     'cable': {k: f'{k} 1' for k in ('Cat6A', 'Cat6', 'Cat5e')}}
    client.post('/api/fiber-cables', json={'kind': 'cat-snake', 'copper': 'Cat6', 'strands': 2})
    assert cat()['snake'] == {'Cat6A': 'Cat6A snake A', 'Cat6': 'Cat6 snake B', 'Cat5e': 'Cat5e snake A'}


# ── patching ────────────────────────────────────────────────────────────

@pytest.mark.parametrize('signal', ['auto', 'duplex', 'bidi'])
def test_a_link_takes_one_channel_whatever_the_toolbar_says(page, signal):
    ids = rig.build(page, sx(SNAKE))
    c = ids['cables'][0]
    ports = outs(page)
    if signal != 'auto':
        mode(page, signal)
    # an output onto the snake's box: its own box input goes along (an SX40's
    # output feeds one box: test_fiber_plan_own_box.py)
    drag(page, dot(ports[0][0]), bubble(c))
    assert ends(page) == {} and links(page) == {ports[0][1]: [c, [1]]}
    # the other way about: the box input to a channel
    drag(page, dot(ports[1][1]), strand(c, 2, 'r'))
    assert links(page) == {ports[0][1]: [c, [1]], ports[1][1]: [c, [2]]} and ends(page) == {}
    assert steps(page) == 2
    assert not toast(page).count('BiDi')
    # off again, and from a channel to the output
    undo(page)
    drag(page, strand(c, 2), dot(ports[1][0]))
    assert links(page) == {ports[0][1]: [c, [1]], ports[1][1]: [c, [2]]} and ends(page) == {}
    for _ in range(2):
        undo(page)
    assert links(page) == {} and ends(page) == {}
    for _ in range(2):
        redo(page)
    assert links(page) == {ports[0][1]: [c, [1]], ports[1][1]: [c, [2]]}
    assert page.errors == []


def test_auto_patch_on_takes_both_ends_in_one_step(page):
    ids = rig.build(page, sx(SNAKE))
    c = ids['cables'][0]
    ports = outs(page)
    was = [middle(page, x) for p in ports for x in p]
    page.evaluate("() => window.app._fpSaveSettings({ autoPatch: { on: true } })")
    drag(page, dot(ports[1][0]), bubble(c))
    assert links(page) == {ports[1][1]: [c, [1]]} and ends(page) == {} and steps(page) == 1
    drag(page, dot(ports[0][1]), strand(c, 2, 'r'))
    assert links(page) == {ports[1][1]: [c, [1]], ports[0][1]: [c, [2]]} and steps(page) == 2
    # nothing placed moved
    assert [middle(page, x) for p in ports for x in p] == was
    undo(page)
    undo(page)
    assert links(page) == {} and page.errors == []


def test_auto_patch_never_picks_cat_by_itself(page):
    ids = rig.build(page, sx({**SNAKE, 'strands': 4}, {'kind': 'tac', 'strands': 24, 'name': 'TAC A'}))
    snake = ids['cables'][0]
    ports = outs(page)
    # the person puts one output on the snake: Auto patch finishes that one
    # there, and the rest go on fiber
    drag(page, dot(ports[0][0]), bubble(snake))
    auto(page)
    now = links(page)
    assert now[ports[0][1]] == [snake, [1]] and ends(page) == {}
    assert len(now) == 4 and all(v[0] != snake and len(v[1]) == 2 for k, v in now.items() if k != ports[0][1]), now
    assert page.errors == []


def test_several_ports_go_a_channel_each(page):
    ids = rig.build(page, sx({**SNAKE, 'strands': 4}, SNAKE))
    c, small = ids['cables']
    ports = outs(page)
    for o, _ in ports[:3]:
        page.keyboard.down('Shift')
        page.mouse.click(*at(page, dot(o)))
        page.keyboard.up('Shift')
    hush(page)
    drag(page, dot(ports[0][0]), bubble(small))
    assert 'Cat6A snake B has 2 free channels and these 3 outputs need 3.' in toast(page) and ends(page) == {}
    for o, _ in ports[:3]:
        page.keyboard.down('Shift')
        page.mouse.click(*at(page, dot(o)))
        page.keyboard.up('Shift')
    drag(page, dot(ports[0][0]), bubble(c))
    assert links(page) == {ports[i][1]: [c, [i + 1]] for i in range(3)} and ends(page) == {} and steps(page) == 1
    assert page.errors == []


def test_a_drag_through_a_snake_patches_the_link_on_it(page):
    ids = rig.build(page, sx(SNAKE))
    c = ids['cables'][0]
    ports = outs(page)
    drag(page, dot(ports[0][0]), bubble(c), dot(ports[0][1]))
    assert links(page) == {ports[0][1]: [c, [1]]} and ends(page) == {} and steps(page) == 1
    # onto another output's box: which box it feeds, and nothing changes
    hush(page)
    drag(page, dot(ports[1][0]), bubble(c), dot(ports[2][1]))
    assert 'feeds' in toast(page) and links(page) == {ports[0][1]: [c, [1]]} and steps(page) == 1
    assert page.errors == []


def test_a_full_snake_and_a_channel_in_use_say_so(page):
    ids = rig.build(page, sx(SNAKE, links=[[0, 'p1', 0, [1]]]))
    c = ids['cables'][0]
    ports = outs(page)
    was = links(page)
    for start, stop in ((dot(ports[1][0]), strand(c, 1)), (dot(ports[1][1]), strand(c, 1, 'r'))):
        hush(page)
        drag(page, start, stop)
        assert 'Ch 1 of Cat6A snake A is in use already, and a channel carries one link.' in toast(page), toast(page)
        assert links(page) == was and ends(page) == {}
    drag(page, dot(ports[1][1]), bubble(c))
    assert links(page) == {**was, ports[1][1]: [c, [2]]}
    hush(page)
    drag(page, dot(ports[2][0]), bubble(c))
    assert 'Cat6A snake A is full: every channel is in use.' in toast(page)
    assert steps(page) == 1 and page.errors == []


CARD = {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}


@pytest.mark.parametrize('gear', ['card', 'helios'])
def test_gear_that_takes_no_cat_says_why(page, gear):
    proc = {'name': 'H5', 'device': H5, 'cards': [CARD]} if gear == 'card' else {'name': 'HE', 'device': HELIOS}
    ids = rig.build(page, {'procs': [proc], 'cables': [SNAKE]})
    c = ids['cables'][0]
    ports = outs(page)
    todo = [(dot(ports[0][0]), bubble(c)), (dot(ports[0][0]), strand(c, 1))]
    if gear == 'card':
        todo += [(dot(ports[0][1]), bubble(c)), (strand(c, 1, 'r'), dot(ports[0][1]))]
    auto_ways = (False, True)
    for on in auto_ways:
        page.evaluate("(on) => window.app._fpSaveSettings({ autoPatch: { on } })", on)
        rig.redrawn(page)       # (the plan draws itself again for a setting)
        for start, stop in todo:
            hush(page)
            drag(page, start, stop)
            said = toast(page)
            assert 'Cat runs to an XD.' in said and ('takes fiber only on its links' in said or gear == 'helios'), said
            assert links(page) == {} and ends(page) == {} and steps(page) == 0
    # and is offered none
    if gear == 'card':
        assert not menu(page, dot(ports[0][0])) or page.locator('#fp-ctx [data-fp-to^="new-cat"]').count() == 0
        assert 'Cat6A snake A' not in (page.inner_text('#fp-ctx') if page.locator('#fp-ctx').count() else '')
        page.keyboard.press('Escape')
        page.evaluate("([o, i]) => window.app._fpOpenAddFiber(o, i)", ports[0])
        assert page.locator('#fp-modal-host [data-v^="new-cat"]').count() == 0
        page.click('#fp-modal-host [data-fp-m="cancel"]')
    assert page.errors == []


# ── the windows ─────────────────────────────────────────────────────────

def test_the_add_window_offers_cat_for_an_xd(page):
    ids = rig.build(page, sx({'kind': 'tac', 'strands': 12, 'name': 'TAC A'}))
    ports = outs(page)
    drag(page, dot(ports[0][0]), *around(page, dot(ports[0][0]), dot(ports[0][1])))
    assert 'fiber or cat' in page.inner_text('#fp-modal-host').lower()
    assert page.is_visible('#fp-ext-ft')
    pick(page, 'cable', 'new-cat-snake')
    # Cat has no fan-out, no strands and no fiber ends
    assert not page.is_visible('#fp-ext-ft') and not page.is_visible('#fp-new-ft')
    placeholder(page, 'Cat6A snake A')
    pick(page, 'channels', '4')
    page.fill('#fp-cat-ft', '150')
    ok(page)
    snake = page.evaluate("() => window.app.getFiberCables()[1].id")
    assert cables(page)[1] == {'name': 'Cat6A snake A', 'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 4, 'ft': 150}
    assert links(page) == {ports[0][1]: [snake, [1]]} and steps(page) == 1
    # the next one is offered the snake itself
    drag(page, dot(ports[1][0]), *around(page, dot(ports[1][0]), dot(ports[1][1])))
    assert '3 free' in page.inner_text(f'#fp-modal-host [data-v="{snake}"]')
    pick(page, 'cable', snake)
    ok(page)
    assert links(page)[ports[1][1]] == [snake, [2]] and steps(page) == 2
    # and a cable of its own, its name the app's
    drag(page, dot(ports[2][0]), *around(page, dot(ports[2][0]), dot(ports[2][1])))
    pick(page, 'cable', 'new-cat')
    placeholder(page, 'Cat6A 1')
    assert not page.is_visible('#fp-cat-ch')
    page.fill('#fp-cat-ft', '25')
    ok(page)
    assert links(page)[ports[2][1]] == ['Cat6A', []] and steps(page) == 3
    link = page.evaluate("(id) => window.app._fpCatOn(id)", ports[2][1])
    assert link == {'copper': 'Cat6A', 'ft': 25, 'name': 'Cat6A 1'}
    # opened again it says which cable it is on, and Save changes nothing
    page.evaluate("([o, i]) => window.app._fpOpenAddFiber(o, i)", ports[2])
    assert 'Cat6A 1' in page.inner_text('#fp-modal-host [data-fp-q="cable"].on')
    ok(page)
    assert steps(page) == 3 and page.evaluate("(id) => window.app._fpCatOn(id)", ports[2][1]) == link
    undo(page)
    assert ports[2][1] not in links(page)
    assert page.errors == [] and ids


def test_a_right_click_and_the_side_panel_put_an_xd_on_cat(page):
    ids = rig.build(page, sx(SNAKE, {'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, links=[[0, 'p1', 1, [1, 2]]]))
    snake, tac = ids['cables']
    ports = outs(page)
    # its list has the snake, then the two new ones
    change(page, dot(ports[0][0]), 'Change fiber', 'Cat6A snake A')
    assert links(page) == {ports[0][1]: [snake, [1]]} and ends(page) == {} and steps(page) == 1
    # back on fiber: a pair again
    change(page, dot(ports[0][0]), 'Change fiber', 'TAC A')
    assert links(page) == {ports[0][1]: [tac, [1, 2]]} and steps(page) == 2
    menu(page, dot(ports[0][0]))
    page.locator('#fp-ctx .menu-option.menu-has-submenu', has_text='4 OPTs').first.hover()
    page.locator('#fp-ctx [data-fp-to="new-cat-snake"]').last.click()
    assert '4 channels.' in page.inner_text('#fp-modal-host')
    ok(page)
    made = page.evaluate("() => window.app.getFiberCables()[2].id")
    assert links(page) == {p[1]: [made, [i + 1]] for i, p in enumerate(ports)} and steps(page) == 3
    # the box in the side panel
    undo(page)
    page.mouse.click(*at(page, f'#fp-stage .fp-box[data-fp-id="{ports[1][1].split(":")[0]}"] .fp-sprite'))
    quiet(page)
    page.locator('#fp-inspector [data-fp-act="add-link"]', has_text='+ fiber or Cat').first.click()
    pick(page, 'cable', 'new-cat')
    ok(page)
    assert links(page)[ports[1][1]] == ['Cat6A', []] and page.errors == []


def test_patch_led_screen_offers_cat(page):
    rig.build(page, sx())
    assert page.evaluate(FEED_JS) == 1
    rig.open_tab(page)
    ports = outs(page)
    page.click('[data-fp-tool="patch-screen"]')
    text = page.inner_text('#fp-modal-host').lower()
    assert 'fiber or cat' in text and 'copper' not in text
    n = page.locator('#fp-modal-host .fp-prow:not(.done)').count()
    pick(page, 'pcable', 'new-cat-snake')
    # no signal to pick, and no location on the way
    assert not page.is_visible('#fp-modal-host [data-fp-q="signal"]') and not page.is_visible('#fp-modal-host [data-fp-q="via"]')
    page.fill('#fp-cat-ch', '1' if n > 1 else '2')
    hush(page)
    if n > 1:
        ok(page)
        assert f'{n} links need {n} channels, and that snake has 1.' in toast(page) and not closed(page)
        page.fill('#fp-cat-ch', str(n))
    ok(page)
    snake = page.evaluate("() => window.app.getFiberCables()[0].id")
    assert links(page) == {p[1]: [snake, [i + 1]] for i, p in enumerate(ports[:n])} and steps(page) == 1
    page.click('[data-fp-tool="patch-screen"]')
    assert 'patched · Cat6A snake A' in page.inner_text('#fp-modal-host')
    page.click('#fp-modal-host [data-fp-m="cancel"]')
    assert page.errors == []


# ── the drawing ─────────────────────────────────────────────────────────

WIRES_JS = """(id) => [...document.querySelectorAll(`#fp-stage .fp-svg-wires path[data-fp-link="${id}"]`)].map(p => ({
    cls: p.getAttribute('class'), own: p.getAttribute('stroke'), color: getComputedStyle(p).stroke }))"""


def test_cat_is_one_gray_wire_one_dot_and_no_duplex(page):
    """A processor half on Cat and half on fiber: only the Cat half loses the
    pair and the tag, and no port moves."""
    ids = rig.build(page, sx(SNAKE, {'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, links=[[2, 'p1', 1, [1, 2]]]))
    snake = ids['cables'][0]
    ports = outs(page)
    pair = {p: at(page, f'{dot(p)}.fp-dot-tx')[1] + at(page, f'{dot(p)}.fp-dot-rx')[1] for port in ports for p in port}
    assert tags(page) == ['Duplex'] * 4 and all(dots(page, p) == 2 for port in ports for p in port)
    page.evaluate("""async ([snake, a, b]) => { const app = window.app; const put = (id, body) => { const [x, k] = id.split(':'); return app.setFiberLink(app.fiberBoxById(x), k, body, 'Set Fiber Link'); };
        await put(a, {cable: snake, strands: [1]}); await put(b, {copper: 'Cat6A', ft: 25}); }""", [snake, ports[0][1], ports[1][1]])
    quiet(page)
    rig.redrawn(page)
    for out, box in ports[:2]:
        for p in (out, box):
            assert dots(page, p) == 1, p
            assert abs(at(page, dot(p))[1] * 2 - pair[p]) < 1.5, 'the dot stands where the pair stood'
            assert page.evaluate("(s) => getComputedStyle(document.querySelector(s)).backgroundColor", dot(p)) == 'rgb(200, 200, 200)'
        wires = page.evaluate(WIRES_JS, box)
        assert wires and all('fp-copper' in w['cls'] and w['own'] is None and w['color'] == 'rgb(200, 200, 200)' for w in wires), wires
    assert tags(page) == ['Duplex'] * 2
    for out, box in ports[2:]:
        assert dots(page, out) == 2 and dots(page, box) == 2
    fiber = page.evaluate(WIRES_JS, ports[2][1])
    assert {w['own'] for w in fiber} == {'#1F5FA8', '#F28020'}, 'the fiber keeps its strand colors'
    # the snake's own channels: gray, filled in use and a ring when free, by number
    look = page.evaluate("""(id) => [...document.querySelectorAll(`#fp-stage [data-fp-dot^="cab:${id}:"]`)].map(e => {
        const s = getComputedStyle(e); return [e.title, s.borderColor, s.backgroundColor]; })""", snake)
    g, ring = 'rgb(200, 200, 200)', 'rgb(27, 27, 27)'
    assert look == [['Cat6A snake A · Ch 1 (in use)', g, g]] * 2 + [['Cat6A snake A · Ch 2 (free)', g, ring]] * 2, look
    assert page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-ch')].map(e => e.textContent)") == ['Ch 1', 'Ch 1', 'Ch 2', 'Ch 2']
    # off Cat again, and on by Redo
    undo(page)
    assert dots(page, ports[1][0]) == 2 and tags(page) == ['Duplex'] * 3
    undo(page)
    assert dots(page, ports[0][0]) == 2 and dots(page, ports[0][1]) == 2 and tags(page) == ['Duplex'] * 4
    redo(page)
    assert dots(page, ports[0][0]) == 1 and tags(page) == ['Duplex'] * 3
    assert page.errors == []


@pytest.fixture
def font(page, request):
    """The plan's words in another font: each computer has its own, and
    some are much wider."""
    page.evaluate("(f) => { document.getElementById('fp-stage').style.fontFamily = f; }", request.param)
    yield request.param
    page.evaluate("() => { document.getElementById('fp-stage').style.fontFamily = ''; }")


@pytest.mark.parametrize('font', ['', 'Verdana, "DejaVu Sans"'], ids=['own', 'wide'], indirect=True)
@pytest.mark.parametrize('kind,n,name', [('Cat6A', 2, None), ('Cat5e', 12, None), ('Cat6', 4, 'A LONG NAME FOR THE SNAKE TO THE STAGE LEFT RACK')])
def test_the_kind_and_size_are_never_cut_off(page, font, kind, n, name):
    rig.build(page, sx({'kind': 'cat-snake', 'copper': kind, 'strands': n, 'ft': 90, **({'name': name} if name else {})}, links=[[0, 'p1', 0, [1]]]))
    got = page.evaluate("""() => { const b = document.querySelector('#fp-stage .fp-bubble.fp-snake'), s = [...b.querySelectorAll('span')].find(e => /channel/.test(e.textContent));
        const r = document.createRange(); r.selectNodeContents(s);
        const ch = [...document.querySelectorAll('#fp-stage .fp-ch')].map(e => { const q = document.createRange(); q.selectNodeContents(e); return q.getBoundingClientRect(); });
        // (every line of the box, its name and its route too, clear of the numbers)
        const lines = [...b.querySelectorAll('b, em, span')].flatMap(e => { const q = document.createRange(); q.selectNodeContents(e); return [...q.getClientRects()]; });
        return { words: s.textContent, cut: s.scrollWidth - s.clientWidth, out: lines.filter(t => t.top < b.getBoundingClientRect().top || t.bottom > b.getBoundingClientRect().bottom).length,
                 over: ch.filter(c => lines.some(t => c.left < t.right && c.right > t.left && c.top < t.bottom && c.bottom > t.top)).length }; }""")
    assert got == {'words': f'{kind} snake · {n} channel', 'cut': 0, 'out': 0, 'over': 0}, got
    assert page.errors == []


def test_the_side_panel_of_a_snake_lists_channels(page):
    ids = rig.build(page, sx(SNAKE, links=[[0, 'p1', 0, [1]]]))
    page.mouse.click(*at(page, bubble(ids['cables'][0])))
    quiet(page)
    text = panel(page)
    assert 'Selected Cat snake' in text and 'XD A X1' in text and 'free' in text
    low = text.lower()
    assert not [w for w in ('strand', 'duplex', 'bidi', 'barrel', 'blue', 'orange', 'copper', 'fiber') if w in low], text
    assert page.locator('#fp-inspector .fp-strand').count() == 0
    # its fields: length, channels, kind (the app's name follows it)
    page.fill('#fp-inspector [data-fp-cfield="ft"]', '250')
    page.keyboard.press('Tab')
    quiet(page)
    assert 'Cat6A runs 196.8 ft max at 10G' in panel(page)
    assert page.locator('#fp-stage .fp-bubble.fp-snake.fp-warn').get_attribute('title') == 'Cat6A runs 196.8 ft max at 10G'
    page.fill('#fp-inspector [data-fp-cfield="strands"]', '4')
    page.keyboard.press('Tab')
    quiet(page)
    page.select_option('#fp-inspector [data-fp-cfield="copper"]', 'Cat5e')
    quiet(page)
    assert cables(page) == [{'name': 'Cat5e snake A', 'kind': 'cat-snake', 'copper': 'Cat5e', 'strands': 4, 'ft': 250}]
    assert actions(page) == ['Edit Cat Snake'] * 3
    # the processor's and the box's panels call the Cat link neither
    page.mouse.click(*at(page, '#fp-stage .fp-proc .fp-sprite'))
    quiet(page)
    assert 'Cat5e snake A · Ch 1' in panel(page)
    page.mouse.click(*at(page, f'#fp-stage .fp-box[data-fp-id="{ids["boxes"][0]["id"]}"] .fp-sprite'))
    quiet(page)
    assert 'Cat5e snake A · Ch 1' in panel(page) and 'Duplex' not in panel(page)
    assert page.errors == []


# ── a Cat cable of its own ──────────────────────────────────────────────

def test_a_cat_cable_reads_on_its_wire_and_goes_by_delete(page):
    rig.build(page, sx())
    ports = outs(page)
    drag(page, dot(ports[0][0]), dot(ports[0][1]))
    pick(page, 'cable', 'new-cat')
    ok(page)
    tag = '#fp-stage .fp-cat-tag'
    assert page.inner_text(tag) == 'Cat6A 1 · no length' and 'fp-warn' in page.get_attribute(tag, 'class')
    page.click(tag)
    quiet(page)
    assert 'Selected Cat cable' in panel(page)
    page.fill('#fp-inspector [data-fp-catfield="ft"]', '25')
    page.keyboard.press('Tab')
    quiet(page)
    assert page.inner_text(tag) == "Cat6A 1 · 25'" and 'fp-warn' not in page.get_attribute(tag, 'class')
    page.select_option('#fp-inspector [data-fp-catfield="copper"]', 'Cat5e')
    quiet(page)
    assert page.inner_text(tag) == "Cat5e 1 · 25'", "the app's name follows the kind"
    page.fill('#fp-inspector [data-fp-catfield="name"]', 'SR DROP')
    page.keyboard.press('Tab')
    quiet(page)
    assert page.inner_text(tag) == "SR DROP (Cat5e) · 25'"
    page.fill('#fp-inspector [data-fp-catfield="ft"]', '120')
    page.keyboard.press('Tab')
    quiet(page)
    assert 'Cat5e runs 98.4 ft max at 10G' in panel(page) and page.get_attribute(tag, 'title') == 'Cat5e runs 98.4 ft max at 10G'
    assert actions(page)[1:] == ['Edit Cat Cable'] * 4
    # by its output, where no fiber's box is over it
    x, y = at(page, tag)
    assert page.evaluate("([x, y]) => document.elementFromPoint(x, y).className", [x, y]).startswith('fp-cat-tag')
    # a right-click offers its Delete and no unpatch
    for sel in (tag, dot(ports[0][0]), dot(ports[0][1])):
        page.mouse.click(*at(page, sel), button='right')
        assert page.evaluate("() => [...document.querySelectorAll('#fp-ctx [data-m]')].map(e => e.textContent)") == ['Delete SR DROP'], sel
        page.keyboard.press('Escape')
    at_step = steps(page)
    # Delete, by the key and by the panel's button
    page.click(tag)
    quiet(page)
    page.keyboard.press('Delete')
    quiet(page)
    assert links(page) == {} and 'SR DROP deleted. Undo brings it back.' in toast(page) and steps(page) == at_step + 1
    undo(page)
    assert links(page) == {ports[0][1]: ['Cat5e', []]}
    page.click(tag)
    quiet(page)
    page.click('#fp-inspector [data-fp-act="delete-cat"]')
    quiet(page)
    assert links(page) == {} and page.locator(tag).count() == 0 and page.errors == []


def test_a_cat_cable_moves_onto_a_snake_whole(page):
    """Its two ends are one cable: dropped on a snake, the link goes there
    with Auto patch off too, and Undo puts the cable back."""
    ids = rig.build(page, sx(SNAKE))
    ports = outs(page)
    page.evaluate("(id) => { const [b, k] = id.split(':'); return window.app.setFiberLink(window.app.fiberBoxById(b), k, { copper: 'Cat6A', ft: 25 }, 'Set Cat Cable'); }", ports[0][1])
    quiet(page)
    rig.redrawn(page)
    drag(page, dot(ports[0][0]), bubble(ids['cables'][0]))
    assert links(page) == {ports[0][1]: [ids['cables'][0], [1]]} and ends(page) == {} and steps(page) == 2
    undo(page)
    assert links(page) == {ports[0][1]: ['Cat6A', []]} and page.errors == []


def test_unpatching_leaves_the_snake(page):
    ids = rig.build(page, sx(SNAKE, links=[[0, 'p1', 0, [1]], [1, 'p1', 0, [2]]]))
    c = ids['cables'][0]
    ports = outs(page)
    page.mouse.click(*at(page, strand(c, 1, 'r')), button='right')
    assert page.evaluate("() => [...document.querySelectorAll('#fp-ctx [data-m]')].map(e => e.textContent)") == ['Unpatch this channel', 'Delete Cat6A snake A']
    page.click('#fp-ctx [data-m="run"]')
    quiet(page)
    assert links(page) == {ports[1][1]: [c, [2]]} and len(cables(page)) == 1
    page.mouse.click(*at(page, bubble(c)), button='right')
    page.click('#fp-ctx [data-m="fiber"]')
    quiet(page)
    assert links(page) == {} and len(cables(page)) == 1 and steps(page) == 2
    assert page.locator('#fp-stage .fp-bubble.fp-snake').count() == 1
    page.mouse.click(*at(page, bubble(c)))
    quiet(page)
    page.keyboard.press('Delete')
    quiet(page)
    assert cables(page) == [] and actions(page)[-1] == 'Delete Cat Snake'
    undo(page)
    assert len(cables(page)) == 1 and page.errors == []


# ── what never applies ──────────────────────────────────────────────────

def test_no_barrel_joins_cat(page):
    ids = rig.build(page, sx(SNAKE, {'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, beaches=['Truss'], links=[[0, 'p1', 0, [1]]]))
    snake, tac = ids['cables']
    ports = outs(page)
    truss = f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'
    if not page.locator(truss).count():
        truss = f'#fp-stage [data-fp-zone="{ids["beaches"][0]}"]'
    was = rig.show(page)
    hush(page)
    drag(page, strand(snake, 2, 'r'), truss)
    assert 'Cat6A snake A is a Cat snake. A barrel joins fiber.' in toast(page)
    for start in (dot(ports[0][0]), dot(ports[0][1])):
        hush(page)
        drag(page, start, truss)
        assert 'Cat6A snake A runs straight to the box. A barrel at a location joins fiber.' in toast(page), toast(page)
    assert rig.show(page) == was and steps(page) == 0
    # an open barrel is not let go on one either
    drag(page, dot(ports[1][0]), bubble(tac))
    drag(page, strand(tac, 1, 'r'), truss)
    bars = page.evaluate("() => window.app.project.fiberPlan.barrels")
    assert len(bars) == 1 and bars[0]['to'] is None
    hush(page)
    drag(page, dot(f'barr:{bars[0]["id"]}:0'), bubble(snake))
    assert 'Cat6A snake A is a Cat snake. A barrel joins fiber.' in toast(page)
    assert page.evaluate("() => window.app.project.fiberPlan.barrels") == bars
    # the server says the same
    got = page.evaluate("""([snake, tac, out]) => Promise.all([
        {barrels: [{id: 'x', from: snake, to: tac}]}, {barrels: [{id: 'x', from: tac, to: snake}]}, {ends: [{out, cable: snake, strands: [1, 2]}]}]
        .map(b => fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b)}).then(r => r.json()).then(d => d.error)))""",
                        [snake, tac, ports[2][0]])
    assert got == ['Cat6A snake A is a Cat snake. A barrel joins fiber.'] * 2 + ['Cat6A snake A is a Cat snake: an output takes one channel of it.']
    assert page.errors == []


def test_a_locked_screens_box_keeps_its_cable(page):
    ids = rig.build(page, sx(SNAKE, {'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, links=[[0, 'p1', 0, [1]]]))
    snake = ids['cables'][0]
    ports = outs(page)
    page.evaluate("(id) => { const [b, k] = id.split(':'); return window.app.setFiberLink(window.app.fiberBoxById(b), k, { copper: 'Cat6A', ft: 25 }, 'Set Cat Cable'); }", ports[1][1])
    assert page.evaluate(FEED_JS) == 1
    held = page.evaluate("""async () => { const a = window.app, l = a.project.layers.find(x => x.name === 'FEED MAIN');
        await fetch(`/api/layer/${l.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})}); l.locked = true;
        a.resetHistory('Fiber Plan test'); return a._fpModel().boxes.filter(b => b.layers.some(x => x.id === l.id)).map(b => b.id); }""")
    rig.open_tab(page)
    was = links(page)
    mine = [p for p in ports if p[1].split(':')[0] in held]
    assert mine
    said = 'FEED MAIN is locked. Unlock it to change it.'
    for out, box in mine:
        hush(page)
        drag(page, dot(out), bubble(ids['cables'][1]))
        assert said in toast(page), (out, toast(page))
    if ports[1] in mine:
        hush(page)
        page.click('#fp-stage .fp-cat-tag')
        quiet(page)
        page.keyboard.press('Delete')
        quiet(page)
        assert said in toast(page)
        hush(page)
        page.fill('#fp-inspector [data-fp-catfield="ft"]', '40')
        page.keyboard.press('Tab')
        quiet(page)
        assert said in toast(page)
    if ports[0] in mine:
        hush(page)
        page.mouse.click(*at(page, bubble(snake)))
        quiet(page)
        page.fill('#fp-inspector [data-fp-cfield="ft"]', '90')
        page.keyboard.press('Tab')
        quiet(page)
        assert said in toast(page) and cables(page)[0]['ft'] == 150
    assert links(page) == was and steps(page) == 0 and page.errors == []


# ── the rest of the app reads it ────────────────────────────────────────

READS_JS = """() => { const app = window.app; app._circuitTailCache = null;
    const page = app.binderCatSnakePage();
    return JSON.parse(JSON.stringify({
        cables: app.project.fiberCables, plan: (app.project.fiberPlan || {}).ends || [],
        links: app._processorsResolved.flatMap(p => p.slots.flatMap(s => ((s.card || {}).cvts || []).map(b => b.fiberLinks || null))),
        pull: app.buildPullList().totals.filter(r => /Cat/.test(r.type)).map(r => [r.type, r.length, r.qty, r.label, r.notes]),
        maps: app._bStrandMaps(app._processorsResolved[0]).map(m => [m.title, m.rows.map(r => r.cells)]),
        page: page && [page.cables, page.procs.map(p => p.links)],
        words: app._processorsResolved.flatMap(p => p.slots.flatMap(s => ((s.card || {}).cvts || []).map(b => app.fiberLinkSummary(b)))),
    })); }"""


def test_what_the_tab_makes_is_what_the_data_tab_makes(page):
    ids = rig.build(page, sx())
    assert page.evaluate(FEED_JS) == 1
    ports = outs(page)
    page.evaluate("""async ([a, b, c]) => { const app = window.app; const at = (id) => id.split(':');
        await app.createFiberCable({kind: 'cat-snake', copper: 'Cat6A', strands: 2, ft: 150, link: {boxId: at(a)[0], key: at(a)[1]}}, 'New Cat Snake');
        await app.setFiberLink(app.fiberBoxById(at(b)[0]), at(b)[1], {cable: app.getFiberCables()[0].id});
        await app.setFiberLink(app.fiberBoxById(at(c)[0]), at(c)[1], {copper: 'Cat6A', ft: 25}); }""", [p[1] for p in ports[:3]])
    quiet(page)
    want = page.evaluate(READS_JS)
    assert ['Cat6A snake · 2 channel', "150'", 1, 'Cat6A snake A', ''] in want['pull'], want['pull']
    # the same by hand on the tab
    rig.build(page, sx())
    assert page.evaluate(FEED_JS) == 1
    rig.open_tab(page)
    ports = outs(page)
    page.click('[data-fp-tool="cat-snake"]')
    placeholder(page, 'Cat6A snake A')
    page.fill('#fp-cat-ft', '150')
    ok(page)
    c = page.evaluate("() => window.app.getFiberCables()[0].id")
    drag(page, dot(ports[0][0]), bubble(c))
    drag(page, strand(c, 1, 'r'), dot(ports[0][1]))
    drag(page, dot(ports[1][0]), bubble(c), dot(ports[1][1]))
    drag(page, dot(ports[2][0]), *around(page, dot(ports[2][0]), dot(ports[2][1])))
    pick(page, 'cable', 'new-cat')
    page.fill('#fp-cat-ft', '25')
    ok(page)
    got = page.evaluate(READS_JS)

    def plain(r):
        text = repr(r)
        for i, x in enumerate(sorted({v for ln in r['links'] if ln for v in [(ln.get('p1') or {}).get('cable')] if v})):
            text = text.replace(repr(x), f'CABLE{i}')
        return text
    assert plain({k: v for k, v in got.items() if k != 'cables'}) == plain({k: v for k, v in want.items() if k != 'cables'})
    strip = lambda r: [{k: v for k, v in x.items() if k != 'id'} for x in r['cables']]  # noqa: E731
    assert strip(got) == strip(want) and ids
    # saved and opened again it is the same show, drawn the same
    before = page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-copper')].map(p => p.getAttribute('d'))")
    page.evaluate("async () => { const p = await fetch('/api/project').then(r => r.json()); await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(p)}); }")
    open_app(page)
    rig.open_tab(page)
    assert page.evaluate(READS_JS) == got
    assert page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-copper')].map(p => p.getAttribute('d'))") == before
    assert page.errors == []


def test_the_run_sheet_draws_cat_gray(page):
    """Where the show has a barrel the tab's drawing prints: Cat in gray,
    one wire a link, its kind and its cable's name in words, and nothing
    struck through."""
    ids = rig.build(page, sx(SNAKE, {'kind': 'tac', 'strands': 12, 'name': 'HOME'}, {'kind': 'tac', 'strands': 4, 'name': 'TAC A'}, beaches=['Truss'],
                              links=[[0, 'p1', 0, [1]], [3, 'p1', 2, [1, 2]]]))
    ports = outs(page)
    page.evaluate("(id) => { const [b, k] = id.split(':'); return window.app.setFiberLink(window.app.fiberBoxById(b), k, { copper: 'Cat6A', ft: 25 }, 'Set Cat Cable'); }", ports[1][1])
    page.evaluate("([h, t, b]) => window.app._fpSaveBarrels([{id: 'bar1', from: h, to: t, beachId: b, fromStrands: [1, 2, 3, 4]}], 'Add Barrel')", [ids['cables'][1], ids['cables'][2], ids['beaches'][0]])
    quiet(page)
    assert page.evaluate(FEED_JS) == 1
    page.evaluate("async () => { await window.app._fpLoadManifest(); await window.app._fpPreloadSprites(); }")
    pages = page.evaluate(PAGES_JS, _opts())
    sheet = next(p for p in pages if p['fiber']['page'] == 'run-sheet')
    words = [str(o['text']) for o in sheet['ops'] if o['op'] == 'text']
    assert 'Cat6A snake · 2 channel' in words and 'Cat6A snake A' in words and "Cat6A 1 · 25'" in words, words
    assert 'A Cat cable or snake is gray.' in sheet['bubble']['note']
    colors = [str(o.get('stroke') or o.get('color') or '').lower() for o in sheet['ops'] if o['op'] != 'text']
    # one wire from the output to the snake, one on to the box, one for the
    # single cable: Cat's gray and no strand color of its own
    assert colors.count(GRAY) >= 3, sorted(set(colors))
    run = next(p for p in pages if p['fiber']['page'] == 'barrel-run')
    assert GRAY not in [str(o.get('stroke') or o.get('color') or '').lower() for o in run['ops']]
    runs = [p for p in page.evaluate(RULE_JS, [_opts()]) if p['kind'] == 'fiber' and 'run' in p['title'].lower()]
    assert not _struck(runs), _struck(runs)[:6]
    assert page.errors == []


# ── a real show ─────────────────────────────────────────────────────────

SHOW = private_fixture('live-show-k.json')


@pytest.mark.skipif(bool(private_fixture_missing(SHOW)), reason=str(private_fixture_missing(SHOW)))
def test_a_real_show_on_snakes_opens_clean(page):
    rig.load(page, SHOW)
    snakes = [c for c in cables(page) if c['kind'] == 'cat-snake']
    on = {k for k, v in links(page).items() if v[0] in page.evaluate("() => window.app.getFiberCables().filter(c => c.kind === 'cat-snake').map(c => c.id)")}
    assert snakes and on
    for port, box in outs(page):
        if box in on:
            assert dots(page, port) == 1 and dots(page, box) == 1, box
    cut = page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-bubble.fp-snake span')].filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent)")
    assert cut == [] and page.errors == []

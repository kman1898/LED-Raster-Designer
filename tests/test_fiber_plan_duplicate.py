"""Duplicate, Copy and Paste on the Fiber Plan are the fibers'.

A fiber moved there and then the Duplicate key made a copy of a screen: the
one picked on another tab, which the plan shows nowhere as picked.

* Duplicate (its key, Edit > Duplicate, a fiber's right-click) copies the
  fiber picked, or every one picked, as the cable it is: its type, strands,
  ends, length, how its strands read. Nothing of what the original is used
  for comes along: no link, output or barrel, no bad strand, no strand name.
* It is named the way the original was: the type's next name, or the next
  number on a typed one. It stands under its original, nothing else moves,
  and it is one undo step.
* Copy and Paste do the same from what was copied.
* With no fiber picked they say what to do, and no key and no Edit item
  changes a screen from this tab.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_duplicate.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import processor_catalog as catalog  # noqa: E402
import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app  # noqa: E402
from fiber_plan_rig import SX40, at, bubble, dot, ends, hush, links, outs, quiet, redo, steps, toast, undo  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


WALL_JS = """async ([name, card]) => {
    const app = window.app;
    const made = await fetch('/api/layer/add', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name, columns: 4, rows: 3, cabinet_width: 200, cabinet_height: 200})}).then(r => r.json());
    app.project = await fetch('/api/project').then(r => r.json());
    if (card) {
        await app.refreshProcessors();
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(made.id), cardId: card}, null, 'Fill Ports In Order');
        app.project = await fetch('/api/project').then(r => r.json());
    }
    app.dedupeProjectLayers('fiber_plan_duplicate');
    await app.refreshPortAssignment();
    const layer = app.project.layers.find(l => l.id === made.id);
    app.selectLayer(layer);
    app.renderLayers();
    app.resetHistory('Initial State');
    return layer.id;
}"""

TAC = {'kind': 'tac', 'strands': 4, 'name': 'TAC A', 'ft': 250}


def show(page, cables=(TAC,), fed=False, **kw):
    """One processor, its boxes and these fibers, with a screen of the show
    picked on Pixel Map before the plan opens; `fed`: on the processor's
    ports, so the plan draws it."""
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': SX40}], 'cables': list(cables), **kw}, tab=False)
    card = page.evaluate("() => window.app._processorsResolved[0].slots.find(s => s && s.card).card.id") if fed else None
    ids['wall'] = page.evaluate(WALL_JS, ['WALL', card])
    page.evaluate("() => { if (window.app._fp) window.app._fp.clip = null; }")
    rig.open_tab(page)
    hush(page)
    return ids


def cables(page):
    """The show's fibers as the server holds them."""
    return page.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.fiberCables || [])")


def screens(page):
    """Every screen the server holds, whole."""
    return page.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.layers)")


def places(page):
    """{unit: [x, y]} of everything drawn, plan px."""
    return page.evaluate("""() => { const a = window.app; return Object.fromEntries(
        a._fpUnits().map(u => [u.key, [Math.round(u.rect.x), Math.round(u.rect.y)]])); }""")


def rects(page):
    return page.evaluate("() => Object.fromEntries(window.app._fpUnits().map(u => [u.key, u.rect]))")


def picked(page):
    return page.evaluate("""() => { const st = window.app._fp;
        return [...new Set([...[...st.multi].filter(k => k.startsWith('cab:')).map(k => k.slice(4)),
                            ...(st.selected && st.selected.kind === 'cable' ? [st.selected.id] : [])])]; }""")


def pick(page, *ids):
    """A click on one fiber, or a Shift-click on each of several."""
    page.keyboard.press('Escape')
    if len(ids) == 1:
        page.mouse.click(*at(page, bubble(ids[0])))
    else:
        page.keyboard.down('Shift')
        for c in ids:
            page.mouse.click(*at(page, bubble(c)))
        page.keyboard.up('Shift')
    quiet(page)
    assert sorted(picked(page)) == sorted(ids)


def key(page, keys):
    page.keyboard.press(keys)
    page.wait_for_timeout(150)
    quiet(page)


def edit(page, action):
    page.click('[data-menu="edit"]')
    page.click(f'#menu-edit [data-action="{action}"]')
    page.wait_for_timeout(150)
    quiet(page)


def menu(page, cable):
    page.mouse.click(*at(page, bubble(cable)), button='right')
    page.wait_for_selector('#fp-ctx')
    return page.evaluate("() => [...document.querySelectorAll('#fp-ctx [data-m]')].map(e => e.textContent)")


def right_click(page, cable):
    menu(page, cable)
    page.click('#fp-ctx [data-m="duplicate"]')
    page.wait_for_timeout(150)
    quiet(page)


def key_way(page, cable):
    pick(page, cable)
    key(page, 'Control+j')


def edit_way(page, cable):
    pick(page, cable)
    edit(page, 'duplicate')


@pytest.mark.parametrize('way', [key_way, edit_way, right_click], ids=['key', 'edit', 'right-click'])
def test_duplicate_copies_the_fiber_and_no_screen(page, way):
    ids = show(page, links=[[0, 'p1', 0, [1, 2]]])
    a = ids['cables'][0]
    was, walls, at_step, on = places(page), screens(page), steps(page), links(page)
    way(page, a)
    got = cables(page)
    assert screens(page) == walls
    assert [c['name'] for c in got] == ['TAC A', 'TAC B'], got
    new = got[1]
    assert {k: new.get(k) for k in ('kind', 'strands', 'connector', 'ft', 'labels', 'subunits')} == {
        'kind': 'tac', 'strands': 4, 'connector': 'LC duplex', 'ft': 250, 'labels': 'colors', 'subunits': False}
    # nothing on it, the original as it was
    assert links(page) == on and ends(page) == {}
    # picked, every strand there to drag from
    assert picked(page) == [new['id']]
    assert page.locator(f'#fp-stage [data-fp-dot^="cab:{new["id"]}:l:"]').count() == 4
    assert 'TAC B added.' in toast(page)
    # under the original, and nothing else moved
    now = places(page)
    assert {k: now[k] for k in was} == was
    r = rects(page)
    old, mine = r[f'cab:{a}'], r[f'cab:{new["id"]}']
    assert mine['x'] == old['x'] and old['y'] + old['h'] < mine['y'] < old['y'] + old['h'] + 60
    # one step
    assert steps(page) == at_step + 1
    undo(page)
    assert [c['name'] for c in cables(page)] == ['TAC A'] and places(page) == was
    redo(page)
    assert [c['name'] for c in cables(page)] == ['TAC A', 'TAC B'] and places(page) == now
    assert page.errors == []


def test_what_a_copy_keeps_and_what_it_leaves(page):
    """Every type of cable: all that says what it is, none of its use."""
    ids = show(page, [
        {'kind': 'tac', 'strands': 12, 'name': 'SR TRUNK', 'ft': 200, 'connector': 'ST', 'duplex': True, 'labels': 'numbers', 'subunits': True},
        {'kind': 'mtp', 'strands': 24, 'name': 'MTP A', 'ft': 100, 'polarity': 'B'},
        {'kind': 'opticalcon-duo', 'name': 'DUO 1', 'ft': 50},
        {'kind': 'opticalcon-quad', 'name': 'QUAD 4', 'ft': 75, 'mode': 'multi'},
        {'kind': 'cat-snake', 'copper': 'Cat5e', 'strands': 4, 'name': 'Cat5e snake A', 'ft': 60},
    ])
    page.evaluate("""async ([tac, mtp]) => {
        const send = async (url, method, body) => { const r = await fetch(url, {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}); if (!r.ok) throw new Error(url); };
        await send(`/api/fiber-cables/${tac}`, 'PUT', {strandName: {strand: 3, name: 'SPARE'}});
        await send(`/api/fiber-cables/${tac}/strands/5`, 'PUT', {bad: true});
        await send(`/api/fiber-cables/${mtp}`, 'PUT', {breakouts: {processor: 'opticalCON DUO', box: 'ST'}});
        const a = window.app;
        a.project = await fetch('/api/project').then(r => r.json());
        a.resetHistory('Initial State');
    }""", ids['cables'][:2])
    rig.redrawn(page)
    before = {c['id']: c for c in cables(page)}
    assert before[ids['cables'][3]]['mode'] == 'multi'
    assert before[ids['cables'][0]]['badStrands'] == [5] and before[ids['cables'][0]]['strandNames'] == {'3': 'SPARE'}
    names = []
    for cid in ids['cables']:
        page.evaluate("() => window.app._fpFit()")
        pick(page, cid)
        key(page, 'Control+j')
        new = cables(page)[-1]
        names.append(new['name'])
        old = dict(before[cid])
        same = {k: v for k, v in old.items() if k not in ('id', 'name', 'badStrands', 'strandNames')}
        assert {k: new.get(k) for k in same} == same, (old, new)
        assert not new.get('badStrands') and not new.get('strandNames'), new
    assert names == ['SR TRUNK 1', 'MTP B', 'DUO 2', 'QUAD 1', 'Cat5e snake B'], names
    # the originals untouched
    assert {c['id']: c for c in cables(page) if c['id'] in before} == before
    assert page.errors == []


def test_several_picked_are_copied_together(page):
    ids = show(page, [TAC, {**TAC, 'name': 'STAGE 7'}, {**TAC, 'name': 'TAC B', 'ft': 200}])
    a, b, c = ids['cables']
    was, at_step = places(page), steps(page)
    pick(page, a, b)
    key(page, 'Control+j')
    got = cables(page)
    assert [x['name'] for x in got] == ['TAC A', 'STAGE 7', 'TAC B', 'TAC C', 'STAGE 8']
    assert sorted(picked(page)) == sorted(x['id'] for x in got[3:])
    assert '2 copies added.' in toast(page) and steps(page) == at_step + 1
    now = places(page)
    assert {k: now[k] for k in was} == was
    # clear of everything, each other too
    r = [v for k, v in rects(page).items() if k.startswith('cab:')]
    for i, p in enumerate(r):
        for q in r[i + 1:]:
            assert p['x'] + p['w'] <= q['x'] or q['x'] + q['w'] <= p['x'] or p['y'] + p['h'] <= q['y'] or q['y'] + q['h'] <= p['y'], (p, q)
    undo(page)
    assert len(cables(page)) == 3
    # a right-click on one of those picked takes them all, on another only it
    pick(page, a, b)
    assert 'Duplicate (2 cables)' in menu(page, a)
    page.keyboard.press('Escape')
    pick(page, a, b)
    assert 'Duplicate' in menu(page, c)
    page.click('#fp-ctx [data-m="duplicate"]')
    page.wait_for_timeout(150)
    quiet(page)
    got = cables(page)
    assert [x['name'] for x in got] == ['TAC A', 'STAGE 7', 'TAC B', 'TAC C'] and got[3]['ft'] == 200
    assert page.errors == []


def test_again_and_again(page):
    """The key pressed three times quickly: three fibers, three steps; held
    down, one."""
    ids = show(page)
    at_step = steps(page)
    pick(page, ids['cables'][0])
    for _ in range(3):
        page.keyboard.press('Control+j')
    page.wait_for_function("() => window.app.getFiberCables().length === 4")
    quiet(page)
    assert [c['name'] for c in cables(page)] == ['TAC A', 'TAC B', 'TAC C', 'TAC D'] and steps(page) == at_step + 3
    page.keyboard.down('Control')
    for _ in range(4):
        page.keyboard.down('j')
    page.keyboard.up('j')
    page.keyboard.up('Control')
    page.wait_for_timeout(500)
    quiet(page)
    assert len(cables(page)) == 5 and page.errors == []


def test_with_no_fiber_picked_nothing_is_copied(page):
    ids = show(page)
    walls, fibers, at_step = screens(page), cables(page), steps(page)
    assert page.evaluate("() => window.app.currentLayer && window.app.currentLayer.name") == 'WALL'
    proc = f'#fp-stage [data-fp-kind="proc"][data-fp-id="{ids["procs"][0]["id"]}"]'
    for spot in (None, proc):
        page.keyboard.press('Escape')
        if spot:
            page.mouse.click(*at(page, spot))
            quiet(page)
        for act, keys, words in (('duplicate', 'Control+j', 'Click a fiber first, then duplicate it.'),
                                 ('copy', 'Control+c', 'Click a fiber first, then copy it.')):
            for how in (lambda: key(page, keys), lambda: edit(page, act)):
                hush(page)
                how()
                assert words in toast(page), (spot, act)
    assert screens(page) == walls and cables(page) == fibers and steps(page) == at_step
    assert page.errors == []


def test_copy_and_paste(page):
    ids = show(page, [TAC, {**TAC, 'name': 'STAGE LEFT', 'ft': 100}])
    a, b = ids['cables']
    # a screen copied on Pixel Map is never pasted from here
    page.click('[data-mode="pixel-map"]')
    page.keyboard.press('Control+c')
    page.click('[data-mode="fiber-plan"]')
    quiet(page)
    rig.redrawn(page)
    walls, at_step = screens(page), steps(page)
    for how in (lambda: key(page, 'Control+v'), lambda: edit(page, 'paste')):
        hush(page)
        how()
        assert 'Copy a fiber first, then paste it.' in toast(page)
    assert screens(page) == walls and steps(page) == at_step
    pick(page, a, b)
    key(page, 'Control+c')
    assert steps(page) == at_step and len(cables(page)) == 2
    page.keyboard.press('Escape')
    key(page, 'Control+v')
    assert [(c['name'], c['ft']) for c in cables(page)[2:]] == [('TAC B', 250), ('STAGE LEFT 1', 100)]
    assert steps(page) == at_step + 1
    # what was copied is still there with its fiber gone
    pick(page, a)
    edit(page, 'copy')
    page.keyboard.press('Delete')
    quiet(page)
    edit(page, 'paste')
    assert cables(page)[-1]['name'] == 'TAC A' and screens(page) == walls
    # into a show in the other unit, without its length
    page.evaluate("() => { window.app._fp.clip.unit = 'm'; }")
    key(page, 'Control+v')
    assert cables(page)[-1]['name'] == 'TAC C' and cables(page)[-1].get('ft') is None
    # and the screen copied before still pastes where screens are
    page.click('[data-mode="pixel-map"]')
    page.keyboard.press('Control+v')
    page.wait_for_function("(n) => window.app.project.layers.length === n", arg=len(walls) + 1)
    assert page.errors == []


def test_a_field_keeps_its_own_copy_and_paste(page):
    ids = show(page)
    pick(page, ids['cables'][0])
    page.click('#fp-inspector [data-fp-cfield="name"]')
    for keys in ('Control+c', 'Control+v', 'Control+j'):
        page.keyboard.press(keys)
    page.wait_for_timeout(200)
    assert len(cables(page)) == 1 and page.errors == []


def test_no_key_changes_a_screen_from_the_plan(page):
    """A screen whose ports are drawn by hand, picked on Data: the arrow
    keys drew its next cabinet from the Fiber Plan, where nothing showed."""
    ids = show(page, fed=True)
    page.evaluate("""async (id) => { const a = window.app, l = a.project.layers.find(x => x.id === id);
        a.selectLayer(l);
        l.flowPattern = 'custom'; l.customPortIndex = 1; l.customPortPaths = {1: [{row: 0, col: 0}]};
        await fetch(`/api/layer/${id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({flowPattern: 'custom', customPortIndex: 1, customPortPaths: l.customPortPaths})}).then(r => r.json());
        a.resetHistory('Initial State'); }""", ids['wall'])
    quiet(page)
    local = "() => JSON.stringify(window.app.project.layers.map(l => [l.id, l.name, l.offset_x, l.offset_y, l.customPortPaths, l.powerCustomPaths, l.group_id || null, (l.panels || []).length]))"
    was, at_step = page.evaluate(local), steps(page)
    assert '"col":0' in was
    page.mouse.click(*at(page, bubble(ids['cables'][0])))
    page.keyboard.press('Escape')
    for keys in ('ArrowRight', 'ArrowDown', 'Shift+ArrowRight', 'Alt+ArrowRight', 'Tab', 'Shift+Tab', 'BracketRight', 'Delete', 'Backspace',
                 'Enter', 'Control+j', 'Control+c', 'Control+v'):
        key(page, keys)
        assert page.evaluate(local) == was, keys
        assert steps(page) == at_step, keys
    for act in ('copy', 'paste', 'duplicate', 'next-port', 'prev-port'):
        edit(page, act)
        assert page.evaluate(local) == was, act
        assert steps(page) == at_step, act
    assert steps(page) == at_step
    # the screen picked on the plan itself
    page.mouse.click(*at(page, f'#fp-stage [data-fp-kind="screen"][data-fp-id="{ids["wall"]}"]'))
    quiet(page)
    assert page.evaluate("() => window.app._fp.selected.kind") == 'screen'
    for keys in ('Control+j', 'Control+c', 'Control+v', 'Delete', 'ArrowRight'):
        key(page, keys)
        assert page.evaluate(local) == was, keys
        assert steps(page) == at_step, keys
    assert page.errors == []


def test_a_right_click_beside_the_plan_offers_no_screen(page):
    """The plan's panel and toolbar opened the screens' own menu, Delete
    Screen and all, for the screen picked on another tab."""
    ids = show(page)
    pick(page, ids['cables'][0])
    for sel in ('#fp-inspector', '#fp-toolbar'):
        box = page.locator(sel).bounding_box()
        page.mouse.click(box['x'] + 6, box['y'] + 6, button='right')
        page.wait_for_timeout(80)
        assert page.evaluate("() => getComputedStyle(document.getElementById('context-menu')).display") == 'none', sel
    assert page.errors == []


def test_a_new_cable_like_another():
    """The server's half: a copy is named after the one it was made from."""
    show_ = {'fiberCables': [{'id': 'f1', 'kind': 'tac', 'name': 'TAC A', 'strands': 4}, {'id': 'f2', 'kind': 'tac', 'name': 'Truss 2', 'strands': 4},
                             {'id': 'f3', 'kind': 'tac', 'name': 'TRUSS 3', 'strands': 4}]}
    name = lambda n, kind='tac', copper=None: catalog.fiber_copy_name(show_, kind, n, copper)  # noqa: E731
    assert name('TAC A') == 'TAC B' and name('') == 'TAC B' and name('MTP A', 'mtp') == 'MTP A'
    assert name('Truss 2') == 'Truss 4' and name('SR') == 'SR 1'
    assert name('Cat6A snake A', 'cat-snake', 'Cat6A') == 'Cat6A snake A' and name('Drop', 'cat-snake', 'Cat6A') == 'Drop 1'
    assert catalog.check_fiber_cable({'kind': 'tac', 'strands': 4, 'mode': 'fast'}) and catalog.check_fiber_cable({'kind': 'tac', 'strands': 4, 'copyOf': 3})
    assert catalog.check_fiber_cable({'kind': 'tac', 'strands': 4, 'breakouts': {'box': 'ST'}})
    assert catalog.check_fiber_cable({'kind': 'mtp', 'strands': 24, 'mode': 'single', 'breakouts': {'box': 'ST'}, 'copyOf': 'MTP A'}) is None

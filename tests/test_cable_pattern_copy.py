"""Copy cable pattern from <screen> on the Data and Power right-click menus
(owner, 2026-12-23; app-cable-copy.js).

  * The item shows only on a screen another screen in the project is
    IDENTICAL to: the same columns and rows, cabinet size, half edges and
    hidden / blank / half-tile cabinets. A screen with no twin has no item.
  * One twin reads "Copy cable pattern from <name>"; several are a list
    under "Copy cable pattern from", one row per twin.
  * Each tab copies only its own cabling: Data takes the pattern, drawn
    port runs and port numbering; Power the circuit side. Not the other
    tab's, not the colors, the processor or the feeds.
  * It is one undo step, a locked screen stays as it is, and the item is
    not offered on any other tab.

Real right-clicks and clicks throughout.
"""

import pytest

from conftest import open_app
from test_box_power_runs import POINT_JS, QUIET, SHOW_JS, ROWS_JS, col


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    context.add_init_script(QUIET)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg, errors
    context.close()


RUNS = [col(0, 4), col(1, 4), col(2, 4)]


def show(pg, twins=1, **o):
    """SRC (3 x 4, three drawn power circuits) and `twins` screens the same
    size and layout, then BIG (4 x 4) and HOLE (3 x 4, one cabinet
    hidden): the two that are not twins of anything."""
    screens = [{'name': 'SRC', 'cols': 3, 'rows': 4, 'x': 0, 'y': 0, 'paths': RUNS}]
    for i in range(twins):
        screens.append({'name': f'TWIN{i + 1}', 'cols': 3, 'rows': 4, 'x': 1000 * (i + 1), 'y': 0, 'flow': 'br-v'})
    screens.append({'name': 'BIG', 'cols': 4, 'rows': 4, 'x': 0, 'y': 1000})
    screens.append({'name': 'HOLE', 'cols': 3, 'rows': 4, 'x': 1000, 'y': 1000})
    pg.evaluate(SHOW_JS, {'screens': screens, 'processors': 1, **o})
    pg.evaluate("""() => {
        const app = window.app, hole = app.project.layers.find(l => l.name === 'HOLE');
        hole.panels[0].hidden = true;
        // SRC's data side: a drawn run, the pattern it came from, a port redrawn
        const src = app.project.layers.find(l => l.name === 'SRC');
        src.flowPattern = 'custom'; src.lastFlowPattern = 'tr-v';
        src.customPortPaths = { 1: [{ row: 0, col: 0 }, { row: 0, col: 1 }], 2: [{ row: 1, col: 0 }] };
        src.customPortIndex = 3;
        src.portNumberOrder = 'down';
    }""")
    pg.wait_for_timeout(120)


def layer(pg, name):
    return pg.evaluate("""(n) => { const l = window.app.project.layers.find(x => x.name === n);
        return { id: l.id, flowPattern: l.flowPattern, customPortPaths: l.customPortPaths,
            customPortIndex: l.customPortIndex, portNumberOrder: l.portNumberOrder,
            powerFlowPattern: l.powerFlowPattern, powerCustomPaths: l.powerCustomPaths,
            powerCustomIndex: l.powerCustomIndex, color1: l.color1, processorType: l.processorType }; }""", name)


def tab(pg, mode):
    pg.locator(f'[data-mode="{mode}"]').click()
    pg.wait_for_timeout(250)


def right_click(pg, name):
    at = pg.evaluate(POINT_JS, [name, 1, 1])
    pg.mouse.click(at['x'], at['y'], button='right')
    pg.wait_for_timeout(100)
    return pg.evaluate(ROWS_JS)


def offered(rows):
    return [r['label'] for r in rows if r['label'].startswith('Copy cable pattern')]


def test_only_a_screen_with_a_twin_is_offered_the_item(page):
    pg, errors = page
    show(pg)
    for mode in ('power', 'data-flow'):
        tab(pg, mode)
        assert offered(right_click(pg, 'TWIN1')) == ['Copy cable pattern from SRC'], mode
        pg.keyboard.press('Escape')
        assert offered(right_click(pg, 'SRC')) == ['Copy cable pattern from TWIN1'], mode
        pg.keyboard.press('Escape')
        # a different size, and the same size with a cabinet hidden: no twin
        assert offered(right_click(pg, 'BIG')) == [], mode
        pg.keyboard.press('Escape')
        assert offered(right_click(pg, 'HOLE')) == [], mode
        pg.keyboard.press('Escape')
    assert not errors


def test_not_offered_on_the_other_tabs(page):
    pg, errors = page
    show(pg)
    for mode in ('pixel-map', 'cabinet-id', 'show-look'):
        tab(pg, mode)
        assert offered(right_click(pg, 'TWIN1')) == [], mode
        pg.keyboard.press('Escape')
    assert not errors


def test_power_copies_the_circuit_side_and_nothing_else(page):
    pg, errors = page
    show(pg)
    tab(pg, 'power')
    before = layer(pg, 'TWIN1')
    src = layer(pg, 'SRC')
    assert before['powerFlowPattern'] == 'br-v' and src['powerFlowPattern'] == 'custom'
    right_click(pg, 'TWIN1')
    pg.locator('#context-menu [data-action="cable-copy-0"].cable-copy-one').click()
    pg.wait_for_timeout(300)
    after = layer(pg, 'TWIN1')
    assert after['powerFlowPattern'] == 'custom'
    assert after['powerCustomPaths'] == src['powerCustomPaths']
    assert after['powerCustomIndex'] == src['powerCustomIndex']
    # the Data side and the rest stay as they were
    for k in ('flowPattern', 'customPortPaths', 'portNumberOrder', 'color1', 'processorType'):
        assert after[k] == before[k], k
    # one undo step takes it back
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(300)
    undone = layer(pg, 'TWIN1')
    assert undone['powerFlowPattern'] == 'br-v'
    assert undone['powerCustomPaths'] == before['powerCustomPaths']
    assert not errors


def test_data_copies_the_port_side_and_nothing_else(page):
    pg, errors = page
    show(pg)
    tab(pg, 'data-flow')
    before = layer(pg, 'TWIN1')
    src = layer(pg, 'SRC')
    right_click(pg, 'TWIN1')
    pg.locator('#context-menu [data-action="cable-copy-0"].cable-copy-one').click()
    pg.wait_for_timeout(300)
    after = layer(pg, 'TWIN1')
    assert after['flowPattern'] == 'custom'
    assert after['customPortPaths'] == src['customPortPaths']
    assert after['customPortIndex'] == 3
    assert after['portNumberOrder'] == 'down'
    for k in ('powerFlowPattern', 'powerCustomPaths', 'color1', 'processorType'):
        assert after[k] == before[k], k
    # the copy is its own: editing one leaves the other alone
    pg.evaluate("() => { const t = window.app.project.layers.find(l => l.name === 'TWIN1');"
                " t.customPortPaths[1].push({ row: 3, col: 2 }); }")
    assert layer(pg, 'SRC')['customPortPaths'] == src['customPortPaths']
    assert not errors


def test_several_twins_are_a_list_one_row_each(page):
    pg, errors = page
    show(pg, twins=2)
    tab(pg, 'power')
    rows = right_click(pg, 'TWIN2')
    assert offered(rows) == ['Copy cable pattern from']
    names = pg.evaluate("""() => [...document.querySelectorAll('#cable-copy-submenu > .menu-option')]
        .map(e => e.textContent)""")
    assert names == ['SRC', 'TWIN1']
    # take the second: TWIN1 (still its own pattern) goes onto TWIN2
    pg.hover('#context-menu [data-action="cable-copy-menu"]')
    pg.wait_for_timeout(80)
    pg.locator('#cable-copy-submenu > [data-action="cable-copy-0"]').click()
    pg.wait_for_timeout(300)
    assert layer(pg, 'TWIN2')['powerCustomPaths'] == layer(pg, 'SRC')['powerCustomPaths']
    assert not errors


def test_a_locked_screen_stays_as_it_is(page):
    pg, errors = page
    show(pg)
    tab(pg, 'power')
    pg.evaluate("() => { window.app.project.layers.find(l => l.name === 'TWIN1').locked = true; }")
    before = layer(pg, 'TWIN1')
    right_click(pg, 'TWIN1')
    pg.locator('#context-menu [data-action="cable-copy-0"].cable-copy-one').click()
    pg.wait_for_timeout(300)
    assert layer(pg, 'TWIN1') == before
    pg.evaluate("() => { window.app.project.layers.find(l => l.name === 'TWIN1').locked = false; }")
    assert not errors


def test_a_copy_refuses_screens_that_are_not_identical(page):
    pg, errors = page
    show(pg)
    tab(pg, 'power')
    before = layer(pg, 'BIG')
    done = pg.evaluate("""() => { const a = window.app, L = a.project.layers;
        return a.copyCablePattern('power', L.find(l => l.name === 'SRC').id, L.find(l => l.name === 'BIG').id); }""")
    assert done is False
    assert layer(pg, 'BIG') == before
    assert not errors

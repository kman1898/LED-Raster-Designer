"""A snake is one gesture: drag across the ports, let go, pick.

The owner, 2026-12-23: "When I hold option in scroll over multiple ports to
make a snake, how do I confirm the snake. Right now it seems to be
clearing". The ports lit, and nothing on the screen said that a right-click
on one of them came next; a click on the dashed bracket cleared them. His
rulings:

  - "Yes, open the snake menu when you let it go of option drag." Letting go
    opens the menu a right-click on a lit port opens, at the pointer, with
    the ports still lit. A click or a right-click on the dashed bracket or
    its tag opens it too. Esc or a click away closes the menu and clears the
    ports in one step. Alt+Enter still snakes them. Alt coming up before or
    after the button changes nothing.
  - "I like adding it to the right click as well." Right-clicking any port,
    primary or backup, free or in use, offers the choices of its Snake list:
    every snake by its full label, New snake, and None when it is in one.
  - "Sure why not just in case": a port opened in the tray has the same list,
    beside its Name and Return.

The gestures run in Chromium and in WebKit (the Mac app's window), where
WebKit is installed.

Run locally (each session takes its own free port):
    python -m pytest tests/test_snake_menus.py -v
"""

import os
import sys

import pytest

from conftest import settled  # noqa: E402

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_quick_fill_in_use import SEED_JS as SHAPE_JS  # noqa: E402
from test_snake_picker import (LOG_CAPTURE_JS, OPEN_FETCHES_JS, RESET_JS,  # noqa: E402
                               SEED_JS, SHOW_JS, _chip_center, _logs, _redo,
                               _settle, _undo)
from test_tour_anchors import _in_engine  # noqa: E402

ENGINES = ['chromium', 'webkit']

# A Mac, as the page reads one (app-menubar _isMacPlatform).
MAC_JS = """Object.defineProperty(Navigator.prototype, 'platform',
    { get: () => 'MacIntel', configurable: true });"""

# What is on screen: the menu (its rows, the port's own list, the whole
# snake's or the lit ports' list), the lit ports and the dashed bracket.
VIEW_JS = """() => {
    const menu = document.getElementById('context-menu');
    const open = menu.style.display === 'block';
    const seen = (el) => getComputedStyle(el).display !== 'none';
    const rows = !open ? [] : [...menu.querySelectorAll(':scope > .menu-option')].filter(seen);
    const text = (el) => (el.querySelector(':scope > .menu-label-text') || el).textContent.trim();
    const list = (action) => {
        const row = rows.find(r => r.dataset.action === action);
        return row ? [...row.querySelectorAll('.menu-submenu > .menu-option')].map(
            e => (e.classList.contains('menu-checked') ? '* ' : '') + e.textContent.trim()) : null;
    };
    const r = menu.getBoundingClientRect();
    return {
        open, rows: rows.map(text), at: open ? [r.left, r.top] : null,
        port: list('hw-snake-port'), join: list('hw-snake-join'),
        lit: [...document.querySelectorAll('.hw-dock-chip-sel [data-hwdock^="port-"]')]
            .map(e => e.dataset.hwdock),
        ghosts: document.querySelectorAll('.hw-dock-snake-ghost').length,
        editors: document.querySelectorAll('#hardware-dock .lrd-tile-open').length,
        sweep: !!window.app._traySweep,
    };
}"""


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _open(browser, url, mac=False):
    context = browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(OPEN_FETCHES_JS)
    context.add_init_script(LOG_CAPTURE_JS)
    if mac:
        context.add_init_script(MAC_JS)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(url, wait_until='domcontentloaded')
    pg.wait_for_function('() => window.app && window.app._initialLoadComplete')
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    _settle(pg)
    return context, pg, errors


def _seeded(browser, url, mac=False):
    """The H9 of test_snake_picker.py: BOX A's 1-6 feed WALL, BOX B's 1-6
    back them up, and each box has a SNAKE D on its 4-5."""
    context, pg, errors = _open(browser, url, mac)
    ids = pg.evaluate(SEED_JS)
    _settle(pg)
    assert ids['ports'] == [1, 2, 3, 4, 5, 6], ids
    return context, pg, ids, errors


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg, ids, errors = _seeded(pw_browser, e2e_server)
    yield pg, ids, errors
    context.close()


def _reset(pg, ids):
    pg.keyboard.press('Escape')
    snk = pg.evaluate(RESET_JS, ids)
    _settle(pg)
    # an error the test before asked for stands over the tray a while
    pg.evaluate("() => document.querySelectorAll('#app-toast-host > *').forEach(t => t.remove())")
    return snk


def _lock(pg, ids):
    """WALL locked; it is on ports 1-6 of both boxes."""
    pg.evaluate("""async (id) => {
        const wall = window.app.project.layers.find(l => l.id === id);
        await fetch(`/api/layer/${id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({locked: true})});
        wall.locked = true;
    }""", ids['id'])
    _settle(pg)


def _view(pg):
    return pg.evaluate(VIEW_JS)


def _beat(pg):
    """Past the click a release can bring, and a frame on."""
    pg.evaluate("() => new Promise(r => setTimeout(() => requestAnimationFrame(() => r()), 30))")


def _drag(pg, card, a, b, alt_up='after', to=None):
    """Alt+drag from chip A to chip B, then on to `to` if given; Alt comes
    up before or after the button. Returns where the button came up."""
    x1, y1 = _chip_center(pg, card, a)
    x2, y2 = _chip_center(pg, card, b)
    pg.keyboard.down('Alt')
    pg.mouse.move(x1, y1)
    pg.mouse.down()
    pg.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, steps=4)
    pg.mouse.move(x2, y2, steps=4)
    if to:
        x2, y2 = to
        pg.mouse.move(x2, y2, steps=6)
    if alt_up == 'before':
        pg.keyboard.up('Alt')
    pg.mouse.up()
    if alt_up == 'after':
        pg.keyboard.up('Alt')
    _beat(pg)
    return x2, y2


def _chips(card, *numbers):
    return [f'port-{card}-{n}' for n in numbers]


def _ghost(pg, part):
    """A point on the dashed bracket itself or on its tag."""
    sel = '.hw-dock-snake-ghost' + (' .hw-dock-snake-tag' if part == 'tag' else '')
    # (the tray scrolls: the bracket can sit just under its fold)
    pg.locator(sel).first.evaluate("el => el.scrollIntoView({ block: 'nearest' })")
    b = pg.locator(sel).first.bounding_box()
    if part == 'tag':
        return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
    return b['x'] + 6, b['y'] + 5


def _right_click(pg, x, y):
    pg.mouse.click(x, y, button='right')
    pg.wait_for_function("() => document.getElementById('context-menu').style.display === 'block'")
    return _view(pg)


def _right_click_port(pg, card, n):
    return _right_click(pg, *_chip_center(pg, card, n))


def _take_port(pg, text):
    """Open the port's own list with a click and take the entry `text`."""
    pg.locator('#context-menu [data-action="hw-snake-port"]').click()
    pg.locator('#hw-snake-port-submenu .menu-option').get_by_text(text, exact=True).click()
    _settle(pg)


def _members(pg, snake_id):
    return [s['members'] for s in pg.evaluate(SHOW_JS)['snakes'] if s['id'] == snake_id]


# ── A. let go, and the menu is there ─────────────────────────────────────

@pytest.mark.parametrize('engine', ENGINES)
def test_letting_go_opens_the_menu(e2e_server, pw_browser, browser_name, engine):
    """The whole gesture, per engine: drag 1-3, let go with Alt up before or
    after the button, and the menu stands at the pointer with the ports lit;
    the release picks nothing and opens no port. The bracket and its tag
    bring the same menu back up, Esc and a click away close it and clear the
    ports in one step, and Alt+Enter snakes them with it open."""
    def body(browser):
        context, pg, ids, errors = _seeded(browser, e2e_server)
        card = ids['cardA']
        try:
            _reset(pg, ids)
            start = pg.evaluate(SHOW_JS)
            for alt_up in ('after', 'before'):
                x, y = _drag(pg, card, 1, 3, alt_up)
                v = _view(pg)
                assert v['open'], (alt_up, v)
                assert v['lit'] == _chips(card, 1, 2, 3) and v['ghosts'] == 1, (alt_up, v)
                assert 'Snake these 3 (Alt+Enter)' in v['rows'], (alt_up, v)
                assert v['rows'][-1] == 'Add these 3 to snake', (alt_up, v)
                assert 'Set home run…' in v['rows'], (alt_up, v)
                assert abs(v['at'][0] - x) <= 1 and v['at'][1] <= y + 1, (v, x, y)
                assert v['editors'] == 0, v
                assert pg.evaluate(SHOW_JS) == start, 'the release picked an entry'
                # a right-click right there is through the open menu, to the
                # lit port under it: the same menu, as it is beside it
                for dx in (6, -4):
                    right = _right_click(pg, x + dx, y + dx)
                    assert right['rows'] == v['rows'] and right['lit'] == v['lit'], (dx, v, right)
                pg.keyboard.press('Escape')
                v = _view(pg)
                assert (v['open'], v['lit'], v['ghosts'], v['sweep']) == (False, [], 0, False), v
            # the dashed bracket and its tag, clicked and right-clicked
            for part in ('bracket', 'tag'):
                for button in ('left', 'right'):
                    _drag(pg, card, 1, 3)
                    pg.mouse.click(*_ghost(pg, part), button=button)
                    _beat(pg)
                    v = _view(pg)
                    assert v['open'] and v['lit'] == _chips(card, 1, 2, 3), (part, button, v)
                    assert v['rows'] == ['Snake these 3 (Alt+Enter)', 'Set home run…',
                                         'Add these 3 to snake'], (part, button, v)
                    pg.keyboard.press('Escape')
            # a click away: on the map, then on one of the lit ports
            _drag(pg, card, 1, 3)
            far = pg.evaluate("""() => { const r = window.canvasRenderer.canvas.getBoundingClientRect();
                return [r.left + 15, r.top + 15]; }""")
            pg.mouse.click(*far)
            v = _view(pg)
            assert (v['open'], v['lit'], v['ghosts'], v['sweep']) == (False, [], 0, False), v
            _drag(pg, card, 1, 3)
            pg.mouse.click(*_chip_center(pg, card, 1))
            v = _view(pg)
            assert (v['open'], v['lit'], v['sweep']) == (False, [], False), v
            assert pg.evaluate(SHOW_JS) == start
            # that press only closed the menu: no port opened, and a press on
            # a port that is not lit is no different
            assert v['editors'] == 0, v
            _drag(pg, card, 1, 3)
            pg.mouse.click(*_chip_center(pg, ids['cardB'], 2))
            v = _view(pg)
            assert (v['open'], v['lit'], v['sweep'], v['editors']) == (False, [], False, 0), v
            _drag(pg, card, 1, 3)
            x, y = _chip_center(pg, card, 1)
            pg.mouse.move(x, y)
            pg.mouse.down()
            pg.mouse.move(x + 30, y - 60, steps=6)
            assert pg.evaluate("() => !window.app._dockDrag"), 'the press dragged the port'
            pg.mouse.up()
            _beat(pg)
            v = _view(pg)
            assert (v['open'], v['lit'], v['sweep'], v['editors']) == (False, [], False, 0), v
            assert pg.evaluate(SHOW_JS) == start
            # and the next click is a click again
            pg.mouse.click(*_chip_center(pg, card, 1))
            assert _view(pg)['editors'] == 1
            pg.mouse.click(*_chip_center(pg, card, 1))
            assert _view(pg)['editors'] == 0
            # Alt+Enter with the menu open
            _drag(pg, card, 1, 3)
            assert _view(pg)['lit'] == _chips(card, 1, 2, 3)
            pg.keyboard.press('Alt+Enter')
            _settle(pg)
            v = _view(pg)
            assert (v['open'], v['lit'], v['ghosts'], v['sweep']) == (False, [], 0, False), v
            show = pg.evaluate(SHOW_JS)
            assert show['action'] == 'Snake Ports' and show['index'] == start['index'] + 1, show
            assert [s['members'] for s in show['snakes'] if s['name'] == 'SNAKE A'] == [
                [[ids['boxA'], 1], [ids['boxA'], 2], [ids['boxA'], 3]]], show
            assert errors == [], errors
        finally:
            context.close()
    _in_engine(engine, browser_name, pw_browser, body)


@pytest.mark.parametrize('engine', ENGINES)
def test_a_mac_ctrl_click_is_a_right_click(e2e_server, pw_browser, browser_name, engine):
    """On a Mac Ctrl+click is the right-click: the page gets the press with
    Ctrl down, then the menu event, and a browser may send a click after the
    release. It opens the port's menu, starts no sweep even with Option held,
    opens no port, and the click closes nothing."""
    def body(browser):
        context, pg, ids, errors = _seeded(browser, e2e_server, mac=True)
        try:
            _reset(pg, ids)
            assert pg.evaluate('() => window.app._isMacPlatform()')
            for keys in (['Control'], ['Control', 'Alt']):
                x, y = _chip_center(pg, ids['cardA'], 1)
                for k in keys:
                    pg.keyboard.down(k)
                pg.mouse.move(x, y)
                pg.mouse.down()
                if not _view(pg)['open']:    # this browser sends none for it
                    pg.evaluate("""([x, y]) => document.elementFromPoint(x, y).dispatchEvent(
                        new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
                            clientX: x, clientY: y, ctrlKey: true }))""", [x, y])
                pg.mouse.up()
                for k in keys:
                    pg.keyboard.up(k)
                _beat(pg)
                v = _view(pg)
                assert v['open'] and v['lit'] == [] and not v['sweep'], (keys, v)
                assert v['editors'] == 0, (keys, v)
                pg.keyboard.press('Escape')
            # the lit ports keep their menu under a Ctrl+click too
            _drag(pg, ids['cardA'], 1, 3)
            assert 'Snake these 3 (Option+Enter)' in _view(pg)['rows'], _view(pg)
            assert errors == [], errors
        finally:
            context.close()
    _in_engine(engine, browser_name, pw_browser, body)


def test_letting_go_off_the_ports_still_opens_it(page):
    """The hand ran past the last port: let go over the map, the menu opens
    there all the same and speaks for the lit ports alone - nothing of the
    screen under the pointer is on it."""
    pg, ids, errors = page
    _reset(pg, ids)
    to = pg.evaluate("""() => { const r = window.canvasRenderer.canvas.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2]; }""")
    x, y = _drag(pg, ids['cardA'], 1, 3, to=to)
    v = _view(pg)
    assert v['open'] and len(v['lit']) >= 2, v
    n = len(v['lit'])
    assert v['rows'] == [f'Snake these {n} (Alt+Enter)', 'Set home run…',
                         f'Add these {n} to snake'], v
    assert abs(v['at'][0] - x) <= 1 and abs(v['at'][1] - y) <= 1, (v, x, y)
    pg.keyboard.press('Escape')
    assert errors == [], errors


def test_the_keys_and_a_new_drag_while_it_is_lit(page):
    """Alt+Enter with the button still down snakes the ports, and letting go
    then opens nothing. Esc mid-drag drops them the same way. A second drag
    with the menu open closes it and lights its own ports."""
    pg, ids, errors = page
    _reset(pg, ids)
    start = pg.evaluate(SHOW_JS)['index']
    x1, y1 = _chip_center(pg, ids['cardA'], 1)
    x2, y2 = _chip_center(pg, ids['cardA'], 2)
    for key in ('Escape', 'Enter'):
        pg.keyboard.down('Alt')
        pg.mouse.move(x1, y1)
        pg.mouse.down()
        pg.mouse.move(x2, y2, steps=5)
        pg.keyboard.press(key)
        _settle(pg)
        pg.mouse.up()
        pg.keyboard.up('Alt')
        _beat(pg)
        v = _view(pg)
        assert (v['open'], v['lit'], v['sweep']) == (False, [], False), (key, v)
        assert pg.evaluate(SHOW_JS)['index'] == start + (key == 'Enter'), key
    _reset(pg, ids)
    _drag(pg, ids['cardA'], 1, 3)
    _drag(pg, ids['cardB'], 1, 2)
    v = _view(pg)
    assert v['open'] and v['lit'] == _chips(ids['cardB'], 1, 2), v
    assert 'Snake these 2 (Alt+Enter)' in v['rows'], v
    # a right-click on a port outside them is that port's menu, and they go
    v = _right_click_port(pg, ids['cardA'], 1)
    v = _view(pg)
    assert v['lit'] == [] and not v['sweep'] and v['port'], v
    pg.keyboard.press('Escape')
    assert errors == [], errors


def test_one_port_pressed_with_alt_gets_that_ports_menu(page):
    """Alt+press and release on one port, no drag: the menu a right-click on
    that port opens, so a single lit port is no dead end either."""
    pg, ids, errors = page
    _reset(pg, ids)
    _drag(pg, ids['cardA'], 1, 1)
    v = _view(pg)
    assert v['open'] and v['lit'] == _chips(ids['cardA'], 1) and v['editors'] == 0, v
    pg.keyboard.press('Escape')
    assert _view(pg)['lit'] == []
    plain = _right_click_port(pg, ids['cardA'], 1)
    assert plain['rows'] == v['rows'] and plain['port'] == v['port'], (v, plain)
    pg.keyboard.press('Escape')
    assert errors == [], errors


def test_a_right_click_through_the_open_menu_reads_the_port_under_it(page):
    """The menu of port 1 covers port 2: a right-click there is port 2's, as
    it is for a circuit on the map under an open menu."""
    pg, ids, errors = page
    _reset(pg, ids)
    _right_click_port(pg, ids['cardA'], 1)
    x, y = _chip_center(pg, ids['cardA'], 2)
    assert pg.evaluate("([x, y]) => !!document.elementFromPoint(x, y).closest('#context-menu')",
                       [x, y + 5])
    through = _right_click(pg, x, y + 5)
    pg.keyboard.press('Escape')
    assert through['rows'] == _right_click_port(pg, ids['cardA'], 2)['rows'], through
    pg.keyboard.press('Escape')
    assert errors == [], errors


def test_lit_ports_look_lit(page):
    """A lit port wears the sweep's red rim whatever it is: in use, a gold
    backup or free. Only a free port did before, so a drag across a screen's
    ports showed nothing on them. The dashed bracket is open at the top, and
    a snake already under the lit ports fades behind it."""
    pg, ids, errors = page
    _reset(pg, ids)
    look = """() => [...document.querySelectorAll('#hardware-dock-body .hw-dock-chip-sel')].map(t => {
        const cs = getComputedStyle(t);
        return [cs.borderTopColor, cs.boxShadow.includes('rgba(255, 85, 85, 0.35)')]; })"""
    for card, a, b in ((ids['cardA'], 4, 7), (ids['cardB'], 4, 7)):
        _drag(pg, card, a, b)
        assert pg.evaluate(look) == [['rgb(255, 85, 85)', True]] * 4, card
        assert pg.evaluate("""() => {
            const g = document.querySelector('.hw-dock-snake-ghost'), cs = getComputedStyle(g);
            const under = g.parentElement.querySelector('.hw-dock-snake:not(.hw-dock-snake-ghost)');
            return [cs.borderTopStyle, cs.borderBottomStyle, getComputedStyle(under).opacity];
        }""") == ['none', 'dashed', '0.25']
        pg.keyboard.press('Escape')
    assert errors == [], errors


def test_the_dashed_tag_says_what_to_do(page):
    pg, ids, errors = page
    _reset(pg, ids)
    _drag(pg, ids['cardA'], 1, 3)
    assert pg.locator('.hw-dock-snake-ghost .hw-dock-snake-tag').first.get_attribute('title') == (
        'Click to snake the lit ports, or press Alt+Enter.')
    pg.keyboard.press('Escape')


# ── B. the Snake list on any port's right-click ──────────────────────────

BOTH = ['SNAKE D · 2 channel · BOX A', 'SNAKE D · 2 channel · BOX B']


def test_a_port_in_no_snake_joins_one_from_its_right_click(page):
    """Primary and backup, in use and free: Clear first as before, then the
    port's own list with both SNAKE Ds told apart and New snake. A pick is
    ONE 'Add to Snake' step with the Snake list's own log line."""
    pg, ids, errors = page
    snk = _reset(pg, ids)
    start = pg.evaluate(SHOW_JS)['index']
    for card, n in ((ids['cardA'], 1), (ids['cardA'], 8), (ids['cardB'], 2), (ids['cardB'], 8)):
        v = _right_click_port(pg, card, n)
        title = v['rows'][0].replace('Clear ', '')
        assert v['rows'] == [f'Clear {title}', f'Add {title} to snake'], v
        assert v['port'] == BOTH + ['New snake'] and v['join'] is None, v
        pg.keyboard.press('Escape')
    _right_click_port(pg, ids['cardB'], 2)
    _take_port(pg, BOTH[0])
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Add to Snake' and show['index'] == start + 1, show
    assert _members(pg, snk['snakeA']) == [
        [[ids['boxA'], 4], [ids['boxA'], 5], [ids['boxB'], 2]]], show
    assert [d.get('_msg') for d in _logs(pg, 'data_snake_pick')] == [
        'BOX B port 2 joined SNAKE D, 3 channel now']
    _undo(pg)
    assert _members(pg, snk['snakeA']) == [[[ids['boxA'], 4], [ids['boxA'], 5]]]
    _redo(pg)
    assert len(_members(pg, snk['snakeA'])[0]) == 3
    # New snake starts one of this port alone
    _right_click_port(pg, ids['cardA'], 8)
    _take_port(pg, 'New snake')
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Snake Ports' and show['index'] == start + 2, show
    assert [s['members'] for s in show['snakes'] if s['name'] == 'SNAKE A'] == [[[ids['boxA'], 8]]]
    assert errors == [], errors


def test_a_port_in_a_snake_says_which_entry_moves_what(page):
    """In a snake: its present entries stay, the whole snake's under its
    name; the port's own row says "only", checks the snake it rides and
    lists None. None takes this one port out."""
    pg, ids, errors = page
    snk = _reset(pg, ids)
    v = _right_click_port(pg, ids['cardA'], 4)
    title = v['rows'][0].replace('Clear ', '')
    assert v['rows'] == [f'Clear {title}', f'Move only {title} to snake', 'Rename SNAKE D',
                         'Set home run of SNAKE D…', 'Unsnake SNAKE D', 'Add SNAKE D to snake'], v
    assert v['port'] == ['* ' + BOTH[0], BOTH[1], 'New snake', 'None'], v
    assert v['join'] == [BOTH[1]], v
    start = pg.evaluate(SHOW_JS)['index']
    # the one it rides: nothing to do, no step
    _take_port(pg, BOTH[0])
    assert pg.evaluate(SHOW_JS)['index'] == start
    _right_click_port(pg, ids['cardA'], 4)
    _take_port(pg, BOTH[1])
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Add to Snake' and show['index'] == start + 1, show
    assert _members(pg, snk['snakeA']) == [[[ids['boxA'], 5]]], show
    assert len(_members(pg, snk['snakeB'])[0]) == 3, show
    _undo(pg)
    _right_click_port(pg, ids['cardA'], 4)
    _take_port(pg, 'None')
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Unsnake' and show['index'] == start + 1, show
    assert _members(pg, snk['snakeA']) == [[[ids['boxA'], 5]]], show
    assert errors == [], errors


def test_a_locked_screens_port_stays_in_its_snake(page):
    """WALL locked: the pick is refused with the Snake list's own error, and
    nothing changes, for one port and for lit ports; no port is left lit."""
    pg, ids, errors = page
    _reset(pg, ids)
    _lock(pg, ids)
    try:
        before = pg.evaluate(SHOW_JS)
        _right_click_port(pg, ids['cardA'], 1)
        _take_port(pg, BOTH[1])
        assert pg.evaluate(SHOW_JS) == before
        toast = settled(pg, lambda: pg.evaluate(
            "() => [...document.querySelectorAll('#app-toast-host div')]"
            ".map(t => t.textContent).join(' | ')"), lambda t: 'WALL is locked' in t, 3000)
        assert 'WALL is locked. Unlock it to change it.' in toast, toast
        assert _logs(pg, 'data_snake_pick_locked_refused')[0]['_msg'] == (
            'Adding BOX A port 1 to SNAKE D refused: WALL is locked')
        _drag(pg, ids['cardA'], 1, 2)
        pg.locator('#context-menu [data-action="hw-snake-join"]').click()
        pg.locator('#context-menu [data-action="hw-snake-j0"]').click()
        _settle(pg)
        v = _view(pg)
        assert pg.evaluate(SHOW_JS) == before
        assert (v['lit'], v['ghosts'], v['open']) == ([], 0, False), v
    finally:
        _reset(pg, ids)
    assert errors == [], errors


# ── a locked screen's ports keep their snakes, whatever the way in ───────

# Everything a snake gesture could change: the snakes, the ports' own
# lengths, and where history stands.
HELD_JS = """async () => {
    const app = window.app;
    const at = await (await fetch('/api/processors')).json();
    return JSON.stringify([app.getShowSnakes(), at.snakes, at.processors.map(p => p.slots.map(
        s => s.card && [s.card.portCables, (s.card.cvts || []).map(c => c.portCables)])),
        app.historyIndex, app.history.length]);
}"""


def _refused(pg, before, gesture, what):
    """`gesture` changes nothing, says WALL is locked once, and is logged."""
    pg.evaluate("""() => { window.__lrdLogs = [];
        document.querySelectorAll('#app-toast-host > *').forEach(t => t.remove()); }""")
    gesture()
    _settle(pg)
    toasts = settled(pg, lambda: pg.evaluate(
        "() => [...document.querySelectorAll('#app-toast-host > *')].map(t => t.textContent)"),
        lambda t: bool(t), 3000)
    assert pg.evaluate(HELD_JS) == before, what
    assert len(toasts) == 1 and 'WALL is locked. Unlock it to change it.' in toasts[0], (what, toasts)
    assert [d['_msg'] for d in _logs(pg, 'data_snake_pick_locked_refused')] == [
        f'{what} refused: WALL is locked'], what
    assert _logs(pg, 'data_snake_ports') == [] and _logs(pg, 'data_loosen_snake') == [], what
    v = _view(pg)
    assert (v['open'], v['lit'], v['ghosts'], v['sweep']) == (False, [], 0, False), (what, v)


def _take(pg, text):
    pg.locator('#context-menu > .menu-option', has_text=text).first.click()


@pytest.fixture()
def locked(page):
    pg, ids, errors = page
    _reset(pg, ids)
    # a length of its own on port 1, which a new snake would forget
    pg.evaluate("""(id) => window.app.setPortCable(
        window.app._dataCableOwner('cvt', id), 1, {ft: 50})""", ids['boxA'])
    _settle(pg)
    _lock(pg, ids)
    pg.evaluate("() => window.app.resetHistory('Locked')")
    yield pg, ids, pg.evaluate(HELD_JS)
    _reset(pg, ids)
    assert errors == [], errors


def test_lit_ports_of_a_locked_screen_are_not_snaked(locked):
    """Snake these N, Alt+Enter and Set home run on lit ports, all of them
    the locked screen's or only some."""
    pg, ids, before = locked
    for a, b in ((1, 3), (6, 8)):
        for way in ('Snake these 3', 'Set home run', 'key'):
            def go():
                _drag(pg, ids['cardA'], a, b)
                if way == 'key':
                    pg.keyboard.press('Alt+Enter')
                else:
                    _take(pg, way)
            _refused(pg, before, go, 'A new snake of 3 ports')
            assert pg.locator('.hw-dock-cablesheet-data').count() == 0, way


def test_a_locked_screens_snakes_are_not_undone(locked):
    """Unsnake these N, with a loose port among them or not, and Unsnake
    SNAKE D from its tag."""
    pg, ids, before = locked
    for a, n in ((4, 2), (3, 3)):
        def go():
            _drag(pg, ids['cardA'], a, 5)
            _take(pg, f'Unsnake these {n}')
        _refused(pg, before, go, 'Taking 2 ports out of SNAKE D')

    def tag():
        pg.locator(f'.hw-dock-grid[data-lrd-snake-owner="cvt:{ids["boxB"]}"] '
                   '.hw-dock-snake-tag').click(button='right', force=True)
        _take(pg, 'Unsnake SNAKE D')
    _refused(pg, before, tag, 'Unsnaking SNAKE D')

    def new():
        _right_click_port(pg, ids['cardA'], 2)
        _take_port(pg, 'New snake')
    _refused(pg, before, new, 'A new snake for BOX A port 2')


def test_the_sheets_buttons_and_fields_keep_a_locked_screens_snake(locked):
    """The sheet's Snake and Unsnake leave the checks as they were, so the
    locked port can be unchecked. A snake's name and home run are refused as
    a multi's are, the field shows what is stored, and the value it has
    already says nothing."""
    pg, ids, before = locked
    box = ids['boxA']
    pg.locator(f'[data-lrd-field="data-cable-sheet-{box}"]').click()
    _settle(pg)
    tick = f'[data-lrd-field="data-snake-tick-{box}-%d"]'
    try:
        for ports, button, what in (((2, 8), 'snake', 'A new snake of 2 ports'),
                                    ((4, 8), 'loosen', 'Taking BOX A port 4 out of SNAKE D')):
            for n in ports:
                pg.locator(tick % n).check()
            _refused(pg, before, lambda: pg.locator(
                f'[data-lrd-field="data-cable-{button}-{box}"]').click(), what)
            for n in ports:
                assert pg.locator(tick % n).is_checked(), (button, n)
                pg.locator(tick % n).uncheck()
        snake = pg.evaluate(SHOW_JS)['snakes'][0]['id']
        for key, typed, stored, what in (
                ('name', 'MAIN', 'SNAKE D', 'Renaming SNAKE D'),
                ('ft', '200', '150', 'The home run of SNAKE D'),
                ('ft', '30m', '150', 'The home run of SNAKE D'),
                ('ft', '', '150', 'The home run of SNAKE D')):
            field = pg.locator(f'[data-lrd-field="data-snake-{key}-{box}-{snake}"]')

            def go():
                field.fill(typed)
                field.press('Enter')
            _refused(pg, before, go, what)
            assert settled(pg, field.input_value, lambda v: v == stored, 3000) == stored, (key, typed)
        pg.evaluate("""() => { window.__lrdLogs = [];
            document.querySelectorAll('#app-toast-host > *').forEach(t => t.remove()); }""")
        field.fill('150 ')
        field.press('Enter')
        _settle(pg)
        assert pg.evaluate("() => document.querySelectorAll('#app-toast-host > *').length") == 0
        assert pg.evaluate(HELD_JS) == before
    finally:
        pg.evaluate("() => { window.app._cableTicks = new Set(); }")


def test_free_ports_still_snake_beside_a_locked_screen(locked):
    """The lock holds its own screen's ports, no others: free ports snake,
    take a name and a home run, and come out again."""
    pg, ids, before = locked
    _drag(pg, ids['cardA'], 8, 10)
    _take(pg, 'Snake these 3')
    _settle(pg)
    made = [s for s in pg.evaluate(SHOW_JS)['snakes'] if s['name'] == 'SNAKE A']
    assert len(made) == 1 and len(made[0]['members']) == 3, made
    pg.evaluate("(id) => window.app.setSnake(id, {name: 'FREE', ft: 75}, 'Rename Snake')", made[0]['id'])
    _settle(pg)
    now = [s for s in pg.evaluate(SHOW_JS)['snakes'] if s['id'] == made[0]['id']][0]
    assert (now['name'], now['ft']) == ('FREE', 75), now
    _drag(pg, ids['cardA'], 7, 10)
    _take(pg, 'Unsnake these 4')
    _settle(pg)
    assert [s['name'] for s in pg.evaluate(SHOW_JS)['snakes']] == ['SNAKE D', 'SNAKE D']


def test_a_long_list_stays_on_the_screen(page):
    """Forty snakes: the port's list opens inside the window, scrolls, and
    its last entry can be taken."""
    pg, ids, errors = page
    _reset(pg, ids)
    pg.evaluate("""() => {
        // the list's length is what is tested: forty records on the page
        const app = window.app;
        const at = app.getShowSnakes()[0];
        for (let i = 0; i < 40; i++) {
            app.project.snakes.push({ ...at, id: `many${i}`, name: `RUN ${i + 1}`, members: [] });
        }
        app.renderHardwareDock();
    }""")
    v = _right_click_port(pg, ids['cardA'], 1)
    assert len(v['port']) > 40, v
    pg.locator('#context-menu [data-action="hw-snake-port"]').click()
    box = pg.evaluate("""() => { const s = document.getElementById('hw-snake-port-submenu');
        const r = s.getBoundingClientRect();
        return { in: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
                 scrolls: s.scrollHeight > s.clientHeight + 1 }; }""")
    assert box == {'in': True, 'scrolls': True}, box
    pg.locator('#hw-snake-port-submenu .menu-option').last.scroll_into_view_if_needed()
    _take_port(pg, 'New snake')
    assert pg.evaluate(SHOW_JS)['action'] == 'Snake Ports'
    _reset(pg, ids)
    assert errors == [], errors


# ── C. the Snake list in a port opened in the tray ───────────────────────

# An open port: whether it is open, its Snake list as shown and where the
# focus and the list are.
OPEN_PORT_JS = """([card, n, owner]) => {
    const tile = [...document.querySelectorAll(`[data-lrd-tile="port-${card}-${n}"]`)]
        .find(t => t.classList.contains('lrd-tile-open'));
    if (!tile) return null;
    const key = `port-snake-pick-${owner}-${n}`;
    const all = document.querySelectorAll(`[data-lrd-field="${key}"]`);
    const sel = tile.querySelector(`select[data-lrd-field="${key}"]`);
    if (!sel) return { list: null };
    const at = sel.options[sel.selectedIndex];
    return { list: [...sel.options].filter(o => !o.disabled).map(o => o.textContent),
             shows: at ? at.textContent : null, copies: all.length,
             focused: document.activeElement === sel,
             caption: sel.closest('.hw-dock-port-snake').querySelector('label').textContent,
             top: sel.getBoundingClientRect().top };
}"""


def _open_port(pg, card, n, owner):
    pg.mouse.click(*_chip_center(pg, card, n))
    _beat(pg)
    return pg.evaluate(OPEN_PORT_JS, [card, n, owner])


def _close_ports(pg):
    pg.evaluate("""() => { window.app._openTiles = {}; window.app.renderHardwareDock(); }""")
    _settle(pg)


def _pick_open(pg, owner, n, label):
    pg.select_option(f'select[data-lrd-field="port-snake-pick-{owner}-{n}"]', label=label)
    _settle(pg)


def test_an_open_port_has_its_snake_list(page):
    """Name, Return and the Snake list, on a primary and a backup, in use and
    free, in a snake and not. The list is the cable sheet's own."""
    pg, ids, errors = page
    _reset(pg, ids)
    try:
        for side, n, shows in (('A', 1, 'None'), ('A', 8, 'None'), ('A', 4, BOTH[0]),
                               ('B', 2, 'None'), ('B', 8, 'None'), ('B', 5, BOTH[1])):
            v = _open_port(pg, ids[f'card{side}'], n, ids[f'box{side}'])
            assert v and v['list'] == BOTH + ['New snake', 'None'], (side, n, v)
            assert (v['shows'], v['copies'], v['caption']) == (shows, 1, 'Snake'), (side, n, v)
        # a port open on one box and the other box's sheet up: every list on
        # the page has a key of its own
        pg.locator(f'[data-lrd-field="data-cable-sheet-{ids["boxA"]}"]').click()
        _settle(pg)
        keys = pg.evaluate("""() => [...document.querySelectorAll('.hw-dock-snake-select')]
            .map(s => s.dataset.lrdField)""")
        assert len(keys) > 16 and len(set(keys)) == len(keys), keys
        sheet = pg.evaluate("""(id) => [...document.querySelector(
            `[data-lrd-field="data-snake-pick-${id}-5"]`).options].map(o => o.textContent)""",
                            ids['boxA'])
        assert [t for t in sheet if '─' not in t] == BOTH + ['New snake', 'None'], sheet
    finally:
        _reset(pg, ids)
        _close_ports(pg)
    assert errors == [], errors


def test_a_pick_in_an_open_port_keeps_it_open_and_in_place(page):
    """Each pick is ONE step with the list's own log line. The port stays
    open with its snake showing, the focus stays on the list, the list stays
    where it was under the pointer, and Shift+Tab goes on to Return."""
    pg, ids, errors = page
    snk = _reset(pg, ids)
    card, box = ids['cardA'], ids['boxA']
    try:
        # no snake under BOX A yet: the first one opens its rows up
        pg.evaluate("(id) => window.app._processorRequest(`/api/snakes/${id}`, 'DELETE', undefined, 'x')",
                    snk['snakeA'])
        _settle(pg)
        v = _open_port(pg, card, 14, box)
        start = pg.evaluate(SHOW_JS)['index']
        sel = f'select[data-lrd-field="port-snake-pick-{box}-14"]'
        pg.locator(sel).focus()
        for label, action, shows in ((BOTH[1], 'Add to Snake', 'SNAKE D · 3 channel · BOX A, BOX B'),
                                     ('None', 'Unsnake', 'None'),
                                     ('New snake', 'Snake Ports', 'SNAKE A · 1 channel · BOX A')):
            top = pg.evaluate(OPEN_PORT_JS, [card, 14, box])['top']
            pg.locator(sel).dispatch_event('mousedown')     # the press that opens the list
            _pick_open(pg, box, 14, label)
            start += 1
            show = pg.evaluate(SHOW_JS)
            assert (show['action'], show['index']) == (action, start), (label, show)
            v = pg.evaluate(OPEN_PORT_JS, [card, 14, box])
            assert v and v['shows'] == shows and v['focused'], (label, v)
            assert abs(v['top'] - top) <= 1, (label, top, v)
        assert [d['_msg'] for d in _logs(pg, 'data_snake_pick')] == [
            'BOX A port 14 joined SNAKE D, 3 channel now', 'BOX A port 14 left SNAKE D',
            'BOX A port 14 is a new snake, SNAKE A']
        pg.keyboard.press('Shift+Tab')
        assert pg.evaluate('() => document.activeElement.dataset.lrdField') == (
            f'processor-port-return-{card}-14')
        _undo(pg)
        v = pg.evaluate(OPEN_PORT_JS, [card, 14, box])
        assert v and v['shows'] == 'None', v
    finally:
        _reset(pg, ids)
        _close_ports(pg)
    assert errors == [], errors


def test_an_open_port_of_a_locked_screen_keeps_its_snake(page):
    """Refused with the reason, and the list shows what is stored again."""
    pg, ids, errors = page
    _reset(pg, ids)
    _lock(pg, ids)
    try:
        before = pg.evaluate(SHOW_JS)
        _open_port(pg, ids['cardA'], 4, ids['boxA'])
        _pick_open(pg, ids['boxA'], 4, 'None')
        assert pg.evaluate(SHOW_JS) == before
        v = settled(pg, lambda: pg.evaluate(OPEN_PORT_JS, [ids['cardA'], 4, ids['boxA']]),
                    lambda v: v and v['shows'] == BOTH[0], 3000)
        assert v and v['shows'] == BOTH[0], v
        toast = pg.evaluate("() => [...document.querySelectorAll('#app-toast-host div')]"
                            ".map(t => t.textContent).join(' | ')")
        assert 'WALL is locked. Unlock it to change it.' in toast, toast
    finally:
        _reset(pg, ids)
        _close_ports(pg)
    assert errors == [], errors


def test_the_open_ports_list_fits_and_says_the_whole_label(page):
    """Inside the open port at every tray width, over nothing and under
    nothing; with the room, the whole label is read."""
    pg, ids, errors = page
    _reset(pg, ids)
    try:
        for width in (800, 1100, 1700):
            pg.set_viewport_size({'width': width, 'height': 950})
            _close_ports(pg)
            _open_port(pg, ids['cardA'], 4, ids['boxA'])
            v = pg.evaluate("""([card, owner]) => {
                const tile = document.querySelector(`[data-lrd-tile="port-${card}-4"]`);
                const sel = tile.querySelector(`select[data-lrd-field="port-snake-pick-${owner}-4"]`);
                sel.scrollIntoView({ block: 'nearest' });
                const t = tile.getBoundingClientRect(), r = sel.getBoundingClientRect();
                const cs = getComputedStyle(sel);
                const ctx = document.createElement('canvas').getContext('2d');
                ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
                const text = ctx.measureText(sel.options[sel.selectedIndex].textContent).width;
                const over = (x) => { const e = document.elementFromPoint(x, r.top + r.height / 2);
                    return e === sel ? '' : (e ? `${e.id}.${e.className}: ${e.textContent.slice(0, 40)}` : 'none'); };
                const boxes = [...tile.querySelectorAll('.lrd-tile-body input')].map(i => i.getBoundingClientRect());
                return { in: r.left >= t.left && r.right <= t.right + 0.5 && r.bottom <= t.bottom + 0.5,
                         over: over(r.left + 3) + over(r.right - 3), width: r.width, text, tile: t.width,
                         meets: boxes.some(b => b.left < r.right && r.left < b.right
                             && b.top < r.bottom && r.top < b.bottom),
                         row: r.height };
            }""", [ids['cardA'], ids['boxA']])
            assert v['in'] and not v['over'] and not v['meets'], (width, v)
            # the arrow and the rim take about 26 px
            assert v['width'] >= min(v['text'] + 26, v['tile'] - 14), (width, v)
    finally:
        pg.set_viewport_size({'width': 1700, 'height': 950})
        _reset(pg, ids)
        _close_ports(pg)
    assert errors == [], errors


# ── last: another show, put on the server every test here shares ───────────

def test_a_backup_of_the_boxs_own_outputs_offers_no_snake(e2e_server, pw_browser):
    """A VX1000's CVT4K-S backing up its own outputs: a snake holds the main
    output, so the backup sockets have none of their own. Their right-click
    is Clear alone, before and after the main is in a snake, and Alt+drag
    across them lights nothing; the main outputs offer the list."""
    context, pg, errors = _open(pw_browser, e2e_server)
    try:
        pg.evaluate(SHAPE_JS, 'straddle')
        _settle(pg)
        chips = """(far) => {
            const own = document.querySelector('[data-lrd-loop-far]');
            const all = [...document.querySelectorAll('.hw-dock-grid [data-hwdock^="port-"]')];
            return all.filter(e => !!own && own.contains(e) === far).slice(0, 3).map(e => {
                e.scrollIntoView({ block: 'nearest' });
                const r = e.getBoundingClientRect();
                return [r.left + r.width / 2, r.top + r.height / 2]; });
        }"""
        for snaked in (False, True):
            if snaked:
                pg.evaluate("""() => { const app = window.app;
                    const [k, id] = document.querySelector('.hw-dock-grid').dataset.lrdSnakeOwner.split(':');
                    return app.snakePorts(app.snakeMembersOf(app._dataCableOwner(k, id), [1, 2])); }""")
                _settle(pg)
            main = pg.evaluate(chips, False)
            assert len(main) == 3, main
            v = _right_click(pg, *main[0])
            assert v['port'][-1] == ('None' if snaked else 'New snake'), v
            pg.keyboard.press('Escape')
            far = pg.evaluate(chips, True)
            assert len(far) == 3, far
            v = _right_click(pg, *far[0])
            assert len(v['rows']) == 1 and v['rows'][0].startswith('Clear '), (snaked, v)
            pg.keyboard.press('Escape')
            pg.keyboard.down('Alt')
            pg.mouse.move(*far[0])
            pg.mouse.down()
            pg.mouse.move(*far[2], steps=6)
            pg.mouse.up()
            pg.keyboard.up('Alt')
            _beat(pg)
            v = _view(pg)
            assert (v['open'], v['lit'], v['sweep']) == (False, [], False), (snaked, v)
        assert errors == [], errors
    finally:
        context.close()


def test_an_open_backup_of_the_boxs_own_outputs_has_no_snake_list(e2e_server, pw_browser):
    """The ports with no snake of their own (as on their right-click) keep
    Name and Return alone; the main outputs have the list."""
    context, pg, errors = _open(pw_browser, e2e_server)
    try:
        pg.evaluate(SHAPE_JS, 'straddle')
        _settle(pg)
        lists = pg.evaluate("""() => {
            const own = document.querySelector('[data-lrd-loop-far]');
            const has = (far) => [...document.querySelectorAll('.hw-dock-grid > .lrd-tile')]
                .filter(t => own.contains(t) === far)
                .map(t => [!!t.querySelector('[data-lrd-field^="processor-port-return-"]'),
                           t.querySelectorAll('.hw-dock-snake-select').length]);
            return { main: has(false), far: has(true) };
        }""")
        assert lists['main'] and all(x == [True, 1] for x in lists['main']), lists
        assert lists['far'] and all(x == [True, 0] for x in lists['far']), lists
        assert errors == [], errors
    finally:
        context.close()

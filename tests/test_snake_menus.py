"""A snake is one gesture: drag across the ports, let go, pick.

The owner, 2026-12-23: "When I hold option in scroll over multiple ports to
make a snake, how do I confirm the snake. Right now it seems to be
clearing". The ports lit, and nothing on the screen said that a right-click
on one of them came next; a click on the dashed bracket cleared them. His
ruling:

  - "Yes, open the snake menu when you let it go of option drag." Letting go
    opens the menu a right-click on a lit port opens, at the pointer, with
    the ports still lit. A click or a right-click on the dashed bracket or
    its tag opens it too. Esc or a click away closes the menu and clears the
    ports in one step. Alt+Enter still snakes them. Alt coming up before or
    after the button changes nothing.

The gestures run in Chromium and in WebKit (the Mac app's window), where
WebKit is installed.

Run locally (each session takes its own free port):
    python -m pytest tests/test_snake_menus.py -v
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_snake_picker import (LOG_CAPTURE_JS, OPEN_FETCHES_JS, RESET_JS,  # noqa: E402
                               SEED_JS, SHOW_JS, _chip_center, _settle)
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
    return snk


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
            # (that click opened the port, as a click on a port does)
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
    assert v['lit'] == [] and not v['sweep'] and v['open'], v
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

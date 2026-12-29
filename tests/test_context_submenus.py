"""The right-click menu's rows that open a list (owner, 2026-12-15;
app-context-menu.js _placeSubmenu, openContextSubmenu).

With the Hardware tray docked on the right, a row's list opened past the
window's edge, and a click on the row did nothing but close the menu, so
"Power a breakout box from D1 circuit 2" could not be used at all. Now:

  * every list opens fully inside the window: left of the menu where the
    right has no room, lifted off the bottom, under its row in a window too
    narrow for either;
  * the pointer gets from the row into the list without it closing;
  * a click on the row opens the list and holds it until a choice, another
    such row, a click elsewhere or Esc, and never closes one hover opened;
  * the menu bar's own lists (Recent Files, Layouts, Guides) work as before.

Real moves and clicks throughout.
"""

import pytest

from conftest import open_app
from test_box_power_runs import CHIP_JS, POINT_JS, QUIET, SHOW_JS, WALL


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
    pg.locator('[data-mode="power"]').click()
    pg.evaluate("() => window.LRD_LAYOUT.move('hardware', 'right', 0)")
    pg.wait_for_timeout(300)
    yield pg, errors
    pg.evaluate("() => window.LRD_LAYOUT.reset()")
    context.close()


LIST_JS = """() => [...document.querySelectorAll('#context-menu > .menu-has-submenu')]
    .filter(e => getComputedStyle(e).display !== 'none').map(e => {
        const s = e.querySelector(':scope > .menu-submenu'), q = s.getBoundingClientRect(), r = e.getBoundingClientRect();
        return { action: e.dataset.action, open: getComputedStyle(s).display !== 'none',
                 row: [r.left, r.top, r.right, r.bottom], list: [q.left, q.top, q.right, q.bottom],
                 scrolls: s.scrollHeight > s.clientHeight + 1 }; })"""


def ready(pg, **o):
    """Four SX40s (16 boxes: a long list), WALL's multi on output 1's
    circuits 1, 3 and 4, a beach and the menu closed."""
    pg.evaluate(SHOW_JS, {'screens': [{**WALL, 'watts': 400, 'number': 1, 'pos': [1, 3, 4]}], 'processors': 4, **o})
    pg.wait_for_timeout(150)


def rows(pg):
    return {r['action']: r for r in pg.evaluate(LIST_JS)}


def inside(pg, box):
    w, h = pg.evaluate("() => [window.innerWidth, window.innerHeight]")
    return box[0] >= 0 and box[1] >= 0 and box[2] <= w and box[3] <= h


def middle(b):
    return (b[0] + b[2]) / 2, (b[1] + b[3]) / 2


def is_open(pg):
    return pg.evaluate("() => document.getElementById('context-menu').style.display === 'block'")


@pytest.mark.parametrize('how', ['hover', 'click'])
def test_a_box_is_powered_from_the_tray_docked_right(page, how):
    """The owner's gesture: right-click output 1's free circuit 2 in the tray
    on the right, and pick the last of the sixteen boxes, moving a few pixels
    at a time from the row into its list."""
    pg, errors = page
    ready(pg)
    at = pg.evaluate(CHIP_JS, [1, 2])
    assert at['x'] > 1200, 'the tray is on the right'
    pg.mouse.click(at['x'], at['y'], button='right')
    row = rows(pg)['hw-bp-s0']
    x, y = middle(row['row'])
    pg.mouse.move(x, y, steps=6)
    if how == 'click':
        pg.mouse.down()
        pg.mouse.up()
    now = rows(pg)['hw-bp-s0']
    assert now['open'] and inside(pg, now['list']), now
    assert now['list'][2] <= now['row'][0] + 1, ('left of the menu', now)
    # over the edge a pixel at a time: the list stays open all the way
    for px in range(int(now['row'][0]) + 4, int(now['list'][2]) - 6, -1):
        pg.mouse.move(px, y)
        assert rows(pg)['hw-bp-s0']['open'], px
    last = pg.locator('#context-menu [data-action="hw-bp-s0-15"]').bounding_box()
    pg.mouse.move(last['x'] + 20, y, steps=10)
    pg.mouse.move(last['x'] + 20, last['y'] + last['height'] / 2, steps=20)
    pg.mouse.click(last['x'] + 20, last['y'] + last['height'] / 2)
    pg.wait_for_timeout(150)
    got = pg.evaluate("() => Object.values(window.app.project.boxPower || {}).map(r => r.at)")
    assert got == [{'kind': 'distro', 'distroId': 'd1', 'number': 1, 'tail': 2}]
    assert not is_open(pg) and not errors


def test_every_list_of_the_menu_opens_by_a_click_inside_the_window(page):
    """Each row with a list, on a circuit's first cabinet by the window's
    right and bottom edge: a click opens it whole inside the window and
    closes the one before; a second click leaves it open; hover on another
    row shows that one alone and the held one is back after it."""
    pg, errors = page
    ready(pg)
    pg.evaluate("() => { const a = window.app; a.selectLayer(a.project.layers[0]); window.canvasRenderer.render(); }")
    at = pg.evaluate(POINT_JS, ['WALL', 0, 0])
    w, h = pg.evaluate("() => [window.innerWidth, window.innerHeight]")
    for spot in ('where it is', 'the corner'):
        pg.mouse.click(at['x'], at['y'], button='right')
        if spot == 'the corner':
            # the same menu, where a right-click down there opens it
            pg.evaluate("""([w, h]) => { const m = document.getElementById('context-menu'), r = m.getBoundingClientRect();
                m.style.left = `${w - r.width - 8}px`; m.style.top = `${h - r.height - 8}px`; }""", [w, h])
        have = rows(pg)
        assert {'beach-menu', 'hw-bp-s0', 'hw-bp-s1'} <= set(have), have
        order = list(have)
        for k, action in enumerate(order):
            pg.mouse.click(*middle(have[action]['row']))
            now = rows(pg)
            assert is_open(pg), action
            assert [a for a in order if now[a]['open']] == [action], (action, now)
            assert inside(pg, now[action]['list']), (spot, action, now[action])
            pg.mouse.click(*middle(have[action]['row']))
            assert rows(pg)[action]['open'] and is_open(pg), action
            other = order[(k + 1) % len(order)]
            pg.mouse.move(*middle(have[other]['row']), steps=3)
            assert [a for a in order if rows(pg)[a]['open']] == [other], (action, other)
            # (off every row a moment: the one the click holds, never both)
            pg.mouse.move(5, 5)
            assert len([a for a in order if rows(pg)[a]['open']]) == 1, action
            pg.wait_for_timeout(400)
            assert [a for a in order if rows(pg)[a]['open']] == [action], action
        pg.keyboard.press('Escape')
        assert not is_open(pg)
        assert not any(r['open'] for r in rows(pg).values())
    # a click elsewhere closes it, and the next menu opens with none held
    pg.mouse.click(at['x'], at['y'], button='right')
    pg.mouse.click(*middle(rows(pg)['beach-menu']['row']))
    pg.mouse.click(700, 60)
    assert not is_open(pg)
    pg.mouse.click(at['x'], at['y'], button='right')
    pg.mouse.move(5, 5)
    assert not any(r['open'] for r in rows(pg).values())
    pg.keyboard.press('Escape')
    assert not errors


@pytest.mark.parametrize('size', [(560, 700), (420, 420)])
def test_a_narrow_window_still_shows_the_whole_list(page, size):
    """No room on either side: the list opens inside the window, off the row
    it belongs to, so the click that opens it never picks its first entry;
    taller than the window, it scrolls."""
    pg, errors = page
    ready(pg)
    pg.set_viewport_size({'width': size[0], 'height': size[1]})
    try:
        pg.wait_for_timeout(200)
        pg.evaluate("""() => { const a = window.app; a._prepareBoxPowerMenu = () => ({ items: [], slots: [
            a._boxPowerSlot('Power a breakout box from D1 circuit 2', { kind: 'distro', distroId: 'd1', number: 1, tail: 2 }, () => 'x')] });
            a.showContextMenu(window.innerWidth / 2, window.innerHeight / 3); }""")
        row = rows(pg)['hw-bp-s0']
        pg.mouse.click(*middle(row['row']))
        now = rows(pg)['hw-bp-s0']
        assert now['open'] and inside(pg, now['list']), now
        assert now['list'][1] >= now['row'][3] - 1 or now['list'][3] <= now['row'][1] + 1, now
        assert pg.evaluate("() => window.app.project.boxPower || null") in (None, {})
        pg.locator('#context-menu [data-action="hw-bp-s0-15"]').click()
        pg.wait_for_timeout(100)
        assert len(pg.evaluate("() => Object.keys(window.app.project.boxPower)")) == 1
    finally:
        pg.evaluate("() => { delete window.app._prepareBoxPowerMenu; window.app.hideContextMenu(); }")
        pg.set_viewport_size({'width': 1700, 'height': 1000})
        pg.wait_for_timeout(200)
    assert not errors


def test_the_menu_bars_own_lists_still_open(page):
    """Recent Files, Layouts and Guides: open on hover, beside their menu."""
    pg, errors = page
    for menu, action in (('file', 'recent-files'), ('view', 'layouts'), ('help', 'guides')):
        pg.locator(f'[data-menu="{menu}"]').first.click()
        row = pg.locator(f'#menu-{menu} [data-action="{action}"]')
        row.hover()
        sub = row.locator(':scope > .menu-submenu')
        assert sub.is_visible(), action
        pin = pg.evaluate("() => document.querySelectorAll('.menu-submenu-pinned').length")
        assert pin == 0
        pg.mouse.click(800, 400)
        assert not sub.is_visible(), action
    assert not errors


def test_the_pointer_can_stop_anywhere_between_a_row_and_its_list(page):
    """Recent Files, Layouts and Guides (owner, 2026-12-22): there was a gap
    between the menu and the list, and a pointer in it closed the list. Half
    a pixel at a time from the row into the list, stopping at each."""
    pg, errors = page
    for menu, action in (('file', 'recent-files'), ('view', 'layouts'), ('help', 'guides')):
        pg.locator(f'[data-menu="{menu}"]').first.click()
        row = pg.locator(f'#menu-{menu} [data-action="{action}"]')
        row.hover()
        sub = row.locator(':scope > .menu-submenu')
        at, to = row.bounding_box(), sub.bounding_box()
        y = at['y'] + at['height'] / 2
        x, end = at['x'] + at['width'] - 6, to['x'] + 8
        assert end > x, action
        while x <= end:
            pg.mouse.move(x, y)
            assert sub.is_visible(), f'{action}: closed at x {x}, the row ends at {at["x"] + at["width"]}, the list starts at {to["x"]}'
            x += 0.5
        pg.mouse.click(800, 400)
        assert not sub.is_visible(), action
    assert not errors


def test_the_pointer_can_go_straight_to_an_entry_further_down(page):
    """On the way from the row to an entry lower in its list the pointer
    crosses the rows below, and that closed the list (owner, 2026-12-22).
    It stays a moment, closes when the pointer stays off it, and gives way
    at once to another row's list, unless that row is only crossed on the
    way to the open one."""
    pg, errors = page
    pg.locator('[data-menu="help"]').first.click()
    row = pg.locator('#menu-help [data-action="guides"]')
    row.hover()
    sub = row.locator(':scope > .menu-submenu')
    last = sub.locator('.menu-option').last
    a, b = row.bounding_box(), last.bounding_box()
    x0, y0 = a['x'] + a['width'] - 30, a['y'] + a['height'] / 2
    x1, y1 = b['x'] + 40, b['y'] + b['height'] / 2
    crossed = False
    for i in range(1, 11):
        pg.mouse.move(x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10)
        crossed = crossed or not row.evaluate('(r) => r.matches(":hover")')
        assert sub.is_visible(), i
    assert crossed and last.evaluate('(r) => r.matches(":hover")')
    pg.wait_for_timeout(500)
    assert sub.is_visible()                    # it is the pointer's now, no clock on it
    # off it and staying off it: it closes
    pg.locator('#menu-help > .menu-option:not(.menu-has-submenu)').first.hover()
    pg.wait_for_timeout(500)
    assert not sub.is_visible()
    # across a row with a list of its own on that way: it waits, and opens
    # once the pointer stays on it
    pg.mouse.move(x0, y0)
    other = pg.evaluate_handle("""() => { const r = document.querySelector('#menu-help [data-action="guides"]');
        const c = r.cloneNode(true); c.id = 'zz-other'; r.after(c); return c; }""")
    try:
        z = other.bounding_box()
        pg.mouse.move(x0 + 8, z['y'] + z['height'] / 2)
        lists = "(o) => [...document.querySelectorAll('#menu-help [data-action=\"guides\"] > .menu-submenu')]" \
                ".map(e => getComputedStyle(e).display !== 'none')"
        assert pg.evaluate(lists) == [True, False]
        pg.wait_for_function("() => getComputedStyle(document.querySelector('#zz-other > .menu-submenu')).display !== 'none'")
        assert pg.evaluate(lists) == [False, True]
    finally:
        pg.evaluate("() => document.getElementById('zz-other').remove()")
    # two rows with a list each, one right after the other: one list at a time
    pg.evaluate("""() => { const r = document.querySelector('#menu-help [data-action="guides"]'), c = r.cloneNode(true);
        c.id = 'zz-row'; c.querySelectorAll('[id]').forEach(e => e.removeAttribute('id')); r.after(c); }""")
    try:
        pg.mouse.move(x0, y0)
        assert pg.locator('#menu-help [data-action="guides"] > .menu-submenu').first.is_visible()
        pg.locator('#zz-row').hover(position={'x': 20, 'y': 8})
        shown = pg.evaluate("""() => [...document.querySelectorAll('#menu-help [data-action="guides"] > .menu-submenu')]
            .map(e => getComputedStyle(e).display !== 'none')""")
        assert shown == [False, True]
    finally:
        pg.evaluate("() => document.getElementById('zz-row').remove()")
    pg.mouse.click(800, 400)
    assert not errors

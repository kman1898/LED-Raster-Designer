"""View > Show Paperwork (app-paperwork.js): the binder's pages for the tab
that is open, painted as they will export, in a panel over the app.

What this file pins:

* It opens in the app: no browser window, tab or print dialog is opened
  (exports save files directly and the app never opens a window you have
  to close), and the module never calls window.open or window.print.
* It shows the open tab's pages and follows a tab switch while open.
* Close, Escape and a click outside put it away.

Run:
    <venv python> scripts/run_tests.py --files tests/test_show_paperwork.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

SRC = os.path.join(HERE, '..', 'src', 'static', 'js', 'app-paperwork.js')


def test_the_module_opens_no_window_and_prints_nothing():
    text = open(SRC, encoding='utf-8').read()
    for call in ('window.open(', 'window.print(', '.print()', 'target="_blank"'):
        assert call not in text, call


pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.popups = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    context.on('page', lambda p: pg.popups.append(p.url))
    open_app(pg, e2e_server)
    yield pg
    context.close()


def _count(pg):
    pg.wait_for_function(
        "() => !/painting/.test(document.getElementById('paperwork-count').textContent)")
    return pg.text_content('#paperwork-count')


def test_it_shows_the_open_tabs_pages_in_the_app_and_follows_the_tab(page):
    pg = page
    pg.click('.view-tab[data-mode="pixel-map"]')
    pg.evaluate("() => window.app.handleMenuAction('show-paperwork')")
    pg.wait_for_selector('#paperwork-modal', state='visible')
    words = _count(pg)
    assert words.startswith('Pixel Map: '), words
    shown = pg.locator('#paperwork-grid figure').count()
    assert words == f"Pixel Map: {shown} page{'' if shown == 1 else 's'}"
    assert shown >= 1
    # a page double-clicked shows large (a click picks it, for Combine),
    # and a click puts it back
    pg.dblclick('#paperwork-grid figure >> nth=0')
    assert pg.is_visible('#paperwork-big')
    pg.click('#paperwork-big')
    assert not pg.is_visible('#paperwork-big')
    # a tab switch while it is open paints that tab's pages (the panel
    # covers the tabs, so the switch is made the way a shortcut makes it)
    pg.evaluate("() => document.querySelector('.view-tab[data-mode=\"rigging\"]').click()")
    pg.wait_for_function(
        "() => document.getElementById('paperwork-count').textContent.startsWith('Header/Footer')")
    _count(pg)
    pg.click('#paperwork-close')
    assert not pg.is_visible('#paperwork-modal')
    # Escape puts it away too
    pg.evaluate("() => window.app.handleMenuAction('show-paperwork')")
    pg.wait_for_selector('#paperwork-modal', state='visible')
    _count(pg)
    pg.focus('#paperwork-refresh')
    pg.keyboard.press('Escape')
    assert not pg.is_visible('#paperwork-modal')
    pg.evaluate("() => document.querySelector('.view-tab[data-mode=\"pixel-map\"]').click()")
    assert pg.popups == [], pg.popups
    assert pg.errors == [], pg.errors

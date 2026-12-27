"""View > Show Paperwork (app-paperwork.js): the binder's pages for the tab
that is open, painted as they will export, in a panel over the app.

What this file pins:

* It opens in the app: no browser window, tab or print dialog is opened
  (exports save files directly and the app never opens a window you have
  to close), and the module never calls window.open or window.print.
* It shows the open tab's pages and follows a tab switch while open.
* Close, Escape and a click outside put it away.
* Export Binder saves the whole binder, the pages as the panel shows them,
  and a right-click has a menu wherever it lands in the panel.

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


# ── exporting from the panel, and its right-click menu ────────────────────

STUB_SAVE = """(answer) => {
    const app = window.app;
    if (window.__realFetch) return;
    window.__realFetch = window.fetch;
    window.__sent = [];
    window.fetch = function (url, o) {
        if (String(url).includes('/api/export/pdf-from-pages')) window.__sent.push(JSON.parse(o.body).pages.map(p => p.name));
        return window.__realFetch.apply(this, arguments);
    };
    window.__answer = { saved: true, cancelled: false, path: 'C:/x/Show.pdf', how: 'native' };
    window.__saves = [];
    app.saveBlobWithPicker = async (blob, name) => { window.__saves.push([name, blob.size]); return window.__answer; };
}"""
UNSTUB = "() => { window.fetch = window.__realFetch; delete window.__realFetch; delete window.app.saveBlobWithPicker; }"
ROWS = "() => [...document.querySelectorAll('#paperwork-ctx [data-pw-act]')].map(r => r.firstChild.textContent)"


def _open_all(pg):
    pg.evaluate("() => window.app.handleMenuAction('show-paperwork')")
    pg.wait_for_selector('#paperwork-modal', state='visible')
    _count(pg)
    pg.click('#paperwork-view-all')
    return _count(pg)


def _captions(pg):
    return pg.eval_on_selector_all('#paperwork-grid figcaption b', 'els => els.map(e => e.textContent)')


def _export(pg, click):
    n = pg.evaluate("() => window.__sent.length")
    click()
    pg.wait_for_function("(n) => window.__sent.length > n && !document.getElementById('paperwork-export').disabled", arg=n)
    return pg.evaluate("() => window.__sent[window.__sent.length - 1]")


def test_export_binder_saves_the_pages_the_panel_shows(page):
    pg = page
    _open_all(pg)
    pg.evaluate(STUB_SAVE)
    try:
        assert '\u00c2' not in pg.text_content('#paperwork-title')
        full = _captions(pg)
        assert len(full) >= 2
        assert len(_export(pg, lambda: pg.click('#paperwork-export'))) == len(full)
        note = pg.text_content('#paperwork-note')
        assert note == f'Binder exported: {len(full)} pages, C:/x/Show.pdf'
        assert pg.evaluate("() => window.__saves[0][0].endsWith('.pdf') && window.__saves[0][1] > 1000")
        # a page removed by right-click is not in the file; the panel stays up
        pg.click('#paperwork-grid figure >> nth=1', button='right')
        assert pg.evaluate(ROWS) == ['Combine', 'Split', 'See it large', 'Remove from the binder', 'Export Binder']
        pg.click('#paperwork-ctx [data-pw-act="remove"]')
        _count(pg)
        sent = _export(pg, lambda: pg.click('#paperwork-export'))
        assert len(sent) == len(_captions(pg)) < len(full)
        # Put back, by right-click on the removed page
        pg.click('.paperwork-gone', button='right')
        assert pg.evaluate(ROWS) == ['Put back', 'Export Binder']
        pg.click('#paperwork-ctx [data-pw-act="putback"]')
        _count(pg)
        assert _captions(pg) == full
        # a right-click off the pages still has Export Binder; from This tab
        # it is the whole binder too
        pg.click('#paperwork-view-tab')
        _count(pg)
        pg.click('.paperwork-hint', button='right')
        assert pg.evaluate(ROWS) == ['Export Binder']
        assert len(_export(pg, lambda: pg.click('#paperwork-ctx [data-pw-act="export"]'))) == len(full)
        # See it large
        pg.click('#paperwork-grid figure >> nth=0', button='right')
        pg.click('#paperwork-ctx [data-pw-act="large"]')
        assert pg.is_visible('#paperwork-big')
        pg.click('#paperwork-big')
        # a cancel in the Save box says nothing was exported by saying nothing
        pg.evaluate("() => { window.__answer = { saved: false, cancelled: true }; }")
        _export(pg, lambda: pg.click('#paperwork-export'))
        assert not pg.is_visible('#paperwork-note')
        # a save that failed says so
        pg.evaluate("() => { window.__answer = { saved: false, cancelled: false }; }")
        _export(pg, lambda: pg.click('#paperwork-export'))
        assert pg.text_content('#paperwork-note').startswith('The binder could not be saved')
        assert pg.is_visible('#paperwork-modal')
    finally:
        pg.evaluate(UNSTUB)
        pg.click('#paperwork-close')
    assert pg.popups == [] and pg.errors == [], (pg.popups, pg.errors)


def test_several_pages_removed_by_right_click_are_one_undo_step(page):
    pg = page
    _open_all(pg)
    full = _captions(pg)
    at = pg.evaluate("() => window.app.historyIndex")
    pg.click('#paperwork-grid .paperwork-unit >> nth=0')
    pg.click('#paperwork-grid .paperwork-unit >> nth=1', modifiers=['Shift'])
    pg.click('#paperwork-grid .paperwork-unit >> nth=1', button='right')
    assert 'Remove 2 pages from the binder' in pg.evaluate(ROWS)
    pg.click('#paperwork-ctx [data-pw-act="remove"]')
    _count(pg)
    assert pg.evaluate("() => window.app.historyIndex") == at + 1
    assert pg.locator('.paperwork-gone').count() == 2
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_function("() => !document.querySelector('.paperwork-gone')")
    _count(pg)
    assert _captions(pg) == full
    pg.click('#paperwork-close')
    assert pg.errors == [], pg.errors


def test_a_show_kept_simple_opens_simple_without_the_export_window(page):
    """The panel read the Export window's boxes, which hold the show's own
    choices only once that window has opened: a Simple show opened afresh
    painted, and now would export, a Full binder."""
    pg = page
    pg.evaluate("""async () => { const a = window.app;
        a._stageBinderChoices({ ...a.binderPageOptions(), mode: 'simple' }); await a._persistBinderInfo(); }""")
    open_app(pg)
    assert pg.evaluate("() => window.app.binderChoices().mode") == 'simple'
    _open_all(pg)
    assert pg.evaluate("() => window.app._pw.opts.mode") == 'simple'
    pg.click('#paperwork-close')
    # a change made in the Export window and not exported is not undone
    pg.evaluate("() => { document.getElementById('export-binder-mode-simple').checked = false; document.getElementById('export-binder-mode-full').checked = true; }")
    _open_all(pg)
    assert pg.evaluate("() => window.app._pw.opts.mode") == 'full'
    pg.click('#paperwork-close')
    assert pg.errors == [], pg.errors

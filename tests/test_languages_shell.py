"""The app's own windows in the pretend language (?lang=qps): Preferences,
the shortcuts, Colors, the log, the start page, the messages and the
banners, and the menus the dock chips and the maps add.

Every word they show is translated, and one two fifths longer is neither
cut off nor over another. test_languages_ui.py has the pages, the toolbar
and the menus.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_shell.py
"""
import json
import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import i18n  # noqa: E402
import test_hardware_dock  # noqa: E402
from test_binder_combine import SEED_JS  # noqa: E402
from test_languages_ui import CUT_JS, _left, _open  # noqa: E402

LOOK = os.environ.get('LRD_LOOK')       # a folder for pictures, to look at them


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def pretend(e2e_server, pw_browser):
    pg = _open(pw_browser, e2e_server + '/?lang=qps')
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(500)
    yield pg
    assert not pg.errors, pg.errors
    assert pg.evaluate("() => [...lrdI18n.seen.early, ...lrdI18n.seen.unlisted]") == []
    pg.context.close()


def _look(pg, root, name, known=()):
    """Nothing under ROOT is English still, cut off or over another."""
    pg.wait_for_selector(root, state='visible')
    pg.wait_for_timeout(200)
    if LOOK:
        pg.screenshot(path=os.path.join(LOOK, f'{name}.png'))
    left = [t for t in _left(pg, root) if t not in known]
    cut = pg.evaluate(CUT_JS, root)
    assert not left and not cut, json.dumps({'english': left, 'cut': cut}, ensure_ascii=False, indent=1)


@pytest.mark.parametrize('tab', ['wall', 'look', 'palettes', 'data', 'power', 'distros', 'binder', 'pull', 'stock', 'controls'])
def test_preferences(pretend, tab):
    pretend.evaluate("(t) => { window.app.openPreferencesModal(); window.app.showPreferencesTab(t); }", tab)
    try:
        _look(pretend, '#preferences-modal', f'prefs-{tab}')
    finally:
        pretend.click('#preferences-cancel')
        pretend.wait_for_selector('#preferences-modal', state='hidden')


def test_the_keyboard_and_mouse_page(pretend):
    pretend.evaluate("() => window.app.openShortcutsModal()")
    try:
        _look(pretend, '#shortcuts-modal', 'shortcuts')
        # keys alone are named as the menus name them
        keys = pretend.evaluate("() => _tKeys('Ctrl+Shift+1')")
        assert '«Sh' in keys
        assert pretend.text_content('#shortcuts-modal [data-sc-control="fitToView"]') == keys
    finally:
        pretend.click('#shortcuts-close')


def test_the_log_window(pretend):
    # (a line of every area: each one in the log has a button)
    pretend.evaluate("""() => { for (const area of ['pixelmap', 'cabinet', 'data', 'power', 'rigging', '3d', 'idm', 'phone', 'pad',
        'output', 'binder', 'export', 'processor', 'fiber', 'distro', 'history', 'sync', 'file', 'prefs', 'guide', 'render', 'app'])
        sendClientLog('area_seen', {}, { area }); }""")
    pretend.wait_for_timeout(600)
    pretend.evaluate("() => window.app.openLogsModal()")
    try:
        pretend.wait_for_selector('#logs-areas .logs-chip[data-area="idm"]')
        assert pretend.text_content('#logs-areas .logs-chip[data-area="idm"]') == 'IDM'
        # (the log's own lines are English)
        _look(pretend, '#logs-modal .modal-content', 'logs', known=_left(pretend, '#logs-readable'))
    finally:
        pretend.click('#logs-close')


@pytest.mark.parametrize('tab', ['wheel', 'sliders', 'palettes', 'image', 'pencils'])
def test_the_colors_window(pretend, tab):
    pretend.evaluate("(t) => { LRDColorWindow.open(null, '#e22330'); LRDColorWindow.selectTab(t, true); }", tab)
    try:
        _look(pretend, '.lrd-cw-window', f'colors-{tab}')
    finally:
        pretend.evaluate("() => LRDColorWindow.close()")


def test_the_start_page(pretend):
    pretend.evaluate("() => window.app.openStartPage('test')")
    try:
        _look(pretend, '#start-page-modal', 'start')
    finally:
        pretend.evaluate("() => { document.getElementById('start-page-modal').style.display = 'none'; }")


def test_the_unsaved_changes_question(pretend):
    for what in ('new', 'open', 'quit', 'update'):
        pretend.evaluate("""(w) => {
            window.__lrdAskUnsaved = true;
            window.app.projectHasUnsavedChanges = () => true;
            window.__asked = window.app.confirmUnsavedChanges(w);
        }""", what)
        try:
            _look(pretend, '#unsaved-changes-modal', f'unsaved-{what}')
        finally:
            pretend.keyboard.press('Escape')
            pretend.evaluate("""async () => {
                delete window.app.projectHasUnsavedChanges;
                window.__lrdAskUnsaved = false;
                await window.__asked;
            }""")


@pytest.mark.parametrize('name, answer', [
    ('available', {'available': True, 'can_install': True, 'latest_version': '9.9.9', 'current_version': '1.8.0',
                   'download_url': 'https://example.com'}),
    ('link', {'available': True, 'can_install': False, 'latest_version': '9.9.9', 'current_version': '1.8.0',
              'download_url': 'https://example.com'}),
])
def test_the_update_banner(pretend, name, answer):
    pretend.route('**/api/update/check*', lambda r: r.fulfill(json=answer))
    pretend.route('**/api/update/status*', lambda r: r.fulfill(json={'state': 'idle'}))
    try:
        pretend.evaluate("""() => document.querySelector('.menu-option[data-action="check-updates"]')
            .dispatchEvent(new MouseEvent('click', { bubbles: true }))""")
        _look(pretend, '#update-banner', f'update-{name}')
    finally:
        pretend.click('#update-banner-dismiss')
        pretend.unroute('**/api/update/check*')
        pretend.unroute('**/api/update/status*')


RIGHT_CLICKS_JS = """(tab) => {
    const out = [], c = window.canvasRenderer, box = c.canvas.getBoundingClientRect();
    for (const l of window.app.project.layers) {
        const p = l.panels[0];
        out.push([box.left + (p.x + p.width / 2) * c.zoom + c.panX, box.top + (p.y + p.height / 2) * c.zoom + c.panY, l.name]);
    }
    const kinds = new Set();
    for (const chip of document.querySelectorAll('#hardware-dock [data-hwdock-payload]')) {
        const r = chip.getBoundingClientRect(), kind = JSON.parse(chip.dataset.hwdockPayload).kind;
        if (r.width < 4 || r.bottom > innerHeight || kinds.has(kind + chip.className)) continue;
        kinds.add(kind + chip.className);
        out.push([r.left + Math.min(12, r.width / 2), r.top + Math.min(8, r.height / 2), kind]);
    }
    return out;
}"""


def _menu_texts():
    """The sentences on the translators' list, their {values} open: one of
    them in a menu in English is a miss, a screen's or a port's name is not."""
    with open(os.path.join(i18n.I18N_DIR, 'strings.json'), encoding='utf-8') as fh:
        listed = json.load(fh)
    keys = [part for key in listed for part in key.split(i18n.PLURAL_SEP)]
    return [re.compile('.+'.join(re.escape(bit) for bit in i18n.FILL_RE.split(key)[::2]))
            for key in keys if len(i18n.FILL_RE.sub(' ', key).split()) > 2]


def test_the_menus_of_the_runs_and_the_tray(e2e_server, pw_browser):
    """A right-click on a port run, a circuit run and every kind of chip in
    the tray: what it can clear, unplug, share or take over."""
    pg = _open(pw_browser, e2e_server + '/?lang=qps')
    try:
        pg.evaluate(test_hardware_dock.SEED_JS)
        pg.reload()
        pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)")
        seen, wrong, ours = [], {}, _menu_texts()
        for tab in ('data-flow', 'power'):
            pg.click(f'.view-tab[data-mode="{tab}"]')
            pg.wait_for_timeout(700)
            for x, y, what in pg.evaluate(RIGHT_CLICKS_JS, tab):
                pg.mouse.click(x, y, button='right')
                pg.wait_for_timeout(120)
                if not pg.is_visible('#context-menu'):
                    continue
                seen.append(f'{tab} {what}')
                bad = [t for t in _left(pg, '#context-menu') if any(r.match(t.replace('title: ', '')) for r in ours)]
                bad += pg.evaluate(CUT_JS, '#context-menu')
                if LOOK:
                    pg.screenshot(path=os.path.join(LOOK, f'menu-{tab}-{len(seen)}.png'))
                if bad:
                    wrong[seen[-1]] = bad
                pg.keyboard.press('Escape')
        assert not wrong, json.dumps(wrong, ensure_ascii=False, indent=1)
        assert len(seen) >= 6, seen
        assert pg.evaluate("() => [...lrdI18n.seen.early, ...lrdI18n.seen.unlisted]") == []
    finally:
        pg.context.close()


def test_the_server_gone_page(e2e_server, pw_browser):
    pg = _open(pw_browser, e2e_server + '/?lang=qps')
    try:
        pg.evaluate("() => window.app._linkDown('quit:test')")
        _look(pg, '#server-gone-overlay', 'server-gone')
    finally:
        pg.context.close()


def test_the_page_says_its_language_in_the_log(e2e_server, pw_browser):
    """Once as the page starts, so a report of an odd word can be read."""
    context = pw_browser.new_context(locale='en-US')
    try:
        context.add_init_script("""window.sent = []; const send = navigator.sendBeacon.bind(navigator);
            navigator.sendBeacon = (url, blob) => { if (blob && blob.text) blob.text().then(t => window.sent.push(t)); return send(url, blob); };""")
        pg = context.new_page()
        pg.goto(e2e_server + '/?lang=qps')
        pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)")
        pg.wait_for_timeout(1500)
        sent = pg.evaluate('() => window.sent')
        said = [s for s in sent if 'page_language' in s]
        assert len(said) == 1 and '"language":"qps"' in said[0].replace(' ', ''), sent[:5]
    finally:
        context.close()

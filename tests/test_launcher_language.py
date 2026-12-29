"""The launcher in the app's languages (launcher_settings.py tr).

* It goes by the language last picked in the app on this computer, then by
  the computer's own, then English, and only by one that is on offer.
* A pick on this computer shows in its menu and window at once; a pick on
  a tablet is the tablet's alone.
* A language file missing or broken leaves it English: it always starts.
* The window's page is English by itself and is given its words. Longer
  ones fit the window, which cannot be resized.
* Quit's question is in the language wherever it is asked: in the window,
  or in the system's own message box, which answers with the button's name.

Run:
    <venv python> scripts/run_tests.py --files tests/test_launcher_language.py
"""
import json
import os
import sys
import types

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'src')
sys.path.insert(0, HERE)
sys.path.insert(0, SRC)

import i18n  # noqa: E402
import launcher_settings  # noqa: E402
import launcher_window  # noqa: E402


@pytest.fixture
def words(monkeypatch, tmp_path):
    """German on offer and French a draft; no computer language; nothing
    of this computer's own settings read or written."""
    files = {
        'strings.json': {},
        'languages.json': {'en': {'name': 'English', 'state': 'checked'}, 'de': {'name': 'Deutsch', 'state': 'new'},
                           'fr': {'name': 'Français', 'state': 'draft'}},
        'de.json': {'Show Launcher': 'Starter zeigen', 'All Interfaces': 'Alle Schnittstellen', 'Running': 'Läuft',
                    'Address: {url}': 'Adresse: {url}', 'Port': 'Anschluss',
                    'Quit LED Raster Designer': 'LED Raster Designer beenden'},
    }
    for name, data in files.items():
        (tmp_path / name).write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    monkeypatch.setattr(i18n, 'I18N_DIR', str(tmp_path))
    monkeypatch.setattr(i18n, 'on_pick_here', None)
    monkeypatch.setattr(launcher_settings, '_followed', None)
    monkeypatch.setattr(launcher_settings, 'computer_languages', lambda: [])
    saved = []
    monkeypatch.setattr(launcher_settings, 'save_settings', lambda s: saved.append(dict(s)))
    i18n._files.clear()
    yield types.SimpleNamespace(folder=tmp_path, saved=saved)
    i18n._files.clear()


def _computer(monkeypatch, *tags):
    monkeypatch.setattr(launcher_settings, 'computer_languages', lambda: list(tags))


def test_the_last_pick_then_the_computer_s_language_then_english(words, monkeypatch):
    assert launcher_settings.launcher_language() == 'en'
    _computer(monkeypatch, 'nl_NL', 'de_AT')
    assert launcher_settings.launcher_language() == 'de'
    _computer(monkeypatch, 'fr_FR')                 # (a draft)
    assert launcher_settings.launcher_language() == 'en'
    _computer(monkeypatch, 'de_DE')
    launcher_settings.follow_language({'language': 'en'}, lambda: None)
    assert launcher_settings.launcher_language() == 'en'
    launcher_settings.follow_language({'language': 'fr'}, lambda: None)
    assert launcher_settings.launcher_language() == 'de'


def test_the_computer_says_its_languages():
    """Whatever this computer is set to: it answers with tags."""
    tags = launcher_settings.computer_languages()
    assert isinstance(tags, list) and all(isinstance(t, str) for t in tags)


def test_a_text_and_its_values(words, monkeypatch):
    said = i18n.say('Address: {url}', url='http://x/')
    assert launcher_settings.tr(said) == 'Address: http://x/'
    _computer(monkeypatch, 'de')
    assert launcher_settings.tr(said) == 'Adresse: http://x/' and said == 'Address: http://x/'
    assert launcher_settings.tr(i18n.say('Hide')) == 'Hide'      # (not in the file)
    assert launcher_settings.tr('as it is') == 'as it is'


@pytest.mark.parametrize('name, data', [
    ('languages.json', None), ('languages.json', '{'), ('languages.json', '[1]'), ('languages.json', '{"en": 3}'),
    ('de.json', None), ('de.json', '{"Port": '), ('de.json', '{"Port": 7, "Running": {}}'), ('de.json', b'\xff\xfe\x00'),
])
def test_a_missing_or_broken_language_file_leaves_the_launcher_english(words, monkeypatch, name, data):
    _computer(monkeypatch, 'de')
    path = words.folder / name
    path.unlink()
    if data is not None:
        path.write_bytes(data if isinstance(data, bytes) else data.encode())
    i18n._files.clear()
    monkeypatch.setattr(launcher_window, 'get_available_browsers', lambda: [('default', 'x')])
    assert launcher_settings.tr(i18n.say('Port')) == 'Port'
    state = launcher_window.LauncherAPI({'interface': '127.0.0.1', 'port': 8050}).get_state()
    assert state['texts'].get('Port', 'Port') == 'Port' and state['texts'].get('Running', 'Running') == 'Running'
    assert dict(state['interfaces'])['0.0.0.0'] == 'All Interfaces'


def test_a_computer_that_cannot_say_its_language_gets_english(words, monkeypatch):
    def broken():
        raise OSError('no answer')
    monkeypatch.setattr(launcher_settings, 'computer_languages', broken)
    assert launcher_settings.launcher_language() == 'en'


def test_a_pick_on_this_computer_is_the_launcher_s_too(client, words):
    settings, shown = {'port': 8050, 'language': None}, []
    launcher_settings.follow_language(settings, lambda: shown.append(launcher_settings.launcher_language()))
    # a tablet's pick is its own
    r = client.post('/api/language', json={'lang': 'de'}, environ_base={'REMOTE_ADDR': '203.0.113.9'})
    assert r.status_code == 200 and not shown and settings['language'] is None
    r = client.post('/api/language', json={'lang': 'de'})
    assert r.get_json() == {'ok': True, 'lang': 'de'} and shown == ['de']
    assert words.saved[-1] == {'port': 8050, 'language': 'de'}
    client.post('/api/language', json={'lang': 'en'})
    assert shown == ['de', 'en']


def test_a_launcher_that_cannot_follow_never_costs_the_page_its_pick(client, words, monkeypatch):
    def broken(code):
        raise RuntimeError('window gone')
    monkeypatch.setattr(i18n, 'on_pick_here', broken)
    assert client.post('/api/language', json={'lang': 'de'}).status_code == 200


def test_the_tray_menu_is_named_again_after_a_pick(words, monkeypatch):
    class MenuItem:
        def __init__(self, text, action, default=False):
            self.text = text

    class Menu(tuple):
        SEPARATOR = types.SimpleNamespace(text='-')

        def __new__(cls, *entries):
            return tuple(e.text for e in entries)

    class Icon:
        def __init__(self, **kw):
            self.menu, self.updates = kw['menu'], 0

        def run_detached(self):
            pass

        def update_menu(self):
            self.updates += 1

    monkeypatch.setitem(sys.modules, 'pystray', types.SimpleNamespace(Icon=Icon, Menu=Menu, MenuItem=MenuItem))
    monkeypatch.setitem(sys.modules, 'launcher_pc', types.SimpleNamespace(create_tray_icon_image=lambda: None))
    api = launcher_window.LauncherAPI({'port': 8050})
    launcher_settings.follow_language(api.settings, api.language_changed)
    icon = launcher_window._start_tray_windows(api)
    assert icon.menu == ('Show Launcher', 'Open in Browser', '-', 'Quit LED Raster Designer')
    i18n.picked_here('de')
    assert icon.menu == ('Starter zeigen', 'Open in Browser', '-', 'LED Raster Designer beenden') and icon.updates == 1


# ── Quit's question with no launcher window ─────────────────────────────

LANGS = [x['code'] for x in i18n.offered()]
QUESTION = str(launcher_window.QUIT_ASK_TEXT)


def _in(monkeypatch, lang):
    monkeypatch.setattr(launcher_settings, 'launcher_language', lambda: lang)
    return lambda text: i18n.t(text, lang)


@pytest.mark.parametrize('platform', ['darwin', 'linux'])
@pytest.mark.parametrize('lang', LANGS)
def test_the_message_box_answers_by_its_translated_button(monkeypatch, lang, platform):
    """The box says which button by the name it was given: "Speichern" is
    part of "Nicht speichern", and neither is "Don't Save"."""
    import subprocess
    word = _in(monkeypatch, lang)
    monkeypatch.setattr(launcher_window.sys, 'platform', platform)
    said = 'button returned:{}\n' if platform == 'darwin' else '{}\n'
    for press, answer in ((None, 'save'), ("Don't Save", 'discard')):
        ran = []

        def run(cmd, **kw):
            ran.append(cmd)
            if press is None:       # Save: zenity says nothing, its exit code does
                return types.SimpleNamespace(returncode=0, stderr='',
                                             stdout=said.format(word('Save')) if platform == 'darwin' else '')
            return types.SimpleNamespace(returncode=0 if platform == 'darwin' else 1, stderr='',
                                         stdout=said.format(word(press)))
        monkeypatch.setattr(subprocess, 'run', run)
        assert launcher_window._ask_save_natively() == answer
        shown = ran[0][-1] if platform == 'darwin' else '\n'.join(ran[0])
        for text in (QUESTION, 'Save changes?', 'Save', "Don't Save", 'Cancel'):
            assert word(text) in shown.replace('\\"', '"'), text


def test_the_windows_box_names_its_buttons_as_windows_does(monkeypatch):
    """Windows writes Yes and No in its own language, whatever the app is in."""
    import ctypes
    boxes, own = [], {5: '&Oui', 6: '&Non'}
    user32 = types.SimpleNamespace(MessageBoxW=lambda owner, text, title, flags: boxes.append((title, text)) or 6)
    monkeypatch.setattr(launcher_window.sys, 'platform', 'win32')
    monkeypatch.setattr(ctypes, 'windll', types.SimpleNamespace(user32=user32), raising=False)
    word = _in(monkeypatch, 'de')
    assert launcher_window._ask_save_natively(word('The save was canceled, so the app did not quit.')) == 'save'
    user32.MB_GetString = lambda n: own[n]
    launcher_window._ask_save_natively()
    own.update({5: 'はい(&Y)', 6: 'いいえ(&N)'})
    launcher_window._ask_save_natively()
    line = i18n.catalog('de')['{yes} saves the show. {no} quits without saving.']
    assert [b[0] for b in boxes] == [word('Save changes?')] * 3
    assert boxes[0][1].split('\n\n') == [word('The save was canceled, so the app did not quit.'), word(QUESTION),
                                         line.format(yes='Ja', no='Nein')]
    assert boxes[1][1].endswith(line.format(yes='Oui', no='Non'))
    assert boxes[2][1].endswith(line.format(yes='はい', no='いいえ'))


def test_a_save_that_did_not_happen_is_said_in_the_language(monkeypatch):
    import show_file
    word = _in(monkeypatch, 'es')
    failed = word('The show was not saved, so the app did not quit.')
    assert failed != 'The show was not saved, so the app did not quit.'
    assert launcher_window._not_saved_note({'canceled': True}) == word('The save was canceled, so the app did not quit.')
    assert launcher_window._not_saved_note({'error': show_file.MSG_NO_SAVE_WINDOW}) == (
        failed + ' ' + word(str(show_file.MSG_NO_SAVE_WINDOW)))
    assert launcher_window._not_saved_note({'error': 'Permission denied'}) == failed + ' Permission denied'
    assert launcher_window._not_saved_note({}) == failed


def test_the_launcher_s_save_window_is_in_its_language(client, monkeypatch):
    """No page asked for it, so the launcher's language names it; a page's
    save window is in the page's."""
    import routes_dialog
    ran = []
    monkeypatch.setattr(routes_dialog.platform, 'system', lambda: 'Darwin')
    monkeypatch.setattr(routes_dialog, '_run_dialog_command', lambda cmd, what='': ran.append(cmd[-1]) or (None, 'cancelled'))
    monkeypatch.setattr(routes_dialog, 'launcher_language', lambda: 'it')
    routes_dialog.choose_save_file('Show.json')
    client.post('/api/native-dialog/save-file', json={'suggested_name': 'Show.json'}, headers={'X-LRD-Lang': 'fr'})
    assert [f'prompt "{i18n.t("Save File", lang)}"' in cmd for lang, cmd in zip(('it', 'fr'), ran)] == [True, True]


# ── the window's page ──────────────────────────────────────────────────

def _window(pw_browser, state, height):
    """launcher_window.html as the launcher shows it, with a bridge that
    answers STATE. The height is the page's own: the smallest it gets."""
    context = pw_browser.new_context(viewport={'width': 452, 'height': height})
    context.add_init_script(
        'window.state = ' + json.dumps(state) + ';'
        'window.pywebview = { api: { get_state: () => Promise.resolve(window.state) } };')
    pg = context.new_page()
    pg.goto('file:///' + os.path.abspath(launcher_window.HTML_FILE).replace(os.sep, '/').lstrip('/'))
    pg.wait_for_function('() => document.getElementById("iface").options.length > 0')
    return pg


def _state(monkeypatch, lang):
    monkeypatch.setattr(launcher_window, 'launcher_language', lambda: lang)
    monkeypatch.setattr(launcher_settings, 'launcher_language', lambda: lang)
    monkeypatch.setattr(launcher_window, '_server_running', True)
    return launcher_window.LauncherAPI({'interface': '127.0.0.1', 'port': 8050}).get_state()


SHOWN_JS = """() => [...document.querySelectorAll('.lbl, .chk, .btn, .badge, .word, .port-wrap button, .ask-title, .ask-text')]
    .map(e => e.textContent.trim().replace(/\\s+/g, ' '))"""


def test_the_window_shows_its_words_and_goes_back_to_english(pw_browser, monkeypatch):
    english, other = _state(monkeypatch, 'en'), _state(monkeypatch, 'qps')
    assert english['texts'] == {} and other['lang'] == 'qps'
    pg = _window(pw_browser, english, 490)
    try:
        plain = pg.evaluate(SHOWN_JS)
        assert 'Running' in plain and 'Open browser on launch' in plain and not [t for t in plain if '«' in t]
        pg.evaluate('(s) => { window.state = s; requestState(); }', other)
        pg.wait_for_function('() => document.documentElement.lang === "qps"')
        assert [t for t in pg.evaluate(SHOWN_JS) if '«' not in t] == []
        pg.evaluate('(s) => { window.state = s; requestState(); }', {**english, 'running': False})
        pg.wait_for_function('() => document.documentElement.lang === "en"')
        assert pg.evaluate(SHOWN_JS) == ['Stopped' if t == 'Running' else t for t in plain]
    finally:
        pg.context.close()


@pytest.mark.parametrize('height', [490, 512])
def test_longer_words_fit_the_window(pw_browser, monkeypatch, height):
    """The Mac's window leaves its page 490 pixels and Windows' about 512:
    every control is inside, none cut off or over another."""
    from test_languages_ui import CUT_JS
    pg = _window(pw_browser, _state(monkeypatch, 'qps'), height)
    try:
        look = os.environ.get('LRD_LOOK')
        if look:
            pg.screenshot(path=os.path.join(look, f'launcher-{height}.png'))
        assert pg.evaluate('() => document.documentElement.scrollHeight') <= height
        assert pg.evaluate("() => document.querySelector('.footer').getBoundingClientRect().bottom") <= height
        assert pg.evaluate("() => { const b = document.querySelector('.body'); return b.scrollHeight - b.clientHeight; }") <= 0
        cut = pg.evaluate(CUT_JS, '.app')
        assert not cut, cut
        pg.evaluate('() => showQuitAsk()')
        if look:
            pg.screenshot(path=os.path.join(look, f'launcher-ask-{height}.png'))
        cut = pg.evaluate(CUT_JS, '#quit-ask')
        assert not cut, cut
    finally:
        pg.context.close()


@pytest.mark.parametrize('lang', LANGS)
def test_the_quit_question_fits_in_every_language(pw_browser, monkeypatch, lang):
    """The three buttons side by side, and the longest note under the text."""
    import show_file
    from test_languages_ui import CUT_JS
    word = _in(monkeypatch, lang)
    pg = _window(pw_browser, _state(monkeypatch, lang), 490)
    try:
        pg.evaluate("() => { window.pywebview.api.save_and_quit = () => new Promise(r => { window.done = r; });"
                    " showQuitAsk(); }")
        assert [b.inner_text() for b in pg.locator('#quit-ask button').all()] == [
            word('Save'), word("Don't Save"), word('Cancel')]
        look = os.environ.get('LRD_LOOK')
        if look:
            pg.screenshot(path=os.path.join(look, f'quit-{lang}.png'))
        pg.click('#quit-ask-save')
        assert pg.locator('#quit-ask-note').inner_text() == word('Choose where to save the show in the save window.')
        note = launcher_window._not_saved_note({'error': show_file.MSG_NO_SAVE_WINDOW})
        pg.evaluate('(note) => window.done({ note })', note)
        pg.wait_for_function("() => !document.getElementById('quit-ask-save').disabled")
        assert pg.locator('#quit-ask-note').inner_text() == note
        if look:
            pg.screenshot(path=os.path.join(look, f'quit-note-{lang}.png'))
        cut = pg.evaluate(CUT_JS, '#quit-ask')
        assert not cut, cut
        inside = pg.evaluate("""() => { const card = document.querySelector('.ask-card').getBoundingClientRect();
            return [card.top >= 0 && card.bottom <= innerHeight, ...[...document.querySelectorAll('.ask-buttons .btn')].map(b => {
                const r = document.createRange(); r.selectNodeContents(b); const w = r.getBoundingClientRect(),
                      box = b.getBoundingClientRect();
                return w.left >= box.left + 4 && w.right <= box.right - 4 && box.right <= card.right; })]; }""")
        assert inside == [True] * 4, inside
    finally:
        pg.context.close()

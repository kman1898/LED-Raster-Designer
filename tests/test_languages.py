"""The app's languages: the source list, the languages' files and the server's
side (src/i18n.py, scripts/collect_strings.py, routes_language.py).

* static/i18n/strings.json holds exactly the texts the code and the
  templates have: a change to a text without a run of
  scripts/collect_strings.py fails here, with what to do.
* No text is built in a way that cannot be translated.
* Each language's file: no text the app does not have, its {values} and
  <tags> those of the English, its plurals the language's own. A language
  that is offered lacks nothing; a draft may.
* English pages are the templates byte for byte; another language's change
  their words and nothing else.
* Which language a page gets, and what keeps a pick.
* What the server writes: an error with its parts, a file dialog's title,
  the workbook's heads.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages.py
"""
import io
import json
import os
import re
import shutil
import subprocess
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'src'))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))

import collect_strings  # noqa: E402
import i18n  # noqa: E402
from conftest import NODE  # noqa: E402

TEMPLATES = os.path.join(ROOT, 'src', 'templates')
FIX = 'Run scripts/collect_strings.py and commit src/static/i18n/strings.json.'


def _source(name):
    with open(os.path.join(TEMPLATES, name), encoding='utf-8') as fh:
        return fh.read()


def _write(folder, name, data):
    (folder / name).write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')


@pytest.fixture
def two_languages(monkeypatch, tmp_path):
    """An app with two more languages offered: German, checked, and Spanish,
    new. French and Brazilian Portuguese are drafts."""
    _write(tmp_path, 'strings.json', json.loads(_read_list()))
    _write(tmp_path, 'languages.json', {
        'en': {'name': 'English', 'state': 'checked'}, 'es': {'name': 'Español', 'state': 'new'},
        'de': {'name': 'Deutsch', 'state': 'checked'}, 'fr': {'name': 'Français', 'state': 'draft'},
    })
    _write(tmp_path, 'de.json', {'File': 'Datei', 'Save File': 'Datei „sichern“', 'Gear': 'Gerät', 'Position': 'Stelle',
                                 '{n} page || {n} pages': {'one': '{n} Seite', 'other': '{n} Seiten'},
                                 'Open Project': 'Projekt öffnen'})
    _write(tmp_path, 'es.json', {'File': 'Archivo'})
    monkeypatch.setattr(i18n, 'I18N_DIR', str(tmp_path))
    i18n._files.clear()
    i18n._envs.clear()
    yield tmp_path
    i18n._files.clear()
    i18n._envs.clear()


# A language file that is not there, or not what it should be.
BROKEN = [
    ('languages.json', None), ('languages.json', '{'), ('languages.json', '[1]'), ('languages.json', '{"en": 3, "de": "x"}'),
    ('de.json', None), ('de.json', '{"File": '), ('de.json', '[]'), ('de.json', b'\xff\xfe\x00'),
    ('de.json', '{"File": 7, "Save File": {}, "{n} page || {n} pages": {"one": 1, "other": []}}'),
]


def break_file(folder, name, data):
    path = folder / name
    path.unlink()
    if data is not None:
        path.write_bytes(data if isinstance(data, bytes) else data.encode())
    i18n._files.clear()
    i18n._envs.clear()


def _read_list():
    with open(collect_strings.list_path(), encoding='utf-8') as fh:
        return fh.read()


# ── the source list and the languages' files ───────────────────────────

def test_the_list_holds_every_text_and_no_other():
    out = collect_strings.stale()
    assert not out, FIX + '\n' + '\n'.join(out[:40])


@pytest.mark.parametrize('code', [c for c in i18n.languages() if c != 'en'])
def test_a_language_s_file_fits_the_list(code):
    out = collect_strings.problems_in_language(code, i18n.catalog(code), json.loads(_read_list()),
                                               i18n.languages()[code]['state'])
    assert not out, '\n'.join(out[:40])


# The other way to say "you" than the one the app uses in each language.
OTHER_YOU = {
    'de': r"\b([Dd]u|[Dd]ich|[Dd]ir|[Dd]eine?[mnrs]?)\b|(^|[.!?] )(Öffne|Prüfe|Markiere|Wähle|Klicke|Lass|Gib|Nimm|Kopiere)\b",
    'fr': r"\b([Tt]u|[Tt]oi|[Tt]on|[Tt]es)\b",
    'es': r"\b([Uu]sted(es)?|Haga|Elija|Abra|Pulse|Escriba|Seleccione)\b",
    'it': r"\b(Lei|[Vv]oi|[Vv]ostr[oaie]|Scelga|Apra|Prema|Faccia)\b",
    'pt-BR': r"\b([Tt]u|[Tt]eus?|[Tt]uas?|[Vv]ós)\b",
    'zh-CN': '您',
}


@pytest.mark.parametrize('code', sorted(OTHER_YOU))
def test_a_language_says_you_one_way(code):
    wrong = {key: text for key, text in i18n.catalog(code).items() if re.search(OTHER_YOU[code], str(text))}
    assert not wrong, wrong


def test_the_languages_are_the_nine_and_english_is_first():
    langs = i18n.languages()
    assert list(langs) == ['en', 'es', 'fr', 'de', 'pt-BR', 'it', 'ja', 'zh-CN', 'ko']
    assert all(v['state'] in i18n.STATES for v in langs.values())
    assert langs['en']['state'] == 'checked'


def test_what_is_wrong_with_a_file_is_found():
    listed = {'Open {name}': [], 'Close': [], '{n} page || {n} pages': [], 'Open @@ verb': [], 'Pick <1>one</1>': []}
    good = {'Open {name}': 'Abrir {name}', 'Close': 'Cerrar', 'Open @@ verb': 'Abrir', 'Pick <1>one</1>': 'Elija <1>uno</1>',
            '{n} page || {n} pages': {'one': 'una página', 'other': '{n} páginas', 'many': '{n} de páginas'}}
    check = collect_strings.problems_in_language
    assert check('es', good, listed, 'checked') == []

    def one(**change):
        texts = {**good, **{k: v for k, v in change.items()}}
        out = check('es', texts, listed, 'checked')
        assert len(out) == 1, out
        return out[0]
    assert 'not a text of the app' in one(**{'Opne': 'Abrir'})
    assert '{values} and <tags> differ' in one(**{'Open {name}': 'Abrir {nombre}'})
    assert '{values} and <tags> differ' in one(**{'Pick <1>one</1>': 'Elija uno'})
    assert 'empty translation' in one(Close='  ')
    assert 'long dash' in one(Close='Cerrar \u2014 ya')
    assert 'a plural needs' in one(**{'{n} page || {n} pages': '{n} páginas'})
    assert 'no plural of this language' in one(**{'{n} page || {n} pages': {'few': '{n} p', 'other': '{n} p'}})
    # a name inside a sentence may say which one it is: that is no end of
    # the text, and each name has to be in the translation
    named = {'{New @@ a language} marks {n} more.': [], 'Open {Top @@ view}': []}
    assert check('es', {k: k for k in named}, named, 'checked') == []
    for key in named:
        out = check('es', {**{k: k for k in named}, key: key.split('{')[0] + 'algo'}, named, 'checked')
        assert len(out) == 1 and '{values} and <tags> differ' in out[0], out
    short = {k: v for k, v in good.items() if k != 'Close'}
    assert check('es', short, listed, 'draft') == []
    assert check('es', short, listed, 'new') == ["es: missing: 'Close'"]


@pytest.mark.parametrize('code, found', [
    ("_t('Save')", ['Save']),
    ("_t('It\\'s {n}', { n })", ["It's {n}"]),
    ('_t("a" +\n    "b")', ['ab']),
    ("_h(`plain`)", ['plain']),
    ("_tn('{n} page', '{n} pages', n)", ['{n} page || {n} pages']),
    ("_tc('Open', 'verb')", ['Open @@ verb']),
    ("const W = { a: _tk('Power') }; _t(W[k])", ['Power']),
    ("x._t('no'); my_t('no'); // _t('no')", []),
])
def test_the_calls_the_collector_reads(code, found):
    keys, wrong = collect_strings.js_strings(code)
    assert ([k for k, _l in keys], wrong) == (found, [])


@pytest.mark.parametrize('code', [
    "_t(`Save ${name}`)", "_t('Save ' + name)", "_tn('{n} page', word, n)", "_tc('Open')", "_h(`a ${b}`)",
    "`<b>${_t('Save')}</b>`", "`<i title=\"${_t('Save')}\">`", "'<b>' + _t('Save')",
    "const _t = 3;", "rows.forEach((_t) => 1)", "function go(a, _h) { }", "let _tn;",
])
def test_a_text_that_cannot_be_translated_or_is_not_safe_is_refused(code):
    assert collect_strings.js_strings(code)[1], code


def test_the_server_s_texts_are_read_too():
    keys, wrong = collect_strings.py_strings(
        "i18n.t('Open Project', lang)\ni18n.say('{n} left. '\n  'Go on.', n=1)\ni18n.sayn('{n} box', '{n} boxes', n)\n"
        "jsonify({'error': 'No such screen'})\njsonify({'error': why})\n")
    assert [k for k, _l in keys] == ['Open Project', '{n} left. Go on.', '{n} box || {n} boxes', 'No such screen']
    assert not wrong
    assert collect_strings.py_strings("i18n.say(f'{n} left')")[1]


# ── a page's own words ─────────────────────────────────────────────────

@pytest.mark.parametrize('name', collect_strings.TEMPLATES)
def test_reading_a_template_changes_nothing_in_it(name):
    source = _source(name)
    assert i18n._walk(source, lambda key: key) == source
    assert i18n.translate_template(source, 'en') == source


@pytest.mark.parametrize('name', collect_strings.TEMPLATES)
def test_a_translated_template_keeps_everything_but_its_words(name):
    """Tags, ids, classes, scripts, Jinja and every value a form sends are
    the same in the pretend language: only texts and the attributes a
    person reads change."""
    def bones(html):
        html = re.sub(r'(<html\b[^>]*\blang=)"[^"]*"', r'\1""', html)
        tags = re.findall(r'\{%.*?%\}|\{\{.*?\}\}|<script\b.*?</script>|<style\b.*?</style>|</?[A-Za-z](?:[^<>"\']|"[^"]*"|\'[^\']*\')*>',
                          html, re.S)
        named = '|'.join(sorted(i18n.TEXT_ATTRS)) + '|data-tr-[a-z-]+'
        return [re.sub(r'(?<![\w-])(' + named + r')=("[^"]*"|\'[^\']*\')', r'\1', t) for t in tags]
    source = _source(name)
    assert bones(i18n.translate_template(source, 'qps')) == bones(source)


def test_a_sentence_with_tags_is_one_text():
    html = '<p>Pick a preset <em>or</em> a panel &amp; go</p><b>Name</b> <input title="The name" value="Name">'
    assert sorted(i18n.template_strings(html)) == ['Name', 'Pick a preset <1>or</1> a panel & go', 'The name']
    out = i18n._walk(html, lambda k: {'Pick a preset <1>or</1> a panel & go': 'A <1>B</1> "C" & <D>',
                                      'The name': 'Say "Name"'}.get(k, k))
    assert out == ('<p>A <em>B</em> "C" &amp; &lt;D&gt;</p><b>Name</b> '
                   '<input title="Say &quot;Name&quot;" value="Name">')


def test_a_word_with_two_meanings_takes_its_own_in_a_template():
    words = {'Bold': 'Fett', 'Bold @@ palette style': 'Kräftig'}
    source = '<b data-context="palette style" title="Bold">Bold</b><i>Bold</i>'
    assert i18n._walk(source, lambda key: words.get(key, key)) == (
        '<b data-context="palette style" title="Fett">Kräftig</b><i>Fett</i>')
    # every one in the templates is in the list, so it has a translation
    listed = json.loads(_read_list())
    named = set()
    for name in os.listdir(TEMPLATES):
        named.update(re.findall(r'data-context="([^"]+)"', _source(name)))
    assert named and named <= {k.split(i18n.CONTEXT_SEP)[1] for k in listed if i18n.CONTEXT_SEP in k}


def test_a_text_without_its_meaning():
    assert [i18n.text_of(k) for k in ('Open', 'Open @@ verb', '{New @@ a language} is {n}.', 'Open {Top @@ view}')] == \
        ['Open', 'Open', '{New @@ a language} is {n}.', 'Open {Top @@ view}']
    out = i18n.translate_template('<div data-context="menu">View</div>', i18n.PRETEND)
    assert i18n.pretend('View') in out and '@@' not in out


def test_what_is_never_a_text():
    html = ('<title>LED Raster Designer v1</title><span translate="no">Tessera <b>SX40</b> box</span>'
            '<script>var a = "Save";</script><i>12</i><i>PNG</i><option value="x">2fer</option>{{ name }}<!-- Save -->'
            '<div title="{{ tip }}">{% if a %}Go on{% endif %}</div>')
    assert i18n.template_strings(html) == ['Go on']


# ── which language a page is in ────────────────────────────────────────

@pytest.mark.parametrize('tag, code', [
    ('de', 'de'), ('de-AT', 'de'), ('DE_ch', 'de'), ('pt', 'pt-BR'), ('pt-PT', 'pt-BR'), ('zh-Hans-SG', 'zh-CN'),
    ('zh', 'zh-CN'), ('zh-TW', None), ('zh-Hant-HK', None), ('nl', None), ('', None), ('en-GB', 'en'),
])
def test_a_computer_s_language_and_the_app_s(tag, code):
    assert i18n.match(tag, list(i18n.languages())) == code


def _page(client, path='/', **headers):
    r = client.get(path, headers=headers)
    assert r.status_code == 200
    return r.headers['Content-Language'], r.get_data(as_text=True)


def test_a_page_starts_in_the_computer_s_language(client, two_languages):
    assert _page(client, **{'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8'})[0] == 'de'
    # the first the app has, a draft passed over, English for none
    assert _page(client, **{'Accept-Language': 'fr-FR,es;q=0.5,en;q=0.1'})[0] == 'es'
    assert _page(client, **{'Accept-Language': 'nl'})[0] == 'en'
    lang, html = _page(client, **{'Accept-Language': 'de'})
    assert '<html lang="de"' in html and '>Datei</div>' in html and '/api/language/de.js?v=' in html
    assert '>Edit</div>' in html      # (not in the file: English)


@pytest.mark.parametrize('name, data', BROKEN)
def test_a_missing_or_broken_language_file_leaves_the_page_english(client, two_languages, name, data):
    break_file(two_languages, name, data)
    for path in ('/', '/output', '/idm-phone', '/fiber-phone'):
        lang, html = _page(client, path, **{'Accept-Language': 'de'})
        assert lang == ('en' if name == 'languages.json' else 'de')
        assert '</html>' in html and 'Datei' not in html
    assert '>File</div>' in _page(client, **{'Accept-Language': 'de'})[1]
    assert client.get('/api/language/de').status_code == (404 if name == 'languages.json' else 200)
    for r in (client.post('/api/language', json={'lang': 'de'}), client.post('/api/language', json={'lang': 'en'})):
        assert r.status_code in (200, 400)


def test_the_pick_is_kept_by_the_browser_and_wins(client, two_languages):
    r = client.post('/api/language', json={'lang': 'es'})
    assert r.get_json() == {'ok': True, 'lang': 'es'}
    cookie = r.headers['Set-Cookie']
    assert cookie.startswith('lrd_lang=es;') and 'Max-Age=34560000' in cookie and 'Path=/' in cookie
    assert _page(client, **{'Accept-Language': 'de'})[0] == 'es'
    # English can be picked over the computer's language
    client.post('/api/language', json={'lang': 'en'})
    assert _page(client, **{'Accept-Language': 'de'})[0] == 'en'


def test_only_an_offered_language_can_be_picked(client, two_languages):
    for code in ('fr', 'qps', 'xx', '../de', None, 3):
        r = client.post('/api/language', json={'lang': code})
        assert r.status_code == 400 and 'Set-Cookie' not in r.headers, code
    assert [x['code'] for x in i18n.offered()] == ['en', 'es', 'de']
    assert [x['new'] for x in i18n.offered()] == [False, True, False]


def test_picking_a_language_never_touches_the_show(client, two_languages):
    before = client.get('/api/project').get_json()
    client.post('/api/language', json={'lang': 'de'})
    assert client.get('/api/project').get_json() == before


def test_the_pretend_language_is_for_tests_alone(client):
    assert 'qps' not in i18n.languages() and all(x['code'] != 'qps' for x in i18n.offered())
    lang, html = _page(client, '/?lang=qps')
    assert lang == 'en' and '«F' in html
    # it is not kept
    assert _page(client)[1].count('«') == 0


def test_an_english_page_is_what_it_always_was(client):
    from flask import render_template
    import app as app_module
    _lang, html = _page(client)
    with app_module.app.test_request_context('/'):
        plain = render_template('index.html', server_platform=sys.platform, can_quit=False,
                                language=i18n.page_settings('en'), language_file='')
    assert html == plain and '/api/language/' not in html


def test_the_phones_and_the_output_window_have_their_own_language(client, two_languages):
    client.post('/api/language', json={'lang': 'en'})     # (the computer's own pick)
    client.delete_cookie('lrd_lang')                      # (a phone has none of it)
    for path in ('/output', '/idm-phone', '/fiber-phone'):
        lang, html = _page(client, path, **{'Accept-Language': 'de'})
        assert lang == 'de' and 'i18n.js' in html, path


def test_a_language_s_file_is_fetched_once_and_again_when_it_changes(client, two_languages):
    url = i18n.catalog_url('de')
    r = client.get(url)
    assert 'immutable' in r.headers['Cache-Control'] and r.mimetype == 'text/javascript'
    assert r.get_data(as_text=True).startswith('lrdI18n.add("de", {"File": "Datei"')
    _write(two_languages, 'de.json', {'File': 'Akte'})
    os.utime(two_languages / 'de.json', (1, 1))
    assert i18n.catalog_url('de') != url
    assert client.get(url).headers['Cache-Control'] == 'no-store'
    assert '>Akte</div>' in _page(client, **{'Accept-Language': 'de'})[1]
    assert client.get('/api/language/de').get_json() == {'File': 'Akte'}
    assert client.get('/api/language/xx').status_code == 404
    assert client.get('/api/language/..%2f..%2fapp.js').status_code == 404


# ── what the server writes ─────────────────────────────────────────────

def test_an_error_carries_what_a_page_needs_to_say_it_again(client):
    import app as app_module
    named = i18n.say('{name} is locked. Unlock it to change it.', name='Wand "A"')
    assert named == 'Wand "A" is locked. Unlock it to change it.' and isinstance(named, str)
    both = i18n.say('{names} are locked. {next}', names=['A', 'B', 'C'], next=i18n.sayn('{n} left', '{n} left over', 2))
    assert both == 'A, B and C are locked. 2 left over'
    with app_module.app.test_request_context('/', headers={'X-LRD-Lang': 'de'}):
        from flask import jsonify
        body = jsonify({'ok': False, 'error': both, 'plain': 'x'}).get_json()
        assert body == {'ok': False, 'plain': 'x', 'error': 'A, B and C are locked. 2 left over',
                        'error_said': {'text': '{names} are locked. {next}', 'values': {
                            'names': ['A', 'B', 'C'],
                            'next': {'text': '{n} left', 'other': '{n} left over', 'values': {'n': 2}}}}}
        assert jsonify({'error': 'x'}).get_json() == {'error': 'x'}
        # a list of sentences, and whole texts one after another
        lost = i18n.say('{ports} are free', ports=[i18n.say('port {n}', n=1), i18n.say('port {n}', n=2)])
        assert lost == 'port 1 and port 2 are free'
        note = i18n.chain(lost, '. ', named)
        assert note == 'port 1 and port 2 are free. Wand "A" is locked. Unlock it to change it.'
        said = jsonify({'note': note}).get_json()
        assert said['note'] == str(note)
        assert [p['text'] if isinstance(p, dict) else p for p in said['note_said']['chain']] == [
            '{ports} are free', '. ', '{name} is locked. Unlock it to change it.']
        assert said['note_said']['chain'][0]['values']['ports'][1] == {'text': 'port {n}', 'values': {'n': 2}}
    # an English page's answer has nothing added
    with app_module.app.test_request_context('/', headers={'X-LRD-Lang': 'en'}):
        assert jsonify({'error': named}).get_json() == {'error': named}


def test_a_layout_with_no_name_says_so_in_parts(client):
    r = client.put('/api/layouts', json={'name': '', 'layout': {}}, headers={'X-LRD-Lang': 'fr'})
    assert r.status_code == 400
    body = r.get_json()
    assert body['error'] == 'a layout needs a name of 1 to 60 characters'
    assert body['error_said'] == {'text': 'a layout needs a name of 1 to {n} characters', 'values': {'n': 60}}


def test_the_open_and_save_dialogs_are_in_the_page_s_language(client, two_languages, monkeypatch):
    import routes_dialog
    asked = []
    monkeypatch.setattr(routes_dialog, '_run_dialog_command', lambda cmd, what: asked.append((what, cmd)) or (None, 'cancelled'))
    for system in ('Windows', 'Darwin', 'Linux'):
        monkeypatch.setattr(routes_dialog.platform, 'system', lambda s=system: s)
        client.post('/api/native-dialog/open-file', json={}, headers={'X-LRD-Lang': 'de'})
        client.post('/api/native-dialog/open-file', json={}, headers={'X-LRD-Lang': 'en'})
        de, en = (json.dumps(cmd, ensure_ascii=False) for _what, cmd in asked[-2:])
        assert 'Projekt öffnen' in de and 'Open Project' in en
        # (the Mac's dialog names no kinds of file)
        assert system == 'Darwin' or 'Project files' in en
    monkeypatch.setattr(routes_dialog.platform, 'system', lambda: 'Darwin')
    client.post('/api/native-dialog/save-file', json={'suggested_name': 'a.png'}, headers={'X-LRD-Lang': 'de'})
    # (a quotation mark would end the script's own)
    assert 'prompt "Datei sichern" default name "a.png"' in asked[-1][1][-1]


def test_the_workbook_s_heads_take_the_paper_s_language(client, two_languages):
    openpyxl = pytest.importorskip('openpyxl')
    import pull_sheet
    # one of the show's own names is a head's word: it stays
    rows = [{'type': 'Gear', 'length': '5', 'qty': 1, 'label': 'Gear', 'notes': 'Position'}]
    body = {'project_name': 'P', 'pull_list': {'positions': [{'name': 'Gear', 'rows': rows}]}}

    def heads(**more):
        r = client.post('/api/export/pull-sheet', json={**body, **more})
        assert r.status_code == 200, r.get_data(as_text=True)
        ws = openpyxl.load_workbook(io.BytesIO(r.data))[pull_sheet.SHEET]
        head = [c.value for c in ws[pull_sheet.HEADER_ROW]]
        return head, [c.value for r_ in ws.iter_rows(min_row=1, max_row=8) for c in r_]
    en, cells_en = heads()
    de, cells_de = heads(lang='de')
    assert 'Gear' in en and 'Gerät' in de and 'Gear' not in de and 'Length' in de
    assert cells_de.count('Gear') == cells_en.count('Gear') - en.count('Gear') > 0
    # the date is written the paper's way, in every language the app has
    assert set(pull_sheet.DATE_FORMATS) == {'es', 'fr', 'de', 'pt-BR', 'it', 'ja', 'zh-CN', 'ko'}
    dated = client.post('/api/export/pull-sheet', json={**body, 'lang': 'de', 'date': 'Sep 6, 2026', 'date_iso': '2026-09-06'})
    cell = openpyxl.load_workbook(io.BytesIO(dated.data))[pull_sheet.SHEET]['E2']
    assert cell.number_format == '[$-407]d. mmm yyyy' and cell.value.date().isoformat() == '2026-09-06'


def test_one_place_picks_the_binder_s_font_by_its_language(client, monkeypatch):
    """Asked with the paper's language, the page's own where none is named."""
    import routes_export
    asked = []
    real = routes_export._pdf_font
    monkeypatch.setattr(routes_export, '_pdf_font', lambda weight, lang: asked.append((weight, lang)) or real(weight, lang))
    body = {'project_name': 'P', 'pages': [{'width': 1700, 'height': 1100, 'page_size': [792, 612], 'ops': [
        {'op': 'text', 'text': 'Circuit 1', 'x': 100, 'y': 100, 'size': 30, 'weight': 700}]}]}
    for more, page in (({}, 'en'), ({'lang': 'ja'}, 'en'), ({}, 'ko'), ({'lang': ['ja']}, 'en')):
        r = client.post('/api/export/pdf-from-pages', json={**body, **more}, headers={'X-LRD-Lang': page})
        assert r.status_code == 200 and b'Helvetica-Bold' in r.data
    assert asked == [(700, 'en'), (700, 'ja'), (700, 'ko'), (700, 'en')]


# ── the same rules on both sides ───────────────────────────────────────

@pytest.mark.skipif(shutil.which('node') is None, reason='node is not installed')
def test_the_page_and_the_server_agree():
    """Plurals (against the browser's own Intl.PluralRules), the pretend
    language and filling, in i18n.js as in i18n.py."""
    texts = ['Save', 'Move {name} to {place}', 'Pick <1>one</1> now', 'A long sentence about cables, in two parts.']
    codes = [c for c in i18n.languages()]
    numbers = [0, 1, 2, 3, 5, 11, 21, 100, 1000000, 2000000]
    script = (
        f'const out = {{ pretend: {json.dumps(texts)}.map(lrdI18n.pretend), plural: {{}} }};\n'
        f'for (const c of {json.dumps(codes)}) {{ const r = new Intl.PluralRules(c);\n'
        f'  out.plural[c] = {json.dumps(numbers)}.map(n => r.select(n)); }}\n'
        'out.fill = [_t("{a} and {b}", { a: "{b}", b: 2 }), _tn("{n} page", "{n} pages", 1), _tn("{n} page", "{n} pages", 0),\n'
        '  _h("Say <b>{x}</b> & go", { x: "<i>\\"" }), _tList(["A"]), _tList(["A", "B"]), _tList(["A", "B", "C"]),\n'
        '  _tError({ error: "no" }), _tError({}, "or"), _tKeys("Ctrl+S")];\n'
        'console.log(JSON.stringify(out));\n')
    run = subprocess.run([*NODE, '-e', script], capture_output=True, text=True, encoding='utf-8', check=True)
    out = json.loads(run.stdout)
    assert out['pretend'] == [i18n.pretend(t) for t in texts]
    assert out['plural'] == {c: [i18n.plural_category(c, n) for n in numbers] for c in codes}
    for c in codes[1:]:
        assert set(out['plural'][c]) == set(collect_strings.PLURALS[c]), c
    assert out['fill'] == ['{b} and 2', '1 page', '0 pages', 'Say <b>&lt;i&gt;&quot;</b> &amp; go', 'A', 'A and B', 'A, B and C',
                           'no', 'or', 'Ctrl+S']


@pytest.mark.skipif(shutil.which('node') is None, reason='node is not installed')
def test_a_language_on_the_page():
    script = """
        lrdI18n.add('de', { 'Open': 'Öffnen', 'Open @@ adjective': 'Offen', 'Move {name}': '{name} bewegen',
            '{n} page || {n} pages': { one: 'eine Seite', other: '{n} Seiten' }, 'Say "{x}"': '„{x}“ & <b>sagen</b>', 'Ctrl': 'Strg' });
        const all = () => [_t('Open'), _tc('Open', 'adjective'), _tc('Open', 'verb'), _t('Move {name}', { name: 'Open' }),
            _tn('{n} page', '{n} pages', 1), _tn('{n} page', '{n} pages', 3), _h('Say "{x}"', { x: '<' }), _t('Not there'),
            _tList(['A', 'B']), _tKeys('Ctrl+S'), lrdI18n.lang(),
            _tError({ error: 'x', error_said: { text: 'Move {name}', values: { name: { text: 'Open' } } } })];
        const switched = [];
        lrdI18n.onSwitch(c => switched.push(c));
        const out = { before: all(), de: lrdI18n.within('de', () => [all(), lrdI18n.within('en', () => _t('Open')),
                      lrdI18n.within('', () => _t('Open')), lrdI18n.within('de', () => _t('Open'))]), after: all(), switched: [...switched] };
        try { lrdI18n.within('de', () => { throw new Error('boom'); }); } catch (e) { out.threw = [e.message, lrdI18n.lang()]; }
        try { lrdI18n.within('de', async () => 1); } catch (e) { out.promise = [/finishes at once/.test(e.message), lrdI18n.lang()]; }
        // sentences in a list, and one after another (i18n.py chain)
        const open = { text: 'Open' }, move = { text: 'Move {name}', values: { name: [open, 'B', open] } };
        out.chain = lrdI18n.within('de', () => _tError({ note: 'x', note_said: { text: '', chain: [move, '. ', open] } }, '', 'note'));
        // a file with the wrong things in it, and how a date is written
        out.dates = [String(lrdI18n.dateLocale()), lrdI18n.within('de', () => lrdI18n.dateLocale())];
        lrdI18n.add('fr', { Open: 7, '{n} page || {n} pages': { one: 1, other: [] }, Save: null });
        out.wrong = lrdI18n.within('fr', () => [_t('Open'), _t('Save'), _tn('{n} page', '{n} pages', 1), _tn('{n} page', '{n} pages', 3)]);
        console.log(JSON.stringify(out));"""
    run = subprocess.run([*NODE, '-e', script], capture_output=True, text=True, encoding='utf-8', check=True)
    out = json.loads(run.stdout)
    assert out['dates'] == ['undefined', 'de'] and out['wrong'] == ['Open', 'Save', '1 page', '3 pages']
    assert out['chain'] == 'Öffnen, B und Öffnen bewegen. Öffnen'
    assert out['before'] == ['Open', 'Open', 'Open', 'Move Open', '1 page', '3 pages', 'Say &quot;&lt;&quot;', 'Not there',
                             'A and B', 'Ctrl+S', 'en', 'Move Open']
    de, inner_en, inner_same, inner_de = out['de']
    assert de == ['Öffnen', 'Offen', 'Open', 'Open bewegen', 'eine Seite', '3 Seiten', '„&lt;“ &amp; <b>sagen</b>', 'Not there',
                  'A und B', 'Strg+S', 'de', 'Öffnen bewegen']
    assert (inner_en, inner_same, inner_de) == ('Open', 'Öffnen', 'Öffnen')
    assert out['after'] == out['before']
    assert out['switched'] == ['de', 'en', 'de', 'en']
    assert out['threw'] == ['boom', 'en'] and out['promise'] == [True, 'en']


@pytest.mark.skipif(shutil.which('node') is None, reason='node is not installed')
def test_lines_end_inside_text_without_spaces():
    """Japanese and Chinese, which a line can end in between characters;
    everything else comes back untouched."""
    script = """
        const wrap = (text, per) => { const out = []; let cur = '';
            for (const w of lrdI18n.breaks(text.split(' '))) { const t = lrdI18n.join(cur, w);
                if (cur && t.length > per) { out.push(cur); cur = lrdI18n.join('', w); } else cur = t; }
            out.push(cur); return out; };
        const same = ['TOWER 1', "25' TRUE1", '전원 회로 케이블', 'Écran n° 2', '', '2fer · 3φ'];
        console.log(JSON.stringify({
            same: same.map(t => [lrdI18n.breaks(t.split(' ')).join(' '), lrdI18n.pieces(t), wrap(t, 99).join('|')]), input: same,
            ja: lrdI18n.pieces('電源（主）の「ケーブル」、10本。'), words: ['数量', '長さなし', 'TRUE1ケーブル', '電源線', '10回路'].map(lrdI18n.pieces), mixed: lrdI18n.pieces('NovaStar用カード'), zh: wrap('电源线缆数量 Circuit 1 和备用', 5),
            whole: ['電源ケーブル Circuit 1 用、10本', '电源 A'].map(t => [t, wrap(t, 99), lrdI18n.pieces(t).join('')]),
            lines: [lrdI18n.joinLines(['電源', '回路', 'Circuit', '1']), lrdI18n.joinLines(['a', 'b c'])] }));"""
    run = subprocess.run([*NODE, '-e', script], capture_output=True, text=True, encoding='utf-8', check=True)
    out = json.loads(run.stdout)
    assert out['same'] == [[t, [t], t] for t in out['input']]
    assert out['ja'] == ['電源', '（主）', 'の', '「ケーブル」、', '10本。']
    assert out['mixed'] == ['NovaStar', '用カード']
    assert out['zh'] == ['电源线缆', '数量', 'Circuit', '1 和备用']
    assert out['words'] == [['数量'], ['長さなし'], ['TRUE1', 'ケーブル'], ['電源線'], ['10回路']]
    assert out['whole'] == [[t, [t], t] for t, _w, _p in out['whole']]
    assert out['lines'] == ['電源回路 Circuit 1', 'a b c']


# ── the built app ──────────────────────────────────────────────────────

def test_the_built_app_has_the_languages():
    """The spec takes the static and templates folders whole; i18n.py comes
    with app.py, which imports it."""
    with open(os.path.join(ROOT, 'src', 'led_raster_designer.spec'), encoding='utf-8') as fh:
        spec = fh.read()
    assert re.search(r"\(\s*'static'\s*,\s*'static'\s*\)", spec) and re.search(r"\(\s*'templates'\s*,\s*'templates'\s*\)", spec)
    with open(os.path.join(ROOT, 'src', 'app.py'), encoding='utf-8') as fh:
        assert re.search(r'^import i18n$', fh.read(), re.M)
    # all but the translators' word list, on every system's paths
    rule = re.search(r'^def translators_unused_datas.*?(?=^\S)', spec, re.M | re.S).group(0)
    assert 'a.datas = translators_unused_datas(a.datas)' in spec
    space = {}
    exec(rule, space)
    kept = [('static/i18n/strings.json', 'x', 'DATA'), ('static\\i18n\\de.json', 'x', 'DATA')]
    drop = [('static/i18n/terms.json', 'x', 'DATA'), ('static\\i18n\\terms.json', 'x', 'DATA')]
    assert space['translators_unused_datas'](kept + drop) == kept

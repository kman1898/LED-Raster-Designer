"""The guides and What's New in another language (quickstart.js, whatsnew.js,
i18n.js names).

* A name of the app in a guide's text stands in braces, {Show Logs}, and the
  page puts in its own word for it: every such name is a text of the app, and
  in every shipped language none is left in braces.
* Every step of every guide takes in the pretend language (?lang=qps), whose
  texts are marked and two fifths longer: no step reads an English word off
  the page to know it took, nothing of the card is cut off or outside the
  window, the card stands clear of what the step rings, and no text on it is
  still English. What's New the same, in a wide window and a small one.
* What the app reads for itself stays English: the steps' own titles, which
  sign the shipped snapshots, and the log.

Run:
    <venv python> scripts/run_tests.py --files tests/test_guide_languages.py
"""
import html
import json
import os
import re
import shutil
import subprocess
import sys
import time

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

import i18n  # noqa: E402
from conftest import NODE  # noqa: E402

GUIDES = ('quick', 'pixelMap', 'data', 'power', 'headerFooter', 'threeD', 'idm', 'binder')
GUIDE_FILES = {'quickstart.js', 'whatsnew.js', 'whatsnew_content.js'}
# what the app's own text may hold round a name: "+ Box", "Show Logs…", "Blue:"
AROUND = (('', ''), ('+ ', ''), ('', '…'), ('+ ', '…'), ('', ':'))


def _texts():
    with open(os.path.join(i18n.I18N_DIR, 'strings.json'), encoding='utf-8') as fh:
        return json.load(fh)


def _names(text):
    """The app's names in a text: {n} and {screen} are its values."""
    return [m for m in re.findall(r'\{([^{}]+)\}', text) if not re.fullmatch(r'[a-z][A-Za-z_]*', m)]


def test_every_name_in_a_guide_is_a_text_of_the_app():
    listed = _texts()
    app = {k for k, files in listed.items() if set(files) - GUIDE_FILES}
    wrong, seen = [], 0
    for key, files in listed.items():
        if not set(files) & GUIDE_FILES:
            continue
        for name in _names(key):
            seen += 1
            if name not in app and not any(a + name + b in app for a, b in AROUND):
                wrong.append((name, key))
    assert seen > 300 and not wrong, wrong


@pytest.mark.skipif(shutil.which('node') is None, reason='node is not installed')
def test_the_app_s_own_word_stands_for_a_name():
    script = """
        lrdI18n.add('de', { 'Save': 'Sichern', 'Show Logs…': 'Logs zeigen …', '+ Box': '+ Kasten', 'Blue:': 'Blau:',
            'Top @@ view': 'Oben', 'Pick {Save}': '{Save} wählen' });
        const t = ['{Save}', '{Show Logs}', '{Box}', '{Blue}', '{Top @@ view}', '{Nowhere}', 'no name', ''];
        const all = () => [...t.map(lrdI18n.names), lrdI18n.names(_t('Pick {Save}'))];
        const de = lrdI18n.within('de', all);
        console.log(JSON.stringify({ en: all(), de, back: lrdI18n.within('de', () => lrdI18n.toEnglish(lrdI18n.names(_t('Pick {Save}')))) }));"""
    out = json.loads(subprocess.run([*NODE, '-e', script], capture_output=True, text=True, encoding='utf-8', check=True).stdout)
    assert out['en'] == ['Save', 'Show Logs', 'Box', 'Blue', 'Top', 'Nowhere', 'no name', '', 'Pick Save']
    assert out['de'] == ['Sichern', 'Logs zeigen', 'Kasten', 'Blau', 'Oben', 'Nowhere', 'no name', '', 'Sichern wählen']
    assert out['back'] == 'Pick Save'


@pytest.mark.skipif(shutil.which('node') is None, reason='node is not installed')
@pytest.mark.parametrize('code', [c for c in i18n.languages() if c != 'en'])
def test_no_name_is_left_in_braces_or_in_english(code, tmp_path):
    """Each name of the guides, as this language's page writes it."""
    names = sorted({'{%s}' % n for k, files in _texts().items() if set(files) & GUIDE_FILES for n in _names(k)})
    put = tmp_path / 'in.json'
    put.write_text(json.dumps({'texts': i18n.catalog(code), 'names': names}), encoding='utf-8')
    script = ("const d = JSON.parse(require('fs').readFileSync(%s, 'utf8')); lrdI18n.add('xx', d.texts);"
              "console.log(JSON.stringify(lrdI18n.within('xx', () => d.names.map(lrdI18n.names))));" % json.dumps(str(put)))
    out = json.loads(subprocess.run([*NODE, '-e', script], capture_output=True, text=True, encoding='utf-8', check=True).stdout)
    assert not [n for n in out if not n or '{' in n or '@@' in n or n != n.strip()], out


# ── on the page ─────────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_languages_ui import CUT_JS, _open  # noqa: E402
from test_whats_new import _wait_modal  # noqa: E402
from guide_suite import card_faults  # noqa: E402

# A guide's own name is a text with nothing to translate; the pretend
# language marks only texts of the list.
NO_MARK = {'IDM'}


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


STEP_JS = r"""() => {
    const c = document.getElementById('qs-callout'), q = window.QuickStart.state(), r = c.getBoundingClientRect();
    const t = (sel) => { const e = c.querySelector(sel); return e ? e.textContent : ''; };
    return { index: q.index, key: q.steps[q.index], state: c.getAttribute('data-qs-state'),
        busy: q.running || q.moving, fail: !!c.querySelector('.qs-result-fail'),
        words: { title: t('h3'), body: t('p'), note: t('.qs-result'), progress: t('.qs-prog'),
                 skip: t('#qs-skip'), next: t('#qs-next') },
        // texts and buttons that stand past the card's own edge
        spill: [...c.querySelectorAll('h3, p, button, input, span, .qs-result')].filter(e => e.getClientRects().length)
            .filter(e => { const b = e.getBoundingClientRect(); return b.left < r.left + 2 || b.right > r.right - 2 || b.bottom > r.bottom - 2; })
            .map(e => e.textContent || e.id),
        out: r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight };
}"""
def _unmarked(text):
    """What stands outside the pretend language's marks. A sentence put
    together from pieces is marked in part: "Marked: " stood in English
    beside a module's name that was not."""
    left, n = text, 1
    while n:
        left, n = re.subn(r'«[^«»]*»', '', left)
    return left


DONE = "() => !window.QuickStart.state().visible && !window.QuickStart.state().running"


def _settled(pg, i, timeout=120):
    end = time.time() + timeout
    st = None
    while time.time() < end:
        st = pg.evaluate(STEP_JS)
        if st['index'] == i and not st['busy'] and st['state'] in ('done', 'failed', 'idle'):
            return st
        pg.wait_for_timeout(60)
    raise AssertionError(f'step {i + 1} never settled: {st}')


@pytest.mark.parametrize('code, size', [('qps', (1600, 950)), ('en', (1366, 768))], ids=['longer', 'small window'])
@pytest.mark.parametrize('guide', GUIDES)
def test_every_step_takes_and_fits(e2e_server, pw_browser, guide, code, size):
    """In a language longer than any, and in a laptop's window in English,
    where the card used to stand on half of a tall popover."""
    pg = _open(pw_browser, f'{e2e_server}/?lang={code}', viewport=size)
    pg.route('**/api/native-dialog/*', lambda r: r.fulfill(
        status=200, content_type='application/json', body='{"ok": false, "cancelled": true}'))
    problems = []
    try:
        pg.evaluate("(n) => { window.QuickStart.setSpeed(8); window.QuickStart.startTour(n); }", guide)
        count = pg.evaluate("(n) => window.QuickStart.tours()[n].length", guide)
        for i in range(count):
            st = _settled(pg, i)
            where = f"{guide} step {i + 1} ({st['key']})"
            # (its check wants the page's language marked in Help >
            # Language, and the pretend one is in no menu: the test below)
            if (st['key'] != 'language' or code == 'en') and st['fail']:
                problems.append(f"{where} did not take: {st['words']['note']}")
            problems += [f'{where}: {line}' for line in card_faults(pg)]
            if code != 'en':
                problems += [f'{where}: its {what} is still English: {text!r}' for what, text in st['words'].items()
                             if (re.search('[A-Za-z]{2}', _unmarked(text)) or '{' in text) and text.strip() not in NO_MARK]
            cut = pg.evaluate(CUT_JS, '#qs-callout')
            if cut:
                problems.append(f'{where}: cut off: {cut}')
            if st['spill']:
                problems.append(f"{where}: past the card's edge: {st['spill']}")
            if st['out']:
                problems.append(f'{where}: the card is outside the window')
            if i < count - 1:
                pg.locator('#qs-next').click()
        assert not problems, '\n'.join(problems)
        assert not pg.errors, pg.errors
    finally:
        pg.evaluate("() => window.QuickStart.end()")
        pg.wait_for_function(DONE, timeout=60000)
        pg.context.close()


@pytest.mark.parametrize('spacing', [0, 0.4, 1.3])
def test_a_longer_result_line_moves_the_card_off_its_button(e2e_server, pw_browser, spacing):
    """The card stands just above Add beach in a small window. Where its
    letters are a little wider (another computer's font), the result takes a
    line more than the room kept for it, and the card grew 8 px down over a
    button 28 px tall and stayed there, the move being small."""
    pg = _open(pw_browser, e2e_server, viewport=(1366, 768))
    try:
        pg.add_style_tag(content='#qs-callout p, #qs-callout .qs-result{letter-spacing:%spx !important;}' % spacing)
        pg.evaluate("() => { window.QuickStart.setSpeed(8); window.QuickStart.startSteps(['addBeach']); }")
        st = _settled(pg, 0)
        assert st['state'] == 'done' and not st['fail'] and not st['out'], st
        assert card_faults(pg) == []
    finally:
        pg.evaluate("() => window.QuickStart.end()")
        pg.wait_for_function(DONE, timeout=60000)
        pg.context.close()


@pytest.mark.parametrize('code', [c for c in i18n.languages() if c != 'en'])
def test_the_card_holds_its_buttons_in_every_language(e2e_server, pw_browser, code):
    """German's Skip is one word no line can break: the row did not fit
    beside it, and Next stood past the window's edge."""
    pg = _open(pw_browser, f'{e2e_server}/?lang={code}')
    try:
        pg.evaluate("() => { window.QuickStart.setSpeed(8); window.QuickStart.startSteps(['cabinetSize', 'gridSize', 'processing']); }")
        for i in range(3):
            st = _settled(pg, i)
            assert st['state'] == 'done' and not st['spill'] and not st['out'], st
            assert pg.evaluate(CUT_JS, '#qs-callout') == [], st
            if i < 2:
                pg.locator('#qs-next').click()
        assert st['words']['skip'] == i18n.catalog(code)['Skip'] and st['words']['next'] == i18n.catalog(code)['Done']
    finally:
        pg.evaluate("() => window.QuickStart.end()")
        pg.wait_for_function(DONE, timeout=60000)
        pg.context.close()


def test_the_language_step_in_a_language_of_the_menu(e2e_server, pw_browser):
    """...and what the app reads for itself is English still: the step's
    title, and so the signature its snapshots carry, and the log."""
    pg = _open(pw_browser, e2e_server + '/?lang=de')
    pg.evaluate("""() => { window.__sent = []; const send = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = (to, what) => { what.text().then(t => window.__sent.push(t)); return send(to, what); }; }""")
    german = i18n.catalog('de')
    try:
        pg.evaluate("() => { window.QuickStart.setSpeed(6); window.QuickStart.startSteps(['language']); }")
        st = _settled(pg, 0)
        assert st['state'] == 'done' and not st['fail'], st
        assert st['words']['title'] == german['Change the language'] and st['words']['next'] == german['Done']
        assert german['Help'] in st['words']['body'] and '{' not in st['words']['body'] + st['words']['note']
        assert pg.evaluate("() => window.QuickStart.steps().language.title") == 'Change the language'
        assert pg.evaluate("() => window.QuickStart.state().jumpedVia") == 'snapshot'
        pg.wait_for_function("() => window.__sent.some(t => t.includes('guide_step_passed'))")
        sent = pg.evaluate("() => window.__sent")
        assert all(german['Change the language'] not in html.unescape(s) for s in sent), sent
    finally:
        pg.evaluate("() => window.QuickStart.end()")
        pg.wait_for_function(DONE, timeout=60000)
        pg.context.close()


@pytest.mark.parametrize('size', [(1600, 950), (1024, 600)])
def test_whats_new_fits_in_a_longer_language(e2e_server, pw_browser, size):
    pg = _open(pw_browser, e2e_server + '/?lang=qps', viewport=size)
    try:
        pg.evaluate("() => window.WhatsNew.open()")
        _wait_modal(pg)
        got = pg.evaluate("""() => { const p = document.querySelector('#whatsnew-modal .modal-content'), r = p.getBoundingClientRect();
            return { wide: p.scrollWidth - p.clientWidth, left: r.left, right: innerWidth - r.right,
                     texts: [...p.querySelectorAll('h2, button, div')].filter(e => !e.children.length).map(e => e.textContent.trim()).filter(Boolean) }; }""")
        assert got['wide'] <= 0 and got['left'] >= 0 and got['right'] >= 0, got
        assert len(got['texts']) > 8
        assert not [t for t in got['texts'] if '«' not in t or '{' in t], got['texts']
        assert pg.evaluate(CUT_JS, '#whatsnew-modal') == []
    finally:
        pg.context.close()

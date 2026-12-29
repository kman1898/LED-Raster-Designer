"""The app's languages in a browser (static/js/i18n.js, app-language.js).

The pretend language (?lang=qps, i18n.py) marks every translated text and
lengthens it by two fifths. It is in no menu.

* The pages' own words are all translated: index.html, the menus, the
  phones' and the output window's. In the converted panels too.
* Longer words are neither cut off nor over one another: the toolbar, the
  tabs, the menus and the dialogs, in a wide window and a narrow one.
* Help > Language: there once a second language is ready, with its check
  mark and "New". A pick shows at once, on the same tab, with an edit still
  being typed landed; it is no change to the show and no other browser's
  language.
* The binder prints in its own language while the page stays in the
  app's, all through an export, both ways round; the page order holds from
  one language to another.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_ui.py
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
from conftest import open_app  # noqa: E402
from test_binder_combine import SEED_JS  # noqa: E402

NAMES = {'TOWER 1', 'TOWER 2', 'TOWER 3', 'WIDE WALL', 'Untitled Project', 'H9', 'LED Raster Designer'}


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _open(pw_browser, url, viewport=(1600, 950)):
    context = pw_browser.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, locale='en-US')
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, url)
    return pg


@pytest.fixture(scope="module")
def pretend(e2e_server, pw_browser):
    pg = _open(pw_browser, e2e_server + '/?lang=qps')
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(500)
    yield pg
    assert not pg.errors, pg.errors
    pg.context.close()


@pytest.fixture(scope="module")
def english(e2e_server, pw_browser):
    pg = _open(pw_browser, e2e_server)
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(500)
    yield pg
    assert not pg.errors, pg.errors
    pg.context.close()


# Texts with no mark on them under ROOT: a text, or an attribute a person
# reads. A text in a marked sentence's own <b> counts with the sentence.
UNMARKED_JS = r"""([root, shown]) => {
    const doc = typeof root === 'string' ? document.querySelector(root) : null, out = [];
    const mine = (e) => !e.closest('[translate="no"], script, style, title, [lang]:not(html)');
    const seen = (e) => !shown || (e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');
    const walk = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
    let t;
    while ((t = walk.nextNode())) {
        const e = t.parentElement, text = t.textContent.trim();
        if (!/\p{L}/u.test(text) || text.includes('«') || !mine(e) || !seen(e)) continue;
        let up = e, marked = false;
        while (up && up !== doc && /^(B|I|EM|STRONG|KBD|BR|SPAN|CODE|A|SMALL)$/.test(up.tagName) && !marked) {
            up = up.parentElement;
            marked = [...up.childNodes].some(n => n.nodeType === 3 && /[«»]/.test(n.textContent));
        }
        if (!marked && !/»/.test(text)) out.push(text);
    }
    for (const a of ['title', 'placeholder', 'aria-label', 'data-tooltip', 'data-label']) {
        for (const e of doc.querySelectorAll(`[${a}]`)) {
            const text = e.getAttribute(a).trim();
            if (/\p{L}/u.test(text) && !text.includes('«') && mine(e) && seen(e)) out.push(`${a}: ${text}`);
        }
    }
    return out;
}"""


def _left(pg, root, shown=True):
    """What is still English under ROOT: no name, no model, no file format."""
    return sorted({t for t in pg.evaluate(UNMARKED_JS, [root, shown])
                   if t not in NAMES and i18n.is_text(t.split(': ', 1)[-1])})


@pytest.mark.parametrize('path', ['/', '/output', '/idm-phone', '/fiber-phone'])
def test_every_word_a_page_comes_with_is_translated(e2e_server, pw_browser, path):
    """As the server sends it, before any script writes on it."""
    context = pw_browser.new_context(java_script_enabled=False)
    try:
        pg = context.new_page()
        pg.goto(f'{e2e_server}{path}?lang=qps')
        assert _left(pg, 'body', shown=False) == []
        assert pg.evaluate("() => document.body.textContent.includes('«')")
    finally:
        context.close()


# Texts cut off by the box they are in, or over another one: ROOT's shown
# texts, each measured where it is drawn.
CUT_JS = r"""(root) => {
    const out = [], boxes = [];
    const walk = document.createTreeWalker(document.querySelector(root), NodeFilter.SHOW_TEXT);
    let t;
    while ((t = walk.nextNode())) {
        const e = t.parentElement;
        if (!t.textContent.trim() || e.closest('script, style, option, select, textarea')) continue;
        const style = getComputedStyle(e);
        if (!e.getClientRects().length || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
        const range = document.createRange();
        range.selectNodeContents(t);
        const r = range.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const words = t.textContent.trim().slice(0, 50);
        let hidden = false;
        for (let up = e; up && up !== document.body; up = up.parentElement) {
            const s = getComputedStyle(up), b = up.getBoundingClientRect();
            const scrollsX = /auto|scroll/.test(s.overflowX), scrollsY = /auto|scroll/.test(s.overflowY);
            if (scrollsY && (r.bottom > b.bottom + 1 || r.top < b.top - 1)) { hidden = true; break; }
            if (scrollsX && (r.right > b.right + 1 || r.left < b.left - 1)) { hidden = true; break; }
            if (s.overflowX !== 'visible' && !scrollsX && s.textOverflow !== 'ellipsis'
                && (r.right > b.right + 1.5 || r.left < b.left - 1.5)) out.push(`cut: ${words}`);
            if (/^(BUTTON)$/.test(up.tagName) && (r.right > b.right + 1.5 || r.bottom > b.bottom + 1.5 || r.top < b.top - 1.5)) {
                out.push(`past its button: ${words}`);
            }
        }
        if (hidden) continue;
        if (r.right > innerWidth + 1 || r.left < -1) out.push(`past the window: ${words}`);
        boxes.push({ words, e, l: r.left, r: r.right, t: r.top, b: r.bottom });
    }
    for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i], b = boxes[j];
            if (a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e)) continue;
            if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 4) {
                out.push(`over one another: ${a.words} | ${b.words}`);
            }
        }
    }
    return [...new Set(out)];
}"""


@pytest.mark.parametrize('width', [1600, 1280, 1100])
def test_longer_words_fit_the_window(pretend, width):
    pretend.set_viewport_size({'width': width, 'height': 950})
    # (a wider face than this machine's: each has its own system font)
    wider = pretend.add_style_tag(content='body * { letter-spacing: 0.6px !important; }')
    try:
        pretend.wait_for_timeout(200)
        found = {part: pretend.evaluate(CUT_JS, part) for part in
                 ('#menu-bar', '#toolbar', '#view-tabs', '#left-sidebar', '#canvas-controls')}
        assert not any(found.values()), json.dumps(found, ensure_ascii=False, indent=1)
    finally:
        wider.evaluate('(e) => e.remove()')
        pretend.set_viewport_size({'width': 1600, 'height': 950})


def test_every_menu_is_translated_and_fits(pretend):
    for menu in ('file', 'edit', 'view', 'help'):
        pretend.click(f'.menu-item[data-menu="{menu}"]')
        try:
            pretend.wait_for_timeout(150)
            root = f'.menu-item[data-menu="{menu}"]'
            assert _left(pretend, root) == [], menu
            assert pretend.evaluate(CUT_JS, root) == [], menu
        finally:
            pretend.keyboard.press('Escape')


def test_the_right_click_menu_is_translated_and_fits(pretend):
    spot = pretend.evaluate("""() => { const c = document.getElementById('canvas') || document.querySelector('canvas');
        const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }""")
    for tab in ('pixel-map', 'data-flow', 'power'):
        pretend.click(f'.view-tab[data-mode="{tab}"]')
        pretend.wait_for_timeout(200)
        pretend.mouse.click(*spot, button='right')
        try:
            pretend.wait_for_selector('#context-menu', state='visible')
            assert _left(pretend, '#context-menu') == [], tab
            assert pretend.evaluate(CUT_JS, '#context-menu') == [], tab
        finally:
            pretend.keyboard.press('Escape')
    pretend.click('.view-tab[data-mode="pixel-map"]')


def test_a_panel_s_own_menu_is_translated(pretend):
    pretend.click('#left-sidebar-head', button='right')
    menu = pretend.wait_for_selector('.lrd-dock-menu, #layout-dock-menu, .context-menu:not(#context-menu)', state='visible')
    pretend.evaluate("(e) => { e.dataset.lrdTestMenu = '1'; }", menu)
    assert _left(pretend, '[data-lrd-test-menu]') == []
    assert pretend.evaluate(CUT_JS, '[data-lrd-test-menu]') == []
    pretend.keyboard.press('Escape')


def test_show_paperwork_and_its_page_menu_are_translated(pretend):
    """The panel, and the sheets' names under the pages."""
    pretend.evaluate("() => window.app.handleMenuAction('show-paperwork')")
    pretend.wait_for_selector('#paperwork-modal', state='visible')
    pretend.wait_for_selector('#paperwork-grid figure')
    try:
        assert _left(pretend, '#paperwork-modal') == []
        assert pretend.evaluate(CUT_JS, '#paperwork-modal') == []
    finally:
        pretend.click('#paperwork-close')
    pretend.wait_for_selector('#paperwork-modal', state='hidden')


@pytest.mark.parametrize('action, modal, close', [
    ('export-png', '#export-modal', '#export-cancel'), ('export-binder', '#export-modal', '#export-cancel'),
    ('preferences', '#preferences-modal', '#preferences-cancel'), ('about', '#about-modal', '#about-close')])
def test_longer_words_fit_the_dialogs(pretend, action, modal, close):
    pretend.evaluate("(a) => { window.app.handleMenuAction(a); }", action)
    pretend.wait_for_selector(modal, state='visible')
    wider = pretend.add_style_tag(content='body * { letter-spacing: 0.6px !important; }')
    try:
        pretend.wait_for_timeout(300)
        assert pretend.evaluate(CUT_JS, modal) == []
    finally:
        wider.evaluate('(e) => e.remove()')
        pretend.click(close)
        pretend.wait_for_selector(modal, state='hidden')


def test_no_text_is_read_too_early_or_missing_from_the_list(pretend):
    """Last of the pretend window's tests: every text they brought up. One
    read as its module loaded would stay in the page's language in the
    binder; one the list lacks could not be translated."""
    seen = pretend.evaluate("() => ({ early: [...lrdI18n.seen.early], unlisted: [...lrdI18n.seen.unlisted] })")
    assert seen == {'early': [], 'unlisted': []}


# ── Help > Language ────────────────────────────────────────────────────

@pytest.fixture
def offered(monkeypatch, tmp_path):
    """The app with German and Spanish ready, Spanish new."""
    src = os.path.join(HERE, '..', 'src', 'static', 'i18n', 'strings.json')
    with open(src, encoding='utf-8') as fh:
        (tmp_path / 'strings.json').write_text(fh.read(), encoding='utf-8')

    def put(name, data):
        (tmp_path / name).write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    put('languages.json', {'en': {'name': 'English', 'state': 'checked'}, 'es': {'name': 'Español', 'state': 'new'},
                           'de': {'name': 'Deutsch', 'state': 'checked'}, 'fr': {'name': 'Français', 'state': 'draft'}})
    put('de.json', {'File': 'Datei', 'Language': 'Sprache', 'New @@ a language': 'Neu', 'Pixel Map': 'Pixelkarte'})
    put('es.json', {'File': 'Archivo'})
    monkeypatch.setattr(i18n, 'I18N_DIR', str(tmp_path))
    i18n._files.clear()
    i18n._envs.clear()
    yield tmp_path
    i18n._files.clear()
    i18n._envs.clear()


def _rows(pg):
    return pg.evaluate("""() => [...document.querySelectorAll('#language-submenu .menu-option')].map(e => [e.dataset.action,
        e.firstChild.textContent, (e.querySelector('.menu-note') || {}).textContent || '', e.classList.contains('menu-checked')])""")


def _file_word(pg):
    return pg.evaluate("() => document.querySelector('.menu-item[data-menu=\"file\"]').firstChild.textContent.trim()")


def test_with_english_alone_there_is_no_language_to_pick(english):
    if len(i18n.offered()) > 1:
        pytest.skip('more languages are ready')
    english.click('.menu-item[data-menu="help"]')
    assert not english.is_visible('#menu-language')
    english.keyboard.press('Escape')
    assert english.evaluate("() => document.getElementById('export-language-section').style.display") == 'none'


@pytest.mark.parametrize('name, data', [('languages.json', None), ('languages.json', '{"en": 3, "de": "x"}'), ('de.json', None),
                                        ('de.json', '{"File": 7, "{n} panel || {n} panels": {"one": 1, "other": []}}')])
def test_with_a_language_file_missing_or_broken_the_app_starts_in_english(e2e_server, pw_browser, offered, name, data):
    path = offered / name
    path.unlink()
    if data is not None:
        path.write_text(data, encoding='utf-8')
    i18n._files.clear()
    i18n._envs.clear()
    pg = _open(pw_browser, e2e_server + '/?lang=de')
    try:
        pg.evaluate(SEED_JS)
        pg.click('.view-tab[data-mode="power"]')
        assert _file_word(pg) == 'File' and pg.errors == []
    finally:
        pg.context.close()


def test_a_language_is_picked_in_help_and_everything_stays_where_it_was(e2e_server, pw_browser, offered):
    pg = _open(pw_browser, e2e_server)
    other = _open(pw_browser, e2e_server)
    try:
        ids = pg.evaluate(SEED_JS)
        pg.wait_for_timeout(500)
        assert _file_word(pg) == 'File'
        assert _rows(pg) == [['language-en', 'English', '', True], ['language-es', 'Español', 'New', False],
                             ['language-de', 'Deutsch', '', False]]
        # the show as saved, on the Power tab
        pg.evaluate("""() => fetch('/api/project/unsaved', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ unsaved: false }) }).then(r => r.ok)""")
        pg.click('.view-tab[data-mode="power"]')
        pg.wait_for_timeout(300)
        show = "() => fetch('/api/project').then(async r => [r.headers.get('X-Project-Unsaved'), JSON.stringify(await r.json())])"
        before = pg.evaluate(show)
        pg.click('.menu-item[data-menu="help"]')
        pg.hover('#menu-language')
        with pg.expect_navigation(wait_until='domcontentloaded'):
            pg.click('#language-submenu [data-action="language-de"]')
        pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)")
        assert pg.evaluate("() => document.documentElement.lang") == 'de'
        assert _file_word(pg) == 'Datei' and [r for r in _rows(pg) if r[3]] == [['language-de', 'Deutsch', '', True]]
        assert _rows(pg)[1][2] == 'Neu'
        # a person who reads no German finds the way back
        assert pg.text_content('#menu-language .menu-label-text') == 'Sprache (Language)'
        assert pg.evaluate("() => document.querySelector('.view-tab.active').dataset.mode") == 'power'
        # no change to the show, saved or not
        assert pg.evaluate(show) == before
        # and nobody else's language
        other.reload(wait_until='domcontentloaded')
        assert _file_word(other) == 'File'

        # an edit still in its field lands before the page goes
        pg.click('.view-tab[data-mode="pixel-map"]')
        pg.evaluate("(id) => { const a = window.app; a.selectLayer(a.project.layers.find(l => l.id === id)); }", ids['T2'])
        pg.fill('#offset-x', '1234')
        pg.evaluate("() => { window.app.handleMenuAction('language-en'); }")
        pg.wait_for_function("() => document.documentElement.lang === 'en' && !!(window.app && window.app._initialLoadComplete)")
        assert pg.evaluate("(id) => window.app.project.layers.find(l => l.id === id).offset_x", ids['T2']) == 1234
        assert _file_word(pg) == 'File'
        assert not pg.errors, pg.errors
    finally:
        pg.context.close()
        other.context.close()


def test_a_language_is_not_changed_under_an_export(e2e_server, pw_browser, offered):
    pg = _open(pw_browser, e2e_server)
    try:
        pg.evaluate("() => { window.app._binderExporting = true; window.__here = 1; }")
        pg.evaluate("() => window.app.handleMenuAction('language-de')")
        pg.wait_for_timeout(400)
        assert pg.evaluate("() => [window.__here, document.documentElement.lang]") == [1, 'en']
        assert 'Change the language once it is saved' in pg.evaluate("() => document.body.innerText")
    finally:
        pg.context.close()


# ── the binder's own language ──────────────────────────────────────────

# The pages an export sends, in LANG, and every text of the page that
# changed while it was made.
EXPORT_JS = """async (lang) => {
    const app = window.app, real = window.fetch, changed = [];
    let sent = null;
    const bytes = new Uint8Array([37, 80, 68, 70]);
    window.fetch = (url, init) => {
        if (!String(url).includes('/api/export/pdf-from-pages')) return real(url, init);
        sent = JSON.parse(init.body);
        return Promise.resolve(new Response(new Blob([bytes], { type: 'application/pdf' }), { status: 200 }));
    };
    const save = app.saveBlobWithPicker;
    app.saveBlobWithPicker = async () => true;
    const see = (n) => { if (n.nodeType === 3) changed.push(n.textContent); else if (n.nodeType === 1) changed.push(n.textContent); };
    const watch = new MutationObserver(list => { for (const m of list) { if (m.type === 'childList') m.addedNodes.forEach(see); else see(m.target); } });
    watch.observe(document.body, { childList: true, characterData: true, subtree: true });
    // what the page says between one step of the export and the next
    const said = new Set();
    const beat = setInterval(() => { said.add(lrdI18n.lang()); said.add(_t('Save')); }, 1);
    const before = [...document.querySelectorAll('.menu-item, .view-tab, #left-sidebar h2')].map(e => e.textContent);
    try {
        await app.exportBinder('Show', { opts: { ...app.binderPageOptions(), lang } });
    } finally {
        clearInterval(beat); watch.disconnect(); window.fetch = real; app.saveBlobWithPicker = save;
    }
    const after = [...document.querySelectorAll('.menu-item, .view-tab, #left-sidebar h2')].map(e => e.textContent);
    said.add(lrdI18n.lang()); said.add(_t('Save'));
    return { pages: sent.pages.map(p => p.ops.filter(o => o.op === 'text').map(o => o.text)), said: [...said], changed,
             same: JSON.stringify(before) === JSON.stringify(after) };
}"""


def test_a_binder_in_another_language_leaves_the_page_in_its_own(english):
    out = english.evaluate(EXPORT_JS, 'qps')
    marked = [t for page in out['pages'] for t in page if '«' in t]
    assert len(marked) > len(out['pages']), 'each sheet has translated words'
    assert out['said'] == ['en', 'Save'] and out['same']
    assert not [t for t in out['changed'] if '«' in t]


def test_a_binder_in_english_from_an_app_in_another_language(pretend, english):
    out = pretend.evaluate(EXPORT_JS, 'en')
    texts = [t for page in out['pages'] for t in page]
    assert texts and not [t for t in texts if '«' in t]
    assert out['said'] == ['qps', '«Sávé ~~»'] and out['same']
    # the very words an English app prints, sheet for sheet
    assert out['pages'] == english.evaluate(EXPORT_JS, 'en')['pages'] == english.evaluate(EXPORT_JS, '')['pages']


def test_the_page_order_holds_in_every_language(english):
    """What Show Paperwork stores for a page is no translated word: one
    removed or combined in English is the same one in another language."""
    plan = """(lang) => window.app.planBinder({ ...window.app.binderPageOptions(), lang }).map(p => [p.unit, p.key, p.kind, p.number])"""
    assert english.evaluate("() => lrdI18n.ready('qps')")
    en, qps = english.evaluate(plan, 'en'), english.evaluate(plan, 'qps')
    assert en and qps == en


def test_text_without_spaces_wraps_on_a_binder_page(english):
    """A sentence, a table's cell and a facts value in Japanese, each on
    lines its room holds, with every character kept."""
    out = english.evaluate("""() => { const app = window.app;
        const ctx = document.createElement('canvas').getContext('2d'), book = { measureCtx: ctx };
        const text = '電源ケーブルは、この画面の上から順番に接続してください。', w = 200;
        const wide = (t) => { ctx.font = app._bFont(24, 400); return ctx.measureText(t).width; };
        const sets = { wrap: app._bWrap(book, text, 24, 400, w, Infinity), cell: app._bCellLines(book, text, 24, 400, w, Infinity, true),
                       two: app._bWrap(book, text, 24, 400, w, 2) };
        return { text, w, sets, widths: Object.values(sets).flat().map(wide), kv: app._bKvWords(text).length }; }""")
    assert len(out['sets']['wrap']) > 2 and max(out['widths']) <= out['w'], out
    assert ''.join(out['sets']['wrap']) == ''.join(out['sets']['cell']) == out['text']
    assert len(out['sets']['two']) == 2 and out['sets']['two'][1].endswith('…')
    assert out['kv'] > 10


def test_the_app_s_own_language_is_not_written_on_the_show(english):
    pick = """(lang) => { const app = window.app, el = document.getElementById('export-language');
        if (![...el.options].some(o => o.value === lang)) el.add(new Option(lang, lang));
        el.value = lang;
        const got = app.readBinderOptions();
        el.value = '';
        return 'lang' in got ? got.lang : null; }"""
    assert english.evaluate(pick, '') is None
    assert english.evaluate(pick, 'de') == 'de'


def test_what_the_canvas_keeps_is_not_kept_from_one_language_to_another(english):
    assert english.evaluate("""async () => {
        await lrdI18n.ready('qps');
        const app = window.app;
        app._circuitTailCache = { was: 1 };
        lrdI18n.within('qps', () => { if (app._circuitTailCache) throw new Error('kept'); app._circuitTailCache = { qps: 1 }; });
        return app._circuitTailCache;
    }""") is None

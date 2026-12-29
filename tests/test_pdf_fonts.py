"""The fonts of the PDFs (src/pdf_fonts.py, static/js/paper-fonts.js).

* The eight files are the ones Google Fonts serves, with their licenses, in
  the built app and in THIRD-PARTY-NOTICES, and no larger than they were.
* Every character of the translations prints: no box, no "?".
* English paper is what it was: built-in fonts alone, no font read or fetched.
* A Japanese page is in the Japanese face and a Chinese one in the Chinese; a
  name in any of the scripts prints in an English binder; a PDF carries only
  the characters it uses.
* A font file that is missing or damaged never stops an export.
* In the browser: a paper fetches only the faces it needs, from the app
  itself, and what is measured with them fits.

Run:
    <venv python> scripts/run_tests.py --files tests/test_pdf_fonts.py
"""
import hashlib
import io
import json
import os
import re
import sys
import unicodedata

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, 'src'))

import cable_labels  # noqa: E402
import i18n  # noqa: E402
import pdf_fonts  # noqa: E402

FILES = [f for pair in pdf_fonts.FACES.values() for f in pair]
JA, ZH, KO = 'LRD-NotoSansJP-', 'LRD-NotoSansSC-', 'LRD-NotoSansKR-'


@pytest.fixture()
def fresh(monkeypatch):
    """No font read yet, and none of this test's kept."""
    monkeypatch.setattr(pdf_fonts, '_loaded', {})
    pdf_fonts._mixed.cache_clear()
    cable_labels._fitted.cache_clear()
    yield
    pdf_fonts._mixed.cache_clear()
    cable_labels._fitted.cache_clear()


def _text(path, *parts):
    with open(os.path.join(path, *parts), encoding='utf-8') as fh:
        return fh.read()


# ── the files ───────────────────────────────────────────────────────────

def test_the_files_are_the_eight_and_as_they_were_published():
    assert len(FILES) == 8 == len(pdf_fonts.SHA256)
    assert sorted(os.listdir(pdf_fonts.FONT_DIR)) == sorted([*FILES, 'Arimo-OFL.txt', 'NotoSans-OFL.txt'])
    total = 0
    for name in FILES:
        with open(os.path.join(pdf_fonts.FONT_DIR, name), 'rb') as fh:
            data = fh.read()
        assert hashlib.sha256(data).hexdigest() == pdf_fonts.SHA256[name], name
        total += len(data)
    assert total < 46_000_000


def test_the_fonts_ship_with_their_licenses():
    notices = _text(ROOT, 'THIRD-PARTY-NOTICES')
    for name in FILES:
        assert name in notices, name
    for name in ('Arimo-OFL.txt', 'NotoSans-OFL.txt'):
        text = _text(pdf_fonts.FONT_DIR, name)
        assert text.startswith('Copyright') and 'SIL OPEN FONT LICENSE Version 1.1' in text
        assert text.splitlines()[0].strip() in notices and name in notices
    assert 'SIL OPEN FONT LICENSE Version 1.1' in notices and 'License: OFL-1.1' in notices
    spec = _text(ROOT, 'src', 'led_raster_designer.spec')
    assert re.search(r"\(\s*'static'\s*,\s*'static'\s*\)", spec) and "'reportlab.pdfbase.ttfonts'" in spec


# ── the characters ──────────────────────────────────────────────────────

def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from _strings(v)


def _translations(code):
    """The word list's translations, and the language's whole file once the
    app has it."""
    terms = json.loads(_text(i18n.I18N_DIR, 'terms.json'))['terms']
    for t in terms:
        yield t['translations'][code]
    for said in i18n.catalog(code).values():
        yield from _strings(said)


@pytest.mark.parametrize('code,face', [('ja', JA), ('zh-CN', ZH), ('ko', KO)])
def test_every_character_of_the_translations_prints(code, face):
    # (a button's icon, a gear or a menu's dots, is on the screen alone)
    letters = ''.join(sorted(c for c in set(''.join(_translations(code))) if c != '⋮' and unicodedata.category(c) not in ('So', 'Cc')))
    assert len(letters) > 200
    for bold in (False, True):
        got = pdf_fonts.runs(letters, bold, pdf_fonts.order(code))
        assert ''.join(t for _f, t in got) == letters
        name = face + ('Bold' if bold else 'Regular')
        table = __import__('reportlab.pdfbase.pdfmetrics', fromlist=['x']).getFont(name).face.charToGlyph
        # its own face has every one of its script's characters
        odd = [c for c in letters if pdf_fonts._ASIAN.match(c)]
        assert odd and not [c for c in odd if not table.get(ord(c))]
        assert {f for f, t in got if pdf_fonts._ASIAN.search(t)} == {name}


# What the English app and the five Latin languages print: letters Helvetica
# has, and the signs of the built-in sign fonts.
LATIN = ['Circuit 1', 'AMPS 3φ', "Écran n° 2 · 25'", 'Größe → Übersicht', 'Año “1” … ÷', '10 kΩ ≥ 4', '']


def test_english_paper_is_set_as_it_was(fresh, monkeypatch):
    monkeypatch.setattr(pdf_fonts, '_load', lambda *a: pytest.fail('a font was read'))
    from reportlab.pdfgen import canvas
    from reportlab.pdfbase import pdfmetrics
    from routes_export import _pdf_draw_text, _pdf_text_width
    for bold, font in ((False, 'Helvetica'), (True, 'Helvetica-Bold')):
        for text in LATIN:
            if 'φ' in text:
                continue
            pages = []
            for draw in (lambda c: c.drawString(10, 10, text),
                         lambda c: _pdf_draw_text(c, text, 10, 10, font, 12, pdfmetrics)):
                c = canvas.Canvas(io.BytesIO(), invariant=1)
                c.setFont(font, 12)
                draw(c)
                pages.append(list(c._code))
            assert pages[0] == pages[1], text
            assert _pdf_text_width(text, font, 12, pdfmetrics) == pdfmetrics.stringWidth(text, font, 12)
        assert pdf_fonts.runs('AMPS 3φ', bold) == [(font, 'AMPS 3φ')]


def test_which_face_sets_what(fresh):
    runs = pdf_fonts.runs
    # one line, three fonts
    assert runs('DISTRO 左 A-1', True, pdf_fonts.order('ja')) == [
        ('Helvetica-Bold', 'DISTRO '), (JA + 'Bold', '左'), ('Helvetica-Bold', ' A-1')]
    # a character both languages have, each its own way
    assert runs('直', False, pdf_fonts.order('ja')) == [(JA + 'Regular', '直')]
    assert runs('直', False, pdf_fonts.order('zh-CN')) == [(ZH + 'Regular', '直')]
    # a Chinese name on Japanese paper is not set in two faces by turns
    assert runs('侧屏左', False, pdf_fonts.order('ja')) == [(ZH + 'Regular', '侧屏左')]
    assert runs('무대 舞台', False, pdf_fonts.order('ko')) == [
        (KO + 'Regular', '무대'), ('Helvetica', ' '), (KO + 'Regular', '舞台')]
    # Latin letters past Helvetica's, Greek and Cyrillic
    assert runs('Łódź', False) == [('LRD-Arimo-Regular', 'Ł'), ('Helvetica', 'ód'), ('LRD-Arimo-Regular', 'ź')]
    assert {f for f, _t in runs('Москва', True) + runs('Ελλάδα', True) + runs('ΣΚΗΝΗ', True)} == {'LRD-Arimo-Bold'}
    # a letter and its mark typed apart, and what has no shape of its own
    assert ''.join(t for _f, t in runs('か\u3099\u200b', False)) == 'が'
    assert runs('\ue000', False) == [('Helvetica', '?')]


def test_what_a_show_s_names_are_written_in_picks_the_face():
    order = pdf_fonts.order
    assert order('ko', 'ja', ['スクリーン'])[:2] == ('ko', 'ja')
    assert order('en', 'zh-CN', ['スクリーン'])[0] == 'zh-CN'
    for names, first in ((['TOWER', '舞台', 'スクリーン'], 'ja'), (['舞台', '무대'], 'ko'), (['舞台'], 'ja'),
                         (['舞台', '侧屏'], 'zh-CN'), ([], 'ja'), ([None, 3], 'ja')):
        assert order('en', 'en', names)[0] == first, names
        assert sorted(order('en', 'en', names)) == sorted(pdf_fonts.ASIAN)


# ── the PDFs ────────────────────────────────────────────────────────────

def _page(*texts):
    return {'width': 1700, 'height': 1100, 'page_size': [792, 612], 'ops': [
        {'op': 'text', 'text': t, 'x': 100, 'y': 100 + 60 * i, 'size': 30, 'weight': 700 if i % 2 else 400}
        for i, t in enumerate(texts)]}


def _binder(client, *texts, **more):
    r = client.post('/api/export/pdf-from-pages', json={'project_name': 'P', 'pages': [_page(*texts)], **more})
    assert r.status_code == 200, r.get_data(as_text=True)
    return r.data


def _read(data):
    """(its text, the spaces left out: a reader puts one of its own where the
    font changes; its fonts' names)"""
    pypdf = pytest.importorskip('pypdf')
    pages = pypdf.PdfReader(io.BytesIO(data)).pages
    fonts = {str(f.get_object()['/BaseFont']) for p in pages for f in p['/Resources'].get('/Font', {}).values()}
    return ''.join(''.join(p.extract_text() for p in pages).split()), fonts


def test_a_binder_carries_only_the_characters_it_uses(client):
    names = ['舞台左スクリーン 10本', '侧屏', '무대 중앙', 'Łódź']
    data = _binder(client, *names, lang='ja')
    text, fonts = _read(data)
    assert all(n.replace(' ', '') in text for n in names)
    assert all(any(part in f for f in fonts) for part in ('NotoSansJP', 'NotoSansSC', 'NotoSansKR', 'Arimo'))
    assert len(data) < 60_000                       # of fonts of 5 to 10 MB
    # twice the characters, not twice the font
    assert len(_binder(client, *names, *names, lang='ja')) < len(data) + 4_000


def test_an_english_binder_has_no_font_in_it(client):
    data = _binder(client, *LATIN[:-1])
    assert b'FontFile' not in data and len(data) < 5_000


def test_each_paper_is_in_its_own_language_s_face(client):
    for lang, part in (('ja', 'NotoSansJP'), ('zh-CN', 'NotoSansSC'), ('ko', 'NotoSansKR')):
        _text_, fonts = _read(_binder(client, '直角', lang=lang))
        assert [f for f in fonts if 'Noto' in f] and all(part in f for f in fonts if 'Noto' in f), (lang, fonts)
    # an English binder from an app in Chinese
    r = client.post('/api/export/pdf-from-pages', json={'pages': [_page('直角')], 'lang': 'en'}, headers={'X-LRD-Lang': 'zh-CN'})
    assert any('NotoSansSC' in f for f in _read(r.data)[1])


def test_a_view_s_page_prints_the_show_s_name(client):
    import base64
    from PIL import Image
    buf = io.BytesIO()
    Image.new('RGB', (40, 20)).save(buf, 'PNG')
    image = 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
    r = client.post('/api/export/pdf-from-images', json={'project_name': '冬まつり', 'images': [{'name': 'Power', 'data': image}]})
    assert r.status_code == 200 and '冬まつり·Power' in _read(r.data)[0]


def test_the_cable_labels_print_every_script(client):
    names = ['舞台左 1', '侧屏 2', '무대 3', 'Łódź 4']
    labels = [{'name': n, 'lines': [{'items': [n, 'SR'], 'lead': 'to '}, "100'"]} for n in names]
    assert cable_labels.lay_out(labels, '5160')['missing'] == []
    r = client.post('/api/export/cable-labels', json={'labels': labels, 'sheet': '5160', 'lang': 'ja'})
    text, fonts = _read(r.data)
    assert all(text.count(n.replace(' ', '')) == 4 for n in names) and any('NotoSansJP' in f for f in fonts)
    # the paper's language first: both ways of drawing 舞
    for lang, part in (('zh-CN', 'NotoSansSC'), ('ja', 'NotoSansJP')):
        r = client.post('/api/export/cable-labels', json={'labels': labels[:1], 'sheet': '5160', 'lang': lang})
        assert all(part in f for f in _read(r.data)[1] if 'Noto' in f)


@pytest.mark.parametrize('damage', ['gone', 'cut short', 'not a font'])
def test_a_font_file_that_cannot_be_used_never_stops_an_export(client, fresh, monkeypatch, tmp_path, damage):
    said = []
    monkeypatch.setattr(pdf_fonts, '_log', lambda name, why: said.append(name))
    for name in FILES:
        with open(os.path.join(pdf_fonts.FONT_DIR, name), 'rb') as fh:
            data = fh.read()
        if not name.startswith('NotoSansJP'):
            (tmp_path / name).write_bytes(data)
        elif damage == 'cut short':
            (tmp_path / name).write_bytes(data[:len(data) // 2])
        elif damage == 'not a font':
            (tmp_path / name).write_bytes(b'<html>404</html>')
    monkeypatch.setattr(pdf_fonts, 'FONT_DIR', str(tmp_path))
    # the next face that has the letters
    text, fonts = _read(_binder(client, '舞台スクリーン', lang='ja'))
    assert '舞台スクリーン' in text and any('NotoSansSC' in f for f in fonts)
    _binder(client, '舞台', lang='ja')
    assert said == ['NotoSansJP-Regular.ttf']       # logged once
    # not one font left: a question mark for each letter, never a box
    monkeypatch.setattr(pdf_fonts, 'FONT_DIR', str(tmp_path / 'none'))
    monkeypatch.setattr(pdf_fonts, 'SYSTEM_FONTS', [])
    pdf_fonts._mixed.cache_clear()
    assert 'A??1' in _read(_binder(client, 'A 舞台 1', lang='ja'))[0]
    laid = cable_labels.lay_out([{'name': '舞台', 'lines': []}], '5160')
    assert laid['missing'] == ['舞台'] and laid['pages'][0][0]['texts'][0]['text'] == '??'


def test_a_font_that_fails_is_in_the_log(fresh, monkeypatch, tmp_path):
    import app
    lines = []
    monkeypatch.setattr(app, 'log_event', lambda action, details=None, **k: lines.append((action, details['file'], k['level'])))
    monkeypatch.setattr(pdf_fonts, 'FONT_DIR', str(tmp_path))
    assert pdf_fonts.face_name('ko', True) is None and pdf_fonts.face_name('ko', True) is None
    assert lines == [('pdf_font_failed', 'NotoSansKR-Bold.ttf', 'warn')]


# ── in the browser ──────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_binder_combine import SEED_JS  # noqa: E402
from test_languages_ui import _open  # noqa: E402

# A binder exported with the show's screens named so: what the PDF's pages
# are sent as, and the widths of their texts as the page measured them.
EXPORT_JS = """async ([lang, names]) => {
    const app = window.app, real = window.fetch, save = app.saveBlobWithPicker;
    app.project.layers.forEach((l, i) => { if (names[i]) l.name = names[i]; });
    let sent = null;
    window.fetch = async (url, init) => {
        if (!String(url).includes('/api/export/pdf-from-pages')) return real(url, init);
        sent = JSON.parse(init.body);
        return new Response(new Blob(['%PDF'], { type: 'application/pdf' }), { status: 200 });
    };
    app.saveBlobWithPicker = async () => true;
    const maps = [], render = window.canvasRenderer.render;
    window.canvasRenderer.render = function (...a) { maps.push(projectFontFamily()); return render.apply(this, a); };
    try { await app.exportBinder('Show', { opts: { ...app.binderPageOptions(), lang } }); }
    finally { window.fetch = real; app.saveBlobWithPicker = save; window.canvasRenderer.render = render; }
    const ctx = document.createElement('canvas').getContext('2d');
    const texts = [];
    lrdPaperFonts.on(lang, () => { for (const p of sent.pages) for (const o of p.ops) if (o.op === 'text') {
        ctx.font = app._bFont(o.size, o.weight); texts.push([o.text, o.size, o.weight, ctx.measureText(o.text).width]); } });
    return { lang: sent.lang || null, texts, maps: [...new Set(maps)], after: app._bFont(24, 400) + projectFontFamily() };
}"""


@pytest.fixture()
def paper(e2e_server, pw_browser, server_project_guard):
    pg = _open(pw_browser, e2e_server)
    pg.asked = []
    pg.on('request', lambda r: '/static/fonts/' in r.url and pg.asked.append(r.url.rsplit('/', 1)[-1]))
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(500)
    yield pg
    assert not pg.errors, pg.errors
    pg.context.close()


def test_english_paper_fetches_no_font(paper):
    out = paper.evaluate(EXPORT_JS, ['en', []])
    assert paper.asked == [] and out['maps'] and not [m for m in out['maps'] if 'LRD' in m]
    assert out['after'].startswith('400 24px Helvetica, Arial, sans-serif') and 'LRD' not in out['after']
    assert paper.evaluate("() => lrdPaperFonts.needed('en', ['Łódź → 3φ'], { a: { b: 'Écran' } })") == []


def test_a_paper_fetches_the_faces_it_needs(paper):
    out = paper.evaluate(EXPORT_JS, ['ja', ['舞台左スクリーン']])
    assert sorted(paper.asked) == ['NotoSansJP-Bold.ttf', 'NotoSansJP-Regular.ttf']
    assert any('LRD Noto Sans JP' in m for m in out['maps']) and 'LRD' not in out['after']
    assert any('舞台左スクリーン' in t for t, *_r in out['texts'])
    # in the PDF as wide as the page measured it, never wider (its Arial has a
    # wider middle dot than Helvetica, and a heavier face past 700), but for
    # the browsers that round each letter to a whole pixel (Linux)
    faces = pdf_fonts.order('ja')
    from reportlab.pdfbase import pdfmetrics
    from routes_export import _pdf_text_width
    for text, size, weight, wide in out['texts']:
        if pdf_fonts._ASIAN.search(text):
            font = 'Helvetica-Bold' if weight >= 600 else 'Helvetica'
            printed = _pdf_text_width(text, font, size, pdfmetrics, faces)
            rounded = 0.5 * len(text)
            assert printed <= wide * 1.005 + rounded, text
            assert weight > 700 or printed >= wide * 0.96 - rounded, text
    # nothing twice; and a name in another script brings its own face
    del paper.asked[:]
    paper.evaluate(EXPORT_JS, ['ja', ['무대', '侧屏']])
    assert sorted(paper.asked) == ['NotoSansKR-Bold.ttf', 'NotoSansKR-Regular.ttf', 'NotoSansSC-Bold.ttf', 'NotoSansSC-Regular.ttf']


def test_a_font_the_page_cannot_fetch_never_stops_an_export(paper):
    paper.route('**/static/fonts/**', lambda r: r.abort())
    out = paper.evaluate(EXPORT_JS, ['ko', ['무대 중앙']])
    assert out['lang'] == 'ko' and any('무대 중앙' in t for t, *_r in out['texts'])
    # and it is asked for again the next time
    paper.unroute('**/static/fonts/**')
    del paper.asked[:]
    paper.evaluate(EXPORT_JS, ['ko', []])
    assert sorted(paper.asked) == ['NotoSansKR-Bold.ttf', 'NotoSansKR-Regular.ttf']


def test_a_show_with_a_picture_on_it_exports(paper):
    """The open show holds the picture as its <img>, which leads on to the
    whole page: only the show's own data is read for its characters."""
    out = paper.evaluate("""async () => {
        const app = window.app, layer = app.project.layers[0], img = new Image();
        img.held = { by: layer };
        layer._imageObj = img; layer._seen = { layer }; layer.loop = { name: '舞台', layer };
        const needs = lrdPaperFonts.needed('en', app.project, { img, _own: '무대' });
        delete layer.loop;
        await app._paperFontsReady({ lang: 'ja' });
        return needs; }""")
    assert out == ['ja'] or out == ['zh-CN'], out
    assert paper.evaluate(EXPORT_JS, ['ja', []])['lang'] == 'ja'


def test_the_page_and_the_server_pick_the_same_faces(paper):
    names = [['TOWER'], ['舞台'], ['舞台', '侧屏'], ['スクリーン', '侧屏'], ['무대', '舞台'], ['髙橋'], ['ＬＥＤ']]
    for lang in ('en', 'ja', 'zh-CN', 'ko'):
        for texts in names:
            got = paper.evaluate("([l, t]) => lrdPaperFonts.needed(l, t)", [lang, texts])
            order = pdf_fonts.order(lang, 'en', texts)
            assert got == sorted(got, key=order.index), (lang, texts)
            used = {code for code in pdf_fonts.ASIAN for t in texts for f, _p in pdf_fonts.runs(t, False, order)
                    if f == f"LRD-{pdf_fonts.FACES[code][0][:-4]}"}
            assert used <= set(got) and (texts != ['TOWER'] or got == ([lang] if lang != 'en' else [])), (lang, texts, got, used)


def test_a_name_without_spaces_wraps_in_its_cell(paper):
    out = paper.evaluate("""async () => { const app = window.app;
        await app._paperFontsReady({ lang: 'ja' });
        return app._inPaperLanguage({ lang: 'ja' }, () => {
            const ctx = document.createElement('canvas').getContext('2d'), book = { measureCtx: ctx };
            const lines = app._bPlainLines(book, '舞台左側スクリーン上段', 400, 120);
            ctx.font = app._bFont(24, 400);
            return { lines, wide: lines.map(l => ctx.measureText(l).width), cut: app._bFit(ctx, '𠮷𠮷𠮷𠮷', 70) }; }); }""")
    assert len(out['lines']) > 1 and ''.join(out['lines']) == '舞台左側スクリーン上段' and max(out['wide']) <= 120
    assert out['cut'] == '𠮷…'


def test_a_breakout_s_cell_breaks_where_its_language_says_the_box_first(paper):
    """The Fiber connections' BREAKOUT cell: it printed tiny, its input cut
    off, where the box comes before the input."""
    paper.route('**/api/language/ja', lambda r: r.fulfill(json={'{input} on {box}': '{box}の{input}'}))
    cells = """async (lang) => { const app = window.app; await lrdI18n.ready(lang); await app._paperFontsReady({ lang });
        return app._inPaperLanguage({ lang }, () => {
            const book = { measureCtx: document.createElement('canvas').getContext('2d') };
            const said = ['X1', 'OPT 1'].map(input => _t('{input} on {box}', { input, box: '上手の箱 XD A' }));
            const cols = [{ title: '', list: 3, words: 'on' }], rows = said.map(t => ({ cells: [t] }));
            book.measureCtx.font = app._bFont(24, 400);
            return { cells: said.map(t => app._bCellLines(book, t, 24, 400, 200, 3, 'on')),
                     room: app._bColNeeds(book, cols, rows, 12, false, true)[0],
                     whole: app._bColNeeds(book, cols, rows, 12)[0] }; }); }"""
    ja = paper.evaluate(cells, 'ja')
    assert ja['cells'] == [['上手の箱 XD Aの', 'X1'], ['上手の箱 XD Aの', 'OPT 1']]
    assert ja['room'] == ja['whole']                # never less than the box's name takes
    assert paper.evaluate(cells, 'en')['cells'] == [['X1 on', '上手の箱 XD A'], ['OPT 1 on', '上手の箱 XD A']]


def test_a_view_pdf_draws_its_pictures_with_the_paper_s_fonts(paper):
    out = paper.evaluate("""async () => { const app = window.app, r = window.canvasRenderer, seen = [], render = r.render;
        app.project.layers[0].name = '侧屏左';
        app.downloadAsPdf = async () => {}; app.downloadRenderedPNGs = async () => {};
        r.render = function (...a) { if (this.exportMode) seen.push(projectFontFamily()); return render.apply(this, a); };
        try { for (const f of ['pdf', 'png']) await app.performExport('T', f, ['pixel-map'], (app.project.canvases || [null]).slice(0, 1).map(c => c && c.id)); }
        finally { r.render = render; }
        return { seen, after: projectFontFamily() }; }""")
    assert 'LRD Noto Sans SC' in out['seen'][0] and 'LRD' not in out['seen'][-1] + out['after']

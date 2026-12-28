"""The paperwork in another language: the pull sheet's window, its workbook,
the binder's pages and the windows that make them, in the pretend language
(?lang=qps, i18n.py), which marks every translated text and lengthens it by
two fifths.

* The workbook's own words are all on the translators' list
  (pull_sheet.WORKBOOK_TEXTS), in feet and in meters; the show's rows,
  position names, tab names and formulas are never put into a language, and
  an English workbook is the one no language was asked for.
* A warning about what the workbook could not hold comes with its parts, for
  the page to say in its own language.
* A binder in another language has the same sheets with the same rows, and
  the title block's date is written that language's way.
* The pull sheet editor, the notes and each export format's settings have no
  English left of their own, and longer words fit them.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_paperwork.py
"""
import io
import json
import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

import i18n  # noqa: E402

ROW = {'type': 'Spares', 'length': "10'", 'qty': 2, 'label': 'Gear', 'notes': 'TOTAL'}


def _build(count=1, rows=1, **meta):
    """The workbook of COUNT positions of ROWS rows, every name in it a word
    of the workbook's own, as {tab: {cell: text}} and its warnings."""
    openpyxl = pytest.importorskip('openpyxl')
    import pull_sheet
    data, warnings = pull_sheet.build_workbook(
        {'positions': [{'name': 'SPARES', 'rows': [ROW] * rows} for _ in range(count)]}, meta)
    book = openpyxl.load_workbook(io.BytesIO(data))
    return {ws.title: {c.coordinate: getattr(c.value, 'text', c.value) for row in ws.iter_rows() for c in row
                       if c.value is not None} for ws in book}, warnings


@pytest.mark.parametrize('unit', ['ft', 'm'])
def test_the_workbook_s_own_words_are_all_on_the_translators_list(monkeypatch, unit):
    pytest.importorskip('openpyxl')
    import pull_sheet
    listed = ({str(t) for t in pull_sheet.WORKBOOK_TEXTS} | {str(t) for t in pull_sheet.HEADERS}
              | {str(pull_sheet.POSITION), str(pull_sheet.EMPTY_TITLE)})
    asked, real = set(), i18n.t
    monkeypatch.setattr(i18n, 't', lambda text, *a, **k: asked.add(str(text)) or real(text, *a, **k))
    _build(8, 70, cable_unit=unit, lang=i18n.PRETEND)
    _build(1, cable_unit=unit, lang=i18n.PRETEND)
    assert {t for t in asked if i18n.is_text(t)} <= listed


def test_a_workbook_in_another_language_keeps_the_show_and_the_formulas():
    import pull_sheet
    en, _ = _build(2, 3)
    assert _build(2, 3, lang='en')[0] == en
    other, _ = _build(2, 3, lang=i18n.PRETEND)
    assert list(other) == list(en)
    changed = {(tab, ref) for tab in en for ref in set(en[tab]) | set(other[tab]) if en[tab].get(ref) != other[tab].get(ref)}
    assert not [ref for ref in changed if str(en[ref[0]].get(ref[1], '')).startswith('=')]
    show = other[pull_sheet.SHEET]
    assert show['A5'] == show['G5'] == 'SPARES' and '«' in show['M5']
    assert [show[f'{c}7'] for c in 'ABCDE'] == ['Spares', "10'", 2, 'Gear', 'TOTAL']
    for tab in (pull_sheet.SPARES, pull_sheet.TOTALS, pull_sheet.README):
        left = [t for t in other[tab].values() if isinstance(t, str) and not t.startswith('=') and i18n.is_text(t) and '«' not in t]
        assert left == [], tab


def test_a_warning_comes_with_its_parts_for_another_language(client):
    body = {'project_name': 'P', 'pull_list': {'positions': [{'name': f'P{i}', 'rows': [ROW]} for i in range(8)]}}
    english = client.post('/api/export/pull-sheet', json=body)
    warnings = json.loads(english.headers['X-Pull-Sheet-Warnings'])
    assert warnings == ['The sheet holds 6 positions; P6, P7 went to the Overflow tab and are not in TOTALS or Spares.']
    assert 'X-Pull-Sheet-Warnings-Said' not in english.headers
    other = client.post('/api/export/pull-sheet', json=body, headers={'X-LRD-Lang': i18n.PRETEND})
    assert json.loads(other.headers['X-Pull-Sheet-Warnings']) == warnings
    said, = json.loads(other.headers['X-Pull-Sheet-Warnings-Said'])
    assert said['values'] == {'n': 2, 'most': 6, 'names': 'P6, P7'}
    assert i18n.fill(said['other'], said['values']) == warnings[0]


# ── in a browser ───────────────────────────────────────────────────────

@pytest.fixture(scope='module')
def pretend(e2e_server, pw_browser, server_project_guard):
    from test_binder import SEED_JS
    from test_languages_ui import _open
    pg = _open(pw_browser, e2e_server + '/?lang=qps')
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(500)
    yield pg
    assert not pg.errors, pg.errors
    pg.context.close()


def _english_of_its_own(pg, root):
    """What is still English under ROOT but the show's names, the gear's
    names and a file's name."""
    from test_languages_ui import _left
    data = pg.evaluate("""() => { const a = window.app, p = a.buildPullSheet(), out = new Set(['EA']);
        for (const pos of p.positions) { out.add(pos.name); (pos.rows || []).forEach(r => ['type', 'label', 'notes'].forEach(k => out.add(r[k]))); }
        for (const e of document.querySelectorAll('.pull-table td, .pull-table input, [class*=pull-pos]')) { out.add(e.title); }
        return [...out].filter(Boolean); }""")
    names = {*data, 'SR', 'SR Beach', 'CENTER', 'WALL-A, WALL-B', 'WALL-A, WALL-B, CENTER'}
    return [t for t in _left(pg, root) if t.split(': ', 1)[-1] not in names and not t.startswith('Untitled')]


def test_the_pull_sheet_editor_is_translated_and_fits(pretend):
    from test_languages_ui import CUT_JS
    pretend.evaluate("() => window.app.openPullSheetEditor()")
    pretend.wait_for_selector('#pull-sheet-modal .pull-table', state='visible')
    try:
        assert _english_of_its_own(pretend, '#pull-sheet-modal') == []
        assert pretend.evaluate(CUT_JS, '#pull-sheet-modal') == []
    finally:
        pretend.click('#pull-sheet-close')


def test_every_export_format_is_translated_and_fits(pretend):
    from test_languages_ui import CUT_JS
    pretend.evaluate("() => { window.app.handleMenuAction('export-png'); }")
    pretend.wait_for_selector('#export-modal', state='visible')
    try:
        for fmt in pretend.evaluate("() => [...document.getElementById('export-format').options].map(o => o.value)"):
            pretend.select_option('#export-format', fmt)
            pretend.wait_for_timeout(200)
            left = [t for t in _english_of_its_own(pretend, '#export-modal') if not t.split(' (')[0].endswith(('.obj', '.mtl', '.png'))]
            assert left == [], fmt
            assert pretend.evaluate(CUT_JS, '#export-modal') == [], fmt
    finally:
        pretend.click('#export-cancel')


def test_the_cable_stock_lists_are_translated_and_fit(pretend):
    from test_languages_ui import CUT_JS
    pretend.evaluate("() => { window.app.handleMenuAction('preferences'); }")
    pretend.wait_for_selector('#preferences-modal', state='visible')
    try:
        pretend.evaluate("() => window.app.showPreferencesTab('stock')")
        pretend.check('#pref-cable-stock-per-kind')
        pretend.wait_for_timeout(200)
        assert _english_of_its_own(pretend, '#pm-sec-stock') == []
        assert pretend.evaluate(CUT_JS, '#preferences-modal') == []
        # (a label under the box beside it is over no other text)
        under = pretend.evaluate("""() => [...document.querySelectorAll('#pm-sec-stock .pm-row > label:first-child')]
            .filter(e => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)""")
        assert under == []
    finally:
        pretend.click('#preferences-cancel')


def test_a_binder_in_another_language_holds_the_same_rows(pretend):
    """Only continued pages may differ, longer words taking more room."""
    out = pretend.evaluate("""() => { const app = window.app;
        const set = (lang) => { const pages = app.renderBinderPages({ ...app.binderPageOptions(), lang }, { bitmaps: false });
            return { units: [...new Set(pages.plan.map(p => p.unit))],
                     titles: pages.plan.filter(p => /^(power|data|power-wiring|data-wiring|rigging):/.test(p.unit)).map(p => p.sheetTitle), texts: pages.flatMap(p => p.ops.filter(o => o.op === 'text').map(o => o.text)) }; };
        const gear = (lang) => lrdI18n.within(lang, () => app.buildPullSheet().positions.map(p => p.rows.map(r => [r.type, r.length, r.qty])));
        const real = lrdI18n.lang, date = lrdI18n.within('en', () => app._pullSheetDate().date);
        let german;
        try { lrdI18n.lang = () => 'de'; german = app._pullSheetDate().date; } finally { lrdI18n.lang = real; }
        return { en: set('en'), qps: set('qps'), gear: [gear('en'), gear('qps')], date, german }; }""")
    assert out['en']['units'] == out['qps']['units'] and out['gear'][0] == out['gear'][1]
    assert not [t for t in out['en']['texts'] if '«' in t]
    # a screen's sheet: its name, then the sheet's and the side's
    titles = out['qps']['titles']
    assert titles and not [t for t in titles if [p for p in t.split(' · ')[1:] if '«' not in p]], titles
    assert re.fullmatch(r'[A-Z][a-z]{2} \d{1,2}, \d{4}', out['date']) and out['date'] in out['en']['texts']
    assert re.match(r'\d{1,2}\. ', out['german'])

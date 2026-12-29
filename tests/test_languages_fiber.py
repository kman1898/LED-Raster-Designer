"""The Fiber Plan, strands, IDM, phone and output windows in another language.

The pretend language (?lang=qps, i18n.py) marks every translated text and
lengthens it by two fifths (test_languages_ui.py). Here, in each window:

* nothing is left in plain English but names, models and codes;
* nothing is cut off or over something else;
* what is stored stays English: the strand colors on a phone are translated,
  the show is not changed by being looked at.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_fiber.py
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

import fiber_plan_rig as rig  # noqa: E402
import test_languages_ui as ui  # noqa: E402
from conftest import open_app  # noqa: E402
from fiber_plan_rig import CVT, H4F, H5, SX40, at, bubble, dot, outs  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402

CARD = {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}
SPEC = {'beaches': ['TRUSS', 'DECK'],
        'procs': [{'name': 'MAIN', 'device': H5, 'cards': [CARD]}, {'name': 'SX', 'device': SX40, 'beach': 0}],
        'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP A'},
                   {'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 2, 'name': 'Cat6A A'}],
        'bidi': [0], 'links': [[0, 'p1', 1, [1]], [2, 'p1', 0, [1, 2]]]}

# The names in the show above, and what the show is stored with.
NAMES = re.compile(r'''\b(MAIN|SX|TRUSS|DECK|FEED|Untitled\ Project|LED\ Raster\ Designer|[Tt]runk\ [A-D]|(C\d\ )?OPT\ ?\d
    |CVT4K(-S)?|XD|[A-D]-[A-D]|(MTP|TAC|Cat6A)(\ \d+)?(\ [A-Z])?|MPO|LC(\ duplex)?|SC|ST|opticalCON|DUO|QUAD|Cat5e|Cat6
    |snake\ [A-Z]|BiDi|TX|RX|\d+\ channel|SM|MM)\b|https?://\S+''', re.X)


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server + '/?lang=qps')
    # (a wide face: each computer has its own system font)
    pg.add_style_tag(content='* { font-family: Verdana, "DejaVu Sans" !important; }')
    yield pg
    context.close()


@pytest.fixture(scope="module")
def ids(page):
    made = rig.build(page, SPEC, tab=False)
    page.evaluate(FEED_JS)
    rig.open_tab(page)
    return made


# Every text and label shown under ROOT, the marked ones too: a name or a
# word joined to a translated one counts by itself.
TEXTS_JS = ui.UNMARKED_JS.replace("|| text.includes('«') ", '').replace("&& !text.includes('«') ", '').replace(
    '!marked && !/»/.test(text)', '!marked || /«.*»/.test(text)').replace('([root, shown]) =>', '(root, shown = true) =>')


def english_in(text):
    """What of TEXT is neither translated nor a name (a translated text may
    hold others)."""
    text, n = re.sub(r'^(title|placeholder|aria-label|data-tooltip|data-label): ', '', text), 1
    while n:
        text, n = re.subn('«[^«»]*»', ' ', text)
    return ui.i18n.is_text(NAMES.sub(' ', text))


def left(pg, root):
    """What is still English under ROOT once the show's own names are out."""
    return sorted({t for t in pg.evaluate(TEXTS_JS, root) if english_in(t)})


def looks_right(pg, root, cut=True):
    # (a box's name in a small screen's tile is cut in English too)
    found = {'english': left(pg, root), 'cut': [c for c in pg.evaluate(ui.CUT_JS, root) if c != 'cut: CVT4K A-B'] if cut else []}
    assert not any(found.values()), json.dumps(found, ensure_ascii=False, indent=1)


def test_the_plan_its_toolbar_and_panel(page, ids):
    looks_right(page, '#fp-view')
    page.mouse.click(*at(page, bubble(ids['cables'][1])))
    page.wait_for_timeout(200)
    looks_right(page, '#fp-view')
    page.keyboard.press('Escape')


def test_the_right_click_menus(page, ids):
    for sel in (bubble(ids['cables'][0]), bubble(ids['cables'][1]), dot(outs(page)[0][0])):
        page.mouse.click(*at(page, sel), button='right')
        page.wait_for_selector('#fp-ctx', state='visible')
        looks_right(page, '#fp-ctx')
        page.keyboard.press('Escape')


@pytest.mark.parametrize('call', ["_fpOpenCableWindow(c[0])", "_fpOpenCableWindow(c[1])", "_fpOpenAddBarrel(c[0])",
                                  "_fpOpenNewSnake()", "_fpOpenOtherFiber()", "_fpAddLocation()"])
def test_the_plan_s_windows(page, ids, call):
    page.evaluate("([call, c]) => { new Function('c', `window.app.${call}`)(c); }", [call, ids['cables']])
    page.wait_for_selector('#fp-modal-host > *', state='visible')
    page.wait_for_timeout(150)
    try:
        looks_right(page, '#fp-modal-host')
    finally:
        page.keyboard.press('Escape')


def test_a_name_without_spaces_fits_its_note(page, ids):
    """A Japanese name runs on with no space to break at: the note is as
    tall as the lines it takes."""
    cable = ids['cables'][0]
    rename = """async ([id, name]) => { const a = window.app;
        await fetch(`/api/fiber-cables/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
        a.project = await fetch('/api/project').then(r => r.json()); await a.refreshProcessors(); }"""
    page.evaluate(rename, [cable, '上手側中継用光ケーブル予備系統第二回線'])
    rig.open_tab(page)
    try:
        got = page.evaluate("""(sel) => { const e = document.querySelector(sel), box = e.getBoundingClientRect(), r = document.createRange();
            r.selectNodeContents(e); const t = r.getBoundingClientRect(); return [t.top - box.top, box.bottom - t.bottom]; }""", bubble(cable))
        assert min(got) >= -1, got
    finally:
        page.evaluate(rename, [cable, 'TAC A'])
        rig.open_tab(page)


def test_the_strands_window(page, ids):
    for cable in ids['cables'][:2]:
        page.evaluate("(c) => window.app.openStrands(c)", cable)
        page.wait_for_selector('#strands-modal', state='visible')
        try:
            looks_right(page, '#strands-modal')
        finally:
            page.keyboard.press('Escape')


def test_use_a_phone(page, ids):
    page.evaluate("(c) => window.app.openFiberPhoneDialog([c])", ids['cables'][0])
    page.wait_for_function("""() => { const b = document.querySelector('#idm-phone-modal .idm-phone-body');
        return b && b.offsetParent && !b.hasAttribute('aria-busy'); }""")
    try:
        looks_right(page, '#idm-phone-modal')
    finally:
        page.keyboard.press('Escape')


def test_output_to_display(page, ids):
    page.evaluate("() => document.getElementById('btn-output-display').click()")
    page.wait_for_selector('#output-display-modal', state='visible')
    page.wait_for_timeout(300)
    try:
        looks_right(page, '#output-display-modal')
    finally:
        page.click('#output-display-close')


def test_the_idm_panel(page, ids):
    page.evaluate("""() => { const a = window.app, l = a.project.layers.find(x => (x.type || 'screen') === 'screen');
        l.idm = { modulesX: 2, modulesY: 2, marks: { '0,0,0,0': { style: 'color', color: '#ff1a1a' },
            '0,0,1,0': { style: 'color', color: '#ff1a1a', swapped: true } } };
        a.updateLayers([l], true, 'Set Modules'); a.selectLayer(l); }""")
    page.click('.view-tab[data-mode="idm"]')
    page.wait_for_function("() => window.canvasRenderer.viewMode === 'idm'")
    page.wait_for_timeout(400)
    panel = page.evaluate("""() => { const l = document.getElementById('idm-list');
        const p = l.closest('.panel-content') || l.parentElement;
        p.dataset.idmPanel = '1'; return p.id || p.className; }""")
    assert panel
    looks_right(page, '[data-idm-panel]')


@pytest.mark.parametrize('path', ['/fiber-phone', '/idm-phone'])
def test_the_phones(page, ids, e2e_server, pw_browser, path):
    context = pw_browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
                                     device_scale_factor=2)
    try:
        ph = context.new_page()
        ph.goto(f'{e2e_server}{path}?lang=qps', wait_until='domcontentloaded')
        ph.wait_for_timeout(2500)
        looks_right(ph, 'body')
        # its own language: the computer's page beside it stays as it was
        assert ph.evaluate("() => lrdI18n.page()") == 'qps'
        other = context.new_page()
        other.goto(f'{e2e_server}{path}?lang=en', wait_until='domcontentloaded')
        other.wait_for_timeout(1500)
        assert '«' not in other.inner_text('body')
    finally:
        context.close()


def test_what_the_server_says_of_a_strand(page, ids):
    """Its sentences, a strand's color and a run's name inside them: English
    in the answer, as ever, and whole in the page's language."""
    asks = [('PUT', f"/api/fiber-cables/{ids['cables'][0]}/strands/2", {'bad': True}, 'note'),
            ('PUT', f"/api/fiber-cables/{ids['cables'][0]}/strands/2", {'bad': False}, 'note'),
            ('POST', f"/api/fiber-cables/{ids['cables'][0]}/swap", {'from': [5], 'to': [6]}, 'error'),
            ('POST', f"/api/fiber-cables/{ids['cables'][0]}/swap", {'from': [1], 'to': [90]}, 'error'),
            ('PUT', f"/api/fiber-cables/{ids['cables'][1]}", {'kind': 'tac', 'strands': 12}, 'note')]
    got = page.evaluate("""async (asks) => { const out = [];
        for (const [method, url, body, key] of asks) {
            const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-LRD-Lang': lrdI18n.page() }, body: JSON.stringify(body) });
            const data = await r.json(); out.push([data[key], _tError(data, '', key)]);
        } return out; }""", asks)
    assert got[0][0] == '2 Orange is marked bad. XD A X1 moved to 3 Green.'
    assert got[1][0] == '2 Orange is marked good.'
    for english, said in got:
        assert '«' not in english and '«' in said, (english, said)
        assert not english_in(said), said


def test_no_text_is_read_too_early_or_missing_from_the_list(page, ids):
    seen = page.evaluate("() => ({ early: [...lrdI18n.seen.early], unlisted: [...lrdI18n.seen.unlisted] })")
    assert seen == {'early': [], 'unlisted': []}
    assert not page.errors, page.errors

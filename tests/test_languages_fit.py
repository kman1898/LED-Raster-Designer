"""The translations fit: every language whose file is complete, in the real
app at a laptop's window size, on one invented show.

* The app: the menus, every tab with both side panels, the hardware tray,
  each section of Preferences, every export format, Cable Labels and the
  pull sheet. No word is cut off, runs past what it stands in, or lies over
  another. What English does in the same place (a long name typed into the
  show, say) is not counted.
* The binder, in the languages on offer: every page of Full and of Simple
  on the smallest sheet stays inside its drawing area, with no two texts
  over one another and none cut short.

A word that is too long is made shorter in static/i18n/<code>.json, the same
word everywhere it is used, or is given room in every language but English.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_fit.py
"""
import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

import i18n  # noqa: E402
from conftest import replaces_show  # noqa: E402
from test_binder import SEED_JS  # noqa: E402
from test_binder_fiber_drawings import TOUCH_JS  # noqa: E402
from test_binder_sheet_bounds import BOUNDS_JS, TOL, _offenders, _opts  # noqa: E402
from test_languages_ui import CUT_JS, _open  # noqa: E402


def _complete(code):
    return code != 'en' and set(i18n.catalog(code)) >= set(i18n._load('strings.json'))


LANGS = [c for c in i18n.languages() if _complete(c)]
ON_OFFER = [x['code'] for x in i18n.offered() if x['code'] != 'en']

# A second screen drawn by hand past its breaker, a second distro, a service,
# and the title block's fields: the words that only then show.
MORE_JS = replaces_show("""async () => {
    const app = window.app;
    const send = (m, url, body) => fetch(url, {method: m, headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)}).then(r => r.json());
    const made = await send('POST', '/api/layer/add', {name: 'BANNER', columns: 10, rows: 2, cabinet_width: 100,
        cabinet_height: 200, offset_x: 0, offset_y: 620});
    const row = (n) => [...Array(10).keys()].map(col => ({row: n, col}));
    await send('PUT', `/api/layer/${made.id}`, {panelWatts: 500, powerVoltage: 208, powerAmperage: 20,
        powerCustomPath: true, powerFlowPattern: 'custom', powerCustomPaths: {1: row(0), 2: row(1)},
        showPowerCircuitInfo: true});
    app.project = await (await fetch('/api/project')).json();
    app.project.name = 'Harbor Lights';
    app.project.services = [];
    for (const [k, v] of Object.entries({venue: 'Harbor Hall', dates: 'March 2027', designer: 'A. Rivera'})) {
        app.setBinderField(k, v, 'Set Up');
    }
    app.addService({name: 'House left', ratingA: 200});
    app.setDistroService(app.getDistros()[0].id, app.getServices()[0].id);
    app.addDistro({name: 'SL'});
    app.saveClientSideProperties();
    app.renderLayers();
    app.renderHardwareDock();
    window.canvasRenderer.render();
}""")

# Under ROOT: a closed list or an empty box whose words do not fit it, a text
# cut with dots, a control or a text past the right edge of what it stands in.
FIT_JS = r"""(root) => {
    const host = document.querySelector(root), out = [];
    if (!host || !host.getClientRects().length) return [`${root} is not on the page`];
    const seen = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
    const pen = document.createElement('canvas').getContext('2d');
    const width = (s, t) => { pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        return pen.measureText(t).width; };
    const at = (e) => { let u = e; while (u && !u.id) u = u.parentElement;
        return `${u ? '#' + u.id : ''} ${e.tagName.toLowerCase()}`; };
    for (const e of host.querySelectorAll('*')) {
        if (!seen(e) || e.closest('svg') || /^(OPTION|OPTGROUP|SCRIPT|STYLE)$/.test(e.tagName)) continue;
        const s = getComputedStyle(e);
        const room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 2;
        // (a list its own short name stands in front of shows none of its words)
        const picked = e.tagName === 'SELECT' && e.id !== 'canvas-size-list' && e.options[e.selectedIndex];
        const cut = (what, text, by) => { if (by > 0) out.push(`${what}: ${text} @${at(e)} by ${Math.ceil(by)}`); };
        if (picked && s.whiteSpace !== 'normal') {
            cut('cut in its list', picked.label.trim(), width(s, picked.label.trim()) - room);
        }
        if (e.tagName === 'INPUT' && !e.value) cut('cut in its box', e.placeholder, width(s, e.placeholder || '') - room);
        const own = [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim());
        const control = /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.tagName);
        if (!own.length && !control) continue;
        const text = (picked ? picked.textContent : e.textContent || e.value || '').trim().slice(0, 60);
        if (own.length && s.textOverflow === 'ellipsis') cut('cut with dots', text, e.scrollWidth - e.clientWidth - 1);
        let box = e.getBoundingClientRect();
        if (own.length && !control) {
            const r = document.createRange();
            r.setStartBefore(own[0]);
            r.setEndAfter(own[own.length - 1]);
            box = r.getBoundingClientRect();
        }
        if (box.width < 2 || box.height < 2 || /absolute|fixed/.test(s.position)) continue;
        for (let u = e.parentElement, k = 0; u && u !== host.parentElement && k < 6; u = u.parentElement, k++) {
            const us = getComputedStyle(u), edge = u.getBoundingClientRect().right;
            if (/absolute|fixed/.test(us.position) || (us.overflowX !== 'visible' && u.scrollWidth <= u.clientWidth + 1)) break;
            if (!/inline|contents/.test(us.display) && box.right > edge + 2) {
                cut('past its edge', text, box.right - edge);
                break;
            }
        }
    }
    return [...new Set(out)];
}"""

# The readout of a run being drawn comes in the middle of a drag: it may not
# give the strip another row, which would move the canvas under the pointer.
READOUT_JS = """() => {
    const strip = document.getElementById('canvas-controls'), was = strip.offsetHeight;
    window.canvasRenderer._syncCustomRunReadout({label: 'SR12-6', pill: '16 / 24', selected: 12, kind: 'power'});
    const now = strip.offsetHeight, seen = document.getElementById('custom-run-readout').getBoundingClientRect();
    window.canvasRenderer._syncCustomRunReadout(null);
    return [...(now === was ? [] : ['it moves the canvas']), ...(seen.width && seen.right <= innerWidth ? [] : ['it is not in view'])];
}"""

TABS = ('pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'fiber-plan', 'power', 'rigging', '3d', 'idm')
PREFS = ('wall', 'look', 'palettes', 'data', 'power', 'distros', 'binder', 'pull', 'stock', 'controls')


def _look(pg):
    """{place: what does not fit there}, over the app's main places."""
    found = {}

    def see(place, *roots):
        found[place] = [t for r in roots for t in pg.evaluate(CUT_JS, r) + pg.evaluate(FIT_JS, r)]

    def act(name):
        pg.evaluate("(a) => { window.app.handleMenuAction(a); }", name)

    def closed(root, button):
        pg.click(button)
        pg.wait_for_selector(root, state='hidden')

    see('top', '#menu-bar', '#toolbar', '#view-tabs')
    found['the run readout in a drag'] = pg.evaluate(READOUT_JS)
    for menu in ('file', 'edit', 'view', 'help'):
        pg.click(f'.menu-item[data-menu="{menu}"]')
        see(f'{menu} menu', f'#menu-{menu}')
        pg.keyboard.press('Escape')
    pg.set_viewport_size({'width': 1366, 'height': 2600})
    for tab in TABS:
        pg.click(f'.view-tab[data-mode="{tab}"]')
        pg.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
        see(tab, '#left-sidebar', '#right-sidebar',
            *([] if tab == 'fiber-plan' else ['#canvas-controls']),
            *(['#hardware-dock'] if tab in ('data-flow', 'power') else []))
    pg.set_viewport_size({'width': 1366, 'height': 768})
    pg.click('.view-tab[data-mode="pixel-map"]')
    act('preferences')
    pg.wait_for_selector('#preferences-modal', state='visible')
    for section in PREFS:
        pg.evaluate("(k) => window.app.showPreferencesTab(k)", section)
        see(f'Preferences, {section}', '#preferences-modal')
    closed('#preferences-modal', '#preferences-cancel')
    act('export-png')
    pg.wait_for_selector('#export-modal', state='visible')
    for kind in pg.evaluate("() => [...document.getElementById('export-format').options].map(o => o.value)"):
        pg.select_option('#export-format', kind)
        see(f'Export, {kind}', '#export-modal')
    closed('#export-modal', '#export-cancel')
    act('cable-labels')
    pg.wait_for_selector('#cable-labels-modal', state='visible')
    see('Cable Labels', '#cable-labels-modal')
    closed('#cable-labels-modal', '#cable-labels-close')
    pg.evaluate("() => window.app.openPullSheetEditor()")
    pg.wait_for_selector('#pull-sheet-modal .pull-table', state='visible')
    see('pull sheet', '#pull-sheet-modal')
    closed('#pull-sheet-modal', '#pull-sheet-close')
    return found


def _show(pw_browser, server, lang):
    pg = _open(pw_browser, f'{server}/?lang={lang}', viewport=(1366, 768))
    pg.evaluate(SEED_JS)
    pg.evaluate(MORE_JS)
    return pg


_english = {}


def _kind(place, text):
    """What is wrong and where, without the words, and by how much: English
    may be a hair too long in the same place, or a name in the show be cut."""
    where = text.split(' @')[-1] if ' @' in text else text
    by = re.search(r' by (\d+)$', where)
    return (place, text.split(':')[0], where[:by.start()] if by else where), int(by.group(1)) if by else 0


@pytest.fixture
def english(e2e_server, pw_browser, server_project_guard):
    if not _english:
        pg = _show(pw_browser, e2e_server, 'en')
        try:
            for place, texts in _look(pg).items():
                for t in texts:
                    kind, by = _kind(place, t)
                    _english[kind] = max(by, _english.get(kind, 0))
        finally:
            pg.context.close()
        _english['read'] = 0
    return _english


@pytest.mark.parametrize('lang', LANGS)
def test_every_word_fits_in_the_app(e2e_server, pw_browser, english, lang):
    pg = _show(pw_browser, e2e_server, lang)
    try:
        bad = [f'{place}: {t}' for place, texts in _look(pg).items() for t in texts
               for kind, by in [_kind(place, t)] if by > english.get(kind, -1) + 2]
        assert not bad, '\n' + '\n'.join(bad)
        assert pg.errors == []
    finally:
        pg.context.close()


SHORT_JS = """(opts) => window.app.renderBinderPages(opts, {bitmaps: false}).flatMap((r, i) => r.ops
    .filter(o => o.op === 'text' && /…$/.test(String(o.text))).map(o => `page ${i + 1}: ${o.text}`))"""


@pytest.mark.parametrize('lang', ON_OFFER)
def test_every_binder_page_fits(e2e_server, pw_browser, server_project_guard, lang):
    touching = TOUCH_JS.replace("if (p.kind !== 'fiber') return;", '')
    assert touching != TOUCH_JS
    pg = _show(pw_browser, e2e_server, lang)
    # measured in the fonts the paper is printed in (paper-fonts.js)
    pg.evaluate("async () => { await window.app._paperFontsReady(); lrdPaperFonts.use(); }")
    try:
        for mode in ('full', 'simple'):
            opts = _opts(mode=mode, facts=True, simpleMaps=True, groupSheets={})
            pages = pg.evaluate(BOUNDS_JS, [opts, TOL])
            assert len(pages) > 12, (mode, len(pages))
            assert not _offenders(pages), (mode, _offenders(pages))
            on_another = pg.evaluate(touching, opts)
            assert not on_another, (mode, on_another[:8])
            cut = pg.evaluate(SHORT_JS, opts)
            assert not cut, (mode, cut[:8])
        assert pg.errors == []
    finally:
        pg.context.close()

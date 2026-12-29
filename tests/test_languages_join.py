"""What one part of the app reads of another, in another language.

The parts of the app hand each other values, never the words a reader sees:
an edit on the pull sheet, a box that is a backup, a note about a screen and
a guide's check hold whatever the words say. And what the server refuses or
notes reaches the page in the page's language, with nothing of it left on
the show.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_join.py
"""
import json
import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

import i18n  # noqa: E402
PRETEND = {'X-LRD-Lang': i18n.PRETEND}


# ── the server's answers ─────────────────────────────────────────────────

def test_an_answer_holds_its_parts_wherever_it_says_something():
    """Beside each text of an answer, its parts; a list's in step with it."""
    plain = {'n': 1, 'message': i18n.say('Card {n}', n=2), 'warnings': ['typed', i18n.say('Card {n}', n=3)],
             'deep': [{'error': i18n.say('{a}, so it stays.', a=i18n.say('Card {n}', n=4))}]}
    out = json.loads(json.dumps(i18n.with_parts(plain)))
    assert out['message'] == 'Card 2' and out['message_said']['values'] == {'n': 2}
    assert out['warnings'] == ['typed', 'Card 3']
    assert out['warnings_said'][0] is None and out['warnings_said'][1]['values'] == {'n': 3}
    inner = out['deep'][0]['error_said']['values']['a']
    assert out['deep'][0]['error'] == 'Card 4, so it stays.' and inner['values'] == {'n': 4}
    assert json.loads(json.dumps(plain)).keys() == {'n', 'message', 'warnings', 'deep'}, 'the answer itself is as it was'


def test_an_english_page_gets_no_parts_and_another_does(client):
    bad = {'deviceId': 'none'}
    english = client.post('/api/processors', json=bad)
    other = client.post('/api/processors', json=bad, headers=PRETEND)
    assert english.status_code == other.status_code == 400
    en, qps = english.get_json(), other.get_json()
    assert not [k for k in en if k.endswith('_said')]
    assert {k: v for k, v in qps.items() if not k.endswith('_said')} == en


# ── the browser ──────────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import test_binder_fiber_drawings as fiber  # noqa: E402
import test_box_power as box  # noqa: E402
from test_languages_ui import CUT_JS, _left, _open  # noqa: E402
from test_box_power import SEED_JS as BOX_SEED_JS  # noqa: E402
from test_cable_labels import BUSY, EMPTY_JS  # noqa: E402
from test_cat_snake import SEED_JS as CAT_SEED_JS  # noqa: E402
from test_binder_cat_snake_page import SNAKE_JS  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402
from test_pull_list import SEED_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def pg(e2e_server, pw_browser):
    page = _open(pw_browser, e2e_server)
    # the pretend language's texts, for a build in it (lrdI18n.within)
    assert page.evaluate("() => lrdI18n.ready('qps')")
    yield page
    assert not page.errors, page.errors
    page.context.close()


@pytest.fixture
def show(pg):
    pg.evaluate(EMPTY_JS)
    return pg.evaluate(SEED_JS)


LIST_JS = """(lang) => lrdI18n.within(lang, () => {
    const app = window.app;
    app._circuitTailCache = null;
    return app.buildPullSheet().positions.map(p => ({ key: app.pullPositionKey(p), rows: p.rows.map(r =>
        ({ key: app.pullRowKey(r), type: r.type, says: app.pullTypeText(r.type), length: r.length, qty: r.qty })) }));
})"""


def test_an_edit_on_the_pull_sheet_holds_in_every_language(pg, show):
    """The rows are kept by their English type, so an edit made in one
    language is there in another."""
    english, other = pg.evaluate(LIST_JS, 'en'), pg.evaluate(LIST_JS, 'qps')
    bare = [[(r['key'], r['type'], r['length'], r['qty']) for r in p['rows']] for p in english]
    assert bare == [[(r['key'], r['type'], r['length'], r['qty']) for r in p['rows']] for p in other]
    rows = [r for p in other for r in p['rows']]
    assert any('«' in r['says'] for r in rows), 'some type is shown translated'
    assert not [r for r in rows if '«' in r['key'] + r['type']]
    # an edit of a row whose type is translated, made in the pretend language
    where, row = next((p['key'], r) for p in other for r in p['rows'] if '«' in r['says'])
    pg.evaluate("""([pos, row]) => lrdI18n.within('qps', () => {
        window.app.setPullSheetRowEdit(pos, row, { qty: '77' });
    })""", [where, row['key']])
    for lang in ('en', 'qps'):
        got = next(r for p in pg.evaluate(LIST_JS, lang) if p['key'] == where
                   for r in p['rows'] if r['key'] == row['key'])
        assert got['qty'] == 77, lang


def test_a_backup_is_one_in_every_language(pg):
    """The far box of a pair, and what its paper says of it: read off the
    boxes, not off the words "backup of"."""
    pg.evaluate(EMPTY_JS)
    fiber._show(pg, fiber.APPROVED)
    out = pg.evaluate("""() => {
        const app = window.app;
        const read = () => app._fiberAllBoxes().map(b => [app._bfBoxBacksUp(b.box), app._bfBoxNote(b.box)]);
        lrdI18n.add('ja', { 'backup of {name}': '{name}のバックアップ' });
        return { en: read(), qps: lrdI18n.within('qps', read), ja: lrdI18n.within('ja', read) };
    }""")
    backs = [b for b, _ in out['en']]
    assert [n.startswith('backup of ') for _, n in out['en']] == backs and any(backs) and not all(backs), out
    for lang in ('qps', 'ja'):
        assert [b for b, _ in out[lang]] == backs, out
        assert not [n for b, n in out[lang] if b and n.startswith('backup of ')], out


def test_the_labels_are_in_the_paper_s_language_and_names_stay(pg):
    """A German binder's labels are German too, printed from an English app;
    a cable's own name, a screen's and a box's are as they were typed."""
    pg.evaluate(EMPTY_JS)
    ids = pg.evaluate(CAT_SEED_JS)
    pg.evaluate(SNAKE_JS, ids)
    pg.evaluate(FEED_JS)
    pg.evaluate("""async (ids) => { const app = window.app;
        await app.setFiberLink(app.fiberBoxById(ids.xds[1]), 'b1', {copper: 'Cat6A', ft: 50});
        await app.refreshProcessors(); }""", ids)
    out = {}
    for lang in ('en', 'qps'):
        out[lang] = pg.evaluate("""async (lang) => {
            const app = window.app;
            app._cableLabelLanguage = () => lang;
            await app.openCableLabels();
            const got = app._cableLabels.records;
            app.closeCableLabels();
            delete app._cableLabelLanguage;
            return got;
        }""", lang)
        pg.wait_for_selector('#cable-labels-modal', state='hidden')
    assert pg.evaluate("() => lrdI18n.lang()") == 'en'
    assert [(r['key'], r['name'], r['screen']) for r in out['en']] == [(r['key'], r['name'], r['screen']) for r in out['qps']]
    assert 'Backup' in [r['note'] for r in out['en']]
    for en, qps in zip(out['en'], out['qps']):
        assert qps['note'] == (i18n.pretend(en['note']) if en['note'] else '')
        assert '«' in qps['kind'] and '«' not in json.dumps(en, ensure_ascii=False)


def test_the_backup_column_prints_the_pairs_whatever_the_words(pg):
    """The binder's Backup column is the pairs alone. A language may word
    "Backup: A to B" with no colon, or with the pairs first."""
    pg.evaluate(EMPTY_JS)
    fiber._show(pg, fiber.APPROVED)
    out = pg.evaluate("""async () => {
        const app = window.app;
        lrdI18n.add('ja', { 'Backup: {pairs}': '{pairs}のバックアップ', '{main} to {backup}': '{main}→{backup}' });
        const paper = () => app.renderBinderPages({ ...app.binderPageOptions(), hardware: true }, { bitmaps: false })
            .flatMap(p => p.ops.filter(o => o.op === 'text').map(o => o.text));
        // an SQ200 too: the server words its pairs
        const send = (url, method, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' },
                                                         body: JSON.stringify(body) }).then(r => r.json());
        const p = (await send('/api/processors', 'POST', { deviceId: 'brompton-sq200' })).processors.pop();
        await send(`/api/processors/${p.id}/slots/0`, 'PUT', { deviceId: 'brompton-card-qd-s' });
        await send(`/api/processors/${p.id}`, 'PUT', { redundancy: true });
        await app.refreshProcessors();
        const said = () => app._processorsResolved.map(p => [app._dockLoopText(p), app._dockLoopPairs(p)]);
        return { en: said(), ja: lrdI18n.within('ja', said), paper: { en: paper(), ja: lrdI18n.within('ja', paper) } };
    }""")
    assert len(out['en']) >= 3
    for text, pairs in out['en']:
        assert text == f'Backup: {pairs}' and re.match('A to B', pairs), out['en']
    for text, pairs in out['ja'][:2]:
        assert (text, pairs) == ('A→B, C→Dのバックアップ', 'A→B, C→D'), out['ja']
    # and on the sheet itself
    assert 'A to B, C to D' in out['paper']['en'], out['paper']['en']
    assert 'A→B, C→D' in out['paper']['ja'], out['paper']['ja']


def test_a_cleared_screen_s_note_is_dropped_in_every_language(pg, show):
    """A screen that lost its multis with a change gets no note about where
    their cables went (_cableCarrySay). A language may put the screen's name
    last, or write no colon after it."""
    out = pg.evaluate("""() => {
        const app = window.app, toast = app._toast, said = [], lines = [
            '{screen}: circuit {circuit}’s first cabinet is on no circuit now, so its {cable} was removed.',
            '{screen}: the {cable} on circuit {old} moved to circuit {circuit}. Its first cabinet no longer starts a circuit, '
                + 'and {circuit} now holds it.',
            '{screen}: two cables landed on circuit {circuit}. The {kept} from {keptFrom} stays, since it plugs into the '
                + 'circuit’s first cabinet, and the {lost} from {lostFrom} was removed.',
            '{screen}: two cables landed on circuit {circuit}. The {kept} from {keptFrom} stays, since its cabinet comes '
                + 'first on the circuit, and the {lost} from {lostFrom} was removed.'];
        lrdI18n.add('ja', Object.fromEntries(lines.map(t => [t, `${t.slice(10)}（{screen}）`])));
        const screens = app.project.layers.filter(l => (l.type || 'screen') === 'screen');
        const [a, b] = [screens[0], screens.find(l => !l.group_id || l.group_id !== screens[0].group_id)];
        const was = [a, b].map(l => [l, l.powerCircuitCables, l.powerFlowPattern]);
        app._toast = (t) => said.push(t);
        const counts = [];
        try {
            for (const lang of ['en', 'ja']) lrdI18n.within(lang, () => {
                [a, b].forEach(l => {
                    l.powerFlowPattern = 'tl-h';
                    l.powerCircuitCables = { 1: { ft: 25 }, 2: { ft: 50 }, 3: { ft: 75 } };
                });
                const carry = app._cableCarryBegin([a, b]);
                [a, b].forEach(l => { l.powerFlowPattern = 'tr-v'; });
                app._cableCarryApply(carry);
                counts.push([a, b].map(l => carry.notes.filter(n => n.screen === l.name).length));
                app._replanCleared = [a];
                app._cableCarrySay(carry);
            });
        } finally {
            app._toast = toast; app._replanCleared = []; app._circuitTailCache = null;
            was.forEach(([l, cables, flow]) => { l.powerCircuitCables = cables; l.powerFlowPattern = flow; });
        }
        return { said, counts, names: [a.name, b.name] };
    }""")
    assert out['counts'][0] == out['counts'][1] and all(out['counts'][0]), out
    gone, kept = out['names']
    assert len(out['said']) == 2, out
    for text in out['said']:
        assert kept in text and gone not in text, out
    assert out['said'][1].endswith(f'（{kept}）')


def test_a_tooltip_shows_whole_whatever_its_commas(pg):
    """Most tooltips are "Title, what it does". Nothing cuts one at its
    comma: a translation may have none, or another one."""
    for text in ('Speichern sichert die Show', '保存、ショーを保存します', '保存，保存演出'):
        shown = pg.evaluate("""(text) => {
            const el = document.querySelector('[data-tooltip]:not([data-control-tip])'), was = el.dataset.tooltip;
            el.dataset.tooltip = text;
            el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
            const said = document.getElementById('help-tooltip-body').textContent;
            el.dataset.tooltip = was;
            el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
            return said;
        }""", text)
        assert shown == text


# ── the windows between two parts, in the pretend language ───────────────

LOOK = os.environ.get('LRD_LOOK')       # a folder for pictures, to look at them

# Every line the page writes in the log, as it is sent.
LOGGED_JS = """() => {
    window.__logged = [];
    const real = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, blob) => {
        if (String(url).includes('/api/log')) blob.text().then(t => window.__logged.push(t));
        return real(url, blob);
    };
}"""


@pytest.fixture(scope="module")
def pretend(e2e_server, pw_browser):
    page = _open(pw_browser, e2e_server + '/?lang=qps')
    page.evaluate(LOGGED_JS)
    page.evaluate(BOX_SEED_JS)
    page.locator('.view-tab[data-mode="power"]').click()
    # (a wider face than this machine's: each has its own system font)
    page.add_style_tag(content='body * { letter-spacing: 0.3px !important; }')
    yield page
    assert not page.errors, page.errors
    page.context.close()


def _looks_right(pg, root, name, known=()):
    """Nothing under ROOT is English still, cut off or over another."""
    if LOOK:
        pg.screenshot(path=os.path.join(LOOK, f'{name}.png'))
    left = [t for t in _left(pg, root) if t not in known]
    cut = pg.evaluate(CUT_JS, root)
    assert not left and not cut, json.dumps({'english': left, 'cut': cut}, ensure_ascii=False, indent=1)


def test_the_breakout_box_power_menu(pretend):
    box._setup(pretend)
    names = {b['title'] for kind in box._boxes(pretend).values() for b in kind} | {'SL', 'WALL A', 'WALL B'}
    menu = box._right_click(pretend, pretend.evaluate(box.CABINET_JS, {'name': 'WALL A', 'row': 0, 'col': 0}))
    try:
        slots = [m for m in menu if m['entries']]
        assert len(slots) >= 2 and all('«' in m['label'] for m in menu), menu
        _looks_right(pretend, '#context-menu', 'box-power-menu', names)
        pretend.hover(f'#context-menu [data-action="{slots[0]["action"]}"]')
        pretend.wait_for_timeout(120)
        _looks_right(pretend, '#context-menu', 'box-power-list', names)
        entry = next(e for e in slots[0]['entries'] if not e['disabled'])
        pretend.click(f'#context-menu [data-action="{entry["action"]}"]')
        pretend.wait_for_timeout(150)
        assert len(box._state(pretend)['store']) == 1
    finally:
        box._escape(pretend)


def test_the_80_percent_question_and_its_line_in_the_log(pretend):
    box._setup(pretend)
    pretend.evaluate("""() => { const app = window.app, l = app.project.layers[0];
        window.__logged.length = 0;
        app._askPlug80({ d: app.getDistros()[0], layer: l, wall: [l], from: 3, to: 5, cap: { breakerA: 20 } }, () => {}); }""")
    pretend.wait_for_selector('#plug80-modal', state='visible')
    _looks_right(pretend, '#plug80-modal', 'plug-80')
    pretend.locator('#plug80-modal .app-ask-buttons button').first.click()
    pretend.wait_for_selector('#plug80-modal', state='detached')
    logged = '\n'.join(pretend.evaluate("() => window.__logged"))
    assert '3 circuits become 5' in logged and '«' not in logged


def test_a_refusal_is_translated_on_the_page_and_english_in_the_log(pretend):
    pretend.evaluate("""() => { window.__logged.length = 0;
        window.app._showLockedError([window.app.project.layers[0]], 'repack'); }""")
    toast = pretend.locator('#app-toast-host > *').filter(has_text='WALL A').first
    assert toast.inner_text().startswith('«')
    if LOOK:
        pretend.screenshot(path=os.path.join(LOOK, 'refusal.png'))
    pretend.wait_for_function("() => window.__logged.some(t => t.includes('toast_error'))")
    line, = [t for t in pretend.evaluate("() => window.__logged") if 'toast_error' in t]
    assert json.loads(line)['details']['message'] == \
        'WALL A is locked, and this would repack its circuits. Unlock it to change it.'


def test_the_cable_labels_window(pretend):
    pretend.evaluate(EMPTY_JS)
    pretend.evaluate(SEED_JS)
    pretend.locator('[data-menu="file"]').click()
    pretend.locator('[data-action="cable-labels"]').click()
    pretend.wait_for_selector('#cable-labels-modal', state='visible')
    pretend.wait_for_function(BUSY)
    try:
        # (the sheets drawn in it are the labels: names, lengths, places)
        names = pretend.evaluate("() => [...document.querySelectorAll('#cable-labels-sheets text')].map(t => t.textContent.trim())")
        assert names
        _looks_right(pretend, '#cable-labels-modal', 'cable-labels', set(names))
    finally:
        pretend.locator('#cable-labels-close').click()


@pytest.mark.parametrize('tab', ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'fiber-plan', 'power',
                                 'rigging', '3d', 'idm'])
def test_every_tab_and_its_panels(pretend, tab):
    """The panels beside every tab with a show open, all the way down (the
    window is as tall as they are)."""
    pretend.locator(f'.view-tab[data-mode="{tab}"]').click()
    pretend.set_viewport_size({'width': 1600, 'height': 3000})
    try:
        pretend.wait_for_timeout(400)
        for root in ('#left-sidebar', '#right-sidebar'):
            # (the show's own names, and a gradient's two colors)
            names = [t for t in _left(pretend, root) if re.match(r'WALL[- ][AB]$|SR Beach$|title: #', t)]
            _looks_right(pretend, root, f'tab-{tab}', known=names)
        # nor does a longer button push another out of its panel
        assert pretend.evaluate("""() => [...document.querySelectorAll('#left-sidebar .panel-content button')].filter(b => {
            const r = b.getBoundingClientRect(), p = b.closest('.panel-content').getBoundingClientRect();
            return r.width > 0 && (r.right > p.right - 6 || r.left < p.left);
        }).map(b => b.textContent.trim())""") == []
        assert pretend.locator('.fp-tac-line').first.is_hidden() or \
            pretend.locator('[data-fp-tool="opticalcon-quad"]').text_content() == 'QUAD'
    finally:
        pretend.set_viewport_size({'width': 1600, 'height': 950})
        pretend.locator('.view-tab[data-mode="power"]').click()


def test_the_fiber_plan_says_what_its_small_buttons_do(pretend):
    """The arrow that shows a unit's idle ports, a link's own Duplex switch
    and a signal's kind, on the page and on the binder's fiber drawing."""
    pretend.locator('.view-tab[data-mode="fiber-plan"]').click()
    try:
        pretend.wait_for_selector('#fp-view .fp-more')
        titles = "() => [...document.querySelectorAll('#fp-view .fp-more')].map(b => b.title)"
        shut = pretend.evaluate(titles)
        pretend.locator('#fp-view .fp-more').first.click()
        opened = pretend.evaluate(titles)
        pretend.locator('#fp-view .fp-more').first.click()
        got = pretend.evaluate("""async () => { const a = window.app;
            const { fiberSignalTypeName } = await import('/static/js/fiber-strands.js');
            const signal = { id: 1, type: 'network', name: 'Stage left' };
            const row = () => a._bfdSignalRow(signal, [{ cable: { id: 1, kind: 'tac', strands: 4 }, strands: [] }], 1).unit.name;
            return { kinds: ['led', 'led-bidi', 'network'].map(fiberSignalTypeName), sdi: fiberSignalTypeName('sdi'),
                     paper: lrdI18n.within('qps', row), english: lrdI18n.within('en', row) }; }""")
    finally:
        pretend.locator('.view-tab[data-mode="power"]').click()
    assert shut and opened != shut, (shut, opened)
    assert all(t.startswith('«') for t in shut + opened + got['kinds']), (shut, opened, got)
    assert got['sdi'] == 'SDI' and got['english'] == 'Stage left · Network', got
    assert got['paper'].startswith('Stage left · «'), got


def test_a_draw_does_not_build_the_breakout_lists_again(pretend):
    """The Power draw reads both lists for every circuit: they are built
    once, and their names still follow the language shown."""
    got = pretend.evaluate("""() => { const a = window.app, name = () => a.getPowerBreakoutTypes()[0].name;
        return [a.getPowerBreakoutTypes() === a.getPowerBreakoutTypes(), a.getDistroOutputTypes() === a.getDistroOutputTypes(),
                name() !== 'Multi → TRUE1', lrdI18n.within('en', name)]; }""")
    assert got == [True, True, True, 'Multi → TRUE1']


def test_no_part_of_an_answer_is_left_on_the_show(pretend, e2e_server):
    """The parts that come beside a server's text for another language are
    for showing: the page never writes them on the show."""
    pretend.evaluate("""async () => { const app = window.app;
        app.project.processors.length && await app.refreshProcessors();
        app.project.name = 'Parts'; app.saveState('Rename'); app.saveClientSideProperties();
        await fetch('/api/project', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify(app.project) }); }""")
    held = json.dumps(pretend.request.get(e2e_server + '/api/project').json(), ensure_ascii=False)
    assert '_said"' not in held and '«' not in held


def test_the_log_is_in_english_throughout(pretend):
    """Last: every line this page wrote while these windows were open, a
    pressed button's words too."""
    lines = [json.loads(t) for t in pretend.evaluate("() => window.__logged")]
    marked = [t for t in lines if '«' in json.dumps(t, ensure_ascii=False)]
    assert not marked, marked[:5]
    assert any(t['action'] == 'ui_click' for t in lines)


def test_no_text_of_these_is_read_too_early_or_missing_from_the_list(pretend):
    seen = pretend.evaluate("() => ({ early: [...lrdI18n.seen.early], unlisted: [...lrdI18n.seen.unlisted] })")
    assert seen == {'early': [], 'unlisted': []}

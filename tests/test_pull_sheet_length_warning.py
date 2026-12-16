"""The ports with no cable length, said before the pull sheet is exported.

A data port that feeds a screen and has no home run length typed prints no
row (owner, 2026-12-15), so a forgotten one would go unseen. The Export
window's Pull Sheet section and the Pull Sheet editor say which they are, by
their Export button: one amber line, nothing added to the sheet, no extra
click. The list comes off the walk that skips the rows
(app-pull-list.js _pullScreenList), so the two cannot disagree.
"""

import base64
import io
import json

import pytest

openpyxl = pytest.importorskip('openpyxl', reason='openpyxl not installed')
pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, settled  # noqa: E402
from test_backup_cable_tags import SEED_JS as BACKUP_SEED_JS  # noqa: E402
from test_pull_list import SEED_JS  # noqa: E402
from test_pull_sheet_editor import CAPTURE_JS, RELEASE_JS  # noqa: E402

EXPORT, EDITOR = 'export-pull-sheet-no-length', 'pull-sheet-no-length'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def browser_page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="power"]').click()
    yield pg, errors
    context.close()


@pytest.fixture()
def page(browser_page):
    """The pull list's show, WALL-A and WALL-B (a group) and CENTER, one port
    each: sockets 1 and 2 on SNAKE A, CENTER's 50' typed."""
    pg, errors = browser_page
    pg.evaluate("() => { window.app.closePullSheetEditor(); document.getElementById('export-modal').style.display = 'none'; }")
    ids = pg.evaluate(SEED_JS)
    yield pg, ids
    pg.evaluate("() => { window.app.closePullSheetEditor(); document.getElementById('export-modal').style.display = 'none'; }")
    assert errors == [], errors


SET_JS = """async ([ids, cables, snake]) => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) }).then(r => r.json());
    const url = `/api/processors/${ids.procId}/cards/${ids.cardId}`;
    if (!snake) for (const s of app.getShowSnakes()) await j('DELETE', `/api/snakes/${s.id}`);
    const portCables = {};
    for (const [name, ft] of Object.entries(cables)) portCables[String(ids.sockets[name][0])] = { ft };
    await j('PUT', url, { portCables });
    await app.refreshProcessors();
    await app.refreshPortAssignment();
}"""

LINE_JS = """(id) => {
    const el = document.getElementById(id), box = el.getBoundingClientRect();
    const win = el.closest('.modal-content').getBoundingClientRect();
    return { text: el.textContent, title: el.title, shown: box.height > 0, color: getComputedStyle(el).color,
             fits: box.height === 0 || (box.left >= win.left && box.right <= win.right && el.scrollWidth <= el.clientWidth + 1) };
}"""


def _set(pg, ids, cables, snake=True):
    """Type these lengths, {screen: feet}, on the screens' ports and clear
    the rest; `snake` False takes SNAKE A off ports 1 and 2."""
    pg.evaluate(SET_JS, [ids, cables, snake])


def _line(pg, el, text):
    got = settled(pg, lambda: pg.evaluate(LINE_JS, el), lambda v: v['text'] == text)
    assert got['text'] == text and got['shown'] is bool(text) and got['fits'], got
    return got


def _open_export(pg):
    pg.evaluate("() => { document.querySelector('[data-menu=\"file\"]').click(); }")
    pg.locator('[data-action="export-pull-sheet"]').click()
    assert pg.locator('#export-pull-sheet-section').is_visible()


def _open_editor(pg):
    pg.evaluate("() => window.app.openPullSheetEditor()")
    assert pg.locator('#pull-sheet-modal').is_visible()


def _loose(pg):
    """The sheet's loose data cable rows, (length, qty, label)."""
    return [tuple(r) for r in pg.evaluate("""() => window.app.buildPullSheet().totals
        .filter(r => /^(Cat6|etherCON)$/.test(r.type)).map(r => [r.length, r.qty, r.label])""")]


ONE = '1 data port has no cable length: SR-3. It is left off the pull sheet.'
THREE = '3 data ports have no cable length: SR-1 … SR-3. They are left off the pull sheet.'


def test_one_port_is_said_in_both_windows_and_a_snakes_ports_are_not(page):
    """CENTER's port alone: ports 1 and 2 ride a snake, which is their run."""
    pg, ids = page
    _set(pg, ids, {})
    _open_export(pg)
    got = _line(pg, EXPORT, ONE)
    assert got['title'] == '' and got['color'] == 'rgb(245, 166, 35)', got
    # the editor opened from the window, then back to it
    pg.locator('#export-pull-sheet-edit-rows').click()
    assert _line(pg, EDITOR, ONE)['title'] == ''
    pg.locator('#pull-sheet-close').click()
    _line(pg, EXPORT, ONE)


def test_the_line_follows_the_show_and_goes_once_lengths_are_typed(page):
    """A group's ports and a loose screen's fold as the sheet folds them;
    each length typed while the window is up takes its port off the line,
    and with none missing there is no line and no gap where it was."""
    pg, ids = page
    _set(pg, ids, {'CENTER': 50})
    _open_export(pg)
    _line(pg, EXPORT, '')
    tall = "() => document.getElementById('export-pull-sheet-section').getBoundingClientRect().height"
    bare = pg.evaluate(tall)
    _set(pg, ids, {}, snake=False)
    _line(pg, EXPORT, THREE)
    assert pg.evaluate(tall) > bare
    _set(pg, ids, {'WALL-A': 25}, snake=False)
    _line(pg, EXPORT, '2 data ports have no cable length: SR-2, SR-3. They are left off the pull sheet.')
    _set(pg, ids, {'WALL-A': 25, 'WALL-B': 25, 'CENTER': 25}, snake=False)
    _line(pg, EXPORT, '')
    assert pg.evaluate(tall) == bare
    # another format, and back
    _set(pg, ids, {}, snake=False)
    pg.select_option('#export-format', 'pdf')
    assert not pg.evaluate(LINE_JS, EXPORT)['shown']
    pg.select_option('#export-format', 'pull-sheet')
    _line(pg, EXPORT, THREE)


def test_the_editors_line_follows_the_show_too(page):
    pg, ids = page
    _set(pg, ids, {}, snake=False)
    _open_editor(pg)
    _line(pg, EDITOR, THREE)
    foot = pg.evaluate("""() => { const b = document.getElementById('pull-sheet-export-xlsx').getBoundingClientRect();
        const l = document.getElementById('pull-sheet-no-length').getBoundingClientRect();
        const c = document.getElementById('pull-sheet-close').getBoundingClientRect();
        return [b.right <= l.left, l.right <= c.left, Math.abs((b.top + b.bottom) - (l.top + l.bottom)) < 8]; }""")
    assert foot == [True, True, True], foot
    _set(pg, ids, {'WALL-A': 25, 'WALL-B': 25, 'CENTER': 25}, snake=False)
    _line(pg, EDITOR, '')


def test_a_hidden_screens_port_is_not_said(page):
    pg, ids = page
    _set(pg, ids, {}, snake=False)
    _open_export(pg)
    _line(pg, EXPORT, THREE)
    hide = """([id, on]) => { const app = window.app;
        app.project.layers.find(l => l.id === id).visible = on; app.updateUI(); }"""
    pg.evaluate(hide, [ids['c'], False])
    _line(pg, EXPORT, '2 data ports have no cable length: SR-1, SR-2. They are left off the pull sheet.')
    pg.evaluate(hide, [ids['c'], True])
    _line(pg, EXPORT, THREE)


def test_a_port_whose_row_is_hidden_on_the_sheet_is_not_said(page):
    """A hide kept from when the row was listed: hidden, the sheet would not
    show it. It is that position's alone, and forgetting it brings the port
    back."""
    pg, ids = page
    _set(pg, ids, {}, snake=False)
    pg.evaluate("""(key) => { window.app.project.pullSheetEdits =
        { positions: { [key]: { added: [], rows: [{ key: 'Cat6|', removed: true }] } } }; }""", f"layer:{ids['c']}")
    _open_editor(pg)
    _line(pg, EDITOR, '2 data ports have no cable length: SR-1, SR-2. They are left off the pull sheet.')
    pg.locator('.pull-stale .pull-forget').click()
    _line(pg, EDITOR, THREE)


def test_the_count_is_the_rows_the_sheet_gains_once_typed(page):
    """The ports named are exactly the rows left off: type a length on each
    and the sheet has that many more loose cables, under those names."""
    pg, ids = page
    _set(pg, ids, {}, snake=False)
    assert _loose(pg) == []
    # (in the order the sheet runs its positions)
    names, ports = pg.evaluate("""() => { const app = window.app, sheet = app.buildPullSheet();
        return [app.pullPositionOrder(sheet).map(i => sheet.positions[i].name),
                app.pullPortsNoLength(sheet).map(p => [p.label, p.type])]; }""")
    at = {'SR Beach': [['SR-1', 'Cat6'], ['SR-2', 'Cat6']], 'CENTER': [['SR-3', 'Cat6']]}
    assert ports == [p for n in names for p in at[n]], (names, ports)
    _set(pg, ids, {'WALL-A': 25, 'WALL-B': 25, 'CENTER': 25}, snake=False)
    assert _loose(pg) == [("25'", 3, 'SR-1 … SR-3')]
    assert pg.evaluate("() => window.app.pullLengthWarning()") is None


def test_backup_ports_count_beside_their_primaries(page):
    """A wall backed up on a second card's box: each primary and each backup
    is a cable of its own on the sheet, so each blank one is named; the
    primaries typed, the backups alone; on snakes, none."""
    pg, _ = page
    ids = pg.evaluate(BACKUP_SEED_JS)
    n = len(ids['ports'])
    assert n and all(ids['backs']), ids
    warn = "() => window.app.pullLengthWarning()"
    assert pg.evaluate(warn) is None
    out = pg.evaluate("""async (ids) => {
        const app = window.app;
        const j = (method, url, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body) }).then(r => r.json());
        const type = (box, socks, ft) => j('PUT', `/api/processors/${ids.procId}/cvts/${box}`,
            { portCables: ft ? Object.fromEntries(socks.map(s => [String(s), { ft }])) : {} });
        const fresh = async () => { await app.refreshProcessors(); await app.refreshPortAssignment(); };
        const read = () => {
            const loose = app.buildPullSheet().totals.filter(r => /^(Cat6|etherCON)$/.test(r.type));
            const ports = app.pullPortsNoLength().map(p => p.label);
            return { ports, rows: loose.reduce((s, r) => s + r.qty, 0), warning: app.pullLengthWarning() };
        };
        for (const s of app.getShowSnakes()) await j('DELETE', `/api/snakes/${s.id}`);
        const main = ids.ports.map(p => p[2]), back = ids.backs.map(b => b[1]);
        const wall = app.project.layers[0];
        const labels = ['primary', 'return'].map(t => ids.ports.map(p => app.getPortLabelText(wall, p[0], t)));
        await type(ids.boxB, back, null); await fresh();
        const blank = read();
        await type(ids.boxA, main, 50); await fresh();
        const typed = read();
        await type(ids.boxB, back, 50); await fresh();
        return { labels, blank, typed, all: read() };
    }""", ids)
    primary, back = out['labels']
    assert sorted(out['blank']['ports']) == sorted(primary + back) and out['blank']['rows'] == 0, out
    assert out['blank']['warning']['text'].startswith(f'{2 * n} data ports have no cable length: '), out
    assert out['typed']['ports'] == back and out['typed']['rows'] == n, out
    assert out['all'] == {'ports': [], 'rows': 2 * n, 'warning': None}, out


def test_a_long_list_is_cut_and_the_hover_has_every_port(page):
    """The first ports, then how many more PORTS; the rest in the hover. Two
    unnamed cards share their labels, so each port says its screen."""
    pg, _ = page
    _open_export(pg)
    say = """(ports) => {
        const layers = {};
        const sheet = { positions: [], _noLength: ports.map(([name, label], i) => (
            { label, layer: layers[name] = layers[name] || { name }, pos: 'x', type: 'Cat6', socket: String(i) })) };
        window.app.syncPullLengthWarning(sheet);
        return window.app.pullLengthWarning(sheet);
    }"""
    odd = [['W', f'SR {c}-{n}'] for c in 'ABCDEF' for n in (1, 3, 5, 6, 7)]
    got = pg.evaluate(say, odd)
    line = pg.evaluate(LINE_JS, EXPORT)
    assert line['text'] == got['text'] and line['fits'], (line, got)
    names, more = got['text'].split(': ')[1].split('. They')[0].rsplit(', +', 1)
    assert got['text'].startswith('30 data ports have no cable length: SR A-1, SR A-3, SR A-5 … A-7, SR B-1'), got
    said = sum(3 if '…' in x else 1 for x in names.split(', '))
    assert more == f'{30 - said} more' and len(names) <= 48, got
    assert line['title'] == got['all'] == ', '.join(f'SR {c}-1, SR {c}-3, SR {c}-5 … {c}-7' for c in 'ABCDEF'), line
    # a long run folds short: nothing cut, nothing to hover for
    got = pg.evaluate(say, [['W', f'SR A-{n}'] for n in range(1, 41)])
    assert got['text'] == '40 data ports have no cable length: SR A-1 … A-40. They are left off the pull sheet.', got
    assert pg.evaluate(LINE_JS, EXPORT)['title'] == ''
    got = pg.evaluate(say, [['WALL-A', '1'], ['WALL-A', '2'], ['WALL-B', '1'], ['WALL-B', '2']])
    assert got['text'] == ('4 data ports have no cable length: WALL-A 1-2, WALL-B 1-2. '
                           'They are left off the pull sheet.'), got


LOGS_JS = """() => {
    window.__lwLogs = [];
    if (!window.__lwBeacon) window.__lwBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, blob) => {
        if (String(url).includes('/api/log') && blob && blob.text) blob.text().then(t => window.__lwLogs.push(JSON.parse(t)));
        return window.__lwBeacon(url, blob);
    };
}"""


@pytest.mark.parametrize('where', ['window', 'editor'])
def test_the_export_is_one_click_and_the_sheet_holds_no_such_row(page, where):
    """No dialog and no toast; the workbook has no row for the ports, its
    request says nothing of them, and the log says them once."""
    pg, ids = page
    _set(pg, ids, {}, snake=False)
    pg.evaluate(CAPTURE_JS)
    pg.evaluate(LOGS_JS)
    toasts = """() => { const a = window.app; window.__lwToasts = [];
        a._toast = function (...args) { window.__lwToasts.push(args[0]); }; }"""
    pg.evaluate(toasts)
    try:
        if where == 'window':
            _open_export(pg)
            _line(pg, EXPORT, THREE)
            pg.locator('#export-confirm').click()
        else:
            _open_editor(pg)
            _line(pg, EDITOR, THREE)
            pg.locator('#pull-sheet-export-xlsx').click()
        pg.wait_for_function("() => window.__psCaptured")
        out = pg.evaluate("() => ({ file: window.__psCaptured, bodies: window.__psBodies, toasts: window.__lwToasts })")
        logs = settled(pg, lambda: pg.evaluate(
            "() => window.__lwLogs.filter(l => l.action === 'export_pull_sheet_no_length')"), bool)
    finally:
        pg.evaluate(RELEASE_JS)
        pg.evaluate("() => { delete window.app._toast; if (window.__lwBeacon) navigator.sendBeacon = window.__lwBeacon; }")
    assert len(out['bodies']) == 1 and 'noLength' not in json.dumps(out['bodies'][0]), out['bodies']
    assert out['toasts'] == [], out['toasts']
    ws = openpyxl.load_workbook(io.BytesIO(base64.b64decode(out['file']['b64'])))['Pull Sheet']
    cells = [str(c.value) for row in ws.iter_rows(min_row=7) for c in row if c.value is not None]
    assert 'Data Jump' in cells and 'Cat6' not in cells, cells
    assert not [c for c in cells if 'SR-1' in c or 'SR-3' in c or 'cable length' in c], cells
    assert [(l['details']['ports'], l['details']['names'], l['details']['_lvl'], l['details']['_msg']) for l in logs] == [
        (3, 'SR-1 … SR-3', 'warn', THREE)], logs


def test_nothing_missing_exports_with_no_word_of_it(page):
    """Lengths typed, and power cables still blank: a blank there means
    plugged straight in, so nothing is said or logged."""
    pg, ids = page
    _set(pg, ids, {'CENTER': 50})
    blank = pg.evaluate("() => window.app.buildPullSheet().totals.filter(r => r.side === 'power' && !r.length).map(r => r.type)")
    assert blank == ['Feeder'], blank
    pg.evaluate(CAPTURE_JS)
    pg.evaluate(LOGS_JS)
    try:
        _open_editor(pg)
        pg.wait_for_function("() => document.querySelectorAll('#pull-sheet-board .pull-pos').length > 2")
        _line(pg, EDITOR, '')
        pg.locator('#pull-sheet-export-xlsx').click()
        pg.wait_for_function("() => window.__psCaptured && window.__lwLogs.some(l => l.action === 'export_pull_sheet_start')")
        pg.wait_for_timeout(200)
        logs = pg.evaluate("() => window.__lwLogs.map(l => l.action)")
    finally:
        pg.evaluate(RELEASE_JS)
        pg.evaluate("() => { if (window.__lwBeacon) navigator.sendBeacon = window.__lwBeacon; }")
    assert 'export_pull_sheet_no_length' not in logs, logs

"""Cable labels (File > Cable Labels…: app-cable-labels.js, cable_labels.py,
routes_cable_labels.py): two stickers for every data cable, snake, fiber and
power multi, as a PDF for letter-size sticker sheets and a spreadsheet.

What this file pins:

* THE SHEETS: every label of each sheet at its place in points, checked in
  the PDF itself; a start partway down; no label past its own edges.
* TWO A CABLE, both the same.
* THE TYPE: a long name shrinks, a long list wraps between its names and is
  cut with "+N more" only at the smallest type; accents, Greek and Cyrillic
  print; a letter no font here has is a "?" and its cable is named.
* THE LABELS ARE THE PULL LIST'S CABLES, one for one: as many of each type
  and length as the pull sheet counts, on built shows and on every private
  show fixture present, and none of its cables without a label.
* WHAT THEY SAY: names after a rename, snakes, fiber with both ends (over
  barrels, an MTP, a Cat snake), backups, no length, hidden screens, names
  typed on the pull sheet, feet or meters.
* THE WINDOW: counts, kinds, leaving a cable out and putting it back, used
  spots, the choices kept with the show as one undo step, nothing to label.

Run: python scripts/run_tests.py --files tests/test_cable_labels.py
"""
import base64
import collections
import csv
import glob
import io
import json
import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

import cable_labels  # noqa: E402
import log_diff  # noqa: E402
from conftest import PRIVATE_FIXTURES, open_app, replaces_show  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the server: the sheets ───────────────────────────────────────────────

def _label(name, *lines, **more):
    return dict({'key': name, 'name': name, 'lines': list(lines)}, **more)


def _post(client, labels, fmt='pdf', **more):
    return client.post('/api/export/cable-labels', json=dict(
        {'labels': labels, 'sheet': '5160', 'start': 1, 'format': fmt, 'project_name': 'Test Show'}, **more))


def _pdf_texts(data):
    """Each page's texts as [(text, x, y down from the top, size)], where the
    PDF itself sets them."""
    pypdf = pytest.importorskip('pypdf')
    pages = []
    for page in pypdf.PdfReader(io.BytesIO(data)).pages:
        assert [float(v) for v in page.mediabox] == [0, 0, 612, 792]
        got = []

        def visit(text, _cm, tm, _font, size, got=got):
            if text.strip():
                got.append((text.strip(), round(tm[4], 2), round(792 - tm[5], 2), size))
        page.extract_text(visitor_text=visit)
        pages.append(got)
    return pages


# Each sheet in points: the label, its columns' left edges, its rows' tops.
PLACES = {
    '5160': ((189, 72), (13.5, 211.5, 409.5), [36 + 72 * r for r in range(10)]),
    '5163': ((288, 144), (11.25, 312.75), [36 + 144 * r for r in range(5)]),
    '5164': ((288, 240), (11.25, 312.75), [36 + 240 * r for r in range(3)]),
}


@pytest.mark.parametrize('sheet', PLACES)
def test_every_label_is_at_its_place_on_the_sheet(client, sheet):
    from reportlab.pdfbase.pdfmetrics import stringWidth
    (w, h), lefts, tops = PLACES[sheet]
    slots = [(x, y) for y in tops for x in lefts]
    names = [f'SR-{i + 1}' for i in range(len(slots) // 2 + 1)]
    r = _post(client, [_label(n) for n in names], sheet=sheet)
    assert r.status_code == 200 and r.mimetype == 'application/pdf'
    pages = _pdf_texts(r.data)
    assert [len(p) for p in pages] == [len(slots), 2]
    size = cable_labels.sheet_by_id(sheet)['name_size']
    for i, (text, x, y, got) in enumerate(pages[0]):
        left, top = slots[i]
        assert text == names[i // 2] and got == size
        # in the middle of its label, across and down
        assert x + stringWidth(text, 'Helvetica-Bold', size) / 2 == pytest.approx(left + w / 2, abs=0.05)
        assert top + h / 2 < y < top + h / 2 + size / 2
    # and the preview is told the same places
    laid = client.post('/api/cable-labels/layout', json={
        'labels': [_label(n) for n in names], 'sheet': sheet, 'start': 1}).get_json()
    assert [tuple(s) for s in laid['sheet']['slots']] == [
        (pytest.approx(x, abs=0.01), pytest.approx(y, abs=0.01), w, pytest.approx(h, abs=0.01)) for x, y in slots]
    for page, drawn in zip(laid['pages'], pages):
        assert [(t['text'], pytest.approx(t['x'], abs=0.02), pytest.approx(t['y'], abs=0.02), t['size'])
                for cell in page for t in cell['texts']] == drawn


def test_the_sheets_offered_start_with_the_address_label(client):
    sheets = client.get('/api/cable-labels/sheets').get_json()
    assert [(s['id'], s['per_page']) for s in sheets] == [('5160', 30), ('5163', 10), ('5164', 6)]
    assert [s['name'] for s in sheets] == [
        '1" x 2-5/8" (Avery 5160, 8160)', '2" x 4" (Avery 5163, 8163)', '3-1/3" x 4" (Avery 5164, 8164)']
    # every sheet stands in the middle of the page and inside it
    for s in cable_labels.SHEETS:
        right = s['left'] + (s['across'] - 1) * s['pitch_x'] + s['width']
        bottom = s['top'] + (s['down'] - 1) * s['pitch_y'] + s['height']
        assert right + s['left'] == pytest.approx(8.5) and bottom + s['top'] == pytest.approx(11)


def test_a_used_sheet_starts_partway(client):
    labels = [_label(f'SR-{i}') for i in range(1, 4)]
    r = _post(client, labels, start=29)
    pages = _pdf_texts(r.data)
    assert [[t[0] for t in p] for p in pages] == [['SR-1', 'SR-1'], ['SR-2', 'SR-2', 'SR-3', 'SR-3']]
    # labels 29 and 30: the last row, its second and third columns
    assert all(684 < t[2] < 756 for t in pages[0])
    assert 211.5 < pages[0][0][1] < 400.5 and 409.5 < pages[0][1][1] < 598.5
    # a start past the sheet, or not a number, is held to the sheet
    laid = client.post('/api/cable-labels/layout', json={'labels': labels, 'sheet': '5164', 'start': 99}).get_json()
    assert laid['start'] == 6 and [len(p) for p in laid['pages']] == [1, 5]
    laid = client.post('/api/cable-labels/layout', json={'labels': labels, 'sheet': '5164', 'start': 'x'}).get_json()
    assert laid['start'] == 1


def _cells(labels, sheet='5160'):
    laid = cable_labels.lay_out(labels, sheet)
    return laid, [c for page in laid['pages'] for c in page]


def test_text_stays_on_its_label_and_both_labels_are_the_same():
    screens = [f'Upstage center header {i}' for i in range(1, 60)]
    labels = [
        _label('SR-1', 'USC', "100'"),
        _label('SNAKE A', {'items': screens[:3]}, "150'"),
        _label('BACK OF HOUSE SNAKE 12', {'items': screens}, "150'"),
        _label('W' * 60, 'Y' * 90, "50'"),
        _label('A rather long cable name that somebody typed', {'items': ['XD A (X1, X2, X3, X4)'] * 2}, "1'"),
        _label('TAC A', {'items': [f'SX40 {i} (Trunk A, Trunk B)' for i in range(9)]},
               {'items': [f'XD {c} (X1)' for c in 'ABCDEFGHIJKLMNOPQR'], 'lead': 'to'}, "Backup · 1000'"),
        _label('PD 1'), _label(''),
    ]
    for sheet in ('5160', '5163', '5164'):
        laid, cells = _cells(labels, sheet)
        assert laid['missing'] == []
        assert [c['cable'] for c in cells] == [i for i in range(len(labels)) for _ in range(2)]
        spec = cable_labels.sheet_by_id(sheet)
        for one, two in zip(cells[::2], cells[1::2]):
            say = lambda c: [(t['text'], t['size'], t['bold'], round(t['x'] - c['x'], 1), round(t['y'] - c['y'], 1))
                             for t in c['texts']]
            assert say(one) == say(two)
            for t in one['texts']:
                assert t['x'] >= one['x'] + spec['pad_x'] - 0.1, (sheet, t)
                assert t['x'] + t['width'] <= one['x'] + one['width'] - spec['pad_x'] + 0.1, (sheet, t)
                assert t['y'] - t['size'] * 0.75 >= one['y'] and t['y'] + t['size'] * 0.22 <= one['y'] + one['height'], (sheet, t)
                assert t['size'] >= 8
            rows = [t['y'] for t in one['texts']]
            assert rows == sorted(rows) and len(set(rows)) == len(rows)


def test_the_name_is_the_largest_and_a_long_list_is_cut_last():
    laid, cells = _cells([_label('SR-1', 'USC', "100'")])
    texts = cells[0]['texts']
    assert [(t['text'], t['bold']) for t in texts] == [('SR-1', True), ('USC', False), ("100'", False)]
    assert texts[0]['size'] >= 2 * texts[1]['size'] and texts[1]['size'] == texts[2]['size'] == 11
    # nine screens fit whole, no name broken over two lines
    nine = [f'Screen {i}' for i in range(1, 10)]
    texts = _cells([_label('SNAKE', {'items': nine}, "150'")])[1][0]['texts']
    body = [t['text'] for t in texts[1:-1]]
    assert ' '.join(body) == ', '.join(nine)
    assert all(re.fullmatch(r'(Screen \d,? ?)+', b) for b in body), body
    assert texts[-1]['text'] == "150'" and texts[-1]['size'] >= 8
    # a long one is set a little smaller before it breaks inside itself
    where = 'Barrel at HL Truss (VW-HL TRUSS)'
    texts = _cells([_label('HL TRUSS-C', {'items': [where]}, "150'")], '5163')[1][0]['texts']
    assert [t['text'] for t in texts] == ['HL TRUSS-C', where, "150'"] and 14 <= texts[1]['size'] < 20
    # sixty do not, even at the smallest type: the first ones, and how many more
    many = [f'Upstage center header {i}' for i in range(1, 61)]
    texts = _cells([_label('SNAKE', {'items': many}, "150'")])[1][0]['texts']
    said = ' '.join(t['text'] for t in texts[1:-1])
    shown = said.split(', +')[0].split(', ')
    assert shown == many[:len(shown)] and len(shown) >= 3
    assert said.endswith(f', +{60 - len(shown)} more') and texts[-1]['text'] == "150'"
    # a run counts for every one in it
    runs = {'items': [f'{t} 1 … 9' for t in many], 'counts': [9] * 60}
    said = ' '.join(t['text'] for t in _cells([_label('SNAKE', runs, "150'")])[1][0]['texts'][1:-1])
    assert said.endswith(f", +{9 * (60 - said.count(' … '))} more")
    # a larger label holds more of them
    more = ' '.join(t['text'] for t in _cells([_label('SNAKE', {'items': many}, "150'")], '5164')[1][0]['texts'][1:-1])
    assert more.startswith(', '.join(many[:30])) and more.endswith(' more')


def test_a_long_run_without_spaces_breaks_between_its_characters(monkeypatch):
    """Japanese and Chinese are written without spaces: a run wider than its
    label goes on to the next line, between two characters. (No font for them
    is needed here: each is measured as wide as the type is tall.)"""
    monkeypatch.setattr(cable_labels, 'text_width', lambda text, size, bold: sum(
        size if ord(c) > 0x2e80 else size * 0.55 for c in text))
    run = '\u821e\u53f0\u4e2d\u592e\u5de6\u53f3\u5317\u5357'      # eight characters
    # 40 characters at 10 points in 175: broken at full size, none lost
    lines = cable_labels._wrap(run * 5, 10, False, 175)
    assert [len(t) for t in lines] == [17, 17, 6] and ''.join(lines) == run * 5
    # a word of letters among them stays whole, and no line starts with a stop
    lines = cable_labels._wrap(run * 2 + 'SR-1' + run, 10, False, 175)
    assert lines == [run * 2, 'SR-1' + run]
    lines = cable_labels._wrap(run * 2 + run[0] + '\u3002' + run, 10, False, 175)
    assert lines == [run * 2, run[0] + '\u3002' + run]
    # letters alone still go smaller first, and break only when they must
    assert cable_labels._wrap('W' * 60, 10, False, 175) is None
    lines = cable_labels._wrap('W' * 60, 10, False, 175, split=True)
    assert ''.join(lines) == 'W' * 60 and len(lines) == 2
    # an accent of its own never starts a line
    lines = cable_labels._wrap('x\u0323' * 40, 10, False, 175, split=True)
    assert len(lines) > 1 and not any(t.startswith('\u0323') for t in lines)
    # on the labels: a name over two lines, a screen list over several, whole
    for sheet in ('5160', '5163', '5164'):
        spec = cable_labels.sheet_by_id(sheet)
        cable_labels._fitted.cache_clear()
        fitted = cable_labels.fit_label(_label(run * 2, {'items': [run * 3, run * 2]}, "100'"), spec)
        assert ''.join(t for t, _s, bold in fitted if bold) == run * 2
        assert ''.join(t for t, _s, bold in fitted if not bold).replace(' ', '') == f"{run * 3},{run * 2}100'"
        room = spec['width'] * 72 - 2 * spec['pad_x']
        assert all(cable_labels.text_width(t, s, b) <= room for t, s, b in fitted)
        assert cable_labels._tall(fitted) <= spec['height'] * 72 - 2 * spec['pad_y']
        assert fitted[0][1] > cable_labels.MIN_NAME
    cable_labels._fitted.cache_clear()


def test_accents_and_other_alphabets_print(client):
    labels = [_label('Écran Öst', 'Año', "100'")]
    data = _post(client, labels).data
    assert {t[0] for t in _pdf_texts(data)[0]} == {'Écran Öst', 'Año', "100'"}
    assert cable_labels.lay_out(labels, '5160')['missing'] == []
    # past what Helvetica has, a font of this computer that has every letter
    if cable_labels._system_fonts():
        labels = [_label('Łódź', 'Сцена', 'Ελλάδα')]
        assert cable_labels.lay_out(labels, '5160')['missing'] == []
        assert {t[0] for t in _pdf_texts(_post(client, labels).data)[0]} == {'Łódź', 'Сцена', 'Ελλάδα'}
    # a letter no font here has is a question mark, and its cable is named
    laid = cable_labels.lay_out([_label('SR-1'), _label('\ue000\ue001 5', "100'")], '5160')
    assert laid['missing'] == ['\ue000\ue001 5']
    assert [c['texts'][0]['text'] for c in laid['pages'][0]][2:] == ['?? 5', '?? 5']


def test_the_spreadsheet_has_a_row_for_each_label(client):
    labels = [_label('SR-1', screen='USC, "Header"', length="100'", type='Cat6A', end1='XD A (1)', end2='USC',
                     kind='Data cable', note=''),
              _label('Año', screen='舞台\nleft', length='', type='Multi', end1='=1+1', end2='', kind='Power multi',
                     note='Backup')]
    r = _post(client, labels, 'csv')
    assert r.status_code == 200 and r.mimetype == 'text/csv'
    assert r.data.startswith(b'\xef\xbb\xbf') and b'\r\n' in r.data
    rows = list(csv.reader(io.StringIO(r.data.decode('utf-8-sig'))))
    assert rows[0] == ['Name', 'Screen', 'Length', 'Type', 'End 1', 'End 2', 'Kind', 'Note']
    assert rows[1] == rows[2] == ['SR-1', 'USC, "Header"', "100'", 'Cat6A', 'XD A (1)', 'USC', 'Data cable', '']
    assert rows[3] == rows[4] and rows[3][:2] == ['Año', '舞台 left'] and rows[3][7] == 'Backup'
    assert len(rows) == 5


def test_the_routes_refuse_what_is_not_labels_and_log_the_counts(client, monkeypatch):
    import routes_cable_labels
    lines = []
    monkeypatch.setattr(routes_cable_labels, 'log_event', lambda action, details=None: lines.append((action, details)))
    for body in ({}, {'labels': 'x'}, {'labels': ['x']}, {'labels': []}):
        r = client.post('/api/export/cable-labels', json=dict(body, format='pdf'))
        assert r.status_code == 400 and r.get_json()['error'], body
    assert client.post('/api/cable-labels/layout', json={'labels': 5}).status_code == 400
    assert lines == []
    r = _post(client, [_label('SECRET NAME', 'SECRET SCREEN')])
    assert 'Test Show-cable-labels.pdf' in r.headers['Content-Disposition']
    r2 = _post(client, [_label('SECRET NAME')], 'csv')
    assert 'Test Show-cable-labels.csv' in r2.headers['Content-Disposition']
    assert [a for a, _d in lines] == ['export_cable_labels'] * 2
    assert 'SECRET' not in json.dumps(lines)
    said = [log_diff.message(a, d) for a, d in lines]
    assert said == [f'Cable labels written: 1 cable, 2 labels, 1 sheet, {len(r.data):,} bytes',
                    f'Cable labels written: 1 cable, 2 labels, as a spreadsheet, {len(r2.data):,} bytes']


# ── the browser: the show's own cables ───────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_binder_fiber_pull import LAYOUT_JS, MOCK, _tac  # noqa: E402
from test_cat_snake import SEED_JS as CAT_SEED_JS  # noqa: E402
from test_binder_cat_snake_page import SNAKE_JS  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402
from test_pull_list import SEED_JS  # noqa: E402

READ_JS = """() => {
    const app = window.app;
    app._circuitTailCache = null;
    const list = app.buildPullSheet();
    return {
        labels: app.cableLabelRecords(),
        rows: list.positions.flatMap(p => p.rows.map(r => ({type: r.type, length: r.length, qty: r.qty, side: r.side}))),
        noLength: new Set((app.buildPullList()._noLength || []).map(p => p.socket)).size,
        edited: Object.keys((app.project.pullSheetEdits || {}).positions || {}).length > 0,
    };
}"""

# An empty show, nothing of the last test's left on it or over it.
EMPTY_JS = replaces_show("""async () => {
    const app = window.app;
    app.closeCableLabels();
    const p = await fetch('/api/project').then(r => r.json());
    p.name = 'Test Show';
    p.layers = []; p.groups = []; p.processors = []; p.distros = []; p.snakes = []; p.fiberCables = [];
    for (const k of ['port_assignments', 'pullSheet', 'pullSheetEdits', 'cableLabels', 'fiberPlan', 'fiberSignals']) delete p[k];
    await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(p)});
    app.project = await fetch('/api/project').then(r => r.json());
    await app.refreshProcessors(); await app.refreshPortAssignment();
    app._circuitTailCache = null;
}""")

OPEN_SHOW_JS = replaces_show("""async (project) => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    await j('PUT', '/api/project', project);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('cable_labels');
    if (app.olderShowKeepsShares(app.project)) app.keepOlderShowShares();
    app.selectLayer(app.project.layers.find(l => (l.type || 'screen') === 'screen') || null);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.resetHistory('Open');
    app._circuitTailCache = null;
}""")


@pytest.fixture(scope="module")
def pg(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    page = context.new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    open_app(page, e2e_server)
    yield page
    assert page.errors == []
    context.close()


@pytest.fixture
def show(pg):
    """Two walls and CENTER (test_pull_list.py SEED_JS): SR-3 on a 50' cable,
    SNAKE A 100' to both walls, multis SR1 125' and SR2 100'."""
    pg.evaluate(EMPTY_JS)
    ids = pg.evaluate(SEED_JS)
    return ids


def _read(pg):
    return pg.evaluate(READ_JS)


def _by_name(pg):
    return {r['name']: r for r in _read(pg)['labels']}


def _say(record):
    """A label's lines as they read."""
    return [ln if isinstance(ln, str) else ((ln['lead'] + ' ') if ln.get('lead') else '') + ', '.join(ln['items'])
            for ln in record['lines']]


# The pull sheet's types that are a cable of the kinds that get labels: home
# runs, snakes, extensions, and fiber. (A fiber's patch cables, breakouts and
# fan-outs have no name, and a circuit's cable gets no label.)
A_CABLE = re.compile(r'^(Multi|.*Snake\b.*|(Cat|ether|SDI|HDMI|LC ).* Extension|Cat\d\w*|etherCON|TAC \d.*|MTP \d.*|opticalCON.*)$')
NOT_ONE = re.compile(r'Barrel|Breakout|Patch|Fan-out|Jump')


def _matches_the_pull_sheet(got):
    """The labels are the pull sheet's cables, one for one, by type and
    length; a port with no length typed has labels and no row."""
    sheet, labels = collections.Counter(), collections.Counter()
    for r in got['rows']:
        sheet[(r['type'], r['length'])] += r['qty']
    keys = [r['key'] for r in got['labels']]
    assert len(set(keys)) == len(keys)
    unrowed = 0
    for r in got['labels']:
        if r['group'] == 'data' and not r['length'] and (r['type'], '') not in sheet:
            unrowed += 1
            continue
        labels[(r['type'], r['length'])] += 1
    assert unrowed == got['noLength']
    assert {k: sheet.get(k) for k in labels} == dict(labels)
    left = [k for k in sheet if k not in labels and A_CABLE.match(k[0]) and not NOT_ONE.search(k[0])]
    assert left == [], 'cables on the pull sheet with no label'


def test_the_labels_of_a_show_are_its_pull_sheets_cables(pg, show):
    got = _read(pg)
    _matches_the_pull_sheet(got)
    assert [(r['group'], r['name'], _say(r)) for r in got['labels']] == [
        ('data', 'SR-3', ['CENTER', "50'"]),
        ('snake', 'SNAKE A', ['WALL-A, WALL-B', "100'"]),
        ('multi', 'SR1', []), ('multi', 'SR2', [])]
    [data, snake, one, two] = got['labels']
    assert (data['type'], data['end1'], data['end2'], data['kind']) == ('Cat6', 'H9 SR (3)', 'CENTER', 'Data cable')
    assert (snake['type'], snake['end1'], snake['screen'], snake['kind']) == ('Cat6 Snake', 'H9 SR', 'WALL-A, WALL-B', 'Snake')
    assert (one['length'], two['length'], one['screen'], one['kind']) == ("125'", "100'", 'WALL-A', 'Power multi')


def test_names_lengths_and_hidden_screens_follow_the_show(pg, show):
    got = pg.evaluate("""(ids) => {
        const app = window.app;
        const l = (id) => app.project.layers.find(x => x.id === id);
        l(ids.c).name = 'MID';
        app.project.snakes[0].name = 'STAGE SNAKE';
        app.setSocaLength(l(ids.a), 1, '');
        app._circuitTailCache = null;
        const renamed = app.cableLabelRecords();
        l(ids.b).visible = false;
        app._circuitTailCache = null;
        const hidden = app.cableLabelRecords();
        l(ids.c).visible = false;
        app._circuitTailCache = null;
        const both = app.cableLabelRecords();
        l(ids.b).visible = l(ids.c).visible = true;
        l(ids.c).name = 'CENTER';
        app._circuitTailCache = null;
        return {renamed, hidden, both};
    }""", show)
    by = {r['name']: r for r in got['renamed']}
    assert _say(by['SR-3']) == ['MID', "50'"] and _say(by['STAGE SNAKE']) == ['WALL-A, WALL-B', "100'"]
    assert by['SR1']['length'] == '' and by['SR1']['key'] == next(r['key'] for r in got['hidden'] if r['name'] == 'SR1')
    # WALL-B hidden: its multi goes, and the snake no longer names it
    assert [r['name'] for r in got['hidden']] == ['SR-3', 'STAGE SNAKE', 'SR1']
    assert _say(got['hidden'][1]) == ['WALL-A', "100'"]
    # CENTER hidden too: the one cable only it uses goes
    assert [r['name'] for r in got['both']] == ['STAGE SNAKE', 'SR1']


def test_a_port_with_no_length_typed_still_gets_its_labels(pg, show):
    pg.evaluate("""async (ids) => {
        await fetch(`/api/processors/${ids.procId}/cards/${ids.cardId}`, {method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({portCables: {[String(ids.sockets['CENTER'][0])]: null}})});
        await window.app.refreshProcessors(); await window.app.refreshPortAssignment();
    }""", show)
    got = _read(pg)
    _matches_the_pull_sheet(got)
    data = next(r for r in got['labels'] if r['group'] == 'data')
    assert data['name'] == 'SR-3' and _say(data) == ['CENTER'] and data['length'] == ''
    assert got['noLength'] == 1


def test_the_length_reads_in_the_shows_unit(pg, show):
    try:
        pg.evaluate("() => window.app.setCableUnit('m', false)")
        pg.wait_for_function("() => { const r = window.app.cableLabelRecords().find(x => x.name === 'SR-3');"
                             " return r && / m$/.test(r.length); }", timeout=10000)
        got = _read(pg)
        _matches_the_pull_sheet(got)
        assert all(r['length'].endswith(' m') for r in got['labels']), got['labels']
    finally:
        pg.evaluate("() => window.app.setCableUnit('ft', false)")
        pg.wait_for_timeout(500)


def test_a_name_typed_on_the_pull_sheet_is_the_labels_and_a_hidden_row_has_none(pg, show):
    got = pg.evaluate("""() => {
        const app = window.app;
        const list = app.buildPullList();
        const at = (type, length) => {
            const c = app.pullCables(list).find(x => x.type === type && x.length === length);
            return {pos: c.posKey, key: c.rowKeys[0]};
        };
        const out = {};
        const read = (rows) => {
            const positions = {};
            for (const [w, e] of rows) (positions[w.pos] = positions[w.pos] || {rows: []}).rows.push({key: w.key, ...e});
            app.project.pullSheetEdits = {positions};
            app._circuitTailCache = null;
            return app.cableLabelRecords().map(r => r.name);
        };
        out.typed = read([[at('Multi', "125'"), {label: 'UPSTAGE 1'}], [at('Cat6', "50'"), {label: 'DJ FEED'}],
                          [at('Cat6 Snake', "100'"), {label: 'ports'}]]);
        out.hidden = read([[at('Multi', "125'"), {removed: true}], [at('Cat6 Snake', "100'"), {removed: true}]]);
        delete app.project.pullSheetEdits;
        return out;
    }""")
    # a snake's row is labeled by its ports there, so its own name stands
    assert got['typed'] == ['DJ FEED', 'SNAKE A', 'SR2', 'UPSTAGE 1']
    assert got['hidden'] == ['SR-3', 'SR2']


def test_fiber_labels_say_both_ends_over_barrels(pg):
    pg.evaluate(LAYOUT_JS, MOCK)
    assert pg.evaluate(FEED_JS) == 3
    got = _read(pg)
    _matches_the_pull_sheet(got)
    fiber = {r['name']: r for r in got['labels'] if r['group'] == 'fiber'}
    assert _say(fiber['TAC A']) == ['USR (Trunk A, Trunk B)', 'to XD A, XD B', "1000'"]
    assert _say(fiber['HL TRUSS-C']) == ['Barrel at HL Truss (VW-HL TRUSS)', 'to XD A, XD B', "150'"]
    # a camera's line and a network line ride along, by the gear they plug into
    assert _say(fiber['VW-HL TRUSS']) == [
        'HL CHAT, HL DELAY, Router, Switch', 'to Barrel at HL Truss, Camera 1', "300'"]
    assert _say(fiber['HL TRUSS-H'])[1] == 'to Switch H, XD A'
    # the spreadsheet has every port
    assert fiber['VW-HL TRUSS']['end1'] == 'HL CHAT (Trunk A, Trunk B), HL DELAY (Trunk A), Router (OUT 3), Switch'
    assert fiber['VW-HL TRUSS']['end2'] == 'Barrel at HL Truss (HL TRUSS-C, HL TRUSS-H), Camera 1 (IN)'
    assert fiber['TAC A']['type'] == 'TAC 24 · LC duplex' and fiber['TAC A']['end1'] == 'USR (Trunk A, Trunk B)'
    assert fiber['TAC A']['end2'] == 'XD A (X1), XD B (X1)'


FOLD_JS = "(names) => window.app._cableLabelFold(names).map(p => [p.text, p.count])"


@pytest.mark.parametrize('names, said', [
    (['SR IMAG 1', 'SR IMAG 2', 'SR IMAG 3'], [['SR IMAG 1 … 3', 3]]),
    ([f'XD {c}' for c in 'ABCDEFGHIJ'], [['XD A … J', 10]]),
    (['VX A-1', 'VX A-2', 'VX A-3'], [['VX A-1 … A-3', 3]]),
    (['Card 9', 'Card 10', 'Card 11'], [['Card 9 … 11', 3]]),
    (['01', '02', '03'], [['01 … 03', 3]]),
    # one that runs beside one that does not
    (['XD A', 'XD B', 'XD C', 'XD F', 'Switch'], [['XD A … C', 3], ['XD F', 1], ['Switch', 1]]),
    (['CVT B1', 'CVT B2', 'CVT B3', 'CVT P1', 'CVT P2', 'CVT P3'], [['CVT B1 … 3', 3], ['CVT P1 … 3', 3]]),
])
def test_names_that_run_are_folded(pg, names, said):
    assert pg.evaluate(FOLD_JS, names) == said


@pytest.mark.parametrize('names', [
    ['XD A', 'XD B'], ['C', 'E', 'H'], ['Rack 1', 'Rack 2', 'Rack 4'],
    # names that only look alike
    ['XD A', 'VX B', 'XD C'], ['Rack 1', 'Rack2', 'Rack 3'], ['Rack 1', 'rack 2', 'Rack 3'],
    ['Rack 9', 'Rack 010', 'Rack 11'], ['Rack a', 'Rack b', 'Rack c'],
    # a pair of units in one box, sizes, and words that end in a letter
    ['CVT A-B', 'CVT C-D', 'CVT E-F'], ['19x11', '19x12', '19x13'], ['USA', 'USB', 'USC'],
])
def test_names_that_do_not_run_stay_as_they_are(pg, names):
    assert pg.evaluate(FOLD_JS, names) == [[n, 1] for n in names]


def test_an_end_in_one_device_keeps_its_ports_and_no_two_devices_are_one(pg):
    say = lambda *units: pg.evaluate(  # noqa: E731
        "(units) => window.app._cableLabelEnd(units.map(([name, ports]) => ({name, ports})))", list(units))
    assert say(['XD A', ['X1']]) == {'items': ['XD A (X1)'], 'counts': [1]}
    assert say(['Switch', []])['items'] == ['Switch']
    assert say(['USR', ['OPT 1', 'OPT 2']])['items'] == ['USR (OPT 1-2)']
    assert say(['USR', ['Trunk A', 'Trunk B', 'Trunk C', 'Trunk D']])['items'] == ['USR (Trunk A … D)']
    assert say(['USR', ['Card 1 · OPT 1', 'Card 1 · OPT 2', 'Card 1 · OPT 3', 'Card 2 · OPT 1']])['items'] \
        == ['USR (Card 1 · OPT 1 … 3, Card 2 · OPT 1)']
    # past four: the first three and how many more
    assert say(['USR', ['A', 'C', 'E', 'G', 'I', 'K']])['items'] == ['USR (A, C, E, +3 more)']
    assert say(['XD A', ['X1']], ['XD B', ['X1', 'X2']]) == {'items': ['XD A', 'XD B'], 'counts': [1, 1]}
    # boxes nothing tells apart are counted, and never part of a run
    assert say(['XD 1', []], ['XD 2', []], ['XD 2', []], ['XD 3', []]) \
        == {'items': ['XD 1', '2 x XD 2', 'XD 3'], 'counts': [1, 2, 1]}


def test_two_boxes_of_one_name_go_by_their_processors(pg):
    """Each processor names its boxes from XD A, so one cable can end in two
    XD As."""
    pg.evaluate(LAYOUT_JS, {
        'beaches': ['Video World', 'Screen C'],
        'procs': [{'name': name, 'beach': 0, 'boxes': {'0': {'beach': 1}, '1': {'beach': 1}}}
                  for name in ('HL CHAT', 'HL DELAY')],
        'cables': [{'kind': 'mtp', 'strands': 24, 'ft': 500, 'name': 'TRUNK'}],
        'links': [[p, b, 'p1', 0] for p in (0, 1) for b in (0, 1)]})
    pg.evaluate(FEED_JS)
    [trunk] = [r for r in _read(pg)['labels'] if r['name'] == 'TRUNK']
    assert _say(trunk) == ['HL CHAT, HL DELAY',
                           'to XD A of HL CHAT, XD A of HL DELAY, XD B of HL CHAT, XD B of HL DELAY', "500'"]
    assert trunk['end2'] == ('XD A of HL CHAT (X1), XD A of HL DELAY (X1), '
                             'XD B of HL CHAT (X1), XD B of HL DELAY (X1)')


def test_an_mtp_and_a_fiber_nothing_uses_yet(pg):
    pg.evaluate(LAYOUT_JS, {
        'beaches': ['Video World', 'Screen C'],
        'procs': [{'name': 'HL CHAT', 'beach': 0, 'boxes': {'0': {'beach': 1}, '1': {'beach': 1}}}],
        'cables': [{'kind': 'mtp', 'strands': 12, 'ft': 500, 'name': 'TRUNK'},
                   _tac(4, 'SPARE', None, _from=0, _to=1)],
        'links': [[0, 0, 'p1', 0], [0, 1, 'p1', 0]]})
    assert pg.evaluate(FEED_JS) == 1
    got = _read(pg)
    _matches_the_pull_sheet(got)
    fiber = {r['name']: _say(r) for r in got['labels'] if r['group'] == 'fiber'}
    assert fiber['TRUNK'] == ['HL CHAT (Trunk A, Trunk B)', 'to XD A, XD B', "500'"]
    assert fiber['SPARE'] == ['Video World', 'to Screen C']
    # the MTP's breakouts and patch cables are not labeled
    assert {r['type'] for r in got['labels'] if r['group'] == 'fiber'} == {'MTP 12 Type A', 'TAC 4 · LC duplex'}


def test_a_cat_snake_to_the_boxes_is_a_snake(pg):
    pg.evaluate(EMPTY_JS)
    ids = pg.evaluate(CAT_SEED_JS)
    pg.evaluate(SNAKE_JS, ids)
    pg.evaluate(FEED_JS)
    got = _read(pg)
    _matches_the_pull_sheet(got)
    [snake] = [r for r in got['labels'] if r['group'] == 'snake']
    assert snake['type'].startswith('Cat6A') and snake['length'] == "150'"
    assert snake['name'] == 'Cat6A snake A' and _say(snake) == ['FEED WALL SR', "150'"]
    # what it plugs into is in the spreadsheet
    assert snake['end1'] == 'WALL SR (Trunk A, Trunk B, Trunk C, Trunk D), WALL SR BU (Trunk A)'
    assert snake['end2'] == 'XD A (X1-2), XD B (X1), XD C (X1), XD D (X1)'
    # a Cat cable of its own to a box is a data cable, under its own name
    pg.evaluate("""async (ids) => { const app = window.app;
        await app.setFiberLink(app.fiberBoxById(ids.xds[1]), 'b1', {copper: 'Cat6A', ft: 50});
        await app.refreshProcessors(); }""", ids)
    got = _read(pg)
    _matches_the_pull_sheet(got)
    [cat] = [r for r in got['labels'] if r['key'].startswith('cu:')]
    assert (cat['group'], cat['type'], cat['length'], cat['note']) == ('data', 'Cat6A', "50'", 'Backup')
    assert cat['name'] and _say(cat)[-1] == "Backup · 50'" and cat['end2'] == 'XD B (X2)'


@pytest.mark.parametrize('path', sorted(glob.glob(os.path.join(PRIVATE_FIXTURES, '*.json'))) or [None])
def test_every_private_show_labels_its_pull_sheets_cables(pg, path):
    if path is None:
        pytest.skip('no private show fixtures present (client data, never committed; CI skips)')
    with open(path, encoding='utf-8') as fh:
        project = json.load(fh)
    if 'layers' not in project:
        pytest.skip('not a show')
    pg.evaluate(OPEN_SHOW_JS, project)
    got = _read(pg)
    _matches_the_pull_sheet(got)
    assert all(r['name'] for r in got['labels'])
    assert all(r['end1'] or r['end2'] for r in got['labels'] if r['group'] != 'multi')
    # and each one is said whole at a size that reads, on the smallest label
    for one in cable_labels.lay_out(got['labels'], '5160', 1)['pages']:
        for cell in one:
            assert all(t['size'] >= 8 for t in cell['texts'])
            assert not any(re.search(r'\+\d+ more$', t['text']) for t in cell['texts'])


# ── the window ───────────────────────────────────────────────────────────

BUSY = "() => document.getElementById('cable-labels-modal').dataset.busy === '0'"
CAPTURE_JS = """() => {
    const app = window.app;
    window.__saved = [];
    window.open = () => { window.__opened = true; return null; };
    window.print = () => { window.__opened = true; };
    app.saveBlobWithPicker = async (blob, filename, mime) => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        window.__saved.push({filename, mime, b64: btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''))});
        return {saved: true};
    };
}"""


def _open(pg):
    pg.locator('[data-menu="file"]').click()
    pg.locator('[data-action="cable-labels"]').click()
    pg.wait_for_selector('#cable-labels-modal', state='visible')
    pg.wait_for_function(BUSY)


def _close(pg):
    pg.locator('#cable-labels-close').click()
    assert not pg.locator('#cable-labels-modal').is_visible()


def _names(pg):
    """The labels on the sheets in the window, in print order."""
    return pg.evaluate("""() => [...document.querySelectorAll('#cable-labels-sheets .cl-label')]
        .map(g => g.querySelector('text').textContent)""")


def _count(pg):
    return pg.locator('#cable-labels-count').inner_text()


def _stored(pg, e2e_server):
    """The choices as the server holds them, once every write is in."""
    pg.evaluate("async () => { await window.app._pullSheetStateSettled(); }")
    pg.wait_for_function("() => !window.app._restorePutPending")
    return pg.request.get(e2e_server + '/api/project').json().get('cableLabels')


def _save(pg, which):
    pg.evaluate(CAPTURE_JS)
    pg.locator(f'#cable-labels-{which}').click()
    pg.wait_for_function("() => window.__saved.length === 1")
    [got] = pg.evaluate("() => window.__saved")
    assert not pg.evaluate("() => !!window.__opened")
    return got, base64.b64decode(got['b64'])


def test_open_see_save(pg, show, e2e_server):
    _open(pg)
    assert _names(pg) == ['SR-3'] * 2 + ['SNAKE A'] * 2 + ['SR1'] * 2 + ['SR2'] * 2
    assert _count(pg) == '4 cables, 8 labels, 1 sheet'
    assert pg.locator('#cable-labels-kinds label').all_inner_texts() == [
        'Data cables\n1', 'Snakes\n1', 'Fiber\n0', 'Power multis\n2']
    assert pg.locator('#cable-labels-kind-fiber').is_disabled()
    got, data = _save(pg, 'pdf')
    assert (got['filename'], got['mime']) == ('Test Show-cable-labels.pdf', 'application/pdf')
    texts = [t[0] for t in _pdf_texts(data)[0]]
    assert texts == ['SR-3', 'CENTER', "50'"] * 2 + ['SNAKE A', 'WALL-A, WALL-B', "100'"] * 2 + ['SR1'] * 2 + ['SR2'] * 2
    got, data = _save(pg, 'csv')
    assert (got['filename'], got['mime']) == ('Test Show-cable-labels.csv', 'text/csv')
    rows = list(csv.reader(io.StringIO(data.decode('utf-8-sig'))))
    assert [r[0] for r in rows] == ['Name'] + _names(pg)
    assert rows[1] == rows[2] == ['SR-3', 'CENTER', "50'", 'Cat6', 'H9 SR (3)', 'CENTER', 'Data cable', '']
    assert rows[5] == ['SR1', 'WALL-A', "125'", 'Multi', 'SR', 'WALL-A', 'Power multi', '']
    # nothing was changed, so nothing is kept and there is nothing to undo
    _close(pg)
    assert not _stored(pg, e2e_server) and pg.evaluate("() => window.app.historyIndex") == 0


def test_a_cable_left_out_loses_both_labels_and_comes_back(pg, show):
    _open(pg)
    pg.locator('#cable-labels-sheets .cl-label').nth(3).hover()
    assert pg.locator('.cl-lit').count() == 2
    pg.locator('#cable-labels-sheets .cl-label').nth(3).click()
    pg.wait_for_function(BUSY)
    assert _names(pg) == ['SR-3'] * 2 + ['SR1'] * 2 + ['SR2'] * 2
    assert _count(pg) == '3 cables, 6 labels, 1 sheet'
    out = pg.locator('#cable-labels-out .cl-out')
    assert out.all_inner_texts() == ["SNAKE A\nWALL-A, WALL-B · 100'"]
    assert float(out.evaluate("el => getComputedStyle(el).opacity")) < 0.6 or out.evaluate("el => el.matches(':hover')")
    _, data = _save(pg, 'pdf')
    assert 'SNAKE A' not in [t[0] for t in _pdf_texts(data)[0]]
    _, data = _save(pg, 'csv')
    assert b'SNAKE A' not in data
    out.click()
    pg.wait_for_function(BUSY)
    assert _names(pg)[2:4] == ['SNAKE A'] * 2 and not pg.locator('#cable-labels-out').is_visible()
    # from the keyboard, the keyboard staying with the cable
    pg.locator('#cable-labels-sheets .cl-label').first.focus()
    pg.keyboard.press('Enter')
    pg.wait_for_function(BUSY)
    assert _names(pg)[0] == 'SNAKE A' and pg.evaluate("() => document.activeElement.matches('.cl-out')")
    pg.keyboard.press('Enter')
    pg.wait_for_function(BUSY)
    assert _names(pg)[0] == 'SR-3'
    # every cable out: nothing to print, said plainly; one back is a reprint
    pg.locator('#cable-labels-none').click()
    pg.wait_for_function(BUSY)
    assert _names(pg) == [] and 'every cable is left out' in pg.locator('.cl-empty').inner_text()
    assert pg.locator('#cable-labels-pdf').is_disabled() and pg.locator('#cable-labels-csv').is_disabled()
    pg.locator('#cable-labels-out .cl-out').nth(2).click()
    pg.wait_for_function(BUSY)
    assert _names(pg) == ['SR1'] * 2 and pg.locator('#cable-labels-pdf').is_enabled()
    pg.locator('#cable-labels-all').click()
    pg.wait_for_function(BUSY)
    assert len(_names(pg)) == 8
    _close(pg)


def test_a_key_pressed_in_the_window_never_reaches_the_screens(pg, show):
    pg.locator('[data-mode="pixel-map"]').click()
    before = pg.evaluate("() => { const a = window.app; a.selectLayer(a.project.layers[0]); return a.project.layers.length; }")
    _open(pg)
    pg.keyboard.press('Delete')
    pg.locator('#cable-labels-sheets .cl-label').first.click()
    pg.wait_for_function(BUSY)
    pg.keyboard.press('Delete')
    pg.locator('#cable-labels-count').click()
    pg.keyboard.press('Delete')
    pg.wait_for_timeout(400)
    assert pg.evaluate("() => window.app.project.layers.length") == before
    assert pg.locator('#cable-labels-modal').is_visible()
    pg.locator('#cable-labels-all').click()
    pg.wait_for_function(BUSY)
    pg.keyboard.press('Escape')
    assert not pg.locator('#cable-labels-modal').is_visible()


def test_kinds_sheets_and_the_start(pg, show):
    _open(pg)
    pg.locator('#cable-labels-kind-multi').uncheck()
    pg.wait_for_function(BUSY)
    assert _names(pg) == ['SR-3'] * 2 + ['SNAKE A'] * 2
    pg.locator('#cable-labels-sheet').select_option('5164')
    pg.locator('#cable-labels-start').fill('5')
    pg.wait_for_function(BUSY)
    pg.wait_for_function("() => document.querySelectorAll('.cl-used').length === 4")
    assert _count(pg) == '2 cables, 4 labels, 2 sheets'
    assert pg.locator('#cable-labels-sheets figcaption').all_inner_texts() == ['Sheet 1 of 2', 'Sheet 2 of 2']
    _, data = _save(pg, 'pdf')
    pages = _pdf_texts(data)
    assert [t[0] for t in pages[0]] == ['SR-3', 'CENTER', "50'"] * 2 and all(t[2] > 516 for t in pages[0])
    # a used spot is a way back: click it and the labels start there
    pg.locator('.cl-used').nth(1).click()
    pg.wait_for_function(BUSY)
    assert pg.locator('#cable-labels-start').input_value() == '2' and pg.locator('.cl-used').count() == 1
    # past the sheet is held to it; another sheet starts at its first label
    pg.locator('#cable-labels-start').fill('40')
    pg.locator('#cable-labels-start').blur()
    pg.wait_for_function(BUSY)
    assert pg.locator('#cable-labels-start').input_value() == '6'
    pg.locator('#cable-labels-sheet').select_option('5163')
    pg.wait_for_function(BUSY)
    assert pg.locator('#cable-labels-start').input_value() == '1' and pg.locator('.cl-used').count() == 0
    _close(pg)


def test_the_choices_are_the_shows_and_one_undo_step(pg, show, e2e_server):
    _open(pg)
    pg.locator('#cable-labels-kind-data').uncheck()
    pg.wait_for_function(BUSY)
    pg.locator('#cable-labels-sheet').select_option('5163')
    pg.locator('#cable-labels-start').fill('3')
    pg.locator('#cable-labels-sheets .cl-label').first.click()
    pg.wait_for_function(BUSY)
    pg.keyboard.press('Escape')
    assert not pg.locator('#cable-labels-modal').is_visible()
    kept = _stored(pg, e2e_server)
    snake = pg.evaluate("() => window.app.project.snakes[0].id")
    assert kept == {'kinds': {'data': False, 'snake': True, 'fiber': True, 'multi': True}, 'sheet': '5163',
                    'start': 3, 'skip': [f'snake:{snake}']}
    assert pg.evaluate("() => [window.app.historyIndex, window.app.history[1].action]") == [1, 'Set Cable Labels']
    # undo puts them back as they were, redo sets them again
    pg.evaluate("() => window.app.undo()")
    assert not pg.evaluate("() => window.app.project.cableLabels") and not _stored(pg, e2e_server)
    pg.evaluate("() => window.app.redo()")
    assert pg.evaluate("() => window.app.project.cableLabels") == kept == _stored(pg, e2e_server)
    # saved and opened again, and the snake renamed: still the one left out
    project = pg.request.get(e2e_server + '/api/project').json()
    assert project['cableLabels'] == kept
    project['snakes'][0]['name'] = 'ANOTHER NAME'
    pg.evaluate(SEED_JS)
    pg.evaluate(OPEN_SHOW_JS, project)
    _open(pg)
    assert _names(pg) == ['SR1'] * 2 + ['SR2'] * 2
    assert pg.locator('#cable-labels-out .cl-out b').all_inner_texts() == ['ANOTHER NAME']
    assert pg.locator('#cable-labels-sheet').input_value() == '5163'
    assert pg.locator('#cable-labels-start').input_value() == '3' and pg.locator('.cl-used').count() == 2
    assert not pg.locator('#cable-labels-kind-data').is_checked()
    _close(pg)


def test_a_show_with_nothing_to_label_says_so(pg):
    pg.evaluate(EMPTY_JS)
    _open(pg)
    assert pg.locator('.cl-empty').inner_text().startswith('This show has no cables to label yet.')
    assert pg.locator('#cable-labels-pdf').is_disabled() and pg.locator('#cable-labels-csv').is_disabled()
    assert _count(pg) == 'No labels to print'
    _close(pg)

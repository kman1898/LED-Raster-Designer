"""Binder and export fixes from the 1.7.0 release QA's second round
(2026-12-03), on a small show: ONE PHASE 8 x 4 on a 120V 1φ distro P1 with
a footer and a corner piece, THREE PHASE 10 x 5 on a 120/208V 3φ distro S1
with a header of doubles, NO DISTRO 6 x 4 on no distro, TALL NARROW 3 x 11
on S1 with a footer; an H9 at 10.0.0.20.

  * MATCH THE DISTRO, PER VOLTAGE. The overview's SHOW TOTALS read "48.0 A
    1φ · 16.0 A 3φ" at 120 V for a screen on a single-phase distro, and the
    FACTS sheet blanked a 208 V total's 1φ figure though NO DISTRO, on no
    distro, has one. Each voltage's figure is summed over the loads it fits
    - the 1φ over single-phase and no-distro screens, the 3φ over
    three-phase and no-distro ones - the same on both sheets.
  * POWER IN on a single hot names its amps, "P1 · 48.0".
  * SIMPLE SHEETS BESIDE. The map a Simple set prints with the Wiring checkbox
    off, and the Simple Header/Footer sheet, put a tall narrow wall's
    tables beside it where that makes the wall a quarter bigger.
  * BARS. The simple BARS table lists the corner piece where it hangs.
  * PULL ORDER. The Pull Sheet editor and the workbook run the positions in
    the Screen order, as the binder's pull sheets do.
  * PULL CELLS. A short list (8 names or fewer) prints every name.
  * CORNER. The fold's dashes stop short of the "Corner" word.
  * NAME PLATE. "Just put it on top. Keep plates where they are in the
    app.": the plate prints where the app draws it, over the runs.
  * PHASE SIGN AND VIEW PDF LABEL (server): φ is drawn in the text's own
    weight and as wide as the page measured it; a view PDF's label stands
    in a band over the picture, "SHOW · Pixel Map".

Run locally:
    python scripts/run_tests.py --files tests/test_binder_qa_round2_1203.py
"""
import io
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

from conftest import open_app, replaces_show  # noqa: E402


# ---- server side: no browser ----------------------------------------------

class _Rec:
    """A reportlab canvas stand-in that keeps what is drawn."""

    def __init__(self):
        self.ops = []
        self.state = {}

    def __getattr__(self, name):
        def f(*a, **k):
            self.ops.append((name, a, k))
            if name == 'setLineWidth':
                self.state['lw'] = a[0]
            return self if name == 'beginText' else None
        return f


def test_phi_is_drawn_in_its_weight_and_keeps_the_space_after_it():
    from reportlab.pdfbase import pdfmetrics
    from routes_export import _pdf_draw_text, _pdf_text_width, _PHI_GLYPH
    size = 24
    for font, bold in (('Helvetica', False), ('Helvetica-Bold', True)):
        rec = _Rec()
        _pdf_draw_text(rec, '3φ 41.5 A', 100, 50, font, size, pdfmetrics)
        strings = [(a[0], a[2]) for n, a, _k in rec.ops if n == 'drawString']
        # Helvetica sets the runs either side; no run carries the φ itself
        assert [s for _x, s in strings] == ['3', ' 41.5 A'], strings
        # the run after the sign starts where the sign's measured advance
        # ends, so its space stands whole
        x3 = 100 + pdfmetrics.stringWidth('3', font, size)
        assert abs(strings[1][0] - (x3 + _PHI_GLYPH[bold]['adv'] * size)) < 1e-6, strings
        # the sign: a bowl and a stem, stroked in the weight of its text
        names = [n for n, _a, _k in rec.ops]
        assert 'ellipse' in names and 'line' in names, names
        assert abs(rec.state['lw'] - _PHI_GLYPH[bold]['sw'] * size) < 1e-6
        assert abs(_pdf_text_width('3φ 41.5 A', font, size, pdfmetrics)
                   - (pdfmetrics.stringWidth('3 41.5 A', font, size) + _PHI_GLYPH[bold]['adv'] * size)) < 1e-6
    assert _PHI_GLYPH[True]['sw'] > _PHI_GLYPH[False]['sw']
    # text with no sign is one drawString, as before
    rec = _Rec()
    _pdf_draw_text(rec, 'AMPS', 0, 0, 'Helvetica-Bold', size, pdfmetrics)
    assert [n for n, _a, _k in rec.ops] == ['drawString']


def test_a_binder_page_with_phi_replays(client):
    """A text op with φ goes through the page replay into a real PDF, and
    the sign still copies out as text."""
    page = {'name': 'p', 'width': 2200, 'height': 1700, 'page_size': [792, 612], 'images': {},
            'ops': [{'op': 'text', 'text': 'AMPS 3φ', 'x': 100, 'y': 100, 'size': 24, 'weight': 700},
                    {'op': 'text', 'text': '3φ 41.5 A', 'x': 100, 'y': 200, 'size': 24,
                     'align': 'center'}]}
    resp = client.post('/api/export/pdf-from-pages', json={'project_name': 'Show', 'pages': [page]})
    assert resp.status_code == 200 and resp.data[:5] == b'%PDF-'
    from pypdf import PdfReader
    text = PdfReader(io.BytesIO(resp.data)).pages[0].extract_text()
    assert 'AMPS' in text and '41.5 A' in text, text


def _image_data(w=200, h=100):
    import base64
    from PIL import Image
    buf = io.BytesIO()
    Image.new('RGB', (w, h), (255, 0, 0)).save(buf, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def test_a_view_pdfs_label_stands_over_the_picture_not_on_it(client):
    from pypdf import PdfReader
    from routes_export import PDF_LABEL_BAND
    resp = client.post('/api/export/pdf-from-images', json={
        'project_name': 'QA SHOW',
        'images': [{'name': 'Pixel Map', 'data': _image_data(), 'width': 200, 'height': 100}]})
    assert resp.status_code == 200
    pg = PdfReader(io.BytesIO(resp.data)).pages[0]
    # the page is the picture plus the band
    assert [float(v) for v in pg.mediabox] == [0, 0, 200, 100 + PDF_LABEL_BAND]
    assert pg.extract_text().strip() == 'QA SHOW · Pixel Map'
    # the label's baseline is in the band, over the picture's top edge
    hits = []
    pg.extract_text(visitor_text=lambda t, cm, tm, *_a: t.strip() and hits.append(tm[5]))
    assert hits and all(y > 100 for y in hits), hits
    # the binder's own pages keep no label and no band
    resp = client.post('/api/export/pdf-from-images', json={
        'project_name': 'QA SHOW', 'labels': False,
        'images': [{'name': 'x', 'data': _image_data(), 'width': 200, 'height': 100}]})
    pg = PdfReader(io.BytesIO(resp.data)).pages[0]
    assert [float(v) for v in pg.mediabox] == [0, 0, 200, 100] and not pg.extract_text().strip()


# ---- in the app -----------------------------------------------------------

@pytest.fixture(scope="module")
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.pullSheetEdits;
    delete proj.services; delete proj.cableStock; delete proj.fiberCables; delete proj.binder;
    proj.name = 'QA SMALL SHOW';
    proj.raster_width = proj.show_raster_width = 3840; proj.raster_height = proj.show_raster_height = 2160;
    for (const c of proj.canvases || []) {
        c.raster_width = c.show_raster_width = 3840; c.raster_height = c.show_raster_height = 2160;
    }
    await j('PUT', '/api/project', proj);
    const base = {powerAmperage: 20, panelWatts: 180, powerOrganized: true, processorType: 'novastar-armor',
                  cabinet_width: 128, cabinet_height: 128};
    const walls = [
        {name: 'ONE PHASE', columns: 8, rows: 4, offset_x: 0, offset_y: 0, powerVoltage: 120,
         powerFlowPattern: 'tl-h', flowPattern: 'tl-h'},
        {name: 'THREE PHASE', columns: 10, rows: 5, offset_x: 1100, offset_y: 0, powerVoltage: 208,
         powerFlowPattern: 'tl-v', flowPattern: 'tl-h'},
        {name: 'NO DISTRO', columns: 6, rows: 4, offset_x: 2500, offset_y: 0, powerVoltage: 208,
         powerFlowPattern: 'tl-h', flowPattern: 'tl-h'},
        {name: 'TALL NARROW', columns: 3, rows: 11, offset_x: 3400, offset_y: 0, powerVoltage: 208,
         powerFlowPattern: 'tl-v', flowPattern: 'tl-v'},
    ];
    for (const w of walls) await j('POST', '/api/layer/add', {...base, ...w});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9', name: 'H9'});
    const pid = st.processors[st.processors.length - 1].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const card = st.processors.find(x => x.id === pid).slots.find(x => x.index === 0).card.id;
    await j('PUT', `/api/processors/${pid}`, {network: {ip: '10.0.0.20', subnet: '255.255.255.0', gateway: '10.0.0.1', note: ''}});
    app.project = await j('GET', '/api/project');
    const L = n => app.project.layers.find(l => l.name === n);
    const d1 = app.addDistro({name: 'P1', system: '120', ratingA: 100});
    const d3 = app.addDistro({name: 'S1', system: '120/208', ratingA: 400});
    let n = 0;
    for (const [name, d] of [['ONE PHASE', d1], ['THREE PHASE', d3], ['TALL NARROW', d3]]) {
        const l = L(name);
        const k = app.screenCircuits(l).length;
        for (let m = 1; m <= Math.ceil(k / 6); m++) {
            app.setSocaDistro(l, m, d.id); app.setSocaNumber(l, m, ++n); app.setSocaLength(l, m, String(100 + 25 * m));
        }
    }
    const tp = L('THREE PHASE'); tp.riggingSide = 'header'; tp.riggingBars = [2, 2, 2, 2, 2];
    const tn = L('TALL NARROW'); tn.riggingSide = 'footer'; tn.riggingFooterBars = [2, 1];
    const op = L('ONE PHASE'); op.riggingSide = 'footer'; op.riggingFooterBars = [2, 2, 2, 2];
    [tp, tn, op].forEach(l => app.upsertProjectLayer && app.upsertProjectLayer(l));
    app.updateLayers && app.updateLayers([tp, tn, op]);
    await Promise.all([...(app._inflightLayerPuts || [])]);
    app.setRiggingCornerAt(op, 4, 'interior');
    await Promise.all([...(app._inflightLayerPuts || [])]);
    await app.refreshProcessors();
    for (const l of app.project.layers) {
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(l.id), cardId: card});
        await app.refreshPortAssignment();
    }
    await app.refreshProcessors();
    app.renderLayers(); window.canvasRenderer.render();
    await app._layerSavesSettled();
    return app.project.layers.map(l => ({name: l.name, circuits: app.screenCircuits(l).length,
        phase: app.screenSupplyPhase(l), corners: app.riggingCornerPiecesOf(l).length}));
}""")


@pytest.fixture(scope="module")
def show(e2e_server, pw_browser, _guard):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.route('**/api/native-dialog**', lambda route: route.fulfill(
        status=200, content_type='application/json', body='{"cancelled": true}'))
    out = {w['name']: w for w in pg.evaluate(SEED_JS)}
    assert out['ONE PHASE']['phase'] == 'one' and out['ONE PHASE']['corners'] == 1, out
    assert out['THREE PHASE']['phase'] == 'three' and out['TALL NARROW']['phase'] == 'three', out
    assert out['NO DISTRO']['phase'] is None, out
    pg.wait_for_timeout(500)
    yield pg, errors
    context.close()


def _opts(**kw):
    opts = {'sheet': 'tabloid', 'palette': 'colour', 'sides': {'power': True, 'data': True},
            'scope': {'kind': 'show'}, 'cover': True, 'pull': True, 'hardware': True, 'facts': True,
            'fiber': True, 'network': True, 'rigging': True, 'wiring': True, 'titleBlock': True}
    opts.update(kw)
    return opts


# The tables a sheet builds, by title (the spec's cells, as the binder
# hands them to _bTableLines), and the sheet's own log.
TABLES_JS = """([opts, title]) => {
    const app = window.app;
    const seen = [];
    const own = Object.prototype.hasOwnProperty.call(app, '_bTableLines');
    const orig = app._bTableLines;
    app._bTableLines = function (book, spec) {
        seen.push({ title: spec.title, cols: (spec.cols || []).map(c => c.title),
                    rows: (spec.rows || []).filter(r => r.cells).map(r => r.cells.map(c => String(c))) });
        return orig.call(this, book, spec);
    };
    let r = null;
    try {
        const idx = app.planBinder(opts).findIndex(p => p.sheetTitle === title || p.title === title);
        if (idx >= 0) r = app.renderBinderPage(opts, idx);
    } finally {
        if (own) app._bTableLines = orig; else delete app._bTableLines;
    }
    return { found: !!r, tables: seen, texts: r ? r.texts : [], simple: r ? r.simple : null,
             page: r ? r.page : null };
}"""


def _table(out, title_re):
    import re
    for t in out['tables']:
        if re.match(title_re, str(t['title'] or '')):
            return t
    raise AssertionError(('no table', title_re, [t['title'] for t in out['tables']]))


def _after(texts, key):
    return texts[texts.index(key) + 1]


def test_show_totals_and_facts_match_the_distro_per_voltage(show):
    pg, errors = show
    ov = pg.evaluate(TABLES_JS, [_opts(), 'OVERVIEW'])
    assert ov['found'], ov
    texts = ov['texts']
    # all four 120 V circuits are on the single-phase P1: no 3φ figure
    assert _after(texts, 'Load @ 120 V') == '48.0 A 1φ · 5.8 kW', texts
    # 208 V: NO DISTRO's 1φ (on no distro) and every screen's 3φ
    assert _after(texts, 'Load @ 208 V') == '20.8 A 1φ · 53.5 A 3φ · 19.3 kW', texts
    facts = _table(pg.evaluate(TABLES_JS, [_opts(), 'FACTS']), r'^\d+ screens?$')
    col = {c: i for i, c in enumerate(facts['cols'])}
    row = {r[0]: r for r in facts['rows']}
    a1, a3 = col['amps 1φ'], col['amps 3φ']
    assert (row['Total @ 208 V'][a1], row['Total @ 208 V'][a3]) == ('20.8', '53.5'), row
    assert (row['Total @ 120 V'][a1], row['Total @ 120 V'][a3]) == ('48.0', ''), row
    # and each TOTAL is its column's sum
    for v, names in (('208', ['NO DISTRO', 'THREE PHASE', 'TALL NARROW']), ('120', ['ONE PHASE'])):
        for i in (a1, a3):
            s = sum(float(row[n][i]) for n in names if row[n][i])
            got = row[f'Total @ {v} V'][i]
            assert (got == '' and s == 0) or abs(float(got) - s) < 0.15, (v, i, got, s)
    # POWER IN on the single hot carries the screen's amps
    pin = col['power in']
    assert row['ONE PHASE'][pin] == 'P1 · 48.0', row['ONE PHASE']
    assert row['THREE PHASE'][pin].startswith('S1 · X'), row['THREE PHASE']
    assert errors == [], errors


SIMPLE_TITLES = {
    'map': 'TALL NARROW · POWER · FRONT VIEW',
    'data': 'TALL NARROW · DATA · FRONT VIEW',
    'rigging': 'TALL NARROW · HEADER/FOOTER · FRONT VIEW',
}


@pytest.mark.parametrize('wiring,which', [(False, 'map'), (False, 'data'), (False, 'rigging'), (True, 'rigging')])
def test_a_tall_walls_simple_sheets_put_their_tables_beside_it(show, wiring, which):
    """On a tall narrow wall every Simple sheet stands its tables beside
    the drawing - each clear of the drawing and inside the drawing area -
    and its wall at least a quarter bigger than with them under it."""
    pg, errors = show
    opts = _opts(mode='simple', wiring=wiring)
    out = pg.evaluate(TABLES_JS, [opts, SIMPLE_TITLES[which]])
    assert out['found'], which
    s = out['simple']
    assert s['beside'] is True, s
    wall = s['wall']
    for t in s['tables']:
        assert t['x'] >= wall['x'] + wall['w'], (t, wall)
        if s.get('drawing'):
            d = s['drawing']
            assert t['x'] >= d['x'] + d['w'], (t, d)
    # with them under it, as the sheet would have printed them
    under = pg.evaluate("""([opts, title]) => {
        const app = window.app;
        const own = Object.prototype.hasOwnProperty.call(app, '_bSimpleMapBeside');
        const orig = app._bSimpleMapBeside;
        app._bSimpleMapBeside = () => null;
        try {
            const idx = app.planBinder(opts).findIndex(p => p.sheetTitle === title);
            return app.renderBinderPage(opts, idx).simple;
        } finally { if (own) app._bSimpleMapBeside = orig; else delete app._bSimpleMapBeside; }
    }""", [opts, SIMPLE_TITLES[which]])
    assert under['beside'] is False, under
    area = lambda w: w['w'] * w['h']  # noqa: E731
    assert area(wall) >= 1.25 * area(under['wall']), (wall, under['wall'])
    # a wide wall keeps its tables under it
    wide = pg.evaluate(TABLES_JS, [opts, SIMPLE_TITLES[which].replace('TALL NARROW', 'ONE PHASE')])
    if wide['found']:
        assert wide['simple']['beside'] is False, wide['simple']
    assert errors == [], errors


def test_the_simple_bars_table_lists_the_corner_piece(show):
    pg, errors = show
    out = pg.evaluate(TABLES_JS, [_opts(mode='simple'), 'ONE PHASE · HEADER/FOOTER · FRONT VIEW'])
    bars = _table(out, r'^Bars$')
    assert [r[1:3] for r in bars['rows']] == [
        ['Footer Bar, Single', '1'], ['Footer Bar, Double', '2-3'], ['Footer Bar, Corner (1 panel)', '4'],
        ['Footer Bar, Double', '5-6'], ['Footer Bar, Double', '7-8']], bars['rows']
    totals = _table(out, r'^Totals$')
    assert ['Footer total', '5'] in totals['rows'], totals['rows']
    assert errors == [], errors


ORDER_JS = """async (order) => {
    const app = window.app;
    const was = app.project.binder ? app.project.binder.screenOrder : undefined;
    app.project.binder = { ...(app.project.binder || {}), screenOrder: order };
    try {
        const list = app.buildPullSheet();
        const run = app.pullPositionOrder(list).map(i => list.positions[i].name);
        // the binder's own pull sheets
        const opts = { sheet: 'tabloid', palette: 'colour', sides: { power: true, data: true },
                       scope: { kind: 'show' }, cover: false, pull: true, hardware: false, facts: false };
        const binder = app.planBinder(opts).filter(p => /^PULL/.test(p.sheetTitle || ''))
            .map(p => p.sheetTitle.replace(/^PULL · /, '')).join(', ').split(', ');
        // the editor
        await app.openPullSheetEditor();
        const editor = [...document.querySelectorAll('#pull-sheet-board .pull-pos:not(.pull-totals) .pull-pos-name')]
            .map(e => e.textContent);
        app.closePullSheetEditor();
        // the workbook's request
        let sent = null;
        const fetch0 = window.fetch;
        window.fetch = async (url, init) => {
            if (String(url).includes('/api/export/pull-sheet')) {
                sent = JSON.parse(init.body);
                return new Response(new Blob(['x']), { status: 200 });
            }
            return fetch0(url, init);
        };
        const save0 = app.saveBlobWithPicker;
        app.saveBlobWithPicker = async () => true;
        try { await app.exportPullSheet('QA'); } finally { window.fetch = fetch0; app.saveBlobWithPicker = save0; }
        return { run, binder, editor, xlsx: sent.pull_list.positions.map(p => p.name) };
    } finally {
        if (was === undefined) delete app.project.binder.screenOrder; else app.project.binder.screenOrder = was;
    }
}"""


@pytest.mark.parametrize('order,want', [
    ('alpha', ['NO DISTRO', 'ONE PHASE', 'TALL NARROW', 'THREE PHASE']),
    ('layers', ['TALL NARROW', 'NO DISTRO', 'THREE PHASE', 'ONE PHASE']),
])
def test_the_pull_editor_and_workbook_follow_the_screen_order(show, order, want):
    pg, errors = show
    out = pg.evaluate(ORDER_JS, order)
    assert out['run'] == want, out
    # (the binder's pull sheets, past the positions' own: the totals)
    assert [n for n in out['binder'] if n in want] == want, out
    assert out['editor'] == want, out
    assert out['xlsx'] == want, out
    assert errors == [], errors


CELL_JS = """([text, width]) => {
    const app = window.app;
    const book = { measureCtx: document.createElement('canvas').getContext('2d') };
    return { cap: app._bListCap(text),
             lines: app._bCellLines(book, text, 24, 400, width, app._bListCap(text), undefined) };
}"""


def test_a_short_pull_list_prints_every_name(show):
    pg, errors = show
    four = 'IMAG SR-1, IMAG SR-2, IMAG SR-5, IMAG SR-6'
    out = pg.evaluate(CELL_JS, [four, 170])
    assert len(out['lines']) == 4 and not any('more' in ln for ln in out['lines']), out
    assert ', '.join(ln.rstrip(',') for ln in out['lines']) == four, out
    # a long one still folds at three lines
    nine = ', '.join(f'IMAG SR-{i}' for i in range(1, 10))
    out = pg.evaluate(CELL_JS, [nine, 170])
    assert out['cap'] == 3 and len(out['lines']) == 3 and out['lines'][-1].endswith('more'), out
    # and one the pull list folded keeps its fold
    assert pg.evaluate("(t) => window.app._bListCap(t)", 'SR1-2, SR1-5, +6 more') == 3
    assert errors == [], errors


def test_the_corner_fold_stops_short_of_its_word(show):
    pg, errors = show
    out = pg.evaluate("""() => {
        const r = window.canvasRenderer, ctx = r.ctx;
        const seg = [];
        let at = null;
        const mv = ctx.moveTo, ln = ctx.lineTo;
        ctx.moveTo = function (x, y) { at = y; return mv.apply(this, arguments); };
        ctx.lineTo = function (x, y) { seg.push([at, y]); at = y; return ln.apply(this, arguments); };
        try { r._drawRiggingFold(50, 100, 40, '#fff', 12); }
        finally { delete ctx.moveTo; delete ctx.lineTo; }
        // and the binder's Header/Footer map asks for the gap
        const calls = [];
        const fold = r._drawRiggingFold;
        r._drawRiggingFold = function (...a) { calls.push(a[4]); return fold.apply(this, a); };
        try {
            const opts = { sheet: 'tabloid', palette: 'colour', sides: { power: true, data: true },
                           scope: { kind: 'show' }, rigging: true, mode: 'simple' };
            const idx = window.app.planBinder(opts).findIndex(p => p.sheetTitle === 'ONE PHASE · HEADER/FOOTER · FRONT VIEW');
            window.app.renderBinderPage(opts, idx);
        } finally { delete r._drawRiggingFold; }
        return { seg, calls };
    }""")
    # the bar 100..140, its middle 120: no stroke inside 108..132
    assert out['seg'] and all(max(a, b) <= 108.01 or min(a, b) >= 131.99 for a, b in out['seg']), out
    assert out['calls'] and all(c and c > 0 for c in out['calls']), out
    assert errors == [], errors


# The screen's name plate on one binder sheet and in the app: each time
# the sheet's paint drew it (its first fillRect, in the screen's own frame,
# and whether on the map's bitmap or a canvas of its own), and the app's own
# canvas on that tab, front or back as the sheet is. And where the sheet
# laid a plate drawn apart, and how many ops it drew after it.
PLATE_JS = """([opts, title, name, view, set]) => {
    const app = window.app, r = window.canvasRenderer;
    const l = app.project.layers.find(x => x.name === name);
    const keep = Object.keys(set).map(k => [k, l[k]]);
    Object.assign(l, set);
    const ownL = Object.getOwnPropertyDescriptor(r, 'renderLayerLabels');
    const labels = r.renderLayerLabels;
    let got = [];
    r.renderLayerLabels = function (...a) {
        const ctx = this.ctx;
        if (app._binderQuietPass || !ctx || a[1] || a[0] !== l) return labels.apply(this, a);
        const fr = ctx.fillRect;
        let first = true;
        ctx.fillRect = function (x, y, w, h) {
            if (first) {
                first = false;
                const m = ctx.getTransform();
                got.push({ raw: [x, y, w, h], px: Math.hypot(m.a, m.b), onMap: ctx.canvas === app._binderMapCanvas });
            }
            return fr.apply(this, arguments);
        };
        try { return labels.apply(this, a); } finally { delete ctx.fillRect; }
    };
    let res = null, sheet = null, inApp = null;
    const was = r.viewMode;
    try {
        const idx = app.planBinder(opts).findIndex(p => p.sheetTitle === title);
        if (idx >= 0) res = app.renderBinderPage(opts, idx);
        sheet = got;
        got = [];
        r.viewMode = view;
        app._bWithPerspective(opts.view === 'rear' ? 'back' : 'front', () => r.render());
        inApp = got;
    } finally {
        r.viewMode = was;
        delete r.renderLayerLabels; if (ownL) Object.defineProperty(r, 'renderLayerLabels', ownL);
        keep.forEach(([k, v]) => { if (v === undefined) delete l[k]; else l[k] = v; });
        r.render();
    }
    if (!res) return { found: false };
    const ops = res.record.ops;
    const laid = res.plates || [];
    const k = laid.length ? ops.findIndex(o => o.op === 'image' && Math.abs(o.x - laid[0].x) < 0.05
                                                && Math.abs(o.y - laid[0].y) < 0.05) : -1;
    return { found: true, sheet, inApp, laid, after: k < 0 ? null : ops.slice(k + 1).map(o => o.op) };
}"""


@pytest.mark.parametrize('name,title,mode,view,wiring,set', [
    # the tall wall: every run crosses its middle rows, the plate with them
    ('TALL NARROW', 'TALL NARROW · POWER · FRONT VIEW', 'simple', 'front', False, {}),
    ('TALL NARROW', 'TALL NARROW · DATA · FRONT VIEW', 'simple', 'front', False, {}),
    ('THREE PHASE', 'THREE PHASE · DATA · FRONT VIEW', 'full', 'front', True, {}),
    # dragged onto the row-1 run's end, on the rear power wiring sheet
    ('ONE PHASE', 'ONE PHASE · POWER WIRING · REAR VIEW', 'full', 'rear', True,
     {'screenNameOffsetXPower': -448, 'screenNameOffsetYPower': -192}),
])
def test_the_name_plate_prints_where_the_app_has_it(show, name, title, mode, view, wiring, set):
    """Owner, 2026-12-03: "Just put it on top. Keep plates where they are
    in the app." Where the runs cross it, the plate is not moved off them:
    it prints exactly where the app draws it on that tab (to the pixel the
    sheet snaps it to), and a wiring sheet lays it after everything on the
    wall - only the view bubble's and the tables' furniture can follow."""
    pg, errors = show
    tab = 'data-flow' if 'DATA' in title else 'power'
    out = pg.evaluate(PLATE_JS, [_opts(mode=mode, view=view, wiring=wiring), title, name, tab, set])
    assert out['found'], title
    assert len(out['sheet']) == 1 and len(out['inApp']) == 1, out
    got, want = out['sheet'][0]['raw'], out['inApp'][0]['raw']
    # (each snaps its edges to its own pixels: a world unit, or one of the
    # sheet bitmap's where that is more)
    tol = max(1.0, 1.0 / max(1e-6, out['sheet'][0]['px'])) + 0.01
    assert all(abs(a - b) <= tol for a, b in zip(got, want)), (title, got, want, tol)
    if 'WIRING' in title:
        assert not out['sheet'][0]['onMap'] and len(out['laid']) == 1, out
        assert out['after'] is not None and 'line' not in out['after'], (title, out['after'])
    assert errors == [], errors

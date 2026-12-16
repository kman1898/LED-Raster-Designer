"""The Simple binder's sheets: the drawing first (owner, 2026-12-15).

A 12 x 14 wall printed 1.8 in wide on a letter sheet because its tables were
squeezed under it and still ran on ("this is all screwed up sizing wise"); a
25 x 14 one printed 7.7 in wide on a 17 in sheet though its tables all fit
("the grouped screen is still too small"). What holds now:

  * A DRAWING HAS THE SHEET TO ITSELF. No tables on it, beside it or after
    it (owner, 2026-12-16: a simple set "should only show power and data
    maps as well as relevant fiber for it if need be"): what went before -
    tables on the sheet where they cost the wall under 15 percent, else on a
    "(CONT.)" sheet - is retired.
  * THE LARGEST WALL. The boxes over and under the wall, or down its sides
    with the wall the whole height; the page turned to portrait where a
    tall wall comes out 15 percent wider for it.
  * THE FIBER. A data map lists the fiber that feeds its screen, a line a
    breakout box with its backup beside it, under the wall or beside it,
    whichever draws the wall larger. Nothing on copper, or straight off the
    processor.
  * THE NOTES that warn - circuits over their limit, a wall that cannot fit
    a circuit - print on the power drawings, since nothing else there says
    them.
  * MAPS AND WIRING are two checkboxes, either or both ("having it be two
    options as opposed to just one is better").
  * A group's name plate on the Overview stands over the seam of its
    screens, and the Fiber sheet's drawing reaches across the sheet.
  * The numbers in a wiring drawing's boxes read on their discs ("we need
    black text something to make it more legible").

Run locally:
    python scripts/run_tests.py --files tests/test_binder_simple_sizing.py
"""

import io
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402
from test_binder_split_and_fiber import SEED_JS as SEAM_JS  # noqa: E402
from test_wiring_stacked_boxes import SEED_JS as EIGHT_BOXES_JS  # noqa: E402
from test_binder_simple import HEADS  # noqa: E402
from test_shared_opticalcon import SEED_JS as OPTICALCON_JS  # noqa: E402

TURN = 1.15         # app-binder.js SIMPLE_TURN
PPI = 200


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg, errors
    context.close()


# Screens on one distro and one processor of ten-port breakout boxes, every
# circuit on a multi of six and every port placed. `pair`: the first two
# grouped, the second standing beside the first.
SEED_JS = replaces_show(r"""async ([walls, pair]) => {
    const app = window.app;
    await app._layerSavesSettled();
    const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.pullSheetEdits; delete proj.boxPower;
    delete proj.services; delete proj.cableStock; delete proj.fiberCables; delete proj.binder;
    proj.raster_width = proj.show_raster_width = 15000; proj.raster_height = proj.show_raster_height = 8000;
    for (const c of proj.canvases || []) {
        c.raster_width = c.show_raster_width = 15000; c.raster_height = c.show_raster_height = 8000;
    }
    await j('PUT', '/api/project', proj);
    for (const w of walls) {
        await j('POST', '/api/layer/add', {cabinet_width: 128, cabinet_height: 128, powerVoltage: 208, powerAmperage: 20,
            panelWatts: 180, powerOrganized: true, processorType: 'novastar-armor', powerFlowPattern: 'tl-v',
            flowPattern: 'tl-v', ...w});
    }
    if (pair) {
        const p = await j('GET', '/api/project');
        p.layers[0].group_id = p.layers[1].group_id = 'g1';
        p.groups = [{id: 'g1', name: 'PAIR', layer_ids: [p.layers[0].id, p.layers[1].id], routeDataAsOne: false,
                     routePowerAsOne: false}];
        await j('PUT', '/api/project', p);
    }
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('binder_simple_sizing');
    const d = app.addDistro({name: 'S1', system: '120/208', ratingA: 400});
    let n = 0;
    for (const l of app.project.layers) {
        for (let m = 1; m <= Math.ceil(app.screenCircuits(l).length / 6); m++) {
            app.setSocaDistro(l, m, d.id); app.setSocaNumber(l, m, ++n); app.setSocaLength(l, m, '100');
        }
    }
    const st = await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name: 'MAIN'});
    const card = st.processors[0].slots[0].card.id;
    await app.refreshProcessors();
    for (const l of app.project.layers) {
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(l.id), cardId: card});
        await app.refreshPortAssignment();
    }
    await app.refreshProcessors();
    app.renderLayers();
    window.canvasRenderer.render();
    await app._layerSavesSettled();
    return app.project.layers.map(l => ({name: l.name, circuits: app.screenCircuits(l).length}));
}""")

SHOWS = {
    # a wall a little taller than wide, its ports starting down its left side
    'square': [{'name': 'SQUARE', 'columns': 12, 'rows': 14, 'flowPattern': 'tl-h'}],
    'squat': [{'name': 'SQUAT', 'columns': 15, 'rows': 13, 'flowPattern': 'tl-h'}],
    'long': [{'name': 'LONG', 'columns': 64, 'rows': 10}],
    'tall': [{'name': 'TOWER', 'columns': 4, 'rows': 20}],
    'plain': [{'name': 'PLAIN', 'columns': 10, 'rows': 6}],
}


def _seed(pg, show):
    if show == 'boxes':
        pg.evaluate(EIGHT_BOXES_JS, [30, 2])
    else:
        out = pg.evaluate(SEED_JS, [SHOWS[show], False])
        assert all(w['circuits'] for w in out), out
        if show == 'long':
            assert out[0]['circuits'] > 40, out
    pg.wait_for_timeout(300)


def _opts(**kw):
    opts = {'sheet': 'letter', 'palette': 'colour', 'mode': 'simple', 'sides': {'power': True, 'data': True},
            'scope': {'kind': 'show'}, 'cover': True, 'facts': False, 'pull': False, 'hardware': False,
            'fiber': False, 'network': False, 'rigging': True, 'wiring': True, 'simpleMaps': False, 'titleBlock': False}
    opts.update(kw)
    return opts


# Every sheet of the set: its plan entry, its page, its drawing's wall (the
# one painted), the lines that go with it, and its words.
SHEETS_JS = r"""(opts) => {
    const app = window.app;
    return app.planBinder(opts).map((p, i) => {
        const r = app.renderBinderPage(opts, i);
        const s = r.simple || {};
        return { number: p.number, kind: p.kind, title: p.sheetTitle, layout: p.layout, scale: p.scale, tried: p.tried || null,
                 w: p.w, h: p.h, page: [r.record.width, r.record.height], pt: r.record.page_size,
                 canvas: [r.canvas.width / r.canvas.height],
                 wall: s.wall || null, drew: s.drew || null, beside: !!s.beside, turned: !!s.turned, drawing: s.drawing || null,
                 strips: s.strips || [], da: app._bGeo({ w: p.w, h: p.h }, opts.titleBlock !== false).da,
                 texts: r.record.ops.filter(o => o.op === 'text')
                     .map(o => ({ t: o.text, x: o.x, y: o.y, size: o.size, turn: o.rotate || 0, w: o.weight, color: o.color })) };
    });
}"""


def _sheets(pg, **kw):
    return pg.evaluate(SHEETS_JS, _opts(**kw))


def _drawings(sheets):
    return [s for s in sheets if s['layout'] == 'simple']


def _inches(wall):
    return round(wall['w'] / PPI, 2)


@pytest.mark.parametrize('show', ['square', 'long', 'tall', 'plain', 'boxes'])
def test_every_drawing_takes_the_sheet_the_rule_gives_it(page, show):
    """Maps and wiring drawings, letter and tabloid: the largest wall of the
    ways weighed, the page turned only where that makes it 15 percent wider
    than any landscape one; the wall painted the size it was weighed at; no
    table's heading on it, and no "(CONT.)" sheet in the set."""
    pg, errors = page
    _seed(pg, show)
    for sheet in ('letter', 'tabloid'):
        sheets = _sheets(pg, sheet=sheet, simpleMaps=True)
        mine = _drawings(sheets)
        assert len(mine) == 4 and len(sheets) == 4 + sum(s['kind'] in ('overview', 'contents') for s in sheets), \
            [s['title'] for s in sheets]
        for s in mine:
            w = {t['how']: t['w'] for t in s['tried']}
            say = (show, sheet, s['title'], w, s['wall'])
            flat = max(v for k, v in w.items() if not k.startswith('portrait'))
            up = max(v for k, v in w.items() if k.startswith('portrait'))
            assert s['turned'] == (up >= flat * TURN) or abs(up - flat * TURN) < 1, say
            # (a hair wider is no reason to break its lines up)
            assert s['wall']['w'] >= (up if s['turned'] else flat) / 1.01 - 3, say
            assert not HEADS & {x['t'] for x in s['texts']} and 'CONT.' not in s['title'], say
    assert errors == []


def test_the_walls_print_large(page):
    """The sizes the owner asked for, in inches wide, held as a floor: a
    12 x 14 wall wired to its boxes fills a letter sheet's height (it printed
    under 2 in), a 30 x 7 one over eight breakout boxes is most of a sheet
    wide (it printed under 2.5 in), a 4 x 20 tower stands up a portrait
    page."""
    pg, errors = page
    floor = {('square', 'letter'): (4.5, 5.2), ('square', 'tabloid'): (6.3, 7.2),
             ('boxes', 'letter'): (5.5, 7.0), ('boxes', 'tabloid'): (13.5, 15.0),
             ('tall', 'letter'): (1.5, 1.7), ('tall', 'tabloid'): (2.6, 2.8)}
    for show in ('square', 'boxes', 'tall'):
        _seed(pg, show)
        for sheet in ('letter', 'tabloid'):
            power, data = _drawings(_sheets(pg, sheet=sheet))
            got = (_inches(power['wall']), _inches(data['wall']))
            want = floor[(show, sheet)]
            assert got[0] >= want[0] and got[1] >= want[1], (show, sheet, got, want)
    assert errors == []


def test_a_tall_wall_turns_its_page_and_only_its_page(page):
    """A 4 x 20 tower: its drawings' pages are portrait, whole on the canvas,
    every word upright; the Overview and a wide wall's sheets stay
    landscape; the sheet numbers run on and CONTENTS lists them
    all; and the exported PDF's pages have the same shapes. With the title
    block on, it stands whole on the turned page."""
    pg, errors = page
    _seed(pg, 'long')
    assert not any(s['turned'] or s['h'] > s['w'] for s in _sheets(pg)), 'a wide wall turned'
    _seed(pg, 'tall')
    for sheet, (short, long_) in {'letter': (612, 792), 'tabloid': (792, 1224)}.items():
        sheets = _sheets(pg, sheet=sheet)
        turned = [s for s in sheets if s['turned']]
        assert [s['title'] for s in turned] == ['TOWER · POWER WIRING · FRONT VIEW', 'TOWER · DATA WIRING · FRONT VIEW'], \
            [(s['title'], s['tried']) for s in sheets]
        for s in sheets:
            up = s in turned
            assert s['pt'] == ([short, long_] if up else [long_, short]), (s['title'], s['pt'])
            assert s['page'] == [s['w'], s['h']] and (s['h'] > s['w']) == up, s['title']
            assert abs(s['canvas'][0] - s['w'] / s['h']) < 0.01, s['title']
            if up:
                assert not [t['t'] for t in s['texts'] if abs(t['turn']) > 0.001], s['title']
                assert all(-1 <= t['x'] <= s['w'] + 1 and -1 <= t['y'] <= s['h'] + 1 for t in s['texts']), s['title']
                assert any(t['t'].startswith('FRONT VIEW') for t in s['texts']), s['title']
                assert any('STAGE LEFT' in t['t'] for t in s['texts']), s['title']
        twos = [s['number'] for s in sheets if s['number'].startswith('2.')]
        assert twos == ['2.%d' % (i + 1) for i in range(len(twos))], twos
        listed = [t['t'] for s in sheets if s['kind'] in ('overview', 'contents') for t in s['texts']]
        assert all(s['number'] in listed for s in sheets), listed
    sizes = pg.evaluate("""async (opts) => {
        const pages = window.app.renderBinderPages(opts, { bitmaps: false });
        const r = await fetch('/api/export/pdf-from-pages', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project_name: 'x', pages: pages.map(p => ({ name: p.name, width: p.width, height: p.height,
                page_size: p.page_size, ops: p.ops, images: p.images })) }) });
        const u = new Uint8Array(await r.arrayBuffer());
        let s = '';
        for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
        return { pdf: btoa(s), want: pages.map(p => p.page_size) };
    }""", _opts(sheet='tabloid'))
    import base64
    from pypdf import PdfReader
    pdf = PdfReader(io.BytesIO(base64.b64decode(sizes['pdf'])))
    got = [[round(float(p.mediabox.width)), round(float(p.mediabox.height))] for p in pdf.pages]
    assert got == sizes['want'] and [792, 1224] in got and [1224, 792] in got, got
    blocked = [s for s in _sheets(pg, sheet='tabloid', titleBlock=True) if s['turned']]
    assert blocked, 'no turned sheet with the title block on'
    for s in blocked:
        texts = {t['t']: t for t in s['texts']}
        for word in ('Revisions:', 'Designer:', 'Project Manager:', 'Sheet Number', 'Drawing Date', s['number']):
            assert word in texts, (s['title'], word)
            assert s['w'] - 480 - 60 < texts[word]['x'] < s['w'] and 0 < texts[word]['y'] < s['h'], (word, texts[word])
    assert errors == []


def test_every_data_drawing_names_its_processor(page):
    """The processor the ports land on, at the foot of every data drawing,
    map and wiring, landscape and portrait, the title block on and off - the
    PORTS heading that said it is gone - and on no power one."""
    pg, errors = page
    want = 'Processor: MAIN'
    turned = 0
    for show in ('square', 'tall', 'plain'):
        _seed(pg, show)
        for sheet, block in (('letter', False), ('letter', True), ('tabloid', False)):
            for s in _drawings(_sheets(pg, sheet=sheet, titleBlock=block, simpleMaps=True, cover=False)):
                n = sum(t['t'] == want for t in s['texts'])
                assert n == (1 if ' DATA' in s['title'] else 0), (show, sheet, block, s['title'], n)
                turned += bool(n and s['turned'])
    assert turned
    assert errors == []


def test_a_near_square_wall_follows_the_margin(page):
    """A 12 x 14 and a 15 x 13 wall turn a page where portrait makes the
    wall 15 percent wider, and not where it does not: every drawing is
    weighed, never assumed. The map sheets, whose sizes no font changes,
    stand well to each side of the margin (the same page on every
    machine)."""
    pg, errors = page
    seen = set()
    for show, sheet in [(a, b) for a in ('square', 'squat') for b in ('letter', 'tabloid')]:
        if sheet == 'letter':
            _seed(pg, show)
        for s in _drawings(_sheets(pg, sheet=sheet, simpleMaps=True)):
            w = {t['how']: t['w'] for t in s['tried']}
            assert set(w) == {'alone', 'portrait, alone'}, w
            best = w['alone']
            assert s['turned'] == (w['portrait, alone'] >= best * TURN), (sheet, s['title'], w)
            if s['drew'] == 'map':
                ratio = w['portrait, alone'] / best
                assert not 1.1 < ratio < 1.2, (show, sheet, s['title'], ratio)
                seen.add(s['turned'])
    assert seen == {True, False}, seen
    assert errors == []


# ── the fiber that feeds a screen ─────────────────────────────────────────

# The breakout boxes of the (first) processor, in order, and one request (the
# id of the fiber cable it made).
BOXES_JS = """() => window.app._processorsResolved[0].slots.flatMap(s => (s.card && s.card.cvts) || [])
    .map(b => ({ id: b.id, title: window.app._bBoxTitle(b), keys: b.fiberLinkKeys }))"""
CALL_JS = """async ([method, path, body]) => {
    const app = window.app;
    const url = path.replace('{P}', `/api/processors/${app._processorsResolved[0].id}`);
    const had = new Set(app.getFiberCables().map(c => c.id));
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(url + ' ' + await r.text());
    const st = await r.json();
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    return ((st.fiberCables || []).find(c => !had.has(c.id)) || {}).id || null;
}"""


def _link(pg, box, key, body):
    return pg.evaluate(CALL_JS, ['PUT', '{P}/cvts/%s/fiber-links/%s' % (box, key), body])


def _cable(pg, **body):
    return pg.evaluate(CALL_JS, ['POST', '/api/fiber-cables', body])


def _wire(pg):
    """Every breakout box's first input on one TAC, the next free strands,
    with a fan-out at the box."""
    tac = _cable(pg, kind='tac', strands=24, ft=300)
    for b in pg.evaluate(BOXES_JS):
        _link(pg, b['id'], 'p1', {'cable': tac})
        _link(pg, b['id'], 'p1', {'extension': {'kind': 'fanout', 'ft': 50}})


# The fiber of each map drawing: { title: [each box's lines, their cells with
# " | " between] }.
def _strips(pg, **kw):
    out = {}
    for s in _drawings(_sheets(pg, **{'cover': False, 'wiring': False, 'simpleMaps': True, **kw})):
        out[s['title']] = [[' | '.join(c['text'] for c in line) for line in e['lines']]
                           for b in s['strips'] if b['kind'] == 'fiber' for e in b['entries']]
    return out


def test_a_data_map_lists_the_fiber_that_feeds_its_screen(page):
    """One line a breakout box: its name, the input, the cable with its kind,
    the strands by number and color, the extension, in columns - nothing on
    copper or a Cat snake, nothing on power, nothing on the wiring drawing,
    whose boxes say it themselves. A backup processor's input is a second
    line of the same box, without its name."""
    pg, errors = page
    # (two boxes' ports)
    pg.evaluate(SEED_JS, [[{'name': 'SQUARE', 'columns': 30, 'rows': 16, 'flowPattern': 'tl-h'}], False])
    boxes = pg.evaluate(BOXES_JS)
    a, b = boxes[0], boxes[1]
    title = 'SQUARE · DATA · FRONT VIEW'
    # no fiber typed, then copper, then a Cat snake: no line at all
    assert _strips(pg) == {'SQUARE · POWER · FRONT VIEW': [], title: []}
    _link(pg, a['id'], 'p1', {'copper': 'Cat6A', 'ft': 100})
    assert _strips(pg)[title] == []
    _link(pg, a['id'], 'p1', {'cable': None})
    snake = _cable(pg, kind='cat-snake', copper='Cat6A', strands=4, ft=100)
    _link(pg, a['id'], 'p1', {'cable': snake})
    assert _strips(pg)[title] == []
    # a TAC, strands 9 and 10, a 50' fan-out at the box
    tac = _cable(pg, kind='tac', strands=24, ft=300)
    _link(pg, a['id'], 'p1', {'cable': None})
    _link(pg, a['id'], 'p1', {'cable': tac, 'strands': [9, 10]})
    _link(pg, a['id'], 'p1', {'extension': {'kind': 'fanout', 'ft': 50}})
    got = _strips(pg)
    assert got['SQUARE · POWER · FRONT VIEW'] == [], got
    # (the pair as it plugs in at the box, flipped from the processor's end)
    one = a['title'] + " | X1 | TAC A (TAC 24) | 10 Violet | 9 Yellow | fan-out 50'"
    assert got[title][0] == [one], got
    # its neighbor on the same TAC, with its cable's kind said again (a line
    # is read alone)
    _link(pg, b['id'], 'p1', {'cable': tac, 'strands': [11, 12]})
    assert _strips(pg)[title][1] == [b['title'] + ' | X1 | TAC A (TAC 24) | 12 Aqua | 11 Rose']
    # a backup processor: the box's second input, on a line of its own
    pg.evaluate(CALL_JS, ['PUT', '{P}', {'backupUnit': {'name': 'MAIN BU'}}])
    two = _cable(pg, kind='tac', strands=12, ft=300)
    key = next(k for k in pg.evaluate(BOXES_JS)[0]['keys'] if k.startswith('b'))
    _link(pg, a['id'], key, {'cable': two, 'strands': [1, 2]})
    lines = _strips(pg)[title][0]
    assert lines == [one, 'X2 | TAC B (TAC 12) | 2 Orange | 1 Blue'], lines
    # no dot between two cells: the gap parts them
    texts = [t for s in _drawings(_sheets(pg, wiring=False, simpleMaps=True, cover=False)) if s['title'] == title
             for e in s['strips'][0]['entries'] for line in e['lines'] for t in line]
    assert texts and not any('·' in t['text'] for t in texts), texts
    # on the map alone: the wiring drawing's boxes carry it
    for s in _drawings(_sheets(pg, simpleMaps=True, cover=False)):
        assert bool(s['strips']) == (s['title'] == title), (s['title'], s['strips'])
    assert errors == []


# The fiber lines of a data map, and what its wiring drawing prints inside each
# breakout box, in the order it is painted.
AGREE_JS = r"""(opts) => {
    const app = window.app;
    const out = { lines: [], boxes: [] };
    app.planBinder(opts).forEach((p, i) => {
        if (p.layout !== 'simple' || !p.sides || !p.sides.data) return;
        const r = app.renderBinderPage(opts, i);
        if (r.simple.drew === 'map') { for (const b of r.simple.strips) for (const e of b.entries) out.lines.push(e.lines.map(l => l.map(c => [c.col, c.text]))); return; }
        for (const b of r.wiring.halves[0].blocks) {
            out.boxes.push({ title: b.title, texts: r.record.ops.filter(o => o.op === 'text' && o.x >= b.x && o.x <= b.x + b.w
                && o.y >= b.y && o.y <= b.y + b.h).map(o => o.text) });
        }
    });
    return out;
}"""


def _agree(pg, least):
    """Every input a fiber line names is printed word for word, in the same
    order, in that box on the wiring drawing."""
    out = pg.evaluate(AGREE_JS, _opts(sheet='tabloid', simpleMaps=True, cover=False))
    assert len(out['lines']) >= least, out
    for entry in out['lines']:
        assert entry[0][0][0] == 'name' and all(c[0] != 'name' for line in entry[1:] for c in line), entry
        box = next(b for b in out['boxes'] if b['title'].startswith(entry[0][0][1]))
        for line in entry:
            want, got = [t for col, t in line if col not in ('name', 'ext')], box['texts']
            assert want and any(got[k:k + len(want)] == want for k in range(len(got))), (entry, want, got)
    return out['lines']


def test_the_fiber_lines_and_the_wiring_boxes_never_disagree(page):
    """The map and the wiring drawing of one screen name the same strands in
    the same order, as they plug in at the breakout box: a TAC's pair
    flipped, an MTP's real far legs by its polarity, an opticalCON's as it
    crosses, a copper input beside a fiber one, a backup processor's input;
    BiDi's one strand."""
    pg, errors = page
    pg.evaluate(SEED_JS, [[{'name': 'SQUARE', 'columns': 30, 'rows': 16, 'flowPattern': 'tl-h'}], False])
    pg.evaluate(CALL_JS, ['PUT', '{P}', {'backupUnit': {'name': 'MAIN BU'}}])
    a, b = pg.evaluate(BOXES_JS)[:2]
    back = next(k for k in a['keys'] if k.startswith('b'))
    _link(pg, a['id'], back, {'copper': 'Cat6A', 'ft': 100})
    seen = set()
    for body in ({'kind': 'tac', 'strands': 12}, {'kind': 'tac', 'strands': 24, 'labels': 'numbers'},
                 {'kind': 'mtp', 'strands': 12, 'polarity': 'A'}, {'kind': 'mtp', 'strands': 12, 'polarity': 'B'},
                 {'kind': 'mtp', 'strands': 24, 'polarity': 'A'}, {'kind': 'mtp', 'strands': 12, 'polarity': 'C'},
                 {'kind': 'opticalcon-duo'}, {'kind': 'opticalcon-quad'}):
        cable = _cable(pg, ft=200, **body)
        _link(pg, a['id'], 'p1', {'cable': cable})
        if body['kind'] != 'opticalcon-duo':
            _link(pg, b['id'], 'p1', {'cable': cable})
            _link(pg, b['id'], back, {'cable': None})
        lines = _agree(pg, 1)
        seen.add(str([t for line in lines[0] for _col, t in line]))
        for box in (a, b):
            _link(pg, box['id'], 'p1', {'cable': None})
    assert len(seen) == 8 and any("'2 Orange', '1 Blue'" in line for line in seen), seen
    _bidi(pg)
    (entry,) = _agree(pg, 1)
    assert [[c for c, _t in line] for line in entry] == [['name', 'input', 'cable', 'one'], ['input', 'cable', 'one']], entry
    assert errors == []


# The fiber of every data map as painted: its cells, the color squares, its
# words' sizes and the wall it goes with.
FIBER_JS = r"""(opts) => {
    const app = window.app;
    return app.planBinder(opts).map((p, i) => [p, i]).filter(([p]) => p.kind === 'data').map(([p, i]) => {
        const r = app.renderBinderPage(opts, i);
        const at = r.simple.strips.find(b => b.kind === 'fiber');
        const inside = (o) => at && o.y > at.y - 20 && o.y < at.y + at.h + 2 && o.x >= at.x - 1 && o.x < at.x + at.w;
        const ops = r.record.ops.filter(inside);
        return { title: p.sheetTitle, at, wall: r.simple.wall, beside: r.simple.beside,
                 da: app._bGeo({ w: r.record.width, h: r.record.height }, opts.titleBlock !== false).da,
                 squares: ops.filter(o => o.op === 'rect' && !o.stroke && Math.abs(o.w - at.size) < 0.1 && Math.abs(o.h - at.size) < 0.1).length,
                 texts: ops.filter(o => o.op === 'text').map(o => ({ text: o.text, x: o.x, size: o.size })) };
    });
}"""


def _columns(s, say):
    """What holds of every page's fiber: each column starts at one place (one
    in each half where two stand across), no cell runs into the next, every
    line breaks at the same columns, and every cell is painted where it
    says, at the one size."""
    at = s['at']
    halves = sorted({round(e['x'], 1) for e in at['entries']})
    starts, shapes = {}, set()
    for e in at['entries']:
        half = halves.index(round(e['x'], 1))
        parts = []
        for n, line in enumerate(e['lines']):
            cells = [c['col'] for c in line]
            assert cells == sorted(cells, key=COLS.index) and len(cells) == len(set(cells)), (e, say)
            for c in line:
                starts.setdefault((half, c['col']), set()).add(round(c['x'] - e['x'], 1))
                assert any(t['text'] == c['text'] and abs(t['x'] - c['x']) < (2 * at['size'] if c['col'] in ('one', 'two') else 1)
                           and abs(t['size'] - at['size']) < 0.1 for t in s['texts']), (c, say)
            parts.append(tuple(cells))
        shapes.add(tuple(parts))
    assert all(len(v) == 1 for v in starts.values()), (starts, say)
    # the same columns in both halves
    for half, col in starts:
        assert starts[(half, col)] == starts.get((0, col), starts[(half, col)]), (starts, say)
    wall, da = s['wall'], s['da']
    assert (at['x'] >= wall['x'] + wall['w']) if s['beside'] else (at['y'] >= wall['y'] + wall['h']), say
    assert at['x'] + at['w'] <= da['x'] + da['w'] + 0.5 and at['y'] + at['h'] <= da['y'] + da['h'] + 0.5, say
    return shapes


COLS = ['name', 'input', 'cable', 'one', 'two', 'ext']
PAGES = (('letter', False), ('letter', True), ('tabloid', False), ('tabloid', True))


@pytest.mark.parametrize('show', ['boxes', 'tall', 'square'])
def test_the_fiber_stands_in_columns(page, show):
    """The owner, 2026-12-16: "the fiber here is not uniform at the bottom so
    it is harder to read" - each box's line broke at a place of its own. Every
    box once, whole on one line where the sheet holds one, its backup beside
    it or right under it; the same columns down the page; a color square a
    strand; never under a table cell's size."""
    pg, errors = page
    _seed(pg, show)
    if show != 'boxes':
        # (the processor's loop: each box's ports end on the next one)
        pg.evaluate(CALL_JS, ['PUT', '{P}', {'redundancy': True}])
    _wire(pg)
    pairs = pg.evaluate("""() => {
        const app = window.app;
        const [b] = app._bSimpleFiber(app.project.layers[0]);
        return b.rows.map(r => r.map(e => e && e[0].name.text));
    }""")
    flat = [n for r in pairs for n in r if n]
    assert len(flat) == len(set(flat)) and all(r[0] and r[1] for r in pairs), pairs
    strands = pg.evaluate("""(names) => { const app = window.app; return app._fiberAllBoxes()
        .filter(({ box }) => names.includes(app._bBoxTitle(box)))
        .reduce((n, { box }) => n + app.fiberBoxLinks(box).reduce((m, l) => m + ((l.link && l.link.strands) || []).length, 0), 0); }""", flat)
    assert strands >= len(flat), strands
    for sheet, block in PAGES:
        (s,) = pg.evaluate(FIBER_JS, _opts(sheet=sheet, titleBlock=block, wiring=False, simpleMaps=True, cover=False))
        say = (show, sheet, block, s)
        _columns(s, say)
        at = s['at']
        assert s['squares'] == strands and 24 <= at['size'] <= 33, say
        # whole, under the wall: a line on its own always fits there
        assert not at['broken'] or s['beside'], say
        if not at['broken']:
            assert all(len(e['lines']) == 1 for e in at['entries']), say
        where = {e['lines'][0][0]['text']: (e['x'], e['y']) for e in at['entries']}
        assert sorted(where) == sorted(flat), say
        across = len({round(x, 1) for x, _y in where.values()}) > 1
        for main, back in pairs:
            (mx, my), (kx, ky) = where[main], where[back]
            if across:
                assert my == ky and mx < kx, say
            else:
                # right under it, no other box between
                assert mx == kx and not any(my < y < ky for _x, y in where.values()) and my < ky, say
    assert errors == []


def test_a_mixed_page_of_fiber_still_lines_up(page):
    """One box with no extension and a second input, the other on
    black-striped colors with a long name typed on it and a fan-out: the same
    columns down the page, a cell with nothing to say blank and nothing moved
    up into it, and the second input's line without the name. An extension
    with no length says so in its own column."""
    pg, errors = page
    pg.evaluate(SEED_JS, [[{'name': 'SQUARE', 'columns': 30, 'rows': 16, 'flowPattern': 'tl-h'}], False])
    pg.evaluate(CALL_JS, ['PUT', '{P}', {'backupUnit': {'name': 'MAIN BU'}}])
    a, b = pg.evaluate(BOXES_JS)[:2]
    back = next(k for k in a['keys'] if k.startswith('b'))
    tac = _cable(pg, kind='tac', strands=24, ft=300)
    two = _cable(pg, kind='tac', strands=12, ft=300)
    _link(pg, a['id'], 'p1', {'cable': tac, 'strands': [1, 2]})
    _link(pg, a['id'], back, {'cable': two, 'strands': [3, 4]})
    _link(pg, b['id'], 'p1', {'cable': tac, 'strands': [13, 14]})
    pg.evaluate(CALL_JS, ['PUT', '{P}/cvts/%s' % b['id'], {'name': 'STAGE LEFT UPSTAGE B'}])
    for ext, said in (({'kind': 'fanout', 'ft': 100}, "fan-out 100'"), ({'kind': 'fanout', 'ft': None}, 'fan-out, no length')):
        _link(pg, b['id'], 'p1', {'extension': ext})
        for sheet, block in PAGES:
            (s,) = pg.evaluate(FIBER_JS, _opts(sheet=sheet, titleBlock=block, wiring=False, simpleMaps=True, cover=False))
            say = (sheet, block, s)
            _columns(s, say)
            assert not s['at']['broken'], say
            rows = [{x['col']: x['text'] for x in line} for e in s['at']['entries'] for line in e['lines']]
            name = rows[2].pop('name')
            assert 'STAGE LEFT UPSTAGE B' in name, say
            assert rows == [{'name': a['title'], 'input': 'X1', 'cable': 'TAC A (TAC 24)', 'one': '2 Orange', 'two': '1 Blue'},
                            {'input': 'X2', 'cable': 'TAC B (TAC 12)', 'one': '4 Brown', 'two': '3 Green'},
                            {'input': 'X1', 'cable': 'TAC A (TAC 24)', 'one': '14 Orange/Black', 'two': '13 Blue/Black', 'ext': said}], say
    assert errors == []


def test_fiber_too_wide_for_its_room_breaks_at_the_same_columns(page):
    """A room no box's line fits: every line of every box breaks at the same
    columns, the two strands kept together, what follows set in alike; in a
    wider one nothing breaks."""
    pg, errors = page
    _seed(pg, 'square')
    pg.evaluate(CALL_JS, ['PUT', '{P}', {'redundancy': True}])
    _wire(pg)
    out = pg.evaluate("""() => {
        const app = window.app;
        const book = { measureCtx: document.createElement('canvas').getContext('2d') };
        const blocks = app._bSimpleFiber(app.project.layers[0]);
        const C = app._bFiberCols(book, blocks[0]);
        const lay = (w) => { const s = app._bStripLay(book, blocks, w), b = s.blocks[0];
            return { w, wide: b.w, broken: s.broken, entries: b.entries.map(e => e.lines.map(l => l.map(p => [p.col, p.x]))) }; };
        return { one: C.one, whole: lay(C.one), across: lay(2 * C.one + 60), tight: [0.9, 0.7, 0.5].map(k => lay(C.one * k)) };
    }""")
    assert not out['whole']['broken'] and all(len(e) == 1 for e in out['whole']['entries']), out['whole']
    assert not out['across']['broken'], out['across']
    for s in out['tight']:
        assert s['broken'] and s['wide'] <= s['w'] + 0.5, s
        assert len({str(e) for e in s['entries']}) == 1 and len(s['entries'][0]) > 1, s
        assert not any([c for c, _x in line][:1] == ['two'] for line in s['entries'][0]), s
        assert len({line[0][1] for line in s['entries'][0][1:]}) == 1 and s['entries'][0][1][0][1] > 0, s
    assert errors == []


def test_the_fiber_lines_print_large_and_at_one_size(page):
    """Read at arm's length: every data map of a set prints its fiber at one
    size, the largest that costs no wall more than two lines of it - a
    tower's page, with room to spare, at the wiring boxes' own - and the
    bars' totals the same way."""
    pg, errors = page
    pg.evaluate(SEED_JS, [[{'name': 'TOWER', 'columns': 4, 'rows': 20},
                           {'name': 'SQUARE', 'columns': 12, 'rows': 14, 'offset_x': 2000}], False])
    _wire(pg)
    pg.evaluate("""(bars) => {
        const l = window.app.project.layers[1];
        Object.assign(l, bars);
    }""", {'riggingBars': [2, 2, 2, 2, 2, 2], 'riggingBarStarts': [0, 2, 4, 6, 8, 10]})
    for sheet, block in (('letter', False), ('letter', True), ('tabloid', False), ('tabloid', True)):
        o = {'sheet': sheet, 'titleBlock': block, 'wiring': False, 'simpleMaps': True, 'cover': False}
        sheets = _drawings(_sheets(pg, **o))
        size = {kind: {b['size'] for s in sheets for b in s['strips'] if b['kind'] == kind} for kind in ('fiber', 'totals')}
        assert len(size['fiber']) == 1 and size['totals'] == {33}, (sheet, block, size)
        (z,) = size['fiber']
        pg.evaluate("() => { const a = window.app; a.__s = a._bStripSizes; a._bStripSizes = () => ({ data: 1, rigging: 1 }); }")
        try:
            least = {s['title']: s['wall']['h'] for s in _drawings(_sheets(pg, **o))}
        finally:
            pg.evaluate("() => { const a = window.app; delete a._bStripSizes; if (a._bStripSizes !== a.__s) a._bStripSizes = a.__s; delete a.__s; }")
        for s in sheets:
            if s['strips']:
                assert s['wall']['h'] >= least[s['title']] - 70 * z / 24 - 1, (sheet, block, s['title'], s['wall'], least)
        if sheet == 'tabloid':
            assert z == 33, (sheet, block, z)
    assert errors == []


def test_two_screens_on_one_box_each_list_it_and_a_group_lists_it_once(page):
    """Two walls whose ports share a breakout box: each one's data map lists
    it; printed as one group, the box is there once."""
    pg, errors = page
    walls = [{'name': 'WALL-L', 'columns': 4, 'rows': 6}, {'name': 'WALL-R', 'columns': 4, 'rows': 6, 'offset_x': 512}]
    pg.evaluate(SEED_JS, [walls, True])
    boxes = pg.evaluate(BOXES_JS)
    tac = _cable(pg, kind='tac', strands=12, ft=300)
    _link(pg, boxes[0]['id'], 'p1', {'cable': tac, 'strands': [1, 2]})
    line = [boxes[0]['title'] + ' | X1 | TAC A (TAC 12) | 2 Orange | 1 Blue']
    got = {k: v for k, v in _strips(pg).items() if ' DATA ' in k}
    assert len(got) == 2 and all(v == [line] for v in got.values()), got
    pg.evaluate("""async () => {
        const app = window.app, g = app.project.groups[0];
        g.routeDataAsOne = true;
        g.nameDisplayByView = { ...(g.nameDisplayByView || {}), 'data-flow': 'group', data: 'group' };
    }""")
    got = {k: v for k, v in _strips(pg).items() if ' DATA ' in k}
    assert list(got.values()) == [[line]], got
    assert errors == []


def _bidi(pg):
    """A wall on two BiDi boxes, their inputs on one opticalCON."""
    ids = pg.evaluate(OPTICALCON_JS)
    pg.evaluate("""async (pid) => {
        const app = window.app;
        const card = app._processorsResolved.find(p => p.id === pid).slots[0].card.id;
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                                     {layerId: String(app.project.layers[0].id), cardId: card});
        await app.refreshProcessors();
        await app.refreshPortAssignment();
    }""", ids['pid'])
    return ids


def test_a_bidi_box_lists_its_one_strand(page):
    """Two BiDi boxes on one opticalCON: each input takes one strand, and the
    map lists every input of the box that feeds the screen."""
    pg, errors = page
    ids = _bidi(pg)
    (lines,) = _strips(pg)['W1 · DATA · FRONT VIEW']
    said = [c for line in lines for c in line.split(' | ')]
    asked = pg.evaluate("(id) => window.app.fiberBoxLinks(window.app.fiberBoxById(id)).map(l => l.link ? l.link.strands.length : 0)", ids['pa'])
    assert asked[:2] == [1, 1], asked
    assert said[0] == pg.evaluate('(id) => window.app._bBoxTitle(window.app.fiberBoxById(id))', ids['pa']), lines
    assert 'QUAD' in lines[0].upper() and [len(line.split(' | ')) for line in lines] == [4, 3], lines
    assert errors == []


# ── the notes that warn ───────────────────────────────────────────────────

def test_the_notes_that_warn_print_on_the_power_drawings(page):
    """Circuits over their limit, and a wall that cannot fit one circuit: the
    sentence stands on the power drawing, map and wiring, since no table and
    no FACTS sheet says it; the data drawings do not carry it. A wall with no
    circuit prints its map with the note, whatever is checked."""
    pg, errors = page
    _seed(pg, 'plain')

    def notes(**kw):
        return {s['title']: [x for b in s['strips'] if b['kind'] == 'notes' for x in b['texts']]
                for s in _drawings(_sheets(pg, cover=False, **kw))}
    assert all(v == [] for v in notes(simpleMaps=True).values())
    over = """(on) => {
        const app = window.app, l = app.project.layers[0];
        if (on) { app.__was = app._bCircuitOver; app._bCircuitOver = () => true; }
        else { delete app._bCircuitOver; if (app._bCircuitOver !== app.__was) app._bCircuitOver = app.__was; delete app.__was; }
        return app.screenCircuits(l).length;
    }"""
    n = pg.evaluate(over, True)
    try:
        got = notes(simpleMaps=True)
    finally:
        pg.evaluate(over, False)
    for title, said in got.items():
        if ' POWER ' in title or ' POWER WIRING ' in title:
            assert len(said) == 1 and said[0].startswith('Over: %d circuit' % n) and 'over 16 A' in said[0], got
        else:
            assert said == [], got
    pg.evaluate("() => { const l = window.app.project.layers[0]; window.__w = l.panelWatts; l.panelWatts = 9000; window.app._circuitTailCache = null; }")
    try:
        for kw in ({'wiring': True, 'simpleMaps': False}, {'wiring': False, 'simpleMaps': True}, {'wiring': True, 'simpleMaps': True}):
            got = {k: v for k, v in notes(**kw).items() if 'POWER' in k}
            assert list(got) == ['PLAIN · POWER · FRONT VIEW'], (kw, got)
            assert got['PLAIN · POWER · FRONT VIEW'][0].startswith('Cannot fit a circuit: 9,000 W panels'), got
    finally:
        pg.evaluate("() => { window.app.project.layers[0].panelWatts = window.__w; window.app._circuitTailCache = null; }")
    assert errors == []


# Everything a simple sheet puts down round its wall, as boxes: each ruler
# number, the lines that go with the drawing, each device's box, each disc and cable tag,
# the labels hanging past a map's wall, the stage line's two words, the view
# bubble, the runs' segments and the wall - of every drawing in the set, or
# of sheet `i` alone. (The set is planned once for all of them.)
INK_JS = r"""([opts, only]) => {
  const app = window.app;
  const dry = app._binderDryBook(opts);
  const plan = dry.pages.map(p => app._bPlanEntry(dry, p));
  app._binderDryBook = () => dry;
  const sheet = (i) => {
    const r = app.renderBinderPage(opts, i);
    const s = r.simple || {};
    const half = r.wiring && r.wiring.halves && r.wiring.halves[0];
    const da = app._bGeo({ w: r.record.width, h: r.record.height }, opts.titleBlock !== false).da;
    const out = [];
    const put = (kind, what, b) => { if (b && b.w >= 0 && b.h >= 0) out.push({ kind, what, x: b.x, y: b.y, w: b.w, h: b.h }); };
    for (const k of r.rulers) put('ruler', k.text, k);
    for (const t of s.strips || []) put('lines', t.kind, t);
    if (s.wall) put('wall', '', s.wall);
    for (const b of (half && half.blocks) || []) {
        put('box', b.title, b);
        for (const f of b.feeds || []) put('box', f.lines.join(' '), f);
    }
    // (a power map's breakout box tags, where the bitmap put them

    // - one fed at a run's end stands on its panel, as a cable tag does)
    const w = s.wall;
    const inside = (t) => w && t.x >= w.x - 1 && t.y >= w.y - 1 && t.x + t.w <= w.x + w.w + 1 && t.y + t.h <= w.y + w.h + 1;
    for (const t of (s.drew === 'map' && r.boxTags) || []) put(inside(t) ? 'tag' : 'box tag', t.text, t);
    for (const d of (half && half.discs) || []) put('disc', d.text, { x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r });
    for (const t of (half && half.tagsOnTop) || []) put('tag', t.text, t);
    for (const t of s.astride || []) put('tag', 'astride', t);
    for (const q of (half && half.runs) || []) {
        for (let k = 1; k < q.points.length; k++) {
            const [a, b] = [q.points[k - 1], q.points[k]];
            put('run', q.from, { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
        }
    }
    if (r.stage) for (const k of ['left', 'right']) {
        const t = r.stage[k];
        put('stage', t.text, { x: t.x0, y: t.y0, w: t.x1 - t.x0, h: t.y1 - t.y0 });
    }
    if (r.bubble) put('bubble', r.bubble.name, { x: r.bubble.x - r.bubble.r, y: r.bubble.y - r.bubble.r, w: 2 * r.bubble.r, h: 2 * r.bubble.r });
    if (r.bubble && r.bubble.right) put('words', r.bubble.right.text, r.bubble.right);
    return { title: plan[i].sheetTitle, ink: out, da, w: r.record.width, h: r.record.height };
  };
  try {
    return only != null ? sheet(only) : plan.map((p, i) => [p, i]).filter(([p]) => p.layout === 'simple').map(([, i]) => sheet(i));
  } finally { delete app._binderDryBook; }
}"""

# What may never meet what. (A run ends on a box's socket and a disc, and
# crosses a ruler number on a white pad laid for it; tags and discs stand on
# the wall.)
APART = {
    'box tag': ('ruler', 'wall', 'lines', 'stage', 'bubble', 'box tag'),
    'ruler': ('lines', 'wall', 'box', 'disc', 'tag', 'stage', 'bubble'),
    'lines': ('wall', 'box', 'disc', 'tag', 'stage', 'bubble', 'run'),
    'box': ('wall', 'disc', 'tag', 'stage', 'bubble'),
    'stage': ('wall', 'disc', 'tag', 'bubble', 'run'),
    'bubble': ('wall', 'disc', 'tag', 'run'),
    'words': ('wall', 'box', 'disc', 'tag', 'run', 'stage', 'lines', 'ruler', 'bubble'),
}


def meetings(sheet, hair=0.75):
    """Every two things on a sheet that may not touch and do, and every
    one past the drawing area's edge."""
    bad = []
    ink = sheet['ink']
    for i, a in enumerate(ink):
        for j, b in enumerate(ink):
            if i == j or b['kind'] not in APART.get(a['kind'], ()):
                continue
            if (min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x']) > hair
                    and min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y']) > hair):
                bad.append('%s %s / %s %s' % (a['kind'], a['what'], b['kind'], b['what']))
        if a['kind'] in ('box', 'lines') and any(b['kind'] == a['kind'] and min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x']) > hair
                                                 and min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y']) > hair for b in ink[i + 1:]):
            bad.append('two of %s' % a['kind'])
        da = sheet['da']
        if (a['x'] < da['x'] - 3 or a['y'] < da['y'] - 3 or a['x'] + a['w'] > da['x'] + da['w'] + 3
                or a['y'] + a['h'] > da['y'] + da['h'] + 3):
            bad.append('%s %s past the drawing area' % (a['kind'], a['what']))
    return bad


@pytest.mark.parametrize('show', ['seam', 'square', 'tall', 'boxes'])
def test_nothing_on_a_simple_sheet_touches_anything_else(page, show):
    """The rulers' numbers, the fiber and the notes, the boxes, the discs and
    tags, the stage line and the bubble never overlap, and none runs off the drawing
    area: the title block on and off, letter and tabloid, maps and wiring -
    with a circuit shared across a group's seam among them, whose label and
    tag hang past the wall and push the row ruler out with them (it stood on
    what was beside the wall); and every breakout box on fiber."""
    pg, errors = page
    if show == 'seam':
        pg.evaluate(SEAM_JS)
        pg.wait_for_timeout(300)
    else:
        _seed(pg, show)
        _wire(pg)
    bad, seen, hung, fed = [], 0, 0, 0
    for sheet, block in [(a, b) for a in ('letter', 'tabloid') for b in (True, False)]:
        for s in pg.evaluate(INK_JS, [_opts(sheet=sheet, titleBlock=block, simpleMaps=True, cover=False), None]):
            seen += 1
            fed += any(b['kind'] == 'lines' for b in s['ink'])
            walls = [b for b in s['ink'] if b['kind'] == 'wall']
            assert walls and any(b['kind'] == 'ruler' for b in s['ink']), s['title']
            hung += any(b['kind'] in ('disc', 'tag') and (b['x'] < walls[0]['x'] - 3
                        or b['x'] + b['w'] > walls[0]['x'] + walls[0]['w'] + 3) for b in s['ink'])
            bad += ['%s %s %s: %s' % (sheet, 'block' if block else 'no block', s['title'], m) for m in meetings(s)]
    assert seen and (hung or show != 'seam') and (fed or show == 'seam'), (seen, hung, fed)
    assert not bad, '%d\n%s' % (len(bad), '\n'.join(bad[:40]))
    assert errors == []


# ── the rulers and the breakout boxes' tags ───────────────────────────────

# The breakout boxes named, put on free circuits of the first distro: each
# [box, output, circuit], or [box, the box before it] on its chain.
FEED_JS = """(feeds) => {
    const app = window.app, d = app.getDistros()[0];
    const ids = app._fiberAllBoxes().map(x => x.box.id);
    feeds.forEach(([i, a, b], k) => app.setBoxPower(ids[i], b == null ? { kind: 'chain', from: ids[a] }
        : { kind: 'distro', distroId: d.id, number: a, tail: b }));
    return ids.map(id => app.boxPowerTitle(app.boxPowerBoxes().find(b => b.box.id === id).box));
}"""


# The second screen's ports onto the processor's second box, last first (a
# socket one of its own holds is free by then).
OWN_BOX_JS = """async () => {
    const app = window.app;
    const card = app._processorsResolved[0].slots[0].card.id;
    const l = app.project.layers[1];
    const ports = app._assignment.screens.find(s => String(s.layerId) === String(l.id)).ports;
    for (const p of ports.slice().reverse()) {
        await app._assignmentRequest('/api/port-assignments/place', 'POST',
            { layerId: String(l.id), index: p.index, cardId: card, port: 10 + p.number });
    }
    await app.refreshPortAssignment();
    await app.refreshProcessors();
}"""


@pytest.mark.parametrize('view', ['front', 'rear'])
@pytest.mark.parametrize('mode', ['simple', 'full'])
def test_the_rulers_stand_by_the_wall_under_the_box_tags(page, mode, view):
    """The owner, 2026-12-16: "the hash numbering of the panels should be
    under the XD marking not above it at the top". The column ruler's line,
    ticks and numbers stand directly on the wall's top edge and the row
    ruler's by its left one, as on a data map; the breakout boxes' tags
    stand past them, touching none, front and rear, a wall of one screen
    and a group's numbered straight through."""
    pg, errors = page
    for sheet, block, pair in (('letter', False, False), ('letter', True, False), ('tabloid', False, False), ('tabloid', False, True)):
        if pair:
            pg.evaluate(SEED_JS, [[{'name': 'WALL-L', 'columns': 6, 'rows': 6}, {'name': 'WALL-R', 'columns': 4, 'rows': 6,
                                                                                'offset_x': 768}], True])
            pg.evaluate("""() => { const g = window.app.project.groups[0]; g.routePowerAsOne = g.routeDataAsOne = true;
                g.nameDisplayByView = { ...(g.nameDisplayByView || {}), power: 'group', 'data-flow': 'group' }; }""")
        else:
            _seed(pg, 'plain')
        pg.evaluate(FEED_JS, [[0, 1, 5], [1, 1, 6]])
        for s in pg.evaluate("""([opts]) => {
            const app = window.app;
            return app.planBinder(opts).map((p, i) => [p, i]).filter(([p]) => ['power', 'data'].includes(p.kind)).map(([p, i]) => {
                const r = app.renderBinderPage(opts, i);
                return { title: p.sheetTitle, kind: p.kind, wall: r.map, rulers: r.rulers, tags: r.boxTags, lines: r.boxLines };
            });
        }""", [_opts(mode=mode, view=view, sheet=sheet, titleBlock=block, simpleMaps=True, cover=False)]):
            say = (mode, view, sheet, block, s)
            wall = s['wall']
            over = [k for k in s['rulers'] if k['y'] + k['h'] <= wall['y'] and k['x'] > wall['x'] - 5]
            side = [k for k in s['rulers'] if k not in over]
            assert over and side, say
            assert all(0 <= (wall['y'] - 30) - (k['y'] + k['h']) < 6 for k in over), say
            assert all(0 <= (wall['x'] - 20) - (k['x'] + k['w']) < 6 for k in side), say
            assert bool(s['tags']) == (s['kind'] == 'power'), say
            for t in s['tags']:
                assert t['y'] + t['h'] <= min(k['y'] for k in over), (t, say)
            # (and no line from one down to the wall strikes a number)
            for q in s['lines']:
                assert not any(k['x'] - 1 < q['x'] + q['w'] and q['x'] < k['x'] + k['w'] + 1
                               and k['y'] < q['y'] + q['h'] and q['y'] < k['y'] + k['h'] for k in over), (q, say)
            assert bool(s['lines']) == (s['kind'] == 'power'), say
    assert errors == []


# A member's own power sheet close up: along each line its breakout boxes run
# by the wall's edge, how much of it is painted in their color; and what other
# ink stands just past the wall's sides and its foot.
MEMBER_JS = r"""([opts, name]) => {
    const app = window.app;
    const plan = app.planBinder(opts), i = plan.findIndex(p => p.kind === 'power' && p.subject === name);
    if (i < 0) return { plan: plan.map(p => [p.kind, p.subject, p.sheetTitle]) };
    const r = app.renderBinderPage(opts, i);
    const c = r.canvas, k = c.width / r.record.width, g = c.getContext('2d');
    const at = (x, y) => Array.from(g.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data);
    const teal = ([R, G, B], k = 50) => G > R + k && B > R + k * 0.8;
    const spans = r.boxSpans.map(s => {
        const wide = s.w >= s.h, n = 200;
        let on = 0, bad = null;
        for (let q = 0; q < n; q++) {
            const t = (q + 0.5) / n, p = wide ? [s.x + t * s.w, s.y + s.h / 2] : [s.x + s.w / 2, s.y + t * s.h];
            if (teal(at(...p))) on++; else bad = bad == null ? t : bad;
        }
        return { ...s, wide, painted: on / n, bad };
    });
    const w = r.map, rows = 6, ink = [];
    for (const side of [-1, 1]) {
        for (let q = 2; q < rows; q++) {
            const x = side < 0 ? w.x - 4 : w.x + w.w + 4, y = w.y + w.h * q / rows + 7;
            if (!teal(at(x, y), 12) && at(x, y).slice(0, 3).some(v => v < 235)) ink.push([side, q, at(x, y)]);
        }
    }
    const under = at(w.x + w.w * 0.37, w.y + w.h + 4);
    if (!teal(under, 12) && under.slice(0, 3).some(v => v < 235)) ink.push(['under', under]);
    return { spans, ink, wall: w, tags: r.boxTags.map(t => t.text) };
}"""


@pytest.mark.parametrize('view', ['front', 'rear'])
@pytest.mark.parametrize('shape', ['beside', 'stacked', 'three'])
def test_a_members_own_sheet_keeps_its_box_lines_whole_next_to_the_other(page, shape, view):
    """A group printed by screens: each member's sheet cuts the other one's
    wall off its map, and cut 24 units into its own room with it, so the line
    its breakout box runs along the wall's edge stopped short next to the
    seam. It is painted from end to end on every member's sheet - side by
    side, one over the other, and between two others, where the line stands
    at the wall's side - and nothing of another member is left."""
    pg, errors = page
    step = {'offset_x': 8 * 256} if shape == 'beside' else {'offset_y': 6 * 256}
    n = 3 if shape == 'three' else 2
    wall = {'columns': 8, 'rows': 6, 'cabinet_width': 256, 'cabinet_height': 256, 'panelWatts': 80,
            'flowPattern': 'tl-h', 'powerFlowPattern': 'tl-h'}
    names = ['WALL-A', 'WALL-B', 'WALL-C'][:n]
    pg.evaluate(SEED_JS, [[{'name': name, **wall, **{k: i * v for k, v in step.items()}} for i, name in enumerate(names)], True])
    # circuits across the seams, a sheet a member; each of the first two
    # walls' ports on a box of its own, each box on a free circuit
    pg.evaluate("""async () => {
        const app = window.app, g = app.project.groups[0];
        g.layer_ids = app.project.layers.map(l => l.id);
        app.project.layers.forEach(l => { l.group_id = g.id; });
        g.routePowerAsOne = true;
        g.nameDisplayByView = { ...(g.nameDisplayByView || {}), power: 'screens' };
    }""")
    pg.evaluate(OWN_BOX_JS)
    pg.evaluate(FEED_JS, [[0, 1, 5], [1, 1, 6]])
    seen = []
    for mode, sheet in (('simple', 'letter'), ('simple', 'tabloid'), ('full', 'tabloid')):
        for name in names[:2]:
            out = pg.evaluate(MEMBER_JS, [_opts(mode=mode, sheet=sheet, view=view, simpleMaps=True, cover=False), name])
            say = (shape, view, mode, sheet, name, out)
            assert out.get('spans') and out['tags'], say
            for s in out['spans']:
                seen.append(s['wide'])
                assert s['painted'] > 0.985, say
            assert out['ink'] == [], say
    assert len(seen) >= 6 and (False in seen) == (shape == 'three'), seen
    assert errors == []


@pytest.mark.parametrize('mode', ['simple', 'full'])
def test_a_circuit_that_powers_only_a_breakout_box_is_wired_to_it(page, mode):
    """A multi's circuit with nothing on it but a breakout box printed as an
    unused disc, and the box was not on the sheet. Its disc is filled in the
    multi's color, a short wire runs to a small box by the multi's own with
    the breakout box's name - a chain's in order - and its cable where one is
    typed; no wire crosses the wall, and the wall is all but the size it was."""
    pg, errors = page
    _seed(pg, 'plain')
    title = 'PLAIN · POWER WIRING · FRONT VIEW'
    look = """([opts, title]) => {
        const app = window.app;
        const i = app.planBinder(opts).findIndex(p => p.sheetTitle === title);
        const r = app.renderBinderPage(opts, i), h = r.wiring.halves[0];
        return { blocks: h.blocks, wall: h.map, runs: h.runs.length, texts: r.texts };
    }"""
    for sheet in ('letter', 'tabloid'):
        _seed(pg, 'plain')
        before = pg.evaluate(look, [_opts(mode=mode, sheet=sheet), title])
        names = pg.evaluate(FEED_JS, [[0, 1, 6], [1, 0, None], [2, 1, 5]])
        pg.evaluate("() => { const a = window.app; a.setBoxPowerCable(a._fiberAllBoxes()[2].box.id, { ft: 25 }); }")
        out = pg.evaluate(look, [_opts(mode=mode, sheet=sheet), title])
        say = (mode, sheet, out['blocks'])
        (multi,) = [b for b in out['blocks'] if b['feeds']]
        assert [f['lines'] for f in sorted(multi['feeds'], key=lambda f: -f['socket'])] == [names[:2], [names[2], "25' TRUE1"]], say
        wall = out['wall']
        sockets = {s['n']: s for s in multi['sockets']}
        for f in multi['feeds']:
            s = sockets[f['socket']]
            assert s['state'] == 'feed' and s['fill'] == multi['hue'] == s['rim'], say
            # the wire: off its own disc, onto the small box, never on the wall
            (x0, y0), (x1, y1) = f['points'][0], f['points'][-1]
            assert abs(abs(y0 - s['y']) + abs(x0 - s['x']) - s['r']) < 0.5, say
            assert f['x'] - 0.5 <= x1 <= f['x'] + f['w'] + 0.5 and f['y'] - 0.5 <= y1 <= f['y'] + f['h'] + 0.5, say
            for x, y in f['points']:
                assert not (wall['x'] < x < wall['x'] + wall['w'] and wall['y'] < y < wall['y'] + wall['h']), say
            reach = abs(f['x'] + f['w'] / 2 - multi['x'] - multi['w'] / 2) - (f['w'] + multi['w']) / 2
            assert reach < 40, say
        assert all(s['state'] != 'free' for n, s in sockets.items() if n in (5, 6)), say
        assert out['runs'] == before['runs'] and wall['w'] >= 0.96 * before['wall']['w'], (say, before['wall'], wall)
    assert errors == []


# ── maps and wiring ───────────────────────────────────────────────────────

def test_maps_wiring_or_both_and_nothing_after(page):
    """Simple with Maps, with Wiring and with both: each side prints the
    drawings asked for, the map first, and nothing after them; neither box
    on prints the maps. Full prints its maps whatever Maps says, and keeps
    its tables."""
    pg, errors = page
    _seed(pg, 'square')
    names = {'map': ['SQUARE · POWER · FRONT VIEW', 'SQUARE · DATA · FRONT VIEW'],
             'wiring': ['SQUARE · POWER WIRING · FRONT VIEW', 'SQUARE · DATA WIRING · FRONT VIEW']}
    for wiring, maps in ((True, False), (False, True), (True, True), (False, False)):
        sheets = _sheets(pg, wiring=wiring, simpleMaps=maps)
        want = []
        for i in (0, 1):
            if maps or not wiring:
                want.append((names['map'][i], 'map'))
            if wiring:
                want.append((names['wiring'][i], 'wiring'))
        assert [(s['title'], s['drew']) for s in _drawings(sheets)] == want, [s['title'] for s in sheets]
        assert [s['title'] for s in sheets if s['kind'] not in ('overview', 'contents')] == [w for w, _d in want], \
            [s['title'] for s in sheets]
    full = [pg.evaluate("(o) => window.app.planBinder(o).map(p => p.sheetTitle)", _opts(mode='full', simpleMaps=m))
            for m in (True, False)]
    assert full[0] == full[1] and names['map'][0] in full[0] and names['wiring'][0] in full[0], full
    heads = {x['t'] for s in _sheets(pg, mode='full') for x in s['texts']}
    assert {'CIRCUITS', 'PORTS', 'CABLES THIS SCREEN'} <= heads, heads
    assert errors == []


DIALOG_JS = """() => {
    const on = (id) => document.getElementById(id).checked;
    const shown = (id) => document.getElementById(id).offsetParent !== null;
    const o = window.app.readBinderOptions();
    return { maps: on('export-binder-simpleMaps'), wiring: on('export-binder-wiring'),
             mapsShown: shown('export-binder-simpleMaps-label'), factsShown: shown('export-binder-facts-label'),
             mode: o.mode, opts: [o.simpleMaps, o.wiring] };
}"""


def test_the_dialog_keeps_one_of_maps_and_wiring_checked(page):
    """The Maps box stands beside Wiring in Simple alone, as Facts does in
    Full; there one of the two is always checked - unchecking the last one
    checks the other - and the tooltips say so."""
    pg, errors = page
    _seed(pg, 'plain')
    pg.evaluate("() => { delete window.app.project.binder; window.app.openExportModal('binder'); }")
    pg.wait_for_timeout(200)
    first = pg.evaluate(DIALOG_JS)
    assert first['mode'] == 'full' and first['factsShown'] and not first['mapsShown'], first
    assert first['maps'] and first['wiring'], first
    pg.locator('#export-binder-mode-simple').check()
    both = pg.evaluate(DIALOG_JS)
    assert both['mapsShown'] and not both['factsShown'] and both['opts'] == [True, True], both
    pg.locator('#export-binder-wiring').uncheck()
    assert pg.evaluate(DIALOG_JS)['opts'] == [True, False]
    pg.locator('#export-binder-simpleMaps').click()
    assert pg.evaluate(DIALOG_JS)['opts'] == [False, True], 'the last box off leaves the other on'
    pg.locator('#export-binder-wiring').click()
    assert pg.evaluate(DIALOG_JS)['opts'] == [True, False]
    pg.locator('#export-binder-simpleMaps').click()
    # in Full, Wiring can be off alone; back in Simple something prints
    pg.locator('#export-binder-mode-full').check()
    pg.locator('#export-binder-wiring').uncheck()
    assert pg.evaluate(DIALOG_JS)['opts'] == [False, False]
    pg.locator('#export-binder-mode-simple').check()
    assert pg.evaluate(DIALOG_JS)['opts'] == [True, False]
    tips = pg.evaluate("""() => ['export-binder-simpleMaps-label', 'export-binder-wiring-label', 'export-binder-mode-simple-label']
        .map(id => document.getElementById(id).getAttribute('data-tooltip'))""")
    assert 'unchecking the last one checks the other' in tips[0] and 'unchecking the last one checks the other' in tips[1], tips
    assert 'Maps and Wiring under Sheets' in tips[2] and 'No tables' in tips[2], tips
    assert not any(ch in ''.join(tips) for ch in '–—'), tips
    pg.locator('#export-cancel').click()
    assert errors == []


def test_maps_and_wiring_are_kept_with_the_show(page):
    """Saved with the show's other sheet boxes and read back. A show saved
    before the Maps box opens as it printed: Wiring on was the wiring
    drawings alone, Wiring off the maps alone. A show with nothing saved
    opens on the Binder preferences, both on as shipped."""
    pg, errors = page
    out = pg.evaluate("""() => {
        const app = window.app;
        const of = (o) => { const c = app._binderStoredChoices(app._binderChoicesOf({ sides: {}, ...o })); return [c.simpleMaps, c.wiring]; };
        const old = (o) => { const c = app._binderStoredChoices(o); return [c.simpleMaps, c.wiring]; };
        const was = app.getPreferences;
        const prefs = (p) => { app.getPreferences = () => p; const b = app.project.binder; delete app.project.binder;
            const c = app.binderChoices(); if (b) app.project.binder = b; return [c.simpleMaps, c.wiring]; };
        const res = { both: of({ simpleMaps: true, wiring: true }), maps: of({ simpleMaps: true, wiring: false }),
                      wiring: of({ simpleMaps: false, wiring: true }),
                      oldOn: old({ mode: 'simple', wiring: true }), oldOff: old({ mode: 'simple', wiring: false }),
                      oldNone: old({ mode: 'simple' }) };
        try {
            res.shipped = prefs({});
            res.off = prefs({ binderSimpleMaps: false });
        } finally { delete app.getPreferences; if (app.getPreferences !== was) app.getPreferences = was; }
        return res;
    }""")
    assert out == {'both': [True, True], 'maps': [True, False], 'wiring': [False, True],
                   'oldOn': [False, True], 'oldOff': [True, False], 'oldNone': [False, True],
                   'shipped': [True, True], 'off': [False, True]}, out
    assert errors == []


# ── the overview, the discs ───────────────────────────────────────────────

def test_a_groups_name_plate_stands_whole_over_the_seam(page):
    """The Overview draws each screen's outline over the map, and a group's
    one name plate stood under the line between its two screens. The plates
    are laid after the outlines, in the middle of the wall."""
    pg, errors = page
    pg.evaluate(SEED_JS, [[{'name': 'WALL-L', 'columns': 9, 'rows': 8},
                           {'name': 'WALL-R', 'columns': 9, 'rows': 8, 'offset_x': 9 * 128}], True])
    out = pg.evaluate("""(opts) => {
        const app = window.app;
        const r = app.renderBinderPage(opts, 0);
        const ops = r.record.ops;
        const last = ops.reduce((m, o, i) => (o.op === 'rect' && o.stroke || o.op === 'line' ? i : m), -1);
        const img = ops.map((o, i) => [o, i]).filter(([o]) => o.op === 'image').map(([o, i]) => ({ x: o.x, y: o.y, w: o.w, h: o.h, i }));
        return { last, img, plates: r.plates, screens: r.map.screens, names: r.mapTexts };
    }""", _opts(rigging=False))
    assert 'PAIR' in out['names'], out['names']
    assert len(out['plates']) == 1, out['plates']
    plate, (a, b) = out['plates'][0], out['screens']
    laid = out['img'][-1]
    assert abs(laid['x'] - plate['x']) < 0.1 and laid['w'] < 0.5 * a['w'], (laid, plate)
    outline = [i['i'] for i in out['img'][:-1]]
    assert outline and laid['i'] > max(outline), out['img']
    seam = b['x']
    assert plate['x'] < seam - 5 and plate['x'] + plate['w'] > seam + 5, (plate, seam)
    mid = (a['x'] + b['x'] + b['w']) / 2
    assert abs(plate['x'] + plate['w'] / 2 - mid) < 4, (plate, mid)
    assert errors == []


def _lum(hex_):
    v = [int(hex_.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    v = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def _contrast(a, b):
    x, y = _lum(a), _lum(b)
    return (max(x, y) + 0.05) / (min(x, y) + 0.05)


# Each numbered socket in use on a wiring drawing: its fill, the color of the
# number printed at its middle, its end.
DISCS_JS = r"""([opts, title, colors]) => {
    const app = window.app;
    const l = app.project.layers[0];
    const keep = {};
    for (const [k, v] of Object.entries(colors || {})) { keep[k] = l[k]; l[k] = v; }
    try {
        const i = app.planBinder(opts).findIndex(p => p.sheetTitle === title);
        const r = app.renderBinderPage(opts, i);
        const texts = r.record.ops.filter(o => o.op === 'text');
        return r.wiring.halves[0].blocks.flatMap(b => b.sockets.map(s => {
            const t = texts.find(o => o.text === String(s.n) && Math.abs(o.x - s.x) < 0.5 && Math.abs(o.y - s.y) < s.r);
            return { state: s.state, fill: s.fill, ink: t ? t.color || t.fill : null };
        }));
    } finally { for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete l[k]; else l[k] = v; } }
}"""


@pytest.mark.parametrize('mode', ['simple', 'full'])
def test_box_numbers_read_on_their_discs(page, mode):
    """A port's number in its breakout box takes the text color its end wears
    on the wall, Primary and Backup alike; one that does not stand out 3 to 1
    on its disc falls to black or white, whichever reads better; a power
    breakout's stay white on today's colors; unused discs stay gray; and on
    the printer page each reads too."""
    pg, errors = page
    _seed(pg, 'boxes')
    title = 'WIDE · DATA WIRING · FRONT VIEW'
    o = _opts(mode=mode)

    def inks(colors, **kw):
        got = pg.evaluate(DISCS_JS, [{**o, **kw}, title, colors])
        out = {}
        for s in got:
            assert s['ink'], s
            out.setdefault(s['state'], set()).add((s['fill'].lower(), s['ink'].lower()))
        assert all(len(v) == 1 for v in out.values()), out
        return {k: next(iter(v)) for k, v in out.items()}

    shipped = inks({'primaryColor': '#00FF00', 'primaryTextColor': '#000000', 'backupColor': '#FF0000', 'backupTextColor': '#FFFFFF'})
    assert shipped['primary'] == ('#00ff00', '#000000') and shipped['return'] == ('#ff0000', '#ffffff'), shipped
    assert shipped['free'] == ('#ffffff', '#999999'), shipped
    mine = inks({'primaryColor': '#FFFF00', 'primaryTextColor': '#0000AA', 'backupColor': '#202060', 'backupTextColor': '#FFE680'})
    assert mine['primary'] == ('#ffff00', '#0000aa') and mine['return'] == ('#202060', '#ffe680'), mine
    # white asked for on a light fill, black on a dark one
    net = inks({'primaryColor': '#00FF00', 'primaryTextColor': '#FFFFFF', 'backupColor': '#101040', 'backupTextColor': '#000000'})
    assert net['primary'] == ('#00ff00', '#000000') and net['return'] == ('#101040', '#ffffff'), net
    press = inks({}, palette='printer')
    for fill, ink in (press['primary'], press['return']):
        assert _contrast(fill, ink) >= 3, press
    power = pg.evaluate(DISCS_JS, [o, 'WIDE · POWER WIRING · FRONT VIEW', {}])
    used = [(s['fill'], s['ink']) for s in power if s['state'] == 'power']
    assert used and all(ink.lower() == '#ffffff' and _contrast(fill, ink) >= 3 for fill, ink in used), used
    assert errors == []


def test_the_fiber_drawing_reaches_across_its_sheet(page):
    """The Fiber page's drawing spreads its columns to the sheet's width
    where its height is what holds its size."""
    pg, errors = page
    _seed(pg, 'boxes')
    for sheet in ('letter', 'tabloid'):
        out = pg.evaluate("""(opts) => {
            const app = window.app;
            const i = app.planBinder(opts).findIndex(p => p.kind === 'fiber');
            const r = app.renderBinderPage(opts, i);
            const da = app._bGeo({ w: r.record.width, h: r.record.height }, false).da;
            return { right: Math.max(...r.record.ops.filter(o => o.op === 'rect').filter(o => o.w < r.record.width - 1)
                         .map(o => o.x + o.w)), da };
        }""", _opts(sheet=sheet, fiber=True))
        da = out['da']
        assert da['x'] + da['w'] + 3 >= out['right'] >= da['x'] + 0.93 * da['w'], (sheet, out)
    assert errors == []

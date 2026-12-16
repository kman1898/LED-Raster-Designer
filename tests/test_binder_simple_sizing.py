"""The Simple binder's sheets: the drawing first (owner, 2026-12-15).

A 12 x 14 wall printed 1.8 in wide on a letter sheet because its tables were
squeezed under it and still ran on ("this is all screwed up sizing wise"); a
25 x 14 one printed 7.7 in wide on a 17 in sheet though its tables all fit
("the grouped screen is still too small"). What holds now:

  * A DRAWING HAS THE SHEET TO ITSELF where that makes its wall 15 percent
    wider than with its tables on it; all its tables then follow on the next
    sheet. Only tables that cost the wall less than that stand with it.
  * THE LARGEST WALL. The boxes over and under the wall, or down its sides
    with the wall the whole height; the page turned to portrait where a
    tall wall comes out 15 percent wider again for it.
  * THE TABLES. Each whole (a multi's circuits, a breakout box's ports, the
    cables), no heading parted from its rows, across the whole width, one
    type size for all the table sheets of a kind.
  * MAPS AND WIRING are two checkboxes, either or both, the tables printed
    once ("having it be two options as opposed to just one is better").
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

OWN = 1.15          # app-binder.js SIMPLE_OWN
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
# one painted), and its tables as laid - per column, for each table in it
# how many of its lines stand there and how many it has (its PRIMARY |
# BACKUP heading aside), and whether the column ends on a heading.
SHEETS_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const keep = {};
    let laid = null, no = 0;
    const wrap = (name, fn) => {
        keep[name] = Object.getOwnPropertyDescriptor(app, name) || null;
        const orig = app[name];
        app[name] = function (...a) { return fn.call(this, orig, a); };
    };
    wrap('_bTableAt', function (orig, a) {
        const lines = orig.apply(this, a);
        const f = a[1];
        if (!f.__no) f.__no = ++no;
        for (const l of lines) l.__of = { no: f.__no, n: lines.filter(q => !q.groupRow).length };
        return lines;
    });
    wrap('_bSimpleTables', function (orig, a) {
        if (a[0].page && a[0].page.painting && a[1].cols.length) {
            laid = a[1].cols.map(c => {
                const of = {};
                for (const it of c.items) {
                    if (it.line.groupRow || !it.line.__of) continue;
                    const t = of[it.line.__of.no] || (of[it.line.__of.no] = { have: 0, n: it.line.__of.n });
                    t.have++;
                }
                const last = c.items[c.items.length - 1].line;
                return { x: c.x, w: c.w, h: c.h, tables: of, endsOnHead: !!(last.head || last.band) };
            });
        }
        return orig.apply(this, a);
    });
    const out = [];
    try {
        plan.forEach((p, i) => {
            laid = null;
            const r = app.renderBinderPage(opts, i);
            const s = r.simple || {};
            const g = app._bGeo({ w: p.w, h: p.h }, opts.titleBlock !== false);
            out.push({ number: p.number, kind: p.kind, title: p.sheetTitle, layout: p.layout, scale: p.scale, tried: p.tried || null,
                       w: p.w, h: p.h, page: [r.record.width, r.record.height], pt: r.record.page_size,
                       canvas: [r.canvas.width / r.canvas.height],
                       wall: s.wall || null, drew: s.drew || null, beside: !!s.beside, turned: !!s.turned, drawing: s.drawing || null,
                       tables: laid, da: g.da,
                       texts: r.record.ops.filter(o => o.op === 'text')
                           .map(o => ({ t: o.text, x: o.x, y: o.y, size: o.size, turn: o.rotate || 0, w: o.weight, color: o.color })) });
        });
    } finally {
        for (const [k, d] of Object.entries(keep)) { if (d) Object.defineProperty(app, k, d); else delete app[k]; }
    }
    return out;
}"""


def _sheets(pg, **kw):
    return pg.evaluate(SHEETS_JS, _opts(**kw))


def _drawings(sheets):
    return [s for s in sheets if s['layout'] == 'simple']


def _inches(wall):
    return round(wall['w'] / PPI, 2)


@pytest.mark.parametrize('show', ['square', 'long', 'tall', 'plain', 'boxes'])
def test_every_drawing_takes_the_sheet_the_rule_gives_it(page, show):
    """Maps and wiring drawings, letter and tabloid: the drawing has the
    sheet to itself wherever that makes its wall 15 percent wider than with
    its tables on the sheet, and only then; the page turns only where that
    makes it 15 percent wider than any landscape layout; and the wall is
    painted the size it was weighed at."""
    pg, errors = page
    _seed(pg, show)
    for sheet in ('letter', 'tabloid'):
        for maps in (False, True):
            sheets = _sheets(pg, sheet=sheet, wiring=not maps, simpleMaps=maps)
            mine = _drawings(sheets)
            assert len(mine) == 2, [s['title'] for s in sheets]
            for s in mine:
                w = {t['how']: t['w'] for t in s['tried']}
                say = (show, sheet, s['title'], w, s['wall'])
                flat = max(v for k, v in w.items() if not k.startswith('portrait'))
                up = w['portrait, alone'] >= flat * OWN
                assert s['turned'] == up or abs(w['portrait, alone'] - flat * OWN) < 1, say
                page_ = 'portrait, ' if s['turned'] else ''
                withs = [w[page_ + k] for k in ('tables under', 'tables beside') if page_ + k in w]
                if s['tables']:
                    assert w[page_ + 'alone'] < max(withs) * OWN + 1, say
                    want = max(withs)
                else:
                    assert not withs or w[page_ + 'alone'] >= max(withs) * OWN - 1, say
                    want = w[page_ + 'alone']
                assert abs(s['wall']['w'] - want) < 3, say
                # its tables with it, else all of them on the sheet after it
                after = sheets[sheets.index(s) + 1] if s is not sheets[-1] else None
                if not s['tables']:
                    assert after and after['title'] == s['title'] + ' (CONT.)', say
                else:
                    assert not after or after['title'] != s['title'] + ' (CONT.)', say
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


@pytest.mark.parametrize('show', ['square', 'long', 'boxes'])
def test_tables_stand_whole_across_the_sheet_at_one_size(page, show):
    """Every table of every sheet stands whole in one column, no column ends
    on a heading, nothing is printed twice; the table sheets' columns reach
    from the drawing area's left edge to its right; and every table sheet of
    a kind prints at one type size."""
    pg, errors = page
    _seed(pg, show)
    for sheet in ('letter', 'tabloid'):
        sheets = _sheets(pg, sheet=sheet)
        scales = {}
        for s in sheets:
            if not s['tables']:
                continue
            say = (show, sheet, s['title'])
            for c in s['tables']:
                assert not c['endsOnHead'], say
                assert c['tables'] and all(t['have'] == t['n'] for t in c['tables'].values()), (say, c)
            nos = [no for c in s['tables'] for no in c['tables']]
            assert len(nos) == len(set(nos)), say
            if s['title'].endswith('(CONT.)'):
                first, last = s['tables'][0], s['tables'][-1]
                da = s['da']
                right = da['x'] + (last['x'] - da['x'] + last['w']) * s['scale']
                assert abs(first['x'] - da['x']) < 1 and da['x'] + da['w'] - right < 8 * s['scale'], (say, right, da)
                scales.setdefault('POWER' if ' POWER' in s['title'] else 'DATA', set()).add(s['scale'])
                assert s['scale'] >= 1, say
        assert all(len(v) == 1 for v in scales.values()), (show, sheet, scales)
        # (a letter sheet's tables never all stand with these drawings; a
        # tabloid one's may)
        assert scales or sheet == 'tabloid', (show, sheet)
    assert errors == []


def test_a_long_cell_breaks_at_its_joints(page):
    """A cell too long for a simple sheet's column wraps at its " · "
    joints: a name after one is never broken while it fits a line."""
    pg, errors = page
    got = pg.evaluate("""() => {
        const app = window.app;
        const ctx = document.createElement('canvas').getContext('2d');
        const book = { measureCtx: ctx, meta: {}, ctx };
        const drawn = [];
        const orig = app._bText;
        const lines = app._bTableLines(book, { title: 'Cables', cols: [{ title: 'cable', w: 1.7 }, { title: 'qty', w: 0.6 }],
            rows: [{ cells: ['Fan-out · LC duplex to LC duplex', '2'] }], width: 420, fixed: true });
        app._bText = (b, t) => { drawn.push(t); return t; };
        try { for (const l of lines) l.draw(ctx, 0, 0, 420); } finally { delete app._bText; if (app._bText !== orig) app._bText = orig; }
        return drawn;
    }""")
    assert 'Fan-out ·' in got and 'LC duplex to LC duplex' in got, got
    assert errors == []


def test_two_screens_table_sheets_print_at_one_size(page):
    """A screen of six multis and one of a single multi: their power table
    sheets print their cells at the same size, the small one's no larger (it
    used to be blown up to fill its own sheet)."""
    pg, errors = page
    pg.evaluate(SEED_JS, [[{'name': 'BIG', 'columns': 30, 'rows': 12},
                           {'name': 'SMALL', 'columns': 8, 'rows': 10, 'offset_x': 4200}], False])
    sheets = [s for s in _sheets(pg) if s['title'].endswith('POWER WIRING · FRONT VIEW (CONT.)')]
    assert len(sheets) >= 2 and {s['title'].split(' · ')[0] for s in sheets} == {'BIG', 'SMALL'}, [s['title'] for s in sheets]
    sizes = {round(t['size'], 1) for s in sheets for t in s['texts'] if t['t'] == 'CIRCUITS'}
    assert len(sizes) == 1 and len({s['scale'] for s in sheets}) == 1, (sizes, [s['scale'] for s in sheets])
    # two subjects never share a table sheet
    for s in sheets:
        assert len({t['t'] for t in s['texts'] if t['t'] in ('BIG · POWER (CONT.)', 'SMALL · POWER (CONT.)')}) == 1, s['title']
    assert errors == []


def test_a_tall_wall_turns_its_page_and_only_its_page(page):
    """A 4 x 20 tower: its drawings' pages are portrait, whole on the canvas,
    every word upright; its table sheets, the Overview and a wide wall's
    sheets stay landscape; the sheet numbers run on and CONTENTS lists them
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


def test_a_data_drawing_names_its_processor_wherever_its_ports_are(page):
    """The PORTS heading names the processor the ports land on; a drawing
    whose PORTS are on the next sheet says the same words at its own foot,
    map and wiring, landscape and portrait, the title block on and off, and
    one whose PORTS stand on it says them once."""
    pg, errors = page
    want = 'Processor: MAIN'
    own = with_tables = turned = 0
    for show in ('square', 'tall', 'plain'):
        _seed(pg, show)
        for sheet, block in (('letter', False), ('letter', True), ('tabloid', False)):
            for s in _drawings(_sheets(pg, sheet=sheet, titleBlock=block, simpleMaps=True, cover=False)):
                say = (show, sheet, block, s['title'])
                n = sum(t['t'] == want for t in s['texts'])
                assert n == (1 if ' DATA' in s['title'] else 0), (say, n)
                if n and s['tables']:
                    with_tables += 1
                elif n:
                    own += 1
                    turned += s['turned']
    assert own and with_tables and turned, (own, with_tables, turned)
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
            best = max(v for k, v in w.items() if not k.startswith('portrait'))
            assert s['turned'] == (w['portrait, alone'] >= best * OWN), (sheet, s['title'], w)
            if s['drew'] == 'map':
                ratio = w['portrait, alone'] / best
                assert not 1.1 < ratio < 1.2, (show, sheet, s['title'], ratio)
                seen.add(s['turned'])
    assert seen == {True, False}, seen
    assert errors == []


def test_a_turned_walls_tables_share_its_page_where_they_fit(page):
    """A turned wall held by the page's width leaves its foot blank (a
    tower, its sides): its tables stand there whole, at their own size, clear
    of the drawing and inside the page, and no sheet of tables follows."""
    pg, errors = page
    _seed(pg, 'tall')
    shared = 0
    for sheet in ('letter', 'tabloid'):
        sheets = _sheets(pg, sheet=sheet, simpleMaps=True)
        for i, s in enumerate(sheets):
            if not (s['turned'] and s['tables']):
                continue
            shared += 1
            wall, da = s['wall'], s['da']
            assert i + 1 == len(sheets) or '(CONT.)' not in sheets[i + 1]['title'], s['title']
            heads = [t for t in s['texts'] if t['t'] in ('CIRCUITS', 'PORTS', 'CABLES THIS SCREEN')]
            assert heads and all(t['size'] == 25 for t in heads if t['w'] == 700), heads
            top = min(t['y'] for t in heads) - 30
            for c in s['tables']:
                assert c['x'] >= da['x'] - 0.5 and c['x'] + c['w'] <= da['x'] + da['w'] + 0.5, (s['title'], c, da)
                if s['beside']:
                    assert c['x'] >= wall['x'] + wall['w'], (s['title'], c, wall)
                else:
                    assert top >= wall['y'] + wall['h'], (s['title'], top, wall)
    assert shared, 'no turned sheet carries its tables'
    assert errors == []


# Everything a simple sheet puts down round its wall, as boxes: each ruler
# number, each table's column, each device's box, each disc and cable tag,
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
    for (const t of s.tables || []) put('table', '', t);
    if (s.wall) put('wall', '', s.wall);
    for (const b of (half && half.blocks) || []) put('box', b.title, b);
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
    'ruler': ('table', 'wall', 'box', 'disc', 'tag', 'stage', 'bubble'),
    'table': ('wall', 'box', 'disc', 'tag', 'stage', 'bubble', 'run'),
    'box': ('wall', 'disc', 'tag', 'stage', 'bubble'),
    'stage': ('wall', 'disc', 'tag', 'bubble', 'run'),
    'bubble': ('wall', 'disc', 'tag', 'run'),
    'words': ('wall', 'box', 'disc', 'tag', 'run', 'stage', 'table', 'ruler', 'bubble'),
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
        if a['kind'] in ('box', 'table') and any(b['kind'] == a['kind'] and min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x']) > hair
                                                 and min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y']) > hair for b in ink[i + 1:]):
            bad.append('two of %s' % a['kind'])
        da = sheet['da']
        if (a['x'] < da['x'] - 3 or a['y'] < da['y'] - 3 or a['x'] + a['w'] > da['x'] + da['w'] + 3
                or a['y'] + a['h'] > da['y'] + da['h'] + 3):
            bad.append('%s %s past the drawing area' % (a['kind'], a['what']))
    return bad


@pytest.mark.parametrize('show', ['seam', 'square', 'tall', 'boxes'])
def test_nothing_on_a_simple_sheet_touches_anything_else(page, show):
    """The rulers' numbers, the tables, the boxes, the discs and tags, the
    stage line and the bubble never overlap, and none runs off the drawing
    area: the title block on and off, letter and tabloid, maps and wiring -
    with a circuit shared across a group's seam among them, whose label and
    tag hang past the wall and push the row ruler out with them (it stood on
    the tables beside the wall)."""
    pg, errors = page
    if show == 'seam':
        pg.evaluate(SEAM_JS)
        pg.wait_for_timeout(300)
    else:
        _seed(pg, show)
    bad, seen, hung = [], 0, 0
    for sheet, block in [(a, b) for a in ('letter', 'tabloid') for b in (True, False)]:
        for s in pg.evaluate(INK_JS, [_opts(sheet=sheet, titleBlock=block, simpleMaps=True, cover=False), None]):
            seen += 1
            walls = [b for b in s['ink'] if b['kind'] == 'wall']
            assert walls and any(b['kind'] == 'ruler' for b in s['ink']), s['title']
            hung += any(b['kind'] in ('disc', 'tag') and (b['x'] < walls[0]['x'] - 3
                        or b['x'] + b['w'] > walls[0]['x'] + walls[0]['w'] + 3) for b in s['ink'])
            bad += ['%s %s %s: %s' % (sheet, 'block' if block else 'no block', s['title'], m) for m in meetings(s)]
    assert seen and (hung or show != 'seam'), (seen, hung)
    assert not bad, '%d\n%s' % (len(bad), '\n'.join(bad[:40]))
    assert errors == []


# ── maps and wiring ───────────────────────────────────────────────────────

def test_maps_wiring_or_both_with_one_set_of_tables(page):
    """Simple with Maps, with Wiring and with both: each side prints the
    drawings asked for, the map first, and its tables once either way;
    neither box on prints the maps. Full prints its maps whatever Maps
    says."""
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
        for head in ('CIRCUITS', 'PORTS'):
            assert sum(t['t'] == head for s in sheets[1:] for t in s['texts'] if t['w'] == 700) == 1, (wiring, maps, head)
        assert sum(t['t'] == 'CABLES THIS SCREEN' for s in sheets for t in s['texts']) == 2, (wiring, maps)
        # the tables stand right after the side's last drawing, or on it
        order = [s['title'].replace(' (CONT.)', '') for s in sheets if s['kind'] not in ('overview', 'contents')]
        assert order == [t for t, _d in want for _ in range(order.count(t))], order
    full = [pg.evaluate("(o) => window.app.planBinder(o).map(p => p.sheetTitle)", _opts(mode='full', simpleMaps=m))
            for m in (True, False)]
    assert full[0] == full[1] and names['map'][0] in full[0] and names['wiring'][0] in full[0], full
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
    assert 'Maps and Wiring under Sheets' in tips[2], tips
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

"""The binder's SIMPLE mode: a sheet per job to hand a stagehand.

The owner, 2026-11-18, on a two-page example of his own: the export gets a
Full | Simple choice, saved with the show like the binder's checkboxes. Simple
keeps every sheet but the screens' own and the FACTS sheet, which it never
has (owner, 2026-11-30; the Facts checkbox is hidden there). Each screen's (or
group's) Power, Power Wiring, Data and Data Wiring sheets become ONE POWER
WIRING sheet and ONE DATA WIRING sheet (or its maps, or both, since
2026-12-15: the Maps checkbox), and its Header/Footer sheet its simple one:

  * the drawing - the wiring sheet's, the bars' map - with the row and
    column rulers the map sheets carry. Since 2026-12-15 it has the sheet to
    itself wherever that makes its wall 15 percent wider, its tables then on
    the "(CONT.)" sheet right after it, so a side's tables are read here off
    both (test_binder_simple_sizing.py holds the sizes);
  * under it or after it, power: CIRCUITS per multi with a ROWS column (the rows each
    circuit feeds) in place of CABLE, and CABLES THIS SCREEN; data: PORTS,
    PRIMARY | BACKUP, and CABLES THIS SCREEN; header/footer: every bar where
    it hangs and the header and footer totals by size, a group's wall once;
  * no FACTS on any of them, and nothing past the drawing area on any
    paper size, title block on and off.

The word is DATA, never SIGNAL: "SCREEN A · DATA WIRING · REAR VIEW".

Run locally (each session takes its own free port):
    python -m pytest tests/test_binder_simple.py -n 4 --dist loadfile --browser chromium
"""

import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_binder_sheet_bounds import (BOUNDS_JS, NINE_JS, TOL, WALLS_JS,  # noqa: E402
                                      _fiber, _offenders, _opts, page)  # noqa: F401
from test_wiring_stacked_boxes import SEED_JS as EIGHT_BOXES_JS  # noqa: E402
from conftest import replaces_show  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _walls(pg):
    out = pg.evaluate(WALLS_JS)
    assert out['layers'] == 4 and all(out['circuits']) and all(out['ports']), out


def _simple(**kw):
    return _opts(mode='simple', **kw)


# The plan, and of each screen sheet its text, its log and the tables the
# binder built for it (each _bTableLines spec while that sheet is painted).
SHEETS_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const out = [];
    const origT = app._bTableLines;
    let tables = null;
    app._bTableLines = function (book, spec) {
        if (tables) tables.push({ title: spec.title, cols: (spec.cols || []).map(c => c.title),
                                  rows: (spec.rows || []).filter(r => r.cells).map(r => r.cells.slice()),
                                  bold: (spec.rows || []).filter(r => r.cells).map(r => !!r.bold) });
        return origT.apply(this, arguments);
    };
    try {
        plan.forEach((p, i) => {
            if (!['power', 'data', 'wiring', 'rigging'].includes(p.kind)) return;
            tables = [];
            const r = app.renderBinderPage(opts, i);
            out.push({ number: p.number, kind: p.kind, title: p.title, sheetTitle: p.sheetTitle, layout: p.layout,
                       layerId: p.layerId, texts: r.texts, textInfo: r.textInfo, tables });
            tables = null;
        });
    } finally { app._bTableLines = origT; }
    return { plan: plan.map(p => [p.number, p.kind, p.sheetTitle, p.layout]), sheets: out };
}"""

# Each circuit's rows on a screen of its own, read straight off the
# engine: screenCircuits' panels, their row + 1.
ROWS_JS = r"""(name) => {
    const app = window.app;
    const l = app.project.layers.find(x => x.name === name);
    return app.screenCircuits(l).map(c => [app.getPowerCircuitLabel(l, c.num),
        [...new Set(c.panels.map(p => p.row + 1))].sort((a, b) => a - b)]);
}"""


def _side(sheets, title):
    """The texts of a side's drawing and of the sheets of its tables after it."""
    return [t for s in sheets if s['sheetTitle'] in (title, title + ' (CONT.)') for t in s['texts']]


def _rows_text(rows):
    out, i = [], 0
    while i < len(rows):
        j = i
        while j + 1 < len(rows) and rows[j + 1] == rows[j] + 1:
            j += 1
        out.append('%d-%d' % (rows[i], rows[j]) if j > i else str(rows[i]))
        i = j + 1
    return ', '.join(out)


def test_simple_swaps_each_screens_sheets_for_a_sheet_per_job(page):
    """Simple: each screen's Power, Power Wiring, Data and Data Wiring sheets
    become one POWER WIRING and one DATA WIRING sheet, its Header/Footer
    sheet its simple one - named as the wiring sheets are, DATA never
    SIGNAL - and every other sheet of the set is the Full set's but the
    FACTS sheet, which Simple never has (its overview series closing up),
    the Facts checkbox on or off."""
    pg, errors = page
    _walls(pg)
    full = pg.evaluate(SHEETS_JS, _opts(sheet='tabloid'))['plan']
    simple = pg.evaluate(SHEETS_JS, _simple(sheet='tabloid'))['plan']
    screen_kinds = ('power', 'data', 'wiring', 'rigging')
    assert 'facts' in [p[1] for p in full], full
    assert 'facts' not in [p[1] for p in simple], simple
    # Full's other sheets, its FACTS sheet taken out and series 1 renumbered
    rest, n = [], 0
    for number, kind, title, _l in full:
        # (a long list leaves a Simple set's Overview for a sheet of its
        # own sooner than Full's, so the contents sheets are not compared)
        if kind in screen_kinds or kind in ('facts', 'contents'):
            continue
        if number.startswith('1.'):
            n += 1
            number = '1.%d' % n
        rest.append([number, kind, title])
    assert rest == [p[:3] for p in simple if p[1] not in screen_kinds and p[1] != 'contents'], (full, simple)
    # the Facts checkbox named on: still none in Simple
    assert pg.evaluate(SHEETS_JS, _simple(sheet='tabloid', facts=True))['plan'] == simple
    mine = [p for p in simple if p[1] in screen_kinds]
    assert mine and not [p for p in mine if p[1] in ('power', 'data')], mine
    # (a sheet whose tables run on past it: its "(CONT.)" sheet of tables)
    assert all(p[3] == 'simple' or p[2].endswith(' (CONT.)') for p in mine), mine
    for _n, kind, title, _l in mine:
        assert re.fullmatch(r'.+ · (POWER WIRING|DATA WIRING|HEADER/FOOTER) · FRONT VIEW( \(CONT\.\))?', title), title
        assert 'SIGNAL' not in title, title
    # a screen's sheets: power, data, then its bars where it has any
    name = 'STAGE LEFT VERTICAL IMAG TOWER'
    assert [p[2] for p in mine if p[2].startswith(name + ' ·') and not p[2].endswith('(CONT.)')] == [
        name + ' · POWER WIRING · FRONT VIEW', name + ' · DATA WIRING · FRONT VIEW']
    name = 'UPSTAGE CENTER WIDE BACKDROP WALL'
    assert [p[2] for p in mine if p[2].startswith(name + ' ·') and not p[2].endswith('(CONT.)')] == [
        name + ' · POWER WIRING · FRONT VIEW', name + ' · DATA WIRING · FRONT VIEW', name + ' · HEADER/FOOTER · FRONT VIEW']
    # the series numbers on with no gap
    twos = [p[0] for p in simple if p[0].startswith('2.')]
    assert twos == ['2.%d' % (i + 1) for i in range(len(twos))], twos
    # the rear view names itself on every simple sheet
    rear = pg.evaluate(SHEETS_JS, _simple(sheet='tabloid', view='rear'))['plan']
    assert all(p[2].replace(' (CONT.)', '').endswith('· REAR VIEW') for p in rear if p[1] in screen_kinds), rear
    assert errors == []


def test_simple_sheets_carry_rulers_rows_and_no_facts(page):
    """The drawing with its column and row rulers; the CIRCUITS table with a
    ROWS column (the rows each circuit feeds, as the engine has them) in
    place of CABLE, CABLES THIS SCREEN under it; the data sheet's PORTS and
    CABLES THIS SCREEN; and no FACTS on any simple sheet."""
    pg, errors = page
    _walls(pg)
    out = pg.evaluate(SHEETS_JS, _simple(sheet='tabloid'))
    sheets = out['sheets']
    for s in sheets:
        assert 'FACTS' not in s['texts'], (s['title'], s['texts'][:40])
        if s['layout'] != 'simple':
            continue                    # (a "(cont.)" sheet of tables alone)
        rulers = [t['text'] for t in s['textInfo'] if t['size'] == 22 and t['weight'] == 700]
        assert '1' in rulers, (s['title'], rulers)
    name = 'STAGE LEFT VERTICAL IMAG TOWER'
    power = next(s for s in sheets if s['sheetTitle'] == name + ' · POWER WIRING · FRONT VIEW')
    # (every sheet's tables are built while one is painted - the plan is the
    # whole set's - so the circuits are found by their labels)
    # (a table per multi since the review: the first titled CIRCUITS, the rest
    # untitled - all with the ROWS column)
    circuits = [t for t in power['tables'] if t['cols'] == ['circuit', 'no.', 'panels', 'amps', 'rows']]
    assert circuits and all(t['cols'] == ['circuit', 'no.', 'panels', 'amps', 'rows'] for t in circuits), circuits
    want = dict((label, _rows_text(rows)) for label, rows in pg.evaluate(ROWS_JS, name))
    got = {r[0]: r[4] for t in circuits for r in t['rows']}
    assert want and {k: got.get(k) for k in want} == want, (got, want)
    texts = _side(sheets, power['sheetTitle'])
    assert all(label in texts for label in want), texts
    # (the wall runs columns of 24: a circuit feeds a run of rows)
    assert all(re.fullmatch(r'\d+(-\d+)?(, \d+(-\d+)?)*', v) for v in got.values()), got
    assert 'CABLES THIS SCREEN' in texts, texts
    data = _side(sheets, name + ' · DATA WIRING · FRONT VIEW')
    assert 'PORTS' in data and 'CABLES THIS SCREEN' in data, data
    assert errors == []


# The screen's power cables as the pull sheet lists them: each row's type.
PULL_TYPES_JS = r"""(name) => {
    const app = window.app;
    app._circuitTailCache = null;
    const l = app.project.layers.find(x => x.name === name);
    const scr = app.buildPullSheet().byScreen[l.id] || {};
    return (scr.rows || []).filter(r => (r.side || 'power') === 'power').map(r => r.type);
}"""


def test_the_simple_cables_table_says_multi_as_the_pull_sheet_does(page):
    """The simple power sheet's CABLES THIS SCREEN names the multi cable
    "Multi", the pull sheet's own word for it (owner, 2026-11-18: keep it
    to match the pull sheet) - every cable in the pull sheet's words."""
    pg, errors = page
    _walls(pg)
    sheets = pg.evaluate(SHEETS_JS, _simple(sheet='tabloid'))['sheets']
    name = 'STAGE LEFT VERTICAL IMAG TOWER'
    power = next(s for s in sheets if s['sheetTitle'] == name + ' · POWER WIRING · FRONT VIEW')
    want = pg.evaluate(PULL_TYPES_JS, name)
    assert 'Multi' in want, want
    cables = [t for t in power['tables'] if t['title'] == 'Cables this screen'
              and t['cols'] == ['cable', 'length', 'qty']]
    mine = [t for t in cables if sorted({r[0] for r in t['rows']}) == sorted(set(want))]
    assert mine, (want, [t['rows'] for t in cables])
    assert [r for r in mine[0]['rows'] if r[0] == 'Multi'], mine[0]
    assert 'Multi' in _side(sheets, power['sheetTitle']), power['texts']
    assert errors == []


def test_the_simple_header_footer_sheet_lists_the_bars_and_their_totals(page):
    """The Header/Footer sheet: every bar where it hangs, then the header and
    footer totals - each size in the pull sheet's words, each side's total -
    a group's wall counted once."""
    pg, errors = page
    _walls(pg)
    out = pg.evaluate(SHEETS_JS, _simple(sheet='tabloid'))
    rig = [s for s in out['sheets'] if s['kind'] == 'rigging']
    assert rig, out['plan']
    # (every sheet's tables are built while one is painted - the plan is
    # the whole set's - so each is found by what it says)
    tables = [t for s in rig for t in s['tables']]
    totals = [t for t in tables if t['title'] == 'Totals']
    # the wide wall: eighteen doubles
    wide = {'rows': [['Header Bar, Double', '18'], ['Header total', '18']], 'bold': [False, True]}
    assert any({'rows': t['rows'], 'bold': t['bold']} == wide for t in totals), totals
    bars = [t for t in tables if t['title'] == 'Bars']
    wall = [r for t in bars for r in t['rows'] if r[0] == 'Header' and r[1] == 'Header Bar, Double']
    assert ['Header', 'Header Bar, Double', '1-2'] in wall and ['Header', 'Header Bar, Double', '35-36'] in wall, wall
    # the side fills, a group printed as one: L 2, 2, 2, 2 over a footer of
    # 4, 4; R 2, 1, 1, 2, 2 - the whole wall counted once
    pair = [['Header Bar, Single', '2'], ['Header Bar, Double', '7'], ['Header total', '9'],
            ['Footer Bar, Quad', '2'], ['Footer total', '2']]
    assert any(t['rows'] == pair for t in totals), totals
    for s in rig:
        texts = _side(rig, s['sheetTitle'].replace(' (CONT.)', ''))
        assert 'TOTALS' in texts and 'BARS' in texts and 'FACTS' not in texts, s['title']
    # its painted rows: the sheet's own totals, as the table says them
    side = _side(rig, next(s for s in rig if s['sheetTitle'].startswith('DOWNSTAGE'))['sheetTitle'])
    i = side.index('TOTALS')
    assert side[i + 3:i + 13] == [c for r in pair for c in r], side[i:i + 14]
    assert errors == []


# Each simple data sheet's PORTS and CABLES THIS SCREEN headings as painted,
# its drawing's room, and the drawing area.
DATA_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const res = [];
    plan.forEach((p, i) => {
        if (p.layout !== 'simple' || p.kind !== 'wiring' || !(p.sides && p.sides.data)) return;
        const r = app.renderBinderPage(opts, i);
        // (its tables on it, or on the sheet after it)
        const t = r.simple.cols ? r : app.renderBinderPage(opts, i + 1);
        const head = (x) => t.record.ops.filter(o => o.op === 'text' && o.text === x && o.weight === 700)
            .map(o => ({ x: o.x, y: o.y }));
        res.push({ title: p.title, ports: head('PORTS'), cables: head('CABLES THIS SCREEN'), own: !r.simple.cols,
                   area: r.wiring.halves[0].area,
                   da: app._bGeo({ w: r.record.width, h: r.record.height }, opts.titleBlock !== false).da });
    });
    return res;
}"""


def test_the_drawing_takes_the_room_its_tables_leave(page):
    """A data sheet shaped like the owner's - a fiber breakout box with its
    inputs, backups, a TAC - on letter: CABLES THIS SCREEN stood under the
    wide PORTS table for want of ~40 px and took the drawing's height. The
    two are printed once, PORTS first, and the drawing has the whole sheet
    where its tables left it (2026-12-15), else never under 30 % of it."""
    pg, errors = page
    _fiber(pg)
    out = pg.evaluate(DATA_JS, _simple(sheet='letter'))
    assert out, 'no simple data sheet'
    for s in out:
        assert len(s['ports']) == 1 and len(s['cables']) == 1, s
        (px, py), (cx, cy) = (s['ports'][0]['x'], s['ports'][0]['y']), (s['cables'][0]['x'], s['cables'][0]['y'])
        assert cx > px + 1 or cy > py + 1, (s['title'], s['ports'], s['cables'])
        area, da = s['area'], s['da']
        # (the view band, the bubble and the stage line out of it)
        assert area['h'] >= (da['h'] if s['own'] else 0.3 * da['h']) - 120 - 96 - 40 - 1, (s['title'], area, da)
        assert area['y'] + area['h'] <= da['y'] + da['h'] - 96 + 1, (s['title'], area, da)
    assert errors == []


def test_the_choice_is_saved_with_the_show(page):
    """Full | Simple is one of the choices a whole-show export saves on the
    show (project.binder.sheets.mode) and the dialog opens on; an older
    show, or a broken entry, reads Full."""
    pg, errors = page
    out = pg.evaluate("""() => {
        const app = window.app;
        const of = app._binderChoicesOf({ mode: 'simple', sides: { power: true, data: true } });
        const back = app._binderStoredChoices({ mode: 'simple' });
        const old = app._binderStoredChoices({ palette: 'colour' });
        const bad = app._binderStoredChoices({ mode: 'tiny' });
        const was = app.project.binder;
        app.project.binder = { ...(was || {}), sheets: { ...of } };
        app.openExportModal('binder');
        const picked = document.getElementById('export-binder-mode-simple').checked;
        const read = app.readBinderOptions().mode;
        document.getElementById('export-binder-mode-full').click();
        const after = app.readBinderOptions().mode;
        document.getElementById('export-cancel').click();
        app.project.binder = was;
        return { of: of.mode, back: back.mode, old: old.mode, bad: bad.mode, picked, read, after };
    }""")
    assert out == {'of': 'simple', 'back': 'simple', 'old': 'full', 'bad': 'full',
                   'picked': True, 'read': 'simple', 'after': 'full'}, out
    assert errors == []


# A wide table and a narrow one, built as the binder builds its tables, in
# a letter sheet's band: the columns the band lays them in.
SIDE_JS = r"""() => {
    const app = window.app;
    const book = { measureCtx: document.createElement('canvas').getContext('2d'),
                   geo: app._bGeo({ w: 2200, h: 1700 }, true) };
    const rows = (n, w) => Array.from({ length: n }, (_, i) => ({ cells: ['x'.repeat(w) + i, 'y'] }));
    const wide = app._bTableLines(book, { title: 'Wide', cols: [{ title: 'a', w: 3 }, { title: 'b', w: 1 }],
                                          rows: rows(10, 40), width: 1000 });
    const narrow = app._bTableLines(book, { title: 'Narrow', cols: [{ title: 'c', w: 1 }, { title: 'd', w: 1 }],
                                            rows: rows(4, 4), width: 700 });
    const band = app._bSimpleBand(book, [{ lines: wide, minW: 1000 }, { lines: narrow }]);
    return { cols: band.cols.map(c => ({ x: c.x, w: c.w, n: c.items.length, h: c.h })), h: band.h,
             da: book.geo.da };
}"""


def test_a_wide_table_and_a_narrow_one_stand_side_by_side(page):
    """The data sheet's wide PORTS and its narrow CABLES THIS SCREEN, as the
    owner's example lays them: side by side, each in a column of its own
    width, where the drawing area's width holds both - one under the other
    took the drawing's room."""
    pg, errors = page
    out = pg.evaluate(SIDE_JS)
    cols, da = out['cols'], out['da']
    assert len(cols) == 2 and cols[0]['x'] == da['x'], out
    assert cols[1]['x'] >= cols[0]['x'] + cols[0]['w'] + 30 - 0.5, out
    assert cols[1]['x'] + cols[1]['w'] <= da['x'] + da['w'] + 0.5, out
    assert out['h'] == max(c['h'] for c in cols), out
    assert errors == []


# ── the review's fixes ───────────────────────────────────────────────────

# Two walls grouped, side by side on stage (their Show Look places) but one
# over the other on the Pixel Map: each circuit's ROWS as the group sheet
# prints them, and the rows its rulers number.
GROUP_ROWS_JS = replaces_show(r"""async () => {
    const app = window.app;
    await app._layerSavesSettled();
    const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    await j('PUT', '/api/project', proj);
    const add = (name, offset_y) => j('POST', '/api/layer/add', {name, columns: 4, rows: 3,
        cabinet_width: 200, cabinet_height: 200, offset_x: 0, offset_y, powerVoltage: 208, powerAmperage: 20,
        panelWatts: 200, powerOrganized: true, powerFlowPattern: 'tl-h', flowPattern: 'tl-h'});
    await add('WALL-L', 0);
    await add('WALL-R', 600);
    const p = await j('GET', '/api/project');
    const L = p.layers.find(l => l.name === 'WALL-L'), R = p.layers.find(l => l.name === 'WALL-R');
    L.showOffsetX = 0; L.showOffsetY = 0; R.showOffsetX = 800; R.showOffsetY = 0;
    L.group_id = 'g1'; R.group_id = 'g1';
    p.groups = [{ id: 'g1', name: 'WALL', layer_ids: [L.id, R.id] }];
    await j('PUT', '/api/project', p);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('simple_group_rows');
    const l = app.project.layers.find(x => x.name === 'WALL-L'), r = app.project.layers.find(x => x.name === 'WALL-R');
    const s = { kind: 'group', name: 'WALL', layers: [l, r], members: [l, r], carriers: [l, r], member: null };
    const rows = [];
    for (const carrier of [l, r]) {
        for (const c of app.screenCircuits(carrier)) rows.push([carrier.name, c.num, app._bCircuitRows(s, carrier, c.num)]);
    }
    const bands = app._bWallBands([l, r], 'power', 'y').bands.length;
    return { rows, bands };
}""")


def test_a_group_sheets_rows_are_its_rulers_rows(page):
    """WALL-R stands beside WALL-L on stage but under it on the Pixel Map:
    its circuits fed rows 4-6 by the Pixel Map's places against a ruler of
    1-3. ROWS now numbers the wall's rows the way the rulers do, from where
    each member draws (its Show Look place)."""
    pg, errors = page
    out = pg.evaluate(GROUP_ROWS_JS)
    assert out['bands'] == 3, out
    assert out['rows'] and all(re.fullmatch(r'[1-3](-[1-3])?(, [1-3](-[1-3])?)*', r) for _n, _c, r in out['rows']), out
    assert {r for name, _c, r in out['rows'] if name == 'WALL-R'} <= {'1', '2', '3', '1-2', '2-3', '1-3'}, out
    assert errors == []


# Every simple sheet's band as it is laid out: for each block it was given
# that is to stay whole (a multi), the columns its lines landed in.
WHOLE_JS = r"""(opts) => {
    const app = window.app;
    const orig = app._bTableCols;
    const seen = [];
    app._bTableCols = function (book, blocks) {
        const t = orig.apply(this, arguments);
        if (!t) return t;
        const heights = blocks.map(b => t.cols.map((c, i) => {
            const own = new Set([...this._bTableFit(book, b).at.values()].flat());
            return c.items.some(it => own.has(it.line)) ? i : -1;
        }).filter(i => i >= 0));
        seen.push(blocks.map((b, i) => [b, heights[i]]).filter(([b]) => b.table === 'circuits').map(([, at]) => at));
        return t;
    };
    try { app.planBinder(opts); } finally { delete app._bTableCols; if (app._bTableCols !== orig) app._bTableCols = orig; }
    return seen;
}"""


@pytest.mark.parametrize('show', ['walls', 'nine'])
def test_a_multi_stays_whole_in_one_column(page, show):
    """The simple CIRCUITS table is a block per multi, and a multi stays in
    one column, under its drawing or on the sheet after it (it was split,
    2-1 in one column and 2-2, 2-3 under a repeated heading in the next) -
    unless it is taller than a column, which none of these is."""
    pg, errors = page
    if show == 'walls':
        _walls(pg)
    else:
        assert pg.evaluate(NINE_JS)['layers'] == 9
    for sheet in ('letter', 'a4', 'tabloid'):
        seen = pg.evaluate(WHOLE_JS, _simple(sheet=sheet))
        assert seen and any(seen), (sheet, seen)
        for blocks in seen:
            for cols in blocks:
                assert len(cols) == 1, (sheet, seen)
    assert errors == []


# A screen's bar list as the simple sheet builds it, with the bars set by
# the caller: [kind, sizes, starts] per side.
BARS_JS = r"""([name, header, starts]) => {
    const app = window.app;
    const l = app.project.layers.find(x => x.name === name);
    const keep = { b: l.riggingBars, s: l.riggingBarStarts };
    l.riggingBars = header; l.riggingBarStarts = starts;
    const book = { measureCtx: document.createElement('canvas').getContext('2d'),
                   geo: app._bGeo({ w: 3400, h: 2200 }, true) };
    let rows = null;
    const origT = app._bTableLines;
    app._bTableLines = function (bk, spec) {
        if (spec.title === 'Bars') rows = spec.rows.map(r => r.cells.slice());
        return origT.apply(this, arguments);
    };
    try { app._bSimpleBarList(book, l); }
    finally { app._bTableLines = origT; l.riggingBars = keep.b; l.riggingBarStarts = keep.s; }
    return rows;
}"""

GROUP_BARS_JS = r"""() => {
    const app = window.app;
    const L = app.project.layers.find(x => x.name === 'DOWNSTAGE LEFT SIDE FILL');
    const R = app.project.layers.find(x => x.name === 'DOWNSTAGE RIGHT SIDE FILL');
    const book = { measureCtx: document.createElement('canvas').getContext('2d'),
                   geo: app._bGeo({ w: 3400, h: 2200 }, true) };
    let rows = null;
    const origT = app._bTableLines;
    app._bTableLines = function (bk, spec) {
        if (spec.title === 'Bars') rows = spec.rows.map(r => r.cells.slice());
        return origT.apply(this, arguments);
    };
    const s = { kind: 'group', name: 'PAIR', layers: [L, R], members: [L, R], carriers: [L, R], member: null };
    try { app._bSimpleBarList(book, s); } finally { app._bTableLines = origT; }
    return rows;
}"""


def test_the_bar_list_numbers_columns_as_the_ruler_does(page):
    """A group sheet's bars are numbered by the group ruler, straight through
    the wall (WALL-R's first bar is column 9, not 1); a footer row says
    Footer, a header row Header; and a bar hanging past the wall's edge is
    never cut to the wall - its row says so."""
    pg, errors = page
    _walls(pg)
    rows = pg.evaluate(GROUP_BARS_JS)
    left = [r for r in rows if r[0] == 'DOWNSTAGE LEFT SIDE FILL · Header']
    right = [r for r in rows if r[0] == 'DOWNSTAGE RIGHT SIDE FILL · Header']
    foot = [r for r in rows if r[0] == 'DOWNSTAGE LEFT SIDE FILL · Footer']
    assert [r[2] for r in left] == ['1-2', '3-4', '5-6', '7-8'], rows
    assert [r[2] for r in right] == ['9-10', '11', '12', '13-14', '15-16'], rows
    assert [r[1:3] for r in foot] == [['Footer Bar, Quad', '1-4'], ['Footer Bar, Quad', '5-8']], rows
    # a double laid on the 36-column wall's last column: it hangs one panel
    # past the edge, and the list says so rather than cutting it to 36
    past = pg.evaluate(BARS_JS, ['UPSTAGE CENTER WIDE BACKDROP WALL', [2], [35]])
    assert past == [['Header', 'Header Bar, Double', '36 · past the edge']], past
    assert errors == []


def test_the_wiring_tick_works_in_simple(page):
    """The owner, 2026-12-02: "wiring is an option so it needs to be
    tickable". In Simple the Wiring checkbox is never grayed or disabled: it
    unchecks and checks as in Full, the set reads it, and its one tooltip
    says what it does in Simple too."""
    pg, errors = page
    out = pg.evaluate("""() => {
        const app = window.app;
        app.openExportModal('binder');
        const box = document.getElementById('export-binder-wiring');
        const label = document.getElementById('export-binder-wiring-label');
        const state = () => ({ disabled: box.disabled, checked: box.checked, opacity: label.style.opacity,
                               tip: label.getAttribute('data-tooltip') });
        const full0 = state();
        document.getElementById('export-binder-mode-simple').click();
        if (!box.checked) box.click();
        const simple = state();
        // (the Maps checkbox comes on with the last of the two off)
        box.click();
        const off = { ...state(), opts: (({ mode, wiring }) => ({ mode, wiring }))(app.readBinderOptions()) };
        box.click();
        const on = { ...state(), wiring: app.readBinderOptions().wiring };
        document.getElementById('export-binder-mode-full').click();
        const full = state();
        if (box.checked !== full0.checked) box.click();
        document.getElementById('export-cancel').click();
        return { full0, simple, off, on, full };
    }""")
    simple, off, on = out['simple'], out['off'], out['on']
    assert simple['disabled'] is False and simple['opacity'] == '' and simple['checked'] is True, out
    assert simple['tip'] == out['full0']['tip'], out
    assert "In Simple, each screen's Power and Data wiring drawings" in simple['tip'], simple['tip']
    assert not re.search('[–—]', simple['tip']), simple['tip']
    assert off['checked'] is False and off['opts'] == {'mode': 'simple', 'wiring': False}, out
    assert on['checked'] is True and on['wiring'] is True, out
    assert out['full']['disabled'] is False and out['full']['tip'] == out['full0']['tip'], out
    assert errors == []


# Each simple-set screen sheet (a "(cont.)" sheet of tables too): its
# plan entry, what its drawing was (the log's simple.drew), whether the
# sheet laid a map (log.map) or a wiring drawing (log.wiring), the
# overlays its log line names, and its tables' titles.
SIMPLE_DREW_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const out = [];
    plan.forEach((p, i) => {
        if (!['power', 'data', 'wiring'].includes(p.kind)) return;
        const r = app.renderBinderPage(opts, i);
        out.push({ number: p.number, kind: p.kind, title: p.sheetTitle, layout: p.layout,
                   drew: r.simple ? r.simple.drew : null, map: !!r.map,
                   wiring: !!(r.wiring && r.wiring.halves && r.wiring.halves.length),
                   overlays: r.overlays ? r.overlays.overlays.map(o => o.kind) : [],
                   texts: r.texts });
    });
    return { plan: plan.map(p => [p.number, p.kind, p.sheetTitle, p.layout]), sheets: out };
}"""


def test_a_simple_binder_without_wiring_draws_the_maps(page):
    """The owner, 2026-12-02: with Wiring unchecked the simple sheets "show
    the data like it already does without wiring". Each screen's simple
    Power and Data sheet draws the screen's map, as the Full map sheet does
    (cabinets, circuit or port numbers, rulers; no wiring drawing), over
    the same tables, and the log says which it drew. Checked, it is the
    wiring drawing as before. The page count, the sheet numbers and every
    other sheet are the same either way - but where a map's sheet holds its
    tables and the wiring drawing's does not (2026-12-15); the map sheets
    are named as the Full ones are."""
    pg, errors = page
    _walls(pg)
    on = pg.evaluate(SIMPLE_DREW_JS, _simple(sheet='tabloid', wiring=True))
    off = pg.evaluate(SIMPLE_DREW_JS, _simple(sheet='tabloid', wiring=False))
    # every sheet but the screens' own is the same, its number aside
    same = [p[1:] for p in on['plan'] if p[1] not in ('power', 'data', 'wiring')]
    assert same == [p[1:] for p in off['plan'] if p[1] not in ('power', 'data', 'wiring')], (on['plan'], off['plan'])
    # checked: the wiring drawings
    drawn = [s for s in on['sheets'] if s['layout'] == 'simple']
    assert drawn and all(s['kind'] == 'wiring' and s['drew'] == 'wiring' and s['wiring'] for s in drawn), drawn
    # unchecked: the maps, sheet for sheet, named as the Full map sheets
    maps = [s for s in off['sheets'] if s['layout'] == 'simple']
    assert len(maps) == len(drawn), (len(maps), len(drawn))
    for w, m in zip(drawn, maps):
        assert m['drew'] == 'map' and m['map'] and not m['wiring'], m
        assert m['title'] == w['title'].replace(' WIRING · ', ' · '), (w['title'], m['title'])
        assert m['kind'] == ('power' if ' · POWER · ' in m['title'] else 'data'), m
        assert 'cabinets' in m['overlays'] and 'rulers' in m['overlays'], (m['title'], m['overlays'])
        assert 'FACTS' not in m['texts'], m['title']
    # the same tables under the map: power its CIRCUITS with ROWS and its
    # CABLES; data its PORTS and CABLES
    name = 'STAGE LEFT VERTICAL IMAG TOWER'
    power, data = ([t for s in off['sheets'] if s['title'] in (title, title + ' (CONT.)') for t in s['texts']]
                   for title in (name + ' · POWER · FRONT VIEW', name + ' · DATA · FRONT VIEW'))
    assert 'CIRCUITS' in power and 'ROWS' in power and 'CABLES THIS SCREEN' in power, power
    assert 'PORTS' in data and 'CABLES THIS SCREEN' in data, data
    want = dict((label, _rows_text(rows)) for label, rows in pg.evaluate(ROWS_JS, name))
    assert want and all(label in power for label in want), power
    # a "(cont.)" sheet of tables keeps its sheet's kind and name
    cont = [s for s in off['sheets'] if s['title'].endswith(' (CONT.)')]
    assert all(s['kind'] in ('power', 'data') and ' WIRING ' not in s['title'] for s in cont), cont
    assert errors == []


def test_a_simple_map_stays_on_its_sheet_and_clear_of_its_tables(page):
    """With Wiring unchecked, each simple sheet's map keeps to the drawing
    area and never runs under its tables, at letter, A4 and tabloid."""
    pg, errors = page
    _walls(pg)
    bad = []
    for sheet in ('letter', 'a4', 'tabloid'):
        report = pg.evaluate(BOUNDS_JS, [_simple(sheet=sheet, wiring=False), TOL])
        assert not any(s['kind'] == 'wiring' for s in report), sheet
        bad += ['%s: %s' % (sheet, line) for line in _offenders(report)]
        out = pg.evaluate(OVERLAP_JS, _simple(sheet=sheet, wiring=False))
        maps = [s for s in out['sheets'] if any(i['what'] == 'map' for i in s['ink'])]
        assert maps, (sheet, out['plan'])
        for s in out['sheets']:
            hit = [(i['what'], t) for i in s['ink'] for t in s['tables'] if _hits(i, t)]
            assert not hit, (sheet, s['title'], hit[:5])
    assert not bad, '\n' + '\n'.join(bad)
    assert errors == []


def test_the_export_logs_its_mode_and_sheets_by_kind(page):
    """export_binder_start says Full or Simple and how many sheets of each
    kind it sends; export_binder_done says what it printed, sheet by sheet
    (2026-11-19 logging audit, phase 2)."""
    pg, errors = page
    _walls(pg)
    out = pg.evaluate("""async () => {
        const app = window.app;
        const sent = [];
        const beacon = navigator.sendBeacon;
        navigator.sendBeacon = (url, blob) => { blob.text().then(t => sent.push(JSON.parse(t))); return true; };
        const f = window.fetch;
        window.fetch = (url, init) => String(url).includes('/api/export/pdf-from-pages')
            ? Promise.resolve(new Response(new Blob(['%PDF']), { status: 200 })) : f(url, init);
        const save = app.saveBlobWithPicker;
        app.saveBlobWithPicker = async () => true;
        app.openExportModal('binder');
        document.getElementById('export-binder-mode-simple').click();
        const maps = document.getElementById('export-binder-simpleMaps');
        if (maps.checked) maps.click();
        try { await app.exportBinder('x'); } finally {
            navigator.sendBeacon = beacon; window.fetch = f; app.saveBlobWithPicker = save;
            document.getElementById('export-binder-mode-full').click();
            document.getElementById('export-cancel').click();
        }
        await new Promise(r => setTimeout(r, 300));
        const start = sent.find(s => s.action === 'export_binder_start');
        const done = sent.find(s => s.action === 'export_binder_done');
        return start ? Object.assign({}, start.details, { done: done ? done.details : null }) : null;
    }""")
    assert out and out['mode'] == 'simple' and out['draws'] == {'maps': False, 'wiring': True}, out
    assert out['kinds'].get('wiring', 0) >= 8 and 'power' not in out['kinds'] and 'data' not in out['kinds'], out
    assert sum(out['kinds'].values()) == out['pages'], out
    done = out['done']
    assert done and done['pages'] == out['pages'] and done['bytes'] == 4 and done['ms'] >= 0, done
    assert len(done['sheets']) == min(40, out['pages']) and done['sheets'][0]['kind'], done
    assert all('kind' in s and 'title' in s for s in done['sheets']), done
    assert 'data:image' not in str(done)
    assert done['_msg'].startswith(f"Binder saved: {out['pages']} pages"), done['_msg']
    assert errors == []


# Every simple sheet's drawing and its tables as laid on the sheet: the
# wiring drawing's boxes, discs, the runs' segments and the wall (or the
# Header/Footer sheet's map), and the tables' columns; and its texts.
OVERLAP_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const out = [];
    plan.forEach((p, i) => {
        if (p.layout !== 'simple') return;
        const r = app.renderBinderPage(opts, i);
        const s = r.simple || {};
        const ink = [];
        const half = r.wiring && r.wiring.halves && r.wiring.halves[0];
        if (half) {
            for (const b of half.blocks || []) ink.push({ what: 'box ' + b.title, x: b.x, y: b.y, w: b.w, h: b.h });
            for (const d of half.discs || []) ink.push({ what: 'disc ' + d.text, x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r });
            for (const run of half.runs || []) {
                for (let k = 1; k < run.points.length; k++) {
                    const [a, b] = [run.points[k - 1], run.points[k]];
                    ink.push({ what: 'run ' + run.from, x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]),
                               w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
                }
            }
            if (half.map) ink.push({ what: 'wall', x: half.map.x, y: half.map.y, w: half.map.w, h: half.map.h });
        }
        if (s.drawing) ink.push({ what: 'map', ...s.drawing });
        out.push({ title: plan[i].sheetTitle, ink, tables: s.tables || [], texts: r.texts });
    });
    return { sheets: out, plan: plan.map(p => [p.number, p.kind, p.sheetTitle]) };
}"""


def _hits(a, b, pad=0.5):
    return (a['x'] < b['x'] + b['w'] - pad and b['x'] < a['x'] + a['w'] - pad
            and a['y'] < b['y'] + b['h'] - pad and b['y'] < a['y'] + a['h'] - pad)


def test_a_drawing_never_runs_under_its_tables(page):
    """A 30 x 7 data wall over eight breakout boxes, two rows a side: the
    wiring layout needs the height of its box rows and the corridors between
    them, and the PORTS tables were laid over its lower boxes and their runs
    - PORTS twice side by side, the bottom box cut. Now the drawing takes the
    height it needs and a readable wall, the tables what is left, and what
    they cannot fit runs on to a "(cont.)" sheet: on every simple sheet, at
    letter, A4 and tabloid, no box, disc, run or wall touches a table, and a
    table run on into a next column is headed "(CONT.)", never a second
    PORTS."""
    pg, errors = page
    pg.evaluate(EIGHT_BOXES_JS, [30, 2])
    pg.wait_for_timeout(600)
    for sheet in ('letter', 'a4', 'tabloid'):
        out = pg.evaluate(OVERLAP_JS, _simple(sheet=sheet, pull=False, hardware=False))
        assert out['sheets'], (sheet, out['plan'])
        data = [s for s in out['sheets'] if 'DATA WIRING' in s['title']]
        assert data and any(len([b for b in s['ink'] if b['what'].startswith('box ')]) == 8 for s in data), \
            (sheet, [len(s['ink']) for s in data])
        for s in out['sheets']:
            bad = [(i['what'], t) for i in s['ink'] for t in s['tables'] if _hits(i, t)]
            assert not bad, (sheet, s['title'], bad[:5])
            assert s['texts'].count('PORTS') <= 1, (sheet, s['title'])
    assert errors == []


@pytest.mark.parametrize('show', ['walls', 'nine'])
def test_nothing_on_a_simple_sheet_runs_out_of_the_drawing_area(page, show):
    """Every simple sheet - and every other sheet of the simple set - on
    every paper size, the title block on and off: not one mark past the
    drawing area's edge."""
    pg, errors = page
    if show == 'walls':
        _walls(pg)
    else:
        out = pg.evaluate(NINE_JS)
        assert out['layers'] == 9, out
    bad = []
    for sheet in ('letter', 'tabloid', 'archc', 'archd', 'a4', 'a3'):
        for tb in (True, False):
            report = pg.evaluate(BOUNDS_JS, [_simple(sheet=sheet, titleBlock=tb), TOL])
            assert any(s['kind'] == 'wiring' for s in report), (sheet, tb)
            bad += ['%s %s: %s' % (sheet, 'block' if tb else 'no block', line) for line in _offenders(report)]
    assert not bad, '\n' + '\n'.join(bad)
    assert errors == []

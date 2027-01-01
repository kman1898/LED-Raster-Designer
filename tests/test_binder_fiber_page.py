"""The binder's FIBER pages (app-binder-fiber.js): every fiber link of the
show, processor to breakout box, a bubble per cable, then a strand map per
cable (owner, 2026-12-16; one compact sheet before, 2026-11-03).

Pinned here, on synthetic shows only - where the pages stand in the set and
what they read; what they draw is test_binder_fiber_drawings.py:

  - they print only where a link of the show is on a fiber cable, right
    after the screens and before the pull sheets (owner, 2026-11-04:
    "the fiber patch sheet also needs to come before the pull sheets"), and
    only when the dialog's Fiber checkbox asks for them - never in a single
    screen's set;
  - the sheets number in the order they print: with the pages, 1.1, 2.n
    screens, 3.n Fiber, 4.n pull, 5.n hardware; without them, pull 3.n and
    hardware 4.n - never a hole - and the Overview's CONTENTS lists the same;
  - they can never disagree with the rest of the binder: every link drawn
    is a row of the processor page's Fiber connections table (the output,
    the breakout, the strands at either end), and every strand is on the
    link the processor pages' strand maps put it on;
  - the fiber cables to pull, which the compact sheet listed, are the show
    pull list's rows and print there;
  - the Border and title block switch, on or off: off, the pages take the
    column's room and the bubble names the sheet;
  - that much fiber - sixteen processors - takes the pages it needs, and
    nothing drawn leaves the drawing area on any sheet.

Run: python scripts/run_tests.py --files tests/test_binder_fiber_page.py
"""

import os
import re
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))
sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_fiber_connections import SEED_JS  # noqa: E402
from test_binder_ink import RULE_JS, _struck  # noqa: E402
from test_binder_sheet_bounds import BOUNDS_JS, TOL, _offenders  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402
from conftest import open_app, replaces_show  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _opts(**kw):
    opts = {'sheet': 'tabloid', 'palette': 'colour', 'sides': {'power': True, 'data': True},
            'scope': {'kind': 'show'}, 'cover': True, 'pull': True, 'hardware': True,
            'fiber': True, 'titleBlock': True}
    opts.update(kw)
    return opts


SCREEN_KINDS = ('power', 'data', 'wiring')
HARDWARE_KINDS = ('service', 'distro', 'processor', 'totals')

PLAN_JS = """(opts) => window.app.planBinder(opts).map(p => ({
    number: p.number, kind: p.kind, title: p.title, scale: p.scale, fiber: p.fiber || null}))"""

# Every Fiber sheet painted: its record's ops, the texts it logged and its
# layout log.
PAINT_JS = """(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const out = [];
    plan.forEach((p, i) => {
        if (p.kind !== 'fiber') return;
        const r = app.renderBinderPage(opts, i);
        out.push({number: p.number, title: p.title, texts: r.texts, textInfo: r.textInfo,
                  scale: p.scale, fiber: p.fiber, titleBlock: r.titleBlock, bubble: r.bubble,
                  ops: r.record.ops});
    });
    return out;
}"""

# A show with that much fiber: `n` SX40s, each XD on its own processor's
# TAC (12, LC duplex, 300 ft), XD A's link with a 10 ft fan-out.
MANY_JS = replaces_show("""async (n) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits;
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'WALL', columns: 8, rows: 8,
                                       cabinet_width: 200, cabinet_height: 200});
    const last = (st) => st.processors[st.processors.length - 1];
    const cable = (st) => st.fiberCables[st.fiberCables.length - 1];
    for (let i = 0; i < n; i++) {
        let st = await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name: `RACK ${i + 1}`});
        const sx = last(st).id;
        const xds = last(st).slots[0].card.cvts.map(b => b.id);
        st = await j('POST', '/api/fiber-cables', {kind: 'tac', strands: 12, ft: 300,
                                                   connector: 'LC duplex', link: {boxId: xds[0], key: 'p1'}});
        const tac = cable(st);
        for (const b of xds.slice(1)) {
            await j('PUT', `/api/processors/${sx}/cvts/${b}/fiber-links/p1`, {cable: tac.id});
        }
        await j('PUT', `/api/processors/${sx}/cvts/${xds[0]}/fiber-links/p1`,
                {extension: {kind: 'fanout', ft: 10}});
    }
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('Fiber Page Seed');
    return (app._processorsResolved || []).length;
}""")


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    """The Fiber connections module's show - an SX40 with its backup unit
    (TAC A, TAC B, an opticalCON DUO, copper, a link with nothing picked),
    an H9 (a BiDi CVT10 on a TAC in numbers, a CVT4K-S on an MTP), an
    SQ200 with a QD-S and its backup - plus a 10 ft fan-out on XD A's X1."""
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    ids = pg.evaluate(SEED_JS)
    pg.evaluate("""async ([sx, box]) => {
        await fetch(`/api/processors/${sx}/cvts/${box}/fiber-links/p1`, {method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({extension: {kind: 'fanout', ft: 10}})});
        await window.app.refreshProcessors();
    }""", [ids['sx'], ids['xds'][0]])
    from conftest import settled
    settled(pg, lambda: pg.evaluate(
        "(sq) => !!(window.app._processorsResolved || []).find(p => p.id === sq)", ids['sq']),
        bool, 5000)
    # WALL SR, NOVA, SQ A and DUAL each carry a screen
    assert pg.evaluate(FEED_JS) == 4
    ids['errors'] = errors
    yield pg, ids
    context.close()


# ── the page is there only with fiber ────────────────────────────────────

def test_the_pages_print_only_with_fiber_right_after_the_screens(page):
    pg, ids = page
    plan = pg.evaluate(PLAN_JS, _opts())
    kinds = [p['kind'] for p in plan]
    at = kinds.index('fiber')
    fiber = [p for p in plan if p['kind'] == 'fiber']
    # right behind the last screen sheet, in one run, ahead of every pull
    # and hardware one
    assert at == 1 + max(i for i, k in enumerate(kinds) if k in SCREEN_KINDS), kinds
    assert at + len(fiber) == kinds.index('pull') < kinds.index('processor'), kinds
    # the drawings, then the strand maps: a Cat cable is drawn last and has
    # no strands to map
    assert [(p['number'], p['title']) for p in fiber] == [
        ('3.1', 'Fiber · TAC A, TAC B, DUO 1, TAC C, MTP A'), ('3.2', 'Fiber · TAC D, Cat6 1'),
        ('3.3', 'Fiber strands · TAC A, TAC B'), ('3.4', 'Fiber strands · DUO 1, TAC C'),
        ('3.5', 'Fiber strands · MTP A, TAC D')], fiber
    # every processor that feeds a breakout box is drawn, its backup one in
    # a block of its own; the DUAL H9 has boxes but nothing picked, so no
    # link to draw
    drawn = {u for p in fiber if p['fiber']['page'] == 'drawing' for u in p['fiber']['units']}
    assert drawn == {'WALL SR', 'WALL SR BU', 'NOVA', 'SQ A'}, drawn
    # the Fiber checkbox off, a single screen's set: no page
    assert 'fiber' not in [p['kind'] for p in pg.evaluate(PLAN_JS, _opts(fiber=False))]
    layer = pg.evaluate("window.app.project.layers[0].id")
    assert 'fiber' not in [p['kind'] for p in pg.evaluate(
        PLAN_JS, _opts(scope={'kind': 'screen', 'layerId': layer}))]
    # the same show with no fiber cable (copper and empty links only, read
    # in the page; nothing is written): no page, and no checkbox offered
    out = pg.evaluate("""(opts) => {
        const app = window.app;
        const keep = app.project.fiberCables;
        app.project.fiberCables = [];
        try {
            return {uses: app.binderUsesFiber(),
                    kinds: app.planBinder(opts).map(p => p.kind)};
        } finally { app.project.fiberCables = keep; }
    }""", _opts())
    assert out['uses'] is False and 'fiber' not in out['kinds'], out
    assert pg.evaluate("window.app.binderUsesFiber()") is True
    assert ids['errors'] == []


def _subject(kind):
    if kind in SCREEN_KINDS:
        return 'screens'
    if kind in ('overview', 'contents', 'facts'):
        return 'overview'
    return 'hardware' if kind in HARDWARE_KINDS else kind


def _series(plan):
    """[(subject, series)] in print order, each series' sheets checked to run
    n.1, n.2 ... with no hole."""
    runs = []
    for p in plan:
        major, minor = p['number'].split('.')
        subject = _subject(p['kind'])
        if not runs or runs[-1][0] != subject:
            runs.append((subject, major, []))
        assert runs[-1][1] == major, (p, plan)
        runs[-1][2].append(int(minor))
    for subject, major, minors in runs:
        assert minors == list(range(1, len(minors) + 1)), (subject, major, minors)
    return [(subject, major) for subject, major, _m in runs]


# The Overview's CONTENTS, every (number, title) row as the sheet prints it,
# in the order it prints them - from its first CONTENTS heading on (it may
# run in columns, "CONTENTS 1", "CONTENTS 2"), each sheet number followed by
# its title - and the plan's own (number, title) to hold them to.
CONTENTS_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts).map(p => [p.number, p.sheetTitle]);
    const texts = app.renderBinderPage(opts, 0).texts;
    const c = texts.findIndex(t => /^CONTENTS( \d+)?$/.test(t));
    const listed = [];
    if (c >= 0) {
        for (let i = c; i < texts.length - 1; i++) {
            if (/^\d+\.\d+$/.test(texts[i])) listed.push([texts[i], texts[i + 1]]);
        }
    }
    return {plan, listed};
}"""


def test_the_sheets_number_in_print_order_fiber_3_pull_4_hardware_5_and_no_gap_without_it(page):
    """With the Fiber page: 1.1 the Overview, 2.n the screens, 3.n Fiber,
    4.n pull, 5.n hardware. Without it (the checkbox off) pull stays 3.n and the
    hardware 4.n, as before the page moved; with the pull sheets off the
    hardware follows the Fiber page as 4.n. The CONTENTS lists the same
    numbers in the same order."""
    pg, ids = page
    with_fiber = pg.evaluate(PLAN_JS, _opts())
    assert _series(with_fiber) == [('overview', '1'), ('screens', '2'), ('fiber', '3'),
                                   ('pull', '4'), ('hardware', '5')],         [(p['kind'], p['number']) for p in with_fiber]
    without = pg.evaluate(PLAN_JS, _opts(fiber=False))
    assert _series(without) == [('overview', '1'), ('screens', '2'), ('pull', '3'),
                                ('hardware', '4')], [(p['kind'], p['number']) for p in without]
    # the same sheets either way, the Fiber page aside
    assert [(p['kind'], p['title']) for p in without] ==         [(p['kind'], p['title']) for p in with_fiber if p['kind'] != 'fiber']
    no_pull = pg.evaluate(PLAN_JS, _opts(pull=False))
    assert _series(no_pull) == [('overview', '1'), ('screens', '2'), ('fiber', '3'),
                                ('hardware', '4')], [(p['kind'], p['number']) for p in no_pull]
    # the Overview's contents: every sheet, in this order, by these numbers
    for opts, plan in ((_opts(), with_fiber), (_opts(fiber=False), without)):
        out = pg.evaluate(CONTENTS_JS, opts)
        assert out['listed'] == out['plan'], out
        assert [n for n, _t in out['listed']] == [p['number'] for p in plan], out
    listed = pg.evaluate(CONTENTS_JS, _opts())['listed']
    assert [row[0] for row in listed if row[1].startswith('FIBER')] == ['3.1', '3.2', '3.3', '3.4', '3.5'], listed
    assert listed.index(['3.2', 'FIBER · TAC D, CAT6 1']) == [p['kind'] for p in with_fiber].index('fiber') + 1, listed
    assert ids['errors'] == []


def test_the_dialog_offers_the_fiber_tick_only_with_fiber(page):
    pg, _ids = page
    try:
        pg.evaluate("window.app.openExportModal('binder')")
        pg.wait_for_function("document.getElementById('export-format').value === 'binder'")
        shown = pg.evaluate("""() => {
            const l = document.getElementById('export-binder-fiber-label');
            return {display: l.style.display, ticked: document.getElementById('export-binder-fiber').checked,
                    opts: window.app.readBinderOptions().fiber};
        }""")
        assert shown == {'display': 'flex', 'ticked': True, 'opts': True}, shown
        hidden = pg.evaluate("""() => {
            const app = window.app;
            const keep = app.project.fiberCables;
            app.project.fiberCables = [];
            try {
                app.syncBinderControls();
                return document.getElementById('export-binder-fiber-label').style.display;
            } finally { app.project.fiberCables = keep; app.syncBinderControls(); }
        }""")
        assert hidden == 'none', hidden
    finally:
        pg.evaluate("document.getElementById('export-modal').style.display = 'none'")


# ── it reads exactly what the rest of the binder reads ───────────────────

COMPARE_JS = """() => {
    const app = window.app;
    const page = app.binderFiberPage();
    const procs = (app._processorsResolved || []).map(proc => {
        const title = app._bProcessorTitle(proc);
        return {title, rows: app._bFiberConnectionRows(proc, title)
            .filter(r => r.link && (r.link.cable || r.link.copper))
            .map(r => ({cells: r.cells,
                        p: ((r.parts || {})[2] || []).map(x => x.text),
                        // (an extension's mode line is its own, the drawing's label)
                        b: ((r.parts || {})[4] || []).filter(x => !x.mode).map(x => x.text)}))};
    }).filter(p => p.rows.length);
    // the processor pages' strand maps: strand -> "box · link", and spares
    // (by the LINK column: an MTP's map has its legs at the breakout first)
    const maps = {};
    for (const proc of app._processorsResolved || []) {
        for (const m of app._bStrandMaps(proc)) {
            const at = m.cols.findIndex(c => c.title === 'link');
            maps[m.title] = m.rows.map(r => r.cells[at]);
        }
    }
    const list = app.buildPullSheet();
    return {page, procs, maps,
            totals: (list.totals || []).map(r => ({type: r.type, length: r.length, qty: r.qty, label: r.label || ''})),
            cables: app.getFiberCables().map(c => ({id: c.id, title: app._bStrandMapTitle(c),
                                                    type: app.fiberCableTypeText(c), strands: c.strands}))};
}"""


def test_every_link_is_a_row_of_the_processor_pages_table(page):
    pg, _ids = page
    got = pg.evaluate(COMPARE_JS)
    page_procs = got['page']['procs']
    assert [p['title'] for p in page_procs] == [p['title'] for p in got['procs']]
    for mine, theirs in zip(page_procs, got['procs']):
        assert len(mine['links']) == len(theirs['rows']), (mine['title'], mine['links'], theirs['rows'])
        for link, row in zip(mine['links'], theirs['rows']):
            assert link['output'] == row['cells'][0], (link, row)
            assert link['breakout'] == row['cells'][3], (link, row)
            if row['cells'][2] in ('Cat6A', 'Cat6', 'Cat5e'):
                # copper plugs in its kind at either end, as the table has it
                kind = row['cells'][2]
                assert link['atProcessor'] == [kind] and link['atBreakout'] == [kind], link
                continue
            # the processor end is the table's, without an MTP's breakout
            # and patch cable lines after its strands
            mtp = [t for t in row['p'] if t.startswith('Patch cable') or t.startswith('MTP breakout')]
            assert link['atProcessor'] == [t for t in row['p'] if t not in mtp], (link, row)
            # the breakout end is the table's, without the extension's
            # lines (the drawing gives the extension its own column)
            ext = [t for t in row['b'] if t.startswith('ext ') or ' to ' in t]
            assert link['atBreakout'] == [t for t in row['b'] if t not in ext], (link, row)
            if ext:
                assert link['extension'].startswith(ext[0].replace('ext ', '', 1)), (link, row)
    # the WALL SR rows: the backup listed with its main, output by output,
    # the TAC pair flipped, the DUO crossing inside, XD A's fan-out
    sr = page_procs[0]
    assert sr['title'] == 'WALL SR' and sr['backup'] == 'WALL SR BU', sr
    first = sr['links'][0]
    assert first['output'] == 'WALL SR · trunk A' and first['breakout'] == 'X1 on XD A', first
    assert first['atProcessor'] == ['1 Blue', '2 Orange'] and first['atBreakout'] == ['2 Orange', '1 Blue'], first
    assert first['extension'] == "Fan-out 10'" and first['cable'] == "TAC A · TAC 12 · 500'", first
    assert sr['links'][1]['output'] == 'WALL SR BU · trunk A', sr['links'][1]
    duo = [x for x in sr['links'] if x['breakout'] == 'X1 on XD C'][0]
    assert duo['atBreakout'][-1] == 'crosses inside' and duo['cable'].endswith('no length'), duo
    # nothing picked is not a link: XD C's X2 is not drawn
    assert not [x for x in sr['links'] if x['breakout'] == 'X2 on XD C'], sr['links']


def test_the_strand_maps_match_the_processor_pages(page):
    """Each cable's strands sit on the same box and link as the processor
    pages' strand maps put them, and the spares are the same strands."""
    pg, _ids = page
    got = pg.evaluate(COMPARE_JS)
    by_id = {c['id']: c for c in got['cables']}
    links = [x for p in got['page']['procs'] for x in p['links']]
    assert got['page']['cables'], 'no strand map'
    for spec in got['page']['cables']:
        cable = by_id[spec['id']]
        assert cable['title'] == f"Strand map · {spec['name']} · {spec['kind']} · {spec['length']}", spec
        theirs = got['maps'][cable['title']]
        assert len(theirs) == len(spec['strands']), (cable, theirs)
        # strand -> "box · link" on the processor pages ("XD A · X1", with
        # an extension's note after it)
        want = [re.split(' · (?:ext|MTP breakout) ', t)[0] for t in theirs]
        mine = [f"{x['box']} · {x['input']}" if x.get('box') else 'spare' for x in spec['strands']]
        assert mine == want, (spec['name'], mine, want)
        assert spec['spare'] == want.count('spare') and spec['used'] == len(want) - spec['spare'], spec
        # and on the link the drawing has it on
        drawn = {n: (x['box'], x['input']) for x in links if x['cableId'] == spec['id'] for n in x['strands']}
        assert drawn == {x['n']: (x['box'], x['input']) for x in spec['strands'] if x.get('box')}, (spec, drawn)


def test_the_fiber_cables_to_pull_print_on_the_show_pull_list(page):
    """The compact sheet had them in a table of its own: each was a row of
    the show's pull list, and is there still - every fiber cable a link
    takes, and the extension."""
    pg, _ids = page
    got = pg.evaluate(COMPARE_JS)
    types = {c['type'] for c in got['cables'] if any(
        x['cableId'] == c['id'] for p in got['page']['procs'] for x in p['links'])}
    assert len(types) >= 4, types
    totals = {r['type'] for r in got['totals']}
    assert types <= totals and any(t.startswith('Fan-out') for t in totals), (types, totals)
    texts = pg.evaluate("""(opts) => {
        const app = window.app;
        return app.planBinder(opts).flatMap((p, i) => (['pull', 'processor', 'totals'].includes(p.kind)
            ? app.renderBinderPage(opts, i).texts : []));
    }""", _opts())
    said = ' '.join(texts)
    for t in types:
        assert t in said, (t, texts)
    assert not [t for p in pg.evaluate(PAINT_JS, _opts()) for t in p['texts'] if 'PULL LIST' in t.upper()]


# ── on the sheet ─────────────────────────────────────────────────────────

def test_the_sheets_draw_every_link_whole_and_strike_nothing(page):
    pg, _ids = page
    for palette in ('colour', 'printer'):
        pages = pg.evaluate(PAINT_JS, _opts(palette=palette))
        drawings = [p for p in pages if p['fiber']['page'] == 'drawing']
        for sheet in drawings:
            for head in ('PROCESSOR', 'OUTPUT', 'AT THE PROCESSOR', 'CABLE', 'AT THE BREAKOUT', 'BREAKOUT BOX'):
                assert head in sheet['texts'], (head, sheet['texts'][:40])
        texts = [t for p in pages for t in p['texts']]
        # XD A's fan-out, its length over the dashed line, beside MTP A's
        # breakouts, plugged straight in: the column is headed for it
        assert 'FAN-OUT' in drawings[0]['texts'] and "10'" in drawings[0]['texts'], drawings[0]['texts']
        assert 'TAC 12 · ST' in texts and "500'" in texts, texts
        # one strand on its own carries both ways
        assert texts.count('TX/RX') == 2, texts
        # nothing cut, no em dash
        assert not [t for t in texts if t.endswith(chr(0x2026)) or chr(0x2014) in t], texts
        report = pg.evaluate(RULE_JS, [_opts(palette=palette, cover=False)])
        bad = _struck([p for p in report if p['kind'] == 'fiber'])
        assert not bad, '\n' + '\n'.join(bad)


def test_the_strands_line_up_in_their_plugs(page):
    """Every swatch at one end of a drawing is in one column, its strand's
    name beside it (the approved drawing, 2026-12-16)."""
    pg, _ids = page
    ops = pg.evaluate(PAINT_JS, _opts())[0]['ops']
    names = [o for o in ops if o['op'] == 'text' and o['text'] in ('1 Blue', '2 Orange', '3 Green', '4 Brown', 'Rack A')]
    assert len(names) >= 16, names
    columns = sorted({round(o['x']) for o in names})
    assert len(columns) == 2, columns
    for o in names:
        beside = [q for q in ops if q['op'] == 'rect' and q.get('stroke') and abs(q['w'] - q['h']) < 1
                  and q['y'] < o['y'] < q['y'] + q['h'] + 4 and 0 < o['x'] - (q['x'] + q['w']) < o['size']]
        assert len(beside) == 1, (o, beside)


def test_the_title_block_on_or_off(page):
    """On, each sheet wears the title block and names itself in it; off,
    there is no block, the drawing gets the whole width and is drawn larger
    on a letter sheet, and the view bubble names the sheet."""
    pg, _ids = page
    on = pg.evaluate(PAINT_JS, _opts(titleBlock=True, sheet='letter'))
    off = pg.evaluate(PAINT_JS, _opts(titleBlock=False, sheet='letter'))
    last = on[-1]
    assert last['titleBlock'] and 'Sheet Number' in last['texts'], last['texts'][-30:]
    assert last['title'].upper() in ' '.join(last['texts'][-30:]), last['texts'][-30:]
    assert not off[0]['titleBlock'] and 'Sheet Number' not in off[0]['texts'], off[0]['texts'][-30:]
    for p in off:
        assert p['bubble'] and p['bubble']['name'] == p['title'].upper(), p['bubble']
    assert off[0]['scale'] > on[0]['scale'], (on[0]['scale'], off[0]['scale'])


# ── never past the sheet ────────────────────────────────────────────────

SHEETS = ('letter', 'a4', 'tabloid', 'a3', 'archc', 'archd')


def _past_the_sheet(pg, **kw):
    """Every mark a Fiber page draws outside its drawing area."""
    return _offenders([p for p in pg.evaluate(BOUNDS_JS, [_opts(pull=False, hardware=False, cover=False, **kw), TOL])
                       if p['kind'] == 'fiber'])


@pytest.mark.parametrize('sheet', SHEETS)
def test_the_pages_never_run_past_the_drawing_area(page, sheet):
    """Owner, 2026-11-13: at letter the Fiber drawing ran under the title
    block. On every sheet, with the block on or off, not one mark of it
    stands outside the drawing area."""
    pg, _ids = page
    for tb in (True, False):
        bad = _past_the_sheet(pg, sheet=sheet, titleBlock=tb)
        assert not bad, (sheet, tb, bad)


# ── that much fiber ──────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def many(page):
    """Sixteen SX40s with long names, four XDs each, every XD on its
    processor's TAC 12 (the seeded show is replaced; the module's guard puts
    the project back)."""
    pg, ids = page
    assert pg.evaluate(MANY_JS, 16) == 16
    pg.evaluate("""async () => {
        for (const p of window.app.project.processors || []) {
            await fetch(`/api/processors/${p.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({name: `VIDEO WORLD ${p.name} FRONT OF HOUSE`})});
        }
        await window.app.refreshProcessors();
    }""")
    # every processor carries a screen, or the binder leaves it off
    assert pg.evaluate(FEED_JS) == 16
    return pg


def test_that_much_fiber_takes_the_pages_it_needs(many):
    """Every processor drawn once, in tray order, and every cable's strands
    mapped once, at one size of type throughout."""
    pg = many
    for sheet, tb in (('tabloid', True), ('tabloid', False), ('letter', False)):
        plan = [p for p in pg.evaluate(PLAN_JS, _opts(sheet=sheet, titleBlock=tb)) if p['kind'] == 'fiber']
        for kind in ('drawing', 'strands'):
            pages = [p for p in plan if p['fiber']['page'] == kind]
            assert len({p['scale'] for p in pages}) == 1, (sheet, tb, kind, [p['scale'] for p in pages])
            cables = [c['name'] for p in pages for c in p['fiber']['cables']]
            assert len(cables) == 16 and len(set(cables)) == 16, (sheet, tb, kind, cables)
        units = [u for p in plan if p['fiber']['page'] == 'drawing' for u in p['fiber']['units']]
        assert units == [f'VIDEO WORLD RACK {i} FRONT OF HOUSE' for i in range(1, 17)], (sheet, tb, units)
        # two TAC 12s to a drawing; the maps' rows are taller for the long
        # names, so one map may take a page
        assert all(len(p['fiber']['cables']) == 2 for p in plan if p['fiber']['page'] == 'drawing'), (sheet, tb, plan)


@pytest.mark.parametrize('sheet', SHEETS)
def test_that_much_fiber_never_runs_past_the_drawing_area(many, sheet):
    pg = many
    for tb in (True, False):
        bad = _past_the_sheet(pg, sheet=sheet, titleBlock=tb)
        assert not bad, (sheet, tb, bad)

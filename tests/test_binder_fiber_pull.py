"""The binder's PULL LIST · FIBER sheet and the pick list's rows
(app-binder-fiber.js fiberPickRows) for runs over barrels (Layout View):

  - the sheet's three tables, FIBER CABLES, BARRELS, BREAKOUTS AND
    FAN-OUTS, and their counts, printed only where the show has a barrel;
  - one cable's rows (the Layout View tab's "Goes on the pick list");
  - the barrels counted as the server derives them (GET /api/fiber-signals);
  - the show pull sheet: each barrel at its location, each earlier leg's
    cable once where its barrel is, nothing doubled;
  - Simple mode prints the sheet as Full does.

LAYOUT_JS builds a show through the API, and the Fiber drawings' tests
(test_binder_fiber_drawings.py) build their barrel sheets from it too.

Run: python scripts/run_tests.py --files tests/test_binder_fiber_pull.py
"""

import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import processor_catalog as catalog  # noqa: E402
from conftest import open_app, replaces_show  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# A show of SX40s at locations, on cables joined by barrels, built from:
#   beaches: [name]
#   procs:   [{name, beach (index), boxes: {index: body, 'beach': index}}]
#   cables:  [cable body]
#   links:   [[proc, box, key, cable, [[via cable, barrel beach], ...], extension?]]
#   signals: [{name, type, from: {place (beach index), device, port}, to: {...},
#              legs: [[cable, barrel beach or null], ...]}]
LAYOUT_JS = replaces_show("""async (spec) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url} ${JSON.stringify(body)}: ${out.error || r.status}`);
            return out;
        });
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables; delete proj.fiberSignals;
    delete proj.pullSheetEdits; delete proj.binder;
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'WALL', columns: 8, rows: 8, cabinet_width: 200, cabinet_height: 200});
    const beaches = [];
    for (const name of spec.beaches || []) beaches.push((await j('POST', '/api/beaches', {name})).beach.id);
    const last = (list) => list[list.length - 1];
    const procs = [];
    for (const p of spec.procs) {
        const made = last((await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name: p.name})).processors);
        const boxes = made.slots[0].card.cvts.map(b => b.id);
        procs.push({id: made.id, boxes});
        if (p.beach != null) await j('PUT', `/api/processors/${made.id}`, {beachId: beaches[p.beach]});
        for (const [i, body] of Object.entries(p.boxes || {})) {
            const {beach, ...rest} = body;
            if (beach != null) rest.beachId = beaches[beach];
            await j('PUT', `/api/processors/${made.id}/cvts/${boxes[i]}`, rest);
        }
    }
    const cables = [];
    for (const body of spec.cables) cables.push(last((await j('POST', '/api/fiber-cables', body)).fiberCables).id);
    for (const [p, b, key, to, via, ext] of spec.links) {
        const url = `/api/processors/${procs[p].id}/cvts/${procs[p].boxes[b]}/fiber-links/${key}`;
        const body = {cable: cables[to]};
        if (via && via.length) body.via = via.map(([c, at]) => ({cable: cables[c], at: beaches[at]}));
        await j('PUT', url, body);
        if (ext) await j('PUT', url, {extension: ext});
    }
    const place = (end) => ({...end, place: end.place == null ? null : beaches[end.place]});
    for (const s of spec.signals || []) {
        await j('POST', '/api/fiber-signals', {name: s.name, type: s.type, from: place(s.from), to: place(s.to),
            legs: s.legs.map(([c, at]) => (at == null ? {cable: cables[c]} : {cable: cables[c], at: beaches[at]}))});
    }
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_layout');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.renderHardwareDock();
    return {procs, cables, beaches};
}""")


def _tac(n, name, ft, **kw):
    return dict({'kind': 'tac', 'strands': n, 'ft': ft, 'connector': 'LC duplex', 'duplex': True, 'name': name}, **kw)


# The mockup's show: HL CHAT and HL DELAY at Video World, a TAC 12 to HL
# Truss, a barrel there onto a TAC 4 to Screen C (XD A and XD B) and one to
# Screen H (XD A); a camera's SDI to the truss on the TAC 12 alone, and a
# network line over both to Screen H. A plain TAC 24 for USR besides,
# with fan-outs.
MOCK = {
    'beaches': ['Video World', 'HL Truss', 'Screen C', 'Screen H', 'USR'],
    'procs': [{'name': 'HL CHAT', 'beach': 0, 'boxes': {'0': {'beach': 2}, '1': {'beach': 2}}},
              {'name': 'HL DELAY', 'beach': 0, 'boxes': {'0': {'beach': 3}}},
              {'name': 'USR', 'beach': 0, 'boxes': {'0': {'beach': 4}, '1': {'beach': 4}}}],
    'cables': [_tac(12, 'VW-HL TRUSS', 300), _tac(4, 'HL TRUSS-C', 150), _tac(4, 'HL TRUSS-H', 120),
               _tac(24, 'TAC A', 1000)],
    'links': [[0, 0, 'p1', 1, [[0, 1]]], [0, 1, 'p1', 1, [[0, 1]]], [1, 0, 'p1', 2, [[0, 1]]],
              [2, 0, 'p1', 3, [], {'kind': 'fanout', 'ft': 50}], [2, 1, 'p1', 3, [], {'kind': 'fanout', 'ft': 50}]],
    'signals': [{'name': 'CAM 1', 'type': 'sdi-12g', 'from': {'place': 0, 'device': 'Router', 'port': 'OUT 3'},
                 'to': {'place': 1, 'device': 'Camera 1', 'port': 'IN'}, 'legs': [[0, None]]},
                {'name': 'PROD NET', 'type': 'network', 'from': {'place': 0, 'device': 'Switch'},
                 'to': {'place': 3, 'device': 'Switch H'}, 'legs': [[0, 1], [2, None]]}],
}


def _opts(**kw):
    opts = {'sheet': 'letter', 'palette': 'colour', 'sides': {'power': False, 'data': True},
            'scope': {'kind': 'show'}, 'cover': False, 'pull': False, 'hardware': False,
            'fiber': True, 'wiring': False, 'titleBlock': False}
    opts.update(kw)
    return opts


PAGES_JS = """(opts) => {
    const app = window.app;
    return app.planBinder(opts).map((p, i) => ({p, i})).filter(x => x.p.kind === 'fiber').map(({p, i}) => {
        const r = app.renderBinderPage(opts, i);
        return {number: p.number, title: p.title, sheetTitle: p.sheetTitle, texts: r.texts, drawn: r.fiber};
    });
}"""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    context.close()


def _show(pg, spec):
    ids = pg.evaluate(LAYOUT_JS, spec)
    assert pg.evaluate(FEED_JS) == len(spec['procs'])
    return ids


def _pull_pages(pg, **kw):
    return [p for p in pg.evaluate(PAGES_JS, _opts(**kw)) if (p['drawn'] or {}).get('page') == 'pull']


def test_the_pull_list_sheet_counts_the_fiber_the_barrels_and_the_fan_outs(page):
    pg = page
    _show(pg, MOCK)
    pages = _pull_pages(pg)
    assert len(pages) == 1, [p['title'] for p in pg.evaluate(PAGES_JS, _opts())]
    sheet = pages[0]
    assert sheet['title'] == 'Pull list · Fiber, barrels, breakouts'
    assert sheet['sheetTitle'] == 'PULL LIST · FIBER'
    drawn = sheet['drawn']
    # four cables, the TAC 12 and both TAC 4s among them; each barrel a
    # duplex pair of a run (three box links and the network line), the
    # SDI on the TAC 12 alone (strand 7, its pair's 8 left spare) crossing
    # none; two fan-outs
    assert drawn['counts'] == {'cables': 4, 'barrels': 4, 'breakouts': 2}
    by = {r['label']: r for r in drawn['cables']}
    assert by['VW-HL TRUSS'] == {'qty': 1, 'type': 'TAC 12 · LC duplex', 'label': 'VW-HL TRUSS',
                                 'from': 'Video World', 'to': 'HL Truss', 'length': "300'"}
    assert by['HL TRUSS-C']['from'] == 'HL Truss' and by['HL TRUSS-C']['to'] == 'Screen C'
    assert by['HL TRUSS-H']['to'] == 'Screen H'
    assert by['TAC A']['type'] == 'TAC 24 · LC duplex' and by['TAC A']['to'] == 'USR'
    assert drawn['barrels'] == [{'qty': 4, 'type': 'LC duplex barrel', 'where': 'HL Truss',
                                 'joins': 'VW-HL TRUSS #1-6, 9-10 to HL TRUSS-C #1-4, HL TRUSS-H #1-4'}]
    assert drawn['breakouts'] == [{'qty': 2, 'type': "Fan-out · LC duplex to LC duplex · 50'", 'where': 'USR',
                                   'for': 'XD A, XD B'}]
    said = ' '.join(sheet['texts'])
    for word in ('FIBER CABLES · 4', 'BARRELS · 4', 'BREAKOUTS AND FAN-OUTS · 2', 'LC duplex barrel',
                 'VW-HL TRUSS #1-6, 9-10 to HL TRUSS-C #1-4, HL TRUSS-H #1-4'):
        assert word in said, word
    # no dash but the middle dot and the hyphen in our own words
    assert not [t for t in sheet['texts'] if '\u2013' in t or '\u2014' in t]
    assert not pg.errors, pg.errors


def test_the_mode_goes_with_the_type_and_reaches_a_trunk_only_a_barrel_run_takes(page):
    """A box that states its mode gives it to every cable its runs take,
    the TAC 12 its links reach only over a barrel too (fiberCableMode), and
    to the barrels. (An SX40's XD states none: one is read as single mode
    here, as a NovaStar box would state it.)"""
    pg = page
    _show(pg, MOCK)
    rows = pg.evaluate("""() => {
        const app = window.app;
        const box = app._fiberAllBoxes().find(b => (b.box.fiberLinks || {}).p1 && b.box.fiberLinks.p1.via).box;
        box.fiberMode = 'single';
        try { return app.fiberPickRows(); } finally { delete box.fiberMode; }
    }""")
    by = {r['label']: r for r in rows['cables']}
    assert by['VW-HL TRUSS']['type'] == 'TAC 12 · LC duplex · Single mode'
    assert by['HL TRUSS-C']['type'] == 'TAC 4 · LC duplex · Single mode'
    assert by['TAC A']['type'] == 'TAC 24 · LC duplex'
    assert rows['barrels'][0]['type'] == 'LC duplex barrel · Single mode'


def test_one_cables_rows_for_the_layout_tab(page):
    pg = page
    ids = _show(pg, MOCK)
    rows = pg.evaluate("(id) => window.app.fiberPickRows(id)", ids['cables'][2])
    assert [r['label'] for r in rows['cables']] == ['HL TRUSS-H']
    assert rows['barrels'] == [{'qty': 2, 'type': 'LC duplex barrel', 'at': ids['beaches'][1], 'where': 'HL Truss',
                                'joins': 'VW-HL TRUSS #5-6, 9-10 to HL TRUSS-H #1-4',
                                'label': 'VW-HL TRUSS to HL TRUSS-H'}]
    assert rows['breakouts'] == [] and rows['counts'] == {'cables': 1, 'barrels': 2, 'breakouts': 0}
    usr = pg.evaluate("(id) => window.app.fiberPickRows(id)", ids['cables'][3])
    assert usr['barrels'] == [] and usr['counts']['breakouts'] == 2


def test_the_barrels_are_counted_as_the_server_derives_them(page):
    pg = page
    _show(pg, MOCK)
    server = pg.evaluate("() => fetch('/api/fiber-signals').then(r => r.json()).then(d => d.barrels)")
    assert [(b['name'], len(b['barrels'])) for b in server] == [('HL Truss', 4)]
    mine = pg.evaluate("() => window.app.fiberPickRows().barrels")
    assert [(b['where'], b['qty']) for b in mine] == [('HL Truss', 4)]


def test_the_show_pull_sheet_has_the_barrels_and_the_trunk_once(page):
    pg = page
    _show(pg, MOCK)
    rows = pg.evaluate("""() => window.app.buildPullSheet().positions.map(p => ({
        name: p.name, rows: p.rows.map(r => ({type: r.type, length: r.length, qty: r.qty, label: r.label}))}))""")
    at = {p['name']: p['rows'] for p in rows}
    barrels = [(name, r) for name, rs in at.items() for r in rs if 'barrel' in r['type']]
    assert barrels == [('HL Truss', {'type': 'LC duplex barrel', 'length': 'EA', 'qty': 4,
                                     'label': 'VW-HL TRUSS to HL TRUSS-C, HL TRUSS-H'})]
    cables = [(name, r['label']) for name, rs in at.items() for r in rs if r['type'].startswith('TAC')]
    # every cable once: the trunk where its barrel is, each tail and the
    # TAC 24 where their boxes are
    assert sorted(c for _n, c in cables) == ['HL TRUSS-C', 'HL TRUSS-H', 'TAC A', 'VW-HL TRUSS']
    assert ('HL Truss', 'VW-HL TRUSS') in cables
    assert ('Screen C', 'HL TRUSS-C') in cables and ('Screen H', 'HL TRUSS-H') in cables


def test_a_show_with_no_barrel_has_no_fiber_pull_sheet_and_the_same_pull_rows(page):
    pg = page
    spec = dict(MOCK, links=[[0, 0, 'p1', 1, []], [1, 0, 'p1', 2, []]] + MOCK['links'][3:], signals=[])
    _show(pg, spec)
    assert _pull_pages(pg) == []
    rows = pg.evaluate("""() => window.app.buildPullSheet().positions.flatMap(p => p.rows)
        .filter(r => /barrel/i.test(r.type) || r.label === 'VW-HL TRUSS').length""")
    assert rows == 0


def test_simple_mode_prints_the_same_fiber_pull_sheet(page):
    pg = page
    _show(pg, MOCK)
    full = [(p['title'], p['texts']) for p in _pull_pages(pg)]
    simple = [(p['title'], p['texts']) for p in _pull_pages(pg, mode='simple', simpleMaps=True)]
    assert full and simple == full


def test_the_page_knows_the_signal_types_the_server_does(page):
    pg = page
    types = pg.evaluate("() => import('/static/js/fiber-strands.js').then(m => m.FIBER_SIGNAL_TYPES)")
    assert types == [dict(t) for t in catalog.FIBER_SIGNAL_TYPES]

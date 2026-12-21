"""The binder's PULL LIST · FIBER sheet and the pick list's rows
(app-binder-fiber.js fiberPickRows) for runs over the Fiber Plan's barrels:

  - the sheet's three tables, FIBER CABLES, BARRELS, BREAKOUTS AND
    FAN-OUTS, and their counts, printed only where the show has a barrel;
  - one cable's rows;
  - the barrels counted by the one rule the server keeps too
    (fiber_barrel_count / fiber_barrel_totals): one barrel for every
    strand through a location, LC duplex included (owner, 2026-12-21), one
    coupler for each two MTPs joined at a place;
  - the show pull sheet: each barrel at its location, each earlier leg's
    cable once where its barrel is, nothing doubled; a fiber the Fiber Plan
    holds that no run takes yet, and a trunk laid between places, pulled
    too;
  - Simple mode prints the sheet as Full does.

LAYOUT_JS builds a show through the API (barrels as the Fiber Plan tab
puts them, PUT /api/project/fiber-plan), and the Fiber drawings' tests
(test_binder_fiber_drawings.py, test_fiber_run_sheets.py) build their run
sheets from it too.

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
#   cables:  [cable body, its places as _from / _to beach indexes]
#   barrels: [{from: cable, to: cable or null, at: beach, fromStrands?, toStart?}]
#            (laid as they are, before the links)
#   links:   [[proc, box, key, cable, [[cable before, barrel beach], ...], extension?, strands?]]
#            - each cable before the box's goes on its next free strands
#            (whole pairs on duplex plugs) and a barrel at the beach joins
#            them, in order, to the next leg's, as the Fiber Plan tab lays
#            them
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
    delete proj.pullSheetEdits; delete proj.binder; delete proj.fiberPlan;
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
    for (const {_from, _to, ...body} of spec.cables) {
        if (_from != null) body.fromBeachId = beaches[_from];
        if (_to != null) body.toBeachId = beaches[_to];
        cables.push(last((await j('POST', '/api/fiber-cables', body)).fiberCables).id);
    }
    const { fiberLegIndex, fiberLinkLegs, fiberBarrelMap, fiberPlugIsDuplex } = await import('/static/js/fiber-strands.js');
    const barrels = [];
    const putBarrels = () => j('PUT', '/api/project/fiber-plan', {barrels});
    for (const b of spec.barrels || []) {
        const bar = {id: `bar${barrels.length + 1}`, from: cables[b.from], to: b.to == null ? null : cables[b.to],
                     beachId: b.at == null ? null : beaches[b.at]};
        if (b.fromStrands) bar.fromStrands = b.fromStrands;
        if (b.toStart) bar.toStart = b.toStart;
        barrels.push(bar);
    }
    if (barrels.length) await putBarrels();
    // the strands of a cable some leg, barrel or signal holds now
    const takenOn = async (cableId) => {
        const p2 = await j('GET', '/api/project');
        const st = await j('GET', '/api/processors');
        const index = fiberLegIndex(p2);
        const used = new Set();
        st.resolved.forEach(pr => pr.slots.forEach(s => ((s.card && s.card.cvts) || []).forEach(box =>
            Object.values(box.fiberLinks || {}).forEach(l => fiberLinkLegs(l, index).forEach(leg => {
                if (leg.cable === cableId) leg.strands.forEach(x => used.add(x));
            })))));
        barrels.forEach(bar => { if (bar.from === cableId) fiberBarrelMap(bar, index.cables.get(bar.to)).forEach(x => used.add(x)); });
        (p2.fiberSignals || []).forEach(sg => (sg.legs || []).forEach(leg => {
            if (leg.cable === cableId) leg.strands.forEach(x => used.add(x));
        }));
        return {used, cable: index.cables.get(cableId)};
    };
    for (const [p, b, key, to, via, ext, strands] of spec.links) {
        const url = `/api/processors/${procs[p].id}/cvts/${procs[p].boxes[b]}/fiber-links/${key}`;
        const st = await j('PUT', url, strands ? {cable: cables[to], strands} : {cable: cables[to]});
        if (ext) await j('PUT', url, {extension: ext});
        if (!via || !via.length) continue;
        let next = {cable: cables[to], strands: null};
        for (const pr of st.resolved) for (const s of pr.slots) for (const box of (s.card && s.card.cvts) || []) {
            if (box.id === procs[p].boxes[b]) next.strands = box.fiberLinks[key].strands;
        }
        for (let i = via.length - 1; i >= 0; i--) {
            const [c, at] = via[i];
            const {used, cable} = await takenOn(cables[c]);
            const n = next.strands.length, pick = [];
            const pairs = n === 2 && fiberPlugIsDuplex(cable);
            for (let s = 1; pick.length < n && s <= cable.strands; s += pairs ? 2 : 1) {
                if (pairs ? !used.has(s) && !used.has(s + 1) : !used.has(s)) pairs ? pick.push(s, s + 1) : pick.push(s);
            }
            const bar = {id: `bar${barrels.length + 1}`, from: cables[c], to: next.cable, beachId: beaches[at], fromStrands: pick};
            if (next.strands[0] > 1) bar.toStart = next.strands[0];
            barrels.push(bar);
            await putBarrels();
            next = {cable: cables[c], strands: pick};
        }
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
    # four cables, the TAC 12 and both TAC 4s among them; a barrel for
    # every strand of a run through HL Truss (three box links and the
    # network line, two strands each), the SDI on the TAC 12 alone (strand
    # 7, its pair's 8 left spare) crossing none; two fan-outs
    assert drawn['counts'] == {'cables': 4, 'barrels': 8, 'breakouts': 2}
    by = {r['label']: r for r in drawn['cables']}
    assert by['VW-HL TRUSS'] == {'qty': 1, 'type': 'TAC 12 · LC duplex', 'label': 'VW-HL TRUSS',
                                 'from': 'Video World', 'to': 'HL Truss', 'length': "300'"}
    assert by['HL TRUSS-C']['from'] == 'HL Truss' and by['HL TRUSS-C']['to'] == 'Screen C'
    assert by['HL TRUSS-H']['to'] == 'Screen H'
    assert by['TAC A']['type'] == 'TAC 24 · LC duplex' and by['TAC A']['to'] == 'USR'
    assert drawn['barrels'] == [{'qty': 8, 'type': 'LC duplex barrel', 'where': 'HL Truss',
                                 'joins': 'VW-HL TRUSS #1-6, 9-10 to HL TRUSS-C #1-4, HL TRUSS-H #1-4'}]
    assert drawn['breakouts'] == [{'qty': 2, 'type': "Fan-out · LC duplex to LC duplex · 50'", 'where': 'USR',
                                   'for': 'XD A, XD B'}]
    said = ' '.join(sheet['texts'])
    for word in ('FIBER CABLES · 4', 'BARRELS · 8', 'BREAKOUTS AND FAN-OUTS · 2', 'LC duplex barrel',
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
        const box = app._fiberAllBoxes().find(b => (b.box.fiberLinks || {}).p1
            && app.fiberRunLegs(b.box.fiberLinks.p1).length > 1).box;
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
    assert rows['barrels'] == [{'qty': 4, 'type': 'LC duplex barrel', 'at': ids['beaches'][1], 'where': 'HL Truss',
                                'joins': 'VW-HL TRUSS #5-6, 9-10 to HL TRUSS-H #1-4',
                                'label': 'VW-HL TRUSS to HL TRUSS-H'}]
    assert rows['breakouts'] == [] and rows['counts'] == {'cables': 1, 'barrels': 4, 'breakouts': 0}
    usr = pg.evaluate("(id) => window.app.fiberPickRows(id)", ids['cables'][3])
    assert usr['barrels'] == [] and usr['counts']['breakouts'] == 2


def test_the_barrels_are_counted_by_the_servers_rule(page):
    """The server lists the Fiber Plan's barrel records with each one's
    count (fiber_barrels); the pick list's total is theirs by the same rule,
    plus the network line's own join (a signal keeps its own legs)."""
    pg = page
    _show(pg, MOCK)
    server = pg.evaluate("() => fetch('/api/fiber-signals').then(r => r.json()).then(d => d.barrels)")
    assert [(b['name'], [(r['qty'], r['type'], r['per']) for r in b['barrels']]) for b in server] == [
        ('HL Truss', [(2, 'LC duplex', 'pair')] * 3)]
    mine = pg.evaluate("() => window.app.fiberPickRows().barrels")
    assert [(b['where'], b['qty']) for b in mine] == [('HL Truss', 3 * 2 + 2)]


def test_the_show_pull_sheet_has_the_barrels_and_the_trunk_once(page):
    pg = page
    _show(pg, MOCK)
    rows = pg.evaluate("""() => window.app.buildPullSheet().positions.map(p => ({
        name: p.name, rows: p.rows.map(r => ({type: r.type, length: r.length, qty: r.qty, label: r.label}))}))""")
    at = {p['name']: p['rows'] for p in rows}
    barrels = [(name, r) for name, rs in at.items() for r in rs if 'barrel' in r['type']]
    assert barrels == [('HL Truss', {'type': 'LC duplex barrel', 'length': 'EA', 'qty': 8,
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



# ── the one counting rule, and what else is pulled ──────────────────────

def _count_show(cable_kw, home=24, tail=4, **extra):
    """A TAC (or MTP) home run from Video World to HL Truss, a barrel there
    onto a breakout to XD A, XD A's link on the breakout."""
    home_body = dict(cable_kw, strands=home, name='HOME RUN', ft=300)
    tail_body = dict(cable_kw, strands=tail, name='BREAKOUT', ft=50)
    spec = {'beaches': ['Video World', 'HL Truss', 'Screen C'],
            'procs': [{'name': 'HL CHAT', 'beach': 0, 'boxes': {'0': {'beach': 2}}}],
            'cables': [home_body, tail_body],
            'barrels': [{'from': 0, 'to': 1, 'at': 1, 'fromStrands': list(range(1, tail + 1))}],
            'links': [[0, 0, 'p1', 1, []]], 'signals': []}
    spec.update(extra)
    return spec


def _barrel_rows(pg):
    return pg.evaluate("() => window.app.fiberPickRows().barrels.map(b => [b.where, b.qty, b.type])")


def _pull_rows(pg):
    rows = pg.evaluate("""() => window.app.buildPullSheet().positions.map(p => ({
        name: p.name, rows: p.rows.map(r => ({type: r.type, qty: r.qty, label: r.label}))}))""")
    return {p['name']: p['rows'] for p in rows}


@pytest.mark.parametrize('kind, want', [
    ({'kind': 'tac', 'connector': 'LC duplex'}, (4, 'LC duplex barrel')),
    ({'kind': 'tac', 'connector': 'ST'}, (4, 'ST barrel')),
    ({'kind': 'mtp'}, (1, 'MTP coupler')),
])
def test_a_tac_4_breakout_off_a_home_run_counts_by_its_plugs(page, kind, want):
    """A TAC 4 breakout off a TAC 24 home run is four barrels, one a strand,
    LC duplex and ST alike (owner, 2026-12-21: "barrels are one per strand,
    always"); an MTP onto an MTP one coupler - on PULL LIST · FIBER and the
    show pull sheet alike."""
    pg = page
    home, tail = (12, 12) if kind['kind'] == 'mtp' else (24, 4)
    spec = _count_show(kind, home, tail)
    if kind['kind'] == 'mtp':
        spec['barrels'][0]['fromStrands'] = list(range(1, 13))
    _show(pg, spec)
    qty, kind_word = want
    assert _barrel_rows(pg) == [['HL Truss', qty, kind_word]]
    at = _pull_rows(pg)
    assert [(r['qty'], r['type']) for r in at['HL Truss'] if 'barrel' in r['type'] or 'coupler' in r['type']] \
        == [(qty, kind_word)]
    # the home run once, at its barrel's place; the breakout at its box
    cables = [(name, r['label']) for name, rs in at.items() for r in rs if r['label'] in ('HOME RUN', 'BREAKOUT')]
    assert sorted(cables) == [('HL Truss', 'HOME RUN'), ('Screen C', 'BREAKOUT')]
    assert not pg.errors, pg.errors


def test_two_bidi_barrels_on_one_pair_are_two_barrels(page):
    """Two barrel records, one strand of the home run each (two BiDi runs,
    as the Fiber Plan tab lays them), onto the breakout's 1 and 2: two
    strands, two barrels, as the tab counts them."""
    pg = page
    spec = _count_show({'kind': 'tac', 'connector': 'LC duplex'},
                       barrels=[{'from': 0, 'to': 1, 'at': 1, 'fromStrands': [1]},
                                {'from': 0, 'to': 1, 'at': 1, 'fromStrands': [2], 'toStart': 2}],
                       links=[])
    _show(pg, spec)
    assert pg.evaluate("() => window.app.project.fiberPlan.barrels.length") == 2
    assert _barrel_rows(pg) == [['HL Truss', 2, 'LC duplex barrel']]
    barrels = [r for r in _pull_rows(pg)['HL Truss'] if 'barrel' in r['type']]
    assert [(r['qty'], r['type']) for r in barrels] == [(2, 'LC duplex barrel')]
    tab = pg.evaluate("() => window.app.project.fiberPlan.barrels.map(b => window.app.fiberBarrelPull(b).qty)")
    assert tab == [1, 1] and sum(tab) == 2


def test_a_fiber_the_plan_holds_and_a_laid_trunk_are_pulled_too(page):
    """A home run whose barrel no box is patched through yet, and a trunk
    laid between two places that no run takes (its fromBeachId and
    toBeachId), are on PULL LIST · FIBER and the show pull sheet."""
    pg = page
    spec = _count_show({'kind': 'tac', 'connector': 'LC duplex'}, links=[[0, 0, 'p1', 1, []]])
    spec['cables'] = spec['cables'] + [dict(kind='tac', connector='LC duplex', strands=12, name='SPARE HOME', ft=200),
                                       dict(kind='tac', connector='LC duplex', strands=12, name='LAID TRUNK', ft=150,
                                            _from=0, _to=2)]
    spec['barrels'] = spec['barrels'] + [{'from': 2, 'to': None, 'at': 1, 'fromStrands': [1, 2]}]
    _show(pg, spec)
    cables = pg.evaluate("() => window.app.fiberPickRows().cables.map(c => [c.label, c.from, c.to])")
    assert ['SPARE HOME', '', 'HL Truss'] in cables, cables
    assert ['LAID TRUNK', 'Video World', 'Screen C'] in cables, cables
    at = _pull_rows(pg)
    pulled = sorted((name, r['label']) for name, rs in at.items() for r in rs
                    if r['label'] in ('SPARE HOME', 'LAID TRUNK', 'HOME RUN'))
    assert pulled == [('HL Truss', 'HOME RUN'), ('HL Truss', 'SPARE HOME'), ('Screen C', 'LAID TRUNK')], pulled
    # an open barrel joins nothing yet: no barrel for it
    assert _barrel_rows(pg) == [['HL Truss', 4, 'LC duplex barrel']]

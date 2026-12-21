"""Every reader of a run reads its legs from the Fiber Plan's barrels, the
one barrel record (owner, 2026-12-20): a box's link stores only its box leg,
and the legs before it are read back through project.fiberPlan.barrels
(fiber_link_legs / fiberLinkLegs).

  - the phone patch page: a row per leg of a run over two barrels, each
    reading its own ends; checking off a leg before a barrel writes the
    Fiber Plan's checks (fiberPlan.patched, by the leg's strands), which a
    barrels save that keeps the leg keeps and one that takes it lets go;
  - the Strands window: the same run's leg on each of its three fibers, in
    the words the window has for a leg at a barrel, and a barrel's own
    strands that no box is patched through yet as a row of their own,
    never offered to a link.

Synthetic shows built here.

Run: <venv python> scripts/run_tests.py --files tests/test_fiber_plan_readers.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)

from conftest import open_app, replaces_show, settled  # noqa: E402

BOTH_OFF = {'processor': False, 'breakout': False}


def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def _plan(client):
    return _ok(client.get('/api/project')).get('fiberPlan') or {}


def _two_barrel_show(client):
    """Video World, Mid and HL Truss. An SX40 at Video World; XD A's run:
    a TAC 12 home run to Mid, a barrel there onto a TAC 8 to the truss, a
    barrel there onto a TAC 4 to the box. And an open barrel at Mid: the
    home run's 7 and 8 end there, nothing on from them yet."""
    def beach(name):
        return _ok(client.post('/api/beaches', json={'name': name}), 201)['beach']['id']

    def cable(name, strands):
        body = dict(kind='tac', strands=strands, name=name, connector='LC duplex', duplex=True)
        return _ok(client.post('/api/fiber-cables', json=body), 201)['fiberCables'][-1]['id']
    ids = {'vw': beach('Video World'), 'mid': beach('Mid'), 'truss': beach('HL Truss')}
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40', 'name': 'S1'}), 201)
    ids['pid'] = st['processors'][-1]['id']
    ids['xds'] = [b['id'] for b in st['processors'][-1]['slots'][0]['card']['cvts']]
    _ok(client.put(f"/api/processors/{ids['pid']}", json={'beachId': ids['vw']}))
    ids['home'], ids['mid_run'], ids['tail'] = cable('HOME', 12), cable('MID RUN', 8), cable('TAIL', 4)
    ids['barrels'] = [
        {'id': 'bar1', 'from': ids['home'], 'to': ids['mid_run'], 'beachId': ids['mid'], 'fromStrands': [3, 4]},
        {'id': 'bar2', 'from': ids['mid_run'], 'to': ids['tail'], 'beachId': ids['truss'], 'fromStrands': [1, 2]},
        {'id': 'bar3', 'from': ids['home'], 'to': None, 'beachId': ids['mid'], 'fromStrands': [7, 8]}]
    _ok(client.put('/api/project/fiber-plan', json={'barrels': ids['barrels']}))
    _ok(client.put(f"/api/processors/{ids['pid']}/cvts/{ids['xds'][0]}/fiber-links/p1",
                   json={'cable': ids['tail'], 'strands': [1, 2]}))
    return ids


def _cards(client):
    return {c['name']: c for c in _ok(client.get('/api/fiber-phone/cables'))['cables']}


def test_the_phone_page_has_a_row_for_each_leg_of_a_run_over_two_barrels(client):
    ids = _two_barrel_show(client)
    cards = _cards(client)
    assert list(cards) == ['HOME', 'MID RUN', 'TAIL']
    assert {n: (c['ends']['processor'], c['ends']['breakout']) for n, c in cards.items()} == {
        'HOME': ('Video World end', 'Mid end'),
        'MID RUN': ('Mid end', 'HL Truss end'),
        'TAIL': ('HL Truss end', 'Breakout end')}
    xa = f"{ids['xds'][0]}:p1"
    home, = cards['HOME']['rows']
    mid, = cards['MID RUN']['rows']
    tail, = cards['TAIL']['rows']
    assert [(r['id'], r['leg'], r['legs'], r['strands']) for r in (home, mid, tail)] == [
        (f"{xa}@{ids['home']}", 0, 3, [3, 4]), (f"{xa}@{ids['mid_run']}", 1, 3, [1, 2]), (xa, 2, 3, [1, 2])]
    box = f"{tail['title']} · X1"
    assert home['at']['processor'] == {'title': 'S1 · Trunk A', 'to': f'To {box} through Mid'}
    assert home['at']['breakout']['to'] == 'Barrel at Mid'
    assert mid['at']['processor']['to'] == 'Barrel at Mid'
    assert mid['at']['breakout']['to'] == 'Barrel at HL Truss'
    assert tail['at']['processor']['to'] == 'Barrel at HL Truss'
    assert all(r['patched'] == BOTH_OFF for r in (home, mid, tail))


def test_a_leg_before_a_barrel_is_checked_off_in_the_fiber_plan(client):
    ids = _two_barrel_show(client)
    mid = _cards(client)['MID RUN']['rows'][0]
    _ok(client.put(mid['url'], json={'end': 'breakout', 'patched': True, 'leg': 1,
                                     'cable': ids['mid_run'], 'strands': [1, 2]}))
    assert _plan(client)['patched'] == {ids['mid_run']: {'breakout': [1, 2]}}
    cards = _cards(client)
    assert cards['MID RUN']['rows'][0]['patched'] == {'processor': False, 'breakout': True}
    assert cards['HOME']['rows'][0]['patched'] == BOTH_OFF
    assert cards['TAIL']['rows'][0]['patched'] == BOTH_OFF
    # the link record holds only the box leg's own checks
    links = _ok(client.get('/api/processors'))['processors'][-1]['slots'][0]['card']['cvts'][0]['fiberLinks']
    assert 'patched' not in links['p1'] and 'via' not in links['p1']
    # a barrels save that keeps the leg (the open barrel let go) keeps it
    _ok(client.put('/api/project/fiber-plan', json={'barrels': ids['barrels'][:2]}))
    assert _plan(client)['patched'] == {ids['mid_run']: {'breakout': [1, 2]}}
    # one that moves the leg onto other strands lets it go: a check
    # belongs to the strand that was plugged in
    moved = [dict(ids['barrels'][0]), dict(ids['barrels'][1], fromStrands=[5, 6], toStart=1)]
    _ok(client.put('/api/project/fiber-plan', json={'barrels': moved}))
    assert 'patched' not in _plan(client)
    assert _cards(client)['MID RUN']['rows'][0]['strands'] == [5, 6]


# ── the Strands window ────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


SEED_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url}: ${out.error || r.status}`);
            return out;
        });
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'fiberSignals', 'fiberPlan', 'pullSheetEdits', 'snakes']) delete proj[k];
    await j('PUT', '/api/project', proj);
    const beach = async (name) => (await j('POST', '/api/beaches', {name})).beach.id;
    const out = {vw: await beach('Video World'), mid: await beach('Mid'), truss: await beach('HL Truss')};
    const st = await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name: 'S1'});
    const sx = st.processors[st.processors.length - 1];
    out.pid = sx.id;
    out.xds = sx.slots[0].card.cvts.map(b => b.id);
    await j('PUT', `/api/processors/${out.pid}`, {beachId: out.vw});
    await j('PUT', `/api/processors/${out.pid}/cvts/${out.xds[0]}`, {name: 'XD USR A'});
    const cable = async (name, strands) => {
        const made = await j('POST', '/api/fiber-cables', {kind: 'tac', strands, name, connector: 'LC duplex', duplex: true});
        return made.fiberCables[made.fiberCables.length - 1].id;
    };
    out.home = await cable('HOME', 12);
    out.midRun = await cable('MID RUN', 8);
    out.tail = await cable('TAIL', 4);
    await j('PUT', '/api/project/fiber-plan', {barrels: [
        {id: 'bar1', from: out.home, to: out.midRun, beachId: out.mid, fromStrands: [3, 4]},
        {id: 'bar2', from: out.midRun, to: out.tail, beachId: out.truss, fromStrands: [1, 2]},
        {id: 'bar3', from: out.home, to: null, beachId: out.mid, fromStrands: [7, 8]}]});
    await j('PUT', `/api/processors/${out.pid}/cvts/${out.xds[0]}/fiber-links/p1`, {cable: out.tail, strands: [1, 2]});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    app.renderHardwareDock();
    app.resetHistory('Fiber Plan Readers Seed');
    return out;
}""")

ROWS_JS = """() => [...document.querySelectorAll('#strands-modal .strands-row')].map(r => ({
    id: r.dataset.strandsRow, strands: r.dataset.strands.split(',').map(Number),
    cells: [...r.querySelectorAll('.strands-cell, .strands-input, .strands-tag')].map(c => c.textContent),
    cls: ['bad', 'moved', 'free', 'link'].filter(c => r.classList.contains('strands-' + c))}))"""


@pytest.fixture(scope="module")
def strands(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 1000})
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    ids = pg.evaluate(SEED_JS)
    yield pg, ids
    pg.evaluate("() => window.app.closeStrands()")
    context.close()


def _rows(pg, cable):
    pg.evaluate("(c) => window.app.openStrands(c)", cable)
    pg.locator('#strands-modal .strands-row').first.wait_for()
    return settled(pg, lambda: pg.evaluate(ROWS_JS), bool)


def test_the_strands_window_reads_each_leg_of_a_run_over_two_barrels(strands):
    pg, ids = strands
    xa = f"{ids['xds'][0]}:p1"
    home = {r['id']: r for r in _rows(pg, ids['home'])}
    assert home[xa]['strands'] == [3, 4]
    assert home[xa]['cells'] == ['S1 Trunk A', 'To barrel at Mid then XD USR A', 'X1', '']
    mid = {r['id']: r for r in _rows(pg, ids['midRun'])}
    assert mid[xa]['strands'] == [1, 2]
    assert mid[xa]['cells'] == ['From barrel at Mid S1 Trunk A', 'To barrel at HL Truss then XD USR A', 'X1', '']
    tail = {r['id']: r for r in _rows(pg, ids['tail'])}
    assert tail[xa]['cells'] == ['From barrel at HL Truss S1 Trunk A', 'XD USR A', 'X1', '']
    assert pg.errors == []


def test_a_barrels_own_strands_are_a_row_and_never_a_spare(strands):
    pg, ids = strands
    rows = _rows(pg, ids['home'])
    bar = next(r for r in rows if r['id'] == 'barrel:bar3')
    assert bar['strands'] == [7, 8] and 'link' in bar['cls']
    assert bar['cells'][:2] == ['', 'To barrel at Mid nothing on past it yet'], bar
    spare = pg.evaluate("(c) => window.app.fiberSpareStrands(window.app.getFiberCable(c))", ids['home'])
    assert 7 not in spare and 8 not in spare and 3 not in spare and spare[:2] == [1, 2]
    # the server agrees: a link put on the home run takes the first free pair
    # past what the run and the open barrel hold
    got = pg.evaluate("""async ([pid, box, cable]) => {
        const r = await fetch(`/api/processors/${pid}/cvts/${box}/fiber-links/p1`, {method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify({cable, strands: [7, 8]})});
        return [r.status, (await r.json()).error || ''];
    }""", [ids['pid'], ids['xds'][1], ids['home']])
    assert got[0] == 400 and 'barrel at Mid' in got[1], got
    assert pg.errors == []

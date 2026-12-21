"""The Strands window across barrels and for signals (app-strands.js,
app-fiber.js fiberStrandHolders).

A row is whatever is on a cable's strands, every run and every leg of one:
a box's link, the leg of a link before or after a Fiber Plan barrel (read
back through project.fiberPlan.barrels), a barrel's own strands no box is
patched through yet, a
signal's leg (project.fiberSignals), a spare, a bad strand. A leg that
plugs into a barrel reads "To barrel at HL Truss" or "From barrel at HL
Truss" at that end; a signal reads its places at its ends and "Comms ·
Network" for what it is, and the columns read From and To. Drag, drop and
the strand menu work on every one of them through the same routes, each
move on the leg on this cable only, by this cable's Plugs.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_strands_across_barrels.py
"""

import os
import re

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show, settled  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Video World, HL Truss and FOH. An SX40 (S1) at Video World. XD USR A over
# a TAC 12 (VW to Truss) to the truss, a barrel there, and a TAC 4 (Truss to
# XD) on to it; XD USR B on the TAC 12 alone; Comms, a network line from
# Switch 1 port 24 at Video World to FOH, over the TAC 12 and a TAC 4 (Truss
# to FOH) from the truss. Every TAC's Plugs as the argument says.
SEED_JS = replaces_show("""async (duplex) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'fiberSignals', 'fiberPlan', 'pullSheetEdits', 'snakes']) delete proj[k];
    await j('PUT', '/api/project', proj);
    const beach = async (name) => (await j('POST', '/api/beaches', {name})).beach.id;
    const out = {vw: await beach('Video World'), truss: await beach('HL Truss'), foh: await beach('FOH')};
    let st = await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name: 'S1'});
    const sx = st.processors[st.processors.length - 1];
    out.pid = sx.id;
    out.xds = sx.slots[0].card.cvts.map(b => b.id);
    await j('PUT', `/api/processors/${out.pid}`, {beachId: out.vw});
    for (let i = 0; i < 2; i++) await j('PUT', `/api/processors/${out.pid}/cvts/${out.xds[i]}`, {name: `XD USR ${'AB'[i]}`});
    const cable = async (name, strands) => {
        const made = await j('POST', '/api/fiber-cables', {kind: 'tac', strands, name, connector: 'LC duplex', duplex});
        return made.fiberCables[made.fiberCables.length - 1].id;
    };
    out.trunk = await cable('VW to Truss', 12);
    out.tail = await cable('Truss to XD', 4);
    out.fohTail = await cable('Truss to FOH', 4);
    // the trunk's 1 and 2 meet the tail's at a barrel at the truss
    await j('PUT', '/api/project/fiber-plan', {barrels: [
        {id: 'bar1', from: out.trunk, to: out.tail, beachId: out.truss, fromStrands: [1, 2]}]});
    await j('PUT', `/api/processors/${out.pid}/cvts/${out.xds[0]}/fiber-links/p1`, {cable: out.tail, strands: [1, 2]});
    await j('PUT', `/api/processors/${out.pid}/cvts/${out.xds[1]}/fiber-links/p1`, {cable: out.trunk});
    out.comms = (await j('POST', '/api/fiber-signals', {type: 'network', name: 'Comms',
        from: {place: out.vw, device: 'Switch 1', port: '24'}, to: {place: out.foh},
        legs: [{cable: out.trunk, at: out.truss}, {cable: out.fohTail}]})).signals[0];
    const app = window.app;
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    app.renderHardwareDock();
    app.resetHistory('Strands Barrels Seed');
    return out;
}""")

ROWS_JS = """() => [...document.querySelectorAll('#strands-modal .strands-row')].map(r => ({
    id: r.dataset.strandsRow, strands: r.dataset.strands.split(',').map(Number),
    cells: [...r.querySelectorAll('.strands-cell, .strands-input, .strands-tag')].map(c => c.textContent),
    cls: ['bad', 'moved', 'free', 'link'].filter(c => r.classList.contains('strands-' + c))}))"""

# Every leg of every run, as the server holds it: {rowId: {cable: strands}}
# (a box link's legs before a barrel read back through the server's own
# Fiber Plan barrels).
SERVER_JS = """async () => {
    const st = await fetch('/api/processors').then(r => r.json());
    const sig = await fetch('/api/fiber-signals').then(r => r.json());
    const proj = await fetch('/api/project').then(r => r.json());
    const { fiberLegIndex, fiberLinkLegs } = await import('/static/js/fiber-strands.js');
    const index = fiberLegIndex(proj);
    const out = {};
    const legs = (id, list) => list.forEach(l => { (out[id] = out[id] || {})[l.cable] = l.strands; });
    st.resolved.forEach(p => p.slots.forEach(s => ((s.card && s.card.cvts) || []).forEach(b =>
        Object.entries(b.fiberLinks || {}).forEach(([k, l]) => { if (l.cable) legs(`${b.id}:${k}`, fiberLinkLegs(l, index)); }))));
    sig.signals.forEach(s => legs(s.id, s.legs));
    return out;
}"""


@pytest.fixture(scope="module")
def app_page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 1000})
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    yield pg
    context.close()


@pytest.fixture(params=['duplex', 'single'])
def show(app_page, request):
    """The page with the show seeded, every TAC's Plugs as the param says."""
    pg = app_page
    pg.evaluate("() => window.app.closeStrands()")
    ids = pg.evaluate(SEED_JS, request.param == 'duplex')
    ids['plugs'] = request.param
    yield pg, ids
    assert pg.errors == []
    pg.evaluate("() => window.app.closeStrands()")


def _open(pg, cable):
    pg.evaluate("(c) => window.app.openStrands(c)", cable)
    pg.locator('#strands-modal .strands-row').first.wait_for()


def _rows(pg):
    return pg.evaluate(ROWS_JS)


def _row(pg, rid):
    return next(r for r in _rows(pg) if r['id'] == rid)


def _server(pg):
    return pg.evaluate(SERVER_JS)


def _steps(pg):
    return pg.evaluate("() => [window.app.history.length, window.app.historyIndex]")


def _undo(pg):
    pg.keyboard.press('ControlOrMeta+z')


def _drag(pg, from_id, to_id, drop=True):
    a, b = (settled(pg, pg.locator(f'#strands-modal [data-strands-row="{i}"]').bounding_box, bool)
            for i in (from_id, to_id))
    x = a['x'] + a['width'] * 0.55
    pg.mouse.move(x, a['y'] + a['height'] / 2)
    pg.mouse.down()
    pg.mouse.move(x, a['y'] + a['height'] / 2 + 10, steps=3)
    pg.mouse.move(x + 20, b['y'] + b['height'] / 2, steps=8)
    if drop:
        pg.mouse.up()


def _held(pg, rid, cable, strands):
    """The window and the server both hold `rid`'s leg on `cable` on
    `strands`."""
    got = settled(pg, lambda: _row(pg, rid)['strands'], lambda s: s == strands)
    assert got == strands, _rows(pg)
    assert settled(pg, lambda: _server(pg)[rid][cable], lambda s: s == strands) == strands


def _heads(pg):
    return pg.locator('#strands-modal .strands-cols span').all_inner_texts()


# ── what it shows ────────────────────────────────────────────────────────

@pytest.mark.parametrize('show', ['duplex'], indirect=True)
def test_every_run_and_leg_on_a_cable_is_a_row(show):
    pg, ids = show
    xa, xb, comms = f"{ids['xds'][0]}:p1", f"{ids['xds'][1]}:p1", ids['comms']
    _open(pg, ids['trunk'])
    rows = _rows(pg)
    assert [(r['id'], r['strands']) for r in rows] == [
        (xa, [1, 2]), (xb, [3, 4]), (comms, [5, 6]), ('free:7', [7, 8]), ('free:9', [9, 10]), ('free:11', [11, 12])]
    assert rows[0]['cells'] == ['S1 Trunk A', 'To barrel at HL Truss then XD USR A', 'X1', '']
    assert rows[1]['cells'] == ['S1 Trunk B', 'XD USR B', 'X1', '']
    assert rows[2]['cells'] == ['Video World Switch 1 · 24', 'To barrel at HL Truss', 'Comms · Network', '']
    assert all('link' in r['cls'] for r in rows[:3]) and 'free' in rows[3]['cls']
    assert _heads(pg) == ['', 'Strands', 'From', 'To', 'Input or signal', '']
    assert pg.locator('#strands-facts').inner_text() == 'TAC 12 · LC duplex · no length · 6 used, 6 spare'
    shots = os.environ.get('LRD_P1A_SHOTS')
    if shots:
        os.makedirs(shots, exist_ok=True)
        pg.locator('#strands-modal .strands-dialog').screenshot(path=os.path.join(shots, 'strands-trunk.png'))
    # past the barrel: the box leg, and the signal's last leg
    _open(pg, ids['tail'])
    assert [r['cells'] for r in _rows(pg)] == [
        ['From barrel at HL Truss S1 Trunk A', 'XD USR A', 'X1', ''], ['spare', '', '', '']]
    _open(pg, ids['fohTail'])
    assert _rows(pg)[0]['cells'] == ['From barrel at HL Truss', 'FOH', 'Comms · Network', '']
    text = pg.locator('#strands-modal').inner_text()
    assert not re.search('[–—]|loop', text), text


@pytest.mark.parametrize('show', ['duplex'], indirect=True)
def test_a_cable_of_box_links_alone_reads_as_it_always_did(show):
    pg, ids = show
    pg.evaluate("""async ([pid, box]) => {
        await fetch(`/api/processors/${pid}/cvts/${box}/fiber-links/p1`, {method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify({cable: null})});
        await window.app.refreshProcessors();
    }""", [ids['pid'], ids['xds'][1]])
    lone = pg.evaluate("""async ([pid, box]) => {
        const st = await fetch('/api/fiber-cables', {method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({kind: 'tac', strands: 4, name: 'Lone', link: {boxId: box, key: 'p1'}})}).then(r => r.json());
        await window.app.refreshProcessors();
        return st.fiberCables[st.fiberCables.length - 1].id;
    }""", [ids['pid'], ids['xds'][1]])
    _open(pg, lone)
    assert _heads(pg) == ['', 'Strands', 'At the processor', 'At the breakout', 'Input', '']
    assert _rows(pg)[0]['cells'] == ['S1 Trunk B', 'XD USR B', 'X1', '']


# ── swap, move and mark bad on a leg before a barrel and on a signal ─────

def test_a_signal_and_a_box_link_swap_by_drag(show):
    pg, ids = show
    xb, comms = f"{ids['xds'][1]}:p1", ids['comms']
    _open(pg, ids['trunk'])
    before = _steps(pg)
    _drag(pg, comms, xb, drop=False)
    assert pg.locator('#strands-pill').inner_text() == 'Swap with S1 Trunk B'
    pg.mouse.up()
    _held(pg, comms, ids['trunk'], [3, 4])
    _held(pg, xb, ids['trunk'], [5, 6])
    # the signal's leg past the barrel stays where it was
    assert _server(pg)[comms][ids['fohTail']] == [1, 2]
    assert _row(pg, comms)['cells'][3] == 'was 5 Slate and 6 White'
    assert _steps(pg) == [before[0] + 1, before[1] + 1]
    _drag(pg, xb, comms, drop=False)
    assert pg.locator('#strands-pill').inner_text() == 'Swap with Comms'
    pg.keyboard.press('Escape')
    pg.mouse.up()
    _undo(pg)
    _held(pg, comms, ids['trunk'], [5, 6])
    _held(pg, xb, ids['trunk'], [3, 4])


def test_a_leg_before_a_barrel_moves_onto_a_spare(show):
    pg, ids = show
    xa = f"{ids['xds'][0]}:p1"
    _open(pg, ids['trunk'])
    _drag(pg, xa, 'free:9', drop=False)
    assert pg.locator('#strands-pill').inner_text() == 'Move to 9 Yellow and 10 Violet'
    pg.mouse.up()
    _held(pg, xa, ids['trunk'], [9, 10])
    # only the leg on this cable moved
    assert _server(pg)[xa][ids['tail']] == [1, 2]
    _open(pg, ids['tail'])
    assert _row(pg, xa)['strands'] == [1, 2]


def test_marking_bad_moves_a_leg_before_a_barrel_by_the_cables_plugs(show):
    pg, ids = show
    xa = f"{ids['xds'][0]}:p1"
    _open(pg, ids['trunk'])
    pg.locator('#strands-modal [data-strand="1"]').click()
    item = pg.locator('#strands-menu button')
    pair = ids['plugs'] == 'duplex'
    assert item.inner_text().split('\n') == [
        'Mark 1 Blue bad', 'XD USR A X1 moves to ' + ('7 Red and 8 Black.' if pair else '7 Red.')]
    steps = _steps(pg)
    item.click()
    _held(pg, xa, ids['trunk'], [7, 8] if pair else [7, 2])
    assert _server(pg)[xa][ids['tail']] == [1, 2]
    assert _steps(pg) == [steps[0] + 1, steps[1] + 1]
    said = pg.locator('#strands-modal .strands-said').inner_text()
    assert said.startswith('1 Blue is marked bad.') and 'moved to' in said
    bad = next(r for r in _rows(pg) if 1 in r['strands'])
    assert 'bad' in bad['cls'] and bad['cells'][0] == '1 Blue is bad'
    _undo(pg)
    _held(pg, xa, ids['trunk'], [1, 2])


def test_marking_bad_moves_a_signals_leg_by_the_cables_plugs(show):
    pg, ids = show
    comms = ids['comms']
    _open(pg, ids['trunk'])
    pg.locator('#strands-modal [data-strand="6"]').click(button='right')
    item = pg.locator('#strands-menu button')
    pair = ids['plugs'] == 'duplex'
    assert item.inner_text().split('\n') == [
        'Mark 6 White bad', 'Comms moves to ' + ('7 Red and 8 Black.' if pair else '7 Red.')]
    item.click()
    _held(pg, comms, ids['trunk'], [7, 8] if pair else [5, 7])
    assert _server(pg)[comms][ids['fohTail']] == [1, 2]
    said = pg.locator('#strands-modal .strands-said').inner_text()
    assert said.startswith('6 White is marked bad. Comms moved to 7 Red')
    # good again, and the strand menu on the signal's leg past the barrel
    pg.locator('#strands-modal [data-strand="6"]').click()
    pg.locator('#strands-menu button').click()
    settled(pg, lambda: pg.evaluate("(c) => window.app.getFiberCable(c).badStrands || []", ids['trunk']),
            lambda b: b == [])
    _open(pg, ids['fohTail'])
    pg.locator('#strands-modal [data-strand="1"]').click()
    assert pg.locator('#strands-menu button').inner_text().split('\n')[1] \
        == 'Comms moves to ' + ('3 Green and 4 Brown.' if pair else '3 Green.')
    pg.locator('#strands-menu button').click()
    _held(pg, comms, ids['fohTail'], [3, 4] if pair else [3, 2])
    assert _server(pg)[comms][ids['trunk']] == ([7, 8] if pair else [5, 7])

"""A processor's port list names the screen each port's run feeds, on a
grouped wall too (issue #134).

A grouped wall's ports all belong to ONE member: a custom data path is
kept on the member it was drawn from (the group's first, whichever screen
its cabinets are on), and a wall routed as one walks every port on its
first member. The occupancy the server hands back named every socket by
that member, so with two or more screens grouped on a custom path - "Route
as one screen" on or off - every port in the processor's list read the
group's first screen. Only an ungrouped-style setup (both off) read right.

Each port is now named by the cabinets its run is on, cabinet by cabinet,
the way the binder's Fiber page names a box's screens (_bfBoxNote): a port
on one member names that member, a port crossing two names both, "WALL C,
WALL R". The port still BELONGS to its owner - the occupant's layerId and
number are the owner's, which every release and run lookup keys on - only
its name follows the cabinets.

Synthetic show: WALL L, WALL C and WALL R, three 4 x 2 walls of 200 px
cabinets standing edge to edge, grouped (WALL L first), and a LOOSE screen
apart; one MX20.

Run locally (each session takes its own free port):
    scripts/run_tests.py --files tests/test_grouped_port_screen_names.py
"""

import os
import sys

import pytest
from conftest import open_app, replaces_show

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import port_assignment  # noqa: E402

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the server: a socket takes the run's name, the port stays the owner's ─

def _mx20():
    return [{'id': 'p1', 'deviceId': 'novastar-mx20', 'name': '',
             'redundancy': True,
             'slots': [{'index': 0, 'card': {
                 'id': 'c1', 'deviceId': 'novastar-mx20', 'fixed': True,
                 'name': '', 'redundancyMode': 'sequential'}}]}]


def _names(res, sockets):
    occ = res['occupancy'].get('c1', {})
    return [[(o['name'], o['layerId'], o['number'], o.get('role'))
             for o in occ.get(str(s), [])] for s in sockets]


def test_each_socket_is_named_by_the_screen_its_run_is_on():
    """The client's portScreenNames name each socket - its return end
    too - while the occupant stays the owner's port: its layerId and its
    number."""
    screens = [{'layerId': '1', 'name': 'WALL L', 'ports': 3,
                'portScreenNames': ['WALL C', 'WALL C, WALL R', None]}]
    state = {'auto': False, 'autoRetired': True,
             'pins': [{'layerId': '1', 'index': i, 'cardId': 'c1',
                       'port': i * 2 + 1} for i in range(3)]}
    res = port_assignment.resolve(_mx20(), screens, state)
    assert _names(res, [1, 2, 3, 4, 5, 6]) == [
        [('WALL C', '1', 1, None)], [('WALL C', '1', 1, 'return')],
        [('WALL C, WALL R', '1', 2, None)], [('WALL C, WALL R', '1', 2, 'return')],
        # no name sent for port 3: the screen's own
        [('WALL L', '1', 3, None)], [('WALL L', '1', 3, 'return')]], res['occupancy']


def test_a_screen_that_sends_no_port_names_reads_as_it_always_did():
    screens = [{'layerId': '1', 'name': 'WALL L', 'ports': 2}]
    state = {'auto': False, 'autoRetired': True,
             'pins': [{'layerId': '1', 'index': i, 'cardId': 'c1',
                       'port': i * 2 + 1} for i in range(2)]}
    res = port_assignment.resolve(_mx20(), screens, state)
    assert [o[0][0] for o in _names(res, [1, 2, 3, 4])] == ['WALL L'] * 4


# ── the app: the port list on a grouped wall ──────────────────────────────

# `custom`: every member on a custom path, all drawn on WALL L (the shape a
# drawn group saves in): port 1 on WALL C's top row, 2 on WALL R's, 3 on
# WALL L's own, 4 across WALL C's and WALL R's bottom rows, 5 on WALL L's.
# Else every member on the automatic tl-h walk. `asOne` is the group's
# "Route as one screen".
SEED_JS = replaces_show("""async ([custom, asOne]) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    proj.canvases = proj.canvases.slice(0, 1); proj.active_canvas_id = proj.canvases[0].id;
    Object.assign(proj.canvases[0], {raster_width: 4000, raster_height: 1000,
                                     show_raster_width: 4000, show_raster_height: 1000});
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits; delete proj.snakes;
    await j('PUT', '/api/project', proj);
    const add = (name, x, y = 0) => j('POST', '/api/layer/add', {name, columns: 4, rows: 2,
        cabinet_width: 200, cabinet_height: 200, offset_x: x, offset_y: y,
        processorType: 'novastar-coex-1g', bitDepth: 8, frameRate: 60, flowPattern: 'tl-h'});
    await add('WALL L', 0);
    await add('WALL C', 800);
    await add('WALL R', 1600);
    await add('LOOSE', 3000);
    let p = await j('GET', '/api/project');
    const f = n => p.layers.find(l => l.name === n);
    const L = f('WALL L'), C = f('WALL C'), R = f('WALL R');
    const row = (layer, r) => [0, 1, 2, 3].map(c => (layer === L
        ? {row: r, col: c} : {row: r, col: c, layerId: layer.id}));
    [L, C, R].forEach(l => {
        l.group_id = 'gw';
        if (!custom) return;
        l.flowPattern = 'custom';
        l.customPortPaths = {};
        l.customPortIndex = 1;
    });
    if (custom) {
        L.customPortPaths = {1: row(C, 0), 2: row(R, 0), 3: row(L, 0),
                             4: [...row(C, 1), ...row(R, 1)], 5: row(L, 1)};
        L.customPortIndex = 5;
    }
    p.groups = [{id: 'gw', name: 'WALL', layer_ids: [L.id, C.id, R.id],
                 canvas_id: L.canvas_id, routeDataAsOne: asOne}];
    await j('PUT', '/api/project', p);
    const added = await j('POST', '/api/processors', {deviceId: 'novastar-mx20'});
    const proc = added.resolved[added.resolved.length - 1];
    await j('PUT', `/api/processors/${proc.id}`, {name: 'RACK', redundancy: false});
    const card = proc.slots.map(s => s.card).find(Boolean).id;
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('grouped_port_names');
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    const refused = [];
    const place = (layer) => app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
        {layerId: String(layer.id), cardId: card}, (d) => { refused.push(d); return true; }, 'Place');
    await place(L);
    await place(f('LOOSE'));
    await app.refreshPortAssignment();
    app.selectLayer(app.project.layers.find(l => l.name === 'LOOSE'));
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('Grouped Port Names Seed');
    return {refused, card, lead: L.id};
}""")

# Every socket of the card that carries something: the occupant's name,
# whose port it is (by screen name) and its number; the chip's occupant
# line in the tray; and the screens each of the lead's runs is on, read off
# the app's own run gathering (_pullPortRuns), so the test states the seed.
READ_JS = """([card, lead]) => {
    const app = window.app;
    const byId = id => app.project.layers.find(l => String(l.id) === String(id));
    const occ = (app._assignment.occupancy || {})[card] || {};
    const sockets = Object.keys(occ).map(Number).sort((a, b) => a - b).map(n => {
        const tile = document.querySelector(`[data-lrd-tile="port-${card}-${n}"]`);
        const who = tile ? tile.querySelectorAll('.lrd-tile-face .lrd-tile-line')[1] : null;
        return {socket: n, occupants: occ[n].map(o => [o.name, byId(o.layerId).name, o.number]),
                chip: who ? who.textContent : null};
    });
    const runs = app._pullPortRuns(byId(lead)).map(r => ({
        num: r.num, on: [...new Set(r.layers.map(l => l.name))].join(', ')}));
    const sent = Object.fromEntries(app._assignmentScreens().map(s => [s.name, s.portScreenNames || null]));
    return {sockets, runs, sent};
}"""


@pytest.fixture()
def seeded(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_timeout(300)

    def seed(custom, as_one):
        ids = pg.evaluate(SEED_JS, [custom, as_one])
        assert ids['refused'] == [], ids['refused']
        return pg.evaluate(READ_JS, [ids['card'], ids['lead']])
    yield seed
    context.close()
    assert errors == [], errors


CUSTOM_RUNS = [{'num': 1, 'on': 'WALL C'}, {'num': 2, 'on': 'WALL R'},
               {'num': 3, 'on': 'WALL L'}, {'num': 4, 'on': 'WALL C, WALL R'},
               {'num': 5, 'on': 'WALL L'}]


@pytest.mark.parametrize('as_one', [True, False], ids=['as-one', 'per-member'])
def test_a_custom_path_names_the_member_each_port_feeds(seeded, as_one):
    """The reporter's case: grouped screens on a custom path, "Route as
    one screen" on or off. Every port is WALL L's, and each socket reads
    the screen its cabinets are on - the chip's line in the tray too - not
    WALL L every time."""
    got = seeded(True, as_one)
    assert got['runs'] == CUSTOM_RUNS, got['runs']
    names = ['WALL C', 'WALL R', 'WALL L', 'WALL C, WALL R', 'WALL L']
    assert got['sockets'][:5] == [
        {'socket': i + 1, 'occupants': [[name, 'WALL L', i + 1]], 'chip': name}
        for i, name in enumerate(names)], got['sockets']
    # the loose screen is its own name, and sends nothing new
    assert got['sockets'][5]['occupants'][0][0] == 'LOOSE', got['sockets']
    assert got['sent']['LOOSE'] is None, got['sent']
    assert got['sent']['WALL L'] == names, got['sent']


def test_a_wall_routed_as_one_names_the_members_each_port_crosses(seeded):
    """The automatic walk across a group routed as one: every port is WALL
    L's, and each socket names every member its run crosses (here each
    row runs through all three), as the binder's Fiber page does."""
    got = seeded(False, True)
    runs = got['runs']
    assert runs and all('WALL C' in r['on'] for r in runs), runs
    lead = [s for s in got['sockets'] if s['occupants'][0][1] == 'WALL L']
    assert [(s['socket'], s['occupants'][0][0], s['chip']) for s in lead] == [
        (r['num'], r['on'], r['on']) for r in runs], got['sockets']

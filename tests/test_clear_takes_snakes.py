"""A Clear on the Data tab takes the snakes it empties.

"snakes are not clearing when i clear the ports on data" (owner,
2026-12-23). A box's Clear took its ports and their cables and left every
snake, to be unsnaked one by one. The rule:

* a Clear (port, box, card, a run on the wall, several runs) removes each
  snake a cleared port was in once none of that snake's ports carries a
  screen or a backup return, its name and length with it;
* a snake with a port still in use stays whole, and one no cleared port was
  in stays, used or not;
* moving a port never removes a snake: only a request that says `clear` is
  a Clear;
* ports, port cables and snakes are one request and one undo step;
* a unit with nothing on it but an old snake can be cleared too;
* a Clear a locked screen refuses removes no snake.

The routes through the Flask client, then the tray and the wall in a
browser.
"""
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import app as app_module  # noqa: E402
import log_diff  # noqa: E402
import routes_port_assignment  # noqa: E402
from app import _build_initial_project  # noqa: E402
from conftest import (open_app, private_fixture,  # noqa: E402
                      private_fixture_missing, replaces_show)
from test_copy_mode import (H4, _ok, add_boxes, h9, pin, screen,  # noqa: E402
                            set_mirror, slot_card)

CARD = 'novastar-card-h-16xrj45-2xfiber'
UNPIN = '/api/port-assignments/unpin'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the routes ────────────────────────────────────────────────────────────

class Rig:
    """An H9 with card A backed up by card B, a CVT10 on each (sockets
    1-8). W holds A's sockets 1-6, V holds 7. Four snakes:
      FOH   A 1-2, 100'            SPAN  A 3-4 and their returns B 3-4, 150'
      MIX   A 5-7 (W's and V's)    OLD   A 8, on nothing"""

    def __init__(self, client):
        app_module.current_project = _build_initial_project()
        app_module.next_layer_id = 1
        self.client = client
        self.pid = h9(client)
        self.a = slot_card(client, self.pid, 0, CARD)
        self.b = slot_card(client, self.pid, 1, CARD)
        self.box = {}
        for cid in (self.a, self.b):
            st = add_boxes(client, self.pid, cid, 1)
            self.box[cid] = next(
                s['card'] for p in st['processors'] for s in p['slots']
                if s['card'] and s['card']['id'] == cid)['cvts'][0]['id']
        _ok(client.put(f'/api/processors/{self.pid}', json={'redundancy': True}))
        _ok(client.put(f'/api/processors/{self.pid}/cards/{self.a}',
                       json={'backupCardId': self.b}))
        self.w, self.v = screen(client, 'W'), screen(client, 'V')
        self.screens = [{'layerId': str(self.w), 'name': 'W', 'ports': 6},
                        {'layerId': str(self.v), 'name': 'V', 'ports': 1}]
        for i in range(6):
            _ok(pin(client, self.screens, self.w, i, self.a, i + 1))
        _ok(pin(client, self.screens, self.v, 0, self.a, 7))
        _ok(client.put(f'/api/processors/{self.pid}/cvts/{self.box[self.a]}',
                       json={'portCables': {'1': {'ft': 25}, '5': {'ft': 10}}}))
        self.snake('FOH', 100, (self.a, 1), (self.a, 2))
        self.snake('SPAN', 150, (self.a, 3), (self.a, 4), (self.b, 3), (self.b, 4))
        self.snake('MIX', 75, (self.a, 5), (self.a, 6), (self.a, 7))
        self.snake('OLD', 50, (self.a, 8))

    def snake(self, name, ft, *at):
        _ok(self.client.post('/api/snakes', json={
            'name': name, 'ft': ft, 'members': [
                {'kind': 'cvt', 'id': self.box[c], 'socket': n} for c, n in at]}))

    def project(self):
        return self.client.get('/api/project').get_json()

    def names(self):
        return [s['name'] for s in self.project().get('snakes') or []]

    def post(self, url, **body):
        return self.client.post(url, json=dict({'screens': self.screens}, **body))

    def release(self, *at, **body):
        """Take these (layer, index) ports off in one request."""
        return _ok(self.post(UNPIN, pins=[
            {'layerId': str(layer), 'index': i} for layer, i in at], **body))

    def every(self):
        return [(self.w, i) for i in range(6)] + [(self.v, 0)]


@pytest.fixture
def rig(client):
    return Rig(client)


def test_a_clear_takes_every_snake_it_empties_and_says_so(rig, monkeypatch):
    lines = []
    monkeypatch.setattr(routes_port_assignment, 'log_event',
                        lambda action, details=None, **kw: lines.append((action, details)))
    body = rig.release(*rig.every(), clear=True)
    # the one snake no cleared port was in stays, though nothing is on it
    assert rig.names() == ['OLD']
    assert [s['name'] for s in body['snakes']] == ['OLD']
    assert body['resolved'] and body['state']['pins'] == []
    said = [d for a, d in lines if a == 'snakes_forgotten']
    assert [d['snakes'] for d in said] == [['FOH', 'SPAN', 'MIX']]
    assert log_diff.message('snakes_forgotten', said[0]) \
        == 'Snakes cleared with their ports: FOH, SPAN, MIX'


def test_a_snake_goes_with_the_last_of_its_ports_not_before(rig):
    before = rig.project()['snakes']
    rig.release((rig.w, 0), clear=True)
    assert rig.project()['snakes'] == before, 'name, length and members stay'
    rig.release((rig.w, 1), clear=True)
    assert rig.names() == ['SPAN', 'MIX', 'OLD']


def test_a_snake_another_screen_still_uses_stays_whole(rig):
    mix = rig.project()['snakes'][2]
    rig.release(*[(rig.w, i) for i in range(6)], clear=True)
    assert rig.names() == ['MIX', 'OLD'], 'V is still on port 7'
    assert rig.project()['snakes'][0] == mix
    # a whole screen, the panel's Release: the same
    _ok(rig.post(UNPIN, layerId=str(rig.v), clear=True))
    assert rig.names() == ['OLD']


def test_a_snake_over_a_main_and_its_backup_goes_when_both_ends_are_free(rig):
    rig.release((rig.w, 2), clear=True)
    assert 'SPAN' in rig.names(), 'port 4 and its return are still on it'
    rig.release((rig.w, 3), clear=True)
    assert 'SPAN' not in rig.names()


def test_the_backup_ends_own_snake_goes_with_the_main(rig):
    rig.snake('BACK', 60, (rig.b, 1), (rig.b, 2))
    rig.release((rig.w, 0), clear=True)
    assert 'BACK' in rig.names()
    rig.release((rig.w, 1), clear=True)
    assert rig.names() == ['SPAN', 'MIX', 'OLD']


def test_moving_a_port_never_takes_a_snake(rig):
    """Every request that moves or renumbers ports, and a release that does
    not say it is a Clear."""
    before = rig.project()['snakes']

    def kept(resp):
        body = _ok(resp)
        assert rig.project()['snakes'] == before
        # not in the reply either, so the page never loses one for a moment
        assert [s['id'] for s in body.get('snakes', before)] == [s['id'] for s in before]

    kept(rig.post('/api/port-assignments/place', layerId=str(rig.w), index=0,
                  cardId=rig.a, port=11))
    kept(rig.post('/api/port-assignments/pin', layerId=str(rig.w), index=1,
                  cardId=rig.a, port=12))
    kept(rig.post('/api/port-assignments/move-block', layerId=str(rig.v),
                  cardId=rig.a, startPort=13))
    kept(rig.post('/api/port-assignments/remap', layerId=str(rig.w),
                  moves=[[2, 0], [3, None]]))
    kept(rig.post('/api/port-assignments/merge', layerId=str(rig.w), removed=[1]))
    kept(rig.post(UNPIN, layerId=str(rig.w)))
    kept(rig.post(UNPIN, layerId=str(rig.v)))
    assert rig.project()['port_assignments']['pins'] == []


def test_the_named_sockets_take_a_snake_left_with_nothing_on_it(rig):
    old = [{'cardId': rig.a, 'ports': [8]}]
    # no pins and no Clear said: refused, as it always was
    assert rig.post(UNPIN, pins=[], sockets=old).status_code == 400
    assert rig.names() == ['FOH', 'SPAN', 'MIX', 'OLD']
    _ok(rig.post(UNPIN, pins=[], sockets=old, clear=True))
    assert rig.names() == ['FOH', 'SPAN', 'MIX']
    # naming a socket in use takes nothing
    _ok(rig.post(UNPIN, pins=[], clear=True,
                 sockets=[{'cardId': rig.a, 'ports': [1, 3, 5]}]))
    assert rig.names() == ['FOH', 'SPAN', 'MIX']
    # and with no pin in the show at all, the same request still works
    rig.release(*rig.every())
    assert rig.names() == ['FOH', 'SPAN', 'MIX']
    _ok(rig.post(UNPIN, pins=[], clear=True,
                 sockets=[{'cardId': rig.a, 'ports': list(range(1, 11))}]))
    assert not rig.project().get('snakes')


@pytest.mark.parametrize('bad', ['A', [1], [{'ports': [1]}], [{'cardId': 'x'}],
                                 [{'cardId': 'x', 'ports': ['1']}],
                                 [{'cardId': 'x', 'ports': [True]}]])
def test_malformed_sockets_are_refused_and_change_nothing(rig, bad):
    before = rig.project()
    assert rig.post(UNPIN, layerId=str(rig.w), clear=True,
                    sockets=bad).status_code == 400
    assert rig.project() == before


def test_a_snake_on_a_copy_screens_sockets_goes_when_the_copy_is_cleared(client):
    """A mirror screen holds no pins: its ports are the copy OPTs'. A snake
    there is in use while the copy is, and goes with its Clear."""
    app_module.current_project = _build_initial_project()
    app_module.next_layer_id = 1
    pid = h9(client)
    cid = slot_card(client, pid, 0, H4, 'copy')
    add_boxes(client, pid, cid, 4)
    a, b = screen(client, 'SL'), screen(client, 'SR')
    screens = [{'layerId': str(a), 'name': 'SL', 'ports': 2},
               {'layerId': str(b), 'name': 'SR', 'ports': 2}]
    for i in range(2):
        _ok(pin(client, screens, a, i, cid, i + 1))
    set_mirror(client, b, a)
    screens[1]['mirrorOf'] = str(a)
    res = _ok(client.post('/api/port-assignments/resolve',
                          json={'screens': screens}))['resolution']
    at = [p['port'] for s in res['screens'] if s['layerId'] == str(b)
          for p in s['ports']]
    assert at and None not in at, res['screens']
    holder = next(c['id'] for p in client.get('/api/processors').get_json()['resolved']
                  for c in p['slots'][0]['card']['cvts']
                  if at[0] in [q['number'] for q in c['ports']])
    _ok(client.post('/api/snakes', json={'name': 'COPY', 'members': [
        {'kind': 'cvt', 'id': holder, 'socket': n} for n in at]}))
    # its box named by a Clear, the copy still running: it stays
    _ok(client.post(UNPIN, json={'screens': screens, 'pins': [], 'clear': True,
                                 'sockets': [{'cardId': cid, 'ports': at}]}))
    assert [s['name'] for s in client.get('/api/project').get_json()['snakes']] == ['COPY']
    _ok(client.post(UNPIN, json={'screens': screens, 'layerId': str(b), 'clear': True}))
    proj = client.get('/api/project').get_json()
    assert not proj.get('snakes')
    assert len(proj['port_assignments']['pins']) == 2, 'the source keeps its ports'


# ── the tray and the wall ─────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

MOD = 'Meta' if sys.platform == 'darwin' else 'Control'

# The Rig above, on the page: W 8 x 12 (6 ports) and V (1 port). OLD is on
# the backup card's box here, so a Clear of the main box is not about it.
SEED_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    for (const k of ['port_assignments', 'pullSheetEdits', 'fiberCables', 'snakes']) delete proj[k];
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'W', columns: 8, rows: 12,
                                       cabinet_width: 200, cabinet_height: 200});
    await j('POST', '/api/layer/add', {name: 'V', columns: 2, rows: 2, offset_x: 1700,
                                       cabinet_width: 200, cabinet_height: 200});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    const cards = [], boxes = [];
    for (const slot of [0, 1]) {
        st = await j('PUT', `/api/processors/${pid}/slots/${slot}`,
                     {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
        cards.push(st.processors[0].slots[slot].card.id);
        st = await j('POST', `/api/processors/${pid}/cards/${cards[slot]}/cvts`,
                     {deviceId: 'novastar-cvt10', pair: false});
        boxes.push(st.processors[0].slots[slot].card.cvts[0].id);
    }
    await j('PUT', `/api/processors/${pid}`, {redundancy: true});
    await j('PUT', `/api/processors/${pid}/cards/${cards[0]}`, {backupCardId: cards[1]});
    for (const l of (await j('GET', '/api/project')).layers) {
        await j('PUT', `/api/layer/${l.id}`, {processorType: 'novastar-armor'});
    }
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('clear_snakes_setup');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    for (const l of app.project.layers) {
        await app._assignmentRequest('/api/port-assignments/place-overflow',
            'POST', {layerId: String(l.id), cardId: cards[0]});
    }
    await j('PUT', `/api/processors/${pid}/cvts/${boxes[0]}`,
            {portCables: {1: {ft: 25}, 5: {ft: 10}}});
    const snake = (name, ft, ...at) => j('POST', '/api/snakes', {name, ft,
        members: at.map(([b, n]) => ({kind: 'cvt', id: boxes[b], socket: n}))});
    await snake('FOH', 100, [0, 1], [0, 2]);
    await snake('SPAN', 150, [0, 3], [0, 4], [1, 3], [1, 4]);
    await snake('MIX', 75, [0, 5], [0, 6], [0, 7]);
    await snake('OLD', 50, [1, 8]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.renderHardwareDock();
    window.__toasts = [];
    if (!app.__toastKept) {
        app.__toastKept = app._toast.bind(app);
        app._toast = (m, ...r) => { window.__toasts.push(m); return app.__toastKept(m, ...r); };
    }
    app.resetHistory('Seed');
    return {w: app.project.layers[0].id, v: app.project.layers[1].id, pid, cards, boxes,
            on: app._assignment.screens.map(s => s.ports.map(p => p.port))};
}""")

FETCH_JS = """(() => {
    const orig = window.fetch;
    window.__out = 0; window.__sent = [];
    window.fetch = function (...args) {
        window.__out++;
        window.__sent.push([String(args[0]).replace(location.origin, ''),
                            (args[1] && args[1].method) || 'GET']);
        const sent = orig.apply(this, args);
        const done = () => setTimeout(() => { window.__out--; }, 0);
        sent.then(r => r.clone().text().then(done, done), done);
        return sent;
    };
})()"""

QUIET_JS = """() => {
    const app = window.app;
    const idle = window.__out === 0 && !app._saveStateTimer && !app._dockMasonryRaf;
    window.__quiet = idle ? (window.__quiet || 0) + 1 : 0;
    return window.__quiet >= 3;
}"""

# The snakes everywhere they are read: the page's copy, the tray's
# brackets, the pull sheet and the server's show.
STATE_JS = """async () => {
    const app = window.app;
    const srv = await (await fetch('/api/project')).json();
    const cables = (procs) => (procs || []).flatMap(p => (p.slots || []).flatMap(s =>
        s.card ? [s.card, ...(s.card.cvts || [])].flatMap(d =>
            Object.entries(d.portCables || {}).map(([k, c]) => `${d.id}:${k}:${c.ft}`)) : []));
    const read = (p) => ({
        snakes: (p.snakes || []).map(s => [s.name, s.ft === undefined ? null : s.ft,
            s.members.map(m => `${m.id}:${m.socket}`).join(' ')]),
        pins: ((p.port_assignments || {}).pins || []).map(x => `${x.layerId}.${x.index}@${x.cardId}:${x.port}`),
        cables: cables(p.processors),
    });
    const rows = JSON.stringify(app.buildPullList());
    return {
        page: read(app.project), server: read(srv),
        names: (app.project.snakes || []).map(s => s.name),
        brackets: [...new Set([...document.querySelectorAll('.hw-dock-snake[data-lrd-snake-id] .hw-dock-snake-tag')]
            .map(t => t.textContent.trim()).filter(Boolean).map(t => t.split(' ')[0]))].sort(),
        pull: ['FOH', 'SPAN', 'MIX', 'OLD'].filter(n => rows.includes(n)),
        history: app.history.length,
        last: app.history[app.historyIndex].action,
        toasts: (window.__toasts || []).slice(),
    };
}"""


def landed(pg):
    pg.evaluate("() => { window.__quiet = 0; }")
    pg.wait_for_function(QUIET_JS, timeout=60000)


def state(pg):
    landed(pg)
    st = pg.evaluate(STATE_JS)
    assert st['page'] == st['server'], st
    return st


def keys(pg, combo):
    pg.evaluate("() => { if (document.activeElement) document.activeElement.blur(); }")
    pg.keyboard.press(combo)


@pytest.fixture(scope="module")
def _page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(FETCH_JS)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    yield pg
    assert errors == [], errors
    context.close()


@pytest.fixture
def page(_page):
    ids = _page.evaluate(SEED_JS)
    # an earlier test's messages stay five seconds, over the tray's chips
    _page.evaluate("""() => { const host = document.getElementById('app-toast-host');
                              if (host) host.replaceChildren(); }""")
    landed(_page)
    assert ids['on'] == [[1, 2, 3, 4, 5, 6], [7]], ids
    return _page, ids


def offer(pg, key):
    """What the Clear item of this handle or chip says."""
    return pg.evaluate("""(key) => {
        const el = document.querySelector(`[data-hwdock="${key}"]`);
        const m = window.app._clearMenuForDock(JSON.parse(el.dataset.hwdockPayload));
        return { title: m.title, disabled: !!m.disabled };
    }""", key)


def clear(pg, key):
    """Right-click this handle or chip in the tray and pick Clear."""
    pg.evaluate("""(key) => document.querySelector(`[data-hwdock="${key}"]`)
        .scrollIntoView({ block: 'nearest' })""", key)
    landed(pg)
    box = pg.locator(f'[data-hwdock="{key}"]').first.bounding_box()
    pg.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2,
                   button='right')
    item = pg.locator('#context-menu [data-action="hw-clear"]')
    assert item.is_visible(), f'{key} has no Clear'
    pg.evaluate("() => { window.__sent = []; }")
    item.click()
    return state(pg)


def one_step(pg, before, after):
    """One release sent, one undo step, and undo and redo move the ports,
    the cables and the snakes together, on the page and on the server."""
    sent = [s for s in pg.evaluate("() => window.__sent") if s[1] != 'GET'
            and s[0].startswith((UNPIN, '/api/snakes'))]
    assert sent == [[UNPIN, 'POST']], sent
    assert after['history'] == before['history'] + 1
    keys(pg, f'{MOD}+z')
    back = state(pg)
    for key in ('page', 'brackets', 'pull'):
        assert back[key] == before[key], key
    keys(pg, f'{MOD}+Shift+z')
    again = state(pg)
    for key in ('page', 'brackets', 'pull'):
        assert again[key] == after[key], key


def test_clearing_a_box_takes_its_snakes_in_one_undo_step(page):
    pg, ids = page
    key = f"box-{ids['boxes'][0]}"
    before = state(pg)
    assert before['names'] == ['FOH', 'SPAN', 'MIX', 'OLD']
    assert before['brackets'] == ['FOH', 'MIX', 'OLD', 'SPAN'], before['brackets']
    assert before['pull'] == ['FOH', 'SPAN', 'MIX'], before['pull']
    title = offer(pg, key)['title']
    assert 'Snakes with no port left in use go too' in title, title
    after = clear(pg, key)
    # OLD hangs on the other box and was not in this Clear
    assert after['names'] == ['OLD'] == after['brackets']
    assert after['pull'] == [] and after['page']['pins'] == []
    assert after['page']['cables'] == []
    one_step(pg, before, after)


def test_clearing_a_card_takes_its_snakes_in_one_undo_step(page):
    pg, ids = page
    before = state(pg)
    after = clear(pg, f"card-{ids['cards'][0]}")
    assert after['names'] == ['OLD'] == after['brackets']
    assert after['page']['pins'] == []
    one_step(pg, before, after)


def test_clearing_ports_one_at_a_time_takes_the_snake_with_the_last(page):
    pg, ids = page
    card = ids['cards'][0]
    first = clear(pg, f'port-{card}-1')
    assert first['names'] == ['FOH', 'SPAN', 'MIX', 'OLD']
    assert first['page']['snakes'][0][:2] == ['FOH', 100]
    after = clear(pg, f'port-{card}-2')
    assert after['names'] == ['SPAN', 'MIX', 'OLD']
    one_step(pg, first, after)


def test_clearing_runs_on_the_wall_takes_their_snakes(page):
    """The wall's own Clear port, then Clear ports with several picked."""
    pg, ids = page
    run = """async (n) => {
        const app = window.app;
        const hit = [...app._dockBuildDataMap()].find(([, r]) =>
            String(r.ownerId) === String(app.project.layers[0].id) && r.portNum === n);
        await app._clearMenuForDataRun({ panel: hit[0] }).run();
    }"""
    pg.evaluate(run, 1)
    assert state(pg)['names'] == ['FOH', 'SPAN', 'MIX', 'OLD']
    pg.evaluate(run, 2)
    before = state(pg)
    assert before['names'] == ['SPAN', 'MIX', 'OLD']
    pg.evaluate("""async (id) => {
        const app = window.app;
        app._portPicks = { layerId: id, nums: [3, 4] };
        const m = app._pickedPortsMenus().clear;
        app._portPicks = null;
        window.__sent = [];
        await m.run();
    }""", ids['w'])
    after = state(pg)
    assert after['names'] == ['MIX', 'OLD']
    one_step(pg, before, after)


def test_moving_ports_keeps_every_snake_all_the_way_through(page):
    """W's ports 1 and 2 placed on other sockets, then V's whole block
    moved. The page never holds a snake fewer, not even between replies."""
    pg, ids = page
    before = state(pg)
    fewest = pg.evaluate("""async ([w, v, card]) => {
        const app = window.app;
        let fewest = 99;
        const real = app._applyProcessorState;
        app._applyProcessorState = function (d) {
            const out = real.call(this, d);
            fewest = Math.min(fewest, (this.project.snakes || []).length);
            return out;
        };
        try {
            await app._placePort({ layerId: String(w), index: 0, cardId: card, port: 8 });
            await app._placePort({ layerId: String(w), index: 1, cardId: card, port: 9 });
            await app._takeOffer({ action: 'move-block', layerId: String(v), cardId: card,
                                   firstPort: 11, lastPort: 16 });
        } finally { app._applyProcessorState = real; }
        return fewest;
    }""", [ids['w'], ids['v'], ids['cards'][0]])
    after = state(pg)
    assert fewest == 4 and after['page']['snakes'] == before['page']['snakes']
    ports = sorted(int(p.rsplit(':', 1)[1]) for p in after['page']['pins'])
    assert ports == [3, 4, 5, 6, 8, 9, 11]


def test_a_box_with_nothing_on_it_but_old_snakes_can_be_cleared(page):
    """The screens taken off by something that is no Clear: their snakes
    stay, unused, and the box's Clear is offered for them. Then there is
    nothing left and it is not."""
    pg, ids = page
    pg.evaluate("""async (ids) => {
        for (const id of ids) await window.app._assignmentRequest(
            '/api/port-assignments/unpin', 'POST', { layerId: String(id) }, null, 'Seed');
    }""", [ids['v'], ids['w']])
    before = state(pg)
    assert before['names'] == ['FOH', 'SPAN', 'MIX', 'OLD'] and before['page']['pins'] == []
    # an unused snake is drawn in the tray and is not on the pull sheet
    assert before['brackets'] == ['FOH', 'MIX', 'OLD', 'SPAN'] and before['pull'] == []
    key = f"box-{ids['boxes'][0]}"
    item = offer(pg, key)
    assert not item['disabled']
    assert item['title'].endswith(
        ', but FOH, SPAN and MIX are still there. Clear them; undo puts them back.'), item
    after = clear(pg, key)
    assert after['names'] == ['OLD'] and after['last'] == 'Clear Snakes'
    one_step(pg, before, after)
    # one port's own Clear does the same for the snake on it
    port = f"port-{ids['cards'][1]}-8"
    assert offer(pg, port)['title'].endswith(
        ', but OLD is still there. Clear it; undo puts it back.')
    lone = clear(pg, port)
    assert lone['names'] == [] and lone['last'] == 'Clear Snake'
    gone = offer(pg, key)
    assert gone['disabled'] and 'nothing to clear' in gone['title']


def test_a_box_with_ports_and_an_old_snake_clears_both(page):
    """The Clear is of the whole box, so an unused snake on it goes too and
    nothing is left to clear twice."""
    pg, ids = page
    pg.evaluate("""async (box) => window.app._processorRequest('/api/snakes', 'POST',
        { name: 'SPARE', members: [{ kind: 'cvt', id: box, socket: 8 }] }, 'Snake Ports')""",
                ids['boxes'][0])
    before = state(pg)
    after = clear(pg, f"box-{ids['boxes'][0]}")
    assert after['names'] == ['OLD']
    one_step(pg, before, after)


def test_a_clear_a_locked_screen_refuses_takes_no_snake(page):
    pg, ids = page
    lock = """async ([id, on]) => { const app = window.app;
        const l = app.project.layers.find(x => x.id === id);
        l.locked = on; await app.updateLayers([l]); }"""
    pg.evaluate(lock, [ids['w'], True])
    pg.evaluate(lock, [ids['v'], True])
    before = state(pg)
    after = clear(pg, f"box-{ids['boxes'][0]}")
    assert after['page'] == before['page'] and after['history'] == before['history']
    assert after['toasts'] and 'locked' in after['toasts'][-1], after['toasts']
    # V alone unlocked: its port goes, and MIX stays with W on it
    pg.evaluate(lock, [ids['v'], False])
    before = state(pg)
    after = clear(pg, f"box-{ids['boxes'][0]}")
    assert after['names'] == ['FOH', 'SPAN', 'MIX', 'OLD']
    assert len(after['page']['pins']) == len(before['page']['pins']) - 1
    pg.evaluate(lock, [ids['w'], False])
    landed(pg)


def test_fiber_cables_are_left_alone(page):
    """The box's TAC and a Cat snake are the fiber list's, not these."""
    pg, ids = page
    pg.evaluate("""async ([pid, box]) => {
        const j = (method, url, body) => fetch(url, {method,
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)}).then(r => r.json());
        const st = await j('POST', '/api/fiber-cables', { kind: 'tac', strands: 12, ft: 300 });
        await j('PUT', `/api/processors/${pid}/cvts/${box}/fiber-links/p1`,
                { cable: st.fiberCables.slice(-1)[0].id });
        await window.app.refreshProcessors();
    }""", [ids['pid'], ids['boxes'][0]])
    fiber = "() => JSON.stringify(window.app.project.fiberCables)"
    before = pg.evaluate(fiber)
    assert json.loads(before)
    assert clear(pg, f"box-{ids['boxes'][0]}")['names'] == ['OLD']
    assert pg.evaluate(fiber) == before


# ── a real show ───────────────────────────────────────────────────────────

SHOW = private_fixture('live-show-l.json')


@pytest.mark.skipif(bool(private_fixture_missing(SHOW)),
                    reason=str(private_fixture_missing(SHOW)))
def test_clearing_both_boxes_of_a_real_show_leaves_no_snake(_page):
    pg = _page
    with open(SHOW, encoding='utf-8') as f:
        show = json.load(f)
    pg.evaluate(replaces_show("""async (show) => {
        await fetch('/api/project', {method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify(show)});
    }"""), show)
    open_app(pg)
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    start = state(pg)
    assert len(start['page']['snakes']) == 5 and len(start['page']['pins']) == 20
    boxes = pg.evaluate("""() => {
        const at = new Set(window.app.project.port_assignments.pins.map(p => p.cardId));
        return window.app._processorsResolved.flatMap(p => p.slots).filter(s => s.card && at.has(s.card.id))
            .flatMap(s => s.card.cvts.map(b => b.id));
    }""")
    assert len(boxes) == 2
    first = clear(pg, f'box-{boxes[0]}')
    assert len(first['page']['pins']) == 5
    assert first['page']['snakes'] == [] and first['brackets'] == []
    second = clear(pg, f'box-{boxes[1]}')
    assert second['page']['snakes'] == [] and second['page']['pins'] == []
    keys(pg, f'{MOD}+z')
    assert state(pg)['page'] == first['page']
    keys(pg, f'{MOD}+z')
    assert state(pg)['page'] == start['page']
    keys(pg, f'{MOD}+Shift+z')
    assert state(pg)['page'] == first['page']

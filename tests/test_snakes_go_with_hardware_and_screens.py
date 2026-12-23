"""A data snake goes when what was on it is cleared, deleted or removed.

The owner, 2026-12-23: "Yes snake goes away when clear screen or ports or
delete screen or hardware", "unless hardware is converted".

One rule for all of it: a snake whose port was cleared goes once none of its
ports is in use, wherever its other ports are; one with a port in use stays
whole. A port with no cabinet left on it is not in use, though it keeps its
place on the card for when it is drawn again. tests/test_clear_takes_snakes.py
has the tray's and the wall's Clear. Here:
* the sidebar's Clear Port and Clear All, which erase the drawn runs;
* deleting a screen: one, several, a group, a canvas with its screens;
* removing a box, a card or a processor: its ports leave their snakes;
* what never takes one: a hidden screen, a moved one, a model change, a
  card replaced in its slot, a switch on the hardware, opening a show.
Every one is a single undo step, and no trace is left in the tray, on the
cable sheets, in the binder, on the pull sheet or in the data tags.

Run locally:
    python scripts/run_tests.py --files tests/test_snakes_go_with_hardware_and_screens.py
"""
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import app as app_module  # noqa: E402
import routes_port_assignment  # noqa: E402

from conftest import (  # noqa: E402
    open_app, private_fixture, private_fixture_missing, replaces_show)
from test_clear_and_locked_screens import LOCK_JS, W_LOCKED  # noqa: E402
from test_clear_takes_snakes import (  # noqa: E402,F401
    MOD, Rig, _page, clear, keys, landed, page, rig, state)
from test_copy_mode import _ok, screen, slot_card  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the routes ────────────────────────────────────────────────────────────
# Rig: W on card A's ports 1-6, V on 7; A backed up by B. FOH A 1-2, SPAN
# A 3-4 and B 3-4, MIX A 5-7 (W's and V's), OLD A 8, on nothing.

def _said(monkeypatch):
    lines = []
    monkeypatch.setattr(routes_port_assignment, 'log_event',
                        lambda action, details=None, **kw: lines.append((action, details)))
    return lambda: [sorted(d['snakes']) for a, d in lines if a == 'snakes_forgotten']


def test_deleting_screens_takes_the_snakes_they_leave_empty(rig, monkeypatch):
    said = _said(monkeypatch)
    mix = rig.project()['snakes'][2]
    body = _ok(rig.client.delete(f'/api/layer/{rig.w}'))
    # V is still on MIX, and OLD was on nothing of W's
    assert [s['name'] for s in body['snakes']] == rig.names() == ['MIX', 'OLD']
    assert rig.project()['snakes'][0] == mix
    screen(rig.client, 'LAST')
    _ok(rig.client.delete(f'/api/layer/{rig.v}'))
    assert rig.names() == ['OLD']
    assert said() == [['FOH', 'SPAN'], ['MIX']]


def test_deleting_a_canvas_takes_its_screens_snakes(rig):
    second = _ok(rig.client.post('/api/canvas', json={}))['active_canvas_id']
    for layer in app_module.current_project['layers']:
        if layer['id'] == rig.w:
            layer['canvas_id'] = second
    _ok(rig.client.delete(f'/api/canvas/{second}'))
    assert rig.names() == ['MIX', 'OLD']


@pytest.mark.parametrize('delete', [True, False])
def test_only_a_group_delete_takes_snakes_on_a_whole_show_save(rig, delete):
    """Delete Group saves the whole show and says so. The same save without
    the mark, an undo or a show opened, takes nothing."""
    show = rig.project()
    show['layers'] = [l for l in show['layers'] if l['id'] != rig.w]
    if delete:
        show['release_screens_ports'] = True
        show['port_screens'] = rig.screens[1:]
    got = _ok(rig.client.put('/api/project', json=show))
    want = ['MIX', 'OLD'] if delete else ['FOH', 'SPAN', 'MIX', 'OLD']
    assert [s['name'] for s in got['snakes']] == rig.names() == want
    assert 'port_screens' not in rig.project()


def test_removing_a_box_leaves_the_snakes_its_other_ports_are_on(rig):
    """Box A gone, its card keeps the ports: SPAN stays on card B's box,
    which still carries the returns."""
    _ok(rig.client.delete(f'/api/processors/{rig.pid}/cvts/{rig.box[rig.a]}'))
    snakes = rig.project()['snakes']
    assert [s['name'] for s in snakes] == ['SPAN']
    assert [(m['id'], m['socket']) for m in snakes[0]['members']] \
        == [(rig.box[rig.b], 3), (rig.box[rig.b], 4)]
    assert snakes[0]['ft'] == 150


def test_removing_the_backup_box_keeps_the_snakes_on_the_main(rig):
    before = rig.project()['snakes']
    _ok(rig.client.delete(f'/api/processors/{rig.pid}/cvts/{rig.box[rig.b]}'))
    after = rig.project()['snakes']
    assert [s['name'] for s in after] == ['FOH', 'SPAN', 'MIX', 'OLD']
    assert [m['socket'] for m in after[1]['members']] == [3, 4]
    assert after[0] == before[0] and after[2:] == before[2:]


def test_removing_the_main_takes_the_snake_on_its_backup(rig, monkeypatch):
    """Card A gone: W and V are unplugged, so nothing comes back on card B
    and SPAN's ports there carry nothing. BACK, B's own, had W's returns:
    it goes. IDLE on B was never on anything: it stays."""
    rig.snake('BACK', 60, (rig.b, 1), (rig.b, 2))
    rig.snake('IDLE', 60, (rig.b, 8))
    said = _said(monkeypatch)
    body = _ok(rig.client.put(f'/api/processors/{rig.pid}/slots/0', json={'deviceId': None}))
    assert [s['name'] for s in body['snakes']] == rig.names() == ['IDLE']
    assert said() == [['BACK', 'FOH', 'MIX', 'OLD', 'SPAN']]


def test_removing_a_processor_takes_snakes_wherever_their_ports_are(rig):
    """FAR has its other port on the show's second processor."""
    other = _ok(rig.client.post('/api/processors', json={'deviceId': 'novastar-h9'}))
    pid = other['processors'][1]['id']
    far = slot_card(rig.client, pid, 0, 'novastar-card-h-16xrj45-2xfiber')
    _ok(rig.client.post('/api/snakes', json={'name': 'FAR', 'members': [
        {'kind': 'cvt', 'id': rig.box[rig.b], 'socket': 8},
        {'kind': 'card', 'id': far, 'socket': 1}]}))
    _ok(rig.client.delete(f'/api/processors/{rig.pid}'))
    assert not rig.project().get('snakes')


def by_hand(layer_id):
    next(l for l in app_module.current_project['layers']
         if l['id'] == layer_id)['flowPattern'] = 'custom'


def test_a_cleared_run_takes_its_snake_though_its_port_keeps_its_place(rig):
    """The sidebar's Clear erases the run: the port keeps its socket and
    has no cabinet (emptyPorts)."""
    url = '/api/port-assignments/clear-snakes'
    at = {p['index']: p for p in rig.project()['port_assignments']['pins']
          if p['layerId'] == str(rig.w)}
    by_hand(rig.w)
    rig.screens[0]['emptyPorts'] = [0]
    _ok(rig.post(url, pins=[at[0]]))
    assert rig.names() == ['FOH', 'SPAN', 'MIX', 'OLD'], 'port 2 is still drawn'
    rig.screens[0]['emptyPorts'] = [0, 1, 2, 3]
    _ok(rig.post(url, pins=[at[1]]))
    # ports 3 and 4 are empty too, and were not in this Clear
    assert rig.names() == ['SPAN', 'MIX', 'OLD']
    # port 4 off in the tray: the empty port 3 does not hold SPAN
    rig.release((rig.w, 3), clear=True)
    assert rig.names() == ['MIX', 'OLD']
    assert len(rig.project()['port_assignments']['pins']) == 6
    for bad in (None, 'x', [1], [{'layerId': '1'}]):
        assert rig.post(url, pins=bad).status_code == 400


def test_a_locked_screens_empty_port_still_holds_its_snake(rig):
    for layer in app_module.current_project['layers']:
        layer['locked'] = layer['id'] == rig.v
    by_hand(rig.v)
    rig.screens[1]['emptyPorts'] = [0]
    rig.release(*[(rig.w, i) for i in range(6)], clear=True)
    assert rig.names() == ['MIX', 'OLD']


@pytest.mark.parametrize('to', ['novastar-card-h-20xrj45',
                                'novastar-card-h-16xrj45-2xfiber'])
def test_a_card_replaced_in_its_slot_keeps_its_snakes(rig, to):
    """A conversion, not a removal: the new card has the same port numbers,
    so the snakes are on it, with names, lengths and ports."""
    def read():
        return [(s['name'], s.get('ft'), sorted(m['socket'] for m in s['members']))
                for s in rig.project()['snakes']]
    before = read()
    body = _ok(rig.client.put(f'/api/processors/{rig.pid}/slots/0', json={'deviceId': to}))
    assert body['portAssignments']['pins'] == [], 'the screens are unplugged'
    assert read() == before


def test_a_switch_on_the_hardware_takes_no_snake(rig):
    """Redundancy off, so BACK carries nothing: a setting is no removal."""
    rig.snake('BACK', 60, (rig.b, 1), (rig.b, 2))
    before = rig.project()['snakes']
    _ok(rig.client.put(f'/api/processors/{rig.pid}', json={'redundancy': False}))
    _ok(rig.client.put(f'/api/processors/{rig.pid}/cards/{rig.a}',
                       json={'backupCardId': ''}))
    assert rig.project()['snakes'] == before


# ── the gestures ──────────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

SNAKES = ['FOH', 'SPAN', 'MIX', 'OLD']

# Everywhere a snake is read: the tray with every cable sheet closed and
# then open, the pull sheet, the binder with the data tags on its maps.
TRACES_JS = """() => {
    const app = window.app;
    const dock = document.getElementById('hardware-dock');
    const text = () => [dock.textContent, ...[...dock.querySelectorAll('input')]
        .map(i => i.value), ...[...dock.querySelectorAll('option')].map(o => o.text),
        ...[...dock.querySelectorAll('[title]')].map(e => e.title)].join(' ');
    const out = { tray: text(), pull: JSON.stringify(app.buildPullList()) };
    const owners = app._processorsResolved.flatMap(p => p.slots).filter(s => s.card)
        .flatMap(s => [{ kind: 'card', id: s.card.id },
                       ...(s.card.cvts || []).map(b => ({ kind: 'cvt', id: b.id }))]);
    owners.forEach(o => app._setDataCableSheetOpen(o, true));
    app.renderHardwareDock();
    out.sheets = text();
    owners.forEach(o => app._setDataCableSheetOpen(o, false));
    app.renderHardwareDock();
    const tags = app.project.layers.map(l => [l, l.showDataCableTags]);
    tags.forEach(([l]) => { l.showDataCableTags = true; });
    const opts = { sheet: 'tabloid', palette: 'colour', sides: { power: true, data: true },
                   scope: { kind: 'show' }, cover: true, pull: true, hardware: true,
                   titleBlock: false };
    out.binder = app.planBinder(opts).map((p, i) => {
        const r = app.renderBinderPage(opts, i);
        return [...(r.texts || []), ...(r.mapTexts || [])].join(' ');
    }).join(' ');
    tags.forEach(([l, was]) => { if (was === undefined) delete l.showDataCableTags;
                                 else l.showDataCableTags = was; });
    return out;
}"""


def read_in(pg, *names):
    """The places each of these snakes is read."""
    traces = pg.evaluate(TRACES_JS)
    landed(pg)
    return {n: sorted(where for where, text in traces.items() if n in text) for n in names}


EVERYWHERE = ['binder', 'pull', 'sheets', 'tray']


def gone(pg, *names):
    assert read_in(pg, *names) == {n: [] for n in names}


def undo_redo(pg, before, after):
    assert after['history'] == before['history'] + 1, (after['last'], before['last'])
    keys(pg, f'{MOD}+z')
    back = state(pg)
    keys(pg, f'{MOD}+Shift+z')
    again = state(pg)
    for key in ('page', 'brackets', 'pull'):
        assert back[key] == before[key], key
        assert again[key] == after[key], key


def select(pg, *ids):
    pg.evaluate("""(ids) => {
        const app = window.app;
        const ls = app.project.layers.filter(l => ids.includes(l.id));
        app.selectLayer(ls[0]);
        app.selectedLayerIds = new Set(ids);
        if (document.activeElement) document.activeElement.blur();
    }""", list(ids))


def spare(pg):
    """A third screen on nothing: a show keeps one."""
    pg.evaluate("""async () => {
        await fetch('/api/layer/add', { method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'SPARE', columns: 1, rows: 1, offset_x: 3000,
                                   cabinet_width: 200, cabinet_height: 200 }) });
        const app = window.app;
        app._applyProjectUpdate(await (await fetch('/api/project')).json());
        await app.refreshPortAssignment();
        app.resetHistory('Seed');
    }""")
    landed(pg)


def steps_on(pg, before):
    pg.wait_for_function("(n) => window.app.history.length > n", arg=before['history'])
    return state(pg)


def test_a_snake_is_read_in_every_place_checked(page):
    """What `gone` looks at does show a snake that is there."""
    pg, _ids = page
    assert read_in(pg, 'FOH') == {'FOH': EVERYWHERE}


@pytest.mark.parametrize('way', ['key', 'menu'])
def test_deleting_one_screen(page, way):
    pg, ids = page
    select(pg, ids['w'])
    before = state(pg)
    if way == 'key':
        pg.evaluate("() => window.app.deleteCurrentLayer()")
    else:
        pg.evaluate("(id) => window.app.deleteLayer(id)", ids['w'])
    after = steps_on(pg, before)
    assert after['names'] == ['MIX', 'OLD'] == after['brackets']
    assert after['pull'] == ['MIX']
    gone(pg, 'FOH', 'SPAN')
    undo_redo(pg, before, after)


def test_deleting_several_screens_at_once(page):
    pg, ids = page
    spare(pg)
    select(pg, ids['w'], ids['v'])
    before = state(pg)
    pg.evaluate("() => window.app.deleteCurrentLayer()")
    after = steps_on(pg, before)
    assert after['names'] == ['OLD'] == after['brackets'] and after['pull'] == []
    gone(pg, 'FOH', 'SPAN', 'MIX')
    undo_redo(pg, before, after)


def test_deleting_a_group(page):
    pg, ids = page
    spare(pg)
    pg.evaluate("""async (ids) => {
        const app = window.app;
        app.project.groups = [{ id: 'g1', name: 'G', layer_ids: ids, routeDataAsOne: false }];
        app.project.layers.forEach(l => { if (ids.includes(l.id)) l.group_id = 'g1'; });
        await app._commitGroupChange('Seed Group');
        await app.refreshPortAssignment();
        app.resetHistory('Seed');
    }""", [ids['w'], ids['v']])
    before = state(pg)
    assert before['names'] == SNAKES and len(before['page']['pins']) == 7
    pg.evaluate("() => window.app.deleteGroup('g1')")
    after = steps_on(pg, before)
    assert after['names'] == ['OLD'] == after['brackets'] and after['pull'] == []
    gone(pg, 'FOH', 'SPAN', 'MIX')
    undo_redo(pg, before, after)


def test_deleting_a_canvas_with_its_screens(page):
    pg, ids = page
    second = pg.evaluate("""async (v) => {
        const app = window.app;
        const send = (method, url, body) => fetch(url, { method,
            headers: { 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body) }).then(r => r.json());
        const id = (await send('POST', '/api/canvas', {})).active_canvas_id;
        const p = await send('GET', '/api/project');
        p.layers.forEach(l => { if (l.id !== v) l.canvas_id = id; });
        await send('PUT', '/api/project', p);
        app._applyProjectUpdate(await send('GET', '/api/project'));
        await app.refreshPortAssignment();
        app.resetHistory('Seed');
        return id;
    }""", ids['v'])
    before = state(pg)
    assert before['names'] == SNAKES
    pg.evaluate("(id) => window.app.deleteCanvas(id)", second)
    after = steps_on(pg, before)
    assert after['names'] == ['MIX', 'OLD'] == after['brackets']
    gone(pg, 'FOH', 'SPAN')
    undo_redo(pg, before, after)


def test_a_locked_screen_keeps_its_snakes_on_a_delete(page):
    pg, ids = page
    pg.evaluate(LOCK_JS, [ids['w']])
    select(pg, ids['w'], ids['v'])
    before = state(pg)
    pg.evaluate("() => window.app.deleteCurrentLayer()")
    after = steps_on(pg, before)
    assert after['names'] == SNAKES and after['toasts'] == [W_LOCKED]


def custom(pg, ids):
    """W drawn by hand: a run for each of its six ports, as they were."""
    pg.evaluate("""async (id) => {
        const app = window.app;
        const w = app.project.layers.find(l => l.id === id);
        app.selectLayer(w);
        const paths = {};
        for (let n = 1; n <= 6; n++) {
            paths[n] = app._dockRunPanels(w, n).map(p => ({ row: p.row, col: p.col }));
        }
        w.flowPattern = 'custom';
        w.customPortPaths = paths;
        w.customPortIndex = 1;
        await app.updateLayers([w]);
        app.updateCustomFlowUI();
        await app.refreshPortAssignment();
        app.resetHistory('Seed');
    }""", ids['w'])
    landed(pg)
    assert pg.evaluate("""(id) => window.app._emptyPortIndices(
        window.app.project.layers.find(l => l.id === id), 6)""", ids['w']) == []


def press(pg, button, port=None):
    if port:
        pg.evaluate("(n) => { window.app.currentLayer.customPortIndex = n; }", port)
    pg.evaluate("(id) => document.getElementById(id).click()", button)


def test_the_sidebars_clear_port_takes_the_snake_with_the_last_run(page):
    pg, ids = page
    custom(pg, ids)
    start = state(pg)
    press(pg, 'custom-clear-port', 1)
    first = steps_on(pg, start)
    assert first['names'] == SNAKES, 'port 2 is still drawn'
    press(pg, 'custom-clear-port', 2)
    after = steps_on(pg, first)
    assert after['names'] == ['SPAN', 'MIX', 'OLD']
    assert after['last'] == 'Custom Clear Port'
    # the ports keep their place on the card for when they are drawn again
    assert after['page']['pins'] == start['page']['pins']
    gone(pg, 'FOH')
    undo_redo(pg, first, after)


def test_ports_cleared_in_the_sidebar_and_in_the_tray_empty_one_snake(page):
    """MIX has W's 5 and 6 and V's 7: W's two in the sidebar, then V's in
    the tray. The empty ports do not hold it."""
    pg, ids = page
    custom(pg, ids)
    press(pg, 'custom-clear-port', 5)
    landed(pg)
    press(pg, 'custom-clear-port', 6)
    assert state(pg)['names'] == SNAKES
    assert clear(pg, f"port-{ids['cards'][0]}-7")['names'] == ['FOH', 'SPAN', 'OLD']


def test_the_sidebars_clear_all_takes_every_snake_it_empties(page):
    pg, ids = page
    custom(pg, ids)
    before = state(pg)
    press(pg, 'custom-clear-all')
    after = steps_on(pg, before)
    assert after['names'] == ['MIX', 'OLD'] == after['brackets'], 'V is on MIX'
    assert after['last'] == 'Custom Clear All'
    gone(pg, 'FOH', 'SPAN')
    undo_redo(pg, before, after)


def test_an_undo_pressed_right_after_a_sidebar_clear_brings_all_back(page):
    """Before the server has answered: the undo waits for the step."""
    pg, ids = page
    custom(pg, ids)
    before = state(pg)
    pg.evaluate("""() => { document.getElementById('custom-clear-all').click();
                           window.app.undo(); }""")
    assert state(pg)['page'] == before['page']


def redrawn(pg, ids, runs):
    """W automatic, with these ports drawn by hand: {number: (port whose
    cabinets, which half of them)}."""
    pg.evaluate("""async ([id, runs]) => {
        const app = window.app;
        const w = app.project.layers.find(l => l.id === id);
        app.selectLayer(w);
        const paths = {};
        for (const [n, [from, half]] of Object.entries(runs)) {
            const all = app._dockRunPanels(w, from).map(p => ({ row: p.row, col: p.col }));
            const cut = all.length / 2;
            paths[n] = half === 0 ? all.slice(0, cut) : half === 1 ? all.slice(cut) : all;
        }
        w.customPortPaths = paths;
        w.customPortOverrides = Object.keys(runs).map(Number);
        await app.updateLayers([w]);
        await app.refreshPortAssignment();
        app.resetHistory('Seed');
    }""", [ids['w'], runs])
    landed(pg)


def test_clear_port_while_a_port_is_redrawn_leaves_its_snake(page):
    """Redraw port 1 of automatic W and Clear Port: it is about to be drawn
    again, or goes back to automatic when the redraw ends. Either way it is
    in use, so FOH stays, though port 2 comes off in the tray meanwhile."""
    pg, ids = page
    pg.evaluate("""(id) => {
        const app = window.app;
        const w = app.project.layers.find(l => l.id === id);
        app.selectLayer(w);
        app.overrideRun(w, 'data', 1);
    }""", ids['w'])
    before = state(pg)
    assert pg.evaluate("() => window.app._portRedrawOpenOn(window.app.currentLayer)")
    press(pg, 'custom-clear-port', 1)
    assert steps_on(pg, before)['names'] == SNAKES
    assert clear(pg, f"port-{ids['cards'][0]}-2")['names'] == SNAKES
    pg.evaluate("() => window.app.endOverrideEdit()")
    after = state(pg)
    assert after['names'] == SNAKES
    assert f"{ids['w']}.0@{ids['cards'][0]}:1" in after['page']['pins']
    # back on automatic, port 1 in use; cleared in the tray, FOH goes
    assert clear(pg, f"port-{ids['cards'][0]}-1")['names'] == ['SPAN', 'MIX', 'OLD']


def test_clear_all_on_an_automatic_screen_takes_the_snake_of_a_port_that_goes(page):
    """Port 6 split by hand into 6 and 7, 7 on a snake of its own. Clear All
    puts W back on its six automatic ports: they are in use, 7 is gone."""
    pg, ids = page
    redrawn(pg, ids, {'6': [6, 0], '7': [6, 1]})
    pg.evaluate("""async ([w, card, box]) => {
        const app = window.app;
        await app._placePort({ layerId: String(w), index: 6, cardId: card, port: 8 });
        await app._processorRequest('/api/snakes', 'POST', { name: 'LONE', ft: 20,
            members: [{ kind: 'cvt', id: box, socket: 8 }] }, 'Snake Ports');
        app.resetHistory('Seed');
    }""", [ids['w'], ids['cards'][0], ids['boxes'][0]])
    before = state(pg)
    assert before['names'] == SNAKES + ['LONE'] and len(before['page']['pins']) == 8
    press(pg, 'custom-clear-all')
    after = steps_on(pg, before)
    # OLD goes too: it is on the backup of port 8, which came back there
    assert after['names'] == ['FOH', 'SPAN', 'MIX']
    assert len(after['page']['pins']) == 7
    undo_redo(pg, before, after)


def test_a_locked_screens_runs_and_snakes_stay_on_a_sidebar_clear(page):
    pg, ids = page
    custom(pg, ids)
    pg.evaluate(LOCK_JS, [ids['w']])
    before = state(pg)
    press(pg, 'custom-clear-all')
    after = state(pg)
    assert after['page'] == before['page'] and after['history'] == before['history']
    assert after['toasts'] == [W_LOCKED]


def request(pg, method, url, body, action):
    pg.evaluate("""([url, method, body, action]) => {
        window.app._processorRequest(url, method, body || undefined, action); }""",
                [url, method, body, action])


@pytest.mark.parametrize('what,left', [
    ('box', ['SPAN', 'OLD']), ('backup box', ['FOH', 'SPAN', 'MIX']),
    ('card', ['OLD']), ('processor', [])])
def test_removing_hardware(page, what, left):
    """OLD is on the backup card's box and carries nothing."""
    pg, ids = page
    before = state(pg)
    at = f"/api/processors/{ids['pid']}"
    if 'box' in what:
        request(pg, 'DELETE', f"{at}/cvts/{ids['boxes'][what == 'backup box']}", None,
                'Remove Breakout Box')
    elif what == 'card':
        request(pg, 'PUT', f'{at}/slots/0', {'deviceId': None}, 'Change Slot Card')
    else:
        request(pg, 'DELETE', at, None, 'Remove Processor')
    after = steps_on(pg, before)
    assert after['names'] == left and after['brackets'] == sorted(left)
    gone(pg, *[n for n in SNAKES if n not in left])
    undo_redo(pg, before, after)


def test_removing_a_box_beside_ports_cleared_by_hand(page):
    """Only W's port 1 is drawn: with the backup box gone, SPAN's ports
    left on the main carry nothing, so it goes. MIX was not on that box."""
    pg, ids = page
    custom(pg, ids)
    pg.evaluate("""async (id) => {
        const app = window.app;
        const w = app.project.layers.find(l => l.id === id);
        w.customPortPaths = { 1: w.customPortPaths[1], 6: w.customPortPaths[6] };
        await app.updateLayers([w]);
        await app.refreshPortAssignment();
        app.resetHistory('Seed');
    }""", ids['w'])
    before = state(pg)
    assert before['names'] == SNAKES
    request(pg, 'DELETE', f"/api/processors/{ids['pid']}/cvts/{ids['boxes'][1]}", None,
            'Remove Breakout Box')
    assert steps_on(pg, before)['names'] == ['FOH', 'MIX']


def test_hiding_moving_and_opening_take_no_snake(page):
    pg, ids = page
    before = state(pg)
    pg.evaluate("""async ([w, card]) => {
        const app = window.app;
        const l = app.project.layers.find(x => x.id === w);
        l.visible = false;
        await app.updateLayers([l]);
        await app._takeOffer({ action: 'move-block', layerId: String(w), cardId: card,
                               firstPort: 9, lastPort: 14 });
    }""", [ids['w'], ids['cards'][0]])
    after = state(pg)
    assert after['page']['pins'] != before['page']['pins']
    assert after['page']['snakes'] == before['page']['snakes']
    open_app(pg)
    assert state(pg)['page']['snakes'] == before['page']['snakes']
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")


# ── the reference show ────────────────────────────────────────────────────

SHOW = private_fixture('live-show-m.json')
real_show = pytest.mark.skipif(bool(private_fixture_missing(SHOW)),
                               reason=str(private_fixture_missing(SHOW)))


def open_show(pg):
    with open(SHOW, encoding='utf-8') as f:
        show = json.load(f)
    pg.evaluate(replaces_show("""async (show) => {
        await fetch('/api/project', {method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify(show)});
    }"""), show)
    open_app(pg)
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    pg.evaluate("() => { window.__toasts = []; window.app.resetHistory('Seed'); }")
    start = state(pg)
    assert len(start['page']['snakes']) == 9 and len(start['page']['pins']) == 20
    return start


@real_show
def test_deleting_and_removing_on_the_reference_show(_page):
    pg = _page
    start = open_show(pg)
    ids = pg.evaluate("""() => window.app.project.layers
        .filter(l => (l.type || 'screen') === 'screen').map(l => l.id)""")
    select(pg, *ids)
    pg.evaluate("() => window.app.deleteCurrentLayer()")
    after = steps_on(pg, start)
    assert after['page']['pins'] == [] and after['page']['snakes'] == []
    assert after['brackets'] == []
    keys(pg, f'{MOD}+z')
    assert state(pg)['page'] == start['page']
    keys(pg, f'{MOD}+Shift+z')
    assert state(pg)['page'] == after['page']
    keys(pg, f'{MOD}+z')
    assert state(pg)['page'] == start['page']
    proc = pg.evaluate("() => window.app.project.processors[0].id")
    # the first card feeds every screen, the second carries their returns
    request(pg, 'PUT', f'/api/processors/{proc}/slots/0', {'deviceId': None}, 'Change Slot Card')
    pg.wait_for_function("() => window.app.project.port_assignments.pins.length === 0")
    after = state(pg)
    assert after['page']['snakes'] == [] and after['brackets'] == []
    keys(pg, f'{MOD}+z')
    assert state(pg)['page'] == start['page']
    keys(pg, f'{MOD}+Shift+z')
    assert state(pg)['page'] == after['page']


@real_show
def test_converting_hardware_on_the_reference_show_keeps_every_snake(_page):
    """Every model its boxes and its processor may become, one by one. A
    screen may be unplugged; the snakes keep their names and lengths."""
    pg = _page
    start = open_show(pg)
    swaps = pg.evaluate("""async () => {
        const app = window.app, out = [];
        for (const p of app._processorsResolved) {
            const at = `/api/processors/${p.id}`;
            const urls = [`${at}/model`, ...p.slots.filter(s => s.card)
                .flatMap(s => (s.card.cvts || []).map(b => `${at}/cvts/${b.id}/model`))];
            for (const u of urls) {
                const { models } = await (await fetch(u)).json();
                models.filter(m => !m.current && !m.reason).forEach(m => out.push([u, m.id]));
            }
        }
        return out;
    }""")
    assert swaps, 'nothing on the show may be converted'
    lost = []
    for url, model in swaps:
        request(pg, 'PUT', url, {'deviceId': model}, 'Change Model')
        pg.wait_for_function("() => window.app.historyIndex === 1")
        got = state(pg)
        if [s[:2] for s in got['page']['snakes']] != [s[:2] for s in start['page']['snakes']]:
            lost.append((url, model, len(got['page']['snakes'])))
        pg.evaluate("() => window.app.undo()")
        pg.wait_for_function("() => window.app.historyIndex === 0")
        assert state(pg)['page'] == start['page'], (url, model)
    assert lost == []

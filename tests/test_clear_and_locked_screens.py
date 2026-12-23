"""A Clear on the Data tab changes nothing a locked screen uses.

A locked screen never changes, and any attempt shows the error saying why.
A Clear kept a locked screen's ports but still forgot the backup ports
picked by hand for them: with every screen on a card locked, clearing the
card said so and dropped its backups all the same.

What a Clear forgets, and what a lock keeps of it:
* the hand-picked backup of a port a locked screen is on, alone or beside an
  unlocked one. The others go, in the same undo step; with nothing left to
  clear, nothing is sent;
* the port cable on a socket a locked screen still holds;
* the snake on the sockets of a locked copy screen whose source is cleared,
  and the copy itself where a half-locked group holds it;
* typed port names, and the picks another card makes of these sockets, are
  not a Clear's to take, locked or not.

Run locally:
    python scripts/run_tests.py --files tests/test_clear_and_locked_screens.py
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import app as app_module  # noqa: E402
from app import _build_initial_project  # noqa: E402

from test_clear_takes_snakes import (  # noqa: E402,F401
    MOD, UNPIN, _page, clear, keys, landed, page, state)
from test_copy_mode import (  # noqa: E402
    H4, _ok, add_boxes, h9, pin, screen, set_mirror, slot_card)


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the routes: a locked copy screen ──────────────────────────────────────

def _copy_rig(client):
    """SL on ports 1-2 of a card in Copy mode, SR its copy, and a snake on
    the sockets SR's ports land on."""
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
    box = next(c['id'] for p in client.get('/api/processors').get_json()['resolved']
               for c in p['slots'][0]['card']['cvts']
               if at[0] in [q['number'] for q in c['ports']])
    _ok(client.post('/api/snakes', json={'name': 'COPY', 'ft': 100, 'members': [
        {'kind': 'cvt', 'id': box, 'socket': n} for n in at]}))
    return a, b, screens


@pytest.mark.parametrize('lock', ['no', 'locked', 'half-locked group'])
def test_a_locked_copy_keeps_its_setting_and_its_snake(client, lock):
    a, b, screens = _copy_rig(client)
    project = app_module.current_project
    layers = {l['id']: l for l in project['layers']}
    if lock == 'locked':
        layers[b]['locked'] = True
    elif lock == 'half-locked group':
        third = screen(client, 'HELD')
        layers = {l['id']: l for l in project['layers']}
        project['groups'] = [{'id': 'g1', 'name': 'G'}]
        for i in (b, third):
            layers[i]['group_id'] = 'g1'
        layers[third]['locked'] = True
    body = _ok(client.post(UNPIN, json={'screens': screens, 'clear': True, 'pins': [
        {'layerId': str(a), 'index': i} for i in range(2)]}))
    got = client.get('/api/project').get_json()
    copy = next(l for l in got['layers'] if l['id'] == b)
    names = [s['name'] for s in got.get('snakes') or []]
    assert got['port_assignments']['pins'] == []
    if lock == 'no':
        assert body['mirrorsCleared'] == [b] and 'dataMirrorOf' not in copy
        assert names == []
    else:
        assert 'mirrorsCleared' not in body and copy['dataMirrorOf'] == a
        assert names == ['COPY']


# ── the tray ──────────────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

# W on ports 1-6 and V on 7 of card A. Backups picked by hand, on card B.
PICKS_JS = """async ([ids, picks]) => {
    const put = (url, body) => fetch(url, { method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body) }).then(async r => {
            if (!r.ok) throw new Error(await r.text()); });
    const card = `/api/processors/${ids.pid}/cards/${ids.cards[0]}`;
    await put(card, { backupCardId: null });
    await put(card, { redundancyMode: 'manual' });
    await put(`${card}/ports/1`, { name: 'HOUSE L' });
    for (const [n, to] of picks) {
        await put(`${card}/ports/${n}`,
                  { backup: { cardId: ids.cards[1], port: to } });
    }
    await window.app.refreshProcessors();
    await window.app.refreshPortAssignment();
    window.app.resetHistory('Seed');
    window.__toasts = [];
    // an earlier test's messages stay five seconds, over the tray's chips
    const host = document.getElementById('app-toast-host');
    if (host) host.replaceChildren();
}"""

LOCK_JS = """async (ids) => {
    const app = window.app;
    const met = app.project.layers.filter(l => ids.includes(l.id));
    met.forEach(l => { l.locked = true; });
    await app.updateLayers(met);
}"""

CARD_JS = """async (cid) => {
    const srv = await (await fetch('/api/project')).json();
    const read = (procs) => {
        for (const p of procs) for (const s of p.slots) {
            if (s.card && s.card.id === cid) {
                return { picks: Object.fromEntries(Object.entries(
                             s.card.backupPorts || {}).map(([k, b]) => [k, b.port])),
                         names: s.card.portNames || {} };
            }
        }
    };
    return [read(srv.processors), read(window.app.project.processors)];
}"""

W_LOCKED = 'W is locked. Unlock it to change it.'
V_LOCKED = 'V is locked. Unlock it to change it.'
BOTH_LOCKED = 'W and V are locked. Unlock them to change them.'


def seed(pg, ids, picks, *locked):
    pg.evaluate(PICKS_JS, [ids, sorted(picks.items())])
    if locked:
        pg.evaluate(LOCK_JS, list(locked))
    landed(pg)
    assert card(pg, ids)['picks'] == {str(k): v for k, v in picks.items()}


def card(pg, ids, slot=0):
    srv, own = pg.evaluate(CARD_JS, ids['cards'][slot])
    assert srv == own, (srv, own)
    return srv


def writes(pg):
    return [s for s in pg.evaluate("() => window.__sent") if s[1] != 'GET'
            and s[0].startswith(('/api/port-assignments/unpin',
                                 '/api/processors', '/api/snakes'))]


def undo_redo(pg, ids, before, picks_before, after, picks_after):
    assert after['history'] == before['history'] + 1
    for combo, st, picks in ((f'{MOD}+z', before, picks_before),
                             (f'{MOD}+Shift+z', after, picks_after)):
        keys(pg, combo)
        now = state(pg)
        assert now['page'] == st['page'], combo
        assert card(pg, ids)['picks'] == picks, combo


@pytest.mark.parametrize('unit', ['port', 'box', 'card'])
def test_a_clear_refused_by_the_lock_keeps_the_backups(page, unit):
    pg, ids = page
    seed(pg, ids, {1: 9, 7: 10}, ids['w'], ids['v'])
    before = state(pg)
    key = {'port': f"port-{ids['cards'][0]}-1", 'box': f"box-{ids['boxes'][0]}",
           'card': f"card-{ids['cards'][0]}"}[unit]
    after = clear(pg, key)
    assert card(pg, ids)['picks'] == {'1': 9, '7': 10}
    assert after['page'] == before['page']
    assert after['history'] == before['history'] and writes(pg) == []
    assert after['toasts'] == [W_LOCKED if unit == 'port' else BOTH_LOCKED]


@pytest.mark.parametrize('unit', ['box', 'card'])
def test_the_unlocked_ports_backups_go_and_the_locked_ones_stay(page, unit):
    """V locked: its port 7 keeps its backup and its cable. W's port 1 and
    the empty port 8 lose theirs, in the release's own undo step."""
    pg, ids = page
    picks = {1: 9, 7: 10, 8: 6}
    seed(pg, ids, picks, ids['v'])
    before = state(pg)
    after = clear(pg, f"{unit}-{ids[unit + ('es' if unit == 'box' else 's')][0]}")
    now = card(pg, ids)
    assert now['picks'] == {'7': 10}
    assert now['names'] == {'1': 'HOUSE L'}
    assert [p.split('.')[0] for p in after['page']['pins']] == [str(ids['v'])]
    assert after['toasts'] == [V_LOCKED]
    undo_redo(pg, ids, before, {str(k): v for k, v in picks.items()},
              after, {'7': 10})


def test_only_locked_backups_on_the_unit_leave_the_release_its_undo_step(page):
    pg, ids = page
    seed(pg, ids, {1: 9, 6: 10}, ids['w'])
    before = state(pg)
    after = clear(pg, f"box-{ids['boxes'][0]}")
    assert card(pg, ids)['picks'] == {'1': 9, '6': 10}
    assert len(after['page']['pins']) == 6
    assert after['page']['cables'] == before['page']['cables']
    assert after['toasts'] == [W_LOCKED] and after['last'] == 'Release Ports'
    assert writes(pg) == [[UNPIN, 'POST']]
    undo_redo(pg, ids, before, {'1': 9, '6': 10}, after, {'1': 9, '6': 10})


def test_a_backup_on_an_empty_port_still_clears_beside_locked_ones(page):
    pg, ids = page
    seed(pg, ids, {1: 9, 8: 10}, ids['w'], ids['v'])
    before = state(pg)
    after = clear(pg, f"box-{ids['boxes'][0]}")
    assert card(pg, ids)['picks'] == {'1': 9}
    assert after['page'] == before['page'] and after['toasts'] == [BOTH_LOCKED]
    undo_redo(pg, ids, before, {'1': 9, '8': 10}, after, {'1': 9})


@pytest.mark.parametrize('unit', ['port', 'box'])
def test_a_port_a_locked_screen_shares_keeps_its_backup_and_cable(page, unit):
    """V put on W's port 5 too, V locked: W comes off, the backup and the
    cable stay for V."""
    pg, ids = page
    seed(pg, ids, {5: 9})
    pg.evaluate("""([v, card]) => window.app._assignmentRequest(
        '/api/port-assignments/place', 'POST', { layerId: String(v), index: 0,
            cardId: card, port: 5, confirm: true }, null, 'Place Port')""",
                [ids['v'], ids['cards'][0]])
    pg.evaluate(LOCK_JS, [ids['v']])
    before = state(pg)
    on = [p for p in before['page']['pins'] if p.endswith(':5')]
    assert len(on) == 2, before['page']['pins']
    after = clear(pg, f"port-{ids['cards'][0]}-5" if unit == 'port'
                  else f"box-{ids['boxes'][0]}")
    assert card(pg, ids)['picks'] == {'5': 9}
    assert [p for p in after['page']['pins'] if p.endswith(':5')] \
        == [p for p in on if p.startswith(f"{ids['v']}.")]
    assert f"{ids['boxes'][0]}:5:10" in after['page']['cables']
    assert after['toasts'] == [V_LOCKED]
    undo_redo(pg, ids, before, {'5': 9}, after, {'5': 9})


def test_a_half_locked_group_keeps_the_backups_of_its_unlocked_screen(page):
    pg, ids = page
    seed(pg, ids, {7: 10})
    pg.evaluate("""([w, v]) => {
        const app = window.app;
        app.project.groups = [{ id: 'g1', name: 'G' }];
        app.project.layers.forEach(l => { l.group_id = 'g1'; l.locked = l.id === w; });
    }""", [ids['w'], ids['v']])
    pins = state(pg)['page']['pins']
    after = clear(pg, f"port-{ids['cards'][0]}-7")
    assert after['toasts'] == [W_LOCKED] and writes(pg) == []
    assert card(pg, ids)['picks'] == {'7': 10} and after['page']['pins'] == pins


def test_a_port_the_locked_screen_holds_but_no_longer_draws_keeps_its_backup(page):
    pg, ids = page
    seed(pg, ids, {8: 9}, ids['v'])
    pg.evaluate("""([v, card]) => window.app.project.port_assignments.pins.push(
        { layerId: String(v), index: 1, cardId: card, port: 8 })""",
                [ids['v'], ids['cards'][0]])
    toasts = pg.evaluate("""async (cid) => {
        const app = window.app;
        window.__sent = [];
        await app._clearMenuForDock({ type: 'port', cardId: cid, port: 8,
                                      title: 'port 8' }).run();
        return window.__toasts;
    }""", ids['cards'][0])
    assert toasts == [V_LOCKED] and writes(pg) == []
    assert card(pg, ids)['picks'] == {'8': 9}


def test_clearing_the_backup_card_leaves_the_backups_pointing_at_it(page):
    """Card A's ports pick sockets of card B. Clearing B takes B's old
    snake and nothing of A's, W locked or not."""
    pg, ids = page
    seed(pg, ids, {1: 9, 7: 10}, ids['w'])
    before = state(pg)
    after = clear(pg, f"card-{ids['cards'][1]}")
    assert card(pg, ids)['picks'] == {'1': 9, '7': 10}
    assert after['page']['pins'] == before['page']['pins']
    assert after['page']['cables'] == before['page']['cables']
    assert 'OLD' not in after['names'] and after['toasts'] == []

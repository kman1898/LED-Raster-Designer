"""Hardware a locked screen is on is not removed.

A locked screen never changes. Removing a distro one is fed from is refused
(removeDistro, app-distros.js); so is removing a breakout box, a card or a
processor one of its ports is on, main or backup, and putting another card
in the slot, which unplugs what was there. A box taken off a card can slide
the ones after it up a trunk, so that is refused too where a locked screen
is on one that would move. The error names the screens, nothing changes and
there is no undo step. The page says so before it asks, and the server
refuses by itself (routes_processors._removal_locked).

A model change has its own refusal (model_swap.py) and is not tested here.

Run locally:
    python scripts/run_tests.py --files tests/test_remove_hardware_and_locked_screens.py
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import app as app_module  # noqa: E402
import port_assignment  # noqa: E402

from test_clear_and_locked_screens import (  # noqa: E402
    BOTH_LOCKED, LOCK_JS, V_LOCKED, W_LOCKED)
from test_clear_takes_snakes import (  # noqa: E402,F401
    MOD, _page, keys, landed, page, rig, state)
from test_copy_mode import (  # noqa: E402
    H4, _ok, add_boxes, card_of, h9, pin, screen, slot_card)


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the server ────────────────────────────────────────────────────────────
# Rig: W on card A's ports 1-6, V on 7, a CVT10 on each card; card B backs
# card A up.

def lock(*ids, locked=True):
    for layer in app_module.current_project['layers']:
        if layer['id'] in ids:
            layer['locked'] = locked


def refused(client, said, method, url, **body):
    """This removal is refused in these words and writes nothing."""
    before = client.get('/api/project').get_json()
    resp = client.open(url, method=method, json=body or None)
    assert resp.status_code == 409, resp.get_data(as_text=True)
    assert resp.get_json() == {'error': said, 'locked': True}
    assert client.get('/api/project').get_json() == before


def removals(rig):
    at = f'/api/processors/{rig.pid}'
    return {'box': ('DELETE', f'{at}/cvts/{rig.box[rig.a]}', {}),
            'backup box': ('DELETE', f'{at}/cvts/{rig.box[rig.b]}', {}),
            'card': ('PUT', f'{at}/slots/0', {'deviceId': None}),
            'backup card': ('PUT', f'{at}/slots/1', {'deviceId': None}),
            'other card': ('PUT', f'{at}/slots/0',
                           {'deviceId': 'novastar-card-h-20xrj45'}),
            'other backup card': ('PUT', f'{at}/slots/1',
                                  {'deviceId': 'novastar-card-h-20xrj45'}),
            'processor': ('DELETE', at, {})}


WAYS = ['box', 'backup box', 'card', 'backup card', 'other card',
        'other backup card', 'processor']


@pytest.mark.parametrize('what', WAYS)
def test_the_server_refuses_what_a_locked_screen_is_on(rig, what):
    method, url, body = removals(rig)[what]
    lock(rig.w)
    refused(rig.client, W_LOCKED, method, url, **body)
    lock(rig.v)
    refused(rig.client, BOTH_LOCKED, method, url, **body)
    lock(rig.w, rig.v, locked=False)
    _ok(rig.client.open(url, method=method, json=body or None))


def test_a_half_locked_group_holds_its_hardware(rig):
    """W is not locked itself; V, in its group, is."""
    project = app_module.current_project
    project['groups'] = [{'id': 'g1', 'name': 'G', 'layer_ids': [rig.w, rig.v]}]
    for layer in project['layers']:
        layer['group_id'] = 'g1'
    rig.release((rig.v, 0))
    lock(rig.v)
    for method, url, body in removals(rig).values():
        refused(rig.client, V_LOCKED, method, url, **body)


def test_hardware_with_no_locked_screen_on_it_goes(rig):
    """V, unlocked, on a processor of its own beside locked W's."""
    lock(rig.w)
    other = _ok(rig.client.post('/api/processors',
                                json={'deviceId': 'novastar-h9'}))['processors'][1]['id']
    card = slot_card(rig.client, other, 0, 'novastar-card-h-16xrj45-2xfiber')
    st = add_boxes(rig.client, other, card, 1)
    box = st['processors'][1]['slots'][0]['card']['cvts'][0]['id']
    _ok(pin(rig.client, rig.screens, rig.v, 0, card, 1))
    at = f'/api/processors/{other}'
    _ok(rig.client.delete(f'{at}/cvts/{box}'))
    _ok(rig.client.put(f'{at}/slots/0', json={'deviceId': 'novastar-card-h-20xrj45'}))
    _ok(rig.client.put(f'{at}/slots/0', json={'deviceId': None}))
    _ok(rig.client.delete(at))
    assert len(rig.project()['processors']) == 1


def test_a_card_goes_into_an_empty_slot_beside_a_locked_screen(rig):
    lock(rig.w)
    at = f'/api/processors/{rig.pid}/slots/2'
    _ok(rig.client.put(at, json={'deviceId': 'novastar-card-h-20xrj45'}))
    _ok(rig.client.put(at, json={'deviceId': None}))


def test_a_port_picked_by_hand_as_a_backup_holds_its_box(rig):
    """The 1:1 pair off, port 1 backed up by card B's port 8 by hand."""
    at = f'/api/processors/{rig.pid}'
    _ok(rig.client.put(f'{at}/cards/{rig.a}', json={'backupCardId': None}))
    _ok(rig.client.put(f'{at}/cards/{rig.a}', json={'redundancyMode': 'manual'}))
    _ok(rig.client.put(f'{at}/cards/{rig.a}/ports/1',
                       json={'backup': {'cardId': rig.b, 'port': 8}}))
    assert [list(c['backupRoles']) for c in port_assignment.cards_in(
        app_module.current_project['processors'])] == [[], [8]]
    lock(rig.w)
    method, url, body = removals(rig)['backup box']
    refused(rig.client, W_LOCKED, method, url, **body)
    # the pick is W's; V's port has no backup, so V locked holds nothing here
    lock(rig.w, locked=False)
    lock(rig.v)
    _ok(rig.client.open(url, method=method))


def boxes_on(client, cid):
    return [(b['id'], b['trunkIndex'], [p['number'] for p in b['ports']])
            for b in card_of(client, cid)['cvts']]


def test_a_box_that_would_slide_under_a_locked_screen_stays(client):
    """Two boxes on an H_16xRJ45+2xfiber's fibers: ports 1-8 and 9-16. The
    first removed, the second slides up onto 1-8, so locked W on port 9
    would come off its box."""
    pid = h9(client)
    cid = slot_card(client, pid, 0, 'novastar-card-h-16xrj45-2xfiber')
    add_boxes(client, pid, cid, 2)
    first, second = boxes_on(client, cid)
    w = screen(client, 'W')
    screens = [{'layerId': str(w), 'name': 'W', 'ports': 1}]
    _ok(pin(client, screens, w, 0, cid, second[2][0]))
    _ok(client.put(f'/api/layer/{w}', json={'locked': True}))
    url = f'/api/processors/{pid}/cvts/{first[0]}'
    refused(client, 'CVT10-S B would move. ' + W_LOCKED, 'DELETE', url)
    _ok(client.put(f'/api/layer/{w}', json={'locked': False}))
    _ok(client.delete(url))
    after = boxes_on(client, cid)
    assert after[0][0] == second[0] and after[0][1:] != second[1:], \
        'the second box did not move: this test proves nothing'


def test_the_last_box_goes_with_a_locked_screen_on_the_first(client):
    pid = h9(client)
    cid = slot_card(client, pid, 0, 'novastar-card-h-16xrj45-2xfiber')
    add_boxes(client, pid, cid, 2)
    first, second = boxes_on(client, cid)
    w = screen(client, 'W')
    _ok(pin(client, [{'layerId': str(w), 'name': 'W', 'ports': 1}], w, 0, cid, 1))
    _ok(client.put(f'/api/layer/{w}', json={'locked': True}))
    _ok(client.delete(f'/api/processors/{pid}/cvts/{second[0]}'))
    assert boxes_on(client, cid) == [first]


def test_boxes_that_keep_their_place_let_the_one_before_them_go(client):
    """On an H_4xfiber the ports are the boxes' own, and the later boxes
    hold their trunks: nothing under locked W moves."""
    pid = h9(client)
    cid = slot_card(client, pid, 0, H4, mode='independent')
    add_boxes(client, pid, cid, 3)
    first, second, third = boxes_on(client, cid)
    w = screen(client, 'W')
    _ok(pin(client, [{'layerId': str(w), 'name': 'W', 'ports': 1}], w, 0, cid,
            third[2][0]))
    _ok(client.put(f'/api/layer/{w}', json={'locked': True}))
    _ok(client.delete(f'/api/processors/{pid}/cvts/{first[0]}'))
    assert boxes_on(client, cid) == [second, third]
    refused(client, W_LOCKED, 'DELETE', f'/api/processors/{pid}/cvts/{third[0]}')


# ── the gestures ──────────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

def gear(pg, ids, what):
    """The control the gear holds for this removal, pressed."""
    pg.evaluate("""([ids, what]) => {
        const app = window.app;
        const proc = app._processorsResolved.find(p => p.id === ids.pid);
        const card = proc.slots[0].card;
        const el = what === 'box' ? app._buildBoxGearContent(proc, card, card.cvts[0])
            : app._buildProcGearContent(proc);
        el.id = 'zz-gear';
        document.body.appendChild(el);
        try {
            if (what === 'box' || what === 'processor') {
                [...el.querySelectorAll('button')]
                    .find(b => /^Remove (box|processor)$/.test(b.textContent.trim())).click();
            } else {
                const pick = el.querySelector(`[data-lrd-field="processor-slot-${ids.pid}-0"]`);
                pick.value = what === 'card' ? '' : 'novastar-card-h-20xrj45';
                pick.dispatchEvent(new Event('change', { bubbles: true }));
            }
        } finally { el.remove(); }
    }""", [ids, what])


@pytest.mark.parametrize('what', ['box', 'card', 'other card', 'processor'])
def test_the_page_refuses_and_says_who_is_locked(page, what):
    pg, ids = page
    pg.evaluate(LOCK_JS, [ids['w']])
    before = state(pg)
    pg.evaluate("() => { window.__sent = []; }")
    gear(pg, ids, what)
    after = state(pg)
    assert after['toasts'] == [W_LOCKED]
    assert after['page'] == before['page'] and after['brackets'] == before['brackets']
    assert after['history'] == before['history'] and after['last'] == before['last']
    sent = pg.evaluate("() => window.__sent")
    assert not [s for s in sent if s[1] != 'GET' and s[0].startswith('/api/processors')], sent
    # unlocked, it goes, in one step that undo takes back
    pg.evaluate("""async (id) => { const l = window.app.project.layers.find(x => x.id === id);
        l.locked = false; await window.app.updateLayers([l]); }""", ids['w'])
    free = state(pg)
    gear(pg, ids, what)
    pg.wait_for_function("(n) => window.app.history.length > n", arg=free['history'])
    gone = state(pg)
    assert gone['history'] == free['history'] + 1 and gone['page'] != free['page']
    keys(pg, f'{MOD}+z')
    assert state(pg)['page'] == free['page']


@pytest.mark.parametrize('how', ['backup card', 'backup box'])
def test_the_page_refuses_to_take_a_locked_screens_backup(page, how):
    pg, ids = page
    pg.evaluate(LOCK_JS, [ids['v']])
    before = state(pg)
    pg.evaluate("""([ids, how]) => { const at = `/api/processors/${ids.pid}`;
        how === 'backup card'
            ? window.app._processorRequest(`${at}/slots/1`, 'PUT', { deviceId: null }, 'Change Slot Card')
            : window.app._processorRequest(`${at}/cvts/${ids.boxes[1]}`, 'DELETE', undefined,
                                           'Remove Breakout Box'); }""", [ids, how])
    after = state(pg)
    assert after['toasts'] == [V_LOCKED]
    assert after['page'] == before['page'] and after['history'] == before['history']


def test_a_refusal_only_the_server_makes_leaves_no_step(page):
    """A box that would slide under the locked screen: the page asks, the
    server says no, and the page says who."""
    pg, ids = page
    box = pg.evaluate("""async (ids) => {
        const app = window.app, at = `/api/processors/${ids.pid}`;
        await app._processorRequest(`${at}/cards/${ids.cards[0]}/cvts`, 'POST',
            { deviceId: 'novastar-cvt10', pair: false }, 'Add');
        await app._assignmentRequest('/api/port-assignments/unpin', 'POST',
            { layerId: String(ids.w) }, null, 'Seed');
        await app._assignmentRequest('/api/port-assignments/unpin', 'POST',
            { layerId: String(ids.v) }, null, 'Seed');
        await app._placePort({ layerId: String(ids.v), index: 0, cardId: ids.cards[0], port: 9 });
        await app.refreshPortAssignment();
        return ids.boxes[0];
    }""", ids)
    pg.evaluate(LOCK_JS, [ids['v']])
    before = state(pg)
    assert before['page']['pins'] == [f"{ids['v']}.0@{ids['cards'][0]}:9"]
    pg.evaluate("""([pid, box]) => { window.app._processorRequest(
        `/api/processors/${pid}/cvts/${box}`, 'DELETE', undefined, 'Remove Breakout Box'); }""",
                [ids['pid'], box])
    landed(pg)
    after = state(pg)
    assert after['toasts'][-1:] == ['CVT10-S B would move. ' + V_LOCKED]
    assert after['page'] == before['page'] and after['history'] == before['history']

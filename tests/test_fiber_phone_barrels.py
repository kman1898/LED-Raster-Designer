"""The fiber patch page on a phone across barrels and for signals
(routes_fiber_phone.py fiber_cards and put-back, fiber-phone.js).

A row is one leg of a run on the chosen cable: a box's link, each leg of
one that crosses a Fiber Plan barrel (read back through the barrels,
fiber_link_legs), and each leg of a signal (project.fiberSignals). A leg
before a barrel is checked off in the Fiber Plan's own record
(fiberPlan.patched, by its strands). What this file pins:

* The server: every cable some leg rides is on the page, one that carries
  only a leg before a barrel or only signals too. A cable with a barrel or
  a signal on it names its two ends by their places ("Video World end",
  "HL Truss end"); one with box links alone reads Processor end and
  Breakout end as it always did. Each row says what it reads at each of its
  own ends, which of them can be checked off (a signal only where it plugs
  in, never at a barrel) and whether it rides the cable the other way. A
  signal's check says the leg it was pressed on and is refused once that
  leg has moved; the put-back of a strand marked bad restores a signal's
  leg and its checks as it does a box link's.
* The phone: the end picker names the places; a row reads its run and its
  barrel; checking off a leg before a barrel, and a signal's end, shows on a
  second phone and the computer at once; a row at a signal's barrel has no
  box to check; a row turned round reads its own end; hold to mark bad and
  Undo work on a signal's leg; and a tap from a phone that had not heard of
  another's check sets what that phone showed, never a flip of the
  computer's.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_fiber_phone_barrels.py
"""
import json
import os
import pathlib
import shutil
import subprocess
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)

from conftest import NODE, open_app, settled  # noqa: E402

BOTH_OFF = {'processor': False, 'breakout': False}


def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def _refused(resp, code=400):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()['error']


def _cards(client):
    return {c['name']: c for c in _ok(client.get('/api/fiber-phone/cables'))['cables']}


def _rows(card):
    return {r['id']: r for r in card['rows']}


def _signal(client, sid):
    return next(s for s in client.get('/api/fiber-signals').get_json()['signals'] if s['id'] == sid)


def _barrel(client, *barrels):
    """The Fiber Plan's barrels, put as the Fiber Plan tab puts them."""
    return _ok(client.put('/api/project/fiber-plan', json={'barrels': list(barrels)}))['fiberPlan']


def _plan(client):
    return _ok(client.get('/api/project')).get('fiberPlan') or {}


def _via_show(client):
    """Video World, HL Truss and FOH. An SX40 at Video World; XD A over a
    TAC 12 to the truss, a barrel there, and a TAC 4 on to it; XD B on the
    TAC 12 alone; Comms (a network line) from a switch at Video World to
    FOH over the TAC 12 and a TAC 4 from the truss; Cam 1 (SDI) from FOH to
    Video World on a cable of its own; Return (SDI) from the truss back to
    Video World on the TAC 12, the other way round."""
    def beach(name):
        return _ok(client.post('/api/beaches', json={'name': name}), 201)['beach']['id']

    def cable(name, strands, **kw):
        body = dict(kind='tac', strands=strands, name=name, connector='LC duplex', duplex=True, **kw)
        return _ok(client.post('/api/fiber-cables', json=body), 201)['fiberCables'][-1]['id']

    def signal(**body):
        return _ok(client.post('/api/fiber-signals', json=body), 201)['signals'][0]
    ids = {'vw': beach('Video World'), 'truss': beach('HL Truss'), 'foh': beach('FOH')}
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40', 'name': 'S1'}), 201)
    ids['pid'] = st['processors'][-1]['id']
    ids['xds'] = [b['id'] for b in st['processors'][-1]['slots'][0]['card']['cvts']]
    _ok(client.put(f"/api/processors/{ids['pid']}", json={'beachId': ids['vw']}))
    ids['trunk'] = cable('VW to Truss', 12)
    ids['tail'] = cable('Truss to XD', 4)
    ids['foh_tail'] = cable('Truss to FOH', 4)
    ids['cam'] = cable('FOH snake', 4)
    url = f"/api/processors/{ids['pid']}/cvts"
    # XD A: trunk strands 1 and 2 meet the tail's 1 and 2 at a barrel at the
    # truss, and the box's link is on the tail
    _barrel(client, {'id': 'bar1', 'from': ids['trunk'], 'to': ids['tail'], 'beachId': ids['truss'],
                     'fromStrands': [1, 2]})
    _ok(client.put(f"{url}/{ids['xds'][0]}/fiber-links/p1", json={'cable': ids['tail'], 'strands': [1, 2]}))
    _ok(client.put(f"{url}/{ids['xds'][1]}/fiber-links/p1", json={'cable': ids['trunk']}))
    ids['comms'] = signal(type='network', name='Comms',
                          **{'from': {'place': ids['vw'], 'device': 'Switch 1', 'port': '24'},
                             'to': {'place': ids['foh']}},
                          legs=[{'cable': ids['trunk'], 'at': ids['truss']}, {'cable': ids['foh_tail']}])
    ids['cam1'] = signal(type='sdi', name='Cam 1', **{'from': {'place': ids['foh']}, 'to': {'place': ids['vw']}},
                         legs=[{'cable': ids['cam']}])
    ids['ret'] = signal(type='sdi', name='Return', **{'from': {'place': ids['truss']}, 'to': {'place': ids['vw']}},
                        legs=[{'cable': ids['trunk']}])
    return ids


# ── 1. The server ─────────────────────────────────────────────────────────

def test_every_cable_a_leg_rides_is_on_the_page_with_its_ends_named(client):
    ids = _via_show(client)
    cards = _cards(client)
    assert list(cards) == ['VW to Truss', 'Truss to XD', 'Truss to FOH', 'FOH snake']
    assert {n: (c['ends']['processor'], c['ends']['breakout']) for n, c in cards.items()} == {
        'VW to Truss': ('Video World end', 'HL Truss end'),
        'Truss to XD': ('HL Truss end', 'Breakout end'),
        'Truss to FOH': ('HL Truss end', 'FOH end'),
        'FOH snake': ('FOH end', 'Video World end'),
    }
    xa, xb = ids['xds'][0], ids['xds'][1]
    trunk = _rows(cards['VW to Truss'])
    assert list(trunk) == [f"{xa}:p1@{ids['trunk']}", f'{xb}:p1',
                           f"{ids['comms']}@{ids['trunk']}", f"{ids['ret']}@{ids['trunk']}"]
    via = trunk[f"{xa}:p1@{ids['trunk']}"]
    box = f"{via['title']} · X1"
    assert (via['kind'], via['leg'], via['legs'], via['strands'], via['flip']) == ('link', 0, 2, [1, 2], False)
    assert via['at'] == {'processor': {'title': 'S1 · Trunk A', 'to': f'To {box} through HL Truss'},
                         'breakout': {'title': box, 'to': 'Barrel at HL Truss'}}
    assert via['checks'] == {'processor': True, 'breakout': True} and via['patched'] == BOTH_OFF
    assert via['url'].endswith(f'/cvts/{xa}/fiber-links/p1/patched') and via['extension'] == ''
    # the link on this cable alone reads as it always did
    plain = trunk[f'{xb}:p1']
    assert (plain['leg'], plain['legs'], plain['strands']) == (0, 1, [3, 4])
    assert plain['at']['processor']['to'] == f"To {plain['title']} · X1" and plain['at']['breakout']['to'] == ''
    comms = trunk[f"{ids['comms']}@{ids['trunk']}"]
    assert (comms['kind'], comms['signal'], comms['leg'], comms['legs'], comms['strands']) \
        == ('signal', ids['comms'], 0, 2, [5, 6])
    assert comms['at'] == {'processor': {'title': 'Comms · Network', 'to': 'Switch 1 · 24 · To FOH'},
                           'breakout': {'title': 'Comms · Network', 'to': 'Barrel at HL Truss'}}
    # a signal is checked where it plugs in, never at a barrel
    assert comms['checks'] == {'processor': True, 'breakout': False}
    assert comms['url'] == f"/api/fiber-signals/{ids['comms']}"
    # Return rides the trunk from the truss back to Video World
    ret = trunk[f"{ids['ret']}@{ids['trunk']}"]
    assert ret['flip'] is True and ret['checks'] == {'processor': True, 'breakout': True}
    assert ret['at']['processor'] == {'title': 'Return · SDI', 'to': 'To Video World'}
    assert ret['at']['breakout'] == {'title': 'Return · SDI', 'to': 'From HL Truss'}
    # the box leg past the barrel
    tail, = cards['Truss to XD']['rows']
    assert (tail['id'], tail['leg'], tail['strands']) == (f'{xa}:p1', 1, [1, 2])
    assert tail['at'] == {'processor': {'title': box, 'to': 'Barrel at HL Truss'},
                          'breakout': {'title': box, 'to': ''}}
    foh, = cards['Truss to FOH']['rows']
    assert foh['checks'] == {'processor': False, 'breakout': True} and foh['at']['breakout']['to'] == 'From Video World'
    cam, = cards['FOH snake']['rows']
    assert cam['flip'] is False and cam['at']['processor']['to'] == 'To Video World'


def test_box_links_alone_read_processor_and_breakout(client):
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40', 'name': 'S1'}), 201)
    pid, xds = st['processors'][-1]['id'], [b['id'] for b in st['processors'][-1]['slots'][0]['card']['cvts']]
    tac = _ok(client.post('/api/fiber-cables', json={'kind': 'tac', 'strands': 12}), 201)['fiberCables'][-1]['id']
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/fiber-links/p1', json={'cable': tac}))
    card, = _cards(client).values()
    assert card['ends'] == {'processor': 'Processor end', 'breakout': 'Breakout end'}
    row, = card['rows']
    assert (row['id'], row['kind'], row['flip'], row['leg'], row['legs']) == (f'{xds[0]}:p1', 'link', False, 0, 1)


def test_an_end_with_no_place_says_what_plugs_in_there(client):
    """No location on the processor: the trunk's near end is its processor
    end; the barrel's location names the other."""
    truss = _ok(client.post('/api/beaches', json={'name': 'HL Truss'}), 201)['beach']['id']
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40', 'name': 'S1'}), 201)
    pid, xds = st['processors'][-1]['id'], [b['id'] for b in st['processors'][-1]['slots'][0]['card']['cvts']]
    made = [_ok(client.post('/api/fiber-cables', json={'kind': 'tac', 'strands': 4, 'name': n}), 201)
            ['fiberCables'][-1]['id'] for n in ('Trunk', 'Tail')]
    _barrel(client, {'id': 'bar1', 'from': made[0], 'to': made[1], 'beachId': truss})
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/fiber-links/p1', json={'cable': made[1], 'strands': [1, 2]}))
    cards = _cards(client)
    assert cards['Trunk']['ends'] == {'processor': 'Processor end', 'breakout': 'HL Truss end'}
    assert cards['Tail']['ends'] == {'processor': 'HL Truss end', 'breakout': 'Breakout end'}


def test_a_leg_before_a_barrel_is_checked_on_its_own(client):
    ids = _via_show(client)
    via = _rows(_cards(client)['VW to Truss'])[f"{ids['xds'][0]}:p1@{ids['trunk']}"]
    _ok(client.put(via['url'], json={'end': 'breakout', 'patched': True, 'leg': 0,
                                     'cable': ids['trunk'], 'strands': [1, 2]}))
    cards = _cards(client)
    assert _rows(cards['VW to Truss'])[via['id']]['patched'] == {'processor': False, 'breakout': True}
    assert cards['Truss to XD']['rows'][0]['patched'] == BOTH_OFF
    # the check lives in the Fiber Plan's record, by the leg's strands; the
    # box leg's own stays on the link
    assert _plan(client)['patched'] == {ids['trunk']: {'breakout': [1, 2]}}
    why = _refused(client.put(via['url'], json={'end': 'processor', 'patched': True, 'leg': 0,
                                                'cable': ids['trunk'], 'strands': [3, 4]}), 409)
    assert 'just moved to other strands' in why
    # a barrels save that keeps the leg keeps its check ...
    bar1 = {'id': 'bar1', 'from': ids['trunk'], 'to': ids['tail'], 'beachId': ids['truss'], 'fromStrands': [1, 2]}
    _barrel(client, bar1, {'id': 'bar2', 'from': ids['trunk'], 'to': ids['foh_tail'], 'beachId': ids['truss'],
                           'fromStrands': [11, 12]})
    assert _plan(client)['patched'] == {ids['trunk']: {'breakout': [1, 2]}}
    assert _rows(_cards(client)['VW to Truss'])[via['id']]['patched'] == {'processor': False, 'breakout': True}
    # ... and one that takes the barrel away lets it go: the run is its box
    # leg alone now
    _barrel(client)
    assert 'patched' not in _plan(client)
    assert via['id'] not in _rows(_cards(client)['VW to Truss'])


def test_a_signal_is_checked_at_its_ends_and_refused_once_it_moved(client):
    ids = _via_show(client)
    url = f"/api/fiber-signals/{ids['comms']}"
    seen = {'leg': 0, 'cable': ids['trunk'], 'strands': [5, 6]}
    _ok(client.put(url, json={'patched': {'from': True}, **seen}))
    assert _signal(client, ids['comms'])['patched'] == {'from': True, 'to': False}
    comms = _rows(_cards(client)['VW to Truss'])[f"{ids['comms']}@{ids['trunk']}"]
    assert comms['patched'] == {'processor': True, 'breakout': False}
    foh, = _cards(client)['Truss to FOH']['rows']
    assert foh['patched'] == BOTH_OFF
    # the other phone moved it meanwhile
    _ok(client.post(f"/api/fiber-cables/{ids['trunk']}/swap", json={'from': [5, 6], 'to': [7, 8]}))
    why = _refused(client.put(url, json={'patched': {'from': True}, **seen}), 409)
    assert why == 'Comms just moved to other strands. Look again before you check it off.'
    assert _signal(client, ids['comms']).get('patched') is None
    assert 'leg must be' in _refused(client.put(url, json={'patched': {'to': True}, 'leg': 2}))
    _ok(client.put(url, json={'patched': {'to': True}, 'leg': 1, 'cable': ids['foh_tail'], 'strands': [1, 2]}))
    assert _signal(client, ids['comms'])['patched'] == {'from': False, 'to': True}


def test_put_back_restores_a_signals_leg_and_its_checks(client):
    ids = _via_show(client)
    url = f"/api/fiber-signals/{ids['comms']}"
    _ok(client.put(url, json={'patched': {'from': True, 'to': True}}))
    st = _ok(client.put(f"/api/fiber-cables/{ids['trunk']}/strands/6", json={'bad': True}))
    did = st['strand']
    assert (did['signalId'], did['leg'], did['from'], did['to']) == (ids['comms'], 0, [5, 6], [9, 10])
    assert st['wasPatched'] == {'from': True, 'to': True}
    assert _signal(client, ids['comms'])['patched'] == {'from': False, 'to': True}
    back = {'cable': ids['trunk'], 'strand': 6, 'bad': False,
            'link': {'signal': did['signalId'], 'from': did['from'], 'to': did['to'], 'patched': st['wasPatched']}}
    # checked off on its new strands: left as it is
    _ok(client.put(url, json={'patched': {'from': True}}))
    assert 'changed since' in _refused(client.post('/api/fiber-phone/put-back', json=back), 409)
    _ok(client.put(url, json={'patched': {'from': False}}))
    _ok(client.post('/api/fiber-phone/put-back', json=back))
    sig = _signal(client, ids['comms'])
    assert sig['legs'][0]['strands'] == [5, 6] and sig['legs'][1]['strands'] == [1, 2]
    assert sig['patched'] == {'from': True, 'to': True}
    st = _ok(client.get('/api/processors'))
    assert next(c for c in st['fiberCables'] if c['id'] == ids['trunk'])['badStrands'] == []
    # a box link's leg before a barrel, the same way
    st = _ok(client.put(f"/api/fiber-cables/{ids['trunk']}/strands/1", json={'bad': True}))
    did = st['strand']
    assert (did['boxId'], did['leg'], did['to']) == (ids['xds'][0], 0, [9, 10])
    _ok(client.post('/api/fiber-phone/put-back', json={
        'cable': ids['trunk'], 'strand': 1, 'bad': False,
        'link': {'box': did['boxId'], 'key': did['key'], 'from': did['from'], 'to': did['to'],
                 'patched': st['wasPatched']}}))
    trunk = _rows(_cards(client)['VW to Truss'])
    assert trunk[f"{ids['xds'][0]}:p1@{ids['trunk']}"]['strands'] == [1, 2]
    # a signal that is gone, or never was
    assert 'changed since' in _refused(client.post('/api/fiber-phone/put-back', json=dict(
        back, link=dict(back['link'], signal='sig999'))), 409)


@pytest.mark.skipif(shutil.which('node') is None, reason='node is not installed')
def test_the_pages_signal_type_names_are_the_servers(tmp_path):
    """The Strands window names a signal's type by fiber-strands.js's own
    list: it is the server's, word for word, and an unknown one is Other."""
    import processor_catalog as catalog
    module = pathlib.Path(HERE, '..', 'src', 'static', 'js', 'fiber-strands.js').resolve().as_uri()
    script = tmp_path / 'names.mjs'
    script.write_text(f"""
import * as m from '{module}';
console.log(JSON.stringify([m.FIBER_SIGNAL_TYPE_NAMES, m.fiberSignalTypeName('nonsense'),
    m.fiberSignalTypeName('constructor')]));
""", encoding='utf-8')
    out = subprocess.run([*NODE, str(script)], capture_output=True, text=True, encoding='utf-8', timeout=120)
    assert out.returncode == 0, out.stderr[-2000:]
    names, unknown, odd = json.loads(out.stdout.strip().splitlines()[-1])
    assert names == {t['id']: t['name'] for t in catalog.FIBER_SIGNAL_TYPES}
    assert unknown == odd == catalog.fiber_signal_type('nonsense')['name'] == 'Other'


# ── 2. In the browser ─────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_fiber_phone import (  # noqa: E402,F401  (phones: the phone page's own fixture)
    Show, at, checked, hold, phones, strands_shown, tap_row, toast_says, wait_checked,
)


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project exactly as this module found it."""


class BarrelShow(Show):
    """_via_show on the live server."""

    def __init__(self, base):
        super().__init__(base, name='Barrel patch test')

        def beach(name):
            return self.send('POST', '/api/beaches', {'name': name})['beach']['id']
        self.vw, self.truss, self.foh = beach('Video World'), beach('HL Truss'), beach('FOH')
        self.pid, self.xds = self.sx40('S1', boxes=('USR A', 'USR B'))
        self.send('PUT', f'/api/processors/{self.pid}', {'beachId': self.vw})
        self.trunk = self.cable(strands=12, name='VW to Truss', connector='LC duplex', duplex=True)
        self.tail = self.cable(strands=4, name='Truss to XD', connector='LC duplex', duplex=True)
        self.foh_tail = self.cable(strands=4, name='Truss to FOH', connector='LC duplex', duplex=True)
        self.send('PUT', '/api/project/fiber-plan', {'barrels': [
            {'id': 'bar1', 'from': self.trunk, 'to': self.tail, 'beachId': self.truss, 'fromStrands': [1, 2]}]})
        self.link(self.pid, self.xds[0], cable=self.tail, strands=[1, 2])
        self.link(self.pid, self.xds[1], cable=self.trunk)
        self.comms = self.send('POST', '/api/fiber-signals', {
            'type': 'network', 'name': 'Comms',
            'from': {'place': self.vw, 'device': 'Switch 1', 'port': '24'}, 'to': {'place': self.foh},
            'legs': [{'cable': self.trunk, 'at': self.truss}, {'cable': self.foh_tail}]})['signals'][0]

    def signal(self, sid):
        return next(s for s in self.send('GET', '/api/fiber-signals')['signals'] if s['id'] == sid)


@pytest.fixture()
def bshow(e2e_server):
    return BarrelShow(e2e_server)


@pytest.fixture()
def computer(pw_browser, e2e_server, bshow):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 950})
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda err: errors.append(str(err)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    yield pg
    context.close()
    assert not errors, errors


SHOT_DIR = os.environ.get('LRD_P1A_SHOTS')


def _shot(ph, name):
    """A picture of the page, where a run asks for them (LRD_P1A_SHOTS)."""
    if SHOT_DIR:
        os.makedirs(SHOT_DIR, exist_ok=True)
        ph.screenshot(path=os.path.join(SHOT_DIR, name), full_page=True)


def _cell(rid):
    return f'.fp-row[data-link="{rid}"]'


def test_the_ends_are_named_by_their_places(bshow, phones):
    ph = phones()
    cards = ph.evaluate("""() => [...document.querySelectorAll('.fp-card')].map(c => [c.querySelector('h2').textContent,
        ...[...c.querySelectorAll('.fp-end')].map(b => [...b.children].slice(0, 2).map(x => x.textContent).join(': '))])""")
    assert cards == [
        ['VW to Truss', 'Video World end: 0 of 3 patched', 'HL Truss end: 0 of 2 patched'],
        ['Truss to XD', 'HL Truss end: 0 of 1 patched', 'Breakout end: 0 of 1 patched'],
        ['Truss to FOH', 'HL Truss end: Only barrels here', 'FOH end: 0 of 1 patched'],
    ], cards
    _shot(ph, 'phone-fibers.png')
    ph.tap(f'[data-cable="{bshow.trunk}"][data-end="breakout"]')
    ph.wait_for_selector(_cell(bshow.xds[1] + ':p1'))
    assert ph.inner_text('#fp-title') == 'VW to Truss · HL Truss end'
    via, comms = f'{bshow.xds[0]}:p1@{bshow.trunk}', f'{bshow.comms}@{bshow.trunk}'
    box = ph.inner_text(f'{_cell(bshow.xds[1] + ":p1")} .fp-name')
    assert box.endswith('USR B · X1')
    assert ph.inner_text(f'{_cell(via)} .fp-name').endswith('USR A · X1')
    assert ph.inner_text(f'{_cell(via)} .fp-to') == 'Barrel at HL Truss'
    assert ph.inner_text(f'{_cell(via)} .fp-note') == 'Video World end open'
    assert strands_shown(ph, _cell(via)) == ['2 Orange', '1 Blue']
    # a signal is not checked off at a barrel: no box, and a tap says why
    assert ph.inner_text(f'{_cell(comms)} .fp-name') == 'Comms · Network'
    assert ph.inner_text(f'{_cell(comms)} .fp-to') == 'Barrel at HL Truss'
    assert ph.evaluate("(s) => getComputedStyle(document.querySelector(s)).visibility", f'{_cell(comms)} .fp-check') \
        == 'hidden'
    assert ph.inner_text('#fp-sub') == '0 of 2 patched'
    _shot(ph, 'phone-truss-end.png')
    ph.tap(f'{_cell(comms)} .fp-name')
    toast_says(ph, 'Comms · Network is checked off where it plugs in, not at a barrel.')
    assert bshow.signal(bshow.comms).get('patched') is None


def test_a_leg_before_a_barrel_checked_off_shows_everywhere(bshow, phones, computer):
    via = f'{bshow.xds[0]}:p1@{bshow.trunk}'
    truss = phones(at(bshow.trunk, 'breakout'))
    other = phones(at(bshow.trunk, 'breakout'), size=(360, 640))
    rack = phones(at(bshow.trunk, 'processor'))
    assert rack.inner_text(f'{_cell(via)} .fp-name') == 'S1 · Trunk A'
    assert rack.inner_text(f'{_cell(via)} .fp-to').endswith('USR A · X1 through HL Truss')
    truss.tap(f'{_cell(via)} .fp-name')
    for ph in (truss, other):
        ph.wait_for_selector(f'{_cell(via)} .fp-check[aria-checked="true"]', timeout=8000)
    rack.wait_for_selector(f'{_cell(via)} .fp-note.on')
    assert rack.inner_text(f'{_cell(via)} .fp-note') == 'HL Truss end patched'
    # the leg on the far side of the barrel is a plug of its own
    assert bshow.links()[(bshow.xds[0], 'p1')]['patched'] == BOTH_OFF
    read = """(box) => { const l = window.app.fiberBoxById(box).fiberLinks.p1;
        const legs = window.app.fiberRunLegs(l);
        return [legs[0].patched || {processor: false, breakout: false}, l.patched]; }"""
    assert settled(computer, lambda: computer.evaluate(read, bshow.xds[0]), lambda v: v[0]['breakout']) \
        == [{'processor': False, 'breakout': True}, BOTH_OFF]
    # Undo on the phone takes it off again, everywhere
    truss.tap('#fp-undo')
    other.wait_for_selector(f'{_cell(via)} .fp-check[aria-checked="false"]', timeout=8000)
    assert settled(computer, lambda: computer.evaluate(read, bshow.xds[0]), lambda v: not v[0]['breakout'])[0] \
        == BOTH_OFF


def test_a_signals_end_checked_off_shows_everywhere(bshow, phones, computer):
    comms = f'{bshow.comms}@{bshow.trunk}'
    rack = phones(at(bshow.trunk, 'processor'))
    other = phones(at(bshow.trunk, 'processor'), size=(360, 640))
    assert rack.inner_text('#fp-title') == 'VW to Truss · Video World end'
    assert rack.inner_text(f'{_cell(comms)} .fp-name') == 'Comms · Network'
    assert rack.inner_text(f'{_cell(comms)} .fp-to') == 'Switch 1 · 24 · To FOH'
    # its other end on this cable is a barrel: nothing there to say is open
    assert rack.inner_text(f'{_cell(comms)} .fp-note') == ''
    rack.tap(f'{_cell(comms)} .fp-name')
    other.wait_for_selector(f'{_cell(comms)} .fp-check[aria-checked="true"]', timeout=8000)
    assert rack.inner_text('#fp-sub') == '1 of 3 patched'
    assert bshow.signal(bshow.comms)['patched'] == {'from': True, 'to': False}
    read = "(id) => (window.app.project.fiberSignals.find(s => s.id === id) || {}).patched || null"
    assert settled(computer, lambda: computer.evaluate(read, bshow.comms), bool) == {'from': True, 'to': False}
    # its finish, at FOH on the cable past the barrel
    foh = phones(at(bshow.foh_tail, 'breakout'))
    assert foh.inner_text('#fp-title') == 'Truss to FOH · FOH end'
    tail = f'{bshow.comms}@{bshow.foh_tail}'
    assert foh.inner_text(f'{_cell(tail)} .fp-to') == 'From Video World'
    foh.tap(f'{_cell(tail)} .fp-name')
    assert settled(computer, lambda: computer.evaluate(read, bshow.comms), lambda p: p and p['to']) \
        == {'from': True, 'to': True}
    _shot(foh, 'phone-foh-end.png')


def test_a_row_turned_round_reads_and_checks_its_own_end(bshow, phones):
    """Return runs from the truss back to Video World on the trunk: at the
    trunk's Video World end it is plugged in at its finish."""
    ret = bshow.send('POST', '/api/fiber-signals', {
        'type': 'sdi', 'name': 'Return', 'from': {'place': bshow.truss}, 'to': {'place': bshow.vw},
        'legs': [{'cable': bshow.trunk}]})['signals'][0]
    rid = f'{ret}@{bshow.trunk}'
    rack = phones(at(bshow.trunk, 'processor'))
    rack.wait_for_selector(_cell(rid))
    assert rack.inner_text(f'{_cell(rid)} .fp-name') == 'Return · SDI'
    assert rack.inner_text(f'{_cell(rid)} .fp-to') == 'From HL Truss'
    assert rack.inner_text(f'{_cell(rid)} .fp-note') == 'HL Truss end open'
    rack.tap(f'{_cell(rid)} .fp-name')
    rack.wait_for_selector(f'{_cell(rid)} .fp-check[aria-checked="true"]', timeout=8000)
    assert settled(rack, lambda: bshow.signal(ret).get('patched'), bool) == {'from': False, 'to': True}


def test_hold_marks_a_signals_strand_bad_and_undo_puts_it_back(bshow, phones):
    comms = f'{bshow.comms}@{bshow.trunk}'
    bshow.send('PUT', f'/api/fiber-signals/{bshow.comms}', {'patched': {'from': True}})
    rack = phones(at(bshow.trunk, 'processor'))
    other = phones(at(bshow.trunk, 'breakout'))
    rack.wait_for_selector(f'{_cell(comms)} .fp-check[aria-checked="true"]')
    hold(rack, f'{_cell(comms)} .fp-info')
    rack.wait_for_selector('#fp-shade', state='visible')
    assert rack.inner_text('#fp-sheet-title') == 'Comms · Network'
    rack.tap('[data-pick="5"]')
    assert strands_shown(rack, '#fp-new') == ['7 Red', '8 Black']
    assert rack.inner_text('#fp-why') == 'Both ends move to the next good pair and need patching again. 6 White becomes a spare.'
    rack.tap('#fp-go')
    rack.wait_for_selector('#fp-shade', state='hidden')
    toast_says(rack, '5 Slate is marked bad. Comms · Network moved to 7 Red and 8 Black. 6 White is a spare. Patch both ends again.')
    toast_says(other, 'Comms · Network moved to 8 Black and 7 Red.')
    assert bshow.signal(bshow.comms)['legs'][0]['strands'] == [7, 8]
    assert bshow.signal(bshow.comms).get('patched') is None
    rack.tap('#fp-undo')
    toast_says(rack, 'Undone: 5 Slate is good again and its plug is back on it.')
    assert settled(rack, lambda: bshow.signal(bshow.comms)['legs'][0]['strands'], lambda s: s == [5, 6]) == [5, 6]
    assert bshow.signal(bshow.comms)['patched'] == {'from': True, 'to': False}
    rack.wait_for_selector(f'{_cell(comms)} .fp-check[aria-checked="true"]')
    assert bshow.bad(bshow.trunk) == []


def test_a_tap_sets_what_the_phone_showed(bshow, phones):
    """The second phone has not heard of the first one's check when its own
    tap goes: it showed the row open, so its tap checks it too, and the row
    stays checked. Each tap says the state it set, never "flip it"."""
    box = bshow.xds[1]
    wall = phones(at(bshow.trunk, 'breakout'))
    late = phones(at(bshow.trunk, 'breakout'))
    # the late phone reads nothing more from the computer for now
    late.route('**/api/fiber-phone/cables', lambda route: None)
    tap_row(wall, box)
    wait_checked(wall, box)
    settled(wall, lambda: bshow.links()[(box, 'p1')]['patched']['breakout'], bool)
    assert not checked(late, box)
    sent = []
    late.on('request', lambda req: sent.append(req.post_data_json) if req.method == 'PUT' else None)
    tap_row(late, box)
    wait_checked(late, box)
    assert settled(late, lambda: sent, bool)[0]['patched'] is True
    assert settled(late, lambda: bshow.links()[(box, 'p1')]['patched']['breakout'], lambda v: v is True) is True
    late.unroute('**/api/fiber-phone/cables')

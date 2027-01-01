"""A locked screen keeps the hardware and the fiber that feed it.

A locked screen never changes, and any attempt says why. That holds for the
processor, the card and the box it is on, for the fiber, the strands, the
barrels and the outputs that reach that box, and for its ports' cables and
snakes, whichever page or gesture asks (locked_hardware.py). What this
module holds:

  - the server: LEFT is locked, on XD A of an SX40, by strands 1 and 2 of a
    TAC that RIGHT, on XD B, shares. Each edit that changes what LEFT is on
    is refused in the designer's words and writes nothing; once LEFT is
    unlocked the same edit goes through;
  - the same edits where they touch only RIGHT, a spare strand or a fiber
    nothing is on, and an address or a check on the phone, go through;
  - every request that writes hardware is watched, those of a route added
    later too.

The page is tests/test_locked_hardware_ui.py.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_locked_hardware.py
"""
import inspect
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

import app as app_module  # noqa: E402
import routes_processors  # noqa: E402
from test_copy_mode import _ok, pin, screen  # noqa: E402
from test_fiber_strands import _cable, _link, _sx40  # noqa: E402

SAID = 'LEFT is locked. Unlock it to change it.'


def lock(on=True, name='LEFT'):
    for layer in app_module.current_project['layers']:
        if layer['name'] == name:
            layer['locked'] = on


class Rig:
    """LEFT on XD A's port 1 and RIGHT on XD B's, both on TAC A; XD A's run
    comes over a barrel from HOME, its output on HOME. XD C is on nothing,
    TAC B has nothing on it."""

    def __init__(self, client, backup='MAIN BU'):
        self.client = client
        _ok(client.post('/api/project/new'))
        self.foh, self.truss = (_ok(client.post('/api/beaches', json={'name': n}))['beach']['id'] for n in ('FOH', 'Truss'))
        self.pid, self.xds = _sx40(client, backup=backup, name='MAIN')
        st = _ok(client.get('/api/processors'))
        card = st['resolved'][0]['slots'][0]['card']
        self.cid = card['id']
        self.ports = [next(p['number'] for p in box['ports']) for box in card['cvts']]
        left, right = (screen(client, n, 1, 1) for n in ('LEFT', 'RIGHT'))
        self.left, self.right = left, right
        both = [{'layerId': str(left), 'name': 'LEFT', 'ports': 1}, {'layerId': str(right), 'name': 'RIGHT', 'ports': 1}]
        for layer, port in ((left, self.ports[0]), (right, self.ports[1])):
            _ok(pin(client, both, layer, 0, self.cid, port))
        self.tac, self.spare, self.home = (_cable(client, strands=12, name=n) for n in ('TAC A', 'TAC B', 'HOME'))
        _ok(_link(client, self.pid, self.xds[0], 'p1', self.tac, [1, 2]))
        _ok(_link(client, self.pid, self.xds[1], 'p1', self.tac, [5, 6]))
        self.bar = {'id': 'bar1', 'from': self.home, 'to': self.tac, 'fromStrands': [1, 2], 'beachId': self.truss}
        _ok(self.plan(barrels=[self.bar]))
        _ok(client.post('/api/snakes', json={'name': 'LOOM', 'members': [self.member(0), self.member(1)]}), 201)
        self.signal = _ok(client.post('/api/fiber-signals', json={
            'type': 'sdi', 'name': 'Cam', 'from': {'place': self.truss}, 'to': {'place': f'screen:{left}'}}), 201)['signals'][0]
        self.snake = _ok(client.get('/api/processors'))['snakes'][0]['id']

    def member(self, n):
        return {'kind': 'cvt', 'id': self.xds[n], 'socket': self.ports[n]}

    def plan(self, **what):
        return self.client.put('/api/project/fiber-plan', json=what)

    def box(self, n, tail=''):
        return f'/api/processors/{self.pid}/cvts/{self.xds[n]}{tail}'

    def edits(self):
        """{name: (method, url, body)}: each changes what LEFT is on."""
        r = self
        proc, card = f'/api/processors/{r.pid}', f'/api/processors/{r.pid}/cards/{r.cid}'
        tac = f'/api/fiber-cables/{r.tac}'
        plan = '/api/project/fiber-plan'
        return {
            'processor name': ('PUT', proc, {'name': 'X'}),
            'processor location': ('PUT', proc, {'beachId': r.foh}),
            'processor redundancy': ('PUT', proc, {'redundancy': True}),
            'backup processor': ('PUT', proc, {'backupUnit': None}),
            'processor removed': ('DELETE', proc, None),
            'card labels': ('PUT', card, {'portLabelTemplate': 'P#'}),
            'port name': ('PUT', f'{card}/ports/{r.ports[0]}', {'name': 'X'}),
            'port cable': ('PUT', card, {'portCables': {str(r.ports[0]): {'ft': 50}}}),
            'box name': ('PUT', r.box(0), {'name': 'X'}),
            'box location': ('PUT', r.box(0), {'beachId': r.foh}),
            'box removed': ('DELETE', r.box(0), None),
            'box fan-out': ('PUT', r.box(0, '/fiber-links/p1'), {'extension': {'kind': 'fanout', 'ft': 10}}),
            'link moved': ('PUT', r.box(0, '/fiber-links/p1'), {'cable': r.spare}),
            'link strands': ('PUT', r.box(0, '/fiber-links/p1'), {'cable': r.tac, 'strands': [3, 4]}),
            'link cleared': ('PUT', r.box(0, '/fiber-links/p1'), {'cable': None}),
            'link to Cat': ('PUT', r.box(0, '/fiber-links/p1'), {'copper': 'Cat6A'}),
            'second link': ('PUT', r.box(0, '/fiber-links/b1'), {'cable': r.spare}),
            'new fiber on the box': ('POST', '/api/fiber-cables',
                                     {'kind': 'tac', 'strands': 4, 'link': {'boxId': r.xds[0], 'key': 'p1'}}),
            'fiber name': ('PUT', tac, {'name': 'X'}),
            'fiber length': ('PUT', tac, {'ft': 300}),
            'fiber size': ('PUT', tac, {'strands': 24}),
            'fiber ends': ('PUT', tac, {'connector': 'ST'}),
            'fiber labels': ('PUT', tac, {'labels': 'numbers'}),
            'strand name': ('PUT', tac, {'strandName': {'strand': 1, 'name': 'X'}}),
            'fiber type': ('PUT', tac, {'kind': 'mtp', 'strands': 12}),
            'fiber deleted': ('DELETE', tac, None),
            'fiber before the barrel deleted': ('DELETE', f'/api/fiber-cables/{r.home}', None),
            'strand marked bad': ('PUT', f'{tac}/strands/1', {'bad': True}),
            'strand before the barrel marked bad': ('PUT', f'/api/fiber-cables/{r.home}/strands/2', {'bad': True}),
            'strands swapped': ('POST', f'{tac}/swap', {'from': [1, 2], 'to': [5, 6]}),
            'strands swapped from the other side': ('POST', f'{tac}/swap', {'from': [5, 6], 'to': [1, 2]}),
            'barrel moved': ('PUT', plan, {'barrels': [{**r.bar, 'beachId': r.foh}]}),
            'barrel on other strands': ('PUT', plan, {'barrels': [{**r.bar, 'fromStrands': [3, 4]}]}),
            'barrel taken out': ('PUT', plan, {'barrels': []}),
            'output on its strands': ('PUT', plan, {'ends': [{'out': 'x', 'cable': r.home, 'strands': [1]}]}),
            'signal to it': ('PUT', f'/api/fiber-signals/{r.signal}', {'name': 'X'}),
            'barrel location deleted': ('DELETE', f'/api/beaches/{r.truss}', {'unpatch': True}),
            'snake name': ('PUT', f'/api/snakes/{r.snake}', {'name': 'X'}),
            'snake undone': ('DELETE', f'/api/snakes/{r.snake}', None),
        }

    def free(self):
        """The same, where only RIGHT, a spare strand or a fiber nothing is
        on is touched, or nothing a screen is on."""
        r = self
        proc, tac = f'/api/processors/{r.pid}', f'/api/fiber-cables/{r.tac}'
        bar = {**r.bar, 'id': 'bar2', 'fromStrands': [5, 6], 'toStart': 5}
        return {
            'address': ('PUT', proc, {'network': {'ip': '10.0.0.5'}}),
            'order': ('PUT', '/api/processors/order', {'ids': [r.pid]}),
            'another processor': ('POST', '/api/processors', {'deviceId': 'novastar-h9'}),
            'the other box': ('PUT', r.box(1), {'name': 'X'}),
            'its port': ('PUT', f'{proc}/cards/{r.cid}/ports/{r.ports[1]}', {'name': 'X'}),
            'its link': ('PUT', r.box(1, '/fiber-links/p1'), {'cable': r.spare}),
            'a box nothing is on': ('PUT', r.box(2, '/fiber-links/p1'), {'cable': r.tac}),
            'its strand': ('PUT', f'{tac}/strands/5', {'bad': True}),
            'its strand name': ('PUT', tac, {'strandName': {'strand': 5, 'name': 'X'}}),
            'a spare strand': ('PUT', f'{tac}/strands/12', {'bad': True}),
            'its strands': ('POST', f'{tac}/swap', {'from': [5, 6], 'to': [7, 8]}),
            'its barrel': ('PUT', '/api/project/fiber-plan', {'barrels': [r.bar, bar]}),
            'the spare fiber': ('PUT', f'/api/fiber-cables/{r.spare}', {'name': 'X', 'ft': 10}),
            'the spare fiber deleted': ('DELETE', f'/api/fiber-cables/{r.spare}', None),
            'a new fiber': ('POST', '/api/fiber-cables', {'kind': 'tac', 'strands': 4}),
            'a check on the phone': ('PUT', r.box(0, '/fiber-links/p1/patched'), {'end': 'breakout', 'patched': True}),
            'Auto patch': ('PUT', '/api/project/fiber-plan', {'autoPatch': {'on': True}}),
            'the arrangement': ('PUT', '/api/project/fiber-plan', {'layout': {'proc:x': {'x': 5, 'y': 5}}}),
            'the other location': ('DELETE', f'/api/beaches/{r.foh}', None),
        }


def show(client):
    return json.dumps(client.get('/api/project').get_json(), sort_keys=True)


def test_what_feeds_a_locked_screen_is_refused_and_nothing_is_written(client):
    rig = Rig(client)
    lock()
    was = show(client)
    for name, (method, url, body) in rig.edits().items():
        resp = client.open(url, method=method, json=body)
        assert (resp.status_code, resp.get_json()) == (409, {'error': SAID, 'locked': True}), (name, resp.get_data(as_text=True)[:300])
        assert show(client) == was, name


def test_unlocked_the_same_edits_go_through(client):
    for name in list(Rig(client).edits()):
        method, url, body = Rig(client).edits()[name]
        was = show(client)
        resp = client.open(url, method=method, json=body)
        assert resp.status_code in (200, 201), (name, resp.get_data(as_text=True)[:300])
        assert show(client) != was, name


def test_an_edit_that_reaches_no_locked_screen_goes_through(client):
    names = list(Rig(client).free())
    for name in names:
        rig = Rig(client)
        lock()
        method, url, body = rig.free()[name]
        resp = client.open(url, method=method, json=body)
        assert resp.status_code in (200, 201), (name, resp.get_data(as_text=True)[:300])


def test_a_backup_processor_with_no_name_is_a_change_too(client):
    rig = Rig(client, backup=None)
    lock()
    resp = client.put(f'/api/processors/{rig.pid}', json={'backupUnit': {}})
    assert (resp.status_code, resp.get_json()) == (409, {'error': SAID, 'locked': True})


def test_the_phones_undo_of_a_bad_strand_is_refused(client):
    rig = Rig(client)
    done = _ok(client.put(f'/api/fiber-cables/{rig.tac}/strands/1', json={'bad': True}))['strand']
    back = {'cable': rig.tac, 'strand': 1, 'bad': False,
            'link': {'box': rig.xds[0], 'key': 'p1', 'from': done['from'], 'to': done['to']}}
    lock()
    was = show(client)
    resp = client.post('/api/fiber-phone/put-back', json=back)
    assert (resp.status_code, resp.get_json()) == (409, {'error': SAID, 'locked': True}) and show(client) == was
    lock(False)
    _ok(client.post('/api/fiber-phone/put-back', json=back))


def test_the_words_name_every_locked_screen_it_would_change(client):
    rig = Rig(client)
    lock()
    lock(name='RIGHT')
    resp = client.put(f'/api/fiber-cables/{rig.tac}', json={'name': 'X'})
    assert resp.status_code == 409 and 'LEFT' in resp.get_json()['error'] and 'RIGHT' in resp.get_json()['error']
    # one strand of it, and only the screen on it is named
    resp = client.put(f'/api/fiber-cables/{rig.tac}/strands/1', json={'bad': True})
    assert resp.get_json()['error'] == SAID


def test_a_refusal_keeps_the_edit_it_waited_for(client, monkeypatch):
    """Two fiber edits at once: the second waits its turn, is refused, and
    puts the show back as the first one left it."""
    rig = Rig(client)
    lock()

    class Turn:
        def __enter__(self):
            next(c for c in app_module.current_project['fiberCables'] if c['id'] == rig.spare)['name'] = 'FIRST'

        def __exit__(self, *_):
            return False

    monkeypatch.setattr(routes_processors, '_fiber_turn', Turn())
    resp = client.put(f'/api/fiber-cables/{rig.tac}/strands/1', json={'bad': True})
    assert resp.status_code == 409
    names = [c['name'] for c in client.get('/api/project').get_json()['fiberCables']]
    assert 'FIRST' in names, names


def test_every_request_that_writes_hardware_is_watched():
    """Each of them answers through _state, the one place the locked screens
    are compared, so a route added later is watched too."""
    seen = 0
    for rule in app_module.app.url_map.iter_rules():
        view = inspect.unwrap(app_module.app.view_functions[rule.endpoint])
        if rule.methods & {'PUT', 'POST', 'DELETE'} and view.__module__ in ('routes_processors', 'routes_fiber_phone'):
            assert re.search(r'\b(_state|_model_swap|_model_swap_check)\(', inspect.getsource(view)), rule.endpoint
            seen += 1
    assert seen > 25, seen

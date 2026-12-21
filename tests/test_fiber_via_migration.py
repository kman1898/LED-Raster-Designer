"""A run saved this week with its legs before a barrel on the link (`via`,
never shipped) opens with them laid as the Fiber Plan's barrels, the one
barrel record (owner, 2026-12-20).

migrate_fiber_via runs on both load funnels before settle_fiber: each
`via` becomes barrel records (add_run_barrels), the run reads the same legs
through fiber_link_legs and a FiberLegIndex, each leg's checks become the
Fiber Plan's checks, and the key goes. Idempotent. A `via` that cannot be
laid (a strand another barrel already joins) goes with a logged problem,
and the link keeps its box leg.

Run: "<venv python>" scripts/run_tests.py --files tests/test_fiber_via_migration.py
"""

import copy
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

import processor_catalog as catalog  # noqa: E402
import routes_project  # noqa: E402


def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def _beach(client, name):
    return _ok(client.post('/api/beaches', json={'name': name}), 201)['beach']['id']


def _cable(client, strands=12, **kw):
    return _ok(client.post('/api/fiber-cables', json=dict(kind='tac', strands=strands, **kw)),
               201)['fiberCables'][-1]['id']


def _box_links(project, i=0):
    return project['processors'][0]['slots'][0]['card']['cvts'][i].setdefault('fiberLinks', {})


def _show(client):
    """An SX40 at Video World, XD A on a TAC 4 from HL Truss and XD B on a
    TAC 4 from FOH, each with a `via` on the trunk before it, as this
    week's builds saved them. Returns (project, ids)."""
    vw, truss, foh = _beach(client, 'Video World'), _beach(client, 'HL Truss'), _beach(client, 'FOH')
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40', 'name': 'S1'}), 201)
    pid = st['processors'][-1]['id']
    _ok(client.put(f'/api/processors/{pid}', json={'beachId': vw}))
    trunk = _cable(client, connector='LC duplex', name='Home run')
    tail_a = _cable(client, 4, connector='LC duplex', name='Truss to A')
    tail_b = _cable(client, 4, connector='LC duplex', name='FOH to B')
    project = client.get('/api/project').get_json()
    _box_links(project, 0)['p1'] = {
        'cable': tail_a, 'strands': [1, 2], 'patched': {'processor': False, 'breakout': True},
        'via': [{'cable': trunk, 'strands': [5, 6], 'at': truss,
                 'patched': {'processor': True, 'breakout': False}}]}
    _box_links(project, 1)['p1'] = {
        'cable': tail_b, 'strands': [3, 4],
        'via': [{'cable': trunk, 'strands': [7, 8], 'at': foh}]}
    return project, {'vw': vw, 'truss': truss, 'foh': foh, 'trunk': trunk,
                     'tail_a': tail_a, 'tail_b': tail_b}


def test_a_via_opens_as_the_fiber_plans_barrels(client):
    project, ids = _show(client)
    want = [[(leg['cable'], leg['strands'], leg.get('at')) for leg in
             list(_box_links(project, i)['p1']['via']) + [_box_links(project, i)['p1']]]
            for i in (0, 1)]
    _ok(client.put('/api/project', json=project))
    got = client.get('/api/project').get_json()
    assert got['fiberPlan']['barrels'] == [
        {'id': 'bar1', 'from': ids['trunk'], 'to': ids['tail_a'], 'beachId': ids['truss'],
         'fromStrands': [5, 6]},
        {'id': 'bar2', 'from': ids['trunk'], 'to': ids['tail_b'], 'beachId': ids['foh'],
         'fromStrands': [7, 8], 'toStart': 3}]
    # the leg's checks are the Fiber Plan's; the box leg keeps its own
    assert got['fiberPlan']['patched'] == {ids['trunk']: {'processor': [5, 6]}}
    index = catalog.FiberLegIndex(got)
    for i in (0, 1):
        link = _box_links(got, i)['p1']
        assert 'via' not in link
        legs = catalog.fiber_link_legs(link, index)
        assert [(leg['cable'], leg['strands'], leg.get('at')) for leg in legs] == want[i]
    assert _box_links(got, 0)['p1']['patched'] == {'processor': False, 'breakout': True}
    assert catalog.fiber_link_legs(_box_links(got, 0)['p1'], index)[0]['patched'] == {
        'processor': True, 'breakout': False}
    # the show holds to its rules as it now stands
    assert catalog.settle_fiber(copy.deepcopy(got)) is False


def test_a_second_open_changes_nothing(client):
    project, _ids = _show(client)
    first = _ok(client.put('/api/project', json=project))
    first.pop('_migration_notice', None)
    again = _ok(client.put('/api/project', json=copy.deepcopy(first)))
    again.pop('_migration_notice', None)
    assert json.dumps(again, sort_keys=True) == json.dumps(first, sort_keys=True)
    stored = copy.deepcopy(client.get('/api/project').get_json())
    assert catalog.migrate_fiber_via(stored) == []


def test_a_via_that_cannot_be_laid_goes_and_is_logged(client, monkeypatch):
    project, ids = _show(client)
    # another barrel already joins tail A's strand 1 from somewhere else
    other = _cable(client, name='Other run')
    project = client.get('/api/project').get_json() | {
        k: v for k, v in project.items() if k == 'processors'}
    project['fiberCables'] = client.get('/api/project').get_json()['fiberCables']
    project['fiberPlan'] = {'barrels': [
        {'id': 'bar1', 'from': other, 'to': ids['tail_a'], 'beachId': ids['truss'],
         'fromStrands': [1]}]}
    seen = []
    monkeypatch.setattr(routes_project, 'log_event',
                        lambda action, details=None, **kw: seen.append((action, details, kw)))
    _ok(client.put('/api/project', json=project))
    got = client.get('/api/project').get_json()
    link = _box_links(got, 0)['p1']
    assert 'via' not in link and link['cable'] == ids['tail_a'] and link['strands'] == [1, 2]
    lines = [(d, kw) for a, d, kw in seen if a == 'fiber_via_converted']
    assert len(lines) == 1
    details, kw = lines[0]
    assert len(details['problems']) == 1 and 'could not keep its barrels' in details['problems'][0]
    assert kw['level'] == 'warn'
    # the other run's barrel is as it was; XD B's run came in
    assert [b['id'] for b in got['fiberPlan']['barrels']] == ['bar1', 'bar2']
    assert got['fiberPlan']['barrels'][0] == project['fiberPlan']['barrels'][0]


def test_a_via_that_cannot_be_read_goes():
    project = {'processors': [{'id': 'p', 'slots': [{'card': {'id': 'c', 'cvts': [
        {'id': 'x', 'fiberLinks': {'p1': {'cable': 'fib1', 'strands': [1, 2], 'via': 'nonsense'}}}]}}]}],
        'fiberCables': [{'id': 'fib1', 'kind': 'tac', 'strands': 4}]}
    problems = catalog.migrate_fiber_via(project)
    assert len(problems) == 1
    link = project['processors'][0]['slots'][0]['card']['cvts'][0]['fiberLinks']['p1']
    assert link == {'cable': 'fib1', 'strands': [1, 2]}
    assert 'fiberPlan' not in project
    # a show with no via is never touched
    before = json.dumps(project, sort_keys=True)
    assert catalog.migrate_fiber_via(project) == []
    assert json.dumps(project, sort_keys=True) == before

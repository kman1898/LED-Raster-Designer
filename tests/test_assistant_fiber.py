"""The assistant's fiber tools (assistant-fiber.js, assistant-patch.js,
assistant-fiberplan.js, assistant-signals.js): fibers, links, barrels, Cat,
places on the Fiber Plan and the check, with that tab closed and open. Each
call is one undo step, undoes whole, and reads the same on the server."""
import pytest

import assistant_link
import assistant_rig as rig
import assistant_tools
import fiber_plan_rig as fpr
from conftest import open_app
from test_hidden_screen_binder import FEED_JS

TAC = {'kind': 'tac', 'strands': 4}
SX = {'beaches': ['Truss', 'FOH'], 'procs': [{'name': 'MAIN', 'device': fpr.SX40}],
      'cables': [{**TAC, 'name': 'TAC A'}, {**TAC, 'name': 'TAC B'}, {'kind': 'tac', 'strands': 12, 'name': 'HOME'},
                 {'kind': 'mtp', 'strands': 12, 'name': 'MTP A'}]}
H = {'procs': [{'name': 'MAIN', 'device': fpr.H5, 'cards': [{'device': fpr.H4F, 'boxes': [{'device': fpr.CVT}, {'device': fpr.CVT}]}]}],
     'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}]}


@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    yield rig.Assistant(e2e_server)
    assistant_link.set_on(False)


@pytest.fixture(scope='module')
def page(pw_browser, e2e_server, a):
    context, p = fpr.new_page(pw_browser, open_app, e2e_server)
    yield p
    assert p.errors == []
    context.close()


@pytest.fixture(params=['tab closed', 'tab open'])
def sx(request, page):
    """An SX40 with its four XDs, two TAC 4s, a TAC 12 and an MTP 12."""
    rig.reset()
    if request.param == 'tab closed':
        page.click('[data-mode="pixel-map"]')
    return fpr.build(page, SX, tab=request.param == 'tab open')


@pytest.fixture()
def h(page):
    rig.reset()
    page.click('[data-mode="pixel-map"]')
    return fpr.build(page, H, tab=False)


def links(a, **kw):
    return a.call('list_fiber_links', **kw)['links']


def link(a, name):
    return next(l for l in links(a) if l['name'] == name)


def on(a, name):
    """[the output's fiber and strands, its link's]: the two ends."""
    l = link(a, name)
    o = next(o for o in a.call('list_fiber_outputs', limit=200)['outputs'] if o['feeds'] == name)
    return [[o['fiber'], o.get('strands')], [l.get('fiber'), l.get('strands')]]


def server(page):
    """The server's Fiber Plan, fibers and processors."""
    return fpr.show(page)


def allow(page, future):
    page.wait_for_selector('.app-ask-modal')
    page.get_by_role('button', name='Allow', exact=True).click()
    return future.result(30)


# ── fibers ───────────────────────────────────────────────────────────────

def test_fibers_are_added_changed_copied_and_read(page, a, sx):
    got = a.call('add_fibers', add=[{'type': 'tac', 'strands': 12, 'length': '300', 'ends': 'ST'}, {'type': 'mtp', 'strands': 24, 'polarity': 'B'},
                                    {'type': 'cat-snake', 'strands': 4, 'cat': 'Cat6'}, {'type': 'opticalcon-quad', 'name': 'Quad 9'}])
    assert got['changed'] == 4 and got['step'] == 'Assistant: Add 4 fibers' and len(rig.steps(page)) == 1
    made = a.call('list_fibers', fibers=[i['id'] for i in got['items']])['fibers']
    assert [(f['name'], f['type'], f['strands'], f['free']) for f in made] == [
        ('TAC C', 'tac', 12, 12), ('MTP B', 'mtp', 24, 24), ('Cat6 snake A', 'cat-snake', 4, 4), ('Quad 9', 'opticalcon-quad', 4, 4)]
    assert made[0]['length'] == 300 and made[0]['ends'] == 'ST' and made[1]['polarity'] == 'B' and made[2]['cat'] == 'Cat6'
    got = a.call('update_fibers', updates=[
        {'fiber': 'TAC C', 'name': 'Stage', 'strands': 24, 'length': '50 m', 'labels': 'numbers', 'strand_names': [{'strand': 3, 'name': 'Spare'}]},
        {'fiber': 'MTP B', 'box_breakout': 'ST', 'processor_breakout': 'opticalCON QUAD'}, {'fiber': 'TAC B', 'type': 'mtp', 'strands': 12}])
    assert got['changed'] == 3 and len(rig.steps(page)) == 2
    now = {f['name']: f for f in a.call('list_fibers', limit=100)['fibers']}
    assert now['Stage']['strands'] == 24 and now['Stage']['labels'] == 'numbers' and now['Stage']['length'] == pytest.approx(164, abs=0.1)
    assert (now['MTP B']['box_breakout'], now['MTP B']['processor_breakout']) == ('ST', 'opticalCON QUAD')
    assert now[next(n for n, f in now.items() if f['id'] == sx['cables'][1])]['type'] == 'mtp'
    assert next(c for c in server(page)[1] if c['name'] == 'Stage')['strandNames'] == {'3': 'Spare'}
    got = a.call('duplicate_fibers', fibers=['Stage', 'HOME'], copies=2)
    assert got['changed'] == 4 and len({i['name'] for i in got['items']}) == 4 and len(rig.steps(page)) == 3
    a.call('undo')
    a.call('undo')
    a.call('undo')
    assert [c['name'] for c in server(page)[1]] == ['TAC A', 'TAC B', 'HOME', 'MTP A']


def test_what_a_fiber_will_not_take(page, a, sx):
    assert 'add[0].strands: say how many strands the TAC has' in a.refused('add_fibers', add=[{'type': 'tac'}])
    assert 'add[0].polarity: a TAC has none to set' in a.refused('add_fibers', add=[{'type': 'tac', 'strands': 4, 'polarity': 'A'}])
    assert 'There is no fiber called "TAC Z"' in a.refused('update_fibers', updates=[{'fiber': 'TAC Z', 'name': 'x'}])
    a.call('patch_fiber', patch=[{'link': links(a)[0]['id'], 'fiber': 'TAC A', 'strand': 3}])
    said = a.refused('update_fibers', updates=[{'fiber': 'HOME', 'length': '10'}, {'fiber': 'TAC A', 'strands': 2}])
    assert 'is in use, so the count cannot go below it' in said
    assert a.call('list_fibers', fibers=['HOME'])['fibers'][0]['length'] is None and len(rig.steps(page)) == 1
    assert a.call('add_fibers', add=[{'type': 'tac', 'strands': 4}], dry_run=True)['changed'] == 1
    assert len(server(page)[1]) == 4


def test_deleting_a_fiber_asks_first(page, a, sx):
    name = links(a)[0]['name']
    a.call('patch_fiber', patch=[{'link': name, 'fiber': 'TAC A'}])
    later = a.start('delete_fibers', fibers=['TAC A', 'TAC B'])
    page.wait_for_selector('.app-ask-modal')
    assert 'Delete TAC A, TAC B? 1 link on them will be unpatched.' in page.inner_text('.app-ask-modal')
    assert allow(page, later)['structuredContent']['changed'] == 2
    assert [c['name'] for c in server(page)[1]] == ['HOME', 'MTP A'] and on(a, name) == [[None, None], [None, None]]
    a.call('undo')
    assert on(a, name) == [['TAC A', [1, 2]]] * 2


# ── links ────────────────────────────────────────────────────────────────

def test_both_ends_of_a_link_go_on_a_pair_together(page, a, sx):
    names = [l['name'] for l in links(a)]
    assert len(names) == 4 and all(l['no_cable'] and l['signal'] == 'duplex' for l in links(a))
    got = a.call('patch_fiber', patch=[{'link': names[0], 'fiber': 'TAC A'}, {'link': names[1], 'fiber': 'TAC A', 'strand': 4}])
    assert got['step'] == 'Assistant: Patch 2 links' and len(rig.steps(page)) == 1
    assert got['items'] == [{'link': names[0], 'from_to': [None, 'TAC A 1-2']}, {'link': names[1], 'from_to': [None, 'TAC A 3-4']}]
    assert on(a, names[0]) == [['TAC A', [1, 2]]] * 2 and on(a, names[1]) == [['TAC A', [3, 4]]] * 2
    # it is there already: nothing to do
    assert a.call('patch_fiber', patch=[{'link': names[0], 'fiber': 'TAC A'}])['changed'] == 0
    read = lambda: (server(page)[0], a.call('list_fibers'), links(a))
    was = read()
    assert 'TAC A is full' in a.refused('patch_fiber', patch=[{'link': names[2], 'fiber': 'HOME'}, {'link': names[3], 'fiber': 'TAC A'}])
    assert read() == was and len(rig.steps(page)) == 1
    # from the output's side, and onto another fiber
    out = next(o for o in a.call('list_fiber_outputs')['outputs'] if o['feeds'] == names[0])
    a.call('patch_fiber', patch=[{'output': out['name'], 'fiber': 'HOME', 'strand': 5}])
    assert on(a, names[0]) == [['HOME', [5, 6]]] * 2
    a.call('undo')
    a.call('undo')
    assert all(on(a, n) == [[None, None], [None, None]] for n in names)


def test_unpatching_a_run_an_end_a_strand_and_a_fiber(page, a, sx):
    names = [l['name'] for l in links(a)]
    def patch():
        a.call('patch_fiber', patch=[{'link': names[0], 'fiber': 'TAC A'}, {'link': names[1], 'fiber': 'TAC A'}, {'link': names[2], 'fiber': 'HOME'}])
    patch()
    a.call('unpatch_fiber', links=[names[0]])
    assert on(a, names[0]) == [[None, None]] * 2 and on(a, names[1]) == [['TAC A', [3, 4]]] * 2
    a.call('unpatch_fiber', links=[names[1]], end='box')
    assert on(a, names[1]) == [['TAC A', [3, 4]], [None, None]]
    a.call('unpatch_fiber', links=[names[2]], end='processor')
    assert on(a, names[2]) == [[None, None], ['HOME', [1, 2]]]
    a.call('patch_fiber', patch=[{'link': names[1], 'fiber': 'TAC A'}])
    a.call('unpatch_fiber', strands=[{'fiber': 'TAC A', 'strands': [3]}])
    assert on(a, names[1]) == [[None, None]] * 2
    patch()
    a.call('unpatch_fiber', fibers=['TAC A', 'HOME'])
    assert all(on(a, n) == [[None, None]] * 2 for n in names)
    assert a.call('unpatch_fiber', fibers=['TAC A'])['changed'] == 0
    assert 'Say what to unpatch' in a.refused('unpatch_fiber')


def test_auto_patch_is_one_step(page, a, sx):
    names = [l['name'] for l in links(a)]
    a.call('patch_fiber', patch=[{'link': names[0], 'fiber': 'HOME'}])
    dry = a.call('auto_patch', dry_run=True)
    assert dry['changed'] == 3 and a.call('list_fiber_links', without_fiber=True)['total'] == 3
    got = a.call('auto_patch')
    assert got['changed'] == 3 and got['step'] == 'Assistant: Auto patch' and len(rig.steps(page)) == 2
    assert all(i['on'] for i in got['items'])
    assert a.call('list_fiber_links', without_fiber=True)['total'] == 0 and a.call('check_fiber')['total'] == 0
    a.call('undo')
    assert a.call('list_fiber_links', without_fiber=True)['total'] == 3
    # the setting is no step, and never patches by itself here
    try:
        assert a.call('set_auto_patch', on=True, signal='duplex') == {'on': True, 'signal': 'duplex'}
        assert a.call('list_fiber_links', without_fiber=True)['total'] == 3
    finally:
        assert a.call('set_auto_patch', on=False, signal='as_set') == {'on': False, 'signal': 'as_set'}


def test_duplex_and_bidi(page, a, h):
    first, second = [l['name'] for l in links(a) if not l.get('backup')][:2]
    a.call('patch_fiber', patch=[{'link': first, 'fiber': 'TAC A'}, {'link': second, 'fiber': 'TAC A'}])
    assert link(a, first)['strands'] == [1, 2]
    got = a.call('set_duplex_or_bidi', links=[first], signal='bidi')
    assert got['changed'] == 1 and link(a, first)['signal'] == 'bidi' and len(link(a, first)['strands']) == 1
    assert link(a, second)['signal'] == 'duplex'
    a.call('set_duplex_or_bidi', boxes=[link(a, second)['box']], signal='bidi')
    assert link(a, second)['signal'] == 'bidi'
    a.call('patch_fiber', patch=[{'link': second, 'fiber': 'TAC A', 'strand': 9}], signal='duplex')
    assert link(a, second)['signal'] == 'duplex' and link(a, second)['strands'] == [9, 10]


def test_gear_with_no_bidi_says_so(page, a, sx):
    assert 'has no BiDi' in a.refused('set_duplex_or_bidi', links=[links(a)[0]['id']], signal='bidi')


# ── barrels ──────────────────────────────────────────────────────────────

def test_a_barrel_at_a_location_carries_both_ends(page, a, sx):
    name = links(a)[0]['name']
    a.call('patch_fiber', patch=[{'link': name, 'fiber': 'TAC A'}])
    got = a.call('add_barrels', add=[{'from': 'HOME', 'to': 'TAC A', 'location': 'Truss'}])
    assert got['changed'] == 1 and len(rig.steps(page)) == 2
    bar, = a.call('list_barrels')['barrels']
    assert bar == {'id': 'bar1', 'location': 'Truss', 'from': 'HOME', 'from_strands': [1, 2, 3, 4], 'to': 'TAC A', 'to_strands': [1, 2, 3, 4]}
    assert on(a, name) == [['HOME', [1, 2]], ['TAC A', [1, 2]]]
    a.call('update_barrels', updates=[{'barrel': 'bar1', 'location': 'FOH'}])
    assert a.call('list_barrels')['barrels'][0]['location'] == 'FOH'
    assert 'is at a barrel already' in a.refused('add_barrels', add=[{'from': 'HOME', 'location': 'FOH', 'strands': [2]}])
    a.call('remove_barrels', barrels=['bar1'])
    assert a.call('list_barrels')['total'] == 0
    a.call('undo')
    assert a.call('list_barrels')['total'] == 1


def test_a_run_goes_on_from_a_location_hop_by_hop(page, a, sx):
    name = links(a)[0]['name']
    a.call('patch_fiber', patch=[{'link': name, 'fiber': 'HOME', 'strand': 3}])
    a.call('unpatch_fiber', links=[name], end='box')
    a.call('add_barrels', add=[{'from': 'HOME', 'location': 'Truss'}])
    assert a.call('list_barrels')['barrels'][0]['from_strands'] == [3, 4]
    assert {p['kind'] for p in a.call('check_fiber')['problems']} >= {'open_barrel', 'unpatched'}
    a.call('update_barrels', updates=[{'barrel': 'bar1', 'to': 'TAC B', 'to_strand': 3}])
    bar, = a.call('list_barrels')['barrels']
    assert (bar['from_strands'], bar['to'], bar['to_strands']) == ([3, 4], 'TAC B', [3, 4])
    assert on(a, name) == [['HOME', [3, 4]], ['TAC B', [3, 4]]]
    # and where the next fiber is there from the start
    other = links(a)[1]['name']
    a.call('patch_fiber', patch=[{'link': other, 'fiber': 'MTP A', 'strand': 9}])
    a.call('unpatch_fiber', links=[other], end='box')
    a.call('add_barrels', add=[{'from': 'MTP A', 'to': 'TAC A', 'location': 'FOH', 'strands': on(a, other)[0][1]}])
    assert on(a, other)[0][0] == 'MTP A' and on(a, other)[1] == ['TAC A', [1, 2]]


# ── strands ──────────────────────────────────────────────────────────────

def test_bad_strands_and_swaps(page, a, sx):
    names = [l['name'] for l in links(a)]
    a.call('patch_fiber', patch=[{'link': names[0], 'fiber': 'HOME'}, {'link': names[1], 'fiber': 'HOME'}])
    a.call('mark_strands', fiber='HOME', strands=[1], bad=True)
    f = a.call('list_fibers', fibers=['HOME'], with_strands=True)['fibers'][0]
    assert f['bad'] == [1] and 1 not in link(a, names[0])['strands']
    assert on(a, names[0])[0] == on(a, names[0])[1]
    assert {c for s in f['on_strands'] for c in s['carries']} == {names[0], names[1]}
    was = link(a, names[1])['strands']
    a.call('swap_strands', **{'fiber': 'HOME', 'from': was, 'to': [11, 12]})
    assert link(a, names[1])['strands'] == [11, 12] and on(a, names[1])[0] == on(a, names[1])[1]
    assert a.call('mark_strands', fiber='HOME', strands=[1, 2], bad=False)['changed'] == 1
    assert 'TAC A has no strand 9. It has 1-4.' in a.refused('mark_strands', fiber='TAC A', strands=[9], bad=True)


def test_the_check_finds_what_cannot_work(page, a, sx):
    names = {l['id']: l['name'] for l in links(a)}
    ids = list(names)
    kinds = lambda: sorted(p['kind'] for p in a.call('check_fiber', limit=200)['problems'])
    assert kinds() == ['unpatched'] * 4
    a.call('auto_patch')
    assert kinds() == []
    # an older show: an output on other strands than its box, on another's
    page.evaluate("""async () => { const p = window.app.project.fiberPlan || {}, a = window.app;
        const first = a._fpModel().procs[0].outputs[0], l = a._fpModel().byBox.get(first.boxId).inputs.find(i => i.key === first.linkKey);
        const ends = (p.ends || []).filter(e => e.out !== first.id).concat([{ out: first.id, cable: l.cable.id, strands: [3, 4] }]);
        const d = await fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ends})}).then(r => r.json());
        if (d.error) throw new Error(d.error); a.project.fiberPlan = d.fiberPlan; }""")
    found = a.call('check_fiber')['problems']
    assert sorted(p['kind'] for p in found) == ['doubled_strand', 'ends_apart']
    apart = next(p for p in found if p['kind'] == 'ends_apart')
    assert names[apart['link']] == names[ids[0]] and 'goes in on strands' in apart['message']
    assert 'are both on strands 3-4' in next(p for p in found if p['kind'] == 'doubled_strand')['message']


# ── lengths, fan-outs, Cat ───────────────────────────────────────────────

def test_fan_outs_and_their_lengths(page, a, sx):
    names = [l['name'] for l in links(a)]
    a.call('patch_fiber', patch=[{'link': names[0], 'fiber': 'TAC A'}, {'link': names[1], 'fiber': 'MTP A'}])
    a.call('set_fan_outs', links=[names[0]], kind='fanout', length='10', box_end='LC duplex')
    assert link(a, names[0])['fan_out'] == 10
    assert a.call('set_cable_lengths', kinds=['fan_out'], length='6')['changed'] == 1
    assert link(a, names[0])['fan_out'] == 6
    assert 'is on an MTP' in a.refused('set_fan_outs', links=[names[1]], length='3')
    assert 'is on no fiber yet' in a.refused('set_fan_outs', links=[names[2]], length='3')
    assert a.call('set_cable_lengths', kinds=['processor_patch', 'box_patch'], length='3')['changed'] == 2
    assert (link(a, names[1])['processor_patch'], link(a, names[1])['box_patch']) == (3, 3)
    a.call('set_fan_outs', links=[names[0]], kind=None)
    assert 'fan_out' not in link(a, names[0])


def test_cat_cables(page, a, sx):
    names = [l['name'] for l in links(a)]
    a.call('set_cat_cables', updates=[{'link': names[0], 'cat': 'Cat6A', 'length': '40'}, {'link': names[1], 'cat': 'Cat5e', 'length': '300'}])
    assert (link(a, names[0])['cat'], link(a, names[0])['length']) == ('Cat6A 1', 40)
    assert [p['kind'] for p in a.call('check_fiber')['problems'] if p['kind'] != 'unpatched'] == ['too_long']
    a.call('set_cat_cables', updates=[{'link': names[0], 'name': 'Left'}])
    assert (link(a, names[0])['cat'], link(a, names[0])['length']) == ('Left', 40)
    assert 'is on a Cat cable of its own' in a.refused('unpatch_fiber', links=[names[0]])
    later = a.start('set_cat_cables', updates=[{'link': names[0], 'cat': None}])
    assert allow(page, later)['structuredContent']['changed'] == 1
    assert link(a, names[0])['no_cable'] is True
    a.call('add_fibers', add=[{'type': 'cat-snake', 'strands': 4, 'name': 'Snake'}])
    a.call('patch_fiber', patch=[{'link': names[0], 'fiber': 'Snake'}])
    assert link(a, names[0])['strands'] == [1]


# ── the drawing ──────────────────────────────────────────────────────────

def test_things_move_on_the_plan(page, a, sx):
    units = {u['name']: u for u in a.call('get_fiber_plan', limit=200)['units']}
    assert units['MAIN']['kind'] == 'processor' and {u['kind'] for u in units.values()} >= {'processor', 'box', 'fiber'}
    u = units['TAC A']
    got = a.call('move_on_fiber_plan', moves=[{'unit': 'TAC A', 'x': u['x'] + 200, 'y': u['y'] + 90}, {'unit': 'MAIN', 'location': 'FOH'}])
    assert got['changed'] == 2 and len(rig.steps(page)) == 1
    now = {x['name']: x for x in a.call('get_fiber_plan', limit=200)['units']}
    assert now['MAIN']['location'] == 'FOH'
    box = next(n for n, x in now.items() if x['kind'] == 'box')
    assert abs(now['TAC A']['x'] - u['x'] - 200) <= 1 and abs(now['TAC A']['y'] - u['y'] - 90) <= 1
    a.call('align_on_fiber_plan', units=['TAC A', 'TAC B', 'HOME'], how='left')
    now = {x['name']: x for x in a.call('get_fiber_plan', limit=200)['units']}
    assert len({now[n]['x'] for n in ('TAC A', 'TAC B', 'HOME')}) == 1
    assert 'only a processor, a box or a barrel is at a location' in a.refused('move_on_fiber_plan', moves=[{'unit': 'TAC A', 'location': 'FOH'}])
    assert a.call('move_on_fiber_plan', moves=[{'unit': box, 'location': 'Truss'}])['changed'] == 1
    for _ in range(3):
        a.call('undo')
    back = {x['name']: x for x in a.call('get_fiber_plan', limit=200)['units']}
    assert back['MAIN']['location'] is None and (back['TAC A']['x'], back['TAC A']['y']) == (u['x'], u['y'])


# ── signals ──────────────────────────────────────────────────────────────

def add_signal(page, **body):
    """A signal as an older show holds one: nothing in the app makes one."""
    page.evaluate("(b) => window.app._processorRequest('/api/fiber-signals', 'POST', b, 'Add Signal')", body)


def test_signals_are_read_and_their_patch_cables_changed(page, a, sx):
    foh, truss = page.evaluate("() => ['FOH', 'Truss'].map(n => window.app.getBeaches().find(b => b.name === n).id)")
    add_signal(page, type='sdi', name='Cam 1', legs=[{'cable': sx['cables'][1], 'strands': [2]}],
               **{'from': {'place': foh, 'device': 'Desk'}, 'to': {'place': truss}})
    add_signal(page, type='network', legs=[{'cable': sx['cables'][3]}], **{'from': {'place': foh}, 'to': {'place': truss}})
    cam, net = a.call('list_signals')['signals']
    assert cam == {'id': cam['id'], 'name': 'Cam 1', 'type': 'sdi', 'strands': 1, 'from': {'at': 'FOH', 'device': 'Desk'}, 'to': {'at': 'Truss'},
                   'run': [{'fiber': 'TAC B', 'strands': [2]}]}
    assert net['name'] == 'Network' and net['run'][0]['fiber'] == 'MTP A'
    before = len(rig.steps(page))
    assert a.call('update_signals', updates=[{'signal': 'Network', 'start_patch': '4', 'end_patch': '25 ft'}])['changed'] == 1
    now = a.call('list_signals')['signals'][1]
    assert (now['from']['patch'], now['to']['patch']) == (4, 25) and len(rig.steps(page)) == before + 1
    a.call('update_signals', updates=[{'signal': 'Network', 'end_patch': ''}])
    assert 'patch' not in a.call('list_signals')['signals'][1]['to']
    assert 'does not meet an MTP there' in a.refused('update_signals', updates=[{'signal': 'Cam 1', 'end_patch': '3'}])
    # the app has no button that makes, renames or deletes one
    assert not {'add_signals', 'delete_signals'} & set(assistant_tools.all_tools())
    assert 'name' in a.refused('update_signals', updates=[{'signal': 'Cam 1', 'name': 'Cam 2'}])


# ── locked screens ───────────────────────────────────────────────────────

# Each tool on the fiber of a locked screen: link XD A X1 is on TAC A, past a
# barrel from HOME, and "Feed" is an SDI to that screen. Read by
# test_assistant_bridge.py, which has every changing tool refused.
ON_A_LOCKED_SCREEN = {
    'update_fibers': {'updates': [{'fiber': 'TAC A', 'name': 'X'}]},
    'delete_fibers': {'fibers': ['HOME']},
    'mark_strands': {'fiber': 'TAC A', 'strands': [1], 'bad': True},
    'swap_strands': {'fiber': 'HOME', 'from': [1], 'to': [2]},
    'patch_fiber': {'patch': [{'link': 'XD A X1', 'fiber': 'TAC B'}]},
    'unpatch_fiber': {'links': ['XD A X1']},
    'set_fan_outs': {'links': ['XD A X1'], 'length': '3'},
    'set_cat_cables': {'updates': [{'link': 'XD A X1', 'cat': 'Cat6'}]},
    'add_barrels': {'add': [{'from': 'TAC A', 'location': 'Truss', 'strands': [1]}]},
    'update_barrels': {'updates': [{'barrel': 'bar1', 'location': 'FOH'}]},
    'remove_barrels': {'barrels': ['bar1']},
    'move_on_fiber_plan': {'moves': [{'unit': 'XD A', 'location': 'FOH'}]},
    'align_on_fiber_plan': {'units': ['XD A', 'MAIN'], 'how': 'top'},
    'update_signals': {'updates': [{'signal': 'Feed', 'end_patch': '3'}]},
}
# These only make fibers nothing is on.
ON_NO_SCREEN = {'add_fibers', 'duplicate_fibers'}
# The two tests below.
TESTED_HERE = {'auto_patch', 'set_duplex_or_bidi'}


def feed(page):
    """A screen "FEED MAIN" on the processor's first box."""
    page.evaluate(FEED_JS)
    assert page.evaluate("() => window.app.project.layers.map(l => l.name)") == ['FEED MAIN']


def test_the_fiber_of_a_locked_screen_stays_as_it_is(page, a, sx):
    feed(page)
    a.call('patch_fiber', patch=[{'link': 'XD A X1', 'fiber': 'TAC A'}])
    a.call('add_barrels', add=[{'from': 'HOME', 'to': 'TAC A', 'location': 'Truss'}])
    screen = page.evaluate("() => `screen:${window.app.project.layers[0].id}`")
    add_signal(page, type='sdi', name='Feed', legs=[{'cable': sx['cables'][3]}],
               **{'from': {'place': page.evaluate("() => window.app.getBeaches()[0].id")}, 'to': {'place': screen}})
    a.call('set_screens_locked', screens=['FEED MAIN'], locked=True)
    was, before = server(page), rig.steps(page)
    for tool, args in ON_A_LOCKED_SCREEN.items():
        for said in (a.refused(tool, **args), a.refused('run_batch', calls=[{'tool': tool, 'arguments': args}])):
            assert 'FEED MAIN is locked.' in said and 'Nothing was changed' in said and 'only if they ask' in said, (tool, said)
    assert server(page) == was and rig.steps(page) == before
    # the other boxes' fiber is free to change
    assert a.call('patch_fiber', patch=[{'link': 'XD B X1', 'fiber': 'TAC B'}])['changed'] == 1


def test_auto_patch_leaves_a_locked_screen_out(page, a, sx):
    feed(page)
    a.call('set_screens_locked', screens=['FEED MAIN'], locked=True)
    assert 'FEED MAIN is locked.' in a.refused('auto_patch', boxes=['XD A'])
    got = a.call('auto_patch')
    assert got['changed'] == 3 and got['refused'] == [{'link': 'XD A X1', 'why': 'FEED MAIN locked'}]
    assert link(a, 'XD A X1')['no_cable'] is True


def test_duplex_stays_on_the_box_of_a_locked_screen(page, a, h):
    feed(page)
    a.call('set_screens_locked', screens=['FEED MAIN'], locked=True)
    box = page.evaluate("() => { const a = window.app; return a._fpModel().boxes.find(b => a._fpBoxLayers(b.box, true).length).title; }")
    assert 'FEED MAIN is locked.' in a.refused('set_duplex_or_bidi', boxes=[box], signal='bidi')
    assert {l['signal'] for l in links(a) if l['box'] == box} == {'duplex'}

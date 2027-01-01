"""The assistant's tools for the services and the distros
(assistant_areas/distros.py, assistant-distros.js), each called for real."""
import json

import pytest

import assistant_power_rig as power
import assistant_rig as rig
from assistant_power_rig import _guard, a, page  # noqa: F401 (the fixtures)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


def record(page, did):
    return page.evaluate("(id) => window.app.getDistros().find(d => d.id === id) || null", did)


def server_distros(page):
    return json.loads(power.whole(page)['server'])['distros']


def test_reading_the_distros(page, a):
    ids = power.build(page, plugged=True)
    got = a.call('list_distros')
    assert got['total'] == 3 and got['services'] == []
    one, two, three = got['distros']
    loads = page.evaluate("""() => window.app.getDistroLoads().map(l => [l.id, Math.round(l.watts), +l.amps.toFixed(1),
        Math.round(l.pct), l.limitA])""")
    assert [one['watts'], one['amps'], one['percent'], one['limit_a']] == loads[0][1:]
    assert one['watts'] == 48 * 300 and one['limit_a'] == 160 and [x['leg'] for x in one['legs']] == ['X', 'Y', 'Z']
    assert one['screens'] == ['SL'] and two['watts'] == 0 and three['screens'] == ['Roof']
    assert got['on_no_distro']['screens'] == ['SR'] and got['on_no_distro']['watts'] == 48 * 300

    d = a.call('get_distro', distro='pd 1')
    assert d['id'] == 'd1' and d['settings']['rating_a'] == 200 and not d['settings']['breakers_100_rated']
    assert [(r['row'], r['connector'], r['count'], r['wired']) for r in d['rows']] \
        == [('r1', 'soca', 4, 'line_to_line'), ('r2', 'edison', 6, 'line_to_neutral')]
    assert [o['output'] for o in d['outputs']] == list(range(1, 11))
    first = d['outputs'][0]
    assert first['circuits'] and first['circuits'][0]['screen_id'] == ids[0] and first['circuits'][0]['socket'] == 1
    assert len(first['circuits'][0]['legs']) == 2 and len(first['circuits']) + len(first['free']) == 6
    assert d['outputs'][5]['free'] == [1] and d['outputs'][5]['connector'] == 'edison'
    assert 'There is no distro called "PD 9". There are: PD 1, PD 2, PD 3.' in a.refused('get_distro', distro='PD 9')

    choices = a.call('list_distro_choices')
    assert [s['id'] for s in choices['systems']] == ['120/208', '120/240', '120', '230/400', '230']
    assert len([p for p in choices['presets'] if not p['saved']]) == 11
    soca = next(c for c in choices['connectors'] if c['id'] == 'soca')
    assert soca['circuits'] == 6 and soca['wired']['120/208'] == ['line_to_neutral', 'line_to_line']
    assert 'paired-ll' in [o['id'] for o in choices['leg_orders']]
    assert rig.steps(page) == []


def test_adding_a_distro_set_up_in_one_step(page, a):
    power.build(page)
    page.evaluate("() => window.app.createBeach('SL')")
    page.evaluate("() => { window.app.resetHistory('Initial State'); }")
    before = power.whole(page)
    a.call('add_service', name='House', set={'rating_a': 600})
    preset = '400A 3φ: 8 × Socapex 120V + 8 × Socapex 208V'
    asked = {'name': 'SL', 'set': {'preset': preset, 'service': 'House', 'main_100_rated': True, 'beach': 'SL'}}
    still = power.whole(page)
    dry = a.call('add_distro', dry_run=True, **asked)
    assert dry['changed'] == 1 and dry['items'][0]['settings']['rating_a'] == 400 and power.whole(page) == still
    got = a.call('add_distro', **asked)
    assert got['step'] == 'Assistant: Add distro SL' and got['items'] == dry['items']
    d = server_distros(page)[3]
    assert (d['name'], d['ratingA'], d['input'], d['main100'], d['serviceId'], d['beachId']) \
        == ('SL', 400, 'cam400', True, 's1', 'b1')
    assert [r['count'] for r in d['outputRows']] == [8, 8]
    assert rig.steps(page) == ['Assistant: Add service House', 'Assistant: Add distro SL']
    page.evaluate("() => window.app.undo()")
    power.same_after_undo(page, before)


def test_settings_of_several_and_of_each(page, a):
    power.build(page)
    before = power.whole(page)
    got = a.call('update_distros', distros=['PD 1', 'PD 2'], set={'rating_a': 400, 'neutral_200': True, 'accept_overload': True})
    assert got['changed'] == 2 and got['step'] == 'Assistant: Change 2 distros'
    assert got['items'][0]['from_to'] == {'rating_a': [200, 400], 'neutral_200': [False, True], 'accept_overload': [False, True]}
    assert [(d['ratingA'], d.get('neutral200')) for d in server_distros(page)] == [(400, True), (400, True), (200, None)]
    power.same_after_undo(page, before)

    a.call('add_service', name='House')
    got = a.call('update_distros', updates=[
        {'distro': 'PD 1', 'name': 'Left', 'power_in': 'cam400', 'service': 'House', 'two_fer_outputs': [2]},
        {'distro': 'd2', 'powered_thru': 'PD 1', 'type': 'Spider', 'leg_order': 'paired-ll', 'single_outputs_paired': True,
         'outputs': [{'connector': 'soca', 'count': 2}, {'connector': 'true1', 'count': 12, 'row': 'r5', 'breaker_a': 15}]}])
    assert got['changed'] == 2
    one, two = server_distros(page)[:2]
    # picking a power in brings its rating, as it does by hand
    assert (one['name'], one['input'], one['ratingA'], one['serviceId'], list(one['twofers'])) == ('Left', 'cam400', 400, 's1', ['2'])
    assert two['feeder'] == {'from': 'd1'} and two['typeName'] == 'Spider' and two['phasing'] == 'paired-ll' and two['directPhasing'] == 'paired'
    assert [(r['connector'], r['count'], r['breakerA']) for r in two['outputRows']] == [('soca', 2, 20), ('true1', 12, 15)]
    got = a.call('update_distros', updates=[
        {'distro': 'Left', 'service': None, 'two_fer_outputs': []}, {'distro': 'd2', 'powered_thru': None, 'outputs': [], 'leg_order': None}])
    one, two = server_distros(page)[:2]
    assert not one.get('serviceId') and not one.get('twofers') and not two.get('feeder') and not two.get('outputRows') and not two.get('phasing')
    # the same again changes nothing
    assert a.call('update_distros', distros=['d2'], set={'type': 'Spider'})['changed'] == 0


def test_circuits_laid_out_again_are_told(page, a):
    """100% rated breakers fill a circuit to 20 A, not 16: fewer circuits."""
    ids = power.build(page, plugged=True)
    had = power.circuits(page, ids[0])
    was = len(had)
    still = power.whole(page)
    dry = a.call('update_distros', distros=['PD 1'], set={'breakers_100_rated': True}, dry_run=True)
    assert power.whole(page) == still
    got = a.call('update_distros', distros=['PD 1'], set={'breakers_100_rated': True})
    now = len(power.circuits(page, ids[0]))
    assert now < was
    told = next(i for i in got['items'] if i.get('name') == 'SL')
    assert told['circuits'] == [was, now] and got['items'] == dry['items'] and got['changed'] == 1
    # which ones, by name, in the dry run and in the answer
    again, have = told['laid_out_again'], power.circuits(page, ids[0])
    assert again['says'] == f'{was} circuits of SL laid out again as {now}: they carry other cabinets than before, so the cabling changes.'
    assert sorted(again['were']) == sorted(c[:2] for c in had) and sorted(again['now']) == sorted(c[:2] for c in have)
    # a change that moves no circuit says nothing of it
    assert 'laid_out_again' not in str(a.call('update_distros', distros=['PD 1'], set={'rating_a': 300})['items'])
    page.evaluate("() => window.app.undo()")
    power.same_after_undo(page, still)


def test_what_a_distro_cannot_be(page, a):
    power.build(page, plugged=True)
    still = power.whole(page)

    def no(**v):
        return a.refused('update_distros', distros=['PD 1'], set=v)
    assert 'power_in: "cee63" does not go with 120/208. These do: cam100' in no(power_in='cee63')
    assert 'outputs[0]: Schuko does not go with a 120/208 distro' in no(outputs=[{'connector': 'schuko', 'count': 1}])
    assert 'outputs[0]: L6-20 on 120/208 is line_to_line.' in no(outputs=[{'connector': 'l620', 'count': 1, 'wired': 'line_to_neutral'}])
    assert 'leg_order: "x" is none of' in no(leg_order='x')
    assert 'There is no service called "House"' in no(service='House')
    assert 'cannot be powered thru' in no(powered_thru='PD 1')
    assert 'There is no preset called "x"' in no(preset='x')
    # a multi plugged into an output that would become one circuit
    said = no(outputs=[{'connector': 'edison', 'count': 12}])
    assert 'would become one circuit' in said and 'unplug_circuits' in said and 'Nothing was changed.' in said
    assert 'set.breaker: there is no such field' in no(breaker=3)
    for said in (a.refused('update_distros', distros=['PD 3'], set={'rating_a': 100}),
                 a.refused('delete_distros', distros=['PD 3']), a.refused('balance_distros', distros=['PD 3'])):
        assert said.startswith('Roof is locked. Nothing was changed.')
    assert power.whole(page) == still
    got = a.call('update_distros', distros=['*'], set={'rating_a': 100})
    assert got['changed'] == 2 and got['refused'] == [{'id': 'd3', 'name': 'PD 3', 'why': 'it feeds Roof, locked'}]
    assert record(page, 'd3')['ratingA'] == 200


def test_removing_asks_the_person(page, a):
    ids = power.build(page, plugged=True)
    before = power.whole(page)
    out = power.allow(page, a.start('delete_distros', distros=['PD 1']), 'Do not allow', says='PD 1')
    assert out['isError'] and 'did not allow it' in out['content'][0]['text'] and power.whole(page) == before
    out = power.allow(page, a.start('delete_distros', distros=['PD 1']))['structuredContent']
    assert out['changed'] == 1 and out['items'][0] == {'distro': 'd1', 'name': 'PD 1', 'removed': True}
    assert out['items'][1]['name'] == 'SL' and out['items'][1]['unplugged']
    assert [d['id'] for d in server_distros(page)] == ['d2', 'd3']
    assert all(c[2] is None for c in power.circuits(page, ids[0]))
    assert rig.steps(page) == ['Assistant: Remove distro PD 1']
    power.same_after_undo(page, before)


def test_services(page, a):
    power.build(page, plugged=True)
    a.call('add_service', name='House', set={'rating_a': 400, 'main_100_rated': True})
    a.call('update_distros', distros=['PD 1', 'PD 2'], set={'service': 'House'})
    house = a.call('list_distros')['services'][0]
    assert house['distros'] == ['PD 1', 'PD 2'] and house['limit_a'] == 400 and house['watts'] == 48 * 300
    got = a.call('update_services', services=['*'], set={'rating_a': 800, 'main_100_rated': False})
    assert got['items'] == [{'service': 's1', 'name': 'House', 'from_to': {'rating_a': [400, 800], 'main_100_rated': [True, False]}}]
    assert got['step'] == 'Assistant: Change service House'
    got = a.call('update_services', updates=[{'service': 's1', 'name': 'Dimmer beach'}])
    assert json.loads(power.whole(page)['server'])['services'][0]['name'] == 'Dimmer beach'
    said = a.refused('update_services', services=['Dimmer beach'], set={'system': '230/400'})
    assert 'powers PD 1, PD 2. Take them off before changing its system.' in said and 'Nothing was changed.' in said
    before = power.whole(page)
    out = power.allow(page, a.start('delete_services', services=['s1']))['structuredContent']
    assert out['items'] == [{'service': 's1', 'name': 'Dimmer beach', 'removed': True}]
    assert json.loads(power.whole(page)['server'])['services'] == [] and not record(page, 'd1').get('serviceId')
    power.same_after_undo(page, before)


def test_balancing(page, a):
    """Two circuits on a multi load two legs of three: the balance moves them."""
    power.build(page, rows=False)
    page.evaluate("""() => {
        const app = window.app;
        for (const l of app.project.layers.slice(0, 2)) { l.powerSocaDistro = {'1': 'd2'}; l.rows = 3; }
        app.updateLayers(app.project.layers.slice(0, 2), false);
        app.resetHistory('Initial State');
    }""")
    before = power.whole(page)
    dry = a.call('balance_distros', distros=['PD 2'], dry_run=True)
    assert power.whole(page) == before
    got = a.call('balance_distros', distros=['PD 2'])
    assert got['items'] == dry['items']
    assert got['changed'] == 3, got       # the distro, and the circuits of the two screens on it
    item = got['items'][0]
    assert item['imbalance_percent'][1] < item['imbalance_percent'][0]
    assert got['step'] == 'Assistant: Balance PD 2'
    back = a.call('balance_distros', distros=['PD 2'], back_to_order=True)
    assert back['changed'] and back['items'][0]['imbalance_percent'][1] == item['imbalance_percent'][0]
    nothing = a.call('balance_distros', distros=['PD 1'])
    assert nothing['changed'] == 0 and nothing['refused'][0]['name'] == 'PD 1'


def test_presets_are_saved_and_deleted(page, a):
    power.build(page)
    assert a.call('save_distro_preset', distro='PD 1', name='Shop rack') == {'saved': 'Shop rack', 'distro': 'PD 1'}
    assert 'There is a preset called "shop rack" already' in a.refused('save_distro_preset', distro='PD 1', name='shop rack')
    saved = [p for p in a.call('list_distro_choices')['presets'] if p['saved']]
    assert [(p['name'], p['rating_a']) for p in saved] == [('Shop rack', 200)]
    a.call('update_distros', distros=['PD 2'], set={'preset': 'Shop rack', 'rating_a': 300})
    d = record(page, 'd2')
    assert d['ratingA'] == 300 and len(d['outputRows']) == 2 and d['typeName'] == 'Shop rack'
    assert "one of the app's own" in a.refused('delete_distro_preset', name='63A 3φ: 18 × TRUE1')
    out = power.allow(page, a.start('delete_distro_preset', name='Shop rack'), says='Shop rack')
    assert out['structuredContent'] == {'deleted': 'Shop rack'}
    assert not [p for p in a.call('list_distro_choices')['presets'] if p['saved']]


def test_balancing_goes_around_a_locked_screen(page, a):
    """SL and Roof on PD 2, Roof locked: SL's circuits move, Roof stays as it
    is to the letter and is listed; a distro with only Roof on it refuses."""
    sl, sr, roof = power.build(page, rows=False)
    page.evaluate("""() => {
        const app = window.app;
        const [sl, sr, roof] = app.project.layers;
        for (const l of [sl, sr, roof]) l.powerSocaDistro = {'1': 'd2'};
        app.updateLayers([sl, sr, roof], false);
        app.resetHistory('Initial State');
    }""")

    def roof_now():
        shows = power.whole(page)
        import json
        return [next(l for l in json.loads(shows[k])['layers'] if l['id'] == roof) for k in ('page', 'server')], power.circuits(page, roof)
    was = roof_now()
    page.evaluate("""() => { const app = window.app, toast = app._toast; window.__said = [];
        app._toast = function (m, ...r) { window.__said.push(String(m)); return toast.call(this, m, ...r); }; }""")
    got = power.do(page, a, 'balance_distros', distros=['PD 2'])
    item = got['items'][0]
    assert item['distro'] == 'd2' and item['imbalance_percent'][1] < item['imbalance_percent'][0]
    assert {i['name'] for i in got['items'][1:]} <= {'SL', 'SR'}
    held = {'id': roof, 'name': 'Roof', 'why': 'locked, so its circuits stay where they are'}
    assert got['refused'] == [held] and roof_now() == was
    back = power.do(page, a, 'balance_distros', distros=['PD 2'], back_to_order=True)
    assert back['refused'] == [held] and roof_now() == was
    # the person is shown no error for what was left alone as it should be
    assert page.evaluate("() => { delete window.app._toast; return window.__said.filter(m => /locked/.test(m)); }") == []


def test_putting_the_distros_in_order(page, a):
    """The list is what comes first; the rest follows as it was, and what is
    plugged in, a locked screen's too, stays as it is."""
    sl, sr, roof = power.build(page, plugged=True)
    before = power.whole(page)
    was = [power.circuits(page, s) for s in (sl, sr, roof)]
    got = power.do(page, a, 'order_distros', distros=['PD 3'])
    assert got['step'] == 'Assistant: Reorder distros' and got['changed'] == 3
    assert got['items'] == [{'distro': 'd3', 'name': 'PD 3', 'place': [3, 1]}, {'distro': 'd1', 'name': 'PD 1', 'place': [1, 2]},
                            {'distro': 'd2', 'name': 'PD 2', 'place': [2, 3]}]
    assert [d['id'] for d in server_distros(page)] == ['d3', 'd1', 'd2']
    assert [d['name'] for d in a.call('list_distros')['distros']] == ['PD 3', 'PD 1', 'PD 2']
    assert [power.circuits(page, s) for s in (sl, sr, roof)] == was
    power.do(page, a, 'order_distros', distros=['PD 2', 'd1', 'PD 3'])
    assert [d['id'] for d in server_distros(page)] == ['d2', 'd1', 'd3']
    assert a.call('order_distros', distros=['PD 2', 'PD 1'])['changed'] == 0       # that order already
    assert 'PD 1 is in the list twice' in a.refused('order_distros', distros=['PD 1', 'd1'])
    page.evaluate("() => window.app.undo()")
    power.same_after_undo(page, before)
    assert [d['id'] for d in server_distros(page)] == ['d1', 'd2', 'd3']


def test_the_output_types_a_distro_offers(page, a):
    """PD 2 has no fixed outputs: what it offers is set as the gear's list
    of boxes does. PD 1 has rows, which say it themselves."""
    sl, *_ = power.build(page, rated=True)
    before = power.whole(page)
    assert [t['id'] for t in a.call('list_distro_choices')['offers']] == ['soca208', 'soca120', 'l2130', 'l2130e']
    assert a.call('get_distro', distro='PD 2')['settings']['offers'] == ['soca208', 'soca120', 'l2130']
    assert 'offers' not in a.call('get_distro', distro='PD 1')['settings']
    got = power.do(page, a, 'update_distros', distros=['PD 2'], set={'offers': ['l2130e', 'l2130']})
    assert got['items'] == [{'distro': 'd2', 'name': 'PD 2', 'from_to': {'offers': [['soca208', 'soca120', 'l2130'], ['l2130', 'l2130e']]}}]
    assert server_distros(page)[1]['outputs'] == ['l2130', 'l2130e']
    # the list of the gear shows it
    page.evaluate("() => { window.app.renderHardwareDock(); }")
    assert page.evaluate("() => window.app.distroOutputs(window.app.getDistros()[1]).map(t => t.id)") == ['l2130', 'l2130e']
    assert a.call('update_distros', distros=['PD 2'], set={'offers': ['l2130e', 'l2130', 'l2130']})['changed'] == 0
    power.do(page, a, 'update_distros', distros=['PD 2'], set={'offers': []})
    assert server_distros(page)[1]['outputs'] == []
    said = a.refused('update_distros', distros=['PD 1'], set={'offers': ['l2130']})
    assert 'offers is for a distro with no fixed outputs, and PD 1 has rows of them' in said
    got = a.call('update_distros', distros=['PD 1'], set={'outputs': [], 'offers': ['soca208']})
    assert got['changed'] == 1 and server_distros(page)[0]['outputs'] == ['soca208']
    for _ in range(2):
        page.evaluate("() => window.app.undo()")
    power.same_after_undo(page, before)

"""The assistant's tools for the Power Settings of the screens
(assistant_areas/power.py, assistant-power.js), each called for real."""
import json

import pytest

import assistant_power_rig as power
import assistant_rig as rig
from assistant_power_rig import _guard, a, page  # noqa: F401 (the fixtures)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

# Every setting but the ones with a test of their own: what is sent, and what
# the show then holds.
SET = {
    'amperage': (15.5, {'powerAmperage': 15.5}), 'watts': (250, {'panelWatts': 250}), 'average_watts': (100, {'panelWattsAvg': 100}),
    'idle_watts': (20, {'panelWattsIdle': 20}), 'brightness': (60, {'powerBrightness': 60}), 'plan_by_average': (True, {'powerPlanAverage': True}),
    'fill': ('organized', {'powerOrganized': True, 'powerMaximize': False}), 'numbering': ('down', {'powerNumberOrder': 'down'}),
    'pattern': ('br-v-z', {'powerFlowPattern': 'br-v-z'}), 'breakout': ('soca-l620', {'powerBreakoutType': 'soca-l620'}),
    'panel_input': ('powercon', {'powerPanelInput': 'powercon'}), 'sharing': (True, {}), 'max_splitter': (6, {}),
    'label_template': ('L#', {'powerLabelTemplate': 'L#'}), 'supply': (50, {'supplyHarmonics': 50}), 'line_width': (12, {'powerLineWidth': 12}),
    'jumper_vertical': (3, {'powerJumpV': 3}), 'jumper_horizontal': (None, {'powerJumpH': None}),
    'label_size': (30, {'powerLabelSize': 30}), 'random_colors': (True, {'powerRandomColors': True}),
    'color_by_circuit': (True, {'powerColorCodedView': True}), 'show_names': (True, {'showPowerCircuitInfo': True}),
    'show_splitter_tags': (False, {'showPowerNferTags': False}), 'show_amps': (True, {'showPowerCircuitAmps': True}),
    'show_cable_tags': (True, {'showPowerCableTags': True}), 'show_brackets': (True, {'showSocaBrackets': True}),
}
FIELDS = """() => [...document.querySelectorAll('[id^="power-"], [id^="show-"], .power-flow-pattern-btn')]
    .map(e => [e.id, e.value, e.checked, e.className, e.style.cssText])"""


def held(page, screen):
    shows = power.whole(page)
    return [next(l for l in json.loads(shows[side])['layers'] if l['id'] == screen) for side in ('page', 'server')]


def test_reading_the_settings(page, a):
    sl, sr, roof = power.build(page)
    got = a.call('get_screen_power', screens=['SL'])['screens'][0]
    assert (got['voltage'], got['amperage'], got['watts'], got['average_watts'], got['fill']) == (208, 20, 300, None, 'maximize')
    assert got['a_circuit'] == {'may_carry_a': 20, 'may_carry_w': 4160, 'cabinets': 13} and got['circuits'] == 4
    assert got['total_watts'] == 48 * 300 and got['multis'] == 1
    assert got['breakout'] == 'soca-true1' and got['supply'] == 'same_as_show' and got['brightness'] == 100
    assert set(SET) | {'voltage', 'circuit_colors'} <= set(got)
    page.evaluate("(id) => { window.app.project.layers.find(l => l.id === id).panelWatts = 9000; }", sl)
    assert 'one panel is 9,000 W' in a.call('get_screen_power', screens=['SL'])['screens'][0]['no_circuits_because']


def test_every_setting_goes_in_and_shows(page, a):
    sl, sr, roof = power.build(page)
    page.evaluate("(id) => window.app._assistantSelect({ids: [id], current: id})", sr)
    before, fields = power.whole(page), page.evaluate(FIELDS)
    values = {k: v[0] for k, v in SET.items()}
    dry = a.call('set_screen_power', dry_run=True, screens=['SL'], set=values)
    assert power.whole(page) == before and page.evaluate(FIELDS) == fields, 'the trial left a field behind'
    got = power.do(page, a, 'set_screen_power', screens=['SL'], set=values)
    assert got['step'] == 'Assistant: Power settings of SL' and got['changed'] == 1 and got['items'] == dry['items']
    from_to = got['items'][0]['from_to']
    assert set(from_to) == set(SET) and all(from_to[k][1] == v for k, v in values.items())
    for side in held(page, sl):
        for k, (_, want) in SET.items():
            assert {f: side.get(f) for f in want} == want, k
        assert side['powerSplitters']['enabled'] is True and side['powerSplitters']['maxWays'] == 6
    # the person's own screen is still the one the fields show
    assert page.evaluate("() => [window.app.currentLayer.id, document.getElementById('power-panel-watts').value]") == [sr, '300']
    page.evaluate("(id) => window.app._assistantSelect({ids: [id], current: id})", sl)
    assert page.evaluate("() => ['power-panel-watts', 'power-amperage-custom', 'power-brightness', 'power-label-template']"
                         ".map(i => document.getElementById(i).value)") == ['250', '15.5', '60', 'L#']
    read = a.call('get_screen_power', screens=['SL'])['screens'][0]
    assert {k: read[k] for k in values} == values
    power.same_after_undo(page, before)


def test_what_changes_the_circuits_says_so(page, a):
    sl, sr, roof = power.build(page, rated=True)
    a.call('plug_circuits', distro='PD 1', screens=['SL'])
    # 120 V: the breakout goes to one that runs there, and the circuits come off the distro
    got = power.do(page, a, 'set_screen_power', screens=['SL', 'SR'], set={'voltage': 120})
    assert got['changed'] == 2 and got['step'] == 'Assistant: Power settings of 2 screens'
    settings = {i['name']: i['from_to'] for i in got['items'] if 'from_to' in i}
    assert settings['SL']['voltage'] == [208, 120]
    moved = {i['name']: i for i in got['items'] if 'circuits' in i}
    assert moved['SL']['circuits'] == [4, len(power.circuits(page, sl))] and moved['SL']['unplugged']
    assert len(moved['SL']['laid_out_again']['were']) == 4 and '4 circuits of SL laid out again as ' in moved['SL']['laid_out_again']['says']
    assert all(c[2] is None for c in power.circuits(page, sl))
    assert all(c['amps'] <= 20 for c in a.call('list_circuits', screens=['SL'])['circuits'])


def test_colors_supplies_and_none(page, a):
    sl, sr, roof = power.build(page)
    got = power.do(page, a, 'set_screen_power', where={'name': 'S*'}, set={'circuit_colors': {'B': '#00ff00'}, 'watts': 0})
    assert got['items'][0]['from_to']['watts'] == [300, None] and got['changed'] == 2
    for side in held(page, sr):
        assert side['powerCircuitColors']['B'] == '#00FF00' and side['panelWatts'] is None
    got = power.do(page, a, 'set_screen_power', show_supply='nopfc')
    assert got['items'] == [{'show_supply': ['pfc', 'nopfc']}] and got['changed'] == 1
    shows = power.whole(page)
    assert json.loads(shows['server'])['supplyHarmonics'] == json.loads(shows['page'])['supplyHarmonics'] == 'nopfc'
    page.evaluate("() => window.app.undo()")
    assert json.loads(power.whole(page)['page']).get('supplyHarmonics') in (None, 'pfc')


def test_what_it_cannot_be(page, a):
    power.build(page)
    before, fields = power.whole(page), page.evaluate(FIELDS)
    for args, why in (
            ({'screens': ['SL'], 'set': {'breakout': 'l2130-edison'}}, 'is not available at SL (208V)'),
            ({'screens': ['SL'], 'set': {'panel_input': 'powercon'}}, 'says what plugs into the panels'),
            ({'screens': ['SL'], 'set': {'circuit_colors': {'A': 'green'}}}, '"green" is no color'),
            ({'screens': ['SL'], 'set': {'brightness': 101}}, '0 to 100 is allowed'),
            ({'set': {'voltage': 120}}, 'Say which screens'),
            ({}, 'Say what to change'),
            ({'screens': ['SL', 'Roof'], 'set': {'voltage': 120}}, 'Roof is locked.')):
        said = a.refused('set_screen_power', **args)
        assert why in said, (args, said)
    assert power.whole(page) == before and rig.steps(page) == [] and page.evaluate(FIELDS) == fields
    a.call('draw_circuits', drawings=[{'screen': 'SR', 'custom': True, 'fill': {'pattern': 'tl-h'}}])
    assert 'SR is drawn by hand' in a.refused('set_screen_power', screens=['SR'], set={'pattern': 'tl-v'})


def test_idle_watts_reach_the_same_panels_but_a_locked_one(page, a):
    """Idle watts are the panel's: SL's go to SR, which has the same panel,
    and not to Roof, which has it too and is locked."""
    sl, sr, roof = power.build(page)
    page.evaluate("""async () => {
        const app = window.app;
        app.project.layers.forEach(l => { l.panelModelName = 'Panel A'; });
        app.updateLayers(app.project.layers, false);
        await app._assistantSettled();
        app.resetHistory('Initial State');
    }""")
    was = held(page, roof)
    got = power.do(page, a, 'set_screen_power', screens=['SL'], set={'idle_watts': 25, 'line_width': 12})
    assert [(i['name'], i['from_to']['idle_watts']) for i in got['items']] == [('SL', [None, 25]), ('SR', [None, 25])]
    assert got['refused'] == [{'id': roof, 'name': 'Roof', 'why': 'locked, so its idle watts stay as they are'}]
    assert held(page, roof) == was and not was[0].get('panelWattsIdle')
    assert all(l['panelWattsIdle'] == 25 for l in held(page, sr))
    # named itself, a locked screen still refuses the call
    assert a.refused('set_screen_power', screens=['SL', 'Roof'], set={'idle_watts': 30}).startswith('Roof is locked.')

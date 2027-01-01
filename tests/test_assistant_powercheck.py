"""check_power (src/assistant_areas/powercheck.py, assistant-powercheck.js):
what the Power tray, the circuits and the legs say is wrong, and nothing of it
changes the show."""
import pytest

import assistant_power_rig as power
from assistant_power_rig import _guard, a, page  # noqa: F401 (the fixtures)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


def kinds(a, screen=None, **args):
    got = a.call('check_power', limit=100, **args)['problems']
    return {p['kind'] for p in got if screen is None or (p.get('screen') or {}).get('name') == screen}


def put(page, screen, **fields):
    page.evaluate("""async ([id, fields]) => {
        const app = window.app, l = app.project.layers.find(x => x.id === id);
        Object.assign(l, fields);
        app._circuitTailCache = null;
        app.updateLayers([l]);
        await app._assistantSettled();
        app.resetHistory('Initial State');
    }""", [screen, fields])


def test_a_clean_screen_has_no_problem_and_a_loose_one_does(page, a):
    power.build(page, plugged=True)
    before = power.whole(page)
    got = a.call('check_power', limit=100)['problems']
    assert power.whole(page) == before, 'checking changed something'
    loose = [p for p in got if p['kind'] == 'not_plugged_in']
    assert [p['screen']['name'] for p in loose] == ['SR'], got
    assert loose[0]['level'] == 'warning' and loose[0]['circuits'][0] == 1
    assert kinds(a, 'SL') == set()


def test_problems_come_first_and_in_the_trays_words(page, a):
    sl, sr, _ = power.build(page, plugged=True)
    page.evaluate("""async () => {
        const app = window.app;
        app.updateDistro('d1', { ratingA: 20 }, 'Edit Distro');
        await app._assistantSettled();
    }""")
    got = a.call('check_power', limit=100)['problems']
    levels = [p['level'] for p in got]
    assert levels == sorted(levels) and levels[0] == 'problem'        # 'problem' before 'warning'
    tray = page.evaluate("""() => { window.app._dockRenderPower(document.createElement('div'));
        return window.app._dockPowerWarnings.map(w => w.text); }""")
    said = [p['message'] for p in got if p['kind'] == 'distro']
    assert any('PD 1' in s and 'OVER' in s for s in said), got
    assert set(said) <= set(tray)
    first = a.call('check_power', limit=1)
    assert first['problems'] == got[:1] and first.get('next_cursor')


def test_no_watts_no_circuits_and_cabinets_left_out(page, a):
    sl, sr, _ = power.build(page)
    put(page, sl, panelWatts=0)
    put(page, sr, panelWatts=9000)          # one cabinet is more than a circuit
    assert 'no_watts' in kinds(a, 'SL')
    assert kinds(a, 'SR') == {'no_circuits'}
    sl, *_ = power.build(page, plugged=True)
    a.call('clear_circuits', screens=['SL'], circuits=[1], to='empty')
    got = [p for p in a.call('check_power', limit=100)['problems'] if p['kind'] == 'cabinets_on_no_circuit']
    assert len(got) == 1 and got[0]['screen']['name'] == 'SL' and got[0]['cabinets'] > 1


def test_a_circuit_over_and_legs_out_of_balance(page, a):
    sl, *_ = power.build(page, rated=True)
    # one circuit on one pair of legs, nothing on the third
    a.call('plug_circuits', plugs=[{'screen': 'SL', 'circuits': [1], 'distro': 'PD 1', 'output': 1, 'socket': 1}])
    got = [p for p in a.call('check_power', limit=100)['problems'] if p['kind'] == 'unbalanced']
    assert 'PD 1' in [p['distro']['name'] for p in got if p['level'] == 'problem'], got
    # one circuit alone is as even as it gets; two pairs of legs are not
    assert 'Moving its circuits does not even them out more' in got[0]['message'], got
    # drawn by hand, they stay as drawn when the panels draw more: 8 x 900 W
    # at 208 V is 34.62 A
    a.call('draw_circuits', drawings=[{'screen': 'SR', 'custom': True, 'circuits': [
        {'circuit': 1, 'cabinets': ['R1C1-R1C8']}, {'circuit': 2, 'cabinets': ['R2C1-R2C8']}, {'circuit': 3, 'cabinets': ['R3C1-R3C2']}]}])
    a.call('set_screen_power', screens=['SR'], set={'watts': 900})
    got = [p for p in a.call('check_power', limit=100)['problems'] if p['kind'] == 'circuit_over']
    assert [(p['screen']['name'], p['circuits'], p['level']) for p in got] == [('SR', [1, 2], 'problem')]
    assert got[0]['message'] == 'SR circuits 1 to 2 carry up to 34.62 A and may carry 20 A.'

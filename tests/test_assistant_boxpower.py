"""An assistant powers the breakout boxes (src/assistant_areas/boxpower.py,
assistant-boxpower.js): from a screen's circuit, from a distro, and one after
another in a daisy chain. Each goes the way the right-click of the Power tab
does, a try changes nothing, one call is one step, and a box never takes a
circuit past the screen's Amperage.

SL is 8 x 6 at 300 W on 208 V and 20 A: a circuit may carry 16 A, 11 cabinets
(3300 W, 15.87 A). An XD at 208 V draws 51.1 W, 0.25 A, so a full circuit
(15.87 A) has no room for one, and a short one does."""
import pytest

import assistant_power_rig as power
from assistant_power_rig import _guard, a, page  # noqa: F401 (the fixtures)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

ADD = """async () => {
    const app = window.app;
    const send = (url, body) => fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)}).then(r => r.json());
    await send('/api/processors', {deviceId: 'brompton-sx40'});
    const m = await send('/api/processors', {deviceId: 'novastar-mx40-pro'});
    const p = m.resolved[m.resolved.length - 1];
    await send(`/api/processors/${p.id}/cards/${p.slots[0].card.id}/cvts`, {deviceId: 'novastar-cvt10'});
    app.project = await (await fetch('/api/project')).json();
    app.selectedLayerIds = new Set([app.project.layers[0].id]);
    app.currentLayer = app.project.layers[0];
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app._circuitTailCache = null;
    app.renderLayers();
    await app._assistantSettled();
    app.resetHistory('Initial State');
}"""

STORE = """() => Object.fromEntries(Object.entries(window.app.project.boxPower || {}).map(([id, r]) => [id, r.at]))"""


@pytest.fixture
def show(page, a):
    """Three screens, SL on PD 1; an SX40 with its four XDs and a CVT10."""
    ids = power.build(page, plugged=True)
    page.evaluate(ADD)
    got = a.call('list_box_power')
    xds = [b for b in got['boxes'] if b['daisy_chains']]
    cvt = [b for b in got['boxes'] if not b['daisy_chains']]
    assert len(xds) == 4 and len(cvt) == 1, got
    return ids, [b['id'] for b in xds], cvt[0]['id']


def room(a, screen='SL'):
    """A circuit of the screen with room for a box, and one with none."""
    lines = a.call('list_circuits', screens=[screen], limit=100)['circuits']
    spare = [c['circuit'] for c in lines if c['may_carry_a'] - c['amps'] > 1]
    full = [c['circuit'] for c in lines if c['may_carry_a'] - c['amps'] < 0.2]
    assert spare and full, lines
    return spare[0], full[0]


def box(a, bid):
    return next(b for b in a.call('list_box_power')['boxes'] if b['id'] == bid)


def test_a_box_from_the_start_and_the_end_of_a_circuit(page, a, show):
    (sl, *_), (xd, two, *_), cvt = show
    spare, _ = room(a)
    before = power.whole(page)
    assert box(a, xd)['powered_from'] is None
    got = power.do(page, a, 'power_boxes', boxes=[{'box': xd, 'screen': 'SL', 'circuit': spare, 'at': 'start'},
                                                  {'box': cvt, 'screen': 'SL', 'circuit': spare, 'at': 'end'}])
    assert got['changed'] == 2
    assert {i['box'] for i in got['items'] if 'box' in i} == {xd, cvt}
    assert page.evaluate(STORE) == {xd: {'kind': 'start', 'layerId': sl, 'circuit': spare},
                                    cvt: {'kind': 'end', 'layerId': sl, 'circuit': spare}}
    seen = box(a, xd)
    assert seen['powered_from']['screen'] == 'SL' and seen['powered_from']['at'] == 'start'
    assert seen['volts'] == 208 and seen['watts'] == pytest.approx(51.1, abs=0.1)
    line = next(c for c in a.call('list_circuits', screens=['SL'], limit=100)['circuits'] if c['circuit'] == spare)
    assert line['box_watts'] == pytest.approx(51.1 + 18, abs=0.6)
    power.same_after_undo(page, before)


def test_a_daisy_chain_in_one_call_and_its_removal(page, a, show):
    _, (one, two, three, four), cvt = show
    spare, _ = room(a)
    power.do(page, a, 'power_boxes', boxes=[{'box': one, 'screen': 'SL', 'circuit': spare, 'at': 'end'},
                                            {'box': two, 'after': one}, {'box': three, 'after': two}])
    assert box(a, three)['powered_from']['after'] == two
    assert 'after it already' in a.refused('power_boxes', boxes=[{'box': four, 'after': one}])
    assert 'circle' in a.refused('power_boxes', boxes=[{'box': one, 'after': three}])
    assert 'Only the XD and XD-T' in a.refused('power_boxes', boxes=[{'box': cvt, 'after': three}])
    # the box in the middle goes, and the one after it with it
    before = power.whole(page)
    got = power.do(page, a, 'unpower_boxes', boxes=[two])
    assert {i['box'] for i in got['items'] if 'box' in i} == {two, three}
    assert list(page.evaluate(STORE)) == [one]
    power.same_after_undo(page, before)
    got = power.do(page, a, 'unpower_boxes', screens=['SL'])
    assert got['changed'] == 3 and page.evaluate(STORE) == {}
    assert 'no power to take off' in a.refused('unpower_boxes', boxes=[one])


def test_a_box_from_a_distro(page, a, show):
    _, (one, two, *_), _ = show
    got = power.do(page, a, 'power_boxes', boxes=[{'box': one, 'distro': 'PD 1', 'output': 5}])
    assert got['changed'] == 1
    seen = box(a, one)
    assert (seen['powered_from']['distro'], seen['powered_from']['output'], seen['volts']) == ('PD 1', 5, 120)
    # taken, and an output nothing runs from
    assert 'already powered from' in a.refused('power_boxes', boxes=[{'box': two, 'distro': 'PD 1', 'output': 5}])
    assert 'is neither' in a.refused('power_boxes', boxes=[{'box': two, 'distro': 'PD 1', 'output': 4, 'socket': 1}])
    assert 'feeds SL' in a.refused('power_boxes', boxes=[{'box': two, 'distro': 'PD 1', 'output': 1, 'socket': 1}])


def test_a_box_never_takes_a_circuit_past_its_amperage(page, a, show):
    _, (one, *_), _ = show
    _, full = room(a)
    before = power.whole(page)
    why = a.refused('power_boxes', boxes=[{'box': one, 'screen': 'SL', 'circuit': full, 'at': 'start'}])
    assert 'would carry' in why and 'of 16 A' in why and 'Nothing was changed' in why
    assert power.whole(page) == before


def test_what_cannot_be_done_says_what_to_do(page, a, show):
    _, (one, two, *_), _ = show
    spare, _ = room(a)
    for entry, says in (({'box': one}, 'send one of'), ({'box': one, 'screen': 'SL'}, 'needs circuit'),
                        ({'box': one, 'screen': 'SL', 'circuit': spare, 'at': 'end', 'run': 9}, 'run'),
                        ({'box': one, 'after': two}, 'has no power itself'),
                        ({'box': 'no such box', 'screen': 'SL', 'circuit': spare, 'at': 'end'}, 'no such box')):
        assert says in a.refused('power_boxes', boxes=[entry]), entry
    assert page.evaluate(STORE) == {}


def test_a_box_on_a_screen_since_locked_stays(page, a, show):
    _, (one, two, *_), _ = show
    spare, _ = room(a)
    power.do(page, a, 'power_boxes', boxes=[{'box': one, 'screen': 'SL', 'circuit': spare, 'at': 'end'}])
    page.evaluate("async () => { const l = window.app.project.layers[0]; l.locked = true; window.app.updateLayers([l]); await window.app._assistantSettled(); }")
    for name, args in (('unpower_boxes', {'boxes': [one]}), ('power_boxes', {'boxes': [{'box': two, 'after': one}]}),
                       ('power_boxes', {'boxes': [{'box': one, 'distro': 'PD 1', 'output': 5}]})):
        why = a.refused(name, **args)
        assert 'SL is locked' in why and 'Nothing was changed' in why, why
    assert list(page.evaluate(STORE)) == [one]

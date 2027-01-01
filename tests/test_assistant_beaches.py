"""An assistant's tools for beaches (assistant_areas/beaches.py)."""
import assistant_rig as rig
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)

BEACHES = """async () => {
    await window.app._assistantSettled();
    const say = (p) => p.beaches.map(b => [b.name, p.layers.filter(l => l.beachId === b.id).map(l => l.name)]);
    return [say(window.app.project), say(await fetch('/api/project').then(r => r.json()))];
}"""


def beaches(page):
    here, there = page.evaluate(BEACHES)
    assert here == there
    return there


def test_beaches(page, a, show):
    got = a.call('set_beaches', add=['Stage Left', 'Stage Right', 'Upstage'])
    assert got['changed'] == 3 and all(i['id'] for i in got['items'])
    a.call('put_screens_on_beach', screens=['SL 1', 'SL 2'], beach='stage left')
    assert beaches(page) == [['Stage Left', ['SL 1', 'SL 2']], ['Stage Right', []], ['Upstage', []]]
    a.call('set_beaches', rename=[{'beach': 'Upstage', 'name': 'Dimmer Beach'}], remove=['Stage Right'], order=['Dimmer Beach', 'Stage Left'])
    assert beaches(page) == [['Dimmer Beach', []], ['Stage Left', ['SL 1', 'SL 2']]]
    got = a.call('list_beaches')
    assert got['beaches'][1]['screens'] == ['SL 1', 'SL 2'] and 'SR 1' in got['screens_on_no_beach']
    a.call('put_screens_on_beach', screens=['SL 1'], beach=None)
    assert beaches(page)[1] == ['Stage Left', ['SL 2']]
    assert a.call('set_beaches', add=['stage left'])['changed'] == 0
    assert 'name every beach' in a.refused('set_beaches', order=['Stage Left'])
    assert len(rig.steps(page)) == 4
    a.call('undo', steps=3)
    assert beaches(page) == [['Stage Left', []], ['Stage Right', []], ['Upstage', []]]


def test_a_beach_under_a_locked_screen_stays(page, a, show):
    a.call('set_beaches', add=['Stage Left'])
    page.evaluate("""async () => {
        const app = window.app, roof = app.project.layers.find(l => l.name === 'Roof');
        await fetch('/api/layer/' + roof.id, {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({locked: false})});
        await fetch('/api/layer/' + roof.id, {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({beachId: app.project.beaches[0].id})});
        await fetch('/api/layer/' + roof.id, {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({locked: true})});
        await app.loadProject();
        await app._assistantSettled();
    }""")
    assert beaches(page) == [['Stage Left', ['Roof']]]
    assert 'Roof is locked' in a.refused('set_beaches', remove=['Stage Left'])
    assert beaches(page) == [['Stage Left', ['Roof']]]

"""An assistant's tools for screen groups (assistant_areas/groups.py)."""
import assistant_rig as rig
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)

GROUPS = """async () => {
    await window.app._assistantSettled();
    const say = (p) => p.groups.map(g => [g.name, g.layer_ids.map(id => p.layers.find(l => l.id === id).name).sort(),
        p.layers.filter(l => l.group_id === g.id).map(l => l.name).sort()]);
    const server = await fetch('/api/project').then(r => r.json());
    return [say(window.app.project), say(server)];
}"""


def groups(page):
    """{name: its screens}: the group's list and each screen's own say agree,
    in the page and on the server."""
    here, there = page.evaluate(GROUPS)
    assert here == there and all(g[1] == g[2] for g in there)
    return {g[0]: g[1] for g in there}


def test_making_changing_and_taking_apart(page, a, show):
    got = a.call('make_groups', groups=[{'name': 'Left wall', 'screens': ['SL 1', 'SL 2']}])
    assert got['step'] == 'Assistant: Group 2 screens' and got['items'][0]['id']
    assert groups(page) == {'Left wall': ['SL 1', 'SL 2']}
    one = a.call('list_groups')['groups'][0]
    assert [s['name'] for s in one['screens']] == ['SL 1', 'SL 2'] and one['totals']['cabinets'] == 24
    assert one['route_data_as_one'] is True and one['names_shown']['power'] == 'group'
    got = a.call('update_groups', updates=[{'group': 'left wall', 'name': 'Wall', 'add': ['SR 1'],
                                            'route_data_as_one': False, 'names_shown': {'pixel_map': 'both'}}])
    assert got['items'][0]['change'] == {'name': ['Left wall', 'Wall'], 'add': ['SR 1'], 'route_data_as_one': [True, False],
                                         'names_shown.pixel_map': ['group', 'both']}
    assert groups(page) == {'Wall': ['SL 1', 'SL 2', 'SR 1']}
    one = a.call('list_groups')['groups'][0]
    assert one['route_data_as_one'] is False and one['names_shown']['pixel_map'] == 'both'
    a.call('update_groups', updates=[{'group': 'Wall', 'remove': ['SL 1']}])
    assert groups(page) == {'Wall': ['SL 2', 'SR 1']}
    assert 'is not in Wall' in a.refused('update_groups', updates=[{'group': 'Wall', 'remove': ['SL 1']}])
    a.call('ungroup', screens=['SL 2'])
    assert groups(page) == {} and len(rig.steps(page)) == 4
    a.call('undo')
    assert groups(page) == {'Wall': ['SL 2', 'SR 1']}
    a.call('ungroup', groups=['Wall'])
    assert groups(page) == {}


def test_settings_that_differ_are_the_person_s_to_choose(page, a, show):
    page.evaluate("""async () => {
        const app = window.app;
        const [one, two] = app.project.layers;
        app.setScreenVoltage(one, 208); app.setScreenVoltage(two, 120); two.bitDepth = 10;
        app.updateLayers([one, two], true, 'x');
        await app._assistantSettled();
        app.resetHistory('Initial State');
    }""")
    said = a.refused('make_groups', groups=[{'screens': ['SL 1', 'SL 2']}])
    assert 'voltage (208, 120)' in said and 'settings_from' in said
    assert groups(page) == {} and not page.locator('#group-settings-modal').is_visible()
    a.call('make_groups', groups=[{'screens': ['SL 1', 'SL 2'], 'settings_from': 'SL 2'}])
    assert not page.locator('#group-settings-modal').is_visible()
    both = rig.show_json(page)['server'][:2]
    assert [float(l['powerVoltage']) for l in both] == [120, 120] and [l['bitDepth'] for l in both] == [10, 10]
    assert len(rig.steps(page)) == 1
    a.call('undo')
    assert [float(l['powerVoltage']) for l in rig.show_json(page)['server'][:2]] == [208, 120] and groups(page) == {}


def test_a_locked_group_stays(page, a, show):
    a.call('make_groups', groups=[{'name': 'Wall', 'screens': ['SL 1', 'SL 2']}])
    a.call('set_screens_locked', screens=['SL 1'], locked=True)
    for tool, args in (('ungroup', {'groups': ['Wall']}), ('update_groups', {'updates': [{'group': 'Wall', 'name': 'X'}]}),
                       ('update_groups', {'updates': [{'group': 'Wall', 'add': ['SR 1']}]})):
        assert 'are locked.' in a.refused(tool, **args)
    assert groups(page) == {'Wall': ['SL 1', 'SL 2']}

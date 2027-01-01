"""An assistant's tools for the canvases (assistant_areas/canvases.py)."""
import pytest

import assistant_rig as rig
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)

CANVASES = """async () => {
    await window.app._assistantSettled();
    const say = cs => cs.map(c => [c.name, c.raster_width, c.raster_height, c.show_raster_width, c.visible !== false]);
    const server = await fetch('/api/project').then(r => r.json());
    return { page: say(window.app.project.canvases), server: say(server.canvases) };
}"""


def both(page):
    got = page.evaluate(CANVASES)
    assert got['page'] == got['server']
    return got['server']


@pytest.fixture()
def one(page):
    """One canvas, Main, as every test here begins: the screens go on it."""
    rig.make_screens(page, [])
    page.evaluate("""async () => {
        const app = window.app;
        for (const c of app.project.canvases.slice(1)) await app.deleteCanvas(c.id);
        await app.updateCanvas(app.project.canvases[0].id, {name: 'Main', raster_width: 1920, raster_height: 1080,
            show_raster_width: 1920, show_raster_height: 1080, visible: true});
    }""")
    assert both(page) == [['Main', 1920, 1080, 1920, True]]


def test_adding_and_listing(page, a, one, show):
    got = a.call('add_canvases', canvases=[{'name': 'Side', 'width': 2560, 'height': 800, 'color': '#33AAFF'}, {}])
    assert got['changed'] == 2 and got['step'] == 'Assistant: Add 2 canvases'
    assert got['items'][0]['name'] == 'Side' and got['items'][0]['id']
    assert both(page)[1] == ['Side', 2560, 800, 2560, True]
    listed = a.call('list_canvases')['canvases']
    assert [c['name'] for c in listed][:2] == ['Main', 'Side'] and listed[1]['color'].upper() == '#33AAFF'
    assert listed[0]['screens'] == 4 and listed[0]['fits'] == {'width': 1712, 'height': 884}
    assert listed[2]['active'] is True and listed[2]['fits'] is None
    assert 'a color like' in a.refused('add_canvases', canvases=[{'color': 'skyblue'}])
    assert rig.steps(page) == ['Assistant: Add 2 canvases']
    a.call('undo')
    assert both(page) == [['Main', 1920, 1080, 1920, True]]


def test_size_name_place_and_fit(page, a, one, show):
    a.call('add_canvases', canvases=[{'name': 'Side'}])
    active = [c for c in a.call('list_canvases')['canvases'] if c.get('active')][0]['name']
    got = a.call('update_canvases', updates=[
        {'canvas': 'main', 'fit_screens': 'pixel_map'},
        {'canvas': 'Side', 'name': 'Wings', 'show_width': 4000, 'x': 5000, 'visible': False, 'power_seen_from': 'back'}])
    assert got['changed'] == 2 and got['items'][0]['from_to'] == {'width': [1920, 1712], 'height': [1080, 884]}
    main, wings = both(page)
    assert main == ['Main', 1712, 884, 1712, True]
    assert wings[0] == 'Wings' and wings[3] == 4000 and wings[4] is False
    listed = a.call('list_canvases')['canvases']
    assert (listed[1]['x'], listed[1]['power_seen_from']) == (5000, 'back')
    # the one that is active has not moved, and the toolbar shows its size
    assert [c for c in listed if c.get('active')][0]['name'] == 'Wings' and active == 'Side'
    assert page.evaluate("() => document.getElementById('toolbar-raster-width').value") == str(listed[1]['width'])
    assert 'no shown screens' in a.refused('update_canvases', updates=[{'canvas': 'Wings', 'fit_screens': 'pixel_map'}])
    assert 'finds the size itself' in a.refused('update_canvases', updates=[
        {'canvas': 'Main', 'fit_screens': 'pixel_map', 'width': 10}])
    again = a.call('update_canvases', updates=[{'canvas': 'Main', 'width': 1712}])
    assert again['changed'] == 0 and len(rig.steps(page)) == 2
    a.call('undo')
    assert both(page)[0] == ['Main', 1920, 1080, 1920, True]


def test_order_copy_and_the_active_one(page, a, one, show):
    a.call('add_canvases', canvases=[{'name': 'B'}, {'name': 'C'}])
    assert a.call('order_canvases', canvases=['C', 'Main', 'B'])['step'] == 'Assistant: Order the canvases'
    assert [c[0] for c in both(page)] == ['C', 'Main', 'B']
    assert 'Missing: B' in a.refused('order_canvases', canvases=['C', 'Main'])
    got = a.call('duplicate_canvas', canvas='Main', name='Main copy')
    assert got['items'][0]['name'] == 'Main copy' and len(got['items'][0]['made']) == 4
    assert [c[0] for c in both(page)] == ['C', 'Main', 'B', 'Main copy']
    assert a.call('undo')['undone'] == ['Assistant: Duplicate canvas Main']
    assert len(rig.show_json(page)['server']) == 4
    steps = rig.steps(page)
    assert a.call('set_active_canvas', canvas='B')['active']['name'] == 'B'
    assert page.evaluate("() => { const p = window.app.project; return p.canvases.find(c => c.id === p.active_canvas_id).name; }") == 'B'
    assert rig.steps(page) == steps


def test_deleting_asks_the_person(page, a, one, show):
    a.call('add_canvases', canvases=[{'name': 'Old'}])
    assert 'Roof is locked.' in a.refused('delete_canvases', canvases=['Main'])
    later = a.start('delete_canvases', canvases=['Old'])
    page.locator('.app-ask-modal').wait_for()
    assert "Delete canvas 'Old'?" in page.locator('.app-ask-modal').inner_text()
    page.get_by_role('button', name='Do not allow').click()
    assert 'did not allow' in later.result(30)['content'][0]['text'] and len(both(page)) == 2
    later = a.start('delete_canvases', canvases=['Old'])
    page.get_by_role('button', name='Allow', exact=True).click()
    assert later.result(30)['structuredContent']['step'] == 'Assistant: Delete Old'
    assert [c[0] for c in both(page)] == ['Main']
    a.call('undo')
    assert len(both(page)) == 2

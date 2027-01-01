"""An assistant's tools for text and picture layers (assistant_areas/layers.py)."""
import assistant_rig as rig
import assistant_tools
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)

COMMON = {'name': 'Note', 'x': 120, 'y': -40, 'show_x': 300, 'show_y': 25, 'rotation': 12.5, 'visible': False}
TEXT = {
    'text': 'Main stage\nDoors at 7', 'text_on': {'power': 'House left', 'data': 'Port list'}, 'font_size': 60, 'font_color': '#FFAA00',
    'bold': True, 'italic': True, 'underline': True, 'align': 'right', 'width': 800, 'height': 240, 'padding': 20, 'background': '#102030',
    'background_opacity': 45, 'border': False,
    'adds': {k: True for k in ('canvas_size', 'show_name', 'date', 'primary_ports', 'backup_ports', 'circuits', 'single_phase', 'three_phase')},
    'adds_count': 'both', 'shows_on': {'pixel_map': True, 'cabinet_id': False, 'show_look': False, 'data': False, 'power': False}}
PICTURE = {'scale': 150, 'opacity': 40, 'shadow': True, 'shadow_color': '#203040', 'shadow_opacity': 30, 'shadow_angle': 200,
           'shadow_distance': 44, 'shadow_spread': 12, 'shadow_size': 33}
DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='


def server(page, i=-1):
    got = rig.show_json(page)
    keys = [k for k in got['server'][i] if k not in ('panels', 'imageData')]
    assert {k: got['page'][i].get(k) for k in keys} == {k: got['server'][i].get(k) for k in keys}
    return got['server'][i]


def listed(a, name):   # noqa: F811
    return next(l for l in a.call('list_layers')['layers'] if l['name'] == name)


def test_every_text_setting_takes(page, a, show):
    takes = assistant_tools.find('update_layers').input['properties']
    assert set(takes['text']['properties']) == set(TEXT) and set(takes['picture']['properties']) == set(PICTURE)
    assert set(takes['set']['properties']) - {'canvas', 'order'} == set(COMMON)
    got = a.call('add_text', texts=[{}, {**COMMON, **TEXT}])
    assert got['changed'] == 2 and got['items'][1]['name'] == 'Note'
    plain = a.call('list_layers')['layers'][0]
    assert [k for k, v in TEXT.items() if plain.get(k) == v] == []
    assert [k for k, v in COMMON.items() if plain.get(k) == v] == []
    note = listed(a, 'Note')
    assert {k: note[k] for k in COMMON} == COMMON and {k: note[k] for k in TEXT} == TEXT
    kept = server(page)
    assert (kept['textContent'], kept['textContentPower'], kept['textContentOverridePower'], kept['bgOpacity'], kept['layerAngle']) == (
        'Main stage\nDoors at 7', 'House left', True, 0.45, 12.5)
    assert rig.steps(page) == ['Assistant: Add 2 text layers']
    a.call('update_layers', layers=[plain['name']], text=TEXT, set={'rotation': 90})
    assert {k: listed(a, plain['name'])[k] for k in TEXT} == TEXT
    a.call('update_layers', layers=['Note'], text={'text_on': {'power': ''}})
    assert listed(a, 'Note')['text_on'] == {'data': 'Port list'}
    a.call('undo', steps=3)
    assert a.call('list_layers')['total'] == 0


def test_pictures(page, a, show):
    page.evaluate("async (dot) => { window.app.addImageLayer(dot, 1, 1); await window.app._assistantSettled(); }", DOT)
    page.wait_for_function("() => window.app.project.layers.some(l => l.type === 'image')")
    page.evaluate("async () => { await window.app._assistantSettled(); window.app.resetHistory('Initial State'); }")
    name = a.call('list_layers')['layers'][0]['name']
    was = listed(a, name)
    assert [k for k, v in PICTURE.items() if was[k] == v] == []
    a.call('update_layers', layers=[name], set={'x': 64, 'y': 32, 'order': 'back'}, picture=PICTURE)
    now = listed(a, name)
    assert {k: now[k] for k in PICTURE} == PICTURE and (now['x'], now['y'], now['order']) == (64, 32, 'back')
    assert server(page, 0)['imageScale'] == 1.5 and server(page, 0)['type'] == 'image'
    copy = a.call('duplicate_layers', layers=[name])['items'][0]['made']['name']
    assert {k: listed(a, copy)[k] for k in PICTURE} == PICTURE
    assert 'is a picture' in a.refused('update_layers', layers=[name], text={'bold': True})
    a.call('undo', steps=2)
    assert listed(a, name) == was


def test_another_canvas_and_deleting(page, a, show):
    made = a.call('add_canvases', canvases=[{'name': 'Second'}])['items'][0]
    a.call('add_text', texts=[{'name': 'Title', 'canvas': 'Second'}])
    assert server(page)['canvas_id'] == made['id'] and listed(a, 'Title')['canvas'] == 'Second'
    later = a.start('delete_layers', layers=['Title'])
    page.get_by_text('Delete 1 layer: Title?').wait_for()
    page.get_by_role('button', name='Allow', exact=True).click()
    assert not later.result(30)['isError']
    assert a.call('list_layers')['total'] == 0
    a.call('undo')
    assert listed(a, 'Title')['canvas'] == 'Second'


def test_a_locked_text_stays(page, a, show):
    a.call('add_text', texts=[{'name': 'Title', 'text': 'Stage'}])
    page.evaluate("""async () => {
        const app = window.app;
        app._assistantSelect({ids: [app.project.layers.at(-1).id], current: app.project.layers.at(-1).id});
        app.setLockOnSelected(true);
        await app._assistantSettled();
    }""")
    assert 'Title is locked' in a.refused('update_layers', layers=['Title'], text={'text': 'X'})
    assert 'Title is locked' in a.refused('delete_layers', layers=['Title'])
    assert listed(a, 'Title')['text'] == 'Stage' and listed(a, 'Title')['locked'] is True
    assert 'text or picture layer' in a.refused('update_layers', layers=['Roof'], set={'x': 1})

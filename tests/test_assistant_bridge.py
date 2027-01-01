"""An assistant's call, from /mcp to the open page and back (assistant_tools,
app-assistant.js): one undo step a call, all or nothing, a locked screen
never changed, the person asked in the app, and the page that is asked.
"""
import json
import os
import re

import pytest

import app as app_module
import assistant_finder
import assistant_link
import assistant_schema
import assistant_tools
import assistant_rig as rig
import test_assistant_fiber as fiber_tools
import test_assistant_paperwork as paper_tools
from conftest import open_app, wait_live

SRC = os.path.dirname(os.path.abspath(app_module.__file__))


# ── The registry ──────────────────────────────────────────────────────────

def test_every_area_is_two_files_with_the_same_tools():
    """src/assistant_areas/<area>.py says what a tool takes, and
    static/js/assistant-<area>.js does it: neither has one the other lacks."""
    areas = {}
    for t in assistant_tools.all_tools().values():
        areas.setdefault(t.area, []).append(t)
    js_dir = os.path.join(SRC, 'static', 'js')
    on_disk = {n[len('assistant-'):-3] for n in os.listdir(js_dir) if n.startswith('assistant-') and n.endswith('.js')}
    assert on_disk == set(areas)
    for area, tools in areas.items():
        assert re.fullmatch(r'[a-z0-9_]+', area)
        with open(os.path.join(js_dir, f'assistant-{area}.js'), encoding='utf-8') as fh:
            body = fh.read().replace('\r\n', '\n').split('\nexport const tools = {\n', 1)[1].split('\n};\n', 1)[0]
        has = set(re.findall(r'^    (?:async )?([a-z][a-z0-9_]*)(?:\(|:)', body, re.M))
        assert has == {t.name for t in tools if t.run is None and t.name != 'run_batch'}, area


def test_every_tool_is_well_made():
    names = [t.name for t in assistant_tools.all_tools().values()]
    assert len(names) == len(set(names)) and {'get_show', 'run_batch', 'set_screens_locked'} <= set(names)
    for t in assistant_tools.all_tools().values():
        listed = t.listed()
        assert re.fullmatch(r'[a-z][a-z0-9_]{2,60}', t.name)
        assert t.title and len(t.description) > 40, t.name
        assert assistant_schema.check_schema(t.input) == [], t.name
        assert t.input['additionalProperties'] is False, t.name
        assert listed['annotations']['readOnlyHint'] == (t.kind == 'read'), t.name
        assert ('dry_run' in t.input['properties']) == (t.kind == 'change'), t.name
        # displayed by clients: no long dashes, American spelling
        text = json.dumps(listed, ensure_ascii=False)
        assert not re.search('[–—]|colour|centre|grey|metres|cancelled', text), t.name


def test_the_list_is_short_and_says_every_field():
    """A program reads the whole list into every conversation. It is given
    the fields in few words (assistant_schema.brief), but each by its name."""
    def names(schema):
        for k, sub in (schema.get('properties') or {}).items():
            yield k
            yield from names(sub)
        yield from names(schema['items']) if 'items' in schema else ()

    def told(schema):
        return set(names(schema)) | set(re.findall(r'\w+', json.dumps(schema, ensure_ascii=False)))
    size = 0
    for t in assistant_tools.all_tools().values():
        short = t.listed()
        deep = {n for sub in t.input['properties'].values() if 'same_as' not in json.dumps(sub) for n in names(sub)}
        assert set(t.input['properties']) == set(short['inputSchema']['properties']), t.name
        assert deep <= told(short['inputSchema']), (t.name, deep - told(short['inputSchema']))
        assert short['inputSchema'].get('required') == t.input.get('required'), t.name
        for name in re.findall(r'"description": "(?:[^"]* )?([a-z]+_[a-z_]+)(?:, in [a-z ]+,)? has these fields', json.dumps(short)):
            assert assistant_tools.find(name), (t.name, name)
        size += len(json.dumps({k: short[k] for k in ('name', 'description', 'inputSchema')}, ensure_ascii=False,
                               separators=(',', ':')).encode())
    # About 4 bytes a token. Longer than this, cut words before adding any.
    assert size < 155000, size


def test_what_the_list_leaves_out_the_instructions_say():
    import assistant_guide
    for word in (*assistant_schema.WHERE['properties'], 'where', 'dry_run', 'cursor', 'limit', 'refused', 'step', 'its id'):
        assert word in assistant_guide.INSTRUCTIONS, word
    assert len(assistant_guide.INSTRUCTIONS) < 2000        # some programs cut them off there
    cables = assistant_tools.find('list_cables').input['properties']['kinds']['items']['enum']
    assert all(f'{k}:' in assistant_guide.GUIDE or f'{k} and' in assistant_guide.GUIDE for k in cables)


def test_only_one_tool_can_unlock():
    """No other tool has a word for it: no force, no unlock, no locked to
    set (a filter may ask for the locked ones)."""
    def names(schema, at=()):
        for k, sub in (schema.get('properties') or {}).items():
            yield at + (k,)
            yield from names(sub, at + (k,))
        if 'items' in schema:
            yield from names(schema['items'], at)
    for t in assistant_tools.all_tools().values():
        words = [p for p in names(t.input) if re.search('lock|force|override', p[-1]) and p[0] != 'where']
        assert words == ([('locked',)] if t.name == 'set_screens_locked' else []), t.name
    tool = assistant_tools.find('set_screens_locked')
    assert tool.destructive and not tool.batch
    assert 'ONLY when the person has asked' in tool.description
    import assistant_guide
    assert 'only when the person has asked' in assistant_guide.INSTRUCTIONS


SAY = {'type': 'object', 'additionalProperties': False, 'required': ['a'], 'properties': {
    'a': {'type': 'integer', 'minimum': 1, 'maximum': 9}, 'b': {'type': 'string', 'enum': ['x', 'y']},
    'c': {'type': 'array', 'items': {'type': 'string', 'minLength': 1}, 'minItems': 1, 'maxItems': 2},
    'd': {'type': ['string', 'integer']}, 'e': {'type': 'boolean'}}}


@pytest.mark.parametrize('sent,said', [
    ({'a': 1, 'b': 'x', 'c': ['k'], 'd': 4, 'e': False}, None),
    ({'a': 2.0}, None),
    ({}, 'a: missing; a whole number from 1 to 9 is needed.'),
    ({'a': 'two'}, 'a: "two" was sent; a whole number from 1 to 9 is allowed.'),
    ({'a': True}, 'a: true was sent; a whole number from 1 to 9 is allowed.'),
    ({'a': 10}, 'a: 10 was sent; a whole number from 1 to 9 is allowed.'),
    ({'a': 1, 'b': 'z'}, 'b: "z" was sent; one of x, y is allowed.'),
    ({'a': 1, 'c': []}, 'c: 0 items were sent; a list of 1 to 2 items is allowed.'),
    ({'a': 1, 'c': ['k', '']}, 'c[1]: "" was sent; text that is not empty is allowed.'),
    ({'a': 1, 'd': 1.5}, 'd: 1.5 was sent; text or a whole number is allowed.'),
    ({'a': 1, 'z': 1}, 'z: there is no such field; these are: a, b, c, d, e.'),
])
def test_what_is_wrong_is_said_in_words(sent, said):
    assert assistant_schema.problem(sent, SAY) == said


def test_a_tool_may_have_a_field_of_any_name():
    for make in (assistant_tools.read, assistant_tools.change, assistant_tools.act):
        tool = make('x', 'X', 'Y', 'name', name={'type': 'string'}, title={'type': 'string'}, description={'type': 'string'})
        assert tool.name == 'x' and {'name', 'title', 'description'} <= set(tool.input['properties'])
        assert tool.input['required'] == ['name']


def test_a_schema_that_would_not_be_checked_is_found():
    assert assistant_schema.check_schema({'type': 'string', 'pattern': 'x'}) == ['input: pattern is not checked']


# ── With the app open ─────────────────────────────────────────────────────

@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    out = rig.Assistant(e2e_server)
    yield out
    assistant_link.set_on(False)


@pytest.fixture(scope='module')
def page(pw_browser, e2e_server, a):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 900})
    p = context.new_page()
    open_app(p, e2e_server)
    yield p
    context.close()


@pytest.fixture()
def show(page):
    """Four screens: SL 1, SL 2, SR 1 and Roof, which is locked."""
    rig.reset()
    page.bring_to_front()
    return rig.make_screens(page, [
        {'name': 'SL 1', 'offset_x': 0, 'offset_y': 0},
        {'name': 'SL 2', 'offset_x': 600, 'offset_y': 0},
        {'name': 'SR 1', 'offset_x': 1200, 'offset_y': 0},
        {'name': 'Roof', 'offset_x': 0, 'offset_y': 500, 'locked': True, 'panelWatts': 300,
         'powerSocaDistro': {'1': 'd1'}},
    ], [{'id': 'd1', 'name': 'PD 1'}])


def names(page):
    return page.evaluate("() => window.app.project.layers.filter(l => (l.type || 'screen') === 'screen').map(l => l.name)")


def test_reading_the_show(page, a, show):
    got = a.call('get_show')
    assert got['screens'] == 4 and got['locked_screens'] == 1 and got['tab'] == 'pixel-map'
    listed = a.call('list_screens')
    assert listed['total'] == 4 and 'next_cursor' not in listed
    by = {s['name']: s for s in listed['screens']}
    assert (by['SL 2']['x'], by['SL 2']['width'], by['SL 2']['columns']) == (600, 512, 4)
    assert by['Roof']['locked'] is True and 'locked' not in by['SL 1']
    one = a.call('get_screen', screen='sl 1')
    assert one['id'] == show[0] and one['cabinet_width'] == 128 and one['power']['circuits'] >= 1
    assert rig.steps(page) == []


def test_a_long_list_comes_in_pages(page, a, show):
    first = a.call('list_screens', limit=3)
    assert len(first['screens']) == 3 and first['total'] == 4
    rest = a.call('list_screens', limit=3, cursor=first['next_cursor'])
    assert len(rest['screens']) == 1 and 'next_cursor' not in rest
    assert {s['id'] for s in first['screens'] + rest['screens']} == set(show)
    assert 'Leave it out' in a.refused('list_screens', cursor='x')


def test_the_where_filter(page, a, show):
    def found(**where):
        return sorted(s['name'] for s in a.call('list_screens', where=where)['screens'])
    assert found() == ['Roof', 'SL 1', 'SL 2', 'SR 1']
    assert found(name='SL *') == ['SL 1', 'SL 2']
    assert found(name='s?') == [] and found(name='roof') == ['Roof']
    assert found(locked=True) == ['Roof'] and found(name='S*', locked=False) == ['SL 1', 'SL 2', 'SR 1']
    canvas = a.call('get_show')['canvases'][0]
    assert len(found(canvas=canvas['name'])) == 4 and len(found(canvas=canvas['id'])) == 4
    assert 'There is no screen group called "X"' in a.refused('list_screens', where={'group': 'X'})
    page.evaluate("() => { window.app.project.layers[0].visible = false; }")
    assert found(visible=False) == ['SL 1']


def test_a_name_that_fits_none_or_several(page, a, show):
    page.evaluate("() => { window.app.project.layers[1].name = 'SL 1'; }")
    said = a.refused('get_screen', screen='SL 1')
    assert '2 are called "SL 1"' in said and str(show[0]) in said and str(show[1]) in said
    assert a.call('get_screen', screen=show[1])['id'] == show[1]
    assert a.call('get_screen', screen=str(show[1]))['id'] == show[1]
    assert 'There is no screen called "XX". There are: ' in a.refused('get_screen', screen='XX')


def test_a_bulk_change_is_one_named_step(page, a, show):
    page.evaluate("(id) => window.app._assistantSelect({ids: [id], current: id})", show[2])
    before = rig.show_json(page)
    got = a.call('update_screens', where={'name': 'S*'}, set={'columns': 6, 'panel_weight': 9.5, 'y': 40})
    assert got['changed'] == 3 and got['step'] == 'Assistant: Change 3 screens' and got['refused'] == []
    assert got['items'][0]['from_to']['columns'] == [4, 6]
    now = rig.show_json(page)
    assert [l['columns'] for l in now['page']] == [6, 6, 6, 4]
    assert [l['offset_y'] for l in now['page']] == [40, 40, 40, 500]
    assert [l['panel_weight'] for l in now['server']][:3] == [9.5] * 3
    assert [l['columns'] for l in now['server']] == [6, 6, 6, 4]
    assert rig.steps(page) == ['Assistant: Change 3 screens']
    # the person's own selection is back, their hand free
    assert page.evaluate("() => [[...window.app.selectedLayerIds], window.app.currentLayer.id]") == [[show[2]], show[2]]
    assert page.locator('#assistant-working').count() == 0
    page.evaluate("() => window.app.undo()")
    back = rig.show_json(page)
    for was, is_ in zip(before['server'], back['server']):
        assert {k: is_.get(k) for k in ('columns', 'offset_y', 'panel_weight', 'name')} \
            == {k: was.get(k) for k in ('columns', 'offset_y', 'panel_weight', 'name')}
    assert rig.steps(page) == []


def test_each_with_its_own_values(page, a, show):
    got = a.call('update_screens', updates=[
        {'screen': 'SL 1', 'name': 'Stage Left', 'x': 10}, {'screen': show[1], 'rows': 5, 'panel_name': 'P3'}])
    assert got['changed'] == 2
    now = rig.show_json(page)['server']
    assert (now[0]['name'], now[0]['offset_x'], now[1]['rows'], now[1]['panelModelName']) == ('Stage Left', 10, 5, 'P3')
    # the same again changes nothing, and makes no step
    again = a.call('update_screens', updates=[{'screen': 'Stage Left', 'x': 10}])
    assert again['changed'] == 0 and again['step'] is None and len(rig.steps(page)) == 1


def test_a_dry_run_changes_nothing(page, a, show):
    before = rig.show_json(page)
    got = a.call('update_screens', where={}, set={'columns': 9}, dry_run=True)
    assert got['changed'] == 3 and got['dry_run'] is True and got['step'] is None
    assert [r['name'] for r in got['refused']] == ['Roof']
    assert rig.show_json(page) == before and rig.steps(page) == []


def test_bad_arguments_name_the_field(page, a, show):
    assert a.refused('update_screens', screens=['SL 1'], set={'columns': 'six'}) \
        == 'set.columns: "six" was sent; a whole number from 1 to 1000 is allowed.'
    assert 'set.locked: there is no such field' in a.refused('update_screens', screens=['SL 1'], set={'locked': False})
    assert 'Send set' in a.refused('update_screens', screens=['SL 1'])


# ── Locks ─────────────────────────────────────────────────────────────────

# A call of each changing tool on a locked screen, "Roof". A tool added
# without one here fails the test below: every one of them must refuse.
ON_A_LOCKED_SCREEN = {
    'update_screens': {'screens': ['Roof'], 'set': {'columns': 7}},
    'set_cable_lengths': {'screens': ['Roof'], 'kinds': ['power_circuit', 'data', 'power_multi'], 'length': '77'},
    'update_processors': {'updates': [{'processor': 'FOH', 'name': 'X'}]},
    'remove_processors': {'processors': ['FOH']},
    'update_cards': {'updates': [{'card': 'FOH', 'mode': 'Copy'}]},
    'update_boxes': {'updates': [{'box': 'Deck', 'name': 'X'}]},
    'remove_cards_and_boxes': {'units': ['Deck']},
    'patch_ports': {'screens': ['Roof'], 'to': ['FOH']},
    'unplug_ports': {'on': ['FOH']},
    'update_ports': {'updates': [{'on': 'Deck', 'port': 1, 'name': 'X'}]},
    'set_screen_data': {'screens': ['Roof'], 'set': {'bit_depth': 10}},
    'draw_ports': {'drawings': [{'screen': 'Roof', 'custom': True, 'ports': [{'port': 1, 'cabinets': ['R1C1']}]}]},
    'redraw_ports_as_one': {'redraws': [{'screen': 'Roof', 'ports': [1, 2]}]},
    'set_data_look': {'screens': ['Roof'], 'set': {'line_width': 2}},
    'name_screen_ports': {'screens': ['Roof'], 'names': 'A#'},
    'clear_drawn_ports': {'screens': ['Roof'], 'to': 'empty', 'ports': [1]},
    'make_snakes': {'snakes': [{'ports': [{'on': 'Deck', 'ports': [1]}]}]},
    'update_snakes': {'updates': [{'snake': 'A', 'name': 'X'}]},
    'unsnake': {'snakes': ['A']},
    'update_distros': {'distros': ['PD 1'], 'set': {'rating_a': 100}},
    'delete_distros': {'distros': ['PD 1']},
    'balance_distros': {'distros': ['PD 1']},
    'plug_circuits': {'distro': 'PD 1', 'screens': ['Roof']},
    'unplug_circuits': {'distros': ['PD 1']},
    'update_multis': {'updates': [{'screen': 'Roof', 'multi': 1, 'name': 'Up'}]},
    'name_circuits': {'names': [{'screen': 'Roof', 'name': 'Up#'}]},
    'share_circuits': {'screens': ['Roof'], 'ways': 2},
    'draw_circuits': {'drawings': [{'screen': 'Roof', 'circuits': [{'circuit': 1, 'cabinets': ['R1C1']}]}]},
    'clear_circuits': {'screens': ['Roof'], 'to': 'empty'},
    'set_screen_power': {'screens': ['Roof'], 'set': {'voltage': 120}},
    'power_boxes': {'boxes': [{'box': 'XD1', 'screen': 'Roof', 'circuit': 1, 'at': 'end'}]},
    'unpower_boxes': {'screens': ['Roof']},
    'delete_canvases': {'canvases': ['c1']},
    'change_panel': {'screens': ['Roof'], 'panel': 'A|B'},
    'set_wall_size': {'screens': ['Roof'], 'width': 9, 'height': 9, 'unit': 'm'},
    'duplicate_screens': {'screens': ['Roof']},
    'delete_screens': {'screens': ['Roof']},
    'set_cabinets': {'screens': ['Roof'], 'areas': [{}], 'hidden': True},
    'arrange_screens': {'screens': ['Roof'], 'move': {'x': 1}},
    'turn_screens': {'screens': ['Roof'], 'set': {'turn': 90}},
    'order_screens': {'screens': ['Roof'], 'place': 'bottom'},
    'set_screens_visible': {'screens': ['Roof'], 'visible': False},
    'move_screens_to_canvas': {'screens': ['Roof'], 'canvas': 'c1'},
    'make_groups': {'groups': [{'screens': ['Roof', 'SL 1']}]},
    'update_groups': {'updates': [{'group': 'Any', 'add': ['Roof']}]},
    'ungroup': {'screens': ['Roof']},
    'set_looks': {'screens': ['Roof'], 'fill': {'color1': '#101010'}},
    'place_labels': {'screens': ['Roof'], 'tab': 'data', 'x': 9},
    'reset_show_look': {'screens': ['Roof']},
    'set_curves': {'screens': ['Roof'], 'on': True},
    'set_angles': {'screen': 'Roof', 'angles': [{'after_panel': 1, 'degrees': 5}]},
    'set_corners': {'screen': 'Roof', 'corners': [{'at': 2.5, 'turn': 'interior'}]},
    'set_lock_positions': {'screens': ['Roof'], 'degrees': [5]},
    'place_in_3d': {'screens': ['Roof'], 'set': {'yaw': 10}},
    'set_header_footer': {'screens': ['Roof'], 'bars': 'auto'},
    'apply_palette': {'screens': ['Roof'], 'quick': 1},
    'mark_modules': {'screen': 'Roof', 'mark': 'x', 'modules': [{'column': 1, 'row': 1}]},
    'set_modules': {'screens': ['Roof'], 'across': 2},
    'clear_marks': {'screens': ['Roof']},
    'lay_bars': {'screen': 'Roof', 'bars': [{'from_panel': 1, 'size': 2}]},
    'put_screens_on_beach': {'screens': ['Roof'], 'beach': None},
}
# These reach no screen that is there: hardware, services, canvases, texts,
# notes and beaches that are new or listed, and nothing a screen sits on (the
# locked text, picture and beach are in test_assistant_layers.py and _beaches).
ON_NO_SCREEN = {
    'add_processors', 'add_cards', 'add_distro', 'add_service',
    'update_services', 'delete_services', 'order_distros', 'add_canvases',
    'update_canvases', 'order_canvases', 'duplicate_canvas',
    'create_screens', 'add_text', 'update_layers', 'duplicate_layers',
    'delete_layers', 'set_beaches', 'edit_notes',
}
# Refused only where the new box takes over a port a locked screen is on:
# test_assistant_processors.py, test_hardware_that_feeds_a_locked_screen.
TESTED_THERE = {'add_boxes'}
# It is the one way a lock may change; its own tests are below.
LOCKS = {'set_screens_locked', 'run_batch'}


def plugged_into_the_roof(page, roof):
    """Roof on port 1 of "Deck", a box on processor "FOH", on snake "A". It
    is locked once that is done: what feeds a locked screen does not change."""
    lock = """([id, locked]) => fetch(`/api/layer/${id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({locked})}).then(async () => { window.app.project = await fetch('/api/project').then(r => r.json()); })"""
    page.evaluate(lock, [roof, False])
    rig.plug_in(page, 'novastar-vx1000', 'FOH', [roof])
    page.evaluate("""async () => {
        const app = window.app;
        const proc = app._processorsResolved[0], card = proc.slots[0].card;
        const send = (url, body) => fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
        await send(`/api/processors/${proc.id}/cards/${card.id}/cvts`, {deviceId: 'novastar-cvt10', name: 'Deck'});
        await app.refreshProcessors(); await app.refreshPortAssignment();
        const box = app._processorsResolved[0].slots[0].card.cvts[0];
        await send('/api/snakes', {name: 'A', members: [{kind: 'cvt', id: box.id, socket: 1}]});
        app.project = await fetch('/api/project').then(r => r.json());
        await app.refreshProcessors(); await app.refreshPortAssignment();
        await app._assistantSettled();
    }""")
    page.evaluate(lock, [roof, True])
    page.evaluate("async () => { await window.app._assistantSettled(); window.app.resetHistory('Initial State'); }")


def test_every_changing_tool_refuses_a_locked_screen(page, a, show):
    changing = {t.name for t in assistant_tools.all_tools().values() if t.kind == 'change'}
    # (the fiber's need fiber: test_assistant_fiber.py has them refused)
    fiber = set(fiber_tools.ON_A_LOCKED_SCREEN) | fiber_tools.ON_NO_SCREEN | fiber_tools.TESTED_HERE
    elsewhere = fiber | paper_tools.ON_NO_SCREEN | ON_NO_SCREEN | TESTED_THERE
    assert changing - LOCKS - elsewhere == set(ON_A_LOCKED_SCREEN)
    plugged_into_the_roof(page, show[3])
    before = rig.show_json(page)
    for name, args in ON_A_LOCKED_SCREEN.items():
        by = assistant_finder.run_with(assistant_tools.find(name))
        for said in (a.refused(name, **args), a.refused('run_batch', calls=[{'tool': name, 'arguments': args}]),
                     a.refused(by, tool=name, arguments=args)):
            assert re.search(r'Roof is locked\.', said), (name, said)
            assert 'Nothing was changed' in said and 'only if they ask' in said, (name, said)
    assert rig.show_json(page) == before and rig.steps(page) == []


def test_a_filter_leaves_the_locked_ones_out_and_says_so(page, a, show):
    got = a.call('update_screens', where={}, set={'rows': 8})
    assert got['changed'] == 3
    assert got['refused'] == [{'id': show[3], 'name': 'Roof', 'why': 'locked'}]
    assert [l['rows'] for l in rig.show_json(page)['server']] == [8, 8, 8, 3]


def test_unlocking_is_a_step_of_its_own_and_then_the_change_works(page, a, show):
    got = a.call('set_screens_locked', screens=['Roof'], locked=False)
    assert got['changed'] == 1 and got['step'] == 'Assistant: Unlock Roof'
    assert not rig.show_json(page)['server'][3]['locked']
    assert a.call('update_screens', screens=['Roof'], set={'columns': 7})['changed'] == 1
    # it stays as it was left
    assert not rig.show_json(page)['server'][3]['locked']
    assert a.call('set_screens_locked', screens=['Roof'], locked=True)['step'] == 'Assistant: Lock Roof'
    assert rig.show_json(page)['server'][3]['locked'] is True
    assert rig.steps(page) == ['Assistant: Unlock Roof', 'Assistant: Change Roof', 'Assistant: Lock Roof']


def test_a_batch_cannot_unlock(page, a, show):
    said = a.refused('run_batch', calls=[
        {'tool': 'set_screens_locked', 'arguments': {'screens': ['Roof'], 'locked': False}},
        {'tool': 'update_screens', 'arguments': {'screens': ['Roof'], 'set': {'columns': 7}}}])
    assert 'calls[0].tool: set_screens_locked cannot be part of a batch' in said
    assert rig.show_json(page)['server'][3]['locked'] is True and rig.steps(page) == []


def test_undo_and_redo_never_unlock(page, a, show):
    a.call('set_screens_locked', screens=['SL 1'], locked=True)
    said = a.refused('undo')
    assert 'would unlock SL 1' in said
    assert rig.show_json(page)['server'][0]['locked'] is True
    page.evaluate("() => window.app.undo()")            # a person may
    a.call('set_screens_locked', screens=['Roof'], locked=False)
    a.call('undo')
    assert 'would unlock Roof' in a.refused('redo')


def test_a_locked_screen_that_changed_all_the_same_is_put_back(page, a, show):
    """The guard under every tool: an action that writes a locked screen with
    no refusal of its own."""
    before = rig.show_json(page)
    said = page.evaluate("""async () => {
        const app = window.app;
        const roof = app.project.layers.find(l => l.name === 'Roof');
        try {
            await app._assistantOneStep(async (check) => {
                app.project.layers[0].columns = 9; app.updateLayers([app.project.layers[0]], true, 'x');
                roof.panel_weight = 77; app._putLayer(roof.id, {panel_weight: 77}); app.saveState('y');
                await check();
                return 'z';
            });
        } catch (e) { return e.message; }
        return null;
    }""")
    assert said and said.startswith('Roof is locked, and this would change it.')
    assert rig.show_json(page)['server'] == before['server'] and rig.steps(page) == []


# ── All or nothing ────────────────────────────────────────────────────────

def test_a_batch_is_one_step(page, a, show):
    got = a.call('run_batch', name='Tidy up', calls=[
        {'tool': 'update_screens', 'arguments': {'updates': [{'screen': 'SL 1', 'name': 'A'}]}},
        # by the name the step before gave it
        {'tool': 'update_screens', 'arguments': {'screens': ['A'], 'set': {'columns': 5}}},
        {'tool': 'get_screen', 'arguments': {'screen': 'A'}},
    ])
    assert got['step'] == 'Assistant: Tidy up' and got['changed'] == 2
    assert got['items'][2]['answer']['columns'] == 5
    assert rig.steps(page) == ['Assistant: Tidy up']
    assert a.call('undo')['undone'] == ['Assistant: Tidy up']
    now = rig.show_json(page)['server'][0]
    assert (now['name'], now['columns']) == ('SL 1', 4)
    assert a.call('redo')['redone'] == ['Assistant: Tidy up']
    assert rig.show_json(page)['server'][0]['name'] == 'A'


def test_a_batch_that_fails_part_way_changes_nothing(page, a, show):
    page.evaluate("() => { const l = window.app.project.layers[2]; l.name = 'Mine'; window.app._putLayer(l.id, {name: 'Mine'}); window.app.saveState('Rename Layer'); }")
    before = rig.show_json(page)
    said = a.refused('run_batch', calls=[
        {'tool': 'update_screens', 'arguments': {'where': {'name': 'SL *'}, 'set': {'columns': 5}}},
        {'tool': 'update_screens', 'arguments': {'updates': [{'screen': 'SL 1', 'name': 'B'}]}},
        {'tool': 'update_screens', 'arguments': {'screens': ['No Such'], 'set': {'rows': 2}}},
    ])
    assert said.startswith('calls[2] (update_screens): There is no screen called "No Such"')
    assert rig.show_json(page) == before
    assert rig.steps(page) == ['Rename Layer']
    # and the person's undo still takes back their own step
    page.evaluate("() => window.app.undo()")
    assert names(page)[2] == 'SR 1'


def test_a_batch_that_fails_keeps_the_steps_that_were_undone(page, a, show):
    a.call('update_screens', screens=['SL 1'], set={'columns': 5})
    a.call('undo')
    a.refused('run_batch', calls=[
        {'tool': 'update_screens', 'arguments': {'screens': ['SL 2'], 'set': {'columns': 5}}},
        {'tool': 'update_screens', 'arguments': {'screens': ['No Such'], 'set': {'rows': 2}}}])
    assert a.call('redo')['redone'] == ['Assistant: Change SL 1']
    assert [l['columns'] for l in rig.show_json(page)['server']] == [5, 4, 4, 4]


def test_a_batch_takes_only_what_an_undo_takes_back(a, page, show):
    for tool in ('undo', 'save_show', 'run_batch'):
        args = {'calls': [{'tool': 'get_show'}]} if tool == 'run_batch' else {}
        assert 'cannot be part of a batch' in a.refused('run_batch', calls=[{'tool': tool, 'arguments': args}])
    assert 'there is no tool called nothing' in a.refused('run_batch', calls=[{'tool': 'nothing'}])
    assert 'calls[0] (get_screen): screen: missing' in a.refused('run_batch', calls=[{'tool': 'get_screen'}])


def test_what_the_app_refuses_on_screen_is_the_tool_s_error(page, a, show):
    """A refusal an action says in a toast ends the change and undoes it."""
    before = rig.show_json(page)
    page.evaluate("""() => {
        const app = window.app;
        app.__was = app.updateLayerFromInputs;
        app.updateLayerFromInputs = function () { this.__was(); this._toast('That is too big for the canvas.', true); };
    }""")
    try:
        said = a.refused('update_screens', screens=['SL 1'], set={'columns': 40})
    finally:
        page.evaluate("() => { delete window.app.updateLayerFromInputs; }")
    assert said == 'That is too big for the canvas. Nothing was changed.'
    assert rig.show_json(page) == before and rig.steps(page) == []


def test_a_full_history_keeps_its_length(page, a, show):
    page.evaluate("""() => { const app = window.app;
        for (let i = 0; i < 60; i++) { app.project.name = `n${i}`; app.saveState(`s${i}`); } }""")
    got = a.call('update_screens', screens=['SL 1', 'SL 2'], set={'columns': 5, 'x': 3})
    assert got['changed'] == 2
    assert page.evaluate("() => [window.app.history.length, window.app.historyIndex]") == [50, 49]
    assert rig.steps(page)[-2:] == ['s59', 'Assistant: Change 2 screens']


# ── The person ────────────────────────────────────────────────────────────

def test_somebody_typing_is_not_fought(page, a, show):
    page.evaluate("(id) => window.app._assistantSelect({ids: [id], current: id})", show[0])
    page.click('#screen-columns')
    page.keyboard.type('1')
    later = a.start('update_screens', screens=['SL 2'], set={'rows': 6})
    for _ in range(100):            # a hand that keeps typing past the wait
        if later.done():
            break
        page.keyboard.press('ArrowLeft')
        page.wait_for_timeout(100)
    out = later.result(30)
    assert out['isError'] and 'The person is typing' in out['content'][0]['text']
    assert rig.show_json(page)['page'][1]['rows'] == 3
    page.keyboard.press('Escape')
    page.evaluate("() => document.activeElement.blur()")


def test_a_drag_ends_before_the_change(page, a, show):
    box = page.locator('#main-canvas, canvas').first.bounding_box()
    page.mouse.move(box['x'] + 300, box['y'] + box['height'] - 20)
    page.mouse.down()
    later = a.start('update_screens', screens=['SL 2'], set={'rows': 6})
    page.wait_for_timeout(700)
    assert not later.done()
    page.mouse.up()
    assert not later.result(30)['isError']
    assert rig.show_json(page)['server'][1]['rows'] == 6


def held(page):
    """The shield over the page, up while a change runs."""
    return page.locator('#assistant-working')


def test_the_person_s_hand_is_held_off_while_it_runs(page, a, show):
    page.evaluate("""() => { const app = window.app;
        app.__settled = app._assistantSettled; app.__n = 0;
        app._assistantSettled = async function () { if (document.getElementById('assistant-working') && !this.__n++) {
            await new Promise(r => { window.__go = r; }); } return this.__settled(); }; }""")
    try:
        later = a.start('update_screens', screens=['SL 2'], set={'rows': 6})
        held(page).wait_for(state='attached')
        before = page.evaluate("() => window.app.historyIndex")
        page.keyboard.press('Control+z')
        page.mouse.click(400, 400)
        assert page.evaluate("() => window.app.historyIndex") == before
        page.wait_for_function("() => !!window.__go")
        page.evaluate("() => window.__go()")
        assert not later.result(30)['isError']
    finally:
        page.evaluate("() => { delete window.app._assistantSettled; }")
    page.keyboard.press('Control+z')
    page.wait_for_function("() => window.app.historyIndex === 0")


# ── Asked in the app ──────────────────────────────────────────────────────

ASK = '#assistant-ask'


@pytest.fixture()
def saved(page, show, tmp_path):
    """The show has a file of its own."""
    import show_file
    path = tmp_path / 'Test Show.json'
    path.write_text('old', encoding='utf-8')
    show_file.note_saved(json.loads(json.dumps(app_module.current_project)), str(path))
    yield path
    show_file.note_saved(json.loads(json.dumps(app_module.current_project)), None)


def text_of(result):
    return result['content'][0]['text']


def test_do_not_allow(page, a, saved):
    later = a.start('save_show')
    page.locator(ASK).wait_for()
    assert str(saved) in page.locator(ASK).inner_text()
    page.keyboard.press('Enter')            # on Do not allow, where the focus is
    out = later.result(30)
    assert out['isError'] and 'did not allow it' in text_of(out)
    assert saved.read_text(encoding='utf-8') == 'old'


def test_allow_once(page, a, saved):
    a.call('update_screens', screens=['SL 1'], set={'columns': 9})
    for _ in range(2):                      # asked again the next time
        later = a.start('save_show')
        page.locator(f'{ASK} button', has_text='Allow').last.click()
        assert not later.result(30)['isError']
    got = json.loads(saved.read_text(encoding='utf-8'))
    assert [l['columns'] for l in got['layers']][0] == 9
    page.wait_for_function("() => !window.app.projectHasUnsavedChanges()")
    assert a.call('get_show')['unsaved_changes'] is False


def test_allow_until_i_quit(page, a, saved):
    later = a.start('save_show')
    page.get_by_role('button', name='Allow until I quit').click()
    assert not later.result(30)['isError']
    assert assistant_link.allowed() == ['save']
    assert a.call('save_show')['file'] == str(saved)
    assert page.locator(ASK).count() == 0
    # turned off and on again, it asks again
    assistant_link.set_on(False)
    assistant_link.set_on(True)
    later = a.start('save_show')
    page.locator(ASK).wait_for()
    page.keyboard.press('Escape')
    assert 'did not allow it' in text_of(later.result(30))


def test_no_answer_is_no(page, a, saved):
    page.evaluate("""() => { const app = window.app;
        app.appAsk = function (o) { return Object.getPrototypeOf(this).appAsk.call(this, {...o, timeout: o.timeout / 100}); }; }""")
    try:
        said = a.refused('save_show')
    finally:
        page.evaluate("() => { delete window.app.appAsk; }")
    assert 'did not answer within a minute' in said
    assert page.locator(ASK).count() == 0 and saved.read_text(encoding='utf-8') == 'old'


def test_a_show_with_no_file_is_not_saved(page, a, show):
    import show_file
    show_file.note_saved(json.loads(json.dumps(app_module.current_project)), None)
    assert 'has no file yet' in a.refused('save_show')


def test_only_the_show_s_own_file_is_written(client, tmp_path):
    other = tmp_path / 'other.json'
    for body in ({'path': str(other)}, {'path': None}, {}):
        res = client.post('/api/assistant/show-file', json=body)
        assert res.status_code == 409
    assert not other.exists()


# ── Which page ────────────────────────────────────────────────────────────

def test_the_page_in_front_is_the_one_asked(page, pw_browser, e2e_server, a, show):
    context = pw_browser.new_context()
    other = context.new_page()
    try:
        open_app(other, e2e_server)
        other.evaluate("() => { window.__mine = 'other'; window.dispatchEvent(new Event('focus')); }")
        spy = """() => { const app = window.app; window.__asked = 0; const was = app._assistantRun;
            app._assistantRun = function (c) { window.__asked++; return was.call(this, c); }; }"""
        page.evaluate(spy)
        other.evaluate(spy)
        wait_live(0.3)
        a.call('update_screens', screens=['SL 1'], set={'columns': 5})
        assert (page.evaluate('() => window.__asked'), other.evaluate('() => window.__asked')) == (0, 1)
        page.evaluate("() => window.dispatchEvent(new Event('focus'))")
        wait_live(0.3)
        a.call('update_screens', screens=['SL 1'], set={'columns': 6})
        assert (page.evaluate('() => window.__asked'), other.evaluate('() => window.__asked')) == (1, 1)
        other.wait_for_function("() => window.app.project.layers[0].columns === 6")
    finally:
        page.evaluate("() => { delete window.app._assistantRun; }")
        context.close()
    wait_live(0.3)
    assert a.call('get_show')['screens'] == 4


def test_a_page_reloaded_before_it_answers(page, e2e_server, a, show, monkeypatch):
    monkeypatch.setattr(assistant_tools, 'GONE_S', 1.0)
    page.evaluate("() => { window.app._assistantRun = () => new Promise(() => {}); }")
    later = a.start('get_show')
    page.wait_for_function("() => window.app._assistantCalls.size === 1")
    open_app(page)
    out = later.result(20)
    assert out['isError'] and 'closed or reloaded' in text_of(out)
    assert a.call('get_show')['screens'] == 4


def test_a_page_that_never_answers_is_given_up_on(page, a, show, monkeypatch):
    tool = assistant_tools.find('get_show')
    monkeypatch.setattr(tool, 'seconds', 1.0)
    page.evaluate("() => { window.app._assistantRun = () => new Promise(() => {}); }")
    try:
        assert 'did not answer in time' in a.refused('get_show')
        page.wait_for_function("() => [...window.app._assistantCalls.values()].every(c => c.dropped)")
    finally:
        open_app(page)


def test_a_guide_holds_the_show(page, a, show):
    page.evaluate("() => { window.app._guidePage = 'somebody else'; }")
    try:
        assert 'A guide is running' in a.refused('get_show')
    finally:
        page.evaluate("() => { window.app._guidePage = null; }")


def test_no_page_open(client, monkeypatch):
    monkeypatch.setattr(assistant_tools, '_pages', {})
    out = assistant_tools.call('get_show', {})
    assert out['isError'] and 'its page is not open' in text_of(out)


def test_a_page_on_another_computer_is_never_asked(monkeypatch):
    monkeypatch.setattr(assistant_tools, '_pages', {})
    import routes_mcp
    monkeypatch.setattr(routes_mcp, '_is_same_machine', lambda addr: False)
    sio = app_module.socketio.test_client(app_module.app)
    sio.emit('assistant_page', {'page': 'p', 'run': 'r', 'front': True})
    assert assistant_tools._pages == {}
    monkeypatch.setattr(routes_mcp, '_is_same_machine', lambda addr: True)
    sio.emit('assistant_page', {'page': 'p', 'run': 'r', 'front': True})
    assert list(assistant_tools._pages) == ['p']
    sio.disconnect()
    assert assistant_tools._pages == {}


def test_only_the_page_that_was_asked_can_answer():
    assistant_tools._calls['c1'] = {'page': 'p', 'run': 'r', 'sid': 's', 'answer': None, 'gone': None, 'until': 0}
    try:
        assert not assistant_tools.page_answered('q', 'c1', {'result': {}})
        assert not assistant_tools.page_answered('p', 'c2', {'result': {}})
        assert assistant_tools.page_answered('p', 'c1', {'result': {'a': 1}})
        assert not assistant_tools.page_answered('p', 'c1', {'result': {'a': 2}})
    finally:
        assistant_tools._calls.clear()


def test_too_many_calls_in_a_minute(monkeypatch):
    monkeypatch.setattr(assistant_tools, 'CALLS_A_MINUTE', 2)
    monkeypatch.setattr(assistant_tools, '_minute', [])
    said = [text_of(assistant_tools.call('get_screen', {})) for _ in range(3)]
    assert 'missing' in said[0] and 'missing' in said[1] and 'More than 2 calls in a minute' in said[2]

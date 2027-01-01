"""The assistant's tools for the processors, their cards and breakout boxes
(assistant-processors.js, assistant-cards.js, hardware-tree.js)."""
import re

import pytest

import assistant_link
import assistant_rig as rig
from conftest import open_app


@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    yield rig.Assistant(e2e_server)
    assistant_link.set_on(False)


@pytest.fixture(scope='module')
def page(pw_browser, e2e_server, a):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 900})
    p = context.new_page()
    p.errors = []
    p.on('pageerror', lambda e: p.errors.append(str(e)))
    open_app(p, e2e_server)
    yield p
    assert p.errors == []
    context.close()

ASK = '#assistant-ask'
HELIOS, RS12 = 'megapixel-helios-8k', 'megapixel-rs12'


@pytest.fixture()
def wall(page):
    """Two screens of several ports each, and nothing to plug them into."""
    rig.reset()
    page.bring_to_front()
    return rig.make_screens(page, [
        {'name': 'SL 1', 'columns': 12, 'rows': 6, 'processorType': 'novastar-armor'}, {'name': 'SR 1', 'columns': 12, 'rows': 6, 'offset_x': 1600}])


def yes(page, a, name, **args):
    """A call the person is asked about, and allows. (answer, question)"""
    later = a.start(name, **args)
    page.locator(ASK).wait_for()
    said = page.locator(ASK).inner_text()
    page.locator(f'{ASK} button', has_text='Allow').last.click()
    out = later.result(60)
    assert not out['isError'], out
    return out['structuredContent'], said


def one(a, name):
    return a.call('list_processors', processors=[name])['processors'][0]


def undone(page, a, before, steps=0):
    """The last call was one step, and undo takes all of it back."""
    assert len(rig.steps(page)) == steps + 1
    a.call('undo')
    assert rig.hardware(page) == before


def test_the_catalog(page, a, wall):
    everything = a.call('find_hardware', limit=200)
    assert everything['total'] > 60 and {m['kind'] for m in everything['models']} == {'processor', 'card', 'box'}
    vx = a.call('find_hardware', search='novastar vx1000 pro', kind='processor')['models']
    assert [m['name'] for m in vx] == ['VX1000 Pro']
    assert vx[0]['modes'] == [{'mode': 'Copy', 'ports': 10}, {'mode': 'Backup', 'ports': 10}] and vx[0]['box_outputs'] == 2
    a.call('add_processors', add=[{'model': 'H5', 'name': 'MAIN'}, {'model': 'MX40 Pro', 'name': 'MX'}])
    cards = a.call('find_hardware', fits='MAIN')['models']
    assert {m['kind'] for m in cards} == {'card'} and 'H_20xRJ45' in [m['name'] for m in cards]
    boxes = a.call('find_hardware', fits='MX', search='cvt')['models']
    assert {m['kind'] for m in boxes} == {'box'} and boxes
    legacy = a.call('find_hardware', kind='processor', for_this_show=True, limit=200)['models']
    assert legacy and not any('MX' in m['name'] for m in legacy)


def test_processors_are_added_with_their_cards(page, a, wall):
    before = rig.hardware(page)
    add = [{'model': 'novastar-h5', 'name': 'MAIN', 'cards': ['H_20xRJ45', 'H_4xfiber']}, {'model': 'VX1000'}]
    dry = a.call('add_processors', add=add, dry_run=True)
    assert dry['dry_run'] and rig.hardware(page) == before and rig.steps(page) == []
    got = a.call('add_processors', add=add)
    assert got['changed'] == 2 and got['step'] == 'Assistant: Add 2 processors'
    main = one(a, 'main')
    assert main['id'] == got['items'][0]['id'] and main['model'] == 'H5'
    assert [(c['model'], c['slot']) for c in main['cards']] == [('H_20xRJ45', 1), ('H_4xfiber', 2)] and main['empty_slots'] == [3]
    assert main['cards'][0]['ports'] == {'used': 0, 'of': 20} and main['cards'][1]['box_outputs_free'] == 4
    vx = one(a, got['items'][1]['id'])
    assert 'slot' not in vx['cards'][0] and vx['cards'][0]['mode'] == 'Backup'
    assert [p['name'] for p in rig.hardware(page)['processors']][0] == 'MAIN'
    undone(page, a, before)
    assert 'no model called "VX9000"' in a.refused('add_processors', add=[{'model': 'VX9000'}])
    assert 'has 3 slots, and 4 cards' in a.refused('add_processors', add=[{'model': 'H5', 'cards': ['H_20xRJ45'] * 4}])
    assert rig.hardware(page) == before


def test_processors_are_changed(page, a, wall):
    a.call('add_processors', add=[{'model': 'VX1000', 'name': 'ONE'}, {'model': 'VX1000', 'name': 'TWO'}, {'model': 'SX40', 'name': 'SX'}])
    a.call('patch_ports', screens=['SL 1'], to=['ONE'])
    before = rig.hardware(page)
    n = len(rig.steps(page))
    change = [{'processor': 'ONE', 'name': 'FOH', 'ip': '10.0.0.10', 'network_note': 'VLAN 20', 'position': 3, 'model': 'VX1000 Pro'},
              {'processor': 'two', 'backup_processor': {'name': 'TWO B', 'ip': '10.0.0.11'}, 'redundancy': 'port'},
              {'processor': 'SX', 'redundancy': 'on', 'backup_pairs': ['A']}]
    got = a.call('update_processors', updates=change, network_for_all={'subnet': '255.255.255.0'})
    assert got['changed'] == 4 and got['items'][0]['from_to']['name'] == ['ONE', 'FOH']
    now = a.call('list_processors')
    assert [p['name'] for p in now['processors']] == ['TWO', 'SX', 'FOH'] and now['network_for_all'] == {'subnet': '255.255.255.0'}
    two, sx, foh = now['processors']
    assert foh['model'] == 'VX1000 Pro' and foh['ip'] == '10.0.0.10' and foh['network_note'] == 'VLAN 20'
    assert foh['cards'][0]['ports']['used'] > 1                     # a new model keeps what is plugged in
    assert two['backup_processor']['name'] == 'TWO B' and two['backup_processor']['ip'] == '10.0.0.11' and two['redundancy'] == 'port'
    assert sx['redundancy'] == 'on' and sx['backup_pairs'] == ['A']
    undone(page, a, before, n)
    # the same again changes nothing
    assert a.call('update_processors', updates=[{'processor': 'ONE', 'name': 'ONE', 'position': 1}])['changed'] == 0


def test_what_a_processor_will_not_take(page, a, wall):
    a.call('add_processors', add=[{'model': 'VX1000', 'name': 'ONE'}, {'model': 'H5', 'name': 'MAIN'}, {'model': 'MSD300', 'name': 'TWO'}])
    before = rig.hardware(page)
    def no(**u):
        return a.refused('update_processors', updates=[{'processor': 'ONE', **u}])
    assert 'ip: "10.0.0.999" was sent' in no(ip='10.0.0.999')
    assert 'ONE takes off, on, port' in no(redundancy='card')
    assert 'has no pairs to pick' in no(backup_pairs=['A'])
    assert 'no model called "H5" this can become' in no(model='H5')
    a.call('patch_ports', screens=['SL 1'], to=['ONE'])
    assert 'cannot become MX20. The app says: NovaStar (Legacy) screens on it.' in no(model='MX20')
    before = rig.hardware(page)
    assert 'no processor called "nope"' in a.refused('update_processors', updates=[{'processor': 'nope', 'name': 'x'}])
    assert 'Send updates' in a.refused('update_processors')
    assert rig.hardware(page) == before


def test_removing_a_processor_asks_the_person(page, a, wall):
    a.call('add_processors', add=[{'model': 'VX1000', 'name': 'ONE'}])
    a.call('patch_ports', screens=['SL 1'], to=['ONE'])
    before = rig.hardware(page)
    later = a.start('remove_processors', processors=['ONE'])
    page.locator(ASK).wait_for()
    assert 'Remove ONE from the show?' in page.locator(ASK).inner_text()
    page.keyboard.press('Enter')            # on Do not allow, where the focus is
    assert later.result(60)['isError'] and rig.hardware(page) == before
    got, said = yes(page, a, 'remove_processors', processors=['ONE'])
    assert got['changed'] == 1 and rig.hardware(page) == {'processors': [], 'pins': [], 'snakes': []}
    a.call('undo')
    assert rig.hardware(page) == before


def test_cards_and_boxes(page, a, wall):
    a.call('add_processors', add=[{'model': 'H5', 'name': 'MAIN'}])
    before = rig.hardware(page)
    n = len(rig.steps(page))
    got = a.call('add_cards', add=[{'processor': 'MAIN', 'model': 'H_20xRJ45', 'slot': 2, 'name': 'COPPER'},
                                   {'processor': 'MAIN', 'model': 'H_4xfiber', 'name': 'FIBER'}])
    assert [(i['slot'], i['name']) for i in got['items']] == [(2, 'MAIN COPPER'), (1, 'MAIN FIBER')]
    undone(page, a, before, n)
    a.call('redo')
    assert 'has a card already' in a.refused('add_cards', add=[{'processor': 'MAIN', 'model': 'H_20xRJ45', 'slot': 2}])
    boxes = a.call('add_boxes', add=[{'on': 'FIBER', 'model': 'CVT10-S', 'name': 'SL', 'count': 1}, {'on': 'FIBER', 'model': 'CVT10-S', 'name': 'SR'}])
    assert [b['name'] for b in boxes['items']] == ['SL', 'SR']
    fiber = one(a, 'MAIN')['cards'][0]
    assert [b['name'] for b in fiber['boxes']] == ['SL', 'SR'] and fiber['box_outputs_free'] == 2
    assert 'no output for a breakout box' in a.refused('add_boxes', add=[{'on': 'COPPER', 'model': 'CVT10-S'}])
    assert 'that fits MAIN FIBER' in a.refused('add_boxes', add=[{'on': 'FIBER', 'model': 'XD'}])
    # names, models, modes
    a.call('update_boxes', updates=[{'box': 'SL', 'name': 'DECK', 'port_names': '{name}-#'}, {'box': 'SR', 'model': 'CVT10 Pro-S'}])
    fiber = one(a, 'MAIN')['cards'][0]
    assert [(b['name'], b['model']) for b in fiber['boxes']] == [('DECK', 'CVT10-S'), ('SR', 'CVT10 Pro-S')]
    a.call('update_cards', updates=[{'card': 'FIBER', 'mode': 'backup'}, {'card': 'COPPER', 'name': 'CU', 'port_names': 'CU#'}])
    cards = one(a, 'MAIN')['cards']
    assert cards[0]['mode'] == 'Backup' and cards[1]['name'] == 'MAIN CU'
    assert a.call('list_ports', on=['CU'], limit=1)['ports'][0]['name'] == 'CU1'
    assert 'takes Independent, Copy, Backup' in a.refused('update_cards', updates=[{'card': 'FIBER', 'mode': 'fast'}])
    # a new card in the slot, and taking things out, ask first
    a.call('patch_ports', screens=['SL 1'], to=['CU'])
    before = rig.hardware(page)
    got, said = yes(page, a, 'update_cards', updates=[{'card': 'CU', 'model': 'H_16xRJ45+2xfiber'}])
    assert 'Remove MAIN CU' in said and one(a, 'MAIN')['cards'][1]['model'] == 'H_16xRJ45+2xfiber' and not rig.hardware(page)['pins']
    a.call('undo')
    assert rig.hardware(page) == before
    got, said = yes(page, a, 'remove_cards_and_boxes', units=['CU', 'DECK'])
    assert got['changed'] == 2 and 'MAIN CU and DECK' in said
    assert [c['name'] for c in one(a, 'MAIN')['cards']] == ['MAIN FIBER'] and len(one(a, 'MAIN')['cards'][0]['boxes']) == 1


def test_a_box_on_a_copy_output_has_to_say_what_it_does(page, a, wall):
    a.call('add_processors', add=[{'model': 'MX40 Pro', 'name': 'MX'}])
    a.call('update_cards', updates=[{'card': 'MX', 'mode': '20-port mode'}])
    said = a.refused('add_boxes', add=[{'on': 'MX', 'model': 'CVT10-S'}])
    assert 'brings a second one' in said and 'copy_role "backup" or "mirror"' in said
    got = a.call('add_boxes', add=[{'on': 'MX', 'model': 'CVT10-S', 'copy_role': 'mirror', 'name': 'DECK'}])
    copy = got['items'][0]['backup_box']['id']
    def role():
        return {b['id']: b.get('copy_output') for b in one(a, 'MX')['cards'][0]['boxes']}
    assert role() == {got['items'][0]['id']: None, copy: 'mirror'}
    a.call('update_boxes', updates=[{'box': copy, 'copy_role': 'backup'}])
    assert role()[copy] == 'backup'
    assert 'so it has no copy_role' in a.refused('update_boxes', updates=[{'box': 'DECK', 'copy_role': 'mirror'}])


def test_a_card_backs_up_another(page, a, wall):
    a.call('add_processors', add=[{'model': 'H5', 'name': 'MAIN', 'cards': ['H_20xRJ45', 'H_20xRJ45', 'H_20xRJ45']}])
    c1, c2, c3 = [c['id'] for c in one(a, 'MAIN')['cards']]
    assert 'Redundancy is off on MAIN' in a.refused('update_cards', updates=[{'card': c1, 'backup_card': c2}])
    a.call('update_processors', updates=[{'processor': 'MAIN', 'redundancy': 'card'}])
    a.call('update_cards', updates=[{'card': c1, 'backup_card': c3}])
    cards = one(a, 'MAIN')['cards']
    assert cards[2]['backs_up'] and 'backs_up' not in cards[1]
    a.call('patch_ports', screens=['SL 1'], to=[c1])
    port = a.call('list_ports', on=[c1], show='used')['ports'][0]
    assert port['backup']['port'] == port['port']
    a.call('update_cards', updates=[{'card': c1, 'backup_card': None}])
    assert not any('backs_up' in c for c in one(a, 'MAIN')['cards'])
    a.call('update_processors', updates=[{'processor': 'MAIN', 'redundancy': 'mixed'}])
    a.call('update_cards', updates=[{'card': c2, 'redundancy': 'every_other_port'}])
    assert a.call('list_ports', on=[c2], limit=1)['ports'][0]['backup']['port'] == 2


BEACHES = """async (names) => {
    const app = window.app;
    for (const name of names) await app.createBeach(name, null);
    await app._assistantSettled();
    app.resetHistory('Initial State');
}"""


def test_where_processors_and_boxes_stand(page, a, wall):
    page.evaluate(BEACHES, ['FOH', 'Deck'])
    rig.plug_in(page, 'novastar-vx1000', 'VX')
    a.call('add_boxes', add=[{'on': 'VX', 'model': 'CVT10-S', 'name': 'SL'}])
    before = rig.hardware(page)
    n = len(rig.steps(page))
    got = a.call('update_processors', updates=[{'processor': 'VX', 'beach': 'FOH'}])
    assert got['items'][0]['from_to'] == {'beach': [None, 'FOH']} and one(a, 'VX')['beach'] == 'FOH'
    a.call('update_boxes', updates=[{'box': 'SL', 'beach': 'deck'}])
    assert one(a, 'VX')['cards'][0]['boxes'][0]['beach'] == 'Deck'
    assert len(rig.steps(page)) == n + 2
    assert a.call('update_boxes', updates=[{'box': 'SL', 'beach': 'Deck'}])['changed'] == 0
    assert 'There is no beach called "SR"' in a.refused('update_boxes', updates=[{'box': 'SL', 'beach': 'SR'}])
    a.call('run_batch', calls=[{'tool': 'update_processors', 'arguments': {'updates': [{'processor': 'VX', 'beach': None}]}},
                               {'tool': 'update_boxes', 'arguments': {'updates': [{'box': 'SL', 'beach': None}]}}])
    assert 'beach' not in one(a, 'VX') and 'beach' not in one(a, 'VX')['cards'][0]['boxes'][0]
    for _ in range(3):
        a.call('undo')
    assert rig.hardware(page) == before


def test_a_switch_has_an_uplink(page, a, wall):
    rig.plug_in(page, HELIOS, 'HX')
    a.call('add_boxes', add=[{'on': 'HX', 'model': RS12, 'name': 'SWITCH'}])
    def uplink():
        box = one(a, 'HX')['cards'][0]['boxes'][0]
        return box['inputs'], box['uplink']
    assert uplink()[0] == 1 and '10G' in uplink()[1]
    before = rig.hardware(page)
    a.call('update_boxes', updates=[{'box': 'SWITCH', 'inputs': 2}])
    assert uplink()[0] == 2 and '20G' in uplink()[1]
    a.call('undo')
    assert rig.hardware(page) == before


def test_a_box_takes_the_channel_of_a_cat_snake_it_is_told(page, a, wall):
    rig.plug_in(page, 'brompton-sx40', 'SX')   # (it comes with its XDs)
    a.call('add_fibers', add=[{'type': 'cat-snake', 'strands': 4, 'name': 'Snake'}])
    def links():
        return a.call('list_fiber_links', processor='SX')['links']
    name = links()[0]['name']
    for channel in (3, 2):
        a.call('patch_fiber', patch=[{'link': name, 'fiber': 'Snake', 'strand': channel}])
        assert links()[0]['strands'] == [channel]


def test_a_dry_run_finds_the_locked_screen_a_box_would_reach(page, a, wall):
    rig.plug_in(page, 'novastar-vx1000', 'ONE', [wall[0]])
    a.call('set_screens_locked', screens=['SL 1'], locked=True)
    box = {'on': 'ONE', 'model': 'CVT10-S'}
    assert re.search(r'SL 1 is locked\.', a.refused('add_boxes', add=[box], dry_run=True))
    a.call('set_screens_locked', screens=['SL 1'], locked=False)
    assert 'not_checked' not in a.call('add_boxes', add=[box], dry_run=True)['items'][0]
    # on a port the first box leaves alone: what the next one takes is only
    # known as it goes on, and the dry run says so
    rig.plug_in(page, 'novastar-mctrl4k', 'TWO')
    a.call('patch_ports', patches=[{'screen': 'SR 1', 'screen_port': 1, 'on': 'TWO', 'port': 16}])
    a.call('set_screens_locked', screens=['SR 1'], locked=True)
    before = rig.hardware(page)
    dry = a.call('add_boxes', add=[{'on': 'TWO', 'model': 'CVT10-S', 'count': 2}], dry_run=True)
    assert all(i['not_checked'].startswith('SR 1 is locked and plugged into TWO itself') for i in dry['items'])
    assert 'SR 1 is locked.' in a.refused('add_boxes', add=[{'on': 'TWO', 'model': 'CVT10-S', 'count': 2}])
    assert rig.hardware(page) == before


def test_hardware_that_feeds_a_locked_screen(page, a, wall):
    rig.plug_in(page, 'novastar-vx1000', 'ONE', [wall[0]])
    a.call('set_screens_locked', screens=['SL 1'], locked=True)
    before = rig.hardware(page)
    for name, args in {
            'update_processors': {'updates': [{'processor': 'ONE', 'name': 'X'}]}, 'remove_processors': {'processors': ['ONE']},
            'update_cards': {'updates': [{'card': 'ONE', 'mode': 'Copy'}]},
            # (the box would take over the ports SL 1 is on)
            'add_boxes': {'add': [{'on': 'ONE', 'model': 'CVT10-S'}]}}.items():
        assert re.search(r'SL 1 is locked\.', a.refused(name, **args)), name
    assert rig.hardware(page) == before
    # an address is nothing of a screen's
    assert a.call('update_processors', updates=[{'processor': 'ONE', 'ip': '10.0.0.5'}])['changed'] == 1

"""An assistant's tools for the IDM Locator (assistant_areas/idm.py)."""
import assistant_rig as rig
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)


def idm(page, i=0):
    got = rig.show_json(page)
    here, there = got['page'][i].get('idm'), got['server'][i].get('idm')
    assert here == there
    return there or {}


def listed(page):
    page.click('.view-tab[data-mode="idm"]')
    out = page.evaluate("() => [...document.querySelectorAll('#idm-list [data-idm-key]')].map(r => r.dataset.idmKey)")
    page.click('.view-tab[data-mode="pixel-map"]')
    return out


def allow(page, name='Allow'):
    page.wait_for_selector('#assistant-ask', state='visible')
    said = page.inner_text('#assistant-ask')
    page.get_by_role('button', name=name, exact=True).click()
    return said


def test_marks_and_the_swap_list(page, a, show):
    got = a.call('set_modules', screens=['SL 1', 'SL 2'], across=2, down=3)
    assert got['changed'] == 2 and got['items'][0]['from_to'] == [[1, 1], [2, 3]]
    assert (idm(page)['modulesX'], idm(page)['modulesY']) == (2, 3)
    a.call('mark_modules', screen='SL 1', mark='x', color='#00FF00', modules=[{'column': 2, 'row': 1, 'module_column': 2, 'module_row': 3}])
    a.call('mark_modules', screen='SL 1', mark='color', modules=[{'column': 1, 'row': 2}])
    assert idm(page)['marks']['1,0,1,2'] == {'style': 'x', 'color': '#00ff00'} and len(idm(page)['marks']) == 7
    assert rig.steps(page) == ['Assistant: Modules of 2 screens', 'Assistant: Mark 1 module on SL 1', 'Assistant: Mark 6 modules on SL 1']
    got = a.call('get_swap_list')
    assert got['screens'] == [{'id': show[0], 'name': 'SL 1', 'modules_across': 2, 'modules_down': 3, 'to_swap': 7, 'swapped': 0}]
    assert [f"{m['column'] - 1},{m['row'] - 1},{m['module_column'] - 1},{m['module_row'] - 1}" for m in got['modules']] == listed(page)
    last = got['modules'][-1]
    assert (last['screen'], last['mark'], last['color'], last['swapped']) == ('SL 1', 'x', '#00FF00', False) and last['cabinet'] and last['module']
    # checked off, and put back
    one = {'column': 2, 'row': 1, 'module_column': 2, 'module_row': 3}
    a.call('mark_modules', screen='SL 1', mark='swapped', modules=[one, {'column': 1, 'row': 2, 'module_row': 1}])
    assert len(idm(page)['marks']) == 4 and idm(page)['swapped']['1,0,1,2']['style'] == 'x'
    assert len(a.call('get_swap_list', show='swapped')['modules']) == 3 and len(a.call('get_swap_list', show='to_swap')['modules']) == 4
    a.call('mark_modules', screen='SL 1', mark='not_swapped', modules=[one])
    assert idm(page)['marks']['1,0,1,2'] == {'style': 'x', 'color': '#00ff00'}
    a.call('mark_modules', screen='SL 1', mark='none', modules=[one])
    assert '1,0,1,2' not in idm(page)['marks'] and a.call('mark_modules', screen='SL 1', mark='none', modules=[one])['changed'] == 0
    a.call('undo', steps=6)
    assert not idm(page).get('marks') and not idm(page).get('swapped')


def test_what_cannot_be_marked(page, a, show):
    def no(**kw):
        return a.refused('mark_modules', **{'screen': 'SL 1', 'mark': 'color', 'modules': [{'column': 1, 'row': 1}], **kw})
    assert 'SL 1 is 4 cabinets across and 3 down' in no(modules=[{'column': 9, 'row': 1}])
    assert '1 across and 1 down' in no(modules=[{'column': 1, 'row': 1, 'module_column': 2}])
    assert 'nothing to check off' in no(mark='swapped', modules=[{'column': 1, 'row': 1, 'module_column': 1, 'module_row': 1}])
    assert 'color goes with' in no(mark='none', color='#FF0000')
    page.evaluate("() => window.app._idmSetSwap({ on: true })")
    try:
        assert 'Swap mode' in no()
    finally:
        page.evaluate("() => window.app._idmSetSwap({ on: false, whole: false })")
    assert idm(page) in ({}, {'modulesX': 1, 'modulesY': 1, 'marks': {}})


def test_clearing_asks_first(page, a, show):
    for name in ('SL 1', 'SL 2'):
        a.call('mark_modules', screen=name, mark='color', modules=[{'column': 1, 'row': 1}, {'column': 2, 'row': 1}])
    later = a.start('clear_marks', where={'name': 'SL*'})
    assert 'Clear all 4 marks on 2 screens?' in allow(page, 'Do not allow')
    assert later.result(30)['isError'] and len(idm(page)['marks']) == 2
    later = a.start('set_modules', screens=['SL 1'], across=2)
    assert 'Changing the modules on SL 1 clears its 2 marks. Continue?' in allow(page)
    assert not later.result(30)['isError'] and idm(page)['marks'] == {} and idm(page)['modulesX'] == 2
    later = a.start('clear_marks', screens=['SL 2'])
    allow(page)
    assert not later.result(30)['isError'] and idm(page, 1)['marks'] == {}
    assert a.call('clear_marks', screens=['SL 2'])['changed'] == 0
    a.call('undo', steps=2)
    assert len(idm(page)['marks']) == len(idm(page, 1)['marks']) == 2

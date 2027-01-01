"""An assistant's tools for header and footer bars (assistant_areas/bars.py)."""
import assistant_rig as rig
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)


FIELDS = {'header': 'Bar', 'footer': 'FooterBar'}


def bars(page, i=0):
    """The screen's header and footer bars as (first panel, size), the same in
    the page and on the server."""
    got = rig.show_json(page)

    def say(l):
        out = {}
        for k, f in FIELDS.items():
            sizes = l.get(f'rigging{f}s') or []
            # (bars from the first panel on, edge to edge, are kept without their places)
            starts = l.get(f'rigging{f}Starts') or [sum(sizes[:n]) for n in range(len(sizes))]
            out[k] = [(s + 1, size) for s, size in zip(starts, sizes)]
        return out
    here, there = say(got['page'][i]), say(got['server'][i])
    assert here == there
    return there


def test_the_app_lays_them(page, a, show):
    got = a.call('set_header_footer', screens=['SL 1', 'SL 2'], side='footer', sizes=[2], bars='auto')
    assert got['changed'] == 2 and got['items'][0]['bars'] == [{'from_panel': 1, 'size': 2}, {'from_panel': 3, 'size': 2}]
    assert bars(page) == {'header': [], 'footer': [(1, 2), (3, 2)]} == bars(page, 1)
    assert rig.steps(page) == ['Assistant: Footer bars of 2 walls']
    assert a.call('set_header_footer', screens=['SL 1'], bars='auto')['changed'] == 0
    wall = a.call('get_header_footer', screens=['SL 1'])['walls'][0]
    assert (wall['side'], wall['sizes'], wall['by_hand'], wall['panels_across']) == ('footer', [2], False, 4)
    said = a.refused('set_header_footer', screens=['SL 1'], sizes=[3], bars='auto')
    assert 'cannot cover that' in said and bars(page)['footer'] == [(1, 2), (3, 2)]
    a.call('set_header_footer', screens=['SL 1'], side='header')
    assert bars(page) == {'header': [(1, 2), (3, 2)], 'footer': []}
    a.call('set_header_footer', where={'name': 'S*'}, bars='none')
    assert bars(page) == {'header': [], 'footer': []} == bars(page, 1)
    a.call('undo', steps=3)
    assert bars(page) == {'header': [], 'footer': []} and a.call('get_header_footer', screens=['SL 1'])['walls'][0]['sizes'] == [1, 2]


def test_bars_by_hand(page, a, show):
    tool = page.evaluate("() => window.app._riggingToolNow()")
    a.call('lay_bars', screen='SL 1', bars=[{'from_panel': 1, 'size': 3}, {'from_panel': 4, 'size': 1}])
    assert bars(page)['header'] == [(1, 3), (4, 1)]
    a.call('lay_bars', screen='SL 1', bars=[{'from_panel': 1, 'size': 1}, {'from_panel': 2, 'size': 2}, {'from_panel': 4, 'size': 1}])
    assert bars(page)['header'] == [(1, 1), (2, 2), (4, 1)] and len(rig.steps(page)) == 2
    assert a.call('get_header_footer', screens=['SL 1'])['walls'][0]['by_hand'] is True
    assert 'runs past the wall' in a.refused('lay_bars', screen='SL 1', bars=[{'from_panel': 4, 'size': 2}])
    assert 'Two bars cover panel 2' in a.refused('lay_bars', screen='SL 1', bars=[{'from_panel': 1, 'size': 2}, {'from_panel': 2, 'size': 1}])
    assert page.evaluate("() => window.app._riggingToolNow()") == tool
    a.call('undo', steps=2)
    assert bars(page)['header'] == []


def test_a_group_s_row_is_one_wall(page, a, show):
    a.call('arrange_screens', screens=['SL 2'], move={'x': -88})
    a.call('make_groups', groups=[{'name': 'Wall', 'screens': ['SL 1', 'SL 2']}])
    a.call('lay_bars', screen='SL 2', bars=[{'from_panel': 1, 'size': 3}, {'from_panel': 4, 'size': 2}, {'from_panel': 6, 'size': 3}])
    walls = a.call('get_header_footer', screens=['SL 1', 'SL 2'])['walls']
    assert len(walls) == 1 and walls[0]['name'] == 'Wall' and walls[0]['panels_across'] == 8
    assert [(b['from_panel'], b['size']) for b in walls[0]['bars']] == [(1, 3), (4, 2), (6, 3)]


def test_a_wall_its_bars_no_longer_fit_is_changed_and_said(page, a, show):
    """As by hand: the app warns that the bars no longer fit, and the change
    stays."""
    a.call('lay_bars', screen='SL 1', bars=[{'from_panel': 1, 'size': 3}, {'from_panel': 4, 'size': 1}])
    got = a.call('update_screens', screens=['SL 1'], set={'columns': 3})
    assert got['changed'] == 1 and 'no longer fit' in got['notes'][0], got
    assert rig.show_json(page)['server'][0]['columns'] == 3
    assert 'past the wall' in a.call('get_header_footer', screens=['SL 1'])['walls'][0]['does_not_fit']
    assert 'notes' not in a.call('update_screens', screens=['SL 2'], set={'columns': 3})

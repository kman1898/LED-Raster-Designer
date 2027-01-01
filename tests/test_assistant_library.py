"""An assistant's tools for presets, favorites and palettes
(assistant_areas/library.py)."""
import pytest

import assistant_rig as rig
from test_assistant_bridge import _guard, a, page, show   # noqa: F401 (fixtures)
from test_assistant_idm import allow

LOOK = """i => { const l = window.app.project.layers[i], h = c => window.app.rgbToHex(c.r, c.g, c.b).toUpperCase();
    return [h(l.color1), h(l.color2), !!l.gradientEnabled, (l.gradientStops || []).map(s => s.color.toUpperCase())]; }"""


@pytest.fixture
def mine(page):
    """The presets and favorites of this page, put back after."""
    keys = ['ledRasterGradientPresets', 'addLayer.favorites']
    was = page.evaluate("keys => keys.map(k => localStorage.getItem(k))", keys)
    yield
    page.evaluate("([keys, was]) => keys.forEach((k, i) => (was[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, was[i])))",
                  [keys, was])


def test_palettes(page, a, show):
    got = a.call('get_palettes')
    third = got['quick'][2]
    before = page.evaluate(LOOK, 1)
    out = a.call('apply_palette', screens=['SL 2', 'SR 1'], quick=3)
    assert out['changed'] == 2 and out['items'][0]['color1'] == third['color1']
    assert page.evaluate(LOOK, 1)[:2] == [third['color1'], third['color2']] == page.evaluate(LOOK, 2)[:2]
    sunset = next(g for g in got['gradients'] if g['name'] == 'Sunset')
    a.call('apply_palette', screens=['SL 2'], gradient='sunset')
    assert page.evaluate(LOOK, 1)[2:] == [True, sunset['colors']] and sunset['saved'] is False
    there = rig.show_json(page)['server'][1]
    assert there['gradientEnabled'] is True and [s['color'].upper() for s in there['gradientStops']] == sunset['colors']
    assert a.call('apply_palette', screens=['SL 2'], gradient='Sunset')['changed'] == 0
    assert rig.steps(page) == ['Assistant: Palette 3 on 2 screens', 'Assistant: Sunset on SL 2']
    a.call('undo', steps=2)
    assert page.evaluate(LOOK, 1)[:3] == before[:3]
    assert 'one of them' in a.refused('apply_palette', screens=['SL 2'])
    assert '1 to 8 is allowed' in a.refused('apply_palette', screens=['SL 2'], quick=9)
    assert 'no gradient preset called "Nope"' in a.refused('apply_palette', screens=['SL 2'], gradient='Nope')


def test_a_screen_saved_and_used_again(page, a, show, mine):
    name = 'Test preset of an assistant'
    later = a.start('save_preset', screen='SL 1', name=name)
    assert f'Save SL 1 as the preset "{name}"?' in allow(page, 'Do not allow')
    assert later.result(30)['isError'] and a.call('search_panels', saved=True, query=name)['panels'] == []
    later = a.start('save_preset', screen='SL 1', name=name)
    allow(page)
    got = later.result(30)['structuredContent']
    try:
        assert got == {'saved': name, 'what': 'screen', 'panel': f'saved|{name}', 'wrote_over': False}
        assert [p['id'] for p in a.call('search_panels', saved=True, query=name)['panels']] == [got['panel']]
        a.call('create_screens', panel=got['panel'], screens=[{'columns': 2, 'rows': 2, 'name': 'New'}])
        assert rig.show_json(page)['server'][-1]['cabinet_width'] == 128
        later = a.start('save_preset', screen='SL 2', name=name, what='screen')
        assert 'already exists' in allow(page)
        assert later.result(30)['structuredContent']['wrote_over'] is True
    finally:
        later = a.start('delete_preset', name=name, what='screen')
        assert f'Delete preset "{name}"?' in allow(page)
        assert later.result(30)['structuredContent'] == {'deleted': name}
    assert 'no saved preset called' in a.refused('delete_preset', name=name, what='screen')


def test_a_gradient_saved_and_used_again(page, a, show, mine):
    assert 'has no gradient' in a.refused('save_preset', screen='SL 1', name='Mine', what='gradient')
    a.call('apply_palette', screens=['SL 1'], gradient='Gold')
    a.call('set_looks', screens=['SL 1'], fill={'gradient_type': 'radial'})
    later = a.start('save_preset', screen='SL 1', name='Mine', what='gradient')
    assert 'Save the gradient of SL 1 as the preset "Mine"?' in allow(page)
    assert not later.result(30)['isError']
    a.call('apply_palette', screens=['SL 2'], gradient='Mine')
    l = rig.show_json(page)['server'][1]
    assert (l['gradientEnabled'], l['gradientType'], len(l['gradientStops'])) == (True, 'radial', 3)
    later = a.start('delete_preset', name='Mine', what='gradient')
    allow(page)
    assert not later.result(30)['isError'] and not any(g['saved'] and g['name'] == 'Mine' for g in a.call('get_palettes')['gradients'])


def test_favorites(page, a, show, mine):
    page.evaluate("() => localStorage.removeItem('addLayer.favorites')")
    two = [p['id'] for p in a.call('search_panels', query='roe black pearl', limit=2)['panels']]
    later = a.start('set_favorite_panels', panels=two, favorite=True)
    assert 'Add to your favorite panels:' in allow(page)
    assert later.result(30)['structuredContent']['favorites'] == 2
    assert sorted(p['id'] for p in a.call('search_panels', favorites=True)['panels']) == sorted(two)
    later = a.start('set_favorite_panels', panels=two[:1], favorite=False)
    assert 'Take off your favorite panels:' in allow(page)
    assert later.result(30)['structuredContent']['favorites'] == 1
    assert a.call('set_favorite_panels', panels=two[:1], favorite=False)['changed'] == []
    assert rig.steps(page) == []

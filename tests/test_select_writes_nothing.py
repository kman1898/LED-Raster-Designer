"""Selecting a screen never writes to it.

Screen Info shows what a screen holds; it used to settle it too. A screen
whose processor has no figure at its bit depth, or at its frame rate, was
given another the moment it was clicked: no undo step, a locked screen as
well. The value is settled where the processor type is chosen, inside that
step, and a show saved with such a value keeps it: the list shows it as not
supported.
"""
import json

import pytest

import assistant_rig as rig
from conftest import replaces_show
from test_assistant_bridge import _guard, a, page   # noqa: F401 (the bridge's page and server guard)

pytest.importorskip('playwright.sync_api', reason='playwright not installed')

TABS = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging']
# Megapixel HELIOS publishes no 8-bit figure, NovaStar (Legacy) none past 120 Hz.
SHALLOW = {'processorType': 'megapixel-1g', 'bitDepth': 8, 'frameRate': 60}
FAST = {'processorType': 'novastar-armor', 'bitDepth': 10, 'frameRate': 240}
SPECS = [
    {'name': 'Plain'},
    {'name': 'Shallow', **SHALLOW, 'offset_y': 500},
    {'name': 'Shallow Locked', **SHALLOW, 'offset_y': 1000, 'locked': True},
    {'name': 'Fast', **FAST, 'offset_x': 900},
    {'name': 'Fast Locked', **FAST, 'offset_x': 900, 'offset_y': 500, 'locked': True},
    {'name': 'Odd', 'offset_y': 1500, 'powerVoltage': 208, 'powerAmperage': 13, 'panelWatts': None, 'rotation': 90,
     'halfLastRow': True, 'flowPattern': 'custom', 'powerFlowPattern': 'custom'},
    {'name': 'Odd Locked', 'offset_y': 2200, 'locked': True, 'powerVoltage': 277, 'hanging': False, 'frameRate': 72},
]

# The show as a save writes it, as the page and as the server hold it.
SAVED = """async () => {
    await window.app._assistantSettled();
    return [JSON.stringify(window.app.project, window.app._snapshotReplacer),
            await fetch('/api/project').then(r => r.text()), window.app.history.length];
}"""
# Opened from a file that holds every setting, as the app saves one: the
# page fills in what the rig's screens lack, and that is put in its place.
OPEN = replaces_show("""async (show) => {
    const app = window.app;
    const put = (body) => fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body});
    const load = async () => {
        const was = app.project;
        app.loadProject();
        while (app.project === was) await new Promise(r => setTimeout(r, 20));
        await app._assistantSettled();
    };
    if (show) await put(JSON.stringify(show));
    await load();
    await put(JSON.stringify(app.project, app._snapshotReplacer));
    await load();
    app.resetHistory('Initial State');
}""")


def without_figures(saved):
    """The show without what the page works out (keys that start with _)."""
    drop = lambda v: ({k: drop(x) for k, x in v.items() if k[:1] != '_'} if isinstance(v, dict)   # noqa: E731
                      else [drop(x) for x in v] if isinstance(v, list) else v)
    return [drop(json.loads(x)) for x in saved[:2]]


@pytest.fixture
def show(page):   # noqa: F811
    rig.reset()
    ids = rig.make_screens(page, SPECS)
    page.evaluate(OPEN, None)
    yield dict(zip([s['name'] for s in SPECS], ids))
    page.click('.view-tab[data-mode="pixel-map"]')


def select(page, layer_id, **how):
    page.locator(f'.layer-item[data-layer-id="{layer_id}"]').click(position={'x': 40, 'y': 12}, **how)


def field(page, element):
    return page.evaluate("""id => { const f = document.getElementById(id), o = f.selectedOptions[0];
        return [f.value, o && o.textContent, !!(o && o.disabled)]; }""", element)


def differences(was, now):
    """What moved, by screen and field."""
    out = []
    for side, (x, y) in enumerate(zip(was[:2], now[:2])):
        x, y = json.loads(x), json.loads(y)
        for m, n in zip(x['layers'], y['layers']):
            out += [(side, m['name'], k, m.get(k, 'absent'), n.get(k, 'absent')) for k in set(m) | set(n) if m.get(k, 'absent') != n.get(k, 'absent')]
        out += [(side, k) for k in set(x) | set(y) if k != 'layers' and x.get(k) != y.get(k)]
    return out


def unmoved(page, was, doing):
    now = page.evaluate(SAVED)
    assert now == was, (doing, differences(was, now))


@pytest.mark.parametrize('tab', TABS)
def test_by_hand(page, show, tab):   # noqa: F811
    page.click(f'.view-tab[data-mode="{tab}"]')
    was = page.evaluate(SAVED)
    for name, layer_id in show.items():
        select(page, layer_id)
        assert page.evaluate("() => window.app.currentLayer.id") == layer_id
        unmoved(page, was, f'{name} clicked')
    for name, layer_id in show.items():
        select(page, layer_id, modifiers=['Control'])
    unmoved(page, was, 'several clicked')
    page.evaluate("() => window.app.selectLayersInRect({x1: -9000, y1: -9000, x2: 9000, y2: 9000})")
    assert page.evaluate("() => window.app.selectedLayerIds.size") == len(show)
    unmoved(page, was, 'a box dragged round all of them')


def test_screens_that_lack_the_newer_settings(page):   # noqa: F811
    """As the server hands a screen over, before the page's own defaults."""
    rig.reset()
    ids = rig.make_screens(page, SPECS)
    was = page.evaluate(SAVED)
    for layer_id in ids:
        select(page, layer_id)
        unmoved(page, was, layer_id)


def test_a_file_from_an_older_version_is_filled_in_as_it_opens(page):   # noqa: F811
    """Every screen of it, not only the one it opens on: a click on another
    used to give that one its processor."""
    rig.reset()
    rig.make_screens(page, SPECS)
    late = ['processorType', 'bitDepth', 'frameRate', 'lowLatency', 'portLabelTemplatePrimary', 'showPowerNferTags']
    page.evaluate(replaces_show("""async (late) => {
        const app = window.app, show = JSON.parse(JSON.stringify(app.project, app._snapshotReplacer));
        show.layers.forEach(l => late.forEach(k => { delete l[k]; }));
        await app._openProjectData(show);
    }"""), late)
    was = page.evaluate(SAVED)
    layers = json.loads(was[0])['layers']
    assert len(layers) == len(SPECS)
    assert [(l['name'], k) for l in layers for k in late if k not in l] == []
    for layer in layers:
        select(page, layer['id'])
        unmoved(page, was, layer['name'])


def test_by_an_assistant(page, a, show):   # noqa: F811
    """A tool picks the screens it works on, and only what it was asked for
    moves: nothing on a dry run or a refusal, nothing once it is undone."""
    was = page.evaluate(SAVED)
    held, loose = [[i for n, i in show.items() if ('Locked' in n) == locked] for locked in (True, False)]
    for layer_id in show.values():
        a.call('get_screen', screen=layer_id)
    a.call('update_screens', screens=loose, set={'panel_weight': 33}, dry_run=True)
    a.call('set_looks', screens=loose, pixel_map={'label_size': 47}, dry_run=True)
    a.refused('update_screens', screens=held, set={'panel_weight': 33})
    a.refused('set_looks', screens=held, pixel_map={'label_size': 47})
    unmoved(page, was, 'read, dry run and refused')
    for tool, args in (('update_screens', {'set': {'panel_weight': 33}}), ('set_looks', {'pixel_map': {'label_size': 47}})):
        before = page.evaluate(SAVED)
        a.call(tool, screens=loose, **args)
        moved = [d for d in differences(before, page.evaluate(SAVED)) if len(d) > 2]
        assert {d[1] for d in moved} == {n for n in show if 'Locked' not in n}
        assert not [d for d in moved if d[2] in ('bitDepth', 'frameRate')], moved
        a.call('undo')
        assert without_figures(page.evaluate(SAVED)) == without_figures(was), (tool, differences(was, page.evaluate(SAVED)))


def test_the_list_says_what_the_processor_does_not_take(page, show):   # noqa: F811
    page.click('.view-tab[data-mode="data-flow"]')
    select(page, show['Shallow'])
    assert field(page, 'bit-depth') == ['8', '8-bit (not supported)', True]
    select(page, show['Fast Locked'])
    assert field(page, 'frame-rate') == ['240', '240 Hz (not supported)', True]
    # nothing published at that rate: no figure, never another rate's
    assert page.inner_text('#port-capacity') == 'N/A'
    select(page, show['Plain'])
    assert field(page, 'bit-depth') == ['8', '8-bit', False] and field(page, 'frame-rate') == ['60', '60 Hz', False]


def test_the_processor_settles_them_in_its_own_step(page, show):   # noqa: F811
    """Every screen picked, not only the one shown, and one undo takes the
    processor and what it moved back together."""
    page.click('.view-tab[data-mode="data-flow"]')
    picked = [show['Plain'], show['Odd']]
    look = """ids => window.app.project.layers.filter(l => ids.includes(l.id)).map(l => [l.processorType, l.bitDepth, l.frameRate])"""
    was = page.evaluate(SAVED)
    first = page.evaluate(look, picked)
    select(page, picked[0])
    select(page, picked[1], modifiers=['Control'])
    page.select_option('#processor-type', 'megapixel-1g')
    page.evaluate(SAVED)
    assert page.evaluate(look, picked) == [['megapixel-1g', 10, 60]] * 2
    assert field(page, 'bit-depth') == ['10', '10-bit', False]
    assert rig.steps(page) == ['Change Processor Type']
    server = {l['id']: [l['bitDepth'], l['processorType']] for l in json.loads(page.evaluate(SAVED)[1])['layers']}
    assert [server[i] for i in picked] == [[10, 'megapixel-1g']] * 2
    page.keyboard.press('Control+z')
    page.wait_for_function("([ids, was]) => JSON.stringify((%s)(ids)) === JSON.stringify(was)" % look, arg=[picked, first])
    assert without_figures(page.evaluate(SAVED)) == without_figures(was)


def test_a_screen_made_from_the_preferences_is_settled(page, show):   # noqa: F811
    """The Preferences can hold a pair no processor takes."""
    made = page.evaluate("""() => {
        const app = window.app, real = app.getPreferences;
        app.getPreferences = () => ({...real.call(app), processorType: 'megapixel-1g', bitDepth: 8, frameRate: 250});
        const layer = { id: 9, type: 'screen' };
        try { app.initializeLayerDefaults(layer); } finally { app.getPreferences = real; }
        return [layer.bitDepth, layer.frameRate, app.getSelectableFrameRates('megapixel-1g')];
    }""")
    assert made[0] == 10 and made[1] == max(r for r in made[2] if r < 250)

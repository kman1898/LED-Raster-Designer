"""Text and image layers in a selection never blank the screens' settings.

Owner, 2026-12-21: with the whole canvas selected (screens, a text label
and logos) the screens' values were blank with "-", as if the screens
differed, though every screen was the same. A text or image layer has none
of a screen's settings, or other defaults for them, and the panels compared
every selected layer.

The rule (app-selection.js getSettingsLayers): with any screen selected,
every settings panel shows and writes the selected SCREENS. "-" means the
screens differ. Text and image layers are left exactly as they are, and only
what every layer has (its place, lock, visibility, canvas) covers them all.

Selections here are made with real clicks, keys and a drawn marquee.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_mixed_selection_settings.py
"""

import json
import os
import sys

import pytest
from conftest import (open_app, private_fixture, private_fixture_missing,
                      replaces_show)

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

MOD = 'Meta' if sys.platform == 'darwin' else 'Control'
TABS = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging', '3d', 'idm']
LIVE_SHOW = private_fixture('live-show-i.json')


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project as this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.route('**/api/native-dialog/**', lambda route: route.fulfill(status=403, body='{}'))
    open_app(pg, e2e_server)
    yield pg
    context.close()
    assert errors == []


# Three screens beside each other, a text label and a logo under them, made
# through the real endpoints. The screens carry figures no text or image
# layer has. `opts.patch` changes a screen by name, `opts.group` groups the
# first two, `opts.project` puts a whole saved show in instead.
SETUP_JS = replaces_show("""async (opts) => {
    const app = window.app;
    const r = window.canvasRenderer;
    const j = (m, u, b) => fetch(u, { method: m, headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(b) }).then(x => x.json());
    let project = await (await fetch('/api/project')).json();
    if (opts.project) {
        await j('PUT', '/api/project', opts.project);
    } else {
        project.layers = []; project.groups = []; project.distros = []; project.beaches = [];
        project.processors = [];
        project.canvases = (project.canvases || []).slice(0, 1);
        if (project.canvases.length) project.active_canvas_id = project.canvases[0].id;
        await j('PUT', '/api/project', project);
        for (const [i, name] of ['Mix A', 'Mix B', 'Mix C'].entries()) {
            await j('POST', '/api/layer/add', { name, columns: 5, rows: 3,
                cabinet_width: 168, cabinet_height: 84, offset_x: i * 900, offset_y: 0 });
        }
        const src = document.createElement('canvas');
        src.width = 200; src.height = 80;
        src.getContext('2d').fillRect(0, 0, 200, 80);
        await j('POST', '/api/layer/add-text', { name: 'Mix Label', textContent: 'HELLO',
            offset_x: 0, offset_y: 400 });
        await j('POST', '/api/layer/add-image', { name: 'Mix Logo', imageData: src.toDataURL('image/png'),
            imageWidth: 200, imageHeight: 80, offset_x: 700, offset_y: 400 });
        project = await (await fetch('/api/project')).json();
        const base = { panelWatts: 333, panelWattsAvg: 111, powerVoltage: 208, powerAmperage: 20,
            panel_weight: 9.5, panel_width_mm: 1000, panel_height_mm: 500, panelModelName: 'Mix 2.6',
            processorType: 'brompton', bitDepth: 10, frameRate: 50, arrowLineWidth: 11,
            dataFlowLabelSize: 44, powerLineWidth: 13, powerLabelSize: 21, labelsFontSize: 41,
            number_size: 33, infoLabelSize: 19, showLabelSizePx: true, showLabelInfo: true,
            show_numbers: false, showOffsetTL: true, labelsColor: '#12ab34', cabinetIdColor: '#ab1234',
            dataFlowColor: '#112233', arrowColor: '#445566', powerLineColor: '#778899',
            border_color_pixel: '#010203', panel_border_width: 4, screenNameSizeCabinet: 51,
            screenNameSizeDataFlow: 52, screenNameSizePower: 53, randomDataColors: true,
            showPowerCircuitAmps: true, showDataFlowPortInfo: true,
            portLabelTemplatePrimary: 'X#', color1: { r: 10, g: 20, b: 30 }, color2: { r: 90, g: 80, b: 70 } };
        for (const l of project.layers) {
            if ((l.type || 'screen') !== 'screen') continue;
            Object.assign(l, base, (opts.patch || {})[l.name] || {});
            l.powerVoltageCustom = l.powerVoltage; l.powerAmperageCustom = l.powerAmperage;
        }
        if (opts.group) {
            const two = project.layers.slice(0, 2);
            two.forEach(l => { l.group_id = 'gmix'; });
            project.groups = [{ id: 'gmix', name: 'Mix Wall', layer_ids: two.map(l => l.id) }];
        }
        await j('PUT', '/api/project', project);
    }
    app.project = await (await fetch('/api/project')).json();
    app.dedupeProjectLayers('mixed_selection_setup');
    if (app.pixelMapSelection) app.pixelMapSelection.clear();
    app._listPickedLayerId = null;
    const first = app.project.layers.find(l => (l.type || 'screen') === 'screen');
    app.selectLayer(first);
    app.renderLayers();
    app.resetHistory('Mixed selection');
    document.querySelector('.view-tab[data-mode="pixel-map"]').click();
    r.zoom = 0.3; r.panX = 60; r.panY = 60;
    r.render();
    if (document.activeElement) document.activeElement.blur();
    return app.project.layers.map(l => ({ id: l.id, name: l.name, type: l.type || 'screen' }));
}""")


def setup(page, **opts):
    page.keyboard.press('Escape')
    layers = page.evaluate(SETUP_JS, opts)
    page.wait_for_timeout(250)
    out = {'screen': [], 'text': [], 'image': []}
    for layer in layers:
        out[layer['type']].append(layer['id'])
    return out


def saves(page):
    page.evaluate("async () => { window.app._flushPendingSaveState && window.app._flushPendingSaveState();"
                  " await window.app._layerSavesSettled(); }")
    page.wait_for_timeout(60)


def tab(page, name):
    page.locator(f'.view-tab[data-mode="{name}"]').click()
    page.wait_for_function("n => window.canvasRenderer.viewMode === n", arg=name)
    if name == '3d':
        page.wait_for_function("() => !!window.app._s3dState().T")
        page.wait_for_timeout(500)
    page.wait_for_timeout(200)


def row(page, layer_id, mod=False):
    page.locator(f'#layers-list .layer-item[data-layer-id="{layer_id}"] .layer-info').click(
        modifiers=[MOD] if mod else [], position={'x': 4, 'y': 4})


def rows(page, ids):
    row(page, ids[0])
    for i in ids[1:]:
        row(page, i, mod=True)


def marquee(page):
    """A box drawn over the whole canvas, from empty space to empty space."""
    a, b = page.evaluate("""() => {
        const r = window.canvasRenderer, box = r.canvas.getBoundingClientRect();
        const at = (x, y) => ({ x: box.left + x * r.zoom + r.panX, y: box.top + y * r.zoom + r.panY });
        return [at(-60, -60), at(2700, 620)];
    }""")
    page.mouse.move(a['x'], a['y'])
    page.mouse.down()
    page.mouse.move((a['x'] + b['x']) / 2, (a['y'] + b['y']) / 2, steps=4)
    page.mouse.move(b['x'], b['y'], steps=4)
    page.mouse.up()
    page.wait_for_timeout(150)


def select(page, ids, how):
    screens, extra = ids['screen'], ids['text'] + ids['image']
    want = screens + extra
    if how == 'screens':
        want = screens
        rows(page, screens)
    elif how == 'select-all':
        row(page, screens[-1])
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        page.keyboard.press(f'{MOD}+KeyA')
    elif how == 'marquee':
        marquee(page)
    elif how == 'text-first':
        rows(page, extra + screens)
    elif how == 'text-last':
        rows(page, screens + extra)
    elif how == 'shift-range':
        order = page.evaluate("() => [...document.querySelectorAll('#layers-list .layer-item')]"
                              ".map(e => Number(e.dataset.layerId))")
        row(page, order[-1])
        page.locator(f'#layers-list .layer-item[data-layer-id="{order[0]}"] .layer-info').click(
            modifiers=['Shift'], position={'x': 4, 'y': 4})
    page.wait_for_timeout(150)
    assert sorted(page.evaluate("() => [...window.app.selectedLayerIds]")) == sorted(want), how


HOWS = ['select-all', 'marquee', 'text-first', 'text-last', 'shift-range']

# What the settings panels show, control by control: figures, placeholders,
# checks, what is lit, what is off, what is hidden, and every readout. The
# place fields are left out: X and Y are every layer's.
SHOWN_JS = r"""() => {
    const SHARED = new Set(['offset-x', 'offset-y', 'show-offset-x', 'show-offset-y', 'show-look-reset']);
    const out = {};
    const seen = {};
    document.querySelectorAll('.tab-panel, #text-layer-panel').forEach(panel => {
        panel.querySelectorAll('[id], input, select, textarea, button').forEach(el => {
            if (SHARED.has(el.id)) return;
            const d = Object.entries(el.dataset).filter(([k]) => !/tooltip/i.test(k)).map(p => p.join('=')).join(',');
            const cls = typeof el.className === 'string' ? el.className.replace(/\bactive\b/, '').trim() : '';
            let key = el.id || [el.tagName, el.name || '', el.getAttribute('value') || '', cls, d].join('|');
            seen[key] = (seen[key] || 0) + 1;
            if (seen[key] > 1) key += '#' + seen[key];
            const s = { shown: el.getClientRects().length > 0 };
            // a hidden control may still hold what another tab last put in it
            if (!s.shown) { out[key] = s; return; }
            if (el.matches('input, select, textarea')) {
                Object.assign(s, { value: el.value, placeholder: el.placeholder || '',
                    checked: !!el.checked, mixed: !!el.indeterminate, readOnly: !!el.readOnly });
            }
            if (el.matches('input, select, textarea, button')) s.disabled = !!el.disabled;
            if (el.tagName === 'SELECT') s.options = [...el.options].map(o => o.textContent + (o.disabled ? ' off' : ''));
            if (el.classList.contains('active')) s.active = true;
            if (el.getAttribute('aria-pressed')) s.pressed = el.getAttribute('aria-pressed');
            if (!el.children.length && el.tagName !== 'INPUT') s.text = el.textContent.trim();
            if (el.style.background) s.paint = el.style.background;
            if (el.style.opacity) s.opacity = el.style.opacity;
            out[key] = s;
        });
    });
    return out;
}"""


def differences(page, baseline):
    now = page.evaluate(SHOWN_JS)
    return {k: (baseline.get(k), now.get(k)) for k in sorted(set(baseline) | set(now))
            if baseline.get(k) != now.get(k)}


SHOW_JS = "() => JSON.parse(JSON.stringify(window.app.project, window.app._snapshotReplacer))"


def layers_of(page, server=False):
    p = page.evaluate("async () => (await (await fetch('/api/project')).json())" if server else SHOW_JS)
    return {l['id']: {k: v for k, v in l.items() if not k.startswith('_')} for l in p['layers']}


def shot(page, name):
    out = os.environ.get('LRD_SHOT_DIR')
    if out:
        os.makedirs(out, exist_ok=True)
        page.screenshot(path=os.path.join(out, name))


# ── what the panels show ──────────────────────────────────────────────────

@pytest.mark.parametrize('how', HOWS)
def test_every_tab_shows_the_screens_values(page, how):
    """The same controls, figures and readouts as with the screens alone, on
    every tab."""
    ids = setup(page)
    base = {}
    select(page, ids, 'screens')
    for t in TABS:
        tab(page, t)
        base[t] = page.evaluate(SHOWN_JS)
    assert base['pixel-map']['cabinet-width']['value'] == '168'
    assert base['power']['power-panel-watts']['value'] == '333'
    tab(page, 'pixel-map')
    page.evaluate("() => { const r = window.canvasRenderer; r.zoom = 0.3; r.panX = 60; r.panY = 60; r.render(); }")
    select(page, ids, how)
    wrong = {}
    for t in TABS:
        tab(page, t)
        if how == 'select-all':
            shot(page, f'all-selected-{t}.png')
        diff = differences(page, base[t])
        if diff:
            wrong[t] = diff
    assert wrong == {}, json.dumps(wrong, indent=1)[:6000]


@pytest.mark.parametrize('t', TABS)
def test_adding_the_text_and_logo_on_a_tab_changes_nothing_there(page, t):
    """The pick made on the tab itself (no refill from the tab's click)."""
    ids = setup(page)
    select(page, ids, 'screens')
    tab(page, t)
    base = page.evaluate(SHOWN_JS)
    for extra in ids['text'] + ids['image']:
        row(page, extra, mod=True)
        page.wait_for_timeout(200)
        assert differences(page, base) == {}
    # and taking the current screen out leaves the other two on show
    row(page, ids['screen'][2], mod=True)
    page.wait_for_timeout(200)
    assert page.evaluate("() => window.app.currentLayer.type || 'screen'") == 'screen'


def test_screens_that_differ_still_read_a_dash(page):
    ids = setup(page, patch={'Mix B': {'cabinet_width': 200, 'panelWatts': 400, 'powerVoltage': 120,
                                       'showLabelInfo': False}})
    base = {}
    select(page, ids, 'screens')
    for t in ('pixel-map', 'power'):
        tab(page, t)
        base[t] = page.evaluate(SHOWN_JS)
    assert (base['pixel-map']['cabinet-width']['value'], base['pixel-map']['cabinet-width']['placeholder']) == ('', '-')
    assert base['pixel-map']['show-label-info']['mixed'] is True
    assert base['pixel-map']['screen-columns']['value'] == '5'
    assert base['power']['power-panel-watts']['placeholder'] == '-'
    tab(page, 'pixel-map')
    select(page, ids, 'text-last')
    for t in ('pixel-map', 'power'):
        tab(page, t)
        assert differences(page, base[t]) == {}, t


@pytest.mark.parametrize('case', ['grouped', 'hidden', 'locked'])
def test_a_grouped_a_hidden_and_a_locked_screen_read_as_they_did(page, case):
    opts = {'grouped': dict(group=True),
            'hidden': dict(patch={'Mix B': {'visible': False, 'panelWatts': 400}}),
            'locked': dict(patch={'Mix B': {'locked': True}})}[case]
    ids = setup(page, **opts)
    if case == 'grouped':
        page.evaluate("() => { window.app.setGroupExpanded('gmix', true); window.app.renderLayers(); }")
    base = {}
    select(page, ids, 'screens')
    for t in TABS[:6]:
        tab(page, t)
        base[t] = page.evaluate(SHOWN_JS)
    tab(page, 'pixel-map')
    select(page, ids, 'text-last')
    for t in TABS[:6]:
        tab(page, t)
        assert differences(page, base[t]) == {}, t


def test_text_and_image_layers_alone_keep_their_own_panels(page):
    ids = setup(page)
    row(page, ids['text'][0])
    assert page.locator('#text-layer-panel').is_visible()
    assert not page.locator('#cabinet-width').is_visible()
    row(page, ids['image'][0])
    assert page.locator('#image-layer-section').is_visible()
    assert not page.locator('#cabinet-width').is_visible()
    # the logo's own field writes the logo
    page.locator('#image-rotation').fill('30')
    page.keyboard.press('Enter')
    saves(page)
    assert layers_of(page)[ids['image'][0]]['layerAngle'] == 30


# ── looking writes nothing ────────────────────────────────────────────────

@pytest.mark.parametrize('how', ['select-all', 'text-last'])
def test_selecting_everything_and_reading_every_tab_writes_nothing(page, how):
    ids = setup(page)
    # A layer picked once has its defaults filled in; that is not this.
    for i in ids['screen'] + ids['text'] + ids['image']:
        row(page, i)
    saves(page)
    before, served = layers_of(page), layers_of(page, server=True)
    step = page.evaluate("() => window.app.historyIndex")
    select(page, ids, how)
    for t in TABS:
        tab(page, t)
        if t == 'pixel-map':
            # through the fields with Tab, nothing typed
            page.locator('#cabinet-width').click()
            for _ in range(8):
                page.keyboard.press('Tab')
    saves(page)
    assert layers_of(page) == before
    assert layers_of(page, server=True) == served
    assert page.evaluate("() => window.app.historyIndex") == step


# ── an edit reaches the screens only ──────────────────────────────────────

def typed(sel, text):
    def act(page):
        page.locator(sel).fill(text)
        page.keyboard.press('Enter')
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
    return act


def picked(sel, value):
    return lambda page: page.locator(sel).select_option(value)


def clicked(sel):
    return lambda page: page.locator(sel).first.click()


EDITS = [
    ('pixel-map', 'columns', typed('#screen-columns', '7')),
    ('pixel-map', 'cabinet_height', typed('#cabinet-height', '120')),
    ('pixel-map', 'panel_weight', typed('#panel-weight-kg', '12')),
    ('pixel-map', 'panelModelName', typed('#panel-model-name', 'Other panel')),
    ('pixel-map', 'rotation', picked('#screen-rotation', '90')),
    ('pixel-map', 'rotateLabels', clicked('#screen-rotate-labels')),
    ('pixel-map', 'showLabelSizePx', clicked('#show-label-size-px')),
    ('pixel-map', 'showOffsetBR', clicked('#show-offset-br')),
    ('pixel-map', 'labelsFontSize', typed('#labels-fontsize', '55')),
    ('pixel-map', 'labelsColor', typed('#labels-color-hex', '#ABCDEF')),
    ('pixel-map', 'color1', typed('#color1-hex', '#ABCDEF')),
    ('pixel-map', 'transparentFill', clicked('#transparent-fill')),
    ('pixel-map', 'show_panel_borders', clicked('#show-panel-borders')),
    ('pixel-map', 'panel_border_width', typed('#panel-border-width', '6')),
    ('pixel-map', 'color2', clicked('#quick-palettes-panel .qp-swatch:nth-child(5)')),
    ('cabinet-id', 'cabinetIdStyle', clicked('input[name="cabinet-id-style"]:not(:checked)')),
    ('cabinet-id', 'cabinetIdColor', typed('#cabinet-id-color-hex', '#ABCDEF')),
    ('cabinet-id', 'screenNameSizeCabinet', typed('#screen-name-size-cabinet', '61')),
    ('show-look', 'showRotation', picked('#show-rotation', '180')),
    ('show-look', 'showLabelSizePxShowLook', clicked('#show-label-size-show-look')),
    ('data-flow', 'processorType', picked('#processor-type', 'novastar-armor')),
    ('data-flow', 'bitDepth', picked('#bit-depth', '8')),
    ('data-flow', 'portMappingMode', clicked('#mapping-max-capacity')),
    ('data-flow', 'flowPattern', clicked('.flow-pattern-btn:not(.power-flow-pattern-btn):not(.active)')),
    ('data-flow', 'arrowLineWidth', typed('#arrow-line-width', '9')),
    ('data-flow', 'randomDataColors', clicked('#random-colors')),
    ('data-flow', 'dataFlowColor', typed('#data-flow-color-hex', '#ABCDEF')),
    ('data-flow', 'portLabelTemplatePrimary', typed('#port-label-template-primary', 'Q#')),
    ('data-flow', 'showLabelNameDataFlow', clicked('#show-label-name-data')),
    ('power', 'powerVoltage', picked('#power-voltage-select', '120')),
    ('power', 'powerAmperage', picked('#power-amperage-select', '15')),
    ('power', 'panelWatts', typed('#power-panel-watts', '250')),
    ('power', 'panelWattsAvg', typed('#power-panel-watts-avg', '99')),
    ('power', 'powerFlowPattern', clicked('.power-flow-pattern-btn:not(.active)')),
    ('power', 'powerLineColor', typed('#power-line-color-hex', '#ABCDEF')),
    ('power', 'showPowerCircuitAmps', clicked('#show-power-circuit-amps')),
    ('power', 'showPowerCableTags', clicked('#show-power-cable-tags')),
    ('rigging', 'showLabelNameRigging', clicked('#show-label-name-rigging')),
]


@pytest.mark.parametrize('how', ['select-all', 'text-last'])
def test_an_edit_writes_every_screen_and_no_text_or_logo(page, how):
    ids = setup(page)
    for i in ids['screen'] + ids['text'] + ids['image']:
        row(page, i)
    saves(page)
    select(page, ids, how)
    on = None
    wrong = []
    for t, field, act in EDITS:
        if t != on:
            tab(page, t)
            on = t
        saves(page)
        before, held = layers_of(page), layers_of(page, server=True)
        step = page.evaluate("() => window.app.historyIndex")
        act(page)
        page.wait_for_timeout(80)
        saves(page)
        after, served = layers_of(page), layers_of(page, server=True)
        where = f'{t}: {field}'
        for i in ids['screen']:
            if after[i].get(field) == before[i].get(field):
                wrong.append(f'{where}: a screen kept {before[i].get(field)!r}')
        if len({json.dumps(after[i].get(field), sort_keys=True) for i in ids['screen']}) != 1:
            wrong.append(f'{where}: the screens disagree')
        for i in ids['text'] + ids['image']:
            for whose, was, now in (('page', before[i], after[i]), ('server', held[i], served[i])):
                new = {k: now.get(k) for k in set(now) | set(was) if now.get(k) != was.get(k)}
                if new:
                    wrong.append(f'{where}: a text or logo layer changed on the {whose}: {new}')
        steps = page.evaluate("() => window.app.historyIndex") - step
        if steps != 1:
            wrong.append(f'{where}: {steps} undo steps')
    assert wrong == [], '\n'.join(wrong)


def test_undo_and_redo_of_an_edit_in_a_mixed_selection(page):
    ids = setup(page)
    select(page, ids, 'select-all')
    saves(page)
    extra = ids['text'] + ids['image']
    before = layers_of(page)
    typed('#screen-columns', '8')(page)
    saves(page)
    edited = layers_of(page)
    assert [edited[i]['columns'] for i in ids['screen']] == [8, 8, 8]
    page.keyboard.press(f'{MOD}+KeyZ')
    page.wait_for_timeout(400)
    back = layers_of(page)
    assert [back[i]['columns'] for i in ids['screen']] == [5, 5, 5]
    assert [back[i] for i in extra] == [before[i] for i in extra]
    assert page.locator('#screen-columns').input_value() == '5'
    page.keyboard.press(f'{MOD}+Shift+KeyZ')
    page.wait_for_timeout(400)
    again = layers_of(page)
    assert [again[i]['columns'] for i in ids['screen']] == [8, 8, 8]
    assert page.locator('#screen-columns').input_value() == '8'


def test_a_locked_screen_in_the_mix_keeps_its_value(page):
    ids = setup(page, patch={'Mix B': {'locked': True}})
    select(page, ids, 'text-last')
    typed('#screen-columns', '9')(page)
    saves(page)
    after = layers_of(page)
    assert [after[i]['columns'] for i in ids['screen']] == [9, 5, 9]
    assert [after[i].get('columns') for i in ids['text'] + ids['image']] == [None, None]


# ── what every layer shares still covers them all ─────────────────────────

def test_a_typed_x_still_moves_every_layer(page):
    ids = setup(page)
    select(page, ids, 'select-all')
    typed('#offset-x', '40')(page)
    saves(page)
    after = layers_of(page)
    assert {after[i]['offset_x'] for i in after} == {40}
    assert page.locator('#offset-x').input_value() == '40'
    page.keyboard.press(f'{MOD}+KeyZ')
    page.wait_for_timeout(400)
    tab(page, 'show-look')
    typed('#show-offset-y', '70')(page)
    saves(page)
    assert {layer['showOffsetY'] for layer in layers_of(page).values()} == {70}


def test_reset_selected_still_covers_the_text_and_logo(page):
    ids = setup(page)
    select(page, ids, 'select-all')
    tab(page, 'show-look')
    typed('#show-offset-x', '500')(page)
    saves(page)
    tab(page, 'pixel-map')
    tab(page, 'show-look')
    page.locator('#show-look-reset').click()
    saves(page)
    after = layers_of(page)
    assert all(layer['showOffsetX'] == layer['offset_x'] for layer in after.values())
    assert len(after) == len(ids['screen']) + 2


@pytest.mark.parametrize('how', ['text-first', 'text-last'])
def test_dragging_everything_moves_everything(page, how):
    ids = setup(page)
    select(page, ids, how)
    before = layers_of(page)
    at = page.evaluate("""() => {
        const r = window.canvasRenderer, b = r.canvas.getBoundingClientRect();
        return { x: b.left + 1300 * r.zoom + r.panX, y: b.top + 100 * r.zoom + r.panY };
    }""")
    page.keyboard.down('Shift')
    page.mouse.move(at['x'], at['y'])
    page.mouse.down()
    page.mouse.move(at['x'] + 40, at['y'] + 60, steps=6)
    page.mouse.up()
    page.keyboard.up('Shift')
    saves(page)
    after = layers_of(page)
    moved = {(after[i]['offset_x'] - before[i]['offset_x'], after[i]['offset_y'] - before[i]['offset_y'])
             for i in after}
    assert len(moved) == 1 and moved != {(0, 0)}, moved


def test_copy_still_takes_the_layer_picked_last(page):
    """Ctrl/Cmd+C copies one layer, the one clicked last; leading the panels
    with a screen does not change which."""
    ids = setup(page)
    rows(page, ids['screen'] + ids['text'])
    page.keyboard.press(f'{MOD}+KeyC')
    assert page.evaluate("() => window.app.clipboard && window.app.clipboard.name") == 'Mix Label'
    rows(page, ids['text'] + ids['screen'])
    page.keyboard.press(f'{MOD}+KeyC')
    assert page.evaluate("() => window.app.clipboard && window.app.clipboard.name") == 'Mix C'


# ── a show saved before this ──────────────────────────────────────────────

def test_a_screen_rotation_an_old_edit_left_on_a_logo_does_nothing(page):
    """Rotating screens with a logo selected used to write the screens'
    rotation on the logo. It never turned the picture, but its selection box
    and its X / Y read as if it had."""
    ids = setup(page)
    got = page.evaluate("""(id) => {
        const app = window.app, r = window.canvasRenderer;
        const l = app.project.layers.find(x => x.id === id);
        const read = () => JSON.stringify([r.getLayerFootprintOffset(l), r.getLayerFootprintOffset(l, 'show'),
                            r.getLayerFootprintInActiveView(l)]);
        const clean = read();
        l.rotation = 90; l.showRotation = 90;
        const stray = read();
        delete l.rotation; delete l.showRotation;
        return [clean, stray];
    }""", ids['image'][0])
    assert got[0] == got[1]


@pytest.mark.skipif(bool(private_fixture_missing(LIVE_SHOW)),
                    reason=str(private_fixture_missing(LIVE_SHOW)))
def test_a_real_show_with_everything_selected(page):
    with open(LIVE_SHOW, encoding='utf-8') as f:
        show = json.load(f)
    show = show.get('project', show)
    ids = setup(page, project=show)
    assert ids['text'] and ids['image'] and len(ids['screen']) > 2
    base = {}
    select(page, ids, 'screens')
    for t in TABS[:6]:
        tab(page, t)
        base[t] = page.evaluate(SHOWN_JS)
    tab(page, 'pixel-map')
    select(page, ids, 'select-all')
    wrong = {}
    for t in TABS[:6]:
        tab(page, t)
        shot(page, f'live-{t}.png')
        diff = differences(page, base[t])
        if diff:
            wrong[t] = sorted(diff)
    assert wrong == {}
    screens = [layer for layer in show['layers'] if (layer.get('type') or 'screen') == 'screen']
    tab(page, 'pixel-map')
    assert page.locator('#cabinet-width').input_value() == str(screens[0]['cabinet_width'])

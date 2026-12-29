"""The screens' own panels in the pretend language (static/js/i18n.js,
?lang=qps; see tests/test_languages_ui.py): every text they draw is
translated, and longer words are neither cut off nor over one another.

* The Screens list: its rows, a group's row, a canvas's row and their menus.
* The Header/Footer tab: the Curve with its other builds and lock
  positions, corners, bends, and why a screen takes no Curve.
* The 3D tab's panel, a field's own menu, the corner picker.
* Choosing a panel, saving a preset, a group's questions, what a copy box is
  for, the quick palettes and the gradients.
* A drop that cannot make a mirror, and the settings two screens differ in.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_screens.py
"""
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import settled  # noqa: E402
from test_corners import reset  # noqa: E402
from test_curve_obj import group_two, idle, open_rigging  # noqa: E402
from test_languages_ui import CUT_JS, _left, _open  # noqa: E402

WALL = {'name': 'WALL', 'columns': 12, 'rows': 4, 'offset_x': 200, 'offset_y': 400, 'extra': {'riggingSizes': [1, 2]}}
LEFT = {'name': 'LEFT', 'columns': 6, 'rows': 4, 'offset_x': 100, 'offset_y': 300, 'extra': {'riggingSizes': [1, 2]}}
RIGHT = dict(LEFT, name='RIGHT', offset_x=100 + 6 * 128)
NAMES = {'WALL', 'LEFT', 'RIGHT', 'WALL A', 'Group 1'}


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    pg = _open(pw_browser, e2e_server + '/?lang=qps')
    pg.route('**/api/native-dialog/**', lambda r: r.fulfill(status=503, body='{}'))
    yield pg
    assert not pg.errors, pg.errors
    pg.context.close()


def fits(page, *roots, cut=True):
    """Nothing English is left under each root, and nothing cut off."""
    found = {}
    for root in roots:
        left = [t for t in _left(page, root) if t.split(': ', 1)[-1] not in NAMES]
        found[root] = left + (page.evaluate(CUT_JS, root) if cut else [])
    assert not any(found.values()), json.dumps(found, ensure_ascii=False, indent=1)


def marked(text):
    """A sentence made at once from texts that are all translated: outside
    the marks stand only names, figures and what sits between sentences."""
    depth, out = 0, ''
    for ch in text:
        if ch == '«':
            depth += 1
        elif ch == '»':
            depth -= 1
        elif not depth:
            out += ch
    assert '«' in text and not any(c.isalpha() for c in out), text


def tab(page, mode):
    page.click(f'#view-tabs .view-tab[data-mode="{mode}"]')
    page.wait_for_timeout(200)


def test_the_screens_list_and_its_menus(page):
    ids = reset(page, (LEFT, RIGHT, WALL))
    group_two(page, ids[:2])
    page.evaluate("""([id]) => { const a = window.app, l = a.project.layers.find(x => x.id === id);
        l.locked = true; l.visible = false; a.renderLayers(); }""", [ids[2]])
    page.evaluate("() => { for (const g of window.app.project.groups) window.app.setGroupExpanded(g.id, true); }")
    fits(page, '#layers-list')
    for button in ('.canvas-menu-btn', '.canvas-add-btn', '.screen-group-menu-btn'):
        page.click(f'#layers-list {button}')
        page.wait_for_selector('.canvas-menu-popup', state='visible')
        fits(page, '.canvas-menu-popup')
        # (the menu listens for Esc from the page's next timer on)
        page.evaluate("() => new Promise(r => setTimeout(r, 0))")
        page.keyboard.press('Escape')
        page.wait_for_selector('.canvas-menu-popup', state='detached')


def test_the_curve_its_other_builds_and_corners(page):
    ids = reset(page, (dict(WALL, extra={**WALL['extra'], 'riggingCurve': {'on': True, 'value': 10}}),))
    open_rigging(page)
    page.click('#rigging-tool-picker [data-tool="auto"]')
    idle(page)
    page.evaluate("() => { document.getElementById('rigging-curve-more').open = true; }")
    page.click('#rigging-curve-lock-edit')
    fits(page, '#rigging-curve')
    page.click('#rigging-curve-lock-cancel')
    # a joint picked on the strip
    page.locator('#rigging-curve-sheet [data-joint]').first.click()
    page.wait_for_selector('#rigging-curve-joint', state='visible')
    fits(page, '#rigging-curve')
    page.click('#rigging-corner-add')
    settled(page, lambda: page.evaluate("(id) => window.app.project.layers.find(l => l.id === id).riggingCorners", ids[0]),
            lambda c: bool(c), 15000)
    idle(page)
    fits(page, '#rigging-curve', '#rigging-corners')


def test_bends_and_a_wall_that_takes_no_curve(page):
    ids = reset(page, (WALL,))
    open_rigging(page)
    page.click('#rigging-tool-picker [data-tool="auto"]')
    idle(page)
    assert page.evaluate("([id]) => window.app.setRiggingBend(window.app.project.layers.find(l => l.id === id), 5, 5)", ids)
    idle(page)
    fits(page, '#rigging-bends', '#rigging-curve', '#rigging-corners')
    marked(page.evaluate("([id]) => window.app.riggingCrewLine(window.app.riggingBentWall(window.app.project.layers.find(l => l.id === id)))", ids))


def test_the_3d_panel_a_field_s_menu_and_the_corner_picker(page):
    ids = reset(page, (LEFT, RIGHT))
    group_two(page, ids)
    tab(page, '3d')
    settled(page, lambda: page.evaluate("() => window.app._s3dState().entries.size"), lambda n: n == 2, 15000)
    page.evaluate("(id) => window.app.setSelectedLayersByIds([id], id)", ids[0])
    page.wait_for_timeout(300)
    fits(page, '#s3d-fields')
    page.click('#s3d-yaw', button='right')
    page.wait_for_selector('#s3d-field-menu')
    fits(page, '#s3d-field-menu')
    page.keyboard.press('Escape')
    page.evaluate("""(id) => { const a = window.app; if (!a._s3dState().corners) document.getElementById('s3d-corners').click();
        a._s3dPickCorner(id, 3.5); }""", ids[0])
    page.wait_for_selector('#s3d-corner-pop', state='visible')
    fits(page, '#s3d-corner-pop')
    page.evaluate("() => { const a = window.app; a._s3dPickCorner(null); if (a._s3dState().corners) document.getElementById('s3d-corners').click(); }")
    tab(page, 'pixel-map')


def test_choosing_a_panel_and_saving_a_preset(page):
    reset(page, (WALL,))
    for mode in ('add', 'replace', 'startup'):
        page.evaluate("""(mode) => window.app.openPresetPicker(
            { mode, layerIds: window.app.project.layers.map(l => l.id) })""", mode)
        page.wait_for_selector('#panel-catalog-list .panel-catalog-row')
        page.wait_for_timeout(200)
        # (the library's own names and figures are what its rows hold)
        fits(page, '#preset-picker-title', '#preset-picker-subtitle', '#preset-picker-summary', '#preset-picker-add',
             '#panel-catalog-count', '#panel-catalog-source-tag', '#preset-picker-list')
        page.evaluate("() => window.app.closePresetPicker()")
    page.evaluate("() => window.app.openPresetSaveModal()")
    page.wait_for_selector('#preset-save-modal', state='visible')
    page.evaluate("""() => { const a = window.app; a._presetSaveExistingNames = ['WALL A']; a._renderPresetSaveExistingList(['WALL A']);
        document.getElementById('preset-save-name').value = 'WALL A'; a.updatePresetSaveWarning(); a.updatePresetSaveConfirmButton(); }""")
    fits(page, '#preset-save-modal')
    page.evaluate("() => window.app.closePresetSaveModal()")


def test_a_group_s_questions_and_what_a_copy_box_is_for(page):
    ids = reset(page, (LEFT, dict(RIGHT, extra={**RIGHT['extra'], 'bitDepth': 10, 'powerVoltage': 208})))
    page.evaluate("""(ids) => { const a = window.app, ls = ids.map(id => a.project.layers.find(l => l.id === id));
        a.openGroupSettingsDialog(ls, a.validateGroupSettings(ls)); }""", ids)
    page.wait_for_selector('#group-settings-modal', state='visible')
    fits(page, '#group-settings-modal')
    page.evaluate("() => { document.getElementById('group-settings-modal').style.display = 'none'; }")
    page.evaluate("""(ids) => { const a = window.app, ls = ids.map(id => ({ ...a.project.layers.find(l => l.id === id) }));
        ls[0].locked = true; a.askGroupLock(ls); }""", ids)
    fits(page, '#group-lock-modal')
    page.evaluate("() => window.app.closeGroupLockDialog()")
    page.evaluate("""() => { window.app.askCopyRole({ copyTrunkList: [{ trunkTitle: 'OPT 3', copiesTitle: 'OPT 1' }] }); }""")
    page.wait_for_selector('#copy-role-modal', state='visible')
    fits(page, '#copy-role-modal')
    page.evaluate("() => window.app._closeCopyRole(null)")


def test_a_box_s_copy_and_plug_strips_in_its_gear(page):
    page.evaluate("""() => {
        const a = window.app, pop = document.createElement('div');
        pop.id = 'hw-gear-popover';
        pop.dataset.test = '1';
        pop.style.cssText = 'position: fixed; left: 40px; top: 40px; display: block; padding: 10px;';
        const proc = { id: 'p1', cardBased: true, form: 'chassis', slots: [] };
        const ports = [1, 2, 3, 4].map(n => ({ number: n, plug: n < 3 ? 'card' : 'box' }));
        pop.append(a._buildBoxCopyRoleStrip(proc, { id: 'b1', copyRole: 'mirror' }),
            a._buildPortPlugStrip(proc, { id: 'c1' }, ports[0]),
            a._buildCardPlugRows(proc, { id: 'c1', plugChoicePorts: 4, ports, cvts: [{ id: 'b2', portCount: 4, firstPort: 1, trunkTitle: 'OPT 1' }] }));
        document.body.appendChild(pop);
    }""")
    try:
        fits(page, '#hw-gear-popover[data-test]')
        # (a segment's words past its edge would end in dots)
        short = page.evaluate("""() => [...document.querySelectorAll('#hw-gear-popover[data-test] button')]
            .filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)""")
        assert short == []
    finally:
        page.evaluate("() => document.querySelector('#hw-gear-popover[data-test]').remove()")


def test_the_palettes_and_gradients(page):
    reset(page, (WALL,))
    # (a swatch's tooltip is its two colors, which are figures)
    page.evaluate("() => document.querySelectorAll('#quick-palette-swatches .qp-swatch').forEach(b => b.removeAttribute('title'))")
    fits(page, '#quick-palette-swatches', '#quick-palette-note')
    page.evaluate("""() => { const a = window.app; document.getElementById('gradient-controls').style.display = '';
        a.refreshGradientPresetDropdown(); document.getElementById('gradient-preset-menu').style.display = 'block'; }""")
    fits(page, '#gradient-preset-menu')
    page.evaluate("() => { window.app._closeGradientPresetMenu(); }")


def test_why_a_screen_is_no_mirror_of_another(page):
    """The refusals and the differences, each a whole sentence."""
    ids = reset(page, (LEFT, dict(RIGHT, extra={**RIGHT['extra'], 'bitDepth': 10, 'frameRate': 30,
                                                 'flowPattern': 'br-v', 'portMappingMode': 'max-capacity'}), WALL))
    said = page.evaluate("""(ids) => { const a = window.app, [l, r, w] = ids.map(id => a.project.layers.find(x => x.id === id));
        return [...a._mirrorSettingDifferences(l, r), a._mirrorDropRefusal(l, l), a._mirrorDropRefusal(w, l),
            a._mirrorErrorText({ ...l, dataMirrorOf: w.id }), a._mirrorFlowWords('tl-h-z'), a._deleteCanvasConfirmText(a.project.canvases[0])]; }""", ids)
    assert len(said) >= 9, said
    for text in said:
        marked(text)


def test_no_text_is_read_too_early_or_missing_from_the_list(page):
    """Last here: every text the panels brought up."""
    seen = page.evaluate("() => ({ early: [...lrdI18n.seen.early], unlisted: [...lrdI18n.seen.unlisted] })")
    assert seen == {'early': [], 'unlisted': []}

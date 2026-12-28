"""Power in another language (app-power.js, app-distro-systems.js,
app-services.js, app-phase-balance.js, app-dock-cable-sheets.js), read in the
pretend language of test_languages_ui.py.

* A distro's gear, a service's, the Balance window, the phase leg help and a
  distro's cable list: every word is translated, none is cut off.
* The lines under the Amperage fold in the panel, and a pick list is as wide
  as its longest choice.
* A box's cable sheet, its fiber editor and the New TAC steps: longer words
  are not cut off.
* The log stays in English whatever the page shows.

Run:
    <venv python> scripts/run_tests.py --files tests/test_languages_power.py
"""
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_distro_panel_fit import FIT_JS  # noqa: E402
from test_fiber_cables import OPEN_SHEET_JS, SEED_JS as FIBER_SEED_JS  # noqa: E402
from test_languages_ui import CUT_JS, _left, _open  # noqa: E402
from test_services import SEED_JS, SETUP_JS, SVC, US  # noqa: E402

# The show's own names, the inputs' and the outputs' (never translated),
# and the panel shell's ×, which is every gear's.
NAMES = {'SL', 'SR', 'CUSTOM', 'HOUSE', 'WALL A', 'WALL B', 'SL · 400 A', 'SR · 60 A', 'CUSTOM · 200 A',
         'HOUSE · 30 A · 120/208V 3φ', '6 × 120V Edison', 'L21-30 Edison', 'Edison / TRUE1 / powerCON',
         'placeholder: 400 A Distro', 'placeholder: 200 A Distro', 'title: Close', 'aria-label: Close'}


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _words(pg, root):
    return [t for t in _left(pg, root) if t not in NAMES]


@pytest.fixture(scope="module")
def power(e2e_server, pw_browser):
    """Two plain distros and one with outputs of its own, all on a service,
    their screens at 120 V."""
    pg = _open(pw_browser, e2e_server + '/?lang=qps')
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(500)
    pg.click('.view-tab[data-mode="power"]')
    face = pg.evaluate("() => window.app.builtInDistroPresets().find(p => p.id === 'us-200-4soca-3dup')")
    distros = [US('d1', 'SL'), US('d2', 'SR', 60),
               {'id': 'd3', 'name': 'CUSTOM', 'ratingA': 200, 'system': face['system'], 'input': face['input'],
                'outputRows': face['rows']}]
    for d in distros:
        d['serviceId'] = 's1'
    pg.evaluate(SETUP_JS, {'distros': distros, 'services': [SVC(rating=30)],
                           'assign': [['WALL A', 0, 2, 'd1'], ['WALL A', 3, 6, 'd2'], ['WALL B', 0, 0, 'd2']]})
    pg.evaluate("async () => { await window.app._layerSavesSettled(); }")
    pg.wait_for_function("() => document.querySelector('[data-hwpop=\"service-s1\"]')")
    pg.add_style_tag(content='body * { letter-spacing: 0.3px !important; }')
    yield pg
    seen = pg.evaluate("() => ({ early: [...lrdI18n.seen.early], unlisted: [...lrdI18n.seen.unlisted] })")
    assert seen == {'early': [], 'unlisted': []}
    assert not pg.errors, pg.errors
    pg.context.close()


@pytest.mark.parametrize('key', ['distro-d1', 'distro-d3', 'service-s1'])
def test_a_gear_is_translated_and_fits(power, key):
    power.evaluate("""(key) => { window.app._hwPopoverClose();
        const gear = document.querySelector(`[data-hwpop="${key}"]`);
        gear.scrollIntoView({ block: 'nearest' }); gear.click(); }""", key)
    power.wait_for_selector('#hw-gear-popover', state='visible')
    try:
        assert _words(power, '#hw-gear-popover') == []
        assert power.evaluate(CUT_JS, '#hw-gear-popover') == []
        assert power.evaluate(FIT_JS)['problems'] == []
    finally:
        power.evaluate("() => window.app._hwPopoverClose()")


@pytest.mark.parametrize('show, modal', [
    ("showBalanceDialog('d1')", '#balance-modal'), ("showBalanceDialog('d2')", '#balance-modal'),
    ('showPhasingHelp()', '#phasing-help-modal')])
def test_the_balance_window_and_the_phase_leg_help_are_translated(power, show, modal):
    power.evaluate(f"() => {{ window.app.{show}; }}")
    power.wait_for_selector(modal, state='visible')
    try:
        # (a sentence's own bold and italic words count with the sentence)
        left = [t for t in _words(power, modal) if modal == '#balance-modal']
        assert left == []
        cut = [t for t in power.evaluate(CUT_JS, modal) if not t.startswith('over one another')]
        assert cut == []
    finally:
        power.evaluate("(sel) => document.querySelector(sel).remove()", modal)


def test_a_distro_s_cable_list_is_translated_and_fits(power):
    power.click('#hw-dock-distro-lists')
    try:
        for distro in ('d1', 'd2', 'd3'):
            root = f'[data-lrd-distro-list="{distro}"]'
            power.wait_for_selector(root, state='attached')
            assert [t for t in _words(power, root) if not t.startswith(('SL', 'SR', 'CUSTOM'))] == [], distro
            assert power.evaluate(CUT_JS, root) == [], distro
    finally:
        power.click('#hw-dock-distro-lists')


def test_the_amperage_s_lines_fold_and_its_list_is_wide_enough(power):
    power.evaluate("() => { const a = window.app; a.selectLayer(a.project.layers[0]); }")
    power.wait_for_function("() => document.getElementById('power-amperage-usable').textContent.includes('«')")
    out = power.evaluate("""() => {
        const line = document.getElementById('power-amperage-usable'), row = line.parentElement;
        const list = document.getElementById('power-amperage-select');
        const over = document.getElementById('power-amperage-over');
        const face = document.createElement('span');
        face.style.cssText = `position:absolute; white-space:nowrap; font:${getComputedStyle(list).font}`;
        face.textContent = list.options[list.options.length - 1].textContent;
        document.body.appendChild(face);
        const need = face.getBoundingClientRect().width;
        face.remove();
        return { line: line.scrollWidth <= row.clientWidth + 1, over: over.textContent, need, list: list.clientWidth };
    }""")
    assert out['line'] and out['over'].startswith('«'), out
    assert out['list'] > out['need'], out


def test_the_log_stays_in_english(power):
    """The power lines a change writes are read by whoever helps with a
    show, in one language."""
    lines = power.evaluate("""async () => {
        const app = window.app, bodies = [], real = navigator.sendBeacon;
        navigator.sendBeacon = (url, blob) => { bodies.push(blob.text()); return true; };
        const read = async () => (await Promise.all(bodies)).map(t => JSON.parse(t))
            .filter(l => /^(power|circuit)_/.test(l.action));
        try {
            const wall = app.project.layers.find(l => l.name === 'WALL A');
            wall.panelWatts = 150;
            app.updateLayers([wall], true, 'Set Panel Watts');
            app.getSocaPlan(wall);
            for (let n = 0; n < 100 && !(await read()).some(l => l.action === 'power_auto_planned'); n++) {
                await new Promise(r => setTimeout(r, 100));
            }
            return { said: await read(), lang: lrdI18n.lang(), word: _t('Remove distro') };
        } finally { navigator.sendBeacon = real; }
    }""")
    assert lines['lang'] == 'qps' and lines['word'].startswith('«'), lines
    assert any(line['action'] == 'power_auto_planned' for line in lines['said']), lines
    assert not [line for line in lines['said'] if '«' in json.dumps(line, ensure_ascii=False)], lines['said']


def test_longer_words_fit_a_box_s_cable_sheet(e2e_server, pw_browser):
    pg = _open(pw_browser, e2e_server + '/?lang=qps', (1700, 950))
    try:
        pg.click('.view-tab[data-mode="data-flow"]')
        ids = pg.evaluate(FIBER_SEED_JS)
        pg.wait_for_timeout(500)
        tac, mtp, wizard = ids['boxes'][:3]
        pg.evaluate("""async ([tac, mtp]) => { const app = window.app;
            const make = (kind, box, more) => app.createFiberCable(
                { kind, link: { boxId: box, key: 'p1' }, ft: 100, strands: 12, ...more }, 'New Fiber');
            await make('tac', tac, { connector: 'ST' });
            await make('mtp', mtp, { polarity: 'B' });
            await app.refreshProcessors(); }""", [tac, mtp])
        steps = [(tac, {'_fiberEdit': {'boxId': tac, 'key': 'p1'}}), (mtp, {'_fiberEdit': {'boxId': mtp, 'key': 'p1'}})]
        steps += [(wizard, {'_fiberWizard': {'boxId': wizard, 'key': 'p1', 'kind': kind, 'step': step, 'strands': 12,
                                             'copper': 'Cat6A'}})
                  for kind, step in (('tac', 'strands'), ('mtp', 'ft'), ('tac', 'connector'))]
        for box, state in steps:
            assert pg.evaluate(OPEN_SHEET_JS, box), box
            pg.evaluate("(state) => { Object.assign(window.app, state); window.app.renderHardwareDock(); }", state)
            root = f'[data-lrd-cable-sheet="cvt:{box}"]'
            pg.wait_for_selector(root, state='attached')
            pg.wait_for_timeout(200)
            assert pg.evaluate(CUT_JS, root) == [], json.dumps(state)
            assert pg.evaluate("(sel) => document.querySelector(sel).textContent.includes('«')", root)
        assert not pg.errors, pg.errors
    finally:
        pg.context.close()

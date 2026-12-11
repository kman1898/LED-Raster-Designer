"""The Power Settings controls show what is stored after an undo.

A dropdown keeps the focus after its pick, and the panel skipped whatever
had the focus when it was brought up to date. So Max splitter picked to
2fer and undone went on reading 2fer with 3fer stored: lowering the watts
then packed 3fers under a box that said 2fer, and picking 2fer again did
nothing, since the box already read it. The breakout, panel input,
brackets and supply harmonics controls had the same skip.

Only a field with typing not yet committed keeps its text now
(_fieldHeldForTyping).

Run locally:
    python -m pytest tests/test_power_settings_after_undo.py -v --browser chromium
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_nfer_custom_rulings import (  # noqa: E402,F401 - fixtures
    _guard, page, landed, make,
)

STORED_JS = """(key) => {
    const a = window.app, l = a.currentLayer;
    return { ways: String(a.getPowerSplitters(l).maxWays),
             breakout: a.getPowerBreakout(l).id,
             brackets: l.showSocaBrackets === true,
             show: a.showSupplyHarmonics().id,
             own: l.supplyHarmonics ? String(l.supplyHarmonics) : '' }[key];
}"""


def stored(page, key):
    return page.evaluate(STORED_JS, key)


def undo(page):
    page.keyboard.press('Control+z')
    page.wait_for_timeout(50)
    landed(page)


@pytest.fixture()
def wall(page):
    """One 6 x 5 screen sharing up to a 3fer, at watts where only two
    columns fit a circuit (208 V x 20 A held to 80%: 3328 W)."""
    ids = make(page, [dict(name='Wall', columns=6, rows=5)])
    page.evaluate("""(id) => { const a = window.app;
        a.setSelectedLayersByIds([id], id);
        const l = a.currentLayer;
        l.powerVoltage = 208; l.powerAmperage = 20; l.panelWatts = 300;
        l.powerFlowPattern = 'tl-v'; l.powerOrganized = true;
        l.powerSplitters = { enabled: true, maxWays: 3, manual: { merge: [], split: [] } };
        a.updateLayers([l]); a.loadLayerToInputs();
        a.refreshSplitterPanel(); a.refreshSocaRuns();
        a.resetHistory('Wall');
        document.querySelectorAll('#power-splitters-maxways, #power-harmonics-show').forEach(el => {
            for (let p = el.parentElement; p; p = p.parentElement) {
                if (p.tagName === 'DETAILS') p.open = true;
            } });
        a._expandSectionsFor(document.getElementById('power-splitters-maxways'));
        a._expandSectionsFor(document.getElementById('power-harmonics-show')); }""", ids[0])
    landed(page)
    return ids[0]


def widest(page):
    """The most runs any circuit of the screen joins."""
    return page.evaluate("""() => { const a = window.app, l = a.currentLayer;
        a.calculatePowerAssignments(l);
        return Math.max(...(l._powerCircuitRuns || []).map(r => r.length)); }""")


def test_max_splitter_reads_3fer_after_undo_and_2fer_can_be_picked_again(page, wall):
    box = page.locator('#power-splitters-maxways')
    assert box.input_value() == '3'
    assert widest(page) == 2, 'at these watts only two columns fit'

    box.focus()
    box.select_option('2')
    landed(page)
    assert stored(page, 'ways') == '2'
    undo(page)
    assert stored(page, 'ways') == '3'
    assert box.input_value() == '3', 'the box still shows the pick the undo took back'

    # picked again, it takes, and lower watts keep to it
    box.select_option('2')
    landed(page)
    assert stored(page, 'ways') == '2'
    watts = page.locator('#power-panel-watts')
    watts.fill('150')
    watts.press('Enter')
    landed(page)
    assert page.evaluate("() => window.app.currentLayer.panelWatts") == 150
    assert box.input_value() == '2' == stored(page, 'ways')
    assert widest(page) == 2, 'a 3fer was packed with Max splitter at 2fer'


@pytest.mark.parametrize('field,key,pick', [
    ('power-breakout-type', 'breakout', 'l620'),
    ('power-harmonics-show', 'show', None),
    ('power-harmonics-screen', 'own', None),
])
def test_a_dropdown_reads_the_stored_value_after_undo(page, wall, field, key, pick):
    box = page.locator(f'#{field}')
    was = box.input_value()
    if pick is None or not page.evaluate(
            "([f, v]) => [...document.getElementById(f).options].some(o => o.value === v && !o.disabled)",
            [field, pick]):
        pick = page.evaluate("""(f) => { const s = document.getElementById(f);
            return [...s.options].find(o => !o.disabled && o.value && o.value !== s.value
                && o.value !== 'custom').value; }""", field)
    box.focus()
    box.select_option(pick)
    landed(page)
    assert stored(page, key) == pick
    undo(page)
    assert stored(page, key) == was
    assert box.input_value() == was


def test_the_brackets_tick_follows_undo(page, wall):
    tick = page.locator('#show-soca-brackets')
    assert not tick.is_checked()
    tick.focus()
    page.keyboard.press('Space')
    landed(page)
    assert stored(page, 'brackets') is True
    undo(page)
    assert stored(page, 'brackets') is False
    assert not tick.is_checked()


def test_a_splitter_size_being_typed_is_left_alone_until_it_is_committed(page, wall):
    page.locator('#power-splitters-maxways').select_option('custom')
    landed(page)
    size = page.locator('#power-splitters-maxways-custom')
    assert size.input_value() == '5'
    size.focus()
    size.press('Control+a')
    page.keyboard.type('6')
    page.evaluate("() => window.app.refreshSplitterPanel()")
    assert size.input_value() == '6', 'typing was snapped back by a refresh'
    size.press('Enter')
    landed(page)
    assert stored(page, 'ways') == '6'
    size.focus()
    size.press('ArrowUp')
    landed(page)
    assert stored(page, 'ways') == '7'
    undo(page)
    assert size.input_value() == stored(page, 'ways') == '6'

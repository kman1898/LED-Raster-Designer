"""The arrow keys draw a screen's path only where the path shows.

With a custom screen picked they add the next cabinet to its data port on the
Data tab and to its circuit on the Power tab. On Pixel Map, Cabinet ID, Show
Look and Header/Footer they added one to the data port all the same, where
nothing showed it. A screen that is hidden is not drawn on either.

Run:
    <venv python> scripts/run_tests.py --files tests/test_arrow_keys_by_tab.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app  # noqa: E402

KEYS = ('ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Shift+ArrowRight')


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


SEED_JS = """async () => {
    const a = window.app, j = (m, u, b) => fetch(u, {method: m, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b)}).then(r => r.json());
    const made = await j('POST', '/api/layer/add', {name: 'WALL', columns: 6, rows: 4, cabinet_width: 100, cabinet_height: 100});
    await j('PUT', `/api/layer/${made.id}`, {flowPattern: 'custom', customPortIndex: 1, customPortPaths: {1: [{row: 1, col: 1}]},
        powerFlowPattern: 'custom', powerCustomIndex: 1, powerCustomPaths: {1: [{row: 1, col: 1}]}});
    a.project = await fetch('/api/project').then(r => r.json());
    a.dedupeProjectLayers('arrow_keys_by_tab');
    const l = a.project.layers.find(x => x.id === made.id);
    a.selectLayer(l); a.renderLayers(); a.resetHistory('Initial State');
    return [l.id, a.isCustomFlowEditing(l), a.isCustomPowerEditing(l)];
}"""

READ_JS = """(id) => { const l = window.app.project.layers.find(x => x.id === id), cells = (p) => ((p || {})[1] || []).map(s => [s.row, s.col]);
    return { data: cells(l.customPortPaths), power: cells(l.powerCustomPaths) }; }"""

START = {'data': [[1, 1]], 'power': [[1, 1]]}


def show(page):
    rig.build(page, {'procs': [], 'cables': []}, tab=False)
    wall, data, power = page.evaluate(SEED_JS)
    assert data and power, 'both paths are open for drawing'
    return wall


def go(page, tab):
    page.evaluate("() => { if (document.activeElement) document.activeElement.blur(); }")
    page.click(f'[data-mode="{tab}"]')
    page.wait_for_timeout(250)


def press(page, key):
    page.keyboard.press(key)
    page.wait_for_timeout(60)


def tabs(page):
    return page.evaluate("() => [...new Set([...document.querySelectorAll('[data-mode]')].filter(b => b.getClientRects().length).map(b => b.dataset.mode))]")


def test_only_the_data_and_power_tabs_draw(page):
    """Every tab the app shows, one the list does not name included."""
    wall = show(page)
    others = [t for t in tabs(page) if t not in ('data-flow', 'power')]
    assert {'pixel-map', 'cabinet-id', 'show-look', '3d', 'fiber-plan', 'idm'} <= set(others), others
    drew = []
    for tab in others:
        go(page, tab)
        for key in KEYS:
            press(page, key)
        if page.evaluate(READ_JS, wall) != START:
            drew.append(tab)
            wall = show(page)
    assert drew == [] and page.errors == []


@pytest.mark.parametrize('tab, mine', [('data-flow', 'data'), ('power', 'power')])
def test_each_draws_its_own_path(page, tab, mine):
    wall = show(page)
    go(page, tab)
    press(page, 'ArrowRight')
    press(page, 'ArrowDown')
    assert page.evaluate(READ_JS, wall) == {**START, mine: [[1, 1], [1, 2], [2, 2]]} and page.errors == []


@pytest.mark.parametrize('tab', ['data-flow', 'power'])
def test_a_hidden_screen_is_not_drawn(page, tab):
    wall = show(page)
    go(page, tab)
    page.evaluate("(id) => { const a = window.app; a.project.layers.find(l => l.id === id).visible = false; a.renderLayers(); window.canvasRenderer.render(); }", wall)
    for key in KEYS:
        press(page, key)
    assert page.evaluate(READ_JS, wall) == START and page.errors == []


def test_in_3d_the_keys_still_move_the_screen(page):
    """What they are for there, and only that."""
    wall = show(page)
    go(page, '3d')
    page.wait_for_timeout(1500)
    page.evaluate("(id) => window.app.setSelectedLayersByIds([id], id)", wall)
    page.mouse.move(5, 5)
    press(page, 'ArrowRight')
    page.wait_for_function("(id) => !!window.app.project.layers.find(x => x.id === id).stage3d", arg=wall, timeout=10000)
    assert page.evaluate(READ_JS, wall) == START and page.errors == []

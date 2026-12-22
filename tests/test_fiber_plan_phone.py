"""Patch on a phone, from the Fiber Plan tab.

The owner: "we need patch from phone option on fiber page". The QR code of
the fiber patch page (app-fiber-phone.js) opened only from a breakout box's
cable sheet and the Strands window. On the tab it opens from the toolbar,
a selected fiber's side panel and a fiber's right-click menu: on that
fiber, with the show's other fibers in the dialog's list. A Cat snake has
no strands to patch and is never offered; a show with no fiber says so.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_phone.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app  # noqa: E402
from fiber_plan_rig import SX40, at, bubble, hush, steps, toast  # noqa: E402

# an SX40 comes with its XDs on it
SNAKE = {'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 2, 'name': 'Cat6A A'}
SPEC = {'procs': [{'name': 'MAIN', 'device': SX40}],
        'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}, SNAKE],
        'links': [[0, 'p1', 0, [1, 2]], [1, 'p1', 1, [1, 2]], [2, 'p1', 2, [1]]]}

DIALOG = """() => {
    const m = document.getElementById('idm-phone-modal');
    if (!m || m.style.display === 'none') return null;
    const s = document.getElementById('idm-phone-target');
    return { title: document.getElementById('idm-phone-title').textContent,
             names: [...s.options].map(o => o.textContent), on: s.value };
}"""


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


def _dialog(page):
    page.wait_for_function("""() => { const b = document.querySelector('#idm-phone-modal .idm-phone-body');
        return b && b.offsetParent && !b.hasAttribute('aria-busy'); }""")
    got = page.evaluate(DIALOG)
    page.keyboard.press('Escape')
    assert page.evaluate(DIALOG) is None
    return got


def test_the_toolbar_opens_the_code_on_the_selected_fiber(page):
    ids = rig.build(page, SPEC)
    tac, mtp, _ = ids['cables']
    n = steps(page)
    page.click('[data-fp-tool="phone"]')
    assert _dialog(page) == {'title': 'Patch on a phone', 'names': ['TAC A', 'MTP A'], 'on': f'cable={tac}'}
    page.mouse.click(*at(page, bubble(mtp)))
    page.click('[data-fp-tool="phone"]')
    assert _dialog(page) == {'title': 'Patch on a phone', 'names': ['MTP A', 'TAC A'], 'on': f'cable={mtp}'}
    # looking at a code changes nothing in the show
    assert steps(page) == n
    assert page.errors == []


def test_a_fibers_side_panel_and_right_click_open_its_own_code(page):
    ids = rig.build(page, SPEC)
    tac, mtp, snake = ids['cables']
    page.mouse.click(*at(page, bubble(mtp)))
    page.click('#fp-inspector [data-fp-act="phone"]')
    assert _dialog(page)['on'] == f'cable={mtp}'
    page.mouse.click(*at(page, bubble(tac)), button='right')
    page.click('#fp-ctx [data-m="phone"]')
    assert _dialog(page)['on'] == f'cable={tac}'
    # a Cat snake has no strands: neither place offers it
    page.mouse.click(*at(page, bubble(snake)))
    assert page.locator('#fp-inspector .fp-big').inner_text() == 'Cat6A A'
    assert page.locator('#fp-inspector [data-fp-act="phone"]').count() == 0
    page.mouse.click(*at(page, bubble(snake)), button='right')
    page.wait_for_selector('#fp-ctx')
    assert page.locator('#fp-ctx [data-m="phone"]').count() == 0
    page.keyboard.press('Escape')
    assert page.errors == []


def test_a_show_with_no_fiber_says_so(page):
    rig.build(page, {**SPEC, 'cables': [SNAKE], 'links': []})
    hush(page)
    page.click('[data-fp-tool="phone"]')
    assert toast(page) == 'No fibers yet. Add a fiber first, then patch it from a phone.'
    assert page.evaluate(DIALOG) is None
    assert page.errors == []

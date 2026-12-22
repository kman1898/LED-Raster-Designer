"""The name the Fiber Plan suggests for a new fiber.

The owner, 2026-12-21: "the fiber type should change the autonamer by
default. right now choosing mtp shows tac A by default. and a second MTP
should be MTP B etc."

* Every window on the tab that makes a fiber suggests the show's next name
  for the kind picked, and changes it as the kind is switched; each kind
  counts on its own letters.
* What is shown is what is saved, untouched too: the server's one rule for
  a new cable's name (processor_catalog fiber_default_name), the Data tab's.
* A typed name stays through a switch; clearing it brings the suggestion
  back.
* Auto patch names a new fiber for its processor, never a name in use.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_names.py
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
from fiber_plan_rig import SX40, around, at, bubble, dot, drag, links, outs, quiet, suggested  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


def test_the_names_the_server_gives(client):
    def names(**kw):
        return client.get('/api/fiber-cables/names', query_string=kw).get_json()['names']
    assert names() == {'tac': 'TAC A', 'mtp': 'MTP A', 'opticalcon-duo': 'DUO 1', 'opticalcon-quad': 'QUAD 1'}
    for body in ({'kind': 'tac', 'strands': 12}, {'kind': 'mtp', 'strands': 24}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP C'}, {'kind': 'opticalcon-duo'}):
        want = body.get('name') or names()[body['kind']]
        made = client.post('/api/fiber-cables', json=body).get_json()['fiberCables'][-1]
        assert made['name'] == want
    assert names() == {'tac': 'TAC B', 'mtp': 'MTP B', 'opticalcon-duo': 'DUO 2', 'opticalcon-quad': 'QUAD 1'}
    assert names(skip=['TAC B', 'TAC C'])['tac'] == 'TAC D'


SX = {'beaches': ['Truss'], 'procs': [{'name': 'SX', 'device': SX40}],
      'cables': [{'kind': 'tac', 'strands': 24, 'name': 'TAC A'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}]}


def _cables(page):
    return page.evaluate("() => window.app.getFiberCables().map(c => [c.name, c.kind])")


def _ok(page):
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)


def test_the_add_fiber_window_follows_the_kind(page):
    rig.build(page, SX)
    ports = outs(page)
    pick = lambda kind: page.click(f'#fp-modal-host [data-fp-q="kind"][data-v="{kind}"]')  # noqa: E731
    drag(page, dot(ports[0][0]), *around(page, dot(ports[0][0]), dot(ports[0][1])))
    page.click('#fp-modal-host [data-fp-q="cable"][data-v="new"]')
    assert suggested(page) == 'TAC B'
    for kind, name in (('mtp', 'MTP B'), ('opticalcon-duo', 'DUO 1'), ('opticalcon-quad', 'QUAD 1'), ('tac', 'TAC B')):
        pick(kind)
        assert suggested(page) == name
    # typed: it stays; cleared: the suggestion is back
    page.fill('#fp-new-name', 'SPINE')
    pick('mtp')
    assert page.input_value('#fp-new-name') == 'SPINE'
    page.fill('#fp-new-name', '')
    assert suggested(page) == 'MTP B'
    _ok(page)
    assert _cables(page)[-1] == ['MTP B', 'mtp'] and links(page)[ports[0][1]][1] == [1, 2]
    # and the next
    drag(page, dot(ports[1][0]), *around(page, dot(ports[1][0]), dot(ports[1][1])))
    page.click('#fp-modal-host [data-fp-q="cable"][data-v="new"]')
    pick('mtp')
    assert suggested(page) == 'MTP C'
    page.fill('#fp-new-name', 'SPINE')
    _ok(page)
    assert _cables(page)[-1] == ['SPINE', 'mtp']


def test_the_change_fiber_window_and_patch_led_screen(page):
    rig.build(page, SX)
    assert page.evaluate(FEED_JS) == 1
    rig.open_tab(page)
    ports = outs(page)
    page.mouse.click(*at(page, dot(ports[0][0])), button='right')
    page.locator('#fp-ctx [data-fp-change]').first.hover()
    page.locator('#fp-ctx [data-fp-change]').first.locator('[data-fp-to="new"]').click()
    assert suggested(page) == 'TAC B'
    page.click('#fp-modal-host [data-fp-q="kind"][data-v="mtp"]')
    assert suggested(page) == 'MTP B'
    page.click('#fp-modal-host [data-fp-m="cancel"]')
    page.click('[data-fp-tool="patch-screen"]')
    page.click('#fp-modal-host [data-fp-q="pcable"][data-v="new"]')
    assert suggested(page) == 'TAC B'
    _ok(page)
    assert _cables(page)[-1] == ['TAC B', 'tac'] and links(page)[ports[0][1]][1] == [1, 2]


def test_the_size_windows_of_a_drag_through_a_location(page):
    ids = rig.build(page, {**SX, 'cables': [{'kind': 'tac', 'strands': 24, 'name': 'TAC A'}, {'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}],
                           'links': [[1, 'p1', 0, [1, 2]], [2, 'p1', 1, [1, 2]]]})
    ports = outs(page)
    truss = f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'
    x, y = at(page, truss)
    top = page.locator('#fp-canvas').bounding_box()['y'] + 6
    start = at(page, dot(ports[0][0]))
    page.mouse.move(*start)
    page.mouse.down()
    for px, py in ((start[0] + 6, top), (x, top), (x, y), (x, top), (at(page, dot(ports[0][1]))[0] - 6, top), at(page, dot(ports[0][1]))):
        page.mouse.move(px, py, steps=8)
    page.mouse.up()
    page.wait_for_selector('#fp-modal-host #fp-new-name')
    assert suggested(page) == 'TAC B'
    page.click('#fp-modal-host [data-fp-m="ok"]')
    page.wait_for_function("() => { const p = document.querySelector('#fp-modal-host .fp-modal p'); return p && /to /.test(p.textContent) && /Truss to/.test(p.textContent); }")
    assert suggested(page) == 'TAC C'
    _ok(page)
    assert [n for n, _ in _cables(page)] == ['TAC A', 'MTP A', 'TAC B', 'TAC C']


def test_a_barrel_let_go_on_a_box_and_a_loose_fiber(page):
    ids = rig.build(page, SX)
    ports = outs(page)
    drag(page, dot(ports[0][0]), bubble(ids['cables'][0]))
    drag(page, dot(f"cab:{ids['cables'][0]}:r:0"), f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]')
    drag(page, dot('barr:bar1:0'), dot(ports[0][1]))
    assert suggested(page) == 'TAC B'
    page.fill('#fp-new-name', 'TO BOX')
    _ok(page)
    assert _cables(page)[-1][0] == 'TO BOX' and links(page)[ports[0][1]][1] == [1, 2]
    page.click('[data-fp-tool="tac-4"]')
    quiet(page)
    assert _cables(page)[-1][0] == 'TAC B'


def test_auto_patch_names_a_fiber_for_its_processor_and_never_twice(page):
    for name in ('TAC E', 'tac e'):
        rig.build(page, {'procs': [{'name': 'E', 'device': SX40}], 'cables': [{'kind': 'tac', 'strands': 4, 'name': name}]})
        page.evaluate("() => { window.app._fpAutoPatchAll(true); }")
        page.wait_for_function("() => !window.app._fpUnpatched().length")
        quiet(page)
        assert [n for n, _ in _cables(page)] == [name, 'TAC A']
    rig.build(page, {'procs': [{'name': 'E', 'device': SX40}], 'cables': []})
    page.evaluate("() => { window.app._fpAutoPatchAll(true); }")
    page.wait_for_function("() => !window.app._fpUnpatched().length")
    quiet(page)
    assert _cables(page) == [['TAC E', 'tac']] and page.errors == []

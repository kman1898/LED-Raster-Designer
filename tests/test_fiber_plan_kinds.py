"""Every kind of fiber the app has can be made on the Fiber Plan (owner,
2026-12-22: "we need all the options that exist"): one click in the toolbar
for the usual sizes, Other fiber for the rest, and the same kinds in the
windows that make a fiber in the middle of a drag. They offered TACs only.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_kinds.py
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
from fiber_plan_rig import SX40, bubble, dot, drag, ends, links, outs, quiet, steps, strand, undo  # noqa: E402

SX = {'procs': [{'name': 'MAIN', 'device': SX40}], 'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}], 'beaches': ['TRUSS']}
KINDS = [('tac-4', 'tac', 4, 'TAC B'), ('tac-8', 'tac', 8, 'TAC B'), ('tac-12', 'tac', 12, 'TAC B'), ('tac-24', 'tac', 24, 'TAC B'),
         ('mtp-8', 'mtp', 8, 'MTP A'), ('mtp-12', 'mtp', 12, 'MTP A'), ('mtp-24', 'mtp', 24, 'MTP A'),
         ('opticalcon-duo', 'opticalcon-duo', 2, 'DUO 1'), ('opticalcon-quad', 'opticalcon-quad', 4, 'QUAD 1')]


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


def cables(page):
    return page.evaluate("() => (window.app.project.fiberCables || []).map(c => [c.kind, window.app.fiberStrandPositions(c).length, c.name])")


def pick(page, group, value):
    page.click(f'#fp-modal-host [data-fp-q="{group}"][data-v="{value}"]')


def ok(page):
    page.click('#fp-modal-host [data-fp-m="ok"]')
    quiet(page)


def offered(page, group):
    return page.evaluate("(g) => [...document.querySelectorAll(`#fp-modal-host [data-fp-q=\"${g}\"] b`)].map(b => b.textContent)", group)


@pytest.mark.parametrize('tool,kind,count,name', KINDS)
def test_one_click_makes_each_kind_ready_to_wire(page, tool, kind, count, name):
    rig.build(page, SX)
    out, box_in = outs(page)[0]
    page.click(f'[data-fp-tool="{tool}"]')
    quiet(page)
    assert cables(page)[1:] == [[kind, count, name]] and steps(page) == 1
    made = page.evaluate("() => window.app.project.fiberCables[1].id")
    drag(page, dot(out), bubble(made))
    drag(page, strand(made, 1, 'r'), dot(box_in))
    assert links(page)[box_in][0] == made and page.errors == []
    for _ in range(steps(page)):
        undo(page)
    assert len(cables(page)) == 1


def test_other_fiber_makes_any_size(page):
    rig.build(page, SX)
    page.click('[data-fp-tool="other-fiber"]')
    assert offered(page, 'kind') == ['TAC', 'opticalCON DUO', 'opticalCON QUAD', 'MTP / MPO']
    pick(page, 'strands', 48)
    pick(page, 'ends', 'ST')
    page.fill('#fp-new-ft', '250')
    ok(page)
    got = page.evaluate("() => { const c = window.app.project.fiberCables[1]; return [c.kind, c.strands, c.connector, Number(c.ft), c.name]; }")
    assert got == ['tac', 48, 'ST', 250, 'TAC B'] and steps(page) == 1 and page.errors == []


def test_a_barrel_let_go_on_a_box_offers_every_kind(page):
    ids = rig.build(page, SX)
    a = ids['cables'][0]
    out, box_in = outs(page)[0]
    drag(page, dot(out), bubble(a))
    drag(page, dot(f'cab:{a}:r:0'), f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]')
    drag(page, dot('barr:bar1:0'), dot(box_in))
    assert offered(page, 'kind') == ['TAC 2', 'TAC 4', 'TAC 8', 'TAC 12', 'TAC 24', 'MTP 8', 'MTP 12', 'MTP 24', 'opticalCON DUO', 'opticalCON QUAD']
    pick(page, 'kind', 'mtp-12')
    assert page.get_attribute('#fp-new-name', 'placeholder') == 'MTP A'
    pick(page, 'kind', 'opticalcon-duo')
    assert page.get_attribute('#fp-new-name', 'placeholder') == 'DUO 1'
    ok(page)
    made = page.evaluate("() => window.app.project.fiberCables[1]")
    assert made['kind'] == 'opticalcon-duo' and links(page)[box_in] == [made['id'], [1, 2]]
    assert page.errors == []


def test_a_drag_through_a_location_makes_the_kinds_picked(page):
    ids = rig.build(page, SX)
    out, box_in = outs(page)[0]
    undo_to = cables(page)
    x, y = rig.at(page, dot(out))
    mx, my = rig.at(page, f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]')
    bx, by = rig.at(page, dot(box_in))
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(mx, my, steps=12)
    page.mouse.move(bx, by, steps=12)
    page.mouse.up()
    page.wait_for_selector('#fp-modal-host .fp-modal')
    assert 'MTP 24' in offered(page, 'kind') and 'opticalCON QUAD' in offered(page, 'kind')
    pick(page, 'kind', 'mtp-24')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    page.wait_for_timeout(300)
    if page.locator('#fp-modal-host .fp-modal').count():
        pick(page, 'kind', 'opticalcon-quad')
        page.click('#fp-modal-host [data-fp-m="ok"]')
    page.wait_for_function("(l) => { const [b, k] = l.split(':'); const x = window.app._fp.model.byBox.get(b); return x && x.inputs.find(i => i.key === k).cable; }", arg=box_in)
    quiet(page)
    assert 'mtp' in [k for k, _, _ in cables(page)] and steps(page) == 1 and page.errors == []
    undo(page)
    assert cables(page) == undo_to and links(page) == {} and ends(page) == {}

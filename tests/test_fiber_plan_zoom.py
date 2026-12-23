"""The Fiber Plan zooms as far as the Pixel Map, in and out (owner,
2026-12-22), and Fit shows the whole plan however big the show is.

It used to stop at 25% and 300%, and Fit at 30%, so a show with many
processors ran off the bottom of the tab.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_zoom.py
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
from fiber_plan_rig import CVT, H4F, bubble, dot, drag, links, outs  # noqa: E402

CARD = {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}
MTP = {'kind': 'mtp', 'strands': 24, 'name': 'MTP A'}

VIEW = "() => { const s = window.app._fp; return { zoom: s.zoom, x: s.panX, y: s.panY, w: s.layout.width, h: s.layout.height }; }"
# the plan's own point under the middle of the tab
MIDDLE = """() => { const s = window.app._fp, r = document.getElementById('fp-canvas').getBoundingClientRect();
    return [(Math.round(r.left + r.width / 2) - r.left - s.panX) / s.zoom, (Math.round(r.top + r.height / 2) - r.top - s.panY) / s.zoom]; }"""


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


def show(procs):
    return {'procs': [{'name': f'P{n}', 'device': 'novastar-h5', 'cards': [CARD]} for n in range(1, procs + 1)], 'cables': [MTP]}


def wheel(page, way, times):
    """Pinch at the middle of the tab, `way` 1 in and -1 out."""
    page.evaluate("""([way, times]) => { const h = document.getElementById('fp-canvas'), r = h.getBoundingClientRect();
        for (let i = 0; i < times; i++) h.dispatchEvent(new WheelEvent('wheel', { clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height / 2),
            deltaY: -40 * way, ctrlKey: true, bubbles: true, cancelable: true })); }""", [way, times])


def test_the_limits_are_the_pixel_maps(page):
    rig.build(page, show(1))
    was = page.evaluate(MIDDLE)
    wheel(page, 1, 40)
    assert page.evaluate(VIEW)['zoom'] == 500
    now = page.evaluate(MIDDLE)
    assert abs(now[0] - was[0]) < 0.5 and abs(now[1] - was[1]) < 0.5, (was, now)
    wheel(page, -1, 60)
    assert page.evaluate(VIEW)['zoom'] == 0.01
    limits = page.evaluate("""() => { const r = window.canvasRenderer, z = r.zoom;
        for (let i = 0; i < 90; i++) r.zoomIn();
        const hi = r.zoom;
        for (let i = 0; i < 90; i++) r.zoomOut();
        const lo = r.zoom; r.zoom = z; return [lo, hi]; }""")
    assert limits == [0.01, 500]
    # the buttons go past the old stops, and Fit comes back
    page.locator('[data-fp-chip="fit"]').click()
    fit = page.evaluate(VIEW)['zoom']
    for _ in range(12):
        page.locator('[data-fp-chip="in"]').click()
    assert page.evaluate(VIEW)['zoom'] > 3
    for _ in range(28):
        page.locator('[data-fp-chip="out"]').click()
    v = page.evaluate(VIEW)
    assert v['zoom'] < 0.25 and page.inner_text('#fp-zoom') == f"{round(v['zoom'] * 100)}%"
    page.keyboard.press('f')
    assert page.evaluate(VIEW)['zoom'] == fit and page.errors == []


def test_fit_shows_the_whole_plan_of_a_big_show(page):
    rig.build(page, show(24))
    page.locator('[data-fp-chip="fit"]').click()
    v = page.evaluate(VIEW)
    host = page.locator('#fp-canvas').bounding_box()
    assert v['zoom'] < 0.3, 'a show too tall for the old Fit'
    assert v['x'] >= 0 and v['y'] >= 0
    assert v['x'] + v['w'] * v['zoom'] <= host['width'] + 1 and v['y'] + v['h'] * v['zoom'] <= host['height'] + 1, (v, host)


@pytest.mark.parametrize('zoom', [0.15, 8])
def test_a_drag_patches_at_any_zoom(page, zoom):
    ids = rig.build(page, show(1))
    c = ids['cables'][0]
    out, box_in = outs(page)[0]
    page.evaluate("""([sel, z]) => { const s = window.app._fp, r = document.getElementById('fp-canvas').getBoundingClientRect();
        window.app._fpZoomBy(z / s.zoom);
        const d = document.querySelector(sel).getBoundingClientRect();
        s.panX += r.left + r.width * 0.3 - d.left; s.panY += r.top + r.height * 0.3 - d.top; window.app._fpApplyView(); }""", [dot(box_in), zoom])
    before = page.evaluate(VIEW)
    if zoom > 1:                    # close in: the plan moves by the pointer's own travel
        x = page.locator('#fp-canvas').bounding_box()
        page.mouse.move(x['x'] + 300, x['y'] + 200)
        page.mouse.down(button='middle')
        page.mouse.move(x['x'] + 380, x['y'] + 250, steps=4)
        page.mouse.up(button='middle')
        after = page.evaluate(VIEW)
        assert [round(after[k] - before[k]) for k in 'xy'] == [80, 50] and after['zoom'] == before['zoom']
        return
    drag(page, dot(box_in), bubble(c))
    assert links(page)[box_in][0] == c and page.errors == []

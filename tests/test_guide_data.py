"""The Data guide (Help > Guides > Data): it starts on its own demo
show, every step takes by Next, and Go to lands on every step.

The guide's demo show is the wall built on Pixel Map, before any
processor. tests/guide_suite.py says what each check proves;
tests/test_guide_windows.py holds the guide's shared windows open.

Run locally (each session takes its own free port):
    python -m pytest tests/test_guide_data.py -n 4 --dist loadfile
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from guide_suite import (page, _restore_server_project, _guide_closed,  # noqa: E402,F401
                         check_start, drive_whole_guide, go_to_step, start, step_count)
from test_tour_anchors import _end, _wait_step   # noqa: E402

GUIDE = 'data'
# The guide's steps, its intro and outro among them. A step added or taken
# away changes this; the parametrized Go to below covers every one.
STEPS = 55
DEMO_SHOW = dict(name='Demo Show', screens=['DEMO WALL'], processors=0, distros=0, services=0, beaches=0, groups=0)


def test_the_guide_has_its_steps(page):
    assert step_count(page, GUIDE) == STEPS, f'the {GUIDE} guide has another step count; update STEPS'


def test_it_starts_on_its_own_demo_show(page):
    check_start(page, GUIDE, DEMO_SHOW, via='snapshot')


def test_every_step_takes_by_next(page):
    drive_whole_guide(page, GUIDE)


@pytest.mark.parametrize('i', range(1, STEPS))
def test_go_to_every_step_lands_on_the_snapshot(page, i):
    go_to_step(page, GUIDE, i)


# Every screen of the show, where Pixel Map has it and where the Data tab
# draws it, with the canvas it stands on.
STANDS_JS = """() => {
    const a = window.app, r = window.canvasRenderer;
    return a.project.layers.filter(l => (l.type || 'screen') === 'screen').map(l => {
        const c = a.project.canvases.find(x => x.id === l.canvas_id) || a.project.canvases[0];
        const b = r.getLayerBoundsInActiveView(l);
        return {name: l.name, view: r.viewMode,
                map: [l.offset_x, l.offset_y, l.columns * l.cabinet_width, l.rows * l.cabinet_height],
                drawn: [b.x, b.y, b.width, b.height],
                canvas: [c.raster_width, c.raster_height]};
    });
}"""


def _overlap(a, b):
    return a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]


def test_every_screen_the_guide_adds_is_whole_on_its_canvas(page):
    """The Data tab draws nothing past its canvas's edge: a practice screen
    put there played its step on an empty canvas, and the step still took.
    The guide's steps are applied one after another (never restored from
    the shipped file, which is only as new as its last build), up to its
    last: every screen they put in is whole on its canvas, on Pixel Map and
    on the Data tab, and stands on no other."""
    page.evaluate("() => { const s = window.QuickStart.steps().cabinetSize; "
                  "window.__qsTitle = s.title; s.title += ' (changed)'; }")
    try:
        start(page, GUIDE)
        last = step_count(page, GUIDE) - 1
        page.evaluate("(n) => { window.QuickStart.jumpTo(n); }", last + 1)
        page.wait_for_function("(i) => window.QuickStart.state().index === i", arg=last, timeout=300000)
        _wait_step(page, last)
        assert page.evaluate("window.QuickStart.state().jumpedVia") == 'apply'
        page.evaluate("() => document.querySelector('[data-mode=\"data-flow\"]').click()")
        page.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'", timeout=10000)
        stands = page.evaluate(STANDS_JS)
    finally:
        _end(page)
        page.evaluate("() => { window.QuickStart.steps().cabinetSize.title = window.__qsTitle; }")
    names = [s['name'] for s in stands]
    assert {'IMAG L', 'IMAG R', 'LONG ROWS', 'LEFTOVERS', 'SIDE L', 'SIDE R'} <= set(names), names
    problems = []
    for i, s in enumerate(stands):
        w, h = s['canvas']
        for at in ('map', 'drawn'):
            x, y, cw, ch = s[at]
            if x < 0 or y < 0 or x + cw > w or y + ch > h:
                problems.append(f"{s['name']} is off its {w} x {h} canvas ({at}): {s[at]}")
            problems += [f"{s['name']} stands on {o['name']} ({at}): {s[at]}, {o[at]}"
                         for o in stands[:i] if _overlap(s[at], o[at])]
    assert not problems, '\n'.join(problems)

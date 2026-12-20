"""A text layer with its background off draws no frame.

The owner, 2026-12-20, on a show whose text layer had Background Opacity at
0 and Show Border checked: "I do not like the white box that is around the
text when the BG is removed". The frame was an empty box around nothing.
Now the frame is drawn only while the background is: Show Border checked
and an opacity above 0. Turn the background back up and the frame returns.

Counts strokes on the renderer's own context; no pixels, no timing.
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1400, 'height': 900})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    assert errors == [], errors
    context.close()


# Draw one text layer with the renderer's own code and count the frames it
# strokes at the layer's box.
FRAMES_JS = """(over) => {
    const r = window.canvasRenderer;
    const layer = Object.assign({
        type: 'text', name: 'Text 1', offset_x: 40, offset_y: 30,
        textWidth: 300, textHeight: 80, textContent: '3840 X 2160',
        fontColor: '#ffffff', bgColor: '#000000', bgOpacity: 0.7,
        showBorder: true, borderColor: '#555555',
        showOnPixelMap: true, showOnCabinetId: true, showOnDataFlow: true,
        showOnPower: true, showOnShowLook: true,
    }, over);
    const ctx = r.ctx;
    const real = ctx.strokeRect;
    const frames = [];
    ctx.strokeRect = function (x, y, w, h) {
        frames.push([x, y, w, h]);
        return real.apply(this, arguments);
    };
    try {
        r.renderTextLayer(layer);
    } finally {
        ctx.strokeRect = real;
    }
    return frames.filter(f => f[0] === 40 && f[1] === 30 && f[2] === 300 && f[3] === 80).length;
}"""


def test_no_frame_when_the_background_is_off(page):
    assert page.evaluate(FRAMES_JS, {'bgOpacity': 0}) == 0


def test_the_frame_returns_with_the_background(page):
    assert page.evaluate(FRAMES_JS, {'bgOpacity': 0.7}) == 1
    assert page.evaluate(FRAMES_JS, {'bgOpacity': 0.1}) == 1


def test_show_border_unchecked_still_draws_no_frame(page):
    assert page.evaluate(FRAMES_JS, {'bgOpacity': 0.7, 'showBorder': False}) == 0


def test_a_layer_saved_without_an_opacity_keeps_its_frame(page):
    # No bgOpacity on the layer reads as the default 0.7, as it always did.
    assert page.evaluate(FRAMES_JS, {'bgOpacity': None}) == 1

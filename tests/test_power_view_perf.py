"""The Power view works its plan out once, not on every frame of a pan.

The owner, on 1.7.6: "i am getting major lag on the power screen on 1.7.6.
so we need to optimize or similar to make this perform like the pixel map
is". On his four-screen show one Power frame cost more than ten Pixel Map
frames: every frame asked for each screen's circuits two dozen times (the
multi plan, the jumpers, the 2fer / 3fer pills, the over flags and the
circuit names each walked the screen again), and the Preferences record
behind every label's font worked its color palettes out each time.

Now a canvas pass opens a plan memo (canvas.js render, app-power.js
_planMemoCall): each screen's circuits, multi plan and long jumpers are
worked out once a pass, and a pass that only moves the view (a pan, a
wheel zoom, canvas.js renderView) keeps the last pass's plan, circuit maps
and tag measures. Every other pass starts afresh.

What this module holds, on a plain wall (8 x 4 cabinets of 208 W on 208 V
x 4 A, its first two multis on a US distro, the circuits' amps on their
tags, a cable on two of them), with real mouse
gestures and the app's own edits:

  - a pan with the middle button and a wheel zoom draw from the plan the
    pass before them worked out: their frames work no circuit, multi or
    jumper out again, and draw exactly what a fresh pass draws;
  - after each edit - the Amperage box, a multi plugged into a distro, a
    circuit redrawn and cut back, Clear Circuit, undo and redo, a screen
    copied and pasted, a locked screen's refused edit - the next pan draws
    what a fresh pass draws, never the plan from before the edit.

Counts, not clocks: nothing here times anything.

Every test leaves the shared server project as it found it
(conftest.server_project_guard).
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402
from test_redraw_left_open import (  # noqa: E402
    HELPERS_JS, _clear_circuit, _click, _esc, _redraw, _redo, _undo,
)


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    for kind in ('open-file', 'select-directory', 'save-file'):
        pg.route(f'**/api/native-dialog/{kind}',
                 lambda r: r.fulfill(status=200, content_type='application/json',
                                     body='{"cancelled": true}'))
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.evaluate(HELPERS_JS)
    pg.evaluate(PV_JS)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'power'")
    yield pg
    assert errors == [], errors
    context.close()


# window.__pv: the wall (window.__ro.screen's, on a distro list of one),
# and a watch on every main canvas pass - whether it carried the last
# pass's plan, how many circuits, multi plans and jumper runs it worked out,
# what it wrote (the label registry: discs, pills, tags, names) and each
# screen's circuit map.
PV_JS = r"""
window.__pv = {
    frames: [],
    cur: null,
    install() {
        const r = window.canvasRenderer, app = window.app, self = this;
        if (r.__pvWatch) return;
        r.__pvWatch = true;
        const frame = r._renderFrame;
        r._renderFrame = function (...a) {
            if (this.exportMode || this.labelProbe || self.cur) return frame.apply(this, a);
            const rec = { reuse: !!this._planReuse, worked: 0, from: new Error().stack.split('\n').slice(2, 9).map(x => x.trim().split(' (')[0]).join(' < ') };
            self.cur = rec;
            this.startLabelProbe();
            try {
                return frame.apply(this, a);
            } finally {
                const boxes = this.endLabelProbe();
                self.cur = null;
                rec.drawn = boxes.filter(b => b.text).map(b => `${b.kind}:${b.text}`).sort();
                rec.maps = (app.project.layers || []).map(l => JSON.stringify(
                    [...(l._powerPanelCircuitMap || new Map())].sort()));
                self.frames.push(rec);
                if (self.frames.length > 400) self.frames.splice(0, 200);
            }
        };
        // the plan's own work: a circuit walk, a multi plan's segments, a
        // jumper run - counted only inside a canvas pass
        for (const name of ['calculatePowerAssignments', '_socaSegments', 'jumperLinksOfRun']) {
            const real = app[name];
            app[name] = function (...a) {
                if (self.cur) { self.cur.worked += 1; (self.cur.by = self.cur.by || []).push(name); }
                return real.apply(this, a);
            };
        }
    },
    async open(more) {
        const app = window.app, ro = window.__ro;
        if (app._overrideEditing) app.endOverrideEdit();
        await app._layerSavesSettled();
        await app._distroPushQueue; app._noteShowReplaced();  // (conftest replaces_show)
        const layers = [ro.screen(Object.assign({ showPowerCircuitAmps: true,
            powerSocaDistro: { 1: 'd1', 2: 'd1' },
            powerCircuitCables: { 1: { ft: 25 }, 3: { ft: 50 } } }, more || {}))];
        await ro.j('PUT', '/api/project', { name: 'Power view perf', cableUnit: 'ft', layers,
            distros: [{ id: 'd1', name: 'SL', ratingA: 400, system: '120/208', voltage: 208, phase: 3 }] });
        app.project = await ro.j('GET', '/api/project');
        app.dedupeProjectLayers('power_view_perf');
        app.selectLayer(app.project.layers[0]);
        app.selectedLayerIds = new Set([app.project.layers[0].id]);
        app._circuitTailCache = null;
        await app.refreshProcessors();
        app.resetHistory('Initial State');
        app.renderLayers();
        ro.view();
        this.install();
        return true;
    },
    mark() { return this.frames.length; },
    since(n) { return this.frames.slice(n); },
    // a fresh pass, as any edit draws
    full() {
        const n = this.frames.length;
        window.canvasRenderer.render();
        return this.frames[n];
    },
    settled() {
        const app = window.app;
        const s = app._inflightLayerPuts;
        return (!s || s.size === 0);
    },
};
"""


def _open(pg, **more):
    pg.evaluate(replaces_show("async (more) => window.__pv.open(more)"), more)
    _settle(pg)


def _settle(pg):
    pg.wait_for_function("() => window.__pv.settled()")
    pg.evaluate("async () => { await window.app._distroPushQueue; }")


def _center(pg):
    b = pg.evaluate("""() => { const r = window.canvasRenderer;
        const box = r.canvas.getBoundingClientRect();
        return { x: box.left + r.panX + 4 * 128 * r.zoom, y: box.top + r.panY + 2 * 128 * r.zoom }; }""")
    return b['x'], b['y']


def _pan(pg):
    """Drag the view with the middle button, there and back."""
    x, y = _center(pg)
    pg.mouse.move(x, y)
    pg.mouse.down(button='middle')
    for i in range(1, 7):
        pg.mouse.move(x + 12 * i, y + 7 * i)
    for i in range(5, -1, -1):
        pg.mouse.move(x + 12 * i, y + 7 * i)
    pg.mouse.up(button='middle')


def _wheel(pg):
    x, y = _center(pg)
    pg.mouse.move(x, y)
    for _ in range(3):
        pg.mouse.wheel(0, -100)
    for _ in range(3):
        pg.mouse.wheel(0, 100)


def _quiet(pg):
    """Until the page has drawn nothing for 300 ms: the layout's own late
    re-measures (app-core settleLayout) are over."""
    pg.wait_for_function("""() => {
        const pv = window.__pv, now = performance.now();
        if (pv._n !== pv.frames.length) { pv._n = pv.frames.length; pv._t = now; }
        return now - pv._t >= 300;
    }""", polling=50)


def _gesture_frames(pg, gesture):
    _quiet(pg)
    n = pg.evaluate("() => window.__pv.mark()")
    gesture(pg)
    return pg.evaluate("(n) => window.__pv.since(n)", n)


def _pan_draws_what_a_fresh_pass_draws(pg):
    """A pan after an edit: its frames draw what a fresh pass draws there."""
    frames = _gesture_frames(pg, _pan)
    assert frames, 'the pan drew nothing'
    fresh = pg.evaluate("() => window.__pv.full()")
    assert not fresh['reuse']
    for f in frames:
        assert f['drawn'] == fresh['drawn'], (f['drawn'], fresh['drawn'])
        assert f['maps'] == fresh['maps']
    return fresh


def _amps(drawn):
    return [d for d in drawn if ' A of ' in d]


# -- a pan and a wheel zoom work nothing out again --------------------------------

def test_a_pan_and_a_wheel_zoom_work_no_plan_out_again(page):
    pg = page
    _open(pg)
    full = pg.evaluate("() => window.__pv.full()")
    # the watch sees the plan worked out on a fresh pass
    assert not full['reuse'] and full['worked'] > 0, full
    assert _amps(full['drawn']), full['drawn']
    assert any(d.startswith('tag:') for d in full['drawn']), full['drawn']
    for gesture in (_pan, _wheel):
        frames = _gesture_frames(pg, gesture)
        assert len(frames) >= 6, frames
        for i, f in enumerate(frames):
            assert f['reuse'], (i, len(frames), f['from'])
            assert f['worked'] == 0, f
            assert f['drawn'] == full['drawn']
            assert f['maps'] == full['maps']
    # and a fresh pass after them draws the same again
    again = pg.evaluate("() => window.__pv.full()")
    assert again['drawn'] == full['drawn'] and again['maps'] == full['maps']


def test_a_pass_that_is_not_a_pan_works_the_plan_out_afresh(page):
    """A selection, a redraw asked for by the app: never the last plan."""
    pg = page
    _open(pg)
    pg.evaluate("() => window.__pv.full()")
    frames = _gesture_frames(pg, lambda p: p.evaluate("""() => {
        const app = window.app; app.selectLayer(app.project.layers[0]);
        window.canvasRenderer.render(); }"""))
    assert frames and not any(f['reuse'] for f in frames), frames
    assert all(f['worked'] > 0 for f in frames), frames


# -- every edit shows on the next pan ---------------------------------------------

def test_the_amperage_box_then_a_pan(page):
    pg = page
    _open(pg)
    before = pg.evaluate("() => window.__pv.full()")
    pg.locator('#power-amperage-select').select_option('15')
    _settle(pg)
    after = _pan_draws_what_a_fresh_pass_draws(pg)
    assert _amps(after['drawn']) != _amps(before['drawn']), (before['drawn'], after['drawn'])
    assert after['maps'] != before['maps']


def test_undo_and_redo_then_a_pan(page):
    pg = page
    _open(pg)
    before = pg.evaluate("() => window.__pv.full()")
    pg.locator('#power-amperage-select').select_option('15')
    _settle(pg)
    edited = _pan_draws_what_a_fresh_pass_draws(pg)
    assert edited['drawn'] != before['drawn']
    pg.locator('#main-canvas').hover()
    _undo(pg)
    undone = _pan_draws_what_a_fresh_pass_draws(pg)
    assert undone['drawn'] == before['drawn'] and undone['maps'] == before['maps']
    _redo(pg)
    redone = _pan_draws_what_a_fresh_pass_draws(pg)
    assert redone['drawn'] == edited['drawn'] and redone['maps'] == edited['maps']


def test_a_multi_plugged_into_a_distro_then_a_pan(page):
    """The Amperage holds on a distro (owner, 2026-12-27): plugged in and
    unplugged again, the circuits never move, and each pan draws the plan
    as it stands, with the multi's name on it while it is plugged in."""
    pg = page
    _open(pg, powerSocaDistro={}, powerCircuitCables={})
    unplugged = pg.evaluate("() => window.__pv.full()")
    pg.evaluate("() => window.app.setSocaDistro(window.app.project.layers[0], 1, 'd1')")
    _settle(pg)
    plugged = _pan_draws_what_a_fresh_pass_draws(pg)
    assert plugged['maps'] == unplugged['maps']
    assert _amps(plugged['drawn']) == _amps(unplugged['drawn'])
    assert plugged['drawn'] != unplugged['drawn']
    pg.evaluate("() => window.app.setSocaDistro(window.app.project.layers[0], 1, null)")
    _settle(pg)
    again = _pan_draws_what_a_fresh_pass_draws(pg)
    assert again['drawn'] == unplugged['drawn'] and again['maps'] == unplugged['maps']


def test_a_redraw_cut_back_and_ended_then_a_pan(page):
    pg = page
    _open(pg)
    before = pg.evaluate("() => window.__pv.full()")
    _redraw(pg, 0, 2)
    _click(pg, 1, 2)
    cut = _pan_draws_what_a_fresh_pass_draws(pg)
    assert cut['maps'] != before['maps']
    _esc(pg)
    ended = _pan_draws_what_a_fresh_pass_draws(pg)
    assert ended['maps'] != cut['maps']


def test_clear_circuit_then_a_pan(page):
    pg = page
    _open(pg)
    before = pg.evaluate("() => window.__pv.full()")
    _redraw(pg, 0, 4)
    _clear_circuit(pg)
    cleared = _pan_draws_what_a_fresh_pass_draws(pg)
    assert cleared['maps'] != before['maps']
    assert len(_amps(cleared['drawn'])) < len(_amps(before['drawn'])), cleared['drawn']
    _esc(pg)
    _pan_draws_what_a_fresh_pass_draws(pg)


def test_a_screen_copied_and_pasted_then_a_pan(page):
    pg = page
    _open(pg)
    before = pg.evaluate("() => window.__pv.full()")
    pg.evaluate("async () => { const app = window.app; app.copyLayer(); await app.pasteLayer(); }")
    pg.wait_for_function("() => window.app.project.layers.length === 2")
    _settle(pg)
    after = _pan_draws_what_a_fresh_pass_draws(pg)
    assert len(after['maps']) == 2 and after['maps'][1] != '[]', after['maps']
    assert len(_amps(after['drawn'])) > len(_amps(before['drawn'])), after['drawn']


def test_a_locked_screen_refuses_the_edit_and_the_pan_shows_it_unchanged(page):
    pg = page
    _open(pg)
    before = pg.evaluate("() => window.__pv.full()")
    pg.evaluate("async () => { await window.app.toggleLockOnSelected(); }")
    _settle(pg)
    assert pg.evaluate("() => window.app.project.layers[0].locked === true")
    pg.evaluate("""() => { const sel = document.getElementById('power-amperage-select');
        sel.value = '15'; sel.dispatchEvent(new Event('change', { bubbles: true })); }""")
    _settle(pg)
    assert pg.evaluate("() => Number(window.app.project.layers[0].powerAmperage)") == 4
    held = _pan_draws_what_a_fresh_pass_draws(pg)
    assert held['drawn'] == before['drawn'] and held['maps'] == before['maps']
    pg.evaluate("async () => { await window.app.toggleLockOnSelected(); }")
    _settle(pg)
    pg.locator('#power-amperage-select').select_option('15')
    _settle(pg)
    after = _pan_draws_what_a_fresh_pass_draws(pg)
    assert after['maps'] != before['maps']

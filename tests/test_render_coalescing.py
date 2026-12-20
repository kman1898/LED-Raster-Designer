"""One redraw per gesture (render coalescing, 2026-12-19).

A tab switch drew the wall four times (the switch, then three re-measures)
and rebuilt the tray up to four times; switching to 3D built the stage
three times; folding the tray drew the wall once per frame of the fold; a
display checkbox drew the wall up to four times and rebuilt the tray twice
although nothing the tray shows had changed. Pinned here by counting draws,
never by timing them: a tab switch draws the wall once, 3D builds its
stage once per switch, a fold draws once at its end, a display-only edit
leaves the tray as it was while a change the tray shows still redraws it,
and undo and redo after display-only edits put the show back exactly.
"""
import pytest

from conftest import replaces_show, settled

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


SEED_JS = replaces_show("""async () => {
    const proj = await (await fetch('/api/project')).json();
    proj.layers = [];
    proj.groups = [];
    proj.processors = [];
    proj.distros = [];
    delete proj.port_assignments;
    await fetch('/api/project', {method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(proj)});
    for (const [name, x] of [['WALL A', 0], ['WALL B', 2400]]) {
        await fetch('/api/layer/add', {method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({name, columns: 8, rows: 4, offset_x: x,
                                  cabinet_width: 200, cabinet_height: 200})});
    }
    const p1 = await (await fetch('/api/project')).json();
    for (const l of p1.layers) {
        await fetch(`/api/layer/${l.id}`, {method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({powerVoltage: 208, powerAmperage: 25})});
    }
    const app = window.app;
    app.project = await (await fetch('/api/project')).json();
    app.addDistro({name: 'PD'});
    app.selectLayer(app.project.layers[0]);
    app.renderLayers();
    app.resetHistory('Coalescing Seed');
    return { distroId: app.getDistros()[0].id };
}""")

# Draws of the page's canvas: a render() a batch gathers is not a draw
# (canvas.js batchRender), nor is an offscreen pass (a 3D texture, an
# export) or the IDM Locator's inner pass.
COUNT_JS = """() => {
    const r = window.canvasRenderer;
    if (window.__draws === undefined) {
        const proto = Object.getPrototypeOf(r);
        const real = proto.render;
        let depth = 0;
        proto.render = function (...a) {
            const counted = this === r && !depth && !this.exportMode
                && this.canvas === this._mainCanvas && !(this._renderBatchDepth > 0);
            depth++;
            try { return real.apply(this, a); }
            finally { depth--; if (counted) window.__draws++; }
        };
    }
    window.__draws = 0;
    window.__dockAt = window.app._dockDraws || 0;
}"""

READ_JS = """() => {
    const c = document.getElementById('main-canvas');
    const w = document.getElementById('canvas-wrapper');
    return { draws: window.__draws, dock: (window.app._dockDraws || 0) - window.__dockAt,
             canvasW: c.width, canvasH: c.height, wrapW: w.clientWidth, wrapH: w.clientHeight };
}"""

# Nothing in flight: no request, no pending undo step, no transition running,
# for two reads in a row.
QUIET_JS = """() => {
    const app = window.app;
    const folding = document.getAnimations().some(a => a instanceof CSSTransition
        && a.playState === 'running');
    const idle = window.__lrdFetches === 0 && !app._saveStateTimer && !folding;
    window.__quiet = idle ? (window.__quiet || 0) + 1 : 0;
    return window.__quiet >= 2;
}"""

FETCH_COUNT_JS = """(() => {
    const orig = window.fetch;
    window.__lrdFetches = 0;
    window.fetch = function (...args) {
        window.__lrdFetches++;
        const sent = orig.apply(this, args);
        const done = () => setTimeout(() => { window.__lrdFetches--; }, 0);
        sent.then(r => r.clone().text().then(done, done), done);
        return sent;
    };
})()"""

SHOW_JS = "() => JSON.stringify(window.app.project, window.app._snapshotReplacer)"
DOCK_TEXT_JS = "() => document.getElementById('hardware-dock-body').innerText"


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');"
        "localStorage.setItem('ledRasterSidebarCollapsed_dock','0');}catch(e){}")
    context.add_init_script(FETCH_COUNT_JS)
    pg = context.new_page()
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function("() => window.app && window.app._initialLoadComplete === true"
                         " && window.app._socketConnects >= 1")
    quiet(pg)
    pg.evaluate(SEED_JS)
    quiet(pg)
    yield pg
    context.close()


def quiet(page):
    """Wait until the last gesture has landed, then past the layout settles
    (a frame, 60 ms, 220 ms) and the tab switch's 50 ms follow-up."""
    page.evaluate("() => { window.__quiet = 0; }")
    page.wait_for_function(QUIET_JS)
    page.wait_for_timeout(350)
    page.wait_for_function(QUIET_JS)


def switch(page, mode):
    page.evaluate(COUNT_JS)
    page.locator(f'#view-tabs .view-tab[data-mode="{mode}"]').click()
    quiet(page)
    return page.evaluate(READ_JS)


def test_a_tab_switch_draws_the_wall_once(page):
    switch(page, 'pixel-map')
    # in and out of the views with the tray, which change the canvas's
    # height, and between views that do not
    for mode in ('data-flow', 'power', 'pixel-map', 'show-look', 'cabinet-id',
                 'power', 'data-flow', 'pixel-map'):
        out = switch(page, mode)
        assert out['draws'] == 1, f'switching to {mode} drew the wall {out["draws"]} times: {out}'
        assert out['dock'] <= 1, f'switching to {mode} built the tray {out["dock"]} times: {out}'
        assert (out['canvasW'], out['canvasH']) == (out['wrapW'], out['wrapH']), (
            f'the canvas is not the size of its wrapper after switching to {mode}: {out}')


def test_the_3d_tab_builds_its_stage_once_per_switch(page):
    switch(page, 'pixel-map')
    page.evaluate("""() => {
        const app = window.app;
        window.__s3d = { sync: 0, stage: 0 };
        for (const [name, key] of [['_s3dSync', 'sync'], ['_s3dBuildStage', 'stage']]) {
            const real = Object.getPrototypeOf(app)[name];
            app[name] = function (...a) { window.__s3d[key]++; return real.apply(this, a); };
        }
    }""")
    try:
        for n in range(3):
            page.evaluate("() => { window.__s3d.sync = 0; }")
            page.locator('#view-tabs .view-tab[data-mode="3d"]').click()
            page.wait_for_function("() => { const st = window.app._s3d;"
                                   " return !!st && (!!st.T || !!st.failed); }")
            quiet(page)
            got = page.evaluate("() => Object.assign({}, window.__s3d)")
            assert got['stage'] == 1, f'the 3D stage was built {got["stage"]} times by switch {n + 1}'
            if n:
                # the first switch may also run the debounce's sync while
                # the library is still loading (a sync that only refreshes
                # the panel); every switch after builds the stage once
                assert got['sync'] == 1, f'switch {n + 1} to 3D synced the stage {got["sync"]} times'
            switch(page, 'pixel-map')
    finally:
        page.evaluate("() => { delete window.app._s3dSync; delete window.app._s3dBuildStage; }")


def test_folding_the_tray_draws_the_wall_once_at_its_end(page):
    switch(page, 'power')
    for _ in range(2):
        for _fold in ('fold', 'unfold'):
            page.evaluate(COUNT_JS)
            page.locator('#hardware-dock-toggle').click()
            quiet(page)
            out = page.evaluate(READ_JS)
            assert out['draws'] == 1, f'the tray {_fold} drew the wall {out["draws"]} times: {out}'
            assert (out['canvasW'], out['canvasH']) == (out['wrapW'], out['wrapH']), (
                f'the canvas missed the size the {_fold} left it: {out}')


def click_box(page, box_id):
    page.evaluate(COUNT_JS)
    page.evaluate("(id) => document.getElementById(id).click()", box_id)
    quiet(page)
    return page.evaluate(READ_JS)


def test_a_display_edit_leaves_the_tray_and_a_real_change_redraws_it(page):
    switch(page, 'power')
    tray = page.evaluate(DOCK_TEXT_JS)
    step = page.evaluate("() => window.app.historyIndex")
    out = click_box(page, 'show-power-circuit-info')
    assert page.evaluate("() => window.app.historyIndex") == step + 1, 'the checkbox took no undo step'
    assert page.evaluate("(i) => window.app._stepOnlyChangedDisplay(i)", step + 1)
    assert out['dock'] == 0, f'a display-only edit rebuilt the tray: {out}'
    assert out['draws'] <= 2, f'one checkbox drew the wall {out["draws"]} times: {out}'
    assert page.evaluate(DOCK_TEXT_JS) == tray
    # the same refresh after a change the tray shows: the distro's name
    page.evaluate("""() => {
        const d = window.app.getDistros()[0];
        d.name = 'RENAMED PD';
        window.app._restateNaming();
    }""")
    page.evaluate(COUNT_JS)
    quiet(page)
    assert 'RENAMED PD' in page.evaluate(DOCK_TEXT_JS), 'the tray never showed the new distro name'
    # and a screen edit the tray shows - its first multi plugged into the
    # distro - through the save and its answer (updateUI), after a
    # display-only step
    click_box(page, 'show-power-circuit-info')
    before = page.evaluate(DOCK_TEXT_JS)
    page.evaluate(COUNT_JS)
    page.evaluate("""() => {
        const app = window.app, l = app.project.layers[0];
        l.powerSocaDistro = { 1: app.getDistros()[0].id };
        app.updateLayers([l], true, 'Plug Multi');
    }""")
    quiet(page)
    out = page.evaluate(READ_JS)
    assert not page.evaluate("(i) => window.app._stepOnlyChangedDisplay(i)",
                             page.evaluate("() => window.app.historyIndex"))
    assert out['dock'] >= 1, f'a change the tray shows did not rebuild it: {out}'
    assert page.evaluate(DOCK_TEXT_JS) != before, 'the tray does not show the multi plugged in'


def test_undo_and_redo_after_display_only_edits_put_the_show_back_exactly(page):
    switch(page, 'power')
    start = page.evaluate(SHOW_JS)
    tray = page.evaluate(DOCK_TEXT_JS)
    for mode, box in (('power', 'show-power-circuit-info'), ('power', 'show-power-cable-tags'),
                      ('pixel-map', 'show-panel-borders'), ('pixel-map', 'show-label-name')):
        switch(page, mode)
        click_box(page, box)
    edited = page.evaluate(SHOW_JS)
    assert edited != start
    switch(page, 'power')
    for _ in range(4):
        page.evaluate(COUNT_JS)
        page.evaluate("() => window.app.undo()")
        quiet(page)
        out = page.evaluate(READ_JS)
        assert out['draws'] == 1 and out['dock'] <= 1, f'an undo drew too much: {out}'
    assert page.evaluate(SHOW_JS) == start, 'undo did not put the show back exactly'
    assert page.evaluate(DOCK_TEXT_JS) == tray
    for _ in range(4):
        page.evaluate("() => window.app.redo()")
        quiet(page)
    assert page.evaluate(SHOW_JS) == edited, 'redo did not bring the edits back exactly'
    server = settled(page, lambda: page.evaluate("""async () => {
        const s = await (await fetch('/api/project')).json();
        return JSON.stringify(s.layers.map(l => [l.id, !!l.showPowerCircuitInfo, !!l.show_panel_borders]));
    }"""), lambda v: v == page.evaluate(
        "() => JSON.stringify(window.app.project.layers.map(l => [l.id, !!l.showPowerCircuitInfo, !!l.show_panel_borders]))"))
    assert server == page.evaluate(
        "() => JSON.stringify(window.app.project.layers.map(l => [l.id, !!l.showPowerCircuitInfo, !!l.show_panel_borders]))")

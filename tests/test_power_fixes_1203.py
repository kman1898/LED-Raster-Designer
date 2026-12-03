"""Power tab fixes from the 1.7.0 QA pass (2026-12-03).

  * A change to a screen's grid (Columns on the Pixel Map) that re-plans
    its circuits unplugs the circuits it changed IN ITS OWN undo step, with
    its toast. It used to wait for the server's reply to rebuild the
    cabinets, so the unplug landed on the next unrelated edit, inside that
    edit's undo step (ruling sticky-multi-numbers: the clear happens in the
    same step as the change that caused it).
  * Esc closes the Balance phase legs dialog the way Leave it does, like
    every other dialog.

Every expected figure is worked from the formula beside it.

Run locally:
    "C:/Users/Blue Iris/.venvs/led-raster/Scripts/python.exe" scripts/run_tests.py --files tests/test_power_fixes_1203.py
"""

import pytest
from conftest import open_app, replaces_show

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(400)
    yield pg, errors
    context.close()


VX = {'id': 'g1', 'name': 'VX', 'system': '120/208', 'voltage': 208, 'phase': 3,
      'input': 'cam400', 'ratingA': 400,
      'outputRows': [{'id': 'r1', 'connector': 'soca', 'count': 4, 'coupling': 'll', 'breakerA': 20}]}

# V 10 x 5 and H 10 x 6, 200 px cabinets of 200 W at 208 V on 20 A:
# 208 x 16 = 3,328 W a circuit. V runs down the columns, Organized: a
# column is 5 x 200 = 1,000 W, three fit (3,000 W), so 15, 15, 15, 5. H runs
# across: a row is 2,000 W, one a circuit, 6 circuits.
SEED_JS = replaces_show("""async (distro) => {
    const proj = await (await fetch('/api/project')).json();
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [distro];
    delete proj.services;
    delete proj.port_assignments;
    await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(proj)});
    for (const [name, columns, rows, x] of [['V', 10, 5, 0], ['H', 10, 6, 2400]]) {
        await fetch('/api/layer/add', {method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({name, columns, rows, cabinet_width: 200, cabinet_height: 200,
                                  offset_x: x, offset_y: 0})});
    }
    const p = await (await fetch('/api/project')).json();
    const app = window.app;
    app.project = p;
    p.layers.forEach((l, i) => {
        Object.assign(l, { powerVoltage: 208, powerAmperage: 20, panelWatts: 200,
            powerOrganized: true, powerMaximize: false, powerBreakoutType: 'soca-true1',
            powerFlowPattern: i === 0 ? 'tl-v' : 'tl-h', locked: false,
            powerSocaDistro: { 1: 'g1' }, powerSocaNumber: { 1: i + 1 }, powerSocaPhasePos: {},
            powerSocaLengths: {}, powerSocaSplits: [], powerSocaNames: {}, powerSources: [] });
        app.normalizePowerBreakout(l);
    });
    app._circuitTailCache = null;
    app._distroFaceMemo = null;
    app.updateLayers(p.layers);
    await app._layerSavesSettled();
    app.currentLayer = p.layers[0];
    app.selectedLayerIds = new Set([p.layers[0].id]);
    app.renderLayers();
    app.resetHistory('Seed');
    return p.layers.map(l => app.screenCircuits(l).map(c => c.panels.length));
}""")

TOASTS_ON = """() => {
    window.__toasts = [];
    const app = window.app;
    if (!app.__realToast) app.__realToast = app._toast.bind(app);
    app._toast = (m, err, ms) => { window.__toasts.push(m); return app.__realToast(m, err, ms); };
}"""

STATE_JS = """() => {
    const app = window.app;
    app._circuitTailCache = null;
    const [V, H] = app.project.layers;
    return { cols: V.columns,
             n: app.screenCircuits(V).map(c => c.panels.length),
             vDistro: V.powerSocaDistro, hDistro: H.powerSocaDistro,
             multis: [...app._powerNaming(V).socas.values()].map(r => [r.circuits.slice(), r.distroId || null]),
             actions: app.history.slice(0, app.historyIndex + 1).map(h => h.action),
             toasts: window.__toasts.slice() };
}"""


def settle(pg):
    pg.evaluate("async () => { await window.app._layerSavesSettled(); }")
    pg.wait_for_timeout(300)


def test_a_columns_change_unplugs_in_its_own_step(page):
    """V's Columns 10 -> 12: 60 cabinets, 15, 15, 15, 15. Circuit 4 now holds
    columns 10-12 (15 cabinets, was 5): it comes off VX1 in the Columns
    change's own step, with its toast; circuits 1-3 stay on VX1. H's Watts
    200 -> 205 then changes none of H's circuits (2,050 W a row, still one
    a circuit) and unplugs nothing, and undoing it leaves V's circuit 4
    unplugged. One undo of the Columns change plugs it back."""
    pg, errors = page
    seeded = pg.evaluate(SEED_JS, VX)
    assert seeded == [[15, 15, 15, 5], [10] * 6], seeded
    pg.evaluate(TOASTS_ON)
    pg.evaluate("""() => {
        const app = window.app;
        app.selectLayer(app.project.layers[0]);
        app.loadLayerToInputs();
        const el = document.getElementById('screen-columns');
        el.value = '12';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }""")
    # the step is taken before the server's reply lands: read it at once
    now = pg.evaluate(STATE_JS)
    assert now['cols'] == 12 and now['n'] == [15, 15, 15, 15], now
    assert now['actions'] == ['Seed', 'Update Properties'], now
    assert now['multis'] == [[[1, 2, 3], 'g1'], [[4], None]], now
    assert len(now['toasts']) == 1 and now['toasts'][0].startswith('V: circuit ') \
        and 'changed, so it was unplugged from VX' in now['toasts'][0], now
    settle(pg)
    # the reply rebuilt the same cabinets: nothing more to unplug
    after = pg.evaluate(STATE_JS)
    assert after['multis'] == now['multis'] and after['toasts'] == now['toasts'], after
    # an unrelated edit on H: no unplug, no toast, its own step only
    pg.evaluate("""() => {
        const app = window.app, H = app.project.layers[1];
        H.panelWatts = 205;
        app.updateLayers([H], true, 'Panel Watts');
    }""")
    edited = pg.evaluate(STATE_JS)
    assert edited['actions'] == ['Seed', 'Update Properties', 'Panel Watts'], edited
    assert edited['toasts'] == now['toasts'], edited
    assert edited['vDistro'] == after['vDistro'] and edited['hDistro'] == {'1': 'g1'}, edited
    settle(pg)
    pg.evaluate("() => window.app.undo()")
    settle(pg)
    undone = pg.evaluate(STATE_JS)
    assert undone['multis'] == now['multis'], undone      # H's undo leaves V as it was
    pg.evaluate("() => window.app.undo()")
    settle(pg)
    back = pg.evaluate(STATE_JS)
    assert back['cols'] == 10 and back['n'] == [15, 15, 15, 5], back
    assert back['multis'] == [[[1, 2, 3, 4], 'g1']], back
    assert errors == [], errors


def test_esc_closes_the_balance_dialog(page):
    """The Balance dialog's Esc is its Leave it (or Close): the dialog goes
    and nothing is applied."""
    pg, errors = page
    pg.evaluate(SEED_JS, VX)
    pg.evaluate("() => window.app.showBalanceDialog('g1')")
    pg.wait_for_selector('#balance-modal')
    before = pg.evaluate("() => window.app.history.length")
    pg.keyboard.press('Escape')
    pg.wait_for_function("() => !document.getElementById('balance-modal')")
    assert pg.evaluate("() => window.app.history.length") == before
    assert errors == [], errors

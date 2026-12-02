"""A model swap past the new model's limits asks first: Allow or Cancel.

The owner (2026-12-02): "warn first then have to click allow or cancel".
Before a swap from the gear's MODEL list (src/static/js/app-model-swap.js)
the page asks the server what the new model would be past
(POST .../model/check, src/model_swap.py over_limits) with its screens
measured the way a placement sends them. Something over: the app's own
question dialog, "This model is over its limits", one line per problem,
Allow (the swap as always, one undo) or Cancel (nothing changes). Nothing
over: the swap goes at once, no question.

tests/test_model_swap.py covers the over-limit list on the server.
"""

import pytest

from conftest import _CLIENT_EVENTS, open_app, settled

# An S8 carrying SR CENTER on port 1: six 500 x 150 px cabinets in a row,
# 3000 x 150 px, one port's worth. It fits an S8's (or an SX40's) canvas;
# an S4 takes only its fixed sizes, none of them 3000 wide.
SEED_JS = """async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    let proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits; delete proj.snakes;
    await j('PUT', '/api/project', proj);
    const sr = await j('POST', '/api/layer/add', {name: 'SR CENTER', columns: 6, rows: 1,
        cabinet_width: 500, cabinet_height: 150});
    proj = await j('GET', '/api/project');
    proj.layers.find(l => l.id === sr.id).processorType = 'brompton';
    await j('PUT', '/api/project', proj);
    const st = await j('POST', '/api/processors', {deviceId: 'brompton-s8', name: 'FOH'});
    const foh = st.processors[st.processors.length - 1];
    const card = foh.slots[0].card.id;
    await j('POST', '/api/port-assignments/place-overflow', {layerId: String(sr.id),
        cardId: card, screens: [{layerId: String(sr.id), name: 'SR CENTER', ports: 1,
        platform: 'brompton'}], firstPort: 1, lastPort: 1});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    app.renderHardwareDock();
    app.resetHistory('Model Swap Limits Seed');
    // Every question the app asks, counted (a swap within limits asks none).
    if (!app.__askCount) {
        const real = app.appAsk;
        app.__askCount = 0;
        app.appAsk = function (opts) { app.__askCount += 1; return real.call(this, opts); };
    }
    return {foh: foh.id, card, sr: String(sr.id)};
}"""

OPEN_GEAR_JS = """(popId) => {
    const gear = document.querySelector(`[data-hwpop="${popId}"]`);
    if (!gear) return false;
    const pop = document.getElementById('hw-gear-popover');
    const open = !!(pop && pop.style.display !== 'none'
        && window.app._hwPopover && window.app._hwPopover.id === popId);
    if (!open) gear.click();
    const after = document.getElementById('hw-gear-popover');
    return !!(after && after.style.display !== 'none');
}"""

LOADED_JS = """(field) => {
    const sel = document.querySelector(`[data-lrd-field="${field}"]`);
    return !!(sel && sel.dataset.loaded === '1') ? sel.value : null;
}"""

MODEL_JS = """(id) => (window.app._processorsResolved.find(p => p.id === id) || {}).deviceId"""

STORED_JS = """async (id) => (await (await fetch('/api/processors')).json())
    .processors.find(p => p.id === id).deviceId"""

PINS_JS = """(cardId) => ((window.app.project.port_assignments || {}).pins || [])
    .filter(p => p.cardId === cardId).map(p => p.port).sort((a, b) => a - b)"""

DIALOG_JS = """() => {
    const m = document.getElementById('model-swap-limits-modal');
    if (!m) return null;
    const t = m.querySelector('.app-ask-title');
    return {title: t ? t.textContent : '',
            text: m.querySelector('.app-ask-text').textContent,
            buttons: [...m.querySelectorAll('.app-ask-buttons button')].map(b => b.textContent)};
}"""

S4_LINE = ('SR CENTER: canvas 3000 x 150, the S4 takes 1920 x 1080, '
           '1080 x 1920, 1600 x 1200, 2880 x 720 or 720 x 2880.')


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => document.body.dataset.mode === 'data-flow' "
                         "|| !!document.querySelector('#hardware-dock-body')")
    ids = pg.evaluate(SEED_JS)
    ids['errors'] = errors
    ids['field'] = f'processor-model-{ids["foh"]}'
    yield pg, ids
    context.close()


def _pick(pg, ids, device):
    """Open FOH's gear and pick `device` from its MODEL list."""
    pg.keyboard.press('Escape')
    assert pg.evaluate(OPEN_GEAR_JS, f'proc-{ids["foh"]}')
    value = settled(pg, lambda: pg.evaluate(LOADED_JS, ids['field']),
                    lambda v: v is not None, timeout_ms=8000)
    assert value, 'the processor gear has no MODEL list'
    pg.locator(f'[data-lrd-field="{ids["field"]}"]').select_option(device)


def _dialog(pg):
    return settled(pg, lambda: pg.evaluate(DIALOG_JS), lambda d: d is not None,
                   timeout_ms=8000)


def _warned(choice):
    return [e for e in _CLIENT_EVENTS
            if e.startswith('model_swap_warned') and choice in e]


def test_cancel_on_the_warning_changes_nothing(page):
    pg, ids = page
    start = pg.evaluate('() => window.app.historyIndex')
    _pick(pg, ids, 'brompton-s4')
    dialog = _dialog(pg)
    assert dialog, 'no warning before a swap past the S4 canvas'
    assert dialog['title'] == 'This model is over its limits'
    assert dialog['text'].split('\n')[0] == S4_LINE, dialog['text']
    assert dialog['buttons'] == ['Cancel', 'Allow']
    pg.locator('#model-swap-limits-modal button', has_text='Cancel').click()
    assert settled(pg, lambda: pg.evaluate(DIALOG_JS), lambda d: d is None) is None
    pg.wait_for_timeout(300)
    assert pg.evaluate(MODEL_JS, ids['foh']) == 'brompton-s8'
    assert pg.evaluate(STORED_JS, ids['foh']) == 'brompton-s8'
    assert pg.evaluate(PINS_JS, ids['card']) == [1]
    assert pg.evaluate('() => window.app.historyIndex') == start
    sel = pg.locator(f'[data-lrd-field="{ids["field"]}"]')
    if sel.count():
        assert sel.input_value() == 'brompton-s8'
    assert settled(pg, lambda: _warned('cancelled'), bool), list(_CLIENT_EVENTS)
    assert ids['errors'] == []


def test_allow_on_the_warning_swaps_and_one_undo_puts_it_back(page):
    pg, ids = page
    start = pg.evaluate('() => window.app.historyIndex')
    _pick(pg, ids, 'brompton-s4')
    assert _dialog(pg)
    pg.locator('#model-swap-limits-modal button', has_text='Allow').click()
    assert settled(pg, lambda: pg.evaluate(MODEL_JS, ids['foh']),
                   lambda d: d == 'brompton-s4') == 'brompton-s4'
    toast = settled(pg, lambda: pg.evaluate(
        "() => [...document.querySelectorAll('#app-toast-host > div')].map(t => t.textContent)"),
        lambda ts: any('Swapped' in t for t in ts))
    assert any(t.startswith('Swapped FOH to S4.') for t in toast), toast
    assert pg.evaluate(PINS_JS, ids['card']) == [1]
    assert pg.evaluate('() => window.app.historyIndex') == start + 1
    assert settled(pg, lambda: _warned('allowed'), bool), list(_CLIENT_EVENTS)

    pg.keyboard.press('Escape')
    pg.evaluate('() => window.app.undo()')
    assert settled(pg, lambda: pg.evaluate(MODEL_JS, ids['foh']),
                   lambda d: d == 'brompton-s8') == 'brompton-s8'
    assert settled(pg, lambda: pg.evaluate(STORED_JS, ids['foh']),
                   lambda d: d == 'brompton-s8') == 'brompton-s8'
    assert pg.evaluate(PINS_JS, ids['card']) == [1]
    assert ids['errors'] == []


def test_a_swap_within_the_limits_asks_nothing(page):
    pg, ids = page
    asked = pg.evaluate('() => window.app.__askCount')
    _pick(pg, ids, 'brompton-sx40')
    assert settled(pg, lambda: pg.evaluate(MODEL_JS, ids['foh']),
                   lambda d: d == 'brompton-sx40') == 'brompton-sx40'
    assert pg.evaluate(DIALOG_JS) is None
    assert pg.evaluate('() => window.app.__askCount') == asked
    assert pg.evaluate(PINS_JS, ids['card']) == [1]
    assert not _warned('model_swap_warned')
    pg.keyboard.press('Escape')
    assert ids['errors'] == []

"""The MODEL list behind a processor's and a breakout box's gear.

The owner (2026-12-01): "we should also add the ability to change CVT or
processor type on any hardware item". The gear's MODEL row
(src/static/js/app-model-swap.js) shows the current model selected and
the others the server offers (src/model_swap.py), greyed with why in a few
words. A pick is one request and one undo step; the reply's note says
what the new model unplugged; Undo puts it all back; the pull list and
the binder read the new model.

tests/test_model_swap.py covers the rules on the server.
"""

import pytest

from conftest import open_app, settled

SEED_JS = """async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    let proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits; delete proj.snakes;
    await j('PUT', '/api/project', proj);
    const wall = await j('POST', '/api/layer/add', {name: 'WALL', columns: 8, rows: 4,
        cabinet_width: 500, cabinet_height: 500});
    const sl = await j('POST', '/api/layer/add', {name: 'SL', columns: 8, rows: 4,
        cabinet_width: 500, cabinet_height: 500, offset_x: 5000});
    proj = await j('GET', '/api/project');
    proj.layers.find(l => l.id === wall.id).processorType = 'novastar-armor';
    proj.layers.find(l => l.id === sl.id).processorType = 'brompton';
    await j('PUT', '/api/project', proj);

    let st = await j('POST', '/api/processors', {deviceId: 'novastar-novapro-uhd-jr', name: 'FOH'});
    const foh = st.processors[st.processors.length - 1];
    const fohCard = foh.slots[0].card.id;
    st = await j('POST', `/api/processors/${foh.id}/cards/${fohCard}/cvts`,
                 {deviceId: 'novastar-cvt10', pair: false});
    const cvt = st.processors.find(p => p.id === foh.id).slots[0].card.cvts[0].id;

    st = await j('POST', '/api/processors', {deviceId: 'brompton-sq200', name: 'SQ'});
    const sq = st.processors[st.processors.length - 1];
    st = await j('PUT', `/api/processors/${sq.id}/slots/0`, {deviceId: 'brompton-card-qd-s'});
    const qd = st.processors.find(p => p.id === sq.id).slots[0].card;
    for (const b of qd.cvts) await j('DELETE', `/api/processors/${sq.id}/cvts/${b.id}`);
    st = await j('POST', `/api/processors/${sq.id}/cards/${qd.id}/cvts`,
                 {deviceId: 'brompton-xd-s', pair: false});
    const xd = st.processors.find(p => p.id === sq.id).slots[0].card.cvts[0].id;

    const place = (layerId, name, cardId, n, platform) => j('POST',
        '/api/port-assignments/place-overflow', {layerId: String(layerId), cardId,
        screens: [{layerId: String(layerId), name, ports: n, platform}],
        firstPort: 1, lastPort: n});
    await place(wall.id, 'WALL', fohCard, 4, 'novastar-armor');
    await place(sl.id, 'SL', qd.id, 12, 'brompton');

    const app = window.app;
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    app.renderHardwareDock();
    app.resetHistory('Model Swap Seed');
    return {foh: foh.id, fohCard, cvt, sq: sq.id, qd: qd.id, xd,
            wall: String(wall.id), sl: String(sl.id)};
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

OPTIONS_JS = """(field) => {
    const sel = document.querySelector(`[data-lrd-field="${field}"]`);
    if (!sel || sel.dataset.loaded !== '1') return null;
    return {value: sel.value,
            options: [...sel.options].map(o => [o.value, o.textContent, o.disabled])};
}"""

PINS_JS = """(cardId) => ((window.app.project.port_assignments || {}).pins || [])
    .filter(p => p.cardId === cardId).map(p => p.port).sort((a, b) => a - b)"""

BOX_JS = """([procId, boxId]) => {
    const p = window.app._processorsResolved.find(q => q.id === procId);
    for (const s of p.slots) for (const b of (s.card && s.card.cvts) || [])
        if (b.id === boxId) return {deviceId: b.deviceId, deviceName: b.deviceName,
                                    title: b.displayTitle};
    return null;
}"""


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
    yield pg, ids
    context.close()


def _open(pg, pop_id, field):
    pg.keyboard.press('Escape')
    assert pg.evaluate(OPEN_GEAR_JS, pop_id)
    return settled(pg, lambda: pg.evaluate(OPTIONS_JS, field),
                   lambda v: v is not None, timeout_ms=8000)


def test_the_model_lists_show_the_current_model_and_greyed_reasons(page):
    pg, ids = page
    box = _open(pg, f'box-{ids["cvt"]}', f'processor-cvt-model-{ids["cvt"]}')
    assert box, 'the box gear has no MODEL list'
    assert box['value'] == 'novastar-cvt10'
    by_id = {v: (text, off) for v, text, off in box['options']}
    assert by_id['novastar-cvt10'] == ('CVT10-S', False)
    assert by_id['novastar-cvt10-pro'] == ('CVT10 Pro-S', False)
    assert by_id['novastar-cvt8-5g'] == ('CVT8-5G · 40G box, this processor is 10G', True)
    assert 'brompton-xd' not in by_id, 'another vendor\'s box is listed'

    proc = _open(pg, f'proc-{ids["foh"]}', f'processor-model-{ids["foh"]}')
    assert proc and proc['value'] == 'novastar-novapro-uhd-jr'
    by_id = {v: (text, off) for v, text, off in proc['options']}
    assert by_id['novastar-mctrl4k'] == ('MCTRL4K', False)
    assert by_id['brompton-s8'] == ('S8 · NovaStar (Legacy) screens on it', True)
    assert by_id['novastar-mx40-pro'][1] is True
    assert 'novastar-h9' not in by_id, 'a chassis is offered for a one-box unit'
    pg.keyboard.press('Escape')
    assert ids['errors'] == []


def test_a_box_swap_says_what_it_unplugged_and_one_undo_puts_it_back(page):
    pg, ids = page
    pins_before = pg.evaluate(PINS_JS, ids['qd'])
    assert pins_before == list(range(1, 13))
    title = pg.evaluate(BOX_JS, [ids['sq'], ids['xd']])['title']
    field = f'processor-cvt-model-{ids["xd"]}'
    opts = _open(pg, f'box-{ids["xd"]}', field)
    assert opts['value'] == 'brompton-xd-s'
    start = pg.evaluate('() => window.app.historyIndex')
    pg.locator(f'[data-lrd-field="{field}"]').select_option('brompton-xd')
    after = settled(pg, lambda: pg.evaluate(BOX_JS, [ids['sq'], ids['xd']]),
                    lambda b: b and b['deviceId'] == 'brompton-xd')
    assert after['deviceId'] == 'brompton-xd'
    toast = settled(pg, lambda: pg.evaluate(
        "() => [...document.querySelectorAll('#app-toast-host > div')].map(t => t.textContent)"),
        lambda ts: any('Swapped' in t for t in ts))
    assert f'Swapped {title} to XD. Ports 11 and 12 were unplugged: SL ports 11 and 12. ' \
           'Place them again.' in toast, toast
    assert pg.evaluate(PINS_JS, ids['qd']) == list(range(1, 11))
    assert pg.evaluate('() => window.app.historyIndex') == start + 1
    assert pg.evaluate('() => window.app.history[window.app.historyIndex].action') \
        == 'Change Box Model'

    pg.keyboard.press('Escape')
    pg.evaluate('() => window.app.undo()')
    back = settled(pg, lambda: pg.evaluate(BOX_JS, [ids['sq'], ids['xd']]),
                   lambda b: b and b['deviceId'] == 'brompton-xd-s')
    assert back['deviceId'] == 'brompton-xd-s'
    assert settled(pg, lambda: pg.evaluate(PINS_JS, ids['qd']),
                   lambda p: p == pins_before) == pins_before
    stored = pg.evaluate("""async () => (await (await fetch('/api/project')).json())
        .processors.find(p => p.name === 'SQ').slots[0].card.cvts[0].deviceId""")
    assert stored == 'brompton-xd-s'
    assert ids['errors'] == []


def test_the_pull_list_and_the_binder_read_the_new_model(page):
    pg, ids = page
    field = f'processor-model-{ids["foh"]}'
    _open(pg, f'proc-{ids["foh"]}', field)
    pg.locator(f'[data-lrd-field="{field}"]').select_option('novastar-mctrl4k')
    settled(pg, lambda: pg.evaluate(
        "(id) => window.app._processorsResolved.find(p => p.id === id).deviceId",
        ids['foh']), lambda d: d == 'novastar-mctrl4k')
    out = pg.evaluate("""(id) => {
        const app = window.app;
        app._circuitTailCache = null;
        const list = JSON.parse(JSON.stringify(app.buildPullList()));
        const hw = list.hardware.filter(h => h.kind === 'processor')
            .map(h => h.rows.map(r => r.type));
        const proc = app._processorsResolved.find(p => p.id === id);
        const keep = [app._bTableLines, app._bKvLines];
        const seen = [];
        app._bTableLines = (...a) => { seen.push(JSON.stringify(a.slice(1))); return []; };
        app._bKvLines = (...a) => { seen.push(JSON.stringify(a.slice(1))); return []; };
        try { app._bProcessorGroup({list: {hardware: list.hardware}}, proc); }
        finally { [app._bTableLines, app._bKvLines] = keep; }
        return {hw, binder: seen.join(' ')};
    }""", ids['foh'])
    flat = [t for rows in out['hw'] for t in rows]
    assert 'MCTRL4K' in flat and 'NovaPro UHD Jr' not in flat, out['hw']
    assert 'MCTRL4K' in out['binder'] and 'NovaPro UHD Jr' not in out['binder']
    # the screen stayed on its four ports
    assert pg.evaluate(PINS_JS, ids['fohCard']) == [1, 2, 3, 4]
    pg.keyboard.press('Escape')
    assert ids['errors'] == []

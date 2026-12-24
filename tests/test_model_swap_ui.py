"""The MODEL list behind a processor's and a breakout box's gear.

The owner (2026-12-01): "we should also add the ability to change CVT or
processor type on any hardware item". The gear's MODEL row
(src/static/js/app-model-swap.js) shows the current model selected and
the others the server offers (src/model_swap.py), grayed with why in a few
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


def test_the_model_lists_show_the_current_model_and_grayed_reasons(page):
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


ORDER_SEED_JS = """async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const usc = await j('POST', '/api/layer/add', {name: 'USC', columns: 8, rows: 4,
        cabinet_width: 256, cabinet_height: 256, offset_y: 5000});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9', name: 'H9'});
    const h9 = st.processors[st.processors.length - 1].id;
    const card = () => st.processors.find(p => p.id === h9).slots[0].card;
    st = await j('PUT', `/api/processors/${h9}/slots/0`, {deviceId: 'novastar-card-h-4xfiber'});
    st = await j('PUT', `/api/processors/${h9}/cards/${card().id}`, {mode: 'independent'});
    for (const name of ['P1', 'P2']) {
        st = await j('POST', `/api/processors/${h9}/cards/${card().id}/cvts`,
                     {deviceId: 'novastar-cvt4k-s', name, pair: false});
    }
    const [p1, p2] = card().cvts.map(b => b.id);
    await j('PUT', `/api/processors/${h9}/cvts/${p2}`, {portCables: {17: {ft: 50}}});
    await j('POST', '/api/snakes', {name: 'RED', ft: 100, members:
        [18, 19].map(socket => ({kind: 'cvt', id: p2, socket}))});
    await j('POST', '/api/port-assignments/place-overflow', {layerId: String(usc.id),
        cardId: card().id, firstPort: 17, lastPort: 20,
        screens: [{layerId: String(usc.id), name: 'USC', ports: 4}]});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    app.renderHardwareDock();
    app.resetHistory('Box Order Seed');
    return {h9, card: card().id, p1, p2};
}"""

ORDER_JS = """([procId, cardId]) => {
    const app = window.app;
    const card = app._processorsResolved.find(p => p.id === procId).slots[0].card;
    const raw = app.project.processors.find(p => p.id === procId).slots[0].card;
    return {
        on: card.cvts.map(b => `${b.name} ${b.trunkTitle}`),
        pins: app.project.port_assignments.pins.filter(p => p.cardId === cardId)
            .map(p => p.port).sort((a, b) => a - b),
        cables: raw.cvts.map(b => b.portCables || null),
        snake: app.project.snakes.flatMap(s => s.members.map(m => m.socket)),
        tray: [...document.querySelectorAll(
            `#hardware-dock-body [data-lrd-tile^="port-${cardId}-"]`)]
            .filter(t => t.classList.contains('lrd-tile-occupied')
                && t.textContent.includes('USC'))
            .map(t => Number(t.dataset.lrdTile.split('-').pop())),
    };
}"""


def test_the_boxes_after_a_changed_one_close_up_on_the_page(page):
    """Two CVT4K-S, a screen, a cable and a snake on the second: the first
    made a CVT10-S brings the second to OPT 2-3 with all of it, in the page
    without a reload, and one undo and one redo go back and forth."""
    pg, _ids = page
    r = pg.evaluate(ORDER_SEED_JS)
    where = [r['h9'], r['card']]
    before = {'on': ['P1 OPT 1-2', 'P2 OPT 3-4'], 'pins': [17, 18, 19, 20],
              'cables': [None, {'17': {'ft': 50}}], 'snake': [18, 19],
              'tray': [17, 18, 19, 20]}
    assert settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                   lambda v: v == before) == before
    field = f'processor-cvt-model-{r["p1"]}'
    assert _open(pg, f'box-{r["p1"]}', field)['value'] == 'novastar-cvt4k-s'
    start = pg.evaluate('() => window.app.historyIndex')
    pg.locator(f'[data-lrd-field="{field}"]').select_option('novastar-cvt10')
    after = {'on': ['P1 OPT 1', 'P2 OPT 2-3'], 'pins': [9, 10, 11, 12],
             'cables': [None, {'9': {'ft': 50}}], 'snake': [10, 11],
             'tray': [9, 10, 11, 12]}
    assert settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                   lambda v: v == after) == after
    toast = settled(pg, lambda: pg.evaluate(
        "() => [...document.querySelectorAll('#app-toast-host > div')].map(t => t.textContent)"),
        lambda ts: any('P2 moved' in t for t in ts))
    assert 'Swapped P1 to CVT10-S. P2 moved to OPT 2-3 with its screen.' \
        in toast, toast
    assert pg.evaluate('() => window.app.historyIndex') == start + 1
    pg.keyboard.press('Escape')
    for step, want in (('undo', before), ('redo', after), ('undo', before)):
        pg.evaluate(f'() => window.app.{step}()')
        assert settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                       lambda v: v == want) == want, step
    stored = pg.evaluate("""async (id) => (await (await fetch('/api/project')).json())
        .port_assignments.pins.filter(p => p.cardId === id).map(p => p.port)
        .sort((a, b) => a - b)""", r['card'])
    assert stored == [17, 18, 19, 20]
    assert _ids['errors'] == []


def test_the_input_switch_takes_the_next_box_along_on_the_page(page):
    """The box gear's INPUTS set to 1 OPT: the same as a model change, note
    and all, in one undo step."""
    pg, ids = page
    r = pg.evaluate(ORDER_SEED_JS)
    where = [r['h9'], r['card']]
    before = settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                     lambda v: len(v['tray']) == 4)
    assert before['on'] == ['P1 OPT 1-2', 'P2 OPT 3-4']
    assert before['tray'] == [17, 18, 19, 20]
    pg.keyboard.press('Escape')
    assert pg.evaluate(OPEN_GEAR_JS, f'box-{r["p1"]}')
    start = pg.evaluate('() => window.app.historyIndex')
    pg.locator(f'[data-lrd-field="processor-cvt-inputs-{r["p1"]}"] '
               f'[data-level="1"]').click()
    after = settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                    lambda v: v['tray'] == [9, 10, 11, 12])
    assert after['on'] == ['P1 OPT 1', 'P2 OPT 2-3']
    assert after['pins'] == after['tray'] == [9, 10, 11, 12]
    assert after['cables'] == [None, {'9': {'ft': 50}}]
    toast = settled(pg, lambda: pg.evaluate(
        "() => [...document.querySelectorAll('#app-toast-host > div')].map(t => t.textContent)"),
        lambda ts: any('Set P1' in t for t in ts))
    assert 'Set P1 to 1 OPT. P2 moved to OPT 2-3 with its screen.' in toast, toast
    assert pg.evaluate('() => window.app.historyIndex') == start + 1
    pg.keyboard.press('Escape')
    pg.evaluate('() => window.app.undo()')
    assert settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                   lambda v: v == before) == before
    assert ids['errors'] == []


BOX_ORDER_SEED_JS = """async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    delete proj.snakes;
    await j('PUT', '/api/project', proj);
    const usc = await j('POST', '/api/layer/add', {name: 'USC', columns: 8, rows: 4,
        cabinet_width: 256, cabinet_height: 256, offset_y: 9000});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9', name: 'H9'});
    const h9 = st.processors[st.processors.length - 1].id;
    const card = () => st.processors.find(p => p.id === h9).slots[0].card;
    st = await j('PUT', `/api/processors/${h9}/slots/0`, {deviceId: 'novastar-card-h-4xfiber'});
    st = await j('PUT', `/api/processors/${h9}/cards/${card().id}`, {mode: 'independent'});
    const add = async (name) => { st = await j('POST',
        `/api/processors/${h9}/cards/${card().id}/cvts`,
        {deviceId: 'novastar-cvt10', name, pair: false}); };
    for (const name of ['P1', 'GONE', 'P2']) await add(name);
    st = await j('DELETE', `/api/processors/${h9}/cvts/${card().cvts[1].id}`);
    await add('P3');
    const p2 = card().cvts[1].id;
    await j('PUT', `/api/processors/${h9}/cvts/${p2}`, {portCables: {17: {ft: 50}}});
    await j('POST', '/api/snakes', {name: 'RED', ft: 100, members:
        [18, 19].map(socket => ({kind: 'cvt', id: p2, socket}))});
    await j('POST', '/api/port-assignments/place-overflow', {layerId: String(usc.id),
        cardId: card().id, firstPort: 17, lastPort: 20,
        screens: [{layerId: String(usc.id), name: 'USC', ports: 4}]});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    await app.refreshProcessors();
    app.renderHardwareDock();
    app.resetHistory('Box Order Seed');
    return {h9, card: card().id};
}"""


def test_put_boxes_in_list_order_on_the_page(page):
    """The card gear's entry: there while the boxes are out of order, one
    click, one undo step, and gone once they are in order."""
    pg, ids = page
    r = pg.evaluate(BOX_ORDER_SEED_JS)
    where = [r['h9'], r['card']]
    before = {'on': ['P1 OPT 1', 'P2 OPT 3', 'P3 OPT 2'],
              'pins': [17, 18, 19, 20], 'cables': [None, {'17': {'ft': 50}}, None],
              'snake': [18, 19], 'tray': [17, 18, 19, 20]}
    after = {'on': ['P1 OPT 1', 'P2 OPT 2', 'P3 OPT 3'],
             'pins': [9, 10, 11, 12], 'cables': [None, {'9': {'ft': 50}}, None],
             'snake': [10, 11], 'tray': [9, 10, 11, 12]}
    assert settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                   lambda v: v == before) == before
    pg.keyboard.press('Escape')
    assert pg.evaluate(OPEN_GEAR_JS, f'card-{r["card"]}')
    entry = pg.locator(f'[data-lrd-field="processor-card-box-order-{r["card"]}"]')
    assert entry.count() == 1
    assert entry.inner_text() == 'Put boxes in list order' and entry.is_enabled()
    assert entry.get_attribute('title') == (
        'Move the boxes to OPT 1, 2, 3 and on, in the order they are listed, '
        'with no gaps. Each box keeps its screens, cables, snakes, names, '
        'backups and fiber. Undo puts them back.')
    start = pg.evaluate('() => window.app.historyIndex')
    entry.click()
    assert settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                   lambda v: v == after) == after
    toast = settled(pg, lambda: pg.evaluate(
        "() => [...document.querySelectorAll('#app-toast-host > div')].map(t => t.textContent)"),
        lambda ts: any('P3 moved' in t for t in ts))
    assert 'P2 moved to OPT 2 with its screen. P3 moved to OPT 3.' in toast, toast
    assert pg.evaluate('() => window.app.historyIndex') == start + 1
    assert settled(pg, entry.count, lambda n: n == 0) == 0
    pg.keyboard.press('Escape')
    for step, want in (('undo', before), ('redo', after), ('undo', before)):
        pg.evaluate(f'() => window.app.{step}()')
        assert settled(pg, lambda: pg.evaluate(ORDER_JS, where),
                       lambda v: v == want) == want, step
    # a locked screen: the click says why and nothing moves
    pg.evaluate("""async () => {
        const l = window.app.project.layers.find(x => x.name === 'USC' && x.offset_y === 9000);
        await fetch(`/api/layer/${l.id}`, {method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})});
    }""")
    assert pg.evaluate(OPEN_GEAR_JS, f'card-{r["card"]}')
    entry.click()
    why = 'P2 would move. USC is locked. Unlock it to change it.'
    toast = settled(pg, lambda: pg.evaluate(
        "() => [...document.querySelectorAll('#app-toast-host > div')].map(t => t.textContent)"),
        lambda ts: why in ts)
    assert why in toast, toast
    assert pg.evaluate(ORDER_JS, where) == before
    pg.keyboard.press('Escape')
    assert ids['errors'] == []

"""A snake picked per port, like a TAC: combine snakes, or start a new one.

"we need a way to combine snakes ... maybe we look at the old fiber
workflow for this?" (owner, 2026-12-21). His show had two 2-channel snakes,
both named SNAKE D, on box A's ports 4-5 and box B's ports 4-5, which on the
job are ONE 4-channel snake. "Snake these N" only takes one unbroken sweep
of chips, so ports with others between them could never share a snake.

The rulings:
  - "Pick a snake per port, like TAC": every port on the data cable sheet
    has a Snake list - every snake of the show, labeled so two snakes with
    the same name are told apart ("SNAKE D · 2 channel · BOX A"), then New
    snake and None. ONE undo step a pick.
  - "once snake is chosen you can either combine or you can start a new
    one": a snake picked takes the port as another channel; New snake makes
    a snake of the port (the first free SNAKE letter).
  - "since it is like old workflow there is just one name": the port takes
    that snake's name and home run, nothing asked. A snake left with no
    channel goes.
  - The lit ports and a snake's tag get "Add to snake" with the same list;
    a whole snake added to another is ONE 'Combine Snakes' step, and the
    snake it joins keeps its name and length.
  - A port that feeds a locked screen never moves: the locked error says
    why and nothing changes.

Everything downstream reads the combined snake as one: the brackets in both
units, the pull list (one row), the pull sheet workbook, the binder's
Snakes & home runs, and the client log says each pick in plain words.

Run locally (each session takes its own free port):
    python -m pytest tests/test_snake_picker.py -v
"""

import base64
import io
import json

import pytest

from conftest import (private_fixture, private_fixture_missing,  # noqa: E402
                      replaces_show, settled)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

LIVE_SHOW = private_fixture('live-show-h.json')


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Every client log line the page sends, kept on the page to be read.
LOG_CAPTURE_JS = """(() => {
    window.__lrdLogs = [];
    const send = navigator.sendBeacon ? navigator.sendBeacon.bind(navigator) : null;
    if (!send) return;
    navigator.sendBeacon = (url, data) => {
        if (String(url).endsWith('/api/log') && data && typeof data.text === 'function') {
            data.text().then(t => { try { window.__lrdLogs.push(JSON.parse(t)); } catch (e) {} });
        }
        return send(url, data);
    };
})()"""

# Every fetch counted open until its reply is read, so the page can be
# waited on until it has gone quiet (test_data_snakes.py's own pair).
OPEN_FETCHES_JS = """(() => {
    const send = window.fetch.bind(window);
    window.__lrdOpenFetches = 0;
    window.fetch = (...args) => {
        window.__lrdOpenFetches++;
        let done = false;
        const close = () => {
            if (done) return;
            done = true;
            setTimeout(() => { window.__lrdOpenFetches--; }, 0);
        };
        return send(...args).then(res => {
            let reading = false;
            for (const k of ['json', 'text', 'blob', 'arrayBuffer']) {
                const read = res[k].bind(res);
                res[k] = () => { reading = true; return read().finally(close); };
            }
            setTimeout(() => { if (!reading) close(); }, 0);
            return res;
        }, err => { close(); throw err; });
    };
})()"""

SETTLE_JS = """async () => {
    const app = window.app;
    const frame = () => new Promise(r => requestAnimationFrame(() => r()));
    const quiet = () => window.__lrdOpenFetches === 0 && !app._saveStateTimer
        && !(app._restorePutsInFlight && app._restorePutsInFlight.size);
    const until = Date.now() + 10000;
    for (;;) {
        await app._layerSavesSettled();
        if (quiet()) {
            await frame();
            while (app._dockMasonryRaf) await frame();
            if (quiet()) return;
        }
        if (Date.now() > until) {
            throw new Error('page never settled: '
                + `${window.__lrdOpenFetches} fetches open`);
        }
        await new Promise(r => setTimeout(r, 10));
    }
}"""


def _settle(page):
    page.evaluate(SETTLE_JS)


# One H9: card A with a CVT4K-S (BOX A) delivering its sockets, card B the
# same (BOX B), B backing A 1:1. WALL takes six ports onto card A, so box
# A's sockets 1-6 are its primaries and box B's 1-6 their returns.
SEED_JS = replaces_show("""async () => {
    const proj = await (await fetch('/api/project')).json();
    proj.layers = [];
    proj.groups = [];
    proj.processors = [];
    proj.distros = [];
    proj.snakes = [];
    delete proj.port_assignments;
    await fetch('/api/project', {method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(proj)});
    await fetch('/api/layer/add', {method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: 'WALL', columns: 8, rows: 12,
                              cabinet_width: 200, cabinet_height: 200})});
    const post = (url, body) => fetch(url, {method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)}).then(r => r.json());
    const put = (url, body) => fetch(url, {method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)}).then(r => r.json());
    let st = await post('/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    const ids = {procId: pid};
    for (const [slot, name] of [[0, 'A'], [1, 'B']]) {
        st = await put(`/api/processors/${pid}/slots/${slot}`,
                       {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
        const cardId = st.processors[0].slots[slot].card.id;
        await put(`/api/processors/${pid}/cards/${cardId}`, {name});
        st = await post(`/api/processors/${pid}/cards/${cardId}/cvts`,
                        {deviceId: 'novastar-cvt4k-s', pair: false});
        const boxId = st.processors[0].slots[slot].card.cvts[0].id;
        await put(`/api/processors/${pid}/cvts/${boxId}`, {name: `BOX ${name}`});
        ids[`card${name}`] = cardId;
        ids[`box${name}`] = boxId;
    }
    await put(`/api/processors/${pid}`, {redundancy: true});
    await put(`/api/processors/${pid}/cards/${ids.cardA}`, {backupCardId: ids.cardB});
    const app = window.app;
    const p1 = await (await fetch('/api/project')).json();
    for (const l of p1.layers) {
        await put(`/api/layer/${l.id}`, {processorType: 'novastar-armor'});
    }
    app.project = await (await fetch('/api/project')).json();
    app.dedupeProjectLayers('snake_picker_setup');
    const wall = app.project.layers[0];
    app.selectLayer(wall);
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                                 {layerId: String(wall.id), cardId: ids.cardA});
    app.renderLayers();
    app.renderHardwareDock();
    const scr = app._assignment.screens.find(s => s.layerId === String(wall.id));
    ids.id = wall.id;
    ids.ports = scr.ports.map(pt => pt.number);
    return ids;
}""")

# Back to the start of every test: no port cables, the wall unlocked, and
# his two snakes - SNAKE D on box A's 4-5 (150') and SNAKE D on box B's 4-5
# (75') - with history starting there.
RESET_JS = """async (ids) => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    if (app._traySweepClear) app._traySweepClear();
    if (app.hideContextMenu) app.hideContextMenu();
    const wall = app.project.layers.find(l => l.id === ids.id);
    if (wall.locked) {
        await j('PUT', `/api/layer/${wall.id}`, {locked: false});
        wall.locked = false;
    }
    for (const s of (await j('GET', '/api/processors')).snakes || []) {
        await j('DELETE', `/api/snakes/${s.id}`);
    }
    for (const b of [ids.boxA, ids.boxB]) {
        await j('PUT', `/api/processors/${ids.procId}/cvts/${b}`, {portCables: {}});
    }
    const m = (box, socket) => ({kind: 'cvt', id: box, socket});
    await j('POST', '/api/snakes', {name: 'SNAKE D', ft: 150,
                                    members: [m(ids.boxA, 4), m(ids.boxA, 5)]});
    await j('POST', '/api/snakes', {name: 'SNAKE D', ft: 75,
                                    members: [m(ids.boxB, 4), m(ids.boxB, 5)]});
    await app.refreshProcessors();
    for (const b of [ids.boxA, ids.boxB]) {
        app._setDataCableSheetOpen({kind: 'cvt', id: b}, false);
    }
    app.renderHardwareDock();
    app.resetHistory('Snake Picker Seed');
    window.__lrdLogs = [];
    const s = app.getShowSnakes();
    return {snakeA: s[0].id, snakeB: s[1].id};
}"""

# The show's snakes as the client holds them, and where history stands.
SHOW_JS = """() => {
    const app = window.app;
    return {
        snakes: app.getShowSnakes().map(s => ({
            id: s.id, name: s.name, ft: s.ft == null ? null : s.ft,
            members: s.members.map(m => [m.kind === 'cvt' ? m.id : m.kind, m.socket]),
        })),
        action: app.history[app.historyIndex].action,
        index: app.historyIndex,
    };
}"""

# One port's Snake picker: its options as listed and the value it shows.
PICKER_JS = """(key) => {
    const sel = document.querySelector(`[data-lrd-field="${key}"]`);
    if (!sel) return null;
    return {
        value: sel.value,
        options: [...sel.options].map(o => o.textContent),
        values: [...sel.options].map(o => o.value),
    };
}"""

TRAY_JS = """([kind, id]) => {
    const grid = document.querySelector(
        `.hw-dock-grid[data-lrd-snake-owner="${kind}:${id}"]`);
    if (!grid) return null;
    // the whole of each tag: a short bracket shows only part of it
    return [...grid.querySelectorAll('.hw-dock-snake')].map(b =>
        ((b.querySelector('.hw-dock-snake-tag') || {}).title || '').split('. Right-click')[0]);
}"""

PULL_JS = """() => {
    const app = window.app;
    app._circuitTailCache = null;
    const list = app.buildPullList();
    return {
        rows: list.positions.map(p => [p.name, p.rows.map(
            r => [r.type, r.length, r.qty, r.label, r.notes])]),
        hardware: (list.hardware || []).map(
            h => [h.kind, h.name, h.rows.map(r => [r.type, r.length, r.qty, r.notes || ''])]),
    };
}"""

# The pull sheet workbook, built the way File > Export builds it, as base64.
XLSX_JS = """async () => {
    const app = window.app;
    if (typeof app.refreshPortAssignment === 'function') await app.refreshPortAssignment();
    const built = app.buildPullSheet();
    const pullList = typeof app.pullPositionOrder === 'function'
        ? { ...built, positions: app.pullPositionOrder(built).map(i => built.positions[i]) } : built;
    const r = await fetch('/api/export/pull-sheet', {method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({project_name: 'Snake Picker', ...app._pullSheetDate(),
                              engineer: '', rev: pullList.settings && pullList.settings.rev,
                              pull_list: pullList})});
    if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
}"""

# The binder's tables for the data side of the show, as planned.
BINDER_JS = """() => {
    const app = window.app;
    const tables = [];
    const orig = app._bTableLines;
    app._bTableLines = function (book, spec) {
        tables.push({ title: spec.title,
                      rows: (spec.rows || []).filter(r => r.cells).map(r => r.cells.slice()) });
        return orig.apply(this, arguments);
    };
    const opts = Object.assign(app.readBinderOptions(),
        { scope: { kind: 'show' }, hardware: true, pull: false, cover: false, wiring: false,
          sides: { power: false, data: true } });
    try { app.planBinder(opts); } finally { app._bTableLines = orig; }
    return tables;
}"""

MENU_JS = """() => {
    const menu = document.getElementById('context-menu');
    const shown = menu && menu.style.display === 'block';
    const row = menu && menu.querySelector('[data-action="hw-snake-join"]');
    return {
        shown: !!shown,
        items: !shown ? [] : [...menu.querySelectorAll('.menu-option')]
            .filter(el => getComputedStyle(el).display !== 'none')
            .filter(el => !el.closest('.menu-submenu'))
            .map(el => ({action: el.dataset.action,
                         text: (el.querySelector(':scope > .menu-label-text') || el).textContent.trim()})),
        join: row && getComputedStyle(row).display !== 'none'
            ? [...row.querySelectorAll('.menu-submenu .menu-option')].map(el => el.textContent.trim())
            : null,
    };
}"""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(OPEN_FETCHES_JS)
    context.add_init_script(LOG_CAPTURE_JS)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function('() => window.app && window.app._initialLoadComplete')
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    _settle(pg)
    ids = pg.evaluate(SEED_JS)
    _settle(pg)
    assert ids['ports'] == [1, 2, 3, 4, 5, 6], ids
    yield pg, ids, errors
    context.close()


def _reset(pg, ids):
    out = pg.evaluate(RESET_JS, ids)
    _settle(pg)
    return out


def _sheet_open(pg, owner_id, want_open=True):
    up = pg.evaluate(
        """(id) => !!document.querySelector(
            `.hw-dock-cablesheet[data-lrd-cable-sheet="cvt:${id}"]`)""", owner_id)
    if up != want_open:
        pg.locator(f'[data-lrd-field="data-cable-sheet-{owner_id}"]').click()
        _settle(pg)


def _pick(pg, owner_id, socket, value):
    key = f'data-snake-pick-{owner_id}-{socket}'
    pg.locator(f'[data-lrd-field="{key}"]').scroll_into_view_if_needed()
    pg.select_option(f'[data-lrd-field="{key}"]', value=value)
    _settle(pg)


def _undo(pg):
    pg.evaluate('() => window.app.undo()')
    _settle(pg)


def _redo(pg):
    pg.evaluate('() => window.app.redo()')
    _settle(pg)


def _logs(pg, action):
    return settled(pg, lambda: [d['details'] for d in pg.evaluate('() => window.__lrdLogs')
                                if d.get('action') == action],
                   lambda v: bool(v), 3000)


def _right_click(pg, locator):
    locator.scroll_into_view_if_needed()
    b = locator.bounding_box()
    pg.mouse.click(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2, button='right')
    pg.wait_for_function(
        "() => document.getElementById('context-menu').style.display === 'block'")
    return pg.evaluate(MENU_JS)


def _take_join(pg, i):
    """Open "Add to snake"'s list with a click, as a person does, and take
    its entry I."""
    pg.locator('#context-menu [data-action="hw-snake-join"]').click()
    pg.locator(f'#context-menu [data-action="hw-snake-j{i}"]').click()
    _settle(pg)


def _chip_center(pg, card_id, n):
    pg.evaluate("""(key) => {
        const el = document.querySelector(`[data-hwdock="${key}"]`);
        if (el) el.scrollIntoView({ block: 'nearest' });
    }""", f'port-{card_id}-{n}')
    box = pg.locator(f'[data-hwdock="port-{card_id}-{n}"]').bounding_box()
    assert box, f'no chip port-{card_id}-{n}'
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


def _alt_sweep(pg, card_id, a, b):
    """Hold Alt, press on chip a, drag across to chip b, release."""
    x1, y1 = _chip_center(pg, card_id, a)
    x2, y2 = _chip_center(pg, card_id, b)
    pg.keyboard.down('Alt')
    pg.mouse.move(x1, y1)
    pg.mouse.down()
    pg.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, steps=4)
    pg.mouse.move(x2, y2, steps=4)
    pg.mouse.up()
    pg.keyboard.up('Alt')
    pg.evaluate('() => new Promise(r => setTimeout(r, 0))')


def _snake_rows(pull):
    return [r for _name, rs in pull['rows'] for r in rs if r[0].endswith('Snake')]


def _combined_downstream(pg, ids):
    """Everything downstream reads the one 4-channel SNAKE D: a bracket in
    each unit with the whole count, ONE pull row, the workbook, the
    binder."""
    _sheet_open(pg, ids['boxA'], False)
    _sheet_open(pg, ids['boxB'], False)
    want = "SNAKE D · 4 channel · 150' ↔"
    assert pg.evaluate(TRAY_JS, ['cvt', ids['boxA']]) == [want]
    assert pg.evaluate(TRAY_JS, ['cvt', ids['boxB']]) == [want]
    pull = pg.evaluate(PULL_JS)
    assert _snake_rows(pull) == [['etherCON Snake', "150'", 1,
                                  'BOX A-4, BOX A-5, BOX B-4, BOX B-5',
                                  'SNAKE D · 4 channel']], pull
    hw = [h for h in pull['hardware'] if h[0] == 'processor']
    assert [len([r for r in h[2] if r[0] == 'etherCON Snake']) for h in hw] == [1], hw
    # the workbook the pull sheet export saves: one row for the snake
    openpyxl = pytest.importorskip('openpyxl', reason='openpyxl not installed')
    raw = pg.evaluate(XLSX_JS)
    assert raw, 'the pull sheet did not build'
    wb = openpyxl.load_workbook(io.BytesIO(base64.b64decode(raw)))
    texts = [str(c.value) for ws in wb.worksheets for row in ws.iter_rows() for c in row
             if c.value is not None]
    assert not [t for t in texts if '2 channel' in t], texts
    rows = [[str(c.value or '') for c in row] for ws in wb.worksheets
            if ws.title != 'GEAR LIST' for row in ws.iter_rows()]
    said = [r for r in rows if any('SNAKE D · 4 channel' in c for c in r)]
    assert len(said) == 1, said
    # the binder: every Snakes & home runs row reads the one snake whole
    tables = pg.evaluate(BINDER_JS)
    runs = [r for t in tables if t['title'] == 'Snakes & home runs' for r in t['rows']
            if r[1] == 'snake']
    assert runs and all(r[0] == 'SNAKE D · 4 channel' for r in runs), runs
    assert {r[2] for r in runs} == {"150'"}, runs


def test_two_snakes_named_alike_are_told_apart_and_a_port_joins_one(page):
    """His show, made here: SNAKE D on box A's 4-5 and SNAKE D on box B's
    4-5. Box B's port 4 lists both, each with its size and its box, then New
    snake and None. Port 4 then port 5 pick box A's SNAKE D: one 'Add to
    Snake' step each, box B's snake goes when its last channel leaves, and
    box A's keeps its name and 150'. Undo twice: the two snakes again;
    redo twice: one."""
    pg, ids, errors = page
    snk = _reset(pg, ids)
    _sheet_open(pg, ids['boxB'], True)
    picker = pg.evaluate(PICKER_JS, f'data-snake-pick-{ids["boxB"]}-4')
    assert picker['options'] == ['SNAKE D · 2 channel · BOX A', 'SNAKE D · 2 channel · BOX B',
                                 '──────────', 'New snake', '──────────', 'None'], picker
    assert picker['value'] == snk['snakeB'], picker
    # a loose port shows None
    assert pg.evaluate(PICKER_JS, f'data-snake-pick-{ids["boxB"]}-1')['value'] == ''
    start = pg.evaluate(SHOW_JS)['index']
    _pick(pg, ids['boxB'], 4, snk['snakeA'])
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Add to Snake' and show['index'] == start + 1, show
    assert show['snakes'] == [
        {'id': snk['snakeA'], 'name': 'SNAKE D', 'ft': 150,
         'members': [[ids['boxA'], 4], [ids['boxA'], 5], [ids['boxB'], 4]]},
        {'id': snk['snakeB'], 'name': 'SNAKE D', 'ft': 75,
         'members': [[ids['boxB'], 5]]}], show
    assert pg.evaluate(PICKER_JS, f'data-snake-pick-{ids["boxB"]}-5')['options'][:2] == [
        'SNAKE D · 3 channel · BOX A, BOX B', 'SNAKE D · 1 channel · BOX B']
    _pick(pg, ids['boxB'], 5, snk['snakeA'])
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Add to Snake' and show['index'] == start + 2, show
    assert show['snakes'] == [
        {'id': snk['snakeA'], 'name': 'SNAKE D', 'ft': 150,
         'members': [[ids['boxA'], 4], [ids['boxA'], 5], [ids['boxB'], 4], [ids['boxB'], 5]]}], show
    # the server holds the same
    served = pg.evaluate("async () => (await (await fetch('/api/processors')).json()).snakes")
    assert [len(s['members']) for s in served] == [4], served
    # the log says each pick in plain words
    said = [d.get('_msg') for d in _logs(pg, 'data_snake_pick')]
    assert said == ['BOX B port 4 joined SNAKE D, 3 channel now',
                    'BOX B port 5 joined SNAKE D, 4 channel now'], said
    _combined_downstream(pg, ids)
    _undo(pg)
    _undo(pg)
    show = pg.evaluate(SHOW_JS)
    assert show['index'] == start, show
    assert [s['members'] for s in show['snakes']] == [
        [[ids['boxA'], 4], [ids['boxA'], 5]], [[ids['boxB'], 4], [ids['boxB'], 5]]], show
    assert pg.evaluate(TRAY_JS, ['cvt', ids['boxB']]) == ["SNAKE D · 2 channel · 75'"]
    _redo(pg)
    _redo(pg)
    show = pg.evaluate(SHOW_JS)
    assert [len(s['members']) for s in show['snakes']] == [4], show
    assert errors == [], errors


def test_new_snake_and_none_from_a_port(page):
    """New snake on a loose port makes a 1-channel snake of it under the
    first free SNAKE letter, ONE 'Snake Ports' step; None takes it out
    again, ONE 'Unsnake' step. A loose port's own home run is the snake's
    once it joins one, so its typed length goes with the pick."""
    pg, ids, errors = page
    _reset(pg, ids)
    _sheet_open(pg, ids['boxA'], True)
    ft = pg.locator(f'[data-lrd-field="data-cable-ft-{ids["boxA"]}-6"]')
    ft.fill('50')
    ft.press('Tab')
    _settle(pg)
    start = pg.evaluate(SHOW_JS)['index']
    _pick(pg, ids['boxA'], 6, 'new')
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Snake Ports' and show['index'] == start + 1, show
    made = [s for s in show['snakes'] if s['members'] == [[ids['boxA'], 6]]]
    assert [s['name'] for s in made] == ['SNAKE A'], show
    assert pg.evaluate(PICKER_JS, f'data-snake-pick-{ids["boxA"]}-6')['value'] == made[0]['id']
    assert pg.evaluate(
        "(id) => window.app._dataCableOwner('cvt', id).rec.portCables || {}", ids['boxA']) == {}
    assert [d.get('_msg') for d in _logs(pg, 'data_snake_pick')] == [
        'BOX A port 6 is a new snake, SNAKE A']
    _pick(pg, ids['boxA'], 6, '')
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Unsnake' and show['index'] == start + 2, show
    assert len(show['snakes']) == 2, show
    _undo(pg)
    assert len(pg.evaluate(SHOW_JS)['snakes']) == 3
    _undo(pg)
    show = pg.evaluate(SHOW_JS)
    assert len(show['snakes']) == 2 and show['index'] == start, show
    # the length typed before the pick is back with it
    assert pg.evaluate(
        "(id) => (window.app._dataCableOwner('cvt', id).rec.portCables || {})['6'].ft",
        ids['boxA']) == 50
    _redo(pg)
    assert [s['name'] for s in pg.evaluate(SHOW_JS)['snakes']] == ['SNAKE D', 'SNAKE D', 'SNAKE A']
    assert errors == [], errors


def test_ports_apart_on_one_box_share_a_snake(page):
    """What one sweep could never do: port 1 starts a snake and port 3
    joins it, with port 2 between them left alone."""
    pg, ids, errors = page
    _reset(pg, ids)
    _sheet_open(pg, ids['boxA'], True)
    start = pg.evaluate(SHOW_JS)['index']
    _pick(pg, ids['boxA'], 1, 'new')
    new_id = [s for s in pg.evaluate(SHOW_JS)['snakes'] if s['name'] == 'SNAKE A'][0]['id']
    _pick(pg, ids['boxA'], 3, new_id)
    show = pg.evaluate(SHOW_JS)
    assert show['index'] == start + 2 and show['action'] == 'Add to Snake', show
    mine = [s for s in show['snakes'] if s['id'] == new_id][0]
    assert mine['members'] == [[ids['boxA'], 1], [ids['boxA'], 3]], show
    assert pg.evaluate(PICKER_JS, f'data-snake-pick-{ids["boxA"]}-2')['value'] == ''
    _sheet_open(pg, ids['boxA'], False)
    tags = pg.evaluate(TRAY_JS, ['cvt', ids['boxA']])
    assert tags.count('SNAKE A · 2 channel') >= 1, tags
    pull = pg.evaluate(PULL_JS)
    rows = [r for r in _snake_rows(pull) if r[4].startswith('SNAKE A')]
    assert rows == [['etherCON Snake', '', 1, 'BOX A-1, BOX A-3',
                     'SNAKE A · 2 channel; no length']], pull
    _undo(pg)
    mine = [s for s in pg.evaluate(SHOW_JS)['snakes'] if s['id'] == new_id][0]
    assert mine['members'] == [[ids['boxA'], 1]]
    _redo(pg)
    mine = [s for s in pg.evaluate(SHOW_JS)['snakes'] if s['id'] == new_id][0]
    assert mine['members'] == [[ids['boxA'], 1], [ids['boxA'], 3]]
    assert errors == [], errors


def test_a_whole_snake_combines_from_its_tag(page):
    """Right-click box B's SNAKE D tag: "Add SNAKE D to snake" lists the
    other snake as the pickers do. Taking it is ONE 'Combine Snakes' step:
    box B's channels join box A's SNAKE D, which keeps its name and its
    150' (box B's 75' goes with its snake), and the log says so."""
    pg, ids, errors = page
    snk = _reset(pg, ids)
    start = pg.evaluate(SHOW_JS)['index']
    tag = pg.locator(f'.hw-dock-grid[data-lrd-snake-owner="cvt:{ids["boxB"]}"] .hw-dock-snake-tag')
    menu = _right_click(pg, tag)
    assert [i['text'] for i in menu['items']] == [
        'Rename SNAKE D', 'Set home run of SNAKE D…', 'Unsnake SNAKE D',
        'Add SNAKE D to snake'], menu
    assert menu['join'] == ['SNAKE D · 2 channel · BOX A'], menu
    _take_join(pg, 0)
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Combine Snakes' and show['index'] == start + 1, show
    assert show['snakes'] == [
        {'id': snk['snakeA'], 'name': 'SNAKE D', 'ft': 150,
         'members': [[ids['boxA'], 4], [ids['boxA'], 5], [ids['boxB'], 4], [ids['boxB'], 5]]}], show
    said = [d.get('_msg') for d in _logs(pg, 'data_snake_combine')]
    assert said == ['SNAKE D · 2 channel · BOX B combined into SNAKE D · 2 channel · BOX A: '
                    'SNAKE D is 4 channel now'], said
    _combined_downstream(pg, ids)
    _undo(pg)
    show = pg.evaluate(SHOW_JS)
    assert show['index'] == start and len(show['snakes']) == 2, show
    assert [s['ft'] for s in show['snakes']] == [150, 75], show
    _redo(pg)
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Combine Snakes' and len(show['snakes']) == 1, show
    assert errors == [], errors


def test_lit_ports_add_to_a_snake(page):
    """Alt-sweep box B's chips 1-2 (loose) and right-click: next to "Snake
    these 2" sits "Add these 2 to snake", listing both snakes. Taking box
    A's makes them its channels in ONE 'Add to Snake' step."""
    pg, ids, errors = page
    snk = _reset(pg, ids)
    start = pg.evaluate(SHOW_JS)['index']
    _alt_sweep(pg, ids['cardB'], 1, 2)
    x, y = _chip_center(pg, ids['cardB'], 2)
    pg.mouse.click(x, y, button='right')
    pg.wait_for_function(
        "() => document.getElementById('context-menu').style.display === 'block'")
    menu = pg.evaluate(MENU_JS)
    texts = [i['text'] for i in menu['items']]
    assert 'Snake these 2 (Alt+Enter)' in texts and texts[-1] == 'Add these 2 to snake', menu
    assert menu['join'] == ['SNAKE D · 2 channel · BOX A', 'SNAKE D · 2 channel · BOX B'], menu
    _take_join(pg, 0)
    show = pg.evaluate(SHOW_JS)
    assert show['action'] == 'Add to Snake' and show['index'] == start + 1, show
    mine = [s for s in show['snakes'] if s['id'] == snk['snakeA']][0]
    assert mine['members'] == [[ids['boxA'], 4], [ids['boxA'], 5],
                               [ids['boxB'], 1], [ids['boxB'], 2]], show
    assert [d.get('_msg') for d in _logs(pg, 'data_snake_pick')] == [
        '2 ports joined SNAKE D, 4 channel now']
    _undo(pg)
    mine = [s for s in pg.evaluate(SHOW_JS)['snakes'] if s['id'] == snk['snakeA']][0]
    assert len(mine['members']) == 2
    assert errors == [], errors


def test_a_locked_screen_keeps_its_ports_snakes(page):
    """WALL locked: a pick on a port that feeds it, and combining a snake
    whose ports feed it, are refused with the locked error. Nothing moves,
    no step is taken, the picker shows the snake it had, and the log says
    what was refused."""
    pg, ids, errors = page
    snk = _reset(pg, ids)
    pg.evaluate("""async (id) => {
        const app = window.app;
        const wall = app.project.layers.find(l => l.id === id);
        await fetch(`/api/layer/${id}`, {method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({locked: true})});
        wall.locked = true;
    }""", ids['id'])
    _settle(pg)
    before = pg.evaluate(SHOW_JS)
    _sheet_open(pg, ids['boxB'], True)
    _pick(pg, ids['boxB'], 4, snk['snakeA'])
    after = pg.evaluate(SHOW_JS)
    assert after == before, (before, after)
    assert pg.evaluate(PICKER_JS, f'data-snake-pick-{ids["boxB"]}-4')['value'] == snk['snakeB']
    toast = settled(pg, lambda: pg.evaluate(
        "() => [...document.querySelectorAll('#app-toast-host div')]"
        ".map(t => t.textContent).join(' | ')"),
        lambda t: 'WALL is locked' in t, 3000)
    assert 'WALL is locked. Unlock it to change it.' in toast, toast
    refused = _logs(pg, 'data_snake_pick_locked_refused')
    assert refused and refused[0]['screens'] == ['WALL'], refused
    assert refused[0]['_msg'] == 'Adding BOX B port 4 to SNAKE D refused: WALL is locked', refused
    # New snake on a port of the locked wall is refused the same way
    _pick(pg, ids['boxB'], 6, 'new')
    assert pg.evaluate(SHOW_JS) == before
    # and so is combining from the tag
    _sheet_open(pg, ids['boxB'], False)
    tag = pg.locator(f'.hw-dock-grid[data-lrd-snake-owner="cvt:{ids["boxB"]}"] .hw-dock-snake-tag')
    _right_click(pg, tag)
    _take_join(pg, 0)
    assert pg.evaluate(SHOW_JS) == before
    assert errors == [], errors
    _reset(pg, ids)


@pytest.mark.skipif(bool(private_fixture_missing(LIVE_SHOW)),
                    reason=str(private_fixture_missing(LIVE_SHOW)))
def test_the_live_show_two_snakes_become_one(e2e_server, pw_browser):
    """On the frozen show: box cvt6's ports 4 and 5 pick box cvt3's snake of
    the same name. One snake of 4 channels is left, cvt6's own is gone, and
    the pull list says the snake on ONE row. Runs in its own page and puts
    the server's project back when it is done."""
    with open(LIVE_SHOW, encoding='utf-8') as fh:
        project = json.load(fh)
    near = [s for s in project['snakes'] if [(m['id'], m['socket']) for m in s['members']]
            == [('cvt3', 4), ('cvt3', 5)]]
    far = [s for s in project['snakes'] if [(m['id'], m['socket']) for m in s['members']]
           == [('cvt6', 4), ('cvt6', 5)]]
    assert len(near) == 1 and len(far) == 1 and near[0]['name'] == far[0]['name'], \
        'fixture: two 2-channel snakes of one name on cvt3 4-5 and cvt6 4-5'
    name = near[0]['name']
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(OPEN_FETCHES_JS)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    try:
        pg.goto(e2e_server, wait_until='domcontentloaded')
        pg.wait_for_function('() => window.app && window.app._initialLoadComplete')
        before = pg.evaluate("async () => (await fetch('/api/project')).json()")
        try:
            pg.locator('[data-mode="data-flow"]').click()
            pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
            _settle(pg)
            pg.evaluate(replaces_show("""async (project) => {
                const app = window.app;
                const j = (method, url, body) => fetch(url, {method,
                    headers: {'Content-Type': 'application/json'},
                    body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
                await j('PUT', '/api/project', project);
                app.project = await j('GET', '/api/project');
                app.dedupeProjectLayers('snake_picker_live_show');
                await app.refreshProcessors();
                await app.refreshPortAssignment();
                app.renderLayers();
                app.renderHardwareDock();
                app.resetHistory('Snake Picker Live Show');
            }"""), project)
            _settle(pg)
            _sheet_open(pg, 'cvt6', True)
            picker = pg.evaluate(PICKER_JS, 'data-snake-pick-cvt6-4')
            assert picker['value'] == far[0]['id'], picker
            labels = dict(zip(picker['values'], picker['options']))
            assert labels[near[0]['id']] != labels[far[0]['id']], labels
            _pick(pg, 'cvt6', 4, near[0]['id'])
            _pick(pg, 'cvt6', 5, near[0]['id'])
            show = pg.evaluate(SHOW_JS)
            assert show['index'] == 2 and show['action'] == 'Add to Snake', show
            ours = [s for s in show['snakes'] if s['name'] == name]
            assert len(ours) == 1 and ours[0]['id'] == near[0]['id'], show
            assert ours[0]['members'] == [['cvt3', 4], ['cvt3', 5], ['cvt6', 4], ['cvt6', 5]], ours
            assert not [s for s in show['snakes'] if s['id'] == far[0]['id']], show
            pull = pg.evaluate(PULL_JS)
            rows = [r for r in _snake_rows(pull) if r[4].startswith(f'{name} ')]
            assert len(rows) == 1 and rows[0][4].startswith(f'{name} · 4 channel') \
                and rows[0][2] == 1, rows
            _undo(pg)
            _undo(pg)
            show = pg.evaluate(SHOW_JS)
            assert len([s for s in show['snakes'] if s['name'] == name]) == 2, show
            assert errors == [], errors
        finally:
            pg.evaluate(replaces_show("""async (project) => {
                await fetch('/api/project', {method: 'PUT',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(project)});
            }"""), before)
    finally:
        context.close()

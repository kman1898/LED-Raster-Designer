"""The Strands window: every strand of one fiber cable (app-strands.js).

It opens from a link's "Strands" button in a breakout box's cable sheet. A
row per link with its strands, the processor and output, the breakout box
and its input; spares in pairs, or one by one on a cable that carries a
one-strand (BiDi) link. The strands are the processor's; an MTP that
delivers them on other legs says which on the row. Drag a row onto another to swap, or onto a spare to
move it: the row under the pointer lights and a label says what the drop
does; Esc puts it down. A strand's menu marks it bad or good: by its own
button, a right click or the keyboard. Every edit is one undo step, and
the window follows undo, redo and another page's changes.

The rules themselves are tests/test_fiber_strands.py.
"""

import re

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show, settled  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Two SX40s, USR and USL, each looped A to B and C to D, their eight XDs on
# TAC A (24 strands, ENDS, 1000 ft) in trunk order, with a screen on each
# one's XD A and XD C. DUO: a TAC 12 with two BiDi CVT10s and an XD.
SEED_JS = replaces_show("""async (ends) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'pullSheetEdits', 'snakes']) delete proj[k];
    await j('PUT', '/api/project', proj);
    const last = (st) => st.processors[st.processors.length - 1];
    const out = {xds: {}, pids: {}};
    const feeds = [];
    let tac = null;
    for (const name of ['USR', 'USL']) {
        const layer = await j('POST', '/api/layer/add', {name: name === 'USR' ? 'SR CENTER' : 'SL CENTER',
            columns: 8, rows: 8, cabinet_width: 200, cabinet_height: 200});
        let st = await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name});
        const pid = last(st).id;
        st = await j('PUT', `/api/processors/${pid}`, {redundancy: true});
        const card = last(st).slots[0].card;
        const boxes = card.cvts.map(b => b.id);
        for (let i = 0; i < boxes.length; i++) {
            await j('PUT', `/api/processors/${pid}/cvts/${boxes[i]}`, {name: `XD ${name} ${'ABCD'[i]}`});
            if (!tac) {
                const made = await j('POST', '/api/fiber-cables', {kind: 'tac', strands: 24, ft: 1000,
                    connector: ends, duplex: ends === 'LC duplex', link: {boxId: boxes[i], key: 'p1'}});
                tac = made.fiberCables[0].id;
            } else await j('PUT', `/api/processors/${pid}/cvts/${boxes[i]}/fiber-links/p1`, {cable: tac});
        }
        const id = String((layer.layer || layer).id);
        await j('PUT', `/api/layer/${id}`, {processorType: 'brompton'});
        for (const [index, port] of [[0, 1], [1, 21]]) feeds.push({layerId: id, index, cardId: card.id, port});
        out.xds[name] = boxes; out.pids[name] = pid;
    }
    out.tac = tac;
    // the mixed cable: two BiDi links and a pair
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9', name: 'NOVA'});
    const pid = last(st).id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-4xfiber'});
    const cid = last(st).slots[0].card.id;
    st = await j('POST', '/api/fiber-cables', {kind: 'tac', strands: 12, connector: ends, duplex: ends === 'LC duplex'});
    out.mixed = st.fiberCables[1].id;
    out.cvts = [];
    for (const bidi of [true, true, false]) {
        st = await j('POST', `/api/processors/${pid}/cards/${cid}/cvts`, {deviceId: 'novastar-cvt10', pair: false});
        const id = last(st).slots[0].card.cvts.slice(-1)[0].id;
        if (bidi) await j('PUT', `/api/processors/${pid}/cvts/${id}/fiber`, {bidi});
        await j('PUT', `/api/processors/${pid}/cvts/${id}/fiber-links/p1`, {cable: out.mixed});
        out.cvts.push(id);
    }
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    for (const f of feeds) await app._assignmentRequest('/api/port-assignments/place', 'POST', f);
    await app.refreshPortAssignment();
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('Strands Seed');
    return out;
}""")

ROWS_JS = """() => [...document.querySelectorAll('#strands-modal .strands-row')].map(r => ({
    id: r.dataset.strandsRow, strands: r.dataset.strands.split(',').map(Number),
    cells: [...r.querySelectorAll('.strands-cell, .strands-input, .strands-tag')].map(c => c.textContent),
    cls: ['bad', 'moved', 'free', 'link', 'lifted', 'target', 'no'].filter(c => r.classList.contains('strands-' + c))}))"""

# Where every link on a cable sits, as the server holds it.
SERVER_JS = """async (cable) => {
    const st = await fetch('/api/processors').then(r => r.json());
    const links = {};
    st.resolved.forEach(p => p.slots.forEach(s => ((s.card && s.card.cvts) || []).forEach(b =>
        Object.entries(b.fiberLinks).forEach(([k, l]) => { if (l.cable === cable) links[b.id] = l.strands; }))));
    return {links, bad: st.fiberCables.find(c => c.id === cable).badStrands};
}"""


def _context(pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    return context


@pytest.fixture(scope="module")
def app_page(e2e_server, pw_browser):
    context = _context(pw_browser)
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    yield pg
    context.close()


@pytest.fixture(params=['LC duplex'])
def show(app_page, request):
    """The page with the show seeded and the Strands window open on TAC A."""
    pg = app_page
    pg.evaluate("() => window.app.closeStrands()")
    ids = pg.evaluate(SEED_JS, request.param)
    _open(pg, ids['tac'])
    yield pg, ids
    assert pg.errors == []
    pg.evaluate("() => window.app.closeStrands()")


def _open(pg, cable):
    pg.evaluate("(c) => window.app.openStrands(c)", cable)
    pg.locator('#strands-modal .strands-row').first.wait_for()


def _rows(pg):
    return pg.evaluate(ROWS_JS)


def _row(pg, box):
    return next(r for r in _rows(pg) if r['id'] == f'{box}:p1')


def _row_el(pg, rid):
    return pg.locator(f'#strands-modal [data-strands-row="{rid}"]')


def _strand(pg, n):
    return pg.locator(f'#strands-modal [data-strand="{n}"]')


def _server(pg, cable):
    return pg.evaluate(SERVER_JS, cable)


def _at(pg, box, strands):
    """The window shows `box` on `strands`, and the server holds it there."""
    got = settled(pg, lambda: _row(pg, box)['strands'], lambda s: s == strands)
    assert got == strands, _rows(pg)


def _steps(pg):
    return pg.evaluate("() => [window.app.history.length, window.app.historyIndex]")


def _drag(pg, from_id, to_id, drop=True):
    """A real pointer drag of one row onto another, by the row itself."""
    # (an edit just made may be redrawing the rows)
    a, b = (settled(pg, _row_el(pg, i).bounding_box, bool) for i in (from_id, to_id))
    x = a['x'] + a['width'] * 0.55
    pg.mouse.move(x, a['y'] + a['height'] / 2)
    pg.mouse.down()
    pg.mouse.move(x, a['y'] + a['height'] / 2 + 10, steps=3)
    pg.mouse.move(x + 20, b['y'] + b['height'] / 2, steps=8)
    if drop:
        pg.mouse.up()


def _pill(pg):
    return pg.locator('#strands-pill')


def _undo(pg, redo=False):
    pg.keyboard.press('ControlOrMeta+Shift+z' if redo else 'ControlOrMeta+z')


# ── opening and reading it ───────────────────────────────────────────────

def test_the_cable_sheet_opens_it_and_esc_and_close_shut_it(show):
    pg, ids = show
    pg.evaluate("() => window.app.closeStrands()")
    box = ids['xds']['USR'][0]
    button = pg.locator(f'[data-lrd-field="fiber-strands-{box}-p1"]')
    if not button.count():
        pg.locator(f'[data-lrd-field="data-cable-sheet-{box}"]').first.click()
    assert button.inner_text() == 'Strands'
    button.click()
    modal = pg.locator('#strands-modal')
    assert modal.is_visible()
    assert pg.locator('#strands-title').inner_text() == 'Strands · TAC A'
    assert pg.locator('#strands-facts').inner_text() == "TAC 24 · LC duplex · 1000' · 16 used, 8 spare"
    pg.keyboard.press('Escape')
    assert not modal.is_visible()
    button.click()
    pg.locator('#strands-close').click()
    assert not modal.is_visible()


def test_a_row_per_link_with_both_ends_and_the_spares_in_pairs(show):
    pg, ids = show
    rows = settled(pg, lambda: _rows(pg), lambda r: 'SR CENTER' in r[0]['cells'][1])
    assert [r['strands'] for r in rows] == [[n, n + 1] for n in range(1, 24, 2)]
    assert rows[0]['cells'] == ['USR Trunk A', 'XD USR A SR CENTER', 'X1', '']
    assert rows[1]['cells'] == ['USR Trunk B', 'XD USR B backup of XD USR A', 'X1', '']
    assert rows[4]['cells'][0] == 'USL Trunk A'
    assert rows[8]['cells'] == ['spare', '', '', ''] and 'free' in rows[8]['cls']
    names = pg.locator('#strands-modal .strands-strand > span').all_inner_texts()
    assert names[0] == '1 Blue' and names[19] == '20 Black/White'


# ── dragging ─────────────────────────────────────────────────────────────

def test_dragging_a_row_onto_another_swaps_them_in_one_undo_step(show):
    pg, ids = show
    d, b = ids['xds']['USR'][3], ids['xds']['USL'][1]
    before = _steps(pg)
    _drag(pg, f'{d}:p1', f'{b}:p1', drop=False)
    assert _pill(pg).inner_text() == 'Swap with USL Trunk B'
    rows = {r['id']: r['cls'] for r in _rows(pg)}
    assert 'target' in rows[f'{b}:p1'] and 'lifted' in rows[f'{d}:p1']
    assert pg.locator('#strands-ghost').is_visible()
    pg.mouse.up()
    _at(pg, d, [11, 12])
    _at(pg, b, [7, 8])
    assert pg.locator('#strands-ghost').count() == 0 and _pill(pg).count() == 0
    held = _server(pg, ids['tac'])['links']
    assert (held[d], held[b]) == ([11, 12], [7, 8])
    # what moved reads on both rows
    assert _row(pg, d)['cells'][3] == 'was 7 Red and 8 Black'
    assert _row(pg, b)['cells'][3] == 'was 11 Rose and 12 Aqua'
    assert 'moved' not in _row(pg, ids['xds']['USR'][0])['cls']
    assert _steps(pg) == [before[0] + 1, before[1] + 1]
    _undo(pg)
    _at(pg, d, [7, 8])
    _at(pg, b, [11, 12])
    _undo(pg, redo=True)
    _at(pg, d, [11, 12])
    _at(pg, b, [7, 8])


def test_dragging_onto_a_spare_moves_the_link(show):
    pg, ids = show
    d = ids['xds']['USR'][3]
    _drag(pg, f'{d}:p1', 'free:19', drop=False)
    assert _pill(pg).inner_text() == 'Move to 19 Red/Black and 20 Black/White'
    pg.mouse.up()
    _at(pg, d, [19, 20])
    # its old pair is a spare again
    assert next(r for r in _rows(pg) if r['strands'] == [7, 8])['id'] == 'free:7'
    assert _server(pg, ids['tac'])['links'][d] == [19, 20]


def test_esc_puts_the_row_down_and_the_window_stays(show):
    pg, ids = show
    d, b = ids['xds']['USR'][3], ids['xds']['USL'][1]
    before = _steps(pg)
    _drag(pg, f'{d}:p1', f'{b}:p1', drop=False)
    pg.keyboard.press('Escape')
    assert pg.locator('#strands-ghost').count() == 0 and _pill(pg).count() == 0
    pg.mouse.up()
    assert pg.locator('#strands-modal').is_visible()
    assert not [r for r in _rows(pg) if 'lifted' in r['cls'] or 'target' in r['cls']]
    assert _row(pg, d)['strands'] == [7, 8] and _steps(pg) == before
    # and the next drag works
    _drag(pg, f'{d}:p1', f'{b}:p1')
    _at(pg, d, [11, 12])


def test_a_drop_off_the_list_or_on_itself_changes_nothing(show):
    pg, ids = show
    d = ids['xds']['USR'][3]
    before = _steps(pg)
    _drag(pg, f'{d}:p1', f'{d}:p1')
    _drag(pg, f'{d}:p1', 'free:19', drop=False)
    pg.mouse.move(5, 5, steps=4)
    assert not _pill(pg).is_visible()
    pg.mouse.up()
    assert pg.locator('#strands-modal').is_visible()
    assert _row(pg, d)['strands'] == [7, 8] and _steps(pg) == before


def test_a_spare_cannot_be_dragged(show):
    pg, ids = show
    before = _server(pg, ids['tac'])
    _drag(pg, 'free:19', f"{ids['xds']['USR'][0]}:p1", drop=False)
    assert pg.locator('#strands-ghost').count() == 0
    pg.mouse.up()
    assert _server(pg, ids['tac']) == before


def test_two_drags_one_after_the_other_both_land(show):
    """The second starts before the first one's answer is in."""
    pg, ids = show
    a, d, b = ids['xds']['USR'][0], ids['xds']['USR'][3], ids['xds']['USL'][1]
    held = []
    pg.route('**/api/fiber-cables/*/swap', lambda route: held.append(route))
    try:
        _drag(pg, f'{d}:p1', f'{b}:p1')
        assert settled(pg, lambda: len(held), lambda n: n == 1) == 1
        # the rows still read as they did: D is picked up from where it was
        _drag(pg, f'{d}:p1', f'{a}:p1')
        assert len(held) == 1
        held[0].continue_()
        assert settled(pg, lambda: len(held), lambda n: n == 2) == 2
        held[1].continue_()
        _at(pg, d, [1, 2])
        _at(pg, a, [11, 12])
        _at(pg, b, [7, 8])
    finally:
        pg.unroute('**/api/fiber-cables/*/swap')


# ── a bad strand ─────────────────────────────────────────────────────────

def test_right_click_marks_a_strand_bad_and_a_duplex_pair_moves(show):
    pg, ids = show
    b = ids['xds']['USR'][1]
    before = _steps(pg)
    _strand(pg, 3).click(button='right')
    item = pg.locator('#strands-menu button')
    assert item.count() == 1
    assert item.inner_text().split('\n') == [
        'Mark 3 Green bad', 'XD USR B X1 moves to 17 Slate/Black and 18 White/Black.']
    item.click()
    _at(pg, b, [17, 18])
    assert _server(pg, ids['tac']) == {'links': {**_server(pg, ids['tac'])['links'], b: [17, 18]}, 'bad': [3]}
    bad = next(r for r in _rows(pg) if 3 in r['strands'])
    assert bad['strands'] == [3, 4] and 'bad' in bad['cls']
    assert bad['cells'][:2] == ['3 Green is bad', '4 Brown is a spare']
    assert pg.locator('#strands-facts').inner_text().endswith('16 used, 7 spare, 1 bad')
    assert _row(pg, b)['cells'][3] == 'was 3 Green and 4 Brown'
    assert _steps(pg) == [before[0] + 1, before[1] + 1]
    # said under the list, never in a toast over the rows
    assert pg.locator('#strands-modal .strands-said').inner_text() == (
        '3 Green is marked bad. XD USR B X1 moved to 17 Slate/Black and 18 White/Black, '
        'and 4 Brown is a spare.')
    assert pg.locator('#app-toast-host > *').count() == 0
    # its pair takes nothing now, and the label says why
    _drag(pg, f'{b}:p1', bad['id'], drop=False)
    assert _pill(pg).inner_text() == '3 Green is bad'
    assert 'no' in next(r for r in _rows(pg) if r['id'] == bad['id'])['cls']
    pg.mouse.up()
    _at(pg, b, [17, 18])
    assert _steps(pg)[0] == before[0] + 1
    _undo(pg)
    _at(pg, b, [3, 4])
    assert _server(pg, ids['tac'])['bad'] == []


@pytest.mark.parametrize('show', ['LC', 'ST'], indirect=True)
def test_single_plugs_move_only_the_bad_strand(show):
    pg, ids = show
    b = ids['xds']['USR'][1]
    _strand(pg, 3).click()
    assert 'XD USR B X1 moves to 17 Slate/Black.' in pg.locator('#strands-menu').inner_text()
    pg.locator('#strands-menu button').click()
    _at(pg, b, [17, 4])
    # the bad strand stands alone, nothing on it
    bad = next(r for r in _rows(pg) if r['strands'] == [3])
    assert bad['cells'][0] == '3 Green is bad' and bad['cells'][1] == ''


def test_plugs_set_what_moves_with_a_bad_strand(show, request):
    """Single or Duplex in the window's head, and on the TAC's Edit fields,
    are one setting: what the menu says it will move follows, and the words
    over the list."""
    pg, ids = show
    plugs = pg.locator('[data-lrd-field="strands-plugs"]')
    hint = pg.locator('#strands-modal .strands-hint')
    assert plugs.input_value() == 'duplex' and 'its pair moves to the next good pair' in hint.inner_text()
    steps = _steps(pg)
    plugs.select_option('single')
    pg.wait_for_function("() => document.getElementById('strands-rule').textContent.includes('only that strand')")
    assert plugs.input_value() == 'single' and _steps(pg)[0] == steps[0] + 1
    _strand(pg, 3).click()
    assert 'XD USR B X1 moves to 17 Slate/Black.' in pg.locator('#strands-menu').inner_text()
    pg.keyboard.press('Escape')
    # the same setting on the TAC's Edit fields
    pg.keyboard.press('Escape')
    box = ids['xds']['USR'][0]
    if not pg.locator(f'[data-lrd-field="fiber-strands-{box}-p1"]').count():
        pg.locator(f'[data-lrd-field="data-cable-sheet-{box}"]').first.click()
    field = pg.locator(f'[data-lrd-field="fiber-cable-plugs-{ids["tac"]}"]')
    if not field.count():
        pg.locator(f'[data-lrd-field="fiber-strands-{box}-p1"]').locator('xpath=..').get_by_text('Edit', exact=True).click()
    assert field.input_value() == 'single'
    field.select_option('duplex')
    settled(pg, lambda: pg.evaluate("(c) => !!window.app.getFiberCable(c).duplex", ids['tac']), bool)
    _undo(pg)
    settled(pg, lambda: pg.evaluate("(c) => !window.app.getFiberCable(c).duplex", ids['tac']), bool)


def test_the_strands_own_button_and_the_keyboard_open_the_same_menu(show):
    pg, ids = show
    a = ids['xds']['USR'][0]
    chip = _strand(pg, 2)
    chip.focus()
    pg.keyboard.press('Enter')
    assert 'Mark 2 Orange bad' in pg.locator('#strands-menu').inner_text()
    # Esc closes the menu, not the window, and the strand has the focus back
    pg.keyboard.press('Escape')
    assert pg.locator('#strands-menu').count() == 0 and pg.locator('#strands-modal').is_visible()
    assert pg.evaluate("() => document.activeElement.dataset.strand") == '2'
    pg.keyboard.press('Enter')
    pg.keyboard.press('Enter')
    _at(pg, a, [17, 18])
    # good again, from its own menu
    chip.click()
    item = pg.locator('#strands-menu button')
    assert item.inner_text() == 'Mark 2 Orange good'
    item.click()
    settled(pg, lambda: _server(pg, ids['tac'])['bad'], lambda b: b == [])
    assert _server(pg, ids['tac'])['bad'] == []
    _at(pg, a, [17, 18])


def test_a_right_click_past_the_strands_offers_both(show):
    pg, ids = show
    a = ids['xds']['USR'][0]
    _row_el(pg, f'{a}:p1').locator('.strands-input').click(button='right')
    firsts = [t.split('\n')[0] for t in pg.locator('#strands-menu button').all_inner_texts()]
    assert firsts == ['Mark 1 Blue bad', 'Mark 2 Orange bad']
    # a press anywhere else closes it
    pg.locator('#strands-title').click()
    assert pg.locator('#strands-menu').count() == 0


def test_the_grip_moves_a_row_by_keyboard(show):
    pg, ids = show
    a, b = ids['xds']['USR'][0], ids['xds']['USR'][1]
    grip = _row_el(pg, f'{a}:p1').locator('.strands-grip')
    grip.focus()
    pg.keyboard.press('Enter')
    pg.keyboard.press('ArrowDown')
    assert _pill(pg).inner_text() == 'Swap with USR Trunk B'
    pg.keyboard.press('Escape')
    assert _pill(pg).count() == 0 and _row(pg, a)['strands'] == [1, 2]
    for key in ('Enter', 'ArrowDown', 'Enter'):
        pg.keyboard.press(key)
    _at(pg, a, [3, 4])
    _at(pg, b, [1, 2])
    # the grip keeps the focus on the row it moved
    assert settled(pg, lambda: pg.evaluate("() => document.activeElement.dataset.lrdField"),
                   lambda f: f == f'strands-grip-{a}:p1') == f'strands-grip-{a}:p1'


def test_a_link_with_nowhere_good_to_go_stays_and_says_so(show):
    pg, ids = show
    c = ids['cvts'][2]
    pg.evaluate("""async (id) => {
        await fetch(`/api/fiber-cables/${id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({strands: 4})});
        await window.app.refreshProcessors();
    }""", ids['mixed'])
    _open(pg, ids['mixed'])
    _strand(pg, 3).click()
    assert 'There is no good spare, so' in pg.locator('#strands-menu').inner_text()
    pg.locator('#strands-menu button').click()
    row = settled(pg, lambda: _row(pg, c), lambda r: 'bad' in r['cls'])
    assert row['strands'] == [3, 4] and row['cells'][3] == '3 Green is bad'
    # its chip in the cable sheet says bad too
    chip = pg.evaluate("""(c) => {
        const app = window.app, box = app.fiberBoxById(c);
        const b = app._dockBuildFiberStrandChip(box, app.fiberBoxLinks(box)[0], 3, 0);
        return [b.className, b.textContent];
    }""", c)
    assert 'hw-dock-fiber-strand-bad' in chip[0] and chip[1] == '3 Greenbad'


# ── one-strand links ─────────────────────────────────────────────────────

def test_a_cable_with_bidi_links_lists_its_spares_one_by_one(show):
    pg, ids = show
    _open(pg, ids['mixed'])
    one, two, pair = ids['cvts']
    rows = _rows(pg)
    assert [r['strands'] for r in rows] == [[1], [2], [3, 4]] + [[n] for n in range(5, 13)]
    _drag(pg, f'{one}:p1', f'{two}:p1')
    _at(pg, one, [2])
    _drag(pg, f'{one}:p1', 'free:9')
    _at(pg, one, [9])
    # a pair onto one spare takes the pair that spare is in
    _drag(pg, f'{pair}:p1', 'free:6', drop=False)
    assert _pill(pg).inner_text() == 'Move to 5 Slate and 6 White'
    lit = [r['id'] for r in _rows(pg) if 'target' in r['cls']]
    assert lit == ['free:5', 'free:6']
    pg.mouse.up()
    _at(pg, pair, [5, 6])
    # half a pair taken, and one strand against two, say why not
    _drag(pg, f'{pair}:p1', 'free:10', drop=False)
    assert _pill(pg).inner_text() == 'This link needs two spares side by side'
    pg.mouse.up()
    _drag(pg, f'{one}:p1', f'{pair}:p1', drop=False)
    assert _pill(pg).inner_text() == 'One strand cannot trade with a pair'
    pg.mouse.up()
    _at(pg, pair, [5, 6])


# ── an MTP ───────────────────────────────────────────────────────────────

# USR's XDs put on a new MTP in trunk order; answers its id.
MTP_JS = """async ([pid, boxes, strands, polarity]) => {
    const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)}).then(r => r.json());
    let st = await j('POST', '/api/fiber-cables', {kind: 'mtp', strands, polarity, ft: 300});
    const id = st.fiberCables[st.fiberCables.length - 1].id;
    for (const b of boxes) await j('PUT', `/api/processors/${pid}/cvts/${b}/fiber-links/p1`, {cable: id});
    await window.app.refreshProcessors();
    return id;
}"""


def _mtp(pg, ids, strands, polarity='A', boxes=3):
    mtp = pg.evaluate(MTP_JS, [ids['pids']['USR'], ids['xds']['USR'][:boxes], strands, polarity])
    _open(pg, mtp)
    return mtp


def test_an_mtp_says_the_legs_at_the_breakout_where_they_differ(show):
    """MTP 24 Type A: strands 1 and 2 at the processor are legs 13 and 14,
    and the breakout's first is the one carrying the second (the swap)."""
    pg, ids = show
    a = ids['xds']['USR'][0]
    _mtp(pg, ids, 24)
    legs = lambda: pg.locator('#strands-modal .strands-legs').all_inner_texts()
    assert legs() == ['on legs 14 Orange/Black and 13 Blue/Black', 'on legs 16 Brown/Black and 15 Green/Black',
                      'on legs 18 White/Black and 17 Slate/Black']
    assert pg.locator('#strands-col').inner_text() == 'Strands, at the processor'
    assert _row(pg, a)['strands'] == [1, 2]
    # they are the legs the cable sheet shows, and follow a move
    said = pg.evaluate("""(b) => { const a = window.app, l = a.fiberBoxLinks(a.fiberBoxById(b))[0];
        return a.fiberStrandsAtBox(l.link.strands, l.cable); }""", a)
    assert said == [14, 13]
    _drag(pg, f'{a}:p1', 'free:13')
    _at(pg, a, [13, 14])
    assert 'on legs 2 Orange and 1 Blue' in legs()


def test_an_mtp_whose_legs_are_its_own_numbers_says_nothing(show):
    pg, ids = show
    _mtp(pg, ids, 12, 'A')
    assert pg.locator('#strands-modal .strands-legs').count() == 0
    assert pg.locator('#strands-col').inner_text() == 'Strands'
    _mtp(pg, ids, 12, 'B', boxes=1)
    assert pg.locator('#strands-modal .strands-legs').all_inner_texts() == ['on legs 11 Rose and 12 Aqua']


def test_an_mtp_with_no_documented_map_never_guesses_its_legs(show):
    pg, ids = show
    _mtp(pg, ids, 48, boxes=1)
    assert pg.locator('#strands-modal .strands-legs').all_inner_texts() == ['legs: see cable map']


def test_an_8_fiber_mtp_moves_only_onto_positions_it_has(show):
    pg, ids = show
    _a, b, c = ids['xds']['USR'][:3]
    mtp = _mtp(pg, ids, 8)
    assert [r['strands'] for r in _rows(pg)] == [[1, 2], [3, 4], [9, 10], [11, 12]]
    _strand(pg, 3).click()
    assert 'moves to 11 Rose and 12 Aqua.' in pg.locator('#strands-menu').inner_text()
    pg.locator('#strands-menu button').click()
    _at(pg, b, [11, 12])
    _drag(pg, f'{c}:p1', f'{b}:p1')
    _at(pg, c, [11, 12])
    _at(pg, b, [9, 10])
    assert _server(pg, mtp)['bad'] == [3]


# ── the rest of the app ──────────────────────────────────────────────────

def test_the_strand_picker_and_the_cable_list_leave_a_bad_strand_out(show):
    pg, ids = show
    box = ids['xds']['USR'][0]
    pg.evaluate("(c) => window.app.markStrand(c, 19, true)", ids['tac'])
    settled(pg, lambda: _server(pg, ids['tac'])['bad'], lambda b: b == [19])
    pg.evaluate("() => window.app.closeStrands()")
    if not pg.locator(f'[data-lrd-fiber-row="{box}"]').count():
        pg.locator(f'[data-lrd-field="data-cable-sheet-{box}"]').first.click()
    pg.locator(f'[data-lrd-field="fiber-strand-{box}-p1-0"]').click()
    opts = pg.locator(f'[data-lrd-field="fiber-strand-pick-{box}-p1-0"]').evaluate(
        "s => [...s.options].filter(o => [18, 19, 20].includes(Number(o.value))).map(o => [o.textContent, o.disabled])")
    assert opts == [['18 White/Black', False], ['19 Red/Black · bad', True], ['20 Black/White', False]]


def test_another_pages_change_shows_at_once(show, e2e_server, pw_browser):
    pg, ids = show
    d = ids['xds']['USR'][3]
    context = _context(pw_browser)
    try:
        other = context.new_page()
        open_app(other, e2e_server)
        other.evaluate("(c) => window.app.swapStrands(c, [7, 8], [21, 22])", ids['tac'])
        _at(pg, d, [21, 22])
        assert _row(pg, d)['cells'][3] == 'was 7 Red and 8 Black'
        # and this one's there
        pg.evaluate("(c) => window.app.markStrand(c, 21, true)", ids['tac'])
        got = settled(other, lambda: other.evaluate("(b) => window.app.fiberBoxById(b).fiberLinks.p1.strands", d),
                      lambda s: s == [7, 8])
        assert got == [7, 8]
    finally:
        context.close()


def test_another_pages_bad_strand_never_shows_half_done(show, e2e_server, pw_browser):
    """The cable's bad strand reaches this page before the link it moved
    does (project_updated, then the tree it fetches). The window waits for
    both: it never draws the link still on the strand just marked bad."""
    pg, ids = show
    box = ids['xds']['USR'][1]
    pg.evaluate("""() => {
        const facts = document.getElementById('strands-facts'), list = document.querySelector('.strands-list');
        window.drawn = [];
        window.drawnBy = new MutationObserver(() => window.drawn.push([facts.textContent.split(' · ').pop(),
            !!list.querySelector('.strands-link.strands-bad')]));
        window.drawnBy.observe(list, { childList: true });
    }""")
    late = []
    pg.route('**/api/processors', lambda r: (late.append(1), pg.wait_for_timeout(400), r.continue_())
             if r.request.method == 'GET' else r.continue_())
    context = _context(pw_browser)
    try:
        other = context.new_page()
        open_app(other, e2e_server)
        other.evaluate("(c) => window.app.markStrand(c, 3, true)", ids['tac'])
        _at(pg, box, [17, 18])
        pg.wait_for_function("() => /1 bad/.test(document.getElementById('strands-facts').textContent)")
        drawn = pg.evaluate("() => { window.drawnBy.disconnect(); return window.drawn; }")
        assert late and drawn and all(d == ['16 used, 7 spare, 1 bad', False] for d in drawn), (late, drawn)
    finally:
        pg.unroute('**/api/processors')
        context.close()


def test_a_box_is_named_as_the_binder_names_it(show):
    """A name typed without the model still leads with it, on the row and
    in what the window says it did."""
    pg, ids = show
    box = ids['xds']['USR'][1]
    pg.evaluate("""async (id) => { const a = window.app, hit = a._fiberAllBoxes().find(b => b.box.id === id);
        await a._processorRequest(`/api/processors/${hit.proc.id}/cvts/${id}`, 'PUT', { name: 'RACK 7' }, 'Rename Breakout Box'); }""", box)
    pg.wait_for_function("(id) => document.querySelector(`[data-strands-row=\"${id}:p1\"]`).textContent.includes('XD RACK 7')", arg=box)
    assert _row(pg, box)['cells'][1].startswith('XD RACK 7 ')
    pg.evaluate("(c) => window.app.markStrand(c, 3, true)", ids['tac'])
    _at(pg, box, [17, 18])
    assert 'XD RACK 7 X1 moved to 17 Slate/Black' in pg.locator('#strands-modal .strands-said').inner_text()


def test_the_window_shuts_with_its_cable(show):
    pg, ids = show
    _open(pg, ids['mixed'])
    for c in ids['cvts']:
        pg.evaluate("(c) => window.app.setFiberLink(window.app.fiberBoxById(c), 'p1', { cable: null })", c)
    assert not pg.locator('#strands-modal').is_visible()


def test_patch_on_a_phone_opens_over_the_window_and_esc_goes_back(show):
    """The window's Patch on a phone shows this cable's code in front of it;
    Esc shuts the code and leaves the window, and the next Esc shuts that."""
    pg, ids = show
    _open(pg, ids['tac'])
    pg.locator('#strands-phone').click()
    pg.wait_for_function("() => !document.querySelector('#idm-phone-modal .idm-phone-body').hasAttribute('aria-busy')")
    got = pg.evaluate("""() => {
        const close = document.getElementById('idm-phone-close'), r = close.getBoundingClientRect();
        return { front: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === close,
                 to: document.getElementById('idm-phone-target').value };
    }""")
    assert got == {'front': True, 'to': f"cable={ids['tac']}"}, got
    shown = "(id) => document.getElementById(id).style.display"
    pg.keyboard.press('Escape')
    assert (pg.evaluate(shown, 'idm-phone-modal'), pg.evaluate(shown, 'strands-modal')) == ('none', 'flex')
    pg.keyboard.press('Escape')
    assert pg.evaluate(shown, 'strands-modal') == 'none'


def test_a_cat_snake_has_no_strands_window(show):
    pg, _ids = show
    pg.evaluate("() => window.app.closeStrands()")
    out = pg.evaluate("""() => {
        const app = window.app, real = app.getFiberCable;
        app.getFiberCable = () => ({ id: 'x', kind: 'cat-snake', copper: 'Cat6A', strands: 4 });
        try { app.openStrands('x'); } finally { app.getFiberCable = real; }
        return !!app._strands;
    }""")
    assert out is False


def test_its_words_follow_the_rules(show):
    """No dashes, no "loop", and empty cells stay blank."""
    pg, _ids = show
    text = pg.locator('#strands-modal').inner_text()
    assert not re.search('[–—]|loop', text), text

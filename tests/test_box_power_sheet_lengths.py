"""A breakout box's cable length typed in the Power tray's cable sheets, and
printed on its power map tag (owner, 2026-12-15: "we need XD box extension
lengths added to power area"; app-dock-cable-sheets.js, app-box-power.js,
canvas-power.js).

  * A multi's cable sheet and the distro's cable list have a row per powered
    box: one on a circuit of its own with the circuit's number, the boxes
    chained after it under it in order, and a box at a screen circuit's start
    or at the end of one of its runs right under that circuit's row.
  * The length and the cable are the record the box's own gear edits
    (setBoxPowerCable): one undo step, refused on a locked screen, read in
    the show's unit; Tab walks the length column through the box rows.
  * The sheet's total, the pull sheet, the tray's chip and the binder take
    the length, a chained box's own link included.
  * Show Cable Tags puts each box's length after its name on the map. Off,
    the tags read as they did.
"""

import pytest

from conftest import open_app
from test_box_power import SEED_JS, SETUP_JS
from test_box_power_runs import QUIET, SHOW_JS, col
from test_box_power_tags import EXPORT_JS, arrangement, check, lay, wall


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _open(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1800, 'height': 1000})
    context.add_init_script(QUIET)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(300)
    return context, pg, errors


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg, errors = _open(e2e_server, pw_browser)
    yield pg, errors
    context.close()


# WALL: six columns of four, its first three one circuit on a 3fer, the rest
# a circuit each (numbered 4, 5 and 6, their columns'): the four on output 1,
# a Socapex, its circuits 5 and 6 free.
# Outputs 5 and 6 are single TRUE1 outputs. Eight XDs: XD P1 A to XD P2 D.
WALL = {'name': 'WALL', 'cols': 6, 'rows': 4, 'x': 800, 'y': 800, 'number': 1,
        'paths': [col(c, 4) for c in range(6)], 'merge': [[1, 2, 3]]}

# Power boxes: [[at, n boxes], ...], `at` a distro spot, or { kind, circuit,
# panel: [row, col] } on WALL; then open output 1's sheet, or the distro's
# list where `sheet` is 'list'.
POWER_ROWS_JS = """([ids, list, sheet]) => {
    const app = window.app, l = app.project.layers[0];
    let k = 0;
    for (const [at, n] of list) {
        const mine = ids.slice(k, k + n); k += n;
        const spot = at.kind === 'distro' ? { distroId: 'd1', ...at } : { kind: at.kind, layerId: l.id, circuit: at.circuit,
            ...(at.panel ? { panel: app.getScopedPanelKey(l.id,
                l.panels.find(p => p.row === at.panel[0] && p.col === at.panel[1])) } : {}) };
        if (!app.setBoxPower(mine[0], spot)) throw new Error('not powered: ' + JSON.stringify(at));
        mine.slice(1).forEach((b, i) => { if (!app.chainBoxPower(mine[i], b)) throw new Error('no chain'); });
    }
    app._setDistroListOpen('d1', sheet === 'list');
    app._setCableSheetOpen('d1', 1, sheet !== 'list');
    app.renderHardwareDock();
}"""

# Every row of the open sheet (or of the list's section `sec`) as its cells
# read, a field or a pick in brackets.
TABLE_JS = """(sec) => {
    const root = sec ? document.querySelector(`[data-lrd-distro-list-sec="${sec}"]`)
        : document.querySelector('#hardware-dock .hw-dock-multi .hw-dock-cablesheet');
    if (!root) return null;
    const table = [...root.querySelectorAll('table')].pop();
    return [...table.querySelectorAll('tr')].map(r => [...r.children].map(c => {
        const i = c.querySelector('input, select');
        return i ? `[${i.value}]` : c.textContent; }));
}"""


def start(pg, spots, sheet='sheet'):
    ids = pg.evaluate(SHOW_JS, {'screens': [dict(WALL)], 'processors': 2})
    pg.wait_for_timeout(100)
    pg.evaluate(POWER_ROWS_JS, [ids, spots, sheet])
    pg.wait_for_timeout(60)
    return ids


def ft(pg, box, ns=''):
    return pg.locator(f'[data-lrd-field="{ns}box-power-ft-{box}"]')


def retype(pg, field, text, key='Enter'):
    field.click()
    pg.keyboard.press('Control+a')
    if text:
        pg.keyboard.type(text)
    else:
        pg.keyboard.press('Delete')
    pg.keyboard.press(key)
    pg.wait_for_timeout(80)


def stored(pg, box):
    return pg.evaluate("(id) => (window.app.project.boxPower[id] || {}).ft ?? null", box)


def steps(pg):
    return pg.evaluate("() => window.app.historyIndex")


TAIL5 = {'kind': 'distro', 'number': 1, 'tail': 5}


def test_a_lone_box_on_a_circuit_of_its_own(page):
    """Circuit 5 powers one box: its row has the number, the box, a length
    and TRUE1. Blank, the box plugs straight into its circuit and the total
    lists no cable (owner, 2026-12-15). Typed and Entered it is stored as one
    undo step, and the chip, the total and the box's gear read it; the
    gear's edit shows in the sheet."""
    pg, errors = page
    ids = start(pg, [[TAIL5, 1]])
    rows = pg.evaluate(TABLE_JS, None)
    assert rows[0] == ['no.', 'circuit', 'screen', 'cable', 'connector']
    assert rows[5] == ['5', 'XD P1 A', 'breakout box', '[]', 'TRUE1'], rows
    assert rows[6][:2] == ['6', 'free'], rows
    assert rows[7][1] == 'no cables', rows
    assert 'Blank = plugs straight in, no cable.' in ft(pg, ids[0]).get_attribute('title')
    at = steps(pg)
    retype(pg, ft(pg, ids[0]), '25')
    assert stored(pg, ids[0]) == 25 and steps(pg) == at + 1
    rows = pg.evaluate(TABLE_JS, None)
    assert rows[5][3] == '[25]' and rows[7][1] == "1 × 25' TRUE1", rows
    out = pg.evaluate("""(id) => { const app = window.app;
        app._setCableSheetOpen('d1', 1, false); app.renderHardwareDock();
        const chip = document.querySelector(`#hardware-dock .lrd-tile[data-lrd-box-power="${id}"] .hw-dock-chip-cable`);
        const gear = app.boxPowerGearBlock(app.boxPowerOf(id).box).querySelector('.hw-box-power-ft');
        app._setCableSheetOpen('d1', 1, true); app.renderHardwareDock();
        return { chip: chip && chip.textContent, value: gear.value, title: gear.title }; }""", ids[0])
    assert out['chip'] == "25' TRUE1" and out['value'] == '25', out
    assert ft(pg, ids[0]).get_attribute('title') == out['title']
    pg.evaluate("""(id) => { const g = window.app.boxPowerGearBlock(window.app.boxPowerOf(id).box).querySelector('.hw-box-power-ft');
        g.value = '40'; g.dispatchEvent(new Event('change')); }""", ids[0])
    assert ft(pg, ids[0]).input_value() == '40'
    for want in (25, None):
        pg.evaluate("() => window.app.undo()")
        pg.wait_for_timeout(200)
        assert stored(pg, ids[0]) == want and ft(pg, ids[0]).input_value() == ('' if want is None else str(want))
    assert not errors


def test_a_chain_lists_every_link_and_tab_walks_it(page):
    """Four boxes on circuit 5: a row each, in the chain's order, each the
    next link. Tab walks from the screen's circuits down through them and
    Shift+Tab back, storing on the way; each link is a cable of its own in
    the total, on the pull sheet and on the binder's distro sheet."""
    pg, errors = page
    ids = start(pg, [[TAIL5, 4]])
    assert pg.evaluate(TABLE_JS, None)[5:9] == [
        ['5', 'XD P1 A', 'breakout box', '[]', 'TRUE1'],
        ['', 'XD P1 B', 'daisy chain from XD P1 A', '[]', 'TRUE1'],
        ['', 'XD P1 C', 'daisy chain from XD P1 B', '[]', 'TRUE1'],
        ['', 'XD P1 D', 'daisy chain from XD P1 C', '[]', 'TRUE1']]
    on = "() => document.activeElement.dataset.lrdField || null"
    lid = pg.evaluate("() => window.app.project.layers[0].id")
    pg.locator(f'[data-lrd-field="power-cable-ft-{lid}-6"]').click()
    for want, text in [(f'power-cable-ft-{lid}-6', '25'), (f'box-power-ft-{ids[0]}', '25'),
                       (f'box-power-ft-{ids[1]}', '6'), (f'box-power-ft-{ids[2]}', '10')]:
        assert pg.evaluate(on) == want
        pg.keyboard.type(text)
        pg.keyboard.press('Tab')
        pg.wait_for_timeout(80)
    assert pg.evaluate(on) == f'box-power-ft-{ids[3]}'
    pg.keyboard.type('6')
    for i in (2, 1, 0):
        pg.keyboard.press('Shift+Tab')
        pg.wait_for_timeout(80)
        assert pg.evaluate(on) == f'box-power-ft-{ids[i]}'
    assert [stored(pg, b) for b in ids[:4]] == [25, 6, 10, 6]
    # the first merged with the circuit's own 25' TRUE1
    assert pg.evaluate(TABLE_JS, None)[-1][1] == "2 × 25' TRUE1 · 2 × 6' TRUE1 · 1 × 10' TRUE1"
    # (the boxes' processors feed no screen here, so they are put on paper)
    pull = pg.evaluate("""() => { const app = window.app, off = app._pullProcOffPaper, hid = app._pullHiddenOnlyBox;
        app._pullProcOffPaper = () => false; app._pullHiddenOnlyBox = () => false;
        try { return app.pullBoxPowerRows().map(r => [r.type, r.length, r.notes]); }
        finally { app._pullProcOffPaper = off; app._pullHiddenOnlyBox = hid; } }""")
    assert pull == [['TRUE1 Power Jump', "25'", 'breakout box power'], ['TRUE1 Power Jump', "6'", 'daisy chain'],
                    ['TRUE1 Power Jump', "10'", 'daisy chain'], ['TRUE1 Power Jump', "6'", 'daisy chain']], pull
    cells = pg.evaluate("""() => { const app = window.app, real = app._bDistroBlocks; let seen = null;
        app._bDistroBlocks = function (b, d, l, boxes) { seen = boxes.map(x => x.cells); return real.apply(this, arguments); };
        try { const o = { ...app.readBinderOptions(), mode: 'full', sides: { power: true, data: false } };
              app.planBinder(o).forEach((p, i) => { if (p.kind === 'distro') app.renderBinderPage(o, i); }); }
        finally { app._bDistroBlocks = real; }
        return seen; }""")
    assert cells[1][1:3] == ['TRUE1', "25'"], cells
    assert cells[2:] == [['XD P1 B', 'TRUE1', "6'", 'daisy chain from XD P1 A', '', ''],
                         ['XD P1 C', 'TRUE1', "10'", 'daisy chain from XD P1 B', '', ''],
                         ['XD P1 D', 'TRUE1', "6'", 'daisy chain from XD P1 C', '', '']], cells
    assert not errors


def test_boxes_on_a_3fer_circuit_stand_under_its_row(page):
    """One box at the start of the 3fer circuit and one at the end of each of
    its runs, powered out of order, the last run's with one chained after
    it: rows under circuit 1's own, the start first, each run told apart.
    Quick fill leaves them alone, and says so."""
    pg, errors = page
    ids = start(pg, [[{'kind': 'end', 'circuit': 1, 'panel': [3, 2]}, 2], [{'kind': 'end', 'circuit': 1, 'panel': [3, 0]}, 1],
                     [{'kind': 'start', 'circuit': 1}, 1], [{'kind': 'end', 'circuit': 1, 'panel': [3, 1]}, 1],
                     [{'kind': 'end', 'circuit': 5}, 1]])
    rows = pg.evaluate(TABLE_JS, None)
    assert rows[1][0] == '1' and rows[1][2] == 'WALL', rows
    assert rows[2:7] == [['', 'XD P1 D', 'at the start', '[]', 'TRUE1'],
                         ['', 'XD P1 C', 'at the end of run 1', '[]', 'TRUE1'],
                         ['', 'XD P2 A', 'at the end of run 2', '[]', 'TRUE1'],
                         ['', 'XD P1 A', 'at the end of run 3', '[]', 'TRUE1'],
                         ['', 'XD P1 B', 'daisy chain from XD P1 A', '[]', 'TRUE1']], rows
    assert rows[7][0] == '2' and rows[8][0] == '3' and rows[9] == ['', 'XD P2 B', 'at the end', '[]', 'TRUE1'], rows
    for i, b in enumerate([ids[3], ids[2], ids[4], ids[0], ids[1]]):
        retype(pg, ft(pg, b), str(10 * (i + 1)))
    typed = [40, 50, 20, 10, 30, None]
    assert [stored(pg, b) for b in ids[:6]] == typed
    where = pg.locator('#hardware-dock tr.hw-dock-cable-box').first.locator('td').nth(2).get_attribute('title')
    assert 'XD P1 D: powered from the start of' in where and 'on a TRUE1 2fer, other leg to the 3fer' in where, where
    quick = pg.locator('#hardware-dock .hw-dock-cable-quick button')
    tips = quick.evaluate_all('b => b.map(x => x.title)')
    assert len(tips) == 4 and all('Breakout box cables are left alone. One undo step.' in t for t in tips), tips
    for i in (0, 2):
        quick.nth(i).click()
        pg.wait_for_timeout(80)
        assert [stored(pg, b) for b in ids[:6]] == typed
    assert not errors


def test_the_distros_list_and_its_direct_outputs(page):
    """The distro's list: the multi's sheet with its box rows, and the TRUE1
    outputs with a chain on one and a screen's circuit, a box at its end, on
    the other. A length typed in either place is the one record."""
    pg, errors = page
    ids = start(pg, [[TAIL5, 1], [{'kind': 'distro', 'number': 5, 'tail': 1}, 3]], sheet='list')
    assert pg.evaluate(TABLE_JS, 'multi:1')[5] == ['5', 'XD P1 A', 'breakout box', '[]', 'TRUE1']
    assert pg.evaluate(TABLE_JS, 'direct:r2') == [
        ['no.', 'circuit', 'screen', 'cable', 'connector'],
        ['5', 'XD P1 B', 'breakout box', '[]', 'TRUE1'],
        ['', 'XD P1 C', 'daisy chain from XD P1 B', '[]', 'TRUE1'],
        ['', 'XD P1 D', 'daisy chain from XD P1 C', '[]', 'TRUE1']]
    ns = 'distrolist-d1-'
    ft(pg, ids[1], ns).click()
    for text in ('50', '6', '10'):
        pg.keyboard.type(text)
        pg.keyboard.press('Tab')
        pg.wait_for_timeout(80)
    assert [stored(pg, b) for b in ids[1:4]] == [50, 6, 10]
    # the multi's own sheet, opened beside the list, has the same record
    retype(pg, ft(pg, ids[0], ns), '15')
    pg.evaluate("() => { window.app._setCableSheetOpen('d1', 1, true); window.app.renderHardwareDock(); }")
    assert ft(pg, ids[0]).input_value() == '15'
    # the wall's last circuit moved to output 6, a box at its end
    pg.evaluate("""(b) => { const app = window.app, l = app.project.layers[0];
        app.removeBoxPower(b);
        l.powerSocaSplits = [3]; app._circuitTailCache = null;
        app.setSocaDistro(l, 2, 'd1', false); app.setSocaNumber(l, 2, 6, false);
        app.updateLayers([l]);
        app.setBoxPower(b, { kind: 'end', layerId: l.id, circuit: 6 });
        app.setBoxPowerCable(b, { ft: 20 });
        app.renderHardwareDock(); }""", ids[0])
    rows = pg.evaluate(TABLE_JS, 'direct:r2')
    at = next(i for i, r in enumerate(rows) if r[0] == '6')
    assert rows[at][2:] == ['WALL', '[]', 'TRUE1'], rows
    assert rows[at + 1] == ['', 'XD P1 A', 'at the end', '[20]', 'TRUE1'], rows
    assert not errors


def test_a_multi_whose_screens_are_gone_still_lists_its_box(page):
    """The screen comes off the multi and the box stays on its circuit: the
    distro's list keeps a section for it, so its length can be typed."""
    pg, errors = page
    ids = start(pg, [[TAIL5, 1]], sheet='list')
    pg.evaluate("""() => { const app = window.app, l = app.project.layers[0];
        l.powerSocaDistro = {}; l.powerSocaNumber = {}; app._circuitTailCache = null;
        app.updateLayers([l]); app.renderHardwareDock(); }""")
    rows = pg.evaluate(TABLE_JS, 'multi:1')
    assert rows and rows[5][:3] == ['5', 'XD P1 A', 'breakout box'], rows
    retype(pg, ft(pg, ids[0], 'distrolist-d1-'), '12')
    assert stored(pg, ids[0]) == 12
    assert not errors


def test_refusals_and_units(page):
    """Text that is no length, a locked screen and the length already there
    write nothing and the field goes back; "3m" in a feet show is 9.8 ft (3 /
    0.3048), and 3 in a meters show is 3 m; a stored length that is none
    shows as it is, said as the gear says it."""
    pg, errors = page
    ids = start(pg, [[{'kind': 'start', 'circuit': 4}, 2], [TAIL5, 1]])
    box, link, own = ids[:3]
    retype(pg, ft(pg, box), '10')
    at = steps(pg)
    for text in ('abc', '10', '10ft'):
        retype(pg, ft(pg, box), text)
        assert ft(pg, box).input_value() == '10' and stored(pg, box) == 10 and steps(pg) == at, text
    pg.evaluate("() => { window.app.project.layers[0].locked = true; }")
    for b, was in ((box, '10'), (link, '')):
        retype(pg, ft(pg, b), '50')
        assert ft(pg, b).input_value() == was and steps(pg) == at
    assert 'WALL is locked' in pg.locator('#app-toast-host').inner_text()
    # a box on a circuit of its own is no change to the screen
    retype(pg, ft(pg, own), '30')
    assert stored(pg, own) == 30
    pg.evaluate("() => { window.app.project.layers[0].locked = false; }")
    retype(pg, ft(pg, link), '3m')
    assert stored(pg, link) == 9.8 and ft(pg, link).input_value() == '9.8'
    retype(pg, ft(pg, link), '')
    assert stored(pg, link) is None
    pg.evaluate("""(id) => { const app = window.app; app.project.boxPower[id].ft = 'abc';
        app._boxPowerMemo = null; app._boxPowerStandMemo = null; app.renderHardwareDock(); }""", link)
    assert ft(pg, link).input_value() == 'abc'
    assert ft(pg, link).get_attribute('title').startswith('"abc" is not a length: type the cable\'s length again.')
    assert '1 × TRUE1, length unreadable' in pg.evaluate(TABLE_JS, None)[-1][1]
    pg.evaluate("() => window.app.setCableUnit('m', false)")
    pg.wait_for_timeout(100)
    try:
        retype(pg, ft(pg, link), '3')
        assert stored(pg, link) == 3 and '1 × 3 m TRUE1' in pg.evaluate(TABLE_JS, None)[-1][1]
        assert ft(pg, link).locator('xpath=..').text_content() == ' m'
    finally:
        pg.evaluate("() => window.app.setCableUnit('ft', false)")
    assert not errors


def test_the_lengths_save_and_reopen(page):
    """The saved file opened again has every length in its row."""
    pg, errors = page
    ids = start(pg, [[TAIL5, 2], [{'kind': 'end', 'circuit': 1, 'panel': [3, 1]}, 1]])
    for b, n in zip(ids, ('25', '6', '50')):
        retype(pg, ft(pg, b), n)
    text = pg.evaluate("() => window.app.serializeProjectForFile(window.app.project)")
    start(pg, [[TAIL5, 1]])
    pg.evaluate("(t) => window.app._openProjectText(t, { source: 'file' })", text)
    pg.wait_for_function("(id) => ((window.app.project.boxPower || {})[id] || {}).ft === 50", arg=ids[2])
    pg.evaluate("() => { window.app._setCableSheetOpen('d1', 1, true); window.app.renderHardwareDock(); }")
    ft(pg, ids[2]).wait_for()
    assert [ft(pg, b).input_value() for b in ids[:3]] == ['25', '6', '50']
    assert not errors


def test_the_rows_fit_a_narrow_tray(page):
    """Long box names, a chain and a total of many cables never scroll the
    sheet sideways, in the tray along the bottom and docked on the right."""
    pg, errors = page
    ids = start(pg, [[TAIL5, 4], [{'kind': 'end', 'circuit': 1, 'panel': [3, 1]}, 2]])
    pg.evaluate("""(ids) => { const app = window.app, real = app.boxPowerTitle;
        app.boxPowerTitle = function (b) { return 'XD Upstage Right Outboard ' + real.call(this, b).slice(-1); };
        ids.slice(0, 6).forEach((b, i) => app.setBoxPowerCable(b, { ft: 10 + i })); }""", ids)
    try:
        for side in ('bottom', 'right'):
            if side == 'right':
                pg.evaluate("() => window.LRD_LAYOUT.move('hardware', 'right', 0)")
                pg.wait_for_timeout(300)
            pg.evaluate("() => window.app.renderHardwareDock()")
            wide, scrolls = pg.evaluate("""() => {
                const s = document.querySelector('#hardware-dock .hw-dock-multi .hw-dock-cablesheet');
                return [s.clientWidth, s.scrollWidth]; }""")
            assert scrolls <= wide + 1, (side, wide, scrolls)
    finally:
        pg.evaluate("() => window.LRD_LAYOUT.reset()")
    assert not errors


def test_an_xd_s_picks_its_cable_in_the_row(e2e_server, pw_browser, page):
    """An XD-S takes a TRUE1 or an Edison cable to its IEC inlet: its row has
    a pick, one undo step, and the total follows."""
    context, pg, errors = _open(e2e_server, pw_browser)
    try:
        pg.evaluate(SEED_JS)
        pg.evaluate(SETUP_JS, {})
        pg.wait_for_timeout(150)
        box = pg.evaluate("""() => { const app = window.app;
            const b = app.boxPowerBoxes().find(x => x.box.deviceId === 'brompton-xd-s').box.id;
            app.setBoxPower(b, { kind: 'distro', distroId: 'd1', number: 1, tail: 4 });
            app._setCableSheetOpen('d1', 1, true); app.renderHardwareDock(); return b; }""")
        sel = pg.locator(f'[data-lrd-field="box-power-cable-{box}"]')
        assert sel.evaluate('s => [...s.options].map(o => o.textContent)') == ['TRUE1 → IEC', 'Edison → IEC']
        at = steps(pg)
        sel.select_option('edison-iec')
        pg.wait_for_timeout(80)
        assert steps(pg) == at + 1
        retype(pg, ft(pg, box), '10')
        assert pg.evaluate("(id) => window.app.boxPowerCable(id).text", box) == "10' Edison → IEC"
        assert "1 × 10' Edison → IEC" in pg.evaluate(TABLE_JS, None)[-1][1]
        assert sel.input_value() == 'edison-iec'
        assert not errors
    finally:
        context.close()


# ---- the map's tags -----------------------------------------------------------

# A length on every box but `skip` (10, 35, 60 and 85 ft in turn), and Show
# Cable Tags on for every screen (`on` true), the ones named, or none.
LENGTHS_JS = """([on, skip]) => {
    const app = window.app;
    let i = 0;
    for (const p of app.boxPowerPlacements()) for (const e of p.chain) {
        if (!skip.includes(e.box.id)) app.setBoxPowerCable(e.box.id, { ft: 10 + (i % 4) * 25 });
        i++;
    }
    app.project.layers.forEach(l => { l.showPowerCableTags = on === true || (Array.isArray(on) && on.includes(l.name)); });
    window.canvasRenderer.render();
}"""

PIXELS_JS = """() => { const r = window.canvasRenderer; r.render(); return r.canvas.toDataURL(); }"""


def texts(got):
    return [t for c in got['chains'] for t in c['texts']]


def test_the_switch_off_draws_the_tags_as_they_were(page):
    """Lengths typed with Show Cable Tags off change no pixel of the map; on,
    each box with a length shows it after its name, each link its own, and a
    box with none its name alone."""
    pg, errors = page
    ids = lay(pg, [wall('A', 10, 4, 800, 900, ways=2)],
              [[{'home': 'A', 'number': 1, 'tail': 1}, 3], [{'screen': 'A', 'at': 'start', 'circuit': 1}, 1]])
    plain = texts(check(pg))
    was = pg.evaluate(PIXELS_JS)
    pg.evaluate(LENGTHS_JS, [False, [ids[2]]])
    assert texts(check(pg)) == plain and pg.evaluate(PIXELS_JS) == was
    pg.evaluate(LENGTHS_JS, [True, [ids[2]]])
    got = sorted(texts(check(pg)))
    assert got == sorted(["XD P1 A · 10' TRUE1 · D1 circuit 1", "XD P1 B · 35' TRUE1", 'XD P1 C',
                          "XD P1 D · 85' TRUE1 · on a TRUE1 2fer"]), got
    assert not errors


@pytest.mark.parametrize('back', [[], [1, 2, 3]], ids=['front', 'back'])
def test_the_longer_tags_never_cover_anything(page, back):
    """Sixteen boxes over four walls, two of them one grouped wall, every
    length on: no tag on a tag, a cabinet, a circuit's label or cable tag,
    and the right-click reads them where they are drawn. Only the screens
    whose switch is on say lengths."""
    pg, errors = page
    screens, spots = arrangement()
    lay(pg, screens, spots, canvases=3, raster=[5000, 2800], back=back)
    pg.evaluate(LENGTHS_JS, [True, []])
    got = check(pg)
    assert len(got['tags']) == 16 and all("' TRUE1" in t for t in texts(got)), texts(got)
    pg.evaluate(LENGTHS_JS, [['LEFT'], []])
    for c in check(pg)['chains']:
        assert all(("' TRUE1" in t) == (c['layer'] == 'LEFT') for t in c['texts']), c
    assert not errors


def test_the_tags_keep_off_the_circuits_own_cable_tags(page):
    """A box at the start and one at the end of every circuit, each circuit
    with a cable tag of its own on the map: no tag lies on another."""
    pg, errors = page
    lay(pg, [wall('A', 8, 4, 800, 900, number=1, size=40, paths=[col(c, 4) for c in range(4)])],
        [[{'screen': 'A', 'at': w, 'circuit': n}, 1] for w in ('start', 'end') for n in (1, 2, 3, 4)])
    pg.evaluate("""() => { window.app.project.layers[0].powerCircuitCables =
        Object.fromEntries([1, 2, 3, 4].map(n => [n, { ft: 25, connector: null }])); }""")
    pg.evaluate(LENGTHS_JS, [True, []])
    got = check(pg)
    assert len(got['tags']) == 8 and all("' TRUE1" in t for t in texts(got)), texts(got)
    assert sum(m['text'] == "25' TRUE1" for m in got['marks']) == 4, got['marks']
    assert not errors


def test_a_box_on_a_grouped_wall_follows_its_circuits_screen(page):
    """The second run of M1's circuit ends on M2: the box there is drawn by
    M2 and says its length with M1's switch, the circuit's own."""
    pg, errors = page
    screens = [wall('M1', 2, 4, 800, 800, group='g', paths=[col(0, 4), col(1, 4, on=2)], merge=[[1, 2]]),
               wall('M2', 3, 4, 1200, 800, group='g', paths=[])]
    lay(pg, screens, [[{'screen': 'M1', 'on': 'M2', 'at': 'end', 'circuit': 1, 'panel': [3, 1]}, 1]])
    for on, want in ((['M2'], False), (['M1'], True)):
        pg.evaluate(LENGTHS_JS, [on, []])
        got = check(pg)
        assert [c['layer'] for c in got['chains']] == ['M2'], got['chains']
        assert texts(got)[0].endswith("10' TRUE1") is want, (on, texts(got))
    assert not errors


@pytest.mark.parametrize('n', [5, 6, 16])
def test_a_long_chain_with_lengths_still_folds(page, n):
    """A chain with every length on folds over its wall, no wider than it."""
    pg, errors = page
    for spot in ({'home': 'A', 'number': 1, 'tail': 1}, {'screen': 'A', 'at': 'end', 'circuit': 2}):
        lay(pg, [wall('A', 6, 4, 800, 900, ways=2), wall('B', 6, 4, 2000, 900, ways=2)], [[spot, n]])
        pg.evaluate(LENGTHS_JS, [True, []])
        rs = [t['r'] for t in check(pg)['tags']]
        assert len(rs) == n and max(r[0] + r[2] for r in rs) - min(r[0] for r in rs) <= 1201, (spot, rs)
    assert not errors


def test_an_export_and_the_binder_hold_the_longer_tags(page):
    """Walls to the raster's edges: the PNG grows to hold every tag with its
    length, and a binder power page has every one of its screen's whole."""
    pg, errors = page
    screens = [wall('A', 6, 4, 0, 0, ways=2, number=1), wall('B', 6, 4, 1200, 0, ways=2)]
    lay(pg, screens, [[{'home': 'A', 'number': 1, 'tail': 5}, 6], [{'screen': 'A', 'at': 'end', 'circuit': 1}, 2],
                      [{'home': 'B', 'number': 2, 'tail': 1}, 3]], raster=[2400, 800])
    pg.evaluate(LENGTHS_JS, [True, []])
    out = pg.evaluate(EXPORT_JS, ['png', ['c1']])[0]
    assert out['size'] == out['img'] and len(out['seen']) == 11, out
    for x, y, w, h in out['seen']:
        assert x >= 0 and y >= 0 and x + w <= out['size'][0] and y + h <= out['size'][1], (x, y, w, h, out['size'])
    notes = pg.evaluate("""() => { const app = window.app, r = window.canvasRenderer, real = r._noteLabelBox, out = [];
        const o = { ...app.readBinderOptions(), mode: 'full', sides: { power: true, data: false } };
        const i = app.planBinder(o).findIndex(p => /^A - Power - /.test(p.title));
        r._noteLabelBox = function (kind, text, x, y, w, h) {
            if (kind === 'box' && !app._binderQuietPass) { const m = this.ctx.getTransform();
                out.push([text, m.a * x + m.e, m.d * y + m.f, m.a * w, m.d * h, this.ctx.canvas.width, this.ctx.canvas.height]); }
            return real.apply(this, arguments); };
        try { app.renderBinderPage(o, i); } finally { delete r._noteLabelBox; if (r._noteLabelBox !== real) r._noteLabelBox = real; }
        return out; }""")
    assert len({n[0] for n in notes}) == 8 and all("' TRUE1" in n[0] for n in notes), notes
    for text, x, y, w, h, cw, ch in notes:
        assert x >= 0 and y >= 0 and x + w <= cw and y + h <= ch, (text, x, y, w, h, cw, ch)
    assert not errors

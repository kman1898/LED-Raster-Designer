"""A blank cable length adds nothing to the paper (owner, 2026-12-15: "Blank
always means nothing gets added, the same rule everywhere on power").

  * A breakout box whose cable has the same connector on both ends, TRUE1 or
    powerCON, with no length typed plugs straight in: no pull row, no words
    on the wiring caption, the binder's box tables or the tray's total.
  * A cable from one connector to another is needed whatever its length, so
    it stays on the list, "no length".
  * A pull sheet edit made on a row that is gone stays with the show, flagged
    stale, and breaks nothing.

A data port with no home run typed is in tests/test_data_cable_rulings.py.
"""

import pytest

from conftest import open_app
from test_box_power import QUIET, SEED_JS, _boxes, _setup


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1800, 'height': 1000})
    context.add_init_script(QUIET)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(300)
    yield pg, errors
    context.close()


# Power box `id` from `at` (a layer or distro spot) with a blank length, and
# what every surface says of its cable.
SAYS_JS = """([id, at, cable]) => {
    const app = window.app, a = app.project.layers[0];
    const spot = at.kind === 'distro' ? { distroId: 'd1', ...at } : { layerId: a.id, ...at };
    if (!app.setBoxPower(id, spot)) throw new Error('not powered');
    if (cable) app.setBoxPowerCable(id, { cable });
    const read = () => {
        app._circuitTailCache = null;
        const off = app._pullProcOffPaper, hid = app._pullHiddenOnlyBox;
        app._pullProcOffPaper = () => false; app._pullHiddenOnlyBox = () => false;
        let rows;
        try { rows = app.pullBoxPowerRows().map(r => [r.type, r.length, r.notes]); }
        finally { app._pullProcOffPaper = off; app._pullHiddenOnlyBox = hid; }
        const c = app.boxPowerCable(id);
        const p = app.boxPowerPlacements().find(x => x.head.box.id === id);
        return { rows, text: app.boxPowerCableText(c), title: app.boxPowerLengthTitle(c),
                 caption: p.layer ? app.boxPowerWiringCaption(p) : null,
                 table: app._bBoxPowerRows([a]).map(r => r.cells[3]) };
    };
    const blank = read();
    app.setBoxPowerCable(id, { ft: 10 });
    const typed = read();
    app.removeBoxPower(id);
    return { blank, typed };
}"""

TRUE1_JUMP, POWERCON_JUMP = 'TRUE1 Power Jump', 'powerCON Power Jump'
D = 'distro'
# (what it is, WALL A's breakout, its panel input, the box, where, the cable
#  picked, the pull row's type, whether blank is a direct connection)
CASES = [
    ('TRUE1 box on TRUE1 panels, start', 'soca-true1', 'true1', 'brompton-xd', {'kind': 'start', 'circuit': 1}, None, TRUE1_JUMP, True),
    ('TRUE1 box on TRUE1 panels, end', 'soca-true1', 'true1', 'brompton-xd', {'kind': 'end', 'circuit': 1}, None, TRUE1_JUMP, True),
    ('TRUE1 box on TRUE1 panels behind Edison', 'soca-edison', 'true1', 'brompton-xd', {'kind': 'start', 'circuit': 1}, None, TRUE1_JUMP, True),
    ('TRUE1 box on a TRUE1 breakout', 'soca-true1', 'true1', 'brompton-xd', {'kind': D, 'number': 1, 'tail': 6}, None, TRUE1_JUMP, True),
    ('TRUE1 box on a TRUE1 outlet', 'soca-true1', 'true1', 'brompton-xd', {'kind': D, 'number': 3, 'tail': 1}, None, TRUE1_JUMP, True),
    ('powerCON box on powerCON panels, start', 'soca-powercon', 'powercon', 'novastar-cvt10', {'kind': 'start', 'circuit': 1}, None, POWERCON_JUMP, True),
    ('powerCON box on powerCON panels, end', 'soca-powercon', 'powercon', 'novastar-cvt10', {'kind': 'end', 'circuit': 1}, None, POWERCON_JUMP, True),
    ('powerCON box on a powerCON breakout', 'soca-powercon', 'powercon', 'novastar-cvt10', {'kind': D, 'number': 1, 'tail': 6}, None, POWERCON_JUMP, True),
    # the connectors differ: an adapter cable, whatever its length
    ('TRUE1 box on powerCON panels', 'soca-powercon', 'powercon', 'brompton-xd', {'kind': 'end', 'circuit': 1}, None, TRUE1_JUMP, False),
    ('powerCON box on a TRUE1 breakout', 'soca-true1', 'true1', 'novastar-cvt10', {'kind': D, 'number': 1, 'tail': 6}, None, POWERCON_JUMP, False),
    ('TRUE1 box on an Edison breakout', 'soca-edison', 'true1', 'brompton-xd', {'kind': D, 'number': 1, 'tail': 6}, None, TRUE1_JUMP, False),
    ('TRUE1 box on an L6-20 outlet', 'soca-true1', 'true1', 'brompton-xd', {'kind': D, 'number': 5, 'tail': 1}, None, TRUE1_JUMP, False),
    ('TRUE1 box on an Edison outlet', 'soca-true1', 'true1', 'brompton-xd', {'kind': D, 'number': 4, 'tail': 1}, None, TRUE1_JUMP, False),
    ('IEC box on TRUE1 panels', 'soca-true1', 'true1', 'brompton-xd-s', {'kind': 'start', 'circuit': 1}, None, 'TRUE1 → IEC cable', False),
    ('IEC box on an Edison outlet', 'soca-true1', 'true1', 'brompton-xd-s', {'kind': D, 'number': 4, 'tail': 1}, 'edison-iec', 'Edison → IEC cable', False),
]


@pytest.mark.parametrize('what, breakout, panels, box, at, cable, type_, direct', CASES, ids=[c[0] for c in CASES])
def test_a_blank_box_cable(page, what, breakout, panels, box, at, cable, type_, direct):
    """Blank between two like connectors is said nowhere; between two that
    differ it is an adapter cable with no length. Typed, both are listed."""
    pg, errors = page
    _setup(pg, volts=120 if breakout == 'soca-edison' else 208)
    pg.evaluate("""([breakout, panels, edison]) => { const app = window.app, a = app.project.layers[0];
        Object.assign(a, { powerBreakoutType: breakout, powerPanelInput: panels });
        app.project.distros[0].outputRows = [
            { id: 'r1', connector: 'soca', count: 2, coupling: edison ? 'ln' : 'll', breakerA: 20 },
            { id: 'r3', connector: 'true1', count: 1, coupling: 'll', breakerA: 20 },
            { id: 'r2', connector: 'edison', count: 1, coupling: 'ln', breakerA: 20 },
            { id: 'r4', connector: 'l620', count: 1, coupling: 'll', breakerA: 20 }];
        app._circuitTailCache = null; app._distroFaceMemo = null; app.getDistros(); }""",
                [breakout, panels, breakout == 'soca-edison'])
    out = pg.evaluate(SAYS_JS, [_boxes(pg)[box][0]['id'], at, cable])
    blank, typed = out['blank'], out['typed']
    assert typed['rows'] == [[type_, "10'", 'breakout box power']], typed
    assert typed['text'].startswith("10' "), typed
    if direct:
        assert blank['rows'] == [] and blank['text'] == '', blank
        assert blank['title'].endswith('Blank = plugs straight in, no cable.'), blank
    else:
        assert blank['rows'] == [[type_, '', 'breakout box power · no length']], blank
        assert blank['text'].endswith(', no length') and blank['title'].endswith('Blank = no length.'), blank
    if at['kind'] != D:
        assert blank['table'] == [blank['text']], blank
        assert (blank['text'] in blank['caption']) and ('no length' in blank['caption']) is not direct, blank
        assert '·  ·' not in blank['caption'] and not blank['caption'].endswith('· '), blank
        assert typed['text'] in typed['caption'], typed
    assert errors == [], errors


def test_a_blank_daisy_chain_link(page):
    """Three XD-Ts chained off a TRUE1 outlet, only the middle link's length
    typed: that one row on the pull sheet, and the distro sheet's rows have
    an empty TYPE and HOME RUN for the two that plug straight in."""
    pg, errors = page
    _setup(pg, volts=208)
    ids = [b['id'] for b in _boxes(pg)['brompton-xd-t'][:3]]
    out = pg.evaluate("""([a, b, c]) => {
        const app = window.app;
        app.project.distros[0].outputRows.push({ id: 'r3', connector: 'true1', count: 1, coupling: 'll', breakerA: 20 });
        app._distroFaceMemo = null; app.getDistros();
        app.setBoxPower(a, { kind: 'distro', distroId: 'd1', number: 4, tail: 1 });
        app.chainBoxPower(a, b); app.chainBoxPower(b, c);
        app.setBoxPowerCable(b, { ft: 17 });
        app._circuitTailCache = null;
        const rows = app.buildPullList().totals.filter(r => /breakout box power|daisy chain/.test(r.notes || ''))
            .map(r => [r.type, r.length, r.qty, r.notes]);
        const real = app._bDistroBlocks;
        let seen = null;
        app._bDistroBlocks = function (k, d, l, boxes) { seen = boxes.map(x => x.cells.slice(1, 3)); return real.apply(this, arguments); };
        try { app.planBinder({ ...app.readBinderOptions(), mode: 'full', scope: { kind: 'show' }, hardware: true,
                               sides: { power: true, data: false } }).forEach((p, i) => {
            if (p.kind === 'distro') app.renderBinderPage({ ...app.readBinderOptions(), mode: 'full', scope: { kind: 'show' },
                hardware: true, sides: { power: true, data: false } }, i); }); }
        finally { app._bDistroBlocks = real; }
        return { rows, cells: (seen || []).slice(-3) };
    }""", ids)
    assert out['rows'] == [['TRUE1 Power Jump', "17'", 1, 'daisy chain']], out
    assert out['cells'] == [['', ''], ['TRUE1', "17'"], ['', '']], out
    assert errors == [], errors


def test_an_edit_on_a_row_that_is_gone_is_stale_and_breaks_nothing(page):
    """A hide and a count saved on the "no length" rows an older version
    listed: the sheet, its totals, the binder and the editor all build, the
    edits are kept and flagged stale, and neither is on the paper."""
    pg, errors = page
    _setup(pg, volts=208)
    xd = _boxes(pg)['brompton-xd-t'][0]['id']
    out = pg.evaluate("""async (id) => {
        const app = window.app, a = app.project.layers[0];
        app.setBoxPower(id, { kind: 'start', layerId: a.id, circuit: 1 });
        app._circuitTailCache = null;
        const list = app.buildPullList();
        const key = app.pullPositionKey(list.positions[0]);
        app.project.pullSheetEdits = { positions: { [key]: { added: [], rows: [
            { key: 'TRUE1 Power Jump|', removed: true }, { key: 'etherCON|', qty: 9 }, { key: 'Cat6|', label: 'mine' }] } } };
        app._circuitTailCache = null;
        const rows = app.buildPullSheet().positions[0].rows.map(r => [r.type, r.length, r.qty, r.label]);
        const stale = app.pullSheetStaleEdits().map(s => s.key);
        const pages = app.planBinder({ ...app.readBinderOptions(), scope: { kind: 'show' }, pull: true, hardware: true }).length;
        await app.openPullSheetEditor();
        const shown = document.querySelectorAll('#pull-sheet-modal .pull-pos').length;
        app.closePullSheetEditor();
        const kept = app.project.pullSheetEdits.positions[key].rows.length;
        delete app.project.pullSheetEdits;
        app._circuitTailCache = null;
        return { rows, stale, pages, shown, kept };
    }""", xd)
    assert not [r for r in out['rows'] if r[1] == '' and r[0] in ('TRUE1 Power Jump', 'etherCON', 'Cat6')], out
    assert not [r for r in out['rows'] if r[2] == 9 or r[3] == 'mine'], out
    assert sorted(out['stale']) == ['Cat6|', 'TRUE1 Power Jump|', 'etherCON|'] and out['kept'] == 3, out
    assert out['pages'] > 0 and out['shown'] > 0, out
    assert errors == [], errors

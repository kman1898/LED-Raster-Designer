"""The pages say why what feeds a locked screen does not change.

A locked screen keeps its hardware and its fiber (tests/test_locked_hardware.py
holds the server to it). Here each page that edits them says the designer's
locked message, shows what is stored again and takes no undo step, and an edit
next to it that reaches no locked screen goes through:

  - the Strands window: marking a strand bad, dragging a row, Single or Duplex;
  - the Data tab's tray: a link's cable, a fiber's type and length;
  - the processor's own settings, sent as its gear sends them;
  - the Fiber Plan: a processor and a box let go at another location;
  - the phone's patch page: marking a strand bad and taking that back. Its
    checks still go in: they say what is plugged in and change no patch.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_locked_hardware_ui.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import settled  # noqa: E402
from test_cat_snake import ROW_JS  # noqa: E402
from test_fiber_phone import (  # noqa: E402,F401
    Show, at, checked, phones, row, strands_shown, tap_row, toast_says, wait_checked)
from test_strands_window import (  # noqa: E402,F401
    _at, _drag, _row, _server, _steps, _strand, app_page, show)

SAID = 'SR CENTER is locked. Unlock it to change it.'
LOCK_JS = """async ([name, on]) => {
    const l = window.app.project.layers.find(x => x.name === name);
    l.locked = on;
    await window.app.updateLayers([l]);
    window.app.resetHistory('Locked');
}"""
PROCS_JS = "() => fetch('/api/project').then(r => r.json()).then(p => JSON.stringify([p.processors, p.fiberCables, p.fiberPlan]))"


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture()
def locked(show):
    """The Strands window on TAC A, whose boxes of USR feed SR CENTER, which
    is locked, and whose boxes of USL feed SL CENTER, which is not."""
    pg, ids = show
    pg.evaluate(LOCK_JS, ['SR CENTER', True])
    hush(pg)
    yield pg, ids
    hush(pg)


def hush(pg):
    pg.evaluate("() => { const h = document.getElementById('app-toast-host'); if (h) h.innerHTML = ''; }")


def refused(pg, act, was):
    """`act` is answered with the locked message, writes nothing and takes no
    undo step."""
    steps = _steps(pg)
    hush(pg)
    act()
    pg.wait_for_function("(w) => ((document.getElementById('app-toast-host') || {}).innerText || '').includes(w)", arg=SAID)
    assert pg.evaluate(PROCS_JS) == was and _steps(pg) == steps
    assert pg.evaluate("() => JSON.stringify(window.app.project.processors)") == pg.evaluate(
        "() => fetch('/api/project').then(r => r.json()).then(p => JSON.stringify(p.processors))")


def test_the_strands_window(locked):
    pg, ids = locked
    (a, *_), (la, lb, *_) = ids['xds']['USR'], ids['xds']['USL']
    was = pg.evaluate(PROCS_JS)
    mine, theirs = _row(pg, a)['strands'], _row(pg, la)['strands']

    def mark():
        _strand(pg, mine[0]).click(button='right')
        pg.locator('#strands-menu button').click()
    refused(pg, mark, was)
    assert _row(pg, a)['strands'] == mine
    refused(pg, lambda: _drag(pg, f'{a}:p1', f'{la}:p1'), was)
    _at(pg, a, mine)
    # from the other side too: the row let go on the locked one's
    refused(pg, lambda: _drag(pg, f'{la}:p1', f'{a}:p1'), was)
    _at(pg, la, theirs)
    plugs = pg.locator('[data-lrd-field="strands-plugs"]')
    refused(pg, lambda: plugs.select_option('single'), was)
    assert settled(pg, plugs.input_value, lambda v: v == 'duplex') == 'duplex'
    # the other wall's rows on the same fiber
    other = _row(pg, lb)['strands']
    steps = _steps(pg)[0]
    _drag(pg, f'{la}:p1', f'{lb}:p1')
    _at(pg, la, other)
    _at(pg, lb, theirs)
    assert _steps(pg)[0] == steps + 1


def test_the_data_tabs_tray(locked):
    pg, ids = locked
    pg.evaluate("() => window.app.closeStrands()")
    box, tac = ids['xds']['USR'][0], ids['tac']
    was = pg.evaluate(PROCS_JS)
    pg.evaluate(ROW_JS, [box, 'p1'])
    link = pg.locator(f'[data-lrd-field="fiber-link-cable-{box}-p1"]')
    link.wait_for()
    refused(pg, lambda: link.select_option(''), was)
    assert settled(pg, link.input_value, lambda v: v == tac) == tac
    kind = pg.locator(f'[data-lrd-field="fiber-cable-type-{tac}"]')
    if not kind.count():
        pg.locator(f'[data-lrd-field="fiber-edit-{box}-p1"]').click()
    kind.wait_for()
    refused(pg, lambda: kind.select_option('mtp:24'), was)
    assert settled(pg, kind.input_value, lambda v: v == 'tac:24') == 'tac:24'
    ft = pg.locator(f'[data-lrd-field="fiber-cable-ft-{tac}"]')

    def typed():
        ft.fill('250')
        ft.press('Enter')
    old = ft.input_value()
    refused(pg, typed, was)
    assert settled(pg, ft.input_value, lambda v: v == old) == old


def test_the_processors_own_settings(locked):
    pg, ids = locked
    pg.evaluate("() => window.app.closeStrands()")
    was = pg.evaluate(PROCS_JS)
    pid = ids['pids']['USR']
    for body in ({'name': 'X'}, {'redundancy': False}, {'backupUnit': {'name': 'BU'}}):
        refused(pg, lambda: pg.evaluate("([p, b]) => window.app._processorRequest(`/api/processors/${p}`, 'PUT', b, 'Edit')", [pid, body]), was)
    # the name typed over the unit, and over its box
    for key in (f'processor-name-{pid}', f"processor-cvt-name-{ids['xds']['USR'][0]}"):
        name = pg.locator(f'[data-lrd-field="{key}"]').first
        old = name.input_value()

        def typed():
            name.fill('X')
            name.press('Enter')
        refused(pg, typed, was)
        assert settled(pg, name.input_value, lambda v: v == old) == old
    steps = _steps(pg)[0]
    pg.evaluate("(p) => window.app.setUnitNetworkField(p, 'main', 'ip', '10.0.0.5')", pid)
    settled(pg, lambda: _steps(pg)[0], lambda n: n == steps + 1)
    assert '10.0.0.5' in pg.evaluate(PROCS_JS)


def test_the_fiber_plan_keeps_its_gear_where_it_is(locked):
    pg, ids = locked
    pg.evaluate("() => window.app.closeStrands()")
    pg.evaluate("""async () => {
        const made = await (await fetch('/api/beaches', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: 'Stage Right'})})).json();
        window.app.project.beaches = made.project.beaches;
    }""")
    pg.locator('[data-mode="fiber-plan"]').click()
    pg.wait_for_function("() => window.app._fp && window.app._fp.layout && window.app._fp.sig === window.app._fpSignature()")
    was = pg.evaluate(PROCS_JS)
    place = """([what, id]) => { const a = window.app;
        return a._fpGesture('Move to Location', () => a._fpPlace(what, id, a.getBeaches()[0].id)); }"""
    try:
        for what, key in (('box', ids['xds']['USR'][0]), ('proc', ids['pids']['USR'])):
            refused(pg, lambda: pg.evaluate(place, [what, key]), was)
        pg.evaluate(place, ['box', ids['xds']['USL'][0]])
        assert pg.evaluate(PROCS_JS) != was
    finally:
        pg.locator('[data-mode="data-flow"]').click()


# ── the phone ─────────────────────────────────────────────────────────────

def test_the_phones_patch_page(e2e_server, phones):
    s = Show(e2e_server)
    pid, xds = s.sx40('USR')
    tac = s.cable(strands=12, connector='LC duplex', duplex=True)
    for xd in xds[:2]:
        s.link(pid, xd, cable=tac)
    s.send('POST', '/api/layer/add', {'name': 'SR CENTER', 'columns': 1, 'rows': 1, 'cabinet_width': 128, 'cabinet_height': 128})
    wall = next(x for x in s.send('GET', '/api/project')['layers'] if x['name'] == 'SR CENTER')
    card = s.send('GET', '/api/processors')['resolved'][0]['slots'][0]['card']
    s.send('POST', '/api/port-assignments/place', {'screens': [{'layerId': str(wall['id']), 'name': 'SR CENTER', 'ports': 1}],
           'layerId': str(wall['id']), 'index': 0, 'cardId': card['id'], 'port': card['cvts'][0]['ports'][0]['number']})

    def lock(on):
        s.send('PUT', f"/api/layer/{wall['id']}", {'locked': on})

    def mark(box, n):
        ph.tap(f'{row(box)} .fp-more')
        ph.wait_for_selector('#fp-shade', state='visible')
        ph.tap(f'[data-pick="{n}"]')
        ph.tap('#fp-go')
    lock(True)
    ph = phones(at(tac, 'processor'))
    was = strands_shown(ph, row(xds[0]))
    mark(xds[0], 1)
    toast_says(ph, SAID)
    assert s.links()[(xds[0], 'p1')]['strands'] == [1, 2] and s.bad(tac) == [] and strands_shown(ph, row(xds[0])) == was
    ph.tap('#fp-cancel')
    ph.wait_for_selector('#fp-shade', state='hidden')
    # a check says what is plugged in, and the box of no locked screen is free
    tap_row(ph, xds[0])
    wait_checked(ph, xds[0])
    mark(xds[1], 3)
    settled(ph, lambda: s.bad(tac), lambda b: b == [3])
    assert s.links()[(xds[1], 'p1')]['strands'] == [5, 6]
    # marked while it was unlocked: taken back only once it is unlocked again
    lock(False)
    ph.wait_for_selector('#fp-shade', state='hidden')
    mark(xds[0], 1)
    settled(ph, lambda: s.links()[(xds[0], 'p1')]['strands'], lambda v: v == [7, 8])
    lock(True)
    ph.wait_for_selector('#fp-shade', state='hidden')
    ph.tap('#fp-undo')
    toast_says(ph, SAID)
    assert s.links()[(xds[0], 'p1')]['strands'] == [7, 8] and s.bad(tac) == [1, 3]
    lock(False)
    ph.wait_for_timeout(600)      # (a second tap this soon is the first one's double)
    ph.tap('#fp-undo')
    assert settled(ph, lambda: s.links()[(xds[0], 'p1')]['strands'], lambda v: v == [1, 2]) == [1, 2]
    assert s.bad(tac) == [3]

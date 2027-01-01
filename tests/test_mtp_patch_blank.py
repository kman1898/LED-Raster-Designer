"""An MTP patch cable with no length typed is not a cable to pull.

An MTP plugs into an MTP breakout at each end and a patch cable runs from the
breakout to each port. Left blank, the breakout plugs straight into the port
(owner, 2026-12-31, the rule a blank power or data cable has had since
2026-12-15): the pull sheet, its by-screen and by-device lists, the binder's
pick list and the fiber's own panel leave it out, and what says how a run is
plugged in names the breakout alone. The breakouts are listed at both ends as
ever, and so are the MTP and a TAC's extension with no length. The Export
window and the editor say how many were left off.

Run:
    <venv python> scripts/run_tests.py --files tests/test_mtp_patch_blank.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import routes_fiber_phone as phone  # noqa: E402
import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app  # noqa: E402
from fiber_plan_rig import CVT, H4F, H5, SX40, quiet  # noqa: E402

PATCH = 'Patch cable · LC duplex'
LEFT = {1: '1 MTP patch cable has no length. It is left off the pull sheet.',
        2: '2 MTP patch cables have no length. They are left off the pull sheet.',
        4: '4 MTP patch cables have no length. They are left off the pull sheet.'}


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


WALL_JS = """async (card) => {
    const app = window.app;
    const made = await fetch('/api/layer/add', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: 'WALL', columns: 4, rows: 3, cabinet_width: 200, cabinet_height: 200})}).then(r => r.json());
    app.project = await fetch('/api/project').then(r => r.json());
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(made.id), cardId: card}, null, 'Fill Ports In Order');
    app.project = await fetch('/api/project').then(r => r.json());
    app.dedupeProjectLayers('mtp_patch_blank');
    await app.refreshPortAssignment();
    app.renderLayers();
    app.resetHistory('Initial State');
    return made.id;
}"""

SET_JS = """async ([box, key, end, ft]) => { const a = window.app;
    await a.setMtpPatchLength(a.fiberBoxById(box), key, end, ft); }"""

READ_JS = """() => { const a = window.app; a._circuitTailCache = null;
    const list = a.buildPullList(), sheet = a.buildPullSheet();
    const rows = (rs) => rs.map(r => [r.qty, r.type, r.length]);
    const all = (o) => Object.values(o || {}).flatMap(s => rows(s.rows || []));
    return { totals: rows(sheet.totals), positions: rows(sheet.positions.flatMap(p => p.rows)),
             screens: all(list.byScreen), hardware: JSON.stringify(list.hardware),
             pick: a.fiberPickRows(null).breakouts.map(r => [r.qty, r.type]),
             labels: JSON.stringify(a.cableLabelRecords()),
             warn: (a.pullLengthWarning(sheet) || {text: ''}).text }; }"""


def show(page, kind='mtp', wall=True, device=None, **kw):
    """One fiber to two boxes: strands 1-2 to the first, 3-4 to the second."""
    cable = {'kind': kind, 'strands': 12, 'name': 'TRUNK', 'ft': 250}
    ids = rig.build(page, {'procs': [device or {'name': 'MAIN', 'device': SX40}], 'cables': [cable],
                           'links': [[0, 'p1', 0, [1, 2]], [1, 'p1', 0, [3, 4]]], **kw}, tab=False)
    if wall:
        ids['wall'] = page.evaluate(WALL_JS, page.evaluate("() => window.app._processorsResolved[0].slots.find(s => s && s.card).card.id"))
    return ids


def lengths(page, ids, box=(None, None), processor=(None, None)):
    for end, fts in (('box', box), ('processor', processor)):
        for b, ft in zip(ids['boxes'], fts):
            if ft is not None:
                page.evaluate(SET_JS, [b['id'], 'p1', end, ft])
    quiet(page)


def patch(rows):
    return sorted([r[0], *r[2:]] for r in rows if r[1].startswith('Patch cable'))


def test_a_blank_patch_cable_is_on_no_list(page):
    ids = show(page)
    got = page.evaluate(READ_JS)
    for where in ('totals', 'positions', 'screens', 'pick'):
        assert patch(got[where]) == [], (where, got[where])
        assert sum(r[0] for r in got[where] if r[1] == 'MTP breakout · MTP to LC duplex') == 2, (where, got[where])
    assert 'atch cable' not in got['hardware'] and 'MTP breakout · MTP to LC duplex' in got['hardware']
    assert [1, 'MTP 12 Type A', "250'"] in got['totals'] and 'atch' not in got['labels']
    # the box end typed: those two, and nothing of the other end
    lengths(page, ids, box=(100, 100))
    got = page.evaluate(READ_JS)
    assert patch(got['totals']) == patch(got['positions']) == [[2, "100'"]], got['totals']
    assert patch(got['pick']) == [[2]] and [2, f"{PATCH} · 100'"] in got['pick'], got['pick']
    assert patch(got['screens']) and all(r[1] == "100'" for r in patch(got['screens']))
    assert LEFT[2] in got['warn']
    # one of the processor's too
    lengths(page, ids, processor=(10, None))
    got = page.evaluate(READ_JS)
    assert patch(got['totals']) == [[1, "10'"], [2, "100'"]] and LEFT[1] in got['warn']
    lengths(page, ids, processor=(None, 10))
    assert 'patch' not in page.evaluate(READ_JS)['warn'] and page.errors == []


def test_two_links_on_one_quad_cable(page):
    """Off an opticalCON QUAD breakout two links share a cable: a length on
    either is the cable's, none on both is no cable."""
    ids = show(page, device={'name': 'MAIN', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}]}, wall=False)
    page.evaluate("(c) => window.app.setFiberCable(c, {breakouts: {processor: 'opticalCON QUAD'}}, 'x')", ids['cables'][0])
    quiet(page)
    assert patch(page.evaluate(READ_JS)['pick']) == []
    lengths(page, ids, processor=(None, 25))
    got = page.evaluate(READ_JS)
    assert [r for r in got['pick'] if r[1].startswith('Patch')] == [[1, "Patch cable · opticalCON QUAD · Single mode · 25'"]] and page.errors == []


def test_a_tacs_extension_with_no_length_stays(page):
    ids = show(page, kind='tac')
    page.evaluate("(b) => window.app.setFiberExtension(window.app.fiberBoxById(b), 'p1', {kind: 'fanout', boxEnd: 'LC duplex'})", ids['boxes'][0]['id'])
    quiet(page)
    got = page.evaluate(READ_JS)
    assert [r for r in got['totals'] if r[1].startswith('Fan-out')] == [[1, 'Fan-out · LC duplex to LC duplex', '']], got['totals']
    notes = page.evaluate("() => window.app.buildPullSheet().totals.find(r => r.type.startsWith('Fan-out')).notes")
    assert 'no length' in notes and page.errors == []


def test_what_says_how_a_run_is_plugged_in_names_the_breakout_alone(page):
    ids = show(page)
    said = """(id) => { const a = window.app, b = a.fiberBoxById(id), l = a.fiberBoxLinks(b).find(x => x.key === 'p1');
        const t = (list) => list.map(p => p.text);
        return [t(a._bMtpProcessorParts(l)), t(a._bFiberExtensionParts(l))]; }"""
    box = ids['boxes'][0]['id']
    assert page.evaluate(said, box) == [['MTP breakout to LC duplex'], ['MTP breakout to LC duplex']]
    # the Simple binder's line under the drawing too
    simple = "(id) => window.app._bFiberEntry(window.app.fiberBoxById(id)).map(r => (r.ext || {}).text).filter(Boolean)"
    assert page.evaluate(simple, box) == ['MTP breakout to LC duplex']
    lengths(page, ids, box=(100, None), processor=(10, None))
    assert page.evaluate(simple, box) == ["patch cable 100'"]
    assert page.evaluate(said, box) == [["Patch cable 10'", 'MTP breakout to LC duplex'], ["ext Patch cable 100'", 'MTP breakout to LC duplex']]
    # the fiber's own panel: what it puts on the pull list
    note = page.evaluate("(c) => window.app._fpCablePull(window.app.getFiberCable(c), [])", ids['cables'][0])
    assert sorted(n for n in note if 'atch' in n) == [f"1 × {PATCH} · 10'", f"1 × {PATCH} · 100'"], note
    assert sum('MTP breakout' in n for n in note) == 2 and page.errors == []


def test_the_phone_page_says_the_breakout_alone():
    mtp = {'kind': 'mtp', 'strands': 12}
    assert phone.mtp_patch_text(None, mtp, 'box', 'ft') == 'MTP breakout to LC duplex'
    assert phone.mtp_patch_text({'ft': 10}, mtp, 'box', 'ft') == "Through the MTP breakout, 10' LC duplex patch cable"


def test_an_edit_on_the_row_that_is_gone_waits_as_any_other(page):
    """An edit kept from when the row was listed: flagged in the editor,
    never printed. A hidden row was the person's own answer, so the line
    does not bring it up again."""
    ids = show(page)
    lengths(page, ids, box=(100, 100))
    before = page.evaluate(READ_JS)
    edit = """([removed]) => { const a = window.app, list = a.buildPullList();
        const pos = list.positions.find(p => p.rows.some(r => r.type.startsWith('MTP breakout')));
        const row = { key: 'Patch cable · LC duplex|', ...(removed ? { removed: true } : { qty: 7, label: 'MINE' }) };
        a.project.pullSheetEdits = { positions: { [a.pullPositionKey(pos)]: { added: [], rows: [row] } } };
        return a.pullSheetStaleEdits(a.buildPullList()).map(s => s.key); }"""
    assert page.evaluate(edit, [False]) == [f'{PATCH}|']
    assert page.evaluate(READ_JS) == before
    assert page.evaluate(edit, [True]) == [f'{PATCH}|']
    got = page.evaluate(READ_JS)
    assert got['totals'] == before['totals'] and 'patch' not in got['warn']
    page.evaluate("() => { delete window.app.project.pullSheetEdits; }")
    assert page.errors == []


def test_the_export_window_and_the_editor_say_it(page):
    ids = show(page)
    text = "(id) => { const e = document.getElementById(id); return e.style.display === 'none' ? '' : e.textContent; }"
    page.evaluate("() => { window.app.openPullSheetEditor(); }")
    page.wait_for_function("() => document.getElementById('pull-sheet-no-length').textContent.includes('MTP patch')")
    said = page.evaluate(text, 'pull-sheet-no-length')
    # after the data ports' own line, a sentence of its own
    assert said.endswith(LEFT[4]) and 'left off the pull sheet. 4 MTP' in said, said
    rows = page.inner_text('#pull-sheet-modal')
    assert 'atch cable · LC' not in rows
    page.evaluate("() => window.app.closePullSheetEditor()")
    lengths(page, ids, box=(100, 100), processor=(10, 10))
    page.evaluate("() => { window.app.openPullSheetEditor(); }")
    page.wait_for_timeout(300)
    assert 'MTP patch' not in page.evaluate(text, 'pull-sheet-no-length')
    page.evaluate("() => window.app.closePullSheetEditor()")
    assert page.errors == []

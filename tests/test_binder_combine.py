"""Combined binder pages, made in View > Show Paperwork (owner, 2026-12-25:
a show of six small towers took twelve landscape sheets, a tiny drawing on
each; app-binder-combine.js).

What this file pins:

* Three small screens of one size: their Power sheets combine onto one
  page at their normal size, each wall drawn the same size, the title
  block naming all three and the kind, the page standing where the first
  stood, the numbers and the CONTENTS following, the export one page.
* A mix (one screen's Power and Data) combines, the title naming both
  kinds; two drawings of one screen draw its wall at one size.
* Pages that do not fit at their normal size are refused with the offer
  to Shrink to fit and nothing changes; Shrink to fit puts them on one
  page, smaller.
* A table page (the pull sheet) picked with them is left out, and the
  answer says why.
* Combine and Split are one undo step each; Split and Reset page order put
  the pages back as they were.
* The combined pages are saved with the show and come back on a reload.
* A single screen's binder prints that screen's sheets on their own.
* The export dialog's note counts combined pages, and says when a page kept
  at its normal size no longer fits and its pages print apart.
* The panel: a click picks, Ctrl-click and Shift-click pick several,
  Combine and Split, the Shrink to fit offer, a combined page shown with
  its sheets listed, a double-click shows a page large.
* A screen deleted drops out of its combined page; a page left with one
  sheet is a normal page.

Run:
    <venv python> scripts/run_tests.py --files tests/test_binder_combine.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, private_fixture, private_fixture_missing, replaces_show  # noqa: E402
from test_binder import _contents_listed  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Three small towers of one size (2 x 2 of 200 px) and a wide wall (14 x 4),
# each with circuits and a port on one H9: every screen prints POWER, POWER
# WIRING, DATA and DATA WIRING, then the pull sheets and the processor's.
SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    await j('PUT', '/api/project', proj);
    const tower = {columns: 2, rows: 2, cabinet_width: 200, cabinet_height: 200,
                   powerVoltage: 208, powerAmperage: 12.5, panelWatts: 200,
                   powerFlowPattern: 'tl-h', powerOrganized: true, flowPattern: 'tl-h',
                   processorType: 'novastar-armor'};
    let x = 0;
    for (const name of ['TOWER 1', 'TOWER 2', 'TOWER 3']) {
        await j('POST', '/api/layer/add', {...tower, name, offset_x: x});
        x += 600;
    }
    await j('POST', '/api/layer/add', {...tower, name: 'WIDE WALL', columns: 14, rows: 4, offset_x: x});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('binder_combine_seed');
    await app.refreshProcessors();
    for (const l of app.project.layers) {
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                                     {layerId: String(l.id), cardId});
    }
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    window.canvasRenderer.render();
    app.resetHistory('Binder Combine Seed');
    const id = (n) => app.project.layers.find(l => l.name === n).id;
    return { T1: id('TOWER 1'), T2: id('TOWER 2'), T3: id('TOWER 3'), W: id('WIDE WALL'), pid };
}""")

PLAN_JS = """() => { const a = window.app; return a.planBinder(a.binderPageOptions()).map(p => ({
    unit: p.unit, key: p.key, number: p.number, title: p.title, sheetTitle: p.sheetTitle, kind: p.kind,
    members: p.combined ? p.combined.members.map(m => m.unit) : null, k: p.combined ? p.combined.k : null })); }"""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.popups = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    context.on('page', lambda p: pg.popups.append(p.url))
    open_app(pg, e2e_server)
    ids = pg.evaluate(SEED_JS)
    pg.wait_for_timeout(800)
    yield pg, ids, e2e_server
    context.close()


def _plan(pg):
    return pg.evaluate(PLAN_JS)


def _units(plan):
    out = []
    for p in plan:
        if not out or out[-1] != p['unit']:
            out.append(p['unit'])
    return out


def _reset(pg):
    """No page order on the show, nothing in the history to step over."""
    pg.evaluate("""async () => {
        const app = window.app;
        if (app.project.binder) delete app.project.binder.pages;
        await app._persistBinderInfo();
        app.resetHistory('Binder Combine Reset');
    }""")


def _last_action(pg):
    return pg.evaluate("() => { const a = window.app; return a.history[a.historyIndex].action; }")


def _combine(pg, keys, shrink=False):
    return pg.evaluate("""([keys, shrink]) => {
        const r = window.app.binderCombinePages(keys, { shrink });
        return { ok: r.ok, key: r.key || null, message: r.message || '', offer: !!r.shrinkOffer, shrunk: !!r.shrunk };
    }""", [keys, shrink])


def _contiguous(plan):
    seen = {}
    for p in plan:
        s, n = p['number'].split('.')
        assert int(n) == seen.get(s, 0) + 1, (p, plan)
        seen[s] = int(n)


# The walls each map sheet paints, while the combined page at `index` of
# the plan is painted: (sheet title, wall width, wall height).
WALLS_JS = """(i) => {
    const app = window.app;
    const walls = [];
    app._bPaintMap = function (book, ...rest) {
        const g = Object.getPrototypeOf(this)._bPaintMap.call(this, book, ...rest);
        if (book.page && book.page.painting && g && g.wall) walls.push([book.page.sheetTitle, g.wall.w, g.wall.h]);
        return g;
    };
    try {
        const out = app.renderBinderPage(app.binderPageOptions(), i);
        return { walls, texts: out.texts, ops: out.record ? out.record.ops.length : 0,
                 size: [out.canvas.width, out.canvas.height] };
    } finally { delete app._bPaintMap; }
}"""


def test_three_power_sheets_of_one_size_combine_onto_one_page(page):
    pg, ids, _ = page
    _reset(pg)
    T1, T2, T3 = ids['T1'], ids['T2'], ids['T3']
    before = _plan(pg)
    r = _combine(pg, [f'power:s{T3}', f'power:s{T1}', f'power:s{T2}'])
    assert r['ok'] and r['message'] == '' and not r['shrunk'], r
    assert _last_action(pg) == 'Combine Binder Pages'
    plan = _plan(pg)
    units = _units(plan)
    # one page where TOWER 1's power sheet stood, its sheets in binder order
    assert len(plan) == len(before) - 2, units
    joined = next(p for p in plan if p['kind'] == 'combined')
    assert units[2] == joined['unit'] == r['key'], units
    assert joined['members'] == [f'power:s{T1}', f'power:s{T2}', f'power:s{T3}']
    assert joined['k'] == 1
    # the title block names all three and the kind
    assert joined['sheetTitle'] == 'TOWER 1, TOWER 2, TOWER 3 · POWER · FRONT VIEW'
    assert joined['title'] == 'TOWER 1, TOWER 2, TOWER 3 - Power - Front View'
    assert not [u for u in units if u in (f'power:s{T1}', f'power:s{T2}', f'power:s{T3}')]
    # the numbers follow: the combined page 2.1, the rest of the screens on
    assert joined['number'] == '2.1' and plan[3]['unit'] == f'power-wiring:s{T1}' and plan[3]['number'] == '2.2'
    _contiguous(plan)
    # painted: one page, each tower's wall the same size, each sheet's own
    # heading, the names in the title block
    i = plan.index(joined)
    out = pg.evaluate(WALLS_JS, i)
    assert [w[0] for w in out['walls']] == [f'TOWER {n} · POWER · FRONT VIEW' for n in (1, 2, 3)], out['walls']
    sizes = {(round(w[1], 1), round(w[2], 1)) for w in out['walls']}
    assert len(sizes) == 1, out['walls']
    for n in (1, 2, 3):
        assert f'TOWER {n} · POWER · FRONT VIEW' in out['texts']
    assert joined['sheetTitle'] in out['texts'], out['texts']
    assert out['texts'].count('FRONT VIEW · AUDIENCE SIDE') == 1, out['texts']
    # the export: the same pages, the combined one once
    names = pg.evaluate("() => { const a = window.app; return a.renderBinderPages(a.binderPageOptions(), { bitmaps: false }).map(p => p.name); }")
    assert names == [p['title'] for p in plan], names
    assert pg.errors == [], pg.errors
    _reset(pg)


def test_a_power_and_data_mix_and_one_screens_drawings_at_one_size(page):
    pg, ids, _ = page
    _reset(pg)
    T1, W = ids['T1'], ids['W']
    r = _combine(pg, [f'power:s{T1}', f'data:s{T1}'])
    assert r['ok'], r
    plan = _plan(pg)
    joined = next(p for p in plan if p['kind'] == 'combined')
    assert joined['sheetTitle'] == 'TOWER 1 · POWER · DATA · FRONT VIEW'
    assert joined['members'] == [f'power:s{T1}', f'data:s{T1}']
    # the power wiring sheet that stood between them follows the page
    units = _units(plan)
    assert units[units.index(joined['unit']) + 1] == f'power-wiring:s{T1}', units
    _reset(pg)
    # the wide wall's power and data: its power sheet's wall would draw
    # larger in its cell, and takes the data sheet's size
    r = _combine(pg, [f'power:s{W}', f'data:s{W}'])
    assert r['ok'], r
    plan = _plan(pg)
    i = next(n for n, p in enumerate(plan) if p['kind'] == 'combined')
    walls = pg.evaluate(WALLS_JS, i)['walls']
    assert len(walls) == 2, walls
    assert abs(walls[0][1] - walls[1][1]) < 1 and abs(walls[0][2] - walls[1][2]) < 1, walls
    assert pg.errors == [], pg.errors
    _reset(pg)


ALL12 = ['power', 'power-wiring', 'data', 'data-wiring']


def test_pages_that_do_not_fit_are_refused_then_shrunk_to_fit(page):
    pg, ids, _ = page
    _reset(pg)
    keys = [f'{k}:s{ids[t]}' for t in ('T1', 'T2', 'T3') for k in ALL12]
    before = _plan(pg)
    n = pg.evaluate("() => window.app.historyIndex")
    r = _combine(pg, keys)
    assert not r['ok'] and r['offer'], r
    assert r['message'] == 'These 12 pages do not fit on one page at their normal size.'
    # nothing changed, nothing to undo
    assert pg.evaluate("() => window.app.historyIndex") == n
    assert pg.evaluate("() => window.app.getBinderPageEdits()") == {'moves': [], 'removed': []}
    assert _plan(pg) == before
    # Shrink to fit: one page, smaller
    r = _combine(pg, keys, shrink=True)
    assert r['ok'] and r['shrunk'], r
    plan = _plan(pg)
    joined = next(p for p in plan if p['kind'] == 'combined')
    assert len(joined['members']) == 12 and 0 < joined['k'] < 1, joined
    assert joined['sheetTitle'] == ('TOWER 1, TOWER 2, TOWER 3 · POWER · POWER WIRING · DATA · DATA WIRING · FRONT VIEW')
    assert len(plan) == len(before) - 11
    stored = pg.evaluate("() => window.app.getBinderPageEdits().combined")
    assert stored == [{'id': 'c1', 'units': joined['members'], 'shrink': True}], stored
    _contiguous(plan)
    out = pg.evaluate(WALLS_JS, plan.index(joined))
    # every sheet drawn; the six maps of one size at one size (the wiring
    # drawings size their walls their own way)
    assert len(out['walls']) == 12, out['walls']
    maps = [w for w in out['walls'] if 'WIRING' not in w[0]]
    assert len(maps) == 6 and len({(round(w[1], 1), round(w[2], 1)) for w in maps}) == 1, maps
    assert pg.errors == [], pg.errors
    _reset(pg)


def test_a_table_page_is_left_out_and_the_answer_says_why(page):
    pg, ids, _ = page
    _reset(pg)
    T1, T2 = ids['T1'], ids['T2']
    pull = next(p['unit'] for p in _plan(pg) if p['kind'] == 'pull')
    title = next(p['title'] for p in _plan(pg) if p['unit'] == pull)
    r = _combine(pg, [pull, f'data:s{T1}', f'data:s{T2}'])
    assert r['ok'], r
    assert r['message'] == (f'Left out {title}: only Power, Data, Wiring and Header/Footer drawings combine.'
                            ' Table pages like the pull sheets already fill their own pages.')
    plan = _plan(pg)
    joined = next(p for p in plan if p['kind'] == 'combined')
    assert joined['members'] == [f'data:s{T1}', f'data:s{T2}']
    assert pull in _units(plan)
    _reset(pg)
    # one drawing and a table page: nothing to combine
    r = _combine(pg, [pull, f'data:s{T1}'])
    assert not r['ok'] and not r['offer'] and r['message'].endswith('Pick two or more drawings to combine.'), r
    assert pg.evaluate("() => window.app.getBinderPageEdits()") == {'moves': [], 'removed': []}
    _reset(pg)


def test_undo_split_and_reset(page):
    pg, ids, _ = page
    _reset(pg)
    T1, T2, T3 = ids['T1'], ids['T2'], ids['T3']
    before = _plan(pg)
    r = _combine(pg, [f'data:s{T1}', f'data:s{T3}'])
    combined = _plan(pg)
    # one undo puts it back, a redo combines again
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(300)
    assert _plan(pg) == before
    pg.evaluate("() => window.app.redo()")
    pg.wait_for_timeout(300)
    assert _plan(pg) == combined
    # Split: back to their own pages, each where it stands, one step
    assert pg.evaluate("(k) => window.app.splitBinderPages([k]).ok", r['key'])
    assert _last_action(pg) == 'Split Binder Page'
    split = _units(_plan(pg))
    assert f'data:s{T1}' in split and f'data:s{T3}' in split and r['key'] not in split
    # TOWER 3's data sheet stands right after TOWER 1's, where the page stood
    assert split.index(f'data:s{T3}') == split.index(f'data:s{T1}') + 1, split
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(300)
    assert _plan(pg) == combined
    # Reset page order splits it too, in one step
    _combine(pg, [f'power:s{T2}', f'power:s{T3}'])
    assert len([p for p in _plan(pg) if p['kind'] == 'combined']) == 2
    assert pg.evaluate("() => window.app.resetBinderPageOrder()")
    assert _last_action(pg) == 'Reset Binder Page Order'
    assert _plan(pg) == before
    assert 'pages' not in (pg.evaluate("() => window.app.project.binder") or {})
    _reset(pg)


def test_numbers_and_contents_follow_and_a_combined_page_moves_as_one(page):
    pg, ids, _ = page
    _reset(pg)
    T2, T3, W = ids['T2'], ids['T3'], ids['W']
    r = _combine(pg, [f'power:s{T2}', f'power:s{T3}', f'data:s{T3}'])
    plan = _plan(pg)
    _contiguous(plan)
    opts = "window.app.binderPageOptions()"
    texts = pg.evaluate(f"() => window.app.renderBinderPage({opts}, 0).texts")
    numbers = [p['number'] for p in plan]
    assert _contents_listed(texts, numbers) == [(p['number'], p['sheetTitle']) for p in plan]
    # moved after the wide wall's last sheet: one page, numbered there
    assert pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { after: a })", [r['key'], f'data-wiring:s{W}'])
    plan = _plan(pg)
    units = _units(plan)
    assert units[units.index(f'data-wiring:s{W}') + 1] == r['key'], units
    _contiguous(plan)
    # removed and put back, as one page
    assert pg.evaluate("(k) => window.app.removeBinderPage(k)", r['key'])
    assert r['key'] not in _units(_plan(pg))
    assert pg.evaluate("(k) => window.app.putBackBinderPage(k)", r['key'])
    assert r['key'] in _units(_plan(pg))
    _reset(pg)


def test_the_export_note_counts_combined_pages(page):
    pg, ids, _ = page
    _reset(pg)
    T1, T2, T3, W = ids['T1'], ids['T2'], ids['T3'], ids['W']
    note = """() => { const app = window.app;
        app.openExportModal('binder');
        const el = document.getElementById('export-binder-page-order-note');
        const out = el.textContent;
        document.getElementById('export-cancel').click();
        return out; }"""
    _combine(pg, [f'power:s{T1}', f'power:s{T2}', f'power:s{T3}'])
    assert pg.evaluate(note) == 'This binder has 3 pages combined into 1. Change it in View > Show Paperwork.'
    _combine(pg, [f'data:s{T1}', f'data:s{T2}', f'data:s{T3}'])
    pg.evaluate("(k) => window.app.removeBinderPage(k)", f'data-wiring:s{W}')
    pg.evaluate("(k) => window.app.removeBinderPage(k)", 'facts')
    assert pg.evaluate(note) == ('This binder has 2 pages removed and 6 pages combined into 2.'
                                 ' Change it in View > Show Paperwork.')
    pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'power:s{W}', f'power-wiring:s{T1}'])
    assert pg.evaluate(note) == ('This binder uses your page order, with 2 pages removed and 6 pages combined into 2.'
                                 ' Change it in View > Show Paperwork.')
    _reset(pg)
    # a page kept at its normal size that no longer fits is never shrunk on
    # its own: its pages print apart, and the note says so
    every = [f'{k}:s{ids[t]}' for t in ('T1', 'T2', 'T3') for k in ALL12]
    before = _plan(pg)
    pg.evaluate("(units) => { window.app.project.binder = { pages: { moves: [], removed: [],"
                " combined: [{ id: 'c1', units, shrink: false }] } }; }", every)
    assert _plan(pg) == before
    assert pg.evaluate(note) == ('One combined page no longer fits on one page, so its pages print apart.'
                                 ' Change it in View > Show Paperwork.')
    _reset(pg)


def test_saved_with_the_show_and_reopened(page):
    pg, ids, server = page
    _reset(pg)
    T1, T2 = ids['T1'], ids['T2']
    r = _combine(pg, [f'data-wiring:s{T1}', f'data-wiring:s{T2}', f'power:s{T2}'])
    assert r['ok'], r
    edited = _plan(pg)
    pg.evaluate("() => window.app._binderPushQueue")
    stored = pg.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.binder.pages)")
    assert stored['combined'] == pg.evaluate("() => window.app.getBinderPageEdits().combined")
    assert stored['combined'] == [{'id': 'c1', 'units': [f'data-wiring:s{T1}', f'power:s{T2}', f'data-wiring:s{T2}'],
                                   'shrink': False}], stored
    open_app(pg)
    pg.evaluate("() => window.app.refreshPortAssignment()")
    assert pg.evaluate("() => window.app.getBinderPageEdits()") == stored
    assert _plan(pg) == edited
    _reset(pg)


def test_a_single_screens_binder_prints_its_sheets_on_their_own(page):
    pg, ids, _ = page
    _reset(pg)
    T1, T2 = ids['T1'], ids['T2']
    _combine(pg, [f'power:s{T1}', f'power:s{T2}'])
    names = pg.evaluate("""(id) => { const app = window.app;
        const opts = { ...app.binderPageOptions(), scope: { kind: 'screen', layerId: String(id) },
                       cover: false, pull: false, hardware: false, fiber: false, network: false };
        return app.renderBinderPages(opts, { bitmaps: false }).map(p => p.name); }""", T1)
    assert 'TOWER 1 - Power - Front View' in names, names
    assert not [n for n in names if 'TOWER 2' in n], names
    _reset(pg)


# the key that adds a page to the pick: Cmd on a Mac, Ctrl elsewhere
MOD = 'Meta' if sys.platform == 'darwin' else 'Control'


def _busy_done(pg):
    pg.wait_for_function("() => { const m = document.getElementById('paperwork-modal');"
                         " return m && m.dataset.busy === '0'; }", timeout=60000)


def test_the_panel_picks_combines_offers_to_shrink_and_splits(page):
    pg, ids, _ = page
    _reset(pg)
    T1, T2, T3 = ids['T1'], ids['T2'], ids['T3']
    pg.evaluate("() => window.app.handleMenuAction('show-paperwork')")
    pg.wait_for_selector('#paperwork-modal', state='visible')
    _busy_done(pg)
    pg.click('#paperwork-view-all')
    _busy_done(pg)
    assert pg.evaluate(IDLE, '#paperwork-combine') and pg.evaluate(IDLE, '#paperwork-split')
    unit = lambda u: f'#paperwork-grid .paperwork-unit[data-unit="{u}"]'
    # a click picks one page; Ctrl-click adds one; Shift-click a run
    pg.click(unit(f'power:s{T1}') + ' figcaption')
    assert pg.eval_on_selector_all('.paperwork-picked', 'els => els.map(e => e.dataset.unit)') == [f'power:s{T1}']
    assert pg.evaluate(IDLE, '#paperwork-combine')
    pg.click(unit(f'power:s{T3}') + ' figcaption', modifiers=[MOD])
    assert not pg.evaluate(IDLE, '#paperwork-combine')
    pg.click(unit(f'power:s{T2}') + ' figcaption', modifiers=[MOD])
    picked = pg.eval_on_selector_all('.paperwork-picked', 'els => els.map(e => e.dataset.unit)')
    assert sorted(picked) == sorted([f'power:s{T1}', f'power:s{T2}', f'power:s{T3}']), picked
    pg.click('#paperwork-combine')
    assert _last_action(pg) == 'Combine Binder Pages'
    key = pg.evaluate("() => 'combined:' + window.app.getBinderPageEdits().combined[0].id")
    # one page, its sheets listed under it, picked
    assert pg.locator(unit(key)).count() == 1
    assert pg.locator(f'{unit(key)} .paperwork-sheets li').all_text_contents() == [
        f'TOWER {n} - Power - Front View' for n in (1, 2, 3)]
    assert pg.text_content(f'{unit(key)} figcaption b') == '2.1'
    assert not pg.evaluate(IDLE, '#paperwork-split')
    _busy_done(pg)
    # a double-click shows it large
    pg.dblclick(unit(key) + ' img')
    assert pg.is_visible('#paperwork-big')
    pg.click('#paperwork-big')
    # Split puts the pages back
    pg.click('#paperwork-split')
    assert _last_action(pg) == 'Split Binder Page'
    assert pg.locator(unit(key)).count() == 0
    assert pg.locator(unit(f'power:s{T2}')).count() == 1
    _busy_done(pg)
    # every sheet of the three towers, Shift-clicked: too many at their
    # normal size - the offer, then Shrink to fit
    pg.click(unit(f'power:s{T1}') + ' figcaption')
    pg.click(unit(f'data-wiring:s{T3}') + ' figcaption', modifiers=['Shift'])
    assert len(pg.eval_on_selector_all('.paperwork-picked', 'els => els')) == 12
    n = pg.evaluate("() => window.app.historyIndex")
    pg.click('#paperwork-combine')
    assert pg.is_visible('#paperwork-ask')
    assert pg.text_content('#paperwork-ask-text') == 'These 12 pages do not fit on one page at their normal size.'
    assert pg.evaluate("() => window.app.historyIndex") == n
    pg.click('#paperwork-ask-cancel')
    assert not pg.is_visible('#paperwork-ask')
    pg.click('#paperwork-combine')
    pg.click('#paperwork-shrink')
    assert not pg.is_visible('#paperwork-ask')
    assert _last_action(pg) == 'Combine Binder Pages'
    key = pg.evaluate("() => 'combined:' + window.app.getBinderPageEdits().combined[0].id")
    assert pg.locator(f'{unit(key)} .paperwork-sheets li').count() == 12
    _busy_done(pg)
    # Reset page order splits it
    pg.click('#paperwork-reset')
    assert pg.locator(unit(key)).count() == 0
    _busy_done(pg)
    pg.click('#paperwork-close')
    assert pg.popups == [], pg.popups
    assert pg.errors == [], pg.errors
    _reset(pg)


IDLE = "(id) => document.querySelector(id).classList.contains('paperwork-idle')"
BLANK_SRC = 'data:image/gif;base64,'


def test_the_right_click_menu_combines_and_splits(page):
    """A right-click in Show Paperwork: Combine with the count and Split, a
    page not picked picked first, a row that does not apply disabled with
    its reason; Esc or a click away closes only the menu. A combined page
    shows its picture at once, with "Combined: 3 pages" on its tile. A top
    button that does not apply says why when clicked."""
    pg, ids, _ = page
    _reset(pg)
    T1, T2, T3 = ids['T1'], ids['T2'], ids['T3']
    unit = lambda u: f'#paperwork-grid .paperwork-unit[data-unit="{u}"]'
    rows = "() => [...document.querySelectorAll('#paperwork-ctx [data-pw-act]')].map(r => [r.dataset.pwAct, r.firstChild.textContent, r.classList.contains('menu-disabled'), (r.querySelector('.paperwork-ctx-why') || {}).textContent || ''])"
    pg.evaluate("() => window.app.handleMenuAction('show-paperwork')")
    pg.wait_for_selector('#paperwork-modal', state='visible')
    _busy_done(pg)
    pg.click('#paperwork-view-all')
    _busy_done(pg)
    # a top button that does not apply says why, and nothing changes
    assert pg.evaluate(IDLE, '#paperwork-combine') and pg.evaluate(IDLE, '#paperwork-split')
    n = pg.evaluate("() => window.app.historyIndex")
    pg.click('#paperwork-combine')
    assert pg.text_content('#paperwork-note').startswith('Pick two or more pages to combine'), pg.text_content('#paperwork-note')
    pg.click('#paperwork-split')
    assert pg.text_content('#paperwork-note') == 'Pick a combined page to split it.'
    assert pg.evaluate("() => window.app.historyIndex") == n
    # a right-click on a page not picked picks it: Combine wants two
    pg.click(unit(f'power:s{T1}') + ' figcaption', button='right')
    assert pg.eval_on_selector_all('.paperwork-picked', 'els => els.map(e => e.dataset.unit)') == [f'power:s{T1}']
    got = pg.evaluate(rows)
    assert got[0][:3] == ['combine', 'Combine', True] and got[0][3].startswith('Pick two or more pages'), got
    assert got[1] == ['split', 'Split', True, 'Pick a combined page to split it.'], got
    # a pick on a disabled row does nothing; Esc closes the menu, not the panel
    pg.click('#paperwork-ctx [data-pw-act="combine"]')
    assert pg.is_visible('#paperwork-ctx')
    pg.keyboard.press('Escape')
    assert pg.locator('#paperwork-ctx').count() == 0 and pg.is_visible('#paperwork-modal')
    # two more picked; a right-click on one of them keeps the pick
    pg.click(unit(f'power:s{T2}') + ' figcaption', modifiers=[MOD])
    pg.click(unit(f'power:s{T3}') + ' figcaption', modifiers=[MOD])
    pg.click(unit(f'power:s{T2}') + ' figcaption', button='right')
    assert len(pg.eval_on_selector_all('.paperwork-picked', 'els => els')) == 3
    assert pg.evaluate(rows)[0][:3] == ['combine', 'Combine 3 pages', False]
    # a click away closes the menu and picks nothing
    pg.mouse.click(5, 5)
    assert pg.locator('#paperwork-ctx').count() == 0 and pg.is_visible('#paperwork-modal')
    assert len(pg.eval_on_selector_all('.paperwork-picked', 'els => els')) == 3
    pg.click(unit(f'power:s{T2}') + ' figcaption', button='right')
    pg.click('#paperwork-ctx [data-pw-act="combine"]')
    assert _last_action(pg) == 'Combine Binder Pages'
    key = pg.evaluate("() => 'combined:' + window.app.getBinderPageEdits().combined[0].id")
    # its picture at once, its note, its old pages gone
    src = pg.get_attribute(unit(key) + ' img', 'src')
    assert src and not src.startswith(BLANK_SRC), src[:40]
    assert pg.text_content(unit(key) + ' .paperwork-combined-note') == 'Combined: 3 pages'
    assert pg.locator(unit(f'power:s{T2}')).count() == 0
    # its own right-click: Split
    pg.click(unit(key) + ' figcaption', button='right')
    got = pg.evaluate(rows)
    assert got[1][:3] == ['split', 'Split', False], got
    pg.click('#paperwork-ctx [data-pw-act="split"]')
    assert _last_action(pg) == 'Split Binder Page'
    assert pg.locator(unit(key)).count() == 0
    _busy_done(pg)
    pg.click('#paperwork-close')
    assert pg.errors == [], pg.errors
    _reset(pg)



SIMPLE_JS = """(on) => {
    const tick = (id, v) => { const el = document.getElementById(id); if (el) el.checked = v; };
    tick('export-binder-mode-simple', on); tick('export-binder-mode-full', !on);
    return window.app.binderPageOptions().mode;
}"""


def test_a_simple_binder_combines_too(page):
    """Simple binders combine the same way (owner, 2026-12-26: "simple needs
    to support combine since it is most useful with it"): the towers' Power
    maps on one page, never turned, each drawing whole in its cell; the
    export one page; Split puts them back; the pages survive a switch to
    Full and back."""
    pg, ids, _ = page
    _reset(pg)
    T1, T2, T3 = ids['T1'], ids['T2'], ids['T3']
    assert pg.evaluate(SIMPLE_JS, True) == 'simple'
    try:
        before = _plan(pg)
        r = _combine(pg, [f'power:s{T1}', f'power:s{T2}', f'power:s{T3}'])
        assert r['ok'] and not r['shrunk'], r
        plan = _plan(pg)
        joined = next(p for p in plan if p['kind'] == 'combined')
        assert joined['members'] == [f'power:s{T1}', f'power:s{T2}', f'power:s{T3}']
        assert joined['sheetTitle'] == 'TOWER 1, TOWER 2, TOWER 3 · POWER · FRONT VIEW'
        assert len(plan) == len(before) - 2
        out = pg.evaluate(WALLS_JS, plan.index(joined))
        assert len(out['walls']) == 3 and len({(round(w[1], 1), round(w[2], 1)) for w in out['walls']}) == 1, out['walls']
        # a landscape page, as the set's sheet is
        assert out['size'][0] > out['size'][1], out['size']
        names = pg.evaluate("() => { const a = window.app; return a.renderBinderPages(a.binderPageOptions(), { bitmaps: false }).map(p => p.name); }")
        assert names == [p['title'] for p in plan]
        # a switch to Full keeps the page, and back
        pg.evaluate(SIMPLE_JS, False)
        assert any(p['kind'] == 'combined' for p in _plan(pg))
        pg.evaluate(SIMPLE_JS, True)
        assert _plan(pg) == plan
        assert pg.evaluate("(k) => window.app.splitBinderPages([k]).ok", r['key'])
        assert sorted(_units(_plan(pg))) == sorted(_units(before))
        assert pg.errors == [], pg.errors
    finally:
        pg.evaluate(SIMPLE_JS, False)
        _reset(pg)


def test_a_deleted_screen_drops_out_of_its_combined_page(page):
    """Last: it deletes screens."""
    pg, ids, _ = page
    _reset(pg)
    T1, T2, T3 = ids['T1'], ids['T2'], ids['T3']
    r = _combine(pg, [f'power:s{T1}', f'power:s{T2}', f'power:s{T3}'])
    assert r['ok'], r
    delete = replaces_show("""async (id) => {
        const app = window.app;
        await fetch(`/api/layer/${id}`, {method: 'DELETE'});
        app.project = await fetch('/api/project').then(r => r.json());
        app.dedupeProjectLayers('binder_combine_gone');
        await app.refreshPortAssignment();
    }""")
    pg.evaluate(delete, T3)
    plan = _plan(pg)
    joined = next(p for p in plan if p['kind'] == 'combined')
    assert joined['members'] == [f'power:s{T1}', f'power:s{T2}']
    assert joined['sheetTitle'] == 'TOWER 1, TOWER 2 · POWER · FRONT VIEW'
    _contiguous(plan)
    pg.evaluate(delete, T2)
    plan = _plan(pg)
    assert not [p for p in plan if p['kind'] == 'combined']
    assert f'power:s{T1}' in _units(plan)
    _contiguous(plan)
    pages = pg.evaluate("() => { const a = window.app; return a.renderBinderPages(a.binderPageOptions(), { bitmaps: false }).map(p => p.name); }")
    assert pages == [p['title'] for p in plan]
    assert pg.errors == [], pg.errors

# ---- a real show (git-ignored; skipped where it is not there) ----------------

LIVE_SHOW = private_fixture('live-show-n.json', 'LRD_LIVE_SHOW_N_JSON')
SHOTS = os.environ.get('LRD_COMBINE_SHOTS')

LIVE_LOAD_JS = replaces_show("""async (project) => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    await j('PUT', '/api/project', project);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('binder_combine_live');
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    if (app.project.binder) delete app.project.binder.pages;
    app.resetHistory('Binder Combine Live');
}""")

# The export as the owner had it: Simple, rear view, both sides, no cover,
# FACTS on, no pull sheets, Header/Footer and Wiring on; the sheet given.
LIVE_OPTS_JS = """(sheet) => {
    const app = window.app;
    const tick = (id, on) => { const el = document.getElementById(id); if (el) el.checked = on; };
    // (as the Export window does when it opens, before anything is changed in it)
    app.seedBinderChoicesIfNew();
    tick('export-binder-mode-simple', true); tick('export-binder-mode-full', false);
    tick('export-binder-side-power', false); tick('export-binder-side-data', false); tick('export-binder-side-both', true);
    tick('export-binder-cover', false); tick('export-binder-facts', true); tick('export-binder-pull', false);
    tick('export-binder-rigging', true); tick('export-binder-wiring', true);
    app.setBinderSheet(sheet);
    app.setBinderField('view', 'rear');
    const towers = app.project.layers.filter(l => (l.type || 'screen') === 'screen' && l.columns === 3 && l.rows === 2)
        .sort((a, b) => a.offset_x - b.offset_x).map(l => l.id);
    return { mode: app.binderPageOptions().mode, towers };
}"""

SHOT_JS = """(key) => {
    const app = window.app;
    const opts = app.binderPageOptions();
    const plan = app.planBinder(opts);
    const i = plan.findIndex(p => p.unit === key);
    const out = app.renderBinderPage(opts, i);
    const c = out.canvas, w = Math.min(1700, c.width);
    const small = document.createElement('canvas');
    small.width = w; small.height = Math.round(c.height * w / c.width);
    small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    return { png: small.toDataURL('image/png'), title: plan[i].sheetTitle, k: plan[i].combined.k,
             cols: plan[i].combined.cols, rows: plan[i].combined.rows, n: plan.length };
}"""

PDF_JS = """async () => {
    const app = window.app;
    const opts = app.binderPageOptions();
    const pages = app.renderBinderPages(opts, { bitmaps: false });
    const r = await fetch('/api/export/pdf-from-pages', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_name: 'combine', pages: pages.map(p => ({ name: p.name, width: p.width, height: p.height,
            page_size: p.page_size, ops: p.ops, images: p.images })) }) });
    const b = new Uint8Array(await (await r.blob()).arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return { ok: r.ok, names: pages.map(p => p.name), pdf: btoa(s) };
}"""


@pytest.mark.parametrize('sheet', ['letter', 'tabloid'])
def test_a_real_show_combines_in_a_simple_binder(page, sheet):
    """The owner's show, Simple, rear view: the three left towers' Power
    on one page, all twelve tower maps (shrunk where they must be), the PDF
    page count, and Split."""
    if private_fixture_missing(LIVE_SHOW):
        pytest.skip(private_fixture_missing(LIVE_SHOW))
    import base64
    import io
    import json
    pg, _, _ = page
    pg.evaluate(LIVE_LOAD_JS, json.load(open(LIVE_SHOW, encoding='utf-8')))
    info = pg.evaluate(LIVE_OPTS_JS, sheet)
    assert info['mode'] == 'simple' and len(info['towers']) == 6, info
    t = info['towers']
    before = _plan(pg)
    shots = {}

    def shot(name, key):
        out = pg.evaluate(SHOT_JS, key)
        if SHOTS:
            os.makedirs(SHOTS, exist_ok=True)
            with open(os.path.join(SHOTS, f'{sheet}-{name}.png'), 'wb') as f:
                f.write(base64.b64decode(out.pop('png').split(',', 1)[1]))
        else:
            out.pop('png')
        shots[name] = out
        return out

    r = _combine(pg, [f'power:s{i}' for i in t[:3]])
    assert r['ok'] and not r['shrunk'], r
    shot('three-left-towers-power', r['key'])
    plan = _plan(pg)
    assert len(plan) == len(before) - 2
    _contiguous(plan)
    # the PDF: one page per plan page, the combined one once
    out = pg.evaluate(PDF_JS)
    assert out['ok'] and out['names'] == [p['title'] for p in plan], out['names']
    from pypdf import PdfReader
    assert len(PdfReader(io.BytesIO(base64.b64decode(out['pdf']))).pages) == len(plan)
    # Split: its pages back on pages of their own, together where it stood
    assert pg.evaluate("(k) => window.app.splitBinderPages([k]).ok", r['key'])
    split = _units(_plan(pg))
    assert sorted(split) == sorted(_units(before)), split
    at = sorted(split.index(f'power:s{i}') for i in t[:3])
    assert at[2] - at[0] == 2, split
    pg.evaluate("() => window.app.undo()")
    pg.evaluate("() => window.app.undo()")
    assert _plan(pg) == before
    # all six towers' Power, one tower's Power and Data, a mix with a
    # Header/Footer sheet
    r = _combine(pg, [f'power:s{i}' for i in t])
    if not r['ok']:
        r = _combine(pg, [f'power:s{i}' for i in t], shrink=True)
    assert r['ok'], r
    shot('six-towers-power', r['key'])
    pg.evaluate("() => window.app.undo()")
    r = _combine(pg, [f'power:s{t[0]}', f'data:s{t[0]}'])
    assert r['ok'], r
    shot('one-tower-power-data', r['key'])
    pg.evaluate("() => window.app.undo()")
    rig = next(p['unit'] for p in before if p['kind'] == 'rigging')
    r = _combine(pg, [rig, f'power:s{t[3]}', f'data:s{t[3]}'])
    if not r['ok']:
        r = _combine(pg, [rig, f'power:s{t[3]}', f'data:s{t[3]}'], shrink=True)
    assert r['ok'], r
    shot('header-footer-mix', r['key'])
    pg.evaluate("() => window.app.undo()")
    # all twelve tower maps
    keys = [f'{k}:s{i}' for i in t for k in ('power', 'data')]
    r = _combine(pg, keys)
    if not r['ok']:
        assert r['offer'], r
        r = _combine(pg, keys, shrink=True)
    assert r['ok'], r
    shot('twelve-tower-sheets', r['key'])
    out = pg.evaluate(PDF_JS)
    assert len(PdfReader(io.BytesIO(base64.b64decode(out['pdf']))).pages) == len(_plan(pg))
    print(json.dumps(shots))
    assert pg.errors == [], pg.errors
    _reset(pg)


def test_a_real_show_combines_through_the_panel(page):
    """The owner's show on Letter, Simple, rear view, by real clicks in
    Show Paperwork's Whole binder: the button, the right-click menu, a
    refusal, Shrink to fit, Split, save and reopen, Full and back to
    Simple, and the exported PDF."""
    if private_fixture_missing(LIVE_SHOW):
        pytest.skip(private_fixture_missing(LIVE_SHOW))
    import base64
    import io
    import json
    from pypdf import PdfReader
    pg, _, server = page
    pg.evaluate(LIVE_LOAD_JS, json.load(open(LIVE_SHOW, encoding='utf-8')))
    t = pg.evaluate(LIVE_OPTS_JS, 'letter')['towers']
    before = _plan(pg)
    unit = lambda u: f'#paperwork-grid .paperwork-unit[data-unit="{u}"]'
    picked = lambda: pg.eval_on_selector_all('.paperwork-picked', 'els => els.map(e => e.dataset.unit)')
    facts = {}

    def open_panel():
        pg.evaluate("() => window.app.handleMenuAction('show-paperwork')")
        pg.wait_for_selector('#paperwork-modal', state='visible')
        _busy_done(pg)
        pg.click('#paperwork-view-all')
        _busy_done(pg)

    def pick(units):
        pg.click(unit(units[0]) + ' figcaption')
        for u in units[1:]:
            pg.click(unit(u) + ' figcaption', modifiers=[MOD])
        assert sorted(picked()) == sorted(units), picked()

    def combined_key():
        return pg.evaluate("() => { const c = window.app.getBinderPageEdits().combined || []; return c.length ? 'combined:' + c[c.length - 1].id : null; }")

    open_panel()
    # the button: the three left towers' Power
    pick([f'power:s{i}' for i in t[:3]])
    pg.click('#paperwork-combine')
    assert _last_action(pg) == 'Combine Binder Pages'
    key = combined_key()
    assert pg.text_content(unit(key) + ' .paperwork-combined-note') == 'Combined: 3 pages'
    src = pg.get_attribute(unit(key) + ' img', 'src')
    assert src and not src.startswith(BLANK_SRC)
    for i in t[:3]:
        assert pg.locator(unit(f'power:s{i}')).count() == 0
    _busy_done(pg)
    # the menu: one tower's Power and Data
    pick([f'power:s{t[3]}', f'data:s{t[3]}'])
    pg.click(unit(f'data:s{t[3]}') + ' figcaption', button='right')
    assert pg.text_content('#paperwork-ctx [data-pw-act="combine"]') == 'Combine 2 pages'
    pg.click('#paperwork-ctx [data-pw-act="combine"]')
    key2 = combined_key()
    assert key2 != key and pg.text_content(unit(key2) + ' .paperwork-combined-note') == 'Combined: 2 pages'
    _busy_done(pg)
    # a refusal: a table page and one drawing - said where he looks
    table = next(p['unit'] for p in before if p['kind'] not in ('power', 'data', 'wiring', 'rigging'))
    facts['table'] = table.split(':')[0]
    pick([table, f'power:s{t[4]}'])
    n = pg.evaluate("() => window.app.historyIndex")
    pg.click('#paperwork-combine')
    note = pg.text_content('#paperwork-note')
    assert note.startswith('Left out') and note.endswith('Pick two or more drawings to combine.'), note
    assert pg.evaluate("() => window.app.historyIndex") == n
    # every drawing of the last two towers: Shrink to fit where they need it
    rest = [p['unit'] for p in before if any(p['unit'].endswith(f':s{i}') for i in t[4:])
            and p['kind'] in ('power', 'data', 'wiring')]
    assert any('wiring' in u for u in rest), rest
    pick(rest)
    pg.click('#paperwork-combine')
    facts['offered'] = pg.is_visible('#paperwork-ask')
    if facts['offered']:
        assert pg.text_content('#paperwork-ask-text').endswith('do not fit on one page at their normal size.')
        pg.click('#paperwork-shrink')
    key3 = combined_key()
    assert key3 not in (key, key2), key3
    facts['rest'] = pg.text_content(unit(key3) + ' .paperwork-combined-note')
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        png = pg.evaluate(SHOT_JS, key3)['png']
        with open(os.path.join(SHOTS, 'letter-two-towers-every-drawing-shrunk.png'), 'wb') as f:
            f.write(base64.b64decode(png.split(',', 1)[1]))
    _busy_done(pg)
    combined = _plan(pg)
    # the PDF: a page for each page planned
    out = pg.evaluate(PDF_JS)
    pages = PdfReader(io.BytesIO(base64.b64decode(out['pdf']))).pages
    assert len(pages) == len(combined) == len(before) - 2 - 1 - (len(rest) - 1), (len(pages), len(combined), len(before))
    assert out['names'] == [p['title'] for p in combined]
    facts['pdf'] = len(pages)
    # Split by the menu
    pg.click(unit(key2) + ' figcaption', button='right')
    pg.click('#paperwork-ctx [data-pw-act="split"]')
    assert _last_action(pg) == 'Split Binder Page'
    assert pg.locator(unit(key2)).count() == 0 and pg.locator(unit(f'data:s{t[3]}')).count() == 1
    _busy_done(pg)
    pg.click('#paperwork-close')
    kept = _plan(pg)
    # saved with the show and reopened
    pg.evaluate("() => window.app._binderPushQueue")
    open_app(pg)
    pg.evaluate("() => window.app.refreshPortAssignment()")
    pg.evaluate(LIVE_OPTS_JS, 'letter')
    assert _plan(pg) == kept
    # Full and back to Simple: nothing saved changes
    stored = pg.evaluate("() => window.app.getBinderPageEdits()")
    pg.evaluate(SIMPLE_JS, False)
    full = _plan(pg)
    facts['full'] = [p['sheetTitle'] for p in full if p['kind'] == 'combined']
    assert pg.evaluate("() => window.app.getBinderPageEdits()") == stored
    pg.evaluate(SIMPLE_JS, True)
    assert _plan(pg) == kept
    print('PANEL FACTS', json.dumps(facts))
    assert pg.errors == [], pg.errors
    _reset(pg)


# The socket notes a page's wiring drawings print, each drawing's blocks
# with their notes' boxes, while the plan's page at `index` is painted.
NOTES_JS = """(i) => {
    const app = window.app;
    const drawn = [];
    app._bwDrawHalf = function (book, target, P) {
        const out = Object.getPrototypeOf(this)._bwDrawHalf.call(this, book, target, P);
        const halves = (book.log && book.log.wiring && book.log.wiring.halves) || [];
        const h = halves[halves.length - 1];
        if (h) drawn.push({ sheet: book.page && book.page.sheetTitle, blocks: (h.blocks || []).map(b => ({
            title: b.title, notes: (b.sockets || []).filter(s => s.noteBox).map(s => ({ n: s.n, note: s.note, box: s.noteBox })) })) });
        return out;
    };
    try { app.renderBinderPage(app.binderPageOptions(), i); return drawn; }
    finally { delete app._bwDrawHalf; }
}"""


def _notes_overlap(drawn):
    """Every pair of socket notes in one block whose boxes overlap."""
    bad = []
    for d in drawn:
        for b in d['blocks']:
            ns = b['notes']
            for i in range(len(ns)):
                for j in range(i + 1, len(ns)):
                    a, c = ns[i]['box'], ns[j]['box']
                    if (min(a['x'] + a['w'], c['x'] + c['w']) - max(a['x'], c['x']) > 0.5
                            and min(a['y'] + a['h'], c['y'] + c['h']) - max(a['y'], c['y']) > 0.5):
                        bad.append((d['sheet'], b['title'], ns[i]['n'], ns[i]['note'], ns[j]['n'], ns[j]['note']))
    return bad


def test_a_wiring_drawings_socket_notes_never_overlap(page):
    """The owner's show on Letter, Simple, rear view: the gray names over
    a breakout box's sockets (the screen each socket feeds) never print on
    top of each other - on each tower's wiring page of its own, and with
    every drawing of the last two towers on one page, shrunk to fit."""
    if private_fixture_missing(LIVE_SHOW):
        pytest.skip(private_fixture_missing(LIVE_SHOW))
    import json
    pg, _, _ = page
    pg.evaluate(LIVE_LOAD_JS, json.load(open(LIVE_SHOW, encoding='utf-8')))
    t = pg.evaluate(LIVE_OPTS_JS, 'letter')['towers']
    plan = _plan(pg)
    wiring = [n for n, p in enumerate(plan) if p['kind'] == 'wiring' and any(p['unit'].endswith(f':s{i}') for i in t)]
    assert wiring, [p['unit'] for p in plan]
    bad, notes = [], 0
    for n in wiring:
        drawn = pg.evaluate(NOTES_JS, n)
        notes += sum(len(b['notes']) for d in drawn for b in d['blocks'])
        bad += _notes_overlap(drawn)
    assert notes, 'no socket notes were drawn'
    assert not bad, bad
    rest = [p['unit'] for p in plan if any(p['unit'].endswith(f':s{i}') for i in t[4:])
            and p['kind'] in ('power', 'data', 'wiring')]
    r = _combine(pg, rest, shrink=True)
    assert r['ok'], r
    plan = _plan(pg)
    drawn = pg.evaluate(NOTES_JS, next(n for n, p in enumerate(plan) if p['unit'] == r['key']))
    assert len(drawn) == 4 and sum(len(b['notes']) for d in drawn for b in d['blocks']), drawn
    assert not _notes_overlap(drawn), _notes_overlap(drawn)
    assert pg.errors == [], pg.errors
    _reset(pg)

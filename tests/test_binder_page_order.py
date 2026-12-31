"""The binder's page order, edited in View > Show Paperwork (owner,
2026-12-24: "I need a way to edit the binder before it is exported. As in
rearrange pages ... or remove pages that I think are not needed").

What this file pins:

* Every page has a UNIT that stays the same from one export to the next
  (app-binder.js _bUnitOf): a screen's sheet by its kind and its screen
  ("power:s<layer id>", "power-wiring:s<layer id>"), the overview, the
  facts, a pull or hardware sheet by its first subject. A page and the
  "(cont.)" pages that run on from it are one unit.
* A show with no page order of its own plans and exports as it always did.
* A move within a tab, a move across sections (a pull sheet ahead of the
  screens), a page removed and put back: the plan, the sheet numbers and
  the CONTENTS follow, each change is one undo step with a plain name, and
  Reset page order puts the set's own order back in one step.
* The order is saved with the show and comes back on a reload.
* A screen added later has its pages slot in among their neighbors; a
  screen deleted takes its pages with it and nothing breaks.
* The exported binder (the PDF route's pages) is in the edited order with
  the removed pages left out, and a single screen's binder follows the
  show's order and its removed pages too.
* The panel: This tab and Whole binder, an X takes a page out, Put back
  puts it in, a drag moves it, Reset page order, and a change paints again
  only the pictures whose number it changed (and the overview's CONTENTS).

Run:
    <venv python> scripts/run_tests.py --files tests/test_binder_page_order.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402
from test_binder import _contents_listed  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Three loose 4 x 3 walls, ALPHA, BRAVO and CHARLIE, each with circuits and
# a port on one H9: every screen prints POWER, POWER WIRING, DATA and DATA
# WIRING, then the pull sheet and the processor's sheet.
SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    await j('PUT', '/api/project', proj);
    const wall = {columns: 4, rows: 3, cabinet_width: 200, cabinet_height: 200,
                  powerVoltage: 208, powerAmperage: 12.5, panelWatts: 200,
                  powerFlowPattern: 'tl-h', powerOrganized: true, flowPattern: 'tl-h',
                  processorType: 'novastar-armor'};
    let x = 0;
    for (const name of ['ALPHA', 'BRAVO', 'CHARLIE']) {
        await j('POST', '/api/layer/add', {...wall, name, offset_x: x});
        x += 900;
    }
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    const p = await j('GET', '/api/project');
    app.project = p;
    app.dedupeProjectLayers('binder_page_order_seed');
    await app.refreshProcessors();
    for (const l of app.project.layers) {
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
                                     {layerId: String(l.id), cardId});
    }
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    window.canvasRenderer.render();
    app.resetHistory('Binder Page Order Seed');
    const id = (n) => app.project.layers.find(l => l.name === n).id;
    return { A: id('ALPHA'), B: id('BRAVO'), C: id('CHARLIE'), pid };
}""")

OPTS = {'sheet': 'tabloid', 'palette': 'colour', 'sides': {'power': True, 'data': True},
        'scope': {'kind': 'show'}, 'cover': True, 'facts': True, 'pull': True, 'hardware': True,
        'titleBlock': True}

PLAN_JS = """(o) => window.app.planBinder(o).map(p => ({ unit: p.unit, key: p.key, number: p.number,
                                                    title: p.title, sheetTitle: p.sheetTitle, kind: p.kind }))"""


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


def _plan(pg, opts=None):
    return pg.evaluate(PLAN_JS, opts or OPTS)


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
        app.resetHistory('Binder Page Order Reset');
    }""")


def _last_action(pg):
    return pg.evaluate("() => { const a = window.app; return a.history[a.historyIndex].action; }")


def _contiguous(plan):
    """The numbers run 1, 2, 3 in each series with no hole, in plan order."""
    seen = {}
    for p in plan:
        s, n = p['number'].split('.')
        assert int(n) == seen.get(s, 0) + 1, (p, plan)
        seen[s] = int(n)


def test_every_page_has_a_lasting_unit_and_an_old_show_is_unchanged(page):
    pg, ids, _ = page
    _reset(pg)
    plan = _plan(pg)
    A, B, C = ids['A'], ids['B'], ids['C']
    screens = [u for n in (A, B, C) for u in (f'power:s{n}', f'power-wiring:s{n}', f'data:s{n}', f'data-wiring:s{n}')]
    units = _units(plan)
    assert units[:2] == ['overview', 'facts'], units
    assert units[2:14] == screens, units
    assert units[14].startswith('pull:') and f"processor:{ids['pid']}" in units, units
    # every key unique, each page its unit's part
    assert len({p['key'] for p in plan}) == len(plan)
    assert all(p['key'].startswith(p['unit'] + '#') for p in plan)
    # no page order on the show: none worked out, the numbers as always
    assert pg.evaluate("(o) => window.app._binderDryBook(o).edit", OPTS) is None
    assert pg.evaluate("() => window.app.getBinderPageEdits()") == {'moves': [], 'removed': []}
    assert [p['number'] for p in plan[:14]] == ['1.1', '1.2'] + [f'2.{i}' for i in range(1, 13)], plan
    assert plan[14]['number'] == '3.1' and plan[-1]['number'].startswith('4.'), plan
    _contiguous(plan)
    # a broken entry reads as none
    pg.evaluate("() => { window.app.project.binder = { pages: { moves: 'x', removed: [1, null] } }; }")
    assert pg.evaluate("() => window.app.getBinderPageEdits()") == {'moves': [], 'removed': []}
    assert _plan(pg) == plan
    _reset(pg)


def test_a_move_within_a_tab_renumbers_and_undoes_in_one_step(page):
    pg, ids, _ = page
    _reset(pg)
    A, C = ids['A'], ids['C']
    before = _plan(pg)
    assert pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'power:s{C}', f'power:s{A}'])
    assert _last_action(pg) == 'Move Binder Page'
    plan = _plan(pg)
    units = _units(plan)
    assert units[2:4] == [f'power:s{C}', f'power:s{A}'], units
    # the numbers follow the order, no hole
    assert plan[2]['unit'] == f'power:s{C}' and plan[2]['number'] == '2.1'
    _contiguous(plan)
    # the same drop again changes nothing and takes no step
    n = pg.evaluate("() => window.app.historyIndex")
    assert not pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'power:s{C}', f'power:s{A}'])
    assert pg.evaluate("() => window.app.historyIndex") == n
    # one undo puts it back, a redo moves it again
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(300)
    assert _plan(pg) == before
    pg.evaluate("() => window.app.redo()")
    pg.wait_for_timeout(300)
    assert _plan(pg) == plan
    # dragged back to its own place, the show keeps no moves at all
    assert pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { after: a })",
                       [f'power:s{C}', f'data-wiring:s{ids["B"]}'])
    assert pg.evaluate("() => window.app.getBinderPageEdits().moves") == []
    assert _plan(pg) == before
    _reset(pg)


def test_a_move_across_sections_numbers_the_series_in_their_new_order(page):
    pg, ids, _ = page
    _reset(pg)
    A = ids['A']
    pull = next(p['unit'] for p in _plan(pg) if p['kind'] == 'pull')
    assert pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [pull, f'power:s{A}'])
    plan = _plan(pg)
    by = {p['unit']: p['number'] for p in plan}
    # overview 1, the pull sheet now 2, the screens 3, the hardware 4
    assert by['overview'] == '1.1' and by['facts'] == '1.2', by
    assert by[pull] == '2.1' and by[f'power:s{A}'] == '3.1', by
    assert by[f"processor:{ids['pid']}"] == '4.1', by
    _contiguous(plan)
    # the overview's CONTENTS lists the pages in, in the new order
    texts = pg.evaluate("(o) => window.app.renderBinderPage(o, 0).texts", OPTS)
    numbers = [p['number'] for p in plan]
    assert _contents_listed(texts, numbers) == [(p['number'], p['sheetTitle']) for p in plan]
    # and every sheet prints its number in its title block, in order
    for i in (2, 3):
        drawn = pg.evaluate("([o, i]) => window.app.renderBinderPage(o, i).texts", [OPTS, i])
        assert plan[i]['number'] in drawn, (plan[i], drawn[:20])
    _reset(pg)


def test_remove_and_put_back(page):
    pg, ids, _ = page
    _reset(pg)
    B = ids['B']
    before = _plan(pg)
    gone = f'data-wiring:s{B}'
    assert pg.evaluate("(k) => window.app.removeBinderPage(k)", gone)
    assert _last_action(pg) == 'Remove Binder Page'
    plan = _plan(pg)
    assert gone not in _units(plan) and len(plan) == len(before) - 1
    _contiguous(plan)
    texts = pg.evaluate("(o) => window.app.renderBinderPage(o, 0).texts", OPTS)
    title = next(p['sheetTitle'] for p in before if p['unit'] == gone)
    listed = _contents_listed(texts, [p['number'] for p in plan])
    assert title not in [t for _, t in listed] and len(listed) == len(plan)
    # the panel's whole list still has it, marked
    every = pg.evaluate("(o) => window.app.planBinderPages(o).all.filter(p => p.removed).map(p => p.unit)", OPTS)
    assert every == [gone]
    # removing it again does nothing
    assert not pg.evaluate("(k) => window.app.removeBinderPage(k)", gone)
    assert pg.evaluate("(k) => window.app.putBackBinderPage(k)", gone)
    assert _last_action(pg) == 'Put Back Binder Page'
    assert _plan(pg) == before
    _reset(pg)


def test_reset_puts_the_set_back_in_one_step(page):
    pg, ids, _ = page
    _reset(pg)
    A, C = ids['A'], ids['C']
    before = _plan(pg)
    pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'data:s{C}', f'power:s{A}'])
    pg.evaluate("() => window.app.removeBinderPage('facts')")
    edited = _plan(pg)
    assert edited != before
    assert pg.evaluate("() => window.app.resetBinderPageOrder()")
    assert _last_action(pg) == 'Reset Binder Page Order'
    assert _plan(pg) == before
    assert 'pages' not in (pg.evaluate("() => window.app.project.binder") or {})
    # nothing left to reset: no step
    n = pg.evaluate("() => window.app.historyIndex")
    assert not pg.evaluate("() => window.app.resetBinderPageOrder()")
    assert pg.evaluate("() => window.app.historyIndex") == n
    # one undo brings the whole order back
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(300)
    assert _plan(pg) == edited
    _reset(pg)


def test_pages_that_run_on_move_and_come_out_as_one(page):
    """A sheet's "(cont.)" pages are of its unit: keyed unit#1, unit#2, moved
    and removed together; the same subject further on is told apart."""
    pg, _, _ = page
    out = pg.evaluate("""() => {
        const app = window.app;
        const book = { pages: [], edit: null };
        const add = (spec) => {
            const page = { index: book.pages.length, number: String(book.pages.length + 1), ...spec };
            app._bKeyPage(book, page, spec);
            book.pages.push(page);
            return page;
        };
        add({ kind: 'overview', title: 'Overview' });
        add({ kind: 'power', title: 'A - Power', layerId: 7 });
        add({ kind: 'power', title: 'A - Power (cont.)', layerId: 7 });
        add({ kind: 'wiring', title: 'A - Power Wiring', layerId: 7, sides: { power: true, data: false } });
        add({ kind: 'power', title: 'B - Power', layerId: 8, groupId: 'g', layerIds: [8, 9] });
        add({ kind: 'pull', title: 'Pull - X', unit: 'pull:X' });
        add({ kind: 'pull', title: 'Pull - X (cont.), Y', unit: 'pull:X' });
        add({ kind: 'distro', title: 'Distro - D1', unit: 'distro:d1' });
        add({ kind: 'pull', title: 'Pull - X again', unit: 'pull:X' });
        const keys = book.pages.map(p => p.pageKey);
        const nat = book.pages.map(p => ({ unitKey: p.unitKey, pageKey: p.pageKey, kind: p.kind, view: null }));
        const moved = app._bPageEdit(nat, { moves: [{ key: 'power:s7', after: 'power:gg' }], removed: ['pull:X'] });
        const order = [...moved.pages.entries()].filter(([, e]) => !e.removed)
            .sort((a, b) => a[1].at - b[1].at).map(([k, e]) => [k, e.number]);
        return { keys, order, sections: moved.sections };
    }""")
    assert out['keys'] == ['overview#1', 'power:s7#1', 'power:s7#2', 'power-wiring:s7#1', 'power:gg#1',
                           'pull:X#1', 'pull:X#2', 'distro:d1#1', 'pull:X~2#1'], out
    # A's map and its "(cont.)" page move together, after B's; the pull
    # sheet and its "(cont.)" page come out together
    assert out['order'] == [['overview#1', '1.1'], ['power-wiring:s7#1', '2.1'], ['power:gg#1', '2.2'],
                            ['power:s7#1', '2.3'], ['power:s7#2', '2.4'], ['distro:d1#1', '3.1'],
                            ['pull:X~2#1', '4.1']], out
    assert out['sections'] is False


def test_simple_sheets_follow_the_same_order(page):
    """Full and Simple name a screen's sheets alike: a page removed or moved
    in one is removed or moved in the other."""
    pg, ids, _ = page
    _reset(pg)
    A, B = ids['A'], ids['B']
    simple = {**OPTS, 'mode': 'simple', 'wiring': True, 'simpleMaps': True}
    before = _units(_plan(pg, simple))
    assert f'power:s{A}' in before and f'power-wiring:s{A}' in before, before
    pg.evaluate("(k) => window.app.removeBinderPage(k)", f'power-wiring:s{A}')
    pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'power:s{B}', f'power:s{A}'])
    after = _units(_plan(pg, simple))
    assert f'power-wiring:s{A}' not in after, after
    assert after.index(f'power:s{B}') < after.index(f'power:s{A}'), after
    _contiguous(_plan(pg, simple))
    _reset(pg)


def test_the_order_is_saved_with_the_show_and_reopens(page):
    pg, ids, server = page
    _reset(pg)
    A, B = ids['A'], ids['B']
    pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'power:s{B}', f'power:s{A}'])
    pg.evaluate("(k) => window.app.removeBinderPage(k)", f'data:s{A}')
    edited = _plan(pg)
    pg.evaluate("() => window.app._binderPushQueue")
    stored = pg.evaluate("() => fetch('/api/project').then(r => r.json()).then(p => p.binder.pages)")
    assert stored == {'moves': [{'key': f'power:s{B}', 'before': f'power:s{A}'}], 'removed': [f'data:s{A}']}
    open_app(pg)
    pg.evaluate("() => window.app._hardwareReady()")
    assert pg.evaluate("() => window.app.getBinderPageEdits()") == stored
    assert _plan(pg) == edited
    _reset(pg)


# The hardware's own read, held back on the next load until `letHardwareIn()`.
HOLD_HARDWARE_JS = """if (sessionStorage.getItem('holdHardware')) {
    const real = window.fetch, held = new Promise(go => { window.letHardwareIn = go; });
    window.fetch = async (url, init) => {
        if (String(url) === '/api/processors' && !(init && init.method && init.method !== 'GET')) {
            window.hardwareAsked = (window.hardwareAsked || 0) + 1;
            await held;
        }
        return real(url, init);
    };
}"""


@pytest.mark.parametrize('what', ['binder', 'show-paperwork', 'pull-sheet'])
def test_paper_made_as_a_show_opens_waits_for_its_hardware(page, what):
    """The processors come in a read of their own after the show. Paper made
    before it landed left the processor's page out, and said nothing."""
    pg, _, server = page
    _reset(pg)
    whole = [p['title'] for p in _plan(pg)]
    # (a window of its own: this module counts the ones that open in its own)
    context = pg.context.browser.new_context(viewport={'width': 1600, 'height': 950})
    try:
        late = context.new_page()
        late.add_init_script("try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
        late.add_init_script(HOLD_HARDWARE_JS)
        late.goto(server)
        late.evaluate("() => sessionStorage.setItem('holdHardware', '1')")
        open_app(late)
        late.wait_for_function("() => window.hardwareAsked > 0")
        assert late.evaluate("() => (window.app._processorsResolved || []).length") == 0
        late.evaluate("""(what) => {
            const app = window.app, real = window.fetch;
            window.fetch = async (url, init) => {
                if (String(url).includes('/api/export/pdf-from-pages')) {
                    window.sent = JSON.parse(init.body);
                    return { ok: true, blob: async () => new Blob(['%PDF-fake'], {type: 'application/pdf'}) };
                }
                return real(url, init);
            };
            app.saveBlobWithPicker = async () => ({ saved: true });
            const build = app.buildPullSheet;
            app.buildPullSheet = function (...a) { window.hadAtBuild ??= (this._processorsResolved || []).length; return build.apply(this, a); };
            window.done = false;
            const run = { binder: () => app.exportBinder('Late', { opts: { ...app.readBinderOptions(), scope: { kind: 'show' } } }),
                          'show-paperwork': () => app.showPaperwork(),
                          'pull-sheet': () => app.exportPullSheet('Late') }[what]();
            Promise.resolve(run).then(() => { window.done = true; });
        }""", what)
        late.wait_for_timeout(700)
        late.evaluate("() => window.letHardwareIn()")
        late.wait_for_function("() => window.done", timeout=60000)
        if what == 'pull-sheet':
            assert late.evaluate("() => window.hadAtBuild") == 1
        elif what == 'binder':
            names = late.evaluate("() => window.sent.pages.map(p => p.name)")
            assert [t for t in whole if t.startswith('Processor')] == [n for n in names if n.startswith('Processor')] != []
        else:
            late.wait_for_function("() => window.hadAtBuild !== undefined")
            assert late.evaluate("() => window.hadAtBuild") == 1
    finally:
        context.close()


def test_the_export_and_a_single_screens_binder_follow_the_order(page):
    pg, ids, _ = page
    _reset(pg)
    A, C = ids['A'], ids['C']
    plan0 = _plan(pg)
    pull = next(p['unit'] for p in plan0 if p['kind'] == 'pull')
    pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [pull, f'power:s{C}'])
    pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'power-wiring:s{C}', f'power:s{C}'])
    pg.evaluate("(k) => window.app.removeBinderPage(k)", f'data-wiring:s{C}')
    out = pg.evaluate("""async (C) => {
        const app = window.app;
        const realFetch = window.fetch;
        const saved = app.saveBlobWithPicker;
        const sent = [];
        window.fetch = async (url, init) => {
            if (String(url).includes('/api/export/pdf-from-pages')) {
                sent.push(JSON.parse(init.body));
                return { ok: true, blob: async () => new Blob(['%PDF-fake'], {type: 'application/pdf'}) };
            }
            return realFetch(url, init);
        };
        app.saveBlobWithPicker = async () => ({ saved: true });
        document.getElementById('export-format').value = 'binder';
        document.getElementById('export-format').dispatchEvent(new Event('change'));
        const scope = document.getElementById('export-binder-scope');
        scope.value = 'show';
        scope.dispatchEvent(new Event('change'));
        try {
            await app.exportBinder('Page Order');
            const show = app.planBinder(app.readBinderOptions()).map(p => p.title);
            // a single screen's binder, from its right-click
            const opts = { ...app.readBinderOptions(), scope: { kind: 'screen', layerId: String(C) },
                           cover: false, pull: false, hardware: false, fiber: false, network: false };
            const one = app.renderBinderPages(opts, { bitmaps: false }).map(p => p.name);
            const plainOne = (() => {
                const keep = app.project.binder.pages;
                delete app.project.binder.pages;
                try { return app.renderBinderPages(opts, { bitmaps: false }).map(p => p.name); }
                finally { app.project.binder.pages = keep; }
            })();
            return { names: sent[0].pages.map(p => p.name), keys: sent[0].pages.map(p => Object.keys(p).sort()),
                     show, one, plainOne };
        } finally {
            window.fetch = realFetch;
            app.saveBlobWithPicker = saved;
        }
    }""", C)
    assert out['names'] == out['show'], out
    # the records go as they always did
    assert all(k == ['height', 'images', 'name', 'ops', 'page_size', 'width'] for k in out['keys'])
    title = {p['unit']: p['title'] for p in plan0}
    names = out['names']
    assert names.index(title[f'power:s{A}']) < names.index(title[pull]) < names.index(title[f'power:s{C}'])
    assert names.index(title[f'power-wiring:s{C}']) < names.index(title[f'power:s{C}'])
    assert title[f'data-wiring:s{C}'] not in names
    # CHARLIE's own binder: its wiring sheet ahead of its map, its data
    # wiring sheet left out, the rest as it prints alone
    plain = out['plainOne']
    assert title[f'data-wiring:s{C}'] in plain
    want = [t for t in plain if t != title[f'data-wiring:s{C}']]
    i, j = want.index(title[f'power:s{C}']), want.index(title[f'power-wiring:s{C}'])
    want[i], want[j] = want[j], want[i]
    assert out['one'] == want, out
    pg.evaluate("""async () => { delete window.app.project.binder; await window.app._persistBinderInfo(); }""")
    _reset(pg)


def test_the_export_dialog_says_when_the_show_has_its_own_page_order(page):
    """A short note over the dialog's Binder options, only the parts that
    apply, and none without a page order of its own."""
    pg, ids, _ = page
    _reset(pg)
    A, B, C = ids['A'], ids['B'], ids['C']
    note = """() => { const app = window.app;
        app.openExportModal('binder');
        const el = document.getElementById('export-binder-page-order-note');
        const out = { text: el.textContent, shown: el.style.display !== 'none' && el.offsetParent !== null };
        document.getElementById('export-cancel').click();
        return out; }"""
    assert pg.evaluate(note) == {'text': '', 'shown': False}
    pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'power:s{C}', f'power:s{A}'])
    assert pg.evaluate(note) == {'text': 'This binder uses your page order. Change it in View > Show Paperwork.',
                                 'shown': True}
    pg.evaluate("(k) => window.app.removeBinderPage(k)", f'data:s{B}')
    pg.evaluate("(k) => window.app.removeBinderPage(k)", 'facts')
    assert pg.evaluate(note)['text'] == ('This binder uses your page order, with 2 pages removed.'
                                         ' Change it in View > Show Paperwork.')
    pg.evaluate("() => window.app.undo()")
    pg.evaluate("() => window.app.undo()")
    pg.evaluate("() => window.app.undo()")
    pg.evaluate("(k) => window.app.removeBinderPage(k)", f'data:s{B}')
    assert pg.evaluate(note)['text'] == 'This binder has 1 page removed. Change it in View > Show Paperwork.'
    # a removed page the show no longer has says nothing
    pg.evaluate("() => { window.app.project.binder.pages = { moves: [], removed: ['power:s999999'] }; }")
    assert pg.evaluate(note) == {'text': '', 'shown': False}
    _reset(pg)


def _busy_done(pg):
    pg.wait_for_function("() => { const m = document.getElementById('paperwork-modal');"
                         " return m && m.dataset.busy === '0'; }", timeout=60000)


def test_the_panel_moves_removes_puts_back_and_resets(page):
    pg, ids, _ = page
    _reset(pg)
    A, B, C = ids['A'], ids['B'], ids['C']
    pg.evaluate("() => document.querySelector('.view-tab[data-mode=\"power\"]').click()")
    pg.evaluate("() => window.app.handleMenuAction('show-paperwork')")
    pg.wait_for_selector('#paperwork-modal', state='visible')
    _busy_done(pg)
    assert pg.is_visible('.paperwork-hint')
    # (the key that adds a page to the pick: Cmd on a Mac, Ctrl elsewhere)
    mod = pg.evaluate("() => (/^darwin/i.test(String(window.LRD_PLATFORM || ''))"
                      " || (!window.LRD_PLATFORM && /Mac/i.test(navigator.platform || ''))) ? '\\u2318' : 'Ctrl'")
    assert pg.text_content('.paperwork-hint') == ('Drag pages to reorder. Removed pages can be put back.'
                                                  f' Shift or {mod}-click pages, then Combine to put them on one page.'
                                                  ' Right-click a page for more. Double-click a page to see it large.')
    assert pg.is_disabled('#paperwork-reset')
    # This tab: the Power tab's maps and wiring sheets
    units = pg.eval_on_selector_all('#paperwork-grid .paperwork-unit', 'els => els.map(e => e.dataset.unit)')
    assert units == [u for n in (A, B, C) for u in (f'power:s{n}', f'power-wiring:s{n}')], units
    # Whole binder: every page
    pg.click('#paperwork-view-all')
    _busy_done(pg)
    total = len(pg.evaluate("() => window.app.planBinder(window.app.binderPageOptions())"))
    assert pg.locator('#paperwork-grid figure').count() == total
    assert pg.text_content('#paperwork-count') == f'Whole binder: {total} pages'
    # an X takes the processor's sheet out; it waits under Removed pages.
    # Only its own picture and the overview's are painted again.
    pg.evaluate("""() => {
        const app = window.app;
        app._paintedGens = [];
        const real = app.paintBinderThumbs;
        app.paintBinderThumbs = function (o, d, gens, w) { app._paintedGens.push(...gens); return real.call(this, o, d, gens, w); };
    }""")
    proc = f"processor:{ids['pid']}"
    pg.click(f'#paperwork-grid .paperwork-unit[data-unit="{proc}"] .paperwork-remove')
    assert pg.text_content('#paperwork-count') == f'Whole binder: {total - 1} pages, 1 removed', \
        (pg.errors, _last_action(pg), pg.evaluate("() => window.app.getBinderPageEdits()"))
    assert pg.is_visible('#paperwork-removed')
    assert pg.locator(f'#paperwork-removed-list [data-unit="{proc}"]').count() == 1
    assert pg.is_enabled('#paperwork-reset')
    assert _last_action(pg) == 'Remove Binder Page'
    _busy_done(pg)
    painted = pg.evaluate("() => window.app._paintedGens")
    assert 0 < len(painted) <= 2, painted
    # Put back
    pg.click(f'#paperwork-removed-list [data-unit="{proc}"] .paperwork-putback')
    assert _last_action(pg) == 'Put Back Binder Page'
    assert not pg.is_visible('#paperwork-removed')
    _busy_done(pg)
    # a drag: CHARLIE's power map onto the left half of ALPHA's
    pg.drag_and_drop(f'#paperwork-grid .paperwork-unit[data-unit="power:s{C}"]',
                     f'#paperwork-grid .paperwork-unit[data-unit="power:s{A}"]',
                     target_position={'x': 12, 'y': 60})
    assert _last_action(pg) == 'Move Binder Page'
    units = pg.eval_on_selector_all('#paperwork-grid .paperwork-unit', 'els => els.map(e => e.dataset.unit)')
    assert units[2:4] == [f'power:s{C}', f'power:s{A}'], units
    caption = pg.text_content(f'#paperwork-grid .paperwork-unit[data-unit="power:s{C}"] figcaption b')
    assert caption == '2.1'
    _busy_done(pg)
    # an undo while it is open shows the order put back
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_function("""(a) => { const u = [...document.querySelectorAll('#paperwork-grid .paperwork-unit')]
        .map(e => e.dataset.unit); return u[2] === a; }""", arg=f'power:s{A}')
    _busy_done(pg)
    pg.evaluate("() => window.app.redo()")
    _busy_done(pg)
    # Reset page order
    pg.click('#paperwork-reset')
    assert _last_action(pg) == 'Reset Binder Page Order'
    assert pg.is_disabled('#paperwork-reset')
    _busy_done(pg)
    pg.click('#paperwork-close')
    assert not pg.is_visible('#paperwork-modal')
    pg.evaluate("() => { const a = window.app; delete a.paintBinderThumbs; }")
    pg.evaluate("() => document.querySelector('.view-tab[data-mode=\"pixel-map\"]').click()")
    assert pg.popups == [], pg.popups
    assert pg.errors == [], pg.errors
    _reset(pg)


def test_a_new_screen_slots_in_and_a_deleted_one_goes_cleanly(page):
    pg, ids, _ = page
    _reset(pg)
    A, B, C = ids['A'], ids['B'], ids['C']
    pg.evaluate("([k, a]) => window.app.moveBinderPage(k, { before: a })", [f'power:s{C}', f'power:s{A}'])
    pg.evaluate("(k) => window.app.removeBinderPage(k)", f'data:s{B}')
    pg.evaluate("() => window.app._binderPushQueue")
    # BRAVO-2 sorts between BRAVO and CHARLIE: its pages stand after
    # BRAVO's, ahead of CHARLIE's that were not moved
    new = pg.evaluate(replaces_show("""async () => {
        const app = window.app;
        const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
            body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
        await j('POST', '/api/layer/add', {name: 'BRAVO-2', columns: 4, rows: 3, cabinet_width: 200, cabinet_height: 200,
            powerVoltage: 208, powerAmperage: 12.5, panelWatts: 200, powerFlowPattern: 'tl-h',
            powerOrganized: true, flowPattern: 'tl-h', processorType: 'novastar-armor', offset_x: 2800});
        app.project = await j('GET', '/api/project');
        app.dedupeProjectLayers('binder_page_order_new');
        await app.refreshPortAssignment();
        return app.project.layers.find(l => l.name === 'BRAVO-2').id;
    }"""))
    units = _units(_plan(pg))
    at = units.index(f'data-wiring:s{B}')
    mine = [u for u in units if u.endswith(f':s{new}')]
    assert mine[:2] == [f'power:s{new}', f'power-wiring:s{new}'], units
    assert units[at + 1:at + 1 + len(mine)] == mine, units
    assert units[at + 1 + len(mine)] == f'power-wiring:s{C}', units
    assert units[2] == f'power:s{C}' and f'data:s{B}' not in units, units
    # BRAVO deleted: its pages, its moves and its removed page with it
    pg.evaluate(replaces_show("""async (id) => {
        const app = window.app;
        await fetch(`/api/layer/${id}`, {method: 'DELETE'});
        app.project = await fetch('/api/project').then(r => r.json());
        app.dedupeProjectLayers('binder_page_order_gone');
        await app.refreshPortAssignment();
    }"""), B)
    plan = _plan(pg)
    units = _units(plan)
    assert not [u for u in units if u.endswith(f':s{B}')], units
    assert units[2] == f'power:s{C}', units
    _contiguous(plan)
    pages = pg.evaluate("(o) => window.app.renderBinderPages(o, { bitmaps: false }).map(p => p.name)", OPTS)
    assert pages == [p['title'] for p in plan]
    assert pg.errors == [], pg.errors

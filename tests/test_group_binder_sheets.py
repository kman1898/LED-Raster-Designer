"""A grouped wall in the binder, and the Names switch per tab.

The owner's rulings of 2026-10-01, on a show whose group WALL (WALL SR + WALL
SL) is routed as one screen: "when i print a grouped screen it doesnt
include WALL SL in the binder. this is bad and needs fixing". A wall routed
as one keeps every port and circuit on its first member, and the set made
a sheet per member with something of its own - so the other member never
printed.

  * The NAMES switch is per tab ("Yes, per tab"): Pixel Map, Cabinet ID,
    Data, Power and Show Look keep their own value; an old show's single
    project.groupNameDisplay starts every tab on it. Per GROUP since
    2026-11-04 (test_names_per_group.py); the show-wide value set here is
    what a group with no value of its own reads.
  * The binder follows the Power and Data tabs' values, side by side ("say
    power is set to label by group name then power will be by group and if
    data is set to screens then it will be 2 different"):
      Group    ONE sheet for the group on that side, titled by the group,
               its map every member, rulers straight through, the group's
               figures;
      Screens  a sheet per member - every member, carrying anything of its
               own or not - its map that member alone, a port or circuit
               crossing members listed on each it touches ("also on ...");
      Both     asked per group at export ("if set to both then ask per
               group"), the answer saved with project.binder.
  * A group whose members each route alone keeps its per-member sheets.
  * An ungrouped show prints as before.

Run locally:
    python3 -m pytest tests/test_group_binder_sheets.py -v --browser chromium
"""

import os
import sys

import pytest
from conftest import open_app, replaces_show

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# Two 4 x 3 walls of 200 px cabinets side by side, the same panel, the same
# wattage and the same flow, grouped as WALL: the group routes as ONE wall on
# both sides - WALL-L carries every port and circuit - and a data port runs a
# whole row across both members. LONE is an ungrouped screen beside them.
SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    delete proj.groupNameDisplay; delete proj.groupNameDisplayByView;
    await j('PUT', '/api/project', proj);
    const add = (body) => j('POST', '/api/layer/add', body);
    const wall = {columns: 4, rows: 3, cabinet_width: 200, cabinet_height: 200,
                  powerVoltage: 208, powerAmperage: 20, panelWatts: 200,
                  powerFlowPattern: 'tl-v', powerOrganized: true, flowPattern: 'tl-h',
                  processorType: 'novastar-armor'};
    await add({...wall, name: 'WALL-L'});
    await add({...wall, name: 'WALL-R', offset_x: 800});
    await add({name: 'LONE', columns: 3, rows: 2, cabinet_width: 128, cabinet_height: 128,
               powerVoltage: 208, powerAmperage: 20, panelWatts: 150,
               powerFlowPattern: 'tl-v', powerOrganized: true, flowPattern: 'tl-h',
               processorType: 'novastar-armor', offset_x: 2000});
    let p = await j('GET', '/api/project');
    const L = p.layers.find(l => l.name === 'WALL-L');
    const R = p.layers.find(l => l.name === 'WALL-R');
    L.group_id = 'g1'; R.group_id = 'g1';
    p.groups = [{id: 'g1', name: 'WALL', layer_ids: [L.id, R.id]}];
    await j('PUT', '/api/project', p);
    p = await j('GET', '/api/project');
    app.project = p;
    app.dedupeProjectLayers('group_binder_setup');
    app.renderLayers();
    window.canvasRenderer.render();
    app.resetHistory('Group Binder Seed');
    const l = app.project.layers.find(x => x.name === 'WALL-L');
    const r = app.project.layers.find(x => x.name === 'WALL-R');
    const lone = app.project.layers.find(x => x.name === 'LONE');
    return { l: l.id, r: r.id, lone: lone.id,
             dataPeer: app.isServedByPeerRouting(r, 'data'),
             powerPeer: app.isServedByPeerRouting(r, 'power'),
             crossing: app._pullPortRuns(l).some(run => run.layers.some(x => x && x.id === r.id)
                                                     && run.layers.some(x => x && x.id === l.id)) };
}""")

OPTS = {'sheet': 'tabloid', 'palette': 'colour', 'sides': {'power': True, 'data': True},
        'scope': {'kind': 'show'}, 'cover': False, 'pull': True, 'hardware': False,
        'wiring': False, 'titleBlock': True}


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    ids = pg.evaluate(SEED_JS)
    pg.wait_for_timeout(600)
    # the fixture's premise: one wall on both sides, a port across members
    assert ids['dataPeer'] is True and ids['powerPeer'] is True, ids
    assert ids['crossing'] is True, ids
    yield pg, ids, errors
    context.close()


# One plan, and the named sheets rendered, under a per-tab Names setting
# (`names`, merged onto groupNameDisplayByView) and an optional setup body
# run against (app, L, R) that may return an undo fn - all put back after.
RUN_JS = """([ids, opts, names, setupSrc, titles]) => {
    const app = window.app;
    const byId = (id) => app.project.layers.find(l => l.id === id);
    const L = byId(ids.l), R = byId(ids.r);
    const had = Object.prototype.hasOwnProperty.call(app.project, 'groupNameDisplayByView');
    const was = app.project.groupNameDisplayByView;
    const binder = app.project.binder;
    if (names) app.project.groupNameDisplayByView = { ...(was || {}), ...names };
    const setup = setupSrc ? new Function('app', 'L', 'R', setupSrc) : null;
    const undo = setup ? setup(app, L, R) : null;
    try {
        const plan = app.planBinder(opts);
        const out = { plan: plan.map(p => ({ title: p.title, sheetTitle: p.sheetTitle, kind: p.kind,
                                              layerId: p.layerId, groupId: p.groupId || null,
                                              layerIds: p.layerIds || null })) };
        out.sheets = {};
        for (const t of titles || []) {
            const i = plan.findIndex(p => p.title === t);
            if (i < 0) { out.sheets[t] = null; continue; }
            const r = app.renderBinderPage(opts, i);
            out.sheets[t] = { texts: r.texts, map: r.map, wiring: r.wiring,
                              ops: r.record.ops.filter(o => o.op === 'text') };
        }
        out.after = { byView: app.project.groupNameDisplayByView || null,
                      visible: app.project.layers.map(l => l.visible !== false) };
        return out;
    } finally {
        if (typeof undo === 'function') undo();
        if (had) app.project.groupNameDisplayByView = was; else delete app.project.groupNameDisplayByView;
        app.project.binder = binder;
    }
}"""


def _run(pg, ids, names=None, setup=None, titles=(), opts=None):
    return pg.evaluate(RUN_JS, [ids, opts or OPTS, names, setup, list(titles)])


def _titles(out, kinds=('power', 'data', 'wiring')):
    return [p['title'] for p in out['plan'] if p['kind'] in kinds]


GROUP = {'power': 'group', 'data-flow': 'group'}
SCREENS = {'power': 'screens', 'data-flow': 'screens'}


def _ruler_numbers(sheet):
    """The column ruler's numbers: the bold digits over the wall."""
    m = sheet['map']
    return sorted(int(o['text']) for o in sheet['ops']
                  if o['text'].isdigit() and m['y'] - 60 < o['y'] < m['y']
                  and m['x'] - 5 <= o['x'] <= m['x'] + m['w'] + 5)


def _screens_table(texts):
    """A pull sheet's SCREENS table, its texts: the last position's - the
    wall's, which the screen order (owner, 2026-12-03) prints after LONE."""
    return texts[len(texts) - 1 - texts[::-1].index('SCREENS') + 1:]


def _aspect(sheet):
    m = sheet['map']
    return m['w'] / m['h']


def test_group_prints_one_sheet_per_side_drawing_every_member(page):
    """Names on Group: ONE Power and ONE Data sheet, titled by the group
    ("WALL · DATA · FRONT VIEW"), each map drawing both 4 x 3 walls - an
    8 x 3 picture - its rulers numbering 1 to 8 straight through, and no
    FACTS block (the group's figures are its row on the FACTS sheet)."""
    pg, ids, errors = page
    out = _run(pg, ids, GROUP, titles=['WALL - Data - Front View', 'WALL - Power - Front View'])
    assert _titles(out) == ['LONE - Power - Front View', 'LONE - Data - Front View',
                            'WALL - Power - Front View', 'WALL - Data - Front View'], _titles(out)
    sheet = next(p for p in out['plan'] if p['title'] == 'WALL - Data - Front View')
    assert sheet['sheetTitle'] == 'WALL · DATA · FRONT VIEW'
    assert sheet['groupId'] == 'g1' and sorted(sheet['layerIds']) == sorted([ids['l'], ids['r']]), sheet
    data = out['sheets']['WALL - Data - Front View']
    assert _aspect(data) == pytest.approx(8 / 3, rel=0.02), data['map']
    assert _ruler_numbers(data) == [1, 5, 8], _ruler_numbers(data)
    texts = data['texts']
    assert 'FACTS' not in texts and 'Screen' not in texts, texts
    assert not any('also on' in t for t in texts), texts
    power = out['sheets']['WALL - Power - Front View']
    assert _aspect(power) == pytest.approx(8 / 3, rel=0.02), power['map']
    # every screen is put back as it was, and the tab's own value
    assert all(out['after']['visible']), out['after']
    assert not errors, errors


def test_screens_prints_every_member_with_its_own_wall(page):
    """Names on Screens: WALL-L and WALL-R each get a Power and a Data sheet
    - WALL-R too, which carries nothing of its own (the bug) - each map
    drawing that member's 4 x 3 alone, and the port running across both
    walls is listed on each, saying where the rest of it is."""
    pg, ids, errors = page
    titles = ['WALL-L - Data - Front View', 'WALL-R - Data - Front View', 'WALL-R - Power - Front View']
    out = _run(pg, ids, SCREENS, titles=titles)
    assert _titles(out) == ['LONE - Power - Front View', 'LONE - Data - Front View',
                            'WALL-L - Power - Front View', 'WALL-L - Data - Front View',
                            'WALL-R - Power - Front View', 'WALL-R - Data - Front View'], _titles(out)
    for t in titles:
        assert _aspect(out['sheets'][t]) == pytest.approx(4 / 3, rel=0.02), (t, out['sheets'][t]['map'])
    l_texts = out['sheets']['WALL-L - Data - Front View']['texts']
    r_texts = out['sheets']['WALL-R - Data - Front View']['texts']
    assert any('also on WALL-R' in t for t in l_texts), l_texts
    assert any('also on WALL-L' in t for t in r_texts), r_texts
    # rulers from 1 per screen: a 4-column wall numbers 1 to 4, never 8
    assert _ruler_numbers(out['sheets']['WALL-R - Data - Front View']) == [1, 4], \
        _ruler_numbers(out['sheets']['WALL-R - Data - Front View'])
    # no FACTS block on a member's sheet (the FACTS sheet counts the ports)
    assert 'FACTS' not in r_texts and 'Ports' not in r_texts, r_texts
    sheet = next(p for p in out['plan'] if p['title'] == 'WALL-R - Data - Front View')
    assert sheet['layerId'] == ids['r'] and sheet['groupId'] == 'g1', sheet
    assert not errors, errors


def test_mixed_sides_power_by_group_data_by_screens(page):
    """Power on Group, Data on Screens: one WALL Power sheet, then a Data
    sheet per member ("if data is set to screens then it will be 2
    different")."""
    pg, ids, errors = page
    out = _run(pg, ids, {'power': 'group', 'data-flow': 'screens'})
    assert _titles(out) == ['LONE - Power - Front View', 'LONE - Data - Front View',
                            'WALL - Power - Front View', 'WALL-L - Data - Front View',
                            'WALL-R - Data - Front View'], _titles(out)
    out = _run(pg, ids, {'power': 'screens', 'data-flow': 'group'})
    assert _titles(out) == ['LONE - Power - Front View', 'LONE - Data - Front View',
                            'WALL-L - Power - Front View', 'WALL-R - Power - Front View',
                            'WALL - Data - Front View'], _titles(out)
    assert not errors, errors


def test_wiring_follows_the_same_choice(page):
    """The wiring sheet on a side does the same: one WALL Data Wiring sheet
    on Group, one per member on Screens - each rendered without error."""
    pg, ids, errors = page
    opts = dict(OPTS, wiring=True)
    out = _run(pg, ids, GROUP, opts=opts, titles=['WALL - Data Wiring', 'WALL - Power Wiring'])
    assert 'WALL - Data Wiring' in _titles(out) and 'WALL - Power Wiring' in _titles(out), _titles(out)
    assert not any(t.startswith('WALL-') for t in _titles(out)), _titles(out)
    assert out['sheets']['WALL - Data Wiring'] and out['sheets']['WALL - Power Wiring']
    out = _run(pg, ids, SCREENS, opts=opts, titles=['WALL-R - Data Wiring', 'WALL-R - Power Wiring'])
    for t in ('WALL-L - Data Wiring', 'WALL-R - Data Wiring', 'WALL-L - Power Wiring', 'WALL-R - Power Wiring'):
        assert t in _titles(out), _titles(out)
    assert out['sheets']['WALL-R - Data Wiring'] and out['sheets']['WALL-R - Power Wiring']
    assert not errors, errors


def test_a_group_not_routed_as_one_keeps_its_member_sheets(page):
    """"Route data as one screen" off: each member carries its own ports, so
    the Data side prints a sheet per member with ports of its own whatever
    the Data tab says; Power, still routed as one, follows its tab."""
    pg, ids, errors = page
    setup = """
        const g = app.project.groups[0];
        const was = g.routeDataAsOne;
        g.routeDataAsOne = false;
        return () => { if (was === undefined) delete g.routeDataAsOne; else g.routeDataAsOne = was; };
    """
    out = _run(pg, ids, GROUP, setup)
    assert _titles(out) == ['LONE - Power - Front View', 'LONE - Data - Front View',
                            'WALL - Power - Front View', 'WALL-L - Data - Front View',
                            'WALL-R - Data - Front View'], _titles(out)
    assert not errors, errors


def test_an_ungrouped_show_prints_as_before(page):
    """No group: a sheet per screen, as before, no group fields on the plan."""
    pg, ids, errors = page
    setup = """
        const g = app.project.groups; const gl = L.group_id, gr = R.group_id;
        app.project.groups = []; delete L.group_id; delete R.group_id;
        return () => { app.project.groups = g; L.group_id = gl; R.group_id = gr; };
    """
    out = _run(pg, ids, GROUP, setup)
    # the loose screens run alphabetically, as they always have
    assert _titles(out) == ['LONE - Power - Front View', 'LONE - Data - Front View',
                            'WALL-L - Power - Front View', 'WALL-L - Data - Front View',
                            'WALL-R - Power - Front View', 'WALL-R - Data - Front View'], _titles(out)
    assert all(p['groupId'] is None for p in out['plan']), out['plan']
    assert not errors, errors


def test_both_asks_at_export_and_remembers_the_answer(page):
    """Data on Both: the export dialog shows a Groups row "WALL  Data:
    [Group] [Screens]", Group until answered; picking Screens is saved with
    project.binder, read back through readBinderOptions, and the plan
    prints the Data side by screens. Power on Group asks nothing."""
    pg, ids, errors = page
    out = pg.evaluate("""async () => {
        const app = window.app;
        const was = app.project.groupNameDisplayByView;
        const binder = app.project.binder;
        app.project.groupNameDisplayByView = { ...(was || {}), power: 'group', 'data-flow': 'both' };
        try {
            app.openExportModal('binder');
            await new Promise(r => setTimeout(r, 300));
            const row = document.getElementById('export-binder-groups-row');
            const before = { shown: row && row.style.display !== 'none', text: row ? row.innerText : '',
                             active: [...document.querySelectorAll('#export-binder-groups .binder-group-btn.active')]
                                 .map(b => b.dataset.side + ':' + b.dataset.mode),
                             plan: app.planBinder(app.readBinderOptions()).map(p => p.title) };
            document.querySelector('#export-binder-groups .binder-group-btn[data-side="data"][data-mode="screens"]').click();
            await new Promise(r => setTimeout(r, 200));
            const opts = app.readBinderOptions();
            const after = { saved: JSON.parse(JSON.stringify((app.project.binder || {}).groupSheets || null)),
                            asked: opts.groupSheets,
                            active: [...document.querySelectorAll('#export-binder-groups .binder-group-btn.active')]
                                 .map(b => b.dataset.side + ':' + b.dataset.mode),
                            plan: app.planBinder(opts).map(p => p.title),
                            // a caller passing its own answer overrides the saved one
                            override: app.planBinder({ ...opts, groupSheets: { g1: { data: 'group' } } }).map(p => p.title),
                            undo: app.history[app.historyIndex].action };
            return { before, after };
        } finally {
            const modal = document.getElementById('export-modal');
            if (modal) modal.style.display = 'none';
            app.project.groupNameDisplayByView = was;
            app.project.binder = binder;
        }
    }""")
    b, a = out['before'], out['after']
    assert b['shown'] and 'WALL' in b['text'] and 'Data:' in b['text'] and 'Power:' not in b['text'], b
    assert b['active'] == ['data:group'], b
    assert 'WALL - Data - Front View' in b['plan'], b['plan']
    assert a['saved'] == {'g1': {'data': 'screens'}} and a['asked'] == {'g1': {'data': 'screens'}}, a
    assert a['active'] == ['data:screens'], a
    assert 'WALL-L - Data - Front View' in a['plan'] and 'WALL-R - Data - Front View' in a['plan'], a['plan']
    assert 'WALL - Power - Front View' in a['plan'], a['plan']
    assert 'WALL - Data - Front View' in a['override'], a['override']
    assert a['undo'] == 'Set Group Sheets', a
    assert not errors, errors


def test_names_switch_is_per_group_per_tab(page):
    """Each group keeps its own Names value per tab (2026-11-04): with a
    member of WALL selected, a click on the Power tab's switch changes
    WALL's Power alone, as one history entry, and leaves the show-wide
    value where it was; an old show's single groupNameDisplay starts every
    tab of every group on it; the canvas labels each view by the group's
    own value for it."""
    pg, ids, errors = page
    out = pg.evaluate("""async (ids) => {
        const app = window.app;
        const had = Object.prototype.hasOwnProperty.call(app.project, 'groupNameDisplayByView');
        const was = app.project.groupNameDisplayByView, old = app.project.groupNameDisplay;
        const g = app.resolveGroup('g1');
        const ownWas = g.nameDisplayByView;
        const L = app.project.layers.find(l => l.id === ids.l);
        const r = window.canvasRenderer, view = r.viewMode;
        try {
            delete app.project.groupNameDisplayByView;
            delete g.nameDisplayByView;
            app.project.groupNameDisplay = 'both';
            const VIEWS = ['pixel-map', 'cabinet-id', 'data-flow', 'power', 'show-look', 'rigging'];
            app.migrateGroupNameDisplay();
            const migrated = VIEWS.map(v => app.groupNameDisplayFor(v, g));
            const showWide = { ...app.project.groupNameDisplayByView };
            app.selectLayer(L);
            const steps = app.historyIndex;
            document.querySelector('.name-display-btn[data-name-view="power"][data-name-display="screens"]').click();
            const after = VIEWS.map(v => app.groupNameDisplayFor(v, g));
            const stored = { ...g.nameDisplayByView };
            const entry = { steps: app.historyIndex - steps, action: app.history[app.historyIndex].action };
            const active = [...document.querySelectorAll('.name-display-btn.active')]
                .map(b => b.dataset.nameView + ':' + b.dataset.nameDisplay).sort();
            const modes = {};
            for (const v of VIEWS) { r.viewMode = v; modes[v] = r._groupNameMode(L); }
            return { migrated, showWide, after, stored, entry, active, modes,
                     showWideAfter: { ...app.project.groupNameDisplayByView } };
        } finally {
            r.viewMode = view;
            if (had) app.project.groupNameDisplayByView = was; else delete app.project.groupNameDisplayByView;
            if (old === undefined) delete app.project.groupNameDisplay; else app.project.groupNameDisplay = old;
            if (ownWas === undefined) delete g.nameDisplayByView; else g.nameDisplayByView = ownWas;
            app.refreshNameDisplayButtons();
        }
    }""", ids)
    all_both = {'pixel-map': 'both', 'cabinet-id': 'both', 'data-flow': 'both',
                'power': 'both', 'show-look': 'both', 'rigging': 'both'}
    assert out['migrated'] == ['both'] * 6, out
    assert out['showWide'] == all_both, out
    assert out['after'] == ['both', 'both', 'both', 'screens', 'both', 'both'], out
    assert out['stored'] == {**all_both, 'power': 'screens'}, out
    assert out['showWideAfter'] == all_both, out
    assert out['entry'] == {'steps': 1, 'action': 'Change Name Display'}, out
    assert out['active'] == ['cabinet-id:both', 'data-flow:both', 'pixel-map:both',
                             'power:screens', 'rigging:both', 'show-look:both'], out
    assert out['modes'] == {**all_both, 'power': 'screens'}, out
    assert not errors, errors


def test_pull_sheet_names_the_group_it_prints(page):
    """The pull sheet's Screens table names what the set prints: on Group
    both sides, one WALL row with both walls' figures; on Screens, a row
    per member."""
    pg, ids, errors = page
    out = _run(pg, ids, GROUP, titles=['Pull - LONE, WALL'])
    pull = [p['title'] for p in out['plan'] if p['kind'] == 'pull']
    assert pull, out['plan']
    out = _run(pg, ids, GROUP, titles=pull)
    # (the cable rows' labels above it name the screens their jumpers are
    # on, as the pull list says; the SCREENS table is the set's own)
    texts = _screens_table(out['sheets'][pull[0]]['texts'])
    assert 'WALL' in texts and '4 × 3 + 4 × 3' in texts, texts
    assert 'WALL-L' not in texts and 'WALL-R' not in texts, texts
    out = _run(pg, ids, SCREENS, titles=pull)
    texts = _screens_table(out['sheets'][pull[0]]['texts'])
    assert 'WALL-L' in texts and 'WALL-R' in texts and 'WALL' not in texts, texts
    assert not errors, errors


# ── Follow-ups, the owner's answers of 2026-10-01 ─────────────────────────

def _cables(texts):
    """A screen sheet's CABLES THIS SCREEN cells, up to the next table's
    title (or the sheet's end)."""
    i = texts.index('CABLES THIS SCREEN')
    end = next((j for j in range(i + 1, len(texts)) if texts[j] in ('SHARED CIRCUITS', 'CIRCUITS', 'PORTS')),
               len(texts))
    return texts[i + 1:end]


def test_a_members_cables_are_its_own_and_a_split_one_is_on_both(page):
    """"separate them. if the data or power splits then mention it on both.
    pull sheets only account for one though not double": on Screens each
    member's CABLES THIS SCREEN lists the cables landing on its own
    cabinets - WALL-R's no longer an empty table or a pointer to WALL-L -
    and a jumper joining the two walls is listed on both, marked "also on"
    the other; the pull list still counts every jumper once."""
    pg, ids, errors = page
    titles = ['WALL-L - Data - Front View', 'WALL-R - Data - Front View',
              'WALL-L - Power - Front View', 'WALL-R - Power - Front View']
    out = _run(pg, ids, SCREENS, titles=titles)
    for t in titles:
        cells = _cables(out['sheets'][t]['texts'])
        assert 'no cables typed' not in cells and not any(c.startswith('listed with') for c in cells), (t, cells)
    l_data = _cables(out['sheets']['WALL-L - Data - Front View']['texts'])
    r_data = _cables(out['sheets']['WALL-R - Data - Front View']['texts'])
    assert 'Data Jump · also on WALL-R' in l_data, l_data
    assert 'Data Jump · also on WALL-L' in r_data, r_data
    assert 'Data Jump' in r_data, r_data          # its own, inside its wall
    counts = pg.evaluate("""(ids) => {
        const app = window.app;
        const list = app.buildPullSheet();
        const jumps = (rows) => rows.filter(r => r.type === 'Data Jump').reduce((a, r) => a + r.qty, 0);
        return { total: jumps(list.totals),
                 links: Object.values(list.byScreen).reduce((a, s) => a + s.jumpers.data, 0),
                 merged: Object.values(list.byScreen).reduce((a, s) => a + jumps(s.rows), 0) };
    }""", ids)
    assert counts['total'] == counts['links'] == counts['merged'] and counts['total'] > 0, counts
    assert not errors, errors


def test_a_crossing_port_lists_on_the_member_without_its_label(page):
    """"make sure it's shown on both if the label is on there": a port whose
    run starts - its label disc - on WALL-L and runs on into WALL-R is a row
    on WALL-R's Data sheet too, "<label> · also on WALL-L", with the whole
    port's PANELS; and WALL-R's Data Wiring sheet carries a stub for it."""
    pg, ids, errors = page
    port = pg.evaluate("""(ids) => {
        const app = window.app;
        const L = app.project.layers.find(l => l.id === ids.l);
        const run = app._pullPortRuns(L).find(r => r.layers[0] && r.layers[0].id === ids.l
            && r.layers.some(x => x && x.id === ids.r));
        return run ? { label: run.label, panels: run.panels.length,
                       onR: run.layers.filter(x => x && x.id === ids.r).length } : null;
    }""", ids)
    assert port and port['onR'] > 0, port
    out = _run(pg, ids, SCREENS, opts=dict(OPTS, wiring=True),
               titles=['WALL-R - Data - Front View', 'WALL-R - Data Wiring'])
    texts = out['sheets']['WALL-R - Data - Front View']['texts']
    row = '%s · also on WALL-L' % port['label']
    assert row in texts, texts
    assert texts[texts.index(row) + 3] == str(port['panels']), texts[texts.index(row):texts.index(row) + 4]
    discs = [d['text'] for h in out['sheets']['WALL-R - Data Wiring']['wiring']['halves'] for d in h['discs']]
    assert port['label'] in discs, discs
    assert not errors, errors


def test_the_pull_sheet_follows_each_side(page):
    """"Depends on if it is power or data and on if grouped or screen
    group": Power on Group with Data on Screens - the SCREENS table has one
    WALL line carrying the circuits and none of the ports, and a line per
    member carrying the ports and none of the circuits; the panels sit on
    the member lines only, so none is counted twice."""
    pg, ids, errors = page
    out = _run(pg, ids, {'power': 'group', 'data-flow': 'screens'})
    pull = [p['title'] for p in out['plan'] if p['kind'] == 'pull']
    out = _run(pg, ids, {'power': 'group', 'data-flow': 'screens'}, titles=pull)
    texts = _screens_table(out['sheets'][pull[0]]['texts'])
    i, li, ri = texts.index('WALL'), texts.index('WALL-L'), texts.index('WALL-R')
    wall, lrow, rrow = texts[i:i + 6], texts[li:li + 6], texts[ri:ri + 6]
    assert wall[1] == '' and wall[2] == '' and wall[3] != '' and wall[4] == '', wall
    assert lrow[2] == '12' and lrow[3] == '' and lrow[4] != '', lrow
    assert rrow[2] == '12' and rrow[3] == '' and rrow[4] != '', rrow
    # the other way round: one data line, a power line per member
    out = _run(pg, ids, {'power': 'screens', 'data-flow': 'group'}, titles=pull)
    texts = _screens_table(out['sheets'][pull[0]]['texts'])
    i, li = texts.index('WALL'), texts.index('WALL-L')
    assert texts[i + 3] == '' and texts[i + 4] != '', texts[i:i + 6]
    assert texts[li + 3] != '' and texts[li + 4] == '', texts[li:li + 6]
    assert not errors, errors


# ── A group is one pull-sheet section; its jumpers per member ──────────────
# Owner, 2026-10-01: "So the jumpers should go on the beach they are on on
# the pull sheet and the group screens should be in the same section so i
# would think together".

BEACH_JS = """([ids, lBeach, rBeach]) => {
    const app = window.app;
    const L = app.project.layers.find(l => l.id === ids.l);
    const R = app.project.layers.find(l => l.id === ids.r);
    const keep = { beaches: app.project.beaches, l: L.beachId, r: R.beachId };
    app.project.beaches = [{ id: 'bx1', name: 'BX1' }, { id: 'bx2', name: 'BX2' }];
    L.beachId = lBeach; R.beachId = rBeach;
    try {
        const list = app.buildPullList();
        return {
            positions: list.positions.map(p => ({ name: p.name, key: p.key, memberIds: p.memberIds })),
            shown: [L, R].map(l => app.screenBeachId(l)),
        };
    } finally {
        app.project.beaches = keep.beaches; L.beachId = keep.l; R.beachId = keep.r;
    }
}"""


def test_a_group_is_one_section_on_its_first_members_beach(page):
    """The group's section is the beach of its first member (group order)
    that is on one; every member follows it there, none dropped or printed
    twice; no member on a beach, the group keeps its own position."""
    pg, ids, errors = page
    both = sorted([ids['l'], ids['r']])
    out = pg.evaluate(BEACH_JS, [ids, None, 'bx2'])
    sections = {p['name']: sorted(p['memberIds']) for p in out['positions']}
    assert sections.get('BX2') == both, out
    assert out['shown'] == ['bx2', 'bx2'], out
    out = pg.evaluate(BEACH_JS, [ids, 'bx1', 'bx2'])
    sections = {p['name']: sorted(p['memberIds']) for p in out['positions']}
    assert sections.get('BX1') == both and 'BX2' not in sections, out
    assert out['shown'] == ['bx1', 'bx1'], out
    members = [m for p in out['positions'] for m in p['memberIds']]
    assert sorted(m for m in members if m in both) == both, out
    out = pg.evaluate(BEACH_JS, [ids, None, None])
    wall = [p for p in out['positions'] if p['key'] == 'g1']
    assert len(wall) == 1 and sorted(wall[0]['memberIds']) == both, out
    assert not errors, errors


def test_a_beach_picked_on_a_member_is_the_walls(page):
    """A pick on one member is the group's: its peer takes it in the same
    edit (beachId is a shared field)."""
    pg, ids, errors = page
    out = pg.evaluate("""(ids) => {
        const app = window.app;
        const L = app.project.layers.find(l => l.id === ids.l);
        const R = app.project.layers.find(l => l.id === ids.r);
        const keep = { l: L.beachId, r: R.beachId, sel: [...(app.selectedLayerIds || [])] };
        try {
            app.setSelectedLayersByIds([L.id], L.id);
            app.applyToSelectedLayers(l => { l.beachId = 'bx1'; });
            return { l: L.beachId, r: R.beachId };
        } finally {
            if (app._pendingGroupPeerIds) app._pendingGroupPeerIds.clear();
            L.beachId = keep.l; R.beachId = keep.r;
            app.setSelectedLayersByIds(keep.sel);
        }
    }""", ids)
    assert out == {'l': 'bx1', 'r': 'bx1'}, out
    assert not errors, errors


def test_a_groups_jumpers_of_one_length_are_one_row(page):
    """A group's jumpers of one type and length are one row labeled by every
    member they sit on, as its panels are (owner, 2026-12-15, replacing the
    2026-10-01 row per member); a jumper joining the two walls is counted
    once and the totals still read every jumper once."""
    pg, ids, errors = page
    out = pg.evaluate("""(ids) => {
        const app = window.app;
        const list = app.buildPullList();
        const wall = list.positions.find(p => p.key === 'g1');
        const jumps = (rows) => rows.filter(r => r.type === 'Data Jump');
        return {
            rows: jumps(wall.rows).map(r => [r.length, r.qty, r.label, r.split || null]),
            total: jumps(list.totals).reduce((a, r) => a + r.qty, 0),
            totalRows: jumps(list.totals).length,
            links: [ids.l, ids.r].reduce((a, id) => a + list.byScreen[id].jumpers.data, 0),
            listed: list.positions.reduce((a, p) => a + jumps(p.rows).reduce((b, r) => b + r.qty, 0), 0),
            keys: jumps(wall.rows).map(r => app.pullRowKey(r)),
        };
    }""", ids)
    assert 'WALL-L, WALL-R' in {r[2] for r in out['rows']}, out
    assert {r[3] for r in out['rows']} == {'group:g1'}, out
    assert len({r[0] for r in out['rows']}) == len(out['rows']), out
    assert sum(r[1] for r in out['rows']) == out['links'] > 0, out
    assert out['listed'] == out['total'], out
    assert len(set(out['keys'])) == len(out['keys']), out
    # the totals fold the members back into one row per length
    assert out['totalRows'] == len({r[0] for r in out['rows']}), out
    assert not errors, errors


# The group's one Data Jump row of two members, the old per-member keys it
# replaces, and what the sheet reads with `edits` stored on its position.
MEMBER_EDITS_JS = """(ids) => {
    const app = window.app;
    const engine = () => { app._circuitTailCache = null; return app.buildPullList(); };
    const row = engine().positions.find(p => p.key === 'g1').rows.find(r => r.label === 'WALL-L, WALL-R' && /Jump/.test(r.type));
    const key = app.pullRowKey(row), old = (name) => `${row.type}|${row.length}|${name}`;
    const total = (list) => list.totals.filter(r => r.type === row.type && r.length === row.length).reduce((a, r) => a + r.qty, 0);
    const read = (rows) => {
        app.project.pullSheetEdits = { positions: { g1: { rows, added: [] } } };
        engine();
        const sheet = app.buildPullSheet();
        const hit = sheet.positions.find(p => p.key === 'g1').rows.find(r => app.pullRowKey(r) === key);
        return { row: hit ? [hit.qty, hit.label, hit.notes] : null, total: total(sheet),
                 stale: app.pullSheetStaleEdits().map(s => s.key) };
    };
    const stored = () => JSON.parse(JSON.stringify((app.project.pullSheetEdits || { positions: {} }).positions.g1 || null));
    const L = old('WALL-L'), R = old('WALL-R');
    const out = { engine: [row.qty, row.label, ''], total: total(engine()), key, L, R };
    out.both = read([{ key: L, removed: true }, { key: R, removed: true }]);
    out.restored = [app.restorePullSheetRow('g1', key), stored()];
    out.oneHide = read([{ key: L, removed: true }]);
    out.counts = read([{ key: L, qty: 900 }, { key: R, qty: 800 }]);
    out.mixed = read([{ key: L, removed: true }, { key: R, notes: 'mine' }]);
    out.unchanged = [app.setPullSheetRowEdit('g1', key, { qty: row.qty }, row), stored()];
    read([{ key: L, removed: true }, { key: R, removed: true }]);
    out.reset = [app.resetPullSheetRow('g1', key), stored()];
    // a count on the row itself: the group's own figures follow it, and no
    // member's sheet takes the difference
    out.count = read([{ key, qty: row.qty + 50 }]);
    const on = (list) => list.byScreen[ids.l].rowsOn.filter(r => r.type === row.type && r.length === row.length)
        .map(r => [r.label, r.qty]);
    out.members = [on(engine()), on(app.buildPullSheet())];
    out.group = app.buildPullSheet().byScreen[ids.l].rows.filter(r => r.type === row.type && r.length === row.length)
        .reduce((a, r) => a + r.qty, 0);
    delete app.project.pullSheetEdits;
    app._circuitTailCache = null;
    return out;
}"""


def test_old_edits_on_a_members_jumper_row(page):
    """Edits saved on the per-member rows (owner, 2026-12-15): a hide on
    every member's row hides the group's one row, and restoring or resetting
    it takes; a hide on one of them, a count, or notes cannot say what they
    mean of the whole row, so they stay with the show, stale, and change no
    count."""
    pg, ids, errors = page
    out = pg.evaluate(MEMBER_EDITS_JS, ids)
    L, R, qty = out['L'], out['R'], out['engine'][0]
    assert out['both'] == {'row': None, 'total': out['total'] - qty, 'stale': []}, out
    assert out['restored'] == [True, None], out
    for k, stale in (('oneHide', [L]), ('counts', [L, R]), ('mixed', [L, R])):
        assert out[k] == {'row': out['engine'], 'total': out['total'], 'stale': stale}, (k, out)
    assert out['unchanged'][0] is False and [e['key'] for e in out['unchanged'][1]['rows']] == [L, R], out
    assert out['reset'] == [True, None], out
    assert out['count'] == {'row': [qty + 50, 'WALL-L, WALL-R', ''], 'total': out['total'] + 50, 'stale': []}, out
    assert out['members'][0] == out['members'][1] and out['group'] == qty + 50, out
    assert errors == [], errors


def test_a_member_that_has_a_row_to_itself_keeps_its_old_edit(page):
    """WALL-R's data jumpers longer than WALL-L's: each length's row covers one
    member, so a count saved on "<row>|WALL-R" is that row's count, not
    stale."""
    pg, ids, errors = page
    out = pg.evaluate("""(ids) => {
        const app = window.app;
        const R = app.project.layers.find(l => l.id === ids.r);
        const keep = { dataJumpV: R.dataJumpV, dataJumpH: R.dataJumpH };
        Object.assign(R, { dataJumpV: 11, dataJumpH: 11 });
        app._circuitTailCache = null;
        const rows = app.buildPullList().positions.find(p => p.key === 'g1').rows.filter(r => /Jump/.test(r.type));
        const mine = rows.find(r => r.label === 'WALL-R');
        let read = null;
        if (mine) {
            app.project.pullSheetEdits = { positions: { g1: { added: [],
                rows: [{ key: `${mine.type}|${mine.length}|WALL-R`, qty: 77, label: 'SPARES' }] } } };
            app._circuitTailCache = null;
            const hit = app.buildPullSheet().positions.find(p => p.key === 'g1').rows
                .find(r => app.pullRowKey(r) === app.pullRowKey(mine));
            read = { row: [hit.qty, hit.label], stale: app.pullSheetStaleEdits().length };
            delete app.project.pullSheetEdits;
        }
        for (const [k, v] of Object.entries(keep)) if (v === undefined) delete R[k]; else R[k] = v;
        app._circuitTailCache = null;
        return { labels: rows.map(r => r.label), read };
    }""", ids)
    assert out['read'] == {'row': [77, 'SPARES'], 'stale': 0}, out
    assert errors == [], errors


def test_two_groups_and_a_loose_screen_on_one_beach_keep_their_own_rows(page):
    """WALL, a second group of copies of it, and LONE all on one beach: each
    group's jumpers are one row of its own members, LONE's its own; the
    totals fold them all."""
    pg, ids, errors = page
    out = pg.evaluate("""(ids) => {
        const app = window.app, p = app.project;
        const keep = { layers: p.layers, groups: p.groups, beaches: p.beaches };
        const copy = (l, id, dy) => ({ ...JSON.parse(JSON.stringify(l)), id, name: `${l.name} 2`.replace('WALL', 'BACK'),
            group_id: 'g2', offset_y: 2000 + dy });
        const at = (id) => p.layers.find(l => l.id === id);
        const ls = [...p.layers, copy(at(ids.l), 901, 0), copy(at(ids.r), 902, 0)].map(l => ({ ...l, beachId: 'bx' }));
        p.beaches = [{ id: 'bx', name: 'SR' }];
        p.layers = ls;
        p.groups = [...p.groups, { id: 'g2', name: 'BACK', layer_ids: [901, 902] }];
        app._circuitTailCache = null;
        try {
            const list = app.buildPullList();
            const jumps = list.positions.filter(q => q.rows.length).map(q => [q.name,
                q.rows.filter(r => r.type === 'Data Jump').map(r => [r.length, r.label, r.split || ''])]);
            const sum = (rows) => rows.filter(r => r.type === 'Data Jump').reduce((a, r) => a + r.qty, 0);
            return { jumps, total: sum(list.totals), listed: list.positions.reduce((a, q) => a + sum(q.rows), 0) };
        } finally {
            Object.assign(p, keep);
            if (keep.beaches === undefined) delete p.beaches;
            app._circuitTailCache = null;
        }
    }""", ids)
    assert len(out['jumps']) == 1 and out['jumps'][0][0] == 'SR', out
    rows = out['jumps'][0][1]
    assert {r[2] for r in rows} == {'group:g1', 'group:g2', ''}, out
    assert {r[1] for r in rows if r[2] == 'group:g1'} == {'WALL-L, WALL-R'}, out
    assert all('WALL' not in r[1] and 'LONE' not in r[1] for r in rows if r[2] == 'group:g2'), out
    assert {r[1] for r in rows if r[2] == ''} == {'LONE'}, out
    assert out['total'] == out['listed'] > 0, out
    assert errors == [], errors

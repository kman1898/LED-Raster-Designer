"""A group is one wall on the Header/Footer tab: its bars run along the
wall's outer edge only.

The owner's report, 2026-12-01: a group CENTER of a 16 x 3 wall whose last
column has its two top cabinets set Blank, and Screen4, a 1 x 4 wall of half
height tiles laid over those blanks. Footer, then Auto: CENTER got its 16
bars along the bottom, and Screen4 got one of its own at its bottom edge,
in the middle of the wall over CENTER's bottom cabinet. 17 counted, not 16.

The ruling (grouped screens are one wall, 2026-11-08) read column by
column: a footer sits under the lowest cabinet shown in each column (a
header over the highest), whichever member owns it; a member whose edge is
inside the wall takes no bar there; a blank cabinet is not the edge.
Proved through Auto, Custom, the totals, the pull list, the binder, 3D and
the log, with side by side groups unchanged.

Run locally:
    python scripts/run_tests.py --files tests/test_group_bars_edge.py
"""

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# CENTER: 16 x 3 of 160 x 320, the top two cabinets of column 16 Blank,
# and Screen4, 1 x 4 of 160 x 160, over them (grouped as CENTER).
# PAIR: two 11 x 4 walls edge to edge. STEP: BIG, 8 x 2, and HANG, 1 x 3,
# over BIG's last column and hanging a panel below it. STACK: TOP, 4 x 1,
# standing on LOW, 4 x 1.
SEED_JS = """async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    proj.canvases = proj.canvases.slice(0, 1); proj.active_canvas_id = proj.canvases[0].id;
    delete proj.port_assignments; delete proj.pullSheet; delete proj.pullSheetEdits;
    delete proj.binder; delete proj.groupNameDisplay; delete proj.groupNameDisplayByView;
    delete proj.riggingTool;
    await j('PUT', '/api/project', proj);
    const base = {panelWatts: 200, flowPattern: 'tl-h', powerVoltage: 208, powerAmperage: 20,
                  powerFlowPattern: 'tl-v', powerOrganized: true, processorType: 'novastar-armor'};
    const add = (b) => j('POST', '/api/layer/add', {...base, ...b});
    await add({name: 'CENTER', columns: 16, rows: 3, cabinet_width: 160, cabinet_height: 320});
    await add({name: 'Screen4', columns: 1, rows: 4, cabinet_width: 160, cabinet_height: 160, offset_x: 2400});
    await add({name: 'PL', columns: 11, rows: 4, cabinet_width: 200, cabinet_height: 200, offset_y: 2000});
    await add({name: 'PR', columns: 11, rows: 4, cabinet_width: 200, cabinet_height: 200, offset_x: 2200, offset_y: 2000});
    await add({name: 'BIG', columns: 8, rows: 2, cabinet_width: 200, cabinet_height: 200, offset_y: 3600});
    await add({name: 'HANG', columns: 1, rows: 3, cabinet_width: 200, cabinet_height: 200, offset_x: 1400, offset_y: 3600});
    await add({name: 'TOP', columns: 4, rows: 1, cabinet_width: 200, cabinet_height: 200, offset_x: 3000, offset_y: 3600});
    await add({name: 'LOW', columns: 4, rows: 1, cabinet_width: 200, cabinet_height: 200, offset_x: 3000, offset_y: 3800});
    let p = await j('GET', '/api/project');
    const f = n => p.layers.find(l => l.name === n);
    // Blank (hidden) the top two cabinets of CENTER's last column
    const center = f('CENTER');
    const blanks = center.panels.filter(q => q.col === 15 && q.row < 2).map(q => ({id: q.id, hidden: true}));
    await j('POST', `/api/layer/${center.id}/panels/set_hidden`, {panels: blanks});
    p = await j('GET', '/api/project');
    const group = (id, name, names) => {
        names.forEach(n => { f(n).group_id = id; });
        p.groups.push({id, name, layer_ids: names.map(n => f(n).id), routeDataAsOne: false});
    };
    p.groups = [];
    group('gc', 'CENTER', ['CENTER', 'Screen4']);
    group('gp', 'PAIR', ['PL', 'PR']);
    group('gs', 'STEP', ['BIG', 'HANG']);
    group('gk', 'STACK', ['TOP', 'LOW']);
    await j('PUT', '/api/project', p);
    p = await j('GET', '/api/project');
    app.project = p;
    app.dedupeProjectLayers('group_bars_edge_setup');
    app._riggingCustomSize = 1;
    app._riggingPicked = null;
    app.renderLayers();
    window.canvasRenderer.render();
    app.resetHistory('Group Bars Edge Seed');
    return Object.fromEntries(app.project.layers.map(l => [l.name, l.id]));
}"""

OPTS = {'sheet': 'tabloid', 'palette': 'colour', 'sides': {'power': False, 'data': False},
        'scope': {'kind': 'show'}, 'cover': False, 'pull': True, 'hardware': False,
        'wiring': False, 'rigging': True, 'titleBlock': True}


@pytest.fixture()
def pg(e2e_server, pw_browser):
    ctx = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    ctx.add_init_script("try{localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/api/native-dialog/save-file', lambda r: r.fulfill(json={'path': None}))
    page.route('**/api/native-dialog/open-file', lambda r: r.fulfill(json={'path': None}))
    page.route('**/api/native-dialog/select-directory', lambda r: r.fulfill(json={'path': None}))
    page.goto(e2e_server, wait_until='domcontentloaded')
    page.wait_for_function("() => window.app && window.app._initialLoadComplete")
    page.wait_for_timeout(1200)
    page.ids = page.evaluate(SEED_JS)
    page.wait_for_timeout(300)
    page.evaluate("() => { const s = document.querySelector('#start-page'); if (s) s.style.display = 'none'; }")
    # the app's log lines, as they are sent
    page.evaluate("""() => {
        window.__logs = [];
        navigator.sendBeacon = (url, blob) => { blob.text().then(t => window.__logs.push(JSON.parse(t))); return true; };
    }""")
    page.errors = errors
    yield page
    ctx.close()
    assert not errors, errors


def tab(p, mode='rigging'):
    p.locator(f'.view-tab[data-mode="{mode}"]').click()
    p.wait_for_timeout(300)


def sel(p, *names):
    p.evaluate("(ids) => window.app.setSelectedLayersByIds(ids, ids[0])", [p.ids[n] for n in names])
    p.wait_for_timeout(150)


def bars(p, name, kind='footer'):
    """[[start, size], ...] stored on a screen, in its own panels."""
    return p.evaluate("([id, k]) => window.app.riggingPlaced(window.app.project.layers.find(x => x.id === id), k)"
                      ".map(b => [b.start, b.size])", [p.ids[name], kind])


def side(p, kind):
    p.locator(f'.rigging-mode-btn[data-mode="{kind}"]').click()
    p.wait_for_timeout(300)


def auto(p, name, kind, *sizes):
    """Select `name` (and so its group), pick the side, light only
    `sizes`, and press Auto."""
    sel(p, name)
    side(p, kind)
    p.evaluate("""(sizes) => { const a = window.app;
        a._riggingWithGroups(a._riggingScreens()).forEach(l => { l.riggingSizes = sizes; });
        a.refreshRiggingPanel(); }""", list(sizes))
    p.locator('#rigging-tool-picker [data-tool="auto"]').click()
    p.wait_for_timeout(350)


def total(p, kind='footer'):
    sel_id = '#rigging-total-count' if kind == 'header' else '#rigging-footer-total-count'
    return int(p.locator(sel_id).text_content())


def pull_rig(p):
    return p.evaluate("""() => window.app.buildPullSheet().totals.filter(t => t.side === 'rigging')
        .map(t => [t.type, t.qty])""")


def steps(p):
    return p.evaluate("() => window.app.history.length")


def toasts(p):
    return p.evaluate("() => [...document.querySelectorAll('#app-toast-host > div')].map(e => e.textContent)")


def logs(p, action):
    return [e['details'].get('_msg', '') for e in p.evaluate("() => window.__logs") if e['action'] == action]


def view(p, zoom=0.2):
    p.evaluate("""(z) => { const r = window.canvasRenderer; r.zoom = z; r.panX = 60; r.panY = 120; r.render(); }""", zoom)
    p.wait_for_timeout(100)


def zone_point(p, name, panel):
    """A client point in the middle of a screen's bar strip over its `panel`."""
    return p.evaluate("""([id, panel]) => { const r = window.canvasRenderer; r.render();
        const z = r._riggingZones.find(q => q.layerId === id);
        const b = r.canvas.getBoundingClientRect();
        return { x: b.left + z.x0 + z.dir * (panel + 0.5) * z.unitPx, y: b.top + (z.y0 + z.y1) / 2 }; }""",
                      [p.ids[name], panel])


def drawn(p, name):
    """The bars the tab draws for a screen: [(row, span), ...]."""
    return p.evaluate("""(id) => { const r = window.canvasRenderer; r.render();
        return (r._riggingHits || []).filter(h => h.layerId === id).map(h => [h.row, h.span]); }""", p.ids[name])


def stage(p, count=8):
    """The 3D tab's bars, by screen name and row."""
    tab(p, '3d')
    d = None
    for _ in range(40):
        d = p.evaluate("() => window.app._s3dDebug()")
        if d['loaded'] and len(d['screens']) >= count:
            break
        p.wait_for_timeout(250)
    return {s['name']: {r['row']: r for r in s['bars']} for s in d['screens']}


# ── The owner's wall ─────────────────────────────────────────────────────

def test_footer_auto_runs_along_the_walls_bottom_and_screen4_gets_none(pg):
    p = pg
    tab(p)
    auto(p, 'CENTER', 'footer', 1)
    # 16 singles along the wall's bottom, all CENTER's; none on Screen4
    assert bars(p, 'CENTER') == [[i, 1] for i in range(16)]
    assert bars(p, 'Screen4') == []
    assert total(p) == 16
    assert pull_rig(p) == [['Footer Bar - Single', 16]]
    assert not p.locator('#rigging-fit-warning').is_visible()
    # the tab draws 16 under CENTER and none at Screen4's bottom
    assert drawn(p, 'CENTER') == [['footer', 1]] * 16
    assert drawn(p, 'Screen4') == []
    # the log says it laid them along the group's wall edge
    said = logs(p, 'rigging_auto_bars')
    assert said and 'CENTER group footer: 16 bars' in said[-1], said
    assert "on 16 columns along the wall's bottom edge" in said[-1], said
    assert 'Screen4' not in said[-1], said
    # the binder's group sheet counts 16
    out = p.evaluate("""(o) => { const a = window.app;
        a.project.groupNameDisplayByView = { rigging: 'group' };
        const plan = a.planBinder(o);
        const i = plan.findIndex(x => x.title === 'CENTER - Header/Footer - Front View');
        const r = i < 0 ? null : a.renderBinderPage(o, i);
        return { titles: plan.filter(x => x.kind === 'rigging').map(x => x.title), texts: r && r.texts }; }""", OPTS)
    assert 'CENTER - Header/Footer - Front View' in out['titles'], out['titles']
    foot = out['texts'][out['texts'].index('FOOTER BARS'):]
    i = foot.index('Footer Bar - Single')
    assert foot[i + 1:i + 3] == ['1', '16'], foot
    # and Screen4's own sheet carries no footer bar
    sheet = p.evaluate("""(o) => { const a = window.app;
        a.project.groupNameDisplayByView = { rigging: 'screens' };
        const plan = a.planBinder(o);
        return plan.filter(x => x.kind === 'rigging').map(x => x.title); }""", OPTS)
    assert 'CENTER - Header/Footer - Front View' in sheet
    assert 'Screen4 - Header/Footer - Front View' not in sheet, sheet
    # 3D stands the 16 under CENTER and nothing under Screen4
    by = stage(p)
    assert by['CENTER']['footer']['slots'] == 16 and by['CENTER']['footer']['fits']
    assert 'footer' not in by.get('Screen4', {}), by.get('Screen4')


def test_a_saved_show_with_screen4s_bar_says_so_and_auto_fixes_it(pg):
    """The owner's show as saved: 16 on CENTER and one on Screen4. It opens
    as it was, says the bar is inside the wall, and Auto fits it."""
    p = pg
    tab(p)
    sel(p, 'CENTER')
    side(p, 'footer')
    p.evaluate("""(ids) => { const a = window.app;
        const c = a.project.layers.find(x => x.id === ids[0]), s = a.project.layers.find(x => x.id === ids[1]);
        c.riggingFooterBars = new Array(16).fill(1); s.riggingFooterBars = [1];
        c.riggingSizes = [1]; s.riggingSizes = [1];
        a.updateLayers([c, s], true, 'Old'); }""", [p.ids['CENTER'], p.ids['Screen4']])
    p.wait_for_timeout(400)
    assert bars(p, 'Screen4') == [[0, 1]]
    assert total(p) == 17
    assert p.locator('#rigging-fit-warning').is_visible()
    assert p.locator('#rigging-fit-text').text_content() == 'CENTER: footer bars sit inside the wall, off its bottom edge.'
    # the pull rows say so too
    rows = p.evaluate("""() => window.app.buildPullSheet().totals.filter(t => t.side === 'rigging').map(t => t.label)""")
    assert rows and all('no longer fit' in r for r in rows), rows
    p.locator('#rigging-fit-auto').click()
    p.wait_for_timeout(400)
    assert bars(p, 'Screen4') == []
    assert bars(p, 'CENTER') == [[i, 1] for i in range(16)]
    assert total(p) == 16
    assert not p.locator('#rigging-fit-warning').is_visible()


def test_header_auto_crosses_onto_screen4_over_the_blank_cabinets(pg):
    """For a header the blank cabinets are not the edge: column 16's top
    is Screen4's, and the row runs across onto it."""
    p = pg
    tab(p)
    auto(p, 'CENTER', 'header', 1)
    assert bars(p, 'CENTER', 'header') == [[i, 1] for i in range(15)]
    assert bars(p, 'Screen4', 'header') == [[0, 1]]
    assert total(p, 'header') == 16
    assert not p.locator('#rigging-fit-warning').is_visible()
    # doubles: the last one straddles from CENTER onto Screen4
    auto(p, 'CENTER', 'header', 2)
    assert bars(p, 'CENTER', 'header') == [[i, 2] for i in range(0, 16, 2)]
    assert bars(p, 'Screen4', 'header') == []
    assert total(p, 'header') == 8
    # 3D: CENTER stands 15 columns of it, Screen4 the 16th
    by = stage(p)
    assert by['CENTER']['header']['slots'] == 15
    assert by['Screen4']['header']['slots'] == 1


# ── Every other shape of group ───────────────────────────────────────────

def test_a_side_by_side_group_is_unchanged(pg):
    p = pg
    tab(p)
    auto(p, 'PL', 'header', 2)
    assert bars(p, 'PL', 'header') == [[i, 2] for i in range(0, 12, 2)]
    assert p.evaluate("(id) => window.app.project.layers.find(x => x.id === id).riggingBarStarts", p.ids['PL']) is None
    assert bars(p, 'PR', 'header') == [[i, 2] for i in range(1, 11, 2)]
    assert total(p, 'header') == 11
    said = logs(p, 'rigging_auto_bars')
    assert said and "PAIR group header: 11 bars" in said[-1] and "on 22 columns along the wall's top edge" in said[-1], said


def test_a_stepped_bottom_takes_bars_at_each_height(pg):
    """HANG over BIG's last column hangs a panel lower: the bottom edge
    steps there. BIG's bars stop at the step and HANG takes its own."""
    p = pg
    tab(p)
    auto(p, 'BIG', 'footer', 1)
    assert bars(p, 'BIG') == [[i, 1] for i in range(7)]
    assert bars(p, 'HANG') == [[0, 1]]
    assert total(p) == 8
    # singles and doubles: BIG's 7 columns take one single and 3 doubles
    auto(p, 'BIG', 'footer', 1, 2)
    big = bars(p, 'BIG')
    assert sum(s for _, s in big) == 7 and all(a + s <= 7 for a, s in big), big
    assert bars(p, 'HANG') == [[0, 1]]
    assert not p.locator('#rigging-fit-warning').is_visible()
    # the header: BIG and HANG share the top, one bar to each of 8 columns
    auto(p, 'BIG', 'header', 1)
    head = bars(p, 'BIG', 'header') + [[7, s] for _, s in bars(p, 'HANG', 'header')]
    assert sorted(head) == [[i, 1] for i in range(8)], head
    assert total(p, 'header') == 8
    assert not p.locator('#rigging-fit-warning').is_visible()


def test_a_stacked_group_bars_only_its_outer_edges(pg):
    p = pg
    tab(p)
    auto(p, 'TOP', 'footer', 2)
    assert bars(p, 'LOW') == [[0, 2], [2, 2]]
    assert bars(p, 'TOP') == []
    auto(p, 'TOP', 'header', 2)
    assert bars(p, 'TOP', 'header') == [[0, 2], [2, 2]]
    assert bars(p, 'LOW', 'header') == []
    assert total(p, 'header') == 2


# ── Custom ──────────────────────────────────────────────────────────────

def test_custom_refuses_a_bar_in_the_middle_of_the_wall(pg):
    p = pg
    tab(p)
    view(p)
    sel(p, 'CENTER')
    side(p, 'footer')
    p.locator('.rigging-tool-btn[data-tool="custom"]').click()
    p.locator('#rigging-size-picker [data-size="1"]').click()
    p.wait_for_timeout(150)
    n = steps(p)
    # Screen4's bottom strip lies over CENTER's cabinets: no ghost, and a
    # click there lays nothing and says why
    pt = zone_point(p, 'Screen4', 0)
    p.mouse.move(pt['x'], pt['y'])
    p.wait_for_timeout(150)
    assert p.evaluate("() => window.app._riggingGhost") is None
    p.mouse.down()
    p.mouse.up()
    p.wait_for_timeout(300)
    assert bars(p, 'Screen4') == [] and bars(p, 'CENTER') == []
    assert steps(p) == n
    said = [t for t in toasts(p) if 'Footer bars run along the bottom edge of the CENTER wall' in t]
    assert said and 'The bottom of Screen4 is inside the wall here.' in said[0], toasts(p)
    assert any('inside the CENTER wall' in m for m in logs(p, 'rigging_bar_refused'))
    # CENTER's own strip under column 16 is the wall's edge: it lays there
    pt = zone_point(p, 'CENTER', 15)
    p.mouse.move(pt['x'], pt['y'])
    p.mouse.down()
    p.mouse.up()
    p.wait_for_timeout(300)
    assert bars(p, 'CENTER') == [[15, 1]] and bars(p, 'Screen4') == []
    assert total(p) == 1
    assert steps(p) == n + 1
    # a drag along CENTER's strip stays on the edge
    a, b = zone_point(p, 'CENTER', 10), zone_point(p, 'CENTER', 15)
    p.mouse.move(a['x'], a['y'])
    p.mouse.down()
    p.mouse.move(b['x'], b['y'], steps=8)
    p.mouse.up()
    p.wait_for_timeout(300)
    assert bars(p, 'CENTER') == [[i, 1] for i in range(10, 16)]
    assert bars(p, 'Screen4') == []


def test_custom_on_a_stepped_bottom_keeps_off_the_hanging_screen(pg):
    """BIG's strip under its last column runs over HANG, which hangs lower:
    refused there, laid beside it."""
    p = pg
    tab(p)
    view(p, 0.1)
    sel(p, 'BIG')
    side(p, 'footer')
    p.locator('.rigging-tool-btn[data-tool="custom"]').click()
    p.locator('#rigging-size-picker [data-size="1"]').click()
    p.wait_for_timeout(150)
    pt = zone_point(p, 'BIG', 7)
    p.mouse.move(pt['x'], pt['y'])
    p.mouse.down()
    p.mouse.up()
    p.wait_for_timeout(300)
    assert bars(p, 'BIG') == [] and bars(p, 'HANG') == []
    assert any('The bottom of BIG is inside the wall here.' in t for t in toasts(p)), toasts(p)
    pt = zone_point(p, 'HANG', 0)
    p.mouse.move(pt['x'], pt['y'])
    p.mouse.down()
    p.mouse.up()
    p.wait_for_timeout(300)
    assert bars(p, 'HANG') == [[0, 1]] and bars(p, 'BIG') == []

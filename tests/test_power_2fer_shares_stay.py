"""A 2fer made by hand stays on its columns when another circuit is redrawn.

Matt, 2026-12-01 (1.7.0-beta.11): "when i tried to make these 2 fers it got
all messed up ... The very first panel stayed as a three fur, and then when
I went to edit something else, it changed something else into doing either
a double two fur, or it was a four fur."

The wall, rebuilt here in generic form: a screen 15 columns by 3 rows of
250 W cabinets on 208 V x 20 A (held to 16 A, so one circuit takes three
columns), cabled top-down, sharing through splitters at 3fer, grouped with
a one-column screen of four half-height cabinets on its right. The walk
makes five 3fers and the side column alone.

His steps, and what the app did before this fix:

1. Alt+click circuit 1: it is taken over, a 3fer of columns 1-3.
2. "2fer this screen": the other 13 columns are paired 4-5, 6-7 ... 14-15,
   the side column alone. Circuit 1 stays a 3fer: the batch never deals a
   circuit redrawn by hand (an open question for the owner, not changed).
3. Clicks on R2C7 and R3C7 (circuit 1's redraw still open) are refused:
   they are on circuit VX1-3. By design, a redraw never takes another
   circuit's cabinets.
4. Alt+click circuit 6 (columns 12-13): circuit 1 is let go (unchanged)
   and circuit 6 taken over. The stored 2fers named runs by their place in
   the walk, which leaves out a redrawn circuit's cabinets, so every 2fer
   moved: circuit 1 came back as a 2fer of columns 1-2, each circuit after
   it moved a column left, and one 2fer took columns 11 and 14, its legs
   either side of circuit 6 - "a double 2fer, or a 4fer".

The rulings: editing one circuit never changes another circuit's ways; a
circuit taken over keeps its runs; a 2fer never jumps over another circuit.
Every log line says what the user saw: the share verbs and the redraws name
each circuit they changed, its ways and its legs.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_power_2fer_shares_stay.py
"""

import json
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_nfer_custom_rulings import (  # noqa: E402,F401 - fixtures
    _guard, page, landed, pt, alt_click, menu_at, take, history,
)


# The wall above: CENTER (`cols` x 3), with `side` a 1 x 4 screen of
# half-height cabinets on its right, grouped as one wall when `group`.
# Its two multis plugged into a distro named VX, as in the report.
BUILD_JS = """async ([cols, side, group]) => {
    const app = window.app, r = window.canvasRenderer, nf = window.__nf;
    await app._layerSavesSettled();
    await fetch('/api/project/new', { method: 'POST' });
    const centre = await nf.j('POST', '/api/layer/add', {
        name: 'CENTER', columns: cols, rows: 3, cabinet_width: 200, cabinet_height: 200,
        offset_x: 0, offset_y: 0 });
    const ids = [centre.id];
    if (side) {
        const s = await nf.j('POST', '/api/layer/add', {
            name: 'Side', columns: 1, rows: 4, cabinet_width: 200, cabinet_height: 200,
            offset_x: cols * 200, offset_y: 0 });
        ids.push(s.id);
        const p0 = await nf.j('GET', '/api/project');
        const sl = p0.layers.find(l => l.id === s.id);
        await nf.j('POST', `/api/layer/${s.id}/panels/set_half_tile`,
            { panels: sl.panels.map(q => ({ id: q.id, halfTile: 'height' })) });
    }
    const shape = (l) => Object.assign(l, {
        powerFlowPattern: 'tl-v', lastPowerFlowPattern: 'tl-v',
        powerCustomPath: false, powerOrganized: true, powerMaximize: false,
        powerVoltage: 208, powerAmperage: 20, panelWatts: 250,
        powerCustomPaths: {}, powerCustomIndex: 1, powerCustomOverrides: [],
        powerSplitters: { enabled: true, maxWays: 3, manual: { merge: [], split: [] } },
        locked: false,
    }, group ? { group_id: 'gC' } : {});
    const p = await nf.j('GET', '/api/project');
    p.layers.forEach(l => { if (ids.includes(l.id)) shape(l); });
    p.groups = group ? [{ id: 'gC', name: 'CENTER', layer_ids: ids }] : [];
    await nf.j('PUT', '/api/project', p);
    app.project = await nf.j('GET', '/api/project');
    app.dedupeProjectLayers('power_2fer_shares_stay');
    app.project.layers.forEach(l => { if (ids.includes(l.id)) shape(l); });
    const first = app.project.layers.find(l => l.id === ids[0]);
    const d = app.addDistro({ name: 'VX' });
    first.powerSocaDistro = { 1: d.id, 2: d.id };
    first.powerSocaNumber = { 1: 1, 2: 2 };
    app.currentLayer = first;
    app.selectedLayerIds = new Set([first.id]);
    app.lastSelectedLayerId = first.id;
    app._overrideEditing = null;
    app._sweepSelection = null;
    if (app.powerCustomSelection) app.powerCustomSelection.clear();
    app._circuitTailCache = null;
    r.zoom = 0.3; r.panX = 40; r.panY = 60;
    app.updateLayers(app.project.layers.filter(l => ids.includes(l.id)));
    app.renderLayers();
    app.loadLayerToInputs();
    app.resetHistory('Initial State');
    r.render();
    return ids;
}"""

# Each circuit as it is drawn: its label, its legs (each leg the 1-based
# columns it covers, another screen's column named), and whether it is
# taken over.
READ_JS = """(id) => {
    const app = window.app;
    app._circuitTailCache = null;
    const l = window.__nf.layer(id);
    return app.screenCircuits(l).map(c => {
        let off = 0;
        const legs = (c.branches || [c.panels]).map(b => {
            const on = (c.layers || []).slice(off, off + b.length);
            off += b.length;
            return [...new Set(b.map((p, i) => {
                const m = on[i] || l;
                return m.id === l.id ? `C${p.col + 1}` : `${m.name} C${p.col + 1}`;
            }))].join('+');
        });
        return { num: c.num, label: app.getPowerCircuitLabel(l, c.num), legs,
                 taken: app.isRunOverridden(l, 'power', c.num) };
    });
}"""

# Every app log line the page sends from here on, as [event, message].
LOG_JS = """() => {
    window.__said = [];
    if (window.__logWrapped) return;
    const real = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => {
        if (String(url).includes('/api/log') && data && data.text) {
            data.text().then(t => {
                try {
                    const j = JSON.parse(t);
                    window.__said.push([j.action, (j.details || {})._msg || '']);
                } catch (e) { /* not a log line */ }
            });
        }
        return real(url, data);
    };
    window.__logWrapped = true;
}"""

TOAST_JS = """() => {
    window.__toasts = [];
    const app = window.app;
    if (app.__toastsWrapped) return;
    const real = app._toast;
    app._toast = function (m, ...rest) {
        window.__toasts.push(String(m));
        return real.call(this, m, ...rest);
    };
    app.__toastsWrapped = true;
}"""


def build(pg, cols=15, side=True, group=True):
    ids = pg.evaluate(BUILD_JS, [cols, side, group])
    landed(pg)
    pg.evaluate(LOG_JS)
    pg.evaluate(TOAST_JS)
    return ids


def drawn(pg, lid):
    """{label: (legs, taken)} for every circuit of the wall."""
    return {c['label']: (c['legs'], c['taken']) for c in pg.evaluate(READ_JS, lid)}


def said(pg, event):
    """The messages of every `event` line sent since the build (each line's
    body is read from its beacon, which takes a task)."""
    pg.wait_for_function("() => (window.__said || []).length > 0")
    pg.evaluate("() => new Promise(r => setTimeout(r, 0))")
    return [m for a, m in pg.evaluate("() => window.__said || []") if a == event]


def assert_sound(state, max_ways=3):
    """No circuit wider than the splitters allow, and none whose legs
    reach over a column another circuit holds."""
    owner = {}
    for label, (legs, _) in state.items():
        assert len(legs) <= max_ways, (label, legs)
        for leg in legs:
            for col in leg.split('+'):
                owner[col] = label
    for label, (legs, _) in state.items():
        cols = sorted(int(c[1:]) for leg in legs for c in leg.split('+')
                      if c.startswith('C'))
        if not cols:
            continue
        between = {owner.get(f'C{k}') for k in range(cols[0], cols[-1] + 1)} - {label}
        assert not between, f'{label} {legs} reaches over {between}'


# What 2fer Screen draws with circuit 1 taken over (step 2).
AFTER_2FER = {
    'VX1-1': (['C1', 'C2', 'C3'], True),
    'VX1-2': (['C4', 'C5'], False),
    'VX1-3': (['C6', 'C7'], False),
    'VX1-4': (['C8', 'C9'], False),
    'VX1-5': (['C10', 'C11'], False),
    'VX1-6': (['C12', 'C13'], False),
    'VX2-1': (['C14', 'C15'], False),
}


def matts_steps(pg, lid, last):
    """Steps 1-3 of the report: Alt circuit 1, 2fer this screen, then the
    two refused clicks on column 7. `last` is the last column's leg."""
    alt_click(pg, pt(pg, lid, 1, 1))
    s = drawn(pg, lid)
    assert s['VX1-1'] == (['C1', 'C2', 'C3'], True), s
    menu = menu_at(pg, pt(pg, lid, 1, 8))
    assert menu['n0'] and menu['n0']['label'].startswith('2fer this screen'), menu
    take(pg, 'hw-batch-n0')
    s = drawn(pg, lid)
    want = dict(AFTER_2FER, **{'VX2-2': ([last], False)})
    assert s == want, s
    for row in (1, 2):
        p = pt(pg, lid, row, 6)
        pg.mouse.click(p['x'], p['y'])
        landed(pg)
    refused = pg.evaluate("() => window.__toasts")
    assert refused == [f'Cabinet R{r}C7 is already wired to circuit VX1-3. '
                       'Clear it from circuit VX1-3 first.' for r in (2, 3)], refused
    assert drawn(pg, lid) == want
    return want


@pytest.mark.parametrize('shape', ['group', 'alone'])
def test_redrawing_another_circuit_leaves_every_2fer_where_it_was(page, shape):
    """Step 4: Alt+click circuit 6. Circuit 1 goes back to the walk as the
    3fer it was, circuit 6 is taken over as the 2fer it was, and every
    other circuit draws exactly what it drew. Before the fix every 2fer
    moved a column and VX2-1 took columns 11 and 14 over circuit 6. The
    same on a screen of its own, 16 columns wide: the group and the
    half-height column play no part."""
    group = shape == 'group'
    ids = build(page, cols=15 if group else 16, side=group, group=group)
    lid = ids[0]
    want = matts_steps(page, lid, 'Side C1' if group else 'C16')
    alt_click(page, pt(page, lid, 1, 11))
    s = drawn(page, lid)
    expect = dict(want, **{'VX1-1': (['C1', 'C2', 'C3'], False),
                           'VX1-6': (['C12', 'C13'], True)})
    assert s == expect, s
    assert_sound(s)
    assert history(page)[-1] == 'Override Circuit', history(page)
    tags = page.evaluate("() => window.__nf.tags()")
    assert sorted(tags) == ['2fer'] * 6 + ['3fer'], tags
    # Esc ends the redraw unchanged: still the same wall
    page.keyboard.press('Escape')
    landed(page)
    assert drawn(page, lid) == dict(expect, **{'VX1-6': (['C12', 'C13'], False)})
    assert page._nf_errors == []


def test_a_share_under_a_redraw_comes_back_when_it_is_let_go(page):
    """Circuit 6 taken over, then "Remove 2fers from this screen" (which
    leaves a redrawn circuit alone): every other circuit is plain. Esc lets
    circuit 6 go unchanged, and it is still the 2fer of columns 12-13 it
    was when it was taken over. Before the fix it came back as two plain
    circuits and the two columns after it were joined instead."""
    lid = build(page)[0]
    matts_steps(page, lid, 'Side C1')
    alt_click(page, pt(page, lid, 1, 11))
    menu = menu_at(page, pt(page, lid, 1, 4))
    assert menu['shown'], menu
    take(page, 'hw-batch-unshare')
    shared = [v for v in drawn(page, lid).values() if len(v[0]) > 1]
    assert shared == [(['C12', 'C13'], True)], shared
    page.keyboard.press('Escape')
    landed(page)
    s = drawn(page, lid)
    shared = [v for v in s.values() if len(v[0]) > 1]
    assert shared == [(['C12', 'C13'], False)], s
    assert_sound(s)
    assert page._nf_errors == []


def test_a_3fer_whose_middle_leg_is_redrawn_never_reaches_over_it(page):
    """3fer this screen on 9 columns, then circuit 2 (columns 4-6) is
    redrawn down column 5 alone: columns 4 and 6 are each a circuit of
    their own, never one 2fer reaching over column 5."""
    lid = build(page, cols=9, side=False, group=False)[0]
    menu = menu_at(page, pt(page, lid, 1, 1))
    assert menu['n1'] and menu['n1']['label'].startswith('3fer this screen'), menu
    take(page, 'hw-batch-n1')
    assert [v[0] for v in drawn(page, lid).values()] == [
        ['C1', 'C2', 'C3'], ['C4', 'C5', 'C6'], ['C7', 'C8', 'C9']]
    page.evaluate("""(id) => { const a = window.app, l = window.__nf.layer(id);
        a.overrideRun(l, 'power', 2);
        l.powerCustomPaths[2] = [0, 1, 2].map(r => ({ row: r, col: 4 }));
        a.saveState('Power Custom Path Edit');
        a.updateLayers([l]); }""", lid)
    landed(page)
    page.locator('#main-canvas').hover()
    page.keyboard.press('Escape')
    landed(page)
    s = drawn(page, lid)
    assert_sound(s)
    legs = sorted(v[0] for v in s.values())
    assert legs == sorted([['C1', 'C2', 'C3'], ['C4'], ['C5'], ['C6'],
                           ['C7', 'C8', 'C9']]), s
    assert page._nf_errors == []


def test_the_log_names_each_circuit_its_ways_and_legs(page):
    """Matt's rule: every log line lets us see what the user saw. The
    2fer Screen line names each circuit it made and the circuit it left
    alone; the take-over names the circuit taken and the one let go."""
    lid = build(page)[0]
    matts_steps(page, lid, 'Side C1')
    taken = said(page, 'override_run')
    assert taken == [f'Override Circuit on CENTER (#{lid}): VX1-1: 3fer, columns 1, 2 '
                     'and 3 (redrawn); no other circuit changed'], taken
    dealt = said(page, 'power_shares_dealt')
    assert dealt == [
        f'2fer Screen on CENTER (#{lid}): left as redrawn by hand: VX1-1: 3fer, '
        'columns 1, 2 and 3 (redrawn); 6 other circuits changed: '
        'VX1-2: 2fer, columns 4 and 5; VX1-3: 2fer, columns 6 and 7; '
        'VX1-4: 2fer, columns 8 and 9; VX1-5: 2fer, columns 10 and 11; '
        'VX1-6: 2fer, columns 12 and 13; VX2-1: 2fer, columns 14 and 15'], dealt
    page.evaluate("() => { window.__said = []; }")
    alt_click(page, pt(page, lid, 1, 11))
    let_go = said(page, 'override_unchanged_released')
    assert let_go == [f'Return Circuit To Auto on CENTER (#{lid}): VX1-1: 3fer, columns '
                      '1, 2 and 3 (redrawn) went back to automatic, redrawn without a '
                      'change; no other circuit changed'], let_go
    taken = said(page, 'override_run')
    assert taken == [f'Override Circuit on CENTER (#{lid}): VX1-6: 2fer, columns 12 and 13 '
                     '(redrawn); 1 other circuit changed: VX1-1: 3fer, columns 1, 2 and 3'], taken
    for line in let_go + taken + dealt:
        assert '—' not in line and '–' not in line and ' - ' not in line, line
    assert page._nf_errors == []


# ── a show saved before this fix ──────────────────────────────────────────

def open_file(pg, project):
    """File > Open with `project`, the way the user does it."""
    pg.evaluate("""() => {
        window.__loaded = false;
        const el = document.getElementById('status-message');
        const mo = new MutationObserver(() => {
            if (el.textContent === 'Project loaded') { window.__loaded = true; mo.disconnect(); }
        });
        mo.observe(el, { childList: true, characterData: true, subtree: true });
    }""")
    with pg.expect_file_chooser() as chooser:
        pg.evaluate("() => window.app.loadProjectFromFile()")
    chooser.value.set_files({'name': 'shares.json', 'mimeType': 'application/json',
                             'buffer': json.dumps(project).encode('utf-8')})
    pg.wait_for_function("() => window.__loaded === true")
    landed(pg)


def test_an_older_shows_2fers_stay_put_when_a_redraw_is_let_go(page):
    """A show saved by beta.11 right after step 2: circuit 1 taken over,
    the 2fers stored the old way. Its 2fers are pinned to their columns as
    it opens, so circuit 1, which is the walk's own 3fer, is let go as an
    unchanged redraw (the rule of 2026-11-03, said in a toast) and every
    2fer stays where it was saved; taking circuit 6 over and letting it go
    moves nothing either. Before the fix circuit 1 stayed taken over (the
    walk without it read the 2fers three columns left), and letting it go
    moved every 2fer."""
    lid = build(page)[0]
    matts_steps(page, lid, 'Side C1')
    project = page.evaluate("""async (id) => {
        await window.app._layerSavesSettled();
        const p = await (await fetch('/api/project')).json();
        const l = p.layers.find(x => x.id === id);
        // as beta.11 stored it: no anchors
        delete l.powerSplitters.manual.anchors;
        p.app_version = '1.7.0-beta.11';
        return p;
    }""", lid)
    centre = next(l for l in project['layers'] if l['id'] == lid)
    assert centre['powerSplitters']['manual']['merge'] == [
        [1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]]
    page.evaluate("() => { window.__toasts = []; }")
    open_file(page, project)
    lid = page.evaluate("() => window.app.project.layers.find(l => l.name === 'CENTER').id")
    want = dict(AFTER_2FER, **{'VX1-1': (['C1', 'C2', 'C3'], False),
                               'VX2-2': (['Side C1'], False)})
    s = drawn(page, lid)
    assert s == want, s
    assert any('redrawn without a change' in t for t in page.evaluate("() => window.__toasts")), (
        page.evaluate("() => window.__toasts"))
    saved = page.evaluate("""async (id) => {
        await window.app._layerSavesSettled();
        const p = await (await fetch('/api/project')).json();
        return p.layers.find(x => x.id === id).powerSplitters.manual.anchors || null;
    }""", lid)
    assert saved and len(saved['merge']) == 6, saved
    if page.evaluate("() => window.canvasRenderer.viewMode") != 'power':
        page.locator('[data-mode="power"]').click()
        landed(page)
    # the view the build left, where the cabinets are on the canvas
    page.evaluate("""() => { const r = window.canvasRenderer;
        r.zoom = 0.3; r.panX = 40; r.panY = 60; r.render(); }""")
    alt_click(page, pt(page, lid, 1, 11))
    assert drawn(page, lid) == dict(want, **{'VX1-6': (['C12', 'C13'], True)})
    page.keyboard.press('Escape')
    landed(page)
    s = drawn(page, lid)
    assert s == want, s
    assert_sound(s)
    assert page._nf_errors == []

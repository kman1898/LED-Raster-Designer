"""2fers made by hand: what a redraw and the batch button do to them.

Matt, 2026-12-01 (1.7.0-beta.11): "when i tried to make these 2 fers it got
all messed up ... The very first panel stayed as a three fur, and then when
I went to edit something else, it changed something else into doing either
a double two fur, or it was a four fur."

The wall, rebuilt here in generic form: a screen 15 columns by 3 rows of
250 W cabinets on 208 V x 20 A (held to 16 A, so one circuit takes three
columns), cabled top-down, sharing through splitters at 3fer, grouped with
a one-column screen of four half-height cabinets on its right. The walk
makes five 3fers and the side column alone.

His steps: Alt+click circuit 1 (it is taken over, a 3fer of columns 1-3),
"2fer this screen", then Alt+click circuit 6. Before the fix the batch left
circuit 1 a 3fer, and the second Alt+click moved every 2fer a column: the
stored 2fers named runs by their place in the walk, which leaves out a
redrawn circuit's cabinets. One 2fer took columns 11 and 14, its legs
either side of circuit 6, "a double 2fer, or a 4fer".

The rulings this pins:

- Editing one circuit never changes another circuit's ways: a 2fer made by
  hand is stored against its columns, so taking a circuit over or letting
  one go leaves every other share where it was.
- "2fer this screen" puts a circuit taken over without a change back to
  automatic and pairs it with the rest (his circuit 1 becomes columns 1-2,
  then 3-4 and on). A circuit really redrawn stays as drawn, and the menu
  and the log name it: "VX1-1 is redrawn by hand and stays".
- A redraw that takes one leg of a share: "reorder all columns after". The
  shares from the first free leg on are dealt again from there, the leg
  left over joining them; the shares before it stay; nothing pairs across
  a redrawn circuit. Rows on a wall cabled across, the same.
- Every log line says what the user saw: each circuit a share verb or a
  redraw changed, its ways and its legs.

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


# The wall above: CENTER (`cols` x `rows`, cabled by `pattern`), with
# `side` a 1 x 4 screen of half-height cabinets on its right, grouped as
# one wall when `group`. Its multis read VX1, VX2: named by the label
# template VX1-#, or, with `plug`, plugged into a distro named VX. A re-plan
# unplugs the circuits it changes (owner, 2026-12-01), so the share tests
# run on the template and the plugged wall has its own test below.
BUILD_JS = """async ([cols, rows, pattern, side, group, plug]) => {
    const app = window.app, r = window.canvasRenderer, nf = window.__nf;
    await app._layerSavesSettled();
    await fetch('/api/project/new', { method: 'POST' });
    const centre = await nf.j('POST', '/api/layer/add', {
        name: 'CENTER', columns: cols, rows, cabinet_width: 200, cabinet_height: 200,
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
        powerFlowPattern: pattern, lastPowerFlowPattern: pattern,
        powerCustomPath: false, powerOrganized: true, powerMaximize: false,
        powerVoltage: 208, powerAmperage: 20, panelWatts: 250,
        powerCustomPaths: {}, powerCustomIndex: 1, powerCustomOverrides: [],
        powerSplitters: { enabled: true, maxWays: 3, manual: { merge: [], split: [] } },
        powerLabelTemplate: plug ? 'S1-#' : 'VX1-#',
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
    if (plug) {
        const d = app.addDistro({ name: 'VX' });
        first.powerSocaDistro = { 1: d.id, 2: d.id };
        first.powerSocaNumber = { 1: 1, 2: 2 };
    }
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
# columns it covers, or rows with `rows`, another screen's named), and
# whether it is taken over.
READ_JS = """([id, rows]) => {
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
                const at = rows ? `R${p.row + 1}` : `C${p.col + 1}`;
                return m.id === l.id ? at : `${m.name} ${at}`;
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

# Redraw circuit `num` down `lines` alone (0-based columns, or rows with
# `rows`), every line after the first its own run, then end the redraw.
REDRAW_JS = """([id, num, lines, rows]) => {
    const a = window.app, l = window.__nf.layer(id);
    a.overrideRun(l, 'power', num);
    const across = rows ? l.columns : l.rows;
    l.powerCustomPaths[num] = lines.flatMap((line, k) =>
        Array.from({ length: across }, (_, i) => Object.assign(
            rows ? { row: line, col: i } : { row: i, col: line },
            k > 0 && i === 0 ? { branch: true } : {})));
    a.saveState('Power Custom Path Edit');
    a.updateLayers([l]);
}"""


def build(pg, cols=15, side=True, group=True, rows=3, pattern='tl-v', plug=False):
    ids = pg.evaluate(BUILD_JS, [cols, rows, pattern, side, group, plug])
    landed(pg)
    pg.evaluate(LOG_JS)
    pg.evaluate(TOAST_JS)
    return ids


def drawn(pg, lid, rows=False):
    """{label: (legs, taken)} for every circuit of the wall."""
    return {c['label']: (c['legs'], c['taken'])
            for c in pg.evaluate(READ_JS, [lid, rows])}


def legs_of(state):
    return [v[0] for v in state.values()]


def redraw(pg, lid, num, lines, rows=False):
    """Alt-redraw circuit `num` down `lines` and end it with Esc."""
    pg.evaluate(REDRAW_JS, [lid, num, lines, rows])
    landed(pg)
    pg.locator('#main-canvas').hover()
    pg.keyboard.press('Escape')
    landed(pg)


def said(pg, event):
    """The messages of every `event` line sent since the build (each line's
    body is read from its beacon, which takes a task)."""
    pg.wait_for_function("() => (window.__said || []).length > 0")
    pg.evaluate("() => new Promise(r => setTimeout(r, 0))")
    return [m for a, m in pg.evaluate("() => window.__said || []") if a == event]


def assert_sound(state, max_ways=3):
    """No circuit wider than the splitters allow, and none whose legs
    reach over a line another circuit holds."""
    owner = {}
    for label, (legs, _) in state.items():
        assert len(legs) <= max_ways, (label, legs)
        for leg in legs:
            for at in leg.split('+'):
                owner[at] = label
    for label, (legs, _) in state.items():
        own = [at for leg in legs for at in leg.split('+') if at[:1] in 'CR' and ' ' not in at]
        if not own:
            continue
        axis = own[0][0]
        ns = sorted(int(at[1:]) for at in own)
        between = {owner.get(f'{axis}{k}') for k in range(ns[0], ns[-1] + 1)} - {label}
        assert not between, f'{label} {legs} reaches over {between}'


# "2fer this screen" on the wall: circuit 1, taken over without a change,
# is back to automatic and paired with the rest.
PAIRED = {
    'VX1-1': (['C1', 'C2'], False),
    'VX1-2': (['C3', 'C4'], False),
    'VX1-3': (['C5', 'C6'], False),
    'VX1-4': (['C7', 'C8'], False),
    'VX1-5': (['C9', 'C10'], False),
    'VX1-6': (['C11', 'C12'], False),
    'VX2-1': (['C13', 'C14'], False),
    'VX2-2': (['C15', 'Side C1'], False),
}


def two_fer_screen(pg, lid, at=(1, 8)):
    """Right-click the wall and take "2fer this screen"; the entry's title."""
    menu = menu_at(pg, pt(pg, lid, *at))
    assert menu['n0'] and menu['n0']['label'].startswith('2fer this screen'), menu
    take(pg, 'hw-batch-n0')
    return menu['n0']


def matts_steps(pg, lid):
    """Alt circuit 1, then 2fer this screen."""
    alt_click(pg, pt(pg, lid, 1, 1))
    assert drawn(pg, lid)['VX1-1'] == (['C1', 'C2', 'C3'], True)
    return two_fer_screen(pg, lid)


# ── the batch button and a circuit taken over ─────────────────────────────

def test_2fer_screen_pairs_a_circuit_taken_over_without_a_change(page):
    """Matt's steps 1 and 2: circuit 1, taken over with Alt and not
    changed, goes back to automatic and is paired with the rest: columns
    1-2, then 3-4 and on, the last column with the side screen's. The menu
    says so before it is taken, and it is one undo step. Before the fix
    circuit 1 stayed a 3fer and the pairs started at column 4."""
    lid = build(page)[0]
    alt_click(page, pt(page, lid, 1, 1))
    assert drawn(page, lid)['VX1-1'] == (['C1', 'C2', 'C3'], True)
    entry = two_fer_screen(page, lid)
    assert entry['label'] == '2fer this screen (8 × 2fer)', entry
    assert ('VX1-1 was taken over without a change, so it goes back to automatic '
            'and is dealt too.') in entry['title'], entry
    s = drawn(page, lid)
    assert s == PAIRED, s
    assert page.evaluate("() => window.app._overrideEditing") is None
    assert history(page)[-2:] == ['Override Circuit', '2fer Screen'], history(page)
    page.evaluate("() => window.app.undo()")
    landed(page)
    s = drawn(page, lid)
    assert s['VX1-1'] == (['C1', 'C2', 'C3'], True), s
    assert page._nf_errors == []


def test_2fer_screen_leaves_a_redrawn_circuit_as_drawn_and_names_it(page):
    """Circuit 1 really redrawn (down column 1 alone): 2fer this screen
    leaves it as drawn, says "VX1-1 is redrawn by hand and stays", and
    pairs from column 2."""
    lid = build(page)[0]
    redraw(page, lid, 1, [0])
    assert drawn(page, lid)['VX1-1'] == (['C1'], True)
    entry = two_fer_screen(page, lid)
    assert 'VX1-1 is redrawn by hand and stays.' in entry['title'], entry
    assert 'without a change' not in entry['title'], entry
    s = drawn(page, lid)
    assert s['VX1-1'] == (['C1'], True), s
    assert sorted(legs_of(s)) == sorted([['C1'], ['C2', 'C3'], ['C4', 'C5'], ['C6', 'C7'],
                                         ['C8', 'C9'], ['C10', 'C11'], ['C12', 'C13'],
                                         ['C14', 'C15'], ['Side C1']]), s
    assert_sound(s)
    assert page._nf_errors == []


# ── the steps with the multis plugged into VX ────────────────────────────

PLUG_JS = """(id) => {
    const app = window.app, l = window.__nf.layer(id);
    const d = app.getDistros().find(x => x.name === 'VX');
    app.setSocaDistro(l, 1, d.id);
    app.setSocaNumber(l, 1, 1);
    app.setSocaDistro(l, 2, d.id);
    app.setSocaNumber(l, 2, 2);
}"""


def test_matts_2fer_steps_with_the_multis_plugged_in(page):
    """Matt's steps on the wall with its multis on VX, by the per-circuit
    rule (owner, 2026-12-01: "Only remove circuits it touches"). Alt on
    circuit 1 is drawing by hand: nothing comes off. 2fer this screen deals
    every circuit again (five 3fers and the side column become eight
    2fers), so every circuit is unplugged and one toast says so; one undo
    puts the 3fers and the plugs back. Plugged in again, "Remove 2fer" on
    VX1-3 changes that circuit alone: it comes off VX1, its two columns
    wait unplugged, and every other circuit keeps its multi and socket:
    VX1-1 and VX1-2 before it, VX1-4 to VX1-6 after it on the same box,
    VX2 as it was."""
    lid = build(page, plug=True)[0]
    labels = [k for k in drawn(page, lid)]
    assert labels == ['VX1-1', 'VX1-2', 'VX1-3', 'VX1-4', 'VX1-5', 'VX1-6'], labels
    alt_click(page, pt(page, lid, 1, 1))
    assert drawn(page, lid)['VX1-1'] == (['C1', 'C2', 'C3'], True)
    assert page.evaluate("() => window.__toasts") == []
    two_fer_screen(page, lid)
    s = drawn(page, lid)
    assert legs_of(s) == legs_of(PAIRED), s
    assert not any(k.startswith('VX') for k in s), s
    assert page.evaluate("(id) => window.__nf.layer(id).powerSocaDistro", lid) == {}
    assert page.evaluate("() => window.__toasts") == [
        'CENTER: all 6 of its circuits changed, so they were unplugged from VX1. '
        'Plug them back in.']
    page.evaluate("() => window.app.undo()")
    landed(page)
    s = drawn(page, lid)
    assert s['VX1-1'] == (['C1', 'C2', 'C3'], True) and s['VX1-6'] == (['Side C1'], False), s
    page.evaluate("() => window.app.redo()")
    landed(page)
    page.evaluate(PLUG_JS, lid)
    landed(page)
    assert drawn(page, lid) == PAIRED
    page.evaluate("() => { window.__toasts = []; }")
    page.evaluate("(id) => window.app.splitSplitterCircuits(window.__nf.layer(id), [3], "
                  "'Remove 2fer')", lid)
    landed(page)
    s = drawn(page, lid)
    by_legs = {tuple(v[0]): k for k, v in s.items()}
    assert by_legs == {
        ('C1', 'C2'): 'VX1-1', ('C3', 'C4'): 'VX1-2',
        ('C5',): by_legs[('C5',)], ('C6',): by_legs[('C6',)],
        ('C7', 'C8'): 'VX1-4', ('C9', 'C10'): 'VX1-5', ('C11', 'C12'): 'VX1-6',
        ('C13', 'C14'): 'VX2-1', ('C15', 'Side C1'): 'VX2-2'}, s
    assert not by_legs[('C5',)].startswith('VX') and not by_legs[('C6',)].startswith('VX'), s
    assert page.evaluate("() => window.__toasts") == [
        'CENTER: circuit VX1-3 changed, so it was unplugged from VX1. Plug it back in.']
    assert_sound(s)
    assert page._nf_errors == []


# ── another circuit taken over or let go ──────────────────────────────────

@pytest.mark.parametrize('shape', ['group', 'alone'])
def test_taking_another_circuit_over_leaves_every_2fer_where_it_was(page, shape):
    """Matt's step 4: Alt+click circuit 6 after 2fer this screen. It is
    taken over as the 2fer it was, every other circuit draws exactly what
    it drew, and Esc lets it go with nothing moved. The same on a screen of
    its own 16 columns wide: the group and the half-height column play no
    part. Before the fix every 2fer moved and one reached over circuit 6."""
    group = shape == 'group'
    lid = build(page, cols=15 if group else 16, side=group, group=group)[0]
    matts_steps(page, lid)
    want = dict(PAIRED) if group else dict(PAIRED, **{'VX2-2': (['C15', 'C16'], False)})
    assert drawn(page, lid) == want
    alt_click(page, pt(page, lid, 1, 11))
    s = drawn(page, lid)
    assert s == dict(want, **{'VX1-6': (['C11', 'C12'], True)}), s
    assert_sound(s)
    tags = page.evaluate("() => window.__nf.tags()")
    assert tags == ['2fer'] * 8, tags
    page.keyboard.press('Escape')
    landed(page)
    assert drawn(page, lid) == want
    assert page._nf_errors == []


def test_a_share_taken_over_whole_comes_back_when_it_is_let_go(page):
    """Circuit 6 taken over, then "Remove 2fers from this screen" (which
    leaves a redrawn circuit alone): every other circuit is plain. Esc lets
    circuit 6 go unchanged and it is still the 2fer of columns 11-12."""
    lid = build(page)[0]
    matts_steps(page, lid)
    alt_click(page, pt(page, lid, 1, 11))
    menu = menu_at(page, pt(page, lid, 1, 4))
    assert menu['shown'], menu
    take(page, 'hw-batch-unshare')
    shared = [v for v in drawn(page, lid).values() if len(v[0]) > 1]
    assert shared == [(['C11', 'C12'], True)], shared
    page.keyboard.press('Escape')
    landed(page)
    s = drawn(page, lid)
    shared = [v for v in s.values() if len(v[0]) > 1]
    assert shared == [(['C11', 'C12'], False)], s
    assert_sound(s)
    assert page._nf_errors == []


# ── a redraw that takes a leg of a share ──────────────────────────────────

def test_a_redraw_that_takes_a_leg_deals_every_column_after_it_again(page):
    """After 2fer this screen, circuit 3 (columns 5-6) is redrawn down
    column 5 alone. "Reorder all columns after": the 2fers before it stay,
    the leg it left (column 6) pairs with column 7 and every pair after
    moves up a column, the side column ending alone. Returning circuit 3 to
    automatic puts every 2fer back where it was made."""
    lid = build(page)[0]
    matts_steps(page, lid)
    redraw(page, lid, 3, [4])
    s = drawn(page, lid)
    assert s['VX1-3'] == (['C5'], True), s
    assert legs_of(s) == [['C1', 'C2'], ['C3', 'C4'], ['C5'], ['C6', 'C7'], ['C8', 'C9'],
                          ['C10', 'C11'], ['C12', 'C13'], ['C14', 'C15'], ['Side C1']], s
    assert_sound(s)
    page.evaluate("""(id) => window.app.returnRunToAuto(window.__nf.layer(id), 'power', 3)""", lid)
    landed(page)
    assert drawn(page, lid) == PAIRED
    assert page._nf_errors == []


def test_a_3fer_whose_middle_leg_is_redrawn_is_dealt_again_after_it(page):
    """3fer this screen on 9 columns, then circuit 2 (columns 4-6) is
    redrawn down column 5 alone: column 4 is left on its own before the
    redraw, and the 3fers after it are dealt again from column 6, never
    across column 5."""
    lid = build(page, cols=9, side=False, group=False)[0]
    menu = menu_at(page, pt(page, lid, 1, 1))
    assert menu['n1'] and menu['n1']['label'].startswith('3fer this screen'), menu
    take(page, 'hw-batch-n1')
    assert legs_of(drawn(page, lid)) == [['C1', 'C2', 'C3'], ['C4', 'C5', 'C6'],
                                         ['C7', 'C8', 'C9']]
    redraw(page, lid, 2, [4])
    s = drawn(page, lid)
    assert_sound(s)
    assert sorted(legs_of(s)) == sorted([['C1', 'C2', 'C3'], ['C4'], ['C5'],
                                         ['C6', 'C7', 'C8'], ['C9']]), s
    assert page._nf_errors == []


def test_on_a_wall_cabled_across_the_rows_after_are_dealt_again(page):
    """The same rule by rows: a 3 x 8 wall cabled across, 2fer this screen
    pairs the rows, and circuit 2 (rows 3-4) redrawn along row 3 alone
    pairs row 4 with row 5 and every row after it."""
    lid = build(page, cols=3, rows=8, side=False, group=False, pattern='tl-h')[0]
    menu = menu_at(page, pt(page, lid, 1, 1))
    assert menu['n0'] and menu['n0']['label'].startswith('2fer this screen'), menu
    take(page, 'hw-batch-n0')
    assert legs_of(drawn(page, lid, rows=True)) == [['R1', 'R2'], ['R3', 'R4'],
                                                    ['R5', 'R6'], ['R7', 'R8']]
    redraw(page, lid, 2, [2], rows=True)
    s = drawn(page, lid, rows=True)
    assert legs_of(s) == [['R1', 'R2'], ['R3'], ['R4', 'R5'], ['R6', 'R7'], ['R8']], s
    assert_sound(s)
    assert page._nf_errors == []


# ── the log ───────────────────────────────────────────────────────────────

def test_the_log_names_each_circuit_its_ways_and_legs(page):
    """Matt's rule: every log line lets us see what the user saw. The
    2fer Screen line names the circuit it put back to automatic and each
    circuit it made; the take-over names the circuit taken."""
    lid = build(page)[0]
    matts_steps(page, lid)
    taken = said(page, 'override_run')
    assert taken == [f'Override Circuit on CENTER (#{lid}): VX1-1: 3fer, columns 1, 2 '
                     'and 3 (redrawn); no other circuit changed'], taken
    dealt = said(page, 'power_shares_dealt')
    assert dealt == [
        f'2fer Screen on CENTER (#{lid}): VX1-1: 3fer, columns 1, 2 and 3 (redrawn) '
        'went back to automatic and was dealt; 8 circuits changed: '
        'VX1-1: 2fer, columns 1 and 2; VX1-2: 2fer, columns 3 and 4; '
        'VX1-3: 2fer, columns 5 and 6; VX1-4: 2fer, columns 7 and 8; '
        'VX1-5: 2fer, columns 9 and 10; VX1-6: 2fer, columns 11 and 12; '
        'VX2-1: 2fer, columns 13 and 14; VX2-2: 2fer, column 15 and Side column 1'], dealt
    page.evaluate("() => { window.__said = []; }")
    alt_click(page, pt(page, lid, 1, 11))
    taken = said(page, 'override_run')
    assert taken == [f'Override Circuit on CENTER (#{lid}): VX1-6: 2fer, columns 11 and 12 '
                     '(redrawn); no other circuit changed'], taken
    for line in taken + dealt:
        assert '—' not in line and '–' not in line and ' - ' not in line, line
    assert page._nf_errors == []


def test_the_log_names_a_redrawn_circuit_the_batch_left(page):
    lid = build(page)[0]
    redraw(page, lid, 1, [0])
    page.evaluate("() => { window.__said = []; }")
    two_fer_screen(page, lid)
    dealt = said(page, 'power_shares_dealt')
    assert len(dealt) == 1 and dealt[0].startswith(
        f'2fer Screen on CENTER (#{lid}): VX1-1: plain, column 1 (redrawn) is redrawn '
        'by hand and stays; 8 circuits changed: VX1-2: 2fer, columns 2 and 3;'), dealt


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
    """A show saved by beta.11 with circuit 1 redrawn down column 1 and the
    other columns paired 2-3 ... 14-15, the 2fers stored the old way. Its
    2fers are pinned to their columns as it opens, so circuit 1, which is
    now the walk's own circuit, is let go as an unchanged redraw (the rule
    of 2026-11-03, said in a toast) with every 2fer where it was saved.
    Before the fix circuit 1 stayed taken over, since the walk without it
    read the 2fers a column to the left."""
    lid = build(page)[0]
    redraw(page, lid, 1, [0])
    two_fer_screen(page, lid)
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
        [1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12], [13, 14]]
    page.evaluate("() => { window.__toasts = []; }")
    open_file(page, project)
    lid = page.evaluate("() => window.app.project.layers.find(l => l.name === 'CENTER').id")
    s = drawn(page, lid)
    assert legs_of(s) == [['C1'], ['C2', 'C3'], ['C4', 'C5'], ['C6', 'C7'], ['C8', 'C9'],
                          ['C10', 'C11'], ['C12', 'C13'], ['C14', 'C15'], ['Side C1']], s
    assert not any(v[1] for v in s.values()), s
    assert any('redrawn without a change' in t for t in page.evaluate("() => window.__toasts")), (
        page.evaluate("() => window.__toasts"))
    saved = page.evaluate("""async (id) => {
        await window.app._layerSavesSettled();
        const p = await (await fetch('/api/project')).json();
        return p.layers.find(x => x.id === id).powerSplitters.manual.anchors || null;
    }""", lid)
    assert saved and len(saved['merge']) == 7, saved
    assert page._nf_errors == []

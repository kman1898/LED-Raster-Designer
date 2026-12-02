"""Custom drawing caps at capacity, and a pattern fill cuts there.

The wall that asked for this (2026-09-03): 28 cabinets wide on 110 V / 15 A.
Automatic power refused it then - a full row is more than a circuit carries;
since 2026-11-01 Organized cuts the row - so
the user went to custom mode, selects a 14 x 6 block, presses serpentine, and
wants circuits 1..6 at 14 apiece. Before this the pattern buttons poured the
WHOLE selection into the one active circuit, and a click past the cap was
taken without a word.

Two contracts, pinned on both sides (power circuits and data ports):

* CLICK-DRAWING IS CAPPED. When the active run is full, the next cabinet is
  REFUSED with a message that names the run, the cap and the way forward
  (Tab / ]). The run does NOT advance on its own - a click that silently
  moved the cursor would land the cabinet somewhere the user did not look.
* PATTERN FILL CUTS AT CAPACITY, BY THE SCREEN'S MODE (the user,
  2026-09-23: "if set to organized then whole rows; if set to max capacity
  then pack full"). Organized (the default): the selection is walked in
  pattern order a whole row (or column) at a time; a run takes another
  line only when all of it fits, the next number takes over, until the
  selection is consumed (the user, 2026-09-22: "start at the beginning
  and then fill a max, not jump down a row unless it fits a whole other
  row/column"). Only a line longer than a run on its own is cut mid-way.
  Max Capacity (data) / Maximize Power Use (power): one continuous snake,
  each run cut exactly at the cap, mid-row included. ONE undo entry either
  way. The active index ends on the last number filled, so the badge names
  what was just drawn.

The cap is the sidebar's own figure, never a second derivation: power is
watts per circuit against each cabinet's watt-equivalent (a half-tile is
derated the way calculatePowerAssignments derates it), data is pixels per
port against each cabinet's pixel area.

Run locally:
    python -m pytest tests/test_custom_capacity_cap.py -v --browser chromium
"""

import os
import sys

import pytest
from conftest import open_app

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project exactly as this module found it
    (see conftest.server_project_guard)."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context()
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
    )
    pg = context.new_page()
    open_app(pg, e2e_server)
    pg.evaluate(HELPERS_JS)
    yield pg
    context.close()


# One screen built through the real add endpoint so cabinets carry real
# geometry. 115 W cabinets on a 110 V / 15 A circuit (1,650 W) pack 14 to a
# circuit - the user's own figure. 256 px cabinets (65,536 px) on a Brompton
# port at 8-bit / 60 Hz (525,000 px) pack 8 to a port. A US circuit packs to
# 80% of its breaker (2026-10-22), so every breaker set here is the figure
# the docstrings name x 1.25 (15 A -> 18.75 A): the circuit still carries
# the same watts, and the readouts say "at 80%".
HELPERS_JS = r"""
window.__cap = {
    toasts: [],
    async reset(opts) {
        const app = window.app, r = window.canvasRenderer;
        const o = Object.assign({ columns: 28, rows: 6, cab: 128 }, opts || {});
        this.toasts = [];
        app._toast = (msg) => { window.__cap.toasts.push(String(msg)); };
        // The last test's layer PUTs go out one after another per screen;
        // let them land before the project is replaced, the way undo does,
        // or the last one lands on the new screen with the same id.
        await Promise.all([...(app._inflightLayerPuts || [])]);
        await Promise.all([...((app._layerPutChains && app._layerPutChains.values()) || [])]
            .map(p => p.catch(() => {})));
        // the show goes in the app's way: writes landed, replace noted (conftest replaces_show)
        await window.app._layerSavesSettled(); await window.app._distroPushQueue; window.app._noteShowReplaced();
        let project = await (await fetch('/api/project')).json();
        project.layers = [];
        project.groups = [];
        await fetch('/api/project', {
            method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(project),
        });
        await fetch('/api/layer/add', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                name: 'Wide', columns: o.columns, rows: o.rows,
                cabinet_width: o.cab, cabinet_height: o.cab,
                offset_x: 0, offset_y: 0,
            }),
        });
        app.project = await (await fetch('/api/project')).json();
        app.dedupeProjectLayers('custom_capacity_cap_reset');
        const l = app.project.layers.find(x => (x.type || 'screen') === 'screen');
        l.flowPattern = o.autoData ? 'tl-h' : 'custom';
        l.powerFlowPattern = o.autoPower ? 'tl-h' : 'custom';
        l.powerCustomPath = !o.autoPower;
        l.powerOrganized = true;
        l.powerMaximize = false;
        l.powerVoltage = 110;
        l.powerAmperage = 18.75;
        l.panelWatts = 115;
        l.processorType = 'brompton';
        l.bitDepth = 8;
        l.frameRate = 60;
        l.lowLatency = false;
        l.customPortPaths = {};
        l.customPortIndex = 1;
        l.customPortOverrides = [];
        l.powerCustomPaths = {};
        l.powerCustomIndex = 1;
        l.powerCustomOverrides = [];
        app.currentLayer = l;
        app.selectedLayerIds = new Set([l.id]);
        app._overrideEditing = null;
        app._overrideHover = null;
        if (app.customSelection) app.customSelection.clear();
        if (app.powerCustomSelection) app.powerCustomSelection.clear();
        r.viewMode = o.view || 'power';
        app.loadLayerToInputs();
        app.resetHistory('Initial State');
        r.render();
        if (typeof app._flushPendingSaveState === 'function') app._flushPendingSaveState();
        return { id: l.id, panels: l.panels.length };
    },
    layer() { return window.app.currentLayer; },
    rect(cols, rows, cab) {
        // A hair inside the block: the marquee is inclusive at both edges.
        return { x1: 1, y1: 1, x2: cols * cab - 1, y2: rows * cab - 1 };
    },
    paths(key) {
        const l = this.layer();
        const paths = l[key] || {};
        const out = {};
        Object.keys(paths).forEach(n => {
            out[n] = (paths[n] || []).map(e => [e.row, e.col]);
        });
        return out;
    },
    hist() { return window.app.history.map(h => h.action); },
    panel(row, col) { return window.app.getPanelByRowCol(this.layer(), row, col); },
    // Row `row` becomes half-height cabinets - the shape the app's own
    // half-tile edit leaves (halfTile 'height', height halved).
    halveRow(row) {
        const l = this.layer();
        l.panels.filter(p => p.row === row).forEach(p => {
            p.halfTile = 'height';
            p.height = l.cabinet_height / 2;
        });
    },
    badge() {
        window.canvasRenderer.render();
        return window.canvasRenderer._lastActiveBadge || null;
    },
    readout(kind) {
        const el = document.getElementById(kind === 'power'
            ? 'power-custom-fill-readout' : 'custom-fill-readout');
        return el ? el.textContent : null;
    },
};
"""


def reset(page, **opts):
    state = page.evaluate("(o) => window.__cap.reset(o)", opts)
    page.wait_for_timeout(400)
    return state


def hist(page):
    return page.evaluate("() => window.__cap.hist()")


def toasts(page):
    return page.evaluate("() => window.__cap.toasts.slice()")


# ── Pattern fill cuts at capacity ─────────────────────────────────────────

def test_power_serpentine_over_a_14x6_block_fills_circuits_1_to_6_at_14_each(page):
    """The user's gesture, exactly: 28 wide, select 14 x 6, press serpentine.
    Six circuits of fourteen, every one read from the left, one undo step,
    cursor on circuit 6."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(14, 6, 128));
        const selected = app.powerCustomSelection.size;
        app.applyPowerPatternToSelection('tl-h');
        return {
            selected,
            paths: cap.paths('powerCustomPaths'),
            active: cap.layer().powerCustomIndex,
            hist: cap.hist(),
            toasts: cap.toasts.slice(),
        };
    }""")
    assert out['selected'] == 84, out['selected']
    paths = out['paths']
    assert sorted(int(k) for k in paths) == [1, 2, 3, 4, 5, 6], paths.keys()
    for n in range(1, 7):
        assert len(paths[str(n)]) == 14, (n, len(paths[str(n)]))
    # A new circuit restarts from the side the snake started on - its cable
    # comes from where the first one's came from (the user, 2026-09-04:
    # "the next row needs to restart on the same side as the serpentine
    # started") - so with one row per circuit every row reads left to right.
    for n in range(1, 7):
        assert paths[str(n)] == [[n - 1, c] for c in range(14)], (n, paths[str(n)])
    # The active index ends on the LAST number filled.
    assert out['active'] == 6, out['active']
    # One undo entry for the whole fill.
    assert out['hist'] == ['Initial State', 'Power Custom Pattern Apply'], out['hist']
    # And the status says what was filled, with the cap it was filled to.
    assert len(out['toasts']) == 1, out['toasts']
    assert out['toasts'][0].startswith('Filled circuits '), out['toasts'][0]
    assert 'whole rows, up to 14 panels each at 110V/18.75A at 80%' in out['toasts'][0], out['toasts'][0]


def test_a_run_snakes_inside_itself_and_the_next_restarts_from_the_start_side(page):
    """Two rows per circuit (7 x 4 at 14 a circuit, from the top right):
    circuit 1 reads row 0 right to left and row 1 left to right - one cable
    - and circuit 2 starts row 2 from the RIGHT again, the way circuit 1
    did, not from where circuit 1 ended."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(7, 4, 128));
        app.applyPowerPatternToSelection('tr-h');
        return { paths: cap.paths('powerCustomPaths'),
                 active: cap.layer().powerCustomIndex };
    }""")
    paths = out['paths']
    assert sorted(int(k) for k in paths) == [1, 2], paths.keys()
    assert paths['1'] == ([[0, c] for c in range(6, -1, -1)]
                          + [[1, c] for c in range(7)]), paths['1']
    assert paths['2'] == ([[2, c] for c in range(6, -1, -1)]
                          + [[3, c] for c in range(7)]), paths['2']
    assert out['active'] == 2, out['active']


def test_without_a_cap_the_fill_is_one_continuous_snake(page):
    """No wattage: no runs to restart, so the whole selection is one snake
    on circuit 1 exactly as the pattern buttons have always drawn it."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        cap.layer().panelWatts = 0;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(3, 2, 128));
        app.applyPowerPatternToSelection('tl-h');
        return { paths: cap.paths('powerCustomPaths'), toasts: cap.toasts.slice() };
    }""")
    assert out['paths'] == {'1': [[0, 0], [0, 1], [0, 2], [1, 2], [1, 1], [1, 0]]}, out
    assert out['toasts'] == [], out['toasts']


def test_power_fill_is_one_undo_step_that_puts_everything_back(page):
    reset(page)
    before = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(14, 6, 128));
        app.applyPowerPatternToSelection('tl-h');
        return { n: Object.keys(cap.paths('powerCustomPaths')).length,
                 active: cap.layer().powerCustomIndex };
    }""")
    assert before == {'n': 6, 'active': 6}, before
    page.evaluate("() => window.app.undo()")
    page.wait_for_timeout(1200)
    after = page.evaluate("""() => {
        const cap = window.__cap;
        const paths = cap.paths('powerCustomPaths');
        return {
            drawn: Object.keys(paths).filter(n => paths[n].length > 0).length,
            active: cap.layer().powerCustomIndex,
        };
    }""")
    assert after == {'drawn': 0, 'active': 1}, after


def test_power_fill_counts_half_tiles_by_watt_equivalent(page):
    """A half-height row derates to 0.5 of a cabinet (getPanelLoadFactor,
    2026-10-21), so the row of 14 halves is 805 W - and circuit 1 is that row alone,
    because the whole row of 14 wholes below it (1,610 W) would cross
    1,650 W and a run never takes part of a row. Same figures the automatic
    engine's loadOf charges."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        cap.halveRow(0);
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(14, 3, 128));
        app.applyPowerPatternToSelection('tl-h');
        const paths = cap.paths('powerCustomPaths');
        return {
            counts: Object.keys(paths).map(n => [Number(n), paths[n].length]),
            fill1: app.customRunFill(cap.layer(), 'power', 1),
            active: cap.layer().powerCustomIndex,
        };
    }""")
    assert out['counts'] == [[1, 14], [2, 14], [3, 14]], out['counts']
    assert abs(out['fill1']['load'] - 805) < 1e-6, out['fill1']
    assert out['active'] == 3, out['active']


# The wall that asked for whole lines (2026-09-22): 18 x 7 at 100 W on
# 120 V / 20 A (2,400 W) - 24 cabinets a circuit, a row is 18.
WHOLE_ROWS_JS = """() => {
    const l = window.__cap.layer();
    l.powerVoltage = 120; l.powerAmperage = 25; l.panelWatts = 100;
}"""


def test_rows_at_24_a_circuit_are_one_row_per_circuit_not_24_and_a_bit(page):
    """18-wide rows, 24 a circuit: circuit 1 is row 0 and STOPS there,
    because row 1 would not fit on it whole. Seven circuits of 18, every
    one read from the left - what the automatic Organized walk gives, and
    what the user asked for: "start at the beginning and then fill a max,
    not jump down a row unless it fits a whole other row"."""
    reset(page, columns=18, rows=7)
    page.evaluate(WHOLE_ROWS_JS)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(18, 7, 128));
        app.applyPowerPatternToSelection('tl-h');
        return { cap: app.customRunCapacity(cap.layer(), 'power'),
                 paths: cap.paths('powerCustomPaths'),
                 active: cap.layer().powerCustomIndex,
                 toasts: cap.toasts.slice() };
    }""")
    assert out['cap']['count'] == 24, out['cap']
    paths = out['paths']
    assert sorted(int(k) for k in paths) == list(range(1, 8)), paths.keys()
    for n in range(1, 8):
        assert paths[str(n)] == [[n - 1, c] for c in range(18)], (n, paths[str(n)])
    assert out['active'] == 7, out['active']
    assert 'whole rows, up to 24 panels each at 120V/25A at 80%' in out['toasts'][0], out['toasts']


def test_two_rows_go_on_one_circuit_when_both_fit_whole(page):
    """The same wall at 40 a circuit (100 W on 120 V / 33.4 A): two whole
    rows per circuit, snaking - row 0 left to right, row 1 back - and
    circuit 2 restarts row 2 from the left. Row 6 stands alone on
    circuit 4."""
    reset(page, columns=18, rows=7)
    page.evaluate(WHOLE_ROWS_JS)
    page.evaluate("() => { window.__cap.layer().powerAmperage = 41.75; }")
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(18, 7, 128));
        app.applyPowerPatternToSelection('tl-h');
        return { cap: app.customRunCapacity(cap.layer(), 'power'),
                 paths: cap.paths('powerCustomPaths') };
    }""")
    assert out['cap']['count'] == 40, out['cap']
    paths = out['paths']
    assert sorted(int(k) for k in paths) == [1, 2, 3, 4], paths.keys()
    for n in (1, 2, 3):
        r = (n - 1) * 2
        assert paths[str(n)] == ([[r, c] for c in range(18)]
                                 + [[r + 1, c] for c in range(17, -1, -1)]), (n, paths[str(n)])
    assert paths['4'] == [[6, c] for c in range(18)], paths['4']


def test_a_vertical_pattern_packs_whole_columns(page):
    """Top-left vertical on the same wall: a column is 7, three fit in 24
    and a fourth (28) does not, so every circuit is three whole columns -
    down, up, down - and circuit 2 starts column 3 from the TOP again. Six
    circuits, none of them cutting a column."""
    reset(page, columns=18, rows=7)
    page.evaluate(WHOLE_ROWS_JS)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(18, 7, 128));
        app.applyPowerPatternToSelection('tl-v');
        return { paths: cap.paths('powerCustomPaths'),
                 toasts: cap.toasts.slice() };
    }""")
    paths = out['paths']
    assert sorted(int(k) for k in paths) == [1, 2, 3, 4, 5, 6], paths.keys()
    for n in range(1, 7):
        c0 = (n - 1) * 3
        assert paths[str(n)] == ([[r, c0] for r in range(7)]
                                 + [[r, c0 + 1] for r in range(6, -1, -1)]
                                 + [[r, c0 + 2] for r in range(7)]), (n, paths[str(n)])
    assert 'whole columns, up to 24 panels each' in out['toasts'][0], out['toasts']


def test_a_row_longer_than_a_circuit_is_cut_and_its_remainder_stands_alone(page):
    """18-wide at 12 a circuit (120 V / 10 A): the one case a row is cut.
    Circuit 1 is the first 12 from the left, circuit 2 the remaining 6 -
    and ONLY those 6, because row 1 does not fit on it whole - then
    circuit 3 starts row 1 from the left. Two circuits a row, both read
    from the start side."""
    reset(page, columns=18, rows=2)
    page.evaluate(WHOLE_ROWS_JS)
    page.evaluate("() => { window.__cap.layer().powerAmperage = 12.5; }")
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(18, 2, 128));
        app.applyPowerPatternToSelection('tl-h');
        return { paths: cap.paths('powerCustomPaths') };
    }""")
    paths = out['paths']
    assert [len(paths[str(n)]) for n in (1, 2, 3, 4)] == [12, 6, 12, 6], paths
    assert paths['1'] == [[0, c] for c in range(12)], paths['1']
    assert paths['2'] == [[0, c] for c in range(12, 18)], paths['2']
    assert paths['3'] == [[1, c] for c in range(12)], paths['3']
    assert paths['4'] == [[1, c] for c in range(12, 18)], paths['4']


def test_data_serpentine_cuts_at_the_pixel_derived_port_cap(page):
    """The data twin: 256 px cabinets on a 525,000 px Brompton port pack 8.
    A 12-wide row is longer than a port, so each row is cut at 8 from the
    left. Port 2 does NOT snake on along row 1 from mid-row: it takes the
    leftover 4 of row 0 and, stacked under them, the leftover 4 of row 1
    (the owner's ruling, 2026-11-04: the leftovers fill their port as far
    as the math allows), and port 3 is row 1 from the left."""
    reset(page, columns=12, rows=2, cab=256, view='data-flow')
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPanelsInRect(cap.layer(), cap.rect(12, 2, 256));
        const selected = app.customSelection.size;
        app.applyPatternToSelection('tl-h');
        return {
            selected,
            cap: app.customRunCapacity(cap.layer(), 'data'),
            paths: cap.paths('customPortPaths'),
            active: cap.layer().customPortIndex,
            hist: cap.hist(),
            toasts: cap.toasts.slice(),
        };
    }""")
    assert out['selected'] == 24, out['selected']
    assert out['cap']['count'] == 8 and out['cap']['limit'] == 525000, out['cap']
    paths = out['paths']
    assert sorted(paths) == ['1', '2', '3'], paths
    assert paths['1'] == [[0, c] for c in range(8)], paths['1']
    # Port 2 is the rest of row 0, read on in the pattern's direction, then
    # the rest of row 1 under it, back the other way.
    assert paths['2'] == [[0, 8], [0, 9], [0, 10], [0, 11],
                          [1, 11], [1, 10], [1, 9], [1, 8]], paths['2']
    # Port 3 starts row 1 from the left - the start side.
    assert paths['3'] == [[1, c] for c in range(8)], paths['3']
    assert out['active'] == 3, out['active']
    assert out['hist'] == ['Initial State', 'Custom Pattern Apply'], out['hist']
    assert len(out['toasts']) == 1 and out['toasts'][0].startswith('Filled ports '), out['toasts']
    assert 'whole rows, up to 8 panels each at 525,000 px/port' in out['toasts'][0], out['toasts'][0]


# ── Pack full: the screen's Max Capacity / Maximize mode ──────────────────
# The user's ruling, 2026-09-23: "if set to organized then whole rows; if
# set to max capacity then pack full." Every test above runs in the
# organized mode - reset() leaves portMappingMode unset (organized when
# absent) and sets powerMaximize false. These flip the OWNER layer into its
# pack-full mode (powerMaximize true on power, portMappingMode
# 'max-capacity' on data) and expect one continuous snake cut exactly at the
# cap, mid-row included - the automatic Max Capacity walk's shape.


def snake(cols, rows):
    """The tl-h serpentine over a cols x rows block as [row, col] pairs."""
    out = []
    for r in range(rows):
        cs = range(cols) if r % 2 == 0 else range(cols - 1, -1, -1)
        out.extend([[r, c] for c in cs])
    return out


def test_maximize_power_packs_14x6_as_one_snake_cut_at_14(page):
    """Maximize Power Use on the 14 x 6 block at 14 a circuit: every circuit
    is still 14, but they are ONE snake - circuit 2 reads row 1 right to
    left, carrying on from where circuit 1 ended - not six restarts from
    the left. The toast says so."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.powerMaximize = true; l.powerOrganized = false;
        app.selectPowerPanelsInRect(l, cap.rect(14, 6, 128));
        app.applyPowerPatternToSelection('tl-h');
        return { paths: cap.paths('powerCustomPaths'),
                 active: l.powerCustomIndex,
                 hist: cap.hist(),
                 toasts: cap.toasts.slice() };
    }""")
    paths = out['paths']
    assert sorted(int(k) for k in paths) == [1, 2, 3, 4, 5, 6], paths.keys()
    walk = snake(14, 6)
    for n in range(1, 7):
        assert paths[str(n)] == walk[(n - 1) * 14:n * 14], (n, paths[str(n)])
    # Circuit 2 is row 1 read BACKWARDS - the snake, not a restart.
    assert paths['2'][0] == [1, 13] and paths['2'][-1] == [1, 0], paths['2']
    assert out['active'] == 6, out['active']
    assert out['hist'] == ['Initial State', 'Power Custom Pattern Apply'], out['hist']
    assert len(out['toasts']) == 1 and out['toasts'][0].startswith('Filled circuits '), out['toasts']
    assert '(packed full, up to 14 panels each at 110V/18.75A at 80%)' in out['toasts'][0], out['toasts'][0]
    assert 'whole rows' not in out['toasts'][0], out['toasts'][0]


def test_maximize_power_at_24_a_circuit_cuts_mid_row_and_carries_the_snake_on(page):
    """The 18 x 7 wall at 24 a circuit, packed full: circuit 1 is row 0
    (18) plus the far six of row 1 read backwards, circuit 2 the rest of
    row 1 plus the first 12 of row 2, and so on - 126 cabinets as five
    circuits of exactly 24 and a sixth of the six left over. Exactly the
    shape the organized rule refuses (one row per circuit)."""
    reset(page, columns=18, rows=7)
    page.evaluate(WHOLE_ROWS_JS)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.powerMaximize = true; l.powerOrganized = false;
        app.selectPowerPanelsInRect(l, cap.rect(18, 7, 128));
        app.applyPowerPatternToSelection('tl-h');
        return { cap: app.customRunCapacity(l, 'power'),
                 paths: cap.paths('powerCustomPaths'),
                 active: l.powerCustomIndex,
                 toasts: cap.toasts.slice() };
    }""")
    assert out['cap']['count'] == 24, out['cap']
    paths = out['paths']
    assert sorted(int(k) for k in paths) == [1, 2, 3, 4, 5, 6], paths.keys()
    assert [len(paths[str(n)]) for n in range(1, 7)] == [24, 24, 24, 24, 24, 6], paths
    walk = snake(18, 7)
    for n in range(1, 7):
        assert paths[str(n)] == walk[(n - 1) * 24:n * 24], (n, paths[str(n)])
    # The cut lands mid-row: circuit 1 ends six into row 1 (from the right),
    # circuit 2 picks up the next cabinet of that same row.
    assert paths['1'][:18] == [[0, c] for c in range(18)], paths['1']
    assert paths['1'][18:] == [[1, c] for c in range(17, 11, -1)], paths['1']
    assert paths['2'][0] == [1, 11], paths['2']
    assert out['active'] == 6, out['active']
    assert '(packed full, up to 24 panels each at 120V/25A at 80%)' in out['toasts'][0], out['toasts']


def test_max_capacity_data_packs_ports_of_8_8_8_across_the_row_break(page):
    """The data twin on Max Capacity: 12 x 2 at 8 a port is ports of 8, 8, 8
    - row 0 cols 0-7; cols 8-11 of row 0 then row 1 cols 11-8 in the snake's
    direction; row 1 cols 7-0 - where organized gave 8, 4, 8, 4."""
    reset(page, columns=12, rows=2, cab=256, view='data-flow')
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.portMappingMode = 'max-capacity';
        app.selectPanelsInRect(l, cap.rect(12, 2, 256));
        app.applyPatternToSelection('tl-h');
        return { paths: cap.paths('customPortPaths'),
                 active: l.customPortIndex,
                 hist: cap.hist(),
                 toasts: cap.toasts.slice() };
    }""")
    paths = out['paths']
    assert sorted(int(k) for k in paths) == [1, 2, 3], paths.keys()
    assert [len(paths[str(n)]) for n in (1, 2, 3)] == [8, 8, 8], paths
    assert paths['1'] == [[0, c] for c in range(8)], paths['1']
    assert paths['2'] == ([[0, 8], [0, 9], [0, 10], [0, 11]]
                          + [[1, 11], [1, 10], [1, 9], [1, 8]]), paths['2']
    assert paths['3'] == [[1, c] for c in range(7, -1, -1)], paths['3']
    assert out['active'] == 3, out['active']
    assert out['hist'] == ['Initial State', 'Custom Pattern Apply'], out['hist']
    assert len(out['toasts']) == 1 and out['toasts'][0].startswith('Filled ports '), out['toasts']
    assert '(packed full, up to 8 panels each at 525,000 px/port)' in out['toasts'][0], out['toasts'][0]


def test_flipping_the_mode_back_to_organized_gives_whole_rows_again(page):
    """Same screen, Max Capacity then Organized: the second fill is the
    whole-row result the organized tests pin (each row cut from the left,
    the leftovers stacked), and its toast names whole rows."""
    reset(page, columns=12, rows=2, cab=256, view='data-flow')
    packed = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.portMappingMode = 'max-capacity';
        app.selectPanelsInRect(l, cap.rect(12, 2, 256));
        app.applyPatternToSelection('tl-h');
        const paths = cap.paths('customPortPaths');
        return Object.keys(paths).map(n => paths[n].length);
    }""")
    assert packed == [8, 8, 8], packed
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.portMappingMode = 'organized';
        l.customPortPaths = {};
        l.customPortIndex = 1;
        cap.toasts = [];
        app.selectPanelsInRect(l, cap.rect(12, 2, 256));
        app.applyPatternToSelection('tl-h');
        return { paths: cap.paths('customPortPaths'), toasts: cap.toasts.slice() };
    }""")
    paths = out['paths']
    assert sorted(paths) == ['1', '2', '3'], paths
    assert paths['1'] == [[0, c] for c in range(8)], paths['1']
    assert paths['2'] == [[0, 8], [0, 9], [0, 10], [0, 11],
                          [1, 11], [1, 10], [1, 9], [1, 8]], paths['2']
    assert paths['3'] == [[1, c] for c in range(8)], paths['3']
    assert '(whole rows, up to 8 panels each at 525,000 px/port)' in out['toasts'][0], out['toasts']
    assert 'packed full' not in out['toasts'][0], out['toasts'][0]


def test_a_selection_that_fits_one_run_is_written_quietly_as_before(page):
    """The old contract survives where the cap is not reached: one run, no
    toast, one history step."""
    reset(page, columns=12, rows=2, cab=256, view='data-flow')
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPanelsInRect(cap.layer(), cap.rect(4, 2, 256));
        app.applyPatternToSelection('tl-h');
        const paths = cap.paths('customPortPaths');
        return { keys: Object.keys(paths), n: paths['1'].length,
                 active: cap.layer().customPortIndex, toasts: cap.toasts.slice() };
    }""")
    assert out == {'keys': ['1'], 'n': 8, 'active': 1, 'toasts': []}, out


def test_a_fill_overwrites_only_the_numbers_it_fills_and_says_so(page):
    """Circuit 3 had a drawing; the fill from circuit 1 runs into it and
    replaces it (named in the status), circuit 9 is left alone."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.powerCustomPaths[3] = [{ row: 5, col: 27 }];
        l.powerCustomPaths[9] = [{ row: 5, col: 26 }];
        app.selectPowerPanelsInRect(l, cap.rect(14, 3, 128));
        app.applyPowerPatternToSelection('tl-h');
        const paths = cap.paths('powerCustomPaths');
        return { p3: paths['3'], p9: paths['9'], toasts: cap.toasts.slice() };
    }""")
    assert out['p3'] == [[2, c] for c in range(14)], out['p3']
    assert out['p9'] == [[5, 26]], out['p9']
    assert len(out['toasts']) == 1 and 'replaced circuit ' in out['toasts'][0], out['toasts']


def test_a_successful_fill_drops_the_marquee_so_the_next_key_draws(page):
    """User's ruling (2026-09-22): after a fill the selection stayed, so an
    arrow key or a cabinet click was swallowed by the pending marquee until
    it was cleared by hand. A successful fill now clears it, and the arrow
    draws on the last circuit filled."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(14, 2, 128));
        app.applyPowerPatternToSelection('tl-h');
        const selectedAfter = app.powerCustomSelection.size;
        const active = cap.layer().powerCustomIndex;
        // ArrowRight from the end of circuit 2 (row 1, restarted from the
        // left, ends at col 13): the key is ours and it reaches the draw.
        const handled = app.handleCustomArrowKey({ code: 'ArrowRight' });
        const paths = cap.paths('powerCustomPaths');
        return { selectedAfter, active, handled, len2: paths['2'].length,
                 last: paths['2'][paths['2'].length - 1] };
    }""")
    assert out['selectedAfter'] == 0, out
    assert out['active'] == 2, out
    assert out['handled'] is True, out
    # Circuit 2 was full at 14; a 15th does not fit, so the key is swallowed
    # and refused - the point is that it REACHED the draw, not the marquee.
    assert out['len2'] == 14, out


def test_a_refused_fill_keeps_the_marquee(page):
    """The other half: a conflict refuses the whole apply, and the selection
    stays so the user can fix it and press the tile again."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.powerCustomPaths[9] = [{ row: 0, col: 0 }];
        app.selectPowerPanelsInRect(l, cap.rect(14, 2, 128));
        app.applyPowerPatternToSelection('tl-h');
        return { selected: app.powerCustomSelection.size, toasts: cap.toasts.slice() };
    }""")
    assert out['selected'] == 28, out
    assert out['toasts'] and out['toasts'][0].startswith('Cannot apply'), out


def test_a_cabinet_on_a_run_outside_the_fill_still_refuses_the_whole_apply(page):
    """Conflict detection keeps its all-or-nothing rule against runs the
    fill would NOT overwrite."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.powerCustomPaths[9] = [{ row: 0, col: 0 }];
        app.selectPowerPanelsInRect(l, cap.rect(14, 3, 128));
        app.applyPowerPatternToSelection('tl-h');
        const paths = cap.paths('powerCustomPaths');
        return { keys: Object.keys(paths).filter(n => paths[n].length > 0),
                 hist: cap.hist(), toasts: cap.toasts.slice() };
    }""")
    assert out['keys'] == ['9'], out['keys']
    assert out['hist'] == ['Initial State'], out['hist']
    assert len(out['toasts']) == 1 and out['toasts'][0].startswith('Cannot apply'), out['toasts']


# ── Click-drawing is capped ───────────────────────────────────────────────

def test_power_click_past_the_cap_is_refused_and_does_not_advance(page):
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        for (let c = 0; c < 14; c++) app.addPanelToCustomPowerPath(cap.panel(0, c));
        const h14 = cap.hist().length;
        const before = cap.toasts.length;
        app.addPanelToCustomPowerPath(cap.panel(0, 14));
        return {
            n: cap.paths('powerCustomPaths')['1'].length,
            active: l.powerCustomIndex,
            steps: cap.hist().length - h14,
            toasts: cap.toasts.slice(before),
            fill: app.customRunFill(l, 'power', 1),
        };
    }""")
    assert out['n'] == 14, out
    assert out['active'] == 1, out
    assert out['steps'] == 0, out
    assert len(out['toasts']) == 1, out['toasts']
    msg = out['toasts'][0]
    assert 'is full, 14 panels at 110V/18.75A at 80%' in msg, msg
    assert 'Step to the next circuit (Tab / ])' in msg, msg
    assert out['fill']['full'] is True and out['fill']['count'] == 14, out['fill']


def test_data_click_past_the_cap_is_refused(page):
    reset(page, columns=12, rows=2, cab=256, view='data-flow')
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        for (let c = 0; c < 8; c++) app.addPanelToCustomPath(cap.panel(0, c));
        const before = cap.toasts.length;
        app.addPanelToCustomPath(cap.panel(0, 8));
        return { n: cap.paths('customPortPaths')['1'].length,
                 active: cap.layer().customPortIndex,
                 toasts: cap.toasts.slice(before) };
    }""")
    assert out['n'] == 8 and out['active'] == 1, out
    assert len(out['toasts']) == 1, out['toasts']
    assert 'is full, 8 panels at 525,000 px/port' in out['toasts'][0], out['toasts']
    assert 'Step to the next port (Tab / ])' in out['toasts'][0], out['toasts']


def test_a_per_run_override_is_capped_by_the_same_gate(page):
    """Alt takeover shares the click path. Automatic organized rows on a
    14-wide screen put row 0 (1,610 W) on circuit 1; taken over, it is
    already full, and the first click onto row 1 is refused. Row 1 is
    circuit 2's, and on an automatic screen a redraw may not take another
    circuit's cabinet at all (2026-10-20), so the refusal names that
    first: either way nothing is added."""
    reset(page, columns=14, rows=3, autoPower=True)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        app.overrideRun(l, 'power', 1);
        const seeded = cap.paths('powerCustomPaths')['1'].length;
        const before = cap.toasts.length;
        app.addPanelToCustomPowerPath(cap.panel(1, 0));
        return {
            seeded,
            editing: !!app._isOverrideEditing(l, 'power'),
            n: cap.paths('powerCustomPaths')['1'].length,
            toasts: cap.toasts.slice(before),
        };
    }""")
    assert out['seeded'] == 14 and out['editing'] is True, out
    assert out['n'] == 14, out
    # named by the label the wall prints (the owner, 2026-10-21), not "circuit 2"
    name = page.evaluate("() => window.app.getPowerCircuitLabel(window.__cap.layer(), 2)")
    assert len(out['toasts']) == 1 and f'already wired to circuit {name}.' in out['toasts'][0], out['toasts']


def test_no_capacity_means_no_cap(page):
    """No wattage set: the run takes whatever is drawn, exactly as before."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        const l = cap.layer();
        l.panelWatts = 0;
        for (let c = 0; c < 20; c++) app.addPanelToCustomPowerPath(cap.panel(0, c));
        return { n: cap.paths('powerCustomPaths')['1'].length,
                 known: app.customRunCapacity(l, 'power').known,
                 toasts: cap.toasts.slice() };
    }""")
    assert out == {'n': 20, 'known': False, 'toasts': []}, out


# ── The fill is on screen while drawing ───────────────────────────────────

def test_the_badge_reads_the_fill_and_calls_the_run_full(page):
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        for (let c = 0; c < 9; c++) app.addPanelToCustomPowerPath(cap.panel(0, c));
        const mid = cap.badge();
        const midReadout = cap.readout('power');
        for (let c = 9; c < 14; c++) app.addPanelToCustomPowerPath(cap.panel(0, c));
        const full = cap.badge();
        const fullReadout = cap.readout('power');
        return { mid, midReadout, full, fullReadout };
    }""")
    assert out['mid']['pill'] == '9/14 on circuit', out['mid']
    assert out['mid']['full'] is False, out['mid']
    assert out['full']['pill'] == '14/14 on circuit · full', out['full']
    assert out['full']['full'] is True, out['full']
    # The sidebar mirrors it under the custom controls.
    assert '9/14 panels' in out['midReadout'] and '(110V/18.75A at 80%)' in out['midReadout'], out['midReadout']
    assert '14/14 panels · full' in out['fullReadout'], out['fullReadout']


def test_the_data_badge_and_readout_mirror_the_port_cap(page):
    reset(page, columns=12, rows=2, cab=256, view='data-flow')
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        for (let c = 0; c < 8; c++) app.addPanelToCustomPath(cap.panel(0, c));
        return { badge: cap.badge(), readout: cap.readout('data') };
    }""")
    assert out['badge']['pill'] == '8/8 on port · full', out['badge']
    assert '8/8 panels · full' in out['readout'], out['readout']
    assert '525,000 px/port' in out['readout'], out['readout']


def test_auto_power_cuts_the_wide_rows_instead_of_refusing(page):
    """The message the user hit is gone (the owner's ruling, 2026-11-01):
    Organized cuts the 28-wide row the way the custom fill does, 14 and
    14, each circuit inside one row and read from the left."""
    reset(page, autoPower=True)
    out = page.evaluate("""() => {
        const app = window.app, L = window.__cap.layer();
        const a = app.calculatePowerAssignments(L);
        return {
            why: app._socaPlanEmptyReason(L),
            error: a.error,
            sizes: (a.circuits || []).map(c => c.length),
            oneRow: (a.circuits || []).every(c => new Set(c.map(p => p.row)).size === 1),
            firstCols: (a.circuits || []).map(c => c[0].col),
        };
    }""")
    assert out['why'] is None and out['error'] is None, out
    assert out['sizes'] and all(n == 14 for n in out['sizes']), out
    assert out['oneRow'], out
    assert set(out['firstCols']) == {0, 14}, out


# ── The readout lives in the canvas strip, not on the wall ────────────────
# 2026-09-05: "when i am in custom mode on data and power this is in my way
# very often". The 72px badge left the canvas; the same text now sits in
# #custom-run-readout beside Fit / 1:1, written only by _drawActiveBadge and
# hidden by any frame that draws no custom run.

READOUT_JS = """() => {
    const el = document.getElementById('custom-run-readout');
    if (!el) return null;
    const sel = el.querySelector('.cr-selected');
    return {
        hidden: el.hidden,
        visible: !el.hidden && getComputedStyle(el).display !== 'none',
        label: el.querySelector('.cr-label').textContent,
        pill: el.querySelector('.cr-pill').textContent,
        full: el.classList.contains('cr-full'),
        power: el.classList.contains('cr-power'),
        selected: sel.hidden ? null : sel.textContent,
        selectedVisible: !sel.hidden && getComputedStyle(sel).display !== 'none',
        inStrip: !!el.closest('#canvas-controls'),
    };
}"""


def readout_el(page):
    return page.evaluate(READOUT_JS)


def test_the_strip_readout_carries_the_badge_text_while_drawing(page):
    reset(page)
    page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        for (let c = 0; c < 9; c++) app.addPanelToCustomPowerPath(cap.panel(0, c));
        cap.badge();
    }""")
    badge = page.evaluate("() => window.canvasRenderer._lastActiveBadge")
    ro = readout_el(page)
    assert ro is not None, 'no #custom-run-readout in the strip'
    assert ro['inStrip'], ro
    assert ro['visible'], ro
    assert ro['label'] == badge['label'], (ro, badge)
    assert ro['pill'] == badge['pill'] == '9/14 on circuit', (ro, badge)
    assert ro['full'] is False and ro['power'] is True, ro
    assert ro['selectedVisible'] is False, ro


def test_the_strip_readout_goes_yellow_at_capacity(page):
    reset(page)
    page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        for (let c = 0; c < 14; c++) app.addPanelToCustomPowerPath(cap.panel(0, c));
        cap.badge();
    }""")
    ro = readout_el(page)
    assert ro['visible'] and ro['pill'] == '14/14 on circuit · full', ro
    assert ro['full'] is True, ro


def test_the_strip_readout_shows_the_pending_marquee_count(page):
    reset(page)
    page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        app.selectPowerPanelsInRect(cap.layer(), cap.rect(14, 6, 128));
        cap.badge();
    }""")
    badge = page.evaluate("() => window.canvasRenderer._lastActiveBadge")
    ro = readout_el(page)
    assert badge['selected'] == 84, badge
    assert ro['visible'] and ro['selectedVisible'], ro
    assert ro['selected'] == '+84 selected', ro
    # Clearing the marquee takes the yellow pill with it on the next frame.
    page.evaluate("""() => {
        window.app.powerCustomSelection.clear();
        window.__cap.badge();
    }""")
    ro = readout_el(page)
    assert ro['visible'] and ro['selectedVisible'] is False, ro


def test_the_data_side_feeds_the_same_readout(page):
    reset(page, columns=12, rows=2, cab=256, view='data-flow')
    page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        for (let c = 0; c < 3; c++) app.addPanelToCustomPath(cap.panel(0, c));
        cap.badge();
    }""")
    badge = page.evaluate("() => window.canvasRenderer._lastActiveBadge")
    ro = readout_el(page)
    assert ro['visible'] and ro['power'] is False, ro
    assert ro['label'] == badge['label'] and ro['pill'] == badge['pill'] == '3/8 on port', (ro, badge)


def test_the_strip_readout_hides_when_custom_mode_is_off_or_the_view_changes(page):
    reset(page)
    page.evaluate("""() => {
        const app = window.app, cap = window.__cap;
        for (let c = 0; c < 4; c++) app.addPanelToCustomPowerPath(cap.panel(0, c));
        cap.badge();
    }""")
    assert readout_el(page)['visible'] is True
    # Another view: the power view's readout has no business on Pixel Map.
    page.evaluate("""() => {
        window.canvasRenderer.viewMode = 'pixel-map';
        window.__cap.badge();
    }""")
    assert readout_el(page)['visible'] is False, readout_el(page)
    # Back to Power, still custom: it returns with the same text.
    page.evaluate("""() => {
        window.canvasRenderer.viewMode = 'power';
        window.__cap.badge();
    }""")
    ro = readout_el(page)
    assert ro['visible'] and ro['pill'] == '4/14 on circuit', ro
    # Custom mode off on this layer: hidden on the very next frame.
    page.evaluate("""() => {
        const l = window.__cap.layer();
        l.powerFlowPattern = 'tl-h';
        l.powerCustomPath = false;
        window.__cap.badge();
    }""")
    assert readout_el(page)['visible'] is False, readout_el(page)
    # Auto power on the power view, custom on data: the data view shows its
    # own run, the power view shows nothing.
    reset(page, autoPower=True)
    page.evaluate("() => window.__cap.badge()")
    assert readout_el(page)['visible'] is False, readout_el(page)
    page.evaluate("""() => {
        window.canvasRenderer.viewMode = 'data-flow';
        window.__cap.badge();
    }""")
    ro = readout_el(page)
    assert ro['visible'] and ro['power'] is False and 'on port' in ro['pill'], ro


def test_nothing_is_painted_on_the_canvas_for_the_badge(page):
    """A render in custom mode with a full run and a pending marquee writes
    neither pill text through the canvas context - the readout is DOM."""
    reset(page)
    out = page.evaluate("""() => {
        const app = window.app, cap = window.__cap, r = window.canvasRenderer;
        for (let c = 0; c < 14; c++) app.addPanelToCustomPowerPath(cap.panel(0, c));
        app.selectPowerPanelsInRect(cap.layer(), { x1: 1, y1: 129, x2: 5 * 128 - 1, y2: 2 * 128 - 1 });
        const ctx = r.ctx;
        const calls = [];
        const orig = ctx.fillText;
        ctx.fillText = function (text) { calls.push(String(text)); return orig.apply(this, arguments); };
        try { r.render(); } finally { ctx.fillText = orig; }
        const badge = r._lastActiveBadge;
        return { badge, texts: calls };
    }""")
    badge = out['badge']
    assert badge['pill'] == '14/14 on circuit · full' and badge['selected'] == 5, badge
    texts = out['texts']
    assert badge['pill'] not in texts, [t for t in texts if 'on circuit' in t]
    assert not any('on circuit' in t or 'selected' in t for t in texts), texts
    ro = readout_el(page)
    assert ro['visible'] and ro['full'] and ro['selected'] == '+5 selected', ro

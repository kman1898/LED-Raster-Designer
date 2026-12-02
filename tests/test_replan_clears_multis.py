"""A power change that re-plans a screen's circuits unplugs the ones it changed.

The owner's report (2026-12-01): multis plugged into distro VX (CENTER on
VX1 and VX2, the side screens on VX3 and VX4), then every screen's panel
watts went from 500 to 250. CENTER went from 8 circuits to 6 and VX2
vanished from the middle of the distro; the side screens went from 5 to 3
circuits on the same multis. "If the ports change like that they should be
clearing, right?" Ruled the same day:

- When a power change re-plans a screen's circuits, only the circuits
  whose cabinets changed are cleared ("Only remove circuits it touches"):
  unplugged from their multi, their names back to the template, their
  cable lengths wiped. Every untouched circuit keeps its multi, box,
  socket, number, name and cable; a multi whose circuits all changed comes
  off its distro (home run and all), one with untouched circuits stays.
  V/H jumpers are kept, and one toast names the circuits.
- A circuit leaving the middle of a multi: the circuits before it stay on
  the multi, the circuits after it stay on the same box as a second part,
  each on its own socket; the socket it left stays free.
- Only the amps changing, every circuit keeping its cabinets: nothing is
  cleared.
- Another screen on the same distro keeps its numbers, with a gap.
- One undo brings it all back, with the change.
- A group is one wall: a re-plan of the wall clears the wall's multis.
- Opening a show never clears anything.

Every test checks the browser AND the server's project, waits on real
conditions, and leaves the shared server project as it found it
(conftest.server_project_guard).
"""

import copy
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import settled  # noqa: E402

JUMPERS = {'powerJumpV': 4, 'powerJumpH': 5}


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)")
    pg.wait_for_function(
        '() => window.app && Array.isArray(window.app.history) && window.app.history.length > 0',
        timeout=60000)
    pg.evaluate(HELPERS_JS)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_function("() => window.canvasRenderer && window.canvasRenderer.viewMode === 'power'")
    yield pg
    assert errors == [], errors
    context.close()


# 208V x 16A (80% of 20 A) / 665W = five cabinets a circuit, tl-v
# organized, five rows: a screen's `columns` IS its circuit count.
#   CENTER   8 wide: multi 1 (circuits 1-6) pinned to VX 1, multi 2
#            (circuits 7-8) pinned to VX 2, typed "TOP"; home runs 100' and
#            50', cables on circuits 1 and 7, circuit 3 labelled by hand.
#   OSR      5 wide: multi 1 on VX with no number picked, so it is dealt
#            the lowest free one, 3, and holds it.
#   OSL      5 wide: multi 1 pinned to VX 4.
# At 300 W a cabinet a circuit takes two columns, so CENTER re-plans; at
# 600 W it still takes one, so the amps change and the circuits do not.
HELPERS_JS = r"""
window.__rp = {
    screen(o) {
        o = Object.assign({
            type: 'screen', visible: true, locked: false,
            columns: 5, rows: 5, cabinet_width: 128, cabinet_height: 128,
            offset_x: 0, offset_y: 0, panel_weight: 20, weight_unit: 'kg',
            panelWatts: 665, powerVoltage: 208, powerAmperage: 20,
            processorType: 'novastar-armor', bitDepth: 8, frameRate: 60, lowLatency: false,
            flowPattern: 'tl-h', portMappingMode: 'organized',
            powerFlowPattern: 'tl-v', powerOrganized: true, powerMaximize: false,
            group_id: null, powerSocaDistro: {}, powerSocaNumber: {}, powerSocaNames: {},
            powerSocaLengths: {}, powerCircuitCables: {}, powerLabelOverrides: {},
            powerSocaKeying: 'index',
        }, o || {});
        o.panels = [];
        for (let r = 0; r < o.rows; r++) for (let c = 0; c < o.columns; c++) {
            o.panels.push({ id: r * o.columns + c, row: r, col: c,
                x: o.offset_x + c * o.cabinet_width, y: o.offset_y + r * o.cabinet_height,
                width: o.cabinet_width, height: o.cabinet_height,
                hidden: false, blank: false, halfTile: 'none' });
        }
        return o;
    },
    project(opts) {
        opts = opts || {};
        const cab = (ft) => ({ ft, connector: null });
        const s = (id, name, x, extra) => this.screen(Object.assign(
            { id, name, offset_x: x }, extra || {}, (opts.layers || {})[name] || {}));
        const layers = [
            s(2, 'CENTER', 0, Object.assign({ columns: 8,
                powerSocaDistro: { 1: 'd1', 2: 'd1' }, powerSocaNumber: { 1: 1, 2: 2 },
                powerSocaNames: { 2: 'TOP' }, powerSocaLengths: { 1: '100', 2: '50' },
                powerCircuitCables: { 1: cab(10), 7: cab(6) },
                powerLabelOverrides: { 5: 'HELLO' } }, %JUMPERS%)),
            s(3, 'OSR', 1400, { powerSocaDistro: { 1: 'd1' }, powerSocaLengths: { 1: '150' } }),
            s(4, 'OSL', 2400, { powerSocaDistro: { 1: 'd1' }, powerSocaNumber: { 1: 4 } }),
        ];
        const p = {
            name: 'Replan clears multis', cableUnit: 'ft', groups: [],
            distros: [{ id: 'd1', name: 'VX', ratingA: 400, system: '120/208',
                        voltage: 208, phase: 3 }],
            layers,
        };
        if (opts.group) {
            // CENTER and a one column screen beside it, one wall.
            layers.splice(1, 0, s(5, 'Screen4', 1024, { columns: 1, group_id: 'g1' }));
            layers[0].group_id = 'g1';
            p.groups = [{ id: 'g1', name: 'CENTER', layer_ids: [2, 5] }];
        }
        return p;
    },
    async j(method, url, body) {
        const r = await fetch(url, { method,
            headers: { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body) });
        const out = await r.json();
        if (!r.ok) throw new Error(url + ': ' + JSON.stringify(out));
        return out;
    },
    // The open path's own steps: the server takes the project, the client
    // adopts the server's copy, history starts over.
    async open(project) {
        const app = window.app;
        await app._layerSavesSettled();
        await this.j('PUT', '/api/project', project);
        app.project = await this.j('GET', '/api/project');
        app.dedupeProjectLayers('replan_clears_multis');
        app.selectedLayerIds = new Set();
        app._overrideEditing = null;
        app.selectLayer(app.project.layers[0]);
        app._circuitTailCache = null;
        app._distroFaceMemo = null;
        app._assignment = null;
        app.resetHistory('Initial State');
        app.renderLayers();
        document.querySelectorAll('#app-toast-host > div').forEach(t => t.remove());
        this.log = [];
        return true;
    },
    layer(name) {
        return window.app.project.layers.find(l => l.name === name);
    },
    // A screen's power as the person sees it: what it is plugged into, the
    // names its circuits print, its stores.
    state(name) {
        const app = window.app, l = this.layer(name);
        app._circuitTailCache = null;
        const circuits = app.screenCircuits(l);
        const copy = (v) => JSON.parse(JSON.stringify(v || {}));
        return {
            circuits: circuits.length,
            labels: circuits.map(c => app.getPowerCircuitLabel(l, c.num)),
            distro: copy(l.powerSocaDistro), number: copy(l.powerSocaNumber),
            names: copy(l.powerSocaNames), lengths: copy(l.powerSocaLengths),
            cables: Object.keys(l.powerCircuitCables || {}).map(Number).sort((a, b) => a - b),
            overrides: copy(l.powerLabelOverrides),
            jumpers: { powerJumpV: l.powerJumpV, powerJumpH: l.powerJumpH },
            watts: l.panelWatts,
        };
    },
    // The numbers taken on VX, in order, and the multi on each.
    boxes() {
        const app = window.app;
        app._circuitTailCache = null;
        const m = app._distroMultiNumbers('d1');
        return [...m.keys()].sort((a, b) => a - b).map(n => [n, m.get(n).map(x => x.layerName)]);
    },
    // Panel watts typed into the sidebar for the screen named, the way a
    // person commits it (the field's change).
    watts(name, value) {
        const app = window.app;
        app.selectLayer(this.layer(name));
        const el = document.getElementById('power-panel-watts');
        el.value = String(value);
        el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    // Each circuit of a screen as it stands: its number, label, cabinets,
    // the multi it is on and that multi's distro.
    circuits(name) {
        const app = window.app, l = this.layer(name);
        app._circuitTailCache = null;
        const socas = [...app._powerNaming(l).socas.values()];
        return app.screenCircuits(l).map(c => {
            const rec = socas.find(r => r.circuits.includes(c.num)) || {};
            return { num: c.num, label: app.getPowerCircuitLabel(l, c.num),
                     key: app._replanCircuitKey(l, c), multi: rec.name || null,
                     distro: rec.distroId || null,
                     cable: !!(l.powerCircuitCables || {})[c.num] };
        });
    },
    toasts() {
        return [...document.querySelectorAll('#app-toast-host > div')].map(t => t.textContent);
    },
    inflight() {
        const s = window.app._inflightLayerPuts;
        return !s || s.size === 0;
    },
    log: [],
};
if (!window.__rpHooked) {
    window.__rpHooked = true;
    const send = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (u, b) => {
        try {
            b.text().then(t => {
                const j = JSON.parse(t);
                if (j.action === 'replan_cleared_multis') window.__rp.log.push(j.details);
            });
        } catch (e) { /* the line goes anyway */ }
        return send(u, b);
    };
}
""".replace('%JUMPERS%', json.dumps(JUMPERS))


def _server():
    import app as app_module
    return app_module.current_project


def _srv_layer(name, project=None):
    p = project if project is not None else _server()
    return next((l for l in (p.get('layers') or []) if l.get('name') == name), None)


def _wait_server(pg, ok, timeout_ms=8000):
    """Poll the in-process server project until ok(project) holds; return it."""
    return settled(pg, lambda: copy.deepcopy(_server()), ok, timeout_ms)


def _open(pg, opts=None):
    pg.evaluate("(o) => window.__rp.open(window.__rp.project(o))", opts or {})
    _settle(pg)


def _settle(pg):
    pg.wait_for_function('() => window.__rp.inflight()')
    pg.evaluate("async () => { await window.app._layerSavesSettled(); }")


def _state(pg, name):
    return pg.evaluate("(n) => window.__rp.state(n)", name)


def _watts(pg, name, value):
    pg.evaluate("([n, v]) => window.__rp.watts(n, v)", [name, value])
    _settle(pg)


CLEARED_TOAST = ('CENTER: all 8 of its circuits changed, so they were unplugged from VX1 and TOP. '
                 'Plug them back in.')


def test_a_watts_change_that_replans_clears_the_screens_multis(page):
    """CENTER's panel watts 665 to 300: its circuits re-plan (8 to 4), so
    its multis come off VX, the names go back to S1-1, the home runs and
    circuit cables go, the jumpers stay, and the toast names the screen.
    The log says which multis left which distro, and why."""
    pg = page
    _open(pg)
    before = _state(pg, 'CENTER')
    assert before['circuits'] == 8, before
    assert before['labels'][0] == 'VX1-1' and before['labels'][4] == 'HELLO', before
    assert before['labels'][6] == 'TOP-1', before
    _watts(pg, 'CENTER', 300)
    after = _state(pg, 'CENTER')
    assert after['watts'] == 300
    assert after['circuits'] != before['circuits'] and after['circuits'] > 0, after
    assert after['distro'] == {} and after['number'] == {}, after
    assert after['names'] == {} and after['overrides'] == {}, after
    assert after['lengths'] == {} and after['cables'] == [], after
    assert after['labels'][0] == 'S1-1', after
    assert not any('VX' in x or 'TOP' in x or 'HELLO' in x for x in after['labels']), after
    assert after['jumpers'] == JUMPERS, after
    # the other screens did not re-plan and stay as they were
    assert _state(pg, 'OSR')['distro'] == {'1': 'd1'}
    assert _state(pg, 'OSR')['lengths'] == {'1': '150'}
    assert _state(pg, 'OSL')['distro'] == {'1': 'd1'}
    assert pg.evaluate("() => window.__rp.toasts()") == [CLEARED_TOAST]
    pg.wait_for_function("() => window.__rp.log.length > 0")
    line = pg.evaluate("() => window.__rp.log[0]")
    assert line['name'] == 'CENTER' and line['distros'] == ['d1'], line
    assert line['multis'] == ['VX1', 'TOP'], line
    assert line['circuitsBefore'] == 8 and line['circuitsAfter'] == after['circuits'], line
    assert line['circuits'] == before['labels'] and line['kept'] == 0, line
    assert 'CENTER (#2)' in line['_msg'] and 'from VX1, TOP (VX)' in line['_msg'], line
    assert '8 to %d circuits' % after['circuits'] in line['_msg'], line
    # the server holds the same
    srv = _wait_server(pg, lambda p: (_srv_layer('CENTER', p) or {}).get('powerSocaDistro') == {})
    c = _srv_layer('CENTER', srv)
    assert c['panelWatts'] == 300
    assert c.get('powerSocaNumber') == {} and c.get('powerSocaNames') == {}
    assert c.get('powerSocaLengths') == {} and c.get('powerCircuitCables') == {}
    assert c.get('powerLabelOverrides') == {}
    assert {k: c.get(k) for k in JUMPERS} == JUMPERS
    assert _srv_layer('OSR', srv)['powerSocaDistro'] == {'1': 'd1'}


def test_only_the_amps_changing_clears_nothing(page):
    """665 to 600 W: each circuit carries fewer amps, but every circuit
    keeps its five cabinets, so the multis stay plugged in, named and with
    their lengths, and no toast shows."""
    pg = page
    _open(pg)
    before = _state(pg, 'CENTER')
    _watts(pg, 'CENTER', 600)
    after = _state(pg, 'CENTER')
    assert after['watts'] == 600
    assert after['circuits'] == before['circuits'] == 8
    for key in ('labels', 'distro', 'number', 'names', 'lengths', 'cables', 'overrides', 'jumpers'):
        assert after[key] == before[key], key
    assert pg.evaluate("() => window.__rp.toasts()") == []
    assert pg.evaluate("() => window.__rp.boxes()") == [
        [1, ['CENTER']], [2, ['CENTER']], [3, ['OSR']], [4, ['OSL']]]
    srv = _wait_server(pg, lambda p: (_srv_layer('CENTER', p) or {}).get('panelWatts') == 600)
    assert _srv_layer('CENTER', srv)['powerSocaDistro'] == {'1': 'd1', '2': 'd1'}


def test_another_screen_on_the_distro_keeps_its_number_with_a_gap(page):
    """VX holds CENTER on 1 and 2, OSR on 3 (dealt, not picked) and OSL on
    4 (picked). CENTER re-plans and leaves: OSR stays on 3 and OSL on 4,
    in that order, and 1 and 2 are a gap. The order on the distro card
    does not change, and no multi the new plan lacks lingers on it."""
    pg = page
    _open(pg)
    assert pg.evaluate("() => window.__rp.boxes()") == [
        [1, ['CENTER']], [2, ['CENTER']], [3, ['OSR']], [4, ['OSL']]]
    osr = _state(pg, 'OSR')
    assert osr['labels'][0] == 'VX3-1', osr
    _watts(pg, 'CENTER', 300)
    assert pg.evaluate("() => window.__rp.boxes()") == [[3, ['OSR']], [4, ['OSL']]]
    assert _state(pg, 'OSR')['labels'] == osr['labels']
    assert _state(pg, 'OSL')['labels'][0] == 'VX4-1'
    # the distro card draws the boxes in number order: the gap, then OSR, OSL
    pg.evaluate("() => { window.app._circuitTailCache = null; window.app.renderHardwareDock(); }")
    tiles = pg.evaluate("""() => [...document.querySelectorAll('[data-hwdock^="slot-d1-"]')]
        .map(el => el.getAttribute('data-hwdock'))""")
    assert tiles[:4] == ['slot-d1-1', 'slot-d1-2', 'slot-d1-3', 'slot-d1-4'], tiles
    # the number OSR was dealt is held on the distro, so a reload keeps it
    srv = _wait_server(pg, lambda p: ((p.get('distros') or [{}])[0].get('multiNumbers') or {}) != {})
    assert srv['distros'][0]['multiNumbers'] == {'3:1': 3}, srv['distros'][0]


def test_one_undo_brings_the_change_and_the_multis_back(page):
    """Ctrl+Z once after the clear: the watts, the plugs, the numbers, the
    names, the lengths and the cables are all back, on the page and the
    server."""
    pg = page
    _open(pg)
    before = _state(pg, 'CENTER')
    boxes = pg.evaluate("() => window.__rp.boxes()")
    _watts(pg, 'CENTER', 300)
    assert _state(pg, 'CENTER')['distro'] == {}
    pg.evaluate("() => window.app.undo()")
    _settle(pg)
    assert _state(pg, 'CENTER') == before
    assert pg.evaluate("() => window.__rp.boxes()") == boxes
    srv = _wait_server(pg, lambda p: (_srv_layer('CENTER', p) or {}).get('panelWatts') == 665
                       and (_srv_layer('CENTER', p) or {}).get('powerSocaDistro') == {'1': 'd1', '2': 'd1'})
    c = _srv_layer('CENTER', srv)
    assert c['powerSocaLengths'] == {'1': '100', '2': '50'}
    assert sorted(int(k) for k in c['powerCircuitCables']) == [1, 7]
    assert c['powerSocaNames'] == {'2': 'TOP'} and c['powerLabelOverrides'] == {'5': 'HELLO'}
    # and redo takes them off again
    pg.evaluate("() => window.app.redo()")
    _settle(pg)
    assert _state(pg, 'CENTER')['distro'] == {}


def _join(xs):
    return xs[0] if len(xs) == 1 else ', '.join(xs[:-1]) + ' and ' + xs[-1]


def _expected_toast(screen, before, after):
    """The ruling worked by hand: every circuit that was on a distro and
    whose cabinets are on no circuit now is unplugged, named by the label
    it had, from the multi it was on."""
    keys = {c['key'] for c in after}
    gone = [c for c in before if c['distro'] and c['key'] not in keys]
    kept = [c for c in before if c['distro'] and c['key'] in keys]
    multis = _join(list(dict.fromkeys(c['multi'] for c in gone)))
    if len(gone) == 1:
        said = f"{screen}: circuit {gone[0]['label']} changed, so it was unplugged from {multis}."
    elif not kept:
        said = (f'{screen}: all {len(gone)} of its circuits changed, so they were '
                f'unplugged from {multis}.')
    else:
        said = (f"{screen}: circuits {_join([c['label'] for c in gone])} changed, so they "
                f'were unplugged from {multis}.')
    return f"{said} Plug {'it' if len(gone) == 1 else 'them'} back in."


def _circuits(pg, name):
    return pg.evaluate("(n) => window.__rp.circuits(n)", name)


def test_a_circuit_leaving_the_middle_of_a_multi(page):
    """Only the circuits a change touches come off (owner, 2026-12-01). A
    cabinet of column 3 is hidden, so circuit VX1-3 holds four cabinets now:
    it comes off VX1 and waits unplugged, its label back to the template.
    Every other circuit keeps its multi, box and socket: VX1-1 and VX1-2
    before it, VX1-4 to VX1-6 after it on the same box (the second part of
    the multi, number 1 held as a pin), TOP-1 and TOP-2 as they were, the
    typed label HELLO on circuit 5, the cables on 1 and 7 and both home
    runs. The socket VX1-3 left stays free. One undo puts it back."""
    pg = page
    _open(pg)
    before = _circuits(pg, 'CENTER')
    assert [c['label'] for c in before] == [
        'VX1-1', 'VX1-2', 'VX1-3', 'VX1-4', 'HELLO', 'VX1-6', 'TOP-1', 'TOP-2'], before
    # hidden the way Alt-painting a cabinet hides it: the server's set_hidden,
    # its rebuilt screen taken in, then the one history entry
    pg.evaluate("""async () => {
        const app = window.app, l = window.__rp.layer('CENTER');
        const p = l.panels.find(q => q.row === 4 && q.col === 2);
        await app._postLayerPanels(l.id, 'set_hidden', { panels: [{ id: p.id, hidden: true }] },
            data => {
                if (data && data.layer && app.applyServerLayer(data.layer, 'replan_test_hide')) {
                    app.saveState('Toggle Panel Visibility');
                }
            });
    }""")
    _settle(pg)
    after = _circuits(pg, 'CENTER')
    assert len(after) == 8, after
    labels = [c['label'] for c in after]
    assert labels[:2] == ['VX1-1', 'VX1-2'], labels
    assert not labels[2].startswith('VX') and after[2]['distro'] is None, after
    assert labels[3:] == ['VX1-4', 'HELLO', 'VX1-6', 'TOP-1', 'TOP-2'], labels
    assert [c['num'] for c in after if c['cable']] == [1, 7], after
    st = _state(pg, 'CENTER')
    assert sorted(st['lengths'].values()) == ['100', '50'], st
    assert st['jumpers'] == JUMPERS
    # the multi in two parts on its one box, TOP on its own: box 1 is the
    # head and the tail part, box 2 TOP
    assert pg.evaluate("() => window.__rp.boxes()") == [
        [1, ['CENTER', 'CENTER']], [2, ['CENTER']], [3, ['OSR']], [4, ['OSL']]]
    assert pg.evaluate("() => window.__rp.toasts()") == [
        'CENTER: circuit VX1-3 changed, so it was unplugged from VX1. Plug it back in.']
    assert pg.evaluate("() => window.__rp.toasts()") == [_expected_toast('CENTER', before, after)]
    pg.wait_for_function("() => window.__rp.log.length > 0")
    line = pg.evaluate("() => window.__rp.log[0]")
    assert line['circuits'] == ['VX1-3'] and line['kept'] == 7, line
    assert 'VX1-3 from VX1 (VX)' in line['_msg'], line
    srv = _wait_server(pg, lambda p: len((_srv_layer('CENTER', p) or {}).get('powerSocaDistro')
                                         or {}) == 3)
    assert sorted(_srv_layer('CENTER', srv)['powerSocaDistro'].values()) == ['d1'] * 3
    pg.evaluate("() => window.app.undo()")
    _settle(pg)
    assert _circuits(pg, 'CENTER') == before


def test_a_group_replan_clears_the_walls_multis(page):
    """CENTER and Screen4 are one wall; CENTER, the first member, owns its
    circuits and multis. 300 W on both re-plans the wall: every circuit
    whose cabinets changed comes off VX, the rest keep their seats, and the
    toast names them under the wall's owner."""
    pg = page
    _open(pg, {'group': True})
    before = _circuits(pg, 'CENTER')
    assert before[0]['label'] == 'VX1-1', before
    assert _state(pg, 'CENTER')['distro'] == {'1': 'd1', '2': 'd1'}
    pg.evaluate("""() => {
        const app = window.app, c = window.__rp.layer('CENTER');
        app.selectLayer(c);
        app.selectedLayerIds = new Set([c.id, window.__rp.layer('Screen4').id]);
        const el = document.getElementById('power-panel-watts');
        el.value = '300';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }""")
    _settle(pg)
    after = _circuits(pg, 'CENTER')
    keys = {c['key'] for c in after}
    gone = [c for c in before if c['key'] not in keys]
    assert gone, (before, after)
    for c in after:
        was = next((b for b in before if b['key'] == c['key']), None)
        if was:
            assert c['label'] == was['label'], (c, was)
        else:
            assert c['distro'] is None, c
    assert _state(pg, 'CENTER')['jumpers'] == JUMPERS
    assert pg.evaluate("() => window.__rp.toasts()") == [_expected_toast('CENTER', before, after)]


def test_max_capacity_replans_only_the_circuits_it_touches(page):
    """Organized to Max Capacity re-plans too: CENTER 6 x 4 at four
    cabinets a circuit, one column each, packs five a circuit. The circuits
    it changes come off VX1 with their cables; the last column, a circuit
    of its own either way, keeps VX1-6 and its cable. The toast is the
    unplugging's alone: nothing about cables moving to other circuits."""
    pg = page
    cab = {'ft': 10, 'connector': None}
    _open(pg, {'layers': {'CENTER': {
        'columns': 6, 'rows': 4, 'panelWatts': 208, 'powerAmperage': 6.25,
        'powerCircuitCables': {'1': cab, '2': cab, '5': cab, '6': cab}}}})
    before = _circuits(pg, 'CENTER')
    assert len(before) == 6 and [c['num'] for c in before if c['cable']] == [1, 2, 5, 6], before
    pg.evaluate("""() => {
        window.app.selectLayer(window.__rp.layer('CENTER'));
        const el = document.getElementById('power-maximize');
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }""")
    _settle(pg)
    after = _circuits(pg, 'CENTER')
    assert len(after) == 5, after
    last = before[-1]
    kept = [c for c in after if c['key'] == last['key']]
    assert kept and kept[0]['label'] == 'VX1-6' and kept[0]['cable'], (before, after)
    assert [c for c in after if c['distro'] and c['key'] != last['key']] == [], after
    assert [c['num'] for c in after if c['cable']] == [kept[0]['num']], after
    toast = _expected_toast('CENTER', before, after)
    assert toast.startswith('CENTER: circuits VX1-1, VX1-2'), toast
    assert pg.evaluate("() => window.__rp.toasts()") == [toast]
    assert pg.evaluate("() => window.app.history.slice(-1)[0].action") == 'Change Power Mode'


def test_opening_a_show_clears_nothing(page):
    """A show saved with CENTER at 300 W and both its multis still on VX
    (as an older build left it) opens as it was saved: nothing is
    unplugged on the page or the server, no toast. An edit after it that
    does not re-plan CENTER (its line width) leaves the multis alone too."""
    pg = page
    _open(pg, {'layers': {'CENTER': {'panelWatts': 300}}})
    opened = _state(pg, 'CENTER')
    assert opened['distro'] == {'1': 'd1', '2': 'd1'}, opened
    assert opened['lengths'] == {'1': '100', '2': '50'}, opened
    assert pg.evaluate("() => window.__rp.toasts()") == []
    assert _srv_layer('CENTER')['powerSocaDistro'] == {'1': 'd1', '2': 'd1'}
    pg.evaluate("""() => {
        const app = window.app, l = window.__rp.layer('CENTER');
        l.powerLineWidth = 12;
        app.updateLayers([l], true, 'Change Power Line Width');
    }""")
    _settle(pg)
    assert _state(pg, 'CENTER')['distro'] == {'1': 'd1', '2': 'd1'}
    assert pg.evaluate("() => window.__rp.toasts()") == []
    srv = _wait_server(pg, lambda p: (_srv_layer('CENTER', p) or {}).get('powerLineWidth') == 12)
    assert _srv_layer('CENTER', srv)['powerSocaDistro'] == {'1': 'd1', '2': 'd1'}
    assert pg.evaluate("() => window.__rp.log") == []


def test_a_commit_inside_an_open_compares_with_no_other_show(page):
    """File > Open resets history while the show going away is still
    loaded, then takes the new show in, and its repairs (a redraw left
    open, ended) can commit before the new show's own reset. That commit
    must not read the old show's circuits against the new one: a new show
    with the same screen ids, CENTER at 300 W and still plugged in, keeps
    its multis."""
    pg = page
    _open(pg)
    kept = pg.evaluate("""() => {
        const app = window.app;
        app.resetHistory('Initial State');
        const next = JSON.parse(JSON.stringify(app.project));
        next.layers.find(l => l.name === 'CENTER').panelWatts = 300;
        app.project = next;
        app.dedupeProjectLayers('replan_open_window');
        app._circuitTailCache = null;
        app.saveState('End Circuit Redraw');
        return JSON.parse(JSON.stringify(window.__rp.layer('CENTER').powerSocaDistro));
    }""")
    assert kept == {'1': 'd1', '2': 'd1'}, kept
    assert pg.evaluate("() => window.__rp.toasts()") == []
    assert pg.evaluate("() => window.__rp.log") == []

"""HELIOS switches of one model on one processor get letters.

Owner, 2026-12-21: two RS12 / MSM4214X on one HELIOS both read "RS12 /
MSM4214X" on the Fiber Plan and in the binder; "yes they should unless
renamed". So:

  * two or more switches of one model on one HELIOS read "RS12 / MSM4214X A"
    and "RS12 / MSM4214X B". One alone keeps the plain name, and so does one
    on each of two HELIOS units.
  * the letter is the output the switch is on, as an XD on output B is
    "XD B": a switch on 20G takes two and reads "A-B". Deleting switch A
    leaves B and C as they were, the way the other boxes keep theirs.
  * a name typed on a switch is never changed, and no letter repeats it.
    Cleared to blank, the switch goes back to its default name.
  * the letter is worked out (processor_catalog.switch_letters), never
    stored: opening a show saved without letters changes nothing in it, and
    adding or deleting a switch is still one undo step.
  * every surface reads the one name, and the pull list still counts the
    switches as one row of their model.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_helios_switch_letters.py
"""

import base64
import copy
import io
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import processor_catalog as catalog  # noqa: E402
from conftest import open_app, replaces_show  # noqa: E402
from test_fiber_strands import _cable, _link  # noqa: E402
from test_helios_20g_and_limits import (  # noqa: E402
    GSM, HELIOS_4K, HELIOS_8K, RS12, _ok, add_box, add_unit, set_inputs, the_card,
)
from test_snake_picker import OPEN_FETCHES_JS, PICKER_JS, SETTLE_JS, XLSX_JS  # noqa: E402

MODEL = 'RS12 / MSM4214X'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the name ──────────────────────────────────────────────────────────────

def _unit(client, unit=HELIOS_8K, switches=2, device=RS12):
    pid, cid = add_unit(client, unit)
    for _ in range(switches):
        _ok(add_box(client, pid, cid, device), 201)
    return pid, cid, [b['id'] for b in the_card(client, cid)['cvts']]


def _titles(client, cid):
    return [b['displayTitle'] for b in the_card(client, cid)['cvts']]


def _rename(client, pid, box, name):
    return _ok(client.put(f'/api/processors/{pid}/cvts/{box}', json={'name': name}))


@pytest.mark.parametrize('unit', [HELIOS_8K, HELIOS_4K])
def test_two_switches_of_one_model_read_a_and_b_and_one_alone_is_plain(client, unit):
    pid, cid, _boxes = _unit(client, unit, 1)
    assert _titles(client, cid) == [MODEL]
    _ok(add_box(client, pid, cid), 201)
    assert _titles(client, cid) == [f'{MODEL} A', f'{MODEL} B']


def test_one_switch_on_each_of_two_helios_stays_plain(client):
    _p1, one, _b1 = _unit(client, HELIOS_8K, 1)
    _p2, two, _b2 = _unit(client, HELIOS_4K, 1)
    assert _titles(client, one) == _titles(client, two) == [MODEL]


def test_the_letter_is_the_output_and_two_models_letter_apart(client):
    """An RS12 on trunk A, a GSM4210P on B, an RS12 on C: the RS12s are A
    and C, as their trunks say, and the GSM4210P is alone of its model."""
    pid, cid, _boxes = _unit(client, HELIOS_8K, 1)
    _ok(add_box(client, pid, cid, GSM), 201)
    _ok(add_box(client, pid, cid), 201)
    assert [(b['displayTitle'], b['trunkTitle']) for b in the_card(client, cid)['cvts']] == [
        (f'{MODEL} A', 'trunk A'), ('GSM4210P (legacy)', 'trunk B'), (f'{MODEL} C', 'trunk C')]


def test_a_20g_switch_letters_both_its_outputs(client):
    pid, cid, boxes = _unit(client, HELIOS_8K, 2)
    _ok(set_inputs(client, pid, boxes[0], 2))
    assert [(b['displayTitle'], b['trunkTitle']) for b in the_card(client, cid)['cvts']] == [
        (f'{MODEL} A-B', 'trunk A-B'), (f'{MODEL} C', 'trunk C')]
    # both on 20G
    _ok(set_inputs(client, pid, boxes[1], 2))
    assert _titles(client, cid) == [f'{MODEL} A-B', f'{MODEL} C-D']


def test_a_typed_name_is_kept_and_a_cleared_one_goes_back(client):
    pid, cid, boxes = _unit(client)
    _rename(client, pid, boxes[0], 'USR')
    assert _titles(client, cid) == ['USR', f'{MODEL} B']
    # paper puts the model before the typed name, as on any box
    assert [catalog.box_model_title(b) for b in the_card(client, cid)['cvts']] == [
        f'{MODEL} USR', f'{MODEL} B']
    _rename(client, pid, boxes[0], '')
    assert _titles(client, cid) == [f'{MODEL} A', f'{MODEL} B']


@pytest.mark.parametrize('typed', ['B', f'{MODEL} B', f'{MODEL.lower()}  b'])
def test_a_letter_never_repeats_a_typed_name(client, typed):
    """The switch on output A is typed as B: the one on output B takes the
    next letter that no name and no output in use has."""
    pid, cid, boxes = _unit(client)
    _rename(client, pid, boxes[0], typed)
    assert _titles(client, cid) == [typed.strip(), f'{MODEL} C']
    _ok(add_box(client, pid, cid), 201)
    assert _titles(client, cid) == [typed.strip(), f'{MODEL} D', f'{MODEL} C']


def test_deleting_a_leaves_b_and_c_and_the_next_switch_is_a(client):
    pid, cid, boxes = _unit(client, switches=3)
    assert _titles(client, cid) == [f'{MODEL} {n}' for n in 'ABC']
    before = client.get('/api/project').get_json()
    _ok(client.delete(f'/api/processors/{pid}/cvts/{boxes[0]}'))
    assert _titles(client, cid) == [f'{MODEL} B', f'{MODEL} C']
    # the freed output takes the next switch, and its letter
    _ok(add_box(client, pid, cid), 201)
    assert sorted(_titles(client, cid)) == [f'{MODEL} {n}' for n in 'ABC']
    # undo is the whole show put back
    _ok(client.put('/api/project', json=before))
    assert _titles(client, cid) == [f'{MODEL} {n}' for n in 'ABC']
    # the last one left is plain
    for box in boxes[:2]:
        _ok(client.delete(f'/api/processors/{pid}/cvts/{box}'))
    assert _titles(client, cid) == [MODEL]


def test_a_saved_show_reads_letters_and_nothing_is_written_in_it(client):
    _pid, cid, _boxes = _unit(client)
    saved = client.get('/api/project').get_json()
    assert [b['name'] for b in saved['processors'][-1]['slots'][0]['card']['cvts']] == ['', '']
    before = copy.deepcopy(saved['processors'])
    _ok(client.put('/api/project', json=saved))
    assert _titles(client, cid) == [f'{MODEL} A', f'{MODEL} B']
    assert client.get('/api/project').get_json()['processors'] == before


def test_a_third_switch_in_an_old_4k_show_gets_a_letter_too(client):
    """A show edited to hold more switches than the 4K has outputs: the one
    with no output still tells apart."""
    _pid, cid, _boxes = _unit(client, HELIOS_4K, 2)
    show = client.get('/api/project').get_json()
    cvts = show['processors'][-1]['slots'][0]['card']['cvts']
    cvts.append(dict(cvts[0], id='cvt-old'))
    _ok(client.put('/api/project', json=show))
    assert _titles(client, cid) == [f'{MODEL} {n}' for n in 'ABC']


def test_the_other_boxes_names_are_as_they_were(client):
    _ok(client.post('/api/processors', json={'deviceId': 'brompton-sx40'}), 201)
    card = client.get('/api/processors').get_json()['resolved'][-1]['slots'][0]['card']
    assert [b['displayTitle'] for b in card['cvts']] == [f'XD {n}' for n in 'ABCD']


def test_messages_the_phone_patch_and_the_backup_name_the_switch(client):
    pid, cid, boxes = _unit(client)
    tac = _cable(client, strands=12, connector='LC duplex')
    for box in boxes:
        _ok(_link(client, pid, box, 'p1', tac))
    cards = _ok(client.get('/api/fiber-phone/cables'))['cables']
    text = str(cards)
    assert f"'{MODEL} A'" in text and f"'{MODEL} B'" in text and f"'{MODEL}'" not in text, text
    # a strand already taken names the switch holding it
    strands = the_card(client, cid)['cvts'][0]['fiberLinks']['p1']['strands']
    refused = _link(client, pid, boxes[1], 'p1', tac, strands)
    assert refused.status_code == 400 and f'{MODEL} A' in refused.get_json()['error'], \
        refused.get_data(as_text=True)
    # a backup HELIOS keeps switches of its own, each mirroring one by name
    _ok(client.put(f'/api/processors/{pid}', json={'backupUnit': {'name': 'BU'}}))
    proc = client.get('/api/processors').get_json()['resolved'][-1]
    assert [b['displayTitle'] for b in proc['backupUnit']['boxes']] == [f'{MODEL} A', f'{MODEL} B']


# ── every surface ─────────────────────────────────────────────────────────

# One HELIOS "HX" with a switch per entry of `inputs`, each on its own TAC
# from Video World to the stage and feeding a screen of its own, the first
# ports of the first two on one snake.
SEED_JS = replaces_show("""async ({unit, inputs}) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url}: ${out.error || r.status}`);
            return out;
        });
    const last = (list) => list[list.length - 1];
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    proj.snakes = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables; delete proj.fiberSignals;
    delete proj.pullSheetEdits; delete proj.binder; delete proj.fiberPlan;
    await j('PUT', '/api/project', proj);
    const world = (await j('POST', '/api/beaches', {name: 'Video World'})).beach.id;
    const stage = (await j('POST', '/api/beaches', {name: 'Stage'})).beach.id;
    const hx = last((await j('POST', '/api/processors', {deviceId: unit, name: 'HX'})).processors);
    await j('PUT', `/api/processors/${hx.id}`, {beachId: world});
    const card = hx.slots[0].card.id;
    const pins = [], boxes = [];
    let res;
    for (const [i, n] of inputs.entries()) {
        res = await j('POST', `/api/processors/${hx.id}/cards/${card}/cvts`,
                      n > 1 ? {deviceId: 'megapixel-rs12', inputs: n} : {deviceId: 'megapixel-rs12'});
        const box = last(last(res.resolved).slots[0].card.cvts);
        boxes.push(box.id);
        await j('PUT', `/api/processors/${hx.id}/cvts/${box.id}`, {beachId: stage});
        const tac = last((await j('POST', '/api/fiber-cables', {kind: 'tac', strands: 12, ft: 200,
            connector: 'LC duplex', duplex: true, name: `RUN ${i + 1}`, fromBeachId: world, toBeachId: stage})).fiberCables).id;
        for (let k = 1; k <= n; k++) await j('PUT', `/api/processors/${hx.id}/cvts/${box.id}/fiber-links/p${k}`, {cable: tac});
        const layer = await j('POST', '/api/layer/add', {name: `WALL ${i + 1}`, columns: 4, rows: 3,
                                                        cabinet_width: 200, cabinet_height: 200});
        await j('PUT', `/api/layer/${layer.id}`, {processorType: 'megapixel-1g'});
        pins.push({layerId: String(layer.id), index: 0, cardId: card, port: box.portNumbers[0]});
    }
    res = await j('GET', '/api/processors');
    const cvts = last(res.resolved).slots[0].card.cvts;
    await j('POST', '/api/snakes', {name: 'SNAKE A', ft: 50, members: cvts.slice(0, 2).map(b => (
        {kind: 'cvt', id: b.id, socket: b.portNumbers[0]}))});
    const show = await j('GET', '/api/project');
    show.port_assignments = Object.assign({}, show.port_assignments, {pins});
    await j('PUT', '/api/project', show);
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    for (const id of boxes) app._setDataCableSheetOpen({kind: 'cvt', id}, false);
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('HELIOS Letters Seed');
    return {proc: hx.id, card, boxes};
}""")

# What each surface calls the switches.
SURFACES_JS = """async (ids) => {
    const app = window.app;
    await app._fpLoadManifest();
    await app._fpPreloadSprites();
    const proc = app._processorsResolved.find(p => p.id === ids.proc);
    const card = proc.slots[0].card;
    const boxes = ids.boxes.map(id => card.cvts.find(b => b.id === id)).filter(Boolean);
    const tables = {};
    const lines = app._bTableLines;
    app._bTableLines = function (book, spec) {
        (tables[spec.title] = tables[spec.title] || []).push(...(spec.rows || []).filter(r => r.cells).map(r => r.cells.slice()));
        return lines.apply(this, arguments);
    };
    const opts = {sheet: 'letter', palette: 'colour', sides: {power: false, data: true}, scope: {kind: 'show'},
                  cover: false, pull: true, hardware: true, fiber: true, wiring: true, titleBlock: false};
    let pages;
    try {
        pages = app.planBinder(opts).map((p, i) => ({kind: p.kind, page: (p.fiber || {}).page || '',
                                                     texts: app.renderBinderPage(opts, i).texts}));
    } finally { app._bTableLines = lines; }
    const model = app._fpModel();
    app._circuitTailCache = null;
    const pull = app.buildPullSheet();
    const rows = (list) => list.filter(r => r.type === 'RS12 / MSM4214X').map(r => [r.length, r.qty, r.label]);
    return {
        tray: boxes.map(b => {
            const el = document.querySelector(`[data-lrd-field="processor-cvt-name-${b.id}"]`);
            const cv = document.createElement('canvas').getContext('2d');
            cv.font = getComputedStyle(el).font;
            return {name: el.value || el.placeholder, title: JSON.parse(el.closest('[data-hwdock-payload]')
                        .dataset.hwdockPayload).title,
                    cut: !el.value && cv.measureText(el.placeholder).width > el.clientWidth};
        }),
        gear: boxes.map(b => app._buildBoxGearContent(proc, card, b).firstElementChild.textContent),
        snake: app.snakeChoiceText(app.getShowSnakes()[0]),
        plan: model.boxes.map(b => b.title),
        planShort: model.boxes.map(b => app._fpShortBox(b)),
        strands: app.binderFiberPage().cables.map(c => [...new Set(c.strands.filter(s => s.box).map(s => s.box))]),
        connections: app._bFiberConnectionRows(proc, app._bProcessorTitle(proc)).map(r => r.cells[3]),
        tables, pages,
        totals: rows(pull.totals), at: pull.positions.flatMap(p => rows(p.rows)),
    };
}"""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(OPEN_FETCHES_JS)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    yield pg, errors
    context.close()


def _seed(pg, unit, inputs):
    ids = pg.evaluate(SEED_JS, {'unit': unit, 'inputs': inputs})
    pg.evaluate(SETTLE_JS)
    return ids


@pytest.mark.parametrize('unit,inputs,letters', [
    (HELIOS_8K, [1, 1], ['A', 'B']),
    (HELIOS_4K, [1, 1], ['A', 'B']),
    (HELIOS_8K, [2, 1], ['A-B', 'C']),
])
def test_every_surface_reads_the_letters(page, unit, inputs, letters):
    pg, errors = page
    ids = _seed(pg, unit, inputs)
    got = pg.evaluate(SURFACES_JS, ids)
    want = [f'{MODEL} {n}' for n in letters]
    # the Hardware tray: the name field, whole, and what a drag calls it
    assert [t['name'] for t in got['tray']] == want, got['tray']
    assert [t['title'] for t in got['tray']] == want, got['tray']
    assert not any(t['cut'] for t in got['tray']), got['tray']
    # its gear, and the snake lists
    assert got['gear'] == want, got['gear']
    assert got['snake'] == f"SNAKE A · 2 channel · {', '.join(want)}", got['snake']
    # the Fiber Plan tab, its short names too
    assert got['plan'] == want, got['plan']
    assert got['planShort'] == [f'RS12 {n}' for n in letters], got['planShort']
    # the strand maps and the processor page's fiber rows
    assert got['strands'] == [[w] for w in want], got['strands']
    said = [c for c in got['connections'] if c]
    assert said == [f'Link {k} on {w}' for w, n in zip(want, inputs) for k in range(1, n + 1)], said
    # the binder's Breakout boxes table
    # (a page is laid out more than once, so a table may be planned twice)
    assert list(dict.fromkeys(r[0] for r in got['tables']['Breakout boxes'])) == want, got['tables']['Breakout boxes']
    # the data, wiring, fiber and processor pages each name both, none cut
    for kind in ('data', 'wiring', 'fiber', 'processor'):
        texts = [t for p in got['pages'] if p['kind'] == kind for t in p['texts']]
        for w in want:
            assert any(w in t for t in texts), (kind, w, texts)
        assert not [t for t in texts if 'RS12' in t and '…' in t], (kind, texts)
    # the pull list's page has the model's one row
    assert [t for p in got['pages'] if p['kind'] == 'pull' for t in p['texts'] if 'RS12' in t] == [MODEL]
    # the pull list: one row of the model, two of them, told apart in its label
    label = ', '.join(letters)
    assert got['totals'] == [['EA', 2, label]], got['totals']
    assert got['at'] == [['EA', 2, label]], got['at']
    assert not errors, errors


def test_the_excel_pull_sheet_counts_two_in_one_row(page):
    openpyxl = pytest.importorskip('openpyxl', reason='openpyxl not installed')
    pg, errors = page
    _seed(pg, HELIOS_8K, [1, 1])
    raw = pg.evaluate(XLSX_JS)
    assert raw, 'the pull sheet did not build'
    wb = openpyxl.load_workbook(io.BytesIO(base64.b64decode(raw)))
    rows = [[c.value for c in row if c.value is not None] for ws in wb.worksheets
            if ws.title != 'GEAR LIST' for row in ws.iter_rows()]
    said = [r for r in rows if MODEL in r]
    assert said and all('A, B' in r and 2 in r for r in said if 'A, B' in r), said
    assert len([r for r in said if 'A, B' in r]) == 1, said
    assert not errors, errors


def test_a_backup_helios_counts_its_own_switches_by_the_same_letters(page):
    """The backup unit keeps switches of its own: the binder says which one
    each mirrors, and the pull list has all four in the model's one row."""
    pg, errors = page
    ids = _seed(pg, HELIOS_8K, [1, 1])
    pg.evaluate("""(ids) => window.app._processorRequest(
        `/api/processors/${ids.proc}`, 'PUT', {backupUnit: {name: 'HX BU'}}, 'Add Backup Processor')""", ids)
    pg.evaluate(SETTLE_JS)
    got = pg.evaluate(SURFACES_JS, ids)
    assert got['totals'] == [['EA', 4, 'A, B, HX BU A, HX BU B']], got['totals']
    mirrors = [r[-1] for r in got['tables']['Breakout boxes'] if r[0] == MODEL]
    assert list(dict.fromkeys(mirrors)) == [f'{MODEL} A', f'{MODEL} B'], got['tables']['Breakout boxes']
    assert not errors, errors


def test_the_snake_list_on_a_port_names_both_switches(page):
    pg, errors = page
    ids = _seed(pg, HELIOS_8K, [1, 1])
    pg.locator(f'[data-lrd-field="data-cable-sheet-{ids["boxes"][1]}"]').click()
    pg.evaluate(SETTLE_JS)
    options = pg.evaluate(PICKER_JS, f'data-snake-pick-{ids["boxes"][1]}-14')['options']
    assert options[0] == f'SNAKE A · 2 channel · {MODEL} A, {MODEL} B', options
    assert not errors, errors


def test_an_added_switch_a_rename_and_a_delete_are_one_undo_step_each(page):
    pg, errors = page
    ids = _seed(pg, HELIOS_8K, [1, 1])
    state = """(ids) => {
        const app = window.app;
        const card = app._processorsResolved.find(p => p.id === ids.proc).slots[0].card;
        return {names: card.cvts.map(b => b.displayTitle), at: app.historyIndex, of: app.history.length,
                stored: app.project.processors.find(p => p.id === ids.proc).slots[0].card.cvts.map(b => b.name)};
    }"""

    def now():
        pg.evaluate(SETTLE_JS)
        return pg.evaluate(state, ids)

    def move(way):
        pg.evaluate(f'() => window.app.{way}()')
        return now()

    lettered = {'names': [f'{MODEL} A', f'{MODEL} B'], 'at': 0, 'of': 1, 'stored': ['', '']}
    # opened, read on every surface: nothing changed, nothing to undo
    pg.evaluate(SURFACES_JS, ids)
    assert now() == lettered

    pg.evaluate("""(ids) => window.app._processorRequest(
        `/api/processors/${ids.proc}/cards/${ids.card}/cvts`, 'POST',
        {deviceId: 'megapixel-rs12'}, 'Add Breakout Box')""", ids)
    got = now()
    assert got['names'] == [f'{MODEL} {n}' for n in 'ABC'] and (got['at'], got['of']) == (1, 2), got
    assert got['stored'] == ['', '', ''], got
    # delete A: B and C keep their letters; undo brings A back
    pg.evaluate("""(ids) => window.app._processorRequest(
        `/api/processors/${ids.proc}/cvts/${ids.boxes[0]}`, 'DELETE', undefined, 'Remove Breakout Box')""", ids)
    got = now()
    assert got['names'] == [f'{MODEL} B', f'{MODEL} C'] and got['at'] == 2, got
    assert move('undo')['names'] == [f'{MODEL} {n}' for n in 'ABC']
    assert move('redo')['names'] == [f'{MODEL} B', f'{MODEL} C']
    assert move('undo')['at'] == 1
    assert move('undo')['names'] == [f'{MODEL} A', f'{MODEL} B']

    # typed in the tray, then cleared there
    field = pg.locator(f'[data-lrd-field="processor-cvt-name-{ids["boxes"][0]}"]')
    field.fill('USR')
    field.press('Enter')
    got = now()
    assert got['names'] == ['USR', f'{MODEL} B'] and got['stored'] == ['USR', ''] and got['at'] == 1, got
    field.fill('')
    field.press('Enter')
    got = now()
    assert got['names'] == [f'{MODEL} A', f'{MODEL} B'] and got['stored'] == ['', ''] and got['at'] == 2, got
    assert not errors, errors

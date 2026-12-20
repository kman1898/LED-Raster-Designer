"""What the binder's FIBER pages draw (app-binder-fiber.js), case by case:
the drawing with a bubble per cable and the strand map with a row per
strand (owner, 2026-12-16, from two approved mockups).

Synthetic shows of SX40s and their XDs, built by BUILD_JS from a short spec:

  - THE APPROVED SHOW: one TAC 24 on a page of its own, two TAC 12s on one
    page, a strand map page for the first and one for the two together;
  - a full TAC 24 and two full TAC 12s still hold one page each;
  - a TAC 48 across six processors runs onto a second page, every part
    saying which it is, its strands in 24s, a double tracer named;
  - a bad strand is struck out and reads BAD, counted apart from the used
    and the spare ones, on the drawing too where a link still holds it;
  - a backup processor's links stand in its own block, onto X2;
  - Cat cables of their own, an opticalCON shared by two boxes, renamed and
    sub-unit strands, numbers, long names, a link with no cable and a box
    with only an old typed note;
  - on every one of them, at letter and tabloid, with the title block and
    without, on both palettes: no word is cut, no two words touch, no line
    or outline runs through a word, and nothing leaves the drawing area.

Runs over barrels and signals (Layout View), on a show LAYOUT_JS builds
(test_binder_fiber_pull.py):

  - a two-leg run makes one barrel sheet, an AT column for the barrel's
    location and a second CABLE column, each barrel joining strand k to
    strand k in its strands' colors, the spare strands under the rows;
  - a show with no barrel prints just as it did (the approved drawing's
    words pinned);
  - each leg's strand map names the barrel at its end, a signal prints
    with its own ends, the processor page says "via barrel at";
  - the barrel sheet is as clear as the others, and the same in Simple.

Run: python scripts/run_tests.py --files tests/test_binder_fiber_drawings.py
"""

import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show  # noqa: E402
from test_binder_ink import RULE_JS, _struck  # noqa: E402
from test_binder_sheet_bounds import BOUNDS_JS, TOL, _offenders  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _opts(**kw):
    opts = {'sheet': 'letter', 'palette': 'colour', 'sides': {'power': False, 'data': True},
            'scope': {'kind': 'show'}, 'cover': False, 'pull': False, 'hardware': False,
            'fiber': True, 'wiring': False, 'titleBlock': False}
    opts.update(kw)
    return opts


# A show of SX40s, four XDs each, on the cables `spec` names:
#   procs:  [{name, pairs (A to B, C to D), backup (its backup processor's
#             name), boxes: {index: name}}]
#   cables: [{kind, strands, ft, ..., more: [bodies sent to it after]}]
#   links:  [[proc, box, key, cable index or a copper link, extension]]
BUILD_JS = replaces_show("""async (spec) => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url} ${JSON.stringify(body)}: ${out.error || r.status}`);
            return out;
        });
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits; delete proj.binder;
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'WALL', columns: 8, rows: 8, cabinet_width: 200, cabinet_height: 200});
    const last = (list) => list[list.length - 1];
    const procs = [];
    for (const p of spec.procs) {
        const made = last((await j('POST', '/api/processors', {deviceId: 'brompton-sx40', name: p.name})).processors);
        const boxes = made.slots[0].card.cvts.map(b => b.id);
        procs.push({id: made.id, boxes});
        const put = {};
        if (p.backup) put.backupUnit = {name: p.backup};
        if (p.pairs) put.redundancy = true;
        if (Object.keys(put).length) await j('PUT', `/api/processors/${made.id}`, put);
        for (const [i, body] of Object.entries(p.boxes || {})) {
            await j('PUT', `/api/processors/${made.id}/cvts/${boxes[i]}`, body);
        }
    }
    const cables = [];
    for (const {more, ...body} of spec.cables) {
        const id = last((await j('POST', '/api/fiber-cables', body)).fiberCables).id;
        for (const m of more || []) await j('PUT', `/api/fiber-cables/${id}`, m);
        cables.push(id);
    }
    for (const [p, b, key, to, ext] of spec.links) {
        const url = `/api/processors/${procs[p].id}/cvts/${procs[p].boxes[b]}/fiber-links/${key}`;
        await j('PUT', url, typeof to === 'number' ? {cable: cables[to]} : to);
        if (ext) await j('PUT', url, {extension: ext});
    }
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_drawings');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.renderHardwareDock();
    return {procs, cables};
}""")

# The strands marked bad, by cable name: read off the cable record as the
# server sends it.
BAD_JS = """(bad) => {
    for (const c of window.app.project.fiberCables) if (bad[c.name]) c.badStrands = bad[c.name];
}"""

PAGES_JS = """(opts) => {
    const app = window.app;
    return app.planBinder(opts).map((p, i) => ({p, i})).filter(x => x.p.kind === 'fiber').map(({p, i}) => {
        const r = app.renderBinderPage(opts, i);
        return {number: p.number, title: p.title, sheetTitle: p.sheetTitle, scale: p.scale, fiber: p.fiber,
                names: p.names, texts: r.texts, sizes: r.textInfo, bubble: r.bubble, drawn: r.fiber,
                ops: r.record.ops};
    });
}"""

# Every word of every Fiber page against every other, and against every
# outline: two that touch, an edge of a box through one. (A bad strand's
# strike is a filled bar, meant to run through it.)
TOUCH_JS = """(opts) => {
    const app = window.app;
    const mc = document.createElement('canvas').getContext('2d');
    const out = [];
    app.planBinder(opts).forEach((p, i) => {
        if (p.kind !== 'fiber') return;
        const ops = app.renderBinderPage(opts, i).record.ops;
        const words = ops.filter(o => o.op === 'text' && String(o.text).trim() && !o.rotate).map(o => {
            mc.font = app._bFont(o.size, o.weight);
            const w = mc.measureText(o.text).width;
            const x = o.align === 'center' ? o.x - w / 2 : o.align === 'right' ? o.x - w : o.x;
            return {t: o.text, x0: x, x1: x + w, y0: o.y - o.size * 0.74, y1: o.y + o.size * 0.2};
        });
        words.forEach((a, k) => words.slice(k + 1).forEach(b => {
            if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1) {
                out.push(`${p.title}: "${a.t}" on "${b.t}"`);
            }
        }));
        for (const r of ops.filter(o => o.op === 'rect' && o.stroke)) {
            for (const a of words) {
                const across = a.x0 < r.x + r.w && a.x1 > r.x, down = a.y0 < r.y + r.h && a.y1 > r.y;
                if ((down && [r.x, r.x + r.w].some(x => a.x0 < x - 1 && a.x1 > x + 1))
                        || (across && [r.y, r.y + r.h].some(y => a.y0 < y - 1 && a.y1 > y + 1))) {
                    out.push(`${p.title}: an outline through "${a.t}"`);
                }
            }
        }
    });
    return out;
}"""


def _tac(n, **kw):
    return dict({'kind': 'tac', 'strands': n, 'ft': 1000, 'connector': 'LC duplex'}, **kw)


def _fan(ft):
    return {'kind': 'fanout', 'ft': ft}


def _unit(proc, cable, exts=(None, 50, 50, 50)):
    return [[proc, b, 'p1', cable] + ([_fan(ft)] if ft else []) for b, ft in enumerate(exts)]


# The show the mockups were drawn from: USR and USL on a TAC 24, STAGE RIGHT
# and STAGE LEFT on a TAC 12 each, their XDs in pairs.
APPROVED = {
    'procs': [{'name': n, 'pairs': True} for n in ('USR', 'USL', 'STAGE RIGHT', 'STAGE LEFT')],
    'cables': [_tac(24), _tac(12), _tac(12)],
    'links': _unit(0, 0) + _unit(1, 0, (50, 100, 50, 100)) + _unit(2, 1) + _unit(3, 2),
}
# Every strand of a TAC 24 used, and of two TAC 12s.
FULL = {
    'procs': [{'name': f'RACK {i + 1}'} for i in range(6)],
    'cables': [_tac(24), _tac(12), _tac(12)],
    'links': [[p, b, 'p1', 0, _fan(50)] for p in range(3) for b in range(4)]
    + [[3, b, 'p1', 1] for b in range(4)] + [[4, b, 'p1', 1 if b < 2 else 2] for b in range(4)]
    + [[5, b, 'p1', 2] for b in range(4)],
}
# A TAC 48 off six processors, a backup processor on a TAC of its own, an
# opticalCON QUAD over two XDs and two Cat cables.
BIG = {
    'procs': [{'name': 'RACK 1', 'pairs': True, 'backup': 'RACK 1 BU'}]
    + [{'name': f'RACK {i}', 'pairs': True} for i in range(2, 8)],
    'cables': [_tac(48), _tac(12), {'kind': 'opticalcon-quad', 'ft': 300}],
    'links': [[p, b, 'p1', 0] + ([_fan(75)] if b % 2 else []) for p in range(6) for b in range(4)]
    + [[0, b, 'b1', 1] for b in range(4)] + [[6, 0, 'p1', 2], [6, 1, 'p1', 2]]
    + [[6, 2, 'p1', {'copper': 'Cat6A', 'ft': 120}], [6, 3, 'p1', {'copper': 'Cat6', 'ft': 180, 'name': 'Stage left'}]],
}
BIG_BAD = {'TAC A': [47], 'TAC B': [3, 12]}
LONG = {
    'procs': [{'name': 'VIDEO WORLD FRONT OF HOUSE MAIN RACK PROCESSOR', 'pairs': True,
               'backup': 'VIDEO WORLD FRONT OF HOUSE SPARE RACK PROCESSOR',
               'boxes': {'0': {'name': 'UPSTAGE RIGHT BEHIND THE SCENIC WALL'},
                         '1': {'name': 'UPSTAGE LEFT BEHIND THE SCENIC WALL'}}},
              {'name': 'STAGELEFTVIDEOWORLDPROCESSORRACK'}],
    'cables': [_tac(24, name='MAIN SNAKE FROM VIDEO WORLD TO UPSTAGE CENTER', more=[
                   {'strandName': {'strand': 1, 'name': 'Main trunk to the right side of the wall'}}]),
               _tac(12, name='TAC B', more=[{'subunits': True}]),
               {'kind': 'mtp', 'strands': 24, 'ft': 300}],
    'links': [[0, b, 'p1', 0] + ([{'kind': 'fanout'}] if b else [{'kind': 'patch', 'ft': 10}]) for b in range(4)]
    + [[0, b, 'b1', 0] for b in range(2)] + [[1, 0, 'p1', 1], [1, 1, 'p1', 1], [1, 2, 'p1', 2], [1, 3, 'p1', 2]],
}


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    context.close()


def _show(pg, spec, bad=None):
    ids = pg.evaluate(BUILD_JS, spec)
    # every processor carries a screen, or the binder leaves it off
    assert pg.evaluate(FEED_JS) == len(spec['procs'])
    pg.evaluate(BAD_JS, bad or {})
    return ids


def _pages(pg, **kw):
    return pg.evaluate(PAGES_JS, _opts(**kw))


def _facts(pg):
    return {c['name']: c for c in pg.evaluate("() => window.app.binderFiberPage().cables")}


# ── the approved show ────────────────────────────────────────────────────

def test_one_tac_24_or_two_tac_12s_to_a_page(page):
    """The drawings first, then the strand maps; one size of type on every
    drawing and one on every map."""
    pg = page
    _show(pg, APPROVED)
    for kw in ({}, {'titleBlock': True}, {'sheet': 'tabloid'}, {'sheet': 'tabloid', 'titleBlock': True}):
        pages = _pages(pg, **kw)
        assert [p['title'] for p in pages] == [
            'Fiber · TAC A', 'Fiber · TAC B, TAC C', 'Fiber strands · TAC A', 'Fiber strands · TAC B, TAC C'], kw
        assert [p['fiber']['page'] for p in pages] == ['drawing'] * 2 + ['strands'] * 2
        assert pages[0]['scale'] == pages[1]['scale'] and pages[2]['scale'] == pages[3]['scale'], kw
    # on a letter sheet to itself the type is the size it was approved at,
    # or larger; a larger sheet prints it larger
    letter, tabloid = _pages(pg), _pages(pg, sheet='tabloid')
    assert all(p['scale'] >= 1 for p in letter), [p['scale'] for p in letter]
    assert all(b['scale'] > a['scale'] for a, b in zip(letter, tabloid))
    assert pg.errors == []


def test_the_drawing_says_everything_the_mockup_did(page):
    pg = page
    _show(pg, APPROVED)
    first = _pages(pg)[0]
    texts = first['texts']
    at = [texts.index(h) for h in ('PROCESSOR', 'OUTPUT', 'AT THE PROCESSOR', 'CABLE',
                                   'AT THE BREAKOUT', 'FAN-OUT', 'BREAKOUT BOX')]
    assert at == sorted(at), texts[:20]
    # one bubble for the cable: its name, kind and length once each
    for t in ('TAC A', 'TAC 24 · LC duplex', "1000'"):
        assert texts.count(t) == 1, (t, texts)
    assert texts.count('USR') == texts.count('USL') == 1 and texts.count('SX40') == 2, texts
    # its backup pairing, whole or broken after its comma
    assert ' '.join(texts).count('Backup: A to B, C to D') == 2, texts
    # an output and an input each, in its tab
    assert [texts.count(f'Trunk {x}') for x in 'ABCD'] == [2] * 4 and texts.count('X1') == 8, texts
    # the fan-outs' lengths: XD A of USR has none
    assert texts.count("50'") == 5 and texts.count("100'") == 2, texts
    # the far box of a pair, and the screen the near one feeds
    assert 'backup of XD A' in texts and 'FEED USR' in texts, texts
    assert not [t for t in texts if 'loop' in t.lower()], texts
    assert first['bubble']['note'] == ('Dashed: the fan-out at the breakout box. '
                                       'A TAC pair flips between its ends.'), first['bubble']
    links = first['fiber']['cables'][0]['links']
    assert [(x['unit'], x['output'], x['input']) for x in links] == [
        (u, f'Trunk {x}', 'X1') for u in ('USR', 'USL') for x in 'ABCD'], links


def test_the_tac_pair_is_turned_round_at_the_breakout(page):
    """The order the strands are drawn down the sheet at either end."""
    pg = page
    _show(pg, APPROVED)
    ops = [o for o in _pages(pg)[0]['ops'] if o['op'] == 'text' and o['text'][0].isdigit() and ' ' in o['text']]
    xs = sorted({round(o['x']) for o in ops})
    assert len(xs) == 2, xs
    near, far = ([o['text'] for o in sorted(ops, key=lambda o: o['y']) if round(o['x']) == x] for x in xs)
    assert near[:4] == ['1 Blue', '2 Orange', '3 Green', '4 Brown'], near
    assert far[:4] == ['2 Orange', '1 Blue', '4 Brown', '3 Green'], far
    assert near[-2:] == ['15 Green/Black', '16 Brown/Black'] and len(near) == len(far) == 16, near


def test_every_link_fans_into_its_bubble_from_both_sides(page):
    """A wire from each plug to the bubble, arriving at one point at either
    end of it: sixteen on the first page."""
    pg = page
    _show(pg, APPROVED)
    ops = _pages(pg)[0]['ops']
    curves = [o['points'] for o in ops if o['op'] == 'line' and len(o['points']) == 29]
    assert len(curves) == 16, len(curves)
    ends = {tuple(round(v) for v in c[-1]) for c in curves}
    assert len(ends) == 2, ends
    (ax, ay), (bx, by) = sorted(ends)
    assert ay == by and ax < bx, ends
    assert len({round(c[0][1]) for c in curves}) == 8


def test_the_strand_map_has_a_row_per_strand_with_its_signal(page):
    pg = page
    _show(pg, APPROVED)
    sheet = _pages(pg)[2]
    assert sheet['sheetTitle'] == 'FIBER STRANDS · TAC A' and "TAC 24 · LC duplex · 1000'" in sheet['texts']
    assert sheet['bubble']['note'] == ('16 of 24 strands used, 8 spare. '
                                       'The arrow is the way the light travels.'), sheet['bubble']
    cable = _facts(pg)['TAC A']
    assert (cable['used'], cable['spare'], cable['bad']) == (16, 8, 0)
    assert [s['n'] for s in cable['strands']] == list(range(1, 25))
    one, two = cable['strands'][:2]
    # the first of the pair sends from the processor, the second comes back
    assert (one['name'], one['processor'], one['output'], one['signal'], one['box'], one['input'], one['feeds']) == (
        'Blue', 'USR', 'Trunk A', 'TX', 'XD A', 'X1', 'FEED USR'), one
    assert (two['name'], two['signal'], two['box']) == ('Orange', 'RX', 'XD A'), two
    assert cable['strands'][2]['feeds'] == 'backup of XD A', cable['strands'][2]
    # drawn: TX one end and RX the other on every strand used, spares say so
    texts = sheet['texts']
    assert texts.count('TX') == texts.count('RX') == 16 and texts.count('spare') == 8, texts
    assert [texts.count(str(n)) for n in range(1, 25) if n != sheet['bubble']['number']] \
        == [1] * len([n for n in range(1, 25) if n != sheet['bubble']['number']]), texts
    # two cables on one page: each has its own line and its own count
    both = _pages(pg)[3]['texts']
    assert both.count("TAC 12 · LC duplex · 1000' · 8 of 12 used, 4 spare") == 2, both


# ── as full as they come, and fuller ─────────────────────────────────────

def test_a_full_tac_24_and_two_full_tac_12s_hold_one_page_each(page):
    pg = page
    _show(pg, FULL)
    for kw in ({}, {'titleBlock': True}, {'sheet': 'tabloid'}):
        pages = _pages(pg, **kw)
        assert [p['title'] for p in pages] == [
            'Fiber · TAC A', 'Fiber · TAC B, TAC C', 'Fiber strands · TAC A', 'Fiber strands · TAC B, TAC C'], kw
        assert [sum(len(c['links']) for c in p['fiber']['cables']) for p in pages[:2]] == [12, 12]
    # TAC B comes off two processors: each has its block
    assert pages[1]['fiber']['units'] == ['RACK 4', 'RACK 5', 'RACK 6'], pages[1]['fiber']


def test_a_tac_48_runs_onto_a_second_page_and_says_so(page):
    """Twenty four links over six processors: two drawings, three whole
    processors each, and two strand maps of 24. Every strand of it is on
    one of them, once; past 24 the second tracer is named."""
    pg = page
    _show(pg, BIG, BIG_BAD)
    pages = _pages(pg)
    assert [p['title'] for p in pages] == [
        'Fiber · TAC A (1 of 2)', 'Fiber · TAC A (2 of 2)', 'Fiber · TAC B, QUAD 1, Cat6A 1, Stage left',
        'Fiber strands · TAC A · strands 1 to 24', 'Fiber strands · TAC A · strands 25 to 48',
        'Fiber strands · TAC B, QUAD 1'], [p['title'] for p in pages]
    assert pages[0]['fiber']['units'] == ['RACK 1', 'RACK 2', 'RACK 3'], pages[0]['fiber']
    assert pages[1]['fiber']['units'] == ['RACK 4', 'RACK 5', 'RACK 6'], pages[1]['fiber']
    # each bubble names the cable and its part
    for i in (0, 1):
        assert f'{i + 1} of 2' in pages[i]['texts'] and 'TAC 48 · LC duplex' in pages[i]['texts']
    strands = [n for p in pages[3:5] for c in p['fiber']['cables'] for n in c['strands']]
    assert strands == list(range(1, 49))
    assert 'Orange/Black x2' in pages[4]['texts'] and 'Orange/Black x3' in pages[4]['texts']
    assert '26 Orange/Black x2' in pages[1]['texts']
    # the count is the whole cable's on both
    assert all(p['bubble']['note'].startswith('47 of 48 strands used, 0 spare, 1 bad') for p in pages[3:5])


# ── bad strands ──────────────────────────────────────────────────────────

def _red(page_, text):
    return [o['color'] for o in page_['ops'] if o['op'] == 'text' and o['text'] == text]


def test_a_bad_strand_is_struck_out_and_never_a_spare(page):
    """TAC B: strand 12, on nothing, and 3, which a link still holds; TAC A's
    47 in use. Red on a color set, ink on a black and white one."""
    pg = page
    _show(pg, BIG, BIG_BAD)
    cable = _facts(pg)['TAC B']
    assert (cable['used'], cable['spare'], cable['bad']) == (7, 3, 2), cable
    marked = [s for s in cable['strands'] if s['bad']]
    assert [(s['n'], s.get('box')) for s in marked] == [(3, 'XD B'), (12, None)], marked
    last = _pages(pg)[5]
    assert last['texts'].count('BAD') == 2 and last['texts'].count('do not use') == 1, last['texts']
    assert last['texts'].count('spare') == 3, last['texts']
    assert last['bubble']['note'].startswith('11 of 16 strands used, 3 spare, 2 bad (1 still in use).'), last['bubble']
    assert set(_red(last, 'BAD')) == {'#b8202f'}, _red(last, 'BAD')
    # struck out: a red bar across the strand's name
    for name in ('Green', 'Aqua'):
        word = next(o for o in last['ops'] if o['op'] == 'text' and o['text'] == name)
        assert [o for o in last['ops'] if o['op'] == 'rect' and o.get('fill') == '#b8202f'
                and o['x'] < word['x'] and o['x'] + o['w'] > word['x'] + 40
                and word['y'] - word['size'] < o['y'] < word['y']], name
    # on the drawing, both ends of the link that holds it
    drawing = _pages(pg)[2]
    assert drawing['texts'].count('BAD') == 2, drawing['texts']
    press = _pages(pg, palette='printer')[5]
    assert set(_red(press, 'BAD')) == {'#111111'}, _red(press, 'BAD')
    assert not [o for o in press['ops'] if '#b8202f' in (o.get('fill'), o.get('stroke'), o.get('color'))]


def test_the_processor_pages_strand_map_does_not_call_a_bad_strand_spare(page):
    pg = page
    _show(pg, BIG, BIG_BAD)
    rows = pg.evaluate("""() => {
        const app = window.app;
        const proc = app._processorsResolved.find(p => p.name === 'RACK 1');
        return app._bStrandMaps(proc).find(m => m.title.startsWith('Strand map · TAC B')).rows.map(r => r.cells[1]);
    }""")
    assert rows[2] == 'XD B · X2 · bad strand' and rows[11] == 'bad, do not use', rows
    assert rows.count('spare') == 3, rows


# ── everything else a link can be ────────────────────────────────────────

def test_a_backup_processor_has_a_block_of_its_own_onto_x2(page):
    pg = page
    _show(pg, BIG)
    sheet = _pages(pg)[2]
    assert sheet['fiber']['units'] == ['RACK 1 BU', 'RACK 7'], sheet['fiber']
    tac = sheet['fiber']['cables'][0]
    assert [(x['unit'], x['output'], x['box'], x['input']) for x in tac['links']] == [
        ('RACK 1 BU', f'Trunk {x}', f'XD {x}', 'X2') for x in 'ABCD'], tac
    assert 'backup of RACK 1' in ' '.join(sheet['texts']), sheet['texts']
    # and the main says who backs it up
    assert 'backed up by RACK 1 BU' in ' '.join(_pages(pg)[0]['texts'])


def test_an_opticalcon_crosses_inside_and_a_cat_cable_reads_its_kind(page):
    pg = page
    _show(pg, BIG)
    pages = _pages(pg)
    texts = pages[2]['texts']
    # the QUAD, shared by two XDs: the same order at both ends, crossing
    assert texts.count('crosses inside') == 2 and 'opticalCON QUAD' in texts, texts
    assert texts.count('1 Blue') == 4, texts
    # a Cat cable of its own: its bubble, its kind in each plug, its length
    # red past what its kind carries
    assert texts.count('Cat6A 1') == 1 and texts.count('Cat6A') == 2 and texts.count("120'") == 1, texts
    assert texts.count('Stage left') == 1 and texts.count('Cat6') == 3, texts
    assert _red(pages[2], "180'") == ['#b8202f'] and _red(pages[2], "120'") == ['#111111']
    # no strand map for a cable with no strands
    assert not [p for p in pages[3:] for c in p['fiber']['cables'] if c['id'] is None], pages[3:]


def test_renamed_and_sub_unit_strands_and_an_extension_that_is_not_a_fan_out(page):
    pg = page
    _show(pg, LONG)
    facts = _facts(pg)
    main = facts['MAIN SNAKE FROM VIDEO WORLD TO UPSTAGE CENTER']
    assert main['strands'][0]['name'] == 'Main trunk to the right side of the wall', main['strands'][0]
    assert facts['TAC B']['strands'][1]['name'] == 'Blue unit · 2 Orange', facts['TAC B']['strands'][1]
    # an MTP-24 Type A's 1 comes out on 13, as the processor page has it
    assert facts['MTP A']['strands'][0]['at'] == '13 Blue/Black', facts['MTP A']['strands'][0]
    first = _pages(pg)[0]
    assert 'EXTENSION' in first['texts'] and 'Duplex patch' in first['texts'], first['texts']
    assert first['texts'].count('no length') == 3, first['texts']
    assert first['bubble']['note'].startswith('Dashed: the extension at the breakout box.'), first['bubble']
    # a page with none on it has no such column
    other = next(p for p in _pages(pg) if p['title'].startswith('Fiber · TAC B'))
    assert 'EXTENSION' not in other['texts'] and 'Dashed' not in (other['bubble']['note'] or ''), other['texts']


def test_a_link_with_no_cable_and_an_old_typed_note_are_no_links_to_draw(page):
    """XD B has only the fiber typed on it by an old show, XD C and D nothing:
    the page draws XD A's link alone, and the note still prints where the
    box does."""
    pg = page
    spec = {'procs': [{'name': 'USR', 'boxes': {'1': {'fiberType': '12 Tac Fiber', 'fiberFt': 250}}}],
            'cables': [_tac(12)], 'links': [[0, 0, 'p1', 0]]}
    _show(pg, spec)
    pages = _pages(pg)
    assert [p['title'] for p in pages] == ['Fiber · TAC A', 'Fiber strands · TAC A']
    assert [x['box'] for x in pages[0]['fiber']['cables'][0]['links']] == ['XD A'], pages[0]['fiber']
    assert not [t for p in pages for t in p['texts'] if '12 Tac Fiber' in t or t in ('XD B', 'XD C', 'XD D')]
    note = pg.evaluate("""() => { const app = window.app;
        return app.fiberLegacyNote(app._fiberAllBoxes()[1].box); }""")
    assert note == "12 Tac Fiber 250'", note
    assert pg.errors == []


# ── on every sheet ───────────────────────────────────────────────────────

@pytest.mark.parametrize('name', ['approved', 'full', 'big', 'long'])
def test_every_word_is_whole_and_clear_of_everything_else(page, name):
    pg = page
    spec, bad = {'approved': (APPROVED, {'TAC A': [3, 17]}), 'full': (FULL, {'TAC B': [1, 2]}),
                 'big': (BIG, BIG_BAD), 'long': (LONG, {'TAC B': [1, 9], 'MTP A': [2]})}[name]
    _show(pg, spec, bad)
    wanted = pg.evaluate("() => window.app.binderFiberPage().procs.flatMap(p => p.links).length")
    for sheet in ('letter', 'a4', 'tabloid'):
        for block in (True, False):
            # (black and white changes inks, never places: one sheet of it)
            for palette in ('colour', 'printer') if sheet == 'letter' else ('colour',):
                kw = {'sheet': sheet, 'titleBlock': block, 'palette': palette}
                pages = _pages(pg, **kw)
                # every link is drawn once, every strand mapped once
                assert sum(len(c['links']) for p in pages if p['fiber']['page'] == 'drawing'
                           for c in p['fiber']['cables']) == wanted, kw
                mapped = [(c['name'], n) for p in pages if p['fiber']['page'] == 'strands'
                          for c in p['fiber']['cables'] for n in c['strands']]
                assert len(mapped) == len(set(mapped)) == sum(c['strands'] for c in spec['cables'] if 'strands' in c) \
                    + sum(4 for c in spec['cables'] if c['kind'] == 'opticalcon-quad'), kw
                texts = [t for p in pages for t in p['texts']]
                assert not [t for t in texts if '…' in t or '—' in t or '–' in t], (kw, texts)
                touching = pg.evaluate(TOUCH_JS, _opts(**kw))
                assert not touching, (kw, touching[:6])
                bad_marks = _offenders([p for p in pg.evaluate(BOUNDS_JS, [_opts(**kw), TOL]) if p['kind'] == 'fiber'])
                assert not bad_marks, (kw, bad_marks)
        struck = _struck([p for p in pg.evaluate(RULE_JS, [_opts(sheet=sheet)]) if p['kind'] == 'fiber'])
        assert not struck, (sheet, struck)
    assert pg.errors == []


def test_a_box_feeding_more_screens_than_a_page_holds_still_stays_on_it(page):
    """Its list is drawn whole, the page smaller, on the drawing and the map."""
    pg = page
    _show(pg, APPROVED)
    screens = ', '.join(f'SCREEN {i}' for i in range(1, 121))
    pg.evaluate("(t) => { window.app._bfBoxNote = () => t; }", screens)
    try:
        for kw in ({}, {'titleBlock': True}):
            pages = _pages(pg, **kw)
            for p in pages:
                said = ' '.join(p['texts'])
                # (a part of a map with spares alone names none)
                assert 'X1' not in p['texts'] or all(f'SCREEN {i}' in said for i in (1, 60, 120)), (p['title'], kw)
                assert not [t for t in p['texts'] if '…' in t], p['title']
            assert sum(len(c['links']) for p in pages for c in p['fiber']['cables'] if 'links' in c) == 16
            off = _offenders([p for p in pg.evaluate(BOUNDS_JS, [_opts(**kw), TOL]) if p['kind'] == 'fiber'])
            assert not off, (kw, off)
            touching = pg.evaluate(TOUCH_JS, _opts(**kw))
            assert not touching, (kw, touching[:6])
    finally:
        pg.evaluate("() => { delete window.app._bfBoxNote; }")


def test_simple_mode_and_the_rear_view_print_the_same_pages(page):
    pg = page
    _show(pg, APPROVED)

    def read(**kw):
        """Each page as it prints, but for its view's number: that counts
        the drawings before it."""
        out = []
        for p in _pages(pg, **kw):
            texts = list(p['texts'])
            texts.remove(str(p['bubble']['number']))
            out.append((p['title'], p['scale'], texts))
        return out

    full = read()
    assert len(full) == 4, full
    assert read(mode='simple', simpleMaps=True) == full
    assert read(view='rear') == full


# ── runs over barrels and signals (Layout View) ─────────────────────────

from test_binder_fiber_pull import LAYOUT_JS, MOCK  # noqa: E402

# The approved show's first drawing, word for word, as it printed before
# the barrel sheets came: a show with no barrel prints just as it did.
APPROVED_FIRST = [
    'FIBER · TAC A', 'PROCESSOR', 'OUTPUT', 'AT THE PROCESSOR', 'CABLE', 'AT THE BREAKOUT', 'FAN-OUT',
    'BREAKOUT BOX', 'TAC A', 'TAC 24 · LC duplex', "1000'",
    'Trunk A', 'X1', '1 Blue', '2 Orange', '2 Orange', '1 Blue',
    'Trunk B', 'X1', '3 Green', '4 Brown', '4 Brown', '3 Green', "50'",
    'Trunk C', 'X1', '5 Slate', '6 White', '6 White', '5 Slate', "50'",
    'Trunk D', 'X1', '7 Red', '8 Black', '8 Black', '7 Red', "50'",
    'Trunk A', 'X1', '9 Yellow', '10 Violet', '10 Violet', '9 Yellow', "50'",
    'Trunk B', 'X1', '11 Rose', '12 Aqua', '12 Aqua', '11 Rose', "100'",
    'Trunk C', 'X1', '13 Blue/Black', '14 Orange/Black', '14 Orange/Black', '13 Blue/Black', "50'",
    'Trunk D', 'X1', '15 Green/Black', '16 Brown/Black', '16 Brown/Black', '15 Green/Black', "100'",
    'USR', 'SX40', 'Backup: A to B, C to D', 'USL', 'SX40', 'Backup: A to B, C to D',
    'XD A', 'FEED USR', 'XD B', 'backup of XD A', 'XD C', 'XD D', 'backup of XD C',
    'XD A', 'FEED USL', 'XD B', 'backup of XD A', 'XD C', 'XD D', 'backup of XD C',
    '6', 'FIBER · TAC A', 'Dashed: the fan-out at the breakout box. A TAC pair flips between its ends.']


def _layout(pg, spec=MOCK):
    ids = pg.evaluate(LAYOUT_JS, spec)
    assert pg.evaluate(FEED_JS) == len(spec['procs'])
    return ids


def _kinds(pages):
    return [p['fiber']['page'] for p in pages]


def test_a_show_with_no_barrel_prints_as_it_did(page):
    pg = page
    _show(pg, APPROVED)
    pages = _pages(pg)
    assert _kinds(pages) == ['drawing', 'drawing', 'strands', 'strands']
    assert pages[0]['texts'] == APPROVED_FIRST
    assert set(pages[0]['fiber']) == {'page', 'w', 'rowH', 'units', 'cables'}
    assert 'barrels' in pg.evaluate("() => window.app.binderFiberPage()")
    assert pg.evaluate("() => window.app.binderFiberPage().barrels") == []


def test_a_two_leg_run_makes_one_barrel_sheet(page):
    """The TAC 12 to HL Truss and both TAC 4s on one sheet with an AT HL
    TRUSS column; each barrel joins strand k of the TAC 12's run to strand
    k of its TAC 4's; the TAC 24 no barrel joins keeps its own drawing."""
    pg = page
    _layout(pg)
    pages = _pages(pg)
    assert _kinds(pages) == ['drawing', 'barrels', 'strands', 'strands', 'strands', 'pull'], [p['title'] for p in pages]
    assert pages[0]['title'] == 'Fiber · TAC A' and 'AT HL TRUSS' not in pages[0]['texts']
    sheet = pages[1]
    assert sheet['title'] == 'Fiber · Video World to HL Truss, Screen C, Screen H'
    texts = sheet['texts']
    heads = ['PROCESSOR', 'OUTPUT', 'AT THE PROCESSOR', 'CABLE', 'AT HL TRUSS', 'CABLE', 'AT THE BREAKOUT', 'BREAKOUT BOX']
    assert texts[1:9] == heads, texts[:10]
    drawn = sheet['fiber']
    assert drawn['stages'] == 2 and drawn['heads'] == ['at HL Truss']
    assert [(c['name'], c['stage'], c['runs']) for c in drawn['cables']] == [
        ('VW-HL TRUSS', 0, 5), ('HL TRUSS-C', 1, 2), ('HL TRUSS-H', 1, 2)]
    # (a bubble's name may wrap at its words; its kind and length once)
    for t in ('TAC 12 · LC duplex', "300'", "150'", "120'"):
        assert texts.count(t) == 1, t
    assert texts.count('TAC 4 · LC duplex') == 2
    by = {(b['head'], tuple(map(tuple, b['pairs']))) for b in drawn['barrels']}
    assert by == {('barrel to XD A', (('1 Blue', '1 Blue'), ('2 Orange', '2 Orange'))),
                  ('barrel to XD B', (('3 Green', '3 Green'), ('4 Brown', '4 Brown'))),
                  ('barrel to XD A', (('5 Slate', '1 Blue'), ('6 White', '2 Orange'))),
                  ('barrel to Switch H', (('9 Yellow', '3 Green'), ('10 Violet', '4 Brown')))}
    assert all(b['at'] == 'HL Truss' and b['stage'] == 0 and b['per'] == 'pair' for b in drawn['barrels'])
    assert 'BARREL TO XD A' in texts and '5 Slate → ' in texts
    # the barrels yellow, each strand its color on both sides of it
    ops = sheet['ops']
    fills = [o for o in ops if o['op'] == 'rect' and o.get('fill') == '#fbefc4']
    assert len(fills) == 4, len(fills)
    swatches = {str(o.get('fill')).lower() for o in ops if o['op'] == 'rect'}
    colors = pg.evaluate("""() => {
        const app = window.app, c = app.getFiberCables().find(x => x.name === 'VW-HL TRUSS');
        return [1, 5, 6].map(n => app._bStrandPiece(n, c).swatch.base);
    }""")
    assert {c.lower() for c in colors} <= swatches, (colors, swatches)
    # the TAC 12's spare strands, beside the processor's plugs
    assert drawn['spares'] == [{'cable': 'VW-HL TRUSS', 'text': '8, 11-12 spare', 'side': 'processor'}]
    assert sheet['bubble']['note'] == ('Yellow: the barrels at HL Truss join VW-HL TRUSS to HL TRUSS-C and '
                                       'HL TRUSS-H. A TAC pair flips between its ends.')
    printer = _pages(pg, palette='printer')[1]
    assert not [o for o in printer['ops'] if o['op'] == 'rect' and o.get('fill') == '#fbefc4']
    assert printer['bubble']['note'].startswith('Shaded: the barrels at HL Truss')
    facts = pg.evaluate("() => window.app.binderFiberPage().barrels")
    assert facts == [{'cables': [['VW-HL TRUSS'], ['HL TRUSS-C', 'HL TRUSS-H']], 'stages': 2, 'runs': 5}]
    assert pg.errors == []


def test_each_legs_strand_map_names_the_barrel_at_its_end(page):
    pg = page
    _layout(pg)
    facts = _facts(pg)
    assert list(facts) == ['TAC A', 'VW-HL TRUSS', 'HL TRUSS-C', 'HL TRUSS-H']
    trunk = {s['n']: s for s in facts['VW-HL TRUSS']['strands']}
    assert trunk[5] == {'n': 5, 'name': 'Slate', 'bad': False, 'processor': 'HL DELAY', 'output': 'Trunk A',
                        'box': 'Barrel at HL Truss', 'input': 'HL TRUSS-H 1 Blue', 'feeds': 'to XD A · FEED HL DELAY',
                        'signal': 'TX'}
    assert trunk[6]['signal'] == 'RX' and trunk[6]['input'] == 'HL TRUSS-H 2 Orange'
    tail = {s['n']: s for s in facts['HL TRUSS-H']['strands']}
    assert tail[1] == {'n': 1, 'name': 'Blue', 'bad': False, 'processor': 'Barrel at HL Truss',
                       'output': 'VW-HL TRUSS 5 Slate', 'box': 'XD A', 'input': 'X1', 'feeds': 'FEED HL DELAY',
                       'signal': 'TX'}
    assert (facts['VW-HL TRUSS']['used'], facts['VW-HL TRUSS']['spare']) == (9, 3)
    # every leg's strands mapped once, on its own cable's map
    pages = [p for p in _pages(pg) if p['fiber']['page'] == 'strands']
    mapped = [(c['name'], n) for p in pages for c in p['fiber']['cables'] for n in c['strands']]
    assert len(mapped) == len(set(mapped)) == 24 + 12 + 4 + 4


def test_a_signal_prints_with_its_own_ends(page):
    pg = page
    _layout(pg)
    sheet = [p for p in _pages(pg) if p['fiber']['page'] == 'barrels'][0]
    links = {l['unit']: l for l in sheet['fiber']['links']}
    assert links['CAM 1 · 12G-SDI'] == {'unit': 'CAM 1 · 12G-SDI', 'output': 'OUT 3', 'box': 'Camera 1', 'input': 'IN',
                                        'signal': True, 'cables': ['VW-HL TRUSS']}
    assert links['PROD NET · Network']['cables'] == ['VW-HL TRUSS', 'HL TRUSS-H']
    assert links['PROD NET · Network']['box'] == 'Switch H'
    for t in ('CAM 1 · 12G-SDI', 'Router · Video World', 'Camera 1', 'HL Truss'):
        assert t in ' '.join(sheet['texts']), t
    trunk = {s['n']: s for s in _facts(pg)['VW-HL TRUSS']['strands']}
    assert (trunk[7]['processor'], trunk[7]['output'], trunk[7]['box'], trunk[7]['signal']) == (
        'CAM 1 · 12G-SDI', 'OUT 3', 'Camera 1', 'TX')
    assert 'processor' not in trunk[8]
    # a signal on a cable no barrel joins is drawn on that cable's drawing
    spec = dict(MOCK, signals=[{'name': 'CAM 2', 'type': 'sdi', 'from': {'place': 0, 'port': 'OUT 4'},
                                'to': {'place': 4, 'device': 'Camera 2'}, 'legs': [[3, None]]}])
    _layout(pg, spec)
    first = _pages(pg)[0]
    assert first['title'] == 'Fiber · TAC A'
    assert [x['unit'] for x in first['fiber']['cables'][0]['links']][-1] == 'CAM 2 · SDI'
    assert 'BiDi' not in first['bubble']['note']
    assert pg.errors == []


def test_the_processor_page_says_via_barrel_at(page):
    pg = page
    _layout(pg)
    rows = pg.evaluate("""() => {
        const app = window.app;
        const proc = app._processorsResolved.find(p => p.name === 'HL DELAY');
        return app._bFiberConnectionRows(proc, 'HL DELAY').filter(r => r.link).map(r => r.cells);
    }""")
    assert rows[0][1] == ('VW-HL TRUSS (TAC 12 · LC duplex) via barrel at HL Truss '
                          'to HL TRUSS-H (TAC 4 · LC duplex)'), rows
    # at the processor its first leg's strands, at the breakout its last's
    assert rows[0][2] == '5 Slate · 6 White' and rows[0][4] == '2 Orange · 1 Blue', rows


def test_the_barrel_sheet_is_clear_on_every_sheet_and_the_same_in_simple(page):
    pg = page
    _layout(pg)
    for sheet in ('letter', 'tabloid'):
        for palette in ('colour', 'printer'):
            kw = {'sheet': sheet, 'titleBlock': sheet == 'tabloid', 'palette': palette}
            touching = pg.evaluate(TOUCH_JS, _opts(**kw))
            assert not touching, (kw, touching[:6])
            off = _offenders([p for p in pg.evaluate(BOUNDS_JS, [_opts(**kw), TOL]) if p['kind'] == 'fiber'])
            assert not off, (kw, off)
            texts = [t for p in _pages(pg, **kw) for t in p['texts']]
            assert not [t for t in texts if '…' in t or '—' in t or '–' in t or 'loop' in t.lower()], kw
        struck = _struck([p for p in pg.evaluate(RULE_JS, [_opts(sheet=sheet)]) if p['kind'] == 'fiber'])
        assert not struck, (sheet, struck)

    def read(**kw):
        out = []
        for p in _pages(pg, **kw):
            texts = list(p['texts'])
            texts.remove(str(p['bubble']['number']))
            out.append((p['title'], p['scale'], texts))
        return out

    full = read()
    assert read(mode='simple', simpleMaps=True) == full
    assert pg.errors == []

"""Show Circuit Amps: the power map's tags show amps only when it is checked.

The owner, 2026-12-18, looking at a 3fer pill that read "3fer · 16.2 A of
20 A" on three left-aligned lines: "the tags don't need to show how much
amps per two fer or three fer. maybe we add a check box for that? also it
should be centered not left adjusted", then "the show amps should be just
for any power circuit", "but again only when checked".

  - #show-power-circuit-amps, "Show Circuit Amps", sits in Power settings
    right under "Show 2fer / 3fer Tags". Per screen (showPowerCircuitAmps),
    default OFF, saved shows included: only an explicit true checks it.
  - Off: no tag of the map wears amps. A shared circuit reads "2fer" /
    "3fer", a circuit of one run has no tag. OVER always shows: "3fer ·
    OVER", or "OVER" alone on a circuit of one run or with the 2fer / 3fer
    tags off.
  - On: EVERY circuit's tag reads its amps against its breaker, "16.2 A of
    20 A": at average on a circuit that reads at average (a screen planned
    by average power), at max on every other one. "3fer · 4.3 A of 20 A"
    with the 2fer / 3fer tags on, "4.3 A of 20 A" with them off, "· OVER"
    after it past its limit.
  - The text of a circuit's pill is centered on every line, on the map and
    on the binder's sheets; a cable tag and a data tag are as they were.
  - The binder's power maps follow the box, and it saves, reloads, undoes
    and travels with a copy like Show Cable Tags.

The wall: five columns of six 50 W panels at 208 V on 20 A breakers, each
column a circuit drawn by hand, columns 1 to 3 sharing one through a 3fer
(900 W, 4.3 A) and columns 4 and 5 alone (300 W, 1.4 A each).

Run locally (each session takes its own free port):
    python -m pytest tests/test_show_circuit_amps.py -v --browser chromium
"""

import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app  # noqa: E402
from test_box_power_runs import QUIET  # noqa: E402
from test_power_tags_wrap import BINDER_JS, build, column  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 1000})
    context.add_init_script(QUIET)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'power'")
    yield pg, errors, e2e_server
    context.close()


def amps_wall(**off):
    """Columns 1 to 3 on one 3fer, columns 4 and 5 alone; `off` is the
    screen's own settings (showPowerCircuitAmps absent unless given)."""
    return {'name': 'AMPS', 'cols': 5, 'rows': 6, 'cw': 200,
            'paths': [column(c, 6) for c in range(5)], 'merge': [[1, 2, 3]],
            'off': off}


# Every circuit pill (registry kind 'gang') the power map draws: its text,
# lines and whether they are centered, left to right. `exportMode` draws
# the pass the exporter and the binder draw.
PILLS_JS = """(exportMode) => {
    const app = window.app, r = window.canvasRenderer;
    const prev = [r.viewMode, r.exportMode];
    app._circuitTailCache = null;
    let boxes;
    try {
        r.viewMode = 'power'; r.exportMode = !!exportMode;
        r.startLabelProbe(); r.render(); boxes = r.endLabelProbe();
    } finally { [r.viewMode, r.exportMode] = prev; r.render(); }
    return boxes.filter(b => b.kind === 'gang').sort((a, b) => a.x - b.x || a.y - b.y)
        .map(b => ({ text: b.text, lines: b.pill.lines, centered: b.pill.centered }));
}"""


def pills(pg, export=False):
    return pg.evaluate(PILLS_JS, export)


def texts(pg, export=False):
    """The distinct pill texts, in order of first appearance left to right
    (a shared circuit may hang its pill off more than one disc)."""
    out = []
    for p in pills(pg, export):
        if p['text'] not in out:
            out.append(p['text'])
    return out


def setting(pg, **o):
    """Set the wall's own settings and draw again."""
    pg.evaluate("""(o) => {
        const app = window.app, l = app.project.layers[0];
        Object.assign(l, o);
        app._circuitTailCache = null;
        app.selectLayer(l);
        app.loadLayerToInputs();
        window.canvasRenderer.render();
    }""", o)


STATE_JS = """() => {
    const app = window.app, l = app.project.layers[0];
    const box = document.getElementById('show-power-circuit-amps');
    return { flag: l.showPowerCircuitAmps === undefined ? null : l.showPowerCircuitAmps,
             checked: !!(box && box.checked),
             action: app.history[app.historyIndex] ? app.history[app.historyIndex].action : null };
}"""

SERVED_JS = """async (name) => {
    const p = await (await fetch('/api/project')).json();
    const l = (p.layers || []).find(x => x.name === name);
    return l ? (l.showPowerCircuitAmps === undefined ? null : l.showPowerCircuitAmps) : 'missing';
}"""


def served(pg, name, expect, timeout_ms=4000):
    waited, got = 0, None
    while waited <= timeout_ms:
        got = pg.evaluate(SERVED_JS, name)
        if got is expect:
            return got
        pg.wait_for_timeout(250)
        waited += 250
    return got


# -- the box -------------------------------------------------------------------

def test_the_box_sits_under_the_2fer_tags_box_unchecked(page):
    """In Power settings right under Show 2fer / 3fer Tags, before Show
    Cable Tags, labeled exactly "Show Circuit Amps", and unchecked on a
    screen that never had the key (a show saved before it) and on a new
    screen."""
    pg, errors, _ = page
    build(pg, amps_wall())
    out = pg.evaluate("""async () => {
        const box = document.getElementById('show-power-circuit-amps');
        const row = box.closest('.info-row');
        const ids = [...row.parentElement.querySelectorAll('input[type=checkbox]')].map(e => e.id);
        const label = row.querySelector('label[for="show-power-circuit-amps"]').textContent;
        const res = await fetch('/api/layer/add', { method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ name: 'NEW ONE', columns: 2, rows: 2, cabinet_width: 100, cabinet_height: 100,
                                   offset_x: 3000, offset_y: 0 }) });
        const added = await res.json();
        return { ids, label, added: added.showPowerCircuitAmps === true };
    }""")
    i = out['ids'].index('show-power-nfer-tags')
    assert out['ids'][i + 1:i + 3] == ['show-power-circuit-amps', 'show-power-cable-tags'], out
    assert out['label'] == 'Show Circuit Amps', out
    assert out['added'] is False, out
    # the wall was built with no key at all, the way an older show opens
    build(pg, amps_wall())
    state = pg.evaluate(STATE_JS)
    assert state['flag'] in (None, False) and not state['checked'], state
    assert pg.evaluate(SERVED_JS, 'AMPS') in (None, False)
    assert texts(pg) == ['3fer'], pills(pg)
    assert errors == [], errors


def test_the_box_follows_the_selected_screen(page):
    pg, errors, _ = page
    build(pg, amps_wall())
    out = pg.evaluate("""() => {
        const app = window.app, l = app.project.layers[0];
        const box = document.getElementById('show-power-circuit-amps');
        app.selectLayer(l);
        l.showPowerCircuitAmps = true; app.loadLayerToInputs(); const on = box.checked;
        l.showPowerCircuitAmps = false; app.loadLayerToInputs(); const off = box.checked;
        delete l.showPowerCircuitAmps; app.loadLayerToInputs(); const absent = box.checked;
        return { on, off, absent };
    }""")
    assert out == {'on': True, 'off': False, 'absent': False}, out
    assert errors == [], errors


# -- what the tags say -----------------------------------------------------------

def test_unchecked_no_tag_wears_amps(page):
    """A shared circuit reads just 3fer, a circuit of one run has no tag;
    with the 2fer / 3fer tags off there is no tag at all. The picture the
    exporter draws is the same."""
    pg, errors, _ = page
    build(pg, amps_wall())
    assert texts(pg) == ['3fer'], pills(pg)
    assert texts(pg, export=True) == ['3fer']
    setting(pg, showPowerCircuitAmps=False)
    assert texts(pg) == ['3fer']
    setting(pg, showPowerNferTags=False)
    assert texts(pg) == [] and texts(pg, export=True) == []
    assert errors == [], errors


def test_unchecked_over_still_shows(page):
    """1,000 W panels: the 3fer carries 86.5 A and each single column 28.8 A,
    past 16 A (80% of 20 A on a standard distro). OVER is a warning, not a
    figure: it shows with the box off, alone with the 2fer / 3fer tags off."""
    pg, errors, _ = page
    build(pg, amps_wall(panelWatts=1000))
    assert texts(pg) == ['3fer · OVER', 'OVER'], pills(pg)
    assert len([p for p in pills(pg) if p['text'] == 'OVER']) == 2
    setting(pg, showPowerNferTags=False)
    assert texts(pg) == ['OVER'], pills(pg)
    assert errors == [], errors


def test_checked_every_circuit_reads_its_amps_at_max(page):
    """Planned by max, every circuit reads its max amps against its 20 A
    breaker: the 3fer after its 3fer, each single column alone. With the
    2fer / 3fer tags off the 3fer's figure stands alone."""
    pg, errors, _ = page
    build(pg, amps_wall(showPowerCircuitAmps=True))
    assert texts(pg) == ['3fer · 4.3 A of 20 A', '1.4 A of 20 A'], pills(pg)
    assert len([p for p in pills(pg) if p['text'] == '1.4 A of 20 A']) == 2
    assert texts(pg, export=True) == ['3fer · 4.3 A of 20 A', '1.4 A of 20 A']
    setting(pg, showPowerNferTags=False)
    assert texts(pg) == ['4.3 A of 20 A', '1.4 A of 20 A'], pills(pg)
    assert errors == [], errors


def test_checked_over_follows_the_figure(page):
    pg, errors, _ = page
    build(pg, amps_wall(panelWatts=1000, showPowerCircuitAmps=True))
    assert texts(pg) == ['3fer · 86.5 A of 20 A · OVER', '28.8 A of 20 A · OVER'], pills(pg)
    setting(pg, showPowerNferTags=False)
    assert texts(pg) == ['86.5 A of 20 A · OVER', '28.8 A of 20 A · OVER'], pills(pg)
    assert errors == [], errors


def test_checked_a_screen_planned_by_average_reads_its_average(page):
    """25 W average a panel: the 3fer reads 2.2 A, each single column 0.7 A,
    at average; unchecked, nothing but the 3fer."""
    pg, errors, _ = page
    build(pg, amps_wall(panelWattsAvg=25, powerPlanAverage=True))
    readsAvg = pg.evaluate("""() => window.app.getSocaPlan(window.app.project.layers[0])
        .flatMap(s => s.legs).every(l => l.readsAvg === true)""")
    assert readsAvg
    assert texts(pg) == ['3fer'], pills(pg)
    setting(pg, showPowerCircuitAmps=True)
    assert texts(pg) == ['3fer · 2.2 A of 20 A', '0.7 A of 20 A'], pills(pg)
    setting(pg, showPowerNferTags=False)
    assert texts(pg) == ['2.2 A of 20 A', '0.7 A of 20 A'], pills(pg)
    assert errors == [], errors


# -- centered ---------------------------------------------------------------------

def test_a_circuit_pill_is_centered_on_every_line(page):
    """The 3fer with its amps wraps over three lines, each centered in the
    pill, on the canvas, as is a data tag of more than one line (owner,
    2026-12-23); a tag on one line is as it was."""
    pg, errors, _ = page
    out = pg.evaluate("""() => {
        const r = window.canvasRenderer, ctx = r.ctx, texts = [], rects = [];
        const lay = (t, w) => { const l = r.cableTagLayout(t, 40, w); return [l.lines, l.centered]; };
        const layouts = {
            amps: lay('3fer · 16.2 A of 20 A'), fer: lay('3fer'), over: lay('3fer · OVER'),
            single: lay('16.2 A of 20 A · OVER'), alone: lay('OVER'),
            cable: lay("25' TRUE1"), cableOne: lay("25' TRUE1", false), data: lay('Snake 1 SR Primary Long Name'),
        };
        const t = ctx.fillText, b = ctx.roundRect;
        ctx.fillText = function (s, x, y) { texts.push([s, x, ctx.textAlign]); return t.apply(ctx, arguments); };
        ctx.roundRect = function (x, y, w, h) { rects.push([x, w]); return b.apply(ctx, arguments); };
        try { r.drawCableTag('3fer · 16.2 A of 20 A', 100, 100, 40, undefined, { side: 'below' }, 'gang'); }
        finally { ctx.fillText = t; ctx.roundRect = b; }
        return { layouts, texts, rects };
    }""")
    lo = out['layouts']
    assert lo['amps'] == [['3fer ·', '16.2 A', 'of 20 A'], True], lo
    for k in ('fer', 'over', 'single', 'alone', 'cable'):
        assert lo[k][1] is True, (k, lo)
    assert len(lo['data'][0]) > 1 and lo['data'][1] is True, lo
    assert lo['cableOne'][1] is False, lo
    [(left, w)] = out['rects']
    assert [t[0] for t in out['texts']] == ['3fer ·', '16.2 A', 'of 20 A'], out
    for _, x, align in out['texts']:
        assert align == 'center' and x == pytest.approx(left + w / 2), out
    # and on the map itself
    build(pg, amps_wall(showPowerCircuitAmps=True))
    assert all(p['centered'] for p in pills(pg)), pills(pg)
    assert errors == [], errors


# -- it travels -----------------------------------------------------------------

def test_the_box_saves_undoes_reloads_and_copies(page):
    """One click writes every selected screen in one named history step and
    reaches the server; undo and redo take it back and forth with the box;
    a reload keeps it; a copy of the screen carries it."""
    pg, errors, server = page
    build(pg, amps_wall())
    pg.evaluate("""() => { const a = window.app; a.project.layers.forEach(l => a._fillLayerDefaults(l));
                         a.selectLayer(a.project.layers[0]); a.loadLayerToInputs();
                         a.resetHistory('Show Circuit Amps'); }""")
    pg.locator('#show-power-circuit-amps').click()
    pg.wait_for_timeout(900)
    state = pg.evaluate(STATE_JS)
    assert state == {'flag': True, 'checked': True, 'action': 'Toggle Circuit Amps'}, state
    assert texts(pg) == ['3fer · 4.3 A of 20 A', '1.4 A of 20 A'], pills(pg)
    assert served(pg, 'AMPS', True) is True

    pg.evaluate('() => window.app.undo()')
    pg.wait_for_timeout(900)
    state = pg.evaluate(STATE_JS)
    assert state['flag'] is False and not state['checked'], state
    assert texts(pg) == ['3fer'], pills(pg)
    assert served(pg, 'AMPS', False) is False

    pg.evaluate('() => window.app.redo()')
    pg.wait_for_timeout(900)
    state = pg.evaluate(STATE_JS)
    assert state['flag'] is True and state['checked'], state
    assert served(pg, 'AMPS', True) is True

    # a reload opens it checked
    open_app(pg, server)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'power'")
    pg.evaluate("() => { const a = window.app; a.selectLayer(a.project.layers.find(l => l.name === 'AMPS')); a.loadLayerToInputs(); }")
    state = pg.evaluate(STATE_JS)
    assert state['flag'] is True and state['checked'], state
    assert texts(pg) == ['3fer · 4.3 A of 20 A', '1.4 A of 20 A'], pills(pg)

    # a copy carries it
    copy = pg.evaluate("""async () => {
        const app = window.app;
        app.selectLayer(app.project.layers.find(l => l.name === 'AMPS'));
        app.copyLayer();
        const before = app.project.layers.length;
        app.pasteLayer();
        for (let i = 0; i < 100 && app.project.layers.length === before; i++) await new Promise(r => setTimeout(r, 50));
        await (app._layerSavesSettled ? app._layerSavesSettled() : Promise.resolve());
        const c = app.project.layers[app.project.layers.length - 1];
        const s = (await (await fetch('/api/project')).json()).layers.find(l => l.id === c.id);
        return { name: c.name, flag: c.showPowerCircuitAmps, served: s ? s.showPowerCircuitAmps : 'missing',
                 shared: app.GROUP_SHARED_LAYER_FIELDS.includes('showPowerCircuitAmps') };
    }""")
    assert copy['name'] != 'AMPS' and copy['flag'] is True and copy['served'] is True, copy
    assert copy['shared'], copy
    assert errors == [], errors


def test_the_binder_power_maps_follow_the_box(page):
    """The binder's power maps print what the screen shows: no amps with the
    box off, every circuit's amps with it on, and on a wiring sheet (which
    paints the pills itself) each line of a circuit's pill centered."""
    pg, errors, _ = page
    build(pg, amps_wall())
    pages = pg.evaluate(BINDER_JS, 'full')
    assert pages
    gang = {n['text'] for p in pages for n in p['drawn'] if n['kind'] == 'gang'}
    assert gang == {'3fer'}, gang
    setting(pg, showPowerCircuitAmps=True)
    pages = pg.evaluate(BINDER_JS, 'full')
    gang = {n['text'] for p in pages for n in p['drawn'] if n['kind'] == 'gang'}
    assert gang == {'3fer · 4.3 A of 20 A', '1.4 A of 20 A'}, gang
    wired = 0
    for p in pages:
        if not p['drawn'][0]['later']:
            continue
        wired += 1
        for i, t in enumerate(p['texts']):
            if t[0] != 'pill' or i + 1 >= len(p['texts']):
                continue
            nxt = p['texts'][i + 1]
            if nxt[0] in ('1.4 A of 20 A', '3fer ·', '3fer · 4.3 A of 20 A'):
                assert nxt[2] == 'center' and nxt[1] == pytest.approx(t[1] + t[2] / 2), (nxt, t)
    assert wired, [p['title'] for p in pages]
    assert errors == [], errors

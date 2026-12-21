"""The Layout View tab (src/static/js/app-layout-view.js), read only.

The show's fiber as one picture: the processors on the left in their gear
drawings, the locations where barrels join cables in the middle, the boxes
on the right, every fiber cable a white bubble and every strand a curve in
its own color. A click on a bubble or a strand shows that fiber in the
Selected fiber panel, whose buttons open the windows the Data tab already
has.

What this pins, on a small show made here (an SX40 at Video World whose two
boxes share a TAC 24, one with a 50' fan-out; an MCTRL4K whose CVT4K-S is
fed over a TAC 12 to HL Truss, a barrel there, and a TAC 4 on; a screen
on each processor's first box):

  * the tab sits between Data and Power, and opening it puts its own view
    over the canvas;
  * the layout: Video World with both processors, HL Truss with its one
    barrel, the three bubbles, every box, in their columns left to right;
  * a click on a bubble, and on a strand, fills the panel with the cable's
    own figures, and its buttons open the Strands window, the phone code
    and the tray's own editor, whose change lands in the drawing;
  * Live light rings a plug in green once it is checked off, as a phone
    checks it, at a processor and at a barrel, and lets go when the check
    does;
  * a pan, a wheel zoom and the zoom buttons paint the plan again without
    working the layout out again; an edit does work it out again;
  * a show with no fiber says so and points at the Data tab.

Counts, not clocks, decide: the paint times are printed for the record. A
picture of each view is saved where LRD_LV_SHOTS names a folder; the
private show (tests/fixtures-local/live-show-c.json, never committed) is
drawn where it is present, and skipped where it is not (CI).

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_layout_view.py
"""
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, private_fixture, private_fixture_missing, replaces_show, settled  # noqa: E402
from test_fiber_phone import Show  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402

SHOT_DIR = os.environ.get('LRD_LV_SHOTS')
SHOW_C = private_fixture('live-show-c.json', 'LRD_LIVE_SHOW_C_JSON')


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');"
        "localStorage.removeItem('lrd_layout_view');}catch(e){}")
    pg = context.new_page()
    for kind in ('open-file', 'select-directory', 'save-file'):
        pg.route(f'**/api/native-dialog/{kind}',
                 lambda r: r.fulfill(status=200, content_type='application/json',
                                     body='{"cancelled": true}'))
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg._errors = errors
    open_app(pg, e2e_server)
    yield pg
    context.close()
    assert errors == [], errors


class FiberShow(Show):
    """Video World and HL Truss. USR (an SX40) at Video World: USR A and USR
    B on TAC A (24, LC duplex, 1000'), USR A with a 50' fan-out, strand 24
    marked bad. HL CHAT (an MCTRL4K) at Video World: its CVT4K-S, at Stage,
    over VW TRUSS (TAC 12, 300') to HL Truss, a barrel there, and TRUSS C
    (TAC 4, 150') on."""

    def __init__(self, base):
        super().__init__(base, name='Layout View test')

        def beach(name):
            return self.send('POST', '/api/beaches', {'name': name})['beach']['id']
        self.vw, self.truss, self.stage = beach('Video World'), beach('HL Truss'), beach('Stage')
        self.usr, self.xds = self.sx40('USR', boxes=('USR A', 'USR B'))
        self.send('PUT', f'/api/processors/{self.usr}', {'beachId': self.vw})
        st = self.send('POST', '/api/processors', {'deviceId': 'novastar-mctrl4k', 'name': 'HL CHAT'})
        chat = st['processors'][-1]
        self.chat = chat['id']
        card = chat['slots'][0]['card']['id']
        st = self.send('POST', f'/api/processors/{self.chat}/cards/{card}/cvts',
                       {'deviceId': 'novastar-cvt4k-s', 'pair': False})
        self.cvt = next(p for p in st['processors'] if p['id'] == self.chat)['slots'][0]['card']['cvts'][0]['id']
        self.send('PUT', f'/api/processors/{self.chat}', {'beachId': self.vw})
        self.send('PUT', f'/api/processors/{self.chat}/cvts/{self.cvt}', {'beachId': self.stage})
        self.tac = self.cable(strands=24, name='TAC A', connector='LC duplex', duplex=True, ft=1000)
        self.trunk = self.cable(strands=12, name='VW TRUSS', connector='LC duplex', duplex=True, ft=300)
        self.tail = self.cable(strands=4, name='TRUSS C', connector='LC duplex', duplex=True, ft=150)
        for box in self.xds[:2]:
            self.link(self.usr, box, cable=self.tac)
        self.link(self.usr, self.xds[0], extension={'kind': 'fanout', 'ft': 50})
        self.send('PUT', f'/api/fiber-cables/{self.tac}/strands/24', {'bad': True})
        self.link(self.chat, self.cvt, cable=self.tail, via=[{'cable': self.trunk, 'at': self.truss}])

    def patch_leg(self, pid, box, end, leg=None, on=True):
        body = {'end': end, 'patched': on}
        if leg is not None:
            body['leg'] = leg
        return self.send('PUT', f'/api/processors/{pid}/cvts/{box}/fiber-links/p1/patched', body)


def _open_tab(pg):
    pg.locator('#view-tabs [data-mode="layout-view"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'layout-view'"
                         " && window.app._lv && window.app._lv.plan && window.app._lv.stats.paints > 0")


@pytest.fixture()
def show(page, e2e_server):
    s = FiberShow(e2e_server)
    open_app(page)
    # a screen on each processor's first box, so the processors print and
    # their fiber goes on the pick list
    assert page.evaluate(FEED_JS) == 2
    _open_tab(page)
    page.wait_for_function("() => (window.app._lv.plan.bubbles || []).length === 3")
    return s


def _shot(pg, name):
    if SHOT_DIR:
        os.makedirs(SHOT_DIR, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOT_DIR, name))


# What the plan drew, in words: the groups by kind, the bubbles, the
# barrels, the boxes, and where the columns are.
PLAN_JS = r"""() => {
    const p = window.app._lv.plan;
    const g = (kind) => p.groups.filter(x => x.kind === kind);
    return {
        empty: p.empty,
        procs: g('procs').map(x => [x.title, x.nodes.map(n => n.name)]),
        locs: g('loc').map(x => [x.title, x.barrels.length, Math.round(x.x)]),
        screens: g('screen').map(x => [x.title, x.nodes.map(n => n.name)]),
        bubbles: Object.fromEntries(p.bubbles.map(b => [b.cable.name, { col: b.col, x: Math.round(b.x), lines: b.lines }])),
        procX: Math.round(Math.max(...g('procs').map(x => x.x + x.w))),
        boxX: Math.round(Math.min(...g('screen').map(x => x.x))),
        runs: p.runs.map(r => r.id),
        fans: p.fanouts.map(f => f.text),
    };
}"""

# Where the whole drawing sits on the view's canvas, in its pixels.
FITS_JS = r"""() => {
    const st = window.app._lv, b = st.plan.bounds, c = document.getElementById('lv-canvas');
    return { left: st.panX + b.x0 * st.zoom, right: st.panX + b.x1 * st.zoom, width: c.clientWidth,
             top: st.panY + b.y0 * st.zoom, bottom: st.panY + b.y1 * st.zoom, height: c.clientHeight };
}"""

# One paint, timed over many: the clock is too coarse for a single frame.
PAINT_MS_JS = "() => { const a = window.app, t = performance.now(); for (let i = 0; i < 200; i++) a._lvPaint();" \
              " return (performance.now() - t) / 200; }"


def _fits(pg):
    f = pg.evaluate(FITS_JS)
    return -1 <= f['left'] and f['right'] <= f['width'] + 1 and -1 <= f['top'] and f['bottom'] <= f['height'] + 1, f


# A world point on the view's canvas, as a mouse position on the page.
SCREEN_JS = r"""([x, y]) => {
    const st = window.app._lv, r = document.getElementById('lv-canvas').getBoundingClientRect();
    return [r.left + st.panX + x * st.zoom, r.top + st.panY + y * st.zoom];
}"""


def _at(pg, x, y):
    return pg.evaluate(SCREEN_JS, [x, y])


def _bubble(pg, name):
    return pg.evaluate("(n) => { const b = window.app._lv.plan.bubbles.find(b => b.cable.name === n);"
                       " return [b.cx, b.cy, b.x, b.y, b.w, b.h]; }", name)


def _side(pg):
    return pg.evaluate("""() => {
        const s = document.getElementById('lv-side-body');
        const f = (k) => { const el = s.querySelector(`[data-lv-field="${k}"]`); return el ? el.textContent : null; };
        return { name: f('name'), route: f('route'), fiber: f('fiber'), ends: f('ends'), mode: f('mode'),
                 length: f('length'), strands: f('strands'),
                 swatches: [...s.querySelectorAll('.lv-swatch')].map(x => x.dataset.state),
                 actions: [...s.querySelectorAll('[data-lv-action]')].map(b => b.textContent),
                 pick: [...s.querySelectorAll('.lv-pick-row')].map(r => r.textContent),
                 none: (s.querySelector('.lv-side-none') || {}).textContent || null };
    }""")


# ── the tab ───────────────────────────────────────────────────────────────

def test_the_tab_sits_between_data_and_power(page, show):
    modes = page.evaluate("() => [...document.querySelectorAll('#view-tabs .view-tab[data-mode]')].map(t => t.dataset.mode)")
    assert modes.index('layout-view') == modes.index('data-flow') + 1 == modes.index('power') - 1, modes
    assert page.inner_text('#view-tabs [data-mode="layout-view"]') == 'Layout View'
    state = page.evaluate("""() => ({
        view: !document.getElementById('lv-view').hidden,
        strip: getComputedStyle(document.getElementById('canvas-controls')).display,
        panel: [...document.querySelectorAll('.tab-panel[data-tab="layout-view"]')].every(p => p.style.display === 'block'),
        title: document.getElementById('left-sidebar-view').textContent,
        dock: document.getElementById('hardware-dock').classList.contains('view-hidden'),
    })""")
    assert state == {'view': True, 'strip': 'none', 'panel': True, 'title': 'Layout View', 'dock': True}, state
    # the panel's lists: every fiber, and every location with what is there
    rows = page.evaluate("""() => ({
        fibers: [...document.querySelectorAll('#lv-fibers .lv-row-name')].map(x => x.textContent),
        places: [...document.querySelectorAll('#lv-locations .lv-row')].map(x => x.textContent),
    })""")
    assert rows['fibers'] == ['TAC A', 'VW TRUSS', 'TRUSS C']
    assert rows['places'] == ['Video World2 processors', 'HL Truss1 barrel', 'Stage1 box'], rows
    # nothing picked yet: the panel says how to pick
    assert _side(page)['none'] == 'Click a fiber cable or a strand to see it here.'
    # another tab puts the canvas back
    page.locator('#view-tabs [data-mode="power"]').click()
    assert page.evaluate("() => document.getElementById('lv-view').hidden"
                         " && getComputedStyle(document.getElementById('canvas-controls')).display !== 'none'")
    _open_tab(page)


def test_a_show_with_a_barrel_draws_its_location_barrel_bubbles_and_boxes(page, show):
    plan = page.evaluate(PLAN_JS)
    assert plan['empty'] is None
    assert plan['procs'] == [['Video World', ['USR', 'HL CHAT']]], plan['procs']
    assert [loc[:2] for loc in plan['locs']] == [['HL Truss', 1]], plan['locs']
    screens = dict(plan['screens'])
    assert screens == {'FEED USR': ['USR A'], 'Not on a screen': ['USR B', 'XD C', 'XD D'],
                       'Stage': ['CVT4K-S A-B']}, screens
    b = plan['bubbles']
    assert b['TAC A']['lines'] == ['TAC A', 'TAC 24 · LC duplex', "1000'"]
    assert b['VW TRUSS']['lines'] == ['VW TRUSS', 'TAC 12 · LC duplex', "300'"]
    assert b['TRUSS C']['lines'] == ['TRUSS C', 'TAC 4 · LC duplex', "150'"]
    # left to right: the processors, the trunk to the truss, the truss (the
    # straight-across TAC A in its column), the cable on, the boxes
    loc_x = plan['locs'][0][2]
    assert b['VW TRUSS']['col'] == 1 and b['TAC A']['col'] == 2 and b['TRUSS C']['col'] == 3
    assert plan['procX'] < b['VW TRUSS']['x'] < loc_x < b['TRUSS C']['x'] < plan['boxX'], plan
    assert sorted(plan['runs']) == sorted([f'{show.xds[0]}:p1', f'{show.xds[1]}:p1', f'{show.cvt}:p1'])
    assert plan['fans'] == ["50'"]
    # opened, it shows the whole drawing
    ok, f = _fits(page)
    assert ok, f
    # and it is on the canvas: a bubble's edge is white, the ground dark
    px = page.evaluate("""([name]) => {
        const st = window.app._lv, b = st.plan.bubbles.find(x => x.cable.name === name);
        const c = document.getElementById('lv-canvas'), dpr = window.devicePixelRatio || 1;
        const at = (x, y) => [...c.getContext('2d').getImageData(Math.round((st.panX + x * st.zoom) * dpr),
                                                                 Math.round((st.panY + y * st.zoom) * dpr), 1, 1).data];
        return { inside: at(b.x + 6, b.cy), ground: at(st.plan.bounds.x0 + 2, st.plan.bounds.y0 + 2) };
    }""", ['TAC A'])
    assert min(px['inside'][:3]) > 230, px
    assert max(px['ground'][:3]) < 60, px
    # the dots: USR A's X1 lit in strand 1's blue, the box's unused X2 is not
    # there (only the links the box has), the processor's unused C hollow
    dots = page.evaluate("""() => {
        const nodes = window.app._lv.plan.nodes;
        const ports = (name) => Object.fromEntries(nodes.find(n => n.name === name).ports.map(p => [p.label, [p.state, p.color]]));
        return { usr: ports('USR'), a: ports('USR A') };
    }""")
    assert dots['usr']['A'] == ['used', '#1F5FA8'] and dots['usr']['C'] == ['free', None], dots
    assert dots['a'] == {'X1': ['used', '#1F5FA8']}, dots
    _shot(page, 'layout-view-synthetic.png')


def test_selecting_a_cable_fills_the_panel(page, show):
    cx, cy = _bubble(page, 'TAC A')[:2]
    page.mouse.click(*_at(page, cx, cy))
    page.wait_for_function("() => window.app._lv.sel && window.app._lv.sel.cableId")
    side = _side(page)
    assert side['name'] == 'TAC A'
    assert side['route'] == 'Video World → FEED USR, XD USR B', side['route']
    assert (side['fiber'], side['ends'], side['mode'], side['length']) == ('TAC 24', 'LC duplex', 'Not stated', "1000'")
    assert side['strands'] == '4 used · 19 spare · 1 bad'
    assert side['swatches'] == ['used'] * 4 + ['spare'] * 19 + ['bad']
    assert side['actions'] == ['Strands… (swap, mark bad)', 'Patch on a phone (QR)', 'Edit fiber…']
    assert side['pick'][0] == "1 × TAC 24 · LC duplex · 1000'", side['pick']
    assert any('50' in r for r in side['pick'][1:]), side['pick']
    assert page.evaluate("() => document.querySelector('#lv-fibers .lv-row.active').dataset.cable") == show.tac
    _shot(page, 'layout-view-selected.png')

    # a strand: the TRUSS C leg of the CVT's run, past the barrel
    mid = page.evaluate("""(cable) => {
        const s = window.app._lv.plan.strandSegs.find(s => s.cableId === cable && !s.fan);
        return [(s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2, s.runId];
    }""", show.tail)
    page.mouse.click(*_at(page, mid[0], mid[1]))
    sel = settled(page, lambda: page.evaluate("() => window.app._lv.sel"), lambda s: s and s['cableId'] == show.tail)
    assert sel == {'cableId': show.tail, 'runId': f'{show.cvt}:p1'}, sel
    side = _side(page)
    assert (side['name'], side['route'], side['strands']) == ('TRUSS C', 'HL Truss → Stage', '2 used · 2 spare · 0 bad')
    assert any(r.startswith('1 × LC duplex barrel') and r.endswith('at HL Truss') for r in side['pick']), side['pick']

    # the buttons open what the Data tab has: the Strands window...
    page.locator('#lv-side-body [data-lv-action="strands"]').click()
    page.wait_for_function("() => window.app._strands && window.app._strands.cableId")
    assert page.evaluate("() => window.app._strands.cableId") == show.tail
    page.locator('#strands-close').click()
    # ...the phone code for this cable...
    page.locator('#lv-side-body [data-lv-action="phone"]').click()
    page.wait_for_function("() => { const m = document.getElementById('idm-phone-modal'); return m && getComputedStyle(m).display !== 'none'; }")
    page.keyboard.press('Escape')
    page.wait_for_function("() => getComputedStyle(document.getElementById('idm-phone-modal')).display === 'none'")
    # ...and the cable's own editor, whose change is one undo step and lands
    # in the drawing and the panel
    page.locator('#lv-side-body [data-lv-action="edit"]').click()
    name = page.locator(f'#lv-side-body [data-lrd-field="fiber-cable-name-{show.tail}"]')
    name.fill('TRUSS TO C')
    name.press('Enter')
    page.wait_for_function("(id) => (window.app._lv.plan.bubbleByCable.get(id) || {cable: {}}).cable.name === 'TRUSS TO C'",
                           arg=show.tail)
    assert _side(page)['name'] == 'TRUSS TO C'
    assert page.evaluate("() => window.app.history[window.app.historyIndex].action") == 'Rename Fiber Cable'
    page.locator(f'#lv-side-body [data-lrd-field="fiber-edit-done-{show.tail}"]').click()
    assert page.locator('#lv-side-body .lv-editor').count() == 0

    # a click on empty ground lets go; Esc does too
    page.mouse.click(*_at(page, cx, cy))
    page.wait_for_function("() => window.app._lv.sel")
    b = page.evaluate("() => window.app._lv.plan.bounds")
    page.mouse.click(*_at(page, b['x1'] - 4, b['y1'] - 4))
    page.wait_for_function("() => window.app._lv.sel === null")
    page.mouse.click(*_at(page, cx, cy))
    page.wait_for_function("() => window.app._lv.sel")
    page.keyboard.press('Escape')
    page.wait_for_function("() => window.app._lv.sel === null")


def test_strands_and_cables(page, show):
    def segs():
        return page.evaluate("""() => { const p = window.app._lv.plan;
            return [p.strandSegs.filter(s => !s.fan).length, p.cableSegs.filter(s => !s.fan).length]; }""")
    strands, cables = segs()
    # each strand of each leg: in to its bubble and out of it
    assert strands == 2 * (2 + 2 + 2 + 2)
    # each place a cable plugs in, to its bubble: TAC A at USR's two outputs
    # and the two boxes, VW TRUSS at HL CHAT and the barrel, TRUSS C at the
    # barrel and the box
    assert cables == 4 + 2 + 2
    page.locator('#lv-show-cables').click()
    assert page.evaluate("() => [window.app._lv.show, JSON.parse(localStorage.getItem('lrd_layout_view')).show]") \
        == ['cables', 'cables']
    assert page.get_attribute('#lv-show-cables', 'aria-pressed') == 'true'
    assert page.get_attribute('#lv-show-strands', 'aria-pressed') == 'false'
    # a cable's line picks it as a strand does
    mid = page.evaluate("""(cable) => { const s = window.app._lv.plan.cableSegs.find(s => s.cableId === cable);
        return [(s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2]; }""", show.trunk)
    page.mouse.click(*_at(page, *mid))
    assert settled(page, lambda: page.evaluate("() => (window.app._lv.sel || {}).cableId"), bool) == show.trunk
    _shot(page, 'layout-view-cables.png')
    page.locator('#lv-show-strands').click()
    assert page.evaluate("() => window.app._lv.show") == 'strands'


def test_live_light_rings_a_checked_plug(page, show):
    def rings():
        return page.evaluate("() => window.app._lv.plan.rings.map(r => [r.runId, r.end, r.leg])")
    assert rings() == []
    page.locator('#lv-live').click()
    assert page.get_attribute('#lv-live', 'aria-pressed') == 'true'
    # a phone checks off USR A at the processor, and the CVT's run at the
    # truss (the end of its first leg, toward the barrel)
    show.patch(show.usr, show.xds[0], 'processor')
    show.patch_leg(show.chat, show.cvt, 'breakout', leg=0)
    want = [[f'{show.xds[0]}:p1', 'start', 0], [f'{show.cvt}:p1', 'end', 0]]
    assert sorted(settled(page, rings, lambda r: len(r) == 2, timeout_ms=8000)) == sorted(want)
    page.wait_for_timeout(100)
    green = page.evaluate("""() => {
        const st = window.app._lv, c = document.getElementById('lv-canvas'), dpr = window.devicePixelRatio || 1;
        const g = c.getContext('2d');
        return st.plan.rings.map(r => {
            // the ring's top, a few pixels around it
            const x = Math.round((st.panX + r.x * st.zoom) * dpr), y = Math.round((st.panY + (r.y - r.r) * st.zoom) * dpr);
            const d = g.getImageData(x - 3, y - 3, 7, 7).data;
            for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 150 && d[i] < 140 && d[i + 2] < 150) return true;
            return false;
        });
    }""")
    assert green == [True, True], green
    _shot(page, 'layout-view-live-light.png')
    # off again on the phone: the ring goes
    show.patch(show.usr, show.xds[0], 'processor', on=False)
    assert settled(page, rings, lambda r: len(r) == 1, timeout_ms=8000) == [[f'{show.cvt}:p1', 'end', 0]]
    page.locator('#lv-live').click()
    assert page.evaluate("() => window.app._lv.live") is False


def test_pan_and_zoom_do_not_rebuild_the_layout(page, show):
    page.evaluate("""() => {
        const app = window.app;
        if (!app.__lvCount) {
            const real = app._lvBuild;
            app.__lvCount = { builds: 0 };
            app._lvBuild = function (...a) { window.app.__lvCount.builds += 1; return real.apply(this, a); };
        }
        app.__lvCount.builds = 0;
        app._lv.stats.paintMs.length = 0;
    }""")
    before = page.evaluate("() => [window.app._lv.stats.paints, window.app._lv.panX, window.app._lv.zoom]")
    b = page.evaluate("() => window.app._lv.plan.bounds")
    # a drag on empty ground, the middle button, the wheel, the buttons
    x, y = _at(page, b['x1'] - 10, b['y1'] - 10)
    page.mouse.move(x, y)
    page.mouse.down()
    for i in range(1, 16):
        page.mouse.move(x - 8 * i, y - 4 * i)
        page.wait_for_timeout(16)
    page.mouse.up()
    page.mouse.move(x - 100, y - 60)
    page.mouse.down(button='middle')
    for i in range(1, 10):
        page.mouse.move(x - 100 + 6 * i, y - 60)
        page.wait_for_timeout(16)
    page.mouse.up(button='middle')
    for _ in range(6):
        page.mouse.wheel(0, -100)
        page.wait_for_timeout(16)
    page.locator('#lv-zoom-in').click()
    page.locator('#lv-zoom-out').click()
    page.locator('#lv-fit').click()
    page.wait_for_timeout(100)
    after = page.evaluate("""() => ({ paints: window.app._lv.stats.paints, builds: window.app.__lvCount.builds,
        ms: window.app._lv.stats.paintMs.slice(), sel: window.app._lv.sel })""")
    assert after['builds'] == 0, after
    assert after['paints'] > before[0] + 10, (before, after)
    assert after['sel'] is None
    ms = sorted(after['ms'])
    print(f"layout view paint, synthetic show: {len(ms)} frames, median {ms[len(ms) // 2]:.2f} ms, "
          f"max {ms[-1]:.2f} ms; one paint of 200 averages {page.evaluate(PAINT_MS_JS):.3f} ms")
    # the drag moved the view; the zoom readout follows the zoom
    assert page.inner_text('#lv-zoom-level') == f"{round(page.evaluate('() => window.app._lv.zoom') * 100)}%"
    # an edit works the layout out again
    show.send('PUT', f'/api/fiber-cables/{show.trunk}', {'ft': 320})
    lines = settled(page, lambda: page.evaluate(
        "(id) => window.app._lv.plan.bubbleByCable.get(id).lines", show.trunk), lambda v: v[-1] == "320'")
    assert lines == ['VW TRUSS', 'TAC 12 · LC duplex', "320'"]
    assert page.evaluate("() => window.app.__lvCount.builds") >= 1


def test_a_show_with_no_fiber_says_so(page, e2e_server):
    s = Show(e2e_server, name='No fiber')
    s.sx40('USR', boxes=('USR A',))
    open_app(page)
    _open_tab(page)
    page.wait_for_function("() => !document.getElementById('lv-empty').hidden")
    words = page.evaluate("""() => [document.querySelector('#lv-empty .lv-empty-head').textContent,
                                    document.querySelector('#lv-empty .lv-empty-text').textContent]""")
    assert words[0] == 'No fiber in this show yet'
    assert 'Data tab' in words[1] and 'Hardware tray' in words[1]
    assert page.evaluate("() => getComputedStyle(document.getElementById('lv-side')).display") == 'none'
    _shot(page, 'layout-view-empty.png')
    page.locator('#lv-empty-go').click()
    page.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    assert page.evaluate("() => document.getElementById('lv-view').hidden")


def test_the_private_show_draws(page):
    """live-show-c (never committed): its fiber plan comes in on open, with
    barrels, and the tab draws it and pans without working it out again."""
    if private_fixture_missing(SHOW_C):
        pytest.skip(private_fixture_missing(SHOW_C))
    with open(SHOW_C, encoding='utf-8') as fh:
        data = json.load(fh)
    ok = page.evaluate(replaces_show("async (file) => await window.app._openProjectData(file)"), data)
    assert ok is not False
    page.wait_for_function("() => (window.app.project.fiberCables || []).length > 0")
    _open_tab(page)
    page.wait_for_function("() => window.app._lv.plan && !window.app._lv.plan.empty")
    info = page.evaluate("""() => { const p = window.app._lv.plan;
        return { runs: p.runs.length, barrels: p.barrels.length, bubbles: p.bubbles.length,
                 build: window.app._lv.stats.buildMs }; }""")
    assert info['runs'] > 0 and info['bubbles'] > 0, info
    _shot(page, 'layout-view-live-show-c.png')
    page.evaluate("() => { window.app._lv.stats.paintMs.length = 0; window.__lvB = window.app._lv.stats.builds; }")
    ok, f = _fits(page)
    assert ok, f
    r = page.evaluate("() => { const r = document.getElementById('lv-canvas').getBoundingClientRect();"
                      " return [r.left + r.width / 2, r.top + r.height / 2]; }")
    x, y = r
    page.mouse.move(x, y)
    page.mouse.down()
    for i in range(1, 31):
        page.mouse.move(x - 6 * i, y - 3 * i)
        page.wait_for_timeout(16)
    page.mouse.up()
    out = page.evaluate("() => ({ ms: window.app._lv.stats.paintMs.slice(), builds: window.app._lv.stats.builds - window.__lvB })")
    assert out['builds'] == 0, out
    ms = sorted(out['ms'])
    print(f"layout view, private show: {info}; pan {len(ms)} frames, median {ms[len(ms) // 2]:.2f} ms, "
          f"max {ms[-1]:.2f} ms; one paint of 200 averages {page.evaluate(PAINT_MS_JS):.3f} ms")

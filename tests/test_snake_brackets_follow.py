"""A snake's bracket sits under its ports in every painted frame.

The brackets are placed by measurement, and they were measured only when
the tray was rebuilt. Opening a port's editor makes its chip a full-width
row, so the bracket stayed where the closed chips had been: drawn across
the editor's Name and Return boxes, with nothing under the snake's other
ports.

These drive the tray with real gestures and read it once after every frame
the browser paints (RECORD_JS), so a bracket that is right one frame late
fails as surely as one that never moves. FAULTS_JS works out for itself
where each bracket belongs, from the chips' own places.
"""
import json

import pytest

from conftest import (open_app, private_fixture, private_fixture_missing,
                      replaces_show)


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    yield


# One H9 with two cards, a CVT10 on each. WALL holds sockets 1-7 of the
# first box: SNAKE A is its ports 1-3, LONG its 5-7, and SNAKE C is on the
# second card's box. Two empty H9s follow, one stacked under the first.
SEED_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    for (const k of ['port_assignments', 'pullSheetEdits', 'fiberCables', 'snakes']) delete proj[k];
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'WALL', columns: 8, rows: 14,
                                       cabinet_width: 200, cabinet_height: 200});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    const cards = [], boxes = [];
    for (const slot of [0, 1]) {
        st = await j('PUT', `/api/processors/${pid}/slots/${slot}`,
                     {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
        cards.push(st.processors[0].slots[slot].card.id);
        st = await j('POST', `/api/processors/${pid}/cards/${cards[slot]}/cvts`,
                     {deviceId: 'novastar-cvt10', pair: false});
        boxes.push(st.processors[0].slots[slot].card.cvts[0].id);
    }
    // two more units, so one is stacked under the first in its column
    for (const n of [1, 2]) await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    for (const l of (await j('GET', '/api/project')).layers) {
        await j('PUT', `/api/layer/${l.id}`, {processorType: 'novastar-armor'});
    }
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('snake_brackets_setup');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow',
        'POST', {layerId: String(app.project.layers[0].id), cardId: cards[0]});
    const snake = (name, box, ...ns) => j('POST', '/api/snakes', {name, ft: 150,
        members: ns.map(n => ({kind: 'cvt', id: boxes[box], socket: n}))});
    await snake('SNAKE A', 0, 1, 2, 3);
    await snake('LONG', 0, 5, 6, 7);
    await snake('SNAKE C', 1, 1, 2);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app._openTiles = {};
    app.renderLayers();
    app.renderHardwareDock();
    app.resetHistory('Seed');
    document.getElementById('hardware-dock-body').scrollTop = 0;
    return {pid, cards, boxes};
}""")

INIT_JS = """(() => {
    const orig = window.fetch;
    window.__out = 0;
    window.fetch = function (...args) {
        window.__out++;
        const sent = orig.apply(this, args);
        const done = () => setTimeout(() => { window.__out--; }, 0);
        sent.then(r => r.clone().text().then(done, done), done);
        return sent;
    };
    window.__errors = [];
    window.addEventListener('error', e => window.__errors.push(String(e.message)));
})()"""

QUIET_JS = """() => {
    const app = window.app;
    const idle = window.__out === 0 && !app._saveStateTimer && !app._dockMasonryRaf
        && !document.getAnimations().some(a => a.playState === 'running'
            && ['width', 'height'].includes(a.transitionProperty));
    window.__quiet = idle ? (window.__quiet || 0) + 1 : 0;
    return window.__quiet >= 3;
}"""

# What is wrong with the tray as it is laid out right now: [] when every
# bracket is where its ports are, none (nor its tag) is over a chip, every
# one is named (the title whole, the name never cut unless it alone is wider
# than the bracket; a piece under a held sweep leaves its place to the
# sweep's), no two tags meet, and every unit has the room it needs.
FAULTS_JS = """window.__faults = () => {
    const app = window.app, out = [];
    const body = document.getElementById('hardware-dock-body');
    const num = (t) => parseInt(t.dataset.lrdTile.split('-').pop(), 10);
    const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5
        && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const near = (a, b) => Math.abs(a - b) <= 1.5;
    const all = [], allTags = [];
    body.querySelectorAll('.hw-dock-grid[data-lrd-snake-owner]').forEach(grid => {
        if (!grid.offsetParent) return;
        const [kind, id] = grid.dataset.lrdSnakeOwner.split(':');
        const tiles = [...grid.querySelectorAll(':scope > .lrd-tile')]
            .map(t => ({n: num(t), r: t.getBoundingClientRect()}));
        const sets = (app.project.snakes || []).map(s => ({id: s.id, at: new Set(
            s.members.filter(m => m.kind === kind && m.id === id).map(m => m.socket))}));
        const named = Object.fromEntries((app.project.snakes || []).map(s => [s.id, s]));
        if (app._traySweep) sets.push({id: null, at: new Set(app._traySweep.members
            .filter(m => m.kind === kind && m.id === id).map(m => m.socket))});
        sets.filter(s => s.at.size).forEach(({id: sid, at}) => {
            const runs = [];
            tiles.forEach((t, i) => {
                if (!at.has(t.n)) return;
                const cur = runs[runs.length - 1];
                if (cur && cur.last === i - 1 && near(cur.r.top, t.r.top)) {
                    cur.last = i; cur.to = t.r;
                } else runs.push({n: t.n, last: i, r: t.r, to: t.r});
            });
            const drawn = [...grid.querySelectorAll(':scope > .hw-dock-snake')].filter(b =>
                sid ? b.dataset.lrdSnakeId === sid : b.classList.contains('hw-dock-snake-ghost'));
            const who = `${sid || 'sweep'} on ${id}`;
            if (drawn.length !== runs.length) {
                out.push(`${who}: ${drawn.length} brackets for ${runs.length} runs`);
            }
            runs.forEach(run => {
                if (!drawn.some(b => {
                    const r = b.getBoundingClientRect();
                    return near(r.left, run.r.left) && near(r.right, run.to.right)
                        && r.top >= run.r.bottom - 0.5 && r.top <= run.r.bottom + 5;
                })) out.push(`${who}: no bracket under the ports from ${run.n}`);
            });
            const tags = drawn.flatMap(b => [...b.querySelectorAll('.hw-dock-snake-tag')]);
            const swept = new Set(sid && app._traySweep ? app._traySweep.members
                .filter(m => m.kind === kind && m.id === id).map(m => m.socket) : []);
            const bare = runs.filter(run => tiles.slice(tiles.findIndex(t => t.n === run.n), run.last + 1)
                .some(t => swept.has(t.n))).length;
            if (tags.length !== drawn.length - bare) out.push(`${who}: ${tags.length} tags on ${drawn.length} brackets`);
            tags.forEach(t => {
                const s = named[sid], cut = t.scrollWidth > t.clientWidth;
                if (s && (t.textContent + ' ').indexOf(s.name + ' ') !== 0) out.push(`${who}: a tag says ${t.textContent}`);
                if (s && !t.title.startsWith(app.snakeTagText(s))) out.push(`${who}: a title says ${t.title}`);
                if (cut && !(s && t.textContent === s.name && s.name.length > 12)) out.push(`${who}: ${t.textContent} is cut`);
            });
            allTags.push(...tags);
            all.push(...drawn.map(b => [who, b]), ...tags.map(b => [`tag of ${who}`, b]));
        });
    });
    allTags.forEach((a, i) => allTags.slice(i + 1).forEach(b => {
        if (hit(a.getBoundingClientRect(), b.getBoundingClientRect())) {
            out.push(`the tags ${a.textContent} and ${b.textContent} meet`);
        }
    }));
    const chips = [...body.querySelectorAll('.lrd-tile')].filter(t => t.offsetParent);
    all.forEach(([who, el]) => {
        const r = el.getBoundingClientRect();
        chips.forEach(t => {
            if (hit(r, t.getBoundingClientRect())) out.push(`${who} is drawn over port ${num(t)}`);
        });
    });
    if (body.classList.contains('hw-dock-masonry')) {
        [...body.children].filter(c => c.style.gridRow).forEach(c => {
            const cs = getComputedStyle(c);
            const h = Math.ceil(c.getBoundingClientRect().height
                + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom));
            const span = parseInt(c.style.gridRow.split('span')[1], 10);
            if (Math.abs(span - h) > 1) out.push(`a unit ${h} tall has ${span} of room`);
        });
    }
    return out;
}"""

# Reads the tray after each painted frame: a message posted from a frame's
# own callback is handled once that frame has been drawn. The window can
# take a new size between the two, before its resize event and with nothing
# drawn at it yet; that read is left to the next frame, which draws it.
RECORD_JS = """() => {
    const body = document.getElementById('hardware-dock-body');
    const rec = window.__rec = {on: true, frames: 0, widths: [], bad: []};
    const ch = new MessageChannel();
    ch.port1.onmessage = ({data}) => {
        if (data !== innerWidth) return;
        rec.frames++;
        if (rec.widths[rec.widths.length - 1] !== body.clientWidth) rec.widths.push(body.clientWidth);
        const f = window.__faults();
        if (f.length && rec.bad.length < 6) rec.bad.push([rec.frames, f.slice(0, 4)]);
    };
    const tick = () => {
        if (!rec.on) return;
        ch.port2.postMessage(innerWidth);
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}"""


def landed(pg):
    pg.evaluate("() => { window.__quiet = 0; }")
    pg.wait_for_function(QUIET_JS, timeout=60000)


class Painted:
    """Every frame painted inside the block is read; all must be right."""

    def __init__(self, pg):
        self.pg = pg

    def __enter__(self):
        landed(self.pg)
        assert self.pg.evaluate('() => window.__faults()') == []
        self.pg.evaluate(RECORD_JS)
        self.pg.wait_for_function('() => window.__rec.frames >= 2')
        return self

    def __exit__(self, kind, *_):
        if kind:
            return
        n = self.pg.evaluate('() => window.__rec.frames')
        self.pg.wait_for_function('(n) => window.__rec.frames >= n + 3', arg=n)
        landed(self.pg)
        rec = self.pg.evaluate('() => { window.__rec.on = false; return window.__rec; }')
        self.widths = rec['widths']
        assert rec['bad'] == [], rec
        assert self.pg.evaluate('() => window.__faults()') == []


@pytest.fixture(scope="module")
def _page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(INIT_JS)
    pg = context.new_page()
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    pg.evaluate(FAULTS_JS)
    yield pg
    context.close()


@pytest.fixture
def page(_page):
    ids = _page.evaluate(SEED_JS)
    landed(_page)
    _page.evaluate('() => { window.__errors = []; }')
    runs = brackets(_page)
    assert runs['SNAKE A'] == [[1, 2, 3]], runs
    yield _page, ids
    assert _page.evaluate('() => window.__errors') == []


def brackets(pg):
    """The ports each bracket is under, by the name its tag wears."""
    return pg.evaluate("""() => {
        const out = {};
        document.querySelectorAll('.hw-dock-snake').forEach(b => {
            const id = b.dataset.lrdSnakeId;
            const s = (window.app.project.snakes || []).find(x => x.id === id);
            const r = b.getBoundingClientRect();
            const on = [...b.parentElement.querySelectorAll(':scope > .lrd-tile')].filter(t => {
                const q = t.getBoundingClientRect();
                return q.left >= r.left - 2 && q.right <= r.right + 2
                    && r.top >= q.bottom - 1 && r.top <= q.bottom + 5;
            }).map(t => parseInt(t.dataset.lrdTile.split('-').pop(), 10));
            (out[s ? s.name : 'sweep'] = out[s ? s.name : 'sweep'] || []).push(on);
        });
        return out;
    }""")


def tags(pg, name):
    """What the tag on each of a snake's brackets says, in port order."""
    return pg.evaluate("""(name) => [...document.querySelectorAll('.hw-dock-snake-tag')]
        .filter(t => t.title.startsWith(name) || t.textContent.startsWith(name))
        .map(t => t.textContent)""", name)


def face(pg, ids, n):
    return pg.locator(f'[data-hwdock="port-{ids["cards"][0]}-{n}"]')


def click_port(pg, ids, n):
    """Click a port's chip; how far it moved under the pointer."""
    f = face(pg, ids, n)
    f.evaluate("el => el.scrollIntoView({block: 'nearest'})")
    landed(pg)
    top = f.bounding_box()['y']
    f.click(position={'x': 12, 'y': 12})
    pg.evaluate('() => new Promise(r => requestAnimationFrame(() => r()))')
    return f.bounding_box()['y'] - top


def tray_height(pg, px):
    pg.evaluate("""(px) => {
        document.getElementById('hardware-dock').style.height = px ? `${px}px` : '';
        window.app.settleLayout();
    }""", px)
    # a clock, on purpose: settleLayout measures again on its own 60 and
    # 220 ms timers and says nothing when it is done
    pg.wait_for_timeout(300)
    landed(pg)


def open_ports(pg):
    return pg.evaluate("""() => [...document.querySelectorAll('#hardware-dock .lrd-tile-open')]
        .map(t => parseInt(t.dataset.lrdTile.split('-').pop(), 10))""")


def test_opening_the_first_port_of_a_snake_moves_its_bracket(page):
    pg, ids = page
    with Painted(pg):
        click_port(pg, ids, 1)
    assert open_ports(pg) == [1]
    # the open port keeps a bracket under its editor, the other two theirs
    assert brackets(pg)['SNAKE A'] == [[1], [2, 3]]
    # the two chips have no room for all of it: the size goes first
    assert tags(pg, 'SNAKE A') == ["SNAKE A · 3 channel · 150'", "SNAKE A · 150'"]
    # the Name and Return boxes answer a click, nothing lies over them
    for end in ('name', 'return'):
        assert pg.evaluate("""(key) => {
            const el = document.querySelector(`[data-lrd-field="${key}"]`);
            const r = el.getBoundingClientRect();
            return [0.02, 0.25, 0.5, 0.75, 0.98].every(f => document.elementFromPoint(
                r.left + r.width * f, r.top + r.height / 2) === el);
        }""", f'processor-port-{end}-{ids["cards"][0]}-1'), end


def test_each_piece_of_a_snake_keeps_its_name(page):
    pg, ids = page
    with Painted(pg):
        click_port(pg, ids, 2)
    assert brackets(pg)['SNAKE A'] == [[1], [2], [3]]
    # one chip has room for the name alone
    assert tags(pg, 'SNAKE A') == ['SNAKE A', "SNAKE A · 3 channel · 150'", 'SNAKE A']
    # each piece answers a right-click for the whole snake
    for at in (0, 2):
        pg.locator('.hw-dock-snake-tag', has_text='SNAKE A').nth(at).click(button='right')
        pg.locator('#context-menu').get_by_text('Unsnake SNAKE A').wait_for()
        pg.keyboard.press('Escape')
    # a typed name wider than its bracket ends in an ellipsis, inside it
    pg.evaluate("""() => {
        window.app.project.snakes.find(s => s.name === 'SNAKE A').name = 'THE LONG RUN TO STAGE RIGHT';
        window.app.renderHardwareDock();
    }""")
    landed(pg)
    assert pg.evaluate('() => window.__faults()') == []
    assert tags(pg, 'THE LONG')[0] == 'THE LONG RUN TO STAGE RIGHT'


def test_opening_another_port_closes_the_first_and_holds_the_click(page):
    """The editor that closes is above the port clicked, so everything under
    it moves up; the tray scrolls by as much and the chip stays put."""
    pg, ids = page
    tray_height(pg, 560)
    try:
        with Painted(pg):
            assert abs(click_port(pg, ids, 1)) <= 1
            room = pg.evaluate("""() => {
                const b = document.getElementById('hardware-dock-body');
                b.scrollTop = 170;
                return [b.scrollTop, b.scrollHeight - b.clientHeight - b.scrollTop];
            }""")
            assert min(room) >= 100, room
            assert abs(click_port(pg, ids, 6)) <= 1
            assert open_ports(pg) == [6]
        assert brackets(pg)['SNAKE A'] == [[1, 2, 3]]
        assert [6] in brackets(pg)['LONG']
    finally:
        tray_height(pg, None)


def test_a_short_tray_scrolls_just_enough_to_show_the_editor(page):
    pg, ids = page
    with Painted(pg):
        moved = click_port(pg, ids, 1)
    spare = pg.evaluate("""() => {
        const b = document.getElementById('hardware-dock-body');
        const t = document.querySelector('.hw-dock-tile.lrd-tile-open');
        return b.getBoundingClientRect().top + b.clientTop + b.clientHeight
            - t.getBoundingClientRect().bottom;
    }""")
    assert moved < -1 and abs(spare) <= 1.5, (moved, spare)


@pytest.mark.parametrize('how', ['click', 'Escape'])
def test_closing_puts_the_bracket_back(page, how):
    pg, ids = page
    before = brackets(pg)
    with Painted(pg):
        click_port(pg, ids, 1)
        if how == 'click':
            click_port(pg, ids, 1)
        else:
            pg.locator(f'[data-lrd-field="processor-port-name-{ids["cards"][0]}-1"]').focus()
            pg.keyboard.press('Escape')
        landed(pg)
    assert open_ports(pg) == []
    assert brackets(pg) == before


@pytest.mark.parametrize('unit', ['box', 'card'])
def test_folding_and_unfolding_a_unit(page, unit):
    pg, ids = page
    key = f"box-{ids['boxes'][0]}" if unit == 'box' else f"card-{ids['cards'][0]}"
    arrow = pg.evaluate_handle("""(key) => {
        let n = document.querySelector(`[data-hwdock="${key}"]`);
        while (!n.dataset.lrdSecId) n = n.parentElement;
        return n.querySelector('.lrd-sec-arrow');
    }""", key).as_element()
    click_port(pg, ids, 2)
    want = brackets(pg)
    with Painted(pg):
        for _ in range(2):
            arrow.click()
            landed(pg)
            seen = pg.locator('.hw-dock-tile.lrd-tile-open').is_visible()
        assert seen
    assert brackets(pg) == want
    # folded over a rebuild, there is nothing to measure until it opens
    arrow.click()
    pg.evaluate('() => window.app.renderHardwareDock()')
    landed(pg)
    arrow = pg.evaluate_handle("""(key) => {
        let n = document.querySelector(`[data-hwdock="${key}"]`);
        while (!n.dataset.lrdSecId) n = n.parentElement;
        return n.querySelector('.lrd-sec-arrow');
    }""", key).as_element()
    with Painted(pg):
        arrow.click()
    assert brackets(pg) == want


def test_lines_that_come_and_go_in_an_open_editor(page):
    pg, ids = page
    click_port(pg, ids, 1)
    with Painted(pg):
        pg.evaluate("""() => {
            const at = document.querySelector('.hw-dock-tile.lrd-tile-open > .lrd-tile-body');
            const line = document.createElement('div');
            line.id = 'one-more-line';
            line.textContent = 'one more line';
            at.appendChild(line);
        }""")
        landed(pg)
        pg.evaluate("""() => { const el = document.getElementById('one-more-line');
            el.style.whiteSpace = 'pre'; el.firstChild.data = 'one\\ntwo\\nthree'; }""")
        landed(pg)
        pg.evaluate("() => { document.getElementById('one-more-line').hidden = true; }")
        landed(pg)


def test_the_tray_changing_width(page):
    pg, ids = page
    click_port(pg, ids, 2)
    with Painted(pg) as seen:
        for w in (1420, 1310, 1240, 1500):
            pg.set_viewport_size({'width': w, 'height': 950})
            landed(pg)
    assert len(seen.widths) > 2, seen.widths


def test_a_sidebar_dragged_wider_and_folded(page):
    pg, ids = page
    click_port(pg, ids, 2)
    grip = pg.evaluate("""() => {
        const edge = document.getElementById('right-sidebar').getBoundingClientRect().left;
        const h = [...document.querySelectorAll('.lrd-resize-handle')].map(x => x.getBoundingClientRect())
            .find(r => r.height > r.width && Math.abs(r.left - edge) < 10);
        return [h.left + h.width / 2, h.top + h.height / 2];
    }""")
    with Painted(pg) as seen:
        pg.mouse.move(*grip)
        pg.mouse.down()
        pg.mouse.move(grip[0] - 150, grip[1], steps=12)
        pg.mouse.move(grip[0], grip[1], steps=12)
        pg.mouse.up()
        landed(pg)
    assert len(seen.widths) > 4, seen.widths
    with Painted(pg) as seen:
        for _ in range(2):
            pg.evaluate("() => document.getElementById('right-sidebar-toggle').click()")
            pg.wait_for_function("() => document.getAnimations().length === 0")
            landed(pg)
    assert len(seen.widths) > 2, seen.widths


@pytest.mark.parametrize('spacing', [0, 0.6])
def test_the_sweeps_dashed_bracket_follows_too(page, spacing):
    """Alt-drag across ports 4 to 6 with port 5 open between them: the
    dashed bracket goes with the ports, in three pieces. Again with the
    letters set wider, as another computer's font is."""
    pg, ids = page
    pg.evaluate("""(px) => {
        document.getElementById('wide-type')?.remove();
        const css = document.createElement('style');
        css.id = 'wide-type';
        css.textContent = `.hw-dock-snake-tag { letter-spacing: ${px}px; }`;
        document.head.appendChild(css);
        window.app._snakeTagWidths = null;
        window.app.renderHardwareDock();
    }""", spacing)
    tray_height(pg, 560)     # all three ports in view with the middle one open
    with Painted(pg):
        click_port(pg, ids, 5)
        assert open_ports(pg) == [5]
        face(pg, ids, 4).evaluate("el => el.scrollIntoView({block: 'nearest'})")
        landed(pg)
        a, b = (face(pg, ids, n).bounding_box() for n in (4, 6))
        pg.keyboard.down('Alt')
        pg.mouse.move(a['x'] + 12, a['y'] + 12)
        pg.mouse.down()
        pg.mouse.move(b['x'] + 12, b['y'] + 12, steps=6)
        pg.mouse.up()
        pg.keyboard.up('Alt')
        landed(pg)
        assert open_ports(pg) == [5]
        assert brackets(pg)['sweep'] == [[4], [5], [6]]
        one, row, last = pg.locator('.hw-dock-snake-ghost').all_text_contents()
        assert row == '3 channel snake'
        assert one == last and one in ('3 channel', '3')
        pg.set_viewport_size({'width': 1280, 'height': 950})
        landed(pg)
        pg.set_viewport_size({'width': 1500, 'height': 950})
        landed(pg)
        pg.keyboard.press('Escape')
        click_port(pg, ids, 5)
        assert open_ports(pg) == []
    pg.evaluate("""() => {
        window.app._traySweepClear();
        document.getElementById('wide-type').remove();
        window.app._snakeTagWidths = null;
    }""")
    tray_height(pg, None)


# ── a real show ───────────────────────────────────────────────────────────

SHOW = private_fixture('live-show-m.json')


@pytest.mark.skipif(bool(private_fixture_missing(SHOW)),
                    reason=str(private_fixture_missing(SHOW)))
@pytest.mark.parametrize('width', [1700, 1250])
def test_every_bracket_of_a_real_show(_page, width):
    """Nine snakes over six boxes, some in pieces with other snakes between:
    right with every port closed, and with each port of each box open."""
    pg = _page
    with open(SHOW, encoding='utf-8') as f:
        show = json.load(f)
    pg.evaluate(replaces_show("""async (show) => {
        await fetch('/api/project', {method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify(show)});
    }"""), show)
    open_app(pg)
    pg.set_viewport_size({'width': width, 'height': 950})
    try:
        pg.locator('[data-mode="data-flow"]').click()
        pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
        pg.evaluate(FAULTS_JS)
        landed(pg)
        seen = pg.evaluate("""() => {
            const bad = [], note = (at) => { const f = window.__faults(); if (f.length) bad.push([at, f]); };
            note('closed');
            const faces = [...document.querySelectorAll('.hw-dock-grid-snaked > .lrd-tile > .lrd-tile-face')];
            faces.forEach(f => { f.click(); note(f.parentElement.dataset.lrdTile); });
            const closed = [...document.querySelectorAll('.hw-dock-grid-snaked > .lrd-tile-open > .lrd-tile-face')];
            closed.forEach(f => f.click());
            note('closed again');
            return {bad, ports: faces.length, last: closed.length,
                    names: [...new Set([...document.querySelectorAll('.hw-dock-snake')].map(b => b.dataset.lrdSnakeId))].length,
                    pieces: document.querySelectorAll('.hw-dock-snake').length};
        }""")
        assert seen['bad'] == [], seen['bad'][:3]
        assert seen['names'] == 9 and seen['ports'] == 48 and seen['last'] == 2, seen
        assert seen['pieces'] > 12, seen
    finally:
        pg.set_viewport_size({'width': 1500, 'height': 950})

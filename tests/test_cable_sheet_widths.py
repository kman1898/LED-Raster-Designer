"""The data cable sheet uses the width of the tray it is on.

"when this area is opened large why are text boxes not scaling with size and
being cut off?" (owner, 2026-12-23), on a Hardware tray dragged wide: every
port's Snake list read "SNAKE D ·" with empty space to its right, and the
table stopped short of the sheet's edge.

The rulings:
  - the table is as wide as its sheet, and room goes where text is being
    cut: the Snake list first, up to the whole label it has picked, then the
    screen name and the snake's name box. A fiber row's cable list and ends
    take the free room of their line the same way;
  - nothing grows past its text, and the columns line up, box after box;
  - a narrow tray asks for no more than it always did, and a list that has
    no room for a whole label drops whole pieces of it: "SNAKE D", never
    "SNAKE D ·". The open list keeps every whole label;
  - the browser does the sizing: a tray dragged wider or narrower draws the
    same elements at another width, with no rebuild.

Run locally: python scripts/run_tests.py --files tests/test_cable_sheet_widths.py
(add --browser firefox or --browser webkit where they are installed)
"""

import pytest

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_snake_picker import OPEN_FETCHES_JS, RESET_JS, SEED_JS, _settle  # noqa: E402

SCREEN = 'UPSTAGE HEADER WALL'           # 19 letters: past the 17 it keeps
SNAKE = 'SNAKE D'
CABLE = 'FOH TRUNK LEFT'                 # a label past the list's 26ch, on one row
                                         # with its buttons in Linux's wide fonts

NARROW, WIDE = 180, 885                  # the tray's own least, and one column


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1900, 'height': 1200})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(OPEN_FETCHES_JS)
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function('() => window.app && window.app._initialLoadComplete')
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    _settle(pg)
    ids = pg.evaluate(SEED_JS)
    _settle(pg)
    pg.evaluate(RESET_JS, ids)
    _settle(pg)
    # one snake over both boxes, a screen with a long name, a fiber cable
    # with a long name and an extension, and both boxes' sheets open
    pg.evaluate("""async ([ids, screen, snakeName, cable]) => {
        const app = window.app;
        const j = (method, url, body) => fetch(url, {method,
            headers: {'Content-Type': 'application/json'},
            body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
        await j('PUT', `/api/layer/${ids.id}`, {name: screen});
        app.project.layers.find(l => l.id === ids.id).name = screen;
        for (const s of app.getShowSnakes()) await j('DELETE', `/api/snakes/${s.id}`);
        const m = (id, socket) => ({kind: 'cvt', id, socket});
        await j('POST', '/api/snakes', {name: snakeName, ft: 150, members: [
            m(ids.boxA, 4), m(ids.boxA, 5), m(ids.boxB, 4), m(ids.boxB, 5)]});
        await app.refreshProcessors();
        await app.refreshPortAssignment();
        window.LRD_LAYOUT.move('hardware', 'right');
        for (const id of [ids.boxA, ids.boxB]) app._setDataCableSheetOpen({kind: 'cvt', id}, true);
        // (a TAC: an MTP's patch cable at the box names no connector of
        // its own, owner 2026-12-24)
        await app.createFiberCable({kind: 'tac', strands: 24, ft: 1000, connector: 'LC duplex',
                                    link: {boxId: ids.boxA, key: 'p1'}}, 'New TAC');
        await app.setFiberCable(app.getFiberCables()[0].id, {name: cable}, 'Rename Fiber Cable');
        const box = app._dockFindCvt(ids.boxA).cvt;
        await app.setFiberExtension(box, 'p1',
            {trunkEnd: 'ST', boxEnd: 'opticalCON QUAD'}, 'Add Fiber Extension');
        app.renderHardwareDock();
    }""", [ids, SCREEN, SNAKE, CABLE])
    _settle(pg)
    yield pg, ids, errors
    pg.evaluate("() => window.LRD_LAYOUT.reset()")
    context.close()


# One box's sheet as laid out. A list or a text box says nothing about what
# it cuts (a select has no scrollWidth), so its text is measured in its own
# font against the room inside it.
SHEET_JS = """(id) => {
    const sheet = document.querySelector(`.hw-dock-cablesheet[data-lrd-cable-sheet="cvt:${id}"]`);
    const table = sheet.querySelector('table');
    const R = (el) => el.getBoundingClientRect();
    const ctx = document.createElement('canvas').getContext('2d');
    const whole = (el, text) => {
        const cs = getComputedStyle(el);
        ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
        // from the outer edge in: what an input's clientWidth takes off is
        // not the same in every browser version (62 wide, 1px rim, 4px
        // padding: 60 here, 52 in Chrome 161)
        const room = R(el).width - ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight']
            .reduce((sum, k) => sum + parseFloat(cs[k]), 0);
        const px = ctx.measureText(text).width;
        // and the browser's own word for a text box, which can scroll
        const scrolls = el.tagName === 'INPUT' && el.scrollWidth > el.clientWidth + 1;
        return {whole: px <= room + 0.5 && !scrolls, px, room, scrolls,
                client: el.clientWidth, scroll: el.scrollWidth, font: ctx.font};
    };
    const picked = (sel) => sel.options[sel.selectedIndex].textContent;
    const uncut = (el) => el.scrollWidth <= el.clientWidth + 1;
    const ch = (el, n) => {
        const cs = getComputedStyle(el);
        ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
        return ctx.measureText('0'.repeat(n)).width;
    };
    // what the closed list shows: the face's pieces on its one line
    const shown = (sel) => {
        const face = sel.parentElement.querySelector('.hw-dock-snake-face');
        if (!face) return null;
        const f = R(face);
        return [...face.children].filter(p => R(p).top < f.bottom - 4)
            .map(p => p.textContent + (uncut(p) ? '' : '…')).join('');
    };
    const s = R(sheet), t = R(table);
    const picks = [...sheet.querySelectorAll('select.hw-dock-snake-select')];
    const whos = [...sheet.querySelectorAll('.hw-dock-cable-who-text')];
    const name = sheet.querySelector('.hw-dock-cable-name');
    const away = sheet.querySelector('.hw-dock-cable-snake-away');
    const link = sheet.querySelector('[data-lrd-field^="fiber-link-cable-"]');
    const end = sheet.querySelector('[data-lrd-field^="fiber-ext-box-"]');
    return {
        room: sheet.clientWidth, over: sheet.scrollWidth - sheet.clientWidth,
        tableW: t.width, gap: s.right - t.right,
        heads: [...table.querySelectorAll('th')].map(h => Math.round(R(h).left - s.left)),
        picks: picks.map(p => ({text: picked(p), shown: shown(p), w: R(p).width,
                                least: ch(p, 12), left: R(p).left - s.left,
                                options: [...p.options].map(o => o.textContent),
                                optionColor: getComputedStyle(p.options[0]).color,
                                need: ctx.measureText(picked(p)).width})),
        whos: whos.map(w => ({text: w.textContent, whole: uncut(w), w: R(w).width, least: ch(w, 17)})),
        name: name && {text: name.value, ...whole(name, name.value), w: R(name).width},
        away: away && {text: away.textContent, whole: uncut(away.querySelector('span') || away)},
        link: link && {text: picked(link), ...whole(link, picked(link)), w: R(link).width},
        end: end && {text: end.value, ...whole(end, end.value), w: R(end).width},
    };
}"""


def _tray(pg, width):
    """The tray at `width`, the way its drag strip sets it."""
    pg.evaluate("""async (w) => {
        const root = document.documentElement, dock = document.getElementById('hardware-dock');
        root.style.setProperty('--lrd-hardware-w', w + 'px');
        await Promise.all(dock.getAnimations().map(a => a.finished.catch(() => {})));
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }""", width)
    assert abs(pg.evaluate("() => document.getElementById('hardware-dock').getBoundingClientRect().width")
               - width) <= 1


def _sheet(pg, ids, width, box='boxA'):
    _tray(pg, width)
    return pg.evaluate(SHEET_JS, ids[box])


def test_a_wide_tray_cuts_nothing(page):
    """The table reaches the sheet's edge, every Snake list shows its whole
    label, and the screen names, the snake's name, the rest of its members,
    the fiber cable and the extension's end all read whole."""
    pg, ids, errors = page
    out = _sheet(pg, ids, WIDE)
    label = f'{SNAKE} · 4 channel · BOX A, BOX B'
    picked = [p for p in out['picks'] if p['text'] != 'None']
    assert [p['text'] for p in picked] == [label, label], out['picks']
    assert all(p['shown'] == label for p in picked), picked
    assert all(p['shown'] == 'None' for p in out['picks'] if p['text'] == 'None'), out['picks']
    assert out['over'] <= 0 and 0 <= out['gap'] <= 4, out
    assert [w for w in out['whos'] if not w['whole']] == [], out['whos']
    assert SCREEN in [w['text'] for w in out['whos']], out['whos']
    assert out['name'] == {**out['name'], 'text': SNAKE, 'whole': True}, str(out['name'])
    assert out['away']['whole'], out['away']
    assert out['link']['text'].startswith(CABLE) and out['link']['whole'], str(out['link'])
    assert out['end'] == {**out['end'], 'text': 'opticalCON QUAD', 'whole': True}, str(out['end'])
    # ...and the check can tell: squeezed, the same boxes read cut, by
    # their room and by the browser's own scroll width
    cut = pg.evaluate("""([sheetJs, id]) => {
        const boxes = ['.hw-dock-cable-name', '[data-lrd-field^="fiber-ext-box-"]']
            .map(q => document.querySelector(`.hw-dock-cablesheet[data-lrd-cable-sheet="cvt:${id}"] ${q}`));
        boxes.forEach(b => { b.style.width = '36px'; });
        const out = eval(sheetJs)(id);
        boxes.forEach(b => { b.style.width = ''; });
        return [out.name, out.end];
    }""", [SHEET_JS, ids['boxA']])
    assert all(not c['whole'] and c['scrolls'] and c['px'] > c['room'] for c in cut), str(cut)
    # nothing grows past its text: the lists share one width, the longest
    # label's, and the name box is no wider than its name
    assert max(p['w'] for p in out['picks']) - min(p['w'] for p in out['picks']) <= 1, out['picks']
    assert out['picks'][0]['w'] <= max(p['need'] for p in out['picks']) + 40, out['picks']
    assert out['name']['w'] <= 100, out['name']
    assert errors == [], errors


def test_a_narrow_tray_asks_for_no_more_than_it_did(page):
    """At the tray's least width the Snake list is 12ch and shows the
    snake's name, with no separator after it; the screen name holds to 17ch
    with an ellipsis; the open list still says every whole label."""
    pg, ids, errors = page
    out = _sheet(pg, ids, NARROW)
    for p in out['picks']:
        assert p['w'] <= p['least'] + 1, p
        assert p['shown'] in (p['text'].split(' · ')[0], f'{SNAKE}…'), p
        assert f'{SNAKE} · 4 channel · BOX A, BOX B' in p['options'], p
        assert p['optionColor'] not in ('rgba(0, 0, 0, 0)', 'transparent'), p
    long = [w for w in out['whos'] if w['text'] == SCREEN]
    assert long and all(not w['whole'] and w['w'] <= w['least'] + 1 for w in long), out['whos']
    # what the table asks for is the columns' leasts: its sheet scrolls no
    # further than with every text held to its old cap
    old = pg.evaluate("""(id) => {
        const table = document.querySelector(`.hw-dock-cablesheet[data-lrd-cable-sheet="cvt:${id}"] table`);
        const copy = table.cloneNode(true);
        copy.style.width = 'auto';
        copy.querySelectorAll('.hw-dock-snake-pick').forEach(s => { s.style.width = '12ch'; });
        copy.querySelectorAll('.hw-dock-cable-who').forEach(td => {
            const s = document.createElement('span');
            s.textContent = td.textContent;
            s.style.cssText = 'display:block;max-width:17ch;overflow:hidden;white-space:nowrap';
            td.replaceChildren(s);
        });
        copy.querySelectorAll('.hw-dock-cable-name-fit').forEach(f => {
            const n = f.firstChild;
            f.style.cssText = 'display:block;flex:none';
            n.style.cssText = 'width:auto;max-width:20ch';
        });
        copy.querySelectorAll('.hw-dock-cable-snake-away').forEach(a => {
            a.style.cssText = 'display:block;flex:none;max-width:22ch;overflow:hidden';
        });
        table.after(copy);
        const w = copy.getBoundingClientRect().width;
        copy.remove();
        return w;
    }""", ids['boxA'])
    assert out['tableW'] <= old + 1, (out['tableW'], old)
    assert errors == [], errors


def test_the_snake_list_is_served_first_and_nothing_is_rebuilt(page):
    """The tray dragged from its least width to one wide column and back:
    the lists only ever show whole pieces of a label, no screen name takes
    more than its least before the lists are whole, the table never stops
    short of a sheet it fits, and the elements are the same ones all the
    way."""
    pg, ids, errors = page
    pg.evaluate("""(id) => { window.__sheet = document.querySelector(
        `.hw-dock-cablesheet[data-lrd-cable-sheet="cvt:${id}"]`); }""", ids['boxA'])
    label = f'{SNAKE} · 4 channel · BOX A, BOX B'
    pieces = [SNAKE + '…', SNAKE, f'{SNAKE} · 4 channel', label]
    seen, last = [], None
    widths = [NARROW, *range(420, WIDE, 24), WIDE]
    for width in widths:
        out = _sheet(pg, ids, width)
        picks = [p for p in out['picks'] if p['text'] == label]
        assert picks and all(p['shown'] in pieces for p in picks), (width, picks)
        stage = pieces.index(picks[0]['shown'])
        seen.append(stage)
        if stage < 3:
            assert all(w['w'] <= w['least'] + 1 for w in out['whos']), (width, out['whos'])
        if out['over'] <= 0:
            assert 0 <= out['gap'] <= 4, (width, out)
        last = out
    assert seen == sorted(seen), list(zip(widths, seen))
    assert 2 in seen and seen[-1] == 3, list(zip(widths, seen))
    assert all(w['whole'] for w in last['whos']), last['whos']
    back = _sheet(pg, ids, NARROW)
    assert back['picks'][0]['w'] <= back['picks'][0]['least'] + 1, back['picks']
    assert pg.evaluate("""(id) => window.__sheet === document.querySelector(
        `.hw-dock-cablesheet[data-lrd-cable-sheet="cvt:${id}"]`)""", ids['boxA'])
    assert errors == [], errors


def test_every_boxs_columns_line_up(page):
    """The processor's own cable list stacks one table a box. Wide or
    narrow, each column starts on one line down all of them, though one
    box holds a snake and the other none."""
    pg, ids, errors = page
    pg.evaluate("""async (ids) => {
        const app = window.app;
        const box = (id) => ({kind: 'cvt', id});
        window.__was = app.getShowSnakes()[0].members.map(m => ({kind: m.kind, id: m.id, socket: m.socket}));
        await app.loosenPorts(window.__was.filter(m => m.id === ids.boxB));
        for (const id of [ids.boxA, ids.boxB]) app._setDataCableSheetOpen(box(id), false);
        app._setDataCableSheetOpen({kind: 'proc', id: ids.procId}, true);
        app.renderHardwareDock();
    }""", ids)
    _settle(pg)
    try:
        _tray(pg, WIDE)
        heads = pg.evaluate("""() => [...document.querySelectorAll('.hw-dock-proc-sheet .hw-dock-cablesheet-data')]
            .map(s => [...s.querySelectorAll('th')].map(h => h.getBoundingClientRect().left))""")
        assert len(heads) == 2 and len(heads[0]) == 5, heads
        for a, b in zip(*heads):
            assert abs(a - b) <= 1, heads
    finally:
        pg.evaluate("""(ids) => {
            const app = window.app;
            app._setDataCableSheetOpen({kind: 'proc', id: ids.procId}, false);
            app.renderHardwareDock();
        }""", ids)
        _settle(pg)
    assert errors == [], errors

"""An edit made while a group change is being saved is kept.

A group change (Group, Ungroup, Rename Group and the rest) sends the whole
show with PUT /api/project?reason=group and puts the answer in the show's
place (app-screen-groups.js _commitGroupChange). Whatever was changed on the
page between the two was thrown away: the guide's "Name each group" step,
clicked while the group was still saving on a busy PC, read Screens and then
went back (2026-12-21). A person clicking fast on a slow computer lost the
edit the same way.

The order is forced here, never hoped for: a route holds the PUT, the edit
is made, and the test lets it go. Held two ways: 'reply', the server has the
change and its answer is late; 'request', the change has not reached the
server when the edit is made, so the edit's own save must not get there
first and be written over.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_group_save_keeps_edits.py
"""

import re

import pytest
from conftest import open_app, replaces_show, settled

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

GROUP_PUT = re.compile(r'.*/api/project\?.*reason=group.*')
BOTH_WAYS = pytest.mark.parametrize('how', ['reply', 'request'])


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
    )
    pg = context.new_page()
    pg._errors = []
    pg.on('pageerror', lambda e: pg._errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    context.close()


# Three screens A, B and C, A and B selected, the history just started.
SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('POST', '/api/project/new');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    delete proj.port_assignments;
    await j('PUT', '/api/project', proj);
    const ids = {};
    for (const [name, x] of [['A', 0], ['B', 400], ['C', 800]]) {
        ids[name] = (await j('POST', '/api/layer/add', {name, columns: 2, rows: 2,
            cabinet_width: 128, cabinet_height: 128, offset_x: x, offset_y: 0})).id;
    }
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('group_save_seed');
    app.project.layers.forEach(l => app.applyMissingLayerDefaults(l));
    await app.refreshProcessors();
    app.setSelectedLayersByIds([ids.A, ids.B], ids.A);
    app.resetHistory('Seed');
    app.updateUI();
    app.loadLayerToInputs();
    window.canvasRenderer.fitToView();
    window.canvasRenderer.magneticSnap = false;
    await app._layerSavesSettled();
    return ids;
}""")

READ_JS = """async () => {
    const app = window.app;
    const server = await (await fetch('/api/project')).json();
    const pick = p => ({
        groups: (p.groups || []).map(g => [g.name, g.layer_ids.length,
            (g.nameDisplayByView || {})['pixel-map'] || null, !!g.hidden]),
        layers: Object.fromEntries(p.layers.map(l => [l.name, {
            group: l.group_id || null, w: l.cabinet_width, x: l.offset_x, px: l.panels[0].x}])),
        canvases: p.canvases.length,
        distros: (p.distros || []).map(d => d.name),
        processors: (p.processors || []).map(x => x.deviceId),
    });
    return { page: pick(app.project), server: pick(server),
        same: app._canonicalJson(app.project.groups) === app._canonicalJson(server.groups),
        steps: app.history.map(h => h.action), at: app.historyIndex };
}"""


class Hold:
    """Holds the first group PUT until go(); the later ones pass."""

    def __init__(self, page, how, count=1):
        self.page, self.how, self.left, self.held = page, how, count, []
        self.puts = 0

    def __enter__(self):
        def handler(route):
            self.puts += 1
            if self.left <= 0:
                route.continue_()
                return
            self.left -= 1
            self.held.append((route, route.fetch() if self.how == 'reply' else None))
        self.page.route(GROUP_PUT, handler)
        return self

    def group(self, js="() => { window.__done = false; window.app.groupSelectedLayers()"
                       ".then(() => { window.__done = true; }); }"):
        self.page.evaluate(js)
        self.wait()
        return self

    def wait(self):
        for _ in range(200):
            if self.held:
                return
            self.page.wait_for_timeout(25)
        raise AssertionError('no group PUT was sent')

    def go(self):
        for route, response in self.held:
            if response is None:
                route.continue_()
            else:
                route.fulfill(response=response)
        self.held = []

    def settle(self):
        self.go()
        self.page.wait_for_function("() => window.__done === true", timeout=15000)
        self.page.evaluate("""async () => {
            const a = window.app;
            await a._layerSavesSettled(); await a._distroPushQueue;
            if (a._flushPendingSaveState) a._flushPendingSaveState();
            await a._layerSavesSettled();
        }""")
        return self.page.evaluate(READ_JS)

    def __exit__(self, *exc):
        self.left = 0
        self.go()
        self.page.unroute_all(behavior='ignoreErrors')


def _seed(page):
    page.evaluate("() => { const b = document.getElementById('tab-pixel-map'); if (b) b.click(); }")
    ids = page.evaluate(SEED_JS)
    page._errors.clear()
    return ids


def _undo(page):
    page.evaluate("() => { window.app.undo(); }")
    page.evaluate("() => window.app._layerSavesSettled()")
    return page.evaluate(READ_JS)


# ── the edits ────────────────────────────────────────────────────────────

def _names(page):
    # the switch comes up with the group selected, as clicking its row does
    page.evaluate("() => window.app.refreshNameDisplayButtons()")
    page.click('.name-display-btn[data-name-view="pixel-map"][data-name-display="screens"]')


def _width(page):
    page.fill('#cabinet-width', '200')
    page.press('#cabinet-width', 'Enter')


def _rename(page):
    page.evaluate("""() => {
        const l = window.app.project.layers.find(x => x.name === 'C');
        const f = document.querySelector(`.layer-name-input[data-layer-id="${l.id}"]`);
        f.dispatchEvent(new MouseEvent('dblclick', {bubbles: true}));
        f.value = 'RENAMED';
        f.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    }""")


def _client(page, wx, wy):
    return page.evaluate("""([wx, wy]) => {
        const r = window.canvasRenderer, rect = r.canvas.getBoundingClientRect();
        return [rect.left + r.panX + wx * r.zoom, rect.top + r.panY + wy * r.zoom];
    }""", [wx, wy])


def _drag_start(page):
    # A and B, the selection, move together
    x, y = _client(page, 64, 64)
    page.mouse.move(x, y)
    page.keyboard.down('Shift')
    page.mouse.down()
    page.mouse.move(x + 40, y, steps=4)
    return x, y


def _drag_end(page, x, y):
    page.mouse.move(x + 90, y, steps=4)
    page.mouse.up()
    page.keyboard.up('Shift')


def _move(page):
    _drag_end(page, *_drag_start(page))


def _distro(page):
    page.evaluate("() => { window.app.addDistro({name: 'STAGE LEFT'}); }")


def _processor(page):
    page.evaluate("""() => { window.app._processorRequest('/api/processors', 'POST',
        {deviceId: 'novastar-mx40-pro'}, 'Add Processor'); }""")


def _canvas(page):
    page.evaluate("() => { window.app.addCanvas(); }")


EDITS = {
    'names': (_names, lambda s: s['groups'][0][2] == 'screens'),
    'width': (_width, lambda s: s['layers']['A']['w'] == 200),
    'rename': (_rename, lambda s: 'RENAMED' in s['layers']),
    'move': (_move, lambda s: s['layers']['A']['x'] > 10
             and s['layers']['A']['px'] == s['layers']['A']['x']),
    'distro': (_distro, lambda s: s['distros'] == ['STAGE LEFT']),
    'processor': (_processor, lambda s: len(s['processors']) == 1),
    'canvas': (_canvas, lambda s: s['canvases'] == 2),
}


@BOTH_WAYS
@pytest.mark.parametrize('edit', list(EDITS))
def test_an_edit_made_while_a_group_saves_is_kept(page, edit, how):
    _seed(page)
    make, holds = EDITS[edit]
    with Hold(page, how) as hold:
        hold.group()
        make(page)
        page.wait_for_timeout(150)   # its own save is out before the answer
        out = hold.settle()
        assert hold.puts <= 4, hold.puts
    for side in ('page', 'server'):
        assert holds(out[side]), (side, out)
        assert [g[1] for g in out[side]['groups']] == [2], (side, out)
        assert out[side]['layers']['A']['group'], (side, out)
    assert out['same'], out

    # one step for the group, one for the edit, in the order they were made
    assert out['steps'][:2] == ['Seed', 'Group Screens'], out
    assert len(out['steps']) == 3, out
    back = _undo(page)
    for side in ('page', 'server'):
        assert not holds(back[side]), (side, back)
        assert [g[1] for g in back[side]['groups']] == [2], (side, back)
    back = _undo(page)
    for side in ('page', 'server'):
        assert back[side]['groups'] == [], (side, back)
    assert not page._errors, page._errors


@BOTH_WAYS
def test_a_drag_still_going_when_the_answer_comes_is_kept(page, how):
    """The screen under the hand stays under it, and where it is let go is
    where it stays."""
    _seed(page)
    with Hold(page, how) as hold:
        hold.group()
        x, y = _drag_start(page)
        hold.go()
        page.wait_for_timeout(300)
        mid = page.evaluate("() => window.app.project.layers.find(l => l.name === 'A').offset_x")
        _drag_end(page, x, y)
        end = page.evaluate("() => window.app.project.layers.find(l => l.name === 'A').offset_x")
        out = hold.settle()
    assert end > mid > 0, (mid, end)
    for side in ('page', 'server'):
        assert out[side]['layers']['A']['x'] == end, (side, end, out)
        assert [g[1] for g in out[side]['groups']] == [2], (side, out)
    assert out['steps'][:2] == ['Seed', 'Group Screens'] and len(out['steps']) == 3, out


@BOTH_WAYS
def test_edits_one_after_another_each_keep_their_step(page, how):
    _seed(page)
    with Hold(page, how, count=2) as hold:
        hold.group()
        _names(page)
        _rename(page)
        hold.go()          # the answer comes: the show is sent again
        hold.wait()        # and held again, with one more edit made
        _distro(page)
        page.wait_for_timeout(100)
        out = hold.settle()
    for side in ('page', 'server'):
        for edit in ('names', 'rename', 'distro'):
            assert EDITS[edit][1](out[side]), (edit, side, out)
    assert out['steps'][:4] == ['Seed', 'Group Screens', 'Change Name Display', 'Rename Layer'], out
    assert len(out['steps']) == 5, out


@BOTH_WAYS
def test_a_second_group_change_waits_its_turn(page, how):
    _seed(page)
    with Hold(page, how) as hold:
        hold.group()
        page.evaluate("""() => { const a = window.app; window.__done = false;
            a.renameGroup(a.project.groups[0].id, 'MAIN WALL').then(() => { window.__done = true; }); }""")
        page.wait_for_timeout(100)
        out = hold.settle()
    for side in ('page', 'server'):
        assert [g[:2] for g in out[side]['groups']] == [['MAIN WALL', 2]], (side, out)
    assert out['steps'] == ['Seed', 'Group Screens', 'Rename Group'], out
    back = _undo(page)
    assert [g[:2] for g in back['page']['groups']] == [['Group 1', 2]], back
    assert back['server']['groups'] == back['page']['groups'], back


@BOTH_WAYS
def test_an_undo_while_a_group_saves_takes_the_group_back(page, how):
    """The undo is not lost, and it steps over the group alone; a redo
    brings the group back."""
    _seed(page)
    with Hold(page, how) as hold:
        hold.group()
        page.evaluate("() => { window.app.undo(); }")
        page.wait_for_timeout(100)
        out = hold.settle()
    for side in ('page', 'server'):
        assert out[side]['groups'] == [], (side, out)
        assert out[side]['layers']['A']['group'] is None, (side, out)
    assert out['steps'] == ['Seed', 'Group Screens'] and out['at'] == 0, out
    page.evaluate("() => { window.app.redo(); }")
    page.evaluate("() => window.app._layerSavesSettled()")
    again = page.evaluate(READ_JS)
    for side in ('page', 'server'):
        assert [g[1] for g in again[side]['groups']] == [2], (side, again)


@BOTH_WAYS
def test_an_undo_of_the_edit_while_a_group_saves_keeps_the_group(page, how):
    _seed(page)
    with Hold(page, how) as hold:
        hold.group()
        _names(page)
        page.evaluate("() => { window.app.undo(); }")
        page.wait_for_timeout(100)
        out = hold.settle()
    for side in ('page', 'server'):
        assert [g[1:3] for g in out[side]['groups']] == [[2, None]], (side, out)
    assert out['steps'] == ['Seed', 'Group Screens', 'Change Name Display'], out
    assert out['at'] == 1, out


@BOTH_WAYS
@pytest.mark.parametrize('what', ['open', 'new'])
def test_a_show_opened_while_a_group_saves_wins(page, what, how):
    _seed(page)
    with Hold(page, how) as hold:
        hold.group()
        page.evaluate("""(what) => {
            const a = window.app;
            if (what === 'new') { a.createNewProject(); return; }
            const show = JSON.parse(JSON.stringify(a.history[0].project));
            show.name = 'OTHER SHOW'; show.groups = [];
            show.layers = show.layers.slice(2);
            show.layers[0].name = 'OTHER';
            a._openProjectData(show, {source: 'file'});
        }""", what)
        page.wait_for_timeout(200)
        hold.go()
        page.wait_for_function("""async () => {
            const a = window.app;
            if (a._projectOpening || a.history.length !== 1) return false;
            const names = p => p.name + '|' + p.layers.map(l => l.name).join();
            const s = await (await fetch('/api/project')).json();
            return !a.project.layers.some(l => l.name === 'A')
                && names(s) === names(a.project);
        }""", timeout=15000)
        page.wait_for_timeout(400)
        out = page.evaluate(READ_JS)
    for side in ('page', 'server'):
        assert out[side]['groups'] == [], (side, out)
        assert 'A' not in out[side]['layers'], (side, out)
    if what == 'open':
        assert list(out['page']['layers']) == ['OTHER'], out
    assert out['steps'] == ['Initial State'], out


def test_typing_not_yet_committed_stays_in_its_field(page):
    _seed(page)
    with Hold(page, 'reply') as hold:
        hold.group()
        page.click('#cabinet-width')
        page.fill('#cabinet-width', '20')
        out = hold.settle()
        assert page.input_value('#cabinet-width') == '20'
        page.locator('#cabinet-width').press_sequentially('0')
        page.press('#cabinet-width', 'Enter')
        page.evaluate("() => window.app._layerSavesSettled()")
        out = page.evaluate(READ_JS)
    for side in ('page', 'server'):
        assert out[side]['layers']['A']['w'] == 200, (side, out)


@BOTH_WAYS
def test_what_the_group_set_survives_a_save_answered_from_before_it(page, how):
    """A rename's answer and echo carry the whole screen as the server has
    it, without the group and what it set: neither goes back."""
    ids = _seed(page)
    page.evaluate("""(id) => { const l = window.app.project.layers.find(x => x.id === id);
        l.flowPattern = 'tr-v'; window.app.updateLayers([l], true, 'Flow'); }""", ids['B'])
    page.evaluate("() => window.app._layerSavesSettled()")
    with Hold(page, how) as hold:
        hold.group("""() => { const a = window.app; window.__done = false;
            a._resolveGroupSettings = async () => ({flowPattern: 'bl-h'});
            a.groupSelectedLayers().then(() => { delete a._resolveGroupSettings; window.__done = true; }); }""")
        page.evaluate("""(id) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
            l.name = 'B2'; a._putLayer(id, {name: 'B2'}); a.saveState('Rename Layer'); }""", ids['B'])
        page.wait_for_timeout(300)
        flow = "() => window.app.project.layers.filter(l => l.group_id).map(l => l.flowPattern)"
        assert page.evaluate(flow) == ['bl-h', 'bl-h']
        out = hold.settle()
    page.wait_for_timeout(300)
    assert page.evaluate(flow) == ['bl-h', 'bl-h']
    assert page.evaluate("async () => (await (await fetch('/api/project')).json())"
                         ".layers.filter(l => l.group_id).map(l => l.flowPattern)") == ['bl-h', 'bl-h']
    assert 'B2' in out['page']['layers'] and 'B2' in out['server']['layers'], out


@BOTH_WAYS
def test_a_group_locked_meanwhile_stays_as_it_was(page, how):
    """The members lock with the click: an edit tried before the answer is
    refused, another screen's is kept, and nothing unlocks."""
    ids = _seed(page)
    page.evaluate("() => window.app.groupSelectedLayers()")
    with Hold(page, how) as hold:
        hold.group("""() => { const a = window.app; window.__done = false;
            a.toggleGroupLock(a.project.groups[0].id).then(() => { window.__done = true; }); }""")
        page.fill('#cabinet-width', '200')
        page.press('#cabinet-width', 'Enter')
        _rename(page)
        out = hold.settle()
    for side in ('page', 'server'):
        assert out[side]['layers']['A']['w'] == out[side]['layers']['B']['w'] == 128, (side, out)
        assert 'RENAMED' in out[side]['layers'], (side, out)
    locked = "p => p.layers.filter(l => l.locked).map(l => l.id)"
    assert page.evaluate(f"() => ({locked})(window.app.project)") == [ids['A'], ids['B']]
    assert page.evaluate(f"async () => ({locked})(await (await fetch('/api/project')).json())") == [ids['A'], ids['B']]


def test_a_group_the_server_never_took_still_undoes(page):
    """The request fails: the group and the edit stay on the page, a step each."""
    _seed(page)
    page.route(GROUP_PUT, lambda route: route.abort())
    try:
        page.evaluate("""async () => { const a = window.app; const p = a.groupSelectedLayers();
            const l = a.project.layers.find(x => x.name === 'C');
            while (!a.project.groups.length) await Promise.resolve();   // it asks about locks first
            l.name = 'RENAMED'; a._putLayer(l.id, {name: 'RENAMED'}); a.saveState('Rename Layer'); await p; }""")
    finally:
        page.unroute_all(behavior='ignoreErrors')
    out = page.evaluate(READ_JS)
    assert out['steps'] == ['Seed', 'Group Screens', 'Rename Layer'], out
    assert [g[1] for g in out['page']['groups']] == [2] and 'RENAMED' in out['page']['layers'], out
    back = _undo(page)
    assert [g[1] for g in back['server']['groups']] == [2] and 'C' in back['server']['layers'], back


def test_an_older_request_that_arrives_last_is_refused(page):
    """The server keeps the newest whole show a page sent it, whatever order
    they arrive in; another page's numbers are its own."""
    _seed(page)
    got = page.evaluate("""async () => {
        const show = await (await fetch('/api/project')).json();
        const put = async (token, name) => (await fetch(`/api/project?reason=group&token=${token}`, {method: 'PUT',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...show, name})})).status;
        const at = (window.app._replaceTokenSeq = (window.app._replaceTokenSeq || 0) + 2);
        const codes = [await put(at, 'NEWER'), await put(at - 1, 'OLDER')];
        return [codes, (await (await fetch('/api/project')).json()).name]; }""")
    assert got == [[200, 409], 'NEWER'], got


def test_an_undisturbed_group_is_sent_once(page):
    _seed(page)
    with Hold(page, 'reply') as hold:
        hold.group()
        out = hold.settle()
        assert hold.puts == 1, hold.puts
    assert out['steps'] == ['Seed', 'Group Screens'], out


def test_a_show_that_never_stops_changing_is_not_sent_forever(page):
    """Something that changes the show on every answer: the sends end, the
    page keeps its own, and the next save waits for nothing."""
    _seed(page)
    page.evaluate("""() => { window.__tick = setInterval(() => {
        window.app.project.tick = (window.app.project.tick || 0) + 1; }, 1); }""")
    try:
        with Hold(page, 'reply', count=0) as hold:
            page.evaluate("() => { window.__done = false; window.app.groupSelectedLayers()"
                          ".then(() => { window.__done = true; }); }")
            page.wait_for_function("() => window.__done === true", timeout=30000)
            assert hold.puts <= 12, hold.puts
    finally:
        page.evaluate("() => { clearInterval(window.__tick); delete window.app.project.tick; }")
    out = page.evaluate(READ_JS)
    assert [g[1] for g in out['page']['groups']] == [2], out


def test_delete_group_with_an_edit_made_meanwhile_lets_its_ports_go(page):
    """The change goes first as it was made, with the marker that has the
    server forget the deleted screens' port cables; the show with the edit
    goes after it."""
    _seed(page)
    page.evaluate("() => window.app.groupSelectedLayers()")
    sent = []
    page.on('request', lambda r: GROUP_PUT.match(r.url) and sent.append(r.post_data_json))
    with Hold(page, 'reply') as hold:
        hold.group("""() => { const a = window.app; window.__done = false;
            a._commitGroupChange('Delete Group', { releaseScreensPorts: true })
                .then(() => { window.__done = true; }); }""")
        _rename(page)
        out = hold.settle()
    assert 'RENAMED' in out['page']['layers'] and 'RENAMED' in out['server']['layers'], out
    assert len(sent) >= 2 and sent[0].get('release_screens_ports') is True, len(sent)
    assert 'RENAMED' in [l['name'] for l in sent[-1]['layers']], sent[-1]


# Every group save answers 1.2 s late.
SLOW_GROUP_JS = """(() => {
    const native = window.fetch;
    window.fetch = function (url) {
        const answer = native.apply(window, arguments);
        return /reason=group/.test(String(url))
            ? answer.then(r => new Promise(ok => setTimeout(() => ok(r), 1200))) : answer;
    };
})();"""


def test_the_guides_group_steps_take_when_the_server_is_slow(e2e_server, pw_browser):
    """Group the screens, Name each group, Drag a group and the move, one
    after another, each as soon as the guide lets it."""
    from guide_suite import start, _end, _wait_step, VIEWPORT
    context = pw_browser.new_context(viewport=VIEWPORT)
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(SLOW_GROUP_JS)
    pg = context.new_page()
    try:
        open_app(pg, e2e_server)
        titles = pg.evaluate("() => window.QuickStart.tours().pixelMap.map(s => s.title)")
        at = titles.index('Group the screens')
        start(pg, 'pixelMap')
        pg.fill('#qs-jump', str(at + 1))
        pg.press('#qs-jump', 'Enter')
        for i in range(at, at + 4):
            if i > at:
                pg.locator('#qs-next').click()
            st = _wait_step(pg, i)
            assert st and st['qs']['index'] == i and st['state'] == 'done' and not st['fail'], st
        assert pg.evaluate("""() => { const a = window.app;
            return a.groupNameDisplayFor('pixel-map', a.project.groups[0]); }""") == 'screens'
        _end(pg)
    finally:
        context.close()


def test_a_show_opened_with_a_name_still_being_typed_goes_ahead(page):
    """The answer waits for a name open in the Screens list; a show opened
    meanwhile does not wait with it."""
    _seed(page)
    with Hold(page, 'reply') as hold:
        hold.group()
        page.evaluate("""() => { const f = document.querySelector('.layer-name-input');
            f.dispatchEvent(new MouseEvent('dblclick', {bubbles: true})); f.focus(); }""")
        assert page.evaluate("() => document.activeElement.classList.contains('editing')")
        hold.go()
        page.wait_for_timeout(300)
        page.evaluate("""() => { const a = window.app;
            const show = JSON.parse(JSON.stringify(a.history[0].project));
            show.name = 'OTHER SHOW'; show.groups = [];
            window.__opened = null;
            a._openProjectData(show, {source: 'file'}).then(ok => { window.__opened = ok; }); }""")
        page.wait_for_function("() => window.__opened === true", timeout=15000)
    out = page.evaluate(READ_JS)
    for side in ('page', 'server'):
        assert out[side]['groups'] == [], (side, out)
    assert out['steps'] == ['Initial State'], out


# ── a canvas added, a screen deleted: the answer is the whole show too ───

SETTLE_JS = """async () => { const a = window.app;
    await a._groupCommitChain; await a._layerSavesSettled(); await a._distroPushQueue;
    for (let s; s !== a._showSave;) { s = a._showSave; await s; }
    if (a._flushPendingSaveState) a._flushPendingSaveState();
    await a._layerSavesSettled(); }"""


class HoldOne:
    """Holds the answer to the first `method` request to `url` until go()."""

    def __init__(self, page, method, url):
        self.page, self.method, self.url, self.held = page, method, re.compile(url), []

    def __enter__(self):
        def handler(route):
            if route.request.method == self.method and not self.held:
                self.held.append((route, route.fetch()))
            else:
                route.fallback()
        self.page.route(self.url, handler)
        return self

    def wait(self):
        for _ in range(200):
            if self.held:
                return
            self.page.wait_for_timeout(25)
        raise AssertionError(f'no {self.method} was sent')

    def go(self):
        self.held[0][0].fulfill(response=self.held[0][1])

    def __exit__(self, *exc):
        self.page.unroute_all(behavior='ignoreErrors')


@pytest.mark.parametrize('edit', ['names', 'width', 'rename', 'move', 'distro'])
def test_an_edit_made_while_a_canvas_is_added_is_kept(page, edit):
    _seed(page)
    page.evaluate("() => window.app.groupSelectedLayers()")
    make, holds = EDITS[edit]
    with HoldOne(page, 'POST', r'.*/api/canvas$') as hold:
        page.evaluate("() => { window.__done = false; window.app.addCanvas().then(() => { window.__done = true; }); }")
        hold.wait()
        make(page)
        page.wait_for_timeout(150)
        hold.go()
        page.wait_for_function("() => window.__done === true", timeout=15000)
        page.evaluate(SETTLE_JS)
        out = page.evaluate(READ_JS)
    for side in ('page', 'server'):
        assert holds(out[side]), (side, out)
        assert out[side]['canvases'] == 2, (side, out)
        assert [g[1] for g in out[side]['groups']] == [2], (side, out)
    assert out['steps'][-1] == 'Add Canvas' and len(out['steps']) == 4, out
    back = _undo(page)
    for side in ('page', 'server'):
        assert back[side]['canvases'] == 1 and holds(back[side]), (side, back)
    assert not page._errors, page._errors


def test_two_quick_edits_of_a_screen_reach_the_server_as_a_canvas_lands(page):
    """The second edit's save waits its turn behind the first when the
    canvas's answer comes: it still goes out."""
    ids = _seed(page)
    with HoldOne(page, 'POST', r'.*/api/canvas$') as canvas, HoldOne(page, 'PUT', r'.*/api/layer/\d+.*') as save:
        page.evaluate("() => { window.__done = false; window.app.addCanvas().then(() => { window.__done = true; }); }")
        canvas.wait()
        page.evaluate("""(id) => { const a = window.app; const l = a.project.layers.find(x => x.id === id);
            for (const name of ['ONE', 'TWO']) { l.name = name; a._putLayer(id, {name}); a.saveState('Rename Layer'); } }""",
                      ids['C'])
        save.wait()
        canvas.go()
        page.wait_for_function("() => window.__done === true", timeout=15000)
        save.go()
        page.evaluate(SETTLE_JS)
        out = page.evaluate(READ_JS)
    for side in ('page', 'server'):
        assert 'TWO' in out[side]['layers'] and out[side]['canvases'] == 2, (side, out)


@pytest.mark.parametrize('late', ['DELETE', 'GET', 'menu'])
@pytest.mark.parametrize('edit', ['names', 'width', 'move', 'distro'])
def test_an_edit_made_while_a_screen_is_deleted_is_kept(page, edit, late):
    """The edit made before either answer is in stays and the screen stays
    gone. Each has its own undo step, in the order they were made."""
    ids = _seed(page)
    page.evaluate("() => window.app.groupSelectedLayers()")
    make, holds = EDITS[edit]
    page.evaluate("(id) => { const a = window.app; a.setSelectedLayersByIds([id], id); }", ids['C'])
    with HoldOne(page, 'DELETE' if late == 'menu' else late, r'.*/api/(project|layer/\d+)$') as hold:
        page.evaluate("""([id, menu]) => { const a = window.app;
            if (menu) a.deleteLayer(id); else a.deleteCurrentLayer(); }""", [ids['C'], late == 'menu'])
        hold.wait()
        page.evaluate("""([a, b]) => { const app = window.app;
            app.setSelectedLayersByIds([a, b], a); app.loadLayerToInputs(); }""", [ids['A'], ids['B']])
        make(page)
        page.wait_for_timeout(150)
        hold.go()
        page.wait_for_function("() => !window.app.deletionInProgress"
                               " && window.app.history.some(h => h.action === 'Delete Layer')", timeout=15000)
        page.evaluate(SETTLE_JS)
    page.wait_for_timeout(300)
    out = page.evaluate(READ_JS)
    for side in ('page', 'server'):
        assert holds(out[side]), (side, out)
        assert sorted(out[side]['layers']) == ['A', 'B'], (side, out)
        assert [g[1] for g in out[side]['groups']] == [2], (side, out)
    # by the last read ('GET') the screen was gone before the edit was made
    deleted_last = late != 'GET'
    assert len(out['steps']) == 4 and out['steps'][3 if deleted_last else 2] == 'Delete Layer', out
    back = _undo(page)
    for side in ('page', 'server'):
        assert holds(back[side]) is deleted_last, (side, back)
        assert ('C' in back[side]['layers']) is deleted_last, (side, back)
    back = _undo(page)
    for side in ('page', 'server'):
        assert not holds(back[side]) and 'C' in back[side]['layers'], (side, back)
    assert not page._errors, page._errors


@BOTH_WAYS
@pytest.mark.parametrize('menu', [False, True])
@pytest.mark.parametrize('verb', ['group', 'duplicate'])
def test_a_screen_deleted_while_a_group_saves_never_comes_back(page, verb, menu, how):
    """Another screen, and one the change itself just made (the server has
    never heard of it when its delete arrives)."""
    ids = _seed(page)
    js = "a.groupSelectedLayers()"
    if verb == 'duplicate':
        page.evaluate("() => window.app.groupSelectedLayers()")
        js = "a.duplicateGroup(a.project.groups[0].id)"
    with Hold(page, how) as hold:
        hold.group("() => { const a = window.app; window.__done = false; " + js
                   + ".then(() => { window.__done = true; }); }")
        gone = page.evaluate("(ids) => window.app.project.layers.map(l => l.id).find(id => !ids.includes(id))",
                             list(ids.values())) if verb == 'duplicate' else ids['C']
        page.evaluate("""([id, menu]) => { const a = window.app; a.setSelectedLayersByIds([id], id);
            if (menu) a.deleteLayer(id); else a.deleteCurrentLayer(); }""", [gone, menu])
        page.wait_for_function("() => window.app.history[window.app.historyIndex].action === 'Delete Layer'", timeout=15000)
        ids_js = "p => p.layers.map(l => l.id)"
        assert gone not in page.evaluate(f"() => ({ids_js})(window.app.project)")
        out = hold.settle()
    page.wait_for_timeout(300)
    assert gone not in page.evaluate(f"() => ({ids_js})(window.app.project)"), out
    assert gone not in page.evaluate(f"async () => ({ids_js})(await (await fetch('/api/project')).json())"), out
    assert [g[1] for g in out['page']['groups']][0] == 2 and out['same'], out
    assert not page._errors, page._errors


def test_a_delete_the_server_refuses_leaves_the_show(page):
    ids = _seed(page)
    page.route(re.compile(r'.*/api/layer/\d+$'), lambda route: route.fulfill(
        status=409, content_type='application/json', body='{"error": "no"}'))
    try:
        page.evaluate("(id) => { const a = window.app; a.setSelectedLayersByIds([id], id); a.deleteCurrentLayer(); }",
                      ids['C'])
        page.wait_for_function("() => !window.app.deletionInProgress", timeout=15000)
    finally:
        page.unroute_all(behavior='ignoreErrors')
    out = page.evaluate(READ_JS)
    for side in ('page', 'server'):
        assert sorted(out[side]['layers']) == ['A', 'B', 'C'], (side, out)


def test_a_group_never_waits_for_a_save_of_the_whole_show(page):
    """A save of the whole show made just before the group gets no answer:
    the group still reaches the server. Once that save lands, from before the
    group, the group stays there."""
    _seed(page)
    held = []

    def hold(route):
        if route.request.method == 'POST' and not held:
            held.append(route)
        else:
            route.fallback()
    groups_js = "async () => (await (await fetch('/api/project')).json()).groups.length"
    page.route(re.compile(r'.*/api/project$'), hold)
    try:
        page.evaluate("() => { const a = window.app; a.saveProject(); a.groupSelectedLayers(); }")
        got = settled(page, lambda: page.evaluate(groups_js), lambda n: n == 1, 5000)
        assert held and got == 1, (len(held), got)
        with page.expect_response(lambda r: r.request.method == 'POST' and r.url.endswith('/api/project')):
            held[0].continue_()
        page.wait_for_timeout(500)
        assert page.evaluate(groups_js) == 1
        assert page.evaluate("() => window.app.project.groups.length") == 1
    finally:
        page.unroute_all(behavior='ignoreErrors')
    assert not page._errors, page._errors

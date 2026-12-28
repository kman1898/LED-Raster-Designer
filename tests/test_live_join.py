"""A launch is once per server run; every later page joins the live show.

Owner, 2026-11-09: "when using the app on my computer and then opening it
in another tab or on another machine by routing to the IP address, it
opens up the open project window, which is not correct. It should only do
that on the app originally opening. Treated like a live service once it
is already running."

The server keeps the rule (routes_project.py _claim_launch): each page
asks once at boot, the first page on the host to ask gets the start page,
a page from another machine never does, and the question stays open until
somebody answers it (the X, a pick or Cancel in the startup picker, File >
New, a show opened). The launch page's reload keeps its claim; one closed
with the start page up gives it to the next page on the host once its
socket has been gone a moment. A joining page gets no start page, no
launch picker and no first-run guide, and shows the project exactly as
the server holds it, an empty one included.

...except over the stand-in screen (owner, 2026-11-17): while the project
is still the one a launch or a File > New made, every page that shows it
gets the start page too (app-start-page.js _standInWatch,
maybeOpenStartupPicker 'join'), so nobody edits the stand-in into a real
screen. The first answer, on any page, closes it on every other page, and
no shortcut reaches the stand-in from behind it.

conftest starts every test as a fresh server run (new_server_run).

Run locally (each session takes its own free port):
    python -m pytest tests/test_live_join.py -v --browser chromium
"""

import json
import threading
import urllib.request

import pytest

import routes_project
from conftest import new_server_run, wait_live


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


QUIET = "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
START_PAGE = QUIET + "window.__lrdStartPage = true;"
BOTH = START_PAGE + "window.__lrdStartupPicker = true;"
# A real browser: no navigator.webdriver, so the launch UI comes up as it
# does for a person.
REAL = "Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });"
FIRST_RUN_KEY = 'lrd_quickstart_first_run_done'
UNAVAILABLE = json.dumps({'ok': False, 'cancelled': True})


# ── the server's rule, through its routes ─────────────────────────────────

def _claim(c, page, prior=None, addr='127.0.0.1'):
    body = {'page': page}
    if prior is not None:
        body['prior'] = prior
    res = c.post('/api/launch/claim', json=body, environ_base={'REMOTE_ADDR': addr})
    assert res.status_code == 200, res.data
    return res.get_json()


def test_the_first_page_on_the_host_is_the_launch_and_the_next_joins(client):
    new_server_run()
    assert _claim(client, 'a') == {'startPage': True, 'why': 'first'}
    assert _claim(client, 'b') == {'startPage': False, 'why': 'joined'}
    # the launch page asking again is still the launch
    assert _claim(client, 'a')['startPage'] is True


def test_a_page_from_another_machine_never_gets_the_start_page(client):
    new_server_run()
    assert _claim(client, 'tablet', addr='10.200.1.77') == {'startPage': False, 'why': 'remote'}
    # and it did not use up the launch: the host's window still gets it
    assert _claim(client, 'host')['startPage'] is True


def test_the_launch_page_s_reload_keeps_the_claim(client):
    new_server_run()
    assert _claim(client, 'a')['startPage'] is True
    assert _claim(client, 'a2', prior=['a']) == {'startPage': True, 'why': 'reload'}
    # the old id names nobody now
    assert _claim(client, 'x', prior=['a'])['startPage'] is False
    # a reload that went before its own claim was answered names both
    assert _claim(client, 'a3', prior=['zz', 'a2'])['startPage'] is True


def test_an_answer_closes_the_question_for_every_page(client):
    new_server_run()
    assert _claim(client, 'a')['startPage'] is True
    assert client.post('/api/launch/settle', json={'why': 'test'}).get_json() == {'settled': True}
    assert _claim(client, 'a2', prior=['a']) == {'startPage': False, 'why': 'settled'}
    assert _claim(client, 'b') == {'startPage': False, 'why': 'settled'}


def test_a_launch_page_gone_without_an_answer_hands_on_over_the_startup_project(client, monkeypatch):
    new_server_run()
    assert _claim(client, 'a')['startPage'] is True
    # still within the moment a reload takes: the next page joins
    assert _claim(client, 'b')['startPage'] is False
    monkeypatch.setattr(routes_project, 'LAUNCH_GONE_SECONDS', 0.0)
    assert _claim(client, 'c') == {'startPage': True, 'why': 'took_over'}
    # a live socket keeps a launch page in place however long it stands
    routes_project.launch_socket_connected('c', 'sid-c')
    assert _claim(client, 'd') == {'startPage': False, 'why': 'joined'}
    routes_project.launch_socket_gone('sid-c')
    assert _claim(client, 'd')['startPage'] is True


def test_a_launch_page_gone_after_the_show_moved_on_closes_the_question(client, monkeypatch):
    new_server_run()
    assert _claim(client, 'a')['startPage'] is True
    client.post('/api/layer/add', json={'name': 'Worked', 'columns': 2, 'rows': 2,
                                        'cabinet_width': 128, 'cabinet_height': 128})
    monkeypatch.setattr(routes_project, 'LAUNCH_GONE_SECONDS', 0.0)
    assert _claim(client, 'b') == {'startPage': False, 'why': 'moved_on'}
    assert routes_project.launch_settled() is True


def test_pages_asking_at_the_same_moment_get_one_start_page():
    import app as app_module
    for _ in range(5):
        new_server_run()
        answers = []
        gate = threading.Barrier(12)

        def ask(n):
            with app_module.app.test_client() as c:
                gate.wait()
                answers.append(_claim(c, f'p{n}')['startPage'])

        threads = [threading.Thread(target=ask, args=(n,)) for n in range(12)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(20)
        assert len(answers) == 12
        assert answers.count(True) == 1, answers


def test_a_page_load_adds_no_startup_screen_once_the_launch_is_answered(client):
    new_server_run()
    client.post('/api/project/new')
    proj = client.get('/api/project').get_json()
    client.delete(f"/api/layer/{proj['layers'][0]['id']}?keep_pristine=1")
    assert client.get('/api/project').get_json()['layers'] == []
    # unanswered: a page load still makes the startup screen (the launch
    # page's own reload takes it out again, app-start-page resumeOrLaunch)
    client.get('/')
    assert len(client.get('/api/project').get_json()['layers']) == 1
    client.delete(f"/api/layer/{client.get('/api/project').get_json()['layers'][0]['id']}?keep_pristine=1")
    client.post('/api/launch/settle', json={'why': 'test'})
    client.get('/')
    srv = client.get('/api/project').get_json()
    assert srv['layers'] == [] and srv['is_pristine'] is True


# ── in the browser ────────────────────────────────────────────────────────

def _post(url, path, body=None):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    data = b'' if body is None else json.dumps(body).encode('utf-8')
    req = urllib.request.Request(url + path, data=data, method='POST',
                                 headers={'Content-Type': 'application/json'})
    with opener.open(req, timeout=10) as reply:
        assert reply.status == 200
        return json.loads(reply.read().decode('utf-8'))


def _server_project(url):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(url + '/api/project', timeout=10) as reply:
        return json.loads(reply.read().decode('utf-8'))


def _fresh_launch(url):
    """What the app starts on: a fresh project, a fresh run."""
    _post(url, '/api/project/new')
    new_server_run()


def _context(pw_browser, init):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script(init)
    for name in ('save-file', 'open-file', 'select-directory'):
        context.route(f'**/api/native-dialog/{name}', lambda route: route.fulfill(
            status=200, content_type='application/json', body=UNAVAILABLE))
    return context


def _unload_race(text):
    """The browser's note that the server's last socket message crossed the
    socket's close. The app never closes its socket itself (no disconnect()
    in src/static/js), so this comes only from the page a reload is
    leaving, as a live-sync message goes out to every page."""
    return text.startswith('WebSocket connection to') and 'Data frame received after close' in text


def _watch(pg):
    problems = []
    pg.on('pageerror', lambda e: problems.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: problems.append('console: ' + m.text)
          if m.type == 'error' and not m.text.startswith('Failed to load resource')
          and not _unload_race(m.text) else None)
    pg.on('response', lambda r: problems.append(f'{r.status} {r.url}')
          if '/api/' in r.url and r.status >= 400 and '/api/native-dialog/' not in r.url
          and '/api/panel-catalog/refresh' not in r.url else None)
    return problems


def _loaded(pg):
    pg.wait_for_function("() => !!(window.app && window.app._initialLoadComplete)", timeout=20000)


def _open(context, url):
    pg = context.new_page()
    problems = _watch(pg)
    pg.goto(url, wait_until='domcontentloaded')
    _loaded(pg)
    return pg, problems


def _start_up(pg):
    return pg.evaluate("() => window.app.startPageOpen()")


def _wait_start(pg, timeout=10000):
    pg.wait_for_function("() => window.app.startPageOpen()", timeout=timeout)


def _picker_up(pg):
    return pg.evaluate("() => document.getElementById('preset-picker-modal').style.display === 'block'"
                       " && window.app._pickerMode === 'startup'")


def _settle(pg):
    """Longer than a launch takes to put its start page up (two quiet
    300 ms looks), so a page that did not come has had its chance."""
    pg.wait_for_timeout(2500)


def _role(pg):
    pg.wait_for_function("() => window.app._launchRole !== undefined", timeout=10000)
    return pg.evaluate("() => window.app._launchRole")


def _layers(pg):
    return pg.evaluate("() => window.app.project.layers.map(l => l.name)")


def _wait_no_start(pg, timeout=10000):
    pg.wait_for_function("() => !window.app.startPageOpen()", timeout=timeout)


def _pick_from_start_page(pg):
    """New project on the start page, the panel library's first row, Use
    Panel: the first screen of a real project."""
    pg.locator('#start-page-new').click()
    pg.wait_for_function("() => document.getElementById('preset-picker-modal').style.display === 'block'")
    pg.wait_for_selector('#panel-catalog-list .panel-catalog-row', timeout=15000)
    pg.locator('#panel-catalog-list .panel-catalog-row').first.click()
    pg.locator('#preset-picker-add').click()
    pg.wait_for_function("() => !window.app.startPageOpen()"
                         " && document.getElementById('preset-picker-modal').style.display !== 'block'"
                         " && window.app.project.layers.length === 1"
                         " && !!window.app.project.layers[0].panelModelName", timeout=15000)


def _guide_visible(pg):
    return pg.evaluate("() => { const q = window.QuickStart; try { return !!(q && q.state().visible); }"
                       " catch (e) { return false; } }")


def test_the_first_page_gets_the_start_page_and_a_second_over_the_stand_in_asks_too(e2e_server, pw_browser):
    """The second page comes while the first still stands on its start
    page, over the stand-in screen: it joins (no launch of its own), and
    it gets the start page too (owner, 2026-11-17). The first page's pick
    closes it, and a page after the pick joins the live show with none."""
    _fresh_launch(e2e_server)
    first_ctx = _context(pw_browser, BOTH)
    second_ctx = _context(pw_browser, BOTH)
    try:
        first, problems = _open(first_ctx, e2e_server)
        _wait_start(first)
        assert _role(first) == 'launch'
        second, more = _open(second_ctx, e2e_server)
        _wait_start(second)
        assert _role(second) == 'join'
        assert not _picker_up(second)
        assert second.evaluate("() => window.app._launchChoicePending()") == 'launch'
        srv = _server_project(e2e_server)
        assert _layers(second) == [l['name'] for l in srv['layers']] == ['Screen1']
        # the first page's start page is untouched by the join
        assert _start_up(first)
        # and the first page's choice still works: New, a pick; the second
        # page's start page closes on it, and it shows the picked screen
        _pick_from_start_page(first)
        _wait_no_start(second)
        second.wait_for_function("() => window.app.project.layers.length === 1"
                                 " && !!window.app.project.layers[0].panelModelName", timeout=10000)
        assert not _picker_up(second)
        # a third page after the choice: none
        third, most = _open(second_ctx, e2e_server)
        _settle(third)
        assert not _start_up(third) and not _picker_up(third)
        assert problems == [] and more == [] and most == [], problems + more + most
    finally:
        first_ctx.close()
        second_ctx.close()


def test_another_tab_in_the_same_browser_joins(e2e_server, pw_browser):
    _fresh_launch(e2e_server)
    context = _context(pw_browser, START_PAGE)
    try:
        first, problems = _open(context, e2e_server)
        _wait_start(first)
        second, more = _open(context, e2e_server)
        # over the stand-in, the second tab asks too (owner, 2026-11-17)
        _wait_start(second)
        assert _role(second) == 'join'
        assert _start_up(first)
        # the first tab's X: an empty project, and the second tab's start
        # page closes on it
        first.locator('#start-page-close').click()
        _wait_no_start(second)
        second.wait_for_function("() => window.app.project.layers.length === 0", timeout=10000)
        assert _server_project(e2e_server)['layers'] == []
        assert problems == [] and more == [], problems + more
    finally:
        context.close()


def test_two_pages_loading_at_once_get_one_start_page(e2e_server, pw_browser):
    for _ in range(3):
        _fresh_launch(e2e_server)
        contexts = [_context(pw_browser, START_PAGE) for _ in range(3)]
        try:
            pages = [c.new_page() for c in contexts]
            for pg in pages:
                pg.goto('about:blank')
            # every navigation started before any page has asked
            for pg in pages:
                pg.evaluate("(u) => { setTimeout(() => { location.href = u; }, 0); }", e2e_server)
            for pg in pages:
                pg.wait_for_url(e2e_server + '/', timeout=20000)
                _loaded(pg)
            for pg in pages:
                _settle(pg)
            roles = [_role(pg) for pg in pages]
            shown = [_start_up(pg) for pg in pages]
            # one launch; every page asks over the stand-in (2026-11-17)
            assert roles.count('launch') == 1, roles
            assert shown == [True, True, True], (roles, shown)
        finally:
            for c in contexts:
                c.close()


def test_the_launch_page_s_reload_keeps_its_start_page_and_a_joined_page_s_does_not(e2e_server, pw_browser):
    _fresh_launch(e2e_server)
    first_ctx = _context(pw_browser, START_PAGE)
    second_ctx = _context(pw_browser, START_PAGE)
    try:
        first, problems = _open(first_ctx, e2e_server)
        _wait_start(first)
        second, more = _open(second_ctx, e2e_server)
        for _ in range(2):
            first.reload(wait_until='domcontentloaded')
            _loaded(first)
            _wait_start(first)
            assert _role(first) == 'launch'
        second.reload(wait_until='domcontentloaded')
        _loaded(second)
        # the joined page's reload is still a join, and it asks again over
        # the stand-in (2026-11-17)
        _wait_start(second)
        assert _role(second) == 'join'
        # the reloaded launch page still answers for the run: its X leaves
        # an empty project, and every page then has it empty
        first.locator('#start-page-close').click()
        first.wait_for_function("() => window.app.project.layers.length === 0", timeout=10000)
        _wait_no_start(second)
        second.reload(wait_until='domcontentloaded')
        _loaded(second)
        _settle(second)
        assert not _start_up(second) and _layers(second) == []
        third, most = _open(second_ctx, e2e_server)
        _settle(third)
        assert not _start_up(third)
        assert _layers(third) == []
        assert _server_project(e2e_server)['layers'] == []
        assert problems == [] and more == [] and most == [], problems + more + most
    finally:
        first_ctx.close()
        second_ctx.close()


def test_a_reload_after_a_show_opened_shows_no_start_page(e2e_server, pw_browser):
    _fresh_launch(e2e_server)
    context = _context(pw_browser, START_PAGE)
    try:
        pg, problems = _open(context, e2e_server)
        _wait_start(pg)
        pg.evaluate("""async () => {
            const app = window.app;
            const file = JSON.parse(app.serializeProjectForFile(JSON.parse(JSON.stringify(app.project))));
            file.name = 'Opened Show';
            await app._openProjectData(file, { source: 'file' });
        }""")
        pg.wait_for_function("() => window.app.project.name === 'Opened Show' && !window.app.startPageOpen()",
                             timeout=10000)
        pg.reload(wait_until='domcontentloaded')
        _loaded(pg)
        _settle(pg)
        assert not _start_up(pg)
        assert pg.evaluate("() => window.app.project.name") == 'Opened Show'
        assert problems == [], problems
    finally:
        context.close()


def test_a_show_opened_on_a_joined_page_answers_the_launch(e2e_server, pw_browser):
    """The tablet opened the show: the launch page's reload comes back to
    the show with no start page."""
    _fresh_launch(e2e_server)
    first_ctx = _context(pw_browser, START_PAGE)
    second_ctx = _context(pw_browser, START_PAGE)
    try:
        first, problems = _open(first_ctx, e2e_server)
        _wait_start(first)
        second, more = _open(second_ctx, e2e_server)
        second.evaluate("""async () => {
            const app = window.app;
            const file = JSON.parse(app.serializeProjectForFile(JSON.parse(JSON.stringify(app.project))));
            file.name = 'Tablet Show';
            await app._openProjectData(file, { source: 'file' });
        }""")
        second.wait_for_function("() => window.app.project.name === 'Tablet Show'", timeout=10000)
        first.reload(wait_until='domcontentloaded')
        _loaded(first)
        _settle(first)
        assert not _start_up(first)
        assert first.evaluate("() => window.app.project.name") == 'Tablet Show'
        assert problems == [] and more == [], problems + more
    finally:
        first_ctx.close()
        second_ctx.close()


def test_file_new_on_a_joined_page_still_opens_the_picker(e2e_server, pw_browser):
    """File > New on a joined page: its picker over the new stand-in, and
    every other page asks over that stand-in too (2026-11-17), until the
    pick; then a reload has no start page."""
    _fresh_launch(e2e_server)
    first_ctx = _context(pw_browser, BOTH)
    second_ctx = _context(pw_browser, BOTH)
    try:
        first, problems = _open(first_ctx, e2e_server)
        _wait_start(first)
        # the launch answered first (its X: an empty project, nothing to
        # save), so the second page joins it with no start page
        first.locator('#start-page-close').click()
        first.wait_for_function("() => window.app.project.layers.length === 0", timeout=10000)
        second, more = _open(second_ctx, e2e_server)
        _settle(second)
        assert not _start_up(second) and not _picker_up(second)
        second.locator('#menu-bar .menu-item[data-menu="file"]').click()
        second.wait_for_timeout(150)
        second.locator('#menu-file .menu-option[data-action="new"]').click()
        second.wait_for_function("() => document.getElementById('preset-picker-modal').style.display === 'block'"
                                 " && window.app._pickerMode === 'startup'", timeout=10000)
        assert not _start_up(second)
        # the new project's stand-in on the first page: it asks
        _wait_start(first)
        assert first.evaluate("() => window.app.project.layers.length") == 1
        # the second page's pick answers it on the first page too
        second.wait_for_selector('#panel-catalog-list .panel-catalog-row', timeout=15000)
        second.locator('#panel-catalog-list .panel-catalog-row').first.click()
        second.locator('#preset-picker-add').click()
        second.wait_for_function("() => window.app.project.layers.length === 1"
                                 " && !!window.app.project.layers[0].panelModelName", timeout=15000)
        _wait_no_start(first)
        first.wait_for_function("() => !!(window.app.project.layers[0] || {}).panelModelName", timeout=10000)
        # a real project: the first page's reload has no start page
        first.reload(wait_until='domcontentloaded')
        _loaded(first)
        _settle(first)
        assert not _start_up(first)
        assert problems == [] and more == [], problems + more
    finally:
        first_ctx.close()
        second_ctx.close()


def test_file_new_on_the_launch_page_still_opens_the_picker(e2e_server, pw_browser):
    _fresh_launch(e2e_server)
    context = _context(pw_browser, BOTH)
    try:
        pg, problems = _open(context, e2e_server)
        _wait_start(pg)
        pg.locator('#start-page-close').click()
        pg.wait_for_function("() => window.app.project.layers.length === 0", timeout=10000)
        pg.locator('#menu-bar .menu-item[data-menu="file"]').click()
        pg.wait_for_timeout(150)
        pg.locator('#menu-file .menu-option[data-action="new"]').click()
        pg.wait_for_function("() => document.getElementById('preset-picker-modal').style.display === 'block'"
                             " && window.app._pickerMode === 'startup'", timeout=10000)
        assert problems == [], problems
    finally:
        context.close()


def test_a_launch_page_closed_with_its_start_page_up_hands_it_to_the_next(e2e_server, pw_browser, monkeypatch):
    """The only page closed before anyone chose, the app's window opened
    again: the start page is still to come, for the next page on the host
    once the closed one's socket is gone."""
    monkeypatch.setattr(routes_project, 'LAUNCH_GONE_SECONDS', 0.5)
    _fresh_launch(e2e_server)
    context = _context(pw_browser, START_PAGE)
    try:
        first, problems = _open(context, e2e_server)
        _wait_start(first)
        first.close()
        page = context.new_page()
        problems2 = _watch(page)
        # the socket's goodbye and the grace both pass
        page.wait_for_timeout(1500)
        page.goto(e2e_server, wait_until='domcontentloaded')
        _loaded(page)
        _wait_start(page)
        assert _layers(page) == ['Screen1']
        assert problems == [] and problems2 == [], problems + problems2
    finally:
        context.close()


def test_no_first_run_guide_on_a_joining_page(e2e_server, pw_browser):
    """A tablet that never ran the app joins: no guide, its first run is
    left to come, and Help still offers the guide."""
    _fresh_launch(e2e_server)
    host_ctx = _context(pw_browser, REAL + QUIET)
    tablet_ctx = _context(pw_browser, REAL)
    try:
        host, problems = _open(host_ctx, e2e_server)
        _wait_start(host, 20000)
        tablet, more = _open(tablet_ctx, e2e_server)
        tablet.wait_for_function("() => window.QuickStart && !window.QuickStart.autoPending()", timeout=20000)
        tablet.wait_for_timeout(1500)
        assert not _guide_visible(tablet)
        # over the stand-in it asks, as every page does (2026-11-17)
        _wait_start(tablet)
        assert tablet.evaluate("(k) => localStorage.getItem(k)", FIRST_RUN_KEY) == '0'
        assert tablet.locator('#menu-help .menu-option[data-action="quick-start"]').count() == 1
        assert problems == [] and more == [], problems + more
    finally:
        host_ctx.close()
        tablet_ctx.close()


def test_a_tablet_at_the_computer_s_address_joins_live(e2e_server, pw_browser, monkeypatch):
    """A page from another machine (the address check says so, as it does
    for a tablet at the computer's IP) joins, even as the first page of
    the run, and leaves the launch to the host: the host's own first page
    still gets the start page, and the tablet's reload still joins. Over
    the stand-in the tablet asks too (2026-11-17), and its answer is the
    answer for every page."""
    import routes_dialog
    _fresh_launch(e2e_server)
    tablet_ctx = _context(pw_browser, BOTH)
    host_ctx = _context(pw_browser, BOTH)
    try:
        monkeypatch.setattr(routes_dialog, '_is_same_machine', lambda addr: False)
        claims = []
        tablet = tablet_ctx.new_page()
        problems = _watch(tablet)
        tablet.on('response', lambda r: claims.append(r.json()) if r.url.endswith('/api/launch/claim') else None)
        tablet.goto(e2e_server, wait_until='domcontentloaded')
        _loaded(tablet)
        _settle(tablet)
        assert _role(tablet) == 'join'
        assert claims == [{'startPage': False, 'why': 'remote'}], claims
        # over the stand-in it asks all the same (owner, 2026-11-17)
        _wait_start(tablet)
        assert not _picker_up(tablet)
        assert _layers(tablet) == [l['name'] for l in _server_project(e2e_server)['layers']] == ['Screen1']
        tablet.reload(wait_until='domcontentloaded')
        _loaded(tablet)
        _wait_start(tablet)
        assert claims[-1] == {'startPage': False, 'why': 'remote'}, claims
        monkeypatch.undo()
        host, more = _open(host_ctx, e2e_server)
        _wait_start(host)
        assert _role(host) == 'launch'
        # the tablet answers: its pick closes the host's start page
        _pick_from_start_page(tablet)
        _wait_no_start(host)
        host.wait_for_function("() => window.app.project.layers.length === 1"
                               " && !!window.app.project.layers[0].panelModelName", timeout=10000)
        # a real project: the tablet's reload joins it live
        tablet.reload(wait_until='domcontentloaded')
        _loaded(tablet)
        _settle(tablet)
        assert not _start_up(tablet) and not _picker_up(tablet)
        assert problems == [] and more == [], problems + more
    finally:
        tablet_ctx.close()
        host_ctx.close()


def test_no_shortcut_reaches_the_stand_in_from_behind_the_start_page(e2e_server, pw_browser):
    """Delete, a paste, a duplicate, a nudge or an undo pressed while the
    start page (or the startup picker) is up never touch the stand-in: it
    stays the one untouched startup screen, on the page and the server."""
    _fresh_launch(e2e_server)
    context = _context(pw_browser, BOTH)
    try:
        pg, problems = _open(context, e2e_server)
        _wait_start(pg)
        pg.evaluate("() => { const app = window.app; app.selectLayer(app.project.layers[0]); app.copyLayer(); }")
        before = _server_project(e2e_server)['layers']

        def untouched():
            pg.wait_for_timeout(800)
            assert _layers(pg) == ['Screen1']
            srv = _server_project(e2e_server)
            assert srv['is_pristine'] is True, srv['is_pristine']
            got = [(l['id'], l['offset_x'], l['offset_y']) for l in srv['layers']]
            assert got == [(l['id'], l['offset_x'], l['offset_y']) for l in before], got

        for key in ('Delete', 'Control+v', 'Control+d', 'ArrowRight', 'Control+z'):
            pg.keyboard.press(key)
        untouched()
        assert _start_up(pg)
        # the startup picker the same way
        pg.locator('#start-page-new').click()
        pg.wait_for_function("() => document.getElementById('preset-picker-modal').style.display === 'block'")
        pg.locator('#preset-picker-title').click()
        for key in ('Delete', 'Control+v', 'ArrowRight'):
            pg.keyboard.press(key)
        untouched()
        assert _picker_up(pg)
        assert problems == [], problems
    finally:
        context.close()


def test_save_and_every_export_do_nothing_behind_the_start_page(e2e_server, pw_browser):
    """Owner, 2026-11-17: while the start page or the startup picker stands
    over the stand-in, Save and every Export (the shortcuts, the File menu's
    items, the Export button) do nothing; Open (Ctrl+O) still opens, as
    opening a show answers the question."""
    _fresh_launch(e2e_server)
    context = _context(pw_browser, BOTH)
    try:
        pg, problems = _open(context, e2e_server)
        _wait_start(pg)
        # counted on the page: a save's file write and an open's dialog
        pg.evaluate("""() => { const app = window.app; window.__files = {save: 0, open: 0};
            app.saveBlobWithPicker = () => { window.__files.save += 1; return Promise.resolve({saved: false}); };
            app.loadProjectFromFile = () => { window.__files.open += 1; return Promise.resolve(false); }; }""")
        nothing_opened = """() => ['export-modal', 'pull-sheet-modal', 'cable-labels-modal'].every(id => {
            const m = document.getElementById(id); return !m || m.style.display === 'none' || m.style.display === ''; })"""

        def held(where):
            for key in ('Control+s', 'Alt+s', 'Control+Alt+s'):
                pg.keyboard.press(key)
            pg.evaluate("""() => { const app = window.app;
                ['save', 'export-png', 'export-psd', 'export-svg', 'export-pdf', 'export-resolume-xml',
                 'export-obj', 'export-3d-png', 'pull-sheet', 'export-pull-sheet', 'cable-labels',
                 'export-binder']
                    .forEach(a => app.handleMenuAction(a));
                app.openScreenBinderExport(app.project.layers[0]);
                document.getElementById('btn-export').click(); }""")
            pg.wait_for_timeout(600)
            assert pg.evaluate(nothing_opened), where
            assert pg.evaluate("() => window.__files.save") == 0, where
            srv = _server_project(e2e_server)
            assert srv['is_pristine'] is True and [l['name'] for l in srv['layers']] == ['Screen1'], where

        held('start page')
        assert _start_up(pg)
        pg.locator('#start-page-new').click()
        pg.wait_for_function("() => document.getElementById('preset-picker-modal').style.display === 'block'")
        pg.locator('#preset-picker-title').click()
        held('startup picker')
        assert _picker_up(pg)
        # Open still opens
        pg.keyboard.press('Control+o')
        pg.wait_for_function("() => window.__files.open === 1", timeout=5000)
        # and with the question answered, Save and Export work again
        pg.wait_for_selector('#panel-catalog-list .panel-catalog-row', timeout=15000)
        pg.locator('#panel-catalog-list .panel-catalog-row').first.click()
        pg.locator('#preset-picker-add').click()
        pg.wait_for_function("() => !window.app.startupQuestionOpen() && window.app.project.layers.length === 1"
                             " && !!window.app.project.layers[0].panelModelName", timeout=15000)
        pg.keyboard.press('Control+s')
        pg.wait_for_function("() => window.__files.save === 1", timeout=5000)
        pg.evaluate("() => window.app.handleMenuAction('export-png')")
        pg.wait_for_function("() => document.getElementById('export-modal').style.display === 'block'")
        assert problems == [], problems
    finally:
        context.close()


def _choose_on_start_page(pg, row):
    """New project, then the panel library's row `row` (not yet used)."""
    pg.locator('#start-page-new').click()
    pg.wait_for_function("() => document.getElementById('preset-picker-modal').style.display === 'block'")
    pg.wait_for_selector('#panel-catalog-list .panel-catalog-row', timeout=15000)
    pg.locator('#panel-catalog-list .panel-catalog-row').nth(row).click()


def _wait_held(pg, held):
    for _ in range(100):
        if held:
            return
        pg.wait_for_timeout(100)
    assert held, 'the request never went'


@pytest.mark.parametrize('first_answer', ['pick', 'close'])
def test_two_pages_answering_at_the_same_moment_the_second_is_let_go(e2e_server, pw_browser, first_answer):
    """Owner, 2026-11-17: two pages answer the start page at the same
    moment. The second page's take of the stand-in is held in its browser
    until the first page's answer has taken the stand-in on the server (the
    first page's own new screen is held in turn), so it reaches the server
    after the first was taken and before the page heard of it. It is
    refused: the page drops its pick, writes nothing more, says so in a
    short toast and shows the project the first answer made. One project,
    one answer."""
    _fresh_launch(e2e_server)
    first_ctx = _context(pw_browser, BOTH)
    second_ctx = _context(pw_browser, BOTH)
    try:
        first, problems = _open(first_ctx, e2e_server)
        _wait_start(first)
        second, more = _open(second_ctx, e2e_server)
        _wait_start(second)
        stand_in = _server_project(e2e_server)['layers'][0]['id']
        held_delete, held_add, second_writes, answers = [], [], [], []

        def hold_take(route):
            if route.request.method == 'DELETE':
                held_delete.append(route)
            else:
                route.continue_()

        second.route('**/api/layer/**', hold_take)
        second.on('request', lambda r: second_writes.append(r.method + ' ' + r.url)
                  if r.method in ('POST', 'PUT', 'DELETE') and '/api/layer' in r.url else None)
        second.on('response', lambda r: answers.append(r.status)
                  if r.request.method == 'DELETE' and '/api/layer/' in r.url else None)
        # the second page answers with a pick of its own, held on its way
        _choose_on_start_page(second, 1)
        second.locator('#preset-picker-add').click()
        _wait_held(second, held_delete)
        # the first page answers too, and its answer takes the stand-in;
        # its new screen waits until the second page has had its answer
        first.route('**/api/layer/add', lambda route: held_add.append(route))
        if first_answer == 'pick':
            _choose_on_start_page(first, 0)
            first.locator('#preset-picker-add').click()
            _wait_held(first, held_add)
        else:
            first.locator('#start-page-close').click()
        first.wait_for_function("() => window.app.project.layers.length === 0", timeout=10000)
        assert _server_project(e2e_server)['layers'] == []
        # now the second page's take reaches the server: refused
        held_delete[0].continue_()
        second.wait_for_function("() => [...document.querySelectorAll('#app-toast-host *')].some(e =>"
                                 " e.textContent.trim() === 'The project was just started on another device.')",
                                 timeout=10000)
        assert answers == [409], answers
        if first_answer == 'pick':
            held_add[0].continue_()
            first.wait_for_function("() => window.app.project.layers.length === 1"
                                    " && !!window.app.project.layers[0].panelModelName", timeout=15000)
        second.wait_for_timeout(1500)
        srv = _server_project(e2e_server)
        want = 1 if first_answer == 'pick' else 0
        assert len(srv['layers']) == want, [l['name'] for l in srv['layers']]
        assert all(l['id'] != stand_in for l in srv['layers'])
        for pg in (first, second):
            pg.wait_for_function("(n) => window.app.project.layers.length === n", arg=want, timeout=10000)
            assert not _start_up(pg) and not _picker_up(pg)
        if first_answer == 'pick':
            names = [pg.evaluate("() => window.app.project.layers[0].panelModelName") for pg in (first, second)]
            assert names[0] and names[0] == names[1] == srv['layers'][0].get('panelModelName'), names
        # the second page wrote nothing but its refused take
        assert [w.split(' ')[0] for w in second_writes] == ['DELETE'], second_writes
        # the refusal is the one 4xx, and only on the second page
        assert problems == [], problems
        assert [m for m in more if not m.startswith('409 ')] == [], more
        assert len([m for m in more if m.startswith('409 ')]) == 1, more
    finally:
        first_ctx.close()
        second_ctx.close()


def test_the_server_lets_only_one_take_of_the_stand_in_through(client):
    """The take is one step under a lock: of many pages taking the same
    stand-in at once, one gets it and the rest are told it is gone."""
    import app as app_module
    for _ in range(5):
        new_server_run()
        client.post('/api/project/new')
        stand_in = client.get('/api/project').get_json()['layers'][0]['id']
        codes = []
        gate = threading.Barrier(8)

        def take():
            with app_module.app.test_client() as c:
                gate.wait()
                codes.append(c.delete(f'/api/layer/{stand_in}?keep_pristine=1&startup=1').status_code)

        threads = [threading.Thread(target=take) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(20)
        assert sorted(codes) == [200] + [409] * 7, codes
        srv = client.get('/api/project').get_json()
        assert srv['layers'] == [] and srv['is_pristine'] is True
    # a project that moved on is no stand-in: a screen beside it, or a
    # project worked on (not pristine), refuses the take and keeps it all
    client.post('/api/project/new')
    stand_in = client.get('/api/project').get_json()['layers'][0]['id']
    client.post('/api/layer/add', json={'name': 'Picked', 'columns': 2, 'rows': 2,
                                        'cabinet_width': 128, 'cabinet_height': 128})
    res = client.delete(f'/api/layer/{stand_in}?keep_pristine=1&startup=1')
    assert res.status_code == 409 and res.get_json()['startupTaken'] is True
    assert len(client.get('/api/project').get_json()['layers']) == 2
    client.post('/api/project/new')
    proj = client.get('/api/project').get_json()
    client.post('/api/project', json={'name': 'Worked On'})
    res = client.delete(f"/api/layer/{proj['layers'][0]['id']}?keep_pristine=1&startup=1")
    assert res.status_code == 409
    assert len(client.get('/api/project').get_json()['layers']) == 1


# ── a guide in one tab, the show joined in another ────────────────────────

STASH_KEY = 'lrd_tour_saved_world'


def _seed_person_s_show(url):
    """The person's own show: one wall the guide's demo does not have."""
    _post(url, '/api/project/new')
    proj = _server_project(url)
    _post(url, '/api/layer/add', {'name': 'MY WALL', 'columns': 3, 'rows': 2,
                                   'cabinet_width': 128, 'cabinet_height': 128})
    for layer in proj['layers']:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        req = urllib.request.Request(f"{url}/api/layer/{layer['id']}", method='DELETE')
        with opener.open(req, timeout=10) as reply:
            assert reply.status == 200
    names = [l['name'] for l in _server_project(url)['layers']]
    assert names == ['MY WALL'], names


def _server_layer_names(url):
    return [l['name'] for l in _server_project(url)['layers']]


def _wait_server(url, want, timeout=20.0, pg=None):
    """`pg`: the page whose requests the wait is for. It waits through the
    page, not a plain sleep: a test asleep in Python stops reading the
    browser's events (each page's console and responses), and once enough
    are queued the page's own requests stop going out with them (measured
    2026-11-10: the other tab's PUT of the person's Preferences sat unsent
    for the whole wait, and went at once when the page was waited on)."""
    import time
    deadline = time.time() + timeout
    names = None
    while time.time() < deadline:
        names = _server_layer_names(url)
        if want(names):
            return names
        if pg is not None:
            pg.wait_for_timeout(200)
        else:
            wait_live(0.2)
    raise AssertionError(f'the server project never got there: {names}')


def _start_guide(pg, url):
    """The guide up on its demo show, its stash written. On a slow run it
    says where it stood."""
    import time
    pg.evaluate("() => { window.QuickStart.setSpeed(4); window.QuickStart.start(); }")
    deadline = time.time() + 30
    st = None
    while time.time() < deadline:
        st = pg.evaluate("""() => { const q = window.QuickStart.state();
            return { visible: q.visible, running: q.running, index: q.index, phase: q.phase,
                     stash: !!localStorage.getItem('lrd_tour_saved_world'),
                     layers: window.app.project.layers.map(l => l.name) }; }""")
        if st['visible'] and st['stash'] and 'DEMO WALL' in st['layers']:
            break
        wait_live(0.25)
    else:
        raise AssertionError(f'the guide did not come up: {st}')
    _wait_server(url, lambda n: 'DEMO WALL' in n and 'MY WALL' not in n)


def test_a_tab_opened_during_a_guide_leaves_the_guide_s_show_alone(e2e_server, pw_browser):
    """The guide in the first tab runs on its demo show; a second tab of
    the same browser finds the guide's stash of the person's project and
    must not put it back mid-guide. The guide's own end puts it back, and
    the second tab follows."""
    _seed_person_s_show(e2e_server)
    context = _context(pw_browser, QUIET)
    try:
        first, problems = _open(context, e2e_server)
        _start_guide(first, e2e_server)
        second, more = _open(context, e2e_server)
        _settle(second)
        second.wait_for_timeout(2000)
        assert 'DEMO WALL' in _server_layer_names(e2e_server)
        assert 'MY WALL' not in _server_layer_names(e2e_server)
        assert first.evaluate("() => window.QuickStart.state().visible")
        assert second.evaluate("(k) => !!localStorage.getItem(k)", STASH_KEY)
        assert 'DEMO WALL' in _layers(second)
        # a guide started in the second tab now would stash the demo as
        # the person's world: it says why and does not start
        second.evaluate("() => window.QuickStart.start()")
        second.wait_for_timeout(500)
        assert not second.evaluate("() => window.QuickStart.state().visible")
        assert 'DEMO WALL' in _server_layer_names(e2e_server)
        # the guide ends where it runs: the person's project comes back
        first.evaluate("() => window.QuickStart.end()")
        _wait_server(e2e_server, lambda n: n == ['MY WALL'])
        first.wait_for_function("(k) => !localStorage.getItem(k)", arg=STASH_KEY, timeout=10000)
        # the second tab never puts anything back on its own later, and
        # its reload opens on the person's project
        second.wait_for_timeout(2500)
        assert _server_layer_names(e2e_server) == ['MY WALL']
        second.reload(wait_until='domcontentloaded')
        _loaded(second)
        _settle(second)
        assert _layers(second) == ['MY WALL']
        assert _server_layer_names(e2e_server) == ['MY WALL']
        assert problems == [] and more == [], problems + more
    finally:
        context.close()


def test_a_guide_s_tab_closed_mid_guide_hands_the_project_back_through_the_other_tab(e2e_server, pw_browser):
    """The guide's tab goes before its guide ends: the tab still open puts
    the person's project back, once the closed tab has had the moment its
    own reload would take."""
    _seed_person_s_show(e2e_server)
    context = _context(pw_browser, QUIET)
    try:
        first, problems = _open(context, e2e_server)
        _start_guide(first, e2e_server)
        second, more = _open(context, e2e_server)
        _settle(second)
        assert 'DEMO WALL' in _server_layer_names(e2e_server)
        first.close()
        _wait_server(e2e_server, lambda n: n == ['MY WALL'], timeout=20.0, pg=second)
        second.wait_for_function("(k) => !localStorage.getItem(k)", arg=STASH_KEY, timeout=10000)
        # the page that put it back has it
        second.wait_for_function("() => window.app.project.layers.map(l => l.name).join() === 'MY WALL'",
                                 timeout=10000)
        assert more == [], more
    finally:
        context.close()

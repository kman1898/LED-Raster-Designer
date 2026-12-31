"""Shared pytest fixtures for LED Raster Designer tests."""

import json
import sys
import os
import pytest

# The suite runs on the Python CI and the release builds use (3.11). The
# macOS system python3 (3.9, an older Playwright) gave false results: two
# tray failures it produced cost hours (2026-10-19), and an old click pulled
# colorama into the notices check (2026-10-16). Any other interpreter stops
# here rather than producing a result that does not count.
MIN_PYTHON = (3, 11)
if sys.version_info[:2] < MIN_PYTHON:
    raise SystemExit(
        f"Tests need Python {MIN_PYTHON[0]}.{MIN_PYTHON[1]}+, this is "
        f"{sys.version.split()[0]} at {sys.executable}. Run them with "
        f"~/.venvs/led-raster-designer/bin/python -m pytest ...")

# Add src/ to path so we can import app
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

# A module run on its own under node: the texts' own script first, as every
# page of the app has it (static/js/i18n.js).
NODE = ['node', '-r', os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'src', 'static', 'js', 'i18n.js'))]


# ── Private show fixtures ────────────────────────────────────────────────
# Frozen saves of real client shows. They are client data: they live in
# tests/fixtures-local/, which .gitignore keeps out of the repo
# (test_private_fixtures_stay_private.py fails if one is ever tracked), so
# CI never has them and every test that needs one SKIPS there. This is the
# one place that says where they are: LRD_PRIVATE_FIXTURES moves the whole
# folder, and each test's own env var (LRD_PULL_SMOKE_JSON, ...) still
# overrides its one file.
TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
PRIVATE_FIXTURES = os.environ.get('LRD_PRIVATE_FIXTURES') or os.path.join(TESTS_DIR, 'fixtures-local')


def private_fixture(name, env=None):
    """The path of private fixture NAME: $ENV when that is set, else NAME in
    PRIVATE_FIXTURES. The file may not exist - pair it with
    private_fixture_missing() for the skip reason."""
    if env and os.environ.get(env):
        return os.environ[env]
    return os.path.join(PRIVATE_FIXTURES, name)


def private_fixture_missing(*paths):
    """The skip reason naming the first of PATHS that is absent, or None
    when every one is there."""
    for path in paths:
        if not os.path.exists(path):
            shown = os.path.relpath(path, os.path.dirname(TESTS_DIR)) \
                if os.path.abspath(path).startswith(TESTS_DIR + os.sep) else path
            return (f'private show fixture {shown} not present '
                    '(client data, never committed; CI skips)')
    return None


# ── Named layouts never touch a real file ───────────────────────────────
# routes_layouts keeps the named panel layouts in one JSON file beside the
# presets folder; every test session gets a scratch one instead, so a run
# never reads or rewrites a person's saved layouts.

@pytest.fixture(scope="session", autouse=True)
def _scratch_layouts_file(tmp_path_factory):
    import routes_layouts
    routes_layouts.LAYOUTS_FILE = str(tmp_path_factory.mktemp('layouts') / 'layouts.json')
    yield routes_layouts.LAYOUTS_FILE


# Saved distro presets live in one JSON file beside the presets folder too
# (routes_distro_presets); every session gets a scratch one.

@pytest.fixture(scope="session", autouse=True)
def _scratch_distro_presets_file(tmp_path_factory):
    import routes_distro_presets
    routes_distro_presets.DISTRO_PRESETS_FILE = str(
        tmp_path_factory.mktemp('distro_presets') / 'distro_presets.json')
    yield routes_distro_presets.DISTRO_PRESETS_FILE


# Saved cable stock presets the same way (routes_cable_stock).

@pytest.fixture(scope="session", autouse=True)
def _scratch_cable_stock_presets_file(tmp_path_factory):
    import routes_cable_stock
    routes_cable_stock.CABLE_STOCK_PRESETS_FILE = str(
        tmp_path_factory.mktemp('cable_stock_presets') / 'cable_stock_presets.json')
    yield routes_cable_stock.CABLE_STOCK_PRESETS_FILE


# Where each show was last exported to outlives the app (show_file.py): the
# same, never the computer's own.

@pytest.fixture(scope="session", autouse=True)
def _scratch_show_spots_file(tmp_path_factory):
    import show_file
    show_file.SPOTS_FILE = str(tmp_path_factory.mktemp('show_spots') / 'show_spots.json')
    yield show_file.SPOTS_FILE


# The assistant's key and on/off setting live beside the launcher's settings
# (assistant_link.py): the same, never the person's own.

@pytest.fixture(scope="session", autouse=True)
def _scratch_assistant_file(tmp_path_factory):
    import assistant_link
    assistant_link.FILE = str(tmp_path_factory.mktemp('assistant') / 'assistant.json')
    yield assistant_link.FILE


# No test ever opens a real Save or folder dialog on the desktop. The server
# runs in the test process, so an export a test did not stub reached
# PowerShell / osascript and put a dialog in front of whoever was at the
# machine (2026-10-30). A dialog helper about to really run answers
# "unavailable" - the app's own fallback, a browser download. A test that
# wants another answer patches _run_dialog_command or the dialog choosers
# (test_native_dialogs), or fakes subprocess.run (test_native_dialog_contract),
# and those still go through.

@pytest.fixture(scope="session", autouse=True)
def _no_os_dialogs():
    import subprocess
    import routes_dialog
    real_run_dialog = routes_dialog._run_dialog_command
    real_subprocess_run = subprocess.run

    def guarded(cmd, what='dialog'):
        binary = os.path.basename(str((cmd or [''])[0])).lower()
        if (binary in ('powershell', 'powershell.exe', 'osascript', 'zenity')
                and subprocess.run is real_subprocess_run):
            return None, 'unavailable'
        return real_run_dialog(cmd, what)

    routes_dialog._run_dialog_command = guarded
    yield
    routes_dialog._run_dialog_command = real_run_dialog


# ── Waiting for the page to settle ───────────────────────────────────────
# A fixed sleep and then a read is a guess about how fast the machine is.
# On a busy Windows box the dock's fold transition and the next animation
# frame landed after the sleep (a focus that comes in a requestAnimationFrame
# arrived 556 ms after the click, not the usual 20 ms), the read saw the old
# state, and a test that failed half-way left the dock folded for every test
# after it in that worker.

def open_app(page, url=None, timeout_ms=60000, socket=True):
    """Load the app (reload it, with no url) and wait for the real ready
    signal: window.app is the app (every ESM mixin installed), its first
    project load is done, and (unless SOCKET is False) its socket's first
    copy of the show is in.

    The socket's first copy comes on its own after the load. Taken before
    a test's own reset it is dropped as the show the load read; taken
    after, it differs, and the page reads the show again and puts it in
    place (app-core _catchUpFirstConnect) - over what the test had just
    set up. The fixed sleeps this replaced covered that by luck; this
    waits for it, and for that read when there is one. SOCKET=False is
    for a page whose socket a test holds on purpose.

    A fixed sleep after goto() was the old wait. Two things it missed:
    the first load can land after it (2 of 60 loads under a CPU burner
    were not done 2 s after DOMContentLoaded), and a page whose module
    graph failed - one app-*.js that did not arrive - never builds an app
    at all, so window.app stays the <div id="app"> element and the next
    read said only "app.dedupeProjectLayers is not a function", once per
    test of the module. The modules run before DOMContentLoaded, so a page
    with no app by then never gets one: that stops here, naming what
    failed to load."""
    trouble = []
    on_failed = lambda r: trouble.append(f'{r.url} failed: {r.failure}')
    on_resp = lambda r: r.status >= 400 and trouble.append(f'{r.url} answered {r.status}')
    on_error = lambda e: trouble.append(f'page error: {e}')
    page.on('requestfailed', on_failed)
    page.on('response', on_resp)
    page.on('pageerror', on_error)
    try:
        if url is None:
            page.reload(wait_until='domcontentloaded', timeout=timeout_ms)
        else:
            page.goto(url, wait_until='domcontentloaded', timeout=timeout_ms)
        built = page.evaluate(
            "() => !!(window.app && typeof window.app.dedupeProjectLayers === 'function')")
        assert built, ('the app never started (its modules run before DOMContentLoaded, '
                       'so window.app is still the <div id="app">): ' + '; '.join(trouble or ['nothing reported']))
        page.wait_for_function("() => window.app._initialLoadComplete === true", timeout=timeout_ms)
        if socket:
            page.wait_for_function(SOCKET_JOINED_JS, timeout=timeout_ms)
    finally:
        page.remove_listener('requestfailed', on_failed)
        page.remove_listener('response', on_resp)
        page.remove_listener('pageerror', on_error)


# The socket is up, its first copy of the show is in, and the read again
# that copy can start (when it differs from the load's) is done.
SOCKET_JOINED_JS = """() => window.app._socketConnects >= 1
    && window.app._firstProjectDataSeen === true
    && !window.app._firstConnectCatchUp"""


# ── A test that puts a whole show in place ───────────────────────────────
# A test's reset that puts a new show on the server (PUT or POST
# /api/project, POST /api/project/new) and into app.project does it behind
# the app's back. A save from the test before can be answered but not yet
# echoed: its echo, still on the socket, then lands on the new show's
# screen with the same id, as the page's newest save of it (CI, 2026-12-01:
# a grid's screens 2 and 3 came back as the last test's M2 and M3). And a
# save not yet answered can land on the server after the new show.
#
# Every replace the app makes itself - undo, redo, Open, New, a guide's
# end - first waits for its saves (app-core _layerSavesSettled) and then
# notes the replace (_noteShowReplaced), so those echoes are dropped. A
# test's reset does the same through replaces_show. A reset kept as a
# method of a helper object a test puts on the page (window.__x = { async
# reset() { ... } }) makes the same calls itself, right before the show
# goes in.
#
# The page's distro and box-power writes (POST /api/project, queued on
# app._distroPushQueue) are not among the saves _layerSavesSettled waits
# for, so the reset waits for that queue too. Left out, the last test's
# preset applied to distro d1 landed after the new show and put its d1
# back over the new one (test_distro_rulings_1018, 2026-12-01).

# A page kept busy for long (a whole binder drawn, on a slow runner) can
# lose its socket. The copy of the show its reconnect brings has the page
# read the show again, over whatever a test set on the page by hand since
# (CI, 2026-12-23), so a reset waits for the socket and for that read. A
# page whose socket a test took down on purpose (io disconnected by hand
# never comes back by itself: socket.active is false) is not waited for.
SOCKET_BACK_JS = """async (a) => {
    const s = a.socket;
    if (!s || !a._socketConnects) return;
    for (let i = 0; i < 200; i++) {
        if (!(s.active && !s.connected) && !a._resyncWanted && !a._liveReread) return;
        await new Promise(r => setTimeout(r, 50));
    }
}"""


def replaces_show(js):
    """JS, a function given to page.evaluate that puts a whole show in
    place, made to wait for the page's saves and note the replace first.
    It takes the same argument and returns what JS returns. A page that is
    not the app (no window.app) runs JS as it is."""
    return ("async (arg) => {\n"
            "    const a = window.app;\n"
            "    if (a && typeof a._layerSavesSettled === 'function') {\n"
            "        await (" + SOCKET_BACK_JS + ")(a);\n"
            "        await a._layerSavesSettled();\n"
            "        await a._distroPushQueue;\n"
            "        a._noteShowReplaced();\n"
            "    }\n"
            "    return await (\n" + js.strip().rstrip(';') + "\n)(arg);\n"
            "}")


def settled(page, read, ok, timeout_ms=5000):
    """read() until ok(value) holds or TIMEOUT_MS passes; return the last
    value, so the caller's own assert still says what was wrong."""
    value = read()
    waited = 0
    while not ok(value) and waited < timeout_ms:
        page.wait_for_timeout(50)
        waited += 50
        value = read()
    return value


# ── The server's own errors in a failing test's report ────────────────────
#
# The test server runs in this process, and an exception in a route ends
# as a bare 500 in the request log: the traceback goes to the app's log
# file, which a CI runner throws away. (1.7.0 CI: a test failed on a 500
# from /api/port-assignments/remap that no run on the PC ever reproduced,
# with nothing to say why.) So every unhandled_exception the server logs
# during a test is kept, and a failing test's report carries them.
_SERVER_ERRORS = []
# The page's own log (POST /api/log: save_state, undo, history_reset and
# the rest) goes to the same thrown-away file, and it is what says what the
# page did between two requests. A failing test's report carries the last
# of it too. (1.7.0 CI: Delete then undo left two screens at one, once, on
# a runner, with no request after the delete to say why.)
_CLIENT_EVENTS = []
_CLIENT_EVENTS_KEPT = 80


def _capture_server_errors(app_module):
    real = app_module.log_event
    if getattr(real, '_keeps_server_errors', False):
        return

    def log_event(action, details=None, *args, **kwargs):
        if action == 'unhandled_exception':
            _SERVER_ERRORS.append(details)
        return real(action, details, *args, **kwargs)

    log_event._keeps_server_errors = True
    app_module.log_event = log_event

    import routes_logs
    real_route = routes_logs.log_event

    def client_log_event(action, details=None, *args, **kwargs):
        if kwargs.get('source') == 'client':
            try:
                text = json.dumps(details, default=str)
            except (TypeError, ValueError):
                text = repr(details)
            _CLIENT_EVENTS.append(f"{action} {text[:400]}")
            del _CLIENT_EVENTS[:-_CLIENT_EVENTS_KEPT]
        return real_route(action, details, *args, **kwargs)

    routes_logs.log_event = client_log_event


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    if call.when == 'setup':
        _SERVER_ERRORS.clear()
        _CLIENT_EVENTS.clear()
    outcome = yield
    report = outcome.get_result()
    if report.failed and _CLIENT_EVENTS:
        report.sections.append(('page log during this test (last %d)' % len(_CLIENT_EVENTS),
                                '\n'.join(_CLIENT_EVENTS)))
    if report.failed and _SERVER_ERRORS:
        lines = []
        for d in _SERVER_ERRORS:
            d = d or {}
            lines.append(f"{d.get('method')} {d.get('path')}: {d.get('type')}: {d.get('error')}")
            lines.append(d.get('traceback') or '')
        report.sections.append(('server errors during this test', '\n'.join(lines)))


def pytest_collection_modifyitems(config, items):
    """LRD_CI_SHARD="k/n" keeps only the modules of shard k (ci_shard.py);
    CI's browser job runs the shards as parallel jobs. The kept modules
    run heaviest first. Unset, nothing is dropped or moved.
    LRD_CI_SHARD_PLAN=path also writes the whole split there as JSON."""
    spec = os.environ.get('LRD_CI_SHARD')
    if not spec:
        return
    from ci_shard import (parse_shard, is_browser_test, load_timings,
                          module_seconds, assign_shards)
    k, n = parse_shard(spec)
    counts = {}
    for item in items:
        module = item.nodeid.split('::', 1)[0]
        tests, browser = counts.get(module, (0, 0))
        counts[module] = (tests + 1, browser + is_browser_test(item.fixturenames))
    timings = load_timings()
    weights = {m: module_seconds(m, t, b, timings) for m, (t, b) in counts.items()}
    shards = assign_shards(weights, n)
    plan_path = os.environ.get('LRD_CI_SHARD_PLAN')
    if plan_path:
        with open(plan_path, 'w', encoding='utf-8') as f:
            json.dump({'modules': {m: {'shard': shards[m], 'seconds': weights[m],
                                       'recorded': m in timings} for m in weights},
                       'stale': sorted(set(timings) - set(weights))}, f)
    keep, drop = [], []
    for item in items:
        (keep if shards[item.nodeid.split('::', 1)[0]] == k else drop).append(item)
    order = {m: i for i, m in enumerate(
        sorted(weights, key=lambda m: (-weights[m], m)))}
    keep.sort(key=lambda item: order[item.nodeid.split('::', 1)[0]])
    if drop:
        config.hook.pytest_deselected(items=drop)
    items[:] = keep


def pytest_addoption(parser):
    """Add --browser CLI option for Playwright browser tests."""
    parser.addoption(
        "--browser", action="store", default="chromium",
        help="Browser engine for E2E tests: chromium, firefox, or webkit"
    )

import app as app_module
from app import app, socketio, _build_initial_project


def new_server_run():
    """What a launch of the app finds about its start page: nobody has had
    it yet this run (routes_project.py _claim_launch). The live e2e server
    runs for the whole session, so a test that models quitting and
    launching the app again calls this between the launches."""
    import routes_project
    routes_project.reset_launch_state()


@pytest.fixture(autouse=True)
def _each_test_is_a_new_server_run():
    """The start page is once per server run (owner, 2026-11-09), and the
    e2e server is one run for the session. Every test starts as a fresh
    launch would, so a page a test opens with the launch UI asked for is
    the launch page unless the test opens another before it, and no test
    inherits an answered launch from the one before."""
    new_server_run()
    yield


@pytest.fixture()
def client():
    """Create a Flask test client with a fresh project state."""
    app.config['TESTING'] = True

    # Reset project state before each test.
    # Must set on the module directly because some endpoints reassign
    # the global (e.g. new_project, restore_project).
    # _build_initial_project() returns a v0.8-shaped dict (canvases +
    # format_version) so tests reflect real app state.
    app_module.current_project = _build_initial_project()
    app_module.next_layer_id = 1
    import show_file
    show_file.reset()
    # The page-log flood counts are module state too: a refusal counted in
    # one test is reported on the next post as a client_log_dropped line,
    # which a later test capturing the log would take for its own (CI
    # 2026-11-21, test_log_browser_name after test_foreign_pages).
    import routes_logs
    with routes_logs._flood_lock:
        routes_logs._clients.clear()

    with app.test_client() as client:
        yield client


@pytest.fixture()
def client_with_layer(client):
    """Create a test client with one default layer already added."""
    resp = client.post('/api/layer/add', json={
        'name': 'TestScreen',
        'columns': 4,
        'rows': 3,
        'cabinet_width': 128,
        'cabinet_height': 128,
    })
    assert resp.status_code == 200
    return client


UNSETTLED_UNIT = 'test-unsettled-unit'


@pytest.fixture()
def unsettled_unit(monkeypatch):
    """A unit whose sources disagree on its port count (`ports.conflict`,
    no default mode), put in the catalog for one test; returns its id.

    The HELIOS Standard 4K was the catalog's only such device until the
    owner settled it on 2026-12-19 (2025 brochure p.11: two fiber
    outputs). The rule that an unsettled count stays unknown still holds
    for the next device whose documents disagree, so the tests of that rule
    run on this stand-in: the 4K's old entry, under a test id."""
    import copy
    import processor_catalog as catalog
    cat = copy.deepcopy(catalog.load_catalog())
    cat['devices'].append({
        'id': UNSETTLED_UNIT, 'vendor': 'Megapixel',
        'name': 'Unsettled test unit', 'kind': 'processor',
        'form': 'all-in-one', 'family': 'megapixel',
        'requiresDistribution': True,
        'ports': {
            'defaultMode': None, 'conflict': True,
            'conflictReason': 'The newer documents say 2 and the older '
                              'sheet says 3.',
            'modes': [{'id': 'docs-new', 'label': 'Newer documents',
                       'count': 2},
                      {'id': 'sheet-old', 'label': 'Older sheet',
                       'count': 3}]}})
    monkeypatch.setattr(catalog, '_catalog_cache', cat)
    return UNSETTLED_UNIT


# ── Shared browser-test (Playwright) session fixtures ─────────────────────
# Both test_browser.py and test_browser_flows.py use these, so only ONE
# Playwright driver and ONE live server exist per session (two concurrent
# sync_playwright() instances in the same thread conflict).

@pytest.fixture(scope="session")
def browser_name(request):
    return request.config.getoption("--browser", default="chromium")


@pytest.fixture(scope="session")
def e2e_server():
    """Run the real app (SocketIO server) on a background thread."""
    import time
    import threading
    import app as app_module

    app_module.current_project = _build_initial_project()
    app_module.next_layer_id = 1
    app.config['TESTING'] = True
    _capture_server_errors(app_module)
    # The browser tests never reach GitHub for the panel catalog. The app
    # applies a newer catalog by itself on launch, so a live answer that
    # differed from the checkout (GitHub's cache lagging a push) "updated"
    # every page in the run. A port nothing listens on fails at once, the
    # way an offline launch does; test_panel_catalog_auto_update answers
    # the request itself, in the browser.
    import routes_panel_catalog
    routes_panel_catalog._PANEL_CATALOG_RAW_URL = 'http://127.0.0.1:9/panel_catalog.json'
    with app.test_client() as c:
        c.post('/api/layer/add', json={
            'name': 'Screen1',
            'columns': 4,
            'rows': 3,
            'cabinet_width': 128,
            'cabinet_height': 128,
        })

    # Each pytest session gets a port of its OWN, so any number of sessions
    # can run side by side and nobody has to wait for anybody.
    #
    # It used to be one fixed port, 15789, and "one pytest session at a time"
    # was the rule that kept it safe. The rule did not hold, and breaking it
    # did not FAIL: the server runs on a background thread, so a second
    # session's bind error ("Address already in use") died quietly in that
    # thread, the fixture slept a second and handed out the URL anyway, and
    # the second session's browser drove the FIRST session's server - its
    # project, its preferences. Pointed at a port something else held, eight
    # tests passed against a server that was not the app at all (2026-09-12).
    # Agents built polling loops to wait each other out, and those hung.
    #
    # So: no port named, take a free one. LRD_E2E_PORT still pins one for a
    # run that needs a known address - and if that port is taken the session
    # stops at once and says so, rather than testing whatever answers there.
    # The pages follow the yielded URL; nothing else names the number.
    import socket
    import urllib.request

    def _bindable(p):
        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            probe.bind(('127.0.0.1', p))
            return True
        except OSError:
            return False
        finally:
            probe.close()

    pinned = os.environ.get('LRD_E2E_PORT')
    if pinned:
        port = int(pinned)
        if not _bindable(port):
            pytest.exit(
                f'LRD_E2E_PORT={port} is already in use - another pytest session '
                f'or app holds it. Unset LRD_E2E_PORT to take a free port, or '
                f'pick another. Refusing to run the browser suites against a '
                f'server this session did not start.', returncode=3)
    else:
        probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        probe.bind(('127.0.0.1', 0))
        port = probe.getsockname()[1]
        probe.close()

    failures = []
    # Plain reads keep their connection open (e2e_keepalive.py): the stock
    # handler closes every one, and a page load's ~135 closed connections
    # ran a Windows machine out of local ports (2026-11-30).
    from e2e_keepalive import KeepAliveHandler

    def _serve():
        try:
            socketio.run(app, host='127.0.0.1', port=port,
                         allow_unsafe_werkzeug=True, log_output=False,
                         request_handler=KeepAliveHandler)
        except BaseException as error:          # the bind, above all
            failures.append(error)

    thread = threading.Thread(target=_serve, daemon=True)
    thread.start()

    # Up means OUR thread is serving: it answers, and the thread that owns
    # the port is still alive. A server someone else left on the port would
    # answer too, which is why answering alone is not enough - and why a
    # fixed sleep never was.
    url = f'http://127.0.0.1:{port}'
    # The probe goes straight to loopback: urlopen() on macOS asks the
    # system for its proxy settings first, and on a CI runner that lookup
    # can fail the wait while the server is up (macos-15 failed this wait on
    # every run from 2026-09-16). A cold runner under coverage also needs
    # more than 20 s. When it still fails, the message carries the last
    # error so the next log says why instead of only that it did.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.time() + 90
    last_error = None
    while True:
        if failures:
            pytest.exit(f'The e2e server could not start on port {port}: '
                        f'{failures[0]!r}', returncode=3)
        try:
            with opener.open(url + '/api/project', timeout=5) as reply:
                if reply.status == 200 and thread.is_alive() and not failures:
                    break
        except Exception as error:
            last_error = error
        if time.time() > deadline:
            pytest.exit(f'The e2e server on port {port} did not come up within '
                        f'90 seconds (thread alive: {thread.is_alive()}, last '
                        f'probe error: {last_error!r}).', returncode=3)
        time.sleep(0.1)
    yield url


# ── Inter-suite isolation guards ──────────────────────────────────────────
# The e2e server is ONE in-process Flask app shared by every browser suite in
# the session, and the Flask `client` fixture rebuilds the same module-global
# project and the server's preferences. A module that mutates either - groups,
# layers, distros, per-layer fields; or a preference like the engineer's name,
# the binder's sheet size, the logo - and does not put it back poisons every
# module after it:
# test_screen_group_totals' regression guard reads the live project and trips
# on a leftover group_id, and an emptied layer list kills it outright.
#
# A module that touches shared state opts in with a module-scoped autouse
# alias (autouse guarantees the guard is set up before the module's `page`
# fixture, so its restore runs AFTER context.close() — no in-flight browser
# write outlives it):
#
#     @pytest.fixture(scope="module", autouse=True)
#     def _guard(server_project_guard):
#         """Leave the shared server project the way this module found it."""
#
# Browser modules use server_project_guard (depends on e2e_server, so the
# snapshot is taken after the server seeds Screen1). Flask-client-only
# modules use flask_project_guard, which does not force the live server up.
# Same idea as test_authority_reconciliation's _restore_server_project, and
# stronger than an in-page restore PUT (test_power_undo_coverage), which can
# run before the page's last fire-and-forget write lands.

def _snapshot_project():
    import copy
    # server_preferences is shared state too, and leaks the same way the
    # project does: test_pull_list types an engineer into the pull-sheet
    # dialog, which is stored as a PREFERENCE rather than on the project,
    # and every binder sheet after it printed that engineer's initials in
    # its revision row and his name in the overview's contents
    # (2026-09-11). Snapshotting the project alone left that behind.
    # And the page's "unsaved" answer the server keeps beside the project
    # (routes_project.py): a module that leaves an edited show behind
    # must not hand the next one a page that reads unsaved.
    import routes_project
    return (copy.deepcopy(app_module.current_project),
            app_module.next_layer_id,
            copy.deepcopy(getattr(app_module, 'server_preferences', None)),
            routes_project.project_unsaved())


def _restore_project(snapshot):
    project, next_id, prefs, unsaved = snapshot
    app_module.current_project, app_module.next_layer_id = project, next_id
    import routes_project
    import show_file
    routes_project.set_project_unsaved(unsaved)
    # the file and the last save of whatever show the module left open
    show_file.reset()
    # save_preferences REASSIGNS app.server_preferences rather than mutating
    # it, so putting the old dict back is what restores it.
    if prefs is not None:
        app_module.server_preferences = prefs


@pytest.fixture(autouse=True)
def _flask_tests_leave_the_project_as_found(request):
    """A test that does not drive the browser still shares the live e2e
    server's project: the Flask `client` fixture, socketio.test_client and
    direct `app_module` writes all rebind the same module globals the server
    thread reads. Such a test resets them at its start and used to leave its
    own project behind - two grouped screens, W0 and W1, landed on the next
    browser module in the worker. Alphabetical order hid it; the suite runs
    in parallel split by module since 2026-09-24, and the order within a
    worker is no longer alphabetical. So every test that does not use the
    e2e server puts the project and the preferences back the way it found
    them. Browser tests are left alone: their modules carry state from one
    test to the next on purpose and restore it with server_project_guard."""
    if 'e2e_server' in request.fixturenames:
        yield
        return
    snapshot = _snapshot_project()
    yield
    _restore_project(snapshot)


# ── Every module closes the pages it opened ──────────────────────────────
# The e2e server is shared by every browser module of the session, and a
# page left open on it is a live page on the show: it follows every later
# module's changes. Several modules' `page` fixtures returned the page and
# never closed its context, and two kept a session-wide page; a page left
# that way was alive through test_mirror_box_drop on CI (2026-11-10) and
# took in each of its edits as another page's. So whatever browser context
# a module opened and left open is closed when the module ends, before its
# server_project_guard puts the project back.

_PW_BROWSERS = []


def _open_contexts():
    out = set()
    for browser in _PW_BROWSERS:
        try:
            out.update(browser.contexts)
        except Exception:
            pass
    return out


def _close_contexts_left_open(before):
    left = [c for c in _open_contexts() if c not in before]
    for context in left:
        try:
            context.close()
        except Exception:
            pass
    return len(left)


@pytest.fixture(scope="module", autouse=True)
def _module_closes_its_pages():
    before = _open_contexts()
    yield
    _close_contexts_left_open(before)


@pytest.fixture(scope="module")
def server_project_guard(e2e_server):
    """Snapshot the live server's project at module start, restore at end."""
    import time
    snapshot = _snapshot_project()
    contexts = _open_contexts()
    yield
    # a page the module left open would go on writing past the restore
    _close_contexts_left_open(contexts)
    # A page's updateLayers / undo / _persistDistros writes are fire-and-
    # forget; one can still be in the server's hands right after
    # context.close(). Let stragglers land, then overwrite them.
    time.sleep(0.5)
    _restore_project(snapshot)


# ── The socket server survives flask_socketio's test client ───────────────
# socketio.test_client(app) (test_websocket, test_pristine_flag,
# test_per_tab_properties) installs itself by REPLACING two methods on the
# one shared socket server - server._send_packet and server._send_eio_packet
# become closures that push packets into the test client's queue - and
# switches async_handlers off. Its disconnect() undoes none of that. So from
# the first socket test on, every real emit (layer_updated after a PUT,
# project_data on connect) went into a dead test client's queue and the
# browser never heard it: a module that ran after a socket module got a
# page whose live socket was silent. In alphabetical order test_distro_outputs
# came before test_pristine_flag and passed; run the two the other way round
# and its reset - which relies on the server's layer_updated echo carrying
# the breakout the server wrote - came back with none (2026-09-23). Every
# browser module sorted after test_per_tab_properties has been running with
# a dead socket in CI.
#
# This fixture puts the server back after every test, so a socket test can
# run anywhere in the order. tests/test_socket_isolation.py pins it.

_SOCKET_SERVER_PATCHED = ('_send_packet', '_send_eio_packet')


def _socket_server_state():
    server = socketio.server
    own = server.__dict__
    return {
        'patched': {k: own[k] for k in _SOCKET_SERVER_PATCHED if k in own},
        'async_handlers': server.async_handlers,
        'eio_async_handlers': server.eio.async_handlers,
    }


def restore_socket_server(state):
    """Put the shared socket server back to `state` (a _socket_server_state
    record): the test client's instance-level sender mocks come off, so the
    class's real senders show through again, and the handler mode returns."""
    server = socketio.server
    for k in _SOCKET_SERVER_PATCHED:
        if k in state['patched']:
            setattr(server, k, state['patched'][k])
        else:
            server.__dict__.pop(k, None)
    server.async_handlers = state['async_handlers']
    server.eio.async_handlers = state['eio_async_handlers']


def socket_server_is_pristine():
    """True when no test-client mock sits on the shared socket server."""
    own = socketio.server.__dict__
    return not any(k in own for k in _SOCKET_SERVER_PATCHED)


@pytest.fixture(autouse=True)
def _socket_server_survives_the_test_client():
    before = _socket_server_state()
    yield
    restore_socket_server(before)


@pytest.fixture(scope="module")
def flask_project_guard():
    """server_project_guard for modules that never open a page. Safe without
    the e2e_server dependency: if the live server already exists its seeded
    state is what gets snapshotted, and if it does not, creating it later
    re-seeds the project anyway."""
    snapshot = _snapshot_project()
    yield
    _restore_project(snapshot)


def wait_live(seconds):
    """Wait while the open pages keep running. For a test that polls the
    SERVER: a page with a route() on it sends every request through the
    Playwright driver, and the driver stops once nothing reads its messages,
    so in a plain time.sleep() loop every page's requests can hang until the
    test next talks to a browser (2026-12-27: a page's Open that never left
    it, for the whole ten seconds the test watched the server for it)."""
    import time
    for browser in _PW_BROWSERS:
        for context in browser.contexts:
            for pg in context.pages:
                if not pg.is_closed():
                    pg.wait_for_timeout(seconds * 1000)
                    return
    time.sleep(seconds)


@pytest.fixture(scope="session")
def pw_browser(browser_name):
    """One Playwright driver + browser for the whole session."""
    pw_api = pytest.importorskip("playwright.sync_api",
                                 reason="playwright not installed")
    with pw_api.sync_playwright() as p:
        browser = getattr(p, browser_name).launch(headless=True)
        _PW_BROWSERS.append(browser)
        yield browser
        _PW_BROWSERS.remove(browser)
        browser.close()

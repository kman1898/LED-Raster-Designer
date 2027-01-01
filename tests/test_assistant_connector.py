"""The connector file (assistant_bundle.py) and the small Node script in it
(assistant_connector/index.js), and the window that hands it out
(Help > Connect an assistant). The script is run by Node itself, over stdin
and stdout, the way a program starts it, against the live server.
"""
import http.server
import io
import json
import os
import queue
import re
import shutil
import subprocess
import threading
import zipfile

import pytest

import app as app_module
import assistant_bundle
import assistant_finder
import assistant_link
import assistant_rig as rig
import assistant_tools
import mcp_server
from conftest import open_app

NODE = shutil.which('node')
needs_node = pytest.mark.skipif(not NODE, reason='Node is not on this computer')
SRC = os.path.dirname(os.path.abspath(app_module.__file__))


def test_ci_has_node():
    """Skipped on a computer with no Node, never on CI."""
    assert NODE or not os.environ.get('CI')


# ── The file ──────────────────────────────────────────────────────────────

def _unzip():
    return zipfile.ZipFile(io.BytesIO(assistant_bundle.build()))


def test_what_is_in_the_bundle():
    z = _unzip()
    assert z.testzip() is None
    assert sorted(z.namelist()) == ['LICENSE', 'icon.png', 'manifest.json', 'server/index.js', 'server/offline.json']
    m = json.loads(z.read('manifest.json'))
    assert m['manifest_version'] == '0.3' and m['name'] == 'led-raster-designer'
    assert re.fullmatch(r'\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?', m['version'])
    with open(os.path.join(SRC, 'VERSION.txt'), encoding='utf-8') as fh:
        assert f"v{m['version'].split('-')[0]} " in fh.read()
    assert m['description'] and m['author']['name']
    assert m['server']['type'] == 'node' and m['server']['entry_point'] in z.namelist()
    config = m['server']['mcp_config']
    assert config['command'] == 'node' and config['args'] == ['${__dirname}/' + m['server']['entry_point']]
    assert [t['name'] for t in m['tools']] == [t['name'] for t in assistant_tools.listed()]
    assert z.read(m['icon'])[:8] == b'\x89PNG\r\n\x1a\n'
    offline = json.loads(z.read('server/offline.json'))
    assert offline['tools'] == assistant_finder.listed(False) and offline['everyTool'] == assistant_finder.listed(True)
    assert offline['instructions'] and offline['modern'] + offline['legacy'] == list(mcp_server.SUPPORTED)


def test_the_key_is_not_in_the_bundle():
    assistant_link.set_on(True)
    try:
        z = _unzip()
        for name in z.namelist():
            assert assistant_link.key().encode() not in z.read(name), name
    finally:
        assistant_link.set_on(False)


def test_a_version_is_three_numbers():
    assert assistant_bundle._semver('1.8') == '1.8.0'
    assert assistant_bundle._semver('1.8.0-beta.13') == '1.8.0-beta.13'


def test_the_installed_app_has_the_files():
    """led_raster_designer.spec bundles what assistant_bundle reads."""
    with open(os.path.join(SRC, 'led_raster_designer.spec'), encoding='utf-8') as fh:
        spec = fh.read()
    assert "('assistant_connector', 'assistant_connector')" in spec and "('icon.png', '.')" in spec


def test_the_script_uses_nothing_but_node():
    with open(os.path.join(SRC, 'assistant_connector', 'index.js'), encoding='utf-8') as fh:
        text = fh.read()
    assert set(re.findall(r"require\('([^']+)'\)", text)) == {'fs', 'http', 'https', 'os', 'path', 'readline'}
    # stdout is the messages' own
    assert 'console.log' not in text


# ── The check release.yml runs on the packaged app ────────────────────────

@needs_node
def test_the_package_check(e2e_server, monkeypatch, capsys):
    """scripts/assistant_smoke.py finds nothing missing here, and says so
    where a tool, an area's page file or the script's way in is missing."""
    monkeypatch.syspath_prepend(os.path.join(os.path.dirname(SRC), 'scripts'))
    import assistant_smoke
    monkeypatch.setenv('LRD_ASSISTANT_FILE', assistant_link.file_path())
    assistant_link.set_on(False)
    lists = {every: assistant_finder.listed(every) for every in (False, True)}
    areas = sorted({t.area for t in assistant_tools.all_tools().values()})
    assert assistant_smoke.check(e2e_server, lists, areas) == []
    said = capsys.readouterr().out
    assert all(f'the connector script, {kind} list: {len(tools)} tools' in said for kind, tools in zip(('short', 'full'), lists.values()))
    assert not assistant_link.is_on() and not assistant_link.every_tool()
    more = {False: lists[False], True: lists[True] + [{'name': 'not_packed', 'description': ''}]}
    assert assistant_smoke.check(e2e_server, more, areas + ['gone']) == [
        'assistant-gone.js: 404', 'the app, full list: no not_packed', 'the connector file, full list: no not_packed',
        'the connector script, full list: no not_packed']
    monkeypatch.setenv('LRD_ASSISTANT_FILE', os.path.join(SRC, 'nowhere.json'))
    assert 'does not reach the app' in assistant_smoke.check(e2e_server, lists, areas)[0]


def test_both_builds_run_the_package_check():
    with open(os.path.join(os.path.dirname(SRC), '.github', 'workflows', 'release.yml'), encoding='utf-8') as fh:
        mac, windows = fh.read().split('\n  build-windows:')
    assert all(re.search(r'python(\.exe)? scripts[/\\]assistant_smoke\.py http://127\.0\.0\.1:18750', job) for job in (mac, windows))


# ── The script, run ───────────────────────────────────────────────────────

class Script:
    """server/index.js out of a fresh bundle, started as a program would."""

    def __init__(self, folder, settings):
        folder.mkdir(parents=True, exist_ok=True)
        _unzip().extractall(folder)
        self.p = subprocess.Popen([NODE, str(folder / 'server' / 'index.js')], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                  env={**os.environ, 'LRD_ASSISTANT_FILE': str(settings)})
        self.lines = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()
        self.n = 0

    def _read(self):
        for line in self.p.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def write(self, msg):
        self.p.stdin.write((msg if isinstance(msg, str) else json.dumps(msg)).encode('utf-8') + b'\n')
        self.p.stdin.flush()

    def read(self, timeout=30):
        line = self.lines.get(timeout=timeout)
        assert line is not None, self.p.stderr.read().decode()
        return json.loads(line)

    def ask(self, method, params=None, meta=None):
        self.n += 1
        params = dict(params or {})
        if meta:
            params['_meta'] = meta
        self.write({'jsonrpc': '2.0', 'id': self.n, 'method': method, 'params': params})
        got = self.read()
        assert got['id'] == self.n and got['jsonrpc'] == '2.0'
        return got

    def close(self):
        self.p.stdin.close()
        try:
            return self.p.wait(10)
        finally:
            self.p.kill()


META = {'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientCapabilities': {}}


@pytest.fixture()
def script(tmp_path, tmp_path_factory):
    made = []

    def start(settings=None):
        made.append(Script(tmp_path / f'bundle{len(made)}', settings or assistant_link.file_path()))
        return made[-1]
    yield start
    for s in made:
        s.p.kill()


@pytest.fixture()
def live(e2e_server):
    """The connection on, at the live server's address."""
    host, port = e2e_server.split('//')[1].split(':')
    assistant_link.serving(host, int(port))
    assistant_link.set_on(True)
    yield e2e_server
    assistant_link.set_on(False)
    assistant_link.set_every_tool(False)
    assistant_link.stopped()


@needs_node
def test_the_script_hands_requests_on(script, live):
    s = script()
    hello = s.ask('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 't', 'version': '1'}})
    assert hello['result']['protocolVersion'] == '2025-06-18'
    s.write({'jsonrpc': '2.0', 'method': 'notifications/initialized'})
    assert hello['result']['capabilities']['tools'] == {'listChanged': True}
    assert [t['name'] for t in s.ask('tools/list')['result']['tools']] == [t['name'] for t in assistant_finder.listed(False)]
    # the live server answers, not the file in the bundle: it knows this error
    said = s.ask('tools/call', {'name': 'get_screen', 'arguments': {}})['result']
    assert said['isError'] and 'screen: missing' in said['content'][0]['text']
    assert s.ask('ping')['result'] == {}
    assert s.ask('no/such')['error']['code'] == -32601
    assert s.close() == 0


@needs_node
def test_the_newer_protocol_through_the_script(script, live):
    s = script()
    got = s.ask('server/discover', meta=META)['result']
    assert got['supportedVersions'] == list(mcp_server.SUPPORTED) and got['resultType'] == 'complete'
    assert s.ask('tools/list', meta=META)['result']['ttlMs'] > 0
    # the name goes along in a header, whatever its letters
    unknown = s.ask('tools/call', {'name': 'größe 幕', 'arguments': {}}, meta=META)
    assert unknown['error']['code'] == -32602 and 'größe 幕' in unknown['error']['message']
    old = s.ask('tools/list', meta={**META, 'io.modelcontextprotocol/protocolVersion': '1999-01-01'})
    assert old['error']['code'] == -32022 and old['error']['data']['supported'] == list(mcp_server.SUPPORTED)


@needs_node
def test_with_the_app_closed_it_still_answers(script, tmp_path):
    missing = tmp_path / 'assistant.json'
    missing.write_text(json.dumps({'on': True, 'key': 'k' * 43, 'url': None, 'pid': None}), encoding='utf-8')
    s = script(missing)
    hello = s.ask('initialize', {'protocolVersion': '2099-01-01', 'capabilities': {}, 'clientInfo': {}})['result']
    assert hello['protocolVersion'] == mcp_server.LEGACY[0] and hello['instructions']
    assert s.ask('tools/list')['result']['tools'] == assistant_finder.listed(False)
    missing.write_text(json.dumps({'on': True, 'key': 'k' * 43, 'url': None, 'pid': None, 'every_tool': True}), encoding='utf-8')
    assert s.ask('tools/list')['result']['tools'] == assistant_finder.listed(True)
    said = s.ask('tools/call', {'name': 'get_show', 'arguments': {}})['result']
    assert said['isError'] and said['content'][0]['text'].startswith('LED Raster Designer is not open.')
    got = s.ask('server/discover', meta=META)['result']
    assert got['supportedVersions'] == list(mcp_server.SUPPORTED) and got['ttlMs'] == 0
    assert s.ask('tools/list', meta={**META, 'io.modelcontextprotocol/protocolVersion': 'x'})['error']['code'] == -32022


@needs_node
def test_turned_on_and_off_and_a_new_key_while_it_runs(script, live):
    s = script()
    call = ('tools/call', {'name': 'get_screen', 'arguments': {}})
    assert 'missing' in s.ask(*call)['result']['content'][0]['text']
    assistant_link.new_key()
    assert 'missing' in s.ask(*call)['result']['content'][0]['text']
    assistant_link.set_on(False)
    off = s.ask(*call)['result']
    assert off['isError'] and off['content'][0]['text'].startswith('The connection is off.')
    assistant_link.set_on(True)
    assert 'missing' in s.ask(*call)['result']['content'][0]['text']


@needs_node
def test_a_program_hears_that_the_list_is_another(script, live):
    """Told once for each time the person picks the other list, and for
    nothing else the app writes down."""
    s = script()
    s.ask('initialize', {'protocolVersion': '2025-11-25', 'capabilities': {}, 'clientInfo': {'name': 't', 'version': '1'}})
    assert len(s.ask('tools/list')['result']['tools']) == len(assistant_finder.listed(False))
    for every in (True, False):
        assistant_link.set_every_tool(every)
        assert s.read(20) == {'jsonrpc': '2.0', 'method': 'notifications/tools/list_changed'}
        assert s.ask('tools/list')['result']['tools'] == assistant_finder.listed(every)
    assistant_link.new_key()
    with pytest.raises(queue.Empty):
        s.lines.get(timeout=3)
    # a tool is called by its name, listed or not
    assert 'screen: missing' in s.ask('tools/call', {'name': 'get_cabinets', 'arguments': {}})['result']['content'][0]['text']
    assert s.close() == 0


@needs_node
def test_a_long_answer_is_whole_when_the_client_has_stopped_asking(script, live):
    """The input ends while the longest answer is on its way: all of it
    comes, and the script then ends by itself. (On macOS and Linux a pipe
    takes 64 KB at a time; Windows writes it all before it goes on.)"""
    assistant_link.set_every_tool(True)
    s = script()
    s.write({'jsonrpc': '2.0', 'id': 1, 'method': 'tools/list', 'params': {'_meta': META}})
    s.p.stdin.close()
    got = s.read()
    assert len(json.dumps(got)) > 65536, 'no longer than one write of a pipe: this proves nothing'
    assert got['result']['tools'] == assistant_tools.listed()
    assert s.p.wait(10) == 0


def _settings(tmp_path, **changed):
    """A settings file like the app's own, with something else in it."""
    with open(assistant_link.file_path(), encoding='utf-8') as fh:
        data = {**json.load(fh), **changed}
    path = tmp_path / 'changed.json'
    path.write_text(json.dumps(data), encoding='utf-8')
    return path


@needs_node
def test_the_key_goes_nowhere_else(script, live, tmp_path, monkeypatch):
    """Not to another computer's address, and not to a program that has the
    port of an app that is gone. Every name leads to the one listener here,
    so a request that is sent is seen."""
    seen = []

    class Listener(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            seen.append(self.headers['Host'].split(':')[0])
            self.send_error(500)

        def log_message(self, *_):
            pass
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Listener)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    names = tmp_path / 'names.js'
    names.write_text("require('dns').lookup = (name, options, done) => (options && options.all\n"
                     "    ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4));\n")
    monkeypatch.setenv('NODE_OPTIONS', f'--require "{names.as_posix()}"')

    def ask(**changed):
        s = script(_settings(tmp_path, **changed))
        return s.ask('tools/call', {'name': 'get_screen', 'arguments': {}})['result']['content'][0]['text']
    here = f'http://%s:{server.server_port}/mcp'
    try:
        for changed in ({'url': here % 'elsewhere.example'}, {'url': here % '127.elsewhere.example'},
                        {'url': 'file:///etc/passwd'}, {'url': here % 'localhost', 'pid': 2 ** 22 + 1}):
            assert ask(**changed).startswith('LED Raster Designer is not open.'), changed
            assert seen == [], changed
        ask(url=here % 'localhost')
        assert set(seen) == {'localhost'}
    finally:
        server.shutdown()
        server.server_close()


@needs_node
def test_lines_that_are_no_request(script, live):
    s = script()
    s.write('{nope')
    assert s.read()['error']['code'] == -32700
    s.write('[1]')
    assert s.read()['error']['code'] == -32600
    s.write({'jsonrpc': '2.0', 'id': 9, 'result': {}})       # an answer: nothing to say
    assert s.ask('ping')['result'] == {}


@needs_node
def test_a_canceled_request_is_not_answered(script, live, monkeypatch):
    held = threading.Event()
    going = threading.Event()

    def slow(name, args):
        going.set()
        held.wait(20)
        return {'content': [{'type': 'text', 'text': 'late'}], 'isError': False}
    monkeypatch.setattr(assistant_tools, 'call', slow)
    s = script()
    try:
        s.write({'jsonrpc': '2.0', 'id': 'slow', 'method': 'tools/call', 'params': {'name': 'get_show', 'arguments': {}}})
        assert going.wait(20)
        s.write({'jsonrpc': '2.0', 'method': 'notifications/cancelled', 'params': {'requestId': 'slow'}})
        assert s.ask('ping')['id'] == s.n            # and no answer before it
        held.set()
        assert s.ask('ping')['id'] == s.n            # nor after
    finally:
        held.set()


# ── The window ────────────────────────────────────────────────────────────

@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture()
def page(pw_browser, e2e_server, _guard):
    assistant_link.set_on(False)
    context = pw_browser.new_context(viewport={'width': 1400, 'height': 900})
    p = context.new_page()
    open_app(p, e2e_server)
    yield p
    context.close()
    assistant_link.set_on(False)


def _open(page):
    page.evaluate("() => window.app.handleMenuAction('connect-assistant')")
    page.locator('#assistant-modal').wait_for()
    return page.locator('#assistant-modal')


def test_the_window_turns_it_on_and_off(page, e2e_server):
    page.click('.menu-item:has-text("Help")')
    page.click('#menu-help [data-action="connect-assistant"]')
    modal = page.locator('#assistant-modal')
    modal.wait_for()
    assert modal.locator('#assistant-status').inner_text() == 'Off. Nothing can connect.'
    assert not modal.locator('#assistant-set-up').is_visible()
    modal.locator('#assistant-on').check()
    modal.locator('#assistant-save').wait_for()
    assert assistant_link.is_on()
    assert modal.locator('#assistant-url').input_value().endswith('/mcp')
    assert modal.locator('#assistant-key').input_value() == assistant_link.key()
    # the key is not on show until it is asked for
    assert modal.locator('#assistant-key').get_attribute('type') == 'password'
    assert modal.locator('#assistant-command').get_attribute('type') == 'password'
    modal.locator('#assistant-show-key').click()
    command = modal.locator('#assistant-command')
    assert command.get_attribute('type') == 'text' and assistant_link.key() in command.input_value()
    # somebody uses it: the window says who
    rig.Assistant(e2e_server).request('initialize', {'protocolVersion': '2025-11-25', 'capabilities': {},
                                                     'clientInfo': {'name': 'Test Program', 'version': '1'}})
    page.wait_for_function("() => document.getElementById('assistant-status').textContent.includes('Test Program')")
    modal.locator('#assistant-on').uncheck()
    page.wait_for_function("() => document.getElementById('assistant-set-up').style.display === 'none'")
    assert not assistant_link.is_on()
    page.keyboard.press('Escape')
    modal.wait_for(state='hidden')


def test_the_window_picks_the_list_of_tools(page):
    modal = _open(page)
    modal.locator('#assistant-on').check()
    every = modal.locator('#assistant-every-tool')
    every.wait_for()
    assert not every.is_checked() and not assistant_link.every_tool()
    for on in (True, False):
        with page.expect_response('**/api/assistant'):
            every.set_checked(on)
        assert assistant_link.every_tool() is on and every.is_checked() is on
    with open(assistant_link.file_path(), encoding='utf-8') as fh:
        assert json.load(fh)['every_tool'] is False


def test_a_new_key_ends_the_old_one(page, e2e_server):
    modal = _open(page)
    modal.locator('#assistant-on').check()
    modal.locator('#assistant-new-key').click()
    old = assistant_link.key()
    page.locator('.app-ask-modal button', has_text='Cancel').click()
    assert assistant_link.key() == old
    modal.locator('#assistant-new-key').click()
    page.locator('.app-ask-modal button', has_text='New key').click()
    page.wait_for_function("(k) => !['', k].includes(document.getElementById('assistant-key').value)", arg=old)
    assert assistant_link.key() != old and modal.locator('#assistant-key').input_value() == assistant_link.key()


def test_the_connector_file_is_saved_to_a_file(page):
    page.evaluate("""() => { window.app.saveBlobWithPicker = async (blob, name, type) => {
        window.__saved = {name, type, bytes: Array.from(new Uint8Array(await blob.arrayBuffer()))};
        return {saved: true, cancelled: false, path: 'x', how: 'native'}; }; }""")
    modal = _open(page)
    modal.locator('#assistant-on').check()
    modal.locator('#assistant-save').click()
    page.wait_for_function("() => !!window.__saved")
    got = page.evaluate("() => window.__saved")
    assert got['name'] == assistant_bundle.FILE_NAME
    assert 'manifest.json' in zipfile.ZipFile(io.BytesIO(bytes(got['bytes']))).namelist()


@pytest.mark.parametrize('here', [True, False])
def test_the_guide_step_shows_the_window_and_changes_nothing(page, here):
    """Help > Guides, Pixel Map: the window opens and is put away, the
    switch untouched. On another computer the app refuses the window, and
    the step says where to open it rather than fail."""
    if not here:
        page.route('**/api/assistant', lambda r: r.fulfill(status=403, json={'ok': False, 'error': 'no'}))
    page.evaluate("""() => { window.__opened = 0; const app = window.app, open = app.openAssistantWindow;
        app.openAssistantWindow = function () { window.__opened++; return open.call(this); };
        window.QuickStart.setSpeed(6); window.QuickStart.startSteps(['assistant']); }""")
    page.wait_for_function("() => document.getElementById('qs-callout')?.getAttribute('data-qs-state') === 'done'")
    note = page.locator('#qs-callout .qs-result').text_content()
    assert ('Off. Nothing can connect.' if here else 'on the computer the app runs on') in note, note
    assert page.evaluate("() => window.__opened") == (1 if here else 0)
    assert not page.locator('#assistant-modal').is_visible() and not assistant_link.is_on()
    page.evaluate("() => window.QuickStart.end()")
    page.wait_for_function("() => !window.QuickStart.state().running && !window.QuickStart.state().visible")


def test_a_page_on_another_computer_gets_no_connector(client):
    for path in ('/api/assistant', '/api/assistant/connector'):
        res = client.get(path, environ_base={'REMOTE_ADDR': '10.200.1.77'})
        assert res.status_code == 403

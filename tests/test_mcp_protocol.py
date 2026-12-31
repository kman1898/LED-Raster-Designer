"""An assistant's way in: /mcp (routes_mcp, mcp_server, assistant_link).

Who may use it (a program on this computer that carries the key, while the
person has it on), and both generations of the protocol: the ones that open
with a handshake, and the one that names its version on every request.
"""
import json
import os

import pytest

import app as app_module
import assistant_link
import assistant_tools
import mcp_server
import routes_mcp

LAN = '192.168.1.20'
MODERN = '2026-07-28'
META = 'io.modelcontextprotocol/'


@pytest.fixture()
def link():
    """The connection as a new computer has it: never turned on."""
    if os.path.exists(assistant_link.FILE):
        os.remove(assistant_link.FILE)
    assistant_link.reset()
    assistant_tools.reset()
    yield assistant_link
    if os.path.exists(assistant_link.FILE):
        os.remove(assistant_link.FILE)
    assistant_link.reset()
    assistant_tools.reset()


@pytest.fixture()
def on(link):
    assert link.set_on(True)
    return link


@pytest.fixture()
def logged(monkeypatch):
    import routes_dialog
    lines = []

    def take(action, details=None, **kw):
        lines.append((action, details))
    monkeypatch.setattr(routes_dialog, 'log_event', take)
    monkeypatch.setattr(routes_dialog, '_refusals', {})
    monkeypatch.setattr(routes_mcp, 'log_event', take)
    monkeypatch.setattr(app_module, 'log_event', take)
    return lines


def post(client, body, *, key=True, headers=None, addr='127.0.0.1', base='http://127.0.0.1:8050', **kw):
    head = dict(headers or {})
    if key:
        head['Authorization'] = 'Bearer ' + (assistant_link.key() if key is True else key)
    data = body if isinstance(body, (str, bytes)) else json.dumps(body)
    return client.post('/mcp', data=data, headers=head, base_url=base,
                       content_type=kw.pop('content_type', 'application/json'),
                       environ_overrides={'REMOTE_ADDR': addr}, **kw)


def old(method, params=None, msg_id=1):
    out = {'jsonrpc': '2.0', 'id': msg_id, 'method': method}
    if params is not None:
        out['params'] = params
    return out


def new(client, method, params=None, *, version=MODERN, headers=None, drop=(), meta=None, **kw):
    """A 2026-07-28 request with the headers it must carry; `drop` leaves
    some out, `headers` sends others in their place."""
    params = dict(params or {})
    params['_meta'] = {META + 'protocolVersion': version, META + 'clientCapabilities': {},
                       META + 'clientInfo': {'name': 'tests', 'version': '1'}} if meta is None else meta
    head = {'MCP-Protocol-Version': version, 'Mcp-Method': method}
    named = {'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri'}.get(method)
    if named and params.get(named):
        head['Mcp-Name'] = params[named]
    head.update(headers or {})
    for name in drop:
        head.pop(name)
    return post(client, old(method, params), headers=head, **kw)


# ── Who may ───────────────────────────────────────────────────────────────

def test_it_is_off_until_somebody_turns_it_on(client, link):
    assert not link.is_on() and link.key() is None
    res = post(client, old('ping'), key='x' * 43)
    assert res.status_code == 403
    assert 'open Help, Connect an assistant' in res.get_json()['error']['message']
    link.set_on(True)
    assert post(client, old('ping')).status_code == 200
    link.set_on(False)
    assert post(client, old('ping')).status_code == 403


@pytest.mark.parametrize('key', [None, '', 'wrong', 'é', 'x' * 43])
def test_without_the_right_key_nothing_answers(client, on, logged, key):
    res = post(client, old('ping'), key=key)
    assert res.status_code == 401
    assert res.headers['WWW-Authenticate'] == 'Bearer'
    assert [a for a, _d in logged] == ['assistant_rejected_key']


def test_the_key_goes_in_no_other_way(client, on):
    for headers in ({'Authorization': on.key()}, {'Authorization': 'Basic ' + on.key()}, {'X-Key': on.key()}):
        assert post(client, old('ping'), key=None, headers=headers).status_code == 401
    assert client.post('/mcp?key=' + on.key(), json=old('ping')).status_code == 401


def test_a_new_key_ends_the_old_one(client, on):
    before = on.key()
    assert post(client, old('ping'), key=before).status_code == 200
    on.new_key()
    assert on.key() != before
    assert post(client, old('ping'), key=before).status_code == 401
    assert post(client, old('ping')).status_code == 200


def test_the_key_is_compared_in_constant_time(on, monkeypatch):
    seen = []
    real = assistant_link.hmac.compare_digest
    monkeypatch.setattr(assistant_link.hmac, 'compare_digest', lambda a, b: seen.append(1) or real(a, b))
    assert on.key_matches(on.key()) and not on.key_matches('nope')
    assert len(seen) == 2


def test_another_computer_is_refused_with_the_right_key(client, on, logged, monkeypatch):
    monkeypatch.setattr(app_module, 'BOUND_HOST', '0.0.0.0', raising=False)
    monkeypatch.setattr('routes_dialog._default_route_address', lambda: '10.0.0.7')
    assert post(client, old('ping'), addr='10.0.0.7').status_code == 200     # this one, at its LAN address
    assert post(client, old('ping'), addr=LAN).status_code == 403
    assert logged[-1][0] == 'assistant_rejected_remote'
    for method, url in (('GET', '/api/assistant'), ('POST', '/api/assistant'),
                        ('POST', '/api/assistant/answer'), ('POST', '/api/assistant/allow')):
        res = client.open(url, method=method, json={}, environ_overrides={'REMOTE_ADDR': LAN})
        assert res.status_code == 403, url
        assert on.key() not in res.get_data(as_text=True)


@pytest.mark.parametrize('headers,base', [
    ({'Origin': 'http://evil.example'}, 'http://127.0.0.1:8050'),
    ({'Origin': 'http://localhost:9'}, 'http://localhost:8050'),
    ({'Origin': 'null'}, 'http://localhost:8050'),
    ({'Referer': 'http://evil.example/x'}, 'http://localhost:8050'),
    ({'Sec-Fetch-Site': 'cross-site'}, 'http://localhost:8050'),
    ({}, 'http://evil.example:8050'),
])
def test_a_web_page_is_refused_with_the_right_key(client, on, logged, headers, base):
    res = post(client, old('ping'), headers=headers, base=base)
    assert res.status_code == 403
    assert [a for a, _d in logged] == ['assistant_rejected_foreign_page']


def test_no_answer_lets_a_web_page_read_it(client, on):
    answers = [post(client, old('ping')), post(client, old('ping'), key='no'),
               client.options('/mcp', headers={'Origin': 'http://evil.example',
                                               'Access-Control-Request-Method': 'POST'}),
               client.options('/mcp')]
    assert [r.status_code for r in answers] == [200, 401, 403, 401]
    for res in answers:
        assert not [h for h in res.headers.keys() if h.lower().startswith('access-control')]


def test_the_key_is_in_no_log_line(client, on, logged):
    was = on.key()
    post(client, old('ping'))
    post(client, old('ping'), key='wrong')
    post(client, old('tools/call', {'name': 'nothing', 'arguments': {}}))
    client.post('/api/assistant', json={'new_key': True})
    client.post('/api/assistant', json={'on': False})
    client.post('/api/assistant', json={'on': True})
    text = json.dumps(logged, default=str)
    assert 'assistant_new_key' in text and 'assistant_off' in text
    assert was not in text and on.key() not in text


# ── The setting and the file the connector reads ──────────────────────────

def test_the_file_says_where_the_app_is_and_only_while_it_runs(link):
    link.serving('0.0.0.0', 8050)
    assert not os.path.exists(link.FILE), 'nothing is written where nobody turned it on'
    link.set_on(True)

    def said():
        with open(link.FILE, encoding='utf-8') as f:
            return json.load(f)
    assert said()['url'] == 'http://127.0.0.1:8050/mcp'
    assert said()['on'] is True and said()['key'] == link.key() and said()['pid'] == os.getpid()
    key = link.key()
    link.stopped()
    assert said()['url'] is None and said()['key'] == key and said()['on'] is True
    # the next run, on another port: still on, the same key
    link.reset()
    link.serving('10.0.0.7', 8060, True)
    assert link.is_on() and link.key() == key
    assert said()['url'] == 'https://10.0.0.7:8060/mcp'


def test_a_second_copy_of_the_app_keeps_its_own_address(on):
    on.serving('127.0.0.1', 8050)
    with open(on.FILE, encoding='utf-8') as f:
        data = json.load(f)
    data.update(pid=os.getpid() + 1, url='http://127.0.0.1:9000/mcp')
    with open(on.FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f)
    on.stopped()
    with open(on.FILE, encoding='utf-8') as f:
        assert json.load(f)['url'] == 'http://127.0.0.1:9000/mcp'


@pytest.mark.parametrize('text', ['', '{', '[]', '{"on": true}', '{"on": true, "key": "short"}', '{"on": 1, "key": 5}'])
def test_a_broken_file_is_off(link, text):
    with open(link.FILE, 'w', encoding='utf-8') as f:
        f.write(text)
    link.reset()
    assert not link.is_on()


def test_every_launcher_says_where_the_app_is():
    src = os.path.dirname(os.path.abspath(app_module.__file__))
    for name in ('app.py', 'launcher_pc.py', 'launcher_mac.py', 'launcher_window.py'):
        with open(os.path.join(src, name), encoding='utf-8') as f:
            text = f.read()
        assert text.count('socketio.run(') == text.count('assistant_link.serving(') == 1, name


def test_the_window_reads_and_sets_it(client, link):
    first = client.get('/api/assistant').get_json()
    assert first['on'] is False and first['key'] is None and first['last'] is None
    res = client.post('/api/assistant', json={'on': True}, base_url='http://127.0.0.1:8050').get_json()
    assert res['on'] and res['written'] and res['key'] == link.key() and len(res['key']) >= 40
    assert res['url'] == 'http://127.0.0.1:8050/mcp'
    assert client.post('/api/assistant', json={'new_key': True}).get_json()['key'] != res['key']
    assert client.post('/api/assistant', json={'on': 'yes'}).status_code == 400
    off = client.post('/api/assistant', json={'on': False}).get_json()
    assert off['on'] is False and off['key'] is None


def test_the_window_hears_who_used_it_last(client, on):
    post(client, old('initialize', {'protocolVersion': '2025-11-25', 'capabilities': {},
                                    'clientInfo': {'name': 'helper', 'title': 'The Helper', 'version': '1'}}))
    last = client.get('/api/assistant').get_json()['last']
    assert last['name'] == 'The Helper' and last['seconds'] < 60
    # one with a wrong key is nobody
    assistant_tools.reset()
    post(client, old('ping'), key='wrong')
    assert client.get('/api/assistant').get_json()['last'] is None


# ── The generations that open with a handshake ────────────────────────────

@pytest.mark.parametrize('asked,given', [
    ('2025-11-25', '2025-11-25'), ('2025-06-18', '2025-06-18'),
    ('2024-11-05', '2025-11-25'), ('2099-01-01', '2025-11-25')])
def test_the_handshake(client, on, asked, given):
    res = post(client, old('initialize', {'protocolVersion': asked, 'capabilities': {},
                                          'clientInfo': {'name': 'tests', 'version': '1'}}))
    assert res.status_code == 200 and res.mimetype == 'application/json'
    result = res.get_json()['result']
    assert result['protocolVersion'] == given
    assert result['serverInfo']['name'] == 'led-raster-designer' and result['serverInfo']['version']
    assert set(result['capabilities']) == {'tools', 'resources', 'prompts'}
    assert 'data typed by people' in result['instructions']
    assert 'resultType' not in result and 'Mcp-Session-Id' not in res.headers
    done = post(client, {'jsonrpc': '2.0', 'method': 'notifications/initialized'},
                headers={'MCP-Protocol-Version': given})
    assert done.status_code == 202 and done.data == b''


def test_after_the_handshake(client, on):
    head = {'MCP-Protocol-Version': '2025-11-25'}
    assert post(client, old('ping'), headers=head).get_json() == {'jsonrpc': '2.0', 'id': 1, 'result': {}}
    tools = post(client, old('tools/list', msg_id='a'), headers=head).get_json()
    assert tools['id'] == 'a' and list(tools['result']) == ['tools']
    # a client that names no version is served as the oldest one spoken
    assert 'result' in post(client, old('tools/list')).get_json()
    for method in ('prompts/list', 'resources/list', 'resources/templates/list'):
        assert 'result' in post(client, old(method), headers=head).get_json(), method


def test_a_version_the_app_does_not_speak_after_a_handshake(client, on):
    res = post(client, old('tools/list'), headers={'MCP-Protocol-Version': '1999-01-01'})
    assert res.status_code == 400
    assert res.get_json()['error']['code'] == -32022


@pytest.mark.parametrize('method', ['GET', 'DELETE', 'PUT'])
def test_there_is_no_stream_and_no_session(client, on, method):
    res = client.open('/mcp', method=method, headers={'Authorization': 'Bearer ' + on.key()})
    assert res.status_code == 405 and res.headers['Allow'] == 'POST'


# ── 2026-07-28: every request says what it is ─────────────────────────────

def test_discover(client, on):
    res = new(client, 'server/discover')
    assert res.status_code == 200, res.get_json()
    result = res.get_json()['result']
    assert result['supportedVersions'] == ['2026-07-28', '2025-11-25', '2025-06-18']
    assert result['resultType'] == 'complete' and result['cacheScope'] == 'public' and result['ttlMs'] >= 0
    assert result['_meta'][META + 'serverInfo']['name'] == 'led-raster-designer'
    assert result['instructions'] and set(result['capabilities']) == {'tools', 'resources', 'prompts'}


@pytest.mark.parametrize('method', ['tools/list', 'prompts/list', 'resources/list', 'resources/templates/list'])
def test_the_lists_say_how_long_they_keep(client, on, method):
    result = new(client, method).get_json()['result']
    assert result['resultType'] == 'complete' and result['ttlMs'] >= 0 and result['cacheScope'] == 'public'


def test_an_unknown_version_is_told_the_known_ones(client, on):
    res = new(client, 'tools/list', version='2030-01-01')
    assert res.status_code == 400
    assert res.get_json()['error']['code'] == -32022
    assert res.get_json()['error']['data'] == {'supported': list(mcp_server.SUPPORTED), 'requested': '2030-01-01'}


@pytest.mark.parametrize('drop,headers', [
    (['MCP-Protocol-Version'], {}), (['Mcp-Method'], {}), (['Mcp-Name'], {}),
    ([], {'MCP-Protocol-Version': '2025-11-25'}), ([], {'Mcp-Method': 'tools/list'}),
    ([], {'Mcp-Name': 'something_else'}), ([], {'Mcp-Name': '=?base64?!!!?='})])
def test_the_headers_must_say_what_the_body_says(client, on, drop, headers):
    res = new(client, 'tools/call', {'name': 'nothing', 'arguments': {}}, drop=drop, headers=headers)
    assert res.status_code == 400
    assert res.get_json()['error']['code'] == -32020


def test_a_name_in_a_header_may_be_encoded(client, on):
    # "bühne" in base64: read, and then it is a tool there is none of
    res = new(client, 'tools/call', {'name': 'bühne'}, headers={'Mcp-Name': '=?base64?YsO8aG5l?='})
    assert res.get_json()['error']['code'] == -32602


@pytest.mark.parametrize('meta', [
    {META + 'protocolVersion': MODERN},
    {META + 'clientCapabilities': {}}, {}])
def test_what_every_request_must_carry(client, on, meta):
    res = new(client, 'tools/list', meta=meta)
    assert res.status_code == 400
    assert res.get_json()['error']['code'] == -32602


@pytest.mark.parametrize('method', ['initialize', 'ping', 'subscriptions/listen', 'nothing/here'])
def test_a_method_this_generation_has_not(client, on, method):
    res = new(client, method)
    assert res.status_code == 404
    assert res.get_json()['error']['code'] == -32601


# ── What is no request at all ─────────────────────────────────────────────

@pytest.mark.parametrize('body,code', [
    ('{', -32700), (b'\xff\xfe', -32700), ('[]', -32600), pytest.param('[' * 200000, -32700, id='nested without end'), ('"x"', -32600),
    ({'id': 1, 'method': 'ping'}, -32600), ({'jsonrpc': '2.0', 'id': 1}, -32600),
    ({'jsonrpc': '2.0', 'id': None, 'method': 'ping'}, -32600),
    ({'jsonrpc': '2.0', 'id': True, 'method': 'ping'}, -32600),
    ({'jsonrpc': '2.0', 'id': 1, 'method': 'ping', 'params': [1]}, -32602)])
def test_a_body_that_is_no_message(client, on, body, code):
    res = post(client, body)
    assert res.status_code == 400 and res.get_json()['error']['code'] == code


def test_the_body_s_kind_and_size_are_checked(client, on):
    assert post(client, old('ping'), content_type='text/plain').status_code == 415
    assert post(client, ' ' * (routes_mcp.BODY_MAX + 1)).status_code == 413


def test_something_that_breaks_is_an_answer_too(client, on, logged, monkeypatch):
    def broken(*_a):
        raise RuntimeError('private words')
    monkeypatch.setitem(mcp_server._SHARED, 'tools/list', broken)
    res = post(client, old('tools/list')).get_json()
    assert res['error']['code'] == -32603 and 'private words' not in json.dumps(res)
    assert logged[-1][0] == 'assistant_request_failed'


def test_an_unknown_tool_prompt_and_resource(client, on):
    for method, params in (('tools/call', {'name': 'nothing'}), ('prompts/get', {'name': 'nothing'}),
                           ('resources/read', {'uri': 'lrd://nothing'}), ('resources/read', {'uri': 'file:///etc/passwd'})):
        assert post(client, old(method, params)).get_json()['error']['code'] == -32602, method
        assert new(client, method, params).get_json()['error']['code'] == -32602, method
    assert post(client, old('tools/call', {'name': 'nothing', 'arguments': []})).get_json()['error']['code'] == -32602

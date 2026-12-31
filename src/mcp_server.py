"""
The Model Context Protocol (MCP), by hand: one JSON-RPC message in, one
answer out. What the tools do is not here (assistant_tools.py), nor who may
send one (routes_mcp.py).

Two generations of the protocol are spoken on the one address:

* 2025-06-18 and 2025-11-25 open with an `initialize` handshake, and name
  the version in the MCP-Protocol-Version header from then on. The server
  keeps no session: it gives no session id, so none is asked for again.
* 2026-07-28 has no handshake. Every request names its version and the
  client's capabilities in params._meta, and repeats the version, the method
  and the name in headers the server must hold it to.

A request is served by what it says of itself, never by what came before it.
"""
import base64
import binascii
import json

MODERN = ('2026-07-28',)
LEGACY = ('2025-11-25', '2025-06-18')      # the newest first
SUPPORTED = MODERN + LEGACY

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603
HEADER_MISMATCH = -32020
UNSUPPORTED_VERSION = -32022

_META = 'io.modelcontextprotocol/'
# The requests that name one thing, and where: the Mcp-Name header's source.
_NAMED = {'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri'}
# How long a client may keep a list (it only changes with the app).
_LIST_TTL_MS = 300000

SERVER_NAME = 'led-raster-designer'


class RpcError(Exception):
    """An answer that is an error. `status` is the HTTP one."""

    def __init__(self, code, message, data=None, status=200):
        super().__init__(message)
        self.code, self.message, self.data, self.status = code, message, data, status


def server_info():
    from updater import get_current_version
    return {'name': SERVER_NAME, 'title': 'LED Raster Designer', 'version': get_current_version()}


def error_body(code, message, data=None, msg_id=None):
    body = {'jsonrpc': '2.0'}
    if msg_id is not None:
        body['id'] = msg_id
    body['error'] = {'code': code, 'message': message}
    if data is not None:
        body['error']['data'] = data
    return body


def _unsupported(version):
    return RpcError(UNSUPPORTED_VERSION, 'Unsupported protocol version',
                    {'supported': list(SUPPORTED), 'requested': str(version)}, status=400)


def _is_id(value):
    return isinstance(value, str) or (isinstance(value, int) and not isinstance(value, bool))


def _header_text(value):
    """A header's value, out of the =?base64?...?= form it may come in."""
    if value.startswith('=?base64?') and value.endswith('?='):
        try:
            return base64.b64decode(value[len('=?base64?'):-2], validate=True).decode('utf-8')
        except (binascii.Error, ValueError):
            return None
    return value


def _check_headers(headers, version, method, params):
    """2026-07-28: the headers say what the body says, or it is refused."""
    want = [('MCP-Protocol-Version', version), ('Mcp-Method', method)]
    if method in _NAMED:
        want.append(('Mcp-Name', params.get(_NAMED[method])))
    for name, body in want:
        sent = headers.get(name)
        if sent is None:
            raise RpcError(HEADER_MISMATCH, f'Header mismatch: {name} is missing', status=400)
        if name == 'Mcp-Name':
            sent = _header_text(sent)
        if sent != body:
            raise RpcError(HEADER_MISMATCH, f'Header mismatch: {name} is not what the body says', status=400)


def _version_of(headers, method, params):
    """The version a request is served in."""
    meta = params.get('_meta')
    meta = meta if isinstance(meta, dict) else {}
    named = meta.get(_META + 'protocolVersion')
    header = headers.get('MCP-Protocol-Version')
    if named is None:
        if method == 'initialize':
            return LEGACY[0]            # settled in _initialize
        if header in MODERN:
            raise RpcError(INVALID_PARAMS, f'Missing _meta["{_META}protocolVersion"]', status=400)
        if header is not None and header not in LEGACY:
            raise _unsupported(header)
        return header or LEGACY[-1]
    if named not in SUPPORTED:
        raise _unsupported(named)
    if named in MODERN:
        if not isinstance(meta.get(_META + 'clientCapabilities'), dict):
            raise RpcError(INVALID_PARAMS, f'Missing _meta["{_META}clientCapabilities"]', status=400)
        _check_headers(headers, named, method, params)
    return named


# ── The requests ──────────────────────────────────────────────────────────

def _capabilities():
    return {'tools': {}, 'resources': {}, 'prompts': {}}


def _initialize(params, _version):
    asked = params.get('protocolVersion')
    if not isinstance(asked, str):
        raise RpcError(INVALID_PARAMS, 'Missing protocolVersion')
    import assistant_guide
    return {'protocolVersion': asked if asked in LEGACY else LEGACY[0],
            'capabilities': _capabilities(), 'serverInfo': server_info(),
            'instructions': assistant_guide.INSTRUCTIONS}


def _discover(_params, _version):
    import assistant_guide
    return {'supportedVersions': list(SUPPORTED), 'capabilities': _capabilities(),
            'instructions': assistant_guide.INSTRUCTIONS}


def _tools_list(_params, _version):
    import assistant_tools
    return {'tools': assistant_tools.listed()}


def _tools_call(params, version):
    import assistant_tools
    name = params.get('name')
    if not isinstance(name, str):
        raise RpcError(INVALID_PARAMS, 'Missing the name of the tool')
    if assistant_tools.find(name) is None:
        raise RpcError(INVALID_PARAMS, f'Unknown tool: {name}')
    args = params.get('arguments')
    if args is not None and not isinstance(args, dict):
        raise RpcError(INVALID_PARAMS, 'arguments must be an object')
    return assistant_tools.call(name, args or {})


def _resources_list(_params, _version):
    import assistant_guide
    return {'resources': assistant_guide.resources()}


def _resources_read(params, _version):
    import assistant_guide
    found = assistant_guide.read(params.get('uri'))
    if found is None:
        raise RpcError(INVALID_PARAMS, 'Resource not found', {'uri': params.get('uri')})
    return {'contents': [found]}


def _resource_templates(_params, _version):
    return {'resourceTemplates': []}


def _prompts_list(_params, _version):
    import assistant_guide
    return {'prompts': assistant_guide.prompts()}


def _prompts_get(params, _version):
    import assistant_guide
    try:
        found = assistant_guide.prompt(params.get('name'), params.get('arguments') or {})
    except ValueError as exc:
        raise RpcError(INVALID_PARAMS, str(exc))
    if found is None:
        raise RpcError(INVALID_PARAMS, f"Unknown prompt: {params.get('name')}")
    return found


_SHARED = {
    'tools/list': _tools_list, 'tools/call': _tools_call,
    'resources/list': _resources_list, 'resources/read': _resources_read,
    'resources/templates/list': _resource_templates,
    'prompts/list': _prompts_list, 'prompts/get': _prompts_get,
}
_LEGACY_ONLY = {'initialize': _initialize, 'ping': lambda _p, _v: {}}
_MODERN_ONLY = {'server/discover': _discover}
_CACHEABLE = {'server/discover', 'tools/list', 'prompts/list', 'resources/list',
              'resources/templates/list', 'resources/read'}


def _answer(method, params, version):
    modern = version in MODERN
    run = _SHARED.get(method) or (_MODERN_ONLY if modern else _LEGACY_ONLY).get(method)
    if run is None:
        raise RpcError(METHOD_NOT_FOUND, f'Method not found: {method}', status=404 if modern else 200)
    result = run(params, version)
    if modern:
        result = {'resultType': 'complete', **result}
        result['_meta'] = {**(result.get('_meta') or {}), _META + 'serverInfo': server_info()}
        if method in _CACHEABLE:
            result.update({'ttlMs': _LIST_TTL_MS, 'cacheScope': 'public'})
    return result


def handle(raw, headers):
    """One POST's body and its headers (a case-insensitive .get). Returns
    (HTTP status, the answer or None when there is nothing to say)."""
    msg_id = None
    try:
        try:
            msg = json.loads(raw)
        except (ValueError, UnicodeDecodeError, RecursionError):
            raise RpcError(PARSE_ERROR, 'The body is not JSON', status=400)
        if not isinstance(msg, dict) or msg.get('jsonrpc') != '2.0':
            raise RpcError(INVALID_REQUEST, 'One JSON-RPC 2.0 message at a time', status=400)
        method = msg.get('method')
        if not isinstance(method, str):
            # an answer to something: the server never asks anything
            if 'result' in msg or 'error' in msg:
                return 202, None
            raise RpcError(INVALID_REQUEST, 'No method', status=400)
        if 'id' not in msg:
            return 202, None                # a notification: nothing here waits for one
        if not _is_id(msg['id']):
            raise RpcError(INVALID_REQUEST, 'The id must be a string or a number', status=400)
        msg_id = msg['id']
        params = msg.get('params')
        if params is None:
            params = {}
        if not isinstance(params, dict):
            raise RpcError(INVALID_PARAMS, 'params must be an object', status=400)
        version = _version_of(headers, method, params)
        result = _answer(method, params, version)
        return 200, {'jsonrpc': '2.0', 'id': msg_id, 'result': result}
    except RpcError as exc:
        return exc.status, error_body(exc.code, exc.message, exc.data, msg_id)
    except Exception as exc:
        import traceback
        from app import log_event
        log_event('assistant_request_failed', {'error': f'{type(exc).__name__}: {exc}',
                                               'traceback': traceback.format_exc()}, level='error')
        return 200, error_body(INTERNAL_ERROR, f'Internal error: {type(exc).__name__}', None, msg_id)

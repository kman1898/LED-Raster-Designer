"""
Who may talk to the app as an assistant (/mcp), and what the page needs for
its Connect an assistant window (/api/assistant/...).

/mcp is refused, whatever the LAN setting, to anybody but a program on this
computer that carries the key:

1. another computer: 403 (routes_dialog _is_same_machine);
2. a web page: any Origin, Referer or Sec-Fetch-Site that is not the app's
   own, and a Host that is not this computer's name for itself: 403. No
   answer ever carries a CORS header, so a page could not read one either;
3. anything at all while the connection is off: 403;
4. no key, or another one: 401.

The windows' routes answer the pages on this computer only. They hand the
key to that page, which shows it to the person who has to copy it.
"""
import json
import os
import re

from flask import Blueprint, Response, jsonify, request

import assistant_bundle
import assistant_link
import assistant_tools
import i18n
import mcp_server
import show_file
from app import log_event, socketio
from routes_dialog import _is_same_machine, foreign_page_reason, log_foreign_page, write_to_disk

mcp_bp = Blueprint('mcp', __name__)

BODY_MAX = 1024 * 1024

OFF_TEXT = ('The connection is off. In LED Raster Designer, open Help, Connect an assistant, '
            'and turn it on.')
KEY_TEXT = ('The key is missing or not the right one. In LED Raster Designer, open Help, '
            'Connect an assistant, and copy it from there.')


def _say(status, body, headers=None):
    res = Response(json.dumps(body, ensure_ascii=False), status=status, mimetype='application/json')
    res.headers['Cache-Control'] = 'no-store'
    for k, v in (headers or {}).items():
        res.headers[k] = v
    return res


def _refuse(status, text, headers=None):
    # outside the codes the protocol keeps for itself
    return _say(status, mcp_server.error_body(-31000 - status, text), headers)


def _key_sent():
    kind, _, key = (request.headers.get('Authorization') or '').partition(' ')
    return key.strip() if kind.lower() == 'bearer' else None


@mcp_bp.route('/mcp', methods=['POST', 'GET', 'DELETE', 'PUT', 'PATCH', 'OPTIONS'], provide_automatic_options=False)
def mcp():
    if not _is_same_machine(request.remote_addr or ''):
        log_foreign_page('assistant_rejected_remote', 'remote')
        return _refuse(403, 'Only a program on the computer running the app can use this.')
    reason = foreign_page_reason()
    if reason:
        log_foreign_page('assistant_rejected_foreign_page', reason)
        return _refuse(403, 'A web page cannot use this.')
    if not assistant_link.is_on():
        return _refuse(403, OFF_TEXT)
    if not assistant_link.key_matches(_key_sent()):
        log_foreign_page('assistant_rejected_key', 'key')
        return _refuse(401, KEY_TEXT, {'WWW-Authenticate': 'Bearer'})
    if request.method != 'POST':
        # no stream to open, and no session to end
        return _refuse(405, 'Send a POST.', {'Allow': 'POST'})
    if request.mimetype != 'application/json':
        return _refuse(415, 'Send application/json.')
    if request.content_length is None:
        return _refuse(411, 'Say how long the body is.')
    if request.content_length > BODY_MAX:
        return _refuse(413, 'The request is too long.')
    raw = request.get_data()
    assistant_tools.note_client(_client_name(raw))
    status, body = mcp_server.handle(raw, request.headers)
    if body is None:
        return Response(status=status)
    return _say(status, body)


def _client_name(raw):
    """What the program calls itself, for the window's "last used by"."""
    try:
        params = json.loads(raw).get('params')
        about = params.get('clientInfo') or (params.get('_meta') or {}).get('io.modelcontextprotocol/clientInfo')
        return about.get('title') or about.get('name')
    except (ValueError, AttributeError, RecursionError):
        return None


# ── The window, and the page's answers ────────────────────────────────────

MSG_THIS_COMPUTER = i18n.say('An assistant is connected on the computer running the app.')


@mcp_bp.before_request
def _this_computer():
    # a page from another site is refused before this (app.py refuse_foreign_pages)
    if request.path.startswith('/api/') and not _is_same_machine(request.remote_addr or ''):
        log_event('assistant_page_rejected_remote', {'remote_addr': request.remote_addr, 'path': request.path})
        return jsonify({'ok': False, 'error': MSG_THIS_COMPUTER}), 403


def _address():
    return assistant_link.address() or f'{request.scheme}://{request.host}/mcp'


def _state():
    on = assistant_link.is_on()
    return {'ok': True, 'on': on, 'url': _address(), 'key': assistant_link.key() if on else None,
            'every_tool': assistant_link.every_tool(), 'last': assistant_tools.last_client()}


@mcp_bp.route('/api/assistant', methods=['GET'])
def assistant_state():
    return jsonify(_state())


@mcp_bp.route('/api/assistant', methods=['POST'])
def assistant_set():
    """{"on": true or false}, {"every_tool": true or false} or {"new_key": true}."""
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    if isinstance(data.get('on'), bool):
        if assistant_link.address() is None:
            # started some other way than by a launcher (app.run_server)
            assistant_link.serving(request.host.rsplit(':', 1)[0].strip('[]'),
                                   request.environ.get('SERVER_PORT'), request.is_secure)
        written = assistant_link.set_on(data['on'])
        log_event('assistant_on' if data['on'] else 'assistant_off', {'written': written})
    elif isinstance(data.get('every_tool'), bool):
        written = assistant_link.set_every_tool(data['every_tool'])
        log_event('assistant_every_tool', {'every': data['every_tool'], 'written': written})
    elif data.get('new_key') is True:
        written = assistant_link.new_key()
        log_event('assistant_new_key', {'written': written})
    else:
        return jsonify({'ok': False, 'error': i18n.say('Nothing to change was sent.')}), 400
    return jsonify({**_state(), 'written': written})


@mcp_bp.route('/api/assistant/connector', methods=['GET'])
def assistant_connector():
    """The connector file, made now (assistant_bundle.py)."""
    body = assistant_bundle.build()
    log_event('assistant_connector_made', {'bytes': len(body)})
    return Response(body, mimetype='application/zip', headers={'Cache-Control': 'no-store'})


@mcp_bp.route('/api/assistant/answer', methods=['POST'])
def assistant_answer():
    """The page's answer to an 'assistant_call' (assistant_tools ask_page)."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'ok': False}), 400
    heard = assistant_tools.page_answered(request.headers.get('X-LRD-Page') or '', data.get('id'),
                                          {'result': data.get('result'), 'error': data.get('error')})
    return jsonify({'ok': heard})


@mcp_bp.route('/api/assistant/show-file', methods=['GET'])
def assistant_show_file():
    """The open show's own file, for the question before it is saved over."""
    return jsonify({'path': show_file.own_file()})


@mcp_bp.route('/api/assistant/show-file', methods=['POST'])
def assistant_save_show():
    """Save the show over its own file, once the person allowed it: {path},
    the one they were asked about. No other path is taken."""
    path = (request.get_json(silent=True) or {}).get('path')
    if not path or path != show_file.own_file():
        return jsonify({'ok': False, 'error': i18n.say('The show has no file of its own to save over.')}), 409
    return jsonify(show_file.save_show(over=path))


# What the app's own exports are saved as.
EXPORT_ENDINGS = {'.pdf', '.xlsx', '.csv', '.png', '.svg', '.psd', '.obj', '.mtl', '.xml'}
_NOT_A_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]|^[\s.]|[\s.]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)', re.IGNORECASE)


def _export_path(name):
    """Where an export of that name goes: a file in the folder the app's own
    Save window starts in for this show, never another. None for a name that
    is none, or where the show has no folder yet."""
    folder = show_file.export_start()
    if (not folder or not isinstance(name, str) or len(name) > 200 or _NOT_A_NAME.search(name)
            or os.path.splitext(name)[1].lower() not in EXPORT_ENDINGS):
        return None
    return os.path.join(folder, name)


@mcp_bp.route('/api/assistant/export', methods=['GET'])
def assistant_export_folder():
    return jsonify({'folder': show_file.export_start()})


@mcp_bp.route('/api/assistant/export/there', methods=['POST'])
def assistant_export_there():
    """Which of {names} are in that folder already, for the question before
    they are written over."""
    names = (request.get_json(silent=True) or {}).get('names')
    names = names if isinstance(names, list) else []
    return jsonify({'there': [n for n in names if (path := _export_path(n)) and os.path.lexists(path)]})


@mcp_bp.route('/api/assistant/export', methods=['POST'])
def assistant_export():
    """Write one export the page made: the form's `file`, called `name`. One
    that is there already only with `over`, once the person allowed it."""
    sent, name = request.files.get('file'), request.form.get('name')
    path = _export_path(name)
    if sent is None or path is None:
        log_event('assistant_export_refused', {'name': str(name)[:200]})
        return jsonify({'ok': False, 'error': i18n.say('That is not a file this app exports.')}), 400
    if os.path.lexists(path) and request.form.get('over') != '1':
        return jsonify({'ok': False, 'error': i18n.say('A file of that name is there already.')}), 409
    try:
        size = write_to_disk(path, sent.read())
    except OSError as err:
        log_event('assistant_export_failed', {'path': path, 'error': str(err)})
        return jsonify({'ok': False, 'error': str(err)}), 500
    show_file.note_export(os.path.dirname(path))
    log_event('assistant_export', {'path': path, 'bytes': size})
    return jsonify({'ok': True})


@mcp_bp.route('/api/assistant/allow', methods=['POST'])
def assistant_allow():
    """"Allow until I quit", for one kind of question."""
    kind = (request.get_json(silent=True) or {}).get('kind')
    if not isinstance(kind, str) or not kind or len(kind) > 40:
        return jsonify({'ok': False}), 400
    assistant_link.allow_until_quit(kind)
    log_event('assistant_allowed_until_quit', {'kind': kind})
    return jsonify({'ok': True})


@socketio.on('assistant_page')
def _assistant_page(data):
    """A designer page is open, or came to the front. One on another
    computer is never asked for anything."""
    if _is_same_machine(request.remote_addr or '') and isinstance(data, dict):
        assistant_tools.page_here(request.sid, data.get('page'), data.get('run'), data.get('front') is True)


@socketio.on('assistant_waiting')
def _assistant_waiting(data):
    if isinstance(data, dict):
        assistant_tools.page_waits(request.sid, data.get('id'), data.get('seconds'))

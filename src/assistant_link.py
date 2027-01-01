"""
The connection an assistant (an MCP client on this computer) comes in by:
is it on, the key every request carries, and the address it finds the app at.

Off until the person turns it on (Help > Connect an assistant). What is kept
is one small file in the launcher's settings folder, assistant.json:

    {"on": true, "key": "...", "url": "http://127.0.0.1:8050/mcp",
     "pid": 1234, "version": "1.8.0", "every_tool": false}

The connector script (assistant_connector/server/index.js) reads the same
file before every request, so an app started again, on another port even,
just works. The key outlives a restart and turning the connection off, so a
program set up once stays set up; New key ends it for every one of them.
every_tool: the person wants every tool on the list a program is given, not
the short one (assistant_finder.py). The key is never logged and never goes to a page on another computer
(routes_mcp).
"""
import atexit
import hmac
import json
import os
import secrets
import threading
import time

FILE_NAME = 'assistant.json'
FILE = None            # the tests' own; None: in the launcher's settings folder

_lock = threading.RLock()
_state = None          # {'on', 'key', 'every_tool'}, read from the file once
_serving = {'url': None}
# What "Allow until I quit" was answered to, this run of the app only.
_allowed = set()


def file_path():
    if FILE:
        return FILE
    from launcher_settings import get_config_dir
    return os.path.join(get_config_dir(), FILE_NAME)


def _read():
    try:
        with open(file_path(), 'r', encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        data = {}
    return data if isinstance(data, dict) else {}


def _load():
    global _state
    with _lock:
        if _state is None:
            data = _read()
            key = data.get('key')
            _state = {'on': data.get('on') is True and bool(key),
                      'key': key if isinstance(key, str) and len(key) >= 32 else None,
                      'every_tool': data.get('every_tool') is True}
            if not _state['key']:
                _state['on'] = False
        return _state


def _write():
    """True when the file is written. A program reading it at that moment
    can hold it on Windows, so it is tried a few times."""
    from updater import get_current_version
    data = {'on': _load()['on'], 'key': _load()['key'], 'url': _serving['url'],
            'pid': os.getpid() if _serving['url'] else None, 'version': get_current_version(),
            'every_tool': _load()['every_tool']}
    target = file_path()
    try:
        # only this person's own account may read the key
        fd = os.open(target + '.tmp', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            json.dump(data, f, indent=1)
    except OSError:
        return False
    for _ in range(20):
        try:
            os.replace(target + '.tmp', target)
            return True
        except OSError:
            time.sleep(0.05)
    return False


def reset():
    """As a fresh run of the app finds it (the tests)."""
    global _state
    with _lock:
        _state = None
        _serving['url'] = None
        _allowed.clear()


def is_on():
    return _load()['on']


def key():
    return _load()['key']


def every_tool():
    return _load()['every_tool']


def set_every_tool(every):
    """List every tool, or the short list. True when it was written down."""
    with _lock:
        _load()['every_tool'] = bool(every)
        return _write()


def key_matches(sent):
    """Compared in constant time; no key made yet matches nothing."""
    mine = key()
    if not mine or not isinstance(sent, str):
        return False
    return hmac.compare_digest(mine.encode('utf-8'), sent.encode('utf-8', 'replace'))


def set_on(on):
    """Turn the connection on or off. True when it was written down."""
    with _lock:
        state = _load()
        if on and not state['key']:
            state['key'] = secrets.token_urlsafe(32)
        state['on'] = bool(on)
        if not on:
            _allowed.clear()
        return _write()


def new_key():
    """A new key: every program that had the old one is out."""
    with _lock:
        _load()['key'] = secrets.token_urlsafe(32)
        _allowed.clear()
        return _write()


def serving(host, port, secure=False):
    """The server is about to listen: where an assistant reaches it. Every
    interface, or none named, is this computer's own loopback address."""
    name = host if host and host not in ('0.0.0.0', '::') else '127.0.0.1'
    if ':' in name:
        name = f'[{name}]'
    with _lock:
        _serving['url'] = f"http{'s' if secure else ''}://{name}:{port}/mcp"
        # nothing is written on a computer where nobody ever turned it on
        if _load()['key']:
            _write()


@atexit.register
def stopped():
    """The app is quitting: the address no longer answers."""
    with _lock:
        if not _serving['url']:
            return
        _serving['url'] = None
        # another copy of the app started since keeps its own address
        if _state and _state['key'] and _read().get('pid') == os.getpid():
            _write()


def address():
    return _serving['url']


# ── "Allow until I quit" ──────────────────────────────────────────────────

def allow_until_quit(kind):
    with _lock:
        _allowed.add(kind)


def allowed():
    with _lock:
        return sorted(_allowed)

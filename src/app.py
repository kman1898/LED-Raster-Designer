from flask import Flask, request, jsonify, send_from_directory
from flask_socketio import SocketIO, emit
import atexit
import itertools
import json
import math
import re
import uuid
import time
import os
import sys
import datetime
import platform
import subprocess
import threading
from PIL import Image
import i18n
import log_diff
import port_assignment

# v0.8.7: Pillow's default decompression-bomb guard refuses images larger
# than ~89 megapixels. Our PSD scale feature legitimately produces images
# up to PSD's 30000×30000 limit (~900 megapixels), and the input is our
# own renderer (no untrusted file path). Disable the guard so high-scale
# PSD exports don't fail with "Image size exceeds limit ... could be
# decompression bomb DOS attack".
Image.MAX_IMAGE_PIXELS = None


# Support PyInstaller --onedir bundle: resolve templates/static from _MEIPASS
if getattr(sys, 'frozen', False):
    BASE_DIR = sys._MEIPASS
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__,
            template_folder=os.path.join(BASE_DIR, 'templates'),
            static_folder=os.path.join(BASE_DIR, 'static'))
app.config['SECRET_KEY'] = 'led-raster-designer-secret'
app.json = i18n.json_provider(app)


def _socket_origin_allowed(origin, environ):
    # A page's socket only from the app's own pages: one on another site
    # would hear the whole show on connect (routes_dialog
    # socket_origin_allowed; imported here, as the routes import this
    # module).
    from routes_dialog import socket_origin_allowed
    return socket_origin_allowed(origin, environ)


socketio = SocketIO(app, cors_allowed_origins=_socket_origin_allowed)


# Every socket message goes out as a SNAPSHOT of what it carries. The
# routes emit the live project (or a live layer of it), and Socket.IO walks
# that structure in Python before it encodes it (packet.data_is_binary).
# Requests run on threads, so a layer save landing during that walk changed
# a dict mid-iteration: "RuntimeError: dictionary changed size during
# iteration", and the route that emitted answered 500 with its own work
# already stored (1.7.0 CI: a pin release after Custom went on, raced by
# the screen's save, left the pins in place). json.dumps encodes in C
# without letting another thread in, so its text is one consistent moment;
# the copy read back from it belongs to this emit alone. Data JSON cannot
# carry (none today) goes out as it was.
_socketio_emit = socketio.emit


def _emit_snapshot(event, *args, **kwargs):
    if args:
        try:
            data = json.loads(json.dumps(args[0]))
            # (a tuple is a message of several parts, and stays one)
            args = (tuple(data) if isinstance(args[0], tuple) else data,) + args[1:]
        except (TypeError, ValueError):
            pass
    return _socketio_emit(event, *args, **kwargs)


socketio.emit = _emit_snapshot
APP_NAME = 'LED Raster Designer'


def _user_data_paths():
    """Return (log_dir, presets_dir).

    For a FROZEN build we write to the OS-standard per-user locations so the
    .app bundle stays read-only / notarizable and can simply be dropped into
    /Applications (it never writes next to itself, which previously forced a
    containing folder and broke writing from /Applications). Running from
    source keeps logs/presets next to the script for easy dev access.
    """
    frozen = getattr(sys, 'frozen', False)
    home = os.path.expanduser('~')
    if frozen and sys.platform == 'darwin':
        # macOS standard: ~/Library/Logs/<App> and ~/Library/Application Support/<App>
        log_dir = os.path.join(home, 'Library', 'Logs', APP_NAME)
        presets_dir = os.path.join(home, 'Library', 'Application Support', APP_NAME, 'presets')
    elif frozen and sys.platform == 'win32':
        base = os.environ.get('LOCALAPPDATA') or os.path.join(home, 'AppData', 'Local')
        log_dir = os.path.join(base, APP_NAME, 'logs')
        presets_dir = os.path.join(base, APP_NAME, 'presets')
    elif frozen:
        # Linux frozen: XDG state/data dirs
        state = os.environ.get('XDG_STATE_HOME') or os.path.join(home, '.local', 'state')
        data = os.environ.get('XDG_DATA_HOME') or os.path.join(home, '.local', 'share')
        log_dir = os.path.join(state, APP_NAME, 'logs')
        presets_dir = os.path.join(data, APP_NAME, 'presets')
    else:
        d = os.path.dirname(os.path.abspath(__file__))
        log_dir = os.path.join(d, 'logs')
        presets_dir = os.path.join(d, 'presets')
    return log_dir, presets_dir


LOG_DIR_PATH, PRESETS_DIR_PATH = _user_data_paths()
LOG_FILE_PATH = os.path.join(LOG_DIR_PATH, 'led_raster_designer.log')
LOG_MAX_BYTES = 20 * 1024 * 1024
LOG_BACKUPS = 2
os.makedirs(LOG_DIR_PATH, exist_ok=True)
os.environ['_LRD_LOG_DIR'] = LOG_DIR_PATH
print(f'[LED Raster Designer] Log directory: {LOG_DIR_PATH}')

os.makedirs(PRESETS_DIR_PATH, exist_ok=True)
print(f'[LED Raster Designer] Presets directory: {PRESETS_DIR_PATH}')

def prune_log_files():
    try:
        if not os.path.isdir(LOG_DIR_PATH):
            return

        timestamp_archives = []
        legacy_candidates = []
        for name in os.listdir(LOG_DIR_PATH):
            if not name.startswith('led_raster_designer'):
                continue
            full_path = os.path.join(LOG_DIR_PATH, name)
            if os.path.abspath(full_path) == os.path.abspath(LOG_FILE_PATH):
                continue
            if name.startswith('led_raster_designer_') and name.endswith('.log'):
                timestamp_archives.append(full_path)
            else:
                legacy_candidates.append(full_path)

        for path in legacy_candidates:
            try:
                os.remove(path)
            except Exception:
                pass

        timestamp_archives.sort(reverse=True)
        for path in timestamp_archives[LOG_BACKUPS:]:
            try:
                os.remove(path)
            except Exception:
                pass
    except Exception:
        pass

def rotate_logs():
    try:
        if not os.path.exists(LOG_FILE_PATH):
            prune_log_files()
            return
        if os.path.getsize(LOG_FILE_PATH) <= LOG_MAX_BYTES:
            prune_log_files()
            return
        ts = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
        archive_path = os.path.join(LOG_DIR_PATH, f'led_raster_designer_{ts}.log')
        suffix = 1
        while os.path.exists(archive_path):
            archive_path = os.path.join(LOG_DIR_PATH, f'led_raster_designer_{ts}_{suffix}.log')
            suffix += 1
        os.replace(LOG_FILE_PATH, archive_path)
        prune_log_files()
    except Exception:
        pass

def _migrate_screen_half_flags_to_panel_states(layer, panel_states):
    """Convert legacy screen-level halfFirstColumn/halfLastColumn/halfFirstRow/
    halfLastRow flags into per-panel halfTile values stamped onto panel_states.

    panel_states is keyed by (row, col) tuples so state survives grid resizes.

    Mutates panel_states in place and returns it.
    """
    rows = int(layer.get('rows', 0) or 0)
    cols = int(layer.get('columns', 0) or 0)
    if rows <= 0 or cols <= 0:
        return panel_states
    if panel_states is None:
        panel_states = {}
    half_first_col = bool(layer.get('halfFirstColumn', False))
    half_last_col = bool(layer.get('halfLastColumn', False))
    half_first_row = bool(layer.get('halfFirstRow', False))
    half_last_row = bool(layer.get('halfLastRow', False))
    if not (half_first_col or half_last_col or half_first_row or half_last_row):
        return panel_states
    for r in range(rows):
        for c in range(cols):
            key = (r, c)
            state = panel_states.setdefault(key, {})
            if state.get('halfTile') in ('width', 'height'):
                continue
            if (half_first_row and r == 0) or (half_last_row and r == rows - 1):
                state['halfTile'] = 'height'
            elif (half_first_col and c == 0) or (half_last_col and c == cols - 1):
                state['halfTile'] = 'width'
    # Clear the legacy flags so they don't double-apply on subsequent rebuilds
    layer['halfFirstColumn'] = False
    layer['halfLastColumn'] = False
    layer['halfFirstRow'] = False
    layer['halfLastRow'] = False
    return panel_states


def _build_panels(layer, panel_states=None):
    rows = int(layer.get('rows', 0) or 0)
    cols = int(layer.get('columns', 0) or 0)
    offset_x = float(layer.get('offset_x', 0) or 0)
    offset_y = float(layer.get('offset_y', 0) or 0)
    cabinet_width = float(layer.get('cabinet_width', 0) or 0)
    cabinet_height = float(layer.get('cabinet_height', 0) or 0)

    # One-time migration of legacy screen-level half flags into per-panel state.
    panel_states = _migrate_screen_half_flags_to_panel_states(layer, panel_states or {})

    def _half_at(r, c):
        ps = panel_states.get((r, c), {}) if panel_states else {}
        return ps.get('halfTile', 'none')

    # Per-panel width/height, half-tiles render at half cabinet size.
    def panel_w(r, c):
        return cabinet_width / 2 if _half_at(r, c) == 'width' else cabinet_width

    def panel_h(r, c):
        return cabinet_height / 2 if _half_at(r, c) == 'height' else cabinet_height

    # Column width = max width across all panels in that column. Row height = max
    # across the row. So a row where every panel is half-height collapses to
    # half-height (matching the legacy halfFirstRow behavior); a mixed row stays
    # full-height with the half panels rendering shorter inside their slot.
    col_widths = []
    for c in range(cols):
        widths = [panel_w(r, c) for r in range(rows)] or [cabinet_width]
        col_widths.append(max(widths))
    row_heights = []
    for r in range(rows):
        heights = [panel_h(r, c) for c in range(cols)] or [cabinet_height]
        row_heights.append(max(heights))

    col_x = []
    x_cursor = offset_x
    for c in range(cols):
        col_x.append(x_cursor)
        x_cursor += col_widths[c]

    row_y = []
    y_cursor = offset_y
    for r in range(rows):
        row_y.append(y_cursor)
        y_cursor += row_heights[r]

    # Helper: is the panel at (r, c) a visible (non-hidden) cabinet?
    def _has_visible_neighbor(r, c):
        if r < 0 or r >= rows or c < 0 or c >= cols:
            return False
        ps = panel_states.get((r, c), {}) if panel_states else {}
        return not ps.get('hidden', False)

    panels = []
    panel_num = 1
    for r in range(rows):
        for c in range(cols):
            state = panel_states.get((r, c), {}) if panel_states else {}
            half_tile = state.get('halfTile', 'none')
            if half_tile not in ('width', 'height'):
                half_tile = 'none'

            pw = panel_w(r, c)
            ph = panel_h(r, c)
            slot_w = col_widths[c]
            slot_h = row_heights[r]
            x = col_x[c]
            y = row_y[r]

            # Anchor half-tiles to their neighbor side so the visible cabinet
            # connects to the rest of the wall, the "missing" half sits on
            # the wall's outer edge (no neighbor side), not between this
            # cabinet and its neighbor.
            if half_tile == 'height' and ph < slot_h:
                has_above = _has_visible_neighbor(r - 1, c)
                has_below = _has_visible_neighbor(r + 1, c)
                if not has_above and has_below:
                    # Missing half on top, anchor to bottom of slot.
                    y = row_y[r] + (slot_h - ph)
                # else: anchor to top (default; covers top-anchored top edges
                # and the interior/all-neighbors fallback).
            elif half_tile == 'width' and pw < slot_w:
                has_left = _has_visible_neighbor(r, c - 1)
                has_right = _has_visible_neighbor(r, c + 1)
                if not has_left and has_right:
                    # Missing half on left, anchor to right of slot.
                    x = col_x[c] + (slot_w - pw)
                # else: anchor to left (default).

            panel = {
                'id': panel_num,
                'number': panel_num,
                'row': r,
                'col': c,
                'x': x,
                'y': y,
                'width': pw,
                'height': ph,
                'blank': state.get('blank', False),
                'hidden': state.get('hidden', False),
                'halfTile': half_tile,
                'is_color1': (r + c) % 2 == 0
            }
            panels.append(panel)
            panel_num += 1
    return panels

def _layer_bounds(layer):
    panels = layer.get('panels') or []
    if panels:
        min_x = min(p.get('x', 0) for p in panels)
        min_y = min(p.get('y', 0) for p in panels)
        max_x = max((p.get('x', 0) + p.get('width', 0)) for p in panels)
        max_y = max((p.get('y', 0) + p.get('height', 0)) for p in panels)
        return {
            'x': min_x,
            'y': min_y,
            'width': max(0, max_x - min_x),
            'height': max(0, max_y - min_y),
        }
    width = (layer.get('columns', 0) or 0) * (layer.get('cabinet_width', 0) or 0)
    height = (layer.get('rows', 0) or 0) * (layer.get('cabinet_height', 0) or 0)
    return {'x': layer.get('offset_x', 0), 'y': layer.get('offset_y', 0), 'width': width, 'height': height}

# ── The log writer ────────────────────────────────────────────────────────
#
# One JSON object a line, in the order written:
#   {"timestamp": "2026-11-18 14:02:11.482", "lvl": "info", "area": "data",
#    "source": "server", "action": "update_layer",
#    "msg": "Change Label Size: Screen 2 (#2) dataFlowLabelSize 47 to 48",
#    "details": {...}}
# timestamp is local time to the millisecond; lvl (debug, info, warn,
# error), area and msg come from log_diff unless the caller names them.
# The keys every older reader used (timestamp, source, action, details)
# are unchanged.
#
# Repeated lines fold (log_diff.default_fold_key, or a caller's `fold`):
# the first is written at once, the ones that follow within a second are
# held, and the run ends as ONE line that says where it started and where
# it ended ("... 30 to 48 (18 steps, 1.4 s)"). A held spinner wrote five
# lines a tick before (2026-11-18 audit).
LOG_LINE_MAX_BYTES = 8 * 1024
LOG_FOLD_WINDOW_S = 1.0
_log_lock = threading.RLock()
_log_folds = {}            # fold key -> the run being held
_log_fold_thread = None


def _log_now_text():
    return datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S.%f')[:-3]


def _log_cap(details):
    """details made to fit one line of LOG_LINE_MAX_BYTES: the biggest
    values give way first (a traceback keeps its end)."""
    text = json.dumps(details, ensure_ascii=False, default=str)
    if len(text.encode('utf-8')) <= LOG_LINE_MAX_BYTES - 400:
        return details
    if not isinstance(details, dict):
        return {'truncated': True, 'bytes': len(text)}
    out = dict(details)
    sizes = sorted(((len(json.dumps(v, ensure_ascii=False, default=str)), k) for k, v in out.items()),
                   reverse=True)
    for size, k in sizes:
        if size <= 300:
            break
        v = out[k]
        if isinstance(v, str) and k in ('traceback', 'stack', 'reason'):
            out[k] = '...' + v[-3000:]
        else:
            out[k] = log_diff.short(v, 300)
        text = json.dumps(out, ensure_ascii=False, default=str)
        if len(text.encode('utf-8')) <= LOG_LINE_MAX_BYTES - 400:
            out['truncated'] = True
            return out
    return {'truncated': True, 'bytes': len(text), 'keys': list(details.keys())[:30]}


def _log_write(ts, action, details, source, level, area, msg):
    payload = {
        'timestamp': ts,
        'lvl': level,
        'area': area,
        'source': source,
        'action': action,
        'msg': msg,
        'details': details,
    }
    line = json.dumps(payload, ensure_ascii=False, default=str)
    with _log_lock:
        os.makedirs(LOG_DIR_PATH, exist_ok=True)
        rotate_logs()
        with open(LOG_FILE_PATH, 'a', encoding='utf-8') as f:
            f.write(line + '\n')


def _log_flush_fold(key, keep_going=False):
    """Write the summary line of a held run, if it folded anything.

    keep_going (a warning or an error being written, log_event): the run
    is written as it stands and goes on, so the steps after the warning
    fold into one more line, never a new first line and a second run (a
    held spinner read as four lines when an unrelated error, a failed
    update check, landed in the middle of it: CI, 2026-12-02)."""
    run = _log_folds.pop(key, None)
    if run and keep_going:
        _log_folds[key] = {
            'first_ts': None, 'first_at': None, 'last_at': run['last_at'], 'steps': 0,
            'first_action': None, 'first': None, 'last_action': None, 'last': None,
            'counts': {}, 'source': run['source'], 'level': run['level'], 'area': run['area'],
            'last_msg': None, 'goes_on': True,
        }
    if run and run.get('goes_on') and run['steps'] == 1:
        # one step after a warning: it is a line of its own
        details = _log_cap(run['first'])
        text = run.get('last_msg') or log_diff.message(run['first_action'], details)
        _log_write(run['first_ts'], run['first_action'], details, run['source'], run['level'],
                   run['area'], text)
        return
    if not run or run['steps'] <= 1:
        return
    ms = int((run['last_at'] - run['first_at']) * 1000)
    action, details = log_diff.fold(run['first_action'], run['first'], run['last_action'],
                                    run['last'], run['steps'], ms, run['counts'])
    level = 'debug' if action == 'sync_echoes_folded' else run['level']
    area = 'sync' if action == 'sync_echoes_folded' else run['area']
    # A run whose lines carried their own message (a page's `msg`) reads
    # as its last one, with the steps it folded (2026-11-19).
    given = run.get('last_msg') if action != 'sync_echoes_folded' else None
    text = log_diff.message(action, dict(details, _msg=given) if given else details)
    _log_write(run['first_ts'], action, details, run['source'], level, area, text)


def flush_log(only_expired=False, keep_going=False):
    """Write every held run (only those a second quiet, when asked; going
    on after it, when asked)."""
    try:
        with _log_lock:
            now = time.monotonic()
            for key in list(_log_folds):
                run = _log_folds.get(key)
                if only_expired and run and now - run['last_at'] <= LOG_FOLD_WINDOW_S:
                    continue
                _log_flush_fold(key, keep_going=keep_going)
    except Exception:
        pass


def _log_fold_loop():
    while True:
        time.sleep(0.25)
        if _log_folds:
            flush_log(only_expired=True)


def _ensure_log_fold_thread():
    global _log_fold_thread
    if _log_fold_thread is None:
        _log_fold_thread = threading.Thread(target=_log_fold_loop, name='log-fold', daemon=True)
        _log_fold_thread.start()


atexit.register(flush_log)


def log_event(action, details=None, source='server', *, level=None, area=None, msg=None, fold=None):
    """Write one line to the app log.

    level / area / msg override what log_diff works out from the event's
    name and details. `fold` names the run a repeated line folds into
    (None: log_diff's default for the event; False: never folded). A
    page's line may carry the same as details._lvl, _area, _msg, _fold.
    """
    try:
        details = details if details is not None else {}
        if isinstance(details, dict) and any(k in details for k in ('_lvl', '_area', '_msg', '_fold')):
            details = dict(details)
            level = level or details.pop('_lvl', None)
            area = area or details.pop('_area', None)
            msg = msg or details.pop('_msg', None)
            given_fold = details.pop('_fold', None)
            if fold is None and given_fold:
                fold = f'{source}:{details.get("page")}:{given_fold}'
        details = log_diff.scrub(details)
        if level not in log_diff.LEVELS:
            level = log_diff.level_for(action, details)
        if area not in log_diff.AREAS:
            area = log_diff.area_for(action, details)
        if fold is None:
            fold = log_diff.default_fold_key(action, details, source)
        ts = _log_now_text()
        with _log_lock:
            # A warning or an error is read with what led to it: every run
            # still held is written first, and goes on after it.
            if level in ('warn', 'error') and _log_folds:
                flush_log(keep_going=True)
                # the warning's own run, if it folds, starts again with it
                if fold and (_log_folds.get(fold) or {}).get('goes_on'):
                    _log_folds.pop(fold, None)
            if fold:
                now = time.monotonic()
                run = _log_folds.get(fold)
                if run and run.get('goes_on') and run['steps'] == 0 \
                        and now - run['last_at'] <= LOG_FOLD_WINDOW_S:
                    # the first step after a warning: held, not written
                    run.update({'first_ts': ts, 'first_at': now, 'last_at': now, 'steps': 1,
                                'first_action': action, 'first': details,
                                'last_action': action, 'last': details,
                                'counts': {action: 1}, 'level': level, 'area': area,
                                'last_msg': msg if isinstance(msg, str) and msg else None})
                    return
                if run and now - run['last_at'] <= LOG_FOLD_WINDOW_S:
                    run['steps'] += 1
                    run['last'] = details
                    run['last_action'] = action
                    run['last_at'] = now
                    run['last_msg'] = msg if isinstance(msg, str) and msg else None
                    run['counts'][action] = run['counts'].get(action, 0) + 1
                    return
                if run:
                    _log_flush_fold(fold)
                _log_folds[fold] = {
                    'first_ts': ts, 'first_at': now, 'last_at': now, 'steps': 1,
                    'first_action': action, 'first': details,
                    'last_action': action, 'last': details,
                    'counts': {action: 1}, 'source': source, 'level': level, 'area': area,
                    'last_msg': msg if isinstance(msg, str) and msg else None,
                }
                _ensure_log_fold_thread()
            details = _log_cap(details)
            if not isinstance(msg, str) or not msg:
                msg = log_diff.message(action, details)
            _log_write(ts, action, details, source, level, area, msg)
    except Exception:
        pass

@app.before_request
def log_request():
    try:
        # Skip logging static files, the log endpoint, and routine API calls to reduce noise
        # The individual API handlers log their own meaningful events
        if request.path == '/api/log' or request.path.startswith('/static/'):
            return
        if request.path == '/' :
            log_event('http_request', {
                'method': request.method,
                'path': request.path,
                'remote_addr': request.remote_addr
            })
    except Exception:
        pass


# ── Only the app's own pages read or change the show ──────────────────
#
# Every /api/ route reads or changes the show, the computer it runs on, or
# both. A page on any other site, open in a browser on this computer or on
# the LAN, can send requests to the app, and a form or a body-less POST
# goes without the browser asking first: File > New, Quit, Install update,
# a file written to disk. And a site whose name is pointed at this
# computer after its page loaded reads every answer. So each request is
# asked what the browser says sent it and which Host it names
# (routes_dialog page_reason), and one from anywhere but the app's own
# pages is refused with a 403 and a log line. The page HTML (the app, the
# IDM phone page, the output window) and its static files stay open: a
# link or a QR code from anywhere opens the app, and the pages hold no show
# until they ask these routes for it. The page log has its own check,
# which counts refusals rather than logging each (routes_logs client_log).
@app.before_request
def refuse_foreign_pages():
    path = request.path
    if not path.startswith('/api/') or path == '/api/log':
        return None
    from routes_dialog import foreign_page_reason, log_foreign_page
    reason = foreign_page_reason()
    if not reason:
        return None
    log_foreign_page('request_rejected_foreign_page', reason)
    return jsonify({'ok': False, 'error': "Only the app's own pages can use this."}), 403


@app.errorhandler(Exception)
def handle_unhandled_exception(e):
    """Catch all unhandled exceptions and log them to the log file."""
    import traceback
    from werkzeug.exceptions import HTTPException
    # A request the server refused on purpose (405 a wrong method, 400 a
    # body that is not JSON, 415 ...) keeps its own status: answered as a
    # 500 it read as the server breaking, and a page that sent a request
    # the wrong way could not tell that from a crash.
    if isinstance(e, HTTPException):
        if request and request.path.startswith('/api/'):
            return jsonify({'error': e.description or e.name}), e.code
        return e
    error_detail = traceback.format_exc()
    log_event('unhandled_exception', {
        'error': str(e),
        'type': type(e).__name__,
        'path': request.path if request else 'unknown',
        'method': request.method if request else 'unknown',
        'traceback': error_detail,
    })
    return jsonify({'error': i18n.say('Internal server error: {why}', why=type(e).__name__)}), 500


@app.errorhandler(404)
def handle_not_found(e):
    """Log 404s for API routes (helps catch typos in client code)."""
    if request.path.startswith('/api/'):
        log_event('api_not_found', {
            'path': request.path,
            'method': request.method,
        })
        return jsonify({'error': i18n.say('Not found: {path}', path=request.path)}), 404
    return e

# Unique session ID generated on server start - changes each time server restarts
SERVER_SESSION_ID = str(uuid.uuid4())
SERVER_START_TIME = int(time.time() * 1000)  # milliseconds

# Counter for unique layer IDs - never reuses IDs
next_layer_id = 1

# Multi-canvas (v0.8) support. The project file format gains a `canvases`
# array, a `format_version` string, and an `active_canvas_id`. v0.7 projects
# are auto-migrated on load. Slice 1 is additive only, root-level
# raster_width/raster_height/show_raster_*/perspectives are still written so
# the existing single-canvas client keeps working until later slices switch
# the source-of-truth to per-canvas fields.
CURRENT_FORMAT_VERSION = "0.8"
DEFAULT_CANVAS_PALETTE = [
    "#4A90E2", "#F5A623", "#7ED321", "#BD10E0",
    "#D0021B", "#50E3C2", "#F8E71C", "#9013FE",
]


def _make_default_canvas(project, idx=0):
    """Build a canvas dict from a project's current root-level raster fields.

    Used both when constructing a fresh project (idx=0) and when migrating a
    v0.7 project. The canvas inherits the project's existing raster /
    perspective values so the migration is loss-free.
    """
    return {
        'id': f'c{idx + 1}',
        'name': f'Canvas {idx + 1}',
        'color': DEFAULT_CANVAS_PALETTE[idx % len(DEFAULT_CANVAS_PALETTE)],
        'workspace_x': 0,
        'workspace_y': 0,
        'raster_width': project.get('raster_width', 1920),
        'raster_height': project.get('raster_height', 1080),
        'show_raster_width': project.get(
            'show_raster_width', project.get('raster_width', 1920)
        ),
        'show_raster_height': project.get(
            'show_raster_height', project.get('raster_height', 1080)
        ),
        'data_flow_perspective': project.get('data_flow_perspective', 'front'),
        'power_perspective': project.get('power_perspective', 'front'),
        'visible': True,
    }


def _migrate_to_v0_8(project):
    """Idempotent additive migrator from v0.7 to v0.8.

    - If the project already declares format_version 0.8 AND has canvases AND
      every layer has a canvas_id, this is a no-op.
    - Otherwise: build a default canvas from the project's existing raster
      fields, assign every layer to it, set format_version/active_canvas_id.
      Root-level raster fields are intentionally left in place, Slice 1 is
      additive so the existing single-canvas client keeps reading them.

    Returns (project, did_migrate). did_migrate is True only when the
    structure actually changed, so callers can avoid noisy log spam.
    """
    if not isinstance(project, dict):
        return project, False
    canvases = project.get('canvases')
    layers = project.get('layers') or []
    has_canvases = isinstance(canvases, list) and len(canvases) > 0
    all_layers_assigned = all(
        isinstance(l, dict) and l.get('canvas_id') for l in layers
    )
    if (
        project.get('format_version') == CURRENT_FORMAT_VERSION
        and has_canvases
        and all_layers_assigned
    ):
        return project, False

    if not has_canvases:
        canvas = _make_default_canvas(project, 0)
        project['canvases'] = [canvas]
        project['active_canvas_id'] = canvas['id']
    else:
        # Canvases exist but format_version may be older or layers unassigned.
        if not project.get('active_canvas_id'):
            project['active_canvas_id'] = project['canvases'][0]['id']

    default_canvas_id = project['canvases'][0]['id']
    for layer in layers:
        if isinstance(layer, dict) and not layer.get('canvas_id'):
            layer['canvas_id'] = default_canvas_id

    project['format_version'] = CURRENT_FORMAT_VERSION
    _mirror_active_canvas_to_root(project)
    return project, True


def _mirror_active_canvas_to_root(project):
    """Slice 6 compatibility shim.

    Source-of-truth for raster fields moved to the per-canvas object. The
    server keeps writing the mirrored values back onto the project root
    (raster_width, raster_height, show_raster_*, *_perspective) so that:
      - Older test code reading project['raster_width'] keeps working.
      - A client that hasn't yet upgraded to per-canvas reads still sees
        sane numbers (the active canvas's raster).
      - The PNG / PDF / PSD export paths (which still read root raster
        for the export size) keep working until they're rewritten per
        canvas in a later slice.

    No-op on projects with no canvases (pre-Slice-1 legacy state).
    """
    if not isinstance(project, dict):
        return project
    canvases = project.get('canvases') or []
    if not canvases:
        return project
    active_id = project.get('active_canvas_id')
    active = next((c for c in canvases if isinstance(c, dict) and c.get('id') == active_id), None)
    if active is None:
        active = canvases[0]
    for key in (
        'raster_width', 'raster_height',
        'show_raster_width', 'show_raster_height',
        'data_flow_perspective', 'power_perspective',
    ):
        val = active.get(key)
        if val is not None:
            project[key] = val
    return project


def canvas_size_text(canvas):
    """A canvas's Pixel Map and Show Look sizes, as the log writes them:
    ('3840x2160', '3840x2160')."""
    def num(key, fallback=None):
        try:
            return int(canvas.get(key) or (canvas.get(fallback) if fallback else 0) or 0)
        except (TypeError, ValueError):
            return 0
    return (f"{num('raster_width')}x{num('raster_height')}",
            f"{num('show_raster_width', 'raster_width')}x{num('show_raster_height', 'raster_height')}")


def canvas_sizes_of(project):
    """{canvas id: canvas_size_text} for every canvas of PROJECT."""
    canvases = (project or {}).get('canvases') if isinstance(project, dict) else None
    return {c.get('id'): canvas_size_text(c) for c in (canvases or [])
            if isinstance(c, dict) and c.get('id')}


def log_canvas_size_changes(before, project, reason):
    """One canvas_size_changed line for each canvas of PROJECT whose size
    differs from BEFORE (a canvas_sizes_of map): the id, both sizes and
    the route or pass that changed it. Canvas sizes change only when the
    person sets them, so every change says where it came from
    (2026-11-18: Canvas 1 went from 3840 x 2160 to 1920 x 1080 and the log
    had no size in it at all)."""
    for cid, now in canvas_sizes_of(project).items():
        was = (before or {}).get(cid)
        if was is None or was == now:
            continue
        log_event('canvas_size_changed', {
            'id': cid, 'from': was[0], 'to': now[0],
            'show_from': was[1], 'show_to': now[1], 'reason': reason,
        })


def _build_initial_project():
    """Build the in-memory project dict used at app startup and by /new."""
    project = {
        'name': 'Untitled Project',
        'raster_width': 1920,
        'raster_height': 1080,
        # Show Look has its own raster size, defaults to the same as the
        # processor raster so existing projects open identically. The Show
        # Look raster is used as the export canvas size for the Show Look /
        # Data / Power views (which all render at the show position).
        'show_raster_width': 1920,
        'show_raster_height': 1080,
        # Wiring view perspective per tab. 'front' shows the layout as the
        # audience sees it (matching Show Look). 'back' horizontally mirrors
        # the geometry so the techs working behind the wall see it from their
        # perspective. Labels stay readable in either view. Per-tab so a Data
        # tech and a Power tech can configure independently.
        'data_flow_perspective': 'front',
        'power_perspective': 'front',
        'layers': [],
        # v0.11.0: screen groups. Same shape as `canvases`: an array of
        # {id, name, layer_ids} objects, with membership mirrored onto each
        # member layer as `group_id`. Empty on a fresh project; a group only
        # exists once the user makes one.
        'groups': [],
        # Monotonic group-id counter, saved with the project. See
        # sync_next_group_seq: a freed id is never reused, so an undo that
        # resurrects a deleted group cannot collide with a newer one.
        'next_group_seq': 1,
        # Beaches (2026-09-08): the positions a show is pulled to, kept as a
        # LIST on the project in pull-sheet / binder order, picked from
        # everywhere (a screen's Beach, a distro's, a breakout box's). Same
        # shape and same counter discipline as groups - see _normalize_beaches.
        'beaches': [],
        'next_beach_seq': 1,
        # Port attachment state, born with the project so the funnel can
        # tell a new project from a file saved before auto-numbering was
        # retired (2026-09-03): a project WITHOUT this key is a pre-ruling
        # file, and retire_auto freezes its auto-drawn ports into pins once.
        # A project born with the stamp never goes near that path, which is
        # what keeps an undo snapshot of a fresh project from being mistaken
        # for a legacy file and "migrated" onto pins nobody placed.
        port_assignment.STATE_KEY: port_assignment.new_state(),
        # The power rules this project's screens are laid out by (5: the
        # rulings of 2026-11-12, 110V screens read as 120V, 2026-12-04, a
        # screen on no distro packs to its full Amperage, 2026-12-17, and
        # the Amperage holds a plugged screen's circuits too, 2026-12-27;
        # app-power-sources.js POWER_RULES). A show file with a lower figure,
        # or none, was saved before them, and opening it keeps each screen's
        # circuits as they were laid out until that screen's power is
        # edited (keepOldPowerRules). Born here, so a new project never
        # reads as an older show.
        'powerRules': 5,
        'is_pristine': True,
    }
    # Pre-populate v0.8 fields so a fresh project already passes the
    # migrator as a no-op. Root raster fields are still present for the
    # client's current single-canvas code paths.
    _migrate_to_v0_8(project)
    return project


current_project = _build_initial_project()

# THE ORDER OF THE PROCESSOR TREE'S ANSWERS. Every reply that carries the
# tree takes the next number BEFORE it reads the tree, so a reply with a
# higher number was read from a tree at least as new. The page keeps the
# newest it has applied and drops an older answer that arrives after it -
# a read sent before a rename and answered after the rename's own reply put
# the old name back on the page (2026-10-30). `boot` changes with the
# server, so a restarted server's numbers starting over are not taken for
# stale ones.
_PROCESSOR_STAMP_BOOT = uuid.uuid4().hex[:12]
# itertools.count's next() is one atomic step, so two request threads never
# take the same number.
_processor_stamps = itertools.count(1)


def processor_state_stamp():
    return {'boot': _PROCESSOR_STAMP_BOOT, 'n': next(_processor_stamps)}

# Add a default layer on startup
def initialize_default_layer():
    """Add a default layer when the app starts"""
    if len(current_project['layers']) == 0:
        default_layer = create_layer(
            name='Screen1',
            columns=8,
            rows=5,
            cabinet_width=128,
            cabinet_height=128,
            offset_x=0,
            offset_y=0
        )
        # Assign to the active canvas. _build_initial_project / migrator
        # guarantees at least one canvas exists at this point.
        canvases = current_project.get('canvases') or []
        if canvases:
            default_layer['canvas_id'] = current_project.get(
                'active_canvas_id', canvases[0]['id']
            )
        normalize_power_breakout(default_layer)
        current_project['layers'].append(default_layer)


# ── Power breakout invariant (user ruling, 2026-09-22) ─────────────────────
#
# Every screen carries a breakout its voltage allows, and the server holds
# that invariant itself: no route stores or serves a screen layer whose
# powerBreakoutType is missing, empty, unknown or ineligible. The rule is the
# client's normalizePowerBreakout (app-power.js) rung for rung, so the two
# copies of a screen can never disagree on the plug its paperwork names.
#
# Eligibility (user ruling, 2026-09-22): at 0 < V <= 120 a screen runs
# Multi -> True1, powerCON or Edison; above 120 V Edison is out; the L21-30
# box (3 x 208 V) is 208 V exactly; a blank / non-numeric voltage restricts
# only the L21-30. Nothing is extrapolated past what the ruling names.
#
# The write-in order for a screen whose stored choice fails that gate:
#   1. a stored ELIGIBLE choice stands - it is somebody's paperwork;
#   2. the Preferences breakout (server_preferences['breakoutType'], the key
#      the client's applyNewScreenPowerPreferences reads) when the screen's
#      voltage allows it - "if 208 is default then True1 is default, but
#      that should be set in preferences" (user, 2026-09-22);
#   3. only then the voltage class default: Edison at or below 120 V, True1
#      above (and True1 for a blank voltage).
POWER_BREAKOUT_IDS = (
    'soca-true1', 'soca-powercon', 'soca-edison', 'soca-l620',
    'l2130-true1', 'l2130-powercon',
    # the L21-30 Edison box: six 120V Edison circuits, two per leg
    'l2130-edison',
)
# Mirrors getPreferencesDefaults().breakoutType in app-preferences.js - the
# breakout a client with no saved preference reads - so a server that has
# never been handed the preferences (a fresh install, the test client) falls
# back to the same rung the browser does. tests/test_breakout_invariant.py
# pins the two literals together.
PREF_DEFAULT_BREAKOUT = 'soca-true1'


# JavaScript's parseFloat, as a regex over a string: StrWhiteSpace (the ES
# WhiteSpace and LineTerminator sets - NOT Python's \s, which also takes
# \x1c-\x1f), an optional sign, then the longest StrDecimalLiteral prefix:
# 'Infinity' (case-sensitive) or ASCII digits with an optional fraction and
# exponent ([0-9], never \d - JS does not read Arabic-Indic digits). Whatever
# follows the prefix is ignored ('208V' is 208); no prefix is NaN.
_JS_WHITESPACE = ('\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029'
                  '\u202f\u205f\u3000\ufeff')
_JS_FLOAT_PREFIX = re.compile(
    '^[' + _JS_WHITESPACE + r']*([+-]?(?:Infinity|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?))')


def _power_voltage_number(value):
    """The voltage as the client's voltageNumber (app-power.js) reads it,
    so the two copies of a screen agree on its breakout. A string is read
    the way JavaScript parseFloat reads it - leading whitespace, a sign, a
    leading number ('208V' and '208 V' and '208,0' are 208; '1_000' is 1;
    '0x10' is 0; 'abc' and '' are NaN) - and a number is itself. Anything
    else (None, a bool, a list, a dict) is no voltage, and so is a result
    that is not finite ('Infinity', '1e400'): 0, which restricts only the
    L21-30. tests/test_breakout_invariant.py drives one table through both
    readers."""
    if value is None or isinstance(value, bool):
        return 0.0
    if isinstance(value, (int, float)):
        try:
            v = float(value)
        except OverflowError:
            return 0.0
    elif isinstance(value, str):
        m = _JS_FLOAT_PREFIX.match(value)
        if not m:
            return 0.0
        v = float(m.group(1))
    else:
        return 0.0
    if not math.isfinite(v):
        return 0.0
    return v


def power_breakout_eligible(breakout_id, voltage):
    """Whether breakout `breakout_id` may sit on a screen at `voltage`."""
    bid = breakout_id if isinstance(breakout_id, str) else ''
    if bid not in POWER_BREAKOUT_IDS:
        return False
    v = _power_voltage_number(voltage)
    if 0 < v <= 120:
        return bid in ('soca-true1', 'soca-powercon', 'soca-edison', 'l2130-edison')
    if bid in ('soca-edison', 'l2130-edison'):
        return v <= 0
    if bid.startswith('l2130-'):
        return v == 208
    return True


def default_power_breakout(voltage):
    """Rung 3: the voltage class default - Edison for 0 < V <= 120, True1
    otherwise."""
    v = _power_voltage_number(voltage)
    return 'soca-edison' if 0 < v <= 120 else 'soca-true1'


def preferred_power_breakout(voltage, prefs=None):
    """Rungs 2 and 3: the Preferences breakout when the voltage allows it,
    else the class default. `prefs` defaults to the live server preferences;
    a preferences record with no breakoutType key reads the client's shipped
    default, while one holding a blank or unknown id falls to rung 3."""
    if prefs is None:
        prefs = server_preferences
    want = PREF_DEFAULT_BREAKOUT
    if isinstance(prefs, dict) and 'breakoutType' in prefs:
        want = prefs.get('breakoutType')
    if power_breakout_eligible(want, voltage):
        return want
    return default_power_breakout(voltage)


def normalize_power_breakout(layer, prefs=None):
    """Write an eligible powerBreakoutType onto a screen layer that lacks one.
    A stored eligible choice is never touched. Returns True when it wrote.
    Non-screen layers (image, text) are left alone."""
    if not isinstance(layer, dict):
        return False
    if (layer.get('type') or 'screen') != 'screen':
        return False
    if power_breakout_eligible(layer.get('powerBreakoutType'), layer.get('powerVoltage')):
        return False
    layer['powerBreakoutType'] = preferred_power_breakout(layer.get('powerVoltage'), prefs)
    return True


# A COPY of a screen never carries its feeds (owner ruling, 2026-09-23:
# "they can't carry over because then they would be duplicates on the same
# multi or processor"). These six per-multi stores name the run from a
# distro to the screen - which box (powerSocaDistro), which slot on it
# (powerSocaNumber - the shared-box key, meaningless without the distro),
# which legs and breaker position on that box (powerSocaPhasePos /
# powerSocaPhaseOffset - the phase balance of that distro's load), what the
# multi is called in the show (powerSocaNames) and how long its home run is
# (powerSocaLengths) - and the cable typed on each circuit (powerCircuitCables,
# the "25' True1" off the box's tail: the feed's paperwork, owner 2026-10-17).
# A copy is fed by a fresh drop, so it starts with none of them. What
# describes the screen's OWN plan stays: the circuit boundaries its multis
# split at (powerSocaSplits), the splitter groups (powerSplitters), the
# keying stamp (powerSocaKeying) and the bracket toggle - like the voltage,
# the breakout, the colors and the drawn runs.
#
# The data side has no twin on the layer: a screen's card ports are pins in
# project['port_assignments'] keyed by layer id, and a copy has a new id
# nothing has pinned yet, so it simply has none.
#
# The browser's Duplicate / Paste / Duplicate Group payloads follow the
# same list (SCREEN_FEED_KEYS, app-clipboard.js); the server-side clones
# (duplicate_canvas, the duplicate-to-canvas branch of move_layer_to_canvas)
# are deep copies and drop them here.
COPIED_SCREEN_FEED_KEYS = (
    'powerSocaDistro', 'powerSocaNumber', 'powerSocaPhasePos',
    'powerSocaPhaseOffset', 'powerSocaNames', 'powerSocaLengths',
    'powerCircuitCables',
    # where another kind of source takes over the screen's circuits (a drop
    # from a distro, app-power-sources.js): a feed, so a copy starts without
    'powerSources',
)


def strip_copied_feeds(layer):
    """Drop every feed key from a freshly cloned screen layer, in place.
    Returns the names it removed. Non-screen layers are left alone."""
    if not isinstance(layer, dict):
        return []
    if (layer.get('type') or 'screen') != 'screen':
        return []
    # A copy is never a mirror either (mirror a screen, 2026-10-30): the
    # source's copy outputs carry ONE mirror, and the copy would claim the
    # same sockets. Not a feed key - it is the screen's data setting - so
    # it goes without being reported among them.
    layer.pop('dataMirrorOf', None)
    # Nor does it keep an older show's circuits as they were laid out
    # (app-power-sources.js powerOldRules): a copy is a new screen.
    layer.pop('powerOldRules', None)
    return [k for k in COPIED_SCREEN_FEED_KEYS if layer.pop(k, None) is not None]


# ── 3D view (app-stage3d.js) ─────────────────────────────────────────────
# A screen's place on the stage lives on the layer as `stage3d`:
#   {x, y, z}            the middle of its bottom edge, in mm (Y up, +Z
#                        toward the audience): Y is the bottom edge's
#                        height, 0 on the floor (2026-11-09)
#   {pitch, yaw, roll}   degrees, turned about that same point
#   jointsCol            the Curve's angle at each joint between two
#                        columns {"<joint index>": degrees}; joint i sits
#                        between column i and i + 1. Joints, curves and
#                        corners are between columns only, never rows
#                        (owner, 2026-11-10), and the Curve on the
#                        Header/Footer tab is what writes them. The first
#                        1.7.0 betas also kept curveCol, curveRow and
#                        jointsRow: they are dropped here, on save and on
#                        load, so such a screen opens flat between its rows.
#   pivot                'bottom': x, y and z are the bottom middle. A
#                        block without it was saved by the first 1.7.0
#                        betas, whose x, y and z were the screen's center;
#                        the client reads it as that and moves it to the
#                        bottom middle by the screen's own shape and turn
#                        (app-stage3d.js s3dResolve), so it stands where it
#                        stood. The marker is kept as it came, never added
#                        here - only the client knows the screen's shape.
# Every curve joint is held to +/-STAGE3D_JOINT_LIMIT degrees, the most a
# curve lock bends (owner, 2026-11-10); a corner's 90 is riggingCorners,
# never held to it. A layer without the
# key is placed by the client from its Show Look position, so older files
# load unchanged. The project keeps the last camera (`stage3dCamera`), the
# length units the panel shows (`stage3dUnits`; none saved = the show's
# cable unit), the floor grid switch
# (`stage3dGrid`), the header and footer bars switch (`stage3dBars`) and
# the Add corners switch (`stage3dCorners`, off unless saved on); those
# are view state and are written by their own
# route (routes_project.py), never by the layer PUT.
STAGE3D_JOINT_LIMIT = 20.0
STAGE3D_UNITS = ('ft', 'm')
STAGE3D_PIVOT = 'bottom'


def _stage3d_number(value, default=0.0):
    """`value` as a finite float, or `default` (bools are not numbers)."""
    if isinstance(value, bool):
        return default
    try:
        f = float(value)
    except (TypeError, ValueError):
        return default
    if math.isnan(f) or math.isinf(f):
        return default
    return f


def _stage3d_joint(value):
    f = _stage3d_number(value, 0.0)
    return max(-STAGE3D_JOINT_LIMIT, min(STAGE3D_JOINT_LIMIT, f))


def sanitize_stage3d(value):
    """The `stage3d` block held to its shape: the six placement figures as
    finite numbers, the Curve's column angles held to the joint limit with
    their keys as non-negative integer strings, the bottom pivot marker
    kept when it is exactly 'bottom', anything else (the first betas'
    curveCol, curveRow and jointsRow among it) dropped. None when `value`
    is not a dict (the key is then removed). Idempotent - the client's own
    copy of this rule (app-stage3d.js s3dSanitize) produces the same block,
    so a restore never re-adopts."""
    if not isinstance(value, dict):
        return None
    out = {}
    for key in ('x', 'y', 'z', 'pitch', 'yaw', 'roll'):
        out[key] = _stage3d_number(value.get(key), 0.0)
    if value.get('pivot') == STAGE3D_PIVOT:
        out['pivot'] = STAGE3D_PIVOT
    raw = value.get('jointsCol')
    joints = {}
    if isinstance(raw, dict):
        for idx, deg in raw.items():
            text = str(idx).strip()
            if not text.isdigit():
                continue
            if isinstance(deg, bool) or _stage3d_number(deg, None) is None:
                continue
            joints[str(int(text))] = _stage3d_joint(deg)
    out['jointsCol'] = joints
    return out


def normalize_stage3d(project):
    """Run sanitize_stage3d over every layer that carries the key (the load
    and save funnels). Returns the ids it changed."""
    changed = []
    layers = project.get('layers') if isinstance(project, dict) else None
    for layer in (layers or []):
        if not isinstance(layer, dict) or 'stage3d' not in layer:
            continue
        clean = sanitize_stage3d(layer.get('stage3d'))
        if clean is None:
            layer.pop('stage3d', None)
            changed.append(layer.get('id'))
        elif clean != layer.get('stage3d'):
            layer['stage3d'] = clean
            changed.append(layer.get('id'))
    return changed


def sanitize_stage3d_camera(value):
    """The saved 3D camera: mode ('perspective' | 'ortho'), position and
    target as three finite numbers each, zoom a positive number. None when
    `value` is not a dict or a vector is unusable."""
    if not isinstance(value, dict):
        return None

    def vec(raw):
        if not isinstance(raw, (list, tuple)) or len(raw) != 3:
            return None
        nums = [_stage3d_number(v, None) for v in raw]
        return None if any(n is None for n in nums) else nums

    position = vec(value.get('position'))
    target = vec(value.get('target'))
    if position is None or target is None:
        return None
    zoom = _stage3d_number(value.get('zoom'), 1.0)
    return {
        'mode': 'ortho' if value.get('mode') == 'ortho' else 'perspective',
        'position': position,
        'target': target,
        'zoom': zoom if zoom > 0 else 1.0,
    }


# ── IDM Locator (app-idm-locator.js) ──────────────────────────────────────
# A cabinet is built from modules; the crew marks the bad one and the mark
# shows on the wall through Output to Display. Each screen keeps it as
#   idm: {modulesX, modulesY, marks: {"col,row,mx,my": {style, color}},
#         swapped: {"col,row,mx,my": {style, color, n}}}
# modulesX / modulesY  modules across and down in ONE cabinet, 1..64 each
#                      (1 x 1, the default: the whole cabinet is one module)
# marks                keyed by the cabinet's grid column and row and the
#                      module's column and row inside the FULL cabinet;
#                      style 'color' (a fill) or 'x' (corner to corner),
#                      color '#rrggbb'
# swapped              the modules checked Swapped on the swap list (owner,
#                      2026-11-24): the mark as it was, off the wall and off
#                      the open list, with `n` its place in the order they
#                      were checked (the newest the highest), so the Swapped
#                      list runs newest first and an uncheck puts the very
#                      mark back. A module is never in both: a new mark on
#                      it takes it off the Swapped list. The key is there
#                      only when something is swapped, so a show from
#                      before it loads (and saves) exactly as it was.
# A module is cabinet px / modules, the remainder spread so no module is a
# fractional pixel (edges at floor(k * px / n)). A half cabinet keeps the
# modules that fall inside it, laid from the side that meets the wall. A
# blanked cabinet has no modules. A layer without the key is 1 x 1 with no
# marks, so older files load unchanged. The client's copy of these rules
# (app-idm-locator.js / canvas-idm.js) gives the same answer, so a restore
# never comes back "repaired".
IDM_MAX_MODULES = 64
IDM_DEFAULT_COLOR = '#ff1a1a'
# The highest order number a Swapped entry keeps (a whole number the
# browser holds exactly).
IDM_SWAPPED_N_MAX = 2 ** 31 - 1
_IDM_HEX6 = re.compile(r'^#?([0-9a-fA-F]{6})$')
_IDM_HEX3 = re.compile(r'^#?([0-9a-fA-F]{3})$')


def _idm_count(value):
    """Modules on one axis: an integer 1..IDM_MAX_MODULES (1 when unusable)."""
    if isinstance(value, bool) or value is None:
        return 1
    try:
        f = float(value)
    except (TypeError, ValueError):
        return 1
    if math.isnan(f) or math.isinf(f):
        return 1
    return max(1, min(IDM_MAX_MODULES, int(f)))


def idm_color(value):
    """'#rrggbb' (lower case), or None when `value` is not a color."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    m = _IDM_HEX6.match(text)
    if m:
        return '#' + m.group(1).lower()
    m = _IDM_HEX3.match(text)
    if m:
        return '#' + ''.join(ch * 2 for ch in m.group(1)).lower()
    return None


def _idm_round(value):
    """Math.round for the non-negative sizes this deals in (Python's round
    is banker's rounding and would disagree with the browser at .5)."""
    try:
        return int(math.floor(float(value or 0) + 0.5))
    except (TypeError, ValueError):
        return 0


def _idm_edges(total, n):
    return [(total * k) // n for k in range(n + 1)]


def _idm_blank(panel):
    return bool(panel.get('hidden')) or bool(panel.get('blank'))


def idm_module_cells(layer, panel, modules_x, modules_y, visible_at=None):
    """The modules of one cabinet as [(mx, my, x, y, w, h)], in the screen's
    own (processor) pixels, clipped to the cabinet as drawn. Empty for a
    blanked cabinet. `visible_at(row, col)` answers whether a neighbor is a
    shown cabinet (half-cabinet anchoring, as _build_panels decides it)."""
    if not isinstance(panel, dict) or _idm_blank(panel):
        return []
    full_w = _idm_round(layer.get('cabinet_width'))
    full_h = _idm_round(layer.get('cabinet_height'))
    if full_w <= 0 or full_h <= 0:
        return []
    px = float(panel.get('x', 0) or 0)
    py = float(panel.get('y', 0) or 0)
    pw = float(panel.get('width', 0) or 0)
    ph = float(panel.get('height', 0) or 0)
    if pw <= 0 or ph <= 0:
        return []
    row = panel.get('row', 0) or 0
    col = panel.get('col', 0) or 0
    seen = visible_at or (lambda r, c: False)
    half = panel.get('halfTile')
    ox, oy = px, py
    # The full cabinet the half is cut from sits on the side that meets the
    # wall: the cut is on the free edge.
    if half == 'width' and pw < full_w and not seen(row, col - 1) and seen(row, col + 1):
        ox = px + pw - full_w
    if half == 'height' and ph < full_h and not seen(row - 1, col) and seen(row + 1, col):
        oy = py + ph - full_h
    ex = _idm_edges(full_w, modules_x)
    ey = _idm_edges(full_h, modules_y)
    cells = []
    for my in range(modules_y):
        y0 = max(py, oy + ey[my])
        y1 = min(py + ph, oy + ey[my + 1])
        if y1 - y0 <= 1e-6:
            continue
        for mx in range(modules_x):
            x0 = max(px, ox + ex[mx])
            x1 = min(px + pw, ox + ex[mx + 1])
            if x1 - x0 <= 1e-6:
                continue
            cells.append((mx, my, x0, y0, x1 - x0, y1 - y0))
    return cells


def idm_module_keys(layer, modules_x, modules_y):
    """Every markable module of `layer` as "col,row,mx,my"."""
    panels = [p for p in (layer.get('panels') or []) if isinstance(p, dict)]
    shown = {(p.get('row', 0), p.get('col', 0)) for p in panels if not p.get('hidden')}

    def visible_at(r, c):
        return (r, c) in shown

    keys = set()
    for p in panels:
        for (mx, my, _x, _y, _w, _h) in idm_module_cells(layer, p, modules_x, modules_y, visible_at):
            keys.add(f"{p.get('col', 0)},{p.get('row', 0)},{mx},{my}")
    return keys


def _idm_key(value):
    parts = str(value).split(',')
    if len(parts) != 4:
        return None
    out = []
    for part in parts:
        text = part.strip()
        if not text.isdigit():
            return None
        out.append(int(text))
    return ','.join(str(n) for n in out)


def sanitize_idm(value, layer):
    """The `idm` block held to its shape against `layer`'s cabinets: module
    counts as integers 1..64, every mark on a module that exists (inside the
    cabinet grid, inside the module grid, not on a blanked cabinet), style
    'color' or 'x', color '#rrggbb' and nothing else. The Swapped entries
    the same, each with its order number `n` (a whole number from 1), never
    on a module that is marked, and the key only when one is left. None
    when `value` is not a dict or the layer is not a screen (the key is then
    removed). Idempotent."""
    if not isinstance(value, dict) or not isinstance(layer, dict):
        return None
    if (layer.get('type') or 'screen') != 'screen':
        return None
    modules_x = _idm_count(value.get('modulesX'))
    modules_y = _idm_count(value.get('modulesY'))
    marks = {}
    valid = None
    raw = value.get('marks')
    if isinstance(raw, dict) and raw:
        valid = idm_module_keys(layer, modules_x, modules_y)
        for key, mark in raw.items():
            k = _idm_key(key)
            if k is None or k not in valid or not isinstance(mark, dict):
                continue
            marks[k] = {
                'style': 'x' if mark.get('style') == 'x' else 'color',
                'color': idm_color(mark.get('color')) or IDM_DEFAULT_COLOR,
            }
    swapped = {}
    raw = value.get('swapped')
    if isinstance(raw, dict) and raw:
        if valid is None:
            valid = idm_module_keys(layer, modules_x, modules_y)
        for key, entry in raw.items():
            k = _idm_key(key)
            if k is None or k not in valid or k in marks or not isinstance(entry, dict):
                continue
            n = entry.get('n')
            n = n if isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= IDM_SWAPPED_N_MAX else 1
            swapped[k] = {
                'style': 'x' if entry.get('style') == 'x' else 'color',
                'color': idm_color(entry.get('color')) or IDM_DEFAULT_COLOR,
                'n': n,
            }
    out = {'modulesX': modules_x, 'modulesY': modules_y, 'marks': marks}
    if swapped:
        out['swapped'] = swapped
    return out


def normalize_idm_layer(layer):
    """sanitize_idm on one layer, in place. True when it changed anything.
    Every route that reshapes a screen's cabinets or modules ends here, so
    the stored IDM highlight is checked against the screen as well: one on
    a module this screen no longer has is cleared (prune_idm_highlight_on)."""
    prune_idm_highlight_on(layer)
    if not isinstance(layer, dict) or 'idm' not in layer:
        return False
    clean = sanitize_idm(layer.get('idm'), layer)
    if clean is None:
        layer.pop('idm', None)
        return True
    if clean != layer.get('idm'):
        layer['idm'] = clean
        return True
    return False


def normalize_idm(project):
    """normalize_idm_layer over every layer (the load and save funnels).
    Returns the ids it changed."""
    layers = project.get('layers') if isinstance(project, dict) else None
    return [layer.get('id') for layer in (layers or []) if normalize_idm_layer(layer)]


def strip_copied_idm_marks(layer):
    """A copy of a screen is a different physical wall: it keeps the module
    layout and starts with no marks. In place; non-screens are left alone."""
    if not isinstance(layer, dict) or (layer.get('type') or 'screen') != 'screen':
        return
    idm = layer.get('idm')
    if isinstance(idm, dict):
        layer['idm'] = {'modulesX': _idm_count(idm.get('modulesX')),
                        'modulesY': _idm_count(idm.get('modulesY')),
                        'marks': {}}


# The IDM Locator tab draws every screen in ONE solid field color (the crew
# puts it on the wall to find dead pixels and bad modules), with a border
# style that says where the modules and cabinets meet. The project keeps it as
#   idmField: {color: '#rrggbb', border: 'shade' | 'lines' | 'ticks' | 'none',
#              moduleIds: bool}
# moduleIds draws each module's label (the screen's Cabinet ID style over
# the cabinet's own module grid, as seen from the front) in the app and on
# the wall; off when false or missing.
# View state, not an edit: written by its own route (routes_project.py), told
# to every client on the LAN, never an undo step. A project without the key
# draws white with shaded borders and no module numbers.
#
# The tab's Colors, one set for the whole show, each key present only when
# the crew chose something (missing = Auto, drawn exactly as before):
#   labelColor        '#rrggbb'  the Module ID labels
#   moduleEdgeColor   '#rrggbb'  Lines and Ticks module edges
#   cabinetEdgeColor  '#rrggbb'  the Border color: Lines and Ticks cabinet
#                                edges, the Shade style's module rings
#   shade             '#rrggbb' or a whole percent 0..100 of the field: the
#                     Shade style's second (alternate) level
#   markPresets       ['#rrggbb', ...] the saved mark colors beside the
#                     mark swatch (missing = IDM_MARK_PRESETS_DEFAULT; an
#                     empty list is the crew's own choice and stays empty)
#   rowsFrom          {"<screen id>": 'top' | 'bottom'}: how the swap list
#                     counts each screen's cabinet rows (owner, 2026-11-24:
#                     a ground-stacked wall is counted up from the floor).
#                     Only the screens someone switched; any other screen
#                     reads its default from its Header/Footer side (a
#                     footer, ground stacked: bottom; a header or neither:
#                     top), so an older show opens on the defaults.
IDM_FIELD_BORDERS = ('shade', 'lines', 'ticks', 'none')
IDM_FIELD_DEFAULT = {'color': '#ffffff', 'border': 'shade', 'moduleIds': False}
# The one color the field never takes: pure black (see sanitize_idm_field).
IDM_FIELD_NO_BLACK = '#000000'
IDM_FIELD_COLOUR_KEYS = ('labelColor', 'moduleEdgeColor', 'cabinetEdgeColor')
IDM_MARK_PRESETS_DEFAULT = ('#ff1a1a', '#ffff00', '#00ffff', '#ff00ff', '#ff8000')
IDM_MARK_PRESETS_MAX = 12
IDM_ROWS_FROM = ('top', 'bottom')
IDM_ROWS_FROM_MAX = 2000


def idm_shade_level(value):
    """The Shade style's second level: '#rrggbb', or a whole percent 0..100
    (rounded half up, as the client rounds). None for anything else - Auto."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        if not math.isfinite(value) or value < 0 or value > 100:
            return None
        return int(math.floor(value + 0.5))
    return idm_color(value)


def idm_rows_from(value):
    """The swap list's Rows from picks: {"<screen id>": 'top' | 'bottom'},
    a key a whole number (as text), anything else dropped, at most
    IDM_ROWS_FROM_MAX. None when `value` is not a dict."""
    if not isinstance(value, dict):
        return None
    out = {}
    for key, pick in value.items():
        text = str(key).strip()
        if not (text.isascii() and text.isdigit()) or pick not in IDM_ROWS_FROM:
            continue
        out[str(int(text))] = pick
        if len(out) >= IDM_ROWS_FROM_MAX:
            break
    return out


def idm_mark_presets(value):
    """The saved mark colors: a list of '#rrggbb', junk and repeats
    dropped, at most IDM_MARK_PRESETS_MAX. None when `value` is not a list."""
    if not isinstance(value, list):
        return None
    out = []
    for item in value:
        c = idm_color(item)
        if c and c not in out:
            out.append(c)
        if len(out) >= IDM_MARK_PRESETS_MAX:
            break
    return out


def sanitize_idm_field(value):
    """The field block held to its shape: color '#rrggbb' (white when it is
    not a color), border one of IDM_FIELD_BORDERS (shade otherwise),
    moduleIds a bool (only a real true turns it on), and the Colors above
    kept only when usable (anything else is Auto and leaves no key). None
    when `value` is not a dict. Idempotent."""
    if not isinstance(value, dict):
        return None
    border = value.get('border')
    color = idm_color(value.get('color'))
    # A pure black field was the Black field color, held only for what
    # Swap mode does now (owner, 2026-11-24): it is gone, and a show saved
    # with it opens on the default field.
    if color == IDM_FIELD_NO_BLACK:
        color = None
    out = {
        'color': color or IDM_FIELD_DEFAULT['color'],
        'border': border if border in IDM_FIELD_BORDERS else IDM_FIELD_DEFAULT['border'],
        'moduleIds': value.get('moduleIds') is True,
    }
    for key in IDM_FIELD_COLOUR_KEYS:
        c = idm_color(value.get(key))
        if c:
            out[key] = c
    shade = idm_shade_level(value.get('shade'))
    if shade is not None:
        out['shade'] = shade
    presets = idm_mark_presets(value.get('markPresets'))
    if presets is not None:
        out['markPresets'] = presets
    rows = idm_rows_from(value.get('rowsFrom'))
    if rows:
        out['rowsFrom'] = rows
    # The tab's Match Show Look checkbox: 'hung' draws every screen as Show Look does (its
    # Show Look rotation); anything else is the Pixel Map look, which
    # leaves no key.
    if value.get('look') == 'hung':
        out['look'] = 'hung'
    return out


def normalize_idm_field(project):
    """sanitize_idm_field on the project's block, in place (the load and save
    funnels). A block that is not a dict is removed. True when it changed."""
    if not isinstance(project, dict) or 'idmField' not in project:
        return False
    clean = sanitize_idm_field(project.get('idmField'))
    if clean is None:
        project.pop('idmField', None)
        return True
    if clean != project.get('idmField'):
        project['idmField'] = clean
        return True
    return False


def sanitize_idm_highlight(value):
    """The module the IDM Locator's live highlight sits on, as one client
    sends it to be passed on to the others: {layerId, key, origin}, key
    "col,row,mx,my"; {layerId: None, key: None} clears it. None when the
    payload is not usable (nothing is passed on). What the project keeps of
    it is idm_highlight_stored."""
    if not isinstance(value, dict):
        return None
    origin = value.get('origin')
    origin = origin[:64] if isinstance(origin, str) else ''
    key = value.get('key')
    layer_id = value.get('layerId')
    if key is None and layer_id is None:
        return {'layerId': None, 'key': None, 'origin': origin}
    if isinstance(layer_id, bool) or not isinstance(layer_id, int):
        return None
    clean_key = _idm_key(key) if isinstance(key, str) else None
    if clean_key is None:
        return None
    return {'layerId': layer_id, 'key': clean_key, 'origin': origin}


# The live highlight is kept on the project too, so a client that connects
# or reloads later - a tablet joining at the wall, the machine driving the
# output - shows it at once, and a saved show opens with it:
#   idmHighlight: {layerId, key: "col,row,mx,my"} | None
# View state like idmField: written by the `idm_highlight` socket event (the
# last mover wins) and by a file load or undo carrying the one on screen,
# never an undo step, and it leaves a pristine project pristine. A save
# (POST /api/project) never writes it - the socket event is its writer. It
# only ever names a module that exists: a highlight whose screen, cabinet
# or module goes is cleared (prune_idm_highlight_on on every route that
# reshapes a screen, normalize_idm_highlight in the load and save funnels).


def _idm_layer_has_module(layer, key):
    """True when screen `layer` has the module `key` ("col,row,mx,my"): a
    shown, unblanked cabinet at col,row and a module mx,my inside it."""
    if not isinstance(layer, dict) or (layer.get('type') or 'screen') != 'screen':
        return False
    k = _idm_key(key) if isinstance(key, str) else None
    if k is None:
        return False
    col, row, mx, my = (int(n) for n in k.split(','))
    panels = [p for p in (layer.get('panels') or []) if isinstance(p, dict)]
    panel = next((p for p in panels
                  if (p.get('col', 0) or 0) == col and (p.get('row', 0) or 0) == row), None)
    if panel is None:
        return False
    shown = {(p.get('row', 0), p.get('col', 0)) for p in panels if not p.get('hidden')}
    idm = layer.get('idm') if isinstance(layer.get('idm'), dict) else {}
    cells = idm_module_cells(layer, panel, _idm_count(idm.get('modulesX')),
                             _idm_count(idm.get('modulesY')),
                             lambda r, c: (r, c) in shown)
    return any(c[0] == mx and c[1] == my for c in cells)


def idm_highlight_stored(value, project):
    """What the project keeps of a highlight: {layerId, key} on a module
    `project` has, else None (a clear, junk, or a module that is not
    there)."""
    if not isinstance(value, dict):
        return None
    layer_id = value.get('layerId')
    if isinstance(layer_id, bool) or not isinstance(layer_id, int):
        return None
    key = _idm_key(value.get('key')) if isinstance(value.get('key'), str) else None
    if key is None:
        return None
    layers = project.get('layers') if isinstance(project, dict) else None
    layer = next((l for l in (layers or [])
                  if isinstance(l, dict) and not isinstance(l.get('id'), bool)
                  and l.get('id') == layer_id), None)
    if layer is None or not _idm_layer_has_module(layer, key):
        return None
    return {'layerId': layer_id, 'key': key}


def drop_box_power_off_gone_screens(project):
    """A breakout box powered from a circuit of a screen that is gone loses
    that feed, and the boxes daisy chained after it theirs (owner,
    2026-11-18, app-box-power.js): a screen id can come back on a new
    screen after a reload, and the box must not ride it. In place; a
    project without the key is left without it. The ids dropped."""
    store = project.get('boxPower') if isinstance(project, dict) else None
    if not isinstance(store, dict) or not store:
        return []
    ids = {str(l.get('id')) for l in project.get('layers') or [] if isinstance(l, dict)}
    gone = set()
    for box_id, rec in store.items():
        at = rec.get('at') if isinstance(rec, dict) else None
        if isinstance(at, dict) and at.get('kind') in ('start', 'end', 'fanout') \
                and str(at.get('layerId')) not in ids:
            gone.add(box_id)
    grew = bool(gone)
    while grew:
        grew = False
        for box_id, rec in store.items():
            at = rec.get('at') if isinstance(rec, dict) else None
            if box_id not in gone and isinstance(at, dict) and at.get('kind') == 'chain' \
                    and at.get('from') in gone:
                gone.add(box_id)
                grew = True
    for box_id in gone:
        store.pop(box_id, None)
    return sorted(gone)


def normalize_idm_highlight(project):
    """The stored highlight held to its shape and to the screens as they
    stand, in place (the load and save funnels). A project without the key
    is left without it. True when it changed."""
    if not isinstance(project, dict) or 'idmHighlight' not in project:
        return False
    clean = idm_highlight_stored(project.get('idmHighlight'), project)
    if clean != project.get('idmHighlight'):
        project['idmHighlight'] = clean
        return True
    return False


def prune_idm_highlight_on(layer):
    """The current project's highlight cleared when it sits on `layer` and
    `layer` no longer has that module. True when it cleared it."""
    project = current_project
    hl = project.get('idmHighlight') if isinstance(project, dict) else None
    if not isinstance(hl, dict) or not isinstance(layer, dict):
        return False
    if hl.get('layerId') != layer.get('id'):
        return False
    if _idm_layer_has_module(layer, hl.get('key')):
        return False
    project['idmHighlight'] = None
    return True


# Swap mode (owner, 2026-11-24): while the crew swaps modules, the IDM
# Locator's wall goes black and only the modules still to swap (marked and
# not checked Swapped) are lit, all in one color. The project keeps it as
#   idmSwap: {on: bool, color: '#rrggbb', whole: true}
# on its own route (routes_project.py PUT /api/project/idm-swap), told to
# every page through `idm_swap_updated`. Unlike the field it is an edit: a
# toggle or a color is an undo step on every computer, so undo and redo
# carry it in the snapshot and the load funnels hold it to its shape. A
# show without the key is off, lit in white. Whole wall (owner,
# 2026-11-30): `whole` lights every module of every screen in the color,
# to hold a new module up against its neighbors, with Swap mode on or off
# (owner, 2026-12-02); neither switch moves the other. It is kept only
# while it is true, so a show from before it is unchanged.
IDM_SWAP_DEFAULT = {'on': False, 'color': '#ffffff'}


def sanitize_idm_swap(value):
    """Swap mode held to its shape: on a bool (only a real true turns it
    on), color '#rrggbb' (white when it is not a color), whole: True only
    when it is a real true (dropped otherwise). None when `value` is not a
    dict. Idempotent."""
    if not isinstance(value, dict):
        return None
    out = {
        'on': value.get('on') is True,
        'color': idm_color(value.get('color')) or IDM_SWAP_DEFAULT['color'],
    }
    if value.get('whole') is True:
        out['whole'] = True
    return out


def normalize_idm_swap(project):
    """sanitize_idm_swap on the project's block, in place (the load and save
    funnels). A block that is not a dict is removed. True when it changed."""
    if not isinstance(project, dict) or 'idmSwap' not in project:
        return False
    clean = sanitize_idm_swap(project.get('idmSwap'))
    if clean is None:
        project.pop('idmSwap', None)
        return True
    if clean != project.get('idmSwap'):
        project['idmSwap'] = clean
        return True
    return False


def normalize_power_breakouts(project, at=None):
    """Run normalize_power_breakout over every layer of `project`. Returns the
    ids it wrote; logs them under `at` when given (a route naming itself), so
    a write on a path that should already be clean - GET /api/project - shows
    up in the log as the missed entry point it is."""
    wrote = []
    layers = project.get('layers') if isinstance(project, dict) else None
    for layer in (layers or []):
        if normalize_power_breakout(layer):
            wrote.append(layer.get('id') if isinstance(layer, dict) else None)
    if wrote and at:
        log_event('power_breakout_normalized', {'at': at, 'layers': wrote})
    return wrote


def _show_num(value):
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def show_look_differs(layer):
    """The layer's Show Look place (or Show Look canvas) differs from its
    Pixel Map one."""
    if not isinstance(layer, dict):
        return False
    for show, pixel in (('showOffsetX', 'offset_x'), ('showOffsetY', 'offset_y')):
        if layer.get(show) is not None and _show_num(layer.get(show)) != _show_num(layer.get(pixel)):
            return True
    show_canvas = layer.get('show_canvas_id')
    return bool(show_canvas) and show_canvas != layer.get('canvas_id')


def show_look_own(layer):
    """Was the layer's Show Look place set on its own (on Show Look)? A
    screen's Show Look starts as a copy of its Pixel Map place and FOLLOWS
    it until then (the owner's ruling; helpers.js showLookOwn is the
    page's twin). `showLookMoved` says so; a layer saved before the flag
    has only its numbers: a place that differs reads as set on its own
    (nothing says it was not), an equal one follows."""
    if not isinstance(layer, dict):
        return False
    flag = layer.get('showLookMoved')
    if isinstance(flag, bool):
        return flag
    return show_look_differs(layer)


def settle_show_look(layer, data=None, before=None):
    """Stamp `showLookMoved` on a layer a route just wrote, and put a
    following layer's Show Look place on its Pixel Map place.

    `data` is the request body; a body that names showLookMoved (the page
    always does) is taken at its word. Without it (a script, an older
    page) the layer is judged by what the request says: `before` is the
    layer's place fields before it (None for a layer just made). A layer
    set on its own stays so; a body that gives a Show Look place or
    canvas other than its Pixel Map one sets it on its own; every other
    layer follows, a Pixel Map move taking its Show Look place along."""
    if not isinstance(layer, dict):
        return layer
    data = data if isinstance(data, dict) else {}
    if isinstance(data.get('showLookMoved'), bool):
        own = data['showLookMoved']
    elif before is None:
        own = show_look_differs(layer)
    elif show_look_own(before):
        own = True
    else:
        named = any(k in data for k in ('showOffsetX', 'showOffsetY', 'show_canvas_id'))
        own = named and show_look_differs(layer)
    layer['showLookMoved'] = bool(own)
    if not own:
        layer['showOffsetX'] = layer.get('offset_x', 0)
        layer['showOffsetY'] = layer.get('offset_y', 0)
    return layer


SHOW_LOOK_PLACE_KEYS = ('offset_x', 'offset_y', 'showOffsetX', 'showOffsetY',
                        'show_canvas_id', 'canvas_id', 'showLookMoved')


def show_look_place(layer):
    """The fields settle_show_look reads as `before`."""
    return {k: layer.get(k) for k in SHOW_LOOK_PLACE_KEYS} if isinstance(layer, dict) else {}


def _assign_canvas_id(layer, data=None):
    """Stamp a layer with a canvas_id (caller-provided or active canvas).

    Centralized so all add-layer paths (screen / image / text) get the same
    behavior: respect a client-supplied canvas_id if it matches an existing
    canvas, otherwise fall back to the project's active canvas. Guarantees
    layer['canvas_id'] is set to a non-empty string when at least one
    canvas exists.
    """
    canvases = current_project.get('canvases') or []
    if not canvases:
        return
    valid_ids = {c.get('id') for c in canvases if isinstance(c, dict)}
    requested = (data or {}).get('canvas_id') if isinstance(data, dict) else None
    if requested and requested in valid_ids:
        layer['canvas_id'] = requested
    else:
        layer['canvas_id'] = current_project.get(
            'active_canvas_id', canvases[0].get('id')
        )


def _seed_data_with_canvas_defaults(data):
    """v0.8 Slice 8: when the client adds a NEW screen layer to a canvas that
    already has screens, seed the request payload with hardware/processor
    settings from the most recently added screen in that canvas. Mutates
    and returns ``data``. This makes each canvas behave like its own preset
    bucket, adding a second SR cabinet inherits SR's voltage/amperage/
    panel size/etc. without the user reconfiguring.

    Runs BEFORE create_layer() so positional args (cabinet_width/height)
    flow through correctly and panels are built at the right size. Only
    fills fields the caller did NOT explicitly provide, so duplicates and
    pastes (which carry full settings) are unaffected.
    """
    if not isinstance(data, dict):
        return data
    canvas_id = data.get('canvas_id') or current_project.get('active_canvas_id')
    if not canvas_id:
        return data
    siblings = [
        l for l in current_project.get('layers', [])
        if isinstance(l, dict)
        and l.get('canvas_id') == canvas_id
        and (l.get('type') or 'screen') == 'screen'
    ]
    if not siblings:
        return data
    # Most recently added sibling = highest id.
    try:
        donor = max(siblings, key=lambda l: int(l.get('id') or 0))
    except Exception:
        donor = siblings[-1]
    # v0.11.0: `group_id` is deliberately NOT inheritable. Everything in this
    # tuple is a *setting* the user would have to retype; group membership is a
    # structural decision about which screens are one wall. Adding a second
    # screen next to a grouped one must not silently enroll it in that group -
    # the totals, export and numbering that later steps hang off the group
    # would change under the user without them asking. Joining a group stays
    # an explicit action.
    inheritable = (
        'processorType', 'lowLatency', 'bitDepth', 'frameRate',
        'powerVoltage', 'powerVoltageCustom', 'powerAmperage', 'powerAmperageCustom',
        'panelWatts', 'panelWattsAvg', 'powerPlanAverage',
        'panel_width_mm', 'panel_height_mm', 'panel_weight', 'weight_unit',
        'cabinet_width', 'cabinet_height',
        'border_color', 'border_color_pixel', 'border_color_cabinet',
        'border_color_data', 'border_color_power',
    )
    # A request that names its own voltage runs at that voltage: the donor's
    # cached custom figure is not inherited beside it (a 208 V donor's
    # powerVoltageCustom under a 120 V request would be a figure the screen
    # never ran at), and the add route normalizes the breakout at the
    # request's voltage, never the donor's (2026-09-23: with a 120 V / junk
    # breakout preference and a 208 V donor the new screen was normalized
    # at 208 to True1, which then stood at 120 on the client, where the
    # class default is Edison).
    skip = set()
    if 'powerVoltage' in data:
        skip.add('powerVoltageCustom')
    for field in inheritable:
        if field in data or field in skip:
            continue  # caller specified, respect it
        if field in donor and donor[field] is not None:
            data[field] = donor[field]
    return data


def sync_next_layer_id():
    """Rebase next_layer_id to avoid duplicate IDs after project load/restore."""
    global next_layer_id
    layers = current_project.get('layers', []) if isinstance(current_project, dict) else []
    max_id = 0
    for layer in layers:
        try:
            layer_id = int(layer.get('id', 0))
        except Exception:
            layer_id = 0
        if layer_id > max_id:
            max_id = layer_id
    next_layer_id = max_id + 1


def cable_unit(project=None):
    """The unit a show's cable lengths are typed and printed in (2026-10-16,
    app-cable-units.js): 'm' when the show says so, else 'ft' - a show saved
    before the setting has none and is feet."""
    if project is None:
        project = current_project
    return 'm' if isinstance(project, dict) and project.get('cableUnit') == 'm' else 'ft'


def preferred_cable_unit(prefs=None):
    """The unit a NEW show starts in: the Preferences setting, else feet."""
    if prefs is None:
        prefs = server_preferences
    return 'm' if isinstance(prefs, dict) and prefs.get('cableUnit') == 'm' else 'ft'


def create_layer(name, columns, rows, cabinet_width, cabinet_height, offset_x=0, offset_y=0):
    global next_layer_id
    layer = {
        'id': next_layer_id,
        'type': 'screen',
        'name': name,
        'visible': True,
        'columns': columns,
        'rows': rows,
        'cabinet_width': cabinet_width,
        'cabinet_height': cabinet_height,
        'offset_x': offset_x,
        'offset_y': offset_y,
        # Show Look position, used by the Show Look / Data / Power tabs.
        # Defaults to the same values as offset_x/offset_y until the user
        # rearranges the layer in the Show Look view, at which point the
        # two positions diverge: pixel-map / cabinet-id keep using
        # offset_x/y (the processor's expected layout) while show-look /
        # data / power use showOffsetX/Y (the real-world stage layout).
        'showOffsetX': offset_x,
        'showOffsetY': offset_y,
        # ...and follows it (show_look_own) until the user sets it on its
        # own on Show Look.
        'showLookMoved': False,
        'panel_width_mm': 500.0,
        'panel_height_mm': 500.0,
        'panel_weight': 20.0,
        'halfFirstColumn': False,
        'halfLastColumn': False,
        'halfFirstRow': False,
        'halfLastRow': False,
        'weight_unit': 'kg',
        'rotation': 0,
        'color1': {'r': 64, 'g': 70, 'b': 128},
        'color2': {'r': 149, 'g': 156, 'b': 184},
        'show_numbers': True,
        'number_size': 30,
        'show_panel_borders': True,  # Default ON
        'panel_border_width': 2,     # LED pixels
        'border_color': '#ffffff',
        'border_color_pixel': '#ffffff',
        'border_color_cabinet': '#ffffff',
        'border_color_data': '#ffffff',
        'border_color_power': '#ffffff',
        'show_circle_with_x': True,  # New toggle, default ON
        # Cabinet ID settings
        'cabinetIdStyle': 'column-row',  # 'column-row' | 'row-column' | 'row-col'
        'cabinetIdPosition': 'center',   # 'top-left' | 'center'
        'cabinetIdColor': '#ffffff',
        # Data Flow settings
        'dataFlowPattern': 's-tl-rd',  # S-shape pattern
        'arrowLineWidth': 6,
        'arrowSize': 12,
        'arrowColor': '#0042AA',
        'dataFlowColor': '#FFFFFF',
        'dataFlowLabelSize': 30,
        'primaryColor': '#00FF00',
        'primaryTextColor': '#000000',
        'backupColor': '#FF0000',
        'backupTextColor': '#FFFFFF',
        'flowPattern': 'tl-h',
        'bitDepth': 8,
        'frameRate': 60,
        # v0.11.0: per-layer Low Latency. Off by default; the client overlays
        # the user's preference on top, same as bitDepth/frameRate.
        'lowLatency': False,
        # Power settings defaults
        'powerVoltage': 120,
        'powerVoltageCustom': 120,
        'powerAmperage': 15,
        'powerAmperageCustom': 15,
        'panelWatts': 200,
        'powerMaximize': False,
        'powerOrganized': True,
        'powerCustomPath': False,
        'powerFlowPattern': 'tl-h',
        'powerLineWidth': 8,
        'powerLineColor': '#FF0000',
        'powerArrowColor': '#0042AA',
        'powerRandomColors': False,
        'powerColorCodedView': False,
        'powerCircuitColors': {
            'A': '#BC382F',
            'B': '#CC6B30',
            'C': '#D2E94D',
            'D': '#2CF82B',
            'E': '#2145DC',
            'F': '#7414F5'
        },
        'powerLabelSize': 14,
        'powerLabelBgColor': '#D95000',
        'powerLabelTextColor': '#000000',
        'powerLabelTemplate': 'S1-#',
        'powerLabelOverrides': {},
        'powerCircuitCables': {},
        # No per-screen jumper lengths (dataJumpV ...): a screen nobody
        # typed them on reads the Preferences in its show's unit
        # (app-jumpers.js screenJumperLengths, 2026-10-16).
        'powerCustomPaths': {},
        'powerCustomIndex': 1,
        # Per-layer label settings
        'showLabelName': True,
        'showLabelSizePx': True,  # Default ON - shows pixel dimensions
        'showLabelSizeM': False,
        'showLabelSizeFt': False,
        'showLabelWeight': False,
        'showLabelInfo': False,
        'infoLabelSize': 14,
        'labelsColor': '#ffffff',
        'labelsFontSize': 30,
        # v0.11.0: screen group membership. null = not in a group, which is
        # every freshly created layer. Mirrors the owning group's layer_ids.
        'group_id': None,
        # Screen name sizes per tab
        'screenNameSizeCabinet': 30,
        'screenNameSizeDataFlow': 30,
        'screenNameSizePower': 30,
        # Per-layer offset settings
        'showOffsetTL': False,
        'showOffsetTR': False,
        'showOffsetBL': False,
        'showOffsetBR': False,
        # Show Look's Screen Size and Coordinates (#124): off until checked
        'showLabelSizePxShowLook': False,
        'showOffsetTLShowLook': False,
        'panels': []
    }
    
    layer['panels'] = _build_panels(layer)
    
    next_layer_id += 1  # Increment for next layer
    return layer

def create_image_layer(name, image_data, image_width, image_height, offset_x=0, offset_y=0):
    global next_layer_id
    layer = {
        'id': next_layer_id,
        'type': 'image',
        'name': name,
        'visible': True,
        'offset_x': offset_x,
        'offset_y': offset_y,
        'imageData': image_data,
        'imageWidth': image_width,
        'imageHeight': image_height,
        'imageScale': 1.0,
        # Layer opacity, 0-100. 100 = the image and its drop shadow drawn
        # exactly as before this existed.
        'imageOpacity': 100,
        # Keep labels hidden by default for image layers
        'showLabelName': False,
        'showLabelSizePx': False,
        'showLabelSizeM': False,
        'showLabelSizeFt': False,
        'showLabelWeight': False,
        'showLabelInfo': False,
        'labelsColor': '#ffffff',
        'labelsFontSize': 30,
        'infoLabelSize': 14,
        # Keep panel-related fields empty to avoid accidental use
        'panels': []
    }
    next_layer_id += 1
    return layer

def create_text_layer(name, text_content='', offset_x=0, offset_y=0, text_width=400, text_height=100):
    global next_layer_id
    layer = {
        'id': next_layer_id,
        'type': 'text',
        'name': name,
        'visible': True,
        'offset_x': offset_x,
        'offset_y': offset_y,
        'textContent': text_content,
        'textContentPixelMap': '',
        'textContentCabinetId': '',
        'textContentShowLook': '',
        'textContentDataFlow': '',
        'textContentPower': '',
        # v0.8.3: by default the shared `textContent` field is used on every
        # tab. The user can flip an override per tab to break out a tab's
        # content into its own `textContent<Tab>` field.
        'textContentOverridePixelMap': False,
        'textContentOverrideCabinetId': False,
        'textContentOverrideShowLook': False,
        'textContentOverrideDataFlow': False,
        'textContentOverridePower': False,
        'textWidth': text_width,
        'textHeight': text_height,
        'fontSize': 24,
        'fontFamily': 'Arial',
        'fontColor': '#ffffff',
        'bgColor': '#000000',
        'bgOpacity': 0.7,
        'textAlign': 'left',
        'textPadding': 12,
        'showBorder': True,
        'borderColor': '#555555',
        'showOnPixelMap': True,
        'showOnCabinetId': True,
        'showOnDataFlow': True,
        'showOnPower': True,
        'showOnShowLook': True,
        'showRasterSize': False,
        'showProjectName': False,
        'showDate': False,
        'showPrimaryPorts': False,
        'showBackupPorts': False,
        'showCircuits': False,
        'showSinglePhase': False,
        'showThreePhase': False,
        'fontBold': False,
        'fontItalic': False,
        'fontUnderline': False,
        # Keep label/panel fields empty
        'showLabelName': False,
        'showLabelSizePx': False,
        'showLabelSizeM': False,
        'showLabelSizeFt': False,
        'showLabelWeight': False,
        'showLabelInfo': False,
        'labelsColor': '#ffffff',
        'labelsFontSize': 30,
        'infoLabelSize': 14,
        'panels': []
    }
    next_layer_id += 1
    return layer

@app.route('/')
def index():
    # A launch's fresh project gets its startup screen here, for the start
    # page and the picker to stand over. Only that project: one somebody
    # left empty and went on working on (named it, added a canvas or a beach,
    # undid the only screen) stays empty. A reload is a page load too, and
    # this put an 8x5 Screen1 in such a project (owner, 2026-11-05: a project
    # you left empty stays empty, after a reload too). The pristine project
    # the start page's X emptied still gets one, and a reload of that tab
    # takes it out again (app-start-page.js resumeOrLaunch).
    #
    # Once the launch's question is answered (routes_project, owner
    # 2026-11-09) the app is a live show and a page load adds no screen: a
    # tab or a tablet joining the project the start page's X emptied finds
    # it empty, as the launch page has it, and so does that page's reload.
    import routes_project
    if current_project.get('is_pristine') is True and not routes_project.launch_settled():
        initialize_default_layer()
    log_event('page_load', {'path': '/'})
    # Expose the host OS so the client can show the custom (Apple-style) color
    # picker on Windows while leaving the native picker in place on macOS.
    # File > Quit is on the host's pages only, and only when a launcher
    # runs the server (routes_version can_quit_here).
    from routes_version import can_quit_here
    # The page in the reader's language, the template translated before
    # anything of the show is in it (i18n.py).
    response = i18n.render_page('index.html', server_platform=sys.platform, can_quit=can_quit_here())
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

@app.route('/static/<path:filename>')
def static_files(filename):
    response = send_from_directory('static', filename)
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response


# ── Server-side preferences (shared across all clients) ──
# The GET/PUT routes live in routes_preferences.py; this stays the authoritative
# store because the canvas auto-placement logic below also reads it. The
# blueprint reassigns it via the app module attribute so changes stay visible here.
server_preferences = {}



# ---------------------------------------------------------------------------
# Multi-canvas (v0.8) Slice 2: canvas CRUD endpoints.
#
# These mutate ``current_project['canvases']`` in place. The sidebar UI
# routes all canvas operations through these endpoints; layer rendering in
# the workspace is unchanged in Slice 2.
# ---------------------------------------------------------------------------


def _next_canvas_id():
    """Pick the next free canvas id of the form ``c<N>``.

    Scans existing canvases, finds the max numeric suffix, and returns one
    above. Falls back to ``c1`` if the array is empty.
    """
    canvases = current_project.get('canvases') or []
    max_n = 0
    for c in canvases:
        cid = (c or {}).get('id', '')
        if isinstance(cid, str) and cid.startswith('c'):
            try:
                n = int(cid[1:])
                if n > max_n:
                    max_n = n
            except ValueError:
                pass
    return f'c{max_n + 1}'


def _next_canvas_color():
    """Pick the first palette color not already used by another canvas.

    If all 8 palette colors are taken, falls back to palette[N % 8] where N
    is the count of existing canvases (so we still pick a sensible default
    without surprising the user with random hex values).
    """
    canvases = current_project.get('canvases') or []
    used = {(c or {}).get('color') for c in canvases}
    for color in DEFAULT_CANVAS_PALETTE:
        if color not in used:
            return color
    return DEFAULT_CANVAS_PALETTE[len(canvases) % len(DEFAULT_CANVAS_PALETTE)]


def _find_canvas(canvas_id):
    for c in current_project.get('canvases') or []:
        if c.get('id') == canvas_id:
            return c
    return None


def _next_canvas_workspace_position():
    """Pick a workspace position for a freshly created canvas.

    Auto-places the new canvas to the right of the existing rightmost
    canvas, leaving a horizontal gap controlled by the ``canvasGap``
    server preference (default 50 px). Vertical position resets to 0
    so canvases line up along the workspace's top edge by default.

    Returns ``(workspace_x, workspace_y)``.
    """
    canvases = current_project.get('canvases') or []
    # v0.8 Slice 9: default gap is 0, most LED installs are abutting walls,
    # not floating screens. Server preference still wins when set.
    gap = 0
    try:
        pref_gap = (server_preferences or {}).get('canvasGap')
        if pref_gap is not None:
            pref_gap = float(pref_gap)
            if pref_gap >= 0:
                gap = pref_gap
    except (TypeError, ValueError):
        pass
    if not canvases:
        return (0, 0)
    rightmost = max(
        (c.get('workspace_x') or 0) + (c.get('raster_width') or 0)
        for c in canvases
    )
    return (rightmost + gap, 0)


def _next_duplicate_canvas_name(src_name):
    """Pick a name for the duplicate of a canvas named ``src_name``.

    Strips a trailing " <number>" from the source name to get the base,
    then finds the highest existing trailing-number across all canvases
    sharing that base, and returns "<base> <max+1>". Examples:

        "Canvas 2" + ["Canvas 1", "Canvas 2"] → "Canvas 3"
        "MAIN"     + ["MAIN"]                 → "MAIN 1"
        "MAIN 1"   + ["MAIN", "MAIN 1"]       → "MAIN 2"
    """
    import re
    name = (src_name or 'Canvas').strip()
    m = re.match(r'^(.*?)\s+(\d+)$', name)
    base = (m.group(1) if m else name).strip() or 'Canvas'
    canvases = current_project.get('canvases') or []
    pat = re.compile(r'^' + re.escape(base) + r'(?:\s+(\d+))?$')
    max_n = 0
    for c in canvases:
        cm = pat.match((c.get('name') or '').strip())
        if cm:
            n = int(cm.group(1)) if cm.group(1) else 0
            if n > max_n:
                max_n = n
    return f"{base} {max_n + 1}"


# ---------------------------------------------------------------------------
# Screen groups (v0.11.0).
#
# A group makes a set of layers behave as one screen for totals, export,
# naming and movement. It exists because the per-layer grid is uniform: a wall
# built from 1m JP5 cabinets AND 0.5m standard cabinets has to be two layers,
# and today those two layers calculate as two screens.
#
# The model deliberately mirrors the multi-canvas one:
#     project['groups']   -> [{id, name, layer_ids: [...]}, ...]   (cf. canvases)
#     layer['group_id']   -> 'g1' | None                           (cf. canvas_id)
#
# It is purely additive. Nothing here touches the per-layer grid, (row, col)
# panel identity, _build_panels, the rebuild funnel or any traversal.
#
# `layer_ids` is the authoritative side of the relationship and `group_id` is
# the mirror, which is what _enforce_group_integrity repairs toward. That
# matches how the rest of the app reads membership (walk the group, collect
# its layers) and gives a single answer when the two disagree.
# ---------------------------------------------------------------------------

# The settings every member of a group must agree on. A group is one screen,
# so a port that crosses a member boundary needs one rule set to be checked
# against - two members on different processors have no single answer.
# The client's copy (app-screen-groups.js GROUP_SHARED_SETTINGS) is the one
# the grouping dialog reads; this one is kept in step with it, the same
# normalization included (_group_setting_value).
GROUP_SHARED_SETTINGS = ('processorType', 'bitDepth', 'frameRate',
                         'lowLatency', 'powerVoltage', 'powerAmperage')


def _group_setting_value(layer, field):
    """One member's value for a shared setting, read as the client reads
    it (_groupSettingValueOf): an absent Low Latency is off, an absent or
    unreadable voltage is 120 and breaker 15 (what create_layer writes), and
    '20' from a file is 20. Every other field is the raw value, None when
    missing."""
    if field == 'lowLatency':
        return bool(layer.get('lowLatency'))
    if field in ('powerVoltage', 'powerAmperage'):
        default = 120 if field == 'powerVoltage' else 15
        raw = layer.get(field)
        if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
            return default
        try:
            value = float(raw)
        except ValueError:
            return default
        if not math.isfinite(value) or value <= 0:
            return default
        return int(value) if value.is_integer() else value
    return layer.get(field)


def _highest_group_seq(project):
    """Highest ``N`` across the project's existing ``g<N>`` ids, or 0."""
    groups = (project or {}).get('groups') or []
    max_n = 0
    if not isinstance(groups, list):
        return max_n
    for g in groups:
        gid = (g or {}).get('id', '') if isinstance(g, dict) else ''
        if isinstance(gid, str) and gid.startswith('g'):
            try:
                n = int(gid[1:])
                if n > max_n:
                    max_n = n
            except ValueError:
                pass
    return max_n


def sync_next_group_seq(project):
    """Rebase ``project['next_group_seq']`` so no group id is ever reused.

    The counterpart to sync_next_layer_id, with one deliberate difference: the
    layer counter is a module global, this one lives ON THE PROJECT. It has to,
    because the alternative - scanning the existing groups for the highest
    ``g<N>`` - hands a deleted group's id straight back out. Delete g3, make a
    new group, get g3 again; then undo the delete and two different groups both
    answer to g3. A stored counter never goes backwards when a group is
    removed, so the resurrected group and the new one stay distinct.

    Migration: a project that predates the counter (or one hand-edited without
    it) seeds it above its highest existing group id, so ids already in the
    file are never handed out a second time. Never lowers a counter that is
    already ahead, which is what makes this safe to run on the restore funnel:
    restoring the same project twice must not change it.

    Returns the counter value, i.e. the ``N`` the next group will be given.
    """
    if not isinstance(project, dict):
        return 1
    floor_seq = _highest_group_seq(project) + 1
    try:
        stored = int(project.get('next_group_seq'))
    except (TypeError, ValueError):
        stored = 0
    project['next_group_seq'] = max(stored, floor_seq)
    return project['next_group_seq']


def _next_group_id(project):
    """Take the next group id of the form ``g<N>``, consuming the counter.

    Takes the project explicitly (unlike the canvas helpers, which read the
    module global) because restore_project reassigns app.current_project and
    has to run this against the incoming payload.
    """
    seq = sync_next_group_seq(project)
    if isinstance(project, dict):
        project['next_group_seq'] = seq + 1
    return f'g{seq}'


def _find_group(project, group_id):
    for g in (project or {}).get('groups') or []:
        if isinstance(g, dict) and g.get('id') == group_id:
            return g
    return None


def _create_group(project, layer_ids, name=None):
    """Create a group over ``layer_ids`` and stamp membership on those layers.

    The counterpart to _assign_canvas_id: one place every add-a-group path
    goes through, so membership is always written to BOTH sides. Returns the
    new group, or None when fewer than two of the requested layers exist (a
    group of one is not a group).
    """
    if not isinstance(project, dict):
        return None
    by_id = {
        l.get('id'): l for l in (project.get('layers') or [])
        if isinstance(l, dict)
    }
    members = []
    for lid in layer_ids or []:
        if lid in by_id and lid not in members:
            members.append(lid)
    if len(members) < 2:
        return None
    if not isinstance(project.get('groups'), list):
        project['groups'] = []
    group = {
        'id': _next_group_id(project),
        'name': name or f'Group {len(project["groups"]) + 1}',
        'layer_ids': members,
        # A group made now walks its circuits as one wall, across processor
        # canvases too (decidePowerPerMemberOnOpen, app-screen-groups.js).
        'powerPerMember': False,
    }
    project['groups'].append(group)
    for lid in members:
        by_id[lid]['group_id'] = group['id']
    return group


# ---------------------------------------------------------------------------
# Beaches (2026-09-08).
#
# "beach locations need to be addable for data" / "you can either create a
# beach or you can pick one from the drop-down of one that you created earlier
# in the project". A beach is a POSITION on the pull sheet and the order the
# binder runs the screens in. The project keeps them as a list:
#
#     project['beaches']      -> [{id: 'b1', name: 'SR'}, ...]   in ORDER
#     layer['beachId']        -> 'b1' | None   (where the screen's gear is pulled)
#     distro['beachId']       -> 'b1' | None   (where the distro sits)
#     cvt['beachId']          -> 'b1' | None   (where the breakout box sits)
#     processor['beachId']    -> 'b1' | None   (where the processor sits)
#
# Names are trimmed, non-empty and unique case-blind; ids come off a project
# counter (next_beach_seq) that never goes backwards, for the reason
# sync_next_group_seq gives. The typed free-text `location` the distro and
# box gears used to carry is MIGRATED on load: a record with a location and
# no beachId gets a beach of that name (matched case-blind, created if
# absent), and the location key is dropped.
# ---------------------------------------------------------------------------

def _highest_beach_seq(project):
    """Highest ``N`` across the project's existing ``b<N>`` ids, or 0."""
    beaches = (project or {}).get('beaches') or []
    max_n = 0
    if not isinstance(beaches, list):
        return max_n
    for b in beaches:
        bid = (b or {}).get('id', '') if isinstance(b, dict) else ''
        if isinstance(bid, str) and bid.startswith('b'):
            try:
                n = int(bid[1:])
                if n > max_n:
                    max_n = n
            except ValueError:
                pass
    return max_n


def sync_next_beach_seq(project):
    """Rebase ``project['next_beach_seq']`` so no beach id is ever reused.

    Same contract as sync_next_group_seq: seeds a project that predates the
    counter above its highest existing id, never lowers a counter already
    ahead, and so is safe on the restore funnel."""
    if not isinstance(project, dict):
        return 1
    floor_seq = _highest_beach_seq(project) + 1
    try:
        stored = int(project.get('next_beach_seq'))
    except (TypeError, ValueError):
        stored = 0
    project['next_beach_seq'] = max(stored, floor_seq)
    return project['next_beach_seq']


def _next_beach_id(project):
    seq = sync_next_beach_seq(project)
    if isinstance(project, dict):
        project['next_beach_seq'] = seq + 1
    return f'b{seq}'


def _beach_norm(name):
    """The case-blind key a beach name is matched under."""
    return str(name if name is not None else '').strip().lower()


def _find_beach(project, beach_id):
    if not _is_hashable(beach_id) or beach_id is None:
        return None
    for b in (project or {}).get('beaches') or []:
        if isinstance(b, dict) and b.get('id') == beach_id:
            return b
    return None


def _find_beach_by_name(project, name):
    norm = _beach_norm(name)
    if not norm:
        return None
    for b in (project or {}).get('beaches') or []:
        if isinstance(b, dict) and _beach_norm(b.get('name')) == norm:
            return b
    return None


def _create_beach(project, name):
    """The beach called ``name``: the existing one (case-blind) or a new one
    appended to the list. Returns (beach, created); (None, False) for a
    blank name."""
    text = str(name if name is not None else '').strip()
    if not text or not isinstance(project, dict):
        return None, False
    found = _find_beach_by_name(project, text)
    if found:
        return found, False
    if not isinstance(project.get('beaches'), list):
        project['beaches'] = []
    beach = {'id': _next_beach_id(project), 'name': text}
    project['beaches'].append(beach)
    return beach, True


def _beach_records(project):
    """Every record that carries a beachId: the layers, the distros, the
    processors (where the rack stands: the Fiber Plan tab's locations) and
    the breakout boxes (processors -> slots -> card -> cvts)."""
    if not isinstance(project, dict):
        return []
    out = [l for l in (project.get('layers') or []) if isinstance(l, dict)]
    out += [d for d in (project.get('distros') or []) if isinstance(d, dict)]
    for proc in project.get('processors') or []:
        if not isinstance(proc, dict):
            continue
        out.append(proc)
        for slot in proc.get('slots') or []:
            card = slot.get('card') if isinstance(slot, dict) else None
            if not isinstance(card, dict):
                continue
            out += [c for c in (card.get('cvts') or []) if isinstance(c, dict)]
    return out


def _normalize_beaches(project):
    """Repair the beach model in place, idempotently, and migrate typed
    locations into beaches.

    Runs on the same funnel _enforce_group_integrity does (file load, undo,
    redo, every project POST), so restoring twice must change nothing.

      1. ``beaches`` is a list of {id, name}; anything else is dropped. A
         blank name is dropped; a second beach with the same name (case-blind)
         folds into the first, and every beachId that pointed at it is moved
         over. A missing or duplicate id is re-issued from the counter.
      2. a beachId that names no beach is cleared.
      3. MIGRATION: a distro or box with a typed ``location`` and no beachId
         gets the beach of that name (created if absent) and its id; the
         ``location`` key is then dropped. A beachId already set wins over a
         leftover location, which is dropped too.

    A record that never had a beachId key and has no location is left
    untouched, so a file saved before beaches round-trips byte for byte.
    """
    if not isinstance(project, dict):
        return project
    raw = project.get('beaches')
    if not isinstance(raw, list):
        raw = []
    project['beaches'] = raw
    sync_next_beach_seq(project)   # before pruning: a dropped id stays spent
    kept = []
    seen_ids = set()
    by_norm = {}
    remap = {}
    for b in raw:
        if not isinstance(b, dict):
            continue
        name = str(b.get('name') if b.get('name') is not None else '').strip()
        if not name:
            continue
        bid = b.get('id')
        if not isinstance(bid, str) or not bid:
            bid = None
        norm = name.lower()
        if norm in by_norm:
            if bid is not None:
                remap[bid] = by_norm[norm]
            continue
        if bid is None or bid in seen_ids:
            bid = _next_beach_id(project)
        kept.append({'id': bid, 'name': name})
        seen_ids.add(bid)
        by_norm[norm] = bid
    project['beaches'] = kept
    if remap:
        # the fiber's places, barrels and trunk ends follow a folded beach
        import processor_catalog
        processor_catalog.remap_fiber_places(project, remap)

    for rec in _beach_records(project):
        had_key = 'beachId' in rec
        bid = rec.get('beachId')
        if _is_hashable(bid) and bid in remap:
            bid = remap[bid]
        if bid is not None and not _find_beach(project, bid):
            bid = None
        location = rec.get('location')
        if bid is None and isinstance(location, str) and location.strip():
            beach, _created = _create_beach(project, location)
            if beach:
                bid = beach['id']
        if bid is not None:
            rec.pop('location', None)
        if had_key or bid is not None:
            rec['beachId'] = bid
    return project


# ---- services (house power) -------------------------------------------------
#
# A SERVICE is the house power several distros are fed from (owner rulings,
# 2026-10-20: "in situations where I choose 600A service and 400A and 200A
# distros i then need to be able to use both on the same 600A"). The client
# owns the model (app-services.js); it rides the distros' project POST:
#     project['services']  -> [{id: 's1', name, ratingA, system, voltage,
#                               phase, main100?}]   in tray order
#     distro['serviceId']  -> 's1' | absent
# A distro goes only on a service of its own system. A show with no services
# carries no key for them, and this pass writes none.
def _normalize_services(project):
    """Repair the service model in place, idempotently.

    Runs on the funnel _normalize_beaches does (file load, undo, redo, every
    project POST):

      1. ``services``, when present, is a list of dicts each carrying a
         string id; anything else is dropped, and a second service with an
         id already seen is dropped too.
      2. a distro's ``serviceId`` that names no service, or names a service
         of another system, is removed.
      3. a distro's ``feeder`` that is not a dict is dropped, and its
         ``from`` cleared where it names no other distro.

    A project without a ``services`` key keeps not having one, so a file
    saved before services round-trips unchanged.
    """
    if not isinstance(project, dict):
        return project
    by_id = {}
    if 'services' in project:
        raw = project.get('services')
        kept = []
        for svc in (raw if isinstance(raw, list) else []):
            if not isinstance(svc, dict):
                continue
            sid = svc.get('id')
            if not isinstance(sid, str) or not sid or sid in by_id:
                continue
            by_id[sid] = svc
            kept.append(svc)
        project['services'] = kept
    distros = project.get('distros')
    distro_list = distros if isinstance(distros, list) else []
    distro_ids = {d.get('id') for d in distro_list if isinstance(d, dict) and _is_hashable(d.get('id'))}
    for d in distro_list:
        if not isinstance(d, dict):
            continue
        # A distro's FEEDER (2026-10-21, app-services.js): {ft?, from?},
        # `from` another distro's id. Not a dict: dropped. A `from` naming
        # no distro, or the distro itself, is cleared (the service feeds
        # it); a feeder left empty is dropped, as one never set.
        if 'feeder' in d:
            feeder = d.get('feeder')
            if not isinstance(feeder, dict):
                d.pop('feeder', None)
            else:
                src = feeder.get('from')
                if 'from' in feeder and (not _is_hashable(src) or src not in distro_ids or src == d.get('id')):
                    feeder.pop('from', None)
                if not feeder:
                    d.pop('feeder', None)
        if 'serviceId' not in d:
            continue
        sid = d.get('serviceId')
        svc = by_id.get(sid) if _is_hashable(sid) else None
        if svc is None or not d.get('system') or svc.get('system') != d.get('system'):
            d.pop('serviceId', None)
    return project


def _is_hashable(value):
    """Can ``value`` be put in a set or used as a dict key?

    A hand-edited or truncated project file can carry a dict or a list where an
    id belongs (``layer['id']``, a group's ``layer_ids`` entry, a path step's
    ``layerId``). Every membership test below runs against a SET, and
    ``{'a': 1} in some_set`` raises ``TypeError: unhashable type`` - which came
    out as a 500 on PUT /api/project, i.e. on every undo, redo and file open of
    such a file. The existing guards checked the CONTAINER's type (is this a
    list?) and never the ELEMENT's, so they let those values straight through.

    Unhashable means "not an id we can ever match", so callers treat it exactly
    the way they treat an id that names nothing.
    """
    try:
        hash(value)
    except TypeError:
        return False
    return True


def _hashable_id_set(values):
    """The hashable members of ``values`` as a set, skipping the rest."""
    return {v for v in values if _is_hashable(v)}


# The tabs the NAMES switch (Screens / Group / Both) keeps a value for - the
# canvas's view modes. app-core.js NAME_DISPLAY_VIEWS is the client's copy.
NAME_DISPLAY_VIEWS = ('pixel-map', 'cabinet-id', 'data-flow', 'power', 'show-look', 'rigging')
NAME_DISPLAY_VALUES = ('screens', 'group', 'both')


def _show_name_display(project, view):
    """A tab's show-wide NAMES value: ``groupNameDisplayByView`` where it
    has one, else the single ``groupNameDisplay``, else 'group'. What a
    group with no value of its own reads (app-core.js groupNameDisplayFor).
    """
    by = project.get('groupNameDisplayByView')
    if isinstance(by, dict) and by.get(view) in NAME_DISPLAY_VALUES:
        return by[view]
    old = project.get('groupNameDisplay')
    return old if old in NAME_DISPLAY_VALUES else 'group'


def _migrate_group_name_display(project):
    """The NAMES switch went per tab (owner, 2026-10-01: "Yes, per tab"),
    then per GROUP, per tab (2026-11-04: "individually change screens,
    group or both per group").

    First, one project field - ``groupNameDisplay`` - named every tab's
    convention. A file that carries it gets ``groupNameDisplayByView`` with
    every tab that has no valid value of its own set to that value. Then,
    when the show has a show-wide value at all (either field), every group
    is given ``nameDisplayByView`` with each tab that has no valid value of
    its own set to the tab's show-wide value, so an old show opens with
    every wall named the way it was. The old fields are left in place (the
    client reads them as the fallback, and an older build still reads
    them). A project with neither field is untouched - a new project pins
    nothing, and its groups read 'group', the default, either way.
    Idempotent. Returns True when it wrote. app-core.js
    migrateGroupNameDisplay is the client's copy.
    """
    if not isinstance(project, dict):
        return False
    changed = False
    old = project.get('groupNameDisplay')
    by = project.get('groupNameDisplayByView')
    if old in NAME_DISPLAY_VALUES:
        if not isinstance(by, dict):
            by = {}
        for view in NAME_DISPLAY_VIEWS:
            if by.get(view) not in NAME_DISPLAY_VALUES:
                by[view] = old
                changed = True
        if changed or project.get('groupNameDisplayByView') is not by:
            project['groupNameDisplayByView'] = by
    show_wide = old in NAME_DISPLAY_VALUES or (
        isinstance(by, dict)
        and any(by.get(view) in NAME_DISPLAY_VALUES for view in NAME_DISPLAY_VIEWS))
    groups = project.get('groups')
    if not show_wide or not isinstance(groups, list):
        return changed
    for group in groups:
        if not isinstance(group, dict):
            continue
        own = group.get('nameDisplayByView')
        if not isinstance(own, dict):
            own = {}
        missing = [v for v in NAME_DISPLAY_VIEWS if own.get(v) not in NAME_DISPLAY_VALUES]
        if not missing:
            continue
        for view in missing:
            own[view] = _show_name_display(project, view)
        group['nameDisplayByView'] = own
        changed = True
    return changed


def _enforce_group_integrity(project):
    """Repair the group model in place, idempotently.

    restore_project runs on EVERY undo, redo and file load, so this has to
    converge on the first pass: restoring twice must not change anything.

    Rules, in order:
      1. layer_ids that name a layer which no longer exists are pruned (the
         layer was deleted while the group still listed it).
      2. a group left with fewer than 2 members is dropped, and its remaining
         member loses its group_id. A group of one is not a group.
      3. a layer whose group_id names a group that does not exist - or that
         exists but does not list it - has group_id cleared.
      4. group_id is single-valued: a layer listed by more than one group
         stays with the first group that survives rule 2, and is removed from
         the others' layer_ids.
      5. a group id is single-valued too: the SECOND group to claim an id is
         re-issued a fresh one from the project counter. Rule 4 is enforced
         per layer and so never noticed two DIFFERENT groups both called 'g1':
         both survived, every member of both mirrored group_id 'g1',
         _find_group resolved it to the first, and _export_units keyed groups
         by id into a dict - so the last duplicate won and one whole wall
         vanished from the export, its screens drawn under the other wall's
         name. Re-issuing rather than dropping keeps both walls: which of two
         colliding groups is "the real g1" is unknowable, and deleting one
         silently destroys a grouping the user made.

    Layers that never had a group_id key are left completely untouched, so a
    project saved before groups existed round-trips byte for byte.
    """
    if not isinstance(project, dict):
        return project
    if not isinstance(project.get('groups'), list):
        # Missing (pre-v0.11.0 file) or malformed. Normalize to the empty
        # array so every consumer can assume the shape, same as the canvas
        # migrator does for `canvases`.
        project['groups'] = []
    # Before any pruning below, so a group about to be dropped still counts
    # toward the floor and its id can never be handed out again. Seeds the
    # counter on a project that predates it; never lowers one already ahead.
    sync_next_group_seq(project)

    layers = [l for l in (project.get('layers') or []) if isinstance(l, dict)]
    # Unhashable ids (a dict/list where an id belongs) can never match a real
    # layer, so they are simply absent from the lookup - see _is_hashable.
    existing_layer_ids = _hashable_id_set(l.get('id') for l in layers)

    kept = []
    claimed = set()
    seen_group_ids = set()
    for group in project['groups']:
        if not isinstance(group, dict) or not group.get('id'):
            continue
        if not _is_hashable(group.get('id')):
            continue  # an id nothing can ever resolve is not an id
        # Anything that is not a list is treated as no members at all. A JSON
        # string would otherwise iterate into single-character "layer ids",
        # and an int would raise straight into a 500 on every undo.
        raw_ids = group.get('layer_ids')
        if not isinstance(raw_ids, list):
            raw_ids = []
        members = []
        for lid in raw_ids:
            # Rule 1 (layer gone), rule 4 (already owned by an earlier group),
            # and plain duplicates inside one group's own list. The hashable
            # test comes first because the three that follow are set lookups.
            if not _is_hashable(lid):
                continue
            if lid in existing_layer_ids and lid not in claimed and lid not in members:
                members.append(lid)
        if len(members) < 2:
            continue  # rule 2 - and it claims nothing, so a one-member group
                      # listed first cannot starve a real group listed later
        # Rule 5. The first group to claim an id keeps it; a later collision is
        # re-issued from the counter, which never hands out an id already in
        # the file (sync_next_group_seq seeds itself above the highest one).
        if group['id'] in seen_group_ids:
            group['id'] = _next_group_id(project)
        seen_group_ids.add(group['id'])
        group['layer_ids'] = members
        claimed.update(members)
        kept.append(group)
    project['groups'] = kept

    owner = {}
    for group in kept:
        for lid in group['layer_ids']:
            owner[lid] = group['id']
    for layer in layers:
        layer_id = layer.get('id')
        group_id = owner.get(layer_id) if _is_hashable(layer_id) else None
        if group_id is not None:
            layer['group_id'] = group_id  # mirror the authoritative side
        elif layer.get('group_id'):
            layer['group_id'] = None  # rule 3
    # Last, because it reads the membership the rules above just repaired: a
    # path step is only legal if it points at a CURRENT group peer, and "the
    # group" means the group as of this repair, not as of when the user drew.
    _prune_cross_layer_paths(project)
    # Data port pins name layers by id the same way group layer_ids do, and
    # rot the same way: a layer deleted alone or with its canvas left its
    # pins in project['port_assignments'], saved and loaded back (2026-09-23).
    # Same funnel, same idempotence - only pins on a dead layer go.
    port_assignment.prune_orphan_pins(project)
    return project


def _prune_cross_layer_paths(project):
    """Drop manually drawn path steps that point outside the owner's group.

    v0.11.0: a hand-drawn data-port path or power circuit may cross from one
    group member onto another. The path itself never moves - it stays on the
    layer that OWNS the port/circuit, in ``layer['customPortPaths'][port]`` /
    ``layer['powerCustomPaths'][circuit]`` - so the only cross-layer thing in
    the file is a pointer on the individual step:

        {'row': r, 'col': c}                    -> a panel in the owning layer
        {'row': r, 'col': c, 'layerId': <id>}   -> a panel in a group peer

    That pointer is the part that rots. Delete the peer, ungroup the wall, or
    move one member into a different group and the step now names a panel that
    is not part of this screen at all - it would draw a cable onto an unrelated
    layer, or onto nothing. Nobody re-draws paths on those actions, so the
    repair has to happen here, on the funnel every undo, redo and file load
    already passes through.

    Steps WITHOUT a layerId are the shape every project written before this
    feature has, and they are never touched: a pre-v0.11.0 file round-trips
    unchanged. ``layerId`` is camelCase because the client writes it.
    """
    if not isinstance(project, dict):
        return project
    layers = [l for l in (project.get('layers') or []) if isinstance(l, dict)]
    existing_layer_ids = _hashable_id_set(l.get('id') for l in layers)
    # group_id is the mirror _enforce_group_integrity just rewrote, so reading
    # it here is the same as reading project['groups']. A layer outside every
    # group maps to None, and None is deliberately never a legal target: two
    # groupless layers are two separate screens, not a wall.
    group_of = {
        l.get('id'): l.get('group_id') for l in layers
        if _is_hashable(l.get('id'))
    }

    for layer in layers:
        own_id = layer.get('id')
        own_group = group_of.get(own_id) if _is_hashable(own_id) else None
        for key in ('customPortPaths', 'powerCustomPaths'):
            paths = layer.get(key)
            if not isinstance(paths, dict):
                continue  # absent (most layers), None, or hand-edited garbage
            for path_key in list(paths.keys()):
                steps = paths.get(path_key)
                if not isinstance(steps, list):
                    continue  # same reasoning as layer_ids above: a string
                              # would iterate into single characters
                kept = []
                dropped = False
                for step in steps:
                    if not isinstance(step, dict) or 'layerId' not in step:
                        # Plain step, or something we do not understand. Either
                        # way it is not ours to judge - leave it exactly as is.
                        kept.append(step)
                        continue
                    target = step.get('layerId')
                    if not _is_hashable(target):
                        # A dict/list where a layer id belongs. It can never
                        # name a peer, so it is undrawable - same outcome as a
                        # deleted peer below, reached without a set lookup that
                        # would raise TypeError and 500 the restore.
                        dropped = True
                        continue
                    if target == own_id:
                        # Points at its own layer, which is just the plain form
                        # written the long way (the client does this when a
                        # path starts on the owner and the user later drags the
                        # whole thing back). Normalize instead of dropping so
                        # the stored shape is identical to a never-crossed
                        # path, and so restoring twice cannot keep churning.
                        plain = {k: v for k, v in step.items() if k != 'layerId'}
                        kept.append(plain)
                        dropped = True  # the entry changed, so rewrite below
                        continue
                    if (target not in existing_layer_ids
                            or own_group is None
                            or group_of.get(target) != own_group):
                        # Peer deleted, owner ungrouped, or the two layers are
                        # no longer in the same group. Any of those makes the
                        # step undrawable; keeping it would render onto a panel
                        # that belongs to a different screen.
                        dropped = True
                        continue
                    if step.get('row') is None or step.get('col') is None:
                        # A cross-layer step with no cell to land on. Rare
                        # enough that it means a hand-edited or truncated file;
                        # drop it rather than let the renderer trip over it.
                        dropped = True
                        continue
                    kept.append(step)
                if not dropped:
                    continue  # untouched path - do not rewrite it at all
                if kept:
                    paths[path_key] = kept
                else:
                    # Every step pointed somewhere dead. An empty path is not a
                    # path: leaving the key behind would show the user a port
                    # or circuit that claims a custom route and draws nothing.
                    del paths[path_key]
    return project


def validate_group_settings(layers):
    """Do these layers agree on the settings a group has to share?

    Pure: reads nothing, mutates nothing, so the UI in a later step can call
    it on a candidate selection before any group exists.

    Returns ``{'ok': bool, 'conflicts': {field: [distinct values, ...]}}``.
    ``conflicts`` lists only the fields that actually disagree, in the order
    the values were first seen, so a resolve dialog can offer them as-is. A
    field missing from a layer reads as None and is a value like any other:
    one layer on 'brompton' and one with no processorType at all genuinely do
    not agree. Fewer than two layers can never disagree.
    """
    seen = {field: [] for field in GROUP_SHARED_SETTINGS}
    for layer in layers or []:
        if not isinstance(layer, dict):
            continue
        for field in GROUP_SHARED_SETTINGS:
            value = _group_setting_value(layer, field)
            if value not in seen[field]:
                seen[field].append(value)
    conflicts = {f: v for f, v in seen.items() if len(v) > 1}
    return {'ok': not conflicts, 'conflicts': conflicts}


def _rebuild_layer_geometry_from_panel_states(layer):
    """Re-run _build_panels using the layer's current panel states so per-panel
    halfTile changes propagate into x/y/width/height (column widths and row
    heights may collapse when an entire row/column becomes half).
    """
    states = {}
    # v0.10.8.1: `or []` not a `.get` default - a layer whose 'panels' key is
    # present but null reaches here from restore_project, and the default only
    # applies when the key is missing.
    for p in (layer.get('panels') or []):
        if not isinstance(p, dict):
            continue  # a null/garbage entry in the array must not 500 a restore
        states[(p.get('row', 0), p.get('col', 0))] = {
            'hidden': p.get('hidden', False),
            'blank': p.get('blank', False),
            'halfTile': p.get('halfTile', 'none'),
        }
    layer['panels'] = _build_panels(layer, states)


@socketio.on('connect')
def handle_connect():
    # The socket's handshake was asked the Origin already (the allowed
    # origins above); a page whose site name was pointed at this computer
    # sends none, and only its Host gives it away. Refused before the show
    # goes out.
    from routes_dialog import foreign_page_reason, log_foreign_page
    reason = foreign_page_reason()
    if reason:
        log_foreign_page('socket_rejected_foreign_page', reason)
        return False
    print('Client connected')
    # The page's id rides on the socket's query: a launch page closed with
    # its start page still open gives it up once its socket is gone
    # (routes_project._claim_launch).
    import routes_project
    routes_project.launch_socket_connected(request.args.get('page'), getattr(request, 'sid', None))
    # and only the designer's pages name one: a phone or an output window
    # holds no edits a save would have to wait for (show_file.settle_pages).
    if request.args.get('page'):
        import show_file
        from routes_dialog import _is_same_machine
        show_file.page_connected(getattr(request, 'sid', None), _is_same_machine(request.remote_addr or ''))
    # Which show it is, read before the snapshot (routes_project
    # show_token): a show opened in between gives the page the new project
    # under the old show's name, so its saves are refused, never misplaced.
    show = routes_project.show_token()
    # A snapshot, for the reason _emit_snapshot gives: a tablet joining while
    # a save lands must not walk the live project.
    emit('project_data', json.loads(json.dumps(current_project)))
    # The IDM phone names it on every save of a screen (idm-phone.js
    # noteShow); the other pages keep it for the writes they hold back
    # while the app seems gone (app-core.js SERVER_LINK).
    emit('project_show', {'show': show})
    # A guide running on another page holds the show: this page hears of
    # it at once (routes_project, one guide at a time).
    page = routes_project.guide_page()
    if page:
        emit('guide_state', {'page': page})

@socketio.on('disconnect')
def handle_disconnect():
    print('Client disconnected')
    import routes_project
    routes_project.launch_socket_gone(getattr(request, 'sid', None))
    import show_file
    show_file.page_gone(getattr(request, 'sid', None))
    _native_pad.BRIDGE.forget(getattr(request, 'sid', None))
    import assistant_tools
    assistant_tools.page_gone(getattr(request, 'sid', None))


@socketio.on('save_checked')
def handle_save_checked(data):
    """A page's answer to 'save_check': every edit it had waiting is on the
    server (show_file.settle_pages)."""
    if isinstance(data, dict):
        import show_file
        show_file.page_settled(request.sid, data.get('ask'), data.get('page'), data.get('redraw'))


@socketio.on('idm_highlight')
def handle_idm_highlight(data):
    """The IDM Locator's live highlight moved on one client (a mouse, the
    arrow keys, a tablet at the wall): pass it on to every other client, so
    the machine driving the wall shows it - and keep it on the project
    (idmHighlight), so a client that connects or reloads later shows it at
    once and a saved show keeps it. Never an undo step, and a pristine
    project stays pristine; the last mover wins (sanitize_idm_highlight)."""
    clean = sanitize_idm_highlight(data)
    if clean is None:
        return
    current_project['idmHighlight'] = idm_highlight_stored(clean, current_project)
    emit('idm_highlight', clean, broadcast=True, include_self=False)


# The computer's own game controller, read natively (native_pad.py): its
# states go to ONE designer page on this computer, the one with the IDM
# Locator tab open; a tablet or phone never hears of it.
import native_pad as _native_pad  # noqa: E402
_native_pad.BRIDGE.emit = lambda event, data, to=None: socketio.emit(event, data, to=to)
_native_pad.BRIDGE.log = lambda action, details=None: log_event(action, details)


@socketio.on('native_pad_watch')
def handle_native_pad_watch(data):
    """A page says its IDM Locator tab opened or closed, or its window
    took the focus with the tab open. Heard from a page on this computer
    only; the page gets the controller's status back."""
    from routes_dialog import _is_same_machine
    if not _is_same_machine(request.remote_addr or ''):
        return
    idm = bool(data.get('idm')) if isinstance(data, dict) else False
    emit('native_pad_status', _native_pad.BRIDGE.watch(getattr(request, 'sid', None), idm))


# ── Modularized route blueprints ──────────────────────────────────────────
# Registered late (after this module's own helpers/state are defined) so that
# blueprints which import from app.py resolve without a circular-import error.
#
# When this file runs as a script (python app.py) it executes under the name
# '__main__', so the blueprints' `from app import ...` would re-execute app.py
# a SECOND time as module 'app' and recurse back into these imports. Alias the
# module first so both names refer to this same instance.
if 'app' not in sys.modules:
    sys.modules['app'] = sys.modules[__name__]
# Moved out in the 1.0 modularization; tests import these from `app`, so
# they are re-exported here by name. Nothing in this file calls them.
from resolume_geometry import (  # noqa: E402,F401
    _export_units, _export_unit_bounds, _compute_panel_contour,
    _compute_layers_contour, _compute_layers_islands, _layer_has_hidden_panels,
    _export_unit_needs_polygon, _export_unit_shapes, _resolume_polygon,
    _resolume_slice, generate_resolume_xml,
)
from routes_export import (  # noqa: E402,F401
    export_bp, create_psd_for_view, decode_base64_image, render_layer_to_image,
    render_unit_to_image, _export_unit_drawn_members,
)
from routes_system import system_bp  # noqa: E402
from routes_dialog import dialog_bp  # noqa: E402
from routes_presets import presets_bp  # noqa: E402
from routes_layouts import layouts_bp  # noqa: E402
from routes_distro_presets import distro_presets_bp  # noqa: E402
from routes_cable_stock import cable_stock_bp  # noqa: E402
from routes_version import version_bp  # noqa: E402
from routes_logs import logs_bp  # noqa: E402
from routes_panel_catalog import panel_catalog_bp  # noqa: E402
from routes_preferences import preferences_bp  # noqa: E402
from routes_language import language_bp  # noqa: E402
from routes_project import project_bp  # noqa: E402
from routes_canvas import canvas_bp  # noqa: E402
from routes_output import output_bp  # noqa: E402
from routes_layers import layers_bp  # noqa: E402
from routes_processors import processors_bp  # noqa: E402
from routes_port_assignment import port_assignment_bp  # noqa: E402
from routes_pull_sheet import pull_sheet_bp  # noqa: E402
from routes_cable_labels import cable_labels_bp  # noqa: E402
from routes_idm_phone import idm_phone_bp  # noqa: E402
from routes_fiber_phone import fiber_phone_bp  # noqa: E402
from routes_mcp import mcp_bp  # noqa: E402
app.register_blueprint(system_bp)
app.register_blueprint(dialog_bp)
app.register_blueprint(presets_bp)
app.register_blueprint(layouts_bp)
app.register_blueprint(distro_presets_bp)
app.register_blueprint(cable_stock_bp)
app.register_blueprint(version_bp)
app.register_blueprint(logs_bp)
app.register_blueprint(panel_catalog_bp)
app.register_blueprint(preferences_bp)
app.register_blueprint(language_bp)
app.register_blueprint(project_bp)
app.register_blueprint(canvas_bp)
app.register_blueprint(output_bp)
app.register_blueprint(layers_bp)
app.register_blueprint(processors_bp)
app.register_blueprint(port_assignment_bp)
app.register_blueprint(pull_sheet_bp)
app.register_blueprint(cable_labels_bp)
app.register_blueprint(idm_phone_bp)
app.register_blueprint(fiber_phone_bp)
app.register_blueprint(mcp_bp)
app.register_blueprint(export_bp)


# The address the server was told to listen on, recorded so the native
# dialog routes can tell "this machine reached at its own LAN IP" apart from
# a genuine remote client. Set by whichever launcher binds the socket; None
# means unknown, and routes_dialog then trusts loopback only (fails closed).
BOUND_HOST = None


def run_server(host='127.0.0.1', port=8050):
    """Start the Flask-SocketIO server. Called by the launcher or __main__."""
    global BOUND_HOST
    BOUND_HOST = host
    import assistant_link
    assistant_link.serving(host, port)
    socketio.run(app, host=host, port=port, debug=not getattr(sys, 'frozen', False), allow_unsafe_werkzeug=True)


if __name__ == '__main__':
    import socket as _socket

    # Get local IP address for display
    def get_local_ip():
        try:
            s = _socket.socket(_socket.AF_INET, _socket.SOCK_DGRAM)
            s.connect(('8.8.8.8', 80))
            ip = s.getsockname()[0]
            s.close()
            return ip
        except:
            return 'unknown'

    local_ip = get_local_ip()

    # Allow `--port N` (or `--port=N`) on the command line to override 8050.
    # Useful when running alongside other Flask apps on the same machine.
    _port = 8050
    _argv = sys.argv[1:]
    for i, a in enumerate(_argv):
        if a == '--port' and i + 1 < len(_argv):
            try: _port = int(_argv[i + 1])
            except ValueError: pass
        elif a.startswith('--port='):
            try: _port = int(a.split('=', 1)[1])
            except ValueError: pass

    print('=' * 60)
    print('LED RASTER DESIGNER')
    print('=' * 60)
    print('Server starting...')
    print(f'Local access:   http://127.0.0.1:{_port}')
    print(f'Network access: http://{local_ip}:{_port}')
    print('=' * 60)

    # Auto-open browser when running as bundled executable
    if getattr(sys, 'frozen', False):
        import webbrowser
        import threading
        threading.Timer(1.5, lambda: webbrowser.open(f'http://127.0.0.1:{_port}')).start()

    run_server(host='0.0.0.0', port=_port)

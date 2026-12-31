"""
The open show and its file.

What the server keeps beside the show it holds, and never in it (a show file
travels between computers and people, a folder on this one does not):

* what was last saved or opened (`saved`), so "does the show differ from its
  last save?" is answered by comparing, not by counting edits;
* which file that was (`path`) and the folder its exports went to last
  (`exports`), so the save and export windows start there. The export
  folder of each show file outlives the app (show_spots.json, beside the
  launcher's settings), keyed by the file's whole path: two shows of one name
  in two folders each keep their own.

And the save that needs no page: the launcher's Quit offers Save, and the
file it writes is made here, from the show the server holds (save_show).
Every page open on it is asked first to send what it still has waiting
(settle_pages), so the last edit is in the file.
"""
import json
import os
import re
import secrets
import threading
import time

import app
import i18n
from app import log_event, socketio

# The power rules a show this build writes is laid out by, stamped in every
# file: app-power-sources.js POWER_RULES (test_save_on_quit holds them equal).
POWER_RULES = 5

_lock = threading.RLock()


def _nothing_held():
    return {'path': None, 'exports': None, 'saved': None}


# The open show's own (above), its open circuit redraw as the page that has it
# said it, and, while a guide's demo show stands on the server, the person's
# show with what was held for it.
_state = {'held': _nothing_held(), 'redraw': None, 'kept': None}


def reset():
    """Nothing known of the open show's file (a fresh server run)."""
    with _lock:
        _state.update({'held': _nothing_held(), 'redraw': None, 'kept': None})


# ── The show put aside, and back ──────────────────────────────────────────

def _flag():
    import routes_project
    return routes_project.project_unsaved()


def show_replaced(reason):
    """A whole show is about to take the open one's place (routes_project
    SHOW_CHANGE_REASONS). A guide's demo show is nobody's file: the person's
    show stays kept with its file until the guide puts it back, so a quit
    in the middle of a guide saves the person's show, never the demo."""
    with _lock:
        kept = _state['kept']
        if reason == 'guide':
            if kept is None:
                _state['kept'] = {'show': app.current_project, 'held': _state['held'],
                                  'redraw': _state['redraw'], 'unsaved': _flag()}
                _state['held'], _state['redraw'] = _nothing_held(), None
            return
        _state['kept'] = None
        if reason == 'guide_end' and kept is not None:
            _state['held'], _state['redraw'] = kept['held'], kept['redraw']
        else:
            _state['held'], _state['redraw'] = _nothing_held(), None


def _persons():
    """The person's own show and what is held for it."""
    with _lock:
        kept = _state['kept']
        if kept is not None:
            return dict(kept)
        return {'show': app.current_project, 'held': _state['held'],
                'redraw': _state['redraw'], 'unsaved': _flag()}


def show_name():
    show = _persons()['show']
    name = show.get('name') if isinstance(show, dict) else None
    return name if isinstance(name, str) and name.strip() else 'this project'


def saved_show():
    """The open show as it was last saved or opened, or None."""
    with _lock:
        return _state['held']['saved']


def note_saved(show, path=None, held=None):
    """`show` is what the open show's file holds now: just saved, opened or
    made new. `path` is the file, when this computer knows it; without one
    the file known so far stays."""
    with _lock:
        held = _state['held'] if held is None else held
        held['saved'] = show
        if not path:
            return
        held['path'] = path
        spot = _read_spots().get(_spot_key(path)) or {}
        if held['exports']:
            _keep_spot(path, held['exports'])
        else:
            held['exports'] = spot.get('exports')


def note_redraw(page, record, finished=False):
    """The circuit redraw a page has open (app-run-overrides
    _powerRedrawRecord), or that it has none. A page with none says nothing
    of another page's, unless it is the one that ended it (`finished`)."""
    with _lock:
        now = _state['redraw']
        if isinstance(record, dict):
            _state['redraw'] = {'page': page, 'record': record}
        elif now is not None and (finished or now['page'] == page):
            _state['redraw'] = None


# ── Does the show differ from its last save? ──────────────────────────────
#
# The same rules as the page's (app-project-io.js sameShow), and
# test_save_on_quit holds the two to one table of cases.

# Not the show: who wrote it, what is up on the screen (the canvas, the 3D
# view, a redraw left open, the live IDM highlight), the ids to give out next.
NOT_THE_SHOW = {'app_version', 'powerRules', 'format_version', 'is_pristine',
                'active_canvas_id', 'idmHighlight', 'openPowerRedraw', 'riggingTool',
                'stage3dCamera', 'stage3dUnits', 'stage3dGrid', 'stage3dBars', 'stage3dCorners',
                'next_processor_seq', 'next_group_seq', 'next_beach_seq'}
# The active canvas's own values, copied to the root of the show.
CANVAS_COPIES = {'raster_width', 'raster_height', 'show_raster_width', 'show_raster_height',
                 'data_flow_perspective', 'power_perspective'}
# Off is what a screen without the key is.
OFF_WHEN_MISSING = {'locked', 'lowLatency', 'powerMaximize', 'powerCustomPath',
                    'powerRandomColors', 'powerColorCodedView', 'showPowerCircuitAmps',
                    'halfFirstColumn', 'halfLastColumn', 'halfFirstRow', 'halfLastRow'}


def _runtime_key(key):
    return len(key) > 1 and key.startswith('_')


def _blank(value):
    """Nothing there: no value, an empty list, or an object of nothing."""
    if value is None:
        return True
    if isinstance(value, list):
        return not value
    if isinstance(value, dict):
        return all(_runtime_key(k) or _blank(v) for k, v in value.items())
    return False


def _same(a, b, key=None):
    if isinstance(a, dict) and isinstance(b, dict):
        return all(_runtime_key(k) or _same(a.get(k), b.get(k), k) for k in a.keys() | b.keys())
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    if key in OFF_WHEN_MISSING and (a is False or a is None) and (b is False or b is None):
        return True
    if _blank(a) and _blank(b):
        return True
    if isinstance(a, bool) != isinstance(b, bool):
        return False
    return type(a) in (int, float, str, bool) and a == b


def same_show(a, b):
    """Would a save of `a` and a save of `b` hold the same show?"""
    if not isinstance(a, dict) or not isinstance(b, dict):
        return False
    skip = set(NOT_THE_SHOW)
    if a.get('canvases') and b.get('canvases'):
        skip |= CANVAS_COPIES
    return all(k in skip or _runtime_key(k) or _same(a.get(k), b.get(k), k)
               for k in a.keys() | b.keys())


def _copy(show):
    """The show as it is now, its own object. Other requests write the
    live one meanwhile, so a copy that met a change is taken again."""
    for _ in range(20):
        try:
            return json.loads(json.dumps(show))
        except RuntimeError:
            time.sleep(0.02)
    return json.loads(json.dumps(show))


def differs_from_save():
    """The show has changes that its file does not. The pages keep the quick
    answer (routes_project project_unsaved: an edit since the last save);
    when that says yes, the show is compared with what was saved, so a value
    changed and changed back is no change. With no page open there is nobody
    to say it (a phone at the wall marks tiles on its own), so the show is
    compared either way."""
    mine = _persons()
    saved = mine['held']['saved']
    if saved is None:
        return mine['unsaved']
    with _lock:
        said = bool(_pages) or _state['kept'] is not None
    if said and not mine['unsaved']:
        return False
    return not same_show(saved, _copy(mine['show']))


# ── The open pages, asked for what they still hold ────────────────────────
#
# An edit waits up to half a second in its page before it is a step, and what
# the step works out (the multi numbers, a mirror's map) goes to the server
# then. A quit asks every open page to finish that now, and to say so.

_pages = {}     # socket id -> is that page on this computer
_asks = {}      # ask id -> socket ids that have not answered
_answered = threading.Condition(_lock)

# A page on this computer that is only busy (drawing a binder) gets this long.
# A tablet that went to sleep never answers, so it is not waited for as long.
HERE_WAITS = 4.0
AWAY_WAITS = 1.5


def page_connected(sid, here):
    if sid:
        with _lock:
            _pages[sid] = bool(here)


def page_gone(sid):
    with _answered:
        _pages.pop(sid, None)
        for left in _asks.values():
            left.discard(sid)
        _answered.notify_all()


def page_settled(sid, ask, page=None, redraw=None):
    """A page's answer to 'save_check': its edits are on the server."""
    with _answered:
        if sid not in _pages or ask not in _asks:
            return
        if _state['kept'] is None:
            note_redraw(page, redraw)
        _asks[ask].discard(sid)
        _answered.notify_all()


def settle_pages():
    """Every open page has sent the edits it had waiting. True when a page on
    this computer did not answer in time: it may hold one still."""
    with _answered:
        if not _pages:
            return False
        ask = secrets.token_hex(8)
        left = _asks[ask] = set(_pages)
    try:
        socketio.emit('save_check', {'ask': ask})
        start = time.monotonic()
        with _answered:
            while left:
                here = any(_pages.get(sid) for sid in left)
                wait = (HERE_WAITS if here else AWAY_WAITS) - (time.monotonic() - start)
                if wait <= 0:
                    break
                _answered.wait(min(wait, 0.25))
            silent = [bool(_pages.get(sid)) for sid in left]
    finally:
        with _lock:
            _asks.pop(ask, None)
    if silent:
        log_event('save_check_silent', {'here': silent.count(True), 'away': silent.count(False)})
    return any(silent)


def quit_would_lose_changes():
    """For every Quit: must the person be asked about saving first?"""
    return settle_pages() or differs_from_save()


# ── Where the save, open and export windows start ─────────────────────────

SPOTS_FILE = None      # the tests' own; None: beside the launcher's settings
SPOTS_KEPT = 300       # the shows used last; older ones are let go


def _spots_path():
    if SPOTS_FILE:
        return SPOTS_FILE
    from launcher_settings import get_config_dir
    return os.path.join(get_config_dir(), 'show_spots.json')


def _spot_key(path):
    return os.path.normcase(os.path.abspath(path))


def _read_spots():
    try:
        with open(_spots_path(), 'r', encoding='utf-8') as f:
            spots = json.load(f)
    except (OSError, ValueError):
        return {}
    if not isinstance(spots, dict):
        return {}
    return {k: v for k, v in spots.items()
            if isinstance(v, dict) and isinstance(v.get('exports'), str)}


def _keep_spot(path, exports):
    """Best effort: a folder that cannot be noted is no reason to stop a
    save or an export."""
    spots = _read_spots()
    spots[_spot_key(path)] = {'exports': exports, 'at': time.time()}
    if len(spots) > SPOTS_KEPT:
        def when(item):
            at = item[1].get('at')
            return at if isinstance(at, (int, float)) else 0
        spots = dict(sorted(spots.items(), key=when)[-SPOTS_KEPT:])
    try:
        target = _spots_path()
        with open(target + '.tmp', 'w', encoding='utf-8') as f:
            json.dump(spots, f, indent=1, ensure_ascii=False)
        os.replace(target + '.tmp', target)
    except (OSError, ValueError) as exc:
        log_event('show_spot_not_kept', {'error': f'{type(exc).__name__}: {exc}'})


def usable_folder(folder, wait=2.0):
    """`folder` when it is there now, else None. A drive that is not
    connected can hold the question for a long time, so it is not waited
    for."""
    if not folder:
        return None
    found = []
    look = threading.Thread(target=lambda: found.append(os.path.isdir(folder)),
                            name='lrd-folder-check', daemon=True)
    look.start()
    look.join(wait)
    return folder if found == [True] else None


def _folder_of(path):
    return usable_folder(os.path.dirname(path)) if path else None


def _start_of(held, suggested):
    if not held['path']:
        return None, suggested
    return _folder_of(held['path']), os.path.basename(held['path'])


def save_start(suggested):
    """(folder, name) the open show's save window starts with: where the
    show was last saved or opened from, and that file's name."""
    with _lock:
        held = _state['held']
    return _start_of(held, suggested)


def open_start():
    with _lock:
        path = _state['held']['path']
    return _folder_of(path)


def export_start():
    """The folder this show was last exported to, else its own."""
    with _lock:
        exports, path = _state['held']['exports'], _state['held']['path']
    return usable_folder(exports) or _folder_of(path)


def note_export(folder):
    """An export of the open show went to `folder`. It says nothing about
    where the show itself is saved."""
    if not folder:
        return
    with _lock:
        held = _state['held']
        held['exports'] = folder
        if held['path']:
            _keep_spot(held['path'], folder)


# ── The save that needs no page ───────────────────────────────────────────

def file_text(show, redraw=None):
    """`show` as its file holds it: what the page's own Save writes
    (app-project-io.js serializeProjectForFile), with this build's version
    and power rules stamped on and a circuit redraw still open written
    beside it."""
    from updater import get_current_version
    project = _copy(show)
    project['app_version'] = get_current_version()
    project['powerRules'] = POWER_RULES
    if redraw:
        project['openPowerRedraw'] = redraw['record']
    return json.dumps(project, indent=2, ensure_ascii=False)


def file_name(name):
    """A show's name as a file name (app-export-io.js sanitizeFilename)."""
    clean = re.sub(r'[\\/:*?"<>|\x00-\x1f]', '_', f'{name}.json')
    return re.sub(r'^[\s.]+|[\s.]+$', '', clean) or 'untitled'


MSG_NO_SAVE_WINDOW = i18n.say('The save window did not open. Save from the File menu in the designer instead.')


def own_file():
    """The file the person's show was last saved to or opened from, while
    its folder is there; else None."""
    path = _persons()['held']['path']
    return path if path and _folder_of(path) else None


def save_show(over=None):
    """Ask where to save the person's show and write it there, with no page's
    help. {'ok': True, 'path'} once the file is written; {'canceled': True}
    when the person closed the save window; else {'error': why}. `over`: the
    show's own file (own_file), written over with no window, for an assistant
    the person has just allowed to."""
    import routes_dialog
    import routes_project
    mine = _persons()
    folder, name = _start_of(mine['held'], file_name(mine['show'].get('name') or 'untitled'))
    if over:
        path, status = (over, 'ok') if over == own_file() else (None, 'moved')
    else:
        path, status = routes_dialog.choose_save_file(name, folder)
    if not path:
        log_event('save_show_no_path', {'status': status})
        if status != 'unavailable':
            return {'ok': False, 'canceled': True}
        return {'ok': False, 'error': MSG_NO_SAVE_WINDOW}
    # The edits made while the window was up are in the file too.
    settle_pages()
    mine = _persons()
    try:
        text = file_text(mine['show'], mine['redraw'])
        routes_dialog.write_to_disk(path, text.encode('utf-8', 'replace'))
    except Exception as exc:
        log_event('save_show_failed', {'path': path, 'error': f'{type(exc).__name__}: {exc}'})
        why = exc.args[0] if exc.args and isinstance(exc.args[0], i18n.Said) else str(exc)
        return {'ok': False, 'error': getattr(exc, 'strerror', None) or why}
    note_saved(json.loads(text), path, mine['held'])
    with _lock:
        kept = _state['kept']
        if kept is not None:
            kept['unsaved'] = False
    if kept is None:
        routes_project.set_project_unsaved(False)
        socketio.emit('project_saved', {'client': '', 'show': routes_project.show_token()})
    log_event('save_show', {'path': path, 'bytes': len(text)})
    return {'ok': True, 'path': path}

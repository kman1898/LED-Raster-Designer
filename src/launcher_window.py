"""
LED Raster Designer - Branded Launcher Window

A splash/control window (launcher_window.html) rendered in the
OS-native webview via pywebview. Shows server status and exposes the launch
controls (interface, port, browser + open-on-launch, run at login, start
minimized) plus Launch GUI / Hide / Quit.

Pure Python; the UI reuses the app's own web styling so it matches the brand.
This window coexists with the tray / menu-bar launchers and shares the same
settings.json, so a change here is reflected there and vice versa.
"""
import sys
import os
import re
import threading
import time

if getattr(sys, 'frozen', False):
    BASE_DIR = sys._MEIPASS
    APP_DIR = os.path.dirname(sys.executable)
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))
    APP_DIR = BASE_DIR

if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

import i18n
from launcher_settings import (
    load_settings, save_settings, get_network_interfaces, set_run_at_login,
    get_ssl_context, get_available_browsers, open_url,
    follow_language, launcher_language, tr,
)

HTML_FILE = os.path.join(BASE_DIR, 'launcher_window.html')

_socketio = None
_server_running = False

# .NET Framework 4.7.2. pythonnet's Python.Runtime.dll targets .NET Standard
# 2.0, and 4.7.2 is the first Framework release that can bind the netstandard
# facades in-box. On anything older the CLR opens the DLL but fails to resolve
# its entry point, so the launcher window can't start.
DOTNET_FRAMEWORK_MIN_RELEASE = 461808


def _launcher_log(action, details, source='launcher'):
    """Best-effort write into the app's JSON log (Help -> Show Logs).

    Falls back to a plain file next to the executable when app.py can't be
    imported: a crash that early would otherwise leave nothing on disk at all,
    which is precisely the case this exists for.
    """
    try:
        import app as app_module
        app_module.log_event(action, details, source=source)
        return
    except Exception:
        pass
    try:
        import json as _json
        import datetime as _dt
        line = _json.dumps({
            'timestamp': _dt.datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
            'source': source,
            'action': action,
            'details': details or {},
        }, ensure_ascii=False)
        with open(os.path.join(APP_DIR, 'launcher_crash.log'), 'a',
                  encoding='utf-8') as f:
            f.write(line + '\n')
    except Exception:
        pass


def _format_exc(exc):
    import traceback
    return ''.join(
        traceback.format_exception(type(exc), exc, exc.__traceback__))


def _install_crash_logger():
    """Record any uncaught exception, on the main thread or a worker.

    The Windows build is windowed (console=False), so without this a startup
    crash writes its traceback to a stderr nobody can read: the app simply
    dies, or leaves a tray icon behind with no explanation anywhere on disk.
    """
    def _log(exc_type, exc, tb, thread=None):
        try:
            import traceback as _tb
            name = getattr(exc_type, '__name__', str(exc_type))
            _launcher_log('launcher_crash', {
                'error': f'{name}: {exc}',
                'thread': thread or 'main',
                'traceback': ''.join(_tb.format_exception(exc_type, exc, tb)),
            })
        except Exception:
            pass

    def _hook(exc_type, exc, tb):
        _log(exc_type, exc, tb)
        try:
            sys.__excepthook__(exc_type, exc, tb)
        except Exception:
            pass

    sys.excepthook = _hook

    # Python 3.8+: an exception that kills a thread never reaches
    # sys.excepthook, so the Flask server thread dying would be silent too.
    try:
        def _thread_hook(args):
            _log(args.exc_type, args.exc_value, args.exc_traceback,
                 thread=getattr(args.thread, 'name', None))
        threading.excepthook = _thread_hook
    except Exception:
        pass


def _windows_dotnet_release():
    """The installed .NET Framework 4.x release number, or None."""
    try:
        import winreg
        path = r'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full'
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, path) as key:
            return int(winreg.QueryValueEx(key, 'Release')[0])
    except Exception:
        return None


def _log_startup_environment():
    """One line in the log describing the machine we're running on.

    Turns "it won't open on my PC" into something answerable from the log
    alone, without a remote debugging session.
    """
    info = {
        'version': _read_version(),
        'platform': sys.platform,
        'frozen': bool(getattr(sys, 'frozen', False)),
        'python': sys.version.split()[0],
    }
    try:
        import platform as _pl
        info['os'] = _pl.platform()
        info['machine'] = _pl.machine()
    except Exception:
        pass
    if sys.platform == 'win32':
        release = _windows_dotnet_release()
        info['dotnet_framework_release'] = release
        info['dotnet_framework_ok'] = bool(
            release is not None and release >= DOTNET_FRAMEWORK_MIN_RELEASE)
        try:
            import importlib.metadata as _md
            for dist in ('pywebview', 'pythonnet', 'clr-loader', 'pystray'):
                try:
                    info[f'{dist}_version'] = _md.version(dist)
                except Exception:
                    pass
        except Exception:
            pass
        # Captured BEFORE _clear_mark_of_the_web() mutates anything, so a
        # failure report says what the state actually WAS.
        info['assemblies'] = _assembly_evidence()
    _launcher_log('launcher_environment', info)


# The three assemblies whose failure to load costs the native window. Named
# explicitly because "walk the bundle" produces noise, and these are the ones
# the traceback ever implicates.
_KEY_ASSEMBLIES = (
    os.path.join('_internal', 'pythonnet', 'runtime', 'Python.Runtime.dll'),
    os.path.join('_internal', 'clr_loader', 'ffi', 'dlls', 'amd64', 'ClrLoader.dll'),
    os.path.join('_internal', 'webview', 'lib', 'Microsoft.Web.WebView2.Core.dll'),
)


def _zone_identifier_of(path):
    """The literal contents of path:Zone.Identifier, or None if untagged.

    THIS is the evidence. `ZoneId=3` (internet) vs absent is the entire
    difference between "Windows blocked the DLL" and "something else did", and
    a previous round of this bug was spent guessing because nobody had read
    it. HostUrl usually names where it was downloaded from too.
    """
    try:
        with open(path + ':Zone.Identifier', 'r', encoding='utf-8', errors='replace') as fh:
            return fh.read().strip()[:200]
    except OSError:
        return None


def _assembly_evidence():
    """Facts about the assemblies that decide whether the window can start.

    Deliberately facts and not a verdict: size and hash catch antivirus
    quarantine or truncation, the zone tag catches Mark of the Web, and the
    drive type catches the UNC / mapped-drive / removable case, which throws
    the SAME exception with no tag involved at all.
    """
    out = {}
    try:
        import ctypes
        import hashlib
        out['app_dir'] = APP_DIR
        out['app_dir_len'] = len(APP_DIR)
        try:
            drive = os.path.splitdrive(APP_DIR)[0] + os.sep
            out['drive_type'] = int(ctypes.windll.kernel32.GetDriveTypeW(drive))
        except Exception:
            pass
        out['pythonnet_runtime_env'] = os.environ.get('PYTHONNET_RUNTIME')
        out['is_64bit'] = sys.maxsize > 2 ** 32
        for rel in _KEY_ASSEMBLIES:
            full = os.path.join(APP_DIR, rel)
            name = os.path.basename(rel)
            entry = {'exists': os.path.exists(full)}
            if entry['exists']:
                try:
                    entry['size'] = os.path.getsize(full)
                    with open(full, 'rb') as fh:
                        entry['sha256_8'] = hashlib.sha256(fh.read()).hexdigest()[:8]
                except OSError as exc:
                    entry['read_error'] = str(exc)
                entry['zone'] = _zone_identifier_of(full)
            out[name] = entry
    except Exception as exc:
        out['error'] = f'{type(exc).__name__}: {exc}'
    return out


def _launcher_failure_hint():
    """Plain-language guess at why the native window refused to start:
    English, as the log takes it; tr() for the person."""
    if sys.platform != 'win32':
        return i18n.say('See the app log for details.')
    release = _windows_dotnet_release()
    if release is None:
        return i18n.say('Microsoft .NET Framework 4.8 does not appear to be '
                        'installed. Installing it should restore the window.')
    if release < DOTNET_FRAMEWORK_MIN_RELEASE:
        return i18n.say('Microsoft .NET Framework looks older than 4.7.2 '
                        '(release {release}). Updating to 4.8 should restore the '
                        'window.', release=release)
    return i18n.say('Windows or antivirus may be blocking part of the app. Try '
                    'launching it once more. If it keeps happening, right-click the '
                    'downloaded .zip, choose Properties, check Unblock, then extract '
                    'it again, and send the log, which now records exactly what was '
                    'blocked.')


def _show_windows_error(title, message):
    try:
        import ctypes
        MB_OK = 0x0
        MB_ICONWARNING = 0x30
        MB_SETFOREGROUND = 0x10000
        ctypes.windll.user32.MessageBoxW(
            None, message, title, MB_OK | MB_ICONWARNING | MB_SETFOREGROUND)
    except Exception:
        pass


def _read_version():
    # A beta build names its tag ("v1.5.3-beta.1"), the same version the app
    # and its update check use; VERSION.txt below is the fallback.
    try:
        from updater import get_current_version
        return 'v' + get_current_version()
    except Exception:
        pass
    # encoding matters: VERSION.txt is UTF-8, but Windows' default open()
    # encoding is cp1252 — the resulting UnicodeDecodeError (which is NOT an
    # OSError!) escaped, made get_state raise over the JS bridge, and left
    # the launcher window stuck on its placeholder data.
    for name in ('VERSION.txt',):
        path = os.path.join(BASE_DIR, name)
        try:
            with open(path, 'r', encoding='utf-8', errors='replace') as f:
                first = f.read().splitlines()
                for line in first:
                    line = line.strip()
                    if line.lower().startswith('v') and '.' in line:
                        return line.split()[0]
        except Exception:
            pass
    return 'v0.10.0'


def get_display_url(settings):
    host = settings.get('interface', '127.0.0.1')
    port = settings.get('port', 8050)
    display_host = host if host != '0.0.0.0' else '127.0.0.1'
    protocol = 'https' if settings.get('https_enabled', False) else 'http'
    return f'{protocol}://{display_host}:{port}/'


def start_flask_server(settings):
    """Run the Flask app in this thread (called from a background daemon)."""
    global _socketio, _server_running
    host = settings.get('interface', '127.0.0.1')
    port = int(settings.get('port', 8050))

    import app as _app_module
    from app import app, socketio, log_event
    _socketio = socketio

    ssl_ctx = get_ssl_context(settings)
    protocol = 'https' if ssl_ctx else 'http'
    log_event('server_start', {
        'port': port, 'host': host, 'protocol': protocol,
        'launcher': 'window',
    })

    kwargs = dict(host=host, port=port, debug=False, allow_unsafe_werkzeug=True)
    if ssl_ctx:
        kwargs['certfile'] = ssl_ctx[0]
        kwargs['keyfile'] = ssl_ctx[1]

    _server_running = True
    try:
        # Tell the app which address it is reachable at, so the native dialog
        # routes can recognize this machine when the user opens it at that
        # address rather than at localhost.
        _app_module.BOUND_HOST = host
        # and an assistant on this computer where to find it
        import assistant_link
        assistant_link.serving(host, port, bool(ssl_ctx))
        socketio.run(app, **kwargs)
    finally:
        _server_running = False


def _show_has_unsaved_changes():
    """Would quitting now lose changes? Every open page sends the edits it
    has waiting first (show_file.quit_would_lose_changes)."""
    try:
        import show_file
        return bool(show_file.quit_would_lose_changes())
    except Exception as exc:
        _launcher_log('launcher_quit_check_failed', {
            'error': f'{type(exc).__name__}: {exc}', 'traceback': _format_exc(exc)})
    try:
        import routes_project
        return bool(routes_project.project_unsaved())
    except Exception:
        return False     # no server ever ran: there is no show to lose


def _save_show():
    """Save the open show from here, with no page's help (show_file.save_show):
    {'ok': True}, {'canceled': True} or {'error': why}."""
    try:
        import show_file
        return show_file.save_show()
    except Exception as exc:
        _launcher_log('launcher_save_failed', {
            'error': f'{type(exc).__name__}: {exc}', 'traceback': _format_exc(exc)})
        return {'ok': False, 'error': str(exc)}


def _not_saved_note(result):
    """What the person is told when the Save they asked for did not happen."""
    if result.get('canceled'):
        return tr(i18n.say('The save was canceled, so the app did not quit.'))
    failed = tr(i18n.say('The show was not saved, so the app did not quit.'))
    # (Japanese and Chinese put no space after a sentence)
    return f"{failed}{'' if failed.endswith('。') else ' '}{tr(result.get('error')) or ''}".strip()


def _announce_quit():
    """Tell every open page the app is quitting, so it dims at once rather
    than after its reconnect grace (app-server-link.js 'app_quitting').
    Best effort: a page that misses it notices the server is gone anyway."""
    sio = _socketio
    if sio is None:
        return
    try:
        sio.emit('app_quitting', {})
        time.sleep(0.3)      # let the message leave before the process does
    except Exception:
        pass


QUIT_ASK_TITLE = i18n.say('Save changes?')
QUIT_ASK_TEXT = i18n.say("Save the changes to the show before the app quits? If you don't save, "
                         'your changes are lost. Any connected tablets and computers will disconnect.')


def _windows_button(number, english):
    """A message box's Yes or No as it reads on the box: Windows names its
    buttons in its own language, whatever the app is in."""
    try:
        import ctypes
        name = ctypes.windll.user32.MB_GetString
        name.restype = ctypes.c_wchar_p
        return re.sub(r'\(&.\)|&', '', name(number) or '').strip() or tr(english)
    except Exception:
        return tr(english)


def _ask_save_natively(note=''):
    """No launcher window to ask in: the system's own message box instead,
    in front. 'save', 'discard' or 'cancel'; None when it could not open.
    `note` says why it is asked again."""
    title, text = tr(QUIT_ASK_TITLE), tr(QUIT_ASK_TEXT)
    text = f'{note}\n\n{text}' if note else text
    save, discard, cancel = (tr(i18n.say('Save')), tr(i18n.say("Don't Save")), tr(i18n.say('Cancel')))
    try:
        if sys.platform == 'win32':
            import ctypes
            MB_YESNOCANCEL, MB_ICONWARNING = 0x3, 0x30
            MB_SETFOREGROUND, MB_TOPMOST = 0x10000, 0x40000
            buttons = tr(i18n.say('{yes} saves the show. {no} quits without saving.',
                                  yes=_windows_button(5, i18n.say('Yes')), no=_windows_button(6, i18n.say('No'))))
            answer = ctypes.windll.user32.MessageBoxW(
                None,
                f'{text}\n\n{buttons}',
                title,
                MB_YESNOCANCEL | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST)
            return {6: 'save', 7: 'discard', 2: 'cancel'}.get(answer)
        import subprocess
        from launcher_settings import no_window_flags
        if sys.platform == 'darwin':
            from routes_dialog import _applescript_quote as quote
            cmd = ['osascript', '-e', 'activate', '-e',
                   f'display dialog "{quote(text)}" with title "{quote(title)}" '
                   f'buttons {{"{quote(cancel)}", "{quote(discard)}", "{quote(save)}"}} '
                   f'default button "{quote(save)}" cancel button "{quote(cancel)}" with icon caution']
        else:
            cmd = ['zenity', '--question', f'--title={title}', f'--text={text}', '--no-markup',
                   f'--ok-label={save}', f'--cancel-label={cancel}', f'--extra-button={discard}']
        result = subprocess.run(cmd, capture_output=True, check=False, encoding='utf-8',
                                errors='replace', creationflags=no_window_flags())
        # Both say the button by the name it was given.
        if result.stdout.strip().removeprefix('button returned:') == discard:
            return 'discard'
        if result.returncode == 0:
            return 'save'
        # Cancel: osascript names it -128, zenity says nothing at all.
        if '-128' in result.stderr or (sys.platform != 'darwin' and result.returncode == 1
                                       and not result.stderr.strip()):
            return 'cancel'
        _launcher_log('launcher_quit_ask_failed', {'error': result.stderr.strip()[:300]})
    except Exception as exc:
        _launcher_log('launcher_quit_ask_failed', {'error': f'{type(exc).__name__}: {exc}'})
    return None


# The launcher's API once it exists. The server can be asked to quit (File >
# Quit, an update's Install and restart) as soon as it serves, which is
# before the window is up: quit_now covers that gap.
_LAUNCHER_API = None


def quit_now():
    """The launcher's Quit with no questions (the caller asked them): the
    route behind File > Quit and Install and restart (updater)."""
    api = _LAUNCHER_API
    if api is not None:
        api.quit()
    _stop_pad_reader()
    os._exit(0)


def _start_pad_reader(settings=None):
    """The computer's game controller, read natively for the IDM Locator
    (native_pad.py): its reader runs as a process of its own. Never stops
    the app: without pygame or a controller it just does not start."""
    try:
        import native_pad
        native_pad.start_reader(log=lambda action, details=None: _launcher_log(action, details),
                                settings=settings, save=save_settings)
    except Exception as exc:
        _launcher_log('native_pad_reader', {'state': 'failed', 'why': f'{type(exc).__name__}: {exc}'})


def _stop_pad_reader():
    try:
        import native_pad
        native_pad.stop_reader()
    except Exception:
        pass


def _closing_is_app_quit():
    """Is the launcher window closing because the app was told to quit?

    On macOS the app menu's Quit, Cmd+Q and a logout reach pywebview's
    applicationShouldTerminate_, which asks the same closing event the
    window's red X does. Answered as the X (hide), Cmd+Q only hid the
    launcher and the server kept serving every open page (owner,
    2026-11-10). The caller's frames say which one asked."""
    frame = sys._getframe(1)
    while frame is not None:
        if frame.f_code.co_name == 'applicationShouldTerminate_':
            return True
        frame = frame.f_back
    return False


def _on_closing_for(api):
    """The launcher window's closing handler.

    Close-to-hide: the window's X hides to the tray / menu-bar icon instead
    of quitting; closing the launcher would stop the server for every
    connected device. Quit lives in the window and the icon menu. The macOS
    app menu's Quit and Cmd+Q arrive here too, and they quit
    (_closing_is_app_quit): the close is canceled and the Quit goes the
    way the menu bar's does, asking first when the show is unsaved."""
    def on_closing():
        if _closing_is_app_quit():
            threading.Thread(target=api.request_quit, args=('app_menu',),
                             name='lrd-quit', daemon=True).start()
            return False
        api.hide()
        return False  # cancel the close
    return on_closing


def restart_flask_server(settings):
    if _socketio:
        try:
            _socketio.stop()
        except Exception:
            pass
        time.sleep(0.5)
    t = threading.Thread(target=start_flask_server, args=(settings,), daemon=True)
    t.start()


def _window_texts():
    """(language, {English: translation}) of the launcher window's page,
    which is English by itself: launcher_window.html applyWords."""
    lang = launcher_language()
    if lang == i18n.SOURCE:
        return lang, {}
    try:
        with open(HTML_FILE, encoding='utf-8') as fh:
            return lang, {key: i18n.t(key, lang) for key in i18n.template_strings(fh.read())}
    except Exception:
        return i18n.SOURCE, {}


class LauncherAPI:
    """Bridge exposed to the HTML via pywebview (window.pywebview.api)."""

    def __init__(self, settings):
        self.settings = settings
        self._window = None
        # Set when the native window failed to start; show() then falls back
        # to the browser so the tray's "Show Launcher" still does something
        # useful instead of raising into a dead window handle.
        self._window_unavailable = False
        # Held while the save window of a Quit is open.
        self._saving = threading.Lock()
        # Names the icon's menu again, once there is one.
        self._retitle_menu = None

    def language_changed(self):
        """Another language was picked in the app: the icon's menu and the
        window in it."""
        if self._retitle_menu:
            self._retitle_menu()
        if not self._window or self._window_unavailable:
            return

        def show_again():
            # Never on the GUI thread, nor in the pick's request.
            try:
                self._window.evaluate_js('window.requestState && window.requestState()')
            except Exception as exc:
                _launcher_log('launcher_language_failed', {
                    'error': f'{type(exc).__name__}: {exc}'})
        threading.Thread(target=show_again, name='lrd-language', daemon=True).start()

    # ── state ──────────────────────────────────────────────────────────────
    def get_state(self):
        s = self.settings
        # A raised exception here rejects the JS promise and the window keeps
        # its placeholder demo data (seen on Windows when the browser scan
        # tripped). Degrade each scan independently instead of failing whole.
        try:
            interfaces = get_network_interfaces()
        except Exception:
            interfaces = [('127.0.0.1', '127.0.0.1 (localhost)'),
                          ('0.0.0.0', tr(i18n.say('All Interfaces')))]
        try:
            browsers = get_available_browsers()
        except Exception:
            browsers = [('default', tr(i18n.say('System default')))]
        lang, texts = _window_texts()
        return {
            'lang': lang,
            'texts': texts,
            'version': _read_version(),
            'url': get_display_url(s),
            'running': _server_running,
            'port': s.get('port', 8050),
            'interfaces': interfaces,
            'interface': s.get('interface', '127.0.0.1'),
            'browsers': browsers,
            'browser': s.get('browser', 'default'),
            'open_browser_on_launch': s.get('open_browser_on_launch', False),
            'start_minimized': s.get('start_minimized', False),
            'run_at_login': s.get('run_at_login', False),
        }

    def _save(self):
        save_settings(self.settings)

    # ── setters ────────────────────────────────────────────────────────────
    def set_interface(self, ip):
        self.settings['interface'] = ip
        self._save()
        restart_flask_server(self.settings)
        return self.get_state()

    def set_port(self, port):
        try:
            p = int(str(port).strip())
        except (TypeError, ValueError):
            return self.get_state()
        if 1024 <= p <= 65535:
            self.settings['port'] = p
            self._save()
            restart_flask_server(self.settings)
        return self.get_state()

    def set_browser(self, key):
        self.settings['browser'] = key
        self._save()
        return self.get_state()

    def set_open_on_launch(self, enabled):
        self.settings['open_browser_on_launch'] = bool(enabled)
        self._save()
        return self.get_state()

    def set_start_minimized(self, enabled):
        self.settings['start_minimized'] = bool(enabled)
        self._save()
        return self.get_state()

    def set_run_at_login(self, enabled):
        self.settings['run_at_login'] = bool(enabled)
        self._save()
        set_run_at_login(bool(enabled))
        return self.get_state()

    # ── actions ────────────────────────────────────────────────────────────
    def launch_gui(self):
        open_url(get_display_url(self.settings), self.settings)

    def open_browser(self):
        open_url(get_display_url(self.settings), self.settings)

    def open_settings(self):
        # Reserved for an advanced settings panel (HTTPS, certs). No-op for now.
        return self.get_state()

    def hide(self):
        # Hide to the menu-bar (macOS) / tray (Windows) icon.
        # The icon's "Show Launcher" brings the window back.
        if self._window:
            self._window.hide()

    def minimize(self):
        # Kept for compatibility; the launcher hides rather than minimizes.
        self.hide()

    def mark_window_unavailable(self):
        """The native launcher window could not be created."""
        self._window = None
        self._window_unavailable = True

    def show(self):
        if self._window_unavailable:
            self.open_browser()
            return
        if self._window:
            self._window.show()
            if sys.platform == 'darwin':
                _mac_bring_window_front()
            else:
                self._raise_window()

    def _raise_window(self):
        """show() leaves a window minimized from its title bar minimized, and
        may leave a shown one behind the others: put it back up and on top."""
        try:
            self._window.restore()
            self._window.on_top = True
            self._window.on_top = False
        except Exception as exc:
            _launcher_log('launcher_raise_failed', {'error': f'{type(exc).__name__}: {exc}'})

    # ── quitting ───────────────────────────────────────────────────────────
    #
    # Quitting stops the server: every open page, here and on any tablet,
    # then dims with "LED Raster Designer isn't running" (app-server-link.js)
    # and comes back by itself when the app is started again. The window's
    # X only hides the launcher (run_window on_closing); every Quit, the
    # window's, the tray / menu-bar icon's, the macOS app menu's and Cmd+Q,
    # comes through request_quit, and the designer's File > Quit, which has
    # asked its own questions already, through quit (routes_version).

    def request_quit(self, source='launcher'):
        """A Quit the person chose in the launcher, the icon's menu or the
        macOS app menu. A show that differs from its last save asks first
        (Save, Don't Save, Cancel), in the launcher window (the designer asks
        its own: File > Quit). Returns {'ask': True} while the question is up
        or the person said no; otherwise the app quits."""
        _launcher_log('launcher_quit_requested', {'source': source})
        if _show_has_unsaved_changes():
            if self._ask_quit_unsaved(source):
                return {'ask': True}
        self.quit()
        return None

    def _ask_quit_unsaved(self, source):
        """Put the question in front of the person. True while the app must
        not quit yet: the question is up in the launcher window (its answer
        comes back through quit() or save_and_quit(), or is Cancel), or the
        person said no. False to quit now."""
        if self._window_unavailable or not self._window:
            return not self._quit_after_native_question()
        try:
            self.show()
        except Exception as exc:
            _launcher_log('launcher_show_failed', {'error': f'{type(exc).__name__}: {exc}'})
        if source == 'window':
            return True      # the window's own Quit shows the question itself

        def ask():
            # Never on the GUI thread: evaluate_js waits on it (macOS).
            if not self._ask_in_window() and self._quit_after_native_question():
                self.quit()
        threading.Thread(target=ask, name='lrd-quit-ask', daemon=True).start()
        return True

    def _ask_in_window(self):
        """The question up in the launcher window. False when the window's
        page did not say so: it never loaded, so nobody can see it."""
        try:
            loaded = getattr(getattr(self._window, 'events', None), 'loaded', None)
            if loaded is None or loaded.wait(5):
                if self._window.evaluate_js('window.showQuitAsk()') is True:
                    return True
            why = 'the page did not answer'
        except Exception as exc:
            why = f'{type(exc).__name__}: {exc}'
        _launcher_log('launcher_quit_ask_failed', {'error': why})
        return False

    def _quit_after_native_question(self):
        """Ask in the system's message box. True to quit: the show is saved,
        or the person chose not to save it. A save that was canceled or
        failed says so and asks again."""
        if not self._saving.acquire(blocking=False):
            return False     # already being asked
        try:
            note = ''
            while True:
                answer = _ask_save_natively(note)
                if answer == 'discard':
                    return True
                if answer == 'save':
                    result = _save_show()
                    if result.get('ok'):
                        return True
                    note = _not_saved_note(result)
                    continue
                if answer is None:
                    # Nothing can ask here: the designer can (File > Quit).
                    self.open_browser()
                return False
        finally:
            self._saving.release()

    def save_and_quit(self):
        """The launcher window's Save: the save window, the file written,
        then the quit. A save that did not happen quits nothing and answers
        {'note': why}."""
        if not self._saving.acquire(blocking=False):
            return {'busy': True}
        try:
            result = _save_show()
        finally:
            self._saving.release()
        if not result.get('ok'):
            _launcher_log('launcher_save_not_done', result)
            return {'note': _not_saved_note(result)}
        self.quit()
        return {'ok': True}

    def quit(self):
        """Quit now: the icon goes, every page is told, the window goes,
        and the process (with its server) exits."""
        icon = getattr(self, '_tray_icon', None)
        try:
            if icon is not None:
                icon.stop()
        except Exception:
            pass
        _announce_quit()
        _stop_pad_reader()
        try:
            if self._window:
                self._window.destroy()
        finally:
            os._exit(0)


def _mac_bring_window_front():
    """Force the launcher window visibly on top (macOS).

    As an Accessory (no-Dock) app, neither launch nor NSApp activation
    reliably raises the window on modern macOS (cooperative activation lets
    the frontmost app keep focus), so the splash could open BEHIND whatever
    the user was working in. orderFrontRegardless() is the documented API for
    exactly this, plus a briefly-floating window level to guarantee it tops
    full-screen-ish stacks; the level is restored right after.
    """
    try:
        import AppKit
        from PyObjCTools import AppHelper

        def raise_window():
            try:
                AppKit.NSApp.activateIgnoringOtherApps_(True)
                # Only touch ordinary windows. NSApp.windows() also holds the
                # menu-bar status item's own window, which lives above the
                # menu bar; dropping it to Floating/Normal hid the icon behind
                # the menu bar, leaving a blank, unclickable gap.
                raised = [w for w in AppKit.NSApp.windows()
                          if w.isVisible()
                          and w.level() == AppKit.NSNormalWindowLevel]
                for w in raised:
                    w.setLevel_(AppKit.NSFloatingWindowLevel)
                    w.orderFrontRegardless()

                def settle():
                    try:
                        for w in raised:
                            w.setLevel_(AppKit.NSNormalWindowLevel)
                    except Exception:
                        pass
                AppHelper.callLater(2.0, settle)
            except Exception:
                pass

        AppHelper.callAfter(raise_window)
    except Exception:
        pass


# ── Menu-bar / tray icon (restores the hidden window) ──────────────────────

def _start_tray_windows(api):
    """System tray icon (Windows). pystray supports run_detached() on win32,
    so it runs alongside pywebview's UI loop on the main thread."""
    import pystray
    from pystray import Menu, MenuItem
    from launcher_pc import create_tray_icon_image

    def show(icon, item):
        api.show()

    def open_browser(icon, item):
        api.open_browser()

    def quit_app(icon, item):
        # The same Quit as the window's and the menu bar's: asks first when
        # the show has unsaved changes; quit() takes the icon away.
        api.request_quit('tray')

    def menu():
        return Menu(
            MenuItem(tr(i18n.say('Show Launcher')), show, default=True),
            MenuItem(tr(i18n.say('Open in Browser')), open_browser),
            Menu.SEPARATOR,
            MenuItem(tr(i18n.say('Quit LED Raster Designer')), quit_app),
        )

    icon = pystray.Icon(
        name='LED Raster Designer',
        icon=create_tray_icon_image(),
        title='LED Raster Designer',
        menu=menu(),
    )
    icon.run_detached()

    def retitle():
        icon.menu = menu()
        icon.update_menu()
    api._retitle_menu = retitle
    return icon


def _start_statusitem_mac(api):
    """Menu-bar status item (macOS), created inside pywebview's own Cocoa app
    via PyObjC (pywebview's cocoa backend already depends on PyObjC). Must be
    scheduled onto the main run loop; safe to call from webview.start(func=)."""
    import AppKit
    import objc
    from PyObjCTools import AppHelper
    from launcher_mac import _create_menubar_icon

    class _StatusDelegate(AppKit.NSObject):
        def initWithAPI_(self, launcher_api):
            self = objc.super(_StatusDelegate, self).init()
            if self is None:
                return None
            self._api = launcher_api
            return self

        def showLauncher_(self, sender):
            self._api.show()

        def openBrowser_(self, sender):
            self._api.open_browser()

        def quitApp_(self, sender):
            # Off the main thread: the question, if any, waits on it.
            threading.Thread(target=self._api.request_quit, args=('menubar',),
                             name='lrd-quit', daemon=True).start()

    def make():
        # No Dock icon at all: pywebview's cocoa backend
        # forces the Regular activation policy at startup (overriding the
        # bundle's LSUIElement), which left a Dock icon that did nothing.
        # Drop to Accessory: menu-bar item + window only.
        AppKit.NSApp.setActivationPolicy_(
            AppKit.NSApplicationActivationPolicyAccessory)
        bar = AppKit.NSStatusBar.systemStatusBar()
        item = bar.statusItemWithLength_(AppKit.NSVariableStatusItemLength)
        image = AppKit.NSImage.alloc().initWithContentsOfFile_(_create_menubar_icon())
        if image is not None:
            image.setSize_(AppKit.NSMakeSize(18, 18))
            image.setTemplate_(True)  # macOS recolors for light/dark menu bars
            item.button().setImage_(image)
        else:
            item.button().setTitle_('LRD')
        delegate = _StatusDelegate.alloc().initWithAPI_(api)
        menu = AppKit.NSMenu.alloc().init()
        named = []
        for title, selector in (
            (i18n.say('Show Launcher'), 'showLauncher:'),
            (i18n.say('Open in Browser'), 'openBrowser:'),
            (None, None),
            (i18n.say('Quit LED Raster Designer'), 'quitApp:'),
        ):
            if title is None:
                menu.addItem_(AppKit.NSMenuItem.separatorItem())
                continue
            mi = AppKit.NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(
                tr(title), selector, '')
            mi.setTarget_(delegate)
            menu.addItem_(mi)
            named.append((mi, title))
        item.setMenu_(menu)
        # Keep strong references or ObjC releases the item and it vanishes.
        api._status_refs = (item, delegate, image, menu)

        def retitle():
            for mi, title in named:
                mi.setTitle_(tr(title))
        api._retitle_menu = lambda: AppHelper.callAfter(retitle)
        # Bring the splash visibly to the front on launch (unless it
        # deliberately started hidden) — see _mac_bring_window_front.
        if not api.settings.get('start_minimized', False):
            _mac_bring_window_front()

    AppHelper.callAfter(make)


def _register_native_outputs(webview, api):
    """Output to Display opens its outputs as native windows owned by this
    GUI loop: full screen on the display the crew picks, with no dragging
    (output_native.py, routes_output.py). Without this the designer falls
    back to browser windows."""
    try:
        import output_native
        import routes_output
        host = output_native.NativeOutputHost(
            webview, lambda: get_display_url(api.settings), log=_launcher_log)
        routes_output.set_native_host(host)
    except Exception as exc:
        _launcher_log('output_native_unavailable', {
            'error': f'{type(exc).__name__}: {exc}',
            'traceback': _format_exc(exc),
        })


def run_window(settings):
    """Create and run the launcher window (blocks the main thread)."""
    import webview  # pywebview

    global _LAUNCHER_API
    api = LauncherAPI(settings)
    _LAUNCHER_API = api
    follow_language(settings, api.language_changed)

    # Position explicitly: in the frozen menu-bar (LSUIElement) app, default
    # placement put the window off-screen (observed at x=-922 on a single-
    # display Mac). Center horizontally, upper third vertically.
    # Height: pywebview's height includes the OS window chrome, so the page
    # viewport comes out shorter than requested. The layout needs ~489px of
    # content. macOS chrome is ~28px (518 fits exactly); Windows title bar +
    # borders are ~40 logical px and vary a little across versions, so give it
    # generous headroom — the footer is bottom-pinned in CSS, so extra slack
    # renders as clean spacing instead of clipped buttons.
    win_w = 468
    win_h = 518 if sys.platform == 'darwin' else 552
    pos = {}
    try:
        screen = webview.screens[0]
        pos['x'] = max(0, (screen.width - win_w) // 2)
        pos['y'] = max(0, (screen.height - win_h) // 3)
    except Exception:
        pass  # fall back to backend default placement

    window = webview.create_window(
        'LED Raster Designer',
        url=HTML_FILE,
        js_api=api,
        width=win_w,
        height=win_h,
        resizable=False,
        # Hidden start is safe: the tray / menu-bar icon can always restore it.
        hidden=settings.get('start_minimized', False),
        **pos,
    )
    api._window = window

    window.events.closing += _on_closing_for(api)

    _register_native_outputs(webview, api)

    # A failure in any of this used to escape main() entirely. With no console
    # on the frozen Windows build the traceback went nowhere, and because
    # pystray's detached icon runs on a non-daemon thread the process then sat
    # wedged in interpreter shutdown: a tray icon the user could neither open
    # nor quit. Every path below now degrades instead of dying.
    try:
        if sys.platform == 'win32':
            try:
                api._tray_icon = _start_tray_windows(api)
            except Exception as exc:
                _launcher_log('launcher_tray_failed', {
                    'error': f'{type(exc).__name__}: {exc}',
                    'traceback': _format_exc(exc),
                })
            webview.start()
        elif sys.platform == 'darwin':
            # The status item must be created after the Cocoa app starts;
            # start() runs the callback once the window/run loop are up.
            webview.start(func=_start_statusitem_mac, args=(api,))
        else:
            webview.start()
    except Exception as exc:
        _launcher_window_fallback(settings, api, exc)
        return
    # webview.start() only returns when the window is destroyed (Quit path).
    # Exit so the background Flask thread doesn't keep a headless server alive.
    _stop_pad_reader()
    os._exit(0)


def _launcher_window_fallback(settings, api, exc):
    """Keep the app usable when the native launcher window can't start.

    The window is only a control panel; the Flask server behind it is the
    actual app and is already running by this point. So log what happened,
    tell the user, hand them the browser, and hold the process open so the
    tray icon (including its Quit) keeps working.
    """
    hint = _launcher_failure_hint()
    _launcher_log('launcher_window_failed', {
        'error': f'{type(exc).__name__}: {exc}',
        'traceback': _format_exc(exc),
        'hint': hint,
    })
    api.mark_window_unavailable()
    # No GUI loop, so no native output windows: the designer opens browser
    # windows for its outputs instead.
    try:
        import routes_output
        routes_output.set_native_host(None)
    except Exception:
        pass

    url = get_display_url(settings)
    try:
        open_url(url, settings)
    except Exception:
        pass

    if sys.platform == 'win32':
        _show_windows_error(
            'LED Raster Designer',
            '\n\n'.join((
                tr(i18n.say("The launcher window couldn't start, so the app opened in your "
                            'browser instead.')),
                tr(i18n.say('Address: {url}', url=url)),
                tr(hint),
                tr(i18n.say('Full details were saved to the app log (Help → Show Logs).')))))

    # Hold the main thread. The tray icon's menu runs on its own thread and
    # needs a live interpreter to call back into; letting main() return here
    # would drop us into the same wedged shutdown this fix exists to prevent.
    # Quit from the tray calls os._exit().
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        os._exit(0)


def _setup_launcher_debug_log():
    """Route pywebview's logger into the app's main JSON log (log_event), so
    launcher/bridge diagnostics land in the same file as everything else and
    show up in Help -> Show Logs. The frozen window app has no console, so
    without this, bridge failures are invisible (this is how the dead js_api
    on Windows was finally diagnosed)."""
    try:
        import logging

        class _AppLogHandler(logging.Handler):
            def emit(self, record):
                try:
                    # Lazy import: by the time pywebview logs anything, the
                    # server thread has already imported app.
                    import app as app_module
                    app_module.log_event('launcher_debug', {
                        'level': record.levelname,
                        # format() appends the traceback when exc_info is set
                        'message': self.format(record),
                    }, source='launcher')
                except Exception:
                    pass

        handler = _AppLogHandler()
        handler.setFormatter(logging.Formatter('%(message)s'))
        logger = logging.getLogger('pywebview')
        logger.setLevel(logging.DEBUG)
        logger.addHandler(handler)
        logger.debug('launcher debug logging -> app log (platform=%s, frozen=%s)',
                     sys.platform, getattr(sys, 'frozen', False))
    except Exception:
        pass



# ── Mark of the Web ───────────────────────────────────────────────────────
#
# Windows tags every file extracted from a downloaded .zip with a
# Zone.Identifier alternate data stream ("this came from the internet"). The
# .NET loader refuses to load a tagged managed DLL, so pythonnet cannot
# resolve Python.Runtime.Loader.Initialize, pywebview cannot start, and the
# app silently falls back to a browser window - which is where the "export
# goes to Downloads" report actually began.
#
# The documented workaround is "right-click the .zip, check Unblock, extract
# again". Nobody does that, and they should not have to.
#
# So the app clears the tag from ITS OWN bundled files on first run. This is
# not a security bypass: the user has already chosen to run this executable,
# these are the files that shipped inside it, and nothing about SmartScreen,
# Smart App Control or antivirus scanning changes. It is what an installer
# would have done at install time - which is the real long-term fix, and the
# reason this is scoped to the app's own runtime directory and nothing else.
_MOTW_SENTINEL = '.lrd-unblocked'


def _motw_sentinel_stamp():
    """Identity of the install this sentinel belongs to.

    Users upgrade by extracting the new .zip OVER the old folder. The sentinel
    is not in the zip, so it survives - and the freshly extracted, freshly
    TAGGED DLLs would never be cleared, leaving the upgrade permanently
    broken while a fresh install worked. Stamping it with the executable's
    size and mtime makes a new build read as a new install.
    """
    try:
        st = os.stat(sys.executable)
        return f'{st.st_size}:{int(st.st_mtime)}'
    except OSError:
        return 'unknown'


def _clear_mark_of_the_web():
    """Strip Zone.Identifier from the app's own files. Windows, frozen only.

    Runs once and leaves a sentinel, because walking the bundle on every
    launch would cost startup time for nothing.
    """
    if sys.platform != 'win32' or not getattr(sys, 'frozen', False):
        return
    root = APP_DIR
    sentinel = os.path.join(root, _MOTW_SENTINEL)
    stamp = _motw_sentinel_stamp()
    try:
        with open(sentinel, 'r', encoding='utf-8') as fh:
            if fh.read().strip() == stamp:
                return
    except OSError:
        pass          # missing or unreadable: do the work
    cleared = 0
    failed = 0
    try:
        for dirpath, _dirnames, filenames in os.walk(root):
            for name in filenames:
                # Only the loadable code carries the problem; skipping data
                # keeps this to a fraction of the bundle.
                if not name.lower().endswith(('.dll', '.exe', '.pyd')):
                    continue
                stream = os.path.join(dirpath, name) + ':Zone.Identifier'
                try:
                    os.remove(stream)
                    cleared += 1
                except FileNotFoundError:
                    pass          # not tagged - the common case
                except OSError:
                    failed += 1   # locked or denied; not fatal
    except Exception as exc:
        _launcher_log('motw_clear_error', {'error': f'{type(exc).__name__}: {exc}'})
        return
    # Only claim the job is done when it ACTUALLY finished. If a file was
    # locked or access-denied - antivirus holding Python.Runtime.dll is the
    # very case this exists for - leave no sentinel so the next launch tries
    # again. The failure hint tells the user to relaunch; that has to be true.
    if failed == 0:
        try:
            with open(sentinel, 'w', encoding='utf-8') as fh:
                fh.write(stamp)
        except OSError:
            pass                  # read-only install dir: just re-run next time
    if cleared or failed:
        _launcher_log('motw_cleared', {'cleared': cleared, 'failed': failed})


def main():
    # The game controller reader (native_pad_reader.py) is this same
    # executable started with --pad-reader by the running app: it reads the
    # controller and nothing else, so it goes before anything below.
    if '--pad-reader' in sys.argv[1:]:
        import native_pad_reader
        sys.exit(native_pad_reader.main(sys.argv[1:]))
    # First thing: from here on, nothing can fail silently.
    _install_crash_logger()
    # Before ANY pywebview/pythonnet import: a blocked Python.Runtime.dll is
    # the difference between the real window and a browser fallback.
    _clear_mark_of_the_web()
    settings = load_settings()
    _setup_launcher_debug_log()

    # Packaged-build smoke mode (CI): run the server only — no launcher
    # window, no tray/menu-bar icon, no browser. Lets the release workflow
    # launch the frozen binary on a headless runner and probe the HTTP API.
    # Self-test: run the ONE step that fails in the field - loading the .NET
    # backend - and report it. Exists so CI can settle whether Mark of the Web
    # is actually the cause instead of shipping another confident guess: tag
    # the bundle with a Zone.Identifier on a Windows runner, run this, clear
    # the tags, run it again. Fails at step 2 and passes at step 3 = proven.
    # Passes at step 2 = the theory is dead and we look elsewhere.
    if os.environ.get('LRD_SELFTEST'):
        _clear = os.environ.get('LRD_SELFTEST_CLEAR') == '1'
        print('[selftest] evidence BEFORE:', _assembly_evidence())
        if _clear:
            _clear_mark_of_the_web()
            print('[selftest] cleared Mark of the Web')
            print('[selftest] evidence AFTER :', _assembly_evidence())
        try:
            from webview.guilib import initialize
            initialize()
        except Exception as exc:
            print(f'[selftest] FAILED: {type(exc).__name__}: {exc}')
            # pywebview retries netfx -> coreclr, so the interesting failure is
            # often the one CHAINED behind the visible one.
            if getattr(exc, '__context__', None) is not None:
                print(f'[selftest] caused by: {exc.__context__!r}')
            print(_format_exc(exc))
            sys.exit(1)
        print('[selftest] OK: the .NET backend loaded')
        sys.exit(0)

    if os.environ.get('LRD_NO_WINDOW'):
        port = os.environ.get('LRD_SMOKE_PORT')
        if port:
            try:
                settings['port'] = int(port)
            except ValueError:
                pass
        print('[LED Raster Designer] LRD_NO_WINDOW set: server-only mode '
              f"(port {settings.get('port', 8050)})")
        start_flask_server(settings)  # blocks on the main thread
        return

    # Install and restart (updater.install_update) and File > Quit
    # (routes_version) close the app the way the tray's Quit does: the icon
    # goes, the window goes, the process exits. Set before the server
    # serves, so a page that loads before the window is up can quit too.
    import updater
    updater.set_quit_handler(quit_now)

    server_thread = threading.Thread(target=start_flask_server, args=(settings,), daemon=True)
    server_thread.start()
    time.sleep(1.0)
    # Logged after the server thread so app.py (which owns the log file) is
    # already imported, and before the window so it lands even if that fails.
    _log_startup_environment()
    _start_pad_reader(settings)

    # Not when the page from before an update is waiting to reload: that
    # would be a second tab (updater.open_browser_on_launch).
    import updater
    if updater.open_browser_on_launch(settings):
        open_url(get_display_url(settings), settings)

    run_window(settings)


if __name__ == '__main__':
    main()

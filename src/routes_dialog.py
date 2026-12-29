"""
Native OS file-dialog + disk-write routes.

Self-contained except for log_event (imported from app). Lets the browser GUI
trigger a real OS save/pick dialog and stream export blobs straight to disk,
bypassing the browser download flow.
"""
import os
import platform
import re
import socket
import subprocess
import base64
import ipaddress
import threading
import time
from urllib.parse import urlsplit

from flask import Blueprint, has_request_context, request, jsonify

import i18n
import show_file
from app import log_event
from launcher_settings import launcher_language, no_window_flags

dialog_bp = Blueprint('dialog', __name__)

# These endpoints open dialogs on, and write files to, the HOST machine.
# They exist for the GUI running on the host itself; a remote client's saves
# belong on the remote machine (the client falls back to browser downloads).
# Enforce that server-side too: anything not from loopback gets a 403 — an
# unauthenticated LAN peer must not be able to write arbitrary host files.
_LOOPBACK = ('127.0.0.1', '::1')


def _bound_host():
    """The address the server was actually told to listen on, or None.

    This is the AUTHORITATIVE answer to "which address is this machine",
    because it is the one the user picked in the launcher. Everything else
    here is a fallback for when the app was started some other way.
    """
    try:
        import app as _app
    except Exception:
        return None
    host = getattr(_app, 'BOUND_HOST', None)
    # 0.0.0.0 means "every interface" and names none of them.
    if not host or host in ('0.0.0.0', '::'):
        return None
    return host


def _default_route_address():
    """This machine's IP on the route out, without asking DNS.

    Opening a UDP socket to a public address makes the OS pick a source
    address; nothing is sent. Same trick launcher_settings uses to build the
    interface list.
    """
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(('8.8.8.8', 80))
            return s.getsockname()[0]
        finally:
            s.close()
    except OSError:
        return None


def _own_addresses():
    """Every address that means "this machine", for the host check below.

    Deliberately NOT derived from socket.gethostname()/getaddrinfo:

    * It MISSES the address that matters. The launcher lets the user bind to
      a specific NIC so the drawing can be opened from another machine, and a
      secondary NIC's address is usually not what the hostname resolves to.
      An audit caught this exact gap: the host bound to a second NIC was still
      classed remote, so Export still skipped the folder chooser - the very
      bug this function was added to fix, silently unfixed.
    * It TRUSTS DNS. A hostile or misconfigured DNS/mDNS responder could
      resolve this machine's hostname to somebody else's IP and hand them
      /api/native-dialog/write-file, which writes to any absolute path.

    So: loopback, the interface the server was told to bind to, and the
    default-route address. All three are known locally. Nothing a name
    server says gets in.
    """
    addrs = set(_LOOPBACK)
    for candidate in (_bound_host(), _default_route_address()):
        if candidate:
            addrs.add(candidate)
            # A client reaching an IPv4 service over a dual-stack socket
            # presents ::ffff:a.b.c.d, which is the same machine.
            if ':' not in candidate:
                addrs.add('::ffff:' + candidate)
    return addrs


def _is_same_machine(addr):
    """True when the request came from this machine.

    A packet's source address is only this machine's own address if it
    originated here - a different host connecting over TCP presents ITS
    address, and completing a TCP handshake from a forged source is not
    something a LAN peer can do. So this stays as strict as the loopback test
    in the way that matters: another machine still cannot open a dialog on, or
    write a file to, this one.

    Fails CLOSED. If the bound address cannot be determined, only loopback
    qualifies - the host loses its folder chooser, which is annoying; the
    alternative is trusting an address we cannot vouch for, which is not.
    """
    if not addr:
        return False
    # Normalize the IPv4-mapped IPv6 form before comparing.
    if addr.startswith('::ffff:'):
        addr = addr[len('::ffff:'):]
    return addr in _own_addresses() or ('::ffff:' + addr) in _own_addresses()


def _netloc(url):
    """host[:port] of an http(s) URL, lowercased; None for anything else
    (including the "null" Origin a file or sandboxed page sends)."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme not in ('http', 'https'):
        return None
    return (parts.netloc or '').lower()


def _host_is_ours(host):
    """Is the Host a request names one this app is reached at?

    localhost, an IP address (127.0.0.1, [::1], the LAN address a tablet or
    phone joins on), or this computer's own name, alone or with the local
    network's suffix (DESKTOP-1, desktop-1.local, desktop-1.lan). Anything
    else is a page
    on some other site whose name was pointed at this machine's address
    after it loaded ("DNS rebinding"): the browser then treats the app as
    that site's own, Origin and all, and only the Host gives it away. An
    IP address cannot be pointed anywhere, so every one is taken; a page
    at another address or port is still refused by the Origin check.
    """
    try:
        name = urlsplit('//' + (host or '')).hostname
    except ValueError:
        return False
    if not name:
        return False
    if name == 'localhost':
        return True
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        pass
    try:
        own = socket.gethostname().lower()
    except OSError:
        return False
    return bool(own) and (name == own or name.startswith(own + '.'))


def page_reason(host, origin=None, referer=None, site=None):
    """Why a request with these headers looks sent by a page that is not
    the app's own, or None when nothing says so.

    A page on any other site, open in a browser on this computer or on the
    LAN, can send requests to the app, and a form or a body-less request
    goes without the browser asking first. The browser names the sending
    page (Origin, Sec-Fetch-Site, Referer), so such a request is told from
    the app's own pages (the designer on this computer or a joined laptop
    or tablet, the IDM phone page, the output window) and refused. A
    request with none of those headers is not from a browser page at all
    (a script on this computer, the test client): only the Host is asked
    of it, and the routes decide who else may send them.
    """
    host = (host or '').lower()
    if not _host_is_ours(host):
        return 'host'
    if (site or '').lower() in ('cross-site', 'same-site'):
        return 'cross-site'
    if origin is not None:
        return None if _netloc(origin) == host else 'origin'
    if referer is not None and _netloc(referer) != host:
        return 'referer'
    return None


def foreign_page_reason():
    """page_reason for the request being answered."""
    return page_reason(request.host, request.headers.get('Origin'),
                       request.headers.get('Referer'), request.headers.get('Sec-Fetch-Site'))


def environ_page_reason(environ):
    """page_reason for a raw WSGI request (the socket's handshake, which
    is answered before Flask sees it)."""
    from werkzeug.wsgi import get_host
    try:
        host = get_host(environ)
    except Exception:
        host = ''
    return page_reason(host, environ.get('HTTP_ORIGIN'), environ.get('HTTP_REFERER'),
                       environ.get('HTTP_SEC_FETCH_SITE'))


# One log line per refusal, as every refusal in the app has; but a page on
# another site can send thousands a second, and the log must not fill the
# disk for it. Past _REFUSAL_LINES a minute from one address, refusals are
# counted, and the next line written for that address says how many.
_REFUSAL_LINES = 20
_refusal_lock = threading.Lock()
_refusals = {}   # remote address -> {'since': t, 'lines': n, 'unlogged': n}


def log_foreign_page(action, reason, details=None, environ=None):
    """One line naming a refused request: where it claimed to come from,
    never what it carried."""
    if environ is None:
        addr = request.remote_addr or ''
        line = {'remote_addr': addr, 'path': request.path, 'method': request.method,
                'reason': reason, 'host': request.host or '',
                'origin': request.headers.get('Origin') or ''}
    else:
        addr = environ.get('REMOTE_ADDR') or ''
        line = {'remote_addr': addr, 'path': environ.get('PATH_INFO') or '',
                'method': environ.get('REQUEST_METHOD') or '', 'reason': reason,
                'host': environ.get('HTTP_HOST') or '',
                'origin': environ.get('HTTP_ORIGIN') or ''}
    if details:
        line.update(details)
    now = time.monotonic()
    with _refusal_lock:
        st = _refusals.get(addr)
        if st is None or now - st['since'] >= 60:
            unlogged = st['unlogged'] if st else 0
            st = _refusals[addr] = {'since': now, 'lines': 0, 'unlogged': unlogged}
        if st['lines'] >= _REFUSAL_LINES:
            st['unlogged'] += 1
            return
        st['lines'] += 1
        if st['unlogged']:
            line['unlogged_before'] = st['unlogged']
            st['unlogged'] = 0
    log_event(action, line)


def socket_origin_allowed(origin, environ):
    """The socket server's allowed-origins test (app.py): a page's socket
    is taken only from the app's own pages, so a page on another site can
    neither connect nor hear the show the server sends on connect."""
    reason = environ_page_reason(environ)
    if reason:
        log_foreign_page('socket_rejected_foreign_page', reason, environ=environ)
        return False
    return True


@dialog_bp.before_request
def _local_only():
    addr = request.remote_addr or ''
    # A page from another site is refused before this, by app.py
    # refuse_foreign_pages (a form post to write-file needs no permission
    # from the app, and was a way for any web page to write a file anywhere
    # on disk).
    if not _is_same_machine(addr):
        log_event('native_dialog_rejected_remote', {
            'remote_addr': addr, 'path': request.path})
        return jsonify({'ok': False,
                        'error': 'Native dialogs are only available on the host machine.'}), 403


@dialog_bp.route('/api/native-dialog/available', methods=['GET'])
def native_dialog_available():
    """Can THIS client open a dialog on the host?

    The browser cannot answer this itself. It only sees the address it was
    opened at, and http://192.168.2.5:8050 looks identical whether it is the
    host's own browser or a laptop across the room. The server is the only
    side that can compare the caller's address against its own.
    """
    addr = request.remote_addr or ''
    return jsonify({'ok': True, 'host': True, 'remote_addr': addr})


def decode_base64_bytes(data_url):
    if ',' in data_url:
        data_url = data_url.split(',', 1)[1]
    return base64.b64decode(data_url)


# AppleScript's "the user dismissed it" error. The number is generated by
# osascript and is the SAME on every system; the sentence printed beside it
# ("User canceled.") is localized and must never be what we match on.
_APPLESCRIPT_USER_CANCELLED = re.compile(r'\(\s*-128\s*\)')


def _is_user_cancel(cmd, result):
    """Did this NON-ZERO exit mean "the user pressed Cancel"?

    Only a clean exit with no path was ever recognized as a cancel, which is
    fine on Windows and wrong everywhere else: osascript reports a canceled
    dialog as a failed run, so on macOS every Cancel was classed 'unavailable'
    and the export went to Downloads anyway - the exact bug the status split
    was introduced to kill, alive on the other platform.

    Getting this wrong in EITHER direction is a real bug, so each helper is
    matched on its own documented signature rather than "non-zero means the
    user said no". Call a failure a cancel and a genuinely broken dialog
    silently throws the export away, which is the worse of the two.
    """
    helper = os.path.basename(cmd[0]).lower() if cmd else ''
    stderr = (result.stderr or '').strip()
    if helper.startswith('osascript'):
        # Cancel is AppleScript error -128, and osascript turns ANY script
        # error into exit 1 - a syntax error or a TCC refusal arrives the same
        # way, carrying its own error number. So the number is the only thing
        # that separates them, and it is also the only part of the message a
        # non-English system leaves alone.
        return bool(_APPLESCRIPT_USER_CANCELLED.search(stderr))
    if helper.startswith('zenity'):
        # zenity documents exit 1 for "cancel, or no file selected" - but it
        # also exits 1 when it cannot reach a display, which is a real failure
        # that still has to fall back. The two are told apart by whether it
        # said anything: a cancel is silent, a failure explains itself.
        return (result.returncode == 1
                and not stderr
                and not (result.stdout or '').strip())
    # Windows: the PowerShell scripts below only answer on
    # DialogResult::OK, so a Cancel exits 0 with nothing on stdout and is
    # already caught as a cancel further down. Nothing reaches here except a
    # script that actually threw - there is no catch, so the exception escapes
    # and PowerShell exits non-zero. That is a broken dialog, not a cancel.
    return False


def _run_dialog_command(cmd, what='dialog'):
    """Run an OS dialog helper. Returns (path_or_None, status).

    status is 'ok', 'cancelled' (the user dismissed it) or 'unavailable' (the
    dialog could not be opened at all). The caller MUST tell those apart: a
    cancel means "do nothing", while unavailable means "fall back to a browser
    download". Conflating them is why canceling an export still dropped the
    files into Downloads.

    Failures are LOGGED, not swallowed. This used to return a bare None on any
    non-zero exit, so when the Windows dialog failed to open the export fell
    silently through to a browser download and the only symptom was "the files
    went to Downloads" with nothing anywhere saying why.
    """
    try:
        # The path comes back as UTF-8 on every system (_ps_answer sees to it
        # on Windows). Read in the system's own code page, a file named "Año"
        # was saved under another name.
        result = subprocess.run(cmd, capture_output=True, check=False,
                                encoding='utf-8', errors='replace',
                                creationflags=no_window_flags())
    except FileNotFoundError:
        # The helper itself is missing - powershell/osascript/zenity not on PATH.
        log_event('native_dialog_helper_missing', {'what': what, 'cmd': cmd[0]})
        return None, 'unavailable'
    except Exception as exc:
        log_event('native_dialog_command_error', {
            'what': what, 'cmd': cmd[0], 'error': str(exc)})
        return None, 'unavailable'
    if result.returncode != 0:
        if _is_user_cancel(cmd, result):
            # Logged as a cancel, not a failure, so the log tells the two
            # apart at a glance. A Cancel appearing under
            # native_dialog_command_failed is what hid this for so long.
            log_event('native_dialog_cancelled', {
                'what': what, 'cmd': cmd[0], 'returncode': result.returncode})
            return None, 'cancelled'
        log_event('native_dialog_command_failed', {
            'what': what,
            'cmd': cmd[0],
            'returncode': result.returncode,
            # Trimmed: a PowerShell stack trace is long and the first lines
            # carry the reason.
            'stderr': (result.stderr or '').strip()[:600],
        })
        return None, 'unavailable'
    value = (result.stdout or '').strip()
    if not value:
        # Exit 0 with no path is a genuine user cancel, not a fault.
        log_event('native_dialog_cancelled', {'what': what})
        return None, 'cancelled'
    return value, 'ok'


# Windows: WinForms dialogs must run in a single-threaded apartment, and with
# no owner window they can open BEHIND the browser where the user never sees
# them - which reads as "the dialog never appeared" and ends in a silent
# fallback to Downloads. So: force -STA, and hand ShowDialog a TopMost owner
# so the dialog is guaranteed to come to the front.
_WIN_PS = ['powershell', '-NoProfile', '-STA', '-Command']

_WIN_OWNER_PREAMBLE = (
    'Add-Type -AssemblyName System.Windows.Forms;'
    'Add-Type -AssemblyName System.Drawing;'
    '$owner=New-Object System.Windows.Forms.Form;'
    '$owner.TopMost=$true;'
    '$owner.ShowInTaskbar=$false;'
    '$owner.StartPosition="CenterScreen";'
    '$owner.Size=New-Object System.Drawing.Size(1,1);'
    '$owner.Opacity=0;'
    '$owner.Show();'
    '$owner.Activate();'
)


def _ps_quote(value):
    """Quote a value for a PowerShell double-quoted string.

    A project called Wall "A" or a path with a $ in it would otherwise break
    the script, or - worse - be interpreted. Backtick is PowerShell's escape.
    PowerShell takes the curly and low double quotes for a plain one, so they
    are escaped too.
    """
    return re.sub('([`"$\u201c\u201d\u201e])', r'`\1', str(value))


def _ps_answer(path):
    """PowerShell that answers `path` (an expression) as UTF-8 bytes.

    Write-Output goes through the console's code page, which has no room for
    most letters: "Año" came back as another name, and Japanese as "???".
    """
    return (f'$b=[System.Text.Encoding]::UTF8.GetBytes({path});'
            '$o=[Console]::OpenStandardOutput();'
            '$o.Write($b,0,$b.Length);$o.Flush()')


def _applescript_quote(value):
    """Quote a value for an AppleScript string: only the backslash and the
    quote mean anything inside one."""
    return str(value).replace('\\', '\\\\').replace('"', '\\"')


def _mac_start(folder):
    """AppleScript's words for the folder a file window starts in."""
    return f' default location (POSIX file "{_applescript_quote(folder)}")' if folder else ''


def _dialog_words(text):
    """A dialog's own words, translated, safe between the double quotes of
    an AppleScript or PowerShell line."""
    return re.sub('["`$\\\\\u201c\u201d\u201e]', '', text)


def _dialog_language():
    """The language of the page that asked; the launcher's own when its
    Quit saves with no page (show_file.save_show)."""
    return i18n.page_language() if has_request_context() else launcher_language()


def _native_choose_save_file(suggested_name, folder=None):
    """The OS Save window, starting in `folder` (None: where the system
    likes): (path_or_None, status)."""
    system = platform.system()
    if system == 'Darwin':
        prompt = _dialog_words(i18n.t('Save File', _dialog_language()))
        script = (f'POSIX path of (choose file name with prompt "{prompt}" '
                  f'default name "{_applescript_quote(suggested_name)}"{_mac_start(folder)})')
        return _run_dialog_command(['osascript', '-e', script], 'save_file')
    if system == 'Windows':
        script = (
            _WIN_OWNER_PREAMBLE
            + '$d=New-Object System.Windows.Forms.SaveFileDialog;'
            + f'$d.FileName="{_ps_quote(suggested_name)}";'
            + (f'$d.InitialDirectory="{_ps_quote(folder)}";' if folder else '')
            + 'try{if($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK)'
              '{' + _ps_answer('$d.FileName') + '}}finally{$owner.Close()}'
        )
        return _run_dialog_command(_WIN_PS + [script], 'save_file')
    # Linux fallback (if zenity is installed)
    return _run_dialog_command(
        ['zenity', '--file-selection', '--save', '--confirm-overwrite',
         f'--filename={os.path.join(folder, suggested_name) if folder else suggested_name}'], 'save_file')


def _native_choose_open_file(folder=None):
    """The OS Open dialog for a project file (.json). Same contract as the
    save dialog: (path_or_None, 'ok' | 'cancelled' | 'unavailable')."""
    system = platform.system()
    lang = _dialog_language()
    title = _dialog_words(i18n.t('Open Project', lang))
    projects = _dialog_words(i18n.t('Project files', lang)).replace('|', '')
    everything = _dialog_words(i18n.t('All files', lang)).replace('|', '')
    if system == 'Darwin':
        # `of type` takes UTIs and bare extensions alike; both are given so
        # a .json the system has no UTI for can still be picked.
        script = (f'POSIX path of (choose file with prompt "{title}" '
                  'of type {"public.json", "json"}' + _mac_start(folder) + ')')
        return _run_dialog_command(['osascript', '-e', script], 'open_file')
    if system == 'Windows':
        script = (
            _WIN_OWNER_PREAMBLE
            + '$d=New-Object System.Windows.Forms.OpenFileDialog;'
              f'$d.Title="{title}";'
              f'$d.Filter="{projects} (*.json)|*.json|{everything} (*.*)|*.*";'
            + (f'$d.InitialDirectory="{_ps_quote(folder)}";' if folder else '')
            + 'try{if($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK)'
              '{' + _ps_answer('$d.FileName') + '}}finally{$owner.Close()}'
        )
        return _run_dialog_command(_WIN_PS + [script], 'open_file')
    return _run_dialog_command(
        ['zenity', '--file-selection', f'--title={title}',
         f'--file-filter={projects} | *.json', *_zenity_start(folder)], 'open_file')


def _zenity_start(folder):
    """zenity opens in a folder when the name it is given ends in a slash."""
    return [f'--filename={os.path.join(folder, "")}'] if folder else []


def _native_choose_directory(folder=None):
    system = platform.system()
    title = _dialog_words(i18n.t('Select Export Folder', _dialog_language()))
    if system == 'Darwin':
        script = f'POSIX path of (choose folder with prompt "{title}"{_mac_start(folder)})'
        return _run_dialog_command(['osascript', '-e', script], 'choose_directory')
    if system == 'Windows':
        # FolderBrowserDialog is the tree-view picker; on Vista+ setting
        # UseDescriptionForTitle gives it a real title bar instead of the
        # legacy description label.
        script = (
            _WIN_OWNER_PREAMBLE
            + '$d=New-Object System.Windows.Forms.FolderBrowserDialog;'
              f'$d.Description="{title}";'
              '$d.UseDescriptionForTitle=$true;'
            + (f'$d.SelectedPath="{_ps_quote(folder)}";' if folder else '')
            + 'try{if($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK)'
              '{' + _ps_answer('$d.SelectedPath') + '}}finally{$owner.Close()}'
        )
        return _run_dialog_command(_WIN_PS + [script], 'choose_directory')
    return _run_dialog_command(
        ['zenity', '--file-selection', '--directory', *_zenity_start(folder)], 'choose_directory')


def _choose(chooser, *args, folder=None):
    """A file window starting in `folder`. One that would not open there (the
    folder went away, the system will not show it) opens where the system
    likes instead."""
    if folder:
        path, status = chooser(*args, folder=folder)
        if status != 'unavailable':
            return path, status
        log_event('native_dialog_start_folder_refused', {'folder': folder})
    return chooser(*args)


def choose_save_file(suggested_name, folder=None):
    return _choose(_native_choose_save_file, suggested_name, folder=folder)


def write_to_disk(file_path, content):
    """Write `content` (bytes) at `file_path` and answer its size there. A
    file that did not take all of it is an error, not a save."""
    os.makedirs(os.path.dirname(file_path), exist_ok=True)
    with open(file_path, 'wb') as f:
        f.write(content)
    size = os.path.getsize(file_path)
    if size != len(content):
        raise OSError(i18n.say('only {size} of {total} bytes were written', size=size, total=len(content)))
    return size


@dialog_bp.route('/api/native-dialog/save-file', methods=['POST'])
def native_dialog_save_file():
    """{suggested_name, show}. `show`: the file is the show itself, so the
    window starts where the show was last saved or opened from, with that
    file's name. Any other file is an export of it, with a folder of its own
    (show_file.py)."""
    data = request.get_json() or {}
    suggested_name = data.get('suggested_name', 'output.bin')
    the_show = data.get('show') is True
    try:
        if the_show:
            folder, suggested_name = show_file.save_start(suggested_name)
        else:
            folder = show_file.export_start()
        log_event('native_dialog_save_file_start', {'suggested_name': suggested_name})
        file_path, status = choose_save_file(suggested_name, folder)
        if not file_path:
            # 'cancelled' means the user said no and NOTHING should be saved.
            # 'unavailable' means the dialog never opened, and the caller should
            # fall back to a browser download rather than lose the export.
            log_event('native_dialog_save_file_no_path',
                      {'suggested_name': suggested_name, 'status': status})
            return jsonify({'ok': False,
                            'cancelled': status == 'cancelled',
                            'unavailable': status == 'unavailable'})
        if not the_show:
            show_file.note_export(os.path.dirname(file_path))
        log_event('native_dialog_save_file', {'path': file_path})
        return jsonify({'ok': True, 'path': file_path})
    except Exception as e:
        log_event('native_dialog_save_file_error', {'error': str(e)})
        return jsonify({'ok': False, 'error': str(e)}), 500


@dialog_bp.route('/api/native-dialog/open-file', methods=['POST'])
def native_dialog_open_file():
    """File > Open on the host: the OS Open dialog, answering the PATH, so
    the show can be read from disk (read-file below) and Recent Files can
    remember where it lives. Same answers as save-file: a cancel is not a
    failure, and 'unavailable' sends the client to the browser's own file
    chooser."""
    try:
        log_event('native_dialog_open_file_start', {})
        file_path, status = _choose(_native_choose_open_file, folder=show_file.open_start())
        if not file_path:
            log_event('native_dialog_open_file_no_path', {'status': status})
            return jsonify({'ok': False,
                            'cancelled': status == 'cancelled',
                            'unavailable': status == 'unavailable'})
        log_event('native_dialog_open_file', {'path': file_path})
        return jsonify({'ok': True, 'path': file_path})
    except Exception as e:
        log_event('native_dialog_open_file_error', {'error': str(e)})
        return jsonify({'ok': False, 'error': str(e)}), 500


# A show is a few MB at most; anything past this is not one of ours.
_READ_FILE_MAX_BYTES = 200 * 1024 * 1024


@dialog_bp.route('/api/native-dialog/read-file', methods=['POST'])
def native_dialog_read_file():
    """Read a project file (.json) from disk, for File > Open on the host
    and for Recent Files, which re-reads the file each time instead of
    keeping a copy of the show in the browser.

    Read-only, .json only, an absolute path only, and (like every route
    here) only for a client on this machine. A file that is not there is
    a normal answer ({ok: false, missing: true}), not an error: the client
    tells the person and offers to drop it from the list.
    """
    data = request.get_json(silent=True) or {}
    file_path = data.get('path')
    if not isinstance(file_path, str) or not file_path.strip():
        return jsonify({'ok': False, 'error': 'path is required'}), 400
    if not os.path.isabs(file_path):
        log_event('native_dialog_read_file_refused', {'path': file_path, 'why': 'not absolute'})
        return jsonify({'ok': False, 'error': 'path must be absolute'}), 400
    if os.path.splitext(file_path)[1].lower() != '.json':
        log_event('native_dialog_read_file_refused', {'path': file_path, 'why': 'not .json'})
        return jsonify({'ok': False, 'error': 'only .json project files can be read'}), 400
    if not os.path.isfile(file_path):
        log_event('native_dialog_read_file_missing', {'path': file_path})
        return jsonify({'ok': False, 'missing': True, 'path': file_path})
    try:
        size = os.path.getsize(file_path)
        if size > _READ_FILE_MAX_BYTES:
            log_event('native_dialog_read_file_refused', {'path': file_path, 'why': 'too large', 'size': size})
            return jsonify({'ok': False, 'error': 'the file is too large to be a project'}), 400
        # utf-8-sig: a file an editor saved with a byte-order mark still reads.
        with open(file_path, 'r', encoding='utf-8-sig') as f:
            text = f.read()
        log_event('native_dialog_read_file', {'path': file_path, 'bytes': size})
        return jsonify({'ok': True, 'path': file_path, 'text': text,
                        'modified': os.path.getmtime(file_path)})
    except Exception as e:
        log_event('native_dialog_read_file_error', {'path': file_path, 'error': str(e)})
        return jsonify({'ok': False, 'error': str(e)}), 500


@dialog_bp.route('/api/native-dialog/select-directory', methods=['POST'])
def native_dialog_select_directory():
    try:
        log_event('native_dialog_select_directory_start', {})
        directory, status = _choose(_native_choose_directory, folder=show_file.export_start())
        if not directory:
            log_event('native_dialog_select_directory_no_path', {'status': status})
            return jsonify({'ok': False,
                            'cancelled': status == 'cancelled',
                            'unavailable': status == 'unavailable'})
        show_file.note_export(directory)
        log_event('native_dialog_select_directory', {'directory': directory})
        return jsonify({'ok': True, 'path': directory})
    except Exception as e:
        log_event('native_dialog_select_directory_error', {'error': str(e)})
        return jsonify({'ok': False, 'error': str(e)}), 500


@dialog_bp.route('/api/native-dialog/write-file', methods=['POST'])
def native_dialog_write_file():
    """Write blob bytes to a chosen path on disk.

    Accepts EITHER:
      - JSON body with {path, data_url} where data_url is a base64 data URI
        (legacy v0.8.6 path; works for small blobs but blows up JSON.stringify
        on the client when the blob exceeds ~25 MB).
      - multipart/form-data with `path` field and `file` field (v0.8.7+).
        This skips the JSON string allocation and is the only path large PSD
        exports survive, the client streams the raw blob to the server.
    """
    file_path = None
    content = None
    if request.content_type and request.content_type.startswith('multipart/form-data'):
        file_path = request.form.get('path')
        f = request.files.get('file')
        if f is not None:
            content = f.read()
    else:
        data = request.get_json(silent=True) or {}
        file_path = data.get('path')
        data_url = data.get('data_url')
        if data_url:
            try:
                content = decode_base64_bytes(data_url)
            except Exception as e:
                log_event('native_dialog_write_file_decode_error', {'error': str(e)})
                content = None
    if not file_path or content is None:
        log_event('native_dialog_write_file_invalid', {'has_path': bool(file_path), 'has_data': content is not None})
        return jsonify({'ok': False, 'error': 'path and file/data_url are required'}), 400
    try:
        size = write_to_disk(file_path, content)
        log_event('native_dialog_write_file', {'path': file_path, 'bytes': len(content), 'size': size})
        return jsonify({'ok': True})
    except Exception as e:
        log_event('native_dialog_write_file_error', {'path': file_path, 'error': str(e)})
        return jsonify({'ok': False, 'error': str(e)}), 500


@dialog_bp.route('/api/native-dialog/write-multiple', methods=['POST'])
def native_dialog_write_multiple():
    data = request.get_json() or {}
    directory = data.get('directory')
    files = data.get('files', [])
    if not directory or not isinstance(files, list):
        return jsonify({'ok': False, 'error': 'directory and files are required'}), 400
    try:
        os.makedirs(directory, exist_ok=True)
        written = 0
        for item in files:
            filename = item.get('filename')
            data_url = item.get('data_url')
            if not filename or not data_url:
                continue
            safe_name = os.path.basename(filename)
            file_path = os.path.join(directory, safe_name)
            content = decode_base64_bytes(data_url)
            with open(file_path, 'wb') as f:
                f.write(content)
            written += 1
        log_event('native_dialog_write_multiple', {'directory': directory, 'requested': len(files), 'written': written})
        return jsonify({'ok': True, 'written': written})
    except Exception as e:
        log_event('native_dialog_write_multiple_error', {'directory': directory, 'error': str(e)})
        return jsonify({'ok': False, 'error': str(e)}), 500

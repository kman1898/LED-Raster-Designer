"""Output to Display in the desktop app: native full-screen output windows.

The launcher's GUI loop owns the output windows (output_native.py), the
server opens them and carries their frames (routes_output.py). pywebview is
stood in for here; what is pinned:

* the displays are pywebview's own list, in its order, with each display's
  resolution as the OS shows it and its top-left corner (a Mac's bottom-up
  frames turned top-down), the main one marked;
* an output opens with create_window(screen=<the chosen display>) on /output
  with its feed id. macOS: once shown the window is made truly borderless
  (pywebview's frameless window is titled, and AppKit keeps a titled window
  under a display's own menu bar when displays have separate Spaces), then
  laid over the display's whole frame, above the menu bar and Dock (not
  macOS full screen, which never took on the window pywebview was still
  building); what it got is logged with the display's frames. Windows: opened
  hidden, put on the display's
  own bounds, shown, then full screen (winforms' own screen placement is off
  when Windows scaling is not 100%);
* closing: from the dialog, from Esc in the output (the feed's close), or by
  the OS; each drops the output's frames;
* frames: the latest one only, long-polled by the window; a closed output
  answers 410 to its window and 404 to the designer;
* only the host machine may use any of it;
* the launcher registers the host on its GUI loop, and the fallback (no
  native window) takes it away again.
"""
import os
import sys
import threading

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'src'))

import output_native  # noqa: E402
import routes_output  # noqa: E402


class FakeScreen:
    def __init__(self, x, y, width, height, scale=1.0):
        self.x, self.y, self.width, self.height, self.scale = x, y, width, height, scale
        self.frame = None


class FakeEvent:
    def __init__(self):
        self.handlers = []

    def __iadd__(self, fn):
        self.handlers.append(fn)
        return self

    def set(self):
        for fn in self.handlers:
            fn()


class FakeEvents:
    def __init__(self):
        self.closed = FakeEvent()
        self.shown = FakeEvent()


class FakeWindow:
    def __init__(self, calls, kwargs):
        self.calls = calls
        self.kwargs = kwargs
        self.events = FakeEvents()
        self.native = object()

    def show(self):
        self.calls.append('show')

    def toggle_fullscreen(self):
        self.calls.append('fullscreen')

    def destroy(self):
        self.calls.append('destroy')
        self.events.closed.set()


class FakeWebview:
    def __init__(self, screens):
        self.screens = screens
        self.settings = {'IGNORE_SSL_ERRORS': False}
        self.calls = []
        self.created = []

    def create_window(self, title, **kwargs):
        self.calls.append('create')
        w = FakeWindow(self.calls, dict(kwargs, title=title))
        self.created.append(w)
        return w


def mac_screens():
    # Main 1920 x 1080 "looks like" at 2x; a 3840 x 2160 display to its right
    # whose top sits 200 points above the main one's (cocoa counts y up).
    return [FakeScreen(0, 0, 1920, 1080, 2.0), FakeScreen(1920, -880, 3840, 2160, 1.0)]


def host_for(platform, screens, url='http://127.0.0.1:8050/'):
    wv = FakeWebview(screens)
    logs = []
    host = output_native.NativeOutputHost(wv, lambda: url, log=lambda a, d: logs.append((a, d)),
                                          platform=platform)
    return host, wv, logs


# ── the launcher side ─────────────────────────────────────────────────────

def test_displays_are_pywebviews_list_at_the_os_resolution():
    host, _wv, _ = host_for('darwin', mac_screens())
    d = host.displays()
    assert [x['index'] for x in d] == [0, 1]
    assert (d[0]['width'], d[0]['height'], d[0]['scale']) == (1920, 1080, 2.0)
    assert (d[1]['width'], d[1]['height']) == (3840, 2160)
    assert d[0]['main'] is True and d[1]['main'] is False
    # cocoa y is bottom-up from the main display's bottom: top-down here.
    assert (d[0]['x'], d[0]['y']) == (0, 0)
    assert (d[1]['x'], d[1]['y']) == (1920, 1080 - (-880 + 2160))
    assert all(x['name'] for x in d)


def test_windows_displays_keep_their_coordinates():
    host, _wv, _ = host_for('win32', [FakeScreen(0, 0, 3840, 2160, 1.5), FakeScreen(-1920, 0, 1920, 1080)])
    d = host.displays()
    assert (d[1]['x'], d[1]['y'], d[1]['width'], d[1]['height']) == (-1920, 0, 1920, 1080)
    assert d[0]['main'] and not d[1]['main']


class FakeRect:
    def __init__(self, x, y, w, h):
        self.origin = type('P', (), {'x': x, 'y': y})()
        self.size = type('S', (), {'width': w, 'height': h})()


TITLED = 1 << 0           # NSWindowStyleMaskTitled
# What pywebview 6.2.1's cocoa builds for frameless=True, resizable=True:
# Titled | Closable | Miniaturizable | Resizable | Textured | FullSizeContentView.
PYWEBVIEW_FRAMELESS_MASK = (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 8) | (1 << 15)
MENU_BAR = 25


class FakeNSWindow:
    """The AppKit calls _cover_on_mac makes, in order. Like AppKit, a titled
    window's frame is constrained so its top edge sits under the menu bar of
    its screen (when that screen has one)."""
    def __init__(self, screen_top_menu_bar=MENU_BAR, screen=None):
        self.calls = []
        self._frame = FakeRect(0, 0, 960, 540)
        self._mask = PYWEBVIEW_FRAMELESS_MASK
        self._level = 0
        self._menu_bar = screen_top_menu_bar
        self._screen = screen

    def setStyleMask_(self, v):
        self.calls.append(('style', v))
        self._mask = v

    def styleMask(self):
        return self._mask

    def setCollectionBehavior_(self, v):
        self.calls.append(('behavior', v))

    def setLevel_(self, v):
        self.calls.append(('level', v))
        self._level = v

    def level(self):
        return self._level

    def screen(self):
        return self._screen

    def setHasShadow_(self, v):
        self.calls.append(('shadow', v))

    def setMovable_(self, v):
        self.calls.append(('movable', v))

    def setFrame_display_(self, frame, display):
        self.calls.append(('frame', frame))
        if self._mask & TITLED and self._menu_bar:
            # constrainFrameRect:toScreen: keeps the top under the menu bar
            frame = FakeRect(frame.origin.x, frame.origin.y,
                             frame.size.width, frame.size.height - self._menu_bar)
        self._frame = frame

    def orderFrontRegardless(self):
        self.calls.append(('front',))

    def frame(self):
        return self._frame


def test_mac_lays_the_window_over_the_whole_chosen_display(monkeypatch):
    """Not macOS full screen (asked while pywebview builds the window it
    never took: beta.4 on a Mac stayed a 960 x 540 box). Once shown, the
    borderless window is set to the display's own frame, above the menu bar
    and Dock, on every Space, on the main thread."""
    screens = mac_screens()
    screens[1].frame = FakeRect(1920, -880, 3840, 2160)
    host, wv, logs = host_for('darwin', screens)
    main = []
    monkeypatch.setattr(host, '_on_mac_main', lambda fn: main.append(fn))
    shown = host.open('abc123def456', 1, '/output?canvas=c1&view=pixel-map&feed=abc123def456', 'Out')
    assert shown['index'] == 1 and shown['width'] == 3840
    (w,) = wv.created
    assert w.kwargs['screen'] is wv.screens[1]
    assert w.kwargs['fullscreen'] is False
    assert w.kwargs['hidden'] is False
    assert w.kwargs['frameless'] is True
    assert (w.kwargs['width'], w.kwargs['height']) == (3840, 2160)
    assert w.kwargs['background_color'] == '#000000'
    assert w.kwargs['url'] == 'http://127.0.0.1:8050/output?canvas=c1&view=pixel-map&feed=abc123def456'
    assert w.kwargs['title'] == 'Out'
    assert wv.calls == ['create']
    assert host.is_open('abc123def456')
    assert logs[-1][0] == 'output_native_open'
    # nothing touches AppKit until the window is up
    assert main == []
    w.native = FakeNSWindow()
    w.events.shown.set()
    assert len(main) == 1
    main[0]()
    calls = w.native.calls
    assert calls[0] == ('style', 0)                     # borderless, first
    assert ('level', 1000) in calls                     # over the menu bar and Dock
    assert ('behavior', 1 | 16 | 64 | 256) in calls     # every Space, stays put
    assert ('frame', screens[1].frame) in calls         # the display's own frame
    assert calls.index(('style', 0)) < calls.index(('frame', screens[1].frame))
    assert calls[-1] == ('front',)
    covered = [d for a, d in logs if a == 'output_native_covered']
    assert covered and covered[-1]['frame'] == [1920, -880, 3840, 2160]
    assert covered[-1]['display'] == [3840, 2160]
    assert covered[-1]['style_mask'] == 0 and covered[-1]['level'] == 1000
    assert not any(a == 'output_native_cover_short' for a, _ in logs)


class FakeNSScreen:
    def __init__(self, frame, visible):
        self._frame, self._visible = frame, visible

    def frame(self):
        return self._frame

    def visibleFrame(self):
        return self._visible


def fake_appkit(separate_spaces, ns_screens):
    class NSScreen:
        @staticmethod
        def screensHaveSeparateSpaces():
            return separate_spaces

        @staticmethod
        def screens():
            return ns_screens

    return type('AppKit', (), {'NSScreen': NSScreen})


def open_on_led_display(monkeypatch, separate_spaces):
    """The main display plus a 3840 x 2160 LED display to its right. With
    separate Spaces on, the LED display has its own menu bar (its visible
    frame is 25 points shorter at the top); off, only the main one has."""
    screens = mac_screens()
    screens[0].frame = FakeRect(0, 0, 1920, 1080)
    screens[1].frame = FakeRect(1920, -880, 3840, 2160)
    led_bar = MENU_BAR if separate_spaces else 0
    ns_screens = [
        FakeNSScreen(screens[0].frame, FakeRect(0, 70, 1920, 1080 - 70 - MENU_BAR)),
        FakeNSScreen(screens[1].frame, FakeRect(1920, -880, 3840, 2160 - led_bar)),
    ]
    monkeypatch.setitem(sys.modules, 'AppKit', fake_appkit(separate_spaces, ns_screens))
    host, wv, logs = host_for('darwin', screens)
    monkeypatch.setattr(host, '_on_mac_main', lambda fn: fn())
    host.open('abc123def458', 1, '/output?feed=abc123def458')
    (w,) = wv.created
    w.native = FakeNSWindow(screen_top_menu_bar=led_bar, screen=ns_screens[1])
    return screens, w, logs


@pytest.mark.parametrize('separate_spaces', [True, False])
def test_mac_covers_the_whole_display_whatever_the_spaces_setting(monkeypatch, separate_spaces):
    """With "Displays have separate Spaces" on, the LED display has a menu
    bar of its own and AppKit keeps a titled window's top under it; the
    window is made borderless (style mask 0) before its frame is set, so it
    gets the display's whole frame either way."""
    screens, w, logs = open_on_led_display(monkeypatch, separate_spaces)
    w.events.shown.set()
    calls = w.native.calls
    assert calls[0] == ('style', 0)
    assert ('frame', screens[1].frame) in calls
    (covered,) = [d for a, d in logs if a == 'output_native_covered']
    assert covered['frame'] == [1920, -880, 3840, 2160]
    assert covered['separate_spaces'] is separate_spaces
    assert covered['style_mask'] == 0
    assert covered['level'] == 1000
    assert covered['screen_frame'] == [1920, -880, 3840, 2160]
    bar = MENU_BAR if separate_spaces else 0
    assert covered['screen_visible_frame'] == [1920, -880, 3840, 2160 - bar]
    assert not any(a == 'output_native_cover_short' for a, _ in logs)


def test_a_titled_window_under_separate_spaces_is_the_bug_and_is_logged(monkeypatch):
    """The 1.7.0 beta behaviour, kept as proof of the cause: left titled (as
    pywebview's frameless window is), the LED display's own menu bar takes
    the top of the output. If AppKit ever does that again, the log says so
    plainly."""
    screens, w, logs = open_on_led_display(monkeypatch, True)
    w.native.setStyleMask_ = lambda v: w.native.calls.append(('style ignored', v))
    w.events.shown.set()
    (covered,) = [d for a, d in logs if a == 'output_native_covered']
    assert covered['frame'] == [1920, -880, 3840, 2160 - MENU_BAR]
    assert covered['style_mask'] == PYWEBVIEW_FRAMELESS_MASK
    (short,) = [d for a, d in logs if a == 'output_native_cover_short']
    assert short['frame'] == [1920, -880, 3840, 2160 - MENU_BAR]
    assert short['wanted'] == [1920, -880, 3840, 2160]
    assert 'smaller than its display' in short['why']


def test_mac_facts_never_stop_the_cover(monkeypatch):
    """No AppKit to ask (or it fails): the window is still covered and the
    log says why the facts are missing."""
    class Broken:
        class NSScreen:
            @staticmethod
            def screensHaveSeparateSpaces():
                raise RuntimeError('no')

    monkeypatch.setitem(sys.modules, 'AppKit', Broken)
    screens = mac_screens()
    screens[1].frame = FakeRect(1920, -880, 3840, 2160)
    host, wv, logs = host_for('darwin', screens)
    monkeypatch.setattr(host, '_on_mac_main', lambda fn: fn())
    host.open('abc123def459', 1, '/output?feed=abc123def459')
    (w,) = wv.created
    w.native = FakeNSWindow()
    w.events.shown.set()
    (covered,) = [d for a, d in logs if a == 'output_native_covered']
    assert covered['frame'] == [1920, -880, 3840, 2160]
    assert 'RuntimeError' in covered['facts_error']
    assert not any(a == 'output_native_cover_failed' for a, _ in logs)


def test_pywebviews_frameless_window_is_titled_and_its_screen_frame_is_full():
    """What the cover rests on, read from the installed pywebview: its
    frameless window keeps NSTitledWindowMask (so AppKit constrains it under
    a menu bar), and a Screen's frame is the NSScreen's frame(), not its
    visibleFrame(). If pywebview changes either, revisit _cover_on_mac."""
    import importlib.util
    spec = importlib.util.find_spec('webview')
    if spec is None or not spec.submodule_search_locations:
        pytest.skip('pywebview is not installed')
    path = os.path.join(list(spec.submodule_search_locations)[0], 'platforms', 'cocoa.py')
    if not os.path.isfile(path):
        pytest.skip('no cocoa backend')
    with open(path, encoding='utf-8') as f:
        src = f.read()
    start = src.index('window_mask = (')
    block = src[start:src.index('self.menu =', start)]
    assert 'AppKit.NSTitledWindowMask' in block
    assert 'if window.frameless:' in block and 'window_mask\n' in block   # adds to the titled mask
    screens = src[src.index('def get_screens'):]
    screens = screens[:screens.index('return screens')]
    assert 's.frame(),' in screens and 'visibleFrame' not in screens


def test_mac_cover_failing_is_logged_not_raised(monkeypatch):
    host, wv, logs = host_for('darwin', mac_screens())
    monkeypatch.setattr(host, '_on_mac_main', lambda fn: fn())
    host.open('abc123def457', 0, '/output?feed=abc123def457')
    (w,) = wv.created
    w.native = object()   # no AppKit methods
    w.events.shown.set()
    assert any(a == 'output_native_cover_failed' for a, _ in logs)


def test_windows_places_the_hidden_window_then_goes_full_screen(monkeypatch):
    host, wv, _ = host_for('win32', [FakeScreen(0, 0, 2560, 1440, 1.5), FakeScreen(2560, 0, 1920, 1080)])
    placed = []
    monkeypatch.setattr(host, '_place_on_windows',
                        lambda window, index: (placed.append(index), wv.calls.append('place')))
    host.open('feed00000001', 1, '/output?feed=feed00000001')
    (w,) = wv.created
    assert w.kwargs['screen'] is wv.screens[1]
    assert w.kwargs['hidden'] is True and w.kwargs['fullscreen'] is False
    assert placed == [1]
    assert wv.calls == ['create', 'place', 'show', 'fullscreen']
    # The Mac cover never runs on Windows.
    assert w.events.shown.handlers == []


def test_https_lets_the_window_take_the_servers_own_certificate():
    host, wv, _ = host_for('darwin', mac_screens(), url='https://127.0.0.1:8050/')
    host.open('feed00000002', 0, '/output?feed=feed00000002')
    assert wv.settings['IGNORE_SSL_ERRORS'] is True
    assert wv.created[0].kwargs['url'].startswith('https://127.0.0.1:8050/output')


def test_bad_ids_and_displays_are_refused():
    host, wv, _ = host_for('darwin', mac_screens())
    with pytest.raises(ValueError):
        host.open('../etc', 0, '/output')
    with pytest.raises(IndexError):
        host.open('feed00000003', 5, '/output')
    assert wv.created == []


def test_closing_destroys_the_window_and_tells_the_server():
    host, wv, _ = host_for('darwin', mac_screens())
    told = []
    host.on_closed = told.append
    host.open('feed00000004', 0, '/output')
    host.open('feed00000005', 1, '/output')
    assert sorted(host.open_ids()) == ['feed00000004', 'feed00000005']
    assert host.close('feed00000004') is True
    assert 'destroy' in wv.calls and not host.is_open('feed00000004')
    assert told == ['feed00000004']
    assert host.close('feed00000004') is False
    # The OS closing the other one (Cmd+W, Alt+F4) is heard the same way.
    wv.created[1].events.closed.set()
    assert host.open_ids() == [] and told == ['feed00000004', 'feed00000005']


def test_launcher_registers_the_host_and_the_fallback_removes_it(monkeypatch):
    import launcher_window as lw

    class Api:
        settings = {'interface': '0.0.0.0', 'port': 8123, 'https_enabled': False}

    wv = FakeWebview(mac_screens())
    try:
        lw._register_native_outputs(wv, Api())
        host = routes_output.native_host()
        assert isinstance(host, output_native.NativeOutputHost)
        assert host._base_url() == 'http://127.0.0.1:8123/'
        assert host.on_closed is routes_output._drop_feed
        monkeypatch.setattr(lw, 'open_url', lambda *a, **k: None)
        monkeypatch.setattr(lw, '_show_windows_error', lambda *a, **k: None, raising=False)
        # The fallback then holds the main thread for good; stop it there
        # (not with KeyboardInterrupt: that path calls os._exit).

        class Held(Exception):
            pass

        def hold(*_):
            raise Held()
        monkeypatch.setattr(lw.time, 'sleep', hold)

        class FallbackApi:
            settings = Api.settings

            def mark_window_unavailable(self):
                pass
        try:
            lw._launcher_window_fallback(Api.settings, FallbackApi(), RuntimeError('no window'))
        except Held:
            pass
        assert routes_output.native_host() is None
    finally:
        routes_output.set_native_host(None)


# ── the server side ───────────────────────────────────────────────────────

class FakeHost:
    def __init__(self):
        self.opened = []
        self.closed = []
        self._open = set()
        self.on_closed = None

    def displays(self):
        return [
            {'index': 0, 'name': 'Built-in', 'x': 0, 'y': 0, 'width': 1512, 'height': 982, 'scale': 2.0, 'main': True},
            {'index': 1, 'name': 'Wall', 'x': 1512, 'y': 0, 'width': 1920, 'height': 1080, 'scale': 1.0, 'main': False},
        ]

    def open(self, output_id, display, path, title):
        self.opened.append((output_id, display, path, title))
        self._open.add(output_id)
        return self.displays()[display]

    def close(self, output_id):
        self.closed.append(output_id)
        self._open.discard(output_id)
        return True

    def open_ids(self):
        return list(self._open)


@pytest.fixture
def host(client):
    h = FakeHost()
    routes_output.set_native_host(h)
    old = routes_output.POLL_SECONDS
    routes_output.POLL_SECONDS = 0.3
    yield h
    routes_output.POLL_SECONDS = old
    routes_output.set_native_host(None)
    with routes_output._cond:
        routes_output._feeds.clear()


def test_no_host_means_browser_windows(client):
    routes_output.set_native_host(None)
    assert client.get('/api/output/native').get_json() == {'available': False, 'displays': []}
    assert client.post('/api/output/native/open', json={'display': 0}).status_code == 409


def test_open_feed_and_close(client, host):
    j = client.get('/api/output/native').get_json()
    assert j['available'] is True and [d['name'] for d in j['displays']] == ['Built-in', 'Wall']

    res = client.post('/api/output/native/open',
                      json={'canvas': 'c1', 'view': 'idm', 'display': 1, 'title': 'Canvas 1 · IDM'})
    j = res.get_json()
    assert res.status_code == 200 and j['ok'] and j['display']['name'] == 'Wall'
    feed = j['id']
    (oid, display, path, title) = host.opened[0]
    assert oid == feed and display == 1 and title == 'Canvas 1 · IDM'
    assert path.startswith('/output?') and 'canvas=c1' in path and 'view=idm' in path and f'feed={feed}' in path
    assert client.get('/api/output/native/list').get_json() == {'open': [feed]}

    # Nothing yet: the window's wait ends empty.
    assert client.get(f'/api/output/feed/{feed}?after=0').status_code == 204
    png = b'\x89PNG\r\n\x1a\n' + b'x' * 64
    r = client.post(f'/api/output/feed/{feed}/frame', data=png,
                    headers={'Content-Type': 'image/png', 'X-Output-Title': 'Canvas%201%20%C2%B7%20IDM'})
    assert r.get_json()['seq'] == 1
    r = client.get(f'/api/output/feed/{feed}?after=0')
    assert r.status_code == 200 and r.mimetype == 'image/png' and r.data == png
    assert r.headers['X-Frame-Seq'] == '1'
    assert r.headers['X-Output-Title'] == 'Canvas%201%20%C2%B7%20IDM'
    # Seen it: the next wait ends empty, the latest frame only.
    assert client.get(f'/api/output/feed/{feed}?after=1').status_code == 204
    client.post(f'/api/output/feed/{feed}/frame', data=b'a', headers={'Content-Type': 'image/png'})
    client.post(f'/api/output/feed/{feed}/frame', data=b'b', headers={'Content-Type': 'image/png'})
    r = client.get(f'/api/output/feed/{feed}?after=1')
    assert r.data == b'b' and r.headers['X-Frame-Seq'] == '3'

    # A line in place of the picture.
    client.post(f'/api/output/feed/{feed}/message', json={'message': 'This canvas is no longer in the project.'})
    r = client.get(f'/api/output/feed/{feed}?after=3')
    assert r.get_json()['message'] == 'This canvas is no longer in the project.'

    # Esc in the window.
    assert client.post(f'/api/output/feed/{feed}/close').get_json()['ok']
    assert host.closed == [feed]
    assert client.get(f'/api/output/feed/{feed}?after=0').status_code == 410
    assert client.post(f'/api/output/feed/{feed}/frame', data=b'c',
                       headers={'Content-Type': 'image/png'}).status_code == 404
    assert client.get('/api/output/native/list').get_json() == {'open': []}


def test_a_waiting_window_gets_the_frame_as_it_comes(client, host):
    routes_output.POLL_SECONDS = 5.0
    feed = client.post('/api/output/native/open', json={'display': 0}).get_json()['id']
    got = {}

    def wait():
        from app import app
        with app.test_client() as c:
            got['res'] = c.get(f'/api/output/feed/{feed}?after=0')

    t = threading.Thread(target=wait)
    t.start()
    t.join(0.3)
    assert t.is_alive(), 'the wait should still be waiting for a frame'
    client.post(f'/api/output/feed/{feed}/frame', data=b'now', headers={'Content-Type': 'image/png'})
    t.join(3)
    assert not t.is_alive() and got['res'].data == b'now'


def test_the_dialog_and_the_designer_leaving_close_outputs(client, host):
    a = client.post('/api/output/native/open', json={'display': 0}).get_json()['id']
    b = client.post('/api/output/native/open', json={'display': 1}).get_json()['id']
    # sendBeacon posts text/plain.
    r = client.post('/api/output/native/close', data='{"ids": ["%s", "%s", "../x"]}' % (a, b),
                    headers={'Content-Type': 'text/plain'})
    assert sorted(r.get_json()['closed']) == sorted([a, b])
    assert sorted(host.closed) == sorted([a, b])
    assert client.get(f'/api/output/feed/{a}?after=0').status_code == 410


def test_the_os_closing_the_window_drops_its_frames(client, host):
    feed = client.post('/api/output/native/open', json={'display': 1}).get_json()['id']
    host._open.discard(feed)
    host.on_closed(feed)
    assert client.get(f'/api/output/feed/{feed}?after=0').status_code == 410


def test_a_failed_window_leaves_no_feed(client, host):
    def boom(*a):
        raise RuntimeError('no GUI')
    host.open = boom
    r = client.post('/api/output/native/open', json={'display': 0})
    assert r.status_code == 500 and r.get_json()['ok'] is False
    assert routes_output._feeds == {}


def test_another_machine_cannot_open_or_feed(client, host):
    env = {'REMOTE_ADDR': '10.99.88.77'}
    assert client.get('/api/output/native', environ_base=env).status_code == 403
    assert client.post('/api/output/native/open', json={'display': 0}, environ_base=env).status_code == 403
    assert client.post('/api/output/feed/abcdef123456/frame', data=b'x', environ_base=env).status_code == 403
    assert host.opened == []

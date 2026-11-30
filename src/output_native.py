"""
Output to Display, the desktop side: native full-screen output windows.

The designer runs in a browser, and a browser cannot put a window full screen
on a display of its choosing (some browsers cannot even list them). The
desktop app's launcher already runs pywebview's GUI loop, so it owns the
output windows instead: the designer asks the server (routes_output.py), the
server asks this host, and the host opens /output as a native window, full
screen, on the display the crew picked. No dragging, no click.

The window is fed through the server (routes_output.py keeps the latest frame
of each output), because a native window is not a popup child of the
designer's browser and has no reference the designer could draw into.

pywebview 6.2.1, read for this:
* webview.screens lists the displays in the GUI library's own order and
  units: macOS (cocoa) gives NSScreen frames in points with the backing scale
  (a display macOS runs "looks like 1920 x 1080" at 2x reads 1920 x 1080,
  scale 2); Windows (winforms) gives Screen.AllScreens bounds.
* create_window() called off the main thread after start() creates the window
  at once: cocoa queues it on the main run loop (AppHelper.callAfter), winforms
  Invokes it on the GUI thread. Both are safe from a Flask request thread.
* cocoa puts a window with `screen=` on that screen (setFrameOrigin to the
  screen's origin, then centers on it). Its `fullscreen=True` is NOT used:
  it calls toggleFullScreen_ while the window is still being built, before
  first_show orders it on screen, and on a Mac the window stayed a 960 x 540
  box (1.7.0 beta.4). Once the window is shown it is laid over the whole
  display instead (_cover_on_mac): the screen's own frame, above the menu
  bar and Dock, on every Space.
* cocoa's `frameless=True` is still a titled window (NSTitledWindowMask with
  a full-size content view and a hidden title bar), and AppKit keeps a
  titled window's top below the menu bar of its screen. _cover_on_mac makes
  it borderless (style mask 0) before setting the frame.
* a cocoa Screen's `frame` is the NSScreen's full frame(), not visibleFrame().
* winforms with `screen=` multiplies the screen's coordinates by the new
  window's DPI scale, which lands on the wrong display when Windows scaling is
  not 100%; its full screen then covers whichever display holds the window. So
  on Windows the window is opened hidden, its bounds are set to the chosen
  display's own bounds (the same coordinate space, whatever the scaling), and
  only then shown and sent full screen.
"""
import re
import sys
import threading

OUTPUT_ID = re.compile(r'^[a-z0-9]{6,32}$')


def _rect(r):
    """An NSRect as [x, y, width, height] in whole points."""
    return [int(r.origin.x), int(r.origin.y), int(r.size.width), int(r.size.height)]


class NativeOutputHost:
    """Opens, tracks and closes the native output windows.

    `webview` is the pywebview module (a stand-in in tests); `base_url` a
    callable returning the server's own address ('http://127.0.0.1:8050/');
    `log` a log_event-style callable.
    """

    def __init__(self, webview, base_url, log=None, platform=None):
        self._webview = webview
        self._base_url = base_url
        self._log = log or (lambda action, details: None)
        self._platform = platform or sys.platform
        self._windows = {}
        self._lock = threading.Lock()
        # Told when a window goes by any road (Esc, the dialog, the OS's own
        # close), so the server drops that output's frames (routes_output).
        self.on_closed = None

    # ---- displays -----------------------------------------------------------

    def _screens(self):
        return list(self._webview.screens or [])

    def displays(self):
        """The displays, in pywebview's order, at the resolution the OS shows
        (points on a Mac, the display's pixels on Windows), each with its
        top-left corner in a top-down desktop frame."""
        screens = self._screens()
        names = self._display_names(len(screens))
        out = []
        # cocoa frames count y up from the bottom of the main display; turn
        # them top-down so a display above reads as y < 0, as on Windows.
        main_h = screens[0].height if screens else 0
        for i, s in enumerate(screens):
            x, y = int(s.x), int(s.y)
            if self._platform == 'darwin':
                y = int(main_h - (s.y + s.height))
            out.append({
                'index': i,
                'name': names[i] or f'Display {i + 1}',
                'x': x,
                'y': y,
                'width': int(s.width),
                'height': int(s.height),
                'scale': float(getattr(s, 'scale', 1.0) or 1.0),
                'main': int(s.x) == 0 and int(s.y) == 0,
            })
        return out

    def _display_names(self, count):
        names = [''] * count
        try:
            if self._platform == 'darwin':
                import AppKit  # noqa: N813 (pyobjc)
                for i, ns in enumerate(list(AppKit.NSScreen.screens())[:count]):
                    try:
                        names[i] = str(ns.localizedName())
                    except Exception:
                        pass
            elif self._platform == 'win32':
                from System.Windows.Forms import Screen  # pythonnet, loaded by pywebview
                for i, ws in enumerate(list(Screen.AllScreens)[:count]):
                    m = re.search(r'(\d+)\s*$', str(ws.DeviceName))
                    if m:
                        names[i] = f'Display {m.group(1)}'
        except Exception:
            pass
        return names

    # ---- windows ------------------------------------------------------------

    def open(self, output_id, display_index, path, title='Output'):
        """Open `path` (the /output address of this output) full screen on
        display `display_index`. Returns that display's entry."""
        if not OUTPUT_ID.match(output_id or ''):
            raise ValueError('bad output id')
        screens = self._screens()
        if not (0 <= int(display_index) < len(screens)):
            raise IndexError('no such display')
        index = int(display_index)
        screen = screens[index]
        display = self.displays()[index]
        url = self._base_url().rstrip('/') + path
        # The server's own HTTPS certificate is self-signed; this window only
        # ever loads that server.
        if url.startswith('https://'):
            try:
                self._webview.settings['IGNORE_SSL_ERRORS'] = True
            except Exception:
                pass
        windows = self._platform == 'win32'
        mac = self._platform == 'darwin'
        if mac:
            # The display's own size from the start: the window is laid over
            # the whole display once it is up (_cover_on_mac).
            w, h = max(320, int(screen.width)), max(180, int(screen.height))
        else:
            w = max(320, min(960, int(screen.width)))
            h = max(180, min(540, int(screen.height)))
        window = self._webview.create_window(
            title, url=url, screen=screen, width=w, height=h,
            fullscreen=False, hidden=windows,
            frameless=True, easy_drag=False, resizable=True,
            background_color='#000000', text_select=False,
        )
        if window is None:
            raise RuntimeError('the window was not created')
        with self._lock:
            self._windows[output_id] = window
        try:
            window.events.closed += lambda: self._forget(output_id, window)
        except Exception:
            pass
        if windows:
            self._place_on_windows(window, index)
            window.show()
            window.toggle_fullscreen()
        if mac:
            try:
                window.events.shown += lambda: self._cover_on_mac(output_id, window, screen)
            except Exception as exc:
                self._log('output_native_cover_failed', {'id': output_id, 'error': f'{type(exc).__name__}: {exc}'})
        self._log('output_native_open', {
            'id': output_id, 'display': display, 'url': path,
            'platform': self._platform,
        })
        return display

    # macOS window style, level and collection behaviors (AppKit's values).
    MAC_STYLE_BORDERLESS = 0                  # NSWindowStyleMaskBorderless
    MAC_LEVEL = 1000                          # NSScreenSaverWindowLevel
    MAC_BEHAVIOR = (1 << 0) | (1 << 4) | (1 << 6) | (1 << 8)
    # CanJoinAllSpaces | Stationary | IgnoresCycle | FullScreenAuxiliary

    def _cover_on_mac(self, output_id, window, screen):
        """Lay the window over the whole of its display: the display's own
        frame, above the menu bar and the Dock, on every Space, never moved
        by Mission Control.

        pywebview's `frameless=True` is NOT a borderless window: cocoa builds
        it Titled | Closable | Miniaturizable | Resizable plus a full-size
        content view and a hidden title bar. AppKit constrains a titled
        window's frame so its top edge sits below the menu bar of the screen
        it is on (constrainFrameRect:toScreen:, run whenever a titled window
        is placed on screen or resized). With "Displays have separate Spaces"
        on, every display has its own menu bar, so the output was pushed down
        under the LED display's bar whatever its level; with it off only the
        main display has one, which is why it covered there. So the window is
        made truly borderless first (style mask 0: never constrained), then
        set to the display's full frame (NSScreen frame, not visibleFrame) at
        the screen saver level, over the menu bar and the Dock in both
        settings.

        Not macOS full screen: that asks for its own Space with an animation,
        and asked while pywebview builds the window (before it is first
        shown) it never took (1.7.0 beta.4 on a Mac: a 960 x 540 box,
        "fullscreen": false in the output's log)."""
        frame = getattr(screen, 'frame', None)

        def cover():
            try:
                ns = window.native
                ns.setStyleMask_(self.MAC_STYLE_BORDERLESS)
                ns.setCollectionBehavior_(self.MAC_BEHAVIOR)
                ns.setLevel_(self.MAC_LEVEL)
                ns.setHasShadow_(False)
                ns.setMovable_(False)
                if frame is not None:
                    ns.setFrame_display_(frame, True)
                ns.orderFrontRegardless()
                got = _rect(ns.frame())
                want = _rect(frame) if frame is not None else [None, None, int(screen.width), int(screen.height)]
                details = {
                    'id': output_id,
                    'frame': got,
                    'display': [int(screen.width), int(screen.height)],
                }
                details.update(self._mac_facts(ns, frame))
                self._log('output_native_covered', details)
                if got[2] < want[2] or got[3] < want[3] or (
                        want[0] is not None and (got[0] != want[0] or got[1] != want[1])):
                    self._log('output_native_cover_short', {
                        'id': output_id, 'frame': got, 'wanted': want,
                        'why': 'the output window is smaller than its display, '
                               'so part of the display (the menu bar?) still shows',
                    })
            except Exception as exc:
                self._log('output_native_cover_failed', {'id': output_id, 'error': f'{type(exc).__name__}: {exc}'})

        self._on_mac_main(cover)

    def _mac_facts(self, ns, frame):
        """What a failure to cover is diagnosed from: the display's frame and
        visible frame (the part outside the menu bar and Dock), whether
        displays have separate Spaces, and the window's style mask and level
        as AppKit now holds them. Best effort, never stops the cover."""
        facts = {}
        try:
            facts['style_mask'] = int(ns.styleMask())
            facts['level'] = int(ns.level())
        except Exception:
            pass
        try:
            import AppKit  # noqa: N813 (pyobjc)
            facts['separate_spaces'] = bool(AppKit.NSScreen.screensHaveSeparateSpaces())
            target = None
            if frame is not None:
                want = _rect(frame)
                for s in list(AppKit.NSScreen.screens() or []):
                    if _rect(s.frame()) == want:
                        target = s
                        break
            if target is None:
                target = ns.screen()
            if target is not None:
                facts['screen_frame'] = _rect(target.frame())
                facts['screen_visible_frame'] = _rect(target.visibleFrame())
        except Exception as exc:
            facts['facts_error'] = f'{type(exc).__name__}: {exc}'
        return facts

    def _on_mac_main(self, fn):
        """AppKit calls belong on the main thread."""
        from PyObjCTools import AppHelper
        AppHelper.callAfter(fn)

    def _place_on_windows(self, window, index):
        """Put the (hidden) form exactly on display `index`, in WinForms'
        own coordinates, so its full screen covers that display."""
        try:
            from System import Func, Type  # pythonnet
            from System.Windows.Forms import Screen, FormWindowState
            form = window.native
            target = list(Screen.AllScreens)[index]

            def place():
                form.WindowState = FormWindowState.Normal
                form.Bounds = target.Bounds
                return None

            form.Invoke(Func[Type](place))
        except Exception as exc:
            self._log('output_native_place_failed', {'error': f'{type(exc).__name__}: {exc}'})

    def _forget(self, output_id, window):
        with self._lock:
            if self._windows.get(output_id) is window:
                del self._windows[output_id]
        if self.on_closed is not None:
            try:
                self.on_closed(output_id)
            except Exception:
                pass
        self._log('output_native_closed', {'id': output_id})

    def is_open(self, output_id):
        with self._lock:
            return output_id in self._windows

    def open_ids(self):
        with self._lock:
            return list(self._windows)

    def close(self, output_id):
        with self._lock:
            window = self._windows.pop(output_id, None)
        if window is None:
            return False
        try:
            window.destroy()
        except Exception as exc:
            self._log('output_native_close_failed', {'id': output_id, 'error': str(exc)})
        return True

    def close_all(self):
        for output_id in self.open_ids():
            self.close(output_id)

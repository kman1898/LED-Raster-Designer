"""Keep-alive for the e2e test server (2026-11-30).

The development server the app runs on answers every request with
"Connection: close", so a browser opens a new TCP connection for every
request. One page load of the app is about 135 requests (the ES modules,
the stylesheets, the first API reads), so each load left about 135 closed
connections in TIME_WAIT on the browser's side, each holding one local port
for two minutes. Windows has 16,384 such ports: a few browser modules at
four workers reached about 16,700 TIME_WAIT sockets, and the next page
failed with ERR_ADDRESS_IN_USE (WinError 10048) on code that was fine.

KeepAliveHandler lets a plain read (GET, HEAD or OPTIONS with no request
body and no upgrade) keep its connection open, so a browser context reuses
its few connections for every load instead. Everything else is answered
exactly as before: a request that carries a body, a websocket upgrade, and
a client that asks for "Connection: close" all get the server's own
close-after-reply handling, body drain included.

Why only plain reads: after each reply the server reads and throws away
whatever is left on the socket, so a 413 reaches the client instead of a
reset. On a connection that stays open that read would swallow the next
request, so once a kept-alive read's environ is built, the leftover-read
is pointed at an empty stream on a socket that is already at its end, and
finds nothing at once (there is nothing to drain: the request had no
body). The app still gets the real socket and input stream in its environ.
A request with a body could leave part of it unread by the app, and the
next request would then start in the middle of it, so it is never kept
alive.

Only the tests use this. The app itself still runs the stock handler.
tests/test_e2e_keepalive.py pins the behaviour against the installed
server library.
"""

import io
import socket
import threading

from werkzeug.serving import WSGIRequestHandler

_PLAIN_READS = frozenset({'GET', 'HEAD', 'OPTIONS'})

_ended_lock = threading.Lock()
_ended = []


def _ended_socket():
    """A socket whose peer is closed: select() always reports it readable
    and there is nothing to read. Shared by every handler; it is only
    polled, never read."""
    with _ended_lock:
        if not _ended:
            near, far = socket.socketpair()
            far.close()
            _ended.append(near)
        return _ended[0]


class KeepAliveHandler(WSGIRequestHandler):
    """The server's own request handler, keeping plain reads alive."""

    protocol_version = 'HTTP/1.1'
    _keep_alive = False

    def _plain_read(self):
        headers = self.headers
        return (self.request_version == 'HTTP/1.1'
                and not self.close_connection
                and self.command in _PLAIN_READS
                and (headers.get('Content-Length') or '0').strip() == '0'
                and 'Transfer-Encoding' not in headers
                and 'Upgrade' not in headers)

    def run_wsgi(self):
        self._keep_alive = self._plain_read()
        real = (self.connection, self.rfile)
        try:
            return super().run_wsgi()
        finally:
            self.connection, self.rfile = real

    def make_environ(self):
        environ = super().make_environ()
        if self._keep_alive:
            # The environ keeps the real socket and stream; the server's
            # leftover-read after the reply finds an ended, empty one.
            self.connection = _ended_socket()
            self.rfile = io.BytesIO()
        return environ

    def send_header(self, keyword, value):
        if (self._keep_alive and keyword.lower() == 'connection'
                and value.strip().lower() == 'close'):
            return
        super().send_header(keyword, value)

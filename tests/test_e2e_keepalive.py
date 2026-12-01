"""The e2e test server keeps plain reads on one connection (e2e_keepalive.py).

A page load of the app is about 135 requests. With the stock handler every
one was its own TCP connection, and a few browser modules ran a Windows
machine out of local ports (2026-11-30). These pin the handler against the
installed server library: plain reads share a connection, everything else
is closed after its reply exactly as before, and nothing is lost between
requests on a shared connection."""

import http.client
import threading

import pytest
from flask import Flask, request
from werkzeug.serving import make_server

from e2e_keepalive import KeepAliveHandler


@pytest.fixture(scope='module')
def port():
    app = Flask('keepalive_pin')

    @app.get('/read/<n>')
    def read(n):
        return {'n': n, 'socket': request.environ.get('werkzeug.socket') is not None}

    @app.post('/ignore-body')
    def ignore_body():
        return 'ignored'

    @app.post('/echo')
    def echo():
        return request.get_data()

    server = make_server('127.0.0.1', 0, app, threaded=True,
                         request_handler=KeepAliveHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield server.server_port
    server.shutdown()


def _get(conn, path, headers=None):
    conn.request('GET', path, headers=headers or {})
    reply = conn.getresponse()
    return reply, reply.read()


def test_plain_reads_share_one_connection(port):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        first, body = _get(conn, '/read/1')
        assert first.status == 200 and b'"n":"1"' in body.replace(b' ', b'')
        assert (first.getheader('Connection') or '').lower() != 'close'
        local = conn.sock.getsockname()
        for n in range(2, 20):
            reply, body = _get(conn, f'/read/{n}')
            assert reply.status == 200 and f'"n":"{n}"'.encode() in body.replace(b' ', b'')
        assert conn.sock is not None and conn.sock.getsockname() == local, \
            'the reads did not stay on one connection'
    finally:
        conn.close()


def test_the_app_still_sees_the_real_socket(port):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        _, body = _get(conn, '/read/x')
        assert b'"socket":true' in body.replace(b' ', b'')
    finally:
        conn.close()


def test_a_request_with_a_body_is_closed_after_its_reply(port):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        conn.request('POST', '/ignore-body', body=b'x' * 5000)
        reply = conn.getresponse()
        assert reply.read() == b'ignored'
        assert reply.getheader('Connection', '').lower() == 'close'
        # the next request opens a fresh connection and is answered whole
        reply, body = _get(conn, '/read/after')
        assert reply.status == 200 and b'after' in body
    finally:
        conn.close()


def test_a_body_is_read_in_full(port):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        conn.request('POST', '/echo', body=b'abc' * 1000)
        reply = conn.getresponse()
        assert reply.read() == b'abc' * 1000
    finally:
        conn.close()


def test_a_client_asking_to_close_is_closed(port):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        reply, _ = _get(conn, '/read/1', headers={'Connection': 'close'})
        assert reply.getheader('Connection', '').lower() == 'close'
    finally:
        conn.close()


def test_an_upgrade_request_is_not_kept_alive(port):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        reply, _ = _get(conn, '/read/1', headers={'Upgrade': 'websocket'})
        assert reply.getheader('Connection', '').lower() == 'close'
    finally:
        conn.close()

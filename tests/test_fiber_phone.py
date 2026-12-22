"""The fiber patch page on a phone (routes_fiber_phone.py, fiber-phone.js,
phone-page.js, app-fiber-phone.js, templates/fiber_phone.html).

What this file pins:

* The server: a card per fiber cable with a plug on it (one with none, and
  a Cat snake, left out), each plug named as the binder's Fiber connections
  table names it, a backup processor as itself, a card in a chassis of
  several by its name, a QD-S by its processor's output; strands by number,
  color, unit and typed name with the swatch the app paints; lengths in the
  show's unit. A check made for strands the link has left is refused, a
  change made for another show is refused, two phones marking two strands at
  once never land two links on one pair, and the put-back of a strand marked
  bad restores the link, its checks and the mark in one step, or nothing.
* The computer: "Patch on a phone" in a box's Fiber section opens the phone
  dialog with a code that goes straight to the box's fiber (a picker where
  it is on several), and the IDM Locator's dialog is as it was.
* The phone: pick the fiber and the end, check plugs off, hold a row or tap
  its three dots to mark a strand bad. Two phones and the computer see each
  other's checks live. At the breakout a TAC's pair is flipped, an MTP's are
  the legs its polarity brings it out on (the processor's, and said to be,
  where that is not documented) and an opticalCON's read as stored; a leg
  marked bad there marks the cable's own strand. Both plug rules, no good strands left, a bad strand
  marked good again, undo of each, a scroll that never checks, a reload, the
  phone's back gesture, a lost connection, another show, a cable deleted
  while it is open and a refused request. It fits 360 x 640 to a tablet,
  upright and sideways, and shows typed names as text.
* A quick double tap is one tap (owner, 2026-12-22): on a plug, on Undo,
  Menu, Back and a row's three dots, and where the first tap, or a hold,
  put something else under the finger. Two fast taps on two plugs both
  count, and so do a tap after half a second and a keyboard's. The page
  never zooms, as the IDM Locator's (test_idm_phone.py).

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_fiber_phone.py
"""
import json
import os
import re
import sys
import threading
import urllib.error
import urllib.request

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'src'))
sys.path.insert(0, HERE)

from conftest import open_app, settled  # noqa: E402
import app as app_module  # noqa: E402
import processor_catalog as catalog  # noqa: E402
import qr_reader  # noqa: E402
from test_fiber_strands import (  # noqa: E402
    NONE, _bad, _box, _cable, _cvts, _link, _mark, _ok, _patch, _refused, _strands, _sx40,
)

from test_idm_phone import double_tap, next_tap, pinch, spot, swipe, tap_window  # noqa: E402

BOTH = {'processor': True, 'breakout': True}


# ── 1. The server ─────────────────────────────────────────────────────────

def _cards(client):
    return _ok(client.get('/api/fiber-phone/cables'))['cables']


def _card(client, cable):
    return next(c for c in _cards(client) if c['id'] == cable)


def _put_back(client, show=None, **body):
    return client.post('/api/fiber-phone/put-back' + (f'?show={show}' if show else ''), json=body)


def test_the_page_is_served_without_the_designer(client):
    html = client.get('/fiber-phone').get_data(as_text=True)
    assert '/static/js/fiber-phone.js' in html and '/static/js/socket.io.min.js' in html
    for designer in ('main.js', 'app-core.js', 'canvas.js'):
        assert designer not in html, designer
    assert "localStorage.getItem('lrdIdmPhoneTheme') === 'light'" in html and 'prefers-color-scheme' not in html
    with open(os.path.join(ROOT, 'src', 'static', 'js', 'fiber-phone.js'), encoding='utf-8') as fh:
        imports = re.findall(r"from '\./([\w.-]+)'", fh.read())
    assert sorted(imports) == ['fiber-strands.js', 'mtp-polarity.js', 'phone-page.js'], imports
    # its log lines are the phone's, like the IDM Locator page's
    import log_diff
    assert log_diff.area_for('fiber_phone_check') == 'phone'


def test_the_address_is_the_pages_own(client, monkeypatch):
    import routes_idm_phone as rp
    monkeypatch.setattr(rp, '_lan_addresses', lambda: ['192.168.1.20'])
    monkeypatch.setattr(app_module, 'BOUND_HOST', '0.0.0.0', raising=False)
    port = {'environ_overrides': {'SERVER_PORT': '8050'}}
    assert client.get('/api/fiber-phone/address', **port).get_json()['urls'] == ['http://192.168.1.20:8050/fiber-phone']
    assert client.get('/api/idm-phone/address', **port).get_json()['urls'] == ['http://192.168.1.20:8050/idm-phone']


def test_a_card_per_fiber_with_a_row_per_plug(client):
    pid, xds = _sx40(client, backup='S1 BU')
    tac = _cable(client, strands=24, connector='LC duplex', duplex=True, ft=1000)
    spare = _cable(client, strands=12)
    snake = _cable(client, 'cat-snake', 4, copper='Cat6A')
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}', json={'name': 'USR A'}))
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_link(client, pid, xds[0], 'b1', tac))
    _ok(_link(client, pid, xds[1], 'p1', tac))
    _ok(_link(client, pid, xds[2], 'p1', snake))
    _ok(client.put(f'/api/processors/{pid}/cvts/{xds[0]}/fiber-links/p1',
                   json={'extension': {'kind': 'fanout', 'ft': 50}}))
    _ok(_patch(client, pid, xds[0], 'p1', 'processor'))
    # nothing on it, or not a fiber at all: not on the page
    assert [c['id'] for c in _cards(client)] == [tac] and spare and snake
    card = _card(client, tac)
    assert card['name'] == 'TAC A' and card['about'] == "TAC 24 · LC duplex · 1000'"
    device = _box(client, xds[0])['deviceName']
    seen = [(r['unit'], r['output'], r['title'], r['input'], r['strands'], r['patched'], r['extension']) for r in card['rows']]
    assert seen == [
        ('S1', 'trunk A', f'{device} USR A', 'X1', [1, 2], {'processor': True, 'breakout': False}, "50' fan-out"),
        ('S1 BU', 'trunk A', f'{device} USR A', 'X2', [3, 4], NONE, ''),
        ('S1', 'trunk B', f'{device} B', 'X1', [5, 6], NONE, ''),
    ], seen
    # at the processor a unit is walked whole, then its backup
    assert [r['order'] for r in card['rows']] == [[0, 0], [0, 1], [0, 0]]
    # each row's own address checks it off
    assert _ok(client.put(card['rows'][1]['url'], json={'end': 'breakout', 'patched': True}))
    assert _card(client, tac)['rows'][1]['patched'] == {'processor': False, 'breakout': True}


def test_lengths_read_in_the_shows_unit():
    import routes_fiber_phone as fp
    cases = [((1000, 'ft'), "1000'"), ((98.43, 'ft'), "98.4'"), ((30, 'm'), '30 m'), ((30.48, 'm'), '30.48 m'),
             ((12.0, 'ft'), "12'"), ((None, 'ft'), ''), ((0, 'ft'), ''), (('x', 'm'), '')]
    assert [fp.length_text(*given) for given, _ in cases] == [want for _, want in cases]


def test_a_qd_s_is_patched_at_its_processors_output(client):
    st = _ok(client.post('/api/processors', json={'deviceId': 'brompton-sq200', 'name': 'SQ'}), 201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/1', json={'deviceId': 'brompton-card-qd-s'}))
    cid = st['processors'][-1]['slots'][1]['card']['id']
    tac = _cable(client)
    _ok(client.put(f'/api/processors/{pid}/cards/{cid}/fiber-links/p1', json={'cable': tac}))
    row, = _card(client, tac)['rows']
    assert (row['unit'], row['output'], row['input']) == ('SQ', 'OUT 2', 'IN 1'), row
    assert '/cards/' in row['url']
    _ok(client.put(row['url'], json={'end': 'processor', 'patched': True}))


def test_a_check_made_for_strands_the_link_has_left_is_refused(client):
    """The other phone marked a strand bad while this one's finger was on
    the row: the link is on other strands now and nobody has patched those."""
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    url = _card(client, tac)['rows'][0]['url']
    body = {'end': 'breakout', 'patched': True, 'cable': tac, 'strands': [1, 2]}
    _ok(client.put(url, json=body))
    _ok(_mark(client, tac, 1))
    why = _refused(client.put(url, json=body), 409)
    assert 'just moved to other strands' in why
    assert _box(client, xds[0])['fiberLinks']['p1']['patched'] == NONE
    _ok(client.put(url, json=dict(body, strands=[3, 4])))


def test_a_phones_change_for_another_show_is_refused(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    seen = _ok(client.get('/api/fiber-phone/cables'))
    url = seen['cables'][0]['rows'][0]['url']
    show = seen['show']
    assert client.put(f'{url}?show={show}', json={'end': 'processor', 'patched': True}).status_code == 200
    # the same plugs in another show
    client.put('/api/project?reason=open', json=client.get('/api/project').get_json())
    for send in (lambda: client.put(f'{url}?show={show}', json={'end': 'breakout', 'patched': True}),
                 lambda: client.put(f'/api/fiber-cables/{tac}/strands/1?show={show}', json={'bad': True}),
                 lambda: _put_back(client, show, cable=tac, strand=1, bad=True)):
        resp = send()
        assert resp.status_code == 409 and resp.get_json()['showChanged'] is True, resp.get_json()
    assert _box(client, xds[0])['fiberLinks']['p1']['patched'] == {'processor': True, 'breakout': False}
    assert _bad(client, tac) == []


def test_two_phones_at_once_never_land_on_each_other(client):
    """The server answers on threads. Two strands marked bad at the same
    moment, and the two ends of one link checked at the same moment: each is
    finished before the next starts."""
    pid, xds = _sx40(client)
    tac = _cable(client, strands=24, connector='LC duplex', duplex=True)
    for xd in xds:
        _ok(_link(client, pid, xd, 'p1', tac))

    def together(*jobs):
        gate = threading.Barrier(len(jobs))

        def run(job):
            with app_module.app.test_client() as c:
                gate.wait()
                job(c)
        threads = [threading.Thread(target=run, args=(j,)) for j in jobs]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    for _ in range(6):
        for end in ('processor', 'breakout'):
            _ok(_patch(client, pid, xds[3], 'p1', end, False))
        together(lambda c: _patch(c, pid, xds[3], 'p1', 'processor'),
                 lambda c: _patch(c, pid, xds[3], 'p1', 'breakout'))
        assert _box(client, xds[3])['fiberLinks']['p1']['patched'] == BOTH
    together(*[lambda c, n=n: _mark(c, tac, n) for n in (1, 3, 5)])
    held = [tuple(_strands(client, xd)) for xd in xds]
    assert sorted(held) == [(7, 8), (9, 10), (11, 12), (13, 14)], held


def test_put_back_restores_the_link_its_checks_and_the_mark(client):
    pid, xds = _sx40(client)
    tac = _cable(client, connector='LC duplex', duplex=True)
    _ok(_link(client, pid, xds[0], 'p1', tac))
    _ok(_patch(client, pid, xds[0], 'p1', 'processor'))
    st = _ok(_mark(client, tac, 2))
    assert st['wasPatched'] == {'processor': True, 'breakout': False}
    did = st['strand']
    back = {'cable': tac, 'strand': 2, 'bad': False,
            'link': {'box': did['boxId'], 'key': did['key'], 'from': did['from'], 'to': did['to'],
                     'patched': st['wasPatched']}}
    _ok(_put_back(client, **back))
    link = _box(client, xds[0])['fiberLinks']['p1']
    assert link['strands'] == [1, 2] and link['patched'] == {'processor': True, 'breakout': False}
    assert _bad(client, tac) == []
    # again, and each thing that stands in its way leaves everything alone
    _ok(_mark(client, tac, 2))
    changed = 'changed since'
    _ok(_patch(client, pid, xds[0], 'p1', 'breakout'))
    assert changed in _refused(_put_back(client, **back), 409)
    _ok(_patch(client, pid, xds[0], 'p1', 'breakout', False))
    _ok(_link(client, pid, xds[0], 'p1', tac, [5, 6]))
    assert changed in _refused(_put_back(client, **back), 409)
    _ok(_link(client, pid, xds[0], 'p1', tac, [3, 4]))
    _ok(_mark(client, tac, 1))
    assert changed in _refused(_put_back(client, **back), 409)
    _ok(_mark(client, tac, 1, False))
    _ok(_mark(client, tac, 2, False))
    _ok(_link(client, pid, xds[1], 'p1', tac, [1, 2]))
    assert changed in _refused(_put_back(client, **back), 409)
    assert _strands(client, xds[0]) == [3, 4] and _strands(client, xds[1]) == [1, 2]
    # a mark alone, either way, moves nothing
    _ok(_put_back(client, cable=tac, strand=9, bad=True))
    assert _bad(client, tac) == [9]
    _ok(_put_back(client, cable=tac, strand=9, bad=False))
    assert _bad(client, tac) == []
    # junk
    _refused(_put_back(client, cable='nope', strand=1, bad=True), 404)
    for body in ({'strand': 99, 'bad': True}, {'strand': True, 'bad': True}, {'strand': 1}, {'strand': 1, 'bad': 1},
                 {'strand': 1, 'bad': False, 'link': 'x'}, {'strand': 1, 'bad': False, 'link': {'from': [], 'to': [1]}},
                 {'strand': 1, 'bad': False, 'link': {'from': ['1'], 'to': [1]}}):
        _refused(_put_back(client, cable=tac, **body))
    _refused(client.post('/api/fiber-phone/put-back', data='[]', content_type='application/json'), 404)


def test_strands_follow_the_cables_numbers_colors_units_and_names():
    import routes_fiber_phone as fp

    def say(n, **cable):
        s = fp.strand_parts(n, dict({'kind': 'tac', 'strands': 36}, **cable))
        return s['num'], s['word'], s['unit'], s['text'], s['tracer']
    dark, light = '#1A1A1A', '#F5F5F5'
    assert say(3) == ('3', 'Green', '', '3 Green', None)
    assert say(18) == ('18', 'White/Black', '', '18 White/Black', dark)
    assert say(20) == ('20', 'Black/White', '', '20 Black/White', light)
    assert say(14, subunits=True) == ('2', 'Orange', 'Orange unit', 'Orange unit · 2 Orange', None)
    assert say(3, strandNames={'3': 'Spare to FOH'}) == ('3', 'Spare to FOH', '', 'Spare to FOH', None)
    assert say(3, strandNames={'3': '3 Lime'}) == ('3', 'Lime', '', '3 Lime', None)
    assert say(3, labels='numbers') == ('3', '', '', 'strand 3', None)
    assert fp.strand_parts(3, {'kind': 'tac', 'strands': 12, 'labels': 'numbers'})['base'] is None


# ── 2. In the browser ─────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project exactly as this module found it."""


class Show:
    """A made-up show on the live server, set up over its own routes."""

    def __init__(self, base, name='Patch test'):
        self.base = base.rstrip('/')
        self.send('POST', '/api/project/new?reason=new')
        project = self.send('GET', '/api/project')
        project['name'] = name
        self.send('PUT', '/api/project?reason=open', project)

    def send(self, method, path, body=None):
        req = urllib.request.Request(self.base + path, method=method,
                                     data=None if body is None else json.dumps(body).encode(),
                                     headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(req, timeout=20) as res:
            return json.loads(res.read())

    def sx40(self, name, backup=None, boxes=()):
        st = self.send('POST', '/api/processors', {'deviceId': 'brompton-sx40', 'name': name})
        sx = st['processors'][-1]
        ids = [b['id'] for b in sx['slots'][0]['card']['cvts']]
        if backup:
            self.send('PUT', f"/api/processors/{sx['id']}", {'backupUnit': {'name': backup}})
        for bid, box in zip(ids, boxes):
            self.send('PUT', f"/api/processors/{sx['id']}/cvts/{bid}", {'name': box})
        return sx['id'], ids

    def cable(self, kind='tac', **kw):
        return self.send('POST', '/api/fiber-cables', dict(kind=kind, **kw))['fiberCables'][-1]['id']

    def link(self, pid, box, key='p1', **body):
        return self.send('PUT', f'/api/processors/{pid}/cvts/{box}/fiber-links/{key}', body)

    def patch(self, pid, box, end, key='p1', on=True):
        return self.send('PUT', f'/api/processors/{pid}/cvts/{box}/fiber-links/{key}/patched',
                         {'end': end, 'patched': on})

    def links(self):
        """{(box, key): link} as the server holds them."""
        out = {}
        for proc in self.send('GET', '/api/processors')['resolved']:
            for slot in proc['slots']:
                for box in (slot.get('card') or {}).get('cvts') or []:
                    for key, link in (box.get('fiberLinks') or {}).items():
                        out[(box['id'], key)] = link
        return out

    def bad(self, cable):
        return next(c for c in self.send('GET', '/api/processors')['fiberCables'] if c['id'] == cable)['badStrands']


@pytest.fixture()
def show(e2e_server):
    """Two walls on one TAC 24: four breakout boxes a side."""
    s = Show(e2e_server)
    s.usr, s.right = s.sx40('USR', boxes=('USR A', 'USR B', 'USR C', 'USR D'))
    s.usl, s.left = s.sx40('USL', boxes=('USL A', 'USL B', 'USL C', 'USL D'))
    s.tac = s.cable(strands=24, connector='LC duplex', duplex=True, ft=1000)
    for pid, boxes in ((s.usr, s.right), (s.usl, s.left)):
        for box in boxes:
            s.link(pid, box, cable=s.tac)
            s.link(pid, box, extension={'kind': 'fanout', 'ft': 50})
    return s


@pytest.fixture()
def phones(pw_browser, e2e_server):
    """Opens phones, and says at the end that none hit an error."""
    opened = []

    def open_phone(path='', size=(390, 844), **context_args):
        context = pw_browser.new_context(viewport={'width': size[0], 'height': size[1]}, is_mobile=True,
                                         has_touch=True, device_scale_factor=2, **context_args)
        ph = context.new_page()
        ph._errors = []
        ph.on('pageerror', lambda err: ph._errors.append(str(err)))
        opened.append(context)
        ph.goto(e2e_server.rstrip('/') + '/fiber-phone' + path, wait_until='domcontentloaded')
        ready(ph)
        return ph
    yield open_phone
    errors = [e for context in opened for ph in context.pages for e in getattr(ph, '_errors', [])]
    for context in opened:
        context.close()
    assert not errors, errors


def ready(ph):
    ph.wait_for_function("() => window.fiberPhone && window.fiberPhone.S.connected && window.fiberPhone.S.view",
                         timeout=15000)


def at(cable, end):
    return f'?cable={cable}&end={end}'


def row(box, key='p1'):
    return f'.fp-row[data-link="{box}:{key}"]'


def tap_row(ph, box, key='p1'):
    """A thumb on the row's words, not on its box."""
    ph.tap(f'{row(box, key)} .fp-name')


def checked(ph, box, key='p1'):
    return ph.get_attribute(f'{row(box, key)} .fp-check', 'aria-checked') == 'true'


def wait_checked(ph, box, want=True, key='p1'):
    ph.wait_for_selector(f'{row(box, key)} .fp-check[aria-checked="{"true" if want else "false"}"]', timeout=8000)


def strands_shown(ph, sel):
    """The strands under `sel`, top to bottom: "2 Orange"."""
    return ph.evaluate("""(sel) => [...document.querySelectorAll(sel + ' .fp-strand')].map(s =>
        [s.querySelector('.fp-num'), s.querySelector('.fp-word')].filter(Boolean).map(x => x.textContent).join(' '))""", sel)


def note(ph, box, key='p1'):
    return ph.inner_text(f'{row(box, key)} .fp-note')


def toast_says(ph, words):
    ph.wait_for_function("""(w) => { const t = document.getElementById('ph-toast');
        return t.classList.contains('show') && t.textContent.includes(w); }""", arg=words, timeout=8000)


def hold(ph, sel, ms=700, slide=0):
    """A real finger resting on `sel`, sliding `slide` pixels up first."""
    box = ph.locator(sel).bounding_box()
    x, y = box['x'] + 40, box['y'] + box['height'] / 2
    cdp = ph.context.new_cdp_session(ph)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for step in range(1, 9 if slide else 1):
        ph.wait_for_timeout(16)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y - slide * step / 8}]})
    ph.wait_for_timeout(ms)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    cdp.detach()


def fits(ph):
    """Nothing runs off the side, and what a thumb hits is thumb sized."""
    got = ph.evaluate("""() => {
        const wide = document.documentElement.scrollWidth > window.innerWidth;
        const off = [...document.querySelectorAll('body *')].filter(n => {
            const b = n.getBoundingClientRect();
            return b.width && b.height && getComputedStyle(n).visibility !== 'hidden' && n.id !== 'ph-toast'
                && (b.right > window.innerWidth + 1 || b.left < -1);
        }).map(n => n.className || n.tagName);
        const small = [...document.querySelectorAll('button')].filter(n => {
            const b = n.getBoundingClientRect();
            return b.width && b.height && (b.height < (n.classList.contains('fp-more') ? 40 : 48) || b.width < 48);
        }).map(n => n.className);
        return {wide, off, small};
    }""")
    assert got == {'wide': False, 'off': [], 'small': []}, got


@pytest.fixture()
def computer(pw_browser, e2e_server, show):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 950})
    context.add_init_script("try{localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda err: errors.append(str(err)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="data-flow"]').click()
    yield pg
    context.close()
    assert not errors, errors


def on_computer(pg, box, key='p1'):
    """The link as the computer's page holds it."""
    return pg.evaluate("""([box, key]) => { const b = window.app.fiberBoxById(box);
        return b && b.fiberLinks ? b.fiberLinks[key] || null : null; }""", [box, key])


def test_pick_the_fiber_and_the_end(show, phones):
    other = show.cable(strands=12, connector='ST')
    show.link(show.usl, show.left[3], cable=other)
    show.patch(show.usr, show.right[0], 'processor')
    ph = phones()
    cards = ph.evaluate("""() => [...document.querySelectorAll('.fp-card')].map(c => [c.querySelector('h2').textContent,
        c.querySelector('.fp-about').textContent, ...[...c.querySelectorAll('.fp-end')].map(b => [...b.children].slice(0, 2)
            .map(x => x.textContent).join(': ') + ' ' + b.querySelector('i').style.width)])""")
    assert cards == [
        ['TAC A', "TAC 24 · LC duplex · 1000'", 'Processor end: 1 of 7 patched 14.2857%', 'Breakout end: 0 of 7 patched 0%'],
        ['TAC B', 'TAC 12 · ST', 'Processor end: 0 of 1 patched 0%', 'Breakout end: 0 of 1 patched 0%'],
    ], cards
    assert ph.inner_text('#fp-sub') == 'Connected' and ph.inner_text('.fp-lead') == 'Pick the fiber and the end you are at'
    fits(ph)
    ph.tap(f'[data-cable="{show.tac}"][data-end="breakout"]')
    ph.wait_for_selector(row(show.right[0]))
    assert ph.inner_text('#fp-title') == 'TAC A · Breakout end' and ph.inner_text('#fp-sub') == '0 of 7 patched'
    # the phone's own back gesture goes back to the fibers, and the button does
    ph.go_back()
    ph.wait_for_selector('.fp-card', state='visible')
    assert ph.inner_text('#fp-title') == 'Fiber patch'
    ph.tap(f'[data-cable="{other}"][data-end="processor"]')
    ph.wait_for_selector(row(show.left[3]))
    assert ph.locator('.fp-row').count() == 1
    ph.tap('#fp-back')
    ph.wait_for_selector('.fp-card', state='visible')
    # a code that went to one fiber puts it first, with only its end to pick
    ph = phones(f'?cable={other}')
    assert ph.evaluate("() => [...document.querySelectorAll('#fp-pick .fp-lead, #fp-pick h2')].map(n => n.textContent)") \
        == ['Pick the end you are at', 'TAC B', 'Other fibers', 'TAC A']
    ph.tap(f'[data-cable="{other}"][data-end="breakout"]')
    ph.wait_for_selector(row(show.left[3]))
    ph.tap('#fp-back')
    ph.wait_for_selector('.fp-card', state='visible')
    assert ph.url.endswith(f'?cable={other}')


def test_two_phones_and_the_computer_see_every_check(show, phones, computer):
    box = show.right[1]
    device = show.send('GET', '/api/processors')['resolved'][0]['slots'][0]['card']['cvts'][1]['deviceName']
    rack = phones(at(show.tac, 'processor'))
    wall = phones(at(show.tac, 'breakout'), size=(360, 640))
    # each end leads with what is plugged in there, its strands as they sit there
    assert rack.inner_text(f'{row(box)} .fp-name') == 'USR · Trunk B'
    assert rack.inner_text(f'{row(box)} .fp-to') == f'To {device} USR B · X1'
    assert strands_shown(rack, row(box)) == ['3 Green', '4 Brown'] and note(rack, box) == 'Breakout end open'
    assert wall.inner_text(f'{row(box)} .fp-name') == f'{device} USR B · X1'
    assert strands_shown(wall, row(box)) == ['4 Brown', '3 Green']
    assert note(wall, box) == "50' fan-out · Processor end open"
    steps = computer.evaluate("() => window.app.historyIndex")
    tap_row(rack, box)
    wait_checked(rack, box)
    assert rack.inner_text('#fp-sub') == '1 of 8 patched'
    wall.wait_for_selector(f'{row(box)} .fp-note.on')
    assert note(wall, box) == "50' fan-out · Processor end patched" and not checked(wall, box)
    assert settled(computer, lambda: on_computer(computer, box)['patched'], lambda p: p['processor']) \
        == {'processor': True, 'breakout': False}
    assert settled(computer, lambda: computer.evaluate("() => window.app.historyIndex"), lambda n: n > steps) == steps + 1
    # the box itself works as the row does, and checks once
    wall.tap(f'{row(box)} .fp-check')
    wait_checked(wall, box)
    rack.wait_for_selector(f'{row(box)} .fp-note.on')
    settled(computer, lambda: on_computer(computer, box)['patched'], lambda p: p == BOTH)
    assert show.links()[(box, 'p1')]['patched'] == BOTH
    # two phones at the same end on two rows at once, then on one row
    third = phones(at(show.tac, 'breakout'))
    a, b = show.left[0], show.left[1]
    for ph, target in ((wall, a), (third, b)):
        ph.evaluate("(sel) => document.querySelector(sel).click()", f'{row(target)} .fp-check')
    for ph in (wall, third):
        wait_checked(ph, a)
        wait_checked(ph, b)
    # Both on one row. A tap sets what that phone showed the row change to,
    # never a flip of what the computer holds: once the second phone shows
    # the first one's check, its tap clears it, and its next checks it again.
    # (Each tap waits for the other phone to show the last one, so what each
    # phone saw is known: test_fiber_phone_barrels pins a tap from a phone
    # that had not heard yet.)
    c = show.left[2]
    tap = "(sel) => document.querySelector(sel).click()"
    wall.evaluate(tap, f'{row(c)} .fp-check')
    wait_checked(third, c)
    third.evaluate(tap, f'{row(c)} .fp-check')
    for ph in (wall, third):
        wait_checked(ph, c, want=False)
    assert settled(wall, lambda: show.links()[(c, 'p1')]['patched']['breakout'], lambda v: v is False) is False
    third.evaluate(tap, f'{row(c)} .fp-check')
    for ph in (wall, third):
        wait_checked(ph, c)
    settled(wall, lambda: show.links()[(c, 'p1')]['patched']['breakout'], bool)
    # the computer's undo reaches the phones: the last check comes off
    settled(computer, lambda: on_computer(computer, show.left[2])['patched']['breakout'], bool)
    computer.evaluate("() => window.app.undo()")
    for ph in (wall, third):
        wait_checked(ph, show.left[2], want=False)


def test_a_backup_processor_is_named_as_itself_and_walked_after_its_main(e2e_server, phones):
    s = Show(e2e_server)
    pid, xds = s.sx40('S1', backup='S1 BU')
    tac = s.cable(strands=12, connector='LC duplex', duplex=True)
    for xd in xds[:2]:
        for key in ('p1', 'b1'):
            s.link(pid, xd, key, cable=tac)
    names = "() => [...document.querySelectorAll('.fp-name')].map(n => n.textContent)"
    ph = phones(at(tac, 'processor'))
    assert ph.evaluate(names) == ['S1 · Trunk A', 'S1 · Trunk B', 'S1 BU · Trunk A', 'S1 BU · Trunk B']
    ph = phones(at(tac, 'breakout'))
    assert [n.split(' · ')[1] for n in ph.evaluate(names)] == ['X1', 'X2', 'X1', 'X2']


def test_mark_bad_moves_a_duplex_pair_on_both_phones(show, phones, computer):
    box = show.right[1]
    show.patch(show.usr, box, 'processor')
    rack = phones(at(show.tac, 'processor'))
    wall = phones(at(show.tac, 'breakout'))
    wait_checked(rack, box)
    title = wall.inner_text(f'{row(box)} .fp-name')
    hold(wall, f'{row(box)} .fp-info')
    wall.wait_for_selector('#fp-shade', state='visible')
    # the finger that held it did not check it, nor close what it opened
    wall.wait_for_timeout(300)
    assert wall.is_visible('#fp-shade') and not checked(wall, box)
    assert wall.inner_text('#fp-sheet-title') == title
    assert wall.is_disabled('#fp-go') and not wall.is_visible('#fp-plan')
    assert strands_shown(wall, '#fp-picks') == ['4 Brown', '3 Green']
    wall.tap('[data-pick="3"]')
    assert wall.get_attribute('[data-pick="3"]', 'aria-checked') == 'true'
    assert strands_shown(wall, '#fp-now') == ['4 Brown', '3 Green']
    assert strands_shown(wall, '#fp-new') == ['18 White/Black', '17 Slate/Black']
    assert wall.inner_text('#fp-why') == 'Both ends move to the next good pair and need patching again. 4 Brown becomes a spare.'
    assert wall.inner_text('#fp-go') == 'Mark 3 Green bad and move'
    fits(wall)
    wall.tap('#fp-go')
    wall.wait_for_selector('#fp-shade', state='hidden')
    toast_says(wall, '3 Green is marked bad.')
    assert settled(wall, lambda: strands_shown(wall, row(box)), lambda s: s[0].startswith('18')) == ['18 White/Black', '17 Slate/Black']
    # the other end hears that its plug is in the wrong place
    toast_says(rack, 'USR · Trunk B moved to 17 Slate/Black and 18 White/Black.')
    wait_checked(rack, box, want=False)
    assert strands_shown(rack, row(box)) == ['17 Slate/Black', '18 White/Black']
    assert rack.inner_text(f'{row(box)} .fp-tag') == 'Moved'
    assert settled(computer, lambda: on_computer(computer, box), lambda link: link['strands'] == [17, 18])['patched'] == NONE
    # patched again, the tag goes
    tap_row(rack, box)
    wait_checked(rack, box)
    assert rack.locator(f'{row(box)} .fp-tag').count() == 0
    # listed at the foot, and good again without moving anything back
    for ph in (rack, wall):
        ph.wait_for_selector('#fp-bad', state='visible')
        assert strands_shown(ph, '#fp-bad') == ['3 Green'] and 'Not used' in ph.inner_text('#fp-bad')
        fits(ph)
    rack.tap('[data-good="3"]')
    for ph in (rack, wall):
        ph.wait_for_selector('#fp-bad', state='hidden')
    assert show.bad(show.tac) == [] and show.links()[(box, 'p1')]['strands'] == [17, 18]


def test_undo_of_a_bad_strand_puts_the_plug_back(show, phones):
    box = show.right[1]
    show.patch(show.usr, box, 'processor')
    wall = phones(at(show.tac, 'breakout'))
    assert wall.is_disabled('#fp-undo')
    # the small button opens the same sheet, for whoever never thinks to hold
    wall.tap(f'{row(box)} .fp-more')
    wall.wait_for_selector('#fp-shade', state='visible')
    wall.tap('[data-pick="4"]')
    wall.tap('#fp-go')
    settled(wall, lambda: strands_shown(wall, row(box)), lambda s: s[0].startswith('18'))
    wall.tap('#fp-undo')
    toast_says(wall, 'Undone: 4 Brown is good again and its plug is back on it.')
    assert settled(wall, lambda: strands_shown(wall, row(box)), lambda s: s[0].startswith('4')) == ['4 Brown', '3 Green']
    assert show.links()[(box, 'p1')] == {'cable': show.tac, 'strands': [3, 4], 'extension': {'kind': 'fanout', 'ft': 50, 'boxEnd': 'LC duplex'},
                                         'patched': {'processor': True, 'breakout': False}}
    assert show.bad(show.tac) == [] and wall.is_disabled('#fp-undo')
    wall.wait_for_selector(f'{row(box)} .fp-note.on')
    assert wall.locator('.fp-tag').count() == 0
    # moved, then patched at the other end: no longer this phone's to take back
    wall.tap(f'{row(box)} .fp-more')
    wall.wait_for_selector('#fp-shade', state='visible')
    wall.tap('[data-pick="4"]')
    wall.tap('#fp-go')
    settled(wall, lambda: show.links()[(box, 'p1')]['strands'], lambda s: s == [17, 18])
    show.patch(show.usr, box, 'processor')
    wall.tap('#fp-undo')
    toast_says(wall, 'left as it is')
    assert show.links()[(box, 'p1')]['strands'] == [17, 18] and show.bad(show.tac) == [4]


def test_single_plugs_replace_one_strand_and_say_when_none_is_left(e2e_server, phones):
    s = Show(e2e_server)
    pid, xds = s.sx40('S1')
    tac = s.cable(strands=6, connector='ST')
    for xd in xds[:2]:
        s.link(pid, xd, cable=tac)
    ph = phones(at(tac, 'processor'), size=(360, 640))

    def open_sheet(box, n):
        ph.tap(f'{row(box)} .fp-more')
        ph.wait_for_selector('#fp-shade', state='visible')
        ph.tap(f'[data-pick="{n}"]')

    def go():
        ph.tap('#fp-go')
        ph.wait_for_selector('#fp-shade', state='hidden')
    open_sheet(xds[0], 2)
    assert strands_shown(ph, '#fp-new') == ['1 Blue', '5 Slate']
    assert ph.inner_text('#fp-why') == 'Both ends move from 2 Orange to 5 Slate. 1 Blue stays where it is.'
    go()
    assert settled(ph, lambda: strands_shown(ph, row(xds[0])), lambda v: '5 Slate' in v) == ['1 Blue', '5 Slate']
    open_sheet(xds[1], 3)
    go()
    settled(ph, lambda: show_strands(s, xds[1]), lambda v: v == [6, 4])
    # none left: it can still be marked, and the plug stays
    open_sheet(xds[1], 4)
    assert not ph.is_visible('#fp-new')
    assert ph.inner_text('#fp-why') == ('TAC A has no good free strand left, so this plug stays on 4 Brown. '
                                        'Once one is free, come back here to move it.')
    assert ph.inner_text('#fp-go') == 'Mark 4 Brown bad'
    fits(ph)
    go()
    toast_says(ph, 'no good free strand left')
    ph.wait_for_selector(f'{row(xds[1])} .fp-strand.bad')
    assert show_strands(s, xds[1]) == [6, 4] and s.bad(tac) == [2, 3, 4]
    assert 'Still carries S1 · Trunk B' in ph.inner_text('#fp-bad')
    open_sheet(xds[1], 4)
    assert ph.is_disabled('#fp-go') and ph.inner_text('#fp-go') == 'No good strands left'
    ph.tap('#fp-cancel')
    ph.wait_for_selector('#fp-shade', state='hidden')
    # one comes good, and the plug can move off the bad one
    ph.tap('[data-good="2"]')
    settled(ph, lambda: s.bad(tac), lambda b: b == [3, 4])
    ph.wait_for_selector('[data-good="2"]', state='detached')
    open_sheet(xds[1], 4)
    assert ph.inner_text('#fp-go') == 'Move off 4 Brown'
    go()
    assert settled(ph, lambda: show_strands(s, xds[1]), lambda v: v == [6, 2]) == [6, 2]
    # undo, newest first: back on the bad one, then 2 bad again, then 4 good
    for strands, bad in (([6, 4], [3, 4]), ([6, 4], [2, 3, 4]), ([6, 4], [2, 3]), ([3, 4], [2])):
        next_tap(ph)
        ph.tap('#fp-undo')
        got = settled(ph, lambda: (show_strands(s, xds[1]), s.bad(tac)), lambda v, w=(strands, bad): v == w)
        assert got == (strands, bad)


def show_strands(s, box, key='p1'):
    return s.links()[(box, key)]['strands']


@pytest.mark.parametrize('count,polarity,here,new', [
    (12, 'A', ['2 Orange', '1 Blue'], ['4 Brown', '3 Green']),
    (24, 'A', ['14 Orange/Black', '13 Blue/Black'], ['16 Brown/Black', '15 Green/Black']),
    (24, 'B', ['23 Rose/Black', '24 Aqua/Black'], ['21 Yellow/Black', '22 Violet/Black']),
    (48, 'A', ['1 Blue', '2 Orange'], ['3 Green', '4 Brown']),      # no documented map
])
def test_an_mtp_reads_the_legs_it_comes_out_on(e2e_server, phones, count, polarity, here, new):
    """The link is on 1 and 2 at the processor. At the breakout the page shows
    the legs the trunk delivers there, and the leg a tech taps as bad marks
    the cable strand behind it, 2, on the server."""
    s = Show(e2e_server)
    pid, xds = s.sx40('S1')
    mtp = s.cable('mtp', strands=count, polarity=polarity)
    s.link(pid, xds[0], cable=mtp)
    s.patch(pid, xds[0], 'processor')
    rack = phones(at(mtp, 'processor'))
    wall = phones(at(mtp, 'breakout'))
    known = count != 48
    assert strands_shown(rack, row(xds[0])) == ['1 Blue', '2 Orange']
    assert strands_shown(wall, row(xds[0])) == here
    assert ('Processor legs · see cable map' in note(wall, xds[0])) is not known
    assert 'map' not in note(rack, xds[0]) and 'Crosses' not in note(wall, xds[0])
    wall.tap(f'{row(xds[0])} .fp-more')
    wall.wait_for_selector('#fp-shade', state='visible')
    assert strands_shown(wall, '#fp-picks') == here
    assert ('Read the legs here off the cable’s own map.' in wall.inner_text('#fp-ask')) is not known
    # strand 2 of the cable: the first leg where the pair is read flipped
    bad, partner = (here[0], here[1]) if known else (here[1], here[0])
    wall.tap(f'#fp-picks .fp-pick >> nth={here.index(bad)}')
    assert strands_shown(wall, '#fp-now') == here and strands_shown(wall, '#fp-new') == new
    assert wall.inner_text('#fp-go') == f'Mark {bad} bad and move'
    assert wall.inner_text('#fp-why') == ('Both ends move to the next good pair and need patching again. '
                                          f'{partner} becomes a spare.')
    title = wall.inner_text('#fp-sheet-title')
    wall.tap('#fp-go')
    toast_says(wall, f'{bad} is marked bad. {title} moved to {new[0]} and {new[1]}. {partner} is a spare. Patch both ends again.')
    assert settled(wall, lambda: strands_shown(wall, row(xds[0])), lambda v: v == new) == new
    assert s.bad(mtp) == [2] and show_strands(s, xds[0]) == [3, 4]
    # each end lists and takes back the bad one by its own number
    assert settled(rack, lambda: strands_shown(rack, '#fp-bad'), bool) == ['2 Orange']
    toast_says(rack, 'moved to 3 Green and 4 Brown.')
    assert strands_shown(wall, '#fp-bad') == [bad]
    wall.tap('#fp-undo')
    toast_says(wall, f'Undone: {bad} is good again')
    assert settled(wall, lambda: strands_shown(wall, row(xds[0])), lambda v: v == here) == here
    wall.tap(f'{row(xds[0])} .fp-more')
    wall.wait_for_selector('#fp-shade', state='visible')
    wall.tap(f'#fp-picks .fp-pick >> nth={here.index(bad)}')
    wall.tap('#fp-go')
    wall.wait_for_selector('[data-good="2"]')
    wall.tap('[data-good="2"]')
    toast_says(wall, f'{bad} is marked good.')
    assert settled(wall, lambda: s.bad(mtp), lambda b: b == []) == []


def test_one_strand_links_and_opticalcon_at_the_breakout(e2e_server, phones):
    s = Show(e2e_server)
    pid, xds = s.sx40('S1')
    quad = s.cable('opticalcon-quad', ft=100)
    s.link(pid, xds[0], cable=quad)
    st = s.send('POST', '/api/processors', {'deviceId': 'novastar-h9', 'name': 'H9'})
    h9 = st['processors'][-1]['id']
    st = s.send('PUT', f'/api/processors/{h9}/slots/0', {'deviceId': 'novastar-card-h-4xfiber'})
    card = st['processors'][-1]['slots'][0]['card']['id']
    st = s.send('POST', f'/api/processors/{h9}/cards/{card}/cvts', {'deviceId': 'novastar-cvt10', 'pair': False})
    cvt = st['processors'][-1]['slots'][0]['card']['cvts'][0]['id']
    tac = s.cable(strands=12, connector='LC duplex', duplex=True)
    s.send('PUT', f'/api/processors/{h9}/cvts/{cvt}/fiber', {'bidi': True})
    s.link(h9, cvt, cable=tac)
    # an opticalCON reads the same at both ends and crosses inside
    for end in ('processor', 'breakout'):
        ph = phones(at(quad, end))
        assert strands_shown(ph, row(xds[0])) == ['1 Blue', '2 Orange'], end
        assert ('Crosses inside' in note(ph, xds[0])) == (end == 'breakout')
    # a BiDi link has one strand, so there is nothing to pick
    ph = phones(at(tac, 'breakout'))
    assert strands_shown(ph, row(cvt)) == ['1 Blue']
    ph.tap(f'{row(cvt)} .fp-more')
    ph.wait_for_selector('#fp-plan', state='visible')
    assert ph.inner_text('#fp-ask') == 'Is this strand bad?'
    assert ph.inner_text('#fp-why') == 'Both ends move from 1 Blue to 2 Orange.'
    ph.tap('#fp-go')
    assert settled(ph, lambda: show_strands(s, cvt), lambda v: v == [2]) == [2]


def test_a_scroll_never_checks_and_undo_takes_back_this_phones_own(show, phones):
    ph = phones(at(show.tac, 'breakout'), size=(360, 640))
    hold(ph, row(show.right[2]), ms=40, slide=220)
    ph.wait_for_timeout(300)
    assert ph.evaluate("() => window.scrollY") > 100
    # a finger that slid, rested and lifted: no check and no sheet
    hold(ph, row(show.right[3]), ms=700, slide=60)
    ph.wait_for_timeout(300)
    assert not ph.is_visible('#fp-shade')
    assert not any(link['patched']['breakout'] for link in show.links().values())
    ph.evaluate("() => window.scrollTo(0, 0)")
    # a thumb on a row that was done clears it, says so, and Undo mends it
    a, b = show.right[0], show.right[1]
    tap_row(ph, a)
    tap_row(ph, b)
    next_tap(ph)
    tap_row(ph, b)
    toast_says(ph, 'is no longer checked off')
    ph.tap('#fp-undo')
    wait_checked(ph, b)
    toast_says(ph, 'is checked off again')
    next_tap(ph)
    ph.tap('#fp-undo')
    wait_checked(ph, b, want=False)
    settled(ph, lambda: show.links()[(b, 'p1')]['patched'], lambda p: p == NONE)
    # another phone changed the last one since: left alone, and no more steps
    settled(ph, lambda: show.links()[(a, 'p1')]['patched']['breakout'], bool)
    show.patch(show.usr, a, 'breakout', on=False)
    wait_checked(ph, a, want=False)
    next_tap(ph)
    ph.tap('#fp-undo')
    toast_says(ph, 'changed on another device')
    assert ph.is_disabled('#fp-undo') and show.links()[(a, 'p1')]['patched'] == NONE


def test_fast_taps_land_in_the_order_they_were_made(show, phones):
    ph = phones(at(show.tac, 'breakout'))
    box = show.right[0]
    for times, want in ((3, True), (2, True), (3, False)):
        for _ in range(times):
            ph.evaluate("(sel) => document.querySelector(sel).click()", f'{row(box)} .fp-check')
        ph.wait_for_function("() => !window.fiberPhone.S.chains.size && !window.fiberPhone.S.pending.size")
        assert checked(ph, box) is want and show.links()[(box, 'p1')]['patched']['breakout'] is want


def test_a_quick_double_tap_is_one_tap(show, phones):
    ph = phones(at(show.tac, 'breakout'))
    state = "() => { const s = window.fiberPhone.S; return [s.sheet, s.undo.length, s.place && s.place.end]; }"
    a, b, c = show.right[0], show.right[1], show.right[2]
    assert ph.evaluate("() => window.fiberPhone.TAP") == {'ms': 500, 'px': 40}
    ph.evaluate("""() => { window.__taps = []; window.addEventListener('click', e => {
        if (e.detail) window.__taps.push([Math.round(e.clientX), Math.round(e.clientY)]); }, true); }""")
    # a plug, on its words and on its box: checked, and left checked
    for box, part in ((a, '.fp-name'), (b, '.fp-check')):
        double_tap(ph, f'{row(box)} {part}')
        got = ph.evaluate("() => window.__taps.splice(0)")
        assert len(got) == 2 and got[0] == got[1], 'both taps reached the page, at one spot'
        assert checked(ph, box)
    assert ph.evaluate(state) == [None, 2, 'breakout'] and not ph.is_visible('#ph-toast.show')
    settled(ph, lambda: show.links()[(b, 'p1')]['patched']['breakout'], bool)
    # tapped again after the half second, it clears
    tap_row(ph, b)
    assert not checked(ph, b)
    # two fast taps on two plugs both count, side by side or not
    x, y = spot(ph, f'{row(b)} .fp-name')
    next_tap(ph)
    ph.touchscreen.tap(x, y)
    tap_window(ph, 10000)
    ph.touchscreen.tap(*spot(ph, f'{row(c)} .fp-name'))
    assert checked(ph, b) and checked(ph, c)
    tap_window(ph, 500)
    next_tap(ph)
    foot, top = (ph.locator(row(box)).bounding_box() for box in (b, c))
    ph.touchscreen.tap(x, foot['y'] + foot['height'] - 6)
    tap_window(ph, 10000)
    ph.touchscreen.tap(x, top['y'] + 6)
    assert not checked(ph, b) and not checked(ph, c)
    tap_window(ph, 500)
    next_tap(ph)
    # no finger, no spot: a keyboard's press and a screen reader's count
    ph.focus(f'{row(c)} .fp-check')
    ph.keyboard.press('Enter')
    assert checked(ph, c)
    ph.evaluate("(s) => document.querySelector(s).click()", f'{row(c)} .fp-check')
    assert not checked(ph, c)
    # Undo takes back one step, the three dots leave their sheet up
    steps = ph.evaluate(state)[1]
    double_tap(ph, '#fp-undo')
    assert ph.evaluate(state)[1] == steps - 1 and checked(ph, c)
    double_tap(ph, f'{row(a)} .fp-more')
    assert ph.is_visible('#fp-shade') and ph.evaluate(state)[0] == 'bad'
    assert not ph.locator('#fp-picks [aria-checked="true"]').count()
    ph.tap('#fp-cancel')
    ph.wait_for_selector('#fp-shade', state='hidden')
    assert not ph._errors, ph._errors


def test_a_double_tap_never_reaches_what_came_up_under_the_finger(show, phones):
    ph = phones()
    none_checked = lambda: not ph.locator('.fp-check[aria-checked="true"]').count()  # noqa: E731
    # the page's own hit test: what of it is at a spot
    under = lambda x, y, sel: ph.evaluate("([x, y, s]) => !!document.elementFromPoint(x, y).closest(s)", [x, y, sel])  # noqa: E731

    # an end picked: its plugs come up under the finger
    x, y = double_tap(ph, f'[data-cable="{show.tac}"][data-end="breakout"]')
    ph.wait_for_selector(row(show.right[0]))
    assert under(x, y, '.fp-row') and none_checked() and not ph.is_visible('#fp-shade')
    # a held row at the top: the sheet comes up below it, and a quick tap as
    # the finger lifts, now on the shade, does not close it
    def held(box):
        r = ph.locator(f'{row(box)} .fp-info').bounding_box()
        tap_window(ph, 10000)
        hold(ph, f'{row(box)} .fp-info')
        ph.wait_for_selector('#fp-shade', state='visible')
        spot_ = r['x'] + 40, r['y'] + r['height'] / 2
        ph.touchscreen.tap(*spot_)
        assert ph.is_visible('#fp-shade') and not ph.locator('#fp-picks [aria-checked="true"]').count()
        tap_window(ph, 500)
        next_tap(ph)
        return spot_
    x, y = held(show.right[0])
    assert under(x, y, '#fp-shade') and not under(x, y, '.fp-sheet')
    pick = spot(ph, '#fp-picks [data-pick]')[1]
    ph.touchscreen.tap(x, y)
    ph.wait_for_selector('#fp-shade', state='hidden')
    # one held where the first strand comes up: it is not picked, and a tap
    # after the half second picks it
    low = ph.evaluate("""(pick) => { const mid = (n) => { const r = n.getBoundingClientRect(); return r.top + r.height / 2; };
        const node = [...document.querySelectorAll('.fp-row .fp-info')].find(n => mid(n) >= pick);
        window.scrollBy(0, mid(node) - pick);
        return node.closest('.fp-row').dataset.link.split(':')[0]; }""", pick)
    next_tap(ph)
    x, y = held(low)
    assert under(x, y, '#fp-picks [data-pick]')
    ph.touchscreen.tap(x, y)
    assert ph.locator('#fp-picks [aria-checked="true"]').count() == 1
    # Cancel, then Mark bad, which closes the sheet once the computer has
    # answered: the row under each is left alone
    ph.evaluate("() => window.scrollTo(0, 200)")
    x, y = double_tap(ph, '#fp-cancel')
    ph.wait_for_selector('#fp-shade', state='hidden')
    assert under(x, y, '.fp-row') and none_checked()
    ph.tap(f'{row(show.right[2])} .fp-more')
    ph.wait_for_selector('#fp-shade', state='visible')
    ph.tap('#fp-picks [data-pick] >> nth=0')
    x, y = spot(ph, '#fp-go')
    next_tap(ph)
    ph.touchscreen.tap(x, y)
    tap_window(ph, 10000)
    ph.wait_for_selector('#fp-shade', state='hidden')
    ph.touchscreen.tap(x, y)
    assert under(x, y, '.fp-row') and none_checked() and len(show.bad(show.tac)) == 1
    tap_window(ph, 500)
    next_tap(ph)
    ph.touchscreen.tap(x, y)
    assert not none_checked()
    # Back: one step back, and the fiber that comes up is not opened
    ph.evaluate("() => window.scrollTo(0, 0)")
    x, y = double_tap(ph, '#fp-back')
    ph.wait_for_selector('.fp-card', state='visible')
    assert ph.evaluate("() => window.fiberPhone.S.place") is None and '/fiber-phone' in ph.url
    # Menu, its colors and its Back, each once
    double_tap(ph, '#fp-menu-open')
    assert ph.is_visible('#fp-menu') and ph.get_attribute('html', 'data-theme') == 'dark'
    double_tap(ph, '#fp-theme')
    assert ph.get_attribute('html', 'data-theme') == 'light'
    double_tap(ph, '#fp-menu-close')
    assert not ph.is_visible('#fp-menu') and ph.is_visible('.fp-card')


def test_the_page_never_zooms(show, phones):
    ph = phones()
    cdp = ph.context.new_cdp_session(ph)
    limits = [p.strip() for p in ph.get_attribute('meta[name="viewport"]', 'content').split(',')]
    assert limits == ['width=device-width', 'initial-scale=1', 'minimum-scale=1', 'maximum-scale=1', 'user-scalable=no',
                      'viewport-fit=cover']
    actions = "() => [...new Set([...document.querySelectorAll('html, body, body *')].map(n => getComputedStyle(n).touchAction))]"
    scale = "() => window.visualViewport.scale"
    # the fibers, one end's plugs, the bad strand sheet
    assert ph.evaluate(actions) == ['pan-x pan-y'] and pinch(ph, cdp) == 1
    next_tap(ph)
    ph.tap(f'[data-cable="{show.tac}"][data-end="breakout"]')
    ph.wait_for_selector(row(show.right[0]))
    assert ph.evaluate(actions) == ['pan-x pan-y'] and pinch(ph, cdp) == 1
    double_tap(ph, '#fp-title')
    double_tap(ph, f'{row(show.right[0])} .fp-name')
    assert ph.evaluate(scale) == 1 and checked(ph, show.right[0])
    assert not any(checked(ph, box) for box in show.right[1:] + show.left)
    # what an iPhone sends for a pinch is stopped; one finger is not
    got = ph.evaluate("""() => {
        const fire = (e) => { row.dispatchEvent(e); return e.defaultPrevented; };
        const row = document.querySelector('.fp-row .fp-info');
        const touch = (id) => new Touch({identifier: id, target: row, clientX: 100 + 40 * id, clientY: 300});
        const move = (n) => new TouchEvent('touchmove', {bubbles: true, cancelable: true,
            touches: Array.from({length: n}, (_, i) => touch(i)), changedTouches: [touch(0)]});
        return [...['gesturestart', 'gesturechange', 'gestureend'].map(n => fire(new Event(n, {bubbles: true, cancelable: true}))),
            fire(move(2)), fire(move(1))];
    }""")
    assert got == [True, True, True, True, False], got
    swipe(cdp, 120, 700, 300)
    assert settled(ph, lambda: ph.evaluate("() => window.scrollY"), lambda v: v > 150) > 150
    ph.wait_for_timeout(600)
    hold(ph, f'{row(show.right[3])} .fp-info')
    ph.wait_for_selector('#fp-shade', state='visible')
    assert pinch(ph, cdp) == 1 and ph.is_visible('#fp-shade')


def test_a_reload_comes_back_to_the_same_place(show, phones):
    ph = phones()
    ph.tap(f'[data-cable="{show.tac}"][data-end="processor"]')
    ph.wait_for_selector(row(show.left[3]))
    tap_row(ph, show.right[0])
    settled(ph, lambda: show.links()[(show.right[0], 'p1')]['patched']['processor'], bool)
    ph.evaluate("() => window.scrollTo(0, 300)")
    ph.tap(f'{row(show.left[0])} .fp-more')
    ph.wait_for_selector('#fp-shade', state='visible')
    ph.reload(wait_until='domcontentloaded')
    ready(ph)
    assert ph.inner_text('#fp-title') == 'TAC A · Processor end' and ph.inner_text('#fp-sub') == '1 of 8 patched'
    assert not ph.is_visible('#fp-shade') and checked(ph, show.right[0])
    assert settled(ph, lambda: ph.evaluate("() => Math.round(window.scrollY)"), lambda y: y > 200) > 200
    # the sheet is a step of the phone's history: its back gesture closes it
    ph.tap(f'{row(show.left[0])} .fp-more')
    ph.wait_for_selector('#fp-shade', state='visible')
    ph.go_back()
    ph.wait_for_selector('#fp-shade', state='hidden')
    assert ph.inner_text('#fp-title') == 'TAC A · Processor end'
    # closed and opened again in one breath, it is still one step
    ph.tap(f'{row(show.left[0])} .fp-more')
    ph.evaluate("""(sel) => { document.getElementById('fp-cancel').click(); document.querySelector(sel).click(); }""",
                f'{row(show.left[1])} .fp-more')
    ph.wait_for_selector('#fp-shade', state='visible')
    ph.tap('#fp-cancel')
    ph.wait_for_selector('#fp-shade', state='hidden')
    assert ph.inner_text('#fp-title') == 'TAC A · Processor end'


def test_a_phone_that_slept_catches_up(show, phones):
    ph = phones(at(show.tac, 'breakout'))
    box = show.right[0]
    ph.evaluate("() => window.fiberPhone.socket().disconnect()")
    ph.wait_for_selector('#fp-message', state='visible')
    assert 'Not connected to the computer' in ph.inner_text('#fp-message')
    # the list stays up to read from, and a tap says why it waits
    assert ph.is_visible(row(box))
    tap_row(ph, box)
    toast_says(ph, 'Not connected')
    assert not checked(ph, box)
    show.patch(show.usr, box, 'processor')
    show.patch(show.usr, show.right[1], 'breakout')
    # looked at again
    ph.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")
    wait_checked(ph, show.right[1])
    ph.wait_for_selector(f'{row(box)} .fp-note.on')
    ph.wait_for_selector('#fp-message', state='hidden')
    # a request that does not get there puts the tap back and says so
    ph.route('**/patched?**', lambda route: route.abort())
    next_tap(ph)
    tap_row(ph, box)
    toast_says(ph, 'did not reach the computer')
    wait_checked(ph, box, want=False)
    assert ph.is_disabled('#fp-undo')
    ph.unroute('**/patched?**')
    next_tap(ph)
    tap_row(ph, box)
    wait_checked(ph, box)
    settled(ph, lambda: show.links()[(box, 'p1')]['patched']['breakout'], bool)
    # live again
    show.patch(show.usr, show.right[2], 'breakout')
    wait_checked(ph, show.right[2])


def test_a_stale_tap_never_checks_the_strands_a_plug_moved_to(show, phones):
    """The plug moved while this phone's tap was on its way."""
    ph = phones(at(show.tac, 'breakout'))
    box = show.right[0]

    def moved_first(route):
        show.send('PUT', f'/api/fiber-cables/{show.tac}/strands/1', {'bad': True})
        route.continue_()
    ph.route('**/patched?**', moved_first, times=1)
    tap_row(ph, box)
    toast_says(ph, 'moved to')
    assert settled(ph, lambda: strands_shown(ph, row(box)), lambda v: v[0].startswith('18')) == ['18 White/Black', '17 Slate/Black']
    wait_checked(ph, box, want=False)
    assert show.links()[(box, 'p1')]['patched'] == NONE and ph.is_disabled('#fp-undo')


def test_a_cable_deleted_while_open_goes_back_to_the_fibers(show, phones):
    other = show.cable(strands=12, connector='ST')
    show.link(show.usl, show.left[3], cable=other)
    ph = phones(at(other, 'breakout'))
    ph.tap(f'{row(show.left[3])} .fp-more')
    ph.wait_for_selector('#fp-shade', state='visible')
    show.link(show.usl, show.left[3], cable=None)
    ph.wait_for_selector('.fp-card', state='visible')
    toast_says(ph, 'TAC B is no longer used in this show.')
    assert not ph.is_visible('#fp-shade') and ph.locator('.fp-card').count() == 1
    assert '?' not in ph.url
    # one box taken off the fiber that is open: its row goes, the place stays
    ph = phones(at(show.tac, 'breakout'))
    ph.tap(f'{row(show.right[2])} .fp-more')
    ph.wait_for_selector('#fp-shade', state='visible')
    show.link(show.usr, show.right[2], cable=None)
    ph.wait_for_selector(row(show.right[2]), state='detached')
    toast_says(ph, 'That plug is no longer on this fiber.')
    assert not ph.is_visible('#fp-shade') and ph.inner_text('#fp-title') == 'TAC A · Breakout end'


def test_another_show_and_no_show(show, phones, e2e_server, monkeypatch):
    ph = phones(at(show.tac, 'breakout'))
    tap_row(ph, show.right[0])
    settled(ph, lambda: show.links()[(show.right[0], 'p1')]['patched']['breakout'], bool)
    # the same show put in place again (opened after the app was started again)
    saved = show.send('GET', '/api/project')
    show.send('PUT', '/api/project?reason=open', saved)
    settled(ph, lambda: ph.is_disabled('#fp-undo'), bool)
    assert ph.inner_text('#fp-title') == 'TAC A · Breakout end'
    # another one, with a fiber of the same name
    show.send('PUT', '/api/project?reason=open', dict(saved, name='Other test'))
    ph.wait_for_selector('.fp-card', state='visible')
    toast_says(ph, 'The computer opened another show.')
    # one with no fiber in it, then none at all
    import routes_project
    monkeypatch.setattr(routes_project, 'launch_settled', lambda: True)
    show.send('POST', '/api/project/new?reason=new')
    ph.wait_for_function("() => document.getElementById('fp-message').textContent.startsWith('No fiber to patch yet.')")
    monkeypatch.setattr(routes_project, 'launch_settled', lambda: False)
    app_module.current_project['is_pristine'] = True
    ph.evaluate("() => window.fiberPhone.load()")
    ph.wait_for_function("() => document.getElementById('fp-message').textContent.startsWith('No show is open')")
    assert not ph.is_visible('#fp-pick') and not ph.is_visible('#fp-list')
    app_module.current_project['is_pristine'] = False


def test_a_guide_on_the_computer_holds_the_page(show, phones):
    ph = phones(at(show.tac, 'breakout'))
    app_module.socketio.emit('guide_state', {'page': 'other'})
    ph.wait_for_function("() => document.getElementById('fp-message').textContent.startsWith('A guide is running')")
    assert not ph.is_visible(row(show.right[0]))
    app_module.socketio.emit('guide_state', {'page': None})
    ph.wait_for_selector(row(show.right[0]), state='visible')


def test_typed_names_are_text_never_markup(e2e_server, phones):
    s = Show(e2e_server)
    evil = '<img src=x onerror="window.hit=1"><b>x</b>'
    pid, xds = s.sx40(evil, backup=evil, boxes=(evil,))
    tac = s.cable(strands=12, connector=evil, name=evil)
    s.send('PUT', f'/api/fiber-cables/{tac}', {'strandName': {'strand': 1, 'name': evil}})
    s.link(pid, xds[0], cable=tac)
    for end in ('processor', 'breakout'):
        ph = phones()
        assert ph.inner_text('.fp-card h2') == evil
        ph.tap(f'[data-end="{end}"]')
        ph.wait_for_selector(row(xds[0]))
        assert evil in ph.inner_text(f'{row(xds[0])} .fp-name')
        ph.tap(f'{row(xds[0])} .fp-more')
        ph.wait_for_selector('#fp-shade', state='visible')
        ph.tap('[data-pick="1"]')
        assert evil in ph.inner_text('#fp-go')
        assert ph.evaluate("() => [document.querySelectorAll('img, b').length, window.hit || 0]") == [0, 0]
        fits(ph)
        ph.tap('#fp-cancel')


@pytest.mark.parametrize('size', [(360, 640), (390, 844), (640, 360), (844, 390), (768, 1024), (1024, 768)],
                         ids=lambda s: f'{s[0]}x{s[1]}')
def test_it_fits(show, phones, size):
    show.send('PUT', f'/api/fiber-cables/{show.tac}', {'subunits': True, 'name': 'Stage right to front of house long TAC'})
    show.send('PUT', f'/api/fiber-cables/{show.tac}/strands/13', {'bad': True})
    ph = phones(size=size)
    fits(ph)
    ph.tap(f'[data-cable="{show.tac}"][data-end="breakout"]')
    ph.wait_for_selector(row(show.right[0]))
    fits(ph)
    b = ph.locator(f'{row(show.right[0])} .fp-check').bounding_box()
    assert b['width'] >= 48 and b['height'] >= 48
    ph.tap(f'{row(show.right[0])} .fp-more')
    ph.wait_for_selector('#fp-shade', state='visible')
    ph.tap('[data-pick="1"]')
    fits(ph)
    # the red button and Cancel are on the screen with the choice made
    for sel in ('#fp-go', '#fp-cancel', '#fp-why'):
        b = ph.locator(sel).bounding_box()
        assert b['y'] >= 0 and b['y'] + b['height'] <= size[1] + 1, (sel, b)
    ph.tap('#fp-cancel')
    ph.wait_for_selector('#fp-shade', state='hidden')
    # the top bar stays while the list scrolls under it
    ph.evaluate("() => window.scrollTo(0, document.body.scrollHeight)")
    assert ph.locator('#fp-undo').bounding_box()['y'] >= 0


def test_the_menu_and_the_theme(show, phones):
    ph = phones()
    assert ph.get_attribute('html', 'data-theme') == 'dark'
    ph.tap('#fp-menu-open')
    ph.wait_for_selector('#fp-menu', state='visible')
    fits(ph)
    ph.tap('#fp-theme')
    assert ph.get_attribute('html', 'data-theme') == 'light' and ph.inner_text('#fp-theme-name') == 'Dark mode'
    ph.tap('#fp-menu-close')
    ph.wait_for_selector('#fp-menu', state='hidden')
    ph.reload(wait_until='domcontentloaded')
    ready(ph)
    assert ph.get_attribute('html', 'data-theme') == 'light'


# ── on the computer ───────────────────────────────────────────────────────

def test_the_guide_step_opens_the_code(computer):
    """The Data guide's step is What's New's too, for 1.8.0."""
    assert 'fiberPhone' in computer.evaluate("() => window.QuickStart.newSteps('1.7.4', '1.8.0')")
    assert computer.evaluate("""() => { const q = window.QuickStart;
        return q.tours().data.some(s => s === q.steps().fiberPhone); }""")


def _svg_matrix(svg):
    n = int(re.search(r'viewBox="0 0 (\d+) \d+"', svg).group(1))
    dark = {(int(x), int(y)) for x, y in re.findall(r'M(\d+),(\d+)h1v1h-1z', svg)}
    return [[1 if (x + 4, y + 4) in dark else 0 for x in range(n - 8)] for y in range(n - 8)]


OPEN_SHEET_JS = """(boxId) => {
    if (!document.querySelector(`[data-lrd-cable-sheet="cvt:${boxId}"]`)) {
        const btn = document.querySelector(`[data-lrd-field="data-cable-sheet-${boxId}"]`);
        btn.scrollIntoView();
        btn.click();
    }
}"""


def test_patch_on_a_phone_shows_a_code_for_the_boxes_fiber(show, computer, monkeypatch):
    import routes_idm_phone as rp
    monkeypatch.setattr(rp, '_lan_addresses', lambda: ['192.168.1.20'])
    monkeypatch.setattr(app_module, 'BOUND_HOST', '0.0.0.0', raising=False)
    port = show.base.rsplit(':', 1)[1]
    box = show.right[0]
    computer.evaluate(OPEN_SHEET_JS, box)
    computer.click(f'[data-lrd-field="fiber-phone-{box}"]')
    computer.wait_for_selector('#idm-phone-qr svg', state='visible')
    assert computer.inner_text('#idm-phone-title') == 'Patch on a phone'
    url = f'http://192.168.1.20:{port}/fiber-phone?cable={show.tac}'
    assert computer.inner_text('#idm-phone-url') == url
    assert qr_reader.read(_svg_matrix(computer.inner_html('#idm-phone-qr')))['text'] == url
    assert not computer.is_visible('#idm-phone-target')
    centered = computer.evaluate("""() => { const c = document.querySelector('#idm-phone-modal .modal-content').getBoundingClientRect();
        return [(c.left + c.width / 2) - innerWidth / 2, (c.top + c.height / 2) - innerHeight / 2]; }""")
    assert max(map(abs, centered)) <= 1, centered
    computer.keyboard.press('Escape')
    assert not computer.is_visible('#idm-phone-modal')
    # on two fibers: the dialog asks which, the box's own order
    other = show.cable(strands=12, name='MTP & <b>co</b>')
    settled(computer, lambda: computer.evaluate("(id) => !!window.app.getFiberCable(id)", other), bool)
    computer.evaluate("(ids) => window.app.openFiberPhoneDialog(ids)", [show.tac, other])
    computer.wait_for_selector('#idm-phone-target', state='visible')
    assert computer.evaluate("() => [...document.getElementById('idm-phone-target').options].map(o => o.textContent)") \
        == ['TAC A', 'MTP & <b>co</b>']
    computer.select_option('#idm-phone-target', index=1)
    assert computer.inner_text('#idm-phone-url').endswith(f'/fiber-phone?cable={other}')
    computer.click('#idm-phone-close')
    # the IDM Locator's dialog afterwards is its own again
    computer.evaluate("() => window.app.openIdmPhoneDialog()")
    computer.wait_for_function("() => document.getElementById('idm-phone-url').textContent.endsWith('/idm-phone')")
    assert computer.inner_text('#idm-phone-title') == 'Use a phone' and not computer.is_visible('#idm-phone-target')
    computer.click('#idm-phone-close')
    # a box on no fiber has nothing to patch, so no button
    show.link(show.usl, show.left[3], cable=None)
    settled(computer, lambda: on_computer(computer, show.left[3]), lambda link: link is None)
    computer.evaluate(OPEN_SHEET_JS, show.left[3])
    computer.wait_for_selector(f'[data-lrd-fiber-row="{show.left[3]}"]')
    assert computer.locator(f'[data-lrd-field="fiber-phone-{show.left[3]}"]').count() == 0


def test_the_names_and_swatches_are_the_papers(e2e_server, pw_browser):
    """The server words each plug for the phone; the binder's Fiber
    connections table and the app's own swatches are what it is held to."""
    s = Show(e2e_server)
    pid, xds = s.sx40('S1', backup='Spare', boxes=('USR A',))
    tac = s.cable(strands=48, connector='LC duplex', duplex=True)
    for key in ('p1', 'b1'):
        s.link(pid, xds[0], key, cable=tac)
    s.link(pid, xds[1], cable=tac)
    h9 = s.send('POST', '/api/processors', {'deviceId': 'novastar-h9', 'name': ''})['processors'][-1]['id']
    for slot in (0, 2):
        st = s.send('PUT', f'/api/processors/{h9}/slots/{slot}', {'deviceId': 'novastar-card-h-4xfiber'})
        card = next(x for x in st['processors'][-1]['slots'] if x['index'] == slot)['card']['id']
        if slot:
            s.send('PUT', f'/api/processors/{h9}/cards/{card}', {'name': 'SR'})
        for device in ('novastar-cvt10', 'novastar-cvt4k-s'):
            st = s.send('POST', f'/api/processors/{h9}/cards/{card}/cvts', {'deviceId': device, 'pair': False})
            cvt = next(x for x in st['processors'][-1]['slots'] if x['index'] == slot)['card']['cvts'][-1]
            s.link(h9, cvt['id'], cable=tac)
    sq = s.send('POST', '/api/processors', {'deviceId': 'brompton-sq200', 'name': 'SQ'})['processors'][-1]['id']
    st = s.send('PUT', f'/api/processors/{sq}/slots/1', {'deviceId': 'brompton-card-qd-s'})
    qd = st['processors'][-1]['slots'][1]['card']['id']
    s.send('PUT', f'/api/processors/{sq}/cards/{qd}/fiber-links/p1', {'cable': tac})
    rows = s.send('GET', '/api/fiber-phone/cables')['cables'][0]['rows']
    mine = {r['id']: [r['unit'], r['output'], f"{r['input']} on {r['title']}"] for r in rows}
    context = pw_browser.new_context()
    try:
        pg = context.new_page()
        open_app(pg, e2e_server)
        # the page reads the processor tree with its own request after the
        # load (app-processors refreshProcessors), which open_app does not
        # wait for: read the paper once all three processors are in
        pg.wait_for_function("() => (window.app._processorsResolved || []).length === 3")
        paper = pg.evaluate("""() => {
            const app = window.app, out = {};
            app._bBoxPrints = () => true;   // no screens in this show, and nothing is off paper
            (app._processorsResolved || []).forEach(proc => {
                const bu = proc.backupUnit && proc.backupUnit.name, title = app._bProcessorTitle(proc);
                app._bFiberConnectionRows(proc, title).filter(r => r.link && r.link.cable).forEach(r => {
                    let unit = title, output = r.cells[0];
                    if (bu) { unit = output.split(' · ')[0]; output = output.slice(unit.length + 3); }
                    out[`${r.link.box.id}:${r.link.key}`] = [unit, output, r.cells[3]];
                });
            });
            delete app._bBoxPrints;
            return out;
        }""")
        assert len(mine) == 8 and mine == paper, (mine, paper)
        import routes_fiber_phone as fp
        kinds = [{}, {'subunits': True}]
        want = [[(lambda p: {'base': p['base'], 'tracer': p['tracer']})(
            fp.strand_parts(n, dict({'kind': 'tac', 'strands': 48}, **k))) for n in range(1, 49)] for k in kinds]
        got = pg.evaluate("""(kinds) => kinds.map(k => Array.from({length: 48}, (_, i) =>
            window.app.fiberStrandSwatch(i + 1, {kind: 'tac', strands: 48, ...k})))""", kinds)
        assert got == want
        # lengths, as the sheets print them
        for unit in ('ft', 'm'):
            lengths = [1000, 98.43, 12.04, 30.48, 0.5, 7]
            assert pg.evaluate("([l, u]) => l.map(n => window.app.cableLengthText(n, u))", [lengths, unit]) \
                == [fp.length_text(n, unit) for n in lengths]
    finally:
        context.close()


# ── pictures for the record ───────────────────────────────────────────────

SHOTS = os.environ.get('LRD_FIBER_PHONE_SHOTS')


@pytest.mark.skipif(not SHOTS, reason='set LRD_FIBER_PHONE_SHOTS to a folder to save the screenshots')
def test_screenshots(show, phones, computer, monkeypatch):
    import routes_idm_phone as rp
    monkeypatch.setattr(rp, '_lan_addresses', lambda: ['192.168.1.20', '10.0.0.7'])
    monkeypatch.setattr(app_module, 'BOUND_HOST', '0.0.0.0', raising=False)
    show.patch(show.usr, show.right[0], 'breakout')
    show.patch(show.usr, show.right[2], 'breakout')
    for pid, boxes in ((show.usr, show.right), (show.usl, show.left[1:3])):
        for box in boxes:
            show.patch(pid, box, 'processor')
    for name, strands in (('S2', 12), ('S3', 12)):
        pid, xds = show.sx40(name, boxes=('CTR A', 'CTR B', 'CTR C', 'CTR D'))
        cable = show.cable(strands=strands, connector='LC duplex', duplex=True, ft=1000)
        for xd in xds:
            show.link(pid, xd, cable=cable)
            if name == 'S2':
                for end in BOTH:
                    show.patch(pid, xd, end)
    show.send('PUT', f'/api/fiber-cables/{show.tac}/strands/21', {'bad': True})

    def shot(ph, name):
        ph.wait_for_timeout(350)
        ph.screenshot(path=os.path.join(SHOTS, name + '.png'))
    for size in ((390, 844), (360, 640), (844, 390), (820, 1180)):
        for theme in ('dark', 'light'):
            if theme == 'light' and size[0] > 390:
                continue
            tag = f'{theme}-{size[0]}x{size[1]}'
            ph = phones(size=size)
            if theme == 'light':
                ph.evaluate("() => localStorage.setItem('lrdIdmPhoneTheme', 'light')")
                ph.reload()
                ready(ph)
            shot(ph, f'1-pick-{tag}')
            ph.tap(f'[data-cable="{show.tac}"][data-end="breakout"]')
            ph.wait_for_selector(row(show.right[0]))
            shot(ph, f'2-breakout-{tag}')
            ph.tap(f'{row(show.right[1])} .fp-more')
            ph.tap('[data-pick="3"]')
            shot(ph, f'3-bad-{tag}')
            ph.tap('#fp-cancel')
            ph.wait_for_selector('#fp-shade', state='hidden')
            ph.evaluate("() => window.scrollTo(0, document.body.scrollHeight)")
            shot(ph, f'4-bad-list-{tag}')
            ph.tap('#fp-back')
            ph.tap(f'[data-cable="{show.tac}"][data-end="processor"]')
            ph.wait_for_selector(row(show.right[0]))
            shot(ph, f'5-processor-{tag}')
            ph.tap('#fp-back')
            ph.tap('#fp-menu-open')
            shot(ph, f'6-menu-{tag}')
    ph = phones(f'?cable={show.tac}')
    shot(ph, '7-from-the-code-dark-390x844')
    computer.evaluate(OPEN_SHEET_JS, show.right[0])
    button = computer.locator(f'[data-lrd-field="fiber-phone-{show.right[0]}"]')
    button.scroll_into_view_if_needed()
    computer.locator(f'[data-lrd-cable-sheet="cvt:{show.right[0]}"]').screenshot(path=os.path.join(SHOTS, '8-computer-button.png'))
    button.click()
    computer.wait_for_selector('#idm-phone-qr svg', state='visible')
    shot(computer, '9-computer-code')

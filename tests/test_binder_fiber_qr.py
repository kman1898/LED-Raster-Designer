"""The QR codes on the binder's Fiber sheets (app-fiber-codes.js; owner,
2026-12-22), from the export dialog to the phone.

* On paper: one code per fiber cable, under that cable's own bubble, each
  read back here off the filled shapes the PDF gets and naming its cable, its
  show and the address printed under it. Never under 20 mm, dark on white,
  its white margin clear, nothing cut, touching or off the sheet, and the
  type of the drawing the size it is without codes, at letter and tabloid,
  on both palettes. A cable drawn on the run sheets has its code on its
  strand map. A Cat cable and a Cat snake have none. Off, every page is the
  one it always was.
* The dialog: off until checked, only with Fiber on and in a show that uses
  fiber; the address filled in with this computer's and typed over; one that
  is no address, or that no phone reaches, refused beside the box with the
  dialog still up. Saved with the show, and a show without it unchanged.
* The show's code: made once, kept through undo, a rename, a save and a
  restart; another show's is another.
* The phone: the short address opens the cable; paper from another show, or
  for a fiber that is gone, says so over this show's list.

Run:
    <venv python> scripts/run_tests.py --files tests/test_binder_fiber_qr.py
"""
import base64
import io
import json
import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import app as app_module  # noqa: E402
import qr_reader  # noqa: E402
import routes_idm_phone as rp  # noqa: E402
from test_binder_fiber_drawings import (  # noqa: E402, F401
    APPROVED, BIG, FULL, LONG, PAGES_JS, TOUCH_JS, _guard, _layout, _opts, _show, _tac, page)
from test_binder_fiber_pull import MOCK  # noqa: E402
from test_binder_remembers import STUB_JS, _confirm  # noqa: E402
from test_binder_sheet_bounds import BOUNDS_JS, TOL, _offenders  # noqa: E402
from test_fiber_phone import phones, ready, show  # noqa: E402, F401

IP = '192.168.1.20'
CODE = 'k3x9q'
# 20 mm at the page's 200 px to the inch
LEAST = 20 / 25.4 * 200
# Pictures of the sheets, the dialog and the phone, for looking at.
SHOTS = os.environ.get('LRD_FIBER_QR_SHOTS')

# One link on each of eight cables: the bubbles with the least room there is.
TINY = {
    'procs': [{'name': f'RACK {i + 1}'} for i in range(2)],
    'cables': [_tac(4) for _ in range(8)],
    'links': [[p, b, 'p1', p * 4 + b] for p in range(2) for b in range(4)],
}


def _coded(**kw):
    return _opts(**{'fiberCodes': True, 'fiberCodeIp': IP, **kw})


def _on(pg, spec, build=_show):
    ids = build(pg, spec)
    pg.evaluate("(code) => { window.app.project.showCode = code; }", CODE)
    return ids


def _pages(pg, opts):
    return pg.evaluate(PAGES_JS, opts)


def _codes(ops):
    """Every QR code of a page, off its filled shapes: {text, side, x, y,
    total} in page px. A code is a white square with black in it."""
    out = []
    rects = [o for o in ops if o['op'] == 'rect']
    for i, sq in enumerate(rects):
        if sq.get('fill') != '#ffffff' or abs(sq['w'] - sq['h']) > 0.01 or sq['w'] < 100:
            continue
        dark = []
        for r in rects[i + 1:]:
            if r.get('fill') != '#000000':
                break
            dark.append(r)
        if not dark:
            continue
        mod = min(min(r['w'], r['h']) for r in dark)
        n = round(sq['w'] / mod) - 8
        assert abs(sq['w'] / mod - (n + 8)) < 0.05, (sq, mod)
        grid = [[0] * n for _ in range(n)]
        for r in dark:
            c0, r0 = (r['x'] - sq['x']) / mod - 4, (r['y'] - sq['y']) / mod - 4
            cw, rh = r['w'] / mod, r['h'] / mod
            for v in (c0, r0, cw, rh):
                assert abs(v - round(v)) < 0.05, (r, mod)
            for y in range(round(r0), round(r0 + rh)):
                for x in range(round(c0), round(c0 + cw)):
                    assert 0 <= x < n and 0 <= y < n, 'black in the white margin'
                    grid[y][x] = 1
        out.append({'text': qr_reader.read(grid)['text'], 'side': n * mod, 'total': sq['w'],
                    'x': sq['x'], 'y': sq['y']})
    return out


def _over(ops, code):
    """What else is printed on the code's square, white margin and all."""
    x0, y0 = code['x'], code['y']
    x1, y1 = x0 + code['total'], y0 + code['total']
    hits = []
    for o in ops:
        if o['op'] == 'line':
            pts = o['points']
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                if any(x0 < ax + (bx - ax) * k / 20 < x1 and y0 < ay + (by - ay) * k / 20 < y1 for k in range(21)):
                    hits.append(('line', pts[0], pts[-1]))
                    break
        elif o['op'] == 'text' and not o.get('rotate'):
            w = len(str(o['text'])) * o['size'] * 0.45
            x = o['x'] - (w / 2 if o['align'] == 'center' else w if o['align'] == 'right' else 0)
            if x < x1 and x + w > x0 and o['y'] > y0 and o['y'] - o['size'] * 0.7 < y1:
                hits.append(('text', o['text']))
    return hits


def _address(pg, cable, code=CODE):
    port = pg.evaluate("() => window.location.port")
    return f'http://{IP}:{port}/f/{code}/{cable}'


# ── on paper ─────────────────────────────────────────────────────────────

def test_each_cable_has_its_own_code_beside_its_name(page):
    """One cable on the first drawing, two on the second: each code reads as
    its own cable's address, stands under that cable's name and no other's,
    and has the address under it in type."""
    pg = page
    tac_a, tac_b, tac_c = _on(pg, APPROVED)['cables']
    pages = _pages(pg, _coded())
    assert [p['title'] for p in pages[:2]] == ['Fiber · TAC A', 'Fiber · TAC B, TAC C']
    got = [_codes(p['ops']) for p in pages]
    assert [[c['text'] for c in g] for g in got] == [
        [_address(pg, tac_a)], [_address(pg, tac_b), _address(pg, tac_c)], [], []]
    for p, codes, names in zip(pages, got, (['TAC A'], ['TAC B', 'TAC C'])):
        assert [c['url'] for c in p['fiber']['codes']] == [c['text'] for c in codes]
        for code, name in zip(codes, names):
            above = [o for o in p['ops'] if o['op'] == 'text' and o['y'] <= code['y']
                     and code['x'] < o['x'] < code['x'] + code['total'] and o['align'] == 'center']
            words = [o['text'] for o in sorted(above, key=lambda o: o['y'])]
            assert [w for w in words if w.startswith('TAC ') and '·' not in w][-1] == name, words
        for code in codes:
            under = sorted((o for o in p['ops'] if o['op'] == 'text' and o['align'] == 'center'
                            and abs(o['x'] - code['x'] - code['total'] / 2) < 1
                            and 0 < o['y'] - code['y'] - code['total'] < 60), key=lambda o: o['y'])
            assert ''.join(o['text'] for o in under[:2]) == code['text'], [o['text'] for o in under]
        assert "Scan a cable's code with a phone to check off its patch." in p['bubble']['note']
    assert pg.errors == []


@pytest.mark.parametrize('name,spec', [('approved', APPROVED), ('full', FULL), ('big', BIG),
                                       ('tiny', TINY), ('long', LONG)])
def test_a_code_scans_and_covers_nothing(page, name, spec):
    """Every fiber cable coded at every size of sheet, in color and for a
    printer: 20 mm or more, nothing on its white margin, no word cut or
    touched, nothing off the sheet, and the drawing's type as large as it
    is with no codes."""
    pg = page
    ids = _on(pg, spec)
    fibers = set(ids['cables'])
    for kw in ({}, {'titleBlock': True}, {'sheet': 'tabloid'}, {'sheet': 'tabloid', 'titleBlock': True},
               {'palette': 'printer', 'titleBlock': True}):
        pages, plain = _pages(pg, _coded(**kw)), _pages(pg, _opts(**kw))
        seen = set()
        for p in pages:
            codes = _codes(p['ops'])
            assert len(codes) == len(p['fiber'].get('codes', [])), (kw, p['title'])
            for c in codes:
                assert c['side'] >= LEAST, (kw, p['title'], c)
                assert not _over(p['ops'], c), (kw, p['title'], c, _over(p['ops'], c)[:4])
                seen.add(c['text'].rsplit('/', 1)[1])
        assert seen == fibers, kw
        scale = lambda ps: {p['scale'] for p in ps if p['fiber']['page'] == 'drawing'}
        assert min(scale(pages)) >= min(scale(plain)) * 0.97, (kw, scale(pages), scale(plain))
        off = _offenders([p for p in pg.evaluate(BOUNDS_JS, [_coded(**kw), TOL]) if p['kind'] == 'fiber'])
        assert not off, (kw, off)
        touching = pg.evaluate(TOUCH_JS, _coded(**kw))
        assert not touching, (kw, touching[:6])
        cut = [t for p in pages for t in p['texts'] if '…' in t]
        assert not cut or cut == [t for p in plain for t in p['texts'] if '…' in t], (kw, cut)
    assert pg.errors == []


def test_a_joined_cable_has_its_code_on_its_strand_map(page):
    """Cables a barrel joins have no drawing of their own: their code is at
    the foot of their strand map, under their name. No cable has two."""
    pg = page
    truss, c, h, tac = _on(pg, MOCK, _layout)['cables']
    for kw in ({}, {'titleBlock': True}, {'sheet': 'tabloid'}):
        pages = _pages(pg, _coded(**kw))
        where = [(p['fiber']['page'], x['text'].rsplit('/', 1)[1]) for p in pages for x in _codes(p['ops'])]
        assert sorted(where) == sorted([('drawing', tac)] + [('strands', i) for i in (truss, c, h)]), (kw, where)
        for p in pages:
            for x in _codes(p['ops']):
                assert x['side'] >= LEAST and not _over(p['ops'], x), (p['title'], _over(p['ops'], x)[:4])
        off = _offenders([p for p in pg.evaluate(BOUNDS_JS, [_coded(**kw), TOL]) if p['kind'] == 'fiber'])
        assert not off, (kw, off)
        assert not pg.evaluate(TOUCH_JS, _coded(**kw)), kw


def test_no_code_for_a_cat_snake_or_a_cat_cable(page):
    pg = page
    spec = {'procs': [{'name': 'RACK 1'}], 'cables': [_tac(12), {'kind': 'cat-snake', 'strands': 4, 'copper': 'Cat6A'}],
            'links': [[0, 0, 'p1', 0], [0, 1, 'p1', 1], [0, 2, 'p1', {'copper': 'Cat6A', 'ft': 120}]]}
    tac, snake = _on(pg, spec)['cables']
    sheets = pg.evaluate("""(opts) => window.app.planBinder(opts).map((p, i) => ({kind: p.kind,
        ops: window.app.renderBinderPage(opts, i).record.ops}))""", _coded())
    assert snake != tac and len({s['kind'] for s in sheets}) > 1, {s['kind'] for s in sheets}
    assert [c['text'] for s in sheets for c in _codes(s['ops'])] == [_address(pg, tac)]


def test_off_every_page_is_as_it_was(page):
    """Not asked for, asked for with Fiber off, or an older set of choices
    with no such option: the same pages to the last mark, and no new word in
    what a page says of itself."""
    pg = page
    all_js = """(opts) => window.app.planBinder(opts).map((p, i) => JSON.stringify([p.title, p.scale, p.fiber || null,
        window.app.renderBinderPage(opts, i).record.ops]))"""
    for spec, build in ((APPROVED, _show), (BIG, _show), (MOCK, _layout)):
        _on(pg, spec, build)
        plain = pg.evaluate(all_js, _opts(titleBlock=True))
        assert pg.evaluate(all_js, _coded(titleBlock=True, fiberCodes=False)) == plain
        assert not any('codes' in p for p in plain)
        assert pg.evaluate(all_js, _coded(fiber=False)) == pg.evaluate(all_js, _opts(fiber=False))


# ── the dialog ───────────────────────────────────────────────────────────

DIALOG = """() => { const $ = (id) => document.getElementById(id), seen = (e) => !!e && e.offsetParent !== null;
    return { row: seen($('export-binder-codes-row')), on: $('export-binder-fiberCodes').checked,
             can: !$('export-binder-fiberCodes').disabled, box: seen($('export-binder-fiberCodeIp')),
             ip: $('export-binder-fiberCodeIp').value, note: $('export-binder-codes-note').firstChild
                 ? $('export-binder-codes-note').firstChild.textContent : '',
             bad: $('export-binder-codes-note').classList.contains('bad'),
             use: [...document.querySelectorAll('.binder-codes-use')].map(b => b.textContent),
             up: getComputedStyle($('export-modal')).display !== 'none' }; }"""


@pytest.fixture()
def lan(monkeypatch):
    def set_to(*ips, host='0.0.0.0'):
        monkeypatch.setattr(rp, '_lan_addresses', lambda: list(ips))
        monkeypatch.setattr(app_module, 'BOUND_HOST', host, raising=False)
    set_to(IP)
    return set_to


def _open(pg):
    pg.evaluate("() => { try { localStorage.removeItem('lrdIdmPhoneAddress'); } catch (_) {} window.app.openExportModal('binder'); }")
    pg.wait_for_timeout(200)
    return pg.evaluate(DIALOG)


def _check(pg):
    pg.locator('#export-binder-fiberCodes').click()
    pg.wait_for_function("() => window.app._fiberCodeInfo")
    return pg.evaluate(DIALOG)


def _export(pg):
    _confirm(pg)


def _served(pg):
    return pg.evaluate("async () => await (await fetch('/api/project')).json()")


def _fresh(pg, spec=APPROVED):
    pg.evaluate(STUB_JS)
    ids = _show(pg, spec)
    # BUILD_JS starts from the open show: without the last test's code
    pg.evaluate("""async () => { const p = await (await fetch('/api/project')).json(); delete p.showCode;
        await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(p)});
        delete window.app.project.showCode; }""")
    return ids


def test_the_option_is_off_until_checked_and_needs_fiber(page, lan):
    pg = page
    _fresh(pg)
    first = _open(pg)
    assert (first['row'], first['on'], first['can'], first['box']) == (True, False, True, False), first
    on = _check(pg)
    assert on['box'] and on['ip'] == IP and not on['bad'] and not on['use'], on
    assert on['note'].startswith('To scan a code, a phone must be on the same network'), on
    pg.locator('#export-binder-fiber').click()
    off = pg.evaluate(DIALOG)
    assert not off['can'] and not off['box'], off
    assert pg.evaluate("() => window.app.fiberCodesPrint(window.app.readBinderOptions())") is False
    pg.locator('#export-binder-fiber').click()
    assert pg.evaluate(DIALOG)['box']
    # every control has its tooltip
    for sel in ('#export-binder-fiberCodes-label', '#export-binder-fiberCodeIp'):
        assert pg.get_attribute(sel, 'data-tooltip')
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; }")
    # a show with no fiber is not offered it
    _show(pg, {'procs': [{'name': 'RACK 1'}], 'cables': [_tac(12)], 'links': []})
    assert not _open(pg)['row']
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; }")


@pytest.mark.parametrize('typed,says', [
    ('', 'Type the IP address of this computer'),
    ('192.168.1', '"192.168.1" is not an IP address.'),
    ('192.168.1.300', '"192.168.1.300" is not an IP address.'),
    ('foh rack', '"foh rack" is not an IP address.'),
    ('127.0.0.1', "A phone can't open 127.0.0.1."),
    ('169.254.3.4', "A phone can't open 169.254.3.4."),
])
def test_a_bad_address_is_refused_beside_the_box(page, lan, typed, says):
    """Export leaves the dialog up with the words by the box: nothing is
    printed and nothing is remembered."""
    pg = page
    _fresh(pg)
    _open(pg)
    _check(pg)
    pg.fill('#export-binder-fiberCodeIp', typed)
    said = pg.evaluate(DIALOG)
    assert said['bad'] and said['note'].startswith(says), said
    posts = pg.evaluate("() => window.__binderPosts")
    pg.locator('#export-confirm').click()
    pg.wait_for_timeout(500)
    after = pg.evaluate(DIALOG)
    assert after['up'] and after['bad'], after
    assert pg.evaluate("() => document.activeElement.id") == 'export-binder-fiberCodeIp'
    assert pg.evaluate("() => window.__binderPosts") == posts
    show_now = _served(pg)
    assert 'showCode' not in show_now and 'sheets' not in (show_now.get('binder') or {})
    # put right, it goes
    pg.fill('#export-binder-fiberCodeIp', '10.0.0.5')
    assert not pg.evaluate(DIALOG)['bad']
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; }")


def test_the_addresses_follow_the_phone_dialog(page, lan):
    """Several networks: the same first pick as the phone dialog, the others
    one press away, and a press is the pick both keep. An app no phone can
    reach is said, not refused: the paper is for later."""
    pg = page
    _fresh(pg)
    lan(IP, '10.0.0.7')
    _open(pg)
    two = _check(pg)
    assert two['ip'] == IP and two['use'] == ['Use 10.0.0.7'] and 'more than one network' in two['note'], two
    pg.locator('.binder-codes-use').click()
    assert pg.evaluate(DIALOG)['ip'] == '10.0.0.7'
    assert pg.evaluate("() => localStorage.getItem('lrdIdmPhoneAddress')") == '10.0.0.7'
    assert pg.evaluate("() => window.app.readFiberCodeOptions().fiberCodeIp") == ''
    pg.fill('#export-binder-fiberCodeIp', '192.168.50.2')
    fixed = pg.evaluate(DIALOG)
    assert fixed['note'].startswith('This computer is not at 192.168.50.2 now.') and not fixed['bad'], fixed
    assert fixed['use'] == [f'Use {IP}', 'Use 10.0.0.7']
    lan(IP, host='127.0.0.1')
    _open(pg)
    local = _check(pg)
    assert local['bad'] and local['ip'] == '', local
    assert 'set to this computer only' in local['note'] and 'All Interfaces' in local['note'], local
    pg.fill('#export-binder-fiberCodeIp', IP)
    local = pg.evaluate(DIALOG)
    assert not local['bad'] and 'All Interfaces' in local['note'], local
    lan()
    _open(pg)
    none = _check(pg)
    assert none['bad'] and none['ip'] == '' and none['note'].startswith('This computer has no address'), none
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; localStorage.removeItem('lrdIdmPhoneAddress'); }")


def test_the_option_and_the_shows_code_are_saved_with_the_show(page, lan):
    """An export with codes on: the option, the typed address and the show's
    code are in the show, the pages carry them, and the file opened again
    has all three. A second export, a new name and an undo keep the code;
    another show has none."""
    pg = page
    tac_a = _fresh(pg)['cables'][0]
    _open(pg)
    _check(pg)
    pg.fill('#export-binder-fiberCodeIp', '192.168.50.2')
    _export(pg)
    served = _served(pg)
    code = served['showCode']
    assert re.fullmatch('[a-hjkmnp-z2-9]{5}', code), code
    assert served['binder']['sheets']['fiberCodes'] is True
    assert served['binder']['sheets']['fiberCodeIp'] == '192.168.50.2'
    assert pg.evaluate("() => window.app.project.showCode") == code
    first = _pages(pg, _coded(fiberCodeIp='192.168.50.2'))[0]
    port = pg.evaluate("() => window.location.port")
    assert _codes(first['ops'])[0]['text'] == f'http://192.168.50.2:{port}/f/{code}/{tac_a}'
    # the dialog opens on them
    again = _open(pg)
    assert again['on'] and again['ip'] == '192.168.50.2', again
    _export(pg)
    assert _served(pg)['showCode'] == code
    # undo past the export, and redo
    pg.evaluate("() => window.app.undo()")
    pg.wait_for_timeout(500)
    assert _served(pg)['showCode'] == code == pg.evaluate("() => window.app.project.showCode")
    pg.evaluate("() => window.app.redo()")
    pg.wait_for_timeout(500)
    assert _served(pg)['showCode'] == code
    # saved under another name and opened again
    text = pg.evaluate("() => { window.app.project.name = 'Renamed'; return window.app.serializeProjectForFile(); }")
    assert json.loads(text)['showCode'] == code
    pg.evaluate("() => window.app.createNewProject()")
    pg.wait_for_function("() => window.app.project && !window.app.project.binder", timeout=10000)
    pg.wait_for_timeout(500)
    assert 'showCode' not in _served(pg)
    pg.evaluate("async (t) => { await window.app._openProjectData(JSON.parse(t), {source: 'file'}); }", text)
    pg.wait_for_timeout(600)
    back = _served(pg)
    assert back['showCode'] == code and back['name'] == 'Renamed'
    assert _open(pg)['on']
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; }")
    assert pg.errors == []


def test_a_filled_in_address_is_not_kept(page, lan):
    """Not typed, so not saved: on another computer, or another network, the
    dialog fills in the address of that day."""
    pg = page
    _fresh(pg)
    _open(pg)
    _check(pg)
    _export(pg)
    sheets = _served(pg)['binder']['sheets']
    assert sheets['fiberCodes'] is True and 'fiberCodeIp' not in sheets, sheets
    lan('10.1.1.9')
    _open(pg)
    pg.wait_for_function("() => document.getElementById('export-binder-fiberCodeIp').value === '10.1.1.9'")
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; }")


def test_a_show_without_codes_is_left_alone(page, lan):
    """An export with the option off adds nothing to the show, so an older
    show opens, exports and saves as it did."""
    pg = page
    _fresh(pg)
    assert not _open(pg)['on']
    _export(pg)
    served = _served(pg)
    assert 'showCode' not in served
    assert not [k for k in (served.get('binder') or {}).get('sheets') or {} if k.startswith('fiberCode')]


# ── the show's code and the short address ───────────────────────────────

def test_the_code_is_made_once(client):
    assert client.get('/api/fiber-phone/cables').get_json()['code'] == ''
    code = client.post('/api/project/show-code').get_json()['showCode']
    assert re.fullmatch('[a-hjkmnp-z2-9]{5}', code)
    assert client.post('/api/project/show-code').get_json()['showCode'] == code
    assert client.get('/api/fiber-phone/cables').get_json()['code'] == code
    client.post('/api/project/new?reason=new')
    assert client.get('/api/fiber-phone/cables').get_json()['code'] == ''


def test_the_short_address_opens_the_page_at_the_cable(client):
    for path, to in (('/f/k3x9q/fib12', '/fiber-phone?cable=fib12&show=k3x9q'),
                     ('/f/-/fib12', '/fiber-phone?cable=fib12'),
                     ('/f/a%26b/c%20d', '/fiber-phone?cable=c+d&show=a%26b')):
        res = client.get(path)
        assert res.status_code == 302 and res.headers['Location'].endswith(to), (path, res.headers['Location'])
        assert res.headers['Cache-Control'] == 'no-store'


# ── the phone ────────────────────────────────────────────────────────────

def _paper(phones, base, path):
    ph = phones()
    ph.goto(base + path, wait_until='domcontentloaded')
    ready(ph)
    return ph


def test_a_code_opens_its_cable_after_a_rename_and_a_reopen(show, phones):
    code = show.send('POST', '/api/project/show-code')['showCode']
    ph = _paper(phones, show.base, f'/f/{code}/{show.tac}')
    ph.wait_for_selector('.fp-card', state='visible')
    assert ph.locator('.fp-paper').count() == 0
    assert ph.locator('.fp-card h2').first.inner_text() == 'TAC A'
    # renamed and opened again: the same paper
    saved = show.send('GET', '/api/project')
    show.send('PUT', '/api/project?reason=open', dict(saved, name='Renamed'))
    ph = _paper(phones, show.base, f'/f/{code}/{show.tac}')
    ph.wait_for_selector('.fp-card', state='visible')
    assert ph.locator('.fp-paper').count() == 0


def test_paper_from_another_show_never_opens_this_ones_cable(show, phones):
    """The id is a cable here too, which is what makes it dangerous."""
    show.send('POST', '/api/project/show-code')
    ph = _paper(phones, show.base, f'/f/zzzzz/{show.tac}')
    ph.wait_for_selector('.fp-paper', state='visible')
    assert ph.inner_text('.fp-paper') == 'This code was printed for another show, not the one open on the computer now.'
    assert not ph.is_visible('#fp-list') and ph.is_visible('.fp-card')
    # a show that never printed a code is another show as well
    saved = show.send('GET', '/api/project')
    saved.pop('showCode')
    show.send('PUT', '/api/project?reason=open', saved)
    ph = _paper(phones, show.base, f'/f/zzzzz/{show.tac}')
    ph.wait_for_selector('.fp-paper', state='visible')
    # it stays until a fiber is picked, then is gone
    ph.reload()
    ready(ph)
    ph.wait_for_selector('.fp-card', state='visible')
    ph.locator('.fp-card button').first.tap()
    ph.wait_for_selector('#fp-list', state='visible')
    assert ph.locator('.fp-paper').count() == 0


def test_opening_the_papers_show_opens_its_cable(show, phones):
    """The tech scanned first: the computer opens the right show, and the
    phone goes to the cable without a second scan."""
    code = show.send('POST', '/api/project/show-code')['showCode']
    right = show.send('GET', '/api/project')
    show.send('PUT', '/api/project?reason=open', dict(right, showCode='yyyyy', name='Other'))
    ph = _paper(phones, show.base, f'/f/{code}/{show.tac}')
    ph.wait_for_selector('.fp-paper', state='visible')
    show.send('PUT', '/api/project?reason=open', right)
    ph.wait_for_selector('.fp-paper', state='detached')
    ph.wait_for_function("(id) => window.fiberPhone.S.place && window.fiberPhone.S.place.cable === id", arg=show.tac)


def test_paper_for_a_fiber_that_is_gone_says_so(show, phones):
    code = show.send('POST', '/api/project/show-code')['showCode']
    ph = _paper(phones, show.base, f'/f/{code}/fib9999')
    ph.wait_for_selector('.fp-paper', state='visible')
    assert ph.inner_text('.fp-paper') == 'The fiber this code was printed for is no longer used in this show.'
    assert ph.is_visible('.fp-card')


# ── pictures ─────────────────────────────────────────────────────────────

SHOT_JS = """(opts) => { const app = window.app;
  return app.planBinder(opts).map((p, i) => ({p, i})).filter(x => x.p.kind === 'fiber').map(({p, i}) => {
     const r = app.renderBinderPage(opts, i, {bitmaps: true});
     return { title: p.title, data: r.dataUrl || r.record.dataUrl }; }); }"""


@pytest.mark.skipif(not SHOTS, reason='LRD_FIBER_QR_SHOTS is the folder for the pictures')
def test_screenshots(page, lan, show, phones):
    from PIL import Image
    pg = page
    for name, spec, build in (('approved', APPROVED, _show), ('full', FULL, _show), ('big', BIG, _show),
                              ('tiny', TINY, _show), ('long', LONG, _show), ('joined', MOCK, _layout)):
        _on(pg, spec, build)
        for i, p in enumerate(pg.evaluate(SHOT_JS, _coded(titleBlock=True))):
            im = Image.open(io.BytesIO(base64.b64decode(p['data'].split(',')[1]))).convert('RGB')
            im.save(os.path.join(SHOTS, f'qr-{name}-{i + 1}.png'))
    _fresh(pg)
    lan(IP, '10.0.0.7')
    _open(pg)
    pg.locator('#export-modal .modal-content').screenshot(path=os.path.join(SHOTS, 'qr-dialog-off.png'))
    _check(pg)
    pg.locator('#export-modal .modal-content').screenshot(path=os.path.join(SHOTS, 'qr-dialog-on.png'))
    pg.fill('#export-binder-fiberCodeIp', '192.168.1')
    pg.locator('#export-modal .modal-content').screenshot(path=os.path.join(SHOTS, 'qr-dialog-refused.png'))
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; }")


@pytest.mark.skipif(not SHOTS, reason='LRD_FIBER_QR_SHOTS is the folder for the pictures')
def test_phone_screenshots(show, phones):
    ph = _paper(phones, show.base, f'/f/zzzzz/{show.tac}')
    ph.wait_for_selector('.fp-paper', state='visible')
    ph.screenshot(path=os.path.join(SHOTS, 'qr-phone-other-show.png'))

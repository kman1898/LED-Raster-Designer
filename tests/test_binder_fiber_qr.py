"""The QR code on the binder's Fiber sheets (app-fiber-code.js; owner,
2026-12-23: "We don't need multi QR codes. We just need one"), from the
export dialog to the phone.

* On paper: exactly one code on every fiber drawing, strand map and run
  sheet, the same one in the same place, and none on any other page. Read
  back here off the filled shapes the PDF gets: 20 mm or more, dark on
  white, its white margin clear, its address by it in type. With the title
  block it is at the foot of the Revisions box and the drawing is the one
  printed without it, to the last mark; with no title block it is in the
  sheet's corner, where only a drawing that reaches down there closes up,
  on the same pages, and a full one goes a few percent smaller. Every size of sheet, both palettes,
  Full and Simple.
* The dialog: off until checked, only with Fiber on and in a show that uses
  fiber; the address filled in with this computer's and typed over; one that
  is no address, or that no phone reaches, refused beside the box with the
  dialog still up. Saved with the show, and a show without it unchanged.
* The show's code: made once, kept through undo, a rename, a save and a
  restart; another show's is another.
* The phone: the short address opens the list of this show's fibers; off
  another show's paper it says so over the list.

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

# One link on each of eight cables: a full page and one with a single row.
TINY = {
    'procs': [{'name': f'RACK {i + 1}'} for i in range(2)],
    'cables': [_tac(4) for _ in range(8)],
    'links': [[p, b, 'p1', p * 4 + b] for p in range(2) for b in range(4)],
}
THREE = {**TINY, 'cables': TINY['cables'][:3], 'links': TINY['links'][:3]}


def _coded(**kw):
    return _opts(**{'fiberCode': True, 'fiberCodeIp': IP, **kw})


def _on(pg, spec, build=_show):
    ids = build(pg, spec)
    pg.evaluate("(code) => { window.app.project.showCode = code; }", CODE)
    return ids


def _pages(pg, opts):
    return pg.evaluate(PAGES_JS, opts)


def _black(o):
    return o['op'] == 'rect' and o.get('fill') == '#000000'


def _code(ops):
    """The page's QR code, off its filled shapes: {text, side, margin, x, y}
    in page px, or None. Nothing else on a sheet is this black."""
    dark = [o for o in ops if _black(o)]
    if not dark:
        return None
    x0, y0 = min(r['x'] for r in dark), min(r['y'] for r in dark)
    side = max(r['x'] + r['w'] for r in dark) - x0
    assert abs(max(r['y'] + r['h'] for r in dark) - y0 - side) < 0.01
    mod = min(min(r['w'], r['h']) for r in dark)
    n = round(side / mod)
    grid = [[0] * n for _ in range(n)]
    for r in dark:
        at = [(r['x'] - x0) / mod, (r['y'] - y0) / mod, r['w'] / mod, r['h'] / mod]
        assert all(abs(v - round(v)) < 0.05 for v in at), (r, mod)
        c, w0, w, h = (round(v) for v in at)
        for y in range(w0, w0 + h):
            for x in range(c, c + w):
                grid[y][x] = 1
    return {'text': qr_reader.read(grid)['text'], 'side': side, 'margin': mod * 4, 'x': x0, 'y': y0}


def _over(ops, code, w, h):
    """What else is printed on the code or its white margin."""
    m = code['margin'] - 0.5
    x0, y0, x1, y1 = code['x'] - m, code['y'] - m, code['x'] + code['side'] + m, code['y'] + code['side'] + m
    assert x0 > 0 and y0 > 0 and x1 < w and y1 < h, 'the white margin runs off the sheet'
    hits = []

    def line(a, b):
        return any(x0 < a[0] + (b[0] - a[0]) * k / 40 < x1 and y0 < a[1] + (b[1] - a[1]) * k / 40 < y1 for k in range(41))
    for o in ops:
        if _black(o):
            continue
        if o['op'] == 'line':
            if any(line(a, b) for a, b in zip(o['points'], o['points'][1:])):
                hits.append(o)
        elif o['op'] == 'text':
            tw = len(str(o['text'])) * o['size'] * 0.45
            x = o['x'] - (tw / 2 if o['align'] == 'center' else tw if o['align'] == 'right' else 0)
            if x < x1 and x + tw > x0 and o['y'] > y0 and o['y'] - o['size'] * 0.7 < y1:
                hits.append(o)
        elif o['op'] == 'rect':
            a, b = (o['x'], o['y']), (o['x'] + o['w'], o['y'] + o['h'])
            if o.get('fill') == '#ffffff' and o['w'] >= w - 1:
                continue
            around = a[0] <= x0 and a[1] <= y0 and b[0] >= x1 and b[1] >= y1
            if a[0] < x1 and b[0] > x0 and a[1] < y1 and b[1] > y0 and not (around and not o.get('fill')):
                hits.append(o)
    return hits


ALL_JS = """(opts) => { const a = window.app; return a.planBinder(opts).map((p, i) => ({
    kind: p.kind, title: p.title, scale: p.scale || 1, page: (p.fiber || {}).page || null, w: p.w, h: p.h,
    ops: a.renderBinderPage(opts, i).record.ops })); }"""


# The title block prints today's date. The two paints a test compares are
# made seconds apart, and a run that crosses midnight (UTC on the CI
# runners) printed "Dec 24, 2026" on one and "Dec 25, 2026" on the other, so
# the sheets differed by nothing but the day (CI, 2026-12-25). Every date is
# masked before two paints are compared: the date is not what these tests
# are about, and it can never differ between them now.
DATE_RE = re.compile(r'^(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}'
                     r'|\d{1,2}/\d{1,2}/\d{2,4})$')


def _undated(pages):
    """The pages with every date drawn on them read 'DATE'."""
    for p in pages:
        p['ops'] = [dict(o, text='DATE') if o.get('op') == 'text' and DATE_RE.match(str(o.get('text', '')))
                    else o for o in p['ops']]
    return pages


def _left(o):
    if o['op'] == 'line':
        return min(p[0] for p in o['points'])
    return o.get('x', 0)


def _address(pg, code=CODE):
    port = pg.evaluate("() => window.location.port")
    return f'http://{IP}:{port}/f/{code}'


# ── on paper ─────────────────────────────────────────────────────────────

SHEETS = ('letter', 'a4', 'tabloid', 'a3', 'archc', 'archd')


@pytest.mark.parametrize('sheet', SHEETS)
@pytest.mark.parametrize('frame', [True, False], ids=['frame', 'bare'])
def test_one_code_on_every_fiber_sheet_and_the_drawing_as_it_was(page, frame, sheet):
    pg = page
    shows = [(FULL, _show), (MOCK, _layout)] + ([(BIG, _show), (TINY, _show), (LONG, _show)]
                                                if sheet in ('letter', 'tabloid') else [])
    for spec, build in shows:
        _on(pg, spec, build)
        kw = {'sheet': sheet, 'titleBlock': frame, 'cover': True, 'pull': True, 'hardware': True, 'wiring': True}
        on, off = _undated(pg.evaluate(ALL_JS, _coded(**kw))), _undated(pg.evaluate(ALL_JS, _opts(**kw)))
        assert [p['title'] for p in on] == [p['title'] for p in off]
        assert not any(_code(p['ops']) for p in off)
        spots = set()
        for a, b in zip(on, off):
            code = _code(a['ops'])
            if a['kind'] != 'fiber' or a['page'] == 'pull':
                assert code is None and a['ops'] == b['ops'], a['title']
                continue
            assert code and code['text'] == _address(pg), a['title']
            assert code['side'] >= LEAST and not _over(a['ops'], code, a['w'], a['h']), \
                (a['title'], _over(a['ops'], code, a['w'], a['h'])[:3])
            spots.add((round(code['x']), round(code['y'])))
            words = [o['text'] for o in a['ops'] if o['op'] == 'text']
            assert ''.join(words[words.index(_address(pg).rsplit('/f/', 1)[0]):][:2]) == _address(pg), a['title']
            if frame:
                column = a['w'] - 50 - 480
                assert code['x'] > column
                keep = lambda p: [o for o in p['ops'] if _left(o) < column - 2]
                assert keep(a) == keep(b), a['title']
            else:
                # the same words at the same size; the same drawing to the
                # last mark where it leaves the corner free
                mine = [o for o in a['ops'] if not _black(o)]
                extra = len(mine) - len(b['ops'])
                assert 5 <= extra <= 6, (a['title'], extra)
                mine = mine[:1] + mine[1 + extra:]
                size = lambda ops: [(o['text'], round(o['size'], 1)) for o in ops if o['op'] == 'text']
                if a['page'] in ('drawing', 'strands'):
                    if a['scale'] == b['scale']:
                        assert size(mine) == size(b['ops']), a['title']
                    else:
                        # a full page: a touch smaller, the sheet's whole width
                        assert b['scale'] * 0.93 < a['scale'] < b['scale'], a['title']
                        assert [t for t, _ in size(mine)] == [t for t, _ in size(b['ops'])], a['title']
                        wide = max(o['x'] + o['w'] for o in mine if o['op'] == 'rect' and o['w'] < a['w'] - 1)
                        assert a['w'] - 53 < wide <= a['w'] - 49, (a['title'], wide)
                corner = code['y'] - code['margin']
                low = max((o['y'] + o.get('h', 0) for o in b['ops'] if 'y' in o and o.get('w', 0) < a['w'] - 1), default=0)
                if low < corner:
                    assert mine == b['ops'], a['title']
        assert len(spots) == 1, spots
    assert pg.errors == []


@pytest.mark.parametrize('name,spec', [('full', FULL), ('big', BIG), ('tiny', TINY), ('long', LONG), ('joined', MOCK)])
def test_the_code_touches_nothing(page, name, spec):
    pg = page
    _on(pg, spec, _layout if spec is MOCK else _show)
    for kw in ({}, {'titleBlock': True}, {'sheet': 'tabloid'}, {'sheet': 'tabloid', 'titleBlock': True},
               {'palette': 'printer'}, {'mode': 'simple', 'simpleMaps': True}):
        pages, plain = _pages(pg, _coded(**kw)), _pages(pg, _opts(**kw))
        assert {_code(p['ops'])['text'] for p in pages if p['fiber']['page'] != 'pull'} == {_address(pg)}, kw
        off = _offenders([p for p in pg.evaluate(BOUNDS_JS, [_coded(**kw), TOL]) if p['kind'] == 'fiber'])
        assert not off, (kw, off)
        touching = pg.evaluate(TOUCH_JS, _coded(**kw))
        assert not touching, (kw, touching[:6])
        cut = [t for p in pages for t in p['texts'] if '…' in t]
        assert cut == [t for p in plain for t in p['texts'] if '…' in t], (kw, cut)


def test_the_shorter_revisions_box_keeps_the_newest(page):
    """A long history under a logo: the code takes its room from the oldest
    rows, never the one this export logged."""
    pg = page
    _on(pg, APPROVED)
    pg.evaluate("""() => { const b = window.app.project.binder = window.app.project.binder || {};
        b.revisions = Array.from({length: 40}, (_, i) => ({no: i + 1, rev: `1.${i}`, date: '12/23/26', by: 'AB',
                                                         description: `Change number ${i + 1}`})); }""")
    try:
        texts = _pages(pg, _coded(titleBlock=True))[0]['texts']
        assert 'Change number 40' in texts and 'Change number 1' not in texts
        assert '40' in texts
    finally:
        pg.evaluate("() => { delete window.app.project.binder.revisions; }")


def test_a_show_with_only_cat_cable_prints_no_code(page):
    """Its phone page would have nothing to check off."""
    pg = page
    _on(pg, {'procs': [{'name': 'RACK 1'}], 'cables': [{'kind': 'cat-snake', 'strands': 4, 'copper': 'Cat6A'}],
             'links': [[0, 1, 'p1', 0], [0, 2, 'p1', {'copper': 'Cat6A', 'ft': 120}]]})
    pages = pg.evaluate(ALL_JS, _coded(titleBlock=True))
    assert pages and not any(_code(p['ops']) for p in pages), [p['title'] for p in pages]


def test_off_every_page_is_as_it_was(page):
    """Not asked for, asked for with Fiber off, or an older set of choices
    with no such option: the same pages to the last mark, and no new word in
    what a page says of itself."""
    pg = page
    all_js = """(opts) => window.app.planBinder(opts).map((p, i) => ({title: p.title, scale: p.scale, fiber: p.fiber || null,
        ops: window.app.renderBinderPage(opts, i).record.ops}))"""
    # (each paint's dates masked: two paints can straddle midnight, _undated)
    paint = lambda opts: [json.dumps(p, sort_keys=True) for p in _undated(pg.evaluate(all_js, opts))]
    for spec, build in ((APPROVED, _show), (BIG, _show), (MOCK, _layout)):
        _on(pg, spec, build)
        plain = paint(_opts(titleBlock=True))
        assert paint(_coded(titleBlock=True, fiberCode=False)) == plain
        assert paint(_coded(fiber=False)) == paint(_opts(fiber=False))


# ── the dialog ───────────────────────────────────────────────────────────

DIALOG = """() => { const $ = (id) => document.getElementById(id), seen = (e) => !!e && e.offsetParent !== null;
    return { row: seen($('export-binder-code-row')), on: $('export-binder-fiberCode').checked,
             can: !$('export-binder-fiberCode').disabled, box: seen($('export-binder-fiberCodeIp')),
             ip: $('export-binder-fiberCodeIp').value, note: $('export-binder-code-note').firstChild
                 ? $('export-binder-code-note').firstChild.textContent : '',
             bad: $('export-binder-code-note').classList.contains('bad'),
             use: [...document.querySelectorAll('.binder-code-use')].map(b => b.textContent),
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
    pg.locator('#export-binder-fiberCode').click()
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
    assert on['note'].startswith('To scan it, a phone must be on the same network'), on
    pg.locator('#export-binder-fiber').click()
    off = pg.evaluate(DIALOG)
    assert not off['can'] and not off['box'], off
    assert pg.evaluate("() => window.app.fiberCodePrints(window.app.readBinderOptions())") is False
    pg.locator('#export-binder-fiber').click()
    assert pg.evaluate(DIALOG)['box']
    # every control has its tooltip
    for sel in ('#export-binder-fiberCode-label', '#export-binder-fiberCodeIp'):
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
    pg.locator('.binder-code-use').click()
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
    _fresh(pg)
    _open(pg)
    _check(pg)
    pg.fill('#export-binder-fiberCodeIp', '192.168.50.2')
    _export(pg)
    served = _served(pg)
    code = served['showCode']
    assert re.fullmatch('[a-hjkmnp-z2-9]{5}', code), code
    assert served['binder']['sheets']['fiberCode'] is True
    assert served['binder']['sheets']['fiberCodeIp'] == '192.168.50.2'
    assert pg.evaluate("() => window.app.project.showCode") == code
    first = _pages(pg, _coded(fiberCodeIp='192.168.50.2'))[0]
    port = pg.evaluate("() => window.location.port")
    assert _code(first['ops'])['text'] == f'http://192.168.50.2:{port}/f/{code}'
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
    assert sheets['fiberCode'] is True and 'fiberCodeIp' not in sheets, sheets
    lan('10.1.1.9')
    _open(pg)
    pg.wait_for_function("() => document.getElementById('export-binder-fiberCodeIp').value === '10.1.1.9'")
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; }")


def test_a_show_without_it_is_left_alone(page, lan):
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

def test_the_shows_code_is_made_once(client):
    assert client.get('/api/fiber-phone/cables').get_json()['code'] == ''
    code = client.post('/api/project/show-code').get_json()['showCode']
    assert re.fullmatch('[a-hjkmnp-z2-9]{5}', code)
    assert client.post('/api/project/show-code').get_json()['showCode'] == code
    assert client.get('/api/fiber-phone/cables').get_json()['code'] == code
    client.post('/api/project/new?reason=new')
    assert client.get('/api/fiber-phone/cables').get_json()['code'] == ''


def test_the_short_address_opens_the_list(client):
    for path, to in (('/f/k3x9q', '/fiber-phone?show=k3x9q'), ('/f/-', '/fiber-phone'),
                     ('/f/a%26b', '/fiber-phone?show=a%26b')):
        res = client.get(path)
        assert res.status_code == 302 and res.headers['Location'].endswith(to), (path, res.headers['Location'])
        assert res.headers['Cache-Control'] == 'no-store'
    assert client.get('/f/k3x9q/fib12').status_code == 404


# ── the phone ────────────────────────────────────────────────────────────

def _paper(phones, base, path):
    ph = phones()
    ph.goto(base + path, wait_until='domcontentloaded')
    ready(ph)
    return ph


OTHER = 'This code was printed for another show, not the one open on the computer now.'


def test_the_code_opens_this_shows_list(show, phones):
    """Every fiber to tap, and nothing said; the same after a rename and the
    show opened again."""
    second = show.cable(strands=12, name='TAC Q')
    show.link(show.usl, show.left[0], cable=second)
    code = show.send('POST', '/api/project/show-code')['showCode']
    saved = show.send('GET', '/api/project')
    for name in ('Patch test', 'Renamed'):
        show.send('PUT', '/api/project?reason=open', dict(saved, name=name))
        ph = _paper(phones, show.base, f'/f/{code}')
        ph.wait_for_selector('.fp-card', state='visible')
        assert ph.locator('.fp-card h2').all_inner_texts() == ['TAC A', 'TAC Q']
        assert not ph.is_visible('#fp-list') and ph.locator('.fp-paper').count() == 0
    ph.locator('.fp-card button').first.tap()
    ph.wait_for_selector('#fp-list', state='visible')


def test_another_shows_paper_says_so_over_this_shows_list(show, phones):
    show.send('POST', '/api/project/show-code')
    ph = _paper(phones, show.base, '/f/zzzzz')
    ph.wait_for_selector('.fp-paper', state='visible')
    assert ph.inner_text('.fp-paper') == OTHER and ph.is_visible('.fp-card')
    # through a reload and the menu, until a fiber is picked
    ph.reload()
    ready(ph)
    ph.wait_for_selector('.fp-paper', state='visible')
    ph.locator('.fp-card button').first.tap()
    ph.wait_for_selector('#fp-list', state='visible')
    ph.go_back()
    ph.wait_for_selector('.fp-card', state='visible')
    assert ph.locator('.fp-paper').count() == 0


def test_a_show_that_never_printed_a_code_is_another_show(show, phones, monkeypatch):
    ph = _paper(phones, show.base, '/f/zzzzz')
    ph.wait_for_selector('.fp-paper', state='visible')
    # with no fiber in it either, it says both
    import routes_project
    monkeypatch.setattr(routes_project, 'launch_settled', lambda: True)
    show.send('POST', '/api/project/new?reason=new')
    ph.wait_for_function("(t) => document.getElementById('fp-message').textContent.startsWith(t + ' No fiber to patch yet.')", arg=OTHER)


def test_opening_the_papers_own_show_clears_the_word(show, phones):
    code = show.send('POST', '/api/project/show-code')['showCode']
    right = show.send('GET', '/api/project')
    show.send('PUT', '/api/project?reason=open', dict(right, showCode='yyyyy', name='Other'))
    ph = _paper(phones, show.base, f'/f/{code}')
    ph.wait_for_selector('.fp-paper', state='visible')
    show.send('PUT', '/api/project?reason=open', right)
    ph.wait_for_selector('.fp-paper', state='detached')
    assert ph.is_visible('.fp-card')


# ── pictures ─────────────────────────────────────────────────────────────

SHOT_JS = """(opts) => { const app = window.app;
  return app.planBinder(opts).map((p, i) => ({p, i})).filter(x => x.p.kind === 'fiber').map(({p, i}) => {
     const r = app.renderBinderPage(opts, i, {bitmaps: true});
     return { title: p.title, data: r.dataUrl || r.record.dataUrl }; }); }"""


@pytest.mark.skipif(not SHOTS, reason='LRD_FIBER_QR_SHOTS is the folder for the pictures')
def test_screenshots(page, lan):
    from PIL import Image
    pg = page
    for name, spec, build, kw in (
            ('full', FULL, _show, {}), ('three', THREE, _show, {}), ('joined', MOCK, _layout, {}),
            ('full-bare', FULL, _show, {'titleBlock': False}), ('three-bare', THREE, _show, {'titleBlock': False}),
            ('joined-bare', MOCK, _layout, {'titleBlock': False}), ('tabloid', FULL, _show, {'sheet': 'tabloid'})):
        _on(pg, spec, build)
        for i, p in enumerate(pg.evaluate(SHOT_JS, _coded(**{'titleBlock': True, **kw}))):
            im = Image.open(io.BytesIO(base64.b64decode(p['data'].split(',')[1]))).convert('RGB')
            im.save(os.path.join(SHOTS, f'qr1-{name}-{i + 1}.png'))
    _fresh(pg)
    _open(pg)
    _check(pg)
    pg.locator('#export-modal .modal-content').screenshot(path=os.path.join(SHOTS, 'qr1-dialog.png'))
    pg.evaluate("() => { document.getElementById('export-modal').style.display = 'none'; }")


@pytest.mark.skipif(not SHOTS, reason='LRD_FIBER_QR_SHOTS is the folder for the pictures')
def test_phone_screenshots(show, phones):
    ph = _paper(phones, show.base, '/f/zzzzz')
    ph.wait_for_selector('.fp-paper', state='visible')
    ph.screenshot(path=os.path.join(SHOTS, 'qr1-phone-other-show.png'))

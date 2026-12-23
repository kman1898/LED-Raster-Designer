"""The IDM Locator from a phone, the swap list, and the controls kept to one
canvas (routes_idm_phone.py, idm-phone.js, idm-core.js, idm-pad.js,
qr-code.js, app-idm-phone.js, app-idm-locator.js, app-idm-gamepad.js).

What this file pins:

* The server: a mark is its style and color alone, through the layer
  route and both project funnels; a module checked Swapped is kept apart
  (idm.swapped: the mark as it was and its order number), only on a module
  that is there and never on a marked one, and a show from before it loads
  and saves unchanged; the phone page is served with the
  renderer's geometry and none of the designer; the address route names
  this computer's LAN addresses with the port it was reached on, the one
  a launcher bound to alone, or none (and why) for a server set to this
  computer only; the show route says whether a show is open; a phone's
  save made for a show that is no longer open, or of the marks of a
  locked screen (or one a half-locked group holds), is refused with words
  that say why, and nothing of it is written.
* The QR code: what qr-code.js draws reads back (an independent reader,
  tests/qr_reader.py) as the address, at every length an address takes,
  and the tab's Use a phone dialog, centered in the app's dialog style,
  shows the code of the address it prints, with a note when the computer
  can't be reached. qr-code.js keeps its MIT credit, and
  THIRD-PARTY-NOTICES lists it.
* The phone page: dark unless the phone picked light (kept per device,
  storage blocked or not); the main screen is the controls alone and fills
  390 x 844 and 375 x 667 with no scrolling either way and finger sized
  buttons; the swap list opens as a screen of its own (Back or the
  phone's back gesture returns), and so does the menu (owner, 2026-11-24:
  Next screen, Change canvas, Clear highlight and the field colors, then
  Clear all marks (owner, 2026-11-30), none of them on the main screen,
  so nothing that jumps, clears or repaints the wall sits by the arrows)
  and, from the menu, the controller's button
  list. Its arrows, the cabinet step, Mark, Undo, Redo, Next screen, the
  field and the swap list reach the tab, the wall output and a second
  phone, through the same routes and rules (a locked screen refuses, each
  change is one undo step on the computer, its own Undo takes back its
  own change and its Redo puts it back, grayed while the screen holds
  anything else, live); it follows the show live and says so plainly when
  there is no show or no screen. Fast taps keep their order: a screen's
  saves go one after another, the phone's screen following each tap at
  once, and neither a late answer nor a late echo of an older save of its
  own puts that older copy back. A save queued or on its way when the
  computer opens another show never lands on it; a save the computer
  refuses says why on the phone, and the screen (and its Undo step) goes
  back as the show holds it.
* The swap list (owner, 2026-11-24, after 2026-11-17's "count down as
  they are checked off"): a Swapped checkbox, on the tab or on a phone, takes
  that module's mark off the wall live everywhere (the server, the tab, a
  second device, the wall output) and moves its row to the Swapped list
  under the open one, newest first, on every device; the count counts only
  what is left. Unchecking a row there, on either device, puts the row back
  on the open list and the mark back on the wall. Each is one undo step on
  the computer, and Undo (or the phone's own Undo) takes it back; a reload
  keeps both lists; a new mark on a swapped module takes it off the
  Swapped list; clearing the marks clears both lists. A row leads with where the
  module is (the cabinet's Col and Row in its screen, then the module's
  place in words, read from the side Front / Back picks), on 1 x 1 to
  3 x 3, 4 x 4 and half cabinets; the Cabinet ID and Module ID follow, the
  same from either side. The phone's readout reads the same way. Nothing
  of it prints in the binder or any export.
* Col numbers never flip (owner, 2026-12-02: "Col 1 is col one regardless
  of what side you are on"): Back keeps every Col number and swaps only
  the module's words. Grouped screens that touch are one screen (owner,
  2026-12-03): they count Col and Row across each other, as the binder's
  group rulers do (two 10-wide screens side by side read Col 1 to 10 and
  Col 11 to 20, on the tab, the Swapped list, the phone's list and its
  readout alike), and share one Rows from, set from any of them on the
  tab or the phone; members that disagree in a saved show count the
  first one's way. A member standing apart, or meeting another only at a
  corner, counts from its own 0,0 with its own Rows from.
* The phone's swap list is its rows (owner, 2026-12-22: "I want the
  majority of the page to be swapping info only"): Swap mode, its colors,
  Whole wall, Front / Back and Rows from are behind one Options button,
  closed each time the list opens. Closed, one small line says what is on
  that is not the usual, and opens the options; the rows scroll while the
  top bar and Undo and Redo stay put, on a phone held upright or on its
  side. The main screen's Swap mode tag opens the options at its switch.
* The page never zooms (owner, 2026-12-22): the viewport's limits, a
  touch-action with no pinch or double tap in it, and a guard that stops
  an iPhone's gesture events and a two finger move and leaves one finger
  alone; a page that comes back zoomed in sets its limits again. The
  fiber page is as it was.
* A quick double tap on the swap list is one tap (owner, 2026-12-22): the
  row that slides in under the finger is left alone, on both lists, on
  Clear list and the confirm, and on the options the main screen's tag
  opens under it, also when the list redraws late. Two taps at two places
  both count, a tap at the same spot half a second on counts, and a
  keyboard's or screen reader's press is never held back.
* Rows from (owner, 2026-11-24): each screen has a Top / Bottom switch, in
  its heading on the tab's lists and in the phone's options, where the
  phone's headings say "Rows from the bottom" (and "top" when the screens
  differ); Bottom counts its
  cabinet rows up from the bottom (and, past 3 x 3, a module's row in its
  cabinet too), the words never change. A screen with a footer starts on
  Bottom, a header or neither on Top. A pick is that screen's, kept with
  the show (the field's rowsFrom): live on every device, through a reload,
  never an undo step; the phone's readout and its counting line follow.
* Holding an arrow on the phone (owner, 2026-11-24) repeats the step,
  faster the longer it is held, and stops the moment the finger lifts, the
  touch is canceled or the page loses focus; a tap is one step; the
  highlight goes to the computer at most every 40 ms however fast it
  moves.
* The canvas: a game controller (on the computer and on the phone) and
  the phone's buttons step and go to the next screen only on the canvas
  the highlight is on; View / Share (the phone's Next canvas) goes to the
  next canvas. The keyboard's arrows are unchanged.

Run locally:
    python -m pytest tests/test_idm_phone.py -n 4 --dist loadfile --browser chromium
"""
import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'src'))
sys.path.insert(0, HERE)

from conftest import settled, replaces_show, open_app  # noqa: E402
import app as app_module  # noqa: E402
import qr_reader  # noqa: E402


# ── 1. The server (no browser) ────────────────────────────────────────────

def _layer(client, **extra):
    body = {'name': 'Sw', 'columns': 2, 'rows': 1, 'cabinet_width': 128, 'cabinet_height': 128}
    body.update(extra)
    return client.post('/api/layer/add', json=body).get_json()


def test_a_mark_is_its_style_and_color_alone(client):
    """No mark carries anything but its style and color; a key left by an
    earlier build is dropped."""
    layer = {'type': 'screen', 'columns': 2, 'rows': 1, 'cabinet_width': 128, 'cabinet_height': 128,
             'panels': [{'id': 1, 'row': 0, 'col': 0, 'x': 0, 'y': 0, 'width': 128, 'height': 128},
                        {'id': 2, 'row': 0, 'col': 1, 'x': 128, 'y': 0, 'width': 128, 'height': 128}]}
    got = app_module.sanitize_idm({'modulesX': 2, 'modulesY': 2, 'marks': {
        '0,0,0,0': {'style': 'color', 'color': '#ff0000', 'swapped': True},
        '1,0,1,1': {'style': 'x', 'color': '#00ff00', 'swapped': False},
    }}, layer)
    assert got['marks'] == {'0,0,0,0': {'style': 'color', 'color': '#ff0000'},
                            '1,0,1,1': {'style': 'x', 'color': '#00ff00'}}, got
    assert app_module.sanitize_idm(got, layer) == got      # idempotent
    lay = _layer(client)
    idm = {'modulesX': 2, 'modulesY': 2, 'marks': {'1,0,1,1': {'style': 'color', 'color': '#ff1a1a', 'swapped': True}}}
    saved = client.put(f"/api/layer/{lay['id']}", json={'idm': idm}).get_json()
    assert saved['idm']['marks'] == {'1,0,1,1': {'style': 'color', 'color': '#ff1a1a'}}
    project = client.get('/api/project').get_json()
    mine = next(x for x in project['layers'] if x['id'] == lay['id'])
    mine['idm'] = idm
    assert client.post('/api/project', json=project).status_code == 200
    restored = client.put('/api/project', json=project).get_json()
    mine = next(x for x in restored['layers'] if x['id'] == lay['id'])
    assert mine['idm']['marks'] == {'1,0,1,1': {'style': 'color', 'color': '#ff1a1a'}}


def test_the_swapped_list_is_kept_apart_and_old_shows_are_unchanged(client):
    """Owner, 2026-11-24: a module checked Swapped is kept under idm.swapped
    with its mark's style and color and its order number, so the Swapped
    list runs newest first and an uncheck puts the mark back. Only modules
    that are there, never one that is marked (the mark wins), the order a
    whole number from 1; no key when nothing is swapped, so a show from
    before it is the same after a load and a save."""
    layer = {'type': 'screen', 'columns': 2, 'rows': 1, 'cabinet_width': 128, 'cabinet_height': 128,
             'panels': [{'id': 1, 'row': 0, 'col': 0, 'x': 0, 'y': 0, 'width': 128, 'height': 128},
                        {'id': 2, 'row': 0, 'col': 1, 'x': 128, 'y': 0, 'width': 128, 'height': 128}]}
    got = app_module.sanitize_idm({'modulesX': 2, 'modulesY': 2,
                                   'marks': {'0,0,0,0': {'style': 'color', 'color': '#ff0000'}},
                                   'swapped': {
                                       '1,0,1,1': {'style': 'x', 'color': '#00FF00', 'n': 3, 'extra': 1},
                                       '0,0,1,0': {'style': 'color', 'color': 'nope', 'n': 'x'},
                                       '0,0,0,0': {'style': 'color', 'color': '#ff0000', 'n': 4},
                                       '5,0,0,0': {'style': 'color', 'color': '#ff0000', 'n': 5},
                                       '1,0,0,1': {'style': 'color', 'color': '#ff0000', 'n': True},
                                   }}, layer)
    assert got == {'modulesX': 2, 'modulesY': 2,
                   'marks': {'0,0,0,0': {'style': 'color', 'color': '#ff0000'}},
                   'swapped': {'1,0,1,1': {'style': 'x', 'color': '#00ff00', 'n': 3},
                               '0,0,1,0': {'style': 'color', 'color': '#ff1a1a', 'n': 1},
                               '1,0,0,1': {'style': 'color', 'color': '#ff0000', 'n': 1}}}, got
    assert app_module.sanitize_idm(got, layer) == got      # idempotent
    # nothing swapped: no key at all
    assert 'swapped' not in app_module.sanitize_idm({'modulesX': 2, 'modulesY': 2, 'marks': {}, 'swapped': {}}, layer)
    # a module count that loses the module drops its entry
    assert 'swapped' not in app_module.sanitize_idm(dict(got, modulesX=1, modulesY=1), layer)
    # through the layer route and both project funnels
    lay = _layer(client)
    idm = {'modulesX': 2, 'modulesY': 2, 'marks': {}, 'swapped': {'1,0,1,1': {'style': 'color', 'color': '#ff1a1a', 'n': 2}}}
    saved = client.put(f"/api/layer/{lay['id']}", json={'idm': idm}).get_json()
    assert saved['idm'] == idm, saved['idm']
    project = client.get('/api/project').get_json()
    mine = next(x for x in project['layers'] if x['id'] == lay['id'])
    assert mine['idm'] == idm
    assert client.post('/api/project', json=project).status_code == 200
    restored = client.put('/api/project', json=project).get_json()
    assert next(x for x in restored['layers'] if x['id'] == lay['id'])['idm'] == idm
    # an old show's block (no swapped key) loads exactly as it was
    old = {'modulesX': 2, 'modulesY': 2, 'marks': {'0,0,1,1': {'style': 'x', 'color': '#ff1a1a'}}}
    mine['idm'] = old
    restored = client.put('/api/project', json=project).get_json()
    assert next(x for x in restored['layers'] if x['id'] == lay['id'])['idm'] == old
    # a copy of the screen starts with neither list
    copy = {'type': 'screen', 'idm': dict(idm, marks={'0,0,0,0': {'style': 'color', 'color': '#ff1a1a'}})}
    app_module.strip_copied_idm_marks(copy)
    assert copy['idm'] == {'modulesX': 2, 'modulesY': 2, 'marks': {}}


def test_rows_from_picks_are_kept_in_the_field(client):
    """The field's rowsFrom: a screen id (a whole number, as text) to 'top'
    or 'bottom', junk dropped, no key when empty; through the route."""
    clean = app_module.sanitize_idm_field({'rowsFrom': {'3': 'bottom', 12: 'top', ' 7 ': 'bottom', 'x': 'top',
                                                        '4': 'up', '-1': 'top', '\u00b2': 'top'}})
    assert clean['rowsFrom'] == {'3': 'bottom', '12': 'top', '7': 'bottom'}, clean
    assert app_module.sanitize_idm_field(clean) == clean
    assert 'rowsFrom' not in app_module.sanitize_idm_field({'rowsFrom': {}})
    assert 'rowsFrom' not in app_module.sanitize_idm_field({'rowsFrom': ['top']})
    resp = client.put('/api/project/idm-field', json={'field': {'color': '#ffffff', 'rowsFrom': {'5': 'bottom'}}})
    assert resp.status_code == 200
    assert client.get('/api/project').get_json()['idmField']['rowsFrom'] == {'5': 'bottom'}
    client.put('/api/project/idm-field', json={'field': {'color': '#ffffff'}})


def test_the_phone_page_is_served_without_the_designer(client):
    resp = client.get('/idm-phone')
    assert resp.status_code == 200
    html = resp.get_data(as_text=True)
    for src in ('/static/js/socket.io.min.js', '/static/js/canvas.js', '/static/js/canvas-labels.js',
                '/static/js/canvas-idm.js', '/static/js/idm-phone.js'):
        assert src in html, src
    assert 'main.js' not in html and 'app-core.js' not in html
    assert 'name="viewport"' in html
    # dark unless this phone picked light, whatever the phone's own setting
    assert 'prefers-color-scheme' not in html
    assert ":root, :root[data-theme=\"dark\"]" in html and "localStorage.getItem('lrdIdmPhoneTheme') === 'light'" in html
    # the page's own script loads only the shared rules and what every phone
    # page shares, never the designer
    with open(os.path.join(ROOT, 'src', 'static', 'js', 'idm-phone.js'), encoding='utf-8') as fh:
        imports = re.findall(r"from '\./([\w.-]+)'", fh.read())
    assert sorted(set(imports)) == ['idm-core.js', 'idm-pad.js', 'phone-page.js'], imports


def test_the_address_route_names_the_lan_addresses_and_why_none(client, monkeypatch):
    import routes_idm_phone as rp
    monkeypatch.setattr(rp, '_lan_addresses', lambda: ['192.168.1.20', '10.0.0.7'])
    monkeypatch.setattr(app_module, 'BOUND_HOST', '0.0.0.0', raising=False)
    got = client.get('/api/idm-phone/address', environ_overrides={'SERVER_PORT': '8050'}).get_json()
    assert got['reachable'] is True and got['why'] == ''
    assert got['addresses'] == ['192.168.1.20', '10.0.0.7']
    assert got['urls'] == ['http://192.168.1.20:8050/idm-phone', 'http://10.0.0.7:8050/idm-phone']
    # a launcher bound to one network's address: that address only
    monkeypatch.setattr(app_module, 'BOUND_HOST', '10.0.0.7', raising=False)
    got = client.get('/api/idm-phone/address', environ_overrides={'SERVER_PORT': '9001'}).get_json()
    assert got['urls'] == ['http://10.0.0.7:9001/idm-phone']
    # set to this computer only (the launcher's default): no phone can reach it
    monkeypatch.setattr(app_module, 'BOUND_HOST', '127.0.0.1', raising=False)
    got = client.get('/api/idm-phone/address').get_json()
    assert got == dict(got, reachable=False, why='local-only', addresses=[], urls=[])
    # no network at all
    monkeypatch.setattr(app_module, 'BOUND_HOST', None, raising=False)
    monkeypatch.setattr(rp, '_lan_addresses', lambda: [])
    got = client.get('/api/idm-phone/address').get_json()
    assert got['reachable'] is False and got['why'] == 'no-network'


def test_lan_addresses_skip_loopback_and_link_local():
    import routes_idm_phone as rp
    assert rp._usable('192.168.1.20') and rp._usable('10.1.2.3')
    for ip in ('127.0.0.1', '169.254.10.2', '0.0.0.0', 'nope', '::1'):
        assert not rp._usable(ip), ip
    for ip in rp._lan_addresses():
        assert rp._usable(ip), ip


def test_the_show_route_says_whether_a_show_is_open(client, monkeypatch):
    import routes_project
    monkeypatch.setattr(routes_project, 'launch_settled', lambda: False)
    app_module.current_project['is_pristine'] = True
    assert client.get('/api/idm-phone/show').get_json()['open'] is False
    app_module.current_project['is_pristine'] = False
    assert client.get('/api/idm-phone/show').get_json()['open'] is True
    monkeypatch.setattr(routes_project, 'launch_settled', lambda: True)
    app_module.current_project['is_pristine'] = True
    assert client.get('/api/idm-phone/show').get_json()['open'] is True
    app_module.current_project['is_pristine'] = False


def _phone_put(client, layer_id, idm, show):
    return client.put(f"/api/layer/{layer_id}?edited=1&seq=1&client=phone-t&show={show}", json={'idm': idm})


def _served_marks(client, layer_id):
    project = client.get('/api/project').get_json()
    layer = next(x for x in project['layers'] if x['id'] == layer_id)
    return (layer.get('idm') or {}).get('marks')


def test_a_phone_save_made_for_another_show_is_refused(client):
    """2026-11-29: the phone queues its saves of a screen, and one still
    waiting, or on its way, when the computer opened another show landed
    on that show's screen of the same number. Each phone save names the
    show it was made for; one made for a show that is no longer open is
    refused and writes nothing. An undo, a redo, a group change and an
    edit stay on the same show; a show opened, File > New, a guide's show
    and a project put in place from outside are other shows."""
    lay = _layer(client)
    mark = {'modulesX': 1, 'modulesY': 1, 'marks': {'0,0,0,0': {'style': 'color', 'color': '#ff1a1a'}}}
    show = client.get('/api/project').headers['X-Project-Show']
    assert show
    assert _phone_put(client, lay['id'], mark, show).status_code == 200
    # the same show through an undo, a redo, a group change and an edit
    for reason in ('undo', 'redo', 'group'):
        client.put(f'/api/project?reason={reason}', json=client.get('/api/project').get_json())
        assert client.get('/api/project').headers['X-Project-Show'] == show, reason
    client.post('/api/canvas', json={'name': 'Canvas 2'})
    assert client.get('/api/project').headers['X-Project-Show'] == show
    # another show opened, with a screen of the same number
    other = client.get('/api/project').get_json()
    for layer in other['layers']:
        layer['name'] = 'Other'
        layer['idm'] = {'modulesX': 1, 'modulesY': 1, 'marks': {}}
    client.put('/api/project?reason=open', json=other)
    now = client.get('/api/project').headers['X-Project-Show']
    assert now and now != show
    r = _phone_put(client, lay['id'], dict(mark, marks={'1,0,0,0': {'style': 'x', 'color': '#ff1a1a'}}), show)
    assert r.status_code == 409
    assert r.get_json() == {'error': 'The computer opened another show, so this change was not saved.',
                            'showChanged': True}
    assert not _served_marks(client, lay['id'])
    # a save made for the show that is open goes through
    assert _phone_put(client, lay['id'], mark, now).status_code == 200
    assert _served_marks(client, lay['id']) == mark['marks']
    # File > New, a guide's show and its end, a project from outside: each another show
    seen = {now}
    for go in (lambda: client.post('/api/project/new?reason=new'),
               lambda: client.put('/api/project?reason=guide', json=client.get('/api/project').get_json()),
               lambda: client.put('/api/project?reason=guide_end', json=client.get('/api/project').get_json()),
               lambda: client.put('/api/project', json=client.get('/api/project').get_json())):
        go()
        token = client.get('/api/project').headers['X-Project-Show']
        assert token not in seen
        seen.add(token)
    # a page that connects hears which show it is, right after the show
    sock = app_module.socketio.test_client(app_module.app)
    try:
        got = [m for m in sock.get_received() if m['name'] in ('project_data', 'project_show')]
        assert [m['name'] for m in got] == ['project_data', 'project_show'], got
        assert got[1]['args'][0] == {'show': client.get('/api/project').headers['X-Project-Show']}
    finally:
        sock.disconnect()
    # the computer's own saves name no show and are never refused for one
    lay = _layer(client)
    assert client.put(f"/api/layer/{lay['id']}", json={'idm': mark}).status_code == 200


def test_a_phone_save_on_a_locked_screen_is_refused_with_why(client):
    """A locked screen never changes. The phone checks before it saves, but
    a lock put on while its save waited its turn was let through: a save
    of the marks alone on a locked screen, or one a half-locked group
    holds, is refused with the designer's own words, and nothing of it is
    written. The computer's whole-screen saves (its lock switch among
    them) are unchanged."""
    lay = _layer(client, name='Wall A')
    mark = {'modulesX': 1, 'modulesY': 1, 'marks': {'0,0,0,0': {'style': 'color', 'color': '#ff1a1a'}}}
    show = client.get('/api/project').headers['X-Project-Show']
    assert client.put(f"/api/layer/{lay['id']}", json={'locked': True}).status_code == 200
    r = _phone_put(client, lay['id'], mark, show)
    assert r.status_code == 409
    assert r.get_json() == {'error': 'Wall A is locked. Unlock it to change it.', 'locked': True}
    assert not _served_marks(client, lay['id'])
    # with no show named too (a phone that has not heard which show is open)
    r = client.put(f"/api/layer/{lay['id']}", json={'idm': mark})
    assert r.status_code == 409 and r.get_json()['locked'] is True
    # unlocked from the computer, the phone's save goes through
    assert client.put(f"/api/layer/{lay['id']}", json={'locked': False}).status_code == 200
    assert _phone_put(client, lay['id'], mark, show).status_code == 200
    assert _served_marks(client, lay['id']) == mark['marks']
    # a group half locked holds its free members, named in the words
    b = _layer(client, name='Wall B')
    c = _layer(client, name='Wall C')
    gid = 'g-test'
    app_module.current_project.setdefault('groups', []).append(
        {'id': gid, 'name': 'Pair', 'layer_ids': [lay['id'], b['id'], c['id']]})
    for layer in app_module.current_project['layers']:
        if layer['id'] in (lay['id'], b['id'], c['id']):
            layer['group_id'] = gid
        if layer['id'] in (b['id'], c['id']):
            layer['locked'] = True
    r = _phone_put(client, lay['id'], dict(mark, marks={}), show)
    assert r.status_code == 409
    assert r.get_json()['error'] == 'Wall B and Wall C are locked. Unlock them to change them.'
    assert _served_marks(client, lay['id']) == mark['marks']
    # the whole group locked: each member is locked itself
    for layer in app_module.current_project['layers']:
        if layer['id'] == lay['id']:
            layer['locked'] = True
    r = _phone_put(client, b['id'], mark, show)
    assert r.get_json()['error'] == 'Wall B is locked. Unlock it to change it.'
    # a screen that is gone: the route's own answer, as before
    assert _phone_put(client, 9999, mark, show).status_code == 404


def test_nothing_of_the_swap_list_prints_or_exports():
    """The binder and the exports never read the marks or their checkboxes."""
    js = os.path.join(ROOT, 'src', 'static', 'js')
    names = [n for n in os.listdir(js) if n.startswith(('app-binder', 'app-export', 'app-pull', 'app-obj'))]
    assert names
    # a layer's idm block, a mark's checkbox, the list's rows
    reads = re.compile(r"\.idm\b|\bidm\.|\.swapped\b|'swapped'|idmMarkGroups|idm-core")
    for n in names:
        with open(os.path.join(js, n), encoding='utf-8') as fh:
            text = fh.read()
        assert not reads.search(text), (n, reads.search(text).group(0))
    for n in ('routes_export.py', 'pull_sheet.py', 'routes_pull_sheet.py', 'resolume_geometry.py', 'scr_project.py'):
        with open(os.path.join(ROOT, 'src', n), encoding='utf-8') as fh:
            text = fh.read()
        assert not reads.search(text), (n, reads.search(text).group(0))


def test_the_qr_encoder_is_credited_in_the_notices():
    """qr-code.js follows an MIT-licensed library in part: its header keeps
    the copyright line and the permission notice, and THIRD-PARTY-NOTICES
    (built by scripts/build_third_party_notices.py) lists it."""
    with open(os.path.join(ROOT, 'src', 'static', 'js', 'qr-code.js'), encoding='utf-8') as fh:
        head = fh.read(4000)
    assert 'Copyright (c) Project Nayuki.' in head
    assert 'The above copyright notice and this permission notice shall be' in head
    with open(os.path.join(ROOT, 'THIRD-PARTY-NOTICES'), encoding='utf-8') as fh:
        notices = fh.read()
    block = notices[notices.index('(src/static/js/qr-code.js)'):][:400]
    assert 'Copyright (c) Project Nayuki.' in block and 'License: MIT' in block, block


# ── 2. In the browser ─────────────────────────────────────────────────────

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_idm_field_highlight import (  # noqa: E402
    _new_page, reset_project, set_layout, served_idm, marks_of, hl, served_field, open_output, pixel,
    wait_layers, open_tab,
)


@pytest.fixture(scope="module", autouse=True)
def _restore_server_project(server_project_guard):
    """Leave the shared server project exactly as this module found it
    (see conftest.server_project_guard)."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = _new_page(pw_browser, e2e_server)
    pg.route('**/api/native-dialog/**', lambda route: route.fulfill(
        status=200, content_type='application/json', body='{"ok": false, "cancelled": true}'))
    yield pg
    context.close()


def open_phone(pw_browser, base, scheme='light', size=(390, 844)):
    context = pw_browser.new_context(viewport={'width': size[0], 'height': size[1]}, is_mobile=True,
                                     has_touch=True, device_scale_factor=2, color_scheme=scheme)
    ph = context.new_page()
    ph._errors = []
    ph.on('pageerror', lambda err: ph._errors.append(str(err)))
    ph.goto(base.rstrip('/') + '/idm-phone', wait_until='domcontentloaded')
    ph.wait_for_function("() => window.idmPhone && window.idmPhone.S.connected && window.idmPhone.app.project",
                         timeout=15000)
    return context, ph


def phone_hl(ph):
    return ph.evaluate("""() => {
        const p = window.idmPhone.app.project, h = p && p.idmHighlight;
        if (!h) return null;
        const l = p.layers.find(x => x.id === h.layerId);
        return [l ? l.name : null, h.key];
    }""")


def phone_rows(ph):
    return ph.evaluate("""() => Array.from(document.querySelectorAll('#ph-list .ph-row')).map(r => ({
        key: r.dataset.phKey, text: r.querySelector('.ph-row-text').firstChild.textContent,
        where: r.querySelector('.ph-row-where').textContent,
        ticked: r.querySelector('input').checked}))""")


def tab_rows(pg):
    return pg.evaluate("""() => Array.from(document.querySelectorAll('#idm-list .idm-row')).map(r => ({
        key: r.dataset.idmKey, text: r.querySelector('.idm-row-text').textContent,
        ids: r.querySelector('.idm-row-id').textContent,
        ticked: r.querySelector('input[data-idm-swap]').checked}))""")


def history_index(pg):
    return pg.evaluate("() => window.app.historyIndex")


def toast_text(ph):
    return ph.inner_text('#ph-toast')


def toast_clear_of(ph, sel):
    """The phone's note on show sits wholly above `sel` (a bottom button)."""
    return ph.evaluate("""(sel) => {
        const t = document.getElementById('ph-toast').getBoundingClientRect();
        const b = document.querySelector(sel).getBoundingClientRect();
        return document.getElementById('ph-toast').classList.contains('show') && t.height > 0
            && t.bottom <= b.top && t.top >= 0;
    }""", sel)


def open_swap(ph):
    """The swap list's own screen, from the header's button."""
    ph.tap('#ph-swap-open')
    ph.wait_for_selector('#ph-swap-sheet', state='visible')


def open_options(ph):
    """The swap list's options, from its Options button."""
    if ph.get_attribute('#ph-swap-options', 'aria-expanded') == 'false':
        ph.tap('#ph-swap-options')
    ph.wait_for_selector('#ph-swap-panel', state='visible')


def close_options(ph):
    if ph.get_attribute('#ph-swap-options', 'aria-expanded') == 'true':
        ph.tap('#ph-swap-options')
    ph.wait_for_selector('#ph-swap-panel', state='hidden')


def next_tap(ph):
    """Long enough after a tap that the next one at its spot is a new one,
    not the second half of a double tap (phone-page.js oneTap)."""
    ph.wait_for_timeout(100 + ph.evaluate("() => (window.idmPhone || window.fiberPhone).TAP.ms"))


def swap_off(pg):
    """Swap mode and Whole wall off, whatever a test left on: the show's
    reset keeps them, so they would reach the next test."""
    pg.evaluate("""() => fetch('/api/project/idm-swap', {method: 'PUT', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({swap: {on: false, color: '#ffffff'}, origin: 'test'})})""")
    settled(pg, lambda: pg.evaluate("() => window.app.project.idmSwap"), lambda v: not v or not (v['on'] or v.get('whole')))


def close_swap(ph):
    ph.tap('#ph-swap-close')
    ph.wait_for_selector('#ph-swap-sheet', state='hidden')


def open_menu(ph):
    """The menu's own screen, from the header's button."""
    ph.tap('#ph-menu-open')
    ph.wait_for_selector('#ph-menu-sheet', state='visible')


def close_menu(ph):
    ph.tap('#ph-menu-close')
    ph.wait_for_selector('#ph-menu-sheet', state='hidden')


def test_the_phone_page_fits_a_phone_and_drives_the_wall(page, e2e_server, pw_browser):
    cid = reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    out = open_output(page, cid)
    c1, ph = open_phone(pw_browser, e2e_server)
    c2, ph2 = open_phone(pw_browser, e2e_server)
    try:
        assert ph.is_visible('#ph-controls') and not ph.is_visible('#ph-message')
        assert ph.inner_text('#ph-place') == 'No module highlighted'
        # the first arrow starts on the first module, the next steps one module
        ph.tap('[data-ph-move="down"]')
        assert settled(page, lambda: hl(page), lambda v: v == ['IdmA', '0,0,0,0']) == ['IdmA', '0,0,0,0']
        ph.tap('[data-ph-move="right"]')
        assert settled(page, lambda: hl(page), lambda v: v == ['IdmA', '0,0,1,0']) == ['IdmA', '0,0,1,0']
        # where it is first, then the screen and the IDs
        assert ph.inner_text('#ph-place') == 'Col 1, Row 1 · Top right module'
        assert ph.inner_text('#ph-ids') == 'IdmA · Cabinet A1 · Module B1'
        # one cabinet a step
        ph.tap('[data-ph-step="cabinet"]')
        ph.tap('[data-ph-move="down"]')
        assert settled(page, lambda: hl(page), lambda v: v == ['IdmA', '0,1,1,0']) == ['IdmA', '0,1,1,0']
        ph.tap('[data-ph-step="module"]')
        # the second phone follows
        assert settled(ph2, lambda: phone_hl(ph2), lambda v: v == ['IdmA', '0,1,1,0']) == ['IdmA', '0,1,1,0']
        assert ph2.inner_text('#ph-place') == 'Col 1, Row 2 · Top right module'
        assert ph2.inner_text('#ph-ids') == 'IdmA · Cabinet A2 · Module B1'
        # the wall output outlines it, steadily: cabinet (0,1) module (1,0)
        # is x 64..128, y 128..192, a black band at its left edge, on it
        settled(out, lambda: pixel(out, 66, 160), lambda v: v == [0, 0, 0])
        seen = set()
        for _ in range(12):
            seen.add((tuple(pixel(out, 66, 160) or ()), tuple(pixel(out, 96, 160) or ())))
            out.wait_for_timeout(80)
        assert len(seen) == 1, seen
        edge, middle = seen.pop()
        assert edge == (0, 0, 0) and middle != (0, 0, 0), (edge, middle)
        # the tab moves it: the phones follow
        page.evaluate("""() => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
            window.app._idmSetHighlight(a.id, '1,0,0,1'); }""")
        assert settled(ph, lambda: phone_hl(ph), lambda v: v == ['IdmA', '1,0,0,1']) == ['IdmA', '1,0,0,1']
        # Mark: the module is marked on the server, on the tab, on the other phone
        h0 = history_index(page)
        ph.tap('#ph-mark')
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,0,1' in v['marks'])
        assert got['marks']['1,0,0,1'] == {'style': 'color', 'color': '#ff1a1a'}, got
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,0,1' in v)
        # one undo step on the computer
        assert settled(page, lambda: history_index(page), lambda v: v == h0 + 1) == h0 + 1
        assert settled(ph2, lambda: [r['key'] for r in phone_rows(ph2)], lambda v: v == ['1,0,0,1']) == ['1,0,0,1']
        assert ph.inner_text('#ph-state') == 'Marked'
        assert ph.inner_text('#ph-mark') == 'Clear mark'
        # the wall shows the mark (red) in the middle of the highlighted module
        settled(out, lambda: pixel(out, 160, 96), lambda v: v and v[0] > 200 and v[1] < 60 and v[2] < 60)
        # the phone's own Undo takes it back
        ph.tap('#ph-undo')
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and v['marks'] == {})
        assert got['marks'] == {}, got
        assert 'Undone: Mark Module' in toast_text(ph)
        # above the Undo and Redo pair, never over their words (1.7.0 QA)
        assert toast_clear_of(ph, '#ph-undo') and toast_clear_of(ph, '#ph-redo')
        # a mark from the phone undone on the computer
        ph.tap('#ph-mark')
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,0,1' in v)
        page.evaluate("() => window.app.undo()")
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and v['marks'] == {})
        assert got['marks'] == {}, got
        settled(ph, lambda: phone_rows(ph), lambda v: v == [])
        # then the phone's Undo leaves the screen alone: it changed elsewhere
        ph.tap('#ph-undo')
        assert 'changed on another device' in toast_text(ph)
        # the field from the phone's menu reaches the server and the tab
        open_menu(ph)
        ph.tap('[data-ph-field="#00ff00"]')
        assert settled(page, lambda: (served_field(page) or {}).get('color'), lambda v: v == '#00ff00') == '#00ff00'
        settled(page, lambda: page.evaluate("() => window.app._idmFieldNow().color"), lambda v: v == '#00ff00')
        assert settled(ph2, lambda: ph2.get_attribute('[data-ph-field="#00ff00"]', 'aria-pressed'),
                       lambda v: v == 'true') == 'true'
        # Clear highlight, in the menu too
        ph.tap('#ph-clear')
        assert settled(page, lambda: hl(page), lambda v: v is None) is None
        close_menu(ph)
        assert not ph._errors and not ph2._errors, (ph._errors, ph2._errors)
    finally:
        page.evaluate("() => window.app._idmSetField({color: '#ffffff'})")
        c1.close()
        c2.close()
        out.close()


FIT_JS = """() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const doc = document.documentElement;
    const out = {vw, vh, scrollW: doc.scrollWidth, scrollH: doc.scrollHeight, outside: [], small: [], pad: []};
    document.querySelectorAll('#ph-controls button, .ph-top button').forEach(b => {
        if (!b.offsetParent) return;
        const r = b.getBoundingClientRect();
        const name = (b.getAttribute('aria-label') || b.textContent).trim();
        if (r.left < 0 || r.top < 0 || r.right > vw + 0.5 || r.bottom > vh + 0.5) out.outside.push(name);
        if (r.height < 44 || r.width < 44) out.small.push([name, Math.round(r.width), Math.round(r.height)]);
    });
    document.querySelectorAll('.ph-pad button').forEach(b => {
        const r = b.getBoundingClientRect();
        out.pad.push([Math.round(r.width), Math.round(r.height)]);
    });
    return out;
}"""


@pytest.mark.parametrize('size', [(390, 844), (375, 667)])
def test_the_main_screen_fills_a_phone_in_dark_with_the_swap_list_on_its_own(page, e2e_server, pw_browser, size):
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0', '1,0,1,1'])
    # the phone itself set to light: the page is dark all the same
    ctx, ph = open_phone(pw_browser, e2e_server, scheme='light', size=size)
    try:
        assert ph.evaluate("() => document.documentElement.dataset.theme") == 'dark'
        assert ph.evaluate("() => getComputedStyle(document.body).backgroundColor") == 'rgb(21, 22, 24)'
        ph.tap('[data-ph-move="right"]')
        settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA')
        ph.wait_for_timeout(200)
        fit = ph.evaluate(FIT_JS)
        # no scrolling either way, every control on the screen, finger sized
        assert fit['scrollH'] <= fit['vh'] and fit['scrollW'] <= fit['vw'], fit
        assert fit['outside'] == [] and fit['small'] == [], fit
        # the arrows and Mark take the room the rest leaves
        assert len(fit['pad']) == 5 and all(w >= 100 and h >= 80 for w, h in fit['pad']), fit
        # the canvas control is in the menu, naming the canvas
        assert not ph.is_visible('#ph-canvas-next')
        open_menu(ph)
        assert ph.is_visible('#ph-canvas-next') and ph.inner_text('#ph-canvas-name')
        close_menu(ph)
        # the swap list is not on the main screen; its button counts the marks
        assert not ph.is_visible('#ph-list')
        assert ph.inner_text('#ph-swap-open') == 'Swap list (2)'
        open_swap(ph)
        sheet = ph.evaluate("""() => { const r = document.getElementById('ph-swap-sheet').getBoundingClientRect();
            return [r.left, r.top, r.width, r.height, window.innerWidth, window.innerHeight]; }""")
        assert sheet[:2] == [0, 0] and sheet[2] == sheet[4] and sheet[3] == sheet[5], sheet
        assert ph.get_attribute('#ph-app', 'aria-hidden') == 'true'
        assert len(phone_rows(ph)) == 2
        rows = ph.evaluate("""() => Array.from(document.querySelectorAll('#ph-list .ph-row'))
            .map(r => Math.round(r.getBoundingClientRect().height))""")
        assert all(h >= 56 for h in rows), rows
        assert ph.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth")
        close_swap(ph)
        assert ph.get_attribute('#ph-app', 'aria-hidden') is None
        # the phone's own back gesture closes it too
        open_swap(ph)
        ph.go_back()
        ph.wait_for_selector('#ph-swap-sheet', state='hidden')
        assert ph.is_visible('#ph-controls') and ph.url.endswith('/idm-phone')
        # light if picked, kept on this phone through a reload
        ph.tap('#ph-theme')
        assert ph.evaluate("() => document.documentElement.dataset.theme") == 'light'
        assert ph.evaluate("() => getComputedStyle(document.body).backgroundColor") == 'rgb(244, 244, 245)'
        ph.reload(wait_until='domcontentloaded')
        ph.wait_for_function("() => window.idmPhone && window.idmPhone.S.connected", timeout=15000)
        assert ph.evaluate("() => document.documentElement.dataset.theme") == 'light'
        ph.tap('#ph-theme')
        assert ph.evaluate("() => document.documentElement.dataset.theme") == 'dark'
        assert ph.evaluate("() => localStorage.getItem('lrdIdmPhoneTheme')") == 'dark'
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


MENU_JS = """() => {
    const inside = (sel, host) => !!document.querySelector(host + ' ' + sel);
    const jumps = ['#ph-next-screen', '#ph-canvas-next', '#ph-clear', '[data-ph-field]', '#ph-clear-marks'];
    const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
    return {
        main: jumps.filter(sel => inside(sel, '#ph-app')),
        menu: jumps.filter(sel => inside(sel, '#ph-menu-sheet')),
        colors: Array.from(document.querySelectorAll('#ph-menu-sheet [data-ph-field]')).map(b => b.getAttribute('aria-label')),
        mainButtons: Array.from(document.querySelectorAll('#ph-controls button')).map(b => (b.getAttribute('aria-label') || b.textContent).trim()),
        top: Array.from(document.querySelectorAll('.ph-top button')).filter(b => !b.hidden).map(b => b.id),
        pad: Array.from(document.querySelectorAll('.ph-pad button')).map(box),
    };
}"""


SWAP_PAGE_JS = """() => {
    const box = (sel) => { const e = document.querySelector(sel); if (!e || !e.offsetParent) return null;
        const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
    const s = document.getElementById('ph-swap-scroll');
    return {vw: innerWidth, vh: innerHeight, scroll: box('#ph-swap-scroll'), first: box('#ph-list .ph-row'),
        back: box('#ph-swap-close'), title: box('#ph-swap-title'), options: box('#ph-swap-options'),
        status: box('#ph-swap-status'), undo: box('#ph-swap-undo'), redo: box('#ph-swap-redo'),
        titleCut: (e => e.scrollWidth > e.clientWidth)(document.getElementById('ph-swap-title')),
        at: s.scrollTop, end: s.scrollHeight - s.clientHeight, pageAt: scrollY,
        wide: document.documentElement.scrollWidth > innerWidth || s.scrollWidth > s.clientWidth};
}"""


# The size, and the share of the page the list had with the settings above
# it (2026-12-22, two screens): no whole row on a phone on its side.
@pytest.mark.parametrize('size, was', [((390, 844), 0.49), ((320, 568), 0.24), ((430, 932), 0.55),
                                       ((568, 320), 0.05), ((844, 390), 0.04)])
def test_the_swap_list_is_its_rows_with_the_settings_behind_options(page, e2e_server, pw_browser, size, was):
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    # a long list: every module of IdmA's 3 x 2 cabinets
    put_marks(page, 'IdmA', 2, 2, [f'{c},{r},{x},{y}' for c in range(3) for r in range(2) for x in range(2) for y in range(2)])
    ctx, ph = open_phone(pw_browser, e2e_server, size=size)
    try:
        open_swap(ph)
        # closed: the rows start right under the title, nothing else above
        got = ph.evaluate(SWAP_PAGE_JS)
        assert ph.get_attribute('#ph-swap-options', 'aria-expanded') == 'false'
        assert ph.get_attribute('#ph-swap-options', 'aria-controls') == 'ph-swap-panel'
        assert ph.inner_text('#ph-swap-options') == 'Options'
        assert not ph.is_visible('#ph-swap-panel') and got['status'] is None, got
        share = (got['scroll'][3] - got['scroll'][1]) / got['vh']
        assert share >= 0.75 and share > was + 0.25, (share, was)
        assert got['first'][1] - got['back'][3] <= 60, got
        assert not got['wide'] and not got['titleCut'], got
        # the title stays in the bar, whatever the font
        assert got['title'][1] >= got['back'][1] and got['title'][3] <= got['back'][3], got
        # Options is on the right of the title; every button a finger's size
        assert got['back'][2] <= got['title'][0] and got['title'][2] <= got['options'][0], got
        for name in ('back', 'options', 'undo', 'redo'):
            l, t, r, b = got[name]
            assert r - l >= 44 and b - t >= 44 and l >= 0 and r <= got['vw'] and b <= got['vh'], (name, got)
        # the rows scroll to the last; the bars stay put
        ph.evaluate("() => { document.getElementById('ph-swap-scroll').scrollTop = 1e6; }")
        end = ph.evaluate(SWAP_PAGE_JS)
        assert end['at'] == pytest.approx(end['end'], abs=1) and end['at'] > 300 and end['pageAt'] == 0, end
        assert [end[k] for k in ('back', 'options', 'undo', 'redo')] == [got[k] for k in ('back', 'options', 'undo', 'redo')]
        assert ph.evaluate("""() => document.getElementById('ph-clear-list').getBoundingClientRect().bottom
            <= document.getElementById('ph-swap-scroll').getBoundingClientRect().bottom""")
        # open: at the top of the settings; closed: the rows where they stood
        ph.evaluate("() => { document.getElementById('ph-swap-scroll').scrollTop = 333; }")
        ph.tap('#ph-swap-options')
        assert ph.get_attribute('#ph-swap-options', 'aria-expanded') == 'true'
        assert ph.evaluate(SWAP_PAGE_JS)['at'] == 0
        sizes = ph.evaluate("""() => Array.from(document.querySelectorAll('#ph-swap-panel button')).map(b => {
            const r = b.getBoundingClientRect(); return [b.textContent.trim(), r.width, r.height, r.left, r.right]; })""")
        assert len(sizes) == 12, sizes
        assert all(w >= 44 and h >= 44 and l >= 0 and r <= size[0] for _, w, h, l, r in sizes), sizes
        # the last of them can be reached
        ph.tap('[data-ph-rows="top"]')
        ph.tap('#ph-swap-options')
        assert ph.get_attribute('#ph-swap-options', 'aria-expanded') == 'false'
        assert ph.evaluate(SWAP_PAGE_JS)['at'] == 333
        # read from the back: one small line says so, and opens the options
        ph.tap('#ph-swap-options')
        ph.tap('[data-ph-side="back"]')
        assert not ph.is_visible('#ph-swap-status')
        ph.tap('#ph-swap-options')
        assert ph.inner_text('#ph-swap-status') == 'From the back'
        line = ph.evaluate(SWAP_PAGE_JS)
        assert line['status'][3] - line['status'][1] >= 44
        assert line['status'][1] >= line['options'][3] and line['status'][3] <= line['scroll'][1], line
        assert line['scroll'][1] - got['scroll'][1] <= 38, line
        assert (line['scroll'][3] - line['scroll'][1]) / line['vh'] >= 0.65, line
        # with everything on it takes no more room, and is never cut
        ph.evaluate("() => window.idmPhone.setSwap({on: true, whole: true})")
        settled(page, lambda: page.evaluate("() => (window.app.project.idmSwap || {}).whole"), lambda v: v is True)
        assert ph.inner_text('#ph-swap-status') == 'From the back · Swap mode on · Whole wall on'
        assert ph.evaluate(SWAP_PAGE_JS)['scroll'] == line['scroll']
        assert ph.evaluate("""() => { const e = document.getElementById('ph-swap-status'), b = e.getBoundingClientRect();
            const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect();
            return t.top >= b.top && t.bottom <= b.bottom && t.left >= b.left && t.right <= b.right; }""")
        ph.tap('#ph-swap-status')
        ph.wait_for_selector('#ph-swap-panel', state='visible')
        # closed again the next time the list opens
        close_swap(ph)
        open_swap(ph)
        assert ph.get_attribute('#ph-swap-options', 'aria-expanded') == 'false' and not ph.is_visible('#ph-swap-panel')
        # and after a reload, which keeps Back and what is on
        open_options(ph)
        ph.reload(wait_until='domcontentloaded')
        ph.wait_for_function("() => window.idmPhone && window.idmPhone.S.connected && window.idmPhone.app.project", timeout=15000)
        open_swap(ph)
        assert not ph.is_visible('#ph-swap-panel')
        assert ph.inner_text('#ph-swap-status') == 'From the back · Swap mode on · Whole wall on'
        # Undo and its note, wherever the pair stands
        ph.evaluate("() => window.idmPhone.setSwap({on: false})")
        assert settled(ph, lambda: ph.is_enabled('#ph-swap-undo'), lambda v: v) is True
        next_tap(ph)
        ph.tap('#ph-swap-undo')
        assert settled(ph, lambda: ph.inner_text('#ph-swap-status'), lambda v: 'Swap mode on' in v)
        note = ph.evaluate("""() => { const r = document.getElementById('ph-toast').getBoundingClientRect();
            return [document.getElementById('ph-toast').classList.contains('show'), r.top, r.bottom]; }""")
        assert note[0] and note[1] >= 0 and note[2] <= size[1], note
        # an empty list: its one line under the title
        ph.evaluate("() => window.idmPhone.setSwap({on: false, whole: false})")
        settled(page, lambda: page.evaluate("() => window.app.project.idmSwap"), lambda v: not v or not (v['on'] or v.get('whole')))
        put_marks(page, 'IdmA', 2, 2, [])
        assert settled(ph, lambda: ph.inner_text('#ph-list'), lambda t: 'No marks yet' in t)
        assert ph.inner_text('#ph-swap-status') == 'From the back'
        open_options(ph)
        assert not ph.is_visible('#ph-rows-from')
        assert not ph._errors, ph._errors
    finally:
        ctx.close()
        swap_off(page)
        page.evaluate("() => window.app._idmSetField({rowsFrom: {}})")


@pytest.mark.parametrize('size', [(390, 844), (568, 320)])
def test_the_swap_mode_tag_opens_the_options_at_its_switch(page, e2e_server, pw_browser, size):
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0', '1,0,1,1'])
    ctx, ph = open_phone(pw_browser, e2e_server, size=size)
    try:
        for patch, sel in (({'on': True, 'whole': False}, '[data-ph-swap="on"]'),
                           ({'on': False, 'whole': True}, '[data-ph-whole="on"]')):
            ph.evaluate("(p) => window.idmPhone.setSwap(p)", patch)
            settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: v)
            ph.tap('#ph-swap-tag')
            ph.wait_for_selector('#ph-swap-panel', state='visible')
            assert ph.get_attribute('#ph-swap-options', 'aria-expanded') == 'true'
            assert ph.evaluate("(s) => document.activeElement === document.querySelector(s)", sel), sel
            assert ph.evaluate("""(s) => { const r = document.querySelector(s).getBoundingClientRect(),
                b = document.getElementById('ph-swap-scroll').getBoundingClientRect();
                return r.top >= b.top - 1 && r.bottom <= b.bottom + 1; }""", sel), sel
            # turned off right there
            next_tap(ph)
            ph.tap(sel.replace('"on"', '"off"'))
            settled(page, lambda: page.evaluate("() => window.app.project.idmSwap"),
                    lambda v: not v or not (v['on'] or v.get('whole')))
            close_swap(ph)
            assert not ph.is_visible('#ph-swap-tag')
        assert not ph._errors, ph._errors
    finally:
        ctx.close()
        swap_off(page)


def swipe(cdp, x, y0, y1):
    """One finger dragged up or down the screen."""
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y0}]})
    for i in range(1, 9):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove',
                                              'touchPoints': [{'x': x, 'y': y0 + (y1 - y0) * i / 8}]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


def pinch(ph, cdp):
    """Two fingers spread apart in the middle of the screen; the zoom after."""
    def touch(kind, apart):
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if apart is None else [
            {'x': 190, 'y': 400 - apart, 'id': 0}, {'x': 190, 'y': 400 + apart, 'id': 1}]})
    touch('touchStart', 40)
    for apart in range(50, 210, 10):
        touch('touchMove', apart)
    touch('touchEnd', None)
    ph.wait_for_timeout(300)
    return ph.evaluate("() => window.visualViewport.scale")


def test_the_phone_page_never_zooms(page, e2e_server, pw_browser):
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, [f'{c},{r},{x},{y}' for c in range(3) for r in range(2) for x in range(2) for y in range(2)])
    ctx, ph = open_phone(pw_browser, e2e_server)
    scale = lambda: ph.evaluate("() => window.visualViewport.scale")  # noqa: E731
    try:
        cdp = ctx.new_cdp_session(ph)
        limits = ph.get_attribute('meta[name="viewport"]', 'content')
        for part in ('initial-scale=1', 'minimum-scale=1', 'maximum-scale=1', 'user-scalable=no', 'viewport-fit=cover'):
            assert part in [p.strip() for p in limits.split(',')], limits
        # nothing on the page lets a pinch or a double tap zoom, the arrows
        # keep their hold, and no field is small enough for an iPhone to
        # zoom in to
        actions = ph.evaluate("""() => Array.from(new Set(Array.from(document.querySelectorAll('html, body, body *'))
            .map(e => (e.closest('.ph-pad .ph-btn') ? 'pad: ' : '') + getComputedStyle(e).touchAction))).sort()""")
        assert actions == ['pad: none', 'pan-x pan-y'], actions
        assert ph.evaluate("""() => Array.from(document.querySelectorAll('input, select, textarea'))
            .every(e => parseFloat(getComputedStyle(e).fontSize) >= 16)""")
        # a pinch, on the main screen and on the swap list
        assert pinch(ph, cdp) == 1
        open_swap(ph)
        assert pinch(ph, cdp) == 1
        # what an iPhone sends for a pinch is stopped; one finger is not
        got = ph.evaluate("""() => {
            const fire = (target, e) => { target.dispatchEvent(e); return e.defaultPrevented; };
            const row = document.querySelector('#ph-list .ph-row-text'), out = {};
            ['gesturestart', 'gesturechange', 'gestureend'].forEach(n => {
                out[n] = fire(row, new Event(n, {bubbles: true, cancelable: true})); });
            const touch = (id, y) => new Touch({identifier: id, target: row, clientX: 100 + 40 * id, clientY: y});
            const move = (n) => new TouchEvent('touchmove', {bubbles: true, cancelable: true,
                touches: Array.from({length: n}, (_, i) => touch(i, 300)), changedTouches: [touch(0, 300)]});
            out.one = fire(row, move(1)); out.two = fire(row, move(2));
            return out;
        }""")
        assert got == {'gesturestart': True, 'gesturechange': True, 'gestureend': True, 'one': False, 'two': True}, got
        # one finger scrolls the list
        swipe(cdp, 120, 600, 250)
        assert settled(ph, lambda: ph.evaluate(SWAP_PAGE_JS)['at'], lambda v: v > 150) > 150
        # (once it has come to rest: set back to the top any sooner, the
        # rest of the swipe scrolls it on)
        ph.evaluate("""async () => { const s = document.getElementById('ph-swap-scroll');
            for (let last = -1, still = 0; still < 10; still = s.scrollTop === last ? still + 1 : 0, last = s.scrollTop)
                await new Promise(r => setTimeout(r, 30));
            s.scrollTop = 0; }""")
        assert ph.evaluate(SWAP_PAGE_JS)['at'] == 0
        # fast double taps, on the title, a heading, a row and Options: no
        # zoom, and each tap counts
        for sel in ('#ph-swap-title', '#ph-list .ph-group-name'):
            x, y = ph.evaluate("""(s) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(s));
                const b = r.getBoundingClientRect(); return [b.left + 10, b.top + b.height / 2]; }""", sel)
            ph.touchscreen.tap(x, y)
            ph.touchscreen.tap(x, y)
            ph.wait_for_timeout(350)
            assert scale() == 1, sel
        assert len(phone_rows(ph)) == 24
        ph.tap('#ph-swap-options')
        ph.tap('#ph-swap-options')
        assert not ph.is_visible('#ph-swap-panel') and scale() == 1
        for key in ('1,0,0,0', '0,0,0,0'):
            ph.tap(f'#ph-list .ph-row[data-ph-key="{key}"] input')
        assert settled(page, lambda: len(marks_of(page, 'IdmA')), lambda n: n == 22) == 22
        settled(ph, lambda: ph.evaluate("() => window.idmPhone.S.undo.length"), lambda n: n == 2)
        ph.tap('#ph-swap-undo')
        ph.tap('#ph-swap-undo')
        assert settled(page, lambda: len(marks_of(page, 'IdmA')), lambda n: n == 24) == 24
        ph.wait_for_timeout(350)
        assert scale() == 1
        # brought back zoomed in: the limits are set again, and left alone
        # by a browser that will not after a few tries
        tried = ph.evaluate("""async () => {
            const meta = document.querySelector('meta[name="viewport"]'), was = meta.content, seen = [];
            const watch = new MutationObserver(ms => ms.forEach(() => seen.push(meta.content)));
            watch.observe(meta, {attributes: true});
            let scale = 1.6;
            Object.defineProperty(visualViewport, 'scale', {configurable: true, get: () => scale});
            for (let i = 0; i < 6; i++) {
                visualViewport.dispatchEvent(new Event('resize'));
                await new Promise(r => setTimeout(r, 80));
            }
            const stuck = seen.length;
            scale = 1; visualViewport.dispatchEvent(new Event('resize'));
            scale = 1.6; window.dispatchEvent(new Event('pageshow'));
            await new Promise(r => setTimeout(r, 80));
            delete visualViewport.scale;
            watch.disconnect();
            return {stuck, again: seen.length - stuck, same: meta.content === was, touched: seen.length > 0};
        }""")
        assert tried == {'stuck': 6, 'again': 2, 'same': True, 'touched': True}, tried
        assert not ph._errors, ph._errors
        # (the same pinch does zoom a page without the guards, so it was a
        # real one above)
        ph.goto('data:text/html,<meta name="viewport" content="width=device-width, initial-scale=1"><p>Plain')
        assert pinch(ph, cdp) > 1.5
    finally:
        ctx.close()


def spot(ph, sel):
    x, y = ph.evaluate("""(s) => { const r = document.querySelector(s).getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2]; }""", sel)
    return x, y


def tap_window(ph, ms):
    ph.evaluate("(ms) => { (window.idmPhone || window.fiberPhone).TAP.ms = ms; }", ms)


def double_tap(ph, sel, at=None):
    """Two real taps at one spot, `at` or the middle of `sel`, one right
    after the other. The window is wide between them, so a slow machine's
    pace never decides the test, and back to its half second after; that half second is pinned in
    test_a_quick_double_tap_checks_one_module."""
    x, y = at or spot(ph, sel)
    ph.touchscreen.tap(x, y)
    tap_window(ph, 10000)
    ph.touchscreen.tap(x, y)
    ph.wait_for_timeout(300)
    tap_window(ph, 500)
    next_tap(ph)
    return x, y


def test_a_quick_double_tap_checks_one_module(page, e2e_server, pw_browser):
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    order = [f'{c},0,{x},{y}' for c in range(3) for x in range(2) for y in range(2)][:7]
    put_marks(page, 'IdmA', 2, 2, order)
    ctx, ph = open_phone(pw_browser, e2e_server)
    row = lambda key: f'#ph-list .ph-row[data-ph-key="{key}"] input'  # noqa: E731
    swapped = lambda: keys(swapped_phone(ph))  # noqa: E731
    open_keys = lambda: keys(phone_rows(ph))  # noqa: E731
    clicks = lambda: ph.evaluate("() => window.__taps.splice(0)")  # noqa: E731
    try:
        assert ph.evaluate("() => window.idmPhone.TAP") == {'ms': 500, 'px': 40}
        # every tap as the page is handed it, before the guard sees it
        ph.evaluate("""() => { window.__taps = []; window.addEventListener('click', e => {
            if (e.detail) window.__taps.push([Math.round(e.clientX), Math.round(e.clientY)]); }, true); }""")
        open_swap(ph)
        assert open_keys() == order
        clicks()
        # a row in the middle: the next one slides in and is left alone
        ph.evaluate("() => { window.__toast = 0; new MutationObserver(() => { window.__toast += 1; })"
                    ".observe(document.getElementById('ph-toast'), {childList: true}); }")
        double_tap(ph, row(order[2]))
        got = [c for c in clicks() if c]
        assert len(got) == 2 and got[0] == got[1], 'both taps reached the page, at one spot'
        assert swapped() == [order[2]] and open_keys() == [k for k in order if k != order[2]]
        assert ph.evaluate("() => window.__toast") == 0
        # it holds back that spot alone: two fast taps on two rows both count
        a, b = spot(ph, row(order[5])), spot(ph, row(order[0]))
        ph.touchscreen.tap(*a)
        tap_window(ph, 10000)
        ph.touchscreen.tap(*b)
        assert settled(ph, swapped, lambda v: len(v) == 3) == [order[0], order[5], order[2]]
        tap_window(ph, 500)
        # the same spot once the half second is over: it counts
        ph.wait_for_timeout(700)
        x, y = spot(ph, row(order[1]))
        ph.touchscreen.tap(x, y)
        assert settled(ph, swapped, lambda v: len(v) == 4)[0] == order[1]
        assert spot(ph, row(order[3])) == (x, y), 'the next row is where that one was'
        ph.wait_for_timeout(700)
        ph.touchscreen.tap(x, y)
        assert settled(ph, swapped, lambda v: len(v) == 5)[0] == order[3]
        # the last two rows: the last one, with Clear list sliding in, and
        # the only one
        for key in (order[6], order[4]):
            next_tap(ph)
            n = len(swapped())
            double_tap(ph, row(key))
            assert swapped()[0] == key and len(swapped()) == n + 1, key
            assert not ph.is_visible('#ph-confirm')
        assert open_keys() == []
        # the Swapped list: one unchecked, the one sliding in kept
        was = swapped()
        double_tap(ph, f'#ph-swapped-list .ph-row[data-ph-key="{was[1]}"] input')
        assert open_keys() == [was[1]] and swapped() == [k for k in was if k != was[1]]
        # one save each: the computer agrees
        assert settled(page, lambda: sorted(marks_of(page, 'IdmA')), lambda v: v == [was[1]]) == [was[1]]
        # a double tap on Undo is two undos: nothing slid under it
        double_tap(ph, '#ph-swap-undo')
        assert settled(ph, lambda: len(swapped()), lambda n: n == 6) == 6
        # Clear list: the confirm it opens is not answered by the second tap
        x, y = spot(ph, '#ph-clear-list')
        ph.evaluate("""([x, y]) => { const b = document.querySelector('.ph-confirm-box').style, s = document.getElementById('ph-confirm');
            s.hidden = false; const r = document.getElementById('ph-confirm-ok').getBoundingClientRect(); s.hidden = true;
            b.position = 'relative'; b.left = (x - r.left - r.width / 2) + 'px'; b.top = (y - r.top - r.height / 2) + 'px'; }""", [x, y])
        double_tap(ph, '#ph-clear-list')
        assert ph.is_visible('#ph-confirm') and len(swapped()) == 6
        ph.tap('#ph-confirm-cancel')
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


def test_the_double_tap_guard_holds_through_a_late_redraw_and_lets_a_keyboard_by(page, e2e_server, pw_browser):
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    order = [f'{c},0,{x},{y}' for c in range(3) for x in range(2) for y in range(2)]
    put_marks(page, 'IdmA', 2, 2, order[1:8])
    ctx, ph = open_phone(pw_browser, e2e_server)
    row = lambda key: f'#ph-list .ph-row[data-ph-key="{key}"] input'  # noqa: E731
    swapped = lambda: keys(swapped_phone(ph))  # noqa: E731
    try:
        open_swap(ph)
        # a wider window than a finger needs, so a slow machine's own pace
        # never decides the test; the half second itself is pinned above
        ph.evaluate("() => { window.idmPhone.TAP.ms = 3000; }")
        x, y = spot(ph, row(order[3]))
        ph.touchscreen.tap(x, y)
        assert settled(ph, swapped, lambda v: v) == [order[3]]
        ph.wait_for_timeout(3300)
        # the tap is long past; another device's mark slides the rows down,
        # and the row that came in under the finger is left alone
        page.evaluate("""([key]) => { const app = window.app, l = app.project.layers.find(x => x.name === 'IdmA');
            l.idm = JSON.parse(JSON.stringify(l.idm)); l.idm.marks[key] = {style: 'color', color: '#ff1a1a'};
            app.updateLayers([l], true, 'Marks'); }""", [order[0]])
        settled(ph, lambda: keys(phone_rows(ph)), lambda v: order[0] in v)
        ph.touchscreen.tap(x, y)
        ph.wait_for_timeout(200)
        assert swapped() == [order[3]]
        # a redraw that moves nothing starts no new wait
        ph.wait_for_timeout(3300)
        ph.evaluate("() => { window.idmPhone.render(); }")
        ph.touchscreen.tap(x, y)
        assert settled(ph, lambda: len(swapped()), lambda n: n == 2) == 2
        # no finger, no spot: the keyboard's Space and a screen reader's
        # press on the row that slid in both count, at once
        first = keys(phone_rows(ph))[:2]
        ph.focus(row(first[0]))
        ph.keyboard.press('Space')
        ph.evaluate("(s) => document.querySelector(s).click()", row(first[1]))
        assert settled(ph, lambda: len(swapped()), lambda n: n == 4) == 4
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


def test_a_redraw_leaves_the_keyboard_on_its_row(page, e2e_server, pw_browser):
    """The answer to a save, or another device's change, draws the swap
    list again. A keyboard or a screen reader standing on a row stays on
    it, and a Space pressed across the redraw still counts."""
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    order = [f'{c},0,{x},{y}' for c in range(3) for x in range(2) for y in range(2)]
    put_marks(page, 'IdmA', 2, 2, order[1:6])
    ctx, ph = open_phone(pw_browser, e2e_server)
    row = lambda key: f'#ph-list .ph-row[data-ph-key="{key}"] input'  # noqa: E731
    on = lambda: ph.evaluate("() => { const r = document.activeElement.closest('[data-ph-key]'); return r && r.dataset.phKey; }")  # noqa: E731
    swapped = lambda: keys(swapped_phone(ph))  # noqa: E731
    try:
        open_swap(ph)
        # a redraw with nothing new, and one while Space is held down
        ph.focus(row(order[2]))
        ph.evaluate("() => { window.idmPhone.render(); }")
        assert on() == order[2]
        ph.keyboard.down('Space')
        ph.evaluate("() => { window.idmPhone.render(); }")
        ph.keyboard.up('Space')
        assert settled(ph, swapped, lambda v: v) == [order[2]]
        # another device's mark puts a row above it
        ph.focus(row(order[4]))
        page.evaluate("""([key]) => { const app = window.app, l = app.project.layers.find(x => x.name === 'IdmA');
            l.idm = JSON.parse(JSON.stringify(l.idm)); l.idm.marks[key] = {style: 'color', color: '#ff1a1a'};
            app.updateLayers([l], true, 'Marks'); }""", [order[0]])
        settled(ph, lambda: keys(phone_rows(ph)), lambda v: order[0] in v)
        assert on() == order[4]
        # a box that shows what the show does not hold is put right
        ph.evaluate("(s) => { document.querySelector(s).checked = true; window.idmPhone.render(); }", row(order[5]))
        assert not ph.is_checked(row(order[5]))
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


def test_a_double_tap_on_the_swap_mode_tag_leaves_the_switch_alone(page, e2e_server, pw_browser):
    """The tag opens the options at the switch, which can come up right
    under the finger: a second quick tap there turns nothing off."""
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0', '1,0,1,1'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        ph.evaluate("() => window.idmPhone.setSwap({on: true})")
        settled(ph, lambda: ph.is_visible('#ph-swap-tag'), lambda v: v)
        double_tap(ph, '#ph-swap-tag')
        ph.wait_for_selector('#ph-swap-panel', state='visible')
        assert ph.evaluate("() => window.idmPhone.app.project.idmSwap.on") is True
        assert ph.get_attribute('[data-ph-swap="on"]', 'aria-pressed') == 'true'
        # one tap, once the half second is over
        ph.tap('[data-ph-swap="off"]')
        settled(ph, lambda: ph.evaluate("() => window.idmPhone.app.project.idmSwap.on"), lambda v: v is False)
        assert ph.get_attribute('[data-ph-swap="off"]', 'aria-pressed') == 'true'
        assert not ph._errors, ph._errors
    finally:
        ctx.close()
        swap_off(page)


def test_the_menu_holds_what_jumps_or_repaints_the_wall(page, e2e_server, pw_browser):
    """Owner, 2026-11-24: the main screen keeps the step switch, the
    arrows, Mark, Undo and Redo; Next screen, Change canvas, Clear
    highlight and the field colors (no Black since Swap mode) move to a menu
    opened from the top bar beside Swap list, so a thumb on the arrows
    never hits them, and the room they leave goes to the arrows and Mark."""
    two_canvases(page)
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        got = ph.evaluate(MENU_JS)
        assert got['main'] == [] and got['menu'] == ['#ph-next-screen', '#ph-canvas-next', '#ph-clear', '[data-ph-field]',
                                                     '#ph-clear-marks'], got
        assert got['colors'] == ['White', 'Red', 'Green', 'Blue'], got
        assert got['mainButtons'] == ['One module', 'One cabinet', 'Up', 'Left', 'Mark', 'Right', 'Down',
                                      'Undo', 'Redo'], got
        # Menu sits beside Swap list in the top bar
        assert got['top'][-2:] == ['ph-menu-open', 'ph-swap-open'], got
        assert ph.inner_text('#ph-menu-open') == 'Menu'
        # the arrows and Mark are bigger than the 1.7.0 betas' (about 120 x 96)
        assert len(got['pad']) == 5 and all(w >= 110 and h >= 120 for w, h in got['pad']), got
        assert not ph.is_visible('#ph-menu-sheet')
        open_menu(ph)
        assert ph.get_attribute('#ph-app', 'aria-hidden') == 'true'
        assert ph.inner_text('#ph-menu-where') == 'No module highlighted'
        # nothing highlighted: Clear highlight is gray
        assert ph.is_disabled('#ph-clear')
        # each control in the menu is finger sized and works from there
        sizes = ph.evaluate("""() => Array.from(document.querySelectorAll('#ph-menu-sheet button'))
            .filter(b => b.offsetParent).map(b => { const r = b.getBoundingClientRect(); return [b.id || b.getAttribute('aria-label'), r.width, r.height]; })""")
        assert all(w >= 44 and h >= 44 for _, w, h in sizes), sizes
        ph.tap('#ph-next-screen')
        assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA')[0] == 'IdmA'
        assert settled(ph, lambda: ph.inner_text('#ph-menu-where'), lambda v: 'IdmA' in v)\
            == 'Highlight on IdmA · Col 1, Row 1 · Whole cabinet'
        # Clear highlight takes it off the wall, then is gray again
        assert ph.is_enabled('#ph-clear')
        ph.tap('#ph-clear')
        assert settled(page, lambda: hl(page), lambda v: v is None) is None
        assert settled(ph, lambda: ph.is_disabled('#ph-clear'), lambda v: v) is True
        assert ph.inner_text('#ph-menu-where') == 'No module highlighted'
        ph.tap('#ph-next-screen')
        assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA')[0] == 'IdmA'
        assert ph.inner_text('#ph-canvas-name') == 'Main'
        ph.tap('#ph-canvas-next')
        assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmC') == ['IdmC', '0,0,0,0']
        assert settled(ph, lambda: ph.inner_text('#ph-canvas-name'), lambda v: v == 'Side') == 'Side'
        ph.tap('[data-ph-field="#0000ff"]')
        assert settled(page, lambda: (served_field(page) or {}).get('color'), lambda v: v == '#0000ff') == '#0000ff'
        assert ph.get_attribute('[data-ph-field="#0000ff"]', 'aria-pressed') == 'true'
        # Back returns to the controls; so does the phone's back gesture
        close_menu(ph)
        assert ph.is_visible('#ph-controls') and ph.get_attribute('#ph-app', 'aria-hidden') is None
        open_menu(ph)
        ph.go_back()
        ph.wait_for_selector('#ph-menu-sheet', state='hidden')
        assert ph.is_visible('#ph-controls') and ph.url.endswith('/idm-phone')
        # one canvas: Change canvas only names it
        reset_project(page)
        set_layout(page, 'IdmA', 2, 2)
        settled(ph, lambda: ph.evaluate("() => window.idmPhone.app.project.layers.length"), lambda v: v == 1)
        open_menu(ph)
        assert settled(ph, lambda: ph.is_enabled('#ph-canvas-next'), lambda v: v is False) is False
        assert ph.is_visible('#ph-canvas-one')
        # a message (no show reachable) closes the menu with the controls
        ph.evaluate("() => window.idmPhone.socket().disconnect()")
        ph.wait_for_selector('#ph-menu-sheet', state='hidden')
        assert not ph.is_visible('#ph-menu-open')
        ph.evaluate("() => window.idmPhone.socket().connect()")
        settled(ph, lambda: ph.is_visible('#ph-menu-open'), lambda v: v, 10000)
        assert not ph._errors, ph._errors
    finally:
        page.evaluate("() => window.app._idmSetField({color: '#ffffff'})")
        ctx.close()


def test_the_phone_page_is_dark_with_no_storage(e2e_server, pw_browser):
    """A phone that blocks storage (a private tab): dark, and the switch
    still works for the visit."""
    context = pw_browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
                                     color_scheme='light')
    context.add_init_script("""Object.defineProperty(window, 'localStorage', {configurable: true,
        get() { throw new Error('storage blocked'); }});""")
    ph = context.new_page()
    errors = []
    ph.on('pageerror', lambda err: errors.append(str(err)))
    try:
        ph.goto(e2e_server.rstrip('/') + '/idm-phone', wait_until='domcontentloaded')
        ph.wait_for_function("() => window.idmPhone && window.idmPhone.S.connected", timeout=15000)
        assert ph.evaluate("() => document.documentElement.dataset.theme") == 'dark'
        ph.tap('#ph-theme')
        assert ph.evaluate("() => document.documentElement.dataset.theme") == 'light'
        assert errors == [], errors
    finally:
        context.close()


def test_a_locked_screen_refuses_the_phone(page, e2e_server, pw_browser):
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    page.evaluate("""() => { const app = window.app, a = app.project.layers.find(x => x.name === 'IdmA');
        a.idm = {modulesX: 2, modulesY: 2, marks: {'0,0,0,0': {style: 'color', color: '#ff1a1a'}}};
        a.locked = true; app.updateLayers([a], true, 'Lock'); app._idmSetHighlight(a.id, '0,0,1,0'); }""")
    settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '0,0,0,0' in v['marks'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        settled(ph, lambda: ph.evaluate("() => window.idmPhone.app.project.layers.find(x => x.name === 'IdmA').locked"),
                lambda v: v is True)
        ph.tap('#ph-mark')
        assert 'IdmA is locked. Unlock it to change it.' in toast_text(ph)
        open_swap(ph)
        ph.tap('#ph-list .ph-swap input')
        ph.wait_for_timeout(300)
        assert served_idm(page, 'IdmA')['marks'] == {'0,0,0,0': {'style': 'color', 'color': '#ff1a1a'}}
        assert phone_rows(ph)[0]['ticked'] is False
    finally:
        page.evaluate("""() => { const app = window.app, a = app.project.layers.find(x => x.name === 'IdmA');
            a.locked = false; app.updateLayers([a], true, 'Unlock'); }""")
        ctx.close()


def test_the_phone_follows_the_show_and_says_when_there_is_none(page, e2e_server, pw_browser):
    reset_project(page)
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        assert ph.is_visible('#ph-controls')
        # every screen hidden: nothing to step through
        page.evaluate("""() => { const app = window.app;
            app.project.layers.forEach(l => { l.visible = false; });
            app.updateLayers(app.project.layers, true, 'Hide'); }""")
        msg = settled(ph, lambda: ph.inner_text('#ph-message') if ph.is_visible('#ph-message') else '',
                      lambda v: 'No screen is shown' in v)
        assert 'No screen is shown on the wall' in msg, msg
        assert not ph.is_visible('#ph-controls')
        # every screen gone
        page.evaluate("""async () => {
            for (const l of window.app.project.layers.slice()) await fetch('/api/layer/' + l.id, {method: 'DELETE'});
        }""")
        msg = settled(ph, lambda: ph.inner_text('#ph-message'), lambda v: 'no screens yet' in v)
        assert 'This show has no screens yet' in msg, msg
        # a new show replaces it: the phone follows
        reset_project(page)
        settled(ph, lambda: ph.is_visible('#ph-controls'), lambda v: v)
        assert ph.inner_text('#ph-place') == 'No module highlighted'
        # the computer gone: said plainly; back, it carries on
        ph.evaluate("() => window.idmPhone.socket().disconnect()")
        msg = settled(ph, lambda: ph.inner_text('#ph-message') if ph.is_visible('#ph-message') else '',
                      lambda v: 'Not connected' in v)
        assert 'Not connected to the computer' in msg, msg
        assert ph.inner_text('#ph-conn') == 'Not connected'
        ph.evaluate("() => window.idmPhone.socket().connect()")
        settled(ph, lambda: ph.is_visible('#ph-controls'), lambda v: v, 10000)
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


def swapped_tab(pg):
    return pg.evaluate("""() => Array.from(document.querySelectorAll('#idm-swapped-list .idm-row')).map(r => ({
        key: r.dataset.idmKey, text: r.querySelector('.idm-row-text').textContent,
        ticked: r.querySelector('input[data-idm-swap]').checked}))""")


def swapped_phone(ph):
    return ph.evaluate("""() => Array.from(document.querySelectorAll('#ph-swapped-list .ph-row')).map(r => ({
        key: r.dataset.phKey, text: r.querySelector('.ph-row-text').firstChild.textContent,
        ticked: r.querySelector('input').checked}))""")


def keys(rows):
    return [r['key'] for r in rows]


def test_a_swapped_tick_moves_the_row_and_an_untick_puts_it_back(page, e2e_server, pw_browser):
    cid = reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    page.evaluate("""() => { const app = window.app, a = app.project.layers.find(x => x.name === 'IdmA');
        a.idm = {modulesX: 2, modulesY: 2, marks: {'0,0,0,0': {style: 'color', color: '#ff1a1a'},
                                                  '1,0,1,1': {style: 'color', color: '#ff1a1a'},
                                                  '2,1,0,0': {style: 'x', color: '#00ff00'}}};
        app.updateLayers([a], true, 'Marks'); window.canvasRenderer.render(); }""")
    settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and len(v['marks']) == 3)
    out = open_output(page, cid)
    ctx, ph = open_phone(pw_browser, e2e_server)
    ctx2, ph2 = open_phone(pw_browser, e2e_server)
    red = lambda v: v and v[0] > 200 and v[1] < 60 and v[2] < 60  # noqa: E731
    try:
        rows = tab_rows(page)
        assert keys(rows) == ['0,0,0,0', '1,0,1,1', '2,1,0,0'], rows
        assert not any(r['ticked'] for r in rows)
        assert page.inner_text('#idm-count') == '(3)'
        assert not page.is_visible('#idm-swapped') and swapped_tab(page) == []
        # module (1,0,1,1) is x 192..256, y 64..128 on the wall: red, marked
        settled(out, lambda: pixel(out, 224, 96), red)
        # check on the tab: the mark leaves the server's marks, the tab, both
        # phones and the wall; the row moves to Swapped; one undo step
        h0 = history_index(page)
        page.click('#idm-list .idm-row[data-idm-key="1,0,1,1"] input[data-idm-swap]')
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,1,1' not in v['marks'])
        assert sorted(got['marks']) == ['0,0,0,0', '2,1,0,0'], got
        assert got['swapped'] == {'1,0,1,1': {'style': 'color', 'color': '#ff1a1a', 'n': 1}}, got
        assert settled(page, lambda: keys(tab_rows(page)), lambda v: len(v) == 2) == ['0,0,0,0', '2,1,0,0']
        assert swapped_tab(page) == [{'key': '1,0,1,1', 'text': 'Col 2, Row 1 · Bottom right module', 'ticked': True}]
        assert page.is_visible('#idm-swapped')
        assert page.inner_text('#idm-count') == '(2)' and page.inner_text('#idm-swapped-count') == '(1)'
        assert history_index(page) == h0 + 1
        assert settled(ph, lambda: ph.inner_text('#ph-swap-open'), lambda v: v == 'Swap list (2)') == 'Swap list (2)'
        assert settled(ph2, lambda: keys(phone_rows(ph2)), lambda v: len(v) == 2) == ['0,0,0,0', '2,1,0,0']
        assert keys(swapped_phone(ph2)) == ['1,0,1,1'] and swapped_phone(ph2)[0]['ticked'] is True
        assert not red(settled(out, lambda: pixel(out, 224, 96), lambda v: v and not red(v)))
        # Undo on the computer: the mark and its row come back everywhere
        page.evaluate("() => window.app.undo()")
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,1,1' in v['marks'])
        assert got['marks']['1,0,1,1'] == {'style': 'color', 'color': '#ff1a1a'} and 'swapped' not in got, got
        assert settled(page, lambda: keys(tab_rows(page)), lambda v: len(v) == 3) == ['0,0,0,0', '1,0,1,1', '2,1,0,0']
        assert page.inner_text('#idm-count') == '(3)' and not page.is_visible('#idm-swapped')
        assert settled(ph2, lambda: len(phone_rows(ph2)), lambda v: v == 3) == 3
        settled(out, lambda: pixel(out, 224, 96), red)
        page.evaluate("() => window.app.redo()")
        settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,1,1' not in v['marks'])
        # check on the phone: gone from the server's marks, the tab and the
        # other phone, onto Swapped on top (the newest), the counts go down
        assert settled(ph, lambda: ph.inner_text('#ph-swap-open'), lambda v: v == 'Swap list (2)') == 'Swap list (2)'
        open_swap(ph)
        assert ph.inner_text('#ph-count') == '(2)' and ph.inner_text('#ph-swapped-count') == '(1)'
        h1 = history_index(page)
        ph.tap('#ph-list .ph-row[data-ph-key="2,1,0,0"] input')
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '2,1,0,0' not in v['marks'])
        assert sorted(got['marks']) == ['0,0,0,0'], got
        assert got['swapped']['2,1,0,0'] == {'style': 'x', 'color': '#00ff00', 'n': 2}, got
        assert settled(ph, lambda: keys(phone_rows(ph)), lambda v: len(v) == 1) == ['0,0,0,0']
        assert keys(swapped_phone(ph)) == ['2,1,0,0', '1,0,1,1']
        assert ph.inner_text('#ph-count') == '(1)' and ph.inner_text('#ph-swapped-count') == '(2)'
        assert settled(ph2, lambda: ph2.inner_text('#ph-swap-open'), lambda v: v == 'Swap list (1)') == 'Swap list (1)'
        assert settled(page, lambda: keys(swapped_tab(page)), lambda v: len(v) == 2) == ['2,1,0,0', '1,0,1,1']
        assert keys(tab_rows(page)) == ['0,0,0,0'] and page.inner_text('#idm-count') == '(1)'
        assert settled(page, lambda: history_index(page), lambda v: v == h1 + 1) == h1 + 1
        # uncheck on the computer: the row and the mark come back, on the
        # phones and on the wall; one undo step
        h2 = history_index(page)
        page.click('#idm-swapped-list .idm-row[data-idm-key="1,0,1,1"] input[data-idm-swap]')
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,1,1' in v['marks'])
        assert got['marks']['1,0,1,1'] == {'style': 'color', 'color': '#ff1a1a'}, got
        assert list(got['swapped']) == ['2,1,0,0'], got
        assert settled(page, lambda: history_index(page), lambda v: v == h2 + 1) == h2 + 1
        assert keys(tab_rows(page)) == ['0,0,0,0', '1,0,1,1'] and keys(swapped_tab(page)) == ['2,1,0,0']
        settled(out, lambda: pixel(out, 224, 96), red)
        assert settled(ph, lambda: keys(phone_rows(ph)), lambda v: len(v) == 2) == ['0,0,0,0', '1,0,1,1']
        assert keys(swapped_phone(ph)) == ['2,1,0,0']
        assert settled(ph2, lambda: ph2.inner_text('#ph-swap-open'), lambda v: v == 'Swap list (2)') == 'Swap list (2)'
        # uncheck on the phone: the X mark is back as it was, on the tab too
        ph.tap('#ph-swapped-list .ph-row[data-ph-key="2,1,0,0"] input')
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '2,1,0,0' in v['marks'])
        assert got['marks']['2,1,0,0'] == {'style': 'x', 'color': '#00ff00'} and 'swapped' not in got, got
        assert settled(page, lambda: keys(tab_rows(page)), lambda v: len(v) == 3) == ['0,0,0,0', '1,0,1,1', '2,1,0,0']
        assert settled(page, lambda: page.is_visible('#idm-swapped'), lambda v: not v) is False
        assert settled(ph, lambda: ph.is_visible('#ph-swapped'), lambda v: not v) is False
        # the phone's own Undo takes the uncheck back
        close_swap(ph)
        ph.tap('#ph-undo')
        assert 'Undone: Module Not Swapped' in toast_text(ph)
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '2,1,0,0' not in v['marks'])
        assert list(got.get('swapped', {})) == ['2,1,0,0'], got
        assert settled(ph2, lambda: keys(swapped_phone(ph2)), lambda v: v == ['2,1,0,0']) == ['2,1,0,0']
        # a reload keeps both lists, and the server's file
        open_app(page)
        open_tab(page)
        assert keys(tab_rows(page)) == ['0,0,0,0', '1,0,1,1'] and keys(swapped_tab(page)) == ['2,1,0,0']
        # the module marked again (a new one went bad): off the Swapped list
        page.evaluate("""() => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
            window.app._idmSetHighlight(a.id, '2,1,0,0'); window.app._idmMarkHighlight(); }""")
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '2,1,0,0' in v['marks'])
        assert 'swapped' not in got, got
        assert settled(page, lambda: page.is_visible('#idm-swapped'), lambda v: not v) is False
        assert settled(ph2, lambda: len(phone_rows(ph2)), lambda v: v == 3) == 3
        # the last checks empty the open list; Clear all marks clears both
        open_swap(ph)
        for k in ('0,0,0,0', '1,0,1,1', '2,1,0,0'):
            next_tap(ph)
            ph.tap(f'#ph-list .ph-row[data-ph-key="{k}"] input')
            settled(page, lambda: served_idm(page, 'IdmA'), lambda v, k=k: v and k not in v['marks'])
        # every row checked: "All swapped" with Clear list beside it (owner, 2026-11-30)
        assert settled(ph, lambda: ph.is_visible('#ph-all-swapped'), lambda v: v) is True, \
            'with nothing left to swap the list says All swapped beside Clear list'
        assert ph.is_visible('#ph-clear-list') and ph.inner_text('#ph-all-swapped') == 'All swapped'
        assert ph.inner_text('#ph-count') == '' and keys(swapped_phone(ph)) == ['2,1,0,0', '1,0,1,1', '0,0,0,0']
        assert settled(ph2, lambda: ph2.inner_text('#ph-swap-open'), lambda v: v == 'Swap list') == 'Swap list'
        assert settled(page, lambda: page.inner_text('#idm-count'), lambda v: v == '') == ''
        assert settled(page, lambda: page.is_visible('#idm-all-swapped'), lambda v: v) is True, \
            'with nothing left to swap the list says All swapped beside Clear list'
        assert page.is_visible('#idm-clear-list') and page.inner_text('#idm-all-swapped') == 'All swapped'
        page.click('#idm-clear-all')
        assert 'Clear all 3 swapped modules on 1 screen?' in page.inner_text('#idm-clear-all-confirm')
        page.click('#idm-clear-all-confirm .btn-primary')
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and 'swapped' not in v)
        assert got['marks'] == {} and 'swapped' not in got, got
        assert settled(ph, lambda: ph.is_visible('#ph-swapped'), lambda v: not v) is False
        assert 'No marks yet' in ph.inner_text('#ph-list')
        assert not ph._errors and not ph2._errors and not page._errors, (ph._errors, ph2._errors, page._errors)
    finally:
        ctx.close()
        ctx2.close()
        out.close()


NAMES_JS = """async ([name, back]) => {
    const core = await import('/static/js/idm-core.js');
    const groups = core.idmMarkGroups(window.canvasRenderer, window.app.project, {back});
    const g = groups.find(x => x.layer.name === name);
    return g ? Object.fromEntries(g.rows.map(r => [r.key, [r.place, r.ids]])) : {};
}"""


def put_marks(pg, name, mx, my, keys):
    pg.evaluate("""([name, mx, my, keys]) => { const app = window.app, l = app.project.layers.find(x => x.name === name);
        l.idm = {modulesX: mx, modulesY: my, marks: Object.fromEntries(keys.map(k => [k, {style: 'color', color: '#ff1a1a'}]))};
        app.updateLayers([l], true, 'Marks'); window.canvasRenderer.render(); }""", [name, mx, my, keys])
    settled(pg, lambda: served_idm(pg, name), lambda v: v and len(v['marks']) == len(keys))


def names(pg, name):
    return pg.evaluate(NAMES_JS, [name, False]), pg.evaluate(NAMES_JS, [name, True])


def test_front_and_back_name_the_place_then_the_ids(page, e2e_server, pw_browser):
    """Owner, 2026-11-17: a row leads with the cabinet's column and row in
    its screen, then the module's place in plain words from the viewer's
    side. Owner, 2026-12-02: "Col 1 is col one regardless of what side you
    are on", so Back keeps every Col number and only the module's left and
    right swap (past 3 x 3 its module col too); the Cabinet ID and Module
    ID follow as a hint, the same from either side. IdmA is 3 x 2
    cabinets, IdmB 2 x 2."""
    reset_project(page)
    page.click('[data-idm-side="front"]')
    # the words for every layout up to 3 x 3, and past it
    spots = page.evaluate("""async () => {
        const {idmModuleSpot: s} = await import('/static/js/idm-core.js');
        return [s(0, 0, 1, 1), s(0, 0, 2, 1), s(1, 0, 2, 1), s(0, 0, 1, 2), s(0, 1, 1, 2),
                s(0, 0, 2, 2), s(1, 0, 2, 2), s(0, 1, 2, 2), s(1, 1, 2, 2),
                s(1, 1, 3, 3), s(2, 1, 3, 3), s(1, 0, 3, 3), s(0, 2, 3, 3), s(1, 0, 3, 1), s(0, 1, 1, 3),
                s(1, 0, 3, 2), s(2, 1, 4, 4), s(0, 3, 2, 4)];
    }""")
    assert spots == ['Whole cabinet', 'Left module', 'Right module', 'Top module', 'Bottom module',
                     'Top left module', 'Top right module', 'Bottom left module', 'Bottom right module',
                     'Center module', 'Middle right module', 'Top middle module', 'Bottom left module',
                     'Middle module', 'Middle module', 'Top middle module', 'Module row 2, col 3',
                     'Module row 4, col 1'], spots
    # 2 x 2 modules on IdmA (3 cabinets wide)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0', '0,0,1,1', '2,1,1,0'])
    front, back = names(page, 'IdmA')
    assert front == {'0,0,0,0': ['Col 1, Row 1 · Top left module', 'Cabinet A1 · Module A1'],
                     '0,0,1,1': ['Col 1, Row 1 · Bottom right module', 'Cabinet A1 · Module B2'],
                     '2,1,1,0': ['Col 3, Row 2 · Top right module', 'Cabinet C2 · Module B1']}, front
    assert back == {'0,0,0,0': ['Col 1, Row 1 · Top right module', 'Cabinet A1 · Module A1'],
                    '0,0,1,1': ['Col 1, Row 1 · Bottom left module', 'Cabinet A1 · Module B2'],
                    '2,1,1,0': ['Col 3, Row 2 · Top left module', 'Cabinet C2 · Module B1']}, back
    # 4 x 4 modules on IdmB (2 cabinets wide): past 3, row and col
    set_layout(page, 'IdmB', 4, 4)
    put_marks(page, 'IdmB', 4, 4, ['0,0,0,0', '0,0,2,1', '1,1,3,3'])
    front, back = names(page, 'IdmB')
    assert front == {'0,0,0,0': ['Col 1, Row 1 · Module row 1, col 1', 'Cabinet A1 · Module A1'],
                     '0,0,2,1': ['Col 1, Row 1 · Module row 2, col 3', 'Cabinet A1 · Module C2'],
                     '1,1,3,3': ['Col 2, Row 2 · Module row 4, col 4', 'Cabinet B2 · Module D4']}, front
    assert back == {'0,0,0,0': ['Col 1, Row 1 · Module row 1, col 4', 'Cabinet A1 · Module A1'],
                    '0,0,2,1': ['Col 1, Row 1 · Module row 2, col 2', 'Cabinet A1 · Module C2'],
                    '1,1,3,3': ['Col 2, Row 2 · Module row 4, col 1', 'Cabinet B2 · Module D4']}, back
    # the switch and the checkboxes sit inside the panel, the checkbox's word as written
    fit = page.evaluate("""() => {
        const panel = document.getElementById('idm-list').parentElement.getBoundingClientRect();
        const bar = document.querySelector('.idm-side-bar');
        const swap = document.querySelector('#idm-list .idm-swap');
        const right = Math.max(...Array.from(bar.querySelectorAll('button')).map(b => b.getBoundingClientRect().right),
                               swap.getBoundingClientRect().right);
        return {right, panel: panel.right, overflow: bar.scrollWidth - bar.clientWidth,
                case: getComputedStyle(swap).textTransform};
    }""")
    assert fit['right'] <= fit['panel'] + 0.5 and fit['overflow'] <= 0 and fit['case'] == 'none', fit
    # the switch on the tab names the list rows that way, per viewer: the
    # place first, the IDs under it
    page.click('[data-idm-side="back"]')
    rows = tab_rows(page)
    assert [r['text'] for r in rows[:3]] == ['Col 1, Row 1 · Top right module', 'Col 1, Row 1 · Bottom left module',
                                            'Col 3, Row 2 · Top left module'], rows
    assert [r['ids'] for r in rows[:3]] == ['Cabinet A1 · Module A1', 'Cabinet A1 · Module B2',
                                           'Cabinet C2 · Module B1'], rows
    assert page.get_attribute('[data-idm-side="back"]', 'aria-pressed') == 'true'
    assert page.evaluate("() => localStorage.getItem('lrdIdmListSide')") == 'back'
    # the tab's highlight readout reads the same way, and says so (1.7.0 QA)
    page.evaluate("""() => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(a.id, '0,0,0,0'); }""")
    assert settled(page, lambda: page.inner_text('#idm-hl-readout'), lambda v: v == rows[0]['text']) \
        == 'Col 1, Row 1 · Top right module'
    assert page.inner_text('#idm-hl-where') == 'From the back · IdmA · Cabinet A1 · Module A1 · marked'
    page.click('[data-idm-side="front"]')
    rows = tab_rows(page)
    assert rows[0]['text'] == 'Col 1, Row 1 · Top left module' and rows[0]['ids'] == 'Cabinet A1 · Module A1', rows
    # the phone has its own switch; its readout follows it
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        assert settled(ph, lambda: ph.inner_text('#ph-place'), lambda v: v.startswith('Col 1'))\
            == 'Col 1, Row 1 · Top left module'
        assert ph.inner_text('#ph-ids') == 'IdmA · Cabinet A1 · Module A1'
        open_swap(ph)
        open_options(ph)
        ph.tap('[data-ph-side="back"]')
        rows = phone_rows(ph)
        assert rows[0]['text'] == 'Col 1, Row 1 · Top right module' and rows[0]['where'] == 'Cabinet A1 · Module A1', rows
        assert ph.inner_text('#ph-side-label') == 'Counted from the top right as you face the back of the wall.'
        assert page.get_attribute('[data-idm-side="front"]', 'aria-pressed') == 'true'
        close_swap(ph)
        assert ph.inner_text('#ph-place') == 'Col 1, Row 1 · Top right module'
        assert ph.inner_text('#ph-ids') == 'From the back · IdmA · Cabinet A1 · Module A1'
        # the readout still fits its line on a small phone
        assert ph.evaluate("() => document.documentElement.scrollHeight <= window.innerHeight")
    finally:
        ctx.close()
    # on the smallest phone a long place still reads whole on its own line,
    # with Marked beside the IDs under it
    page.evaluate("""() => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(a.id, '0,0,1,1'); }""")
    ctx, ph = open_phone(pw_browser, e2e_server, size=(375, 667))
    try:
        assert settled(ph, lambda: ph.inner_text('#ph-place'), lambda v: 'Bottom' in v)\
            == 'Col 1, Row 1 · Bottom right module'
        fit = ph.evaluate("""() => {
            const place = document.getElementById('ph-place'), ids = document.getElementById('ph-ids');
            const state = document.getElementById('ph-state');
            return {whole: place.scrollWidth <= place.clientWidth, state: state.textContent,
                    below: state.getBoundingClientRect().top >= place.getBoundingClientRect().bottom - 1,
                    sameLine: Math.abs(state.getBoundingClientRect().bottom - ids.getBoundingClientRect().bottom) < 4,
                    fits: document.documentElement.scrollHeight <= window.innerHeight};
        }""")
        assert fit == {'whole': True, 'state': 'Marked', 'below': True, 'sameLine': True, 'fits': True}, fit
    finally:
        ctx.close()
    # narrower still (or a wider system font): the type steps down so the
    # place still reads whole, never cut short
    ctx, ph = open_phone(pw_browser, e2e_server, size=(300, 640))
    try:
        assert settled(ph, lambda: ph.inner_text('#ph-place'), lambda v: 'Bottom' in v)\
            == 'Col 1, Row 1 · Bottom right module'
        fit = ph.evaluate("""() => { const p = document.getElementById('ph-place');
            return {whole: p.scrollWidth <= p.clientWidth, px: parseFloat(getComputedStyle(p).fontSize)}; }""")
        assert fit['whole'] and 11 <= fit['px'] < 18, fit
    finally:
        ctx.close()
    # 3 x 3 modules on IdmB
    set_layout(page, 'IdmB', 3, 3)
    put_marks(page, 'IdmB', 3, 3, ['0,0,1,1', '0,0,0,1', '1,0,2,0', '1,1,1,2'])
    front, back = names(page, 'IdmB')
    assert front == {'0,0,1,1': ['Col 1, Row 1 · Center module', 'Cabinet A1 · Module B2'],
                     '0,0,0,1': ['Col 1, Row 1 · Middle left module', 'Cabinet A1 · Module A2'],
                     '1,0,2,0': ['Col 2, Row 1 · Top right module', 'Cabinet B1 · Module C1'],
                     '1,1,1,2': ['Col 2, Row 2 · Bottom middle module', 'Cabinet B2 · Module B3']}, front
    assert back == {'0,0,1,1': ['Col 1, Row 1 · Center module', 'Cabinet A1 · Module B2'],
                    '0,0,0,1': ['Col 1, Row 1 · Middle right module', 'Cabinet A1 · Module A2'],
                    '1,0,2,0': ['Col 2, Row 1 · Top left module', 'Cabinet B1 · Module C1'],
                    '1,1,1,2': ['Col 2, Row 2 · Bottom middle module', 'Cabinet B2 · Module B3']}, back
    # 1 x 2 (one across, two down) and 2 x 1 on IdmA
    set_layout(page, 'IdmA', 1, 2)
    put_marks(page, 'IdmA', 1, 2, ['0,0,0,1', '1,0,0,0'])
    front, back = names(page, 'IdmA')
    assert front == {'0,0,0,1': ['Col 1, Row 1 · Bottom module', 'Cabinet A1 · Module A2'],
                     '1,0,0,0': ['Col 2, Row 1 · Top module', 'Cabinet B1 · Module A1']}, front
    assert back == {'0,0,0,1': ['Col 1, Row 1 · Bottom module', 'Cabinet A1 · Module A2'],
                    '1,0,0,0': ['Col 2, Row 1 · Top module', 'Cabinet B1 · Module A1']}, back
    set_layout(page, 'IdmA', 2, 1)
    put_marks(page, 'IdmA', 2, 1, ['0,0,0,0', '2,1,1,0'])
    front, back = names(page, 'IdmA')
    assert front == {'0,0,0,0': ['Col 1, Row 1 · Left module', 'Cabinet A1 · Module A1'],
                     '2,1,1,0': ['Col 3, Row 2 · Right module', 'Cabinet C2 · Module B1']}, front
    assert back == {'0,0,0,0': ['Col 1, Row 1 · Right module', 'Cabinet A1 · Module A1'],
                    '2,1,1,0': ['Col 3, Row 2 · Left module', 'Cabinet C2 · Module B1']}, back
    # a half cabinet counts its own modules, and mirrors within them
    page.evaluate("""async () => {
        const app = window.app;
        const a = app.project.layers.find(x => x.name === 'IdmA');
        const ids = a.panels.filter(q => q.col === 0).map(q => ({id: q.id, halfTile: 'width'}));
        await fetch(`/api/layer/${a.id}/panels/set_half_tile`, {method: 'POST',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify({panels: ids})});
        app.loadProject();
    }""")
    page.wait_for_timeout(1000)
    open_tab(page)
    put_marks(page, 'IdmA', 4, 4, ['0,0,3,1', '0,0,2,0', '1,0,0,0'])
    front, back = names(page, 'IdmA')
    assert front == {'0,0,3,1': ['Col 1, Row 1 · Module row 2, col 2', 'Cabinet A1 · Module B2'],
                     '0,0,2,0': ['Col 1, Row 1 · Module row 1, col 1', 'Cabinet A1 · Module A1'],
                     '1,0,0,0': ['Col 2, Row 1 · Module row 1, col 1', 'Cabinet B1 · Module A1']}, front
    assert back == {'0,0,3,1': ['Col 1, Row 1 · Module row 2, col 1', 'Cabinet A1 · Module B2'],
                    '0,0,2,0': ['Col 1, Row 1 · Module row 1, col 2', 'Cabinet A1 · Module A1'],
                    '1,0,0,0': ['Col 2, Row 1 · Module row 1, col 4', 'Cabinet B1 · Module A1']}, back
    # a half cabinet of a 2 x 2 layout is one module across: top or bottom
    put_marks(page, 'IdmA', 2, 2, ['0,0,1,1', '1,0,0,1'])
    front, back = names(page, 'IdmA')
    assert front == {'0,0,1,1': ['Col 1, Row 1 · Bottom module', 'Cabinet A1 · Module A2'],
                     '1,0,0,1': ['Col 2, Row 1 · Bottom left module', 'Cabinet B1 · Module A2']}, front
    assert back == {'0,0,1,1': ['Col 1, Row 1 · Bottom module', 'Cabinet A1 · Module A2'],
                    '1,0,0,1': ['Col 2, Row 1 · Bottom right module', 'Cabinet B1 · Module A2']}, back


# Two 10 x 2 screens of 64 px cabinets, side by side, made one group.
GROUP_SHOW_JS = replaces_show("""async () => {
    const put = (url, body) => fetch(url, {method: 'PUT',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const post = (url, body) => fetch(url, {method: 'POST',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const project = await (await fetch('/api/project')).json();
    const first = Object.assign({}, project.canvases[0], {
        raster_width: 1920, raster_height: 1080, show_raster_width: 1920, show_raster_height: 1080,
        workspace_x: 0, workspace_y: 0, visible: true});
    project.layers = []; project.groups = [];
    project.canvases = [first];
    project.active_canvas_id = first.id;
    delete project.idmField;
    await put('/api/project', project);
    await post('/api/layer/add', {name: 'WallL', columns: 10, rows: 2,
        cabinet_width: 64, cabinet_height: 64, offset_x: 0, offset_y: 0, canvas_id: first.id});
    await post('/api/layer/add', {name: 'WallR', columns: 10, rows: 2,
        cabinet_width: 64, cabinet_height: 64, offset_x: 640, offset_y: 0, canvas_id: first.id});
    window.app.closeAllOutputDisplays();
    window.app._idmClearHighlight();
    window.app.loadProject();
}""")

GROUP_JS = """async () => {
    const app = window.app;
    const l = app.project.layers.find(x => x.name === 'WallL');
    const r = app.project.layers.find(x => x.name === 'WallR');
    app.selectLayer(l);
    app.selectedLayerIds = new Set([l.id, r.id]);
    return await app.groupSelectedLayers();
}"""

# A member placed on Show Look (showOffsetX / Y), the Pixel Map unmoved.
SHOW_AT_JS = """([name, x, y]) => { const app = window.app, l = app.project.layers.find(v => v.name === name);
    l.showOffsetX = x; l.showOffsetY = y; app.updateLayers([l], true, 'Show Look'); }"""


def places(pg, name, back):
    """Every module of NAME on the swap list or the Swapped list: key ->
    place, the side as `back` says."""
    return pg.evaluate("""async ([name, back]) => {
        const core = await import('/static/js/idm-core.js');
        const r = window.canvasRenderer, p = window.app.project;
        const out = {};
        for (const g of core.idmMarkGroups(r, p, {back}).concat(core.idmSwappedGroups(r, p, {back}))) {
            g.rows.forEach(x => { if (x.layer.name === name) out[x.key] = x.place; });
        }
        return out;
    }""", [name, back])


def test_a_grouped_screen_counts_its_columns_across_the_group(page, e2e_server, pw_browser):
    """Owner, 2026-12-02: a grouped screen's Col 1 is the group's first
    column, at the left from the front of the whole group, and the numbers
    carry on across every member: two 10-wide screens side by side read
    Col 1 to 10 and Col 11 to 20, from the front and the back alike (only
    the module's words swap). The count is the binder's group rulers'
    (the renderer's wallBands): members where they stand on Show Look, and
    rows across stacked members too. Touching members are one screen
    (owner, 2026-12-03), so they share one Rows from. The tab's list, its
    Swapped list, the phone's list and the phone's readout all read the
    same."""
    page.evaluate(GROUP_SHOW_JS)
    page.wait_for_function("() => { const ls = (window.app.project && window.app.project.layers) || [];"
                           " return ls.length === 2 && ls.every(l => l.name === 'WallL' || l.name === 'WallR'); }",
                           timeout=10000)
    page.wait_for_timeout(400)
    open_tab(page)
    gid = page.evaluate(GROUP_JS)
    assert gid, 'the two screens grouped'
    settled(page, lambda: page.evaluate("""async () => (await (await fetch('/api/project')).json())
        .layers.filter(l => l.group_id).length"""), lambda n: n == 2)
    for name in ('WallL', 'WallR'):
        set_layout(page, name, 2, 2)
    put_marks(page, 'WallL', 2, 2, ['0,0,0,0', '9,1,1,1'])
    put_marks(page, 'WallR', 2, 2, ['0,0,0,0', '9,1,1,0'])
    want_front = {'WallL': {'0,0,0,0': 'Col 1, Row 1 · Top left module',
                            '9,1,1,1': 'Col 10, Row 2 · Bottom right module'},
                  'WallR': {'0,0,0,0': 'Col 11, Row 1 · Top left module',
                            '9,1,1,0': 'Col 20, Row 2 · Top right module'}}
    want_back = {'WallL': {'0,0,0,0': 'Col 1, Row 1 · Top right module',
                           '9,1,1,1': 'Col 10, Row 2 · Bottom left module'},
                 'WallR': {'0,0,0,0': 'Col 11, Row 1 · Top right module',
                           '9,1,1,0': 'Col 20, Row 2 · Top left module'}}
    for name in ('WallL', 'WallR'):
        assert places(page, name, False) == want_front[name], (name, places(page, name, False))
        assert places(page, name, True) == want_back[name], (name, places(page, name, True))
    # the module readout names it the same way
    got = page.evaluate("""() => { const app = window.app, r = app.project.layers.find(x => x.name === 'WallR');
        return [app._idmDescribe(r, '9,1,1,0').place, app._idmDescribe(r, '9,1,1,0', {back: true}).place]; }""")
    assert got == ['Col 20, Row 2 · Top right module', 'Col 20, Row 2 · Top left module'], got
    # the tab's list, front and back, and the phone's, the same rows in
    # the same order
    page.evaluate("""() => { const r = window.app.project.layers.find(x => x.name === 'WallR');
        window.app._idmSetHighlight(r.id, '0,0,0,0'); }""")
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        for side, want in (('front', want_front), ('back', want_back)):
            page.click(f'[data-idm-side="{side}"]')
            rows = [r['text'] for r in tab_rows(page)]
            assert rows == list(want['WallL'].values()) + list(want['WallR'].values()), (side, rows)
            open_swap(ph)
            open_options(ph)
            ph.tap(f'[data-ph-side="{side}"]')
            assert settled(ph, lambda: [r['text'] for r in phone_rows(ph)], lambda v: v == rows) == rows, side
            close_swap(ph)
            assert settled(ph, lambda: ph.inner_text('#ph-place'), lambda v: v == want['WallR']['0,0,0,0']) \
                == want['WallR']['0,0,0,0'], side
        # the Swapped list too, on both
        page.click('#idm-list .idm-row[data-idm-key="9,1,1,0"] input[data-idm-swap]')
        assert settled(page, lambda: [r['text'] for r in swapped_tab(page)], lambda v: len(v) == 1) \
            == ['Col 20, Row 2 · Top left module']
        open_swap(ph)
        assert settled(ph, lambda: [r['text'] for r in swapped_phone(ph)], lambda v: len(v) == 1) \
            == ['Col 20, Row 2 · Top left module']
        close_swap(ph)
        assert not ph._errors and not page._errors, (ph._errors, page._errors)
    finally:
        ctx.close()
        page.click('[data-idm-side="front"]')
    # stage placement counts, not the Pixel Map: WallR moved to the left of
    # WallL on Show Look reads Col 1 to 10
    page.evaluate(SHOW_AT_JS, ['WallR', -640, 0])
    assert places(page, 'WallR', False)['0,0,0,0'] == 'Col 1, Row 1 · Top left module'
    assert places(page, 'WallL', True)['9,1,1,1'] == 'Col 20, Row 2 · Bottom left module'
    # stacked on Show Look, WallR under WallL: the same columns, and the
    # rows count on down the group (as the binder's group ROWS do)
    page.evaluate(SHOW_AT_JS, ['WallR', 0, 128])
    assert places(page, 'WallL', False) == want_front['WallL']
    assert places(page, 'WallR', False) == {'0,0,0,0': 'Col 1, Row 3 · Top left module',
                                            '9,1,1,0': 'Col 10, Row 4 · Top right module'}
    assert places(page, 'WallR', True) == {'0,0,0,0': 'Col 1, Row 3 · Top right module',
                                           '9,1,1,0': 'Col 10, Row 4 · Top left module'}
    # WallR's Rows from Bottom: row 1 is the group's bottom row, and WallL,
    # touching it, is the same screen and counts up from there too
    r_id = page.evaluate("() => window.app.project.layers.find(x => x.name === 'WallR').id")
    l_id = page.evaluate("() => window.app.project.layers.find(x => x.name === 'WallL').id")
    page.evaluate("([id]) => window.app._idmSetRowsFrom(id, 'bottom')", [r_id])
    want = {'0,0,0,0': 'Col 1, Row 2 · Top left module', '9,1,1,0': 'Col 10, Row 1 · Top right module'}
    got = settled(page, lambda: places(page, 'WallR', False), lambda v: v == want)
    assert got == want, got
    assert places(page, 'WallL', False) == {'0,0,0,0': 'Col 1, Row 4 · Top left module',
                                            '9,1,1,1': 'Col 10, Row 3 · Bottom right module'}
    assert settled(page, lambda: (served_field(page) or {}).get('rowsFrom'),
                   lambda v: v == {str(l_id): 'bottom', str(r_id): 'bottom'}) \
        == {str(l_id): 'bottom', str(r_id): 'bottom'}
    page.evaluate("([id]) => window.app._idmSetRowsFrom(id, 'top')", [l_id])
    assert settled(page, lambda: (served_field(page) or {}).get('rowsFrom'),
                   lambda v: v == {str(l_id): 'top', str(r_id): 'top'}) == {str(l_id): 'top', str(r_id): 'top'}
    page.evaluate("() => window.app._idmSetField({rowsFrom: {}})")


def test_grouped_screens_apart_count_on_their_own(page, e2e_server, pw_browser):
    """Owner, 2026-12-03: "if the group screens are touching then treat it
    as one screen; if they are not then they are treated like separate
    screens". Two grouped screens stacked with a gap, or meeting only at a
    corner, each count from their own 0,0 with their own Rows from: two
    cabinets set Top and Bottom no longer both read "Col 1, Row 1" from a
    shared count. Touching again, they are one screen; a saved show whose
    touching members disagree counts the first member's way, and a pick
    from the phone sets them all."""
    page.evaluate(GROUP_SHOW_JS)
    page.wait_for_function("() => { const ls = (window.app.project && window.app.project.layers) || [];"
                           " return ls.length === 2 && ls.every(l => l.name === 'WallL' || l.name === 'WallR'); }",
                           timeout=10000)
    page.wait_for_timeout(400)
    open_tab(page)
    assert page.evaluate(GROUP_JS), 'the two screens grouped'
    settled(page, lambda: page.evaluate("""async () => (await (await fetch('/api/project')).json())
        .layers.filter(l => l.group_id).length"""), lambda n: n == 2)
    for name in ('WallL', 'WallR'):
        set_layout(page, name, 2, 2)
    put_marks(page, 'WallL', 2, 2, ['0,0,0,0', '9,1,1,1'])
    put_marks(page, 'WallR', 2, 2, ['0,0,0,0', '9,1,1,0'])
    l_id = page.evaluate("() => window.app.project.layers.find(x => x.name === 'WallL').id")
    r_id = page.evaluate("() => window.app.project.layers.find(x => x.name === 'WallR').id")
    own_l = {'0,0,0,0': 'Col 1, Row 1 · Top left module', '9,1,1,1': 'Col 10, Row 2 · Bottom right module'}
    own_r = {'0,0,0,0': 'Col 1, Row 1 · Top left module', '9,1,1,0': 'Col 10, Row 2 · Top right module'}
    # stacked on Show Look with a cabinet's gap: two screens
    page.evaluate(SHOW_AT_JS, ['WallR', 0, 192])
    assert places(page, 'WallL', False) == own_l
    assert places(page, 'WallR', False) == own_r
    # WallR set to Bottom counts its own rows up; WallL stays Top
    page.evaluate("([id]) => window.app._idmSetRowsFrom(id, 'bottom')", [r_id])
    want_r = {'0,0,0,0': 'Col 1, Row 2 · Top left module', '9,1,1,0': 'Col 10, Row 1 · Top right module'}
    assert settled(page, lambda: places(page, 'WallR', False), lambda v: v == want_r) == want_r
    assert places(page, 'WallL', False) == own_l
    assert settled(page, lambda: (served_field(page) or {}).get('rowsFrom'),
                   lambda v: v == {str(r_id): 'bottom'}) == {str(r_id): 'bottom'}
    # the readout counts the same way
    page.evaluate(f"() => window.app._idmSetHighlight({r_id}, '9,1,1,0')")
    assert settled(page, lambda: page.inner_text('#idm-hl-readout'), lambda v: v == want_r['9,1,1,0']) \
        == want_r['9,1,1,0']
    # meeting only at a corner: still two screens
    page.evaluate(SHOW_AT_JS, ['WallR', 640, 128])
    assert places(page, 'WallL', False) == own_l
    assert places(page, 'WallR', False) == want_r
    # touching again (side by side): one screen, whose first member decides
    # Rows from, so the saved picks that disagree count WallL's way (Top)
    page.evaluate(SHOW_AT_JS, ['WallR', 640, 0])
    assert places(page, 'WallR', False) == {'0,0,0,0': 'Col 11, Row 1 · Top left module',
                                            '9,1,1,0': 'Col 20, Row 2 · Top right module'}
    assert places(page, 'WallL', False) == own_l
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        open_swap(ph)
        # one heading for the joined wall, the group's name, with one
        # switch (owner, 2026-12-03)
        rows = settled(ph, lambda: ph.evaluate(ROWS_PHONE_JS), lambda v: v == [['Group 1', 'top']])
        assert rows == [['Group 1', 'top']], rows
        assert ph.locator('[data-ph-rows="bottom"]').count() == 1
        # Bottom from the phone sets both; the tab follows live
        open_options(ph)
        assert ph.inner_text('.ph-rows-name') == 'Group 1'
        ph.tap('[data-ph-rows="bottom"]')
        assert settled(page, lambda: (served_field(page) or {}).get('rowsFrom'),
                       lambda v: v == {str(l_id): 'bottom', str(r_id): 'bottom'}) \
            == {str(l_id): 'bottom', str(r_id): 'bottom'}
        assert settled(page, lambda: page.evaluate(ROWS_TAB_JS),
                       lambda v: [w for _, w in v] == ['bottom']) \
            == [['Group 1 · 4 marks', 'bottom']]
        assert settled(ph, lambda: ph.evaluate(ROWS_PHONE_JS), lambda v: v == [['Group 1', 'bottom']]) \
            == [['Group 1', 'bottom']]
        assert [r['text'] for r in phone_rows(ph)] == [r['text'] for r in tab_rows(page)] == [
            'Col 1, Row 2 · Top left module', 'Col 10, Row 1 · Bottom right module',
            'Col 11, Row 2 · Top left module', 'Col 20, Row 1 · Top right module']
        assert not ph._errors and not page._errors, (ph._errors, page._errors)
    finally:
        page.evaluate("() => window.app._idmSetField({rowsFrom: {}})")
        ctx.close()


def test_touching_grouped_screens_list_under_one_heading(page, e2e_server, pw_browser):
    """Owner, 2026-12-03 (round 2): grouped screens that touch list under
    ONE heading per joined wall, the group's name, with one Rows from
    switch, and the rows run in order across the whole wall in the usual
    column order. Before, each member kept its own heading and switch and
    its rows were ordered inside it: WallL stacked on WallR, Rows from
    Bottom, read WallL's Row 4 and 3, then WallR's Row 2 and 1. The
    Swapped list heads them the same way, Clear all counts the wall as one
    screen, and members standing apart keep their own headings."""
    page.evaluate(GROUP_SHOW_JS)
    page.wait_for_function("() => { const ls = (window.app.project && window.app.project.layers) || [];"
                           " return ls.length === 2 && ls.every(l => l.name === 'WallL' || l.name === 'WallR'); }",
                           timeout=10000)
    page.wait_for_timeout(400)
    open_tab(page)
    assert page.evaluate(GROUP_JS), 'the two screens grouped'
    settled(page, lambda: page.evaluate("""async () => (await (await fetch('/api/project')).json())
        .layers.filter(l => l.group_id).length"""), lambda n: n == 2)
    for name in ('WallL', 'WallR'):
        set_layout(page, name, 2, 2)
    put_marks(page, 'WallL', 2, 2, ['0,0,0,0', '9,1,1,1'])
    put_marks(page, 'WallR', 2, 2, ['0,0,0,0', '9,1,1,0'])
    l_id = page.evaluate("() => window.app.project.layers.find(x => x.name === 'WallL').id")
    r_id = page.evaluate("() => window.app.project.layers.find(x => x.name === 'WallR').id")
    # WallR stacked under WallL on Show Look, the wall counted from the bottom
    page.evaluate(SHOW_AT_JS, ['WallR', 0, 128])
    page.evaluate("([id]) => window.app._idmSetRowsFrom(id, 'bottom')", [l_id])
    want = ['Col 1, Row 2 · Top left module', 'Col 1, Row 4 · Top left module',
            'Col 10, Row 1 · Top right module', 'Col 10, Row 3 · Bottom right module']
    assert settled(page, lambda: [r['text'] for r in tab_rows(page)], lambda v: v == want) == want
    assert page.evaluate(ROWS_TAB_JS) == [['Group 1 · 4 marks', 'bottom']]
    assert page.locator('#idm-list [data-idm-rows="bottom"]').count() == 1
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        open_swap(ph)
        assert settled(ph, lambda: ph.evaluate(ROWS_PHONE_JS), lambda v: v == [['Group 1', 'bottom']]) \
            == [['Group 1', 'bottom']]
        assert settled(ph, lambda: [r['text'] for r in phone_rows(ph)], lambda v: v == want) == want
        # the Swapped list: one heading too, newest first
        for lid, key in ((r_id, '9,1,1,0'), (l_id, '0,0,0,0')):
            page.click(f'#idm-list .idm-row[data-idm-layer="{lid}"][data-idm-key="{key}"] input[data-idm-swap]')
            settled(page, lambda: [r['key'] for r in swapped_tab(page)], lambda v, k=key: k in v)
        swapped = ['Col 1, Row 4 · Top left module', 'Col 10, Row 1 · Top right module']
        assert settled(page, lambda: [r['text'] for r in swapped_tab(page)], lambda v: v == swapped) == swapped
        assert page.evaluate(ROWS_TAB_JS) == [['Group 1 · 2 marks', 'bottom'], ['Group 1 · 2 swapped', 'bottom']]
        assert settled(ph, lambda: [r['text'] for r in swapped_phone(ph)], lambda v: v == swapped) == swapped
        assert settled(ph, lambda: ph.evaluate(ROWS_PHONE_JS), lambda v: len(v) == 2) \
            == [['Group 1', 'bottom'], ['Group 1', 'bottom']]
        # Clear all counts the joined wall as one screen
        said = page.evaluate("""async () => (await import('/static/js/idm-core.js'))
            .idmClearListPlan(window.app.project, window.canvasRenderer).allText""")
        assert said == 'Clear all 2 marks and 2 swapped modules on 1 screen?', said
        # standing apart (a cabinet's gap), each keeps its own heading
        page.evaluate(SHOW_AT_JS, ['WallR', 0, 192])
        assert settled(page, lambda: [n for n, _ in page.evaluate(ROWS_TAB_JS)], lambda v: len(v) == 4) \
            == ['WallL · 1 mark', 'WallR · 1 mark', 'WallL · 1 swapped', 'WallR · 1 swapped']
        said = page.evaluate("""async () => (await import('/static/js/idm-core.js'))
            .idmClearListPlan(window.app.project, window.canvasRenderer).allText""")
        assert said == 'Clear all 2 marks and 2 swapped modules on 2 screens?', said
        assert not ph._errors and not page._errors, (ph._errors, page._errors)
    finally:
        page.evaluate("() => window.app._idmSetField({rowsFrom: {}})")
        ctx.close()


# A 3-high CENTER between two 4-high wings, 64 px cabinets, side by side.
MIXED_SHOW_JS = replaces_show("""async () => {
    const put = (url, body) => fetch(url, {method: 'PUT',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const post = (url, body) => fetch(url, {method: 'POST',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const project = await (await fetch('/api/project')).json();
    const first = Object.assign({}, project.canvases[0], {
        raster_width: 1920, raster_height: 1080, show_raster_width: 1920, show_raster_height: 1080,
        workspace_x: 0, workspace_y: 0, visible: true});
    project.layers = []; project.groups = [];
    project.canvases = [first];
    project.active_canvas_id = first.id;
    delete project.idmField;
    await put('/api/project', project);
    const add = (name, c, r, x) => post('/api/layer/add', {name, columns: c, rows: r,
        cabinet_width: 64, cabinet_height: 64, offset_x: x, offset_y: 0, canvas_id: first.id});
    await add('WingL', 3, 4, 0);
    await add('CENTER', 4, 3, 192);
    await add('WingR', 3, 4, 448);
    window.app.closeAllOutputDisplays();
    window.app._idmClearHighlight();
    window.app.loadProject();
}""")


def test_rows_count_within_each_column_on_a_wall_of_mixed_heights(page, e2e_server, pw_browser):
    """Owner, 2026-12-10: a 3-high CENTER grouped between two 4-high
    wings read Row 2 to 4 (or 4 to 2) in its columns, as the rows were
    counted on the whole joined wall's height: "it is showing 4 rows in
    columns that have 3 rows". Rows count within each column's own
    cabinets: CENTER's columns read Row 1 to 3 from their own top or their
    own bottom cabinet, lined up at the top or at the bottom, from the
    front or the back, either Match Show Look; the wings keep 1 to 4 and
    Col still counts across the wall. A member stacked on another counts on
    through it, and a column only one member tall counts its own. The
    tab's list, the phone's list and the readout agree."""
    page.evaluate(MIXED_SHOW_JS)
    page.wait_for_function("() => { const ls = (window.app.project && window.app.project.layers) || [];"
                           " return ls.length === 3 && ls.some(l => l.name === 'CENTER'); }", timeout=10000)
    page.wait_for_timeout(400)
    open_tab(page)
    gid = page.evaluate("""async () => {
        const app = window.app, ls = ['WingL', 'CENTER', 'WingR'].map(n => app.project.layers.find(x => x.name === n));
        app.selectLayer(ls[0]);
        app.selectedLayerIds = new Set(ls.map(l => l.id));
        return await app.groupSelectedLayers(); }""")
    assert gid, 'the three screens grouped'
    settled(page, lambda: page.evaluate("""async () => (await (await fetch('/api/project')).json())
        .layers.filter(l => l.group_id).length"""), lambda n: n == 3)
    for name in ('WingL', 'CENTER', 'WingR'):
        set_layout(page, name, 2, 2)
    put_marks(page, 'WingL', 2, 2, ['2,0,0,0', '2,3,0,1'])
    put_marks(page, 'CENTER', 2, 2, ['0,0,0,0', '0,1,0,0', '0,2,0,1'])
    put_marks(page, 'WingR', 2, 2, ['0,0,0,0', '0,3,0,1'])
    first = page.evaluate("() => window.app.project.layers.find(x => x.name === 'WingL').id")
    center = {'0,0,0,0': 1, '0,1,0,0': 2, '0,2,0,1': 3}
    wings = {'WingL': {'2,0,0,0': ('Col 3', 1), '2,3,0,1': ('Col 3', 4)},
             'WingR': {'0,0,0,0': ('Col 8', 1), '0,3,0,1': ('Col 8', 4)}}

    def rows(name, back):
        return {k: v.split(' · ')[0] for k, v in places(page, name, back).items()}

    def check(rows_from):
        flip = (lambda n, tall: tall + 1 - n) if rows_from == 'bottom' else (lambda n, tall: n)
        want = {k: f'Col 4, Row {flip(n, 3)}' for k, n in center.items()}
        for back in (False, True):
            for look in ('pixel', 'hung'):
                page.evaluate("(look) => window.app._idmSetField({look})", look)
                settled(page, lambda: rows('CENTER', back), lambda v: v == want)
                assert rows('CENTER', back) == want, (rows_from, back, look, rows('CENTER', back))
                for wing, keys in wings.items():
                    assert rows(wing, back) == {k: f'{c}, Row {flip(n, 4)}' for k, (c, n) in keys.items()}, \
                        (wing, rows_from, back, look)
        page.evaluate("() => window.app._idmSetField({look: 'pixel'})")
        return want

    try:
        for top in (0, 64):         # CENTER lined up with the wings' top, then their bottom
            page.evaluate(SHOW_AT_JS, ['CENTER', 192, top])
            for rows_from in ('top', 'bottom'):
                page.evaluate("([id, v]) => window.app._idmSetRowsFrom(id, v)", [first, rows_from])
                check(rows_from)
        # the readout and both lists say the same (lined up at the bottom,
        # Rows from Bottom): CENTER's bottom cabinet is Row 1
        got = page.evaluate("""() => { const app = window.app, c = app.project.layers.find(x => x.name === 'CENTER');
            return [app._idmDescribe(c, '0,2,0,1', {bottom: true}).place,
                    app._idmDescribe(c, '0,0,0,0', {bottom: true}).place]; }""")
        assert got == ['Col 4, Row 1 · Bottom left module', 'Col 4, Row 3 · Top left module'], got
        page.evaluate("""() => { const c = window.app.project.layers.find(x => x.name === 'CENTER');
            window.app._idmSetHighlight(c.id, '0,2,0,1'); }""")
        assert settled(page, lambda: page.inner_text('#idm-hl-readout'),
                       lambda v: v == 'Col 4, Row 1 · Bottom left module') == 'Col 4, Row 1 · Bottom left module'
        want = ['Col 3, Row 1 · Bottom left module', 'Col 3, Row 4 · Top left module',
                'Col 4, Row 1 · Bottom left module', 'Col 4, Row 2 · Top left module',
                'Col 4, Row 3 · Top left module',
                'Col 8, Row 1 · Bottom left module', 'Col 8, Row 4 · Top left module']
        assert settled(page, lambda: [r['text'] for r in tab_rows(page)], lambda v: v == want) == want
        ctx, ph = open_phone(pw_browser, e2e_server)
        try:
            open_swap(ph)
            assert settled(ph, lambda: [r['text'] for r in phone_rows(ph)], lambda v: v == want) == want
            close_swap(ph)
            assert settled(ph, lambda: ph.inner_text('#ph-place'),
                           lambda v: v == 'Col 4, Row 1 · Bottom left module') == 'Col 4, Row 1 · Bottom left module'
            assert not ph._errors and not page._errors, (ph._errors, page._errors)
        finally:
            ctx.close()
        # stacked: CENTER (3 high) set on top of WingL (4 high, 3 wide):
        # WingL's columns count on through CENTER above them (Row 1 to 7),
        # CENTER's fourth column, over nothing, counts its own 3
        page.evaluate(SHOW_AT_JS, ['CENTER', 0, -192])
        page.evaluate(SHOW_AT_JS, ['WingR', 1200, 0])     # off on its own
        page.evaluate("([id, v]) => window.app._idmSetRowsFrom(id, v)", [first, 'bottom'])
        put_marks(page, 'CENTER', 2, 2, ['0,0,0,0', '3,0,0,0', '3,2,0,1'])
        want_c = {'0,0,0,0': 'Col 1, Row 7', '3,0,0,0': 'Col 4, Row 3', '3,2,0,1': 'Col 4, Row 1'}
        assert settled(page, lambda: rows('CENTER', False), lambda v: v == want_c) == want_c
        assert rows('WingL', False) == {'2,0,0,0': 'Col 3, Row 4', '2,3,0,1': 'Col 3, Row 1'}
        page.evaluate("([id, v]) => window.app._idmSetRowsFrom(id, v)", [first, 'top'])
        want_c = {'0,0,0,0': 'Col 1, Row 1', '3,0,0,0': 'Col 4, Row 1', '3,2,0,1': 'Col 4, Row 3'}
        assert settled(page, lambda: rows('CENTER', False), lambda v: v == want_c) == want_c
        assert rows('WingL', False) == {'2,0,0,0': 'Col 3, Row 4', '2,3,0,1': 'Col 3, Row 7'}
    finally:
        page.evaluate("() => window.app._idmSetField({rowsFrom: {}, look: 'pixel'})")


# ── holding an arrow ──────────────────────────────────────────────────────

HOLD_SPY_JS = """() => {
    const p = window.idmPhone;
    window.__moves = []; window.__sends = [];
    if (!window.__holdSpy) {
        window.__holdSpy = true;
        const move = p.jobs.move;
        p.jobs.move = function (...a) { window.__moves.push(performance.now()); return move.apply(this, a); };
        const s = p.socket(), emit = s.emit.bind(s);
        s.emit = (ev, ...a) => { if (ev === 'idm_highlight') window.__sends.push(performance.now()); return emit(ev, ...a); };
    }
}"""

PRESS_JS = """([dir, type]) => {
    const b = document.querySelector(`[data-ph-move="${dir}"]`);
    b.dispatchEvent(new PointerEvent(type, {pointerId: 7, button: 0, isPrimary: true, pointerType: 'touch',
                                            bubbles: true, cancelable: true}));
    return performance.now();
}"""


def test_redo_puts_back_what_the_phones_undo_took_back(page, e2e_server, pw_browser):
    """Owner, 2026-11-24: Undo and Redo share the main screen's bottom row.
    Redo puts back what this phone's Undo took back (a mark, an uncheck),
    the way Undo goes, and the computer's history follows it (the phone's
    changes are one step of their own there, 2026-11-18: an Undo here that
    takes the screen back takes that step away, a Redo here brings it
    back); gray when there is nothing to redo, and live: when the computer
    undoes the phone's changes it grays, when the computer redoes them it
    comes back. A new change here ends the redo steps."""
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0'])
    page.click('#idm-list .idm-row[data-idm-key="0,0,0,0"] input[data-idm-swap]')
    settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '0,0,0,0' in v.get('swapped', {}))
    ctx, ph = open_phone(pw_browser, e2e_server)
    marked = lambda key: lambda v: v and key in v['marks']  # noqa: E731
    unmarked = lambda key: lambda v: v and key not in v['marks']  # noqa: E731
    swapped = lambda key: lambda v: v and key in v.get('swapped', {})  # noqa: E731
    try:
        assert ph.is_visible('#ph-redo') and ph.inner_text('#ph-redo') == 'Redo'
        assert ph.is_disabled('#ph-redo') and ph.is_disabled('#ph-undo')
        # a mark, undone, redone
        page.evaluate("""() => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
            window.app._idmSetHighlight(a.id, '1,0,1,1'); }""")
        settled(ph, lambda: phone_hl(ph), lambda v: v == ['IdmA', '1,0,1,1'])
        ph.tap('#ph-mark')
        settled(page, lambda: served_idm(page, 'IdmA'), marked('1,0,1,1'))
        settled(ph, lambda: ph.is_enabled('#ph-undo'), lambda v: v)
        assert ph.is_disabled('#ph-redo')
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,1,1' in v)
        h0 = history_index(page)
        ph.tap('#ph-undo')
        settled(page, lambda: served_idm(page, 'IdmA'), unmarked('1,0,1,1'))
        assert settled(ph, lambda: ph.is_enabled('#ph-redo'), lambda v: v) is True
        # the computer's step for the phone's change goes with it
        assert settled(page, lambda: history_index(page), lambda v: v == h0 - 1) == h0 - 1
        ph.tap('#ph-redo')
        got = settled(page, lambda: served_idm(page, 'IdmA'), marked('1,0,1,1'))
        assert got['marks']['1,0,1,1'] == {'style': 'color', 'color': '#ff1a1a'}, got
        assert 'Redone: Mark Module' in toast_text(ph)
        assert settled(ph, lambda: ph.is_disabled('#ph-redo'), lambda v: v) is True
        # and comes back with the Redo
        assert settled(page, lambda: history_index(page), lambda v: v == h0) == h0
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,1,1' in v)
        # an uncheck on the Swapped list, undone, redone
        open_swap(ph)
        ph.tap('#ph-swapped-list .ph-row[data-ph-key="0,0,0,0"] input')
        settled(page, lambda: served_idm(page, 'IdmA'), marked('0,0,0,0'))
        close_swap(ph)
        ph.tap('#ph-undo')
        settled(page, lambda: served_idm(page, 'IdmA'), swapped('0,0,0,0'))
        assert 'Undone: Module Not Swapped' in toast_text(ph)
        assert settled(ph, lambda: ph.is_enabled('#ph-redo'), lambda v: v) is True
        ph.tap('#ph-redo')
        got = settled(page, lambda: served_idm(page, 'IdmA'), marked('0,0,0,0'))
        assert 'swapped' not in got, got
        assert 'Redone: Module Not Swapped' in toast_text(ph)
        # the end of the redo steps: gray
        assert settled(ph, lambda: ph.is_disabled('#ph-redo'), lambda v: v) is True
        # live: the phone undoes; the computer undoes the phone's changes
        # (the mark goes too), so Redo grays; the computer redoes them, so
        # Redo is back
        ph.tap('#ph-undo')
        settled(page, lambda: served_idm(page, 'IdmA'), swapped('0,0,0,0'))
        assert settled(ph, lambda: ph.is_enabled('#ph-redo'), lambda v: v) is True
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '0,0,0,0' not in v)
        page.evaluate("() => window.app.undo()")
        settled(page, lambda: served_idm(page, 'IdmA'), unmarked('1,0,1,1'))
        assert settled(ph, lambda: ph.is_disabled('#ph-redo'), lambda v: v) is True
        page.evaluate("() => window.app.redo()")
        settled(page, lambda: served_idm(page, 'IdmA'), marked('1,0,1,1'))
        assert settled(ph, lambda: ph.is_enabled('#ph-redo'), lambda v: v) is True
        # a new change here ends the redo steps
        ph.tap('#ph-mark')
        settled(page, lambda: served_idm(page, 'IdmA'), unmarked('1,0,1,1'))
        assert settled(ph, lambda: ph.is_disabled('#ph-redo'), lambda v: v) is True
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


# The phone's answers to its screen saves, held until the test lets them go:
# a save's answer comes back by its own way, apart from the socket, and can
# land after a newer message the socket brought.
HOLD_ANSWERS_JS = """() => {
    window.__held = []; window.__answered = 0; window.__holding = true;
    if (window.__holdSpy) return;
    window.__holdSpy = true;
    const f = window.fetch;
    window.fetch = (u, o) => {
        const p = f(u, o);
        if (!(window.__holding && o && o.method === 'PUT' && String(u).startsWith('/api/layer/'))) return p;
        const read = p.then(r => {
            const json = r.json.bind(r);
            r.json = () => json().then(v => { window.__answered += 1; return v; });
            return r;
        });
        return new Promise(go => window.__held.push(() => go(read)));
    };
}"""

LET_ANSWERS_GO_JS = """() => { window.__holding = false; const n = window.__held.length;
    window.__held.splice(0).forEach(go => go()); return n; }"""


def phone_marks(ph, name):
    return ph.evaluate("""(name) => {
        const l = window.idmPhone.app.project.layers.find(x => x.name === name);
        return Object.keys((l && l.idm && l.idm.marks) || {}).sort();
    }""", name)


def test_a_late_answer_to_the_phone_never_puts_an_older_screen_back(page, e2e_server, pw_browser):
    """Run in parallel on the PC (2026-11-25), the Redo test above failed 2
    of 3 times: the computer undid the phone's changes and the phone's Redo
    stayed lit. The phone's Undo had saved the screen, and the answer to that
    save reached the phone after the computer's undo did, by its own way
    apart from the socket; the phone took the answer in anyway, so it showed
    the screen from before the computer's undo (a mark the show no longer
    had) and offered a Redo of it. Here the answer is held until the
    computer's undo is in, the order that failed, every time. The phone keeps
    what the show holds, and Redo stays gray."""
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        # two marks from the phone: one step on the computer
        for key in ('1,0,1,1', '2,1,0,0'):
            page.evaluate("""(key) => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
                window.app._idmSetHighlight(a.id, key); }""", key)
            settled(ph, lambda: phone_hl(ph), lambda v, key=key: v == ['IdmA', key])
            ph.tap('#ph-mark')
            settled(page, lambda: served_idm(page, 'IdmA'), lambda v, key=key: v and key in v['marks'])
            settled(page, lambda: marks_of(page, 'IdmA'), lambda v, key=key: key in v)
        assert settled(ph, lambda: len(ph.evaluate("() => window.idmPhone.S.undo")), lambda v: v == 2) == 2
        # the phone undoes the second; its answer is held
        ph.evaluate(HOLD_ANSWERS_JS)
        ph.tap('#ph-undo')
        settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '2,1,0,0' not in v['marks'])
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '2,1,0,0' not in v)
        assert ph.evaluate("() => window.__held.length") == 1
        assert settled(ph, lambda: ph.is_enabled('#ph-redo'), lambda v: v) is True
        # the computer undoes the phone's changes: the first mark goes too
        page.evaluate("() => window.app.undo()")
        got = settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and sorted(v['marks']) == ['0,0,0,0'])
        assert sorted(got['marks']) == ['0,0,0,0'], got
        assert settled(ph, lambda: phone_marks(ph, 'IdmA'), lambda v: v == ['0,0,0,0']) == ['0,0,0,0']
        assert settled(ph, lambda: ph.is_disabled('#ph-redo'), lambda v: v) is True
        # now the Undo's answer lands, after the computer's undo
        assert ph.evaluate(LET_ANSWERS_GO_JS) == 1
        ph.wait_for_function("() => window.__answered >= 1")
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0']
        assert ph.is_disabled('#ph-redo')
        assert sorted(served_idm(page, 'IdmA')['marks']) == ['0,0,0,0']
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


# The socket's news of the screens on the phone (layer_updated), held in the
# order it came until the test lets it go: on a busy machine the echo of a
# save can land after the phone's next tap.
HOLD_ECHOES_JS = """() => {
    const s = window.idmPhone.socket();
    window.__echoes = [];
    if (window.__echoSpy) return;
    window.__echoSpy = s.listeners('layer_updated').slice();
    s.off('layer_updated');
    s.on('layer_updated', (layer) => { window.__echoes.push(layer); });
}"""

LET_ECHOES_GO_JS = """(n) => { const go = window.__echoes.splice(0, n == null ? window.__echoes.length : n);
    go.forEach(layer => window.__echoSpy.forEach(f => f(layer))); return go.length; }"""


def mark_from_phone(page, ph, key):
    """`key` on IdmA marked from the phone, one undo step there."""
    page.evaluate("""(key) => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(a.id, key); }""", key)
    settled(ph, lambda: phone_hl(ph), lambda v: v == ['IdmA', key])
    ph.tap('#ph-mark')
    settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and key in v['marks'])
    settled(page, lambda: marks_of(page, 'IdmA'), lambda v: key in v)
    assert settled(ph, lambda: len(ph.evaluate("() => window.idmPhone.S.undo")), lambda v: v == 1) == 1


def test_an_older_echo_of_the_phones_own_save_never_undoes_its_newer_tap(page, e2e_server, pw_browser):
    """Fast taps on the phone (2026-11-27): an Undo, then a Redo before the
    Undo's echo came back. The phone took that late echo in, so the screen
    went back to the Undo's copy over the Redo it had already made, and the
    next Undo was refused as a change from another device, the phone's undo
    steps cleared. The phone now drops the echo of an older save of its own
    (a newer one of the screen is on its way), as the computer does, and
    takes in the echo of its newest."""
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        mark_from_phone(page, ph, '1,0,1,1')
        ph.evaluate(HOLD_ECHOES_JS)
        ph.tap('#ph-undo')
        settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,1,1' not in v['marks'])
        ph.tap('#ph-redo')
        # the phone's screen follows the tap at once
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0', '1,0,1,1']
        settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,1,1' in v['marks'])
        assert settled(ph, lambda: ph.evaluate("() => window.__echoes.length"), lambda v: v == 2) == 2
        # the Undo's echo lands after the Redo was made
        assert ph.evaluate(LET_ECHOES_GO_JS, 1) == 1
        seen = phone_marks(ph, 'IdmA')
        ph.tap('#ph-undo')
        assert [seen, toast_text(ph)] == [['0,0,0,0', '1,0,1,1'], 'Undone: Mark Module']
        settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,1,1' not in v['marks'])
        # the Redo's echo, older now, then the last Undo's: the Undo stands
        assert settled(ph, lambda: ph.evaluate("() => window.__echoes.length"), lambda v: v == 2) == 2
        assert ph.evaluate(LET_ECHOES_GO_JS, 1) == 1
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0']
        assert ph.evaluate(LET_ECHOES_GO_JS) == 1
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0']
        assert ph.is_enabled('#ph-redo')
        # and the Redo after it goes through
        ph.tap('#ph-redo')
        assert 'Redone: Mark Module' in toast_text(ph)
        settled(page, lambda: served_idm(page, 'IdmA'), lambda v: v and '1,0,1,1' in v['marks'])
        assert settled(ph, lambda: ph.evaluate("() => window.__echoes.length"), lambda v: v == 1) == 1
        assert ph.evaluate(LET_ECHOES_GO_JS) == 1
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0', '1,0,1,1']
        assert ph.is_enabled('#ph-undo') and ph.is_disabled('#ph-redo')
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


def test_the_phones_saves_of_a_screen_reach_the_computer_in_the_order_made(page, e2e_server, pw_browser):
    """Fast taps on the phone (2026-11-27): an Undo and a Redo both on their
    way at once. Each save carries the screen's whole mark list, and the
    threaded server can finish two of them out of order, so the Undo's copy
    landed last and the show lost the mark the phone had put back. The
    phone now sends a screen's saves one after another, each once the one
    before it is answered, as the computer does; its own screen still
    follows every tap at once. Here the Undo's save is held on its way."""
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    seen, held = [], []

    def hold_first(route):
        if route.request.method != 'PUT':
            route.continue_()
            return
        seen.append(route.request.url)
        if len(seen) == 1:
            held.append(route)
        else:
            route.continue_()

    try:
        mark_from_phone(page, ph, '1,0,1,1')
        ph.route(re.compile(r'/api/layer/\d+\?'), hold_first)
        ph.tap('#ph-undo')
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0']
        ph.tap('#ph-redo')
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0', '1,0,1,1']
        assert settled(ph, lambda: len(held), lambda v: v == 1) == 1
        # what a phone without the order would have sent meanwhile
        for _ in range(20):
            ph.wait_for_timeout(50)
        sent_while_held = len(seen)
        held[0].continue_()
        assert settled(ph, lambda: len(seen), lambda v: v == 2) == 2
        assert settled(ph, lambda: ph.evaluate("""() => { const S = window.idmPhone.S;
            const id = window.idmPhone.app.project.layers.find(x => x.name === 'IdmA').id;
            return S.putEchoed.get(id) === S.putSent.get(id); }"""), lambda v: v) is True
        got = served_idm(page, 'IdmA')
        assert [sorted(got['marks']), sent_while_held] == [['0,0,0,0', '1,0,1,1'], 1], got
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0', '1,0,1,1']
        settled(page, lambda: marks_of(page, 'IdmA'), lambda v: '1,0,1,1' in v)
        assert ph.is_enabled('#ph-undo') and ph.is_disabled('#ph-redo')
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


class PutHolder:
    """The phone's screen saves held on their way while `on`, each let go
    by the test; `seen` is every one the phone sent."""

    def __init__(self, ph):
        self.on, self.seen, self.held = True, [], []
        ph.route(re.compile(r'/api/layer/\d+\?'), self._route)

    def _route(self, route):
        if route.request.method != 'PUT':
            route.continue_()
            return
        self.seen.append(route.request.url)
        if self.on:
            self.held.append(route)
        else:
            route.continue_()

    def release(self):
        self.on = False
        go, self.held = self.held, []
        for route in go:
            route.continue_()
        return len(go)


OTHER_SHOW = 'The computer opened another show, so this change was not saved.'


def served_layer(pg, name):
    return pg.evaluate("""async (name) => {
        const p = await (await fetch('/api/project')).json();
        return p.layers.find(x => x.name === name) || null;
    }""", name)


def test_a_phone_save_queued_before_another_show_opens_never_lands_on_it(page, e2e_server, pw_browser):
    """2026-11-29: the phone sends a screen's saves one after another, so
    a save can wait its turn, or be on its way, when the computer opens
    another show. It used to land there, on the new show's screen of the
    same number. Here the first of two marks is held on its way, the
    second waits behind it, and the computer opens another show with the
    same screen numbers: the held save is refused, the waiting one is
    never sent, the phone says so and shows the new show, and nothing of
    either reaches it."""
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        assert settled(ph, lambda: ph.evaluate("() => window.idmPhone.S.show"), lambda v: bool(v))
        holder = PutHolder(ph)
        for key in ('1,0,1,1', '2,1,0,0'):
            page.evaluate("""(key) => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
                window.app._idmSetHighlight(a.id, key); }""", key)
            settled(ph, lambda: phone_hl(ph), lambda v, key=key: v == ['IdmA', key])
            ph.tap('#ph-mark')
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0', '1,0,1,1', '2,1,0,0']
        assert settled(ph, lambda: len(holder.held), lambda v: v == 1) == 1
        # the computer opens another show: the same screen numbers, other names, no marks
        page.evaluate("""async () => {
            const p = await (await fetch('/api/project')).json();
            p.name = 'Another Show';
            p.layers.forEach(l => { l.name = 'Other' + l.name.slice(3); if (l.idm) l.idm.marks = {}; });
            await fetch('/api/project?reason=open', {method: 'PUT',
                headers: {'Content-Type': 'application/json'}, body: JSON.stringify(p)});
            window.app.loadProject();
        }""")
        assert settled(page, lambda: page.evaluate("() => window.app.project.layers.map(l => l.name).sort()"),
                       lambda v: v == ['OtherA', 'OtherB']) == ['OtherA', 'OtherB']
        assert settled(ph, lambda: phone_marks(ph, 'OtherA'), lambda v: v == []) == []
        # the held save goes on its way now; the one behind it never does
        assert holder.release() == 1
        assert settled(ph, lambda: ph.evaluate("() => window.idmPhone.S.putChains.size"), lambda v: v == 0) == 0
        assert settled(ph, lambda: toast_text(ph), lambda v: v == OTHER_SHOW) == OTHER_SHOW
        for _ in range(10):
            ph.wait_for_timeout(50)
        assert len(holder.seen) == 1, holder.seen
        assert not (served_layer(page, 'OtherA').get('idm') or {}).get('marks')
        assert served_layer(page, 'IdmA') is None
        assert phone_marks(ph, 'OtherA') == []
        settled(page, lambda: marks_of(page, 'OtherA'), lambda v: v == {})
        assert ph.evaluate("() => [window.idmPhone.S.undo.length, window.idmPhone.S.redo.length]") == [0, 0]
        assert ph.is_disabled('#ph-undo') and ph.is_disabled('#ph-redo')
        # a tap on the new show saves to it
        page.evaluate("""() => { const a = window.app.project.layers.find(x => x.name === 'OtherA');
            window.app._idmSetHighlight(a.id, '0,0,1,0'); }""")
        settled(ph, lambda: phone_hl(ph), lambda v: v == ['OtherA', '0,0,1,0'])
        ph.tap('#ph-mark')
        got = settled(page, lambda: served_layer(page, 'OtherA'),
                      lambda v: v and sorted(((v.get('idm') or {}).get('marks') or {})) == ['0,0,1,0'])
        assert sorted(got['idm']['marks']) == ['0,0,1,0'], got
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


LOCK_JS = """(on) => { const app = window.app, a = app.project.layers.find(x => x.name === 'IdmA');
    a.locked = on; app.updateLayers([a], true, on ? 'Lock' : 'Unlock'); }"""


def test_a_refused_phone_save_says_why_and_puts_the_tap_back(page, e2e_server, pw_browser):
    """2026-11-29: a save the computer refused showed nothing on the phone,
    which kept a change the show never took. Here the computer locks the
    screen while the phone's save is on its way, and the phone hears none
    of it before the refusal comes: the phone says the screen is locked,
    in the designer's words, and puts the screen back as the show holds
    it. A refused Undo puts its step back too, so Undo still offers it."""
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0'])
    ctx, ph = open_phone(pw_browser, e2e_server)
    locked = 'IdmA is locked. Unlock it to change it.'
    try:
        mark_from_phone(page, ph, '1,0,1,1')
        # a mark, refused
        page.evaluate("""() => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
            window.app._idmSetHighlight(a.id, '2,1,0,0'); }""")
        settled(ph, lambda: phone_hl(ph), lambda v: v == ['IdmA', '2,1,0,0'])
        holder = PutHolder(ph)
        ph.evaluate(HOLD_ECHOES_JS)
        ph.tap('#ph-mark')
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0', '1,0,1,1', '2,1,0,0']
        assert settled(ph, lambda: len(holder.held), lambda v: v == 1) == 1
        page.evaluate(LOCK_JS, True)
        settled(page, lambda: served_layer(page, 'IdmA'), lambda v: v and v.get('locked') is True)
        assert holder.release() == 1
        assert settled(ph, lambda: toast_text(ph), lambda v: v == locked) == locked
        assert settled(ph, lambda: phone_marks(ph, 'IdmA'), lambda v: v == ['0,0,0,0', '1,0,1,1']) \
            == ['0,0,0,0', '1,0,1,1']
        assert sorted(served_layer(page, 'IdmA')['idm']['marks']) == ['0,0,0,0', '1,0,1,1']
        assert ph.evaluate("() => window.idmPhone.S.undo.length") == 1
        # unlocked, and the phone hears all of it
        ph.evaluate(LET_ECHOES_GO_JS)
        page.evaluate(LOCK_JS, False)
        settled(page, lambda: served_layer(page, 'IdmA'), lambda v: v and not v.get('locked'))
        settled(ph, lambda: ph.evaluate("() => window.__echoes.length"), lambda v: v >= 1)
        ph.evaluate(LET_ECHOES_GO_JS)
        assert ph.evaluate("() => window.idmPhone.app.project.layers.find(x => x.name === 'IdmA').locked") is False
        # an Undo, refused: the mark and the Undo step come back
        holder.on = True
        ph.evaluate(HOLD_ECHOES_JS)
        ph.tap('#ph-undo')
        assert phone_marks(ph, 'IdmA') == ['0,0,0,0']
        assert ph.is_enabled('#ph-redo')
        assert settled(ph, lambda: len(holder.held), lambda v: v == 1) == 1
        page.evaluate(LOCK_JS, True)
        settled(page, lambda: served_layer(page, 'IdmA'), lambda v: v and v.get('locked') is True)
        assert holder.release() == 1
        assert settled(ph, lambda: toast_text(ph), lambda v: v == locked) == locked
        assert settled(ph, lambda: phone_marks(ph, 'IdmA'), lambda v: v == ['0,0,0,0', '1,0,1,1']) \
            == ['0,0,0,0', '1,0,1,1']
        assert ph.evaluate("() => [window.idmPhone.S.undo.length, window.idmPhone.S.redo.length]") == [1, 0]
        assert ph.is_enabled('#ph-undo') and ph.is_disabled('#ph-redo')
        assert sorted(served_layer(page, 'IdmA')['idm']['marks']) == ['0,0,0,0', '1,0,1,1']
        ph.evaluate(LET_ECHOES_GO_JS)
        assert not ph._errors, ph._errors
    finally:
        page.evaluate(LOCK_JS, False)
        ctx.close()


def test_holding_a_phone_arrow_speeds_up_and_stops_on_release(page, e2e_server, pw_browser):
    reset_project(page)
    set_layout(page, 'IdmA', 4, 4)
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        ph.evaluate(HOLD_SPY_JS)
        # held 1.3 s: a step at once, the next after a wait, then sooner
        # each step; let go, nothing more
        ph.evaluate(PRESS_JS, ['right', 'pointerdown'])
        ph.wait_for_timeout(1300)
        released = ph.evaluate(PRESS_JS, ['right', 'pointerup'])
        ph.wait_for_timeout(600)
        moves = ph.evaluate("() => window.__moves.slice()")
        sends = ph.evaluate("() => window.__sends.slice()")
        assert [t for t in moves if t > released + 5] == [], (moves, released)
        gaps = [round(b - a) for a, b in zip(moves, moves[1:])]
        assert len(moves) >= 12 and gaps[0] >= 300 and max(gaps[-3:]) <= 70 and gaps[1] > gaps[-1], gaps
        # the highlight traveled: right along IdmA's top row of modules
        assert settled(page, lambda: hl(page), lambda v: v and v[1] != '0,0,0,0' and v[1].endswith(',0'))
        # never more than one send each 40 ms (a timer's slack aside)
        send_gaps = [b - a for a, b in zip(sends, sends[1:])]
        assert sends and len(sends) <= len(moves) and all(g >= 35 for g in send_gaps), send_gaps
        # a tap is one step
        ph.evaluate("() => { window.__moves = []; }")
        ph.tap('[data-ph-move="left"]')
        ph.wait_for_timeout(500)
        assert len(ph.evaluate("() => window.__moves")) == 1
        # the touch canceled (a scroll, a call), or the page losing focus:
        # it stops
        for end in ('pointercancel', 'blur'):
            ph.evaluate("() => { window.__moves = []; }")
            ph.evaluate(PRESS_JS, ['down', 'pointerdown'])
            ph.wait_for_timeout(450)
            if end == 'pointercancel':
                ph.evaluate(PRESS_JS, ['down', 'pointercancel'])
            else:
                ph.evaluate("() => window.dispatchEvent(new Event('blur'))")
            n = len(ph.evaluate("() => window.__moves"))
            ph.wait_for_timeout(500)
            assert len(ph.evaluate("() => window.__moves")) == n and n >= 2, end
        # the main screen's controls stay put: no text picked up, no
        # long-press menu on a held arrow
        css = ph.evaluate("""() => { const s = getComputedStyle(document.querySelector('[data-ph-move="up"]'));
            return [s.userSelect || s.webkitUserSelect, s.touchAction]; }""")
        assert css == ['none', 'none'], css
        assert not ph._errors, ph._errors
    finally:
        ctx.close()


# ── Rows from ─────────────────────────────────────────────────────────────

ROWS_TAB_JS = """() => Array.from(document.querySelectorAll('#idm-list .idm-group, #idm-swapped-list .idm-group')).map(h => [
    h.querySelector('.idm-group-name').textContent,
    h.querySelector('[data-idm-rows][aria-pressed="true"]').dataset.idmRows])"""

ROWS_PHONE_JS = """() => Array.from(document.querySelectorAll('#ph-list .ph-group, #ph-swapped-list .ph-group')).map(h => [
    h.querySelector('.ph-group-name').textContent,
    h.dataset.phRowsFrom])"""

# What the headings say of it, and the switches in the options.
ROWS_SAID_JS = """() => Array.from(document.querySelectorAll('#ph-list .ph-group, #ph-swapped-list .ph-group')).map(h => {
    const way = h.querySelector('.ph-group-rows'); return way ? way.textContent : ''; })"""
ROWS_PICKS_JS = """() => Array.from(document.querySelectorAll('#ph-rows-from .ph-rows')).map(h => [
    h.querySelector('.ph-rows-name').textContent,
    h.querySelector('[data-ph-rows][aria-pressed="true"]').dataset.phRows])"""


def rows_of(pg, name, bottom):
    return pg.evaluate("""async ([name, bottom]) => {
        const core = await import('/static/js/idm-core.js');
        const app = window.app, l = app.project.layers.find(x => x.name === name);
        const field = Object.assign({}, app.project.idmField || {});
        const keep = app.project.idmField;
        app.project.idmField = Object.assign({}, field, {rowsFrom: Object.assign({}, field.rowsFrom || {}, {[l.id]: bottom ? 'bottom' : 'top'})});
        const g = core.idmMarkGroups(window.canvasRenderer, app.project, {}).find(x => x.layer === l);
        const back = core.idmMarkGroups(window.canvasRenderer, app.project, {back: true}).find(x => x.layer === l);
        app.project.idmField = keep;
        return [Object.fromEntries(g.rows.map(r => [r.key, r.place])), Object.fromEntries(back.rows.map(r => [r.key, r.place]))];
    }""", [name, bottom])


def test_rows_count_from_the_top_or_the_bottom_per_screen(page, e2e_server, pw_browser):
    reset_project(page)
    # the defaults, from the Header/Footer side
    got = page.evaluate("""async () => { const c = await import('/static/js/idm-core.js');
        return [{}, {riggingBars: [2]}, {riggingFooterBars: [2, 2]}, {riggingSide: 'footer'},
                {riggingSide: 'footer', riggingFooterBars: []}, {riggingBars: [1], riggingFooterBars: [1]},
                {riggingSide: 'header'}].map(l => c.idmRowsFromDefault(l)); }""")
    assert got == ['top', 'top', 'bottom', 'bottom', 'bottom', 'top', 'top'], got
    # the words: IdmA is 3 x 2 cabinets; from the bottom, row 1 is the
    # bottom row; a module's place in words never changes
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0', '2,1,1,0'])
    top, top_back = rows_of(page, 'IdmA', False)
    bottom, bottom_back = rows_of(page, 'IdmA', True)
    assert top == {'0,0,0,0': 'Col 1, Row 1 · Top left module', '2,1,1,0': 'Col 3, Row 2 · Top right module'}, top
    assert bottom == {'0,0,0,0': 'Col 1, Row 2 · Top left module', '2,1,1,0': 'Col 3, Row 1 · Top right module'}, bottom
    assert bottom_back == {'0,0,0,0': 'Col 1, Row 2 · Top right module', '2,1,1,0': 'Col 3, Row 1 · Top left module'}, bottom_back
    # past 3 x 3 the module's row in its cabinet counts up too
    set_layout(page, 'IdmB', 4, 4)
    put_marks(page, 'IdmB', 4, 4, ['0,0,0,0', '1,1,2,3'])
    top, _ = rows_of(page, 'IdmB', False)
    bottom, bottom_back = rows_of(page, 'IdmB', True)
    assert top == {'0,0,0,0': 'Col 1, Row 1 · Module row 1, col 1', '1,1,2,3': 'Col 2, Row 2 · Module row 4, col 3'}, top
    assert bottom == {'0,0,0,0': 'Col 1, Row 2 · Module row 4, col 1', '1,1,2,3': 'Col 2, Row 1 · Module row 1, col 3'}, bottom
    assert bottom_back == {'0,0,0,0': 'Col 1, Row 2 · Module row 4, col 4', '1,1,2,3': 'Col 2, Row 1 · Module row 1, col 2'}, bottom_back
    # IdmB gets a footer (ground stacked): it starts on Bottom, IdmA on Top
    page.evaluate("""() => { const app = window.app, b = app.project.layers.find(x => x.name === 'IdmB');
        b.riggingFooterBars = [2]; b.riggingSide = 'footer'; app.updateLayers([b], true, 'Footer'); }""")
    page.click('[data-idm-side="front"]')
    assert settled(page, lambda: page.evaluate(ROWS_TAB_JS),
                   lambda v: v == [['IdmA · 2 marks', 'top'], ['IdmB · 2 marks', 'bottom']]) \
        == [['IdmA · 2 marks', 'top'], ['IdmB · 2 marks', 'bottom']]
    texts = [r['text'] for r in tab_rows(page)]
    assert texts == ['Col 1, Row 1 · Top left module', 'Col 3, Row 2 · Top right module',
                     'Col 1, Row 2 · Module row 4, col 1', 'Col 2, Row 1 · Module row 1, col 3'], texts
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        open_swap(ph)
        assert ph.evaluate(ROWS_PHONE_JS) == [['IdmA', 'top'], ['IdmB', 'bottom']]
        # the screens differ: each heading says its way
        assert ph.evaluate(ROWS_SAID_JS) == ['Rows from the top', 'Rows from the bottom']
        open_options(ph)
        assert ph.evaluate(ROWS_PICKS_JS) == [['IdmA', 'top'], ['IdmB', 'bottom']]
        assert [r['text'] for r in phone_rows(ph)] == texts
        assert ph.inner_text('#ph-side-label') == ('Columns counted from the left as you face the front of the wall; '
                                                   'rows from the top or bottom, as set for each screen below.')
        # IdmA to Bottom on the tab: the phone follows live; never an undo step
        h0 = history_index(page)
        a_id = page.evaluate("() => window.app.project.layers.find(x => x.name === 'IdmA').id")
        page.click(f'#idm-list [data-idm-rows="bottom"][data-idm-layer="{a_id}"]')
        assert settled(page, lambda: (served_field(page) or {}).get('rowsFrom'), lambda v: v == {str(a_id): 'bottom'}) \
            == {str(a_id): 'bottom'}
        assert settled(ph, lambda: ph.evaluate(ROWS_PHONE_JS), lambda v: v[0] == ['IdmA', 'bottom'])[0] == ['IdmA', 'bottom']
        assert [r['text'] for r in phone_rows(ph)][:2] == ['Col 1, Row 2 · Top left module', 'Col 3, Row 1 · Top right module']
        assert ph.inner_text('#ph-side-label') == 'Counted from the bottom left as you face the front of the wall.'
        page.wait_for_timeout(300)
        assert history_index(page) == h0
        # the phone flips IdmB to Top: the tab follows live
        assert ph.evaluate(ROWS_SAID_JS) == ['Rows from the bottom'] * 2
        ph.tap('[data-ph-rows="top"][data-ph-layer="%d"]' % page.evaluate(
            "() => window.app.project.layers.find(x => x.name === 'IdmB').id"))
        assert settled(page, lambda: page.evaluate(ROWS_TAB_JS), lambda v: v[1] == ['IdmB · 2 marks', 'top'])[1] \
            == ['IdmB · 2 marks', 'top']
        assert [r['text'] for r in tab_rows(page)][2:] == ['Col 1, Row 1 · Module row 1, col 1',
                                                           'Col 2, Row 2 · Module row 4, col 3']
        # the Swapped list counts the same way; a screen on both lists has
        # one switch in the options
        ph.tap('#ph-list .ph-row[data-ph-key="2,1,1,0"] input')
        assert settled(page, lambda: [r['text'] for r in swapped_tab(page)], lambda v: len(v) == 1) \
            == ['Col 3, Row 1 · Top right module']
        assert settled(ph, lambda: [r['text'] for r in swapped_phone(ph)], lambda v: len(v) == 1) \
            == ['Col 3, Row 1 · Top right module']
        assert [n for n, _ in ph.evaluate(ROWS_PICKS_JS)] == ['IdmA', 'IdmB']
        page.click(f'#idm-swapped-list [data-idm-rows="top"][data-idm-layer="{a_id}"]')
        assert settled(ph, lambda: [r['text'] for r in swapped_phone(ph)], lambda v: v and 'Row 2' in v[0]) \
            == ['Col 3, Row 2 · Top right module']
        assert [r['text'] for r in tab_rows(page)][0] == 'Col 1, Row 1 · Top left module'
        page.click(f'#idm-list [data-idm-rows="bottom"][data-idm-layer="{a_id}"]')
        settled(ph, lambda: ph.evaluate(ROWS_PHONE_JS), lambda v: v and v[0] == ['IdmA', 'bottom'])
        # every screen from the top, the usual: the headings say nothing
        page.click(f'#idm-list [data-idm-rows="top"][data-idm-layer="{a_id}"]')
        assert settled(ph, lambda: ph.evaluate(ROWS_SAID_JS), lambda v: not any(v)) == [''] * 3
        page.click(f'#idm-list [data-idm-rows="bottom"][data-idm-layer="{a_id}"]')
        settled(ph, lambda: ph.evaluate(ROWS_PHONE_JS), lambda v: v and v[0] == ['IdmA', 'bottom'])
        # the phone's readout reads the same way, and says so
        close_swap(ph)
        page.evaluate(f"() => window.app._idmSetHighlight({a_id}, '0,0,0,0')")
        assert settled(ph, lambda: ph.inner_text('#ph-place'), lambda v: v.startswith('Col 1, Row 2')) \
            == 'Col 1, Row 2 · Top left module'
        assert ph.inner_text('#ph-ids') == 'Rows from the bottom · IdmA · Cabinet A1 · Module A1'
        # Undo on the computer leaves the picks as they are
        page.evaluate("() => window.app.undo()")
        page.wait_for_timeout(500)
        assert (served_field(page) or {}).get('rowsFrom', {}).get(str(a_id)) == 'bottom'
        page.evaluate("() => window.app.redo()")
        # a reload keeps them
        open_app(page)
        open_tab(page)
        assert page.evaluate(ROWS_TAB_JS)[0] == ['IdmA · 1 mark', 'bottom']
        assert not ph._errors and not page._errors, (ph._errors, page._errors)
    finally:
        page.evaluate("() => window.app._idmSetField({rowsFrom: {}})")
        ctx.close()


# ── the controls kept to one canvas ───────────────────────────────────────

# Two canvases: IdmA and IdmB on the first, IdmC on the second (beside it in
# the workspace, so a step right off IdmB would land on it if steps left the
# canvas).
TWO_JS = replaces_show("""async () => {
    const put = (url, body) => fetch(url, {method: 'PUT',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const post = (url, body) => fetch(url, {method: 'POST',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    let project = await (await fetch('/api/project')).json();
    const base = Object.assign({}, project.canvases[0], {raster_width: 1920, raster_height: 1080,
        show_raster_width: 1920, show_raster_height: 1080, visible: true});
    delete base.show_workspace_x; delete base.show_workspace_y;
    const one = Object.assign({}, base, {id: 'cOne', name: 'Main', workspace_x: 0, workspace_y: 0});
    const two = Object.assign({}, base, {id: 'cTwo', name: 'Side', workspace_x: 1920, workspace_y: 0});
    project.layers = []; project.groups = [];
    project.canvases = [one, two];
    project.active_canvas_id = 'cOne';
    project.idmHighlight = null;
    await put('/api/project', project);
    await post('/api/layer/add', {name: 'IdmA', columns: 2, rows: 1, cabinet_width: 128, cabinet_height: 128,
        offset_x: 0, offset_y: 0, canvas_id: 'cOne'});
    await post('/api/layer/add', {name: 'IdmB', columns: 2, rows: 1, cabinet_width: 128, cabinet_height: 128,
        offset_x: 1664, offset_y: 0, canvas_id: 'cOne'});
    await post('/api/layer/add', {name: 'IdmC', columns: 2, rows: 1, cabinet_width: 128, cabinet_height: 128,
        offset_x: 0, offset_y: 0, canvas_id: 'cTwo'});
    window.app.closeAllOutputDisplays();
    window.app._idmClearHighlight();
    window.app.loadProject();
}""")


def two_canvases(pg):
    pg.evaluate(TWO_JS)
    pg.wait_for_function("() => window.app.project && (window.app.project.layers || []).length === 3"
                         " && (window.app.project.canvases || []).length === 2", timeout=10000)
    pg.wait_for_timeout(400)
    open_tab(pg)
    pg.mouse.move(5, 5)
    pg.evaluate("() => window.app._idmClearHighlight()")


FAKE_PAD_JS = """() => {
    const pad = {id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
        index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], timestamp: 0,
        buttons: Array.from({length: 17}, () => ({pressed: false, touched: false, value: 0}))};
    window.__pad = pad;
    window.__focus = true;
    Object.defineProperty(navigator, 'getGamepads', {configurable: true, value: () => [window.__pad, null, null, null]});
    Object.defineProperty(document, 'hasFocus', {configurable: true, value: () => window.__focus});
    const ev = new Event('gamepadconnected');
    ev.gamepad = pad;
    window.dispatchEvent(ev);
}"""

PAD_SEEN = {
    'tab': "([bs, down]) => { const p = window.app._idmPad, s = p && p.pads.get(0); return !!s && bs.every(b => !!s.buttons[b] === down); }",
    'phone': "([bs, down]) => { const s = window.idmPhone.S.pads.get(0); return !!s && bs.every(b => !!s.buttons[b] === down); }",
}


def pad_tap(pg, kind, *buttons):
    for down in (True, False):
        pg.evaluate("([bs, down]) => bs.forEach(b => { window.__pad.buttons[b].pressed = down; window.__pad.buttons[b].value = down ? 1 : 0; })",
                    [list(buttons), down])
        pg.wait_for_function(PAD_SEEN[kind], arg=[list(buttons), down], timeout=5000)


def test_the_controller_keeps_to_its_canvas_and_view_jumps_canvas(page):
    two_canvases(page)
    page.evaluate(FAKE_PAD_JS)
    page.wait_for_function("() => !!window.app._idmPad.frame")
    # the help list is the one table's
    help_text = page.inner_text('#idm-pad-help')
    assert 'View / Share' in help_text and 'Next canvas' in help_text and 'Next screen on this canvas' in help_text
    assert 'Clear the highlight' not in help_text
    page.evaluate("() => window.app.selectLayer(window.app.project.layers.find(x => x.name === 'IdmB'))")
    tap = lambda *b: pad_tap(page, 'tab', *b)  # noqa: E731
    # Y from no highlight: the first screen on the active canvas
    tap(3)
    assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA')[0] == 'IdmA'
    tap(3)
    assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmB')[0] == 'IdmB'
    # round to the first screen ON THIS CANVAS, never IdmC
    tap(3)
    assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA')[0] == 'IdmA'
    # right along the row stops at the canvas's last module: IdmB's last
    page.evaluate("""() => { const b = window.app.project.layers.find(x => x.name === 'IdmB');
        window.app._idmSetHighlight(b.id, '1,0,0,0'); }""")
    tap(15)
    page.wait_for_timeout(200)
    assert hl(page) == ['IdmB', '1,0,0,0']
    # View / Share: the next canvas, its first module, its name said
    tap(8)
    assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmC') == ['IdmC', '0,0,0,0']
    assert 'Canvas: Side' in page.locator('#app-toast-host').inner_text()
    # and now Y stays on that canvas
    tap(3)
    page.wait_for_timeout(200)
    assert hl(page) == ['IdmC', '0,0,0,0']
    tap(8)
    assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA') == ['IdmA', '0,0,0,0']
    # the keyboard's arrows: unchanged, they keep to the canvas as before
    page.evaluate("""() => { const b = window.app.project.layers.find(x => x.name === 'IdmB');
        window.app._idmSetHighlight(b.id, '1,0,0,0'); }""")
    page.keyboard.press('ArrowRight')
    page.wait_for_timeout(150)
    assert hl(page) == ['IdmB', '1,0,0,0']
    assert not page._errors, page._errors
    unplug(page)


def unplug(pg):
    pg.evaluate("""() => { window.__pad.connected = false;
        const ev = new Event('gamepaddisconnected'); ev.gamepad = window.__pad; window.dispatchEvent(ev);
        Object.defineProperty(navigator, 'getGamepads', {configurable: true, value: () => [null, null, null, null]}); }""")


def test_the_phone_keeps_to_its_canvas_and_a_controller_drives_it(page, e2e_server, pw_browser):
    two_canvases(page)
    set_layout(page, 'IdmC', 2, 1)
    ctx, ph = open_phone(pw_browser, e2e_server)
    try:
        settled(ph, lambda: ph.is_enabled('#ph-canvas-next'), lambda v: v)
        open_menu(ph)
        assert ph.inner_text('#ph-canvas-name') == 'Main'
        ph.tap('#ph-next-screen')
        assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA')[0] == 'IdmA'
        ph.tap('#ph-next-screen')
        assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmB')[0] == 'IdmB'
        ph.tap('#ph-next-screen')
        assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA')[0] == 'IdmA'
        ph.tap('#ph-canvas-next')
        assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmC') == ['IdmC', '0,0,0,0']
        assert ph.inner_text('#ph-canvas-name') == 'Side'
        ph.tap('#ph-next-screen')
        ph.wait_for_timeout(200)
        assert hl(page) == ['IdmC', '0,0,0,0']
        # no controller: the menu has no controller line
        assert not ph.is_visible('#ph-pad-open')
        # a controller paired to the phone: the same map
        ph.evaluate(FAKE_PAD_JS)
        ph.wait_for_function("() => !!window.idmPhone.S.frame")
        # its button list is a screen of its own, from the menu; Back
        # returns to the menu, and the menu's Back to the controls
        ph.wait_for_selector('#ph-pad-open', state='visible')
        ph.tap('#ph-pad-open')
        assert ph.is_visible('#ph-pad-help') and 'View / Share' in ph.inner_text('#ph-pad-help')
        assert 'Clear the highlight' not in ph.inner_text('#ph-pad-help')
        ph.tap('#ph-pad-close')
        ph.wait_for_selector('#ph-pad-sheet', state='hidden')
        ph.wait_for_selector('#ph-menu-sheet', state='visible')
        close_menu(ph)
        tap = lambda *b: pad_tap(ph, 'phone', *b)  # noqa: E731
        tap(15)                       # D-pad right: one module
        assert settled(page, lambda: hl(page), lambda v: v == ['IdmC', '0,0,1,0']) == ['IdmC', '0,0,1,0']
        tap(14)
        assert settled(page, lambda: hl(page), lambda v: v == ['IdmC', '0,0,0,0']) == ['IdmC', '0,0,0,0']
        # RB held: a cabinet
        ph.evaluate("() => { window.__pad.buttons[5].pressed = true; window.__pad.buttons[5].value = 1; }")
        tap(15)
        ph.evaluate("() => { window.__pad.buttons[5].pressed = false; window.__pad.buttons[5].value = 0; }")
        assert settled(page, lambda: hl(page), lambda v: v == ['IdmC', '1,0,0,0']) == ['IdmC', '1,0,0,0']
        # A: mark (one step on the computer); B: the phone's undo
        tap(0)
        got = settled(page, lambda: served_idm(page, 'IdmC'), lambda v: v and '1,0,0,0' in v['marks'])
        assert '1,0,0,0' in got['marks']
        tap(1)
        settled(page, lambda: served_idm(page, 'IdmC'), lambda v: v and v['marks'] == {})
        # A held and moved: a paint, one change
        ph.evaluate("() => { window.__pad.buttons[0].pressed = true; window.__pad.buttons[0].value = 1; }")
        ph.wait_for_function(PAD_SEEN['phone'], arg=[[0], True])
        tap(14)
        ph.evaluate("() => { window.__pad.buttons[0].pressed = false; window.__pad.buttons[0].value = 0; }")
        ph.wait_for_function(PAD_SEEN['phone'], arg=[[0], False])
        got = settled(page, lambda: served_idm(page, 'IdmC'), lambda v: v and len(v['marks']) == 2)
        assert set(got['marks']) == {'1,0,0,0', '0,0,1,0'}, got
        # Y stays on this canvas; View / Share goes to the next
        tap(3)
        ph.wait_for_timeout(200)
        assert hl(page)[0] == 'IdmC'
        tap(8)
        assert settled(page, lambda: hl(page), lambda v: v and v[0] == 'IdmA') == ['IdmA', '0,0,0,0']
        # X: the next field color
        before = (served_field(page) or {}).get('color', '#ffffff')
        tap(2)
        assert settled(page, lambda: (served_field(page) or {}).get('color'), lambda v: v and v != before)
        assert not ph._errors, ph._errors
    finally:
        page.evaluate("() => window.app._idmSetField({color: '#ffffff'})")
        ctx.close()


# ── the QR code ───────────────────────────────────────────────────────────

def svg_matrix(svg):
    """The module matrix an SVG from qr-code.js draws (quiet zone off)."""
    n = int(re.search(r'viewBox="0 0 (\d+) \d+"', svg).group(1))
    dark = set((int(x), int(y)) for x, y in re.findall(r'M(\d+),(\d+)h1v1h-1z', svg))
    q = 4
    return [[1 if (x + q, y + q) in dark else 0 for x in range(n - 2 * q)] for y in range(n - 2 * q)]


def test_the_qr_code_reads_back_as_the_address(page):
    texts = ['http://192.168.1.20:8050/idm-phone', 'http://10.0.0.7/idm-phone',
             'https://172.16.250.199:65535/idm-phone', 'a', 'x' * 100, 'y' * 150, 'z' * 213]
    got = page.evaluate("""async (texts) => {
        const m = await import('/static/js/qr-code.js');
        return texts.map(t => [m.qrMatrix(t).map(r => r.map(v => v ? 1 : 0)), m.qrSvg(t)]);
    }""", texts)
    versions = []
    for text, (matrix, svg) in zip(texts, got):
        out = qr_reader.read(matrix)
        assert out['text'] == text and out['level'] == 'M', out
        assert svg_matrix(svg) == matrix
        versions.append(out['version'])
    assert versions[0] == 3 and versions[-1] == 10, versions
    assert page.evaluate("async () => (await import('/static/js/qr-code.js')).qrMatrix('w'.repeat(300))") is None


def test_use_a_phone_shows_the_code_and_the_address(page, e2e_server):
    import routes_idm_phone as rp
    port = int(e2e_server.rsplit(':', 1)[1].strip('/'))
    keep = (rp._lan_addresses, getattr(app_module, 'BOUND_HOST', None))
    rp._lan_addresses = lambda: ['192.168.1.20', '10.0.0.7']
    app_module.BOUND_HOST = '0.0.0.0'
    try:
        reset_project(page)
        page.evaluate("() => localStorage.removeItem('lrdIdmPhoneAddress')")
        assert page.is_visible('#idm-phone-open')
        page.click('#idm-phone-open')
        page.wait_for_selector('#idm-phone-qr svg', state='visible')
        # a dialog in the middle of the window, in the app's dialog style
        box = page.evaluate("""() => {
            const el = document.querySelector('#idm-phone-modal .modal-content');
            const c = el.getBoundingClientRect();
            const h = getComputedStyle(document.querySelector('#idm-phone-modal h2'));
            return {dx: (c.left + c.width / 2) - window.innerWidth / 2, dy: (c.top + c.height / 2) - window.innerHeight / 2,
                    top: c.top, left: c.left, w: c.width, padLeft: parseFloat(h.paddingLeft), bar: h.borderLeftWidth,
                    bg: getComputedStyle(el).backgroundColor};
        }""")
        assert abs(box['dx']) <= 1 and abs(box['dy']) <= 1, box
        assert box['top'] > 40 and box['left'] > 40 and 300 < box['w'] <= 480, box
        assert box['padLeft'] >= 12 and box['bar'] == '3px', box
        assert box['bg'] not in ('rgba(0, 0, 0, 0)', 'transparent'), box
        qr_box = page.locator('#idm-phone-qr svg').bounding_box()
        assert qr_box['width'] >= 180 and qr_box['height'] >= 180, qr_box
        url = f'http://192.168.1.20:{port}/idm-phone'
        assert page.inner_text('#idm-phone-url') == url
        assert qr_reader.read(svg_matrix(page.inner_html('#idm-phone-qr')))['text'] == url
        # two networks: a picker, and the pick is remembered
        assert page.is_visible('#idm-phone-address')
        page.select_option('#idm-phone-address', '10.0.0.7')
        url2 = f'http://10.0.0.7:{port}/idm-phone'
        assert page.inner_text('#idm-phone-url') == url2
        assert qr_reader.read(svg_matrix(page.inner_html('#idm-phone-qr')))['text'] == url2
        page.click('#idm-phone-close')
        page.click('#idm-phone-open')
        page.wait_for_function("(u) => document.getElementById('idm-phone-url').textContent === u", arg=url2)
        page.click('#idm-phone-close')
        # set to this computer only: no code, and what to change
        app_module.BOUND_HOST = '127.0.0.1'
        page.click('#idm-phone-open')
        page.wait_for_function("() => document.getElementById('idm-phone-note').textContent.includes('this computer only')")
        assert not page.is_visible('#idm-phone-qr svg')
        note = page.inner_text('#idm-phone-note')
        assert 'set to this computer only' in note and 'All Interfaces' in note, note
        page.keyboard.press('Escape')
        assert not page.is_visible('#idm-phone-modal')
        assert not page._errors, page._errors
    finally:
        rp._lan_addresses, app_module.BOUND_HOST = keep


# ── pictures for the record ───────────────────────────────────────────────

SHOTS = os.environ.get('LRD_IDM_SHOTS')


@pytest.mark.skipif(not SHOTS, reason='set LRD_IDM_SHOTS to a folder to save the screenshots')
def test_screenshots(page, e2e_server, pw_browser):
    import routes_idm_phone as rp
    reset_project(page)
    set_layout(page, 'IdmA', 2, 2)
    put_marks(page, 'IdmA', 2, 2, ['0,0,0,0', '1,0,1,1', '2,1,0,0'])
    set_layout(page, 'IdmB', 2, 2)
    put_marks(page, 'IdmB', 2, 2, ['0,0,1,1', '1,1,0,0'])
    # IdmB stands on the ground (a footer): its rows count from the bottom
    page.evaluate("""() => { const app = window.app, b = app.project.layers.find(x => x.name === 'IdmB');
        b.riggingFooterBars = [2]; b.riggingSide = 'footer'; app.updateLayers([b], true, 'Footer'); }""")
    # two checked Swapped, so the Swapped list shows under the open one
    for name, key in (('IdmA', '0,0,0,0'), ('IdmB', '1,1,0,0')):
        page.click(f'#idm-list .idm-row[data-idm-key="{key}"] input[data-idm-swap]')
        settled(page, lambda name=name, key=key: served_idm(page, name), lambda v, key=key: v and key in v.get('swapped', {}))
    page.evaluate("""() => { const a = window.app.project.layers.find(x => x.name === 'IdmA');
        window.app._idmSetHighlight(a.id, '1,0,1,1'); }""")
    for size in ((390, 844), (375, 667)):
        ctx, ph = open_phone(pw_browser, e2e_server, size=size)
        tag = f'{size[0]}x{size[1]}'
        try:
            ph.wait_for_timeout(500)
            ph.screenshot(path=os.path.join(SHOTS, f'idm-phone-main-dark-{tag}.png'))
            open_menu(ph)
            ph.wait_for_timeout(300)
            ph.screenshot(path=os.path.join(SHOTS, f'idm-phone-menu-dark-{tag}.png'))
            close_menu(ph)
            open_swap(ph)
            ph.wait_for_timeout(300)
            ph.screenshot(path=os.path.join(SHOTS, f'idm-phone-swap-list-dark-{tag}.png'))
            if size == (390, 844):
                open_options(ph)
                ph.tap('[data-ph-side="back"]')
                ph.wait_for_timeout(200)
                ph.screenshot(path=os.path.join(SHOTS, f'idm-phone-swap-list-options-dark-{tag}.png'))
                close_options(ph)
                ph.wait_for_timeout(200)
                ph.screenshot(path=os.path.join(SHOTS, f'idm-phone-swap-list-back-dark-{tag}.png'))
                open_options(ph)
                ph.tap('[data-ph-side="front"]')
                close_swap(ph)
                ph.tap('#ph-theme')
                ph.wait_for_timeout(200)
                ph.screenshot(path=os.path.join(SHOTS, f'idm-phone-main-light-{tag}.png'))
                ph.tap('#ph-theme')
        finally:
            ctx.close()
    keep = (rp._lan_addresses, getattr(app_module, 'BOUND_HOST', None))
    rp._lan_addresses = lambda: ['192.168.1.20', '10.0.0.7']
    app_module.BOUND_HOST = '0.0.0.0'
    try:
        page.click('#idm-phone-open')
        page.wait_for_selector('#idm-phone-qr svg', state='visible')
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(SHOTS, 'idm-phone-qr-dialog.png'))
        page.click('#idm-phone-close')
        page.evaluate("() => document.getElementById('idm-list').scrollIntoView({block: 'center'})")
        page.wait_for_timeout(200)
        page.screenshot(path=os.path.join(SHOTS, 'idm-tab-swap-list.png'))
    finally:
        rp._lan_addresses, app_module.BOUND_HOST = keep

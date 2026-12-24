"""A fiber's type changes in place (owner, 2026-12-24: "I have TAC [6] here
but want it to be mtp 24"; processor_catalog store_fiber_retype).

What this file pins:

* PUT /api/fiber-cables/<id> with another kind turns the cable into that
  type: every link stays on its strand numbers, strand names and bad
  strands stay where the strand is, and what belongs to the old type goes
  (a TAC's ends and duplex plugs, an MTP's polarity); a TAC takes the ends
  sent.
* Nothing goes silently: the change goes through, and its note (and the
  log) says the new type and every setting that went with the old one -
  the fan-outs on its links where it becomes an opticalCON, an MTP's Type
  B or C polarity, names and bad marks on strands it has no more.
* A name the app gave ("TAC A") becomes the new type's next free one
  ("MTP A", "MTP B" where that is taken, "DUO 1"); a typed one ("TAC H5")
  stays.
* A type with no strand for a patch, an output or a barrel's strand is
  refused with the strand, and nothing changes. A Cat snake never becomes
  a fiber, nor a fiber one.
* Only that fiber changes: a barrel that read its strands off two equal
  sizes has them written down, so it joins the same strands as before,
  and a TAC meeting an MTP counts one hybrid barrel a strand.
* On the Fiber Plan tab: the selected fiber's Type list changes it (the
  Strands field follows), so does Change type on its right-click menu,
  each one undo step that moves nothing on the tab; a fiber that feeds a
  locked screen is refused, on the page and by the server. The Data tab's
  hardware tray has the same Type list on a link's Edit.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_type_change.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

H4 = 'novastar-card-h-4xfiber'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the server, through the Flask client ─────────────────────────────────

def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:300]
    return resp.get_json()


def _refused(resp, code=400):
    assert resp.status_code == code, resp.get_data(as_text=True)[:300]
    return resp.get_json()['error']


def _boxes(client, n=2):
    st = _ok(client.post('/api/processors', json={'deviceId': 'novastar-h9'}), 201)
    pid = st['processors'][-1]['id']
    st = _ok(client.put(f'/api/processors/{pid}/slots/0', json={'deviceId': H4}))
    cid = next(p for p in st['processors'] if p['id'] == pid)['slots'][0]['card']['id']
    for _ in range(n):
        st = _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                             json={'deviceId': 'novastar-cvt10'}), 201)
    card = next(p for p in st['processors'] if p['id'] == pid)['slots'][0]['card']
    return pid, [b['id'] for b in card['cvts']]


def _cable(client, cid):
    st = client.get('/api/processors').get_json()
    return next(c for c in st['fiberCables'] if c['id'] == cid)


def _links(client, pid, box):
    st = client.get('/api/processors').get_json()
    for proc in st['processors']:
        for slot in proc['slots']:
            for b in (slot.get('card') or {}).get('cvts') or []:
                if b['id'] == box:
                    return b.get('fiberLinks') or {}
    return {}


def _new(client, **body):
    return _ok(client.post('/api/fiber-cables', json=body), 201)['fiberCables'][-1]


def _put_link(client, pid, box, key, cable, strands):
    _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/{key}',
                   json={'cable': cable, 'strands': strands}))


def test_a_tac_becomes_an_mtp_24_with_every_patch_on_its_strands(client):
    pid, (a, b) = _boxes(client)
    tac = _new(client, kind='tac', strands=6, connector='LC duplex')
    assert tac['name'] == 'TAC A'
    _put_link(client, pid, a, 'p1', tac['id'], [1, 2])
    _put_link(client, pid, b, 'p1', tac['id'], [5, 6])
    url = f'/api/fiber-cables/{tac["id"]}'
    _ok(client.put(url, json={'duplex': True, 'strandName': {'strand': 5, 'name': 'spare'}}))
    _ok(client.put(f'{url}/strands/4', json={'bad': True}))
    c = _ok(client.put(url, json={'kind': 'mtp', 'strands': 24}))
    c = next(x for x in c['fiberCables'] if x['id'] == tac['id'])
    assert (c['kind'], c['strands'], c['name']) == ('mtp', 24, 'MTP A')
    assert 'connector' not in c and 'duplex' not in c and c.get('polarity', 'A') == 'A'
    assert c['strandNames'] == {'5': 'spare'} and c['badStrands'] == [4]
    assert _links(client, pid, a)['p1']['strands'] == [1, 2]
    assert _links(client, pid, b)['p1']['strands'] == [5, 6]
    assert _links(client, pid, a)['p1']['cable'] == tac['id']
    # and back to a TAC: the MTP's polarity goes, the ends sent are taken
    _ok(client.put(url, json={'polarity': 'B'}))
    c = next(x for x in _ok(client.put(url, json={'kind': 'tac', 'strands': 12, 'connector': 'LC duplex'}))['fiberCables']
             if x['id'] == tac['id'])
    assert (c['kind'], c['strands'], c['name'], c['connector']) == ('tac', 12, 'TAC A', 'LC duplex')
    assert 'polarity' not in c
    assert _links(client, pid, b)['p1']['strands'] == [5, 6]


def test_an_app_name_follows_the_type_and_a_typed_one_stays(client):
    pid, (a, b) = _boxes(client)
    mtp = _new(client, kind='mtp', strands=12)
    tac = _new(client, kind='tac', strands=6)
    typed = _new(client, kind='tac', strands=6, name='TAC H5')
    assert (mtp['name'], tac['name']) == ('MTP A', 'TAC A')
    _put_link(client, pid, a, 'p1', tac['id'], [1, 2])
    _put_link(client, pid, b, 'p1', typed['id'], [1, 2])
    # MTP A is taken: the next free letter
    _ok(client.put(f'/api/fiber-cables/{tac["id"]}', json={'kind': 'mtp', 'strands': 24}))
    assert _cable(client, tac['id'])['name'] == 'MTP B'
    _ok(client.put(f'/api/fiber-cables/{typed["id"]}', json={'kind': 'mtp', 'strands': 24}))
    assert _cable(client, typed['id'])['name'] == 'TAC H5'
    # an opticalCON is numbered; a name typed with the change wins
    _ok(client.put(f'/api/fiber-cables/{tac["id"]}', json={'kind': 'opticalcon-duo'}))
    c = _cable(client, tac['id'])
    assert (c['kind'], c['strands'], c['name']) == ('opticalcon-duo', 2, 'DUO 1')
    _ok(client.put(f'/api/fiber-cables/{tac["id"]}', json={'kind': 'tac', 'strands': 4, 'name': 'SR'}))
    assert _cable(client, tac['id'])['name'] == 'SR'


def test_a_type_with_no_strand_for_a_patch_is_refused_and_nothing_changes(client):
    pid, (a, b) = _boxes(client)
    tac = _new(client, kind='tac', strands=12, connector='LC duplex')
    _put_link(client, pid, a, 'p1', tac['id'], [5, 6])
    url = f'/api/fiber-cables/{tac["id"]}'
    before = _cable(client, tac['id'])
    assert _refused(client.put(url, json={'kind': 'mtp', 'strands': 4})) == \
        'Strand 5 is patched, and an MTP 4 has no strand 5. Move or unpatch it first.'
    assert 'an MTP 8 has no strand 5: its strands are 1-4 and 9-12' in \
        _refused(client.put(url, json={'kind': 'mtp', 'strands': 8}))
    assert 'an opticalCON QUAD has no strand 5' in _refused(client.put(url, json={'kind': 'opticalcon-quad'}))
    assert 'has 2 fibers' in _refused(client.put(url, json={'kind': 'opticalcon-duo', 'strands': 4}))
    assert 'whole number' in _refused(client.put(url, json={'kind': 'mtp', 'strands': 0}))
    assert 'Cat snake' in _refused(client.put(url, json={'kind': 'cat-snake'}))
    assert 'kind must be' in _refused(client.put(url, json={'kind': 'hdmi'}))
    assert _cable(client, tac['id']) == before
    assert _links(client, pid, a)['p1'] == {'cable': tac['id'], 'strands': [5, 6]}


def test_what_goes_with_the_old_type_is_said_never_dropped_silently(client):
    """A change goes through and its note says the new type, then every
    setting that went: the fan-outs on its links (an opticalCON has none),
    an MTP's Type B polarity, names and bad marks on strands it has no
    more. The log keeps the same."""
    pid, (a, b) = _boxes(client)
    tac = _new(client, kind='tac', strands=6, connector='LC duplex', name='TAC H5')
    _put_link(client, pid, a, 'p1', tac['id'], [1, 2])
    _put_link(client, pid, b, 'p1', tac['id'], [3, 4])
    for box in (a, b):
        _ok(client.put(f'/api/processors/{pid}/cvts/{box}/fiber-links/p1', json={'extension': {}}))
    assert all('extension' in _links(client, pid, box)['p1'] for box in (a, b))
    url = f'/api/fiber-cables/{tac["id"]}'
    st = _ok(client.put(url, json={'kind': 'opticalcon-quad'}))
    assert st['note'] == ('TAC H5 is an opticalCON QUAD now. The fan-outs on its 2 links are gone, '
                          'since an opticalCON has none.')
    assert not any('extension' in _links(client, pid, box)['p1'] for box in (a, b))
    assert _links(client, pid, b)['p1']['strands'] == [3, 4]
    # nothing went: the note says the new type, and the MTP breakouts and
    # patch cables it comes with (owner, 2026-12-24; test_mtp_breakouts.py)
    st = _ok(client.put(url, json={'kind': 'mtp', 'strands': 12}))
    assert st['note'] == ('TAC H5 is an MTP 12 now. An MTP cannot plug straight into a processor or a box, '
                          'so it has 2 MTP breakouts and 4 patch cables now, each breakout MTP to LC duplex.')
    # a polarity set, names and bad marks past the new count
    _ok(client.put(url, json={'polarity': 'B', 'strandName': {'strand': 11, 'name': 'spare'}}))
    _ok(client.put(f'{url}/strands/12', json={'bad': True}))
    st = _ok(client.put(url, json={'kind': 'tac', 'strands': 8, 'connector': 'LC duplex'}))
    assert st['note'] == ('TAC H5 is a TAC 8 now. Its 2 MTP breakouts and 4 patch cables are gone, '
                          'since a TAC plugs in without them. Its Type B polarity is gone, since a TAC has none. '
                          'The name on strand 11 is gone, since it has no strand 11 now. '
                          'Strand 12 was marked bad, and it has no strand 12 now.')
    # an app name: the note gives the new one
    auto = _new(client, kind='tac', strands=4)
    st = _ok(client.put(f'/api/fiber-cables/{auto["id"]}', json={'kind': 'opticalcon-duo'}))
    assert st['note'] == f'{auto["name"]} is now DUO 1, an opticalCON DUO.'
    # and a plain edit says nothing
    assert 'note' not in _ok(client.put(url, json={'ft': 120}))


def test_the_log_keeps_what_went(client, monkeypatch):
    import routes_processors
    seen = []
    monkeypatch.setattr(routes_processors, 'log_event', lambda name, data=None, *a, **k: seen.append((name, data)))
    pid, (a, _b) = _boxes(client)
    tac = _new(client, kind='tac', strands=6, connector='LC duplex', name='TRUNK')
    _put_link(client, pid, a, 'p1', tac['id'], [1, 2])
    _ok(client.put(f'/api/processors/{pid}/cvts/{a}/fiber-links/p1', json={'extension': {}}))
    st = _ok(client.put(f'/api/fiber-cables/{tac["id"]}', json={'kind': 'opticalcon-duo'}))
    (event,) = [d for n, d in seen if n == 'fiber_cable_type_change']
    assert event['dropped']['extensions'] == [{'box': a, 'key': 'p1', 'kind': 'fanout'}]
    assert event['note'] == st['note'] == ('TRUNK is an opticalCON DUO now. The fan-out on its link is gone, '
                                           'since an opticalCON has none.')
    assert (event['from']['kind'], event['to']['kind']) == ('tac', 'opticalcon-duo')


def test_a_cat_snake_never_becomes_a_fiber(client):
    snake = _new(client, kind='cat-snake', copper='Cat6A', strands=4)
    assert 'A Cat snake cannot become a fiber' in _refused(
        client.put(f'/api/fiber-cables/{snake["id"]}', json={'kind': 'tac', 'strands': 4}))


def _barrel_show(client):
    """HOME (TAC 4) at the processor end, a barrel with no strands written
    down onto RUN (TAC 4), RUN's 1-2 on a box."""
    pid, (a, _b) = _boxes(client)
    home = _new(client, kind='tac', strands=4, connector='LC duplex', name='HOME')
    run = _new(client, kind='tac', strands=4, connector='LC duplex', name='RUN')
    _put_link(client, pid, a, 'p1', run['id'], [1, 2])
    _ok(client.put('/api/project/fiber-plan', json={
        'barrels': [{'id': 'bar1', 'from': home['id'], 'to': run['id'], 'beachId': None}]}))
    return pid, a, home['id'], run['id']


def test_only_that_fiber_changes_and_its_barrel_joins_the_same_strands(client):
    pid, a, home, run = _barrel_show(client)
    st = _ok(client.put(f'/api/fiber-cables/{run}', json={'kind': 'mtp', 'strands': 24}))
    assert _cable(client, run)['kind'] == 'mtp'
    h = _cable(client, home)
    assert (h['kind'], h['strands'], h['name'], h['connector']) == ('tac', 4, 'HOME', 'LC duplex')
    # the barrel joined 1-4 onto 1-4; it still does, written down
    assert st['fiberPlan']['barrels'] == [
        {'id': 'bar1', 'from': home, 'to': run, 'beachId': None, 'fromStrands': [1, 2, 3, 4]}]
    assert _links(client, pid, a)['p1'] == {'cable': run, 'strands': [1, 2]}
    # a TAC meeting an MTP: one hybrid barrel for every strand it joins
    (where,) = st['fiberBarrels']
    (bar,) = where['barrels']
    assert (bar['type'], bar['qty']) == ('LC duplex / MTP hybrid', 4)
    assert bar['from']['strands'] == [1, 2, 3, 4] and bar['to']['strands'] == [1, 2, 3, 4]


def test_a_barrel_strand_with_no_place_on_the_new_type_is_refused(client):
    _pid, _a, home, run = _barrel_show(client)
    # the barrel lands on RUN's 1-4: a DUO has no strand 3
    assert 'Strand 3 is patched, and an opticalCON DUO has no strand 3' in \
        _refused(client.put(f'/api/fiber-cables/{run}', json={'kind': 'opticalcon-duo'}))
    # HOME's 1-4 go through the barrel: a TAC 2 has no strand 3
    assert 'no strand 3' in _refused(client.put(f'/api/fiber-cables/{home}', json={'kind': 'mtp', 'strands': 2}))
    assert _cable(client, run)['kind'] == 'tac' and _cable(client, home)['kind'] == 'tac'
    plan = client.get('/api/project').get_json()['fiberPlan']
    assert plan['barrels'] == [{'id': 'bar1', 'from': home, 'to': run, 'beachId': None}]


def test_the_home_run_changes_and_the_box_side_stays(client):
    _pid, _a, home, run = _barrel_show(client)
    st = _ok(client.put(f'/api/fiber-cables/{home}', json={'kind': 'opticalcon-quad'}))
    assert _cable(client, home)['kind'] == 'opticalcon-quad' and _cable(client, run)['kind'] == 'tac'
    (where,) = st['fiberBarrels']
    (bar,) = where['barrels']
    assert (bar['type'], bar['qty']) == ('opticalCON QUAD / LC duplex hybrid', 4)


# ── the Fiber Plan tab, in the browser ───────────────────────────────────

from conftest import open_app, settled  # noqa: E402
from test_cat_snake import ROW_JS  # noqa: E402
from test_fiber_plan_tab import _links as _page_links, _open, _plan, _quiet, _steps, _undo  # noqa: E402


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1900, 'height': 1100})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    context.close()


def _fiber(page, cid):
    return page.evaluate("(id) => JSON.parse(JSON.stringify(window.app.getFiberCable(id) || null))", cid)


def _places(page):
    page.wait_for_function("() => window.app._fp.drag || window.app._fp.sig === window.app._fpSignature()")
    return page.evaluate("""() => Object.fromEntries(window.app._fpUnits()
        .filter(u => u.kind !== 'zone' || u.id).map(u => [u.key, [Math.round(u.rect.x), Math.round(u.rect.y)]]))""")


def _toast(page):
    return page.evaluate("() => (document.getElementById('app-toast-host') || {}).innerText || ''")


def test_the_selected_fiber_panel_changes_its_type(page, e2e_server):
    ids = _open(page, e2e_server)
    page.evaluate("(c) => window.app._fpSelect('cable', c)", ids['runA'])
    sel = '#fp-inspector [data-fp-cfield="type"]'
    page.wait_for_selector(sel)
    assert page.input_value(sel) == 'tac:4'
    texts = page.locator(f'{sel} option').all_inner_texts()
    assert texts == ['TAC 4', 'TAC 6', 'TAC 8', 'TAC 12', 'TAC 24', 'TAC 48',
                     'MTP 4', 'MTP 6', 'MTP 8', 'MTP 12', 'MTP 24', 'MTP 48',
                     'opticalCON DUO', 'opticalCON QUAD']
    at, plan0, before = _places(page), _plan(page), _steps(page)
    page.select_option(sel, 'mtp:24')
    settled(page, lambda: (_fiber(page, ids['runA']) or {}).get('kind'), lambda k: k == 'mtp', 8000)
    _quiet(page)
    page.wait_for_timeout(200)
    c = _fiber(page, ids['runA'])
    assert (c['strands'], c['name']) == (24, 'RUN A')
    assert page.input_value('#fp-inspector [data-fp-cfield="strands"]') == '24'
    assert page.input_value(sel) == 'mtp:24'
    assert _page_links(page)[ids['procs'][0]['box']]['p1'] == {'cable': ids['runA'], 'strands': [1, 2]}
    assert _plan(page)['barrels'] == plan0['barrels']
    assert _steps(page) == before + 1, 'one undo step'
    assert page.evaluate("() => window.app.history[window.app.historyIndex].action") == 'Change Fiber Type'
    assert _places(page) == at, 'nothing on the tab moved'
    _undo(page)
    assert _fiber(page, ids['runA'])['kind'] == 'tac' and _fiber(page, ids['runA'])['strands'] == 4
    assert page.errors == []


def test_change_type_on_the_fibers_right_click_menu(page, e2e_server):
    ids = _open(page, e2e_server)
    page.evaluate("() => window.app._fpFit()")
    b = page.locator(f'.fp-bubble[data-fp-id="{ids["home"]}"]').first.bounding_box()
    page.mouse.click(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2, button='right')
    page.wait_for_selector('#fp-ctx')
    row = page.locator('#fp-ctx [data-fp-typerow]')
    assert row.locator('.menu-label-text').inner_text() == 'Change type'
    assert row.locator('.menu-checked').inner_text() == 'TAC 12'
    before = _steps(page)
    row.hover()
    row.locator('[data-fp-type="mtp:12"]').click()
    settled(page, lambda: (_fiber(page, ids['home']) or {}).get('kind'), lambda k: k == 'mtp', 8000)
    _quiet(page)
    page.wait_for_timeout(200)
    assert page.locator('#fp-ctx').count() == 0
    assert (_fiber(page, ids['home'])['strands'], _fiber(page, ids['home'])['name']) == (12, 'HOME')
    assert _fiber(page, ids['runA'])['kind'] == 'tac', 'what the barrel joins stays as it is'
    assert _steps(page) == before + 1
    # the barrel counts by the one rule: an MTP meeting an LC duplex TAC
    pull = page.evaluate("() => window.app.fiberBarrelPull({ id: 'bar1' })")
    assert (pull['type'], pull['qty']) == ('MTP / LC duplex hybrid barrel', 2)
    assert page.errors == []


def test_the_hardware_tray_changes_a_fibers_type(page, e2e_server):
    """The link's Edit in the Data tab's hardware tray has the same Type
    list, beside the fiber's name, strands and length."""
    ids = _open(page, e2e_server)
    page.click('[data-mode="data-flow"]')
    box, run = ids['procs'][0]['box'], ids['runA']
    page.evaluate(ROW_JS, [box, 'p1'])
    sel = f'[data-lrd-field="fiber-cable-type-{run}"]'
    if not page.locator(sel).count():
        page.locator(f'[data-lrd-field="fiber-edit-{box}-p1"]').click()
    page.locator(sel).wait_for()
    assert page.input_value(sel) == 'tac:4'
    before = _steps(page)
    page.select_option(sel, 'mtp:12')
    settled(page, lambda: (_fiber(page, run) or {}).get('kind'), lambda k: k == 'mtp', 8000)
    page.wait_for_timeout(300)
    assert _fiber(page, run)['strands'] == 12
    assert _steps(page) == before + 1
    assert page.evaluate("() => window.app.history[window.app.historyIndex].action") == 'Change Fiber Type'
    assert page.input_value(f'[data-lrd-field="fiber-cable-strands-{run}"]') == '12'
    assert page.input_value(sel) == 'mtp:12'
    assert page.errors == []


def test_a_fiber_that_feeds_a_locked_screen_keeps_its_type(page, e2e_server):
    ids = _open(page, e2e_server)
    box = ids['procs'][0]['box']
    screen = page.evaluate("""(boxId) => {
        const app = window.app;
        const l = app._fpBoxLayers(app._fpState().model.byBox.get(boxId).box, true)[0];
        return { id: l.id, name: l.name };
    }""", box)
    page.evaluate("""async (id) => {
        await fetch(`/api/layer/${id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})});
        window.app.project.layers.find(x => String(x.id) === String(id)).locked = true;
    }""", screen['id'])
    want = f"{screen['name']} is locked. Unlock it to change it."
    before = _steps(page)
    page.evaluate("(c) => window.app._fpSelect('cable', c)", ids['runA'])
    page.evaluate("() => { const h = document.getElementById('app-toast-host'); if (h) h.innerHTML = ''; }")
    page.select_option('#fp-inspector [data-fp-cfield="type"]', 'mtp:24')
    page.wait_for_timeout(400)
    assert want in _toast(page)
    assert page.input_value('#fp-inspector [data-fp-cfield="type"]') == 'tac:4'
    # the home run reaches the same box through the barrel
    page.evaluate("(c) => window.app._fpChangeType(c, 'mtp:12')", ids['home'])
    page.wait_for_timeout(400)
    assert _fiber(page, ids['runA'])['kind'] == 'tac' and _fiber(page, ids['home'])['kind'] == 'tac'
    assert _steps(page) == before
    # and the server holds the same line
    said = page.evaluate("""async (c) => { const r = await fetch(`/api/fiber-cables/${c}`, {method: 'PUT',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify({kind: 'mtp', strands: 24})});
        return [r.status, (await r.json()).error]; }""", ids['runA'])
    assert said == [409, want]
    assert page.errors == []

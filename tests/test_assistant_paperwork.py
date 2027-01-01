"""The assistant's tools for the paperwork: the pull sheet, the binder, the
cable labels, their pictures and the files they are saved as
(assistant-pullsheet.js, assistant-binder.js, assistant-labels.js,
assistant-paperwork.js, assistant-exports.js, routes_mcp.py). Each change is
one undo step, undoes whole, and reads the same on the server."""
import base64
import io
import json
import zipfile

import pytest
from PIL import Image

import app as app_module
import assistant_link
import assistant_rig as rig
import assistant_tools
import fiber_plan_rig as fpr
import show_file
from conftest import open_app

# The tools here change paper, no screen: a locked one is as it was.
ON_NO_SCREEN = {'add_pull_sheet_rows', 'update_pull_sheet_rows', 'set_pull_sheet_names', 'set_cable_stock', 'set_binder',
                'set_binder_revision', 'update_binder_revisions', 'arrange_binder_pages', 'combine_binder_pages',
                'split_binder_pages', 'set_cable_labels'}
PAPER = ('pullSheet', 'pullSheetEdits', 'binder', 'cableLabels', 'cableUnit', 'cableStock')
ASK = '.app-ask-modal'


@pytest.fixture(scope='module')
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope='module')
def a(e2e_server, _guard):
    yield rig.Assistant(e2e_server)
    assistant_link.set_on(False)


@pytest.fixture(scope='module')
def page(pw_browser, e2e_server, a):
    context, p = fpr.new_page(pw_browser, open_app, e2e_server)
    yield p
    assert p.errors == []
    context.close()


@pytest.fixture()
def show(page):
    """Two walls with power and data, one of them locked."""
    rig.reset()
    page.click('[data-mode="pixel-map"]')
    rig.make_screens(page, [{'name': 'SL 1', 'columns': 8, 'rows': 6, 'panelWatts': 300},
                            {'name': 'SR 1', 'columns': 8, 'rows': 6, 'panelWatts': 300, 'offset_x': 1200}])
    page.evaluate("""async () => {
        const app = window.app;
        delete app.project.binder; delete app.project.cableLabels; delete app.project.cableStock; app.project.cableUnit = 'ft';
        app.project.name = 'Hall';
        await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(app.project)});
        const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)}).then(r => r.json());
        await j('POST', '/api/processors', {deviceId: 'novastar-vx1000', name: 'VX'});
        await app.refreshProcessors(); await app.refreshPortAssignment();
        const card = app._processorsResolved[0].slots[0].card;
        for (const l of app.project.layers) {
            await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', { layerId: String(l.id), cardId: card.id });
        }
        app.project.distros = [{id: 'd1', name: 'PD 1'}];
        app.project.layers.forEach((l, i) => { l.powerSocaDistro = {1: 'd1', 2: 'd1'}; l.locked = i === 1; });
        app.updateLayers(app.project.layers, true, 'plug');
        app.seedBinderChoicesIfNew();
        await app._assistantSettled();
        app.resetHistory('Initial State');
    }""")


def paper(page):
    """What the show keeps of its paperwork, on the page and on the server."""
    return page.evaluate("""async (keys) => {
        await window.app._assistantSettled();
        const of = (p) => Object.fromEntries(keys.map(k => [k, p[k] === undefined ? null : p[k]]));
        return [of(window.app.project), of(await fetch('/api/project').then(r => r.json()))];
    }""", list(PAPER))


def changed(page, a, tool, /, **args):
    """The call as a dry run, then done: the same list, one step, the server
    holding what the page does, and Undo taking all of it back."""
    before, screens = paper(page), rig.show_json(page)
    dry = a.call(tool, dry_run=True, **args)
    assert paper(page) == before and rig.steps(page) == [] and dry['dry_run'] is True
    got = a.call(tool, **args)
    assert got['items'] == dry['items'] and got['changed'] >= 1 and got['step'].startswith('Assistant: ')
    assert rig.steps(page) == [got['step']]
    now = paper(page)
    assert now[0] == now[1] != before[1]
    assert rig.show_json(page) == screens
    a.call('undo')
    back = paper(page)
    assert [{k: v or None for k, v in p.items()} for p in back] == [{k: v or None for k, v in p.items()} for p in before]
    a.call('redo')
    assert paper(page) == now
    return got


def test_the_tools_here_reach_no_screen(a):
    areas = {'pullsheet', 'binder', 'labels'}
    assert {t.name for t in assistant_tools.all_tools().values() if t.area in areas and t.kind == 'change'} == ON_NO_SCREEN


# ── The pull sheet ────────────────────────────────────────────────────────

def rows(a, **kw):
    return a.call('get_pull_sheet', part='positions', limit=500, **kw)['rows']


def test_spares_add_to_the_totals_and_follow_undo(page, a, show):
    row = next(r for r in rows(a, position='SL 1') if r['qty'] > 1)
    total = lambda: sum(r['qty'] for r in a.call('get_pull_sheet', limit=500)['rows']
                        if (r['type'], r['length']) == (row['type'], row['length']))
    was = total()
    changed(page, a, 'add_pull_sheet_rows', add=[{'position': 'SL 1', 'type': row['type'], 'length': row['length'], 'qty': 4, 'notes': 'Spare'},
                                                 {'position': 'SR 1', 'type': 'Gaff Tape', 'length': 'EA'}])
    assert total() == was + 4
    added = [r for r in rows(a) if r.get('added_by_hand')]
    assert [(r['position'], r['qty'], r['notes'], r['row']) for r in added] == [('SL 1', 4, 'Spare', 'added:0'), ('SR 1', 1, '', 'added:0')]
    assert 'say where it goes: SL 1, SR 1' in a.refused('add_pull_sheet_rows', add=[{'type': 'Tape'}])


def test_rows_are_changed_hidden_and_put_back(page, a, show):
    first, second = rows(a, position='SL 1')[:2]
    at = {'position': 'SL 1', 'row': first['row']}
    changed(page, a, 'update_pull_sheet_rows', updates=[{**at, 'qty': first['qty'] + 7, 'label': 'Red'},
                                                        {'position': 'SL 1', 'row': second['row'], 'hidden': True}])
    edits = {r['row']: r for r in a.call('get_pull_sheet', part='edits')['rows']}
    assert edits[first['row']]['qty'] == first['qty'] + 7 and edits[first['row']]['the_show_says']['qty'] == first['qty']
    assert edits[second['row']]['hidden'] is True
    assert second['row'] not in {r['row'] for r in rows(a, position='SL 1')}
    # the same again changes nothing
    assert a.call('update_pull_sheet_rows', updates=[{**at, 'label': 'Red'}])['changed'] == 0
    a.call('update_pull_sheet_rows', updates=[{**at, 'reset': True}, {'position': 'SL 1', 'row': second['row'], 'hidden': False}])
    assert a.call('get_pull_sheet', part='edits')['rows'] == [] and rows(a, position='SL 1')[0] == first


def test_rows_added_by_hand_are_changed_and_taken_off(page, a, show):
    a.call('add_pull_sheet_rows', add=[{'position': 'SL 1', 'type': t, 'length': 'EA'} for t in ('One', 'Two', 'Three')])
    a.call('update_pull_sheet_rows', updates=[
        {'position': 'SL 1', 'row': 'added:0', 'remove': True}, {'position': 'SL 1', 'row': 'Two EA', 'type': 'Deux', 'qty': 3},
        {'position': 'SL 1', 'row': 'added:2', 'remove': True}])
    assert [(r['type'], r['qty']) for r in rows(a) if r.get('added_by_hand')] == [('Deux', 3)]
    own = rows(a, position='SL 1')[0]
    for bad, why in (({'row': own['row'], 'remove': True}, 'Hide it with hidden'), ({'row': own['row'], 'type': 'X'}, 'come from the show'),
                     ({'row': 'added:0', 'hidden': True}, 'remove: true'), ({'row': own['row']}, 'say what to change'),
                     ({'row': 'Nothing', 'qty': 2}, 'There is no row on SL 1 called "Nothing"')):
        assert why in a.refused('update_pull_sheet_rows', updates=[{'position': 'SL 1', **bad}])


def test_an_edit_whose_row_is_gone_is_told_and_forgotten(page, a, show):
    page.evaluate("""() => { const app = window.app;
        app.project.pullSheetEdits = {positions: {['layer:' + app.project.layers[0].id]: {rows: [{key: "Nothing Now|9'", qty: 5}], added: []}}};
        app._persistPullSheetEdits(); app.resetHistory('Initial State'); }""")
    gone = a.call('get_pull_sheet', part='edits')['rows']
    assert [(r['type'], r['length'], r['qty'], r['no_longer_in_the_show']) for r in gone] == [('Nothing Now', "9'", 5, True)]
    at = {'position': 'SL 1', 'row': gone[0]['row']}
    assert 'only reset: true' in a.refused('update_pull_sheet_rows', updates=[{**at, 'qty': 2}])
    a.call('update_pull_sheet_rows', updates=[{**at, 'reset': True}])
    assert a.call('get_pull_sheet', part='edits')['rows'] == []


def test_the_open_editor_shows_what_was_done(page, a, show):
    page.evaluate("() => window.app.openPullSheetEditor()")
    a.call('add_pull_sheet_rows', add=[{'position': 'SL 1', 'type': 'Gaff Tape'}])
    try:
        assert page.evaluate("() => [...document.querySelectorAll('#pull-sheet-board .pull-type-pick')].map(e => e.value)") == ['Gaff Tape']
    finally:
        page.evaluate("() => window.app.closePullSheetEditor()")


def test_the_names_the_unit_and_the_stock(page, a, show):
    changed(page, a, 'set_pull_sheet_names', data_jumper='Cat Jumper', cable_unit='meters')
    assert a.call('get_pull_sheet', part='names')['names']['data_jumper'] == 'Cat Jumper'
    assert a.call('get_pull_sheet')['unit'] == 'meters'
    a.call('set_pull_sheet_names', data_jumper='', cable_unit='feet')
    assert a.call('get_pull_sheet', part='names')['names']['data_jumper'] == 'Data Jump'
    page.evaluate("() => window.app.resetHistory('Initial State')")
    changed(page, a, 'set_cable_stock', lists={'all': [100, 25, 50], 'fiber': [300]})
    assert a.call('get_pull_sheet', part='names')['cable_stock'] == {'per_kind': False, 'all': [25, 50, 100], 'fiber': [300]}
    assert 'per_kind: true too' in a.refused('set_cable_stock', lists={'multi': [50]})


def test_the_unit_of_a_locked_screen_s_cables_stays(page, a, show):
    page.evaluate("() => { window.app.setDistroFeeder('d1', {ft: '50'}); }")
    assert 'SR 1 is locked.' in a.refused('set_pull_sheet_names', cable_unit='meters')
    a.call('set_screens_locked', screens=['SR 1'], locked=False)
    a.call('set_pull_sheet_names', cable_unit='meters')
    assert a.call('list_cables', kinds=['power_in'])['cables'][0]['length'] == 50


# ── The binder ────────────────────────────────────────────────────────────

def test_what_the_binder_prints(page, a, show):
    got = changed(page, a, 'set_binder', set={
        'mode': 'simple', 'colors': 'printer', 'maps': 'power', 'sheets': {'cover': False, 'pull_sheet': False}, 'language': 'de',
        'qr_code': True, 'qr_address': '10.0.0.5', 'view': 'rear', 'screen_order': 'list', 'venue': 'Hall A',
        'project_manager': {'name': 'P. M.'}})
    assert got['changed'] == 12
    now = a.call('get_binder')
    assert (now['mode'], now['colors'], now['maps'], now['language'], now['qr_address'], now['view'], now['screen_order']) \
        == ('simple', 'printer', 'power', 'de', '10.0.0.5', 'rear', 'list')
    assert now['sheets']['cover'] is False and now['sheets']['wiring'] is True and now['title_block']['venue'] == 'Hall A'
    # ...and the Export dialog opens on them
    assert page.evaluate("""() => ['export-binder-mode-simple', 'export-binder-printer', 'export-binder-cover', 'export-binder-fiberCode']
        .map(id => document.getElementById(id).checked).concat(document.getElementById('export-language').value)""") \
        == [True, True, False, True, 'de']
    assert a.call('set_binder', set={'mode': 'simple', 'sheets': {'cover': False}})['changed'] == 0
    assert 'Leave one of them on' in a.refused('set_binder', set={'sheets': {'wiring': False, 'simple_maps': False}})
    assert "can't open 127.0.0.1" in a.refused('set_binder', set={'qr_address': '127.0.0.1'})
    assert '"xx" was sent' in a.refused('set_binder', set={'language': 'xx'})
    assert 'no screen group asks that' in a.refused('set_binder', set={'group_sheets': [{'group': 'G', 'side': 'power', 'prints': 'screens'}]})
    a.call('set_binder', set={'language': '', 'qr_address': ''})
    assert 'qr_address' not in a.call('get_binder') and a.call('get_binder')['language'] == "the app's own"


def test_revisions(page, a, show):
    changed(page, a, 'set_binder_revision', revision='1.1', note='New power')
    first = a.call('get_binder')
    assert first['revision'] == '1.1' and [(r['no'], r['revision'], r['note']) for r in first['revisions']] == [(1, '1.1', 'New power')]
    a.call('set_binder_revision', revision='1.2')
    a.call('update_binder_revisions', updates=[{'no': 1, 'remove': True}, {'no': 2, 'by': 'XY', 'note': 'Walls moved'}])
    assert [(r['no'], r['revision'], r['by'], r['note']) for r in a.call('get_binder')['revisions']] == [(1, '1.2', 'XY', 'Walls moved')]
    assert 'there is no revision row 4' in a.refused('update_binder_revisions', updates=[{'no': 4, 'by': 'X'}])
    assert a.call('set_binder_revision', revision='1.2')['changed'] == 0


def pages(a):
    return a.call('get_binder', part='pages', limit=500)['pages']


def test_pages_are_moved_taken_out_and_put_back(page, a, show):
    was = pages(a)
    assert len(was) > 6 and [p['number'] for p in was] == sorted({p['number'] for p in was}, key=lambda n: [int(x) for x in n.split('.')])
    last, out = was[-1], was[2]
    changed(page, a, 'arrange_binder_pages', moves=[{'page': last['number'], 'to': 'start'}], remove=[out['id']])
    now = pages(a)
    assert now[0]['id'] == last['id'] and now[-1]['id'] == out['id'] and now[-1]['removed'] is True
    assert 'Put it back first' in a.refused('arrange_binder_pages', moves=[{'page': out['id'], 'to': 'end'}])
    a.call('arrange_binder_pages', put_back=[out['id']], moves=[{'page': was[1]['id'], 'after': was[3]['id']}])
    order = [p['id'] for p in pages(a)]
    assert order.index(was[1]['id']) == order.index(was[3]['id']) + 1 and out['id'] in order
    a.call('arrange_binder_pages', reset=True)
    assert pages(a) == was
    assert 'one of before, after or to' in a.refused('arrange_binder_pages', moves=[{'page': was[1]['id']}])


def test_pages_are_combined_and_split(page, a, show):
    a.call('set_binder', set={'mode': 'simple'})
    page.evaluate("() => window.app.resetHistory('Initial State')")
    was = pages(a)
    table = next(p for p in was if p['kind'] == 'pull')
    drawings = [p for p in was if page.evaluate("(k) => import('/static/js/app-binder-combine.js').then(m => m.COMBINE_KINDS.includes(k))", p['kind'])][:2]
    assert len(drawings) == 2
    got = changed(page, a, 'combine_binder_pages', pages=[p['id'] for p in drawings] + [table['id']], shrink=True)
    assert 'Left out' in got['refused'][0]['why']
    made = next(p for p in pages(a) if p['kind'] == 'combined')
    assert len(made['combines']) == 2 and len(pages(a)) == len(was) - 1
    assert 'one page already' in a.refused('split_binder_pages', pages=[table['id']])
    a.call('split_binder_pages', pages=[made['number']])
    assert pages(a) == was
    assert 'two or more' in a.refused('combine_binder_pages', pages=[drawings[0]['id']])


def test_the_paper_size_is_a_preference(page, a, show):
    was = a.call('get_binder')['paper']
    try:
        assert a.call('set_binder_paper', sheet='a3', frame_and_title_block=False) == {'sheet': 'a3', 'frame_and_title_block': False}
        assert page.evaluate("() => window.app.getPreferences().binderSheet") == 'a3'
        assert rig.steps(page) == []
    finally:
        a.call('set_binder_paper', **was)


# ── The cable labels ──────────────────────────────────────────────────────

def test_cable_labels(page, a, show):
    had = a.call('list_cable_labels')
    assert had['total'] == len(had['labels']) > 3 and all(r['prints'] for r in had['labels']) and had['sheet'] == '5160'
    one = next(r for r in had['labels'] if r['kind'] == 'data')
    changed(page, a, 'set_cable_labels', kinds=['data'], sheet='5163', start_at=3, leave_out=[one['id']])
    now = a.call('list_cable_labels')
    assert (now['kinds_printed'], now['sheet'], now['start_at']) == (['data'], '5163', 3)
    assert {r['kind'] for r in now['labels'] if r['prints']} == {'data'} and not next(r for r in now['labels'] if r['id'] == one['id'])['prints']
    a.call('set_cable_labels', put_back=[one['id']])
    assert next(r for r in a.call('list_cable_labels')['labels'] if r['id'] == one['id'])['prints']
    assert 'that sheet has 10 labels' in a.refused('set_cable_labels', start_at=11)
    assert 'one of 5160' in a.refused('set_cable_labels', sheet='1')
    page.evaluate("() => window.app.openCableLabels()")
    assert 'Cable Labels window open' in a.refused('set_cable_labels', sheet='5160')
    page.evaluate("() => window.app.closeCableLabels()")


# ── Pictures ──────────────────────────────────────────────────────────────

def picture(out):
    assert not out['isError'], out
    image = [c for c in out['content'] if c['type'] == 'image'][0]
    return Image.open(io.BytesIO(base64.b64decode(image['data']))).convert('RGB')


def ink(image):
    """How much of it is not its most usual color."""
    colors = image.getcolors(1 << 24)
    return 1 - max(n for n, _ in colors) / (image.width * image.height)


def test_a_page_of_the_binder(page, a, show):
    some = pages(a)
    wide = {}
    for p in (some[0], some[-1]):
        out = a.result('get_picture', {'page': p['number'], 'width': 900})
        pic = picture(out)
        wide[p['number']] = pic.tobytes()
        assert pic.width == 900 and 0.005 < ink(pic) < 0.9 and out['structuredContent']['page']['id'] == p['id']
    assert len(set(wide.values())) == 2
    assert 'There is no page in the binder called "99.1"' in a.refused('get_picture', page='99.1')
    assert 'that page has 1' in a.refused('get_picture', page=some[0]['id'], sheet=4)
    assert rig.steps(page) == []


def test_a_wiring_drawing(page, a, show):
    data, power = (picture(a.result('get_picture', {'screen': 'SL 1', 'view': v, 'width': 1000})) for v in ('data-wiring', 'power-wiring'))
    assert data.tobytes() != power.tobytes() and min(ink(data), ink(power)) > 0.02
    assert 'Say which' in a.refused('get_picture', view='data-wiring')
    rig.make_screens(page, [{'name': 'Bare'}])
    page.evaluate("() => { window.app.project.layers[0].panels.forEach(p => { p.hidden = true; }); }")
    assert 'Bare has no data wiring to draw yet.' in a.refused('get_picture', screen='Bare', view='data-wiring')


def test_the_fiber_plan(page, a, show):
    rig.make_screens(page, [{'name': 'Bare'}])
    assert 'Nothing stands on the Fiber Plan' in a.refused('get_picture', view='fiber-plan')
    fpr.build(page, {'procs': [{'name': 'MAIN', 'device': fpr.H5, 'cards': [{'device': fpr.H4F, 'boxes': [{'device': fpr.CVT}]}]}],
                     'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}], 'links': [[0, 'p1', 0, [1, 2]]]}, tab=True)
    opened = picture(a.result('get_picture', {}))
    page.click('[data-mode="pixel-map"]')
    shut = picture(a.result('get_picture', {'view': 'fiber-plan'}))
    assert opened.tobytes() == shut.tobytes() and ink(shut) > 0.02
    a.call('unpatch_fiber', links=[a.call('list_fiber_links')['links'][0]['id']])
    assert picture(a.result('get_picture', {'view': 'fiber-plan'})).tobytes() != shut.tobytes()


# ── The files ─────────────────────────────────────────────────────────────

@pytest.fixture()
def folder(show, tmp_path):
    """The show has a file of its own, so its exports have a folder."""
    path = tmp_path / 'Hall.json'
    path.write_text('{}', encoding='utf-8')
    show_file.reset()
    show_file.note_saved(json.loads(json.dumps(app_module.current_project)), str(path))
    yield tmp_path
    show_file.reset()


def test_the_paperwork_is_saved_beside_the_show(page, a, folder):
    starts = {'pull_sheet': ('Hall-pull-sheet.xlsx', b'PK'), 'binder': (None, b'%PDF'), 'cable_labels': ('Hall-cable-labels.pdf', b'%PDF'),
              'cable_labels_sheet': ('Hall-cable-labels.csv', b'\xef\xbb\xbf'), 'resolume-xml': ('Hall.xml', b'<?xml')}
    for what, (name, start) in starts.items():
        got = a.call('export_files', what=what)
        assert got['saved'] is True and got['folder'] == str(folder) and len(got['files']) == 1
        assert name in (None, got['files'][0]['file'])
        body = (folder / got['files'][0]['file']).read_bytes()
        assert body.startswith(start) and len(body) == got['files'][0]['bytes'] > 50, what
    assert zipfile.ZipFile(folder / 'Hall-pull-sheet.xlsx').testzip() is None
    assert a.call('export_files', what='pull_sheet', name='Crew')['files'][0]['file'] == 'Crew-pull-sheet.xlsx'
    obj = a.call('export_files', what='obj')['files']
    assert {f['file'].rsplit('.', 1)[1] for f in obj} == {'obj', 'mtl', 'png'}
    # (the binder's first export writes its revision, and no other left a step)
    assert rig.steps(page) == ['Assistant: Log Revision']
    assert page.evaluate("() => [window.app._exportsTaken === undefined, !document.getElementById('assistant-working')]") == [True, True]


def test_writing_over_a_file_is_asked(page, a, folder):
    there = folder / 'Hall-pull-sheet.xlsx'
    there.write_bytes(b'mine')
    later = a.start('export_files', what='pull_sheet')
    page.locator(ASK).wait_for()
    assert 'Hall-pull-sheet.xlsx' in page.locator(ASK).inner_text() and str(folder) in page.locator(ASK).inner_text()
    page.keyboard.press('Enter')            # on Do not allow, where the focus is
    out = later.result(60)
    assert out['isError'] and there.read_bytes() == b'mine'
    later = a.start('export_files', what='pull_sheet')
    page.locator(f'{ASK} button', has_text='Allow').last.click()
    assert not later.result(60)['isError'] and there.read_bytes().startswith(b'PK')


def test_pictures_are_saved(page, a, folder):
    got = a.call('export_pictures', views=['pixel-map', 'power'])['files']
    assert len(got) == 2
    sizes = {Image.open(folder / f['file']).size for f in got}
    assert sizes == {tuple(page.evaluate("() => [window.app.project.canvases[0].raster_width, window.app.project.canvases[0].raster_height]"))}
    # a PDF is one file
    assert [f['file'] for f in a.call('export_pictures', views=['pixel-map', 'power'], format='pdf', name='Maps')['files']] == ['Maps.pdf']
    box = "() => document.getElementById('export-transparent-bg').checked"
    was = page.evaluate(box)
    for clear in (True, False):
        name = a.call('export_pictures', transparent=clear, name=f'Clear {clear}')['files'][0]['file']
        assert (Image.open(folder / name).convert('RGBA').getpixel((5, 1000))[3] == 0) is clear
        assert page.evaluate(box) is was
    # two screens of one name are two files
    page.evaluate("async () => { const app = window.app; app.project.layers.forEach(l => { l.name = 'Wall'; l.locked = false; }); app.updateLayers(app.project.layers); await app._assistantSettled(); }")
    both = [f['file'] for f in a.call('export_pictures', where={'name': 'Wall'})['files']]
    assert len(both) == 2 and both[1] == both[0].replace('.png', ' (2).png')
    assert Image.open(folder / both[0]).size == (1024, 768)
    for bad, why in (({'format': 'pdf', 'screens': [1]}, 'png only'), ({'views': ['3d', 'power']}, 'by itself'),
                     ({'canvases': ['Nope']}, 'no canvas called')):
        assert why in a.refused('export_pictures', **bad)


def test_no_folder_no_file(page, a, show):
    show_file.reset()
    for tool, args in (('export_files', {'what': 'binder'}), ('export_pictures', {})):
        assert 'no folder for this show' in a.refused(tool, **args)
    assert rig.steps(page) == []


def test_only_a_name_and_only_what_the_app_exports(client, tmp_path):
    """The route takes no path: nothing lands outside the show's folder."""
    home = tmp_path / 'show'
    home.mkdir()

    def post(name, **form):
        return client.post('/api/assistant/export', data={'name': name, 'file': (io.BytesIO(b'x'), 'x'), **form}).status_code
    show_file.reset()
    assert post('a.pdf') == 400
    show_file.note_saved({}, str(home / 'Show.json'))
    try:
        for bad in ('../a.pdf', '..\\a.pdf', 'C:a.pdf', '/a.pdf', str(tmp_path / 'a.pdf'), 'a.exe', 'a.json', 'a.pdf.bat', '.pdf', 'con.pdf',
                    'a\x00.pdf', '', 'x' * 300 + '.pdf', 'a.pdf '):
            assert post(bad) == 400, bad
        assert post('a.pdf') == 200 and post('a.pdf') == 409 and post('a.pdf', over='1') == 200
        assert sorted(p.name for p in tmp_path.rglob('*')) == ['a.pdf', 'show']
        assert client.post('/api/assistant/export/there', json={'names': ['a.pdf', 'b.pdf', '../show/a.pdf', 5]}).json == {'there': ['a.pdf']}
        far = {'REMOTE_ADDR': '10.0.0.9'}
        for path in ('/api/assistant/export', '/api/assistant/export/there'):
            assert client.post(path, json={'names': []}, environ_base=far).status_code == 403
    finally:
        show_file.reset()

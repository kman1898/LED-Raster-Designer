"""Every way of closing the app offers to save, and each show keeps its spot.

Owner: "we need to add a save function anywhere in the app that you can close
it to make sure we save before closing", "if I use the system tray to close
the save doesn't show up", and "a save location that is remembered for each
individual file". And closing a browser tab asks "only when something has
changed that makes it different from the last save".

The launcher's side (which window asks, what its buttons do) is
test_app_quit; here are the server's (show_file.py): the comparison, the file
written with no page, the folders the windows start in; and the pages': what
they still hold when the launcher asks, and the tab's own warning. No test
opens a real window: the choosers are stubbed on the server.
"""

import json
import os
import re
import sys
import threading
import types

import pytest

SRC = os.path.join(os.path.dirname(__file__), '..', 'src')
sys.path.insert(0, SRC)

import app as app_module  # noqa: E402
import launcher_window  # noqa: E402
import routes_dialog  # noqa: E402
import routes_project  # noqa: E402
import show_file  # noqa: E402
from conftest import wait_live  # noqa: E402

JS = os.path.join(SRC, 'static', 'js')
REMOTE = {'REMOTE_ADDR': '10.200.1.77'}


# ── Does the show differ? One table for the server and the page ───────────

A_SHOW = {
    'name': 'Show', 'app_version': '1.0.0', 'is_pristine': True, 'active_canvas_id': 'c1',
    'raster_width': 1920, 'canvases': [{'id': 'c1', 'raster_width': 1920}],
    'layers': [{'id': 1, 'columns': 4, 'powerSocaNames': {'1': 'A'}, 'panel_weight': 8.0}],
}


def _show(top=None, **layer):
    show = json.loads(json.dumps(A_SHOW))
    show.update(top or {})
    show['layers'][0].update(layer)
    return show


SAME = {
    'the same': _show(),
    'another build, canvas and 3D view': _show({
        'app_version': '2.0.0', 'powerRules': 5, 'is_pristine': False, 'active_canvas_id': 'c2',
        'stage3dCamera': {'x': 1}, 'idmHighlight': {'on': 1}, 'next_group_seq': 4,
        'openPowerRedraw': {'layerId': 1}}),
    'a copy of the active canvas at the root': _show({'raster_width': 3840}),
    'nothing there, said another way': _show(
        {'groups': [], 'binder': None}, powerSocaLengths={}, portNames={'1': {}}, note=None),
    'off, said out loud': _show(locked=False, showPowerCircuitAmps=False),
    'the page\'s own notes': _show({'_rev': 3}, _cache=[1]),
    'a whole number': _show(panel_weight=8),
}
OTHER = {
    'a value': _show(columns=5),
    'a name': _show({'name': 'Other'}),
    'a name taken off': _show(powerSocaNames={}),
    'on': _show(locked=True),
    'zero is a value': _show(voltage=0),
    'no is a value': _show(showLabel=False),
    'empty text is a value': _show(note=''),
    'a screen more': _show({'layers': A_SHOW['layers'] * 2}),
    'the canvas itself': _show({'canvases': [{'id': 'c1', 'raster_width': 3840}]}),
    'one is not true': _show(columns=True),
    'the root size of a show with no canvases': None,
}
NO_CANVASES = [{'raster_width': 1920}, {'raster_width': 3840}]


def test_the_server_tells_a_changed_show_from_the_same_one():
    for why, other in SAME.items():
        assert show_file.same_show(A_SHOW, other) and show_file.same_show(other, A_SHOW), why
    for why, other in OTHER.items():
        a, b = (A_SHOW, other) if other else NO_CANVASES
        assert not show_file.same_show(a, b) and not show_file.same_show(b, a), why


def test_the_power_rules_stamped_are_the_page_s():
    with open(os.path.join(JS, 'app-power-sources.js'), encoding='utf-8') as fh:
        assert int(re.search(r'const POWER_RULES = (\d+);', fh.read()).group(1)) == show_file.POWER_RULES


# ── The file written with no page ─────────────────────────────────────────

class Windows:
    """The system's file windows, stubbed: each answers `answer`, and
    `asked` keeps the name and folder each was opened with."""

    def __init__(self, monkeypatch):
        self.answer = None
        self.asked = []
        monkeypatch.setattr(routes_dialog, '_native_choose_save_file', self._choose('save'))
        monkeypatch.setattr(routes_dialog, '_native_choose_open_file', self._choose('open'))
        monkeypatch.setattr(routes_dialog, '_native_choose_directory', self._choose('directory'))

    def _choose(self, kind):
        def choose(name=None, folder=None):
            self.asked.append((kind, name, folder))
            return (None, self.answer) if self.answer in ('cancelled', 'unavailable') else (str(self.answer), 'ok')
        return choose


@pytest.fixture
def windows(monkeypatch):
    return Windows(monkeypatch)


@pytest.fixture
def show(client, tmp_path, monkeypatch):
    """A fresh server with a named, edited show, and spots of its own."""
    monkeypatch.setattr(show_file, 'SPOTS_FILE', str(tmp_path / 'spots.json'))
    monkeypatch.setattr(show_file, '_pages', {})
    app_module.current_project['name'] = 'Año "A"/B'
    client.post('/api/layer/add', json={'name': 'Wall', 'columns': 3, 'rows': 2})
    routes_project.set_project_unsaved(True)
    return client


def _read(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def _told_saved(client, path=None, environ=None, project=None):
    return client.post('/api/project/saved', environ_base=environ or {}, json={
        'show': routes_project.show_token(), 'path': None if path is None else str(path),
        'project': project or json.loads(json.dumps(app_module.current_project))})


def test_a_save_with_no_page_writes_the_whole_show_and_marks_it_saved(show, windows, tmp_path):
    assert launcher_window._show_has_unsaved_changes() is True
    windows.answer = tmp_path / 'one' / 'My show.json'
    assert launcher_window._save_show()['ok'] is True
    assert windows.asked == [('save', 'Año _A__B.json', None)]
    saved = _read(windows.answer)
    assert [l['name'] for l in saved['layers']] == [l['name'] for l in app_module.current_project['layers']]
    assert saved['powerRules'] == show_file.POWER_RULES
    assert saved['app_version'] == show.get('/api/version').get_json()['version']
    assert launcher_window._show_has_unsaved_changes() is False
    # changed and changed back: the flag says unsaved, the show says not
    app_module.current_project['layers'][-1]['columns'] = 9
    routes_project.set_project_unsaved(True)
    assert launcher_window._show_has_unsaved_changes() is True
    app_module.current_project['layers'][-1]['columns'] = 3
    assert launcher_window._show_has_unsaved_changes() is False


def test_a_change_made_at_the_wall_with_no_page_open_is_asked_about(show, windows, tmp_path):
    windows.answer = tmp_path / 'show.json'
    show_file.save_show()
    app_module.current_project['layers'][-1]['columns'] = 9
    assert routes_project.project_unsaved() is False
    assert launcher_window._show_has_unsaved_changes() is True


def test_a_redraw_left_open_by_a_closed_page_is_in_the_file(show, windows, tmp_path):
    record = {'layerId': 1, 'num': 2, 'held': 2, 'keys': ['1:0,0'], 'before': [], 'seed': None}
    show.post('/api/project/unsaved', json={'unsaved': True, 'redraw': record, 'page': 'gone'})
    show.post('/api/project/unsaved', json={'unsaved': True, 'redraw': None, 'page': 'other'})
    windows.answer = tmp_path / 'show.json'
    show_file.save_show()
    assert _read(windows.answer)['openPowerRedraw'] == record
    assert 'openPowerRedraw' not in app_module.current_project
    # a page that loaded ended it
    show.post('/api/project/unsaved', json={'redrawEnded': True})
    assert routes_project.project_unsaved() is False
    show_file.save_show()
    assert 'openPowerRedraw' not in _read(windows.answer)


def test_a_save_canceled_or_failed_saves_nothing_and_says_so(show, windows, tmp_path):
    windows.answer = 'cancelled'
    assert launcher_window._save_show() == {'ok': False, 'canceled': True}
    windows.answer = 'unavailable'
    assert launcher_window._save_show()['error'] == show_file.MSG_NO_SAVE_WINDOW
    (tmp_path / 'a file').write_text('x')
    windows.answer = tmp_path / 'a file' / 'show.json'
    failed = launcher_window._save_show()
    assert failed['ok'] is False and failed['error']
    assert launcher_window._show_has_unsaved_changes() is True
    assert show_file.save_start('x.json') == (None, 'x.json')


def test_a_quit_during_a_guide_saves_the_person_s_show(show, windows, tmp_path):
    mine = [l['name'] for l in app_module.current_project['layers']]
    demo = dict(json.loads(json.dumps(app_module.current_project)), name='Demo Show', layers=[])
    assert show.put('/api/project?reason=guide', json=demo).status_code == 200
    routes_project.set_project_unsaved(False)      # the demo's, not the person's
    assert app_module.current_project['name'] == 'Demo Show'
    assert launcher_window._show_has_unsaved_changes() is True
    windows.answer = tmp_path / 'mine.json'
    assert show_file.save_show()['ok'] is True
    assert [l['name'] for l in _read(windows.answer)['layers']] == mine
    assert launcher_window._show_has_unsaved_changes() is False


# ── The folder each window starts in ──────────────────────────────────────

def _ask(client, windows, route, body=None):
    windows.asked.clear()
    res = client.post(f'/api/native-dialog/{route}', json=body or {})
    assert res.status_code == 200
    return windows.asked[-1][1:]


SAVE = {'suggested_name': 'Show.json', 'show': True}
PNG = {'suggested_name': 'Show.png'}


def test_each_show_file_keeps_its_own_spot(show, windows, tmp_path):
    for sub in ('a', 'b', 'png'):
        (tmp_path / sub).mkdir()
    a, b, png = tmp_path / 'a' / 'Show.json', tmp_path / 'b' / 'Show.json', tmp_path / 'png'
    windows.answer = 'cancelled'
    # never saved: as today
    assert _ask(show, windows, 'save-file', SAVE) == ('Show.json', None)
    assert _ask(show, windows, 'save-file', PNG) == ('Show.png', None)
    # opened from a, renamed since: its own folder and file name
    assert _told_saved(show, a).status_code == 200
    assert _ask(show, windows, 'save-file', {'suggested_name': 'New name.json', 'show': True}) == (
        'Show.json', str(tmp_path / 'a'))
    assert _ask(show, windows, 'open-file') == (None, str(tmp_path / 'a'))
    # its first export starts beside it, the next where that one went
    windows.answer = png / 'Show.png'
    assert _ask(show, windows, 'save-file', PNG) == ('Show.png', str(tmp_path / 'a'))
    windows.answer = 'cancelled'
    assert _ask(show, windows, 'select-directory') == (None, str(png))
    # and an export never moves the show
    assert _ask(show, windows, 'save-file', SAVE) == ('Show.json', str(tmp_path / 'a'))
    # New forgets it
    show.post('/api/project/new')
    assert _ask(show, windows, 'save-file', SAVE) == ('Show.json', None)
    assert _ask(show, windows, 'select-directory') == (None, None)
    # the other show of that name knows nothing of the first
    _told_saved(show, b)
    assert _ask(show, windows, 'save-file', SAVE) == ('Show.json', str(tmp_path / 'b'))
    assert _ask(show, windows, 'select-directory') == (None, str(tmp_path / 'b'))
    # the first one again, after the app was quit and started
    show_file.reset()
    _told_saved(show, a)
    assert _ask(show, windows, 'select-directory') == (None, str(png))
    # never in the show, never told to a page
    assert str(png) not in json.dumps(app_module.current_project)
    assert show.get('/api/project/saved').get_json().keys() == {'project'}


def test_a_folder_that_is_gone_starts_where_the_system_likes(show, windows, tmp_path, monkeypatch):
    _told_saved(show, tmp_path / 'gone' / 'Show.json')
    windows.answer = 'cancelled'
    assert _ask(show, windows, 'save-file', SAVE) == ('Show.json', None)
    assert _ask(show, windows, 'open-file') == (None, None)
    # a drive that is not connected may not answer at all
    held = threading.Event()
    monkeypatch.setattr(show_file.os.path, 'isdir', lambda p: held.wait(10))
    assert show_file.usable_folder('Z:/shows', wait=0.05) is None
    held.set()
    # one the system refuses to start in opens the window without it
    monkeypatch.setattr(show_file.os.path, 'isdir', lambda p: True)
    windows.answer = 'unavailable'
    _ask(show, windows, 'save-file', SAVE)
    assert [folder for _, _, folder in windows.asked] == [str(tmp_path / 'gone'), None]


def test_a_remote_page_names_no_file_and_another_show_s_save_is_refused(show, windows, tmp_path):
    assert _told_saved(show, tmp_path / 'Show.json', environ=REMOTE).status_code == 200
    assert routes_project.project_unsaved() is False      # it did save the show, over there
    assert show_file.save_start('x.json') == (None, 'x.json')
    assert show.post('/api/native-dialog/save-file', json=SAVE, environ_base=REMOTE).status_code == 403
    late = {'show': routes_project.show_token(), 'path': str(tmp_path / 'Show.json'), 'project': {}}
    show.post('/api/project/new')
    assert show.post('/api/project/saved', json=late).status_code == 409
    assert show_file.save_start('x.json') == (None, 'x.json')
    assert show.post('/api/project/saved', json={'show': routes_project.show_token()}).status_code == 400


def test_the_spots_kept_are_limited_and_a_broken_file_starts_over(show, monkeypatch):
    monkeypatch.setattr(show_file, 'SPOTS_KEPT', 3)
    with open(show_file.SPOTS_FILE, 'w', encoding='utf-8') as fh:
        fh.write('{ not json')
    clock = iter(range(100))
    monkeypatch.setattr(show_file.time, 'time', lambda: next(clock))
    for n in range(5):
        show_file._keep_spot(os.path.abspath(f'{n}.json'), f'folder {n}')
    assert sorted(s['exports'] for s in show_file._read_spots().values()) == ['folder 2', 'folder 3', 'folder 4']


AWKWARD = 'C:\\A "q" $x `t` Año 日本 \u201cc\u201d'


def _command(monkeypatch, system, chooser, *args, **kw):
    ran = []
    monkeypatch.setattr(routes_dialog.platform, 'system', lambda: system)
    monkeypatch.setattr(routes_dialog, '_run_dialog_command',
                        lambda cmd, what='dialog': ran.append(cmd) or (None, 'cancelled'))
    getattr(routes_dialog, chooser)(*args, **kw)
    return ran[0]


WINDOWS = [('_native_choose_save_file', ('a.json',), '$d.InitialDirectory='),
           ('_native_choose_open_file', (), '$d.InitialDirectory='),
           ('_native_choose_directory', (), '$d.SelectedPath=')]


@pytest.mark.parametrize('chooser, args, setting', WINDOWS)
def test_the_start_folder_is_quoted_for_each_system(monkeypatch, chooser, args, setting):
    script = _command(monkeypatch, 'Windows', chooser, *args, folder=AWKWARD)[-1]
    quoted = 'C:\\A `"q`" `$x ``t`` Año 日本 `\u201cc`\u201d'
    assert f'{setting}"{quoted}";' in script
    assert script.index(setting) < script.index('ShowDialog')
    assert setting not in _command(monkeypatch, 'Windows', chooser, *args)[-1]
    script = _command(monkeypatch, 'Darwin', chooser, *args, folder='/A "q" $x \\ Año 日本')[-1]
    assert script.endswith(' default location (POSIX file "/A \\"q\\" $x \\\\ Año 日本"))')
    assert 'default location' not in _command(monkeypatch, 'Darwin', chooser, *args)[-1]
    cmd = _command(monkeypatch, 'Linux', chooser, *args, folder='/a b')
    assert [c for c in cmd if c.startswith('--filename=')] == [
        '--filename=' + os.path.join('/a b', args[0] if args else '')]


@pytest.mark.skipif(sys.platform != 'win32', reason='Windows PowerShell')
def test_powershell_reads_the_folder_back_as_it_was(monkeypatch):
    import subprocess
    script = f'$p="{routes_dialog._ps_quote(AWKWARD)}";' + routes_dialog._ps_answer('$p')
    out = subprocess.run(routes_dialog._WIN_PS + [script], capture_output=True, encoding='utf-8',
                         creationflags=routes_dialog.no_window_flags()).stdout
    assert out == AWKWARD


def test_a_name_with_quotes_does_not_break_the_mac_script(monkeypatch):
    script = _command(monkeypatch, 'Darwin', '_native_choose_save_file', 'Wall "A".json')[-1]
    assert 'default name "Wall \\"A\\".json")' in script


# ── The pages ─────────────────────────────────────────────────────────────

QUIET = "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}"
ASKS = QUIET + 'window.__lrdAskUnsaved = true;'


@pytest.fixture
def pages(e2e_server, pw_browser, server_project_guard, windows, monkeypatch, tmp_path):
    """Pages on a new show that was saved as a file, with the launcher's
    quit faked so nothing ends the test run."""
    monkeypatch.setattr(show_file, 'SPOTS_FILE', str(tmp_path / 'spots.json'))
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 950})
    context.add_init_script(ASKS)
    quits = []
    api = launcher_window.LauncherAPI({'port': 0})
    api._window = types.SimpleNamespace(show=lambda: None, restore=lambda: None,
                                        evaluate_js=lambda script: True)
    monkeypatch.setattr(api, 'quit', lambda: quits.append(1))
    monkeypatch.setattr(launcher_window, '_launcher_log', lambda *a, **k: None)

    def open_page():
        pg = context.new_page()
        pg.goto(e2e_server, wait_until='domcontentloaded')
        pg.wait_for_function("() => window.app && window.app._initialLoadComplete"
                             " && window.app.socket && window.app.socket.connected", timeout=30000)
        return pg

    it = types.SimpleNamespace(open=open_page, context=context, windows=windows, api=api, quits=quits,
                               file=tmp_path / 'Show.json')
    pg = it.page = open_page()
    # (the show already open can be an untitled one of one screen too, and a
    # save made before the new one came is refused as another show's)
    mark = pg.evaluate("() => { const a = window.app, n = a._showReplaceMark(); a.createNewProject(); return n; }")
    pg.wait_for_function("(n) => window.app._replacedSince(n) && window.app.project.name === 'Untitled Project'"
                         " && window.app.project.layers.length === 1", arg=mark, timeout=10000)
    _settle(pg)
    windows.answer = it.file
    assert _save(pg)['saved'] is True
    _settle(pg)
    yield it
    context.close()


def _settle(pg):
    pg.evaluate("async () => { const a = window.app; a._flushPendingSaveState();"
                " await a._layerSavesSettled(); await a._unsavedPost; await a._layerSavesSettled(); }")
    wait_live(0.2)


def _save(pg):
    return pg.evaluate("() => window.app.saveProjectToFile()")


def _columns(pg, n):
    """An edit by hand, its step still waiting on the debounce."""
    pg.evaluate("(n) => { const a = window.app, l = a.project.layers[0]; l.columns = n;"
                " a.updateLayers([l]); a.debouncedSaveState('Edit columns', 60000); }", n)


def _differs(pg):
    return pg.evaluate("() => window.app.projectHasUnsavedChanges()")


def _what_differs(pg):
    a, b = pg.evaluate("() => [window.app._savedShow, window.app._entryInForce().project]")
    out = {k: (a.get(k), b.get(k)) for k in a.keys() | b.keys() if k != 'layers' and a.get(k) != b.get(k)}
    for i, (x, y) in enumerate(zip(a['layers'], b['layers'])):
        out.update({(i, k): (x.get(k), y.get(k)) for k in x.keys() | y.keys() if x.get(k) != y.get(k)})
    return out


def test_the_page_tells_a_changed_show_from_the_same_one(pages):
    same = pages.page.evaluate(
        "async ([a, same, other, bare]) => { const { sameShow } = await import('/static/js/app-project-io.js');"
        " const one = ([why, b]) => [why, b ? sameShow(a, b) && sameShow(b, a) : sameShow(bare[0], bare[1])];"
        " return [same.map(one), other.map(one)]; }",
        [A_SHOW, list(SAME.items()), list(OTHER.items()), NO_CANVASES])
    assert [why for why, answer in same[0] if not answer] == []
    assert [why for why, answer in same[1] if answer] == []


def test_the_tray_s_quit_puts_a_waiting_edit_in_the_file(pages):
    pg = pages.page
    start = pg.evaluate("() => window.app.project.layers[0].columns")
    assert pages.api.request_quit('tray') is None and pages.quits == [1]
    pages.quits.clear()
    _columns(pg, start + 3)
    assert routes_project.project_unsaved() is False      # the server had not heard
    assert pages.api.request_quit('tray') == {'ask': True}
    assert pages.quits == []
    # canceled, then failed: still running, still unsaved
    pages.windows.answer = 'cancelled'
    assert 'canceled' in pages.api.save_and_quit()['note']
    pages.windows.answer = str(pages.file) + '/nested.json'
    assert 'was not saved' in pages.api.save_and_quit()['note']
    assert pages.quits == [] and _differs(pg) is True
    # an edit made while the save window was up is in the file too
    pages.windows.answer = pages.file
    _columns(pg, start + 4)
    assert pages.api.save_and_quit() == {'ok': True}
    assert pages.quits == [1]
    assert _read(pages.file)['layers'][0]['columns'] == start + 4
    assert pages.windows.asked[-1] == ('save', 'Show.json', str(pages.file.parent))
    wait_live(0.3)
    assert _differs(pg) is False                          # the open page heard it was saved


def test_a_value_typed_and_not_entered_is_in_the_file(pages):
    pg = pages.page
    box = pg.locator('#screen-columns')
    box.click()
    box.press('Control+a')
    pg.keyboard.type('11')
    assert pg.evaluate("() => window.app.project.layers[0].columns") != 11
    assert pages.api.request_quit('tray') == {'ask': True}
    pages.api.save_and_quit()
    assert _read(pages.file)['layers'][0]['columns'] == 11


def test_with_no_page_open_the_file_is_the_one_the_page_would_write(pages):
    pg = pages.page
    _columns(pg, 7)
    _settle(pg)
    theirs = json.loads(pg.evaluate("() => window.app.serializeProjectForFile()"))
    pg.close()
    assert pages.api.request_quit('tray') == {'ask': True}
    pages.api.save_and_quit()
    mine = _read(pages.file)
    assert mine['layers'][0]['columns'] == 7
    assert show_file.same_show(theirs, mine)
    assert (theirs['app_version'], theirs['powerRules']) == (mine['app_version'], mine['powerRules'])


def test_a_change_changed_back_is_no_change(pages):
    pg = pages.page
    start = pg.evaluate("() => window.app.project.layers[0].columns")
    _columns(pg, start + 1)
    assert _differs(pg) is True
    _columns(pg, start)
    assert _differs(pg) is False, json.dumps(_what_differs(pg), default=str)
    assert pg.evaluate("() => window.app.confirmUnsavedChanges('new')") is True
    # and across a reload, when this page's history no longer holds the save
    _columns(pg, start + 1)
    _settle(pg)
    pg.on('dialog', lambda d: d.accept())
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function("() => window.app && window.app._initialLoadComplete && window.app._savedShow", timeout=30000)
    assert _differs(pg) is True
    _columns(pg, start)
    _settle(pg)
    assert _differs(pg) is False, json.dumps(_what_differs(pg), default=str)
    assert pages.api.request_quit('tray') is None and pages.quits == [1]


def test_a_save_on_one_page_is_a_save_on_the_other(pages):
    pg, other = pages.page, pages.open()
    _columns(pg, 9)
    _settle(pg)
    other.wait_for_function("() => window.app.project.layers[0].columns === 9", timeout=5000)
    _save(pg)
    _settle(pg)
    wait_live(0.5)
    assert _differs(other) is False and _differs(pg) is False
    # and the second page's Save starts where the show is
    _columns(other, 10)
    _save(other)
    assert pages.windows.asked[-1] == ('save', 'Show.json', str(pages.file.parent))


def test_closing_the_tab_asks_only_when_the_show_differs(pages):
    pg = pages.page
    asked = []
    pg.on('dialog', lambda d: (asked.append(d.type), d.dismiss()))
    leaves = "() => { const e = new Event('beforeunload', { cancelable: true });" \
             " return !window.dispatchEvent(e); }"
    start = pg.evaluate("() => window.app.project.layers[0].columns")
    pg.mouse.click(5, 5)          # the browser asks only a page that was used
    _columns(pg, start + 1)
    try:
        pg.goto('about:blank', timeout=3000)
    except Exception:
        pass                       # stayed
    assert asked == ['beforeunload']
    # Stay: the page carries on, its socket too
    wait_live(0.5)
    assert pg.evaluate("() => window.app.socket.connected") is True
    _columns(pg, start + 2)
    assert pages.api.request_quit('tray') == {'ask': True}
    assert app_module.current_project['layers'][0]['columns'] == start + 2
    # never for the app's own reload, nor in a guide's demo show
    pg.evaluate("() => { window.__lrdLeaving = true; }")
    assert pg.evaluate(leaves) is False
    pg.evaluate("() => { window.__lrdLeaving = false; window.app._followingGuide = true; }")
    assert pg.evaluate(leaves) is False
    pg.evaluate("() => { window.app._followingGuide = false; }")
    assert pg.evaluate(leaves) is True
    # changed back: nothing to lose, nothing asked
    _columns(pg, start)
    pg.goto('about:blank', timeout=10000)
    assert asked == ['beforeunload']


class Wire:
    """What the server writes to one page's socket, in order, as the frames'
    names. `hold()` keeps the next broadcast back between the moment it is
    made and the moment it is written, until the server has taken in the next
    thing the page sends: a page that leaves while a big show goes out to it."""

    NAMES = {1: 'data', 8: 'close'}

    def __init__(self, monkeypatch):
        import simple_websocket
        self.frames = []        # from the held message on, that socket only
        self.socket = None
        self.holding = threading.Event()
        self.heard = threading.Event()
        wire, handle = self, simple_websocket.Server._handle_events

        class Recorded:
            def __init__(self, sock):
                self._sock = sock

            def __getattr__(self, name):
                return getattr(self._sock, name)

            # one version of the server's library writes with send, a later
            # one with sendall
            def send(self, frames):
                self._note(frames)
                return self._sock.send(frames)

            def sendall(self, frames):
                self._note(frames)
                return self._sock.sendall(frames)

            def _note(self, frames):
                if self is wire.socket:
                    wire.frames.append(wire.NAMES.get(frames[0] & 15, frames[0] & 15))

        def send(ws, data):
            if not ws.connected:
                raise simple_websocket.ConnectionClosed()
            made = ws.ws.send(simple_websocket.ws.TextMessage(data=str(data)))
            if wire.holding.is_set() and 'held_broadcast' in str(data):
                wire.socket = ws.sock
                wire.held.set()
                wire.heard.wait(5)
            ws.sock.sendall(made)

        def handle_events(ws):
            if ws.connected and not isinstance(ws.sock, Recorded):
                ws.sock = Recorded(ws.sock)
            going = handle(ws)
            if ws.sock is wire.socket:
                wire.heard.set()
            return going
        self.held = threading.Event()
        monkeypatch.setattr(simple_websocket.Server, 'send', send)
        monkeypatch.setattr(simple_websocket.Server, '_handle_events', handle_events)

    def hold(self):
        self.holding.set()
        app_module.socketio.emit('held_broadcast', {'show': 'x' * 200})
        assert self.held.wait(5)


@pytest.mark.parametrize('leaves', ['leaving', 'reload', 'asked'])
def test_a_page_that_leaves_during_a_broadcast_hears_nothing_after_the_goodbye(pages, monkeypatch, leaves):
    """The page closed its socket itself: the server answered the close from
    the thread that reads, while the thread that writes still held a message
    already made, and that one went out after the close. The browser counts
    it as a broken connection and says so in the console (CI 2026-12-28)."""
    wire = Wire(monkeypatch)
    heard = []
    gone, claim = routes_project.launch_socket_gone, routes_project.launch_socket_connected
    monkeypatch.setattr(routes_project, 'launch_socket_gone', lambda sid: (heard.append('gone'), gone(sid)))
    monkeypatch.setattr(routes_project, 'launch_socket_connected',
                        lambda page, sid: (heard.append('next page'), claim(page, sid)))
    pages.page.close()
    pg = pages.open()
    errors = []
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.wait_for_function("() => window.app.socket.io.engine.transport.name === 'websocket'", timeout=10000)
    for _ in range(100):
        if len(show_file._pages) == 1:       # the first page is gone
            break
        wait_live(0.05)
    heard.clear()
    if leaves == 'asked':
        pg.on('dialog', lambda d: d.accept())
        pg.mouse.click(5, 5)
        _columns(pg, 13)
        _settle(pg)
    wire.hold()
    if leaves != 'leaving':
        pg.reload(wait_until='domcontentloaded')
        pg.wait_for_function("() => window.app && window.app._initialLoadComplete && window.app.socket.connected",
                             timeout=30000)
        assert heard[:2] == ['gone', 'next page']
    else:
        # the page while the browser fetches the next one: still there to
        # hear what comes
        pg.evaluate("""() => {
            const transport = window.app.socket.io.engine.transport, send = transport.send;
            window.__goodbyes = 0;
            transport.send = function (packets) {
                if (packets.some((p) => p.type === 'close')) window.__goodbyes += 1;
                return send.call(this, packets);
            };
            window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
        }""")
        wait_live(0.7)
        pg.evaluate("() => { window.dispatchEvent(new PageTransitionEvent('pagehide')); }")
        assert pg.evaluate('() => window.__goodbyes') == 1
        assert heard == ['gone']
    assert wire.heard.is_set()
    # A page that was asked goes at once: the browser closes the socket behind
    # it, and no page is left to hear in what order the server answers.
    if leaves != 'asked':
        assert wire.frames[0] == 'data' and wire.frames[-1] == 'close' and wire.frames.count('close') == 1, (
            wire.frames, errors)
    assert [e for e in errors if 'WebSocket' in e] == []


def test_every_reload_of_the_app_s_own_says_so_first():
    """A new location change that forgets window.__lrdLeaving would ask the
    person whether to leave a page the app itself is reloading."""
    found = 0
    for name in sorted(os.listdir(JS)):
        if not name.endswith('.js') or name.endswith('.min.js'):
            continue
        with open(os.path.join(JS, name), encoding='utf-8') as fh:
            text = fh.read()
        for m in re.finditer(r'location\.(reload|assign|replace)\(|(window|document)\.location(\.href)? = ', text):
            found += 1
            assert 'window.__lrdLeaving = true;' in text[max(0, m.start() - 120):m.start()], (name, m.group(0))
    assert found == 2


def test_a_quit_from_one_page_asks_about_another_page_s_changes(pages, monkeypatch):
    import updater
    quits = []
    monkeypatch.setattr(updater, '_quit_handler', lambda: None)
    monkeypatch.setattr(updater, 'schedule_app_quit', lambda: quits.append(1))
    pg, other = pages.page, pages.open()
    _columns(other, 12)
    _settle(other)
    pg.wait_for_function("() => window.app.project.layers[0].columns === 12", timeout=5000)
    pg.evaluate("() => { window.app.markProjectClean(); window.app._linkQuitting = () => {}; window.app.quitApp(); }")
    pg.locator('#quit-app-modal button', has_text='Quit').first.click()
    if routes_project.project_unsaved():
        pg.locator('#unsaved-changes-modal button', has_text='Save').first.click()
    pg.wait_for_function("() => !document.getElementById('unsaved-changes-modal')", timeout=5000)
    wait_live(0.5)
    assert quits == [1]


def test_a_show_that_cannot_be_written_is_not_saved_somewhere_else(pages):
    pg = pages.page
    _columns(pg, 6)
    pages.windows.answer = str(pages.file) + '/nested.json'
    assert _save(pg)['saved'] is False
    assert _differs(pg) is True
    assert 'was not saved' in pg.locator('body').inner_text()


def test_the_launcher_window_s_save(pw_browser):
    """The question's Save: its buttons wait while the save window is open,
    a save that did not happen is said, and the question stays."""
    context = pw_browser.new_context()
    context.add_init_script("""
        window.__calls = [];
        window.pywebview = { api: {
            get_state: () => Promise.resolve({}),
            quit: () => { window.__calls.push('quit'); return Promise.resolve(null); },
            request_quit: () => Promise.resolve({ ask: true }),
            save_and_quit: () => { window.__calls.push('save'); return new Promise(r => { window.__done = r; }); },
        } };""")
    try:
        pg = context.new_page()
        pg.goto('file://' + os.path.abspath(os.path.join(SRC, 'launcher_window.html')))
        pg.locator('.footer button', has_text='Quit').click()
        pg.locator('#quit-ask-save').click()
        assert pg.locator('#quit-ask-quit').is_disabled() and pg.locator('#quit-ask-cancel').is_disabled()
        pg.keyboard.press('Escape')
        assert pg.locator('#quit-ask').is_visible()
        pg.evaluate("() => window.__done({ note: 'The save was canceled, so the app did not quit.' })")
        pg.wait_for_function("() => !document.getElementById('quit-ask-save').disabled")
        assert pg.locator('#quit-ask-note').inner_text() == 'The save was canceled, so the app did not quit.'
        pg.locator('#quit-ask-quit').click()
        assert pg.evaluate("() => window.__calls") == ['save', 'quit']
        # asked again later, the old note is gone
        pg.locator('#quit-ask-cancel').click()
        assert not pg.locator('#quit-ask').is_visible()
        pg.evaluate("() => window.showQuitAsk()")
        assert pg.locator('#quit-ask-note').inner_text() == ''
    finally:
        context.close()

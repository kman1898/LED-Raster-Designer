"""Tests for the is_pristine flag that prevents startup preferences from
overwriting loaded projects on reconnect or page refresh."""

import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import app as app_module
from app import app, socketio


def _fresh_project():
    """Reset to a pristine default project."""
    app_module.current_project = {
        'name': 'Untitled Project',
        'raster_width': 1920,
        'raster_height': 1080,
        'layers': [],
        'is_pristine': True
    }
    app_module.next_layer_id = 1


# ── Initial state ──────────────────────────────────────────────────────


def test_default_project_is_pristine():
    """A fresh default project should have is_pristine=True."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        resp = client.get('/api/project')
        data = resp.get_json()
        assert data['is_pristine'] is True


def test_new_project_is_pristine():
    """POST /api/project/new should produce a pristine project."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        resp = client.post('/api/project/new')
        data = resp.get_json()
        assert data['is_pristine'] is True
        assert data['name'] == 'Untitled Project'
        assert len(data['layers']) == 1


# ── Mutations clear is_pristine ────────────────────────────────────────


def test_save_project_clears_pristine():
    """POST /api/project (save) should set is_pristine=False."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        client.post('/api/project', json={'name': 'My Wall'})
        resp = client.get('/api/project')
        data = resp.get_json()
        assert data['is_pristine'] is False


def test_restore_project_clears_pristine():
    """PUT /api/project (restore/file-load) should set is_pristine=False."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        client.put('/api/project', json={
            'name': 'Untitled Project',
            'raster_width': 3840,
            'raster_height': 2160,
            'layers': []
        })
        resp = client.get('/api/project')
        data = resp.get_json()
        assert data['is_pristine'] is False


def test_add_layer_clears_pristine():
    """Adding a layer should set is_pristine=False."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        client.post('/api/layer/add', json={
            'name': 'Screen1',
            'columns': 8,
            'rows': 5,
            'cabinet_width': 128,
            'cabinet_height': 128,
        })
        resp = client.get('/api/project')
        data = resp.get_json()
        assert data['is_pristine'] is False


def test_add_image_layer_clears_pristine():
    """Adding an image layer should set is_pristine=False."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        client.post('/api/layer/add-image', json={
            'name': 'Image1',
            'imageData': '',
            'imageWidth': 100,
            'imageHeight': 100,
        })
        resp = client.get('/api/project')
        data = resp.get_json()
        assert data['is_pristine'] is False


def test_update_layer_clears_pristine():
    """A layer PUT the user caused - the client marks it `?edited=1` -
    should set is_pristine=False. The marker is a request field, never
    stored on the layer."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        resp = client.post('/api/layer/add', json={
            'name': 'Screen1',
            'columns': 4,
            'rows': 3,
            'cabinet_width': 128,
            'cabinet_height': 128,
        })
        layer_id = resp.get_json()['id']

        # Reset pristine to test that update_layer itself clears it
        app_module.current_project['is_pristine'] = True

        resp = client.put(f'/api/layer/{layer_id}?edited=1', json={'name': 'Renamed'})
        assert resp.status_code == 200
        assert 'edited' not in resp.get_json()
        resp = client.get('/api/project')
        data = resp.get_json()
        assert data['is_pristine'] is False
        assert data['layers'][0]['name'] == 'Renamed'
        assert 'edited' not in data['layers'][0]


def test_update_layer_without_the_edited_marker_keeps_pristine():
    """The page's own PUTs - the boot pass writing back what it normalized,
    the Preferences dialog's Save re-making the startup screen - carry no
    marker and leave the flag alone, so the startup screen keeps following
    Preferences after a relaunch until a hand touches it (2026-09-22)."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        resp = client.post('/api/layer/add', json={
            'name': 'Screen1', 'columns': 4, 'rows': 3,
            'cabinet_width': 128, 'cabinet_height': 128,
        })
        layer_id = resp.get_json()['id']
        app_module.current_project['is_pristine'] = True

        for body in ({'columns': 6}, {'columns': 7, 'edited': False}):
            resp = client.put(f'/api/layer/{layer_id}', json=body)
            assert resp.status_code == 200
            data = client.get('/api/project').get_json()
            assert data['is_pristine'] is True, body
            assert data['layers'][0]['columns'] == body['columns'], 'the write itself still landed'


def test_save_project_with_keep_pristine_keeps_the_flag_and_drops_the_marker():
    """The client's raster sync on every load of the pristine startup
    project says `keep_pristine: true`: the raster lands, the flag stays,
    and the marker is never stored. Any other POST clears the flag."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        resp = client.post('/api/project', json={
            'raster_width': 3840, 'raster_height': 2160,
            'show_raster_width': 3840, 'show_raster_height': 2160,
            'keep_pristine': True,
        })
        assert resp.status_code == 200
        data = client.get('/api/project').get_json()
        assert data['is_pristine'] is True
        assert data['raster_width'] == 3840
        assert 'keep_pristine' not in data
        assert 'keep_pristine' not in app_module.current_project

        client.post('/api/project', json={'raster_width': 1920, 'keep_pristine': False})
        assert client.get('/api/project').get_json()['is_pristine'] is False


# ── app_version: the build that last wrote the project ──────────────────


def test_a_save_and_a_new_project_stamp_the_app_version():
    """Every POST /api/project and every new project carry the running
    build's version, so the client can tell a project this build wrote
    from an old file (the old-green migration gate)."""
    from updater import get_current_version
    app.config['TESTING'] = True
    _fresh_project()
    version = get_current_version()
    assert version and version != '0.0.0'
    with app.test_client() as client:
        assert 'app_version' not in client.get('/api/project').get_json()
        client.post('/api/project', json={'raster_width': 1920, 'keep_pristine': True})
        assert client.get('/api/project').get_json()['app_version'] == version
        client.post('/api/project', json={'name': 'Wall', 'app_version': '0.1.0'})
        assert client.get('/api/project').get_json()['app_version'] == version, \
            'the server stamps its own, whatever the client sent'
        data = client.post('/api/project/new').get_json()
        assert data['app_version'] == version


def test_a_load_never_stamps_the_app_version():
    """PUT /api/project is a file load (or an undo snapshot): a file saved
    before the stamp existed must still carry none afterwards - that
    absence is what marks it as predating the migration - and a file's
    own stamp is kept as it was."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        old_file = {'name': 'Old', 'raster_width': 1920, 'raster_height': 1080, 'layers': []}
        client.put('/api/project', json=old_file)
        assert 'app_version' not in client.get('/api/project').get_json()

        stamped = dict(old_file, name='Stamped', app_version='1.3.0')
        client.put('/api/project', json=stamped)
        assert client.get('/api/project').get_json()['app_version'] == '1.3.0'


def test_delete_layer_clears_pristine():
    """Deleting a layer should set is_pristine=False."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        resp = client.post('/api/layer/add', json={
            'name': 'Screen1',
            'columns': 4,
            'rows': 3,
            'cabinet_width': 128,
            'cabinet_height': 128,
        })
        layer_id = resp.get_json()['id']

        # Reset pristine to test that delete_layer itself clears it
        app_module.current_project['is_pristine'] = True

        client.delete(f'/api/layer/{layer_id}')
        resp = client.get('/api/project')
        data = resp.get_json()
        assert data['is_pristine'] is False


# ── Pristine flag survives new project cycle ───────────────────────────


def test_new_project_after_load_restores_pristine():
    """After loading a file (not pristine), creating a new project
    should reset is_pristine back to True."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as client:
        # Simulate file load
        client.put('/api/project', json={
            'name': 'Loaded File',
            'raster_width': 3840,
            'raster_height': 2160,
            'layers': []
        })
        resp = client.get('/api/project')
        assert resp.get_json()['is_pristine'] is False

        # New project should be pristine again
        resp = client.post('/api/project/new')
        data = resp.get_json()
        assert data['is_pristine'] is True


# ── WebSocket reconnect scenarios ──────────────────────────────────────


def test_socket_connect_sends_pristine_flag():
    """On socket connect, project_data should include is_pristine."""
    app.config['TESTING'] = True
    _fresh_project()
    app_module.initialize_default_layer()
    ws = socketio.test_client(app)
    received = ws.get_received()
    project_events = [r for r in received if r['name'] == 'project_data']
    assert len(project_events) >= 1
    data = project_events[0]['args'][0]
    assert 'is_pristine' in data
    assert data['is_pristine'] is True
    ws.disconnect()


def test_socket_reconnect_after_file_load_not_pristine():
    """After a file load, reconnecting should show is_pristine=False."""
    app.config['TESTING'] = True
    _fresh_project()
    with app.test_client() as http_client:
        # Simulate file load
        http_client.put('/api/project', json={
            'name': 'Untitled Project',
            'raster_width': 3840,
            'raster_height': 2160,
            'layers': [{'id': 1, 'name': 'Screen1', 'columns': 90, 'rows': 3,
                        'cabinet_width': 128, 'cabinet_height': 128,
                        'offset_x': 0, 'offset_y': 0, 'panels': []}]
        })

    # Simulate reconnect, new socket connection
    ws = socketio.test_client(app)
    received = ws.get_received()
    project_events = [r for r in received if r['name'] == 'project_data']
    assert len(project_events) >= 1
    data = project_events[0]['args'][0]
    assert data['is_pristine'] is False
    ws.disconnect()


def test_the_keep_pristine_marker_is_read_like_the_edited_marker():
    """`keep_pristine` keeps the flag only for true / 1 / yes, the way
    PUT /api/layer/<id> reads ?edited. bool() took the string 'false' as
    true, so a client sending the marker as a string cleared nothing."""
    app.config['TESTING'] = True
    with app.test_client() as client:
        for marker in (True, 1, 'true', 'True', 'TRUE', '1', 'yes'):
            _fresh_project()
            client.post('/api/project', json={'raster_width': 1920, 'keep_pristine': marker})
            data = client.get('/api/project').get_json()
            assert data['is_pristine'] is True, marker
            assert 'keep_pristine' not in data, marker
        for marker in (False, 0, 'false', 'False', '0', 'no', '', None, 'maybe'):
            _fresh_project()
            client.post('/api/project', json={'raster_width': 1920, 'keep_pristine': marker})
            data = client.get('/api/project').get_json()
            assert data['is_pristine'] is False, marker
            assert 'keep_pristine' not in data, marker


# ── The guide's exit: PUT /api/project with keep_pristine ───────────────


def test_restore_project_with_keep_pristine_keeps_a_pristine_snapshot():
    """The guide's exit (quickstart restoreWorld -> _syncRestoredProject)
    PUTs the user's own project back after the guide's scratch show has
    ended the server's flag. When that snapshot is still pristine the
    client says `keep_pristine: true` and the snapshot's flag is what the
    project ends on; the marker is never stored. A snapshot that is not
    pristine stays not pristine with or without the marker, the marker
    is read like the others ('false' is no), and a PUT without it - undo,
    redo, a file load - clears the flag as it always has (2026-09-23)."""
    app.config['TESTING'] = True
    _fresh_project()
    snap = {'name': 'Untitled Project', 'raster_width': 1920,
            'raster_height': 1080, 'layers': []}
    with app.test_client() as client:
        # the guide's scratch show ended the flag
        client.post('/api/project', json={'name': 'Scratch show'})
        assert client.get('/api/project').get_json()['is_pristine'] is False

        resp = client.put('/api/project', json=dict(snap, is_pristine=True, keep_pristine=True))
        assert resp.status_code == 200
        data = client.get('/api/project').get_json()
        assert data['is_pristine'] is True
        assert data['name'] == 'Untitled Project'
        assert 'keep_pristine' not in data
        assert 'keep_pristine' not in app_module.current_project

        client.put('/api/project', json=dict(snap, is_pristine=False, keep_pristine=True))
        assert client.get('/api/project').get_json()['is_pristine'] is False, \
            'the marker keeps a pristine snapshot, it never makes one'

        client.put('/api/project', json=dict(snap, keep_pristine=True))
        assert client.get('/api/project').get_json()['is_pristine'] is False, \
            'no flag on the snapshot is not pristine'

        client.put('/api/project', json=dict(snap, is_pristine=True, keep_pristine='false'))
        assert client.get('/api/project').get_json()['is_pristine'] is False

        client.put('/api/project', json=dict(snap, is_pristine=True))
        assert client.get('/api/project').get_json()['is_pristine'] is False, \
            'an undo snapshot carries is_pristine: true too - without the marker it ends the flag'


# ── The front end's PUT contract (source) ───────────────────────────────

import re

JS_DIR = os.path.join(os.path.dirname(__file__), '..', 'src', 'static', 'js')
BARE_LAYER_PUT_RE = re.compile(r"fetch\(`/api/layer/\$\{[^}]+\}(\$\{[^}]*\})?`")
METHOD_RE = re.compile(r'^\s{4}(async\s+)?([A-Za-z_$][\w$]*)\s*\(')


def _js(name):
    with open(os.path.join(JS_DIR, name), encoding='utf-8') as fh:
        return fh.read()


def _enclosing_method(lines, idx):
    for i in range(idx, -1, -1):
        m = METHOD_RE.match(lines[i])
        if m and not lines[i].startswith('     '):
            return m.group(2)
    return None


def test_every_layer_put_in_the_front_end_goes_through_put_layer():
    """Closed list: the only fetch PUT to the bare /api/layer/<id> route in
    src/static/js is app-core's _putLayer, which appends ?edited=1 when
    _layerPutIsAnEdit. Until 2026-09-23 the eye toggle, the lock, the
    Screens-panel rename and the on-canvas rename each made a bare PUT
    with no marker, so a hand on any of them left the server pristine and
    the next preference Save re-made the screen. The four callers, plus
    updateLayer and updateLayers, are named here so a fifth cannot appear
    unmarked."""
    found = []
    for name in sorted(os.listdir(JS_DIR)):
        if not name.endswith('.js'):
            continue
        lines = _js(name).split('\n')
        for idx, line in enumerate(lines):
            if not BARE_LAYER_PUT_RE.search(line):
                continue
            window = '\n'.join(lines[idx:idx + 4])
            if "method: 'PUT'" in window:
                found.append((name, _enclosing_method(lines, idx)))
    assert found == [('app-core.js', '_putLayer')], found
    core = _js('app-core.js')
    helper = core[core.index('    _putLayer(id, body) {'):]
    helper = helper[:helper.index('\n    }')]
    assert "this._layerPutIsAnEdit() ? '?edited=1&' : '?'" in helper, helper
    callers = {
        # (file, method): the PUT is made through the helper
        ('app-screen-info.js', 'toggleLayerVisibility'): "this._putLayer(layer.id, { visible: layer.visible })",
        ('app-screen-info.js', 'setLockOnSelected'): "this._putLayer(layer.id, { locked })",
        ('app-screen-info.js', 'updateLayer'): "this._putLayer(this.currentLayer.id, this.currentLayer)",
        ('app-screen-info.js', 'updateLayers'): "this._putLayer(layer.id, layer)",
        ('app-layers-panel.js', 'renderLayers'): "this._putLayer(layer.id, { name: newName })",
        ('app-canvas-ui.js', 'renameLayer'): "this._putLayer(layer.id, { name: newName })",
    }
    for (name, method), call in callers.items():
        lines = _js(name).split('\n')
        hits = [i for i, l in enumerate(lines) if call in l]
        assert hits, (name, method, 'does not call _putLayer')
        assert any(_enclosing_method(lines, i) == method for i in hits), \
            (name, method, [_enclosing_method(lines, i) for i in hits])


def test_only_the_guide_s_exit_asks_the_restore_put_to_keep_pristine():
    """quickstart's restoreProject (the guide's exit, Back and recovery)
    passes keepPristine to _syncRestoredProject; undo and redo never do,
    so an undone edit stays an edit on the server."""
    history = _js('app-history.js')
    assert "_syncRestoredProject(entry, label, { keepPristine = false, dockAt = null } = {})" in history
    assert "this._syncRestoredProject(state, 'Undo', { dockAt });" in history
    assert "this._syncRestoredProject(state, 'Redo', { dockAt });" in history
    assert "{ ...this.project, keep_pristine: true }" in history
    quick = _js('quickstart.js')
    assert "a._syncRestoredProject(entry, label, { keepPristine: true })" in quick
    passers = [name for name in os.listdir(JS_DIR)
               if name.endswith('.js') and 'keepPristine: true' in _js(name)]
    assert passers == ['quickstart.js'], passers

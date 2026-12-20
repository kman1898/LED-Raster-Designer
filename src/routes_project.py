"""
Project + server-session routes (get / new / save / restore project).

Thin controllers over the project model, which stays in app: current_project and
the model helpers (_build_initial_project, initialize_default_layer, migrations,
sync_next_layer_id) live there. new_project / restore_project REASSIGN the
project, so this blueprint sets it through the app module attribute
(app.current_project = ...) — that keeps app.py's readers and the tests in sync.
"""
from flask import Blueprint, request, jsonify

import app
import port_assignment
import processor_catalog
from app import log_event, socketio
from updater import get_current_version

project_bp = Blueprint('project', __name__)


def _stamp_app_version(project):
    """The build that last wrote this project. Written on every save (POST)
    and on a new project, never on a load (PUT): a file saved before the
    stamp existed carries none, and that absence is what tells the client
    the file predates a migration (app-naming normalizePowerCircuitColors
    reads it). The client writes the same key into the file it saves, and
    stamps a project it has just opened - after its migrations, before the
    load PUT - so the copy this route stores is that build's from then on;
    a stamp the PUT carries is kept as it came (2026-09-23)."""
    project['app_version'] = get_current_version()


def _fold_fiber_stock(project):
    """A show saved with a fiber list per mode goes on the one fiber list
    (owner, 2026-11-05; routes_cable_stock.fold_fiber_lists), so the copy
    the session edits and every save after it never carry the old keys.
    Logged once: the pass is idempotent."""
    import routes_cable_stock
    if routes_cable_stock.fold_fiber_lists(project.get('cableStock')):
        log_event('cable_stock_fiber_lists_merged', {'name': project.get('name')})


# ── Unsaved changes across a reload (1.6.0) ──
#
# The page reads "unsaved" off its undo history, and a reload starts a new
# history from the project as the server holds it: edits made before the
# reload read as saved, and New, Open or a Recent file then dropped them
# without asking. The page tells the server whenever the answer changes
# (POST /api/project/unsaved) and reads it back with the project (the
# X-Project-Unsaved header on GET /api/project). It lives here, beside the
# project and never in it, so no file or undo snapshot carries it. A new
# project starts saved; a show opened, or a project saved to a file, is
# marked saved by the page that did it; a server restart starts saved with
# the fresh project it builds.
_unsaved = {'value': False}


def project_unsaved():
    return _unsaved['value']


def set_project_unsaved(value):
    _unsaved['value'] = bool(value)


@project_bp.route('/api/project', methods=['GET'])
def get_project():
    log_event('get_project')
    # Every write route keeps this invariant already, so this pass writes
    # nothing on a healthy project; when it does write, the log names the
    # entry point that was missed (2026-09-22: a GET never hands back a
    # screen without a breakout its voltage allows).
    app.normalize_power_breakouts(app.current_project, at='get_project')
    response = jsonify(app.current_project)
    response.headers['X-Project-Unsaved'] = '1' if project_unsaved() else '0'
    return response


@project_bp.route('/api/project/unsaved', methods=['POST'])
def post_project_unsaved():
    data = request.get_json(silent=True) or {}
    value = data.get('unsaved') is True
    if value != project_unsaved():
        log_event('project_unsaved_changed', {'unsaved': value})
    set_project_unsaved(value)
    return jsonify({'unsaved': value})


@project_bp.route('/api/server-session', methods=['GET'])
def get_server_session():
    """Return unique session ID that changes on server restart"""
    log_event('get_server_session', {'session_id': app.SERVER_SESSION_ID})
    return jsonify({
        'session_id': app.SERVER_SESSION_ID,
        'start_time': app.SERVER_START_TIME
    })


@project_bp.route('/api/project/new', methods=['POST'])
def new_project():
    app.next_layer_id = 1  # Reset counter for new project
    app.current_project = app._build_initial_project()
    # A new show starts in the Preferences' cable unit (2026-10-16); its
    # screens read the jumper lengths of that unit from the Preferences. A
    # file saved before the setting has no key and reads as feet; only a
    # NEW show is written one here.
    app.current_project['cableUnit'] = app.preferred_cable_unit()
    # And with the cable stock of the preset the Preferences name as the
    # default (2026-10-20, routes_cable_stock.py), when one is set and still
    # saved. None set: the show has no stock and writes lengths as typed.
    import routes_cable_stock
    stock = routes_cable_stock.default_stock(app.server_preferences)
    if stock is not None:
        app.current_project['cableStock'] = stock
    # Add default layer to new projects
    app.initialize_default_layer()
    _stamp_app_version(app.current_project)
    set_project_unsaved(False)
    log_event('new_project')
    socketio.emit('project_cleared')
    return jsonify(app.current_project)


@project_bp.route('/api/project', methods=['POST'])
def save_project():
    data = dict(request.json or {})
    # The client's own raster sync on every page load of the pristine
    # startup project comes through here too (app-client-props
    # loadClientSideProperties, and createNewProject's twin). Until
    # 2026-09-22 that POST cleared is_pristine, so the startup screen
    # followed the Preferences dialog's Save only inside the session that
    # made it, never after a relaunch. That sync says so with
    # `keep_pristine: true`; it is a request marker, never stored. A user
    # save, a sidebar reorder - any other POST - clears the flag as before.
    # Read the way PUT /api/layer/<id> reads ?edited: only true / 1 / yes
    # keep the flag. bool() took the string 'false' as true (2026-09-23).
    keep_pristine = str(data.pop('keep_pristine', False)).lower() in ('1', 'true', 'yes')
    # The IDM Locator's live highlight is written by its socket event alone
    # (app.handle_idm_highlight): a save carries whatever copy that client
    # last had, which another client may have moved on since.
    data.pop('idmHighlight', None)
    # Slice 6: source-of-truth for raster lives on the active canvas. If the
    # client sent root-level raster_* fields without a canvases payload
    # (backwards-compat clients / older tests), propagate those into the
    # active canvas so the canvas object reflects the new values. Then
    # re-mirror canvas → root so root stays consistent.
    canvases = app.current_project.get('canvases') or []
    if canvases and not data.get('canvases'):
        active_id = app.current_project.get('active_canvas_id')
        active = next(
            (c for c in canvases if isinstance(c, dict) and c.get('id') == active_id),
            canvases[0],
        )
        for key in (
            'raster_width', 'raster_height',
            'show_raster_width', 'show_raster_height',
            'data_flow_perspective', 'power_perspective',
        ):
            if key in data and data[key] is not None:
                active[key] = data[key]
    app.current_project.update(data)
    if not keep_pristine:
        app.current_project['is_pristine'] = False
    _stamp_app_version(app.current_project)
    app._mirror_active_canvas_to_root(app.current_project)
    # v0.11.0: the same repair PUT has always run. This route is not just
    # "save as" - every sidebar reorder comes through it with the whole layers
    # array - and without the pass it would happily store two groups both
    # called g1, a group naming a layer that does not exist, or a groups array
    # with no group_id mirror written back onto the layers. Whatever bad shape
    # it stored then survived until the next undo, and the export read it in
    # the meantime. Idempotent, so a well-formed save is untouched.
    app._enforce_group_integrity(app.current_project)
    # Beaches ride this route too (the distro tray's fire-and-forget POST
    # carries `distros`): repair the list and migrate a typed location.
    app._normalize_beaches(app.current_project)
    # So do the services (the same push carries `services` once a show has
    # one): unique ids, and no distro left on a service that is gone.
    app._normalize_services(app.current_project)
    # A stock saved with the list per mode rides this route too.
    _fold_fiber_stock(app.current_project)
    # Same funnel duty for the processor tree: a payload can carry a
    # pre-stocking SX40 through this route too, and a boxless one is a
    # legacy shape, never a choice. Idempotent like the pass above it.
    # The seq sync runs FIRST so the heal's boxes mint above every id the
    # payload already holds.
    processor_catalog.sync_next_processor_seq(app.current_project)
    processor_catalog.stock_default_cvts(app.current_project)
    # An SQ200 saved as a one-box unit (before 2026-09-28) gets its two
    # empty OUT slots; logged, once - the pass is idempotent.
    for proc_id in processor_catalog.reslot_chassis_units(app.current_project):
        log_event('processor_reslotted', {'processorId': proc_id})
    # A one-box unit has ONE name slot (2026-09-24); a name a 1.3 file left
    # on its fixed card moves up to the unit here, once, and is logged.
    for moved in processor_catalog.adopt_fixed_card_names(app.current_project):
        log_event('processor_name_adopted_from_card', moved)
    # A card mode saved under its old id opens as the mode it names now:
    # an H_4xfiber's combined copy-backup is Backup, the enhanced card's
    # one "default" mode is Backup (NovaStar's modes, 2026-10-30). Logged,
    # once - the pass is idempotent.
    for moved in processor_catalog.migrate_card_modes(app.current_project):
        log_event('processor_card_mode_migrated', moved)
    # Snakes moved to the SHOW (2026-09-09: "Any sockets, any device"), so a
    # file - or an undo snapshot - that carries them per card or per box is
    # folded into project['snakes'] here, and every member is re-homed onto
    # the device that delivers its socket. Idempotent: a project already in
    # the new shape passes through untouched.
    processor_catalog.migrate_device_snakes(app.current_project)
    # Backup processors (2026-09-25): a chassis mirrored card for card by
    # one same-model unit reads as that Backup processor, a 1.4.0 beta
    # file's loop links move onto the loop's far box, and every backup
    # follows its main's redundancy. Before the fiber settle, which would
    # otherwise drop the links the move keeps. Idempotent.
    processor_catalog.migrate_backup_processors(app.current_project)
    # The bar's remembered Mixed pick held to its one shape (True, with
    # redundancy on, on a chassis that can mix). Idempotent.
    processor_catalog.settle_redundancy_mixed(app.current_project)
    # The fiber store held to its rules the same way (links that no longer
    # hold, a 1.4.0 opticalCON's ownerBoxId) - never a cable pruned for
    # being unused here: a restore is what it restores.
    processor_catalog.settle_fiber(app.current_project)
    # Same funnel duty for port attachment: see restore_project below.
    if port_assignment.retire_auto(app.current_project):
        log_event('port_assignment_auto_retired', {'at': 'save_project'})
    app.sync_next_layer_id()
    # A whole-layers payload can carry a screen with no breakout, or one its
    # voltage no longer allows: it lands eligible (2026-09-22).
    app.normalize_power_breakouts(app.current_project)
    # The 3D placement on every screen held to its shape (joint bends within
    # +/-15 degrees). Idempotent; see app.sanitize_stage3d.
    app.normalize_stage3d(app.current_project)
    # The IDM Locator's marks held to the screens as they stand (no mark on
    # a blanked cabinet or a module that is not there). Idempotent.
    app.normalize_idm(app.current_project)
    # The IDM Locator's field colour and border style held to their shape.
    app.normalize_idm_field(app.current_project)
    # ... and its stored highlight to a module the screens still have.
    app.normalize_idm_highlight(app.current_project)
    log_event('save_project', {'name': app.current_project.get('name')})
    return jsonify({'status': 'success'})


@project_bp.route('/api/project', methods=['PUT'])
def restore_project():
    """Restore entire project state (used by undo/redo and file load)"""
    data = request.json or {}
    # Refuse to load projects authored by a newer app version. Simple string
    # comparison is fine for the foreseeable "0.x" range; revisit if we ever
    # ship a 0.10 / 1.0.
    incoming_version = data.get('format_version') if isinstance(data, dict) else None
    if incoming_version and incoming_version > app.CURRENT_FORMAT_VERSION:
        return jsonify({
            'error': (
                f'Project format {incoming_version} is newer than this '
                f'version supports ({app.CURRENT_FORMAT_VERSION}). '
                f'Please update the app.'
            )
        }), 400
    # `keep_pristine`: the guide's exit (and its recovery after a reload)
    # puts the user's own project back through this route - the world as
    # it was before the guide touched anything. When that snapshot is still
    # pristine the client says so, and the snapshot's flag is what the
    # project ends on (the guide's own adds and edits had cleared the
    # server's copy meanwhile). A request marker, never stored. Undo, redo
    # and a file load never send it: any other PUT clears the flag as
    # before (2026-09-23).
    # Read the way save_project and PUT /api/layer/<id> read their markers.
    keep_pristine = (isinstance(data, dict)
                     and str(data.pop('keep_pristine', False)).lower() in ('1', 'true', 'yes'))
    # `release_screens_ports`: Delete Group commits through this route (the
    # whole project, members already gone), and a deleted screen's sockets
    # forget their port cables exactly as a released port does (owner,
    # 2026-10-17). The pins the body still names for those screens are read
    # here, before the integrity pass below prunes them, and compared after
    # it. A request marker, never stored: undo, redo and a file load never
    # send it, so they restore exactly what they carry.
    release_ports = (isinstance(data, dict)
                     and str(data.pop('release_screens_ports', False)).lower() in ('1', 'true', 'yes'))
    pins_before = port_assignment.pins_of(data) if release_ports else None
    app.current_project = data
    app.current_project['is_pristine'] = bool(keep_pristine and data.get('is_pristine') is True)
    # Backfill showOffsetX/Y on layers from older projects that pre-date the
    # Show Look feature, default them to the layer's processor offset so
    # existing projects open with the show layout = pixel layout.
    for layer in app.current_project.get('layers', []):
        if layer.get('showOffsetX') is None:
            layer['showOffsetX'] = layer.get('offset_x', 0)
        if layer.get('showOffsetY') is None:
            layer['showOffsetY'] = layer.get('offset_y', 0)
    # Backfill the Show Look raster size to match the processor raster for
    # projects saved before the Show Look feature.
    if app.current_project.get('show_raster_width') is None:
        app.current_project['show_raster_width'] = app.current_project.get('raster_width', 1920)
    if app.current_project.get('show_raster_height') is None:
        app.current_project['show_raster_height'] = app.current_project.get('raster_height', 1080)
    # Wiring perspective defaults: older projects render front-facing,
    # matching how they appeared before the perspective toggle existed.
    if app.current_project.get('data_flow_perspective') not in ('front', 'back'):
        app.current_project['data_flow_perspective'] = 'front'
    if app.current_project.get('power_perspective') not in ('front', 'back'):
        app.current_project['power_perspective'] = 'front'
    # The NAMES switch is per tab since 2026-10-01 and per group since
    # 2026-11-04: a file carrying the one project-wide groupNameDisplay
    # starts every tab on it, and every group on its tabs' values.
    # Idempotent.
    app._migrate_group_name_display(app.current_project)
    # Multi-canvas migration. Additive: leaves root-level raster fields in
    # place so the existing single-canvas client keeps working. Slice 6 will
    # switch the source-of-truth to per-canvas fields.
    migrated, did_migrate = app._migrate_to_v0_8(app.current_project)
    app.current_project = migrated
    if did_migrate:
        log_event('project_migrated', {
            'from_version': '<0.8',
            'to_version': app.CURRENT_FORMAT_VERSION,
        })
    # v0.10.8.1: re-derive panel geometry from the per-panel states the client
    # sent, rather than trusting the x/y/width/height it sent alongside them.
    # Half-tiles resize the whole screen (a fully-half row collapses to half
    # height and everything below reflows), and that math only exists here. A
    # client that mutates panel states without a round-trip - as the bulk
    # half-tile path did before v0.10.8 - would otherwise write flags that
    # disagree with the geometry, and restore_project would store that as
    # truth. _build_panels derives every panel field from (columns, rows,
    # offsets, cabinet size, states), so this is a no-op when the incoming
    # geometry already agrees, and self-heals it when it does not.
    # A missing 'type' means screen everywhere else in the app (see app.py's
    # _seed_data_with_canvas_defaults), so legacy type-less layers get rebuilt
    # - and migrated - too.
    for layer in app.current_project.get('layers', []):
        if (layer.get('type') or 'screen') == 'screen':
            app._rebuild_layer_geometry_from_panel_states(layer)
    # v0.11.0: same reasoning as the geometry rebuild above, for the screen
    # group model. Membership lives on two sides (project['groups'][n]
    # ['layer_ids'] and layer['group_id']) and the client can hand back a
    # payload where they disagree - a layer deleted while its group still
    # lists it, an undo snapshot taken mid-edit, a hand-edited file. This is
    # the funnel every undo/redo and file load passes through, so it is the
    # one place that can guarantee the two sides agree. Idempotent by design:
    # restoring the same project twice must not change it.
    app._enforce_group_integrity(app.current_project)
    # Beaches (2026-09-08): the list is repaired and a distro's or box's
    # typed `location` becomes a beach of that name on load - see
    # _normalize_beaches. Idempotent like the pass above it.
    app._normalize_beaches(app.current_project)
    # Services (2026-10-20): the same repair the save route runs - see
    # _normalize_services. A file with no services is left as it came.
    app._normalize_services(app.current_project)
    # A show saved with a fiber list per mode opens on the one list.
    _fold_fiber_stock(app.current_project)
    # A requires-distribution device saved before new_processor stocked its
    # default boxes arrives with an empty cvts list - a pre-stocking save,
    # not an arrangement. This funnel (file load, undo/redo) is where it is
    # healed, because a read must not mutate and the panel may never open.
    # Before it runs, re-seed the processor id counter: an undo snapshot can
    # carry a stale counter or none at all (snapshots taken before the routes
    # echoed it, hand-edited files), and _next_seq falling back would mint a
    # duplicate proc/card/cvt id - the resurrection sync_next_group_seq
    # exists for.
    processor_catalog.sync_next_processor_seq(app.current_project)
    processor_catalog.stock_default_cvts(app.current_project)
    # An SQ200 saved as a one-box unit (before 2026-09-28) gets its two
    # empty OUT slots; logged, once - the pass is idempotent.
    for proc_id in processor_catalog.reslot_chassis_units(app.current_project):
        log_event('processor_reslotted', {'processorId': proc_id})
    # A one-box unit has ONE name slot (2026-09-24); a name a 1.3 file left
    # on its fixed card moves up to the unit here, once, and is logged.
    for moved in processor_catalog.adopt_fixed_card_names(app.current_project):
        log_event('processor_name_adopted_from_card', moved)
    # A card mode saved under its old id opens as the mode it names now:
    # an H_4xfiber's combined copy-backup is Backup, the enhanced card's
    # one "default" mode is Backup (NovaStar's modes, 2026-10-30). Logged,
    # once - the pass is idempotent.
    for moved in processor_catalog.migrate_card_modes(app.current_project):
        log_event('processor_card_mode_migrated', moved)
    # Snakes moved to the SHOW (2026-09-09: "Any sockets, any device"), so a
    # file - or an undo snapshot - that carries them per card or per box is
    # folded into project['snakes'] here, and every member is re-homed onto
    # the device that delivers its socket. Idempotent: a project already in
    # the new shape passes through untouched.
    processor_catalog.migrate_device_snakes(app.current_project)
    # Backup processors (2026-09-25): a chassis mirrored card for card by
    # one same-model unit reads as that Backup processor, a 1.4.0 beta
    # file's loop links move onto the loop's far box, and every backup
    # follows its main's redundancy. Before the fiber settle, which would
    # otherwise drop the links the move keeps. Idempotent.
    processor_catalog.migrate_backup_processors(app.current_project)
    # The bar's remembered Mixed pick held to its one shape (True, with
    # redundancy on, on a chassis that can mix). Idempotent.
    processor_catalog.settle_redundancy_mixed(app.current_project)
    # The fiber store held to its rules the same way (links that no longer
    # hold, a 1.4.0 opticalCON's ownerBoxId) - never a cable pruned for
    # being unused here: a restore is what it restores.
    processor_catalog.settle_fiber(app.current_project)
    # Auto-numbering retired (user ruling, 2026-09-03): a file saved before
    # it carries no `autoRetired` mark, and its auto-drawn ports have to be
    # frozen into pins ONCE so the drawing does not change on load. The
    # counts that decide where those ports were live on the client, so this
    # funnel settles only what it can without them (no hardware, no
    # screens, auto already off: stamp and done) and the first
    # port-assignment request after the load - which carries the screens -
    # settles the rest. Idempotent by the mark; see retire_auto.
    if port_assignment.retire_auto(app.current_project):
        log_event('port_assignment_auto_retired', {'at': 'restore_project'})
    app.sync_next_layer_id()
    # The load funnel (file load, undo/redo): every screen lands with a
    # breakout its voltage allows - a file saved before the ruling, or an
    # undo snapshot holding an ineligible id, is healed here (2026-09-22).
    app.normalize_power_breakouts(app.current_project)
    # The 3D placement on every screen held to its shape: a hand-edited file
    # with a 40-degree joint lands at 15. A file without it loads unchanged.
    app.normalize_stage3d(app.current_project)
    # The IDM Locator's module counts and marks held to the screens as they
    # now stand (after the geometry rebuild above). A file without the key
    # loads unchanged.
    app.normalize_idm(app.current_project)
    # ... and the tab's field colour and border style (a file without the
    # key loads without it and draws white with shaded borders).
    app.normalize_idm_field(app.current_project)
    # ... and its live highlight, kept as the file (or the undo snapshot,
    # which carries the one on screen) has it, on a module that is there.
    app.normalize_idm_highlight(app.current_project)
    if release_ports:
        released = port_assignment.forget_released_port_cables(
            app.current_project, pins_before)
        if released:
            log_event('port_cables_forgotten', {
                'at': 'delete_group',
                'sockets': [f'{c}:{n}' for c, n in sorted(released)]})
    log_event('restore_project', {
        'name': app.current_project.get('name', '?'),
        'layers': len(app.current_project.get('layers', [])),
        'layer_names': [l.get('name', '?') for l in app.current_project.get('layers', [])]
    })
    socketio.emit('project_updated', app.current_project)
    # Slice 12: surface a one-time migration notice to the client when the
    # incoming file lacked a v0.8 format_version. Carried as a top-level
    # transient field on the response only, never stored on disk because
    # the next save will write the now-present format_version, and future
    # loads of that same file won't re-migrate (and won't re-toast).
    response = dict(app.current_project)
    if did_migrate:
        response['_migration_notice'] = True
    return jsonify(response)


@project_bp.route('/api/project/stage3d', methods=['PUT'])
def save_stage3d_view():
    """The 3D view's own state on the project: the last camera, the length
    units its panel shows, the floor grid switch and the header and footer
    bars switch. View state, not an
    edit - nothing is broadcast, no undo entry is made on the client, and
    the pristine startup project stays pristine (an orbit is not a change
    to the show). Each key is optional; a camera that does not hold its
    shape is refused and the stored one kept."""
    data = request.json or {}
    if not isinstance(data, dict):
        return jsonify({'error': 'expected an object'}), 400
    proj = app.current_project
    if 'camera' in data:
        camera = app.sanitize_stage3d_camera(data.get('camera'))
        if camera is not None:
            proj['stage3dCamera'] = camera
    if data.get('units') in app.STAGE3D_UNITS:
        proj['stage3dUnits'] = data['units']
    if isinstance(data.get('grid'), bool):
        proj['stage3dGrid'] = data['grid']
    if isinstance(data.get('bars'), bool):
        proj['stage3dBars'] = data['bars']
    return jsonify({
        'stage3dCamera': proj.get('stage3dCamera'),
        'stage3dUnits': proj.get('stage3dUnits'),
        'stage3dGrid': proj.get('stage3dGrid'),
        'stage3dBars': proj.get('stage3dBars'),
    })


@project_bp.route('/api/project/rigging-tool', methods=['PUT'])
def put_rigging_tool():
    """The Header/Footer tab's Auto | Custom choice, one for the show
    (app-rigging.js _riggingToolNow). View state, not an edit: no undo
    entry on the client and a pristine project stays pristine, but it is
    saved with the show so reopening it or reloading the page comes back
    on the same choice. Anything but 'custom' is Auto, which is also what a
    show without it opens on."""
    data = request.json or {}
    if not isinstance(data, dict):
        return jsonify({'error': 'expected an object'}), 400
    tool = 'custom' if data.get('tool') == 'custom' else 'auto'
    app.current_project['riggingTool'] = tool
    log_event('rigging_tool', {'tool': tool})
    return jsonify({'riggingTool': tool})


@project_bp.route('/api/project/fiber-plan', methods=['PUT'])
def put_fiber_plan():
    """The Fiber Plan tab's own data, one for the show (app-fiber-plan.js):
    Auto patch on or off and the signal it patches with - 'auto' (each box
    as it is set), 'duplex' (a pair of strands) or 'bidi' (one strand, the
    box set to BiDi where it can run it). A setting, not an edit, like the
    Header/Footer tab's Auto | Custom: no undo entry on the client, saved
    with the show. Anything else in the body is ignored."""
    data = request.json or {}
    if not isinstance(data, dict):
        return jsonify({'error': 'expected an object'}), 400
    plan = app.current_project.get('fiberPlan')
    plan = dict(plan) if isinstance(plan, dict) else {}
    old = plan.get('autoPatch') if isinstance(plan.get('autoPatch'), dict) else {}
    ap = data.get('autoPatch')
    if ap is not None:
        if not isinstance(ap, dict):
            return jsonify({'error': 'autoPatch must be an object'}), 400
        on = ap.get('on', old.get('on', False))
        mode = ap.get('mode', old.get('mode', 'auto'))
        if not isinstance(on, bool):
            return jsonify({'error': 'autoPatch.on must be true or false'}), 400
        if mode not in ('auto', 'duplex', 'bidi'):
            return jsonify({'error': 'autoPatch.mode must be auto, duplex or bidi'}), 400
        plan['autoPatch'] = {'on': on, 'mode': mode}
    # Barrels: where a fiber run breaks at a location and goes on on another
    # fiber - {id, beachId, from: the cable from the processor side, to: the
    # cable on to the box (the one the box's link names), name}. Strand n of
    # `from` meets strand n of `to`. A barrel is data, so the client takes
    # its undo step with it.
    if 'barrels' in data:
        raw = data.get('barrels')
        if not isinstance(raw, list):
            return jsonify({'error': 'barrels must be a list'}), 400
        cables = {c.get('id') for c in app.current_project.get('fiberCables') or [] if isinstance(c, dict)}
        counts = {c.get('id'): c.get('strands') for c in app.current_project.get('fiberCables') or [] if isinstance(c, dict)}
        kept, seen = [], set()
        taken = {}                       # from cable -> its strands a barrel already uses
        landed = {}                      # to cable -> its strands a barrel already lands on
        for b in raw:
            if not isinstance(b, dict):
                continue
            bid, src, dst = b.get('id'), b.get('from'), b.get('to')
            if not isinstance(bid, str) or not bid or bid in seen:
                return jsonify({'error': 'Every barrel needs its own id'}), 400
            # an open barrel (owner, 2026-12-20: every hop its own patch):
            # a fiber's far end patched to a location, nothing on from it
            # yet - its strands (fromStrands) are the ones that end there
            if src not in cables or (dst is not None and (dst not in cables or src == dst)):
                return jsonify({'error': 'A barrel joins two different fibers of the show'}), 400
            if dst is None and not isinstance(b.get('fromStrands'), list):
                return jsonify({'error': 'An open barrel names the strands that end at it'}), 400
            beach = b.get('beachId')
            if beach is not None and (not isinstance(beach, str) or not app._find_beach(app.current_project, beach)):
                return jsonify({'error': 'Unknown location'}), 400
            name = b.get('name')
            item = {'id': bid, 'from': src, 'to': dst, 'beachId': beach or None}
            # A cross-point barrel (owner, 2026-12-20): one home run feeds
            # several barrels, each run taking its own strands of it -
            # fromStrands[i] of `from` meets strand i+1 of `to`. Without
            # it strand n meets strand n.
            fs = b.get('fromStrands')
            up_n = counts.get(src) if isinstance(counts.get(src), int) else 0
            down_n = counts.get(dst) if isinstance(counts.get(dst), int) else 0
            if dst is None and isinstance(fs, list):
                down_n = len(fs)
            # a barrel may land further along the next fiber (toStart), when
            # another barrel already runs onto its first strands
            ts = b.get('toStart')
            if ts is not None:
                if not isinstance(ts, int) or isinstance(ts, bool) or ts < 1 or dst is None or ts > max(down_n, 1):
                    return jsonify({'error': 'A barrel lands on a strand of the next fiber'}), 400
                down_n = down_n - ts + 1
                item['toStart'] = ts
            if fs is not None:
                if (not isinstance(fs, list) or not fs or len(fs) > max(down_n, 1)
                        or any(not isinstance(s, int) or isinstance(s, bool) or s < 1 or (up_n and s > up_n) for s in fs)
                        or len(set(fs)) != len(fs)):
                    return jsonify({'error': 'A barrel\'s strands must be strands of its home run, each once, no more than its run has'}), 400
                item['fromStrands'] = list(fs)
            used = set(fs) if fs is not None else set(range(1, min(down_n, up_n or down_n) + 1))
            if dst is not None:
                lo = item.get('toStart', 1)
                span = set(range(lo, lo + len(fs if fs is not None else range(1, min(down_n, up_n or down_n) + 1))))
                if span & landed.setdefault(dst, set()):
                    return jsonify({'error': 'Two barrels cannot land on the same strand of a fiber'}), 400
                landed[dst].update(span)
            if used & taken.get(src, set()):
                return jsonify({'error': 'Two barrels on one home run cannot share a strand'}), 400
            taken.setdefault(src, set()).update(used)
            if isinstance(name, str) and name.strip():
                item['name'] = name.strip()[:80]
            seen.add(bid)
            kept.append(item)
        plan['barrels'] = kept
    # A processor output patched to one end of a fiber, nothing past it
    # yet (owner, 2026-12-20: "OPT to one end of fiber"): {out, cable,
    # strands}. The run on from there is patched hop by hop.
    if 'ends' in data:
        raw = data.get('ends')
        if not isinstance(raw, list):
            return jsonify({'error': 'ends must be a list'}), 400
        counts = {c.get('id'): c.get('strands') for c in app.current_project.get('fiberCables') or [] if isinstance(c, dict)}
        kept, outs, held = [], set(), set()
        for e in raw:
            if not isinstance(e, dict):
                continue
            out, cab, st = e.get('out'), e.get('cable'), e.get('strands')
            if not isinstance(out, str) or not out or out in outs:
                return jsonify({'error': 'Each output is patched to one fiber end'}), 400
            if cab not in counts:
                return jsonify({'error': 'That fiber is not in the show'}), 400
            n = counts.get(cab) if isinstance(counts.get(cab), int) else 0
            if (not isinstance(st, list) or not st or len(st) > 2 or len(set(st)) != len(st)
                    or any(not isinstance(s, int) or isinstance(s, bool) or s < 1 or (n and s > n) for s in st)):
                return jsonify({'error': 'An output takes one or two strands of its fiber'}), 400
            if any((cab, s) in held for s in st):
                return jsonify({'error': 'Two outputs cannot share a strand'}), 400
            held.update((cab, s) for s in st)
            outs.add(out)
            kept.append({'out': out, 'cable': cab, 'strands': list(st)})
        plan['ends'] = kept
    app.current_project['fiberPlan'] = plan
    log_event('fiber_plan_settings', {'fiberPlan': plan})
    return jsonify({'fiberPlan': plan})


@project_bp.route('/api/project/cabinet-id-look', methods=['PUT'])
def put_cabinet_id_look():
    """The Cabinet ID tab's Match Show Look checkbox, one for the show
    (app-look-turn.js): 'hung' (checked) draws every screen as Show Look does (its Show
    Look rotation), anything else the Pixel Map look, which is also what a
    show without it opens on. View state, not an edit, like the
    Header/Footer tab's Auto | Custom: no undo entry on the client, saved
    with the show."""
    data = request.json or {}
    if not isinstance(data, dict):
        return jsonify({'error': 'expected an object'}), 400
    look = 'hung' if data.get('look') == 'hung' else 'pixel'
    app.current_project['cabinetIdLook'] = look
    log_event('cabinet_id_look', {'look': look})
    return jsonify({'cabinetIdLook': look})


@project_bp.route('/api/project/idm-field', methods=['PUT'])
def put_idm_field():
    """The IDM Locator's field: one solid colour for every screen and the
    border style drawn into it, whether each module's label is drawn, and
    the tab's Colours - labels, edges, the shade level and the saved mark
    colours (app.sanitize_idm_field). View state, not an
    edit - no undo entry on the client and a pristine project stays
    pristine - but saved with the show and told to every client on the LAN
    through `idm_field_updated`, so a tablet at the wall changes what the
    machine driving the wall puts out. The sender's own echo carries its
    `origin` so it can be skipped."""
    data = request.json or {}
    if not isinstance(data, dict):
        return jsonify({'error': 'expected an object'}), 400
    field = app.sanitize_idm_field(data.get('field'))
    if field is None:
        return jsonify({'error': 'field must be an object'}), 400
    app.current_project['idmField'] = field
    log_event('idm_field', field)
    socketio.emit('idm_field_updated', {
        'field': field,
        'origin': str(data.get('origin') or '')[:64],
    })
    return jsonify({'idmField': field})


# ── Beaches ──────────────────────────────────────────────────────────────
#
# "you can either create a beach or you can pick one from the drop-down of
# one that you created earlier in the project" (2026-09-08). The list lives
# on the project (app._normalize_beaches documents the shape); these routes
# are the only writers besides the load funnel, and every one answers with
# the whole project the way the canvas routes do, so the client adopts one
# truth rather than patching its copy.

def _beach_response(beach=None, created=False, status=200):
    app.current_project['is_pristine'] = False
    body = {'project': app.current_project}
    if beach is not None:
        body['beach'] = {'id': beach['id'], 'name': beach['name']}
        body['created'] = bool(created)
    socketio.emit('project_updated', app.current_project)
    return jsonify(body), status


def _beach_name_from(data):
    value = (data or {}).get('name')
    if value is not None and not isinstance(value, str):
        return None, 'Beach name must be text'
    text = (value or '').strip()
    if not text:
        return None, 'Beach name must not be blank'
    return text, None


@project_bp.route('/api/beaches', methods=['GET'])
def list_beaches():
    app._normalize_beaches(app.current_project)
    return jsonify({'beaches': app.current_project.get('beaches') or []})


@project_bp.route('/api/beaches', methods=['POST'])
def add_beach():
    """name -> {id, name}. A name the project already has (case-blind)
    answers with THAT beach, never a second one."""
    app._normalize_beaches(app.current_project)
    name, why = _beach_name_from(request.json)
    if why:
        return jsonify({'error': why}), 400
    beach, created = app._create_beach(app.current_project, name)
    log_event('beach_add', {'id': beach['id'], 'name': beach['name'],
                            'created': created})
    return _beach_response(beach, created, 201 if created else 200)


@project_bp.route('/api/beaches/order', methods=['PUT'])
def reorder_beaches():
    """{ids}: a permutation of the beach ids - the pull-sheet and binder
    order."""
    app._normalize_beaches(app.current_project)
    data = request.json or {}
    ids = data.get('ids')
    beaches = app.current_project.get('beaches') or []
    by_id = {b['id']: b for b in beaches}
    if (not isinstance(ids, list)
            or len(ids) != len(beaches)
            or any(not app._is_hashable(i) for i in ids)
            or set(ids) != set(by_id.keys())):
        return jsonify({'error': 'ids must be a permutation of the beach ids'}), 400
    app.current_project['beaches'] = [by_id[i] for i in ids]
    log_event('beach_reorder', {'order': ids})
    return _beach_response()


@project_bp.route('/api/beaches/<beach_id>', methods=['PUT'])
def rename_beach(beach_id):
    app._normalize_beaches(app.current_project)
    beach = app._find_beach(app.current_project, beach_id)
    if not beach:
        return jsonify({'error': 'Beach not found'}), 404
    name, why = _beach_name_from(request.json)
    if why:
        return jsonify({'error': why}), 400
    other = app._find_beach_by_name(app.current_project, name)
    if other and other['id'] != beach['id']:
        return jsonify({'error': f'There is already a beach called {other["name"]}'}), 400
    beach['name'] = name
    log_event('beach_rename', {'id': beach['id'], 'name': name})
    return _beach_response(beach)


@project_bp.route('/api/beaches/<beach_id>', methods=['DELETE'])
def delete_beach(beach_id):
    """Removes the beach and clears every beachId that pointed at it - the
    screens, distros and boxes fall back to their own positions."""
    app._normalize_beaches(app.current_project)
    beach = app._find_beach(app.current_project, beach_id)
    if not beach:
        return jsonify({'error': 'Beach not found'}), 404
    app.current_project['beaches'] = [
        b for b in app.current_project.get('beaches') or [] if b is not beach]
    cleared = 0
    for rec in app._beach_records(app.current_project):
        if rec.get('beachId') == beach_id:
            rec['beachId'] = None
            cleared += 1
    log_event('beach_delete', {'id': beach_id, 'cleared': cleared})
    return _beach_response()


# ── Notes checklist ──────────────────────────────────────────────────────
#
# The show to-do list under the free-text notes (app-notes-checklist.js):
# project['notesChecklist'] = [{id, text, done}], in order. A project
# without the key has an empty list; nothing migrates. The client writes the
# whole list here after each edit, and every other client is told through
# `notes_checklist_updated` (the sender's own echo carries its `origin` so
# it can be skipped). Undo and file load ride PUT /api/project like every
# other project field.

NOTES_CHECKLIST_MAX_ITEMS = 500
NOTES_CHECKLIST_MAX_TEXT = 500


def _clean_notes_checklist(items):
    """The list as stored, or None when the payload is not a list. Rows
    that are not objects are dropped; text is a string cut to length; done
    is a bool; a missing or repeated id gets a fresh one."""
    if not isinstance(items, list):
        return None
    out, seen = [], set()
    for n, raw in enumerate(items[:NOTES_CHECKLIST_MAX_ITEMS]):
        if not isinstance(raw, dict):
            continue
        item_id = str(raw.get('id') or '')[:64]
        if not item_id or item_id in seen:
            item_id = f'ck{n}x{len(out)}'
            while item_id in seen:
                item_id += 'x'
        seen.add(item_id)
        text = raw.get('text')
        out.append({
            'id': item_id,
            'text': (text if isinstance(text, str) else '')[:NOTES_CHECKLIST_MAX_TEXT],
            'done': raw.get('done') is True,
        })
    return out


@project_bp.route('/api/project/notes-checklist', methods=['PUT'])
def put_notes_checklist():
    data = request.json or {}
    items = _clean_notes_checklist(data.get('items'))
    if items is None:
        return jsonify({'error': 'items must be a list'}), 400
    # Only a real change ends a pristine project: undo, a file load or a new
    # project re-send a list the server already holds (the client cannot tell
    # those apart), and the broadcast still goes so every client follows.
    if (app.current_project.get('notesChecklist') or []) != items:
        app.current_project['is_pristine'] = False
    # A project that never had a list keeps its shape for an empty one.
    if items or 'notesChecklist' in app.current_project:
        app.current_project['notesChecklist'] = items
    log_event('notes_checklist', {'items': len(items), 'done': sum(1 for i in items if i['done'])})
    socketio.emit('notes_checklist_updated', {
        'items': items,
        'origin': str(data.get('origin') or ''),
    })
    return jsonify({'items': items})

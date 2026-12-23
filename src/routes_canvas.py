"""
Canvas (multi-canvas) routes. Thin controllers over the project model in app;
canvas helpers stay in app and are imported here.
"""
import json

from flask import Blueprint, request, jsonify, make_response, render_template

import app
import log_diff
import port_assignment
from app import _find_canvas, _mirror_active_canvas_to_root, canvas_size_text, _next_canvas_color, _next_canvas_id, _next_canvas_workspace_position, _next_duplicate_canvas_name, log_event, socketio

canvas_bp = Blueprint('canvas', __name__)

@canvas_bp.route('/api/canvas', methods=['POST'])
def create_canvas():
    data = request.json or {}
    canvases = app.current_project.setdefault('canvases', [])
    new_id = _next_canvas_id()
    # Default name: "Canvas <N>" where N matches the numeric id suffix.
    default_name = f'Canvas {new_id[1:]}'
    # Inherit raster defaults from the active canvas so a freshly added
    # canvas feels like a clone of the user's current setup. Slice 5 will
    # add real workspace placement; for now stack at 0,0.
    active = _find_canvas(app.current_project.get('active_canvas_id')) or (
        canvases[0] if canvases else None
    )
    ws_x, ws_y = _next_canvas_workspace_position()
    # Resolve raster dimensions: explicit request body wins (so the client can
    # honor the user's "Default Canvas Size" preference), otherwise fall back
    # to the active canvas's raster, otherwise the hard-coded 1920x1080.
    def _pos_int(value, fallback):
        try:
            n = int(value)
            return n if n > 0 else fallback
        except (TypeError, ValueError):
            return fallback
    rw_default = (active or {}).get('raster_width', 1920)
    rh_default = (active or {}).get('raster_height', 1080)
    sw_default = (active or {}).get('show_raster_width', rw_default)
    sh_default = (active or {}).get('show_raster_height', rh_default)
    raster_w = _pos_int(data.get('raster_width'), rw_default)
    raster_h = _pos_int(data.get('raster_height'), rh_default)
    show_w = _pos_int(data.get('show_raster_width'), sw_default if 'show_raster_width' not in data else raster_w)
    show_h = _pos_int(data.get('show_raster_height'), sh_default if 'show_raster_height' not in data else raster_h)
    canvas = {
        'id': new_id,
        'name': data.get('name') or default_name,
        'color': data.get('color') or _next_canvas_color(),
        'workspace_x': ws_x,
        'workspace_y': ws_y,
        'raster_width': raster_w,
        'raster_height': raster_h,
        'show_raster_width': show_w,
        'show_raster_height': show_h,
        'data_flow_perspective': (active or {}).get('data_flow_perspective', 'front'),
        'power_perspective': (active or {}).get('power_perspective', 'front'),
        'visible': True,
    }
    canvases.append(canvas)
    app.current_project['active_canvas_id'] = new_id
    app.current_project['is_pristine'] = False
    size, show_size = canvas_size_text(canvas)
    log_event('canvas_create', {'id': new_id, 'name': canvas['name'], 'size': size, 'show_size': show_size})
    import routes_project
    routes_project.emit_project_edited()
    return jsonify(app.current_project)


@canvas_bp.route('/api/canvas/<canvas_id>', methods=['PUT'])
def update_canvas(canvas_id):
    canvas = _find_canvas(canvas_id)
    if not canvas:
        return jsonify({'error': 'Canvas not found'}), 404
    data = request.json or {}
    allowed = {
        'name', 'color', 'visible',
        'workspace_x', 'workspace_y',
        # v0.8.5.3: per-canvas Show Look workspace position (independent
        # from Pixel Map's workspace_x/y). null clears.
        'show_workspace_x', 'show_workspace_y',
        'raster_width', 'raster_height',
        'show_raster_width', 'show_raster_height',
        'data_flow_perspective', 'power_perspective',
    }
    size_before = canvas_size_text(canvas)
    before = log_diff.snapshot(canvas, [k for k in data if k in allowed])
    for key, val in data.items():
        if key in allowed:
            canvas[key] = val
    app.current_project['is_pristine'] = False
    # Slice 6: keep the project-root raster mirror in sync so any
    # client/test still reading root sees the latest active-canvas values.
    _mirror_active_canvas_to_root(app.current_project)
    details = {'id': canvas_id, 'name': canvas.get('name'), 'diff': log_diff.diff(before, canvas)}
    size_after = canvas_size_text(canvas)
    if size_after != size_before:
        details.update(size_from=size_before[0], size_to=size_after[0],
                       show_size_from=size_before[1], show_size_to=size_after[1])
    log_event('canvas_update', details)
    import routes_project
    routes_project.emit_project_edited()
    return jsonify(app.current_project)


@canvas_bp.route('/api/canvas/<canvas_id>', methods=['DELETE'])
def delete_canvas(canvas_id):
    canvases = app.current_project.get('canvases') or []
    if len(canvases) <= 1:
        return jsonify({
            'error': 'Cannot delete the last remaining canvas. '
                     'A project must contain at least one canvas.'
        }), 400
    canvas = _find_canvas(canvas_id)
    if not canvas:
        return jsonify({'error': 'Canvas not found'}), 404
    deleted_name = canvas.get('name', '?')
    # Remove the canvas itself.
    app.current_project['canvases'] = [c for c in canvases if c.get('id') != canvas_id]
    surviving = {c.get('id') for c in app.current_project['canvases']}
    # Issue 112: a screen dragged to another canvas on the Show Look, Data
    # or Power tab only changes where it is shown (show_canvas_id); its home
    # (canvas_id) stays with the canvas it was made on. Deleting that home
    # used to take the screen with it, though the user could still see it
    # sitting on the other canvas. Such a screen moves house instead: the
    # canvas it is shown on becomes its home, and the show override clears
    # because home and show now agree. Screens that are only shown on the
    # deleted canvas (home elsewhere) fall back to their home canvas.
    rehomed = []
    for l in app.current_project.get('layers', []):
        if not isinstance(l, dict):
            continue
        show_id = l.get('show_canvas_id')
        if l.get('canvas_id') == canvas_id and show_id in surviving:
            l['canvas_id'] = show_id
            l['show_canvas_id'] = None
            rehomed.append(l)
        elif show_id == canvas_id:
            l['show_canvas_id'] = None
    # Remove all layers still belonging to this canvas.
    from routes_port_assignment import forget_unused_snakes, snakes_before
    pins_before = port_assignment.pins_of(app.current_project)
    snakes = snakes_before()
    layers_before = len(app.current_project.get('layers', []))
    app.current_project['layers'] = [
        l for l in app.current_project.get('layers', [])
        if l.get('canvas_id') != canvas_id
    ]
    layers_removed = layers_before - len(app.current_project['layers'])
    # A breakout box powered from a circuit of a screen that went with the
    # canvas loses that feed (app.drop_box_power_off_gone_screens).
    dropped = app.drop_box_power_off_gone_screens(app.current_project)
    if dropped:
        log_event('box_power_dropped', {'why': 'canvas deleted', 'canvasId': canvas_id, 'boxIds': dropped})
    # A group is one wall on one canvas. Members that moved house together
    # stay a group; a member whose peers went elsewhere (or were deleted with
    # the canvas) leaves it, and _enforce_group_integrity below dissolves
    # whatever is left of a group reduced to one member. Settled per group
    # against every member's new canvas at once - see _regroup_rehomed_layers
    # for why one _detach_from_cross_canvas_group per layer was order-dependent.
    if rehomed:
        from routes_layers import _regroup_rehomed_layers
        _regroup_rehomed_layers(rehomed)
    # v0.11.0: deleting a canvas deletes every layer on it, which is the same
    # group-integrity event as a single layer delete (routes_layers.delete_layer)
    # only in bulk - a group can be left naming dead layers, reduced to one
    # surviving member, or holding manual path steps that point at a panel on
    # the canvas we just removed. Repair now so the response we return is
    # already consistent, instead of waiting for the next undo/file load.
    # The same pass drops the deleted screens' data port pins
    # (port_assignment.prune_orphan_pins) - they used to outlive the layer
    # in the response, the client's project and the saved file (2026-09-23).
    app._enforce_group_integrity(app.current_project)
    # The sockets the deleted screens held forget their port cables, as a
    # released port does (owner, 2026-10-17), and a snake left with no port
    # in use goes - routes_layers.delete_layer.
    released = port_assignment.forget_released_port_cables(
        app.current_project, pins_before)
    if released:
        log_event('port_cables_forgotten', {
            'at': 'canvas_delete', 'canvasId': canvas_id,
            'sockets': [f'{c}:{n}' for c, n in sorted(released)]})
    forget_unused_snakes(snakes)
    # Reassign active_canvas_id to the next remaining canvas.
    if app.current_project.get('active_canvas_id') == canvas_id:
        app.current_project['active_canvas_id'] = app.current_project['canvases'][0]['id']
    app.current_project['is_pristine'] = False
    log_event('canvas_delete', {
        'id': canvas_id, 'name': deleted_name,
        'layers_removed': layers_removed,
        'layers_rehomed': [l.get('id') for l in rehomed],
    })
    import routes_project
    routes_project.emit_project_edited()
    return jsonify(app.current_project)


@canvas_bp.route('/api/canvas/<canvas_id>/duplicate', methods=['POST'])
def duplicate_canvas(canvas_id):
    src = _find_canvas(canvas_id)
    if not src:
        return jsonify({'error': 'Canvas not found'}), 404
    new_id = _next_canvas_id()
    new_canvas = json.loads(json.dumps(src))
    new_canvas['id'] = new_id
    new_canvas['name'] = _next_duplicate_canvas_name(src.get('name', 'Canvas'))
    new_canvas['color'] = _next_canvas_color()
    # Auto-place the duplicate to the right of the existing canvases so it
    # doesn't visually overlap its source. (Computed BEFORE the duplicate is
    # appended, so the rightmost-edge calc covers existing canvases only.)
    ws_x, ws_y = _next_canvas_workspace_position()
    new_canvas['workspace_x'] = ws_x
    new_canvas['workspace_y'] = ws_y
    app.current_project['canvases'].append(new_canvas)
    # Clone every layer in the source canvas, with a new layer id.
    src_layers = [
        l for l in app.current_project.get('layers', [])
        if l.get('canvas_id') == canvas_id
    ]
    # src layer id -> clone layer id, needed twice below: once to rebuild the
    # groups and once to repoint the wiring that names a member by id.
    id_map = {}
    clones = []
    for src_layer in src_layers:
        clone = json.loads(json.dumps(src_layer))
        clone['id'] = app.next_layer_id
        app.next_layer_id += 1
        clone['canvas_id'] = new_id
        # Cleared here and re-set below only for groups we actually rebuild.
        # A deep copy would otherwise carry the source's group_id while that
        # group's layer_ids knows nothing about the clone.
        clone['group_id'] = None
        # A deep copy carries whatever the source held; a screen clone
        # keeps a breakout its voltage allows (2026-09-22).
        app.normalize_power_breakout(clone)
        # ... and none of the source's feeds (2026-09-23, found by an
        # end-to-end pass: the copied screens named the original's distro,
        # so two screens claimed one multi). See app.strip_copied_feeds.
        app.strip_copied_feeds(clone)
        # The module layout carries; the IDM marks do not - the copy is
        # another physical wall (app.strip_copied_idm_marks).
        app.strip_copied_idm_marks(clone)
        id_map[src_layer.get('id')] = clone['id']
        clones.append(clone)
        app.current_project['layers'].append(clone)
    app.current_project['active_canvas_id'] = new_id
    # v0.11.0: duplicating a canvas duplicates its groups too. A group IS the
    # wall - copying the canvas and handing back loose screens would make the
    # user regroup them and redraw any wiring that crossed a member boundary.
    # Only a group whose members are ALL on this canvas can be copied
    # faithfully; one that reaches onto another canvas has no meaningful copy,
    # so those clones stay loose rather than becoming a half-group.
    clone_by_id = {c['id']: c for c in clones}
    for group in (app.current_project.get('groups') or []):
        if not isinstance(group, dict):
            continue
        member_ids = group.get('layer_ids')
        if not isinstance(member_ids, list) or not member_ids:
            continue
        if not all(mid in id_map for mid in member_ids):
            continue
        new_group_id = app._next_group_id(app.current_project)
        cloned_ids = [id_map[mid] for mid in member_ids]
        copy = {
            'id': new_group_id,
            # The canvas name already tells the two apart, so the group keeps
            # its name - it is the same wall, on a copy of the canvas.
            'name': group.get('name') or 'Group',
            'layer_ids': cloned_ids,
            # a new group: its copies carry no feeds, so it walks power as
            # one wall (decidePowerPerMemberOnOpen, app-screen-groups.js)
            'powerPerMember': False,
        }
        # The same wall again, so it is named the way the source is on every
        # tab (the NAMES switch, per group since 2026-11-04).
        if isinstance(group.get('nameDisplayByView'), dict):
            copy['nameDisplayByView'] = dict(group['nameDisplayByView'])
        app.current_project['groups'].append(copy)
        for lid in cloned_ids:
            clone_by_id[lid]['group_id'] = new_group_id
    # The clones carry verbatim customPortPaths / powerCustomPaths, so a
    # cross-member step still names a layer id on the ORIGINAL canvas - wiring
    # drawn onto someone else's screen. Now that the groups come across, the
    # remap is durable: the step lands on a real peer inside the clone's own
    # group, so it survives the next undo instead of being pruned. Anything
    # with no counterpart (a group we could not copy faithfully) is left for
    # _enforce_group_integrity below, which owns the one definition of a legal
    # step and drops it.
    for clone in clones:
        for paths_key in ('customPortPaths', 'powerCustomPaths'):
            paths = clone.get(paths_key)
            if not isinstance(paths, dict):
                continue
            for path in paths.values():
                if not isinstance(path, list):
                    continue
                for step in path:
                    if not isinstance(step, dict) or 'layerId' not in step:
                        continue
                    mapped = id_map.get(step.get('layerId'))
                    if mapped is not None:
                        step['layerId'] = mapped
    app._enforce_group_integrity(app.current_project)
    app.current_project['is_pristine'] = False
    log_event('canvas_duplicate', {
        'src_id': canvas_id, 'new_id': new_id,
        'layers_cloned': len(src_layers),
    })
    import routes_project
    routes_project.emit_project_edited()
    return jsonify(app.current_project)


@canvas_bp.route('/api/canvas/reorder', methods=['POST'])
def reorder_canvases():
    data = request.json or {}
    canvas_ids = data.get('canvas_ids') or []
    canvases = app.current_project.get('canvases') or []
    by_id = {c.get('id'): c for c in canvases}
    if set(canvas_ids) != set(by_id.keys()):
        return jsonify({
            'error': 'canvas_ids must be a permutation of existing canvas ids',
        }), 400
    app.current_project['canvases'] = [by_id[cid] for cid in canvas_ids]
    app.current_project['is_pristine'] = False
    log_event('canvas_reorder', {'order': canvas_ids})
    import routes_project
    routes_project.emit_project_edited()
    return jsonify(app.current_project)


@canvas_bp.route('/api/canvas/<canvas_id>/active', methods=['PUT'])
def set_active_canvas(canvas_id):
    if not _find_canvas(canvas_id):
        return jsonify({'error': 'Canvas not found'}), 404
    app.current_project['active_canvas_id'] = canvas_id
    # Note: not flagging pristine, active canvas is a UI cursor, not data.
    log_event('canvas_set_active', {'id': canvas_id})
    import routes_project
    routes_project.emit_project_edited()
    return jsonify(app.current_project)


# Output to Display (View menu): a bare page holding one canvas's raster for
# a second monitor. The page draws nothing itself - the designer window that
# opens it renders the canvas with its own renderer and hands it each frame
# (static/js/app-output-display.js, static/js/output-display.js) - so the
# route serves the shell and the page reads the query string
# (?canvas=&view=; every output is 1:1). No-store like the main page, so a rebuilt app
# never shows a stale shell.
@canvas_bp.route('/output')
def output_display():
    log_event('output_display_page', {
        'canvas': request.args.get('canvas', ''),
        'view': request.args.get('view', ''),
    })
    response = make_response(render_template('output.html'))
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

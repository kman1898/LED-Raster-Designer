"""
Layer routes: add (screen/image/text), update, delete, move between canvases,
and per-panel blank/hidden/half-tile toggles. Thin controllers over the
layer model in app (create_layer, _build_panels, geometry helpers stay there).
"""
import json
import threading

from flask import Blueprint, request, jsonify

import app
import i18n
import log_diff
import port_assignment
import port_assignment as assignment
from app import _assign_canvas_id, _build_panels, _find_canvas, _rebuild_layer_geometry_from_panel_states, _seed_data_with_canvas_defaults, create_image_layer, create_layer, create_text_layer, log_event, socketio

layers_bp = Blueprint('layers', __name__)


# Every saved spot of a screen's labels, one list for the add route (a
# duplicate or a paste is made through it) and the PUT: the name's offsets
# on each tab, the lines under the name on the tabs that draw them, and
# Pixel Map's info bar (canvas.js _screenNameOffsetFields, canvas-input.js
# _labelBlockOffsetFields). The add route used to name only Pixel Map's and
# Show Look's name offsets, so a pasted screen reached the server with its
# name back in the middle on Cabinet ID, Data and Power. A new tab's spot
# goes here and both routes store it; test_label_spot_fields_are_listed
# holds the page's copy lists to this one. None of these is a feed.
LABEL_SPOT_FIELDS = (
    # the older single offset, kept for shows saved before the per-tab ones
    'screenNameOffsetX', 'screenNameOffsetY',
    'screenNameOffsetXPixelMap', 'screenNameOffsetYPixelMap',
    'screenNameOffsetXCabinet', 'screenNameOffsetYCabinet',
    'screenNameOffsetXDataFlow', 'screenNameOffsetYDataFlow',
    'screenNameOffsetXPower', 'screenNameOffsetYPower',
    'screenNameOffsetXRigging', 'screenNameOffsetYRigging',
    'screenNameOffsetXShowLook', 'screenNameOffsetYShowLook',
    # null = the block follows the name
    'labelLinesOffsetXPixelMap', 'labelLinesOffsetYPixelMap',
    'labelLinesOffsetXShowLook', 'labelLinesOffsetYShowLook',
    'labelLinesOffsetXDataFlow', 'labelLinesOffsetYDataFlow',
    'labelLinesOffsetXPower', 'labelLinesOffsetYPower',
    'labelInfoOffsetXPixelMap', 'labelInfoOffsetYPixelMap',
)


def _other_pages_follow():
    """A screen added (a duplicate, a paste, a preset) or deleted: every
    other page takes the show in (routes_project.emit_project_edited). The
    delete also takes the screen out of its group and its ports off the
    cards, which no single screen's message could say."""
    import routes_project
    routes_project.emit_project_edited()


def _next_free_screen_name():
    """Add Screen's default name, ScreenN, stepping past any name in use
    (case-blind): with Screen1 deleted out of two, the next add is Screen3,
    not a second Screen2."""
    taken = {str(l.get('name') or '').strip().lower()
             for l in app.current_project.get('layers', [])}
    n = len(app.current_project.get('layers', [])) + 1
    while f'screen{n}' in taken:
        n += 1
    return f'Screen{n}'

@layers_bp.route('/api/layer/add', methods=['POST'])
def add_layer():
    data = request.json or {}
    # Slice 8: seed payload with the active canvas's preset bucket BEFORE
    # create_layer so cabinet_width/height flow into panel construction.
    # Only fills fields the caller didn't already set, so duplicate/paste
    # paths (which send full data) are unaffected.
    _seed_data_with_canvas_defaults(data)
    layer = create_layer(
        name=data.get('name') or _next_free_screen_name(),
        columns=data.get('columns', 8),
        rows=data.get('rows', 5),
        cabinet_width=data.get('cabinet_width', 128),
        cabinet_height=data.get('cabinet_height', 128),
        offset_x=data.get('offset_x', 0),
        offset_y=data.get('offset_y', 0)
    )
    _assign_canvas_id(layer, data)

    # Apply additional settings from request (for duplicate/paste)
    optional_fields = [
        'color1', 'color2', 'panel_width_mm', 'panel_height_mm', 'panel_weight',
        'sizeByDimensions', 'targetWidth', 'targetHeight', 'targetUnit',
        'lastFlowPattern',
        'weight_unit', 'infoLabelSize',
        # The panel saved on the screen (2026-10-22): the library model it
        # was picked from, its name, and its halves' names. A copy is the
        # same panel.
        'panelModelId', 'panelModelName', 'panelModelHalves',
        'halfFirstColumn', 'halfLastColumn', 'halfFirstRow', 'halfLastRow',
        'show_numbers', 'number_size', 'show_panel_borders', 'panel_border_width', 'show_circle_with_x',
        'border_color', 'border_color_pixel', 'border_color_cabinet', 'border_color_data', 'border_color_power',
        'cabinetIdStyle', 'cabinetIdPosition', 'cabinetIdColor',
        'dataFlowPattern', 'arrowLineWidth', 'arrowSize', 'arrowColor', 'dataFlowColor', 'primaryColor', 'primaryTextColor', 'backupColor', 'backupTextColor',
        'powerVoltage', 'powerVoltageCustom', 'powerAmperage', 'powerAmperageCustom', 'panelWatts',
        # a panel's average watts and the screen's Plan circuits by
        # average power switch (2026-12-01)
        'panelWattsAvg', 'powerPlanAverage',
        # the panel's idle watts and the screen's brightness (2026-12-25)
        'panelWattsIdle', 'powerBrightness',
        'powerMaximize', 'powerOrganized', 'powerNumberOrder', 'powerCustomPath', 'powerFlowPattern',
        'powerLineWidth', 'powerLineColor', 'powerArrowColor', 'powerRandomColors',
        'powerLabelSize', 'powerLabelBgColor', 'powerLabelTextColor', 'powerLabelTemplate', 'powerLabelOverrides',
        'powerCircuitCables',
        # Per-screen jumper lengths (the show's unit, or null: no cable) - the
        # link to the cabinet above / below and beside (2026-09-25).
        'dataJumpV', 'dataJumpH', 'powerJumpV', 'powerJumpH',
        'powerCustomPaths', 'powerCustomIndex', 'showPowerCircuitInfo',
        'showPowerNferTags', 'showPowerCircuitAmps', 'showPowerCableTags', 'showDataCableTags',
        'powerColorCodedView',
        'powerCircuitColors',
        # Header/Footer tab: the bar sizes highlighted for the screen, and the
        # header and footer bars on it (ints, panels wide, left to right),
        # with the panel each starts on when they do not run end to end from
        # the left edge (null otherwise), the side a screen with no bars is
        # on, whether its row was laid by hand, the screen's bar colors, and
        # the tab's own screen-name settings (shown, size, dragged position).
        # riggingCurve is the tab's Curve (app-curve.js): its on switch and
        # its settings; the client holds it to its shape (curve-math.js
        # cleanCurve), so a duplicate or paste carries it as it is.
        # riggingCorners is the tab's Corners (app-corners.js): the bends
        # between columns or down a panel's middle, held to their shape by
        # app-stage3d.js s3dCleanCorners.
        'riggingSizes', 'riggingBars', 'riggingFooterBars', 'riggingColor', 'riggingTextColor',
        'riggingBarStarts', 'riggingFooterBarStarts', 'riggingSide', 'riggingCustom', 'riggingCurve',
        'riggingCustomSaved',
        'riggingCorners',
        # The tab's Bends (app-bends.js): the seams set by hand to bend,
        # held to their shape by app-stage3d.js s3dCleanBends.
        'riggingBends',
        'showLabelNameRigging', 'screenNameSizeRigging',
        'showLabelName', 'showLabelNameCabinet', 'showLabelNameDataFlow', 'showLabelNamePower',
        'showLabelSizePx', 'showLabelSizeM', 'showLabelSizeFt', 'showLabelWeight',
        'showLabelInfo', 'labelsColor', 'labelsFontSize', 'useFractionalInches',
        'showOffsetTL', 'showOffsetTR', 'showOffsetBL', 'showOffsetBR',
        # Show Look's Screen Size and Coordinates (#124).
        'showLabelSizePxShowLook', 'showOffsetTLShowLook',
        'showDataFlowPortInfo', 'showDataFlowPortLoad',
        'portLabelTemplatePrimary', 'portLabelTemplateReturn',
        'portLabelOverridesPrimary', 'portLabelOverridesReturn',
        'customPortPaths', 'customPortIndex',
        # Per-run overrides: the port/circuit numbers the user has taken over
        # for hand redrawing on an otherwise automatic screen. Plain arrays of
        # ints; the drawn paths themselves ride in customPortPaths /
        # powerCustomPaths above. Must be listed or a duplicate/paste drops
        # the redraw on the floor.
        'customPortOverrides', 'powerCustomOverrides',
        # What a Clear Circuits / Clear Ports left unwired on an automatic
        # screen ({nums, cells}, app-clear-runs.js): the numbers held and
        # the cabinets not drawn yet. Rides with the overrides.
        'customPortCleared', 'powerCleared',
        'randomDataColors',
        'showOffsetX', 'showOffsetY',
        # Whether that Show Look place was set on its own (app.show_look_own);
        # app.settle_show_look reads it below.
        'showLookMoved',
        # v0.8.5: per-layer override for which canvas the layer belongs to
        # in Show Look (and Data + Power, which render at the show layout).
        # null/missing = mirror canvas_id.
        'show_canvas_id',
        # v0.11.0: same omission as the PUT allow-list, on the route that
        # creates a layer. Duplicate/paste sends the source screen's whole
        # appearance and this list dropped the gradient block on the floor, so
        # the copy carried a gradient in the browser and none on the server -
        # gone on the next reload. Pure appearance: nothing here feeds panel
        # construction, so none of it can reach _build_panels.
        'gradientEnabled', 'gradientType', 'gradientScope',
        'gradientPanelAlternate', 'gradientRadialCenterX',
        'gradientRadialCenterY', 'gradientRadialRadius', 'gradientAngle',
        'gradientOpacity', 'gradientBlend', 'gradientStops',
        'panelColorMode', 'panelColors', 'transparentFill',
        # The screen's "Turn labels with the screen" checkbox: its writing turns
        # with its rotation (true) or reads upright (false, or absent in a
        # show saved before it).
        'rotateLabels',
        # Its "Turn X/Y with the screen" checkbox: the corner X,Y readouts
        # turn with its rotation (true) or read level (false, or absent).
        'rotateXY',
        # Its Show Look rotation, how it hangs: 0/90/180/270, or null
        # (absent in an older show) to follow its Pixel Map rotation.
        'showRotation',
        # Every label spot on every tab (LABEL_SPOT_FIELDS above).
        *LABEL_SPOT_FIELDS,
        # Production suite: same omission, same consequence. Duplicate/paste
        # sends the whole layer; without these the copy of a powered screen
        # carried its soca plan in the browser and none on the server - gone
        # on the next reload.
        'powerSocaLengths', 'powerSocaPhaseOffset',
        'powerSocaPhasePos', 'powerBreakoutType', 'showSocaBrackets',
        'powerSocaDistro',
        # The panel input of an Edison / L6-20 screen ('true1' / 'powercon').
        'powerPanelInput',
        # The screen's own LED supply harmonics (app-neutral.js): 'pfc',
        # 'nopfc', a Custom percent, or null to follow the show.
        'supplyHarmonics',
        # Multi names ({socaIndex: 'SL1'}), the numbers pinned onto multis
        # ({socaIndex: 3} - two multis pinned to one number on one distro are
        # one physical soca), and the stamp saying the per-multi stores above
        # are keyed by the multi's stable index. The stamp has to travel with
        # a duplicate or the copy would be rekeyed a second time. (The client
        # duplicate deliberately sends neither distro nor number, so a COPY
        # never claims the original's slot - this listing is for full-layer
        # POSTs, which must not drop the field on the floor.)
        'powerSocaNames', 'powerSocaNumber', 'powerSocaKeying',
        # The circuit boundaries a multi was split at ([ordinal, ...]) -
        # geometry of the screen's own plan, so a duplicate carries it the
        # way it carries splitters, even though the copy claims no slot.
        'powerSocaSplits',
        # Where another kind of power source takes over the screen's
        # circuits ([{from, type, ...}], app-power-sources.js).
        'powerSources',
        # Power splitters (circuit sharing): {enabled, maxWays, manual}.
        # Same omission risk as the block above - a duplicate/paste posts the
        # whole layer, and a field missing here is gone on reload.
        'powerSplitters',
        # Image Drop Shadow, same reason as the gradient block above: a
        # duplicate/paste posts the source's whole appearance here, and a
        # field missing from this list is gone the moment the page reloads.
        'imageShadowEnabled', 'imageShadowColor', 'imageShadowOpacity',
        'imageShadowAngle', 'imageShadowDistance', 'imageShadowSpread',
        'imageShadowSize',
        # Image layer opacity (0-100), same road as the shadow block.
        'imageOpacity',
        # An image or text layer's Rotation in degrees (app-layer-turn.js).
        'layerAngle',
    ]

    half_fields = {'halfFirstColumn', 'halfLastColumn', 'halfFirstRow', 'halfLastRow'}
    needs_rebuild = False
    for field in optional_fields:
        if field in data:
            layer[field] = data[field]
            if field in half_fields:
                needs_rebuild = True
    if needs_rebuild:
        layer['panels'] = _build_panels(layer)
    # A new screen's Show Look follows its Pixel Map place unless the copy
    # it was made from had one set on its own (app-clipboard.js _carryShow).
    app.settle_show_look(layer, data)
    # The 3D placement a duplicate / paste carries (app-clipboard.js nudges
    # it with the copy), held to its shape and its joint limit.
    if 'stage3d' in data and (layer.get('type') or 'screen') == 'screen':
        placed = app.sanitize_stage3d(data.get('stage3d'))
        if placed is not None:
            layer['stage3d'] = placed
    # A screen always carries a breakout its voltage allows (2026-09-22):
    # the payload's choice stands when eligible, else the preference, else
    # the class default - see app.normalize_power_breakout. The voltage the
    # rule reads is the one the layer holds NOW - the request's when it
    # named one (the loop above wrote it), else the donor's from
    # _seed_data_with_canvas_defaults, else create_layer's 120 - so the
    # normalize runs after the field loop, never before it.
    app.normalize_power_breakout(layer)
    log_event('add_layer', {
        'name': layer.get('name'), 'id': layer.get('id'),
        'type': layer.get('type', 'screen'),
        'columns': layer.get('columns'), 'rows': layer.get('rows'),
        'cabinet_width': layer.get('cabinet_width'), 'cabinet_height': layer.get('cabinet_height'),
        'offset_x': layer.get('offset_x'), 'offset_y': layer.get('offset_y'),
        'total_layers': len(app.current_project['layers'])
    })
    
    # Apply hidden panels (for duplicate)
    if 'hiddenPanels' in data and data['hiddenPanels']:
        hidden_positions = {(hp['row'], hp['col']) for hp in data['hiddenPanels']}
        for panel in layer['panels']:
            if (panel['row'], panel['col']) in hidden_positions:
                panel['hidden'] = True

    # Apply per-panel state (halfTile + hidden + blank) for duplicate. This
    # is the path that preserves half-tile geometry: half-tile width/height
    # change column/row sizing inside _build_panels, so we rebuild the
    # geometry from these states rather than just stamping flags onto
    # already-built panels.
    if 'panelStates' in data and data['panelStates']:
        ps_dict = {}
        for ps in data['panelStates']:
            r = ps.get('row')
            c = ps.get('col')
            if r is None or c is None:
                continue
            entry = {}
            ht = ps.get('halfTile')
            if ht in ('width', 'height'):
                entry['halfTile'] = ht
            if ps.get('hidden'):
                entry['hidden'] = True
            if ps.get('blank'):
                entry['blank'] = True
            if entry:
                ps_dict[(r, c)] = entry
        if ps_dict:
            layer['panels'] = _build_panels(layer, ps_dict)

    # The module layout a duplicate / paste / preset carries (marks only
    # survive on the modules this screen really has - a copy sends none).
    if 'idm' in data and (layer.get('type') or 'screen') == 'screen':
        layer['idm'] = data.get('idm')
        app.normalize_idm_layer(layer)

    app.current_project['layers'].append(layer)
    app.current_project['is_pristine'] = False
    socketio.emit('layer_added', layer)
    _other_pages_follow()
    return jsonify(layer)

def _carry_show_look(layer, data):
    """An image or text copy's Show Look place (app-clipboard.js
    _carryShow): kept when its source's was set on its own, else its Pixel
    Map place, which it then follows."""
    for key in ('showOffsetX', 'showOffsetY', 'showLookMoved', 'show_canvas_id'):
        if key in data:
            layer[key] = data[key]
    app.settle_show_look(layer, data)


@layers_bp.route('/api/layer/add-image', methods=['POST'])
def add_image_layer():
    data = request.json or {}
    layer = create_image_layer(
        name=data.get('name', f'Image{len(app.current_project["layers"]) + 1}'),
        image_data=data.get('imageData', ''),
        image_width=data.get('imageWidth', 0),
        image_height=data.get('imageHeight', 0),
        offset_x=data.get('offset_x', 0),
        offset_y=data.get('offset_y', 0)
    )
    if 'imageScale' in data:
        layer['imageScale'] = data['imageScale']
    # Drop Shadow: duplicate/paste of an image layer comes through THIS route,
    # not /api/layer/add, so the fields have to be carried here as well.
    for key in ('imageShadowEnabled', 'imageShadowColor', 'imageShadowOpacity',
                'imageShadowAngle', 'imageShadowDistance', 'imageShadowSpread',
                'imageShadowSize', 'imageOpacity', 'layerAngle'):
        if key in data:
            layer[key] = data[key]
    _assign_canvas_id(layer, data)
    _carry_show_look(layer, data)
    log_event('add_image_layer', {'name': layer.get('name'), 'id': layer.get('id')})
    app.current_project['layers'].append(layer)
    app.current_project['is_pristine'] = False
    socketio.emit('layer_added', layer)
    _other_pages_follow()
    return jsonify(layer)

@layers_bp.route('/api/layer/add-text', methods=['POST'])
def add_text_layer():
    data = request.json or {}
    layer = create_text_layer(
        name=data.get('name', f'Text{len(app.current_project["layers"]) + 1}'),
        text_content=data.get('textContent', ''),
        offset_x=data.get('offset_x', 0),
        offset_y=data.get('offset_y', 0),
        text_width=data.get('textWidth', 400),
        text_height=data.get('textHeight', 100)
    )
    for key in ('fontSize', 'fontFamily', 'fontColor', 'bgColor', 'bgOpacity',
                'textAlign', 'textPadding', 'showBorder', 'borderColor',
                'showOnPixelMap', 'showOnCabinetId', 'showOnDataFlow', 'showOnPower',
                'showRasterSize', 'dynamicInfoScope',
                # Rotation: duplicate/paste of a text layer comes through
                # here, so a turned label's copy is turned too.
                'layerAngle'):
        if key in data:
            layer[key] = data[key]
    _assign_canvas_id(layer, data)
    _carry_show_look(layer, data)
    log_event('add_text_layer', {'name': layer.get('name'), 'id': layer.get('id')})
    app.current_project['layers'].append(layer)
    app.current_project['is_pristine'] = False
    socketio.emit('layer_added', layer)
    _other_pages_follow()
    return jsonify(layer)

def _group_containing(layer_id):
    """The group that lists ``layer_id``, or None."""
    for group in (app.current_project.get('groups') or []):
        if not isinstance(group, dict):
            continue
        member_ids = group.get('layer_ids')
        if isinstance(member_ids, list) and layer_id in member_ids:
            return group
    return None


def _apply_group_id(layer, previous_group_id, requested):
    """Write a validated group_id onto ``layer``, mirroring both sides.

    Returns nothing; the layer is repaired in place. See the caller for why
    this cannot just take the client's word for it.
    """
    layer_id = layer.get('id')
    if requested is None:
        layer['group_id'] = None
        holder = _group_containing(layer_id)
        if holder is not None:
            holder['layer_ids'] = [i for i in holder['layer_ids'] if i != layer_id]
            # A group of one is not a group, and the integrity pass is the one
            # place that decides that - run it rather than repeat the rule.
            app._enforce_group_integrity(app.current_project)
        return
    group = app._find_group(app.current_project, requested)
    if group is None:
        # Forged membership: no such group. Keep what the layer had.
        layer['group_id'] = previous_group_id
        log_event('update_layer_group_id_refused', {
            'layer_id': layer_id, 'requested': requested,
        })
        return
    layer['group_id'] = requested
    member_ids = group.get('layer_ids')
    if not isinstance(member_ids, list):
        group['layer_ids'] = member_ids = []
    if layer_id not in member_ids:
        member_ids.append(layer_id)
    if previous_group_id and previous_group_id != requested:
        old = app._find_group(app.current_project, previous_group_id)
        if old is not None and isinstance(old.get('layer_ids'), list):
            old['layer_ids'] = [i for i in old['layer_ids'] if i != layer_id]
    app._enforce_group_integrity(app.current_project)


@layers_bp.route('/api/layer/<int:layer_id>/mirror-refusal', methods=['GET'])
def mirror_refusal_check(layer_id):
    """Why this screen may not mirror the screen `of`, asked BEFORE the PUT
    that sets it: {'error': why} or {'error': None}, always 200. A refusal
    is an expected answer to a drop, said to the user out loud, and a 409
    on the wire is logged by the browser as an error - so the dock asks
    here first and the PUT's own 409 stays a guard nobody normally meets.
    The same rule as the PUT (port_assignment.mirror_set_refusal)."""
    layer = next((l for l in app.current_project['layers']
                  if l['id'] == layer_id), None)
    if not layer:
        return jsonify({'error': 'That screen is not in this project.'})
    wanted = request.args.get('of')
    if wanted in (None, ''):
        return jsonify({'error': None})
    if str(wanted) == str(layer.get('dataMirrorOf')):
        return jsonify({'error': None})
    return jsonify({'error': assignment.mirror_set_refusal(
        app.current_project, layer, wanted)})


def _log_layer_edit(layer, before):
    """One line for a screen save: what it changed, named by what the
    person did when the page says (X-LRD-Action: the undo step's label or
    the field they touched). Ticks of one gesture fold into one line
    (app.log_event); a save that changed nothing is a debug line."""
    from urllib.parse import unquote
    changed = log_diff.diff(before, layer)
    label = unquote(request.headers.get('X-LRD-Action', '') or '')[:80]
    client = request.args.get('client') or ''
    details = {'id': layer.get('id'), 'name': layer.get('name', '?'), 'diff': changed}
    if label:
        details['label'] = label
    if not changed:
        log_event('layer_save_noop', details, fold=f"noop:{layer.get('id')}:{client}")
        return
    # One gesture's saves fold into one line: those of one page on one
    # screen under one name, else those that change the same fields.
    what = label or ','.join(sorted(changed))
    log_event('update_layer', details, fold=f"layer:{layer.get('id')}:{client}:{what}")


def _emit_layer_echo(layer):
    """layer_updated for a write of one screen. The echo names the write it
    answers (?seq=&client=, query only, never stored): a page drops the
    echo of its own older write, which on a laggy socket could land after
    a newer edit and put the older copy back (app-core.js
    _onSocketLayerUpdated). A screen's PUTs and its panel POSTs (set_hidden,
    set_half_tile) are numbered in one sequence per screen (app-core.js
    _queueLayerWrite). Every route that writes one screen's cabinets
    stamps its echo here, the single-cabinet ones too. Other windows apply
    it as before."""
    seq, client = request.args.get('seq'), request.args.get('client')
    if seq and client:
        try:
            socketio.emit('layer_updated', dict(layer, _echo={'seq': int(seq), 'client': str(client)}))
            return
        except ValueError:
            pass
    socketio.emit('layer_updated', layer)


# The one lock rule, shared with the assignment's own guards.
_locked_by = port_assignment.locked_by


def _locked_message(layers):
    """The designer's locked error, word for word (idm-core.js
    idmLockedMessage)."""
    names = []
    for l in layers:
        n = l.get('name') or 'Screen'
        if n not in names:
            names.append(n)
    if len(names) == 1:
        return i18n.say('{name} is locked. Unlock it to change it.', name=names[0])
    return i18n.say('{names} are locked. Unlock them to change them.', names=names)


# A save of a screen's marks alone, the IDM phone's (idm-phone.js
# putLayer), refused before anything is written (2026-11-29):
# - made for a show that is no longer open (?show=, routes_project
#   show_token): a save the phone queued, or sent, before the computer
#   opened another show would land on that show's screen of the same
#   number. 409 `showChanged`; the phone drops what it still had queued
#   and follows the show the computer has open.
# - on a locked screen, or one a half-locked group holds: a locked screen
#   never changes. The phone checks before it saves, but a lock put on
#   while its save waited its turn or was on its way was let through.
#   409 `locked`, with the designer's message.
# The phone shows the refusal's words and puts the screen back as the
# show holds it. The computer's own saves carry the whole screen and no
# show, and are unchanged.
def _phone_save_refusal(layer_id, data, project, layer):
    import routes_project
    refused = routes_project.other_show_refusal('update_layer_other_show_refused', {'id': layer_id})
    if refused:
        return refused
    if layer is not None and set(data) == {'idm'}:
        by = _locked_by(project, layer)
        if by:
            log_event('update_layer_locked_refused', {'id': layer_id, 'name': layer.get('name', '?'),
                                                      'lockedBy': [l.get('id') for l in by]})
            return jsonify({'error': _locked_message(by), 'locked': True}), 409
    return None


def _brightness_pct(value):
    """A screen's Brightness as the page reads it (app-power.js
    screenBrightnessPct): whole percent 0 to 100, and 100 where none is
    saved (a show from before the field plans as it always did)."""
    if value is None or value == '':
        return 100
    try:
        n = float(value)
    except (TypeError, ValueError):
        return 100
    if n != n:
        return 100
    return int(min(100, max(0, round(n))))


def _idle_watts(value):
    """A panel's Idle power per panel in watts, or None where it is blank
    (0 or less reads blank, as the page's box does)."""
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return n if n > 0 else None


# Brightness and Idle power per panel on a LOCKED screen (owner,
# 2026-12-25, #133): a locked screen never changes, so a PUT that would
# change either on one is refused before anything is written, 409 `locked`
# with the designer's message. The page holds locked screens back itself
# (applyToSelectedLayers); this is the server's own word for any other
# caller. A PUT carrying the figure the screen already has changes nothing
# and passes, as does one that unlocks the screen in the same breath. A
# typed brightness is stored as whole percent 0 to 100.
def _brightness_refusal(layer_id, data, layer):
    if 'powerBrightness' in data and data['powerBrightness'] is not None:
        data['powerBrightness'] = _brightness_pct(data['powerBrightness'])
    if not layer.get('locked') or data.get('locked') is False:
        return None
    changed = []
    if 'powerBrightness' in data \
            and _brightness_pct(data['powerBrightness']) != _brightness_pct(layer.get('powerBrightness')):
        changed.append('powerBrightness')
    if 'panelWattsIdle' in data \
            and _idle_watts(data['panelWattsIdle']) != _idle_watts(layer.get('panelWattsIdle')):
        changed.append('panelWattsIdle')
    if not changed:
        return None
    log_event('update_layer_locked_refused', {'id': layer_id, 'name': layer.get('name', '?'),
                                              'fields': changed})
    return jsonify({'error': _locked_message([layer]), 'locked': True}), 409


@layers_bp.route('/api/layer/<int:layer_id>', methods=['PUT'])
def update_layer(layer_id):
    data = dict(request.json or {})
    # Only a PUT the USER caused ends the pristine startup project - the
    # client says so with `edited: true` (app-screen-info updateLayer /
    # updateLayers, whenever the page is past its boot and the write is not
    # the Preferences dialog's own Save re-making the startup screen). The
    # PUTs the page makes on its own - the boot pass writing a breakout the
    # server lacked, the preference Save itself - carry no marker and leave
    # the flag alone, so the startup screen keeps following Preferences
    # after a relaunch until a hand touches it (2026-09-22). A request
    # marker carried in the query string (?edited=1), never in the body, so
    # the layer's own keys round-trip byte for byte (test_all_fields_sweep).
    edited = str(request.args.get('edited', '')).lower() in ('1', 'true', 'yes')
    data.pop('edited', None)
    # The project taken once, before the show is checked: the show's number
    # moves before a new project is put in place (routes_project
    # _note_show_replaced), so a save that passes the check writes into the
    # project it was made for.
    project = app.current_project
    layer = next((l for l in project['layers'] if l['id'] == layer_id), None)
    refused = _phone_save_refusal(layer_id, data, project, layer)
    if refused:
        return refused

    if not layer:
        return jsonify({'error': 'Layer not found'}), 404

    refused = _brightness_refusal(layer_id, data, layer)
    if refused:
        return refused

    # The log says what this PUT CHANGED (log_diff), not the whole screen
    # it carries: the page sends every field on every save, about 10 KB a
    # line for a one-number edit (2026-11-18 audit).
    logged_before = log_diff.snapshot(layer, [k for k in data if not k.startswith('_')])
    previous_offset_x = layer.get('offset_x', 0)
    previous_offset_y = layer.get('offset_y', 0)
    previous_show_look = app.show_look_place(layer)
    previous_group_id = layer.get('group_id')
    previous_beach_id = layer.get('beachId')

    # MIRROR A SCREEN (owner, 2026-10-30): dataMirrorOf names the screen
    # this one copies - its data port map follows that screen's and lands on
    # the copy OPTs of the card feeding it (port_assignment's mirror pass).
    # Since 2026-11-01 (owner) the dock sets it when a card in Copy mode is
    # dragged onto a second screen (app-mirror-screens.js _copyDropPlan).
    # It names another object, so it is validated, not taken on trust, and a
    # refused one refuses the whole PUT before anything is written: a size,
    # pixel or port-order mismatch, a copy of a copy, itself
    # (port_assignment.mirror_set_refusal). A PUT carrying the value the
    # layer already has changes nothing and is never refused. Setting it
    # lets go of the screen's own pins - from here on its ports follow the
    # source's.
    mirror_set = False
    if 'dataMirrorOf' in data:
        wanted = data.get('dataMirrorOf')
        wanted = None if wanted in (None, '') else wanted
        if str(wanted) != str(layer.get('dataMirrorOf')) \
                and not (wanted is None and layer.get('dataMirrorOf') is None):
            if wanted is not None:
                why = assignment.mirror_set_refusal(app.current_project,
                                                    layer, wanted)
                if why:
                    log_event('update_layer_mirror_refused',
                              {'id': layer_id, 'mirrorOf': wanted,
                               'why': why})
                    return jsonify({'error': why, 'mirror': True}), 409
                try:
                    wanted = int(wanted)
                except (TypeError, ValueError):
                    pass
            mirror_set = True
        data.pop('dataMirrorOf', None)
        if mirror_set:
            if wanted is None:
                layer.pop('dataMirrorOf', None)
            else:
                layer['dataMirrorOf'] = wanted
                state = app.current_project.get(assignment.STATE_KEY)
                if isinstance(state, dict) and state.get('pins'):
                    state['pins'] = [p for p in state['pins']
                                     if str((p or {}).get('layerId'))
                                     != str(layer_id)]
            log_event('update_layer_mirror', {'id': layer_id,
                                              'mirrorOf': wanted})

    for key in ['name', 'columns', 'rows', 'cabinet_width', 'cabinet_height',
                'offset_x', 'offset_y', 'rotation', 'rotateLabels', 'rotateXY', 'showRotation', 'color1', 'color2',
                'panel_width_mm', 'panel_height_mm', 'panel_weight', 'weight_unit', 'visible',
                # The panel saved on the screen (2026-10-22): its library
                # model, its name and its halves' names.
                'panelModelId', 'panelModelName', 'panelModelHalves',
                'halfFirstColumn', 'halfLastColumn', 'halfFirstRow', 'halfLastRow',
                'show_numbers', 'number_size', 'show_panel_borders', 'panel_border_width', 'show_circle_with_x', 'border_color',
                'border_color_pixel', 'border_color_cabinet', 'border_color_data', 'border_color_power',
                'cabinetIdStyle', 'cabinetIdPosition', 'cabinetIdColor',
                'dataFlowPattern', 'arrowLineWidth', 'arrowSize', 'arrowColor', 'primaryColor', 'primaryTextColor', 'backupColor', 'backupTextColor',
                'showLabelName', 'showLabelNameCabinet', 'showLabelNameDataFlow', 'showLabelNamePower',
                'showLabelSizePx', 'showLabelSizeM', 'showLabelSizeFt', 'showLabelWeight', 'showLabelInfo',
                'labelsColor', 'labelsFontSize', 'infoLabelSize', 'useFractionalInches',
                'showOffsetTL', 'showOffsetTR', 'showOffsetBL', 'showOffsetBR',
                # Show Look's Screen Size and Coordinates (#124).
                'showLabelSizePxShowLook', 'showOffsetTLShowLook',
                'powerVoltage', 'powerVoltageCustom', 'powerAmperage', 'powerAmperageCustom', 'panelWatts',
                'panelWattsAvg', 'powerPlanAverage',
                # the panel's idle watts and the screen's brightness (2026-12-25)
                'panelWattsIdle', 'powerBrightness',
                'powerMaximize', 'powerOrganized', 'powerNumberOrder', 'powerCustomPath', 'powerFlowPattern', 'powerLineWidth',
                'powerLineColor', 'powerArrowColor', 'powerRandomColors', 'powerColorCodedView', 'powerCircuitColors', 'riggingSizes', 'riggingBars', 'riggingFooterBars', 'riggingColor', 'riggingTextColor',
                'riggingBarStarts', 'riggingFooterBarStarts', 'riggingSide', 'riggingCustom',
                # The Header/Footer tab's Curve: on, and its settings, and its Corners.
                # riggingCustomSaved: the bars a wall had laid by hand when
                # its Curve went on, put back at Curve off (app-curve.js).
                'riggingCurve', 'riggingCustomSaved',
                'riggingCorners', 'riggingBends',
                'showLabelNameRigging', 'screenNameSizeRigging',
                'powerLabelSize', 'powerLabelBgColor', 'powerLabelTextColor',
                'powerLabelTemplate', 'powerLabelOverrides', 'powerCustomPaths', 'powerCustomIndex',
                # Per-circuit cables ({circuit: {ft, connector}}) - the
                # length and plug on each circuit for the paperwork
                # (2026-09-06); forgotten with the circuit's overrides.
                'powerCircuitCables',
                # Per-screen jumper lengths (the show's unit, or null) for
                # the link to the cabinet above / below (V) and beside (H),
                # data and power (2026-09-25, app-jumpers.js).
                'dataJumpV', 'dataJumpH', 'powerJumpV', 'powerJumpH',
                'lastPowerFlowPattern', 'type', 'imageData', 'imageWidth', 'imageHeight', 'imageScale',
                # Sizing a screen by physical dimensions, and the pattern a
                # custom data path falls back to. Both were missing here, so
                # the mode and its targets were dropped on every save: you set
                # a wall by meters, reloaded, and got the checkbox off and the
                # targets blank. lastFlowPattern's power twin was listed all
                # along, one line up.
                'sizeByDimensions', 'targetWidth', 'targetHeight', 'targetUnit',
                'lastFlowPattern',
                # Drop Shadow on an image layer. Pure appearance, per layer,
                # nothing else reads it - but it has to be listed here or the
                # PUT drops it and the echo hands the client back a layer with
                # no shadow, the gradient bug one door over.
                'imageShadowEnabled', 'imageShadowColor', 'imageShadowOpacity',
                'imageShadowAngle', 'imageShadowDistance', 'imageShadowSpread',
                'imageShadowSize',
                # Image layer opacity (0-100). Same trap as the shadow block:
                # leave it out and the slider looks right until the reload.
                'imageOpacity',
                # Rotation of an image or text layer, any angle in degrees
                # (app-layer-turn.js). The same trap again.
                'layerAngle',
                'locked', 'screenNameSizeCabinet', 'screenNameSizeDataFlow', 'screenNameSizePower',
                'textContent', 'textContentPixelMap', 'textContentCabinetId',
                'textContentShowLook', 'textContentDataFlow', 'textContentPower',
                'textContentOverridePixelMap', 'textContentOverrideCabinetId',
                'textContentOverrideShowLook', 'textContentOverrideDataFlow',
                'textContentOverridePower',
                'textWidth', 'textHeight', 'fontSize', 'fontFamily',
                'fontColor', 'bgColor', 'bgOpacity', 'textAlign', 'textPadding',
                'showBorder', 'borderColor', 'showOnPixelMap', 'showOnCabinetId',
                'showOnDataFlow', 'showOnPower', 'showOnShowLook', 'showRasterSize',
                'showProjectName', 'showDate',
                'showPrimaryPorts', 'showBackupPorts',
                'showCircuits', 'showSinglePhase', 'showThreePhase',
                'dynamicInfoScope',
                'fontBold', 'fontItalic', 'fontUnderline',
                # Data flow / processing settings (previously silently dropped on PUT
                # which broke preset application and label updates on re-fetch)
                # v0.11.0: lowLatency rides with processorType - leaving it out
                # would drop the flag on every per-layer PUT.
                'flowPattern', 'bitDepth', 'frameRate', 'processorType', 'lowLatency',
                'portMappingMode', 'portNumberOrder',
                # A locked screen an older show opened with, still owed its
                # pins' follow of the stacked leftovers (app-merge-runs.js
                # followOldLeftoverStacks). It outlives the file's stamp.
                'leftoverFollowDue',
                'dataFlowColor', 'dataFlowLabelSize', 'randomDataColors',
                'portLabelTemplatePrimary', 'portLabelTemplateReturn',
                'portLabelOverridesPrimary', 'portLabelOverridesReturn',
                'customPortPaths', 'customPortIndex',
                # Per-run overrides (data ports / power circuits): the numbers
                # the user has taken over for hand redrawing. Must be listed
                # or every per-layer PUT drops the redraw the way processorType
                # used to be dropped.
                'customPortOverrides', 'powerCustomOverrides',
                # What a Clear Circuits / Clear Ports left unwired
                # (app-clear-runs.js): numbers held, cabinets not drawn yet.
                'customPortCleared', 'powerCleared',
                'screenNameSize',
                # Show Look position (separate from offset_x/y), and
                # whether it was set on its own (app.settle_show_look).
                'showOffsetX', 'showOffsetY', 'showLookMoved',
                # v0.8.5: per-layer Show Look canvas override. null clears.
                'show_canvas_id',
                # v0.11.0: screen group membership. The client PUTs the whole
                # layer object, so leaving this out would drop group_id on
                # every per-layer save the way processorType used to be
                # dropped. null clears membership.
                'group_id',
                # Beaches (2026-09-08): where this screen's gear is pulled.
                # Names another object like group_id does, so it is taken
                # off the allow-list path below and resolved, never trusted.
                'beachId',
                'showDataFlowPortInfo', 'showDataFlowPortLoad',
                'showPowerCircuitInfo',
                # The 2fer / 3fer tag switch (default
                # on; only an explicit false hides the text).
                'showPowerNferTags',
                # Every circuit's amps against its breaker on its tag
                # (default off; only an explicit true shows them, 2026-12-18).
                'showPowerCircuitAmps',
                # The cable tag beside a circuit's label (default off;
                # only an explicit true draws it).
                'showPowerCableTags',
                # The data side's twin: a port's snake name or own cable
                # beside its label (default off; 2026-09-06 "the same
                # option for data homeruns").
                'showDataCableTags',
                # Production suite: Soca home-run lengths ({socaNum: '100ft'}),
                # breakout type (soca-true1 / soca-powercon / soca-edison /
                # soca-l620), and the power-map bracket toggle.
                'powerSocaLengths', 'powerSocaPhaseOffset', 'powerSocaPhasePos',
                'powerBreakoutType', 'showSocaBrackets',
                # The panel input an Edison / L6-20 screen's adapter cables,
                # jumpers and splitters are ('true1' / 'powercon'; absent is TRUE1).
                'powerPanelInput',
                # The screen's own LED supply harmonics (app-neutral.js):
                # 'pfc', 'nopfc', a Custom percent, or null for the show's.
                'supplyHarmonics',
                # Production suite: power splitters (circuit sharing) -
                # {enabled, maxWays, manual: {merge, split}}. Must be listed
                # or every per-layer PUT drops the packing toggle and the
                # manual merge/split groups on the floor.
                'powerSplitters',
                # Production suite: soca -> distro assignment
                # ({socaIndex: 'd1'}), the names typed onto multis, the
                # numbers pinned onto them ({socaIndex: 3} - the shared-box
                # key: two multis pinned to one number on one distro are ONE
                # physical soca), and the stamp saying every per-multi store
                # here is keyed by the multi's stable index rather than by
                # its displayed number. Without the stamp on this list the
                # rekey would run again on every reload and walk an S3-#
                # screen's keys down past 1.
                'powerSocaDistro', 'powerSocaNames', 'powerSocaNumber',
                'powerSocaKeying',
                # The circuit boundaries a multi was split at. Must be
                # listed or every per-layer PUT drops a split on the floor
                # and the parts weld back into one multi on reload.
                'powerSocaSplits',
                # Where another kind of power source takes over the
                # screen's circuits (app-power-sources.js). Listed or a
                # PUT drops it and the circuits fall back on reload.
                'powerSources',
                # An older show's screen kept as it was laid out until its
                # power is edited ({sig}; null once it is). Listed or a PUT
                # drops it and the screen repacks on reload. Left off the
                # add route's list on purpose: a copy is a new screen.
                'powerOldRules',
                # v0.11.0: the gradient/panel-color block was never on this
                # list - not removed, never added (git log -S finds no commit
                # that took it out). The client has always PUT these fields and
                # this route has always dropped them on the floor, then echoed
                # the layer back WITHOUT them; the client papered over the echo
                # by re-stamping its own copy afterwards, so the app looked
                # right and the server quietly held the pre-edit gradient.
                #
                # Nothing reconciled that. POST/PUT /api/project store the whole
                # layer dict, so a full save or an undo healed it by accident,
                # but GET /api/project on a page reload served the stale copy -
                # and loadClientSideProperties only patches over it from
                # localStorage for the untouched single-layer "Untitled
                # Project" (shouldUseSavedClientProps), which no real drawing
                # is. So every gradient edit made since the last full save was
                # lost on reload, with nothing in the log but
                # skip_saved_client_props.
                #
                # These are plain per-layer values with no cross-object
                # meaning - unlike group_id below, there is nothing to
                # validate, they just have to be stored.
                'gradientEnabled', 'gradientType', 'gradientScope',
                'gradientPanelAlternate', 'gradientRadialCenterX',
                'gradientRadialCenterY', 'gradientRadialRadius',
                'gradientAngle', 'gradientOpacity', 'gradientBlend',
                'gradientStops', 'panelColorMode', 'panelColors',
                'transparentFill',
                # Every label spot on every tab (LABEL_SPOT_FIELDS, the same
                # list the add route reads). The Pixel Map and Show Look name
                # offsets were once missing here, so dragging a name there
                # reverted on reload and nowhere else.
                *LABEL_SPOT_FIELDS]:
        if key in data:
            layer[key] = data[key]

    # The 3D view's placement of this screen (app-stage3d.js): taken off the
    # plain allow-list because it is held to a shape - every joint bend
    # held to +/-20 degrees, stray keys dropped. null (or anything that
    # is not a block) removes it, and the screen goes back to the place its
    # Show Look position gives it.
    if 'stage3d' in data:
        placed = app.sanitize_stage3d(data.get('stage3d'))
        if placed is None:
            layer.pop('stage3d', None)
        else:
            layer['stage3d'] = placed

    # The voltage or the breakout may have just changed: the screen keeps a
    # breakout the new voltage allows (2026-09-22). A PUT of null, '' or an
    # ineligible id lands as the preference / class default, never bare.
    app.normalize_power_breakout(layer)

    # v0.11.0: group_id is the ONE whitelisted field that names another
    # object, and it was taken on trust - so a layer could claim membership of
    # a group that does not exist (or of one that does not list it), and the
    # export then built a unit around a group nobody could resolve. Membership
    # lives on two sides; this route may only write the mirror, never invent
    # it. An id that resolves is accepted and the group's layer_ids is brought
    # into line; null clears both sides; anything else is refused and the
    # layer keeps the membership it had.
    if 'group_id' in data:
        _apply_group_id(layer, previous_group_id, data.get('group_id'))

    # Beaches: null / '' clears; an id that resolves to one of the project's
    # beaches is taken; anything else leaves the screen where it was (the
    # rest of the PUT still lands - a whole-layer save must not fail over
    # one stale pointer). The load funnel clears a pointer nothing answers.
    if 'beachId' in data:
        wanted = data.get('beachId')
        if wanted is None or wanted == '':
            layer['beachId'] = None
        elif app._find_beach(app.current_project, wanted):
            layer['beachId'] = wanted
        else:
            layer['beachId'] = previous_beach_id
            log_event('update_layer_unknown_beach', {'id': layer_id, 'beachId': wanted})

    
    # Only regenerate panels if grid size or cabinet size changes (not offset)
    if layer.get('type') not in ('image', 'text') and (
        'columns' in data or 'rows' in data or 'cabinet_width' in data or 'cabinet_height' in data
            or 'halfFirstColumn' in data or 'halfLastColumn' in data
            or 'halfFirstRow' in data or 'halfLastRow' in data):
        # Save existing panel states (hidden, blank, halfTile) before regenerating.
        # Key by (row, col) so state stays anchored to its grid cell when columns
        # or rows change, keying by sequential id meant a column resize would
        # shuffle blanks/half-tiles across the wall.
        old_panel_states = {}
        if 'panels' in layer:
            for p in layer['panels']:
                old_panel_states[(p.get('row', 0), p.get('col', 0))] = {
                    'hidden': p.get('hidden', False),
                    'blank': p.get('blank', False),
                    'halfTile': p.get('halfTile', 'none'),
                }
        layer['panels'] = _build_panels(layer, old_panel_states)
    elif layer.get('type') != 'image' and ('offset_x' in data or 'offset_y' in data):
        # If only offset changed, shift existing panel positions.
        old_x = float(data.get('_prev_offset_x', previous_offset_x) or 0)
        old_y = float(data.get('_prev_offset_y', previous_offset_y) or 0)
        dx = float(layer.get('offset_x', 0) or 0) - old_x
        dy = float(layer.get('offset_y', 0) or 0) - old_y
        if dx != 0 or dy != 0:
            for panel in layer.get('panels', []):
                panel['x'] = panel.get('x', 0) + dx
                panel['y'] = panel.get('y', 0) + dy

    # The IDM Locator's module layout and marks (app-idm-locator.js): taken
    # as sent, then held to the screen as it now stands - after the panel
    # rebuild above, so a mark on a column or row this PUT took away, or on
    # a module a new module count no longer has, is dropped here. Runs on
    # every PUT for that reason. null removes the block.
    if 'idm' in data:
        if data.get('idm') is None:
            layer.pop('idm', None)
        else:
            layer['idm'] = data.get('idm')
    app.normalize_idm_layer(layer)
    # Show Look follows the Pixel Map until it is set on its own
    # (app.settle_show_look): the page says which; a body that does not is
    # judged by what it changed.
    app.settle_show_look(layer, data, previous_show_look)
    _log_layer_edit(layer, logged_before)

    if edited:
        app.current_project['is_pristine'] = False
    # A mirror's data map is its source's (port_assignment.copy_mirror_maps):
    # a save of the source is copied onto its mirror here, and a save of the
    # mirror itself (a page's older copy of it) keeps the source's map. The
    # other screen's change goes to every page after this one's echo.
    mirrors = [m for m in port_assignment.copy_mirror_maps(
        app.current_project, only=[layer_id]) if m is not layer]
    if mirrors:
        log_event('mirror_maps_copied', {'at': 'update_layer', 'source': layer_id,
                                         'mirrors': [m.get('id') for m in mirrors]})
    _emit_layer_echo(layer)
    for mirror in mirrors:
        socketio.emit('layer_updated', mirror)
    return jsonify(layer)

# Two pages answering the start page at the same moment (owner,
# 2026-11-17: "refuse the second only if exact same timing"). The page that
# answers takes the stand-in screen out first (app-presets.js
# _dropStartupScreen, `startup=1`), and only one take can find it: the check
# and the delete run under one lock, so the second take finds the project
# moved on (the stand-in gone, a screen picked, a show opened) and is
# refused with a 409 that says so (`startupTaken`). That page drops its pick
# and shows the project the first answer made; nothing of it is written.
_startup_take_lock = threading.Lock()


def _startup_screen_stands(layer_id):
    project = app.current_project
    layers = project.get('layers') or []
    return (project.get('is_pristine') is True and len(layers) == 1
            and isinstance(layers[0], dict) and layers[0].get('id') == layer_id
            and (layers[0].get('type') or 'screen') == 'screen')


@layers_bp.route('/api/layer/<int:layer_id>', methods=['DELETE'])
def delete_layer(layer_id):
    if str(request.args.get('startup', '')).lower() not in ('1', 'true', 'yes'):
        return _delete_layer(layer_id)
    with _startup_take_lock:
        if not _startup_screen_stands(layer_id):
            layers = app.current_project.get('layers') or []
            log_event('startup_screen_take_refused', {
                'id': layer_id, 'layers': len(layers),
                'pristine': app.current_project.get('is_pristine') is True})
            return jsonify({'error': 'The project was just started on another device.',
                            'startupTaken': True}), 409
        return _delete_layer(layer_id)


def _delete_layer(layer_id):
    deleted_name = None
    for l in app.current_project['layers']:
        if l['id'] == layer_id:
            deleted_name = l.get('name', '?')
            break
    from routes_port_assignment import forget_unused_snakes, snakes_before
    pins_before = port_assignment.pins_of(app.current_project)
    snakes = snakes_before()
    app.current_project['layers'] = [l for l in app.current_project['layers'] if l['id'] != layer_id]
    # v0.11.0: deleting a member is a group-integrity event - the group would
    # otherwise keep listing a layer that is gone, and a two-member group would
    # be left as a group of one. restore_project repairs this too, but only on
    # the next undo/file load; do it now so the response is already consistent.
    # The same pass drops the deleted screen's data port pins
    # (port_assignment.prune_orphan_pins), so the response carries none.
    app._enforce_group_integrity(app.current_project)
    # The IDM Locator's stored highlight goes with its screen.
    app.normalize_idm_highlight(app.current_project)
    # ...and a breakout box powered from its circuits loses that feed.
    dropped = app.drop_box_power_off_gone_screens(app.current_project)
    if dropped:
        log_event('box_power_dropped', {'why': 'screen deleted', 'layerId': layer_id, 'boxIds': dropped})
    # ...and the sockets those pins held forget their port cables, exactly
    # as a released port does (owner, 2026-10-17): a socket another screen
    # still claims keeps its cable. A snake left with no port in use goes
    # too (owner, 2026-12-23). The response carries the tree, so the
    # client's snapshot - and its undo - holds both sides.
    released = port_assignment.forget_released_port_cables(
        app.current_project, pins_before)
    if released:
        log_event('port_cables_forgotten', {
            'at': 'delete_layer', 'layerId': layer_id,
            'sockets': [f'{c}:{n}' for c, n in sorted(released)]})
    forget_unused_snakes(snakes)
    # `keep_pristine`: the start page's X and the startup picker's Cancel
    # take the launch's untouched startup screen out (app-presets.js
    # _dropStartupScreen). The project left behind is still the one the
    # launch made, so it stays pristine while it is empty; the next page
    # load puts a startup screen back (app.index), which a launch opens
    # like any launch and a reload of the same tab takes out again
    # (app-start-page.js resumeOrLaunch). Any
    # other delete, or one that leaves a screen standing, clears the flag.
    # A request marker, never stored.
    keep_pristine = (str(request.args.get('keep_pristine', '')).lower() in ('1', 'true', 'yes')
                     and app.current_project.get('is_pristine') is True
                     and not app.current_project['layers'])
    app.current_project['is_pristine'] = keep_pristine
    log_event('delete_layer', {'id': layer_id, 'name': deleted_name, 'remaining_layers': len(app.current_project['layers'])})
    socketio.emit('layer_deleted', {'id': layer_id})
    _other_pages_follow()
    return jsonify(app.current_project)


def _detach_from_cross_canvas_group(layer, target_canvas_id):
    """Take ``layer`` out of its group if the group would then span canvases.

    Only when it WOULD span: move the last member across and the group arrives
    intact, which is the case where the wall really did move as a whole.
    _enforce_group_integrity (run by the caller) dissolves whatever is left of
    a group reduced to one member.
    """
    group = _group_containing(layer.get('id'))
    if group is None:
        return
    by_id = {l.get('id'): l for l in app.current_project.get('layers') or []
             if isinstance(l, dict)}
    others = [by_id.get(i) for i in group.get('layer_ids') or []
              if i != layer.get('id')]
    if all(o is not None and o.get('canvas_id') == target_canvas_id
           for o in others):
        return  # the whole wall lives on the target canvas
    group['layer_ids'] = [i for i in group['layer_ids'] if i != layer.get('id')]
    layer['group_id'] = None


def _regroup_rehomed_layers(rehomed):
    """Settle group membership after delete_canvas moved ``rehomed`` house.

    Evaluated per GROUP, against every member's post-move canvas at once.
    Running _detach_from_cross_canvas_group per re-homed layer, in layer
    order, read the OTHER members' current state: an earlier member saw a
    later member still on the old canvas (it had not been re-homed yet) or
    already deleted with the canvas (no layer at all) and dropped out, so a
    wall that moved together lost its grouping depending on layer order.

    Rule: ids naming a deleted layer are pruned first (they are on no
    canvas, and must not count as "elsewhere"); the surviving members are
    partitioned by canvas_id; the largest partition stays the group and
    every other member is detached. A tie keeps the partition holding the
    earliest member in layer_ids. A group whose largest partition is one
    member is left for _enforce_group_integrity (run by the caller) to
    dissolve, the same as a group reduced to one member by any other route.
    """
    if not rehomed:
        return
    by_id = {l.get('id'): l for l in app.current_project.get('layers') or []
             if isinstance(l, dict) and app._is_hashable(l.get('id'))}
    # Same guard as by_id: a re-homed layer whose id is a dict or list can
    # never match a group's layer_ids entry, so it is left out of the set
    # rather than raising TypeError (a 500 on DELETE /api/canvas).
    moved_ids = {l.get('id') for l in rehomed
                 if isinstance(l, dict) and app._is_hashable(l.get('id'))}
    for group in app.current_project.get('groups') or []:
        if not isinstance(group, dict) or not isinstance(group.get('layer_ids'), list):
            continue
        # Deduped in first-seen order: a hand-edited [a, a, b, c] would count
        # a twice and hand its canvas a partition size it has not got.
        ids = []
        for i in group['layer_ids']:
            if app._is_hashable(i) and i in by_id and i not in ids:
                ids.append(i)
        group['layer_ids'] = ids
        if not any(i in moved_ids for i in ids):
            continue
        partitions = {}
        order = []
        for i in ids:
            cid = by_id[i].get('canvas_id')
            if cid not in partitions:
                partitions[cid] = []
                order.append(cid)
            partitions[cid].append(i)
        # max() returns the first maximal entry in iteration order, and
        # `order` lists canvases by their earliest member - that is the tie.
        keep = set(partitions[max(order, key=lambda cid: len(partitions[cid]))])
        for i in ids:
            if i not in keep:
                by_id[i]['group_id'] = None
        group['layer_ids'] = [i for i in ids if i in keep]


@layers_bp.route('/api/layer/<int:layer_id>/canvas', methods=['PUT'])
def move_layer_to_canvas(layer_id):
    """Move or duplicate a layer onto a different canvas.

    Body: ``{canvas_id: "...", mode: "move" | "duplicate"}``.

    The layer KEEPS its position. Both branches used to slam offset_x/y and
    showOffsetX/Y to 0,0 (design Section 5.7), so a screen sitting where it
    belonged on one canvas jumped to the top-left corner the moment it moved,
    and had to be dragged back by eye. Canvases share a coordinate space, so
    the same x/y means the same place.

    The panel rebuild below still runs - _build_panels reads the layer's
    offset, so it re-anchors panels to wherever the layer actually is rather
    than to the origin.
    """
    data = request.json or {}
    target_id = data.get('canvas_id')
    mode = data.get('mode', 'move')
    if not _find_canvas(target_id):
        return jsonify({'error': 'Target canvas not found'}), 404
    layer = next((l for l in app.current_project['layers'] if l.get('id') == layer_id), None)
    if not layer:
        return jsonify({'error': 'Layer not found'}), 404
    if mode == 'duplicate':
        clone = json.loads(json.dumps(layer))
        clone['id'] = app.next_layer_id
        app.next_layer_id += 1
        clone['canvas_id'] = target_id
        # v0.11.0: the clone is a deep copy, so it would otherwise carry the
        # source's group_id while the group's layer_ids knows nothing about
        # it. Duplicating a screen makes a new screen, not a new group member.
        clone['group_id'] = None
        # Position is carried over deliberately - see the docstring. The
        # rebuild keeps panel x/y consistent with that position and preserves
        # per-panel hidden / blank / halfTile state.
        _rebuild_layer_geometry_from_panel_states(clone)
        # A deep copy carries whatever the source held; the clone is a
        # screen and keeps a breakout its voltage allows (2026-09-22) and
        # none of the source's feeds (2026-09-23; app.strip_copied_feeds).
        app.normalize_power_breakout(clone)
        app.strip_copied_feeds(clone)
        # ... and no IDM marks: a copy is another physical wall.
        app.strip_copied_idm_marks(clone)
        app.current_project['layers'].append(clone)
        log_event('layer_duplicate_to_canvas', {
            'src_layer_id': layer_id, 'new_layer_id': clone['id'],
            'target_canvas_id': target_id,
        })
    else:
        layer['canvas_id'] = target_id
        # Same as the duplicate branch: keep the position, rebuild the panels
        # against it.
        _rebuild_layer_geometry_from_panel_states(layer)
        # v0.11.0: a group is one physical wall driven by one canvas. Moving
        # a member to a different canvas takes it out of that wall - the route
        # used to leave membership alone, which is how a group ended up
        # spanning two canvases, with wiring pointing at a peer 5000 px away in
        # another workspace that the client then refused to draw.
        _detach_from_cross_canvas_group(layer, target_id)
        log_event('layer_move_to_canvas', {
            'layer_id': layer_id, 'target_canvas_id': target_id,
        })
    # v0.11.0: both branches are group-integrity events. The duplicate branch
    # clears the clone's group_id but the clone is a deep copy, so its wiring
    # still names the source's group peers - the response handed the client a
    # loose screen whose ports pointed into a group it is not in, and only the
    # NEXT undo cleaned it up.
    app._enforce_group_integrity(app.current_project)
    app.current_project['is_pristine'] = False
    import routes_project
    routes_project.emit_project_edited()
    return jsonify(app.current_project)


@layers_bp.route('/api/layer/<int:layer_id>/show_canvas', methods=['PUT'])
def move_layer_to_show_canvas(layer_id):
    """v0.8.5: Reassign a layer's *Show Look* canvas without touching its
    Pixel Map / Cabinet ID canvas membership or its panel geometry.

    Body: ``{show_canvas_id: "..." | null}``. ``null`` clears the override
    so Show Look falls back to mirroring ``canvas_id``. Does NOT mutate
    ``canvas_id``, ``offset_x/y``, ``panels``, or ``showOffsetX/Y`` (the
    drag has already updated showOffsetX/Y in-place via the regular PUT
    path; this endpoint only stamps the new show-canvas membership).
    """
    data = request.json or {}
    target_id = data.get('show_canvas_id')  # may be None
    if target_id is not None and not _find_canvas(target_id):
        return jsonify({'error': 'Target canvas not found'}), 404
    layer = next((l for l in app.current_project['layers'] if l.get('id') == layer_id), None)
    if not layer:
        return jsonify({'error': 'Layer not found'}), 404
    layer['show_canvas_id'] = target_id
    # Put on another Show Look canvas: its Show Look is set on its own.
    if target_id is not None and target_id != layer.get('canvas_id'):
        layer['showLookMoved'] = True
    log_event('layer_move_to_show_canvas', {
        'layer_id': layer_id, 'target_show_canvas_id': target_id,
    })
    app.current_project['is_pristine'] = False
    import routes_project
    routes_project.emit_project_edited()
    return jsonify(app.current_project)


@layers_bp.route('/api/layer/<int:layer_id>/panel/<int:panel_id>/toggle', methods=['POST'])
def toggle_panel_blank(layer_id, panel_id):
    layer = next((l for l in app.current_project['layers'] if l['id'] == layer_id), None)
    if not layer:
        return jsonify({'error': 'Layer not found'}), 404
    
    panel = next((p for p in layer['panels'] if p['id'] == panel_id), None)
    if not panel:
        return jsonify({'error': 'Panel not found'}), 404
    
    panel['blank'] = not panel['blank']
    log_event('toggle_panel_blank', {'layer_id': layer_id, 'panel_id': panel_id, 'blank': panel['blank']})
    socketio.emit('panel_updated', {'layer_id': layer_id, 'panel': panel})
    # the pages follow a screen's edit by its layer_updated (as toggle_hidden)
    _emit_layer_echo(layer)
    return jsonify(panel)

@layers_bp.route('/api/layer/<int:layer_id>/panel/<int:panel_id>/toggle_hidden', methods=['POST'])
def toggle_panel_hidden(layer_id, panel_id):
    layer = next((l for l in app.current_project['layers'] if l['id'] == layer_id), None)
    if not layer:
        return jsonify({'error': 'Layer not found'}), 404
    
    panel = next((p for p in layer['panels'] if p['id'] == panel_id), None)
    if not panel:
        return jsonify({'error': 'Panel not found'}), 404
    
    hidden = not panel.get('hidden', False)
    panel['hidden'] = hidden
    # v0.10.8.1: hiding feeds _has_visible_neighbor, which anchors half-tiles,
    # so the geometry has to be re-derived here too. Without it the server's
    # own state keeps the old anchoring and restore_project re-anchors it on
    # the next unrelated undo/redo/file load - the panel jumps half a cabinet
    # long after the edit that caused it.
    _rebuild_layer_geometry_from_panel_states(layer)
    # A blanked cabinet has no modules to mark; a half cabinet keeps only
    # the modules inside it (app.sanitize_idm).
    app.normalize_idm_layer(layer)
    log_event('toggle_panel_hidden', {'layer_id': layer_id, 'panel_id': panel_id, 'hidden': hidden})
    # The rebuild regenerates the panels array, so `panel` is now stale. Send
    # the rebuilt layer instead, matching the half-tile routes below.
    _emit_layer_echo(layer)
    return jsonify(layer)

@layers_bp.route('/api/layer/<int:layer_id>/panels/set_hidden', methods=['POST'])
def set_panels_hidden(layer_id):
    """Bulk set hidden state for multiple panels."""
    layer = next((l for l in app.current_project['layers'] if l['id'] == layer_id), None)
    if not layer:
        return jsonify({'error': 'Layer not found'}), 404

    data = request.json or {}
    panel_states = data.get('panels', [])

    updated = []
    for ps in panel_states:
        panel = next((p for p in layer['panels'] if p['id'] == ps.get('id')), None)
        if panel:
            panel['hidden'] = ps.get('hidden', False)
            updated.append(panel)

    # v0.10.8.1: same as the single toggle - hidden state feeds half-tile
    # anchoring, so re-derive the geometry before anyone sees the layer.
    _rebuild_layer_geometry_from_panel_states(layer)
    # A blanked cabinet has no modules to mark; a half cabinet keeps only
    # the modules inside it (app.sanitize_idm).
    app.normalize_idm_layer(layer)
    log_event('bulk_set_panels_hidden', {'layer_id': layer_id, 'count': len(updated)})
    _emit_layer_echo(layer)
    # Return the rebuilt layer so the client can merge it before snapshotting,
    # the same contract as set_panels_half_tile below.
    return jsonify({'updated': len(updated), 'layer': layer})


@layers_bp.route('/api/layer/<int:layer_id>/panel/<int:panel_id>/set_half_tile', methods=['POST'])
def set_panel_half_tile(layer_id, panel_id):
    """Set a single panel's halfTile value ('none' | 'width' | 'height')."""
    layer = next((l for l in app.current_project['layers'] if l['id'] == layer_id), None)
    if not layer:
        return jsonify({'error': 'Layer not found'}), 404

    panel = next((p for p in layer['panels'] if p['id'] == panel_id), None)
    if not panel:
        return jsonify({'error': 'Panel not found'}), 404

    data = request.json or {}
    value = data.get('halfTile', 'none')
    if value not in ('none', 'width', 'height'):
        value = 'none'
    panel['halfTile'] = value

    _rebuild_layer_geometry_from_panel_states(layer)
    # A blanked cabinet has no modules to mark; a half cabinet keeps only
    # the modules inside it (app.sanitize_idm).
    app.normalize_idm_layer(layer)
    log_event('set_panel_half_tile', {'layer_id': layer_id, 'panel_id': panel_id, 'halfTile': value})
    _emit_layer_echo(layer)
    return jsonify(layer)


@layers_bp.route('/api/layer/<int:layer_id>/panels/set_half_tile', methods=['POST'])
def set_panels_half_tile(layer_id):
    """Bulk set halfTile state for multiple panels.

    Body: { panels: [{ id, halfTile: 'none' | 'width' | 'height' }, ...] }
    """
    layer = next((l for l in app.current_project['layers'] if l['id'] == layer_id), None)
    if not layer:
        return jsonify({'error': 'Layer not found'}), 404

    data = request.json or {}
    panel_states = data.get('panels', [])

    updated = 0
    for ps in panel_states:
        panel = next((p for p in layer['panels'] if p['id'] == ps.get('id')), None)
        if not panel:
            continue
        value = ps.get('halfTile', 'none')
        if value not in ('none', 'width', 'height'):
            value = 'none'
        panel['halfTile'] = value
        updated += 1

    _rebuild_layer_geometry_from_panel_states(layer)
    # A blanked cabinet has no modules to mark; a half cabinet keeps only
    # the modules inside it (app.sanitize_idm).
    app.normalize_idm_layer(layer)
    log_event('bulk_set_panels_half_tile', {'layer_id': layer_id, 'count': updated})
    _emit_layer_echo(layer)
    # v0.10.8: return the rebuilt layer alongside the count. The rebuild
    # above resizes every panel, so a client that only gets `updated` holds
    # new halfTile flags on stale geometry until the socket event lands -
    # long enough for an undo snapshot to capture the mismatch.
    return jsonify({'updated': updated, 'layer': layer})

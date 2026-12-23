"""
Port assignment routes: which sending-card port each screen's ports sit on.

Thin controllers over port_assignment, which owns every rule about allocation
order, clashes and overflow. The same reasoning as routes_processors: every
response carries the RESOLVED assignment back, so the port numbers a user reads
are the ones the server derived rather than a second implementation in the
browser that agrees today and disagrees on the wall that matters.

The one thing worth knowing before reading this file is why the client sends
its screens on every request instead of the server reading them off the
project. How many ports a screen needs is not a property of the screen - it
falls out of the cabinet grid, the flow pattern, any custom path the user drew,
and ports that cross into a group peer - and that math lives in
getLayerPortsRequired on the client. Sending the answer keeps ONE implemen-
tation of it. It also means nothing derived is ever stored: the project holds
pins (and the retired-auto stamp), and everything else is worked out fresh.

The screen's processing platform rides in the same payload, because the
platform wall (port_assignment's "Who may drive whom") needs it on every
resolve and every edit - a Legacy screen may not land on COEX gear, and the
refusal has to know what the screen is programmed to say so.

Auto-numbering is retired (user ruling, 2026-09-03). The one place it still
touches these routes is the migration: a project saved before the ruling
reaches its first request here without the `autoRetired` mark, and because
the screens' port counts arrive with that request, THIS is where its
auto-drawn ports get frozen into pins (port_assignment.retire_auto) - the
project funnel could only stamp the hardware-less cases. Every route runs
the freeze first, so a legacy project's first edit and first read agree.
"""
import itertools
import uuid

from flask import Blueprint, g, request, jsonify

import app
import box_order
import log_diff
import port_assignment as assignment
import processor_catalog as catalog
from app import log_event, socketio

port_assignment_bp = Blueprint('port_assignment', __name__)


# The log's one line for each placement: what landed where, then why
# (the solver's `reasons`, port_assignment._say). 2026-11-19.
def _why(d):
    reasons = d.get('reasons') or []
    return f' ({"; ".join(str(r) for r in reasons[:6])})' if reasons else ''


def _m_overflow(d):
    return (f"Screen #{d.get('layer')} dropped on card {d.get('card')}: "
            f"{d.get('ports')} ports placed{_why(d)}")


def _m_place(d):
    return (f"Screen #{d.get('layer')} port {int(d.get('index') or 0) + 1} placed on "
            f"card {d.get('card')} port {d.get('port')}{_why(d)}")


def _m_pin(d):
    return (f"Screen #{d.get('layer')} port {int(d.get('index') or 0) + 1} pinned to "
            f"card {d.get('card')} port {d.get('port')}{_why(d)}")


def _m_move_block(d):
    to = d.get('to') or {}
    return (f"Screen #{d.get('layer')} moved as a block to card {to.get('cardId')} "
            f"from port {to.get('startPort')}{_why(d)}")


def _m_reasons(d):
    screens = d.get('screens') or []
    shown = screens[:6]
    text = '; '.join(f"{s.get('name') or s.get('id')}: {', '.join(s.get('reasons') or [])}"
                     for s in shown)
    if len(screens) > len(shown):
        text += f'; {len(screens) - len(shown)} more screens'
    return f'Ports: {text}'


def _m_snakes_forgotten(d):
    return f"Snakes cleared with their ports: {', '.join(d.get('snakes') or [])}"


def _m_refused(d):
    return f"Port placement refused ({d.get('route')}): {log_diff.short(d.get('why'), 240)}"


for _event, _fmt in (('port_assignment_overflow', _m_overflow),
                     ('port_assignment_place', _m_place),
                     ('port_assignment_pin', _m_pin),
                     ('port_assignment_move_block', _m_move_block),
                     ('port_assignment_reasons', _m_reasons),
                     ('snakes_forgotten', _m_snakes_forgotten),
                     ('port_assignment_refused', _m_refused)):
    log_diff.register(_event, _fmt)

# THE ORDER OF THE ASSIGNMENT'S ANSWERS. Every reply that carries a
# resolution takes the next number BEFORE it reads the stored pins, so a
# reply with a higher number was read from pins at least as new. The page
# keeps the newest it has applied and drops an older answer that arrives
# after it (app-port-assignment _assignmentRequest). A card's Release Ports
# was a chain of unpins (one request since 2026-11-16, _unpin_many, but a
# read can still cross an edit the same way), and a released socket that
# had a port cable
# re-reads the processor tree, which re-resolves the assignment while the
# chain's next unpin is already on its way: a resolve read before that
# unpin and answered after the chain's last reply put the released ports
# back on the not all attached list (owner, 2026-11-04). `boot` changes
# with the server, so a restarted server's numbers starting over are not
# taken for stale ones. itertools.count's next() is one atomic step, so two
# request threads never take the same number (app.processor_state_stamp,
# the processor tree's twin).
_STAMP_BOOT = uuid.uuid4().hex[:12]
_stamps = itertools.count(1)


def _retire():
    """The one-time freeze, run at the head of every route here (see the
    module docstring). Returns True when it changed the project, so the
    resolve read can tell the client its state moved."""
    if assignment.retire_auto(app.current_project, _screens()):
        log_event('port_assignment_auto_retired', {'at': request.path})
        return True
    return False


def _state():
    # Reading must not create the key: a read is a read, and the state a
    # project carries is the funnel's business (every project is born with
    # it, and a legacy file gets it from retire_auto).
    return app.current_project.get(assignment.STATE_KEY) or assignment.new_state()


def _working():
    """A copy to edit, so a refused edit leaves no trace.

    Editing the stored dict in place and then returning 409 would write a
    half-made edit onto the project - a refused placement must leave the
    state exactly as it found it. The copy is only written back once the
    edit actually succeeded. The copy carries the retired-auto stamp
    whatever the stored shape was; by the time an edit runs, _retire has
    already put it there.
    """
    stored = app.current_project.get(assignment.STATE_KEY)
    if not isinstance(stored, dict):
        return assignment.new_state()
    state = assignment.new_state()
    state['pins'] = [dict(p) for p in (stored.get('pins') or [])
                     if isinstance(p, dict)]
    return state


def _store(state):
    # A socket the edit lets go of - a released port, a pin moved to
    # another socket, the return a released main carried - forgets the
    # port cable typed on it (owner, 2026-10-17: the lengths go with the
    # feed they belong to). Its snake is not touched here, where a move and
    # a release look alike (forget_unused_snakes).
    before = (app.current_project.get(assignment.STATE_KEY) or {}).get('pins')
    released = assignment.released_sockets(_processors(), before,
                                           state.get('pins'))
    if released and catalog.forget_port_cables(_processors(), released):
        g.port_cables_forgotten = True
        log_event('port_cables_forgotten', {
            'sockets': [f'{c}:{n}' for c, n in sorted(released)]})
    # A source unplugged from the card in Copy mode that fed its copy takes
    # the copy with it (owner, 2026-11-01): the mirror screen stops
    # mirroring (port_assignment.mirrors_unplugged).
    for layer in assignment.mirrors_unplugged(app.current_project,
                                              _processors(), before,
                                              state.get('pins')):
        clear_mirror(layer, 'source_unplugged')
    app.current_project[assignment.STATE_KEY] = state
    return state


def snakes_before(screens=None):
    """What the show's snakes are on, read before a Clear, a delete or a
    removal, for forget_unused_snakes; None where the show has none.
    `screens` is the page's list where the body holds it under another name
    than `screens`."""
    project = app.current_project
    sockets = catalog.snake_sockets(project)
    if not sockets:
        return None
    return {'sockets': sockets,
            'names': {s.get('id'): s.get('name') for s in project['snakes']},
            'screens': screens,
            'locked': {str(l.get('id')) for l in project.get('layers') or []
                       if isinstance(l, dict) and assignment.locked_by(project, l)},
            'holders': assignment.socket_holders(
                _processors(), _snake_screens(screens), _state().get('pins'))}


def _snake_screens(sent=None):
    """The screens of the show as it is now, off the page's list, or read
    from the pins where the request sent none. An empty port counts as one
    on a screen drawn by hand only: on an automatic screen it is open for
    redrawing, and goes back to automatic when that ends."""
    if sent is None:
        body = request.get_json(silent=True)
        sent = body.get('screens') if isinstance(body, dict) else None
    if not isinstance(sent, list):
        sent = assignment.screens_of(app.current_project)
    layers = {str(l.get('id')): l for l in app.current_project.get('layers') or []
              if isinstance(l, dict)}
    out = []
    for scr in sent:
        layer = isinstance(scr, dict) and layers.get(str(scr.get('layerId', scr.get('id'))))
        if layer:
            out.append(scr if layer.get('flowPattern') == 'custom'
                       else {k: v for k, v in scr.items() if k != 'emptyPorts'})
    return _screens(out)


def forget_unused_snakes(begun, named=()):
    """After the ports came off: every snake one of them was in goes, name
    and length with it, once none of its ports is in use (owner, 2026-12-23:
    "snake goes away when clear screen or ports or delete screen or
    hardware"). Runs before the reply is built, so it is one answer and one
    undo step. `begun` is snakes_before's; `named` holds sockets the edit was
    about that carried nothing.

    A port with no cabinet on it is not in use (assignment.drawn_pins). What
    a locked screen was on stays: a locked copy screen loses its sockets
    when its source is cleared, and the snake on them is its own. Moving a
    port and converting hardware never come here. True when one went."""
    if not begun:
        return False
    project = app.current_project
    screens = _snake_screens(begun['screens'])
    pins = _state().get('pins')
    locked = begun['locked'] & {str(l.get('id')) for l in project.get('layers') or []
                                if isinstance(l, dict)}
    held = set(assignment.socket_holders(_processors(), screens, pins))
    drawn = assignment.drawn_pins(screens, pins, keep=locked)
    in_use = set(assignment.socket_holders(_processors(), screens, drawn)) | {
        at for at, layers in begun['holders'].items() if layers & locked}
    catalog.forget_cleared_snakes(
        project, (set(begun['holders']) - held) | set(named), in_use, begun['sockets'])
    left = {s.get('id') for s in catalog.show_snakes(project)}
    gone = [i for i in begun['sockets'] if i not in left]
    if not gone:
        return False
    g.snakes_forgotten = True
    log_event('snakes_forgotten', {
        'snakes': [begun['names'][i] or i for i in gone], 'ids': gone,
        'at': request.path})
    return True


def _clear_begin():
    """What a Clear holds before its ports come off, for _clear_snakes, or
    None where the request is no Clear.

    `clear: true` in the body is what makes it one: the Data tab's Clear
    items, a chip dragged back to the tray and the panel's release buttons
    send it, and nothing that moves or renumbers a port does. `sockets`,
    [{cardId, ports: [...]}], names the sockets of the port, box or card
    being cleared, so a snake left there with nothing on its ports goes
    too."""
    data = request.json or {}
    if data.get('clear') is not True:
        return None
    named = set()
    for entry in data.get('sockets') or []:
        named.update((str(entry['cardId']), int(n)) for n in entry['ports'])
    return snakes_before(), named


def _clear_snakes(begun):
    """forget_unused_snakes for a Clear begun with _clear_begin."""
    return bool(begun) and forget_unused_snakes(*begun)


def clear_mirror(layer, why):
    """Let one mirror screen go: its dataMirrorOf comes off the layer, and
    the reply names it (`mirrorsCleared`) so the client drops it from its
    own copy of the layer before the history snapshot."""
    src = layer.pop('dataMirrorOf', None)
    cleared = g.get('mirrors_cleared') or []
    cleared.append(layer.get('id'))
    g.mirrors_cleared = cleared
    log_event('mirror_screen_unplugged', {'id': layer.get('id'),
                                          'mirrorOf': src, 'why': why})


def _processors():
    return app.current_project.get('processors') or []


def _screens(sent=None):
    """The screens the client sent (or `sent`), each carrying the screen it mirrors
    (mirror a screen, 2026-10-30): the payload's `mirrorOf` where it sent
    one, else the layer's stored dataMirrorOf - the project is where the
    setting lives, so a payload that leaves it out still resolves the
    mirror the way the drawing shows it."""
    screens = sent if sent is not None \
        else (request.json or {}).get('screens') or []
    layers = {str(l.get('id')): l
              for l in app.current_project.get('layers') or []
              if isinstance(l, dict)}
    canvas_names = {c.get('id'): (c.get('name') or '').strip()
                    for c in app.current_project.get('canvases') or []
                    if isinstance(c, dict)}
    stored = {k: l.get('dataMirrorOf') for k, l in layers.items()
              if l.get('dataMirrorOf') not in (None, '')}
    # A mirror this very request let go of (clear_mirror) is no mirror,
    # whatever the payload - sent before the request - still says.
    cleared = {str(i) for i in (g.get('mirrors_cleared') or [])}
    # The shape each mirrored or mirroring screen has on the client (its
    # `mirrorShape`): checked in place of the stored layer's, which a
    # resize's layer PUT may not have reached yet.
    shapes = {str(scr.get('layerId', scr.get('id'))):
              assignment.clean_mirror_shape(scr.get('mirrorShape'))
              for scr in screens if isinstance(scr, dict)}
    out = []
    for scr in screens:
        if not isinstance(scr, dict):
            out.append(scr)
            continue
        key = str(scr.get('layerId', scr.get('id')))
        # The canvas the screen sits on, by name, where the client sent
        # none: a canvas refusal names it (port_assignment.canvas_spans).
        if not isinstance(scr.get('canvas'), str) and key in layers:
            name = canvas_names.get(layers[key].get('canvas_id'))
            if name:
                scr = dict(scr, canvas=name)
        if key in cleared:
            scr = {k: v for k, v in scr.items() if k != 'mirrorOf'}
        elif 'mirrorOf' not in scr and key in stored:
            scr = dict(scr, mirrorOf=stored[key])
        src = scr.get('mirrorOf')
        # A mirror whose two screens no longer match (one resized after
        # the mirror was set) is flagged, never followed.
        if src not in (None, '') and str(src) in layers and key in layers:
            why = assignment.mirror_mismatch(
                layers[str(src)], layers[key],
                (shapes.get(str(src)), shapes.get(key)))
            if why:
                scr = dict(scr, mirrorMismatch=why)
        out.append(scr)
    return out


def _refused(why, layer=None, card=None, status=409, **body):
    """A refused edit's answer, and the log line that says why (2026-11-19
    logging audit, phase 3: a refusal the page shows as a toast was in the
    log only as the toast's text, with no screen or card)."""
    details = {'route': request.path.rsplit('/', 1)[-1], 'why': why}
    if layer is not None:
        details['layer'] = layer
    if card:
        details['card'] = card
    log_event('port_assignment_refused', details, level='warn', area='data')
    return jsonify(dict({'error': why}, **body)), status


# What each screen's ports read like the last time a resolution was made,
# per project: a screen's line is logged when it changes, never on every
# resolve (the page resolves on most edits).
_last_reasons = {'project': None, 'by_layer': {}}


def _log_reason_changes(resolution):
    """One line naming the screens whose port state changed since the last
    resolution, each with why (port_assignment.resolution_reasons). A
    screen missing from this request (a caller that sent a partial list)
    keeps its last line."""
    try:
        project = id(app.current_project)
        if _last_reasons['project'] != project:
            _last_reasons['project'] = project
            _last_reasons['by_layer'] = {}
        seen = _last_reasons['by_layer']
        names = {str(s['layerId']): s.get('name') or str(s['layerId'])
                 for s in resolution.get('screens') or []}
        changed = []
        for layer_id, lines in assignment.resolution_reasons(resolution).items():
            if seen.get(layer_id) == lines:
                continue
            seen[layer_id] = lines
            changed.append({'id': layer_id, 'name': names.get(layer_id),
                            'reasons': lines})
        if not changed:
            return
        log_event('port_assignment_reasons', {'screens': changed[:20]},
                  area='data', fold=False)
    except Exception:
        pass


def _mirror_refused(layer_id):
    """The 409 for placing a mirror screen's ports on their own
    (port_assignment.mirror_refusal), else None."""
    why = assignment.mirror_refusal(_screens(), layer_id, _processors(),
                                    _state())
    if why:
        return _refused(why, layer=layer_id, mirror=True)
    return None


def _payload():
    # The number is taken first and the pins read after it, never the other
    # way round (see _stamps): a reply never pairs a newer number with pins
    # read before it.
    stamp = {'boot': _STAMP_BOOT, 'n': next(_stamps)}
    state = _state()
    resolution = assignment.resolve(_processors(), _screens(), state)
    _log_reason_changes(resolution)
    return {
        'state': state,
        'resolution': resolution,
        'assignmentStamp': stamp,
    }


def _link_refused(state):
    """The 409 for an edit that would push a box past its link cap (a box
    behind a QD-S - port_assignment.link_cap_refusal) or a processor past
    its canvas (port_assignment.canvas_refusal), else None. Checked
    on the working copy BEFORE it is stored, so a refused edit leaves the
    project exactly as it found it."""
    found = assignment.link_cap_check(_processors(), _screens(), _state(),
                                      _screens(), state)
    if found:
        # A published processor limit (a HELIOS link or its total)
        # also gets the red toast (`toast`), the way the canvas does.
        return _refused(found['error'], linkCap=True,
                        toast=found['toast'])
    # THE CANVAS (owner, 2026-10-07): a mapping that would take a Brompton
    # processor's screens past the canvas it publishes is refused the same
    # way, on the same working copy - port_assignment.canvas_refusal.
    why = assignment.canvas_refusal(_processors(), _screens(), _state(),
                                    _screens(), state)
    if why:
        return _refused(why, canvas=True)
    # CARDS THAT CANNOT LOAD ONE SCREEN TOGETHER (NovaStar's H cards -
    # port_assignment.mix_refusal): refused, never warned.
    why = assignment.mix_refusal(_processors(), _state(), _processors(),
                                 state, _screens())
    if why:
        return _refused(why, cardMix=True)
    return None


def _saved(state, status=200, extra=None):
    """Every mutating route answers with the whole resolved assignment. A
    caller that only got back what it sent could not tell a stored edit from a
    dropped one, which is the failure mode this codebase's allow-lists keep
    producing.

    `state` is what the route just stored. The reply reads the stored pins
    again after taking its number (_payload), so an edit another request
    stored in between is in it and the number tells the page the truth."""
    app.current_project['is_pristine'] = False
    import routes_project
    routes_project.emit_project_edited()
    body = _payload()
    if g.get('port_cables_forgotten') or g.get('snakes_forgotten'):
        # The tree changed with the pins (a released socket's cable went, or
        # a cleared port's snake), so it rides the reply the way the
        # processor routes send it: the client folds it in before its
        # snapshot, and undo holds both.
        body.update({
            'stateStamp': app.processor_state_stamp(),
            'processors': _processors(),
            'resolved': box_order.resolved_tree(_processors()),
            'next_processor_seq':
                app.current_project.get('next_processor_seq'),
            'dataCableConnectors': catalog.data_cable_connectors(),
            'snakes': catalog.resolved_show_snakes(app.current_project),
            'fiberCables': catalog.resolved_fiber_cables(app.current_project),
        })
    if g.get('mirrors_cleared'):
        # The mirror screens this edit unplugged (clear_mirror): the
        # client drops their dataMirrorOf before its snapshot.
        body['mirrorsCleared'] = list(g.mirrors_cleared)
    if extra:
        body.update(extra)
    return jsonify(body), status


@port_assignment_bp.route('/api/port-assignments/resolve', methods=['POST'])
def resolve_assignments():
    """Read-only despite the verb. It is a POST because the screen port counts
    have to travel with it and they are a list, not a query string - and
    because a GET that quietly stamped a key onto the project is precisely the
    regression this feature is not allowed to have.

    The one write it may make is the migration (see the module docstring):
    a legacy project's first resolve is the first request that knows where
    its auto-drawn ports were, and freezing them there is the migration, not
    an edit. `migrated` in the body tells the client to take the returned
    state even though nothing was asked for - a legacy file's client-side
    copy has no state to update otherwise, and the pins have to reach it or
    the next undo snapshot would hand back a project the funnel has to
    freeze again."""
    migrated = _retire()
    body = _payload()
    if migrated:
        body['migrated'] = True
    return jsonify(body)


@port_assignment_bp.route('/api/port-assignments/link-check', methods=['POST'])
def link_check():
    """Whether a PROCESSING change may go ahead: `before` is the screens as
    they are, `screens` as they would be with the new bit depth, frame rate
    or ULL - pixels and settings both, from the client's port math. The
    pins stay as stored. 409 with the reason where a box behind a QD-S
    would be pushed past its link cap (port_assignment.link_cap_refusal) -
    the client then leaves the setting as it was - else 200. Read-only:
    nothing is stored, and the legacy freeze is not run on counts that are
    only a proposal."""
    data = request.json or {}
    found = assignment.link_cap_check(_processors(), data.get('before') or [],
                                      _state(), _screens(), _state())
    if found:
        return jsonify({'error': found['error'], 'linkCap': True,
                        'toast': found['toast']}), 409
    # Low latency lowers an SX40's canvas height and the port math moves
    # with the bit depth, so a Processing change is held to the canvas too.
    why = assignment.canvas_refusal(_processors(), data.get('before') or [],
                                    _state(), _screens(), _state())
    if why:
        return jsonify({'error': why, 'canvas': True}), 409
    return jsonify({'ok': True})


@port_assignment_bp.route('/api/port-assignments', methods=['PUT'])
def set_options():
    """410 Gone. This was the auto-numbering switch. Auto is retired (user
    ruling, 2026-09-03): nothing lands on a card unless a person put it
    there, so there is no option left to set. A client still sending one is
    an old build, and it gets told so rather than silently ignored - an
    ignored request would look like a state change that never happened."""
    return jsonify({
        'error': 'Auto-numbering is retired. Ports land only where they are '
                 'placed; there is no numbering option to set.',
    }), 410


@port_assignment_bp.route('/api/port-assignments/pin', methods=['POST'])
def pin_port():
    data = request.json or {}
    layer_id = data.get('layerId')
    card_id = data.get('cardId')
    try:
        index = int(data.get('index'))
    except (TypeError, ValueError):
        return jsonify({'error': 'index is required'}), 400
    if layer_id is None or not card_id:
        return jsonify({'error': 'layerId and cardId are required'}), 400
    # The port number is optional: "put this one on that card" is the decision,
    # and which free number it lands on is arithmetic the server already owns.
    port = data.get('port')
    if port is not None:
        try:
            port = int(port)
        except (TypeError, ValueError):
            return jsonify({'error': 'port must be a number'}), 400
        if port < 1:
            return jsonify({'error': 'Port numbers start at 1'}), 400
    if str(card_id) not in {c['cardId'] for c in
                            assignment.cards_in(_processors())}:
        return jsonify({'error': 'That card is not in this project'}), 404
    refused = _mirror_refused(layer_id)
    if refused:
        return refused
    _retire()
    state = _working()
    reasons = []
    pinned, error = assignment.pin_to_card(
        _processors(), _screens(), state, layer_id, index, card_id, port,
        reasons=reasons)
    if error:
        return _refused(error, layer=layer_id, card=card_id)
    refused = _link_refused(state)
    if refused:
        return refused
    log_event('port_assignment_pin', {'layer': layer_id, 'index': index,
                                      'card': card_id, 'port': pinned['port'],
                                      'reasons': reasons})
    return _saved(_store(state), extra={'pinned': pinned})


@port_assignment_bp.route('/api/port-assignments/place', methods=['POST'])
def place_port():
    """Put one port of one screen on the card port somebody named.

    Deliberately not /pin. A pin says "hold this port, on that card, wherever
    that turns out to be" and lands on the lowest free number; a placement
    names the socket. Naming the socket is what makes landing on somebody
    else's claim possible on purpose, and that is the one case that has to be
    read out and agreed to rather than quietly reported afterwards - so it gets
    a 409 carrying the conflict, and the same request with confirm goes
    through.

    It is also the endpoint the Processors panel posts to. Pointing at a socket
    and saying what plugs into it, and pointing at a screen's port and saying
    where it goes, are the same edit written from the two ends of one cable;
    two routes for it would be two chances to disagree.
    """
    data = request.json or {}
    layer_id = data.get('layerId')
    card_id = data.get('cardId')
    try:
        index = int(data.get('index'))
        port = int(data.get('port'))
    except (TypeError, ValueError):
        return jsonify({'error': 'index and port are required'}), 400
    if layer_id is None or not card_id:
        return jsonify({'error': 'layerId and cardId are required'}), 400
    if str(card_id) not in {c['cardId'] for c in
                            assignment.cards_in(_processors())}:
        return jsonify({'error': 'That card is not in this project'}), 404
    refused = _mirror_refused(layer_id)
    if refused:
        return refused
    _retire()
    state = _working()
    reasons = []
    placed, error, conflict = assignment.place_port(
        _processors(), _screens(), state, layer_id, index, card_id, port,
        confirm=bool(data.get('confirm')), reasons=reasons)
    if error:
        # The client may not simply retry: a conflict is a question, and the
        # answer to it is a person reading who is already there.
        if conflict:
            return _refused(error, layer=layer_id, card=card_id,
                            conflict=conflict)
        return _refused(error, layer=layer_id, card=card_id)
    refused = _link_refused(state)
    if refused:
        return refused
    log_event('port_assignment_place', {'layer': layer_id, 'index': index,
                                        'card': card_id, 'port': placed['port'],
                                        'confirmed': bool(data.get('confirm')),
                                        'reasons': reasons})
    return _saved(_store(state), extra={'moved': placed})


@port_assignment_bp.route('/api/port-assignments/unpin', methods=['POST'])
def unpin_port():
    """Release one pinned port, or a whole screen's worth when no index is
    given. The port comes off its card and stays unattached until somebody
    places it again.

    On a MIRROR screen a release is "unplug the copy" (owner, 2026-11-01:
    "Unplugging only the copy screen just removes the copy"): the screen
    stops mirroring - its dataMirrorOf comes off - and its source keeps
    every port. A mirror holds no pins, so nothing else changes.

    `pins`, a list of {layerId, index}, releases them all in ONE edit (a
    card's or a box's Clear): see _unpin_many.

    `clear: true` says this is a Clear, not the first half of a move: the
    snakes it empties go with the ports (_clear_begin, _clear_snakes)."""
    data = request.json or {}
    if not _sockets_ok(data.get('sockets')):
        return jsonify({'error': 'sockets must be a list of '
                                 '{cardId, ports}'}), 400
    if 'pins' in data:
        return _unpin_many(data.get('pins'))
    layer_id = data.get('layerId')
    if layer_id is None:
        return jsonify({'error': 'layerId is required'}), 400
    layer = next((l for l in app.current_project.get('layers') or []
                  if isinstance(l, dict) and str(l.get('id')) == str(layer_id)),
                 None)
    sent = next((s for s in (request.json or {}).get('screens') or []
                 if isinstance(s, dict)
                 and str(s.get('layerId', s.get('id'))) == str(layer_id)), None)
    if layer is not None and (layer.get('dataMirrorOf') not in (None, '')
                              or (sent and sent.get('mirrorOf')
                                  not in (None, ''))):
        begun = _clear_begin()
        clear_mirror(layer, 'copy_unplugged')
        _clear_snakes(begun)
        return _saved(_state())
    _retire()
    begun = _clear_begin()
    if not (app.current_project.get(assignment.STATE_KEY) or {}).get('pins'):
        # nothing pinned: only a snake left on the named sockets can go
        return _saved(_state()) if _clear_snakes(begun) else jsonify(_payload())
    index = data.get('index')
    state = assignment.clear_pin(_working(), layer_id,
                                 None if index is None else int(index))
    log_event('port_assignment_unpin', {'layer': layer_id, 'index': index})
    _store(state)
    _clear_snakes(begun)
    return _saved(_state())


@port_assignment_bp.route('/api/port-assignments/clear-snakes', methods=['POST'])
def clear_run_snakes():
    """The sidebar's Clear Port and Clear All erased the runs of the ports
    `pins` names ({layerId, index, cardId, port}, as they were stored). The
    ports keep their place on the card for when they are drawn again; the
    snakes that leaves with no port in use go (forget_unused_snakes)."""
    pins = (request.json or {}).get('pins')
    if not isinstance(pins, list) or not pins \
            or len(assignment._clean_pins(pins)) != len(pins):
        return jsonify({'error': 'pins must be a list of '
                                 '{layerId, index, cardId, port}'}), 400
    begun = snakes_before()
    if not begun or not forget_unused_snakes(
            begun, assignment.taken_by_pins(_processors(), pins)):
        return jsonify(_payload())
    return _saved(_state())


def _sockets_ok(sockets):
    """Is a body's `sockets` a list of {cardId, ports: [numbers]}, or not
    there at all?"""
    if sockets is None:
        return True
    return isinstance(sockets, list) and all(
        isinstance(entry, dict) and entry.get('cardId')
        and isinstance(entry.get('ports'), list)
        and all(isinstance(n, int) and not isinstance(n, bool)
                for n in entry['ports'])
        for entry in sockets)


def _unpin_many(pins):
    """Release several pins as one edit: a card's or a box's Clear (owner,
    2026-11-16: clearing a processor was slow where clearing a distro was
    instant). It used to be one request per port, each sending every
    screen, re-solving and saving the project, and the page re-drew after
    each one. Here the pins come off together, in the order given, and the
    project is solved and saved once.

    Each pin reads exactly as its own release would: a pin on a MIRROR
    screen unplugs the copy (once - after that the screen is no mirror, so
    its other pins release as plain ones, which a mirror does not hold),
    every other pin comes off its card. One _store means one look at the
    sockets let go of and the sources unplugged, against the pins as they
    were before the first release; pins only ever come OFF here, so that
    is the same set the per-port chain arrived at step by step.

    A Clear on a unit with nothing attached but a snake left on it sends no
    pins, only the unit's `sockets` (_clear_begin)."""
    data = request.json or {}
    bare = data.get('clear') is True and bool(data.get('sockets'))
    if not isinstance(pins, list) or not (pins or bare):
        return jsonify({'error': 'pins must be a list of {layerId, index}'}), 400
    wanted = []
    for pin in pins:
        if not isinstance(pin, dict) or pin.get('layerId') is None:
            return jsonify({'error': 'every pin needs a layerId'}), 400
        index = pin.get('index')
        try:
            index = None if index is None else int(index)
        except (TypeError, ValueError):
            return jsonify({'error': 'index must be a port index'}), 400
        wanted.append((str(pin.get('layerId')), index))
    layers = {str(l.get('id')): l
              for l in app.current_project.get('layers') or []
              if isinstance(l, dict)}
    sent = {str(s.get('layerId', s.get('id'))): s
            for s in (request.json or {}).get('screens') or []
            if isinstance(s, dict)}
    begun = _clear_begin()
    unplugged = set()
    released = []
    for layer_id, index in wanted:
        layer = layers.get(layer_id)
        scr = sent.get(layer_id) or {}
        if layer_id not in unplugged and layer is not None \
                and (layer.get('dataMirrorOf') not in (None, '')
                     or scr.get('mirrorOf') not in (None, '')):
            clear_mirror(layer, 'copy_unplugged')
            unplugged.add(layer_id)
            continue
        released.append((layer_id, index))
    _retire()
    if not wanted or not (app.current_project.get(assignment.STATE_KEY)
                          or {}).get('pins'):
        # no pin to take off: only the copies unplugged above, or a snake
        # left on the named sockets, changed anything
        snakes = _clear_snakes(begun)
        return _saved(_state()) if unplugged or snakes \
            else jsonify(_payload())
    state = _working()
    for layer_id, index in released:
        state = assignment.clear_pin(state, layer_id, index)
    log_event('port_assignment_unpin', {
        'pins': [[layer_id, index] for layer_id, index in released],
        'mirrors': sorted(unplugged)})
    _store(state)
    _clear_snakes(begun)
    return _saved(_state())


@port_assignment_bp.route('/api/port-assignments/merge', methods=['POST'])
def merge_ports():
    """Several ports of one screen redrawn as one (port_assignment.
    merge_pins): the removed ports' pins are released, every later pin of
    the screen follows its port to the number it closed up to. The client
    has already renumbered the screen's runs; this keeps the cards in step
    with them. Released sockets forget their port cable the way any release
    does (_store)."""
    data = request.json or {}
    layer_id = data.get('layerId')
    if layer_id is None:
        return jsonify({'error': 'layerId is required'}), 400
    try:
        removed = [int(i) for i in data.get('removed') or []]
    except (TypeError, ValueError):
        return jsonify({'error': 'removed must be port indices'}), 400
    _retire()
    state = assignment.merge_pins(_working(), layer_id, removed)
    log_event('port_assignment_merge', {'layer': layer_id, 'removed': removed})
    return _saved(_store(state))


@port_assignment_bp.route('/api/port-assignments/remap', methods=['POST'])
def remap_ports():
    """A screen's ports renumbered under their cabinets (port_assignment.
    remap_pins): each pin moves with its cabinets to the port number they
    ride now, and one whose cabinets are gone is released. `moves` is
    [[oldIndex, newIndex or null], ...], worked out by the client, which
    owns which cabinets ride which port."""
    data = request.json or {}
    layer_id = data.get('layerId')
    if layer_id is None:
        return jsonify({'error': 'layerId is required'}), 400
    moves = {}
    try:
        for pair in data.get('moves') or []:
            old, new = pair
            moves[int(old)] = None if new is None else int(new)
    except (TypeError, ValueError):
        return jsonify({'error': 'moves must be [old, new] port indices'}), 400
    _retire()
    state = assignment.remap_pins(_working(), layer_id, moves)
    log_event('port_assignment_remap', {'layer': layer_id,
                                        'moves': sorted(moves.items())})
    return _saved(_store(state))


@port_assignment_bp.route('/api/port-assignments/move-block', methods=['POST'])
def move_block():
    data = request.json or {}
    layer_id = data.get('layerId')
    if layer_id is None:
        return jsonify({'error': 'layerId is required'}), 400
    start = data.get('startPort')
    first = data.get('firstPort')
    last = data.get('lastPort')
    refused = _mirror_refused(layer_id)
    if refused:
        return refused
    _retire()
    state = _working()
    reasons = []
    moved, error = assignment.move_block(
        _processors(), _screens(), state, layer_id,
        card_id=data.get('cardId'),
        start_port=None if start is None else int(start),
        # A breakout box is a span of card ports; the dock sends the span so
        # "drop the box on a screen" lands the run on the box and nowhere else.
        first_port=None if first is None else int(first),
        last_port=None if last is None else int(last),
        reasons=reasons)
    if error:
        return _refused(error, layer=layer_id, card=data.get('cardId'))
    refused = _link_refused(state)
    if refused:
        return refused
    log_event('port_assignment_move_block', {'layer': layer_id, 'to': moved,
                                             'reasons': reasons})
    return _saved(_store(state), extra={'moved': moved})


@port_assignment_bp.route('/api/port-assignments/place-overflow', methods=['POST'])
def place_overflow():
    data = request.json or {}
    layer_id = data.get('layerId')
    card_id = data.get('cardId')
    if layer_id is None or not card_id:
        return jsonify({'error': 'layerId and cardId are required'}), 400
    first = data.get('firstPort')
    last = data.get('lastPort')
    last_index = data.get('lastIndex')
    refused = _mirror_refused(layer_id)
    if refused:
        return refused
    _retire()
    state = _working()
    reasons = []
    moved, error = assignment.place_overflow(
        _processors(), _screens(), state, layer_id, card_id,
        # Same box-span window move-block carries; see that route.
        first_port=None if first is None else int(first),
        last_port=None if last is None else int(last),
        # ...and the box itself, whose sockets need not run unbroken.
        box_id=data.get('boxId') or None,
        # The dock's drop names the screen port under the cursor (0-based):
        # the fill takes the unplaced ports up to it and no further.
        last_index=None if last_index is None else int(last_index),
        reasons=reasons)
    if error:
        return _refused(error, layer=layer_id, card=card_id)
    refused = _link_refused(state)
    if refused:
        return refused
    log_event('port_assignment_overflow', {'layer': layer_id, 'card': card_id,
                                           'ports': len(moved['moved']),
                                           'reasons': reasons})
    return _saved(_store(state), extra={'moved': moved})

"""
Processor routes: the chassis / slot / card / breakout box tree that feeds the
Signal panel. Thin controllers over processor_catalog, which owns every rule
about port counts and labels. ("CVT" in identifiers and routes is the stored
key and the API surface, kept stable so saved projects keep opening; the
GENERIC device is a breakout box - CVT is one vendor's name for theirs, the
same way XD is another's.)

The tree is project state, so it lives on current_project['processors'] and
rides the existing whole-project POST / PUT with no allow-list to fall through.
It is edited through these endpoints rather than by the client patching its own
copy and saving, for one reason: every response carries the RESOLVED tree back,
so the port counts and labels a user reads are the ones the server derived, not
a second implementation in the browser that agrees today.
"""
import copy
import functools
import math
import re
import threading

from flask import Blueprint, g, request, jsonify

import app
import box_order
import i18n
import locked_hardware
import log_diff
import model_swap
import processor_catalog as catalog
import port_assignment as assignment
from app import log_event, socketio
from routes_port_assignment import (
    clear_mirror, forget_unused_snakes, snake_screens, snakes_before)

processors_bp = Blueprint('processors', __name__)


@processors_bp.before_request
def _note_fiber_in_use():
    # The fiber cables some link names as the request comes in, so _state
    # can prune the ones the request let go of - the last link off a TAC,
    # a box deleted with its links - and leave a cable made a moment ago
    # with no link yet alone (settle_fiber).
    used = catalog.fiber_cables_in_use(app.current_project)
    if request.headers.get('X-LRD-Keep-Fiber') == '1':
        # The Fiber Plan tab's own edits (app-processors.js
        # _processorRequest): only Delete takes a fiber off the plan
        # (owner, 2026-12-21: "they need to both stay"), so one an unpatch
        # or a move leaves empty stays as it is, a Cat snake too.
        used = set()
    g.fiber_used_before = used


# The requests that may put a link on other strands of its fiber.
_MOVES_LINKS = {'processors.set_fiber_link', 'processors.update_box_fiber',
                'processors.mark_fiber_strand',
                'processors.swap_fiber_strands'}


@processors_bp.before_request
def _note_ends_in_step():
    # The Fiber Plan's outputs that sit on their links' own strands as the
    # request comes in: _state takes them along with links it moves.
    if request.endpoint in _MOVES_LINKS:
        g.fiber_ends_in_step = catalog.fiber_ends_in_step(app.current_project)


@processors_bp.before_request
def _refuse_another_show():
    # A phone names the show its change was made for (fiber-phone.js); one
    # still on its way when the computer opened another is refused.
    import routes_project
    return routes_project.other_show_refusal('fiber_phone_other_show_refused',
                                             {'path': request.path})


@processors_bp.before_request
def _watch_locked_screens():
    # A locked screen keeps what feeds it: _state refuses an edit that
    # changes that (locked_hardware).
    if request.method != 'GET':
        locked_hardware.watch()


# Two phones press at once, and the server answers requests on threads: a
# strand marked, a swap and a check each read the links and write them back,
# so one is finished before the next starts. Otherwise two links could move
# to the same spare pair, or one end's check could wipe the other's.
_fiber_turn = threading.RLock()


def fiber_one_at_a_time(route):
    @functools.wraps(route)
    def run(*args, **kwargs):
        with _fiber_turn:
            # (as the one before it left the show)
            locked_hardware.watch()
            return route(*args, **kwargs)
    return run


def _processors():
    # Reading must not create the key. A project with no processors has to
    # stay byte-for-byte what it was before this feature existed, and the
    # panel GETs on every boot - including the boots of everyone who will
    # never define one.
    return app.current_project.get('processors') or []


def _processors_mut():
    return app.current_project.setdefault('processors', [])


def _next_seq():
    seq = app.current_project.get('next_processor_seq') or 1
    app.current_project['next_processor_seq'] = seq + 1
    return seq


def _find_processor(processor_id):
    return next((p for p in _processors() if p.get('id') == processor_id), None)


def _cards_of(proc):
    for slot in proc.get('slots') or []:
        if slot.get('card'):
            yield slot, slot['card']


def _find_card(proc, card_id):
    for _slot, card in _cards_of(proc):
        if card.get('id') == card_id:
            return card
    return None


def _find_cvt(proc, cvt_id):
    for _slot, card in _cards_of(proc):
        for cvt in card.get('cvts') or []:
            if cvt.get('id') == cvt_id:
                return card, cvt
    return None, None


def _all_cards():
    for proc in _processors():
        for _slot, card in _cards_of(proc):
            yield proc, card


def _card_title(card):
    # A one-box unit's card goes by the unit's name (its one name slot,
    # 2026-09-24); a slot card by its own. card_display_name knows which.
    card_id = (card or {}).get('id')
    proc = next((p for p, c in _all_cards() if c.get('id') == card_id), None)
    return catalog.card_display_name(card, proc)


def _resolved_card(card_id):
    for rproc in catalog.resolve_all(_processors()):
        for slot in rproc.get('slots') or []:
            rcard = slot.get('card')
            if rcard and rcard['id'] == card_id:
                return rcard
    return None


def _port_numbers(card_id, cvt_id=None):
    """The sockets a card (or one of its boxes) resolves to right now -
    the range a snake or a port cable may name. Read off the resolved tree,
    never re-derived: a box's count is the trunk cap's answer, and a card's
    is its mode's."""
    rcard = _resolved_card(card_id) or {}
    if cvt_id is None:
        return [p['number'] for p in rcard.get('ports') or []]
    for box in rcard.get('cvts') or []:
        if box.get('id') == cvt_id:
            return [p['number'] for p in box.get('ports') or []]
    return []


def _take_cable_store(node, data, card_id, cvt_id=None):
    """Store a PUT's snakes / portCables on a card or box, or say why not.

    Validated, not allow-listed (the redundancy fields' rule): a socket the
    device does not have, a port in two snakes, a bad length or connector
    refuses the whole body with the reason and stores nothing.

    ``snakes`` is the LEGACY door - a snake is the show's now, formed
    through /api/snakes - kept because old undo snapshots and old clients
    still speak it, and because it says exactly what a device-scoped
    replacement means: every member THIS device has leaves the show's
    snakes, and the list given comes back in their place. The per-device
    key never survives the request; _migrate_snakes folds it in.
    """
    if 'snakes' not in data and 'portCables' not in data:
        return None
    ports = _port_numbers(card_id, cvt_id)
    why = catalog.check_cable_store(data, ports,
                                    'box' if cvt_id else 'card',
                                    unit=app.cable_unit())
    if why:
        return why
    if 'snakes' in data:
        _drop_snake_members(('cvt', cvt_id) if cvt_id else ('card', card_id))
    catalog.apply_cable_store(node, data, ports, _next_seq)
    return None


def _drop_snake_members(device):
    """Take one device's sockets out of every show snake (an emptied snake
    goes with them) - the legacy device PUT's "these are my snakes now"."""
    kind, ident = device
    out = []
    for snake in catalog.show_snakes(app.current_project):
        members = [m for m in snake.get('members') or []
                   if not (m.get('kind') == kind and m.get('id') == ident)]
        if not members:
            continue
        snake['members'] = members
        out.append(snake)
    if out:
        app.current_project['snakes'] = out
    else:
        app.current_project.pop('snakes', None)


def _migrate_snakes():
    """Fold any per-device snakes into the show's list and re-home every
    member onto the device that delivers its socket. Run at the end of every
    mutating route (in _state), so a card that just lost its slot, a box
    that just went, or a legacy PUT all leave one consistent list."""
    catalog.migrate_device_snakes(app.current_project)


def _snakes_off_removed(begun):
    """After a box, a card or a processor was removed: its ports leave their
    snakes, and a snake then left with no port in use goes, wherever its
    other ports are (owner, 2026-12-23). A removal's step only: hardware
    converted to another model keeps its snakes."""
    _migrate_snakes()
    forget_unused_snakes(begun)


def _snake_devices():
    return catalog.snake_device_index(_processors())


def _find_snake(snake_id):
    return next((s for s in catalog.show_snakes(app.current_project)
                 if s.get('id') == snake_id), None)


def _prune_backup_refs(removed_ids):
    """Drop redundancy links that name a card which is no longer there.

    Same rule as a breakout box's backupOf on delete: left pointing at a
    dead id, the link would spring back to life the moment an id was ever
    reused - so it goes with the thing it named.
    """
    removed = set(removed_ids)
    if not removed:
        return
    for _proc, card in _all_cards():
        if card.get('backupCardId') in removed:
            card.pop('backupCardId', None)
        entries = card.get('backupPorts') or {}
        for key in [k for k, v in entries.items()
                    if (v or {}).get('cardId') in removed]:
            entries.pop(key)
        if not entries:
            card.pop('backupPorts', None)


def _fixed_pairing_refusal(card):
    """The one sentence that turns away any stored shape on a card whose
    vendor fixes the pairing. Shared by the mode store and the whole-
    processor pairing, so the reason reads the same from either door."""
    device = catalog.get_device(card.get('deviceId')) or {}
    if ((device.get('redundancy') or {}).get('pairing')) == 'adjacent':
        return i18n.say('{name} pairs adjacent outputs automatically: its '
                        'pairing is a fact of the device, not a mode.',
                        name=device.get('name', i18n.say('This device')))
    return None


def _set_redundancy_mode(card, mode):
    """Store one card's redundancy mode, or refuse where the vendor fixed it.

    '1to1' is stored as ABSENCE - it is the default, and a stored copy of a
    default reads as a value nobody can tell from a choice (the template
    birth-stamp lesson). The stored 1to1 partner and manual picks survive a
    mode switch on purpose: they are choices somebody made, inert while
    another mode is active, and destroying them because the select was
    toggled to compare would be hostile.
    """
    why = _fixed_pairing_refusal(card)
    if why:
        return why
    if mode and mode not in catalog.REDUNDANCY_MODES:
        return i18n.say('Unknown redundancy mode: {mode}', mode=mode)
    if not mode or mode == '1to1':
        card.pop('redundancyMode', None)
    else:
        card['redundancyMode'] = mode
    return None


def _set_backup_card(card, card_id, backup_id):
    """Point one card at the unit that backs it up, 1:1, or clear the pick.

    The checks are against the RESOLVED tree, not raw keys, so a stale pick
    left inert by a mode switch blocks nothing: consumed means consumed in
    the resolution the whole app reads.
    """
    if not backup_id:
        card.pop('backupCardId', None)
        return None
    why = _check_backup_card(card, card_id, backup_id)
    if why:
        return why
    card['backupCardId'] = backup_id
    return None


def _check_backup_card(card, card_id, backup_id):
    """Why `backup_id` cannot mirror `card` 1:1, or None where it can.

    Split from the store so the whole-processor pairing can run every
    slot's check BEFORE it writes a single one: a pairing that stored slot
    1 and then refused slot 2 would leave half a mirror behind, which is
    worse than none.
    """
    if backup_id == card_id:
        return i18n.say('A unit cannot back itself.')
    target = next((c for _p, c in _all_cards() if c.get('id') == backup_id),
                  None)
    if target is None:
        return i18n.say('That card is not in this project.')
    main_cap = catalog.port_limit(card.get('deviceId'), card.get('mode'))
    back_cap = catalog.port_limit(target.get('deviceId'),
                                   target.get('mode'))
    title, back_title = _card_title(card), _card_title(target)
    # A 1:1 backup mirrors port for port - main port N returns on backup
    # port N - so the counts must MATCH, and both must be settled: a backup
    # with ports left over is mislabeled spare capacity, one with too few
    # leaves mains with no return, and an unknown count could be either.
    if main_cap['count'] is None or back_cap['count'] is None:
        short = title if main_cap['count'] is None else back_title
        return i18n.say('{name} has no settled port count, so a port-for-port '
                        'mirror cannot be checked.', name=short)
    if main_cap['count'] != back_cap['count']:
        return i18n.say('{backup} has {backup_ports} ports and {main} has '
                        '{main_ports}. A 1:1 backup mirrors port for port, so '
                        'the counts must match.', backup=back_title,
                        backup_ports=back_cap['count'], main=title,
                        main_ports=main_cap['count'])
    resolved_target = _resolved_card(backup_id)
    taken = (resolved_target or {}).get('backupFor')
    if taken and taken.get('cardId') != card_id:
        return i18n.say('{backup} already backs up {main}.',
                        backup=back_title, main=taken.get('title'))
    resolved_self = _resolved_card(card_id)
    mine = (resolved_self or {}).get('backupFor')
    if mine:
        return i18n.say('{backup} backs up {main}, and a backup unit cannot '
                        'take a backup of its own.', backup=title,
                        main=mine.get('title'))
    t_shape = (resolved_target or {}).get('redundancyShape') or {}
    if t_shape.get('mode') == '1to1' and \
            (resolved_target or {}).get('backupCardId'):
        return i18n.say('{name} has a backup of its own: it is a main, and a '
                        'main cannot also be one.', name=back_title)
    return None


def _proc_title(proc):
    device = catalog.get_device((proc or {}).get('deviceId')) or {}
    return ((proc or {}).get('name') or '').strip() \
        or device.get('name', (proc or {}).get('deviceId'))


def _set_backup_unit(proc, value):
    """Switch the processor's backup unit on or off, or name it.

    The owner (2026-09-25): "when we add backup processor it's just an
    option on the primary and then we are capable of naming but everything
    else is automatic". So the switch stores the unit's NAME on the main
    and nothing else - {name}, '' reading as "<main> BU" - and the rest is
    the main's (processor_catalog._apply_backup_unit). `true` or an object
    switches it on (an object may carry `name`, text); null or false
    switches it off, which takes its backup links off the main's boxes
    with it (settle_fiber) - one undo brings them back."""
    if value is None or value is False:
        proc.pop('backupUnit', None)
        return None
    if value is True:
        value = {}
    if not isinstance(value, dict):
        return i18n.say('backupUnit must be true, null or {what}.',
                        what='{name}')
    name = value.get('name', (proc.get('backupUnit') or {}).get('name', ''))
    if name is not None and not isinstance(name, str):
        return i18n.say('The backup processor’s name must be text.')
    # A rename keeps the unit's network settings: they are the unit's,
    # not its name's (catalog.set_network).
    network = catalog.network_of(proc.get('backupUnit'))
    proc['backupUnit'] = {'name': (name or '').strip()}
    if network:
        proc['backupUnit']['network'] = network
    return None


def _set_redundancy_pairs(proc, pairs):
    """Store which loops a trunk-paired unit runs - "you can do A to B or C
    to D or A to B and C to D" (owner, 2026-09-25). A list of the letters
    that lead the pairs (['A'], ['C'], ['A', 'C']); every pair, or null,
    stores nothing, which is how a plain `redundancy: true` has always
    read. Only a unit whose catalog entry letters its trunk pairs (the
    SX40) takes one."""
    device = catalog.get_device(proc.get('deviceId')) or {}
    marks = catalog.trunk_pair_marks(device)
    if not marks:
        return i18n.say('{name} has no trunk pairs to pick: its redundancy is '
                        'on or off.',
                        name=device.get('name', i18n.say('This device')))
    if pairs is None:
        proc.pop('redundancyPairs', None)
        return None
    if not isinstance(pairs, list) or not pairs \
            or any(p not in marks for p in pairs):
        return i18n.say('redundancyPairs must name the pairs by their first '
                        'trunk: {marks}.', marks=' or '.join(marks))
    if set(pairs) == set(marks):
        proc.pop('redundancyPairs', None)
    else:
        proc['redundancyPairs'] = [m for m in marks if m in pairs]
    return None


def _set_cards_redundancy_mode(proc, mode):
    """Give EVERY card of `proc` the same redundancy mode, or refuse the lot.

    The bar behind the processor's gear speaks for the whole unit - "Per
    card" is every slot at 1:1, "Per port" is every slot at a port shape
    - because the user found the old one-select-per-slot surface "wayyy
    too busy" (2026-09-04). One request carries the level so one undo
    takes it back. Every card's refusal is gathered BEFORE any card is
    written: a chassis that stored slot 1 and then refused slot 2 would be
    left half at one level and half at another, and the bar could not
    say which. The first failure names its slot and nothing changes.

    Only the mode moves. A stored 1:1 partner or a manual pick survives
    underneath exactly as _set_redundancy_mode leaves it - "Per card"
    after a whole-unit pairing keeps the pairing, since that pairing IS
    every card's 1:1 pick.
    """
    if not mode or mode not in catalog.REDUNDANCY_MODES:
        return i18n.say('Unknown redundancy mode: {mode}', mode=mode)
    cards = list(_cards_of(proc))
    for slot, card in cards:
        why = _fixed_pairing_refusal(card)
        if why:
            return i18n.say('Slot {n}: {why}', n=slot.get('index', 0) + 1,
                            why=why)
    for _slot, card in cards:
        _set_redundancy_mode(card, mode)
    # Per card and Per port speak for every card, so a remembered Mixed
    # pick goes with them: the bar reads the level they just wrote.
    proc.pop('redundancyMixed', None)
    return None


def _check_redundancy_mixed(proc, value):
    """Why `value` cannot be stored as `proc`'s Mixed pick, or None.

    Checked BEFORE anything in the body is written, so a refused pick
    leaves the rest of the request unapplied too. False (or null) clears
    the pick and is always allowed."""
    if value is None or value is False:
        return None
    if value is not True:
        return i18n.say('redundancyMixed must be true or false.')
    return catalog.mixed_redundancy_refusal(proc)


def _set_redundancy_mixed(proc, value):
    """Store the bar's Mixed segment as picked (owner, 2026-10-29: "i want
    to leave the bar. so i think adding mixed makes the most sense"): each
    card of the chassis picks its own kind, and the bar stays on Mixed
    while the cards happen to agree, until another segment is clicked.
    Stored only as True - a cleared pick leaves no key behind. Changes no
    card: the kinds are each card's own redundancyMode / backupCardId."""
    if value is True:
        proc['redundancyMixed'] = True
    else:
        proc.pop('redundancyMixed', None)


def _set_port_backup(card, card_id, number, spec):
    """Store or clear one main port's hand-picked backup port.

    Refusals mirror the assignment resolver's wording where the situation is
    the same one (a card that is not there, a port past the ceiling),
    because the person reading them is standing in the same place.
    """
    if not spec:
        entries = card.get('backupPorts') or {}
        entries.pop(str(number), None)
        entries.pop(number, None)
        if not entries:
            card.pop('backupPorts', None)
        return None
    target_id = spec.get('cardId') or card_id
    target = next((c for _p, c in _all_cards() if c.get('id') == target_id),
                  None)
    if target is None:
        return i18n.say('That card is not in this project.')
    try:
        port = int(spec.get('port'))
    except (TypeError, ValueError):
        return i18n.say('backup.port must be a number.')
    if port < 1:
        return i18n.say('Port numbers start at 1.')
    if target_id == card_id and port == number:
        return i18n.say('A port cannot back itself.')
    cap = catalog.port_limit(target.get('deviceId'), target.get('mode'))
    if cap['count'] is not None and port > cap['count']:
        return i18n.say('{name} has {n} ports, so there is no port {port} on '
                        'it.', name=_card_title(target), n=cap['count'],
                        port=port)
    resolved_target = _resolved_card(target_id)
    ports = {p['number']: p for p in (resolved_target or {}).get('ports', [])}
    role = (ports.get(port) or {}).get('backsUp')
    if role and not (role.get('cardId') == card_id
                     and role.get('port') == number):
        if role.get('label'):
            return i18n.say('Port {port} on {card} already backs up {main}.',
                            port=port, card=_card_title(target),
                            main=role['label'])
        return i18n.say('Port {port} on {card} already backs up port '
                        '{main_port} on {main_card}.', port=port,
                        card=_card_title(target), main_port=role.get('port'),
                        main_card=role.get('cardTitle'))
    card.setdefault('backupPorts', {})[str(number)] = {
        'cardId': target_id, 'port': port}
    return None


def _state(status=200, extra=None):
    """Every mutating route answers with the whole resolved tree. A caller that
    only got back what it sent could not tell a stored edit from a dropped one,
    which is the failure mode the layer routes' allow-list keeps producing.
    `extra` rides on top of the tree - a route with something to SAY about
    what it did (a box delete that dropped pins) puts its note there.

    The seq counter rides along so the CLIENT's project copy carries it into
    undo snapshots. Without it, undo's whole-project PUT dropped the counter,
    and a retired processor id was handed straight back out - delete proc3,
    add a machine, get proc3 again, then undo the delete and two machines
    both answer to it. Same lesson sync_next_group_seq records for groups,
    whose counter lives on the project for exactly this reason."""
    # Every mutating route ends here, so this is the one place the show's
    # snakes are settled against the tree that just changed: a legacy
    # device PUT folded in, a member re-homed onto the box that now
    # delivers its socket, a member of a deleted card dropped, an emptied
    # snake gone. Idempotent, so a route that changed nothing changes
    # nothing here either.
    _migrate_snakes()
    # ...and the fiber cables the same way: links that no longer hold go,
    # and a cable the request left with no link goes.
    catalog.settle_fiber(app.current_project,
                         g.get('fiber_used_before'))
    # ...and every MTP end at ports has its MTP breakout and patch cables
    # (owner, 2026-12-24), added in this same request: one undo step with
    # the patch that called for them.
    _settle_mtp_breakouts()
    # ...and an output whose link was just switched to BiDi is on one
    # strand, its box input's.
    catalog.settle_bidi_ends(app.current_project)
    # ...and an output goes along with a link the request moved to other
    # strands of its fiber.
    moved = catalog.follow_fiber_ends(app.current_project,
                                      g.get('fiber_ends_in_step'))
    if moved:
        log_event('fiber_ends_followed', {'outputs': moved})
    # ...and the record of an output taken off a run goes with that run.
    catalog.settle_lifted_ends(app.current_project)
    # ...and where any of it changed what a locked screen is on, none of it
    # is done.
    refused = locked_hardware.refusal()
    if refused:
        return refused
    app.current_project['is_pristine'] = False
    import routes_project
    routes_project.emit_project_edited()
    body = {
        # first, before the tree is read (app.processor_state_stamp)
        'stateStamp': app.processor_state_stamp(),
        'processors': _processors(),
        'resolved': box_order.resolved_tree(_processors()),
        'next_processor_seq': app.current_project.get('next_processor_seq'),
        'dataCableConnectors': catalog.data_cable_connectors(),
        # The show's snakes ride the processor state: they hold sockets
        # from several devices, so the tray, the sheet and the paperwork
        # all read them beside the tree they point into.
        'snakes': catalog.resolved_show_snakes(app.current_project),
        # The show's fiber cables ride it for the same reason: a TAC is
        # shared by several boxes, on several processors.
        'fiberCables': catalog.resolved_fiber_cables(app.current_project),
        # ...and the signals that ride them, in the stored shape (an
        # emptied list is []: the page then drops its key), with the Fiber
        # Plan's barrels per location. (A read of the tree leaves them
        # out, its reply pinned as it was: GET /api/fiber-signals serves
        # them.)
        'fiberSignals': catalog.resolved_fiber_signals(app.current_project),
        'fiberBarrels': catalog.fiber_barrels(app.current_project),
        # The Fiber Plan's own record as stored (barrels, ends, Auto patch,
        # checks; None with none): a fiber edit here can change it - a
        # deleted fiber takes its barrels, a bad strand before a barrel
        # moves the barrel's strand - so the page's copy follows.
        'fiberPlan': catalog.fiber_plan_record(app.current_project),
        # The show's subnet and gateway, which every unit reads where its
        # own are blank ({} with none).
        'network': catalog.network_of(app.current_project,
                                      catalog.NETWORK_SHOW_FIELDS),
    }
    if g.get('mirrors_cleared'):
        # The mirror screens this edit unplugged: the client drops their
        # dataMirrorOf before its history snapshot, so one undo holds both.
        body['mirrorsCleared'] = list(g.mirrors_cleared)
    if extra:
        body.update(extra)
    return jsonify(body), status


def _apply(node, data, keys):
    changed = {}
    for key in keys:
        if key in data:
            node[key] = data[key]
            changed[key] = data[key]
    return changed


@processors_bp.route('/api/processor-catalog', methods=['GET'])
def processor_catalog():
    """The catalog file, with the platform wall stated per device: what the
    Add-processor picker and the slot-card picker filter on, so the client
    never holds a copy of port_assignment's tables.

    `platforms` is accepted_platforms(id) - the list a card summary carries
    and a drop is refused on - and `slotPlatforms` is a chassis's cards'
    union (slot_platforms). Both are sorted lists, None for unrestricted.
    `platformAliases` folds a retired Processing token the way the resolve
    does. The cached catalog is copied, never written."""
    data = dict(catalog.load_catalog())
    devices = []
    for device in data.get('devices', []):
        accepted = assignment.accepted_platforms(device.get('id'))
        slots = assignment.slot_platforms(device.get('id'))
        devices.append(dict(
            device,
            platforms=sorted(accepted) if accepted is not None else None,
            slotPlatforms=sorted(slots) if slots is not None else None,
        ))
    data['devices'] = devices
    data['platformAliases'] = assignment.platform_aliases()
    return jsonify(data)


@processors_bp.route('/api/processors', methods=['GET'])
def get_processors():
    return jsonify({
        # first, before the tree is read (app.processor_state_stamp)
        'stateStamp': app.processor_state_stamp(),
        'processors': _processors(),
        'resolved': box_order.resolved_tree(_processors()),
        # The connectors a data cable can be typed as (catalog
        # DATA_CABLE_CONNECTORS) - served, so the sheet's select and the
        # server's refusals name the same list.
        'dataCableConnectors': catalog.data_cable_connectors(),
        'snakes': catalog.resolved_show_snakes(app.current_project),
        'fiberCables': catalog.resolved_fiber_cables(app.current_project),
        'network': catalog.network_of(app.current_project,
                                      catalog.NETWORK_SHOW_FIELDS),
    })


@processors_bp.route('/api/processors/network', methods=['PUT'])
def set_show_network():
    """The show's subnet mask and gateway (owner, 2026-11-09: "set once
    for the whole show and overridden per unit"): a patch of the fields it
    names, stored on project['network'] as typed - a blank one taken away,
    the key with its last field. A unit whose own field is blank reads
    these. A static rule, so it is matched ahead of /api/processors/<id>."""
    data = request.json or {}
    why = catalog.set_network({}, data, catalog.NETWORK_SHOW_FIELDS)
    if why:
        return jsonify({'error': why}), 400
    catalog.set_network(app.current_project, data, catalog.NETWORK_SHOW_FIELDS)
    log_event('show_network_update', {'changed': sorted(data)})
    return _state()


@processors_bp.route('/api/processors', methods=['POST'])
def add_processor():
    data = request.json or {}
    device_id = data.get('deviceId')
    proc = catalog.new_processor(device_id, _next_seq(), data.get('name', ''))
    if not proc:
        return jsonify({'error': i18n.say('Unknown device: {device}',
                                          device=device_id)}), 400
    # An all-in-one's fixed card was built with a seq derived from the
    # processor's, so it cannot collide; a chassis's cards get their own.
    _processors_mut().append(proc)
    log_event('processor_add', {'id': proc['id'], 'device': device_id})
    return _state(201)


@processors_bp.route('/api/processors/order', methods=['PUT'])
def set_processor_order():
    """Reorder the processors (2026-09-09: "also being able to drag them
    around and reorder them would be nice too").

    The body is the whole order - a PERMUTATION of the ids that exist, so a
    stale tray cannot silently drop or duplicate a machine; anything else
    refuses with the reason and stores nothing. Order is the only thing
    that moves: the records themselves are re-seated, never rewritten, and
    everything that reads processor order (the tray, the pull list's
    hardware order, the binder's 'data' screen order, _bFirstPortKey's
    processor index) follows from this one array.

    A static rule, so it is matched ahead of /api/processors/<id>.
    """
    data = request.json or {}
    ids = data.get('ids')
    if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
        return jsonify({'error': 'ids must be a list of processor ids.'}), 400
    have = [p.get('id') for p in _processors()]
    if sorted(ids) != sorted(have):
        return jsonify({
            'error': i18n.say('ids must name every processor exactly once: '
                              '{have} on file, {given} given.',
                              have=len(have), given=len(ids))}), 400
    by_id = {p.get('id'): p for p in _processors()}
    _processors_mut()[:] = [by_id[i] for i in ids]
    log_event('processor_order', {'ids': ids})
    return _state()


@processors_bp.route('/api/processors/<processor_id>', methods=['PUT'])
def update_processor(processor_id):
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    data = request.json or {}
    logged_before = log_diff.snapshot(proc, list(data))
    # The whole-processor pairing and the whole-unit level are validated,
    # not allow-listed, like the card's redundancy fields: any slot that
    # cannot mirror (or cannot take the mode) refuses the whole gesture
    # with its reason, and nothing is stored. The level rides in the same
    # body as `redundancy: true`, so the bar's "Per card" / "Per port" is
    # ONE request and ONE undo step.
    if 'backupProcessorId' in data:
        return jsonify({'error': (
            'A backup processor is an option on its main now. Switch it '
            'on behind the main’s ⚙ (backupUnit).')}), 400
    # Where the processor sits (Layout View): one of the show's beaches,
    # picked, never typed; null or blank clears it and leaves no key. An id
    # that names no beach is refused, the way a box's is.
    beach = data.get('beachId')
    if 'beachId' in data and beach not in (None, '') and (
            not isinstance(beach, str)
            or not app._find_beach(app.current_project, beach)):
        return jsonify({'error': 'Unknown beach'}), 400
    if 'redundancyMixed' in data:
        why = _check_redundancy_mixed(proc, data.get('redundancyMixed'))
        if why:
            return jsonify({'error': why}), 400
    if 'redundancyPairs' in data:
        why = _set_redundancy_pairs(proc, data.get('redundancyPairs'))
        if why:
            return jsonify({'error': why}), 400
    if 'cardsRedundancyMode' in data:
        why = _set_cards_redundancy_mode(proc, data.get('cardsRedundancyMode'))
        if why:
            return jsonify({'error': why}), 400
    if 'backupUnit' in data:
        why = _set_backup_unit(proc, data.get('backupUnit'))
        if why:
            return jsonify({'error': why}), 400
    # NETWORK SETTINGS (owner, 2026-11-09): the unit's IP, subnet,
    # gateway and note, and its backup unit's - each a patch of the fields
    # it names, stored as typed. Checked for shape only: an address that
    # is not one is the field's red mark, never a refusal. Both are read
    # before either is written, so a refusal stores nothing.
    if 'backupNetwork' in data and not isinstance(proc.get('backupUnit'), dict):
        return jsonify({'error': (
            'This processor has no backup processor. Switch one on '
            'before giving it an IP.')}), 400
    for key in ('network', 'backupNetwork'):
        if key in data:
            why = catalog.set_network({}, data.get(key))
            if why:
                return jsonify({'error': why}), 400
    if 'network' in data:
        catalog.set_network(proc, data.get('network'))
    if 'backupNetwork' in data:
        catalog.set_network(proc['backupUnit'], data.get('backupNetwork'))
    if 'redundancyMixed' in data:
        _set_redundancy_mixed(proc, data.get('redundancyMixed'))
    if 'beachId' in data:
        if beach in (None, ''):
            proc.pop('beachId', None)
        else:
            proc['beachId'] = beach
    changed = _apply(proc, data, ('name', 'mode', 'redundancy'))
    if not proc.get('redundancy'):
        # Off is another segment: the Mixed pick goes with it.
        proc.pop('redundancyMixed', None)
    for key in ('backupUnit', 'redundancyPairs', 'cardsRedundancyMode',
                'redundancyMixed', 'network', 'backupNetwork', 'beachId'):
        if key in data:
            changed[key] = data.get(key)
    log_event('processor_update', {'id': processor_id, 'name': proc.get('name'),
                                   'changed': list(changed),
                                   'diff': log_diff.diff(logged_before, proc)})
    return _state()


def _sockets_and_boxes(processors):
    """{(cardId, socket): [(boxId, trunk, box port), ...]}: every socket of
    these processors and the boxes that carry it."""
    sockets = {}
    for proc in catalog.resolve_all(processors):
        for slot in proc.get('slots') or []:
            card = (slot or {}).get('card')
            if not card:
                continue
            for port in card.get('ports') or []:
                sockets[(card['id'], port['number'])] = []
            for box in card.get('cvts') or []:
                for i, port in enumerate(box.get('ports') or []):
                    sockets.setdefault((card['id'], port['number']), []).append(
                        (box.get('id'), box.get('trunkIndex'), i))
    return sockets


def _under_screens(processors, sockets, pins):
    """{layerId: {(cardId, socket): the boxes carrying it}} for every socket
    a port or a return of a screen is on."""
    out = {}
    for at, layers in assignment.socket_holders(
            processors, snake_screens(), pins).items():
        for layer_id in layers:
            out.setdefault(layer_id, {})[at] = sockets.get(at)
    return out


def _removal_locked(take, what):
    """The refusal of a removal that would change what a locked screen's
    port, main or backup, is on, or None. `take` does the removal on a copy
    of the processors, so a box that would slide onto another trunk under
    one counts too. The words name the locked screens, like the refusal of
    removing a distro one is fed from (app-distros.js removeDistro)."""
    project = app.current_project
    locked = {str(l.get('id')): l for l in project.get('layers') or []
              if isinstance(l, dict) and assignment.locked_by(project, l)}
    if not locked:
        return None
    after = copy.deepcopy(_processors())
    take(after)
    had, has = _sockets_and_boxes(_processors()), _sockets_and_boxes(after)
    cards = {at[0] for at in has}
    pins = assignment.pins_of(project) or []
    # A pin goes with its card, or with the box its socket was on.
    left = [p for p in pins if p.get('cardId') in cards
            and ((p['cardId'], p.get('port')) in has
                 or (p['cardId'], p.get('port')) not in had)]
    was = _under_screens(_processors(), had, pins)
    now = _under_screens(after, has, left)
    said = _locked_layers([layer for layer_id, layer in locked.items()
                           if was.get(layer_id) != now.get(layer_id)])
    if not said:
        return None
    log_event('hardware_removal_refused', {'what': what, 'reason': said})
    return jsonify({'error': said, 'locked': True}), 409


def _settle_mtp_breakouts():
    """Give every MTP end at ports its breakout and patch cables
    (processor_catalog settle_mtp_breakouts) and log what was added."""
    report = catalog.settle_mtp_breakouts(app.current_project)
    for added in report['added']:
        log_event('mtp_breakouts_added', added, area='data', msg=(
            f'{added.get("name") or "An MTP"} got '
            f'{catalog.mtp_ends_words(added["breakouts"], added["patches"])}'
            f', MTP to LC duplex: an MTP cannot plug straight into a '
            f'processor or a box.'))
    for conv in report['converted']:
        log_event('mtp_fanout_to_patch', conv, area='data', msg=(
            f'The fan-out on {conv["box"]} {conv["key"]} is that link\u2019s '
            f'patch cable now, off its MTP breakout, the length kept.'))
    return report


def _fed_by(under, ids):
    """Whether any port of a screen (`under`, its entry of _under_screens) is
    on one of these boxes, or on a card that is a unit of its own with fiber
    links of its own (a QD-S), which carries all of its sockets."""
    return any(at[0] in ids or any(on and on[0] in ids for on in carried or [])
               for at, carried in (under or {}).items())


def _box_locked(boxes, box_id):
    """The designer's locked message for the locked screens one box
    feeds, '' where none is (the Fiber Plan's rule for a box's links,
    app-fiber-plan.js _fpRefuseLocked)."""
    project = app.current_project
    locked = {str(l.get('id')): l for l in project.get('layers') or []
              if isinstance(l, dict) and assignment.locked_by(project, l)}
    if not locked or box_id not in boxes:
        return ''
    procs = _processors()
    under = _under_screens(procs, _sockets_and_boxes(procs),
                           assignment.pins_of(project) or [])
    held = [layer for layer_id, layer in locked.items()
            if _fed_by(under.get(layer_id) or under.get(layer.get('id')),
                       {box_id})]
    return _locked_layers(held)


def _fiber_locked(boxes, cable_id):
    """The designer's locked message for the locked screens whose boxes a
    run on this fiber reaches (any leg of it, before or after a barrel),
    '' where none is: the fiber that feeds a locked screen stays as it is,
    the Fiber Plan's rule (app-fiber-plan.js _fpLockedFor)."""
    project = app.current_project
    locked = {str(l.get('id')): l for l in project.get('layers') or []
              if isinstance(l, dict) and assignment.locked_by(project, l)}
    if not locked:
        return ''
    fed = {owner for (cid, _s), (owner, _key, _leg) in _taken(boxes).items()
           if cid == cable_id and owner in boxes}
    if not fed:
        return ''
    procs = _processors()
    under = _under_screens(procs, _sockets_and_boxes(procs),
                           assignment.pins_of(project) or [])
    held = [layer for layer_id, layer in locked.items()
            if _fed_by(under.get(layer_id) or under.get(layer.get('id')), fed)]
    return _locked_layers(held)


@processors_bp.route('/api/processors/<processor_id>', methods=['DELETE'])
def delete_processor(processor_id):
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    refusal = _removal_locked(
        lambda procs: procs.remove(
            next(p for p in procs if p.get('id') == processor_id)), 'processor')
    if refusal:
        return refusal
    removed = [card.get('id') for _slot, card in _cards_of(proc)]
    mirrors = _mirrors_before()
    snakes = snakes_before()
    _processors_mut().remove(proc)
    _prune_backup_refs(removed)
    # Every port pinned to the machine's cards comes off with it: those
    # screen ports read unplaced again, the way a removed box's do, instead
    # of each one waiting on a "Release pin" (owner, beta.3: 48 of them).
    dropped = _drop_card_pins(removed)
    gone = _let_mirrors_go(mirrors)
    _snakes_off_removed(snakes)
    log_event('processor_delete', {'id': processor_id,
                                   'droppedPins': _pin_log(dropped)})
    return _state(extra=_pins_released(
        i18n.say('Removed {name}', name=_proc_title(proc)), dropped, gone))


@processors_bp.route('/api/processors/<processor_id>/slots/<int:index>', methods=['PUT'])
def set_slot_card(processor_id, index):
    """Put a card in a slot, or clear it with deviceId: null. The card is what
    the ports come from, so this is the edit that changes a chassis's capacity
    - the same H9 is a different machine either side of it."""
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    slot = next((s for s in proc.get('slots') or [] if s.get('index') == index), None)
    device = catalog.get_device(proc.get('deviceId')) or {}
    names = catalog.slot_names(device)
    if slot is None and names:
        # A unit whose slots are its named outputs has no slot past them:
        # an SQ200 takes a QD-S on OUT 1 and one on OUT 2 and no third
        # (owner, 2026-09-28: "so a max of 2 per SQ200").
        kinds = catalog.cards_for(device)
        said = {'name': device.get('name', i18n.say('This processor')),
                'n': len(names), 'outputs': names}
        return jsonify({'error': (
            i18n.say('{name} has {n} outputs, {outputs}, and each takes one '
                     '{model}. There is no place for another.',
                     model=kinds[0].get('name'), **said)
            if len(kinds) == 1 else
            i18n.say('{name} has {n} outputs, {outputs}, and each takes one '
                     'card. There is no place for another.', **said))}), 400
    if slot is None:
        return jsonify({'error': 'Slot not found'}), 404
    if slot.get('card') and slot['card'].get('fixed'):
        return jsonify({'error': 'This device has fixed outputs'}), 400
    data = request.json or {}
    device_id = data.get('deviceId')
    outgoing = (slot.get('card') or {}).get('id')
    if outgoing:
        # A card put in its place has another id, so it unplugs every port
        # the way an emptied slot does.
        def empty_slot(procs):
            next(s for p in procs if p.get('id') == processor_id
                 for s in p['slots'] if s.get('index') == index)['card'] = None
        refusal = _removal_locked(empty_slot, 'card')
        if refusal:
            return refusal
    # What the outgoing card is called, read while it is still in its slot.
    outgoing_title = catalog.card_display_name(slot['card'], proc) \
        if outgoing else ''
    mirrors = _mirrors_before()
    if not device_id:
        snakes = snakes_before()
        slot['card'] = None
        _prune_backup_refs([outgoing] if outgoing else [])
        # The card's pins go with it, as a removed processor's do.
        dropped = _drop_card_pins([outgoing] if outgoing else [])
        gone = _let_mirrors_go(mirrors)
        _snakes_off_removed(snakes)
        log_event('processor_slot_clear', {'id': processor_id, 'slot': index,
                                           'droppedPins': _pin_log(dropped)})
        return _state(extra=_pins_released(
            i18n.say('Removed {name}', name=outgoing_title), dropped, gone))
    # A QD-S goes on an SQ200's OUT port and nowhere else, and an SQ200's
    # outputs take nothing but a QD-S: where either side is a unit whose
    # outputs are named (the catalog's slot names, a card's unitWord), the
    # card must be one the chassis accepts - the slot picker's own filter.
    # Every other chassis keeps taking what it always took.
    card_device = catalog.get_device(device_id) or {}
    accepts = device.get('accepts')
    if (names or card_device.get('unitWord')) \
            and (card_device.get('kind') != 'card'
                 or card_device.get('family') not in (accepts or [])):
        return jsonify({'error': (
            i18n.say('{card} does not go in {processor}.',
                     card=card_device.get('name', device_id),
                     processor=device['name']) if 'name' in device else
            i18n.say('{card} does not go in this processor.',
                     card=card_device.get('name', device_id)))}), 400
    card = catalog.new_card(device_id, _next_seq(), data.get('name', ''))
    if not card:
        return jsonify({'error': i18n.say('Unknown device: {device}',
                                          device=device_id)}), 400
    if outgoing:
        # A card replaced is converted: its snakes are the new card's.
        catalog.move_snakes_to_card(app.current_project, slot['card'], card['id'])
    slot['card'] = card
    # The outgoing card's redundancy links go with it - the new card in the
    # slot is different metal with a different id and (maybe) another count.
    _prune_backup_refs([outgoing] if outgoing else [])
    # ...and so do its pins: they named the outgoing card's id, which the
    # new card does not answer to.
    dropped = _drop_card_pins([outgoing] if outgoing else [])
    gone = _let_mirrors_go(mirrors)
    log_event('processor_slot_card', {'id': processor_id, 'slot': index,
                                      'device': device_id,
                                      'droppedPins': _pin_log(dropped)})
    return _state(extra=_pins_released(
        i18n.say('Replaced {name}', name=outgoing_title), dropped, gone))


def _check_ethernet_ports(card, device, value, proc=None):
    """Why `value` is not a list of ports this card may plug in at its own
    RJ45 (plugChoice), or None. Only the MX40 Pro and the
    H_16xRJ45+2xfiber take one, and only for their own ports."""
    limit = catalog.plug_choice_ports(device)
    # The card as every message calls it: its typed name, else Card N on
    # a card-based processor, else the unit (card_display_name).
    name = (catalog.card_display_name(card, proc) if proc
            else device.get('name', i18n.say('This card')))
    if not limit:
        return i18n.say('{name} has no ports that plug in at both its own '
                        'RJ45 and a breakout box.', name=name)
    if not isinstance(value, list):
        return i18n.say('ethernetPorts must be a list of port numbers.')
    for raw in value:
        if isinstance(raw, bool) or not isinstance(raw, int):
            return i18n.say('ethernetPorts must be a list of port numbers.')
        if not 1 <= raw <= limit:
            return i18n.say('Only ports 1-{last} of {name} plug in at its own '
                            'RJ45 or a box; there is no choice for port '
                            '{port}.', last=limit, name=name, port=raw)
    return None


def _store_ethernet_ports(card, value):
    """Store the card's ethernet ports (sorted, unique; absent when none)
    and let go of the port cables typed on the socket each port left: the
    run from a box socket and the run from the card's RJ45 are different
    cables. Snakes re-home onto the record that now delivers the socket
    (_state's _migrate_snakes)."""
    ports = sorted({int(n) for n in value or []})
    if ports:
        card['ethernetPorts'] = ports
    else:
        card.pop('ethernetPorts', None)
    card_id = card.get('id')
    catalog.prune_cable_store(card, _port_numbers(card_id))
    for cvt in card.get('cvts') or []:
        catalog.prune_cable_store(cvt, _port_numbers(card_id, cvt.get('id')))


def _switched_text(proc, card):
    """'Set Card 1 to Backup.', the first words of a mode switch's note."""
    device = catalog.get_device(card.get('deviceId')) or {}
    mode = catalog.mode_entry(device, card.get('mode')) or {}
    rcard = _resolved_card(card.get('id')) or card
    name = catalog.card_display_name(rcard, proc)
    if mode.get('label'):
        return i18n.say('Set {name} to {mode}.', name=name, mode=mode['label'])
    return i18n.say('Set {name} to no mode.', name=name)


def _follow_switch(proc, switch, what, mirrors):
    """After a card's mode or a box's Mirror or Backup pick was written:
    unplug what the new mode has no port for (`switch`, model_swap's
    switch_plan), log it and return the reply's extra, None where nothing
    moved or came off. A mirror whose source came off stops with it (`mirrors`,
    _mirrors_before the switch); one whose source stays keeps its place, and
    its line in the tray offers the way out."""
    report = model_swap.apply_switch(app.current_project, proc, switch)
    gone = _let_mirrors_go(mirrors, copies=False)
    text = model_swap.switch_note(report, app.current_project, what, gone)
    if not text:
        return None
    log_event('processor_mode_switch', {
        'id': proc.get('id'), 'droppedPins': _pin_log(report['pins']),
        'moved': report['boxesMoved'],
        'fiberEnds': [list(e) for e in report['endsOff']],
        'snakesGone': report['snakesGone']}, msg=text)
    extra = {'note': text}
    if report['pinsMoved']:
        extra['portAssignments'] = app.current_project.get(
            assignment.STATE_KEY)
    return extra


@processors_bp.route('/api/processors/<processor_id>/cards/<card_id>', methods=['PUT'])
def update_card(processor_id, card_id):
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    card = _find_card(proc, card_id)
    if not card:
        return jsonify({'error': 'Card not found'}), 404
    data = dict(request.json or {})
    logged_before = log_diff.snapshot(card, list(data))
    device = catalog.get_device(card.get('deviceId')) or {}
    before = None
    if 'mode' in data:
        # A mode stored under its old id (an H_4xfiber's copy-backup, an
        # old undo snapshot) is the mode it names now - Backup.
        data['mode'] = catalog.canonical_mode(device, data.get('mode'))
        before = copy.deepcopy(_processors())
        # The screens on ports the new mode does not have come off with it;
        # a locked one refuses the switch, before anything is written.
        switch = model_swap.switch_plan(
            app.current_project, proc, card_id,
            lambda c: c.update(mode=data['mode']))
        why = model_swap.locked_reason(app.current_project, switch,
                                       _locked_layers)
        if why:
            return jsonify({'error': why, 'locked': True}), 409
        mirrors = _mirrors_before()
    # PER PORT, CARD ETHERNET OR BOX (plugChoice), the whole list at once -
    # the card's "all ports on this OPT" shortcut sends it.
    if 'ethernetPorts' in data:
        why = _check_ethernet_ports(card, device, data.get('ethernetPorts'),
                                    proc)
        if why:
            return jsonify({'error': why}), 400
    # A row under the bar's Mixed segment writes ONLY its card, and says
    # so with `redundancyMixed: true` in the same body: the processor
    # stays at Mixed even where this write leaves its cards agreeing. One
    # request, one undo step. Checked first, so a refusal writes nothing.
    if 'redundancyMixed' in data:
        why = _check_redundancy_mixed(proc, data.get('redundancyMixed'))
        if why:
            return jsonify({'error': why}), 400
    # `clearBackups`: the hand-picked backup of each port listed goes, in
    # one edit - a card's or a box's Clear forgets the picks in its range
    # with its ports (app-dock _dockClearPortPicks). Each is the per-port
    # PUT's `backup: null`, so a port with no pick is simply left as it is.
    clear_backups = data.get('clearBackups')
    if 'clearBackups' in data and (
            not isinstance(clear_backups, list)
            or any(isinstance(n, bool) or not isinstance(n, int) or n < 1
                   for n in clear_backups)):
        return jsonify({'error': 'clearBackups must be a list of port '
                                 'numbers'}), 400
    # The redundancy fields are validated, not allow-listed: a mode the
    # catalog does not know, a partner that cannot mirror this card, or a
    # vendor-fixed pairing are all refused with the reason, never stored.
    if 'redundancyMode' in data:
        why = _set_redundancy_mode(card, data.get('redundancyMode') or '')
        if why:
            return jsonify({'error': why}), 400
    if 'backupCardId' in data:
        why = _set_backup_card(card, card_id, data.get('backupCardId') or '')
        if why:
            return jsonify({'error': why}), 400
    # Data snakes and port home runs (2026-09-06): the card's own stores,
    # validated against the sockets it resolves to, before anything else in
    # the body is written - a refused cable leaves the name and mode alone.
    why = _take_cable_store(card, data, card_id)
    if why:
        return jsonify({'error': why}), 400
    changed = _apply(card, data, ('name', 'portLabelTemplate',
                                  'returnLabelTemplate', 'mode'))
    for key in ('redundancyMode', 'backupCardId', 'snakes', 'portCables'):
        if key in data:
            changed[key] = card.get(key)
    if 'clearBackups' in data:
        for number in clear_backups:
            _set_port_backup(card, card_id, number, None)
        changed['clearBackups'] = list(clear_backups)
    if 'redundancyMixed' in data and proc.get('redundancy'):
        _set_redundancy_mixed(proc, data.get('redundancyMixed'))
        changed['redundancyMixed'] = proc.get('redundancyMixed', False)
    if 'ethernetPorts' in data:
        _store_ethernet_ports(card, data.get('ethernetPorts'))
        changed['ethernetPorts'] = card.get('ethernetPorts') or []
    if before is not None:
        # A mode can put one screen across cards that cannot load it
        # together (an enhanced H_4xfiber in Copy beside one in Backup):
        # refused, and the card is put back as it was.
        state = app.current_project.get(assignment.STATE_KEY) or {}
        why = assignment.mix_refusal(before, state, _processors(),
                                     dict(state, pins=switch['pinsAfter']))
        if why:
            app.current_project['processors'] = before
            return jsonify({'error': why}), 409
    extra = None
    if 'mode' in data:
        extra = _follow_switch(proc, switch, _switched_text(proc, card),
                               mirrors)
        # A mode can halve the card (H_4xfiber independent → copy/backup):
        # cables on sockets that no longer exist go with them, and so do
        # the boxes' - a box's span follows the card's count.
        catalog.prune_cable_store(card, _port_numbers(card_id))
        for cvt in card.get('cvts') or []:
            catalog.prune_cable_store(
                cvt, _port_numbers(card_id, cvt.get('id')))
    # A blank template is the ABSENCE of one, on either side. The primary
    # falls back to the built-in {name}-#, the return to the derived return
    # (derive_return_label) - rung two of its ladder stepping aside. Deleted rather than stored empty,
    # the same as a cleared port name: an untemplated card is the normal
    # state of every card and must leave nothing behind in the saved file.
    for key in ('portLabelTemplate', 'returnLabelTemplate'):
        if key in data and not (card.get(key) or '').strip():
            card.pop(key, None)
    log_event('processor_card_update', {'id': card_id, 'name': card.get('name'),
                                        'changed': list(changed),
                                        'diff': log_diff.diff(logged_before, card)})
    return _state(extra=extra)


@processors_bp.route('/api/processors/<processor_id>/cards/<card_id>/ports/<int:number>',
                     methods=['PUT'])
def update_card_port(processor_id, card_id, number):
    """Name one port by hand. A blank hands it back to the card's template.

    Per PORT rather than per card, and on the card rather than on the screen,
    because a port is a socket on a machine: it keeps its name when the wall in
    front of it is renumbered, moved to another screen or deleted. This is the
    only override an assigned port has - the screen's own portLabelOverrides no
    longer reach one - so it is deliberately a plain PUT that any port row can
    make, not a mode anyone has to find.

    `returnName` names the port's RETURN end the same way - the redundancy run
    that leaves this socket and comes back to it. A blank hands it back to the
    derived return (derive_return_label: P1-1 back as R1-1, SR-1 back as
    SR-1R). Either field alone is a valid PUT; a PUT carrying
    neither would silently do nothing, so it is refused instead.
    """
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    card = _find_card(proc, card_id)
    if not card:
        return jsonify({'error': 'Card not found'}), 404
    if number < 1:
        return jsonify({'error': 'Port numbers start at 1'}), 400
    data = request.json or {}
    if 'name' not in data and 'returnName' not in data \
            and 'backup' not in data and 'plug' not in data:
        return jsonify({'error': 'name, returnName, backup or plug is '
                                 'required'}), 400
    # `plug`: where this one port plugs in, 'card' (the card's own RJ45) or
    # 'box' (the breakout box on the OPT carrying it) - plugChoice devices
    # only (the MX40 Pro, the H_16xRJ45+2xfiber). Refused with the reason
    # where there is no choice to make.
    if 'plug' in data:
        device = catalog.get_device(card.get('deviceId')) or {}
        plug = data.get('plug')
        if plug not in ('card', 'box'):
            return jsonify({'error': "plug must be 'card' or 'box'"}), 400
        rport = next((p for p in (_resolved_card(card_id) or {})
                      .get('ports') or [] if p.get('number') == number), None)
        why = _check_ethernet_ports(card, device, [number], proc)
        if not why and not (rport and rport.get('plug')):
            why = i18n.say('Port {port} of {card} has no breakout box carrying '
                           'it, so it plugs in at the card only.', port=number,
                           card=catalog.card_display_name(card, proc))
        if why:
            return jsonify({'error': why}), 400
    # `backup` names the port this one's manual-mode return comes back on -
    # {'cardId', 'port'}, same card or another - and null clears it. Sparse
    # on purpose: manual mode maps only the ports somebody named.
    if 'backup' in data:
        why = _set_port_backup(card, card_id, number, data.get('backup'))
        if why:
            return jsonify({'error': why}), 400
    changed = {'card': card_id, 'port': number}
    if 'name' in data:
        stored = catalog.set_port_name(card, number, data.get('name'))
        changed['named'] = bool(stored)
    if 'returnName' in data:
        stored = catalog.set_return_port_name(card, number,
                                              data.get('returnName'))
        changed['returnNamed'] = bool(stored)
    if 'backup' in data:
        changed['backup'] = (card.get('backupPorts') or {}).get(str(number))
    if 'plug' in data:
        now = set(catalog.ethernet_ports(card))
        if data['plug'] == 'card':
            now.add(number)
        else:
            now.discard(number)
        _store_ethernet_ports(card, sorted(now))
        changed['plug'] = data['plug']
    log_event('processor_port_name', changed)
    return _state()


@processors_bp.route('/api/processors/<processor_id>/cards/<card_id>/cvts', methods=['POST'])
def add_cvt(processor_id, card_id):
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    card = _find_card(proc, card_id)
    if not card:
        return jsonify({'error': 'Card not found'}), 404
    data = request.json or {}
    device_id = data.get('deviceId')
    # The new box's input switch (update_cvt's `inputs`): a CVT4K-S may go
    # on ONE OPT where only one is free - "+ Box" and the gear's picker
    # send inputs: 1 then. Absent or null is the nameplate's count.
    inputs = data.get('inputs')
    box_device = catalog.get_device(device_id)
    if inputs is not None and box_device:
        why = catalog.box_inputs_refusal(box_device, inputs)
        if why:
            return jsonify({'error': why}), 400
    # A card has a fixed number of trunks and nothing can add one, so a box
    # with no trunk left is refused rather than drawn and flagged. This is the
    # one place in the feature that blocks instead of reporting: an
    # over-subscribed CARD is a real situation with a real answer, but a box
    # hung on a trunk that does not exist is not a situation at all.
    ok, why = catalog.can_add_cvt(card, device_id, inputs)
    if not ok:
        return jsonify({'error': why}), 400
    # A BOX PUT STRAIGHT ON A COPY OPT (`trunk`, 0-based), its primary OPT
    # left empty: the unit's own Ethernet ports are the primaries and the
    # box backs them up or mirrors them (owner, 2026-11-02: "you could use
    # 16 ports on processor and then opt 3/4 for 16 ports of backup/copy").
    # Only onto the copy OPTs the resolved card offers (copyTrunksOpen),
    # every OPT the box takes among them; the box holds that OPT
    # (held_trunk) the way a box on a box-fed card holds its own.
    trunk = data.get('trunk')
    if trunk is not None:
        rcard = _resolved_card(card_id) or {}
        open_ = set(rcard.get('copyTrunksOpen') or [])
        takes = (inputs if inputs is not None
                 else catalog.default_inputs(box_device or {})) or 1
        if isinstance(trunk, bool) or not isinstance(trunk, int) \
                or not all(t in open_ for t in range(trunk, trunk + takes)):
            return jsonify({'error': 'That box cannot go on that copy '
                                     'output.'}), 400
    cvt = catalog.new_cvt(device_id, _next_seq(), data.get('name', ''))
    if not cvt:
        return jsonify({'error': i18n.say('Unknown device: {device}',
                                          device=device_id)}), 400
    # Stored only where it differs from what the box runs on by default
    # (store_box_inputs): absent is the nameplate, or an RS12's one fiber.
    catalog.store_box_inputs(cvt, box_device, inputs)
    if trunk is not None:
        cvt['trunk'] = trunk
    card.setdefault('cvts', []).append(cvt)
    # NOVASTAR'S DEFAULT IS A PAIR: a primary box and a backup box, unit to
    # unit, whenever the card's mode has trunks backing other trunks - and a
    # DEFAULT is all it is. `pair: false` declines it up front, deleting the
    # backup box undoes it afterwards, and the backup rides its primary's
    # backup trunk (resolve_card) so the pair really is one set of ports
    # twice. default_backup_pair names the one vendor this is documented for;
    # Brompton pairs the fixed way it pairs, and Megapixel gets no default.
    # A BOX ON A COPY OPT OF A PER-BOX MODE (the MX40 Pro's 20-port: OPT 3/4
    # are "the copy channel" of OPT 1/2) is a Mirror or a Backup - owner,
    # 2026-10-30, "Either, you pick" - and the add says which (`copyRole`;
    # the client asks before it sends). Absent is Backup, what such a box
    # always was.
    role = data.get('copyRole')
    if role is not None and role not in ('mirror', 'backup'):
        card['cvts'].remove(cvt)
        return jsonify({'error': "copyRole must be 'mirror' or 'backup'"}), 400
    backup_id = None
    # A box that lands on a BACKUP trunk is a backup already: with every
    # primary trunk taken, the next box resolves onto the first free backup
    # OPT and backs up what is there (a CVT4K-S on OPT 5-6 of an enhanced
    # card behind two CVT10s). Its default pair would be a backup of a
    # backup - a box no strip of the tray drew, which the user could neither
    # see nor remove (beta.4 QA) - so a box that landed there gets none.
    landed = next((b for b in (_resolved_card(card_id) or {}).get('cvts')
                   or [] if b.get('id') == cvt['id']), {})
    on_backup = bool(landed.get('backupOf') or landed.get('duplicateOf')
                     or landed.get('copyRole') == 'backup')
    if trunk is None and not on_backup and data.get('pair') is not False \
            and catalog.default_backup_pair(card):
        ok_backup, _why = catalog.can_add_cvt(card, device_id, inputs)
        if ok_backup:
            backup = catalog.new_cvt(device_id, _next_seq(), '')
            if role == 'mirror':
                # The pair's second box rides the same copy OPT, as a
                # mirror of the first rather than its backup.
                backup['copyOf'] = cvt['id']
                backup['copyRole'] = 'mirror'
            else:
                backup['backupOf'] = cvt['id']
            # The backup is the same box on the same inputs.
            if 'inputs' in cvt:
                backup['inputs'] = cvt['inputs']
            card['cvts'].append(backup)
            backup_id = backup['id']
    elif role == 'mirror':
        cvt['copyRole'] = 'mirror'
    # A role only means something on a copy OPT: one that landed on a
    # primary keeps no copyRole.
    if role == 'mirror':
        rbox = {b['id']: b for b in (_resolved_card(card_id) or {})
                .get('cvts') or []}
        for raw in card['cvts']:
            if raw.get('copyRole') and not (rbox.get(raw['id']) or {}) \
                    .get('copyRoleChoice'):
                raw.pop('copyRole', None)
    log_event('processor_cvt_add', {'card': card_id, 'device': device_id,
                                    'inputs': cvt.get('inputs'),
                                    'backup': backup_id,
                                    'copyRole': role})
    return _state(201)


def _unit_words():
    """'feet' or 'meters': the open show's cable unit, as a refusal says
    what a length is typed in. A length is stored as the number typed, in
    the show's unit, whatever its key is called (`ft`, `fiberFt`)."""
    return catalog.cable_unit_words(app.cable_unit())


def _by_unit(feet, meters):
    """The refusal for a feet show, or the one for a meters show."""
    return meters if _unit_words() == 'meters' else feet


def _ft_not_a_number():
    return _by_unit(i18n.say('ft must be a number of feet.'),
                    i18n.say('ft must be a number of meters.'))


def _take_fiber(cvt, data):
    """Validate and store a breakout box's fiber fields from a PUT body:
    `fiberType` (a string; blank clears) and `fiberFt` (a finite number in
    the show's cable unit, 0 or more; null / blank clears). Returns the
    refusal, or None."""
    if 'fiberType' in data:
        value = data.get('fiberType')
        if value is not None and not isinstance(value, str):
            return i18n.say('Fiber type must be text')
        text = (value or '').strip()
        if text:
            cvt['fiberType'] = text
        else:
            cvt.pop('fiberType', None)
    if 'fiberFt' in data:
        value = data.get('fiberFt')
        if value is None or (isinstance(value, str) and not value.strip()):
            cvt.pop('fiberFt', None)
        else:
            why = _by_unit(
                i18n.say('Fiber length must be a number of feet, 0 or more'),
                i18n.say('Fiber length must be a number of meters, 0 or more'))
            if isinstance(value, bool):
                return why
            try:
                ft = float(value)
            except (TypeError, ValueError):
                return why
            if not math.isfinite(ft) or ft < 0:
                return why
            if ft == 0:
                cvt.pop('fiberFt', None)
            else:
                cvt['fiberFt'] = int(ft) if ft == int(ft) else ft
    return None


def _set_copy_role(cvt, role):
    """Make a box on a copy OPT a Mirror or a Backup. The pair link follows
    the role: a Mirror rides its primary's copy OPT as its copy (copyOf), a
    Backup as its backup (backupOf)."""
    mate = cvt.pop('backupOf', None) or cvt.pop('copyOf', None)
    if role == 'mirror':
        cvt['copyRole'] = 'mirror'
        if mate:
            cvt['copyOf'] = mate
    else:
        cvt.pop('copyRole', None)
        if mate:
            cvt['backupOf'] = mate


@processors_bp.route('/api/processors/<processor_id>/cvts/<cvt_id>', methods=['PUT'])
def update_cvt(processor_id, cvt_id):
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    card, cvt = _find_cvt(proc, cvt_id)
    if not cvt:
        return jsonify({'error': 'Breakout box not found'}), 404
    data = request.json or {}
    logged_before = log_diff.snapshot(cvt, list(data))
    # THE BOX'S INPUT SWITCH (owner, 2026-09-26: "A switch on the box"): a
    # CVT4K-S may run on ONE OPT - "each one only uses one optical port" -
    # and then carries only that OPT's share, 8 of its 16 (box_trunks_in,
    # _cvt_port_count). 1 or the nameplate's trunksIn, nothing else; going
    # back up needs the trunk it gives back, so with none free the edit is
    # refused before anything is written. Checked first, applied with the
    # other plain fields below; the links past the new count (OPT 2, OPT 4)
    # go in _state's settle_fiber, in this same request.
    inputs = None
    if 'inputs' in data:
        box_device = catalog.get_device(cvt.get('deviceId')) or {}
        inputs = data.get('inputs')
        why = catalog.box_inputs_refusal(box_device, inputs)
        if why:
            return jsonify({'error': why}), 400
        more = inputs - catalog.box_trunks_in(cvt, box_device)
        if more > 0:
            card_device = catalog.get_device(card.get('deviceId')) or {}
            trunks = card_device.get('trunks') or 0
            free = trunks - catalog.trunks_used(card)
            if more > free:
                said = {'box': box_device.get('name', i18n.say('This box')),
                        'n': inputs, 'free': free, 'trunks': trunks,
                        'unit': card_device.get('name', i18n.say('This card'))}
                labels = catalog.box_input_labels(box_device) or {}
                if labels.get(inputs):
                    # A switch whose settings have names (an RS12 on 20G)
                    # says them, and the unit's outputs it would take.
                    said.update(setting=labels[inputs],
                                other=labels.get(1, i18n.say('one fiber')))
                    return jsonify({'error': (
                        i18n.say('{box} on {setting} takes {n} outputs, and '
                                 '{unit} has {free} output free. Remove a box '
                                 'or set another to {other} first.', **said)
                        if free > 0 else
                        i18n.say('{box} on {setting} takes {n} outputs, and '
                                 'both outputs on {unit} are used. Remove a '
                                 'box or set another to {other} first.', **said)
                        if trunks == 2 else
                        i18n.say('{box} on {setting} takes {n} outputs, and '
                                 'all {trunks} outputs on {unit} are used. '
                                 'Remove a box or set another to {other} '
                                 'first.', **said))}), 400
                said['setting'] = catalog.box_input_word(box_device)
                return jsonify({'error': (
                    i18n.say('{box} on {n} {setting} takes {n} trunks, and '
                             '{unit} has {free} free. Free a trunk first.',
                             **said)
                    if free > 0 else
                    i18n.say('{box} on {n} {setting} takes {n} trunks, and '
                             'both trunks on {unit} are used. Free a trunk '
                             'first.', **said)
                    if trunks == 2 else
                    i18n.say('{box} on {n} {setting} takes {n} trunks, and all '
                             '{trunks} trunks on {unit} are used. Free a trunk '
                             'first.', **said))}), 400
        if not more:
            inputs = None       # it runs on that many already
    # The switch changes the box's footprint the way another model does, so
    # the boxes after it close up or make room with everything on them, and
    # it is refused for the same reasons (model_swap): no room for them, a
    # locked screen it would unplug or move.
    if inputs is not None:
        trial, why = model_swap.inputs_plan(
            app.current_project, proc, cvt_id, inputs, _locked_layers)
        if why and model_swap.is_locked_reason(why):
            return jsonify({'error': why, 'locked': True}), 409
        if why:
            return jsonify({'error': i18n.say(
                '{box} on {setting}: {why}', why=why,
                box=box_device.get('name', i18n.say('This box')),
                setting=model_swap.inputs_text(box_device, inputs))}), 400
        # And a switch set back to fewer links (an RS12 from 20G to 10G:
        # one fiber now carries all twelve ports) is held to its link the
        # way a placement is (port_assignment.link_cap_change_refusal), off
        # the screens the client sends with the change. Refused, never
        # warned.
        if isinstance(data.get('screens'), list):
            before_procs = app.current_project.get('processors') or []
            found = assignment.link_cap_change_refusal(
                before_procs,
                [trial['proc'] if p is proc else p for p in before_procs],
                data.get('screens'),
                app.current_project.get(assignment.STATE_KEY) or {},
                {'pins': trial['pinsAfter']})
            if found:
                return jsonify({'error': found['error'], 'linkCap': True,
                                'toast': found['toast']}), 409
    # MIRROR OR BACKUP, per box on a copy OPT of a per-box mode (the MX40
    # Pro's 20-port OPT 3/4, owner 2026-10-30: "Either, you pick"). Checked
    # against the box as it resolves now; refused where there is no choice.
    role = None
    if 'copyRole' in data:
        role = data.get('copyRole')
        if role not in ('mirror', 'backup'):
            return jsonify({'error': "copyRole must be 'mirror' or "
                                     "'backup'"}), 400
        rbox = next((b for b in (_resolved_card(card.get('id')) or {})
                     .get('cvts') or [] if b.get('id') == cvt_id), {})
        if not rbox.get('copyRoleChoice'):
            return jsonify({'error': i18n.say(
                '{box} is not on a copy OPT that picks Mirror or Backup per '
                'box.', box=rbox.get('displayTitle')
                or i18n.say('This box'))}), 400
    switch = None
    if role is not None or 'mode' in data:
        def switch_box(trial_card):
            box = next(b for b in trial_card['cvts'] if b.get('id') == cvt_id)
            if 'mode' in data:
                box['mode'] = data.get('mode')
            if role is not None:
                _set_copy_role(box, role)

        switch = model_swap.switch_plan(app.current_project, proc,
                                        card.get('id'), switch_box)
        why = model_swap.locked_reason(app.current_project, switch,
                                       _locked_layers)
        if why:
            return jsonify({'error': why, 'locked': True}), 409
        mirrors = _mirrors_before()
    # The box's snakes and port home runs, against the sockets IT delivers
    # (2026-09-06). Same door as the card's, same refusals.
    why = _take_cable_store(cvt, data, card.get('id'), cvt_id)
    if why:
        return jsonify({'error': why}), 400
    # The box's fiber trunk (2026-09-07: "we need to add fiber types when
    # cvt's or similar are used"): what the fiber is (free text, the GEAR
    # LIST's words offered) and how long its home run is, in the show's
    # cable unit. Both are facts about THIS box, so they live on its record
    # and ride resolve_card out to the dock, the pull list and the binder. A
    # length must be a number, 0 or more; blank / null clears either field.
    why = _take_fiber(cvt, data)
    if why:
        return jsonify({'error': why}), 400
    # Where the box physically sits (2026-09-07: "We need to be able to put
    # CVT's or processor's at beach locations so they can be accounted for
    # on the pull sheets"). Free text, the same field a distro carries;
    # blank / null clears it and leaves no key behind. The pull list files
    # every row the box produces - the data cables of the ports it
    # delivers, its fiber trunk, its own "CVT4K-S EA" line - under this
    # name, matched case-blind against the screen groups.
    if 'location' in data:
        value = data.get('location')
        if value is not None and not isinstance(value, str):
            return jsonify({'error': 'Location must be text'}), 400
        text = (value or '').strip()
        if text:
            cvt['location'] = text
        else:
            cvt.pop('location', None)
    # Beaches (2026-09-08): the box sits on one of the project's beaches -
    # picked, never typed. null / blank clears and leaves no key; an id
    # that names no beach is refused. Setting a beach retires a typed
    # location left on the record (the beach is where the box is now).
    if 'beachId' in data:
        value = data.get('beachId')
        if value is None or value == '':
            cvt.pop('beachId', None)
        elif not isinstance(value, str) or not app._find_beach(app.current_project, value):
            return jsonify({'error': 'Unknown beach'}), 400
        else:
            cvt['beachId'] = value
            cvt.pop('location', None)
    changed = _apply(cvt, data, ('name', 'portLabelTemplate',
                                 'returnLabelTemplate', 'mode'))
    for key in ('fiberType', 'fiberFt', 'location', 'beachId'):
        if key in data:
            changed[key] = cvt.get(key)
    if role is not None:
        # The sockets it delivered move with the role, so its port cables go.
        # A box straddling a main OPT and its copy (spansCopy) keeps its
        # main sockets, and their cables, whichever its copy input carries.
        straddle = bool(rbox.get('spansCopy'))
        _set_copy_role(cvt, role)
        if not straddle:
            cvt.pop('portCables', None)
        changed['copyRole'] = role
    for key in ('snakes', 'portCables'):
        if key in data:
            changed[key] = cvt.get(key)
    extra = None
    if switch:
        title = next((b.get('displayTitle') for b in
                      (_resolved_card(card.get('id')) or {}).get('cvts') or []
                      if b.get('id') == cvt_id), '') or i18n.say('the box')
        extra = _follow_switch(
            proc, switch,
            i18n.say('Changed the mode of {name}.', name=title) if not role
            else i18n.say('Set {name} to Mirror.', name=title)
            if role == 'mirror'
            else i18n.say('Set {name} to Backup.', name=title), mirrors)
    if 'mode' in data:
        catalog.prune_cable_store(cvt, _port_numbers(card.get('id'), cvt_id))
    # Same clearing rule as the card's, for the same reason: a blank hands
    # either template back to what it derives from, and stores nothing.
    for key in ('portLabelTemplate', 'returnLabelTemplate'):
        if key in data and not (cvt.get(key) or '').strip():
            cvt.pop(key, None)
    # The input switch last, on the record as it now is: the change is one
    # with a box's model change (model_swap.apply). Stored only where it
    # differs from the box's default (store_box_inputs): absent is the
    # nameplate, or an RS12's one fiber, so a box saved before the setting
    # reads as it did.
    if inputs is not None:
        mirrors = _mirrors_before()
        report = model_swap.apply(app.current_project, proc, cvt_id,
                                  box_device, _next_seq, inputs)
        cvt = _find_cvt(proc, cvt_id)[1]
        changed['inputs'] = inputs
        extra = dict(extra or {}, **_swap_reply(
            report, cvt_id, mirrors, 'processor_box_inputs'))
    log_event('processor_cvt_update', {'id': cvt_id, 'name': cvt.get('name'),
                                       'changed': list(changed),
                                       'diff': log_diff.diff(logged_before, cvt)})
    return _state(extra=extra)


def _take_box_off(card, cvt, rcard):
    """Take this box's record off its card; `rcard` is the card resolved
    before it went. In place."""
    # The survivors keep their trunks (hold_box_trunks): on a box-fed
    # device the box IS the trunk's sockets, so C must not slide down onto
    # B's trunk when B goes - B's sockets are gone, C's stay 21-30, and a
    # box added later takes the empty trunk.
    if rcard.get('boxFed'):
        catalog.hold_box_trunks(card, rcard)
    card['cvts'].remove(cvt)
    # A backup whose primary is gone is just a box again. Left pointing at a
    # deleted id, it would jump back onto a backup trunk the moment an id was
    # ever reused - so the link goes with the thing it named.
    for other in card['cvts']:
        if other.get('backupOf') == cvt.get('id'):
            other.pop('backupOf', None)
        if other.get('copyOf') == cvt.get('id'):
            other.pop('copyOf', None)


@processors_bp.route('/api/processors/<processor_id>/cvts/<cvt_id>', methods=['DELETE'])
def delete_cvt(processor_id, cvt_id):
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    card, cvt = _find_cvt(proc, cvt_id)
    if not cvt:
        return jsonify({'error': 'Breakout box not found'}), 404
    # What the box was called and which sockets it delivered, read off the
    # resolved tree BEFORE it goes - the title (trunk letter included) is
    # what the reply calls it, and the span is what the pins below pointed
    # into.
    rcard = _resolved_card(card.get('id')) or {}
    rbox = next((b for b in rcard.get('cvts') or [] if b.get('id') == cvt_id),
                {})
    box_title = rbox.get('displayTitle') or rbox.get('name') \
        or rbox.get('deviceName') or cvt.get('deviceId') or cvt_id
    # A locked screen on the box, or on one that would slide up into its
    # place, refuses the removal before anything is written.
    trial = model_swap.removal_plan(app.current_project, proc, cvt_id)
    why = model_swap.locked_reason(app.current_project, trial, _locked_layers)
    if why:
        return jsonify({'error': why, 'locked': True}), 409
    # ...and so does one whose backup, or whose mirror's source, is on it.
    refusal = _removal_locked(
        lambda procs: _take_box_off(
            *_find_cvt(next(p for p in procs if p.get('id') == processor_id),
                       cvt_id), rcard), 'box')
    if refusal:
        return refusal
    mirrors = _mirrors_before()
    snakes = snakes_before()
    # The survivors keep their trunks (hold_box_trunks): on a box-fed
    # device B's sockets are gone and C's stay 21-30. On a unit with ports
    # of its own the boxes after it slide up with everything on them. The
    # Fiber Plan's ends on the box's outputs go with it.
    report = model_swap.remove_box(app.current_project, proc, trial)
    # The box's links - its backup unit's included - went with its record;
    # the cables it was the last user of - TAC, MTP or opticalCON - go in
    # _state (settle_fiber).
    # ON A BOX-FED DEVICE THE BOX'S SOCKETS GO WITH IT. The SX40 and the
    # HELIOS Standard have no ports outside a box (the 2026-09-24 ruling:
    # "SX40's can't use ports outside of an XD box"), so once the box is
    # gone resolve_card lists only the surviving boxes' sockets, and every
    # pin that pointed into the removed span is dropped with it - those
    # screen ports are unplaced again, and the reply says which, so the
    # tray can say so too. Undo (the whole-project PUT) brings the box and
    # its pins back together. A unit with ports of its own keeps them, on
    # its RJ45s of the same numbers, and the reply says so; only where a box
    # that slid up gives that number now does a screen come off.
    dropped = list(report['pins'])
    if rcard.get('boxFed'):
        dropped += assignment.prune_pins_off_sockets(
            app.current_project, card.get('id'), _port_numbers(card.get('id')))
    gone = _let_mirrors_go(mirrors)
    _snakes_off_removed(snakes)
    log_event('processor_cvt_delete', {
        'id': cvt_id, 'box': box_title, 'droppedPins': _pin_log(dropped),
        'moved': report['boxesMoved'],
        'fiberEnds': [list(e) for e in report['endsOff']]})
    what = i18n.say('Removed box {name}', name=box_title)
    extra = _pins_released(what, dropped, gone) or {}
    if report['said']:
        extra['note'] = i18n.chain(
            extra.get('note') or what, '.',
            *(t for said in report['said'] for t in (' ', said)))
    if report['pinsMoved']:
        extra['portAssignments'] = app.current_project.get(
            assignment.STATE_KEY)
    return _state(extra=extra or None)


@processors_bp.route(
    '/api/processors/<processor_id>/cards/<card_id>/box-order',
    methods=['POST'])
def put_boxes_in_order(processor_id, card_id):
    """The gear's "Put boxes in list order" (box_order)."""
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    if not _find_card(proc, card_id):
        return jsonify({'error': 'Card not found'}), 404
    report, why, locked = box_order.put_in_order(app.current_project, card_id,
                                                 _locked_layers)
    if why:
        return jsonify(dict({'error': why},
                            **({'locked': True} if locked else {}))), 409
    log_event('processor_box_order', {
        'id': card_id, 'moved': report['boxes'],
        'fiberEnds': [list(e) for e in report['endsOff']]},
        msg=report['note'])
    extra = {'note': report['note']}
    if report['pinsMoved']:
        extra['portAssignments'] = app.current_project.get(
            assignment.STATE_KEY)
    return _state(extra=extra)


def _drop_card_pins(card_ids):
    """Drop every pin on the cards `card_ids` names - cards that are gone
    (a processor removed, a slot emptied or re-carded). In place; returns
    the pins dropped. A pin left on a dead card kept its screen port
    reading "pinned to a card that is no longer in this project" until
    somebody pressed Release pin on it, one port at a time."""
    dropped = []
    for card_id in card_ids:
        if card_id:
            dropped += assignment.prune_pins_off_sockets(
                app.current_project, card_id, ())
    return dropped


def _mirrors_before():
    """What the mirror screens stand on, read before a removal takes the
    hardware away: the pins, the cards in a copy mode, and the sources whose
    copies have somewhere to plug in (_let_mirrors_go)."""
    pins = assignment.pins_of(app.current_project)
    return {'pins': pins,
            'copyCards': assignment.copy_card_ids(_processors()),
            'landed': assignment.mirror_sources_landed(_processors(), pins)}


def _let_mirrors_go(before, copies=True):
    """The mirror screens a removal unplugged go with it, in the same
    request and so the same undo step: the source's feed taken away (owner,
    2026-11-01: "If the card is unplugged from the FIRST (source) screen,
    the copy screen unplugs too") and the copy's own last socket taken away
    ("Unplugging only the copy screen just removes the copy"; `copies`
    False where the hardware is still there). A locked mirror stays. Returns
    [(mirror name, source name)] for the note."""
    project = app.current_project
    pins = assignment.pins_of(project)
    source_gone = assignment.mirrors_unplugged(
        project, None, before['pins'], pins, copy_cards=before['copyCards'])
    copy_gone = [l for l in assignment.mirrors_off_their_sockets(
        project, _processors(), pins, before['landed'] if copies else ())
        if not any(l is s for s in source_gone)]
    names = {str(l.get('id')): (l.get('name') or f'Screen {l.get("id")}')
             for l in project.get('layers') or [] if isinstance(l, dict)}
    gone = []
    for layers, why in ((source_gone, 'source_unplugged'),
                        (copy_gone, 'copy_unplugged')):
        for layer in layers:
            gone.append((names.get(str(layer.get('id'))),
                         names.get(str(layer.get('dataMirrorOf')))))
            clear_mirror(layer, why)
    return gone


def _pin_log(dropped):
    return [{'layerId': p['layerId'], 'index': p['index'],
             'cardId': p['cardId'], 'port': p['port']} for p in dropped]


def _pins_released(what, dropped, mirrors=()):
    """The reply's `extra` for an edit that dropped pins or let mirrors go
    (_let_mirrors_go), None for one that did neither. The note says what
    went, which screen ports it let go of and which mirrors stopped; the
    pruned state rides the reply so the client's project copy (and the undo
    snapshot it takes off it) carries the pins as the server now holds
    them, not the ones it had a moment ago. Undo (the whole-project PUT of
    the prior snapshot) puts hardware, pins and mirrors back together."""
    if not dropped and not mirrors:
        return None
    stopped = [i18n.say('{name} no longer mirrors {source}', name=name,
                        source=source) for name, source in mirrors]
    if not dropped:
        return {'note': i18n.say('{what}: {mirrors}', what=what,
                                 mirrors=stopped)}
    note = _pins_released_note(what, dropped)
    return {
        'note': i18n.say('{what}, and {mirrors}', what=note, mirrors=stopped)
        if stopped else note,
        'portAssignments': app.current_project.get(assignment.STATE_KEY),
    }


def _pins_released_note(what, dropped):
    """'Removed box XD B: 3 ports of LEFT are unplaced again':
    one clause per screen, in the order their pins came off, each screen
    called by the name on its layer."""
    names = {str(l.get('id')): (l.get('name') or f'Screen {l.get("id")}')
             for l in app.current_project.get('layers') or []
             if isinstance(l, dict) and l.get('id') is not None}
    counts = {}
    for pin in dropped:
        counts[pin['layerId']] = counts.get(pin['layerId'], 0) + 1
    parts = [i18n.sayn('{n} port of {screen}', '{n} ports of {screen}', n,
                       screen=names.get(layer_id, f'Screen {layer_id}'))
             for layer_id, n in counts.items()]
    return i18n.sayn('{what}: {ports} is unplaced again',
                     '{what}: {ports} are unplaced again', len(dropped),
                     what=what, ports=parts)


# ── Show snakes ───────────────────────────────────────────────────────────
#
# "Any sockets, any device" (2026-09-09). A snake holds members - (device,
# socket) pairs - and lives on the project, so one loom can carry a card's
# A-1..A-4 and its backup box's B-1..B-4 together. The rules are the cable
# stores': validated, never allow-listed, every refusal names its reason and
# stores nothing; every answer is the whole resolved state, so one gesture is
# one request and one undo step.


def _take_snake_members(data, snake_id=None):
    """Check a body's `members` against the tree, or say why not."""
    devices, _delivers = _snake_devices()
    taken = catalog.snake_sockets_taken(app.current_project, snake_id)
    return catalog.check_snake_members(data.get('members'), devices, taken)


def _check_snake_cable(data):
    """The snake's own length and plug, checked the way a port cable is."""
    if 'ft' in data and data['ft'] not in (None, ''):
        try:
            ft = float(data['ft'])
        except (TypeError, ValueError):
            return _ft_not_a_number()
        if ft != ft or ft < 0 or ft in (float('inf'), float('-inf')):
            return i18n.say('ft must be a non-negative number.')
    conn = data.get('connector')
    ids = catalog.data_cable_connector_ids()
    if 'connector' in data and conn not in (None, '') and conn not in ids:
        return i18n.say('unknown connector {connector}: one of {ids}, or null '
                        'to follow the port.', connector=repr(conn),
                        ids=', '.join(sorted(ids)))
    if 'name' in data and data.get('name') is not None \
            and not isinstance(data.get('name'), str):
        return i18n.say('name must be text.')
    return None


@processors_bp.route('/api/snakes', methods=['POST'])
def add_snake():
    """Form one snake of the members given - sockets from as many cards and
    boxes as the gesture gathered."""
    data = request.json or {}
    why = _check_snake_cable(data) or _take_snake_members(data)
    if why:
        return jsonify({'error': why}), 400
    devices, _delivers = _snake_devices()
    snake = catalog.store_show_snake(app.current_project, data, devices,
                                     _next_seq)
    log_event('snake_add', {'id': snake['id'],
                            'members': len(snake['members'])})
    return _state(201)


@processors_bp.route('/api/snakes/loosen', methods=['POST'])
def loosen_snake_members():
    """Take the members given out of whatever snakes hold them, in ONE
    request: the sheet's "Unsnake" can check sockets on several devices and
    so touch several snakes, and one gesture has to be one undo step. An
    emptied snake goes with its last member. A member no snake holds is
    quietly nothing - unsnaking a loose socket is not an error.

    A static rule, so it is matched ahead of /api/snakes/<snake_id>.
    """
    data = request.json or {}
    members = data.get('members')
    if not isinstance(members, list):
        return jsonify({'error': 'members must be a list of '
                                 '{kind, id, socket}.'}), 400
    drop = set()
    for raw in members:
        if not isinstance(raw, dict):
            continue
        try:
            drop.add((raw.get('kind'), raw.get('id'), int(raw.get('socket'))))
        except (TypeError, ValueError):
            continue
    out = []
    for snake in catalog.show_snakes(app.current_project):
        kept = [m for m in snake.get('members') or []
                if (m.get('kind'), m.get('id'), m.get('socket')) not in drop]
        if not kept:
            continue
        snake['members'] = kept
        out.append(snake)
    if out:
        app.current_project['snakes'] = out
    else:
        app.current_project.pop('snakes', None)
    log_event('snake_loosen', {'members': len(drop)})
    return _state()


@processors_bp.route('/api/snakes/<snake_id>', methods=['PUT'])
def update_snake(snake_id):
    """Rename / re-length / re-plug one snake, and set its members where the
    body carries them. One snake, wherever it was edited from."""
    snake = _find_snake(snake_id)
    if not snake:
        return jsonify({'error': 'Snake not found'}), 404
    data = request.json or {}
    why = _check_snake_cable(data)
    if not why and 'members' in data:
        why = _take_snake_members(data, snake_id)
    if why:
        return jsonify({'error': why}), 400
    devices, _delivers = _snake_devices()
    logged_before = log_diff.snapshot(snake, list(data))
    catalog.store_show_snake(app.current_project, data, devices, _next_seq,
                             snake)
    log_event('snake_update', {'id': snake_id, 'name': snake.get('name'),
                               'changed': list(data),
                               'diff': log_diff.diff(logged_before, snake)})
    return _state()


@processors_bp.route('/api/snakes/<snake_id>/members', methods=['PUT'])
def set_snake_members(snake_id):
    """The whole membership of one snake at once - the bulk door the sheet's
    check + Snake and the tray's sweep both write through when they are
    adding to a snake that already exists."""
    snake = _find_snake(snake_id)
    if not snake:
        return jsonify({'error': 'Snake not found'}), 404
    data = request.json or {}
    why = _take_snake_members(data, snake_id)
    if why:
        return jsonify({'error': why}), 400
    devices, _delivers = _snake_devices()
    catalog.store_show_snake(app.current_project, {'members':
                                                   data.get('members')},
                             devices, _next_seq, snake)
    log_event('snake_members', {'id': snake_id,
                                'members': len(snake['members'])})
    return _state()


@processors_bp.route('/api/snakes/<snake_id>', methods=['DELETE'])
def delete_snake(snake_id):
    """Unsnake the whole loom: the sockets stay where they are, and each
    keeps the portCables entry it had - what was its extension off the
    snake reads as its own home run again."""
    snake = _find_snake(snake_id)
    if not snake:
        return jsonify({'error': 'Snake not found'}), 404
    app.current_project['snakes'] = [
        s for s in catalog.show_snakes(app.current_project)
        if s.get('id') != snake_id]
    if not app.current_project['snakes']:
        app.current_project.pop('snakes', None)
    log_event('snake_delete', {'id': snake_id})
    return _state()


# ── Fiber cables ──────────────────────────────────────────────────────────
#
# TAC, MTP and opticalCON cables on the breakout boxes (2026-09-25; the
# model is processor_catalog's fiber-cable section). A cable lives on the
# show - a TAC is shared by several boxes' links - and a box's links live on
# its record. Every refusal names its reason and stores nothing; every
# answer is the whole resolved state, so one gesture is one request and one
# undo step.


def _fiber_boxes():
    return catalog.fiber_box_index(_processors(),
                                   project=app.current_project)


def _fiber_cables_by_id():
    return {c.get('id'): c for c in catalog.show_fiber_cables(
        app.current_project) if isinstance(c, dict)}


def _find_fiber_cable(cable_id):
    return _fiber_cables_by_id().get(cable_id)


def _fiber_signals():
    """The show's signals as stored (the records the routes change)."""
    return catalog.show_fiber_signals(app.current_project)


def _taken(boxes, skip=None):
    """Every strand some run holds - box links and signals - one run
    (`skip` = (owner, key)) left out."""
    return catalog.fiber_strands_taken(boxes, skip, _fiber_signals())


def _holder_words(boxes):
    return lambda held: catalog.fiber_holder_words(boxes, held,
                                                   _fiber_signals())


def _fiber_link_strands(boxes, cables, box_id, key, cable_id, strands):
    """The strands a link will take - the ones given, else the cable's next
    free ones - or the refusal. Returns (strands, why)."""
    why = catalog.check_fiber_link(boxes, cables, box_id, key, cable_id,
                                   None)
    if why:
        return None, why
    if strands is None:
        cable = cables[cable_id]
        need = catalog.fiber_link_need(boxes[box_id]['raw'], cable, key)
        taken = _taken(boxes, (box_id, key))
        strands = catalog.fiber_next_free(cable, taken, need)
        if strands is None:
            # Said plainly (beta.4 QA: "TAC A has no 2 free strands left."
            # read oddly): a cable with nothing left is full; one with a
            # strand left but not the two this link needs says both.
            name = cable.get('name') or i18n.say('That cable')
            free = len(catalog.fiber_good_free(cable, taken))
            if not free:
                if cable.get('kind') == catalog.CAT_SNAKE:
                    return None, i18n.say('{fiber} is full: every channel is in use.', fiber=name)
                if catalog.fiber_bad_strands(cable):
                    return None, i18n.say('{fiber} is full: every good strand is in use.', fiber=name)
                return None, i18n.say('{fiber} is full: every strand is in use.', fiber=name)
            return None, i18n.sayn('{fiber} has {n} free strand and this link needs {need}.',
                                   '{fiber} has {n} free strands and this link needs {need}.',
                                   free, fiber=name, need=need)
    why = catalog.check_fiber_link(boxes, cables, box_id, key, cable_id,
                                   strands, signals=_fiber_signals())
    return (None, why) if why else (list(strands), None)


def _set_fiber_link(raw, key, cable_id, strands):
    """Put the link on its cable and strands. Its extension stays while the
    link stays on a TAC or an MTP - the patch at the box is the link's, so
    moving strands or picking another trunk keeps it - and goes on an
    opticalCON (settle_fiber holds the same). Its patched ends stay checked
    only while the cable and the strands are the ones that were patched."""
    links = raw.setdefault('fiberLinks', {})
    old = catalog.resolved_fiber_links(raw).get(key) or {}
    link = {'cable': cable_id, 'strands': list(strands)}
    cable = _find_fiber_cable(cable_id) or {}
    if old.get('extension') and cable.get('kind') in catalog.FIBER_STRANDED_KINDS:
        link['extension'] = old['extension']
    # the processor end's patch cable length stays with the run while it
    # starts on an MTP (settle_mtp_breakouts lets it go otherwise)
    if old.get(catalog.PROCESSOR_EXTENSION):
        link[catalog.PROCESSOR_EXTENSION] = old[catalog.PROCESSOR_EXTENSION]
    if old.get('patched') and old.get('cable') == cable_id \
            and old.get('strands') == link['strands']:
        link['patched'] = old['patched']
    links[key] = link


def _set_fiber_extension(entry, key, data):
    """A link's extension at the box end: {extension: {kind?, trunkEnd?,
    boxEnd?, ft?}} adds one (a fan-out off an MTP, a duplex patch off a
    TAC, as first picked) or changes the keys sent; {extension: null}
    removes it. Only on a link already on a TAC or an MTP."""
    res, raw = entry['res'], entry['raw']
    title = catalog.fiber_box_title(entry)
    device = catalog.get_device(res.get('deviceId'))
    port = catalog._link_said(key, device)
    link = catalog.resolved_fiber_links(raw).get(key)
    body = data.get('extension')
    on = _find_fiber_cable((link or {}).get('cable')) or {}
    if on.get('kind') == 'mtp':
        # an MTP's patch cable at the box is always there (owner,
        # 2026-12-24): its length changes, nothing else
        said = _box_locked(_fiber_boxes(), res.get('id'))
        if said:
            return jsonify({'error': said, 'locked': True}), 409
        if body is None:
            return jsonify({'error': i18n.say(
                '{box} {input} is on an MTP, which always has an MTP breakout and a patch cable at the box. '
                'Clear its length instead.', box=title, input=port)}), 400
        if isinstance(body, dict) and body.get('kind') not in (None, 'patch'):
            return jsonify({'error': i18n.say(
                '{box} {input} is on an MTP: what runs from its MTP breakout to the box is a patch cable, '
                'never a fan-out.', box=title, input=port)}), 400
    if body is None:
        if link and link.get('extension'):
            raw['fiberLinks'][key].pop('extension', None)
        log_event('fiber_extension_remove', {'box': res.get('id'), 'key': key})
        return _state()
    if not link or not link.get('cable'):
        return jsonify({'error': i18n.say('{box} {input} has no TAC or MTP to extend. Pick its cable first.',
                                          box=title, input=port)}), 400
    cable = _find_fiber_cable(link['cable']) or {}
    if cable.get('kind') == catalog.CAT_SNAKE:
        return jsonify({'error': i18n.say('{box} {input} is on a Cat snake. An extension is added to a TAC or an MTP.',
                                          box=title, input=port)}), 400
    if cable.get('kind') not in catalog.FIBER_STRANDED_KINDS:
        return jsonify({'error': i18n.say('{box} {input} is on an opticalCON. An extension is added to a TAC or an MTP.',
                                          box=title, input=port)}), 400
    why = catalog.check_fiber_extension(body, unit=app.cable_unit())
    if why:
        return jsonify({'error': why}), 400
    ext = catalog.merge_fiber_extension(link.get('extension'), body, cable)
    stored = raw['fiberLinks'][key]
    stored['extension'] = ext
    log_event('fiber_extension_set', {'box': res.get('id'), 'key': key,
                                      'extension': ext})
    return _state()


def _set_processor_patch(entry, key, data):
    """The processor end's patch cable of a run that starts on an MTP:
    {processorExtension: {ft}} sets its length, {processorExtension: null}
    clears it (the patch cable itself is always there)."""
    res, raw = entry['res'], entry['raw']
    title = catalog.fiber_box_title(entry)
    port = catalog._link_said(key, catalog.get_device(res.get('deviceId')))
    boxes = _fiber_boxes()
    starts = {(bid, k) for e in catalog.mtp_breakout_ends(app.current_project, boxes)
              if e['end'] == 'processor' for bid, k in e['links']}
    if (res.get('id'), key) not in starts:
        return jsonify({'error': i18n.say(
            'The run to {box} {input} does not start on an MTP at the processor, so it has no patch cable there.',
            box=title, input=port)}), 400
    said = _box_locked(boxes, res.get('id'))
    if said:
        return jsonify({'error': said, 'locked': True}), 409
    body = data.get(catalog.PROCESSOR_EXTENSION)
    stored = raw['fiberLinks'][key]
    if body is None:
        stored.pop(catalog.PROCESSOR_EXTENSION, None)
    else:
        if not isinstance(body, dict) or any(k not in ('ft', 'kind') for k in body) \
                or body.get('kind') not in (None, 'patch'):
            return jsonify({'error': 'processorExtension must be {ft}, or null.'}), 400
        why = catalog.check_fiber_extension({'ft': body.get('ft')}, unit=app.cable_unit())
        if why:
            return jsonify({'error': why}), 400
        stored[catalog.PROCESSOR_EXTENSION] = catalog.mtp_patch_record(body)
    log_event('mtp_processor_patch_set', {
        'box': res.get('id'), 'key': key,
        'patch': stored.get(catalog.PROCESSOR_EXTENSION)})
    return _state()


def _drop_fiber_cables(made):
    """Take cables made a moment ago back out (a refusal stores nothing)."""
    left = [c for c in catalog.show_fiber_cables(app.current_project)
            if all(c is not m for m in made)]
    if left:
        app.current_project['fiberCables'] = left
    else:
        app.current_project.pop('fiberCables', None)


def _check_trunk_places(data, cable=None):
    """Why an unused trunk's places ({fromBeachId?, toBeachId?}) cannot be
    stored, or None: each a beach of the show, or null to clear; a cable a
    run takes is placed by its runs."""
    sent = [end for end in catalog.FIBER_TRUNK_ENDS if end in data]
    if not sent:
        return None
    beaches = catalog._beach_ids(app.current_project)
    for end in sent:
        value = data.get(end)
        if value not in (None, '') and value not in beaches:
            return i18n.say('Unknown beach')
    if cable is not None and cable.get('id') in catalog.fiber_cables_in_use(
            app.current_project):
        return i18n.say('{fiber} is in use: the runs on it say where it goes.',
                        fiber=cable.get('name') or i18n.say('That cable'))
    return None


def _store_trunk_places(data, cable):
    for end in catalog.FIBER_TRUNK_ENDS:
        if end in data:
            if data.get(end) in (None, ''):
                cable.pop(end, None)
            else:
                cable[end] = data[end]


@processors_bp.route('/api/fiber-cables/names', methods=['GET'])
def get_fiber_cable_names():
    """The name each kind of fiber made now would get, {names: {tac: 'TAC
    B', mtp: 'MTP A', ...}} (fiber_default_name): what a window that makes
    one suggests, and so what is saved where the person types none. `skip`
    (repeated) is a name another window already promised. `cat` is the same
    for Cat, by its kind: {snake: {Cat6A: 'Cat6A snake A', ...}, cable:
    {Cat6A: 'Cat6A 1', ...}}."""
    skip = {s.strip() for s in request.args.getlist('skip') if s.strip()}
    return jsonify({'names': {
        kind: catalog.fiber_default_name(app.current_project, kind, skip)
        for kind in catalog.FIBER_KINDS if kind != catalog.CAT_SNAKE},
        'cat': {
            'snake': {k: catalog.cat_snake_default_name(app.current_project, k)
                      for k, _ft in catalog.COPPER_LINK_KINDS},
            'cable': {k: catalog.copper_default_name(app.current_project, k)
                      for k, _ft in catalog.COPPER_LINK_KINDS}}})


@processors_bp.route('/api/fiber-cables', methods=['POST'])
def add_fiber_cable():
    """Make one cable - a TAC or an MTP of any strand count, an
    opticalCON DUO / QUAD (shared the same way), or a Cat snake of any
    channel count ({kind: 'cat-snake', copper: 'Cat6A', strands}) - and,
    where the body carries `link` ({boxId, key, strands?}), put that
    link on it in the same request (the Fiber section's "New TAC…" is one
    gesture, one undo step). A cable with no link may say where it is laid
    (fromBeachId, toBeachId). Barrels are the Fiber Plan's
    (PUT /api/project/fiber-plan)."""
    data = request.json or {}
    why = catalog.check_fiber_cable(data, unit=app.cable_unit()) \
        or _check_trunk_places(data)
    if why:
        return jsonify({'error': why}), 400
    link = data.get('link')
    if link is not None and (not isinstance(link, dict)
                             or not isinstance(link.get('boxId'), str)
                             or not isinstance(link.get('key'), str)):
        return jsonify({'error': 'link must be {boxId, key, strands?}.'}), 400
    boxes = _fiber_boxes()
    kind = data.get('kind')
    cable = catalog.store_fiber_cable(app.current_project, data, _next_seq)
    made = [cable]
    if link is not None:
        strands, why = _fiber_link_strands(
            boxes, _fiber_cables_by_id(), link['boxId'], link['key'],
            cable['id'], link.get('strands'))
        if why:
            # Nothing is stored on a refusal: the cable made a moment ago
            # goes back out.
            _drop_fiber_cables(made)
            return jsonify({'error': why}), 400
        _set_fiber_link(boxes[link['boxId']]['raw'], link['key'],
                        cable['id'], strands)
    else:
        _store_trunk_places(data, cable)
    event = {'id': cable['id'], 'kind': kind, 'link': link}
    if kind == catalog.CAT_SNAKE:
        # a Cat snake's Cat kind, channels and length, as made
        event.update({'copper': cable.get('copper'),
                      'channels': cable.get('strands'),
                      'ft': cable.get('ft')})
    log_event('fiber_cable_add', event)
    return _state(201)


@processors_bp.route('/api/fiber-cables/<cable_id>', methods=['PUT'])
def update_fiber_cable(cable_id):
    """Rename / re-count / re-length one cable, pick its ends, its labels,
    its sub-units, or rename one strand ({strandName: {strand, name}}, a
    blank name handing the strand back to its color)."""
    cable = _find_fiber_cable(cable_id)
    if not cable:
        return jsonify({'error': 'Fiber cable not found'}), 404
    data = request.json or {}
    boxes = _fiber_boxes()
    used = {s for (cid, s) in _taken(boxes) if cid == cable_id}
    retype = isinstance(data, dict) and 'kind' in data \
        and data['kind'] != cable.get('kind')
    if cable.get('kind') == 'mtp' and data.get('strands') == 8:
        # the Fiber Plan's outputs and barrels on 5-8, which an 8 fiber MTP
        # does not have
        used |= catalog.fiber_plan_strands_on(app.current_project, cable_id)
    if retype:
        # a new type keeps every strand the Fiber Plan holds too: its
        # outputs, and every strand its barrels join
        used |= catalog.fiber_plan_strands_held(app.current_project, cable_id)
    why = catalog.check_fiber_cable(data, cable, used, unit=app.cable_unit())
    if why:
        return jsonify({'error': why}), 400
    why = _check_trunk_places(data, cable)
    if why:
        return jsonify({'error': why}), 400
    if isinstance(data, dict) and 'breakouts' in data:
        # what an MTP's breakout at either end turns it into (owner,
        # 2026-12-24): LC duplex, ST, opticalCON DUO or opticalCON QUAD
        why = catalog.check_mtp_breakouts(
            data['breakouts'], {'kind': data['kind'] if retype else cable.get('kind')})
        if why:
            return jsonify({'error': why}), 400
        said = _fiber_locked(boxes, cable_id)
        if said:
            log_event('mtp_breakout_refused', {'id': cable_id, 'reason': said})
            return jsonify({'error': said, 'locked': True}), 409
    patch_links = patch_signals = None
    if isinstance(data, dict) and 'mtpPatch' in data:
        # one length for every patch cable at one end of an MTP (at one
        # location with `at`): {end, at?, ft} - ft null clears them
        body = data['mtpPatch']
        if cable.get('kind') != 'mtp' or retype:
            return jsonify({'error': 'Only an MTP has patch cables off its MTP breakouts.'}), 400
        if not isinstance(body, dict) or body.get('end') not in catalog.MTP_ENDS:
            return jsonify({'error': 'mtpPatch must be {end: processor or box, at, ft}.'}), 400
        why = catalog.check_fiber_extension({'ft': body.get('ft')}, unit=app.cable_unit())
        if why:
            return jsonify({'error': why}), 400
        mine = [e for e in catalog.mtp_breakout_ends(app.current_project, boxes)
                if e['cable'] == cable_id and e['end'] == body['end']
                and ('at' not in body or e['at'] == (body.get('at') or None))]
        patch_links = [ref for e in mine for ref in e['links']]
        patch_signals = [ref for e in mine for ref in e['signals']]
        if not patch_links and not patch_signals:
            name = cable.get('name') or i18n.say('This MTP')
            return jsonify({'error': i18n.say(
                '{fiber} has no patch cables at that end: it plugs into no processor there.', fiber=name)
                if body['end'] == 'processor' else i18n.say(
                '{fiber} has no patch cables at that end: it plugs into no box there.', fiber=name)}), 400
        said = _fiber_locked(boxes, cable_id)
        if said:
            return jsonify({'error': said, 'locked': True}), 409
    if retype:
        # The fiber that feeds a locked screen's boxes stays as it is
        # (the Fiber Plan's rule, app-fiber-plan.js _fpRefuseLocked).
        said = _fiber_locked(boxes, cable_id)
        if said:
            log_event('fiber_cable_type_refused', {'id': cable_id,
                                                   'reason': said})
            return jsonify({'error': said, 'locked': True}), 409
        changed = catalog.store_fiber_retype(app.current_project, data, cable,
                                             boxes)
    catalog.store_fiber_cable(app.current_project, data, _next_seq, cable)
    _store_trunk_places(data, cable)
    if isinstance(data, dict) and 'breakouts' in data:
        catalog.store_mtp_breakouts(cable, data['breakouts'])
        log_event('mtp_breakout_set', {'id': cable_id, 'name': cable.get('name'),
                                       'breakouts': cable['breakouts']})
    if patch_links is not None:
        end, ft = data['mtpPatch']['end'], data['mtpPatch'].get('ft')
        for sid, side in patch_signals:
            spot = (_find_signal(sid) or {}).get(side)
            if not isinstance(spot, dict):
                continue
            if catalog._cable_ft(ft) is None:
                spot.pop(catalog.MTP_SIGNAL_PATCH, None)
            else:
                spot[catalog.MTP_SIGNAL_PATCH] = catalog._cable_ft(ft)
        for bid, key in patch_links:
            link = boxes[bid]['raw']['fiberLinks'][key]
            if end == 'box':
                link['extension'] = catalog.mtp_patch_record({'ft': ft})
            elif catalog._cable_ft(ft) is None:
                link.pop(catalog.PROCESSOR_EXTENSION, None)
            else:
                link[catalog.PROCESSOR_EXTENSION] = catalog.mtp_patch_record({'ft': ft})
        log_event('mtp_patch_lengths_set', {'id': cable_id, 'name': cable.get('name'),
                                            'end': end, 'ft': ft,
                                            'links': [f'{b}:{k}' for b, k in patch_links],
                                            'signals': [f'{i}:{s}' for i, s in patch_signals]})
    note = None
    if retype:
        # what went with the old type is said, never dropped silently
        note = catalog.fiber_retype_note(changed['was'], cable,
                                         changed['dropped'])
        log_event('fiber_cable_type_change', {
            'id': cable_id, 'from': changed['was'],
            'to': {'kind': cable.get('kind'), 'strands': cable.get('strands'),
                   'name': cable.get('name')},
            'barrelsKept': changed['barrelsKept'],
            'dropped': changed['dropped'], 'note': note})
    # the values now stored for each field the edit changed (a snake's
    # count logged as its channels)
    channels = cable.get('kind') == catalog.CAT_SNAKE
    log_event('fiber_cable_update', {
        'id': cable_id, 'changed': list(data),
        'values': {('channels' if k == 'strands' and channels else k):
                   cable.get(k) for k in data if k in cable}})
    return _state(extra={'note': note} if note else None)


@processors_bp.route('/api/fiber-cables/<cable_id>', methods=['DELETE'])
def delete_fiber_cable(cable_id):
    """Take one cable out of the show (Fiber Plan Delete, owner
    2026-12-20): every box link on it is cleared and every barrel that
    joins it goes with it. One request, so one undo step."""
    cable = _find_fiber_cable(cable_id)
    if not cable:
        return jsonify({'error': 'Fiber cable not found'}), 404
    cleared = []
    for box_id, entry in _fiber_boxes().items():
        raw = entry['raw']
        links = raw.get('fiberLinks') or {}
        for key in [k for k, v in links.items()
                    if isinstance(v, dict) and v.get('cable') == cable_id]:
            links.pop(key)
            cleared.append(f'{box_id}:{key}')
        if 'fiberLinks' in raw and not links:
            raw.pop('fiberLinks', None)
    left = [c for c in catalog.show_fiber_cables(app.current_project)
            if not (isinstance(c, dict) and c.get('id') == cable_id)]
    if left:
        app.current_project['fiberCables'] = left
    else:
        app.current_project.pop('fiberCables', None)
    plan = app.current_project.get('fiberPlan')
    barrels = []
    if isinstance(plan, dict) and isinstance(plan.get('barrels'), list):
        keep = []
        for b in plan['barrels']:
            # every barrel that joins the fiber goes with it, both ways
            # (owner, 2026-12-20: "the middle patch remains. i need to
            # delete that")
            if not isinstance(b, dict) or b.get('from') == cable_id or b.get('to') == cable_id:
                barrels.append(b.get('id') if isinstance(b, dict) else None)
                continue
            keep.append(b)
        plan['barrels'] = keep
    if isinstance(plan, dict) and isinstance(plan.get('ends'), list):
        plan['ends'] = [e for e in plan['ends']
                        if not (isinstance(e, dict) and e.get('cable') == cable_id)]
    log_event('fiber_cable_delete', {'id': cable_id, 'name': cable.get('name'),
                                     'links': cleared, 'barrels': barrels})
    return _state()


def _strand_cable(cable_id):
    """The fiber cable a strand route works on: (cable, None), or (None,
    the refusal)."""
    cable = _find_fiber_cable(cable_id)
    if not cable:
        return None, (jsonify({'error': 'Fiber cable not found'}), 404)
    if cable.get('kind') == catalog.CAT_SNAKE:
        return None, (jsonify({'error': (
            'A Cat snake has channels, not strands. Pick its channel on the '
            'breakout box.')}), 400)
    return cable, None


@processors_bp.route('/api/fiber-cables/<cable_id>/strands/<int:strand>',
                     methods=['PUT'])
@fiber_one_at_a_time
def mark_fiber_strand(cable_id, strand):
    """Mark one strand {bad: true} or {bad: false}. The link on a strand
    marked bad moves to good ones by the cable's plug
    (processor_catalog.mark_fiber_strand), and the reply's `strand` and
    `note` say what happened."""
    cable, refusal = _strand_cable(cable_id)
    if refusal:
        return refusal
    data = request.json or {}
    if not isinstance(data, dict) or not isinstance(data.get('bad'), bool):
        return jsonify({'error': 'bad must be true or false.'}), 400
    positions = catalog.fiber_cable_positions(cable)
    if strand not in positions:
        return jsonify({'error': i18n.say('{fiber} has strands {strands}, so there is no strand {n}.',
                                          fiber=str(cable.get('name')), strands=catalog._positions_said(positions),
                                          n=strand)}), 400
    boxes = _fiber_boxes()
    signals = _fiber_signals()
    # what the leg was checked off as before it moved, for a phone's Undo
    on, key, leg = _taken(boxes).get((cable_id, strand)) or (None, None, None)
    patched = None
    if on is not None:
        raw = catalog.fiber_run_record(boxes, on, key, signals)
        patched = catalog.fiber_signal_patched(raw) if key is None \
            else catalog.fiber_link_patched(
                catalog.fiber_run_legs(boxes, on, key, raw, signals)[leg])
    done = catalog.mark_fiber_strand(boxes, cable, strand, data['bad'],
                                     signals)
    note = done.pop('note')
    log_event('fiber_strand_mark', dict(done, cable=cable_id))
    return _state(extra={'note': note, 'strand': done, 'wasPatched': patched})


@processors_bp.route('/api/fiber-cables/<cable_id>/swap', methods=['POST'])
@fiber_one_at_a_time
def swap_fiber_strands(cable_id):
    """Trade the links on strands {from: [7, 8], to: [11, 12]}, or move the
    one there is where the others are spares."""
    cable, refusal = _strand_cable(cable_id)
    if refusal:
        return refusal
    data = request.json or {}
    if not isinstance(data, dict):
        data = {}
    boxes = _fiber_boxes()
    signals = _fiber_signals()
    moves, why = catalog.check_fiber_swap(boxes, cable, data.get('from'),
                                          data.get('to'), signals)
    if why:
        return jsonify({'error': why}), 400
    again = catalog.apply_fiber_moves(boxes, moves, signals)
    log_event('fiber_strand_swap', {'cable': cable_id, 'from': data['from'],
                                    'to': data['to'], 'moves': moves})
    return _state(extra={
        'note': catalog.fiber_swap_note(boxes, cable, moves, again, signals),
        'moves': moves})


def _find_link_record(proc, rec_id):
    """The raw record whose fiber links a route edits: a breakout box, or a
    card cabled to its processor on links of its own (a QD-S's IN 1 / IN 2
    - processor_catalog.is_link_host). None where it is neither."""
    _card, cvt = _find_cvt(proc, rec_id)
    if cvt:
        return cvt
    card = _find_card(proc, rec_id)
    if card and catalog.is_link_host(catalog.get_device(card.get('deviceId'))):
        return card
    return None


@processors_bp.route('/api/processors/<processor_id>/cvts/<cvt_id>/fiber-links/<key>',
                     methods=['PUT'])
@processors_bp.route('/api/processors/<processor_id>/cards/<cvt_id>/fiber-links/<key>',
                     methods=['PUT'])
def set_fiber_link(processor_id, cvt_id, key):
    """Set or clear one of a box's links: {cable, strands?}, or
    {cable: null} to clear. With no strands the cable's next free ones are
    taken; a backup link given no cable takes its primary link's (the
    default the owner asked for: the primary's TAC at the next free
    strands). A QD-S's IN 1 / IN 2 are set the same way, at its card's
    URL."""
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    cvt = _find_link_record(proc, cvt_id)
    if not cvt:
        return jsonify({'error': 'Breakout box not found'}), 404
    data = request.json or {}
    boxes = _fiber_boxes()
    entry = boxes.get(cvt_id)
    if 'copper' in data:
        return _set_copper_link(entry, key, data)
    if 'extension' in data and 'cable' not in data:
        return _set_fiber_extension(entry, key, data)
    if catalog.PROCESSOR_EXTENSION in data and 'cable' not in data:
        return _set_processor_patch(entry, key, data)
    if 'cable' in data and not data.get('cable'):
        links = cvt.get('fiberLinks') or {}
        if key in links:
            links.pop(key)
            if not links:
                cvt.pop('fiberLinks', None)
        log_event('fiber_link_clear', {'box': cvt_id, 'key': key})
        return _state()
    cable_id = data.get('cable')
    device = catalog.get_device(cvt.get('deviceId'))
    if 'cable' not in data and key.startswith('b'):
        primary = catalog.resolved_fiber_links(cvt).get('p' + key[1:])
        if not primary or not primary.get('cable'):
            return jsonify({'error': i18n.say(
                'Pick a cable for {input}: {main} has no fiber to follow.', input=catalog._link_said(key, device),
                main=catalog._link_said('p' + key[1:], device))}), 400
        cable_id = primary['cable']
    if not isinstance(cable_id, str):
        return jsonify({'error': 'cable must be a fiber cable id, or null '
                                 'to clear the link.'}), 400
    strands, why = _fiber_link_strands(boxes, _fiber_cables_by_id(), cvt_id,
                                       key, cable_id, data.get('strands'))
    if why:
        return jsonify({'error': why}), 400
    _set_fiber_link(entry['raw'], key, cable_id, strands)
    log_event('fiber_link_set', {'box': cvt_id, 'key': key,
                                 'cable': cable_id, 'strands': strands})
    return _state()


@processors_bp.route('/api/processors/<processor_id>/cvts/<cvt_id>/fiber-links/<key>/patched',
                     methods=['PUT'])
@processors_bp.route('/api/processors/<processor_id>/cards/<cvt_id>/fiber-links/<key>/patched',
                     methods=['PUT'])
@fiber_one_at_a_time
def set_fiber_link_patched(processor_id, cvt_id, key):
    """Check one end of a link off as patched, or clear it: {end:
    'processor' | 'breakout', patched: bool}. `cable` and `strands`, where
    given, are what was on the page that was pressed: a link that has moved
    since is not checked off, because nobody has patched it there."""
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    record = _find_link_record(proc, cvt_id)
    if not record:
        return jsonify({'error': 'Breakout box not found'}), 404
    data = request.json or {}
    if not isinstance(data, dict) \
            or data.get('end') not in catalog.FIBER_LINK_ENDS \
            or not isinstance(data.get('patched'), bool):
        return jsonify({'error': 'The body must be {end: processor or '
                                 'breakout, patched: true or false}.'}), 400
    link = catalog.resolved_fiber_links(record).get(key) or {}
    if not link.get('cable'):
        words = catalog.fiber_link_words(_fiber_boxes(), cvt_id, key)
        return jsonify({'error': i18n.say('{run} has no fiber to patch. Pick its cable first.', run=words)}), 400
    # `leg`, where sent, is one leg of a run over barrels (0 the first, from
    # the processor); none is the box leg, as always
    boxes = _fiber_boxes()
    legs = catalog.fiber_link_legs(link, boxes.legs)
    leg = data.get('leg')
    if leg is not None and (isinstance(leg, bool) or not isinstance(leg, int)
                            or not 0 <= leg < len(legs)):
        return jsonify({'error': 'leg must be one of the run’s legs, 0 for '
                                 'the first.'}), 400
    at = len(legs) - 1 if leg is None else leg
    link = legs[at]
    if ('cable' in data and data['cable'] != link['cable']) \
            or ('strands' in data and data['strands'] != link['strands']):
        words = catalog.fiber_link_words(_fiber_boxes(), cvt_id, key)
        return jsonify({'error': i18n.say('{plug} just moved to other strands. Look again before you check it off.',
                                          plug=words),
                        'moved': True}), 409
    patched = dict(catalog.fiber_link_patched(link),
                   **{data['end']: data['patched']})
    catalog.set_run_leg_patched(boxes, record, key, at, patched)
    log_event('fiber_link_patched', {'box': cvt_id, 'key': key, 'leg': at,
                                     'end': data['end'],
                                     'patched': data['patched']})
    return _state()


def _set_copper_link(entry, key, data):
    """A link on copper instead of fiber: {copper: 'Cat6A', ft?, name?}. Only on a
    box whose catalog entry takes copper on its links (the XD's
    etherCON beside each opticalCON DUO); the kind is one of the 10G
    kinds (COPPER_LINK_KINDS). A length past the kind's maximum is NOT
    refused - the row and the binder say so - because the run is the
    owner's to plan.

    The link's NAME (processor_catalog.copper_default_name): a name sent
    is stored; a blank one hands the link its default back; none sent
    keeps the name the link has - a default following the kind ("Cat6A 1"
    switched to Cat6 reads "Cat6 1"), a typed one kept as typed. A link
    first set to copper takes the kind's first free number show-wide."""
    res, raw = entry['res'], entry['raw']
    title = catalog.fiber_box_title(entry)
    device = catalog.get_device(res.get('deviceId'))
    if key not in (res.get('fiberLinkKeys') or []):
        return jsonify({'error': i18n.say('{box} has no link {input}.', box=title,
                                          input=catalog._link_said(key, device))}), 400
    if not res.get('copperLinks'):
        return jsonify({'error': i18n.say('{box} takes fiber only on its links. A Cat cable is offered on an XD.',
                                          box=res.get('deviceName') or title)}), 400
    kind = data.get('copper')
    if catalog.copper_link_max_ft(kind) is None:
        kinds = ', '.join(k for k, _ft in catalog.COPPER_LINK_KINDS)
        return jsonify({'error': i18n.say('copper must be one of {kinds}.',
                                          kinds=kinds)}), 400
    name = data.get('name')
    if name is not None and not isinstance(name, str):
        return jsonify({'error': 'name must be text.'}), 400
    link = {'copper': kind}
    ft = data.get('ft')
    if ft not in (None, ''):
        if isinstance(ft, bool):
            return jsonify({'error': catalog.cable_length_why(app.cable_unit())}), 400
        try:
            value = float(ft)
        except (TypeError, ValueError):
            return jsonify({'error': catalog.cable_length_why(app.cable_unit())}), 400
        if not math.isfinite(value) or value < 0:
            return jsonify({'error': catalog.cable_length_why(app.cable_unit(), True)}), 400
        stored = catalog._cable_ft(value)
        if stored is not None:
            link['ft'] = stored
    old = catalog._fiber_link((raw.get('fiberLinks') or {}).get(key))
    old_name = (old or {}).get('name') if old and 'copper' in old else ''
    typed = (name or '').strip()
    # a typed name rides every change but a blank one; a default stays
    # while it is still this kind's
    kept_typed = bool('name' not in data and old_name and not
                      catalog.copper_name_is_default(old_name, old['copper']))
    if typed:
        link['name'] = typed
    elif kept_typed or catalog.copper_name_is_default(old_name, kind):
        link['name'] = old_name
    else:
        link['name'] = catalog.copper_default_name(app.current_project, kind,
                                                   skip=(raw, key))
    raw.setdefault('fiberLinks', {})[key] = link
    log_event('copper_link_set', {'box': res.get('id'), 'key': key,
                                  'copper': kind, 'ft': link.get('ft'),
                                  'name': link['name']})
    return _state()


def _links_to_duplex(boxes, box_id, keys, moving=()):
    """Links of a box switched from BiDi to Duplex: each takes a pair, and
    so does its output where that is on a fiber (catalog.widen_fiber_ends),
    but for the outputs of `moving`, which the page puts on their strands
    next. Returns {key: why} for the links whose output has no second
    strand to take: those are left as they were, link and output."""
    raw, project = boxes[box_id]['raw'], app.current_project
    plan = catalog.fiber_plan_record(project) or {}
    links, ends = copy.deepcopy((raw.get('fiberLinks'), plan.get('ends')))
    stay = {}
    while True:
        go = [k for k in keys if k not in stay]
        catalog.refit_fiber_bidi(boxes, _fiber_cables_by_id(), box_id, False,
                                 _fiber_signals(), keys=set(go))
        stuck = catalog.widen_fiber_ends(
            project, boxes, box_id, [k for k in go if k not in moving],
            _fiber_signals())
        if not stuck:
            return stay
        # as it was, and again without them: what they hold stays held
        stay.update(stuck)
        for rec, name, was in ((raw, 'fiberLinks', links),
                               (plan, 'ends', ends)):
            if was is None:
                rec.pop(name, None)
            else:
                rec[name] = copy.deepcopy(was)


def _stays_bidi_words(res, title, stay):
    """"OPT 1 on CVT4K-S A stays BiDi: no strand beside 12 Aqua on HOME is
    free for its output, and a Duplex link takes two." """
    names = res.get('linkTitles') or {}
    return i18n.say_all([i18n.say('{input} on {box} stays BiDi: {why}.', input=names.get(k) or k, box=title, why=why)
                         for k, why in stay.items()])


@processors_bp.route('/api/processors/<processor_id>/cvts/<cvt_id>/fiber',
                     methods=['PUT'])
@processors_bp.route('/api/processors/<processor_id>/cards/<cvt_id>/fiber',
                     methods=['PUT'])
def update_box_fiber(processor_id, cvt_id):
    """A box's fiber switch: `bidi` (NovaStar and Megapixel boxes only;
    re-fits its links). Nothing is bound here any more (2026-09-25): a
    loop's far box is its own box, and a backup unit feeds a box on its
    backup input. Switched to Duplex, an output on one strand takes two; a
    link whose output cannot stays BiDi, the reason said. `outputsMoving`
    names the links whose output the page is putting elsewhere itself."""
    proc = _find_processor(processor_id)
    if not proc:
        return jsonify({'error': 'Processor not found'}), 404
    cvt = _find_link_record(proc, cvt_id)
    if not cvt:
        return jsonify({'error': 'Breakout box not found'}), 404
    data = request.json or {}
    boxes = _fiber_boxes()
    entry = boxes.get(cvt_id)
    res = entry['res']
    title = catalog.fiber_box_title(entry)
    if 'boundTo' in data or 'unbound' in data:
        return jsonify({'error': (
            'Boxes are not bound any more: a backup box is a box of its '
            'own, and a backup processor (an option behind the main’s ⚙) '
            'feeds each box on its backup input.')}), 400
    if 'bidi' in data and not isinstance(data['bidi'], bool):
        return jsonify({'error': 'bidi must be true or false.'}), 400
    if 'bidi' in data:
        if data['bidi'] and not res.get('bidiAllowed'):
            vendor = res.get('vendor')
            if not vendor:
                return jsonify({'error': i18n.say(
                    '{box} has no BiDi. BiDi is offered on NovaStar and Megapixel boxes only.',
                    box=res.get('deviceName') or title)}), 400
            if vendor in catalog.BIDI_VENDORS:
                return jsonify({'error': i18n.say(
                    '{box} runs duplex only, a pair per link like an XD, so it has no BiDi.',
                    box=res.get('deviceName') or title)}), 400
            return jsonify({'error': i18n.say(
                '{box} is a {vendor} box. BiDi is offered on NovaStar and Megapixel boxes only.',
                box=res.get('deviceName') or title, vendor=vendor)}), 400
    keys = set(res.get('linkTitles') or {}) | set(
        res.get('fiberLinkKeys') or [])
    moving = data.get('outputsMoving')
    moving = moving if isinstance(moving, list) else []
    stay = {}
    if 'bidi' in data and (bool(cvt.get('bidi')) != data['bidi']
                           or cvt.get('linkBidi')):
        # the whole box: every OPT follows, its own switches cleared
        if data['bidi']:
            cvt.pop('linkBidi', None)
            cvt['bidi'] = True
            catalog.refit_fiber_bidi(boxes, _fiber_cables_by_id(), cvt_id,
                                     True, _fiber_signals())
        else:
            go = [k for k in sorted(keys) if catalog.fiber_link_bidi(cvt, k)]
            stay = _links_to_duplex(boxes, cvt_id, go, moving)
            if go and len(stay) == len(go):
                return jsonify(
                    {'error': _stays_bidi_words(res, title, stay)}), 400
            cvt.pop('linkBidi', None)
            cvt.pop('bidi', None)
            if stay:
                cvt['linkBidi'] = {k: True for k in stay}
    # One OPT's own switch (owner, 2026-12-20: "need BiDi per OPT
    # interface"): {linkBidi: {key: bool}} re-fits that link only.
    if 'linkBidi' in data:
        modes = data['linkBidi']
        if not isinstance(modes, dict) or any(
                not isinstance(v, bool) or k not in keys
                for k, v in modes.items()):
            return jsonify({'error': (
                'linkBidi must map this box\'s links to true or false.')}), 400
        if any(modes.values()) and not res.get('bidiAllowed'):
            return jsonify({'error': i18n.say('{box} runs duplex only, so its links have no BiDi.',
                                              box=res.get('deviceName') or title)}), 400
        off = [k for k, v in modes.items()
               if not v and catalog.fiber_link_bidi(cvt, k)]
        stay = _links_to_duplex(boxes, cvt_id, off, moving)
        if stay and len(stay) == len(modes):
            return jsonify(
                {'error': _stays_bidi_words(res, title, stay)}), 400
        on = {k for k, v in modes.items()
              if v and not catalog.fiber_link_bidi(cvt, k)}
        for k, v in modes.items():
            cvt.setdefault('linkBidi', {})[k] = v or k in stay
        if on:
            catalog.refit_fiber_bidi(boxes, _fiber_cables_by_id(), cvt_id,
                                     True, _fiber_signals(), keys=on)
        if cvt.get('linkBidi') and all(
                bool(v) == bool(cvt.get('bidi'))
                for v in cvt['linkBidi'].values()):
            cvt.pop('linkBidi', None)
    log_event('box_fiber_update', {'id': cvt_id, 'changed': list(data),
                                   **({'staysBidi': stay} if stay else {})})
    return _state(extra={'note': _stays_bidi_words(res, title, stay)}
                  if stay else None)


# ── Layout View: runs over barrels, barrels cut in, signals ──────────────
#
# The model is processor_catalog's Layout View section. Each gesture is one
# request, so it undoes in one step; a refusal names its reason and stores
# nothing.


# Signals: a video input, a network line, an intercom... on the show's fiber.

def _signal_fields(data, old=None):
    """The checked fields of a signal body - name, type, count, from, to -
    as ({field: value}, None), or (None, why). `old` is the signal being
    edited (None makes one: type, from and to are then needed)."""
    out = {}
    if 'type' in data or old is None:
        kind = data.get('type')
        if kind not in catalog._SIGNAL_TYPES:
            names = ', '.join(t['id'] for t in catalog.FIBER_SIGNAL_TYPES)
            return None, i18n.say('type must be one of {names}.', names=names)
        out['type'] = kind
    if 'name' in data:
        if data['name'] is not None and not isinstance(data['name'], str):
            return None, i18n.say('name must be text.')
        out['name'] = (data['name'] or '').strip()[:catalog.FIBER_PLACE_TEXT_MAX]
    if 'count' in data:
        count = data['count']
        if count is not None and (isinstance(count, bool)
                                  or not isinstance(count, int) or count < 1):
            return None, i18n.say('count must be a whole number of strands, 1 '
                                  'or more.')
        out['count'] = count
    for end in catalog.FIBER_SIGNAL_ENDS:
        if end not in data and old is not None:
            continue
        spot = data.get(end)
        if not isinstance(spot, dict):
            return None, i18n.say('{end} must be {shape}.', end=end,
                                  shape='{place, device?, port?}')
        if not catalog.fiber_place_ok(app.current_project, spot.get('place')):
            return None, (i18n.say('Pick where the signal starts: a location or a screen.') if end == 'from'
                          else i18n.say('Pick where the signal ends: a location or a screen.'))
        for key in ('device', 'port'):
            if spot.get(key) is not None and not isinstance(spot[key], str):
                return None, i18n.say('{key} must be text.', key=key)
        out[end] = catalog._fiber_place(spot)
    ends = [(out.get(e) or (old or {}).get(e) or {}).get('place')
            for e in catalog.FIBER_SIGNAL_ENDS]
    if ends[0] is not None and ends[0] == ends[1]:
        return None, i18n.say('A signal runs between two different places.')
    return out, None


def _signal_record(signal_id, fields, legs, patched=None):
    """A signal in its stored shape (catalog._fiber_signal's)."""
    raw = dict(fields, id=signal_id, legs=legs)
    if patched:
        raw['patched'] = patched
    return catalog._fiber_signal(raw)


def _copy_names(name, copies):
    """Names for `copies` signals made at once: "Cam 1", "Cam 2" ...
    counting on from a name that ends in a number."""
    if copies == 1:
        return [name]
    m = re.match(r'^(.*?)(\d+)$', name or '')
    if m:
        return [f'{m.group(1)}{int(m.group(2)) + n}' for n in range(copies)]
    return [f'{name} {n + 1}'.strip() for n in range(copies)]


@processors_bp.route('/api/fiber-signals', methods=['GET'])
def get_fiber_signals():
    """The show's signals, the types and flows a signal can be, and the
    barrels per location."""
    return jsonify({
        'signals': catalog.resolved_fiber_signals(app.current_project),
        'types': list(catalog.FIBER_SIGNAL_TYPES),
        'flows': catalog.FIBER_SIGNAL_FLOWS,
        'barrels': catalog.fiber_barrels(app.current_project),
    })


@processors_bp.route('/api/fiber-signals', methods=['POST'])
@fiber_one_at_a_time
def add_fiber_signal():
    """Add a signal: {type, from: {place, device?, port?}, to: {...},
    name?, count?, legs?: [{cable, strands?, at?}], copies?}. The legs run
    from `from` to `to`, each but the last with the location of its
    barrel; a leg with no strands takes its cable's next free ones.
    `copies` adds several alike at once (each on strands of its own, its
    name counting on), one undo step. The reply's `signals` is their
    ids."""
    data = request.json or {}
    if not isinstance(data, dict):
        data = {}
    fields, why = _signal_fields(data)
    if why:
        return jsonify({'error': why}), 400
    copies = data.get('copies', 1)
    if isinstance(copies, bool) or not isinstance(copies, int) \
            or not 1 <= copies <= 50:
        return jsonify({'error': 'copies must be a whole number, 1 to 50.'}), 400
    body = data.get('legs') or []
    if not isinstance(body, list):
        return jsonify({'error': 'legs must be a list of {cable, strands?, '
                                 'at?}.'}), 400
    if copies > 1 and any(isinstance(leg, dict) and leg.get('strands')
                          is not None for leg in body):
        return jsonify({'error': 'Each copy takes strands of its own. Send '
                                 'its legs without strands.'}), 400
    boxes = _fiber_boxes()
    taken = _taken(boxes)
    need = catalog.fiber_signal_need(fields)
    cables = _fiber_cables_by_id()
    beaches = catalog._beach_ids(app.current_project)
    runs = []
    for n in range(copies):
        legs, why = catalog.fit_fiber_legs(cables, body, need, taken, beaches,
                                           closed=True,
                                           words=_holder_words(boxes))
        if why:
            return jsonify({'error': why}), 400
        taken.update({(leg['cable'], s): ('', None, i)
                      for i, leg in enumerate(legs) for s in leg['strands']})
        runs.append(legs)
    made = []
    for name, legs in zip(_copy_names(fields.get('name', ''), copies), runs):
        record = _signal_record(f'sig{_next_seq()}', dict(fields, name=name),
                                legs)
        app.current_project.setdefault('fiberSignals', []).append(record)
        made.append(record['id'])
    log_event('fiber_signal_add', {'ids': made, 'type': fields['type'],
                                   'from': fields['from'], 'to': fields['to'],
                                   'legs': runs[0]})
    return _state(201, extra={'signals': made})


def _find_signal(signal_id):
    return next((s for s in _fiber_signals() if isinstance(s, dict)
                 and s.get('id') == signal_id), None)


@processors_bp.route('/api/fiber-signals/<signal_id>', methods=['PUT'])
@fiber_one_at_a_time
def update_fiber_signal(signal_id):
    """Change a signal: any of name, type, count, from, to, legs, and
    `patched` ({from?: bool, to?: bool}, its two ends checked off as the
    gear is plugged in). A new type or count re-picks each leg's strands on
    the cables it rides. An end whose leg moves needs patching again."""
    raw = _find_signal(signal_id)
    if raw is None:
        return jsonify({'error': 'Signal not found'}), 404
    old = catalog._fiber_signal(raw)
    data = request.json or {}
    if not isinstance(data, dict):
        data = {}
    # A check from a phone says the leg it was pressed on, `leg` with its
    # `cable` and `strands`: one that has moved since is not checked off,
    # because nobody has patched it there (a box link's check reads the same).
    if 'patched' in data and 'leg' in data:
        leg = data['leg']
        if isinstance(leg, bool) or not isinstance(leg, int) \
                or not 0 <= leg < len(old['legs']):
            return jsonify({'error': 'leg must be one of the signal’s legs, 0 '
                                     'for the first.'}), 400
        now = old['legs'][leg]
        if ('cable' in data and data['cable'] != now['cable']) \
                or ('strands' in data and data['strands'] != now['strands']):
            words = catalog._cap(catalog.fiber_signal_words(old))
            return jsonify({'error': i18n.say('{plug} just moved to other strands. Look again before you check it off.',
                                              plug=words),
                            'moved': True}), 409
    fields, why = _signal_fields(data, old)
    if why:
        return jsonify({'error': why}), 400
    # an end edited keeps its patch cable length off an MTP breakout unless
    # the body says one; {patches: {from?, to?}} sets them (null clears)
    for end in catalog.FIBER_SIGNAL_ENDS:
        if end in fields and catalog.MTP_SIGNAL_PATCH not in (data.get(end) or {}) \
                and catalog.MTP_SIGNAL_PATCH in old[end]:
            fields[end][catalog.MTP_SIGNAL_PATCH] = old[end][catalog.MTP_SIGNAL_PATCH]
    if 'patches' in data:
        ask = data['patches']
        if not isinstance(ask, dict) or any(k not in catalog.FIBER_SIGNAL_ENDS for k in ask):
            return jsonify({'error': 'patches must be {from?, to?}, each a length or null.'}), 400
        meets = {side for e in catalog.mtp_breakout_ends(app.current_project, _fiber_boxes())
                 for sid, side in e['signals'] if sid == signal_id}
        for end, ft in ask.items():
            if end not in meets:
                words = catalog._cap(catalog.fiber_signal_words(old))
                return jsonify({'error': i18n.say(
                    '{signal} does not meet an MTP at its start, so it has no patch cable there.', signal=words)
                    if end == 'from' else i18n.say(
                    '{signal} does not meet an MTP at its finish, so it has no patch cable there.', signal=words)}), 400
            why = catalog.check_fiber_extension({'ft': ft}, unit=app.cable_unit())
            if why:
                return jsonify({'error': why}), 400
            spot = dict(fields.get(end) or old[end])
            spot.pop(catalog.MTP_SIGNAL_PATCH, None)
            if catalog._cable_ft(ft) is not None:
                spot[catalog.MTP_SIGNAL_PATCH] = catalog._cable_ft(ft)
            fields[end] = spot
    merged = dict(old, **fields)
    if merged.get('count') is None:
        merged.pop('count', None)
    need = catalog.fiber_signal_need(merged)
    legs = old['legs']
    count_now = len(legs[0]['strands']) if legs else need
    if 'legs' in data or (legs and need != count_now):
        body = data.get('legs') if 'legs' in data else [
            {k: v for k, v in leg.items() if k != 'strands'} for leg in legs]
        boxes = _fiber_boxes()
        legs, why = catalog.fit_fiber_legs(
            _fiber_cables_by_id(), body or [], need,
            _taken(boxes, (signal_id, None)),
            catalog._beach_ids(app.current_project), closed=True,
            words=_holder_words(boxes),
            keep={leg['cable']: leg['strands'] for leg in old['legs']})
        if why:
            return jsonify({'error': why}), 400
    patched = catalog.fiber_signal_patched(old)
    for end, at in (('from', 0), ('to', -1)):
        before = old['legs'][at] if old['legs'] else None
        after = legs[at] if legs else None
        if before != after:
            patched[end] = False
    if 'patched' in data:
        ask = data['patched']
        if not isinstance(ask, dict) or any(
                k not in catalog.FIBER_SIGNAL_ENDS or not isinstance(v, bool)
                for k, v in ask.items()):
            return jsonify({'error': 'patched must be {from?, to?}, each true '
                                     'or false.'}), 400
        if not legs and any(ask.values()):
            return jsonify({'error': i18n.say('{signal} has no fiber yet. Give it its fiber before you check it off.',
                                              signal=catalog._cap(catalog.fiber_signal_words(merged)))}), 400
        patched.update(ask)
    record = _signal_record(signal_id, {k: merged[k] for k in merged
                                        if k not in ('id', 'legs', 'patched')},
                            legs, patched)
    signals = _fiber_signals()
    signals[next(i for i, s in enumerate(signals) if s is raw)] = record
    log_event('fiber_signal_update', {'id': signal_id, 'changed': list(data),
                                      'legs': legs})
    return _state()


@processors_bp.route('/api/fiber-signals/<signal_id>', methods=['DELETE'])
@fiber_one_at_a_time
def delete_fiber_signal(signal_id):
    """Take a signal out. A cable only it rode goes with it, the way the
    last link off a TAC takes it, unless the cable says where it is laid."""
    raw = _find_signal(signal_id)
    if raw is None:
        return jsonify({'error': 'Signal not found'}), 404
    left = [s for s in _fiber_signals() if s is not raw]
    if left:
        app.current_project['fiberSignals'] = left
    else:
        app.current_project.pop('fiberSignals', None)
    log_event('fiber_signal_delete', {'id': signal_id})
    return _state()


# ── Changing a model in place (owner, 2026-12-01) ───────────────────────
#
# "we should also add the ability to change CVT or processor type on any
# hardware item": a Model list behind the processor's gear and each box's.
# GET lists the models the record may become (model_swap.candidates: the
# current one, the rest offered or grayed with why); PUT {deviceId} swaps
# it. The swap always goes through: what the new model cannot hold is
# unplugged and the reply's note says what, so it can be placed again. The
# boxes after a changed one close up or make room, with everything on them,
# and the note says where to. One request, so one undo step puts all of it
# back.


def _locked_layers(layers):
    """The designer's locked message for the locked screens among
    `layers` (a screen locked itself, or held by its half-locked group),
    '' where none is."""
    import routes_layers
    held = []
    for layer in layers or []:
        for by in routes_layers._locked_by(app.current_project, layer):
            if all(by is not h for h in held):
                held.append(by)
    return routes_layers._locked_message(held) if held else ''


@processors_bp.route('/api/processors/<processor_id>/model',
                     methods=['GET', 'PUT'])
def processor_model(processor_id):
    return _model_swap(processor_id, None)


@processors_bp.route('/api/processors/<processor_id>/cvts/<cvt_id>/model',
                     methods=['GET', 'PUT'])
def box_model(processor_id, cvt_id):
    return _model_swap(processor_id, cvt_id)


# OVER THE NEW MODEL'S LIMITS (owner, 2026-12-02: "warn first then have to
# click allow or cancel"). Before the PUT, the page asks here with the
# swap's model and its screens, measured the way a placement sends them
# (portRects, portPixels); `over` lists, one plain line each, what the new
# model would be past (model_swap.over_limits). Read-only. An empty list
# swaps at once; anything else is the page's Allow / Cancel question.
@processors_bp.route('/api/processors/<processor_id>/model/check',
                     methods=['POST'])
def processor_model_check(processor_id):
    return _model_swap_check(processor_id, None)


@processors_bp.route(
    '/api/processors/<processor_id>/cvts/<cvt_id>/model/check',
    methods=['POST'])
def box_model_check(processor_id, cvt_id):
    return _model_swap_check(processor_id, cvt_id)


def _swap_target(processor_id, cvt_id):
    """(processor, None) for a swap's record, or (None, the 404)."""
    proc = _find_processor(processor_id)
    if not proc:
        return None, (jsonify({'error': 'Processor not found'}), 404)
    if cvt_id and _find_cvt(proc, cvt_id)[1] is None:
        return None, (jsonify({'error': 'Breakout box not found'}), 404)
    return proc, None


def _swap_pick(proc, cvt_id, device_id):
    """(the offered model, None) for `device_id`, or (None, the refusal):
    a model the record may not become is refused in the words the list
    grays it with."""
    project = app.current_project
    offered = model_swap.candidates(project, proc, cvt_id, _locked_layers)
    pick = next((m for m in offered if m['id'] == device_id), None)
    if pick is None:
        return None, (jsonify({'error': (
            i18n.say('{device} is not a model this box can become.',
                     device=device_id) if cvt_id else
            i18n.say('{device} is not a model this processor can become.',
                     device=device_id))}), 400)
    if pick['current']:
        return None, (jsonify({'error': (
            i18n.say('This box is already a {model}.', model=pick['name'])
            if cvt_id else
            i18n.say('This processor is already a {model}.',
                     model=pick['name']))}), 400)
    if pick['reason']:
        # The locked-screens rule refuses with the designer's own words.
        if model_swap.is_locked_reason(pick['reason']):
            return None, (jsonify({'error': pick['reason'],
                                   'locked': True}), 409)
        return None, (jsonify({'error': i18n.say(
            '{model}: {why}', model=pick['name'],
            why=pick['detail'] or pick['reason'])}), 400)
    return pick, None


def _model_swap_check(processor_id, cvt_id):
    proc, missing = _swap_target(processor_id, cvt_id)
    if missing:
        return missing
    device_id = (request.json or {}).get('deviceId')
    pick, refused = _swap_pick(proc, cvt_id, device_id)
    if refused:
        return refused
    import routes_port_assignment
    over = model_swap.over_limits(app.current_project, proc, cvt_id,
                                  catalog.get_device(device_id),
                                  routes_port_assignment._screens())
    return jsonify({'over': over, 'to': pick['name']})


def _swap_reply(report, record_id, mirrors, event):
    """After model_swap.apply: drop what stood on the cards that went and
    the mirrors that lost their feed (`mirrors`, _mirrors_before), write
    the log line and return the reply's extra - the note, and the pins
    where any moved or came off."""
    project = app.current_project
    _prune_backup_refs(report['cardsGone'])
    extra_pins = _drop_card_pins(report['cardsGone'])
    gone = _let_mirrors_go(mirrors)
    log_event(event, dict(model_swap.log_details(report, extra_pins),
                          id=record_id),
              msg=model_swap.log_message(report, extra_pins))
    extra = {}
    text = model_swap.note(report, project, extra_pins, gone)
    if text:
        extra['note'] = text
    if report['pins'] or report['pinsMoved'] or extra_pins:
        extra['portAssignments'] = project.get(assignment.STATE_KEY)
    return extra


def _model_swap(processor_id, cvt_id):
    proc, missing = _swap_target(processor_id, cvt_id)
    if missing:
        return missing
    project = app.current_project
    if request.method == 'GET':
        return jsonify({'models': model_swap.candidates(
            project, proc, cvt_id, _locked_layers)})
    device_id = (request.json or {}).get('deviceId')
    _pick, refused = _swap_pick(proc, cvt_id, device_id)
    if refused:
        return refused
    device = catalog.get_device(device_id)
    mirrors = _mirrors_before()
    report = model_swap.apply(project, proc, cvt_id, device, _next_seq)
    return _state(extra=dict(
        _swap_reply(report, cvt_id or processor_id, mirrors,
                    'processor_model_swap'),
        swap={'from': report['old'], 'to': report['new']}))

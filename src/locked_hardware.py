"""A locked screen keeps the hardware and the fiber that feed it.

A locked screen never changes, and any attempt says why (owner, 2026-10-16).
An edit of a processor, a card, a box, a fiber, a strand, a barrel or a snake
changes the screens it feeds, so each request that makes one is watched here,
whichever page, menu, key or drag sent it: `watch` notes what every locked
screen is on, and `refusal`, once the edit and all that follows from it are
done, compares. Where a locked screen is on anything else than it was, the
hardware and the fiber are put back and the answer is the designer's locked
message. An edit that reaches no locked screen goes through, on a fiber they
share with others too.

A model swap, a card's mode, a box's inputs or copy role and the boxes put in
list order work out where every screen would land and refuse one that would
come off or move (model_swap.locked_reason). A screen that stays on its ports
does not hold those back, so of them only the fiber is compared here.

An address, the order of the processors, a check on the phone's patch page
and the arrangement of the Fiber Plan change nothing a screen is on. Undo and
Redo put the whole show back in one request and are not watched.
"""
import copy

from flask import g, jsonify, request

import app
import port_assignment as assignment
import processor_catalog as catalog
from app import log_event

# What these edits write: put back whole by a refusal.
KEPT = ('processors', 'next_processor_seq', 'snakes', 'fiberCables',
        'fiberSignals', 'fiberPlan', 'beaches', assignment.STATE_KEY)


def _locked():
    project = app.current_project
    return [layer for layer in project.get('layers') or []
            if isinstance(layer, dict) and assignment.locked_by(project, layer)]


def _number(key):
    """The socket or the strand a key like '3', 'r3' or 3 names, or None."""
    text = str(key).lstrip('r')
    return int(text) if text.isdigit() else None


def _own(record, skip=(), numbers=()):
    """A record without the fields of `skip`, the empty ones and, in a field
    kept by socket or by strand, the numbers of others."""
    out = {}
    for key, value in record.items():
        if key in skip:
            continue
        if isinstance(value, dict) and value and all(_number(k) is not None for k in value):
            value = {k: v for k, v in value.items() if _number(k) in numbers}
        elif isinstance(value, list) and value and all(type(v) is int for v in value):
            value = [v for v in value if v in numbers]
        if value is None or value is False or value in ('', {}, []):
            continue
        out[key] = value
    return out


def _links(record):
    """A box's links without the phone's checks."""
    def unchecked(value):
        if isinstance(value, dict):
            return {k: unchecked(v) for k, v in value.items() if k != 'patched' and v is not None}
        return [unchecked(v) for v in value] if isinstance(value, list) else value
    return unchecked(record.get('fiberLinks') or {})


def _hardware(under):
    """What the sockets of one screen are on: processors, cards, boxes, the
    ports' names and cables, and the snakes."""
    sockets = {}
    for card_id, number in under:
        sockets.setdefault(card_id, set()).add(number)
    carrying = {box[0] for boxes in under.values() for box in boxes or []}
    raw = {card.get('id'): (proc, card) for proc in app.current_project.get('processors') or []
           for slot in proc.get('slots') or [] for card in [(slot or {}).get('card')] if card}
    out = {'sockets': sorted([*at, sorted(boxes or [])] for at, boxes in under.items())}
    for proc in catalog.resolve_all(app.current_project.get('processors') or []):
        for slot in proc.get('slots') or []:
            card = (slot or {}).get('card')
            if not card or card['id'] not in sockets:
                continue
            mine = sockets[card['id']]
            stored_proc, stored = raw[card['id']]
            out[proc['id']] = [_own(stored_proc, ('slots', 'network', 'backupUnit')),
                               _own(stored_proc.get('backupUnit') or {}, ('network',)), bool(stored_proc.get('backupUnit'))]
            out[card['id']] = [slot.get('index'), _own(stored, ('cvts', 'snakes', 'fiberLinks'), mine), _links(stored),
                               [[p['number'], p.get('label'), p.get('returnLabel')]
                                for p in card.get('ports') or [] if p['number'] in mine]]
            boxes = {box.get('id'): box for box in stored.get('cvts') or []}
            for box in card.get('cvts') or []:
                if box['id'] in carrying:
                    # (its trunk is with the sockets, whether it is stored or not)
                    out[box['id']] = [box.get('displayTitle'), box.get('copyRole'),
                                      _own(boxes[box['id']], ('snakes', 'fiberLinks', 'trunk'), mine), _links(boxes[box['id']])]
    for snake in catalog.show_snakes(app.current_project):
        spots = [[i, m.get('id'), m.get('socket')] for i, m in enumerate(snake.get('members') or [])
                 if (m.get('id') in sockets and m.get('socket') in sockets[m['id']])
                 or (m.get('id') in carrying and any(m.get('socket') in s for s in sockets.values()))]
        if spots:
            out[f"snake {snake.get('id')}"] = [_own(snake, ('members',)), spots]
    return out, set(sockets) | carrying


def _fiber(layer, fed, boxes):
    """The strands the boxes of one screen run on, the fibers they are in,
    the outputs and the barrels on them, and the signals that end at the
    screen."""
    project = app.current_project
    on = {}
    for box_id in fed:
        if box_id not in boxes:
            continue
        for link in catalog.resolved_fiber_links(boxes[box_id]['raw']).values():
            for leg in catalog.fiber_link_legs(link, boxes.legs):
                on.setdefault(leg['cable'], set()).update(leg.get('strands') or [])
    cables = {c.get('id'): c for c in catalog.show_fiber_cables(project) if isinstance(c, dict)}
    plan = catalog.fiber_plan_record(project) or {}
    joins = []
    for bar in catalog.fiber_plan_barrels(project):
        up, down = cables.get(bar['from']), cables.get(bar.get('to'))
        lands = catalog.fiber_barrel_lands(bar, down, up) if bar.get('to') else []
        for i, strand in enumerate(catalog.fiber_barrel_map(bar, down, up)):
            land = lands[i] if i < len(lands) else None
            if strand in on.get(bar['from'], ()) or land in on.get(bar.get('to'), ()):
                joins.append([bar['from'], strand, bar.get('to') or '', land or 0, bar.get('beachId') or '', bar.get('name') or ''])
    place = f"screen:{layer.get('id')}"
    return {
        'fibers': {cid: [sorted(strands), _own(cables.get(cid) or {}, numbers=strands)] for cid, strands in on.items()},
        'ends': sorted([e.get('out'), e['cable'], e['strands']] for e in plan.get('ends') or []
                       if isinstance(e, dict) and set(e.get('strands') or []) & on.get(e.get('cable'), set())),
        'barrels': sorted(joins),
        'signals': [_own(s, ('patched',)) for s in catalog.show_fiber_signals(project)
                    if isinstance(s, dict) and place in [(s.get(e) or {}).get('place') for e in catalog.FIBER_SIGNAL_ENDS]],
    }


def _held(layers):
    """What each of these screens is on."""
    import routes_processors as routes
    procs = app.current_project.get('processors') or []
    under = routes._under_screens(procs, routes._sockets_and_boxes(procs),
                                  assignment.pins_of(app.current_project) or [])
    boxes = routes._fiber_boxes()
    out = []
    for layer in layers:
        mine = under.get(str(layer.get('id'))) or under.get(layer.get('id')) or {}
        hardware, fed = _hardware(mine)
        out.append([hardware, _fiber(layer, fed, boxes)])
    return out


def _lands_screens():
    """Whether this request has the check of model_swap of its own."""
    view = (request.endpoint or '').split('.')[-1]
    body = request.get_json(silent=True)
    return view in ('processor_model', 'box_model', 'put_boxes_in_order') or (
        view in ('update_card', 'update_cvt') and isinstance(body, dict)
        and bool({'mode', 'inputs', 'copyRole'} & set(body)))


def watch():
    """Note what each locked screen is on, before an edit."""
    layers = _locked()
    g.locked_hardware = None
    if layers:
        g.locked_hardware = (
            layers, copy.deepcopy(_held(layers)),
            {key: copy.deepcopy(app.current_project[key]) for key in KEPT if key in app.current_project})


def refusal():
    """After an edit: None, or the answer that refuses it, with the hardware
    and the fiber as they were before it."""
    layers, was, kept = g.get('locked_hardware') or (None, None, None)
    if not layers:
        return None
    g.locked_hardware = None
    now = _held(layers)
    from_ = 1 if _lands_screens() else 0     # (the hardware, then the fiber)
    changed = [layer for layer, a, b in zip(layers, was, now) if a[from_:] != b[from_:]]
    if not changed:
        return None
    for key in KEPT:
        if key in kept:
            app.current_project[key] = kept[key]
        else:
            app.current_project.pop(key, None)
    import routes_processors
    said = routes_processors._locked_layers(changed)
    log_event('locked_hardware_kept', {'screens': [l.get('id') for l in changed]}, msg=f'Nothing was changed. {said}')
    return jsonify({'error': said, 'locked': True}), 409

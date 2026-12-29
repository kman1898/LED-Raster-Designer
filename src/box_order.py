"""
Put boxes in list order (owner, 2026-12-23: "Put boxes in list order,
please"), an entry in a card's gear.

A box takes the lowest free OPT, and on a card whose ports are all in its
boxes it holds that OPT when a box beside it goes. So after a few swaps and
deletes P1, P2, P3 can sit on OPT 1, 3, 2, or past a gap. One click puts the
card's boxes on its OPTs in the order they are listed, with everything on
them (model_swap's _shift and _move_along).

WHAT HOLDS:
- a box on a copy OPT stays on a copy OPT, across from the box it copies;
- a card that backs this one up, port for port, has its boxes moved to
  match in the same step, so each backup stays across from its main. Asked
  for on the backup card it is the same step. Where the two cards' boxes do
  not sit across from each other, only the card asked for is put in order,
  and the note says so;
- nothing comes off. The move is tried on a copy first, and one that would
  change which port backs up or mirrors which, or cost a box a port, is
  offered grayed with the reason;
- a locked screen on a box that would move refuses it.
"""
import copy
import functools

import i18n
import model_swap
import processor_catalog as catalog


def _find(processors, card_id):
    """(processor, card) as stored."""
    for proc in processors or []:
        for card in model_swap._cards(proc):
            if card.get('id') == card_id:
                return proc, card
    return None, None


def _resolved(resolved):
    """{card id: (resolved card, resolved processor)}"""
    return {cid: (card, rproc) for rproc in resolved
            for cid, card in model_swap._resolved_cards(rproc).items()}


class _Order:
    """Where one card's boxes are (`was`) and where they go in the order
    they are listed (`at`), {box id: first trunk}. `ok` is False where they
    cannot all be placed so; `known` where a box hangs past the trunks."""

    def __init__(self, card, rcard):
        lay = model_swap._Layout(card, rcard, None, 0, 0)
        ids = [b.get('id') for b in card.get('cvts') or []]
        self.cid, self.lay, self.ok = card.get('id'), lay, True
        self.fixed = lay.fixed
        self.was, self.at = dict(lay.at), dict(lay.at)
        self.known = bool(ids) and len(lay.at) == len(ids)
        if not self.known:
            return
        mains = [b for b in ids if not lay.is_copy(b)]
        copies = [b for b in ids if lay.is_copy(b)]
        on, end = {}, 0
        for b in mains:
            for i in range(lay.takes[b]):
                on[self.was[b] + i] = end + i
            self.at[b] = end
            end += lay.takes[b]
        # A copy box goes with the box it copies. One across from an empty
        # OPT stays across from an empty one.
        bank = {b: self.was[b] // lay.split * lay.split for b in copies}
        held = set(range(end))
        alone = []
        for b in copies:
            across = on.get(self.was[b] % lay.split)
            if across is None:
                alone.append(b)
                continue
            self.at[b] = bank[b] + across
            held |= self._run(b, self.at[b])
        for b in alone:
            spots = [self.was[b], *range(bank[b] + end, lay.trunks)]
            spot = next((t for t in spots if t % lay.split >= end
                         and not self._run(b, t) & held), None)
            if spot is None:
                self.ok = False
                return
            self.at[b] = spot
            held |= self._run(b, spot)
        self.ok = lay.fits_apart(self.at)

    def _run(self, box, start):
        return set(range(start, start + self.lay.takes[box]))

    @property
    def moves(self):
        return self.known and self.at != self.was

    def follow(self, main, rcard, rmain):
        """Set `at` so each box stays across from its box on `main` (an
        _Order), or return False where one has none there."""
        ports = {b['id']: b.get('portNumbers') for c in (rcard, rmain)
                 for b in c.get('cvts') or []}
        pairs = {start: b for b, start in main.was.items()}
        at = {}
        for b, start in self.was.items():
            mate = pairs.get(start)
            if mate is None or ports[mate] != ports[b] \
                    or main.lay.takes[mate] != self.lay.takes[b]:
                return False
            at[b] = main.at[mate]
        self.at, self.ok = at, main.ok
        return self.known and main.known


def _plan(processors, resolved, card_id):
    """What putting card `card_id`'s boxes in list order does: {'orders'
    (an _Order for each card whose boxes move, the one asked for or its
    main first), 'main' (the first one's card), 'mate' (the backup card
    whose boxes move to match, or None), 'apart' (the paired card whose
    boxes do not match and stay, or None), 'why' ('' or why it cannot)}, or
    None where they are in order already."""
    cards = _resolved(resolved)
    if card_id not in cards:
        return None
    order = _Order(_find(processors, card_id)[1], cards[card_id][0])
    if not order.known:
        return None
    main_id = (cards[card_id][0].get('backupFor') or {}).get('cardId')
    mate_id = next((cid for cid, (c, _p) in cards.items()
                    if (c.get('backupFor') or {}).get('cardId') == card_id),
                   None)
    pair_id = main_id if main_id in cards else mate_id
    out = {'orders': [order], 'main': card_id, 'mate': None, 'apart': None}
    if pair_id:
        pair = _Order(_find(processors, pair_id)[1], cards[pair_id][0])
        main, back = (pair, order) if pair_id == main_id else (order, pair)
        if not pair.was:
            pass
        elif back.follow(main, cards[back.cid][0], cards[main.cid][0]):
            out.update(orders=[main, back], main=main.cid, mate=back.cid)
        else:
            out['apart'] = pair_id
    out['orders'] = [o for o in out['orders'] if o.moves]
    if not out['orders']:
        return None
    out['why'] = _trial_reason(processors, resolved, out)
    return out


def _links(resolved, skip=()):
    """{socket: the sockets that back it up and that it mirrors}, each
    socket by its box and the number on it, so boxes that only moved read
    the same. Links between the two cards in `skip` are left out."""
    out = {}
    for cid, (card, _proc) in _resolved(resolved).items():
        ports = {p['number']: p for p in card.get('ports') or []}
        for p in ports.values():
            here = (cid, p.get('cvtId'), p.get('localNumber'))
            back = p.get('backedBy')
            if back and {cid, back['cardId']} != set(skip):
                out[('backup', here)] = (back['cardId'], back.get('cvtId'),
                                         back.get('localPort'))
            of = ports.get(p.get('mirrorOf'))
            if of:
                out[('mirror', here)] = (cid, of.get('cvtId'),
                                         of.get('localNumber'))
    return out


def _trial_reason(processors, resolved, plan):
    """Why the move cannot be made without losing something, in a few
    words, or '': made on a copy, then read back socket by socket."""
    card = _resolved(resolved)[plan['orders'][0].cid][0]
    device = catalog.get_device(card.get('deviceId')) or {}
    word = device.get('trunkWord') or i18n.say('output')
    pairs = i18n.say('The boxes back each other up by {output}, so moving them would change which box backs '
                     'up which.', output=word)
    if not all(o.ok for o in plan['orders']):
        return pairs
    project = {'processors': copy.deepcopy(processors)}
    _write(project, plan)
    after = catalog.resolve_all(project['processors'])
    now = _resolved(after)
    for order in plan['orders']:
        boxes = {b['id']: b for b in now[order.cid][0].get('cvts') or []}
        for b in _resolved(resolved)[order.cid][0].get('cvts') or []:
            a = boxes[b['id']]
            if a.get('trunkIndex') != order.at[b['id']]:
                return pairs
            if a.get('copyInputRole') != b.get('copyInputRole'):
                return i18n.say('{box} is on a main {output} and a copy {output}, and would not be after the '
                                'move.', box=b.get('displayTitle') or b.get('deviceName'), output=word)
            if set(model_swap._faces(a)) != set(model_swap._faces(b)):
                return i18n.say('{box} would not have the same ports on {output}.', output=a.get('trunkTitle'),
                                box=b.get('displayTitle') or b.get('deviceName'))
    skip = (plan['main'], plan['apart']) if plan['apart'] else ()
    return '' if _links(resolved, skip) == _links(after, skip) else pairs


def _trial(project, proc, order):
    """model_swap's worked-out change (plan) for one card."""
    sim = copy.deepcopy(proc)
    card = next(c for c in model_swap._cards(sim)
                if c.get('id') == order.cid)
    for box in card.get('cvts') or []:
        if box.get('id') in order.fixed:
            box['trunk'] = order.at[box['id']]
    model_swap._settle_trunks(sim, card, order)
    return model_swap._worked_out(project, catalog.resolve_processor(proc),
                                  sim, only=order.cid)


def _write(project, plan):
    """Move the boxes and everything on them. Returns [(card id, the boxes
    that moved)], whether any screen's port changed and the Fiber Plan ends
    that came off."""
    moved, pins_moved, ends_off = [], False, []
    for order in plan['orders']:
        proc, card = _find(project['processors'], order.cid)
        trial = _trial(project, proc, order)
        now = {b['id']: b for c in model_swap._cards(trial['proc'])
               if c.get('id') == order.cid for b in c['cvts']}
        for box in card['cvts']:
            if 'trunk' in now[box['id']]:
                box['trunk'] = now[box['id']]['trunk']
            else:
                box.pop('trunk', None)
        before = model_swap._pins(project)
        changed, _cleared, off = model_swap._carry_out(project, proc, trial,
                                                       before)
        pins_moved, ends_off = pins_moved or changed, ends_off + off
        moved.append((order.cid,
                      model_swap._boxes_moved(project, trial, before)))
    return moved, pins_moved, ends_off


def resolved_tree(processors):
    """catalog.resolve_all for the page, with `boxOrder` on each card whose
    boxes are out of list order or past a gap: {'why' ('' or why they
    cannot be moved), 'pair' (the card whose boxes move to match, by
    name, or '')}. The gear offers the entry by it."""
    resolved = catalog.resolve_all(processors)
    offers = {}
    for cid, (card, _proc) in _resolved(resolved).items():
        if len(card.get('cvts') or []):
            plan = _plan(processors, resolved, cid)
            if plan:
                offers[cid] = {
                    'why': plan['why'],
                    'pair': _title(resolved, plan['main']
                                   if plan['mate'] == cid else plan['mate'])}
    for cid, offer in offers.items():
        _resolved(resolved)[cid][0]['boxOrder'] = offer
    return resolved


def _title(resolved, card_id):
    if not card_id:
        return ''
    return catalog.card_display_name(*_resolved(resolved)[card_id])


def put_in_order(project, card_id, locked_layers):
    """Put card `card_id`'s boxes in list order, in place. Returns (report,
    why, whether a locked screen is the reason): `why` says why nothing was
    changed. The report: {'note', 'boxes', 'pinsMoved', 'endsOff'}."""
    processors = project.get('processors') or []
    resolved = catalog.resolve_all(processors)
    plan = _plan(processors, resolved, card_id)
    if not plan:
        return None, i18n.say('The boxes are in list order already.'), False
    if plan['why']:
        return None, plan['why'], False
    off = []
    for order in plan['orders']:
        trial = _trial(project, _find(processors, order.cid)[0], order)
        why = model_swap.locked_reason(project, trial, locked_layers)
        if why:
            return None, why, True
        off += trial['pins']
    if off:
        # A screen on the unit's own RJ45 of a number a box gives now.
        ports = model_swap._screen_ports_text(off, project)
        return None, i18n.sayn('{ports} would come off. Unplug it first.',
                               '{ports} would come off. Unplug them first.', len(off), ports=ports), False
    moved, pins_moved, ends_off = _write(project, plan)
    return {'note': _note(resolved, plan, moved, ends_off),
            'boxes': [dict(b, card=cid) for cid, boxes in moved
                      for b in boxes],
            'pinsMoved': pins_moved, 'endsOff': ends_off}, '', False


def _note(resolved, plan, moved, ends_off):
    """"P2 moved to OPT 2, P3 moved to OPT 3, with their screens. Card 2
    backs up Card 1, so its boxes moved to match: B2 to OPT 2 and B3 to
    OPT 3." """
    parts = []
    main, mate = _title(resolved, plan['main']), _title(resolved,
                                                        plan['mate'])
    for cid, boxes in moved:
        if cid == plan['mate']:
            parts.append(i18n.say(
                '{card} backs up {main}, so its boxes moved to match: {boxes}.', card=mate, main=main,
                boxes=model_swap.and_list(i18n.say('{box} to {output}', box=b['title'], output=b['to'])
                                          for b in boxes)))
        elif len(boxes) > 1 and all(b['screens'] for b in boxes):
            parts.append(i18n.say('{moves}, with their screens.', moves=functools.reduce(
                lambda a, b: i18n.chain(a, ', ', b),
                [i18n.say('{box} moved to {output}', box=b['title'], output=b['to']) for b in boxes])))
        else:
            parts += model_swap._moved_text(boxes)
    if plan['apart']:
        apart = _title(resolved, plan['apart'])
        backs = _backs(resolved, plan['main'], plan['apart'])
        parts.append(i18n.say(
            '{card} backs up {main}, but their boxes do not match, so the boxes on {apart} stayed where '
            'they are.', card=main if backs else apart, main=apart if backs else main, apart=apart))
    return i18n.say_all(parts + model_swap._ends_text(ends_off))


def _backs(resolved, card_id, main_id):
    card = _resolved(resolved)[card_id][0]
    return (card.get('backupFor') or {}).get('cardId') == main_id

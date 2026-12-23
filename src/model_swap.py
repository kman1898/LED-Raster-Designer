"""
Changing a processor's or a breakout box's model in place (owner,
2026-12-01): "we should also add the ability to change CVT or processor
type on any hardware item ... so a CVT 4k being used on a UHD Jr can be
swapped to a UHD JR for example. or a UHD JR can be substituted for a
MCTRL 4k as a processor", and "or XD can be subbed for XD S".

THE RECORD STAYS, ONLY ITS MODEL CHANGES. A swap rewrites the device id on
the processor (and its own fixed card) or on the box, and nothing else
about who it is: the ids every pin, fiber link, snake, port cable, backup
pairing and pull-sheet edit points at stay the ids they were, so whatever
still fits on the new model carries over without being copied anywhere -
its name, the screens on its ports (on the same port numbers), its links
and cable lengths, its backup pairings, its IP address and its place in the
tray and the binder.

THE SWAP ALWAYS GOES THROUGH (his ruling, over refusing it): what the new
model cannot hold is unplugged, and the reply says what in plain words so
it can be placed again - screen ports on port numbers it does not have,
boxes past its fiber outputs or that do not go behind it, a link on an
input it lacks, a backup pairing whose port counts no longer match. One
undo puts the old model and everything unplugged back (the client's
whole-project snapshot, like every processor edit).

A BOX'S PLACE IN ITS CARD'S LIST DECIDES ITS OPT (owner, 2026-12-23: "They
should go in the place they are. cvt 10 in position 2 would be opt 2 by
default in this example"). Behind a box that takes fewer OPTs than it did
the boxes after it close up; for one that takes more they move along where
there is room; and each takes everything on it along - its screens, cables,
snakes, port names, backup picks and fiber (_move_along). What holds still:
a box put straight on a copy OPT, a gap a box delete left (delete_cvt), and
a primary whose mirror box has no room to go with it. The reply says which
boxes moved and where to.

WHAT IS NEVER OFFERED, because an existing rule refuses it, never warns:
- a processor model one of the screens on it may not map to (the platform
  wall, port_assignment.platform_allows, the check a port drop meets);
- a processor of the other kind: a one-box unit becomes a one-box unit and
  a chassis a chassis (its cards stay in the slots it still has);
- a box the box picker's rules refuse behind its sender
  (processor_catalog.can_add_cvt: vendor, trunk rate, room on the trunks,
  and any rule added there later), or one the boxes after it cannot make
  room for;
- a swap that would unplug a locked screen, or move the box a locked screen
  is on (the locked-screens rule).
Each comes back grayed with its reason in a few words.

WHAT IS WARNED, FIRST (owner, 2026-12-02: "warn first then have to click
allow or cancel"): a swap that would leave the new model past its canvas,
or a box past its link cap (over_limits). The page asks Allow or Cancel
before it sends the swap.

This module is pure: it reads and writes the project dict it is given.
routes_processors.py serves it (GET and PUT .../model) and does the rest a
removal does - mirrors let go, the reply, the log line.
"""
import copy

import port_assignment as assignment
import processor_catalog as catalog


# ── Reading the tree ────────────────────────────────────────────────────

def _cards(proc):
    return [s['card'] for s in (proc or {}).get('slots') or []
            if isinstance(s, dict) and s.get('card')]


def _box_of(proc, cvt_id):
    for card in _cards(proc):
        for cvt in card.get('cvts') or []:
            if cvt.get('id') == cvt_id:
                return card, cvt
    return None, None


def _resolved_cards(rproc):
    return {s['card']['id']: s['card'] for s in rproc.get('slots') or []
            if s.get('card')}


def _socket_map(rproc):
    """{cardId: {socket number: resolved port}} off a resolved processor."""
    return {cid: {p['number']: p for p in card.get('ports') or []}
            for cid, card in _resolved_cards(rproc).items()}


def _pins(project):
    out = []
    for pin in assignment.pins_of(project):
        try:
            out.append({'layerId': str(pin['layerId']),
                        'index': int(pin['index']),
                        'cardId': str(pin['cardId']),
                        'port': int(pin['port'])})
        except (KeyError, TypeError, ValueError):
            continue
    return out


def _layers(project):
    return {str(l.get('id')): l for l in (project or {}).get('layers') or []
            if isinstance(l, dict) and l.get('id') is not None}


def layer_platform(layer):
    """The Processing setting a screen layer is on, folded through the
    retired tokens the way the port resolve folds them, or None."""
    value = (layer or {}).get('processorType')
    if not isinstance(value, str) or not value:
        return None
    return assignment.platform_aliases().get(value, value)


def _wall(device):
    """The platforms a processor model's ports accept: its own, or a
    chassis's cards' summed (slot_platforms) - None for no restriction."""
    if catalog.is_chassis(device):
        return assignment.slot_platforms(device.get('id'))
    return assignment.accepted_platforms(device.get('id'))


def _carry_mode(device, mode_id):
    """The mode the record keeps on its new model: the same mode where the
    new model has it (by id or alias), else the new model's default."""
    hit = catalog.mode_entry(device, mode_id) if mode_id else None
    if hit:
        return hit['id']
    return ((device or {}).get('ports') or {}).get('defaultMode')


def _word_plural(word, n):
    return word if n == 1 else f'{word}s'


def numbers_text(numbers):
    """"11 and 12", "1-8", "1-8 and 11": port numbers as a person says
    them. A run of three or more reads as a range."""
    runs = []
    for n in sorted(set(int(x) for x in numbers)):
        if runs and n == runs[-1][1] + 1:
            runs[-1][1] = n
        else:
            runs.append([n, n])
    parts = []
    for a, b in runs:
        if b - a >= 2:
            parts.append(f'{a}-{b}')
        else:
            parts.extend(str(n) for n in range(a, b + 1))
    return and_list(parts)


def and_list(items):
    items = list(items)
    if len(items) <= 2:
        return ' and '.join(items)
    return f'{", ".join(items[:-1])} and {items[-1]}'


# ── Applying a model to a copy of the record ────────────────────────────

def _retarget_box(proc, card, cvt, device, rcard):
    """Make `cvt` (on `card`) a `device`, keeping its footprint where the
    new box can run on the trunks it holds (a CVT4K-S takes one OPT in a
    CVT10's place). Where the footprint does change, the boxes after it
    close up or make room (_Layout). Returns (why, stays): why it cannot,
    '' or plan's `moved` word, and the boxes that could not go along with
    their pair."""
    old_takes = catalog.box_trunks_in(cvt)
    full = catalog.trunks_in(device)
    one = bool(catalog.single_input(device)) and old_takes == 1 and full > 1
    cvt['deviceId'] = device['id']
    cvt['mode'] = _carry_mode(device, cvt.get('mode'))
    if one:
        cvt['inputs'] = 1
    else:
        cvt.pop('inputs', None)
    takes = catalog.box_trunks_in(cvt)
    if takes == old_takes or len(card.get('cvts') or []) < 2:
        return '', []
    lay = _Layout(card, rcard, cvt.get('id'), old_takes, takes)
    if not lay.on_trunks:
        return '', []
    why = lay.close_up() if takes < old_takes else lay.make_room()
    if not why:
        _settle_trunks(proc, card, lay)
    return why, lay.stays


class _Layout:
    """Where the boxes on one card go when box `box_id` starts taking
    `takes` trunks rather than `was`: `at` {box id: first trunk}, and
    `stays` [(box id, its pair's box id, 'backup' or 'mirror')] for a box
    that stayed because the two could not go together.

    The boxes after the changed one move as one run, by the trunks it gave
    up or took, so the card reads as if the same boxes had been added in
    that order (resolve_card's lowest free trunks). On a mode with copy
    trunks the primaries and the copies are two runs: a primary never
    slides onto a copy trunk nor a copy onto a primary one. A backup box
    follows its primary where there is room and else waits for the box in
    its way to change; a mirror box copies the same ports before and after,
    so its primary waits with it."""

    def __init__(self, card, rcard, box_id, was, takes):
        raw = {b.get('id'): b for b in card.get('cvts') or []}
        device = catalog.get_device(card.get('deviceId')) or {}
        self.trunks = device.get('trunks') or 0
        split = catalog.first_copy_trunk(card)
        self.split = self.trunks if split is None else split
        self.box, self.was = box_id, was
        self.at, self.takes, self.stays = {}, {}, []
        self.fixed, self.mirrors, self.linked = set(), set(), {}
        for box in (rcard or {}).get('cvts') or []:
            bid, start = box.get('id'), box.get('trunkIndex')
            if (box.get('beyondTrunks') and not box.get('onOutputs')) \
                    or not isinstance(start, int) or bid not in raw:
                continue
            self.at[bid] = start
            self.takes[bid] = takes if bid == box_id \
                else (box.get('trunksIn') or 1)
            if start < self.split:
                continue
            if box.get('copyRole') == 'mirror':
                self.mirrors.add(bid)
            mate = raw[bid].get('backupOf') or raw[bid].get('copyOf')
            if mate:
                self.linked[bid] = mate
            elif not catalog.is_box_fed(device) \
                    and catalog.held_trunk(raw[bid]) is not None:
                # put straight on this copy OPT (add_cvt's `trunk`)
                self.fixed.add(bid)
        self.on_trunks = box_id in self.at

    def is_copy(self, bid):
        return self.at[bid] >= self.split

    def after(self):
        """The boxes past the changed one on its side of the split, in
        trunk order."""
        side = self.is_copy(self.box)
        return sorted((b for b in self.at
                       if self.at[b] > self.at[self.box]
                       and self.is_copy(b) == side), key=self.at.get)

    def sources(self, at):
        """What each mirror box copies in layout `at`: {mirror: [(primary,
        its input) or None]}, one for each trunk the mirror box takes."""
        on = {t: (b, t - start) for b, start in at.items()
              if start < self.split
              for t in range(start, start + self.takes[b])}
        return {m: [on.get(t % self.split)
                    for t in range(at[m], at[m] + self.takes[m])]
                for m in self.mirrors}

    def fits(self, at):
        """Whether layout `at` holds: every box on trunks of its own and on
        its own side of the split, no primary pushed across it, every
        mirror box copying what it copied."""
        held = set()
        for b, start in at.items():
            run = set(range(start, start + self.takes[b]))
            if start < 0 or start + self.takes[b] > self.trunks \
                    or run & held or (start >= self.split) != self.is_copy(b):
                return False
            if start > self.at[b] and start < self.split < start + len(run):
                return False
            held |= run
        return self.sources(at) == self.sources(self.at)

    def primary_of(self, at, copy):
        """The box a backup box backs up in layout `at`: the one it was
        paired with, else the one whose first trunk its own first copies."""
        if self.linked.get(copy) in at:
            return self.linked[copy]
        want = at[copy] - self.split
        return next((b for b, start in at.items()
                     if start == want and start < self.split), None)

    def backups(self):
        """The backup boxes that may move, in trunk order."""
        return [c for c in sorted(self.at, key=self.at.get)
                if self.is_copy(c) and c not in self.mirrors
                and c not in self.fixed]

    def behind(self, at):
        """How many backup boxes sit behind their primary in `at`."""
        return sum(1 for c in self.backups()
                   if at.get(self.primary_of(at, c)) == at[c] - self.split)

    def with_mirrors(self, boxes):
        """`boxes` and every mirror box or primary that must go along."""
        out, more = set(), set(boxes)
        while more - out:
            out |= more
            for m, copied in self.sources(self.at).items():
                pair = {s[0] for s in copied if s} | {m}
                if pair & out:
                    more |= pair
        return out

    def close_up(self):
        """The run right behind the changed box moves back by the trunks it
        gave up. A box past a gap stays where it is."""
        freed = self.was - self.takes[self.box]
        run, end = [], self.at[self.box] + self.was
        for b in self.after():
            if self.at[b] != end or b in self.fixed:
                break
            run.append(b)
            end += self.takes[b]
        copies = self.is_copy(self.box)
        best, score = None, self.behind(self.at)
        for n in range(len(run), 0, -1):
            going = self.with_mirrors(run[:n])
            if self.box in going or going & self.fixed:
                continue
            at = {b: start - freed if b in going else start
                  for b, start in self.at.items()}
            if not self.fits(at):
                continue
            if not copies:
                best = at
                break
            # Copies close up only where that puts more of them where they
            # belong than staying does.
            here = self.behind(at) + len(going & self.mirrors)
            if here > score:
                best, score = at, here
        if best is None:
            if run and not copies:
                self.stays += [
                    (run[0], m, 'mirror') for m in
                    sorted(self.with_mirrors(run[:1]) & self.mirrors,
                           key=self.at.get)][:1]
            return ''
        self.at = self.backups_follow(best)
        return ''

    def backups_follow(self, at):
        """Layout `at` with the backup box of each primary that moved put
        behind it again, where those trunks are free."""
        pairs = [(c, self.primary_of(self.at, c)) for c in self.backups()]
        for c, p in pairs:
            if p is None or at[p] == self.at[p]:
                continue
            want = at[p] + self.split
            trial = dict(at, **{c: want})
            if self.fits(trial):
                at = trial
            elif at[c] != want:
                self.stays.append((c, p, 'backup'))
        return at

    def make_room(self):
        """The boxes after the changed one move along by what it takes
        more, as far as the first gap that takes it up, each with its copy
        box. Returns '' or why they cannot."""
        end = self.at[self.box] + self.takes[self.box]
        at, by = dict(self.at), {}
        for b in self.after():
            if at[b] >= end:
                break
            if b in self.fixed:
                return 'others'
            at[b], by[b] = end, end - at[b]
            end += self.takes[b]
        for m, copied in self.sources(self.at).items():
            for b in {s[0] for s in copied if s} & set(by):
                if m not in self.fixed:
                    at[m] = self.at[m] + by[b]
        for c in self.backups():
            p = self.primary_of(self.at, c)
            if p in by:
                at[c] = at[p] + self.split
        if not self.fits(at) or self.behind(at) < self.behind(self.at):
            return 'others' if by else 'room'
        self.at = at
        return ''


def _settle_trunks(proc, card, lay):
    """Put the boxes where `lay` says, on the records: plain list order (no
    `trunk` at all) wherever resolve_card lays them out the same, so the
    next box added or changed goes by the list too; else the ones that
    would land elsewhere (past a gap a delete left) hold their trunk."""
    boxes = [b for b in card.get('cvts') or []
             if b.get('id') in lay.at and b.get('id') not in lay.fixed]

    def as_laid_out():
        now = {b['id']: b.get('trunkIndex')
               for b in catalog.resolve_card(card, proc).get('cvts') or []}
        return all(now.get(b) == start for b, start in lay.at.items())

    for box in boxes:
        box.pop('trunk', None)
    if as_laid_out():
        return
    for box in boxes:
        box['trunk'] = lay.at[box['id']]
    for box in boxes:
        box.pop('trunk')
        if not as_laid_out():
            box['trunk'] = lay.at[box['id']]


def _box_inputs(cvt, device):
    """The input count a box swapped to `device` runs on, as can_add_cvt
    takes it: 1 where it keeps a one-OPT footprint, else None (all)."""
    old_takes = catalog.box_trunks_in(cvt)
    full = catalog.trunks_in(device)
    if catalog.single_input(device) and old_takes == 1 and full > 1:
        return 1
    return None


def _retarget_processor(proc, device, next_seq):
    """Make `proc` a `device`. Returns what it let go of:
    {'cards': [card ids], 'boxes': [box ids], 'redundancyOff', 'loops',
    'mixed'}."""
    gone = {'cards': [], 'boxes': [], 'redundancyOff': False,
            'loops': False, 'mixed': False}
    proc['deviceId'] = device['id']
    if catalog.is_chassis(device):
        count = ((device.get('slots') or {}).get('count')) or 0
        accepts = device.get('accepts') or []
        kept = []
        for slot in proc.get('slots') or []:
            card = slot.get('card')
            index = slot.get('index')
            if not isinstance(index, int) or index >= count:
                if card:
                    gone['cards'].append(card.get('id'))
                continue
            if card and (catalog.get_device(card.get('deviceId')) or {}) \
                    .get('family') not in accepts:
                gone['cards'].append(card.get('id'))
                slot['card'] = None
            kept.append(slot)
        have = {s.get('index') for s in kept}
        kept += [{'index': i, 'card': None} for i in range(count)
                 if i not in have]
        proc['slots'] = sorted(kept, key=lambda s: s.get('index'))
    else:
        card = next(iter(_cards(proc)), None)
        if card is not None:
            card['deviceId'] = device['id']
            card['mode'] = _carry_mode(device, card.get('mode'))
            # Each box stays where the box picker would still put it
            # behind the new model (can_add_cvt, in tree order).
            trial = dict(card, cvts=[])
            for cvt in card.get('cvts') or []:
                ok, _why = catalog.can_add_cvt(trial, cvt.get('deviceId'),
                                               cvt.get('inputs'))
                if ok:
                    trial['cvts'].append(cvt)
                else:
                    gone['boxes'].append(cvt.get('id'))
            card['cvts'] = trial['cvts']
            for cvt in card['cvts']:
                for key in ('backupOf', 'copyOf'):
                    if cvt.get(key) in gone['boxes']:
                        cvt.pop(key, None)
            # A port at the card's own RJ45 only where the new model has
            # that choice for it.
            limit = catalog.plug_choice_ports(device) or 0
            ports = [n for n in card.get('ethernetPorts') or [] if n <= limit]
            if ports:
                card['ethernetPorts'] = ports
            else:
                card.pop('ethernetPorts', None)
            # A box-fed model arrives with its default boxes, as a new one
            # does (new_processor): an S8 made an SX40 is four XDs, so the
            # screens on ports 1-8 stay on ports 1-8.
            default_box = device.get('defaultCvt')
            if device.get('requiresDistribution') and default_box \
                    and not card['cvts'] and next_seq is not None:
                for _i in range(device.get('trunks') or 0):
                    box = catalog.new_cvt(default_box, next_seq())
                    if box:
                        card['cvts'].append(box)
    redundancy = device.get('redundancy') or {}
    if proc.get('redundancy') and redundancy.get('supported') is False:
        proc['redundancy'] = False
        gone['redundancyOff'] = True
    pairs = proc.get('redundancyPairs')
    if pairs:
        marks = catalog.trunk_pair_marks(device)
        if not marks or any(p not in marks for p in pairs):
            proc.pop('redundancyPairs', None)
            gone['loops'] = True
    if proc.get('redundancyMixed') and (
            not proc.get('redundancy')
            or catalog.mixed_redundancy_refusal(proc)):
        proc.pop('redundancyMixed', None)
        gone['mixed'] = True
    return gone


def plan(project, proc, cvt_id, device, next_seq=None):
    """What swapping `proc` (or its box `cvt_id`) to `device` would do,
    worked out on a COPY of the processor: {'proc' (the copy), 'before',
    'after' (resolved), 'lost' {cardId: sockets gone}, 'pins' (the pins
    that come off: on those sockets, on cards that go), 'pinsAfter' (every
    pin as it would be), 'gone', 'moved', 'shift' (what goes along with the
    boxes a box swap moves, _shift; None for a processor), 'stays'
    (_Layout)}.

    `moved` is '' or why a box swap has no room: 'room' where the box
    cannot keep its own trunk, 'others' where the boxes after it cannot
    make the room it needs. A processor swap leaves `moved` ''."""
    before = catalog.resolve_processor(proc)
    sim = copy.deepcopy(proc)
    gone = {'cards': [], 'boxes': [], 'redundancyOff': False,
            'loops': False, 'mixed': False}
    moved, stays, shift = '', [], None
    if cvt_id:
        card, cvt = _box_of(sim, cvt_id)
        cid = card.get('id')
        moved, stays = _retarget_box(sim, card, cvt, device,
                                     _resolved_cards(before).get(cid))
    else:
        gone = _retarget_processor(sim, device, next_seq or _sim_seq())
    after = catalog.resolve_processor(sim)
    old, new = _socket_map(before), _socket_map(after)
    lost = {cid_: set(ports) - set(new.get(cid_) or {})
            for cid_, ports in old.items()}
    every = _pins(project)
    if cvt_id:
        rcard = _resolved_cards(before).get(cid) or {}
        now_card = _resolved_cards(after).get(cid) or {}
        moved = moved or _off_its_trunks(rcard, now_card, cvt_id)
        shift = _shift(rcard, now_card, cvt_id)
        pins, pins_after = _shift_pins(every, cid, shift)
    else:
        pins = [p for p in every
                if p['cardId'] in gone['cards']
                or p['port'] in lost.get(p['cardId'], ())]
        pins_after = [p for p in every if p not in pins]
    return {'proc': sim, 'before': before, 'after': after, 'lost': lost,
            'pins': pins, 'pinsAfter': pins_after, 'gone': gone,
            'moved': moved, 'shift': shift, 'stays': stays}


def _off_its_trunks(rcard, now_card, cvt_id):
    """plan's `moved` read off the resolved card: 'room' where the changed
    box is not on its own trunk any more, 'others' where a box beside it
    was left without one, else ''."""
    def beyond(box):
        # a HELIOS's switch is never: it sits on the unit's outputs
        return bool(box.get('beyondTrunks') and not box.get('onOutputs'))

    now = {b['id']: b for b in now_card.get('cvts') or []}
    why = ''
    for box in rcard.get('cvts') or []:
        a = now.get(box['id']) or {}
        if box['id'] == cvt_id:
            if beyond(a) or a.get('trunkIndex') != box.get('trunkIndex'):
                return 'room'
        elif beyond(a) and not beyond(box):
            why = 'others'
    return why


# ── What a moved box takes along ────────────────────────────────────────
#
# A card numbers its ports trunk by trunk, so a box on another trunk gives
# other card-wide numbers out of the same sockets. Everything stored under
# such a number goes to the number the same socket has now:
# - the screens (port_assignments.pins);
# - the card's typed port names (portNames, returnPortNames);
# - hand-picked backup ports (backupPorts: a main by its key, and the port
#   that backs it, on any card of the show);
# - the box's port cables (portCables, 'r12' for the backup output of 12);
# - its sockets in the show's snakes (snakes[].members[].socket);
# and what is stored under the output it hangs on:
# - the Fiber Plan's ends (fiberPlan.ends[].out, 'proc:card:trunk').
# Its links, name, beach and power are on the box or under its id and need
# nothing. ethernetPorts are the card's own RJ45s and stay. A pull-sheet
# edit is stored under its row's type and length, or its snake's id, so it
# stays with its cable.

def _faces(rbox):
    """A resolved box's sockets as the stores name them: {number on its
    face: its key}, '12' for a port, 'r12' for the backup output of 12."""
    faces = {face: str(n) for face, n in zip(rbox.get('socketNumbers') or [],
                                             rbox.get('portNumbers') or [])}
    for face, n in zip(rbox.get('backSockets') or [],
                       rbox.get('backNumbers') or []):
        faces.setdefault(face, f'r{n}')
    return faces


def _shift(rcard, now_card, cvt_id):
    """What moves on a card where box `cvt_id` changed and the boxes after
    it moved: {'ports' {card-wide number: its new one}, 'gone' (numbers
    whose socket is not there any more), 'keys' {box id: {store key: its
    new key, or None}}, 'trunks' {old trunk: new}, 'taken' (trunks a moved
    box is on now), 'boxes' (ids of the boxes on other trunks, in trunk
    order)}."""
    was = {b['id']: b for b in rcard.get('cvts') or []}
    now = {b['id']: b for b in now_card.get('cvts') or []}
    out = {'ports': {}, 'gone': set(), 'keys': {}, 'trunks': {},
           'taken': set(), 'boxes': []}
    for bid, b in was.items():
        a = now.get(bid) or {}
        if bid == cvt_id:
            continue
        before, after = _faces(b), _faces(a)
        if before != after:
            out['keys'][bid] = {key: after.get(face)
                                for face, key in before.items()}
        if a.get('trunkIndex') != b.get('trunkIndex'):
            out['boxes'].append(bid)
            for i in range(b.get('trunksIn') or 1):
                out['trunks'][b['trunkIndex'] + i] = a['trunkIndex'] + i
                out['taken'].add(a['trunkIndex'] + i)
    out['boxes'].sort(key=lambda bid: now[bid]['trunkIndex'])
    holds = {p['number']: p.get('cvtId') for p in now_card.get('ports') or []}
    for port in rcard.get('ports') or []:
        n, bid = port['number'], port.get('cvtId')
        if bid in out['keys']:
            key = out['keys'][bid].get(str(n))
            if key is None or not key.isdigit():
                out['gone'].add(n)
            elif int(key) != n:
                out['ports'][n] = int(key)
        elif n not in holds or (bid == cvt_id and holds[n] in out['keys']):
            out['gone'].add(n)
    return out


def _shift_pins(pins, card_id, shift):
    """The show's pins with the moved boxes' screens on their new numbers:
    (the pins that come off, all the others). A pin already on a number a
    moved box's screen lands on - at the card's own RJ45 - comes off too:
    one port is never in two places."""
    lands = {shift['ports'][p['port']] for p in pins
             if p['cardId'] == card_id and p['port'] in shift['ports']}
    off, stay = [], []
    for p in pins:
        if p['cardId'] != card_id:
            stay.append(p)
        elif p['port'] in shift['ports']:
            stay.append(dict(p, port=shift['ports'][p['port']]))
        elif p['port'] in shift['gone'] or p['port'] in lands:
            off.append(p)
        else:
            stay.append(p)
    return off, stay


def _shift_store(store, shift, held=()):
    """A card's {port number: value} store with the moved numbers under
    their new keys. `held`: numbers plugged in at the card's own RJ45,
    where a value already there is kept."""
    out, moved = {}, {}
    for key, value in store.items():
        n = int(key) if str(key).isdigit() else None
        if n in shift['ports']:
            moved[shift['ports'][n]] = value
        elif n not in shift['gone']:
            out[key] = value
    for n, value in moved.items():
        if not (n in held and str(n) in out):
            out[str(n)] = value
    return out


def _put(node, key, store):
    """Store a record that is not empty; an empty one leaves no key."""
    if store:
        node[key] = store
    else:
        node.pop(key, None)


def _move_along(project, proc, card, shift, pins, pins_after):
    """Write a box swap's moved numbers into every store that names them
    (the list above), `pins` the show's pins before it. Returns how many
    hand-picked backup ports went with the sockets the changed box no
    longer has."""
    state = project.get(assignment.STATE_KEY)
    if isinstance(state, dict) and pins_after != pins:
        state['pins'] = pins_after
    if not shift['keys']:
        return 0
    cid = card.get('id')
    # An RJ45 of the card's own that a moved screen lands on is that box's
    # port from here on.
    landed = {shift['ports'][p['port']] for p in pins
              if p['cardId'] == cid and p['port'] in shift['ports']}
    ethernet = [n for n in card.get('ethernetPorts') or []
                if n not in landed]
    _put(card, 'ethernetPorts', ethernet)
    for key in ('portNames', 'returnPortNames'):
        _put(card, key, _shift_store(card.get(key) or {}, shift, ethernet))

    picks = card.get('backupPorts') or {}
    cleared = sum(1 for k in picks
                  if str(k).isdigit() and int(k) in shift['gone'])
    _put(card, 'backupPorts', _shift_store(picks, shift))
    for other in [c for p in project.get('processors') or []
                  for c in _cards(p)]:
        kept = {}
        for key, rec in (other.get('backupPorts') or {}).items():
            port = (rec or {}).get('port')
            if (rec or {}).get('cardId', other.get('id')) == cid:
                if port in shift['gone']:
                    cleared += 1
                    continue
                if port in shift['ports']:
                    rec = dict(rec, port=shift['ports'][port])
            kept[key] = rec
        _put(other, 'backupPorts', kept)

    for cvt in card.get('cvts') or []:
        keys = shift['keys'].get(cvt.get('id'))
        if keys:
            _put(cvt, 'portCables', {
                keys.get(str(k), str(k)): rec
                for k, rec in (cvt.get('portCables') or {}).items()
                if keys.get(str(k), str(k)) is not None})
    for snake in project.get('snakes') or []:
        members = []
        for m in snake.get('members') or []:
            keys = shift['keys'].get(m.get('id')) \
                if m.get('kind') == 'cvt' else None
            if keys:
                n = str(m.get('socket'))
                new = keys.get(n) or keys.get(f'r{n}')
                if not new:
                    continue
                m = dict(m, socket=int(new.lstrip('r')))
            members.append(m)
        snake['members'] = members
    _move_fiber_ends(project, f'{proc.get("id")}:{cid}:', shift)
    return cleared


def _move_fiber_ends(project, card_outs, shift):
    """The Fiber Plan's ends on the outputs a moved box was on go to the
    outputs it is on now, its backup unit's (':b') with them. An end left
    on an output that is a moved box's now comes off."""
    record = project.get(catalog.FIBER_PLAN_KEY)
    if not isinstance(record, dict) or not isinstance(record.get('ends'),
                                                      list):
        return
    ends = []
    for end in record['ends']:
        out = end.get('out') if isinstance(end, dict) else None
        trunk, unit = '', ''
        if isinstance(out, str) and out.startswith(card_outs):
            trunk, colon, unit = out[len(card_outs):].partition(':')
            unit = colon + unit
        if trunk.isdigit():
            if int(trunk) in shift['trunks']:
                end = dict(end, out=(
                    f'{card_outs}{shift["trunks"][int(trunk)]}{unit}'))
            elif int(trunk) in shift['taken']:
                continue
        ends.append(end)
    record['ends'] = ends


def _sim_seq():
    n = [0]

    def seq():
        n[0] += 1
        return f'swap{n[0]}'
    return seq


# ── What a record may become ────────────────────────────────────────────

def _unit_word(proc, card):
    return catalog.unit_word(catalog.get_device((proc or {}).get('deviceId')),
                             catalog.get_device((card or {}).get('deviceId')))


def _box_reason(proc, card, cvt, device):
    """Why box `cvt` may not become `device` behind its card: (reason in
    a few words, the long reason for the tooltip), ('', '') where it may,
    or None where the + Box list would not offer it behind this sender at
    all (another vendor's box, a fiber converter the maker's table does
    not list behind it, any rule can_add_cvt grows later) - such a model
    is left out of the list rather than grayed.

    can_add_cvt is the gate, run on the card without this box, so every
    rule the + Box list and the add route keep applies here unchanged.
    Two of its refusals are about THIS spot rather than the pairing and
    come back grayed with their reason: the trunk rate (a 40G box on a 10G
    card, the owner's own example) and room on the trunks."""
    rest = dict(card, cvts=[c for c in card.get('cvts') or []
                            if c.get('id') != cvt.get('id')])
    inputs = _box_inputs(cvt, device)
    ok, why = catalog.can_add_cvt(rest, device['id'], inputs)
    if ok:
        return '', ''
    card_device = catalog.get_device(card.get('deviceId')) or {}
    word = _unit_word(proc, card)
    rate, box_rate = card_device.get('trunkRate'), device.get('trunkRate')
    if catalog.vendor_mismatch(card_device, device) or device.get('legacy'):
        return None
    if rate and box_rate and rate != box_rate:
        return f'{box_rate} box, this {word} is {rate}', why
    trunks = card_device.get('trunks') or 0
    need = catalog.box_trunks_in({'inputs': inputs}, device)
    free = trunks - catalog.trunks_used(rest)
    if need > free and catalog.can_add_cvt(
            dict(rest, cvts=[]), device['id'], inputs)[0]:
        tw = card_device.get('trunkWord') or 'trunk'
        return (f'Needs {need} {_word_plural(tw, need)}, '
                f'{max(free, 0)} free'), why
    return None


def _locked_reason(project, pins, locked_layers):
    """The locked screens among the ones these pins belong to, as the
    designer's locked message, or ''."""
    if not pins or locked_layers is None:
        return ''
    ids = []
    for p in pins:
        if p['layerId'] not in ids:
            ids.append(p['layerId'])
    layers = _layers(project)
    return locked_layers([layers[i] for i in ids if i in layers])


def _box_titles(rproc):
    """{box id: what the tray calls it} on a resolved processor."""
    return {b['id']: b.get('displayTitle') or b.get('deviceName') or b['id']
            for c in _resolved_cards(rproc).values()
            for b in c.get('cvts') or []}


def _screens_moved(project, pins, trial, card_id):
    """{box id: the screens (layer ids) on it} for the boxes whose ports a
    box swap moves on card `card_id`, `pins` the show's pins before it. A
    mirror box carries the mirrors of the screens on the ports it copies."""
    on, mirrors = {}, {}
    for p in pins:
        if p['cardId'] == card_id:
            on.setdefault(p['port'], []).append(p['layerId'])
    for lid, layer in _layers(project).items():
        if layer.get('dataMirrorOf') not in (None, ''):
            mirrors.setdefault(str(layer['dataMirrorOf']), []).append(lid)
    out = {}
    for n, port in (_socket_map(trial['before']).get(card_id) or {}).items():
        if n not in trial['shift']['ports']:
            continue
        lids = out.setdefault(port.get('cvtId'), [])
        lids += on.get(n, [])
        for source in on.get(port.get('mirrorOf'), []):
            lids += mirrors.get(source, [])
    return {bid: list(dict.fromkeys(lids)) for bid, lids in out.items()}


def _locked_on_moved(project, card_id, trial, locked_layers):
    """Why a locked screen holds a box swap that unplugs nothing of it: a
    box after the changed one carries it and would move ("P2 would move.
    SL is locked. Unlock it to change it."), or ''."""
    titles = _box_titles(trial['before'])
    for bid, lids in _screens_moved(project, _pins(project), trial,
                                    card_id).items():
        why = _locked_reason(project, [{'layerId': i} for i in lids],
                             locked_layers)
        if why:
            return f'{titles.get(bid) or bid} would move. {why}'
    return ''


def _platform_reason(project, proc, device):
    """'NovaStar (Legacy) screens on it' where a screen pinned to this
    processor may not map to `device`, else ''."""
    wall = _wall(device)
    if wall is None:
        return ''
    card_ids = {c.get('id') for c in _cards(proc)}
    layers = _layers(project)
    seen = []
    for pin in _pins(project):
        if pin['cardId'] not in card_ids:
            continue
        platform = layer_platform(layers.get(pin['layerId']))
        if platform and platform not in seen:
            seen.append(platform)
    for platform in seen:
        if not assignment.platform_allows({'platforms': wall}, platform):
            label = assignment.PLATFORM_LABELS.get(platform, platform)
            return f'{label} screens on it'
    return ''


def candidates(project, proc, cvt_id=None, locked_layers=None):
    """The models a processor (or its box `cvt_id`) can become:
    [{id, name, vendor, current, reason, detail}], the current model among
    them. `reason` is '' for one it may become, else why not in a few
    words (`detail` the long form, where there is one). `locked_layers`
    turns a list of layers into the locked message for the locked ones,
    '' where none is locked.

    A box lists what the + Box list offers behind its sender (owner,
    2026-12-01: "All XD's can swap", and for NovaStar "they have to match
    on that list"); a processor lists every processor of its kind, grayed
    where a screen on it may not map to it."""
    out = []
    if cvt_id:
        card, cvt = _box_of(proc, cvt_id)
        if cvt is None:
            return []
        current = cvt.get('deviceId')
        for device in catalog.devices('cvt'):
            reason, detail = '', ''
            if device['id'] != current:
                why = _box_reason(proc, card, cvt, device)
                if why is None:
                    continue
                reason, detail = why
                if not reason:
                    trial = plan(project, proc, cvt_id, device)
                    if trial['moved'] == 'room':
                        reason = 'No room for it on its OPT'
                    elif trial['moved']:
                        reason = 'No room to move the boxes after it'
                    else:
                        reason = _locked_reason(project, trial['pins'],
                                                locked_layers) \
                            or _locked_on_moved(project, card['id'], trial,
                                                locked_layers)
            out.append(_entry(device, current, reason, detail))
        return out
    current = proc.get('deviceId')
    chassis = catalog.unit_is_chassis(proc)
    # Only a processor with a locked screen on it needs each swap tried
    # out to see whether it would unplug one.
    card_ids = {c.get('id') for c in _cards(proc)}
    mine = [p for p in _pins(project) if p['cardId'] in card_ids]
    any_locked = bool(_locked_reason(project, mine, locked_layers))
    for device in catalog.devices('processor'):
        if catalog.is_chassis(device) != chassis:
            continue
        reason = ''
        if device['id'] != current:
            reason = _platform_reason(project, proc, device)
            if not reason and any_locked:
                trial = plan(project, proc, None, device)
                reason = _locked_reason(project, trial['pins'],
                                        locked_layers)
        out.append(_entry(device, current, reason, ''))
    return out


def _entry(device, current, reason, detail):
    return {'id': device['id'], 'name': device.get('name', device['id']),
            'vendor': device.get('vendor', ''),
            'current': device['id'] == current,
            'reason': reason, 'detail': detail or reason}


# ── Over the new model's limits (owner, 2026-12-02) ─────────────────────
#
# "warn first then have to click allow or cancel": a swap that would leave
# the new model past a limit the catalog documents is warned about before
# it goes through, and the person picks Allow (the swap as always, unplug
# list and all) or Cancel (nothing changes). The limits are the two a port
# placement is refused on today, read the same way off the same measures
# the page sends with its screens:
# - a processor's processing canvas (port_assignment.canvas_spans, off
#   each port's Pixel Map rect - the Brompton canvases in the catalog);
# - a box's link cap (port_assignment.link_loads, off each port's pixels -
#   a box on a QD-S output).
# A model the catalog gives no figure for is never warned about. Per-port
# pixel capacity is not one of them: it is read off the screen's own
# Processing setting, which the platform wall already holds the swap to.

def _size_text(w, h):
    return f'{w} x {h}'


def canvas_takes_text(spec, ull=False):
    """What a canvas takes, said after "the S4 takes": "1920 x 1080, 1080
    x 1920 or 720 x 2880", "4096 x 2160, or up to 4094 wide and 4095 tall
    within 9,000,000 px", "up to 65,535 wide or tall"."""
    custom = spec.get('custom')
    ull_rule = spec.get('ull') if ull else None
    sizes = [_size_text(pw, ph) for pw, ph in spec.get('presets') or []]
    if custom:
        max_h = custom.get('maxH')
        if ull_rule and ull_rule.get('maxH') is not None:
            max_h = ull_rule['maxH']
        if ull_rule and ull_rule.get('presets') is False:
            sizes = []
        head = f'{sizes[0]}, or ' if sizes else ''
        return (f'{head}up to {custom["maxW"]} wide and {max_h} tall '
                f'within {custom["maxPixels"]:,} px')
    if sizes:
        return sizes[0] if len(sizes) == 1 \
            else ', '.join(sizes[:-1]) + ' or ' + sizes[-1]
    if spec.get('maxW') == spec.get('maxH'):
        return f'up to {spec["maxW"]:,} wide or tall'
    return f'up to {spec["maxW"]:,} wide and {spec["maxH"]:,} tall'


def _canvas_line(rec, device):
    """"SR CENTER: canvas 4352 x 2160, the S4 takes 1920 x 1080 ..." """
    spec = catalog.canvas_spec(device)
    what, _plural = catalog.canvas_span_screens(rec['screens'])
    name = (device or {}).get('name') or 'new model'
    lead = 'with low latency on, ' if rec['ull'] and (spec or {}).get('ull') \
        else ''
    return (f'{what}: canvas {_size_text(rec["width"], rec["height"])}, '
            f'{lead}the {name} takes {canvas_takes_text(spec, rec["ull"])}.')


def _link_line(rec):
    """"SL on box XD A: 6.4M px, its 10G link takes up to 5.25M px at 8-bit
    60 Hz." """
    load, cap = assignment._mpx(rec['load']), assignment._mpx(rec['cap'])
    if load == cap:
        load, cap = f'{rec["load"]:,}', f'{rec["cap"]:,}'
    link = f'{rec["rate"]} link' if rec['rate'] else 'link'
    what, _plural = catalog.canvas_span_screens(
        [(n, None) for n in rec.get('screens') or []])
    who = f'{what} on box {rec["title"]}' if rec.get('screens') \
        else f'Box {rec["title"]}'
    return (f'{who}: {load} px, its {link} takes up to {cap} px at '
            f'{assignment._settings_text(rec["settings"])}.')


def over_limits(project, proc, cvt_id, device, screens):
    """What swapping `proc` (or its box `cvt_id`) to `device` would leave
    past a documented limit, one plain line each, [] where nothing is.
    `screens` are the page's screens with their measures (portRects for a
    canvas, portPixels for a link cap), as a placement sends them; a screen
    without them adds nothing, so with none sent nothing is ever over.

    Measured on the swap's own plan (plan): the screen ports the new model
    keeps and the ones that move with the boxes after it, on the record as
    it would be. A processor swap is held to the
    new model's limits as they stand (the limit itself changed); anything
    else only where the swap made it worse, the way a placement is."""
    if not screens:
        return []
    trial = plan(project, proc, cvt_id, device)
    processors = [p for p in (project or {}).get('processors') or []
                  if isinstance(p, dict)]
    after_procs = [trial['proc'] if p.get('id') == proc.get('id') else p
                   for p in processors]
    pins = _pins(project)
    state_before = {'pins': pins}
    state_after = {'pins': trial['pinsAfter']}
    swapped = not cvt_id
    lines = []

    before = assignment.canvas_spans(processors, screens, state_before)
    after = assignment.canvas_spans(after_procs, screens, state_after)
    rec = after.get(proc.get('id'))
    if rec and not rec['fits']:
        was = before.get(proc.get('id'))
        worse = not was or was['fits'] or rec['width'] > was['width'] \
            or rec['height'] > was['height'] or (rec['ull'] and not was['ull'])
        if swapped or worse:
            lines.append(_canvas_line(rec, catalog.get_device(
                trial['proc'].get('deviceId'))))

    mine = {b.get('id') for c in _cards(trial['proc'])
            for b in c.get('cvts') or []}
    loads_before = assignment.link_loads(processors, screens, state_before)
    loads_after = assignment.link_loads(after_procs, screens, state_after)
    for box_id, rec in loads_after.items():
        cap = rec['cap']
        if box_id not in mine or not cap or rec['load'] <= cap:
            continue
        was = loads_before.get(box_id)
        if was and was['cap'] \
                and was['load'] / was['cap'] >= rec['load'] / cap:
            continue
        lines.append(_link_line(rec))
    return lines


# ── The swap itself ─────────────────────────────────────────────────────

def _card_count(card):
    return catalog.port_limit(card.get('deviceId'),
                              card.get('mode'))['count']


def _settle_pairings(processors, swapped):
    """Let go of the backup pairings on the cards `swapped` names whose
    port counts no longer match: a 1:1 backup mirrors port for port, so
    the counts must agree (routes_processors._check_backup_card), and a
    hand-picked backup port past the ports a card has names nothing.
    Returns the sentences that say what went."""
    said = []
    every = [(p, c) for p in processors or [] for c in _cards(p)]
    by_id = {c.get('id'): (p, c) for p, c in every}
    for cid in swapped:
        if cid not in by_id:
            continue
        proc, card = by_id[cid]
        count = _card_count(card)
        backup = card.get('backupCardId')
        if backup and backup in by_id:
            bproc, bcard = by_id[backup]
            if count is None or _card_count(bcard) != count:
                card.pop('backupCardId', None)
                said.append(f'{catalog.card_display_name(bcard, bproc)} '
                            f'no longer backs it up.')
        for oproc, other in every:
            if other is not card and other.get('backupCardId') == cid \
                    and (count is None or _card_count(other) != count):
                other.pop('backupCardId', None)
                said.append(f'It no longer backs up '
                            f'{catalog.card_display_name(other, oproc)}.')
        cleared = []
        for oproc, other in every:
            entries = other.get('backupPorts') or {}
            for key in list(entries):
                rec = entries[key] or {}
                try:
                    main = int(key)
                    port = int(rec.get('port'))
                except (TypeError, ValueError):
                    continue
                past = (other is card and count is not None and main > count) \
                    or (rec.get('cardId', other.get('id')) == cid
                        and count is not None and port > count)
                if past:
                    entries.pop(key)
                    cleared.append(main)
            if not entries:
                other.pop('backupPorts', None)
        if cleared:
            n = len(cleared)
            said.append(f'{n} hand-picked backup {_word_plural("port", n)} '
                        f'past port {count} {"was" if n == 1 else "were"} '
                        f'cleared.')
    return said


def _link_keys(proc):
    """{record id: (device id, {link key: link})} for every box and
    link-host card on the processor."""
    out = {}
    for rec in catalog._link_records([proc]):
        links = rec.get('fiberLinks') if isinstance(rec.get('fiberLinks'),
                                                    dict) else {}
        out[rec.get('id')] = (rec.get('deviceId'), dict(links))
    return out


def apply(project, proc, cvt_id, device, next_seq):
    """Swap `proc` (or its box `cvt_id`) to `device`, in place, and say
    what it unplugged and which boxes moved with it. The caller has already
    checked the swap is offered (candidates). Returns {'title', 'old',
    'new', 'pins', 'pinsMoved', 'faces', 'boxesMoved', 'boxesStay',
    'cardsGone', 'boxesGone', 'links', 'pairings', 'redundancyOff',
    'loops', 'mixed', 'cables'}; the cards that went are for the caller
    to drop (their pins and backup links, routes_processors)."""
    before = catalog.resolve_processor(proc)
    rcards = _resolved_cards(before)
    if cvt_id:
        _card, cvt = _box_of(proc, cvt_id)
        rbox = next((b for c in rcards.values() for b in c.get('cvts') or []
                     if b.get('id') == cvt_id), {})
        title = rbox.get('displayTitle') or (cvt.get('name') or '').strip() \
            or rbox.get('deviceName') or cvt_id
        old = (catalog.get_device(cvt.get('deviceId')) or {}).get(
            'name', cvt.get('deviceId'))
    else:
        old_device = catalog.get_device(proc.get('deviceId')) or {}
        title = (proc.get('name') or '').strip() \
            or old_device.get('name', proc.get('deviceId'))
        old = old_device.get('name', proc.get('deviceId'))
    # Box titles and link names as they read BEFORE the swap: a box that
    # goes is named the way the tray named it.
    box_titles = _box_titles(before)
    card_titles = {cid: catalog.card_display_name(c, proc)
                   for cid, c in rcards.items()}
    links_before = _link_keys(proc)
    cables_before = {}
    for card in _cards(proc):
        cables_before[card.get('id')] = len(card.get('portCables') or {})
        for cvt in card.get('cvts') or []:
            cables_before[cvt.get('id')] = len(cvt.get('portCables') or {})

    pins_before = _pins(project)
    trial = plan(project, proc, cvt_id, device, next_seq)
    # The processor record keeps its identity: the same dict, in the same
    # place in the list, now holding the swapped copy.
    proc.clear()
    proc.update(trial['proc'])
    swapped = [] if cvt_id else [c.get('id') for c in _cards(proc)]
    pairings = _settle_pairings(project.get('processors') or [], swapped)

    # The pins on sockets the new model does not have come off; a pin
    # that already named no socket stays as it was (it is not this swap's).
    # A box swap's come off with the moved boxes' screens put on their new
    # numbers, everything else on those boxes along with them.
    dropped, shift = [], trial['shift']
    if cvt_id:
        card, _cvt = _box_of(proc, cvt_id)
        cleared = _move_along(project, proc, card, shift, pins_before,
                              trial['pinsAfter'])
        dropped = trial['pins']
        if cleared:
            pairings.append(
                f'{cleared} hand-picked backup '
                f'{_word_plural("port", cleared)} on it '
                f'{"was" if cleared == 1 else "were"} cleared.')
        card_id = card.get('id')
    for cid, lost in trial['lost'].items():
        if not lost or cvt_id:
            continue
        mine = [p for p in _pins(project) if p['cardId'] == cid]
        alive = set(_socket_map(trial['after']).get(cid) or {}) | {
            p['port'] for p in mine if p['port'] not in lost}
        dropped += assignment.prune_pins_off_sockets(project, cid, alive)

    # Port cables on sockets that are gone go with them.
    after_cards = _resolved_cards(trial['after'])
    for card in _cards(proc):
        rc = after_cards.get(card.get('id')) or {}
        if not cvt_id:
            catalog.prune_cable_store(card, [p['number'] for p in
                                             rc.get('ports') or []])
        rboxes = {b['id']: b for b in rc.get('cvts') or []}
        for cvt in card.get('cvts') or []:
            if cvt_id and cvt.get('id') != cvt_id:
                continue
            rb = rboxes.get(cvt.get('id')) or {}
            catalog.prune_cable_store(cvt, [p['number'] for p in
                                            rb.get('ports') or []])
            if cvt_id and cvt.get('copyRole') and not rb.get('copyRoleChoice'):
                cvt.pop('copyRole', None)
    cables = 0
    for card in _cards(proc):
        cables += cables_before.get(card.get('id'), 0) \
            - len(card.get('portCables') or {})
        for cvt in card.get('cvts') or []:
            cables += cables_before.get(cvt.get('id'), 0) \
                - len(cvt.get('portCables') or {})

    # Links the new model has no input for go (settle_fiber's own rule);
    # the ones on boxes that went went with them.
    catalog.settle_fiber(project)
    links_after = _link_keys(proc)
    links = []
    for rid, (dev_id, held) in links_before.items():
        if rid not in links_after:
            continue
        now = links_after[rid][1]
        old_dev = catalog.get_device(dev_id)
        for key, link in held.items():
            if key in now:
                continue
            links.append({
                # whose link: '' for the box that was swapped
                'owner': '' if cvt_id and rid == cvt_id
                else (box_titles.get(rid) or card_titles.get(rid) or rid),
                'what': (f'{link.get("copper")} link'
                         if isinstance(link, dict) and 'copper' in link
                         else 'fiber link'),
                'where': catalog.fiber_link_title(key, old_dev)})

    # The face number each lost socket wore, for the message: a box's own
    # port number ("Ports 11 and 12"), else the unit's.
    faces = {}
    sockets_before = _socket_map(before)
    for p in dropped:
        port = (sockets_before.get(p['cardId']) or {}).get(p['port'])
        local = (port or {}).get('localNumber')
        faces[(p['cardId'], p['port'])] = local if (cvt_id and local) \
            else p['port']
    # The boxes that moved, each with the trunk it is on now and how many
    # screens went along, and the ones that could not go with their pair.
    trunk_of = {b['id']: b.get('trunkTitle') or ''
                for c in after_cards.values() for b in c.get('cvts') or []}
    carried = _screens_moved(project, pins_before, trial, card_id) \
        if cvt_id else {}
    boxes_moved = [{'title': box_titles[bid], 'to': trunk_of[bid],
                    'screens': len(carried.get(bid) or [])}
                   for bid in (shift or {}).get('boxes') or []]
    return {
        'boxesMoved': boxes_moved,
        'boxesStay': [{'title': box_titles[bid], 'pair': box_titles[pair],
                       'on': trunk_of[bid], 'why': why}
                      for bid, pair, why in trial['stays']],
        'pinsMoved': trial['pinsAfter'] != pins_before,
        'title': title, 'old': old, 'new': device.get('name', device['id']),
        'box': bool(cvt_id),
        # Whether the new model has trunks to hang a box off at all: where
        # it has none (an SX40 made an M2) the boxes that went are gone for
        # good, and the message must not ask for them to be placed again.
        'takesBoxes': bool(cvt_id) or catalog.is_chassis(device)
        or bool(device.get('trunks')),
        # a chassis's ports are told card by card
        'chassis': not cvt_id and catalog.is_chassis(device),
        'pins': dropped, 'faces': faces,
        'cardsGone': trial['gone']['cards'],
        'cardTitles': card_titles,
        'boxesGone': [box_titles.get(b) or b for b in trial['gone']['boxes']],
        'links': links, 'pairings': pairings,
        'redundancyOff': trial['gone']['redundancyOff'],
        'loops': trial['gone']['loops'], 'mixed': trial['gone']['mixed'],
        'cables': max(cables, 0),
    }


def note(report, project, extra_pins=(), mirrors=()):
    """The reply's message: what was swapped and, in plain words, which
    boxes moved ("P2 moved to OPT 2 with its screens.") and what was
    unplugged - "Swapped SRO A to XD. Ports 11 and 12 were unplugged: SL
    OUTBOARD ports 8 and 9. Place them again." `extra_pins` are the pins
    that came off with the cards that went; `mirrors` the (mirror, source)
    names of mirror screens that stopped."""
    names = {lid: (l.get('name') or f'Screen {lid}')
             for lid, l in _layers(project).items()}
    parts = [f'Swapped {report["title"]} to {report["new"]}.']
    replace = False
    for box in report['boxesMoved']:
        along = {0: '', 1: ' with its screen'}.get(box['screens'],
                                                   ' with its screens')
        parts.append(f'{box["title"]} moved to {box["to"]}{along}.')
    for box in report['boxesStay']:
        parts.append(
            f'{box["title"]}, the backup of {box["pair"]}, stays on '
            f'{box["on"]} until it has room to follow.'
            if box['why'] == 'backup' else
            f'{box["title"]} stays on {box["on"]} until its mirror box '
            f'{box["pair"]} has room to move with it.')
    boxes = list(report['boxesGone'])
    if boxes and not report.get('takesBoxes', True):
        # A model with no trunks takes no boxes: they are not waiting to
        # be placed again, they are gone (one undo brings them back).
        parts.append(f'The {report["new"]} takes no boxes, so '
                     f'{and_list(boxes)} '
                     f'{"was" if len(boxes) == 1 else "were"} removed.')
        boxes = []
    for title in boxes:
        parts.append(f'Box {title} was unplugged.')
        replace = True
    gone_cards = set(report['cardsGone'])
    pins = list(report['pins']) + [p for p in extra_pins]
    # One sentence per card the pins came off, card by card; a card that
    # went says so in the same sentence.
    by_card = {cid: [] for cid in report['cardsGone']}
    for p in pins:
        by_card.setdefault(p['cardId'], []).append(p)
    for cid, group in by_card.items():
        card_title = report['cardTitles'].get(cid) or cid
        screens = {}
        for p in sorted(group, key=lambda q: q['index']):
            screens.setdefault(p['layerId'], []).append(p['index'] + 1)
        where = and_list(
            f'{names.get(lid, f"Screen {lid}")} '
            f'{_word_plural("port", len(ns))} {numbers_text(ns)}'
            for lid, ns in screens.items())
        replace = True
        if cid in gone_cards:
            parts.append(f'{card_title} was unplugged'
                         + (f': {where}.' if where else '.'))
            continue
        faces = sorted({report['faces'].get((cid, p['port']), p['port'])
                        for p in group})
        if report['chassis']:
            head = f'{card_title} '                    f'{_word_plural("port", len(faces))} {numbers_text(faces)}'
        else:
            head = f'{_word_plural("Port", len(faces))} {numbers_text(faces)}'
        verb = 'was' if len(faces) == 1 else 'were'
        parts.append(f'{head} {verb} unplugged: {where}.')
    for link in report['links']:
        whose = f"Box {link['owner']}'s" if link['owner'] else 'Its'
        parts.append(f"{whose} {link['what']} on {link['where']} was "
                     f"unplugged.")
        replace = True
    parts += report['pairings']
    if report['redundancyOff']:
        parts.append(f'Redundancy was switched off: the {report["new"]} '
                     f'has none.')
    if report['loops']:
        parts.append('Its redundancy backup picks were cleared.')
    if report['mixed']:
        parts.append('Mixed redundancy was cleared.')
    for mirror, source in mirrors:
        parts.append(f'{mirror} no longer mirrors {source}.')
    if replace:
        parts.append('Place them again.')
    return ' '.join(parts)


def log_details(report, extra_pins=()):
    """The swap's log line: the item, the old and new model, the boxes that
    moved and what was unplugged."""
    pins = list(report['pins']) + list(extra_pins)
    return {
        'item': report['title'], 'from': report['old'], 'to': report['new'],
        'moved': [{'box': b['title'], 'to': b['to'], 'screens': b['screens']}
                  for b in report['boxesMoved']],
        'unplugged': {
            'pins': [{'layerId': p['layerId'], 'index': p['index'],
                      'cardId': p['cardId'], 'port': p['port']} for p in pins],
            'boxes': report['boxesGone'],
            'cards': [report['cardTitles'].get(c) or c
                      for c in report['cardsGone']],
            'links': report['links'], 'pairings': report['pairings'],
            'cables': report['cables'],
            'redundancyOff': report['redundancyOff'],
        },
    }


def log_message(report, extra_pins=()):
    """One plain line for the log: 'Model swap: SRO A XD-S to XD; unplugged
    2 screen ports, box C', and before that '; moved P2 to OPT 2' where
    boxes moved."""
    bits = []
    pins = len(report['pins']) + len(list(extra_pins))
    if pins:
        bits.append(f'{pins} screen {_word_plural("port", pins)}')
    bits += [f'box {b}' for b in report['boxesGone']]
    bits += [report['cardTitles'].get(c) or c for c in report['cardsGone']]
    bits += [f"{l['what']} on {l['where']}" for l in report['links']]
    bits += [p.rstrip('.') for p in report['pairings']]
    if report['cables']:
        bits.append(f'{report["cables"]} port '
                    f'{_word_plural("cable", report["cables"])}')
    if report['redundancyOff']:
        bits.append('redundancy')
    text = f'Model swap: {report["title"]} {report["old"]} to {report["new"]}'
    if report['boxesMoved']:
        text += '; moved ' + ', '.join(
            f'{b["title"]} to {b["to"]}' for b in report['boxesMoved'])
    return text + (f'; unplugged {", ".join(bits)}' if bits else
                   '; nothing unplugged')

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
snakes, port names, backup picks and fiber (_move_along). A box's input
switch (2 OPT to 1, 1 to 2) is the same change and goes the same way
(`inputs`). What holds still:
a box put straight on a copy OPT, a gap a box delete left (delete_cvt), and
a primary whose mirror box has no room to go with it. The reply says which
boxes moved and where to.

A PROCESSOR'S NEW MODEL may number its ports another way and take fewer
boxes. The boxes it keeps keep everything on them, at the numbers their
sockets have now. A box it does not keep is unplugged with its screens,
which are listed - never left on a number that is another box's now. Where
the new model takes no boxes at all, the screens on numbers the unit has at
its own ports stay on them, as they do the other way round.

TWO MORE EDITS RENUMBER PORTS and go by the same rule: no screen is left on
a port that is gone, or on one it was not put on, unsaid. A mode switch
(switch_plan) unplugs the screens on ports the new mode does not have. A box
taken off a unit with ports of its own (removal_plan) leaves its screens on
the unit's own ports of those numbers, and the note says so; the boxes after
it slide up with everything on them, and a screen whose number one of them
gives now is unplugged. On a card whose ports are all in boxes a removed box
leaves a gap, as before.

A SNAKE OUTLIVES THE CHANGE (owner, 2026-12-23: snakes go when hardware is
removed, "Unless hardware is converted"). A model change, an input switch
and a mode switch keep every snake with its name and length:
its ports go along with their box, screen or no screen. A port that is not
there any more, or on a box the new model does not take, leaves it, and
only a snake with no port left goes, which the reply names.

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

import i18n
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
    """'A', 'A and B', 'A, B and C', each page listing them its own way."""
    items = list(items)
    if len(items) < 2:
        return items[0] if items else ''
    return i18n.put('{names}', names=items)


# ── Applying a model to a copy of the record ────────────────────────────

def _retarget_box(proc, card, cvt, device, rcard, inputs=None):
    """Make `cvt` (on `card`) a `device`, keeping its footprint where the
    new box can run on the trunks it holds (a CVT4K-S takes one OPT in a
    CVT10's place), or with `inputs` set its input switch to that. Where the
    footprint does change, the boxes after it close up or make room
    (_Layout). Returns (why, stays): why it cannot,
    '' or plan's `moved` word, and the boxes that could not go along with
    their pair."""
    old_takes = catalog.box_trunks_in(cvt)
    full = catalog.trunks_in(device)
    one = bool(catalog.single_input(device)) and old_takes == 1 and full > 1
    if inputs is not None:
        catalog.store_box_inputs(cvt, device, inputs)
    else:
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

    def fits_apart(self, at):
        """Whether every box in `at` is on trunks of its own that the card
        has, on its own side of the split."""
        held = set()
        for b, start in at.items():
            run = set(range(start, start + self.takes[b]))
            if start < 0 or max(run) >= self.trunks or run & held \
                    or (start >= self.split) != self.is_copy(b):
                return False
            held |= run
        return True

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
        if not self.fits_apart(at) or any(
                self.at[b] < start < self.split < start + self.takes[b]
                for b, start in at.items()):
            return False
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


def plan(project, proc, cvt_id, device, next_seq=None, inputs=None):
    """What swapping `proc` (or its box `cvt_id`) to `device` would do - or,
    with `inputs`, setting the box's input switch to that - worked out on a
    COPY of the processor: {'proc' (the copy), 'before', 'after'
    (resolved), 'pins' (the pins that come off: on sockets that are gone,
    on boxes and cards that go), 'pinsAfter' (every pin as it would be),
    'gone', 'moved', 'shifts' ({card id: what goes along with the boxes on
    it, _shift}), 'stays' (_Layout)}.

    `moved` is '' or why a box swap has no room: 'room' where the box
    cannot keep its own trunk, 'others' where the boxes after it cannot
    make the room it needs. A processor swap leaves `moved` ''."""
    before = catalog.resolve_processor(proc)
    sim = copy.deepcopy(proc)
    gone = {'cards': [], 'boxes': [], 'redundancyOff': False,
            'loops': False, 'mixed': False}
    moved, stays, only = '', [], None
    was = _resolved_cards(before)
    if cvt_id:
        card, cvt = _box_of(sim, cvt_id)
        only = card.get('id')
        moved, stays = _retarget_box(sim, card, cvt, device, was.get(only),
                                     inputs)
    else:
        gone = _retarget_processor(sim, device, next_seq or _sim_seq())
    trial = _worked_out(project, before, sim, gone, only, cvt_id)
    if cvt_id:
        now = _resolved_cards(trial['after'])
        moved = moved or _off_its_trunks(was.get(only) or {},
                                         now.get(only) or {}, cvt_id)
    return dict(trial, moved=moved, stays=stays)


def _worked_out(project, before, sim, gone=None, only=None, cvt_id=None,
                removed=None):
    """plan's answer for `sim`, the changed copy of a processor that
    resolved to `before`: `only` the card a box edit is on, `cvt_id` the box
    that changed model or inputs, `removed` the one taken off. Its 'back' is
    the pins that were on that box and are on the unit's own ports now."""
    gone = gone or {'cards': [], 'boxes': []}
    after = catalog.resolve_processor(sim)
    was, now = _resolved_cards(before), _resolved_cards(after)
    every = _pins(project)
    pins = [p for p in every if p['cardId'] in gone['cards']]
    pins_after = [p for p in every if p['cardId'] not in gone['cards']]
    shifts = {}
    for cid in now:
        if cid in was and only in (None, cid):
            shifts[cid] = _shift(was[cid], now[cid], cvt_id, removed)
            off, pins_after = _shift_pins(pins_after, cid, shifts[cid])
            pins += off
    return {'proc': sim, 'before': before, 'after': after, 'pins': pins,
            'pinsAfter': pins_after, 'gone': gone, 'moved': '',
            'shifts': shifts, 'stays': [],
            'back': [p for p in pins_after if p['cardId'] in shifts
                     and p['port'] in shifts[p['cardId']]['back']]}


def switch_plan(project, proc, card_id, change):
    """What a mode switch would do: `change` writes it on a card (the one
    on the copy worked on). See plan."""
    sim = copy.deepcopy(proc)
    change(next(c for c in _cards(sim) if c.get('id') == card_id))
    return _worked_out(project, catalog.resolve_processor(proc), sim,
                       only=card_id)


def removal_plan(project, proc, cvt_id):
    """What taking box `cvt_id` off `proc` would do. See plan."""
    before = catalog.resolve_processor(proc)
    sim = copy.deepcopy(proc)
    card, cvt = _box_of(sim, cvt_id)
    # On a box-fed device the box IS the trunk's sockets, so C must not
    # slide down onto B's trunk when B goes: B's sockets are gone, C's stay
    # 21-30, and a box added later takes the empty trunk.
    rcard = _resolved_cards(before).get(card.get('id')) or {}
    if rcard.get('boxFed'):
        catalog.hold_box_trunks(card, rcard)
    card['cvts'].remove(cvt)
    # A backup whose primary is gone is just a box again. Left pointing at a
    # deleted id, it would jump back onto a backup trunk the moment an id
    # was ever reused - so the link goes with the thing it named.
    for other in card['cvts']:
        for link in ('backupOf', 'copyOf'):
            if other.get(link) == cvt_id:
                other.pop(link, None)
    return _worked_out(project, before, sim, only=card.get('id'),
                       removed=cvt_id)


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


def _shift(rcard, now_card, cvt_id, removed=None):
    """What moves on a card where box `cvt_id` changed and the boxes after
    it moved, or (None) where the unit's model changed under every box on
    it: {'ports' {card-wide number: its new one}, 'gone' (numbers whose
    socket is not there any more), 'keys' {box id: {store key: its new key,
    or None}}, 'trunks' {old trunk: new}, 'free' (trunks a box gave up),
    'taken' (trunks a moved box is on now), 'count' (the trunks the card
    has now), 'boxes' (ids of the boxes on other trunks, in trunk order),
    'turned' {box id: the store keys whose socket was a port of its own and
    is a backup output now, or the other way round}, 'back' (the numbers box
    `removed` gave that are the unit's own ports now)}."""
    was = {b['id']: b for b in rcard.get('cvts') or []}
    now = {b['id']: b for b in now_card.get('cvts') or []}
    out = {'ports': {}, 'gone': set(), 'keys': {}, 'trunks': {},
           'free': set(), 'taken': set(), 'boxes': [], 'turned': {},
           'back': set(), 'count': now_card.get('trunks') or 0}
    # A unit that takes no boxes has only its own ports, by number.
    unboxed = not out['count']
    held = {p['number']: p.get('cvtId') for p in rcard.get('ports') or []}
    holds = {p['number']: p.get('cvtId') for p in now_card.get('ports') or []}
    for bid, b in was.items():
        a = now.get(bid) or {}
        start, on = b.get('trunkIndex'), a.get('trunkIndex')
        for i in range(b.get('trunksIn') or 1):
            if not isinstance(start, int):
                break
            if not isinstance(on, int) or i >= (a.get('trunksIn') or 1):
                out['free'].add(start + i)
            elif on != start:
                out['trunks'][start + i] = on + i
                out['taken'].add(on + i)
        if a and on != start and bid != cvt_id:
            out['boxes'].append(bid)
        if bid in (cvt_id, removed) or (not a and unboxed):
            continue
        before, after = _faces(b), _faces(a)
        keys = {key: after.get(face) for face, key in before.items()}
        # A box that only backs others up gives no port of its own, even
        # where it names the ones it copies by their numbers.
        turned = {key for key, new in keys.items() if new is not None
                  and (key.isdigit() and held.get(int(key)) == bid)
                  != (new.isdigit() and holds.get(int(new)) == bid)}
        if before != after or turned:
            out['keys'][bid], out['turned'][bid] = keys, turned
    out['boxes'].sort(key=lambda bid: now[bid].get('trunkIndex') or 0)
    out['free'] -= set(out['trunks'])
    for port in rcard.get('ports') or []:
        n, bid = port['number'], port.get('cvtId')
        if bid in out['keys']:
            key = out['keys'][bid].get(str(n))
            if key is None or str(n) in out['turned'][bid]:
                out['gone'].add(n)
            elif int(key) != n:
                out['ports'][n] = int(key)
        elif bid and bid == removed and n in holds and holds[n] is None:
            out['back'].add(n)
        elif n not in holds or (bid and bid == removed) \
                or (bid and bid == cvt_id and holds[n] != bid) \
                or (not bid and holds[n] in out['boxes']):
            # The changed box has it no more (the unit may have an RJ45 of
            # its own of that number, but nobody put the screen there), or
            # it was an RJ45 whose number a moved box gives now.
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


def _carry_out(project, proc, trial, pins_before, moves=True, names=True):
    """Write a worked-out change (plan) into the show, the processor's own
    record aside: the pins, everything the moved boxes take along
    (_move_along; `moves` False where no box moves) and the Fiber Plan's
    ends. `names` as in _move_along, and always where a box moved. The pins on cards that went are the
    caller's to drop. Returns (whether any pin changed, how many hand-picked
    backup ports were cleared, _move_fiber_ends' list)."""
    gone_cards = trial['gone']['cards']
    pins_moved = [p for p in pins_before if p['cardId'] not in gone_cards] \
        != trial['pinsAfter']
    state = project.get(assignment.STATE_KEY)
    if isinstance(state, dict) and pins_moved:
        state['pins'] = trial['pinsAfter'] + [
            p for p in pins_before if p['cardId'] in gone_cards]
    rcards = _resolved_cards(trial['before'])
    cleared, ends_off = 0, []
    for card in _cards(proc):
        cid = card.get('id')
        shift = trial['shifts'].get(cid)
        if not shift:
            continue
        if moves:
            cleared += _move_along(project, card, shift, pins_before,
                                   names or bool(shift['boxes']))
        ends_off += _move_fiber_ends(
            project, f'{proc.get("id")}:{cid}:', shift,
            (rcards.get(cid) or {}).get('trunkTitles') or [])
    return pins_moved, cleared, ends_off


def _move_along(project, card, shift, pins, names=True):
    """Write one card's moved numbers into every store that names them (the
    list above), `pins` the show's pins before the change. Without `names`
    the typed port names and backup picks stay as they are: a mode switch
    that moves no box finds them again when it is switched back. Returns how
    many hand-picked backup ports went with the sockets that are gone."""
    if not shift['keys'] and not shift['gone']:
        return 0
    for cvt in card.get('cvts') or []:
        keys = shift['keys'].get(cvt.get('id'))
        if keys:
            # A cable runs from its port to a screen, so one on a port that
            # is a backup output now goes with the screen that came off.
            turned = shift['turned'].get(cvt.get('id')) or ()
            _put(cvt, 'portCables', {
                keys.get(str(k), str(k)): rec
                for k, rec in (cvt.get('portCables') or {}).items()
                if keys.get(str(k), str(k)) is not None
                and str(k) not in turned})
    _move_snakes(project, shift['keys'])
    return _move_names(project, card, shift, pins) if names else 0


def _move_names(project, card, shift, pins):
    """_move_along for the typed port names, the RJ45 choices and the
    hand-picked backup ports."""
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
    return cleared


def _move_snakes(project, moved):
    """Every snake's ports on the moved boxes, at the numbers those sockets
    have now (`moved`: _shift's 'keys'). A socket that is gone leaves. A
    snake names a backup output by the port it backs up; where the same box
    gives that port too and a snake is on it, the backup output leaves."""
    if not moved:
        return
    snakes = project.get('snakes') or []

    def key_of(m):
        keys = moved.get(m.get('id')) if m.get('kind') == 'cvt' else None
        if not keys:
            return str(m.get('socket'))
        n = str(m.get('socket'))
        return keys.get(n) or keys.get(f'r{n}') or ''

    held = {(m.get('id'), key_of(m)) for snake in snakes
            for m in snake.get('members') or []}
    for snake in snakes:
        members = []
        for m in snake.get('members') or []:
            if m.get('kind') == 'cvt' and moved.get(m.get('id')):
                key = key_of(m)
                n = key.lstrip('r')
                if not n or (key != n and (m.get('id'), n) in held):
                    continue
                m = dict(m, socket=int(n))
            members.append(m)
        snake['members'] = members


def _settle_snakes(project):
    """Take what is not there any more out of the show's snakes. Returns
    the names of the snakes that had nothing else in them and went."""
    before = list(catalog.show_snakes(project))
    catalog.prune_show_snakes(project)
    kept = {id(s) for s in catalog.show_snakes(project)}
    return [(s.get('name') or '').strip() or i18n.say('a snake')
            for s in before if id(s) not in kept]


def snakes_text(names):
    """'Snake RED was removed: it has no port left.', or '' for none."""
    if not names:
        return ''

    def named(n, first):
        if n == 'a snake':
            return i18n.say('A snake') if first else i18n.say('a snake')
        if n.lower().startswith(('snake', 'a snake')):
            return n[:1].upper() + n[1:] if first else n
        return i18n.say('Snake {name}', name=n) if first else i18n.say('snake {name}', name=n)
    return i18n.sayn('{names} was removed: it has no port left.', '{names} were removed: they have no port left.',
                     len(names), names=and_list(named(n, i == 0) for i, n in enumerate(names)))


def _move_fiber_ends(project, card_outs, shift, titles):
    """The Fiber Plan's ends on the outputs a moved box was on go to the
    outputs it is on now, its backup unit's (':b') with them. An end left
    on an output that is a moved box's now, that a box gave up or that the
    unit does not have comes off: the next box added there would pick its
    strands up. Returns what came off as [(output, fiber)], in words
    (`titles` the card's output names before)."""
    record = catalog.fiber_plan_record(project) or {}
    if not isinstance(record.get('ends'), list):
        return []
    names = {c.get('id'): c.get('name') for c in
             catalog.show_fiber_cables(project) if isinstance(c, dict)}
    ends, off = [], []
    for end in record['ends']:
        # (an output taken off its run goes with its box the same way; there
        # is nothing to say of one that comes off, no fiber was on it)
        out = catalog.fiber_end_output(end)
        lifted = catalog.FIBER_LIFTED if catalog.fiber_end_lifted(end) else ''
        trunk, unit = '', ''
        if isinstance(out, str) and out.startswith(card_outs):
            trunk, colon, unit = out[len(card_outs):].partition(':')
            unit = colon + unit
        if trunk.isdigit():
            n = int(trunk)
            if n in shift['trunks']:
                end = dict(end, out=f'{lifted}{card_outs}'
                                    f'{shift["trunks"][n]}{unit}')
            elif n in shift['taken'] or n in shift['free'] \
                    or n >= shift['count']:
                if lifted:
                    continue
                where = titles[n] if n < len(titles) else i18n.say('output {n}', n=n + 1)
                off.append((i18n.say('{output} of the backup unit', output=where) if unit else where,
                            names.get(end.get('cable')) or i18n.say('its fiber')))
                continue
        ends.append(end)
    if ends != record['ends']:
        record['ends'] = ends
    return off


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
        return assignment._by_unit(
            word,
            i18n.say('{box_rate} box, this card is {rate}', box_rate=box_rate, rate=rate),
            i18n.say('{box_rate} box, this processor is {rate}', box_rate=box_rate, rate=rate),
            i18n.say('{box_rate} box, this {unit} is {rate}', box_rate=box_rate, unit=word, rate=rate)), why
    trunks = card_device.get('trunks') or 0
    need = catalog.box_trunks_in({'inputs': inputs}, device)
    free = trunks - catalog.trunks_used(rest)
    if need > free and catalog.can_add_cvt(
            dict(rest, cvts=[]), device['id'], inputs)[0]:
        tw = card_device.get('trunkWord')
        said = {'free': max(free, 0)}
        return (i18n.sayn('Needs {n} {output}, {free} free', 'Needs {n} {output}, {free} free', need,
                          output=_word_plural(tw, need), **said) if tw else
                i18n.sayn('Needs {n} trunk, {free} free', 'Needs {n} trunks, {free} free', need, **said)), why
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
    """{box id: the screens (layer ids) on it} for the boxes on card
    `card_id` that go to other trunks, `pins` the show's pins before it. A
    mirror box carries the mirrors of the screens on the ports it copies.
    A box that stays on its trunk is not one of them, whatever its ports
    are numbered now: its screens are on the same sockets."""
    on, mirrors = {}, {}
    boxes = trial['shifts'][card_id]['boxes']
    for p in pins:
        if p['cardId'] == card_id:
            on.setdefault(p['port'], []).append(p['layerId'])
    for lid, layer in _layers(project).items():
        if layer.get('dataMirrorOf') not in (None, ''):
            mirrors.setdefault(str(layer['dataMirrorOf']), []).append(lid)
    out = {}
    for n, port in (_socket_map(trial['before']).get(card_id) or {}).items():
        if port.get('cvtId') not in boxes:
            continue
        lids = out.setdefault(port.get('cvtId'), [])
        lids += on.get(n, [])
        for source in on.get(port.get('mirrorOf'), []):
            lids += mirrors.get(source, [])
    return {bid: list(dict.fromkeys(lids)) for bid, lids in out.items()}


def _locked_on_moved(project, trial, locked_layers):
    """Why a locked screen holds a swap that unplugs nothing of it: a box
    carries it and would move ("P2 would move. SL is locked. Unlock it to
    change it."), or ''."""
    titles = _box_titles(trial['before'])
    for card_id in trial['shifts']:
        for bid, lids in _screens_moved(project, _pins(project), trial,
                                        card_id).items():
            why = _locked_reason(project, [{'layerId': i} for i in lids],
                                 locked_layers)
            if why:
                return i18n.say_all([i18n.say('{box} would move.', box=titles.get(bid) or bid), why])
    return ''


def _trial_reason(project, trial, locked_layers):
    """Why a worked-out change (plan) is refused, in a few words, or ''."""
    if trial['moved'] == 'room':
        return i18n.say('No room for it on its OPT')
    if trial['moved']:
        return i18n.say('No room to move the boxes after it')
    return locked_reason(project, trial, locked_layers)


def locked_reason(project, trial, locked_layers):
    """Why a locked screen refuses a worked-out change: it would come off,
    go to the unit's own port, or the box it is on would move. '' where none
    does."""
    return _locked_reason(project, trial['pins'] + trial['back'],
                          locked_layers) \
        or _locked_on_moved(project, trial, locked_layers)


def is_locked_reason(reason):
    """Whether a refusal is the locked-screens rule's own."""
    return reason.endswith(('Unlock it to change it.',
                            'Unlock them to change them.'))


def inputs_plan(project, proc, cvt_id, inputs, locked_layers=None):
    """A box's input switch set to `inputs`, worked out like a box swap:
    (the plan, '' or why it is refused)."""
    device = catalog.get_device(
        _box_of(proc, cvt_id)[1].get('deviceId')) or {}
    trial = plan(project, proc, cvt_id, device, inputs=inputs)
    return trial, _trial_reason(project, trial, locked_layers)


def inputs_text(device, inputs):
    """What the box gear calls an input setting: "1 OPT", or its own name
    ("20G (two fibers)")."""
    return (catalog.box_input_labels(device) or {}).get(inputs) \
        or f'{inputs} {catalog.box_input_word(device)}'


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
            return i18n.say('{platform} screens on it', platform=label)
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
                    reason = _trial_reason(
                        project, plan(project, proc, cvt_id, device),
                        locked_layers)
            out.append(_entry(device, current, reason, detail))
        return out
    current = proc.get('deviceId')
    chassis = catalog.unit_is_chassis(proc)
    # Only a processor with a locked screen on it needs each swap tried
    # out to see whether it would unplug or move one.
    card_ids = {c.get('id') for c in _cards(proc)}
    mine = [p for p in _pins(project) if p['cardId'] in card_ids]
    on = {p['layerId'] for p in mine}
    mine += [{'layerId': lid} for lid, layer in _layers(project).items()
             if str(layer.get('dataMirrorOf') or '') in on]
    any_locked = bool(_locked_reason(project, mine, locked_layers))
    for device in catalog.devices('processor'):
        if catalog.is_chassis(device) != chassis:
            continue
        reason = ''
        if device['id'] != current:
            reason = _platform_reason(project, proc, device)
            if not reason and any_locked:
                reason = _trial_reason(
                    project, plan(project, proc, None, device),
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
        said = {'width': custom['maxW'], 'height': max_h, 'pixels': f'{custom["maxPixels"]:,}'}
        return i18n.say('{size}, or up to {width} wide and {height} tall within {pixels} px',
                        size=sizes[0], **said) if sizes else \
            i18n.say('up to {width} wide and {height} tall within {pixels} px', **said)
    if sizes:
        return catalog._or_list(sizes)
    if spec.get('maxW') == spec.get('maxH'):
        return i18n.say('up to {width} wide or tall', width=f'{spec["maxW"]:,}')
    return i18n.say('up to {width} wide and {height} tall', width=f'{spec["maxW"]:,}',
                    height=f'{spec["maxH"]:,}')


def _canvas_line(rec, device):
    """"SR CENTER: canvas 4352 x 2160, the S4 takes 1920 x 1080 ..." """
    spec = catalog.canvas_spec(device)
    what, _plural = catalog.canvas_span_screens(rec['screens'])
    said = {'screens': what, 'size': _size_text(rec['width'], rec['height']),
            'model': (device or {}).get('name') or i18n.say('new model'),
            'sizes': canvas_takes_text(spec, rec['ull'])}
    if rec['ull'] and (spec or {}).get('ull'):
        return i18n.say('{screens}: canvas {size}, with low latency on, the {model} takes {sizes}.', **said)
    return i18n.say('{screens}: canvas {size}, the {model} takes {sizes}.', **said)


def _link_line(rec):
    """"SL on box XD A: 6.4M px, its 10G link takes up to 5.25M px at 8-bit
    60 Hz." """
    load, cap = assignment._mpx(rec['load']), assignment._mpx(rec['cap'])
    if load == cap:
        load, cap = f'{rec["load"]:,}', f'{rec["cap"]:,}'
    link = i18n.say('{rate} link', rate=rec['rate']) if rec['rate'] else i18n.say('link')
    what, _plural = catalog.canvas_span_screens(
        [(n, None) for n in rec.get('screens') or []])
    who = i18n.say('{screens} on box {box}', screens=what, box=rec['title']) if rec.get('screens') \
        else i18n.say('Box {box}', box=rec['title'])
    return i18n.say('{what}: {load} px, its {link} takes up to {cap} px at {settings}.', what=who,
                    load=load, link=link, cap=cap, settings=assignment._settings_text(rec['settings']))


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
                said.append(i18n.say('{card} no longer backs it up.',
                                     card=catalog.card_display_name(bcard, bproc)))
        for oproc, other in every:
            if other is not card and other.get('backupCardId') == cid \
                    and (count is None or _card_count(other) != count):
                other.pop('backupCardId', None)
                said.append(i18n.say('It no longer backs up {card}.',
                                     card=catalog.card_display_name(other, oproc)))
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
            said.append(i18n.sayn('{n} hand-picked backup port past port {last} was cleared.',
                                  '{n} hand-picked backup ports past port {last} were cleared.',
                                  len(cleared), last=count))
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


def apply(project, proc, cvt_id, device, next_seq, inputs=None):
    """Swap `proc` (or its box `cvt_id`) to `device`, or set the box's
    input switch to `inputs`, in place, and say what it unplugged and which
    boxes moved with it. The caller has already checked it is offered
    (candidates, inputs_plan). Returns {'title', 'old', 'new', 'inputs',
    'pins', 'pinsMoved', 'faces', 'boxesMoved', 'boxesStay', 'endsOff',
    'snakesGone', 'cardsGone', 'boxesGone', 'links', 'pairings', 'redundancyOff',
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
        if inputs is not None:
            old = inputs_text(device, catalog.box_trunks_in(cvt, device))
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
    trial = plan(project, proc, cvt_id, device, next_seq, inputs)
    # The processor record keeps its identity: the same dict, in the same
    # place in the list, now holding the swapped copy.
    proc.clear()
    proc.update(trial['proc'])

    # The pins on sockets that are gone, and on boxes that went, come off;
    # the ones on boxes that moved or are numbered another way go along,
    # with everything else on those boxes. A pin that already named no
    # socket stays as it was (it is not this swap's), and the pins on cards
    # that went are the caller's to drop.
    gone_cards = trial['gone']['cards']
    dropped = [p for p in trial['pins'] if p['cardId'] not in gone_cards]
    pins_moved, cleared, ends_off = _carry_out(project, proc, trial,
                                               pins_before)
    pairings = [_picks_text(cleared)] if cleared else []
    swapped = [] if cvt_id else [c.get('id') for c in _cards(proc)]
    pairings += _settle_pairings(project.get('processors') or [], swapped)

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
            # ...and one on a backup output ('r3') the box no longer has.
            outputs = set(_faces(rb).values())
            _put(cvt, 'portCables', {
                k: rec for k, rec in (cvt.get('portCables') or {}).items()
                if not str(k).startswith('r') or k in outputs})
            if cvt_id and cvt.get('copyRole') and not rb.get('copyRoleChoice'):
                cvt.pop('copyRole', None)
    snakes_gone = _settle_snakes(project)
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
                'what': (i18n.say('{cable} link', cable=link.get('copper'))
                         if isinstance(link, dict) and 'copper' in link
                         else i18n.say('fiber link')),
                'where': catalog._link_said(key, old_dev)})

    # The face number each lost socket wore, for the message: a box's own
    # port number ("Ports 11 and 12"), else the unit's.
    faces = {}
    sockets_before = _socket_map(before)
    for p in dropped:
        port = (sockets_before.get(p['cardId']) or {}).get(p['port'])
        local = (port or {}).get('localNumber')
        faces[(p['cardId'], p['port'])] = local if (cvt_id and local) \
            else p['port']
    trunk_of = _trunk_titles(trial['after'])
    return {
        'boxesMoved': _boxes_moved(project, trial, pins_before),
        # the ones that could not go with their pair
        'boxesStay': [{'title': box_titles[bid], 'pair': box_titles[pair],
                       'on': trunk_of[bid], 'why': why}
                      for bid, pair, why in trial['stays']],
        'pinsMoved': pins_moved, 'endsOff': ends_off,
        'snakesGone': snakes_gone,
        'title': title, 'old': old,
        'new': device.get('name', device['id']) if inputs is None
        else inputs_text(device, inputs),
        'inputs': inputs is not None,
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


def _trunk_titles(rproc):
    return {b['id']: b.get('trunkTitle') or ''
            for c in _resolved_cards(rproc).values()
            for b in c.get('cvts') or []}


def _boxes_moved(project, trial, pins_before):
    """The boxes that moved, each with the trunk it is on now and how many
    screens went along: [{'title', 'to', 'screens'}]."""
    titles, on = _box_titles(trial['before']), _trunk_titles(trial['after'])
    out = []
    for cid, shift in trial['shifts'].items():
        carried = _screens_moved(project, pins_before, trial, cid)
        out += [{'title': titles[bid], 'to': on[bid],
                 'screens': len(carried.get(bid) or [])}
                for bid in shift['boxes']]
    return out


def apply_switch(project, proc, trial):
    """Follow a mode switch the caller has written on `proc` (`trial`, its
    switch_plan): the screens on ports that are gone come off with their
    cables, and the snakes stay with their boxes. A box may change OPT too:
    listed right behind its main, a backup is on OPT 3 in Backup and on
    OPT 2 in Independent, and the main after it moves along; everything on
    them goes too. Returns {'pins' (the ones that came off), 'pinsMoved',
    'boxesMoved', 'endsOff', 'cleared', 'snakesGone'}."""
    pins_before = _pins(project)
    pins_moved, cleared, ends_off = _carry_out(project, proc, trial,
                                               pins_before, names=False)
    return {'pins': trial['pins'], 'pinsMoved': pins_moved,
            'boxesMoved': _boxes_moved(project, trial, pins_before),
            'endsOff': ends_off, 'cleared': cleared,
            'snakesGone': _settle_snakes(project)}


def switch_note(report, project, what, mirrors=()):
    """apply_switch's report in words, '' where nothing moved or came off:
    "Set Card 1 to Backup. Ports 17 and 18 were unplugged: SL ports 1 and 2. Place
    them again." `what` is that first sentence."""
    parts = _moved_text(report['boxesMoved'])
    if report['pins']:
        ports = sorted({p['port'] for p in report['pins']})
        parts.append(_unplugged_text(
            i18n.sayn('Port {ports}', 'Ports {ports}', len(ports), ports=numbers_text(ports)),
            len(ports), report['pins'], project))
    parts += _ends_text(report['endsOff'])
    if report['snakesGone']:
        parts.append(snakes_text(report['snakesGone']))
    if report['cleared']:
        parts.append(_picks_text(report['cleared']))
    parts += [i18n.say('{mirror} no longer mirrors {source}.', mirror=mirror, source=source)
              for mirror, source in mirrors]
    if report['pins']:
        parts.append(i18n.say('Place them again.'))
    return i18n.say_all([what] + parts) if parts else ''


def remove_box(project, proc, trial):
    """Take a box off as worked out (`trial`, its removal_plan), in place.
    Returns {'pins' (the ones that came off), 'pinsMoved', 'boxesMoved',
    'endsOff', 'said' (what the note says past the box and its screens)}."""
    pins_before = _pins(project)
    proc.clear()
    proc.update(trial['proc'])
    # On a box-fed card nothing moves: the other boxes hold their trunks.
    slides = any(not c.get('boxFed') for cid, c in
                 _resolved_cards(trial['before']).items()
                 if cid in trial['shifts'])
    pins_moved, cleared, ends_off = _carry_out(project, proc, trial,
                                               pins_before, moves=slides)
    moved = _boxes_moved(project, trial, pins_before)
    said = _back_text(project, proc, trial) + _moved_text(moved) \
        + _ends_text(ends_off)
    if cleared:
        said.append(_picks_text(cleared))
    return {'pins': trial['pins'], 'pinsMoved': pins_moved,
            'boxesMoved': moved, 'endsOff': ends_off, 'said': said}


def _back_text(project, proc, trial):
    """["WALL ports 1-4 are on the card's own ports 1-4 now."], or []."""
    pins = trial['back']
    if not pins:
        return []
    card = next(c for c in _cards(proc) if c.get('id') == pins[0]['cardId'])
    ports = sorted({p['port'] for p in pins})
    said = {'screens': _screen_ports_text(pins, project),
            'own': i18n.sayn('port {ports}', 'ports {ports}', len(ports), ports=numbers_text(ports))}
    one, unit = len(pins) == 1, _unit_word(proc, card)
    return [assignment._by_unit(
        unit,
        i18n.say("{screens} is on the card's own {own} now." if one else
                 "{screens} are on the card's own {own} now.", **said),
        i18n.say("{screens} is on the processor's own {own} now." if one else
                 "{screens} are on the processor's own {own} now.", **said),
        i18n.say("{screens} is on the {unit}'s own {own} now." if one else
                 "{screens} are on the {unit}'s own {own} now.", unit=unit, **said))]


def _picks_text(n):
    return i18n.sayn('{n} hand-picked backup port on it was cleared.',
                     '{n} hand-picked backup ports on it were cleared.', n)


def _moved_text(boxes):
    """['P2 moved to OPT 2 with its screens.'], one for each box."""
    def moved(box):
        said = {'box': box['title'], 'output': box['to']}
        if not box['screens']:
            return i18n.say('{box} moved to {output}.', **said)
        return i18n.sayn('{box} moved to {output} with its screen.', '{box} moved to {output} with its screens.',
                         box['screens'], **said)
    return [moved(box) for box in boxes]


def _ends_text(ends_off):
    """['OPT 2 was unpatched from TAC A on the Fiber Plan.'], one for each
    fiber."""
    fibers = {}
    for where, fiber in ends_off:
        fibers.setdefault(fiber, []).append(where)
    return [i18n.sayn('{outputs} was unpatched from {fiber} on the Fiber Plan.',
                      '{outputs} were unpatched from {fiber} on the Fiber Plan.', len(outs),
                      outputs=and_list(outs), fiber=fiber)
            for fiber, outs in fibers.items()]


def _screen_ports_text(pins, project):
    """'SL ports 1 and 2 and SR port 4', by screen."""
    names = {lid: assignment._layer_name(l)
             for lid, l in _layers(project).items()}
    screens = {}
    for p in sorted(pins, key=lambda q: q['index']):
        screens.setdefault(p['layerId'], []).append(p['index'] + 1)
    return and_list(
        i18n.sayn('{name} port {ports}', '{name} ports {ports}', len(ns),
                  name=names.get(lid) or i18n.say('Screen {n}', n=lid), ports=numbers_text(ns))
        for lid, ns in screens.items())


def _unplugged_text(head, count, pins, project):
    return i18n.sayn('{ports} was unplugged: {screens}.', '{ports} were unplugged: {screens}.', count,
                     ports=head, screens=_screen_ports_text(pins, project))


def note(report, project, extra_pins=(), mirrors=()):
    """The reply's message: what was swapped (or "Set P1 to 1 OPT.", which
    says nothing where nothing else changed: '') and, in plain words, which
    boxes moved ("P2 moved to OPT 2 with its screens.") and what was
    unplugged - "Swapped SRO A to XD. Ports 11 and 12 were unplugged: SL
    OUTBOARD ports 8 and 9. Place them again." `extra_pins` are the pins
    that came off with the cards that went; `mirrors` the (mirror, source)
    names of mirror screens that stopped."""
    parts = [i18n.say('Set {box} to {inputs}.', box=report['title'], inputs=report['new'])
             if report['inputs'] else
             i18n.say('Swapped {old} to {new}.', old=report['title'], new=report['new'])]
    replace = False
    parts += _moved_text(report['boxesMoved'])
    for box in report['boxesStay']:
        parts.append(
            i18n.say('{box}, the backup of {other}, stays on {output} until it has room to follow.',
                     box=box['title'], other=box['pair'], output=box['on'])
            if box['why'] == 'backup' else
            i18n.say('{box} stays on {output} until its mirror box {other} has room to move with it.',
                     box=box['title'], other=box['pair'], output=box['on']))
    boxes = list(report['boxesGone'])
    if boxes and not report.get('takesBoxes', True):
        # A model with no trunks takes no boxes: they are not waiting to
        # be placed again, they are gone (one undo brings them back).
        parts.append(i18n.sayn('The {model} takes no boxes, so {boxes} was removed.',
                               'The {model} takes no boxes, so {boxes} were removed.', len(boxes),
                               model=report['new'], boxes=and_list(boxes)))
        boxes = []
    for title in boxes:
        parts.append(i18n.say('Box {box} was unplugged.', box=title))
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
        replace = True
        if cid in gone_cards:
            where = _screen_ports_text(group, project)
            parts.append(i18n.say('{card} was unplugged: {screens}.', card=card_title, screens=where) if where
                         else i18n.say('{card} was unplugged.', card=card_title))
            continue
        faces = sorted({report['faces'].get((cid, p['port']), p['port'])
                        for p in group})
        if report['chassis']:
            head = i18n.sayn('{name} port {ports}', '{name} ports {ports}', len(faces), name=card_title,
                             ports=numbers_text(faces))
        else:
            head = i18n.sayn('Port {ports}', 'Ports {ports}', len(faces), ports=numbers_text(faces))
        parts.append(_unplugged_text(head, len(faces), group, project))
    for link in report['links']:
        said = {'link': link['what'], 'where': link['where']}
        parts.append(i18n.say("Box {box}'s {link} on {where} was unplugged.", box=link['owner'], **said)
                     if link['owner'] else i18n.say('Its {link} on {where} was unplugged.', **said))
        replace = True
    parts += _ends_text(report['endsOff'])
    if report['snakesGone']:
        parts.append(snakes_text(report['snakesGone']))
    parts += report['pairings']
    if report['redundancyOff']:
        parts.append(i18n.say('Redundancy was switched off: the {model} has none.', model=report['new']))
    if report['loops']:
        parts.append(i18n.say('Its redundancy backup picks were cleared.'))
    if report['mixed']:
        parts.append(i18n.say('Mixed redundancy was cleared.'))
    for mirror, source in mirrors:
        parts.append(i18n.say('{mirror} no longer mirrors {source}.', mirror=mirror, source=source))
    if replace:
        parts.append(i18n.say('Place them again.'))
    if report['inputs'] and len(parts) == 1:
        return ''
    return i18n.say_all(parts)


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
            'fiberEnds': [list(e) for e in report['endsOff']],
            'snakes': report['snakesGone'],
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
    bits += [f'{where} from {fiber}' for where, fiber in report['endsOff']]
    bits += [f'snake {name}' for name in report['snakesGone']]
    bits += [p.rstrip('.') for p in report['pairings']]
    if report['cables']:
        bits.append(f'{report["cables"]} port '
                    f'{_word_plural("cable", report["cables"])}')
    if report['redundancyOff']:
        bits.append('redundancy')
    text = (f'{"Box inputs" if report["inputs"] else "Model swap"}: '
            f'{report["title"]} {report["old"]} to {report["new"]}')
    if report['boxesMoved']:
        text += '; moved ' + ', '.join(
            f'{b["title"]} to {b["to"]}' for b in report['boxesMoved'])
    return text + (f'; unplugged {", ".join(bits)}' if bits else
                   '; nothing unplugged')

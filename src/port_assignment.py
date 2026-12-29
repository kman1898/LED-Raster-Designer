"""Which sending-card port each screen's ports land on.

processor_catalog.py says what ports EXIST. This module says who has them. The
two are deliberately separate: a card's port count is a fact about hardware and
never changes, while an assignment is a decision someone made about a show and
changes all week.

The one rule that shapes everything below is that THE APP DETECTS AND OFFERS,
IT NEVER SILENTLY REARRANGES. By the time a numbering is wrong, cable has
usually been built to it - looms are made up and labeled off the drawing days
before anything is hung - so an app that quietly renumbered to fix a clash
would hand back a drawing that no longer matches the truck. Every problem this
module can find is therefore reported as an issue with an OFFER attached, and
the offer only runs when a person asks for it.

THE ATTACHMENT RULE, in full, because everything else is a consequence of it:

    Nothing lands on a card unless a person put it there. Every placement is
    a PIN - one screen port held on one card port - made by a drag onto the
    dock's hardware, a strip offer, or the place/pin routes below. A screen
    port with no pin is NOT ATTACHED: it has no card, no label, and the
    dock's attachment flag counts it until somebody attaches it. Pins are
    kept exactly where they were put; nothing here moves one.

That rule was ruled in by name (user, 2026-09-03): "we have no way to turn
on or off auto. but honestly auto should be removed now." Until then the
resolver dealt every unpinned port out onto the first card with room, which
made an auto-filled card look attached while holding nothing anyone could
release. Auto-numbering is RETIRED - the pass no longer runs - and the only
trace of it is the one-time migration (retire_auto, below) that freezes a
project saved under the old rule into the pins it was already drawn with.

Three consequences are worth stating outright, because each one looks like a
bug until you know it is the point:

* TWO PINS ON ONE PORT BOTH STAY. A collision is reported, both screens keep
  their claim and both draw in red. Bumping the loser would be the silent
  renumber.
* A SCREEN'S PORTS NEVER SPAN TWO CARDS BY THEMSELVES. A run placed by a
  drop fills one card; ports that do not fit are left unattached and
  reported, because a screen is cabled as one run and splitting one across
  two cards is a decision, not a rounding. A person may still make that
  decision - place_overflow takes the tail somewhere else, place_port takes
  one socket anywhere at all - and both say so when they do.
* NOTHING RE-PACKS. Releasing a port leaves a hole, and the hole stays until
  somebody fills it. A drawing the truck was packed to never changes
  because something ELSE on it changed - that is the whole of why a pin is
  the only way onto a card.

Port counts come in from the caller, never from here. The math for "how many
ports does this screen need" lives in getLayerPortsRequired / calculate-
PortAssignments on the client and is subtle enough already (custom flow, ports
that cross into a group peer, Low Latency derating); a second implementation
would agree in the office and disagree on a wall.
"""
import copy as _copy
import functools

import i18n
import processor_catalog as catalog
# The per-port capacity tables (app-core.js portCapacityTables' twin): the
# one source the link cap below multiplies, never a table of its own.
from scr_project import calculate_port_capacity

STATE_KEY = 'port_assignments'


def new_state():
    """The state every project is born with: no pins, and the stamp that says
    auto-numbering was never in play here.

    `auto` stays in the shape (False, always) so a file written by this
    version reads as "auto off" to the version before it, and `autoRetired`
    is the migration's mark - retire_auto reads it to know a project has
    already been through the freeze (or never needed one) and leaves it
    alone. A project WITHOUT the mark is one saved before the ruling, and
    the funnel treats it as such.
    """
    return {'auto': False, 'autoRetired': True, 'pins': []}


def is_retired(state):
    """Has this state been through retire_auto (or was it born after it)?"""
    return isinstance(state, dict) and state.get('autoRetired') is True


# ── Who may drive whom ────────────────────────────────────────────────────
#
# A screen's processing platform (the Processing setting on the layer) and a
# card's product line have to agree before a port may land. The ruling
# (user, 2026-08-28): "any screen programmed with say Novastar cannot be
# mapped to a Brompton processor and vice versa, etc. etc. all examples like
# that. A Novastar legacy processor cannot be mapped to an MX 40 since that
# is a coex processor."
#
# THE MATRIX LIVES HERE AND NOWHERE ELSE. The card side is data-driven off
# the catalog's `family` field, the screen side is the value the Processing
# dropdown stores on the layer, and the client gates off the `platforms`
# list each card summary carries back - never off a copy of this table.

# What the Processing dropdown calls each value. A refusal speaks the label
# the user picked, not the stored token.
PLATFORM_LABELS = {
    'novastar-armor': i18n.say('NovaStar (Legacy)'),
    'novastar-coex-1g': i18n.say('NovaStar COEX A10s/A8s (1G)'),
    'novastar-5g': i18n.say('NovaStar COEX CX40 (5G)'),
    'brompton': 'Brompton',
    'megapixel-1g': 'Megapixel HELIOS (1G)',
    'megapixel-2.5g': 'Megapixel HELIOS (2.5G)',
}

# platform -> the catalog families whose ports may carry it. The Legacy row
# is the ruling by name - "VX, MCTRL, NovaPro, MSD, H", every non-COEX
# NovaStar line (the MSD300 files under novastar-mctrl, and the 4K-Prime,
# a V-Can all-in-one for the legacy receiving cards, under novastar-prime)
# - and the COEX rows are "CX only map to 5G" with the 1G COEX all-in-ones
# keeping the 1G COEX setting to themselves.
PLATFORM_FAMILIES = {
    'novastar-armor': {'novastar-vx', 'novastar-mctrl', 'novastar-novapro',
                       'novastar-h', 'novastar-prime'},
    'novastar-coex-1g': {'novastar-mx'},
    'novastar-5g': {'novastar-cx'},
    # ASSUMPTION (pending user confirmation): every Brompton unit is one family,
    # so any Brompton device drives a screen set to Brompton.
    'brompton': {'brompton'},
    # ASSUMPTION (pending user confirmation): both Megapixel settings accept
    # every Megapixel processor - 1G vs 2.5G is a port rate on the tile, not
    # a different product line.
    'megapixel-1g': {'megapixel'},
    'megapixel-2.5g': {'megapixel'},
}

# Devices whose compatibility crosses their family's line, by device id.
# An entry here replaces the family answer outright.
DEVICE_PLATFORMS = {
    # Ruled COEX (user, 2026-08-28, hedged: "ku20 is coex i beleive"). The
    # 1G-vs-5G sub-split is UNRULED, so both COEX settings pass until it is.
    'novastar-ku20': {'novastar-coex-1g', 'novastar-5g'},
    # The 40G MX-chassis card feeds the CVT8-5G and only the CVT8-5G, so its
    # ports are 5GBASE-T: "mx6000 and 2000 with 5g fiber only work with 5g
    # settings" (user, 2026-08-28).
    'novastar-card-mx-1x40g': {'novastar-5g'},
}

# What a refusal calls the card's side of the disagreement.
_FAMILY_GEAR = {
    'novastar-mx': i18n.say('COEX gear'),
    'novastar-cx': i18n.say('5G COEX gear'),
    'novastar-vx': i18n.say('NovaStar legacy gear'),
    'novastar-mctrl': i18n.say('NovaStar legacy gear'),
    'novastar-novapro': i18n.say('NovaStar legacy gear'),
    'novastar-h': i18n.say('NovaStar legacy gear'),
    'novastar-prime': i18n.say('NovaStar legacy gear'),
    'brompton': i18n.say('Brompton gear'),
    'megapixel': i18n.say('Megapixel gear'),
}
_DEVICE_GEAR = {
    'novastar-card-mx-1x40g': i18n.say('5G fiber gear'),
}

# The dropdown's retired tokens, folded onto their successors the same way
# app-core folds them on load - a project saved before a rename still has to
# land on the right side of the wall.
_PLATFORM_ALIASES = {
    'novastar-1g': 'novastar-coex-1g',
    'novastar-armor-1g': 'novastar-armor',
    'brompton-ull': 'brompton',
}


def accepted_platforms(device_id):
    """The platform values a device's ports accept, or None for no
    restriction.

    None, not "everything": a device the matrix does not know - no family,
    or a family no platform names - refuses nobody, because a wrong refusal
    strands a real rig on site and a missed one only skips a warning.
    """
    if device_id in DEVICE_PLATFORMS:
        return set(DEVICE_PLATFORMS[device_id])
    family = (catalog.get_device(device_id) or {}).get('family')
    accepted = {p for p, fams in PLATFORM_FAMILIES.items() if family in fams}
    return accepted or None


def slot_platforms(device_id):
    """What a chassis's ports may carry once a card is in it: the union of
    accepted_platforms over every card the chassis accepts (catalog
    `accepts`, the slot picker's own filter), or None when the device takes
    no cards or any of its cards is unrestricted. Nothing new is ruled here:
    a chassis has no ports of its own, so the wall a drop meets on it is
    its cards' wall, and this is that wall summed."""
    device = catalog.get_device(device_id)
    cards = catalog.cards_for(device) if device else []
    if not cards:
        return None
    out = set()
    for card in cards:
        accepted = accepted_platforms(card.get('id'))
        if accepted is None:
            return None
        out |= accepted
    return out


def platform_aliases():
    """The retired Processing tokens and their successors, as a copy - served
    so the client folds a stale layer value the way _clean_screens does,
    off this table rather than a second one."""
    return dict(_PLATFORM_ALIASES)


def _gear(device_id):
    if device_id in _DEVICE_GEAR:
        return _DEVICE_GEAR[device_id]
    family = (catalog.get_device(device_id) or {}).get('family')
    return _FAMILY_GEAR.get(family, i18n.say("a different line's gear"))


def platform_allows(card, platform):
    """May a screen on this platform land on this card? A screen carrying no
    platform is never refused - old payloads carry none, and the safe side
    of that gap is a warning missed, not a wall stranded."""
    accepted = card.get('platforms')
    return not platform or accepted is None or platform in accepted


def _platform_refusal(name, platform, card):
    """The refusal, naming both sides in the user's own words for each:
    "IMAG SR is programmed NovaStar (Legacy); MX40 Pro is COEX gear." """
    label = PLATFORM_LABELS.get(platform, platform)
    return i18n.say('{name} is programmed {platform}; {unit} is {gear}.', name=name,
                    platform=label, unit=_card_title(card), gear=card['gear'])


# ── The cards ports can land on ───────────────────────────────────────────

def cards_in(processors):
    """Every card in the project, in the order the dock draws them.

    The order is load-bearing rather than cosmetic: it is the order the block
    move searches cards in (and the order the retired auto pass filled them
    in, which the migration replays), so it has to be the order someone reads
    down the dock - processor by processor, slot 1 downward - or a move
    appears to land from nowhere.
    """
    out = []
    for proc in catalog.resolve_all(processors):
        for slot in proc.get('slots') or []:
            card = slot.get('card')
            if not card:
                continue
            # The ports a fill may hand out are the ones the card really has,
            # not the ones it enumerates. A card over its ceiling still lists
            # the ports past it - five CVT10s on a 32-port card is 40 - and
            # those already draw in red as a drawing mistake. Handing one out
            # here would promote that mistake into a cable order.
            out.append({
                'processorId': proc['id'],
                'processorName': proc['name'] or proc['deviceName'],
                'cardId': card['id'],
                'name': card['name'] or '',
                # A one-box unit's fixed card IS the unit: messages name the
                # unit, never "<unit> slot 1" (one name slot, 2026-09-24).
                'unitFace': catalog.card_is_unit_face(card, proc),
                # A card that is a unit of its own ("QD 1", a QD-S on OUT
                # 1): messages call it that rather than "slot 1".
                'unitTitle': card.get('unitTitle') or '',
                # An unnamed card on a card-based processor (the H series,
                # the MX2000, the MX6000) is "Card 3" by its slot, as the
                # dock and the binder call it (owner, 2026-10-29).
                'slotTitle': catalog.card_slot_title(card, proc),
                # What a message calls it: 'card' on the H series, the
                # MX2000 and the MX6000 only, else 'processor' ('QD' for a
                # QD-S) - catalog.unit_word.
                'unitWord': catalog.unit_word(
                    catalog.get_device(proc.get('deviceId')),
                    catalog.get_device(card.get('deviceId'))),
                'deviceName': card['deviceName'],
                'deviceId': card['deviceId'],
                # Which processing platforms this card's ports may carry
                # (None = no restriction), and what a refusal calls the
                # card. Resolved here once so every placement path and the
                # dock's gating all read the same word.
                'platforms': accepted_platforms(card['deviceId']),
                'gear': _gear(card['deviceId']),
                'slot': slot.get('index'),
                'capacity': card['ceiling'] if card['ceilingKnown'] else None,
                'capacityKnown': card['ceilingKnown'],
                'capacityReason': card['ceilingReason'],
                # THE SOCKETS A FILL OR A HAND PLACEMENT MAY LAND ON, by
                # card-wide number, or None where the set is not settled.
                # A card with a known count is 1..ceiling, as it always
                # was. A BOX-FED card (the SX40, the HELIOS Standard -
                # resolve_card's boxFed, off the catalog's
                # requiresDistribution) has NO ports outside its boxes, so
                # its set is exactly the sockets the boxes deliver: delete
                # box B off an SX40 and 11-20 are not sockets any more -
                # not free, not placeable, not counted (the 2026-09-24
                # ruling). A card whose count nobody settled and that is
                # not box-fed stays None: it offers nothing to a fill and
                # takes any number by hand, exactly as before.
                'boxFed': bool(card.get('boxFed')),
                # A MIRROR SOCKET (resolve_card's mirrorOf - a box on a copy
                # trunk set to feed a mirror screen) is never one of them:
                # it carries the copy of a primary, so only a screen set to
                # mirror the primary's screen lands there (mirrorRoles).
                'sockets': ([p['number'] for p in card['ports']
                             if not p.get('beyondCeiling')
                             and not p.get('mirrorOf')]
                            if card.get('boxFed') or card['ceilingKnown']
                            else None),
                # Each mirror socket, by card-wide number, and the primary
                # socket it copies - claimed by role like a backup socket:
                # never free, refused to a hand placement.
                'mirrorRoles': {p['number']: {
                    'port': p['mirrorOf'],
                    'localPort': p['localNumber'],
                    'boxTitle': next((c.get('displayTitle')
                                      for c in card.get('cvts') or []
                                      if c['id'] == p.get('cvtId')), None),
                } for p in card['ports'] if p.get('mirrorOf')},
                # primary socket -> the mirror socket copying it, and the
                # card's copy trunks (resolve_card's copyTrunks /
                # copyTrunkList), for the mirror pass's what-is-missing.
                'mirrorSockets': {int(k): v for k, v in
                                  (card.get('mirrorSockets') or {}).items()},
                'copyTrunks': card.get('copyTrunks'),
                'copyTrunkList': card.get('copyTrunkList') or [],
                'portsPerTrunk': card.get('portsPerTrunk'),
                'mode': card.get('mode'),
                'modes': card.get('modes') or [],
                # Allocation is planned against the ports the CARD has, not
                # against how many of them the boxes currently on it deliver -
                # a half-patched card is a patching job someone has not
                # finished, and the ports are still coming. The one case that
                # is not is carried through here: every OPT spoken for and the
                # boxes still short of the ceiling, which is a wall planned
                # onto ports that no box will ever hand out.
                'shortfall': card.get('shortfall'),
                # The empty trunks between boxes on a box-fed card (owner,
                # 2026-10-04: "we should throw an error") - resolve_card's
                # gaps, each said on the dock strip as an error.
                'gaps': card.get('gaps') or [],
                'labels': {p['number']: p['label'] for p in card['ports']},
                # Both ends of every socket, resolved once in resolve_card.
                # The return rides beside the primary so the canvas indexes
                # them from the same resolution instead of re-deriving one.
                'returnLabels': {p['number']: p['returnLabel']
                                 for p in card['ports']},
                # The number written beside each socket: the box's own 1..N
                # where a box delivers it (the 2026-08-27 silkscreen ruling),
                # the card-wide number where none does. Every message that
                # names a bare socket speaks THIS number - the card-wide one
                # stays the bookkeeping key and nothing more.
                'localNumbers': {p['number']: p['localNumber']
                                 for p in card['ports']},
                # Which box delivers each socket, by the box's display name
                # (its typed name, or model + trunk letter - resolve_card's
                # displayTitle). A bare local number only means something
                # beside its box's name, so a message naming an unlabeled
                # box-owned socket says both.
                'boxTitles': {
                    p['number']: next(
                        (c.get('displayTitle')
                         for c in card.get('cvts') or []
                         if c['id'] == p['cvtId']), None)
                    for p in card['ports'] if p.get('cvtId')},
                # Ports consumed as another main's return - the even half of
                # a sequential card, every port of a 1to1 backup unit, a
                # manual pick. Resolved with the labels above and carried
                # whole, because a backing port is CLAIMED BY ROLE: never
                # free to a fill, refused to a hand placement, and the
                # refusal has to say which main it returns.
                'backupRoles': {p['number']: p['backsUp']
                                for p in card['ports'] if p.get('backsUp')},
                # The other end of the link: the socket each main's return
                # lands on, by the number written beside THAT socket. Read
                # by _attached_labels when nothing upstream is named, so an
                # unnamed card's return end prints the socket it comes back
                # on rather than nothing. A loop box's socket (`loop` - a
                # box on a copy OPT set to Backup) keeps the derived return
                # it has always printed.
                'backupSockets': {p['number']: p['backedBy']['localPort']
                                  for p in card['ports']
                                  if p.get('backedBy')
                                  and not p['backedBy'].get('loop')},
                # Each breakout box's sockets by card-wide number, in the
                # box's order, so the summary can count a box's taken
                # sockets the same way it counts the card's. A copy box
                # lists the SAME numbers as the box it copies, because it
                # delivers the same sockets.
                'boxSockets': {c['id']: [p['number']
                                         for p in c.get('ports') or []]
                               for c in card.get('cvts') or []},
                # The boxes whose summed pixels are capped by their one
                # link (a QD-S output - resolve_card's linkCapPorts), with
                # what a refusal calls each and the line's rate: see
                # link_cap_refusal. Empty everywhere else.
                'linkCaps': _link_caps(card),
                # THE UNIT'S TOTAL (a HELIOS 8K's 35M px, a HELIOS 4K's
                # 4096 x 2160, the catalog's pixelLimit): every pixel its sockets carry, held in
                # pixel_limit_refusal. None where none is published.
                'pixelLimit': catalog.pixel_limit(
                    catalog.get_device(proc.get('deviceId'))),
                'processorTitle': _proc_title(
                    proc, catalog.get_device(proc.get('deviceId'))),
            })
    return out


def _link_caps(card):
    """The links whose summed pixels are capped, keyed by box id: a box on
    a QD-S output or a HELIOS output (resolve_card's linkCapPorts), with
    what a refusal calls it, the line's rate, the most the link carries
    (linkCapMax) and its sockets. A box on two links (an RS12 on 20G,
    portsPerInput 6) is two entries, `<box>#1` for its outputs 1-6 and
    `<box>#2` for 7-12 (HELIOS Release Notes v24.03.0 p.13: "ports 1-6
    using the first 10G link and ports 7-12 using the second"). Empty on
    every other card."""
    out = {}
    for c in card.get('cvts') or []:
        if not (c.get('linkCapPorts') and c.get('linkCapTable')):
            continue
        title = c.get('displayTitle') or c.get('deviceName')
        spec = {'ports': c['linkCapPorts'], 'title': title,
                'rate': c.get('linkCapRate') or card.get('trunkRate') or '',
                'table': c.get('linkCapTable'),
                'max': c.get('linkCapMax'),
                # a link that names the screens on it in a refusal
                'named': bool(c.get('linkCapMax'))}
        numbers = [p['number'] for p in c.get('ports') or []]
        per = c.get('portsPerInput')
        takes = c.get('trunksIn') or 1
        if per and takes > 1:
            for k in range(takes):
                out[f"{c['id']}#{k + 1}"] = dict(
                    spec, title=i18n.say('{box} link {n}', box=title, n=k + 1),
                    sockets=numbers[k * per:(k + 1) * per])
        else:
            out[c['id']] = dict(spec, sockets=numbers)
    return out


def _unit_word(card):
    """'card', 'processor' or 'QD' - what a message calls this unit
    (catalog.unit_word, carried on the summary)."""
    return (card or {}).get('unitWord') or 'card'


def _show_unit_word(cards):
    """The same word for a message about no one unit: 'card' while every
    unit is a card (and with none, as it always read), 'processor' where
    none is, 'card or processor' where both are - the dock's
    showUnitWord."""
    words = {'card' if _unit_word(c) == 'card' else 'processor' for c in cards or []}
    if words == {'processor'}:
        return 'processor'
    return 'card or processor' if len(words) > 1 else 'card'


def _by_unit(word, card, processor, other):
    """A sentence that names the unit, whole for each: `word` is
    _unit_word's or _show_unit_word's, `other` the sentence for any word
    but the two."""
    return {'card': card, 'processor': processor}.get(word, other)


def _unit_gone(cards):
    """The refusal of a unit id the project does not hold."""
    word = _show_unit_word(cards)
    return _by_unit(word, i18n.say('That card is not in this project.'),
                    i18n.say('That processor is not in this project.'),
                    i18n.say('That {unit} is not in this project.', unit=i18n.say(word)))


# (the one word of _show_unit_word's a sentence above takes as a value)
_BOTH_UNITS = i18n.say('card or processor')


def _joined(names, pattern):
    """Names two by two through `pattern`, "{a} and {b}": three read "A and
    B and C"."""
    return functools.reduce(lambda a, b: i18n.say(pattern, a=a, b=b), names)


def _and(names):
    return _joined(names, '{a} and {b}')


def _or(names):
    return _joined(names, '{a} or {b}')


# (what the two above say)
_JOINS = (i18n.say('{a} and {b}'), i18n.say('{a} or {b}'))


def _card_title(card):
    """What to call a card in a message. The name a person gave it wins, the
    same way it wins for a port label - it is what is written on the case."""
    if card.get('unitFace'):
        return card['processorName'] or card['deviceName']
    if card['name']:
        return card['name']
    if card['processorName'] and card.get('unitTitle'):
        return f"{card['processorName']} {card['unitTitle']}"
    if card['processorName'] and card.get('slotTitle'):
        return f"{card['processorName']} {card['slotTitle']}"
    if card['processorName']:
        return i18n.say('{processor} slot {n}', processor=card['processorName'],
                        n=(card['slot'] or 0) + 1)
    return card['deviceName']


def _attached_labels(card, port):
    """What an ATTACHED port prints, both ends: the label the catalog
    derived where anything upstream is named, and the socket's own number
    where nothing is.

    The user's ruling (2026-09-03): "Whatever card they are attached to
    those are the ports in the numbering that they should be taking, which
    has been the standard since we added this new stuff." A screen's ports
    count 1..N on their own (P1, P2 - the screen's template) only while
    they sit on nothing; the moment one is on a card socket it prints that
    socket. A card nobody named used to give no answer here, and the client
    fell back to the screen's template - so SL - MAIN on H9 slot 1 sockets
    6-9 printed P1 P2 P3 P4 while the dock said 6 7 8 9. Now the bare socket
    number IS the label: "6" on an unnamed card, the box's own silkscreen
    ("1".."10" on XD B just like XD A) behind an unnamed box. Nothing
    changes where a name or template exists - H9-6 stays H9-6 - because
    the catalog already answered and that answer wins outright.

    The return end goes the same way: the catalog's ladder where it spoke
    (a typed name, a template, the mapped backup's own label, the derived
    P-to-R), else the socket the return LANDS on where the redundancy
    mapping put one there (main on socket 1 of XD A returns on XD B's own
    socket 1 - "1"), else the primary's number with the derived R after it
    (derive_return_label, the one statement of that rule). The silkscreen
    number is the resolver's localNumber, reused rather than re-derived.
    """
    if card is None:
        return None, None
    label = (card.get('labels') or {}).get(port)
    return_label = (card.get('returnLabels') or {}).get(port)
    if label is None:
        label = str((card.get('localNumbers') or {}).get(port, port))
    if return_label is None:
        lands_on = (card.get('backupSockets') or {}).get(port)
        return_label = (str(lands_on) if lands_on is not None
                        else catalog.derive_return_label(label))
    return label, return_label


def _port_title(card, port):
    """How a message names ONE card port. The label the catalog derived wins
    where there is one, because it is what is silkscreened beside the socket
    the tech is standing in front of; a bare number is what is left when
    nothing upstream has been named yet."""
    label = (card.get('labels') or {}).get(port)
    title = _card_title(card)
    if not label:
        # A bare number is the LOCAL one - the number silkscreened beside
        # the socket (a box's own 1..N behind a box). The card-wide ordinal
        # is a key, not a thing anyone can read off metal - and since every
        # box counts from 1, the box's name rides along or the number names
        # four different sockets.
        spoken = (card.get('localNumbers') or {}).get(port, port)
        box = (card.get('boxTitles') or {}).get(port)
        where = i18n.put('{unit} {box}', unit=title, box=box) if box else title
        unit = card.get('unitTitle')
        if box and unit and title.endswith(f' {unit}') \
                and box.startswith(f'{unit} '):
            # "SQ200 QD 1" + "QD 1 A" says QD 1 once: "SQ200 QD 1 A".
            where = f'{title[:-len(unit) - 1]} {box}'
        return i18n.say('{unit} port {n}', unit=where, n=spoken)
    # A label is usually built out of the card's own name - the template is
    # {name}-# - so naming both would read "SR SR-1". Where it is not, because
    # a box in front of the card named it or somebody typed it, both halves are
    # what it takes to find the socket.
    return label if label.startswith(title) else i18n.put('{unit} {port}', unit=title, port=label)


# ── Inputs ────────────────────────────────────────────────────────────────

def _clean_screens(screens):
    """Screens as the caller sent them, minus anything that cannot hold a port.

    Order is preserved exactly. It is the caller's screen order - project layer
    order - and it is the order the resolution reports in (and the order the
    migration's one replay of the old fill deals in), so re-sorting here would
    renumber a legacy show behind the user's back.
    """
    out = []
    for scr in screens or []:
        if not isinstance(scr, dict):
            continue
        layer_id = scr.get('layerId', scr.get('id'))
        if layer_id is None:
            continue
        try:
            count = int(scr.get('ports') or 0)
        except (TypeError, ValueError):
            count = 0
        # The layer's Processing setting rides with the port count, because
        # the two travel from the same place (the client owns the layer the
        # same way it owns the port math) and compatibility needs it on
        # every path. Absent stays absent - platform_allows treats a screen
        # with no platform as free to land anywhere.
        platform = scr.get('platform')
        if isinstance(platform, str):
            platform = _PLATFORM_ALIASES.get(platform, platform)
        else:
            platform = None
        out.append({
            'layerId': str(layer_id),
            'name': scr.get('name') or str(layer_id),
            'ports': max(0, count),
            'platform': platform or None,
            # The pixels each port carries (index 0 = port 1) and the
            # settings its capacity is read at - sent by the client, which
            # owns the port math, only where a box has a link cap to hold
            # (link_cap_refusal). Absent is "not measured": such a screen
            # adds nothing to a box's load and is refused nothing.
            'portPixels': _clean_pixels(scr.get('portPixels')),
            'bitDepth': _clean_number(scr.get('bitDepth')),
            'frameRate': _clean_number(scr.get('frameRate')),
            'lowLatency': bool(scr.get('lowLatency')),
            # The Pixel Map rect each port's cabinets cover (index 0 = port
            # 1; [x0, y0, x1, y1], None for a port with no visible cabinet),
            # sent by the client - which owns which cabinets ride which
            # port - only where a processor has a canvas to hold
            # (canvas_spans). Absent is "not measured": such a screen adds
            # nothing to a span and is refused nothing.
            'portRects': _clean_rects(scr.get('portRects')),
            # The name of the canvas the screen sits on, sent with its
            # portRects (the route fills it from the project where the
            # client left it out): a canvas refusal names the screens that
            # make up the span, and their canvases where there are two or
            # more (canvas_spans).
            'canvas': ((scr['canvas'].strip() or None)
                       if isinstance(scr.get('canvas'), str) else None),
            # MIRROR A SCREEN (owner, 2026-10-30): the layer this screen
            # copies, or None. Its port map is that screen's, so its ports
            # land on the copies of that screen's sockets (_mirror_pass) and
            # never on pins of its own.
            'mirrorOf': (str(scr['mirrorOf'])
                         if scr.get('mirrorOf') not in (None, '') else None),
            # Why the two no longer match cabinet for cabinet (a resize
            # after the mirror was set - mirror_mismatch, read off the
            # project's layers by the route), or None.
            'mirrorMismatch': scr.get('mirrorMismatch') or None,
            # The ports with no cabinet on them (0-based), sent by the
            # client where a number is held empty - a port being redrawn
            # that has nothing drawn yet. Nothing lands on one: it is never
            # unplaced, so a fill or a drop skips it (QA, 1.6.0: a card
            # filled onto such a number drove no cabinets).
            'emptyPorts': _clean_indices(scr.get('emptyPorts')),
            # The screen each port's run is on (index 0 = port 1), sent by
            # the client - which owns which cabinets ride which port - only
            # where a run sits on a group peer: a grouped wall's ports all
            # belong to one member, and its socket names the screen the
            # cable feeds, not that member (_occupancy; issue #134). Absent
            # is "the screen's own name" for every port.
            'portScreenNames': _clean_names(scr.get('portScreenNames')),
        })
    return out


def _clean_names(values):
    if not isinstance(values, list):
        return None
    return [v.strip() if isinstance(v, str) and v.strip() else None
            for v in values]


def _clean_indices(values):
    if not isinstance(values, list):
        return []
    out = set()
    for v in values:
        if isinstance(v, bool):
            continue
        try:
            n = int(v)
        except (TypeError, ValueError):
            continue
        if n >= 0:
            out.add(n)
    return sorted(out)


def _clean_rects(values):
    if not isinstance(values, list):
        return None
    out = []
    for rect in values:
        try:
            x0, y0, x1, y1 = (float(v) for v in rect)
        except (TypeError, ValueError):
            out.append(None)
            continue
        out.append((x0, y0, x1, y1) if x1 > x0 and y1 > y0 else None)
    return out


def _clean_number(value):
    if isinstance(value, bool):
        return None
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return n if n > 0 else None


def _clean_pixels(values):
    if not isinstance(values, list):
        return None
    out = []
    for v in values:
        n = _clean_number(v)
        out.append(int(n) if n else 0)
    return out


def _clean_pins(pins):
    out = []
    for pin in pins or []:
        if not isinstance(pin, dict):
            continue
        try:
            index = int(pin.get('index'))
            port = int(pin.get('port'))
        except (TypeError, ValueError):
            continue
        if pin.get('layerId') is None or not pin.get('cardId'):
            continue
        out.append({
            'layerId': str(pin['layerId']),
            'index': index,
            'cardId': str(pin['cardId']),
            'port': port,
        })
    return out


# ── Resolution ────────────────────────────────────────────────────────────

def _has_socket(card, port):
    """Whether a card-wide number names a socket the card has. A card whose
    set is not settled (sockets None) takes any number - that is the whole
    of what "ports can still be pinned to it by hand" means there."""
    sockets = card.get('sockets')
    if sockets is None:
        return True
    return int(port) in sockets


def _free_ports(card, claims):
    """Port numbers on one card that nobody has claimed yet, lowest first.

    A card whose count was never settled - the SQ200 publishes connectors and
    no number - offers nothing to a fill. Guessing a ceiling there would
    silently cap a wall, which is the one failure the catalog exists to
    prevent, and filling onto a guessed ceiling would do it twice over.
    """
    # The socket set is the card's own (cards_in): 1..ceiling on a settled
    # card, only the boxes' sockets on a box-fed one, nothing on a card
    # whose count nobody settled.
    sockets = card.get('sockets')
    if not sockets:
        return []
    roles = card.get('backupRoles') or {}
    return [n for n in sockets
            if (card['cardId'], n) not in claims and n not in roles]


def resolve(processors, screens, state=None, _legacy_auto=False):
    """Work out where every port of every screen sits, and what is wrong.

    One pass: the pins. A screen port with no pin has no card and is
    reported as not attached; nothing here invents a place for it.

    `_legacy_auto` is the MIGRATION'S switch and nobody else's: it replays
    the retired auto fill (see _legacy_auto_pass) so retire_auto can read
    off where a pre-ruling project's ports were drawn and pin them there
    once. Every other caller leaves it off, and the routes never expose it.
    """
    cards = cards_in(processors)
    by_id = {c['cardId']: c for c in cards}
    screens = _clean_screens(screens)
    state = state or {}
    pins = _clean_pins(state.get('pins'))

    claims = {}          # (cardId, port) -> [(layerId, index), ...]
    placed = {}          # (layerId, index) -> placement dict
    issues = []

    def claim(card_id, port, layer_id, index, source):
        claims.setdefault((card_id, port), []).append((layer_id, index))
        placed[(layer_id, index)] = {
            'cardId': card_id, 'port': port, 'source': source,
        }

    known = {s['layerId'] for s in screens}
    required = {s['layerId']: s['ports'] for s in screens}
    mirrors = mirror_sources(screens)

    # ── pass 1: pins ──────────────────────────────────────────────────────
    for pin in pins:
        if pin['layerId'] in mirrors:
            # A mirror screen's ports follow its source's and hold no pin
            # of their own (the routes refuse one and drop any it had); a
            # stale one in a hand-edited file claims nothing.
            continue
        if pin['layerId'] not in known:
            # The screen was deleted, or the caller sent a partial list. Keep
            # the pin - a deleted screen is very often an undo away - but say
            # so, because it is still holding a port number nobody can see.
            issues.append({
                'kind': 'pin-orphaned',
                'layerId': pin['layerId'],
                'cardId': pin['cardId'],
                'port': pin['port'],
                'message': i18n.say('A pinned port belongs to a screen that is no '
                                    'longer in the project. It still holds its port '
                                    'number until the pin is released.'),
                'offers': [{'action': 'release', 'layerId': pin['layerId'],
                            'label': i18n.say('Release pin')}],
            })
            continue
        card = by_id.get(pin['cardId'])
        if card is None:
            issues.append({
                'kind': 'pin-card-gone',
                'layerId': pin['layerId'],
                'cardId': pin['cardId'],
                'port': pin['port'],
                'message': _by_unit(
                    _show_unit_word(cards),
                    i18n.say('A port is pinned to a card that is no longer in this project. '
                             'Release the pin, then place the port where it should go.'),
                    i18n.say('A port is pinned to a processor that is no longer in this project. '
                             'Release the pin, then place the port where it should go.'),
                    i18n.say('A port is pinned to a card or processor that is no longer in this project. '
                             'Release the pin, then place the port where it should go.')),
                'offers': [{'action': 'release', 'layerId': pin['layerId'],
                            'index': pin['index'], 'label': i18n.say('Release pin')}],
            })
            continue
        if pin['index'] >= required.get(pin['layerId'], 0):
            # The screen has no such port any more (it shrank: 8 ports
            # with 10 pins). It lights no socket, so every n/N reads what
            # the tiles show (beta.4 QA: "XD A 10/10" over two free
            # tiles). The client lets go of such a pin when the screen
            # shrinks (app-merge-runs.js _releasePinsOffPorts, beta.5);
            # one an older file still carries is left alone here.
            continue
        claim(card['cardId'], pin['port'], pin['layerId'], pin['index'], 'pin')

    # ── the retired pass, for the migration only ──────────────────────────
    if _legacy_auto:
        _legacy_auto_pass(cards, screens, claims, placed, claim)

    # ── mirror screens: the copies of their sources' sockets ──────────────
    mirror_claims = {}
    issues.extend(_mirror_pass(screens, mirrors, by_id, placed,
                               mirror_claims))

    # ── what came out, and what is wrong with it ──────────────────────────
    overlapping = {key for key, owners in claims.items() if len(owners) > 1}

    resolved_screens = []
    for scr in screens:
        ports = []
        for index in range(scr['ports']):
            spot = placed.get((scr['layerId'], index))
            if spot is None:
                ports.append({
                    'index': index, 'number': index + 1,
                    'cardId': None, 'port': None, 'label': None,
                    'returnLabel': None,
                    'source': None, 'overlap': False, 'beyondCapacity': False,
                })
                continue
            card = by_id.get(spot['cardId'])
            # THE ONE AUTHORITY on what an attached port prints. The canvas
            # bubbles, the dock chips and every export index these two
            # fields (the client's _indexAssignmentLabels) and fall back to
            # the screen's own P#/R# template only where they are None -
            # which, since the 2026-09-03 ruling, is only a port that sits
            # on nothing. See _attached_labels.
            label, return_label = _attached_labels(card, spot['port'])
            ports.append({
                'index': index,
                'number': index + 1,
                'cardId': spot['cardId'],
                'cardName': _card_title(card) if card else spot['cardId'],
                'port': spot['port'],
                'label': label,
                'returnLabel': return_label,
                'source': spot['source'],
                'overlap': (spot['cardId'], spot['port']) in overlapping,
                # Off the card's own socket set (cards_in): past the
                # ceiling on a settled card, outside every box on a
                # box-fed one, never on a card nobody settled.
                'beyondCapacity': bool(card and spot['source'] != 'mirror'
                                       and not _has_socket(card,
                                                           spot['port'])),
            })
        empty = set(scr.get('emptyPorts') or [])
        unplaced = [p['index'] for p in ports
                    if p['cardId'] is None and p['index'] not in empty]
        used_cards = []
        for p in ports:
            if p['cardId'] and p['cardId'] not in used_cards:
                used_cards.append(p['cardId'])
        resolved_screens.append({
            'layerId': scr['layerId'],
            'name': scr['name'],
            'platform': scr['platform'],
            'ports': ports,
            'required': scr['ports'],
            'unplaced': unplaced,
            'cardIds': used_cards,
            'split': len(used_cards) > 1,
            # The screen this one mirrors (mirror_sources), or None.
            'mirrorOf': mirrors.get(scr['layerId']),
            'portScreenNames': scr.get('portScreenNames'),
        })

    issues.extend(_overlap_issues(overlapping, claims, by_id, screens))
    issues.extend(_platform_issues(resolved_screens, by_id))
    issues.extend(_overflow_issues(
        [s for s in resolved_screens if not s['mirrorOf']], cards))
    issues.extend(_capacity_issues(cards, screens))
    issues.extend(_mix_issues(resolved_screens, by_id))

    occupancy = _occupancy(resolved_screens)
    _mirror_returns(cards, occupancy)

    return {
        'configured': bool(cards),
        'cards': [_card_summary(c, claims, mirror_claims) for c in cards],
        'screens': resolved_screens,
        'occupancy': occupancy,
        'issues': issues,
        # Each canvas processor's span and whether it fits - the tray's
        # and the binder's flag for a show already past its canvas.
        'canvas': canvas_spans(processors, screens, state),
    }


def _legacy_auto_pass(cards, screens, claims, placed, claim):
    """The RETIRED auto-numbering fill, kept for retire_auto and nothing else.

    This is, verbatim in effect, the pass every resolve ran before the ruling
    of 2026-09-03: each screen's unpinned ports go, as one run, onto the
    first card - processors in order, slots in order - with enough free
    ports for all of them, failing that onto the first card with any free
    port, skipping a card the screen's platform cannot drive; within the
    card they take the lowest free numbers ascending. It has to stay
    byte-for-byte the old behavior because its one job is to reproduce the
    drawing a pre-ruling file was saved with, so the migration can pin the
    ports exactly where the truck was packed to. Nothing outside the
    migration may call it: a resolve that ran this would be auto-numbering
    under another name.
    """
    for scr in screens:
        wanted = [i for i in range(scr['ports'])
                  if (scr['layerId'], i) not in placed]
        if not wanted:
            continue
        usable = [c for c in cards if platform_allows(c, scr['platform'])]
        free_by_card = [(c, _free_ports(c, claims)) for c in usable]
        target = next((pair for pair in free_by_card
                       if len(pair[1]) >= len(wanted)), None)
        if target is None:
            target = next((pair for pair in free_by_card if pair[1]), None)
        if target is None:
            continue  # nothing free anywhere; reported as overflow
        card, free = target
        for index, port in zip(wanted, free):
            claim(card['cardId'], port, scr['layerId'], index, 'auto')


# ── The one-time migration ────────────────────────────────────────────────

def _screen_layers(project):
    return [l for l in (project.get('layers') or [])
            if isinstance(l, dict) and l.get('id') is not None
            and (l.get('type') or 'screen') == 'screen']


def _screens_match_project(screens, project):
    """Are these screens a picture of THIS project's layers?

    The freeze pins ports by the counts the client sent, and the client is
    the only place those counts exist - so the one thing that must never
    happen is a stale list (a resolve fired for the project that was open a
    moment ago) being frozen onto the project that has just been loaded.
    Layer ids are small integers and collide across projects, so an id
    match is not enough: every sent screen has to carry the name the
    project's layer of that id carries. A miss on any of them means "not
    this project", and the migration waits for the next request.
    """
    known = {str(l['id']): l.get('name') for l in _screen_layers(project)}
    if not screens:
        return False
    for scr in screens:
        if not isinstance(scr, dict):
            return False
        layer_id = str(scr.get('layerId', scr.get('id')))
        if layer_id not in known:
            return False
        expected = known[layer_id] or f'Screen {layer_id}'
        if (scr.get('name') or f'Screen {layer_id}') != expected:
            return False
    return True


def retire_auto(project, screens=None):
    """Freeze a pre-ruling project's auto placements into pins, ONCE.

    Runs at the project funnel (routes_project PUT/POST) and again at the
    head of every port-assignment route. A project already carrying the
    autoRetired mark is left untouched, which is the whole of idempotence.
    For one without it:

    * auto was OFF in the file, or there is no card with a settled count,
      or no screen layer at all: nothing was ever auto-drawn, so the state
      is just stamped (pins kept as they are).
    * auto was ON (or the flag absent - the pre-flag default) and there is
      hardware to have drawn onto: the retired fill is replayed with the
      SAME pins, over the screens the client sent in layer order, and every
      port it dealt becomes a pin at that exact socket. The drawing does
      not change; what changes is that every port on it can now be
      released. Clashes stay (they were pins), overflow stays unattached
      (the fill never spilled), backup mirrors follow the pinned mains as
      they always did, the platform wall holds (the fill skipped
      mismatched gear).

    The port counts live on the client, so the freeze can only run on a
    request that carries screens - and only when those screens are this
    project's (_screens_match_project). The funnel carries none and can
    settle only the hardware-less cases; the first resolve after a load
    settles the rest. Returns True when the project changed.
    """
    state = project.get(STATE_KEY)
    if is_retired(state):
        return False
    if not isinstance(state, dict):
        state = {}
    pins = _clean_pins(state.get('pins'))
    auto_was_on = state.get('auto', True) is not False
    processors = project.get('processors') or []
    cards = [c for c in cards_in(processors) if c['capacity']]
    if auto_was_on and cards and _screen_layers(project):
        if not _screens_match_project(screens, project):
            return False  # needs this project's port counts; wait for them
        replay = resolve(processors, screens, {'pins': pins},
                         _legacy_auto=True)
        for scr in replay['screens']:
            for port in scr['ports']:
                if port['source'] == 'auto':
                    pins.append({'layerId': scr['layerId'],
                                 'index': port['index'],
                                 'cardId': port['cardId'],
                                 'port': port['port']})
        pins.sort(key=lambda p: (p['layerId'], p['index']))
    project[STATE_KEY] = {'auto': False, 'autoRetired': True, 'pins': pins}
    return True


def _occupancy(resolved_screens):
    """The same placements read from the CARD's end: who is on port 7.

    The screens list answers "where did my ports go", which is what the Port
    Assignment panel asks. The Processors panel is standing at the other end of
    the cable and asks the opposite question, and answering it by walking every
    screen for every port row would be the same join done once per row. A port
    nobody claims is simply absent, so the panel can say free without having to
    know what free looks like.

    A contested port carries EVERY claimant, in the order they claimed it,
    rather than the last one to win a dict key. Two screens on one port is a
    real state this module reports and refuses to fix, and a row that named one
    of them would hide half of exactly the thing the user needs to see.

    A socket is NAMED by the screen its port's run is on (the client's
    `portScreenNames`, sent where a run sits on a group peer), while
    `layerId` and `number` stay the port's owner: that is the screen whose
    port it is, and what every release and every run lookup keys on.
    """
    out = {}
    for scr in resolved_screens:
        names = scr.get('portScreenNames') or []
        for port in scr['ports']:
            if not port['cardId']:
                continue
            index = port['index']
            on_card = out.setdefault(port['cardId'], {})
            on_card.setdefault(str(port['port']), []).append({
                'layerId': scr['layerId'],
                'name': (names[index] if index < len(names) and names[index]
                         else scr['name']),
                'number': port['number'],
                'source': port['source'],
                'overlap': port['overlap'],
            })
    return out


def _mirror_returns(cards, occupancy):
    """A backup socket displays the occupancy of the socket it backs.

    Assign main A-1 to a screen and its return loom lands on B-1, so B-1
    reading "free" (or only "backs up A-1") understates a socket that is
    now physically carrying that screen's return. The display follows the
    main through the same backedBy/backsUp link every pairing shape wires
    (fixed SX40 boxes, sequential, 1:1, manual): one rule, whatever put the
    link there.

    DERIVED, NEVER STORED. The mirrored entry is the main's own occupant
    read through the link on every resolve, so un-assigning the main clears
    the backup's display with it and there is nothing extra to undo. It is
    also display-only by construction: `claims` never sees it (used/free
    counts stand), and its source is 'return' - never 'pin' - so no release
    path can mistake the mirrored claim for one it may act on. `role` marks
    it for the tiles, and `main` names the socket it follows, because a
    refusal on the backup end has to say where the clear actually lands.
    """
    for card in cards:
        for number, role in (card.get('backupRoles') or {}).items():
            here = occupancy.get(role['cardId'], {}).get(str(role['port']))
            for occupant in here or []:
                if occupant.get('role'):
                    continue  # a mirrored entry is never itself mirrored
                occupancy.setdefault(card['cardId'], {}) \
                    .setdefault(str(number), []).append({
                        'layerId': occupant['layerId'],
                        'name': occupant['name'],
                        'number': occupant['number'],
                        'source': 'return',
                        'overlap': occupant['overlap'],
                        'role': 'return',
                        'main': {'cardId': role['cardId'],
                                 'port': role['port'],
                                 'localPort': role.get('localPort',
                                                       role['port']),
                                 'boxTitle': role.get('boxTitle'),
                                 'label': role.get('label')},
                    })


# ── Mirror screens ────────────────────────────────────────────────────────
#
# MIRROR A SCREEN (owner, 2026-10-30): "the copy screen's port map follows
# the first automatically and can't be drawn separately." How a mirror is
# made changed on 2026-11-01 (owner): not a pick in Screen Info but the
# card's own Copy setting plus a drag - the card dropped on a first screen
# feeds it, the same card dropped on a second, matching screen makes that
# screen the first one's copy (the dock's _copyDropPlan, then the layer
# PUT through mirror_set_refusal). NovaStar's Copy mode is what feeds it: "OPT 3 copies the output on OPT 1, while OPT 4 copies
# the output on OPT 2" (H_4xfiber, H15 Specifications V1.15.0 p.36), the
# enhanced card's OPT 5-8 copy OPT 1-4 (p.37), and an MX40 Pro in 20-port
# mode has OPT 3/4 as "the copy channel" of OPT 1/2 (User Manual V1.5.0
# p.9) - there per box, Mirror or Backup. So a mirror screen holds no pin:
# port N of its source on socket S of a card lands port N of the mirror on
# the socket copying S (resolve_card's mirrorSockets), card by card, and
# where that socket is not there the mirror says exactly what is missing.

def mirror_sources(screens):
    """{mirror layerId: source layerId} for every screen set to mirror
    another that is in the list, is not itself, and is not a mirror itself
    (a copy of a copy is refused where the mirror is set, and read here as
    no mirror at all)."""
    by_id = {s['layerId']: s for s in screens}
    out = {}
    for scr in screens:
        src = scr.get('mirrorOf')
        if not src or src == scr['layerId'] or src not in by_id:
            continue
        if by_id[src].get('mirrorOf') or scr.get('mirrorMismatch'):
            continue
        out[scr['layerId']] = src
    return out


def _mode_words(card):
    """'Backup mode', '20-port mode' - the card's mode as its label reads,
    with 'mode' said once - or '' where the mode has no label."""
    label = next((m.get('label') for m in card.get('modes') or []
                  if m.get('id') == card.get('mode')), '') or ''
    return _mode_phrase(label)


def _mode_phrase(label):
    label = (label or '').strip()
    if not label:
        return ''
    if label.lower().endswith(' mode'):
        return i18n.say(label)
    return i18n.say('{mode} mode', mode=i18n.say(label))


def _mirror_missing(card, port):
    """Why socket `port` of this card has no copy a mirror screen can land
    on, as a clause naming what is missing - and, where a setting fixes it,
    a sentence after it saying which (the caller ends it with a period)."""
    title = _card_title(card)
    kind = card.get('copyTrunks')
    if kind not in ('mirror', 'per-box'):
        copy_modes = [_mode_phrase(m.get('label') or m.get('id'))
                      for m in card.get('modes') or []
                      if m.get('copyTrunks') in ('mirror', 'per-box')]
        now = _mode_words(card)
        if copy_modes:
            return i18n.say('{unit} is in {mode}. Set it to {modes} to feed a mirror screen',
                            unit=title, mode=now or i18n.say('a mode with no copies'),
                            modes=_or(copy_modes))
        return i18n.say('{unit} has no copy outputs to feed a mirror screen', unit=title)
    per = card.get('portsPerTrunk') or 0
    block = (int(port) - 1) // per if per else 0
    entry = next((t for t in card.get('copyTrunkList') or []
                  if t['copiesTrunk'] == block), None)
    if entry is None:
        return i18n.say('{unit} has no copy of the output carrying that port', unit=title)
    if not entry.get('boxId'):
        return i18n.say('{output} on {unit} has no box (it copies {copied})',
                        output=entry['trunkTitle'], unit=title, copied=entry['copiesTitle'])
    if entry.get('role') != 'mirror':
        return i18n.say('the box on {output} of {unit} is set to Backup. Set it to Mirror to feed a mirror screen',
                        output=entry['trunkTitle'], unit=title)
    return i18n.say('the box on {output} of {unit} has no socket copying that port',
                    output=entry['trunkTitle'], unit=title)


def _stop_mirroring_offer(layer_id):
    """The issue button that lets a mirror go: a release of the mirror
    screen, which the unpin route reads as "unplug the copy" (it clears the
    screen's dataMirrorOf - routes_port_assignment.unpin_port)."""
    return {'action': 'release', 'layerId': layer_id,
            'label': i18n.say('Stop mirroring')}


def _mirror_pass(screens, mirrors, by_id, placed, mirror_claims):
    """Land every mirror screen's ports on the copies of its source's
    sockets, in `placed` (source 'mirror') and `mirror_claims`, and say
    what stops the rest. A source port with no place leaves the mirror's
    port unplaced too - the source's own overflow already says so."""
    issues = []
    names = {s['layerId']: s['name'] for s in screens}
    for scr in screens:
        layer_id = scr['layerId']
        src = mirrors.get(layer_id)
        if not src and scr.get('mirrorMismatch'):
            issues.append({
                'kind': 'mirror-mismatch',
                'layerId': layer_id,
                'sourceLayerId': scr.get('mirrorOf'),
                'message': i18n.say_all([
                    scr['mirrorMismatch'],
                    i18n.say('{name} is not mirroring until they match again.', name=scr['name'])]),
                'offers': [_stop_mirroring_offer(layer_id)],
            })
            continue
        if not src:
            if scr.get('mirrorOf') and scr['mirrorOf'] != layer_id:
                issues.append({
                    'kind': 'mirror-source-gone',
                    'layerId': layer_id,
                    'message': i18n.say(
                        '{name} mirrors a screen that is not in this project, or that mirrors '
                        'another screen itself. Stop mirroring, then drag a card in Copy mode onto '
                        'the screen to copy and then onto {name}.', name=scr['name']),
                    'offers': [_stop_mirroring_offer(layer_id)],
                })
            continue
        # A source with no port placed (a locked mirror kept through the
        # unplug, a show saved like that): nothing is plugged into the
        # mirror, so nothing can be unplugged from it, and this line is its
        # way out. The source's own overflow says the rest.
        if scr['ports'] and not any((src, i) in placed
                                    for i in range(scr['ports'])):
            issues.append({
                'kind': 'mirror-source-unplaced',
                'layerId': layer_id,
                'sourceLayerId': src,
                'message': i18n.say(
                    '{name} mirrors {source}, but {source} is not on a processor, so {name} has '
                    'nowhere to plug in.', name=scr['name'], source=names.get(src, src)),
                'offers': [_stop_mirroring_offer(layer_id)],
            })
            continue
        missing = {}
        for index in range(scr['ports']):
            spot = placed.get((src, index))
            if spot is None:
                continue
            card = by_id.get(spot['cardId'])
            if card is None:
                continue
            copy = (card.get('mirrorSockets') or {}).get(int(spot['port']))
            if copy is not None:
                placed[(layer_id, index)] = {'cardId': card['cardId'],
                                             'port': copy,
                                             'source': 'mirror'}
                mirror_claims.setdefault((card['cardId'], copy), []) \
                    .append((layer_id, index))
                continue
            why = _mirror_missing(card, spot['port'])
            missing.setdefault((card['cardId'], why), []).append(index + 1)
        for (card_id, why), numbers in missing.items():
            issues.append({
                'kind': 'mirror-unfed',
                'layerId': layer_id,
                'sourceLayerId': src,
                'cardId': card_id,
                'ports': numbers,
                'message': i18n.sayn(
                    '{name} mirrors {source}, but {why}. {name} port {ports} has nowhere to plug in.',
                    '{name} mirrors {source}, but {why}. {name} ports {ports} have nowhere to plug in.',
                    len(numbers), name=scr['name'], source=names.get(src, src), why=why,
                    ports=catalog._number_spans(numbers)),
                'offers': [_stop_mirroring_offer(layer_id)],
            })
    return issues


def _num(value):
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return int(n) if n == int(n) else n


def _cabinet_marks(layer):
    """The cabinets that walk differently - blank, hidden, half tiles - by
    (row, col), so two screens can be compared cabinet for cabinet."""
    out = set()
    for p in (layer or {}).get('panels') or []:
        if not isinstance(p, dict):
            continue
        mark = (bool(p.get('blank')), bool(p.get('hidden')),
                p.get('halfTile') or 'none')
        if mark != (False, False, 'none'):
            out.add((p.get('row'), p.get('col')) + mark)
    return out


_MIRROR_HALVES = ('halfFirstColumn', 'halfLastColumn', 'halfFirstRow',
                  'halfLastRow')


def _crosses_screens(layer):
    """Whether a run drawn on `layer` crosses onto another screen's
    cabinets (a customPortPaths entry naming another layer)."""
    paths = (layer or {}).get('customPortPaths')
    for entries in (paths.values() if isinstance(paths, dict) else []):
        for e in entries or []:
            if isinstance(e, dict) and e.get('layerId') not in (None, '') \
                    and str(e.get('layerId')) != str(layer.get('id')):
                return True
    return False


def mirror_shape(layer):
    """What mirror_mismatch compares, off a layer: columns x rows, the
    pixels per cabinet, the half-tile edges, the cabinets that walk
    differently (_cabinet_marks) and whether a custom run crosses onto
    another screen. The client sends the same thing (`mirrorShape`, for a
    screen that is a mirror or is mirrored - app-mirror-screens
    _mirrorShape) with every resolve, so a resize is checked against the
    screens as the person sees them, not a layer PUT still on its way."""
    a = layer or {}
    return {
        'columns': _num(a.get('columns')),
        'rows': _num(a.get('rows')),
        'cabinet_width': _num(a.get('cabinet_width')),
        'cabinet_height': _num(a.get('cabinet_height')),
        'halves': tuple(bool(a.get(k)) for k in _MIRROR_HALVES),
        'marks': _cabinet_marks(a),
        'crossRuns': _crosses_screens(a),
    }


def clean_mirror_shape(value):
    """A payload's `mirrorShape` as mirror_shape returns one, or None where
    it is missing or not that shape (the stored layer is read instead)."""
    if not isinstance(value, dict):
        return None
    halves = value.get('halves')
    marks = value.get('marks')
    if not isinstance(halves, list) or len(halves) != len(_MIRROR_HALVES) \
            or not isinstance(marks, list):
        return None
    out = set()
    for m in marks:
        if not isinstance(m, list) or len(m) != 5:
            return None
        row, col, blank, hidden, half = m
        out.add((row, col, bool(blank), bool(hidden), half or 'none'))
    return {
        'columns': _num(value.get('columns')),
        'rows': _num(value.get('rows')),
        'cabinet_width': _num(value.get('cabinetWidth')),
        'cabinet_height': _num(value.get('cabinetHeight')),
        'halves': tuple(bool(h) for h in halves),
        'marks': out,
        'crossRuns': bool(value.get('crossRuns')),
    }


def _layer_name(layer):
    return layer.get('name') or i18n.say('Screen {n}', n=layer.get('id'))


def mirror_mismatch(source, mirror, shapes=None):
    """Why `mirror` (a layer) cannot copy `source` cabinet for cabinet, or
    None. Owner, 2026-11-01, the match rule: the same columns x rows, the
    same pixels per cabinet (cabinet_width x cabinet_height px), and the
    ports in exactly the same order - which means the cabinets that walk
    differently (blank, hidden, half tiles) sit in the same places, or the
    copied port map would land on cabinets that are not there. The panel's
    physical size is NOT part of it: "they could be differing panel types
    but be the same pixel density per panel."

    `shapes` is (source shape, mirror shape) where the client sent them
    (clean_mirror_shape); a None in it reads that layer's own."""
    a_shape, b_shape = shapes or (None, None)
    a = a_shape or mirror_shape(source)
    b = b_shape or mirror_shape(mirror)
    a_name = _layer_name(source or {})
    b_name = _layer_name(mirror or {})
    tail = i18n.say('A mirror screen must match the screen it copies.')
    names = {'name': b_name, 'source': a_name}
    if (a['columns'], a['rows']) != (b['columns'], b['rows']):
        return i18n.say_all([i18n.say(
            '{name} is {columns} x {rows} cabinets and {source} is {a} x {b}.',
            columns=b['columns'], rows=b['rows'], a=a['columns'], b=a['rows'], **names), tail])
    if (a['cabinet_width'], a['cabinet_height']) \
            != (b['cabinet_width'], b['cabinet_height']):
        return i18n.say_all([i18n.say(
            "{name}'s cabinets are {width} x {height} px and {source}'s are {a} x {b} px.",
            width=b['cabinet_width'], height=b['cabinet_height'],
            a=a['cabinet_width'], b=a['cabinet_height'], **names), tail])
    if a['halves'] != b['halves'] or a['marks'] != b['marks']:
        return i18n.say_all([i18n.say(
            '{name} and {source} have different blank, hidden or half cabinets, so their ports '
            'would not run in the same order.', **names), tail])
    # A run drawn across onto another screen's cabinets is not a map the
    # mirror can copy cabinet for cabinet.
    if a['crossRuns']:
        return i18n.say("{source}'s custom runs cross onto another screen. A mirror screen copies "
                        "a screen whose runs stay on it.", source=a_name)
    return None


# A COPY TAKES ITS SOURCE'S SETTINGS (owner, 2026-11-05, on Screen2 at 30 fps
# silently turned to Screen1's 60 by the drop: "this shouldn't let me
# mirror/copy. or better yet it should say not allowed and give me the option
# to match them if the size and shape are the same"). The settings that make
# the port map differ: "Not allowed:", checked LAST, so every flat refusal
# above it stands, and the dock offers to match (app-mirror-screens.js
# _mirrorSettingDifferences, the same reading in the same words). This holds
# where a mirror is SET and nowhere else: an existing mirror's settings are
# copied from its source (copy_mirror_maps below, and the client's
# _syncMirrorScreens), never checked.


# THE SERVER KEEPS A MIRROR'S MAP ITS SOURCE'S (2026-11-10). The page that
# changed a source used to be the only one that wrote the copy, from its
# saveState (app-mirror-screens.js _syncMirrorScreens). A page following
# another page's change writes nothing back (app-core FOLLOWING), so a
# mirror stored out of date - a script's save of the source, an old file, a
# page that went away mid-save - stayed that way until some page edited the
# show again. The server now makes the copy itself: on every save of a
# source or of a mirror (routes_layers update_layer) and once when a show is
# loaded, restored or saved whole (routes_project), and every page is told.
#
# The fields that make a screen's data port map, exactly the client's
# MIRROR_DATA_FIELDS (tests/test_follow_fields.py holds the two equal).
MIRROR_DATA_FIELDS = (
    'flowPattern', 'lastFlowPattern', 'portMappingMode', 'portNumberOrder',
    'customPortPaths', 'customPortIndex', 'customPortOverrides',
    'customPortCleared',
    'processorType', 'bitDepth', 'frameRate', 'lowLatency',
)


def mirror_source(project, layer):
    """The screen `layer` copies, read as the client reads it
    (mirrorSourceOf, and _syncMirrorScreens's skip of a source that is a
    mirror itself): a screen of this project other than itself, that copies
    no other. None for anything else, a stale id included."""
    if not isinstance(layer, dict) or layer.get('dataMirrorOf') in (None, ''):
        return None
    wanted = str(layer.get('dataMirrorOf'))
    for other in (project or {}).get('layers') or []:
        if not isinstance(other, dict) or str(other.get('id')) != wanted:
            continue
        if other is layer or (other.get('type') or 'screen') != 'screen':
            return None
        if other.get('dataMirrorOf') not in (None, ''):
            return None
        return other
    return None


def copy_mirror_maps(project, only=None):
    """Copy each mirror's source's MIRROR_DATA_FIELDS onto it, as the
    client's _takeMirrorFields does: a field the source lacks is stored as
    None (the null the client's PUT stores), and None and a missing field
    read as the same blank, so an equal pair is left as it is. `only`: the
    ids (any type) of the screens just saved; a mirror is copied when it or
    its source is one of them. Returns the mirrors that changed."""
    want = None if only is None else {str(i) for i in only}
    changed = []
    for layer in (project or {}).get('layers') or []:
        source = mirror_source(project, layer)
        if source is None:
            continue
        if want is not None and str(layer.get('id')) not in want \
                and str(source.get('id')) not in want:
            continue
        moved = False
        for key in MIRROR_DATA_FIELDS:
            have, take = layer.get(key), source.get(key)
            if have == take:
                continue
            layer[key] = _copy.deepcopy(take)
            moved = True
        if moved:
            changed.append(layer)
    return changed

# A flow pattern as its button's tooltip says it (app-mirror-screens.js
# MIRROR_FLOW_WORDS, the same words).
_MIRROR_FLOW_WORDS = {
    'custom': i18n.say('Custom'),
    'tl-h': i18n.say('Top-left, horizontal first'), 'tl-v': i18n.say('Top-left, vertical first'),
    'tr-h': i18n.say('Top-right, horizontal first'), 'tr-v': i18n.say('Top-right, vertical first'),
    'bl-h': i18n.say('Bottom-left, horizontal first'), 'bl-v': i18n.say('Bottom-left, vertical first'),
    'br-h': i18n.say('Bottom-right, horizontal first'), 'br-v': i18n.say('Bottom-right, vertical first'),
    'tl-h-z': i18n.say('Top-left, horizontal first, every row starts at the left'),
    'tl-v-z': i18n.say('Top-left, vertical first, every column starts at the top'),
    'tr-h-z': i18n.say('Top-right, horizontal first, every row starts at the right'),
    'tr-v-z': i18n.say('Top-right, vertical first, every column starts at the top'),
    'bl-h-z': i18n.say('Bottom-left, horizontal first, every row starts at the left'),
    'bl-v-z': i18n.say('Bottom-left, vertical first, every column starts at the bottom'),
    'br-h-z': i18n.say('Bottom-right, horizontal first, every row starts at the right'),
    'br-v-z': i18n.say('Bottom-right, vertical first, every column starts at the bottom'),
}


def _mirror_flow_words(flow):
    """A flow pattern as its button's tooltip says it."""
    return _MIRROR_FLOW_WORDS.get(str(flow), str(flow))


def _mirror_runs(layer):
    """The drawn runs the walk really reads, as {port: steps}. Whole-screen
    custom walks every drawn path and ignores the overrides; an automatic
    screen walks only the numbers in customPortOverrides (an empty one
    still holds its number). Every other path is left over from a custom
    spell and read by nothing. A step is (row, col, the peer it names),
    its own screen read as no peer, so two screens' runs compare."""
    from scr_project import _drawn_port_number, override_port_numbers
    paths = layer.get('customPortPaths')
    paths = paths if isinstance(paths, dict) else {}
    own = str(layer.get('id'))

    def steps(path):
        out = []
        for step in path if isinstance(path, list) else []:
            if not isinstance(step, dict):
                continue
            peer = step.get('layerId')
            peer = None if peer in (None, '') or str(peer) == own else str(peer)
            out.append((_num(step.get('row')), _num(step.get('col')), peer))
        return out

    if layer.get('flowPattern') != 'custom':
        return {n: steps(paths.get(str(n)))
                for n in override_port_numbers(layer)}
    runs = {}
    for key, path in paths.items():
        num, run = _drawn_port_number(key), steps(path)
        if num is not None and run:
            runs[num] = run
    return runs


def mirror_settings(layer):
    """What the port walk reads off a screen, each blank read as the walk
    reads it: no processor is NovaStar (Legacy), no bit depth 8, no frame
    rate 60, no flow 'tl-h', no mapping Organized, no Low Latency off, and
    no port number order the one along the pattern's lines. lastFlowPattern
    and customPortIndex are not here: a memory and a cursor, not the map.
    A file's retired processor reads as its successor."""
    a = layer or {}
    raw = a.get('processorType') or 'novastar-armor'
    flow = a.get('flowPattern') or 'tl-h'
    order = a.get('portNumberOrder')
    if order not in ('across', 'down'):
        order = 'across' if '-h' in str(flow) else 'down'
    return {
        'processor': _PLATFORM_ALIASES.get(raw, raw),
        'bitDepth': _num(a.get('bitDepth')) or 8,
        'frameRate': _num(a.get('frameRate')) or 60,
        'lowLatency': bool(a.get('lowLatency')) or raw == 'brompton-ull',
        'mapping': ('organized'
                    if (a.get('portMappingMode') or 'organized') == 'organized'
                    else 'max-capacity'),
        'flow': flow,
        'order': order,
        'runs': _mirror_runs(a),
    }


def mirror_setting_differences(source, mirror):
    """Every setting of `mirror` (a layer) that would have to change to copy
    `source`, each as a sentence with both values, in Screen Info's order;
    empty where they agree. The port number order counts only between two
    Organized automatic screens, and only where the switch changes
    something on one of them (port_number_order_matters): its row is
    hidden everywhere else, and nothing moves."""
    from scr_project import port_number_order_matters
    a, b = mirror_settings(source), mirror_settings(mirror)
    a_name = _layer_name(source or {})
    b_name = _layer_name(mirror or {})
    out = []

    # (the sentences the page says too, _mirrorSettingDifferences: `own` the
    # mirror's value, `want` the source's)
    def differ(text, own=None, want=None):
        out.append(i18n.say(text, name=b_name, source=a_name, own=own, want=want))
    if a['processor'] != b['processor']:
        differ('{name} is on {own} and {source} is on {want}',
               PLATFORM_LABELS.get(b['processor'], b['processor']),
               PLATFORM_LABELS.get(a['processor'], a['processor']))
    if a['bitDepth'] != b['bitDepth']:
        differ('{name} is {own}-bit and {source} is {want}-bit', b['bitDepth'], a['bitDepth'])
    if a['frameRate'] != b['frameRate']:
        differ('{name} runs at {own} fps and {source} at {want}', b['frameRate'], a['frameRate'])
    if a['lowLatency'] != b['lowLatency']:
        differ('{name} has Low Latency on and {source} has it off' if b['lowLatency']
               else '{name} has Low Latency off and {source} has it on')
    if a['mapping'] != b['mapping']:
        words = {'organized': i18n.say('Organized'), 'max-capacity': i18n.say('Max Capacity')}
        differ("{name}'s Port Mapping is {own} and {source}'s is {want}",
               words[b['mapping']], words[a['mapping']])
    if a['flow'] != b['flow']:
        differ("{name}'s data flow is {own} and {source}'s is {want}",
               _mirror_flow_words(b['flow']), _mirror_flow_words(a['flow']))
    if 'custom' not in (a['flow'], b['flow']) \
            and a['mapping'] == b['mapping'] == 'organized' \
            and a['order'] != b['order'] \
            and (port_number_order_matters(source)
                 or port_number_order_matters(mirror)):
        words = {'across': i18n.say('Across first'), 'down': i18n.say('Down first')}
        differ("{name}'s Port order is {own} and {source}'s is {want}", words[b['order']], words[a['order']])
    if a['runs'] != b['runs']:
        def count(n):
            return i18n.sayn('{n} custom run', '{n} custom runs', n) if n else i18n.say('no custom runs')
        a_n, b_n = len(a['runs']), len(b['runs'])
        if a_n == b_n:
            differ('{name} and {source} have different custom runs')
        else:
            differ('{name} has {own} and {source} has {want}', count(b_n), count(a_n))
    return out


def mirror_set_refusal(project, layer, source_id):
    """Why `layer` may not be set to mirror the layer `source_id`, or None.
    Refused, never warned: not a screen, itself, a mirror of a mirror, a
    screen already copied by another, a size, pixel or port-order mismatch
    (mirror_mismatch), a screen whose data routes as one with its group
    (its port map is the group's, not its own), or, last, settings that
    differ from the source's (mirror_setting_differences). The dock offers
    to match those and comes back here with them equal."""
    layers = [l for l in (project or {}).get('layers') or []
              if isinstance(l, dict)]
    name = _layer_name(layer)
    source = next((l for l in layers if str(l.get('id')) == str(source_id)),
                  None)
    if source is None or (source.get('type') or 'screen') != 'screen':
        return i18n.say('That screen is not in this project.')
    if str(source.get('id')) == str(layer.get('id')):
        return i18n.say('{name} cannot mirror itself.', name=name)
    src_name = _layer_name(source)
    if source.get('dataMirrorOf') not in (None, ''):
        return i18n.say('{source} mirrors another screen itself. Set {name} to mirror the screen '
                        '{source} copies.', source=src_name, name=name)
    copied_by = [l for l in layers if str(l.get('dataMirrorOf'))
                 == str(layer.get('id')) and l is not layer]
    if copied_by:
        return i18n.say('{other} mirrors {name}, so {name} cannot mirror another screen.',
                        other=copied_by[0].get('name') or i18n.say('Another screen'), name=name)
    why = mirror_mismatch(source, layer)
    if why:
        return why
    # One copy OPT, one box, one screen plugged into it: a source has one
    # mirror.
    rival = next((l for l in layers if l is not layer
                  and str(l.get('dataMirrorOf')) == str(source.get('id'))),
                 None)
    if rival is not None:
        return i18n.say('{other} already mirrors {source}. A screen has one mirror, on its copy outputs.',
                        other=rival.get('name') or i18n.say('Another screen'), source=src_name)
    from scr_project import crossing_groups
    for group, members in crossing_groups(project):
        ids = {str(m.get('id')) for m in members}
        for one in (layer, source):
            if str(one.get('id')) in ids:
                return i18n.say('{name} routes its data as one screen with the group {group}. Turn off '
                                'Route group as one screen first.',
                                name=one.get('name') or i18n.say('That screen'),
                                group=group.get('name') or group.get('id'))
    differs = mirror_setting_differences(source, layer)
    if differs:
        return i18n.say('Not allowed: {why}', why=differs[0])
    return None


def mirror_refusal(screens, layer_id, processors=None, state=None):
    """Why a placement of `layer_id`'s ports is refused because the screen
    is a mirror, or None. A mirror's ports follow its source's and are
    never placed on their own - "can't be drawn separately" - so every such
    edit says where the change is made, and how the copy is undone: unplug
    the card (or processor) from the copy screen (owner, 2026-11-01). A
    RELEASE of a mirror's ports is not refused: it is that unplug
    (routes_port_assignment.unpin_port). With `processors` and `state` the
    word is the unit's own that feeds the source; without, 'card'."""
    cleaned = _clean_screens(screens)
    mirrors = mirror_sources(cleaned)
    src = mirrors.get(str(layer_id))
    if not src:
        return None
    names = {s['layerId']: s['name'] for s in cleaned}
    name, source = names.get(str(layer_id)), names.get(src, src)
    if isinstance(state, dict) \
            and src not in mirror_sources_landed(processors, state.get('pins')):
        # Nothing is plugged into it, so there is nothing to unplug: the
        # way out is the tray's line (_mirror_pass), the words the client's
        # _mirrorErrorText says.
        return i18n.say("{name} mirrors {source}. Its ports follow {source}'s and cannot be placed on "
                        "their own. Nothing is plugged into {name} to unplug: press Stop mirroring on "
                        "its line in the tray.", name=name, source=source)
    word = mirror_unit_word(processors, state, src)
    said = {'name': name, 'source': source}
    return _by_unit(
        word,
        i18n.say("{name} mirrors {source}. Its ports follow {source}'s and cannot be placed on their own. "
                 "Place {source}'s ports, or unplug the card from {name} to stop mirroring.", **said),
        i18n.say("{name} mirrors {source}. Its ports follow {source}'s and cannot be placed on their own. "
                 "Place {source}'s ports, or unplug the processor from {name} to stop mirroring.", **said),
        i18n.say("{name} mirrors {source}. Its ports follow {source}'s and cannot be placed on their own. "
                 "Place {source}'s ports, or unplug the {unit} from {name} to stop mirroring.",
                 unit=word, **said))


def mirror_unit_word(processors, state, source_id):
    """'card' or 'processor': what feeds `source_id` (the unit its first
    pin sits on), for a message telling someone what to unplug. 'card'
    where nothing is known - the word every such message read before."""
    if not processors or not isinstance(state, dict):
        return 'card'
    pins = [p for p in _clean_pins(state.get('pins'))
            if p['layerId'] == str(source_id)]
    if not pins:
        return 'card'
    card = next((c for c in cards_in(processors)
                 if c['cardId'] == pins[0]['cardId']), None)
    return 'card' if _unit_word(card) == 'card' else 'processor'


def copy_card_ids(processors):
    """The cards whose current mode has copies a mirror screen can ride
    (copy_trunks 'mirror' - the H_4xfiber and its enhanced card in Copy -
    or 'per-box' - the MX40 Pro in 20-port mode). Read off the catalog's
    modes and nothing else, so no other product gains a mirror."""
    return {c['cardId'] for c in cards_in(processors or [])
            if c.get('copyTrunks') in ('mirror', 'per-box')}


def mirror_sources_landed(processors, pins):
    """The sources (layer ids, as strings) with a pin on a socket that has
    a copy right now: a mirror of one has somewhere to plug in. A source
    whose copies went (the box gone, the box on Backup, the card out of
    Copy) is not here, and neither is one with no pin at all."""
    copies = {c['cardId']: c.get('mirrorSockets') or {}
              for c in cards_in(processors or [])}
    return {p['layerId'] for p in _clean_pins(pins)
            if int(p['port']) in copies.get(p['cardId'], {})}


def locked_by(project, layer):
    """The screens that hold `layer` from a change: itself when locked, the
    locked members of a half-locked group it is in, or [] when it is free
    (idm-core.js idmLockedBy, the designer's own rule)."""
    if layer.get('locked'):
        return [layer]
    gid = layer.get('group_id')
    if not gid:
        return []
    group = next((g for g in (project.get('groups') or [])
                  if isinstance(g, dict) and g.get('id') == gid), None)
    if not group:
        return []
    members = [l for l in project.get('layers') or []
               if isinstance(l, dict) and l.get('group_id') == gid
               and (l.get('type') or 'screen') == 'screen']
    locked = [l for l in members if l.get('locked')]
    if not locked or len(locked) == len(members):
        return []
    return locked


def _mirror_layers(project):
    return [l for l in (project or {}).get('layers') or []
            if isinstance(l, dict)
            and l.get('dataMirrorOf') not in (None, '')]


def mirrors_unplugged(project, processors, before_pins, after_pins,
                      copy_cards=None):
    """The mirror screens (layers) an edit to the pins unplugs along with
    their source. Owner, 2026-11-01: "If the card is unplugged from the
    FIRST (source) screen, the copy screen unplugs too." A mirror goes when
    its source HAD a port on a card in a copy mode before the edit and has
    none on such a card after it - the source came off the card that fed
    the copy - or had a port on any card and has none on any: unplugged is
    unplugged, whatever mode the card was left in. Only those transitions:
    an edit that never touched the source, and a show opened with a mirror
    whose source is not plugged in yet, clear nothing. A LOCKED mirror
    stays as it is (the locked-screen rule); with its source unplugged it
    simply has nothing to follow. `copy_cards`, the cards in a copy mode
    before the edit, is for an edit that takes the card itself away, where
    `processors` no longer has it to read (routes_processors)."""
    layers = _mirror_layers(project)
    if not layers:
        return []
    if copy_cards is None:
        copy_cards = copy_card_ids(processors)

    def on(pins, src, cards=None):
        return any(p['layerId'] == str(src)
                   and (cards is None or p['cardId'] in cards)
                   for p in _clean_pins(pins))

    return [l for l in layers if not locked_by(project, l)
            and ((on(before_pins, l['dataMirrorOf'], copy_cards)
                  and not on(after_pins, l['dataMirrorOf'], copy_cards))
                 or (on(before_pins, l['dataMirrorOf'])
                     and not on(after_pins, l['dataMirrorOf'])))]


def mirrors_off_their_sockets(project, processors, pins, landed_before):
    """The mirror screens (layers) a removal left with nowhere to plug in.
    Owner, 2026-11-01: "Unplugging only the copy screen just removes the
    copy." The copy rides its box (owner, 2026-11-04: "breakout is the only
    way mirror works aka copy"), so a box taken away from under it unplugs
    it, the way a removed box unplugs any screen on its sockets. Only the
    LAST socket does (`landed_before`, mirror_sources_landed before the
    edit): a copy with sockets left keeps them, as a source with ports left
    keeps its copy, and says what the rest are missing. A locked mirror
    stays (the locked-screen rule)."""
    landed = mirror_sources_landed(processors, pins)
    return [l for l in _mirror_layers(project) if not locked_by(project, l)
            and str(l['dataMirrorOf']) in landed_before
            and str(l['dataMirrorOf']) not in landed]


# ── Cards that cannot load one screen together ────────────────────────────
#
# NovaStar, H15 Video Wall Splicer Specifications V1.15.0 p.2: "The fiber
# sending card cannot be used together with the H_20xRJ45 sending card or
# H_16xRJ45+2xfiber sending card to load the same screen", and of the
# enhanced H_4xfiber (p.37-38): it "cannot be used together with the
# H_4xfiber sending card, H_20xRJ45 sending card or H_16xRJ45+2xfiber
# sending card to load the same screen" and "Only the cards set in the same
# modes can be used together to load a screen." Read off the catalog's
# screenExcludes / screenSameMode on those cards and nothing else. A mapping
# that would put one screen across such cards is REFUSED, never warned.

def _mix_reason(name, cards):
    """Why the cards (cards_in entries) one screen `name` lands on cannot
    load it together, or None."""
    seen = []
    for card in cards:
        if all(c['cardId'] != card['cardId'] for c in seen):
            seen.append(card)
    for card in seen:
        device = catalog.get_device(card['deviceId']) or {}
        excludes = set(device.get('screenExcludes') or [])
        other = next((c for c in seen if c['deviceId'] in excludes), None)
        if other:
            return i18n.say('{name} cannot be loaded by both {model} ({card}) and {other_model} '
                            '({other_card}). NovaStar does not allow those cards to load the same screen.',
                            name=name, model=card['deviceName'], card=_card_title(card),
                            other_model=other['deviceName'], other_card=_card_title(other))
    for card in seen:
        device = catalog.get_device(card['deviceId']) or {}
        if not device.get('screenSameMode'):
            continue
        other = next((c for c in seen if c['deviceId'] == card['deviceId']
                      and catalog.canonical_mode(device, c.get('mode'))
                      != catalog.canonical_mode(device, card.get('mode'))),
                     None)
        if other:
            return i18n.say('{name} cannot be loaded by {model} cards in different modes: {card} is in '
                            '{mode} and {other_card} is in {other_mode}. Only cards set in the same mode '
                            'can load one screen.',
                            name=name, model=card['deviceName'], card=_card_title(card),
                            mode=_mode_words(card), other_card=_card_title(other),
                            other_mode=_mode_words(other))
    return None


def _cards_by_layer(cards, pins):
    by_id = {c['cardId']: c for c in cards}
    out = {}
    for pin in _clean_pins(pins):
        card = by_id.get(pin['cardId'])
        if card is not None:
            out.setdefault(pin['layerId'], []).append(card)
    return out


def mix_refusal(processors_before, state_before, processors_after,
                state_after, screens=None):
    """Why going from `before` to `after` would put one screen across
    cards that cannot load it together (_mix_reason), or None. Only a
    screen whose mix is NEW is refused, so an edit beside a show already
    mixed (an older file) still goes through. Read off the pins alone, so a
    processor edit (a card's mode) is held to it the same way a placement
    is."""
    names = {s['layerId']: s['name'] for s in _clean_screens(screens)}
    before = _cards_by_layer(cards_in(processors_before),
                             (state_before or {}).get('pins'))
    after = _cards_by_layer(cards_in(processors_after),
                            (state_after or {}).get('pins'))
    for layer_id, cards in after.items():
        name = names.get(layer_id) or i18n.say('Screen {n}', n=layer_id)
        why = _mix_reason(name, cards)
        if not why:
            continue
        if _mix_reason(name, before.get(layer_id) or []) == why:
            continue
        return why
    return None


def _mix_issues(resolved_screens, by_id):
    """A screen already across cards that cannot load it together - a file
    saved before the rule. Flagged red, nothing unpinned."""
    out = []
    for scr in resolved_screens:
        cards = [by_id[p['cardId']] for p in scr['ports']
                 if p['cardId'] in by_id and p['source'] != 'mirror']
        why = _mix_reason(scr['name'], cards)
        if why:
            out.append({'kind': 'card-mix', 'layerId': scr['layerId'],
                        'message': i18n.say_all([why, i18n.say(
                            'Nothing has been unpinned. Move the run onto one kind of card.')]),
                        'offers': [{'action': 'move-block',
                                    'layerId': scr['layerId'],
                                    'label': i18n.say('Move {name}', name=scr['name'])}]})
    return out


def _taken_sockets(card, claims, mirror_claims=None):
    """The sockets on one card that are TAKEN - holding a primary, or
    carrying the return of a primary that is placed - by card-wide number.

    Owner, 2026-09-24: "it shows 11/40 ports being used when I have 11
    primary and 11 redundant. so that means it's 22/40". A socket counts
    where the socket LIVES, whichever shape put the return there, because
    every shape lands on the same backsUp link: the second box of an SX40
    pair (B backing A) and the even half of a sequential card count on
    their own card; a halves card's back half likewise; a 1:1 partner's
    sockets count on the PARTNER card, never on the main's; a manual pick
    counts on whichever card the picked socket sits. A return socket whose
    main nobody placed carries nothing yet - it is not taken, only
    reserved, and stays out of `free` the way it always did.
    """
    card_id = card['cardId']
    taken = {port for (cid, port) in claims if cid == card_id}
    # A mirror socket carrying its mirror screen's run is as lit as any.
    taken |= {port for (cid, port) in (mirror_claims or {})
              if cid == card_id}
    for number, role in (card.get('backupRoles') or {}).items():
        key = (role.get('cardId'), role.get('port'))
        if key in claims or key in (mirror_claims or {}):
            taken.add(number)
    return taken


def _card_summary(card, claims, mirror_claims=None):
    used = sum(1 for key in claims if key[0] == card['cardId'])
    # The sockets there ARE, which is the ceiling on a settled card and
    # the boxes' spans on a box-fed one - an SX40 with box B removed has
    # thirty, and neither its free count nor its n/N glance may say forty
    # (the 2026-09-24 ruling). None where nobody settled the count.
    sockets = card.get('sockets')
    # The mirror sockets are sockets on the rack too (a box on OPT 3 in
    # Copy mode has ten), so the n/N counts them - and they come off the
    # free count, spoken for by their role the way a return is.
    mirroring = len(card.get('mirrorRoles') or {})
    capacity = len(sockets) + mirroring if sockets is not None else None
    # Ports consumed as returns are not free, and not "used" either - they
    # are spoken for by a role, so they come off the free count the same way
    # they come out of _free_ports.
    backing = len(card.get('backupRoles') or {})
    # THE n OF EVERY n/N THE APP SHOWS for this card: every socket taken,
    # primary or return (_taken_sockets). `used` stays the primaries alone -
    # the fill arithmetic and the free count read it - and `taken` is what
    # a person counting lit sockets on the rack would say.
    taken = _taken_sockets(card, claims, mirror_claims)
    boxes = {
        box_id: {'taken': sum(1 for n in numbers if n in taken),
                 'sockets': len(numbers)}
        for box_id, numbers in (card.get('boxSockets') or {}).items()
    }
    return {
        'cardId': card['cardId'],
        'processorId': card['processorId'],
        'title': _card_title(card),
        'deviceName': card['deviceName'],
        'capacity': capacity,
        'capacityKnown': card['capacityKnown'],
        'used': used,
        'backing': backing,
        'taken': len(taken),
        # The same count per breakout box, over the sockets inside its
        # span: {boxId: {taken, sockets}} - the box header's n/N.
        'boxes': boxes,
        'free': None if capacity is None
        else max(0, capacity - used - backing - mirroring),
        # The names the ports carry, so a panel offering somebody a choice of
        # sockets can call each one what the box calls it. Without them a port
        # picker reads "1, 2, 3..." while the card in the rack reads
        # "SR-1, SR-2", and the two have to be matched up by counting.
        'labels': dict(card['labels']),
        # The server's word on which platforms may land here, for any client-
        # side gating - None means no restriction. The matrix itself never
        # crosses the wire; only its answer does.
        'platforms': sorted(card['platforms']) if card['platforms'] else None,
    }


def _screen_name(screens, layer_id):
    return next((s['name'] for s in screens if s['layerId'] == layer_id),
                layer_id)


def _and_list(names):
    """"A and B", "A, B and C". Three screens on one port is rarer than two but
    it happens, and "A and B and C both claim" is the kind of sentence that
    makes someone stop trusting the rest of the message."""
    if len(names) <= 2:
        return ' and '.join(names)
    return f'{", ".join(names[:-1])} and {names[-1]}'


def _overlap_issues(overlapping, claims, by_id, screens):
    """Say who is on the contested port, and offer to move each of them.

    The offer is a BLOCK move per screen, never a single port: a screen is one
    cable run, and shifting one port out of the middle of it to clear a clash
    would leave a loom that no longer matches its labels.
    """
    out = []
    for key in sorted(overlapping, key=lambda k: (k[0], k[1])):
        card_id, port = key
        owners = claims[key]
        layer_ids = []
        for layer_id, _index in owners:
            if layer_id not in layer_ids:
                layer_ids.append(layer_id)
        names = [_screen_name(screens, lid) for lid in layer_ids]
        card = by_id.get(card_id)
        out.append({
            'kind': 'overlap',
            'cardId': card_id,
            'port': port,
            'layerIds': layer_ids,
            'message': i18n.say(
                '{names} both claim port {port} on {unit}. Nothing has been renumbered. Move one of '
                'them if the clash is wrong.' if len(names) == 2 else
                '{names} all claim port {port} on {unit}. Nothing has been renumbered. Move one of '
                'them if the clash is wrong.',
                names=names, port=port, unit=_card_title(card) if card else card_id),
            'offers': [{'action': 'move-block', 'layerId': lid,
                        'label': i18n.say('Move {name}', name=_screen_name(screens, lid))}
                       for lid in layer_ids],
        })
    return out


def _platform_issues(resolved_screens, by_id):
    """A pin holding a screen on gear its platform cannot drive.

    Every placement path refuses this outright, so the only ways in are a
    project pinned before the wall existed and a layer whose Processing
    changed after the pin went down. Same treatment as
    every other found problem: reported red, NOTHING UNPINNED, and the
    offers are the only thing that moves anything - silently releasing the
    pin would renumber a drawing the truck was packed to.
    """
    out = []
    for scr in resolved_screens:
        if not scr.get('platform'):
            continue
        flagged = []
        for port in scr['ports']:
            card = by_id.get(port['cardId']) if port['cardId'] else None
            if card is None or platform_allows(card, scr['platform']):
                continue
            if card['cardId'] in flagged:
                continue
            flagged.append(card['cardId'])
            out.append({
                'kind': 'platform-mismatch',
                'layerId': scr['layerId'],
                'cardId': card['cardId'],
                'message': i18n.say_all([
                    _platform_refusal(scr['name'], scr['platform'], card),
                    i18n.say('Nothing has been unpinned. Move the run to matching gear, or release the pins.')]),
                'offers': [
                    {'action': 'move-block', 'layerId': scr['layerId'],
                     'label': i18n.say('Move {name}', name=scr['name'])},
                    {'action': 'release', 'layerId': scr['layerId'],
                     'label': i18n.say('Release pins')},
                ],
            })
    return out


# ── Why, for the log ──────────────────────────────────────────────────────
#
# The fills and placements below make choices a person did not spell out
# (which free socket, where a run splits, which cards were skipped). Each
# takes an optional `reasons` list and appends a few short plain lines
# saying why; the routes log them (routes_port_assignment). Callers that
# pass nothing get exactly the answer they always got (2026-11-19 logging
# audit, phase 3).

REASONS_MAX = 8


def _say(reasons, text):
    if reasons is not None and text and len(reasons) < REASONS_MAX:
        reasons.append(text)


def _ports_text(numbers):
    """"3", "3-6", "3, 5, 7-9": port numbers as a person reads them."""
    numbers = sorted(int(n) for n in numbers)
    runs = []
    for n in numbers:
        if runs and n == runs[-1][1] + 1:
            runs[-1][1] = n
        else:
            runs.append([n, n])
    parts = [str(a) if a == b else f'{a}-{b}' for a, b in runs]
    if len(parts) > 6:
        parts = parts[:6] + [f'{len(parts) - 6} more']
    return ', '.join(parts)


def resolution_reasons(resolution):
    """{layerId: [short lines]}: where each screen's ports stand and why
    any are off a card, read off a resolution. The routes log a screen's
    lines when they change."""
    issues_by_layer = {}
    for issue in (resolution or {}).get('issues') or []:
        lid = issue.get('layerId')
        if lid is not None and issue.get('kind') not in ('overflow', 'overlap'):
            issues_by_layer.setdefault(str(lid), []).append(issue)
    titles = {c['cardId']: c.get('title') or c['cardId']
              for c in (resolution or {}).get('cards') or []}
    out = {}
    for scr in (resolution or {}).get('screens') or []:
        lines = []
        ports = scr.get('ports') or []
        on = [p for p in ports if p.get('cardId')]
        if scr.get('mirrorOf') not in (None, ''):
            lines.append(f'mirror copy of {scr["mirrorOf"]}')
        lines.append(f'{len(on)} of {scr.get("required", len(ports))} ports on a card')
        if scr.get('split'):
            names = [titles.get(c, c) for c in scr.get('cardIds') or []]
            lines.append(f'split across {len(names)} cards ({_and_list(names[:4])})')
        if scr.get('unplaced'):
            lines.append('not attached: port '
                         + _ports_text(i + 1 for i in scr['unplaced']))
        clash = [p['number'] for p in on if p.get('overlap')]
        if clash:
            lines.append('shares a socket: port ' + _ports_text(clash))
        over = [p['number'] for p in on if p.get('beyondCapacity')]
        if over:
            lines.append('past the card\'s sockets: port ' + _ports_text(over))
        for issue in issues_by_layer.get(str(scr['layerId']), []):
            lines.append(str(issue.get('kind')).replace('-', ' '))
        out[str(scr['layerId'])] = lines[:REASONS_MAX]
    return out


def _overflow_issues(resolved_screens, cards):
    """A screen with ports on no card - never placed, or more than its card
    had room for.

    Unattached ports are simply not placed, and the row only says so.
    Putting them somewhere on their own would be the app deciding where a
    run lands, which is a patching decision with a physical consequence and
    belongs to a person. The person's way to make it is the dock itself:
    drag the ports (or the screen) onto the card they should land on. The
    strip carries no place buttons for it, and the dock's attachment flag
    is where this issue is drawn.
    """
    # No cards at all is the default state of every project and not a problem
    # to nag about; no card with a settled count is already reported as such,
    # and saying "full" about a card whose size nobody knows would be a second,
    # wronger version of the same news.
    if not [c for c in cards if c['capacity']]:
        return []
    out = []
    for scr in resolved_screens:
        if not scr['unplaced']:
            continue
        numbers = [i + 1 for i in scr['unplaced']]
        out.append({
            'kind': 'overflow',
            'layerId': scr['layerId'],
            'ports': numbers,
            'cardIds': scr['cardIds'],
            'message': i18n.sayn(
                '{name} needs {ports} ports and {n} of them ({numbers}) are not attached.',
                '{name} needs {ports} ports and {n} of them ({numbers}) are not attached.',
                len(numbers), name=scr['name'], ports=scr['required'],
                numbers=', '.join(str(n) for n in numbers)),
            'offers': [],
        })
    return out


def _capacity_issues(cards, screens):
    out = []
    if screens and not cards:
        return out  # no processors at all is not a problem, it is the default
    for card in cards:
        short = card.get('shortfall')
        if short:
            reach = short['reachesWith']
            out.append({
                'kind': 'card-short-of-its-ceiling',
                'cardId': card['cardId'],
                'delivered': short['delivered'],
                'capacity': short['ceiling'],
                'message': i18n.say_all([
                    i18n.say('{unit} has {n} ports but the boxes on it deliver {delivered}, and every OPT '
                             'is used.', unit=_card_title(card), n=short['ceiling'],
                             delivered=short['delivered']),
                    i18n.say('It reaches {n} with {boxes}.', n=short['ceiling'], boxes=_or(reach))
                    if reach else _by_unit(
                        _unit_word(card),
                        i18n.say('No box in the catalog reaches its full count on this card.'),
                        i18n.say('No box in the catalog reaches its full count on this processor.'),
                        i18n.say('No box in the catalog reaches its full count on this {unit}.',
                                 unit=_unit_word(card)))]),
                'offers': [],
            })
        # A box missing between boxes on a box-fed card: an error, not a
        # condition - its ports are gone until a box goes back on the trunk
        # (owner, 2026-10-04: "we should throw an error but only do real
        # ports beyond that"). Named with the card, since the strip lists
        # every card's issues together.
        for gap in card.get('gaps') or []:
            out.append({
                'kind': 'card-trunk-gap',
                'cardId': card['cardId'],
                'trunkIndex': gap['trunkIndex'],
                'ports': gap['ports'],
                'message': i18n.put('{unit}: {gap}', unit=_card_title(card), gap=gap['message']),
                'offers': [],
            })
        if card['capacityKnown']:
            continue
        out.append({
            'kind': 'capacity-unknown',
            'cardId': card['cardId'],
            'message': _by_unit(
                _unit_word(card),
                i18n.say('{name} has no settled port count, so a whole-card fill cannot use it. Ports can '
                         'still be placed on it one at a time.', name=_card_title(card)),
                i18n.say('{name} has no settled port count, so a whole-processor fill cannot use it. Ports '
                         'can still be placed on it one at a time.', name=_card_title(card)),
                i18n.say('{name} has no settled port count, so a whole-{unit} fill cannot use it. Ports can '
                         'still be placed on it one at a time.', name=_card_title(card), unit=_unit_word(card))),
            'reason': card['capacityReason'],
            'offers': [],
        })
    return out


# ── The link cap ──────────────────────────────────────────────────────────
#
# A box behind a Brompton QD-S hangs off ONE 10G link, and that link - not
# the box's twelve sockets - is what runs out first. The owner (2026-09-28):
# "The 5.25M pixels is right. the 12 is in case you dont max out each port
# on the unit then you have more bandwidth to be used on ports 11 and 12."
# So a box's cap is 10 x the vendor's per-port capacity at the screen's bit
# depth and frame rate (5.25M px at 8-bit 60 Hz; ULL halves it the way the
# port table does), read off the one table the port math already uses.
#
# Over it is REFUSED, never warned: a placement, a drag or a fill that would
# push a box's summed pixels past its cap writes nothing, and neither does a
# Processing change (bit depth, frame rate, ULL) that would push a box that
# is already carrying screens past it. Only a box whose card documents a cap
# has one - the SX40's XDs do not, by the owner's ruling on this rig alone.
#
# The pixels come from the client with the screens (portPixels, per port),
# for the same reason the port counts do: the port math lives there.

def _mpx(n):
    """Megapixels to two places, ROUNDED DOWN like every capacity figure
    the app prints: 5,250,000 is "5.25M", 2,625,000 "2.62M"."""
    text = f'{(int(n) // 10_000) / 100:.2f}'.rstrip('0').rstrip('.')
    return f'{text}M'


def _settings_text(settings):
    bit_depth, frame_rate, low_latency = settings
    said = i18n.say('{bits}-bit {rate} Hz', bits=f'{bit_depth:g}', rate=f'{frame_rate:g}')
    return i18n.chain(said, ' ULL') if low_latency else said


def link_loads(processors, screens, state):
    """{boxId: {'title', 'rate', 'load', 'cap', 'settings', 'screens'}} for
    every capped box that carries a measured screen port, in tree order.
    `load` sums the pixels of every pinned port on the box's sockets; `cap`
    is the smallest of its screens' caps (one link carries every screen on
    it); `screens` names the screens on it, in pin order."""
    screens_by_id = {s['layerId']: s for s in _clean_screens(screens)}
    pins = _clean_pins((state or {}).get('pins'))
    out = {}
    for card in cards_in(processors):
        caps = card.get('linkCaps') or {}
        if not caps:
            continue
        box_of = {}
        for box_id, spec in caps.items():
            numbers = spec.get('sockets')
            if numbers is None:
                numbers = (card.get('boxSockets') or {}).get(box_id) or []
            for n in numbers:
                box_of.setdefault(n, box_id)
        for pin in pins:
            if pin['cardId'] != card['cardId']:
                continue
            box_id = box_of.get(pin['port'])
            scr = screens_by_id.get(pin['layerId'])
            pixels = (scr or {}).get('portPixels')
            if not box_id or pixels is None:
                continue
            spec = caps[box_id]
            settings = (scr['bitDepth'] or 8, scr['frameRate'] or 60,
                        scr['lowLatency'])
            per_port = calculate_port_capacity(settings[0], settings[1],
                                               spec['table'], settings[2])
            rec = out.setdefault(box_id, {
                'title': spec['title'], 'rate': spec['rate'], 'load': 0,
                'cap': None, 'settings': None, 'screens': [],
                'named': bool(spec.get('named'))})
            if 0 <= pin['index'] < len(pixels):
                rec['load'] += pixels[pin['index']]
            if scr['name'] not in rec['screens']:
                rec['screens'].append(scr['name'])
            # 10 x the per-port figure, floored, and never past the most
            # one link carries (a HELIOS output's 8.5M px).
            cap = int(spec['ports'] * per_port)
            if spec.get('max'):
                cap = min(cap, int(spec['max']))
            if cap > 0 and (rec['cap'] is None or cap < rec['cap']):
                rec['cap'] = cap
                rec['settings'] = settings
    return out


def _names_text(names):
    """The names a sentence lists, "WALL, LEFT and IMAG" (i18n.say)."""
    return [n for n in names if n]


def link_cap_check(processors, screens_before, state_before,
                   screens_after, state_after):
    """link_cap_refusal's answer as {'error', 'toast'}, or None. `toast`
    is on where the refusal is a published processor limit said in the
    red error toast as well as the strip (a HELIOS link or total, like
    the Brompton canvas rule); a QD-S box's link is said in the strip as
    it always was."""
    found = _link_over(link_loads(processors, screens_before, state_before),
                       link_loads(processors, screens_after, state_after))
    if found:
        return found
    why = pixel_limit_refusal(processors, screens_before, state_before,
                              screens_after, state_after)
    return {'toast': True, 'error': why} if why else None


def link_cap_change_refusal(processors_before, processors_after, screens,
                            state, state_after=None):
    """link_cap_check for a HARDWARE change (an RS12 set from 20G back to
    10G: one link now carries all twelve ports), on the same screens and
    pins - `state_after` where the change moves pins: {'error', 'toast'}
    or None."""
    return _link_over(link_loads(processors_before, screens, state),
                      link_loads(processors_after, screens,
                                 state if state_after is None
                                 else state_after))


def _link_over(before, after):
    """The first link `after` pushes over its cap and fuller than it was
    in `before`, said as a refusal ({'error', 'toast'}), or None."""
    for box_id, rec in after.items():
        cap = rec['cap']
        if not cap or rec['load'] <= cap:
            continue
        was = before.get(box_id)
        if was and was['cap'] and was['load'] / was['cap'] >= rec['load'] / cap:
            continue
        load_text, cap_text = _mpx(rec['load']), _mpx(cap)
        if load_text == cap_text:
            load_text, cap_text = f'{rec["load"]:,}', f'{cap:,}'
        said = {'box': rec['title'], 'load': load_text, 'cap': cap_text,
                'link': i18n.say('{rate} link', rate=rec['rate']) if rec['rate'] else i18n.say('link'),
                'settings': _settings_text(rec['settings'])}
        if rec.get('named'):
            return {'toast': True, 'error': i18n.say(
                "{box} would carry {load} px from {screens}, over its {link}'s {cap} at {settings}. Move "
                "ports to another switch, or lower the frame rate or bit depth.",
                screens=_names_text(rec['screens']), **said)}
        return {'toast': False, 'error': i18n.say(
            "{box} carries {load} px, over its {link}'s {cap} at {settings}. Lower the frame rate or bit "
            "depth.", **said)}
    return None


def link_cap_refusal(processors, screens_before, state_before,
                     screens_after, state_after):
    """Why going from `before` to `after` is refused on a box's link cap
    or a unit's pixel total, or None. Refused where a box ends up over its
    cap AND fuller than it was - so an edit that leaves an already-over box
    no worse (a legacy file, a release) still goes through, and the first
    box in tree order that the edit pushed over is the one named."""
    found = link_cap_check(processors, screens_before, state_before,
                           screens_after, state_after)
    return found['error'] if found else None


# ── The unit's pixel total ────────────────────────────────────────────────
#
# A HELIOS 8K processes at most 35M pixels (HELIOS Quickstart Guide
# 2024-10-18 p.15: "Maximum pixels per Processor 35M pixels"), and a
# HELIOS 4K at most 4096 x 2160 = 8,847,360 (HELIOS brochure 2025 p.11:
# "Up to 4K (4096 x 2160)"), whatever their links carry. A unit's total is every pixel on every socket of its cards,
# off the same portPixels the link caps read. Over it is REFUSED with the
# screens named, never warned, and an edit that leaves an already-over
# unit no fuller still goes through (an old show opens as it was).

def pixel_totals(processors, screens, state):
    """{processorId: {'title', 'load', 'limit', 'screens'}} for every
    processor with a published pixel limit that carries a measured
    pinned port."""
    screens_by_id = {s['layerId']: s for s in _clean_screens(screens)}
    pins = _clean_pins((state or {}).get('pins'))
    cards = {c['cardId']: c for c in cards_in(processors)
             if c.get('pixelLimit')}
    out = {}
    for pin in pins:
        card = cards.get(pin['cardId'])
        scr = screens_by_id.get(pin['layerId'])
        pixels = (scr or {}).get('portPixels')
        if not card or pixels is None:
            continue
        rec = out.setdefault(card['processorId'], {
            'title': card['processorTitle'], 'load': 0,
            'limit': card['pixelLimit'], 'screens': []})
        if 0 <= pin['index'] < len(pixels):
            rec['load'] += pixels[pin['index']]
        if scr['name'] not in rec['screens']:
            rec['screens'].append(scr['name'])
    return out


def pixel_limit_refusal(processors, screens_before, state_before,
                        screens_after, state_after):
    """Why `after` is refused on a processor's pixel total, or None:
    over its limit AND fuller than `before`."""
    before = pixel_totals(processors, screens_before, state_before)
    after = pixel_totals(processors, screens_after, state_after)
    for proc_id, rec in after.items():
        if rec['load'] <= rec['limit']:
            continue
        was = before.get(proc_id)
        if was and was['load'] >= rec['load']:
            continue
        load_text, cap_text = _mpx(rec['load']), _mpx(rec['limit'])
        if load_text == cap_text:
            load_text, cap_text = f'{rec["load"]:,}', f'{rec["limit"]:,}'
        return i18n.say('{processor} would process {load} px from {screens}, over its {cap} px limit. '
                        'Move a screen to another processor.', processor=rec['title'], load=load_text,
                        screens=_names_text(rec['screens']), cap=cap_text)
    return None


# ── The processing canvas ─────────────────────────────────────────────────
#
# A Brompton processor maps every screen it drives into one canvas
# (processor_catalog.canvas_fit says whether a span fits). Its SPAN is the
# bounding box, in Pixel Map pixels, of every visible cabinet whose data
# reaches it - through its own ports, its cards' or any box on it - read
# off the pins and the rect each pinned port covers (portRects, from the
# client's port math). A backup unit mirrors its main and carries no pin
# of its own, so only the main is measured. Over the canvas is REFUSED for
# a mapping (owner, 2026-10-07: "throw an error and not allow it"); a show
# already over is left alone and flagged (resolve's `canvas`).

def _proc_title(proc, device):
    """"SX40 S1": the model, then the name typed on the unit."""
    model = (device or {}).get('name') or proc.get('deviceId') or 'Processor'
    name = (proc.get('name') or '').strip()
    return f'{model} {name}' if name and name != model else model


def canvas_spans(processors, screens, state):
    """{processorId: {'title', 'width', 'height', 'ull', 'fits', 'message'}}
    for every processor with a published canvas that carries a measured
    pinned port, in tree order. `ull` is on where any screen it drives
    runs Ultra Low Latency; `message` is the present-tense flag where the
    span is past the canvas, else None."""
    screens_by_id = {s['layerId']: s for s in _clean_screens(screens)}
    pins = _clean_pins((state or {}).get('pins'))
    raw = {p.get('id'): p for p in processors or [] if isinstance(p, dict)}
    proc_of = {c['cardId']: c['processorId'] for c in cards_in(processors)}
    boxes = {}
    for pin in pins:
        proc_id = proc_of.get(pin['cardId'])
        scr = screens_by_id.get(pin['layerId'])
        rects = (scr or {}).get('portRects')
        if proc_id is None or rects is None:
            continue
        rect = rects[pin['index']] if 0 <= pin['index'] < len(rects) else None
        rec = boxes.setdefault(proc_id, {'box': None, 'ull': False,
                                         'layers': set()})
        if scr['lowLatency']:
            rec['ull'] = True
        if rect is None:
            continue
        rec['layers'].add(scr['layerId'])
        box = rec['box']
        rec['box'] = rect if box is None else (
            min(box[0], rect[0]), min(box[1], rect[1]),
            max(box[2], rect[2]), max(box[3], rect[3]))
    out = {}
    for proc_id, proc in raw.items():
        rec = boxes.get(proc_id)
        device = catalog.get_device(proc.get('deviceId'))
        if not rec or not rec['box'] or not catalog.canvas_spec(device):
            continue
        x0, y0, x1, y1 = rec['box']
        title = _proc_title(proc, device)
        width = catalog.canvas_extent(x1 - x0)
        height = catalog.canvas_extent(y1 - y0)
        # The screens that make up the span, in screen order, each with
        # its canvas (the message names them - catalog.canvas_span_screens).
        named = [[s['name'], s['canvas']] for s in screens_by_id.values()
                 if s['layerId'] in rec['layers']]
        message = catalog.canvas_fit(device, width, height, rec['ull'],
                                     title=title, present=True, screens=named)
        # (with the message's parts for any page: the binder prints it, in a
        # language of its own)
        out[proc_id] = i18n.with_parts({
            'title': title, 'width': width, 'height': height,
            'ull': rec['ull'], 'fits': message is None,
            'message': message, 'screens': named})
    return out


def canvas_refusal(processors, screens_before, state_before,
                   screens_after, state_after):
    """Why going from `before` to `after` is refused on a processor's
    canvas, or None. Refused where a processor ends up past its canvas AND
    worse than it was - it fitted, or its span grew, or low latency came
    on - so an edit that leaves an already-over show no worse (a legacy
    file, a release) still goes through. The first such processor in tree
    order is the one named."""
    before = canvas_spans(processors, screens_before, state_before)
    after = canvas_spans(processors, screens_after, state_after)
    raw = {p.get('id'): p for p in processors or [] if isinstance(p, dict)}
    for proc_id, rec in after.items():
        if rec['fits']:
            continue
        was = before.get(proc_id)
        if was and not was['fits'] and rec['width'] <= was['width'] \
                and rec['height'] <= was['height'] \
                and (was['ull'] or not rec['ull']):
            continue
        device = catalog.get_device(raw[proc_id].get('deviceId'))
        return catalog.canvas_fit(device, rec['width'], rec['height'],
                                  rec['ull'], title=rec['title'],
                                  screens=rec['screens'])
    return None


# ── Edits ─────────────────────────────────────────────────────────────────

def set_pin(state, layer_id, index, card_id, port):
    """Pin one port of one screen, and let it win.

    A pin is the user's decision about where a port lives, so it replaces
    whatever that port had and nothing in this module may move it
    afterwards - not another screen's arrival, not a release next door.
    Only a release, or a block move of the SAME screen, may take it back.
    """
    pins = [p for p in _clean_pins(state.get('pins'))
            if not (p['layerId'] == str(layer_id) and p['index'] == int(index))]
    pins.append({'layerId': str(layer_id), 'index': int(index),
                 'cardId': str(card_id), 'port': int(port)})
    pins.sort(key=lambda p: (p['layerId'], p['index']))
    state['pins'] = pins
    return state


def clear_pin(state, layer_id, index=None):
    """Release a pin, or every pin on a screen when index is None. The port
    comes off its card and is not attached until somebody places it again;
    nothing slides into the socket it left."""
    def keep(pin):
        if pin['layerId'] != str(layer_id):
            return True
        return index is not None and pin['index'] != int(index)
    state['pins'] = [p for p in _clean_pins(state.get('pins')) if keep(p)]
    return state


def merge_pins(state, layer_id, removed):
    """Several screen ports redrawn as one (the owner, 2026-11-02: "redraw
    all of those as one port"): the merged port keeps the FIRST port's
    number, so its pin stays where it was; every port in `removed` (0-based
    indices) goes away, and its pin is released; and every later port of
    that screen closes up by the removed ports below it, its pin riding
    along to the new number on the socket it already had. Other screens'
    pins are untouched. A release next door still never slides anything
    into the socket it left - only this screen's own numbers move, because
    the ports themselves did."""
    gone = sorted({int(i) for i in removed or []})

    def shift(index):
        return index - sum(1 for r in gone if r < index)

    pins = []
    for pin in _clean_pins(state.get('pins')):
        if pin['layerId'] != str(layer_id):
            pins.append(pin)
            continue
        if pin['index'] in gone:
            continue
        pins.append(dict(pin, index=shift(pin['index'])))
    pins.sort(key=lambda p: (p['layerId'], p['index']))
    state['pins'] = pins
    return state


def remap_pins(state, layer_id, moves):
    """A screen's ports renumbered under their cabinets: `moves` maps a
    port's old 0-based index to its new one, or to None where its cabinets
    are gone (that pin is released). The client works the moves out from
    which cabinets ride which port before and after (app-merge-runs.js
    _portMovesByCabinet), so every pinned socket keeps driving the same
    cabinets. A pin with no move stays where it is. Should two pins meet
    on one index, the one that was already there keeps it and the other
    is released. Other screens' pins are untouched."""
    moves = {int(k): (None if v is None else int(v))
             for k, v in (moves or {}).items()}
    layer_id = str(layer_id)
    others, mine = [], []
    for pin in _clean_pins(state.get('pins')):
        if pin['layerId'] != layer_id:
            others.append(pin)
            continue
        if pin['index'] not in moves:
            mine.append((0, pin['index'], pin))
            continue
        to = moves[pin['index']]
        if to is None or to < 0:
            continue
        mine.append((0 if to == pin['index'] else 1, pin['index'],
                     dict(pin, index=to)))
    seen = set()
    kept = []
    for _rank, _old, pin in sorted(mine, key=lambda t: (t[0], t[1])):
        if pin['index'] in seen:
            continue
        seen.add(pin['index'])
        kept.append(pin)
    pins = others + kept
    pins.sort(key=lambda p: (p['layerId'], p['index']))
    state['pins'] = pins
    return state


def taken_by_pins(processors, pins):
    """{(cardId, socket)} every pin holds, plus each backup socket that
    carries the return of a pinned main (the backupRoles link
    _mirror_returns draws) - the sockets with a cable to a screen on them."""
    primary = {(p['cardId'], p['port']) for p in _clean_pins(pins)}
    taken = set(primary)
    for card in cards_in(processors or []):
        for number, role in (card.get('backupRoles') or {}).items():
            try:
                main = (str(role.get('cardId')), int(role.get('port')))
            except (TypeError, ValueError, AttributeError):
                continue
            if main in primary:
                taken.add((card['cardId'], int(number)))
    return taken


def released_sockets(processors, pins_before, pins_after):
    """The sockets an edit let go of: taken before it, free after it. A
    socket another claimant still holds is not released."""
    return taken_by_pins(processors, pins_before) \
        - taken_by_pins(processors, pins_after)


def socket_holders(processors, screens, pins):
    """{(cardId, socket): {layerId, ...}} for every socket with a screen port
    or a backup return on it: each pin and its return (taken_by_pins), and
    what the resolution draws on top of them - a copy output feeding a mirror
    screen holds no pin. What decides whether a snake is in use
    (catalog.forget_cleared_snakes)."""
    pins = _clean_pins(pins)
    out = {}
    for pin in pins:
        out.setdefault((pin['cardId'], pin['port']), set()).add(pin['layerId'])
    mains = dict(out)
    for card in cards_in(processors or []):
        for number, role in (card.get('backupRoles') or {}).items():
            try:
                main = (str(role.get('cardId')), int(role.get('port')))
            except (TypeError, ValueError, AttributeError):
                continue
            if main in mains:
                out.setdefault((card['cardId'], int(number)), set()).update(mains[main])
    occupancy = resolve(processors, screens, {'pins': pins})['occupancy']
    for card_id, sockets in occupancy.items():
        for number, held in sockets.items():
            if held:
                out.setdefault((card_id, int(number)), set()).update(
                    str(h['layerId']) for h in held)
    return out


def drawn_pins(screens, pins, keep=()):
    """The pins on a port with a cabinet on it. A port past its screen's
    last, or one of its `emptyPorts` (its run cleared by hand), keeps its
    place on the card and drives nothing. A screen `screens` does not list
    cannot be asked, and one in `keep` (ids as strings) is not: their pins
    all stay."""
    by_id = {s['layerId']: s for s in _clean_screens(screens)}
    out = []
    for pin in _clean_pins(pins):
        scr = by_id.get(pin['layerId'])
        if scr is None or pin['layerId'] in keep or (
                pin['index'] < scr['ports'] and pin['index'] not in scr['emptyPorts']):
            out.append(pin)
    return out


def screens_of(project):
    """The screens as the pins alone tell them, for a request that did not
    send the page's own list: each with ports up to its last pinned one, a
    copy with its source's."""
    counts = {}
    for pin in _clean_pins(pins_of(project)):
        counts[pin['layerId']] = max(counts.get(pin['layerId'], 0), pin['index'] + 1)
    out = []
    for layer in (project or {}).get('layers') or []:
        if not isinstance(layer, dict) or (layer.get('type') or 'screen') != 'screen':
            continue
        ports = counts.get(str(layer.get('dataMirrorOf') or layer.get('id')), 0)
        if ports:
            out.append({'layerId': str(layer.get('id')), 'name': layer.get('name'),
                        'ports': ports})
    return out


def pins_of(project):
    """A copy of the pins `project` holds now, [] when it holds none - the
    "before" a screen delete reads ahead of its prune, for
    forget_released_port_cables."""
    state = (project or {}).get(STATE_KEY) if isinstance(project, dict) else None
    pins = state.get('pins') if isinstance(state, dict) else None
    return [dict(p) for p in pins or [] if isinstance(p, dict)]


def forget_released_port_cables(project, pins_before):
    """Drop the port cable on every socket the project's pins let go of
    since `pins_before`. In place.

    A screen deleted (alone, with a selection, with its group or with its
    canvas) takes its pins with it (prune_orphan_pins), and the sockets
    they held forget their port cables exactly as a released port does
    (owner, 2026-10-17): a socket another screen still claims keeps its
    cable, the return a released main carried goes with it
    (released_sockets). The snakes left with nothing on them go beside this
    (routes_port_assignment.forget_unused_snakes).
    The delete routes call this AFTER their prune; the restore funnel only
    on the group delete's request marker, so undo, redo and a file load
    change nothing. Returns the released sockets whose cable went.
    """
    if not isinstance(project, dict):
        return set()
    processors = project.get('processors') or []
    released = released_sockets(processors, pins_before, pins_of(project))
    if not released or not catalog.forget_port_cables(processors, released):
        return set()
    return released


def prune_orphan_pins(project):
    """Drop every pin whose layer is no longer in the project. In place.

    A pin names a layer by id; nothing else ties the two together, so a
    layer deleted on its own (DELETE /api/layer), taken with its canvas
    (DELETE /api/canvas) or missing from a hand-edited file leaves pins that
    point at nothing. Those pins were invisible (resolve only draws the
    layers it is given) but they were saved, loaded back, and counted as
    claims on their sockets (2026-09-23, found by an end-to-end pass:
    duplicate a canvas, delete the original, GET /api/project still lists
    the dead screen's pins).

    Runs from app._enforce_group_integrity, the funnel every delete, undo,
    redo and file load already passes through. Only the dead pins go: a
    living screen's pins are the user's decisions and stay exactly as
    stored, shape included, so a well-formed file round-trips unchanged.
    Returns True when a pin was dropped.
    """
    if not isinstance(project, dict):
        return False
    state = project.get(STATE_KEY)
    if not isinstance(state, dict) or not isinstance(state.get('pins'), list):
        return False
    alive = {str(l['id']) for l in (project.get('layers') or [])
             if isinstance(l, dict) and l.get('id') is not None}
    pins = state['pins']
    kept = [p for p in pins
            if isinstance(p, dict) and str(p.get('layerId')) in alive]
    if len(kept) == len(pins):
        return False
    state['pins'] = kept
    return True


def prune_pins_off_sockets(project, card_id, sockets):
    """Drop every pin on one card whose socket is no longer there. In place.

    The other half of prune_orphan_pins: that one drops pins whose SCREEN
    is gone, this one drops pins whose SOCKET is. A socket goes with the
    breakout box that delivered it on a box-fed device (the SX40, the
    HELIOS Standard - the 2026-09-24 ruling that such a device has no port
    outside a box), so the box delete calls this with the sockets the card
    still has afterwards, and the pins that pointed into the removed box
    come off: those screen ports read unplaced again, exactly as they did
    before somebody dropped them on the box. Nothing else moves - a pin on
    a surviving socket is the user's decision and stays. Returns the pins
    it dropped (layerId, index, cardId, port), for the caller to log and
    to name in its reply, empty when nothing pointed at a dead socket.
    """
    if not isinstance(project, dict):
        return []
    state = project.get(STATE_KEY)
    if not isinstance(state, dict) or not isinstance(state.get('pins'), list):
        return []
    alive = {int(n) for n in sockets or ()}
    pins = _clean_pins(state['pins'])
    dropped = [p for p in pins
               if p['cardId'] == str(card_id) and p['port'] not in alive]
    if not dropped:
        return []
    state['pins'] = [p for p in pins if p not in dropped]
    return dropped


def _foreign_claims(processors, screens, state, layer_id, index=None):
    """Every port claimed by somebody other than the thing being moved.

    With no index that means the whole screen, because a block move vacates all
    of it; with one it means just that port, because pinning a single port
    leaves the screen's others exactly where they are and they are as much an
    obstacle as anyone else's.
    """
    resolution = resolve(processors, screens, state)
    taken = set()
    for scr in resolution['screens']:
        mine = scr['layerId'] == str(layer_id)
        for port in scr['ports']:
            if mine and (index is None or port['index'] == index):
                continue
            if port['cardId']:
                taken.add((port['cardId'], port['port']))
    return resolution, taken


def pin_to_card(processors, screens, state, layer_id, index, card_id,
                port=None, reasons=None):
    """Pin one port of one screen to a named card.

    The port number is optional, and leaving it out is the normal case from the
    panel: "put this one on that card" is the decision, and which free number
    it lands on is arithmetic. Doing that arithmetic in the browser means a
    second implementation of "which ports are free", and it gets it wrong the
    moment a pin has left a hole in the middle of a card.
    """
    by_id = {c['cardId']: c for c in cards_in(processors)}
    card = by_id.get(str(card_id))
    if card is None:
        return None, _unit_gone(by_id.values())
    # Wrong-line gear is refused outright, with both sides named. No confirm
    # path, unlike an occupied port: sharing a socket is a real rig, driving
    # a Brompton wall off a NovaStar card is not.
    scr = next((s for s in _clean_screens(screens)
                if s['layerId'] == str(layer_id)), None)
    if scr and not platform_allows(card, scr['platform']):
        return None, _platform_refusal(scr['name'], scr['platform'], card)
    if port is None:
        _res, taken = _foreign_claims(processors, screens, state, layer_id,
                                      int(index))
        # A socket spoken for by a redundancy role is not free, and with
        # the auto pass gone this is the arithmetic that has to know it -
        # the same skip _free_ports makes.
        roles = card.get('backupRoles') or {}
        port = next((n for n in (card.get('sockets') or [])
                     if (card['cardId'], n) not in taken and n not in roles),
                    None)
        if port is None:
            return None, i18n.say('{unit} has no free ports.', unit=_card_title(card))
        skipped = [n for n in (card.get('sockets') or []) if n < port]
        _say(reasons, f'lowest free port on {_card_title(card)} is {port}'
             + (f' ({len(skipped)} before it taken or held for backup)'
                if skipped else ''))
    else:
        _say(reasons, f'port {port} named')
    set_pin(state, layer_id, index, card['cardId'], port)
    return {'cardId': card['cardId'], 'port': int(port)}, None


# ── Placing one port by hand ──────────────────────────────────────────────
#
# The block move relocates a screen's whole run, because a screen is normally
# cabled as one. This is the other half of the same decision, for the port that
# genuinely is not like its neighbors: the spare patched across the room, the
# run that has to land on the socket the house rig was made up to. Underneath
# it is still a pin - every placement is - and what is different is only that
# a person names WHICH socket rather than which card.

def _spot_index(resolution):
    """(layerId, index) -> (cardId, port), for comparing two resolutions."""
    return {(scr['layerId'], port['index']): (port['cardId'], port['port'])
            for scr in resolution['screens'] for port in scr['ports']}


def _resolved_screen(resolution, layer_id):
    return next((s for s in resolution['screens']
                 if s['layerId'] == str(layer_id)), None)


def _foreign_occupants(resolution, card_id, port, layer_id, index):
    """Who is on a card port, not counting the port being placed onto it."""
    here = resolution['occupancy'].get(card_id, {}).get(str(port), [])
    return [o for o in here
            if not (o['layerId'] == str(layer_id) and o['number'] == index + 1)]


def _placement_note(after, scr, index, card, port):
    """What the move actually did, in the one line the panel has for it.

    Everything past the first sentence is a consequence nobody asked for, and
    each one is here because the alternative is finding it by reading twenty
    rows: a run that now leaves the card it was on, and a port deliberately
    placed on top of somebody after the offer to do it was accepted. Nothing
    else on the drawing moved - a placement touches one port and one port
    only, and every other pin stays where it was.
    """
    name = scr['name']
    parts = [i18n.say('{name} port {n} is now on {socket}.', name=name, n=index + 1,
                      socket=_port_title(card, port))]

    mine = _resolved_screen(after, scr['layerId'])
    if mine and len(mine['cardIds']) > 1:
        parts.append(i18n.say('{name} now spans {n} cards, which is that many trunks to one wall.',
                              name=name, n=len(mine['cardIds'])))
    if mine and any(p['overlap'] for p in mine['ports']):
        parts.append(i18n.say('It shares the port with what was already there; nothing was displaced.'))
    return i18n.say_all(parts)


def place_port(processors, screens, state, layer_id, index, card_id, port,
               confirm=False, reasons=None):
    """Put ONE port of ONE screen on the card port somebody chose.

    Three answers instead of the usual two, because this is the one edit that
    can be refused for a reason the user is entitled to overrule. A port
    somebody else already claims is refused the FIRST time and named in the
    refusal: two screens on one socket is a state this module supports and
    reports - a hot spare on the same port is a real thing - so it stays
    reachable, but never as the silent result of a click somewhere else. Say
    what is there and what happens next, then let them ask again with confirm.
    """
    layer_id = str(layer_id)
    index = int(index)
    port = int(port)
    by_id = {c['cardId']: c for c in cards_in(processors)}
    card = by_id.get(str(card_id))
    if card is None:
        return None, _unit_gone(by_id.values()), None
    scr = next((s for s in _clean_screens(screens)
                if s['layerId'] == layer_id), None)
    if scr is None:
        return None, i18n.say('That screen is not in this project.'), None
    if index < 0 or index >= scr['ports']:
        return None, i18n.say('{name} has no port {n}.', name=scr['name'], n=index + 1), None
    if port < 1:
        return None, i18n.say('Port numbers start at 1.'), None
    # Wrong-line gear is refused OUTRIGHT, like the return-end refusal below
    # and unlike the occupied-port question: two screens on one socket is a
    # rig somebody may mean, a Legacy screen on COEX gear is not a rig at
    # all. The refusal names both sides so the fix is legible from the strip.
    if not platform_allows(card, scr['platform']):
        return None, _platform_refusal(scr['name'], scr['platform'],
                                       card), None
    # A card whose count nobody settled takes any number, which is the whole of
    # what "ports can still be pinned to it by hand" means. A card with a
    # settled one is a fact about metal and there is no port past it to place
    # onto - offering one would put a wall on a socket that does not exist.
    # A MIRROR SOCKET carries the copy of a primary socket, so it takes
    # only the mirror screen of whatever is on that primary - refused
    # outright, the way a return end is, and the refusal says how the
    # socket is fed.
    mirror_role = (card.get('mirrorRoles') or {}).get(port)
    if mirror_role:
        return None, mirror_box_refusal(
            card, [port], resolve(processors, screens, state)['screens'],
            socket=_port_title(card, port)), None
    if not _has_socket(card, port):
        if card.get('boxFed'):
            # A box-fed device has no port outside a box (the 2026-09-24
            # ruling): the number may be inside the ceiling and still be
            # nobody's socket - box B's 11-20 with B removed.
            return None, i18n.say('{unit} has no port {n}. On this device a port is only inside a breakout '
                                  'box.', unit=_card_title(card), n=port), None
        return None, i18n.say('{unit} has {ports} ports, so there is no port {n} on it.',
                              unit=_card_title(card), ports=card['capacity'], n=port), None
    # A port consumed as a return is refused OUTRIGHT - no confirm, unlike
    # the occupied-port question below. Sharing a socket with another screen
    # is a real rig (a hot spare); sharing it with its own backup role is
    # not a rig at all, because the socket's job is carrying a main's return
    # loom. The refusal names the main it returns.
    role = (card.get('backupRoles') or {}).get(port)
    if role:
        main = role.get('label') \
            or i18n.say('port {n} on {unit}', n=role.get('localPort', role.get('port')),
                        unit=role.get('boxTitle') or role.get('cardTitle'))
        return None, i18n.say("{socket} backs up {main}. It is that port's return end, not a free port.",
                              socket=_port_title(card, port), main=main), None

    before, taken = _foreign_claims(processors, screens, state, layer_id, index)
    if (card['cardId'], port) in taken and not confirm:
        here = _foreign_occupants(before, card['cardId'], port, layer_id, index)
        names = [i18n.say('{name} port {n}', name=o['name'], n=o['number']) for o in here]
        # The sitting tenant is somebody's decision - every claim is a pin -
        # and stays: both claims are kept and the socket draws as a clash.
        # Nothing gets out of the way, because nothing here ever moves a
        # port the user did not point at.
        return None, i18n.say(
            '{ports} is already on {socket}. Nothing has been moved: it keeps its claim, so the socket '
            'would draw as a clash. Place {name} port {n} here anyway, or choose a port nobody is on.'
            if len(here) == 1 else
            '{ports} are already on {socket}. Nothing has been moved: they keep their claims, so the socket '
            'would draw as a clash. Place {name} port {n} here anyway, or choose a port nobody is on.',
            ports=names, socket=_port_title(card, port), name=scr['name'], n=index + 1,
        ), {'cardId': card['cardId'], 'port': port, 'occupants': here}

    shared = (card['cardId'], port) in taken
    set_pin(state, layer_id, index, card['cardId'], port)
    after = resolve(processors, screens, state)
    was = _spot_index(before).get((layer_id, index))
    if was and was[0] is not None:
        old_card = by_id.get(was[0])
        _say(reasons, 'moved from ' + (_port_title(old_card, was[1]) if old_card
                                       else f'{was[0]} port {was[1]}'))
    if shared:
        _say(reasons, f'shares {_port_title(card, port)} with what was there (confirmed)')
    mine = _resolved_screen(after, layer_id)
    if mine and len(mine['cardIds']) > 1:
        _say(reasons, f'{scr["name"]} now spans {len(mine["cardIds"])} cards')
    return {
        'cardId': card['cardId'],
        'port': port,
        'from': None if not was or was[0] is None else {'cardId': was[0],
                                                        'port': was[1]},
        'note': _placement_note(after, scr, index, card, port),
    }, None, None


def _fits(card, start, size, taken):
    sockets = set(card.get('sockets') or ())
    if not sockets or start < 1:
        return False
    roles = card.get('backupRoles') or {}
    # Every socket of the run has to exist - a run that would straddle the
    # gap a removed box left on a box-fed card is not on the card.
    return all(n in sockets and (card['cardId'], n) not in taken
               and n not in roles
               for n in range(start, start + size))


def move_block(processors, screens, state, layer_id, card_id=None,
               start_port=None, first_port=None, last_port=None,
               reasons=None):
    """Move a screen's WHOLE set of ports to the next free block.

    Whole set, in the same relative order, or not at all. A screen is cabled as
    one run and the labels on that loom are consecutive, so relocating half of
    it is worse than the clash it was meant to fix.

    The move overrides this screen's own pins and re-pins every port at the new
    block - the unattached ones included, which is how a screen with nothing
    on a card lands whole. That is a real decision and it is worth naming:
    honoring the old pins would mean moving only the rest and tearing the
    run in two, which defeats the purpose of the move. Other screens' pins
    are never touched - they are obstacles the block has to clear.

    `first_port`/`last_port` bound the search to one window of the card - a
    breakout box is a contiguous span of card ports, so "move onto that box"
    is this move with the box's span as the window. Only meaningful with a
    card_id; the block must land wholly inside the window, because a run that
    half-leaves the box is not on the box.
    """
    layer_id = str(layer_id)
    cards = cards_in(processors)
    if not cards:
        return None, i18n.say('This project has no sending cards to move onto.')
    scr = next((s for s in _clean_screens(screens) if s['layerId'] == layer_id),
               None)
    if scr is None or scr['ports'] <= 0:
        return None, i18n.say('That screen needs no ports.')

    resolution, taken = _foreign_claims(processors, screens, state, layer_id)
    current = next((s for s in resolution['screens']
                    if s['layerId'] == layer_id), None)
    here = [p for p in (current or {}).get('ports', []) if p['cardId']]
    current_card = here[0]['cardId'] if here else None
    current_start = here[0]['port'] if here else 0

    size = scr['ports']
    by_id = {c['cardId']: c for c in cards}

    if card_id and card_id not in by_id:
        return None, _unit_gone(by_id.values())
    # A named destination on the wrong side of the platform wall is refused
    # before any fit is looked for - a free run on gear the screen cannot
    # drive is not an answer.
    if card_id and not platform_allows(by_id[card_id], scr['platform']):
        return None, _platform_refusal(scr['name'], scr['platform'],
                                       by_id[card_id])

    # An explicit destination is an instruction, not a hint: place it there or
    # say why not, rather than sliding it somewhere nearby that does fit.
    if start_port is not None:
        card = by_id.get(card_id or current_card or cards[0]['cardId'])
        if not platform_allows(card, scr['platform']):
            return None, _platform_refusal(scr['name'], scr['platform'], card)
        if not _fits(card, int(start_port), size, taken):
            return None, i18n.say('Ports {a}-{b} on {unit} are not all free.', a=start_port,
                                  b=int(start_port) + size - 1, unit=_card_title(card))
        _say(reasons, f'start port {int(start_port)} on {_card_title(card)} named')
        _say(reasons, f'whole run of {size} ports moved together')
        return _pin_block(state, layer_id, card['cardId'], int(start_port),
                          size), None

    # Search order: on this card, strictly forward from where it sits now
    # ("next free block"), then each following card, then round to the front.
    # The wrap matters - a screen sitting at the end of the last card would
    # otherwise have no move offered at all, which is the case most likely to
    # be in a clash.
    order = [c['cardId'] for c in cards]
    if card_id:
        search = [card_id]
    else:
        pivot = order.index(current_card) if current_card in order else 0
        search = order[pivot:] + order[:pivot]
        # The search only walks cards the screen's platform can drive, or
        # "next free block" would relocate a run onto gear it cannot use.
        # When that leaves nowhere at all, say the real reason rather than
        # "no run free".
        wrong = [cid for cid in search
                 if not platform_allows(by_id[cid], scr['platform'])]
        search = [cid for cid in search if cid not in wrong]
        if wrong:
            _say(reasons, f'{len(wrong)} of the {_show_unit_word(cards)}s skipped '
                          f'(another platform)')
        if not search:
            label = PLATFORM_LABELS.get(scr['platform'], scr['platform'])
            said = {'name': scr['name'], 'platform': label}
            return None, _by_unit(
                _show_unit_word(cards),
                i18n.say('{name} is programmed {platform}, and no card in this project matches it.', **said),
                i18n.say('{name} is programmed {platform}, and no processor in this project matches it.', **said),
                i18n.say('{name} is programmed {platform}, and no card or processor in this project matches '
                         'it.', **said))

    # A window narrows the scan to the box's span of card ports; outside it
    # the loop below simply never starts a block.
    lo = int(first_port) if first_port is not None else None
    hi = int(last_port) if last_port is not None else None
    # A window that is a MIRROR box's span (every socket in it copies a
    # primary) takes no run of its own: said, not searched.
    if card_id and lo is not None and hi is not None:
        refusal = mirror_box_refusal(by_id[card_id], range(lo, hi + 1),
                                     resolution['screens'])
        if refusal:
            return None, refusal

    for position, cid in enumerate(search):
        card = by_id[cid]
        lowest = current_start + 1 if (position == 0 and cid == current_card
                                       and not card_id) else 1
        if lo is not None:
            lowest = max(lowest, lo)
        top = max(card.get('sockets') or [0])
        highest = top - size + 1
        if hi is not None:
            highest = min(highest, hi - size + 1)
        for start in range(lowest, highest + 1):
            if _fits(card, start, size, taken):
                if position == 0 and cid == current_card and not card_id:
                    _say(reasons, f'searched forward from port {current_start} '
                                  f'on {_card_title(card)}')
                elif position:
                    _say(reasons, f'{position} {_show_unit_word(cards)}s before it '
                                  f'had no run of {size} free')
                if lo is not None or hi is not None:
                    _say(reasons, f'kept inside ports {lo or 1}-{hi or top} (the box)')
                _say(reasons, f'first free run of {size} starts at port {start} '
                              f'on {_card_title(card)}')
                _say(reasons, 'whole run moved together; this screen\'s own '
                              'pins replaced' if here else
                              f'whole run of {size} ports moved together')
                return _pin_block(state, layer_id, cid, start, size), None

    if lo is not None or hi is not None:
        word = _unit_word(by_id.get(card_id)) if card_id else _show_unit_word(cards)
        said = {'n': size, 'a': lo or 1, 'b': hi or i18n.say('end')}
        return None, _by_unit(
            word,
            i18n.say('No run of {n} consecutive free ports between ports {a}-{b} on that card. Free up a run, '
                     'or place the ports by hand.', **said),
            i18n.say('No run of {n} consecutive free ports between ports {a}-{b} on that processor. Free up a '
                     'run, or place the ports by hand.', **said),
            i18n.say('No run of {n} consecutive free ports between ports {a}-{b} on that {unit}. Free up a run, '
                     'or place the ports by hand.', unit=i18n.say(word), **said))
    return None, _by_unit(
        _show_unit_word(cards),
        i18n.say('No card has {n} consecutive free ports. Free up a run, or place the ports by hand.', n=size),
        i18n.say('No processor has {n} consecutive free ports. Free up a run, or place the ports by hand.',
                 n=size),
        i18n.say('No card or processor has {n} consecutive free ports. Free up a run, or place the ports by '
                 'hand.', n=size))


def mirror_box_refusal(card, numbers, screens, socket=None):
    """Why a run is refused onto these sockets of `card` because every one
    of them is a MIRROR socket (a box on a copy OPT set to Mirror, or the
    copy OPTs of a card in Copy mode - mirrorRoles), or None. A mirror box
    takes no run of its own: it carries the copy of the screen on the
    sockets it copies, and a screen becomes that copy by dragging the box
    onto it (owner, 2026-11-04: "breakout is the only way mirror works aka
    copy" - the tray's drop, app-mirror-screens.js _mirrorBoxDropPlan). So
    the refusal names the box, what it copies, and the gesture: drag it onto
    the screen that should copy the screen there, or put a screen on the
    copied box first. `socket` names one socket in place of the box."""
    roles = card.get('mirrorRoles') or {}
    numbers = [int(n) for n in numbers]
    if not numbers or not all(n in roles for n in numbers):
        return None
    box = roles[numbers[0]].get('boxTitle') or i18n.say('That box')
    primaries = sorted({int(roles[n]['port']) for n in numbers})
    titles = card.get('boxTitles') or {}
    boxes = []
    for n in primaries:
        title = titles.get(n)
        if title and title not in boxes:
            boxes.append(title)
    copied = (_and(boxes) if boxes else
              i18n.say('{unit} ports {a}-{b}', unit=_card_title(card), a=primaries[0], b=primaries[-1]))
    wanted = set(primaries)
    on = [s for s in screens or [] if not s.get('mirrorOf') and any(
        p.get('cardId') == card['cardId'] and p.get('port') in wanted
        and p.get('source') != 'mirror' for p in s.get('ports') or [])]
    lead = i18n.say('{box} copies {copied} for a mirror screen.', box=socket or box, copied=copied)
    if not on:
        return i18n.say_all([lead, i18n.say(
            'Put a screen on {copied} first, then drag {box} onto the screen that should copy it.',
            copied=copied, box=box)])
    return i18n.say_all([lead, i18n.say('Drag {box} onto the screen that should copy {name}.',
                                        box=box, name=on[0]['name'])])


def _pin_block(state, layer_id, card_id, start, size):
    clear_pin(state, layer_id)
    for index in range(size):
        set_pin(state, layer_id, index, card_id, start + index)
    return {'cardId': card_id, 'startPort': start, 'ports': size}


def place_overflow(processors, screens, state, layer_id, card_id,
                   first_port=None, last_port=None, last_index=None,
                   box_id=None, reasons=None):
    """Put a screen's unattached ports onto a card, in order.

    This is the fill a card or box drop runs - a screen with nothing on a
    card lands here whole - and it is one of the two paths by which a
    screen's ports end up on two cards (the other is place_port, one socket
    at a time), both of them somebody asking for it in as many words. A
    17-port wall on a 16-port card is a real thing someone builds. `.scr`
    stores the sending card per CABINET, so the format has no objection
    either; it is only the app that must not do it unasked.

    `first_port`/`last_port` bound the fill to one window of the card: a
    breakout box is a span of card ports, so "fill onto that box" is this
    fill with the box's span as the window. `box_id` keeps the fill to that
    box's own sockets inside it: a CVT4K-S on two 10-port OPTs carries 1-8
    and 11-18, and the unit's own 9 and 10 between are not the box's.

    `last_index` bounds the fill to the screen's ports up to that one
    (0-based, the port under the cursor): the dock's whole-unit drop lands
    the unplaced ports from the first up to the port it was dropped on, as
    many as the card has free (owner ruling, 2026-09-24 - the Power tab's
    "first unplaced to the cursor"). Ports already on a card are never
    counted and never moved; only the unplaced ones up to the bound are
    taken. With no bound every unplaced port is asked for.
    """
    layer_id = str(layer_id)
    by_id = {c['cardId']: c for c in cards_in(processors)}
    card = by_id.get(str(card_id))
    if card is None:
        return None, _unit_gone(by_id.values())

    resolution, taken = _foreign_claims(processors, screens, state, layer_id)
    current = next((s for s in resolution['screens']
                    if s['layerId'] == layer_id), None)
    if current is None:
        return None, i18n.say('That screen is not in this project.')
    # The tail of a run obeys the same wall its head does: overflow may
    # cross onto a second card, never onto a second product line.
    if not platform_allows(card, current.get('platform')):
        return None, _platform_refusal(current['name'],
                                       current['platform'], card)
    if first_port is not None and last_port is not None:
        refusal = mirror_box_refusal(
            card, range(int(first_port), int(last_port) + 1),
            resolution['screens'])
        if refusal:
            return None, refusal
    if not current['unplaced']:
        return None, i18n.say('Every port of {name} is already on a processor. Clear it first.',
                              name=current['name'])
    spare = [i for i in current['unplaced']
             if last_index is None or i <= int(last_index)]
    if not spare:
        # The cursor was on a port already placed, with nothing unplaced
        # before it: there is nothing up to there to land.
        return None, i18n.say('Port {n} of {name} is already on a processor.', n=int(last_index) + 1,
                              name=current['name'])
    # The screen's OWN placed ports are not free either. _foreign_claims
    # leaves the whole screen out (a block move vacates all of it), but a
    # fill only moves the tail, and dropping a half-placed screen on its
    # own card again must land that tail beside its head, never on top of
    # it.
    for port in current['ports']:
        if port['cardId']:
            taken.add((port['cardId'], port['port']))

    # The ports keep their own order and are packed from the card's lowest
    # free socket, so a run reads as a block on the card rather than being
    # scattered through its gaps. A socket spoken for by a redundancy role
    # is not free - the even half of a sequential card, every port of a
    # 1:1 backup unit - and since this fill is the one that lands whole
    # screens now, it makes the same skip the retired auto pass made.
    roles = card.get('backupRoles') or {}
    sockets = card.get('sockets') or []
    top = max(sockets) if sockets else 0
    lo = max(1, int(first_port)) if first_port is not None else 1
    hi = min(top, int(last_port)) if last_port is not None else top
    held = card.get('boxSockets') or {}
    mine = set(held[box_id]) if box_id in held else None
    free = [n for n in sockets
            if lo <= n <= hi and (mine is None or n in mine)
            and (card['cardId'], n) not in taken and n not in roles]
    if not free:
        if first_port is not None or last_port is not None:
            return None, i18n.say('No free ports between {a} and {b} on {unit}.', a=lo, b=hi,
                                  unit=_card_title(card))
        return None, i18n.say('{unit} has no free ports.', unit=_card_title(card))

    moved = []
    for index, port in zip(spare, free):
        set_pin(state, layer_id, index, card['cardId'], port)
        moved.append({'index': index, 'port': port})
    left = len(spare) - len(moved)
    if reasons is not None:
        if last_index is not None and len(spare) < len(current['unplaced']):
            _say(reasons, f'{len(spare)} unplaced ports up to port '
                          f'{int(last_index) + 1}, where it was dropped')
        else:
            _say(reasons, f'{len(spare)} unplaced ports')
        if first_port is not None or last_port is not None:
            _say(reasons, f'kept inside ports {lo}-{hi}'
                          + (" (that box's own sockets)" if mine is not None else ' (the box)'))
        window = [n for n in sockets if lo <= n <= hi and (mine is None or n in mine)]
        backup = [n for n in window if n in roles]
        busy = [n for n in window if (card['cardId'], n) in taken and n not in roles]
        if backup:
            _say(reasons, f'{len(backup)} ports held for backup skipped')
        if busy:
            _say(reasons, f'{len(busy)} ports already taken skipped')
        _say(reasons, f'packed from port {moved[0]["port"]} on {_card_title(card)}')
        if left:
            _say(reasons, f'split at capacity: {len(free)} free on {_card_title(card)}, '
                          f'{left} left not attached')
    note = None
    if left:
        note = i18n.sayn('{unit} took {taken} of {ports} ports. {n} still have nowhere to go.',
                         '{unit} took {taken} of {ports} ports. {n} still have nowhere to go.',
                         left, unit=_card_title(card), taken=len(moved), ports=len(spare))
    return {'cardId': card['cardId'], 'moved': moved, 'note': note}, None

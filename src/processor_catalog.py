"""The processor catalog, and the rules for turning one into numbered ports.

The catalog itself is static/data/processor_catalog.json so the browser can
fetch it the same way app-presets.js fetches the panel catalog - one file, one
set of numbers, no second copy to drift. This module is the server's reader and
the only implementation of the port / label rules; the panel round-trips
through /api/processors rather than re-deriving them in JavaScript, because two
implementations of "which name wins" is exactly the kind of thing that agrees
in testing and disagrees on site.

Three things here are deliberately awkward, and all three are the hardware:

* A CHASSIS HAS NO PORT COUNT. The card in the slot does. An H9 full of
  H_20xRJ45 and an H9 full of H_4xfiber are 100 ports and 160 ports, and
  nothing about the chassis says so. So the ceiling is summed from the cards,
  never read off the processor.
* A COUNT CAN BE UNKNOWN. A device whose sources never settled a count
  stays selectable and reports its ceiling as unknown. A guessed ceiling
  silently caps a wall. (The SQ200 was the first such device until the
  owner ruled its shape on 2026-09-28: two OUT slots, each taking a QD-S
  whose twelve outputs feed boxes - its ports are its boxes' sockets.)
* A COUNT CAN BE CONDITIONAL. H_4xfiber is 32 independent and 16 in
  copy/backup; MX40 Pro is 40 or 20 by optical mode. Those are modes on the
  device, chosen per instance, not separate devices. A redundant Brompton
  keeps every socket on the drawing and halves only what is USABLE - the
  vendor's own capacity tool says half, and the halving lands on roles
  (resolve_card's `usable`, the backup mapping), never on socket numbers.
"""
import copy
import functools
import json
import math
import os
import re

import i18n

# The nearest named device upstream supplies both halves of a port's label, so
# the default template names it and numbers within it: card "SR" -> SR-1, SR-2.
DEFAULT_PORT_LABEL_TEMPLATE = '{name}-#'

_catalog_cache = None


def _catalog_path():
    return os.path.join(os.path.dirname(__file__), 'static', 'data',
                        'processor_catalog.json')


def load_catalog(force=False):
    """Read the catalog once and hold it. It ships with the build and never
    changes at runtime, unlike the panel catalog which can be refreshed."""
    global _catalog_cache
    if _catalog_cache is None or force:
        with open(_catalog_path(), encoding='utf-8') as fh:
            _catalog_cache = json.load(fh)
    return _catalog_cache


def devices(kind=None):
    out = load_catalog().get('devices', [])
    if kind:
        out = [d for d in out if d.get('kind') == kind]
    return out


def get_device(device_id):
    for d in load_catalog().get('devices', []):
        if d.get('id') == device_id:
            return d
    return None


# ── Powering a breakout box (owner, 2026-11-18) ──
#
# A CVT or XD box's `power` block says its inlet, its thru (if any), the
# cables its one feed may take and what it draws: `watts` (the maker's
# max / rated figure), or `ampsAt` where the maker publishes amps only.
# The original XD publishes 0.4 A at 100 V and 0.2 A at 240 V; the owner
# ruled "use whatever the voltage works it out to be": amps on the straight
# line between the two points at the circuit's voltage, held to the end
# figure outside 100-240 V, and watts = volts x amps:
#   110 V 0.3857 A 42.4 W · 120 V 0.3714 A 44.6 W · 208 V 0.2457 A 51.1 W
#   230 V 0.2143 A 49.3 W · 240 V 0.2000 A 48.0 W
# A box with no figure adds nothing (None), and is named where a figure is
# missing. app-box-power.js boxPowerWattsAt is the page's twin of this.
# A thru is for daisy chaining boxes only (owner, 2026-11-20): `thruUnits`
# the boxes one chain is rated for, `thruAmps` what the box's own thru may
# carry on to the boxes after it, where the maker publishes it (the XD's
# 2 A; none for the XD-T).
def box_power_block(device):
    """The `power` block of a catalog box, or None."""
    block = (device or {}).get('power')
    if block is None and (device or {}).get('converterOf'):
        # a processor in fiber converter mode draws what the processor
        # does: its own entry's figure, where the catalog has one
        block = (converter_of(device) or {}).get('power')
    return block if isinstance(block, dict) else None


def box_power_watts(device, volts):
    """What box `device` draws on a circuit at `volts`, in watts, or None
    where the catalog has no figure for it."""
    block = box_power_block(device)
    if not block:
        return None
    watts = block.get('watts')
    if isinstance(watts, (int, float)) and watts > 0:
        return float(watts)
    points = block.get('ampsAt')
    try:
        v = float(volts)
    except (TypeError, ValueError):
        return None
    if not points or len(points) != 2 or not v > 0:
        return None
    (v1, a1), (v2, a2) = sorted((float(p[0]), float(p[1])) for p in points)
    at = min(max(v, v1), v2)
    amps = a1 + (a2 - a1) * (at - v1) / (v2 - v1)
    return v * amps


def is_chassis(device):
    """Whether a catalog device is a card chassis - a unit whose outputs are
    the cards in its slots - as opposed to a one-box unit whose face IS its
    outputs. Read off the catalog's `form` and nothing else: the ruling
    (2026-09-24) is "the H series and MX6000 and 2000 are the only card
    based processors. all others should only have 1 name slot", and the
    catalog is the one statement of which devices those are."""
    return (device or {}).get('form') == 'chassis'


def unit_is_chassis(proc):
    return is_chassis(get_device((proc or {}).get('deviceId')))


def is_card_based(device):
    """Whether what a device holds is CALLED a card on every sheet, label
    and message - the H series, the MX2000 and the MX6000 (ruling,
    2026-09-24: "the H series and MX6000 and 2000 are the only card based
    processors"). Every other processor is one unit with its own ports
    and is called a processor (2026-10-17). A chassis is card based unless
    every card it takes is a unit of its own (catalog `separateUnit`): the
    SQ200's OUT slots each hold a QD-S, its own 1U unit, never a card."""
    if not is_chassis(device):
        return False
    accepts = (device or {}).get('accepts') or []
    held = [d for d in devices('card') if d.get('family') in accepts]
    return not held or not all(d.get('separateUnit') for d in held)


def unit_word(proc_device, card_device=None):
    """What a message calls the unit a port sits on: 'card' on a card-based
    processor, the catalog's word for a card that is a unit of its own
    ('QD'), else 'processor'. The dock's unitWordFor, mirrored."""
    if is_card_based(proc_device):
        return 'card'
    word = ((card_device or {}).get('unitWord') or '').strip()
    return word or 'processor'


def is_box_fed(device):
    """Whether a catalog device has NO fixture ports of its own - every port
    it will ever drive comes out of a breakout box on one of its trunks.
    Read off the catalog's `requiresDistribution` and nothing else. On such
    a device a port outside a box does not exist: the ruling (2026-09-24)
    is "SX40's can't use ports outside of an XD box ... we need to remove
    that functionality" and "same goes for Helios", and the catalog is the
    one statement of which devices those are (the SX40 and the HELIOS
    Standard 8K / 4K carry the flag; the HELIOS Jr, 1G copper straight to
    tiles, does not and keeps its own ports).

    A CARD carries it the same way, and means the same: the QD-S, and since
    2026-10-04 every fiber-only sending card - the H_4xfiber, the
    H_4xfiber enhanced, the MX_4x10G and the MX_1x40G. The owner: "you
    cannot show it as having 32 or 40/80 with backup without having
    CVT's". Such a card's mode count is what boxes on every OPT reach; with
    none on, it has no port at all."""
    return bool((device or {}).get('requiresDistribution'))


def own_ports(device, mode_id=None):
    """How many ports a device's chosen mode has on its own face, where
    the mode's count is reached only with breakout boxes - the MX40 Pro in
    40-port mode: 20 RJ45s, and 21-40 only through boxes on OPT 3/4. None
    where every port of the mode is the device's own (every other device).
    Read off the catalog mode's `ownPorts` and nothing else."""
    mode = mode_entry(device, mode_id)
    n = (mode or {}).get('ownPorts')
    return n if isinstance(n, int) and n > 0 else None


def box_fed_device_ids():
    """The ids of every catalog processor that is_box_fed - the set the
    rule applies to, taken from the catalog so a test can name the rule
    without naming the models."""
    return sorted(d['id'] for d in devices('processor') if is_box_fed(d))


def card_is_unit_face(card, proc):
    """Whether this card IS its processor - the fixed card new_processor
    gives a one-box unit so the slot / card / box / port shape holds all the
    way down. Such a card has no name of its own: the unit has exactly one
    name slot, the processor's, and anything typed on the card is not read
    (adopt_fixed_card_names moves a legacy card name up on load). Decided
    by the catalog's form when the device is known; a card born fixed says
    the same thing when it is not."""
    device = get_device((proc or {}).get('deviceId'))
    if device:
        return not is_chassis(device)
    return bool((card or {}).get('fixed'))


def card_slot_title(card, proc):
    """What an unnamed card on a card-based processor is called: "Card 3"
    for the card in slot 3, counted by the slot it sits in, so the slots
    before it may be empty (owner, 2026-10-29: "we should show it as Card
    1, 2, 3 etc instead of H_16 which gets confusing"). '' on every other
    processor - an SX40, an S8, an SQ200's QD-S never say card - and for a
    card in no slot. Works on raw and resolved trees alike. The client's
    cardShortName, mirrored."""
    if not card or not is_card_based(get_device((proc or {}).get('deviceId'))):
        return ''
    for slot in (proc or {}).get('slots') or []:
        held = (slot or {}).get('card')
        if held is card or (held and held.get('id') == card.get('id')):
            try:
                return i18n.say('Card {n}', n=int(slot.get("index") or 0) + 1)
            except (TypeError, ValueError):
                return ''
    return ''


def card_display_name(card, proc):
    """The name a card goes by in a message or a tag: its own typed name on
    a chassis, the unit's name for a one-box's fixed card, else its unit
    title where the catalog words one (a QD-S is "QD 1" on OUT 1), else
    "Card N" on a card-based processor (card_slot_title), else the
    model."""
    if card_is_unit_face(card, proc):
        typed = ((proc or {}).get('name') or '').strip()
    else:
        typed = ((card or {}).get('name') or '').strip()
    return typed or card_unit_title(card, proc) \
        or card_slot_title(card, proc) \
        or (card or {}).get('deviceName') \
        or (get_device((card or {}).get('deviceId')) or {}).get('name') \
        or (card or {}).get('id') or ''


def slot_names(device):
    """What a chassis's own face calls its slots - ['OUT 1', 'OUT 2'] on
    an SQ200 - or [] where the catalog words none (the tray says "Slot 1")."""
    names = ((device or {}).get('slots') or {}).get('names')
    return [str(n) for n in names] if isinstance(names, list) else []


def card_unit_title(card, proc):
    """The name a card that is a unit of its own goes by - "QD 1" for the
    QD-S on OUT 1, "QD 2" on OUT 2 (owner, 2026-09-28) - read off the
    catalog's `unitWord` and the slot the card sits in, or '' where the
    catalog words none. Works on raw and resolved trees alike (both carry
    the slot's index beside its card)."""
    if card and card.get('unitTitle'):
        return card['unitTitle']
    word = ((get_device((card or {}).get('deviceId')) or {})
            .get('unitWord') or '').strip()
    if not word or not card:
        return ''
    for slot in (proc or {}).get('slots') or []:
        held = (slot or {}).get('card')
        if held is card or (held and held.get('id') == card.get('id')):
            try:
                return f'{word} {int(slot.get("index") or 0) + 1}'
            except (TypeError, ValueError):
                return ''
    return ''


def is_link_host(device):
    """Whether a CARD takes fiber links of its own - the QD-S's IN 1 / IN 2
    from the SQ200 (its catalog `linkPorts`). Every box does; a card does
    only where it is a separate unit cabled to its processor."""
    return bool((device or {}).get('kind') == 'card'
                and ((device or {}).get('linkPorts') or {}).get('primary'))


def cards_for(chassis_device):
    """Cards a chassis will accept, by family. This is a picker filter, not a
    capacity claim - it says an H card goes in an H chassis, and says nothing
    about how many ports that makes."""
    accepts = (chassis_device or {}).get('accepts') or []
    return [d for d in devices('card') if d.get('family') in accepts]


# ── Port counts ───────────────────────────────────────────────────────────

def mode_entry(device, mode_id=None):
    """The catalog mode a stored mode id names - by its id, or by one of
    the ids it replaced (`aliases`) - else None. `mode_id` None is the
    device's default mode.

    An alias is how a mode that was split or renamed keeps old files
    opening as they behaved: the H_4xfiber's combined "copy-backup" mode
    became NovaStar's separate Copy and Backup modes on 2026-10-30, and a
    card saved as copy-backup ran as Backup (OPT 3/4 backing up OPT 1/2), so
    "copy-backup" is an alias of "backup". The enhanced card's single
    "default" mode is an alias of its Backup mode the same way."""
    ports = (device or {}).get('ports') or {}
    modes = ports.get('modes') or []
    chosen_id = mode_id or ports.get('defaultMode')
    hit = next((m for m in modes if m.get('id') == chosen_id), None)
    if hit is None and chosen_id:
        hit = next((m for m in modes
                    if chosen_id in (m.get('aliases') or [])), None)
    return hit


# The catalog's own words for a mode, for the list of texts (the page's
# "Mode" list and a sentence's {mode}).
_MODE_LABELS = (i18n.say('Independent'), i18n.say('Copy'), i18n.say('Backup'), i18n.say('40-port mode'),
                i18n.say('20-port mode'), i18n.say('Copper only'), i18n.say('With a copper SFP'))


def canonical_mode(device, mode_id):
    """`mode_id` as the catalog's current id for it - an alias read as the
    mode it names - or the id unchanged where the catalog has no mode of
    that id or alias (nothing is guessed for an unknown mode)."""
    hit = mode_entry(device, mode_id) if mode_id else None
    return hit['id'] if hit else mode_id


def copy_trunks(device, mode_id=None):
    """What the copy trunks of one device's chosen mode carry, where the
    catalog's mode says: 'mirror' (the copies feed a mirror screen - the
    H_4xfiber and its enhanced card in Copy mode, a VX Pro or the VX1000
    in Copy, the MX30 and MX20, whose sheets say "copy channel" only),
    'backup' (they back up the primaries - both cards, the VX Pros and the
    VX1000 in Backup mode, the MCTRL660 Pro), 'per-box' (each box on one
    is set Mirror or Backup - the MX40 Pro in 20-port mode, owner 2026-10-30: "Either, you pick"; the
    NovaPro UHD and UHD Jr, the MCTRL R5 and MCTRL4K, whose own documents
    say both), else None. Every entry quotes its source in modesNote or
    copyTrunksNote. A copy trunk is a trunk past the mode's blocks of
    ports: OPT 3/4 of a 16-port H_4xfiber, OPT 5-8 of an enhanced one,
    OPT 3/4 of a 20-port MX40 Pro or a NovaPro UHD, OPT 2 of a VX1000 Pro.
    Read off the catalog mode's `copyTrunks` and nothing else, so no other
    product gains a mirror by resemblance."""
    kind = (mode_entry(device, mode_id) or {}).get('copyTrunks')
    return kind if kind in ('mirror', 'backup', 'per-box') else None


def plug_choice_ports(device):
    """How many of a device's own RJ45 ports its OPTs also carry, where the
    catalog documents that BOTH places get used and each port plugs in at
    one of them (`plugChoice`) - 20 on the MX40 Pro, 16 on the
    H_16xRJ45+2xfiber - else None. Only those two: the MX40 Pro manual
    states it ("You can use the optical port alongside the physical
    Ethernet port") and the owner has done it on the H card."""
    n = ((device or {}).get('plugChoice') or {}).get('ports')
    return n if isinstance(n, int) and not isinstance(n, bool) and n > 0 \
        else None


def ethernet_ports(card, device=None):
    """The ports of one card stored as plugged in at the card's (or the
    unit's) own RJ45 rather than at the breakout box on the OPT that
    carries them - card['ethernetPorts'], a sorted list of card-wide
    numbers. Absent is none: every covered port plugs in at its box, which
    is what the app always drew, so no saved show moves. Only numbers
    within the device's plugChoice count; on any other device it is
    empty."""
    if device is None:
        device = get_device((card or {}).get('deviceId')) or {}
    limit = plug_choice_ports(device)
    if not limit:
        return []
    out = set()
    for raw in (card or {}).get('ethernetPorts') or []:
        if isinstance(raw, bool):
            continue
        try:
            n = int(raw)
        except (TypeError, ValueError):
            continue
        if 1 <= n <= limit:
            out.add(n)
    return sorted(out)


def migrate_card_modes(project):
    """Rewrite every card mode stored under an alias to the mode it names
    (mode_entry) - an H_4xfiber saved as "copy-backup" becomes "backup", an
    enhanced H_4xfiber's "default" becomes "backup" - so a saved file opens
    behaving as it did and saves back in the current words. Runs where a
    whole project enters server state (the routes_project funnels), never
    on a read. Idempotent. Returns one record per card it touched."""
    moved = []
    for proc in (project or {}).get('processors') or []:
        for slot in (proc or {}).get('slots') or []:
            card = (slot or {}).get('card')
            if not card or not card.get('mode'):
                continue
            device = get_device(card.get('deviceId'))
            new = canonical_mode(device, card['mode'])
            if new and new != card['mode']:
                moved.append({'cardId': card.get('id'),
                              'from': card['mode'], 'to': new})
                card['mode'] = new
    return moved


def port_capacity(device_id, mode=None, redundancy=False):
    """Resolve one device's port ceiling.

    Returns {'count', 'known', 'mode', 'reason'}. `count` is None whenever the
    number is not knowable from the source table - either the table never found
    one or its sources disagree and it declined to adjudicate (the HELIOS
    Standard 4K was 2 or 3 until the owner settled it on the 2025 brochure's
    2 on 2026-12-19). Callers must carry the None through rather than
    substituting a zero or a sibling's number.
    """
    device = get_device(device_id)
    if not device:
        return {'count': None, 'known': False, 'mode': None,
                'reason': f'unknown device: {device_id}'}
    ports = device.get('ports') or {}
    chosen = mode_entry(device, mode)
    chosen_id = chosen['id'] if chosen else (mode or ports.get('defaultMode'))

    if ports.get('unknown'):
        return {'count': None, 'known': False, 'mode': chosen_id,
                'reason': ports.get('unknownReason', '')}
    if chosen is None:
        # A conflict device has no default mode on purpose: until someone says
        # which document they are working from, the ceiling is not settled.
        reason = ports.get('conflictReason', '') if ports.get('conflict') else ''
        return {'count': None, 'known': False, 'mode': None, 'reason': reason}

    count = chosen.get('count')
    if count is None:
        return {'count': None, 'known': False, 'mode': chosen_id,
                'reason': ports.get('unknownReason', '')}

    # Brompton's own capacity tool is `ports / (redundancy ? 2 : 1)`. A backup
    # port consumes a port number on both non-NovaStar vendors; it is never a
    # hidden extra one, so redundancy can only ever take capacity away.
    if redundancy and ((device.get('redundancy') or {}).get('halvesPorts')):
        count = count // 2
    return {'count': count, 'known': True, 'mode': chosen_id, 'reason': ''}


def counts_outputs(device):
    """Whether the catalog's port count for this device is its fiber
    OUTPUTS rather than ports it drives (`countsOutputs`). The HELIOS
    Standard 8K's 8 is eight fiber outs, each feeding an RS12 of 12 ports;
    the source table counts Megapixel at that tier and Brompton at the
    fixture-port tier, and does not reconcile them."""
    device = device or {}
    return bool(device.get('countsOutputs') and device.get('trunks')
                and device.get('portsPerTrunk'))


def drive_count(device, count):
    """The most ports a unit can drive, given its catalog count: the count
    itself, except on a device whose count is its outputs (counts_outputs),
    where it is every output times the ports each one carries - 8 x 12 = 96
    on a HELIOS 8K (owner, 2026-12-19: "Fix it"). None stays None."""
    if count is None or not counts_outputs(device):
        return count
    return device['trunks'] * device['portsPerTrunk']


def pixel_limit(device):
    """The most pixels a unit processes, where its maker publishes it
    (`pixelLimit` - a HELIOS 8K's 35M, HELIOS Quickstart Guide 2024-10-18
    p.15; a HELIOS 4K's 4096 x 2160 = 8,847,360, HELIOS brochure 2025
    p.11), else None. port_assignment refuses a placement past it."""
    n = (device or {}).get('pixelLimit')
    if isinstance(n, bool) or not isinstance(n, int) or n <= 0:
        return None
    return n


def port_limit(device_id, mode=None, redundancy=False):
    """port_capacity with its count read as the ports the unit drives
    (drive_count). Every check that asks "how many ports does this have"
    reads this one; port_capacity stays the catalog's own number, the one
    the source table and the block model are written in."""
    cap = port_capacity(device_id, mode, redundancy)
    cap['count'] = drive_count(get_device(device_id), cap['count'])
    return cap


# ── The processing canvas ─────────────────────────────────────────────────
#
# A Brompton processor maps its screens into ONE processing canvas, and
# everything it drives has to fit inside it (owner, 2026-10-07, on
# Brompton's own figures - each device's `canvas` in the catalog carries
# the page and the words). THE FIT IS DECIDED HERE AND NOWHERE ELSE on the
# server; app-port-assignment.js canvasFit is its twin for the client's edit
# guard, held to this one by tests/test_brompton_canvas.py.
#
# Three shapes, by what Brompton publishes:
#   * SX40 / S8 - a preset (4K DCI) OR a custom canvas: width rounded up
#     to even, within maxW x maxH and maxPixels. Ultra Low Latency takes
#     the presets away and lowers the height limit (`ull`).
#   * M2 / S4 / T1 - fixed canvases only (`presets`, no `custom`).
#   * SQ200 - up to maxW wide and maxH tall.

def canvas_spec(device):
    """The device's canvas record, or None where the catalog holds none
    (every processor this rule is not documented for)."""
    spec = (device or {}).get('canvas')
    return spec if isinstance(spec, dict) else None


def canvas_extent(value):
    """A span edge in whole pixels. Half tiles can leave a .5 edge; the
    canvas has to hold the whole pixel, so it rounds up (a hair of float
    noise never adds one)."""
    return int(math.ceil(float(value or 0) - 1e-6))


def canvas_fits(spec, width, height, ull=False):
    """Does a span of width x height px fit this canvas record?"""
    w, h = canvas_extent(width), canvas_extent(height)
    if w <= 0 or h <= 0:
        return True
    if not spec:
        return True
    ull_rule = spec.get('ull') if ull else None
    presets = spec.get('presets') or []
    if not (ull_rule and ull_rule.get('presets') is False):
        if any(w <= pw and h <= ph for pw, ph in presets):
            return True
    custom = spec.get('custom')
    if custom:
        cw = w + (w % 2) if custom.get('evenWidth') else w
        max_h = custom.get('maxH')
        if ull_rule and ull_rule.get('maxH') is not None:
            max_h = ull_rule['maxH']
        return (cw <= custom.get('maxW', 0) and h <= (max_h or 0)
                and cw * h <= custom.get('maxPixels', 0))
    if spec.get('maxW') is not None or spec.get('maxH') is not None:
        return w <= spec.get('maxW', 0) and h <= spec.get('maxH', 0)
    return False


def _or_list(names):
    """Names as "A", "A or B", "A, B or C", for a sentence to take."""
    names = [str(n) for n in names]
    if len(names) < 2:
        return ''.join(names)
    return i18n.say('{a} or {b}', a=', '.join(names[:-1]), b=names[-1])


def _canvas_owner(spec):
    """Whose canvas it is, as the catalog says it ("An SX40", "A T1"), the
    model a value of its own."""
    says = spec.get('says') or i18n.say('This processor')
    for article, words in (('An ', i18n.say('An {model}', model=says[3:])),
                           ('A ', i18n.say('A {model}', model=says[2:]))):
        if says.startswith(article):
            return words
    return says


def canvas_limit_text(spec, ull=False):
    """The canvas said in one sentence - "An SX40's canvas is 4096 × 2160,
    or up to 4094 wide and 4095 tall within 9,000,000 px." """
    says = _canvas_owner(spec)
    custom = spec.get('custom')
    ull_rule = spec.get('ull') if ull else None
    sizes = [f'{pw} × {ph}' for pw, ph in spec.get('presets') or []]
    if custom:
        if ull_rule:
            max_h = ull_rule.get('maxH', custom.get('maxH'))
            lead = {'An {model}': i18n.say('an {model}', **says.values),
                    'A {model}': i18n.say('a {model}', **says.values),
                    }.get(says.text) if isinstance(says, i18n.Said) and says.values else None
            return i18n.say("With low latency on, {unit}'s canvas is up to {width} wide and {height} tall "
                            "within {pixels} px.", unit=lead or says[0].lower() + says[1:],
                            width=custom['maxW'], height=max_h, pixels=f'{custom["maxPixels"]:,}')
        said = {'unit': says, 'width': custom['maxW'], 'height': custom['maxH'],
                'pixels': f'{custom["maxPixels"]:,}'}
        if sizes:
            return i18n.say("{unit}'s canvas is {size}, or up to {width} wide and {height} tall within "
                            "{pixels} px.", size=sizes[0], **said)
        return i18n.say("{unit}'s canvas is up to {width} wide and {height} tall within {pixels} px.", **said)
    if sizes:
        return i18n.say("{unit}'s canvas is {sizes}.", unit=says, sizes=_or_list(sizes))
    if spec.get('maxW') == spec.get('maxH'):
        return i18n.say("{unit}'s canvas is up to {width} px wide or tall.", unit=says,
                        width=f'{spec["maxW"]:,}')
    return i18n.say("{unit}'s canvas is up to {width} px wide and {height} px tall.", unit=says,
                    width=f'{spec["maxW"]:,}', height=f'{spec["maxH"]:,}')


def canvas_span_screens(screens):
    """The screens that make up a span, said: "A and B", or, where they sit
    on more than one canvas, "A (Canvas 2) and B (Canvas 1)" - the span is
    measured across canvases (one processor input takes them all), and the
    canvases are what make that surprising (owner, 2026-11-04). `screens`
    is [(name, canvas name or None), ...] in screen order. Returns (text,
    plural); ('its screens', True) where none are known."""
    pairs = [(str(n), c) for n, c in (screens or []) if n not in (None, '')]
    if not pairs:
        return i18n.say('its screens'), True
    canvases = {c for _n, c in pairs if c}
    named = [f'{n} ({c})' if len(canvases) > 1 and c else n for n, c in pairs]
    text = named[0] if len(named) == 1 else i18n.put('{names}', names=named)
    return text, len(named) > 1


def canvas_fit(device, width, height, ull=False, title=None, present=False,
               screens=None):
    """None where a span of width x height px fits the device's canvas, else
    the sentence that refuses it: "SX40 S1 can't take this: A and B would
    span 4352 × 2160 px. An SX40's canvas is ...". `screens` names the
    screens that make up the span (canvas_span_screens; "its screens" where
    none are given). `present` words it for a show already past the canvas
    ("A and B span"). `ull` is the processor's Ultra Low Latency (any
    screen it drives)."""
    spec = canvas_spec(device)
    if not spec or canvas_fits(spec, width, height, ull):
        return None
    who = title or (device or {}).get('name') or i18n.say('This processor')
    what, plural = canvas_span_screens(screens)
    text = "{unit} can't take this: {screens} would span {width} × {height} px."
    if present:
        text = ("{unit} can't take this: {screens} span {width} × {height} px." if plural else
                "{unit} can't take this: {screens} spans {width} × {height} px.")
    return i18n.say_all([i18n.say(text, unit=who, screens=what, width=canvas_extent(width),
                                  height=canvas_extent(height)), canvas_limit_text(spec, ull)])


# (what canvas_fit says, for the list)
_CANVAS_SAYS = (
    i18n.say("{unit} can't take this: {screens} would span {width} × {height} px."),
    i18n.say("{unit} can't take this: {screens} span {width} × {height} px."),
    i18n.say("{unit} can't take this: {screens} spans {width} × {height} px."))


def trunk_pair_marks(device):
    """The trunk letters that lead a fixed adjacent pair - ['A', 'C'] on a
    four-trunk device whose pairing is 'adjacent' - or [] where the device
    has no lettered trunk pairs (the S8 pairs PORTS; the SQ200's trunks are
    its QD-S cards', and its loops are one On/Off switch). Read off the
    catalog's pairing and trunk count only."""
    if ((device or {}).get('redundancy') or {}).get('pairing') != 'adjacent':
        return []
    trunks = (device or {}).get('trunks') or 0
    return [chr(ord('A') + i) for i in range(0, trunks - 1, 2)]


def proc_redundancy_pairs(proc, device=None):
    """The trunk pairs one unit runs as loops, by their leading letter -
    ['A'] for A to B alone, ['A', 'C'] for both - or None where the unit
    has no lettered pairs to choose from.

    Owner, 2026-09-25: "you can do A to B or C to D or A to B and C to D".
    Stored as `redundancyPairs` on the processor only where it is a subset:
    absent means every pair, so a file saved as plain `redundancy: true`
    reads as both, the way it always ran. Only meaningful with redundancy
    on; a stored letter that leads no pair is ignored."""
    if device is None:
        device = get_device((proc or {}).get('deviceId')) or {}
    marks = trunk_pair_marks(device)
    if not marks:
        return None
    stored = (proc or {}).get('redundancyPairs')
    if not isinstance(stored, list):
        return list(marks)
    picked = [m for m in marks if m in stored]
    return picked or list(marks)


def redundancy_pairing(device, redundancy_on, only=None):
    """The documented backup pairing of one device, or None where none is.

    Only Brompton documents one, and each rule arrived verbatim, per device.
    The first: "SX40s and SQ200, A back up to B, C back up to D automatically
    - that is the only way it works for Brompton." The second (2026-08-23)
    named one more: the S8 "does 1to2 and so on" - adjacent PORTS this time,
    because the S8 has no trunks to letter, its eight RJ45s pair directly.
    Fixed adjacent pairs either way, so the pairing is REPORTED as a fact,
    never offered as a choice; there is nothing here for a caller to edit and
    no storage for an alternative arrangement. The S4 and M2 stay out: the
    ruling named the S8 only, and the plausible extension is still an
    invented one.

    `pairs` letters the device's trunks where it has trunks to letter, and
    numbers its ports where it has no trunks but a settled port count (the
    S8). Where neither holds `pairs` is empty: lettering outputs nobody has
    counted would be a guessed ceiling wearing a different hat. The
    statement still states the rule. (The SQ200's loops are its QD-S
    cards', stated by across_pairing.)

    NovaStar carries no entry here - its redundancy is a DEFAULT pair of
    boxes, primary plus backup, built in add_cvt's caller and freely
    rearranged. Megapixel carries none either, deliberately: no pairing rule
    is documented for it, and a default invented in the safe-looking
    direction is still an invented one.
    """
    if not redundancy_on:
        return None
    if ((device or {}).get('redundancy') or {}).get('pairing') != 'adjacent':
        return None
    trunks = device.get('trunks') or 0
    if trunks:
        marks = [chr(ord('A') + i) for i in range(trunks)]
    else:
        count = port_capacity(device.get('id'))['count'] or 0
        marks = [str(n) for n in range(1, count + 1)]
    pairs_all = [{'primary': marks[i], 'backup': marks[i + 1]}
                 for i in range(0, len(marks) - 1, 2)]
    # A unit running only some of its loops (redundancyPairs - the SX40's
    # "A to B or C to D") states only those.
    pairs = [p for p in pairs_all
             if only is None or not trunks or p['primary'] in only]
    def said_pair(p):
        return i18n.say('{main} backs up to {backup}', main=p['primary'], backup=p['backup'])
    if pairs:
        text = functools.reduce(lambda a, b: i18n.chain(a, ', ', b), map(said_pair, pairs))
    else:
        text = i18n.say('adjacent outputs back each other (A to B, C to D)')
    statement = i18n.say('{pairs}, automatically. It is the only way this device pairs.', pairs=text)
    if trunks:
        # Lettered loops are each optional ("you can do A to B or C to D or
        # A to B and C to D"), so the sentence reads the state, not a rule:
        # "A backs up to B and C backs up to D.", "A backs up to B; C and D
        # are primaries."
        def both(items):
            return functools.reduce(lambda a, b: i18n.say('{a} and {b}', a=a, b=b), items) if items else ''
        said = both([said_pair(p) for p in pairs])
        alone = [m for p in pairs_all if p not in pairs
                 for m in (p['primary'], p['backup'])]
        statement = i18n.put('{pairs}.', pairs=said) if not alone else \
            i18n.say('{pairs}; {names} are primaries.', pairs=said, names=both(alone))
    return {
        'scheme': 'adjacent',
        'fixed': True,
        'pairs': pairs,
        'statement': statement,
    }


# The data-redundancy shapes a card can run. The first three per the user's
# design (verbatim): "by default do redundancy as 1 to 1 aka the way brompton
# does it and novastar when using a second sending card and then give the
# option for sequential where 1 is backed up by 2 on the same unit/sending
# card and also give the option for say 1 is backed up to whatever port you
# want." The fourth, 'halves', per the 2026-08-27 ruling: "say i have 1-8 on
# processor 1 and 9-16 as backups? i need to be able to set those to backup"
# - within one card, the back half of the ports carries the front half's
# returns (port N returned on port N + half). It is the one arrangement whose
# main and return genuinely wear DIFFERENT numbers, which is why it exists as
# a mode of its own rather than eight manual picks.
REDUNDANCY_MODES = ('1to1', 'sequential', 'halves', 'manual')


def card_redundancy_shape(card, proc, device=None):
    """The data-redundancy shape in force on one card, or None with it off.

    Returns {'mode', 'forced', 'level'}:

    * mode '1to1' - the default: this card is mirrored by a designated
      backup card/unit (card['backupCardId']), main port N returned on the
      backup's port N. The main keeps every port; the backup unit is what
      redundancy consumes.
    * mode 'sequential' - within the card: 1 backed by 2, 3 by 4. Odd ports
      are mains, even ports are their returns, so half the ports are usable.
    * mode 'halves' - within the card: the back half backs the front half,
      1 returned on 9 of 16. Same cost as sequential - half the ports are
      usable - but the pairs sit half a card apart instead of adjacent.
    * mode 'manual' - per port, sparse (card['backupPorts']): a main is
      backed only where somebody named a backup port, and by exactly the
      port they named. Nothing is derived for the rest - manual is explicit.

    `forced` is True where the VENDOR fixes the shape - Brompton's adjacent
    pairing - and there the stored mode is never consulted: a documented rule
    is a fact, not a default. `level` says what the fixed pairing pairs:
    'trunk' where the device has trunks (SX40 - A backs up to B, enforced in
    the trunk blocks), 'port' where it does not (S8 - 1 backed by 2, the
    same shape sequential mode chooses). A device whose sheet says
    redundancy is not supported at all (T1) gets no shape, ever.
    """
    if not (proc or {}).get('redundancy'):
        return None
    if device is None:
        device = get_device((card or {}).get('deviceId')) or {}
    red = device.get('redundancy') or {}
    if red.get('supported') is False:
        return None
    if red.get('pairing') == 'adjacent':
        # TWO QD-S ON ONE SQ200 LOOP ACROSS, letter for letter (owner,
        # 2026-09-28, provisional: "with dual 100G then Box 1 A loops to Box
        # 2 A") - the first fitted card is the near end, the second the far
        # one, and neither pairs inside itself.
        across = across_partner(card, proc)
        if across:
            return dict(across, mode='across', forced=True, level='card')
        shape = {'mode': 'sequential', 'forced': True,
                 'level': 'trunk' if device.get('trunks') else 'port'}
        if shape['level'] == 'trunk':
            # The loops this unit runs, as the 0-based trunk that leads
            # each - [0, 2] for A to B and C to D, [0] for A to B alone.
            shape['pairs'] = [ord(m) - ord('A')
                              for m in proc_redundancy_pairs(proc, device)
                              or []]
        return shape
    mode = (card or {}).get('redundancyMode') or '1to1'
    if mode not in REDUNDANCY_MODES:
        mode = '1to1'
    return {'mode': mode, 'forced': False, 'level': 'port'}


def across_partner(card, proc):
    """{'role': 'near' | 'far', 'partner': card id} where this card loops
    whole onto another card of the same unit, else None.

    Only a processor whose catalog entry says `acrossCards` (the SQ200)
    does, and only with two cards of this model fitted: QD 1 X loops to QD
    2 X for the same letter X. With one it pairs inside the card, A to B,
    the SX40's way (provisional, owner 2026-09-28: "at least until we can
    verify with a manual")."""
    pdev = get_device((proc or {}).get('deviceId')) or {}
    if not (pdev.get('redundancy') or {}).get('acrossCards') or not card:
        return None
    slots = sorted((proc or {}).get('slots') or [],
                   key=lambda s: (s or {}).get('index') or 0)
    fitted = [c for c in ((s or {}).get('card') for s in slots)
              if c and c.get('deviceId') == card.get('deviceId')]
    if len(fitted) < 2:
        return None
    near, far = fitted[0], fitted[1]
    if near.get('id') == card.get('id'):
        return {'role': 'near', 'partner': far.get('id')}
    if far.get('id') == card.get('id'):
        return {'role': 'far', 'partner': near.get('id')}
    return None


def mixed_redundancy_refusal(proc):
    """Why `proc` cannot hold the bar's MIXED level, or None where it can.

    The owner (2026-10-29): "sometimes on say H series i have 3 16 port
    cards. and i want card 1 and 2 to be primary and backup but then card 3
    i want port level backup." Mixed lets each card of ONE chassis pick its
    own kind - 1:1 onto a partner card, or a port shape of its own - so it
    is offered only where there is more than one slot to mix. A standalone
    unit is its one card, and a unit whose vendor fixes the pairing (an
    SQ200's loops, Brompton's adjacent pairs) has no kind to pick at all.
    """
    device = get_device((proc or {}).get('deviceId')) or {}
    name = device.get('name') or i18n.say('This processor')
    if not is_chassis(device) or len((proc or {}).get('slots') or []) < 2:
        return i18n.say('{name} is one unit. Mixed is for a chassis with more than one slot.', name=name)
    if ((device.get('redundancy') or {}).get('pairing')) == 'adjacent':
        return i18n.say('{name} pairs its outputs itself, so there is nothing to mix.', name=name)
    for slot in (proc or {}).get('slots') or []:
        card = (slot or {}).get('card')
        cdev = get_device((card or {}).get('deviceId')) or {}
        if ((cdev.get('redundancy') or {}).get('pairing')) == 'adjacent':
            return i18n.say('Slot {n}: {card} pairs its outputs itself - there is nothing to mix.',
                            n=(slot.get('index') or 0) + 1, card=cdev.get('name') or i18n.say('this card'))
    return None


def _paired(pairs):
    """A pairing's words: `short` for the card row's pill, `shortPairs` the
    pairs alone, for a column headed Backup already; with their parts for
    any page, since the binder prints them in a language of its own."""
    return i18n.with_parts({'short': i18n.say('Backup: {pairs}', pairs=pairs), 'shortPairs': pairs})


def across_pairing(proc, device, cards):
    """The SQ200's loop statement, from how many QD-S are fitted (`cards`,
    resolved, in slot order), or None with redundancy off or on a device
    that does not loop across. Provisional, and says so. `short` is the
    card row's pill ("Backup: QD 1 to QD 2")."""
    red = (device or {}).get('redundancy') or {}
    if not red.get('acrossCards') or not (proc or {}).get('redundancy'):
        return None
    fitted = [c for c in cards or [] if c.get('unitTitle')]
    note = i18n.say('Provisional until verified in a Brompton manual.')
    if len(fitted) >= 2:
        near, far = fitted[0]['unitTitle'], fitted[1]['unitTitle']
        letters = [chr(ord('A') + i)
                   for i in range(fitted[0].get('trunks') or 0)]
        last = letters[-1] if letters else 'A'
        return {
            'scheme': 'across', 'fixed': True, 'provisional': True,
            'pairs': [{'primary': f'{near} {m}', 'backup': f'{far} {m}'}
                      for m in letters],
            'statement': i18n.say_all([
                i18n.say('Each output of {near} is backed up by the same output of {far}: {near} A to '
                         '{far} A, through {near} {last} to {far} {last}.', near=near, far=far, last=last),
                note]),
            **_paired(i18n.say('{main} to {backup}', main=near, backup=far)),
        }
    if fitted:
        unit = fitted[0]['unitTitle']
        marks = [chr(ord('A') + i)
                 for i in range(fitted[0].get('trunks') or 0)]
        duos = [(marks[i], marks[i + 1]) for i in range(0, len(marks) - 1, 2)]
        tos = [i18n.say('{main} to {backup}', main=a, backup=b) for a, b in duos]
        said = functools.reduce(lambda a, b: i18n.chain(a, ', ', b), tos) if tos else ''
        return {
            'scheme': 'adjacent', 'fixed': True, 'provisional': True,
            'pairs': [{'primary': f'{unit} {a}', 'backup': f'{unit} {b}'}
                      for a, b in duos],
            'statement': i18n.say_all([
                i18n.say('{unit} backs up in pairs: {pairs}.', unit=unit, pairs=said), note]),
            **_paired(i18n.chain(tos[0], ' … ', tos[-1]) if len(tos) > 2 else said),
        }
    return {'scheme': 'adjacent', 'fixed': True, 'provisional': True,
            'pairs': [],
            'statement': i18n.say_all([i18n.say('Nothing is backed up until a QD-S is fitted.'), note]),
            **i18n.with_parts({'short': i18n.say('Redundancy on')})}


# ── Processors in fiber converter mode (owner, 2026-12-01) ──
#
# Some NovaStar processors have a "Fiber converter" working mode: the unit
# takes fiber from another processor's OPT outputs and gives out its own
# Gigabit Ethernet ports, as a CVT does. Each such processor is a catalog
# box of its own (kind 'cvt', `converterOf` the processor it is), so it
# goes on, pairs, takes fiber and prints exactly as a CVT does. Which
# sender it may sit behind, and which of its ports each input carries
# there, is `converterPorts`: sender id -> ["1-8", "9-16"], input 1 (its
# OPT 1) the first range and input 2 the second. Every pair and range is
# transcribed from NovaStar Products List 2025, Product Function Table
# V2.2, page 16, the "Long-distance 10G Optical Fiber Converter &
# Controller Combination Table", read off the whole page; its H_4xfiber
# sending card column is the plain card (8B/10B, 8 ports an OPT). The
# enhanced card has a column of its own on NovaStar Products List 2026
# V1.0, page 16 (64B/66B, 10 ports an OPT), and every other cell of that
# edition matches this one. A sender the table does not list is refused,
# never guessed. The same sheet states each
# sender's line code (`fiberLineCode`): 8B/10B carries 8 Gigabit ports a
# fiber, 64B/66B 10.
LINE_CODE_PORTS = {'8B/10B': 8, '64B/66B': 10}


def converter_of(cvt_device):
    """The catalog processor a fiber converter box is, else None."""
    of = (cvt_device or {}).get('converterOf')
    return get_device(of) if of else None


def _span(text):
    lo, _, hi = str(text).partition('-')
    return int(lo), int(hi or lo)


def converter_ranges(cvt_device, sender_id):
    """The converter's own port ranges behind sender `sender_id`, one
    (first, last) per input, [] where NovaStar lists the pair as not
    supported, None for a box that is no converter."""
    table = (cvt_device or {}).get('converterPorts')
    if not isinstance(table, dict):
        return None
    return [_span(s) for s in table.get(sender_id) or []]


def sheet_ranges(cvt_device, sender_id):
    """The box's own port ranges behind sender `sender_id`, one (first,
    last) per input, off the same combination table: a converter's
    converterPorts ([] where the pair is not supported), or a CVT4K's
    senderPorts (owner, 2026-12-02: "follow the sheet of course"). None
    where the table says nothing for this box behind this sender - the
    box then numbers by its own catalog entry (inputOutputs)."""
    spans = converter_ranges(cvt_device, sender_id)
    if spans is not None:
        return spans
    table = (cvt_device or {}).get('senderPorts')
    if isinstance(table, dict) and table.get(sender_id):
        return [_span(s) for s in table[sender_id]]
    return None


def converter_refusal(cvt_device, sender_device):
    """Why this converter may not sit behind this sender, or ''."""
    spans = converter_ranges(cvt_device, (sender_device or {}).get('id'))
    if spans is None or spans:
        return ''
    names = [(get_device(i) or {}).get('name', i)
             for i in (cvt_device.get('converterPorts') or {})
             if (get_device(i) or {}).get('trunks')]
    sender = (sender_device or {}).get('name')
    said = {'box': cvt_device.get('name'), 'models': _or_list(names)}
    if not sender:
        return i18n.say('{box} does not take fiber from this unit. It works behind the {models}.', **said)
    return i18n.say('{box} does not take fiber from a {unit}. It works behind the {models}.', unit=sender, **said)


def converter_view(cvt_device, sender_device):
    """`cvt_device` as it works behind `sender_device`: a box the
    combination table numbers (sheet_ranges: a converter, a CVT4K) gains
    `inputPorts` (how many ports each input carries) and `inputStarts`
    (the first of its own ports each input feeds), read off its ranges. A
    converter pair the table does not list carries none. Any other box,
    and a CVT4K behind a sender the table does not name, comes back as it
    is."""
    spans = sheet_ranges(cvt_device, (sender_device or {}).get('id'))
    if spans is None:
        return cvt_device
    full = trunks_in(cvt_device)
    if not spans:
        return dict(cvt_device, inputPorts=[0] * full,
                    inputStarts=[1] * full)
    return dict(cvt_device, inputPorts=[hi - lo + 1 for lo, hi in spans],
                inputStarts=[lo for lo, _hi in spans])


def line_code(device):
    """A sender's fiber line code ('8B/10B' or '64B/66B') where the
    catalog states one, else None."""
    code = (device or {}).get('fiberLineCode')
    return code if code in LINE_CODE_PORTS else None


def trunks_in(cvt_device):
    """How many OPT trunks a box takes IN. One unless the table says otherwise.

    This is the number that stops a box being counted by its nameplate. A
    CVT4K-S is 2 OPT in - its four LC connectors are TWO optical ports, because
    LC is duplex, and counting connectors would double every box on the list
    exactly the way counting them doubled the four-fiber cards.
    """
    return (cvt_device or {}).get('trunksIn') or 1


def single_input(cvt_device):
    """The one-input option a box's catalog entry documents - {ports} - or
    None. Only a box whose sheet says so gets it (today the CVT4K-S, by the
    owner's 2026-09-26 ruling: "each one only uses one optical port"); no
    other box is assumed to run short of its inputs."""
    opt = (cvt_device or {}).get('singleInput')
    if not isinstance(opt, dict) or trunks_in(cvt_device) <= 1:
        return None
    return opt


def box_inputs_allowed(cvt_device):
    """The input counts a box record may store: its full trunksIn, and 1
    where the catalog documents the one-input option."""
    full = trunks_in(cvt_device)
    return (1, full) if single_input(cvt_device) else (full,)


def default_inputs(cvt_device):
    """How many inputs a box runs on when its record says nothing: the
    catalog's `defaultInputs` where it documents one of the counts the box
    may store, else the nameplate (trunks_in). An RS12 runs on one fiber
    (10G) unless set to two (20G, HELIOS Release Notes v24.03.0 p.13), so
    a box saved before the setting reads 10G; a CVT4K-S on both OPTs."""
    n = (cvt_device or {}).get('defaultInputs')
    if isinstance(n, int) and not isinstance(n, bool) \
            and n in box_inputs_allowed(cvt_device):
        return n
    return trunks_in(cvt_device)


def store_box_inputs(cvt, cvt_device, inputs):
    """Write a box record's `inputs` switch: kept only where it differs
    from what the record reads with no switch (default_inputs), so a box
    set back to its default carries no key."""
    if inputs is None or inputs == default_inputs(cvt_device):
        cvt.pop('inputs', None)
    else:
        cvt['inputs'] = inputs


def box_input_labels(cvt_device):
    """{count: label} for a box whose catalog names its input settings
    (`inputLabels` - the RS12's "10G (one fiber)" / "20G (two fibers)"),
    else None."""
    labels = (cvt_device or {}).get('inputLabels')
    if not isinstance(labels, dict):
        return None
    out = {}
    for key, text in labels.items():
        try:
            out[int(key)] = str(text)
        except (TypeError, ValueError):
            continue
    return out or None


def box_input_word(cvt_device):
    """What a box's own face calls one input - 'OPT' off a CVT4K-S's
    'OPT1' or a CVT10's 'OPT 1' (its linkPorts, spaced as each maker's
    sheet spaces them) - else plain 'input' (an XD's 'X1' names a port,
    not a word to count by)."""
    names = ((cvt_device or {}).get('linkPorts') or {}).get('primary') or []
    hit = re.match(r'^(.*\S)\s+\d+$', str(names[0])) if names else None
    if not hit and names:
        hit = re.match(r'^([A-Za-z]{2,})\d+$', str(names[0]))
    return hit.group(1) if hit else 'input'


def box_inputs_refusal(cvt_device, value):
    """Why `value` is not an input count this box may store, or ''.
    1 or the nameplate's trunksIn where the catalog documents one input;
    the nameplate's count alone everywhere else."""
    allowed = box_inputs_allowed(cvt_device)
    if isinstance(value, bool) or not isinstance(value, int) \
            or value not in allowed:
        name = (cvt_device or {}).get('name') or i18n.say('This box')
        word = box_input_word(cvt_device)
        return i18n.say('{box} runs on {n} {inputs}.', box=name, n=_or_list(allowed), inputs=word)
    return ''


def box_trunks_in(cvt, cvt_device=None):
    """How many trunks a PLACED box takes: its record's `inputs` switch
    where the catalog allows one input, else the device's trunksIn. Absent
    means the full count, so no file saved before the switch changes.
    trunks_in stays the catalog's meaning - what the box takes by its
    nameplate."""
    if cvt_device is None:
        cvt_device = get_device((cvt or {}).get('deviceId')) or {}
    n = (cvt or {}).get('inputs')
    if isinstance(n, bool) or not isinstance(n, int) \
            or n not in box_inputs_allowed(cvt_device):
        # Absent (or nothing the box may store): what the box runs on by
        # default - the nameplate, or the catalog's defaultInputs (an
        # RS12's one fiber).
        return default_inputs(cvt_device)
    return n


def held_trunk(cvt):
    """The trunk a box record holds, 0-based, or None where it holds none.
    Stamped by hold_box_trunks (a box delete on a box-fed device), by a box
    put straight on a copy OPT (add_cvt's `trunk`) and by a box model
    change where the boxes after it could not simply close up in list order
    (model_swap._settle_trunks); honored by resolve_card's pre-pass, never
    typed, never settable over the box PUT."""
    t = (cvt or {}).get('trunk')
    if isinstance(t, bool) or not isinstance(t, int) or t < 0:
        return None
    return t


def hold_box_trunks(card, resolved_card):
    """Stamp every box on a card with the trunk it resolves to right now,
    so a delete beside it cannot slide it. Skips a box hanging past the
    trunks (it has no trunk to hold), but not a HELIOS's switch: it sits on
    the unit's outputs (onOutputs), and keeps its output when the switch
    before it goes. In place, idempotent."""
    where = {b.get('id'): b for b in (resolved_card or {}).get('cvts') or []}
    for cvt in (card or {}).get('cvts') or []:
        box = where.get(cvt.get('id'))
        if not box or (box.get('beyondTrunks') and not box.get('onOutputs')) \
                or not isinstance(box.get('trunkIndex'), int):
            continue
        cvt['trunk'] = box['trunkIndex']


def trunk_blocks(device, ceiling):
    """How many different blocks of ports a card's trunks carry, or 0 where
    they do not divide its ports up (resolve_card: trunk N carries block N
    mod this many, so the trunks from this one on are copies)."""
    per_trunk = (device or {}).get('portsPerTrunk')
    if not ceiling or not per_trunk or ceiling < per_trunk:
        return 0
    return (ceiling + per_trunk - 1) // per_trunk


def first_copy_trunk(card):
    """The first of a card's copy trunks in the mode it is in, 0-based, or
    None where every trunk carries ports of its own."""
    device = get_device((card or {}).get('deviceId')) or {}
    blocks = trunk_blocks(device, port_capacity(
        card.get('deviceId'), card.get('mode'))['count'])
    return blocks if 0 < blocks < (device.get('trunks') or 0) else None


def trunks_used(card):
    """Trunks already spoken for on one card. Trunks, not boxes - a CVT4K-S is
    two of them, so it fills a two-trunk card on its own."""
    return sum(box_trunks_in(cvt)
               for cvt in (card or {}).get('cvts') or [])


def default_backup_pair(card):
    """Whether one box added to this card should bring a backup box with it.

    The user's rule, and it names ONE vendor: "For NovaStar typically there
    would be a primary box and a backup box, but that doesn't mean that you
    have to do it that way." So on a NovaStar card whose current mode makes
    some trunks copies of others - an H_4xfiber in copy/backup, an MX40 Pro
    in 20-port mode - a new box defaults to a pair, primary plus backup, and
    stays a plain single box everywhere else. It is a DEFAULT and nothing
    more: the caller may decline it, and the backup deletes like any box.

    Nothing here reaches Brompton, whose pairing is fixed the opposite way
    (redundancy_pairing above), and nothing reaches Megapixel, for which no
    rule is documented at all - "I'm not sure about how megapixel works" is
    an instruction, not a gap to fill in.
    """
    device = get_device((card or {}).get('deviceId')) or {}
    if device.get('vendor') != 'NovaStar':
        return False
    if device.get('trunkDelivery') == 'copy':
        # The trunks copy the card's own copper: a box there is another place
        # to plug into ports the card already delivers, not a backup unit.
        # The NovaPro UHDs' OPT 3/4 are copy/hot backup channels a box there
        # may be set to (copyTrunks 'per-box'), and the VX Pros, VX1000,
        # MCTRL660 Pro, R5 and 4K back up the same way, but a box on a
        # primary OPT still comes alone: no ruling makes it bring a second
        # box.
        return False
    # IN COPY MODE THE COPY TRUNKS ARE NOT BACKUPS (NovaStar, 2026-10-30:
    # "OPT 3 copies the output on OPT 1") - they feed a mirror screen, so a
    # box there is a box of its own, added when somebody wants the mirror.
    # A per-box mode (the MX40 Pro's 20-port) still pairs; the add asks
    # whether the pair's second box is a Mirror or a Backup.
    if copy_trunks(device, card.get('mode')) == 'mirror':
        return False
    ceiling = port_capacity(card.get('deviceId'), card.get('mode'))['count']
    per_trunk = device.get('portsPerTrunk')
    trunks = device.get('trunks') or 0
    if not (ceiling and per_trunk and ceiling >= per_trunk):
        return False
    # Some trunks duplicate others exactly when there are more trunks than
    # blocks of ports - which is what "redundancy in play" means on the card.
    return ((ceiling + per_trunk - 1) // per_trunk) < trunks


def vendor_mismatch(card_device, box_device):
    """Whether these two are different vendors' metal, with both sheets
    saying so.

    The rule is one sentence and this is the one place it is written: a box
    only hangs off its own vendor's trunks, because - as _fills_the_card has
    always put it - "naming a Brompton box on a NovaStar card would be advice
    nobody can take". It reads the same whether the answer stops the picker
    OFFERING the box (app-processors.js's box picker) or stops can_add_cvt
    TAKING it.

    Both vendors must be stated. Where either sheet names none, nothing is
    refused on a vendor nobody wrote down - the same no-inference rule the
    trunk rates and the port ceilings live by.
    """
    card_vendor = (card_device or {}).get('vendor')
    box_vendor = (box_device or {}).get('vendor')
    return bool(card_vendor and box_vendor and card_vendor != box_vendor)


def can_add_cvt(card, device_id, inputs=None):
    """Whether one more box will physically go on this card - `inputs` the
    new box's input switch (box_trunks_in), None for its full trunksIn.

    A card has a fixed number of trunks and there is no way round it: a
    16xRJ45+2xfiber has two, so two CVT10s fill it and so does one CVT4K-S. A
    third box has nothing to plug into.

    This one is REFUSED rather than reported, which is the opposite of how the
    rest of this feature behaves, and the difference is worth stating. A wall
    that needs more ports than a card has is a real situation with a real
    answer - add a card - so the app shows it and lets someone decide. A box
    hung on a trunk that does not exist is not a situation at all; there is
    nothing to decide and nothing it could mean on site.
    """
    device = get_device((card or {}).get('deviceId')) or {}
    trunks = device.get('trunks') or 0
    name = device.get('name') or i18n.say('This card')
    if not trunks:
        return False, i18n.say('{name} has no optical trunks. Its ports come out on copper, so there is '
                               'nothing to hang a box off.', name=name)
    box = get_device(device_id)
    if not box or box.get('kind') != 'cvt':
        return False, f'Unknown device: {device_id}'
    # A RETIRED BOX ENTRY is kept only so an old file opens (the QD-S was a
    # box before 2026-09-28 and is the SQ200's card now); it never goes on.
    if box.get('legacy'):
        return False, i18n.say('The {box} is not a breakout box. It goes in an SQ200 OUT slot, and its '
                               'outputs take the boxes.', box=box.get('name', device_id))
    # A BOX ONLY HANGS OFF ITS OWN VENDOR'S TRUNKS - vendor_mismatch above,
    # the same rule _fills_the_card declines to advise by, now refusing the
    # add as well. Both vendors go in the reason: which side is the wrong one
    # is the whole question, and the answer might be "swap the card".
    if vendor_mismatch(device, box):
        return False, i18n.say('{box} is a {box_vendor} box and {name} is {vendor}, and a box only hangs '
                               'off its own vendor’s trunks.', box=box.get('name', device_id),
                               box_vendor=box.get('vendor'), name=name, vendor=device.get('vendor'))
    # THE TRUNK'S LINE RATE IS PART OF THE METAL, the same way the trunk
    # count is. The user's ruling, verbatim: "40g fiber ports only worjks
    # with cvt 8 f5 boxes" - a 40G OPT takes the CVT8-5G and nothing else,
    # and the CVT8-5G takes a 40G trunk and nothing else, so attachment is
    # rate-matched wherever BOTH rates are documented. Where either side's
    # sheet states no rate, nothing is refused on a rate nobody wrote down -
    # the same no-inference rule the port ceilings live by.
    card_rate = device.get('trunkRate')
    box_rate = box.get('trunkRate')
    if card_rate and box_rate and card_rate != box_rate:
        return False, i18n.say('{box} hangs off a {box_rate} trunk and the trunks on {name} are {rate}. '
                               'The rates must match.', box=box.get('name', device_id),
                               box_rate=box_rate, name=name, rate=card_rate)
    # A PROCESSOR IN FIBER CONVERTER MODE goes only behind the senders
    # NovaStar's combination table lists it for (converter_ranges).
    why = converter_refusal(box, device)
    if why:
        return False, why
    need = box_trunks_in({'inputs': inputs}, box)
    free = trunks - trunks_used(card)
    if need > free:
        if free <= 0:
            return False, (
                i18n.say('Both trunks on {name} are used. Remove a box before adding another.', name=name)
                if trunks == 2 else
                i18n.sayn('All {n} trunks on {name} are used. Remove a box before adding another.',
                          'All {n} trunks on {name} are used. Remove a box before adding another.',
                          trunks, name=name))
        return False, i18n.sayn('{box} takes {n} trunks and {name} has {free} left.',
                                '{box} takes {n} trunks and {name} has {free} left.', need,
                                box=box.get('name', device_id), name=name, free=free)
    return True, ''


def _fills_the_card(card_device, ceiling):
    """Which boxes would reach this card's ceiling if it were filled with them.

    Derived, never listed: the answer moves with the card's ports-per-trunk, so
    a hand-written list would be right for the H_4xfiber and wrong for the
    enhanced one. Same vendor only - naming a Brompton box on a NovaStar card
    would be advice nobody can take - and that rule is vendor_mismatch, shared
    with can_add_cvt so the list advises by exactly what the server takes.
    """
    trunks = card_device.get('trunks') or 0
    if not trunks or not ceiling:
        return []
    # Only the primary OPTs carry ports of their own: an enhanced
    # H_4xfiber's OPT 5-8 copy OPT 1-4, so a box is judged on four.
    per = card_device.get('portsPerTrunk')
    if per and ceiling >= per:
        trunks = min(trunks, (ceiling + per - 1) // per)
    out = []
    for box in devices('cvt'):
        if vendor_mismatch(card_device, box) or box.get('legacy'):
            continue
        # The advice names breakout boxes; a processor in fiber converter
        # mode is still picked from the + Box list where it is supported.
        if box.get('converterOf'):
            continue
        # Never name a box the rate rule refuses: a CVT8-5G's 8-out would
        # arithmetically fill a plain H_4xfiber, and it does not go there.
        rate, box_rate = card_device.get('trunkRate'), box.get('trunkRate')
        if rate and box_rate and rate != box_rate:
            continue
        takes = default_inputs(box)
        each = _cvt_port_count(box, card_device, takes)
        if not each or takes > trunks:
            continue
        if (trunks // takes) * each >= ceiling:
            out.append(box.get('name', box['id']))
    return out


def _cvt_port_count(cvt_device, card_device, takes=None):
    """How many ports actually land on one breakout box:

        min(box ports, trunks in x the card's ports per trunk)

    `takes` is the trunks the placed box really takes (box_trunks_in), None
    for its nameplate. A box on fewer inputs than its nameplate carries
    only its documented one-input share (single_input - a CVT4K-S on one
    OPT is 8 of its 16), and never more than that one trunk carries.

    A box fans out whatever its trunks carry, so the box's own port count is a
    maximum and not a promise. Both halves of the minimum are load-bearing and
    each is documented by a case the other gets wrong:

    * a CVT10 gives 10 on a 64B/66B trunk and 8 on an 8B/10B one, and only the
      first 10 of an XD-S's 12 work behind an SX40 - the box is bigger than
      what one trunk carries;
    * a CVT4K-S is 16 out on 2 OPT in, so behind an H_4xfiber at 8 per trunk it
      delivers all 16 - capping it at one trunk's worth would report half a
      box, which is the same error pointing the other way.
    """
    own = port_capacity(cvt_device.get('id'))
    count = own['count']
    if count is None:
        return None
    full = trunks_in(cvt_device)
    if takes is None:
        takes = full
    per_trunk = (card_device or {}).get('portsPerTrunk')
    single = single_input(cvt_device) if takes < full else None
    # the table's ranges (converter_view) say what each input carries,
    # and replace the one-input share where they are known
    inputs = cvt_device.get('inputPorts')
    if single:
        if single.get('ports') and not isinstance(inputs, list):
            count = min(count, single['ports'])
        if per_trunk:
            count = min(count, takes * per_trunk)
    if cvt_device.get('capAtTrunk'):
        if per_trunk:
            count = min(count, takes * per_trunk)
    # A converter or CVT4K carries what its table range says each input
    # carries behind this sender (converter_view), and never more.
    if isinstance(inputs, list):
        count = min(count, sum(inputs[:takes]))
    return count


# ── The project model ─────────────────────────────────────────────────────

def box_input_numbers(cvt_device, index, takes, block_count, per_trunk,
                      ceiling, mirrored=False):
    """The card ports a box on `takes` OPTs from `index` delivers, socket
    by socket: each input fans out the first ports of ITS OPT, as many as
    the box gives an input (single_input's documented share - the
    CVT4K-S's 8 - else its nameplate over its inputs).

    Owner, 2026-11-02: "If you use a CVT 10 with a 16 port card or
    processor, you only get eight ports" and "Much the same if you use a
    CVT 4K with a VX1000, which does 10 ports, you can only use eight of
    them". So a CVT4K-S on two 10-port OPTs gives 1-8 and 11-18, never
    1-16: OPT 1's ports 9-10 do not reach it. On 8-port OPTs (an
    H_4xfiber, a NovaPro UHD) that is 1-8 and 9-16, as it always read.
    Those are CARD ports. The box's own outputs are locked to its inputs
    (owner, 2026-11-03: "the cvt 1-8 is locked to opt 1 always" -
    input_outputs): input 2 starts at output 9 even where input 1's OPT
    fills only 1-4 (a VX400 Pro) or 1-6 (a VX600 Pro, an MX20).

    A box STRADDLING a mode's main OPTs and its copy OPTs (a CVT4K-S on
    OPT 1-2 of a VX1000, whose OPT 2 copies OPT 1) takes its ports from the
    inputs on its first one's side only; each input across the split
    carries a copy of the ports its OPT copies (owner, 2026-11-02: input 2
    "carries the BACKUP of those same ports on outputs 9-16", or a mirror
    where the mode or the box says Mirror). Returned apart, as
    (ports, across): `across` the copied ports, on the sockets after
    `ports`. `mirrored`: the box feeds a mirror screen, numbered past the
    mode's count as resolve_card does; `across_mirrored` the same for the
    inputs across the split.

    WHICH OUTPUTS each input feeds is box_input_layout's: on a box whose
    outputs are locked to its inputs (input_outputs - the CVT4K-S) an
    input on an OPT carrying fewer ports leaves the rest of its outputs
    empty, and the next input still starts where its outputs start."""
    return _box_input_numbers(cvt_device, index, takes, block_count,
                              per_trunk, ceiling, mirrored)[0]


def box_input_split(cvt_device, index, takes, block_count, per_trunk,
                    ceiling, mirrored=False, across_mirrored=False):
    """box_input_numbers' ports and the ports its inputs across the main /
    copy split carry copies of, (ports, across)."""
    return _box_input_numbers(cvt_device, index, takes, block_count,
                              per_trunk, ceiling, mirrored,
                              across_mirrored)[:2]


def box_input_layout(cvt_device, index, takes, block_count, per_trunk,
                     ceiling, mirrored=False, across_mirrored=False):
    """box_input_split's (ports, across) and, beside each, where it sits on
    the box: (input, place) - the box's input it comes in on (0 first) and
    its place among that input's outputs (0 first). input_sockets turns
    those into the numbers on the box's face."""
    return _box_input_numbers(cvt_device, index, takes, block_count,
                              per_trunk, ceiling, mirrored, across_mirrored)


def input_outputs(cvt_device):
    """How many of a box's outputs are LOCKED to each of its inputs, or
    None where its outputs simply follow on from one input to the next.

    Behind a sender NovaStar's combination table names, the table's row
    numbers the box instead (senderPorts, sheet_ranges; owner,
    2026-12-02: "follow the sheet of course"): behind a 64B/66B VX or an
    MX30 / MX40 Pro the first input gives up to 10 and the second starts
    at 11. This lock is what is left for a sender the table does not
    name.

    Owner, 2026-11-03: "the cvt 1-8 is locked to opt 1 always" - a
    CVT4K-S's outputs 1-8 belong to input 1 and input 2 always starts at
    output 9, whatever feeds it. So on 4-port OPTs (a VX400 Pro) the main
    OPT is outputs 1-4 and the copy or backup OPT 9-12, 5-8 empty; on
    6-port OPTs (a VX600 Pro, an MCTRL660 Pro, an MX20) 1-6 and 9-14; on
    8- or 10-port OPTs 1-8 and 9-16 as it always read. A rule of that box
    alone: only a catalog entry stating it (inputOutputs) has it."""
    n = (cvt_device or {}).get('inputOutputs')
    if isinstance(n, bool) or not isinstance(n, int) or n <= 0:
        return None
    return n


def input_sockets(cvt_device, places, start=1):
    """The box's own output numbers for ports at `places` ((input, place)
    pairs, box_input_layout): locked to their input where the box says so
    (input_outputs), else one after another from `start`."""
    starts = (cvt_device or {}).get('inputStarts')
    if isinstance(starts, list) and starts:
        # a converter's ranges, input by input, off NovaStar's table
        return [starts[min(k, len(starts) - 1)] + j for k, j in places]
    lock = input_outputs(cvt_device)
    if lock:
        return [k * lock + j + 1 for k, j in places]
    return list(range(start, start + len(places)))


def _box_input_numbers(cvt_device, index, takes, block_count, per_trunk,
                       ceiling, mirrored=False, across_mirrored=False):
    full = trunks_in(cvt_device) or 1
    single = single_input(cvt_device) or {}
    count = port_capacity(cvt_device.get('id'))['count'] or 0
    per_input = single.get('ports') or (count // full)
    # a converter: each input's own range behind this sender
    each = cvt_device.get('inputPorts')
    copy_side = index >= block_count
    out, across = [], []
    out_at, across_at = [], []
    for t in range(index, index + takes):
        mine = (t >= block_count) == copy_side
        block = t % block_count
        lo = block * per_trunk + 1
        hi = (block + 1) * per_trunk
        if ceiling:
            hi = min(hi, ceiling)
        shifted = mirrored if mine else across_mirrored
        offset = ceiling * (t // block_count) if shifted and ceiling else 0
        cap = (each[t - index] if isinstance(each, list)
               and t - index < len(each) else per_input)
        n = max(0, min(cap, hi - lo + 1))
        (out if mine else across).extend(range(lo + offset, lo + offset + n))
        (out_at if mine else across_at).extend(
            (t - index, j) for j in range(n))
    return out, across, out_at, across_at


def new_processor(device_id, seq, name=''):
    """Build a processor node. A chassis gets one empty slot per documented
    output card; an all-in-one gets a single fixed slot holding itself, so the
    slot / card / breakout box / port shape is the same all the way down and the label
    rules do not need a second code path for it."""
    device = get_device(device_id)
    if not device:
        return None
    proc = {
        'id': f'proc{seq}',
        'deviceId': device_id,
        'name': name or '',
        'mode': (device.get('ports') or {}).get('defaultMode'),
        'redundancy': False,
        # Made by a build with the backup-processor option: a card paired
        # 1:1 onto another unit's card here is a per-card pairing somebody
        # chose, never the retired "Whole unit" (migrate_backup_processors).
        'pairingsPerCard': True,
        'slots': [],
    }
    if device.get('form') == 'chassis':
        for i in range((device.get('slots') or {}).get('count') or 0):
            proc['slots'].append({'index': i, 'card': None})
    else:
        proc['mode'] = None  # the fixed card carries the mode instead
        card = new_card(device_id, f'{seq}f', fixed=True)
        # A device with no fixture ports of its own arrives WITH its boxes
        # where the catalog names a default one. The SX40 is the case, by
        # ruling (2026-08-25): "The sx40 by default has to use 10 port
        # breakout boxes" - so a fresh SX40 is four XDs, ports 1-10 to
        # 31-40, the way one leaves the shop. A default and nothing more:
        # each box deletes like any box, and another documented box type
        # can take its trunk (though behind an SX40 every documented box
        # still delivers 10 - the trunk cap sees to that).
        default_box = device.get('defaultCvt')
        if device.get('requiresDistribution') and default_box:
            for i in range(device.get('trunks') or 0):
                box = new_cvt(default_box, f'{seq}f{i}')
                if box:
                    card['cvts'].append(box)
        proc['slots'].append({'index': 0, 'card': card})
    return proc


def new_card(device_id, seq, name='', fixed=False):
    # No portLabelTemplate at birth. The default is what an ABSENT template
    # means (render_port_label falls back to it), so stamping it here wrote
    # the app's own fallback into every saved file as if somebody had typed
    # it - and the panel then drew it as a value nobody could tell from a
    # choice, or clear back out. Same rule as a port name: unset is the
    # normal state, and it stores nothing.
    device = get_device(device_id)
    if not device:
        return None
    return {
        'id': f'card{seq}',
        'deviceId': device_id,
        'name': name or '',
        'mode': (device.get('ports') or {}).get('defaultMode'),
        'fixed': bool(fixed),
        'cvts': [],
    }


def new_cvt(device_id, seq, name=''):
    # Same birth rule as new_card: the default template is a fallback, not a
    # value, and it is not stored.
    device = get_device(device_id)
    if not device:
        return None
    return {
        'id': f'cvt{seq}',
        'deviceId': device_id,
        'name': name or '',
        'mode': (device.get('ports') or {}).get('defaultMode'),
    }


def sync_next_processor_seq(project):
    """Rebase ``project['next_processor_seq']`` so no tree id is ever reused.

    The processor counterpart to app.py's sync_next_group_seq, for the same
    reason: the counter lives ON the project, but the mutating routes answer
    with only the resolved tree, so the client's copy - the one undo/redo
    PUTs back through the restore funnel - can carry a stale counter or none
    at all. Without this, add proc1 and proc2, undo once, add again: _next_seq
    falls back to 1 and mints a second ``proc1``, and every edit after that
    lands on whichever of the two _find_processor meets first.

    Seeds above the highest run already minted anywhere in the tree - proc,
    card and cvt ids all draw from the one counter (so do the show's snake,
    fiber cable and fiber signal ids, snk, fib and sig), and the heal's boxes
    carry it inside a ``cvt<N>f<i>`` id. Never lowers a counter that is
    ahead, so restoring the same project twice does not change it. A project
    with no processors and no counter is left byte-for-byte untouched - the
    same read-must-not-stamp rule the processor routes hold themselves to.
    """
    if not isinstance(project, dict):
        return 1
    processors = project.get('processors') or []
    snakes = project.get('snakes') or []
    fibers = project.get('fiberCables') or []
    signals = show_fiber_signals(project)
    if not processors and not snakes and not fibers and not signals \
            and 'next_processor_seq' not in project:
        return 1
    max_n = 0

    def _note(raw_id):
        nonlocal max_n
        m = re.match(r'^(?:proc|card|cvt|snk|fib|sig)(\d+)',
                     raw_id if isinstance(raw_id, str) else '')
        if m:
            n = int(m.group(1))
            if n > max_n:
                max_n = n

    for proc in processors:
        _note((proc or {}).get('id'))
        for slot in (proc or {}).get('slots') or []:
            card = (slot or {}).get('card')
            if card:
                _note(card.get('id'))
                for snake in card.get('snakes') or []:
                    _note((snake or {}).get('id'))
                for cvt in card.get('cvts') or []:
                    _note((cvt or {}).get('id'))
                    for snake in (cvt or {}).get('snakes') or []:
                        _note((snake or {}).get('id'))
    # The show's own snakes draw from the same counter (they hold sockets
    # from several devices now, so they cannot live on any one of them).
    for snake in snakes:
        _note((snake or {}).get('id'))
    # ...and so do the show's fiber cables (``fib<N>`` - a TAC is shared by
    # several boxes, so it lives on the show beside the snakes).
    for cable in fibers:
        _note((cable or {}).get('id'))
    # ...and the show's fiber signals (``sig<N>``).
    for signal in signals:
        _note((signal or {}).get('id') if isinstance(signal, dict) else None)
    try:
        stored = int(project.get('next_processor_seq'))
    except (TypeError, ValueError):
        stored = 0
    project['next_processor_seq'] = max(stored, max_n + 1)
    return project['next_processor_seq']


# ── Data cables: snakes and port home runs ────────────────────────────────
#
# "we need to have the same option for data homeruns. we can combine ports
# into a snake as well as adding lengths to each if not snakes." (user,
# 2026-09-06). The shape mirrors power's distro → multi (one home run) →
# circuit cable: a card or box → a SNAKE (one name, one home run, N ports)
# → a port's own cable. Both stores live on the HARDWARE record - the
# processor card for the ports it carries on its own face, the breakout
# box (``cvt``) for the ports it delivers - because a home run belongs to
# the socket, not to the screen plugged into it. What happens to it when a
# port lets go of its socket depends on why:
#
# - MOVED or renumbered: the snake stays. The port cable is the run from the
#   socket to the screen, so that one goes (owner, 2026-10-17: "same goes
#   for data tab" - forget_port_cables).
# - CLEARED on the Data tab, its screen deleted, or the hardware it is on
#   removed: the port cable goes, and so does the snake once none of its
#   ports carries a screen or a return any more (owner, 2026-12-23: "snake
#   goes away when clear screen or ports or delete screen or hardware" -
#   forget_cleared_snakes). While one of them is in use the snake stays
#   whole, with its name and length. Hardware CONVERTED to another model is
#   not removed: its snakes stay, in use or not.
#
#   node['portCables'] = {str(socket): {ft?, connector?}}
#
# A box backing up its OWN outputs (a CVT4K-S straddling a VX1000's OPT 1
# and its copy, ports 1-8 out on 1-8 and their backup on 9-16) carries
# each port twice: the backup output is a cable of its own, with its own
# length - "of course it will have its own extension" (owner, 2026-11-03).
# Both ends share the card-wide number, so the backup output's cable is
# keyed 'r<socket>' ('r1' is the backup of port 1) in the same store
# (port_cable_socket reads either key).
#
# A SNAKE is no longer one of those stores. "Any sockets, any device"
# (user, 2026-09-09): one snake carries A-1..A-4 and B-1..B-4 together, so
# it belongs to the SHOW and names its members (project['snakes'] - see the
# show-snake section below). A device PUT may still carry ``snakes`` - old
# clients, old undo snapshots - and that door is honored by folding the
# list straight into the show (apply_cable_store stores it, the route
# migrates it, and the per-device key never survives the request).
#
# Sockets are the CARD-WIDE port numbers (port['number']) - the same key the
# assignment, the chips and the port-name stores run on - so a box that
# delivers the card's 1-8 again stores against 1-8 like the box before it,
# each in its own record. A port is in at most one snake. A port in a snake
# rides the snake's home run; its own ``portCables`` entry, where it has
# one, is the EXTENSION from the snake's fan-out to that panel - "when i
# use a snake i need to be able to add a secondary cable length incase i
# need an extension" (2026-09-07) - the same shape as power's per-circuit
# cable under a multi. ``connector`` null means "follows the port" - the
# connector the catalog documents for the device the port comes out of
# (data_port_connector): "etherCON" where that device's outputs are
# etherCON, "Cat6" where they are plain RJ45 or nobody documented them
# (owner, 2026-10-21: one word for a data home run on every surface). A
# box answers for itself alone - it never borrows its card's or its
# processor's connector. A snake's way count is whatever was put in it -
# no 4/6/12-way shapes are assumed.
#
# Fiber is NOT a port's or a snake's connector: "panels dont take fiber.
# what would take fiber is processor to breakout box" (2026-09-07). The
# fiber trunk is the breakout box's - its links onto the show's fiber
# cables (the fiber-cable section below) - and the list here is copper
# only. A file saved with a 'fiber' pick on a port or
# a snake reads as "follows the port" (resolved_port_cables,
# resolved_show_snakes).

DATA_CABLE_CONNECTORS = (
    {'id': 'cat', 'name': 'Cat6'},
    {'id': 'ethercon', 'name': 'etherCON'},
)

# The cable a port takes where its device documents nothing: plain Cat6.
DEFAULT_DATA_CABLE_CONNECTOR = 'cat'

# The catalog's connector words, mapped to the cable connector they imply.
# A device states its outputs with ``connector`` in processor_catalog.json:
# 'ethercon' for etherCON outputs, 'rj45' for plain RJ45. Anything else
# (a fiber card's 'fiber', or no key at all) maps to nothing here and the
# port reads the default, Cat6.
_PORT_KIND_CONNECTOR = {'rj45': 'cat', 'ethercon': 'ethercon'}

SNAKE_NAME_PREFIX = 'SNAKE '


def data_cable_connectors():
    return [dict(c) for c in DATA_CABLE_CONNECTORS]


def data_cable_connector_ids():
    return [c['id'] for c in DATA_CABLE_CONNECTORS]


def data_port_connector(cvt_device, card_device, proc_device, box=False):
    """The cable connector a port FOLLOWS, from the catalog alone.

    A port a breakout box delivers (``box`` true) follows the BOX alone:
    a CVT4K-S under an RJ45 card does not take the card's plug, so a box
    that documents nothing reads the default. A port on the card's own
    face follows the card, else the processor. Where nothing documented
    answers, the default - Cat6 (owner, 2026-10-21: "Cat6" when it's
    plain RJ45 or unknown).
    """
    chain = (cvt_device,) if box else (card_device, proc_device)
    for device in chain:
        kind = (device or {}).get('connector')
        if kind in _PORT_KIND_CONNECTOR:
            return _PORT_KIND_CONNECTOR[kind]
    return DEFAULT_DATA_CABLE_CONNECTOR


def _letters(n):
    """The n-th name letter, 0-based: A, B, ... Z, AA, AB."""
    out = ''
    while True:
        out = chr(ord('A') + n % 26) + out
        n = n // 26 - 1
        if n < 0:
            return out


def _snake_letter_name(taken, prefix=SNAKE_NAME_PREFIX):
    """The first free default name - SNAKE A, SNAKE B, ... SNAKE Z, SNAKE AA.
    The fiber cables letter the same way under their own prefix ("TAC A",
    "MTP A")."""
    n = 0
    while True:
        name = prefix + _letters(n)
        if name not in taken:
            return name
        n += 1


def port_cable_socket(key):
    """The card-wide socket a ``portCables`` key names, or None: '3' is
    socket 3, 'r3' the backup output of socket 3 on a box that backs up its
    own outputs (the module comment above)."""
    text = str(key).strip()
    if text[:1] == 'r':
        text = text[1:]
    try:
        return int(text)
    except (TypeError, ValueError):
        return None


def _port_cable_key(key):
    """A ``portCables`` key as stored: '3', or 'r3' for a backup output."""
    n = port_cable_socket(key)
    return f'r{n}' if str(key).strip()[:1] == 'r' else str(n)


def _cable_ft(value):
    """A stored length: a positive finite number, else None (no length).

    Zero and blank both mean "no length" - the same reading the power sheet
    gives a blank field - so nothing stores a 0 that later prints as 0'.
    """
    if value is None or value == '':
        return None
    try:
        ft = float(value)
    except (TypeError, ValueError):
        return None
    if ft != ft or ft in (float('inf'), float('-inf')) or ft <= 0:
        return None
    return int(ft) if ft == int(ft) else ft


def check_cable_store(data, port_numbers, what='card', unit='ft'):
    """Why a PUT's ``snakes`` / ``portCables`` cannot be stored, or None.

    Every refusal names its reason: a socket the card or box does not have,
    a port in two snakes, a length that is not a non-negative number, a
    connector the list does not know. Nothing is stored on a refusal.
    """
    allowed = set(int(n) for n in port_numbers)
    ids = set(data_cable_connector_ids())

    def _check_cable(rec, where):
        if rec is None:
            return None
        if not isinstance(rec, dict):
            return f'{where}: a cable is an object with ft and connector.'
        if 'ft' in rec and rec['ft'] not in (None, ''):
            try:
                ft = float(rec['ft'])
            except (TypeError, ValueError):
                return f'{where}: ft must be a number of {cable_unit_words(unit)}.'
            if ft != ft or ft < 0 or ft in (float('inf'), float('-inf')):
                return f'{where}: ft must be a non-negative number.'
        conn = rec.get('connector')
        if conn not in (None, '') and conn not in ids:
            return (f'{where}: unknown connector {conn!r}. Use one of '
                    f'{", ".join(sorted(ids))}, or null to follow the port.')
        return None

    if 'snakes' in data:
        snakes = data.get('snakes')
        if snakes is None:
            snakes = []
        if not isinstance(snakes, list):
            return 'snakes must be a list.'
        seen = set()
        for i, snake in enumerate(snakes):
            where = f'snake {i + 1}'
            if not isinstance(snake, dict):
                return f'{where}: a snake is an object with name, ft and ports.'
            if (snake.get('name') is not None
                    and not isinstance(snake.get('name'), str)):
                return f'{where}: name must be text.'
            ports = snake.get('ports')
            if not isinstance(ports, list):
                return f'{where}: ports must be a list of socket numbers.'
            for raw in ports:
                try:
                    n = int(raw)
                except (TypeError, ValueError):
                    return f'{where}: port {raw!r} is not a socket number.'
                if n not in allowed:
                    return (f'{where}: there is no socket {n} on this {what}'
                            + (f' (sockets {min(allowed)}-{max(allowed)})'
                               if allowed else '') + '.')
                if n in seen:
                    return (f'{where}: socket {n} is already in another '
                            f'snake, and a port rides one snake.')
                seen.add(n)
            why = _check_cable(snake, where)
            if why:
                return why
    if 'portCables' in data:
        cables = data.get('portCables')
        if cables is None:
            cables = {}
        if not isinstance(cables, dict):
            return 'portCables must be an object keyed by socket number.'
        for key, rec in cables.items():
            n = port_cable_socket(key)
            if n is None:
                return f'portCables: {key!r} is not a socket number.'
            if n not in allowed:
                return (f'portCables: there is no socket {n} on this {what}'
                        + (f' (sockets {min(allowed)}-{max(allowed)})'
                           if allowed else '') + '.')
            why = _check_cable(rec, f'port {n}')
            if why:
                return why
    return None


def apply_cable_store(node, data, port_numbers, next_seq):
    """Store a checked ``snakes`` / ``portCables`` payload on a card or box.

    Normalizes as it stores: sockets sorted and unique per snake, an empty
    snake dropped. A ``portCables`` entry on a snaked socket is KEPT: it is
    that socket's extension from the snake's fan-out (the module comment
    above). Either key alone is a valid PUT; the other store is left as it
    was and re-pruned against the result.

    ``snakes`` is the LEGACY door (the show owns snakes now): the list is
    parked on the record for the caller to fold into project['snakes']
    straight away - migrate_device_snakes mints the id and the default name
    there, show-wide, because ``SNAKE A`` has to be free across the show and
    not just on this one card.
    """
    if 'snakes' in data:
        out = []
        for snake in data.get('snakes') or []:
            ports = sorted({int(p) for p in (snake.get('ports') or [])})
            if not ports:
                continue
            rec = {'ports': ports}
            stored_id = (snake.get('id') or '').strip()
            if stored_id:
                rec['id'] = stored_id
            name = (snake.get('name') or '').strip()
            if name:
                rec['name'] = name
            ft = _cable_ft(snake.get('ft'))
            if ft is not None:
                rec['ft'] = ft
            conn = snake.get('connector')
            if conn in data_cable_connector_ids():
                rec['connector'] = conn
            out.append(rec)
        if out:
            node['snakes'] = out
        else:
            node.pop('snakes', None)
    if 'portCables' in data:
        out = {}
        for key, rec in (data.get('portCables') or {}).items():
            if rec is None:
                continue
            ft = _cable_ft(rec.get('ft'))
            conn = rec.get('connector')
            conn = conn if conn in data_cable_connector_ids() else None
            if ft is None and conn is None:
                continue
            cable = {}
            if ft is not None:
                cable['ft'] = ft
            if conn is not None:
                cable['connector'] = conn
            out[_port_cable_key(key)] = cable
        if out:
            node['portCables'] = out
        else:
            node.pop('portCables', None)
    prune_cable_store(node, port_numbers)


def prune_cable_store(node, port_numbers):
    """Drop what the device no longer has: sockets past its port range (a
    card whose mode halved it, a box whose trunk cap shrank it). A cable on
    a snaked socket stays - it is the socket's extension off the snake, not
    a second home run. Keys vanish when nothing is left, so a plain card
    stays a plain card in the file. (The show's snakes are pruned against
    the same ranges by prune_show_snakes.)
    """
    allowed = set(int(n) for n in port_numbers)
    cables = {}
    for key, rec in (node.get('portCables') or {}).items():
        n = port_cable_socket(key)
        if n is None or n not in allowed or not rec:
            continue
        cables[_port_cable_key(key)] = rec
    if cables:
        node['portCables'] = cables
    else:
        node.pop('portCables', None)


def forget_port_cables(processors, sockets):
    """Drop the port cable on each released socket. In place.

    "if i delete a distro or clear a multi etc it needs to delete the
    lengths for the cable and extensions. same goes for data tab" (owner,
    2026-10-17): a port's own cable runs from its socket to the screen on
    it, so a socket let go of forgets it, however it was let go of. The
    snake it may ride is not touched here: a Clear, a deleted screen or
    removed hardware takes it, a move does not (forget_cleared_snakes). `sockets` is an iterable of (cardId, card-wide
    socket); each is read off the device that DELIVERS it (the first box
    carrying it, else the card - snake_device_index), which is where the
    sheet typed it. A store left empty loses its key. Returns the number
    dropped.
    """
    wanted = {(str(c), int(n)) for c, n in sockets or ()}
    if not wanted:
        return 0
    _devices, delivers = snake_device_index(processors or [])
    raw = {}
    for proc in processors or []:
        for slot in (proc or {}).get('slots') or []:
            card = (slot or {}).get('card')
            if not card:
                continue
            raw[card.get('id')] = card
            for cvt in card.get('cvts') or []:
                raw[cvt.get('id')] = cvt
    dropped = 0
    for card_id, n in sorted(wanted):
        node = raw.get(delivers.get((card_id, n)) or card_id)
        cables = (node or {}).get('portCables')
        if not isinstance(cables, dict):
            continue
        # the socket's own cable, and its backup output's on a box that
        # backs up its own outputs
        for key in (str(n), f'r{n}'):
            if key in cables:
                cables.pop(key)
                dropped += 1
        if not cables:
            node.pop('portCables', None)
    return dropped


def snake_sockets(project):
    """{snake id: [(cardId, card-wide socket), ...]}, one for each member."""
    snakes = show_snakes(project)
    if not snakes:
        return {}
    devices, _delivers = snake_device_index(project.get('processors') or [])
    out = {}
    for snake in snakes:
        members = [m for m in map(_member, snake.get('members') or [])
                   if m and (m['kind'], m['id']) in devices]
        out[snake.get('id')] = [(devices[(m['kind'], m['id'])]['cardId'],
                                 m['socket']) for m in members]
    return out


def forget_cleared_snakes(project, cleared, in_use, before=None):
    """Drop every snake a Clear, a deleted screen or removed hardware
    emptied, name and length with it. In place.

    "snakes are not clearing when i clear the ports on data" (owner,
    2026-12-23). `cleared` and `in_use` are sets of (cardId, card-wide
    socket): the sockets the edit was about, and the ones that still carry
    a screen port or a backup return after it. A snake goes when one of its
    ports was cleared and none of them is in use; with one still in use it
    stays whole. A snake no cleared port was in stays, used or not.
    `before`, snake_sockets ahead of the edit, tells the ports a snake had:
    one that lost a port with its hardware was in the edit too. The
    fiber cables, Cat snakes included, are another store and are not read.
    Returns the snakes that went, as they were stored.
    """
    snakes = show_snakes(project)
    now = snake_sockets(project)
    kept, gone = [], []
    for snake in snakes:
        sockets = now[snake.get('id')]
        had = (before or {}).get(snake.get('id'), sockets)
        if (cleared.intersection(had) or len(sockets) < len(had)) \
                and not in_use.intersection(sockets):
            gone.append(snake)
        else:
            kept.append(snake)
    if gone:
        if kept:
            project['snakes'] = kept
        else:
            project.pop('snakes', None)
    return gone


def _stored_connector(rec):
    """A stored connector the list still offers, else None - "follows the
    port". A 'fiber' pick from before 2026-09-07 reads as None, so an old
    file opens without a plug the sheet cannot show."""
    conn = (rec or {}).get('connector') or None
    return conn if conn in set(data_cable_connector_ids()) else None


def resolved_port_cables(node):
    """One device's port cables as the panel reads them: always present
    (empty when absent) so no reader has to guard the key, keys as strings -
    the JSON shape either way."""
    cables = {}
    for key, rec in (node.get('portCables') or {}).items():
        cables[str(key)] = {
            'ft': (rec or {}).get('ft'),
            'connector': _stored_connector(rec),
        }
    return cables


# ── Show snakes: one snake, sockets from any device ───────────────────────
#
# "also when i pair things in snakes they need to be able to be able to be
# grouped together as well as done across cvt's" (user, 2026-09-09), and
# asked what one snake may hold: "Any sockets, any device". An 8-way carries
# a card's A-1..A-4 and its backup box's B-1..B-4 in ONE loom, so a snake
# cannot live on either device - it lives on the show and names its members:
#
#   project['snakes'] = [{id, name, ft?, connector?,
#                         members: [{kind: 'card'|'cvt', id, socket}, ...]}]
#
# `socket` is the CARD-WIDE port number, the same key portCables and the
# chips run on, and `kind`/`id` is the device that DELIVERS that socket
# right now: the breakout box where one carries it, the card otherwise.
# That normalization (prune_show_snakes) is the whole reason a member is a
# pair rather than a socket: before it, a snake typed on a card went
# invisible the moment a box was hung on that card, because every reader is
# routed to the box and the box's store had never heard of it.
#
# A socket rides ONE snake. A member's own portCables entry stays where it
# always was - on its device - and is that socket's EXTENSION from the
# snake's fan-out.

SNAKE_MEMBER_KINDS = ('card', 'cvt')


def show_snakes(project):
    """The show's snakes, never creating the key on a read."""
    return (project or {}).get('snakes') or []


def snake_device_index(processors):
    """Every device a snake may name, off the RESOLVED tree.

    Returns (devices, delivers):
      devices  {(kind, id): {'sockets', 'title', 'cardId', 'procId', 'order'}}
      delivers {(cardId, socket): boxId} - the box a reader is routed to
               for that socket (the box DELIVERING it, the port's cvtId -
               never a backup box carrying it again - which is what
               _dataPortOwner picks).
    """
    devices = {}
    delivers = {}
    order = 0
    for proc in resolve_all(processors or []):
        for slot in proc.get('slots') or []:
            card = (slot or {}).get('card')
            if not card:
                continue
            devices[('card', card['id'])] = {
                'sockets': {p['number'] for p in card.get('ports') or []},
                'title': card_display_name(card, proc),
                'cardId': card['id'], 'procId': proc.get('id'),
                'order': order,
            }
            order += 1
            for box in card.get('cvts') or []:
                nums = {p['number'] for p in box.get('ports') or []}
                devices[('cvt', box['id'])] = {
                    'sockets': nums,
                    'title': box.get('displayTitle')
                             or (box.get('name') or '').strip()
                             or box.get('deviceName') or box['id'],
                    'cardId': card['id'], 'procId': proc.get('id'),
                    'order': order,
                }
                order += 1
            for p in card.get('ports') or []:
                if p.get('cvtId'):
                    delivers.setdefault((card['id'], p['number']), p['cvtId'])
    return devices, delivers


def _member(raw):
    """One member as stored, or None where the shape is not one."""
    if not isinstance(raw, dict):
        return None
    kind = raw.get('kind')
    ident = raw.get('id')
    if kind not in SNAKE_MEMBER_KINDS or not isinstance(ident, str) \
            or not ident:
        return None
    try:
        socket = int(raw.get('socket'))
    except (TypeError, ValueError):
        return None
    return {'kind': kind, 'id': ident, 'socket': socket}


def check_snake_members(raw_members, devices, taken, what='snake'):
    """Why these members cannot form a snake, or None.

    `taken` maps (kind, id, socket) -> the name of the snake already on it,
    so the refusal can say which one. Every refusal names its reason, the
    cable stores' rule.
    """
    if not isinstance(raw_members, list) or not raw_members:
        return (f'{what}: members must be a list of '
                f'{{kind, id, socket}}: a snake holds at least one socket.')
    seen = set()
    for raw in raw_members:
        member = _member(raw)
        if member is None:
            return (f'{what}: a member is {{kind: "card" or "cvt", id, '
                    f'socket}}, not {raw!r}.')
        device = devices.get((member['kind'], member['id']))
        if device is None:
            word = 'breakout box' if member['kind'] == 'cvt' else 'card'
            return (f'{what}: there is no {word} {member["id"]} in this '
                    f'project.')
        if member['socket'] not in device['sockets']:
            sockets = device['sockets']
            return (f'{what}: there is no socket {member["socket"]} on '
                    f'{device["title"]}'
                    + (f' (sockets {min(sockets)}-{max(sockets)})'
                       if sockets else '') + '.')
        key = (member['kind'], member['id'], member['socket'])
        if key in seen:
            return (f'{what}: {device["title"]} socket {member["socket"]} '
                    f'is named twice.')
        seen.add(key)
        if key in taken:
            return (f'{what}: {device["title"]} socket {member["socket"]} '
                    f'is already in {taken[key]}, and a socket rides one '
                    f'snake.')
    return None


def snake_sockets_taken(project, skip_id=None):
    """{(kind, id, socket): snake name} over the show, one snake skipped."""
    taken = {}
    for snake in show_snakes(project):
        if skip_id is not None and snake.get('id') == skip_id:
            continue
        name = snake.get('name') or 'a snake'
        for raw in snake.get('members') or []:
            member = _member(raw)
            if member:
                taken[(member['kind'], member['id'], member['socket'])] = name
    return taken


def normalise_snake_members(raw_members, devices):
    """Members as they are stored: shaped, deduped, in tray order."""
    out = []
    seen = set()
    for raw in raw_members or []:
        member = _member(raw)
        if not member:
            continue
        key = (member['kind'], member['id'], member['socket'])
        if key in seen:
            continue
        seen.add(key)
        out.append(member)
    out.sort(key=lambda m: (devices.get((m['kind'], m['id']), {})
                            .get('order', 0), m['socket']))
    return out


def snake_letter_name(project):
    """The first free SNAKE letter across the SHOW (not one device)."""
    taken = {(s.get('name') or '').strip()
             for s in show_snakes(project)}
    return _snake_letter_name(taken)


def store_show_snake(project, rec, devices, next_seq, snake=None):
    """Write one show snake's fields onto `snake` (a new one when None).

    Only what the body carried moves; a blank name is given the first free
    show-wide letter, and an id is minted off the processor counter
    (``snk<N>`` - one counter, so undo cannot resurrect a collision).
    """
    fresh = snake is None
    if fresh:
        snake = {'id': (rec.get('id') or '').strip() or f'snk{next_seq()}',
                 'members': []}
    if 'members' in rec:
        snake['members'] = normalise_snake_members(rec.get('members'),
                                                   devices)
    if 'name' in rec or fresh:
        name = (rec.get('name') or '').strip()
        snake['name'] = name or snake.get('name') \
            or snake_letter_name(project)
    if 'ft' in rec or fresh:
        ft = _cable_ft(rec.get('ft'))
        if ft is None:
            snake.pop('ft', None)
        else:
            snake['ft'] = ft
    if 'connector' in rec or fresh:
        conn = rec.get('connector')
        if conn in data_cable_connector_ids():
            snake['connector'] = conn
        else:
            snake.pop('connector', None)
    if fresh:
        project.setdefault('snakes', []).append(snake)
    return snake


def prune_show_snakes(project, processors=None):
    """Re-home every member onto the device that DELIVERS its socket, drop
    what no device delivers any more, and keep a socket on one snake.

    Three jobs, one walk, and idempotent so a project restored twice does
    not change:

    - RE-HOME. A member on a card whose socket a breakout box now carries
      becomes that box's, because that is where every reader looks (a box
      names the sockets it delivers - resolve_card). This is the fix for a
      snake typed on a card before its box existed, which used to vanish
      whole. (A box DELETED takes its members with it - the loom was
      hanging off the box - which is the DROP rule below, not this one.)
    - DROP. A member naming a device that is not there (a deleted box, a
      cleared slot) or a socket the device no longer has (a mode that
      halved the card, a trunk cap that shrank the box) goes, and a snake
      left with no members goes with it.
    - ONE SNAKE PER SOCKET. Where re-homing lands two snakes on one socket
      - a card's leftover snake meeting the box's own - the one already
      sitting on that device keeps it and the re-homed member is dropped.

    Returns True where anything changed.
    """
    snakes = show_snakes(project)
    if not snakes:
        if 'snakes' in project and not project['snakes']:
            return False
        return False
    devices, delivers = snake_device_index(project.get('processors') or []
                                           if processors is None
                                           else processors)
    before = json.dumps(snakes, sort_keys=True)
    taken = set()
    # Two passes: everything already sitting on the device that delivers it
    # is placed first, so a re-homed member never displaces a member that
    # was right where it belongs.
    placed = {}
    for pas in (0, 1):
        for snake in snakes:
            keep = placed.setdefault(id(snake), [])
            for raw in snake.get('members') or []:
                member = _member(raw)
                if member is None:
                    continue
                device = devices.get((member['kind'], member['id']))
                if device is None:
                    continue
                socket = member['socket']
                if socket not in device['sockets']:
                    continue
                box = delivers.get((device['cardId'], socket))
                home = ('cvt', box) if box else ('card', device['cardId'])
                # A box that carries the socket keeps it: a loop box on a
                # copy OPT set to Backup carries its main's card-wide
                # numbers, and its own snake is the backup's loom, never
                # the main box's.
                if member['kind'] == 'cvt':
                    home = ('cvt', member['id'])
                at_home = (member['kind'], member['id']) == home
                if at_home != (pas == 0):
                    continue
                key = (home[0], home[1], socket)
                if key in taken:
                    continue
                taken.add(key)
                keep.append({'kind': home[0], 'id': home[1],
                             'socket': socket})
    out = []
    for snake in snakes:
        members = normalise_snake_members(placed.get(id(snake)) or [],
                                          devices)
        if not members:
            continue
        snake['members'] = members
        # ONE STORED SHAPE: an unset length or connector is no key at
        # all (store_show_snake), never a null a file carried in - so a
        # show saves the same whatever order it was opened in.
        if snake.get('ft') is None:
            snake.pop('ft', None)
        if _stored_connector(snake) is None:
            snake.pop('connector', None)
        out.append(snake)
    if out:
        project['snakes'] = out
    else:
        project.pop('snakes', None)
    return json.dumps(out, sort_keys=True) != before


def move_snakes_to_card(project, card, card_id):
    """A card replaced in its slot is converted, not removed (owner,
    2026-12-23), so its snakes stay: every member on the outgoing `card`
    (as stored) or one of its boxes names the new card `card_id` instead,
    same port number. In place. A port number the new card does not have
    leaves its snake the way a smaller model's does (prune_show_snakes)."""
    devices = {('card', card.get('id'))} | {
        ('cvt', box.get('id')) for box in card.get('cvts') or []}
    for snake in show_snakes(project):
        snake['members'] = [
            dict(m, kind='card', id=card_id)
            if (m.get('kind'), m.get('id')) in devices else m
            for m in snake.get('members') or []]


def migrate_device_snakes(project):
    """Fold every per-device ``snakes`` list into the show's own list.

    The 2026-09-09 migration, run on the load funnels (and after the legacy
    device PUT, which is the same shape arriving live): a card's or a box's
    snakes become show snakes whose members are that device's sockets, and
    the per-device key is dropped. Old saves open unchanged in effect - what
    changes is that a snake typed on a card whose sockets a box now delivers
    is re-homed onto the box (prune_show_snakes) instead of staying
    invisible.

    Returns True where anything moved.
    """
    if not isinstance(project, dict):
        return False
    moved = False
    seq = [None]

    def next_seq():
        if seq[0] is None:
            seq[0] = sync_next_processor_seq(project)
        n = seq[0]
        seq[0] = n + 1
        project['next_processor_seq'] = seq[0]
        return n

    devices, _delivers = snake_device_index(project.get('processors') or [])
    known = {s.get('id') for s in show_snakes(project)}
    for kind, ident, node in _snake_bearing_nodes(project):
        for snake in node.pop('snakes', None) or []:
            members = [{'kind': kind, 'id': ident, 'socket': int(p)}
                       for p in (snake.get('ports') or [])]
            if not members:
                continue
            rec = dict(snake, members=members)
            if rec.get('id') in known:
                rec.pop('id', None)
            store_show_snake(project, rec, devices, next_seq)
            known.add(project['snakes'][-1]['id'])
            moved = True
    if prune_show_snakes(project):
        moved = True
    return moved


def _snake_bearing_nodes(project):
    """(kind, id, record) for every card and box that could carry a
    per-device ``snakes`` list."""
    for proc in project.get('processors') or []:
        for slot in (proc or {}).get('slots') or []:
            card = (slot or {}).get('card')
            if not card:
                continue
            yield 'card', card.get('id'), card
            for cvt in card.get('cvts') or []:
                yield 'cvt', cvt.get('id'), cvt


def resolved_show_snakes(project):
    """The show's snakes as every reader takes them: members shaped, a
    connector the list no longer offers read as "follows the port"."""
    out = []
    for snake in show_snakes(project):
        members = [m for m in (_member(r) for r in snake.get('members') or [])
                   if m]
        out.append({
            'id': snake.get('id'),
            'name': snake.get('name') or '',
            'ft': snake.get('ft'),
            'connector': _stored_connector(snake),
            'members': members,
        })
    return out


# ── Fiber cables: TAC, MTP and opticalCON, processor to breakout box ──────
#
# "tac is just for stranded fiber" (owner, 2026-09-25). The fiber that
# feeds a breakout box is a CABLE the show owns, and a box's trunk links
# each take strands of one:
#
#   project['fiberCables'] = [{id: 'fib<N>', name, kind, strands, ft?,
#                              connector?, polarity?, labels, subunits,
#                              strandNames, badStrands?}]
#   cvt['fiberLinks'] = {'p1': {cable, strands: [1, 2], patched?}, 'b1': {...}}
#
# (A link may also reach its box over several cables joined by the Fiber
# Plan's barrels, and signals ride the same cables: the Fiber Plan and
# Layout View sections.)
#
# - A TAC or an MTP ("mtp is basically a packaged tac"; its OWN kind by
#   the 2026-09-25 ruling "If i choose tac 12 call it that if i choose mtp
#   12 choose that") has any number of strands and is SHARED: several
#   boxes' links take different strands of one cable. Nothing here keys
#   strand assignment off a connector - every stranded cable, whatever its
#   ends, assigns strands per link.
# - An opticalCON DUO is 2 fibers and a QUAD 4, and it is SHARED the same
#   way (owner, 2026-10-08: "I need to be able to use opticalCON QUAD or
#   DUO etc across CVTs or XDs"): any box's link - a backup input's
#   included - takes its next free strands. Nothing special-cases a model:
#   an XD link needs 2, so a DUO fills one XD input and a QUAD two; a BiDi
#   link needs 1, so a DUO feeds two and a QUAD four. A 1.4.0 file's
#   ownerBoxId (the one-box rule this replaces) is dropped by settle_fiber,
#   every link it had kept.
# - A box's links are p1..pK, K = box_trunks_in (a CVT4K-S takes 2, or 1
#   switched to one input - OPT 1, its backup on OPT 3), and
#   b1..bK only where its processor's backup unit feeds it on its
#   documented backup input (_apply_backup_unit) - named by the box's own
#   ports, X1 / X2, OPT 1-4 (fiber_link_title). A link takes 2 strands, 1
#   on a box switched to BiDi; an XD's link may be copper instead
#   ({copper, ft, name} - COPPER_LINK_KINDS), with no cable and no
#   strands, named like a cable ("Cat6A 1" - copper_default_name).
# - A strand is used by one link show-wide.
# - A strand can be marked BAD (badStrands, sorted; absent = none): it is
#   never offered, picked or counted as a spare, and the link on it moves
#   (mark_fiber_strand). A link's two ends are checked off as they are
#   patched (`patched`), and both checks clear when the link's strands or
#   cable change.
# - The list is absent when empty, and a read never creates it. A cable
#   no link uses any more goes, the way an emptied snake goes: when the
#   last link lets go of it (settle_fiber, with the cables in use before
#   the request) - an opticalCON the same as a TAC.
#
# The typed fiberType / fiberFt of 1.3 stay on the box as a NOTE, printed
# as before until any link on that box has a cable; nothing migrates.

FIBER_KINDS = ('tac', 'mtp', 'opticalcon-duo', 'opticalcon-quad', 'cat-snake')
# The kinds whose strand count is the user's: any positive whole number.
FIBER_STRANDED_KINDS = ('tac', 'mtp')
# A CAT SNAKE (owner, 2026-11-18: "We need to be able to use a Cat snake
# for XD boxes. Since those accept cat cables. Mind you CVT and new XD boxes
# dont accept cat cables"): a multi-channel Cat6A, Cat6 or Cat5e snake kept
# in the same list and shared the same way as a TAC - made once from a
# box's link, picked again on other boxes, each link taking ONE channel
# (stored as its one "strand") - {id, kind: 'cat-snake', copper: 'Cat6A',
# strands: <channels>, ft?, name}. Only a box whose catalog entry says
# copperLinks (the XD) takes one; any other box is refused. A run past the
# kind's 10G length (COPPER_LINK_KINDS) is warned about, never refused. It
# has no polarity, no ends, no colors, no swap and no extension. Its
# default name is the kind, "snake" and the next letter: "Cat6A snake A".
CAT_SNAKE = 'cat-snake'
# The kinds whose count of strands (a snake's channels) is the user's.
FIBER_COUNTED_KINDS = FIBER_STRANDED_KINDS + (CAT_SNAKE,)
# The kinds whose fiber count is the connector's.
FIBER_KIND_FIBERS = {'opticalcon-duo': 2, 'opticalcon-quad': 4}
# (A TAC's ends are free text - app-fiber.js offers ST, LC and LC duplex - and
# an MTP names none. The New TAC step's suggested counts live there too.)
FIBER_LABELS = ('colors', 'numbers')
# An MTP's polarity (owner, 2026-11-18): Type A, B or C. Type A is what
# Neutrik and touring stock ship as, and an MTP with none stored - every
# show before this - reads Type A; nothing is written to say so. Only an
# MTP takes one. Where each strand lands at the far end by its polarity is
# the paperwork's to print (static/js/mtp-polarity.js).
MTP_POLARITIES = ('A', 'B', 'C')
# TIA-598-D, in order, with the swatch the app paints for each.
FIBER_COLORS = (
    ('Blue', '#1F5FA8'), ('Orange', '#F28020'), ('Green', '#1A9A48'),
    ('Brown', '#7A4A2E'), ('Slate', '#777777'), ('White', '#F5F5F5'),
    ('Red', '#B82535'), ('Black', '#1A1A1A'), ('Yellow', '#EDD31C'),
    ('Violet', '#7A3F9E'), ('Rose', '#E09BA8'), ('Aqua', '#5EBFC2'),
)
# BiDi is offered on these vendors' boxes (the owner's list), read off the
# catalog's vendor. A model whose catalog entry says `"bidi": false` runs
# duplex only, whatever its vendor: the CVT10 Pro, "really a different
# unit", has only duplex, like an XD (the owner, 2026-10-08).
BIDI_VENDORS = ('NovaStar', 'Megapixel')
_FIBER_NAME_PREFIX = {'tac': 'TAC ', 'mtp': 'MTP ',
                      'opticalcon-duo': 'DUO ', 'opticalcon-quad': 'QUAD '}

# SINGLE MODE AND MULTIMODE (owner, 2026-11-04: "We need to add single mode
# and multi mode for the fiber. so 10-s and 10-m same with the pro models
# and 4k ones. if the M variants are selected then the fiber will be
# multimode yes"). A box's mode is its catalog entry's `fiberMode`, set only
# on the NovaStar models whose sheets name both versions (CVT10-S / -M,
# CVT10 Pro-S / -M, CVT4K-S / -M); every other box states none and none is
# inferred. The words are the owner's: "Single mode" and "Multimode". The
# JS twin is app-fiber.js FIBER_MODE_WORDS.
FIBER_MODES = {'single': 'Single mode', 'multi': 'Multimode'}


def box_fiber_mode(cvt_device):
    """'single' or 'multi' where the box's catalog entry says which, else
    None."""
    mode = (cvt_device or {}).get('fiberMode')
    return mode if mode in FIBER_MODES else None


def fiber_mode_word(mode, lower=False):
    """'Single mode' / 'Multimode' ('single mode' / 'multimode' mid
    sentence); '' for a mode nobody stated."""
    word = FIBER_MODES.get(mode, '')
    return word.lower() if lower else word


def fiber_mode_refusal(cable_name, title, mode, other_title, other_mode):
    """Why a box of one mode cannot take a cable a box of the other mode is
    on, said plainly. The JS twin is app-fiber.js fiberModeRefusalText; a
    test pins that the two read the same."""
    names = {'cable': cable_name, 'other': other_title, 'box': title}
    if fiber_mode_word(other_mode) == 'Multimode':
        return i18n.say('{cable} carries multimode fiber to {other}, and {box} is a single mode box. '
                        'Single mode and multimode never share a fiber cable.', **names)
    return i18n.say('{cable} carries single mode fiber to {other}, and {box} is a multimode box. '
                    'Single mode and multimode never share a fiber cable.', **names)


def fiber_cable_mode_clash(boxes, box_id, cable_id):
    """The first box (in tree order) whose link is on `cable_id` and whose
    mode is the other one from `box_id`'s - (entry, mode) - else None. A
    box with no stated mode clashes with nothing, and nothing clashes with
    it: no mode is inferred."""
    entry = boxes.get(box_id)
    if entry is None:
        return None
    mine = box_fiber_mode(get_device(entry['res'].get('deviceId')))
    if not mine:
        return None
    legs = _legs_of(boxes)
    for bid, other in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        if bid == box_id:
            continue
        theirs = box_fiber_mode(get_device(other['res'].get('deviceId')))
        if not theirs or theirs == mine:
            continue
        if any(leg.get('cable') == cable_id
               for link in resolved_fiber_links(other['raw']).values()
               for leg in fiber_link_legs(link, legs)):
            return other, theirs
    return None


def fiber_cable_mode(boxes, cable_id):
    """The mode of the fiber a cable carries: the stated mode of the boxes
    whose links take it, else None (no box with a mode on it). Boxes of
    both modes never share a cable (check_fiber_link refuses it), so the
    first stated mode in tree order is the cable's."""
    legs = _legs_of(boxes)
    for _bid, entry in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        mode = box_fiber_mode(get_device(entry['res'].get('deviceId')))
        if mode and any(leg.get('cable') == cable_id
                        for link in resolved_fiber_links(entry['raw'])
                        .values() for leg in fiber_link_legs(link, legs)):
            return mode
    return None


def fiber_bidi_allowed(cvt_device):
    """Whether this box can run BiDi: its vendor is one BiDi is offered for,
    and its own catalog entry does not say it is duplex only."""
    device = cvt_device or {}
    if device.get('bidi') is False:
        return False
    return device.get('vendor') in BIDI_VENDORS


def fiber_link_keys(trunks, bound):
    """A box's link keys: p1..pK, then b1..bK where a backup unit feeds
    it."""
    try:
        k = max(1, int(trunks or 1))
    except (TypeError, ValueError):
        k = 1
    keys = [f'p{i}' for i in range(1, k + 1)]
    if bound:
        keys += [f'b{i}' for i in range(1, k + 1)]
    return keys


def fiber_link_title(key, cvt_device=None):
    """A link by the box's own port name (2026-09-25: "call novastar Opt
    1,2,3,4"): 'p1' -> 'X1' and 'b1' -> 'X2' on an XD, 'OPT 1' /
    'OPT 2' on a CVT10, 'OPT1'-'OPT4' on a CVT4K-S - the catalog's
    linkPorts, spelled as each maker's documents spell them. A box that documents none keeps a neutral 'Link 1', 'Link
    2' for its primaries (and 'Backup 1' for a backup link it could only
    carry on a stale file)."""
    key = str(key or '')
    backup = key.startswith('b')
    try:
        n = int(key[1:])
    except ValueError:
        return key
    names = ((cvt_device or {}).get('linkPorts') or {}) \
        .get('backup' if backup else 'primary') or []
    if 1 <= n <= len(names):
        return names[n - 1]
    return f'{"Backup" if backup else "Link"} {n}'


def _link_said(key, cvt_device=None):
    """fiber_link_title in a sentence for the page: the neutral names are
    words, a maker's own stay."""
    title = fiber_link_title(key, cvt_device)
    word, _, n = title.partition(' ')
    if title == f'Link {n}':
        return i18n.say('Link {n}', n=n)
    return i18n.say('Backup {n}', n=n) if title == f'Backup {n}' else title


def link_ports_documented(cvt_device):
    """Whether a box's inputs carry the maker's own names - the catalog's
    linkPorts, each model's checked against its maker's documents - so
    fiber_link_title reads them rather than a neutral 'Link 1'."""
    return bool(((cvt_device or {}).get('linkPorts') or {}).get('primary'))


# Copper on a box link (2026-09-25, owner: "anything that does 10Gbps max
# length is allowed. Cat 6A and under"): offered only on a box whose
# catalog entry says copperLinks - the XD, whose X1 and X2 each
# carry an etherCON beside the opticalCON DUO (the XD-S and XD-T are fiber
# only by their datasheets). Each kind with its 10G maximum in feet:
# Cat6A 60 m and Cat5e 30 m are Brompton's, Cat6 100 ft is the owner's.
# The meter figures are converted exactly (60 m = 196.85 ft, 30 m =
# 98.43 ft), the same expression app-fiber.js uses - floored to the foot,
# a 98.4 ft Cat5e run read as over its limit.
_FT_PER_M = 1 / 0.3048
COPPER_LINK_KINDS = (('Cat6A', 60 * _FT_PER_M), ('Cat6', 100), ('Cat5e', 30 * _FT_PER_M))


def cable_unit_words(unit):
    """'meters' for a meters show, else 'feet' - what a refusal says a
    length is typed in (the show's cable unit, app.cable_unit)."""
    return 'meters' if unit == 'm' else 'feet'


def cable_length_why(unit, least=False):
    """Why a typed length is refused: no number, or (`least`) below 0."""
    if unit == 'm':
        return i18n.say('ft must be a number of meters, 0 or more.') if least \
            else i18n.say('ft must be a number of meters.')
    return i18n.say('ft must be a number of feet, 0 or more.') if least \
        else i18n.say('ft must be a number of feet.')


def copper_link_max_ft(kind):
    return dict(COPPER_LINK_KINDS).get(kind)


def copper_links():
    return [{'kind': k, 'maxFt': ft} for k, ft in COPPER_LINK_KINDS]


# A COPPER LINK'S NAME (owner, 2026-11-07: "we are able to label the fiber
# that is connecting via a tac snake or MTP. But I cannot label CAT6A ...
# Just Cat5 6 and A are fine for base names"): a copper link carries a
# name the way a fiber cable does - {copper, ft?, name} - printed wherever
# the link is. Its default is the kind and the first number free among
# the show's copper links of that kind, "Cat6A 1", "Cat6A 2", "Cat6 1",
# given when the link is first set to copper (copper_default_name) and,
# for a link saved before names, by settle_fiber in tree order - so the
# numbers are stable and never handed out twice. A typed name is kept
# whatever the kind becomes; a default follows the kind ("Cat6A 1" picked
# as Cat6 reads "Cat6 1"), and a blank name hands the link its default
# back. app-fiber.js copperLinkWords prints it.
def copper_name_is_default(name, kind):
    """Whether `name` is a default name of `kind` ("Cat6A 3")."""
    return bool(isinstance(name, str) and kind
                and re.fullmatch(rf'{re.escape(kind)} \d+', name.strip()))


def show_copper_link_names(project, skip=None):
    """Every stored copper link name, show-wide. `skip` is (record, key)
    - a link left out (the one being renamed)."""
    names = set()
    for rec in _link_records((project or {}).get('processors') or []):
        links = rec.get('fiberLinks')
        if not isinstance(links, dict):
            continue
        for key, raw in links.items():
            if skip is not None and rec is skip[0] and key == skip[1]:
                continue
            if not isinstance(raw, dict) or 'copper' not in raw:
                continue
            name = raw.get('name')
            if isinstance(name, str) and name.strip():
                names.add(name.strip())
    return names


def copper_default_name(project, kind, skip=None, taken=None):
    """The first free default name for a copper link of `kind`, show-wide:
    "Cat6A 1", then "Cat6A 2" ..."""
    if taken is None:
        taken = show_copper_link_names(project, skip)
    n = 1
    while f'{kind} {n}' in taken:
        n += 1
    return f'{kind} {n}'


def fiber_strand_name(n, cable=None):
    """One strand as the paper says it (TIA-598-D).

    Blue, Orange, ... Aqua for 1-12; past 12 the colors repeat with a black
    tracer ("14 Orange/Black" - the Black strand takes a WHITE one, "20
    Black/White"), then a double tracer ("26 Orange/Black x2"), a triple,
    and on. A cable in sub-units reads "Orange unit · 2 Orange" - the unit
    is ceil(N/12) in the same colors, the strand its plain color. A cable
    labeled in numbers reads "14". A typed rename wins over all of it.
    The JS twin is fiberStrandName in app-fiber.js; a test pins that the
    two agree.
    """
    cable = cable or {}
    try:
        n = int(n)
    except (TypeError, ValueError):
        return str(n)
    if cable.get('kind') == CAT_SNAKE:
        # a Cat snake's channel, by its number: "Ch 3"
        return f'Ch {n}'
    typed = ((cable.get('strandNames') or {}).get(str(n)) or '')
    if isinstance(typed, str) and typed.strip():
        return typed.strip()
    if n < 1:
        return str(n)
    if cable.get('labels') == 'numbers':
        return str(n)
    color = FIBER_COLORS[(n - 1) % 12][0]
    if cable.get('subunits'):
        unit = FIBER_COLORS[(math.ceil(n / 12) - 1) % 12][0]
        return f'{unit} unit · {(n - 1) % 12 + 1} {color}'
    tier = (n - 1) // 12
    if tier == 0:
        return f'{n} {color}'
    tracer = 'White' if color == 'Black' else 'Black'
    return f'{n} {color}/{tracer}' + (f' x{tier}' if tier > 1 else '')


_STRAND_NAME_RE = re.compile(r'(?:(\w+) unit · )?(\d+) ([A-Z][a-z]+)(?:/([A-Z][a-z]+))?((?: x\d+)?)')


def _strand_said(n, cable):
    """fiber_strand_name in a sentence for the page: its colors are words, a
    typed name and a figure stay."""
    name = fiber_strand_name(n, cable)
    if (cable or {}).get('kind') == CAT_SNAKE:
        return i18n.say('Ch {n}', n=n)
    m = _STRAND_NAME_RE.fullmatch(name)
    if not m or str(((cable or {}).get('strandNames') or {}).get(str(n)) or '').strip():
        return name
    unit, num, color, tracer, tier = m.groups()
    # (the colors are in the list from app-fiber.js FIBER_COLORS)
    color = i18n.say(color)
    if tracer:
        color = i18n.put('{color}/{tracer}{tier}', color=color, tracer=i18n.say(tracer), tier=tier)
    said = i18n.put('{n} {color}', n=num, color=color)
    if unit:
        said = i18n.put('{unit} · {strand}', unit=i18n.say('{unit} unit', unit=i18n.say(unit)), strand=said)
    return said


def show_fiber_cables(project):
    """The show's fiber cables, never creating the key on a read."""
    return (project or {}).get('fiberCables') or []


def fiber_cable_strand_count(cable):
    """How many strands a cable has: the connector's for an opticalCON, the
    stored count for a TAC or an MTP, 0 where none is stored."""
    kind = (cable or {}).get('kind')
    if kind in FIBER_KIND_FIBERS:
        return FIBER_KIND_FIBERS[kind]
    n = (cable or {}).get('strands')
    return n if isinstance(n, int) and not isinstance(n, bool) and n > 0 \
        else 0


# AN 8 FIBER MTP IS BASE-8 (owner, 2026-11-18: "8-fiber MTP uses the
# standard"): its eight fibers sit in ferrule positions 1-4 and 9-12, with
# 5-8 empty (Panduit 00078EFL-DC), and its strands are numbered by those
# positions - named and colored by them too, 9 Yellow to 12 Aqua. Only an
# MTP: a TAC or an opticalCON of 8 keeps 1-8. The client's twin is
# static/js/mtp-polarity.js fiberStrandPositions.
MTP_BASE8_POSITIONS = (1, 2, 3, 4, 9, 10, 11, 12)


def fiber_cable_positions(cable):
    """The strand numbers a cable has, in order: 1..count, except an 8
    fiber MTP's 1-4 and 9-12."""
    total = fiber_cable_strand_count(cable)
    return fiber_positions_for((cable or {}).get('kind'), total)


def fiber_positions_for(kind, total):
    """The strand numbers a cable of `kind` and `total` strands has."""
    if kind == 'mtp' and total == 8:
        return list(MTP_BASE8_POSITIONS)
    return list(range(1, total + 1)) if total > 0 else []


def fiber_positions_text(positions):
    """"1-12", "1-4 and 9-12": the strands a cable has, as runs."""
    runs = []
    for n in positions:
        if runs and runs[-1][1] == n - 1:
            runs[-1][1] = n
        else:
            runs.append([n, n])
    words = [f'{a}-{b}' if a != b else str(a) for a, b in runs]
    return ' and '.join(words) if len(words) <= 2 \
        else ', '.join(words[:-1]) + ' and ' + words[-1]


def _positions_said(positions):
    """fiber_positions_text in a sentence for the page."""
    text = fiber_positions_text(positions)
    a, both, b = text.partition(' and ')
    return i18n.say('{a} and {b}', a=a, b=b) if both else text


def migrate_mtp_base8(project):
    """An 8 fiber MTP saved before it was Base-8 (2026-11-18) numbered its
    strands 1-8: a link holding 5-8 moves to 9-12, the same fibers by
    position (5 is the fifth fiber, now in position 9), and a strand name
    typed on 5-8 moves with it. The Fiber Plan tab went on counting them
    1-8 through 1.8.0-beta.2, so its record moves the same way
    (_plan_mtp_base8). Idempotent - an 8 fiber MTP can never hold
    5-8 now, so a second pass finds nothing - and run by settle_fiber, so
    every load, every undo or redo snapshot PUT back, and every request
    holds it. A TAC or opticalCON is never touched. Returns True where
    anything moved."""
    if not isinstance(project, dict):
        return False
    base8 = {c.get('id'): c for c in show_fiber_cables(project)
             if isinstance(c, dict) and c.get('kind') == 'mtp'
             and fiber_cable_strand_count(c) == 8}
    if not base8:
        return False
    shift = {5: 9, 6: 10, 7: 11, 8: 12}
    changed = False
    for rec in _link_records(project.get('processors') or []):
        links = rec.get('fiberLinks')
        if not isinstance(links, dict):
            continue
        for link in links.values():
            if not isinstance(link, dict) or link.get('cable') not in base8:
                continue
            strands = link.get('strands')
            if not isinstance(strands, list):
                continue
            moved = [shift.get(s, s) if isinstance(s, int)
                     and not isinstance(s, bool) else s for s in strands]
            if moved != strands:
                link['strands'] = moved
                changed = True
    for cable in base8.values():
        names = cable.get('strandNames')
        if not isinstance(names, dict):
            continue
        for old, new in shift.items():
            if str(old) in names:
                text = names.pop(str(old))
                names.setdefault(str(new), text)
                changed = True
    return _plan_mtp_base8(project, base8, shift) or changed


def _plan_mtp_base8(project, base8, shift):
    """The Fiber Plan's own strands of the 8 fiber MTPs `base8`, moved by
    `shift` (5-8 to 9-12): an output's end, a barrel's strands of its home
    run (fromStrands) and where it lands on the next fiber (toStart), and the
    checks on legs before a barrel. Two outputs that land on one strand: the
    first keeps it. Returns whether anything moved."""
    plan = fiber_plan_record(project)
    if plan is None:
        return False
    changed = False

    def move(strands):
        return [shift.get(s, s) if isinstance(s, int)
                and not isinstance(s, bool) else s for s in strands]

    for bar in fiber_plan_barrels(project):
        given = bar.get('fromStrands')
        if bar['from'] in base8 and isinstance(given, list) \
                and move(given) != given:
            bar['fromStrands'] = move(given)
            changed = True
        if bar.get('to') in base8 and fiber_barrel_start(bar) in shift:
            bar['toStart'] = shift[bar['toStart']]
            changed = True
    ends, held = [], set()
    for end in plan.get('ends') if isinstance(plan.get('ends'), list) else []:
        strands = end.get('strands') if isinstance(end, dict) else None
        if isinstance(strands, list) and end.get('cable') in base8:
            new = move(strands)
            mine = {(end['cable'], s) for s in new}
            if new != strands:
                changed = True
                if mine & held:
                    continue
                end['strands'] = new
            held |= mine
        ends.append(end)
    if changed and isinstance(plan.get('ends'), list):
        plan['ends'] = ends
    patched = plan.get('patched')
    for cable_id in base8 if isinstance(patched, dict) else ():
        rec = patched.get(cable_id)
        for end, strands in (rec.items() if isinstance(rec, dict) else ()):
            if isinstance(strands, list) and move(strands) != strands:
                rec[end] = move(strands)
                changed = True
    return changed


def fiber_cable_type_text(cable, mode=None):
    """The pull sheet's words for a cable: "TAC 12 · ST", "MTP 24 Type A"
    (an MTP's polarity with its count, owner 2026-11-18, so a Type A and a
    Type B of one length are two rows to pull), "opticalCON QUAD" - and the
    mode of the fiber where the boxes on it state one (fiber_cable_mode):
    "TAC 12 · ST · Single mode"."""
    kind = (cable or {}).get('kind')
    if kind == CAT_SNAKE:
        return cat_snake_type_text(cable)
    word = fiber_mode_word(mode)
    tail = f' · {word}' if word else ''
    if kind == 'opticalcon-duo':
        return 'opticalCON DUO' + tail
    if kind == 'opticalcon-quad':
        return 'opticalCON QUAD' + tail
    word = 'MTP' if kind == 'mtp' else 'TAC'
    text = f'{word} {fiber_cable_strand_count(cable)}'
    if kind == 'mtp':
        polarity = (cable or {}).get('polarity')
        text += f' Type {polarity if polarity in MTP_POLARITIES else "A"}'
    conn = ((cable or {}).get('connector') or '').strip() \
        if kind == 'tac' else ''
    return (f'{text} · {conn}' if conn else text) + tail


def cat_snake_word(kind):
    """'Cat6A snake' - a Cat snake by its kind; 'Cat snake' with none."""
    return f'{kind} snake' if kind else 'Cat snake'


def cat_snake_type_text(cable):
    """The pull sheet's words for a Cat snake: "Cat6A snake · 4 channel",
    its size worded as every snake's is ("call it 4 channel snake if it is
    4 channel", and the word snake once; the JS twins are app-fiber.js
    catSnakeKindText and app-processors.js snakeSizeText)."""
    n = fiber_cable_strand_count(cable)
    return f'{cat_snake_word((cable or {}).get("copper"))} · {n} channel'


def cat_snake_name_is_default(name, kind):
    """Whether `name` is a default name of a `kind` Cat snake ("Cat6A
    snake B")."""
    return bool(isinstance(name, str) and kind and re.fullmatch(
        rf'{re.escape(kind)} snake [A-Z]+', name.strip()))


def cat_snake_default_name(project, kind, skip=None):
    """The first free default name for a Cat snake of `kind`, show-wide,
    lettered the way TACs are: "Cat6A snake A", "Cat6A snake B" ... each
    kind on its own letters. `skip` is a cable left out (the one being
    renamed)."""
    taken = {(c.get('name') or '').strip() for c in show_fiber_cables(project)
             if isinstance(c, dict) and c is not skip}
    return _snake_letter_name(taken, f'{cat_snake_word(kind)} ')


# A FIBER EXTENSION (owner, 2026-11-02: "MTP cant run direct to X1 for
# example it would need an extension beyond that ... same goes for Tac
# cable"): the cable between a TAC's or an MTP's end and the box's own
# port, at the BOX end only, set per link - each box's link off a shared
# trunk has its own or none, a backup link the same:
#
#   link['extension'] = {kind: 'fanout' | 'patch', trunkEnd?, boxEnd?, ft?}
#
# `kind` is a fan-out (breakout harness) or a plain duplex patch; the two
# ends are free text (app-fiber.js offers ST, LC, LC duplex, opticalCON DUO,
# opticalCON QUAD, MTP / MPO); a trunkEnd left out reads the trunk's own
# connector; `ft` is in the show's unit, absent when none. Nothing here
# says which connector a box's port takes - the app records what the user
# picks. A link on an opticalCON or on copper has no extension; one with
# none stores no key, so a link without reads exactly as it always did.
FIBER_EXTENSION_KINDS = ('fanout', 'patch')
_FIBER_EXTENSION_ENDS = ('trunkEnd', 'boxEnd')


def _fiber_extension(raw):
    """One stored extension, shaped - else None (an unreadable one is
    dropped, never the link it rides on)."""
    if not isinstance(raw, dict) or raw.get('kind') not in FIBER_EXTENSION_KINDS:
        return None
    ext = {'kind': raw['kind']}
    for key in _FIBER_EXTENSION_ENDS:
        text = raw.get(key)
        if isinstance(text, str) and text.strip():
            ext[key] = text.strip()
    ft = _cable_ft(raw.get('ft'))
    if ft is not None:
        ext['ft'] = ft
    return ext


def check_fiber_extension(body, unit='ft'):
    """Why an extension body ({kind?, trunkEnd?, boxEnd?, ft?} - each key
    sent is changed, the rest kept) cannot be stored, or None."""
    if not isinstance(body, dict):
        return 'extension must be {kind, trunkEnd, boxEnd, ft}, or null to remove it.'
    if 'kind' in body and body['kind'] not in FIBER_EXTENSION_KINDS:
        return 'An extension’s kind must be fanout or patch.'
    for key in _FIBER_EXTENSION_ENDS:
        if body.get(key) is not None and not isinstance(body[key], str):
            return f'{key} must be text.'
    if body.get('ft') not in (None, ''):
        if isinstance(body['ft'], bool):
            return cable_length_why(unit)
        try:
            ft = float(body['ft'])
        except (TypeError, ValueError):
            return cable_length_why(unit)
        if not math.isfinite(ft) or ft < 0:
            return cable_length_why(unit, True)
    return None


def merge_fiber_extension(old, body, cable):
    """The extension a checked body leaves: the keys it sends over `old`.
    A new one starts as a fan-out to LC duplex off a TAC and a duplex
    patch to LC duplex off an MTP (owner, 2026-11-02: "For tac fan out
    should be default and for mtp patch should default"; a TAC's fan-out
    lands on LC duplex, "two LC duplex" off an LC TAC and "ST to LC ... at
    minimum" off an ST one; 2026-11-18: "lets make LC duplex the default
    for MTP extensions") - a first pick the user changes freely - with its
    trunk end left to read the trunk's own connector. Only a NEW extension
    takes it: one already stored keeps what it has, a blank box end
    included, for the user to pick."""
    if isinstance(old, dict):
        ext = dict(old)
    elif (cable or {}).get('kind') == 'mtp':
        ext = {'kind': 'patch', 'boxEnd': 'LC duplex'}
    else:
        ext = {'kind': 'fanout', 'boxEnd': 'LC duplex'}
    for key, value in body.items():
        if key == 'kind':
            ext['kind'] = value
        elif key in _FIBER_EXTENSION_ENDS:
            text = (value or '').strip()
            if text:
                ext[key] = text
            else:
                ext.pop(key, None)
        elif key == 'ft':
            ft = _cable_ft(value)
            if ft is None:
                ext.pop('ft', None)
            else:
                ext['ft'] = ft
    if (cable or {}).get('kind') == 'mtp':
        # an MTP's is the patch cable off its MTP breakout: its length only
        return mtp_patch_record(ext)
    return _fiber_extension(ext)


# MTP BREAKOUTS (owner, 2026-12-24: "MTP by itself cannot patch directly
# into processing. It needs extensions on every end. And will be typically
# patched through some sort of breakout box that will convert the MTP into
# either LC fiber, ST fiber, opticalCON DUO, opticalCON QUAD"). For an MTP
# this replaces the box-end-only extension above; a TAC keeps it as it is.
#
# Where an MTP's end meets ports - a processor's outputs, or boxes' inputs
# - it plugs into ONE MTP breakout there, and a patch cable runs from the
# breakout to each output or input. The breakouts and the patch cables are
# never stored as things of their own: they are read off the runs
# (mtp_breakout_ends), so they come the moment an MTP is patched, go with
# its last run, and follow a change of type, every time. What is stored is
# what the person sets:
#   cable['breakouts'] = {'processor': 'LC duplex', 'box': 'LC duplex'}
#       what each end's breakout turns the MTP into (MTP_BREAKOUT_CONNECTORS,
#       LC duplex first), written when the MTP first has an end at ports
#       (settle_mtp_breakouts; an older show's MTPs get it on open, said);
#   link['extension'] = {kind: 'patch', ft?}
#       the box end's patch cable length, per link (the extension record a
#       TAC uses, so every reader of it reads this one too);
#   link['processorExtension'] = {kind: 'patch', ft?}
#       the processor end's, per link, where its run starts on an MTP.
# An END: the processor end is one breakout per MTP and processor location
# (one MTP whose strands come from several outputs, of one processor or
# several at one place, plugs into one breakout there); the box end one per
# MTP and box location - a breakout sits where its boxes are, so one MTP
# whose box legs go to two locations needs one at each. Where an MTP meets
# another fiber at a barrel there is no breakout: two MTPs meet on a coupler,
# and an MTP meeting a TAC or an opticalCON meets it on the hybrid barrel
# the barrel record already counts (fiber_barrel_join), which is the piece
# that turns the MTP into the other fiber's plugs there.
MTP_BREAKOUT_CONNECTORS = ('LC duplex', 'ST', 'opticalCON DUO',
                           'opticalCON QUAD')
MTP_BREAKOUT_DEFAULT = MTP_BREAKOUT_CONNECTORS[0]
MTP_ENDS = ('processor', 'box')
PROCESSOR_EXTENSION = 'processorExtension'
# A signal end's patch cable length off an MTP breakout, on that end's
# record: signal['from'] = {place, device?, port?, patchFt?}.
MTP_SIGNAL_PATCH = 'patchFt'


def mtp_patch_record(raw):
    """An MTP patch cable's stored record: {kind: 'patch', ft?}."""
    rec = {'kind': 'patch'}
    ft = _cable_ft((raw or {}).get('ft')) if isinstance(raw, dict) else None
    if ft is not None:
        rec['ft'] = ft
    return rec


def mtp_breakout_to(cable, end):
    """What one end's MTP breakout turns the MTP into: 'LC duplex' unless
    another was picked."""
    picked = ((cable or {}).get('breakouts') or {}).get(end) \
        if isinstance((cable or {}).get('breakouts'), dict) else None
    return picked if picked in MTP_BREAKOUT_CONNECTORS else MTP_BREAKOUT_DEFAULT


def check_mtp_breakouts(body, cable):
    """Why a {processor?, box?} pick of breakout connectors cannot be
    stored on `cable`, or None."""
    if (cable or {}).get('kind') != 'mtp':
        return i18n.say('Only an MTP has MTP breakouts.')
    if not isinstance(body, dict) or not body \
            or any(k not in MTP_ENDS for k in body):
        return 'breakouts must be {processor, box}.'
    for end, value in body.items():
        if value not in MTP_BREAKOUT_CONNECTORS:
            return i18n.say('An MTP breakout turns the MTP into {connectors} or {last}.',
                            connectors=', '.join(MTP_BREAKOUT_CONNECTORS[:-1]), last=MTP_BREAKOUT_CONNECTORS[-1])
    return None


def store_mtp_breakouts(cable, body):
    """Write a checked pick onto the MTP: both ends always stored."""
    cable['breakouts'] = {end: body.get(end, mtp_breakout_to(cable, end))
                          for end in MTP_ENDS}


def mtp_breakout_ends(project, boxes=None):
    """Every MTP breakout of the show, read off its runs (the rules above),
    in tree order: [{cable, end, at, connector, links: [(box id, key)],
    signals: [(signal id, 'from' | 'to')], patches: [[item, ...]]}].
    `at` is the location (a processor's beachId at the processor end, a
    box's at the box end, a signal's place at its own end), None where none
    is set; `links` are the box runs whose patch cable plugs in there, and
    `signals` the signals' ends (owner, 2026-12-24: an MTP can never plug
    straight into anything, so a signal riding one gets the same: its start
    meets the MTP's processor end breakout at the same place, its finish
    the box end one, else each has one of its own). `patches` are the
    patch cables, each the items ('link', box id, key) or ('signal', id,
    side) it carries (mtp_patch_groups). A run whose output was taken off
    it (Fiber Plan) has nothing at its processor end. The page's twin is
    app-fiber.js fiberMtpEnds."""
    if not isinstance(project, dict):
        return []
    cables = {c.get('id'): c for c in show_fiber_cables(project)
              if isinstance(c, dict) and c.get('kind') == 'mtp'}
    if not cables:
        return []
    if boxes is None:
        boxes = fiber_box_index(project.get('processors') or [],
                                project=project)
    procs = {p.get('id'): p for p in project.get('processors') or []
             if isinstance(p, dict)}
    index = _legs_of(boxes)
    groups = {}

    def put(cable_id, end, at, item):
        k = (cable_id, end, at)
        if k not in groups:
            groups[k] = {'cable': cable_id, 'end': end, 'at': at,
                         'connector': mtp_breakout_to(cables[cable_id], end),
                         'links': [], 'signals': [], '_items': []}
        g = groups[k]
        if item['ref'][0] == 'link':
            g['links'].append(item['ref'][1:])
        else:
            g['signals'].append(item['ref'][1:])
        g['_items'].append(item)

    for bid, entry in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        links = resolved_fiber_links(entry['raw'])
        for key in entry['res'].get('fiberLinkKeys') or list(links):
            link = links.get(key)
            if not link or not link.get('cable'):
                continue
            legs = fiber_link_legs(link, index)
            if not legs:
                continue
            ref = ('link', bid, key)
            if legs[0]['cable'] in cables \
                    and not fiber_run_output_off(legs, index):
                at = (procs.get(entry['procId']) or {}).get('beachId') or None
                put(legs[0]['cable'], 'processor', at,
                    {'ref': ref, 'dev': f'proc:{entry["procId"]}',
                     'strands': list(legs[0]['strands'])})
            if link['cable'] in cables:
                put(link['cable'], 'box', entry['raw'].get('beachId') or None,
                    {'ref': ref, 'dev': f'box:{bid}',
                     'strands': list(link['strands'])})
    for signal in resolved_fiber_signals(project):
        legs = signal['legs']
        if not legs:
            continue
        for side, end, leg in (('from', 'processor', legs[0]),
                               ('to', 'box', legs[-1])):
            if leg['cable'] not in cables:
                continue
            spot = signal[side]
            dev = spot.get('device') or spot.get('place') or signal['id']
            put(leg['cable'], end, spot.get('place') or None,
                {'ref': ('signal', signal['id'], side), 'dev': f'sig:{dev}',
                 'strands': list(leg['strands'])})
    out = []
    for g in groups.values():
        g['patches'] = [[i['ref'] for i in grp] for grp in
                        mtp_patch_groups(g.pop('_items'), g['connector'])]
        out.append(g)
    return out


# THE PATCH CABLES of one MTP end (owner's go, 2026-12-24: "one QUAD carries
# two links"): a patch cable for every link or signal end, except off an
# opticalCON QUAD breakout, where one QUAD patch cable carries four strands
# - two duplex links, or up to four BiDi ones - to ONE device: the links
# going to the same box (the box end) or from the same processor (the
# processor end), or a signal's ends at the same gear, are paired in the
# order of their strands on the MTP, each onto the first QUAD cable of
# theirs with room for it. An opticalCON DUO, LC duplex or ST breakout
# takes one patch cable per link.
MTP_QUAD_STRANDS = 4


def mtp_patch_groups(items, connector):
    """The patch cables for `items` ({dev, strands}) off a breakout to
    `connector`: [[item, ...]], in the order of their first strands."""
    order = sorted(items, key=lambda i: min(i['strands'] or [0]))
    if connector != 'opticalCON QUAD':
        return [[i] for i in order]
    out = []
    for item in order:
        need = max(1, len(item['strands']))
        spot = next((grp for grp in out if grp[0]['dev'] == item['dev']
                     and sum(max(1, len(i['strands'])) for i in grp) + need
                     <= MTP_QUAD_STRANDS), None)
        if spot is None:
            out.append([item])
        else:
            spot.append(item)
    return out


def mtp_ends_count(ends, cable_id=None):
    """(breakouts, patch cables) among `ends`, of one MTP or all."""
    mine = [e for e in ends if cable_id is None or e['cable'] == cable_id]
    return len(mine), sum(len(e['patches']) for e in mine)


def mtp_ends_words(breakouts, patches):
    """"2 MTP breakouts and 6 patch cables"."""
    return i18n.say('{a} and {b}', a=i18n.sayn('{n} MTP breakout', '{n} MTP breakouts', breakouts),
                    b=i18n.sayn('{n} patch cable', '{n} patch cables', patches))


def settle_mtp_breakouts(project, boxes=None):
    """Hold the MTP ends to the rules above, on every change and every open:
    - an MTP with an end at ports and no `breakouts` gets them, each end
      MTP to LC duplex (the owner's default); its box-end fan-out or patch
      from before stays as that link's patch cable, its length kept: a
      fan-out off an MTP was the one piece between the MTP and the box,
      which is now the breakout and the patch cable, and the length typed
      for it is the run to the box, the patch cable's (its ends' connector
      words go: the breakout's connector is the MTP's own setting now);
    - every MTP box leg's extension is a patch cable, {kind: 'patch', ft?};
    - a processor end length stays only on a run that starts on an MTP;
    - a cable that is not an MTP keeps no `breakouts`.
    Returns what it added: {'added': [{cable, name, breakouts, patches}],
    'converted': [{box, key, cable}]} - empty lists where nothing changed.
    Idempotent."""
    out = {'added': [], 'converted': []}
    if not isinstance(project, dict):
        return out
    cables = {c.get('id'): c for c in show_fiber_cables(project)
              if isinstance(c, dict)}
    if not cables:
        return out
    if boxes is None:
        boxes = fiber_box_index(project.get('processors') or [],
                                project=project)
    ends = mtp_breakout_ends(project, boxes)
    with_ends = {e['cable'] for e in ends}
    starts = {(bid, key) for e in ends if e['end'] == 'processor'
              for bid, key in e['links']}
    signal_ends = {ref for e in ends for ref in e['signals']}
    fresh = set()
    for cid, cable in cables.items():
        if cable.get('kind') != 'mtp':
            cable.pop('breakouts', None)
            continue
        if 'breakouts' in cable:
            store_mtp_breakouts(cable, {})
        elif cid in with_ends:
            cable['breakouts'] = {end: MTP_BREAKOUT_DEFAULT for end in MTP_ENDS}
            fresh.add(cid)
    for bid, entry in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        links = entry['raw'].get('fiberLinks')
        if not isinstance(links, dict):
            continue
        for key, link in links.items():
            if not isinstance(link, dict) or not link.get('cable'):
                continue
            if PROCESSOR_EXTENSION in link and (bid, key) not in starts:
                link.pop(PROCESSOR_EXTENSION)
            cable = cables.get(link['cable']) or {}
            if cable.get('kind') != 'mtp' or 'extension' not in link:
                continue
            old = link['extension'] if isinstance(link['extension'],
                                                  dict) else {}
            if old.get('kind') == 'fanout':
                out['converted'].append({'box': bid, 'key': key,
                                         'cable': link['cable']})
            rec = mtp_patch_record(old)
            if rec != link['extension']:
                link['extension'] = rec
    # a signal end's patch cable length stays only where it meets an MTP
    for signal in project.get('fiberSignals') or []:
        for side in FIBER_SIGNAL_ENDS:
            spot = signal.get(side) if isinstance(signal, dict) else None
            if isinstance(spot, dict) and MTP_SIGNAL_PATCH in spot \
                    and (signal.get('id'), side) not in signal_ends:
                spot.pop(MTP_SIGNAL_PATCH)
    for cid in fresh:
        n, patches = mtp_ends_count(ends, cid)
        out['added'].append({'cable': cid, 'name': cables[cid].get('name'),
                             'breakouts': n, 'patches': patches})
    return out


def mtp_breakouts_note(report):
    """What an open says of the MTP ends it added (settle_mtp_breakouts),
    '' where it added none."""
    added = report.get('added') or []
    if not added:
        return ''
    n = sum(a['breakouts'] for a in added)
    patches = sum(a['patches'] for a in added)
    names = [a['name'] for a in added if a.get('name')]
    said = {'gear': mtp_ends_words(n, patches), 'names': ', '.join(names)}
    text = i18n.sayn(
        'An MTP cannot plug straight into a processor or a box, so {gear} were added to this MTP ({names}), '
        'each breakout MTP to LC duplex. Change the connector or the lengths on the fiber.',
        'An MTP cannot plug straight into a processor or a box, so {gear} were added to these {n} MTPs '
        '({names}), each breakout MTP to LC duplex. Change the connector or the lengths on the fiber.',
        len(added), **said) if names else i18n.sayn(
        'An MTP cannot plug straight into a processor or a box, so {gear} were added to this MTP, '
        'each breakout MTP to LC duplex. Change the connector or the lengths on the fiber.',
        'An MTP cannot plug straight into a processor or a box, so {gear} were added to these {n} MTPs, '
        'each breakout MTP to LC duplex. Change the connector or the lengths on the fiber.',
        len(added), gear=said['gear'])
    conv = report.get('converted') or []
    if conv:
        text = i18n.say_all([text, i18n.sayn(
            '{n} fan-out at the box is now its link’s patch cable, the length kept.',
            '{n} fan-outs at the box are now their links’ patch cables, the length kept.', len(conv))])
    return text


def _fiber_link(raw):
    """One stored link, shaped: {cable, strands: [int, ...], extension?,
    patched?} - or a copper link, {copper: 'Cat6A', ft?, name?} - else
    None."""
    if not isinstance(raw, dict):
        return None
    if 'copper' in raw:
        if raw.get('copper') not in dict(COPPER_LINK_KINDS):
            return None
        link = {'copper': raw['copper']}
        ft = _cable_ft(raw.get('ft'))
        if ft is not None:
            link['ft'] = ft
        name = raw.get('name')
        if isinstance(name, str) and name.strip():
            link['name'] = name.strip()
        return link
    cable = raw.get('cable')
    strands = raw.get('strands')
    if not isinstance(cable, str) or not cable or not isinstance(strands,
                                                                 list):
        return None
    out = []
    for s in strands:
        if isinstance(s, bool) or not isinstance(s, int):
            return None
        out.append(s)
    link = {'cable': cable, 'strands': out}
    ext = _fiber_extension(raw.get('extension'))
    if ext:
        link['extension'] = ext
    if isinstance(raw.get(PROCESSOR_EXTENSION), dict):
        link[PROCESSOR_EXTENSION] = mtp_patch_record(raw[PROCESSOR_EXTENSION])
    patched = fiber_link_patched(raw)
    if any(patched.values()):
        link['patched'] = patched
    return link


def _fiber_leg(raw, at=True):
    """One earlier leg of a run, shaped: {cable, strands, at, patched?} -
    else None. `at` False reads a leg with no barrel after it (a signal's
    last), which then carries no `at`."""
    if not isinstance(raw, dict):
        return None
    cable, strands = raw.get('cable'), raw.get('strands')
    if not isinstance(cable, str) or not cable or not isinstance(strands, list) \
            or any(isinstance(s, bool) or not isinstance(s, int) for s in strands):
        return None
    leg = {'cable': cable, 'strands': list(strands)}
    if at:
        where = raw.get('at')
        if not isinstance(where, str) or not where:
            return None
        leg['at'] = where
    patched = fiber_link_patched(raw)
    if any(patched.values()):
        leg['patched'] = patched
    return leg


# ── The Fiber Plan's barrels: the one barrel record ─────────────────────
#
# The Fiber Plan tab (app-fiber-plan.js) keeps the show's barrels, and they
# are the ONE barrel record (owner, 2026-12-20):
#
#   project['fiberPlan'] = {
#     barrels:   [{id, from, to | None, beachId | None, fromStrands?,
#                  toStart?, name?}],
#     ends:      [{out, cable, strands}],   <- an output on a fiber's end
#     autoPatch: {on, mode},
#     patched:   {cableId: {'processor': [n], 'breakout': [n]}}}
#
# A barrel at a location (beachId) joins fiber `from` (the processor side)
# to fiber `to` (the box side): strand fromStrands[i] of `from` meets the i-th
# strand of `to` from toStart on (toStart 1, and strands 1 up where
# fromStrands is not given), each fiber by its own strand numbers: an 8
# fiber MTP's fifth is 9 (fiber_barrel_lands). `to` None is an open barrel:
# a fiber's far end let go at a location with nothing on from it yet, its
# fromStrands the strands that end there. PUT /api/project/fiber-plan checks them (routes_project).
#
# A box's link names only its BOX LEG, the fiber that lands on the box. The
# legs before it are read back through the barrels whose `to` is that
# fiber, strand by strand (fiber_link_legs, with a FiberLegIndex), so every
# reader - the Strands window, the phone patch page, the binder, the pull
# list - reads the same run the tab draws. A run takes each cable once.
#
# A leg before a barrel is checked off on the phone by its strands: the
# strands of a fiber checked at its end toward the processor or toward the
# box (`patched`). A check belongs to the strand that was plugged in, so it
# stays off a strand the leg has moved to, and settle_fiber lets go of a
# check on a strand no leg before a barrel holds.
FIBER_PLAN_KEY = 'fiberPlan'
# The holder key fiber_strands_taken gives a barrel's own strands of its
# `from` fiber where no run on them is patched through to a box yet.
FIBER_BARREL_HOLDER = '#barrel'


def fiber_plan_record(project):
    """The show's Fiber Plan record (a dict), else None - an older planner's
    copy (fiber_plan_is_old) is not one."""
    plan = (project or {}).get(FIBER_PLAN_KEY) if isinstance(project,
                                                             dict) else None
    if not isinstance(plan, dict) or fiber_plan_is_old(plan):
        return None
    return plan


def fiber_plan_barrels(project):
    """The barrel records as stored (open ones too), each a dict with an id
    and a `from`: changing one changes the show."""
    plan = fiber_plan_record(project)
    raw = plan.get('barrels') if plan else None
    return [b for b in raw if isinstance(b, dict) and isinstance(
        b.get('id'), str) and isinstance(b.get('from'), str)] \
        if isinstance(raw, list) else []


def fiber_barrel_start(bar):
    """Where a barrel's first strand lands on its `to` fiber."""
    n = (bar or {}).get('toStart')
    return n if isinstance(n, int) and not isinstance(n, bool) and n > 1 \
        else 1


def _barrel_rows(bar, to_cable):
    """The strands of `to` a barrel may land on: from its first to the
    fiber's last, by the fiber's own numbers."""
    start = fiber_barrel_start(bar)
    have = fiber_cable_positions(to_cable)
    return have[have.index(start):] if start in have else [start]


def fiber_barrel_map(bar, to_cable, from_cable=None):
    """A barrel's strands: [i] is the `from` fiber's strand that meets
    strand fiber_barrel_lands(...)[i] of `to`. An open barrel's are the
    strands that end at it. The page's twin is fiberBarrelMap."""
    bar = bar or {}
    given = bar.get('fromStrands')
    given = [s for s in given if isinstance(s, int)
             and not isinstance(s, bool)] if isinstance(given, list) else []
    if not bar.get('to'):
        return given
    n = len(_barrel_rows(bar, to_cable))
    if given:
        return given[:n]
    if (from_cable or {}).get('kind') == 'mtp' \
            and fiber_cable_strand_count(from_cable) == 8:
        return list(MTP_BASE8_POSITIONS[:n])
    return list(range(1, n + 1))


def fiber_barrel_lands(bar, to_cable, from_cable=None):
    """The strands of `to` a barrel's strands (fiber_barrel_map) meet, one
    for each. The page's twin is fiberBarrelLands."""
    return _barrel_rows(bar, to_cable)[
        :len(fiber_barrel_map(bar, to_cable, from_cable))]


def fiber_plan_strands_on(project, cable_id):
    """The strands of a fiber the Fiber Plan names itself: its outputs'
    ends, and where a barrel starts to land on it."""
    out = {fiber_barrel_start(bar) for bar in fiber_plan_barrels(project)
           if bar.get('to') == cable_id}
    for end in (fiber_plan_record(project) or {}).get('ends') or []:
        if isinstance(end, dict) and end.get('cable') == cable_id:
            out.update(s for s in end.get('strands') or []
                       if isinstance(s, int))
    return out


# An output taken off a run that still reaches its box (Just this jump on
# the Fiber Plan tab) is a record among the plan's `ends`, under this and
# the output's name: a box's link alone says "this output, through to this
# box". Nothing is plugged into those strands' processor end. The page's
# twin is fiber-strands.js FIBER_LIFTED.
FIBER_LIFTED = 'open:'


def fiber_end_lifted(end):
    """Whether one of the plan's `ends` says its output is off its run."""
    return isinstance(end, dict) and isinstance(end.get('out'), str) \
        and end['out'].startswith(FIBER_LIFTED)


def fiber_end_output(end):
    """The output one of the plan's `ends` is about."""
    out = end.get('out') if isinstance(end, dict) else None
    return out[len(FIBER_LIFTED):] if fiber_end_lifted(end) else out


def fiber_lifted_ends(project):
    """The plan's records of outputs taken off their runs."""
    return [e for e in (fiber_plan_record(project) or {}).get('ends') or []
            if fiber_end_lifted(e) and isinstance(e.get('cable'), str)
            and isinstance(e.get('strands'), list)]


def fiber_run_output_off(legs, index):
    """Whether a run's output is off it: `legs` from fiber_link_legs,
    `index` the FiberLegIndex they were read through. The page's twin is
    fiberRunOutputOff."""
    return bool(legs) and index is not None and any(
        (legs[0].get('cable'), s) in index.lifted
        for s in legs[0].get('strands') or [])


class FiberLegIndex:
    """What every run reads its legs through: the barrels by the fiber they
    run into, the checks on legs before a barrel, and the strands an output
    was taken off (`lifted`). Built from the show as it is; build another
    after a barrel changes."""

    def __init__(self, project=None):
        self.project = project if isinstance(project, dict) else None
        self.cables = {c.get('id'): c for c in show_fiber_cables(project)
                       if isinstance(c, dict) and c.get('id')}
        self.barrels = []
        self.into = {}
        self.lifted = {(e['cable'], s) for e in fiber_lifted_ends(project)
                       for s in e['strands']}
        for bar in fiber_plan_barrels(project):
            if bar['from'] not in self.cables:
                continue
            to = bar.get('to')
            if to is not None and (to not in self.cables or to == bar['from']):
                continue
            self.barrels.append(bar)
            if to is None:
                continue
            near = self.cables[bar['from']]
            self.into.setdefault(to, []).append(
                (bar, fiber_barrel_map(bar, self.cables[to], near),
                 fiber_barrel_lands(bar, self.cables[to], near)))
        plan = fiber_plan_record(project)
        patched = (plan or {}).get('patched')
        self.patched = patched if isinstance(patched, dict) else {}

    def back(self, cable_id, strands):
        """The leg before `strands` of fiber `cable_id`: {cable, strands,
        at, barrels} where every strand runs back through a barrel onto one
        fiber, else None. The page's twin is fiberLegBack."""
        hits = self.into.get(cable_id) or []
        if not hits or not strands:
            return None
        src, at, out, bars = None, None, [], []
        for s in strands:
            hit = next((h for h in hits if s in h[2]), None)
            if hit is None:
                return None
            bar, mapping, lands = hit
            if src is None:
                src, at = bar['from'], bar.get('beachId') or None
            elif bar['from'] != src:
                return None
            out.append(mapping[lands.index(s)])
            if bar['id'] not in bars:
                bars.append(bar['id'])
        return {'cable': src, 'strands': out, 'at': at, 'barrels': bars}

    def leg_patched(self, cable_id, strands):
        """Which ends of a leg before a barrel are checked: every strand of
        it, at that end."""
        rec = self.patched.get(cable_id)
        rec = rec if isinstance(rec, dict) else {}
        out = {}
        for end in FIBER_LINK_ENDS:
            have = rec.get(end) if isinstance(rec.get(end), list) else []
            out[end] = bool(strands) and all(s in have for s in strands)
        return out


def fiber_leg_index(project):
    """The show's FiberLegIndex."""
    return FiberLegIndex(project)


def _next_barrel_id(barrels):
    """The Fiber Plan's next barrel id: bar<N>, N past the list's length and
    every id it holds (app-fiber-plan.js does the same)."""
    ids = {b.get('id') for b in barrels if isinstance(b, dict)}
    n = len(barrels) + 1
    while f'bar{n}' in ids:
        n += 1
    return f'bar{n}'


def add_run_barrels(project, legs):
    """Lay a run's legs as Fiber Plan barrels: each leg but the last joins
    the next at its `at` - leg i's strands, in order, onto leg i + 1's. The
    next leg's strands in a row (3, 4) are one barrel; a gap starts another
    (toStart). A barrel that already joins the same strands there is used
    as it is. Returns (ids of the barrels made, None), or ([], why) with
    nothing changed: a strand another barrel already joins differently.
    Each leg's checks (`patched`) become the Fiber Plan's checks."""
    if not isinstance(project, dict):
        return [], i18n.say('There is no show.')
    plan = project.get(FIBER_PLAN_KEY)
    if plan is not None and fiber_plan_record(project) is None:
        return [], i18n.say('The show holds an older fiber plan that is not in yet.')
    plan = dict(plan or {})
    barrels = [dict(b) for b in plan.get('barrels') or []
               if isinstance(b, dict)]
    cables = {c.get('id'): c for c in show_fiber_cables(project)
              if isinstance(c, dict)}
    made = []

    def joined(cable_id):
        """{to strand: (barrel, from strand)} of fiber `cable_id`, and the
        from strands every barrel off each fiber takes."""
        into, off = {}, {}
        for bar in barrels:
            if bar.get('from') not in cables:
                continue
            to, near = cables.get(bar.get('to')), cables[bar['from']]
            mapping = fiber_barrel_map(bar, to, near)
            off.setdefault(bar['from'], set()).update(mapping)
            if bar.get('to') == cable_id and to is not None:
                for t, s in zip(fiber_barrel_lands(bar, to, near), mapping):
                    into[t] = (bar, s)
        return into, off

    def follows(t, last, cable_id):
        """Whether strand `t` is the one after `last` on a fiber."""
        have = fiber_cable_positions(cables[cable_id])
        return last in have and have[have.index(last) + 1:][:1] == [t]

    for i in range(len(legs) - 1):
        near, far = legs[i], legs[i + 1]
        if near.get('cable') not in cables or far.get('cable') not in cables \
                or near['cable'] == far['cable'] \
                or len(near.get('strands') or []) != len(
                    far.get('strands') or []):
            return [], i18n.say('A leg of the run is not on a fiber of the show.')
        into, off = joined(far['cable'])
        pairs = list(zip(far['strands'], near['strands']))
        fresh = []
        for t, s in pairs:
            have = into.get(t)
            if have is not None:
                if have[0]['from'] != near['cable'] or have[1] != s:
                    return [], i18n.say('{cable} strand {n} is joined to another strand already.', n=t,
                                        cable=cables[far['cable']].get('name') or i18n.say('A fiber'))
                continue
            if s in off.get(near['cable'], set()):
                return [], i18n.say('{cable} strand {n} goes to another barrel already.', n=s,
                                    cable=cables[near['cable']].get('name') or i18n.say('A fiber'))
            fresh.append((t, s))
        fresh.sort()
        block = []
        for t, s in fresh + [(None, None)]:
            if block and (t is None or not follows(t, block[-1][0],
                                                   far['cable'])):
                bar = {'id': _next_barrel_id(barrels), 'from': near['cable'],
                       'to': far['cable'], 'beachId': near.get('at') or None,
                       'fromStrands': [x[1] for x in block]}
                if block[0][0] > 1:
                    bar['toStart'] = block[0][0]
                barrels.append(bar)
                made.append(bar['id'])
                block = []
            if t is not None:
                block.append((t, s))
    plan['barrels'] = barrels
    project[FIBER_PLAN_KEY] = plan
    for leg in legs[:-1]:
        patched = fiber_link_patched(leg)
        if any(patched.values()):
            set_leg_checks(project, leg['cable'], list(leg['strands']),
                           patched)
    return made, None


def migrate_fiber_via(project):
    """A box link saved this week with its legs before a barrel on the link
    (`via`, never shipped) has them laid as Fiber Plan barrels instead, and
    the key goes, so its show opens as it was drawn. Idempotent: no `via`
    is left. Returns what could not come in, in words ([] for nothing)."""
    problems = []
    if not isinstance(project, dict):
        return problems
    for rec in _link_records(project.get('processors') or []):
        links = rec.get('fiberLinks')
        if not isinstance(links, dict):
            continue
        for key, link in links.items():
            if not isinstance(link, dict) or 'via' not in link:
                continue
            via = link.pop('via')
            legs = [_fiber_leg(leg) for leg in via] \
                if isinstance(via, list) else [None]
            box = _fiber_link(link)
            if not legs or any(leg is None for leg in legs) or not box \
                    or 'cable' not in box:
                problems.append(f'A run to {rec.get("name") or rec.get("id")}'
                                f' {key} could not keep its barrels.')
                continue
            _made, why = add_run_barrels(project, legs + [box])
            if why:
                problems.append(f'A run to {rec.get("name") or rec.get("id")}'
                                f' {key} could not keep its barrels: {why}')
    return problems


def fiber_output_links(boxes):
    """The box link each processor output feeds, by the Fiber Plan's name
    for the output: {out: (box id, link key)}. A card's output t is
    'proc:card:t', the backup unit's the same with ':b' (app-fiber-plan.js
    _fpModel); a link-host card's (a QD-S) are 'proc:card:p1' and ':b1'."""
    out = {}
    for bid, entry in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        res, base = entry['res'], f'{entry["procId"]}:{entry["cardId"]}'
        keys = res.get('fiberLinkKeys') or []
        first = res.get('trunkIndex')
        for key in keys:
            if bid == entry['cardId']:
                name = f'{base}:{key}'
            elif isinstance(first, int):
                name = f'{base}:{first + int(key[1:]) - 1}' \
                    + (':b' if key.startswith('b') else '')
            else:
                continue
            out.setdefault(name, (bid, key))
    return out


def _ends_apart(a, b):
    """Whether an output's strands and its link's on one fiber do not match:
    neither holds the other (a BiDi strand is one of its output's pair).
    The page's twin is app-fiber-plan.js _fpApart."""
    return not (set(a) <= set(b) or set(b) <= set(a))


def _plan_ends_with_legs(project):
    """Each output the Fiber Plan has on a fiber its box's run goes through:
    [(its end, the strands that run is on there)]."""
    plan = fiber_plan_record(project)
    ends = [e for e in (plan or {}).get('ends') or []
            if isinstance(e, dict) and isinstance(e.get('strands'), list)]
    if not ends:
        return []
    boxes = fiber_box_index((project or {}).get('processors') or [],
                            project=project)
    feeds, legs, out = fiber_output_links(boxes), _legs_of(boxes), []
    for e in ends:
        bid, key = feeds.get(e.get('out')) or (None, None)
        link = resolved_fiber_links(boxes[bid]['raw']).get(key) if bid else None
        strands = next((leg['strands'] for leg in fiber_link_legs(link, legs)
                        if leg['cable'] == e.get('cable')
                        and leg.get('strands')), None) if link else None
        if strands:
            out.append((e, list(strands)))
    return out


def fiber_ends_in_step(project):
    """The outputs that are on their link's own strands, before a request
    moves links: what follow_fiber_ends may take along."""
    return {(e['out'], e['cable']) for e, strands in _plan_ends_with_legs(project)
            if not _ends_apart(e['strands'], strands)}


def follow_fiber_ends(project, in_step):
    """A link moved to other strands of its fiber from outside the Fiber Plan
    tab (a strand marked bad, a swap, the Data tab) takes its output along,
    where the two were on the same strands before (`in_step`,
    fiber_ends_in_step) and no other output holds the new ones. Returns the
    outputs moved."""
    moves = [(e, strands) for e, strands in _plan_ends_with_legs(project)
             if (e['out'], e['cable']) in in_step
             and _ends_apart(e['strands'], strands)] if in_step else []
    while True:
        going = {e['out'] for e, _ in moves}
        held = {(e['cable'], s)
                for e in (fiber_plan_record(project) or {}).get('ends') or []
                if isinstance(e, dict) and e.get('out') not in going
                and not fiber_end_lifted(e)      # settle_lifted_ends moves it
                for s in e.get('strands') or []}
        stay = [m for m in moves
                if any((m[0]['cable'], s) in held for s in m[1])]
        if not stay:
            break
        moves = [m for m in moves if m not in stay]
    for e, strands in moves:
        e['strands'] = strands
    return [e['out'] for e, _ in moves]


def settle_lifted_ends(project):
    """Hold the records of outputs taken off their runs to those runs. Each
    is on the strands its run starts on, wherever they were moved to, and
    goes once its box is unpatched, its output is on a fiber again or another
    output is on those strands. The processor end of such a run is not
    checked off: nothing is plugged in there. Returns True where anything
    changed."""
    plan = fiber_plan_record(project)
    lifted = fiber_lifted_ends(project)
    if not lifted:
        return False
    boxes = fiber_box_index((project or {}).get('processors') or [],
                            project=project)
    feeds, legs = fiber_output_links(boxes), _legs_of(boxes)
    on = [e for e in plan['ends']
          if isinstance(e, dict) and not fiber_end_lifted(e)]
    outs = {e.get('out') for e in on}
    held = {(e.get('cable'), s) for e in on for s in e.get('strands') or []}
    gone, changed = [], False
    for e in lifted:
        out = fiber_end_output(e)
        bid, key = feeds.get(out) or (None, None)
        raw = resolved_fiber_links(boxes[bid]['raw']).get(key) if bid else None
        run = fiber_link_legs(raw, legs) if raw else []
        first = run[0] if run else {}
        strands = list(first.get('strands') or [])
        if out in outs or not strands \
                or any((first['cable'], s) in held for s in strands):
            gone.append(e)
            continue
        if (e['cable'], e['strands']) != (first['cable'], strands):
            e['cable'], e['strands'] = first['cable'], strands
            changed = True
        patched = fiber_link_patched(first)
        if patched['processor']:
            set_run_leg_patched(boxes, boxes[bid]['raw'], key, 0,
                                dict(patched, processor=False))
            changed = True
    if gone:
        plan['ends'] = [e for e in plan['ends'] if e not in gone]
    return bool(gone) or changed


def settle_bidi_ends(project, boxes=None):
    """A BiDi output is on ONE strand (owner, 2026-12-21: "How can it be on
    7 through 8? It's a bidi."): an output's end the Fiber Plan holds two
    strands for, whose link runs BiDi, keeps one. 1.8.0-beta.1 stored pairs
    there by mistake.

    It keeps the strand its own box input is on, on that same fiber, where
    no other output needs that strand once every pair is down to one; else
    the first strand of its pair. A Duplex end keeps its pair, and so does
    an output nothing hangs on, whose mode nobody can say. Idempotent.
    Returns what changed, [(out, cable id, strands before, strand kept)].
    """
    plan = fiber_plan_record(project)
    ends = [e for e in (plan or {}).get('ends') or []
            if isinstance(e, dict) and isinstance(e.get('strands'), list)]
    if not any(len(e['strands']) > 1 for e in ends):
        return []
    if boxes is None:
        boxes = fiber_box_index((project or {}).get('processors') or [],
                                project=project)
    feeds, legs = fiber_output_links(boxes), _legs_of(boxes)
    keep = {}                            # index of the end -> its strand
    for i, e in enumerate(ends):
        bid, key = feeds.get(e.get('out')) or (None, None)
        if len(e['strands']) < 2 or bid is None \
                or not fiber_link_bidi(boxes[bid]['raw'], key):
            continue
        link = resolved_fiber_links(boxes[bid]['raw']).get(key)
        own = next((leg['strands'][0]
                    for leg in fiber_link_legs(link, legs) if leg.get('strands')
                    and leg['cable'] == e.get('cable')), None) \
            if link and link.get('cable') else None
        keep[i] = own if own is not None else e['strands'][0]
    while True:
        needs = {}
        for i, e in enumerate(ends):
            for s in [keep[i]] if i in keep else e['strands']:
                needs.setdefault((e.get('cable'), s), []).append(i)
        back = [i for i, s in keep.items()
                if len(needs[(ends[i].get('cable'), s)]) > 1
                and s != ends[i]['strands'][0]]
        if not back:
            break
        for i in back:
            keep[i] = ends[i]['strands'][0]
    out = []
    for i, s in keep.items():
        out.append((ends[i]['out'], ends[i].get('cable'),
                    list(ends[i]['strands']), s))
        ends[i]['strands'] = [s]
    return out


def widen_fiber_ends(project, boxes, box_id, keys, signals=None):
    """The outputs feeding the links `keys` of a box just switched from BiDi
    to Duplex, each still on one strand of its own fiber, take their pair,
    in place. An output on its link's own run takes that run's strands. One
    alone on a fiber takes the strand beside its own, the next one or the
    one before, as a fresh drag onto that strand does (app-fiber-plan.js
    _fpStrandsFor): good, on nothing else, and no other link or output
    moves. Returns {key: why} for those with no such strand, unchanged.
    """
    ends = [e for e in (fiber_plan_record(project) or {}).get('ends') or []
            if isinstance(e, dict) and isinstance(e.get('strands'), list)
            and not fiber_end_lifted(e)]
    cables = {c.get('id'): c for c in show_fiber_cables(project)
              if isinstance(c, dict)}
    outs = {key: out for out, (bid, key) in fiber_output_links(boxes).items()
            if bid == box_id}
    links, legs = resolved_fiber_links(boxes[box_id]['raw']), _legs_of(boxes)
    runs = fiber_strands_taken(boxes, signals=signals)
    joined = {b['id'] for b in fiber_plan_barrels(project) if b.get('to')}
    stuck = {}
    for key in keys:
        e = next((x for x in ends if x.get('out') == outs.get(key)), None)
        cable = cables.get((e or {}).get('cable'))
        if cable is None or cable.get('kind') == CAT_SNAKE \
                or len(e['strands']) != 1:
            continue
        at, bad = e['strands'][0], fiber_bad_strands(cable)
        others = {s for x in ends if x is not e
                  and x.get('cable') == e['cable'] for s in x['strands']}
        first = (fiber_link_legs(links.get(key), legs) or [{}])[0]
        own = list(first.get('strands') or []) \
            if first.get('cable') == e['cable'] else []
        if at in own and len(own) == 2 and not others & set(own):
            e['strands'] = own
            continue
        # a barrel joins the far ends of the strands it takes, so an output
        # can be on one no run is on yet; an open barrel's are its own
        held = others | {s for (cid, s), who in runs.items()
                         if cid == e['cable'] and s != at
                         and not (who[1] == FIBER_BARREL_HOLDER
                                  and who[0] in joined)}
        row = fiber_cable_positions(cable)
        i = row.index(at) if at in row else -1
        near = (row[i + 1:i + 2] + (row[i - 1:i] if i > 0 else [])) \
            if i >= 0 else []
        other = next((s for s in near if s not in held and s not in bad), None)
        if at in bad:
            stuck[key] = i18n.say('strand {strand} on {fiber} is bad', strand=_strand_said(at, cable),
                                  fiber=cable.get('name') or i18n.say('its fiber'))
        elif other is None:
            stuck[key] = i18n.say(
                'no strand beside {strand} on {fiber} is free for its output, and a Duplex link takes two',
                strand=_strand_said(at, cable), fiber=cable.get('name') or i18n.say('its fiber'))
        else:
            e['strands'] = sorted((at, other), key=row.index)
    return stuck


def bidi_ends_words(project, moves):
    """settle_bidi_ends' repairs in plain words, for the log."""
    names = {c.get('id'): c.get('name') for c in show_fiber_cables(project)
             if isinstance(c, dict)}
    return ' '.join(
        f'Output {out} runs BiDi, so it keeps strand {kept} of '
        f'{names.get(cable) or cable} (it was on '
        f'{" and ".join(str(s) for s in was)}).'
        for out, cable, was, kept in moves)


def settle_leg_checks(project, boxes=None):
    """Let go of every check on a strand no leg before a barrel holds at
    that end any more, and of a checks record that is not one. Returns True
    where anything changed."""
    plan = fiber_plan_record(project)
    if plan is None or 'patched' not in plan:
        return False
    if boxes is None:
        boxes = fiber_box_index((project or {}).get('processors') or [],
                                project=project)
    legs = _legs_of(boxes)
    held = set()
    for entry in boxes.values():
        for link in resolved_fiber_links(entry['raw']).values():
            for leg in fiber_link_legs(link, legs)[:-1]:
                held.update((leg['cable'], s) for s in leg['strands'])
    book = plan.get('patched')
    out = {}
    for cable_id, rec in (book.items() if isinstance(book, dict) else []):
        if not isinstance(rec, dict):
            continue
        kept = {}
        for end in FIBER_LINK_ENDS:
            have = rec.get(end) if isinstance(rec.get(end), list) else []
            have = sorted({s for s in have if isinstance(s, int)
                           and not isinstance(s, bool)
                           and (cable_id, s) in held})
            if have:
                kept[end] = have
        if kept:
            out[cable_id] = kept
    if out == book:
        return False
    if out:
        plan['patched'] = out
    else:
        plan.pop('patched', None)
    return True


class FiberBoxes(dict):
    """fiber_box_index's answer: the boxes by id, and the show they are in
    (`project`), so a run's legs before a barrel can be read from it."""
    project = None

    @property
    def legs(self):
        return FiberLegIndex(self.project)


def _legs_of(boxes):
    """The leg index a box index reads its runs through (none for a plain
    dict: each run is then its box leg alone)."""
    return boxes.legs if isinstance(boxes, FiberBoxes) else None


def fiber_link_legs(link, index=None):
    """The legs of a run, in order from where it starts: the legs a box
    link's fiber runs back to through the Fiber Plan's barrels (`index`, a
    FiberLegIndex), then its box leg (the link itself: its cable, strands
    and extension); or a signal's `legs`. [] for a copper link or none.

    Each leg before a barrel is {cable, strands, at, barrels, patched?}:
    `at` the location of the barrel joining it to the next leg, `barrels`
    their ids. Without an index a box link is its box leg alone. Every
    reader of a run's strands goes through this. The page's twin is
    fiberLinkLegs in fiber-strands.js."""
    if not isinstance(link, dict):
        return []
    if 'legs' in link:
        return [leg for leg in link.get('legs') or []
                if isinstance(leg, dict) and leg.get('cable')]
    if not link.get('cable'):
        return []
    out = [link]
    if index is None:
        return out
    seen = {link['cable']}
    cable, strands = link['cable'], list(link.get('strands') or [])
    while True:
        back = index.back(cable, strands)
        if back is None or back['cable'] in seen:
            break
        seen.add(back['cable'])
        patched = index.leg_patched(back['cable'], back['strands'])
        if any(patched.values()):
            back['patched'] = patched
        out.insert(0, back)
        cable, strands = back['cable'], back['strands']
    return out


# A link's two ends, checked off as they are patched: the processor's and
# the breakout box's. Stored only while one is checked. On an earlier leg
# of a run the same two words name its end toward the processor and its
# end toward the breakout box (the barrel's side).
FIBER_LINK_ENDS = ('processor', 'breakout')


def fiber_link_patched(link):
    """Which ends of a link are patched: {'processor': bool, 'breakout':
    bool}."""
    raw = (link or {}).get('patched')
    if not isinstance(raw, dict):
        raw = {}
    return {end: raw.get(end) is True for end in FIBER_LINK_ENDS}


def shown_fiber_links(cvt):
    """A box's links as the resolved tree carries them: each link on a
    cable always says which of its ends are patched."""
    out = resolved_fiber_links(cvt)
    for link in out.values():
        if 'cable' in link:
            link['patched'] = fiber_link_patched(link)
    return out


def resolved_fiber_links(cvt):
    """A box's links as every reader takes them - always a dict."""
    out = {}
    for key, raw in ((cvt or {}).get('fiberLinks') or {}).items():
        link = _fiber_link(raw)
        if link:
            out[str(key)] = link
    return out


def fiber_link_bidi(cvt, key=None):
    """Whether one link of a box runs BiDi: its own switch where it has
    one (`linkBidi`, per OPT - owner 2026-12-20: "need BiDi per OPT
    interface"), else the box's."""
    modes = (cvt or {}).get('linkBidi')
    if key is not None and isinstance(modes, dict) and key in modes:
        return bool(modes[key])
    return bool((cvt or {}).get('bidi'))


def fiber_link_need(cvt, cable=None, key=None):
    """Strands per link on this box: 1 with BiDi, else 2 - and one channel
    of a Cat snake (`cable`), whatever the box. With `key`, that link's own
    BiDi switch counts first."""
    if (cable or {}).get('kind') == CAT_SNAKE:
        return 1
    return 1 if fiber_link_bidi(cvt, key) else 2


def fiber_default_name(project, kind, skip=()):
    """The first free default name for a new cable of `kind`, show-wide:
    TAC A, TAC B ... and MTP A ... each on its own letters (the snakes'
    lettering), DUO 1, QUAD 1 ... numbered. `skip`: names already
    promised to cables about to be made."""
    taken = {(c.get('name') or '').strip() for c in show_fiber_cables(project)}
    taken.update(skip)
    prefix = _FIBER_NAME_PREFIX.get(kind, 'TAC ')
    if kind in FIBER_KIND_FIBERS:
        n = 1
        while f'{prefix}{n}' in taken:
            n += 1
        return f'{prefix}{n}'
    return _snake_letter_name(taken, prefix)


def fiber_name_is_default(name, kind):
    """Whether `name` is a name fiber_default_name gives a `kind` fiber
    ("TAC B", "MTP AA", "DUO 3"). Nothing records whether a name was
    typed, so a name of exactly that shape reads as the app's own; "TAC
    H5" or "SR TRUNK" were typed."""
    prefix = _FIBER_NAME_PREFIX.get(kind)
    if not prefix or not isinstance(name, str):
        return False
    tail = r'\d+' if kind in FIBER_KIND_FIBERS else r'[A-Z]+'
    return bool(re.fullmatch(rf'{re.escape(prefix)}{tail}', name.strip()))


def fiber_copy_name(project, kind, name, copper=None):
    """What a copy of a cable named `name` is called: the type's next free
    name where the app named the original (TAC B beside TAC A), else the
    next number on the typed one that no cable has, the way a copied screen
    is named ("Truss 2" gives "Truss 3", "SR" gives "SR 1")."""
    name = (name or '').strip()
    if kind == CAT_SNAKE:
        if not name or cat_snake_name_is_default(name, copper):
            return cat_snake_default_name(project, copper)
    elif not name or fiber_name_is_default(name, kind):
        return fiber_default_name(project, kind)
    taken = {(c.get('name') or '').strip().lower()
             for c in show_fiber_cables(project) if isinstance(c, dict)}
    while True:
        m = re.fullmatch(r'(.*?)([0-9]+)', name, re.S)
        name = f'{m.group(1)}{int(m.group(2)) + 1}' if m else f'{name} 1'
        if name.lower() not in taken:
            return name


def _link_records(processors):
    """Every raw record that can carry fiber links, in tree order: each
    link-host card (a QD-S - is_link_host), then each box."""
    for proc in processors or []:
        for slot in (proc or {}).get('slots') or []:
            card = (slot or {}).get('card')
            if not card:
                continue
            if card.get('id') and is_link_host(get_device(card.get('deviceId'))):
                yield card
            for cvt in card.get('cvts') or []:
                if cvt and cvt.get('id'):
                    yield cvt


def fiber_box_index(processors, resolved=None, project=None):
    """Every box, raw and resolved side by side, in tree order:
    {boxId: {'raw', 'res', 'procId', 'cardId', 'order'}}. A link-host card
    (a QD-S, cabled to its SQ200 on IN 1 / IN 2) is one more entry, ahead
    of its boxes and keyed by its card id - its links follow every rule a
    box's do. With the show (`project`) the answer reads each run's legs
    before a barrel from its Fiber Plan (FiberBoxes)."""
    if resolved is None:
        resolved = resolve_all(processors or [])
    raw_boxes = {rec['id']: rec for rec in _link_records(processors)}
    out = FiberBoxes()
    out.project = project if isinstance(project, dict) else None
    order = 0
    for rproc in resolved or []:
        for slot in rproc.get('slots') or []:
            card = (slot or {}).get('card')
            if card and card.get('linkHost') and card.get('id') in raw_boxes:
                out[card['id']] = {'raw': raw_boxes[card['id']], 'res': card,
                                   'procId': rproc.get('id'),
                                   'cardId': card['id'], 'order': order}
                order += 1
            for box in (card or {}).get('cvts') or []:
                raw = raw_boxes.get(box.get('id'))
                if raw is None:
                    continue
                out[box['id']] = {'raw': raw, 'res': box,
                                  'procId': rproc.get('id'),
                                  'cardId': card.get('id'), 'order': order}
                order += 1
    return out


def fiber_box_title(entry):
    res = (entry or {}).get('res') or {}
    return res.get('displayTitle') or (res.get('name') or '').strip() \
        or res.get('deviceName') or res.get('id') or 'a box'


def box_model_title(res):
    """A breakout box as the paper names it, its model before the name typed
    on it: "XD USR A" (app-pull-list.js pullBoxTitle)."""
    name = str(res.get('name') or '').strip()
    device = str(res.get('deviceName') or '').strip()
    if name and device and not name.lower().startswith(device.lower()):
        return f'{device} {name}'
    return res.get('displayTitle') or name or device or 'Breakout box'


def box_backup_ports(cvt_device):
    """The backup inputs a box's catalog entry documents - ['X2'] on a
    XD, ['OPT 2'] on a CVT10, ['OPT3', 'OPT4'] on a CVT4K-S - or
    [] where none is documented (the CVT8-5G, every Megapixel box): the
    backup processor feeds such a box's own twin instead. A link-host card
    reads the same field - ['IN 2'] on a QD-S."""
    return list(((cvt_device or {}).get('linkPorts') or {}).get('backup')
                or [])


# NETWORK SETTINGS (owner, 2026-11-09: "add to the processors the ability
# to IP addresses and that would be represented on the binder"). Each unit
# - a processor, and its backup unit when one is on - keeps its own IP,
# subnet mask, gateway and a short note, stored as typed:
#   proc['network'] = {ip, subnet, gateway, note}
#   proc['backupUnit']['network'] = {ip, subnet, gateway, note}
# and the show keeps one subnet and gateway every unit reads where its own
# is blank: project['network'] = {subnet, gateway}. A blank field is no
# key, and a unit with none is no `network` key at all, so a show that
# never met the feature stays byte for byte what it was. Nothing is
# checked here: an address that is not one is marked red in the field and
# printed as typed (network-ip.js reads them; nothing is ever refused).
NETWORK_UNIT_FIELDS = ('ip', 'subnet', 'gateway', 'note')
NETWORK_SHOW_FIELDS = ('subnet', 'gateway')
NETWORK_MAX_CHARS = 200


def network_of(node, fields=NETWORK_UNIT_FIELDS):
    """The network fields a stored node holds, in their stored shape:
    {field: text} for each non-blank text field, {} for none (a missing,
    broken or hand-edited entry reads as none)."""
    raw = (node or {}).get('network') if isinstance(node, dict) else None
    if not isinstance(raw, dict):
        return {}
    out = {}
    for key in fields:
        value = raw.get(key)
        if isinstance(value, str) and value.strip():
            out[key] = value.strip()
    return out


def set_network(node, patch, fields=NETWORK_UNIT_FIELDS):
    """Write a patch of network fields onto a stored node: each field named
    in `patch` is set to its text, trimmed, or taken away when blank or
    null; fields not named are kept. The `network` key goes with its last
    field. Returns the reason a patch cannot be taken (nothing written), or
    None."""
    if not isinstance(patch, dict):
        return 'Network settings must be an object.'
    unknown = [k for k in patch if k not in fields]
    if unknown:
        return f'Unknown network field: {unknown[0]}.'
    for key, value in patch.items():
        if value is not None and not isinstance(value, str):
            return f'The {key} must be text.'
        if isinstance(value, str) and len(value.strip()) > NETWORK_MAX_CHARS:
            return i18n.say('The {field} is longer than {n} characters.', field=key, n=NETWORK_MAX_CHARS)
    current = network_of(node, fields)
    for key, value in patch.items():
        text = (value or '').strip()
        if text:
            current[key] = text
        else:
            current.pop(key, None)
    if current:
        node['network'] = current
    else:
        node.pop('network', None)
    return None


def backup_unit_name(proc):
    """The backup unit's name: the one typed on it, else "<main> BU" - the
    main's name, or its model where nobody named it."""
    unit = (proc or {}).get('backupUnit')
    typed = (unit.get('name') or '').strip() \
        if isinstance(unit, dict) and isinstance(unit.get('name'), str) \
        else ''
    if typed:
        return typed
    main = ((proc or {}).get('name') or '').strip() \
        or (get_device((proc or {}).get('deviceId')) or {}).get('name') \
        or (proc or {}).get('id') or 'Processor'
    return f'{main} BU'


def _apply_backup_unit(processors, resolved):
    """Fill in each main's BACKUP UNIT on the resolved view.

    The owner (2026-09-25): "when we add backup processor it's just an
    option on the primary and then we are capable of naming but everything
    else is automatic". A backup unit is stored as nothing but its name
    (proc['backupUnit'] = {name}); it IS the main again - the same model,
    the same cards in the same slots, the same in-unit loops, each output
    backing up the main's same output - so it is derived here and never
    kept in step by hand. Its outputs land on the SAME boxes as the main's,
    on each box's documented backup input: every main box whose model
    names one (box_backup_ports - an XD's X2, a CVT10's OPT 2, a CVT4K-S's
    OPT 3 and 4) gains the backup link keys b1..bK, each taking its own
    fiber or copper. Every other box - a HELIOS's RS12 switch, an
    undocumented box - is not fed that way: the backup unit has its OWN
    twin of it (Megapixel: a backup HELIOS keeps its own switches), listed
    here as `boxes` so the paperwork counts it.

    Loops inside one unit - a NovaStar backupOf box, an SX40's XD B - are
    never folded into their near box: a loop's far box is its OWN box with
    its own links (the 1.4.0 beta did; the owner, after Brompton's manual:
    XD B "is its OWN box").
    """
    raw_by_id = {p.get('id'): p for p in processors or []
                 if isinstance(p, dict)}
    for rproc in resolved or []:
        raw = raw_by_id.get(rproc.get('id')) or {}
        if not isinstance(raw.get('backupUnit'), dict):
            continue
        twins = []
        for slot in rproc.get('slots') or []:
            card = slot.get('card')
            # A CARD CABLED TO ITS PROCESSOR TAKES THE BACKUP ITSELF: the
            # backup SQ200 feeds each QD-S's IN 2 (owner, 2026-09-28:
            # "Backup SQ200 is handled with the second port on the QDs"),
            # so the XDs behind it keep their X1 link only and nothing
            # binds to an XD's X2 in this rig.
            if card and card.get('linkHost') \
                    and box_backup_ports(get_device(card.get('deviceId'))):
                card['backupInputs'] = True
                card['fiberLinkKeys'] = fiber_link_keys(1, True)
                continue
            for box in (card or {}).get('cvts') or []:
                device = get_device(box.get('deviceId'))
                if box_backup_ports(device):
                    box['backupInputs'] = True
                    box['fiberLinkKeys'] = fiber_link_keys(box.get('trunksIn'),
                                                           True)
                    continue
                twins.append({'mirrorOf': box['id'],
                              'deviceId': box.get('deviceId'),
                              'deviceName': box.get('deviceName'),
                              'converterModel': box.get('converterModel')
                              or '',
                              'displayTitle': box.get('displayTitle'),
                              'trunkTitle': box.get('trunkTitle') or '',
                              'portCount': box.get('portCount'),
                              'cardId': (card or {}).get('id')})
        rproc['backupUnit'] = {'name': backup_unit_name(raw),
                               'typedName': (raw['backupUnit'].get('name')
                                             or '').strip()
                               if isinstance(raw['backupUnit'].get('name'),
                                             str) else '',
                               # its own IP, subnet, gateway and note
                               'network': network_of(raw['backupUnit']),
                               'boxes': twins}


def fiber_cables_in_use(project):
    """The ids of every cable some run names right now: any leg of a box's
    link (its box leg and the legs before a barrel) or of a signal, and
    every cable the Fiber Plan holds a barrel or an output on (owner,
    2026-12-20: unpatching the box must not delete a fiber the plan still
    runs through - the leftover barrels then read as open)."""
    used = set()
    plan = fiber_plan_record(project)
    if plan:
        for b in fiber_plan_barrels(project):
            for k in ('from', 'to'):
                if isinstance(b.get(k), str):
                    used.add(b[k])
        for e in plan.get('ends') or []:
            # (one an output was taken off is held by its run, below)
            if isinstance(e, dict) and isinstance(e.get('cable'), str) \
                    and not fiber_end_lifted(e):
                used.add(e['cable'])
    legs = FiberLegIndex(project)
    for rec in _link_records((project or {}).get('processors') or []):
        for link in resolved_fiber_links(rec).values():
            used.update(leg['cable'] for leg in fiber_link_legs(link, legs))
    for signal in resolved_fiber_signals(project):
        used.update(leg['cable'] for leg in signal['legs'])
    return used


def fiber_strands_taken(boxes, skip=None, signals=None):
    """{(cableId, strand): (owner, key, leg)} over every leg of the show's
    runs: a box's link (owner the box id, key the link key) and a signal
    (owner the signal id, key None), `leg` its index in fiber_link_legs
    (a box link's legs before a barrel read from the Fiber Plan where
    `boxes` is a FiberBoxes). One run (`skip` = (owner, key)) is left out.
    Box links come first, in tree order, then the signals in their order,
    so nothing can take a strand any of them holds. Last, the strands a
    Fiber Plan barrel takes of its `from` fiber that no run holds yet
    (open barrels' too): (barrel id, FIBER_BARREL_HOLDER, 0), so no link
    is put on a strand a barrel already joins."""
    taken = {}
    skip = tuple(skip)[:2] if skip else None
    legs = _legs_of(boxes)
    for bid, entry in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        for key, link in resolved_fiber_links(entry['raw']).items():
            if skip == (bid, key):
                continue
            for i, leg in enumerate(fiber_link_legs(link, legs)):
                for s in leg.get('strands') or []:
                    taken.setdefault((leg['cable'], s), (bid, key, i))
    for raw in signals or []:
        signal = _fiber_signal(raw)
        if signal is None or skip == (signal['id'], None):
            continue
        for i, leg in enumerate(signal['legs']):
            for s in leg['strands']:
                taken.setdefault((leg['cable'], s), (signal['id'], None, i))
    for bar in legs.barrels if legs is not None else []:
        if skip == (bar['id'], FIBER_BARREL_HOLDER):
            continue
        for s in fiber_barrel_map(bar, legs.cables.get(bar.get('to')),
                                  legs.cables.get(bar['from'])):
            taken.setdefault((bar['from'], s), (bar['id'], FIBER_BARREL_HOLDER,
                                                0))
    return taken


# BAD STRANDS (owner, 2026-12-16). What moves off one is ruled by the plug:
# a duplex one moves the link's whole pair to the next good pair and the
# partner is a spare; single plugs replace only the bad strand and its
# partner stays. An opticalCON and an MTP are duplex. A TAC is single, and
# can be set to duplex (its `duplex`), whatever its ends say (owner,
# 2026-12-17: "start them as non duplex ... just single strands"). The
# page's twin of these rules is
# static/js/fiber-strands.js; a test pins that the two agree.

def fiber_bad_strands(cable):
    """The cable's bad strands, sorted, each one it has - [] for none."""
    raw = (cable or {}).get('badStrands')
    if not isinstance(raw, list):
        return []
    have = fiber_cable_positions(cable)
    return sorted({s for s in raw if isinstance(s, int)
                   and not isinstance(s, bool) and s in have})


def _set_bad_strands(cable, bad):
    """Store the bad strands, no key with none."""
    if bad:
        cable['badStrands'] = sorted(bad)
    else:
        cable.pop('badStrands', None)


def fiber_plug_is_duplex(cable):
    """Whether a link's pair moves together on this cable: on an
    opticalCON and an MTP, and on a TAC set to duplex. A TAC's ends decide
    nothing."""
    kind = (cable or {}).get('kind')
    if kind == 'tac':
        return (cable or {}).get('duplex') is True
    return kind == 'mtp' or kind in FIBER_KIND_FIBERS


def fiber_strand_pairs(cable):
    """The cable's strands two by two, as they sit in a duplex plug: 1 and
    2, 3 and 4 ... by position, so an 8 fiber MTP's third pair is 9 and 10.
    An odd last strand is in none."""
    have = fiber_cable_positions(cable)
    return [have[i:i + 2] for i in range(0, len(have) - 1, 2)]


def fiber_good_free(cable, taken):
    """Every strand no link holds and nobody marked bad - the spares."""
    bad = set(fiber_bad_strands(cable))
    return [s for s in fiber_cable_positions(cable)
            if s not in bad and (cable.get('id'), s) not in taken]


def fiber_next_good_pair(cable, taken):
    """The lowest whole pair with both strands good and free, else None."""
    free = set(fiber_good_free(cable, taken))
    return next((list(p) for p in fiber_strand_pairs(cable)
                 if free.issuperset(p)), None)


def fiber_next_free(cable, taken, need):
    """The lowest `need` good strands of `cable` no link holds, else None -
    a whole pair first where the cable's plugs are duplex."""
    if need == 2 and fiber_plug_is_duplex(cable):
        pair = fiber_next_good_pair(cable, taken)
        if pair:
            return pair
    out = fiber_good_free(cable, taken)[:need]
    return out if len(out) == need else None


def _strand_words(n, cable):
    """A strand mid sentence: "3 Green", or "strand 3" where the cable
    reads in numbers."""
    name = fiber_strand_name(n, cable)
    return i18n.say('strand {n}', n=name) if name.isdigit() else _strand_said(n, cable)


def _strands_words(strands, cable):
    words = [_strand_words(s, cable) for s in strands]
    return functools.reduce(lambda a, b: i18n.say('{a} and {b}', a=a, b=b), words) if words else ''


# The words _cap starts a sentence with, for the list of texts.
_CAPPED = (i18n.say('Strand {n}'), i18n.say('The barrel at {place}'), i18n.say('A barrel'),
           i18n.say('The {kind} signal'))


def _cap(text):
    """TEXT as a sentence starts with it; a say() keeps its parts."""
    capped = text[:1].upper() + text[1:]
    if not isinstance(text, i18n.Said):
        return capped
    first = re.match(r'\{(\w+)\}', text.text)
    if not first:
        return i18n.say(_cap(str(text.text)), **text.values)
    was = text.values[first.group(1)]
    return i18n.say(text.text, **{**text.values, first.group(1): _cap(was) if isinstance(was, str) else was})


def fiber_link_words(boxes, box_id, key):
    """"XD A X1": a link by its box and the box's own port."""
    entry = boxes.get(box_id)
    device = get_device(((entry or {}).get('res') or {}).get('deviceId'))
    return i18n.put('{box} {input}', box=box_model_title((entry or {}).get('res') or {}), input=_link_said(key, device))


def fiber_signal_words(signal):
    """A signal mid sentence: its name, else "the SDI signal"."""
    signal = signal or {}
    name = (signal.get('name') or '').strip() if isinstance(
        signal.get('name'), str) else ''
    return name or i18n.say('the {kind} signal', kind=i18n.say(fiber_signal_type(signal.get('type'))['name']))


def _signal_by_id(signals, signal_id):
    return next((s for s in signals or [] if isinstance(s, dict)
                 and s.get('id') == signal_id), None)


def _barrel_by_id(boxes, bar_id):
    """A Fiber Plan barrel record of the show `boxes` reads, else None."""
    return next((b for b in fiber_plan_barrels(getattr(boxes, 'project', None))
                 if b['id'] == bar_id), None)


def fiber_run_words(boxes, owner, key, signals=None):
    """A run by what it is: a box's link ("XD A X1"), a signal, or a
    barrel's own strands ("the barrel at HL Truss")."""
    if key is None:
        return fiber_signal_words(_signal_by_id(signals, owner))
    if key == FIBER_BARREL_HOLDER:
        bar = _barrel_by_id(boxes, owner) or {}
        where = _beach_name(getattr(boxes, 'project', None),
                            bar.get('beachId')) if bar.get('beachId') else ''
        return i18n.say('the barrel at {place}', place=where) if where else i18n.say('a barrel')
    return fiber_link_words(boxes, owner, key)


def fiber_run_record(boxes, owner, key, signals=None):
    """The raw record a run is stored on: the box's (its link under
    fiberLinks[key]), the signal itself, or a Fiber Plan barrel."""
    if key is None:
        return _signal_by_id(signals, owner)
    if key == FIBER_BARREL_HOLDER:
        return _barrel_by_id(boxes, owner)
    return (boxes.get(owner) or {}).get('raw')


def fiber_run_legs(boxes, owner, key, raw=None, signals=None):
    """A run's legs as fiber_strands_taken numbers them: a box link's
    (its legs before a barrel read from the Fiber Plan), a signal's stored
    legs, or a barrel's one leg - its strands of its `from` fiber."""
    if raw is None:
        raw = fiber_run_record(boxes, owner, key, signals)
    if raw is None:
        return []
    if key is None:
        return [leg for leg in raw.get('legs') or [] if isinstance(leg, dict)]
    legs = _legs_of(boxes)
    if key == FIBER_BARREL_HOLDER:
        cables = legs.cables if legs is not None else {}
        return [{'cable': raw['from'], 'strands': fiber_barrel_map(
                     raw, cables.get(raw.get('to')), cables.get(raw['from'])),
                 'barrels': [raw['id']]}]
    return fiber_link_legs((raw.get('fiberLinks') or {}).get(key), legs)


def _clear_leg_checks(project, cable_id, strands):
    """Take the Fiber Plan's checks off these strands of a fiber. Returns
    whether one had been on."""
    plan = fiber_plan_record(project)
    rec = (plan or {}).get('patched')
    rec = rec.get(cable_id) if isinstance(rec, dict) else None
    if not isinstance(rec, dict):
        return False
    was = False
    for end in FIBER_LINK_ENDS:
        have = rec.get(end) if isinstance(rec.get(end), list) else []
        keep = [s for s in have if s not in strands]
        was = was or len(keep) != len(have)
        if keep:
            rec[end] = keep
        else:
            rec.pop(end, None)
    if not rec:
        plan['patched'].pop(cable_id, None)
    if not plan['patched']:
        plan.pop('patched', None)
    return was


def set_leg_checks(project, cable_id, strands, patched):
    """Check a leg before a barrel off at its ends, or clear them:
    `patched` {'processor': bool, 'breakout': bool} for these strands of
    the fiber."""
    plan = fiber_plan_record(project)
    if plan is None:
        return
    book = plan.get('patched') if isinstance(plan.get('patched'), dict) else {}
    rec = book.get(cable_id) if isinstance(book.get(cable_id), dict) else {}
    for end in FIBER_LINK_ENDS:
        have = [s for s in (rec.get(end) or []) if s not in strands]
        if patched.get(end):
            have = sorted(have + list(strands))
        if have:
            rec[end] = have
        else:
            rec.pop(end, None)
    if rec:
        book[cable_id] = rec
    else:
        book.pop(cable_id, None)
    if book:
        plan['patched'] = book
    else:
        plan.pop('patched', None)


def set_run_leg_patched(boxes, raw, key, leg, patched):
    """Check a box link's leg off at its ends, or clear them: `leg` its
    index in fiber_link_legs (None the box leg), `patched` {'processor',
    'breakout'}. The box leg keeps its checks on the link; a leg before a
    barrel keeps them in the Fiber Plan, by its strands."""
    legs = fiber_link_legs((raw.get('fiberLinks') or {}).get(key),
                           _legs_of(boxes))
    if not legs:
        return
    i = len(legs) - 1 if leg is None else leg
    if i < len(legs) - 1:
        set_leg_checks(getattr(boxes, 'project', None), legs[i]['cable'],
                       list(legs[i]['strands']), patched)
        return
    stored = raw['fiberLinks'][key]
    if any(patched.values()):
        stored['patched'] = dict(patched)
    else:
        stored.pop('patched', None)


def _move_barrel_strands(boxes, leg, strands):
    """A leg before a barrel moved onto other strands of its fiber: each
    barrel it runs through takes the new strand in the old one's place
    (its fromStrands), and the leg's checks clear. Returns whether a check
    had been on."""
    project = getattr(boxes, 'project', None)
    legs = _legs_of(boxes)
    trade = dict(zip(leg['strands'], strands))
    for bar_id in leg.get('barrels') or []:
        bar = _barrel_by_id(boxes, bar_id)
        if bar is None:
            continue
        cables = legs.cables if legs is not None else {}
        mapping = fiber_barrel_map(bar, cables.get(bar.get('to')),
                                   cables.get(bar.get('from')))
        if any(s in trade for s in mapping):
            bar['fromStrands'] = [trade.get(s, s) for s in mapping]
    return _clear_leg_checks(project, leg['cable'],
                             list(leg['strands']) + list(strands))


def restrand_fiber_link(raw, key, strands, leg=None, boxes=None):
    """Put one leg of a run on other strands of its cable: a box's link
    (`raw` its box, `key` its link), a signal (`raw` the signal, `key`
    None) or a barrel's own strands (`raw` the barrel, `key`
    FIBER_BARREL_HOLDER). `leg` is its index in fiber_run_legs, None for
    the box leg (a signal's last). A leg before a barrel moves by its
    barrels (`boxes`, the FiberBoxes it was read through). An extension
    stays; only that leg's checks clear - on a signal, the end it plugs in
    at (its first leg's `from`, its last leg's `to`). Returns whether a
    check had been on."""
    if key == FIBER_BARREL_HOLDER:
        old = fiber_run_legs(boxes, raw['id'], key, raw)[0]['strands']
        raw['fromStrands'] = list(strands)
        return _clear_leg_checks(getattr(boxes, 'project', None), raw['from'],
                                 list(old) + list(strands))
    if key is None:
        legs = [l for l in raw.get('legs') or [] if isinstance(l, dict)]
    else:
        legs = fiber_link_legs(raw['fiberLinks'][key], _legs_of(boxes))
    i = len(legs) - 1 if leg is None else leg
    target = legs[i]
    if key is not None and i < len(legs) - 1:
        return _move_barrel_strands(boxes, target, strands)
    target['strands'] = list(strands)
    if key is not None:
        was = any(fiber_link_patched(target).values())
        target.pop('patched', None)
        return was
    patched = fiber_signal_patched(raw)
    ends = ([FIBER_SIGNAL_ENDS[0]] if i == 0 else []) \
        + ([FIBER_SIGNAL_ENDS[1]] if i == len(legs) - 1 else [])
    was = any(patched[end] for end in ends)
    for end in ends:
        patched[end] = False
    _set_signal_patched(raw, patched)
    return was


def bad_strand_move(cable, link, n, taken):
    """The strands a link moves to when its strand `n` is bad, else None
    where no good ones are left. `taken` leaves the link itself out."""
    strands = link['strands']
    probe = dict(cable, badStrands=fiber_bad_strands(cable) + [n])
    if len(strands) == 2 and fiber_plug_is_duplex(cable):
        # the link's own partner is no way out: a duplex plug moves whole
        mine = {(cable.get('id'), s): True for s in strands}
        return fiber_next_good_pair(probe, {**taken, **mine})
    free = [s for s in fiber_good_free(probe, taken) if s not in strands]
    return [free[0] if s == n else s for s in strands] if free else None


def _run_move(owner, key, leg, legs=2):
    """Who a move or a mark is about: {boxId, key, leg?}, {signalId, leg}
    or {barrelId}. A box's link on one cable says no leg, as it always
    read."""
    if key is None:
        return {'signalId': owner, 'leg': leg}
    if key == FIBER_BARREL_HOLDER:
        return {'barrelId': owner}
    out = {'boxId': owner, 'key': key}
    if legs > 1:
        out['leg'] = leg
    return out


def mark_fiber_strand(boxes, cable, n, bad, signals=None):
    """Mark one strand bad or good, and move the leg on a bad one. Only
    that leg moves - the run's other legs, across a barrel, stay - by this
    cable's plug, and only that leg's checks clear. Returns what happened:
    {strand, bad, moved, boxId? key? | signalId?, leg?, from?, to?, note}.
    Marking good again moves nothing back."""
    name = _cap(_strand_words(n, cable))
    out = {'strand': n, 'bad': bad, 'moved': False}
    marked = set(fiber_bad_strands(cable))
    if not bad:
        _set_bad_strands(cable, marked - {n})
        out['note'] = i18n.say('{strand} is marked good.', strand=name)
        return out
    _set_bad_strands(cable, marked | {n})
    holder = fiber_strands_taken(boxes, signals=signals).get((cable['id'], n))
    if not holder:
        out['note'] = i18n.say('{strand} is marked bad.', strand=name)
        return out
    owner, key, i = holder
    raw = fiber_run_record(boxes, owner, key, signals)
    legs = fiber_run_legs(boxes, owner, key, raw, signals)
    leg = legs[i]
    where = fiber_run_words(boxes, owner, key, signals)
    out.update(_run_move(owner, key, i, len(legs)))
    out['from'] = list(leg['strands'])
    to = bad_strand_move(cable, leg, n, fiber_strands_taken(
        boxes, (owner, key), signals))
    if to is None:
        pair = len(leg['strands']) == 2 and fiber_plug_is_duplex(cable)
        out['to'] = list(leg['strands'])
        said = {'strand': name, 'fiber': str(cable.get('name')), 'plug': where}
        out['note'] = i18n.say('{strand} is marked bad, but {fiber} has no good free pair left, so {plug} is still on it.', **said) \
            if pair else i18n.say('{strand} is marked bad, but {fiber} has no good free strand left, so {plug} is still on it.', **said)
        return out
    before = list(leg['strands'])
    again = restrand_fiber_link(raw, key, to, i, boxes)
    fresh = [s for s in to if s not in before]
    spare = [s for s in before if s != n and s not in to and s not in marked]
    out.update({'moved': True, 'to': to})
    said = {'strand': name, 'plug': where, 'strands': _strands_words(fresh, cable)}
    moved = i18n.say('{strand} is marked bad. {plug} moved to {strands}, and {spare} is a spare.',
                     spare=_strands_words(spare, cable), **said) \
        if spare else i18n.say('{strand} is marked bad. {plug} moved to {strands}.', **said)
    out['note'] = i18n.say_all([moved, i18n.say('Patch both ends again.')]) if again else moved
    return out


def check_fiber_swap(boxes, cable, frm, to, signals=None):
    """The legs a swap of strands `frm` and `to` moves, and to where:
    ([{boxId, key, leg | signalId, leg, from, to}], None), or (None, why).
    Each strand of `frm` trades places with the one at the same place in
    `to`, so each leg keeps its order and one onto a spare simply moves. A
    leg is the one on this cable: a run's legs across a barrel stay."""
    for strands in (frm, to):
        if not isinstance(strands, list) or not strands or any(
                isinstance(s, bool) or not isinstance(s, int) for s in strands):
            return None, 'from and to must be lists of strand numbers.'
    name = cable.get('name') or i18n.say('That cable')
    if len(frm) != len(to):
        return None, i18n.say('That needs as many strands to move to as there are to move.')
    if len(set(frm + to)) != len(frm) + len(to):
        return None, i18n.say('A strand is named twice.')
    positions = fiber_cable_positions(cable)
    for s in frm + to:
        if s not in positions:
            return None, i18n.say('{fiber} has strands {strands}, so there is no strand {n}.',
                                  fiber=name, strands=_positions_said(positions), n=s)
    trade = {**dict(zip(frm, to)), **dict(zip(to, frm))}
    bad = set(fiber_bad_strands(cable))
    taken = fiber_strands_taken(boxes, signals=signals)
    holders = []
    for s in frm + to:
        held = taken.get((cable['id'], s))
        if held and held not in holders:
            holders.append(held)
    if not holders:
        stuck = [s for s in frm + to if s in bad]
        if stuck:
            return None, i18n.say('{strand} is bad.', strand=_cap(_strand_words(stuck[0], cable)))
        return None, i18n.say('Those strands are spares. There is no link to move.')
    moves = []
    for owner, key, i in holders:
        raw = fiber_run_record(boxes, owner, key, signals)
        legs = fiber_run_legs(boxes, owner, key, raw, signals)
        strands = list(legs[i]['strands'])
        words = fiber_run_words(boxes, owner, key, signals)
        if fiber_plug_is_duplex(cable) and any(s not in trade for s in strands):
            return None, i18n.say('{run} is on {strands}, and a duplex plug moves as a pair.',
                                  run=_cap(words), strands=_strands_words(strands, cable))
        new = [trade.get(s, s) for s in strands]
        stuck = [s for s in new if s in bad and s not in strands]
        if stuck:
            return None, i18n.say('{strand} is bad. Pick another strand.', strand=_cap(_strand_words(stuck[0], cable)))
        moves.append(dict(_run_move(owner, key, i, len(legs)),
                          **{'from': strands, 'to': new}))
    return moves, None


def _move_owner(m):
    """A move's run as (owner, key)."""
    if 'signalId' in m:
        return m['signalId'], None
    if 'barrelId' in m:
        return m['barrelId'], FIBER_BARREL_HOLDER
    return m['boxId'], m['key']


def apply_fiber_moves(boxes, moves, signals=None):
    """Put each move of check_fiber_swap in place. Returns whether any
    check had been on."""
    again = False
    for m in moves:
        owner, key = _move_owner(m)
        raw = fiber_run_record(boxes, owner, key, signals)
        again = restrand_fiber_link(raw, key, m['to'], m.get('leg'), boxes) \
            or again
    return again


def fiber_swap_note(boxes, cable, moves, again, signals=None):
    """What a swap did, in words."""
    words = [_cap(fiber_run_words(boxes, *_move_owner(m), signals=signals))
             for m in moves]
    if len(moves) == 2:
        said = [i18n.say('{a} and {b} swapped strands.', a=words[0], b=words[1])]
    else:
        said = [i18n.say('{plug} moved to {strands}.', plug=w, strands=_strands_words(m['to'], cable))
                for w, m in zip(words, moves)]
    return i18n.say_all(said + ([i18n.say('Patch both ends again.')] if again else []))


def fiber_holder_words(boxes, held, signals=None):
    """Who holds a strand (a fiber_strands_taken value), mid sentence:
    "XD A X1", a signal, or a barrel's own strands."""
    owner, key = held[0], held[1]
    if key is None or key == FIBER_BARREL_HOLDER:
        return fiber_run_words(boxes, owner, key, signals)
    other = boxes.get(owner)
    other_device = get_device(((other or {}).get('res') or {}).get('deviceId'))
    return i18n.put('{box} {input}', box=fiber_box_title(other), input=_link_said(key, other_device))


def check_fiber_link(boxes, cables, box_id, key, cable_id, strands,
                     taken=None, need=None, signals=None):
    """Why this link cannot be stored, or None.

    The rules, each refused with its reason: the key must be one of the
    box's links; the cable must exist (any kind, on any box - an opticalCON
    is shared like a TAC); the strands must be as many as the link needs
    (2, 1 with BiDi), each within the cable, none twice, none marked bad,
    none held by another link, signal or Fiber Plan barrel.
    `strands` None checks everything but the strands (the route then picks
    the next free ones).
    """
    entry = boxes.get(box_id)
    if entry is None:
        return i18n.say('There is no such breakout box in this project.')
    res, raw = entry['res'], entry['raw']
    title = fiber_box_title(entry)
    device = get_device(res.get('deviceId'))
    if key not in (res.get('fiberLinkKeys') or []):
        return i18n.say('{box} has no link {input}. Its links are {links}.', box=title, input=_link_said(key, device),
                        links=', '.join(fiber_link_title(k, device) for k in res.get('fiberLinkKeys') or []))
    cable = cables.get(cable_id)
    if cable is None:
        return i18n.say('That fiber cable is not in this project.')
    name = cable.get('name') or i18n.say('That cable')
    snake = cable.get('kind') == CAT_SNAKE
    # A Cat snake runs to a box that takes Cat cable on its links (the
    # XD's etherCON beside each opticalCON DUO) and to no other: an XD-S,
    # an XD-T and every CVT are fiber only.
    if snake and not res.get('copperLinks'):
        return i18n.say('{box} takes fiber only on its links. A Cat snake is offered on an XD.',
                        box=res.get('deviceName') or title)
    # SINGLE MODE AND MULTIMODE NEVER SHARE ONE CABLE: a multimode box (a
    # CVT10-M) and a single mode box (a CVT10-S) cannot both take strands
    # of one TAC, MTP or opticalCON, whichever is the backup. Refused, the
    # way a rate that does not match is (can_add_cvt), and only where both
    # boxes state a mode - none is inferred.
    clash = fiber_cable_mode_clash(boxes, box_id, cable_id)
    if clash:
        other, other_mode = clash
        return fiber_mode_refusal(
            name, title, box_fiber_mode(device), fiber_box_title(other),
            other_mode)
    own = resolved_fiber_links(raw).get(key) or {}
    if strands is None:
        return None
    if need is None:
        need = fiber_link_need(raw, cable, key)
    if not isinstance(strands, list) or any(
            isinstance(s, bool) or not isinstance(s, int) for s in strands):
        return 'strands must be a list of strand numbers.'
    if snake:
        return _check_snake_channel(boxes, cable_id, cable, box_id, key,
                                    strands, title, device, taken, signals)
    if len(strands) != need:
        said = {'box': title, 'input': _link_said(key, device)}
        return i18n.say('{box} {input} needs 1 strand: a BiDi link takes 1.', **said) if need == 1 \
            else i18n.say('{box} {input} needs {n} strands: a link takes 2.', n=need, **said)
    if len(set(strands)) != len(strands):
        return i18n.say('A strand is named twice.')
    positions = fiber_cable_positions(cable)
    for s in strands:
        if s not in positions:
            return i18n.say('{fiber} has strands {strands}, so there is no strand {n}.',
                            fiber=name, strands=_positions_said(positions), n=s)
    # A bad strand is never taken. A link still on one (nothing good was
    # free when it was marked) can keep it while its other strand moves.
    kept = own.get('strands') or [] if own.get('cable') == cable_id else []
    for s in strands:
        if s in fiber_bad_strands(cable) and s not in kept:
            return i18n.say('{fiber} strand {strand} is bad. Pick another strand.',
                            fiber=name, strand=_strand_said(s, cable))
    if taken is None:
        taken = fiber_strands_taken(boxes, (box_id, key), signals)
    for s in strands:
        held = taken.get((cable_id, s))
        if held:
            return i18n.say('{fiber} strand {strand} is already used by {run}, and a strand carries one link.',
                            fiber=name, strand=_strand_said(s, cable), run=fiber_holder_words(boxes, held, signals))
    return None


def _check_snake_channel(boxes, cable_id, cable, box_id, key, channels,
                         title, device, taken=None, signals=None):
    """Why a link cannot take these channels of a Cat snake, or None: one
    channel, within the snake, not held by another link."""
    name = cable.get('name') or i18n.say('That snake')
    port = _link_said(key, device)
    if len(channels) != 1:
        return i18n.say('{box} {input} takes 1 channel of a Cat snake.', box=title, input=port)
    total = fiber_cable_strand_count(cable)
    ch = channels[0]
    if ch < 1 or ch > total:
        return i18n.say('{snake} has channels 1-{total}. There is no channel {n}.', snake=name, total=total, n=ch)
    if taken is None:
        taken = fiber_strands_taken(boxes, (box_id, key), signals)
    held = taken.get((cable_id, ch))
    if held:
        return i18n.say('{snake} channel {n} is already used by {run}. A channel carries one link.',
                        snake=name, n=ch, run=fiber_holder_words(boxes, held, signals))
    return None


def settle_fiber(project, used_before=None):
    """Hold the fiber store to its rules against the tree as it now is.

    Idempotent, and a project with no fiber anywhere is left untouched:
    - the 1.4.0 beta's binding records go (`boundTo` and `unbound` on a
      box: a loop's far box is never bound now, and a backup unit's feed
      is the main box's own backup link - migrate_backup_processors has
      already moved what they carried);
    - a link that no longer holds (a key the box no longer has - a backup
      link whose backup unit was switched off among them - a cable that is
      gone, a strand out of range or held twice, a count its BiDi no longer
      takes, copper on a box that takes none) goes - the first holder in
      tree order keeps a contested strand;
    - a 1.4.0 opticalCON's ownerBoxId goes (an opticalCON is shared now,
      2026-10-08) - every link on it stays;
    - a link's legs before a barrel are read from the Fiber Plan's barrels
      (fiber_link_legs), never stored on the link: a `via` from before
      goes (migrate_fiber_via has made it barrels on the load funnels), and
      a check on a strand no leg before a barrel holds any more goes;
    - a signal's legs are held to the same rules (fit_fiber_legs) after
      every box's, and where one fails they all go - the signal stays,
      with no fiber yet; a place that is gone reads as none;
    - an unused trunk's places (fromBeachId, toBeachId) go once a run takes
      it, or where the location is gone;
    - a cable that a run named before this request (`used_before`) and
      none names now goes - the last run let go of it - unless it has
      places, as a trunk laid out between two locations does.

    Returns True where anything changed.
    """
    if not isinstance(project, dict):
        return False
    processors = project.get('processors') or []
    has_cables = bool(show_fiber_cables(project))
    stored = any(
        rec.get('fiberLinks') is not None or 'boundTo' in rec
        or 'unbound' in rec
        for rec in _link_records(processors))
    if not has_cables and not stored and 'fiberSignals' not in project:
        # An emptied list leaves no key behind.
        if 'fiberCables' in project:
            project.pop('fiberCables', None)
            return True
        return False
    # an 8 fiber MTP's old 5-8 are its 9-12 now (migrate_mtp_base8),
    # before the check below would drop them as strands it does not have
    changed = migrate_mtp_base8(project)
    boxes = fiber_box_index(processors, project=project)
    for entry in boxes.values():
        raw = entry['raw']
        for key in ('boundTo', 'unbound'):
            if key in raw:
                raw.pop(key, None)
                changed = True
    cables = {c.get('id'): c for c in show_fiber_cables(project)
              if isinstance(c, dict)}
    beaches = _beach_ids(project)
    # BiDi left on a box that cannot run it (a CVT10 Pro saved before it was
    # known to be duplex only) goes off, and its links are re-fitted to a
    # pair each, the way switching it off does.
    for bid, entry in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        if entry['raw'].get('bidi') and not entry['res'].get('bidiAllowed'):
            entry['raw'].pop('bidi', None)
            entry['raw'].pop('linkBidi', None)
            refit_fiber_bidi(boxes, cables, bid, False,
                             project.get('fiberSignals'))
            changed = True
    taken = set()
    for bid, entry in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        raw, res = entry['raw'], entry['res']
        if 'fiberLinks' not in raw:
            continue
        keys = res.get('fiberLinkKeys') or []
        kept = {}
        links = raw.get('fiberLinks') if isinstance(raw.get('fiberLinks'),
                                                    dict) else {}
        for key in keys:
            link = _fiber_link(links.get(key))
            if not link:
                continue
            if 'copper' in link:
                if res.get('copperLinks'):
                    kept[key] = link
                continue
            cable = cables.get(link['cable'])
            if cable is None:
                continue
            # a Cat snake rides only a box that takes Cat cable (the XD)
            if cable.get('kind') == CAT_SNAKE and not res.get('copperLinks'):
                continue
            positions = fiber_cable_positions(cable)
            strands = link['strands']
            if len(strands) != fiber_link_need(raw, cable, key) \
                    or len(set(strands)) != len(strands) \
                    or any(s not in positions for s in strands) \
                    or any((link['cable'], s) in taken for s in strands):
                continue
            taken.update((link['cable'], s) for s in strands)
            # an extension rides a TAC or an MTP only
            if 'extension' in link \
                    and cable.get('kind') not in FIBER_STRANDED_KINDS:
                link.pop('extension')
            kept[key] = link
        if kept != links:
            changed = True
        if kept:
            raw['fiberLinks'] = kept
        else:
            raw.pop('fiberLinks', None)
    # the strands the Fiber Plan's barrels take, and the legs before them,
    # are held too: a signal never rides one
    held = taken | set(fiber_strands_taken(boxes))
    changed = settle_leg_checks(project, boxes) or changed
    # A copper link saved before links had names takes its default, in
    # tree order, numbered past every name already held (copper_default_name).
    taken = show_copper_link_names(project)
    for _bid, entry in sorted(boxes.items(), key=lambda kv: kv[1]['order']):
        raw, res = entry['raw'], entry['res']
        links = raw.get('fiberLinks')
        if not isinstance(links, dict):
            continue
        for key in res.get('fiberLinkKeys') or []:
            link = links.get(key)
            if isinstance(link, dict) and 'copper' in link and not link.get('name'):
                link['name'] = copper_default_name(project, link['copper'],
                                                   taken=taken)
                taken.add(link['name'])
                changed = True
    changed = _settle_fiber_signals(project, cables, beaches, held) \
        or changed
    used = fiber_cables_in_use(project)
    out = []
    for cable in show_fiber_cables(project):
        if not isinstance(cable, dict):
            changed = True
            continue
        if 'ownerBoxId' in cable:
            cable.pop('ownerBoxId', None)
            changed = True
        # the bad strands it has, sorted, and no key with none (a page's
        # copy, put back by an undo, says [])
        if 'badStrands' in cable:
            bad = fiber_bad_strands(cable) \
                if cable.get('kind') != CAT_SNAKE else []
            if bad != cable['badStrands']:
                changed = True
            _set_bad_strands(cable, bad)
        for end in FIBER_TRUNK_ENDS:
            if end in cable and (cable.get('id') in used
                                 or cable[end] not in beaches):
                cable.pop(end)
                changed = True
        placed = any(end in cable for end in FIBER_TRUNK_ENDS)
        if used_before is not None and cable.get('id') in used_before \
                and cable.get('id') not in used and not placed:
            changed = True
            continue
        out.append(cable)
    if out:
        project['fiberCables'] = out
    elif 'fiberCables' in project:
        project.pop('fiberCables', None)
        changed = True
    return changed


def check_fiber_cable(rec, cable=None, used_strands=0, unit='ft'):
    """Why this body cannot make (cable None) or edit `cable`, or None.

    `used_strands` is the strands links hold on the cable (or the highest
    of them), which a new count must still have: never cut under, and on
    an 8 fiber MTP never one of the 5-8 it has no more.
    """
    if not isinstance(rec, dict):
        return 'The body must be a JSON object.'
    kind = rec.get('kind') if cable is None else cable.get('kind')
    if cable is None and kind not in FIBER_KINDS:
        return ('kind must be one of tac, mtp, opticalcon-duo, '
                'opticalcon-quad or cat-snake.')
    retype = cable is not None and 'kind' in rec and rec['kind'] != kind
    if retype:
        why = _check_fiber_retype(rec, cable, used_strands)
        if why:
            return why
        kind = rec['kind']
    snake = kind == CAT_SNAKE
    if snake and ('copper' in rec or cable is None) \
            and copper_link_max_ft(rec.get('copper')) is None:
        kinds = ', '.join(k for k, _ft in COPPER_LINK_KINDS)
        return i18n.say('A Cat snake is one of {kinds}.', kinds=kinds)
    if not snake and 'copper' in rec:
        return i18n.say('Only a Cat snake is Cat6A, Cat6 or Cat5e.')
    if snake:
        for key in ('labels', 'subunits', 'strandName'):
            if key in rec:
                return i18n.say('A Cat snake’s channels are numbered, never colored or renamed.')
    # (a change of type checked its count above)
    if not retype and ('strands' in rec
                       or (cable is None and kind in FIBER_COUNTED_KINDS)):
        value = rec.get('strands')
        if kind in FIBER_KIND_FIBERS:
            if value not in (None, FIBER_KIND_FIBERS[kind]):
                return i18n.say('An {connector} has {n} fibers.', n=FIBER_KIND_FIBERS[kind],
                                connector='opticalCON DUO' if kind.endswith('duo') else 'opticalCON QUAD')
        elif snake:
            if isinstance(value, bool) or not isinstance(value, int) \
                    or value < 1:
                return i18n.say('The channel count must be a whole number, 1 or more.')
            # the highest channel a link holds (a set from
            # update_fiber_cable, else a number)
            top = max(used_strands) \
                if isinstance(used_strands, (set, list, tuple)) \
                and used_strands else (used_strands or 0)
            if value < top:
                return i18n.say('Channel {n} is in use, so the count cannot go below it. Move that link first.', n=top)
        else:
            if isinstance(value, bool) or not isinstance(value, int) \
                    or value < 1:
                return i18n.say('The strand count must be a whole number, 1 or more.')
            used = set(used_strands) \
                if isinstance(used_strands, (set, list, tuple)) \
                else ({used_strands} if used_strands else set())
            have = fiber_positions_for(kind, value)
            lost = sorted(s for s in used if s not in have)
            if lost and lost[-1] > value:
                return i18n.say('Strand {n} is in use, so the count cannot go below it. Move that link first.', n=lost[-1])
            if lost:
                return i18n.say('Strand {n} is in use, and an 8 fiber MTP has no strand {n}: its strands are 1-4 and 9-12. '
                                'Move that link first.', n=lost[0])
    if 'ft' in rec and rec['ft'] not in (None, ''):
        if isinstance(rec['ft'], bool):
            return cable_length_why(unit)
        try:
            ft = float(rec['ft'])
        except (TypeError, ValueError):
            return cable_length_why(unit)
        if not math.isfinite(ft) or ft < 0:
            return cable_length_why(unit, True)
    if 'connector' in rec and rec['connector'] not in (None, ''):
        if kind != 'tac':
            return i18n.say('Only a TAC names a connector.')
        if not isinstance(rec['connector'], str):
            return 'connector must be text.'
    if 'duplex' in rec:
        if kind != 'tac':
            return i18n.say('Only a TAC is set to single or duplex.')
        if not isinstance(rec['duplex'], bool):
            return 'duplex must be true or false.'
    if 'polarity' in rec:
        if kind != 'mtp':
            return i18n.say('Only an MTP has a polarity.')
        if rec['polarity'] not in MTP_POLARITIES:
            return i18n.say('An MTP’s polarity is Type A, B or C.')
    if 'name' in rec and rec['name'] is not None \
            and not isinstance(rec['name'], str):
        return 'name must be text.'
    if 'labels' in rec and rec['labels'] not in FIBER_LABELS:
        return 'labels must be colors or numbers.'
    if 'subunits' in rec and not isinstance(rec['subunits'], bool):
        return 'subunits must be true or false.'
    if cable is None:
        # a copy of a cable (the Fiber Plan's Duplicate) is made with all
        # that says what the cable is
        if 'copyOf' in rec and not isinstance(rec['copyOf'], str):
            return 'copyOf must be text.'
        if 'mode' in rec and (snake or rec['mode'] not in FIBER_MODES):
            return 'mode must be single or multi.'
        if 'breakouts' in rec:
            why = check_mtp_breakouts(rec['breakouts'], {'kind': kind})
            if why:
                return why
    if 'strandName' in rec:
        spec = rec['strandName']
        if not isinstance(spec, dict):
            return 'strandName must be {strand, name}.'
        n = spec.get('strand')
        positions = fiber_positions_for(kind, fiber_retype_count(rec, cable)) \
            if retype else fiber_positions_for(kind, rec['strands']) \
            if isinstance(rec.get('strands'), int) \
            else fiber_cable_positions(cable or rec)
        if isinstance(n, bool) or not isinstance(n, int) \
                or n not in positions:
            return i18n.say('There is no strand {n} on this cable.', n=n)
        if spec.get('name') is not None \
                and not isinstance(spec.get('name'), str):
            return i18n.say('A strand’s name must be text.')
    return None


# A FIBER'S TYPE CHANGES (owner, 2026-12-24: "I have TAC [6] here but want
# it to be mtp 24"): a PUT with another `kind` (and, for a TAC or an MTP,
# its `strands`) turns the cable into that type in place, one request:
#   - every patch stays on its strand numbers, at both ends and through
#     every barrel, so a type with no strand for one of them is refused
#     with the strand (fiber_plan_strands_held adds the Fiber Plan's own);
#   - only this cable changes ("Anything connected through a barrel will
#     not change"): a barrel that read its strands off the two sizes gets
#     them written down (fromStrands), so it joins the same strands as
#     before, and may now join two types (fiberBarrelShares counts it);
#   - a name the app gave ("TAC A", fiber_name_is_default) becomes the new
#     type's next free one ("MTP A"); a typed name stays;
#   - strand names and bad strands stay by number where the strand is;
#   - what belongs to the old type goes the way a new cable of the new
#     type starts without it: a TAC's ends and duplex plugs, an MTP's
#     polarity (none stored reads Type A). A TAC takes the ends the body
#     sends. A link's fan-out or duplex patch goes where the new type is
#     an opticalCON, which takes none;
#   - nothing goes silently: the reply's note says the new type and every
#     setting that went (fiber_retype_note), and the log keeps it.
# A Cat snake is another thing: it never becomes a fiber, nor a fiber one.
# Locked screens are the route's (update_fiber_cable).
FIBER_TYPE_WORDS = {'tac': i18n.say('a TAC'), 'mtp': i18n.say('an MTP'),
                    'opticalcon-duo': i18n.say('an opticalCON DUO'),
                    'opticalcon-quad': i18n.say('an opticalCON QUAD')}


def fiber_retype_count(rec, cable):
    """The strands a cable changed to `rec['kind']` will have: the
    connector's for an opticalCON, else the count sent, else the count it
    has."""
    kind = (rec or {}).get('kind')
    if kind in FIBER_KIND_FIBERS:
        return FIBER_KIND_FIBERS[kind]
    if 'strands' in (rec or {}):
        return rec['strands']
    return fiber_cable_strand_count(cable)


def _check_fiber_retype(rec, cable, used_strands):
    """Why `cable` cannot become the kind `rec` names, or None."""
    old, new = cable.get('kind'), rec.get('kind')
    if old == CAT_SNAKE or new == CAT_SNAKE:
        return i18n.say('A Cat snake cannot become a fiber, or a fiber a Cat snake. Make a new cable instead.')
    if new not in FIBER_KIND_FIBERS and new not in FIBER_STRANDED_KINDS:
        return 'kind must be one of tac, mtp, opticalcon-duo or opticalcon-quad.'
    count = fiber_retype_count(rec, cable)
    if new in FIBER_KIND_FIBERS:
        if rec.get('strands') not in (None, count):
            return i18n.say('An {connector} has {n} fibers.', n=count,
                            connector='opticalCON DUO' if new.endswith('duo') else 'opticalCON QUAD')
        what = FIBER_TYPE_WORDS[new]
    elif isinstance(count, bool) or not isinstance(count, int) or count < 1:
        return i18n.say('The strand count must be a whole number, 1 or more.')
    else:
        what = i18n.put('{type} {n}', type=FIBER_TYPE_WORDS[new], n=count)
    used = set(used_strands) \
        if isinstance(used_strands, (set, list, tuple)) \
        else ({used_strands} if used_strands else set())
    have = fiber_positions_for(new, count)
    lost = sorted(s for s in used if s not in have)
    if not lost:
        return None
    n = lost[0]
    if new == 'mtp' and count == 8:
        return i18n.say('Strand {n} is patched, and {type} has no strand {n}: its strands are 1-4 and 9-12. '
                        'Move or unpatch it first.', n=n, type=what)
    return i18n.say('Strand {n} is patched, and {type} has no strand {n}. Move or unpatch it first.', n=n, type=what)


def fiber_plan_strands_held(project, cable_id):
    """Every strand of a fiber the Fiber Plan itself holds: its outputs'
    ends, the strands its barrels join on it (the box side's, from where
    each lands) and of it (the processor side's)."""
    out = set(fiber_plan_strands_on(project, cable_id))
    cables = {c.get('id'): c for c in show_fiber_cables(project)
              if isinstance(c, dict)}
    for bar in fiber_plan_barrels(project):
        to, frm = cables.get(bar.get('to')), cables.get(bar['from'])
        if bar['from'] == cable_id:
            out.update(fiber_barrel_map(bar, to, frm))
        if bar.get('to') == cable_id and to is not None:
            out.update(fiber_barrel_lands(bar, to, frm))
    return out


def _fiber_barrel_joins(project, cable_id):
    """{barrel id: (the strands of `from` it joins, the strands of `to`
    they meet)} for every barrel on this fiber."""
    cables = {c.get('id'): c for c in show_fiber_cables(project)
              if isinstance(c, dict)}
    out = {}
    for bar in fiber_plan_barrels(project):
        if cable_id not in (bar['from'], bar.get('to')):
            continue
        to, frm = cables.get(bar.get('to')), cables.get(bar['from'])
        out[bar['id']] = (fiber_barrel_map(bar, to, frm),
                          fiber_barrel_lands(bar, to, frm) if to else [])
    return out


def store_fiber_retype(project, rec, cable, boxes=None):
    """Turn `cable` into the checked kind `rec` names (the rules above),
    before store_fiber_cable writes the rest of the body. `boxes`
    (fiber_box_index) are the boxes whose links' extensions go where the
    new type takes none. Returns what the log says of it, with what went
    (`dropped`, worded by fiber_retype_note)."""
    old_kind, new = cable.get('kind'), rec['kind']
    old_name = (cable.get('name') or '').strip()
    was = {'kind': old_kind, 'strands': fiber_cable_strand_count(cable),
           'name': cable.get('name'), 'polarity': cable.get('polarity')}
    joins = _fiber_barrel_joins(project, cable['id'])
    bad_was = fiber_bad_strands(cable)
    # an MTP's breakouts and patch cables, as its runs read before
    ends_was = mtp_breakout_ends(project, boxes) \
        if old_kind == 'mtp' and new != 'mtp' and boxes is not None else []
    count = fiber_retype_count(rec, cable)
    cable['kind'] = new
    cable['strands'] = count
    keep = fiber_positions_for(new, count)
    names = cable.get('strandNames') or {}
    cable['strandNames'] = {k: v for k, v in names.items()
                            if str(k).isdigit() and int(k) in keep}
    _set_bad_strands(cable, fiber_bad_strands(cable))
    dropped = {
        'names': sorted(int(k) for k in names
                        if str(k).isdigit() and int(k) not in keep),
        'bad': [s for s in bad_was if s not in keep],
        'polarity': was['polarity'] if old_kind == 'mtp' and new != 'mtp'
        and was['polarity'] in ('B', 'C') else None,
        'extensions': [],
        'mtpEnds': None,
        'toPatch': [],
    }
    if new != 'tac':
        cable.pop('connector', None)
        cable.pop('duplex', None)
    if new != 'mtp':
        cable.pop('polarity', None)
    if old_kind == 'mtp' and new != 'mtp':
        # its MTP breakouts and every patch cable off them go, and are said
        # (a TAC's own fan-out or patch at the box is the person's to add)
        n, patches = mtp_ends_count(ends_was, cable['id'])
        if n:
            dropped['mtpEnds'] = {'breakouts': n, 'patches': patches}
        cable.pop('breakouts', None)
        starts = {(bid, key) for e in ends_was if e['cable'] == cable['id']
                  and e['end'] == 'processor' for bid, key in e['links']}
        for bid, entry in (boxes or {}).items():
            links = entry['raw'].get('fiberLinks')
            for key, link in (links.items() if isinstance(links, dict)
                              else ()):
                if not isinstance(link, dict):
                    continue
                if (bid, key) in starts:
                    link.pop(PROCESSOR_EXTENSION, None)
                if link.get('cable') == cable['id']:
                    link.pop('extension', None)
        # ...and a signal end's patch cable length off it
        mine = {ref for e in ends_was if e['cable'] == cable['id']
                for ref in e['signals']}
        for signal in project.get('fiberSignals') or []:
            for side in FIBER_SIGNAL_ENDS:
                if isinstance(signal, dict) and (signal.get('id'), side) in mine \
                        and isinstance(signal.get(side), dict):
                    signal[side].pop(MTP_SIGNAL_PATCH, None)
    if new == 'mtp' and old_kind != 'mtp':
        # a fan-out at the box stays as the link's patch cable, its length
        # kept (settle_mtp_breakouts, which also gives it its breakouts)
        for bid, entry in sorted((boxes or {}).items(),
                                 key=lambda kv: kv[1]['order']):
            links = entry['raw'].get('fiberLinks')
            for key, link in (links.items() if isinstance(links, dict)
                              else ()):
                if isinstance(link, dict) and link.get('cable') == cable['id'] \
                        and isinstance(link.get('extension'), dict):
                    kind = link['extension'].get('kind')
                    link['extension'] = mtp_patch_record(link['extension'])
                    dropped['toPatch'].append({'box': bid, 'key': key,
                                               'kind': kind})
    if new not in FIBER_STRANDED_KINDS:
        # an extension rides a TAC or an MTP only (settle_fiber holds the
        # same): each one on this cable's links goes, and is said
        for bid, entry in sorted((boxes or {}).items(),
                                 key=lambda kv: kv[1]['order']):
            links = entry['raw'].get('fiberLinks')
            for key, link in (links.items() if isinstance(links, dict)
                              else ()):
                if isinstance(link, dict) and link.get('cable') == cable['id'] \
                        and 'extension' in link:
                    ext = _fiber_extension(link.pop('extension'))
                    dropped['extensions'].append(
                        {'box': bid, 'key': key,
                         'kind': (ext or {}).get('kind', 'fanout')})
    typed = (rec.get('name') or '').strip() if 'name' in rec else ''
    if not typed and (not old_name
                      or fiber_name_is_default(old_name, old_kind)):
        cable['name'] = fiber_default_name(project, new)
    if new == 'mtp' and old_kind != 'mtp' and boxes is not None:
        # its breakouts and patch cables come with it, and are said
        n, patches = mtp_ends_count(mtp_breakout_ends(project, boxes),
                                    cable['id'])
        if n:
            dropped['mtpEndsNow'] = [n, patches]
    # every barrel joins the strands it joined
    pinned = []
    after = _fiber_barrel_joins(project, cable['id'])
    for bar in fiber_plan_barrels(project):
        bid = bar['id']
        if bid in joins and after.get(bid) != joins[bid] and bar.get('to') \
                and 'fromStrands' not in bar:
            bar['fromStrands'] = list(joins[bid][0])
            pinned.append(bid)
    return {'was': was, 'barrelsKept': pinned, 'dropped': dropped}


def fiber_retype_note(was, cable, dropped):
    """What a change of type says after it: the fiber's new type (and its
    new name where the app named it anew), then everything the person had
    set that went with it, plainly - never dropped silently. `was` and
    `dropped` are store_fiber_retype's."""
    kind, count = cable.get('kind'), fiber_cable_strand_count(cable)
    what = FIBER_TYPE_WORDS.get(kind) or i18n.say('a fiber')
    if kind in FIBER_STRANDED_KINDS:
        what = i18n.put('{type} {n}', type=what, n=count)
    old, now = (was.get('name') or '').strip(), (cable.get('name') or '').strip()
    out = [i18n.say('{old} is now {name}, {type}.', old=old, name=now, type=what) if old and now and old != now
           else i18n.say('{name} is {type} now.', name=now or old or i18n.say('The fiber'), type=what)]
    kind_word = FIBER_TYPE_WORDS[kind] if kind in FIBER_STRANDED_KINDS else i18n.say('an opticalCON')
    exts = dropped.get('extensions') or []
    if exts:
        kinds = {e.get('kind') for e in exts}
        n = len(exts)
        if kinds == {'patch'}:
            out.append(i18n.sayn('The duplex patch on its link is gone, since {type} has none.',
                                 'The duplex patches on its {n} links are gone, since {type} has none.', n, type=kind_word))
        elif kinds == {'fanout'}:
            out.append(i18n.sayn('The fan-out on its link is gone, since {type} has none.',
                                 'The fan-outs on its {n} links are gone, since {type} has none.', n, type=kind_word))
        else:
            out.append(i18n.sayn('The fan-out or duplex patch on its link is gone, since {type} has none.',
                                 'The fan-outs and duplex patches on its {n} links are gone, since {type} has none.',
                                 n, type=kind_word))
    gone = dropped.get('mtpEnds')
    if gone:
        out.append(i18n.say('Its {ends} are gone, since {type} plugs in without them.',
                            ends=mtp_ends_words(gone['breakouts'], gone['patches']), type=kind_word))
    if kind == 'mtp' and dropped.get('mtpEndsNow'):
        n, patches = dropped['mtpEndsNow']
        out.append(i18n.say('An MTP cannot plug straight into a processor or a box, so it has {ends} now, '
                            'each breakout MTP to LC duplex.', ends=mtp_ends_words(n, patches)))
    moved = dropped.get('toPatch') or []
    if moved:
        kinds = {m.get('kind') for m in moved}
        n = len(moved)
        if kinds == {'fanout'}:
            out.append(i18n.sayn('The fan-out at the box is its patch cable now, the length kept.',
                                 'The fan-outs at its {n} boxes are their patch cables now, the lengths kept.', n))
        elif kinds == {'patch'}:
            out.append(i18n.sayn('The duplex patch at the box is its patch cable now, the length kept.',
                                 'The duplex patches at its {n} boxes are their patch cables now, the lengths kept.', n))
        else:
            out.append(i18n.sayn(
                'The fan-out or duplex patch at the box is its patch cable now, the length kept.',
                'The fan-outs and duplex patches at its {n} boxes are their patch cables now, the lengths kept.', n))
    if dropped.get('polarity'):
        out.append(i18n.say('Its Type {letter} polarity is gone, since {type} has none.',
                            letter=dropped['polarity'], type=kind_word))
    if dropped.get('names'):
        ns = [str(s) for s in dropped['names']]
        out.append(i18n.sayn('The name on strand {strands} is gone, since it has no strand {strands} now.',
                             'The names on strands {strands} are gone, since it has no strands {strands} now.',
                             len(ns), strands=ns))
    if dropped.get('bad'):
        ns = [str(s) for s in dropped['bad']]
        out.append(i18n.sayn('Strand {strands} was marked bad, and it has no strand {strands} now.',
                             'Strands {strands} were marked bad, and it has no strands {strands} now.',
                             len(ns), strands=ns))
    return i18n.say_all(out)


def store_fiber_cable(project, rec, next_seq, cable=None):
    """Write a checked body onto `cable` (a new one when None)."""
    fresh = cable is None
    if fresh:
        kind = rec.get('kind')
        cable = {'id': f'fib{next_seq()}', 'kind': kind}
        if kind == CAT_SNAKE:
            cable['copper'] = rec['copper']
        else:
            cable.update({'labels': 'colors', 'subunits': False,
                          'strandNames': {}})
        if kind in FIBER_KIND_FIBERS:
            cable['strands'] = FIBER_KIND_FIBERS[kind]
    kind = cable['kind']
    if kind == CAT_SNAKE:
        _store_snake_kind(project, rec, cable)
    elif 'name' in rec or fresh:
        name = (rec.get('name') or '').strip()
        cable['name'] = name or cable.get('name') \
            or fiber_default_name(project, kind)
    if fresh and 'copyOf' in rec:
        cable['name'] = fiber_copy_name(project, kind, rec['copyOf'],
                                        rec.get('copper'))
    if kind == CAT_SNAKE and 'strands' in rec:
        cable['strands'] = rec['strands']
    if kind in FIBER_STRANDED_KINDS and 'strands' in rec:
        cable['strands'] = rec['strands']
        names = cable.get('strandNames') or {}
        keep = fiber_positions_for(kind, rec['strands'])
        cable['strandNames'] = {k: v for k, v in names.items()
                                if k.isdigit() and int(k) in keep}
        # a bad strand the cable has no more goes with the count
        _set_bad_strands(cable, fiber_bad_strands(cable))
    if 'ft' in rec or fresh:
        ft = _cable_ft(rec.get('ft'))
        if ft is None:
            cable.pop('ft', None)
        else:
            cable['ft'] = ft
    if kind == 'tac' and ('connector' in rec or fresh):
        conn = (rec.get('connector') or '').strip()
        if conn:
            cable['connector'] = conn
        else:
            cable.pop('connector', None)
    if kind == 'tac' and 'duplex' in rec:
        # single, the default, is no key at all
        if rec['duplex']:
            cable['duplex'] = True
        else:
            cable.pop('duplex', None)
    if kind == 'mtp' and 'polarity' in rec:
        cable['polarity'] = rec['polarity']
    if 'labels' in rec:
        cable['labels'] = rec['labels']
    if 'subunits' in rec:
        cable['subunits'] = rec['subunits']
    if fresh and 'mode' in rec:
        cable['mode'] = rec['mode']
    if fresh and 'breakouts' in rec:
        store_mtp_breakouts(cable, rec['breakouts'])
    if 'strandName' in rec:
        spec = rec['strandName']
        text = (spec.get('name') or '').strip()
        names = cable.setdefault('strandNames', {})
        if text:
            names[str(spec['strand'])] = text
        else:
            names.pop(str(spec['strand']), None)
    if fresh:
        project.setdefault('fiberCables', []).append(cable)
    return cable


def _store_snake_kind(project, rec, cable):
    '''A Cat snake's kind and name. A name typed is kept; a blank one
    hands the snake its default back; a default follows the kind ("Cat6A
    snake A" made Cat6 reads "Cat6 snake A" where that letter is free), the
    way a single Cat link's default name does.'''
    old_kind = cable.get('copper')
    old_name = (cable.get('name') or '').strip()
    if 'copper' in rec:
        cable['copper'] = rec['copper']
    kind = cable['copper']
    typed = (rec.get('name') or '').strip() if 'name' in rec else None
    was_default = cat_snake_name_is_default(old_name, old_kind)
    if typed:
        cable['name'] = typed
        return
    if typed is None and old_name and not (kind != old_kind and was_default):
        cable['name'] = old_name
        return
    taken = {(c.get('name') or '').strip() for c in show_fiber_cables(project)
             if isinstance(c, dict) and c is not cable}
    same = f'{cat_snake_word(kind)} {old_name.rsplit(" ", 1)[-1]}' \
        if was_default else ''
    cable['name'] = same if same and same not in taken \
        else cat_snake_default_name(project, kind, skip=cable)


def _refit_past_bad(cable, first, taken):
    """The pair a one-strand link on `first` grows to where `first` or the
    strand after it is bad: a whole good pair on a duplex plug, else its
    own strand and the next good one. None where there is none."""
    mine = {k: v for k, v in taken.items() if k != (cable.get('id'), first)}
    if fiber_plug_is_duplex(cable):
        return fiber_next_good_pair(cable, mine)
    free = fiber_good_free(cable, mine)
    if first in free:
        free.remove(first)
        return [first, free[0]] if free else None
    return free[:2] if len(free) > 1 else None


def _refit_leg_off(cable, strands, taken):
    """The pair a one-strand leg grows to with BiDi switched off, else
    None: the strand after its own, or past a bad one the next good ones
    by the cable's plug."""
    if cable is None or not strands:
        return None
    first = strands[0]
    # the strand after it on the cable (an 8 fiber MTP's 4 is followed by
    # its 9)
    later = [s for s in fiber_cable_positions(cable) if s > first]
    nxt = later[0] if later else None
    bad = fiber_bad_strands(cable)
    if nxt in bad or first in bad:
        return _refit_past_bad(cable, first, taken)
    if nxt is None or (cable.get('id'), nxt) in taken:
        return None
    return [first, nxt]


def refit_fiber_bidi(boxes, cables, box_id, on, signals=None, keys=None):
    """Re-fit one box's links to its BiDi switch, in place.

    Switched ON, each link keeps its first strand, or its second where the
    first is bad. Switched OFF, each tries the strand after its own; a link
    that cannot have it (past the cable's count, or held by any run - this
    box's own included) is cleared. Where that strand or its own is bad the
    link takes the next good ones instead, by the cable's plug
    (bad_strand_move). Either way a link whose strands changed needs
    patching again. Only the box leg is stored: its legs before a barrel
    follow it through the Fiber Plan's barrels. `keys`, where given, are
    the only links re-fitted (one OPT's own switch). Returns the keys
    cleared.
    """
    raw = boxes[box_id]['raw']
    links = resolved_fiber_links(raw)
    cleared = []
    if on:
        for lkey, link in links.items():
            if keys is not None and lkey not in keys:
                continue
            if 'strands' in link:
                bad = fiber_bad_strands(cables.get(link['cable']))
                good = [s for s in link['strands'] if s not in bad]
                one = (good or link['strands'])[:1]
                if one != link['strands']:
                    link['strands'] = one
                    link.pop('patched', None)
    else:
        taken = fiber_strands_taken(boxes, signals=signals)
        for key in list(links):
            if keys is not None and key not in keys:
                continue
            link = links[key]
            if 'copper' in link:
                continue
            cable = cables.get(link['cable'])
            # a Cat snake's link keeps its one channel
            if (cable or {}).get('kind') == CAT_SNAKE:
                continue
            pair = _refit_leg_off(cable, link['strands'], taken)
            if pair is None:
                links.pop(key)
                cleared.append(key)
                continue
            link['strands'] = pair
            link.pop('patched', None)
            taken.update({(link['cable'], s): (box_id, key) for s in pair})
    if links:
        raw['fiberLinks'] = links
    else:
        raw.pop('fiberLinks', None)
    return cleared


def resolved_fiber_cables(project):
    """The show's cables as every reader takes them, in their stored order."""
    out = []
    for cable in show_fiber_cables(project):
        if not isinstance(cable, dict):
            continue
        rec = {
            'id': cable.get('id'),
            'name': cable.get('name') or '',
            'kind': cable.get('kind'),
            'strands': fiber_cable_strand_count(cable),
            'ft': cable.get('ft'),
            'labels': cable.get('labels') if cable.get('labels')
            in FIBER_LABELS else 'colors',
            'subunits': bool(cable.get('subunits')),
            'strandNames': dict(cable.get('strandNames') or {}),
            'badStrands': fiber_bad_strands(cable),
        }
        if cable.get('kind') == 'tac' and cable.get('connector'):
            rec['connector'] = cable['connector']
        if cable.get('kind') == 'tac' and cable.get('duplex') is True:
            rec['duplex'] = True
        if cable.get('kind') == CAT_SNAKE:
            rec['copper'] = cable.get('copper')
        if cable.get('kind') == 'mtp':
            # none stored (an older show) reads Type A
            rec['polarity'] = cable.get('polarity') \
                if cable.get('polarity') in MTP_POLARITIES else 'A'
            # what its MTP breakouts turn it into, once it has an end at
            # ports (settle_mtp_breakouts)
            if isinstance(cable.get('breakouts'), dict):
                rec['breakouts'] = {end: mtp_breakout_to(cable, end)
                                    for end in MTP_ENDS}
        # the mode a fiber plan brought in said (migrate_fiber_plan), only
        # where it said one
        if cable.get('mode') in FIBER_MODES:
            rec['mode'] = cable['mode']
        # an unused trunk's places, only while it has them (settle_fiber)
        for end in FIBER_TRUNK_ENDS:
            if isinstance(cable.get(end), str):
                rec[end] = cable[end]
        out.append(rec)
    return out



# ── Layout View: places, runs over several cables, barrels, signals ──────
#
# The fiber is one copy, the show's (owner, 2026-12-19): Layout View draws
# and edits the cables and links above, never a second plan kept in step.
#
# PLACES. A location is one of the show's beaches ({id, name}); a screen is
# a place too, `screen:<layerId>`, read off the screens and never stored as
# a location. A processor sits at a location (`processor.beachId`); a box
# at its own beachId, else at the screens it feeds.
#
# RUNS OVER SEVERAL CABLES. A box's link may reach it over more than one
# cable, joined by the Fiber Plan's barrels (the Fiber Plan section above):
# the link stores its box leg, and fiber_link_legs reads the legs before it
# back through the barrels, in order from the processor, each leg's `at`
# the location of the barrel joining it to the next. A barrel joins its
# strands of one leg to the next leg's in the link's order, so every leg
# has as many strands as the box leg, and a run takes each cable once.
#
# TX AND RX. A link's first strand is TX at the processor and RX at the box.
# Each TAC flips its pair end to end, and a barrel joins the strands in
# order, so what arrives on the first strand at a barrel (RX there) goes
# on as the first strand of the next leg, sent on (TX there): every leg
# reads the same, TX at its processor end and RX at its box end on its
# first strand, and the box end of a two-leg run is what a one-leg run's
# is (fiber_leg_roles; a test pins it). The barrel itself crosses the pair.
#
# BARRELS are the Fiber Plan's records (fiber_plan_barrels); fiber_barrels
# lists them per location with their count and type, from the two cables'
# ends (fiber_barrel_join, fiber_barrel_count).
#
# UNUSED TRUNKS. A cable no run takes yet may say where it is laid,
# fromBeachId and toBeachId; they go once a run takes it (its runs say
# then), and a cable with them is kept when its last run lets go.
#
# SIGNALS (owner: "Add signal could be a video input or similar thing"):
#
#   project['fiberSignals'] = [{id: 'sig<N>', name, type, count?,
#       from: {place, device?, port?}, to: {place, device?, port?},
#       legs: [{cable, strands, at?}], patched?: {from, to}}]
#
# A signal is a type (FIBER_SIGNAL_TYPES: its strands and its flow), two
# places, and the legs it rides from `from` to `to`, each but the last
# with the location of its barrel. `count` is its strands where they are
# not its type's. Signals ride free strands: the one strand-taken map
# (fiber_strands_taken) holds box links and signals both, so nothing can
# double-book a strand. Its two ends are checked off as the gear is
# plugged in (`patched`). Absent when there are none.

FIBER_TRUNK_ENDS = ('fromBeachId', 'toBeachId')
FIBER_SCREEN_PLACE = 'screen:'
FIBER_SIGNAL_ENDS = ('from', 'to')
FIBER_PLACE_TEXT_MAX = 200

# How a signal's strands run, by position.
FIBER_SIGNAL_FLOWS = {
    'duplex': 'Duplex pairs (TX and RX flip ends)',
    'one-way': 'One way, from end to to end',
    'bidi': 'BiDi (both ways on each strand)',
    'straight': 'Straight through (A to A, B to B)',
}

# What a signal can be, with the strands it takes and how they run.
FIBER_SIGNAL_TYPES = (
    {'id': 'sdi', 'name': 'SDI', 'strands': 1, 'flow': 'one-way'},
    {'id': 'sdi-12g', 'name': '12G-SDI', 'strands': 1, 'flow': 'one-way'},
    {'id': 'sdi-3g', 'name': '3G-SDI', 'strands': 1, 'flow': 'one-way'},
    {'id': 'sdi-trx', 'name': 'SDI transceiver', 'strands': 2, 'flow': 'duplex'},
    {'id': 'sfp', 'name': 'SFP', 'strands': 2, 'flow': 'duplex'},
    {'id': 'sfp-bidi', 'name': 'BiDi SFP', 'strands': 1, 'flow': 'bidi'},
    {'id': 'qsfp', 'name': 'QSFP', 'strands': 8, 'flow': 'duplex'},
    {'id': 'network', 'name': 'Network', 'strands': 2, 'flow': 'duplex'},
    {'id': 'dante', 'name': 'Dante', 'strands': 2, 'flow': 'duplex'},
    {'id': 'madi', 'name': 'MADI', 'strands': 2, 'flow': 'duplex'},
    {'id': 'audio', 'name': 'Analog audio', 'strands': 1, 'flow': 'bidi'},
    {'id': 'intercom', 'name': 'Intercom', 'strands': 2, 'flow': 'duplex'},
    {'id': 'camera', 'name': 'Camera / CCU', 'strands': 2, 'flow': 'straight'},
    {'id': 'led', 'name': 'LED Duplex', 'strands': 2, 'flow': 'duplex'},
    {'id': 'led-bidi', 'name': 'LED BiDi', 'strands': 1, 'flow': 'bidi'},
    {'id': 'opticalcon-duo', 'name': 'opticalCON DUO', 'strands': 2, 'flow': 'duplex'},
    {'id': 'opticalcon-quad', 'name': 'opticalCON QUAD', 'strands': 4, 'flow': 'duplex'},
    {'id': 'kvm', 'name': 'KVM', 'strands': 2, 'flow': 'duplex'},
    {'id': 'tally', 'name': 'Tally / GPIO', 'strands': 2, 'flow': 'duplex'},
    {'id': 'other', 'name': 'Other', 'strands': 2, 'flow': 'duplex'},
)
_SIGNAL_TYPES = {t['id']: t for t in FIBER_SIGNAL_TYPES}


def fiber_signal_type(type_id):
    """A signal type by id; Other for one this list does not have."""
    return _SIGNAL_TYPES.get(type_id) or _SIGNAL_TYPES['other']


def _beach_ids(project):
    return {b.get('id') for b in (project or {}).get('beaches') or []
            if isinstance(b, dict) and isinstance(b.get('id'), str)}


def _beach_name(project, beach_id):
    return next((b.get('name') or '' for b in (project or {}).get('beaches')
                 or [] if isinstance(b, dict) and b.get('id') == beach_id),
                '') or 'that location'


def fiber_place_ok(project, place):
    """Whether `place` is one of the show's: a location's id, or
    `screen:<layerId>` for a screen it has."""
    if not isinstance(place, str) or not place:
        return False
    if place.startswith(FIBER_SCREEN_PLACE):
        rest = place[len(FIBER_SCREEN_PLACE):]
        return any(isinstance(l, dict) and (l.get('type') or 'screen')
                   == 'screen' and str(l.get('id')) == rest
                   for l in (project or {}).get('layers') or [])
    return place in _beach_ids(project)


def _fiber_place(raw):
    """One end of a signal, shaped: {place, device?, port?}; place None
    where nobody picked one."""
    raw = raw if isinstance(raw, dict) else {}
    place = raw.get('place')
    out = {'place': place if isinstance(place, str) and place else None}
    for key in ('device', 'port'):
        text = raw.get(key)
        if isinstance(text, str) and text.strip():
            out[key] = text.strip()[:FIBER_PLACE_TEXT_MAX]
    # the patch cable's length where this end meets an MTP breakout
    ft = _cable_ft(raw.get(MTP_SIGNAL_PATCH))
    if ft is not None:
        out[MTP_SIGNAL_PATCH] = ft
    return out


def fiber_signal_patched(signal):
    """Which ends of a signal are checked off: {'from': bool, 'to': bool}."""
    raw = (signal or {}).get('patched')
    raw = raw if isinstance(raw, dict) else {}
    return {end: raw.get(end) is True for end in FIBER_SIGNAL_ENDS}


def _set_signal_patched(signal, patched):
    if any(patched.values()):
        signal['patched'] = dict(patched)
    else:
        signal.pop('patched', None)


def _fiber_signal(raw):
    """One stored signal, shaped (the stored shape, keys in order), else
    None. Legs that cannot be read go, all of them: the signal stays with
    no fiber yet."""
    if not isinstance(raw, dict) or not isinstance(raw.get('id'), str) \
            or not raw.get('id'):
        return None
    kind = fiber_signal_type(raw.get('type'))
    name = raw.get('name')
    out = {'id': raw['id'],
           'name': name.strip()[:FIBER_PLACE_TEXT_MAX]
           if isinstance(name, str) else '',
           'type': kind['id']}
    count = raw.get('count')
    if isinstance(count, int) and not isinstance(count, bool) and count >= 1 \
            and count != kind['strands']:
        out['count'] = count
    out['from'] = _fiber_place(raw.get('from'))
    out['to'] = _fiber_place(raw.get('to'))
    legs_raw = raw.get('legs') if isinstance(raw.get('legs'), list) else []
    legs = [_fiber_leg(leg, at=i < len(legs_raw) - 1)
            for i, leg in enumerate(legs_raw)]
    if any(leg is None for leg in legs):
        legs = []
    for leg in legs:
        leg.pop('patched', None)
    out['legs'] = legs
    patched = fiber_signal_patched(raw)
    if legs and any(patched.values()):
        out['patched'] = patched
    return out


def fiber_signal_need(signal):
    """The strands a signal takes on every leg."""
    return (signal or {}).get('count') \
        or fiber_signal_type((signal or {}).get('type'))['strands']


def show_fiber_signals(project):
    """The show's signals as stored, never creating the key on a read."""
    raw = (project or {}).get('fiberSignals')
    return raw if isinstance(raw, list) else []


def resolved_fiber_signals(project):
    """The show's signals as every reader takes them, in their order: the
    stored shape, a place the show no longer has reading as none."""
    out = []
    seen = set()
    for raw in show_fiber_signals(project):
        signal = _fiber_signal(raw)
        if signal is None or signal['id'] in seen:
            continue
        seen.add(signal['id'])
        for end in FIBER_SIGNAL_ENDS:
            if signal[end]['place'] and not fiber_place_ok(
                    project, signal[end]['place']):
                signal[end]['place'] = None
        out.append(signal)
    return out


def fiber_next_free_run(cable, taken, need):
    """The lowest `need` good free strands of `cable` for a run, else None:
    whole pairs first where its plugs are duplex (fiber_next_free for one
    or two)."""
    if need <= 2:
        return fiber_next_free(cable, taken, need)
    if need % 2 == 0 and fiber_plug_is_duplex(cable):
        free = set(fiber_good_free(cable, taken))
        out = []
        for pair in fiber_strand_pairs(cable):
            if free.issuperset(pair):
                out += pair
            if len(out) == need:
                return out
    out = fiber_good_free(cable, taken)[:need]
    return out if len(out) == need else None


def _leg_strands_why(cable, strands, need, taken, words=None, keep=()):
    """Why a leg cannot take these strands of `cable`, or None. A strand
    marked bad that the leg already held (`keep`) may stay."""
    name = cable.get('name') or i18n.say('That cable')
    if not isinstance(strands, list) or any(
            isinstance(s, bool) or not isinstance(s, int) for s in strands):
        return 'strands must be a list of strand numbers.'
    if len(strands) != need:
        return i18n.sayn('This run is on {n} strand, so each of its legs takes {n}.',
                         'This run is on {n} strands, so each of its legs takes {n}.', need)
    if len(set(strands)) != len(strands):
        return i18n.say('A strand is named twice.')
    positions = fiber_cable_positions(cable)
    for s in strands:
        if s not in positions:
            return i18n.say('{fiber} has strands {strands}, so there is no strand {n}.',
                            fiber=name, strands=_positions_said(positions), n=s)
    bad = fiber_bad_strands(cable)
    for s in strands:
        if s in bad and s not in keep:
            return i18n.say('{fiber} strand {strand} is bad. Pick another strand.',
                            fiber=name, strand=_strand_said(s, cable))
    for s in strands:
        if (cable.get('id'), s) in taken:
            held = taken[(cable.get('id'), s)] if isinstance(taken, dict) \
                else None
            who = words(held) if words and held else i18n.say('another run')
            return i18n.say('{fiber} strand {strand} is already used by {run}, and a strand carries one link.',
                            fiber=name, strand=_strand_said(s, cable), run=who)
    return None


def fit_fiber_legs(cables, legs, need, taken, beaches, exclude=(),
                   closed=False, pick=True, words=None, keep=None):
    """Check a run's legs and give a leg sent with no strands its next free
    ones (`pick`). Returns (legs, None) shaped, or (None, why).

    Each leg is {cable, strands?, at}: a cable the show has, never a Cat
    snake, never one the run already takes (`exclude` too); as many
    strands as the run (`need`), each within the cable, not bad, held by
    nothing in `taken`; and `at`, the location of the barrel after it, one
    of `beaches` and not the one before it. `closed` reads the last leg as
    the run's end (a signal's), with no barrel after it. `keep` is {cable:
    strands} a leg held before, so a bad strand it is still on may stay.
    """
    if not isinstance(legs, list):
        return None, 'legs must be a list of {cable, strands?, at}.'
    out = []
    seen = set(exclude)
    before = None
    for i, raw in enumerate(legs):
        last = closed and i == len(legs) - 1
        if not isinstance(raw, dict) or not isinstance(raw.get('cable'), str):
            return None, 'Each leg is {cable, strands?, at}.'
        cable = cables.get(raw['cable'])
        if cable is None:
            return None, i18n.say('That fiber cable is not in this project.')
        name = cable.get('name') or i18n.say('That cable')
        if cable.get('kind') == CAT_SNAKE:
            return None, i18n.say('{name} is a Cat snake. A barrel joins fiber.', name=name)
        if raw['cable'] in seen:
            return None, i18n.say('{fiber} is in this run twice. A run takes each cable once.', fiber=name)
        seen.add(raw['cable'])
        leg = {'cable': raw['cable']}
        if not last:
            at = raw.get('at')
            if not isinstance(at, str) or not at:
                return None, i18n.say('Pick the location of the barrel after {fiber}.', fiber=name)
            if at not in beaches:
                return None, i18n.say('That location is not in this show.')
            if at == before:
                return None, i18n.say('{fiber} would start and end at the same location.', fiber=name)
            leg['at'] = before = at
        strands = raw.get('strands')
        if strands is None and pick:
            strands = fiber_next_free_run(cable, taken, need)
            if strands is None:
                free = len(fiber_good_free(cable, taken))
                return None, (i18n.say('{fiber} is full: every good strand is in use.', fiber=name)
                              if not free else
                              i18n.sayn('{fiber} has {n} free strand and this run needs {need}.',
                                        '{fiber} has {n} free strands and this run needs {need}.',
                                        free, fiber=name, need=need))
        why = _leg_strands_why(cable, strands, need, taken, words,
                               (keep or {}).get(raw['cable']) or ())
        if why:
            return None, why
        leg['strands'] = list(strands)
        out.append(leg)
    return out, None


def _legs_hold(cables, legs, need, taken, beaches, exclude, closed):
    """Why stored legs no longer hold, or None (settle_fiber)."""
    return fit_fiber_legs(cables, legs, need, taken, beaches, exclude,
                          closed, pick=False)[1]


def _settle_fiber_signals(project, cables, beaches, held):
    """Hold the signals to their rules, after every box's links (`held`,
    the strands those keep). Returns True where anything changed."""
    if 'fiberSignals' not in project:
        return False
    raw = project.get('fiberSignals')
    taken = set(held)
    out = []
    for signal in resolved_fiber_signals(project):
        if signal['legs']:
            legs, why = fit_fiber_legs(cables, signal['legs'],
                                       fiber_signal_need(signal), taken,
                                       beaches, closed=True, pick=False)
            if why:
                signal['legs'] = []
                signal.pop('patched', None)
            else:
                taken.update((leg['cable'], s) for leg in legs
                             for s in leg['strands'])
        out.append(signal)
    changed = out != raw
    if out:
        project['fiberSignals'] = out
    else:
        project.pop('fiberSignals', None)
    return changed


# ── TX and RX along a run ────────────────────────────────────────────────

def fiber_strand_roles(flow, count):
    """What each strand position of a run does at the two ends of any one of
    its legs: [{'near': 'TX', 'far': 'RX'}, ...], near the end toward the
    processor (a signal's from). Duplex: the first of each pair sends from
    the near end; one way: every strand does; BiDi: each strand carries
    both ways; straight through: A to A, B to B. The same for every leg
    (the barrels cross the pair). The page's twin is fiberStrandRoles."""
    out = []
    for i in range(max(int(count or 0), 0)):
        if flow == 'bidi':
            near = far = 'TX/RX'
        elif flow == 'one-way':
            near, far = 'TX', 'RX'
        elif flow == 'straight':
            near = far = 'A' if i % 2 == 0 else 'B'
        else:
            near, far = ('TX', 'RX') if i % 2 == 0 else ('RX', 'TX')
        out.append({'near': near, 'far': far})
    return out


def fiber_run_flow(run):
    """How a run's strands run: a signal's type's flow; a box's link is
    duplex on two strands and BiDi on one."""
    if isinstance(run, dict) and 'legs' in run:
        return fiber_signal_type(run.get('type'))['flow']
    return 'bidi' if len((run or {}).get('strands') or []) == 1 else 'duplex'


def fiber_leg_roles(run, index=None):
    """Each leg of a run with TX and RX at both its ends, per strand:
    [{cable, at?, strands: [{strand, near, far}]}] (a box link's legs
    before a barrel read through `index`, a FiberLegIndex)."""
    out = []
    for leg in fiber_link_legs(run, index):
        roles = fiber_strand_roles(fiber_run_flow(run), len(leg['strands']))
        row = {'cable': leg['cable'],
               'strands': [dict(r, strand=s)
                           for s, r in zip(leg['strands'], roles)]}
        if leg.get('at'):
            row['at'] = leg['at']
        out.append(row)
    return out


# ── Barrels ─────────────────────────────────────────────────────────────

def fiber_cable_end(cable):
    """What a cable ends in, for a barrel: {'name', 'per'}. `per` is how
    many strands one barrel takes: 'strand' for a single-fiber plug (ST, a
    plain LC), 'pair' for a duplex plug (LC duplex), 'cable' for one plug
    of every strand (an MTP, an opticalCON). A TAC whose ends nobody named
    goes by its Plugs setting, and its name is ''. The page's twin is
    fiberCableEnd."""
    cable = cable or {}
    kind = cable.get('kind')
    if kind == 'mtp':
        return {'name': 'MTP', 'per': 'cable'}
    if kind == 'opticalcon-duo':
        return {'name': 'opticalCON DUO', 'per': 'cable'}
    if kind == 'opticalcon-quad':
        return {'name': 'opticalCON QUAD', 'per': 'cable'}
    conn = cable.get('connector')
    conn = conn.strip() if isinstance(conn, str) else ''
    if conn:
        return {'name': conn,
                'per': 'pair' if 'duplex' in conn.lower() else 'strand'}
    return {'name': '', 'per': 'pair' if fiber_plug_is_duplex(cable)
            else 'strand'}


def fiber_barrel_join(near_cable, far_cable):
    """The barrel that joins two cables' ends: {type, hybrid, per, ends}.
    Two LC duplex ends take LC duplex barrels, two ST ends ST barrels, and
    two different ends a hybrid named by both ("ST / LC duplex hybrid").
    `per` is the plugs' ('strand', 'pair', 'cable'); barrels are counted
    one a strand whatever the plugs, a coupler only for 'cable'
    (fiber_barrel_per). `type` is '' where neither end is named. The page's
    twin is fiberBarrelJoin."""
    a, b = fiber_cable_end(near_cable), fiber_cable_end(far_cable)
    # an end nobody named takes the plug of a named duplex end across from
    # it: LC duplex to a blank TAC is an LC duplex barrel
    if not a['name'] and b['name'] and b['per'] == 'pair':
        a = dict(a, per='pair')
    if not b['name'] and a['name'] and a['per'] == 'pair':
        b = dict(b, per='pair')
    pers = (a['per'], b['per'])
    per = 'strand' if 'strand' in pers else 'pair' if 'pair' in pers \
        else 'cable'
    hybrid = bool(a['name'] and b['name'] and a['name'] != b['name'])
    kind = i18n.say('{a} / {b} hybrid', a=a['name'], b=b['name']) if hybrid \
        else a['name'] or b['name']
    return {'type': kind, 'hybrid': hybrid, 'per': per,
            'ends': [a['name'], b['name']]}


def _barrel_qty(per, to_strands):
    """Barrels for these strands of a box-side fiber: one barrel a strand
    (owner, 2026-12-21: "barrels are one per strand, always", LC duplex
    fiber included), or one coupler where both ends are whole-cable
    plugs."""
    if not to_strands:
        return 0
    if per == 'cable':
        return 1
    return len(set(to_strands))


def fiber_barrel_per(join):
    """How a join is counted: 'cable' (one coupler) only where neither end
    has strands of its own at the join - an MTP or an opticalCON on both
    sides - else 'strand'. The page's twin is fiberBarrelPer."""
    return 'cable' if (join or {}).get('per') == 'cable' else 'strand'


def fiber_barrel_count(bar, from_cable, to_cable):
    """How many barrels one barrel record takes, by the one rule every
    count reads (the Fiber Plan's drawing and panel, the pull list, the show
    pull sheet, the binder): one barrel for every strand it joins, LC
    duplex included; one coupler where an MTP or an opticalCON meets
    another on both sides. Every strand the barrel joins counts, a link on
    it or not; an open barrel joins nothing yet. {qty, type, per, join}.
    The page's twin is fiberBarrelCount. Records at one place joining the
    same two whole-cable plugs share their coupler: fiber_barrel_totals
    counts it once."""
    if not isinstance(bar, dict) or not bar.get('to') or from_cable is None \
            or to_cable is None:
        return {'qty': 0, 'type': '', 'per': '', 'join': None}
    join = fiber_barrel_join(from_cable, to_cable)
    per = fiber_barrel_per(join)
    to = fiber_barrel_lands(bar, to_cable, from_cable)
    kind = f'{join["type"] or "Fiber"} ' \
        f'{"coupler" if per == "cable" else "barrel"}'
    return {'qty': _barrel_qty(per, to), 'type': kind, 'per': per,
            'join': join}


def fiber_barrel_totals(project):
    """The barrels to pull: one row per location and pair of fibers it
    joins, [{at, from, to, qty, type, per, barrels: [ids]}] in the show's
    barrel order, by fiber_barrel_count's rule over every strand the
    records there join (a coupler two records share is one). The
    page's twin is fiberBarrelTotals."""
    legs = FiberLegIndex(project)
    rows = {}
    for bar in legs.barrels:
        if not bar.get('to'):
            continue
        near, far = legs.cables[bar['from']], legs.cables[bar['to']]
        k = (bar.get('beachId') or None, bar['from'], bar['to'])
        row = rows.get(k)
        if row is None:
            count = fiber_barrel_count(bar, near, far)
            row = rows[k] = {'at': k[0], 'from': k[1], 'to': k[2],
                             'type': count['type'], 'per': count['per'],
                             'barrels': [], '_to': set()}
        row['_to'].update(fiber_barrel_lands(bar, far, near))
        row['barrels'].append(bar['id'])
    out = []
    for row in rows.values():
        row['qty'] = _barrel_qty(row['per'], row.pop('_to'))
        out.append(row)
    return out


def fiber_barrels(project):
    """Every closed barrel record of the show, per location in the show's
    order (a barrel with no location last, under at None): [{at, name,
    barrels: [{id, name, n, type, hybrid, per, ends, qty, from: {cable,
    strands}, to: {cable, strands}}]}]. `qty` is fiber_barrel_count's, and
    `n` numbers them B1, B2 ... at each location in cable and strand
    order."""
    legs = FiberLegIndex(project)
    order = {cid: i for i, cid in enumerate(legs.cables)}
    per_at = {}
    for bar in legs.barrels:
        if not bar.get('to'):
            continue
        near, far = legs.cables[bar['from']], legs.cables[bar['to']]
        mapping = fiber_barrel_map(bar, far, near)
        count = fiber_barrel_count(bar, near, far)
        row = dict(count['join'], id=bar['id'], qty=count['qty'],
                   **{'from': {'cable': bar['from'], 'strands': mapping},
                      'to': {'cable': bar['to'], 'strands':
                             fiber_barrel_lands(bar, far, near)}})
        if isinstance(bar.get('name'), str) and bar['name'].strip():
            row['name'] = bar['name'].strip()
        per_at.setdefault(bar.get('beachId') or None, []).append(row)
    out = []
    places = [((b or {}).get('id'), (b or {}).get('name') or '')
              for b in (project or {}).get('beaches') or []
              if isinstance(b, dict)]
    known = {pid for pid, _ in places}
    places += [(None, '')] + [(k, '') for k in per_at
                              if k is not None and k not in known]
    for place, name in places:
        rows = per_at.get(place)
        if not rows:
            continue
        rows.sort(key=lambda r: (order.get(r['from']['cable'], 0),
                                 min(r['from']['strands'] or [0]),
                                 order.get(r['to']['cable'], 0)))
        for n, row in enumerate(rows, 1):
            row['n'] = f'B{n}'
        out.append({'at': place, 'name': name, 'barrels': rows})
    return out


def fiber_barrels_at(project, beach_id):
    """How many barrels sit at one location: the Fiber Plan's records there
    (open ones too, as the Fiber Plan draws them), and every join of two
    legs of a signal there - a signal keeps its own legs, and a location
    deleted under one would leave its run nowhere to join."""
    return sum(1 for bar in fiber_plan_barrels(project)
               if bar.get('beachId') == beach_id) \
        + sum(1 for signal in resolved_fiber_signals(project)
              for leg in signal['legs'][:-1] if leg.get('at') == beach_id)


def drop_fiber_barrels_at(project, beach_id):
    """Take every Fiber Plan barrel at one location out (the Fiber Plan's
    Delete location). Returns their ids."""
    plan = fiber_plan_record(project)
    if plan is None or not isinstance(plan.get('barrels'), list):
        return []
    gone = [b.get('id') for b in plan['barrels']
            if isinstance(b, dict) and b.get('beachId') == beach_id]
    plan['barrels'] = [b for b in plan['barrels'] if not (
        isinstance(b, dict) and b.get('beachId') == beach_id)]
    settle_leg_checks(project)
    return gone


def clear_fiber_places(project, beach_id):
    """A location deleted: the trunks laid to it and the signal ends at it
    say nowhere now. (A barrel there refuses the delete first, or goes with
    it: drop_fiber_barrels_at.)"""
    for cable in show_fiber_cables(project):
        if isinstance(cable, dict):
            for end in FIBER_TRUNK_ENDS:
                if cable.get(end) == beach_id:
                    cable.pop(end)
    for signal in show_fiber_signals(project):
        for end in FIBER_SIGNAL_ENDS:
            spot = signal.get(end) if isinstance(signal, dict) else None
            if isinstance(spot, dict) and spot.get('place') == beach_id:
                spot['place'] = None


def remap_fiber_places(project, remap):
    """Locations folded into another (app._normalize_beaches): every place,
    barrel and trunk end that named one names the other."""
    if not remap:
        return
    def fix(rec, key):
        if isinstance(rec, dict) and isinstance(rec.get(key), str) \
                and rec[key] in remap:
            rec[key] = remap[rec[key]]
    for cable in show_fiber_cables(project):
        for end in FIBER_TRUNK_ENDS:
            fix(cable, end)
    for bar in fiber_plan_barrels(project):
        fix(bar, 'beachId')
    for signal in show_fiber_signals(project):
        if not isinstance(signal, dict):
            continue
        for end in FIBER_SIGNAL_ENDS:
            fix(signal.get(end), 'place')
        for leg in signal.get('legs') or []:
            fix(leg, 'at')


# ── A fiber plan brought in, once ────────────────────────────────────────
#
# A show saved by an older fiber planner carries a second copy of its fiber
# under `fiberPlan`. The owner's ruling (2026-12-19): "bring it in once". On
# open its trunks become the show's fiber cables, its barrels the Fiber
# Plan's barrel records (add_run_barrels; a signal's own legs), its bad
# strands the cables' `badStrands`, and the old copy goes: one copy, the
# show's, and `fiberPlan` is the Fiber Plan tab's record from then on. Only
# the older format is ever brought in (fiber_plan_is_old): a Fiber Plan
# record (barrels, ends, autoPatch) is never touched. What it held:
#
#   fiberPlan = {
#     locations: [{id, name, rank?, lrd?: 'beach:<id>' | 'screen:<layerId>'}],
#     cables:    [{id, name, kind, strands, mode: 'SM' | 'MM', length,
#                  unit: 'ft' | 'm', connA, connB, fromLoc, toLoc, labels,
#                  subunits, bad: [n], notes?, lrdCable?: <the show's cable>}],
#     channels:  [{id, name, type, strands, flow, cableId, assigned: [n],
#                  aName, aPort, bName, bPort, aJoin?, bJoin?,
#                  lrd?: 'procId|boxId|key', patchedA?, patchedB?,
#                  patchIn?, patchOut?}]}
#
# A channel rides one cable: its end 'a' at the cable's fromLoc, 'b' at its
# toLoc. A barrel joins two channels end to end (aJoin / bJoin name the
# other channel), so one line through barrels is a chain of channels. A
# chain whose box end is tagged `lrd` is one of the show's own box links,
# and a cable tagged `lrdCable` is one of the show's own cables: it keeps
# every value it has and takes the plan's only where it says nothing.
#
# Nothing is lost quietly: what cannot come in as planned (a strand already
# taken, a box the show no longer has) comes in as a signal where it can,
# and every such case is in the note the open shows and the log.

# The plan's cable kinds the show has; any other comes in as a TAC.
_PLAN_CABLE_KINDS = {'tac': 'tac', 'mtp': 'mtp', 'opticalcon-mtp': 'mtp',
                     'opticalcon-duo': 'opticalcon-duo',
                     'opticalcon-quad': 'opticalcon-quad'}
_PLAN_MODES = {'SM': 'single', 'MM': 'multi'}
_PLAN_ENDS = ('a', 'b')


def _plan_text(value):
    return value.strip() if isinstance(value, str) else ''


def _plan_int(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def fiber_plan_is_old(plan):
    """Whether `fiberPlan` is the older planner's own copy of the fiber
    (locations, cables, channels) rather than the Fiber Plan tab's record
    (barrels, ends, autoPatch). Only the older one is ever brought in."""
    if not isinstance(plan, dict):
        return False
    if any(k in plan for k in ('barrels', 'ends', 'autoPatch', 'layout')):
        return False
    return any(k in plan for k in ('locations', 'cables', 'channels'))


def migrate_fiber_plan(project, create_beach=None):
    """Bring a fiber plan saved under `fiberPlan` into the show's own fiber,
    once, and take the key away.

    A show without the older format under the key (fiber_plan_is_old) is
    never touched - the Fiber Plan's own record least of all - and None
    comes back. Otherwise
    the note: {'text', 'problems': [...], 'counts': {...}}. The work is done
    on a copy and put in place whole, so nothing that goes wrong half way
    can leave the show half brought in: the open goes on, the plan stays
    where it was, and the note says so. `create_beach(project, name)` gives
    the beach called `name`, the show's own where it has one (app's
    _create_beach, the default)."""
    if not isinstance(project, dict) or not fiber_plan_is_old(
            project.get(FIBER_PLAN_KEY)):
        return None
    if create_beach is None:
        import app as _app

        def create_beach(proj, name):
            return _app._create_beach(proj, name)[0]
    work = copy.deepcopy(project)
    try:
        note = _FiberPlanImport(work, create_beach).run()
    except Exception as exc:  # the open never fails on the plan
        return {'text': i18n.say('The fiber plan saved with this show could not be brought in, so it is '
                                 'left as it was.'),
                'problems': [f'{type(exc).__name__}: {exc}'],
                'counts': {}, 'failed': True}
    project.clear()
    project.update(work)
    return note


class _FiberPlanImport:
    """One plan brought into one show (migrate_fiber_plan)."""

    def __init__(self, project, create_beach):
        self.project = project
        self.create_beach = create_beach
        self.problems = []
        self.counts = {'cablesMade': 0, 'cablesKept': 0, 'linksMade': 0,
                       'runsWithBarrels': 0, 'signals': 0,
                       'signalsWithoutFiber': 0, 'badStrands': 0}
        self.beaches_made = []
        self.written = []          # (owner, key) of every run written

    # ── the whole of it ──
    def run(self):
        # only the older format comes here (fiber_plan_is_old): a dict
        plan = self.project.pop(FIBER_PLAN_KEY)
        sync_next_processor_seq(self.project)
        self.locations = {l['id']: l for l in plan.get('locations') or []
                          if isinstance(l, dict) and isinstance(l.get('id'), str)}
        self.plan_cables = {c['id']: c for c in plan.get('cables') or []
                            if isinstance(c, dict) and isinstance(c.get('id'), str)}
        self.channels = [ch for ch in plan.get('channels') or []
                         if isinstance(ch, dict) and isinstance(ch.get('id'), str)]
        self.by_id = {ch['id']: ch for ch in self.channels}
        self.boxes = fiber_box_index(self.project.get('processors') or [],
                                     project=self.project)
        self._places()
        chains = self._chains()
        self._cables(chains)
        self.cables = {c.get('id'): c for c in show_fiber_cables(self.project)
                       if isinstance(c, dict)}
        self.beach_set = _beach_ids(self.project)
        self.taken = fiber_strands_taken(self.boxes,
                                         signals=show_fiber_signals(self.project))
        later = []
        for chain in chains:
            if not self._box_chain(chain):
                later.append(chain)
        for chain in later:
            self._signal(chain)
        before = self._runs_now()
        settle_fiber(self.project)
        after = self._runs_now()
        for ref in self.written:
            if before.get(ref) != after.get(ref):
                self.problems.append(i18n.say('{run} did not hold in the show and was let go.',
                                              run=self._run_words(ref)))
        self._unused_ends()
        return self.note()

    def note(self):
        c = self.counts
        parts = []
        if c['cablesMade']:
            parts.append(i18n.sayn('{n} new cable', '{n} new cables', c['cablesMade']))
        if c['linksMade']:
            parts.append(i18n.sayn('{n} new box link', '{n} new box links', c['linksMade']))
        if c['runsWithBarrels']:
            parts.append(i18n.sayn('{n} run over barrels', '{n} runs over barrels', c['runsWithBarrels']))
        if c['signals']:
            parts.append(i18n.sayn('{n} signal', '{n} signals', c['signals']))
        if c['badStrands']:
            parts.append(i18n.sayn('{n} bad strand', '{n} bad strands', c['badStrands']))
        if self.beaches_made:
            parts.append(i18n.sayn('{n} new beach', '{n} new beaches', len(self.beaches_made)))
        held = functools.reduce(lambda a, b: i18n.chain(a, ', ', b), parts) if parts \
            else i18n.say('no fiber')
        text = i18n.say('The fiber plan saved with this show is now part of its fiber ({gear}), so there is '
                        'one copy. Save the show to keep it.', gear=held)
        counts = dict(c, beachesMade=list(self.beaches_made))
        return {'text': text, 'problems': list(self.problems),
                'counts': counts}

    # ── places ──
    def _places(self):
        """Each plan location as a place of the show: its beach (made where
        the show has none, matched by name first) or its screen."""
        self.place = {}
        layers = {str(l.get('id')) for l in self.project.get('layers') or []
                  if isinstance(l, dict)
                  and (l.get('type') or 'screen') == 'screen'}
        beaches = _beach_ids(self.project)
        gear = {}
        for proc in self.project.get('processors') or []:
            if isinstance(proc, dict):
                gear[f"proc:{proc.get('id')}"] = proc.get('beachId')
        for entry in self.boxes.values():
            gear[f"box:{entry['raw'].get('id')}"] = entry['raw'].get('beachId')
        for loc_id, loc in self.locations.items():
            ref = _plan_text(loc.get('lrd'))
            kind, _sep, rest = ref.partition(':')
            if kind == 'beach' and rest in beaches:
                self.place[loc_id] = rest
                continue
            if kind == 'screen' and rest in layers:
                self.place[loc_id] = FIBER_SCREEN_PLACE + rest
                continue
            if kind in ('proc', 'box'):
                # an older plan's gear as a place: where that gear sits
                if gear.get(ref) in beaches:
                    self.place[loc_id] = gear[ref]
                continue
            name = _plan_text(loc.get('name'))
            if not name:
                continue
            had = _beach_ids(self.project)
            beach = self.create_beach(self.project, name)
            if isinstance(beach, dict) and beach.get('id'):
                self.place[loc_id] = beach['id']
                if beach['id'] not in had:
                    self.beaches_made.append(beach.get('name') or name)
                beaches = _beach_ids(self.project)

    def _beach_of(self, loc_id):
        place = self.place.get(loc_id)
        return place if place and not place.startswith(FIBER_SCREEN_PLACE) \
            else None

    def _loc_name(self, loc_id):
        return _plan_text((self.locations.get(loc_id) or {}).get('name')) \
            or i18n.say('a place the plan does not name')

    # ── chains of channels ──
    def _join(self, ch, end):
        other = self.by_id.get(ch.get(end + 'Join'))
        return other if other is not None and other is not ch else None

    def _end_loc(self, ch, end):
        cable = self.plan_cables.get(ch.get('cableId')) or {}
        return cable.get('fromLoc' if end == 'a' else 'toLoc')

    def _walk(self, start, near):
        """[(channel, near end)] from `start`, leaving by its other end,
        through the barrels."""
        seq = [(start, near)]
        seen = {start['id']}
        cur, leave = start, 'b' if near == 'a' else 'a'
        while True:
            nxt = self._join(cur, leave)
            if nxt is None or nxt['id'] in seen:
                return seq
            at = self._end_loc(cur, leave)
            ends = [e for e in _PLAN_ENDS if nxt.get(e + 'Join') == cur['id']] \
                or [e for e in _PLAN_ENDS if self._end_loc(nxt, e) == at] \
                or ['a']
            seq.append((nxt, ends[0]))
            seen.add(nxt['id'])
            cur, leave = nxt, 'b' if ends[0] == 'a' else 'a'

    def _chains(self):
        """Every line of the plan as [(channel, near end)], each channel
        in one, in the plan's order."""
        out, done = [], set()
        for ch in self.channels:
            if ch['id'] in done:
                continue
            tail = self._walk(ch, 'b')[-1]
            far = 'b' if tail[1] == 'a' else 'a'
            chain = self._walk(tail[0], far)
            done.update(c['id'] for c, _e in chain)
            out.append(chain)
        return out

    @staticmethod
    def _flip(chain):
        return [(ch, 'b' if near == 'a' else 'a')
                for ch, near in reversed(chain)]

    def _tag(self, chain):
        """The box link a chain is (procId, boxId, key) and the chain from
        the processor, or (None, chain)."""
        tagged = [i for i, (ch, _e) in enumerate(chain)
                  if _plan_text(ch.get('lrd'))]
        if len(tagged) != 1 or tagged[0] not in (0, len(chain) - 1):
            return None, chain
        if tagged[0] == 0 and len(chain) > 1:
            chain = self._flip(chain)
        parts = _plan_text(chain[-1][0].get('lrd')).split('|')
        if len(parts) != 3 or not all(parts):
            return None, chain
        if len(chain) == 1:
            # one leg: its processor end is where the processor sits
            ch, near = chain[0]
            proc = next((p for p in self.project.get('processors') or []
                         if isinstance(p, dict) and p.get('id') == parts[0]),
                        {})
            far = 'b' if near == 'a' else 'a'
            if proc.get('beachId') and self._beach_of(
                    self._end_loc(ch, far)) == proc.get('beachId'):
                chain = [(ch, far)]
        return tuple(parts), chain

    def _chain_name(self, chain):
        for ch, _e in chain:
            name = _plan_text(ch.get('name'))
            if name:
                return name
        return i18n.say('A line of the fiber plan')

    # ── cables ──
    def _cables(self, chains):
        """The plan's cables as the show's: one it mirrors (lrdCable) is
        that cable, any other is made."""
        ours = {c.get('id'): c for c in show_fiber_cables(self.project)
                if isinstance(c, dict)}
        # a cable the show's own box link rides is claimed first
        box_legs = set()
        for chain in chains:
            ref, chain = self._tag(chain)
            entry = self.boxes.get(ref[1]) if ref else None
            if entry is None:
                continue
            link = resolved_fiber_links(entry['raw']).get(ref[2]) or {}
            plan_cable = self.plan_cables.get(chain[-1][0].get('cableId'))
            if plan_cable and link.get('cable') \
                    and plan_cable.get('lrdCable') == link['cable']:
                box_legs.add(plan_cable['id'])
        order = sorted(self.plan_cables.values(),
                       key=lambda c: 0 if c['id'] in box_legs else 1)
        self.cable_map = {}
        self.made = set()
        claimed = set()
        unit = 'm' if self.project.get('cableUnit') == 'm' else 'ft'
        for plan_cable in order:
            mirrored = plan_cable.get('lrdCable')
            if isinstance(mirrored, str) and mirrored in ours \
                    and mirrored not in claimed:
                claimed.add(mirrored)
                self.cable_map[plan_cable['id']] = mirrored
                self.counts['cablesKept'] += 1
                self._fill_blanks(ours[mirrored], plan_cable, unit)
                self._bad_strands(ours[mirrored], plan_cable)
                continue
            made = self._make_cable(plan_cable, unit)
            if made is not None:
                self.cable_map[plan_cable['id']] = made['id']
                self.made.add(made['id'])
                self.counts['cablesMade'] += 1

    def _make_cable(self, plan_cable, unit):
        name = _plan_text(plan_cable.get('name'))
        title = name or i18n.say('A cable of the fiber plan')
        plan_kind = _plan_text(plan_cable.get('kind')) or 'tac'
        kind = _PLAN_CABLE_KINDS.get(plan_kind, 'tac')
        if plan_kind not in _PLAN_CABLE_KINDS:
            self.problems.append(i18n.say('{cable} was a {kind} cable in the plan and comes in as a TAC.',
                                          cable=title, kind=plan_kind))
        strands = _plan_int(plan_cable.get('strands'))
        # no `duplex`: every new TAC starts on single plugs, the way one made
        # in the tray does (owner, 2026-12-17), whatever its ends say
        rec = {'kind': kind, 'name': name}
        length = self._plan_length(plan_cable, unit)
        if length is not None:
            rec['ft'] = length
        if kind in FIBER_KIND_FIBERS:
            if strands not in (None, FIBER_KIND_FIBERS[kind]):
                self.problems.append(i18n.sayn(
                    '{cable} had {n} strands in the plan. An {kind} has {count}.',
                    '{cable} had {n} strands in the plan. An {kind} has {count}.', strands, cable=title,
                    kind=fiber_cable_type_text({'kind': kind}), count=FIBER_KIND_FIBERS[kind]))
        else:
            if strands is None or strands < 1:
                self.problems.append(i18n.say('{cable} had no strand count in the plan and comes in with 12.',
                                              cable=title))
                strands = 12
            rec['strands'] = strands
        conn_a = self._plan_connector(plan_cable, kind, title)
        if conn_a:
            rec['connector'] = conn_a
        if plan_cable.get('labels') in FIBER_LABELS:
            rec['labels'] = plan_cable['labels']
        if isinstance(plan_cable.get('subunits'), bool):
            rec['subunits'] = plan_cable['subunits']
        why = check_fiber_cable(rec, unit=unit)
        if why:
            self.problems.append(i18n.say('{cable} could not be made: {why}', cable=title, why=why))
            return None
        cable = store_fiber_cable(self.project, rec, self._next_seq)
        mode = _PLAN_MODES.get(plan_cable.get('mode'))
        if mode:
            cable['mode'] = mode
        for end, loc_key in zip(FIBER_TRUNK_ENDS, ('fromLoc', 'toLoc')):
            beach = self._beach_of(plan_cable.get(loc_key))
            if beach:
                cable[end] = beach
        notes = _plan_text(plan_cable.get('notes'))
        if notes:
            self.problems.append(i18n.say('The notes on {cable} were not brought in: "{notes}".',
                                          cable=cable['name'], notes=notes))
        self._bad_strands(cable, plan_cable)
        return cable

    @staticmethod
    def _plan_length(plan_cable, unit):
        """The plan cable's length in the show's unit, else None."""
        length = plan_cable.get('length')
        if isinstance(length, bool):
            return None
        try:
            length = float(length) if length not in (None, '') else None
        except (TypeError, ValueError):
            return None
        if length is None or not math.isfinite(length) or length <= 0:
            return None
        given = 'm' if plan_cable.get('unit') == 'm' else 'ft'
        if given != unit:
            length = length * _FT_PER_M if given == 'm' else length / _FT_PER_M
        return round(length, 1)

    def _plan_connector(self, plan_cable, kind, title):
        """The ends a TAC of the plan names (its connA), '' for none. A
        TAC names one connector, so a different connB is said."""
        if kind != 'tac':
            return ''
        conn_a = _plan_text(plan_cable.get('connA'))
        conn_b = _plan_text(plan_cable.get('connB'))
        if conn_b and conn_b != conn_a:
            self.problems.append(i18n.say(
                '{cable} ends in {other} at its other end. A TAC names one connector, {connector}, so '
                '{other} is not kept.', cable=title, other=conn_b, connector=conn_a or i18n.say('none')))
        return conn_a

    def _fill_blanks(self, cable, plan_cable, unit):
        """A show cable the plan mirrors takes what the plan says of it
        only where the show says nothing: its name, its ends, its mode and
        its length. A value the show has is never changed, and its plugs
        stay as they are."""
        if cable.get('kind') == CAT_SNAKE:
            return
        if not _plan_text(cable.get('name')):
            name = _plan_text(plan_cable.get('name'))
            if name:
                cable['name'] = name
        title = cable.get('name') or i18n.say('A cable of the fiber plan')
        if cable.get('kind') == 'tac' \
                and not _plan_text(cable.get('connector')):
            conn = self._plan_connector(plan_cable, 'tac', title)
            if conn:
                cable['connector'] = conn
        if cable.get('mode') not in FIBER_MODES:
            mode = _PLAN_MODES.get(plan_cable.get('mode'))
            if mode:
                cable['mode'] = mode
        if _cable_ft(cable.get('ft')) is None:
            length = self._plan_length(plan_cable, unit)
            if length is not None:
                cable['ft'] = _cable_ft(length)

    def _next_seq(self):
        seq = self.project.get('next_processor_seq') or 1
        self.project['next_processor_seq'] = seq + 1
        return seq

    def _bad_strands(self, cable, plan_cable):
        if cable.get('kind') == CAT_SNAKE:
            return
        have = fiber_cable_positions(cable)
        bad = set(fiber_bad_strands(cable))
        add = {n for n in (_plan_int(s) for s in plan_cable.get('bad') or [])
               if n in have} - bad
        if add:
            _set_bad_strands(cable, bad | add)
            self.counts['badStrands'] += len(add)

    # ── runs ──
    def _legs(self, chain):
        """The chain's legs on the show's cables: [{cable, strands, at?}],
        strands None where the plan holds none, `at` None where the barrel
        is at no beach."""
        legs = []
        for i, (ch, near) in enumerate(chain):
            far = 'b' if near == 'a' else 'a'
            assigned = ch.get('assigned')
            strands = [_plan_int(s) for s in assigned] \
                if isinstance(assigned, list) and assigned else None
            if strands is not None and any(s is None for s in strands):
                strands = None
            leg = {'cable': self.cable_map.get(ch.get('cableId')),
                   'strands': strands}
            if i < len(chain) - 1:
                leg['at'] = self._beach_of(self._end_loc(ch, far))
            legs.append(leg)
        return legs

    def _leg_why(self, chain, legs):
        """Why the legs cannot be read at all, as a sentence, or None."""
        for (ch, near), leg in zip(chain, legs):
            if not leg['cable']:
                plan_cable = self.plan_cables.get(ch.get('cableId')) or {}
                return i18n.say('Its fiber, {cable}, did not come in.',
                                cable=_plan_text(plan_cable.get('name')) or i18n.say('a cable of the plan'))
            if 'at' in leg and not leg['at']:
                far = 'b' if near == 'a' else 'a'
                return i18n.say('Its barrel is at {place}, and a barrel sits at a beach.',
                                place=self._loc_name(self._end_loc(ch, far)))
        return None

    @staticmethod
    def _patched(ch, end):
        key = 'patchedA' if end == 'a' else 'patchedB'
        return ch.get(key) is True or ch.get('patched') is True

    def _words(self):
        signals = self.project.get('fiberSignals')
        return lambda held: fiber_holder_words(self.boxes, held, signals)

    def _hold(self, owner, key, legs):
        for i, leg in enumerate(legs):
            for s in leg['strands']:
                self.taken.setdefault((leg['cable'], s), (owner, key, i))

    def _box_chain(self, chain):
        """A chain tagged as one of the show's box links: its earlier legs
        become the Fiber Plan's barrels (add_run_barrels), a link the box
        has none for is made. False where it is no box link of the show (a
        signal then)."""
        ref, chain = self._tag(chain)
        if ref is None:
            return False
        proc_id, box_id, key = ref
        name = self._chain_name(chain)
        entry = self.boxes.get(box_id)
        if entry is None or key not in (entry['res'].get('fiberLinkKeys')
                                        or []):
            self.problems.append(i18n.say('{name}: the plan runs it to a box link this show does not have, '
                                          'so it comes in as a signal.', name=name))
            return False
        raw = entry['raw']
        words = fiber_link_words(self.boxes, box_id, key)
        legs = self._legs(chain)
        why = self._leg_why(chain[-1:], legs[-1:])
        if why:
            self.problems.append(i18n.say('{run}: {why} It comes in as a signal.', run=words, why=why))
            return False
        box_leg, via = legs[-1], legs[:-1]
        own = resolved_fiber_links(raw).get(key)
        if own and 'copper' in own:
            self.problems.append(i18n.say("{run} runs on Cat cable in the show, so the plan's fiber for it "
                                          "comes in as a signal.", run=words))
            return False
        made = False
        if own:
            if own['cable'] != box_leg['cable']:
                self.problems.append(i18n.say(
                    "{run} runs on {cable} in the show and on {other} in the plan. The show's is kept, and "
                    "the plan's comes in as a signal.", run=words,
                    cable=(self.cables.get(own['cable']) or {}).get('name') or i18n.say('a cable'),
                    other=self.cables[box_leg['cable']].get('name') or i18n.say('another cable')))
                return False
            strands = list(own['strands'])
            # a link the show has stays where it is, even on a strand the
            # plan marks bad: said, never moved quietly
            cable = self.cables.get(own['cable']) or {}
            bad = [s for s in strands if s in fiber_bad_strands(cable)]
            if bad:
                which = functools.reduce(lambda a, b: i18n.say('{a} and {b}', a=a, b=b),
                                         [_strand_said(s, cable) for s in bad])
                self.problems.append(i18n.sayn(
                    '{run}: {cable} strand {strands} is bad, and the link is still on it. Pick another strand.',
                    '{run}: {cable} strands {strands} are bad, and the link is still on them. Pick another strand.',
                    len(bad), run=words, cable=cable.get('name') or i18n.say('Its cable'), strands=which))
        else:
            cable = self.cables[box_leg['cable']]
            strands = box_leg['strands'] or fiber_next_free(
                cable, self.taken, fiber_link_need(raw, cable))
            why = check_fiber_link(self.boxes, self.cables, box_id, key,
                                   box_leg['cable'], strands,
                                   taken=self.taken) if strands else \
                i18n.say('{cable} has no free strands left.', cable=cable.get('name') or i18n.say('Its cable'))
            if why:
                self.problems.append(i18n.say('{run}: {why} It comes in as a signal.', run=words, why=why))
                return False
            link = {'cable': box_leg['cable'], 'strands': list(strands)}
            ch, near = chain[-1]
            far = 'b' if near == 'a' else 'a'
            patched = {'processor': self._patched(ch, near),
                       'breakout': self._patched(ch, far)}
            if any(patched.values()):
                link['patched'] = patched
            raw.setdefault('fiberLinks', {})[key] = link
            self._hold(box_id, key, [link])
            self.counts['linksMade'] += 1
            self.written.append((box_id, key))
            made = True
        if via:
            why = self._leg_why(chain[:-1], via)
            if not why:
                fitted, why = fit_fiber_legs(
                    self.cables, via, len(strands), self.taken,
                    self.beach_set, exclude={box_leg['cable']},
                    closed=False, pick=True, words=self._words())
            if not why:
                for leg, (ch, near) in zip(fitted, chain):
                    far = 'b' if near == 'a' else 'a'
                    patched = {'processor': self._patched(ch, near),
                               'breakout': self._patched(ch, far)}
                    if any(patched.values()):
                        leg['patched'] = patched
                _made, why = add_run_barrels(
                    self.project, fitted + [{'cable': box_leg['cable'],
                                             'strands': list(strands)}])
            if why:
                self.problems.append(i18n.say_all([
                    i18n.say('{run}: the legs before its barrel did not come in.', run=words), why]))
            else:
                for i, leg in enumerate(fitted):
                    for s in leg['strands']:
                        self.taken.setdefault((leg['cable'], s),
                                              (box_id, key, i))
                self.counts['runsWithBarrels'] += 1
                if not made:
                    self.written.append((box_id, key))
        self._patch_notes(chain, words)
        return True

    def _signal(self, chain):
        """A chain that is no box link of the show: a signal, with its legs
        where they hold and with none (reported) where they do not."""
        name = self._chain_name(chain)
        first = chain[0][0]
        flow = _plan_text(first.get('flow'))
        # from the sending end of a one way line, else the left of the sheet
        sends = {'a2b': 'a', 'b2a': 'b'}.get(flow)
        last, last_near = chain[-1]
        last_far = 'b' if last_near == 'a' else 'a'
        if sends:
            if chain[0][1] != sends:
                chain = self._flip(chain)
        else:
            rank = lambda loc: (self.locations.get(loc) or {}).get('rank', 1)  # noqa: E731
            head = rank(self._end_loc(chain[0][0], chain[0][1]))
            tail = rank(self._end_loc(last, last_far))
            if isinstance(head, (int, float)) and isinstance(tail, (int, float)) \
                    and tail < head:
                chain = self._flip(chain)
        ch0, near0 = chain[0]
        chn, nearn = chain[-1]
        farn = 'b' if nearn == 'a' else 'a'
        type_id = _plan_text(first.get('type'))
        kind = fiber_signal_type(type_id)
        count = _plan_int(first.get('strands'))
        raw = {'id': f'sig{self._next_seq()}', 'name': name,
               'type': kind['id']}
        if count and count >= 1 and count != kind['strands']:
            raw['count'] = count
        for end, (ch, side) in (('from', (ch0, near0)), ('to', (chn, farn))):
            spot = {'place': self.place.get(self._end_loc(ch, side))}
            for key, field in (('device', 'Name'), ('port', 'Port')):
                text = _plan_text(ch.get(side + field))
                if text:
                    spot[key] = text
            raw[end] = spot
        legs = self._legs(chain)
        why = self._leg_why(chain, legs)
        if not why:
            fitted, why = fit_fiber_legs(
                self.cables, [dict(leg) for leg in legs],
                fiber_signal_need(raw), self.taken, self.beach_set,
                closed=True, pick=True, words=self._words())
        if why:
            raw['legs'] = []
            self.counts['signalsWithoutFiber'] += 1
            self.problems.append(i18n.say('{name} is a signal with no fiber yet: {why}', name=name, why=why))
        else:
            raw['legs'] = fitted
            patched = {'from': self._patched(ch0, near0),
                       'to': self._patched(chn, farn)}
            if any(patched.values()):
                raw['patched'] = patched
        signal = _fiber_signal(raw)
        self.project.setdefault('fiberSignals', []).append(signal)
        self._hold(signal['id'], None, signal['legs'])
        self.counts['signals'] += 1
        if signal['legs']:
            self.written.append((signal['id'], None))
        self._patch_notes(chain, name)

    def _patch_notes(self, chain, words):
        for ch, _e in chain:
            notes = [t for t in (_plan_text(ch.get('patchIn')),
                                 _plan_text(ch.get('patchOut'))) if t]
            if notes:
                self.problems.append(i18n.say('The patch notes on {run} were not brought in: {notes}.', run=words,
                                              notes=', '.join(f'"{t}"' for t in notes)))
                return

    # ── after ──
    def _runs_now(self):
        out = {}
        legs = FiberLegIndex(self.project)
        for rec in _link_records(self.project.get('processors') or []):
            for key, link in resolved_fiber_links(rec).items():
                out[(rec['id'], key)] = [
                    (leg['cable'], list(leg.get('strands') or []),
                     leg.get('at')) for leg in fiber_link_legs(link, legs)]
        for signal in resolved_fiber_signals(self.project):
            out[(signal['id'], None)] = [
                (leg['cable'], list(leg['strands']), leg.get('at'))
                for leg in signal['legs']]
        return out

    def _run_words(self, ref):
        owner, key = ref
        if key is None:
            return _cap(fiber_signal_words(_signal_by_id(
                self.project.get('fiberSignals'), owner)))
        return fiber_link_words(self.boxes, owner, key)

    def _unused_ends(self):
        """A cable no run takes keeps only the beaches it runs between: an
        end at a screen is said."""
        used = fiber_cables_in_use(self.project)
        for plan_id, cable_id in self.cable_map.items():
            if cable_id in used or cable_id not in self.made:
                continue
            plan_cable = self.plan_cables[plan_id]
            cable = self.cables.get(cable_id) or {}
            for loc_key in ('fromLoc', 'toLoc'):
                place = self.place.get(plan_cable.get(loc_key))
                if place and place.startswith(FIBER_SCREEN_PLACE):
                    self.problems.append(i18n.say(
                        '{cable} is laid to the screen {screen}. A cable no run takes yet keeps only the '
                        'beaches at its ends.', cable=cable.get('name') or i18n.say('A cable'),
                        screen=self._loc_name(plan_cable.get(loc_key))))


# ── A barrel cut into a cable ─────────────────────────────────────────────

def fiber_run_ends(project, boxes, owner, key, signals=None):
    """Where a run starts and ends, where anyone said: a box link's
    processor's location and its box's own; a signal's two places."""
    if key is None:
        signal = _fiber_signal(_signal_by_id(signals, owner)) or {}
        return ((signal.get('from') or {}).get('place'),
                (signal.get('to') or {}).get('place'))
    entry = boxes.get(owner) or {}
    proc = next((p for p in (project or {}).get('processors') or []
                 if isinstance(p, dict) and p.get('id') == entry.get('procId')),
                {})
    return proc.get('beachId') or None, (entry.get('raw') or {}).get(
        'beachId') or None


def fiber_cable_runs(boxes, cable_id, signals=None):
    """Every run with a leg on this cable, once each, box links in tree
    order then signals: [(owner, key, leg)]."""
    out = []
    for (cid, _s), held in fiber_strands_taken(boxes, signals=signals).items():
        if cid == cable_id and held not in out:
            out.append(held)
    return out


# ── Backup processors: the load migration and the follow ─────────────────

def migrate_backup_processors(project):
    """The 2026-09-25 migration, run on the load funnels. Idempotent, and a
    project with no processors is left untouched. Returns True where
    anything moved.

    1. A chassis mirrored card for card by ONE other unit of the same model
       - what the bar used to derive as "Whole unit" - becomes that main's
       backup unit (backupUnit, named as the partner was), the partner's
       record goes, and the partner's boxes' fiber moves onto the main's
       matching boxes' backup links. Only where that converts CLEANLY
       (_whole_unit_partner says what that takes); anything else is left
       exactly as it is. A 1:1 pairing inside one chassis is in-unit
       redundancy and stays. Only a file from before the option converts:
       a processor this build made or has loaded carries pairingsPerCard,
       and its pairings are per card by choice.
    2. The 1.4.0 beta bound a loop's far box to its near box and kept its
       fiber there, as the near box's backup links. A loop's far box is its
       OWN box now, so each such link moves to the far box's own link of the
       same number, keeping its cable and strands - USR A's b1 becomes USR
       B's p1 - where that link is empty, and is dropped where it is not. A
       box a backup unit feeds keeps its backup links: those are its X2.
    """
    if not isinstance(project, dict) or not project.get('processors'):
        return False
    changed = _adopt_whole_unit_pairings(project)
    # Every processor is now of this build's model: from here on a card
    # paired onto another unit's card is a per-card pairing somebody made,
    # and nothing converts it - not the next undo, not the next load.
    for proc in project.get('processors') or []:
        if isinstance(proc, dict) and not proc.get('pairingsPerCard'):
            proc['pairingsPerCard'] = True
            changed = True
    if _move_beta_loop_links(project):
        changed = True
    return changed


def _slot_cards(proc):
    for slot in (proc or {}).get('slots') or []:
        if (slot or {}).get('card'):
            yield slot, slot['card']


def _adopt_whole_unit_pairings(project):
    changed = False
    while True:
        found = _whole_unit_partner(project)
        if not found:
            return changed
        main, partner, moves = found
        name = (partner.get('name') or '').strip()
        main['backupUnit'] = {'name': name}
        main['redundancy'] = False
        for _slot, card in _slot_cards(main):
            card.pop('backupCardId', None)
        for box, key, link in moves:
            box.setdefault('fiberLinks', {})[key] = link
        project['processors'] = [p for p in project['processors']
                                 if p is not partner]
        changed = True


def _whole_unit_partner(project):
    """The first (main, partner, fiber moves) whose old whole-unit pairing
    converts cleanly into a backup unit, else None.

    Clean means nothing of the partner is lost or left dangling: it is the
    same catalog device as the main, its cards the same cards in the same
    modes slot for slot, each backing the main's card in its slot 1:1 (the
    old derivation), and it is nobody's main and backs nothing else. It
    carries nothing of its own the backup unit cannot say - no typed port
    names or templates, no port cables, no pins, no snake members, no
    beach or location - and its boxes are the main's again, trunk for
    trunk and model for model, each link it holds landing on the main
    box's free backup input."""
    processors = project.get('processors') or []
    owner = {}
    for proc in processors:
        for _slot, card in _slot_cards(proc):
            owner[card.get('id')] = proc
    pinned = _pinned_card_ids(project)
    snaked = {m.get('id') for s in show_snakes(project)
              for m in (s.get('members') or []) if isinstance(m, dict)}
    resolved = {p['id']: p for p in resolve_all(processors)}
    for main in processors:
        if main.get('backupUnit') or not main.get('redundancy') \
                or main.get('pairingsPerCard') or not unit_is_chassis(main):
            continue
        cards = list(_slot_cards(main))
        targets = [card.get('backupCardId') for _s, card in cards]
        if not cards or not all(targets) or any(
                card.get('redundancyMode') not in (None, '', '1to1')
                for _s, card in cards):
            continue
        partner = owner.get(targets[0])
        if partner is None or partner is main \
                or partner.get('deviceId') != main.get('deviceId') \
                or partner.get('backupUnit'):
            continue
        theirs = list(_slot_cards(partner))
        if [c.get('id') for _s, c in theirs] != targets \
                or [s.get('index') for s, _c in theirs] \
                != [s.get('index') for s, _c in cards]:
            continue
        if any((a.get('deviceId'), a.get('mode')) != (b.get('deviceId'),
                                                      b.get('mode'))
               for (_s, a), (_t, b) in zip(cards, theirs)):
            continue
        # nobody else points into the partner, and it points nowhere
        partner_cards = {c.get('id') for _s, c in theirs}
        if any(c.get('backupCardId') in partner_cards
               or any((v or {}).get('cardId') in partner_cards
                      for v in (c.get('backupPorts') or {}).values())
               for p in processors if p is not main
               for _s, c in _slot_cards(p)):
            continue
        if any(c.get(k) for _s, c in theirs
               for k in ('backupCardId', 'backupPorts', 'portNames',
                         'returnPortNames', 'portLabelTemplate',
                         'returnLabelTemplate', 'portCables', 'snakes')):
            continue
        if partner_cards & pinned or partner_cards & snaked:
            continue
        moves = _partner_box_moves(main, partner, resolved, snaked)
        if moves is None:
            continue
        return main, partner, moves
    return None


def _pinned_card_ids(project):
    """Every card id a screen's port is pinned to."""
    out = set()

    def walk(node):
        if isinstance(node, dict):
            if isinstance(node.get('cardId'), str):
                out.add(node['cardId'])
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
    walk(project.get('port_assignments'))
    return out


def _partner_box_moves(main, partner, resolved, snaked):
    """[(main box raw, backup key, link)] for the partner's boxes' fiber, or
    None where a box does not convert cleanly."""
    rmain, rpart = resolved.get(main.get('id')), resolved.get(partner.get('id'))
    if not rmain or not rpart:
        return None
    raw_main = {c.get('id'): c for _s, card in _slot_cards(main)
                for c in card.get('cvts') or []}
    raw_part = {c.get('id'): c for _s, card in _slot_cards(partner)
                for c in card.get('cvts') or []}
    mcards = {s.get('index'): s.get('card') for s in rmain.get('slots') or []}
    moves = []
    for slot in rpart.get('slots') or []:
        pcard, mcard = slot.get('card'), mcards.get(slot.get('index'))
        if not pcard:
            continue
        pboxes = pcard.get('cvts') or []
        mboxes = mcard.get('cvts') or []
        mine = {(b.get('trunkIndex'), b.get('deviceId')): b for b in mboxes}
        if len(pboxes) != len(mboxes) or len(mine) != len(mboxes):
            return None
        for pbox in pboxes:
            mbox = mine.get((pbox.get('trunkIndex'), pbox.get('deviceId')))
            praw = raw_part.get(pbox.get('id')) or {}
            if mbox is None or pbox.get('id') in snaked or any(
                    praw.get(k) for k in ('portCables', 'snakes', 'location',
                                          'beachId', 'portLabelTemplate',
                                          'returnLabelTemplate', 'fiberType',
                                          'fiberFt')):
                return None
            links = resolved_fiber_links(praw)
            if not links:
                continue
            if not box_backup_ports(get_device(mbox.get('deviceId'))):
                return None
            mraw = raw_main.get(mbox.get('id')) or {}
            have = resolved_fiber_links(mraw)
            for key, link in links.items():
                target = 'b' + key[1:] if key.startswith('p') else None
                if target is None or target in have:
                    return None
                moves.append((mraw, target, link))
    return moves


def _move_beta_loop_links(project):
    processors = project.get('processors') or []
    carrying = any(
        isinstance(cvt.get('fiberLinks'), dict)
        and any(str(k).startswith('b') for k in cvt['fiberLinks'])
        for proc in processors for _slot, card in _slot_cards(proc)
        for cvt in card.get('cvts') or [])
    if not carrying:
        return False
    boxes = fiber_box_index(processors)
    ordered = sorted(boxes.items(), key=lambda kv: kv[1]['order'])
    far_of = {}
    for bid, entry in ordered:
        near = entry['res'].get('backupOf')
        if near in boxes and near != bid and near not in far_of \
                and boxes[near]['cardId'] == entry['cardId']:
            far_of[near] = bid
    changed = False
    for bid, entry in ordered:
        raw, res = entry['raw'], entry['res']
        links = raw.get('fiberLinks')
        if not isinstance(links, dict):
            continue
        keys = sorted(k for k in links if str(k).startswith('b')
                      and k not in (res.get('fiberLinkKeys') or []))
        if not keys:
            continue
        far = boxes.get(far_of.get(bid))
        if far is not None and far['raw'].get('unbound'):
            far = None
        for key in keys:
            link = links.pop(key)
            changed = True
            own = 'p' + str(key)[1:]
            if far is None or own not in (far['res'].get('fiberLinkKeys')
                                          or []):
                continue
            theirs = far['raw'].get('fiberLinks')
            if isinstance(theirs, dict) and _fiber_link(theirs.get(own)):
                continue
            if not isinstance(theirs, dict):
                theirs = far['raw']['fiberLinks'] = {}
            theirs[own] = link
        if not links:
            raw.pop('fiberLinks', None)
    return changed


def stock_default_cvts(project):
    """Put the shop-default boxes back on a boxless requires-distribution
    device, in a project saved before new_processor stocked them at birth.

    A boxless SX40 is never a state somebody chose: the device has no
    fixture ports of its own, so every port it will ever drive comes out of
    a box (the 2026-08-25 ruling: "The sx40 by default has to use 10 port
    breakout boxes"). An empty cvts list on its fixed card is therefore a
    pre-stocking save, and it gets exactly what a fresh add gets - one
    default box per trunk. The same narrowness as the birth rule holds: a
    card with even ONE box is somebody's arrangement and stays theirs, a
    device with no documented default gains nothing, and a chassis's cards
    are picked by hand so its emptiness means empty slots, not a legacy
    file. Runs where a whole project ENTERS server state, never on a read -
    a GET must not mutate, and the file must heal whether or not the panel
    is ever opened. Idempotent: the boxes it stocks are the boxes that stop
    it stocking any next time through.
    """
    for proc in (project or {}).get('processors') or []:
        device = get_device(proc.get('deviceId'))
        if not device or device.get('form') == 'chassis':
            continue
        default_box = device.get('defaultCvt')
        trunks = device.get('trunks') or 0
        if not (device.get('requiresDistribution') and default_box and trunks):
            continue
        # A non-chassis processor holds one slot with its fixed card in it.
        card = next((s.get('card') for s in proc.get('slots') or []
                     if s.get('card')), None)
        if card is None or card.get('cvts'):
            continue
        # Ids come off the project's own counter, the way every hand-added
        # box's do - but a legacy file's counter can trail the ids already
        # in it (or be missing outright), so each candidate run is checked
        # against every id in the tree and a taken run is skipped, never
        # reused: a reused id would land edits on the wrong box.
        taken = set()
        for p in project.get('processors') or []:
            taken.add(p.get('id'))
            for slot in p.get('slots') or []:
                if slot.get('card'):
                    taken.add(slot['card'].get('id'))
                    for cvt in slot['card'].get('cvts') or []:
                        taken.add(cvt.get('id'))
        while True:
            seq = project.get('next_processor_seq') or 1
            project['next_processor_seq'] = seq + 1
            minted = [f'{seq}f{i}' for i in range(trunks)]
            if all(f'cvt{m}' not in taken for m in minted):
                break
        card['cvts'] = [box for box in
                        (new_cvt(default_box, m) for m in minted) if box]


def reslot_chassis_units(project):
    """Give a unit that became a chassis its empty slots back.

    An SQ200 saved before 2026-09-28 was a one-box unit: one slot holding
    a fixed card of its own model, with no port (its count was unknown)
    and no box (it had no trunks). The owner's ruling that day made it a
    two-output unit - OUT 1 and OUT 2, a QD-S on each - so such a record
    gets the chassis's slots, empty, and keeps its name, redundancy and
    backup unit. Only where every filled slot holds a fixed card of the
    processor's OWN model - a shape no chassis has - so nothing else is
    touched. Pins that pointed at the old card read as a card no longer in
    the project, with Release offered, never silently moved. Runs where a
    whole project enters server state (beside stock_default_cvts), never on
    a read. Idempotent. Returns the ids reshaped, for the caller to log.
    """
    out = []
    for proc in (project or {}).get('processors') or []:
        device = get_device((proc or {}).get('deviceId'))
        if not is_chassis(device):
            continue
        cards = [s['card'] for s in proc.get('slots') or []
                 if (s or {}).get('card')]
        if not cards or not all(c.get('fixed') and c.get('deviceId')
                                == proc.get('deviceId') for c in cards):
            continue
        proc['slots'] = [{'index': i, 'card': None} for i in
                         range((device.get('slots') or {}).get('count') or 0)]
        out.append(proc.get('id'))
    return out


def settle_redundancy_mixed(project):
    """Hold each processor's `redundancyMixed` to its one shape.

    The flag is the bar's Mixed segment, remembered where the cards happen
    to agree (owner, 2026-10-29: "i want to leave the bar. so i think
    adding mixed makes the most sense"). It is stored only as `True`, only
    with redundancy on, and only on a unit that can mix
    (mixed_redundancy_refusal); anything else - a hand-edited file, a
    payload from a build that never had it - is dropped, so a file with no
    Mixed pick carries no key. Runs where a whole project ENTERS server
    state (file load, undo/redo, every project POST), never on a read.
    Idempotent. Cards are never touched: a chassis whose cards disagree
    reads as Mixed whatever this flag says.
    """
    for proc in (project or {}).get('processors') or []:
        if not isinstance(proc, dict) or 'redundancyMixed' not in proc:
            continue
        if proc.get('redundancyMixed') is not True \
                or not proc.get('redundancy') \
                or mixed_redundancy_refusal(proc):
            proc.pop('redundancyMixed', None)


def adopt_fixed_card_names(project):
    """Move a name typed on a one-box unit's fixed card up to the unit.

    Until 1.3.0 the tray drew two name fields for a one-box unit - the
    processor's strip and its fixed card's strip - and a name typed on the
    card silently outranked the unit's own (a port's label took the nearest
    named level upstream). The ruling (2026-09-24) leaves such a unit ONE
    name slot, the processor's, and the card's name is no longer read. So a
    file saved with the name on the card would come back unlabeled: this
    pass adopts the card's name as the unit's where the unit has none, and
    clears the card's either way, so the file carries nothing invisible. A
    chassis's slot cards are parts with names of their own and are left
    alone. Runs where a whole project ENTERS server state (the same funnel
    as stock_default_cvts), never on a read. Idempotent: a cleared card is
    what stops it acting next time through. Returns one record per unit it
    touched, for the caller to log.
    """
    moved = []
    for proc in (project or {}).get('processors') or []:
        if unit_is_chassis(proc) or not get_device(proc.get('deviceId')):
            continue
        for slot in proc.get('slots') or []:
            card = (slot or {}).get('card')
            if not card:
                continue
            typed = (card.get('name') or '').strip()
            if not typed:
                continue
            adopted = not (proc.get('name') or '').strip()
            if adopted:
                proc['name'] = typed
            card['name'] = ''
            moved.append({'processorId': proc.get('id'),
                          'deviceId': proc.get('deviceId'),
                          'cardId': card.get('id'), 'cardName': typed,
                          'adopted': adopted,
                          'unitName': proc.get('name') or ''})
    return moved


# ── Labels ────────────────────────────────────────────────────────────────

def render_port_label(name, template, number):
    text = template if template else DEFAULT_PORT_LABEL_TEMPLATE
    return text.replace('{name}', name or '').replace('#', str(number))


def derive_return_label(label):
    """The return end's name when nobody typed one: the primary with its
    leading P turned into an R, else the primary with an R after it.

    P is primary and R is redundant - that is what the screen's own templates
    say (P# out, R# back), and a card named P1 has to read the same way: P1-1
    out, R1-1 back. P1-1R is two statements of "primary" wrapped round one of
    "redundant", and it is not what anyone on a loom calls the backup. Case
    follows the name (p1-1 back as r1-1) because the label is the name as the
    hand typed it, not a normalized copy.

    The P is a prefix only when what follows it is not a letter - a digit
    (P1-1), a separator (P-1), or nothing at all (P). A P that begins a word
    - PORT-3, PANEL-2, Px - is the first letter of a name, not a mark of
    "primary", and there is nothing to swap. Those, and every primary with
    no P at all - SR-1, HOUSE-LEFT - keep the R after them, so a drawing
    already issued with SR-1R on it prints SR-1R again. Whether those want
    a rule of their own is an open question, not one to answer by inventing
    it here.

    This is the one statement of the rule. The client has a copy for the
    panel's placeholders and for the frame loop, and a test holds the two
    byte-for-byte - which is why "letter" is spelled out as ASCII here rather
    than asked of str.isalpha(), whose answer the client could not match."""
    if not label:
        return None
    second = label[1:2]
    word = ('a' <= second <= 'z') or ('A' <= second <= 'Z')
    if not word:
        if label[0] == 'P':
            return 'R' + label[1:]
        if label[0] == 'p':
            return 'r' + label[1:]
    return f'{label}R'


def typed_port_label_template(node):
    """The label template somebody CHOSE, or '' - what the panel's Label box
    shows as a value, with the default left to its placeholder.

    A stored copy of the default reads as absent: every card and box created
    before v0.11.2 was stamped with '{name}-#' at birth, so in an old file
    that text is the absence of a choice, not one - and a hand that types the
    default has chosen exactly what the placeholder already promised, so
    nothing is lost by showing it as the placeholder either. Rendering is
    untouched either way; render_port_label falls back to the same default
    whether the key holds it, holds '', or is gone."""
    text = ((node or {}).get('portLabelTemplate') or '').strip()
    return '' if text == DEFAULT_PORT_LABEL_TEMPLATE else text


def _stored_port_name(card, store, number):
    names = (card or {}).get(store) or {}
    value = names.get(str(number))
    if value is None:
        value = names.get(number)
    value = (value or '').strip()
    return value or None


def _store_port_name(card, store, number, name):
    names = card.setdefault(store, {})
    text = (name or '').strip()
    if text:
        names[str(number)] = text
    else:
        names.pop(str(number), None)
        names.pop(number, None)
    if not names:
        card.pop(store, None)
    return text or None


def port_name(card, number):
    """A name typed onto ONE port of one card, or None.

    Stored on the card and keyed by the CARD's own port number, because that is
    the port - a breakout box is where it comes out, not a second port. Keys arrive as
    strings from JSON and as ints from Python, so both are read; blank is not a
    name, it is the absence of one, and returns None so the generated label
    takes back over.
    """
    return _stored_port_name(card, 'portNames', number)


def set_port_name(card, number, name):
    """Name one port by hand, or hand it back to the template with a blank.

    Clearing DELETES the key rather than storing an empty string. A port with
    no name is the normal state of every port, and a card carrying forty empty
    strings would put them in the saved file of anyone who typed a name and
    thought better of it.
    """
    return _store_port_name(card, 'portNames', number, name)


def return_port_name(card, number):
    """The name typed onto the RETURN end of one port, or None.

    A redundant loop leaves a socket and comes back to it, so the return end is
    the same port - which is why this lives beside portNames on the card and is
    keyed the same way. It is a separate store rather than a suffix rule on the
    primary because the whole point of typing one is that the house does NOT
    call the return end what derive_return_label says: the backup loom is
    often labeled off its own series (BU-1 back for SR-1 out).
    """
    return _stored_port_name(card, 'returnPortNames', number)


def set_return_port_name(card, number, name):
    """Name one port's return end, or hand it back to the derived return
    (derive_return_label) with a blank.

    Same clearing rule as set_port_name, for the same reason: an untyped return
    end is the normal state of every port, and it must leave nothing behind in
    the saved file.
    """
    return _store_port_name(card, 'returnPortNames', number, name)


def _label_owner(cvt, card, proc):
    """The nearest NAMED device upstream of a port, and nothing else.

    A fiber card's ports physically arrive at a breakout box, so that box is what a tech
    stands in front of and its name wins. Failing that the card, failing that
    the processor. If nothing upstream carries a name there is no
    processor-derived label at all - the caller falls back to the screen's own
    portLabelTemplatePrimary / Return, which is what every project did before
    processors existed and what every project with no processor still does.
    """
    for node, source in ((cvt, 'cvt'), (card, 'card'), (proc, 'processor')):
        # A one-box unit's fixed card IS the processor, and the unit has one
        # name slot - the processor's (ruling, 2026-09-24). Whatever a legacy
        # file or a stray PUT left on the card is not a name the tray offers
        # or a label reads; the processor's name is the unit's.
        if source == 'card' and card_is_unit_face(node, proc):
            continue
        if node and (node.get('name') or '').strip():
            return node, source
    return None, None


# ── Resolution ────────────────────────────────────────────────────────────

def _fiber_ft(value):
    """A stored fiber length as a positive number of feet, else None."""
    try:
        ft = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(ft) or ft <= 0:
        return None
    return int(ft) if ft == int(ft) else ft


def _trunk_title(device, unit, index, takes=1):
    """One trunk (or a run of `takes`) as the card's face prints it: the
    unit's title and letter on a card that is a unit of its own ("QD 1 A"),
    "OPT 2" ("OPT 1-2") where the catalog documents the card's trunkWord,
    else the app's own letter, "trunk B"."""
    first = chr(ord('A') + index)
    letter = (f'{first}-{chr(ord("A") + index + takes - 1)}'
              if takes > 1 else first)
    word = ((device or {}).get('trunkWord') or '').strip()
    if unit:
        return f'{unit} {letter}'
    if word:
        last = index + takes
        return (f'{word} {index + 1}-{last}' if takes > 1
                else f'{word} {index + 1}')
    return i18n.say('trunk {letter}', letter=letter)


def switch_letters(cvts):
    """{box id: letter} for the switches on one HELIOS that need telling
    apart: two or more of one model, each on its default name. A switch
    alone of its model is not in it and keeps the plain name (owner,
    2026-12-21: letters where several share a processor, "unless renamed").

    The letter is the output the switch is on, the way an XD on output B is
    "XD B": "RS12 / MSM4214X B", or "A-B" for one on 20G. So a switch keeps
    its letter when the one before it goes, as it keeps its output
    (hold_box_trunks). A name typed on another box here that already reads
    the same sends it on to the next letter no typed name and no output in
    use has. Worked out every resolve and stored nowhere: a show saved
    before reads its letters on open, unchanged.
    """
    def same(text):
        return ' '.join(str(text or '').split()).casefold()

    models = [box['deviceId'] for box in cvts]
    runs = {box['id']: range(box['trunkIndex'],
                             box['trunkIndex'] + (box['trunksIn'] or 1))
            for box in cvts}
    in_use = {n for run in runs.values() for n in run}
    # A typed name, as typed and as the paper prints it with the model in
    # front (box_model_title).
    named = [box for box in cvts if (box['name'] or '').strip()]
    taken = {same(text) for box in named
             for text in (box['name'], box_model_title(box))}
    out = {}
    for box in sorted(cvts, key=lambda b: b['trunkIndex']):
        if (box['name'] or '').strip() or models.count(box['deviceId']) < 2:
            continue
        run = runs[box['id']]
        letter = _letters(run[0])
        if len(run) > 1:
            letter += f'-{_letters(run[-1])}'
        n = run[-1]
        while same(f'{box["deviceName"]} {letter}') in taken:
            n += 1
            while n in in_use:
                n += 1
            letter = _letters(n)
        taken.add(same(f'{box["deviceName"]} {letter}'))
        out[box['id']] = letter
    return out


def _number_spans(numbers):
    """Socket numbers as runs - '11-20', '1-10, 21-25', '7' - sorted."""
    runs = []
    for n in sorted(set(numbers)):
        if runs and n == runs[-1][1] + 1:
            runs[-1][1] = n
        else:
            runs.append([n, n])
    return ', '.join(f'{a}-{b}' if b > a else f'{a}' for a, b in runs)


def halves_split(numbers):
    """The split (halves) pairing over the ports a card really has: the
    front ceil(n/2) are mains, each returned on the port half the list
    further on - (main, backup) pairs. Over a list, never a range, because
    a box-fed card's ports can have a hole in them (owner, 2026-10-04, on a
    box missing between boxes: "we should throw an error but only do real
    ports beyond that"): an enhanced H_4xfiber with CVT10s on OPT 1, 3 and
    4 is ports 1-10 and 21-40, so 1-10 and 21-25 are backed by 26-40, and
    nothing is paired onto 11-20, which no box delivers. On a card whose
    ports run 1..N it is the old arithmetic exactly - N returned half a
    card on, the middle port of an odd count a main with no backup."""
    real = sorted(numbers)
    half = len(real) - len(real) // 2
    return [(real[i], real[i + half]) for i in range(len(real) // 2)]


def _halves_spans(ports):
    """halves_split over a resolved card's real ports, as the two runs the
    gear's Split tip names: {'mains': '1-10, 21-25', 'backs': '26-40'}, or
    None where there is no pair to make."""
    pairs = halves_split(p['number'] for p in ports
                         if not p['beyondCeiling'])
    if not pairs:
        return None
    return {'mains': _number_spans(m for m, _b in pairs),
            'backs': _number_spans(b for _m, b in pairs)}


def _usable_ports(shape, ceiling, device):
    """What a redundancy shape leaves usable on a card of `ceiling` ports:
    half under sequential and halves - and, on a trunk-paired unit running
    only some of its loops, the ceiling less one trunk's block per loop
    (A to B alone on an SX40 leaves 30 of 40)."""
    if shape['mode'] == 'across':
        # The near QD-S keeps every socket; the far one is all returns.
        return ceiling if shape.get('role') == 'near' else 0
    if not ceiling or shape['mode'] not in ('sequential', 'halves'):
        return ceiling
    per_trunk = (device or {}).get('portsPerTrunk')
    if shape.get('level') == 'trunk' and per_trunk \
            and shape.get('pairs') is not None:
        return max(0, ceiling - per_trunk * len(shape['pairs']))
    return ceiling - ceiling // 2


def _copy_trunk_list(device, unit, cvts, copy_kind, block_count, trunks):
    """Each copy trunk of a card whose mode says what its copies carry, as
    {trunkIndex, trunkTitle, copiesTrunk, copiesTitle, boxId, boxTitle,
    role} - the box on it (a box taking two trunks covers both) and that
    box's copyRole, or None for an empty trunk. [] where the mode has no
    copy trunks (copy_trunks None) or no block model applies."""
    if not copy_kind or not block_count or trunks <= block_count:
        return []
    out = []
    for index in range(block_count, trunks):
        box = next((c for c in cvts if not c['beyondTrunks']
                    and c['trunkIndex'] <= index
                    < c['trunkIndex'] + (c['trunksIn'] or 1)), None)
        copies = index % block_count
        out.append({
            'trunkIndex': index,
            'trunkTitle': _trunk_title(device, unit, index),
            'copiesTrunk': copies,
            'copiesTitle': _trunk_title(device, unit, copies),
            'boxId': box['id'] if box else None,
            'boxTitle': box.get('displayTitle') if box else None,
            'role': ((box['copyRole'] or box.get('copyInputRole'))
                     if box else None),
        })
    return out


def _next_box_on_copy(card, taken, trunks, block_count):
    """Whether one more box added to this card lands on a copy trunk, or
    brings a default pair whose second box does (default_backup_pair):
    the lowest free trunk is past the primaries, or the pair is on."""
    if not block_count or trunks <= block_count:
        return False
    free = [t for t in range(trunks) if t not in taken]
    if not free:
        return False
    if free[0] >= block_count:
        return True
    return default_backup_pair(card)


def resolve_card(card, proc):
    """Expand one card into its ports, with the label each port carries."""
    device = get_device(card.get('deviceId')) or {}
    shape = card_redundancy_shape(card, proc, device)
    # REDUNDANCY NEVER RENUMBERS A SOCKET. The ceiling stays the datasheet
    # count under every shape, because the backing ports still EXIST: they
    # are the returns of the mains, and a tech patching a backup loom into
    # socket 21 needs socket 21 on the drawing (the S8 said this first -
    # port 2 is main 1's return, and it stays port 2). The trunk-level fixed
    # pairing (SX40) used to halve the ceiling here instead, which is what
    # the user reported as "limits to 20 primaries but it should be 10 per
    # box" (2026-08-25): halving renumbered box C from sockets 21-30 down to
    # 11-20 and erased 21-40 from the drawing. Now every shape says the same
    # thing - usable capacity halves (`usable` below), the numbering never
    # does, and the pairing lands port-to-port in _apply_backup_mapping. A
    # 1to1 card halves nothing - the backup UNIT is what redundancy consumes
    # - and manual takes only the ports somebody named.
    cap = port_capacity(card.get('deviceId'), card.get('mode'))
    ceiling = cap['count']

    # A TRUNK DELIVERS A BLOCK OF THE CARD'S PORTS. IT DOES NOT CREATE ANY.
    #
    # This is the rule that stops a breakout box inflating a card, and it has to be one
    # rule rather than a case per device, because the same shape turns up on
    # cards that look nothing alike:
    #
    # * H_4xfiber, independent: 32 ports, 8 per trunk, four trunks. Each OPT
    #   carries its own block - 1-8, 9-16, 17-24, 25-32 - and the boxes on them
    #   are the only way to get copper out of the card at all.
    # * H_4xfiber, copy/backup: the same card at 16 ports. OPT 3 and 4 back up
    #   OPT 1 and 2, so the third box delivers ports 1-8 AGAIN.
    # * H_16xRJ45+2xfiber: 16 ports that are already on the front of the card,
    #   and two OPTs that copy Ethernet 1-8 and 9-16. A box here is a different
    #   place to plug into the same sixteen ports, not sixteen more.
    # * MX40 Pro: four trunks that are four distinct blocks in 40-port mode and
    #   two blocks delivered twice in 20-port mode.
    #
    # All four fall out of: chop the card's ports into blocks of portsPerTrunk,
    # and hand trunk N the block (N mod block count). Nothing about that needs
    # to know which device it is looking at, and none of it can add a port -
    # which matters because a card that read 24 ports for a machine with 16
    # would be wrong in the direction that leaves cabinets with nothing to plug
    # into on the day.
    # The model only applies where the device HAS the ports its trunks carry -
    # that is what "a block of the card's ports" means. A HELIOS 8K is 8 ports
    # with eight fiber outs at 12 each: its trunks feed downstream boxes rather
    # than dividing up its own ports, and nothing documents them as copies of
    # one another. Rather than extrapolate a NovaStar card rule onto it, cards
    # of that shape keep the behavior they had before this model existed.
    per_trunk = device.get('portsPerTrunk')
    trunks = device.get('trunks') or 0
    block_count = trunk_blocks(device, ceiling)
    # That HELIOS count is its OUTPUTS, though: 8 fiber outs, each an RS12 of
    # 12 ports. Read as a port ceiling it stopped an 8K at 8 ports however
    # many RS12s hung off it. The ceiling is what the unit drives
    # (drive_count: 8 x 12 = 96); the block model above stays off, so the
    # boxes keep taking consecutive ports from 1 and no saved show's ports
    # are renumbered.
    ceiling = drive_count(device, ceiling)

    # WHICH TRUNK BACKS WHICH IS THE VENDOR'S CALL, NOT A PATTERN. NovaStar
    # documents interleaved copies - OPT 3/4 back up OPT 1/2 - expressed in
    # the card's own MODE: copy-backup halves the block count, so
    # `block = index mod block count` really does deliver ports 1-8 again on
    # OPT 3. Brompton documents ADJACENT pairs, verbatim: "A back up to B,
    # C back up to D automatically; that is the only way it works" - whole
    # boxes, and every box keeps its own sockets: B is 11-20 carrying the
    # returns of A's 1-10, never a second delivery of 1-10. So Brompton's
    # pairing takes nothing from the block arithmetic; it is stated below
    # (paired_backs_up) and wired port-to-port in _apply_backup_mapping.
    paired = bool(shape and shape['forced'] and shape['level'] == 'trunk')

    # A COPY THAT FEEDS A MIRROR SCREEN IS A SOCKET OF ITS OWN. In NovaStar's
    # Copy mode "OPT 3 copies the output on OPT 1, while OPT 4 copies the
    # output on OPT 2" (H15 Specifications V1.15.0 p.36; the enhanced card's
    # OPT 5-8 copy OPT 1-4, p.37), and the copy is cabled to a second screen
    # (owner, 2026-10-30) - so the box on a copy trunk carries a run of its
    # own, and two screens on "port 1" would read as a clash if the copy's
    # sockets kept the primary's numbers. A box on a copy trunk set to
    # MIRROR (copy_trunks: the whole mode, or the box's own copyRole on a
    # per-box mode) therefore numbers its sockets past the mode's count -
    # the copy of OPT 1's port n is card socket n + ceiling - and each says
    # which primary it copies (`mirrorOf`). Its face still reads 1..N
    # (localNumber, the silkscreen ruling). A BACKUP copy keeps the
    # primary's numbers, the delivery-again shape it has always had.
    copy_kind = copy_trunks(device, cap['mode'])
    mirror_numbers = bool(copy_kind in ('mirror', 'per-box') and block_count
                          and ceiling and trunks > block_count)
    mirror_end = (ceiling * ((trunks + block_count - 1) // block_count)
                  if mirror_numbers else 0)
    # Which ports plug in at the card's own RJ45 rather than at the box on
    # the OPT that carries them (plugChoice - the MX40 Pro, the
    # H_16xRJ45+2xfiber): a port is never in both places.
    plug_limit = plug_choice_ports(device)
    at_ethernet = set(ethernet_ports(card, device))

    cvts = []
    claimed = 0
    mirror_claimed = 0
    # Boxes past the last trunk have nothing to hang off, and can_add_cvt now
    # refuses to create one - but a PROJECT can still arrive carrying one, from
    # a file saved before that rule or edited by hand. This branch is the read
    # path staying safe on its own: the box is shown over its ceiling rather
    # than quietly dropped, because a box somebody drew is a box they meant,
    # and it is the only way a card's defined count can exceed its ceiling.
    # Where the block model does not apply at all, boxes simply take
    # consecutive ports from 1 as they always did.
    beyond = 1 if not block_count else max(ceiling or 0, mirror_end) + 1
    # A BOX CONSUMES TRUNKS, NOT JUST PORTS. A CVT4K-S takes two trunks, so
    # two of them fill a four-trunk card and a third has nothing left to plug
    # into. Counting boxes instead of trunks would let three of them read as
    # 48 ports off a machine with 32 and four fibers.
    used_trunks = 0
    taken = set()
    placed_by_id = {}
    # A BOX THAT HOLDS ITS TRUNK KEEPS IT. Boxes take the lowest free run
    # of trunks in list order, so removing box B used to slide C down onto
    # B's trunk - C's sockets renumbered 21-30 to 11-20, its letter changed,
    # and a screen pinned on C's sockets landed on the box that had been D.
    # On a box-fed device the box IS the trunk's ports (there are no others),
    # so a box delete there stamps the survivors' trunks onto their records
    # (hold_box_trunks) and this pre-pass reserves them before anything
    # else is placed: the removed trunk stays empty, its sockets are gone,
    # and a box added afterwards takes it as the lowest free run. A record
    # without a stamp - every box on an unflagged card, and every box of a
    # fresh unit - is placed exactly as before.
    held = {}
    for cvt in card.get('cvts') or []:
        want = held_trunk(cvt)
        takes = box_trunks_in(cvt)
        if want is None or want + takes > trunks:
            continue
        run = range(want, want + takes)
        if any(t in taken for t in run):
            continue
        taken.update(run)
        held[cvt.get('id')] = want
    for cvt in card.get('cvts') or []:
        # a processor in fiber converter mode reads its ranges behind
        # this card (converter_view); every other box is its entry
        cvt_device = converter_view(get_device(cvt.get('deviceId')) or {},
                                    device)
        # What this box really takes - one OPT for a CVT4K-S switched to
        # one input - and so what it really delivers.
        takes = box_trunks_in(cvt, cvt_device)
        size = _cvt_port_count(cvt_device, device, takes)
        used_trunks += takes
        # a straddling box's copy input (below): what it carries, and on
        # which card ports - a mirror's past the count, a backup's the
        # ports it backs up
        across_role = None
        mirror_across = []
        back_numbers = []
        # ...and the box's own output number for each of them, socket by
        # socket (input_sockets): one after another, except on a box
        # whose outputs are locked to its inputs (the CVT4K-S)
        sockets = None
        mirror_sockets = []
        back_sockets = []
        # A box created as another box's BACKUP sits on the trunk that
        # duplicates its primary's - OPT 3 for a primary on OPT 1 - rather
        # than the next one along, or the "pair" would be two boxes carrying
        # different ports. Everything else takes the lowest free run of
        # trunks, which is exactly the old first-come order whenever no
        # backup has jumped the queue.
        index = held.get(cvt.get('id'))
        # ...and a box added as a primary's MIRROR (copyOf - the MX40 Pro's
        # 20-port pair set to Mirror) sits on that same copy trunk.
        primary = placed_by_id.get(cvt.get('backupOf')) \
            or placed_by_id.get(cvt.get('copyOf'))
        if index is None and primary is not None and block_count:
            want = primary['trunkIndex'] + block_count
            if (want + takes <= trunks
                    and all(t not in taken for t in range(want, want + takes))):
                index = want
        if index is None:
            index = 0
            while any(t in taken for t in range(index, index + takes)):
                index += 1
        taken.update(range(index, index + takes))
        copy_role = None
        if block_count and index + takes <= trunks:
            block = index % block_count
            first = block * per_trunk + 1
            over_trunk = False
            # A box can never deliver ports the card does not have, however
            # many trunks it takes in. Reporting its nameplate here is how a
            # wall ends up looking like it has ports that are not there.
            if ceiling and size:
                size = min(size, ceiling - first + 1)
            # On a copy trunk of a mode that says what copies carry, the
            # box is a Mirror or a Backup (copy_trunks): the whole mode's
            # word, or - per box - its record's copyRole, absent reading
            # Backup so a box saved before the choice keeps its shape.
            if copy_kind and index >= block_count:
                if copy_kind == 'per-box':
                    copy_role = ('mirror' if cvt.get('copyRole') == 'mirror'
                                 else 'backup')
                else:
                    copy_role = copy_kind
            if copy_role == 'mirror' and mirror_numbers:
                first += ceiling * (index // block_count)
            numbers = list(range(first, first + (size or 0)))
            # A box STRADDLING the mode's main OPTs and its copy OPTs (a
            # CVT4K-S on OPT 1-2 of a VX1000): its inputs across the split
            # carry the backup - or, by the mode or the box's own pick,
            # the mirror - of the ports their OPT copies (box_input_split).
            spans = bool(copy_kind and index < block_count < index + takes)
            if spans:
                across_role = (('mirror' if cvt.get('copyRole') == 'mirror'
                                else 'backup') if copy_kind == 'per-box'
                               else copy_kind)
            # A box on more than one OPT takes each OPT's ports through its
            # own input (box_input_numbers): a CVT4K-S is 8 outputs an
            # input, so on 10-port OPTs it gives 1-8 and 11-18.
            if takes > 1 and size:
                numbers, across, at, across_at = box_input_layout(
                    cvt_device, index, takes, block_count, per_trunk,
                    ceiling, bool(copy_role == 'mirror' and mirror_numbers),
                    bool(across_role == 'mirror' and mirror_numbers))
                numbers = numbers[:size]
                at = at[:size]
                first = numbers[0] if numbers else first
                size = len(numbers)
                sockets = input_sockets(cvt_device, at)
                if across_role == 'mirror' and mirror_numbers:
                    mirror_across = across
                    mirror_sockets = input_sockets(
                        cvt_device, across_at, len(numbers) + 1)
                elif across_role == 'backup':
                    back_numbers = across
                    back_sockets = input_sockets(
                        cvt_device, across_at, len(numbers) + 1)
        else:
            first = beyond
            block = None
            over_trunk = True
            beyond += size or 0
            numbers = list(range(first, first + (size or 0)))
        earlier = next((c for c in cvts if c['firstPort'] == first), None)
        resolved = {
            'id': cvt.get('id'),
            'deviceId': cvt.get('deviceId'),
            'deviceName': cvt_device.get('name', cvt.get('deviceId')),
            'vendor': cvt_device.get('vendor', ''),
            'name': cvt.get('name', ''),
            # A processor in fiber converter mode: the processor it is
            # (its id and model - the pull list counts it as one), else
            # None / ''.
            'converterOf': cvt_device.get('converterOf') or None,
            'converterModel': (converter_of(cvt_device) or {}).get('name', ''),
            # Why NovaStar's table does not list this converter behind
            # this card (a file edited by hand), else ''.
            'converterRefusal': converter_refusal(cvt_device, device),
            # The line code the sender's fiber runs, where the catalog
            # states it: why a fiber gives 8 ports or 10.
            'lineCode': line_code(device),
            'lineCodePorts': LINE_CODE_PORTS.get(line_code(device)),
            # Only a TYPED template comes back as a value; unset - and the
            # birth-stamped default of old files - reads as '' so the panel
            # shows the derived text where derived text belongs, in the
            # placeholder. Same shape as returnLabelTemplate below it.
            'portLabelTemplate': typed_port_label_template(cvt),
            'returnLabelTemplate': cvt.get('returnLabelTemplate') or '',
            'portCount': size,
            'firstPort': first,
            # The card ports the box delivers, socket by socket (socket 1
            # first): a run from firstPort, except where an input of the
            # box takes fewer ports than its OPT carries (box_input_numbers).
            'portNumbers': numbers + mirror_across,
            # A straddling box's sockets after those, each the backup of
            # one card port (its input on a copy OPT, set to Backup).
            'backNumbers': back_numbers,
            # The number on the box's face for each of those, in the same
            # order: portNumbers' (socketNumbers) and backNumbers'
            # (backSockets). One after another from 1 on most boxes; on a
            # CVT4K-S each input's outputs are its own, so input 2 starts
            # at 9 whatever input 1 fills (input_outputs).
            'socketNumbers': ((sockets if sockets is not None
                               else list(range(1, len(numbers) + 1)))
                              + mirror_sockets),
            'backSockets': back_sockets,
            'trunkIndex': index,
            'trunksIn': takes,
            # The box's input switch (update_cvt's `inputs`): offered only
            # where the catalog documents one input (singleInput), with
            # the nameplate count beside it for the gear's other segment.
            'singleInput': bool(single_input(cvt_device)),
            'inputsFull': trunks_in(cvt_device),
            'inputsDefault': default_inputs(cvt_device),
            'inputWord': box_input_word(cvt_device),
            # What the gear's segments say where the catalog names each
            # setting (the RS12: "10G (one fiber)", "20G (two fibers)"),
            # else None and the segments count inputs.
            'inputLabels': box_input_labels(cvt_device),
            # How many of the box's outputs each input link carries where
            # the catalog says (the RS12 on two fibers: ports 1-6 on the
            # first link, 7-12 on the second), else None.
            'portsPerInput': (cvt_device.get('portsPerInput')
                              if isinstance(cvt_device.get('portsPerInput'), int)
                              else None),
            'trunkBlock': block,
            # A second delivery of ports an earlier box already carries: OPT 3
            # backing up OPT 1, or a copy OPT mirroring the card's own copper.
            'duplicateOf': earlier['id'] if earlier else None,
            # On a copy trunk (copy_trunks): 'mirror' - its sockets carry a
            # mirror screen's runs, numbered past the mode's count - or
            # 'backup'; None on a primary trunk and on every card whose
            # mode says nothing about its copies. `copyRoleChoice` is
            # whether the box itself picks (the MX40 Pro's 20-port mode),
            # and `copiesTrunk` the 0-based primary trunk it copies.
            'copyRole': copy_role,
            'copyRoleChoice': bool((copy_role or across_role)
                                   and copy_kind == 'per-box'),
            # What a straddling box's input on a copy OPT carries:
            # 'backup' or 'mirror'; None on every other box.
            'copyInputRole': across_role,
            'copiesTrunk': block if copy_role else None,
            # The box on the primary trunk this mirror box copies, filled
            # in once every box is placed.
            'mirrorOf': None,
            # The NovaStar pair link, carried through so the panel can say
            # "backs up X" about the box somebody may want to delete.
            'backupOf': cvt.get('backupOf') or None,
            # PORT BY PORT (filled in once every port is enumerated): on a
            # box on a copy OPT set to Backup, each primary port it backs
            # up, [{number, socket, boxId, local}] - the card-wide number,
            # this box's own socket for it, and the primary box carrying
            # it with that box's own number; on a primary box, the backup
            # boxes behind any of its ports, in card order.
            'backsUpPorts': [],
            'backedUpBy': [],
            'beyondTrunks': over_trunk,
            # ...yet a box on a unit whose count is its OUTPUTS (a HELIOS:
            # counts_outputs) stays past the block model above while it
            # hangs on real outputs, trunkIndex to trunkIndex + trunksIn - 1
            # (an RS12 on 20G takes two). The fiber readers (the Fiber Plan
            # tab, the binder's fiber rows) hang it on those outputs, one
            # link an output.
            'onOutputs': bool(over_trunk and counts_outputs(device)
                              and 0 <= index and index + takes <= trunks),
            # Whether the box straddles the mode's main OPTs and its copy
            # OPTs, its own backup loop or mirror (copyInputRole).
            'spansCopy': bool(across_role),
            # The box's fiber trunk, as typed on it (update_cvt): what the
            # fiber is and how long its home run is. '' / None when unset -
            # the pull list lists no fiber for a box without a length, and
            # the binder's band says so.
            'fiberType': (cvt.get('fiberType') or '').strip(),
            'fiberFt': _fiber_ft(cvt.get('fiberFt')),
            # Where the box sits (update_cvt), '' when nobody said: the pull
            # list files the box's rows under this name.
            'location': (cvt.get('location') or '').strip(),
            # The beach the box sits on (update_cvt), None when nobody
            # picked one: the pull list files the box's rows under that
            # beach's name; `location` above is only a record nobody
            # migrated yet.
            'beachId': cvt.get('beachId') or None,
            # The box's fiber links (the fiber-cable section below): which
            # show cable and which strands each of its trunk links takes.
            # `bidi` halves a link to one strand, and is only offered where
            # the catalog's vendor makes BiDi optics (bidiAllowed). The
            # backup link keys a backup unit adds are filled in by
            # resolve_all (_apply_backup_unit).
            'fiberLinks': shown_fiber_links(cvt),
            'fiberLinkKeys': fiber_link_keys(takes, False),
            # Each link by the box's own port name (X1 / X2, OPT 1-4, else
            # Link 1..) - every key the box could carry, backups included.
            'linkTitles': {k: fiber_link_title(k, cvt_device)
                           for k in fiber_link_keys(takes, True)},
            # Whether those names are the maker's own (the catalog's
            # linkPorts) rather than the neutral 'Link 1' - the binder's
            # Breakout boxes table lists a box's inputs only where they are.
            'linkPortsDocumented': link_ports_documented(cvt_device),
            # Whether a link may be copper instead of fiber (the XD).
            'copperLinks': bool(cvt_device.get('copperLinks')),
            'bidi': bool(cvt.get('bidi')),
            # each link's own BiDi switch where it has one (per OPT)
            'linkBidi': {str(k): bool(v) for k, v in
                         (cvt.get('linkBidi') or {}).items()}
            if isinstance(cvt.get('linkBidi'), dict) else {},
            'bidiAllowed': fiber_bidi_allowed(cvt_device),
            # 'single' or 'multi' where the catalog says which fiber the
            # box takes (a CVT10-S, a CVT10-M), else None: the tray, its
            # sheet, the pull list and the binder say it, and a cable never
            # carries both (check_fiber_link).
            'fiberMode': box_fiber_mode(cvt_device),
            # Whether the main's backup unit feeds this box on its backup
            # input (_apply_backup_unit) - the rows X2, OPT 2, OPT 3-4.
            'backupInputs': False,
            # THE BOX'S LINK CAP, in ports' worth of the vendor's per-port
            # capacity, where the card it hangs on documents one (a QD-S
            # output: 10 - the 10G link carries 5.25M px at 8-bit 60 Hz,
            # owner 2026-09-28). port_assignment refuses a placement that
            # pushes the box's summed pixels past it; None everywhere else.
            'linkCapPorts': (device.get('linkCap') or {}).get('ports'),
            # ...and which per-port capacity table it multiplies (the
            # vendor's own - scr_project.PORT_CAPACITY_TABLES' key).
            'linkCapTable': (device.get('linkCap') or {}).get('table'),
            # ...the most one link ever carries, whatever the table says
            # (a HELIOS output: 8.5M px, Release Notes v22.11.1), and the
            # link's rate where the cap names one.
            'linkCapMax': (device.get('linkCap') or {}).get('maxPixels'),
            'linkCapRate': (device.get('linkCap') or {}).get('rate'),
            'ports': [],
        }
        # The box's port cables ride the resolved box, with the connector
        # its sockets FOLLOW (the catalog's word for the box itself, never
        # its card's - see data_port_connector). Snakes are the show's now
        # (project['snakes']) and ride no device.
        resolved['portCables'] = resolved_port_cables(cvt)
        resolved['portConnector'] = data_port_connector(
            cvt_device, None, None, box=True)
        cvts.append(resolved)
        placed_by_id[resolved['id']] = resolved
        if size and copy_role == 'mirror' and mirror_numbers:
            mirror_claimed = max(mirror_claimed, max(numbers))
        elif size:
            claimed = max(claimed, max(numbers))
        if mirror_across:
            mirror_claimed = max(mirror_claimed, max(mirror_across))

    # Each mirror box names the box it copies: the one on its primary trunk.
    for box in cvts:
        if box['copyRole'] == 'mirror':
            mate = next((c for c in cvts if not c['beyondTrunks']
                         and c['trunkIndex'] == box['copiesTrunk']), None)
            box['mirrorOf'] = mate['id'] if mate else None

    # A COPY OPT THAT BACKS UP BINDS ITS BOX. NovaStar documents the
    # H_4xfiber's Backup mode as "OPT 3 serves as the backup of OPT 1,
    # while OPT 4 serves as the backup of OPT 2" (copyTrunks 'backup'; the
    # enhanced card's OPT 5-8 back up OPT 1-4 the same way), and the
    # 2026-09-25 ruling binds a same-processor NovaStar backup to its
    # primary AUTOMATICALLY. So the box on a copy OPT backs up the box on
    # the OPT it copies, whichever came first - the boxes or the mode (a
    # card starts in Independent, where a box comes alone, so boxes put on
    # before Backup carried no link and drew as a "(copy)" box of free
    # sockets). The VX Pros and the VX1000 in Backup and the MCTRL660 Pro
    # bind the same way. On a per-box mode (copyTrunks 'per-box': the MX40
    # Pro's 20-port, the NovaPro UHD and UHD Jr, the MCTRL R5 and MCTRL4K, each
    # catalog entry quoting its own sources in copyTrunksNote) the box set
    # to Backup - the default - binds the same way, and one set to Mirror
    # feeds a mirror instead. Only where the primary box takes exactly the same
    # OPTs: a CVT4K-S on OPT 3-4 copies two CVT10s, not one box.
    # Derived every resolve and stored nowhere, like the fixed pairing
    # below. On a card whose catalog documents copy OPTs, a box that is
    # NOT on a backup copy OPT in the current mode backs nothing up - an
    # Independent card's OPT 3-4 box carries ports 17-32 of its own, a
    # Copy card's feeds a mirror - so a link stored when the pair was made
    # in Backup waits on the record and reads nowhere until Backup is back.
    if any(copy_trunks(device, m.get('id'))
           for m in (device.get('ports') or {}).get('modes') or []):
        for box in cvts:
            if box['copyRole'] != 'backup':
                box['backupOf'] = None
    if copy_kind in ('backup', 'per-box'):
        for box in cvts:
            if box['copyRole'] != 'backup' or box['backupOf']:
                continue
            mate = next((c for c in cvts
                         if not c['beyondTrunks'] and not c['copyRole']
                         and c['trunkIndex'] == box['copiesTrunk']
                         and c['trunksIn'] == box['trunksIn']), None)
            if mate is not None:
                box['backupOf'] = mate['id']

    # The fixed pairing pairs WHOLE BOXES: the box on the second trunk of an
    # adjacent pair is the first one's backup - B carries A's returns, D
    # carries C's - by construction, not by anyone's pick. Said on the
    # resolved box (the same `backupOf` the NovaStar pair stores) so the
    # panel's "backs up A" line reads off one field either way; derived here
    # every resolve and stored nowhere, because a fact of the device is not
    # project state.
    # Only the loops the unit runs pair (shape['pairs'] - "A to B or C to
    # D"): a trunk outside them is a primary with its own box.
    if paired:
        loops = set(shape.get('pairs') or [])
        on_trunk = {c['trunkIndex']: c for c in cvts
                    if c['trunksIn'] == 1 and not c['beyondTrunks']}
        for index, box in on_trunk.items():
            primary = on_trunk.get(index - 1)
            if index % 2 == 1 and (index - 1) in loops and primary \
                    and not box['backupOf']:
                box['backupOf'] = primary['id']

    # WHAT A MESSAGE CALLS EACH BOX, stated once for every reader. Since the
    # 2026-08-27 ruling every box numbers its own sockets from 1, so a bare
    # number only means something beside its box's name - and four boxes all
    # reading "XD" are four sections nobody can tell apart. An
    # unnamed box on a trunked card therefore wears its trunk letter ("A",
    # or "A-B" for one eating two trunks) - the letters the pairing rule
    # itself is written in ("A backs up to B") - while a hand-named box is
    # already told apart by its name. No letter where there is nothing to
    # letter: a card without two trunks, or a box hanging past them.
    #
    # A card that is a unit of its own names its boxes by ITS title and the
    # output letter instead of the box's model: the XD-S on output A of the
    # QD-S on OUT 1 is "QD 1 A" (owner, 2026-09-28) - the way an SX40's XD
    # is "XD A". A name typed on the box still wins.
    #
    # A HELIOS's switch hangs past the block model, so it has no trunk
    # letter of its own; two or more of one model get theirs from
    # switch_letters, and one alone stays plain.
    unit = card_unit_title(card, proc)
    alike = switch_letters(cvts) if counts_outputs(device) else {}
    for box in cvts:
        letter = ''
        if (trunks >= 2 and not box['beyondTrunks']
                and isinstance(box['trunkIndex'], int)
                and box['trunkIndex'] >= 0):
            first = chr(ord('A') + box['trunkIndex'])
            takes = box['trunksIn'] or 1
            letter = (f'{first}-{chr(ord("A") + box["trunkIndex"] + takes - 1)}'
                      if takes > 1 else first)
        box['trunkLetter'] = letter
        box['displayTitle'] = (box['name'] or '').strip() \
            or (f'{unit} {letter}' if unit and letter else '') \
            or ' '.join(filter(None, (box['deviceName'],
                                      letter or alike.get(box['id']))))
        # THE TRUNK AS THE CARD'S FACE PRINTS IT, for paper that names where
        # a box hangs: "OPT 1" ("OPT 1-2" for a box eating two) on a card
        # whose catalog entry documents that word (trunkWord - the NovaStar
        # H cards' notes say OPT), else the app's own letter, "trunk A".
        # Nothing where there is nothing to name. A HELIOS's switch has no
        # trunk letter yet names the outputs it is on (onOutputs):
        # "trunk A", "trunk A-B" for one on 20G.
        box['trunkTitle'] = (_trunk_title(device, unit, box['trunkIndex'],
                                          box['trunksIn'] or 1)
                             if letter or box.get('onOutputs') else '')

    # A box can only claim past the ceiling by hanging off a trunk that is not
    # there - five CVT10s on a four-trunk card. That stays visible rather than
    # being clamped away, because it is a real mistake to make on paper.
    #
    # ON A BOX-FED DEVICE A PORT OUTSIDE A BOX DOES NOT EXIST. The SX40 has
    # no 1G fixture ports of its own - every port it drives comes out of an
    # XD on one of its trunks - and the HELIOS Standard is the same shape
    # behind its RS12s. So on such a card (is_box_fed: the catalog's
    # requiresDistribution, and only that) the enumeration is the boxes'
    # spans and nothing else: `defined` is what the boxes claim, and a
    # number no box covers is skipped rather than listed as a socket of the
    # card's own face. It used to fall through to the ceiling - delete box
    # B off an SX40 and sockets 11-20 came back as loose ports of the unit,
    # took pins, printed on labels and counted in the summaries - which is
    # the ruling (2026-09-24): "I can remove boxes from SX40's but then it
    # adds those ports back to the SX40 outside of an XD box. SX40's can't
    # use ports outside of an XD box. So that makes no sense and we need to
    # remove that functionality" and "same goes for Helios". The fiber-only
    # cards joined them on 2026-10-04 (an H_4xfiber with no CVT has no
    # port - "you cannot show it as having 32 ... without having CVT's").
    # A card that is not flagged keeps its own ports exactly as before.
    box_fed = is_box_fed(device)
    top = claimed if box_fed else max(ceiling or 0, claimed)
    # The mirror boxes' sockets enumerate past the mode's count (above).
    top = max(top, mirror_claimed)
    # THE SAME RULE PAST A DEVICE'S OWN PORTS. An MX40 Pro in 40-port mode
    # has 20 RJ45s of its own; ports 21-40 come out only through breakout
    # boxes on OPT 3/4 (owner, 2026-09-30: "40 port's o mx40 only works with
    # breakouts connected. simple mx40 can only do 20 ports"). So past
    # own_ports a number no box covers is skipped, as on a box-fed card -
    # a bare MX40 Pro lists 20 sockets, not 40 of which half are nowhere.
    own = own_ports(device, cap['mode'])

    ports = []
    for number in range(1, top + 1):
        # More than one box can reach the same port now that a trunk can be a
        # copy of an earlier one. They all list it, because a port really does
        # come out of both boxes - but the FIRST one names it, since the backup
        # is not what anyone patches to or reads a number off.
        covering = [c for c in cvts
                    if c['portCount'] and number in c['portNumbers']]
        # A BACKUP BOX DELIVERS NO PORT OF ITS OWN (owner, 2026-11-02: "A
        # backup port never adds to the card's or processor's port
        # count"). A box on a copy OPT set to Backup copies what its
        # primary OPT carries, so it backs up a number only where the port
        # exists without it: on a box on a primary OPT, or on the unit's
        # own Ethernet port where the unit has one (owner, 2026-11-02:
        # "you could use 16 ports on processor and then opt 3/4 for 16
        # ports of backup/copy"). A CVT10 on OPT 6 of an enhanced
        # H_4xfiber behind a CVT4K-S on OPT 1-2 backs up 11-16, and its
        # sockets for 17-20, which no primary box has and the box-fed card
        # has no Ethernet for, are not ports. The backups are set aside
        # here and join the port once it is known to exist (below).
        backing = []
        if copy_kind in ('backup', 'per-box'):
            backing = [c for c in covering if c['copyRole'] == 'backup']
            covering = [c for c in covering if c['copyRole'] != 'backup']
            # ...and a straddling box's input on a copy OPT, set to Backup
            backing += [c for c in cvts if number in c['backNumbers']]
        # A MIRROR SOCKET EXISTS ONLY ON ITS BOX: past the mode's count and
        # inside the copies' range, a number no mirror box covers is not a
        # socket of the card's face - nothing is there to plug into.
        mirror_slot = bool(mirror_numbers and ceiling < number <= mirror_end)
        if mirror_slot and not covering:
            continue
        # PER PORT, CARD ETHERNET OR BOX (plugChoice): a port stored as
        # plugged in at the card's own RJ45 comes off every box that would
        # deliver it - "never connect the same-numbered port both ways"
        # (MX40 Pro User Manual V1.5.0 p.9) - and sits on the card's face.
        reachable_on_box = bool(covering) and not mirror_slot
        plug_offered = bool(plug_limit and number <= plug_limit
                            and reachable_on_box)
        at_card = plug_offered and number in at_ethernet
        if at_card:
            covering = []
        cvt = covering[0] if covering else None
        if cvt is None and not at_card \
                and (box_fed or (own and number > own)):
            continue
        local = (cvt['socketNumbers'][cvt['portNumbers'].index(number)]
                 if cvt else number)
        owner, owner_source = _label_owner(cvt, card, proc)
        source = owner_source
        # A BOX'S SOCKETS ARE NUMBERED BY ITS OWN SILKSCREEN, whoever names
        # them. The user's ruling (2026-08-27): "If i have redundancy enabled
        # for an SX40 then B is 1-10 and D is 1-10" and "all cvt's are 1-10 or
        # 1-16" - the face of every breakout box reads 1..N whichever trunk it
        # hangs on, so a label numbered past N points at a socket no box has.
        # It used to number off the CARD when the card was doing the naming, to
        # keep two unnamed boxes from printing the same labels twice - but a
        # label a tech cannot find beside any socket is the worse trade, and
        # telling the boxes apart is the box's job (its name, or the trunk
        # letter the dock hangs on it). Ports that reach no box keep the
        # card's own numbering: the card's face IS their silkscreen.
        numbered = local if cvt else number
        # A NAME TYPED ONTO ONE PORT BEATS EVERY RULE ABOVE IT.
        #
        # The rules produce a whole card at a time - SR-1 to SR-16 - which is
        # what makes naming a card enough to label a wall. What they cannot
        # produce is the one port that is not like its neighbors: the spare
        # patched to the far side of the room, the port a house rig already
        # calls something else. That port used to be handled by overriding the
        # label on the SCREEN, and a screen's override no longer reaches an
        # assigned port, so this is where it lives now.
        manual = port_name(card, number)
        if manual:
            label = manual
            source = 'manual'
        elif owner is None:
            label = None
        elif source == 'processor':
            # A processor carries a name but no template of its own - it lends
            # the name to the card's template, which is what makes naming an
            # all-in-one enough to label its ports.
            label = render_port_label(proc.get('name'),
                                      card.get('portLabelTemplate'), numbered)
        else:
            label = render_port_label(owner.get('name'),
                                      owner.get('portLabelTemplate'), numbered)
        # THE RETURN END IS THE SAME SOCKET, RESOLVED HERE FOR THE SAME REASON
        # THE PRIMARY IS: every reader - the panel row's placeholder, the
        # assignment the canvas indexes - takes the answer rather than deriving
        # one of its own. The ladder, top rung wins:
        #
        #   1. a name typed on THIS port's return end;
        #   2. the return template on the device naming the port - the
        #      "template spot for naming all backups the same way we do for
        #      primary", read off the same owner the primary reads, because
        #      the backup loom is labeled off the same box the primary is;
        #   3. the derived return (derive_return_label): the primary's
        #      leading P turned into an R - P1-1 out, R1-1 back - which is
        #      what P1 / R1 said before a processor was naming anything;
        #      a primary with no P to swap takes an R after it (SR-1R);
        #   4. nothing - an unassigned port, or a card nobody named, leaves
        #      the screen's own R# template doing the work exactly as before.
        manual_return = return_port_name(card, number)
        return_template = ''
        template_name = None
        if owner is not None:
            if owner_source == 'processor':
                # A processor lends its name to the card's templates, return
                # side included - the same loan the primary takes.
                return_template = (card.get('returnLabelTemplate') or '').strip()
                template_name = proc.get('name')
            else:
                return_template = (owner.get('returnLabelTemplate') or '').strip()
                template_name = owner.get('name')
        if manual_return:
            return_label = manual_return
            return_source = 'manual'
        elif return_template:
            return_label = render_port_label(template_name, return_template,
                                             numbered)
            return_source = 'template'
        else:
            return_label = derive_return_label(label)
            return_source = source
        port = {
            'number': number,
            'localNumber': local,
            'labelNumber': numbered,
            'label': label,
            'labelSource': source,
            'returnLabel': return_label,
            'returnLabelSource': return_source,
            # Whether the return end fell to the DERIVED rung - no typed
            # return name, no return template. That is the one rung a
            # redundancy mapping may replace (resolve_all): the mapped
            # physical port's own label beats P-to-R guesswork, but never
            # beats a name somebody typed or a template somebody set.
            # returnLabelSource cannot answer this - the derived rung
            # reports the PRIMARY's source, which is 'manual' whenever the
            # primary was hand-named.
            'returnDerived': not manual_return and not return_template,
            'cvtId': cvt['id'] if cvt else None,
            # A mirror socket is past the count on purpose and is no more
            # beyond the card than the primary it copies.
            'beyondCeiling': bool(ceiling is not None and number > ceiling
                                  and not mirror_slot),
            # The primary socket this one copies for a mirror screen, by
            # card-wide number; None on every other socket.
            'mirrorOf': ((number - 1) % ceiling) + 1 if mirror_slot else None,
            # Where the port plugs in where both places exist
            # (plugChoice): 'card' at the card's own RJ45, 'box' at the
            # box's socket; None where there is no choice to make.
            'plug': ('card' if at_card else 'box') if plug_offered else None,
        }
        ports.append(port)
        for box in covering + backing:
            if not any(p is port for p in box['ports']):
                box['ports'].append(port)

    # EACH BACKUP SOCKET, PORT BY PORT (owner, 2026-11-02: "pair port by
    # port"). A box on a copy OPT set to Backup backs up the same port
    # numbers on whichever primary boxes carry them, so a CVT4K-S on OPT
    # 5-6 behind two CVT10s backs up ports 1-10 on the first and 11-16 on
    # the second, and a CVT4K-S on OPT 1-2 is backed up by the CVT10s on
    # OPT 5 and 6 together. `backupOf` above stays the one-to-one pair
    # (the two boxes take the same OPTs); this is the whole map, the
    # one-to-one pair included. Derived every resolve and stored nowhere.
    # The unit's own ports backed up this way name their backup boxes on
    # the card (`ownBackedUpBy`).
    own_backed_by = []
    if copy_kind in ('backup', 'per-box'):
        by_id = {c['id']: c for c in cvts}
        for box in cvts:
            straddle = bool(box['backNumbers'])
            if box['copyRole'] != 'backup' and not straddle:
                continue
            for port in box['ports']:
                if straddle and port['number'] not in box['backNumbers']:
                    continue
                # boxId None: the unit's own Ethernet port is the primary;
                # a straddling box may back up its own (its own loop)
                main = by_id.get(port['cvtId'])
                if (main is box and not straddle) \
                        or (main is not None and main['copyRole']):
                    continue
                socket = (box['backSockets'][
                    box['backNumbers'].index(port['number'])]
                    if straddle
                    else box['socketNumbers'][
                        box['portNumbers'].index(port['number'])])
                box['backsUpPorts'].append({
                    'number': port['number'],
                    'socket': socket,
                    'boxId': main['id'] if main is not None else None,
                    'local': port['localNumber'],
                })
                backed = (main['backedUpBy'] if main is not None
                          else own_backed_by)
                if box['id'] not in backed:
                    backed.append(box['id'])

    # What the card DEFINES is a count - the panel prints it as "n / N
    # ports". Everywhere but a box-fed card the enumeration is 1..top, so
    # the count is top; on a box-fed card the enumeration has gaps (A, C
    # and D with B removed is thirty sockets numbered up to 40), so the
    # count is the sockets actually listed.
    # Mirror sockets are a second screen's copies of the primaries, never
    # more of the card's own ports: no count of what the card defines,
    # reaches or delivers includes them.
    primaries = [p for p in ports if not p['mirrorOf']]
    defined = (len(primaries) if (box_fed or own)
               else max(ceiling or 0, claimed))
    # The count such a card REACHES: its own ports, or as far as its boxes
    # deliver past them - 20 on a bare MX40 Pro, 40 with boxes on OPT 3/4.
    # It is the ceiling the card reports, so the free-socket count and the
    # halves split read it: a bare MX40 Pro in halves backs 1-10 with
    # 11-20, where the 40 it was handed put the split at 21 ("that only
    # works when you have CVTs"). The full mode count stays the block model
    # above, which is what lays the boxes on their OPTs.
    reach = ceiling
    if own and ceiling:
        reach = min(ceiling, max([own] + [p['number'] for p in primaries
                                          if not p['beyondCeiling']]))
    # ON A BOX-FED CARD THE REACH IS WHAT THE BOXES GIVE. Owner, 2026-10-04:
    # "Follow the boxes" - the capacity row, the processor's sum, the usable
    # count and the split all read the sockets the boxes deliver, never the
    # mode count: a bare enhanced H_4xfiber is 0, one CVT10 on it is 10. A
    # count, not the highest number, because a box missing between boxes
    # leaves a hole (1-10 and 21-40 is 30). The mode count stays the block
    # model above, and rides out as modeCeiling. A stocked SX40 - four XDs
    # on four trunks - is 40 either way. Only where a box can go on at all:
    # a box-fed device with no trunk documented is left reading exactly as
    # it did. (The HELIOS Standard 4K was one until 2026-12-19, when its two
    # fiber outputs went in.)
    if box_fed and ceiling is not None and trunks:
        reach = sum(1 for p in primaries if not p['beyondCeiling'])

    # A BOX MISSING BETWEEN BOXES IS AN ERROR (owner, 2026-10-04: "we should
    # throw an error but only do real ports beyond that"). On a box-fed card
    # the boxes hold their trunks, so a box removed from between two others
    # leaves its trunk empty and its block of ports gone. Each such trunk is
    # said, by the name the card's face prints and the ports nobody now
    # delivers - "OPT 2 has no box, so ports 11-20 are missing." - and the
    # card works on with the ports that exist (halves_split). An empty trunk
    # past the last box is a card not finished yet, not a hole; and a trunk
    # whose block another box still delivers (a copy OPT) loses nothing.
    gaps = []
    if box_fed and block_count and trunks >= 2:
        covered = {p['number'] for p in ports}
        fitted = {t for c in cvts if not c['beyondTrunks']
                  for t in range(c['trunkIndex'],
                                 c['trunkIndex'] + (c['trunksIn'] or 1))}
        # A hole is between PRIMARY boxes: a box on a copy trunk (OPT 3
        # backing up or copying OPT 1) says nothing about OPT 2 being done.
        primary_fitted = {t for t in fitted if t < block_count}
        for index in range(max(primary_fitted) if primary_fitted else 0):
            if index in fitted:
                continue
            block = index % block_count
            missing = [n for n in range(block * per_trunk + 1,
                                        min((block + 1) * per_trunk,
                                            ceiling) + 1)
                       if n not in covered]
            if not missing:
                continue
            title = _trunk_title(device, unit, index)
            gaps.append({
                'trunkIndex': index,
                'trunkTitle': title,
                'ports': missing,
                'message': i18n.sayn('{output} has no box, so port {ports} is missing.',
                                     '{output} has no box, so ports {ports} are missing.', len(missing),
                                     output=title, ports=_number_spans(missing)),
            })

    # THE BOX DECIDES WHETHER A CARD REACHES ITS OWN CEILING.
    #
    # An H_4xfiber enhanced is four OPTs at 10, so four CVT10s deliver all 40.
    # Two CVT4K-S boxes have 32 sockets between them and eat all four OPTs
    # getting there, because a CVT4K-S is 16 out on 2 OPTs in and those two
    # OPTs were carrying 20. Same box, same card family, eight ports gone - and
    # the very same box is exactly right on a plain H_4xfiber, where 2 x 8 is
    # its full 16.
    #
    # Left as a bare "32", someone who knows the card is a 40 assumes the app
    # is wrong. Told why, they change the box. Nothing is clamped or swapped
    # here: it is reported, and the choice stays theirs.
    # A port plugged in at the card's own RJ45 by choice (plug 'card') is
    # still delivered - the box could carry it and somebody chose the card.
    delivered = sum(1 for p in primaries
                    if (p['cvtId'] or p['plug'] == 'card')
                    and not p['beyondCeiling'])
    shortfall = None
    # Every PRIMARY OPT spoken for: on a card whose later OPTs are copies
    # (the enhanced H_4xfiber's OPT 5-8) a box there adds no port, so the
    # card is done once its primaries are - the copies are not owed a box.
    primary_trunks = (block_count if block_count and block_count < trunks
                      else trunks)
    primaries_full = (sum(1 for t in taken if t < primary_trunks)
                      >= primary_trunks)
    if (cvts and ceiling and trunks
            and primaries_full
            and delivered < ceiling
            # Only where the boxes are how the ports get out at all. On a card
            # whose OPTs copy its own RJ45s there is nothing short - the ports
            # are on the front of the card and you patch them there.
            and device.get('trunkDelivery') != 'copy'):
        shortfall = {
            'delivered': delivered,
            'ceiling': ceiling,
            'reachesWith': _fills_the_card(device, ceiling),
        }

    out = {
        'id': card.get('id'),
        'deviceId': card.get('deviceId'),
        'deviceName': device.get('name', card.get('deviceId')),
        'vendor': device.get('vendor', ''),
        'name': card.get('name', ''),
        # A value only where somebody typed one - the default lives in the
        # panel's placeholder, and a stored copy of it (stamped at birth by
        # every version before v0.11.2) reads as absent. See
        # typed_port_label_template.
        'portLabelTemplate': typed_port_label_template(card),
        # The backup side's template. No default: absent means rung 3 of the
        # return ladder - derive_return_label - is doing the work, and the
        # panel's placeholder says so.
        'returnLabelTemplate': card.get('returnLabelTemplate') or '',
        # Sent back as typed, so the panel's per-port boxes show what is in
        # them rather than only the label they produced. Keys are strings for
        # the same reason they are stored that way - a JSON round-trip makes
        # them strings whether anyone wanted it or not.
        'portNames': {str(k): v for k, v in
                      (card.get('portNames') or {}).items() if v},
        'returnPortNames': {str(k): v for k, v in
                            (card.get('returnPortNames') or {}).items() if v},
        'fixed': bool(card.get('fixed')),
        'connector': device.get('connector', ''),
        'mode': cap['mode'],
        'modes': (device.get('ports') or {}).get('modes') or [],
        'ceiling': reach,
        # the mode's whole count, where boxes are what reach it (own_ports)
        'modeCeiling': ceiling,
        'ownPorts': own,
        'ceilingKnown': cap['known'],
        'ceilingReason': cap['reason'],
        'trunks': device.get('trunks'),
        # THE TRUNK AS THE CARD'S OWN FACE PRINTS IT, or blank where no sheet
        # prints a word - the same field, and the same rule, box['trunkTitle']
        # names a box's trunk by ("OPT 1-2" on a NovaStar H card, "trunk A"
        # where the word is not documented, nothing where there is nothing to
        # name). The panel's port-shape chip needs it to say "OPT Split"
        # without ever saying OPT about a trunk nobody silkscreens OPT.
        'trunkWord': (device.get('trunkWord') or '').strip(),
        # Every output of the card by the name its face prints, in order -
        # "trunk A".."trunk D" on an SX40, "OPT 1".."OPT 4" on an H card,
        # "QD 1 A".. on a QD-S - so the binder's fiber connections can name
        # each link of a box taking two (OPT 1 and OPT 2, never "OPT 1-2")
        # and the outputs no box hangs on. _trunk_title, one rule.
        'trunkTitles': [_trunk_title(device, unit, i) for i in range(trunks)],
        'portsPerTrunk': device.get('portsPerTrunk'),
        # The trunks' line rate, where the sheet states one. The panel's box
        # picker filters on it the same way the server refuses on it - a
        # 40G OPT offers only the 40G box, and vice versa.
        'trunkRate': device.get('trunkRate'),
        # The line code its fiber runs (8B/10B, 64B/66B), where stated.
        'fiberLineCode': line_code(device),
        # Whether hanging a box on a trunk gets you ports you did not already
        # have. On an H_16xRJ45+2xfiber it does not: the OPTs copy Ethernet
        # 1-8 and 9-16, so a box there is somewhere else to plug into the same
        # sixteen. The panel has to say so out loud, because the obvious
        # reading of "16 RJ45 plus 2 fiber plus a breakout box" is that the
        # ports add up, and they do not.
        'trunkDelivery': device.get('trunkDelivery', 'distinct'),
        'trunksCopyOwnPorts': device.get('trunkDelivery') == 'copy',
        # Trunks, not boxes: two CVT4K-S fill a four-trunk card.
        'trunksUsed': used_trunks,
        'trunksFree': max(0, (trunks or 0) - used_trunks),
        # The vendor's fixed backup pairing, where one is documented and
        # redundancy is on - derived every resolve, stored nowhere, because a
        # fact is not project state and must not become editable by accident.
        'redundancyPairing': redundancy_pairing(
            device, proc.get('redundancy'),
            proc_redundancy_pairs(proc, device)),
        # The data-redundancy shape in force, with what it leaves usable.
        # Derived every resolve like the pairing above it; the STORED pieces
        # (redundancyMode, backupCardId, backupPorts) echo back beside it so
        # the panel shows what was chosen, not only what it produced. The
        # port-to-port consequences - backedBy, backsUp, mapped return
        # labels - land in resolve_all, because a 1to1 backup can live on
        # another processor and one card cannot see that far.
        # Sequential halves what is USABLE at either level - odd ports on a
        # port-level card, boxes A and C on a trunk-level one (the SX40's
        # 20: 10 per primary box) - and never the ceiling, which is the
        # socket count. Halves costs the same half, taken off the back of
        # the card instead of the evens. 1to1 and manual leave usable at
        # the ceiling: what they consume is a backup unit, or exactly the
        # ports picked.
        'redundancyShape': dict(shape, usable=_usable_ports(
            shape, reach, device)) if shape else None,
        'redundancyMode': card.get('redundancyMode') or '',
        'backupCardId': card.get('backupCardId') or None,
        'backupPorts': {str(k): v for k, v in
                        (card.get('backupPorts') or {}).items() if v},
        'delivered': delivered,
        'shortfall': shortfall,
        # The empty trunks between boxes on a box-fed card, each with its
        # message (above); [] everywhere else.
        'gaps': gaps,
        # The split over the ports that exist, for the gear's tip to quote
        # rather than re-derive: mains and backs as runs ('1-10, 21-25' /
        # '26-40'). Box-fed cards only - every other card's ports run
        # 1..ceiling and the tip's own arithmetic says the same thing.
        'halvesSpans': _halves_spans(primaries) if box_fed else None,
        'defined': defined,
        # COPY TRUNKS (copy_trunks): what this mode's copies carry -
        # 'mirror', 'backup', 'per-box' - or None. `copyTrunkList` names
        # each copy trunk, the primary it copies and the box on it (with
        # the box's role) or None, so a mirror screen that needs one can
        # say exactly what is missing. `mirrorSockets` maps a primary
        # socket to the mirror socket that copies it, where a mirror box
        # delivers one ({'3': 19}).
        'copyTrunks': copy_kind,
        'copyTrunkList': _copy_trunk_list(device, unit, cvts, copy_kind,
                                          block_count, trunks),
        'mirrorSockets': {str(p['mirrorOf']): p['number'] for p in ports
                          if p['mirrorOf']},
        # Whether the next box goes on a copy trunk (or brings a paired
        # box there) on a card whose copy boxes each choose Mirror or
        # Backup - the add then asks which (the MX40 Pro, 20-port mode).
        'nextBoxOnCopy': bool(copy_kind == 'per-box'
                              and _next_box_on_copy(card, taken, trunks,
                                                    block_count)),
        # The backup boxes behind the unit's own Ethernet ports (each
        # box's backsUpPorts entries with boxId None), in card order.
        'ownBackedUpBy': own_backed_by,
        # THE COPY OPTS A BOX MAY GO ON WITH ITS PRIMARY OPT EMPTY (owner,
        # 2026-11-02: "you could use 16 ports on processor and then opt
        # 3/4 for 16 ports of backup/copy"): the free copy trunks of a
        # mode whose copies the catalog documents (copy_trunks), on a unit
        # with Ethernet ports of its own - a box there backs up or mirrors
        # those ports. Never on a box-fed card, which has none. 0-based;
        # the add takes one as `trunk`.
        'copyTrunksOpen': ([t for t in range(block_count, trunks)
                            if t not in taken]
                           if copy_kind and block_count and not box_fed
                           else []),
        # PER PORT, CARD ETHERNET OR BOX (plugChoice): how many of the
        # card's own RJ45s its OPTs also carry, and the ones stored as
        # plugged in at the RJ45 (each port's `plug` says where it is).
        'plugChoicePorts': plug_limit,
        'ethernetPorts': sorted(at_ethernet),
        # Whether every socket of this card is a box's (is_box_fed): the
        # assignment reads it to bound fills and hand placements to the
        # sockets the boxes deliver, and the box delete reads it to drop
        # the pins that went with a box.
        'boxFed': box_fed,
        # Over on trunks counts as over even where the ports happen to add up:
        # a box with no fiber to plug into is a box that is not connected.
        'over': bool(ceiling is not None and defined > ceiling)
                or bool(trunks and used_trunks > trunks),
        'note': device.get('note', ''),
        'cvts': cvts,
        'ports': ports,
    }
    # The card's own port cables, for the ports on its face; the connector
    # those sockets follow is the card's documented kind, else the
    # processor's, else Cat6. Snakes belong to the show, not the card.
    out['portCables'] = resolved_port_cables(card)
    out['portConnector'] = data_port_connector(
        None, device, get_device(proc.get('deviceId')))
    # A card that is a unit of its own (a QD-S): its title - "QD 1" on OUT
    # 1 - and the box its "+ Box" offers first (the catalog's defaultCvt,
    # the XD-S). Where it is cabled to its processor it takes fiber links
    # like a box does - IN 1 from the SQ200, IN 2 from a backup SQ200
    # (_apply_backup_unit) - and every fiber reader takes it as one
    # (fiber_box_index).
    out['unitTitle'] = unit
    out['separateUnit'] = bool(device.get('separateUnit'))
    # What such a unit is called where a card would be ("QD"), '' on a
    # card (unit_word).
    out['unitWord'] = (device.get('unitWord') or '').strip()
    out['defaultCvt'] = device.get('defaultCvt') or None
    if is_link_host(device):
        out.update({
            'linkHost': True,
            'displayTitle': (card.get('name') or '').strip() or unit
            or out['deviceName'],
            'trunksIn': 1,
            'fiberLinks': shown_fiber_links(card),
            'fiberLinkKeys': fiber_link_keys(1, False),
            'linkTitles': {k: fiber_link_title(k, device)
                           for k in fiber_link_keys(1, True)},
            'linkPortsDocumented': link_ports_documented(device),
            'copperLinks': False,
            'bidi': bool(card.get('bidi')),
            'bidiAllowed': fiber_bidi_allowed(device),
            'backupInputs': False,
        })
    return out


def resolve_processor(proc):
    device = get_device(proc.get('deviceId')) or {}
    slots = []
    cards = []
    names = slot_names(device)
    for slot in proc.get('slots') or []:
        card = slot.get('card')
        resolved = resolve_card(card, proc) if card else None
        if resolved:
            cards.append(resolved)
        index = slot.get('index')
        # The slot as the unit's face prints it ("OUT 1" on an SQ200), or
        # '' where the catalog words none and the tray says "Slot 1".
        name = names[index] if isinstance(index, int) \
            and 0 <= index < len(names) else ''
        slots.append({'index': index, 'name': name, 'card': resolved})
    # THE SQ200'S LOOPS follow from how many QD-S are fitted (one: A to B
    # inside it; two: QD 1 X to QD 2 X) - provisional, and stated as such
    # on the unit and on each of its cards.
    across = across_pairing(proc, device, cards)
    if across is not None:
        for resolved in cards:
            resolved['redundancyPairing'] = across

    # Summed from the cards, never read off the chassis: the table records no
    # source for a chassis-wide total, only per-card capacities. One unknown
    # card makes the whole chassis unknown rather than under-reporting it.
    known = all(c['ceilingKnown'] for c in cards)
    ceiling = sum(c['ceiling'] for c in cards) if known else None
    defined = sum(c['defined'] for c in cards)

    slot_spec = device.get('slots') or {}
    max_cards = slot_spec.get('count')
    by_connector = slot_spec.get('countByConnector') or {}
    if by_connector and cards:
        # The H9 Enhanced is the one chassis whose card limit depends on what
        # is in it: 10 fiber/video cards or 5 RJ45 sending cards.
        connectors = {c.get('connector') for c in cards if c.get('connector')}
        limits = [by_connector[k] for k in connectors if k in by_connector]
        if limits:
            max_cards = min(limits)
    cards_used = len(cards)

    return {
        'id': proc.get('id'),
        'deviceId': proc.get('deviceId'),
        'deviceName': device.get('name', proc.get('deviceId')),
        'vendor': device.get('vendor', ''),
        'form': device.get('form', ''),
        # Whether its units are called cards (is_card_based): the H series,
        # the MX2000 and the MX6000 only.
        'cardBased': is_card_based(device),
        'name': proc.get('name', ''),
        # The beach the processor sits on (update_processor), None when
        # nobody picked one: where its runs start in Layout View.
        'beachId': proc.get('beachId') or None,
        'mode': proc.get('mode'),
        'redundancy': bool(proc.get('redundancy')),
        # Whether the panel offers the redundancy toggle at all. Everything
        # except an explicit "supported: false" (the T1: one output, nothing
        # to loop) does - because with the data modes, redundancy stopped
        # being a claim about the device and became a plan for the loom: any
        # unit can be mirrored 1 to 1 by a second unit, whatever its vendor
        # documents, which is the user's own NovaStar second-sending-card
        # case. What stays vendor-documented stays vendor-gated: fixed
        # pairing statements, halved ceilings, default box pairs.
        'redundancySupported': (device.get('redundancy') or {})
                               .get('supported') is not False,
        # Stated beside the checkbox that turns redundancy on: WHICH output
        # backs which, where the vendor fixes it. A fact the panel displays,
        # never a control - Brompton pairs adjacent outputs automatically and
        # offers no other arrangement.
        'redundancyPairing': across if across is not None
        else redundancy_pairing(device, proc.get('redundancy'),
                                proc_redundancy_pairs(proc, device)),
        # The loops a trunk-paired unit runs ("A to B or C to D"), by their
        # leading letter, and every loop it could run - None / [] on a unit
        # with no lettered trunk pairs (everything but the SX40).
        'redundancyPairs': proc_redundancy_pairs(proc, device)
        if proc.get('redundancy') else [],
        'redundancyPairMarks': trunk_pair_marks(device),
        # The bar's Mixed segment, remembered (settle_redundancy_mixed):
        # each card picks its own kind. Read only with redundancy on; the
        # bar ALSO reads Mixed wherever the cards disagree, flag or not.
        'redundancyMixed': bool(proc.get('redundancy')
                                and proc.get('redundancyMixed') is True),
        # The BACKUP PROCESSOR (2026-09-25): an option ON this unit - "when
        # we add backup processor it's just an option on the primary and
        # then we are capable of naming but everything else is automatic".
        # Stored as proc['backupUnit'] = {name}; everything else is the
        # main's (resolve_all's _apply_backup_unit fills this in).
        # Independent of the in-unit redundancy above - the owner's "full
        # redundancy" is both.
        'backupUnit': None,
        # The unit's IP, subnet, gateway and note as typed (network_of);
        # {} with none. The show's subnet and gateway stand in for blank
        # ones on the client (network-ip.js).
        'network': network_of(proc),
        'requiresDistribution': bool(device.get('requiresDistribution')),
        # The processing canvas everything this unit drives must fit
        # (canvas_fit) - the catalog's record, None where none is published.
        'canvas': canvas_spec(device),
        'ceiling': ceiling,
        'ceilingKnown': known,
        'defined': defined,
        'over': bool(ceiling is not None and defined > ceiling)
                or any(c['over'] for c in cards)
                or bool(max_cards is not None and cards_used > max_cards),
        'maxCards': max_cards,
        'cardsUsed': cards_used,
        'cardsOver': bool(max_cards is not None and cards_used > max_cards),
        'note': device.get('note', ''),
        'slots': slots,
    }


def _apply_backup_mapping(processors, resolved):
    """Wire every card's redundancy shape into port-to-port facts, tree-wide.

    This runs AFTER every card has resolved, and it is the only place the
    mapping happens, because a 1to1 backup can be a card on another
    processor entirely - the user's "second sending card" - and resolve_card
    cannot see that far. Three consequences land on the resolved ports:

    * a main port gains `backedBy` - the physical port its return comes
      back on;
    * that port gains `backsUp` - it is consumed as a return, which is what
      the assignment resolver and the dock refuse on;
    * where the main's return label was DERIVED (returnDerived - no typed
      name, no template), it is replaced by the mapped port's own primary
      label, because the return end physically IS that socket: a main card
      P1 mirrored by a card R1 reads P1-1 out, R1-1 back, off the backup's
      own name. Typed names and templates still win - the mapping replaces
      only the derived rung of the ladder.

    A port backs at most one main: the first claim in panel order stands and
    a later one is skipped, so a degenerate file (hand-edited, or stale
    after deletes) resolves deterministically instead of flapping. The fixed
    trunk-level pairing (SX40) maps here too, a block at a time: trunk pairs
    carry box pairs, so main n in an even block returns on n + portsPerTrunk
    in the odd block beside it - socket 1 returns on 11, 21 on 31 - and the
    backing box's sockets keep their own numbers on the drawing. A loop
    box on a copy OPT set to Backup maps here too (`backedBy` with the
    box's `cvtId`), ahead of every shape.
    """
    raw_cards = {}
    res_cards = {}
    order = []
    for proc, rproc in zip(processors or [], resolved):
        for slot in proc.get('slots') or []:
            if slot.get('card'):
                raw_cards[slot['card']['id']] = (slot['card'], proc)
        for rslot in rproc.get('slots') or []:
            rcard = rslot.get('card')
            if rcard:
                res_cards[rcard['id']] = (rcard, rproc)
                order.append(rcard['id'])

    ports_of = {cid: {p['number']: p for p in res_cards[cid][0]['ports']}
                for cid in res_cards}

    def box_title(cid, port):
        """The display name of the box delivering one port, or None off any
        box. Rides the link below so a message can say WHICH box a bare
        local number counts on - two boxes both have a port 3 now."""
        if not port.get('cvtId'):
            return None
        return next((c.get('displayTitle')
                     for c in res_cards[cid][0].get('cvts') or []
                     if c['id'] == port['cvtId']), None)

    def backs_up(main_id, n):
        """What a port backing main socket `n` of `main_id` says it backs."""
        mcard, mproc = res_cards[main_id]
        mport = ports_of[main_id][n]
        return {
            'processorId': mproc['id'],
            'processorName': mproc['name'] or mproc['deviceName'],
            'cardId': mcard['id'],
            'cardTitle': card_display_name(mcard, mproc),
            'boxTitle': box_title(main_id, mport),
            'port': n, 'localPort': mport['localNumber'],
            'label': mport['label'],
        }

    def link(main_id, n, target_id, t):
        mcard, mproc = res_cards[main_id]
        tcard, tproc = res_cards[target_id]
        mport = ports_of[main_id].get(n)
        tport = ports_of[target_id].get(t)
        if not mport or not tport or mport is tport:
            return
        # Claimed is claimed: a port that already backs a main cannot back
        # another, and a port consumed as a return is no main.
        if tport.get('backsUp') or mport.get('backsUp') \
                or mport.get('backedBy'):
            return
        # `port` is the card-wide socket the bookkeeping runs on; `localPort`
        # is the number written beside that socket - the box's own 1..N where
        # a box delivers it (the 2026-08-27 silkscreen ruling), the card's
        # where none does. Anything SAYING which socket a return lands on
        # says the local number, because that is the number a hand can find.
        mport['backedBy'] = {
            'processorId': tproc['id'], 'cardId': tcard['id'],
            'cardTitle': (tcard['name'] or card_slot_title(tcard, tproc)
                          or tcard['deviceName']),
            'boxTitle': box_title(target_id, tport),
            'cvtId': tport.get('cvtId'),
            'port': t, 'localPort': tport['localNumber'],
            'label': tport['label'],
        }
        tport['backsUp'] = backs_up(main_id, n)
        if mport.get('returnDerived') and tport['label']:
            mport['returnLabel'] = tport['label']
            mport['returnLabelSource'] = 'backup'

    def shape_of(cid):
        rcard, _rproc = res_cards[cid]
        return rcard.get('redundancyShape')

    # LOOP BOXES BEFORE ANY SHAPE. A box on a copy OPT set to Backup (an
    # H_4xfiber in Backup mode, a NovaPro UHD's box set to Backup -
    # resolve_card's backsUpPorts) carries the returns of the ports it
    # backs up, by the vendor's own wiring, whatever the redundancy bar
    # says. Its sockets are the SAME card-wide numbers as the ports they
    # back up - the same port objects, on a second box - so the main port
    # gains a `backedBy` naming the box (`cvtId`) and that box's own socket
    # (`localPort`), and no port gains `backsUp`: the socket number is the
    # main's, never a return of its own. Every reader of the backup end -
    # pull list, binder, tags - then reads a loop box the way it reads a
    # 1:1 partner or an OPT split. A straddling box's loop onto its OWN
    # outputs (a CVT4K-S on a VX1000's OPT 1-2: ports 1-8 on outputs 1-8,
    # their backup on 9-16 - owner, 2026-11-02) links the same way, marked
    # `self`: the backup output is a cable of its own (owner, 2026-11-03),
    # its length kept under the 'r' key of the box's port cables.
    for cid in order:
        rcard, rproc = res_cards[cid]
        for box in rcard.get('cvts') or []:
            for m in box.get('backsUpPorts') or []:
                own = m.get('boxId') == box['id']
                mport = ports_of[cid].get(m['number'])
                if not mport or mport.get('backedBy'):
                    continue
                mport['backedBy'] = {
                    'processorId': rproc['id'], 'cardId': cid,
                    'cardTitle': (rcard['name']
                                  or card_slot_title(rcard, rproc)
                                  or rcard['deviceName']),
                    'boxTitle': box.get('displayTitle'),
                    'cvtId': box['id'],
                    'port': m['number'], 'localPort': m['socket'],
                    'label': None,
                    # a loop box's socket, not a mapped port: the return
                    # label keeps its derived rung (port_assignment)
                    'loop': True,
                }
                if own:
                    mport['backedBy']['self'] = True

    # 1to1 first: it consumes whole units, and a consumed unit's own choices
    # go quiet - a backup card is its main's return end, not a main itself.
    consumed = set()
    for cid in order:
        shape = shape_of(cid)
        if not shape or shape['forced'] or shape['mode'] != '1to1':
            continue
        if cid in consumed:
            continue
        raw, _proc = raw_cards[cid]
        backup_id = raw.get('backupCardId')
        if not backup_id or backup_id == cid or backup_id not in res_cards:
            continue
        if backup_id in consumed or res_cards[backup_id][0].get('backupFor'):
            continue
        rcard, rproc = res_cards[cid]
        res_cards[backup_id][0]['backupFor'] = {
            'processorId': rproc['id'],
            'cardId': cid,
            'title': card_display_name(rcard, rproc),
        }
        consumed.add(backup_id)
        for n in sorted(ports_of[cid]):
            link(cid, n, backup_id, n)

    for cid in order:
        shape = shape_of(cid)
        if not shape or cid in consumed:
            continue
        # The in-card shapes pair the card's own ports. A mirror socket
        # (mirrorOf) is a second screen's copy of a primary and pairs only
        # with the same socket of a 1:1 partner card, above.
        mine = {n: p for n, p in ports_of[cid].items()
                if not p.get('mirrorOf')}
        if shape['mode'] == 'sequential' and shape['level'] == 'port':
            numbers = sorted(mine)
            for n in numbers:
                if n % 2 == 1 and (n + 1) in mine:
                    link(cid, n, cid, n + 1)
        elif shape['mode'] == 'sequential' and shape['level'] == 'trunk':
            # The SX40's box-level pairing, in socket numbers: trunk pairs
            # A/B and C/D each carry a portsPerTrunk-sized block twice over
            # in ROLE, never in numbering - the mains are the even blocks
            # (sockets 1-10, 21-30) and each returns on the same socket of
            # the block beside it (11-20, 31-40). "10 per box", per the
            # 2026-08-25 ruling. Only the loops the unit runs map
            # (shape['pairs'], "A to B or C to D"): an unpaired block is a
            # plain primary.
            per_trunk = res_cards[cid][0].get('portsPerTrunk')
            loops = set(shape.get('pairs') or [])
            if per_trunk:
                for n in sorted(mine):
                    block = (n - 1) // per_trunk
                    if block % 2 == 0 and block in loops \
                            and (n + per_trunk) in mine:
                        link(cid, n, cid, n + per_trunk)
        elif shape['mode'] == 'across' and shape.get('role') == 'near':
            # TWO QD-S ON ONE SQ200 (provisional, owner 2026-09-28: "with
            # dual 100G then Box 1 A loops to Box 2 A"): every socket of QD
            # 1 returns on the same socket of QD 2 - output for output, box
            # socket for box socket - and QD 2 is its near card's return
            # end, the way a 1:1 backup card is (backupFor). Each far box
            # says which box it closes the loop of (backupOf), as XD B
            # does on an SX40, across the two cards.
            far_id = shape.get('partner')
            if far_id not in res_cards or far_id in consumed:
                continue
            rnear, rproc = res_cards[cid]
            rfar = res_cards[far_id][0]
            rfar['backupFor'] = {'processorId': rproc['id'], 'cardId': cid,
                                 'title': card_display_name(rnear, rproc)}
            for n in sorted(ports_of[cid]):
                if n in ports_of[far_id]:
                    link(cid, n, far_id, n)
            near_on = {b['trunkIndex']: b for b in rnear.get('cvts') or []
                       if b['trunksIn'] == 1 and not b['beyondTrunks']}
            for box in rfar.get('cvts') or []:
                mate = near_on.get(box['trunkIndex'])
                if mate and not box['beyondTrunks'] and not box['backupOf']:
                    box['backupOf'] = mate['id']
        elif shape['mode'] == 'halves':
            # The 2026-08-27 arrangement: "1-8 on processor 1 and 9-16 as
            # backups" - the back half of the card carries the front half's
            # returns, port N returned on N + half. The split is taken off
            # the CEILING, never off `defined`: boxes past their trunks can
            # inflate the enumeration, and a mapping computed off a drawing
            # mistake would move with it. Rounding the mains UP on an odd
            # count leaves the middle port a main with no backup, the same
            # way sequential leaves the last odd port unpaired. A card with
            # no settled count maps nothing - guessing where its half falls
            # is the guessed-ceiling mistake wearing a redundancy hat.
            #
            # A BOX-FED card splits the ports that EXIST (halves_split, the
            # 2026-10-04 rulings "Follow the boxes" and "only do real ports
            # beyond that"): a box missing between boxes leaves a hole, and
            # no main or backup ever lands in it.
            rcard = res_cards[cid][0]
            ceiling = rcard.get('ceiling')
            if rcard.get('boxFed'):
                for n, t in halves_split(
                        n for n, p in mine.items()
                        if not p.get('beyondCeiling')):
                    link(cid, n, cid, t)
            elif ceiling:
                half = ceiling - ceiling // 2
                for n in sorted(mine):
                    if n <= ceiling // 2 and (n + half) in mine:
                        link(cid, n, cid, n + half)
        elif shape['mode'] == 'manual' and not shape['forced']:
            raw, _proc = raw_cards[cid]
            entries = raw.get('backupPorts') or {}
            for key in sorted(entries, key=lambda k: int(k)):
                spec = entries[key] or {}
                target_id = spec.get('cardId') or cid
                if target_id not in res_cards:
                    continue
                try:
                    n, t = int(key), int(spec.get('port'))
                except (TypeError, ValueError):
                    continue
                link(cid, n, target_id, t)


def resolve_all(processors):
    resolved = [resolve_processor(p) for p in (processors or [])]
    _apply_backup_mapping(processors, resolved)
    _apply_backup_unit(processors, resolved)
    _count_backup_ports(resolved)
    _note_unbacked_ports(resolved)
    return resolved


def _note_unbacked_ports(resolved):
    """The ports of a backed-up box that no backup covers. In place:
    `unbackedPorts` (the box's own numbers) on every resolved box, `[]`
    where every port has a return or the box is backed by nothing.

    Owner, 2026-11-03: a CVT4K-S backing up two CVT10s carries 8 ports per
    input, so ports 9-10 of each CVT10 have no backup - and nothing said
    so. Read off the actual coverage, never a number: a box some backup
    covers (`backedUpBy`, or any of its ports `backedBy`) lists every
    primary port of its own that has no `backedBy`, so any box with more
    ports than its backup carries reads right. The tray's box header and
    the processor's gear both say it."""
    for rproc in resolved:
        for slot in rproc.get('slots') or []:
            rcard = slot.get('card')
            for box in (rcard or {}).get('cvts') or []:
                own = [p for p in box.get('ports') or []
                       if p.get('cvtId') == box.get('id')
                       and not p.get('backsUp') and not p.get('mirrorOf')]
                backed = bool(box.get('backedUpBy')) \
                    or any(p.get('backedBy') for p in own)
                box['unbackedPorts'] = sorted(
                    p.get('localNumber') or p['number'] for p in own
                    if not p.get('backedBy')) if backed else []


def _count_backup_ports(resolved):
    """How many of each card's and each processor's ports are consumed as
    returns (`backsUp`, set by _apply_backup_mapping for every shape: a 1:1
    backup card, a port shape's back half or evens, a loop or backup box).
    In place: `backupCount` on every resolved card and processor.

    The owner's ruling (2026-11-03): the processor's capacity reads usable
    ports with the backups beside them - "40 / 40 ports · 40 backup" for
    two 40-port cards paired 1:1, never "80 / 80 ports". `defined` and
    `ceiling` stay the socket counts the rest of the tree is built on.

    A backup socket counts however the resolver marks it, and once: a
    card port with `backsUp` (keyed by its box and box number, or its card
    number), and a backup box's socket in `backsUpPorts` (a box on a
    backup OPT of a card in Backup mode - its sockets are not card ports,
    so `defined` never held them). `backupInPorts` is how many of them ARE
    card ports, the part the readout takes off `defined` and the ceiling:
    an enhanced card in Backup with two CVT10s and a CVT4K-S as primaries
    and a CVT4K-S backup reads "36 / 36 ports · 16 backup"."""
    for rproc in resolved:
        total = inside_total = 0
        for slot in rproc.get('slots') or []:
            rcard = slot.get('card')
            if not rcard:
                continue
            sockets = set()
            inside = 0
            for p in rcard.get('ports') or []:
                if not p.get('backsUp'):
                    continue
                key = ((p['cvtId'], p.get('localNumber') or p['number'])
                       if p.get('cvtId') else (None, p['number']))
                if key not in sockets:
                    sockets.add(key)
                    inside += 1
            for box in rcard.get('cvts') or []:
                for entry in box.get('backsUpPorts') or []:
                    sockets.add((box.get('id'), entry.get('socket')))
            rcard['backupCount'] = len(sockets)
            rcard['backupInPorts'] = inside
            total += len(sockets)
            inside_total += inside
        rproc['backupCount'] = total
        rproc['backupInPorts'] = inside_total

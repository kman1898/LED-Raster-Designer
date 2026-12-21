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

WHAT IS NEVER OFFERED, because an existing rule refuses it, never warns:
- a processor model one of the screens on it may not map to (the platform
  wall, port_assignment.platform_allows, the check a port drop meets);
- a processor of the other kind: a one-box unit becomes a one-box unit and
  a chassis a chassis (its cards stay in the slots it still has);
- a box the box picker's rules refuse behind its sender
  (processor_catalog.can_add_cvt: vendor, trunk rate, room on the trunks,
  and any rule added there later), or one that would push the boxes beside
  it onto other trunks;
- a swap that would unplug a locked screen (the locked-screens rule).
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

def _retarget_box(card, cvt, device, rcard):
    """Make `cvt` (on `card`) a `device`, keeping its footprint where the
    new box can run on the trunks it holds (a CVT4K-S takes one OPT in a
    CVT10's place). Where the footprint does change, every box on the card
    holds the trunk it is on (hold_box_trunks), so the boxes beside it
    stay where they are and the check below sees any that could not."""
    old_takes = catalog.box_trunks_in(cvt)
    full = catalog.trunks_in(device)
    one = bool(catalog.single_input(device)) and old_takes == 1 and full > 1
    cvt['deviceId'] = device['id']
    cvt['mode'] = _carry_mode(device, cvt.get('mode'))
    if one:
        cvt['inputs'] = 1
    else:
        cvt.pop('inputs', None)
    if (1 if one else full) != old_takes and len(card.get('cvts') or []) > 1:
        catalog.hold_box_trunks(card, rcard)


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
    'after' (resolved), 'lost' {cardId: sockets gone}, 'pins' (those
    sockets' pins and the pins on cards that go), 'gone', 'moved'}.

    `moved` is '' or why a box swap would not stay put: 'room' where the
    box cannot keep its own trunk, 'others' where a box beside it would
    move. A processor swap leaves `moved` ''."""
    before = catalog.resolve_processor(proc)
    sim = copy.deepcopy(proc)
    gone = {'cards': [], 'boxes': [], 'redundancyOff': False,
            'loops': False, 'mixed': False}
    if cvt_id:
        card, cvt = _box_of(sim, cvt_id)
        rcard = _resolved_cards(before).get(card.get('id'))
        _retarget_box(card, cvt, device, rcard)
    else:
        gone = _retarget_processor(sim, device, next_seq or _sim_seq())
    after = catalog.resolve_processor(sim)
    old, new = _socket_map(before), _socket_map(after)
    lost = {cid: set(ports) - set(new.get(cid) or {})
            for cid, ports in old.items()}
    pins = [p for p in _pins(project)
            if p['cardId'] in gone['cards']
            or p['port'] in lost.get(p['cardId'], ())]
    moved = ''
    if cvt_id:
        card, _cvt = _box_of(sim, cvt_id)
        was = {b['id']: b for b in (_resolved_cards(before)
                                    .get(card['id']) or {}).get('cvts') or []}
        now = {b['id']: b for b in (_resolved_cards(after)
                                    .get(card['id']) or {}).get('cvts') or []}
        for bid, b in was.items():
            a = now.get(bid) or {}
            if bid == cvt_id:
                # past its trunks: no room (a HELIOS's switch is never -
                # it sits on the unit's outputs, onOutputs)
                if (a.get('beyondTrunks') and not a.get('onOutputs')) \
                        or a.get('trunkIndex') != b.get('trunkIndex'):
                    moved = moved or 'room'
            elif a.get('trunkIndex') != b.get('trunkIndex') \
                    or [p['number'] for p in a.get('ports') or []] \
                    != [p['number'] for p in b.get('ports') or []]:
                moved = 'others'
    return {'proc': sim, 'before': before, 'after': after, 'lost': lost,
            'pins': pins, 'gone': gone, 'moved': moved}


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
                        reason = 'Would move the boxes after it'
                    else:
                        reason = _locked_reason(project, trial['pins'],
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
    keeps, on the record as it would be. A processor swap is held to the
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
    lost = {(p['layerId'], p['index']) for p in trial['pins']}
    state_before = {'pins': pins}
    state_after = {'pins': [p for p in pins
                            if (p['layerId'], p['index']) not in lost]}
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
    what it unplugged. The caller has already checked the swap is offered
    (candidates). Returns {'title', 'old', 'new', 'pins', 'faces',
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
    box_titles = {b['id']: (b.get('displayTitle') or b.get('deviceName'))
                  for c in rcards.values() for b in c.get('cvts') or []}
    card_titles = {cid: catalog.card_display_name(c, proc)
                   for cid, c in rcards.items()}
    links_before = _link_keys(proc)
    cables_before = {}
    for card in _cards(proc):
        cables_before[card.get('id')] = len(card.get('portCables') or {})
        for cvt in card.get('cvts') or []:
            cables_before[cvt.get('id')] = len(cvt.get('portCables') or {})

    trial = plan(project, proc, cvt_id, device, next_seq)
    # The processor record keeps its identity: the same dict, in the same
    # place in the list, now holding the swapped copy.
    proc.clear()
    proc.update(trial['proc'])
    swapped = [] if cvt_id else [c.get('id') for c in _cards(proc)]
    pairings = _settle_pairings(project.get('processors') or [], swapped)

    # The pins on sockets the new model does not have come off; a pin
    # that already named no socket stays as it was (it is not this swap's).
    dropped = []
    for cid, lost in trial['lost'].items():
        if not lost:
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
        faces[(p['cardId'], p['port'])] = local if (cvt_id and local)             else p['port']
    return {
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
    """The reply's message: what was swapped and, in plain words, what was
    unplugged - "Swapped SRO A to XD. Ports 11 and 12 were unplugged: SL
    OUTBOARD ports 8 and 9. Place them again." `extra_pins` are the pins
    that came off with the cards that went; `mirrors` the (mirror, source)
    names of mirror screens that stopped."""
    names = {lid: (l.get('name') or f'Screen {lid}')
             for lid, l in _layers(project).items()}
    parts = [f'Swapped {report["title"]} to {report["new"]}.']
    replace = False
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
    """The swap's log line: the item, the old and new model, and what was
    unplugged."""
    pins = list(report['pins']) + list(extra_pins)
    return {
        'item': report['title'], 'from': report['old'], 'to': report['new'],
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
    2 screen ports, box C'."""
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
    return text + (f'; unplugged {", ".join(bits)}' if bits else
                   '; nothing unplugged')

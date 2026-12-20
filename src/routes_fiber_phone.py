"""
The fiber patch page: a tech at either end of a fiber cable checks off each
plug on a phone as it goes in, and marks a strand bad.

  GET  /fiber-phone               the page (templates/fiber_phone.html,
                                  static/js/fiber-phone.js); ?cable=<id>
                                  opens it at one cable
  GET  /api/fiber-phone/address   the addresses a phone can open it at, for
                                  the QR code (app-fiber-phone.js)
  GET  /api/fiber-phone/cables    the whole page's data: every fiber cable
                                  with a plug on it, its strands by number,
                                  name and color, and a row per plug
  POST /api/fiber-phone/put-back  this page's Undo of a strand marked bad:
                                  the mark and the link it moved, back as
                                  they were in one undo step

The names are the paper's: an output, a breakout box and its input read here
as they do in the binder's Fiber connections table (app-binder.js
_bFiberConnectionRows), and a test holds the two together. Checks and bad
strands go through the routes the computer uses (routes_processors.py). Page,
addresses and "is a show open" are the IDM Locator phone page's own
(routes_idm_phone.py).
"""
from flask import Blueprint, jsonify, request

import app as _app
import processor_catalog as catalog
import routes_processors as processors
from app import log_event
from routes_idm_phone import phone_page_address, serve_phone_page, show_is_open

fiber_phone_bp = Blueprint('fiber_phone', __name__)

FIBER_PHONE_PATH = '/fiber-phone'


@fiber_phone_bp.route(FIBER_PHONE_PATH)
def fiber_phone_page():
    return serve_phone_page('fiber_phone.html', 'fiber_phone_page')


@fiber_phone_bp.route('/api/fiber-phone/address')
def fiber_phone_address():
    return phone_page_address(FIBER_PHONE_PATH)


# ── the words on the page ─────────────────────────────────────────────────

def length_text(ft, unit):
    """A length as the sheets print it: "1000'", "30.5 m", '' for none
    (app-cable-units.js cableLengthText)."""
    value = catalog._fiber_ft(ft)
    if value is None:
        return ''
    if not isinstance(value, int):
        value = float(f'{value:.{2 if unit == "m" else 1}f}') or value
        value = int(value) if value == int(value) else value
    return f'{value} m' if unit == 'm' else f"{value}'"


def strand_parts(n, cable):
    """One strand for the page: its number and its word apart, so the number
    can stand large, the `text` a sentence says, and the swatch it wears:
    `base`, and the `tracer` stripe past 12 (app-fiber.js fiberStrandSwatch).
    A cable that reads in numbers has no color; one in units counts inside
    its unit; a typed name stands beside the strand's own number."""
    out = {'n': n, 'num': str(n), 'word': '', 'unit': '',
           'text': catalog._strand_words(n, cable), 'base': None, 'tracer': None}
    numbers = cable.get('labels') == 'numbers'
    color, base = catalog.FIBER_COLORS[(n - 1) % 12]
    if not numbers:
        out['base'] = base
        if n > 12 and not cable.get('subunits'):
            out['tracer'] = '#F5F5F5' if color == 'Black' else '#1A1A1A'
    typed = str((cable.get('strandNames') or {}).get(str(n)) or '').strip()
    if typed:
        out['word'] = typed[len(str(n)):].strip() \
            if typed == str(n) or typed.startswith(f'{n} ') else typed
    elif not numbers:
        name = catalog.fiber_strand_name(n, cable)
        if ' · ' in name:
            out['unit'], name = name.split(' · ', 1)
        out['num'], out['word'] = name.split(' ', 1)
    return out


def extension_text(link, cable, unit):
    """What sits between the trunk's end and the box: "50' fan-out",
    "Duplex patch" with no length; '' for nothing."""
    ext = link.get('extension')
    if not ext or cable.get('kind') not in catalog.FIBER_STRANDED_KINDS:
        return ''
    word = 'fan-out' if ext.get('kind') == 'fanout' else 'duplex patch'
    length = length_text(ext.get('ft'), unit)
    return f'{length} {word}' if length else word[:1].upper() + word[1:]


def _output_names(proc, slot):
    """What each link of a card's boxes is plugged into at the processor, as
    the binder names it: a function of (box, key)."""
    card = slot['card']
    several = len([s for s in proc.get('slots') or [] if s and s.get('card')]) > 1
    number = int(slot.get('index') or 0) + 1
    on_card = ''
    if several and not card.get('unitTitle'):
        named = proc.get('name') if catalog.card_is_unit_face(card, proc) else card.get('name')
        on_card = (named or '').strip() or catalog.card_slot_title(card, proc) or f'slot {number}'

    def name(box, key):
        if box is card:
            # a card cabled to its processor is on the processor's own output
            return slot.get('name') or f'Slot {number}'
        titles = card.get('trunkTitles') or []
        at = (box.get('trunkIndex') or 0) + int(key[1:]) - 1
        out = (titles[at] if 0 <= at < len(titles) else '') or box.get('trunkTitle') or ''
        return f'{on_card} · {out}' if on_card and out else out or on_card
    return name


def _plugs(resolved):
    """Every link of every box, in tray order, with both its ends named."""
    for at, proc in enumerate(resolved):
        main = proc.get('name') or proc.get('deviceName') or proc.get('id') or ''
        backup = (proc.get('backupUnit') or {}).get('name') or ''
        for slot in proc.get('slots') or []:
            card = (slot or {}).get('card')
            if not card:
                continue
            output = _output_names(proc, slot)
            hosts = [card] if card.get('linkHost') else []
            for box in hosts + [b for b in card.get('cvts') or [] if b]:
                for key in box.get('fiberLinkKeys') or []:
                    link = (box.get('fiberLinks') or {}).get(key)
                    if not link or not link.get('cable'):
                        continue
                    b = key.startswith('b')
                    yield link, {
                        'id': f'{box["id"]}:{key}',
                        'box': box['id'], 'key': key,
                        'url': f'/api/processors/{proc["id"]}/{"cards" if box is card else "cvts"}/'
                               f'{box["id"]}/fiber-links/{key}/patched',
                        'unit': backup if b and backup else main,
                        'output': output(box, key),
                        # the processor end is walked one unit at a time:
                        # a processor's own outputs, then its backup's
                        'order': [at, 1 if b else 0],
                        'title': catalog.box_model_title(box),
                        'input': (box.get('linkTitles') or {}).get(key)
                        or f'{"Backup" if b else "Link"} {key[1:]}',
                    }


def fiber_cards(project):
    """The page's cables, in the show's order, each with a row per plug. A
    cable nothing is plugged into is left out, and so is a Cat snake."""
    resolved = catalog.resolve_all(project.get('processors') or [])
    unit = _app.cable_unit(project)
    boxes = catalog.fiber_box_index(project.get('processors') or [], resolved)
    cards = {}
    for cable in catalog.resolved_fiber_cables(project):
        if cable['kind'] == catalog.CAT_SNAKE:
            continue
        mode = catalog.fiber_cable_mode(boxes, cable['id'])
        length = length_text(cable.get('ft'), unit)
        cards[cable['id']] = {
            'id': cable['id'],
            'name': cable['name'] or catalog.fiber_cable_type_text(cable),
            'about': ' · '.join(t for t in (catalog.fiber_cable_type_text(cable, mode), length) if t),
            # what the page's plug rules read (fiber-strands.js)
            'kind': cable['kind'], 'strands': cable['strands'],
            'connector': cable.get('connector') or '', 'duplex': cable.get('duplex') is True,
            'polarity': cable.get('polarity') or '',
            'badStrands': cable['badStrands'],
            'names': [strand_parts(n, cable) for n in catalog.fiber_cable_positions(cable)],
            'rows': [],
        }
    for link, row in _plugs(resolved):
        card = cards.get(link['cable'])
        if card is None:
            continue
        row['strands'] = list(link.get('strands') or [])
        row['patched'] = link['patched']
        row['extension'] = extension_text(link, card, unit)
        card['rows'].append(row)
    return [c for c in cards.values() if c['rows']]


@fiber_phone_bp.route('/api/fiber-phone/cables')
def fiber_phone_cables():
    import routes_project
    # read before the cables are: a show opened in between gives the page the
    # new cables under the old show's name, so its changes are refused, never
    # misplaced
    show = routes_project.show_token()
    project = _app.current_project if isinstance(_app.current_project, dict) else {}
    return jsonify({'show': show, 'open': show_is_open(), 'name': project.get('name') or '',
                    'cables': fiber_cards(project)})


# ── Undo of a bad strand ──────────────────────────────────────────────────

def _whole(strands):
    return isinstance(strands, list) and 1 <= len(strands) <= 2 and len(set(strands)) == len(strands) \
        and all(isinstance(s, int) and not isinstance(s, bool) for s in strands)


@fiber_phone_bp.route('/api/fiber-phone/put-back', methods=['POST'])
@processors.fiber_one_at_a_time
def fiber_phone_put_back():
    """Take back a strand marked bad: {cable, strand, bad, link?}. `bad` is
    what the strand was before; `link`, where the mark moved one, is {box,
    key, from, to, patched} - the strands it left, the ones it is on now and
    the ends that were checked off. Refused, with nothing written, unless the
    link is still where the mark put it, unpatched, and its old strands are
    still free and good."""
    import routes_project
    refused = routes_project.other_show_refusal('fiber_phone_other_show_refused', {'path': request.path})
    if refused:
        return refused
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    cable = next((c for c in catalog.show_fiber_cables(_app.current_project)
                  if isinstance(c, dict) and c.get('id') == data.get('cable')), None)
    if cable is None:
        return jsonify({'error': 'That fiber is no longer in the show.'}), 404
    n, bad, link = data.get('strand'), data.get('bad'), data.get('link')
    if not isinstance(n, int) or isinstance(n, bool) or not isinstance(bad, bool) \
            or n not in catalog.fiber_cable_positions(cable):
        return jsonify({'error': 'Say which strand, and whether it was bad.'}), 400
    marked = set(catalog.fiber_bad_strands(cable))
    if link is not None:
        if not isinstance(link, dict) or not _whole(link.get('from')) or not _whole(link.get('to')):
            return jsonify({'error': 'Say which link, and its strands.'}), 400
        boxes = catalog.fiber_box_index(_app.current_project.get('processors') or [])
        raw = (boxes.get(link.get('box')) or {}).get('raw')
        key, back = link.get('key'), link['from']
        # the leg of the run on this cable (a run takes each cable once), so
        # a run over barrels puts back the leg the mark moved
        legs = catalog.fiber_link_legs(catalog.resolved_fiber_links(raw).get(key))
        leg = next((i for i, l in enumerate(legs) if l['cable'] == cable['id']), None)
        now = legs[leg] if leg is not None else {}
        taken = catalog.fiber_strands_taken(boxes, (link.get('box'), key),
                                            catalog.show_fiber_signals(_app.current_project))
        if now.get('cable') != cable['id'] or now.get('strands') != link['to'] \
                or any(catalog.fiber_link_patched(now).values()) \
                or any((cable['id'], s) in taken for s in back) \
                or any(s in marked and s != n for s in back) \
                or not set(back) <= set(catalog.fiber_cable_positions(cable)):
            return jsonify({'error': 'That plug was changed since, so it was left as it is.'}), 409
        catalog.restrand_fiber_link(raw, key, back, leg)
        patched = catalog.fiber_link_patched(link)
        if any(patched.values()):
            catalog._raw_run_legs(raw, key)[leg]['patched'] = patched
    catalog._set_bad_strands(cable, marked | {n} if bad else marked - {n})
    log_event('fiber_phone_put_back', {'cable': cable['id'], 'strand': n, 'bad': bad,
                                       'link': link and {k: link.get(k) for k in ('box', 'key', 'from')}})
    return processors._state()

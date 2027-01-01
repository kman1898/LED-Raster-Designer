"""
The fiber patch page: a tech at either end of a fiber cable checks off each
plug on a phone as it goes in, and marks a strand bad.

  GET  /fiber-phone               the page (templates/fiber_phone.html,
                                  static/js/fiber-phone.js); ?cable=<id>
                                  opens it at one cable
  GET  /f/<show>                  the short address the QR code on the
                                  binder's Fiber sheets carries
                                  (app-fiber-code.js): the page's list of
                                  fibers, with the show the paper is from
                                  (routes_project show_code)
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
_bFiberConnectionRows), and a test holds the two together, in the language of
the phone that asks (`lang`, i18n.py page_language). Checks and bad
strands go through the routes the computer uses (routes_processors.py). Page,
addresses and "is a show open" are the IDM Locator phone page's own
(routes_idm_phone.py).
"""
from urllib.parse import urlencode

from flask import Blueprint, g, jsonify, redirect, request

import app as _app
import i18n
import processor_catalog as catalog
import routes_processors as processors
from app import log_event
from routes_idm_phone import phone_page_address, serve_phone_page, show_is_open

fiber_phone_bp = Blueprint('fiber_phone', __name__)

FIBER_PHONE_PATH = '/fiber-phone'


@fiber_phone_bp.route(FIBER_PHONE_PATH)
def fiber_phone_page():
    return serve_phone_page('fiber_phone.html', 'fiber_phone_page')


@fiber_phone_bp.route('/f/<show>')
def fiber_phone_from_paper(show):
    """The page, off the paper of the show with that code. `-` names none."""
    response = redirect(FIBER_PHONE_PATH + ('' if show == '-' else f'?{urlencode({"show": show})}'))
    response.headers['Cache-Control'] = 'no-store'
    return response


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


def strand_parts(n, cable, lang=i18n.SOURCE):
    """One strand for the page: its number and its word apart, so the number
    can stand large, the `text` a sentence says, and the swatch it wears:
    `base`, and the `tracer` stripe past 12 (app-fiber.js fiberStrandSwatch).
    A cable that reads in numbers has no color; one in units counts inside
    its unit; a typed name stands beside the strand's own number."""
    out = {'n': n, 'num': str(n), 'word': '', 'unit': '',
           'text': catalog._strand_words(n, cable), 'base': None, 'tracer': None}
    if lang != i18n.SOURCE:
        out['text'] = strand_words(n, cable, lang)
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
        if lang != i18n.SOURCE:
            out['word'] = color_words(out['word'], lang)
            if out['unit']:
                out['unit'] = i18n.t('{unit} unit', lang, unit=i18n.t(out['unit'][:-len(' unit')], lang))
    return out


def color_words(word, lang):
    """A strand's color as the paper has it, "Orange" or "Orange/Black x2",
    in LANG."""
    names, _, tier = word.partition(' ')
    return '/'.join(i18n.t(c, lang) for c in names.split('/')) + (f' {tier}' if tier else '')


def strand_words(n, cable, lang):
    """catalog._strand_words in LANG: a strand mid sentence."""
    text = catalog._strand_words(n, cable)
    typed = str((cable.get('strandNames') or {}).get(str(n)) or '').strip()
    if typed and not typed.isdigit():
        return text
    if typed or cable.get('labels') == 'numbers':
        return i18n.t('strand {n}', lang, n=typed or n)
    unit, dot, name = text.rpartition(' · ')
    num, _, color = name.partition(' ')
    said = f'{num} {color_words(color, lang)}'
    if not dot:
        return said
    return f"{i18n.t('{unit} unit', lang, unit=i18n.t(unit[:-len(' unit')], lang))} · {said}"


def cable_words(cable, mode, lang):
    """catalog.fiber_cable_type_text in LANG: the connectors stay as they
    are, "Type A" and the mode are words."""
    if lang == i18n.SOURCE:
        return catalog.fiber_cable_type_text(cable, mode)
    text = catalog.fiber_cable_type_text(cable)
    head, typ, letter = text.partition(' Type ')
    if cable.get('kind') == 'mtp' and typ:
        text = f"{head} {i18n.t('Type {letter}', lang, letter=letter)}"
    word = catalog.fiber_mode_word(mode)
    return f'{text} · {i18n.t(word, lang)}' if word else text


def mtp_patch_text(patch, cable, end, unit, lang=i18n.SOURCE):
    """What an MTP's end plugs into on the way to the port (owner,
    2026-12-24): "Through the MTP breakout, 10' LC duplex patch cable", or
    "MTP breakout to LC duplex" where no length is typed: it plugs straight
    in, with no patch cable (owner, 2026-12-31). One check covers it: the
    patch cable is what goes into the port, and the MTP into its breakout
    is one plug for the whole cable, no strand's own."""
    length = length_text((patch or {}).get('ft'), unit)
    conn = catalog.mtp_breakout_to(cable, end)
    if length:
        return i18n.t('Through the MTP breakout, {length} {connector} patch cable', lang, length=length, connector=conn)
    return i18n.t('MTP breakout to {connector}', lang, connector=conn)


def extension_text(link, cable, unit, lang=i18n.SOURCE):
    """What sits between the trunk's end and the box: "50' fan-out",
    "Duplex patch" with no length; '' for nothing. An MTP's is always its
    breakout and patch cable (mtp_patch_text)."""
    ext = link.get('extension')
    if cable.get('kind') == 'mtp':
        return mtp_patch_text(ext, cable, 'box', unit, lang)
    if not ext or cable.get('kind') not in catalog.FIBER_STRANDED_KINDS:
        return ''
    length = length_text(ext.get('ft'), unit)
    if ext.get('kind') == 'fanout':
        return i18n.t('{length} fan-out', lang, length=length) if length else i18n.t('Fan-out', lang)
    return i18n.t('{length} duplex patch', lang, length=length) if length else i18n.t('Duplex patch', lang)


def _output_names(proc, slot, lang):
    """What each link of a card's boxes is plugged into at the processor, as
    the binder names it: a function of (box, key)."""
    card = slot['card']
    several = len([s for s in proc.get('slots') or [] if s and s.get('card')]) > 1
    number = int(slot.get('index') or 0) + 1
    on_card = ''
    if several and not card.get('unitTitle'):
        named = proc.get('name') if catalog.card_is_unit_face(card, proc) else card.get('name')
        on_card = (named or '').strip()
        if not on_card:
            on_card = i18n.t('Card {n}', lang, n=number) if catalog.card_slot_title(card, proc) \
                else i18n.t('slot {n}', lang, n=number)

    def name(box, key):
        if box is card:
            # a card cabled to its processor is on the processor's own output
            return slot.get('name') or i18n.t('Slot {n}', lang, n=number)
        titles = card.get('trunkTitles') or []
        at = (box.get('trunkIndex') or 0) + int(key[1:]) - 1
        out = (titles[at] if 0 <= at < len(titles) else '') or box.get('trunkTitle') or ''
        return f'{on_card} · {out}' if on_card and out else out or on_card
    return name


def _input_name(box, key, lang):
    """A box input by the maker's own name, else "Link 1" / "Backup 1"
    (catalog.fiber_link_title)."""
    title = (box.get('linkTitles') or {}).get(key) or ''
    if title and title not in (f'Link {key[1:]}', f'Backup {key[1:]}'):
        return title
    return i18n.t('Backup {n}', lang, n=key[1:]) if key.startswith('b') else i18n.t('Link {n}', lang, n=key[1:])


def _plugs(resolved, lang):
    """Every link of every box, in tray order, with both its ends named."""
    for at, proc in enumerate(resolved):
        main = proc.get('name') or proc.get('deviceName') or proc.get('id') or ''
        backup = (proc.get('backupUnit') or {}).get('name') or ''
        for slot in proc.get('slots') or []:
            card = (slot or {}).get('card')
            if not card:
                continue
            output = _output_names(proc, slot, lang)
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
                        'input': _input_name(box, key, lang),
                    }


def place_name(project, place):
    """A location or a screen by its name, '' for none."""
    if not isinstance(place, str) or not place:
        return ''
    if place.startswith(catalog.FIBER_SCREEN_PLACE):
        rest = place[len(catalog.FIBER_SCREEN_PLACE):]
        layer = next((l for l in project.get('layers') or []
                      if isinstance(l, dict) and str(l.get('id')) == rest), None)
        return str((layer or {}).get('name') or '').strip()
    beach = next((b for b in project.get('beaches') or []
                  if isinstance(b, dict) and b.get('id') == place), None)
    return str((beach or {}).get('name') or '').strip()


def _barrel_words(name, lang):
    return i18n.t('Barrel at {place}', lang, place=name) if name else i18n.t('Barrel', lang)


def _link_leg_words(row, legs, i, places, lang, off=False):
    """What a box link's leg `i` reads at each of its ends: the processor's
    output and the box's input where the leg plugs into them, the run and
    its barrel where it plugs into one. `off`: its output was taken off the
    run (Fiber Plan), so nothing goes in at the first leg's processor end."""
    run = f'{row["title"]} · {row["input"]}'
    last = len(legs) - 1
    if i == 0 and off:
        near = {'title': run, 'to': i18n.t('No output on it', lang)}
    elif i == 0:
        near = {'title': ' · '.join(t for t in (row['unit'], catalog._cap(row['output'])) if t),
                'to': i18n.t('To {input} through {place}', lang, input=run, place=places[1])
                if last and places[1] else i18n.t('To {place}', lang, place=run)}
    else:
        near = {'title': run, 'to': _barrel_words(places[0], lang)}
    far = {'title': run, 'to': '' if i == last else _barrel_words(places[1], lang)}
    return {'processor': near, 'breakout': far}


def _signal_leg_words(signal, kind, i, places, project, lang):
    """What a signal's leg `i` reads at each of its ends: the signal, and
    where it plugs in there (its gear and the place it comes from or goes
    to), or its barrel."""
    title = f'{signal["name"]} · {kind}' if signal['name'] else kind
    last = len(signal['legs']) - 1

    def gear(end, other):
        spot = signal[end]
        where = place_name(project, signal[other]['place'])
        if where:
            where = i18n.t('To {place}', lang, place=where) if other == 'to' else i18n.t('From {place}', lang, place=where)
        return ' · '.join(t for t in (spot.get('device'), spot.get('port'), where) if t)
    near = gear('from', 'to') if i == 0 else _barrel_words(places[0], lang)
    far = gear('to', 'from') if i == last else _barrel_words(places[1], lang)
    return {'processor': {'title': title, 'to': near},
            'breakout': {'title': title, 'to': far}}


def _orient(rows):
    """Which rows ride the cable the other way: the cable's ends are the
    first row's, and a row that starts where the first one ends (or ends
    where it starts) is turned round (processor_catalog plan_fiber_barrel
    reads a cable the same way)."""
    ref = rows[0]['_places'] if rows else (None, None)
    for row in rows:
        near, far = row['_places']
        row['flip'] = (near, far) != ref and (
            (near is not None and near == ref[1])
            or (far is not None and far == ref[0]))
    return ref


def _end_names(project, rows, lang):
    """The two ends of a cable as the page names them: Processor end and
    Breakout end where every row is a box's link on this cable alone, else
    by the places at its two ends ("Video World end", "HL Truss end"). An
    end with no place says what plugs in there: the processor, the
    breakout box, a barrel."""
    if all(r['kind'] == 'link' and r['legs'] == 1 for r in rows):
        return {'processor': i18n.t('Processor end', lang), 'breakout': i18n.t('Breakout end', lang)}

    def name(i):
        """Cable end i (0 toward the processor) by the first row that names
        a place there, else by what the first box link plugs in there."""
        for r in rows:
            own = 1 - i if r['flip'] else i
            place = place_name(project, r['_places'][own])
            if place:
                return i18n.t('{place} end', lang, place=place)
        for r in rows:
            own = 1 - i if r['flip'] else i
            if r['kind'] == 'link':
                outer = r['leg'] == 0 if own == 0 else r['leg'] == r['legs'] - 1
                if not outer:
                    return i18n.t('Barrel end', lang)
                return i18n.t('Processor end', lang) if own == 0 else i18n.t('Breakout end', lang)
        return ''
    out = {'processor': name(0), 'breakout': name(1)}
    if not out['processor'] or not out['breakout'] or out['processor'] == out['breakout']:
        return {'processor': i18n.t('One end', lang), 'breakout': i18n.t('Other end', lang)}
    return out


def fiber_cards(project, lang=i18n.SOURCE):
    """The page's cables, in the show's order, each with a row per plug: a
    row per leg of a run on it (a box's link, each leg of one that crosses
    barrels, and each leg of a signal). A cable nothing is plugged into is
    left out, and so is a Cat snake.

    Every row reads its own way: its `processor` end is the one toward the
    processor (a signal's start) and `breakout` the one toward the box (its
    finish). `flip` says the row rides the cable the other way round, so
    the cable's own ends (`ends`, named by their places once a barrel or a
    signal is on it) are the row's turned round. `checks` says which of the
    row's ends can be checked off: a signal is checked only where it plugs
    in, never at a barrel, and a run whose output was taken off it is not
    at its processor end."""
    resolved = catalog.resolve_all(project.get('processors') or [])
    unit = _app.cable_unit(project)
    boxes = catalog.fiber_box_index(project.get('processors') or [], resolved,
                                    project=project)
    cards = {}
    for cable in catalog.resolved_fiber_cables(project):
        if cable['kind'] == catalog.CAT_SNAKE:
            continue
        mode = catalog.fiber_cable_mode(boxes, cable['id'])
        length = length_text(cable.get('ft'), unit)
        cards[cable['id']] = {
            'id': cable['id'], 'breakouts': cable.get('breakouts') or {},
            'name': cable['name'] or cable_words(cable, None, lang),
            'about': ' · '.join(t for t in (cable_words(cable, mode, lang), length) if t),
            # what the page's plug rules read (fiber-strands.js)
            'kind': cable['kind'], 'strands': cable['strands'],
            'connector': cable.get('connector') or '', 'duplex': cable.get('duplex') is True,
            'polarity': cable.get('polarity') or '',
            'badStrands': cable['badStrands'],
            'names': [strand_parts(n, cable, lang) for n in catalog.fiber_cable_positions(cable)],
            'rows': [],
        }
    for link, row in _plugs(resolved, lang):
        legs = catalog.fiber_link_legs(link, boxes.legs)
        start, end = catalog.fiber_run_ends(project, boxes, row['box'], row['key'])
        off = catalog.fiber_run_output_off(legs, boxes.legs)
        for i, leg in enumerate(legs):
            card = cards.get(leg['cable'])
            if card is None:
                continue
            last = i == len(legs) - 1
            places = (start if i == 0 else legs[i - 1].get('at'), end if last else leg.get('at'))
            names = tuple(place_name(project, p) for p in places)
            out = dict(row, kind='link', leg=i, legs=len(legs),
                       strands=list(leg.get('strands') or []),
                       patched=catalog.fiber_link_patched(leg),
                       checks={'processor': not (off and i == 0), 'breakout': True},
                       extension=extension_text(link, card, unit, lang) if last else '',
                       # an MTP's processor end: its breakout and patch cable
                       processorExtension=mtp_patch_text(
                           link.get(catalog.PROCESSOR_EXTENSION), card, 'processor', unit, lang)
                       if i == 0 and not off and card['kind'] == 'mtp' else '',
                       at=_link_leg_words(row, legs, i, names, lang, off), _places=places)
            if not last:
                # a run takes each cable once: its id on this cable is its own
                out['id'] = f'{row["id"]}@{leg["cable"]}'
            card['rows'].append(out)
    order = len(resolved)
    for n, signal in enumerate(catalog.resolved_fiber_signals(project)):
        kind = i18n.t(catalog.fiber_signal_type(signal['type'])['name'], lang)
        patched = catalog.fiber_signal_patched(signal)
        start, end = signal['from']['place'], signal['to']['place']
        legs = signal['legs']
        for i, leg in enumerate(legs):
            card = cards.get(leg['cable'])
            if card is None:
                continue
            first, last = i == 0, i == len(legs) - 1
            places = (start if first else legs[i - 1].get('at'), end if last else leg.get('at'))
            names = tuple(place_name(project, p) for p in places)
            card['rows'].append({
                'id': f'{signal["id"]}@{leg["cable"]}', 'kind': 'signal', 'signal': signal['id'],
                'leg': i, 'legs': len(legs),
                'url': f'/api/fiber-signals/{signal["id"]}',
                'order': [order, n], 'unit': '', 'output': '',
                'title': signal['name'] or kind, 'input': kind,
                'strands': list(leg['strands']),
                'patched': {'processor': first and patched['from'], 'breakout': last and patched['to']},
                'checks': {'processor': first, 'breakout': last},
                # where an end meets an MTP: its breakout and patch cable
                'extension': mtp_patch_text({'ft': signal['to'].get(catalog.MTP_SIGNAL_PATCH)},
                                            card, 'box', unit, lang) if last and card['kind'] == 'mtp' else '',
                'processorExtension': mtp_patch_text(
                    {'ft': signal['from'].get(catalog.MTP_SIGNAL_PATCH)}, card, 'processor', unit, lang)
                if first and card['kind'] == 'mtp' else '',
                'at': _signal_leg_words(signal, kind, i, names, project, lang),
                '_places': places,
            })
    out = []
    for card in cards.values():
        if not card['rows']:
            continue
        _orient(card['rows'])
        card['ends'] = _end_names(project, card['rows'], lang)
        for row in card['rows']:
            row.pop('_places')
        out.append(card)
    return out


@fiber_phone_bp.route('/api/fiber-phone/cables')
def fiber_phone_cables():
    import routes_project
    # read before the cables are: a show opened in between gives the page the
    # new cables under the old show's name, so its changes are refused, never
    # misplaced
    show = routes_project.show_token()
    project = _app.current_project if isinstance(_app.current_project, dict) else {}
    return jsonify({'show': show, 'code': routes_project.show_code(),
                    'open': show_is_open(), 'name': project.get('name') or '',
                    'cables': fiber_cards(project, i18n.page_language())})


# ── Undo of a bad strand ──────────────────────────────────────────────────

def _whole(strands):
    return isinstance(strands, list) and 1 <= len(strands) <= 2 and len(set(strands)) == len(strands) \
        and all(isinstance(s, int) and not isinstance(s, bool) for s in strands)


@fiber_phone_bp.route('/api/fiber-phone/put-back', methods=['POST'])
@processors.fiber_one_at_a_time
def fiber_phone_put_back():
    """Take back a strand marked bad: {cable, strand, bad, link?}. `bad` is
    what the strand was before; `link`, where the mark moved one, is {box,
    key, from, to, patched} for a box's link, or {signal, from, to,
    patched} for a signal - the strands its leg on this cable left, the
    ones it is on now and the ends that were checked off. Refused, with
    nothing written, unless the leg is still where the mark put it,
    unpatched, and its old strands are still free and good."""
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
        boxes = catalog.fiber_box_index(_app.current_project.get('processors') or [],
                                        project=_app.current_project)
        signals = catalog.show_fiber_signals(_app.current_project)
        signal = link.get('signal')
        owner, key = (signal, None) if signal is not None else (link.get('box'), link.get('key'))
        raw = catalog.fiber_run_record(boxes, owner, key, signals) if isinstance(owner, str) else None
        back = link['from']
        # the leg of the run on this cable (a run takes each cable once), so
        # a run over barrels puts back the leg the mark moved
        if key is None:
            shaped = catalog._fiber_signal(raw)
            legs = shaped['legs'] if shaped else []
        else:
            legs = catalog.fiber_link_legs(catalog.resolved_fiber_links(raw).get(key), boxes.legs)
        leg = next((i for i, l in enumerate(legs) if l['cable'] == cable['id']), None)
        now = legs[leg] if leg is not None else {}
        # the ends this leg plugs in at, checked off: a signal's own ends
        # where the leg is its first or its last
        if key is None:
            ends = [e for e, on in (('from', leg == 0), ('to', leg is not None and leg == len(legs) - 1)) if on]
            checked = any(catalog.fiber_signal_patched(shaped)[e] for e in ends) if shaped else False
        else:
            checked = any(catalog.fiber_link_patched(now).values())
        taken = catalog.fiber_strands_taken(boxes, (owner, key), signals)
        if now.get('cable') != cable['id'] or now.get('strands') != link['to'] or checked \
                or any((cable['id'], s) in taken for s in back) \
                or any(s in marked and s != n for s in back) \
                or not set(back) <= set(catalog.fiber_cable_positions(cable)):
            return jsonify({'error': 'That plug was changed since, so it was left as it is.'}), 409
        # (the output goes back with it: processors._state)
        g.fiber_ends_in_step = catalog.fiber_ends_in_step(_app.current_project)
        catalog.restrand_fiber_link(raw, key, back, leg, boxes)
        if key is None:
            was = link.get('patched') if isinstance(link.get('patched'), dict) else {}
            patched = catalog.fiber_signal_patched(raw)
            for end in ends:
                patched[end] = was.get(end) is True
            catalog._set_signal_patched(raw, patched)
        else:
            patched = catalog.fiber_link_patched(link)
            if any(patched.values()):
                catalog.set_run_leg_patched(boxes, raw, key, leg, patched)
    catalog._set_bad_strands(cable, marked | {n} if bad else marked - {n})
    log_event('fiber_phone_put_back', {'cable': cable['id'], 'strand': n, 'bad': bad,
                                       'link': link and {k: link.get(k) for k in ('box', 'key', 'signal', 'from')
                                                         if k in link}})
    return processors._state()

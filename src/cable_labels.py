"""Cable labels: sticker sheets laid out to the point, and the same labels as
a spreadsheet.

A label that is a sixteenth of an inch off prints across the cut, so a sheet
is laid out here in points from the sizes its maker gives, with nothing
scaled on the way: printed at 100% (actual size), each label lands on its
sticker. lay_out() is the ONE reading of a sheet. The window's preview draws
what it returns and render_pdf() prints it, so they cannot differ.

What a label says is the client's (app-cable-labels.js, off the pull list's
own cables): a name, and the lines under it. A line is a string, or a list
{'items': [...], 'lead': 'to '} that may be cut to its first few and "+N more"
where a label cannot hold it all at a size anyone can read. An item that
stands for several things ("XD A … J") has how many in the list's `counts`.
Its words are in the paper's language already; "+N more" is put into it here
(lay_out's `lang`).
"""
import csv
import functools
import io
import json
import os
import unicodedata

import i18n

INCH = 72.0

# The sheets, in inches off the top left corner of a letter page. Label size
# and pitch are the maker's product table; the columns stand in the middle of
# the page, which gives the side margin (8.5 less the labels and the gaps
# between them, halved), and the rows fill it less half an inch top and
# bottom. `name` / `body` are the largest type a label takes, `pad` the room
# kept off the cut edge for a printer that feeds a little off, all in points.
SHEETS = [
    {'id': '5160', 'name': '1" x 2-5/8" (Avery 5160, 8160)',
     'across': 3, 'down': 10, 'width': 2.625, 'height': 1.0,
     'left': 0.1875, 'top': 0.5, 'pitch_x': 2.75, 'pitch_y': 1.0,
     'round': 0.0625, 'pad_x': 7.0, 'pad_y': 4.5, 'name_size': 26.0, 'body_size': 11.0},
    {'id': '5163', 'name': '2" x 4" (Avery 5163, 8163)',
     'across': 2, 'down': 5, 'width': 4.0, 'height': 2.0,
     'left': 0.15625, 'top': 0.5, 'pitch_x': 4.1875, 'pitch_y': 2.0,
     'round': 0.125, 'pad_x': 10.0, 'pad_y': 8.0, 'name_size': 52.0, 'body_size': 20.0},
    {'id': '5164', 'name': '3-1/3" x 4" (Avery 5164, 8164)',
     'across': 2, 'down': 3, 'width': 4.0, 'height': 10.0 / 3.0,
     'left': 0.15625, 'top': 0.5, 'pitch_x': 4.1875, 'pitch_y': 10.0 / 3.0,
     'round': 0.125, 'pad_x': 12.0, 'pad_y': 12.0, 'name_size': 64.0, 'body_size': 26.0},
]
PAGE_W, PAGE_H = 8.5 * INCH, 11.0 * INCH
# Every cable gets two labels, one an end, both the same.
PER_CABLE = 2
# The smallest type a label prints, still read at arm's length on a cable:
# under this a list is cut instead.
MIN_BODY = 8.0
MIN_NAME = 8.0
LEAD = 1.18
NBSP = '\u00a0'
# What a list says of the names it leaves out.
MORE = '+{n} more'


def sheet_by_id(sheet_id):
    """The sheet of that id, else the first."""
    return next((s for s in SHEETS if s['id'] == str(sheet_id)), SHEETS[0])


def per_page(sheet):
    return sheet['across'] * sheet['down']


def slot_box(sheet, slot):
    """Label `slot` of a page (0 is the top left, along the row first) as
    (x, y, width, height) in points, y down from the top of the page."""
    col, row = slot % sheet['across'], slot // sheet['across']
    return ((sheet['left'] + col * sheet['pitch_x']) * INCH,
            (sheet['top'] + row * sheet['pitch_y']) * INCH,
            sheet['width'] * INCH, sheet['height'] * INCH)


# ---- the type ----------------------------------------------------------------
#
# Every measure and every draw asks font_for(): the one place a font is
# picked. Helvetica (built into every PDF reader, never embedded) sets the
# Western European letters, as it does on the binder. Text it lacks is set in
# a font of the computer's own that has every letter of it, embedded in the
# file: Polish, Czech, Turkish, Greek, Cyrillic. A letter no font here has
# prints as "?", never as a box, and the window says which names have one.

SYSTEM_FONTS = [
    ('C:/Windows/Fonts/arial.ttf', 'C:/Windows/Fonts/arialbd.ttf'),
    ('/System/Library/Fonts/Supplemental/Arial.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf'),
    ('/Library/Fonts/Arial.ttf', '/Library/Fonts/Arial Bold.ttf'),
    ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'),
    ('/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
     '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'),
]
_registered = {}


def _system_fonts():
    """The computer's fonts that load, each (regular, bold) names, in order."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    out = []
    for pair in SYSTEM_FONTS:
        if pair not in _registered:
            _registered[pair] = None
            if all(os.path.exists(p) for p in pair):
                names = tuple(f'CableLabel{len(_registered)}{w}' for w in ('', 'Bold'))
                try:
                    for name, path in zip(names, pair):
                        pdfmetrics.registerFont(TTFont(name, path))
                    _registered[pair] = names
                except Exception:       # a font this computer cannot read is no font
                    pass
        if _registered[pair]:
            out.append(_registered[pair])
    return out


def _helvetica_has(ch):
    try:
        ch.encode('cp1252')
        return ord(ch) >= 32
    except UnicodeEncodeError:
        return False


def _font_has(name, ch):
    from reportlab.pdfbase import pdfmetrics
    # letters written right to left are joined and turned round by a text
    # engine, which a PDF line drawn letter by letter does not have
    return (unicodedata.bidirectional(ch) not in ('R', 'AL', 'AN')
            and ord(ch) in pdfmetrics.getFont(name).face.charToGlyph)


def clean(text):
    """One line of printable text."""
    text = unicodedata.normalize('NFC', str(text if text is not None else ''))
    return ' '.join(''.join(c for c in text if unicodedata.category(c) not in ('Cc', 'Cf') or c.isspace()).split())


def font_for(text, bold):
    """(font name, the text as that font prints it) for a line of text."""
    odd = [c for c in text if not _helvetica_has(c)]
    if not odd:
        return ('Helvetica-Bold' if bold else 'Helvetica'), text
    best, missing = None, None
    for names in _system_fonts():
        name = names[1] if bold else names[0]
        lacks = {c for c in text if not _font_has(name, c)}
        if missing is None or len(lacks) < len(missing):
            best, missing = name, lacks
        if not lacks:
            break
    if best is None:
        best, missing = ('Helvetica-Bold' if bold else 'Helvetica'), set(odd)
    return best, ''.join('?' if c in missing else c for c in text)


def text_width(text, size, bold):
    from reportlab.pdfbase import pdfmetrics
    font, shown = font_for(text, bold)
    return pdfmetrics.stringWidth(shown, font, size)


def draw_text(c, text, x, baseline, size, bold):
    """Set one line with its left end at x, its baseline at `baseline` (up
    from the bottom of the page)."""
    font, shown = font_for(text, bold)
    c.setFont(font, size)
    c.drawString(x, baseline, shown)


# ---- fitting a label ----------------------------------------------------------

# Marks a line never starts with, and ones it never ends with.
NO_START = '\u3001\u3002\uff0c\uff0e\uff09\u300d\u300f\u3011\u30fc\uff01\uff1f\uff1a\uff1b)],.!?:;'
NO_END = '\uff08\u300c\u300e\u3010(['


def _breaks_between(a, b, split):
    """Whether a line may end after `a` with `b` starting the next. Chinese,
    Japanese and Korean are written with few spaces or none, so a line ends
    between any two of their characters; in other writing only a word that
    must be `split` ends inside itself. An accent stays with its letter."""
    if unicodedata.category(b).startswith('M'):
        return False
    if split:
        return True
    return (b not in NO_START and a not in NO_END
            and any(unicodedata.east_asian_width(c) in 'WF' for c in (a, b)))


def _break_word(word, size, bold, width, split):
    """A run without spaces wider than its label, in pieces that fit; None
    where it has no place to break (_breaks_between)."""
    out, cur = [], ''
    for ch in word:
        if not cur or text_width(cur + ch, size, bold) <= width:
            cur += ch
            continue
        at = next((i for i in range(len(cur), 0, -1)
                   if _breaks_between(cur[i - 1], (cur + ch)[i], split)), None)
        if at is None:
            return None
        out.append(cur[:at])
        cur = cur[at:] + ch
    return out + [cur] if cur else out


def _wrap(text, size, bold, width, split=False):
    """`text` on as many lines as it takes in `width`, broken at its spaces,
    and inside a run without any that is wider than that (_break_word); None
    where a word alone is wider, unless it may be `split`."""
    lines, cur = [], ''
    for word in text.split(' '):
        pieces = [word]
        if text_width(word, size, bold) > width:
            pieces = _break_word(word, size, bold, width, split)
            if pieces is None:
                return None
        for i, piece in enumerate(pieces):
            joined = f'{cur} {piece}' if cur and i == 0 else (cur + piece if not cur else None)
            if joined is not None and text_width(joined, size, bold) <= width:
                cur = joined
                continue
            if cur:
                lines.append(cur)
            cur = piece
    return lines + [cur] if cur else lines


def _line_text(line, keep=None):
    """A line as it reads; a list cut to its first `keep` and how many more."""
    if not isinstance(line, dict):
        return clean(line)
    whole = line.get('items') or []
    counts = line.get('counts') or []
    pairs = [(clean(t), counts[i] if i < len(counts) else 1) for i, t in enumerate(whole)]
    items = [t for t, _n in pairs if t]
    if not items:
        return ''
    more = sum(n for t, n in pairs if t) - sum([n for t, n in pairs if t][:keep])
    lead = clean(line.get('lead') or '')
    text = ', '.join(items if keep is None or keep >= len(items)
                     else items[:keep] + [i18n.fill(line.get('more') or MORE, {'n': more})])
    return f'{lead} {text}' if lead else text


def _wrap_line(line, keep, size, width, split=False, whole=False):
    """A body line wrapped (_wrap). A list breaks between its names: a name
    breaks inside itself only where it alone is wider than the label, and
    never when `whole` (None then: smaller type is tried first)."""
    text = _line_text(line, keep)
    if isinstance(line, dict):
        for item in {clean(i) for i in line['items']}:
            fits = text_width(item + ',', size, False) <= width
            if whole and not fits:
                return None
            if ' ' in item and fits:
                text = text.replace(item, item.replace(' ', NBSP))
    got = _wrap(text, size, False, width, split)
    return got and [t.replace(NBSP, ' ') for t in got]


def _fit_name(name, sheet, width, height, split=False):
    """(size, lines) of the name at its largest in that room, on one line or
    two; None where the smallest type does not fit."""
    size = sheet['name_size']
    while size >= MIN_NAME:
        lines = _wrap(name, size, True, width, split)
        if lines and len(lines) <= 2 and len(lines) * size * LEAD <= height:
            return size, lines
        size -= 0.5
    return None


def _body(lines, keep, size, sheet, width):
    """The lines under the name, [(text, size, bold)], or None where a word is
    wider than the label. `size` is a list's; a line that is not one (the
    length) stays near its full size, as there is only ever one of it."""
    out = []
    for line in lines:
        at = size if isinstance(line, dict) else max(size, sheet['body_size'] * 0.8)
        got = _wrap_line(line, keep, at, width, whole=size > sheet['body_size'] * 0.7)
        if got is None and at > size:
            at, got = size, _wrap_line(line, keep, size, width)
        if got is None and size <= MIN_BODY:
            at, got = size, _wrap_line(line, keep, size, width, split=True)
        if got is None:
            return None
        out.extend((t, at, False) for t in got)
    return out


def _tall(fitted):
    return sum(size * LEAD for _t, size, _b in fitted)


def _more_in(label, lang):
    """A label whose cut lists say "+N more" in `lang`."""
    more = i18n.t('+{n} more', lang)
    if more == MORE:
        return label
    return {**label, 'lines': [{**line, 'more': more} if isinstance(line, dict) else line
                               for line in label.get('lines') or []]}


def fit_label(label, sheet):
    """One label's type: [(text, size, bold)], top to bottom. The body is the
    largest that leaves the name standing well over it, and the name is as
    large as what is left allows. A list too long for the smallest type keeps
    its first names and says how many more."""
    what = json.dumps([label.get('name'), label.get('lines')], default=str)
    return list(_fitted(what, sheet['id']))


@functools.lru_cache(maxsize=8192)
def _fitted(what, sheet_id):
    name, lines = json.loads(what)
    sheet = sheet_by_id(sheet_id)
    width = sheet['width'] * INCH - 2 * sheet['pad_x']
    height = sheet['height'] * INCH - 2 * sheet['pad_y']
    name = clean(name) or '?'
    lines = [line for line in lines or [] if _line_text(line)]
    # as large as the name could ever be, by its own length
    alone = _fit_name(name, sheet, width, height)
    longest = max([len(line['items']) for line in lines if isinstance(line, dict)] + [0])
    # (a list is cut before the name comes down near the size of its lines)
    for small in (False, True):
        for keep in [None] + list(range(longest - 1, 0, -1)):
            size = sheet['body_size'] if keep is None else MIN_BODY
            while size >= MIN_BODY:
                body = _body(lines, keep, size, sheet, width)
                got = _fit_name(name, sheet, width, height - _tall(body)) if body is not None else None
                if got and (small or not body or got[0] >= max(s for _t, s, _b in body) * 1.5
                            or got[0] >= alone[0]):
                    return tuple([(t, got[0], True) for t in got[1]] + body)
                size -= 0.5
    # a name of one long word, or lines past every cut: the name in pieces
    # where it must be, over as much of the rest as still fits
    size, got = _fit_name(name, sheet, width, height, split=True) or (MIN_NAME, _wrap(name, MIN_NAME, True, width, True))
    out = [(t, size, True) for t in got][:int(height // (size * LEAD))]
    for t in _body(lines, 1, MIN_BODY, sheet, width) or []:
        if _tall(out + [t]) <= height:
            out.append(t)
    return tuple(out)


def _place(fitted, box):
    """A fitted label in its box: [{text, x, y, size, bold, width}], `x` its
    left end and `y` its baseline, down from the top of the page."""
    x, y, w, h = box
    top = y + (h - _tall(fitted)) / 2
    out = []
    for text, size, bold in fitted:
        shown = font_for(text, bold)[1]
        wide = text_width(text, size, bold)
        out.append({'text': shown, 'x': round(x + (w - wide) / 2, 3), 'width': round(wide, 3),
                    'y': round(top + size * LEAD / 2 + size * 0.35, 3), 'size': size, 'bold': bold})
        top += size * LEAD
    return out


def start_slot(sheet, start):
    """`start` (1 is the first label of the sheet) held to the sheet, from 0."""
    try:
        n = int(start)
    except (TypeError, ValueError):
        n = 1
    return min(max(n, 1), per_page(sheet)) - 1


def lay_out(labels, sheet_id, start=1, lang=i18n.SOURCE):
    """Every sheet, each label where it prints: { sheet, start, pages: [[{
    cable, slot, x, y, width, height, texts }]], missing } - `cable` the
    label's place in `labels`, twice in a row; `missing` the names with a
    letter no font here prints."""
    sheet = sheet_by_id(sheet_id)
    n, first = per_page(sheet), start_slot(sheet, start)
    pages, missing = [], []
    labels = [_more_in(label, lang) for label in labels]
    for i, label in enumerate(labels):
        fitted = fit_label(label, sheet)
        whole = [clean(label.get('name'))] + [_line_text(line) for line in label.get('lines') or []]
        if any(font_for(t, False)[1] != t for t in whole):
            missing.append(clean(label.get('name')))
        for copy in range(PER_CABLE):
            at = first + i * PER_CABLE + copy
            while len(pages) <= at // n:
                pages.append([])
            box = slot_box(sheet, at % n)
            pages[at // n].append({'cable': i, 'slot': at % n, 'x': round(box[0], 3), 'y': round(box[1], 3),
                                   'width': round(box[2], 3), 'height': round(box[3], 3),
                                   'texts': _place(fitted, box)})
    return {
        'sheet': {'id': sheet['id'], 'per_page': n, 'page': [PAGE_W, PAGE_H], 'round': sheet['round'] * INCH,
                  'slots': [[round(v, 3) for v in slot_box(sheet, s)] for s in range(n)]},
        'start': first + 1, 'pages': pages, 'missing': missing,
    }


def render_pdf(labels, sheet_id, start=1, title='Cable labels', lang=i18n.SOURCE):
    """The sheets as a PDF: the labels' type and nothing else, no outline (a
    line printed on the cut shows every bit of drift). Its viewer is asked
    not to scale it."""
    from reportlab.pdfgen import canvas as pdf_canvas
    laid = lay_out(labels, sheet_id, start, lang)
    buf = io.BytesIO()
    c = pdf_canvas.Canvas(buf, pagesize=(PAGE_W, PAGE_H))
    c.setTitle(clean(title))
    c.setViewerPreference('PrintScaling', 'None')
    for page in laid['pages']:
        c.setFillColorRGB(0, 0, 0)
        for cell in page:
            for t in cell['texts']:
                draw_text(c, t['text'], t['x'], PAGE_H - t['y'], t['size'], t['bold'])
        c.showPage()
    c.save()
    return buf.getvalue(), laid


# ---- the spreadsheet ----------------------------------------------------------

# The headings are the names label software finds its fields by, so they are
# the same in every language.
CSV_COLUMNS = [('Name', 'name'), ('Screen', 'screen'), ('Length', 'length'), ('Type', 'type'),
               ('End 1', 'end1'), ('End 2', 'end2'), ('Kind', 'kind'), ('Note', 'note')]


def render_csv(labels):
    """The labels as a spreadsheet, a row a label, two to a cable. UTF-8 with
    a byte order mark, which Excel needs to read an accent."""
    out = io.StringIO()
    w = csv.writer(out, lineterminator='\r\n')
    w.writerow([head for head, _k in CSV_COLUMNS])
    for label in labels:
        for _ in range(PER_CABLE):
            w.writerow([clean(label.get(k)) for _h, k in CSV_COLUMNS])
    return b'\xef\xbb\xbf' + out.getvalue().encode('utf-8')

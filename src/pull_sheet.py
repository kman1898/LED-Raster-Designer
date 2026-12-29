"""The pull-sheet workbook: a FILLED COPY of the user's own template.

The user keeps a spreadsheet pull sheet (exported to xlsx and shipped,
scrubbed, as static/templates/pull-sheet-template.xlsx). Its shape is the
contract this module writes to, nothing is invented here:

  Pull Sheet   positions SIDE BY SIDE in 6-column blocks from column A
               (Gear | Length | Qty | Label | Notes | spacer): blocks
               at A, G, M, S, Y, AE. Row 5 holds the position name (the
               first two cells merged), row 6 the headers, rows 7-36 the
               data (30 rows). The fourth block (S) is the tan "NEW
               POSITION" copy-me block. B2 show, B3 engineer, E2 date, E3
               rev.
  GEAR LIST    A4:A… cable types, B4:B… lengths ("6'", "25'", "EA") - the
               source of both dropdowns on the Pull Sheet. The copy lists
               only the connectors the show uses (GEAR_CONNECTORS).
  Spares, TOTALS, calc (hidden)
               formula-built: calc scans the six blocks × rows 7-66 through
               INDIRECT() string literals, so SIX positions of SIXTY rows is
               the hard limit of the sheet, and the rows must be written IN
               PLACE - inserting rows would not move those literals.

openpyxl round-trips every formula (array formulas included), both data
validations, the merged cells, the freeze panes and the hidden calc tab;
what it drops is six empty drawing stubs and an empty threaded-comments
list, neither of which carries anything.

The copy's text wraps in every cell, its rows as tall as their text needs
(_wrap_workbook).

Three entry points:
  gear_list()                the GEAR LIST vocabulary (types, lengths) the
                             in-app editor's pickers draw from
  scrub_template(src, dst)   build the shipped template from a copy of the
                             user's sheet (data rows, show, engineer, rev
                             and date cleared; positions renamed)
  build_workbook(pull_list, meta) -> (bytes, warnings)
                             fill a copy of the template with the client's
                             pull list (app-pull-list.js buildPullList);
                             meta['cable_unit'] 'm' writes a meters show
                             (GEAR LIST lengths, READ ME, sort key);
                             meta['lang'] the language of its own words
                             (_translate_workbook)
"""
import copy
import datetime
import decimal
import io
import math
import os
import re
import sys

import i18n

BASE_DIR = getattr(sys, '_MEIPASS', os.path.dirname(os.path.abspath(__file__)))
TEMPLATE_PATH = os.path.join(BASE_DIR, 'static', 'templates', 'pull-sheet-template.xlsx')

XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

SHEET = 'Pull Sheet'
GEAR = 'GEAR LIST'
OVERFLOW = 'Overflow'

# The six blocks' first columns (1-based): A, G, M, S, Y, AE.
BLOCK_COLS = [1, 7, 13, 19, 25, 31]
BLOCK_WIDTH = 5            # Gear, Length, Qty, Label, Notes
BLOCK_STRIDE = 6           # plus the spacer column
TITLE_ROW = 5
HEADER_ROW = 6
FIRST_DATA_ROW = 7
LAST_DATA_ROW = 36         # the template's 30 rows
MAX_DATA_ROW = 66          # the calc tab scans to here and no further
MAX_POSITIONS = len(BLOCK_COLS)
TEMPLATE_BLOCK = 3         # index of the tan NEW POSITION block (S)
TEMPLATE_TITLE = 'NEW POSITION'
TEMPLATE_NOTE = '< copy to add a position >'
# (each word's translation is put in as the workbook is saved: _translate_workbook)
HEADERS = [i18n.say('Gear'), i18n.say('Length'), i18n.say('Qty'), i18n.say('Label'), i18n.say('Notes')]
POSITION = i18n.say('Position')

GEAR_TYPE_COL, GEAR_LENGTH_COL, GEAR_FIRST_ROW = 1, 2, 4
GEAR_TYPE_LAST_ROW, GEAR_LENGTH_LAST_ROW = 200, 60   # the validations' ranges

# A meters show (app-cable-units.js). The template is a feet sheet: its
# GEAR LIST lengths are a feet ladder (3' ... 1000'), its READ ME gives
# feet examples and its calc sort key strips only the foot mark, so "2 m"
# would sort with EA. A meters export rewrites those three in the copy;
# a feet export never touches them.
#
# The meters Length dropdown (the owner's ruling, 2026-10-16): these
# lengths, then EA, then any other length the show uses. A list of its own,
# NOT the long jumper's rounding ladder (app-cable-units.js
# JUMPER_STOCK_SHIPPED.m / the Preferences' jumperStockM), which stays as
# it is. The one source: GET /api/pull-sheet/gear-list serves it to the
# in-app editor's picker (app-pull-sheet-editor.js pullSheetVocabulary), so
# the editor offers what the workbook's dropdown does.
METER_GEAR_LENGTHS = [1, 2, 3, 5, 10, 15, 20, 25, 30, 50, 75, 100, 150, 200, 250, 300]
CALC = 'calc'
CALC_FIRST_ROW, CALC_LAST_ROW, CALC_SORTKEY_COL = 5, 364, 4
README = 'READ ME'
README_FEET_EXAMPLE = "(3', 10', 100')"
README_METER_EXAMPLE = '(1 m, 3 m, 10 m)'


def _openpyxl():
    import openpyxl  # noqa: F401  (imported lazily so the app boots without it)
    return openpyxl


def _col_letter(col):
    from openpyxl.utils import get_column_letter
    return get_column_letter(col)


def _style_of(cell):
    """A cell's style, detached from the cell (a snapshot must not follow
    later edits to the cell it was taken from)."""
    if not cell.has_style:
        return None
    return {
        'font': copy.copy(cell.font), 'fill': copy.copy(cell.fill),
        'border': copy.copy(cell.border), 'alignment': copy.copy(cell.alignment),
        'number_format': cell.number_format, 'protection': copy.copy(cell.protection),
    }


def _apply_style(style, dst):
    if not style:
        return
    dst.font = copy.copy(style['font'])
    dst.fill = copy.copy(style['fill'])
    dst.border = copy.copy(style['border'])
    dst.alignment = copy.copy(style['alignment'])
    dst.number_format = style['number_format']
    dst.protection = copy.copy(style['protection'])


def _copy_style(src, dst):
    _apply_style(_style_of(src), dst)


def _block_cells(ws, block, first_row, last_row):
    col0 = BLOCK_COLS[block]
    for r in range(first_row, last_row + 1):
        for c in range(col0, col0 + BLOCK_WIDTH):
            yield ws.cell(r, c)


# ── the shipped template ─────────────────────────────────────────────────

def scrub_template(src_path, dst_path):
    """Write the shipped template from a copy of the user's sheet: the three
    named positions' data rows cleared (styles kept), the positions renamed
    POSITION 1-3, show / engineer / rev / date blanked. Everything else -
    every tab, formula, validation, merge, freeze pane, the hidden calc
    state and the GEAR LIST vocabulary - is left exactly as it was. Running
    it over the shipped template again changes nothing."""
    wb = _openpyxl().load_workbook(src_path)
    ws = wb[SHEET]
    for block in range(TEMPLATE_BLOCK):
        for cell in _block_cells(ws, block, FIRST_DATA_ROW, LAST_DATA_ROW):
            cell.value = None
        ws.cell(TITLE_ROW, BLOCK_COLS[block]).value = f'POSITION {block + 1}'
    for ref in ('B2', 'B3', 'E2', 'E3'):
        ws[ref].value = None
    wb.save(dst_path)


# ── the filled copy ──────────────────────────────────────────────────────

def _positions(pull_list):
    out = []
    for p in (pull_list or {}).get('positions') or []:
        if not isinstance(p, dict):
            continue
        rows = []
        for r in p.get('rows') or []:
            if not isinstance(r, dict) or not str(r.get('type') or '').strip():
                continue
            try:
                qty = int(round(float(r.get('qty') or 0)))
            except (TypeError, ValueError):
                qty = 0
            if qty <= 0:
                continue
            rtype = str(r.get('type')).strip()
            notes = str(r.get('notes') or '')
            if r.get('added'):
                rtype = free_row_spelling(rtype)
                notes = free_row_notes_spelling(notes)
            rows.append({
                'type': rtype,
                'length': str(r.get('length') or '').strip(),
                'qty': qty,
                'label': str(r.get('label') or ''),
                'notes': notes,
            })
        out.append({'name': str(p.get('name') or '').strip() or 'Position', 'rows': rows})
    return out


def _gear_column(ws, col, last_row):
    """(values, next free row) for one GEAR LIST column."""
    values = []
    free = None
    for r in range(GEAR_FIRST_ROW, last_row + 1):
        v = ws.cell(r, col).value
        if v is None or str(v).strip() == '':
            if free is None:
                free = r
            continue
        values.append(str(v).strip())
    return values, free


def _add_gear(ws, col, last_row, wanted, warnings, what):
    """Append every `wanted` entry the column lacks, styled like the row
    above it, so the dropdowns accept what the sheet lists."""
    have, free = _gear_column(ws, col, last_row)
    have_set = set(have)
    for v in wanted:
        if not v or v in have_set:
            continue
        if free is None or free > last_row:
            warnings.append(
                i18n.say('GEAR LIST is full: "{entry}" was not added to the Length dropdown.', entry=v) if what == 'Length'
                else i18n.say('GEAR LIST is full: "{entry}" was not added to the Gear dropdown.', entry=v))
            continue
        cell = ws.cell(free, col)
        cell.value = v
        _copy_style(ws.cell(free - 1, col), cell)
        have_set.add(v)
        free += 1


def meter_text(n):
    """A meters length as every paper prints it (app-cable-units.js
    cableLengthText): whole numbers bare, else to the centimeter - "2 m",
    "7.62 m" - rounded half up as toFixed rounds."""
    v = float(n)
    if v.is_integer():
        return f'{int(v)} m'
    cm = decimal.Decimal(v).quantize(decimal.Decimal('0.01'), rounding=decimal.ROUND_HALF_UP)
    return f"{str(cm).rstrip('0').rstrip('.')} m"


def meter_gear_lengths():
    """The meters Length dropdown's own lengths as the sheet prints them
    ("1 m" ... "300 m")."""
    return [meter_text(n) for n in METER_GEAR_LENGTHS]


def _metric_gear_lengths(ws):
    """The GEAR LIST lengths of a meters show: METER_GEAR_LENGTHS, then
    whatever the template lists that is not feet (EA). The template's feet
    are dropped; the cells keep their styling."""
    have, _ = _gear_column(ws, GEAR_LENGTH_COL, GEAR_LENGTH_LAST_ROW)
    wanted = list(dict.fromkeys(meter_gear_lengths()
                                + [v for v in have if not v.endswith("'")]))
    for i, r in enumerate(range(GEAR_FIRST_ROW, GEAR_LENGTH_LAST_ROW + 1)):
        cell = ws.cell(r, GEAR_LENGTH_COL)
        if i < len(wanted):
            if cell.value is None and r > GEAR_FIRST_ROW:
                _copy_style(ws.cell(r - 1, GEAR_LENGTH_COL), cell)
            cell.value = wanted[i]
        elif cell.value is not None:
            cell.value = None


# The template is the user's own sheet, which spells TRUE1 "Tru-1" (and
# once "TRU-1"). The app writes TRUE1 on every surface (2026-10-21), so the
# GEAR LIST and the READ ME read the same word in the copy it hands out.
_OLD_TRUE1 = re.compile(r'\bTRU-1\b|\bTru-1\b')


def true1_spelling(text):
    """`text` with the template's old TRUE1 spelling replaced."""
    return _OLD_TRUE1.sub('TRUE1', text) if isinstance(text, str) else text


# The same sheet spells etherCON "Ether-con" ("Ether-con", "Ether-con
# Snake", "Ether-con Barrel"). The app writes the connector in use the way
# its maker does (2026-10-21), so the copy it hands out reads etherCON too.
_OLD_ETHERCON = re.compile(r'\bEther-con\b')


def connector_spelling(text):
    """`text` with the template's old TRUE1 and etherCON spellings
    replaced: "Tru-1 2fer" reads "TRUE1 2fer", "Ether-con Snake" reads
    "etherCON Snake"."""
    if not isinstance(text, str):
        return text
    return _OLD_ETHERCON.sub('etherCON', true1_spelling(text))


# A FREE ROW (one somebody typed on the pull sheet, `added`) from 1.5.2 or
# 1.5.3 may say "Tru-1", "TRU-1" or "True1", "Ether-con", or "... tail".
# The app reads it as TRUE1, etherCON and "... cable" (owner, 2026-10-22:
# "Rewrite to TRUE1 / etherCON"), and so does the copy: the new word counts
# as a connector in use and the old one never prints.
# (an old word glued to a plural "s" or a "-" is still the old word:
# "Tru-1s", "Ether-con-50" - 2026-10-23; a capital plural "TRU-1S", a
# plural then a "-" "Tru-1s-50", and a word after a "-" "Tru-1-to-Ether-
# con" too - 2026-10-23, round 6)
# Compiled with re.ASCII and JS's own whitespace so a word reads exactly as
# the app's _pullFreeRowWords reads it: \w in JS is ASCII-only, so
# "éTru-1" is rewritten on both (as "éTRUE1").
_JS_SPACE = '\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'
_S = '[' + _JS_SPACE + ']'
_NS = '[^' + _JS_SPACE + ']'
# a plural "s" is the connector's own and always lower case, whatever the
# row typed: "TRU-1S" reads "TRUE1s", as the maker spells the plural
_FREE_WORD_END = r'(?:([sS])(?!\w)|(?![\w-])|(?=-))'
_OLD_FREE_TRUE1 = re.compile(r'(?<!\w)(?:Tru-1|TRU-1|tru-1|True1|true1)' + _FREE_WORD_END, re.ASCII)
_OLD_FREE_ETHERCON = re.compile(r'(?<!\w)(?:Ether-con|ether-con|Ether-Con|ETHER-CON)' + _FREE_WORD_END,
                                re.ASCII)
# a "tail" and its plural ("Edison tails" reads "Edison cables")
_TAIL = r'(tail|Tail|TAIL)([sS]?)(?![\w-])'
_OLD_FREE_TAIL = re.compile(r'(?<![\w-])' + _TAIL, re.ASCII)
# "tail" is "cable" only on an ADAPTER (owner, 2026-10-22): a type with
# "→" in it, or "Edison tail" / "L6-20 tail". "Tail rope" stays as typed.
_OLD_FREE_ADAPTER = re.compile(r'→|->')
_OLD_FREE_PLUG_TAIL = re.compile(
    r'(?<![\w-])((?:Edison|EDISON|edison|L6-20|l6-20)' + _S + '+)' + _TAIL, re.ASCII)
# In NOTES, an arrow says nothing about the rest of the sentence: only the
# "tail" right after "→ <word>" is the adapter's (2026-10-23: "Tail rope
# for the Edison → TRUE1 tail" keeps its "Tail rope"), or right after the
# arrow itself ("Edison → tail", round 6) - tried first, so "-> Tail
# TAILS" reads "-> Cable TAILS", the word after the arrow its own (round 7).
_OLD_FREE_ARROW_TAIL = re.compile(
    r'((?:→|->)' + _S + '*(?:' + _NS + '+' + _S + '+)??)' + _TAIL, re.ASCII)
_FREE_NOTES_SPLIT = re.compile(r'( · |; |, )')


def _cable_word(tail, plural=''):
    word = {'TAIL': 'CABLE', 'Tail': 'Cable'}.get(tail, 'cable')
    return word + ('S' if plural == 'S' else 's' if plural else '')


def _connector_words(text):
    """The old TRUE1 and etherCON words in `text` rewritten, a plural "s"
    kept (lower case)."""
    text = _OLD_FREE_TRUE1.sub(lambda m: 'TRUE1' + ('s' if m.group(1) else ''), text)
    return _OLD_FREE_ETHERCON.sub(lambda m: 'etherCON' + ('s' if m.group(1) else ''), text)


def free_row_spelling(text):
    """A free row's type in the app's spelling: "Tru-1 Breakout" reads
    "TRUE1 Breakout", "Ether-con 50" reads "etherCON 50", "Edison → TRUE1
    tail" reads "Edison → TRUE1 cable"; "Tail rope" stays."""
    if not isinstance(text, str):
        return text
    text = _connector_words(text)
    if _OLD_FREE_ADAPTER.search(text):
        return _OLD_FREE_TAIL.sub(lambda m: _cable_word(m.group(1), m.group(2)), text)
    return _OLD_FREE_PLUG_TAIL.sub(lambda m: m.group(1) + _cable_word(m.group(2), m.group(3)), text)


def _free_note_piece(text):
    """One thing a free row's notes say, in the app's spelling: the old
    connector words, and "tail" (or "tails") only right after "→ <word>",
    right after the arrow itself, or after Edison / L6-20."""
    text = _connector_words(text)
    text = _OLD_FREE_ARROW_TAIL.sub(lambda m: m.group(1) + _cable_word(m.group(2), m.group(3)), text)
    return _OLD_FREE_PLUG_TAIL.sub(lambda m: m.group(1) + _cable_word(m.group(2), m.group(3)), text)


def free_row_notes_spelling(text):
    """A free row's notes in the app's spelling too (owner, 2026-10-22):
    each thing they say, between " · ", "; " and ", ", read the way a type
    is - except that an arrow turns only its own "tail" into "cable"."""
    if not isinstance(text, str):
        return text
    parts = _FREE_NOTES_SPLIT.split(text)
    return ''.join(p if i % 2 else _free_note_piece(p) for i, p in enumerate(parts))


# The connectors whose families the GEAR LIST lists only when the show uses
# them (owner, 2026-10-21): a powerCON / Cat6 show has no TRUE1 or etherCON
# entries, a show with both lists both. A template entry that names one of
# these connectors (the bare cable, its Breakout, 2fer, 3fer, Power Jump,
# Snake, Barrel, Extension, Coupler) is dropped from the copy unless every
# connector it names is one a written row names; an entry that names none
# (Multi, a processor, Shackle) always stays.
GEAR_CONNECTORS = ('TRUE1', 'powerCON', 'etherCON', 'Cat6')
_GEAR_CONNECTOR_RES = {c: re.compile(r'(?<![A-Za-z0-9])' + re.escape(c) + r'(?![A-Za-z0-9])', re.I)
                       for c in GEAR_CONNECTORS}


def gear_connectors(text):
    """The GEAR_CONNECTORS `text` names, whole words, case aside ("TRUE1
    2fer" names TRUE1; "Cat6A" names none)."""
    if not isinstance(text, str):
        return set()
    return {c for c, rx in _GEAR_CONNECTOR_RES.items() if rx.search(text)}


def _drop_unused_connectors(ws, used):
    """The GEAR LIST cable types without the template entries of connectors
    the show does not use (GEAR_CONNECTORS), the rest closed up in order so
    the dropdown has no gaps. The cells keep their styling."""
    have, _ = _gear_column(ws, GEAR_TYPE_COL, GEAR_TYPE_LAST_ROW)
    keep = [v for v in have if gear_connectors(v) <= used]
    if keep == have:
        return
    for i, r in enumerate(range(GEAR_FIRST_ROW, GEAR_TYPE_LAST_ROW + 1)):
        cell = ws.cell(r, GEAR_TYPE_COL)
        cell.value = keep[i] if i < len(keep) else None


# The template's own words use " - " as a dash (TOTALS' title, three READ
# ME lines). The app writes no dash that way (owner, 2026-10-23), so the
# copy it hands out reads them rewritten; the shipped template is left as
# it is. Only these exact phrases are rewritten, wherever one appears in a
# READ ME or TOTALS cell (a READ ME line ends with one, so the match is a
# substring, not the whole cell); any other " - " in a cell is the user's
# and stays.
TEMPLATE_DASH_TEXTS = {
    'TOTALS  -  SHOP PULL': 'TOTALS · SHOP PULL',
    'LED CABLE PULL SHEET  -  how it works': 'LED CABLE PULL SHEET: how it works',
}
TOTALS = 'TOTALS'
SPARES = 'Spares'

# THE READ ME'S SCRIPT (QA 1.7.0): the template's READ ME taught a menu a
# script added to the sheet - a script the app does not ship - and named
# the program it runs in. The copy drops every section about it (each
# heading below, through the blank row that ends it) and every line's
# pointer to it, and the line that said the totals sort with "no button
# needed" says what the sorting is, under a SORTING heading of its own.
# Matched on the template's own words, before any other rewrite (the
# meters examples, the dashes, Gear); the shipped template is left as it
# is.
README_SCRIPT_SECTIONS = ('ONE-CLICK BUTTONS', 'SORT GEAR LIST', 'SORT THE PULL SHEET')
README_SCRIPT_TEXTS = {
    ' Or use the one-click button - see APPS SCRIPT.': '',
    ' Or use the Apps Script button.': '',
    'TOTALS and Spares sort themselves automatically - no button needed there.':
        f'TOTALS and Spares sort themselves: gear A-Z, lengths by actual size {README_FEET_EXAMPLE} with EA last.',
}
README_SORT_LINE = 'TOTALS and Spares sort themselves:'
README_SORT_HEAD = 'SORTING'
README_TITLE_ROW = 2
README_FIRST_ROW = 4        # under the title (B2) and its blank row
README_COL = 2


def _readme_workbook(wb):
    """The copy's READ ME without the script it never ships
    (README_SCRIPT_SECTIONS, README_SCRIPT_TEXTS): its sections closed up,
    a blank row between two, each line keeping its own look."""
    if README not in wb.sheetnames:
        return
    ws = wb[README]
    last = max((r for r in range(README_FIRST_ROW, ws.max_row + 1)
                if ws.cell(r, README_COL).value not in (None, '')), default=0)
    if not last:
        return
    sections, cur = [], []
    for r in range(README_FIRST_ROW, last + 1):
        cell = ws.cell(r, README_COL)
        if cell.value in (None, ''):
            if cur:
                sections.append(cur)
                cur = []
            continue
        text = cell.value
        if isinstance(text, str):
            for old, new in README_SCRIPT_TEXTS.items():
                text = text.replace(old, new)
        cur.append((text, _style_of(cell), ws.row_dimensions[r].height))
    if cur:
        sections.append(cur)
    head = next((s[0] for s in sections if s and s[0][1] and s[0][1]['font'].b), None)
    kept = []
    for s in sections:
        first = s[0][0]
        if isinstance(first, str) and first.startswith(README_SCRIPT_SECTIONS):
            continue
        if head and isinstance(first, str) and first.startswith(README_SORT_LINE):
            s = [(README_SORT_HEAD, head[1], head[2])] + s
        kept.append(s)
    blank = _style_of(ws.cell(last + 1, README_COL))
    for r in range(README_FIRST_ROW, last + 1):
        ws.cell(r, README_COL).value = None
        _apply_style(blank, ws.cell(r, README_COL))
    r = README_FIRST_ROW
    for k, s in enumerate(kept):
        if k:
            r += 1
        for text, style, height in s:
            cell = ws.cell(r, README_COL)
            cell.value = text
            _apply_style(style, cell)
            if height is not None:
                ws.row_dimensions[r].height = height
            r += 1

# Words in the template that are its author's note to himself, not the
# app's (QA round 3, 2026-11-03: the TOTALS reconciliation note ended
# "Tell me and I'll extend it."). The copy drops them; the shipped
# template is left as it is, as with the dashes above.
TEMPLATE_NOTE_TEXTS = {
    " Tell me and I'll extend it.": '',
}


def note_spelling(text):
    """`text` with each TEMPLATE_NOTE_TEXTS phrase in it rewritten."""
    if not isinstance(text, str):
        return text
    for old, new in TEMPLATE_NOTE_TEXTS.items():
        text = text.replace(old, new)
    return text

# A pull list holds every piece of gear: cables, distros, boxes and cards
# (owner, 2026-11-02). The template names its first column "Cable Type"
# and itself a "CABLE PULL SHEET"; the copy the app hands out says Gear
# instead, and the shipped template is left as it is. No formula, name or
# validation finds a column by its header text (calc, TOTALS and Spares
# read fixed cells through INDIRECT() literals), so renaming a header
# moves nothing.
#   TEMPLATE_GEAR_HEADERS   whole header cells: the Pull Sheet's header
#                           row, Spares' and TOTALS' header rows, the GEAR
#                           LIST's column A head
#   TEMPLATE_GEAR_TEXTS     phrases inside a READ ME, TOTALS or GEAR LIST
#                           cell (after dash_spelling)
TEMPLATE_GEAR_HEADERS = {'Cable Type': 'Gear', 'Cable Types': 'Gear'}
TEMPLATE_GEAR_TEXTS = {
    'LED CABLE PULL SHEET': 'LED GEAR PULL SHEET',
    "type a new cable under 'Cable Types'": "type new gear under 'Gear'",
    'Type a new cable in column A': 'Type new gear in column A',
    'Only lists cables you actually have.': 'Only lists gear you actually have.',
    'Type any cable + length': 'Type any gear + length',
    'The same cable across positions merges': 'The same gear across positions merges',
    '>120 unique cables': 'more than 120 different kinds of gear',
}
SPARES_HEADER_ROW, TOTALS_HEADER_ROW, GEAR_HEADER_ROW = 5, 4, 3


def gear_spelling(text):
    """`text` with each TEMPLATE_GEAR_TEXTS phrase in it rewritten,
    wherever it appears in the text; anything else is left alone."""
    if not isinstance(text, str):
        return text
    for old, new in TEMPLATE_GEAR_TEXTS.items():
        text = text.replace(old, new)
    return text


def _gear_header(cell):
    if isinstance(cell.value, str) and cell.value in TEMPLATE_GEAR_HEADERS:
        cell.value = TEMPLATE_GEAR_HEADERS[cell.value]


def _gear_workbook(wb):
    """The copy's headers and the READ ME, TOTALS and GEAR LIST text say
    Gear where the template says Cable Type (TEMPLATE_GEAR_HEADERS,
    gear_spelling). Runs after _true1_workbook."""
    ws = wb[SHEET]
    for col in BLOCK_COLS:
        _gear_header(ws.cell(HEADER_ROW, col))
    for name, row in ((SPARES, SPARES_HEADER_ROW), (TOTALS, TOTALS_HEADER_ROW),
                      (GEAR, GEAR_HEADER_ROW)):
        if name in wb.sheetnames:
            for cell in wb[name][row]:
                _gear_header(cell)
    for name in (README, TOTALS, GEAR):
        if name not in wb.sheetnames:
            continue
        # the GEAR LIST's own words sit above its vocabulary, never in it
        last = GEAR_FIRST_ROW - 1 if name == GEAR else None
        for row in wb[name].iter_rows(max_row=last):
            for cell in row:
                if isinstance(cell.value, str) and not cell.value.startswith('='):
                    cell.value = gear_spelling(cell.value)


def dash_spelling(text):
    """`text` with each TEMPLATE_DASH_TEXTS phrase in it rewritten,
    wherever it appears in the text; any other " - " is left alone."""
    if not isinstance(text, str) or ' - ' not in text:
        return text
    for old, new in TEMPLATE_DASH_TEXTS.items():
        text = text.replace(old, new)
    return text


def _true1_workbook(wb):
    """The GEAR LIST cable types and the READ ME in the app's spelling
    (connector_spelling), and the READ ME's and TOTALS' text without the
    template's " - " dashes (dash_spelling)."""
    gear = wb[GEAR]
    for r in range(GEAR_FIRST_ROW, GEAR_TYPE_LAST_ROW + 1):
        cell = gear.cell(r, GEAR_TYPE_COL)
        cell.value = connector_spelling(cell.value)
    if README in wb.sheetnames:
        for row in wb[README].iter_rows():
            for cell in row:
                cell.value = dash_spelling(connector_spelling(cell.value))
    if TOTALS in wb.sheetnames:
        for row in wb[TOTALS].iter_rows():
            for cell in row:
                if isinstance(cell.value, str) and not cell.value.startswith('='):
                    cell.value = note_spelling(dash_spelling(cell.value))


def _sort_keys(row):
    """(feet, meters) length sort key of one calc row. The feet one is the
    template's own: the length with its foot mark stripped, as six digits
    (blank 0, anything else - EA - 999999). The meters one strips " m" too
    (case and spaces aside) and counts centimeters, so 1.5 m sorts before
    2 m (six digits rounded it to a whole number)."""
    length = f'MID($A{row},FIND("|",$A{row})+1,50)'
    feet = (f'TEXT(IF(SUBSTITUTE({length},"\'","")="",0,'
            f'IFERROR(VALUE(SUBSTITUTE({length},"\'","")),999999)),"000000")')
    key = f'TRIM(SUBSTITUTE(SUBSTITUTE(LOWER({length}),"\'",""),"m",""))'
    meters = f'TEXT(IF({key}="",0,IFERROR(VALUE({key})*100,99999999)),"00000000")'
    return feet, meters


def _metric_workbook(wb):
    """A meters show's copy: GEAR LIST lengths, the READ ME's examples and
    the calc tab's sort key in meters."""
    _metric_gear_lengths(wb[GEAR])
    if README in wb.sheetnames:
        for row in wb[README].iter_rows():
            for cell in row:
                if isinstance(cell.value, str) and README_FEET_EXAMPLE in cell.value:
                    cell.value = cell.value.replace(README_FEET_EXAMPLE, README_METER_EXAMPLE)
    if CALC in wb.sheetnames:
        calc = wb[CALC]
        for r in range(CALC_FIRST_ROW, CALC_LAST_ROW + 1):
            cell = calc.cell(r, CALC_SORTKEY_COL)
            feet, meters = _sort_keys(r)
            if isinstance(cell.value, str) and feet in cell.value:
                cell.value = cell.value.replace(feet, meters, 1)


def _extend_validations(ws, last_row, used_blocks):
    """Re-aim both dropdown validations at rows 7..last_row of every block
    in use (the template names A/G/M/S only, and rows to 36)."""
    from openpyxl.worksheet.cell_range import MultiCellRange
    for dv in ws.data_validations.dataValidation:
        cols = sorted({rng.min_col for rng in dv.sqref.ranges})
        if not cols:
            continue
        offset = cols[0] - BLOCK_COLS[0]      # 0 for the type column, 1 for length
        if offset not in (0, 1):
            continue
        refs = []
        for block in range(MAX_POSITIONS):
            if block not in used_blocks and block > TEMPLATE_BLOCK:
                continue
            col = _col_letter(BLOCK_COLS[block] + offset)
            refs.append(f'{col}{FIRST_DATA_ROW}:{col}{last_row}')
        dv.sqref = MultiCellRange(' '.join(refs))


def _extend_rows(ws, last_row, blocks):
    """Carry the data-row styling down to `last_row` for the given blocks -
    the in-place equivalent of the READ ME's "insert rows to all positions"
    (the calc tab already scans to row 66)."""
    if last_row <= LAST_DATA_ROW:
        return
    for block in blocks:
        col0 = BLOCK_COLS[block]
        for r in range(LAST_DATA_ROW + 1, last_row + 1):
            for c in range(col0, col0 + BLOCK_WIDTH):
                _copy_style(ws.cell(LAST_DATA_ROW, c), ws.cell(r, c))
            if ws.row_dimensions[LAST_DATA_ROW].height:
                ws.row_dimensions[r].height = ws.row_dimensions[LAST_DATA_ROW].height


def _snapshot_block(ws, block, last_row):
    """Styles, values, merges and widths of one block, for cloning."""
    col0 = BLOCK_COLS[block]
    cells = {}
    for r in range(TITLE_ROW, last_row + 1):
        for c in range(col0, col0 + BLOCK_STRIDE):
            src = ws.cell(r, c)
            cells[(r, c - col0)] = (src.value, _style_of(src))
    merges = []
    for rng in list(ws.merged_cells.ranges):
        if rng.min_row == TITLE_ROW and col0 <= rng.min_col < col0 + BLOCK_STRIDE:
            merges.append((rng.min_col - col0, rng.max_col - col0))
    widths = {}
    for c in range(col0, col0 + BLOCK_STRIDE):
        dim = ws.column_dimensions.get(_col_letter(c))
        widths[c - col0] = dim.width if dim is not None else None
    return {'cells': cells, 'merges': merges, 'widths': widths}


def _clone_block(ws, snapshot, block, last_row, with_values):
    col0 = BLOCK_COLS[block]
    for (r, dc), (value, style) in snapshot['cells'].items():
        if r > last_row:
            continue
        dst = ws.cell(r, col0 + dc)
        _apply_style(style, dst)
        if with_values:
            dst.value = value
    for (dc0, dc1) in snapshot['merges']:
        ws.merge_cells(start_row=TITLE_ROW, start_column=col0 + dc0,
                       end_row=TITLE_ROW, end_column=col0 + dc1)
    for dc, width in snapshot['widths'].items():
        if width:
            ws.column_dimensions[_col_letter(col0 + dc)].width = width
    for c in range(col0, col0 + BLOCK_WIDTH):
        ws.cell(HEADER_ROW, c).value = HEADERS[c - col0]


def _style_title(ws, block, used_snapshot):
    """A used block's title row reads like the first position's (blue,
    white), never the tan copy-me look."""
    col0 = BLOCK_COLS[block]
    for dc in range(BLOCK_WIDTH):
        _, style = used_snapshot['cells'][(TITLE_ROW, dc)]
        _apply_style(style, ws.cell(TITLE_ROW, col0 + dc))
    ws.cell(TITLE_ROW, col0 + 2).value = None      # the copy-me note's cell


# ── wrapped text and row heights ─────────────────────────────────────────
#
# Text wraps in every cell people read or type into, and no row cuts it off
# (owner, 2026-12-15: "in the excel exports we need to make sure text is set
# to wrapping"). Done on the filled copy, so any template reads the same.
# Excel sizes a row to its wrapped text only while nobody has fixed the
# row's height, and the template fixes all of them, so:
#   * a row with text is given a height that holds its tallest cell,
#     WITHOUT the mark that fixes it (_AutoHeightRow): it opens right, and
#     Excel sizes it again the moment somebody types in it;
#   * an empty row is given none, so it grows as it is typed into;
#   * a title row, where cells are merged (Excel never sizes a row by a
#     merged cell), keeps its height, fixed, taller where its text needs it;
#   * a TOTALS or Spares row takes its name from a formula, and Excel does
#     not size a row again when a formula's answer changes. Their Gear and
#     Length columns are as wide as the longest entry on the GEAR LIST, so
#     any name fits one line; past GEAR_COL_MAX every row is as tall as the
#     longest name needs.
LABEL_COL_MAX = 35          # a Label column grows to this and no further
GEAR_COL_MAX = 60
LENGTH_COL_MAX = 16
EXCEL_MAX_ROW_HEIGHT = 409
# Arial's character widths, in thousandths of the font's size, by width; a
# character not here counts as a whole em. Bold runs wider.
_ARIAL = {w: s for w, s in (
    (191, "'"), (222, 'ijl'), (260, '|'), (278, ' !,./:;I[\\]ft'), (333, '()-`r·'), (334, '{}'),
    (355, '"'), (389, '*'), (469, '^'), (500, 'Jckvsxyz'),
    (556, '#$0123456789?L_abdeghnopqu–'), (584, '+<=>~'), (611, 'FTZ'), (667, '&ABEKPSVXY'),
    (722, 'CDHNRUw'), (778, 'GOQ'), (833, 'Mm'), (889, '%'), (944, 'W'), (1015, '@'))}
_CHAR_WIDTHS = {ch: w for w, chars in _ARIAL.items() for ch in chars}
_WIDTH_MARGIN = 1.06        # a screen's own rounding; tall rather than cut
_BOLD = 1.15


def _text_px(text, size, bold=False):
    """The width of `text` on one line, in pixels, erring wide."""
    units = sum(_CHAR_WIDTHS.get(ch, 1000) for ch in text)
    return units / 1000 * size * 96 / 72 * (_BOLD if bold else 1) * _WIDTH_MARGIN


def _col_px(width):
    """The pixels a column `width` characters wide leaves its text."""
    return max(8, width * 7 - 5)


def _wrapped_lines(text, px, size, bold=False):
    """How many lines `text` takes wrapped at its spaces in `px` pixels; a
    word wider than that is broken across lines, as Excel breaks it."""
    space = _text_px(' ', size, bold)
    lines = 0
    for para in str(text).splitlines() or ['']:
        lines += 1
        x = 0
        for word in para.split(' '):
            w = _text_px(word, size, bold)
            if x and x + space + w <= px:
                x += space + w
                continue
            if x:
                lines += 1
            x = w
            if w > px:
                x = 0
                for ch in word:
                    cw = _text_px(ch, size, bold)
                    if x and x + cw > px:
                        lines += 1
                        x = 0
                    x += cw
    return lines


def _lines_height(lines, size):
    """The points `lines` lines of a font `size` take, in Excel's steps of
    three quarters of a point."""
    return min(EXCEL_MAX_ROW_HEIGHT, math.ceil(lines * size * 1.36 / 0.75) * 0.75)


def _shown_text(cell):
    """The words a cell shows, for sizing: '' for a blank cell, a formula,
    and a number or a date, which Excel never wraps."""
    v = cell.value
    return v if isinstance(v, str) and not v.startswith('=') else ''


def _auto_height_row(ws, row, height):
    """Give `row` a height Excel is free to change: openpyxl marks every
    height it writes as fixed by hand."""
    from openpyxl.worksheet.dimensions import RowDimension

    class _AutoHeightRow(RowDimension):
        customHeight = False

    ws.row_dimensions[row] = _AutoHeightRow(ws, index=row, ht=height)


def _col_width(ws, col):
    """A column's width in characters. A run of equal columns is stored
    once, under its first."""
    for dim in ws.column_dimensions.values():
        if dim.width and (dim.min or 0) <= col <= (dim.max or 0):
            return dim.width
    dim = ws.column_dimensions.get(_col_letter(col))
    return dim.width if dim is not None and dim.width else (ws.sheet_format.defaultColWidth or 8.43)


def _widen(ws, col, texts, size, limit, bold=False):
    """Make a column wide enough for the longest of `texts` on one line, up
    to `limit`; never narrower than it is."""
    need = max([_text_px(t, size, bold) for t in texts] or [0])
    width = min(limit, math.ceil((need + 5) / 7 * 4) / 4)
    if width > _col_width(ws, col):
        ws.column_dimensions[_col_letter(col)].width = width


def _wrap_cells(ws, rows, cols):
    """Wrap every cell of `rows` x `cols`, its own alignment kept."""
    seen = {}
    for r in rows:
        for c in cols:
            cell = ws.cell(r, c)
            key = cell._style.alignmentId if cell.has_style else None
            if key not in seen:
                al = copy.copy(cell.alignment)
                al.wrap_text = True
                seen[key] = al
            cell.alignment = seen[key]


def _fit_rows(ws, title_rows, last_row, cols):
    """Wrap rows 1..last_row and size them: rows 1..title_rows fixed, at
    the template's height or taller, the rest for Excel to size."""
    _wrap_cells(ws, range(1, last_row + 1), cols)
    ws.sheet_format.customHeight = None
    floors = {r: ws.row_dimensions[r].height or 15 for r in range(1, title_rows + 1)}
    for r in [r for r, dim in ws.row_dimensions.items() if dim.height is not None]:
        ws.row_dimensions[r].height = None
    spans = {(m.min_row, m.min_col): m for m in ws.merged_cells.ranges}
    for r in range(1, last_row + 1):
        need = 0
        for c in cols:
            cell = ws.cell(r, c)
            text = _shown_text(cell)
            if not text:
                continue
            m = spans.get((r, c))
            wide = range(m.min_col, m.max_col + 1) if m else [c]
            px = _col_px(sum(_col_width(ws, k) for k in wide))
            size, bold = cell.font.sz or 11, bool(cell.font.b)
            need = max(need, _lines_height(_wrapped_lines(text, px, size, bold), size))
        if r <= title_rows:
            ws.row_dimensions[r].height = max(floors[r], need)
        elif need:
            _auto_height_row(ws, r, max(need, 15))


def _merge_note(ws, row, last_col):
    """A line of words over a table runs across its columns, as it read
    before it wrapped."""
    if not any(row in range(m.min_row, m.max_row + 1) for m in ws.merged_cells.ranges):
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=last_col)


def _wrap_workbook(wb, last_row):
    """Wrap every tab and size its rows (the notes above). `last_row` is
    the Pull Sheet's last row in use."""
    ws = wb[SHEET]
    for col in BLOCK_COLS:
        rows = range(FIRST_DATA_ROW, last_row + 1)
        _widen(ws, col + 1, [ws.cell(HEADER_ROW, col + 1).value or HEADERS[1]], 11, LENGTH_COL_MAX, bold=True)
        _widen(ws, col + 1, [_shown_text(ws.cell(r, col + 1)) for r in rows], 11, LENGTH_COL_MAX)
        _widen(ws, col + 3, [_shown_text(ws.cell(r, col + 3)) for r in rows], 11, LABEL_COL_MAX)
    cols = [c for col in BLOCK_COLS for c in range(col, col + BLOCK_WIDTH)]
    _fit_rows(ws, HEADER_ROW, MAX_DATA_ROW, cols)

    gear = wb[GEAR]
    names = _gear_column(gear, GEAR_TYPE_COL, GEAR_TYPE_LAST_ROW)[0]
    lengths = _gear_column(gear, GEAR_LENGTH_COL, GEAR_LENGTH_LAST_ROW)[0]
    _widen(gear, GEAR_TYPE_COL, names, 11, GEAR_COL_MAX)
    _widen(gear, GEAR_LENGTH_COL, lengths, 11, LENGTH_COL_MAX)
    _fit_rows(gear, GEAR_HEADER_ROW, GEAR_TYPE_LAST_ROW, [GEAR_TYPE_COL, GEAR_LENGTH_COL])

    for name, head, width in ((TOTALS, TOTALS_HEADER_ROW, 5), (SPARES, SPARES_HEADER_ROW, 4)):
        if name not in wb.sheetnames:
            continue
        ws = wb[name]
        _widen(ws, 1, names, 11, GEAR_COL_MAX)
        _widen(ws, 2, lengths, 11, LENGTH_COL_MAX)
        last = max((r for r in range(1, ws.max_row + 1) if ws.cell(r, 1).value not in (None, '')), default=head)
        # (a label with its figures beside it is no note: merged, it would
        # take them with it)
        notes = [r for r in range(2, last + 1)
                 if all(ws.cell(r, c).value in (None, '') for c in range(2, width + 1))
                 and _text_px(_shown_text(ws.cell(r, 1)), ws.cell(r, 1).font.sz or 11) > _col_px(_col_width(ws, 1))]
        for r in notes:
            _merge_note(ws, r, width)
        _fit_rows(ws, head, last, range(1, width + 1))
        tall = max(_lines_height(_wrapped_lines(t, _col_px(_col_width(ws, c)), 11), 11)
                   for c, texts in ((1, names), (2, lengths)) for t in [*texts, 'x'])
        for r in range(head + 1, last + 1):
            if tall > 15 and str(ws.cell(r, 1).value or '').startswith('='):
                ws.row_dimensions[r].height = tall

    if README in wb.sheetnames:
        ws = wb[README]
        last = max((r for r in range(1, ws.max_row + 1)
                    if ws.cell(r, README_COL).value not in (None, '')), default=README_TITLE_ROW)
        _fit_rows(ws, README_TITLE_ROW, last, [README_COL])
    if OVERFLOW in wb.sheetnames:
        ws = wb[OVERFLOW]
        _fit_rows(ws, 1, ws.max_row, range(1, ws.max_column + 1))


# THE WORKBOOK'S OWN WORDS, as the copy ends up saying them in English (the
# template's, after every rewrite above), for the translators' list: each is
# put into the paper's language as the workbook is saved. The tabs' names
# stay English, here and in every translation: the formulas use them. A READ
# ME line that runs on over several rows is one text (_readme_texts).
WORKBOOK_TEXTS = (
    i18n.say('LED PULL SHEET'), i18n.say('SHOW:'), i18n.say('DATE:'), i18n.say('ENGINEER:'), i18n.say('REV:'),
    i18n.say('NEW POSITION'), i18n.say('< copy to add a position >'),
    i18n.say('SPARES'), i18n.say('SPARE %:'), i18n.say('Needed'), i18n.say('Spares'), i18n.say('TOTAL SPARES'),
    i18n.say('Auto-built from the Pull Sheet. Only shows what you actually have. Rounded up.'),
    i18n.say('< change this, everything updates'),
    i18n.say('TOTALS · SHOP PULL'), i18n.say('TOTAL'), i18n.say('GRAND TOTAL'),
    i18n.say('Builds itself from every position on the Pull Sheet. Only lists gear you actually have. '
             'Spares = qty x spare %.'),
    i18n.say('RECONCILIATION'), i18n.say('All Pull Sheet qty'), i18n.say('Captured above'),
    i18n.say('Missed (should be 0)'),
    i18n.say('If not 0, a position sits past the scanned columns/rows, or you have more than 120 different kinds of gear.'),
    i18n.say('GEAR LIST'), i18n.say('Lengths'),
    i18n.say('Add gear here. Type new gear in column A or a length in column B and it shows up in the '
             'Pull Sheet dropdowns automatically.'),
    i18n.say('LED GEAR PULL SHEET: how it works'),
    i18n.say('LAYOUT'),
    i18n.say('Positions sit SIDE BY SIDE across the sheet (first three, then the tan copy-me block).'),
    i18n.say('Scroll right for more room instead of down. All positions share the same rows.'),
    i18n.say('DYNAMIC'),
    i18n.say('TOTALS and Spares build themselves from every position. Type any gear + length + qty and it appears; '
             'delete it and it drops off. The same gear across positions merges to one line.'),
    i18n.say('ADD / CHANGE GEAR IN THE DROPDOWNS'),
    i18n.say("GEAR LIST tab: type new gear under 'Gear' or a length under 'Lengths'. It shows up in the Pull Sheet "
             'dropdowns right away. Dropdowns only warn, never block.'),
    i18n.say('ADD MORE ROWS'),
    i18n.say('Each position has 30 rows. Need more? Select some data-row numbers, right-click > Insert N rows. '
             'Because positions share rows, this adds rows to ALL of them at once (blanks are ignored in the totals).'),
    i18n.say('ADD A POSITION'),
    i18n.say("Copy the whole tan 'NEW POSITION' block and paste it in the empty columns to its right, "
             'then rename the title.'),
    i18n.say('Set SPARE % at the top of the Spares tab. Spares = qty x that %, rounded UP.'),
    i18n.say('SORTING'),
    i18n.say("TOTALS and Spares sort themselves: gear A-Z, lengths by actual size (3', 10', 100') with EA last."),
    i18n.say('TOTALS and Spares sort themselves: gear A-Z, lengths by actual size (1 m, 3 m, 10 m) with EA last.'),
)
# An empty block's own title, "POSITION 2"
EMPTY_TITLE = i18n.say('POSITION {n}')
EMPTY_TITLE_RE = re.compile(r'POSITION (\d+)$')


def _readme_texts(ws):
    """The READ ME's lines from README_FIRST_ROW down, [text, style, rows]:
    a line that runs on into the next rows is one, a blank row [None, style, 1]."""
    out = []
    last = max((r for r in range(1, ws.max_row + 1)
                if ws.cell(r, README_COL).value not in (None, '')), default=0)
    for r in range(README_FIRST_ROW, last + 1):
        cell = ws.cell(r, README_COL)
        before = out[-1] if out else None
        if (cell.value and before and before[0] and not cell.font.b and not before[1]['font'].b
                and not before[0].endswith('.')):
            before[0] += f' {cell.value}'
            before[2] += 1
        else:
            out.append([cell.value or None, _style_of(cell), 1])
    return out


# The date as each language writes it, its month a word or marked as one; the
# number in front names the language, so any Excel spells the month in it.
DATE_FORMATS = {
    'es': '[$-40A]d mmm yyyy', 'fr': '[$-40C]d mmm yyyy', 'de': '[$-407]d. mmm yyyy',
    'pt-BR': '[$-416]d mmm yyyy', 'it': '[$-410]d mmm yyyy',
    'ja': 'yyyy"年"m"月"d"日"', 'zh-CN': 'yyyy"年"m"月"d"日"', 'ko': 'yyyy"년" m"월" d"일"',
}


def _translate_workbook(wb, lang, placed):
    """The workbook's own words in LANG (WORKBOOK_TEXTS, HEADERS, POSITION),
    each in the cells this module or the template puts them in: the rows, the
    first PLACED blocks' titles and the head of the sheet are the show's, and
    the tabs' names stay."""
    if lang == i18n.SOURCE:
        return

    def put(cells):
        for cell in cells:
            v = cell.value
            if not isinstance(v, str) or v.startswith('='):
                continue
            empty = EMPTY_TITLE_RE.match(v)
            cell.value = i18n.t(EMPTY_TITLE, lang, n=empty.group(1)) if empty else i18n.t(v, lang)

    ws = wb[SHEET]
    put([ws[ref] for ref in ('A1', 'A2', 'D2', 'A3', 'D3')])
    put(ws[HEADER_ROW])
    put(ws.cell(TITLE_ROW, col + dc) for col in BLOCK_COLS[placed:] for dc in range(BLOCK_WIDTH))
    if OVERFLOW in wb.sheetnames:
        put(wb[OVERFLOW][1])
    for name in (SPARES, TOTALS):
        if name in wb.sheetnames:
            for row in wb[name].iter_rows():
                put(row)
    put(cell for row in wb[GEAR].iter_rows(max_row=GEAR_FIRST_ROW - 1) for cell in row)
    if README in wb.sheetnames:
        ws = wb[README]
        put([ws.cell(README_TITLE_ROW, README_COL)])
        lines = _readme_texts(ws)
        blank = _style_of(ws.cell(README_FIRST_ROW + sum(n for _t, _s, n in lines), README_COL))
        rows = [(text and i18n.t(text, lang), style) for text, style, _n in lines]
        rows += [(None, blank)] * (sum(n for _t, _s, n in lines) - len(rows))
        for r, (text, style) in enumerate(rows, README_FIRST_ROW):
            cell = ws.cell(r, README_COL)
            cell.value = text
            _apply_style(style, cell)


def build_workbook(pull_list, meta=None, template_path=TEMPLATE_PATH):
    """Fill a copy of the template. Returns (xlsx bytes, warnings)."""
    openpyxl = _openpyxl()
    meta = meta or {}
    warnings = []
    wb = openpyxl.load_workbook(template_path)
    ws = wb[SHEET]
    gear = wb[GEAR]

    # Header cells: show, engineer, rev, date (a real date so the sheet's
    # own formatting applies; the display text is what the client shows).
    ws['B2'].value = str(meta.get('project_name') or '').strip() or None
    ws['B3'].value = str(meta.get('engineer') or '').strip() or None
    rev = meta.get('rev')
    ws['E3'].value = (str(rev).strip() or None) if rev is not None else None
    date_iso = str(meta.get('date_iso') or '').strip()
    try:
        ws['E2'].value = datetime.date.fromisoformat(date_iso)
        ws['E2'].number_format = DATE_FORMATS.get(meta.get('lang'), 'mmm d, yyyy')
    except ValueError:
        ws['E2'].value = str(meta.get('date') or '').strip() or None

    positions = _positions(pull_list)
    placed = positions[:MAX_POSITIONS]
    overflow_positions = positions[MAX_POSITIONS:]
    used_blocks = set(range(len(placed)))

    # Rows per block: the template's 30, grown in place to the calc tab's
    # 60 when a position needs more; anything past 60 overflows.
    max_rows = max([len(p['rows']) for p in placed] or [0])
    room = MAX_DATA_ROW - FIRST_DATA_ROW + 1
    last_row = min(MAX_DATA_ROW, max(LAST_DATA_ROW, FIRST_DATA_ROW + max_rows - 1))

    first_snapshot = _snapshot_block(ws, 0, LAST_DATA_ROW)
    template_snapshot = _snapshot_block(ws, TEMPLATE_BLOCK, LAST_DATA_ROW)

    # The template keeps the S block's columns, and the spacer before it,
    # hidden: a position placed there has to be seen.
    if TEMPLATE_BLOCK in used_blocks:
        for c in range(BLOCK_COLS[TEMPLATE_BLOCK] - 1, BLOCK_COLS[TEMPLATE_BLOCK] + BLOCK_WIDTH):
            dim = ws.column_dimensions.get(_col_letter(c))
            if dim is not None:
                dim.hidden = False

    # Blocks Y and AE carry no styling in the template: clone the S block's.
    for block in used_blocks:
        if block > TEMPLATE_BLOCK:
            _clone_block(ws, template_snapshot, block, LAST_DATA_ROW, with_values=False)
    # A used S block (or a used Y/AE) is a position, not the copy-me block.
    for block in used_blocks:
        if block >= TEMPLATE_BLOCK:
            _style_title(ws, block, first_snapshot)
    # The copy-me block moves to the next free block, if there is one.
    next_free = len(placed)
    if TEMPLATE_BLOCK in used_blocks and next_free < MAX_POSITIONS:
        _clone_block(ws, template_snapshot, next_free, LAST_DATA_ROW, with_values=True)
        col0 = BLOCK_COLS[next_free]
        ws.cell(TITLE_ROW, col0).value = TEMPLATE_TITLE
        ws.cell(TITLE_ROW, col0 + 2).value = TEMPLATE_NOTE
        c0, c1 = _col_letter(col0), _col_letter(col0 + BLOCK_WIDTH - 1)
        ref = f"'{SHEET}'!${c0}${TITLE_ROW}:${c1}${LAST_DATA_ROW}"
        from openpyxl.workbook.defined_name import DefinedName
        try:
            del wb.defined_names['NEW_BLOCK_TEMPLATE']
        except KeyError:
            pass
        wb.defined_names['NEW_BLOCK_TEMPLATE'] = DefinedName('NEW_BLOCK_TEMPLATE', attr_text=ref)
        used_blocks_for_rows = used_blocks | {next_free}
    else:
        used_blocks_for_rows = used_blocks | ({TEMPLATE_BLOCK} if TEMPLATE_BLOCK not in used_blocks else set())

    _extend_rows(ws, last_row, sorted(used_blocks_for_rows))
    _extend_validations(ws, last_row, used_blocks_for_rows)

    # The rows themselves.
    overflow_rows = []       # (position name, row)
    types, lengths = [], []
    for block, pos in enumerate(placed):
        col0 = BLOCK_COLS[block]
        ws.cell(TITLE_ROW, col0).value = pos['name']
        for i, r in enumerate(pos['rows']):
            if i >= room:
                overflow_rows.append((pos['name'], r))
                continue
            row = FIRST_DATA_ROW + i
            ws.cell(row, col0).value = r['type']
            ws.cell(row, col0 + 1).value = r['length'] or None
            ws.cell(row, col0 + 2).value = r['qty']
            ws.cell(row, col0 + 3).value = r['label'] or None
            ws.cell(row, col0 + 4).value = r['notes'] or None
            types.append(r['type'])
            if r['length']:
                lengths.append(r['length'])
    for pos in overflow_positions:
        for r in pos['rows']:
            overflow_rows.append((pos['name'], r))

    # A meters show's GEAR LIST, READ ME and sort key; then anything the
    # GEAR LIST lacks, so the dropdowns accept what was written.
    _readme_workbook(wb)
    if meta.get('cable_unit') == 'm':
        _metric_workbook(wb)
    _true1_workbook(wb)
    _gear_workbook(wb)
    used = set()
    for pos in positions:
        for r in pos['rows']:
            used |= gear_connectors(r['type'])
    _drop_unused_connectors(gear, used)
    _add_gear(gear, GEAR_TYPE_COL, GEAR_TYPE_LAST_ROW, list(dict.fromkeys(types)), warnings, 'Gear')
    _add_gear(gear, GEAR_LENGTH_COL, GEAR_LENGTH_LAST_ROW, list(dict.fromkeys(lengths)), warnings, 'Length')

    if overflow_positions:
        names = ', '.join(p['name'] for p in overflow_positions)
        # one position "is", two or more "are" (QA beta.5: "WALL went to
        # the Overflow tab and are not in TOTALS")
        warnings.append(i18n.sayn(
            'The sheet holds {most} positions; {names} went to the Overflow tab and is not in TOTALS or Spares.',
            'The sheet holds {most} positions; {names} went to the Overflow tab and are not in TOTALS or Spares.',
            len(overflow_positions), most=MAX_POSITIONS, names=names))
    if any(i >= room for p in placed for i in range(len(p['rows']))):
        warnings.append(i18n.say(
            'A position has more than {most} rows; the rest went to the Overflow tab and are not in TOTALS or Spares.',
            most=room))
    if overflow_rows:
        ov = wb.create_sheet(OVERFLOW)
        ov.append([POSITION] + HEADERS)
        for name, r in overflow_rows:
            ov.append([name, r['type'], r['length'] or None, r['qty'], r['label'] or None,
                       r['notes'] or None])
        ov.freeze_panes = 'A2'
        for col, width in zip('ABCDEF', (22, 26, 8, 6, 20, 20)):
            ov.column_dimensions[col].width = width

    _translate_workbook(wb, meta.get('lang') or i18n.SOURCE, len(placed))
    _wrap_workbook(wb, last_row)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue(), warnings


def gear_list(template_path=TEMPLATE_PATH):
    """The GEAR LIST vocabulary as the template carries it: the cable types
    (column A) and the lengths (column B) both Pull Sheet dropdowns draw
    from. The in-app pull-sheet editor feeds its own pickers from this, so
    the two never drift - the template is the one source."""
    wb = _openpyxl().load_workbook(template_path, read_only=True)
    ws = wb[GEAR]
    types, lengths = [], []
    for r in range(GEAR_FIRST_ROW, GEAR_TYPE_LAST_ROW + 1):
        v = ws.cell(r, GEAR_TYPE_COL).value
        if v is not None and str(v).strip():
            types.append(connector_spelling(str(v).strip()))
        if r <= GEAR_LENGTH_LAST_ROW:
            v = ws.cell(r, GEAR_LENGTH_COL).value
            if v is not None and str(v).strip():
                lengths.append(str(v).strip())
    wb.close()
    return {'types': list(dict.fromkeys(types)), 'lengths': list(dict.fromkeys(lengths))}


def safe_filename(name):
    cleaned = ''.join('_' if ch in '\\/:*?"<>|' or ord(ch) < 32 else ch for ch in str(name or ''))
    cleaned = cleaned.strip(' .')
    return cleaned or 'Project'


if __name__ == '__main__':
    # python pull_sheet.py scrub <source.xlsx> <destination.xlsx>
    if len(sys.argv) == 4 and sys.argv[1] == 'scrub':
        scrub_template(sys.argv[2], sys.argv[3])
        print(f'wrote {sys.argv[3]}')
    else:
        print(__doc__)
        sys.exit(2)

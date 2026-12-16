"""Text wraps in the Excel pull sheet and no row cuts it off (owner,
2026-12-15: "in the excel exports we need to make sure text is set to
wrapping"; pull_sheet.py _wrap_workbook).

  * Every cell people read or type into wraps, on every tab, the empty rows
    included; the template's own alignment stays.
  * A row with text has a height that holds its tallest cell and is not
    marked as fixed, so Excel sizes it again when somebody types in it. An
    empty row has no height at all.
  * The title rows keep the template's height, fixed, taller where a merged
    title needs it: Excel never sizes a row by a merged cell.
  * TOTALS and Spares take their names from formulas, which Excel does not
    size a row for: their columns hold the longest name on one line, or
    every row is tall enough for it.
"""

import io
import os
import re
import sys
import zipfile

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import pull_sheet  # noqa: E402

openpyxl = pytest.importorskip('openpyxl', reason='openpyxl not installed')

# eight runs of one card each, 111 pixels a run at 11 point: two to a line in
# the widest Label column, so four lines
RUNS = ', '.join(f'US{side} {card}-1 … {card}-7' for side in 'RL' for card in 'ABCD')


def _build(positions, **meta):
    data, _ = pull_sheet.build_workbook({'positions': positions}, meta)
    return openpyxl.load_workbook(io.BytesIO(data)), data


def _row(type_='Multi', length="100'", label='', notes='', qty=1):
    return {'type': type_, 'length': length, 'qty': qty, 'label': label, 'notes': notes}


def _raw_rows(data, sheet):
    """{row: its attributes} as the file holds them, and the sheet's format."""
    z = zipfile.ZipFile(io.BytesIO(data))
    book = z.read('xl/workbook.xml').decode()
    n = [m for m in re.findall(r'<sheet [^>]*name="([^"]+)"', book)].index(sheet) + 1
    xml = z.read(f'xl/worksheets/sheet{n}.xml').decode()
    rows = {int(re.search(r' r="(\d+)"', t).group(1)): dict(re.findall(r'(\w+)="([^"]*)"', t))
            for t in re.findall(r'<row ([^>]*)>', xml) for t in [' ' + t]}
    return rows, re.search(r'<sheetFormatPr[^>]*>', xml).group(0)


SHOW = [{'name': 'USC', 'rows': [_row(), _row('etherCON', "25'", RUNS, 'ext · TAC A', 56),
                                 _row('Fan-out · LC duplex to LC duplex · Single mode', "50'")]},
        {'name': 'SL', 'rows': [_row(label='SL1')]}]


def test_every_text_cell_wraps_on_every_tab():
    """The written rows, the headings, the copy-me block and the empty rows
    on the Pull Sheet; TOTALS, Spares, the GEAR LIST and its empty rows, the
    READ ME and Overflow. Each keeps the template's own alignment."""
    tpl = openpyxl.load_workbook(pull_sheet.TEMPLATE_PATH)
    wb, _ = _build(SHOW + [{'name': f'P{i}', 'rows': [_row()]} for i in range(5)])
    assert 'Overflow' in wb.sheetnames
    flat = []
    for ws in wb.worksheets:
        if ws.title == 'calc':
            continue
        for row in ws.iter_rows():
            for c in row:
                # (TOTALS' and Spares' far columns are hidden helpers)
                helper = ws.title in ('TOTALS', 'Spares') and c.column > 5
                if c.value is not None and not helper and c.alignment.wrap_text is not True:
                    flat.append((ws.title, c.coordinate))
    assert flat == [], flat[:20]
    wb, _ = _build(SHOW)
    ws = wb['Pull Sheet']
    empty = [ws.cell(r, col + k) for col in pull_sheet.BLOCK_COLS for r in range(7, 67) for k in range(5)]
    assert all(c.alignment.wrap_text for c in empty)
    assert all(wb['GEAR LIST'].cell(r, c).alignment.wrap_text for r in range(4, 61) for c in (1, 2))
    for ref in ('A1', 'A5', 'A6', 'E6', 'A8', 'B8', 'C8', 'D8', 'S5', 'U5', 'S9', 'V9'):
        a, b = tpl['Pull Sheet'][ref], ws[ref]
        assert (a.alignment.horizontal, a.alignment.vertical) == (b.alignment.horizontal, b.alignment.vertical), ref
        assert (a.font.name, a.font.sz, a.font.b, a.fill.fgColor.rgb) == (b.font.name, b.font.sz, b.font.b, b.fill.fgColor.rgb), ref


def test_a_row_holds_its_tallest_cell_and_stays_free_to_grow():
    """USC's eight card runs need four lines, the fiber's long name two: the
    rows are that tall across every position. None is marked fixed, the
    empty rows have no height, and nothing on the sheet fixes the default."""
    wb, data = _build(SHOW)
    ws = wb['Pull Sheet']
    assert ws.column_dimensions['D'].width == pull_sheet.LABEL_COL_MAX
    assert ws.column_dimensions['P'].width == pytest.approx(25.29)       # nothing in it: as it was
    assert ws.row_dimensions[7].height == 15
    assert ws.row_dimensions[8].height == 60
    assert 28.5 <= ws.row_dimensions[9].height <= 45
    for sheet in ('Pull Sheet', 'TOTALS', 'Spares', 'GEAR LIST', 'READ ME'):
        rows, fmt = _raw_rows(data, sheet)
        assert 'customHeight' not in fmt, (sheet, fmt)
    rows, _ = _raw_rows(data, 'Pull Sheet')
    assert [rows[r].get('ht') for r in (7, 8)] == ['15', '60']
    assert not [r for r, a in rows.items() if r > 6 and 'customHeight' in a], rows
    assert not [r for r, a in rows.items() if r > 9 and 'ht' in a], rows


def test_the_titles_keep_their_look_and_grow_only_when_needed():
    """The headings stay one line at the template's height, and "Length" has
    the room to. A long position name and a long show name, each in a merged
    title, make their own row taller, fixed."""
    wb, data = _build(SHOW, project_name='Show')
    rows, _ = _raw_rows(data, 'Pull Sheet')
    assert [float(rows[r]['ht']) for r in (1, 2, 3, 6)] == [30, 16.5, 16.5, 15]
    assert all(rows[r].get('customHeight') == '1' for r in range(1, 7))
    assert wb['Pull Sheet'].column_dimensions['B'].width * 7 - 5 > 49      # "Length", bold, 49 pixels
    tpl = openpyxl.load_workbook(pull_sheet.TEMPLATE_PATH)['Pull Sheet']
    assert {str(m) for m in tpl.merged_cells.ranges} == {str(m) for m in wb['Pull Sheet'].merged_cells.ranges}
    long_name = 'UPSTAGE RIGHT HEADER AND FOOTER WALL WITH RETURNS'
    wb, data = _build([{'name': long_name, 'rows': [_row()]}], project_name='A Long Show Name That Runs On 2026')
    rows, _ = _raw_rows(data, 'Pull Sheet')
    assert float(rows[5]['ht']) >= 33 and rows[5]['customHeight'] == '1', rows[5]
    assert float(rows[2]['ht']) >= 33 and rows[2]['customHeight'] == '1', rows[2]
    assert float(rows[6]['ht']) == 15 and float(rows[7]['ht']) == 15


def test_totals_and_spares_hold_any_name_on_the_gear_list():
    """Their names move from row to row as the sheet is edited, so the Gear
    column is wide enough for the longest on the GEAR LIST and no row has a
    height of its own; a name past the widest the column goes makes every
    row two lines tall. Their notes run across the table."""
    name = 'Fan-out · LC duplex to LC duplex · Single mode'
    wb, data = _build(SHOW)
    for sheet, last in (('TOTALS', 124), ('Spares', 125)):
        ws = wb[sheet]
        px = ws.column_dimensions['A'].width * 7 - 5
        assert px >= 290 and ws.column_dimensions['A'].width <= pull_sheet.GEAR_COL_MAX, (sheet, px)   # `name`, 11 point
        rows, _ = _raw_rows(data, sheet)
        assert not [r for r in range(7, last) if 'ht' in rows.get(r, {})], sheet
        assert f"A2:{'E' if sheet == 'TOTALS' else 'D'}2" in {str(m) for m in ws.merged_cells.ranges}
    assert name in [c.value for c in wb['GEAR LIST']['A']]
    _, data = _build([{'name': 'SL', 'rows': [_row()]}])
    for sheet in ('TOTALS', 'Spares'):
        rows, _ = _raw_rows(data, sheet)
        assert float(rows[2]['ht']) >= 25.5, sheet      # the note, two lines across the table
    huge = ' '.join(['Custom adapter loom'] * 5)
    wb, data = _build([{'name': 'USC', 'rows': [_row(huge)]}])
    for sheet, first, last in (('TOTALS', 5, 124), ('Spares', 6, 125)):
        assert wb[sheet].column_dimensions['A'].width == pull_sheet.GEAR_COL_MAX
        rows, _ = _raw_rows(data, sheet)
        assert {float(rows[r]['ht']) for r in range(first, last + 1)} == {30.0}, sheet


@pytest.mark.parametrize('text, px, lines', [
    ('', 100, 1), ('SL1', 100, 1), ('one two', 1000, 1), ('one\ntwo', 1000, 2),
    ('WWWW WWWW', 70, 2), ('W' * 20, 100, 4)])
def test_the_lines_a_text_takes(text, px, lines):
    """Wrapped at its spaces, at a line break, and through a word wider than
    the column (a W is 14.7 pixels here, so six to a 100 pixel line)."""
    assert pull_sheet._wrapped_lines(text, px, 11) == lines


@pytest.mark.parametrize('count', [1, 3, 4, 5, 6])
def test_every_position_is_in_columns_that_show(count):
    """The template hides the columns its fourth block stands in, so a fourth
    position was written into the sheet and never seen."""
    wb, _ = _build([{'name': f'POS {i}', 'rows': [_row(qty=i)]} for i in range(1, count + 1)])
    ws = wb['Pull Sheet']
    hidden = {c for d in ws.column_dimensions.values() if d.hidden for c in range(d.min, d.max + 1)}
    heads = {str(c.value): c.column for c in ws[pull_sheet.TITLE_ROW] if str(c.value or '').startswith('POS ')}
    assert sorted(heads) == [f'POS {i}' for i in range(1, count + 1)], heads
    for name, col in heads.items():
        seen = [c for c in range(col, col + pull_sheet.BLOCK_WIDTH) if c in hidden]
        assert not seen, (name, seen)

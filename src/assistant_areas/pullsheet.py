"""An assistant's tools for the pull sheet (assistant-pullsheet.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, number, one_of, text, yes_no
from assistant_tools import change, read

POSITION = {**REF, 'description': 'The position, by its name or its id: a screen, or a screen group.'}
QTY = integer('How many.', minimum=1, maximum=100000)
LABEL = text('What the Label column says.', maxLength=300)
NOTES = text('What the Notes column says.', maxLength=1000)
LENGTHS = {'type': 'array', 'maxItems': 60, 'items': number('A length.', minimum=0.1, maximum=100000),
           'description': 'The lengths there are, in `unit`. [] is none.'}

TOOLS = [
    read('get_pull_sheet', 'Read the pull sheet',
         'The gear and cables to pull for the show, as the pull sheet prints them with the person\'s own edits. "totals" '
         'is one list for the show. "positions" is the same by where it goes, each row with the id that '
         'update_pull_sheet_rows takes. "edits" is only what was changed by hand: rows changed, hidden or added, and '
         'old edits whose row the show no longer has. "names" is the names of the jumpers and the cable stock.',
         part=one_of('What to read (default totals, or positions where a position is sent).', 'totals', 'positions', 'edits', 'names'),
         position={**REF, 'description': 'Only this position, by its name or its id.'},
         limit=LIMIT, cursor=CURSOR),
    change('add_pull_sheet_rows', 'Add pull sheet rows',
           'Add rows of your own to the pull sheet: spares, tools, anything the show does not count by itself. Spares are '
           'rows like these, with "Spare" in the notes, so the counted rows keep following the show. Example: {"add": '
           '[{"position": "SL 1", "type": "TRUE1 Power Jump", "length": "3\'", "qty": 10, "notes": "Spare"}]}.',
           'add', idempotent=False,
           add={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a row.', 'items': fields(
               'type', position={**POSITION, 'description': 'Where it goes, by its name or its id. Needed when the sheet has more than one position.'},
               type=text('The gear, as the Gear column says it. Use the words get_pull_sheet answers with, so like rows add up.',
                         minLength=1, maxLength=200),
               length=text('Its length as the sheet writes it ("50\'" or "15 m"), or "EA" for a thing with none.', maxLength=40),
               qty=QTY, label=LABEL, notes=NOTES)}),
    change('update_pull_sheet_rows', 'Change pull sheet rows',
           'Change the quantity, label or notes of rows, hide rows from the sheet or show them again, take the edits off '
           'a row (reset), and change or remove rows that were added by hand. A changed quantity no longer follows the '
           'show, so add spares with add_pull_sheet_rows instead.',
           'updates',
           updates={'type': 'array', 'minItems': 1, 'maxItems': 500, 'description': 'One entry a row.', 'items': fields(
               'position', 'row', position=POSITION,
               row=text('The row, by its id from get_pull_sheet ("positions" or "edits"), or its gear and length: "Data Jump 5\'".',
                        minLength=1, maxLength=400),
               qty=QTY, label=LABEL, notes=NOTES,
               type=text('The gear. Only on a row added by hand.', minLength=1, maxLength=200),
               length=text('The length. Only on a row added by hand.', maxLength=40),
               hidden=yes_no('true leaves the row off the sheet, false puts it back. For rows the show itself has.'),
               reset=yes_no('true: the row says what the show says again.'),
               remove=yes_no('true takes a row that was added by hand off the sheet.'))}),
    change('set_pull_sheet_names', 'Set the jumper names and the cable unit',
           'What the pull sheet calls the jumpers, and the unit of every cable length in the show. Changing the unit keeps '
           'the numbers as they are typed: 50 feet becomes 50 meters.',
           data_jumper=text('The name of the data jumpers. "" is the usual name.', maxLength=80),
           true1_jumper=text('The name of the TRUE1 power jumpers. "" is the usual name.', maxLength=80),
           powercon_jumper=text('The name of the powerCON power jumpers. "" is the usual name.', maxLength=80),
           cable_unit=one_of('The unit of the cable lengths.', 'feet', 'meters')),
    change('set_cable_stock', 'Set the cable stock',
           'The cable lengths the show has on hand. A longer run is then pulled as pieces of these, like 100\'+25\'. '
           'Example: {"lists": {"all": [25, 50, 100], "fiber": [300, 500]}}.',
           unit=one_of('The unit of the lists (default the show\'s own).', 'feet', 'meters'),
           per_kind=yes_no('true: each kind of copper cable has a list of its own. false: they all use "all".'),
           lists=fields(all=LENGTHS, multi=LENGTHS, data=LENGTHS, circuit=LENGTHS, l2130=LENGTHS, harting=LENGTHS,
                        direct=LENGTHS, feeder=LENGTHS, fiber=LENGTHS)),
]

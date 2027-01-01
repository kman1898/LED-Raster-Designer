"""An assistant's tools for the cable labels (assistant-labels.js)."""
from assistant_schema import CURSOR, LIMIT, integer, one_of, refs, text
from assistant_tools import change, read

KIND = one_of('data, snake, fiber or multi (power).', 'data', 'snake', 'fiber', 'multi')

TOOLS = [
    read('list_cable_labels', 'List the cable labels',
         'The sticker labels for the show\'s cables, two alike for each cable, one an end: what each says and whether it '
         'prints, and the label sheet they go on. A cable\'s name and length are changed with the cable itself.',
         kinds={'type': 'array', 'items': KIND, 'minItems': 1, 'maxItems': 4, 'description': 'Only these kinds of cable.'},
         limit=LIMIT, cursor=CURSOR),
    change('set_cable_labels', 'Set up the cable labels',
           'Choose which cables get a label, the label sheet, and where on the first sheet to start. export_files makes '
           'the PDF or the spreadsheet of them.',
           kinds={'type': 'array', 'items': KIND, 'maxItems': 4, 'description': 'The kinds that print. The others do not.'},
           sheet=text('The label sheet, by its number from list_cable_labels: "5160".', minLength=1, maxLength=20),
           start_at=integer('The first label on the sheet that is still there, counted along the rows (default 1).', minimum=1, maximum=200),
           leave_out=refs('Cables that get no label, each by its name or its id.'),
           put_back=refs('Cables left out before that get their labels again.')),
]

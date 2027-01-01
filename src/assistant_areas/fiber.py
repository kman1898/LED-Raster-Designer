"""An assistant's tools for the fiber cables of the show (assistant-fiber.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, one_of, refs, text, yes_no
from assistant_tools import change, read

FIBER = {**REF, 'description': 'The fiber, by its name or its id from list_fibers.'}
LENGTH = text('Length, in the show\'s unit unless it says one: "300", "300 ft", "90 m". "" takes it off.', maxLength=20)
NAME = text('Its name.', minLength=1, maxLength=200)
TYPE = one_of('What it is.', 'tac', 'mtp', 'opticalcon-duo', 'opticalcon-quad')
STRANDS = integer('Strands of a TAC (4, 6, 8, 12, 24, 48 ...) or an MTP (8, 12, 24 ...), or channels of a Cat snake.',
                  minimum=1, maximum=288)
ENDS = one_of('The connector at the ends of a TAC.', 'ST', 'LC', 'LC duplex')
POLARITY = one_of('The polarity of an MTP.', 'A', 'B', 'C')
LABELS = one_of('How its strands read: by color, or by number only.', 'colors', 'numbers')
CAT = one_of('The cable of a Cat snake.', 'Cat6A', 'Cat6', 'Cat5e')
BREAKOUT = ('LC duplex', 'ST', 'opticalCON DUO', 'opticalCON QUAD')
STRAND = integer('A strand number.', minimum=1, maximum=288)
STRAND_LIST = {'type': 'array', 'minItems': 1, 'maxItems': 288, 'items': STRAND}

TOOLS = [
    read('list_fibers', 'List the fibers',
         'Every fiber cable and Cat snake: id, name, type, strands, ends, polarity, length, free and bad strands, '
         'route. with_strands adds what each strand carries.',
         fibers=refs('Only these fibers, each by its name or its id.'),
         with_strands=yes_no('true: also what is on each strand, and its color.'), limit=LIMIT, cursor=CURSOR),
    read('check_fiber', 'Check the fiber',
         'What is wrong in the fiber plan: links with no cable, two ends on different strands, strands with two '
         'links, bad strands in use, barrels that go nowhere, and Cat cables too long. Empty is good.', limit=LIMIT, cursor=CURSOR),
    change('add_fibers', 'Add fibers',
           'Add fiber cables or Cat snakes, with nothing patched to them (patch_fiber). With no name each takes the '
           'next one (TAC B). Example: {"add": [{"type": "tac", "strands": 12, "length": "300"}]}.',
           'add', idempotent=False,
           add={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a fiber.', 'items': fields(
               'type', type=one_of('What it is.', 'tac', 'mtp', 'opticalcon-duo', 'opticalcon-quad', 'cat-snake'),
               strands=STRANDS, name=NAME, length=LENGTH, ends=ENDS, polarity=POLARITY, labels=LABELS, cat=CAT)}),
    change('update_fibers', 'Change fibers',
           'Change fibers, one entry each. Links stay on their strands. Lengths of patch cables and fan-outs: '
           'set_cable_lengths.',
           'updates',
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a fiber.', 'items': fields(
               'fiber', fiber=FIBER, name=NAME, type=TYPE, strands=STRANDS, length=LENGTH, ends=ENDS, polarity=POLARITY,
               labels=LABELS, cat=CAT,
               plugs=one_of('Whether the ends of a TAC are single plugs or duplex ones.', 'single', 'duplex'),
               processor_breakout=one_of('An MTP\'s breakout at the processor end.', *BREAKOUT),
               box_breakout=one_of('An MTP\'s breakout at the breakout box end.', *BREAKOUT),
               strand_names={'type': 'array', 'minItems': 1, 'maxItems': 288, 'description': 'Names for single strands.',
                             'items': fields('strand', 'name', strand=STRAND,
                                             name=text('Its name. "" goes back to its color or number.', maxLength=100))})}),
    change('duplicate_fibers', 'Duplicate fibers',
           'Copy fibers, with the next names and nothing patched to them.',
           'fibers', idempotent=False, fibers=refs('The fibers to copy, each by its name or its id.'),
           copies=integer('How many of each (default 1).', minimum=1, maximum=50)),
    change('delete_fibers', 'Delete fibers',
           'Delete fiber cables and Cat snakes. Every link on them is unpatched.',
           'fibers', destructive=True, fibers=refs('The fibers, each by its name or its id.')),
    change('mark_strands', 'Mark strands bad or good',
           'Mark strands of a fiber bad, or good again. A link on a bad one moves to good ones where there are any.',
           'fiber', 'strands', 'bad', fiber=FIBER, strands={**STRAND_LIST, 'description': 'The strands.'},
           bad=yes_no('true marks them bad, false good again.')),
    change('swap_strands', 'Swap or move strands',
           'Trade what is on some strands of a fiber with what is on others, or move it onto spares. Example: {"fiber": '
           '"TAC A", "from": [7, 8], "to": [11, 12]}.',
           'fiber', 'from', 'to', idempotent=False, fiber=FIBER,
           **{'from': {**STRAND_LIST, 'description': 'The strands to move.'},
              'to': {**STRAND_LIST, 'description': 'Where to, as many strands.'}}),
]

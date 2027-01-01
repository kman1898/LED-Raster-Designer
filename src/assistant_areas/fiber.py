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
         'Every fiber cable and Cat snake of the show: id, name, type, strands, ends, polarity, length, how many strands '
         'are free, which are bad, and its route. with_strands adds what each strand in use carries.',
         fibers=refs('Only these fibers, each by its name or its id.'),
         with_strands=yes_no('true: also what is on each strand, and its color.'), limit=LIMIT, cursor=CURSOR),
    read('check_fiber', 'Check the fiber',
         'What is missing or wrong in the fiber plan, one entry each: links with no cable, a link whose two ends are on '
         'different strands, strands with two links on them, links on a bad strand, barrels with nothing on from them, '
         'and Cat cables past their length. Empty is good. Changes nothing.', limit=LIMIT, cursor=CURSOR),
    change('add_fibers', 'Add fibers',
           'Add fiber cables or Cat snakes. Nothing is patched to them yet: patch_fiber does that. With no name each '
           'takes the next one of its kind (TAC B, MTP A). Example: {"add": [{"type": "tac", "strands": 12, "length": '
           '"300"}]}.',
           'add', idempotent=False,
           add={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a fiber.', 'items': fields(
               'type', type=one_of('What it is.', 'tac', 'mtp', 'opticalcon-duo', 'opticalcon-quad', 'cat-snake'),
               strands=STRANDS, name=NAME, length=LENGTH, ends=ENDS, polarity=POLARITY, labels=LABELS, cat=CAT)}),
    change('update_fibers', 'Change fibers',
           'Change fibers: name, type, strands, length, ends, polarity, strand labels and names, and what the MTP breakout '
           'at each end of an MTP turns it into. Links stay on their strands. The lengths of patch cables and fan-outs are '
           'set with set_cable_lengths.',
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
           'Make copies of fibers: same type, strands, ends and length, the next names, nothing patched to them.',
           'fibers', idempotent=False, fibers=refs('The fibers to copy, each by its name or its id.'),
           copies=integer('How many of each (default 1).', minimum=1, maximum=50)),
    change('delete_fibers', 'Delete fibers',
           'Delete fiber cables and Cat snakes. Every link on them is unpatched. The person is asked in the app first.',
           'fibers', destructive=True, fibers=refs('The fibers, each by its name or its id.')),
    change('mark_strands', 'Mark strands bad or good',
           'Mark strands of a fiber bad, or good again. A link on a strand marked bad moves to good ones by itself where '
           'there are any; list_fibers with_strands says where it went.',
           'fiber', 'strands', 'bad', fiber=FIBER, strands={**STRAND_LIST, 'description': 'The strands.'},
           bad=yes_no('true marks them bad, false good again.')),
    change('swap_strands', 'Swap or move strands',
           'Trade what is on some strands of a fiber with what is on others, or move it onto spares. Example: {"fiber": '
           '"TAC A", "from": [7, 8], "to": [11, 12]}.',
           'fiber', 'from', 'to', idempotent=False, fiber=FIBER,
           **{'from': {**STRAND_LIST, 'description': 'The strands to move.'},
              'to': {**STRAND_LIST, 'description': 'Where to, as many strands.'}}),
]

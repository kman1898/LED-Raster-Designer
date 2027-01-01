"""An assistant's tools for what is patched to the fiber: links, barrels, Cat
cables (assistant-patch.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, one_of, refs, text, yes_no
from assistant_tools import act, change, read

LINK = {**REF, 'description': 'A link: its id from list_fiber_links, or its name there, like "XD A X1".'}
LINKS = refs('Links, each by its id or its name from list_fiber_links.')
OUTPUT = {**REF, 'description': 'A processor output: its id from list_fiber_outputs, or its name there, like "MAIN OPT 1".'}
FIBER = {**REF, 'description': 'The fiber, by its name or its id.'}
STRAND = integer('A strand number.', minimum=1, maximum=288)
STRAND_LIST = {'type': 'array', 'minItems': 1, 'maxItems': 288, 'items': STRAND}
LOCATION = {'type': ['string', 'null'], 'maxLength': 200, 'description': 'The location (a beach), by its name or its id; null for none.'}
SIGNAL = one_of('as_set: each link as its box is set (the default). duplex: a pair of strands. bidi: one strand, where the '
                'gear can.', 'as_set', 'duplex', 'bidi')
LENGTH = text('Length, in the show\'s unit unless it says one. "" takes it off.', maxLength=20)

TOOLS = [
    read('list_fiber_links', 'List the fiber links',
         'Every link of every breakout box to its processor: id, name, the output that feeds it, its fiber and '
         'strands, duplex or BiDi, backup or not, and the lengths of the fiber and the patch cables at both ends.',
         processor=text('Only this processor, by name or id.', minLength=1, maxLength=200),
         without_fiber=yes_no('true: only the links that have no cable yet.'), limit=LIMIT, cursor=CURSOR),
    read('list_fiber_outputs', 'List the fiber outputs',
         'Every fiber output of every processor: id, name, the link it feeds (null where no box hangs on it), and '
         'its fiber and strands.',
         processor=text('Only this processor, by name or id.', minLength=1, maxLength=200),
         without_box=yes_no('true: only the outputs no box hangs on.'), limit=LIMIT, cursor=CURSOR),
    read('list_barrels', 'List the barrels',
         'Each barrel: its location, the fiber and strands from the processor side, and the ones on to the box (null '
         'while nothing goes on).',
         limit=LIMIT, cursor=CURSOR),
    change('patch_fiber', 'Patch links to fiber',
           'Put links on a fiber, the processor end and the box end on the same strands. A Duplex link takes a pair '
           '(1 and 2). With no strand, the next free ones. A link on another fiber moves and keeps its barrels. Name '
           'the link, or the output where no box hangs on it. Example: {"patch": [{"link": "XD A X1", "fiber": "TAC '
           'A"}]}.',
           'patch', signal=SIGNAL,
           patch={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a link.', 'items': fields(
               'fiber', link=LINK, output=OUTPUT, fiber=FIBER,
               strand=integer('The strand to go on; a Duplex link takes the pair it is in.', minimum=1, maximum=288))}),
    change('unpatch_fiber', 'Unpatch fiber',
           'Take patches off: links, outputs, fibers or strands. The fibers stay; a barrel with nothing left on it '
           'goes.',
           links=LINKS, outputs=refs('Outputs, each by its id or its name from list_fiber_outputs.'),
           fibers=refs('Everything on these fibers, each by its name or its id.'),
           strands={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'What is on single strands. A pair goes '
                    'together.', 'items': fields('fiber', 'strands', fiber=FIBER, strands={**STRAND_LIST, 'description': 'Strands.'})},
           end=one_of('For links: run takes the whole run off, from the output to the box (the default). box or processor '
                      'takes only that end off.', 'run', 'box', 'processor')),
    change('auto_patch', 'Auto patch the fiber',
           'Patch every link that has no cable: onto the fiber its output is on, else one its box or card rides, '
           'else a new TAC named for the processor. A fiber nothing is on yet is not used: put links on it with '
           'patch_fiber.',
           boxes=refs('Only these breakout boxes, each by its name or its id.'), signal=SIGNAL),
    act('set_auto_patch', 'Turn Auto patch on or off',
        'Auto patch as a setting of the Fiber Plan: while on, the links of a box added later are patched by '
        'themselves while that tab is open. To patch now use auto_patch. Undo does not change it.',
        'on', idempotent=True, on=yes_no('true for on.'), signal=SIGNAL),
    change('set_duplex_or_bidi', 'Set links Duplex or BiDi',
           'Set links, or whole breakout boxes, to Duplex (a pair of strands a link) or BiDi (one strand, where the '
           'gear can).',
           'signal', links=LINKS, boxes=refs('Breakout boxes, each by its name or its id.'),
           signal=one_of('duplex or bidi.', 'duplex', 'bidi')),
    change('set_fan_outs', 'Set the fan-outs of links',
           "The short cable between a TAC and the box at a link's end: a fan-out or a duplex patch, its connectors "
           "and length. An MTP has a breakout there instead: update_fibers.",
           'links', links=LINKS,
           kind={'type': ['string', 'null'], 'enum': ['fanout', 'patch', None],
                 'description': 'fanout, or patch for a duplex patch; null takes it off.'},
           length=LENGTH, trunk_end=text('The connector at the TAC. "" is the TAC\'s own.', maxLength=60),
           box_end=text('The connector at the box, like "LC duplex".', maxLength=60)),
    change('set_cat_cables', 'Set links on Cat',
           'Put links on a Cat cable of their own, change it, or delete it. Only for boxes that take Cat. For a Cat '
           'snake use add_fibers and patch_fiber.',
           'updates', destructive=True,
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a link.', 'items': fields(
               'link', link=LINK,
               cat={'type': ['string', 'null'], 'enum': ['Cat6A', 'Cat6', 'Cat5e', None],
                    'description': 'The cable; null deletes it.'},
               name=text('Its name.', maxLength=200), length=LENGTH)}),
    change('add_barrels', 'Add barrels',
           'Join two fibers at a location, strand to strand: `from` is the one from the processor side, `to` the one '
           'on to the box. Links on `to` then run through both. Without `to` the strands end there for now.',
           'add', idempotent=False,
           add={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a barrel.', 'items': fields(
               'from', 'location', **{'from': {**FIBER, 'description': 'The fiber from the processor side.'}},
               to={**FIBER, 'description': 'The fiber on to the box.'}, location=LOCATION,
               strands={**STRAND_LIST, 'description': 'The strands of `from` (default: its next free ones, as many as `to` has).'},
               to_strand=integer('The strand of `to` the first one meets (default 1).', minimum=1, maximum=288))}),
    change('update_barrels', 'Change barrels',
           'Put a barrel at another location, or run one that ends at a location on to the next fiber.',
           'updates',
           updates={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a barrel.', 'items': fields(
               'barrel', barrel={**REF, 'description': 'The barrel, by its id from list_barrels.'}, location=LOCATION,
               to={**FIBER, 'description': 'The next fiber, for a barrel nothing goes on from.'},
               to_strand=integer('The strand of it the first one lands on.', minimum=1, maximum=288))}),
    change('remove_barrels', 'Remove barrels',
           'Take barrels out. The fibers stay, with what is patched to each.',
           'barrels', barrels=refs('The barrels, each by its id from list_barrels.')),
]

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
         'Every link of every breakout box to its processor: its id and name, the processor output that feeds it, the '
         'fiber cable it rides, its strands, duplex or BiDi, whether it is a backup, and the lengths of the fiber and of '
         'the patch cables at both ends.',
         processor=text('Only this processor, by name or id.', minLength=1, maxLength=200),
         without_fiber=yes_no('true: only the links that have no cable yet.'), limit=LIMIT, cursor=CURSOR),
    read('list_fiber_outputs', 'List the fiber outputs',
         'Every fiber output of every processor: its id and name, the link it feeds (null where no box hangs on it), and '
         'the fiber and strands it is patched to.',
         processor=text('Only this processor, by name or id.', minLength=1, maxLength=200),
         without_box=yes_no('true: only the outputs no box hangs on.'), limit=LIMIT, cursor=CURSOR),
    read('list_barrels', 'List the barrels',
         'Where runs go from one fiber to the next at a location: each barrel with its location, the fiber and strands '
         'from the processor side, and the ones on to the box (null while nothing goes on from it).',
         limit=LIMIT, cursor=CURSOR),
    change('patch_fiber', 'Patch links to fiber',
           'Put links on a fiber, both ends together: the processor output and the breakout box input go on the same '
           'strands. A Duplex link takes a pair (1 and 2, 3 and 4). With no strand it takes the next free ones; a link '
           'that is on another fiber moves, and keeps its barrels. Name the link, or the output where no box hangs on it. '
           'Example: {"patch": [{"link": "XD A X1", "fiber": "TAC A"}]}.',
           'patch', signal=SIGNAL,
           patch={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a link.', 'items': fields(
               'fiber', link=LINK, output=OUTPUT, fiber=FIBER,
               strand=integer('The strand to go on; a Duplex link takes the pair it is in.', minimum=1, maximum=288))}),
    change('unpatch_fiber', 'Unpatch fiber',
           'Take patches off. Fibers and their barrels stay in the show, unless a barrel has nothing left on it. Send '
           'links, outputs, fibers or strands.',
           links=LINKS, outputs=refs('Outputs, each by its id or its name from list_fiber_outputs.'),
           fibers=refs('Everything on these fibers, each by its name or its id.'),
           strands={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'What is on single strands. A pair goes '
                    'together.', 'items': fields('fiber', 'strands', fiber=FIBER, strands={**STRAND_LIST, 'description': 'Strands.'})},
           end=one_of('For links: run takes the whole run off, from the output to the box (the default). box or processor '
                      'takes only that end off.', 'run', 'box', 'processor')),
    change('auto_patch', 'Auto patch the fiber',
           'Patch every link that has no cable: onto the fiber its output is on, else one its box or card rides, else a '
           'new TAC named for the processor. Links that have a cable stay.',
           boxes=refs('Only these breakout boxes, each by its name or its id.'), signal=SIGNAL),
    act('set_auto_patch', 'Turn Auto patch on or off',
        'Auto patch as a setting of the Fiber Plan: while it is on, the links of a box added later are patched by '
        'themselves while that tab is open. It patches nothing now: that is auto_patch. Undo does not change it.',
        'on', idempotent=True, on=yes_no('true for on.'), signal=SIGNAL),
    change('set_duplex_or_bidi', 'Set links Duplex or BiDi',
           'Set links, or whole breakout boxes, to Duplex (a pair of strands a link) or BiDi (one strand a link, only on '
           'gear that can).',
           'signal', links=LINKS, boxes=refs('Breakout boxes, each by its name or its id.'),
           signal=one_of('duplex or bidi.', 'duplex', 'bidi')),
    change('set_fan_outs', 'Set the fan-outs of links',
           'The short cable between a TAC and the breakout box at a link\'s end: a fan-out or a duplex patch, with its '
           'connectors and its length. An MTP has an MTP breakout there instead: update_fibers.',
           'links', links=LINKS,
           kind={'type': ['string', 'null'], 'enum': ['fanout', 'patch', None],
                 'description': 'fanout, or patch for a duplex patch; null takes it off.'},
           length=LENGTH, trunk_end=text('The connector at the TAC. "" is the TAC\'s own.', maxLength=60),
           box_end=text('The connector at the box, like "LC duplex".', maxLength=60)),
    change('set_cat_cables', 'Set links on Cat',
           'Put links on a Cat cable of their own, change that cable, or delete it (the person is asked). Only for breakout '
           'boxes that take Cat. To use a Cat snake, add one with add_fibers and patch to it.',
           'updates', destructive=True,
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a link.', 'items': fields(
               'link', link=LINK,
               cat={'type': ['string', 'null'], 'enum': ['Cat6A', 'Cat6', 'Cat5e', None],
                    'description': 'The cable; null deletes it.'},
               name=text('Its name.', maxLength=200), length=LENGTH)}),
    change('add_barrels', 'Add barrels',
           'Join two fibers at a location, strand to strand: `from` is the fiber from the processor side, `to` the one on '
           'to the box. Links on `to` then run through both, their outputs at the start of `from`. Without `to` the '
           'strands end at the location for now.',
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

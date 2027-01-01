"""An assistant's tools for the cards and breakout boxes (assistant-cards.js)."""
from assistant_schema import REF, fields, integer, one_of, refs, text, yes_no
from assistant_tools import change

CARD = {**REF, 'description': 'The card, or a processor with no slots, by its name or its id.'}
MODEL = text('A model, by its name or its id from find_hardware.', minLength=1, maxLength=200)
OVER = yes_no('true to take a model the screens are over the limits of. Only after the person said so.')
LABEL = text('How its ports are named: {name} is its name and # the port number, like "{name}-#". "" goes back to '
             'the usual names.', maxLength=200)
BACK_LABEL = text('The same for the backup ends of its ports. "" goes back to the usual names.', maxLength=200)
ROLE = one_of('What a box on a copy output does: backup takes over the same ports if the first box fails, mirror sends '
              'the same picture to a second matching screen.', 'backup', 'mirror')

TOOLS = [
    change('add_cards', 'Add cards to a processor',
           'Put cards in the empty slots of processors that take cards. Example: '
           '{"add": [{"processor": "SL", "model": "H_20xRJ45"}]}. To change a card for another model use update_cards.',
           'add', idempotent=False,
           add={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a card.',
                'items': fields('processor', 'model',
                                processor={**REF, 'description': 'The processor, by its name or its id.'}, model=MODEL,
                                slot=integer('The slot, 1 is the first. Left out: the first empty one.', minimum=1, maximum=100),
                                name=text('Its name.', maxLength=200))}),
    change('add_boxes', 'Add breakout boxes',
           'Put breakout boxes (CVT, XD, RS12 and so on) on the outputs of cards, or of processors with no slots. The '
           'app puts each on the next free output. Where the maker pairs boxes, the backup box comes with it. '
           'find_hardware with `fits` lists the boxes a card has room for.',
           'add', idempotent=False,
           add={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a box, in order.',
                'items': fields('on', 'model', on=CARD, model=MODEL, name=text('Its name.', maxLength=200),
                                count=integer('How many of it (default 1).', minimum=1, maximum=32),
                                copy_output=yes_no('true to put it straight on a free copy output, leaving the first output '
                                                   'to the ports of the unit itself.'),
                                copy_role=ROLE)}),
    change('update_cards', 'Change cards',
           'Change names, modes, models, port names and redundancy of cards, or of processors with no slots, one entry '
           'a card. A new model in a slot unplugs every screen port on the old card (the person is asked). A mode with '
           'fewer ports unplugs the ones it does not have.',
           'updates', destructive=True,
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a card.',
                    'items': fields(
                        'card', card=CARD, name=text('Its name. "" clears it.', maxLength=200), model=MODEL,
                        mode=text('One of the modes find_hardware lists for the model, like "20-port mode", "Copy" or '
                                  '"Backup".', minLength=1, maxLength=100),
                        port_names=LABEL, backup_port_names=BACK_LABEL,
                        redundancy=one_of(
                            'How its ports are backed up, once the processor has redundancy on: another_card (see '
                            'backup_card), every_other_port (1 backed up by 2, 3 by 4), halves (the first half by the '
                            'second), by_hand (each port its own pick, with update_ports).',
                            'another_card', 'every_other_port', 'halves', 'by_hand'),
                        backup_card={'type': ['string', 'integer', 'null'], 'maxLength': 300,
                                     'description': 'The card that backs this one up port for port, by name or id. null '
                                                    'clears it.'},
                        boxes_in_order=yes_no('true puts its boxes on the outputs in the order they are listed.'))}),
    change('update_boxes', 'Change breakout boxes',
           'Change names, models, inputs, beach, port names and the copy role of breakout boxes, one entry '
           'a box.',
           'updates', destructive=True,
           updates={'type': 'array', 'minItems': 1, 'maxItems': 500, 'description': 'One entry a box.',
                    'items': fields(
                        'box', box={**REF, 'description': 'The box, by its name or its id.'},
                        name=text('Its name. "" clears it.', maxLength=200), model=MODEL, accept_over_limits=OVER,
                        inputs=integer('How many of its fiber inputs are used, where a box has the choice. On a switch this is '
                                       'its uplink: 1 is 10G over one fiber, 2 is 20G over two.', minimum=1, maximum=8),
                        beach={'type': ['string', 'null'], 'maxLength': 200,
                               'description': 'The beach it sits on, one of the show\'s, by its name or its id. null for none.'},
                        port_names=LABEL, backup_port_names=BACK_LABEL, copy_role=ROLE)}),
    change('remove_cards_and_boxes', 'Remove cards and breakout boxes',
           'Remove cards and breakout boxes. A card goes with its boxes. Every screen port on them comes off. The '
           'person is asked in the app first. To only unplug the screens, use unplug_ports.',
           'units', destructive=True,
           units=refs('Cards and boxes, each by its name or its id.')),
]

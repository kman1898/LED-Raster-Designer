"""An assistant's tools for the processors (assistant-processors.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, one_of, refs, text, yes_no
from assistant_tools import change, read

PROCESSOR = {**REF, 'description': 'The processor, by its name or its id.'}
MODEL = text('A model, by its name or its id from find_hardware. Example: "MX40 Pro".', minLength=1, maxLength=200)
NET = {
    'ip': text('IP address, like 10.0.0.10. "" clears it.', maxLength=60),
    'subnet': text('Subnet mask, like 255.255.255.0 or /24. "" uses the one for every processor.', maxLength=60),
    'gateway': text('Gateway address. "" uses the one for every processor.', maxLength=60),
    'network_note': text('A few words beside the addresses, like "VLAN 20". "" clears it.', maxLength=300),
}

BEACH = {'type': ['string', 'null'], 'maxLength': 200,
         'description': 'The beach it stands on, one of the show\'s, by its name or its id. null for none.'}

TOOLS = [
    read('list_processors', 'List the processors',
         'The processors in the order of the tray: name, model, redundancy, IP address, and each card with its slot, '
         'mode, ports used of ports there, and breakout boxes. list_ports says what each port feeds.',
         processors=refs('Only these processors, each by its name or its id.'), limit=LIMIT, cursor=CURSOR),
    read('find_hardware', 'Search the hardware catalog',
         'The processors, cards and breakout boxes the app knows, to add with add_processors, add_cards and add_boxes: '
         'name, id, port count and modes. Say `fits` to see only the cards a processor takes, or the boxes a card '
         'still has room for.',
         search=text('Words in the name or the maker, like "MX40" or "Brompton".', minLength=1, maxLength=100),
         kind=one_of('Only these.', 'processor', 'card', 'box'),
         fits={**REF, 'description': 'A processor with slots (its cards), or a card or one-piece processor (its boxes), '
                                     'by name or id.'},
         for_this_show=yes_no('true for only what runs the Processor Type the screens are set to.'),
         limit=LIMIT, cursor=CURSOR),
    change('add_processors', 'Add processors',
           'Add processors to the show, with the cards in their slots where the model takes cards. Example: '
           '{"add": [{"model": "H9", "name": "SL", "cards": ["H_20xRJ45"]}]}. Breakout boxes are added with add_boxes.',
           'add', idempotent=False,
           add={'type': 'array', 'minItems': 1, 'maxItems': 50, 'description': 'One entry a processor.',
                'items': fields('model', model=MODEL, name=text('Its name.', maxLength=200),
                                cards={'type': 'array', 'minItems': 1, 'maxItems': 20, 'items': MODEL,
                                       'description': 'Card models, for the slots from the first on.'})}),
    change('update_processors', 'Change processors',
           'Change names, models, IP addresses, redundancy, the backup processor, the beach and the order of processors, '
           'one entry a processor. A new model keeps the screens, boxes, cables and IP, and unplugs only what it cannot '
           'take. `network_for_all` is the subnet and gateway every processor uses unless it has its own.',
           destructive=True,
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a processor.',
                    'items': fields(
                        'processor', processor=PROCESSOR, name=text('Its name. "" goes back to the model.', maxLength=200),
                        model=MODEL,
                        accept_over_limits=yes_no('true to take a model the screens are over the limits of. Only after the '
                                                  'person said so.'),
                        **NET,
                        redundancy=one_of(
                            'off; on (the pairing its maker fixes, or the whole of a processor with no slots); card (each '
                            'card backed up by another card, picked with update_cards); port (backup ports on the same '
                            'card); mixed (each card its own way).', 'off', 'on', 'card', 'port', 'mixed'),
                        backup_pairs={'type': 'array', 'minItems': 1, 'maxItems': 4,
                                      'items': text('The first letter of a pair.', minLength=1, maxLength=2),
                                      'description': 'With redundancy on, for a processor whose boxes back each other up '
                                                     'in pairs: the pairs to run. ["A"] is A to B alone.'},
                        backup_processor={
                            'type': ['object', 'null'], 'additionalProperties': False,
                            'properties': {'name': text('Its name. "" is the name of the main one and BU.', maxLength=200), **NET},
                            'description': 'A second processor that mirrors this one whole: {} adds it, null takes it away '
                                           '(the person is asked).'},
                        position=integer('Its place in the tray, 1 is the first.', minimum=1, maximum=1000),
                        beach=BEACH)},
           network_for_all=fields(subnet=NET['subnet'], gateway=NET['gateway'])),
    change('remove_processors', 'Remove processors',
           'Remove processors, with their cards and boxes. Every screen port on them comes off and is not placed '
           'anywhere. The person is asked in the app first. To only unplug the screens, use unplug_ports.',
           'processors', destructive=True,
           processors=refs('The processors, each by its name or its id.')),
]

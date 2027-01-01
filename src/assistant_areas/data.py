"""An assistant's tools for a screen's data: its settings, its ports and the
ones drawn by hand (assistant-data.js)."""
from assistant_schema import CURSOR, JUMPERS, LIMIT, REF, SCREENS, WHERE, fields, integer, one_of, text, yes_no
from assistant_tools import change, read

TYPES = ('novastar-armor', 'novastar-coex-1g', 'novastar-5g', 'brompton', 'megapixel-1g', 'megapixel-2.5g')
PATTERNS = tuple(f'{corner}-{way}{z}' for z in ('', '-z') for way in ('h', 'v') for corner in ('tl', 'tr', 'bl', 'br'))
OWN = integer('The screen\'s own port number, 1 is its first run.', minimum=1, maximum=10000)
STEPS = {'type': 'array', 'minItems': 1, 'maxItems': 2000,
         'items': text('"R1C1" is the first cabinet, "R1C1-R1C8" a straight line of them. For another screen of the '
                       'group: "SL 2 R1C1-R1C8".', minLength=4, maxLength=300),
         'description': 'The cabinets in the order the cable runs.'}

TOOLS = [
    read('get_screen_data', 'Read the data of screens',
         'The Data Settings of screens, and their ports: how many, where each is plugged in, its cabinets, its load '
         'in percent, and its backup end.',
         screens=SCREENS, where=WHERE,
         with_cabinets=yes_no('true: also the cabinets of each port in order, as draw_ports takes them.'),
         limit=LIMIT, cursor=CURSOR),
    change('set_screen_data', 'Change the data settings of screens',
           'Change the Data Settings of screens. They decide how many ports a screen needs, so ports can move or '
           'come off: read get_screen_data afterwards. Screens of a group share them, all but the jumpers.',
           'set', destructive=True, screens=SCREENS, where=WHERE,
           set=fields(
               processor_type=one_of(
                   'What runs the screen. novastar-armor: MCTRL, VX, NovaPro, H. novastar-coex-1g: COEX with A10s or '
                   'A8s cards. novastar-5g: COEX CX40. megapixel: HELIOS.', *TYPES),
               bit_depth={'type': 'integer', 'enum': [8, 10, 12], 'description': 'Bits per color.'},
               frame_rate={'type': 'number', 'minimum': 1, 'maximum': 1000, 'description': 'Hz, like 60 or 59.94.'},
               low_latency=yes_no('Low latency on or off, where the processor type has it.'),
               pattern=one_of('The corner it starts in (tl is top left, br bottom right), then h for rows or v for '
                              'columns; -z starts every one at the same side.', *PATTERNS),
               mapping=one_of('organized: whole rows or columns to a port. max-capacity: every port as full as it goes.',
                              'organized', 'max-capacity'),
               port_order=one_of('How ports are numbered where a row or column takes more than one: across first or down first.',
                                 'across', 'down'),
               group_as_one=yes_no('For a screen in a group: whether the ports run over the whole group as one screen.'),
               port_names=text('How ports that are not plugged in are named, # is the number: "P#".', minLength=1, maxLength=100),
               backup_port_names=text('The same for their backup ends: "R#".', minLength=1, maxLength=100),
               **JUMPERS,
               mirror_of={'type': ['string', 'integer', 'null'], 'maxLength': 300,
                          'description': 'The screen this one shows the same picture as, on the copy outputs of its '
                                         'processor. null makes it its own again.'},
               match=yes_no("With mirror_of: true first copies the other screen's data settings and drawn ports. "
                            "Without it a screen that differs is refused."))),
    change('draw_ports', 'Draw ports by hand',
           'Draw which cabinets each port feeds, in order. On an automatic screen the other ports stay automatic; '
           'custom: true turns the whole screen to drawing by hand, ports 1, 2, 3 with no gaps, which unplugs them '
           '(patch_ports plugs them in). A port carries only what its settings allow.',
           'drawings', destructive=True,
           drawings={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a screen.',
                     'items': fields('screen', 'ports', screen={**REF, 'description': 'The screen, by its name or its id.'},
                                     custom=yes_no('true to draw the whole screen by hand.'),
                                     ports={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'description': 'One entry a port.',
                                            'items': fields('port', 'cabinets', port=OWN, cabinets=STEPS)})},
           seconds=120.0),
    change('redraw_ports_as_one', 'Redraw ports as one port',
           'Turn several ports of a screen into one, where one can carry them all. The first keeps all their '
           'cabinets, and the ports after them close up.',
           'redraws', destructive=True,
           redraws={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a screen.',
                    'items': fields('screen', 'ports', screen={**REF, 'description': 'The screen, by its name or its id.'},
                                    ports={'type': 'array', 'minItems': 2, 'maxItems': 100, 'items': OWN,
                                           'description': 'The screen\'s own port numbers to make one.'},
                                    cabinets={**STEPS, 'description': 'The cabinets in the order the cable runs. Left out: '
                                              'the runs of the ports one after the other.'})}),
    change('clear_drawn_ports', 'Clear ports drawn by hand',
           'Take away ports drawn by hand. to "automatic" gives the cabinets back to the app. to "empty" leaves them '
           'with no port.',
           'to', destructive=True, screens=SCREENS, where=WHERE,
           to=one_of('What becomes of the cabinets.', 'automatic', 'empty'),
           ports={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'items': OWN,
                  'description': 'Only these of each screen\'s own port numbers. Left out: every port drawn by hand.'}),
]

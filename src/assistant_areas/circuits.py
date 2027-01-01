"""An assistant's tools for the multis and the circuits: what each feeds and
carries, where it is plugged in, its name, its 2fers and 3fers, and the ones
drawn by hand (assistant-circuits.js)."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, WHERE, fields, integer, one_of, refs, text, yes_no
from assistant_tools import change, read

from .distros import CONNECTORS, DISTRO, DISTROS

PATTERNS = tuple(f'{corner}-{way}{z}' for z in ('', '-z') for way in ('h', 'v') for corner in ('tl', 'tr', 'bl', 'br'))
SCREEN = {**REF, 'description': 'The screen, by its name or its id.'}
MULTI = {**REF, 'description': 'The multi: its name, or its place on the screen, 1 for the first.'}
CIRCUIT = {**REF, 'description': 'The circuit: its number on the screen, or its name.'}
CIRCUITS = {'type': 'array', 'items': CIRCUIT, 'minItems': 1, 'maxItems': 1000,
            'description': 'Circuits of that screen, each by its number on the screen or its name.'}
OUTPUT = integer('The output of the distro, numbered from 1 as get_distro lists them.', minimum=1, maximum=999)
SOCKET = integer('The circuit of that output, 1 to 6 on a Socapex. 1 on an output with one circuit.', minimum=1, maximum=12)
STEPS = {'type': 'array', 'minItems': 1, 'maxItems': 2000,
         'items': text('"R1C1" is the cabinet in the first row and column; "R1C1-R1C8" is a straight line of them. For '
                       'another screen of the group, its name in front: "SL 2 R1C1-R1C8".', minLength=4, maxLength=300),
         'description': 'The cabinets, in the order the cable runs.'}


def _list(what, item, most=1000):
    return {'type': 'array', 'minItems': 1, 'maxItems': most, 'items': item, 'description': what}


TOOLS = [
    read('list_multis', 'List the multis',
         'The multis of the screens: name, which breakout, the circuits on each, watts, amps of its busiest circuit, and '
         'the distro and output it is plugged into (none: not plugged in). For single circuits use list_circuits.',
         screens=SCREENS, where=WHERE, limit=LIMIT, cursor=CURSOR),
    read('list_circuits', 'List the circuits',
         'The circuits of the screens: number, name, cabinets, watts, amps and the amps it may carry, its multi, where it '
         'is plugged in (distro, output, socket, legs), 2fer or 3fer, and whether it is drawn by hand. Cabinets on no '
         'circuit are counted by screen.',
         screens=SCREENS, where=WHERE,
         only=one_of('over: only the ones over what they may carry. unplugged or plugged: only those.',
                     'over', 'unplugged', 'plugged'),
         with_cabinets=yes_no('true: also the cabinets of each circuit in order, as draw_circuits takes them.'),
         limit=LIMIT, cursor=CURSOR),
    change('plug_circuits', 'Plug circuits into a distro',
           'Plug whole screens into a distro: every circuit of theirs that is not plugged in, multi by multi, onto its '
           'free outputs (screens or where, with distro). Or say which goes where with plugs: a multi onto an output, or '
           'circuits onto one socket after another. What is plugged in elsewhere moves only when a plug names it. Onto '
           'standard breakers (80%) the circuits of a screen may have to be laid out again: the person is asked first. '
           'Example: {"distro": "PD 1", "screens": ["SL", "SR"]}.',
           distro=DISTRO, screens=SCREENS, where=WHERE,
           connector=one_of('With distro: only its outputs of this kind. Left out: the multi outputs that fit.', *CONNECTORS),
           plugs=_list('One entry for each thing to plug. A multi: {"screen": "SL", "multi": 2, "distro": "PD 1", '
                       '"output": 3}. Circuits: {"screen": "SL", "circuits": [1, 2], "distro": "PD 1", "output": 5, '
                       '"socket": 1}; they take socket 1, then 2.',
                       fields('screen', 'distro', 'output', screen=SCREEN, multi=MULTI, circuits=CIRCUITS,
                              distro=DISTRO, output=OUTPUT, socket=SOCKET), 200)),
    change('unplug_circuits', 'Unplug circuits',
           'Take circuits off their distro: everything of some screens (screens or where), everything on some distros '
           '(distros), or single multis and circuits (plugs). Their typed names and cable lengths go with the plug, as by '
           'hand. Example: {"plugs": [{"screen": "SL", "multi": 2}]}.',
           destructive=True, screens=SCREENS, where=WHERE, distros=DISTROS,
           plugs=_list('One entry for each multi, or for circuits of a screen.',
                       fields('screen', screen=SCREEN, multi=MULTI, circuits=CIRCUITS), 200)),
    change('update_multis', 'Change the multis',
           'Rename multis, split one in two or join two again, and say what kind of output one is on a distro with no '
           'fixed outputs. To move one to another output use plug_circuits. Example: '
           '{"updates": [{"screen": "SL", "multi": 1, "name": "SL A"}]}.', 'updates',
           updates=_list('One entry a multi.', fields(
               'screen', 'multi', screen=SCREEN, multi=MULTI,
               name=text('Its name; its circuits are named after it. "" goes back to the one the app gives.', maxLength=100),
               split_after=integer('Split it after this many of its circuits: the rest become a multi of their own.',
                                   minimum=1, maximum=11),
               join_next=yes_no('true joins it with the multi that was split off it.'),
               output_type={'type': ['string', 'null'], 'enum': ['soca208', 'soca120', 'l2130', 'l2130e', None],
                            'description': 'What the output it is on is: soca208 (Multi 208), soca120 (Multi 120), l2130 '
                                           '(3 circuits of 208 V) or l2130e (6 Edison circuits of 120 V); null follows '
                                           'the breakout. Only on a distro with no outputs of its own.'}), 200)),
    change('name_circuits', 'Name circuits',
           'Name circuits by hand. # in a name counts 1, 2, 3 over the circuits of its entry. For a whole screen numbered '
           'its own way, set_screen_power has label_template. Example: {"names": [{"screen": "SL", "circuits": [1, 2, 3], '
           '"name": "L#"}]}.', 'names',
           names=_list('One entry for circuits of a screen.', fields(
               'screen', 'name', screen=SCREEN, circuits={**CIRCUITS, 'description': 'The circuits, each by its number on the '
                                                          'screen or its name, in order. Left out: all of them.'},
               name=text('The name. "" goes back to the one the app gives.', maxLength=100)))),
    change('share_circuits', 'Share circuits by 2fer or 3fer',
           'Put neighboring runs on one circuit with 2fers, 3fers or 4fers, or take them apart. For whole screens '
           '(screens or where), or for some circuits of one screen (screen with circuits). Runs are joined only where '
           'together they stay within what a circuit may carry; the others stay single. Sharing has to be allowed for the '
           'screen and its largest splitter large enough: set_screen_power has sharing and max_splitter.',
           'ways', screens=SCREENS, where=WHERE, screen=SCREEN, circuits=CIRCUITS,
           ways=integer('2, 3 or 4 runs on a circuit. 1 takes shared ones apart.', minimum=1, maximum=4)),
    change('draw_circuits', 'Draw circuits by hand',
           'Say which cabinets a circuit feeds, in order, as a person draws them on the Power tab. On an automatic screen '
           'only the circuits you send are drawn and the others stay automatic around them; with custom: true the whole '
           'screen is drawn by hand (turning a screen to that clears its circuits and unplugs them). A circuit takes only '
           'what it may carry. fill lays circuits over cabinets by a pattern, each as full as the screen\'s own setting '
           'says, on a screen drawn by hand.',
           'drawings', destructive=True,
           drawings=_list('One entry a screen.', fields(
               'screen', screen=SCREEN, custom=yes_no('true to draw the whole screen by hand.'),
               circuits=_list('One entry a circuit.', fields(
                   'circuit', 'cabinets', circuit=integer('The number of the circuit on the screen.', minimum=1, maximum=10000),
                   cabinets=STEPS)),
               fill=fields('pattern', pattern=one_of(
                   'The way the cable runs: the corner it starts in (tl is top left, br is bottom right), then h for rows or '
                   'v for columns. With -z every row or column starts at the same side.', *PATTERNS),
                   cabinets={**STEPS, 'description': 'The cabinets to lay circuits over, in any order. Left out: the whole '
                                                     'screen, its circuits laid new from 1.'},
                   from_circuit=integer('With cabinets: the first circuit to lay. Left out: the first free one.', minimum=1,
                                        maximum=10000))), 100),
           seconds=120.0),
    change('clear_circuits', 'Clear circuits',
           'Clear circuits. to "automatic" gives the cabinets of circuits drawn by hand back to the app, which lays them '
           'out itself. to "empty" leaves the cabinets on no circuit, to be drawn again; the other circuits keep their '
           'numbers and their plugs.',
           'to', destructive=True, screens=SCREENS, where=WHERE,
           to=one_of('What becomes of the cabinets.', 'automatic', 'empty'),
           circuits={**CIRCUITS, 'description': 'Only these of each screen, by number or name. Left out: with automatic every '
                                                'circuit drawn by hand, with empty every circuit.'}),
]

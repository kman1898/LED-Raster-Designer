"""An assistant's tools for the services and the distros: what feeds the
show, what each carries, and its settings (assistant-distros.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, number, one_of, same_as, text, yes_no
from assistant_tools import act, change, read

SYSTEMS = ('120/208', '120/240', '120', '230/400', '230')
CONNECTORS = ('soca', 'harting', 'l2130', 'l2130e', 'true1', 'powercon20', 'powerconxx', 'edison', 'l520', 'l620',
              'stagepin', 'cee16', 'cee32', 'schuko')
DISTRO = {**REF, 'description': 'The distro, by its name or its id.'}
SERVICE = {**REF, 'description': 'The service, by its name or its id.'}
DISTROS = {'type': 'array', 'items': DISTRO, 'minItems': 1, 'maxItems': 200,
           'description': 'The distros, by name or id. * stands for any letters: ["SL *"]; ["*"] is every distro.'}
SERVICES = {'type': 'array', 'items': SERVICE, 'minItems': 1, 'maxItems': 200,
            'description': 'The services, by name or id. ["*"] is every service.'}
SYSTEM = one_of('120/208 (three legs), 120/240 (two legs) and 120 are North American; 230/400 (three legs) and 230 '
                'are European.', *SYSTEMS)
RATING = number('Amps on each leg.', minimum=1, maximum=10000)

ROW = fields(
    'connector', 'count',
    connector=one_of('See list_distro_choices.', *CONNECTORS),
    count=integer('How many of them.', minimum=1, maximum=99),
    wired=one_of('line_to_neutral is 120 or 230 V, line_to_line is 208 or 240 V. Left out: what the connector takes.',
                 'line_to_neutral', 'line_to_line'),
    breaker_a=number('Breaker of each circuit, in amps. Left out: 20 in North America, 16 in Europe.',
                     minimum=1, maximum=1000),
    connector_a=number('The amps of the connector, where it is not the usual.', minimum=1, maximum=999),
    edison=one_of('For edison: the receptacle. 5-15 unless said.', '5-15', '5-20'),
    row=text('Its id from get_distro ("r1"). Keep it on a row that stays, so what is plugged in stays.', minLength=2, maxLength=5),
    same_circuits_as=text('The row whose circuits these are too, on another kind of connector. Both need as many '
                          'circuits.', minLength=2, maxLength=5))

SETTINGS = {
    'type': text('As the pull sheet lists it: "200A 24 circuits". "" lists its rating.', maxLength=60),
    'system': SYSTEM,
    'power_in': {'type': ['string', 'null'], 'maxLength': 20,
                 'description': 'What powers it, an id of list_distro_choices ("cam400", "l2130", "cee63"). It sets '
                                'rating_a too, unless that is sent.'},
    'rating_a': RATING,
    'breakers_100_rated': yes_no('Circuits may fill the whole breaker, not 80%. Changing it can lay circuits out '
                                 'again.'),
    'main_100_rated': yes_no('The legs may carry the whole rating, not 80%.'),
    'neutral_200': yes_no('true where its power in has a 200% neutral.'),
    'accept_overload': yes_no('Over its limit reads amber, not red. Only when the person asks for it.'),

    'beach': {'type': ['string', 'null'], 'maxLength': 200,
              'description': 'The beach it sits on; null for none.'},
    'service': {'type': ['string', 'null'], 'maxLength': 200,
                'description': 'Its service, of the same system; null for none.'},
    'powered_thru': {'type': ['string', 'null'], 'maxLength': 200,
                     'description': 'The distro it is cammed thru from; null is straight from its service.'},
    'leg_order': {'type': ['string', 'null'], 'maxLength': 30,
                  'description': 'How circuits of a multi land on the legs, an id of list_distro_choices '
                                 '("paired-ll"); null follows the voltage.'},
    'single_outputs_paired': yes_no('One-circuit outputs take the legs two at a time (X X Y Y Z Z), not in turns.'),
    'outputs': {'type': 'array', 'items': ROW, 'maxItems': 40,
                'description': 'All rows of outputs, in order, numbered from 1 down the rows, in place of the ones '
                               'it has. [] is a distro with no fixed outputs, which grows one for each multi plugged '
                               'in.'},
    'offers': {'type': 'array', 'maxItems': 4,
               'items': one_of('soca208 is Multi 208, soca120 Multi 120, l2130 three 208 V circuits, l2130e six '
                               'Edison circuits.', 'soca208', 'soca120', 'l2130', 'l2130e'),
               'description': 'With no fixed outputs: the types it offers in the Power tray. [] shows none; the '
                              'whole distro still plugs in.'},
    'preset': text('A preset of list_distro_choices: system, power in, rating, breakers and outputs at once. What '
                   'else is sent goes on top.', minLength=1, maxLength=200),
    'two_fer_outputs': {'type': 'array', 'items': integer('An output number.', minimum=1, maximum=999), 'maxItems': 200,
                        'description': 'All the outputs with a two-fer on them (one output, two multis). Taking one '
                                       'off unplugs both.'},
}
NAME = text('Its name. Its multis and circuits are named after it.', minLength=1, maxLength=100)

SERVICE_SET = {
    'rating_a': RATING, 'system': SYSTEM,
    'main_100_rated': yes_no('It may carry its whole rating, not 80%.'),
}

TOOLS = [
    read('list_distros', 'List the distros and services',
         'Every distro and service with its load: watts, amps and percent of the busiest leg, the limit it is held '
         'to (80% of the rating in North America, unless its main is 100% rated), balance, service and screens, and '
         'what is plugged into none. Hidden screens are left out.',
         limit=LIMIT, cursor=CURSOR),
    read('get_distro', 'Read one distro',
         'One distro: its settings, and every output with its free circuits and, for each in use, the screen, '
         'circuit, amps and legs.',
         'distro', distro=DISTRO),
    read('list_distro_choices', 'List what a distro can be',
         'What the settings of a distro take: systems, power ins, output connectors and types, leg orders, beaches, '
         'and presets.'),
    change('add_distro', 'Add a distro',
           'Add a distro, by the person\'s default or a preset. Example: name "SL", set {"preset": "400A 3φ: 8 × '
           'Socapex 120V + 8 × Socapex 208V", "service": "House"}.',
           name=NAME, set=same_as(fields(**SETTINGS), 'update_distros, in set,'), idempotent=False),
    change('update_distros', 'Change distros',
           'Change distros: `set` the same on several (`distros`), or `updates`, one entry each. A distro that feeds '
           'a locked screen is refused. Where circuits are laid out again the answer says so for each screen, in a '
           'dry_run too (laid_out_again: the circuits before and now). Tell the person: the cabling changes.',
           distros=DISTROS, set=fields(**SETTINGS),
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a distro.',
                    'items': fields('distro', distro=DISTRO, name=NAME, **SETTINGS)}),
    change('order_distros', 'Put the distros in order',
           'Order the distros as the Power tray and the paperwork list them; the ones left out follow. Nothing '
           'plugged in moves. Example: {"distros": ["SL", "SR", "Roof"]}.',
           'distros', distros={'type': 'array', 'items': DISTRO, 'minItems': 1, 'maxItems': 200,
                               'description': 'The distros, first to last, each by its name or its id.'}),
    change('delete_distros', 'Remove distros',
           'Remove distros. Their multis are left on no distro and lose the lengths typed for them.',
           'distros', distros=DISTROS, destructive=True),
    change('add_service', 'Add a service',
           'Add a service: the house power, a generator. Distros go on it with service of update_distros.',
           name=text('Its name.', minLength=1, maxLength=100), set=fields(**SERVICE_SET), idempotent=False),
    change('update_services', 'Change services',
           'Change services: `set` the same on several (`services`), or `updates`, one entry each. The system can '
           'only change while no distro is on it.',
           services=SERVICES, set=fields(**SERVICE_SET),
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a service.',
                    'items': fields('service', service=SERVICE, name=text('Its name.', minLength=1, maxLength=100),
                                    **SERVICE_SET)}),
    change('delete_services', 'Remove services',
           'Remove services. The distros on them stay, on no service.',
           'services', services=SERVICES, destructive=True),
    change('balance_distros', 'Balance the legs',
           "Even out the legs of distros by moving multis and circuits between its outputs. Multis renumber, so use "
           "it before cables are labeled, or when asked. dry_run says what would move and the amps before and after. "
           "A locked screen's circuits stay.",
           'distros', distros=DISTROS,
           back_to_order=yes_no('true takes an earlier balance back: multis numbered in the order of the screens.')),
    act('save_distro_preset', 'Save a distro preset',
        "Save a distro's setup as a preset for every show on this computer. Undo does not take it back.",
        'distro', 'name', distro=DISTRO, name=text('The name of the preset.', minLength=1, maxLength=100)),
    act('delete_distro_preset', 'Delete a saved distro preset',
        'Delete a saved distro preset, for every show on this computer. Undo does not bring it back.',
        'name', name=text('The preset, by its name in list_distro_choices.', minLength=1, maxLength=200),
        destructive=True),
]

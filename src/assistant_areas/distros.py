"""An assistant's tools for the services and the distros: what feeds the
show, what each carries, and its settings (assistant-distros.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, number, one_of, text, yes_no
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
SYSTEM = one_of('The power system: 120/208 (three legs), 120/240 (two legs) and 120 are North American, 230/400 '
                '(three legs) and 230 are European.', *SYSTEMS)
RATING = number('Amps on each leg.', minimum=1, maximum=10000)

ROW = fields(
    'connector', 'count',
    connector=one_of('What the outputs are. list_distro_choices names each and the systems it goes with.', *CONNECTORS),
    count=integer('How many of them.', minimum=1, maximum=99),
    wired=one_of('line_to_neutral (120 V, or 230 V) or line_to_line (208 or 240 V). Left out: what the connector takes.',
                 'line_to_neutral', 'line_to_line'),
    breaker_a=number('The breaker of each circuit, in amps. Left out: 20 in North America, 16 in Europe.',
                     minimum=1, maximum=1000),
    connector_a=number('The amps of the connector, where it is not the usual.', minimum=1, maximum=999),
    edison=one_of('For edison: the receptacle. 5-15 unless said.', '5-15', '5-20'),
    row=text('The row\'s own id, as get_distro gives it ("r1"). Keep it on a row that stays, so what is plugged in '
             'stays too.', minLength=2, maxLength=5),
    same_circuits_as=text('The row id this row shares its circuits with: one set of circuits on two kinds of '
                          'connectors. Both rows must have as many circuits.', minLength=2, maxLength=5))

SETTINGS = {
    'type': text('What the distro is, as the pull sheet lists it: "200A 24 circuits". "" lists its rating.', maxLength=60),
    'system': SYSTEM,
    'power_in': {'type': ['string', 'null'], 'maxLength': 20,
                 'description': 'What powers it, an id of list_distro_choices ("cam400", "l2130", "cee63"); null is not '
                                'said. Setting it also sets rating_a to its own amps, unless rating_a is sent too.'},
    'rating_a': RATING,
    'breakers_100_rated': yes_no('true where its circuit breakers are 100% rated: circuits then fill to the whole '
                                 'breaker. false holds them to 80% (North America). Changing it can lay the circuits of '
                                 'its screens out again; the answer says which.'),
    'main_100_rated': yes_no('true where its main is 100% rated: the legs may carry the whole rating, not 80%.'),
    'neutral_200': yes_no('true where its power in has a 200% neutral.'),
    'accept_overload': yes_no('true to accept that it is over its limit: it then reads amber, not red. Only when the '
                              'person asks for it.'),

    'beach': {'type': ['string', 'null'], 'maxLength': 200,
              'description': 'The beach it sits on, by a name of list_distro_choices; null takes it off its beach.'},
    'service': {'type': ['string', 'null'], 'maxLength': 200,
                'description': 'The service it is on, by name or id, of the same system; null takes it off.'},
    'powered_thru': {'type': ['string', 'null'], 'maxLength': 200,
                     'description': 'The distro that powers it (cam thru), by name or id; null is straight from its service.'},
    'leg_order': {'type': ['string', 'null'], 'maxLength': 30,
                  'description': 'How the circuits of a multi land on the legs, an id of list_distro_choices '
                                 '("paired-ll"); null follows the voltage.'},
    'single_outputs_paired': yes_no('true where its one-circuit outputs take the legs two at a time (X X Y Y Z Z), '
                                    'false where they take turns.'),
    'outputs': {'type': 'array', 'items': ROW, 'maxItems': 40,
                'description': 'Every row of outputs on its face, in order; the outputs are numbered from 1 down the '
                               'rows. It replaces the rows it has. [] is a distro with no fixed outputs, which grows '
                               'an output for each multi plugged into it.'},
    'offers': {'type': 'array', 'maxItems': 4,
               'items': one_of('soca208 is Multi 208, soca120 is Multi 120, l2130 is L21-30 (three 208 V circuits), '
                               'l2130e is L21-30 Edison (six 120 V circuits).', 'soca208', 'soca120', 'l2130', 'l2130e'),
               'description': 'For a distro with no fixed outputs: every type of output it offers the screens. The Power '
                              'tray shows one of each to drag onto a screen. [] shows none; the whole distro still '
                              'plugs in.'},
    'preset': text('Set it up from a preset of list_distro_choices, by name: system, power in, rating, breakers and '
                   'outputs at once. Anything else sent goes on top.', minLength=1, maxLength=200),
    'two_fer_outputs': {'type': 'array', 'items': integer('An output number.', minimum=1, maximum=999), 'maxItems': 200,
                        'description': 'The Socapex outputs with a two-fer on them (one output, two multis), all of '
                                       'them. Taking one off unplugs both its multis.'},
}
NAME = text('Its name. Its multis and circuits are named after it.', minLength=1, maxLength=100)

SERVICE_SET = {
    'rating_a': RATING, 'system': SYSTEM,
    'main_100_rated': yes_no('true where its main is 100% rated: it may carry its whole rating, not 80% (North America).'),
}

TOOLS = [
    read('list_distros', 'List the distros and services',
         'Every distro with what it carries: watts, amps on each leg, the busiest leg as a percent of the rating, the '
         'limit it is held to (80% of the rating in North America unless its main is 100% rated), how far the legs are '
         'out of balance, its service and its screens. The services come along with the same figures, and what is '
         'plugged into no distro. Hidden screens are left out of every load.',
         limit=LIMIT, cursor=CURSOR),
    read('get_distro', 'Read one distro',
         'One distro: its settings, its rows of outputs, and every output with its free circuits and, for each circuit '
         'in use, the screen, the circuit and its amps and legs.',
         'distro', distro=DISTRO),
    read('list_distro_choices', 'List what a distro can be',
         'What the settings of a distro take: systems, power ins, output connectors, the output types a distro with no '
         'fixed outputs offers, leg orders, the beaches of the '
         'show, and the presets, the app\'s own and the saved ones.'),
    change('add_distro', 'Add a distro',
           'Add a distro, as the preferences have a new one unless the settings say otherwise. Example: name "SL", '
           'set {"preset": "400A 3φ: 8 × Socapex 120V + 8 × Socapex 208V", "service": "House"}.',
           name=NAME, set=fields(**SETTINGS), idempotent=False),
    change('update_distros', 'Change distros',
           'Change settings of distros. Either `set` one set of values on several (`distros`), or send `updates`, one '
           'entry a distro. A distro that feeds a locked screen is refused. A change that lays circuits out again says '
           'so for each screen, in a dry_run too: laid_out_again, with the circuits that were and the ones there are now '
           '([name, cabinets]). Tell the person: the cabling changes.',
           distros=DISTROS, set=fields(**SETTINGS),
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a distro.',
                    'items': fields('distro', distro=DISTRO, name=NAME, **SETTINGS)}),
    change('order_distros', 'Put the distros in order',
           'Put the distros in an order: the one the Power tray, the pull sheet and the binder list them in. Name them '
           'first to last; the ones left out follow in the order they have. Nothing plugged in moves. Example: '
           '{"distros": ["SL", "SR", "Roof"]}.',
           'distros', distros={'type': 'array', 'items': DISTRO, 'minItems': 1, 'maxItems': 200,
                               'description': 'The distros, first to last, each by its name or its id.'}),
    change('delete_distros', 'Remove distros',
           'Remove distros from the show. Their multis are left on no distro and lose the lengths typed for them. The '
           'person is asked first.',
           'distros', distros=DISTROS, destructive=True),
    change('add_service', 'Add a service',
           'Add a service: the house power, a generator. Distros go on it with update_distros, service.',
           name=text('Its name.', minLength=1, maxLength=100), set=fields(**SERVICE_SET), idempotent=False),
    change('update_services', 'Change services',
           'Change services. Either `set` one set of values on several (`services`), or send `updates`, one entry a '
           'service. The system of a service can only change while no distro is on it.',
           services=SERVICES, set=fields(**SERVICE_SET),
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a service.',
                    'items': fields('service', service=SERVICE, name=text('Its name.', minLength=1, maxLength=100),
                                    **SERVICE_SET)}),
    change('delete_services', 'Remove services',
           'Remove services. The distros on them stay, on no service. The person is asked first.',
           'services', services=SERVICES, destructive=True),
    change('balance_distros', 'Balance the legs',
           'Even out the load on the legs of distros, by moving multis and circuits between the outputs of the same '
           'distro. A locked screen keeps its circuits where they are and is listed under refused; the rest moves around '
           'it. It renumbers multis, so use it before the cables are labeled, or when the person asks. A dry_run '
           'says what would move and the amps before and after. With back_to_order, the multis go back to being numbered '
           'in the order of the screens instead.',
           'distros', distros=DISTROS,
           back_to_order=yes_no('true takes an earlier balance back: multis numbered in the order of the screens.')),
    act('save_distro_preset', 'Save a distro preset',
        'Save a distro\'s setup, its system, power in, rating, breakers and outputs, as a preset for every show on this '
        'computer. It is not part of the show, so undo does not take it back.',
        'distro', 'name', distro=DISTRO, name=text('The name of the preset.', minLength=1, maxLength=100)),
    act('delete_distro_preset', 'Delete a saved distro preset',
        'Delete a distro preset somebody saved, for every show on this computer. Undo does not bring it back. The '
        'person is asked first.',
        'name', name=text('The preset, by its name in list_distro_choices.', minLength=1, maxLength=200),
        destructive=True),
]

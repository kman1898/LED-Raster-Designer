"""An assistant's tools for the Power Settings of the screens: what their
panels draw, what a circuit may carry, and how the circuits are laid out and
shown (assistant-power.js)."""
from assistant_schema import CURSOR, JUMPERS, LIMIT, SCREENS, WHERE, fields, integer, number, one_of, text, yes_no
from assistant_tools import change, read

from .circuits import PATTERNS

BREAKOUTS = ('soca-true1', 'soca-powercon', 'soca-edison', 'soca-l620', 'l2130-true1', 'l2130-powercon', 'l2130-edison')
COLOR = text('A color, like "#FF0000".', minLength=4, maxLength=7)


def _watts(what):
    return {'type': ['number', 'null'], 'minimum': 0, 'maximum': 100000, 'description': what}


def _supply(what):
    return {'anyOf': [{'type': 'string', 'enum': ['pfc', 'nopfc', 'same_as_show']},
                      {'type': 'number', 'minimum': 0, 'maximum': 100}], 'description': what}


TOOLS = [
    read('get_screen_power', 'Read the power settings of screens',
         'The Power Settings of the screens, with what each circuit may carry, the cabinets on one, and the '
         'circuits, watts and amps in all. For single circuits use list_circuits.',
         screens=SCREENS, where=WHERE, limit=LIMIT, cursor=CURSOR),
    change('set_screen_power', 'Change the power settings of screens',
           'Change the Power Settings of screens. Voltage, amperage, watts, brightness, fill, numbering, pattern and '
           'sharing lay the circuits out again, and a circuit that changes comes off its distro: the answer and a '
           'dry_run say which (laid_out_again). Screens of a group share these settings. Example: {"screens": '
           '["SL"], "set": {"voltage": 208, "amperage": 20}}.',
           destructive=True, screens=SCREENS, where=WHERE,
           set=fields(
               voltage=integer('Volts at the panels: 120, 208, 220, 230, 240 or other. A breakout that does not go '
                               'with it changes to one that does.', minimum=1, maximum=1000),
               amperage=number('The breaker each circuit is on, in amps: a circuit never carries more. On a North '
                               'American distro with standard breakers it carries 80% of it.',
                               minimum=0.1, maximum=1000),
               watts=_watts('Watts of one cabinet at full white. null or 0 for none.'),
               average_watts=_watts('Watts of one cabinet on average. null or 0 for none.'),
               idle_watts=_watts('Watts of one cabinet lit at 0%, for every screen with this panel. null or 0 for '
                                 'none.'),
               brightness=integer('The brightness the screen runs at, in percent: it lowers the watts planned for.', minimum=0,
                                  maximum=100),
               plan_by_average=yes_no('true to fill the circuits by the average watts, false by full white.'),
               fill=one_of('organized: whole rows or columns. maximize: each as full as it goes. walk: along the '
                           'pattern.', 'organized', 'maximize', 'walk'),
               numbering=one_of('Where a row or column takes more than one circuit: across first or down first.', 'across', 'down'),
               pattern=one_of('The corner it starts in (tl is top left, br bottom right), then h for rows or v for '
                              'columns; -z starts every one at the same side.', *PATTERNS),
               breakout=one_of('soca- is a multi of 6 circuits; l2130- is an L21-30 box, 3 circuits of 208 V, or 6 '
                               'of 120 V for Edison.',
                               *BREAKOUTS),
               panel_input=one_of('What plugs into the panels, where the breakout does not say it.', 'true1', 'powercon'),
               sharing=yes_no('true to put neighboring runs on one circuit with splitters, as many as fit.'),
               max_splitter=integer('The largest splitter with sharing on: 2 is a 2fer, 3 a 3fer.', minimum=2, maximum=24),
               **JUMPERS,
               label_template=text('How circuits that are not plugged in are named, # is the number: "S1-#".', minLength=1,
                                   maxLength=100),
               supply=_supply('LED power supplies, for the neutral: pfc (active PFC), nopfc, the percent of third '
                              'harmonic, or same_as_show.'),
               line_width=integer('Width of the lines on the Power tab.', minimum=1, maximum=100),
               label_size=integer('Size of the circuit names on the Power tab.', minimum=1, maximum=500),
               random_colors=yes_no('Each circuit in a color of its own.'),
               color_by_circuit=yes_no('Cabinets colored by circuit, 1 to 6 of each multi.'),
               circuit_colors={**fields(**{k: COLOR for k in 'ABCDEF'}), 'description': 'With color_by_circuit: colors of '
                                                                                        'circuits 1 (A) to 6 (F) of a multi. The '
                                                                                        'ones left out stay.'},
               show_names=yes_no('Show the names of the circuits.'),
               show_splitter_tags=yes_no('Show the 2fer and 3fer tags.'),
               show_amps=yes_no('Show the amps of each circuit.'),
               show_cable_tags=yes_no('Show the cables of each circuit.'),
               show_brackets=yes_no('Show a bracket over the circuits of each multi.')),
           show_supply=_supply('The LED power supplies of the whole show: pfc, nopfc or a percent.'),
           seconds=120.0),
]

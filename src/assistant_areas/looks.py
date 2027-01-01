"""An assistant's tools for how screens are drawn (assistant-looks.js): the
names, labels, colors and grid of the Pixel Map, Cabinet ID, the Show Look
and Header/Footer."""
from assistant_schema import CURSOR, LIMIT, SCREENS, WHERE, fields, integer, number, one_of, text, yes_no
from assistant_tools import act, change, read


def color(says):
    return text(says + ', as #RRGGBB.', minLength=7, maxLength=7)


SIZE = {'minimum': 8, 'maximum': 200}
PERCENT = {'minimum': 0, 'maximum': 100}
PIXEL_MAP = fields(
    name=yes_no('The screen\'s name.'), size_in_pixels=yes_no('Its size in pixels, under the name.'),
    size_in_meters=yes_no('Its size in meters.'), size_in_feet=yes_no('Its size in feet and inches.'),
    fractional_inches=yes_no('Inches as fractions.'), weight=yes_no('Its weight.'),
    info=yes_no('The line of figures at its foot: panel, columns and rows, cabinets.'), info_size=integer('Height of that line.', **SIZE),
    label_size=integer('Size of the name and the labels.', **SIZE), label_color=color('Color of the name and the labels'),
    place_top_left=yes_no('X and Y at the top left corner.'), place_top_right=yes_no('X and Y at the top right corner.'),
    place_bottom_left=yes_no('X and Y at the bottom left corner.'), place_bottom_right=yes_no('X and Y at the bottom right corner.'),
    grid=yes_no('Lines around each cabinet. One setting for the Pixel Map, Cabinet ID, Data and Power.'),
    grid_width=integer('Width of the lines in pixels, for all four tabs.', minimum=1, maximum=20), grid_color=color('Color of the lines'),
    circle_with_x=yes_no('A circle and a cross over the whole screen.'))
FILL = fields(
    color1=color('First cabinet color'), color2=color('Second cabinet color'), see_through=yes_no('No fill at all.'),
    pattern=one_of('How the cabinets take their colors. checker uses color1 and color2, the others pattern_colors.',
                   'checker', 'diagonal', 'cycle', 'row', 'column'),
    pattern_colors={'type': 'array', 'minItems': 1, 'maxItems': 64, 'items': color('One color'),
                    'description': 'The colors of the other patterns, in order, each as #RRGGBB.'},
    gradient=yes_no('A gradient over the colors.'), gradient_type=one_of('Its shape.', 'linear', 'radial'),
    gradient_over=one_of('One across the whole screen, or one on each cabinet.', 'screen', 'panel'),
    gradient_alternate=yes_no('With panel: every other cabinet is turned around.'),
    gradient_angle=integer('Linear: its direction in degrees.', minimum=0, maximum=359),
    gradient_opacity=integer('How strong it is, in percent.', **PERCENT),
    gradient_blend=one_of('How it mixes with the colors under it.', 'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten',
                          'color-dodge', 'color-burn', 'hard-light', 'soft-light'),
    gradient_center_x=integer('Radial: its center, in percent of the width.', minimum=-50, maximum=150),
    gradient_center_y=integer('Radial: its center, in percent of the height.', minimum=-50, maximum=150),
    gradient_radius=integer('Radial: its size, in percent.', minimum=10, maximum=400),
    gradient_stops={'type': 'array', 'minItems': 2, 'maxItems': 32, 'description': 'Its colors, from 0 to 100 percent along it.',
                    'items': fields('at', 'color', at=number('Percent along it.', **PERCENT), color=color('The color there'))})
CABINET_ID = fields(
    name=yes_no('The screen\'s name on this tab.'), name_size=integer('Its size.', **SIZE),
    numbers=yes_no('The cabinets\' numbers.'),
    number_style=one_of('"A1 A2 A3": letter for the row, numbers across. "1,1 1,2 1,3": row, column. "A1 B1 C1": letters across, '
                        'number for the row.', 'A1 A2 A3', '1,1 1,2 1,3', 'A1 B1 C1'),
    number_place=one_of('Where in the cabinet.', 'top-left', 'center'),
    number_size=integer('Their size.', **SIZE), number_color=color('Their color'), grid_color=color('Color of the lines on this tab'))
SHOW_LOOK = fields(size_in_pixels=yes_no('The screen\'s size in pixels under its name.'), place=yes_no('X and Y at its top left corner.'))
HEADER_FOOTER = fields(name=yes_no('The screen\'s name on this tab.'), name_size=integer('Its size.', **SIZE),
                       bar_color=color('Color of its bars'), bar_text_color=color('Color of the sizes written on them'))
TAB = one_of('The tab it is drawn on.', 'pixel_map', 'cabinet_id', 'show_look', 'data', 'power', 'header_footer')

TOOLS = [
    read('get_looks', 'Read how screens are drawn',
         'How screens are drawn: names, labels, grid, colors and gradient, in the same groups and words set_looks takes, '
         'and where their labels were moved to.',
         screens=SCREENS, where=WHERE, limit=LIMIT, cursor=CURSOR),
    change('set_looks', 'Change how screens are drawn',
           'Set the names, labels, colors, cabinet grid, gradient and cabinet numbers of screens. Send only what should '
           'change. Examples: pixel_map: {"weight": true, "label_size": 40}; fill: {"color1": "#203040", "color2": '
           '"#405060"}; cabinet_id: {"number_style": "A1 B1 C1"}. The colors and labels of cables are on the Data and '
           'Power tabs and are not set here.',
           screens=SCREENS, where=WHERE, pixel_map=PIXEL_MAP, fill=FILL, cabinet_id=CABINET_ID, show_look=SHOW_LOOK,
           header_footer=HEADER_FOOTER),
    change('place_labels', 'Move the names and labels of screens',
           'Move a screen\'s name or labels away from where the app puts them, or send them back. x and y are pixels right '
           'and down from that place, in the screen\'s own frame. Where a group shows one name for the whole wall, that '
           'name moves.',
           'tab', screens=SCREENS, where=WHERE, tab=TAB,
           what=one_of('name (the default): the screen\'s name. lines: the lines under it. info: the line of figures at the '
                       'foot, on the Pixel Map.', 'name', 'lines', 'info'),
           x=number('Pixels right.', minimum=-100000, maximum=100000), y=number('Pixels down.', minimum=-100000, maximum=100000),
           reset=yes_no('true: back to where the app puts it, in place of x and y.')),
    change('reset_show_look', 'Show Look back to the Pixel Map',
           'Put screens in the Show Look back where the Pixel Map has them: same place, turn and canvas. Their canvas\'s '
           'Show Look size goes back too. From then on they follow the Pixel Map.',
           screens=SCREENS, where=WHERE),
    act('set_cabinet_id_layout', 'Cabinet ID as hung or as on the Pixel Map',
        'Draw the whole Cabinet ID tab as the screens hang in the Show Look, or as the Pixel Map has them. One setting for '
        'the whole show, and no undo step.',
        'layout', layout=one_of('Which layout.', 'pixel_map', 'show_look'), idempotent=True),
]

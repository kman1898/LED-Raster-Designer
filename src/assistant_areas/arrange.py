"""An assistant's tools that place screens (assistant-arrange.js)."""
from assistant_schema import REF, SCREENS, WHERE, fields, number, one_of, yes_no
from assistant_tools import change

LAYOUT = one_of('Where: the Pixel Map (the default), or the Show Look.', 'pixel_map', 'show_look')
SPOT = {'minimum': -1000000, 'maximum': 1000000}
QUARTER = {'type': 'integer', 'enum': [0, 90, 180, 270]}

TOOLS = [
    change('arrange_screens', 'Move, line up or space out screens',
           'Move screens by a distance, line them up, or space them evenly. A screen in a group takes its whole group '
           'along, as one block. For exact places use update_screens (x, y). align lines up an edge or the middle with '
           'the others, or with their canvas. space puts them one after another in the order they stand now: with gap '
           'that far apart, without it evenly between the outer two. Examples: move: {"x": 0, "y": 128}; align: '
           '"middle", to: "canvas"; space: "across", gap: 0.',
           screens=SCREENS, where=WHERE, layout=LAYOUT,
           move=fields(x=number('Pixels right (left if negative).', **SPOT), y=number('Pixels down (up if negative).', **SPOT)),
           align=one_of('left, center and right line up side to side; top, middle and bottom up and down; both centers '
                        'on the canvas.', 'left', 'center', 'right', 'top', 'middle', 'bottom', 'both'),
           to=one_of('What align lines up with: the screens named (the default), or the canvas each is on.', 'screens', 'canvas'),
           space=one_of('Side by side, or one under another.', 'across', 'down'),
           gap=number('With space: pixels between two. 0 is edge to edge.', minimum=-100000, maximum=100000)),
    change('turn_screens', 'Turn screens',
           'Turn whole screens by quarter turns, clockwise, as they are hung or as the raster holds them. Example: set: '
           '{"turn": 90}.',
           'set', screens=SCREENS, where=WHERE, set=fields(
               turn={**QUARTER, 'description': 'Degrees clockwise on the Pixel Map; 0 is upright.'},
               labels_turn=yes_no('The name and labels turn with the screen.'),
               width_and_height_turn=yes_no('X and Y turn with the screen: its columns count along the turned side.'),
               show_turn={'type': ['string', 'integer'], 'enum': ['same', 0, 90, 180, 270],
                          'description': 'Degrees clockwise in the Show Look alone; same follows turn.'})),
    change('order_screens', 'Order the Screens list',
           'Move screens in the Screens list, which is also how they lie on top of one another (the top one is in front) '
           'and the order of the binder. They go in the order you name them. A group stays together. To set the whole '
           'order, name every screen, with place: "top".',
           'screens', 'place', screens=SCREENS,
           place=one_of('Where they go: the top or the bottom of the list, or right above or below the screen in `beside`.',
                        'top', 'bottom', 'above', 'below'),
           beside={**REF, 'description': 'With above and below: the screen they go next to.'}),
    change('set_screens_visible', 'Show or hide screens',
           'Hide screens, or show them again (the eye in the Screens list). A hidden screen is in no drawing, no total '
           'and no paperwork until it is shown.',
           'visible', screens=SCREENS, where=WHERE, visible=yes_no('true shows them, false hides them.')),
    change('move_screens_to_canvas', 'Move screens to another canvas',
           'Move screens to another canvas, at the same x and y. With layout show_look only the Show Look moves, and the '
           'Pixel Map stays. Name every screen of a group to keep the group; one moved alone leaves its group.',
           'canvas', screens=SCREENS, where=WHERE, layout=LAYOUT,
           canvas={**REF, 'description': 'The canvas they go to (name or id).'}),
]

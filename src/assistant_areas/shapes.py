"""An assistant's tools for walls that are not flat (assistant-shapes.js): the
curve, angles at single seams, corners and a panel's lock positions."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, WHERE, fields, integer, number, one_of, text, yes_no
from assistant_tools import change, read

SCREEN = {**REF, 'description': 'The screen, by its name or its id.'}
DEGREES = 'Minus turns the pixels closer together, plus turns them farther apart.'

TOOLS = [
    read('get_shapes', 'Read curves, angles and corners',
         'For each wall (a screen, or the screens of a group that stand together): its curve and what came out of it '
         '(bars, angles, sweep, how far off the drawing), the angle at each bent seam, the corners, and the angles its '
         'panels lock at. Panels count from the left end of the wall. ' + DEGREES,
         screens=SCREENS, where=WHERE, limit=LIMIT, cursor=CURSOR),
    change('set_curves', 'Curve walls',
           'Curve whole walls, change their curve or take it off. Give how much it curves once: percent of a full circle, '
           'degrees of sweep, or radius_m. The app picks the bars and the angles; get_shapes shows them. Example: '
           'screens: ["Main"], on: true, degrees: 45, bend: "concave".',
           screens=SCREENS, where=WHERE, on=yes_no('true: curved. false: flat again.'),
           percent=number('Percent of a full circle.', minimum=0, maximum=100), degrees=number('Degrees of sweep.', minimum=0, maximum=360),
           radius_m=number('Radius to the front face, in meters.', minimum=0.1, maximum=10000),
           bend=one_of('concave: the ends come toward the audience. convex: the middle does.', 'concave', 'convex'),
           fit=one_of('What to prefer: the fewest different angles, the most even curve, or the closest to the drawing.',
                      'simplest', 'even', 'tightest'),
           build_from={'anyOf': [one_of('Where the crew starts.', 'center', 'left', 'right'),
                                 number('Or a spot in panels: 8 is the middle of panel 8, 8.5 the seam after it.', minimum=0.5)],
                       'description': 'Where the crew starts: center, left, right, or a spot in panels (8.5 is the seam after panel 8).'},
           close_enough_mm=number('How far off the drawing is still fine, in mm.', minimum=0, maximum=10000),
           build=text('One of the builds get_shapes lists, by its id, or "auto".', maxLength=200),
           side=integer('With build, on a wall with corners: the side it is for, 1 from the left. Each side is built on '
                        'its own.', minimum=1, maximum=51)),
    change('set_angles', 'Set the angle at seams',
           'Bend a wall by hand at single seams, or set a curved wall\'s seams by hand. 0 is flat. ' + DEGREES + ' Only '
           'angles the panel locks at are taken (get_shapes lists them). On a flat wall the bars move so that two meet at '
           'the seam. Example: screen: "Main", angles: [{"after_panel": 4, "degrees": -5}].',
           'screen', 'angles', screen=SCREEN,
           angles={'type': 'array', 'minItems': 1, 'maxItems': 300, 'description': 'One entry a seam.', 'items': fields(
               'after_panel', after_panel=integer('The seam after this panel, from the left end of the wall.', minimum=1),
               degrees=number('The angle. ' + DEGREES, minimum=-45, maximum=45),
               auto=yes_no('true, on a curved wall: the app picks this angle again.'))}),
    change('set_corners', 'Set corners',
           'Fold a screen 90 degrees at a seam or through the middle of a panel, or take a corner out. Corners need room '
           'between them for their bars.',
           'screen', 'corners', screen=SCREEN,
           corners={'type': 'array', 'minItems': 1, 'maxItems': 50, 'description': 'One entry a corner.', 'items': fields(
               'at', 'turn', at=number('8 is the middle of panel 8, 8.5 the seam after panel 8. In a group, 0.5 and the last '
                                       'panel plus 0.5 are the seams with the next screens.', minimum=0.5),
               turn=one_of('interior: the two sides face each other. exterior: they face away. none: no corner.',
                           'interior', 'exterior', 'none'))}),
    change('set_lock_positions', 'Set the angles a panel locks at',
           'The angles the frame of a panel model locks at, for every screen of this show that uses it. The app needs them '
           'to curve or bend a wall; most panels have none until somebody reads them off the maker\'s manual. Ask the '
           'person, do not guess. ' + DEGREES + ' Curved walls of that panel are worked out again.',
           screens=SCREENS, where=WHERE,
           degrees={'type': 'array', 'minItems': 1, 'maxItems': 40, 'items': {'type': 'number', 'minimum': -45, 'maximum': 45},
                    'description': 'All of them, such as [-5, 5]. Flat is always one.'},
           reset=yes_no('true: back to what the panel library has, or none.')),
]

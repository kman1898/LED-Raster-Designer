"""An assistant's tools for where screens stand on the 3D stage
(assistant-stage3d.js)."""
from assistant_schema import CURSOR, LIMIT, SCREENS, WHERE, fields, number, one_of, yes_no
from assistant_tools import change, read

FAR = {'minimum': -1000, 'maximum': 1000}
TURN = {'minimum': -180, 'maximum': 180}


def spot(says):
    return fields(
        x_m=number(f'{says}Meters left (minus) or right of the middle of the stage.', **FAR),
        y_m=number(f'{says}Height of its bottom edge in meters; 0 stands on the floor.', **FAR),
        z_m=number(f'{says}Meters upstage (minus) or toward the audience.', **FAR),
        pitch=number(f'{says}Degrees tilted forward or back.', **TURN), yaw=number(f'{says}Degrees turned left or right.', **TURN),
        roll=number(f'{says}Degrees leaned sideways.', **TURN))


TOOLS = [
    read('get_3d_positions', 'Read 3D positions',
         'Where screens stand on the 3D stage: meters to the middle of the bottom edge, and pitch, yaw and roll in degrees. '
         'A group stands as one wall, so its figures are the whole group\'s, and each of its screens has its own beside them.',
         screens=SCREENS, where=WHERE, limit=LIMIT, cursor=CURSOR),
    change('place_in_3d', 'Place screens on the 3D stage',
           'Put screens at a place on the 3D stage (set), move them from where they are (move), or send them back to where '
           'the Show Look has them (reset). A group moves and turns as one wall. Only the 3D tab changes: the Pixel Map and '
           'the Show Look stay. Example: screens: ["SL"], set: {"x_m": -4.5, "yaw": 30}.',
           screens=SCREENS, where=WHERE, set=spot(''), move=spot('By how much. '),
           reset=one_of('position, rotation, or all of it.', 'position', 'rotation', 'all'),
           out_of_group=yes_no('true: a screen of a group moves on its own, and the group stays.')),
]

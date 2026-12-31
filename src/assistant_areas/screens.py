"""An assistant's tools for the screens (assistant-screens.js)."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, WHERE, fields, integer, number, one_of, text, yes_no
from assistant_tools import change, read

# What a screen may be set to: the fields of Screen Info, in the words of
# the app. The page puts them through the same fields a hand types in.
SET = {
    'name': text('Its name.', minLength=1, maxLength=200),
    'columns': integer('Cabinets across.', minimum=1, maximum=1000),
    'rows': integer('Cabinets down.', minimum=1, maximum=1000),
    'x': number('Left edge on the Pixel Map, in pixels. A screen in a group moves its whole group: '
                'x is then the left edge of the group.', minimum=-1000000, maximum=1000000),
    'y': number('Top edge on the Pixel Map, in pixels. For a screen in a group, the top edge of the group.',
                minimum=-1000000, maximum=1000000),
    'show_x': number('Left edge in the Show Look, in pixels.', minimum=-1000000, maximum=1000000),
    'show_y': number('Top edge in the Show Look, in pixels.', minimum=-1000000, maximum=1000000),
    'cabinet_width': integer('Pixels across one cabinet. Changing it forgets the panel picked from the library.',
                             minimum=1, maximum=10000),
    'cabinet_height': integer('Pixels down one cabinet. Changing it forgets the panel picked from the library.',
                              minimum=1, maximum=10000),
    'panel_width_mm': number('Width of one cabinet in millimeters. Changing it forgets the panel picked from the library.',
                             minimum=1, maximum=100000),
    'panel_height_mm': number('Height of one cabinet in millimeters. Changing it forgets the panel picked from the library.',
                              minimum=1, maximum=100000),
    'panel_weight': number('Weight of one cabinet, in weight_unit. 0 is no weight.', minimum=0, maximum=10000),
    'weight_unit': one_of('The unit of panel_weight. Set alone, it relabels the figure.', 'kg', 'lb'),
    'panel_name': text('The name of the panel. "" forgets it.', maxLength=200),
}

TOOLS = [
    read('list_screens', 'List the screens',
         'The screens in the order of the app\'s Screens list: id, name, canvas, group, columns and rows, size and '
         'place in pixels, locked, hidden.',
         where=WHERE, limit=LIMIT, cursor=CURSOR),
    read('get_screen', 'Read one screen',
         'Everything Screen Info shows of one screen, its panel, and how many data ports and power circuits it takes.',
         'screen', screen={**REF, 'description': 'The screen, by its name or its id.'}),
    change('update_screens', 'Change screens',
           'Change names, sizes, places and panel figures of screens. Either `set` one set of values on several screens '
           '(`screens` or `where`), or send `updates`, one entry a screen with its own values. A locked screen is '
           'refused. It cannot lock or unlock.',
           screens=SCREENS, where=WHERE, set=fields(**{k: v for k, v in SET.items() if k != 'name'}),
           updates={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'description': 'One entry a screen.',
                    'items': fields('screen', screen={**REF, 'description': 'The screen, by its name or its id.'}, **SET)}),
    change('set_screens_locked', 'Lock or unlock screens',
           'Lock screens, or unlock them. Unlock ONLY when the person has asked for that screen to be unlocked, never to '
           'get past a refusal: if a change is refused because of a lock, tell the person which screens are locked and '
           'ask. A lock is shared by a whole screen group. A screen stays as you leave it. It is always a call of its '
           'own, never part of a batch, and its own undo step.',
           'screens', 'locked', screens=SCREENS, locked=yes_no('true to lock them, false to unlock them.'),
           destructive=True, batch=False),
]

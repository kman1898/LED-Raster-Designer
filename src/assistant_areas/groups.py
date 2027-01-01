"""An assistant's tools for screen groups (assistant-groups.js)."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, fields, one_of, refs, text, yes_no
from assistant_tools import change, read

GROUP = {**REF, 'description': 'The screen group, by its name or its id.'}
NAME = text('Its name.', minLength=1, maxLength=200)
WHOSE = {**REF, 'description': 'Screens in a group share processor type, bit depth, frame rate, low latency, voltage and '
                               'amperage. Where they differ, name the screen whose figures all of them get.'}
SHOWN = one_of('The group\'s name over the whole wall, each screen\'s own name, or both.', 'group', 'screens', 'both')

TOOLS = [
    read('list_groups', 'List the screen groups',
         'Every screen group: id, name, its screens, whether data runs across it as one screen, which names each tab '
         'shows, and its totals: cabinets, pixels, weight, watts, data ports and circuits (hidden screens not counted).',
         limit=LIMIT, cursor=CURSOR),
    change('make_groups', 'Group screens',
           'Make screen groups: screens that act as one wall, move together and share their settings. A screen already '
           'in a group leaves that one. Example: groups: [{"name": "Main wall", "screens": ["Main L", "Main R"]}].',
           'groups', groups={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a group.',
                             'items': fields('screens', name=NAME, screens={**SCREENS, 'minItems': 2}, settings_from=WHOSE)}),
    change('update_groups', 'Change screen groups',
           'Rename groups, add screens to them or take screens out, run the data across the group as one screen or not, '
           'and choose the names each tab shows. A group left with one screen is no group any more.',
           'updates', updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a group.', 'items': fields(
               'group', group=GROUP, name=NAME, settings_from=WHOSE,
               add=refs('Screens that join it, each by its name or its id.'),
               remove=refs('Screens that leave it, each by its name or its id.'),
               route_data_as_one=yes_no('true: a data run may cross from one screen into the next. false: each screen has its own.'),
               names_shown=fields(pixel_map=SHOWN, cabinet_id=SHOWN, show_look=SHOWN, data=SHOWN, power=SHOWN, header_footer=SHOWN))}),
    change('ungroup', 'Ungroup screens',
           'Take groups apart. The screens stay where they are, each on its own. Name the groups, or screens that are in '
           'them.',
           groups=refs('Screen groups, each by its name or its id.'),
           screens=refs('Any screens of the groups.')),
]

"""An assistant's tools for the IDM Locator (assistant-idm.js): the modules
marked on the wall, and the swap list they make."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, WHERE, fields, integer, one_of, text
from assistant_tools import change, read

TOOLS = [
    read('get_swap_list', 'Read the swap list',
         'The modules marked on the IDM Locator tab, as its swap list shows them: what is still to swap in the order the '
         'crew walks it, then what is swapped, and how many modules a cabinet of each screen has. Cabinet and module '
         'columns count from the left and rows from the top, both seen from the front; cabinet and module are the '
         'names printed there.',
         screens=SCREENS, where=WHERE, show=one_of('Only these. Without it, both.', 'to_swap', 'swapped'), limit=LIMIT, cursor=CURSOR),
    change('mark_modules', 'Mark modules',
           'Mark bad modules of one screen on the IDM Locator tab, take marks off, or check modules off as swapped. '
           'Without module_column and module_row, every module of the cabinet. Example: screen: "Main", mark: "color", '
           'modules: [{"column": 3, "row": 2, "module_column": 1, "module_row": 2}].',
           'screen', 'mark', 'modules', screen={**REF, 'description': 'The screen, by its name or its id.'},
           mark=one_of('color: a filled mark. x: a cross. none: take the mark off. swapped: check it off the list. '
                       'not_swapped: back on the list.', 'color', 'x', 'none', 'swapped', 'not_swapped'),
           color=text('The color of the marks, as #RRGGBB. Red without one.', minLength=7, maxLength=7),
           modules={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'description': 'One entry a module, or a cabinet.',
                    'items': fields('column', 'row', column=integer('The cabinet, from the left.', minimum=1),
                                    row=integer('The cabinet, from the top.', minimum=1),
                                    module_column=integer('The module in it, from the left.', minimum=1),
                                    module_row=integer('The module in it, from the top.', minimum=1))}),
    change('set_modules', 'Set the modules of a cabinet',
           'How many modules the cabinets of screens have, for the IDM Locator. A change clears the marks of those '
           'screens, and then the person is asked first.',
           screens=SCREENS, where=WHERE, across=integer('Modules side by side.', minimum=1, maximum=64),
           down=integer('Modules one above another.', minimum=1, maximum=64)),
    change('clear_marks', 'Clear the marks',
           'Take every mark off screens, with their part of the swap list and what was checked off. The person is asked first.',
           screens=SCREENS, where=WHERE, destructive=True),
]

"""An assistant's tools for how the Data tab draws a screen: colors, arrows,
tags, sizes, and the names typed for its own ports (assistant-datalook.js)."""
from assistant_schema import CURSOR, LIMIT, SCREENS, WHERE, fields, integer, text, yes_no
from assistant_tools import change, read


def color(says):
    return text(says + ', as #RRGGBB.', minLength=7, maxLength=7)


NAMES = 'with # for the number, like "A#": ports 1 to 4 become A1 to A4.'

TOOLS = [
    read('get_data_look', 'Read how the Data tab draws screens',
         'How the Data tab and the binder\'s data pages draw screens, in the words set_data_look takes, and the names typed '
         'for their own ports.',
         screens=SCREENS, where=WHERE, limit=LIMIT, cursor=CURSOR),
    change('set_data_look', 'Change how the Data tab draws screens',
           'Set the colors, arrows, tags and sizes of data on the Data tab and the binder\'s data pages. Send only what should '
           'change. Example: {"where": {"name": "SL *"}, "set": {"line_color": "#00FF00", "cable_tags": true}}.',
           'set', screens=SCREENS, where=WHERE,
           set=fields(
               show_name=yes_no('The name of the screen.'), name_size=integer('Its size in pixels.', minimum=8, maximum=200),
               port_info=yes_no('The pixels and capacity of each port.'), port_load=yes_no('The load of each port in percent.'),
               cable_tags=yes_no('The home run beside each port: its snake, or its own cable.'),
               line_color=color('Color of the data line'), random_colors=yes_no('Each port in a color of its own.'),
               arrow_color=color('Color of the arrows'),
               line_width=integer('Width of the line and its arrows in pixels.', minimum=1, maximum=10),
               label_size=integer('Size of the port names in pixels.', minimum=6, maximum=200),
               port_color=color('Color behind the names of ports'), port_text_color=color('Color of those names'),
               backup_color=color('Color behind the names of backup ends'), backup_text_color=color('Color of those names'))),
    change('name_screen_ports', 'Name the ports of screens',
           'Type names for the screens\' own ports, every port of each screen at once, counted from 1 on each. They print '
           'where a port is not plugged in; one that is plugged in prints the name of the processor\'s port (update_ports). '
           'For a rule without typed names, set_screen_data has port_names.',
           screens=SCREENS, where=WHERE,
           names=text('The names, ' + NAMES, minLength=1, maxLength=100),
           backup_names=text('The names of the backup ends, ' + NAMES, minLength=1, maxLength=100),
           clear=yes_no('true in place of names: take every typed name off, main and backup.')),
]

"""An assistant's tools for header and footer bars (assistant-bars.js)."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, WHERE, fields, integer, one_of
from assistant_tools import change, read

TOOLS = [
    read('get_header_footer', 'Read header and footer bars',
         'The header or footer bars of each wall: which side, the bar sizes the app may use, each bar by its first panel '
         'and how many panels it covers, corner bars, and what does not fit. Panels count from the left end of the wall.',
         screens=SCREENS, where=WHERE, limit=LIMIT, cursor=CURSOR),
    change('set_header_footer', 'Lay header or footer bars',
           'Hang walls from a header or stand them on a footer, choose the bar sizes, and let the app lay the bars or take '
           'them all off. Example: screens: ["Main"], side: "header", sizes: [1, 2], bars: "auto". For bars of your own '
           'choice use lay_bars; for their colors, set_looks.',
           screens=SCREENS, where=WHERE,
           side=one_of('header: bars along the top. footer: along the bottom. Bars that are there move over.', 'header', 'footer'),
           sizes={'type': 'array', 'minItems': 1, 'maxItems': 20, 'description': 'Bar sizes to use, in panels, such as [1, 2].',
                  'items': {'type': 'integer', 'minimum': 1, 'maximum': 100}},
           bars=one_of('auto: the app lays them, in place of what is there. none: take them all off; that also turns a curve '
                       'off.', 'auto', 'none')),
    change('lay_bars', 'Lay bars by hand',
           'Set exactly which header or footer bars a wall has. What is there and not in your list is taken off; the corner '
           'bars stay unless corner_bars is sent. Example: screen: "Main", bars: [{"from_panel": 1, "size": 2}, '
           '{"from_panel": 3, "size": 2}].',
           'screen', screen={**REF, 'description': 'The screen, by its name or its id.'},
           bars={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'All the bars of the wall.', 'items': fields(
               'from_panel', 'size', from_panel=integer('The first panel it covers, from the left end of the wall.', minimum=1),
               size=integer('How many panels it covers.', minimum=1, maximum=100))},
           corner_bars={'type': 'array', 'maxItems': 50, 'items': {'type': 'integer', 'minimum': 1},
                        'description': 'The corners that have their bar, each by the first panel it covers (corner_bars and '
                                       'corners_without_bar of get_header_footer). The bar of every other corner is taken off.'}),
]

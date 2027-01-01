"""An assistant's tools that build the wall (assistant-build.js): the panel
library, new screens, copies, and the cabinets inside a screen."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, WHERE, fields, integer, number, one_of, text, yes_no
from assistant_tools import change, read

PANEL = text('The panel: its id from search_panels, like "Brand|Model". Without one, the panel of the last screen '
             'added is used.', minLength=3, maxLength=300)
NAME = text('Its name.', minLength=1, maxLength=200)
COLUMNS = integer('Cabinets across.', minimum=1, maximum=1000)
ROWS = integer('Cabinets down.', minimum=1, maximum=1000)
SPOT = {'minimum': -1000000, 'maximum': 1000000}
X = number('Left edge on the Pixel Map, in pixels.', **SPOT)
Y = number('Top edge on the Pixel Map, in pixels.', **SPOT)
GAP = {'minimum': -100000, 'maximum': 100000}
SPAN = {'type': 'array', 'items': {'type': 'integer', 'minimum': -1000, 'maximum': 1000}, 'minItems': 1, 'maxItems': 2}

TOOLS = [
    read('search_panels', 'Search the panel library',
         'Find panels in the library of LED panels by brand and model. Every word of `query` has to be in the name. '
         'Answers with each panel\'s id (for create_screens and change_panel), size in millimeters and pixels, pitch, '
         'weight and watts a cabinet. checked says the figures were read off a maker\'s sheet. Example: query: "roe '
         'black pearl", pitch_mm: 2.8.',
         query=text('Words of the brand and the model. Leave it out to filter by the sizes alone.', minLength=1, maxLength=200),
         pitch_mm=number('Only this pitch, to a tenth of a millimeter.', minimum=0.1, maximum=100),
         width_mm=number('Only cabinets this wide, in millimeters.', minimum=1, maximum=100000),
         height_mm=number('Only cabinets this high, in millimeters.', minimum=1, maximum=100000),
         saved=yes_no('true: the presets the person saved, in place of the library.'),
         favorites=yes_no('true: only the person\'s favorites.'),
         limit=LIMIT, cursor=CURSOR),
    change('create_screens', 'Create screens',
           'Add screens. Send `screens`, one entry a screen, or `grid`, for many of the same size in rows. All get '
           '`panel`. A screen with no x and y goes to the next free place on the canvas. Example: panel: "Brand|Model", '
           'grid: {"name": "IMAG *", "count": 4, "columns": 8, "rows": 5, "across": 2, "gap_x": 128}.',
           idempotent=False, seconds=180,
           panel=PANEL, canvas={**REF, 'description': 'The canvas they go on (name or id). Without one, the active canvas.'},
           screens={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a screen.',
                    'items': fields('columns', 'rows', name=NAME, columns=COLUMNS, rows=ROWS, x=X, y=Y,
                                    panel={**PANEL, 'description': 'Another panel for this one.'})},
           grid=fields('count', 'columns', 'rows',
                       count=integer('How many screens.', minimum=1, maximum=200), columns=COLUMNS, rows=ROWS,
                       name=text('Their name; * is the number. "SL *" gives SL 1, SL 2 and so on.', minLength=1, maxLength=200),
                       first=integer('The first number (1).', minimum=0, maximum=100000),
                       across=integer('How many side by side before the next row starts. Without it, all in one row.',
                                      minimum=1, maximum=200),
                       gap_x=number('Pixels between two side by side (0).', **GAP),
                       gap_y=number('Pixels between two rows (0).', **GAP),
                       x=number('Left edge of the first, in pixels.', **SPOT),
                       y=number('Top edge of the first, in pixels.', **SPOT))),
    change('change_panel', 'Change the panel of screens',
           'Put another panel from the library into screens: its size, weight and watts replace the ones there. Columns '
           'and rows stay, except on a wall sized by its dimensions, which is refitted. Find the id with search_panels.',
           'panel', screens=SCREENS, where=WHERE, panel=text('The id from search_panels.', minLength=3, maxLength=300)),
    change('set_wall_size', 'Size screens by the wall',
           'Size screens by the width and height the wall has to cover: the app works out the columns and rows from the '
           'panel. off true goes back to typed columns and rows. Example: screens: ["Main"], width: 40, height: 22.5, '
           'unit: "ft".',
           screens=SCREENS, where=WHERE,
           width=number('Width of the wall, in `unit`.', minimum=0.01, maximum=100000),
           height=number('Height of the wall, in `unit`.', minimum=0.01, maximum=100000),
           unit=one_of('The unit of width and height.', 'ft', 'm'),
           off=yes_no('true: stop sizing these by the wall. The columns and rows stay as they are.')),
    change('duplicate_screens', 'Duplicate screens',
           'Copy screens with all their settings. When every screen of a group is named, the copies are a group too. The '
           'copies are not plugged into anything. Place them with `direction` and `gap`, or with `dx` and `dy`; without '
           'either, each copy sits 50 pixels right and down, as in the app.',
           screens=SCREENS, where=WHERE, idempotent=False, seconds=180,
           copies=integer('How many copies (1).', minimum=1, maximum=50),
           direction=one_of('Which way the copies go from what is copied.', 'right', 'left', 'down', 'up'),
           gap=number('With direction: pixels between one and the next (0).', **GAP),
           dx=number('Pixels right for each copy.', **SPOT), dy=number('Pixels down for each copy.', **SPOT)),
    change('delete_screens', 'Delete screens',
           'Delete screens, with their wiring. The person is asked in the app first. A locked screen is refused, and a '
           'show keeps at least one layer.',
           screens=SCREENS, where=WHERE, destructive=True),
    read('get_cabinets', 'Read the cabinets of a screen',
         'The cabinets of one screen that are hidden (a hole in the wall) or half size. Columns count from the left and '
         'rows from the top, both from 1. Every cabinet not listed is a whole one.',
         'screen', screen={**REF, 'description': 'The screen, by its name or its id.'}, limit=LIMIT, cursor=CURSOR),
    change('set_cabinets', 'Hide cabinets, or make them half size',
           'Hide cabinets in screens, show them again, or make them half cabinets. `areas` says which, by columns and '
           'rows; both count from 1, and -1 is the last one. Example, the bottom corners out: areas: [{"columns": [1], '
           '"rows": [-1]}, {"columns": [-1], "rows": [-1]}], hidden: true.',
           'areas', screens=SCREENS, where=WHERE,
           areas={'type': 'array', 'minItems': 1, 'maxItems': 500, 'description': 'Blocks of cabinets.', 'items': fields(
               columns={**SPAN, 'description': 'One column, or the first and last. Without it, every column.'},
               rows={**SPAN, 'description': 'One row, or the first and last. Without it, every row.'})},
           hidden=yes_no('true takes them out of the wall, false puts them back.'),
           half=one_of('width: half as wide. height: half as high. auto: the app picks from where it sits. none: whole '
                       'again.', 'width', 'height', 'auto', 'none')),
]

"""An assistant's tools for the canvases (assistant-canvases.js)."""
from assistant_schema import REF, fields, integer, number, one_of, refs, text, yes_no
from assistant_tools import act, change, read

CANVASES = refs('Canvases, each by its name or its id.')
PIXELS = {'minimum': 1, 'maximum': 100000}
SPOT = {'minimum': -1000000, 'maximum': 1000000}
COLOR = text('The color of its outline, as #RRGGBB.', minLength=7, maxLength=7)
SET = {
    'name': text('Its name.', minLength=1, maxLength=200),
    'width': integer('Width in pixels. The Show Look size follows while the two are the same.', **PIXELS),
    'height': integer('Height in pixels. The Show Look size follows while the two are the same.', **PIXELS),
    'show_width': integer('Width in the Show Look, in pixels.', **PIXELS),
    'show_height': integer('Height in the Show Look, in pixels.', **PIXELS),
    'color': COLOR,
    'visible': yes_no('false hides the canvas and every screen on it.'),
    'x': number('Left edge in the work area of the Pixel Map, in pixels.', **SPOT),
    'y': number('Top edge in the work area of the Pixel Map, in pixels.', **SPOT),
    'show_x': number('Left edge in the work area of the Show Look, in pixels.', **SPOT),
    'show_y': number('Top edge in the work area of the Show Look, in pixels.', **SPOT),
    'data_seen_from': one_of('Data tab: drawn from the front or the back of the wall.', 'front', 'back'),
    'power_seen_from': one_of('Power tab: drawn from the front or the back of the wall.', 'front', 'back'),
}

TOOLS = [
    read('list_canvases', 'List the canvases',
         'Every canvas in the order of the app: id, name, size and Show Look size in pixels, color, place in the work '
         'area, how many screens it has, and the size that would just fit its screens (fits). active is the one new '
         'screens go to.'),
    change('add_canvases', 'Add canvases',
           'Add one or more empty canvases, after the others. The last one added becomes the active canvas. A canvas '
           'with no size gets the size in the person\'s preferences. Example: canvases: [{"name": "Main", "width": '
           '3840, "height": 2160}].',
           'canvases', idempotent=False,
           canvases={'type': 'array', 'minItems': 1, 'maxItems': 50, 'description': 'One entry a canvas.',
                     'items': fields(name=SET['name'], width=SET['width'], height=SET['height'], color=COLOR)}),
    change('update_canvases', 'Change canvases',
           'Change the name, size, color, place or view of canvases, or hide and show them. fit_screens sizes a canvas '
           'to its own shown screens, as the Match Screens button does. Send one entry a canvas in `updates`. Example: '
           'updates: [{"canvas": "Main", "fit_screens": "pixel_map"}].',
           'updates',
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a canvas.',
                    'items': fields('canvas', canvas={**REF, 'description': 'The canvas, by its name or its id.'}, **SET,
                                    fit_screens=one_of('Size it to its shown screens: its size on the Pixel Map, or its '
                                                       'Show Look size. Instead of the widths and heights.',
                                                       'pixel_map', 'show_look'))}),
    change('order_canvases', 'Order the canvases',
           'Put the canvases in this order, first to last, as they stand in the app and in the binder. Name every canvas.',
           'canvases', canvases=CANVASES),
    change('duplicate_canvas', 'Duplicate a canvas',
           'Copy a canvas with all its screens, groups and layers, as Duplicate does in the app. The copies are not '
           'plugged into anything. The copy becomes the active canvas.',
           'canvas', idempotent=False, canvas={**REF, 'description': 'The canvas, by its name or its id.'},
           name=text('A name for the copy.', minLength=1, maxLength=200)),
    change('delete_canvases', 'Delete canvases',
           'Delete canvases AND every screen on them. The person is asked in the app first. Refused when a screen on it '
           'is locked, and for the last canvas. To keep the screens, move them first (move_screens_to_canvas).',
           'canvases', canvases=CANVASES, destructive=True),
    act('set_active_canvas', 'Make a canvas the active one',
        'Make a canvas the active one in the app: the one the person adds new screens to. It changes nothing in the '
        'show and is no undo step. Tools take a canvas by name, so this is only for what the person sees.',
        'canvas', canvas={**REF, 'description': 'The canvas, by its name or its id.'}, idempotent=True),
]

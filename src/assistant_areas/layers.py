"""An assistant's tools for text and picture layers (assistant-layers.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, number, one_of, refs, text, yes_no
from assistant_tools import change, read


def color(says):
    return text(says + ', as #RRGGBB.', minLength=7, maxLength=7)


SPOT = {'minimum': -1000000, 'maximum': 1000000}
WORDS = {'maxLength': 10000}
LAYERS = refs('Text and picture layers, each by its name or its id.')
NAME = text('Its name in the Screens list.', minLength=1, maxLength=200)
COMMON = {
    'name': NAME,
    'x': integer('Pixels from the left of its canvas.', **SPOT), 'y': integer('Pixels from the top of its canvas.', **SPOT),
    'show_x': integer('Its x in the Show Look.', **SPOT), 'show_y': integer('Its y in the Show Look.', **SPOT),
    'rotation': number('Degrees clockwise.', minimum=0, maximum=359.9),
    'visible': yes_no('false hides it.'),
    'canvas': {**REF, 'description': 'The canvas it is on (name or id).'},
    'order': one_of('front puts it on top of everything, back behind everything.', 'front', 'back'),
}
TEXT = {
    'text': text('The words on every tab; a new line is a new line.', **WORDS),
    'text_on': fields(**{t: text('Words for this tab alone. Empty: the same as the others again.', **WORDS)
                         for t in ('pixel_map', 'cabinet_id', 'show_look', 'data', 'power')}),
    'font_size': integer('Size of the letters in pixels.', minimum=1, maximum=2000), 'font_color': color('Color of the letters'),
    'bold': yes_no('Bold.'), 'italic': yes_no('Italic.'), 'underline': yes_no('Underlined.'),
    'align': one_of('Where the lines sit in the box.', 'left', 'center', 'right'),
    'width': integer('Width of its box in pixels.', minimum=1, maximum=100000),
    'height': integer('Height of its box in pixels.', minimum=1, maximum=100000),
    'padding': integer('Room between the words and the edge of the box.', minimum=1, maximum=1000),
    'background': color('Color of its box'), 'background_opacity': integer('Percent; 0 is no box at all.', minimum=0, maximum=100),
    'border': yes_no('A line around the box.'),
    'adds': fields(**{k: yes_no(v) for k, v in {
        'canvas_size': 'The size of the canvas.', 'show_name': 'The name of the show.', 'date': 'Today\'s date.',
        'primary_ports': 'How many data ports.', 'backup_ports': 'How many backup ports.', 'circuits': 'How many circuits.',
        'single_phase': 'The single-phase load.', 'three_phase': 'The three-phase load.'}.items()}),
    'adds_count': one_of('What those figures count.', 'canvas', 'project', 'both'),
    'shows_on': fields(**{t: yes_no('Drawn on this tab.') for t in ('pixel_map', 'cabinet_id', 'show_look', 'data', 'power')}),
}
PICTURE = {
    'scale': integer('Percent of its own size.', minimum=10, maximum=500), 'opacity': integer('Percent.', minimum=0, maximum=100),
    'shadow': yes_no('A drop shadow.'), 'shadow_color': color('Color of the shadow'),
    'shadow_opacity': integer('Percent.', minimum=0, maximum=100), 'shadow_angle': integer('Where the light comes from, in degrees.', minimum=0, maximum=360),
    'shadow_distance': integer('Pixels.', minimum=0, maximum=250), 'shadow_spread': integer('Percent.', minimum=0, maximum=100),
    'shadow_size': integer('Pixels of blur.', minimum=0, maximum=250),
}

TOOLS = [
    read('list_layers', 'List text and picture layers',
         'The text and picture layers of the show, with every setting update_layers takes. Screens are in list_screens.',
         limit=LIMIT, cursor=CURSOR),
    change('add_text', 'Add text layers',
           'Add text to the drawings: a title, a note, or figures the app keeps up to date (adds). Example: texts: [{"name": '
           '"Title", "text": "Main stage", "font_size": 60, "x": 0, "y": 0}]. Without canvas it goes on the active one.',
           'texts', idempotent=False, texts={'type': 'array', 'minItems': 1, 'maxItems': 50, 'description': 'One entry a text.',
                                             'items': fields(**COMMON, **TEXT)}),
    change('update_layers', 'Change text and picture layers',
           'Change text or picture layers: all of them get the same settings. Send settings for both in `set`, those of '
           'texts in `text` and those of pictures in `picture`. The person adds pictures in the app (Add, Image); a tool '
           'cannot read files from the computer.',
           'layers', layers=LAYERS, set=fields(**COMMON), text=fields(**TEXT), picture=fields(**PICTURE)),
    change('duplicate_layers', 'Duplicate text and picture layers',
           'Copy text or picture layers with all their settings, each 50 pixels right and down as in the app. Use '
           'update_layers on the copies to place them.',
           'layers', layers=LAYERS, idempotent=False),
    change('delete_layers', 'Delete text and picture layers',
           'Delete text or picture layers. The person is asked in the app first. A show keeps at least one layer.',
           'layers', layers=LAYERS, destructive=True),
]

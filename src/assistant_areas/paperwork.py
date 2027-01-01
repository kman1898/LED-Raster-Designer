"""An assistant's tools for the paperwork (assistant-paperwork.js)."""
from assistant_schema import CURSOR, LIMIT, integer, one_of, text
from assistant_tools import read

VIEWS = ('pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging', '3d')

TOOLS = [
    read('get_pull_sheet', 'Read the pull sheet',
         'The gear and cables to pull for the show, as the pull sheet prints them with the person\'s own edits: type, '
         'length, quantity, label, notes. "totals" is one list for the show, "positions" the same by where it goes.',
         part=one_of('Which list (default totals).', 'totals', 'positions'),
         position=text('Only this position, by its name.', minLength=1, maxLength=200),
         limit=LIMIT, cursor=CURSOR),
    read('get_picture', 'Take a picture',
         'A picture of the show: the tab the person has open, or one screen by itself. The person\'s view does not move.',
         screen={'type': ['string', 'integer'], 'description': 'One screen by itself, by its name or its id.'},
         view=one_of('What to draw one screen as (default the open tab): pixel-map, cabinet-id, show-look, data-flow, '
                     'power or rigging (Header/Footer). With no screen: 3d, or leave it out.', *VIEWS),
         width=integer('The most pixels across (default 1200).', minimum=100, maximum=2400)),
]

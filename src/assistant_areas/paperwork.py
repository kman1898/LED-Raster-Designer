"""An assistant's tools for pictures (assistant-paperwork.js)."""
from assistant_schema import integer, one_of
from assistant_tools import read

VIEWS = ('pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging', 'data-wiring', 'power-wiring', '3d', 'fiber-plan')

TOOLS = [
    read('get_picture', 'Take a picture',
         'A picture to look at: the tab the person has open, one screen by itself, a screen\'s wiring drawing, the whole '
         'Fiber Plan, or a page of the binder as it prints. The person\'s view does not move. Nothing is saved; '
         'export_pictures saves files.', seconds=120.0,
         screen={'type': ['string', 'integer'], 'description': 'One screen by itself, by its name or its id.'},
         view=one_of('What to draw one screen as (default the open tab): pixel-map, cabinet-id, show-look, data-flow, power, '
                     'rigging (Header/Footer), or the crew\'s drawing of what plugs in where: data-wiring, power-wiring. '
                     'With no screen: 3d, fiber-plan, or leave it out.', *VIEWS),
         page={'type': ['string', 'integer'], 'description': 'A page of the binder, by its number ("3.2"), its name or its id '
               'from get_binder.'},
         sheet=integer('For a page that runs on to more sheets: which one (default 1).', minimum=1, maximum=500),
         width=integer('The most pixels across (default 1200). A binder page is easier to read at 2000.', minimum=100, maximum=2400)),
]

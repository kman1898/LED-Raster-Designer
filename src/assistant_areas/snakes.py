"""An assistant's tools for the data snakes (assistant-snakes.js). Their
lengths are cables' (cables.py)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, refs, text
from assistant_tools import change, read

SNAKE = {**REF, 'description': 'The snake, by its name or its id.'}
ON = {**REF, 'description': 'The card, breakout box or one-piece processor, by its name or its id.'}
PORTS = {'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'The ports, one entry a unit.',
         'items': fields('on', 'ports', on=ON,
                         ports={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'description': 'Port numbers or names there.',
                                'items': {'type': ['integer', 'string'], 'minLength': 1, 'maxLength': 200}})}
CONNECTOR = text('The connector, like "etherCON" or "Cat6". "" follows the ports.', maxLength=50)

TOOLS = [
    read('list_snakes', 'List the snakes',
         'The data snakes: several home runs in one cable. Name, the ports that ride each one, connector and length. Set '
         'the length with set_cable_lengths.',
         limit=LIMIT, cursor=CURSOR),
    change('make_snakes', 'Make snakes',
           'Put ports on a new snake, or on one that is there. A port is on one snake at most, so it leaves the one it was '
           'on. Example: {"snakes": [{"ports": [{"on": "SR", "ports": [1, 2, 3, 4]}], "name": "A"}]}.',
           'snakes', idempotent=False,
           snakes={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a snake.',
                   'items': fields('ports', ports=PORTS, name=text('Its name. Left out: the next letter.', maxLength=200),
                                   connector=CONNECTOR,
                                   add_to={**REF, 'description': 'The snake these ports join, by name or id, in place of a '
                                                                 'new one.'})}),
    change('update_snakes', 'Change snakes',
           'Change the name or the connector of snakes, or put the whole of one on another, one entry a snake.',
           'updates', destructive=True,
           updates={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a snake.',
                    'items': fields('snake', snake=SNAKE, name=text('Its name.', minLength=1, maxLength=200), connector=CONNECTOR,
                                    combine_into={**REF, 'description': 'The snake its ports go on, by name or id. This one is '
                                                                        'then gone.'})}),
    change('unsnake', 'Take ports off their snakes',
           'Take ports off their snakes, or take whole snakes away (the person is asked). The ports stay plugged in, each '
           'with its own home run again.',
           destructive=True, snakes=refs('Whole snakes, each by its name or its id.'), ports=PORTS),
]

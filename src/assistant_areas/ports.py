"""An assistant's tools for the ports: what each feeds, and what is plugged
in where (assistant-ports.js)."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, WHERE, fields, integer, one_of, refs, text, yes_no
from assistant_tools import change, read

UNIT = {**REF, 'description': 'The card, breakout box or one-piece processor, by its name or its id.'}
PORT = {'type': ['integer', 'string'], 'minLength': 1, 'maxLength': 200,
        'description': 'The port: the number beside it on that unit, or its name.'}
OWN = integer('The screen\'s own port number, 1 is its first run.', minimum=1, maximum=10000)

TOOLS = [
    read('list_ports', 'List the ports',
         'The ports on the processors, cards and breakout boxes: number, name, the screens and runs each one feeds, its '
         'load in percent of what it can carry, its backup or what it backs up, and its snake. For what one screen needs '
         'and where its ports are, use get_screen_data.',
         on=refs('Only the ports of these processors, cards and boxes, each by its name or its id.'),
         screens={**SCREENS, 'description': 'Only the ports that feed these screens, by name or id.'},
         where={**WHERE, 'description': 'Only the ports that feed the screens this takes.'},
         show=one_of('free: only the ones nothing is on. used: only the ones something is on. over: only the ones with '
                     'more on them than they can carry.', 'free', 'used', 'over'),
         limit=LIMIT, cursor=CURSOR),
    change('patch_ports', 'Plug screens into ports',
           'Plug the ports of screens into ports of the processors. To fill: `screens` (or `where`) and `to`, the units to '
           'use in order; each screen\'s unplugged ports take the lowest free ports there, screen by screen. To place '
           'single ports: `patches`. A port with something on it is refused unless share is true. On a unit in Copy mode, '
           'a second screen dropped on it becomes a mirror of the first.',
           screens=SCREENS, where=WHERE, to=refs('With screens or where: the processors, cards or boxes to fill, in order.'),
           patches={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'description': 'One entry a port.',
                    'items': fields('screen', 'screen_port', 'on', 'port',
                                    screen={**REF, 'description': 'The screen, by its name or its id.'}, screen_port=OWN,
                                    on=UNIT, port=PORT,
                                    share=yes_no('true to put it beside what is on that port. Only when the person wants '
                                                 'two runs on one port.'))},
           seconds=120.0),
    change('unplug_ports', 'Unplug screens from ports',
           'Take screen ports off the processors. Name the `screens` (or `where`), whole units (`on`), or single ports '
           '(`ports`). The screens and the processors stay. A locked screen stays plugged in. A snake with no port left '
           'in use goes too, and the answer names it.',
           destructive=True, screens=SCREENS, where=WHERE,
           screen_ports={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'items': OWN,
                         'description': 'With screens or where: only these of each screen\'s own port numbers.'},
           on=refs('Everything on these processors, cards and boxes, each by its name or its id.'),
           ports={'type': 'array', 'minItems': 1, 'maxItems': 500, 'description': 'Single ports, one entry a unit.',
                  'items': fields('on', 'ports', on=UNIT,
                                  ports={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'items': PORT})}),
    change('update_ports', 'Change ports',
           'Change names, the backup port and where a port plugs in, one entry a port. A backup is picked port by port '
           'only on a card set to redundancy by_hand (update_cards).',
           'updates',
           updates={'type': 'array', 'minItems': 1, 'maxItems': 1000, 'description': 'One entry a port.',
                    'items': fields(
                        'on', 'port', on=UNIT, port=PORT,
                        name=text('The name of the port. "" goes back to the usual one.', maxLength=200),
                        backup_name=text('The name of the other end, where its backup comes back. "" goes back to the usual '
                                         'one.', maxLength=200),
                        backup={'type': ['object', 'null'], 'additionalProperties': False, 'required': ['on', 'port'],
                                'properties': {'on': UNIT, 'port': PORT},
                                'description': 'The port its backup comes back on. null for none.'},
                        plug=one_of('Where it plugs in, on units that have both: card (its own sockets) or box (the '
                                    'breakout box).', 'card', 'box'))}),
]

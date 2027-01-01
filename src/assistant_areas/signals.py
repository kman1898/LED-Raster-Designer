"""An assistant's tools for the other signals on the show's fiber
(assistant-signals.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, one_of, refs, text
from assistant_tools import change, read

TYPES = ('sdi', 'sdi-12g', 'sdi-3g', 'sdi-trx', 'sfp', 'sfp-bidi', 'qsfp', 'network', 'dante', 'madi', 'audio', 'intercom',
         'camera', 'led', 'led-bidi', 'opticalcon-duo', 'opticalcon-quad', 'kvm', 'tally', 'other')
TYPE = one_of('What it is.', *TYPES)
NAME = text('Its name, like "Cam 1".', maxLength=80)
COUNT = integer('Strands, where it takes another number than its type does.', minimum=1, maximum=288)
SPOT = fields('at', at={**REF, 'description': 'A location (beach) or a screen, by its name or its id.'},
              device=text('The gear there.', maxLength=80), port=text('The port on it.', maxLength=80))
RUN = {'type': 'array', 'minItems': 1, 'maxItems': 20, 'description': 'The fibers it runs on, from its start to its end.',
       'items': fields('fiber', fiber={**REF, 'description': 'The fiber, by its name or its id.'},
                       strands={'type': 'array', 'minItems': 1, 'maxItems': 288,
                                'items': integer('A strand number.', minimum=1, maximum=288),
                                'description': 'Its strands (default: the next free ones).'},
                       barrel_at={**REF, 'description': 'The location where it goes on to the next fiber.'})}

TOOLS = [
    read('list_signals', 'List the signals',
         'Other signals on the show\'s fiber than the LED links: a camera, SDI, a network line, an intercom. Each with its '
         'type, strands, where it starts and ends, and the fibers it runs on.', limit=LIMIT, cursor=CURSOR),
    change('add_signals', 'Add signals',
           'Put other signals on the show\'s fiber. They take strands, so Auto patch leaves those alone, and the binder '
           'and the strand lists show them. Example: {"add": [{"type": "sdi", "name": "Cam 1", "from": {"at": "FOH"}, '
           '"to": {"at": "Stage Left"}, "run": [{"fiber": "TAC B"}]}]}.',
           'add', idempotent=False,
           add={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a signal.', 'items': fields(
               'type', 'from', 'to', type=TYPE, name=NAME, count=COUNT, to=SPOT, run=RUN,
               copies=integer('Make this many, names counting on.', minimum=1, maximum=50), **{'from': SPOT})}),
    change('update_signals', 'Change signals',
           'Change a signal\'s name, type, strands, ends or fibers.', 'updates',
           updates={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a signal.', 'items': fields(
               'signal', signal={**REF, 'description': 'The signal, by its name or its id.'}, type=TYPE, name=NAME, count=COUNT,
               to=SPOT, run=RUN, **{'from': SPOT})}),
    change('delete_signals', 'Delete signals',
           'Delete signals. The person is asked in the app first.', 'signals', destructive=True,
           signals=refs('The signals, each by its name or its id.')),
]

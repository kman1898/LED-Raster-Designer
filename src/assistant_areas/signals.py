"""An assistant's tools for the other signals on the show's fiber
(assistant-signals.js). Older shows hold them; the app has no button that
makes, moves or deletes one, so there is no tool that does."""
from assistant_schema import CURSOR, LIMIT, REF, fields, text
from assistant_tools import change, read

LENGTH = text('Length, in the show\'s unit unless it says one. "" takes it off.', maxLength=20)

TOOLS = [
    read('list_signals', 'List the signals',
         'Other signals on the show\'s fiber than the LED links: a camera, SDI, a network line, an intercom. Each with its '
         'type, strands, where it starts and ends, and the fibers it runs on.', limit=LIMIT, cursor=CURSOR),
    change('update_signals', 'Change patch cables of signals',
           'Set the patch cable lengths of a signal where it meets an MTP.', 'updates',
           updates={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a signal.', 'items': fields(
               'signal', signal={**REF, 'description': 'The signal, by its name or its id.'},
               start_patch=LENGTH, end_patch=LENGTH)}),
]

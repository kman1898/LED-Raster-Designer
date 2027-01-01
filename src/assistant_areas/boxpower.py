"""An assistant's tools for the power of the breakout boxes: which circuit
feeds an XD or another box, and the daisy chains (assistant-boxpower.js)."""
from assistant_schema import CURSOR, LIMIT, REF, SCREENS, WHERE, fields, integer, one_of, refs
from assistant_tools import change, read

from .circuits import CIRCUIT, OUTPUT, SCREEN, SOCKET
from .distros import DISTRO

BOX = {**REF, 'description': 'The breakout box, by its name or its id, as list_box_power gives them.'}

TOOLS = [
    read('list_box_power', 'List the power of the breakout boxes',
         'The breakout boxes of the show: what powers each (the start or end of a screen\'s circuit, a circuit of a distro, '
         'or the box before it in a daisy chain), its watts, and whether it can be daisy chained (the XD and XD-T). A box '
         'that lost its power says why.',
         limit=LIMIT, cursor=CURSOR),
    change('power_boxes', 'Power breakout boxes',
           'Say what powers breakout boxes. From a screen\'s circuit: screen and circuit, at its start (on a 2fer) or its end '
           '(out of the last cabinet). From a distro by itself: distro and output, and the socket on a multi. Or after '
           'another box in a daisy chain: after. A box powered already moves, the boxes chained after it with it. Its watts '
           'count on that circuit, which may not go past what it can carry. Example: {"boxes": [{"box": "MAIN XD1", "screen": '
           '"SL", "circuit": 3, "at": "end"}, {"box": "MAIN XD2", "after": "MAIN XD1"}]}.', 'boxes',
           boxes={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One entry a box, in order.',
                  'items': fields(
                      'box', box=BOX, screen=SCREEN, circuit=CIRCUIT,
                      at=one_of('Where on the circuit: start, or end.', 'start', 'end'),
                      run=integer('At the end of a 2fer or 3fer circuit: which of its runs, 1 for the first.', minimum=1,
                                  maximum=24),
                      distro=DISTRO, output=OUTPUT, socket=SOCKET,
                      after={**BOX, 'description': 'The box before it in a daisy chain. It has to be powered itself, or '
                                                   'earlier in this call.'})}),
    change('unpower_boxes', 'Take the power off breakout boxes',
           'Take breakout boxes off their circuits: the ones named (boxes), or every one on the circuits of some screens '
           '(screens or where). The boxes chained after one lose theirs too. The boxes themselves stay.',
           destructive=True, boxes=refs('The breakout boxes, each by its name or its id.'), screens=SCREENS, where=WHERE),
]

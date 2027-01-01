"""An assistant's tools for the cables: what is run, and how long each one
is (assistant-cables.js)."""
from assistant_schema import CURSOR, LIMIT, SCREENS, WHERE, one_of, text, yes_no
from assistant_tools import change, read

KINDS = ('data', 'data_snake', 'power_in', 'power_multi', 'power_circuit', 'fiber', 'processor_patch', 'box_patch')
KIND_WORDS = (
    'data: a port\'s home run, its extension where it rides a snake, or the one Cat cable to a breakout box. '
    'data_snake: a snake of several ports. power_in: the cable that feeds a distro. '
    'power_multi: a multi\'s home run from its distro. power_circuit: a circuit\'s own cable. fiber: a fiber cable or a '
    'Cat snake from a processor to breakout boxes. processor_patch and box_patch: the short patch cables between an MTP '
    'breakout and the processor, or the breakout box.')
PICK = {
    'kinds': {'type': 'array', 'items': one_of('A kind of cable.', *KINDS), 'minItems': 1, 'maxItems': len(KINDS),
              'description': 'Only these kinds. ' + KIND_WORDS},
    'name': text('Only the cables whose name fits; * stands for any letters: "MTP *".', minLength=1, maxLength=200),
    'screens': {**SCREENS, 'description': 'Only the cables that feed these screens, by name or id.'},
    'where': {**WHERE, 'description': 'Only the cables that feed the screens this takes.'},
    'missing_length': yes_no('true: only the cables with no length yet. false: only the ones with one.'),
}

TOOLS = [
    read('list_cables', 'List the cables',
         'The cables the show runs, one entry each: key (what set_cable_lengths takes), kind, name, length in the '
         'show\'s unit (null is not typed yet) and the screens it feeds.',
         limit=LIMIT, cursor=CURSOR, **PICK),
    read('list_fiber_links', 'List the fiber links',
         'Every link of every breakout box to its processor: the fiber cable it rides, its strands, whether it is a '
         'backup, and the lengths of the fiber and of the patch cables at both ends.',
         processor=text('Only this processor, by name or id.', minLength=1, maxLength=200),
         without_fiber=yes_no('true: only the links that have no cable yet.'), limit=LIMIT, cursor=CURSOR),
    change('set_cable_lengths', 'Set cable lengths',
           'Give many cables one length. Pick them by `cables` (keys from list_cables), or by any of the other filters '
           'together: kinds ["processor_patch"] is every patch cable at every processor. Cables of a locked screen are '
           'left as they are. The pull sheet, the labels and the binder follow.',
           'length',
           length=text('The length, in the show\'s unit unless it says one: "5", "5 ft", "1.5 m". "" takes the '
                       'length off.', maxLength=20),
           cables={'type': 'array', 'items': text('A key from list_cables.', minLength=1, maxLength=200), 'minItems': 1,
                   'maxItems': 2000, 'description': 'Exactly these cables.'},
           seconds=120.0, **PICK),
]

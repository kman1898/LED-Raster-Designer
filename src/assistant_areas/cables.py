"""An assistant's tools for the cables: what is run, and how long each one
is (assistant-cables.js)."""
from assistant_schema import CURSOR, LIMIT, SCREENS, WHERE, one_of, text, yes_no
from assistant_tools import change, read

KINDS = ('data', 'data_snake', 'power_in', 'power_multi', 'power_circuit', 'fiber', 'processor_patch', 'box_patch',
         'fan_out')
KIND_WORDS = (
    'The guide has what each kind is.')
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
         "The cables of the show: key, kind, name, length in the show's unit (null is not typed yet) and the screens "
         "it feeds.",
         limit=LIMIT, cursor=CURSOR, **PICK),
    change('set_cable_lengths', 'Set cable lengths',
           'Give cables one length. Pick them by `cables` (keys from list_cables) or by the filters together: kinds '
           '["processor_patch"] is every patch cable at every processor. Cables of a locked screen stay. The '
           'paperwork follows.',
           'length',
           length=text('The length, in the show\'s unit unless it says one: "5", "5 ft", "1.5 m". "" takes the '
                       'length off.', maxLength=20),
           cables={'type': 'array', 'items': text('A key from list_cables.', minLength=1, maxLength=200), 'minItems': 1,
                   'maxItems': 2000, 'description': 'Exactly these cables.'},
           seconds=120.0, **PICK),
]

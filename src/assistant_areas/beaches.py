"""An assistant's tools for beaches, the places gear is pulled to
(assistant-beaches.js)."""
from assistant_schema import REF, SCREENS, WHERE, fields, refs, text
from assistant_tools import change, read

NAME = text('Its name, such as "Stage Left".', minLength=1, maxLength=200)

TOOLS = [
    read('list_beaches', 'List the beaches',
         'The beaches of the show in the order of the pull sheet and the binder, and the screens on each. A beach is a '
         'place backstage that gear is pulled to, such as Stage Left.'),
    change('set_beaches', 'Add, rename, order or remove beaches',
           'Add beaches, rename them, put them in order, or remove them. What sits on a removed beach stays in the show, '
           'on no beach. Example: add: ["Stage Left", "Stage Right"].',
           add={'type': 'array', 'minItems': 1, 'maxItems': 100, 'items': NAME, 'description': 'Names of new beaches.'},
           rename={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a beach.', 'items': fields(
               'beach', 'name', beach={**REF, 'description': 'The beach, by its name or its id.'}, name=NAME)},
           remove=refs('Beaches, each by its name or its id.'),
           order=refs('Every beach there is then, first to last, by name or id.')),
    change('put_screens_on_beach', 'Put screens on a beach',
           'Say which beach screens sit at, so their cables and gear are pulled there. Distros, processors and boxes have '
           'a beach of their own.',
           'beach', screens=SCREENS, where=WHERE,
           beach={'type': ['string', 'null'], 'maxLength': 200, 'description': 'The beach, by its name or its id; null for no beach.'}),
]

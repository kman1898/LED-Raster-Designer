"""An assistant's tools for beaches, the places gear is pulled to
(assistant-beaches.js)."""
from assistant_schema import REF, SCREENS, WHERE, fields, refs, text
from assistant_tools import change, read

NAME = text('Its name, such as "Stage Left".', minLength=1, maxLength=200)

TOOLS = [
    read('list_beaches', 'List the beaches',
         'The beaches (places backstage that gear is pulled to, like Stage Left) in the order of the paperwork, and '
         'the screens on each.'),
    change('set_beaches', 'Add, rename, order or remove beaches',
           'Add, rename, order or remove beaches. What sat on a removed beach is on none. Example: add: ["Stage '
           'Left", "Stage Right"].',
           add={'type': 'array', 'minItems': 1, 'maxItems': 100, 'items': NAME, 'description': 'Names of new beaches.'},
           rename={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a beach.', 'items': fields(
               'beach', 'name', beach={**REF, 'description': 'The beach, by its name or its id.'}, name=NAME)},
           remove=refs('Beaches, each by its name or its id.'),
           order=refs('Every beach there is then, first to last, by name or id.')),
    change('put_screens_on_beach', 'Put screens on a beach',
           'Put screens on a beach, so their cables and gear are pulled there.',
           'beach', screens=SCREENS, where=WHERE,
           beach={'type': ['string', 'null'], 'maxLength': 200, 'description': 'The beach, by its name or its id; null for no beach.'}),
]

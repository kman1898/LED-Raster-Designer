"""An assistant's tools for the show's notes and their checklist
(assistant-notes.js)."""
from assistant_schema import fields, integer, text, yes_no
from assistant_tools import change, read

ITEM = text('What it says.', minLength=1, maxLength=500)

TOOLS = [
    read('get_notes', 'Read the notes',
         'The Notes of the show: the free text, and the checklist under it with what is checked off.'),
    change('edit_notes', 'Edit the notes',
           'Write in the Notes of the show and its checklist: add lines and items, change them, check them off. What the '
           'person wrote stays unless they asked to have it changed: add_text and add_items only add. Example: '
           'add_items: ["Label the spares"], items: [{"id": "nc1", "done": true}].',
           text=text('The whole free text, in place of what is there. "" empties it.', maxLength=100000),
           add_text=text('Lines to add under the free text.', minLength=1, maxLength=20000),
           add_items={'type': 'array', 'minItems': 1, 'maxItems': 200, 'items': ITEM,
                      'description': 'New items at the end of the checklist.'},
           items={'type': 'array', 'minItems': 1, 'maxItems': 500, 'description': 'Items to change, by the ids of get_notes.',
                  'items': fields('id', id=text('Its id.', minLength=1, maxLength=100), text=ITEM,
                                  done=yes_no('true: checked off.'),
                                  place=integer('Its new place in the list, 1 at the top.', minimum=1),
                                  remove=yes_no('true: take it off the list.'))}),
]

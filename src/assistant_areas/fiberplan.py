"""An assistant's tools for where things stand on the Fiber Plan
(assistant-fiberplan.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, number, one_of, refs
from assistant_tools import change, read

UNIT = {**REF, 'description': 'A thing on the plan: its id from get_fiber_plan, or its name there.'}

TOOLS = [
    read('get_fiber_plan', 'See where things stand on the Fiber Plan',
         'Everything drawn on the Fiber Plan: processors, boxes, fibers, barrels, screens and locations, each with its '
         'id, name, location, and where it stands: x and y of its top left corner, width and height. x goes right, y '
         'down. Processors stand on the left, boxes and screens on the right.', limit=LIMIT, cursor=CURSOR),
    change('move_on_fiber_plan', 'Move things on the Fiber Plan',
           'Put processors, boxes, fibers, barrels, screens or whole locations somewhere else on the drawing, or put a '
           'processor, box or barrel at a location. Patching does not change.',
           'moves',
           moves={'type': 'array', 'minItems': 1, 'maxItems': 300, 'description': 'One entry a thing.', 'items': fields(
               'unit', unit=UNIT, x=number('Its left edge, as in get_fiber_plan.', minimum=-20000, maximum=20000),
               y=number('Its top edge.', minimum=-20000, maximum=20000),
               location={'type': ['string', 'null'], 'maxLength': 200,
                         'description': 'The location (a beach) of a processor, box or barrel, by its name or its id; '
                                        'null for none.'})}),
    change('align_on_fiber_plan', 'Line up things on the Fiber Plan',
           'Line up or space out things on the drawing, or put them back where the app puts them (reset).',
           'units', 'how', units=refs('Two or more things, each by its id from get_fiber_plan or its name.'),
           how=one_of('An edge or the middle to line up on; space_across or space_down for even gaps; reset.',
                      'left', 'center', 'right', 'top', 'middle', 'bottom', 'space_across', 'space_down', 'reset')),
]

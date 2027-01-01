"""An assistant's tool that lists the power problems of a show
(assistant-powercheck.js)."""
from assistant_schema import CURSOR, LIMIT
from assistant_tools import read

TOOLS = [
    read('check_power', 'Check the power',
         'The power problems the app knows of, one entry each with its kind, how bad it is and a sentence: services, distros '
         'and breakers past their limit (80% in North America, unless rated for more), circuits over what they may carry, '
         'screens not plugged in, cabinets on no circuit, legs out of balance, voltages that do not go together, breakers '
         'too large for a connector, two multis with one name, and breakout boxes that lost their power. It changes '
         'nothing. An empty list means the app knows of none.',
         limit=LIMIT, cursor=CURSOR),
]

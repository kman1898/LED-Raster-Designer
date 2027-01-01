"""An assistant's tool that lists the power problems of a show
(assistant-powercheck.js)."""
from assistant_schema import CURSOR, LIMIT
from assistant_tools import read

TOOLS = [
    read('check_power', 'Check the power',
         'The power problems the app knows of: services, distros and breakers past their limit, circuits over what '
         'they may carry, breakers too large for a connector, screens not plugged in, cabinets on no circuit, legs '
         'out of balance, voltages that do not go together, two multis with one name, and breakout boxes that lost '
         'their power. Empty means none.',
         limit=LIMIT, cursor=CURSOR),
]

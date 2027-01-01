"""An assistant's tool that lists the data problems of a show
(assistant-checks.js)."""
from assistant_schema import CURSOR, LIMIT
from assistant_tools import read

TOOLS = [
    read('check_data', 'Check the data',
         'The data problems the app knows of, one entry each with its kind, what it is about and a sentence: screens not '
         'plugged in, ports with more on them than they can carry, two screens on one port, missing backups, mirrors '
         'that do not match, units with no output left for a box, and two processors with one IP address. It changes '
         'nothing. An empty list means the app knows of none.',
         limit=LIMIT, cursor=CURSOR),
]

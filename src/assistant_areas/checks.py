"""An assistant's tool that lists the data problems of a show
(assistant-checks.js)."""
from assistant_schema import CURSOR, LIMIT
from assistant_tools import read

TOOLS = [
    read('check_data', 'Check the data',
         'The data problems the app knows of: screens not plugged in, ports over their load, two screens on one '
         'port, missing backups, mirrors that do not match, no output left for a box, two processors with one IP '
         'address. Empty means none.',
         limit=LIMIT, cursor=CURSOR),
]

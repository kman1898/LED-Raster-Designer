"""
The short list of tools, and the way to all the others.

A program reads its list of tools into every conversation, and the whole
list is long. So it is given the everyday tools (EVERYDAY) and four more:

    find_tools        finds any tool by plain words, and gives its whole
                      definition, every field and limit
    use_read_tool     run one that only reads
    use_change_tool   run one that changes the show
    use_delete_tool   run one that deletes or replaces something

Three to run with, not one, so a program that asks its person before a
change or a deletion can still tell them apart. What runs is the tool
itself, by the very way a direct call takes (assistant_tools.call): the same
checks, locks, questions and undo step.

A tool called by its own name works whether it is on the list or not. The
person can have every tool listed instead (Help > Connect an assistant,
assistant_link.every_tool).
"""
import difflib
import functools
import math
import re

import assistant_schema as schema
import assistant_tools
from assistant_tools import ACT, READ, Tool

EVERYDAY = (
    'get_show', 'list_screens', 'get_screen', 'search_panels', 'create_screens', 'update_screens',
    'list_cables', 'set_cable_lengths', 'check_data', 'check_power', 'check_fiber', 'get_pull_sheet',
    'get_picture', 'export_files', 'run_batch', 'undo', 'get_history', 'set_screens_locked')

# One line for each area, and the order they are told in.
AREAS = {
    'show': 'The open show: read it, save it, open a recent one, undo, and several calls as one change.',
    'screens': 'Screens: list them, rename, resize and move them, lock them.',
    'build': 'Add, copy and delete screens, change their panel, size a wall, hide or halve cabinets.',
    'library': 'The library of LED panels, favorites, presets and color palettes.',
    'arrange': 'Line screens up, space them, turn them, order and hide them, move them to another canvas.',
    'groups': 'Screen groups: several screens that act as one wall.',
    'canvases': 'Canvases: the rasters the screens sit on.',
    'looks': 'Names, labels, colors, gradients and cabinet numbers on the screens, and the Show Look.',
    'layers': 'Text and picture layers.',
    'shapes': 'Curved walls, corners, angles at single seams, and the angles panels lock at.',
    'bars': 'Header and footer bars: what a wall hangs from or stands on.',
    'stage3d': 'Where screens stand on the 3D stage.',
    'processors': 'Processors: find a model, add, change and remove them, IP addresses and redundancy.',
    'cards': 'Processor cards and breakout boxes.',
    'ports': 'Plug screens into the ports of processors, name ports, choose backups.',
    'data': 'Data settings of screens, and ports drawn by hand.',
    'datalook': 'How data is drawn: line colors, arrows, tags, and names of the screens\' own ports.',
    'snakes': 'Data snakes: several home runs in one cable.',
    'checks': 'Check the data for problems.',
    'power': 'Power settings of screens: voltage, amperage, breakouts, how circuits are filled and named.',
    'circuits': 'Circuits and multis: plug them into distros, name them, share them on 2fers, draw them by hand.',
    'distros': 'Distros and services: outputs, loads, balance and presets.',
    'boxpower': 'What powers the breakout boxes.',
    'powercheck': 'Check the power for problems.',
    'fiber': 'Fiber cables and Cat snakes: add, change, copy and delete them, and bad strands.',
    'patch': 'Patch links onto fiber, Auto patch, barrels, fan-outs, Duplex or BiDi, and Cat cables.',
    'fiberplan': 'Where things are drawn on the Fiber Plan.',
    'signals': 'Other signals on the fiber (cameras, SDI, network, intercom) and their patch cables.',
    'cables': 'Every cable of the show (home runs, snakes, circuits, fiber, patch cables) and its length.',
    'labels': 'Sticker labels for the cables.',
    'pullsheet': 'The pull sheet: gear and cables to pull, rows of your own, cable stock.',
    'beaches': 'Beaches: the places backstage that gear is pulled to.',
    'binder': 'The binder the crew prints: pages, title block, revisions, paper.',
    'paperwork': 'Pictures of a tab, a screen, a wiring drawing or a binder page.',
    'exports': 'Save files: pull sheet, binder, labels, pictures, 3D model.',
    'notes': 'The notes and the checklist of the show.',
    'idm': 'Bad modules on the IDM Locator and the list of swaps.',
}

# ── Searching ─────────────────────────────────────────────────────────────

# Words of one line here find each other: what a crew calls a thing, and
# what the app does.
_ALIKE = [line.split() for line in """
circuit tail
multi soca socapex mult
distro pd distribution
homerun lead
snake loom bundle
screen wall display
label tag sticker flag
header hang fly flown rigging bumper
footer stack ground
panel tile cabinet
module idm dead bad broken faulty
processor controller
box breakout cvt xd switch
fiber optic tac mtp glass
pullsheet gear inventory packing prep
binder paperwork pdf booklet packet
splitter 2fer 3fer share
name rename call title
delete remove erase out
off unplug unpatch
change update edit rename
whole full over overloaded limit
add create new make
move place position shift put
turn rotate rotation tilt spin yaw flip
copy duplicate clone
lock unlock
hide show visible visibility hidden
size resize dimension big tall wide
length long feet meters foot
balance leg phase even uneven
plug patch connect assign hook
unplug unpatch disconnect pull
check problem wrong error missing warning trouble
curve bend radius arc curved
corner fold 90
color paint gradient tint
picture image screenshot preview look photo logo
export save file download
backup redundancy redundant spare
watt amp volt voltage load electrical draw
service house generator utility
note checklist todo reminder left
cat cat6 cat6a copper
location position
favorite star
kind type model
empty blank new
beach location backstage
canvas raster
preset template favorite
signal camera sdi intercom comms video
barrel coupler join splice extend
history undo revert redo back changed
open recent load
ip network subnet gateway address
3d stage
text caption layer
pattern direction serpentine order snaking
jumper interconnect
hole cut cutout hide
revision rev version
align line space distribute
list read get show
page sheet
""".strip().splitlines()]
# Two words that are one thing.
_PAIRS = {('home', 'run'): 'homerun', ('pull', 'sheet'): 'pullsheet', ('two', 'fer'): '2fer', ('three', 'fer'): '3fer',
          ('show', 'look'): 'showlook', ('pixel', 'map'): 'pixelmap', ('pull', 'list'): 'pullsheet',
          ('gear', 'list'): 'pullsheet', ('title', 'block'): 'titleblock', ('fan', 'out'): 'fanout'}
_ONE = {'twofer': '2fer', 'threefer': '3fer', '2fers': '2fer', '3fers': '3fer', 'homeruns': 'homerun', 'optical': 'optic'}
_SMALL = set('a an the of to for in on at with and or all every each how do does i what which is are be my our their '
             'its it this that these those from by as so into onto one some any can should would me us we you them they '
             'there where when if not no than then up want need please tool tools use instead take'.split())
# What is done counts for less than what it is done to.
_VERBS = set()              # (their plain forms, below)
# What a crew would say of a tool that its own words do not.
_ALSO = {
    'redraw_ports_as_one': 'combine merge ports', 'save_show': 'save my work', 'set_looks': 'show weight color labels on a wall',
    'set_fan_outs': 'patch at the box', 'update_processors': 'redundancy', 'update_screens': 'move to exact pixels',
    'add_text': 'put a title or note on the drawing', 'list_screens': 'walls', 'set_screen_power': 'soca breakouts custom', 'draw_circuits': 'custom wiring',
    'draw_ports': 'custom wiring', 'get_looks': 'labels shown number style', 'save_preset': 'keep for other shows',
    'clear_marks': 'start over', 'find_hardware': 'box models', 'make_snakes': 'combine home runs', 'unplug_ports': 'take off a processor',
    'unplug_circuits': 'take off a distro', 'unpatch_fiber': 'take off a strand', 'get_shapes': 'positions of corners',
    'update_snakes': 'type', 'change_panel': 'swap', 'get_pull_sheet': 'how many cables', 'make_groups': 'make one wall of two',
    'get_screen': 'weight resolution pixels size watts of a wall',
    'get_history': 'what changed lately', 'run_batch': 'many tools several changes at once', 'list_distros': 'how full is each',
    'get_distro': 'what is plugged in', 'set_cat_cables': 'copper', 'order_screens': 'front behind', 'unsnake': 'remove break up snake',
    'ungroup': 'remove screen group', 'check_data': 'overloaded screens not plugged in', 'check_power': 'overloaded', 'check_fiber': 'unpatched',
    'get_notes': 'left to do', 'place_in_3d': 'raise lower floor', 'get_binder': 'paperwork', 'start_new_show': 'blank',
    'update_boxes': 'move a box to another output', 'get_screen_power': 'how many circuits needed', 'get_screen_data': 'how many ports needed processor type',
    'plug_circuits': 'connect to power', 'clear_drawn_ports': 'wiring', 'clear_circuits': 'wiring', 'get_fiber_plan': 'drawing',
}
_VERB_WORTH = 0.5
_TYPO = 0.82                     # how alike a misspelled word must be


def _stem(word):
    word = _ONE.get(word, word)
    if len(word) > 4 and word.endswith('ies'):
        return word[:-3] + 'y'
    for end in ('ing', 'ed'):
        if len(word) > len(end) + 2 and word.endswith(end):
            word = word[:-len(end)]
            if len(word) > 3 and word[-1] == word[-2] and word[-1] not in 'ls':
                word = word[:-1]
            break
    else:
        if len(word) > 3 and word.endswith('s') and not word.endswith('ss') and word not in ('canvas', 'status'):
            word = word[:-1]
    return word[:-1] if len(word) > 3 and word.endswith('e') else word


def _tokens(text):
    """The words of a text in their plain form, and the pairs in it."""
    words = re.findall(r'[a-z0-9]+', re.sub(r"(?<=\d)-(?=fer)|'s\b|\bturn (?=on\b|off\b)", '', text.lower()))
    # (every distro is a power distro)
    words = [w for w, after in zip(words, words[1:] + ['']) if (w, after.rstrip('s')) != ('power', 'distro')]
    plain = [re.sub(r's$', '', w) for w in words]
    pairs = [one for two, one in _PAIRS.items() if two in zip(plain, plain[1:])]
    return [_stem(w) for w in words if w not in _SMALL] + [_stem(p) for p in pairs]


_VERBS.update(map(_stem, 'add change create delete edit erase get keep list make move new put read remove rename save set '
                         'show swap update'.split()))
_ALIKE_OF = {}
for _line in _ALIKE:
    for _w in _line:
        _ALIKE_OF.setdefault(_stem(_w), set()).update(_stem(x) for x in _line)


def _inside(piece):
    """(the names of the fields of a schema, everything said about them)."""
    names, said = [], []
    for name, sub in (piece.get('properties') or {}).items():
        if sub is schema.WHERE or name in ('limit', 'cursor', 'dry_run'):
            continue
        names.append(name)
        deeper = _inside(sub)
        names += deeper[0]
        said += [sub.get('description', ''), *map(str, sub.get('enum') or ()), *deeper[1]]
    for sub in (piece.get('items'), *(piece.get('anyOf') or ())):
        if sub:
            deeper = _inside(sub)
            names += deeper[0]
            said += [sub.get('description', ''), *map(str, sub.get('enum') or ()), *deeper[1]]
    return names, said


@functools.lru_cache(maxsize=1)
def _index():
    """{tool: {word: how much it counts there}}, and every word."""
    index = {}
    for t in assistant_tools.all_tools().values():
        names, said = _inside(t.input)
        words = index[t.name] = {}
        for worth, text in ((0.6, ' '.join(said)), (0.8, AREAS.get(t.area, '')), (1.5, ' '.join(names)),
                            (2.0, t.description), (4.0, _ALSO.get(t.name, '')), (4.0, t.title), (4.0, t.name)):
            for w in _tokens(text.replace('_', ' ')):
                words[w] = max(words.get(w, 0), worth)
    return index, set().union(*index.values())


def search(text):
    """The names of the tools that fit the words, the best first."""
    index, known = _index()
    asked = []
    for w in dict.fromkeys(_tokens(text.replace('_', ' '))):
        found = {w: 1.0, **{x: 0.85 for x in _ALIKE_OF.get(w, ()) if x != w}}
        if not any(x in known for x in found):
            found = {x: 0.5 for x in difflib.get_close_matches(w, sorted(known), 3, _TYPO)}
        # what few tools speak of, in any of its words, tells them apart
        few = sum(1 for words in index.values() if any(x in words for x in found))
        asked.append((math.log(1 + len(index) / max(few, 1)) * (_VERB_WORTH if w in _VERBS else 1), found))
    scored = []
    for order, (name, words) in enumerate(index.items()):
        hits = [tells * max((words.get(x, 0) * much for x, much in found.items()), default=0) for tells, found in asked]
        if any(hits):
            # most of its name asked for is worth more than a word in passing
            mine = set(_tokens(name.replace('_', ' ')))
            named = sum(1 for w in mine if any(w in found for _, found in asked)) / len(mine)
            score = sum(hits) * sum(1 for h in hits if h) / len(asked) * (1 + named) * (1.15 if name in EVERYDAY else 1)
            scored.append((-score, order, name))
    scored.sort()
    return [name for score, _, name in scored if score <= scored[0][0] * 0.15]


# ── The four tools ────────────────────────────────────────────────────────

RUNS = {'use_read_tool': 'only reads', 'use_change_tool': 'changes something', 'use_delete_tool': 'deletes or replaces something'}


def run_with(tool):
    """The one of the three that runs a tool."""
    return 'use_read_tool' if tool.kind == READ else 'use_delete_tool' if tool.destructive else 'use_change_tool'


def whole(tool):
    """A tool as find_tools gives it: all of it, by itself."""
    return {'name': tool.name, 'title': tool.title,
            'call': tool.name if tool.name in EVERYDAY else run_with(tool),
            'description': tool.description, 'inputSchema': schema.full(tool.input)}


def _areas():
    by_area = {}
    for t in assistant_tools.all_tools().values():
        by_area.setdefault(t.area, []).append(t.name)
    return [{'area': a, 'about': AREAS[a], 'tools': by_area[a]} for a in AREAS if a in by_area]


def _find(args):
    words, area = args.get('words'), args.get('area')
    tools = assistant_tools.all_tools()
    if not words and not area:
        return {'areas': _areas()}
    if area and area not in AREAS:
        raise ValueError(f'area: there is no area called {area}; these are: {", ".join(AREAS)}.')
    limit = args.get('limit', 3)
    exact = list(dict.fromkeys(re.findall(r'[a-z0-9_]+', words or '')))
    if '_' in (words or '') and all(n in tools for n in exact):
        names, limit = exact, args.get('limit', 20)
    else:
        names = search(words) if words else list(tools)
    names = [n for n in names if not area or tools[n].area == area]
    if not names:
        return {'total': 0, 'tools': [], 'note': f'No tool fits {words!r}. These are all the areas: look in one of them '
                                                 'with area, or try other words.', 'areas': _areas()}
    sent = args.get('cursor')
    start = 0 if sent is None else int(sent[2:]) if re.fullmatch(r'at\d{1,6}', sent) else -1
    if not 0 <= start < len(names):
        raise ValueError('cursor: that is not one from an answer before. Leave it out to start again.')
    end = start + limit
    rest = names[end:]
    return {'total': len(names), 'tools': [whole(tools[n]) for n in names[start:end]],
            **({'more': {n: tools[n].title for n in rest[:20]}, 'next_cursor': f'at{end}'} if rest else {})}


_TOOL = schema.text('The name of the tool, from find_tools.', minLength=1, maxLength=80)
_ARGS = {'type': 'object', 'description': 'What the tool takes, as its inputSchema in find_tools says.'}


def _runner(name, title, description, kind, destructive=False):
    return Tool(name, title, description, schema.fields('tool', tool=_TOOL, arguments=_ARGS), kind,
                batch=False, destructive=destructive)


TOOLS = {t.name: t for t in (
    Tool('find_tools', 'Find a tool',
         'Find any tool of the app by plain words: "name circuits", "data snake", "curve a wall". Most are not on your '
         'list. Answers with the whole definition of each, and in call the tool to run it with. With nothing sent: every '
         'area of the app and its tools.',
         schema.fields(words=schema.text('What you want to do, or the names of tools.', minLength=1, maxLength=300),
                       area=schema.text('Only the tools of this area.', minLength=1, maxLength=40),
                       limit=schema.integer('How many definitions (default 3).', minimum=1, maximum=20),
                       cursor=schema.CURSOR),
         READ, batch=False, run=_find),
    _runner('use_read_tool', 'Run a tool that reads', 'Run a tool from find_tools that only reads.', READ),
    _runner('use_change_tool', 'Run a tool that changes the show',
            'Run a tool from find_tools that changes the show. dry_run goes in arguments.', ACT),
    _runner('use_delete_tool', 'Run a tool that deletes or replaces',
            'Run a tool from find_tools that deletes or replaces something. dry_run goes in arguments.', ACT, True),
)}


def listed(every_tool):
    """tools/list: the short one, or every tool."""
    tools = assistant_tools.all_tools()
    if every_tool:
        return [t.listed() for t in tools.values()]
    return [tools[n].listed() for n in EVERYDAY] + [t.listed() for t in TOOLS.values()]


def through(runner, args):
    """(the tool a runner is to run, why it will not): one of them is None."""
    name = args['tool']
    tool = assistant_tools.find(name)
    if tool is None:
        near = difflib.get_close_matches(name, assistant_tools.all_tools(), 3)
        return None, f'tool: there is no tool called {name}.{" Did you mean " + " or ".join(near) + "?" if near else ""} find_tools finds them.'
    if name in TOOLS or name == 'set_screens_locked':
        return None, f'tool: {name} is only ever called by its own name, never through another tool.'
    right = run_with(tool)
    if right != runner:
        return None, f'tool: {name} {RUNS[right]}. Run it with {right}.'
    return tool, None

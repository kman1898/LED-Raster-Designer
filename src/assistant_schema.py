"""
What a tool may be sent, and the words that say what was wrong with it.

A tool's input is written as JSON Schema, the part of it this file checks:
type, enum, properties, required, additionalProperties (false), items,
minItems, maxItems, minimum, maximum, minLength, maxLength, anyOf. A schema
that says anything else is a mistake in the tool (check_schema, the tests).

The pieces most tools share are below: naming screens, the `where` filter,
dry_run, and a list's pages.

A program reads every tool on its list into every conversation, so the list
has the schema in few words (brief): the shared pieces are explained once,
in the instructions (assistant_guide.py), and the limits are left for the
error that names them. find_tools gives the whole one (full), and a call is
always held to that.
"""
import json
import re

_KNOWN = {'type', 'enum', 'properties', 'required', 'additionalProperties', 'items', 'minItems',
          'maxItems', 'minimum', 'maximum', 'minLength', 'maxLength', 'anyOf', 'description',
          'title', 'default', 'examples', 'same_as', 'short'}
_TYPES = {
    'string': lambda v: isinstance(v, str),
    'boolean': lambda v: isinstance(v, bool),
    'integer': lambda v: (isinstance(v, int) and not isinstance(v, bool))
    or (isinstance(v, float) and v.is_integer()),
    'number': lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and v == v,
    'array': lambda v: isinstance(v, list),
    'object': lambda v: isinstance(v, dict),
    'null': lambda v: v is None,
}
_SAY = {'string': 'text', 'boolean': 'true or false', 'integer': 'a whole number',
        'number': 'a number', 'array': 'a list', 'object': 'an object', 'null': 'null'}


def check_schema(schema, at='input'):
    """[what is wrong with a schema], [] when this file can hold a call to it."""
    out = [f'{at}: {k} is not checked' for k in schema if k not in _KNOWN]
    types = schema.get('type')
    for t in types if isinstance(types, list) else [types] if types else []:
        if t not in _TYPES:
            out.append(f'{at}: type {t}')
    for name, sub in (schema.get('properties') or {}).items():
        out += check_schema(sub, f'{at}.{name}')
    out += [f'{at}: {n} is required and not described' for n in schema.get('required') or ()
            if n not in (schema.get('properties') or {})]
    if 'items' in schema:
        out += check_schema(schema['items'], f'{at}[]')
    for sub in schema.get('anyOf') or ():
        out += check_schema(sub, at)
    return out


def _sent(value):
    text = json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= 80 else text[:77] + '...'


def problem(value, schema, at=''):
    """The first thing wrong with `value`, as a sentence that names the
    field, what was sent and what is allowed; None when it fits."""
    field = at or 'The arguments'
    if 'anyOf' in schema:
        if all(problem(value, sub, at) for sub in schema['anyOf']):
            return f'{field}: {_sent(value)} was sent; {allowed(schema)} is allowed.'
        return None
    types = schema.get('type')
    if types:
        types = types if isinstance(types, list) else [types]
        if not any(_TYPES[t](value) for t in types):
            return f'{field}: {_sent(value)} was sent; {allowed(schema)} is allowed.'
    if 'enum' in schema and value not in schema['enum']:
        return f'{field}: {_sent(value)} was sent; {allowed(schema)} is allowed.'
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if ('minimum' in schema and value < schema['minimum']) or ('maximum' in schema and value > schema['maximum']):
            return f'{field}: {_sent(value)} was sent; {allowed(schema)} is allowed.'
    if isinstance(value, str):
        if len(value) < schema.get('minLength', 0) or len(value) > schema.get('maxLength', len(value)):
            return f'{field}: {_sent(value)} was sent; {allowed(schema)} is allowed.'
    if isinstance(value, list):
        if len(value) < schema.get('minItems', 0) or len(value) > schema.get('maxItems', len(value)):
            return f'{field}: {len(value)} items were sent; {allowed(schema)} is allowed.'
        if 'items' in schema:
            for i, item in enumerate(value):
                why = problem(item, schema['items'], f'{at}[{i}]')
                if why:
                    return why
    if isinstance(value, dict):
        fields = schema.get('properties') or {}
        for name in schema.get('required') or ():
            if name not in value:
                return f'{_join(at, name)}: missing; {allowed(fields[name])} is needed.'
        for name, item in value.items():
            if name in fields:
                why = problem(item, fields[name], _join(at, name))
                if why:
                    return why
            elif schema.get('additionalProperties') is False:
                return f'{_join(at, name)}: there is no such field; these are: {", ".join(fields) or "none"}.'
    return None


def _join(at, name):
    return f'{at}.{name}' if at else name


def allowed(schema):
    """What a schema takes, in words."""
    if 'anyOf' in schema:
        return ' or '.join(dict.fromkeys(allowed(s) for s in schema['anyOf']))
    if 'enum' in schema:
        return 'one of ' + ', '.join('null' if v is None else str(v) for v in schema['enum'])
    types = schema.get('type')
    types = types if isinstance(types, list) else [types] if types else []
    text = ' or '.join(_SAY[t] for t in types) or 'any value'
    low, high = schema.get('minimum'), schema.get('maximum')
    if low is not None and high is not None:
        text += f' from {low} to {high}'
    elif low is not None:
        text += f' of {low} or more'
    elif high is not None:
        text += f' up to {high}'
    if schema.get('maxLength') is not None:
        text += f' of {schema.get("minLength", 0)} to {schema["maxLength"]} letters'
    elif schema.get('minLength'):
        text += ' that is not empty'
    if schema.get('maxItems') is not None:
        text += f' of {schema.get("minItems", 0)} to {schema["maxItems"]} items'
    elif schema.get('minItems'):
        text += f' of {schema["minItems"]} or more items'
    return text


# ── The pieces tools share ────────────────────────────────────────────────

def text(description, **more):
    return {'type': 'string', 'description': description, **more}


def number(description, **more):
    return {'type': 'number', 'description': description, **more}


def integer(description, **more):
    return {'type': 'integer', 'description': description, **more}


def yes_no(description):
    return {'type': 'boolean', 'description': description}


def one_of(description, *values):
    return {'type': 'string', 'enum': list(values), 'description': description}


def fields(*required, **properties):
    """An object of just these fields."""
    out = {'type': 'object', 'properties': properties, 'additionalProperties': False}
    if required:
        out['required'] = list(required)
    return out


# A thing of the show by its name or its id.
REF = {'type': ['string', 'integer'], 'minLength': 1, 'maxLength': 300}


def refs(description, **more):
    return {'type': 'array', 'items': REF, 'minItems': 1, 'maxItems': 2000, 'description': description, **more}


# The cables between the cabinets of a run, data's and power's (app-jumpers.js).
JUMPERS = {
    'jumper_vertical': {'type': ['number', 'null'], 'minimum': 0.1, 'maximum': 1000,
                        'description': 'The jumper to the cabinet above or below, in the show\'s unit. null is no cable. '
                                       'Each screen has its own, in a group too.'},
    'jumper_horizontal': {'type': ['number', 'null'], 'minimum': 0.1, 'maximum': 1000,
                          'description': 'The jumper to the cabinet beside.'},
}
SCREENS = refs('Screens, each by its name or its id.')
WHERE = {**fields(
    name=text('Name pattern; * stands for any letters. "SL *" is every screen starting with SL. '
              'Capitals do not matter.', minLength=1, maxLength=300),
    group={**REF, 'description': 'In this screen group (name or id).'},
    canvas={**REF, 'description': 'On this canvas (name or id).'},
    processor={**REF, 'description': 'With a port on this processor (name or id).'},
    distro={**REF, 'description': 'Fed from this distro (name or id).'},
    locked=yes_no('Locked screens only, or unlocked only.'),
    visible=yes_no('Shown screens only, or hidden only.'),
), 'description': 'Every screen that fits all of these. {} is every screen.'}
LIMIT = integer('How many to answer with (default 50).', minimum=1, maximum=500)
CURSOR = text('next_cursor from the answer before, for the next page.', minLength=1, maxLength=40)
DRY_RUN = yes_no('true: change nothing, only say what would change.')

# ── In few words ──────────────────────────────────────────────────────────

# The pieces above as a program is given them. What they mean is said once,
# in the instructions.
_SHORT = [
    (WHERE, {'type': 'object', 'description': 'Filter: {name, group, canvas, processor, distro, locked, visible}'}),
    (LIMIT, {'type': 'integer'}), (CURSOR, {'type': 'string'}), (DRY_RUN, {'type': 'boolean'}),
    (SCREENS, {'type': 'array', 'items': {'type': 'string'}}),
]
# What a call is held to without the schema saying so first.
_UNSAID = ('additionalProperties', 'minLength', 'maxLength', 'minItems', 'maxItems', 'same_as', 'short')
# The instructions say it of everything.
_BY_NAME = re.compile(r',? (?:each )?by (?:its )?(?:name or (?:its )?id|id or (?:its )?name)\b'
                      r'| \(name or id\)|, by name or id\b')


def same_as(piece, where):
    """The fields of `piece`, which the tool `where` lists in full: here a
    program is given their names."""
    return {**piece, 'same_as': where}


def full(schema):
    """The whole of it, every field and limit, by itself: what find_tools
    gives."""
    if not isinstance(schema, dict):
        return schema
    out = {k: v for k, v in schema.items() if k not in ('same_as', 'short')}
    if 'properties' in out:
        out['properties'] = {n: full(sub) for n, sub in out['properties'].items()}
    if 'items' in out:
        out['items'] = full(out['items'])
    if 'anyOf' in out:
        out['anyOf'] = [full(sub) for sub in out['anyOf']]
    return out


def _range_goes_without_saying(schema):
    """No upper end anybody meets, and a lower one that is plain: 0 or 1,
    or as far the other way. A range is listed whole or not at all."""
    low, high = schema.get('minimum'), schema.get('maximum')
    return (low is None or 0 <= low <= 1 or low <= -1000) and (high is None or high >= 200)


def _words(name, text):
    """A description without what goes without saying, or ''."""
    text = _BY_NAME.sub('', text)
    plain = re.sub(r'[^a-z]', '', re.sub(r'^(?:the|a|an|its) ', '', text.lower()))
    return '' if plain == re.sub(r'[^a-z]', '', name) else text


def brief(schema, name=''):
    """A tool's input as a program is given it: the same fields, fewer words."""
    for piece, short in _SHORT:
        if schema is piece:
            return short
    if schema.get('properties') is WHERE['properties']:
        return {'type': 'object', 'description': f"{_words(name, schema['description'])} {_SHORT[0][1]['description']}"}
    out = {k: v for k, v in schema.items() if k not in _UNSAID}
    if 'description' in out:
        out['description'] = _words(name, schema.get('short') or out['description'])
        if not out['description']:
            del out['description']
    if out.get('type') == REF['type']:
        out['type'] = 'string'              # an id is taken as text too
    if _range_goes_without_saying(schema):
        out.pop('minimum', None)
        out.pop('maximum', None)
    elif 0 <= out.get('minimum', 2) <= 1 and out['maximum'] != 1:
        del out['minimum']
    fields_ = out.get('properties') or {}
    if 'same_as' in schema:
        del out['properties']
        out['description'] = f"{out.get('description', '')} {schema['same_as']} has these fields: {', '.join(fields_)}.".strip()
        return out
    if fields_:
        out['properties'] = {n: brief(sub, n) for n, sub in fields_.items()}
        _once(fields_, out['properties'])
    if 'items' in out:
        out['items'] = brief(out['items'])
        if not out['items']:
            del out['items']
    if 'anyOf' in out:
        out['anyOf'] = [brief(sub) for sub in out['anyOf']]
    return out


def _once(whole, short):
    """Many tools take `set`, the same values for several things, or
    `updates`, an entry for each: the fields they share are listed in `set`."""
    shared = (whole.get('set') or {}).get('properties') or {}
    entry = ((whole.get('updates') or {}).get('items') or {}).get('properties') or {}
    again = [n for n, sub in entry.items() if shared.get(n) == sub]
    if len(again) < 3:
        return
    for n in again:
        del short['updates']['items']['properties'][n]
    short['updates']['description'] = f"{short['updates'].get('description', '')} It takes the fields of set too.".strip()

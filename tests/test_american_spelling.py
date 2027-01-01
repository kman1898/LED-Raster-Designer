"""American spelling in everything the app shows (owner, 2026-12-14: "it is
color not colour. we are an American app not UK").

What is read here is what a person can see: the templates' text and
display attributes (title, placeholder, aria-label, alt, label,
data-tooltip), comments left out; the string literals of every file in
src/static/js (the guide steps in quickstart.js and What's New among them;
a vendored .min.js is not the app's own words and is left out), and the
string literals of the server's Python files, docstrings left out.
No browser: this reads the files.

A few British spellings stay on purpose, and only as whole stored values or
identifiers, never as prose. They are listed in ALLOWED with the reason, so
an old show file, preference or saved choice still opens exactly as before.
"""

import io
import os
import re
import tokenize

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'src')
JS_DIR = os.path.join(SRC, 'static', 'js')
TEMPLATES = [os.path.join(SRC, 'templates', name)
             for name in sorted(os.listdir(os.path.join(SRC, 'templates')))
             if name.endswith('.html')] + [os.path.join(SRC, 'launcher_window.html')]

# Whole words only: a British form glued to a letter, digit or underscore is
# part of an identifier (_idmSyncColours) and never shown.
_IZE = (r'(?:organ|reorgan|optim|minim|maxim|custom|recogn|real|summar|priorit|initial|'
        r'normal|visual|synchron|author|final|categor|apolog|emphas|util|standard|serial|'
        r'penal|central|local|general|synthes|memo|raster|ideal|material|parametr|sanit|'
        r'special|capital|character|random|stabil|polar|symbol|harmon)'
        r'is(?:e|es|ed|ing|ation|ations|er|ers)')
BRITISH = re.compile(
    r'(?<![A-Za-z0-9_])(?:'
    r'(?:re|multi|dis|un)?colour(?:s|ed|ing|less|ful)?'
    r'|(?:re)?centr(?:e|es|ed|ing)|centrelines?'
    r'|grey(?:s|ed|ing|ish|scale)?'
    r'|(?:behavi|neighb|hon|fav|flav|hum|lab|harb|rum|vap|arm)our(?:s|ed|ing|ite|ites|hood)?'
    r'|(?:re|un|mis)?(?:label|cancel|model|travel|level|signal|channel|total|dial|fuel|panel)l(?:ed|ing|er|ers)'
    r'|(?:milli|centi|kilo)?metres?|litres?|fibres?|theatres?|calibres?'
    r'|licences?|catalogue(?:s|d)?|cataloguing|dialogues?|analogues?|programmes?'
    r'|artefacts?|judgements?|acknowledgements?|towards|maths|per cent|whilst|amongst'
    r'|aluminium|tyres?|spelt|learnt|ageing|enrols?|fulfils?|orientated'
    r'|(?:anal|paral|catal)ys(?:e|ed|ing)'
    r'|' + _IZE +
    r')(?![A-Za-z0-9_])', re.I)

# A checkbox is checked, never ticked (owner, 2026-12-14): "Check it",
# "checked", "uncheck", "checkbox". A hyphen also binds here, so a class or
# id such as hw-dock-cable-tick is a name, not a word.
TICK = re.compile(r'(?<![A-Za-z0-9_-])(?:tick[- ]?box(?:es)?|(?:un)?tick(?:s|ed|ing)?)'
                  r'(?![A-Za-z0-9_-])', re.I)
# ...but a tick MARK drawn on the wall is a tick: the IDM Locator's Ticks
# border (short corner marks), named with its Lines and Shade siblings.
TICK_MARKS = re.compile(r'\bLines (?:and|or) Ticks\b|\bTicks, Short corner marks\b')

# file name -> {whole string literal or text: why it stays}
ALLOWED = {
    'app-binder.js': {
        'colour': "the binder palette's stored value (project and preferences)",
        'export-binder-colour': 'element id the saved palette choice keys on',
    },
    'assistant-binder.js': {
        'colour': "the binder palette's stored value, written as the Export window writes it",
    },
    'app-preferences.js': {
        'colour': "the binder palette's stored preference value",
        'pref-binder-colour': 'element id the saved palette choice keys on',
    },
    'app-cable-units.js': {
        'metre': 'a unit word a person may type into a length field',
        'metres': 'a unit word a person may type into a length field',
    },
    'app-pull-list.js': {
        # the pull list sorts a person's own cable names: "fibre" stays a
        # data word so a row they typed that way still sorts as data
        r'\\b(?:ether\\w*|cat(?:5e?|6a?|7|8)?|fiber|fibre|\\w*sdi|hdmi|data':
            "a person's own spelling of their cable names, read, never shown",
    },
    'app-power.js': {
        'neighbour': "an internal source tag in the distro multi-type ladder, never shown",
    },
    'app-model-swap.js': {
        'cancelled': 'a client log field value, matched by the log tests',
    },
    'app-stage3d.js': {
        'centre': "the 3D paint check's internal sample point name, never shown",
    },
    'routes_dialog.py': {
        'cancelled': "the native dialog status and its JSON key, which the client reads",
    },
    # tick marks, not checkboxes: the IDM Locator's Ticks border (its saved
    # value 'ticks' and its button) and the binder's ruler leg ticks
    'index.html': {
        'Ticks': "the IDM Locator's Ticks border button: short corner marks",
    },
    'app.py': {
        'ticks': "the IDM Locator's saved border value (short corner marks)",
    },
    'canvas-idm.js': {
        'ticks': "the IDM Locator's saved border value (short corner marks)",
    },
    'idm-core.js': {
        'ticks': "the IDM Locator's saved border value (short corner marks)",
    },
    'app-idm-locator.js': {
        'ticks': "the IDM Locator's saved border value (short corner marks)",
    },
    'app-binder-overlays.js': {
        'leg ticks': "the overlay log's name for the ruler's leg tick marks",
    },
}


def _js_string_literals(src):
    """[(line, text)] for every string literal in a JS source, comments
    skipped. A template literal gives one piece per run of text between its
    ${...} parts; a regex literal is skipped."""
    out, i, n = [], 0, len(src)
    templates = []
    depth = 0
    prev = ''
    while i < n:
        c = src[i]
        if src.startswith('//', i):
            j = src.find('\n', i)
            i = n if j < 0 else j
            continue
        if src.startswith('/*', i):
            j = src.find('*/', i + 2)
            i = n if j < 0 else j + 2
            continue
        if c == '/' and (prev in ('', 'kw') or prev in '(,=:[!&|?{};+-*%<>~^'):
            j, in_class = i + 1, False
            while j < n and src[j] != '\n':
                ch = src[j]
                if ch == '\\':
                    j += 2
                    continue
                if ch == '[':
                    in_class = True
                elif ch == ']':
                    in_class = False
                elif ch == '/' and not in_class:
                    break
                j += 1
            i, prev = j + 1, 'r'
            continue
        if c in '\'"':
            j, buf = i + 1, []
            while j < n and src[j] != c and src[j] != '\n':
                if src[j] == '\\':
                    buf.append(src[j:j + 2])
                    j += 2
                    continue
                buf.append(src[j])
                j += 1
            out.append((src.count('\n', 0, i) + 1, ''.join(buf)))
            i, prev = j + 1, 's'
            continue
        if c == '`' or (c == '}' and templates and templates[-1] == depth):
            if c == '}':
                templates.pop()
            j, buf = i + 1, []
            while j < n:
                if src[j] == '\\':
                    buf.append(src[j:j + 2])
                    j += 2
                    continue
                if src[j] == '`':
                    j += 1
                    break
                if src.startswith('${', j):
                    templates.append(depth)
                    j += 2
                    break
                buf.append(src[j])
                j += 1
            out.append((src.count('\n', 0, i) + 1, ''.join(buf)))
            i, prev = j, 's'
            continue
        if c == '{':
            depth += 1
        elif c == '}':
            depth -= 1
        if c.isalnum() or c in '_$':
            m = re.match(r'[A-Za-z0-9_$]+', src[i:i + 40])
            word = m.group(0)
            prev = 'kw' if word in ('return', 'typeof', 'case', 'in', 'of', 'delete', 'void',
                                    'throw', 'new', 'instanceof', 'else', 'do', 'yield',
                                    'await') else 'a'
            i += len(word)
            continue
        if not c.isspace():
            prev = c
        i += 1
    return out


def _py_string_literals(src):
    """[(line, text)] for every string literal in a Python source that is not
    a docstring; an f-string's {...} parts are left out."""
    out = []
    prev = tokenize.NEWLINE
    fstring = getattr(tokenize, 'FSTRING_MIDDLE', None)
    for tok in tokenize.generate_tokens(io.StringIO(src).readline):
        if tok.type == tokenize.STRING:
            m = re.match(r'(?i)([rbuf]*)("""|\'\'\'|"|\')', tok.string)
            body = tok.string[m.end():len(tok.string) - len(m.group(2))]
            doc = prev in (tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.NL,
                           tokenize.ENCODING) and len(m.group(2)) == 3
            if 'f' in m.group(1).lower():
                body = re.sub(r'\{[^{}]*\}', ' ', body)
            if not doc:
                out.append((tok.start[0], body))
        elif fstring is not None and tok.type == fstring:
            out.append((tok.start[0], tok.string))
        if tok.type not in (tokenize.COMMENT, tokenize.NL):
            prev = tok.type
    return out


_SHOWN_ATTRS = re.compile(
    r'\b(?:title|placeholder|aria-label|alt|label|data-tooltip)\s*=\s*"([^"]*)"')


def _template_text(html):
    """[(line, text)]: a template's text and display attributes, comments,
    scripts and styles left out (a script's strings are read with the JS)."""
    blank = lambda m: '\n' * m.group(0).count('\n')  # noqa: E731
    html = re.sub(r'<!--.*?-->', blank, html, flags=re.S)
    html = re.sub(r'<(script|style)\b.*?</\1>', blank, html, flags=re.S | re.I)
    out = []
    for number, line in enumerate(html.split('\n'), 1):
        for text in _SHOWN_ATTRS.findall(line):
            out.append((number, text))
        out.append((number, re.sub(r'<[^>]*>', ' ', line)))
    return out


def _hits(name, pieces):
    allowed = ALLOWED.get(name, {})
    hits = []
    for line, text in pieces:
        # a template line is read whole, so its value stands among spaces
        if text in allowed or text.strip() in allowed:
            continue
        for m in BRITISH.finditer(text):
            hits.append('%s:%d: %r in %r' % (name, line, m.group(0), text.strip()[:120]))
        marks = TICK_MARKS.sub(lambda mm: ' ' * len(mm.group(0)), text)
        for m in TICK.finditer(marks):
            hits.append('%s:%d: %r in %r (a checkbox is checked)' % (
                name, line, m.group(0), text.strip()[:120]))
    return hits


def _read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def test_the_templates_read_american():
    hits = []
    for path in TEMPLATES:
        hits += _hits(os.path.basename(path), _template_text(_read(path)))
    assert not hits, 'British spelling on show:\n' + '\n'.join(hits)


def test_the_javascript_strings_read_american():
    """Every string literal in src/static/js: toasts, dialogs, menus, the
    binder and exports, the log, the guide steps and What's New."""
    hits = []
    for name in sorted(os.listdir(JS_DIR)):
        # a .min.js is a vendored library (socket.io), not the app's words
        if name.endswith('.js') and not name.endswith('.min.js'):
            hits += _hits(name, _js_string_literals(_read(os.path.join(JS_DIR, name))))
    assert not hits, 'British spelling in a JS string:\n' + '\n'.join(hits)


def test_the_server_strings_read_american():
    """Every string literal in the server's Python (src/*.py): error
    messages, log lines, exports."""
    hits = []
    for name in sorted(os.listdir(SRC)):
        if name.endswith('.py'):
            hits += _hits(name, _py_string_literals(_read(os.path.join(SRC, name))))
    assert not hits, 'British spelling in a server string:\n' + '\n'.join(hits)


def test_every_allowed_value_is_still_there():
    """An allowance that no longer matches anything is stale: drop it, so
    the list says only what really stays British."""
    stale = []
    for name, allowed in ALLOWED.items():
        if name.endswith('.js'):
            pieces = _js_string_literals(_read(os.path.join(JS_DIR, name)))
        elif name.endswith('.html'):
            pieces = _template_text(_read(os.path.join(SRC, 'templates', name)))
        else:
            pieces = _py_string_literals(_read(os.path.join(SRC, name)))
        texts = {text for _, text in pieces} | {text.strip() for _, text in pieces}
        stale += ['%s: %r' % (name, text) for text in allowed if text not in texts]
    assert not stale, 'allowed but no longer in the file:\n' + '\n'.join(stale)


def test_the_guard_catches_each_word():
    """The guard itself: each British form is caught in a sentence, the
    American forms and identifiers are not."""
    for sample in ('a default colour', 'Colours', 'recoloured', 'centred on the wall',
                   'the centre', 'a grey bar', 'greyed out', 'the behaviour', 'its neighbours',
                   'honoured', 'favour', 'labelled', 'cancelling the chooser', 'modelled',
                   'travelling', 'lengths in metres', 'millimetres', 'a fibre link',
                   'the licence', 'the catalogue', 'an artefact', 'judgement', 'towards it',
                   'the maths', '3 per cent', 'normalised', 'organise the binder',
                   'customised', 'analyse the load', 'it paralysed the run', 'spelt'):
        assert BRITISH.search(sample), sample
    for sample in ('color, colors, colored, center, centered, gray, grayed, behavior, '
                   'neighbor, honored, favor, labeled, canceled, cancellation, modeled, '
                   'traveled, meters, millimeter, fiber, license, catalog, artifact, '
                   'judgment, toward, math, percent, normalized, organize, customized, '
                   'analyze, analyses, analysis, spelled, controller, installed, '
                   '_idmSyncColours, colourPicker, binder_colour, aria-labelledby, '
                   'advertise, revise, surprise, our hours, tour, detour'):
        assert not BRITISH.search(sample), BRITISH.search(sample).group(0)
    # a checkbox is checked; a tick mark drawn on the wall stays a tick
    for sample in ('Tick it and', 'ticked', 'Untick Facts', 'unticked', 'a tick box',
                   'One Wiring tick', 'its box ticks it off', 'tickbox'):
        assert _hits('x.js', [(1, sample)]), sample
    for sample in ('Check it and', 'checked', 'Uncheck Facts', 'a checkbox',
                   'hw-dock-cable-tick', 'data-snake-tick-3', 'sticky', 'ticket',
                   'in the Lines and Ticks borders', 'Pick Shade, Lines or Ticks',
                   'Ticks, Short corner marks at every module'):
        assert not _hits('x.js', [(1, sample)]), sample


def test_the_readers_skip_comments_and_docstrings():
    """Comments and docstrings are not on show; strings are."""
    js = ("// the colour\nconst a = 'Shown';  /* grey */\nconst t = `${n} is ${x} shown`;\n"
          "const r = /colour/;\n")
    assert [t for _, t in _js_string_literals(js)] == ['Shown', '', ' is ', ' shown']
    py = ('def f():\n    """The colour."""\n    # grey\n    return "a colour"\n')
    assert [t for _, t in _py_string_literals(py)] == ['a colour']
    html = '<!-- grey -->\n<div title="the colour">Colour</div>\n<input id="pref-binder-colour">'
    texts = [t for _, t in _template_text(html)]
    assert 'the colour' in texts and any('Colour' in t for t in texts)
    assert not any('pref-binder-colour' in t for t in texts)

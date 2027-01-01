"""Collect every text of the app there is to translate.

    <python> scripts/collect_strings.py             write static/i18n/strings.json
    <python> scripts/collect_strings.py --check     say what is stale or wrong
    <python> scripts/collect_strings.py --left app-dock.js [...]
                    the texts in these modules that nothing translates yet
                    (a list to work through, not a verdict); with no names,
                    the count of every module

What is collected: every text of the templates (i18n.template_strings),
every _t, _h, _tn, _tc and _tk of static/js, every i18n.t, tn, say and
sayn of the server and every fixed 'error' it answers with. Run it
after changing any text; when two branches both changed the list, take
either side of the conflict and run it again.

tests/test_languages.py runs the same checks: the list is up to date, no
text is built in a way that cannot be translated, and each language's file
(problems_in_language) fits the list.
"""
import html
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
JS = os.path.join(SRC, 'static', 'js')
sys.path.insert(0, SRC)

import i18n  # noqa: E402

TEMPLATES = ('index.html', 'idm_phone.html', 'fiber_phone.html', 'phone_boot.html', 'output.html',
             '../launcher_window.html')
# Written with HTML entities (&rsquo;), read back as text before they are shown
ENTITIES = {'quickstart.js'}
NOT_OURS = {'socket.io.min.js', 'i18n.js'}


def _read(path):
    with open(path, encoding='utf-8') as fh:
        return fh.read()


def js_files():
    return sorted(n for n in os.listdir(JS) if n.endswith('.js') and n not in NOT_OURS)


# ── reading a call's text ───────────────────────────────────────────────

_STR = r"""'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`"""
_PART_RE = re.compile(r'\s*(' + _STR + r')\s*', re.S)
_JS_ESC = {'n': '\n', 't': '\t', 'r': '\r', 'b': '\b', 'f': '\f', 'v': '\v', '0': '\0', '\n': ''}


def _unquote(lit):
    """A JavaScript or Python string literal's text."""
    def esc(m):
        s = m.group(1)
        if s[0] == 'u' and len(s) > 1:
            return chr(int(s.strip('u{}'), 16))
        if s[0] == 'x' and len(s) > 1:
            return chr(int(s[1:], 16))
        return _JS_ESC.get(s, s)
    return re.sub(r'\\(u\{[0-9A-Fa-f]+\}|u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2}|.)', esc, lit[1:-1], flags=re.S)


def literal(source, pos, plus=True):
    """The text written at POS: one literal, or several joined by + (Python:
    side by side). (text, end), or (None, why) where it is not one."""
    out = []
    while True:
        m = _PART_RE.match(source, pos)
        if not m:
            return (None, 'joined to something that is not a text') if out else (None, 'not a text')
        if m.group(1)[0] == '`' and '${' in m.group(1):
            return None, 'a value is put in with ${}: name it, {like this}, and pass it after the text'
        out.append(_unquote(m.group(1)))
        pos = m.end()
        if plus and source[pos:pos + 1] == '+':
            pos += 1
        elif plus or not _PART_RE.match(source, pos):
            return ''.join(out), pos


def _in_comment(source, at):
    line = source[source.rfind('\n', 0, at) + 1:at]
    return bool(re.match(r'\s*(//|\*|/\*|#)', line) or re.search(r'(?<![:\'"`])//\s', line))


_JS_CALL_RE = re.compile(r'(?<![\w$.])(?<!function )(_t|_h|_tn|_tc|_tk)\(')


# A translation in markup: it may hold a quote or an ampersand
_RAW_MARKUP_RE = re.compile(r'''(?:>|=")\$\{\s*(?:[^{}`]*\?\s*)?_t[nc]?\(|>['"`]\s*\+\s*_t[nc]?\(''')
# A name of its own in the way of the page's: _t('...') there calls that
_NAMES = r'(?:_t|_h|_tn|_tc|_tk|_tList|_tError|_tKeys|lrdI18n)'
_SHADOW_RE = re.compile(r'\b(?:const|let|var|function|class)\s+' + _NAMES + r'\b'
                        r'|\((?:[^()]*,)?\s*' + _NAMES + r'\s*(?:,[^()]*)?\)\s*(?:=>|\{)|(?<![\w$.])' + _NAMES + r'\s*=>')


def js_strings(source):
    """([(key, line)], [(why, line)]) of one JavaScript source."""
    keys, wrong = [], []
    for m in _JS_CALL_RE.finditer(source):
        if _in_comment(source, m.start()):
            continue
        fn, line = m.group(1), source.count('\n', 0, m.start()) + 1
        text, end = literal(source, m.end())
        if text is None:
            # _t(WORDS[kind]) shows a text marked with _tk where it is
            # written; the others always take the text itself
            starts_text = re.match(r"\s*['\"`]", source[m.end():m.end() + 80])
            if fn != '_t' or starts_text:
                wrong.append((f'{fn}(: {end}', line))
            continue
        if fn in ('_tn', '_tc'):
            if source[end:end + 1] != ',':
                wrong.append((f'{fn}(: a second text is missing', line))
                continue
            second, why = literal(source, end + 1)
            if second is None:
                wrong.append((f'{fn}(: the second text: {why}', line))
                continue
            text += (i18n.PLURAL_SEP if fn == '_tn' else i18n.CONTEXT_SEP) + second
        elif source[end:end + 1] not in (',', ')'):
            wrong.append((f'{fn}(: joined to something that is not a text', line))
            continue
        if not text.strip():
            wrong.append((f'{fn}(: an empty text', line))
            continue
        keys.append((text, line))
    for rule, why in ((_RAW_MARKUP_RE, '_t in markup: use _h there, or this._esc(_tn(...)) for a plural'),
                      (_SHADOW_RE, 'a name that is i18n.js\'s own: call it something else')):
        for m in rule.finditer(source):
            if not _in_comment(source, m.start()):
                wrong.append((why, source.count('\n', 0, m.start()) + 1))
    return keys, wrong


_PY_CALL_RE = re.compile(r'(?<![\w.])(?:i18n\.)(t|tn|say|sayn)\(')
_PY_ERROR_RE = re.compile(r"'error':\s*(?=['\"(])")


def py_strings(source):
    keys, wrong = [], []
    for m in _PY_CALL_RE.finditer(source):
        line = source.count('\n', 0, m.start()) + 1
        text, end = literal(source, m.end(), plus=False)
        if text is None:
            if m.group(1) in ('tn', 'sayn') or re.match(r"\s*f?['\"]", source[m.end():m.end() + 40]):
                wrong.append((f'i18n.{m.group(1)}(: {end}', line))
            continue
        if m.group(1) in ('tn', 'sayn'):
            second, why = literal(source, end + 1, plus=False)
            if second is None:
                wrong.append((f'i18n.{m.group(1)}(: the second text: {why}', line))
                continue
            text += i18n.PLURAL_SEP + second
        keys.append((text, line))
    for m in _PY_ERROR_RE.finditer(source):
        at = m.end() + (1 if source[m.end()] == '(' else 0)
        text, _end = literal(source, at, plus=False)
        if text and i18n.is_text(text):
            keys.append((text, source.count('\n', 0, m.start()) + 1))
    return keys, wrong


# ── the list ────────────────────────────────────────────────────────────

def collect():
    """({key: [files]}, [what cannot be translated as it is written])."""
    found, wrong = {}, []

    def take(keys, name):
        for key in keys:
            files = found.setdefault(key, [])
            if name not in files:
                files.append(name)

    for name in TEMPLATES:
        take(i18n.template_strings(_read(os.path.join(SRC, 'templates', name))), os.path.basename(name))
    for name in js_files() + ['i18n.js']:
        keys, bad = js_strings(_read(os.path.join(JS, name)))
        take([html.unescape(k) if name in ENTITIES else k for k, _line in keys], name)
        if name != 'i18n.js':
            wrong += [f'{name}:{line}: {why}' for why, line in bad]
    for name in sorted(n for n in os.listdir(SRC) if n.endswith('.py') and n != 'i18n.py'):
        keys, bad = py_strings(_read(os.path.join(SRC, name)))
        take([k for k, _line in keys], name)
        wrong += [f'{name}:{line}: {why}' for why, line in bad]
    return {k: sorted(found[k]) for k in sorted(found, key=lambda s: (s.lower(), s))}, wrong


def as_text(found):
    """strings.json: a text a line, so two branches seldom meet."""
    rows = [f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v)}' for k, v in found.items()]
    return '{\n' + ',\n'.join(rows) + '\n}\n'


def list_path():
    return os.path.join(i18n.I18N_DIR, 'strings.json')


def stale():
    """What strings.json has wrong against the code: [] when up to date."""
    found, wrong = collect()
    try:
        have = json.loads(_read(list_path()))
    except (OSError, ValueError):
        return ['strings.json is missing or broken'] + wrong
    out = [f'not in the list: {k!r} ({", ".join(v)})' for k, v in found.items() if k not in have]
    out += [f'in the list, in no file: {k!r}' for k in have if k not in found]
    out += [f'the files it is in: {k!r}' for k in found if k in have and have[k] != found[k]]
    return out + wrong


# ── a language's file ───────────────────────────────────────────────────

PLURALS = {'es': ('one', 'many', 'other'), 'fr': ('one', 'many', 'other'), 'pt-BR': ('one', 'many', 'other'),
           'it': ('one', 'many', 'other'), 'de': ('one', 'other'),
           'ja': ('other',), 'zh-CN': ('other',), 'ko': ('other',)}


def _marks(text):
    return sorted(i18n.MARK_RE.findall(text))


def problems_in_language(code, texts, listed, state):
    """What is wrong with one language's file. A draft may lack texts and
    nothing else; an offered language lacks none."""
    out = []
    for key, value in texts.items():
        if key not in listed:
            out.append(f'{code}: not a text of the app: {key!r}')
            continue
        if i18n.PLURAL_SEP in key:
            if not isinstance(value, dict) or 'other' not in value:
                out.append(f'{code}: a plural needs {{"one": ..., "other": ...}}: {key!r}')
                continue
            odd = [c for c in value if c not in PLURALS.get(code, ('one', 'other'))]
            if odd:
                out.append(f'{code}: {odd} is no plural of this language: {key!r}')
            want = _marks(key.split(i18n.PLURAL_SEP)[1])
            values = [(c, v, want) for c, v in value.items()]
        else:
            values = [('', value, _marks(i18n.text_of(key)))]
        for c, text, want in values:
            if not isinstance(text, str) or not text.strip():
                out.append(f'{code}: an empty translation: {key!r} {c}')
            # ("one" may leave the number out: "una página")
            elif _marks(text) != want and not (c == 'one' and _marks(text) == [m for m in want if m != '{n}']):
                out.append(f'{code}: its {{values}} and <tags> differ from the English: {key!r} {c}')
            elif re.search('[–—]', text):
                out.append(f'{code}: a long dash: {key!r} {c}')
    if state != 'draft':
        out += [f'{code}: missing: {k!r}' for k in listed if k not in texts]
    return out


# ── what is left to do ──────────────────────────────────────────────────

_ANY_STR_RE = re.compile(_STR, re.S)
_CODE_WORDS = {'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End',
               'Content-Type', 'use strict', 'QuotaExceededError', 'AbortError'}
# markup over several lines: the words between its tags, and in the
# attributes a person reads
_MARKUP_RE = re.compile(r'''>([^<>`]*[A-Za-z][^<>`]*)</'''
                        r'''|\b(?:title|placeholder|aria-label|data-tooltip|data-label)="([^"]*[A-Za-z][^"]*)"''')
_NOT_SHOWN_RE = re.compile(
    r'(sendClientLog|console\.|querySelector|getElementById|classList|className|addEventListener|cssText'
    r'|\.style\b|import |saveState\(|setAttribute\(\'(?!title|data-tooltip|aria-label|placeholder)'
    r'|createElement|localStorage|\bmsg: |ctx\.font|\.closest\(|\.matches\()')


def left(name):
    """The texts of a module that look shown and are in no _t: [(line,
    text)]. A guess: two words, or one capitalized word."""
    source = _read(os.path.join(JS, name))
    done = [(m.start(), m.end() + 400) for m in _JS_CALL_RE.finditer(source)]
    spans = []
    for a, _b in done:
        text, end = literal(source, source.index('(', a) + 1)
        if text is not None:
            spans.append((a, end))
            two, end2 = literal(source, end + 1) if source[end:end + 1] == ',' else (None, 0)
            if two is not None:
                spans.append((a, end2))
    out, row = [], 0
    for line in source.split('\n'):
        start, row = row, row + len(line) + 1
        if re.match(r'\s*(//|\*|/\*)', line) or _NOT_SHOWN_RE.search(line):
            continue
        for m in _ANY_STR_RE.finditer(line):
            at = start + m.start()
            if any(a <= at < b for a, b in spans) or '// ' in line[:m.start()]:
                continue
            text = re.sub(r'\$\{(?:[^{}]|\{[^{}]*\})*\}', '\u2026', m.group(0)[1:-1])
            bare = re.sub(r'<[^>]*>|\u2026|&\w+;', ' ', text).strip()
            if not i18n.is_text(bare) or re.fullmatch(r'[a-z0-9_:#./-]+|[a-z]+[A-Z]\w*', bare) \
                    or bare in _CODE_WORDS or re.fullmatch(r'(?:[a-z0-9]+-[a-z0-9-]+|btn|modal)(?: [a-z0-9-]+)*', bare) \
                    or re.search(r'[{};]\s*$|^[.#\[]|^\s*[\w-]+:\s|=>|\(\)', text):
                continue
            if re.search(r'[A-Za-z]{2,} [A-Za-z]{2,}', bare) or re.match(r'[A-Z][a-z]+', bare):
                out.append((source.count('\n', 0, at) + 1, text))
        if re.match(r'\s*<', line) or re.search(r'>\s*$', line):
            for m in _MARKUP_RE.finditer(line):
                text = re.sub(r'\$\{(?:[^{}]|\{[^{}]*\})*\}', '\u2026', m.group(1) or m.group(2)).strip()
                if i18n.is_text(re.sub('\u2026|&\\w+;', ' ', text)) and not re.search(r'[{};=]|\u2026$', text) \
                        and not any(text in t for _l, t in out[-4:]):
                    out.append((source.count('\n', 0, start) + 1, text))
    return out


def main(argv):
    if '--left' in argv:
        names = argv[argv.index('--left') + 1:]
        if names:
            for name in names:
                rows = left(name)
                print(f'{name}: {len(rows)}')
                for line, text in rows:
                    print(f'  {line}: {text}')
            return 0
        total = 0
        for name in js_files():
            n = len(left(name))
            total += n
            if n:
                print(f'{n:5} {len(js_strings(_read(os.path.join(JS, name)))[0]):5} {name}')
        print(f'{total:5}       in all (left, done)')
        return 0
    if '--check' in argv:
        out = stale()
        listed = json.loads(_read(list_path()))
        for code, about in i18n.languages().items():
            if code != i18n.SOURCE:
                out += problems_in_language(code, i18n.catalog(code), listed, about.get('state'))
        print('\n'.join(out) or 'Up to date.')
        return 1 if out else 0
    found, wrong = collect()
    with open(list_path(), 'w', encoding='utf-8') as fh:
        fh.write(as_text(found))
    print(f'{len(found)} texts in {os.path.relpath(list_path(), ROOT)}')
    if wrong:
        print('Cannot be translated as written:\n  ' + '\n  '.join(wrong))
    return 1 if wrong else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

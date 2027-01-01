"""The app's languages, on the server's side.

THE ENGLISH TEXT IS THE KEY. The code and the templates hold the English
words; static/i18n/<code>.json holds one language: {English: translation}.
What a file lacks is shown in English, so nothing ever shows a key or a
blank. The page's side is static/js/i18n.js (_t, _tn, _tc, _tk), over the
same files.

  languages.json    the languages, each with its state:
                      draft    being translated; not offered anywhere
                      new      offered, marked new: nobody has checked it
                      checked  offered
  strings.json      every text there is to translate and the files it is
                    in, written by scripts/collect_strings.py
  <code>.json       one language

A plural's key is its two English forms, "{n} page || {n} pages", and its
translation an object by plural category ({"one": ..., "other": ...}). A
word that needs two translations is told apart by a context: "Open @@ verb"
(_tc on the page; in a template data-context="verb" on the tag right before
the text, for that text and not for the tag's own title or tooltip).

A PAGE is translated here, in its template's own source, before a show's
names or anything a person typed is in it (translate_template). English
pages are served from the template as it is.

A server message the page shows is translated by the PAGE, since one server
has pages in several languages: say() makes the English sentence, sent as
it always was, with its pattern and its values beside it (i18n.js _tError).
What the server itself writes for one person (a native dialog, a workbook)
takes the page's language, or the one the page names: t(text,
page_language()).
"""
import hashlib
import json
import os
import re
import sys
import threading

from html import escape as _html_escape, unescape as _html_unescape

I18N_DIR = os.path.join(getattr(sys, '_MEIPASS', None) or os.path.dirname(os.path.abspath(__file__)),
                        'static', 'i18n')
SOURCE = 'en'
# The pretend language: every translated text marked and about 40% longer,
# for finding text that was missed and layouts that break. Never offered;
# a page takes it from ?lang=qps alone.
PRETEND = 'qps'
COOKIE = 'lrd_lang'
COOKIE_AGE = 400 * 24 * 3600        # the longest a browser keeps one

STATES = ('draft', 'new', 'checked')

PLURAL_SEP = ' || '
CONTEXT_SEP = ' @@ '
_MEANING_RE = re.compile(re.escape(CONTEXT_SEP) + r'[^{}]*$')

_lock = threading.Lock()
_files = {}


# ── the files ───────────────────────────────────────────────────────────

def _load(name):
    """A JSON file of the i18n folder, read again when it changes. {} when
    it is missing or broken: the text is then English."""
    path = os.path.join(I18N_DIR, name)
    try:
        st = os.stat(path)
    except OSError:
        return {}
    stamp = (path, st.st_mtime_ns, st.st_size)
    with _lock:
        had = _files.get(name)
        if had and had[0] == stamp:
            return had[1]
        try:
            with open(path, encoding='utf-8') as fh:
                data = json.load(fh)
        except (OSError, ValueError):
            data = {}
        _files[name] = (stamp, data if isinstance(data, dict) else {})
        return _files[name][1]


def languages():
    """{code: {'name': its own name, 'state': draft | new | checked}},
    English first, in the menu's order."""
    return {c: v for c, v in _load('languages.json').items() if isinstance(v, dict)}


def offered():
    """The languages a person can pick: [{code, name, new}]."""
    return [{'code': c, 'name': v.get('name') or c, 'new': v.get('state') == 'new'}
            for c, v in languages().items() if v.get('state') in ('new', 'checked')]


def known(code):
    """CODE when it is a language of the app (a draft and the pretend one
    too), else None."""
    return code if isinstance(code, str) and (code == PRETEND or code in languages()) else None


def catalog(code):
    """One language's texts; {} for English and the pretend one."""
    return {} if code in (SOURCE, PRETEND) or not known(code) else _load(f'{code}.json')


def catalog_version(code):
    """A short stamp of a language's texts, for an address a browser may
    keep: another file, another address."""
    data = _load('strings.json') if code == PRETEND else catalog(code)
    return hashlib.sha1(json.dumps(data, sort_keys=True).encode('utf-8')).hexdigest()[:12]


# ── which language ──────────────────────────────────────────────────────

def match(tag, codes):
    """The language of CODES a browser's or a system's tag means: 'de-AT'
    is de, 'pt' and 'pt-PT' are pt-BR, 'zh-Hans-SG' is zh-CN. Traditional
    Chinese is not Simplified: 'zh-TW' matches nothing."""
    tag = str(tag or '').strip().replace('_', '-').lower()
    if not tag:
        return None
    for c in codes:
        if c.lower() == tag:
            return c
    base = tag.split('-')[0]
    if base == 'zh' and re.search(r'-(hant|tw|hk|mo)\b', tag):
        return None
    for c in codes:
        if c.lower().split('-')[0] == base:
            return c
    return None


def request_language(request):
    """The page's language: the one the app's page says it is in, or ?lang=
    (tests, and a look at a draft), then the pick kept in this browser's
    cookie, then the computer's own languages in the order the browser
    lists them, then English."""
    asked = known(request.headers.get('X-LRD-Lang') or request.args.get('lang') or '')
    if asked:
        return asked
    kept = known(request.cookies.get(COOKIE) or '')
    if kept and kept != PRETEND:
        return kept
    codes = [x['code'] for x in offered()]
    for tag, _q in request.accept_languages:
        hit = match(tag, codes)
        if hit:
            return hit
    return SOURCE


def page_language():
    """The language of the page this request came from, for what the server
    writes for that person; English outside a request."""
    from flask import has_request_context, request
    return request_language(request) if has_request_context() else SOURCE


# ── text ────────────────────────────────────────────────────────────────

# {name}, {key:preferences}, {len:50:15}: what code fills in; {Show Logs}:
# a name of the app's own, said as the app says it (i18n.js names); <b>, <1>: the
# tags a sentence holds. A translation carries every one of them.
MARK_RE = re.compile(r'\{[^{}]+\}|</?(?:\d+|b|strong|i|em|kbd|code|br|sub|sup|small|span|a|u)\s*/?>')
FILL_RE = re.compile(r'\{([A-Za-z_]\w*)\}')

_ACCENTS = str.maketrans('aeiouAEOUnc', 'áéíöüÅÉØÜñç')


def pretend(text):
    """TEXT as the pretend language has it: «Éxpört PNG ~~~~». i18n.js
    pretend is the same."""
    out, pos = [], 0
    for m in MARK_RE.finditer(text):
        out.append(text[pos:m.start()].translate(_ACCENTS))
        out.append(m.group(0))
        pos = m.end()
    out.append(text[pos:].translate(_ACCENTS))
    bare = MARK_RE.sub('', text)
    pad = max(1, -(-len(bare) * 2 // 5))
    tail = ' '.join('~' * min(6, pad - i) for i in range(0, pad, 6))
    return '«' + ''.join(out) + ' ' + tail + '»'


def listed(names):
    """Names in a row, "A, B and C", as English has it; a page makes its own (_tList)."""
    names = [str(n) for n in names]
    return ''.join(names) if len(names) < 2 else f'{", ".join(names[:-1])} and {names[-1]}'


def fill(text, params):
    """{name} replaced by its value, a list as "A, B and C"; a name with no
    value stays."""
    if not params:
        return text

    def one(m):
        if m.group(1) not in params:
            return m.group(0)
        v = params[m.group(1)]
        return listed(v) if isinstance(v, (list, tuple)) else str(v)
    return FILL_RE.sub(one, text)


def text_of(key):
    """A key without the meaning at its end: 'Open @@ verb' is 'Open'. The
    meaning of a name inside a sentence, '{New @@ a language}', stays."""
    return _MEANING_RE.sub('', key)


def lookup(key, lang, english=None):
    """KEY in LANG, or ENGLISH (the key) where the language lacks it."""
    english = key if english is None else english
    if lang == PRETEND:
        return pretend(english)
    hit = catalog(lang).get(key) if lang != SOURCE else None
    return hit if isinstance(hit, str) and hit else english


def t(text, lang=SOURCE, **params):
    """TEXT in LANG, its {name}s filled."""
    return fill(lookup(text, lang), params)


def plural_category(lang, n):
    """The plural category of a whole number N in LANG, for the app's
    languages (CLDR; Intl.PluralRules on the page)."""
    n = abs(n)
    base = lang.split('-')[0]
    if base in ('ja', 'zh', 'ko'):
        return 'other'
    if base in ('fr', 'pt') and n < 2:
        return 'one'
    if base in ('es', 'fr', 'pt', 'it') and n and n % 1000000 == 0:
        return 'many'
    return 'one' if n == 1 else 'other'


def tn(one, other, n, lang=SOURCE, **params):
    """The plural: ONE for one, OTHER for the rest, in LANG by its own
    rules. {n} is N unless a value is given for it."""
    values = {'n': n, **params}
    if lang == PRETEND:
        return fill(pretend(one if n == 1 else other), values)
    hit = catalog(lang).get(one + PLURAL_SEP + other) if lang != SOURCE else None
    if isinstance(hit, dict):
        text = hit.get(plural_category(lang, n)) or hit.get('other')
        if text and isinstance(text, str):
            return fill(text, values)
    return fill(one if n == 1 else other, values)


class Said(str):
    """An English sentence that also knows how it was made, so a page can
    say it in its own language: say() makes one. A str in every other way;
    joined to another text it is that plain text."""
    text = ''
    other = None
    values = {}
    chain = None

    def parts(self):
        out = {'text': self.text}
        if self.chain is not None:
            out['chain'] = [_part(v) for v in self.chain]
        if self.other is not None:
            out['other'] = self.other
        if self.values:
            out['values'] = {k: _part(v) for k, v in self.values.items()}
        return out


def _part(value):
    if isinstance(value, (list, tuple)):
        return [_part(v) for v in value]
    return value.parts() if isinstance(value, Said) else value


def _said(english, text, other, values):
    out = Said(english)
    out.text, out.other, out.values = text, other, values
    return out


def say(text, **values):
    """A sentence for the page to show: jsonify({'error': say('{name} is
    locked.', name=...)}) sends the English under 'error', as ever, with
    its pattern and values beside it for i18n.js _tError. It can be passed
    around, returned and kept in a constant like any text. A value may be
    a say() itself, or a list of names or of say()s."""
    return _said(fill(text, values), text, None, values)


def sayn(one, other, n, **values):
    """say() for a plural."""
    values = {'n': n, **values}
    return _said(fill(one if n == 1 else other, values), one, other, values)


def chain(*texts):
    """Whole texts one after another, as they are: chain(first, ' ', second).
    What is not a say() reads the same in every language (a space, a name)."""
    out = Said(''.join(str(t) for t in texts))
    out.chain = texts
    return out


def told(said, lang):
    """A say() in LANG, for what the server or the launcher shows by
    itself; any other text as it is."""
    if isinstance(said, (list, tuple)):
        return [told(v, lang) for v in said]
    if not isinstance(said, Said):
        return said
    if said.chain is not None:
        return ''.join(str(told(v, lang)) for v in said.chain)
    values = {k: told(v, lang) for k, v in said.values.items()}
    if said.other is None:
        # (the pretend language marks no text that is values alone)
        return fill(said.text if lang == PRETEND and not is_text(said.text) else lookup(said.text, lang), values)
    n = values.pop('n')
    return tn(said.text, said.other, n, lang, **values)


# The launcher's own windows and menus follow the language last picked on
# this computer: it sets this (launcher_settings.follow_language), and a
# pick made on this computer calls it (routes_language).
on_pick_here = None


def picked_here(code):
    if on_pick_here is not None:
        on_pick_here(code)


def put(pattern, **values):
    """Values side by side in a say(), "{n} {color}": no words of its own, so
    nothing of it is in the list."""
    return say(pattern, **values)


def say_all(sentences):
    """Sentences one after another, each a say() of its own."""
    out = []
    for sentence in sentences:
        out += [' ', sentence] if out else [sentence]
    return chain(*out)


def with_parts(obj):
    """OBJ with the parts of every say() in it beside the say(), however deep:
    {'error': ...} gains 'error_said', and a list of texts under a key gains
    a list of theirs, None for a text that is no say(). What holds none
    comes back as it is."""
    if isinstance(obj, dict):
        out = None
        for k, v in obj.items():
            made = None
            if isinstance(v, Said):
                made = v.parts()
            elif isinstance(v, (dict, list, tuple)):
                inside = with_parts(v)
                if inside is not v:
                    out = dict(obj) if out is None else out
                    out[k] = inside
                if not isinstance(v, dict) and any(isinstance(x, Said) for x in v):
                    made = [x.parts() if isinstance(x, Said) else None for x in v]
            if made is not None and f'{k}_said' not in obj:
                out = dict(obj) if out is None else out
                out[f'{k}_said'] = made
        return obj if out is None else out
    if isinstance(obj, (list, tuple)):
        inside = [with_parts(v) if isinstance(v, (dict, list, tuple)) else v for v in obj]
        return inside if any(a is not b for a, b in zip(inside, obj)) else obj
    return obj


def json_provider(app):
    """The app's JSON. A page in another language gets every say() of an
    answer with its parts beside it (with_parts): {'error': ...,
    'error_said': {...}}; to an English page an answer is what it was."""
    from flask.json.provider import DefaultJSONProvider

    class Provider(DefaultJSONProvider):
        def dumps(self, obj, **kwargs):
            if isinstance(obj, (dict, list, tuple)) and page_language() != SOURCE:
                obj = with_parts(obj)
            return super().dumps(obj, **kwargs)

    return Provider(app)


# ── a template's text ───────────────────────────────────────────────────

# Attributes a person reads. data-tr-<name>: a text the page's own scripts
# need, kept in the template so it is translated with the rest.
TEXT_ATTRS = {'title', 'placeholder', 'aria-label', 'alt', 'data-tooltip', 'data-label',
              'data-control-tip', 'data-cable-unit-tip', 'data-cable-unit-aria', 'data-cable-unit-title'}
# Inside a sentence these are part of it ("Pick a preset <em>or</em> a
# panel"); a span too, where the sentence goes on after it.
JOIN_TAGS = {'b', 'strong', 'i', 'em', 'kbd', 'code', 'sub', 'sup', 'a', 'br', 'span'}
VOID_TAGS = {'br', 'img', 'input', 'hr', 'meta', 'link', 'wbr', 'col', 'source', 'area', 'base', 'embed'}

_TOKEN_RE = re.compile(
    r'(?P<comment><!--.*?-->|\{#.*?#\})'
    r'|(?P<code><(?P<raw>script|style)\b(?:[^<>"\']|"[^"]*"|\'[^\']*\')*>.*?</(?P=raw)\s*>)'
    r'|(?P<jinja>\{%.*?%\}|\{\{.*?\}\})'
    r'|(?P<doctype><![^>]*>)'
    r'|(?P<tag></?[A-Za-z][\w-]*(?:[^<>"\']|"[^"]*"|\'[^\']*\')*>)', re.S)
_ATTR_RE = re.compile(r'(?P<name>[A-Za-z_:][\w:.-]*)\s*=\s*(?:"(?P<dq>[^"]*)"|\'(?P<sq>[^\']*)\')', re.S)
_LETTER_RE = re.compile(r'[^\W\d_]')
_CONTEXT_RE = re.compile(r'\sdata-context="([^"]+)"')

# Never translated: the product, file formats, units, connectors and key
# names. (The keys' names go through i18n.js _tKeys, where they are shown.)
KEEP = {'LED Raster Designer', 'mm', 'cm', 'ft', 'in', 'lb', 'kg', 'px', 'kW', 'Hz', 'fps', 'ms', 'dpi',
        'IP', 'ID', 'QR', 'USB', 'DMX', 'IDM', 'PNG', 'PSD', 'SVG', 'PDF', 'OBJ', 'XML', 'JPEG',
        'TRUE1', 'True1', 'powerCON', 'Socapex', 'opticalCON', 'DUO', 'QUAD', 'TAC', 'MTP', 'MPO', 'BiDi',
        'Ctrl', 'Cmd', 'Alt', 'Option', 'Shift', 'Tab', 'Esc', 'Del', 'Enter', 'Backspace'}
# A letter alone, or letters that only name a number: X, 120V, 2fer, S1, v1
_SIGN_RE = re.compile(r'\d*[^\W\d_]\d*|\d+[^\W\d_]{1,3}|[^\W\d_]{1,2}\d+')


def is_text(text):
    """Is there anything here to translate?"""
    bare = MARK_RE.sub(' ', text).strip()
    if bare in KEEP:
        return False
    words = [w for w in re.split(r'[^\w]+', bare) if _LETTER_RE.search(w)]
    return any(w not in KEEP and not _SIGN_RE.fullmatch(w) for w in words)


def _tag_name(tag):
    return re.match(r'</?([A-Za-z][\w-]*)', tag).group(1).lower()


def _squash(text):
    return re.sub(r'\s+', ' ', text)


def _walk(source, tr):
    """SOURCE with every text a person reads passed through TR(key) ->
    translation. All else is copied as it is, so a TR that changes nothing
    gives the source back byte for byte. Jinja is never touched."""
    out = []
    run = []            # [(kind, text)]: text and joinable tags in a row
    skip = 0            # inside translate="no": how many elements deep
    stack = []          # the open tags inside it
    context = ''        # the last tag's data-context, for the text right after it

    def put(raw):
        """A stretch of text, its outer blanks kept."""
        nonlocal context
        body = raw.strip()
        key = _squash(_html_unescape(body))
        if skip or not is_text(key):
            return raw
        key, context = key + context, ''
        new = tr(key)
        if new == key:
            return raw
        at = raw.index(body)
        return raw[:at] + _html_escape(new, quote=False) + raw[at + len(body):]

    def put_sentence(parts):
        """Text with tags inside it, as one: its tags numbered, <1>..</1>."""
        key, tags, open_ = [], {}, []
        for kind, raw in parts:
            if kind == 'text':
                key.append(_html_unescape(raw))
                continue
            name = _tag_name(raw)
            if name in VOID_TAGS:
                tags[f'<{len(tags) + 1}/>'] = raw
                key.append(f'<{len(tags)}/>')
            elif raw.startswith('</'):
                n = open_.pop() if open_ else 0
                tags[f'</{n}>'] = raw
                key.append(f'</{n}>')
            else:
                n = 1 + sum(1 for k in tags if not k.startswith('</'))
                open_.append(n)
                tags[f'<{n}>'] = raw
                key.append(f'<{n}>')
        whole = ''.join(key)
        body = _squash(whole.strip())
        raw_all = ''.join(raw for _k, raw in parts)
        # (keys alone, "Ctrl+Z", are the page's: i18n.js _tKeys)
        new = tr(body) if is_text(body) else body
        if new == body:
            return raw_all
        lead = whole[:len(whole) - len(whole.lstrip())]
        tail = whole[len(whole.rstrip()):]
        bits = re.split(r'(</?\d+/?>)', new)
        return lead + ''.join(tags.get(b, _html_escape(b, quote=False)) for b in bits) + tail

    def flush():
        i = 0
        while i < len(run):
            j = _sentence_end(run, i)
            if j > i + 1 and not skip:
                out.append(put_sentence(run[i:j]))
                i = j
            else:
                kind, raw = run[i]
                out.append(put(raw) if kind == 'text' else raw)
                i += 1
        run.clear()

    def attrs(tag):
        if skip or tag.startswith('</'):
            return tag

        def one(m):
            name = m.group('name').lower()
            raw = m.group('dq') if m.group('dq') is not None else m.group('sq')
            if not (name in TEXT_ATTRS or name.startswith('data-tr-')) or '{{' in raw or '{%' in raw:
                return m.group(0)
            key = _squash(_html_unescape(raw)).strip()
            if not is_text(key):
                return m.group(0)
            new = tr(key)
            return m.group(0) if new == key else f'{m.group("name")}="{_html_escape(new, quote=True)}"'
        return _ATTR_RE.sub(one, tag)

    pos = 0
    for m in _TOKEN_RE.finditer(source):
        if m.start() > pos:
            run.append(('text', source[pos:m.start()]))
        pos = m.end()
        raw = m.group(0)
        if m.group('tag') is None:
            # (a script's own attributes can hold its texts, data-tr-*)
            flush()
            if m.group('code') is not None:
                end = re.match(r'<\w+(?:[^<>"\']|"[^"]*"|\'[^\']*\')*>', raw).end()
                raw = attrs(raw[:end]) + raw[end:]
            out.append(raw)
            continue
        name = _tag_name(raw)
        if name == 'title' and not raw.startswith('</'):
            # (the window's title is the product and its version)
            flush()
        if skip:
            flush()
            if raw.startswith('</'):
                if stack and stack[-1] == name:
                    stack.pop()
                    skip = len(stack)
            elif name not in VOID_TAGS and not raw.endswith('/>'):
                stack.append(name)
                skip = len(stack)
            out.append(raw)
            continue
        if name not in VOID_TAGS and not raw.startswith('</') \
                and (name == 'title' or re.search(r'\stranslate\s*=\s*"no"', raw)):
            flush()
            out.append(raw)
            stack.append(name)
            skip = 1
            continue
        raw = attrs(raw)
        if name in JOIN_TAGS and not context_of(raw):
            run.append(('tag', raw))
        else:
            flush()
            out.append(raw)
            context = context_of(raw)
    if pos < len(source):
        run.append(('text', source[pos:]))
    flush()
    return ''.join(out)


def context_of(tag):
    """A tag's data-context as the end of a key: ' @@ verb', or ''."""
    m = _CONTEXT_RE.search(tag)
    return CONTEXT_SEP + m.group(1) if m else ''


def _sentence_end(run, i):
    """Where the sentence starting at run[i] ends: text, then whole tagged
    pieces with more text after them. i + 1 where it is one plain text."""
    def words(k):
        return k < len(run) and run[k][0] == 'text' and _LETTER_RE.search(_html_unescape(run[k][1]))
    if not words(i):
        return i + 1
    end = i + 1
    while end < len(run) and run[end][0] == 'tag':
        name, k = _tag_name(run[end][1]), end + 1
        if run[end][1].startswith('</'):
            break
        if name not in VOID_TAGS:
            depth = 1
            while k < len(run) and depth:
                if run[k][0] == 'tag' and _tag_name(run[k][1]) not in VOID_TAGS:
                    depth += -1 if run[k][1].startswith('</') else 1
                k += 1
            if depth:
                break
        if not words(k):
            # nothing follows: a span is its own field (a figure beside its
            # name), the other tags are still the sentence's last words
            if name in ('span', 'br'):
                break
            end = k + (1 if k < len(run) and run[k][0] == 'text' else 0)
            break
        end = k + 1
    return end


def template_strings(source):
    """Every text of a template, each once, in order."""
    seen = {}
    _walk(source, lambda key: seen.setdefault(key, key))
    return list(seen)


def translate_template(source, lang):
    """A template's source with its texts in LANG and the page's lang
    attribute set. English: the source as it is."""
    if lang == SOURCE:
        return source
    out = _walk(source, lambda key: lookup(key, lang, text_of(key)))
    return re.sub(r'(<html\b[^>]*\blang=")en(")', r'\g<1>' + lang + r'\g<2>', out, count=1)


# ── serving a page ──────────────────────────────────────────────────────

_envs = {}


def _env(app, lang):
    """The app's Jinja environment over templates translated to LANG,
    built again when the language's file changes."""
    from jinja2 import BaseLoader

    class Translated(BaseLoader):
        def get_source(self, environment, template):
            source, path, fresh = app.jinja_env.loader.get_source(app.jinja_env, template)
            return translate_template(source, lang), path, fresh

    stamp = catalog_version(lang)
    with _lock:
        had = _envs.get(lang)
    if had and had[0] == stamp:
        return had[1]
    env = app.jinja_env.overlay(loader=Translated())
    with _lock:
        _envs[lang] = (stamp, env)
    return env


def page_settings(lang):
    """What i18n.js needs to know: the page's language and the ones the
    Help menu and the binder offer."""
    return {'lang': lang, 'offered': offered()}


def catalog_url(lang):
    return '' if lang == SOURCE else f'/api/language/{lang}.js?v={catalog_version(lang)}'


def render_page(template, **context):
    """A page in its reader's language, as a response. Every page of the
    app is served through here."""
    from flask import current_app, make_response, render_template, request
    lang = request_language(request)
    context.update(language=page_settings(lang), language_file=catalog_url(lang))
    if lang == SOURCE:
        html = render_template(template, **context)
    else:
        app = current_app._get_current_object()
        app.update_template_context(context)
        html = _env(app, lang).get_template(template).render(context)
    response = make_response(html)
    response.headers['Content-Language'] = 'en' if lang == PRETEND else lang
    kept = request.cookies.get(COOKIE)
    if kept and known(kept) and kept != PRETEND:
        remember(response, kept)        # (its time starts again)
    return response


def remember(response, code):
    """The pick kept in this browser: a cookie, since the server needs it
    before the page is built, and one the server sets, since Safari drops
    a script's own after a week."""
    response.set_cookie(COOKIE, code, max_age=COOKIE_AGE, path='/', samesite='Lax')

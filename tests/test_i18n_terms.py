"""The translators' word list (src/static/i18n/terms.json) keeps its shape.

One fixed list says how each term reads in every language, so the app, the
paperwork and the guides never use two words for one thing. The app itself
does not read it. What is checked: every term has all eight languages, no
term is listed twice, no em or en dash anywhere, the English is American,
the notes name only languages and sources that exist, and the file is in its
one stable order and layout, so a correction is a one-line change.
No browser: this reads the file.
"""

import json
import os
import re
import unicodedata

from test_american_spelling import BRITISH

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..',
                    'src', 'static', 'i18n', 'terms.json')
LANGUAGES = ['es', 'fr', 'de', 'pt-BR', 'it', 'ja', 'zh-CN', 'ko']
TERM_KEYS = ['term', 'group', 'meaning', 'translations', 'keep_english', 'unsure', 'seen_in', 'note']
STYLE_KEYS = ['address', 'capitals', 'numbers', 'abbreviations', 'length', 'watch']
# figure, en and em dash, horizontal bar, minus sign, two- and three-em
# dash, and their small and full width forms. The Japanese long mark is a
# letter and stays.
DASHES = re.compile('[\u2012-\u2015\u2212\u2e3a\u2e3b\ufe31\ufe32\ufe58]')

with open(PATH, encoding='utf-8') as f:
    TEXT = f.read()
DATA = json.loads(TEXT)
TERMS = DATA['terms']


def _plain(text):
    """Text as compared: no accents, spaces, hyphens or (sense) in brackets."""
    text = unicodedata.normalize('NFKD', re.sub(r'\(.*?\)', '', text))
    return re.sub(r'[\s-]', '', text).casefold()


def test_the_languages_are_the_eight():
    assert [lang['code'] for lang in DATA['languages']] == LANGUAGES
    assert all(lang['name'] and lang['native'] for lang in DATA['languages'])


def test_every_term_has_every_language():
    assert 150 <= len(TERMS) <= 250
    for t in TERMS:
        assert list(t) == TERM_KEYS, t['term']
        assert t['term'].strip() and t['meaning'].endswith('.'), t['term']
        assert list(t['translations']) == LANGUAGES, t['term']
        for lang, word in t['translations'].items():
            assert word and word == word.strip(), (t['term'], lang)


def test_no_term_is_listed_twice():
    names = [t['term'].casefold() for t in TERMS]
    assert sorted(names) == sorted(set(names))


def test_terms_stand_in_group_then_alphabetical_order():
    order = {g: i for i, g in enumerate(DATA['groups'])}
    assert len(order) == len(DATA['groups'])
    assert {t['group'] for t in TERMS} == set(order)
    keys = [(order[t['group']], t['term'].casefold()) for t in TERMS]
    assert keys == sorted(keys)


def test_notes_name_real_languages_and_sources():
    used = set()
    for t in TERMS:
        for key in ('keep_english', 'unsure', 'seen_in'):
            langs = list(t[key])
            assert langs == [lang for lang in LANGUAGES if lang in langs], (t['term'], key)
        both = set(t['unsure']) & set(t['seen_in'])
        assert not both, f"{t['term']}: {both} cannot be both unsure and seen"
        used |= set(t['seen_in'].values())
        for lang in t['keep_english']:
            word = t['translations'][lang]
            assert _plain(word) == _plain(t['term']), f"{t['term']}: {lang} says {word}, not the English word"
    assert used == set(DATA['sources'])
    assert all('https://' in s for s in DATA['sources'].values())


def test_every_language_has_its_style_notes():
    assert list(DATA['style']) == LANGUAGES
    for lang, style in DATA['style'].items():
        assert list(style) == STYLE_KEYS, lang
        assert all(style.values()), lang
    # the same short forms in every language, or a table column has no word
    assert len({tuple(style['abbreviations']) for style in DATA['style'].values()}) == 1


def test_never_translated_list():
    kinds = [n['kind'] for n in DATA['never_translate']]
    assert kinds and len(kinds) == len(set(kinds))
    for n in DATA['never_translate']:
        assert n['rule'] and n['examples'], n['kind']
        assert len(n['examples']) == len(set(n['examples'])), n['kind']


def test_no_long_dashes():
    bad = [line.strip() for line in TEXT.splitlines() if DASHES.search(line)]
    assert not bad, bad


def test_the_english_is_american():
    said = [DATA['about']] + [s for t in TERMS for s in (t['term'], t['meaning'], t['note'])]
    said += [n[k] for n in DATA['never_translate'] for k in ('kind', 'rule')]
    said += [style[k] for style in DATA['style'].values() for k in STYLE_KEYS if k != 'abbreviations']
    bad = [(m.group(0), s) for s in said for m in BRITISH.finditer(s)]
    assert not bad, bad


def test_the_file_keeps_its_layout():
    assert TEXT == json.dumps(DATA, ensure_ascii=False, indent=2) + '\n'

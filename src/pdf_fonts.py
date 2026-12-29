"""The fonts a PDF's text is set in.

Helvetica, built into every PDF reader, sets the letters it has, as it always
did. What it lacks is set in a font the app ships (static/fonts, SIL Open Font
License), character by character, so a line can mix them:

  Arimo          Latin letters Helvetica lacks (Polish, Czech, Turkish), Greek
                 and Cyrillic; as wide as Helvetica, letter for letter
  Noto Sans JP   Japanese
  Noto Sans SC   Simplified Chinese
  Noto Sans KR   Korean

Japanese and Chinese share characters that are drawn differently, so the
paper's language comes first (order()). A PDF carries only the characters it
uses. A font file is read the first time a text needs it: English paper reads
none. One that is missing or is not the file the app shipped is logged once
and passed over: the next font that has the letter sets it, else a font of the
computer's own, else it prints as "?".

The page measures and draws with the same files (static/js/paper-fonts.js).
"""
import functools
import hashlib
import io
import os
import re
import sys
import threading
import unicodedata

FONT_DIR = os.path.join(getattr(sys, '_MEIPASS', None) or os.path.dirname(os.path.abspath(__file__)),
                        'static', 'fonts')

LATIN = 'latin'
# {face: (regular, bold)}, the faces of a language by its code
FACES = {
    LATIN: ('Arimo-Regular.ttf', 'Arimo-Bold.ttf'),
    'ja': ('NotoSansJP-Regular.ttf', 'NotoSansJP-Bold.ttf'),
    'zh-CN': ('NotoSansSC-Regular.ttf', 'NotoSansSC-Bold.ttf'),
    'ko': ('NotoSansKR-Regular.ttf', 'NotoSansKR-Bold.ttf'),
}
ASIAN = ('ja', 'zh-CN', 'ko')
# The files as Google Fonts serves them (static instances, from
# fonts.gstatic.com): a file that differs is broken and is not used.
SHA256 = {
    'Arimo-Regular.ttf': '88cc899855d30f9c779b73c3319d0e077b098f927187aafce11ca029add707a6',
    'Arimo-Bold.ttf': 'ec96ac9fdd94766f66f6140c1375bf011577558f88d43f76b3b59307d2a6bca3',
    'NotoSansJP-Regular.ttf': '6255ea4692e97ef27330304fb96fd650f9111f868cd585fcf2802d42823930e5',
    'NotoSansJP-Bold.ttf': '7c03e14d8a03e8f5181dbd130712d51e4ae01ac648cbd59442ae8b16c0951835',
    'NotoSansSC-Regular.ttf': 'd45f67f0a7c0ca3f256950777ce6a61cc7ce5f9696d02900cbbaac25f8aa7d16',
    'NotoSansSC-Bold.ttf': '9a38ae0ab28cd5a256f9ea8e00dedc688aac17f7915fcb000572990afa956b96',
    'NotoSansKR-Regular.ttf': 'b4a747e78805bc25b610dcfc3003cb5fb2e2ec034763774b24216ed15889eef4',
    'NotoSansKR-Bold.ttf': 'c76f806dc46b8e7981410cb083801f7f124b7f8bc0d181cdae80e78f16d0e9cc',
}

# The computer's own fonts, for a letter none of ours has.
SYSTEM_FONTS = [
    ('C:/Windows/Fonts/arial.ttf', 'C:/Windows/Fonts/arialbd.ttf'),
    ('/System/Library/Fonts/Supplemental/Arial.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf'),
    ('/Library/Fonts/Arial.ttf', '/Library/Fonts/Arial Bold.ttf'),
    ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'),
    ('/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
     '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'),
]

_lock = threading.Lock()
_loaded = {}            # a font file's path: its name in the PDF, None when it cannot be used


# ---- the files ----------------------------------------------------------------

def _log(name, why):
    print(f'[pdf_fonts] {name} cannot be used: {why}')
    try:
        from app import log_event
        log_event('pdf_font_failed', {'file': name, 'error': str(why)}, level='warn')
    except Exception:       # the log never stops an export
        pass


def _load(path, sha=None):
    """The font at PATH ready for a PDF: its name there, or None."""
    with _lock:
        if path in _loaded:
            return _loaded[path]
        _loaded[path] = None
        file = os.path.basename(path)
        try:
            from reportlab.pdfbase import pdfmetrics
            from reportlab.pdfbase.ttfonts import TTFont
            with open(path, 'rb') as fh:
                data = fh.read()
            if sha and hashlib.sha256(data).hexdigest() != sha:
                raise ValueError('the file is damaged')
            name = f"LRD-{os.path.splitext(file)[0].replace(' ', '')}"
            pdfmetrics.registerFont(TTFont(name, io.BytesIO(data)))
            _loaded[path] = name
        except Exception as e:
            _log(file, e)
        return _loaded[path]


def face_name(face, bold):
    """One of our faces as a PDF font name, read now if it was not; None
    when its file cannot be used."""
    file = FACES[face][1 if bold else 0]
    return _load(os.path.join(FONT_DIR, file), SHA256[file])


def _system_names(bold):
    for pair in SYSTEM_FONTS:
        path = pair[1 if bold else 0]
        name = _load(path) if path in _loaded or os.path.exists(path) else None
        if name:
            yield name


def _has(name, ch):
    from reportlab.pdfbase import pdfmetrics
    return ord(ch) in pdfmetrics.getFont(name).face.charToGlyph


# ---- which face -----------------------------------------------------------------

_KANA = re.compile('[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]')
_HANGUL = re.compile('[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff]')
_ASIAN = re.compile('[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f'
                    '\uff01-\uffef\U00020000-\U0003ffff]')
_OWN = {'ja': _KANA, 'ko': _HANGUL}


def _japanese(ch):
    """Whether Japanese text uses this character (paper-fonts.js, the same)."""
    try:
        ch.encode('cp932')
        return True
    except UnicodeEncodeError:
        return False


def order(lang=None, page=None, texts=()):
    """The Asian faces for a paper, the first the one that sets what several
    have: the paper's language, then the app's, then what the show's own
    names are written in - kana is Japanese, hangul Korean, and characters
    alone are Japanese unless one of them is not used there."""
    first = [c for c in (lang, page) if c in ASIAN]
    if not first:
        odd = ''.join(t for t in texts if isinstance(t, str) and not t.isascii() and _ASIAN.search(t))
        if _KANA.search(odd):
            first = ['ja']
        elif _HANGUL.search(odd):
            first = ['ko']
        elif not all(_japanese(c) for c in set(_ASIAN.findall(odd))):
            first = ['zh-CN']
    return tuple(dict.fromkeys([*first, *ASIAN]))


def helvetica_has(ch):
    try:
        ch.encode('cp1252')
        return ord(ch) >= 32
    except UnicodeEncodeError:
        return False


@functools.lru_cache(maxsize=1024)
def _symbol(ch):
    """A sign reportlab sets itself, in the two built-in sign fonts."""
    from reportlab.pdfbase.rl_codecs import RL_Codecs
    RL_Codecs.register()
    for codec in ('symbol', 'zapfdingbats'):
        try:
            ch.encode(codec)
            return True
        except UnicodeEncodeError:
            pass
    return False


# (a word in Greek, not a sign: the sign fonts have one weight, and no accents)
_GREEK_WORD = re.compile('[\u0370-\u03ff\u1f00-\u1fff]{2}')


def built_in(text):
    """Whether the fonts every PDF reader has set the whole text: Helvetica,
    and the sign fonts for a sign among its letters (an arrow, an ohm)."""
    return text.isascii() or (all(helvetica_has(c) or _symbol(c) for c in text) and not _GREEK_WORD.search(text))


def runs(text, bold=False, faces=ASIAN, signs=True):
    """TEXT in pieces that one font sets: [(font name, piece)]. `faces` is
    order()'s; without `signs` an arrow is set in Arimo beside the letters,
    never in the sign fonts."""
    plain = 'Helvetica-Bold' if bold else 'Helvetica'
    if text.isascii() or (signs and built_in(text)) or all(helvetica_has(c) for c in text):
        return [(plain, text)]
    return list(_mixed(text, bold, tuple(faces)))


@functools.lru_cache(maxsize=4096)
def _mixed(text, bold, faces):
    plain = 'Helvetica-Bold' if bold else 'Helvetica'
    out = []

    def add(name, piece):
        if out and out[-1][0] == name:
            out[-1] = (name, out[-1][1] + piece)
        elif piece:
            out.append((name, piece))
    # (a letter typed as itself and its mark is one character; what has no
    # shape of its own - a joiner, an emoji's color mark - is left out)
    text = ''.join(c for c in unicodedata.normalize('NFC', text)
                   if unicodedata.category(c) not in ('Cc', 'Cf') and not '\ufe00' <= c <= '\ufe0f')
    at = 0
    while at < len(text):
        end = at
        while end < len(text) and _ASIAN.match(text[end]):
            end += 1
        if end > at:
            for name, piece in _asian_runs(text[at:end], bold, faces):
                add(name, piece)
            at = end
            continue
        ch = text[at]
        at += 1
        name = plain if helvetica_has(ch) else _odd(ch, bold, faces)
        add(name or plain, ch if name else '?')
    return tuple(out)


def _odd(ch, bold, faces):
    """The font of one character that is not Helvetica's."""
    # (letters written right to left are joined and turned round by a text
    # engine, which a PDF line drawn letter by letter does not have)
    if unicodedata.bidirectional(ch) in ('R', 'AL', 'AN'):
        return None
    for face in ((*faces, LATIN) if _ASIAN.match(ch) else (LATIN, *faces)):
        name = face_name(face, bold)
        if name and _has(name, ch):
            return name
    return next((n for n in _system_names(bold) if _has(n, ch)), None)


def _asian_runs(text, bold, faces):
    """A stretch of Japanese, Chinese or Korean. The paper's own face sets it,
    and another only what that lacks - but a name in characters alone that
    another face has whole is set in that one, not in two by turns."""
    first = face_name(faces[0], bold)
    own = _OWN.get(faces[0])
    if not (first and all(_has(first, c) for c in text)) and not (own and own.search(text)):
        for face in faces[1:]:
            name = face_name(face, bold)
            if name and all(_has(name, c) for c in text):
                return [(name, text)]
    plain = 'Helvetica-Bold' if bold else 'Helvetica'
    out = []
    for ch in text:
        name = _odd(ch, bold, faces)
        out.append((name or plain, ch if name else '?'))
    return out


# ---- measuring and drawing ------------------------------------------------------

def width(text, size, bold=False, faces=ASIAN, signs=True):
    from reportlab.pdfbase import pdfmetrics
    return sum(pdfmetrics.stringWidth(piece, name, size) for name, piece in runs(text, bold, faces, signs))


def draw(c, text, x, y, size, bold=False, faces=ASIAN, signs=True):
    """One line on the reportlab canvas C, its baseline's start at (x, y)."""
    from reportlab.pdfbase import pdfmetrics
    for name, piece in runs(text, bold, faces, signs):
        c.setFont(name, size)
        c.drawString(x, y, piece)
        x += pdfmetrics.stringWidth(piece, name, size)

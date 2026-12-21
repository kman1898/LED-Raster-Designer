"""Pixel-art front views for the Fiber Plan tab.

Run:  python3 tools/fiber_plan_sprites.py
Writes one crisp SVG per drawing to src/static/img/fiber-plan/ and a manifest.json that maps
every device id in src/static/data/processor_catalog.json to its drawing.

Scale: 72 px wide for a full rack width, 8 px per rack unit, 36 px wide for a small box.
The app shows them at 3x with image-rendering: pixelated.

One drawing per family, with the common models hand tuned (marked handTuned in the manifest).
Run with --check to fail if any catalog device has no drawing.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src', 'static', 'img', 'fiber-plan')
CATALOG = os.path.join(ROOT, 'src', 'static', 'data', 'processor_catalog.json')


class S:
    def __init__(s, w, h):
        s.w, s.h, s.px = w, h, {}

    def r(s, x, y, w, h, c):
        for i in range(x, x + w):
            for j in range(y, y + h):
                if 0 <= i < s.w and 0 <= j < s.h:
                    s.px[(i, j)] = c

    def p(s, x, y, c):
        s.r(x, y, 1, 1, c)

    def svg(s):
        rects = []
        for j in range(s.h):  # merge horizontal runs of one color
            i = 0
            while i < s.w:
                c = s.px.get((i, j))
                if c is None:
                    i += 1
                    continue
                k = i
                while k + 1 < s.w and s.px.get((k + 1, j)) == c:
                    k += 1
                rects.append(f'<rect x="{i}" y="{j}" width="{k-i+1}" height="1" fill="{c}"/>')
                i = k + 1
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {s.w} {s.h}" width="{s.w*3}" '
                f'height="{s.h*3}" shape-rendering="crispEdges">{"".join(rects)}</svg>')


# ---------------------------------------------------------------- palette
G, B, R, Y, W = '#3fdc5a', '#3a8bff', '#e04848', '#f2c14e', '#f0f0f0'
NOVA = ('#2b2d32', '#4a4d55', '#141518')       # NovaStar body / highlight / shadow
BROM = ('#18181b', '#3a3a40', '#09090a')       # Brompton black
MEGA = ('#d9dadd', '#f4f4f6', '#9c9ea3')       # Megapixel silver
NVENT, BVENT, MVENT = '#3a3d44', '#2a2a30', '#b3b5ba'
OFF = '#5a5e66'


def rack(s, pal, ear='#6b6e75', earhole='#202124'):
    body, hi, lo = pal
    w, h = s.w, s.h
    s.r(0, 0, 3, h, ear); s.r(w - 3, 0, 3, h, ear)
    for y in (1, h - 2):
        s.p(1, y, earhole); s.p(w - 2, y, earhole)
    s.r(3, 0, w - 6, h, body); s.r(3, 0, w - 6, 1, hi); s.r(3, h - 1, w - 6, 1, lo)
    s.r(3, 0, 1, h, lo); s.r(w - 4, 0, 1, h, lo)


def box(s, pal):  # small box with stubby ears
    body, hi, lo = pal
    w, h = s.w, s.h
    s.r(0, 1, 2, h - 2, '#6b6e75'); s.r(w - 2, 1, 2, h - 2, '#6b6e75')
    s.r(2, 0, w - 4, h, body); s.r(2, 0, w - 4, 1, hi); s.r(2, h - 1, w - 4, 1, lo)


def vents(s, x0, x1, y0, y1, c, step=2):
    for y in range(y0, y1, step):
        s.r(x0, y, x1 - x0, 1, c)


def grille(s, x0, x1, y0, y1, c):
    for y in range(y0, y1, 2):
        for x in range(x0, x1, 2):
            s.p(x + (y // 2) % 2, y, c)


def handles(s, h):
    s.r(4, 2, 1, h - 4, '#7d818b'); s.r(s.w - 5, 2, 1, h - 4, '#7d818b')


def screen(s, x, y, w, h, lines=2):
    s.r(x, y, w, h, '#0e1a33'); s.r(x + 1, y + 1, w - 2, h - 2, '#1d4fa8')
    if h >= 4:
        s.r(x + 2, y + 2, max(2, w // 2), 1, '#9fd0ff')
    for i in range(1, lines):
        yy = y + 2 + 2 * i
        if yy < y + h - 1:
            s.r(x + 2, yy, max(2, w // 3 + i), 1, '#5fa8ff')


def knob(s, x, y, body, size=4):
    s.r(x, y, size, size, '#8a8f99'); s.r(x + 1, y + 1, size - 2, size - 2, OFF)
    for (a, b) in ((x, y), (x + size - 1, y), (x, y + size - 1), (x + size - 1, y + size - 1)):
        s.p(a, b, body)


def nova_mark(s, x, y, w=10):
    s.r(x, y, w, 1, '#c8ccd4'); s.r(x, y, 2, 1, '#f28c28')


def leds(s, x, y, n, on, gap=2, color=G):
    for i in range(n):
        s.p(x + gap * i, y, color if i < on else OFF)


def buttons(s, x, y, n, lit=1, w=3, h=2, gap=1):
    for i in range(n):
        s.r(x + (w + gap) * i, y, w, h, G if i < lit else OFF)


# ---------------------------------------------------------------- drawings
DRAW = {}   # sprite name -> function returning an S


def sprite(name):
    def deco(fn):
        DRAW[name] = fn
        return fn
    return deco


# --- Brompton (hand tuned: SX40, S8, XD)
@sprite('brompton-sx40')
def _():
    s = S(72, 16); rack(s, BROM)
    s.r(6, 3, 12, 1, W); s.r(6, 5, 8, 1, '#9a9aa2')
    for i in range(6):
        s.p(6 + 2 * i, 9, G if i % 2 == 0 else B)
    s.r(20, 8, 3, 3, B); s.r(24, 8, 3, 3, R)
    s.r(30, 9, 3, 1, '#8a8a92'); s.r(30, 11, 3, 1, '#8a8a92')
    vents(s, 38, 64, 3, 13, BVENT); s.p(66, 3, G)
    return s


def brom_1u(lit, wide=True):
    s = S(72 if wide else 36, 8); rack(s, BROM) if wide else box(s, BROM)
    s.r(5, 2, 10 if wide else 8, 1, W); s.r(5, 4, 6, 1, '#9a9aa2')
    if wide:
        for i in range(lit):
            s.p(19 + 2 * i, 4, G if i % 2 == 0 else B)
        s.r(19 + 2 * lit + 1, 3, 2, 2, B); s.r(19 + 2 * lit + 4, 3, 2, 2, R)
        vents(s, 38, 64, 2, 7, BVENT); s.p(66, 2, G)
    else:
        s.p(16, 3, G); s.p(18, 3, B); s.r(22, 3, 2, 2, B); s.r(25, 3, 2, 2, R)
        vents(s, 28, 33, 2, 7, BVENT)
    return s


DRAW['brompton-s8'] = lambda: brom_1u(4)
DRAW['brompton-s4'] = lambda: brom_1u(2)
DRAW['brompton-m2'] = lambda: brom_1u(2, wide=False)


@sprite('brompton-t1')
def _():
    s = S(36, 8); box(s, BROM)
    s.r(5, 2, 6, 1, W); s.p(5, 5, G); s.p(8, 5, B)
    vents(s, 14, 33, 2, 7, BVENT)
    return s


@sprite('brompton-sq200')
def _():
    s = S(72, 16); rack(s, BROM)
    s.r(6, 3, 12, 1, W); s.r(6, 5, 8, 1, '#9a9aa2')
    s.r(6, 8, 16, 6, '#0c0c0e'); s.r(7, 9, 14, 4, '#1b6aa6'); s.r(8, 10, 6, 1, '#a9dcff')
    s.r(25, 9, 3, 3, B); s.r(29, 9, 3, 3, R)
    for i in range(8):
        s.p(36 + 2 * i, 4, G if i % 2 == 0 else B)
    grille(s, 36, 64, 7, 14, BVENT); s.p(66, 3, G)
    return s


def brom_xd(ports, on):
    s = S(72, 8); rack(s, BROM)
    s.r(6, 1, 12, 6, '#0c0c0e'); s.r(7, 2, 10, 4, '#1b6aa6'); s.r(8, 3, 5, 1, '#a9dcff')
    step = 30 // ports if ports <= 10 else 2
    for i in range(ports):
        s.p(22 + max(2, step) * i, 4, G if i < on else '#3a3a40')
    s.r(22, 2, 10, 1, '#9a9aa2'); s.p(66, 2, G)
    return s


DRAW['brompton-xd'] = lambda: brom_xd(10, 7)
DRAW['brompton-xd-s'] = lambda: brom_xd(12, 9)


@sprite('brompton-xd-t')
def _():
    s = brom_xd(12, 9)
    s.r(60, 2, 4, 1, Y)                    # touring model: yellow tag
    return s


@sprite('brompton-qd-s')
def _():
    """Tessera QD-S: black half-rack 1U box, name plate left, round touchscreen, finned grille, small logo right."""
    s = S(36, 8); box(s, BROM)
    s.r(2, 1, 32, 6, '#202024')                                   # fins
    SCR, RING, LOGO = '#07070a', '#d4d4d8', '#e8e8ec'
    s.p(3, 4, '#8a8f99'); s.p(32, 4, '#8a8f99')                   # end screws
    s.r(5, 3, 3, 1, '#a0a0a8'); s.r(5, 5, 2, 1, '#a0a0a8')        # "QD-S" name plate
    cx, cy = 10, 1                                                # 6x6 round touchscreen
    s.r(cx, cy, 6, 6, RING)
    for dx, dy in ((0, 0), (5, 0), (0, 5), (5, 5)):
        s.p(cx + dx, cy + dy, '#202024')
    s.r(cx + 1, cy + 1, 4, 4, SCR); s.r(cx + 2, cy + 2, 2, 2, LOGO)
    for k in range(3):                                            # finned grille: slots cut from top / bottom
        s.r(18 + 4 * k, 0, 1, 5, '#050506')
        s.r(20 + 4 * k, 3, 1, 5, '#050506')
    s.r(29, 3, 3, 1, '#202024')
    s.p(30, 3, RING); s.p(29, 4, RING); s.p(31, 4, RING); s.p(30, 5, RING)   # small round logo, right
    return s


@sprite('brompton-card-qd-s')
def _():
    return card(BROM, cages=4, label=W)


# --- NovaStar hand tuned
@sprite('novastar-mx40-pro')
def _():
    s = S(72, 16); rack(s, NOVA); handles(s, 16)
    s.r(7, 3, 16, 10, '#0e1a33'); s.r(8, 4, 14, 8, '#1d4fa8')
    s.r(9, 5, 6, 1, '#9fd0ff'); s.r(9, 7, 9, 1, '#5fa8ff'); s.r(9, 9, 4, 1, '#5fa8ff')
    s.r(26, 6, 5, 5, '#8a8f99'); s.r(27, 7, 3, 3, OFF); s.p(28, 8, '#c8ccd4')
    for (a, b) in ((26, 6), (30, 6), (26, 10), (30, 10)):
        s.p(a, b, NOVA[0])
    s.r(33, 9, 3, 2, OFF); s.p(34, 5, G)
    s.r(42, 6, 12, 2, '#c8ccd4'); s.r(42, 6, 2, 2, '#f28c28')
    vents(s, 40, 64, 10, 14, NVENT)
    return s


@sprite('novastar-mctrl4k')
def _():
    s = S(72, 8); rack(s, NOVA)
    s.r(6, 2, 11, 4, '#1d4fa8'); s.r(7, 3, 5, 1, '#9fd0ff')
    knob(s, 19, 2, NOVA[0])
    s.r(25, 3, 2, 2, OFF); s.r(29, 3, 3, 1, '#8a8a92')
    nova_mark(s, 36, 3, 8)
    vents(s, 46, 62, 2, 7, NVENT); s.r(63, 2, 3, 4, R)
    return s


@sprite('novastar-novapro-uhd-jr')
def _():
    s = S(72, 16); rack(s, NOVA); handles(s, 16)
    s.r(7, 3, 14, 7, '#0e1a33'); s.r(8, 4, 12, 5, '#1d4fa8'); s.r(9, 5, 7, 1, '#9fd0ff'); s.r(9, 7, 5, 1, '#5fa8ff')
    knob(s, 23, 4, NOVA[0]); s.r(29, 5, 3, 2, OFF)
    buttons(s, 35, 4, 6, lit=1)
    s.r(35, 9, 23, 1, NVENT); nova_mark(s, 35, 11, 12)
    s.r(61, 4, 3, 3, OFF); s.p(62, 5, R)
    s.r(61, 10, 2, 2, '#8a8a92')
    return s


def hseries(u, enhanced=False):
    """H series chassis: the LCD screen sits in the middle of the front, near the top."""
    h = 8 * u
    s = S(72, h); rack(s, NOVA)
    s.r(4, 2, 2, h - 4, '#7d818b'); s.r(66, 2, 2, h - 4, '#7d818b')
    sh = min(10, max(5, h // 3))
    sw = 18; sx = (72 - sw) // 2                      # centered
    s.r(sx, 3, sw, sh, '#0e1a33'); s.r(sx + 1, 4, sw - 2, sh - 2, '#1d4fa8')
    s.r(sx + 2, 5, 8, 1, '#9fd0ff')
    if sh > 6:
        s.r(sx + 2, 7, 12, 1, '#5fa8ff'); s.r(sx + 2, 9 if sh > 8 else 8, 6, 1, '#5fa8ff')
    nova_mark(s, 9, 4, 12)
    s.r(9, 7, 4, 1, W)
    if enhanced:
        s.r(14, 7, 3, 1, '#f28c28')        # Enhanced badge
        s.p(62, 3, W); s.r(61, 4, 3, 1, W); s.p(62, 5, W)    # white plus, top right
    top = 3 + sh + 2 if u > 2 else 9
    for y in range(max(top, 9 if u <= 2 else top), h - 3, 2):
        for x in range(9, 63, 2):
            s.p(x + (y // 2) % 2, y, NVENT)
    s.r(60, h - 4, 3, 2, OFF); s.p(61, h - 4, G)
    return s


for _u, _ids in ((2, ['h2']), (5, ['h5']), (9, ['h9']), (15, ['h15']), (20, ['h20'])):
    for _i in _ids:
        DRAW['novastar-' + _i] = (lambda u=_u: (lambda: hseries(u)))()
DRAW['novastar-h9-enhanced'] = lambda: hseries(9, True)
DRAW['novastar-h15-enhanced'] = lambda: hseries(15, True)


# --- NovaStar family drawings
def nova_ctrl(u=1, scr=11, kn=True, btns=0, lit=1, mark_w=8, power=True, grill=False):
    """NovaStar 1U/2U controller: screen, knob, ESC, optional input buttons, vents, power."""
    h = 8 * u
    s = S(72, h); rack(s, NOVA)
    if u >= 2:
        handles(s, h)
    sx = 7 if u >= 2 else 6
    sh = 4 if u == 1 else 7
    screen(s, sx, 2 if u == 1 else 3, scr, sh, 1 if u == 1 else 2)
    x = sx + scr + 2
    if kn:
        knob(s, x, 2 if u == 1 else 4, NOVA[0]); x += 6
        s.r(x, 3 if u == 1 else 5, 2, 2, OFF); x += 4      # ESC
    if btns:
        buttons(s, x, 3 if u == 1 else 4, btns, lit=lit, w=2 if u == 1 else 3)
        x += btns * (3 if u == 1 else 4) + 2
    if u == 1:
        nova_mark(s, max(x, 36), 3, mark_w)
        vx = max(x, 36) + mark_w + 2
        if vx < 62:
            (grille if grill else vents)(s, vx, 62, 2, 7, NVENT)
    else:
        nova_mark(s, sx, h - 4, 12)
        (grille if grill else vents)(s, max(x, 40), 63, 3 if btns == 0 else 8, h - 2, NVENT)
    if power:
        s.r(64, 2 if u == 1 else 3, 2, 3 if u == 1 else 4, R)
    return s


DRAW['novastar-mx30'] = lambda: nova_ctrl(2, scr=14, btns=0, grill=True)
DRAW['novastar-mx20'] = lambda: nova_ctrl(1, scr=11, btns=0)
DRAW['novastar-ku20'] = lambda: nova_ctrl(1, scr=9, btns=0, grill=True)
DRAW['novastar-cx40-pro'] = lambda: nova_ctrl(2, scr=14, btns=4, lit=2)
DRAW['novastar-cx80-pro'] = lambda: nova_ctrl(2, scr=16, btns=6, lit=2)
DRAW['novastar-mctrl660-pro'] = lambda: nova_ctrl(1, scr=11, btns=0)
DRAW['novastar-mctrl660'] = lambda: nova_ctrl(1, scr=9, btns=0)
DRAW['novastar-mctrl-r5'] = lambda: nova_ctrl(1, scr=11, btns=2)
DRAW['novastar-mctrl700'] = lambda: nova_ctrl(1, scr=9, btns=0, grill=True)
DRAW['novastar-mctrl600'] = lambda: nova_ctrl(1, scr=8, btns=0)
DRAW['novastar-novapro-uhd'] = lambda: nova_ctrl(2, scr=16, btns=8, lit=1)
DRAW['novastar-novapro-hd'] = lambda: nova_ctrl(1, scr=10, btns=6, lit=1)
DRAW['novastar-4k-prime'] = lambda: nova_ctrl(2, scr=18, btns=6, lit=2, grill=True)


def vx(u=1, btns=6, layer=3):
    """VX all-in-one: screen, knob, lit input buttons, layer buttons."""
    s = nova_ctrl(u, scr=11 if u == 1 else 14, btns=btns, lit=1, power=True)
    y = 3 if u == 1 else 9
    x0 = 44 if u == 1 else 40
    for i in range(layer):
        s.r(x0 + 4 * i, y + (0 if u == 1 else 0), 3, 2, B if i == 0 else OFF)
    return s


DRAW['novastar-vx400'] = lambda: vx(1, 4, 2)
DRAW['novastar-vx400-pro'] = lambda: vx(1, 4, 3)
DRAW['novastar-vx600'] = lambda: vx(1, 6, 2)
DRAW['novastar-vx600-pro'] = lambda: vx(1, 6, 3)
DRAW['novastar-vx1000'] = lambda: vx(1, 6, 3)
DRAW['novastar-vx1000-pro'] = lambda: vx(1, 6, 4)
DRAW['novastar-vx2000-pro'] = lambda: vx(2, 8, 4)
DRAW['novastar-vx4s'] = lambda: nova_ctrl(1, scr=8, btns=4, lit=1)
DRAW['novastar-vx6s'] = lambda: nova_ctrl(1, scr=9, btns=6, lit=1)
DRAW['novastar-vx16s'] = lambda: nova_ctrl(2, scr=14, btns=8, lit=1)


def mx_modular(u, scr_w, scr_h):
    """MX2000 Pro / MX6000 Pro: big touch screen, knob, standby, grille."""
    h = 8 * u
    s = S(72, h); rack(s, NOVA); handles(s, h)
    s.r(8, 3, scr_w, scr_h, '#0e1a33'); s.r(9, 4, scr_w - 2, scr_h - 2, '#1d4fa8')
    s.r(10, 5, scr_w // 2, 1, '#9fd0ff'); s.r(10, 7, scr_w // 3, 1, '#5fa8ff')
    knob(s, 10 + scr_w, 4, NOVA[0], 5)
    s.r(11 + scr_w, 11, 3, 2, R)
    nova_mark(s, 8, h - 4, 12)
    grille(s, 18 + scr_w, 63, 3, h - 2, NVENT)
    return s


DRAW['novastar-mx2000-pro'] = lambda: mx_modular(2, 12, 9)
DRAW['novastar-mx6000-pro'] = lambda: mx_modular(6, 22, 14)


@sprite('novastar-mctrl300')
def _():
    s = S(36, 8); box(s, NOVA)
    nova_mark(s, 4, 2, 8); s.p(4, 5, R); s.p(6, 5, G); s.p(8, 5, G)
    vents(s, 14, 32, 2, 7, NVENT)
    return s


@sprite('novastar-msd300')
def _():
    s = S(36, 8)                                     # bare sending card
    s.r(0, 0, 36, 8, '#1f6b3a'); s.r(0, 0, 36, 1, '#2f8a4e'); s.r(0, 7, 36, 1, '#124526')
    s.r(3, 2, 6, 4, '#101010'); s.r(12, 2, 4, 3, '#c0c0c0'); s.r(18, 2, 4, 3, '#c0c0c0')
    s.r(25, 3, 6, 2, '#d8b45a'); s.p(33, 2, G); s.p(33, 4, R)
    return s


# --- CVT boxes
@sprite('novastar-cvt4k-s')
def _():
    s = S(36, 8); box(s, NOVA)
    nova_mark(s, 5, 2, 10)
    s.p(5, 5, R); s.p(7, 5, G); s.p(11, 5, G); s.p(13, 5, G)
    vents(s, 18, 31, 2, 7, NVENT)
    return s


@sprite('novastar-cvt10')
def _():
    s = S(36, 8); box(s, NOVA)
    nova_mark(s, 5, 2, 8)
    s.p(5, 5, R); s.p(7, 5, G); s.r(10, 4, 3, 2, OFF); s.r(15, 4, 2, 2, '#8a8a92')
    vents(s, 20, 31, 2, 7, NVENT)
    return s


@sprite('novastar-cvt10-pro')
def _():
    s = S(36, 8); box(s, NOVA)
    nova_mark(s, 5, 2, 8); s.r(14, 2, 3, 1, W)       # Pro badge
    s.p(5, 5, R); s.p(7, 5, G); s.p(9, 5, G); s.r(12, 4, 3, 2, OFF); s.r(17, 4, 2, 2, '#8a8a92')
    vents(s, 21, 32, 2, 7, NVENT)
    return s


@sprite('novastar-cvt8-5g')
def _():
    s = S(36, 8); box(s, NOVA)
    nova_mark(s, 4, 2, 8)
    leds(s, 4, 5, 8, 6)
    vents(s, 22, 32, 2, 7, NVENT)
    return s


# --- Megapixel
def helios(badge_w, accent=None):
    s = S(72, 8); rack(s, MEGA)
    s.r(8, 1, 40, 6, '#121316'); s.r(10, 3, 14, 1, W); s.r(10, 5, badge_w, 1, '#7d818b')
    s.r(30, 2, 10, 4, '#2c6bd6'); s.p(44, 3, G)
    if accent:
        s.r(10, 5, 2, 1, accent)
    vents(s, 52, 66, 2, 7, MVENT)
    return s


DRAW['megapixel-helios-8k'] = lambda: helios(8, R)
DRAW['megapixel-helios-4k'] = lambda: helios(8)
DRAW['megapixel-helios-jr'] = lambda: helios(4)


@sprite('megapixel-rs12')
def _():
    s = S(36, 8); box(s, MEGA)
    s.r(4, 2, 8, 1, NVENT)
    for i in range(12):
        s.p(4 + 2 * i, 5, G if i < 9 else MEGA[2])
    return s


@sprite('megapixel-gsm4210p')
def _():
    s = S(36, 8); box(s, ('#3b3e45', '#5a5e66', '#22242a'))
    s.r(4, 2, 6, 1, W)
    for i in range(8):
        s.r(4 + 3 * i, 4, 2, 2, '#111')
        s.p(4 + 3 * i, 4, G if i < 6 else Y)
    s.r(30, 4, 3, 2, '#8a8a92')                       # SFP cage
    return s


# --- cards (the face of a slot card, for the inspector and the H slot picker)
def card(pal, cages, label='#c8ccd4', rj45=0):
    s = S(36, 8)
    body, hi, lo = pal
    s.r(0, 0, 36, 8, body); s.r(0, 0, 36, 1, hi); s.r(0, 7, 36, 1, lo)
    s.r(1, 2, 1, 4, '#8a8f99'); s.r(34, 2, 1, 4, '#8a8f99')   # thumb screws
    s.r(3, 2, 5, 1, label)
    x = 3
    for _ in range(rj45):
        s.r(x, 4, 2, 2, '#111'); x += 3 if rj45 < 9 else 2
    for _ in range(cages):
        s.r(x, 3, 4, 3, '#9aa0aa'); s.r(x + 1, 4, 2, 1, '#2a2d33'); x += 5
    return s


DRAW['novastar-card-h-4xfiber'] = lambda: card(NOVA, 4)
DRAW['novastar-card-h-4xfiber-enhanced'] = lambda: card(NOVA, 4, label='#f28c28')
DRAW['novastar-card-h-16xrj45-2xfiber'] = lambda: card(NOVA, 2, rj45=8)
DRAW['novastar-card-h-20xrj45'] = lambda: card(NOVA, 0, rj45=10)
DRAW['novastar-card-mx-4x10g'] = lambda: card(NOVA, 4, label=B)
DRAW['novastar-card-mx-1x40g'] = lambda: card(NOVA, 1, label=B)



# ---------------------------------------------------------------- corrections (rack units cross-checked against spec sheets)
AQUA = '#2fd4d4'
GLYPH = {'S': ('.##', '#..', '..#', '##.'), 'M': ('#...#', '##.##', '#.#.#', '#...#')}


def mode_letter(s, ch, color):
    """A small letter, top right, half the height of the drawing: yellow S = single mode, aqua M = multimode.
    The glyph (4 rows) is drawn k pixels per cell (k = the drawing's height in rack units), so it is 4 px tall on a
    1U unit and 8 px tall on a 2U unit."""
    k = s.h // 8
    ears = 3 if s.w == 72 else 2
    x0 = s.w - ears - 2 - len(GLYPH[ch][0]) * k
    y0 = k
    for j, row in enumerate(GLYPH[ch]):
        for i, c in enumerate(row):
            if c == '#':
                s.r(x0 + i * k, y0 + j * k, k, k, color)


def with_letter(fn, ch):
    def go():
        s = fn()
        mode_letter(s, ch, Y if ch == 'S' else AQUA)
        return s
    return go


# MCTRL4K is a 2U unit (96 mm tall)
@sprite('novastar-mctrl4k')
def _():
    s = S(72, 16); rack(s, NOVA); handles(s, 16)
    s.r(7, 3, 14, 10, '#0e1a33'); s.r(8, 4, 12, 8, '#1d4fa8'); s.r(9, 5, 5, 1, '#9fd0ff'); s.r(9, 7, 7, 1, '#5fa8ff')
    knob(s, 24, 5, NOVA[0]); s.r(31, 6, 3, 3, OFF); s.r(36, 6, 4, 1, '#8a8a92')
    nova_mark(s, 36, 10, 10)
    vents(s, 48, 62, 3, 14, NVENT); s.r(63, 4, 3, 6, R)
    return s


# NovaPro UHD is a 4U chassis, NovaPro HD is 2U
DRAW['novastar-novapro-uhd'] = lambda: nova_ctrl(4, scr=16, btns=8, lit=1)
DRAW['novastar-novapro-hd'] = lambda: nova_ctrl(2, scr=12, btns=6, lit=1)


# NovaPro UHD Jr is 139 mm tall = 3U
@sprite('novastar-novapro-uhd-jr')
def _():
    s = S(72, 24); rack(s, NOVA); handles(s, 24)
    s.r(7, 4, 14, 9, '#0e1a33'); s.r(8, 5, 12, 7, '#1d4fa8'); s.r(9, 6, 7, 1, '#9fd0ff'); s.r(9, 8, 5, 1, '#5fa8ff')
    knob(s, 23, 6, NOVA[0]); s.r(29, 7, 3, 2, OFF)
    buttons(s, 35, 6, 6, lit=1)
    s.r(35, 12, 23, 1, NVENT); nova_mark(s, 35, 16, 12)
    vents(s, 35, 55, 18, 22, NVENT)
    s.r(61, 6, 3, 3, OFF); s.p(62, 7, R)
    s.r(61, 15, 2, 2, '#8a8a92')
    return s


# KU20 is half-rack width, 1U tall
@sprite('novastar-ku20')
def _():
    s = S(36, 8); box(s, NOVA)
    screen(s, 4, 2, 7, 4, 1)
    knob(s, 13, 2, NOVA[0]); s.r(19, 3, 2, 2, OFF)
    nova_mark(s, 23, 2, 8)
    grille(s, 23, 32, 4, 7, NVENT); s.r(33, 2, 1, 3, R)
    return s


# CVT4K-S / -M are rack-width, 2U (500 x 386 x 96 mm); CVT10 Pro-S / -M are rack-width 2U (88.1 mm)
def cvt4k():
    s = S(72, 16); rack(s, NOVA)
    nova_mark(s, 7, 4, 12)
    s.p(7, 9, R); s.p(9, 9, G); s.p(13, 9, G); s.p(15, 9, G); s.p(17, 9, G)
    vents(s, 30, 55, 3, 14, NVENT)
    return s


def cvt10_pro():
    s = S(72, 16); rack(s, NOVA)
    nova_mark(s, 7, 4, 10); s.r(19, 4, 3, 1, W)            # Pro badge
    s.p(7, 9, R); s.p(9, 9, G); s.p(11, 9, G); s.r(15, 8, 3, 2, OFF); s.r(20, 8, 2, 2, '#8a8a92')
    vents(s, 30, 55, 3, 14, NVENT)
    return s


def cvt10():
    s = S(36, 8); box(s, NOVA)
    nova_mark(s, 5, 2, 8)
    s.p(5, 5, R); s.p(7, 5, G); s.r(10, 4, 3, 2, OFF); s.r(15, 4, 2, 2, '#8a8a92')
    vents(s, 19, 25, 2, 7, NVENT)
    return s


for _name, _fn in (('novastar-cvt4k', cvt4k), ('novastar-cvt10-pro', cvt10_pro), ('novastar-cvt10', cvt10)):
    for _ch, _suffix in (('S', 's'), ('M', 'm')):
        _key = {'novastar-cvt4k': 'novastar-cvt4k-' + _suffix,
                'novastar-cvt10-pro': 'novastar-cvt10-pro' + ('' if _ch == 'S' else '-m'),
                'novastar-cvt10': 'novastar-cvt10' + ('' if _ch == 'S' else '-m')}[_name]
        DRAW[_key] = with_letter(_fn, _ch)


# Brompton S8 is 2U (88.9 mm), M2 is a 2U rack case, T1 is a full-width 1U, XD is 2U
def brom_2u(lit, handles_on=False):
    s = S(72, 16); rack(s, BROM)
    if handles_on:
        handles(s, 16)
    s.r(6, 3, 12, 1, W); s.r(6, 5, 8, 1, '#9a9aa2')
    for i in range(lit):
        s.p(6 + 2 * i, 9, G if i % 2 == 0 else B)
    s.r(20, 8, 3, 3, B); s.r(24, 8, 3, 3, R)
    s.r(30, 9, 3, 1, '#8a8a92'); s.r(30, 11, 3, 1, '#8a8a92')
    vents(s, 38, 64, 3, 13, BVENT); s.p(66, 3, G)
    return s


DRAW['brompton-s8'] = lambda: brom_2u(4)
DRAW['brompton-m2'] = lambda: brom_2u(2, True)


@sprite('brompton-t1')
def _():
    s = S(72, 8); rack(s, BROM)
    s.r(5, 2, 8, 1, W); s.p(5, 5, G); s.p(8, 5, B)
    s.r(19, 3, 2, 2, B); s.r(22, 3, 2, 2, R)
    vents(s, 38, 64, 2, 7, BVENT); s.p(66, 2, G)
    return s


def brom_xd2(ports, on):
    s = S(72, 16); rack(s, BROM)
    s.r(6, 3, 14, 10, '#0c0c0e'); s.r(7, 4, 12, 8, '#1b6aa6'); s.r(8, 5, 6, 1, '#a9dcff')
    step = 30 // ports if ports <= 10 else 2
    for i in range(ports):
        s.p(24 + max(2, step) * i, 8, G if i < on else '#3a3a40')
    s.r(24, 5, 10, 1, '#9a9aa2'); s.p(66, 4, G)
    return s


DRAW['brompton-xd'] = lambda: brom_xd2(10, 7)


# Brompton XD-S is 1U high, half-rack width (Brompton datasheet: "1U high, half rack width 10G to 1G Data Distribution Unit")
@sprite('brompton-xd-s')
def _():
    s = S(36, 8); box(s, BROM)
    s.r(4, 2, 7, 4, '#1b6aa6'); s.r(5, 3, 3, 1, '#a9dcff')
    for i in range(12):
        s.p(13 + (i % 6) * 3, 3 + (i // 6) * 2, G if i < 9 else '#3a3a40')
    s.p(32, 2, G)
    return s


# Brompton XD-T is 2U, full rack width, with a round LCD touchscreen in the middle (Brompton online help, Tessera XD-T)
@sprite('brompton-xd-t')
def _():
    s = S(72, 16); rack(s, BROM)
    s.r(7, 3, 2, 10, '#7d818b'); s.r(63, 3, 2, 10, '#7d818b')      # side handles
    s.r(10, 6, 5, 1, W)                                              # XD-T label
    cx, cy = 36, 8                                                   # round screen, centered
    for dy in range(-5, 6):
        for dx in range(-5, 6):
            d2 = dx * dx + dy * dy
            if d2 <= 25:
                s.p(cx + dx, cy + dy, '#e9e9ee' if d2 >= 17 else '#0c0c0e')
    s.r(cx - 2, cy - 1, 5, 3, '#1b6aa6'); s.p(cx, cy, '#a9dcff')
    s.r(58, 7, 2, 2, '#8a8a92'); s.r(60, 3, 2, 1, Y)                 # touring model: yellow tag
    return s


# Megapixel RS12 / MSM4214X is a full-width 1U switch
@sprite('megapixel-rs12')
def _():
    s = S(72, 8); rack(s, MEGA)
    s.r(8, 1, 40, 6, '#2b2d32'); s.r(10, 2, 10, 1, W)
    for i in range(14):
        s.p(10 + 2 * i, 5, G if i < 11 else '#5a5e66')
    s.r(52, 2, 14, 4, MVENT)
    return s


# ---------------------------------------------------------------- which drawing each device uses
# Fiber-converter entries are the same box as the processor they are.
SHARE = {
    'novastar-mctrl660-pro-converter': 'novastar-mctrl660-pro',
    'novastar-vx400-converter': 'novastar-vx400',
    'novastar-vx400-pro-converter': 'novastar-vx400-pro',
    'novastar-vx600-converter': 'novastar-vx600',
    'novastar-vx600-pro-converter': 'novastar-vx600-pro',
    'novastar-vx1000-converter': 'novastar-vx1000',
    'novastar-vx1000-pro-converter': 'novastar-vx1000-pro',
    'novastar-vx2000-pro-converter': 'novastar-vx2000-pro',
    'novastar-novapro-uhd-jr-converter': 'novastar-novapro-uhd-jr',
}
HAND_TUNED = {'brompton-sx40', 'brompton-s8', 'brompton-xd', 'novastar-mx40-pro', 'novastar-mctrl4k',
              'novastar-novapro-uhd-jr', 'novastar-cvt4k-s', 'novastar-cvt10', 'megapixel-helios-8k',
              'megapixel-helios-4k', 'megapixel-helios-jr', 'megapixel-rs12'}
FAMILY = [('novastar-h', 'NovaStar H series'), ('novastar-card', 'NovaStar card'), ('novastar-cvt', 'NovaStar CVT'),
          ('novastar-vx', 'NovaStar VX'), ('novastar-mx', 'NovaStar MX'), ('novastar-mctrl', 'NovaStar MCTRL'),
          ('novastar', 'NovaStar controller'), ('brompton-card', 'Brompton card'), ('brompton-xd', 'Brompton XD'),
          ('brompton-qd', 'Brompton XD'), ('brompton', 'Brompton Tessera'), ('megapixel-helios', 'Megapixel HELIOS'),
          ('megapixel', 'Megapixel box')]


def family_of(dev_id):
    for prefix, name in FAMILY:
        if dev_id.startswith(prefix):
            return name
    return 'Other'


def build():
    """Every drawing and the manifest, as they are written: ({name: svg
    text}, the manifest, the catalog device ids with no drawing). Writes
    nothing (tests/test_fiber_plan_sprites.py pins the committed files to
    it)."""
    with open(CATALOG, encoding='utf-8') as fh:
        cat = json.load(fh)
    built, svgs = {}, {}
    for name, fn in DRAW.items():
        s = fn()
        svgs[name] = s.svg()
        built[name] = (s.w, s.h)
    manifest, missing = {}, []
    for d in cat['devices']:
        did = d['id']
        spr = SHARE.get(did, did)
        if spr not in built:
            missing.append(did)
            continue
        w, h = built[spr]
        manifest[did] = {'sprite': spr + '.svg', 'w': w, 'h': h, 'u': h // 8 if w == 72 else None,
                         'family': family_of(did), 'kind': d.get('kind'), 'handTuned': spr in HAND_TUNED}
    doc = {'scale': 3, 'note': 'Generated by tools/fiber_plan_sprites.py. Do not edit by hand.',
           'devices': manifest}
    return svgs, doc, missing


def main():
    check = '--check' in sys.argv
    svgs, doc, missing = build()
    os.makedirs(OUT, exist_ok=True)
    for name, text in svgs.items():
        with open(os.path.join(OUT, name + '.svg'), 'w', encoding='utf-8') as fh:
            fh.write(text)
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, indent=1)
    print(f'{len(svgs)} drawings, {len(doc["devices"])} devices mapped')
    if missing:
        print('missing:', ', '.join(missing))
        if check:
            sys.exit(1)


if __name__ == '__main__':
    main()

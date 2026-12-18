"""The binder's WIRING sheets (app-binder-wiring.js) - a screen's POWER
WIRING sheet right behind its Power sheet, its DATA WIRING sheet right
behind its Data sheet (2026-09-08, on the last page of a client's packet:
"he gave an example his binder and we could do this for power and data
drawing from a port to port … the last page is what i was talking about").

They were ONE sheet, "Signal + Power", signal over power, each side half a
page tall - and a big screen and its blocks were squeezed into it. The user
(2026-09-12): "when the screens get too big we will need to split the
pages. or better yet we just should split them up". So each side is a sheet
of its own, the whole drawing area, grouped by system:

    2.1  SR · POWER      2.2  SR · POWER WIRING
    2.3  SR · DATA       2.4  SR · DATA WIRING

A screen with no circuits has no Power sheet and so no Power Wiring sheet;
the same for data. The export dialog's one "Wiring" checkbox takes both, and
they follow the Maps choice exactly as the map sheets do.

The drawing is the one mocks/wiring-proto.html prototyped against two
real shows and the one that was approved (2026-09-09: "those are
fantastic", "that is much more legible", "that looks great"). The
prototype's page is 1000 units wide and a sheet carries every one of its
numbers across at K = the drawing area's width / 1000, so these tests
measure in those units too. The log still calls the one side a "half" (its
side id `signal` for data) - only the words the reader sees changed.

A wiring sheet draws ONE side: no dividing rule, and no SIGNAL / POWER head
over the drawing - the sheet's own title already says which it is. The
side, top to bottom:

  the WALL    - the same _bMap render, rulers and brackets off. THE WALL'S
                OWN LABEL DISCS ARE THE ORIGIN - no second tag is drawn on
                it; the runs leave the very discs the renderer laid down.
  the BLOCKS  - flat units spread across the width, each OVER or UNDER the
                wall - on the side its own points stand nearer - as close
                to it as the lanes allow, their sockets in a row on the
                wall's side and their name inside them on the far side,
                ordered by the mean position of their own runs. A device the ports
                land on ("CVT4K-S SR A · Card 1 · OPT 1-2", or the card
                itself), a backup its own block; a multi's BREAKOUT, the
                fan out ("there are no boxes... it is a breakout also
                known as a fan out"): "SR1 · Multi 208 TRUE1 breakout · 125'".
  the RUNS    - OUT OF THE WALL AND ROUND IT. A run leaves its disc at
                its own row, crosses to the WALL'S NEAREST EDGE and no
                further, and travels in the clear space round the wall:
                along a rail past the wall's edge, along a lane by the edge
                its box stands on, and into its socket from there. Where the
                socket already stands outside the wall on the side the run
                leaves by, the rail IS the drop and two segments suffice -
                the drawing that was approved. Nothing but that one stub
                is ever inside the wall, so a run can cover no disc, no
                cable tag, no gang pill, no band and none of the screen's
                own arrows. Every run is drawn twice - a white casing
                under it - so it reads over the wall's dark panels.

The fault this replaced shipped twice: on the user's own DJ BOOTH sheet
every run left its disc, traveled the whole width of the wall along the
INSIDE of its own row - straight through that port's own "25'" cable tag,
and over the screen's daisy-chain arrows - and then turned down through
the wall's second row. On SR, "IMAG SR-6" printed as "IMAG R-6", the S
eaten by the white casing of the run leaving it.

A socket's note is drawn only where it says something the socket number
does not; a shared multi keeps the other screen's name against its socket.
A stub on no card draws its disc, no run, and the sheet prints
"n of m not placed on any card" once.

Run locally (each session takes its own free port, so it runs beside
any other):
    python3 -m pytest tests/test_binder_wiring.py -v --browser chromium
"""

import base64
import io
import json
import math
import os
import re
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from test_binder import (  # noqa: E402
    SEED_JS, _SHOW_JSON, W, H, SCALE, MAP_SCALE, MAP_DA, SCRATCH_FIXTURE,
    BOX_WORD, MAP_ZOOM_CAP, TITLE_BLOCK, _generic_breakout, _title_block,
    _contents_listed, STAGE_H,
)

# A wiring sheet's drawing area: under the view band (app-binder.js
# VIEW_BAND; 2026-11-19), its drawing's room less the stage line at its foot.
DA = MAP_DA

from conftest import private_fixture, private_fixture_missing, open_app, replaces_show  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
pytest.importorskip("playwright.sync_api", reason="playwright not installed")

# Live show A, frozen beside the live show B fixture: the vertical-flow
# screens (every circuit on the wall's top row) and the two screens whose
# ports are on no card at all.
SHOW_A_FIXTURE = private_fixture('live-show-a.json', 'LRD_LIVE_SHOW_A_SAVE_JSON')
# Live show A as the USER EXPORTED IT - the show the fault was seen on (UPSTAGE
# 22 x 7, SR and SL 9 x 6), frozen beside the live show B fixture.
SHOW_A_LIVE = private_fixture('live-show-a-live.json', 'LRD_LIVE_SHOW_A_JSON')

# app-binder-wiring.js, in the prototype's units; a half scales them by K.
PROTO_W = 1000


def _js_consts(*names):
    """Read the drawing's own constants out of app-binder-wiring.js rather
    than keeping a second copy here that can drift away from it."""
    src = io.open(os.path.join(HERE, '..', 'src', 'static', 'js',
                               'app-binder-wiring.js'), encoding='utf-8').read()
    out = []
    for name in names:
        m = re.search(r'\b%s\s*=\s*(-?[0-9.]+)' % name, src)
        assert m, 'app-binder-wiring.js no longer defines ' + name
        out.append(float(m.group(1)))
    return out


MARGIN, SOCK, SOCKET_DY, BOX_H, TITLE_DY, NOTE_DY = _js_consts(
    'MARGIN', 'SOCK', 'SOCKET_DY', 'BOX_H', 'TITLE_DY', 'NOTE_DY')
# The view bubble's room at the foot of the drawing area (app-binder.js).
_m = re.search(r'\bBUBBLE_H\s*=\s*([0-9.]+)', io.open(os.path.join(
    HERE, '..', 'src', 'static', 'js', 'app-binder.js'), encoding='utf-8').read())
assert _m, 'app-binder.js no longer defines BUBBLE_H'
BUBBLE_H = float(_m.group(1))
RUN_W, CASE_EXTRA = 1.4, 3.2
# Half the white casing: the width a run really takes out of the paper, and
# so the width at which it covers a label rather than passing beside it.
CASE_PAD = (RUN_W + CASE_EXTRA) / 2
STRAIGHT = 1.2
RETURN_DASH = [6, 4]
PRINTER_RETURN_DASH = [3, 4]
HUES = ['#c2410c', '#0f766e', '#6d28d9', '#a16207',
        '#b91c1c', '#1d4ed8', '#4d7c0f', '#9d174d']
GREEN, RED, INK, WHITE = '#00ff00', '#ff0000', '#111111', '#ffffff'

K = DA['w'] / PROTO_W          # the Tabloid sheet's scale, both sides alike


def _wiring(name):
    """A screen's two wiring sheets, by title, in the order they run."""
    return ['%s - Power Wiring' % name, '%s - Data Wiring' % name]


def _hv(a, b):
    """A segment as 'h' (a horizontal), 'v' (a vertical), or 'x' (neither -
    the drawing has no diagonals)."""
    if abs(a[1] - b[1]) < 0.01 and abs(a[0] - b[0]) >= 0.01:
        return 'h'
    if abs(a[0] - b[0]) < 0.01 and abs(a[1] - b[1]) >= 0.01:
        return 'v'
    return 'x'


def _segs(run):
    pts = run['points']
    return [_hv(a, b) for a, b in zip(pts, pts[1:])]


def _spans(runs, want):
    """Every horizontal ('h') or vertical ('v') segment as
    (name, fixed coordinate, lo, hi)."""
    out = []
    for r in runs:
        for a, b in zip(r['points'], r['points'][1:]):
            if _hv(a, b) != want:
                continue
            if want == 'h':
                out.append((r['from'], a[1], min(a[0], b[0]), max(a[0], b[0])))
            else:
                out.append((r['from'], a[0], min(a[1], b[1]), max(a[1], b[1])))
    return out


def _crossings(runs, want):
    """Pairs of segments that lie on the same line AND overlap - two runs
    printed over one another, which is what makes a line unfollowable."""
    segs = _spans(runs, want)
    return [(a, b) for i, a in enumerate(segs) for b in segs[i + 1:]
            if abs(a[1] - b[1]) < 0.01 and a[2] < b[3] - 0.01 and b[2] < a[3] - 0.01]


def _overlap(a, b):
    return (a['x'] < b['x'] + b['w'] - 0.01 and b['x'] < a['x'] + a['w'] - 0.01
            and a['y'] < b['y'] + b['h'] - 0.01 and b['y'] < a['y'] + a['h'] - 0.01)


def _inside(r, area):
    return r['x'] >= area['x'] - 0.01 and r['x'] + r['w'] <= area['x'] + area['w'] + 0.01 \
        and r['y'] >= area['y'] - 0.01 and r['y'] + r['h'] <= area['y'] + area['h'] + 0.01


def _c(v):
    """A color as the recorder writes it: the binder sets the screen's own
    inks, which the project holds in either case."""
    return str(v).lower()


def _line_ops(out):
    return [o for o in out['ops'] if o['op'] == 'line']


def _same_path(op, run):
    pts = run['points']
    return (len(op['points']) == len(pts)
            and all(abs(a[0] - b[0]) < 0.05 and abs(a[1] - b[1]) < 0.05
                    for a, b in zip(op['points'], pts)))


def _side_by_side(runs, want, pen):
    """Pairs of parallel segments of two DIFFERENT runs standing closer than
    one run's own pen and casing, over a shared stretch longer than that -
    two lines that print as one. Exact overlap is _crossings'; this is the
    near miss, which on paper is the same fault: on a whole-page sheet the
    wall grew wide enough that a rail stood a hair beside another run's
    straight drop into its socket, the two white casings merged."""
    segs = _spans(runs, want)
    return [(a[0], b[0], round(abs(a[1] - b[1]), 2)) for i, a in enumerate(segs) for b in segs[i + 1:]
            if a[0] != b[0] and abs(a[1] - b[1]) < pen
            and a[2] < b[3] - pen and b[2] < a[3] - pen]


def _casing_of(out, run):
    """Every run is drawn twice: a white stroke wider than the run, on the
    very same path, immediately under it."""
    lines = _line_ops(out)
    for i, o in enumerate(lines):
        if i and _same_path(o, run) and abs(o['width'] - run['width']) < 0.05 \
                and o['stroke'] == _c(run['colour']):
            under = lines[i - 1]
            if under['stroke'] == WHITE and _same_path(under, run) \
                    and under['width'] > o['width'] + 1:
                return under
    return None


def _socket_edge(b, sk, s):
    """Where a run lands on its socket: the socket's top under the wall (the
    run comes down into it), its foot over the wall (the run comes up)."""
    return sk['y'] + SOCK * s if b.get('side') == 'top' else sk['y'] - SOCK * s


def _check_runs(half, out=None):
    """Every run leaves its own disc's edge, lands on its socket's edge on
    the wall's side (its top under the wall, its foot over it), is
    two segments where two suffice and four where it must go round the
    wall (one where it is already outside and above its socket), and
    prints over no other run: no two horizontals overlap, no two verticals
    do, no two stand so close their casings merge, and there is not a
    diagonal on the sheet."""
    s = half['scale']
    discs = {d['text']: d for d in half['discs']}
    blocks = {b['title']: b for b in half['blocks']}
    for r in half['runs']:
        d = discs[r['from']]
        b = blocks[r['device']]
        sk = next(x for x in b['sockets'] if x['n'] == r['socket'])
        head = r['points'][0]
        assert abs(math.hypot(head[0] - d['x'], head[1] - d['y']) - d['r']) < 0.6, (
            'a run leaves its own disc, at its edge', r, d)
        tail = r['points'][-1]
        assert abs(tail[0] - sk['x']) < 0.01 and abs(tail[1] - _socket_edge(b, sk, s)) < 0.01, (
            'a run lands on its socket', r, sk)
        shape = _segs(r)
        assert 'x' not in shape, ('the drawing has no diagonals', r)
        shapes = (['v'], ['h', 'v'], ['h', 'v', 'h', 'v'],
                  ['v', 'h', 'v'], ['v', 'h', 'v', 'h', 'v'])
        if r.get('seam') and _seam_lead(r, d, _wall(half)) == 2:
            # out by a seam: one short step off the rim onto the seam first
            assert [shape[0]] + shape in shapes or shape[1:] in shapes \
                or (['h' if shape[0] == 'v' else 'v'] + shape[1:]) in shapes, (r, shape)
            continue
        assert shape in shapes, (r, shape)
        if shape == ['v']:
            assert abs(sk['x'] - d['x']) < STRAIGHT * s + 0.01, (
                'only a run already above its socket drops straight', r, d, sk)
            assert abs(head[0] - sk['x']) < 0.01, ('straight down onto the socket', r, sk)
        elif shape[0] == 'h':
            assert abs(head[1] - d['y']) <= d['r'] + 0.01, ('out at the run OWN row', r, d)
        else:
            assert abs(head[0] - d['x']) <= d['r'] + 0.01, ('out of the run OWN column', r, d)
    assert _crossings(half['runs'], 'h') == [], _crossings(half['runs'], 'h')
    assert _crossings(half['runs'], 'v') == [], _crossings(half['runs'], 'v')
    pen = (RUN_W + CASE_EXTRA) * s
    assert _side_by_side(half['runs'], 'v', pen) == [], ('two runs print as one', _side_by_side(half['runs'], 'v', pen))
    assert _side_by_side(half['runs'], 'h', pen) == [], ('two runs print as one', _side_by_side(half['runs'], 'h', pen))
    if out is not None:
        for r in half['runs']:
            assert _casing_of(out, r), ('every run has a white casing under it', r)


# ---- the wall, and the map's own lettering on it -------------------------
#
# A screen map reaches this sheet as ONE BITMAP: its label discs, its cable
# tags, its gang pills, its multi band and its circuit ruler are pixels
# inside that image and no op in the display list can see them. canvas.js's
# label registry is the only thing that knows where they are - the same
# startLabelProbe() / endLabelProbe() pair tests/test_map_label_collisions.py
# reads - and it records them in the BITMAP'S OWN PIXELS. The bitmap is laid
# at the half's `map.area` at MAP_SCALE offscreen pixels to the page unit, so
# a box converts with  page = area + pixel / MAP_SCALE.

def _wall(half):
    m = half['map']
    return {'x': m['x'], 'y': m['y'], 'w': m['w'], 'h': m['h']}


def _labels(half):
    """The map's own lettering on this half, in the sheet's page units.

    The sheet gives the map NO gutter, so its bitmap is the wall and
    nothing else: the multi band pill and the circuit ruler the map draws
    over the wall's head fall outside it and are clipped away. Ink that
    never reaches the paper cannot be covered, so it is not lettering here.
    """
    a = half['map']['area']
    w, h = a['w'] * MAP_SCALE, a['h'] * MAP_SCALE
    return [{'kind': b['kind'], 'text': b['text'],
             'x': a['x'] + b['x'] / MAP_SCALE, 'y': a['y'] + b['y'] / MAP_SCALE,
             'w': b['w'] / MAP_SCALE, 'h': b['h'] / MAP_SCALE}
            for b in half['labels']
            if b['kind'] != 'wallEdge' and b['x'] + b['w'] > 0 and b['y'] + b['h'] > 0
            and b['x'] < w and b['y'] < h]


def _box_over(a, b, hair):
    return (min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x']) > hair
            and min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y']) > hair)


def _seg_box(a, b, pad):
    return {'x': min(a[0], b[0]) - pad, 'y': min(a[1], b[1]) - pad,
            'w': abs(a[0] - b[0]) + 2 * pad, 'h': abs(a[1] - b[1]) + 2 * pad}


def _own_disc(box, d):
    """The one label a run is allowed to touch: the very disc it leaves."""
    return (box['kind'] == 'disc'
            and abs(box['x'] + box['w'] / 2 - d['x']) < 1.5
            and abs(box['y'] + box['h'] / 2 - d['y']) < 1.5)


def _is_stub(a, b, d, w):
    """The one crossing of the wall a run is allowed: straight off its own
    disc's edge, out to one of the wall's four edges - reaching it, and
    never running past the disc the other way. A run whose middle is
    covered leaves a hair to one side of it, so the line is anywhere on the
    disc rather than exactly through its center."""
    if abs(b[1] - a[1]) < 0.01 and abs(b[0] - a[0]) >= 0.01:      # out at its own row
        if abs(a[1] - d['y']) > d['r'] + 0.01:
            return False
        if b[0] < a[0]:
            return min(a[0], b[0]) <= w['x'] + 0.5 and a[0] <= d['x'] + 0.01
        return max(a[0], b[0]) >= w['x'] + w['w'] - 0.5 and a[0] >= d['x'] - 0.01
    if abs(b[0] - a[0]) < 0.01 and abs(b[1] - a[1]) >= 0.01:      # up or down its column
        if abs(a[0] - d['x']) > d['r'] + 0.01:
            return False
        if b[1] < a[1]:
            return min(a[1], b[1]) <= w['y'] + 0.5 and a[1] <= d['y'] + 0.01
        return max(a[1], b[1]) >= w['y'] + w['h'] - 0.5 and a[1] >= d['y'] - 0.01
    return False


def _seam_lead(r, d, w):
    """How many of a run's first segments are its way out BY A SEAM
    (2026-11-17, "its covering all the signal cables"): a short step off
    its own disc's rim to an edge of the disc's own panel, then along that
    seam - the line between two rows or two columns of panels, never the
    middle of one, where the screen's chain runs - out to the wall's edge.
    0 where the run does not leave that way."""
    if not r.get('seam'):
        return 0
    P, pts = d['panel'], r['points']
    rows = (P['y'], P['y'] + P['h'])
    cols = (P['x'], P['x'] + P['w'])
    E = 0.05
    for n in (1, 2):
        if len(pts) < n + 1:
            break
        a, b = pts[n - 1], pts[n]
        if n == 2:
            h0 = pts[0]
            step = abs(a[0] - h0[0]) + abs(a[1] - h0[1])
            if step > max(P['w'], P['h']) / 2 + 0.5:
                break
        if abs(a[1] - b[1]) < E and any(abs(a[1] - y) < E for y in rows):
            reach = min(a[0], b[0]) <= w['x'] + 0.5 or max(a[0], b[0]) >= w['x'] + w['w'] - 0.5
        elif abs(a[0] - b[0]) < E and any(abs(a[0] - x) < E for x in cols):
            reach = min(a[1], b[1]) <= w['y'] + 0.5 or max(a[1], b[1]) >= w['y'] + w['h'] - 0.5
        else:
            continue
        if reach:
            return n
    return 0


def _through_the_wall(half):
    """Every run segment with ink inside the wall's rectangle but for that
    one stub. This is the fault the user pointed at: a run traveling the
    inside of its own row across the whole wall, and turning down through
    the wall's other rows."""
    s = half['scale']
    w = _wall(half)
    discs = {d['text']: d for d in half['discs']}
    bad = []
    for r in half['runs']:
        d = discs[r['from']]
        lead = _seam_lead(r, d, w)
        for i, (a, b) in enumerate(zip(r['points'], r['points'][1:])):
            if not _box_over(_seg_box(a, b, 0.75 * s), w, 0.5 * s):
                continue
            if i == 0 and _is_stub(a, b, d, w):
                continue
            if i < lead:
                continue
            bad.append('%s: segment %d, (%.0f,%.0f)-(%.0f,%.0f), is inside the wall'
                       % (r['from'], i, a[0], a[1], b[0], b[1]))
    return bad


def _clear_ways_out(half, d):
    """The edges this disc could leave by without a mark on the map's own
    lettering, trying the run a hair to either side of the disc's middle -
    the way the sheet itself does."""
    s = half['scale']
    pad = CASE_PAD * s
    w = _wall(half)
    room = half['room']
    lab = [k for k in _labels(half) if not _own_disc(k, d)]
    out = []
    for edge in ('left', 'right', 'top', 'bottom'):
        for f in (0, 0.45, -0.45, 0.7, -0.7, 0.9, -0.9):
            t = f * d['r']
            q = math.sqrt(max(0.0, d['r'] ** 2 - t ** 2))
            if edge in ('left', 'right'):
                head = (d['x'] - q if edge == 'left' else d['x'] + q, d['y'] + t)
                far = (room['x0'] if edge == 'left' else room['x1'], d['y'] + t)
                gap = abs(head[0] - (w['x'] if edge == 'left' else w['x'] + w['w']))
            else:
                head = (d['x'] + t, d['y'] - q if edge == 'top' else d['y'] + q)
                far = (d['x'] + t, room['y0'] if edge == 'top' else room['y1'])
                gap = abs(head[1] - (w['y'] if edge == 'top' else w['y'] + w['h']))
            box = _seg_box(head, far, pad)
            if not [k for k in lab if _box_over(box, k, 0.5)]:
                out.append((edge, gap))
                break
    return out


def _covers_lettering(half):
    """Every piece of the map's own lettering a run is drawn over - a disc,
    a cable tag, a gang pill, a multi band or a ruler label - with its white
    casing counted, because the casing is what ate the S of "IMAG SR-6"."""
    s = half['scale']
    pad = CASE_PAD * s
    lab = _labels(half)
    discs = {d['text']: d for d in half['discs']}
    bad = []
    for r in half['runs']:
        d = discs[r['from']]
        for i, (a, b) in enumerate(zip(r['points'], r['points'][1:])):
            box = _seg_box(a, b, pad)
            for k in lab:
                if _own_disc(k, d) or not _box_over(box, k, 0.5):
                    continue
                bad.append('%s: segment %d is drawn over the %s "%s"'
                           % (r['from'], i, k['kind'], k['text']))
    return bad


def _own_edge_first(half, d, side):
    """Whether a disc stands on its box's own edge (2026-10-18): no further
    from it than from its nearer side, or than its own diameter. Such a run
    leaves by that edge when that way is clear - out that way it is on its
    way to its box whatever the wall's width, so a corner run no longer
    holds the wall to the width of the row of boxes."""
    w = _wall(half)
    sides = min((d['x'] - d['r']) - w['x'], (w['x'] + w['w']) - (d['x'] + d['r']))
    own = (d['y'] - d['r']) - w['y'] if side == 'top' else (w['y'] + w['h']) - (d['y'] + d['r'])
    return own <= max(sides, 2 * d['r']) + 0.01


def _dearer_way_out(half):
    """A run leaves by an edge the map left CLEAR: by its box's own edge
    where its disc stands on that edge, else the nearer SIDE by preference,
    because a run beside the wall reads best and it is the drawing that was
    approved; the far end only where both sides are blocked."""
    discs = {d['text']: d for d in half['discs']}
    blocks = {b['title']: b for b in half['blocks']}
    bad = []
    for r in half['runs']:
        d = discs[r['from']]
        if _seam_lead(r, d, _wall(half)):
            continue                       # out by a seam: its own rule, below
        clear = _clear_ways_out(half, d)
        if not clear:
            continue                       # boxed in; the cheapest way stands
        a, b = r['points'][0], r['points'][1]
        took = ('left' if b[0] < a[0] else 'right') if abs(a[1] - b[1]) < 0.01 \
            else ('top' if b[1] < a[1] else 'bottom')
        if took not in [e for e, _g in clear]:
            bad.append('%s leaves by its %s, which the map had written on' % (r['from'], took))
            continue
        side = blocks[r['device']]['side']
        first = _own_edge_first(half, d, side) and side in [e for e, _g in clear]
        if first:
            if took != side:
                bad.append('%s leaves by its %s with its box\'s own edge clear' % (r['from'], took))
            continue
        if took == side:
            continue
        sides = [(e, g) for e, g in clear if e in ('left', 'right')]
        if sides and took not in ('left', 'right'):
            bad.append('%s leaves over the wall with its %s side clear' % (r['from'], sides[0][0]))
        elif sides and min(g for _e, g in sides) < dict(sides)[took] - 0.5:
            bad.append('%s leaves by the far side with the near one clear' % r['from'])
    return bad


def _strays_round_the_wall(half):
    """Every run that crosses or goes round the wall to reach a box standing
    on the side its own disc is already on - the long way the owner saw on a
    power sheet whose circuits all start on the wall's top row and whose
    breakouts stood under it: "it makes more sense to put the breakouts up
    top right?" (2026-10-18). A run to a box over the wall from a disc in the
    wall's upper half never passes the wall's foot, and the mirror; and no
    run has any ink inside the wall but its one stub."""
    m = _wall(half)
    blocks = {b['title']: b for b in half['blocks']}
    discs = {d['text']: d for d in half['discs']}
    bad = list(_through_the_wall(half))
    for r in half['runs']:
        b, d = blocks[r['device']], discs[r['from']]
        upper = d['y'] < m['y'] + m['h'] / 2
        if b['side'] == 'top' and upper and any(p[1] > m['y'] + m['h'] + 0.5 for p in r['points']):
            bad.append('%s goes under the wall to a box over it' % r['from'])
        if b['side'] == 'bottom' and not upper and any(p[1] < m['y'] - 0.5 for p in r['points']):
            bad.append('%s goes over the wall to a box under it' % r['from'])
    return bad


def _check_off_the_wall(half):
    """The whole of the new rule on one half, so one failure names every
    fault on it."""
    bad = _through_the_wall(half) + _covers_lettering(half) + _dearer_way_out(half)
    assert not bad, '\n'.join(['', 'the %s half:' % half['side']] + ['  ' + b for b in bad])



def _crossings_between_devices(runs):
    """Every place a run crosses a run of a DIFFERENT breakout or card: a
    vertical segment and a horizontal one meeting strictly inside both. A
    fan's crossings with itself are not counted - two runs into the same
    breakout, leaving top to bottom onto sockets numbered left to right,
    cannot all avoid each other."""
    def segs(r):
        p = r['points']
        return [(p[i], p[i + 1]) for i in range(len(p) - 1)]
    out = []
    for i in range(len(runs)):
        for k in range(i + 1, len(runs)):
            if runs[i].get('device') == runs[k].get('device'):
                continue
            for a in segs(runs[i]):
                for b in segs(runs[k]):
                    av = abs(a[0][0] - a[1][0]) < 1e-6
                    bv = abs(b[0][0] - b[1][0]) < 1e-6
                    if av == bv:
                        continue
                    v, h = (a, b) if av else (b, a)
                    vx = v[0][0]
                    vy0, vy1 = sorted((v[0][1], v[1][1]))
                    hy = h[0][1]
                    hx0, hx1 = sorted((h[0][0], h[1][0]))
                    if hx0 + .5 < vx < hx1 - .5 and vy0 + .5 < hy < vy1 - .5:
                        out.append((runs[i].get('from'), runs[k].get('from'), round(vx), round(hy)))
    return out

def _check_blocks(half, box_h=BOX_H):
    """The blocks are flat units spread across the width, each over or under
    the wall - on the side its own points are on - never on the wall or on
    another, their sockets in a row inside them on the wall's side and the
    name on the far side of the numbers."""
    s = half['scale']
    m = half['map']
    for b in half['blocks']:
        assert abs(b['h'] - box_h * s) < 0.01, b
        assert not _overlap(b, {'x': m['x'], 'y': m['y'], 'w': m['w'], 'h': m['h']}), (
            'a block never sits over the wall', b, m)
        assert b['side'] in ('top', 'bottom'), b
        if b['side'] == 'top':
            assert b['y'] + b['h'] <= m['y'] + 0.01, ('a block over the wall stands over it', b, m)
        else:
            assert b['y'] >= m['y'] + m['h'] - 0.01, ('a block under the wall stands under it', b, m)
        # A run comes into its socket from the wall's side, so the unit's
        # name goes on the FAR side of the row of numbers - on the line the
        # run crosses, its white casing ate the letters, and on the printer
        # sheet it took the very digit that tells SR3 from SR1.
        assert TITLE_DY > SOCKET_DY + SOCK, (TITLE_DY, SOCKET_DY, SOCK)
        assert NOTE_DY < SOCKET_DY - SOCK, (NOTE_DY, SOCKET_DY, SOCK)
        assert TITLE_DY < BOX_H, (TITLE_DY, BOX_H)
        for sk in b['sockets']:
            assert b['x'] < sk['x'] < b['x'] + b['w'], (sk, b)
            want = b['y'] + b['h'] - SOCKET_DY * s if b['side'] == 'top' else b['y'] + SOCKET_DY * s
            assert abs(sk['y'] - want) < 0.01, (sk, b)
            assert abs(sk['r'] - SOCK * s) < 0.01, sk
        if b['side'] == 'top':
            assert b['titleY'] < min(sk['y'] - sk['r'] for sk in b['sockets']), ('the name over the numbers', b)
        else:
            assert b['titleY'] > max(sk['y'] + sk['r'] for sk in b['sockets']), ('the name under the numbers', b)
    for i, a in enumerate(half['blocks']):
        for b in half['blocks'][i + 1:]:
            assert not _overlap(a, b), ('two blocks overprint', a, b)
    for b in half['blocks']:
        lean = _lean(half, b)
        if lean is not None and abs(lean) > 0.02 * m['h']:
            assert b['side'] == ('top' if lean < 0 else 'bottom'), (
                'a block stands on the side of the wall its own points are on', b['title'], b['side'], lean)


def _lean(half, b):
    """Where a block's own points stand on the wall: the mean, over the
    discs its runs leave, of (distance to the wall's top - distance to its
    foot) - negative nearer the top, positive nearer the foot, None for a
    block no run on the sheet reaches."""
    m = half['map']
    discs = {d['text']: d for d in half['discs']}
    ys = [discs[r['from']]['y'] for r in half['runs'] if r['device'] == b['title']]
    if not ys:
        return None
    return sum((y - m['y']) - (m['y'] + m['h'] - y) for y in ys) / len(ys)


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(500)
    ids = pg.evaluate(SEED_JS)
    pg.wait_for_timeout(1200)
    ids['errors'] = errors
    yield pg, ids
    context.close()


# The sheet, its record, and - so "the discs are white with a black rim on
# the printer page" is a reading and not a hope - the painted pixel at
# every disc's center and on its rim.
WIRING_JS = """([opts, title]) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const idx = plan.findIndex(p => p.title === title);
    if (idx < 0) return { missing: title, plan: plan.map(p => p.title) };
    const r = app.renderBinderPage(opts, idx);
    const c = r.canvas, ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let coloured = 0;
    for (let i = 0; i < d.length; i += 4 * 61) {
        const R = d[i], G = d[i + 1], B = d[i + 2];
        if (Math.abs(R - G) > 10 || Math.abs(G - B) > 10 || Math.abs(R - B) > 10) coloured++;
    }
    const S = c.width / (r.record ? r.record.width : c.width);
    const at = (x, y) => { const p = ctx.getImageData(Math.round(x * S), Math.round(y * S), 1, 1).data;
                           return Math.min(p[0], p[1], p[2]); };
    // the darkest pixel on a ring of radius f * r, all the way round
    const ring = (k, f) => { let dark = 255;
        for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2;
            dark = Math.min(dark, at(k.x + k.r * f * Math.cos(a), k.y + k.r * f * Math.sin(a))); }
        return dark; };
    const discPixels = (r.wiring ? r.wiring.halves : []).map(h => h.discs.map(k => ({
        text: k.text, middle: at(k.x, k.y),
        rim: Math.min(ring(k, 0.97), ring(k, 1.0), ring(k, 1.03)) })));
    return { texts: r.texts, wiring: r.wiring, bubble: r.bubble, page: r.page, plates: r.plates,
             plan: plan.map(p => [p.kind, p.number, p.title, p.view]),
             coloured, width: c.width, height: c.height, discPixels,
             ops: r.record.ops.map(o => o.op === 'line'
                    ? { op: 'line', n: o.points.length, width: o.width, dash: o.dash,
                        stroke: o.stroke, points: o.points }
                    : o.op === 'image' ? { op: 'image', x: o.x, y: o.y, w: o.w, h: o.h }
                    : { op: o.op }) };
}"""


# One sheet of the set as a PDF, through the same export route the app
# uses - for LRD_BINDER_PDF_DIR, so the sheet can be looked at (pdftoppm).
_PDF_JS = """async ([opts, title]) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const idx = plan.findIndex(p => p.title === title);
    if (idx < 0) return { status: 0, missing: title };
    const pages = app.renderBinderPages(opts, { bitmaps: false }).slice(idx, idx + 1);
    const resp = await fetch('/api/export/pdf-from-pages', { method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ project_name: app.project.name, pages }) });
    const buf = new Uint8Array(await resp.arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { status: resp.status, b64: btoa(bin) };
}"""


# The same sheet, rendered with canvas.js's label registry running, so what
# the map wrote is readable beside what the sheet drew. A wiring sheet
# paints its one map, and r.render() is called once per map - so a mark
# taken at each call keeps the map's boxes apart from anything else.
PROBE_JS = """([opts, title]) => {
    const app = window.app, r = window.canvasRenderer;
    const plan = app.planBinder(opts);
    const idx = plan.findIndex(p => p.title === title);
    if (idx < 0) return { missing: title, plan: plan.map(p => p.title) };
    const marks = [];
    const render = r.render;
    r.startLabelProbe();
    // one mark per half: the render each map is read off. A split map's
    // two stage passes (app-binder.js _bSplitMapPair) run with the probe
    // put aside, so they leave no mark and add no boxes.
    r.render = function (...a) {
        if (r.labelProbe) marks.push(r.labelProbe.length);
        return render.apply(this, a);
    };
    let res = null, boxes = [];
    try { res = app.renderBinderPage(opts, idx); }
    finally { r.render = render; boxes = r.endLabelProbe() || []; }
    const halves = (res.wiring && res.wiring.halves) || [];
    return { halves: halves.map((h, k) => ({ ...h,
        labels: boxes.slice(marks[k] == null ? 0 : marks[k],
                            marks[k + 1] == null ? boxes.length : marks[k + 1]) })) };
}"""


LOAD_JS = replaces_show("""async (project) => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    await j('PUT', '/api/project', project);
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('wiring_smoke');
    app.selectLayer(app.project.layers.find(l => (l.type || 'screen') === 'screen'));
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
}""")


def _sheet(pg, opts, title):
    out = pg.evaluate(WIRING_JS, [opts, title])
    assert 'missing' not in out, out
    return out


def _probe(pg, opts, title):
    """One wiring sheet's halves, each with the map's own label boxes on
    it. The registry must have reached its map, and every disc the sheet
    logged must be a disc the map really drew - which is also the check
    that the pixels-to-page-units conversion above is the right one."""
    out = pg.evaluate(PROBE_JS, [opts, title])
    assert 'missing' not in out, out
    halves = out['halves']
    assert halves, out
    for h in halves:
        assert [b for b in h['labels'] if b['kind'] == 'wallEdge'], (
            'the label registry never reached the %s half of %s' % (h['side'], title))
        lab = _labels(h)
        for d in h['discs']:
            assert [k for k in lab if _own_disc(k, d)], (
                'the sheet says there is a disc the map never drew', title, h['side'], d)
    return halves


def _half(out, side):
    halves = [h for h in out['wiring']['halves'] if h['side'] == side]
    assert len(halves) == 1, out['wiring']
    return halves[0]


def _rules_across(out):
    """Every straight horizontal line that spans the drawing area from edge
    to edge - the rule that used to divide signal from power."""
    bad = []
    for o in _line_ops(out):
        if o['n'] != 2:
            continue
        (x0, y0), (x1, y1) = o['points'][0], o['points'][1]
        if abs(y0 - y1) < 0.01 and min(x0, x1) <= DA['x'] + 0.5 and max(x0, x1) >= DA['x'] + DA['w'] - 0.5:
            bad.append(o)
    return bad


def _one_side(out, side):
    """A wiring sheet is ONE side on the whole drawing area: one entry in
    the plan's halves and in the log, one map image, the side's own flag
    alone in `sides`, no rule across the area, and no SIGNAL / POWER head
    repeating the sheet's own title - and never the word "signal" at all:
    the user calls it data. The side is given the drawing area whole, less
    the view bubble's room at its foot - not half of it."""
    page = out['page']
    assert page['kind'] == 'wiring' and page['layout'] == 'wiring' and page['cols'] == 1, page
    assert page['sides'] == {'power': side == 'power', 'data': side == 'signal'}, page['sides']
    assert [h['side'] for h in page['halves']] == [side], page['halves']
    halves = out['wiring']['halves']
    assert [h['side'] for h in halves] == [side], [h['side'] for h in halves]
    # (and the screen's name plate, where it is on: a small image of its
    # own laid last, inside the wall's - app-binder.js _bLayPlates)
    imgs = [o for o in out['ops'] if o['op'] == 'image']
    plates = out['plates'] or []
    walls = [o for o in imgs if not any(all(abs(o[k] - q[k]) < 0.05 for k in 'xywh') for q in plates)]
    assert len(walls) == 1, 'one wall on the sheet'
    assert len(imgs) == 1 + len(plates) and imgs[0] is walls[0], (imgs, plates)
    assert _rules_across(out) == [], ('a wiring sheet has no dividing rule', _rules_across(out))
    assert 'SIGNAL' not in out['texts'] and 'POWER' not in out['texts'], 'no head over the drawing'
    assert not [t for t in out['texts'] if re.search(r'\bsignal\b', t, re.I)], out['texts']
    h = halves[0]
    a = h['area']
    assert (a['x'], a['y'], a['w']) == (DA['x'], DA['y'], DA['w']), (a, DA)
    assert abs(a['h'] - (DA['h'] - BUBBLE_H - STAGE_H)) < 0.01, (a, DA)
    return h


def _fills_its_room(h):
    """The wall is sized by the room it is given and nothing else: it
    reaches that room's full height or its full width - or the zoom cap
    every map in the binder shares. A cap carried over from the half-page
    sheet would leave it short of all three."""
    m, room = h['map'], h['wallRoom']
    return (abs(m['h'] - room['h']) < 1.0 or abs(m['w'] - room['w']) < 1.0
            or m['zoom'] >= MAP_ZOOM_CAP - 0.01)


def _socket(block, n):
    return next(s for s in block['sockets'] if s['n'] == n)


def _drop_pdf(pg, opts, title, name):
    out_dir = os.environ.get('LRD_BINDER_PDF_DIR')
    if not out_dir:
        return
    pdf = pg.evaluate(_PDF_JS, [opts, title])
    assert pdf['status'] == 200, pdf['status']
    with open(os.path.join(out_dir, name), 'wb') as fh:
        fh.write(base64.b64decode(pdf['b64']))


def test_each_side_is_a_sheet_behind_its_own_map_and_runs_its_port_and_its_circuits(page):
    """WALL-A (4 x 3, one port on card SR's socket 1 - no unit, no backup -
    two circuits on SR1 at 125'): four sheets, grouped by system - 2.5
    WALL-A · POWER, 2.6 WALL-A · POWER WIRING right behind it, 2.7 WALL-A ·
    DATA, 2.8 WALL-A · DATA WIRING right behind that - views 6 to 9, after
    CENTER's four (alphabetical, the SR Beach group sorted in, 2026-11-08).

    Each wiring sheet is ONE side on the whole drawing area: no rule, no
    SIGNAL / POWER head, one wall. DATA WIRING: the wall's own disc "SR-1"
    (no tag of ours over it), one CARD block "H9 SR · H_16xRJ45+2xfiber"
    with 16 sockets - socket 1 green, the rest gray rings - and one run from
    the disc onto socket 1, cased in white. POWER WIRING: two orange discs,
    one BREAKOUT block "SR1 · Multi 208 TRUE1 breakout · 125'" with six sockets, 1
    and 2 orange, and two runs. The wall is sized by the room the sheet
    gives it, which is the whole page's; the printer sheets have no
    color."""
    pg, ids = page
    opts = json.loads(_SHOW_JSON)
    pw = _sheet(pg, opts, 'WALL-A - Power Wiring')
    dw = _sheet(pg, opts, 'WALL-A - Data Wiring')
    assert pw['plan'][0] == ['overview', '1.1', 'Overview', 1]
    assert pw['plan'][1][:3] == ['facts', '1.2', 'Facts']
    assert pw['plan'][6:10] == [['power', '2.5', 'WALL-A - Power - Front View', 6], ['wiring', '2.6', 'WALL-A - Power Wiring', 7],
                               ['data', '2.7', 'WALL-A - Data - Front View', 8], ['wiring', '2.8', 'WALL-A - Data Wiring', 9]]
    for out, sheet_title, number, view in ((pw, 'WALL-A · POWER WIRING · FRONT VIEW', '2.6', 7),
                                           (dw, 'WALL-A · DATA WIRING · FRONT VIEW', '2.8', 9)):
        assert out['width'] == W * SCALE and out['height'] == H * SCALE
        _title_block(out['texts'], sheet_title, number)
        assert out['page']['view'] == view and out['page']['sheetTitle'] == sheet_title
        assert out['bubble']['number'] == view and out['bubble']['name'] == sheet_title
    pwr = _one_side(pw, 'power')
    sig = _one_side(dw, 'signal')
    # the prototype's page carried across at K = the drawing area's width / 1000
    for h in (sig, pwr):
        assert abs(h['scale'] - K) < 0.001, h['scale']
        assert _fills_its_room(h), ('the wall is sized by its room', h['map'], h['wallRoom'])
        # and that room is the whole page's: taller than the half it had
        assert h['wallRoom']['h'] > (DA['h'] - BUBBLE_H) / 2, (h['wallRoom'], DA)
    # the data side: the wall's own disc is the origin
    assert [(d['text'], d['kind'], d['placed']) for d in sig['discs']] == [('SR-1', 'primary', True)]
    disc = sig['discs'][0]
    m = sig['map']
    p = disc['panel']
    assert abs(disc['x'] - (p['x'] + p['w'] / 2)) <= p['w'] / 2 + 0.01, (disc, p)
    assert abs(disc['y'] - (p['y'] + p['h'] / 2)) <= p['h'] / 2 + 0.01, (disc, p)
    assert m['x'] <= disc['x'] <= m['x'] + m['w'] / 4, (disc, m)      # the first column
    assert m['y'] <= disc['y'] <= m['y'] + m['h'] / 4, (disc, m)      # the top row
    assert [b['title'] for b in sig['blocks']] == ['H9 SR · H_16xRJ45+2xfiber']
    card = sig['blocks'][0]
    assert [s['n'] for s in card['sockets']] == list(range(1, 17))
    assert [s['state'] for s in card['sockets']] == ['primary'] + ['free'] * 15
    assert [(w['from'], w['device'], w['socket'], w['kind']) for w in sig['runs']] == \
        [('SR-1', 'H9 SR · H_16xRJ45+2xfiber', 1, 'primary')]
    _check_runs(sig, dw)
    _check_blocks(sig)
    run = sig['runs'][0]
    assert _c(run['colour']) == GREEN and run['dash'] == []
    assert abs(run['width'] - RUN_W * sig['scale']) < 0.01
    assert abs(_casing_of(dw, run)['width'] - (RUN_W + CASE_EXTRA) * sig['scale']) < 0.05
    # SR-1 starts on the wall's top row, so its card stands OVER the wall,
    # the lanes' gap above the wall's head
    assert card['side'] == 'top' and card['y'] + card['h'] < m['y'], (card, m)
    assert abs(m['y'] - (card['y'] + card['h']) - sig['gap']['top']) < 0.01, (card, m, sig['gap'])
    # the power side
    assert [(d['text'], d['kind']) for d in pwr['discs']] == [('SR1-1', 'power'), ('SR1-2', 'power')]
    assert [b['title'] for b in pwr['blocks']] == ["SR1 · Multi 208 TRUE1 breakout · 125'"]
    bk = pwr['blocks'][0]
    assert [(s['n'], s['state'], s['note']) for s in bk['sockets']] == \
        [(1, 'power', None), (2, 'power', None), (3, 'free', None), (4, 'free', None),
         (5, 'free', None), (6, 'free', None)]
    assert [(w['from'], w['socket']) for w in pwr['runs']] == [('SR1-1', 1), ('SR1-2', 2)]
    # a hue per breakout: the one multi takes the first
    assert all(_c(w['colour']) == HUES[0] and w['dash'] == [] for w in pwr['runs'])
    _check_runs(pwr, pw)
    _check_blocks(pwr)
    for out, h in ((dw, sig), (pw, pwr)):
        # everything in the drawing area, the wall the one image
        for r in h['blocks']:
            assert _inside(r, DA), (h['side'], r)
        assert _inside(h['map']['area'], DA), h['map']
        img = [o for o in out['ops'] if o['op'] == 'image'][0]
        assert all(abs(img[k] - h['map']['area'][k]) < 0.01 for k in 'xywh'), (img, h['map']['area'])
        bubble = out['bubble']
        assert bubble['y'] - bubble['r'] >= max(b['y'] + b['h'] for b in h['blocks']) \
            and bubble['y'] + bubble['r'] <= DA['y'] + DA['h'] + 1
        # every socket a polyline circle, never the bubble's 37 points
        assert len([o for o in out['ops'] if o['op'] == 'line' and o['n'] == 37]) == 1
        # no sheet word is "box", "tail" or the generic breakout
        texts = out['texts']
        assert not [t for t in texts if BOX_WORD.search(t) and 'breakout box' not in t.lower()], texts
        assert not _generic_breakout(texts), _generic_breakout(texts)
        assert not [t for t in texts if re.search(r'\btails?\b', t.lower())], texts
    # the printer sheets: no color, black runs
    pr = {**opts, 'palette': 'printer'}
    ppw, pdw = _sheet(pg, pr, 'WALL-A - Power Wiring'), _sheet(pg, pr, 'WALL-A - Data Wiring')
    assert ppw['coloured'] == 0 and pdw['coloured'] == 0
    psig, ppwr = _one_side(pdw, 'signal'), _one_side(ppw, 'power')
    assert all(_c(w['colour']) == INK for w in psig['runs'] + ppwr['runs'])
    assert ids['errors'] == []


def test_a_return_lands_on_its_own_block_and_a_unit_replaces_the_card(page):
    """"one per cvt including backups": a CVT4K-S on card SR delivers WALL-A's
    port, a second card (its 1:1 partner) carries its return through its own
    CVT4K-S named BK. The signal half then has TWO discs - the primary
    "SR-1" on the run's FIRST PANEL, the return "BK-1" on its LAST - and
    TWO blocks, "CVT4K-S SR · SR · OPT 1-2" with socket 1 green and
    "CVT4K-S BK · Card 2 · OPT 1-2" with socket 1 red; two runs, the
    return's red and dashed - finely dashed into a hollow socket on the
    printer sheet."""
    pg, ids = page
    setup = pg.evaluate("""async (ids) => {
        const app = window.app;
        const j = (method, url, body) => fetch(url, {method,
            headers: {'Content-Type': 'application/json'},
            body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
        let st = await j('POST', `/api/processors/${ids.procId}/cards/${ids.cardId}/cvts`, {deviceId: 'novastar-cvt4k-s', pair: false});
        const boxId = st.processors[0].slots[0].card.cvts[0].id;
        await j('PUT', `/api/processors/${ids.procId}/cvts/${boxId}`, {name: 'SR'});
        st = await j('PUT', `/api/processors/${ids.procId}/slots/1`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
        const backupId = st.processors[0].slots[1].card.id;
        st = await j('POST', `/api/processors/${ids.procId}/cards/${backupId}/cvts`, {deviceId: 'novastar-cvt4k-s', pair: false});
        const backupBox = st.processors[0].slots[1].card.cvts[0].id;
        await j('PUT', `/api/processors/${ids.procId}/cvts/${backupBox}`, {name: 'BK'});
        await j('PUT', `/api/processors/${ids.procId}`, {redundancy: true});
        await j('PUT', `/api/processors/${ids.procId}/cards/${ids.cardId}`, {backupCardId: backupId});
        await app.refreshProcessors(); await app.refreshPortAssignment(); app.renderLayers();
        return { boxId, backupId, backupBox };
    }""", ids)
    try:
        out = _sheet(pg, json.loads(_SHOW_JSON), 'WALL-A - Data Wiring')
        sig = _half(out, 'signal')
        assert [(d['text'], d['kind']) for d in sig['discs']] == [('SR-1', 'primary'), ('BK-1', 'return')], sig['discs']
        m = sig['map']
        first, last = sig['discs']
        assert first['x'] < m['x'] + m['w'] / 4 and last['x'] > m['x'] + m['w'] * 3 / 4, (first, last, m)
        # each on the very panel its run begins / ends on, and the run of a
        # 4 x 3 wall ends on the bottom row: the return's disc is lower
        assert last['y'] > first['y'], (first, last)
        assert [b['title'] for b in sig['blocks']] == ['CVT4K-S SR · SR · OPT 1-2', 'CVT4K-S BK · Card 2 · OPT 1-2'], sig['blocks']
        a, b = sig['blocks']
        assert len(a['sockets']) == 16 and len(b['sockets']) == 16
        assert [s['state'] for s in a['sockets']] == ['primary'] + ['free'] * 15
        assert [s['state'] for s in b['sockets']] == ['return'] + ['free'] * 15
        assert [(w['from'], w['device'], w['socket'], w['kind'], _c(w['colour'])) for w in sig['runs']] == [
            ('SR-1', 'CVT4K-S SR · SR · OPT 1-2', 1, 'primary', GREEN),
            ('BK-1', 'CVT4K-S BK · Card 2 · OPT 1-2', 1, 'return', RED)]
        s = sig['scale']
        assert [len(w['dash']) for w in sig['runs']] == [0, 2]
        assert [round(v / s, 2) for v in sig['runs'][1]['dash']] == RETURN_DASH
        _check_runs(sig, out)
        _check_blocks(sig)
        # A MIXED SHEET: the primary starts on the top row, so its unit
        # stands over the wall; the return ends on the bottom row, so its
        # unit stands under it - each on its own side, and neither run
        # crosses the wall to reach its unit. They keep the places across the
        # width the one row gave them, spread over the width the half has.
        assert a['side'] == 'top' and b['side'] == 'bottom', (a, b)
        assert a['y'] + a['h'] <= m['y'] and b['y'] >= m['y'] + m['h'], (a, b, m)
        assert _strays_round_the_wall(sig) == [], _strays_round_the_wall(sig)
        assert a['x'] + a['w'] < b['x']
        assert abs(a['x'] - (DA['x'] + MARGIN * s)) < 0.5, (a, s)
        assert abs((b['x'] + b['w']) - (DA['x'] + (PROTO_W - MARGIN) * s)) < 0.5, (b, s)
        assert not [t for t in out['texts'] if BOX_WORD.search(t) and 'breakout box' not in t.lower()]
        printer = _sheet(pg, {**json.loads(_SHOW_JSON), 'palette': 'printer'}, 'WALL-A - Data Wiring')
        psig = _half(printer, 'signal')
        assert [_c(w['colour']) for w in psig['runs']] == [INK, INK]
        assert [len(w['dash']) for w in psig['runs']] == [0, 2]
        assert [round(v / psig['scale'], 2) for v in psig['runs'][1]['dash']] == PRINTER_RETURN_DASH
        # a primary lands in a filled socket, a return in a hollow one
        pa, pb = psig['blocks']
        assert _c(_socket(pa, 1)['fill']) == INK and _c(_socket(pb, 1)['fill']) == WHITE
        assert _c(_socket(pb, 1)['rim']) == INK
        assert printer['coloured'] == 0
    finally:
        pg.evaluate("""async ([ids, s]) => {
            const app = window.app;
            const j = (method, url, body) => fetch(url, {method,
                headers: {'Content-Type': 'application/json'},
                body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
            await j('PUT', `/api/processors/${ids.procId}/cards/${ids.cardId}`, {backupCardId: null});
            await j('PUT', `/api/processors/${ids.procId}`, {redundancy: false});
            await j('DELETE', `/api/processors/${ids.procId}/cvts/${s.backupBox}`);
            await j('DELETE', `/api/processors/${ids.procId}/cvts/${s.boxId}`);
            await app.refreshProcessors(); await app.refreshPortAssignment(); app.renderLayers();
        }""", [ids, setup])
    after = _half(_sheet(pg, json.loads(_SHOW_JSON), 'WALL-A - Data Wiring'), 'signal')
    assert [b['title'] for b in after['blocks']] == ['H9 SR · H_16xRJ45+2xfiber']
    assert ids['errors'] == []


def test_a_shared_multi_shows_the_other_screens_circuits_against_its_socket(page):
    """WALL-B's multi moved onto SR's number 1 - the multi WALL-A is on: on
    WALL-A's sheet the SR1 breakout shows WALL-B's circuits as unfilled
    sockets with "WALL-B" printed against them (the hover text, on paper),
    WALL-A's own in the breakout's hue; on WALL-B's sheet the mirror. A
    note earns its place only where it says something the socket number
    does not, so WALL-A's own sockets carry none."""
    pg, ids = page
    pg.evaluate("""(ids) => {
        const app = window.app;
        const b = app.project.layers.find(l => l.id === ids.b);
        app.setSocaNumber(b, 1, 1);
        app._circuitTailCache = null;
        app.renderLayers();
    }""", ids)
    try:
        out = _sheet(pg, json.loads(_SHOW_JSON), 'WALL-A - Power Wiring')
        a_side = _half(out, 'power')
        assert len(a_side['blocks']) == 1 and a_side['blocks'][0]['title'].startswith('SR1 · Multi 208 TRUE1 breakout'), a_side['blocks']
        socks = a_side['blocks'][0]['sockets']
        mine = [s['n'] for s in socks if s['state'] == 'power']
        theirs = [(s['n'], s['note']) for s in socks if s['state'] == 'other']
        assert len(mine) == 2 and len(theirs) == 2 and all(n == 'WALL-B' for _k, n in theirs), socks
        assert not set(mine) & {k for k, _n in theirs}
        assert [s['note'] for s in socks if s['state'] == 'power'] == [None, None], socks
        assert [s['n'] for s in socks if s['state'] == 'free'] == sorted(set(range(1, 7)) - set(mine) - {k for k, _n in theirs})
        assert 'WALL-B' in out['texts']
        b_side = _half(_sheet(pg, json.loads(_SHOW_JSON), 'WALL-B - Power Wiring'), 'power')
        bsocks = b_side['blocks'][0]['sockets']
        assert sorted(s['n'] for s in bsocks if s['state'] == 'power') == sorted(k for k, _n in theirs)
        assert [(s['n'], s['note']) for s in bsocks if s['state'] == 'other'] == [(n, 'WALL-A') for n in mine]
    finally:
        pg.evaluate("""(ids) => {
            const app = window.app;
            const b = app.project.layers.find(l => l.id === ids.b);
            app.setSocaNumber(b, 1, 2);
            app._circuitTailCache = null;
            app.renderLayers();
        }""", ids)
    restored = _half(_sheet(pg, json.loads(_SHOW_JSON), 'WALL-A - Power Wiring'), 'power')
    assert [s['state'] for s in restored['blocks'][0]['sockets']] == ['power', 'power', 'free', 'free', 'free', 'free']
    assert ids['errors'] == []


def test_the_wiring_tick_takes_both_sheets_and_they_follow_the_maps_choice(page):
    """The dialog's "Wiring" checkbox - the id it always had, so a saved
    preference still reads - is on by default and stays on for a
    single-screen scope. Off, BOTH wiring sheets go and nothing else does:
    the rest of the set is the same sheets in the same order, the numbering
    closed up. On, each screen runs POWER, POWER WIRING, DATA, DATA WIRING,
    numbered one after the other. The Maps choice takes a wiring sheet with
    its map: Power alone has no Data Wiring sheet, Data alone no Power
    Wiring sheet - and the sheet that stays is the same sheet. A screen with
    no circuits has no Power sheet and so no Power Wiring sheet; a screen
    with no ports, no Data Wiring sheet."""
    pg, ids = page
    out = pg.evaluate("""(o) => {
        const app = window.app;
        document.getElementById('export-format').value = 'binder';
        document.getElementById('export-format').dispatchEvent(new Event('change'));
        const tick = document.getElementById('export-binder-wiring');
        const label = tick.closest('label');
        const dflt = { checked: tick.checked, read: app.readBinderOptions().wiring,
                       text: label.textContent.trim(), tip: label.getAttribute('data-tooltip') || '' };
        tick.checked = false;
        const off = app.readBinderOptions().wiring;
        tick.checked = true;
        const scope = document.getElementById('export-binder-scope');
        scope.value = [...scope.options].find(x => x.value.startsWith('screen:')).value;
        scope.dispatchEvent(new Event('change'));
        const single = { wiring: document.getElementById('export-binder-wiring').checked,
                         cover: document.getElementById('export-binder-cover').checked };
        scope.value = 'show'; scope.dispatchEvent(new Event('change'));
        document.getElementById('export-cancel').click();
        const plan = (opts) => app.planBinder(opts).map(p => [p.kind, p.number, p.title, p.view]);
        const contents = (opts) => {
            const t = app.renderBinderPage(opts, 0).texts;
            const c = t.indexOf('CONTENTS');
            return t.slice(c + 3);
        };
        // a screen that has only one side: WALL-B with no circuits, CENTER
        // with no ports
        const hasPower = app._bHasPower, hasData = app._bHasData;
        app._bHasPower = function (layer, scr) { return String(layer.id) !== String(o.__b) && hasPower.call(this, layer, scr); };
        app._bHasData = function (layer, scr) { return String(layer.id) !== String(o.__c) && hasData.call(this, layer, scr); };
        let oneSided;
        try { oneSided = plan(o); } finally { app._bHasPower = hasPower; app._bHasData = hasData; }
        return { dflt, off, single, oneSided,
                 both: plan(o),
                 without: plan({ ...o, wiring: false }), contentsWithout: contents({ ...o, wiring: false }),
                 power: plan({ ...o, sides: { power: true, data: false } }),
                 data: plan({ ...o, sides: { power: false, data: true } }),
                 powerSides: app.planBinder({ ...o, sides: { power: true, data: false } }).filter(p => p.kind === 'wiring').map(p => p.sides),
                 dataSides: app.planBinder({ ...o, sides: { power: false, data: true } }).filter(p => p.kind === 'wiring').map(p => p.sides) };
    }""", {**json.loads(_SHOW_JSON), '__b': ids['b'], '__c': ids['c']})
    assert out['dflt']['checked'] is True and out['dflt']['read'] is True
    assert out['dflt']['text'] == 'Wiring', out['dflt']
    assert not re.search(r'signal', out['dflt']['tip'], re.I), out['dflt']['tip']
    assert out['off'] is False
    assert out['single'] == {'wiring': True, 'cover': False}

    def numbered(plan):
        """Series 2 numbered 2.1, 2.2, ... with no gap, views 1..n with no gap."""
        twos = [p[1] for p in plan if p[1].startswith('2.')]
        assert twos == ['2.%d' % (i + 1) for i in range(len(twos))], twos
        views = [p[3] for p in plan if p[3] is not None]
        assert views == list(range(1, len(views) + 1)), views

    both = out['both']
    numbered(both)
    for name in ('WALL-A', 'WALL-B', 'CENTER'):
        mine = [(p[0], p[2]) for p in both if p[2].startswith(name + ' - ')]
        assert mine == [('power', name + ' - Power - Front View'), ('wiring', name + ' - Power Wiring'),
                        ('data', name + ' - Data - Front View'), ('wiring', name + ' - Data Wiring')], mine
        at = [i for i, p in enumerate(both) if p[2].startswith(name + ' - ')]
        assert at == list(range(at[0], at[0] + 4)), ('the four run together', at)
    assert [p[2] for p in both if p[0] == 'wiring'] == _wiring('CENTER') + _wiring('WALL-A') + _wiring('WALL-B')
    # the checkbox off: both wiring sheets gone, nothing else
    without = out['without']
    numbered(without)
    assert [p[2] for p in without] == [p[2] for p in both if p[0] != 'wiring'], without
    assert without == [
        ['overview', '1.1', 'Overview', 1], ['facts', '1.2', 'Facts', None],
        ['power', '2.1', 'CENTER - Power - Front View', 2], ['data', '2.2', 'CENTER - Data - Front View', 3],
        ['power', '2.3', 'WALL-A - Power - Front View', 4], ['data', '2.4', 'WALL-A - Data - Front View', 5],
        ['power', '2.5', 'WALL-B - Power - Front View', 6], ['data', '2.6', 'WALL-B - Data - Front View', 7],
        ['pull', '3.1', 'Pull - CENTER, SR Beach', None], ['distro', '4.1', 'Distro - SR', None],
        ['processor', '4.2', 'Processor - H9 · Pull list', None]]
    listed = out['contentsWithout']
    assert listed[:8] == ['1.1', 'OVERVIEW', '1.2', 'FACTS', '2.1', 'CENTER · POWER · FRONT VIEW',
                          '2.2', 'CENTER · DATA · FRONT VIEW']
    assert not [t for t in listed if 'WIRING' in t or 'SIGNAL' in t], listed
    # the Maps choice: Power alone, no Data Wiring sheet - and the mirror
    power = out['power']
    numbered(power)
    assert [p[2] for p in power if p[0] in ('power', 'data', 'wiring')] == [
        'CENTER - Power - Front View', 'CENTER - Power Wiring',
        'WALL-A - Power - Front View', 'WALL-A - Power Wiring', 'WALL-B - Power - Front View', 'WALL-B - Power Wiring'], power
    assert out['powerSides'] == [{'power': True, 'data': False}] * 3
    data = out['data']
    numbered(data)
    assert [p[2] for p in data if p[0] in ('power', 'data', 'wiring')] == [
        'CENTER - Data - Front View', 'CENTER - Data Wiring',
        'WALL-A - Data - Front View', 'WALL-A - Data Wiring', 'WALL-B - Data - Front View', 'WALL-B - Data Wiring'], data
    assert out['dataSides'] == [{'power': False, 'data': True}] * 3
    # a screen with one side: that map and its one wiring sheet
    one = out['oneSided']
    numbered(one)
    assert [(p[0], p[2]) for p in one if p[0] in ('power', 'data', 'wiring')] == [
        ('power', 'CENTER - Power - Front View'), ('wiring', 'CENTER - Power Wiring'),
        ('power', 'WALL-A - Power - Front View'), ('wiring', 'WALL-A - Power Wiring'),
        ('data', 'WALL-A - Data - Front View'), ('wiring', 'WALL-A - Data Wiring'),
        ('data', 'WALL-B - Data - Front View'), ('wiring', 'WALL-B - Data Wiring')], one
    # the sheet the Maps choice keeps is the very sheet Both draws
    base = json.loads(_SHOW_JSON)
    alone = _sheet(pg, {**base, 'sides': {'power': True, 'data': False}}, 'WALL-A - Power Wiring')
    pwr = _one_side(alone, 'power')
    ref = _one_side(_sheet(pg, base, 'WALL-A - Power Wiring'), 'power')
    assert pwr['map'] == ref['map'] and pwr['wallRoom'] == ref['wallRoom']
    assert _fills_its_room(pwr), (pwr['map'], pwr['wallRoom'])
    assert alone['bubble'] and alone['bubble']['y'] - alone['bubble']['r'] >= max(b['y'] + b['h'] for b in pwr['blocks'])
    _check_runs(pwr, alone)
    _check_blocks(pwr)
    dalone = _sheet(pg, {**base, 'sides': {'power': False, 'data': True}}, 'WALL-A - Data Wiring')
    _one_side(dalone, 'signal')
    assert ids['errors'] == []


@pytest.mark.skipif(bool(private_fixture_missing(SCRATCH_FIXTURE)),
                    reason=str(private_fixture_missing(SCRATCH_FIXTURE)))
def test_smoke_live_show_b_sr_main(page):
    """The frozen live show B, SR - MAIN's four sheets on Tabloid:
    2.1 POWER, 2.2 POWER WIRING (view 3), 2.3 DATA, 2.4 DATA WIRING
    (view 5) - SR's beach first - each wiring sheet one side on the whole
    drawing area.

    POWER: 22 circuits on four multis; FOUR BREAKOUT BLOCKS IN ONE ROW at
    the foot, ordered by the mean position of their own circuits - SR3 and
    SR4 stand on the wall's left column, SR1 and SR2 on its right - and
    within a column the breakout whose circuits stand higher goes further
    out, so the row reads SR3 SR4 SR2 SR1 - and none of them over the wall
    or over another. A run is TWO SEGMENTS exactly where its socket stands clear of
    the wall on the side it leaves by - out at its own row (SR3's and SR4's,
    from the wall's middle column, a step onto the seam beside it first) and
    straight down; a run whose socket stands UNDER the wall comes down a rail beside
    it and back along a lane under its foot. The wall is held to the height
    rev 1.1 drew it at, so it stays narrow and centered and the outer fans
    have room: SR3's and SR1's circuits drop straight - all but the one on
    the wall's top row, which leaves by the top, its breakout's own edge -
    and SR4's and SR2's go round, nesting inside them - so NO RUN CROSSES A
    RUN OF ANOTHER BREAKOUT. The 25 crossings left are each fan's own; in
    rev 1.1's order (SR1 before SR2) there were 55, and the user chose
    fewer. The same with the frame on or off. No two horizontals overlap, no
    two verticals do. A white casing under every run.

    SIGNAL: four primaries and four returns onto TWO blocks in ONE row
    (the wrap-and-cross regression: a note that only repeated its socket
    number widened the blocks until the pair wrapped); primaries solid,
    returns dashed, and not one socket note repeating its own number.

    PRINTER: no color anywhere, a dash of its own per device, and the
    wall's discs white with a black rim - read off the painted pixels."""
    pg, ids = page
    with open(SCRATCH_FIXTURE, encoding='utf-8') as fh:
        project = json.load(fh)
    pg.evaluate(LOAD_JS, project)
    opts = json.loads(_SHOW_JSON)
    pw = _sheet(pg, opts, 'SR - MAIN - Power Wiring')
    dw = _sheet(pg, opts, 'SR - MAIN - Data Wiring')
    plan = pw['plan']
    assert [p[1:3] for p in plan if p[2].startswith('SR - MAIN')] == \
        [['2.1', 'SR - MAIN - Power - Front View'], ['2.2', 'SR - MAIN - Power Wiring'],
         ['2.3', 'SR - MAIN - Data - Front View'], ['2.4', 'SR - MAIN - Data Wiring']]
    # (the FACTS sheet at 1.2, a table with no view of its own)
    assert len(plan) == 21 and [p[3] for p in plan] == [1, None] + list(range(2, 18)) + [None] * 3
    _title_block(pw['texts'], 'SR - MAIN · POWER WIRING · FRONT VIEW', '2.2', show=project['name'])
    _title_block(dw['texts'], 'SR - MAIN · DATA WIRING · FRONT VIEW', '2.4', show=project['name'])
    assert pw['bubble']['number'] == 3 and pw['bubble']['name'] == 'SR - MAIN · POWER WIRING · FRONT VIEW'
    assert dw['bubble']['number'] == 5 and dw['bubble']['name'] == 'SR - MAIN · DATA WIRING · FRONT VIEW'
    pwr = _one_side(pw, 'power')
    sig = _one_side(dw, 'signal')
    for h in (pwr, sig):
        assert _fills_its_room(h), (h['side'], h['map'], h['wallRoom'])

    # ---- power ----------------------------------------------------------
    assert len(pwr['discs']) == 22 and all(d['kind'] == 'power' and d['placed'] for d in pwr['discs'])
    assert sorted(d['text'] for d in pwr['discs']) == sorted(f'SR{k}-{n}' for k, ns in
                                                             ((1, range(1, 7)), (2, range(2, 7)), (3, range(1, 7)), (4, (1, 2, 4, 5, 6)))
                                                             for n in ns)
    assert [b['title'] for b in pwr['blocks']] == ["SR3 · Multi 208 TRUE1 breakout · 125'", "SR4 · Multi 208 TRUE1 breakout · 100'",
                                                   "SR2 · Multi 208 TRUE1 breakout · 100'", "SR1 · Multi 208 TRUE1 breakout · 125'"], pwr['blocks']
    # SR3's and SR1's circuits stand on the wall's upper half, SR4's and
    # SR2's on its lower: the outer pair stands over the wall, the inner
    # pair under it - one row each side, each keeping its place across
    assert pwr['rows'] == 1, pwr['rows']
    assert {b['title'][:3]: b['side'] for b in pwr['blocks']} == \
        {'SR3': 'top', 'SR4': 'bottom', 'SR2': 'bottom', 'SR1': 'top'}, pwr['blocks']
    assert len({round(b['y'], 2) for b in pwr['blocks'] if b['side'] == 'top'}) == 1
    assert len({round(b['y'], 2) for b in pwr['blocks'] if b['side'] == 'bottom'}) == 1
    assert _strays_round_the_wall(pwr) == [], _strays_round_the_wall(pwr)
    # ordered by where their own circuits stand on the wall
    mean = {}
    for d in pwr['discs']:
        mean.setdefault(d['text'].split('-')[0], []).append(d['x'])
    order = [b['title'][:3] for b in pwr['blocks']]
    means = [sum(mean[k]) / len(mean[k]) for k in order]
    # two breakouts in one column share a mean to within a disc's radius, and
    # the drawing orders those by height instead - so "in order" allows that
    one_column = SOCK * pwr['scale']
    assert all(a <= b + one_column for a, b in zip(means, means[1:])), (order, means)
    # a hue per breakout, in the order the facts read them
    assert {b['title'][:3]: _c(b['hue']) for b in pwr['blocks']} == \
        {'SR1': HUES[0], 'SR2': HUES[1], 'SR3': HUES[2], 'SR4': HUES[3]}
    states = {b['title'][:3]: [(s['n'], s['state'], s['note']) for s in b['sockets']] for b in pwr['blocks']}
    assert sum(1 for v in states.values() for _n, st, _note in v if st == 'power') == 22
    assert states['SR2'][0] == (1, 'free', None) and states['SR4'][2] == (3, 'free', None), states
    assert not [x for v in states.values() for x in v if x[1] == 'other']
    assert len(pwr['runs']) == 22
    _check_runs(pwr, pw)
    _check_blocks(pwr)
    # SR3's and SR4's circuits start in the wall's middle column, so all but
    # the two on its top and foot rows leave by the SEAMS (2026-11-17, "its
    # covering all the signal cables"): a short step off the disc onto its
    # panel's edge, then along the line between two rows - not along their
    # own row, where the chain runs. Past that step each run is the run it
    # was, so the drawing is read from there on.
    seam = sorted(r['from'] for r in pwr['runs'] if r.get('seam'))
    assert seam == ['SR3-%d' % n for n in (2, 3, 4, 5, 6)] + ['SR4-%d' % n for n in (1, 2, 4, 5)], seam
    pts = {r['from']: (r['points'][1:] if r.get('seam') else r['points']) for r in pwr['runs']}
    shapes = [(_segs(r)[1:] if r.get('seam') else _segs(r)) for r in pwr['runs']]
    m = pwr['map']
    # every circuit leaves by a side but the four on the wall's top and foot
    # rows, which leave by their breakout's own edge - SR3-1 and SR1-1 up
    # to the breakouts over the wall, SR4-6 and SR2-6 down to those under it
    by_own_edge = sorted(r['from'] for r, sh in zip(pwr['runs'], shapes) if sh[0] == 'v')
    assert by_own_edge == ['SR1-1', 'SR2-6', 'SR3-1', 'SR4-6'], (by_own_edge, shapes)
    for r, sh in zip(pwr['runs'], shapes):
        if sh[0] == 'v':
            up = r['points'][1][1] < r['points'][0][1]
            assert up == (r['from'] in ('SR1-1', 'SR3-1')), r
    # TWO SEGMENTS WHERE TWO SUFFICE, and only there: straight down exactly
    # when the socket is already clear of the wall on the side the run
    # leaves by - the drawing that was approved - and round by a rail and a
    # lane when it stands under the wall.
    for r, sh in zip(pwr['runs'], shapes):
        if sh[0] == 'v':
            continue
        head, turn = pts[r['from']][0], pts[r['from']][1]
        tail = r['points'][-1]
        clear = tail[0] < m['x'] if turn[0] < head[0] else tail[0] > m['x'] + m['w']
        assert sh == (['h', 'v'] if clear else ['h', 'v', 'h', 'v']), (r['from'], sh, tail, m)
    straight = sorted(r['from'] for r, sh in zip(pwr['runs'], shapes) if sh == ['h', 'v'])
    # The two OUTER fans drop straight - every SR3 circuit off the left column
    # and every SR1 circuit off the right - and the two middle fans, whose
    # blocks stand under the wall, come round inside them. The same with the
    # title block on or off.
    want = ['SR1-%d' % n for n in (2, 3, 4, 5, 6)] + ['SR3-%d' % n for n in (2, 3, 4, 5, 6)]
    assert straight == sorted(want), straight
    # The reason for that order: no run crosses a run of ANOTHER breakout.
    # In rev 1.1's order every SR1 run crossed every SR2 run - 30 of them.
    between = _crossings_between_devices(pwr['runs'])
    assert not between, between
    for r, s in zip(pwr['runs'], shapes):
        if s != ['h', 'v', 'h', 'v']:
            continue
        rail = pts[r['from']][1][0]
        assert rail < m['x'] or rail > m['x'] + m['w'], ('the rail stands past the wall', r, m)
        lane = pts[r['from']][2][1]
        assert m['y'] + m['h'] < lane < min(b['y'] for b in pwr['blocks'] if b['side'] == 'bottom'), (
            'the lane runs under the wall and over the blocks', r, m)

    # ---- signal ---------------------------------------------------------
    assert [d['text'] for d in sig['discs'] if d['kind'] == 'primary'] == ['SR A-1', 'SR A-2', 'SR A-3', 'SR A-4']
    assert [d['text'] for d in sig['discs'] if d['kind'] == 'return'] == ['SR B-1', 'SR B-2', 'SR B-3', 'SR B-4']
    sm = sig['map']
    # the runs go across the 28 columns and snake: every primary begins in
    # column 1; ports 1-3 end in column 28, port 4 (an odd count of rows)
    # back in column 1
    for d in sig['discs']:
        if d['kind'] == 'primary' or d['text'] == 'SR B-4':
            assert d['x'] < sm['x'] + sm['w'] / 28 + 1, (d, sm)
        else:
            assert d['x'] > sm['x'] + sm['w'] * 27 / 28 - 1, (d, sm)
    prim = [d for d in sig['discs'] if d['kind'] == 'primary']
    ph = prim[0]['panel']['h']
    assert all(abs((b['y'] - a['y']) - 3 * ph) < 0.02 for a, b in zip(prim, prim[1:])), (
        'the four primaries begin three rows apart - rows 1, 4, 7, 10', prim)
    assert [b['title'] for b in sig['blocks']] == ['CVT4K-S SR A · Card 1 · OPT 1-2', 'CVT4K-S SR B · Card 3 · OPT 1-2']
    # SR A's four primaries start on rows 1, 4, 7 and 10 - nearer the top on
    # the whole - and SR B's returns end on rows 3, 6, 9 and 11: SR A over
    # the wall, SR B under it
    assert sig['rows'] == 1 and [b['side'] for b in sig['blocks']] == ['top', 'bottom'], sig['blocks']
    a, b = sig['blocks']
    assert [s['state'] for s in a['sockets']] == ['primary'] * 4 + ['free'] * 12
    assert [s['state'] for s in b['sockets']] == ['return'] * 4 + ['free'] * 12
    # not one note repeats the socket number it stands against
    assert not [s for bl in sig['blocks'] for s in bl['sockets']
                if s['note'] and (s['note'] == str(s['n']) or s['note'].endswith('-%d' % s['n']))], sig['blocks']
    assert [(w['from'], w['socket'], w['kind']) for w in sig['runs']] == [
        ('SR A-1', 1, 'primary'), ('SR B-1', 1, 'return'), ('SR A-2', 2, 'primary'), ('SR B-2', 2, 'return'),
        ('SR A-3', 3, 'primary'), ('SR B-3', 3, 'return'), ('SR A-4', 4, 'primary'), ('SR B-4', 4, 'return')]
    _check_runs(sig, dw)
    _check_blocks(sig)
    assert {_c(w['colour']) for w in sig['runs'] if w['kind'] == 'primary'} == {GREEN}
    assert {_c(w['colour']) for w in sig['runs'] if w['kind'] == 'return'} == {RED}
    assert [len(w['dash']) for w in sig['runs'] if w['kind'] == 'primary'] == [0] * 4
    assert [len(w['dash']) for w in sig['runs'] if w['kind'] == 'return'] == [2] * 4
    # everything in the drawing area
    for h in (sig, pwr):
        for r in h['blocks']:
            assert _inside(r, DA), (h['side'], r)
    # the CONTENTS
    # (on the overview, or on a CONTENTS sheet of its own right after it)
    ov = pg.evaluate("(o) => window.app.renderBinderPage(o, 0).texts", opts)
    if not [t for t in ov if t.startswith('CONTENTS')]:
        ov = pg.evaluate("(o) => window.app.renderBinderPage(o, 1).texts", opts)
    numbers = pg.evaluate("(o) => window.app.planBinder(o).map(p => p.number)", opts)
    listed = _contents_listed(ov, numbers)
    # (after the overview, the CONTENTS sheet where it has one, and the FACTS)
    k = [n for n, _t in listed].index('2.1')
    assert listed[k:k + 4] == [('2.1', 'SR - MAIN · POWER · FRONT VIEW'), ('2.2', 'SR - MAIN · POWER WIRING · FRONT VIEW'),
                           ('2.3', 'SR - MAIN · DATA · FRONT VIEW'), ('2.4', 'SR - MAIN · DATA WIRING · FRONT VIEW')]
    # the words
    for out in (pw, dw):
        assert not [t for t in out['texts'] if BOX_WORD.search(t) and 'breakout box' not in t.lower()]
        assert not _generic_breakout(out['texts']) and not [t for t in out['texts'] if re.search(r'\btails?\b', t.lower())]

    # ---- the printer palette -------------------------------------------
    pr_opts = {**opts, 'palette': 'printer'}
    printer = _sheet(pg, pr_opts, 'SR - MAIN - Power Wiring')
    dprinter = _sheet(pg, pr_opts, 'SR - MAIN - Data Wiring')
    assert printer['coloured'] == 0 and dprinter['coloured'] == 0
    ppwr, psig = _one_side(printer, 'power'), _one_side(dprinter, 'signal')
    assert all(_c(w['colour']) == INK for w in psig['runs'] + ppwr['runs'])
    # a dash of its own per device on power - four breakouts, four patterns
    dashes = {}
    for w in ppwr['runs']:
        dashes.setdefault(w['device'][:3], set()).add(tuple(round(v, 2) for v in w['dash']))
    assert all(len(v) == 1 for v in dashes.values()), dashes
    patterns = [next(iter(v)) for v in dashes.values()]
    assert len(set(patterns)) == 4, patterns
    # on data a primary is solid and a return finely dashed
    assert [w['dash'] for w in psig['runs'] if w['kind'] == 'primary'] == [[]] * 4
    assert [[round(v / psig['scale'], 2) for v in w['dash']] for w in psig['runs'] if w['kind'] == 'return'] == \
        [PRINTER_RETURN_DASH] * 4
    # the wall's own discs: white in the middle, a black rim
    for pixels in printer['discPixels'] + dprinter['discPixels']:
        assert pixels, (printer['discPixels'], dprinter['discPixels'])
        for k in pixels:
            # the center falls between the label's lines: the disc's face
            assert k['middle'] > 200, ('a disc is white on the press', k)
            assert k['rim'] < 150, ('and wears a black rim', k)
    _check_blocks(ppwr)
    _check_runs(ppwr, printer)

    _drop_pdf(pg, opts, 'SR - MAIN - Power Wiring', 'sr-main-power-wiring.pdf')
    _drop_pdf(pg, opts, 'SR - MAIN - Data Wiring', 'sr-main-data-wiring.pdf')
    _drop_pdf(pg, pr_opts, 'SR - MAIN - Power Wiring', 'sr-main-power-wiring-printer.pdf')
    _drop_pdf(pg, pr_opts, 'SR - MAIN - Data Wiring', 'sr-main-data-wiring-printer.pdf')
    assert ids['errors'] == []


@pytest.mark.skipif(bool(private_fixture_missing(SHOW_A_FIXTURE)),
                    reason=str(private_fixture_missing(SHOW_A_FIXTURE)))
def test_a_row_of_circuits_leaves_by_the_top_and_an_unplaced_port_draws_no_run(page):
    """Live show A's SR, frozen: a VERTICAL FLOW - every circuit begins
    on the wall's TOP ROW, so the discs stand shoulder to shoulder along it
    with a cable tag between each pair. Only the two at the ends can leave
    by a side; the rest are blocked both ways by their neighbors and go up
    out of their own column instead, and not one of them crosses the wall
    to get out. And the screen's six ports are on no card: the data side draws
    their discs, no run at all, and its Data Wiring sheet prints "6 of 6 not
    placed on any card" once.

    The save frozen as live-show-a.json on 2026-09-09 had SR's ports on no card;
    the save frozen now (2026-09-24, the same file as live-show-a-live)
    has them on card IMAG SR. So the test takes SR's pins off before it
    loads the show - the wall, its circuits and every other screen as saved
    - which is the state the earlier save was in."""
    pg, ids = page
    with open(SHOW_A_FIXTURE, encoding='utf-8') as fh:
        project = json.load(fh)
    sr = next(l['id'] for l in project['layers'] if l['name'] == 'SR')
    pins = project['port_assignments']['pins']
    project['port_assignments']['pins'] = [p for p in pins if str(p['layerId']) != str(sr)]
    assert len(pins) - len(project['port_assignments']['pins']) == 6, 'SR had six ports pinned'
    pg.evaluate(LOAD_JS, project)
    opts = json.loads(_SHOW_JSON)
    out = _sheet(pg, opts, 'SR - Power Wiring')
    dout = _sheet(pg, opts, 'SR - Data Wiring')
    pwr, sig = _one_side(out, 'power'), _one_side(dout, 'signal')

    # the vertical flow
    m = pwr['map']
    assert len(pwr['discs']) == 5 and len(pwr['blocks']) == 1
    assert len({round(d['y'], 2) for d in pwr['discs']}) == 1, ('every circuit on the top row', pwr['discs'])
    assert pwr['discs'][0]['y'] < m['y'] + m['h'] / 4, (pwr['discs'][0], m)
    _check_runs(pwr, out)
    _check_blocks(pwr)
    shapes = [_segs(r) for r in pwr['runs']]
    # the breakout stands over the wall, so a run leaves by the top - its
    # box's own edge - wherever that way is clear: the three shut in, and an
    # end disc as well (an end whose top is written on keeps its side)
    assert all(b['side'] == 'top' for b in pwr['blocks']), pwr['blocks']
    assert len([s for s in shapes if s[0] == 'v']) >= 3, (
        'the circuits leave by an end of their own column', shapes)
    for r, sh in zip(pwr['runs'], shapes):
        if sh[0] != 'v':
            continue
        head, turn = r['points'][0], r['points'][1]
        assert head[1] < m['y'] + m['h'] / 4, ('off a disc on the top row', r, m)
        assert turn[1] < m['y'] or turn[1] > m['y'] + m['h'], (
            'and clear of the wall before it turns', r, m)

    # the ports on no card
    assert len(sig['discs']) == 6 and not any(d['placed'] for d in sig['discs'])
    assert sig['runs'] == [] and sig['blocks'] == []
    assert sig['unplaced'] == 6 and sig['total'] == 6
    # "card" only where every processor of the show holds cards; this
    # show's are one-box units, so the line says processor (2026-10-17)
    word = pg.evaluate("() => window.app.showUnitWord()")
    assert word == 'processor', word
    line = [t for t in dout['texts'] if f'not placed on any {word}' in t]
    assert len(line) == 1 and line[0].startswith(f'6 of 6 not placed on any {word}'), dout['texts']
    assert not [t for t in out['texts'] if 'not placed on any' in t], 'the line is the data sheet own'
    _drop_pdf(pg, opts, 'SR - Power Wiring', 'live-show-a-sr-power-wiring.pdf')
    _drop_pdf(pg, opts, 'SR - Data Wiring', 'live-show-a-sr-data-wiring.pdf')
    assert ids['errors'] == []


@pytest.mark.skipif(bool(private_fixture_missing(SHOW_A_FIXTURE)),
                    reason=str(private_fixture_missing(SHOW_A_FIXTURE)))
@pytest.mark.parametrize('palette', ['colour', 'printer'])
def test_the_dj_booth_sheet_the_user_pointed_at(page, palette):
    """Page 4 of the user's own rev 1.3 export. A 9 x 2 wall whose label
    discs sit at the ENDS of its rows - DJ-1 and DJ-3 at the left, DJ-2 and
    DJ-4 at the right - with the card block under the middle of it. Every
    run used to leave its disc and travel the INSIDE of its own row the
    whole width of the wall, straight through that port's own "25'" cable
    tag and over the screen's daisy-chain arrows, and then turn down through
    the second row: all four tags cut and unreadable. Now each one goes
    STRAIGHT OUT to the end of the wall it is already at, down a rail beside
    it, and back along a lane under its foot - four segments - or, a disc
    on its box's own edge, out by that edge and along the lanes' gap; and
    nothing of the wall crossed but the stub off its own disc."""
    pg, ids = page
    with open(SHOW_A_FIXTURE, encoding='utf-8') as fh:
        pg.evaluate(LOAD_JS, json.load(fh))
    opts = {**json.loads(_SHOW_JSON), 'palette': palette}
    halves = [h for title in _wiring('DJ Booth') for h in _probe(pg, opts, title)]
    assert [h['side'] for h in halves] == ['power', 'signal'], [h['side'] for h in halves]
    sig = next(h for h in halves if h['side'] == 'signal')
    assert [d['text'] for d in sig['discs']] == ['DJ-1', 'DJ-2', 'DJ-3', 'DJ-4'], sig['discs']
    assert len({round(d['y'], 2) for d in sig['discs']}) == 2, ('two rows of discs', sig['discs'])
    w = _wall(sig)
    ends = sorted(round((d['x'] - w['x']) / w['w'], 2) for d in sig['discs'])
    assert ends[1] < 0.15 and ends[2] > 0.85, ('the discs sit at the ends of their rows', ends)
    for h in halves:
        _check_off_the_wall(h)
        _check_runs(h)
        _check_blocks(h)
        # round by a rail, or - a disc on its box's own edge - out by that
        # edge and along the lanes' gap (2026-10-18)
        assert all(sh in (['h', 'v', 'h', 'v'], ['v', 'h', 'v']) for sh in [_segs(r) for r in h['runs']]), (
            h['side'], [_segs(r) for r in h['runs']])
    assert ids['errors'] == []


# ---- a run never crosses the wall, and never covers a label --------------
#
# The user's own export, rev 1.3: on page 4, DJ BOOTH's old signal + power sheet, the
# label discs sit at the ENDS of a 9 x 2 wall's rows and the blocks under
# its middle, so every run left its disc and traveled the INSIDE of its
# own row the whole width of the wall - through that port's own "25'" cable
# tag, over the screen's daisy-chain arrows - and then turned down through
# the second row. On page 7, SR, the same fault ate the S of "IMAG SR-6".
# "We still have lines going over text labels"; "extensions shouldnt be
# covered either".

def _sweep_off_the_wall(pg, fixture, palette, titles):
    with open(fixture, encoding='utf-8') as fh:
        pg.evaluate(LOAD_JS, json.load(fh))
    opts = {**json.loads(_SHOW_JSON), 'palette': palette}
    seen = 0
    for title in titles:
        for h in _probe(pg, opts, title):
            _check_off_the_wall(h)
            _check_runs(h)
            _check_blocks(h)
            assert _strays_round_the_wall(h) == [], (title, _strays_round_the_wall(h))
            if h['runs']:
                assert h['rows'] == 1, ('the blocks stand in one row', title, h['side'], h['rows'])
            seen += len(h['runs'])
    return seen


@pytest.mark.skipif(bool(private_fixture_missing(SHOW_A_LIVE)),
                    reason=str(private_fixture_missing(SHOW_A_LIVE)))
@pytest.mark.parametrize('palette', ['colour', 'printer'])
def test_live_show_a_runs_travel_outside_the_wall(page, palette):
    """Live show A as the user exported it - UPSTAGE 22 x 7, SR and SL
    9 x 6, both palettes.

    SR's signal half is where it was clearest: the card block spans the
    sheet's width, so sockets 9-14 stand directly beneath the wall and
    every return dropped through the wall's interior, across the "SR B" and
    "SR C" tags and through the disc it had just left. Not one segment of
    any run may be inside the wall now but the stub from its own disc out
    to the nearest edge, and not one may be drawn over a disc, a cable tag,
    a gang pill, a band or a ruler label."""
    pg, ids = page
    n = _sweep_off_the_wall(pg, SHOW_A_LIVE, palette,
                            _wiring('SR') + _wiring('SL') + _wiring('UPSTAGE'))
    assert n >= 40, ('the sweep read almost no runs at all', n)
    assert ids['errors'] == []


@pytest.mark.skipif(bool(private_fixture_missing(SCRATCH_FIXTURE)),
                    reason=str(private_fixture_missing(SCRATCH_FIXTURE)))
@pytest.mark.parametrize('palette', ['colour', 'printer'])
def test_live_show_b_runs_travel_outside_the_wall(page, palette):
    """The frozen live show B, SR - MAIN: 22 circuits on four multis
    and eight port ends on two cards, on a 28-column wall whose blocks
    stand right across the sheet - two of the four breakouts sit under the
    wall itself, so their runs are the ones that must go round it."""
    pg, ids = page
    n = _sweep_off_the_wall(pg, SCRATCH_FIXTURE, palette, _wiring('SR - MAIN'))
    assert n == 30, ('22 circuits and eight port ends', n)
    assert ids['errors'] == []


# ---- the wall takes the height the runs do not need ----------------------
#
# The owner, comparing a show's 2.3 DATA with its 2.4 DATA WIRING
# (2026-10-18): "there is a ton of vertical space it could fill before we
# even start thinking about below where it is ... the bottom of the screens
# lines up, it's the tops that don't". The wall was held to rev 1.1's
# height and to a rail allowance guessed from the run count, and centered in
# what was left. It now grows from there into its whole room - the lanes
# over its head, the lanes under its foot and the blocks keep theirs - for
# as long as the runs read no worse. What height it cannot use - a wide
# wall stopped by the width - is shared above and below the whole drawing,
# boxes, lanes and wall, so it stands in the middle of the sheet (owner,
# 2026-10-18, of a wall pinned to the top: "it can be moved down since it's
# too justified and could be much bigger if it is scaled up").

MAX_WALL_H, LANE_STEP, FOOT_PAD, FOOT_LINE = _js_consts('MAX_WALL_H', 'LANE_STEP', 'FOOT_PAD', 'FOOT_LINE')


def _air(h):
    """The paper left over the drawing (boxes, lanes and wall) and under
    it, down to the room kept at the area's foot."""
    s, a, m = h['scale'], h['area'], h['map']
    foot = (FOOT_PAD + (FOOT_LINE if h['unplaced'] else 0)) * s
    tops = [b['y'] for b in h['blocks']] + [m['y']]
    bots = [b['y'] + b['h'] for b in h['blocks']] + [m['y'] + m['h']]
    return min(tops) - a['y'], (a['y'] + a['h'] - foot) - max(bots)


def _centred(h):
    """The drawing stands in the middle of its area: as much paper over it
    as under it, and the wall at the head of the lanes' gap and the boxes
    over it plus half the paper left."""
    over, under = _air(h)
    return (abs(over - under) < 1.0 and over > -0.01
            and abs(h['map']['y'] - (h['area']['y'] + h['head'] + h['spare'] / 2)) < 1.0)


def _reaches_its_limit(h):
    """The wall grew to what binds it: the full height of its room, or the
    sheet's width less only the rails the runs that take one need."""
    m, room = h['map'], h['wallRoom']
    if h['grow'] < 1:
        return False
    tall = abs(m['h'] - room['h']) < 1.0
    wide = abs(room['w'] - (h['availW'] - 2 * h['rail'])) < 1.0 and abs(m['w'] - room['w']) < 1.0
    return tall or wide


def test_the_wall_fills_the_height_the_runs_do_not_need(page):
    """The seed show's wiring sheets: every run leaves the wall by its
    side or its foot, so nothing needs the room over its head - the wall
    grows into it, its top at the drawing area's top (or, where it is
    wider than tall, as wide as its room allows), well past the height rev
    1.1 held it to, with the blocks and the lanes under it still clear."""
    pg, ids = page
    pg.evaluate(SEED_JS)
    pg.wait_for_timeout(600)
    opts = json.loads(_SHOW_JSON)
    for name in ('WALL-A', 'WALL-B', 'CENTER'):
        for title, side in zip(_wiring(name), ('power', 'signal')):
            h = _one_side(_sheet(pg, opts, title), side)
            m = h['map']
            # nothing over the wall but the boxes whose points start on its
            # top row and the lanes' gap under them, and no run goes up
            tops = [b for b in h['blocks'] if b['side'] == 'top']
            if tops:
                assert abs(h['head'] - (m['y'] - min(b['y'] for b in tops))) < 0.01, (title, h['head'])
            else:
                assert h['head'] == 0, ('no run goes up on the seed show', title, h['head'])
            assert h['grow'] > 0, ('the wall grew', title, h['grow'])
            assert _centred(h), ('the drawing stands in the middle of its area', title, _air(h), m, h['area'])
            assert _fills_its_room(h), (title, m, h['wallRoom'])
            _check_runs(h)
            _check_blocks(h)
            # the lanes under the wall run between its foot and the blocks
            unders = [b['y'] for b in h['blocks'] if b['side'] == 'bottom']
            top_block = min(unders) if unders else h['area']['y'] + h['area']['h']
            for r in h['runs']:
                for p, q in zip(r['points'], r['points'][1:]):
                    if abs(p[1] - q[1]) < 0.01 and p[1] > m['y'] + m['h']:
                        assert p[1] < top_block, ('a lane among the blocks', title, r)
    wa = _one_side(_sheet(pg, opts, 'WALL-A - Data Wiring'), 'signal')
    assert wa['map']['h'] > MAX_WALL_H * wa['scale'] + 1, ('past rev 1.1 height', wa['map'])
    assert ids['errors'] == []


# A wall whose circuits each begin on its TOP ROW, in a row shoulder to
# shoulder: only the two at the ends can leave by a side, every other one
# goes up and over the wall's head.
TOP_RUN_SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'OVERHEAD', columns: 12, rows: 4,
        // A US circuit packs to 80 percent of its breaker (2026-10-22): the amps here are x 1.25, so a circuit carries what this wall was laid out for.
        cabinet_width: 200, cabinet_height: 200, powerVoltage: 208, powerAmperage: 12.5,
        panelWatts: 500, powerFlowPattern: 'tl-v', powerOrganized: true, flowPattern: 'tl-h',
        processorType: 'novastar-armor'});
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('wiring_top_seed');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    return app.screenCircuits(app.project.layers[0]).length;
}""")


def test_runs_that_go_up_keep_the_room_over_the_wall(page):
    """OVERHEAD, 12 x 4, a circuit down each column: ten of its twelve runs
    go up out of the top row and across over the wall's head. That room is
    the runs': the wall's top stays under every lane over its head, the
    room given those lanes is at least a lane apiece, and the wall takes
    only the height the lanes and the blocks do not need - a wall that grew
    stands right under the lanes, one that could not grow without the runs
    reading worse stays as rev 1.1 drew it."""
    pg, ids = page
    n = pg.evaluate(TOP_RUN_SEED_JS)
    pg.wait_for_timeout(400)
    assert n == 12, n
    opts = json.loads(_SHOW_JSON)
    h = _one_side(_sheet(pg, opts, 'OVERHEAD - Power Wiring'), 'power')
    m, a, s = h['map'], h['area'], h['scale']
    up = [r for r in h['runs'] if r['points'][1][1] < r['points'][0][1] - 0.1]
    assert len(up) >= 8, ('the runs go up', len(up), len(h['runs']))
    assert h['head'] >= 2 * LANE_STEP * s, ('room over the head for the lanes', h['head'])
    assert m['y'] >= a['y'] + h['head'] - 0.5, ('the wall leaves the lanes their room', m, a, h['head'])
    overs = sorted({round(r['points'][1][1], 2) for r in up})
    for y in overs:
        assert a['y'] < y < m['y'], ('a lane over the head stands between the page top and the wall', y, m)
    assert _centred(h), (_air(h), m, a, h['head'])
    _check_runs(h)
    _check_blocks(h)
    assert ids['errors'] == []


# ---- each breakout on the side of the wall its own points are on ---------
#
# The owner, on a show's POWER WIRING sheet (2026-10-18): every circuit
# starts on the wall's TOP row, the breakouts were drawn at the foot of the
# page, and every run went up over the wall, across, down its sides and back
# under it. "it makes more sense to put the breakouts up top right?";
# "these should be dynamic so they are as close as the y can be to the
# ports". So each box goes over the wall when its own points stand nearer
# its top, under it when nearer its foot, and the gap between the wall and
# its boxes is only what the lanes in it need - the wall grows into the rest.

TOP_TITLE_DY, = _js_consts('TOP_TITLE_DY')


def _gap_is_the_lanes(h, side):
    """The gap between the wall and the boxes on `side` is a lane apiece for
    the runs that travel along it and two lanes of air - not a fixed band."""
    s, m = h['scale'], h['map']
    boxes = [b for b in h['blocks'] if b['side'] == side and b['row'] == 0]
    assert boxes, (side, h['blocks'])
    n = h['lanes']['over' if side == 'top' else 'under']
    need = (n + 2) * LANE_STEP * s
    for b in boxes:
        gap = m['y'] - (b['y'] + b['h']) if side == 'top' else b['y'] - (m['y'] + m['h'])
        assert abs(gap - need) < 0.01, ('the gap is the lanes the runs need', side, n, gap, need)
    assert abs(h['gap'][side] - need) < 0.01, (h['gap'], need)
    return n


def test_a_top_edge_power_sheet_puts_its_breakouts_over_the_wall(page):
    """OVERHEAD, 12 x 4, a circuit down each column from the TOP row: its
    breakouts stand OVER the wall, the lanes' gap above its head, their
    sockets at their foot and their name over the numbers (a run comes up
    into its socket, so the name goes on the side no run crosses). No run
    goes past the wall's foot or crosses the wall, and the wall takes the
    whole height under them - nothing is left between a box and its ports."""
    pg, ids = page
    n = pg.evaluate(TOP_RUN_SEED_JS)
    pg.wait_for_timeout(400)
    assert n == 12, n
    opts = json.loads(_SHOW_JSON)
    out = _sheet(pg, opts, 'OVERHEAD - Power Wiring')
    h = _one_side(out, 'power')
    m, a, s = h['map'], h['area'], h['scale']
    assert h['blocks'] and all(b['side'] == 'top' for b in h['blocks']), h['blocks']
    assert h['rowsTop'] >= 1 and h['rowsBottom'] == 0, (h['rowsTop'], h['rowsBottom'])
    for b in h['blocks']:
        assert b['y'] + b['h'] < m['y'], ('over the wall', b, m)
        assert abs(b['titleY'] - (b['y'] + TOP_TITLE_DY * s)) < 0.01, b
    # a 12 x 4 wall is wide: it grows to the sheet's whole width - no rail
    # run, so no rail room - and the paper it leaves goes half over the
    # boxes and half under the wall
    assert _reaches_its_limit(h), (h['grow'], h['map'], h['wallRoom'], h['availW'], h['rail'])
    assert h['rail'] == 0 and abs(h['map']['w'] - h['availW']) < 1.0, (h['map'], h['availW'])
    over, under = _air(h)
    assert over > 10 * s and _centred(h), (over, under)
    _gap_is_the_lanes(h, 'top')
    for r in h['runs']:
        assert all(p[1] <= m['y'] + m['h'] + 0.01 for p in r['points']), ('no run under the wall', r)
    assert _strays_round_the_wall(h) == [], _strays_round_the_wall(h)
    _check_runs(h, out)
    _check_blocks(h)
    assert ids['errors'] == []


# A wall whose data ports each start on its BOTTOM row: bottom-left,
# vertical, two rows of cabinets a port's worth every two columns.
BOTTOM_DATA_SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'UNDER', columns: 8, rows: 2,
        cabinet_width: 400, cabinet_height: 400, powerVoltage: 208, powerAmperage: 12.5,
        panelWatts: 200, powerFlowPattern: 'tl-h', powerOrganized: true, flowPattern: 'bl-v',
        processorType: 'novastar-armor'});
    // the add takes the layer's size; its data flow is set on the layer
    const added = (await j('GET', '/api/project')).layers[0];
    await j('PUT', `/api/layer/${added.id}`, {flowPattern: 'bl-v', processorType: 'novastar-armor'});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('wiring_bottom_seed');
    const l = app.project.layers[0];
    app.selectLayer(l);
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(l.id), cardId});
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    window.canvasRenderer.render();
    return true;
}""")


def test_a_bottom_edge_data_sheet_keeps_its_unit_under_the_wall(page):
    """UNDER, 8 x 2, its data flowing bottom-left and vertical: every port
    starts on the wall's BOTTOM row, so its card stays UNDER the wall - as
    every unit always stood - with the name under the numbers. The gap
    between the wall's foot and the card is the lanes the runs need and no
    more: two lanes of air where no run travels a lane, which is less than
    the fixed band the card used to stand at, and nothing goes over the
    wall."""
    pg, ids = page
    pg.evaluate(BOTTOM_DATA_SEED_JS)
    pg.wait_for_timeout(400)
    opts = json.loads(_SHOW_JSON)
    out = _sheet(pg, opts, 'UNDER - Data Wiring')
    h = _one_side(out, 'signal')
    m, s = h['map'], h['scale']
    assert len(h['runs']) >= 2, h['runs']
    for d in h['discs']:
        assert d['y'] > m['y'] + m['h'] / 2, ('every port starts on the bottom row', d, m)
    assert [b['side'] for b in h['blocks']] == ['bottom'], h['blocks']
    assert h['rowsTop'] == 0 and h['head'] == 0, (h['rowsTop'], h['head'])
    # wide and short: as wide as the sheet allows, and in the middle of it
    assert _reaches_its_limit(h), (h['grow'], h['map'], h['wallRoom'], h['availW'], h['rail'])
    assert _centred(h), _air(h)
    n = _gap_is_the_lanes(h, 'bottom')
    if n == 0:
        assert h['gap']['bottom'] < 26 * s, ('tighter than the old fixed band', h['gap'])
    for r in h['runs']:
        assert all(p[1] >= m['y'] - 0.01 for p in r['points']), ('no run over the wall', r)
    assert _strays_round_the_wall(h) == [], _strays_round_the_wall(h)
    _check_runs(h, out)
    _check_blocks(h)
    assert ids['errors'] == []


# ---- a straight run never goes through its own disc's tag ----------------
#
# Once the data map's tags read the length alone (owner, 2026-11-02:
# "just list 25'"), a "50'" tag stood under a bottom-row disc whose socket
# was right below it. The way out _bwExit weighed stepped round the tag, a
# hair to one side of the disc's middle, but the run then dropped straight
# at the SOCKET'S x and was drawn through the tag. With "50' etherCON" the
# tag was wider than the column, no way down was clear, and the run went
# round by the side, so the fault never showed. The wall below has its card
# over it, so its run goes up past the tag rather than down: the same fault.

STRAIGHT_TAG_SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    await j('PUT', '/api/project', proj);
    await j('POST', '/api/layer/add', {name: 'DROP', columns: 9, rows: 3,
        cabinet_width: 104, cabinet_height: 208});
    const added = (await j('GET', '/api/project')).layers[0];
    await j('PUT', `/api/layer/${added.id}`, {flowPattern: 'tl-h', processorType: 'novastar-armor',
        showDataCableTags: true, dataFlowLabelSize: 30});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    const pc = {};
    for (let n = 1; n <= 16; n++) pc[String(n)] = {ft: 50, connector: 'ethercon'};
    const put = await j('PUT', `/api/processors/${pid}/cards/${cardId}`, {portCables: pc});
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('wiring_straight_tag_seed');
    const l = app.project.layers[0];
    app.selectLayer(l);
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(l.id), cardId});
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    window.canvasRenderer.render();
    return { error: put.error || null };
}""")


@pytest.mark.parametrize('palette', ['colour', 'printer'])
def test_a_run_in_line_with_its_socket_is_not_drawn_through_its_disc_tag(page, palette):
    """DROP, 9 x 3 cabinets of 104 x 208, data flowing from the top left
    across the rows, every port on a 50' etherCON with its tag shown: one
    port, its card socket in line with its disc, and its "50'" tag on the
    line between the two. The run leaves the disc beside the tag and goes
    by the lane outside the wall to its socket; no run on the sheet is
    drawn over a tag, a disc or anything else the map wrote."""
    pg, ids = page
    seeded = pg.evaluate(STRAIGHT_TAG_SEED_JS)
    assert seeded['error'] is None, seeded
    pg.wait_for_timeout(300)
    opts = {**json.loads(_SHOW_JSON), 'palette': palette}
    (h,) = _probe(pg, opts, 'DROP - Data Wiring')
    s = h['scale']
    lab = _labels(h)
    tags = [k for k in lab if k['kind'] == 'tag']
    assert tags and {k['text'] for k in tags} == {"50'"}, [k['text'] for k in tags]
    assert len(h['runs']) == 1, h['runs']
    (r,) = h['runs']
    d = next(x for x in h['discs'] if x['text'] == r['from'])
    sk = _socket(next(b for b in h['blocks'] if b['title'] == r['device']), r['socket'])
    # the case itself: the socket in line with the disc, and a tag on the
    # line a straight run would take from the disc's edge to the socket
    assert abs(sk['x'] - d['x']) < STRAIGHT * s, ('the socket stands in line with the disc', sk, d)
    edge = d['y'] - d['r'] if sk['y'] < d['y'] else d['y'] + d['r']
    drop = _seg_box((sk['x'], edge), (sk['x'], sk['y']), CASE_PAD * s)
    assert [k for k in tags if _box_over(drop, k, 0.5)], (
        'a tag on the straight line from the disc to its socket', d, sk, drop, tags, r['points'])
    assert _covers_lettering(h) == [], _covers_lettering(h)
    assert _through_the_wall(h) == [], _through_the_wall(h)
    _check_runs(h)
    _check_blocks(h)
    assert ids['errors'] == []


# ---- a run never lies along the screen's own chain -----------------------
#
# The owner's sheet (2026-11-17, a CVT4K-S on a 20 x 6 wall whose ports
# start in the middle of the wall): "this is super ugly unfortunately. its
# covering all the signal cables". A disc in the middle of the wall left
# straight along its own row, which is exactly where the chain runs, and
# across the discs at the far end of it. It now goes by the SEAMS between
# the panels (app-binder-wiring.js _bwSeamExit).

MID_SEED_JS = replaces_show("""async () => {
    const app = window.app;
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.binder;
    await j('PUT', '/api/project', proj);
    const cols = 20, rows = 6;
    await j('POST', '/api/layer/add', {name: 'MID', columns: cols, rows: rows,
        cabinet_width: 168, cabinet_height: 168});
    const added = (await j('GET', '/api/project')).layers[0];
    // ports 1-6 from the right edge leftwards to column 7; ports 7-12 from
    // column 6 - the middle of the wall - leftwards to the left edge
    const paths = {};
    for (let r = 0; r < rows; r++) {
        paths[r + 1] = []; for (let c = cols - 1; c >= 6; c--) paths[r + 1].push({row: r, col: c});
        paths[r + 7] = []; for (let c = 5; c >= 0; c--) paths[r + 7].push({row: r, col: c});
    }
    await j('PUT', `/api/layer/${added.id}`, {flowPattern: 'custom', processorType: 'novastar-armor',
        customPortPaths: paths, customPortIndex: 12, customPortOverrides: []});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-h9'});
    const pid = st.processors[0].id;
    st = await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'});
    const cardId = st.processors[0].slots[0].card.id;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('wiring_mid_seed');
    const l = app.project.layers[0];
    app.selectLayer(l);
    await app.refreshProcessors();
    await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST', {layerId: String(l.id), cardId});
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    window.canvasRenderer.render();
    return true;
}""")


def _along_a_chain(half):
    """Every stretch of a run inside the wall that lies along the MIDDLE of
    a row or a column of panels - where the screen's chain runs - for more
    than the short step off its own disc's rim."""
    w = _wall(half)
    discs = {d['text']: d for d in half['discs']}
    P = next(d['panel'] for d in half['discs'] if d.get('panel'))
    pw, ph = P['w'], P['h']
    bad = []
    for r in half['runs']:
        d = discs[r['from']]
        for i, (a, b) in enumerate(zip(r['points'], r['points'][1:])):
            x0, x1 = sorted((a[0], b[0]))
            y0, y1 = sorted((a[1], b[1]))
            # the part of it inside the wall
            x0, x1 = max(x0, w['x']), min(x1, w['x'] + w['w'])
            y0, y1 = max(y0, w['y']), min(y1, w['y'] + w['h'])
            if x1 < x0 - 0.01 or y1 < y0 - 0.01:
                continue
            if abs(y1 - y0) < 0.01:            # along a row
                k = (y0 - w['y']) / ph - 0.5
                if abs(k - round(k)) * ph < 1.0 and x1 - x0 > max(d['r'], pw / 2) + 0.5:
                    bad.append('%s: segment %d lies along the middle of a row for %.0f'
                               % (r['from'], i, x1 - x0))
            elif abs(x1 - x0) < 0.01:          # along a column
                k = (x0 - w['x']) / pw - 0.5
                if abs(k - round(k)) * pw < 1.0 and y1 - y0 > max(d['r'], ph / 2) + 0.5:
                    bad.append('%s: segment %d lies along the middle of a column for %.0f'
                               % (r['from'], i, y1 - y0))
    return bad


@pytest.mark.parametrize('palette', ['colour', 'printer'])
def test_a_disc_in_the_middle_of_the_wall_leaves_by_the_seams(page, palette):
    """MID, 20 x 6: ports 7-12 start in column 6 and run to the left edge,
    whose end discs stand on that edge. Every run from the middle of the
    wall goes out along the line between two rows or two columns, so none
    lies along a chain, none is drawn over a disc or anything else the map
    wrote, and nothing but that way out is inside the wall."""
    pg, ids = page
    pg.evaluate(MID_SEED_JS)
    pg.wait_for_timeout(400)
    opts = {**json.loads(_SHOW_JSON), 'palette': palette}
    (h,) = _probe(pg, opts, 'MID - Data Wiring')
    assert len(h['runs']) >= 12, [r['from'] for r in h['runs']]
    seams = [r['from'] for r in h['runs'] if r.get('seam')]
    assert len(seams) >= 4, seams
    assert _along_a_chain(h) == [], _along_a_chain(h)
    assert _covers_lettering(h) == [], _covers_lettering(h)
    assert _through_the_wall(h) == [], _through_the_wall(h)
    _check_runs(h)
    assert ids['errors'] == []


# The way out it picks, weighed on a wall drawn by hand: 10 x 6 panels of
# 100, a disc of 30 on the panel at column 6, row 4, and other discs (`at`,
# 60 across) wherever the case puts them.
EXIT_JS = """([discs, near]) => {
    const app = window.app;
    const wall = {x: 0, y: 0, w: 1000, h: 600};
    const room = {x0: -200, x1: 1200, y0: -200, y1: 800};
    const d = {x: 550, y: 350, r: 30, panel: {x: 500, y: 300, w: 100, h: 100}};
    const own = {kind: 'disc', x: 520, y: 320, w: 60, h: 60};
    const labels = [own, ...discs.map(([x, y]) => ({kind: 'disc', x: x - 30, y: y - 30, w: 60, h: 60}))];
    const taken = [];
    const out = app._bwExit(d, wall, labels, own, 2, room, near, taken);
    return {edge: out.edge, cost: out.cost, seam: !!out.stub.seam, at: out.stub.at, taken: taken.length};
}"""


def test_a_seam_is_never_drawn_through_a_disc_the_straight_way_misses(page):
    """Out by a seam where one is clear; but where every seam either side
    of the disc's panel runs into a neighbor's disc and the straight way
    out runs into none, the run keeps the straight way - a run on a chain
    still reads, a name it covers does not - and claims no seam."""
    pg, _ids = page
    # nothing in the way: out by a seam, and that seam is taken
    clear = pg.evaluate(EXIT_JS, [[], 'bottom'])
    assert clear['seam'] and clear['cost'] == 0 and clear['taken'] == 1, clear
    # a disc on every seam, every way out; the column and row the disc
    # stands on clear
    walls_in = [[150, 300], [850, 300], [150, 400], [850, 400],
                [500, 100], [600, 100], [500, 500], [600, 500]]
    boxed = pg.evaluate(EXIT_JS, [walls_in, 'bottom'])
    assert not boxed['seam'] and boxed['cost'] == 0 and boxed['taken'] == 0, boxed
    assert boxed['edge'] == 'bottom' and boxed['at'] == 550, boxed


# N runs off the foot of a wall, each down its own column to one lane, along
# it and down to its socket: every lane on the one line, so the runs that
# share a stretch of it are nudged apart one after another. Each run's
# points are counted as they are read. UNPLACED puts first a run whose
# socket found no place across the sheet (its last points no number), as a
# breakout with no room on its row has.
NUDGE_JS = """([n, kept, unplaced]) => {
    const app = window.app;
    let reads = 0;
    const lay = () => [
        ...(unplaced ? [{ points: [[300, 400], [300, 450], [NaN, 450], [NaN, 1900]], through: false }] : []),
        ...Array.from({length: n}, (_, i) => {
            let pts = [[10 + i * 15, 400], [10 + i * 15, 450], [300 + i * 10, 450], [300 + i * 10, 1900]];
            return { get points() { reads++; return pts; }, set points(v) { pts = v; }, through: false };
        })];
    const memo = kept ? new Map() : null;
    const nudge = (runs) => app._bwNudge(runs, {x: 0, y: 0, w: 1000, h: 400},
                                         {x0: -200, x1: 1200, y0: -200, y1: 2000}, [], 5, memo);
    const out = [];
    for (let round = 0; round < (kept ? 2 : 1); round++) {
        const runs = lay();
        reads = 0;
        nudge(runs);
        const looked = reads;
        out.push({ reads: looked, runs: runs.slice(unplaced ? 1 : 0).map(r => r.points),
                   unplaced: unplaced ? String(runs[0].points) : null });
    }
    return out;
}"""

# Where the lanes of those 80 runs stand once nudged, as 1.7.4 nudged them:
# on their own, and with the unplaced run first (whose lane, with no end
# that is a number, meets every lane it shares a line with).
NUDGED_LANES = [
    450, 455.01, 460.02, 465.03, 470.04, 475.05, 480.06, 485.07, 490.08, 495.09,
    500.1, 505.11, 510.12, 515.13, 520.14, 525.15, 530.16, 535.17, 540.18, 545.19,
    450, 455.01, 460.02, 465.03, 470.04, 475.05, 480.06, 485.07, 490.08, 495.09,
    500.1, 505.11, 510.12, 450, 455.01, 460.02, 465.03, 470.04, 475.05, 480.06,
    485.07, 490.08, 450, 455.01, 460.02, 465.03, 470.04, 475.05, 450, 455.01,
    460.02, 465.03, 450, 455.01, 450, 455.01, 450, 450, 450, 450,
    450, 450, 455.01, 450, 455.01, 460.02, 450, 455.01, 465.03, 460.02,
    450, 470.04, 455.01, 465.03, 475.05, 460.02, 450, 480.06, 470.04, 455.01]
NUDGED_LANES_BESIDE_UNPLACED = [
    455.01, 460.02, 465.03, 470.04, 475.05, 480.06, 485.07, 490.08, 495.09, 500.1,
    505.11, 510.12, 515.13, 520.14, 525.15, 530.16, 535.17, 540.18, 545.19, 550.2,
    455.01, 460.02, 465.03, 470.04, 475.05, 480.06, 485.07, 490.08, 495.09, 500.1,
    505.11, 510.12, 515.13, 455.01, 460.02, 465.03, 470.04, 475.05, 480.06, 485.07,
    490.08, 495.09, 455.01, 460.02, 465.03, 470.04, 475.05, 480.06, 455.01, 460.02,
    465.03, 470.04, 455.01, 460.02, 455.01, 460.02, 455.01, 455.01, 450, 455.01,
    455.01, 455.01, 460.02, 455.01, 460.02, 465.03, 455.01, 460.02, 470.04, 465.03,
    455.01, 475.05, 460.02, 470.04, 480.06, 465.03, 455.01, 485.07, 475.05, 460.02]


def _nudged(runs, lanes):
    assert [round(r[1][1], 2) for r in runs] == lanes, [round(r[1][1], 2) for r in runs]
    for i, r in enumerate(runs):
        # only the lane moved: the drops stand where they were
        assert r[0] == [10 + i * 15, 400] and r[1][0] == 10 + i * 15, r
        assert r[2] == [300 + i * 10, r[1][1]] and r[3] == [300 + i * 10, 1900], r


def test_runs_are_nudged_apart_without_looking_at_every_run_every_pass(page):
    """A big wall's Power Wiring sheet (64 x 28 cabinets, 9 to a circuit)
    took about 105 seconds a page against 10 at 7 to a circuit: its runs
    are nudged apart for every pass they are allowed, and every pass worked
    out every run's segments afresh, went through every pair of runs, and
    counted each move's crossings against every run. Now what is known of a
    run is worked out again only when it moves, and the same nudge in one
    set is made once. The runs land exactly where they did, a run with no
    place among them included."""
    pg, _ids = page
    first, = pg.evaluate(NUDGE_JS, [80, False, False])
    _nudged(first['runs'], NUDGED_LANES)
    # 1.7.4 read the 80 runs' points 30,529 times for this; now about 2,000
    assert first['reads'] <= 40 * 80, first['reads']
    # the same runs again in the same set: given back as they were nudged,
    # each run read once to know it is the same
    again = pg.evaluate(NUDGE_JS, [80, True, False])
    assert [a['runs'] for a in again] == [first['runs'], first['runs']]
    assert again[1]['reads'] <= 2 * 80, again[1]['reads']
    beside, = pg.evaluate(NUDGE_JS, [80, False, True])
    _nudged(beside['runs'], NUDGED_LANES_BESIDE_UNPLACED)
    assert beside['unplaced'] == '300,400,300,450,NaN,450,NaN,1900', beside['unplaced']

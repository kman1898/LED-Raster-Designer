#!/usr/bin/env python3
"""Turn a project into a NovaStar .scr.

Lives in src/ so the app can export through it when the SCR UI is rewired (the
in-app entry is currently parked); tools/scr_export.py is a thin command-line
front end onto the same code, so the button and the CLI can never disagree
about what a canvas means.

    python3 tools/scr_export.py --url http://localhost:8061 --out wall.scr
    python3 tools/scr_export.py --project saved.json --out wall.scr

The binary layer (src/scr_encoder.py) is not touched here - it already
re-encodes a real show file byte for byte. This is the layer ABOVE it: it turns
a project into the list of section dicts that build_multi_screen_scr() takes.

THE MODEL
---------
A NovaLCT "screen" - one section of the .scr - is a CANVAS in this app, NOT a
screen layer. One canvas is one section on one sending card, and the sending
card index is that canvas's position in project['canvases']. The screen LAYERS
on a canvas are the cabinets INSIDE that section, so a canvas carrying three
layers is ONE section holding all three layers' cabinets.

An earlier attempt mapped one section per LAYER. Two layers only ever collapsed
into one section there by coincidence - same screen number AND same sending
card - which is not a model. See docs/scr-app-integration-notes.md.

CONVENTIONS THAT CAME FROM MEASUREMENT, NOT ASSUMPTION
------------------------------------------------------
Both are recorded in tests/test_scr_roundtrip.py and are reproduced here rather
than re-derived:

* the encoder takes 1-BASED port numbers, though the file stores them 0-based;
* the encoder owns the row rotation. It looks up (col, (binary_row + 1) % rows),
  so the `row` handed to it is the APP row - 0 is the top of the section - and
  nothing here rotates anything.

Getting either wrong took a round trip from 0.6% to 7-8% differing bytes, so
they are not re-litigated in this file.

The port and chain math is a port of calculatePortAssignments() in
src/static/js/app-export-io.js and the helpers it leans on in app-screen-info.js
and app-colors.js. It is deliberately a transcription: where the JS is odd, this
is odd the same way, because the two have to agree about which cabinet is on
which port. Anything that could NOT be carried across faithfully warns by name
instead of guessing quietly - run with the warnings visible before trusting a
file in NovaLCT.
"""

import argparse
import collections
import json
import math
import os
import re
import sys
import urllib.request

from scr_decoder import decode_scr  # noqa: E402
from scr_encoder import build_multi_screen_scr  # noqa: E402


# ── warnings ─────────────────────────────────────────────────────────────
#
# Every approximation this tool makes has to be able to say so. A .scr that is
# subtly wrong looks exactly like one that is right until a cabinet goes dark
# on site, so the rule here is that nothing is skipped silently.

class Warnings:
    """Collects what the run could not do faithfully, once per distinct issue."""

    def __init__(self):
        self.items = []
        self._seen = set()

    def warn(self, key, message):
        if key in self._seen:
            return
        self._seen.add(key)
        self.items.append(message)

    def __len__(self):
        return len(self.items)


# ── JS number coercion ───────────────────────────────────────────────────

def _num(value):
    """JS `Number(x) || 0` - anything not a usable number reads as 0.

    The JS leans on this everywhere it touches panel geometry, so a panel with
    a null width contributes 0 rather than raising. Reproduced so a project
    that survives the app also survives this tool.
    """
    try:
        n = float(value)
    except (TypeError, ValueError):
        return 0.0
    return 0.0 if n != n else n


def _int(value, default=0):
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return default


# ── capacity tables (app-core.js portCapacityTables) ─────────────────────
#
# The same figures as app-core.js, every one ROUNDED DOWN (owner,
# 2026-09-26: "make sure the table values are rounded down"). A frame rate
# past a processor's last published row has no answer, and 0 is how both
# sides say so; a rate between two rows is answered by lookup_port_capacity
# below, never by interpolation.

PORT_CAPACITY_TABLES = {
    'novastar-armor': {
        8: {24: 1649305, 25: 1583333, 30: 1319444, 50: 791666, 60: 659722, 120: 329861},
        10: {24: 824652, 25: 791666, 30: 659722, 50: 395833, 60: 329861, 120: 164930},
        12: {24: 824652, 25: 791666, 30: 659722, 50: 395833, 60: 329861, 120: 164930},
    },
    'novastar-coex-1g': {
        8: {24: 1649305, 25: 1583333, 30: 1319444, 50: 791666, 60: 659722,
            120: 329861, 144: 274884, 240: 164930},
        10: {24: 1236979, 25: 1187500, 30: 989583, 50: 593750, 60: 494791,
             120: 247395, 144: 206163, 240: 123697},
        12: {24: 824652, 25: 791666, 30: 659722, 50: 395833, 60: 329861,
             120: 164930, 144: 137442, 240: 82465},
    },
    'novastar-5g': {
        8: {24: 7378000, 25: 7082800, 30: 5902400, 50: 3541440, 60: 2951200,
            120: 1475600, 144: 1229600, 240: 737800},
        10: {24: 5728280, 25: 5499149, 30: 4582624, 50: 2749574, 60: 2291312,
             120: 1145656, 144: 954713, 240: 572828},
        12: {24: 3689000, 25: 3541440, 30: 2951200, 50: 1770720, 60: 1475600,
             120: 737800, 144: 612374, 240: 368900},
    },
    'brompton': {
        8: {24: 1312500, 25: 1260000, 30: 1050000, 48: 656250, 50: 630000, 60: 525000,
            72: 437500, 100: 315000, 120: 262500, 144: 218750, 150: 210000, 180: 175000,
            192: 164062, 200: 157500, 240: 131250, 250: 126000},
        10: {24: 1050000, 25: 1008000, 30: 840000, 48: 525000, 50: 504000, 60: 420000,
             72: 350000, 100: 252000, 120: 210000, 144: 175000, 150: 168000, 180: 140000,
             192: 131250, 200: 126000, 240: 105000, 250: 100800},
        12: {24: 875000, 25: 840000, 30: 700000, 48: 437500, 50: 420000, 60: 350000,
             72: 291666, 100: 210000, 120: 175000, 144: 145833, 150: 140000, 180: 116666,
             192: 109375, 200: 105000, 240: 87500, 250: 84000},
    },
    'brompton-ull': {
        8: {24: 656250, 25: 630000, 30: 525000, 48: 328125, 50: 315000, 60: 262500,
            72: 218750, 100: 157500, 120: 131250, 144: 109375, 150: 105000, 180: 87500,
            192: 82031, 200: 78750, 240: 65625, 250: 63000},
        10: {24: 525000, 25: 504000, 30: 420000, 48: 262500, 50: 252000, 60: 210000,
             72: 175000, 100: 126000, 120: 105000, 144: 87500, 150: 84000, 180: 70000,
             192: 65625, 200: 63000, 240: 52500, 250: 50400},
        12: {24: 437500, 25: 420000, 30: 350000, 48: 218750, 50: 210000, 60: 175000,
             72: 145833, 100: 105000, 120: 87500, 144: 72916, 150: 70000, 180: 58333,
             192: 54687, 200: 52500, 240: 43750, 250: 42000},
    },
    'megapixel-1g': {
        10: {24: 1237000, 25: 1187000, 30: 985000, 48: 608000, 50: 583000, 60: 482000,
             120: 230000, 144: 188000, 180: 146000, 200: 129000, 240: 104000},
        12: {24: 1031000, 25: 989000, 30: 821000, 48: 506000, 50: 485000, 60: 401000,
             120: 192000, 144: 157000, 180: 122000, 200: 108000, 240: 87000},
    },
    'megapixel-2.5g': {
        10: {24: 3094000, 25: 2968000, 30: 2464000, 48: 1520000, 50: 1457000, 60: 1205000,
             120: 576000, 144: 471000, 180: 366000, 200: 324000, 240: 261000},
        12: {24: 2578000, 25: 2473000, 30: 2053000, 48: 1267000, 50: 1214000, 60: 1004000,
             120: 480000, 144: 393000, 180: 305000, 200: 270000, 240: 218000},
    },
}

# app-core.js lowLatencyProfiles, reduced to the two fields the math reads.
# The notes/rules/cards text is UI copy and has no business here.
LOW_LATENCY_PROFILES = {
    'novastar-armor': {'supported': True, 'capacity': {'kind': 'novastar-ll', 'yDerate': True}},
    'novastar-coex-1g': {'supported': True, 'capacity': {'kind': 'novastar-ll', 'yDerate': True}},
    'novastar-5g': {'supported': True, 'capacity': {'kind': 'novastar-ll', 'yDerate': True}},
    'brompton': {'supported': True, 'capacity': {'kind': 'factor', 'factor': 0.5}},
}


# app-core.js portCapacityFormulas: the formula behind every table above that
# IS formula-derived, for a frame rate between two published rows -
#     capacity = floor(budget / (per_pixel x frame rate))
# NovaStar Armor / COEX 1G are 95% of 1 Gbit at 24/48/48 and 24/32/48 per
# pixel; Brompton is its published 24 Hz figure x 24, and the retired
# brompton-ull is the same budget halved. Every published row is exactly this
# formula, floored. 5G and HELIOS are published-only and have no entry.
PORT_CAPACITY_FORMULAS = {
    'novastar-armor': {
        'budget': {8: 950000000, 10: 950000000, 12: 950000000},
        'per_pixel': {8: 24, 10: 48, 12: 48},
    },
    'novastar-coex-1g': {
        'budget': {8: 950000000, 10: 950000000, 12: 950000000},
        'per_pixel': {8: 24, 10: 32, 12: 48},
    },
    'brompton': {
        'budget': {8: 31500000, 10: 25200000, 12: 21000000},
        'per_pixel': {8: 1, 10: 1, 12: 1},
    },
    'brompton-ull': {
        'budget': {8: 31500000, 10: 25200000, 12: 21000000},
        'per_pixel': {8: 2, 10: 2, 12: 2},
    },
}


def formula_port_capacity(processor_type, bit_depth, whole_rate):
    """The exact floored formula figure at a WHOLE frame rate, or None when
    the processor's table is not formula-derived."""
    formula = PORT_CAPACITY_FORMULAS.get(processor_type)
    if not formula:
        return None
    budget = formula['budget'].get(bit_depth)
    per_pixel = formula['per_pixel'].get(bit_depth)
    if not budget or not per_pixel or not whole_rate > 0:
        return None
    return budget // (per_pixel * int(whole_rate))


def lookup_port_capacity(bit_depth, frame_rate, processor_type):
    """Raw manufacturer-table lookup, before any Low Latency behavior.

    A rate between two published rows is never interpolated - capacity runs
    as 1/frame rate, so a straight line overstates it. Formula-derived tables
    give the exact floored formula at the rate rounded UP to a whole Hz;
    published-only tables (5G, HELIOS) give the nearest row AT OR ABOVE the
    rate. Below the table clamps to the lowest row; above it there is no
    answer (0). Same rules as app-capacity.js lookupPortCapacity.
    """
    processor_type = processor_type or 'novastar-armor'
    table = PORT_CAPACITY_TABLES.get(processor_type)
    if not table:
        return 0

    use_bit_depth = bit_depth
    if bit_depth not in table:
        # Closest available depth, matching the JS reduce (which keeps the
        # first entry on a tie, so the iteration order of the table matters).
        use_bit_depth = None
        for bd in table:
            if use_bit_depth is None:
                use_bit_depth = bd
            elif abs(bd - _num(bit_depth)) < abs(use_bit_depth - _num(bit_depth)):
                use_bit_depth = bd

    fps_table = table.get(use_bit_depth)
    if not fps_table:
        return 0

    rate = _num(frame_rate)
    fps_list = sorted(fps_table)
    if not rate > 0 or not fps_list:
        return 0

    # Below the table: clamp UP to the lowest published row - the conservative
    # direction, more ports than needed and never fewer.
    if rate <= fps_list[0]:
        return fps_table[fps_list[0]]
    # Above the table: no capacity, formula or not. Clamping to the last row
    # answered a 240 Hz question with a 120 Hz figure - double the real
    # capacity, half the ports.
    if rate > fps_list[-1]:
        return 0

    whole_rate = int(math.ceil(rate))
    if processor_type in PORT_CAPACITY_FORMULAS:
        if fps_table.get(whole_rate):
            return fps_table[whole_rate]
        derived = formula_port_capacity(processor_type, use_bit_depth, whole_rate)
        return 0 if derived is None else derived

    for fps in fps_list:
        if fps >= rate:
            return fps_table[fps]
    return 0


def get_low_latency_profile(processor_type):
    return LOW_LATENCY_PROFILES.get(processor_type or 'novastar-armor')


def apply_low_latency_capacity(capacity, processor_type, low_latency):
    """'factor' halves and floors; 'novastar-ll' is geometric and comes back
    unchanged - its (1 - Y/H) derate needs each port's position and is applied
    in calculate_port_assignments instead."""
    if not low_latency or not capacity > 0:
        return capacity
    profile = get_low_latency_profile(processor_type)
    if not profile or not profile.get('supported'):
        return capacity
    cap = profile.get('capacity') or {}
    if cap.get('kind') == 'factor':
        return int(capacity * cap['factor'])
    return capacity


def calculate_port_capacity(bit_depth, frame_rate, processor_type, low_latency=False):
    capacity = lookup_port_capacity(bit_depth, frame_rate, processor_type)
    return apply_low_latency_capacity(capacity, processor_type, low_latency)


def get_low_latency_geometry(layer):
    """The geometric Low Latency rules for this layer, or None."""
    if not layer or not layer.get('lowLatency'):
        return None
    if (layer.get('type') or 'screen') != 'screen':
        return None
    profile = get_low_latency_profile(layer.get('processorType') or 'novastar-armor')
    if not profile or not profile.get('supported'):
        return None
    cap = profile.get('capacity') or {}
    return cap if cap.get('kind') == 'novastar-ll' else None


def low_latency_port_capacity(total, min_y, canvas_height):
    """Capacity of one Low Latency port whose topmost cabinet sits at min_y.
    Y = 0 - a top-aligned port - costs nothing. An unknown height derates
    nothing rather than guessing an H.

    floor((H - Y) x total / H) in integers: the float (1 - Y/H) x total lost a
    pixel (H 720, Y 576 on 1,649,305 gave 329,860 for an exact 329,861)."""
    if not total > 0:
        return 0
    if not canvas_height > 0:
        return total
    y = _num(min_y)
    if y <= 0:
        return total
    if y >= canvas_height:
        return 0
    rest = canvas_height - y
    if float(total).is_integer() and float(rest).is_integer() \
            and float(canvas_height).is_integer():
        return (int(rest) * int(total)) // int(canvas_height)
    return int(math.floor((rest * total) / canvas_height))


def novastar_min_load_width(processor_type):
    """NovaStar 5G's minimum Ethernet-port load width, 0 everywhere else -
    which is "the rule does not exist there", not "the threshold is zero".
    Published under the 5G table only; do not widen it without a source."""
    return 128 if processor_type == 'novastar-5g' else 0


def min_load_width_port_capacity(capacity, processor_type, width, height):
    min_width = novastar_min_load_width(processor_type)
    if not min_width > 0 or not capacity > 0:
        return capacity
    w = _num(width)
    h = _num(height)
    if not w > 0 or not h > 0 or w >= min_width:
        return capacity
    return max(0, capacity - ((min_width - w) * h))


def uses_rectangle_constraint(processor_type):
    return processor_type == 'novastar-armor'


def full_panel_pixels(layer):
    return _num(layer.get('cabinet_width')) * _num(layer.get('cabinet_height'))


def panel_pixel_area(panel):
    if not panel:
        return 0
    return _num(panel.get('width')) * _num(panel.get('height'))


# ── traversal (app-screen-info.js) ───────────────────────────────────────

# The Z twins of the eight snakes (helpers.js FLOW_Z_PATTERNS): every row
# or column starts again from the start side instead of running back.
FLOW_Z_PATTERNS = ('tl-h-z', 'tr-h-z', 'bl-h-z', 'br-h-z',
                   'tl-v-z', 'tr-v-z', 'bl-v-z', 'br-v-z')


def is_z_flow_pattern(pattern):
    return str(pattern or '') in FLOW_Z_PATTERNS


def get_ordered_panels_by_pattern(layer, pattern='tl-h', include_hidden=False):
    """The cabinets of a layer in its flow order.

    Note what a 'custom' pattern does here: it has no '-h'/'-v' suffix, so it
    falls through to the tl default with a vertical-first reading of False.
    That is what the JS does, and the export path only reaches this with a
    custom pattern when the layer has no drawn paths to walk instead.
    """
    panels = layer.get('panels')
    if not layer or not isinstance(panels, list) or not panels:
        return []
    cols = _int(layer.get('columns'))
    rows = _int(layer.get('rows'))
    if cols <= 0 or rows <= 0:
        return []

    panel_map = {}
    for panel in panels:
        panel_map[(_int(panel.get('row')), _int(panel.get('col')))] = panel

    parts = str(pattern).split('-')
    start_corner = parts[0]
    direction = parts[1] if len(parts) > 1 else None

    start_row = 0
    start_col = 0
    row_dir = 1
    col_dir = 1
    if start_corner == 'tr':
        start_col = cols - 1
        col_dir = -1
    elif start_corner == 'bl':
        start_row = rows - 1
        row_dir = -1
    elif start_corner == 'br':
        start_row = rows - 1
        start_col = cols - 1
        row_dir = -1
        col_dir = -1

    ordered = []
    bounce = 0 if is_z_flow_pattern(pattern) else 1

    def take(r, c):
        panel = panel_map.get((r, c))
        if panel is not None and (include_hidden or not _is_placeholder(panel)):
            ordered.append(panel)

    if direction == 'v':
        c = start_col
        while 0 <= c < cols:
            reverse = (abs(c - start_col) * bounce) % 2 == 1
            if reverse:
                r = start_row + (rows - 1) * row_dir
                while 0 <= r < rows:
                    take(r, c)
                    r -= row_dir
            else:
                r = start_row
                while 0 <= r < rows:
                    take(r, c)
                    r += row_dir
            c += col_dir
    else:
        r = start_row
        while 0 <= r < rows:
            reverse = (abs(r - start_row) * bounce) % 2 == 1
            if reverse:
                c = start_col + (cols - 1) * col_dir
                while 0 <= c < cols:
                    take(r, c)
                    c -= col_dir
            else:
                c = start_col
                while 0 <= c < cols:
                    take(r, c)
                    c += col_dir
            r += row_dir

    return ordered


def get_organized_panels_for_units(layer, pattern, is_horizontal_first,
                                   ordered_unit_indices, include_hidden=False):
    """The cabinets of a port, in cable order: each row/column serpentines
    against the one before it, so the run does not fly back across the wall."""
    panels = layer.get('panels')
    if not isinstance(panels, list) or not isinstance(ordered_unit_indices, list):
        return []
    starts_top = str(pattern).startswith('t')
    starts_left = 'l-' in str(pattern)

    panel_map = {}
    for panel in panels:
        panel_map[(_int(panel.get('row')), _int(panel.get('col')))] = panel

    cols = _int(layer.get('columns'))
    rows = _int(layer.get('rows'))
    ordered = []
    # A Z pattern runs every line of the port from the start side.
    bounce = 0 if is_z_flow_pattern(pattern) else 1
    for at, unit_idx in enumerate(ordered_unit_indices):
        unit_pos = at * bounce
        if is_horizontal_first:
            left_to_right = (unit_pos % 2 == 0) if starts_left else (unit_pos % 2 != 0)
            col_range = range(cols) if left_to_right else range(cols - 1, -1, -1)
            for col in col_range:
                panel = panel_map.get((unit_idx, col))
                if panel is None:
                    continue
                if include_hidden or not _is_placeholder(panel):
                    ordered.append(panel)
        else:
            top_to_bottom = (unit_pos % 2 == 0) if starts_top else (unit_pos % 2 != 0)
            row_range = range(rows) if top_to_bottom else range(rows - 1, -1, -1)
            for row in row_range:
                panel = panel_map.get((row, unit_idx))
                if panel is None:
                    continue
                if include_hidden or not _is_placeholder(panel):
                    ordered.append(panel)
    return ordered


# ── rectangle bookkeeping ────────────────────────────────────────────────

def _panel_rect(panel):
    x1 = _num(panel.get('x'))
    y1 = _num(panel.get('y'))
    return {'minX': x1, 'minY': y1,
            'maxX': x1 + _num(panel.get('width')),
            'maxY': y1 + _num(panel.get('height')), 'count': 1}


def _union_rect(rect, panel):
    if rect['count'] == 0:
        return _panel_rect(panel)
    r = _panel_rect(panel)
    return {'minX': min(rect['minX'], r['minX']), 'minY': min(rect['minY'], r['minY']),
            'maxX': max(rect['maxX'], r['maxX']), 'maxY': max(rect['maxY'], r['maxY']),
            'count': rect['count'] + 1}


def _rect_area(rect):
    if not rect or rect['count'] == 0:
        return 0
    return (rect['maxX'] - rect['minX']) * (rect['maxY'] - rect['minY'])


def _empty_rect():
    return {'minX': 0, 'minY': 0, 'maxX': 0, 'maxY': 0, 'count': 0}


# ── the Port order switch (app-port-routing.js portNumbersStack) ──────

def port_numbers_stack(layer, is_horizontal_first):
    """True when Organized's runs cut from long lines are numbered stack by
    stack: Down on a horizontal-first pattern, Across on a vertical one.
    A screen never switched (no portNumberOrder) numbers along its lines,
    the numbering before the switch: Across when horizontal first, Down
    when vertical first."""
    if (layer.get('portMappingMode') or 'organized') != 'organized':
        return False
    order = layer.get('portNumberOrder')
    if order not in ('across', 'down'):
        order = 'across' if is_horizontal_first else 'down'
    return order == 'down' if is_horizontal_first else order == 'across'


def split_run_stacks(infos):
    """The stack each cut run belongs to, for one stretch of cut lines
    (app-port-routing.js _splitRunStacks). `infos` in flow order, each
    {'line', 'seg', 'pos'}, `pos` being where the run's first cabinet sits
    along the line counted from the start side. A line's cut is the
    spacing of its run starts from its own first run; the stacks are the
    cut most lines share (the finer cut on a tie, then the first line's).
    A line in step with it (spaced the same wherever both have a run)
    numbers by place, stack `seg`; a run of a line cut another way is in
    the last stack starting at or before its first cabinet. Without
    positions every run's stack is its `seg`."""
    if not infos or not all(isinstance(i.get('pos'), (int, float)) for i in infos):
        return [i['seg'] for i in infos]
    by_line = {}
    for i in infos:
        by_line.setdefault(i['line'], []).append(i)
    cuts = []
    for line, items in by_line.items():
        starts = [i['pos'] for i in sorted(items, key=lambda i: i['seg'])]
        rel = [p - starts[0] for p in starts]
        cuts.append({'line': line, 'starts': starts, 'rel': rel, 'key': tuple(rel)})
    tally = {}
    for c in cuts:
        if c['key'] not in tally:
            tally[c['key']] = {'first': c, 'lines': 0}
        tally[c['key']]['lines'] += 1
    ref = None
    for t in tally.values():
        if (ref is None or t['lines'] > ref['lines']
                or (t['lines'] == ref['lines']
                    and len(t['first']['rel']) > len(ref['first']['rel']))):
            ref = t
    ref_rel = ref['first']['rel']
    in_step = [c for c in cuts
               if all(k >= len(ref_rel) or p == ref_rel[k] for k, p in enumerate(c['rel']))]
    stepped = {c['line'] for c in in_step}
    longest = ref['first']
    for c in in_step:
        if len(c['rel']) > len(longest['rel']):
            longest = c
    stack_starts = [ref['first']['starts'][0] + r for r in longest['rel']]
    stacks = []
    for i in infos:
        if i['line'] in stepped:
            stacks.append(i['seg'])
            continue
        stack = 0
        for k, start in enumerate(stack_starts):
            if start <= i['pos']:
                stack = k
        stacks.append(stack)
    return stacks


def stack_split_runs(runs):
    """Inside every unbroken stretch of runs cut from long lines, the first
    run of each line first, then the second of each, and so on; any other
    run ends the stretch and keeps its place. A stable permutation. A line
    cut differently from the stacks puts each run under the stack its first
    cabinet sits under, in line order (split_run_stacks; the owner's
    ruling, 2026-11-02)."""
    out = []
    block = []

    def flush():
        stacks = split_run_stacks([info for _, info, _ in block])
        keyed = [(stack, info['line'], info['seg'], at, run)
                 for stack, (at, info, run) in zip(stacks, block)]
        keyed.sort(key=lambda x: x[:4])
        out.extend(x[4] for x in keyed)
        del block[:]

    for at, run in enumerate(runs):
        info = run.get('split')
        if info:
            block.append((at, info, run))
            continue
        flush()
        out.append(run)
    flush()
    return out


def stack_line_leftovers(runs, cells_of, along_of, join):
    """The leftover at the end of each cut line stacks with the leftovers
    of the lines after it (app-port-routing.js _stackLineLeftovers; the
    owner's ruling, 2026-11-04). The last run of every line cut into two or
    more, where the next line's last run sits in exactly the same columns
    (rows, vertical first), is one port with it while `join(acc, next, n)`
    says the port carries line n of the stack; None ends the stack. The
    stacked run keeps the top line's 'split'. Edits `runs` in place and
    returns how many runs were folded into others."""
    cuts = {}
    last = {}
    for i, run in enumerate(runs):
        info = run.get('split') if run else None
        if not info:
            continue
        cuts[info['line']] = cuts.get(info['line'], 0) + 1
        last[info['line']] = i
    lines = sorted(line for line in last if cuts[line] > 1)

    def span(run):
        return tuple(sorted(along_of(c) for c in cells_of(run)))

    folded = set()
    k = 0
    while k < len(lines):
        at = last[lines[k]]
        want = span(runs[at])
        acc = runs[at]
        n = 1
        while k + n < len(lines) and lines[k + n] == lines[k] + n:
            nxt_at = last[lines[k + n]]
            if span(runs[nxt_at]) != want:
                break
            joined = join(acc, runs[nxt_at], n)
            if joined is None:
                break
            acc = joined
            folded.add(nxt_at)
            n += 1
        runs[at] = acc
        k += n
    if folded:
        runs[:] = [r for i, r in enumerate(runs) if i not in folded]
    return len(folded)


# ── the port walk (app-export-io.js calculatePortAssignments) ────────────

def port_number_order_matters(layer):
    """app-screen-info.js portNumberOrderMatters: does the Port order
    switch change anything on this screen? Only in Organized, outside Low
    Latency, and only where a row or column is cut into more than one
    port: an automatic screen asked in its own pattern, a custom one in a
    horizontal and a vertical pattern."""
    if not layer or (layer.get('type') or 'screen') != 'screen':
        return False
    if (layer.get('portMappingMode') or 'organized') != 'organized':
        return False
    if get_low_latency_geometry(layer):
        return False
    flow = layer.get('flowPattern') or 'tl-h'
    for pattern in (('tl-h', 'tl-v') if flow == 'custom' else (flow,)):
        stats = {}
        calculate_port_assignments(dict(layer, flowPattern=pattern), stats=stats)
        if stats.get('split'):
            return True
    return False


def calculate_port_assignments(layer, canvas_height=0, warnings=None, stats=None):
    """Cabinets to ports, as the app computes them.

    Returns a list of {'panel', 'port', 'is_port_start', 'pixel_index'} with
    1-based ports, or [] when the layer cannot be mapped at all - an
    unpublished frame rate, or one cabinet too big for an empty port. Both are
    hard errors in the app too; it draws ERROR rather than a plausible map, and
    this returns nothing rather than writing one into a show file.
    """
    if not layer or not isinstance(layer.get('panels'), list):
        return []

    bit_depth = _int(layer.get('bitDepth') or 8, 8)
    frame_rate = _num(layer.get('frameRate') or 60)
    processor_type = layer.get('processorType') or 'novastar-armor'
    mapping_mode = layer.get('portMappingMode') or 'organized'
    port_capacity = calculate_port_capacity(
        bit_depth, frame_rate, processor_type, bool(layer.get('lowLatency')))
    pattern = layer.get('flowPattern') or 'tl-h'
    if pattern == 'custom':
        # The automatic pattern a custom screen remembers, as the app
        # walks it (_portNumberPattern).
        last = layer.get('lastFlowPattern')
        pattern = last if last and last != 'custom' else 'tl-h'
    rect_constraint = uses_rectangle_constraint(processor_type)
    is_organized = mapping_mode == 'organized'
    is_horizontal_first = '-h' in str(pattern)
    starts_top = str(pattern).startswith('t')
    starts_left = 'l-' in str(pattern)
    panel_pixels = full_panel_pixels(layer)
    ll_geometry = get_low_latency_geometry(layer)
    min_load_width = novastar_min_load_width(processor_type)

    if port_capacity <= 0 or panel_pixels <= 0:
        if warnings is not None and port_capacity <= 0:
            warnings.warn(
                'no-capacity-%s' % layer.get('id'),
                'layer %s ("%s"): %s publishes no port capacity at %s-bit / %g Hz, '
                'so NO ports could be assigned and every cabinet is written as a '
                'placeholder. Pick a published frame rate.'
                % (layer.get('id'), layer.get('name'), processor_type, bit_depth, frame_rate))
        return []

    # Per-run overrides (app-run-overrides.js): a cabinet on one of this
    # layer's hand-drawn override cables is already fed, so the automatic
    # walk lays over everything else, the overridden numbers are skipped when
    # the walk's ports are numbered, and the override cables are folded in on
    # their own numbers. Empty for every layer without overrides, which keeps
    # the walk below exactly what it always was. Only this layer's own cables
    # are read - an override drawn onto a group peer is the crossing gap
    # crossing_groups() already names.
    # The ports a Clear Ports left (app-clear-runs.js): their numbers held
    # and their cabinets unwired, out of the walk until they are drawn.
    held_nums, held_cells = cleared_ports(layer)
    reserved = sorted(set(override_port_numbers(layer)) | set(held_nums))
    override_runs = _override_runs(layer) if reserved else []
    claimed = {id(item['panel']) for _, items in override_runs for item in items}
    if held_cells:
        claimed |= {id(p) for p in layer.get('panels') or []
                    if isinstance(p, dict) and (_num(p.get('row')), _num(p.get('col'))) in held_cells}

    def unclaimed(panels):
        return [p for p in panels if id(p) not in claimed] if claimed else panels

    def with_overrides(assignments):
        if not reserved:
            return assignments
        for _, items in override_runs:
            assignments.extend(items)
        # Ascending port order, stable, so cabinets within a port keep their
        # feed order - the shape the app's own merge produces.
        assignments.sort(key=lambda a: a['port'])
        return assignments

    ordered_for_capacity = unclaimed(
        get_ordered_panels_by_pattern(layer, pattern, rect_constraint))
    if not ordered_for_capacity:
        return with_overrides([])

    ports = []
    capacity_error = [None]

    def capacity_for_rect(base, rect):
        if min_load_width > 0 and rect and rect['count'] > 0:
            return min_load_width_port_capacity(
                base, processor_type, rect['maxX'] - rect['minX'], rect['maxY'] - rect['minY'])
        return base

    def raise_capacity_error(unit_type, unit_count):
        capacity_error[0] = {'unitType': unit_type, 'unitCount': unit_count}

    if ll_geometry:
        # Low Latency: no port-width cap (NovaStar removed the 512 px figure
        # their older manuals print), but ports load as vertical runs from the
        # top of the canvas and a port whose topmost cabinet sits at Y keeps
        # only (1 - Y/H). The traversal stays the USER'S flow pattern.
        height = canvas_height if ll_geometry.get('yDerate') else 0
        if ll_geometry.get('yDerate') and not height > 0 and warnings is not None:
            warnings.warn(
                'll-no-height-%s' % layer.get('id'),
                'layer %s ("%s"): Low Latency is on but its canvas has no '
                'height, so the (1 - Y/H) derate was NOT applied. Port count may be '
                'optimistic.' % (layer.get('id'), layer.get('name')))

        def capacity_at_y(min_y):
            if ll_geometry.get('yDerate'):
                return low_latency_port_capacity(port_capacity, min_y, height)
            return port_capacity

        def port_limit(min_y, bounds):
            # Order of operations is a decision: the table value, then the
            # (1 - Y/H) derate, THEN the 5G narrow-port penalty off what is
            # left. The other way round would scale the penalty by (1 - Y/H).
            return capacity_for_rect(capacity_at_y(min_y), bounds)

        ll_panels = [p for p in unclaimed(get_ordered_panels_by_pattern(layer, pattern, False))
                     if panel_pixel_area(p) > 0]
        if not ll_panels:
            return with_overrides([])

        current = None
        for panel in ll_panels:
            if capacity_error[0]:
                break
            area = panel_pixel_area(panel)
            y = _num(panel.get('y'))
            solo_rect = _panel_rect(panel) if rect_constraint else None
            solo_load = _rect_area(solo_rect) if rect_constraint else area
            solo_bounds = _panel_rect(panel) if min_load_width > 0 else None
            if current:
                # Adding a cabinet can only pull the port's top edge UP, so
                # re-derate against the candidate Y.
                cand_min_y = min(current['minY'], y)
                cand_rect = _union_rect(current['rect'], panel) if rect_constraint else None
                cand_load = (_rect_area(cand_rect) if rect_constraint
                             else current['load'] + area)
                cand_bounds = (_union_rect(current['bounds'], panel)
                               if min_load_width > 0 else None)
                if cand_load <= port_limit(cand_min_y, cand_bounds):
                    current['panels'].append(panel)
                    current['load'] = cand_load
                    current['minY'] = cand_min_y
                    current['rect'] = cand_rect
                    current['bounds'] = cand_bounds
                    continue
                ports.append(current)
                current = None
            # Only now, opening a fresh port, is a lone cabinet judged at its
            # OWN Y. Testing this first would fail a cabinet low on the canvas
            # that fits perfectly well on a port opened higher up.
            if solo_load > port_limit(y, solo_bounds):
                raise_capacity_error('panel', 1)
                break
            current = {'panels': [panel], 'load': solo_load, 'minY': y,
                       'rect': solo_rect, 'bounds': solo_bounds}
        if current and not capacity_error[0]:
            ports.append(current)
        if capacity_error[0]:
            ports = []

    elif is_organized:
        if is_horizontal_first:
            unit_indices = [i if starts_top else (_int(layer.get('rows')) - 1 - i)
                            for i in range(_int(layer.get('rows')))]
        else:
            unit_indices = [i if starts_left else (_int(layer.get('columns')) - 1 - i)
                            for i in range(_int(layer.get('columns')))]

        def unit_panels(idx):
            key = 'row' if is_horizontal_first else 'col'
            return [p for p in ordered_for_capacity if _int(p.get(key)) == idx]

        def bounding_rect_load(unit_idx_list):
            if not rect_constraint:
                # Non-rectangle processors: sum actual pixel areas.
                return sum(sum(panel_pixel_area(p) for p in unit_panels(idx))
                           for idx in unit_idx_list)
            # Rectangle constraint (Armor / 1G): the processor reserves the
            # pixel rectangle enclosing every visible cabinet in the port, so
            # half-tiles contribute their reduced footprint, not a whole cell.
            rect = _empty_rect()
            for idx in unit_idx_list:
                for p in unit_panels(idx):
                    if not _is_placeholder(p):
                        rect = _union_rect(rect, p)
            return _rect_area(rect)

        def capacity_for_units(unit_idx_list):
            if not min_load_width > 0:
                return port_capacity
            bounds = _empty_rect()
            for idx in unit_idx_list:
                for p in unit_panels(idx):
                    if not _is_placeholder(p):
                        bounds = _union_rect(bounds, p)
            return capacity_for_rect(port_capacity, bounds)

        def split_unit(unit_idx, line_pos):
            # One line no port carries whole, cut into ports along its length
            # (calculatePortAssignments' splitUnit): the Armor / 1G reserved
            # rectangle, the 5G narrow-port penalty, half tiles at their own
            # size, hidden and blank cabinets skipped. None when one cabinet
            # alone is over a port.
            along = 'col' if is_horizontal_first else 'row'
            forward = starts_left if is_horizontal_first else starts_top
            cells = [p for p in unit_panels(unit_idx)
                     if not _is_placeholder(p) and panel_pixel_area(p) > 0]
            cells.sort(key=lambda p: _int(p.get(along)), reverse=not forward)
            segments = []
            seg = None
            for panel in cells:
                area = panel_pixel_area(panel)
                if seg is not None:
                    cand_rect = _union_rect(seg['rect'], panel)
                    cand_load = _rect_area(cand_rect) if rect_constraint else seg['load'] + area
                    if cand_load <= capacity_for_rect(port_capacity, cand_rect):
                        seg['panels'].append(panel)
                        seg['rect'] = cand_rect
                        seg['load'] = cand_load
                        continue
                    segments.append(seg)
                    seg = None
                solo_rect = _panel_rect(panel)
                solo_load = _rect_area(solo_rect) if rect_constraint else area
                if solo_load > capacity_for_rect(port_capacity, solo_rect):
                    return None
                at = _int(panel.get(along))
                seg = {'panels': [panel], 'rect': solo_rect, 'load': solo_load,
                       'unitIndices': [unit_idx],
                       'split': {'line': line_pos, 'seg': len(segments),
                                 'pos': at if forward else -at}}
            if seg is not None:
                segments.append(seg)
            return segments

        current = {'unitIndices': [], 'load': 0}
        for line_pos, unit_idx in enumerate(unit_indices):
            all_in_unit = unit_panels(unit_idx)
            if not all_in_unit:
                continue
            visible = [p for p in all_in_unit if not _is_placeholder(p)]
            if not visible:
                continue

            if rect_constraint:
                rect = _empty_rect()
                for p in visible:
                    rect = _union_rect(rect, p)
                single_unit_load = _rect_area(rect)
            else:
                single_unit_load = sum(panel_pixel_area(p) for p in all_in_unit)

            # Judged against the capacity THIS unit has: on 5G a single narrow
            # column is penalized in its own right.
            #
            # v1.6.0: a line too long for one port is SPLIT along its length
            # (the owner's ruling, 2026-11-01): the port in hand closes, the
            # line is cut into ports of as many whole cabinets as fit, read
            # from the pattern's start side, and the last takes the
            # remainder. None of them snakes on from mid-line; the
            # remainders alone stack after the walk (stack_line_leftovers).
            # Only a single cabinet bigger than a port is still an error.
            if single_unit_load > capacity_for_units([unit_idx]):
                if current['unitIndices']:
                    current['load'] = bounding_rect_load(current['unitIndices'])
                    ports.append(current)
                current = {'unitIndices': [], 'load': 0}
                segments = split_unit(unit_idx, line_pos)
                if segments is None:
                    raise_capacity_error('panel', 1)
                    break
                ports.extend(segments)
                continue

            candidate = current['unitIndices'] + [unit_idx]
            candidate_load = bounding_rect_load(candidate)
            if current['unitIndices'] and candidate_load > capacity_for_units(candidate):
                current['load'] = bounding_rect_load(current['unitIndices'])
                ports.append(current)
                current = {'unitIndices': [unit_idx], 'load': single_unit_load}
            else:
                current['unitIndices'].append(unit_idx)
                current['load'] = candidate_load

        if capacity_error[0]:
            ports = []
        elif current['load'] > 0 or current['unitIndices']:
            ports.append(current)
        # The leftovers of consecutive cut lines in the same columns stack
        # into one port while it carries them (stack_line_leftovers, the
        # owner's ruling of 2026-11-04).
        along_key = 'col' if is_horizontal_first else 'row'
        snakes = not is_z_flow_pattern(pattern)

        def join_leftovers(acc, nxt, n):
            rect = acc['rect']
            for p in nxt['panels']:
                rect = _union_rect(rect, p)
            load = _rect_area(rect) if rect_constraint else acc['load'] + nxt['load']
            if load > capacity_for_rect(port_capacity, rect):
                return None
            back = snakes and n % 2 == 1
            return {'panels': acc['panels'] + (nxt['panels'][::-1] if back else nxt['panels']),
                    'rect': rect, 'load': load,
                    'unitIndices': acc['unitIndices'] + nxt['unitIndices'],
                    'split': acc['split']}

        if ports:
            stack_line_leftovers(ports, lambda run: run['panels'],
                                 lambda p: _int(p.get(along_key)), join_leftovers)
        # `stats['split']`: whether the Port order switch has anything to
        # number (port_number_order_matters).
        if stats is not None:
            stats['split'] = any(p.get('split') for p in ports)
        # The Port order switch: the runs cut from long lines keep their
        # cabinets and only change number (port_numbers_stack).
        if ports and port_numbers_stack(layer, is_horizontal_first):
            ports = stack_split_runs(ports)

    elif rect_constraint:
        # Max Capacity on a rectangle-constraint processor. The load is the
        # rectangle the processor reserves around the port's visible cabinets,
        # grown one cabinet at a time; a plain sum would under-count it and
        # emit a map that over-fills the port.
        current = {'panels': [], 'load': 0}
        current_rect = _empty_rect()
        for panel in ordered_for_capacity:
            if capacity_error[0]:
                break
            # Hidden cabinets sit physically inside the reserved rectangle, so
            # they are skipped outright rather than allowed to grow it: one
            # falling inside the visible rect is already paid for.
            if _is_placeholder(panel):
                continue
            if panel_pixel_area(panel) <= 0:
                continue
            solo_load = _rect_area(_panel_rect(panel))
            if solo_load > port_capacity:
                raise_capacity_error('panel', 1)
                break
            candidate_rect = _union_rect(current_rect, panel)
            candidate_load = _rect_area(candidate_rect)
            if current['panels'] and candidate_load > port_capacity:
                current['load'] = _rect_area(current_rect)
                ports.append(current)
                current_rect = _panel_rect(panel)
                current = {'panels': [panel], 'load': solo_load}
            else:
                current['panels'].append(panel)
                current_rect = candidate_rect
                current['load'] = candidate_load
        if capacity_error[0]:
            ports = []
        elif current['panels']:
            ports.append(current)

    else:
        current = {'panels': [], 'load': 0}
        current_bounds = _empty_rect() if min_load_width > 0 else None
        for panel in ordered_for_capacity:
            if capacity_error[0]:
                break
            panel_load = panel_pixel_area(panel)
            if panel_load <= 0:
                continue
            candidate_bounds = _union_rect(current_bounds, panel) if current_bounds else None
            if (current['load'] > 0
                    and current['load'] + panel_load > capacity_for_rect(port_capacity,
                                                                         candidate_bounds)):
                ports.append(current)
                current = {'panels': [], 'load': 0}
                current_bounds = _empty_rect() if min_load_width > 0 else None
            # A cabinet that does not fit on an empty port is a hard error on
            # every pixel-sum processor, not only 5G (whose narrow-port
            # penalty is what capacity_for_rect adds) - the same ERROR the
            # Organized, Low Latency and Armor branches raise.
            if (current['load'] == 0
                    and panel_load > capacity_for_rect(port_capacity, _panel_rect(panel))):
                raise_capacity_error('panel', 1)
                break
            if not _is_placeholder(panel):
                current['panels'].append(panel)
            if current_bounds is not None:
                current_bounds = _union_rect(current_bounds, panel)
            current['load'] += panel_load
        if capacity_error[0]:
            ports = []
        elif current['load'] > 0 or current['panels']:
            ports.append(current)

    if capacity_error[0]:
        if warnings is not None:
            err = capacity_error[0]
            warnings.warn(
                'capacity-error-%s' % layer.get('id'),
                'layer %s ("%s"): one %s does not fit on a port at %s-bit / %g Hz, '
                'which the app reports as ERROR rather than a map. NO ports were '
                'assigned for this layer and its cabinets are written as '
                'placeholders.' % (layer.get('id'), layer.get('name'),
                                   err['unitType'], bit_depth, frame_rate))
        return []

    assignments = []
    next_port = [1]

    def take_port_num():
        # The walk's ports take 1, 2, 3... skipping every overridden number.
        while next_port[0] in reserved:
            next_port[0] += 1
        num = next_port[0]
        next_port[0] += 1
        return num

    for port in ports:
        if is_organized and not ll_geometry and 'panels' not in port:
            port_panels = unclaimed(get_organized_panels_for_units(
                layer, pattern, is_horizontal_first, port.get('unitIndices') or [], False))
        else:
            port_panels = port.get('panels') or []
        port_num = take_port_num()
        pixel_index = 0
        for panel_idx, panel in enumerate(port_panels):
            assignments.append({'panel': panel, 'port': port_num,
                                'is_port_start': panel_idx == 0,
                                'pixel_index': pixel_index})
            pixel_index += panel_pixel_area(panel)
    return with_overrides(assignments)


def _drawn_port_number(key):
    """The port number a customPortPaths key names, or None when it names
    none (not a whole number, or below 1)."""
    try:
        n = int(key)
    except (TypeError, ValueError):
        return None
    return n if n >= 1 else None


def _drawn_path_assignments(layer, num, path, pixel_step):
    """One drawn cable as assignment items on port NUM, in drawn order.

    A step naming a group PEER (layerId) is left out rather than landed on
    this layer's cabinet at the same row and column, which is a different
    cabinet - see the known gap in custom_port_assignments."""
    panel_map = {}
    for panel in layer.get('panels') or []:
        panel_map[(_int(panel.get('row')), _int(panel.get('col')))] = panel
    own_id = layer.get('id')
    out = []
    pixel_index = 0
    for idx, step in enumerate(path or []):
        if not isinstance(step, dict):
            continue
        step_layer = step.get('layerId')
        if step_layer is not None and step_layer != own_id:
            continue
        panel = panel_map.get((_int(step.get('row')), _int(step.get('col'))))
        if panel is None or _is_placeholder(panel):
            continue
        out.append({'panel': panel, 'port': num,
                    'is_port_start': idx == 0,
                    'pixel_index': pixel_index})
        pixel_index += pixel_step
    return out


def custom_port_assignments(layer, warnings=None):
    """Cabinets to ports from the user's DRAWN cables.

    customPortPaths is {"<port>": [{col, row}, ...]} - the order the cable was
    drawn IS the chain order, so nothing is re-sorted here. Each cable keeps
    the port number it was DRAWN as: ports drawn as 1 and 4 export as 1 and 4,
    the same highest-drawn numbering the app reports for a custom screen. They
    used to be renumbered by position, so that pair exported as 1 and 2.

    KNOWN GAP, not fixed here: a step may carry `layerId` naming a group PEER
    (v0.11.0 cross-member cables). The panel map is built from this layer's
    own panels and the step's layerId is ignored, so a crossing step lands on
    the OWNER's cabinet at that row and column - a different cabinet, or none.
    Cross-member routing in the .scr is one job, and it is not this one; see
    crossing_groups() for the automatic half of the same gap.
    """
    paths = layer.get('customPortPaths') or {}
    if not isinstance(paths, dict) or not paths:
        return []

    panel_map = {}
    for panel in layer.get('panels') or []:
        panel_map[(_int(panel.get('row')), _int(panel.get('col')))] = panel

    numbered = sorted((n, k) for n, k in ((_drawn_port_number(k), k) for k in paths)
                      if n is not None)
    unnumbered = [k for k in paths if _drawn_port_number(k) is None]
    # A key that names no port cannot keep a number it does not have. It goes
    # after the highest drawn port, in file order, and says so rather than
    # being dropped.
    next_free = (numbered[-1][0] if numbered else 0) + 1
    ordered = list(numbered)
    for key in unnumbered:
        if warnings is not None:
            warnings.warn('custom-port-key-%s-%s' % (layer.get('id'), key),
                          'layer %s ("%s"): custom cable port key %r is not a '
                          'port number; it was written as port %d, after the '
                          'highest drawn port.'
                          % (layer.get('id'), layer.get('name'), key, next_free))
        ordered.append((next_free, key))
        next_free += 1

    assignments = []
    pixel_step = full_panel_pixels(layer)
    for port_no, key in ordered:
        path = paths[key] or []
        pixel_index = 0
        placed = 0
        for idx, step in enumerate(path):
            panel = panel_map.get((_int(step.get('row')), _int(step.get('col'))))
            if panel is None or _is_placeholder(panel):
                continue
            assignments.append({'panel': panel, 'port': port_no,
                                'is_port_start': idx == 0,
                                'pixel_index': pixel_index})
            pixel_index += pixel_step
            placed += 1
        if not placed and warnings is not None:
            warnings.warn('custom-empty-%s-%s' % (layer.get('id'), key),
                          'layer %s ("%s"): drawn cable for port %s reaches no visible '
                          'cabinet; that port is empty in the .scr.'
                          % (layer.get('id'), layer.get('name'), key))
    return assignments


def override_port_numbers(layer):
    """app-run-overrides.js getOverrideNums: the port numbers a person took
    over on an automatic screen - whole numbers >= 1, deduped, ascending.
    A screen in whole-screen custom has none (its paths are all drawn)."""
    if layer.get('flowPattern') == 'custom':
        return []
    raw = layer.get('customPortOverrides')
    if not isinstance(raw, list):
        return []
    out = []
    for value in raw:
        # parseInt(v, 10): the leading whole number, so 3, "3" and 3.0 are 3.
        m = re.match(r'\s*([+-]?\d+)', str(value))
        if not m:
            continue
        n = int(m.group(1))
        if n >= 1 and n not in out:
            out.append(n)
    return sorted(out)


def cleared_ports(layer):
    """app-clear-runs.js getClearedRuns, data side: the port numbers a
    Clear Ports holds and the cells of this screen's own cabinets it left
    unwired, as (numbers, {(row, col)}). None of either on whole-screen
    custom or where nothing is cleared."""
    if layer.get('flowPattern') == 'custom':
        return [], set()
    raw = layer.get('customPortCleared')
    if not isinstance(raw, dict):
        return [], set()
    nums = []
    for value in raw.get('nums') or []:
        m = re.match(r'\s*([+-]?\d+)', str(value))
        if m and int(m.group(1)) >= 1 and int(m.group(1)) not in nums:
            nums.append(int(m.group(1)))
    if not nums:
        return [], set()
    own = str(layer.get('id'))
    cells = set()
    for cell in raw.get('cells') or []:
        if not isinstance(cell, dict):
            continue
        peer = cell.get('layerId')
        if peer not in (None, '') and str(peer) != own:
            continue
        cells.add((_num(cell.get('row')), _num(cell.get('col'))))
    return sorted(nums), cells


def _override_runs(layer):
    """This layer's own overridden runs: [(num, [assignment items])], empty
    cables dropped (an empty override still reserves its number)."""
    paths = layer.get('customPortPaths') or {}
    if not isinstance(paths, dict):
        paths = {}
    pixel_step = full_panel_pixels(layer)
    runs = []
    for num in override_port_numbers(layer):
        path = paths.get(str(num)) or paths.get(num) or []
        items = _drawn_path_assignments(layer, num, path, pixel_step)
        if items:
            runs.append((num, items))
    return runs


def assignments_for_layer(layer, canvas_height=0, warnings=None):
    """The layer's port map, from its drawn cables when it has them."""
    if (layer.get('flowPattern') == 'custom') and (layer.get('customPortPaths') or {}):
        return custom_port_assignments(layer, warnings)
    if layer.get('flowPattern') == 'custom' and warnings is not None:
        warnings.warn(
            'custom-no-paths-%s' % layer.get('id'),
            'layer %s ("%s"): flow pattern is Custom but no cables are drawn, so the '
            'default top-left traversal was used instead.'
            % (layer.get('id'), layer.get('name')))
    return calculate_port_assignments(layer, canvas_height, warnings)


# ── project -> sections ──────────────────────────────────────────────────

def _is_placeholder(panel):
    """A cabinet that carries no data. Hidden and the legacy blank flag are
    both a gap in the wall (owner: a blank does not exist): every walk above
    leaves them out the same way, and the .scr writes both as NovaStar's
    placeholder (sender 0xFF, port 1, chain 1) rather than routing a port to
    nothing."""
    return bool(panel.get('hidden')) or bool(panel.get('blank'))


def _canvas_offsets(layer):
    """How much to add to a panel's x/y to reach canvas coordinates.

    The server builds panels with the layer offset ALREADY in them - a layer at
    offset_x 2580 has its first column at x 2580 - and the app's own math
    relies on that. A project written by hand may not, so the two are told
    apart by whether the leftmost cabinet already sits at the offset. They only
    coincide when the offset is 0, where the answer is the same either way.
    """
    panels = layer.get('panels') or []
    if not panels:
        return 0.0, 0.0
    off_x = _num(layer.get('offset_x'))
    off_y = _num(layer.get('offset_y'))
    min_x = min(_num(p.get('x')) for p in panels)
    min_y = min(_num(p.get('y')) for p in panels)
    dx = 0.0 if abs(min_x - off_x) < 0.5 else off_x
    dy = 0.0 if abs(min_y - off_y) < 0.5 else off_y
    return dx, dy


def build_canvas_section(project, canvas, canvas_index, layers, warnings):
    """One canvas -> one section dict for build_multi_screen_scr.

    The section's grid is derived from where the cabinets actually ARE. Layers
    on the same canvas sit at different offsets and can mix cabinet sizes, so
    the columns are the distinct cabinet left edges across the whole canvas and
    the rows are the distinct top edges. A cabinet's grid index is the position
    of its own edge in those lists.
    """
    cabinets = []
    port_base = 0
    canvas_height = _num(canvas.get('raster_height'))

    for layer in layers:
        dx, dy = _canvas_offsets(layer)
        assignments = assignments_for_layer(layer, canvas_height, warnings)

        # Chain order is a per-port counter in path order, starting at 0 -
        # the same convention the round trip reads back out of a real file.
        chain_counters = collections.Counter()
        routed = {}
        max_port = 0
        for a in assignments:
            panel = a['panel']
            if _is_placeholder(panel):
                # The walks drop a legacy blank exactly like hidden now, so
                # this only catches a path that still names one. It carries
                # no data, so the port slot is given back rather than written.
                if panel.get('blank') and not panel.get('hidden'):
                    warnings.warn(
                        'blank-routed-%s' % layer.get('id'),
                        'layer %s ("%s"): a blank cabinet was assigned a port by the '
                        'traversal; it is written as a placeholder instead.'
                        % (layer.get('id'), layer.get('name')))
                continue
            key = (_int(panel.get('col')), _int(panel.get('row')))
            if key in routed:
                continue
            port = port_base + a['port']
            routed[key] = (port, chain_counters[port])
            chain_counters[port] += 1
            max_port = max(max_port, a['port'])

        for panel in layer.get('panels') or []:
            key = (_int(panel.get('col')), _int(panel.get('row')))
            port, chain = routed.get(key, (0, 0))
            cabinets.append({
                'x': _num(panel.get('x')) + dx,
                'y': _num(panel.get('y')) + dy,
                'w': _num(panel.get('width')),
                'h': _num(panel.get('height')),
                'port_num': port,
                'chain_order': chain,
                'hidden': _is_placeholder(panel) or port == 0,
                'layer_id': layer.get('id'),
                'layer_name': layer.get('name'),
            })

        if max_port:
            # Ports are numbered per layer in the app, all starting at 1. A
            # canvas is one sending card, so a second layer's port 1 would
            # collide with the first layer's; later layers are shifted up
            # instead. Which run lands on which physical port is then a
            # decision this tool made, not one the user drew.
            if port_base:
                warnings.warn(
                    'port-offset-%s' % layer.get('id'),
                    'layer %s ("%s") shares canvas "%s" with an earlier layer, so its '
                    'ports were renumbered %d-%d to avoid colliding on the sending '
                    'card. Check that against the real cabling.'
                    % (layer.get('id'), layer.get('name'), canvas.get('name'),
                       port_base + 1, port_base + max_port))
            port_base += max_port

    if not cabinets:
        return None

    xs = sorted({round(c['x'], 3) for c in cabinets})
    ys = sorted({round(c['y'], 3) for c in cabinets})
    col_of = {x: i for i, x in enumerate(xs)}
    row_of = {y: i for i, y in enumerate(ys)}
    cols = len(xs)
    rows = len(ys)

    widths = collections.Counter(int(c['w']) for c in cabinets if c['w'] > 0)
    heights = collections.Counter(int(c['h']) for c in cabinets if c['h'] > 0)
    pw = widths.most_common(1)[0][0] if widths else 0
    ph = heights.most_common(1)[0][0] if heights else 0

    if len(widths) > 1 or len(heights) > 1:
        warnings.warn(
            'mixed-sizes-%s' % canvas.get('id'),
            'canvas "%s" mixes cabinet sizes (%s wide, %s high). Each cabinet keeps '
            'its own geometry, but the section grid is one cell per distinct edge, so '
            'it has cells no cabinet sits in.'
            % (canvas.get('name'), sorted(widths), sorted(heights)))

    # Every cell in the bounding grid is written - the encoder walks cols*rows
    # and a cell it finds nothing for would be emitted as a REAL cabinet on
    # port 1. So the holes are filled explicitly with placeholders.
    grid = {}
    for cab in cabinets:
        key = (col_of[round(cab['x'], 3)], row_of[round(cab['y'], 3)])
        if key in grid:
            warnings.warn(
                'overlap-%s' % canvas.get('id'),
                'canvas "%s": two cabinets share grid cell %s (layers %s and %s). The '
                'first one wins; the other is not in the .scr.'
                % (canvas.get('name'), key, grid[key]['layer_name'], cab['layer_name']))
            continue
        grid[key] = cab

    # The format reserves the last cell of the binary's last row - binary
    # (cols-1, rows-1), which the encoder's rotation makes the app's top row,
    # last column - for the section terminator. NovaStar makes room for it by
    # sliding that one row a single cell LEFT: the record at binary column c
    # carries the routing of the cabinet the app draws at column c+1, and the
    # cabinet in app column 0 is pushed off the grid entirely. Every other row
    # is untouched. Verified against all 16 sections of the reference corpus:
    # in each one exactly one port is missing exactly one link of its chain,
    # and it is always the top-left cabinet's.
    #
    # Only the ROUTING slides. Geometry stays with the cell it is drawn in -
    # each record keeps the x/y/w/h of its own grid position - which is what
    # the reference files show and what keeps a mixed-size wall in one piece.
    def routing_source(col, row):
        return grid.get((col + 1, row)) if row == 0 else grid.get((col, row))

    panels = []
    for col in range(cols):
        for row in range(rows):
            cab = grid.get((col, row))
            route = routing_source(col, row)
            # `row` here is the app row - 0 is the top of the wall - and the
            # encoder lands it at binary row (row - 1) % rows. The Y written is
            # that BINARY row's line, not the cabinet's own, because that is
            # what NovaStar writes: across the reference corpus every record
            # sits on the uniform grid y = screen_y + binary_row * height.
            #
            # The two only disagree on the wrapped top row, and the corpus
            # settles which one carries the wall's shape. Read by row index in
            # NovaLCT's order (binary row N-1 first, then 0..N-2) the reference
            # SR section comes out 10, 11, 20, 24, 35 ... 49 cabinets per row -
            # the app's wall exactly. Read by its Y values it comes out as a
            # wide wall with a stray 10-cabinet strip along the bottom, which is
            # not a wall anyone built. So the index carries the order and the
            # geometry follows the cell.
            #
            # The record fields are unsigned shorts, so the geometry is rounded
            # here rather than in the encoder - a project carries cabinet sizes
            # as floats and half-tiles land on .5.
            y_of_cell = _int(ys[(row - 1) % rows])
            geometry = {
                'x': _int(cab['x']) if cab is not None else _int(xs[col]),
                'y': y_of_cell,
                'w': _int(cab['w']) if cab is not None else pw,
                'h': _int(cab['h']) if cab is not None else ph,
            }
            if route is None:
                panels.append(dict(geometry, col=col, row=row, port_num=0,
                                   chain_order=0, hidden=True))
            else:
                panels.append(dict(geometry, col=col, row=row,
                                   port_num=route['port_num'] or 1,
                                   chain_order=route['chain_order'],
                                   hidden=route['hidden']))

    # Section bytes 10-13 are the routing the displaced cabinet would have had:
    # Sender(1) Port(1) ConnectIndex(2 LE) - the tail of a 17-byte record, minus
    # the geometry it no longer has a cell for. It is how the top-left cabinet
    # survives the slide, and it decodes cleanly on every reference file:
    # Reference D's section 0 carries 00 00 23 00 and is missing port 0 link 35,
    # its section 1 carries 00 05 06 00 and is missing port 5 link 6, and so on.
    # A top-left cell that holds no cabinet leaves the placeholder routing
    # (sender 255, port 1, link 1) - which is exactly the ff 01 01 00 that two
    # of reference A's sections carry and that used to be read as a "format" flag.
    displaced = grid.get((0, 0))
    if displaced is None or displaced['hidden']:
        marker = (0xFF, 0x01, 0x01, 0x00)
    else:
        link = displaced['chain_order'] & 0xFFFF
        marker = (canvas_index & 0xFF, (displaced['port_num'] - 1) & 0xFF,
                  link & 0xFF, (link >> 8) & 0xFF)

    return {
        'cols': cols, 'rows': rows, 'pw': pw, 'ph': ph,
        'screen_x': _int(min(xs)), 'screen_y': _int(min(ys)),
        'sc_idx': canvas_index, 'port_start': 0,
        'panels': panels,
        'marker': marker,
        # Reporting only - not read by the encoder.
        '_canvas_name': canvas.get('name'),
        '_canvas_id': canvas.get('id'),
        '_layers': [l.get('name') for l in layers],
        '_live': sum(1 for p in panels if not p['hidden']),
        '_ports': sorted({p['port_num'] for p in panels if not p['hidden']}),
    }


def _path_canvas_id(layer):
    """The canvas a group treats a layer as living on - the same
    `show_canvas_id or canvas_id` rule getPathScopeLayers applies in
    app-power.js, because that is what decides whether the app crosses."""
    return layer.get('show_canvas_id') or layer.get('canvas_id') or None


def crossing_groups(project):
    """The groups whose AUTOMATIC data routing the APP runs across the members.

    A screen group of matching panels is one bigger screen to the app: a single
    port walk over every member's cabinets, so one port can hold cabinets from
    two layers (getAutoRoutePlan, src/static/js/app-screen-info.js).

    This file does NOT do that, and cannot as it stands. Ports here are built
    one layer at a time, `routed` is keyed (col, row) INSIDE a layer - so two
    members' (0,0) name the same slot - and a crossing port would have to span
    two iterations of the layer loop and then survive the per-layer port
    renumbering below. Making it understand a crossing route is a separate job.

    So the gap is reported by name instead. The gate is transcribed from the JS
    so the two cannot disagree about which projects it applies to: the group's
    own "Route data as one screen" switch not turned off (routeDataAsOne is
    absent or true), at least two visible screen members sharing one canvas,
    every member the same cabinet RESOLUTION, and no member hand-wired (one
    custom member takes the whole group back to per-member routing).
    panelWatts is deliberately not checked - it gates the POWER walk, and a
    .scr carries data routing only.

    Returns [(group, [layer, ...])] in project group order.
    """
    groups = project.get('groups') or []
    layers = project.get('layers') or []
    if not isinstance(groups, list) or not groups:
        return []
    by_id = {l.get('id'): l for l in layers if isinstance(l, dict)}

    out = []
    for group in groups:
        if not isinstance(group, dict):
            continue
        # "Route data as one screen", off: the user has told the app to route
        # this group per member, so the app's port map and this file's agree
        # and there is no gap to warn about. Absent means on - the switch
        # shipped after groups did. Part of the transcribed gate: keep in step
        # with _autoCrossMembers (src/static/js/app-screen-info.js).
        if group.get('routeDataAsOne') is False:
            continue
        members = [by_id.get(lid) for lid in (group.get('layer_ids') or [])]
        members = [m for m in members
                   if m and (m.get('type') or 'screen') == 'screen'
                   and (m.get('panels') or [])
                   and m.get('visible', True) is not False]
        if len(members) < 2:
            continue
        # One canvas at a time: members on another canvas are a different
        # workspace and never share a route.
        by_canvas = collections.defaultdict(list)
        for m in members:
            by_canvas[_path_canvas_id(m)].append(m)
        for scope in by_canvas.values():
            if len(scope) < 2:
                continue
            if any(m.get('flowPattern') == 'custom' for m in scope):
                continue
            # ONE PROCESSOR RASTER as well as one show canvas - the JS refuses
            # to cross members laid out against different rasters, because a
            # port's pixel load and the low-latency derate are both measured
            # down one of them.
            raster = scope[0].get('canvas_id')
            if any(m.get('canvas_id') != raster for m in scope):
                continue
            width = _int(scope[0].get('cabinet_width'))
            height = _int(scope[0].get('cabinet_height'))
            if width <= 0 or height <= 0:
                continue
            if any(_int(m.get('cabinet_width')) != width
                   or _int(m.get('cabinet_height')) != height for m in scope):
                continue
            out.append((group, scope))
    return out


def warn_crossing_groups(project, warnings):
    """Say plainly, once per group, that the file's ports are NOT the app's."""
    for group, members in crossing_groups(project):
        names = ', '.join('"%s"' % (m.get('name') or m.get('id')) for m in members)
        warnings.warn(
            'group-crosses-%s' % group.get('id'),
            'screen group "%s" (%s) routes as ONE screen in the app - a single '
            'port walk across every member, so a port can carry cabinets from '
            'more than one of them. This export does NOT follow that: each '
            'member was routed on its own grid, exactly as it was before the '
            'group existed, and its ports were then renumbered per layer. The '
            'port numbers and chain order in this .scr therefore DO NOT match '
            'the Data Flow map on screen. Check every port of this group '
            'against the drawing before trusting the file in NovaLCT.'
            % (group.get('name') or group.get('id'), names))


def build_sections(project, warnings):
    """Canvases, in project order, to encoder sections. Canvases with no screen
    layers are skipped - an empty section would be a screen NovaLCT has to draw
    with nothing in it."""
    canvases = project.get('canvases') or []
    layers = project.get('layers') or []

    if not canvases:
        raise ValueError('project has no canvases')

    # Before anything is written, not after: a crossing group means the port
    # map below is a different map from the one the user is looking at, and
    # that has to be said out loud rather than discovered on site.
    warn_crossing_groups(project, warnings)

    by_canvas = collections.defaultdict(list)
    for layer in layers:
        if (layer.get('type') or 'screen') != 'screen':
            continue
        by_canvas[layer.get('canvas_id')].append(layer)

    known = {c.get('id') for c in canvases}
    for canvas_id in by_canvas:
        if canvas_id not in known:
            warnings.warn('orphan-%s' % canvas_id,
                          'screen layers reference canvas %r, which is not in the '
                          'project; they are not exported.' % canvas_id)

    sections = []
    for index, canvas in enumerate(canvases):
        canvas_layers = by_canvas.get(canvas.get('id')) or []
        if not canvas_layers:
            continue
        # The sending card index is the canvas's position in the project, so a
        # canvas with no screens leaves a gap rather than shifting every card
        # after it onto different hardware.
        section = build_canvas_section(project, canvas, index, canvas_layers, warnings)
        if section is None:
            warnings.warn('empty-%s' % canvas.get('id'),
                          'canvas "%s" has screen layers but no cabinets; skipped.'
                          % canvas.get('name'))
            continue
        sections.append(section)

    if not sections:
        raise ValueError('no canvas in this project carries any screen layers')
    return sections


# ── verification ─────────────────────────────────────────────────────────

def verify(data, sections):
    """Decode our own output and check it says what we put in.

    A file that does not survive its own decode is wrong, and this is the only
    check that runs without NovaLCT.
    """
    decoded = decode_scr(data)
    problems = []
    if len(decoded['screens']) != len(sections):
        problems.append('decoded %d sections, wrote %d'
                        % (len(decoded['screens']), len(sections)))
        return problems

    for screen, section in zip(decoded['screens'], sections):
        name = section['_canvas_name']
        if (screen['cols'], screen['rows']) != (section['cols'], section['rows']):
            problems.append('%s: grid decoded %dx%d, wrote %dx%d'
                            % (name, screen['cols'], screen['rows'],
                               section['cols'], section['rows']))
            continue
        rows = section['rows']
        # The decoder hands back binary rows; the app row is the encoder's own
        # (binary_row + 1) % rows, which is how the round trip reads them too.
        got = {}
        for p in screen['panels']:
            got[(p['col'], (p['row'] + 1) % rows)] = p
        for want in section['panels']:
            p = got.get((want['col'], want['row']))
            if p is None:
                problems.append('%s: cell (%d,%d) missing from the decode'
                                % (name, want['col'], want['row']))
                continue
            if want['col'] == section['cols'] - 1 and want['row'] == 0:
                continue  # the terminator/anchor cell is not a cabinet
            if want['hidden']:
                if p['sender'] != 255:
                    problems.append('%s: cell (%d,%d) should be a placeholder, '
                                    'decoded sender %d'
                                    % (name, want['col'], want['row'], p['sender']))
                continue
            if p['sender'] != section['sc_idx']:
                problems.append('%s: cell (%d,%d) sending card decoded %d, wrote %d'
                                % (name, want['col'], want['row'], p['sender'],
                                   section['sc_idx']))
            if p['port'] + 1 != want['port_num']:
                problems.append('%s: cell (%d,%d) port decoded %d, wrote %d'
                                % (name, want['col'], want['row'], p['port'] + 1,
                                   want['port_num']))
            if p['chain_order'] != want['chain_order']:
                problems.append('%s: cell (%d,%d) chain decoded %d, wrote %d'
                                % (name, want['col'], want['row'], p['chain_order'],
                                   want['chain_order']))
    return problems


# ── loading ──────────────────────────────────────────────────────────────

def load_project(url=None, path=None, timeout=15):
    if path:
        with open(path, 'r', encoding='utf-8') as handle:
            return json.load(handle)
    endpoint = url.rstrip('/')
    if not endpoint.endswith('/api/project'):
        endpoint += '/api/project'
    with urllib.request.urlopen(endpoint, timeout=timeout) as response:
        return json.loads(response.read().decode('utf-8'))


# ── CLI ──────────────────────────────────────────────────────────────────

def export(project, out_path, warnings, quiet=False, run_verify=True):
    sections = build_sections(project, warnings)
    data = build_multi_screen_scr(sections)

    with open(out_path, 'wb') as handle:
        handle.write(data)

    if not quiet:
        print('%s  (%d bytes, %d section%s)'
              % (out_path, len(data), len(sections), '' if len(sections) == 1 else 's'))
        for section in sections:
            ports = section['_ports']
            print('  sending card %d  canvas "%s"  grid %dx%d  origin (%d,%d)  '
                  'cabinet %dx%d'
                  % (section['sc_idx'], section['_canvas_name'],
                     section['cols'], section['rows'],
                     section['screen_x'], section['screen_y'],
                     section['pw'], section['ph']))
            print('      %d live of %d cells, %d port%s (%s), layers: %s'
                  % (section['_live'], section['cols'] * section['rows'],
                     len(ports), '' if len(ports) == 1 else 's',
                     _range_text(ports), ', '.join(str(n) for n in section['_layers'])))

    problems = verify(data, sections) if run_verify else []
    if not quiet:
        if run_verify:
            if problems:
                print('\nRound trip FAILED - the file does not decode to what was written:')
                for problem in problems[:20]:
                    print('  %s' % problem)
                if len(problems) > 20:
                    print('  ... and %d more' % (len(problems) - 20))
            else:
                print('\nRound trip OK: decoded back to the same cabinets, ports and chains.')
        if warnings.items:
            print('\n%d warning%s:' % (len(warnings), '' if len(warnings) == 1 else 's'))
            for item in warnings.items:
                print('  - %s' % item)
    return sections, problems


def _range_text(ports):
    if not ports:
        return 'none'
    if len(ports) == 1:
        return str(ports[0])
    if ports == list(range(ports[0], ports[-1] + 1)):
        return '%d-%d' % (ports[0], ports[-1])
    return ', '.join(str(p) for p in ports)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description='Export a project as a NovaStar .scr sending card map.')
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--url', help='base URL of the running app, e.g. http://localhost:8061')
    source.add_argument('--project', help='path to a saved project JSON file')
    parser.add_argument('--out', required=True, help='path to write the .scr to')
    parser.add_argument('--no-verify', action='store_true',
                        help='skip decoding the output back and checking it')
    parser.add_argument('--quiet', action='store_true', help='only report failures')
    args = parser.parse_args(argv)

    try:
        project = load_project(url=args.url, path=args.project)
    except Exception as exc:
        print('could not load the project: %s' % exc, file=sys.stderr)
        return 2

    warnings = Warnings()
    try:
        _, problems = export(project, args.out, warnings,
                             quiet=args.quiet, run_verify=not args.no_verify)
    except ValueError as exc:
        print('cannot export: %s' % exc, file=sys.stderr)
        return 2

    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main())

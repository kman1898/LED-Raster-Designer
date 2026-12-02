"""Processors in fiber converter mode (owner, 2026-12-01).

"per the list here we can use processors as CVT's in fiber extender mode.
So we need support for this", and "you could say use 3 UHD Jr's 1 primary
in hot backup mode with two UHD Jr's connected as one primary CVT and the
other as a backup".

Some NovaStar processors have a Fiber converter working mode: the unit
takes fiber from another processor's OPT outputs and gives out its own
Gigabit Ethernet ports, as a CVT does. Each one is a catalog box of its own
("NovaPro UHD Jr (fiber converter)", kind cvt, converterOf the processor),
offered in "+ Box" only behind the senders NovaStar's combination table
lists it for, carrying exactly that table's port ranges: "1-8 or 9-16" is
input 1 (its OPT 1) on the first range and input 2 on the second.

The table is transcribed again here, by hand, from NovaStar Products List
2025, Product Function Table V2.2, page 16 (the Long-distance 10G Optical
Fiber Converter & Controller Combination Table), so the catalog is checked
against the sheet rather than against itself.

Run locally (each session takes its own free port):
    python3 -m pytest tests/test_fiber_converters.py -v --browser chromium
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import processor_catalog as catalog  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


# ── the sheet ────────────────────────────────────────────────────────────

# The sender columns, in the sheet's order, by catalog id.
P660 = 'novastar-mctrl660-pro'
R5 = 'novastar-mctrl-r5'
M4K = 'novastar-mctrl4k'
KU20 = 'novastar-ku20'
MX20 = 'novastar-mx20'
MX30 = 'novastar-mx30'
MX40P = 'novastar-mx40-pro'
MXCARD = 'novastar-card-mx-4x10g'   # "MX2000/6000 Pro 4x10G fiber output card"
VX400 = 'novastar-vx400'
VX600 = 'novastar-vx600'
VX1000 = 'novastar-vx1000'
VX400P = 'novastar-vx400-pro'
VX600P = 'novastar-vx600-pro'
VX1000P = 'novastar-vx1000-pro'
VX2000P = 'novastar-vx2000-pro'
UHDJR = 'novastar-novapro-uhd-jr'
HCARD = 'novastar-card-h-16xrj45-2xfiber'   # "H_16xRJ45+2xfiber sending card"
# "H_4xfiber sending card", 8B/10B: the plain card (8 ports an OPT).
H4 = 'novastar-card-h-4xfiber'
# "H_4xfiber sending card (Enhanced)", 64B/66B: a column of its own on
# NovaStar Products List 2026 V1.0, p.16 (10 ports an OPT). Every other
# cell of that edition is the V2.2 table below, read off its page.
H4E = 'novastar-card-h-4xfiber-enhanced'
COLS = (P660, R5, M4K, KU20, MX20, MX30, MX40P, MXCARD, VX400, VX600, VX1000,
        VX400P, VX600P, VX1000P, VX2000P, UHDJR, HCARD, H4, H4E)

LINE_CODES = {P660: '8B/10B', R5: '8B/10B', M4K: '8B/10B', KU20: '64B/66B',
              MX20: '64B/66B', MX30: '64B/66B', MX40P: '64B/66B', MXCARD: '64B/66B',
              VX400: '64B/66B', VX600: '64B/66B', VX1000: '64B/66B', VX400P: '64B/66B',
              VX600P: '64B/66B', VX1000P: '64B/66B', VX2000P: '64B/66B',
              UHDJR: '8B/10B', HCARD: '8B/10B', H4: '8B/10B', H4E: '64B/66B'}

X = None


def _row(*cells):
    assert len(cells) == len(COLS)
    return {s: c.split(' or ') for s, c in zip(COLS, cells) if c is not X}


#                 660P  R5   4K   KU20   MX20   MX30    MX40P   MXcard  VX400  VX600  VX1000  VX400P VX600P VX1000P VX2000P UHDJr Hcard H4 H4E
_VX400 = _row(X, X, X, '1-4', '1-4', '1-4', '1-4', '1-4', '1-4', '1-4', '1-4', '1-4', '1-4', '1-4', '1-4', X, X, X, '1-4')
_VX600 = _row(X, X, X, '1-6', '1-6', '1-6', '1-6', '1-6', '1-4', '1-6', '1-6', '1-4', '1-6', '1-6', '1-6', X, X, X, '1-6')
_VX1000 = _row(X, X, X, '1-6', '1-6', '1-10', '1-10', '1-10', '1-4', '1-6', '1-10', '1-4', '1-6', '1-10', '1-10', X, X, X, '1-10')
SHEET = {
    'novastar-mctrl660-pro-converter': _row('1-6', '1-6', '1-6', X, X, X, X, X, X, X, X, X, X, X, X,
                                            '1-6', '1-6', '1-6', X),
    'novastar-vx400-converter': _VX400,
    'novastar-vx400-pro-converter': _VX400,
    'novastar-vx600-converter': _VX600,
    'novastar-vx600-pro-converter': _VX600,
    'novastar-vx1000-converter': _VX1000,
    'novastar-vx1000-pro-converter': _VX1000,
    'novastar-vx2000-pro-converter': _row(
        X, X, X, '1-6 or 11-16', '1-6 or 11-16', '1-10 or 11-20', '1-10 or 11-20', '1-10 or 11-20',
        '1-4 or 11-14', '1-6 or 11-16', '1-10 or 11-20', '1-4 or 11-14', '1-6 or 11-16',
        '1-10 or 11-20', '1-10 or 11-20', X, X, X, '1-10 or 11-20'),
    'novastar-novapro-uhd-jr-converter': _row(
        '1-6 or 9-14', '1-8 or 9-16', '1-8 or 9-16', X, X, X, X, X, X, X, X, X, X, X, X,
        '1-8 or 9-16', '1-8 or 9-16', '1-8 or 9-16', X),
}
# The CVT10-S/M and CVT10 Pro-S/M row: every sender, one fiber.
CVT10_ROW = _row('1-6', '1-8', '1-8', '1-6', '1-6', '1-10', '1-10', '1-10', '1-4', '1-6', '1-10',
                 '1-4', '1-6', '1-10', '1-10', '1-8', '1-8', '1-8', '1-10')
# The CVT4K-S/M row: input 1 or input 2.
CVT4K_ROW = _row('1-6 or 9-14', '1-8 or 9-16', '1-8 or 9-16', '1-6 or 9-14', '1-6 or 9-14',
                 '1-10 or 11-16', '1-10 or 11-16', '1-10 or 11-16', '1-4 or 11-14', '1-6 or 11-16',
                 '1-10 or 11-16', '1-4 or 11-14', '1-6 or 11-16', '1-10 or 11-16', '1-10 or 11-16',
                 '1-8 or 9-16', '1-8 or 9-16', '1-8 or 9-16', '1-10 or 11-16')

NAMES = {
    'novastar-mctrl660-pro-converter': 'MCTRL660 Pro (fiber converter)',
    'novastar-vx400-converter': 'VX400 (fiber converter)',
    'novastar-vx400-pro-converter': 'VX400 Pro (fiber converter)',
    'novastar-vx600-converter': 'VX600 (fiber converter)',
    'novastar-vx600-pro-converter': 'VX600 Pro (fiber converter)',
    'novastar-vx1000-converter': 'VX1000 (fiber converter)',
    'novastar-vx1000-pro-converter': 'VX1000 Pro (fiber converter)',
    'novastar-vx2000-pro-converter': 'VX2000 Pro (fiber converter)',
    'novastar-novapro-uhd-jr-converter': 'NovaPro UHD Jr (fiber converter)',
}

CVT4K = 'novastar-cvt4k-s'


def _numbers(spans):
    out = []
    for s in spans:
        lo, _, hi = s.partition('-')
        out.append(list(range(int(lo), int(hi) + 1)))
    return out


def _unit(sender):
    """A fresh unit for `sender` and the card its OPTs are on: an
    all-in-one's own card, or the card in slot 1 of a chassis."""
    device = catalog.get_device(sender)
    if device['kind'] == 'card':
        chassis = 'novastar-h9' if sender.startswith('novastar-card-h-') else 'novastar-mx2000-pro'
        proc = catalog.new_processor(chassis, 1)
        card = catalog.new_card(sender, 2)
        proc['slots'][0]['card'] = card
        return proc, card
    proc = catalog.new_processor(sender, 1)
    return proc, proc['slots'][0]['card']


def _placeable(sender):
    return bool(catalog.get_device(sender).get('trunks'))


def _inputs(box):
    """The box's own socket numbers, input by input: its sockets on the
    OPTs of its side of the mode, then those across a main / copy split
    (backSockets, or the mirror's sockets after its own)."""
    own = box['socketNumbers'] + box['backSockets']
    return sorted(own)


# ── the catalog ──────────────────────────────────────────────────────────

def test_the_converters_are_the_sheets_rows_named_for_the_real_model():
    conv = [d for d in catalog.devices('cvt') if d.get('converterOf')]
    assert {d['id'] for d in conv} == set(SHEET), sorted(d['id'] for d in conv)
    for d in conv:
        assert d['name'] == NAMES[d['id']], d['id']
        proc = catalog.get_device(d['converterOf'])
        assert proc and proc['kind'] == 'processor', d['id']
        assert d['name'] == f'{proc["name"]} (fiber converter)'
        assert d['vendor'] == proc['vendor'] == 'NovaStar'
        assert d['connector'] == proc['connector'], d['id']
        assert d['trunkRate'] == '10G'
        assert '—' not in d['name'] and '–' not in d['name']
        assert d['converterPortsSource'].startswith('NovaStar Products List 2025')


def test_every_supported_pair_and_range_is_the_sheets_and_nothing_else():
    for conv_id, row in SHEET.items():
        stored = catalog.get_device(conv_id)['converterPorts']
        assert stored == row, conv_id
        for sender in COLS:
            spans = catalog.converter_ranges(catalog.get_device(conv_id), sender)
            assert spans == [tuple(n[i] for i in (0, -1)) for n in _numbers(row.get(sender, []))], \
                (conv_id, sender)
    # a plain CVT is no converter
    assert catalog.converter_ranges(catalog.get_device('novastar-cvt10'), UHDJR) is None


def test_a_converter_never_has_more_ports_than_the_processor_it_is():
    for conv_id, row in SHEET.items():
        d = catalog.get_device(conv_id)
        own = catalog.port_capacity(d['converterOf'])['count']
        assert catalog.port_capacity(conv_id)['count'] == own, conv_id
        width = max(len(spans) for spans in row.values())
        assert catalog.trunks_in(d) == width, conv_id
        for spans in row.values():
            assert max(n[-1] for n in _numbers(spans)) <= own, (conv_id, spans)
        assert d['linkPorts']['primary'] == [f'OPT {i}' for i in range(1, width + 1)]


def test_each_sender_carries_its_line_code():
    for sender, code in LINE_CODES.items():
        assert catalog.get_device(sender)['fiberLineCode'] == code, sender
        assert catalog.line_code(catalog.get_device(sender)) == code
    assert catalog.LINE_CODE_PORTS == {'8B/10B': 8, '64B/66B': 10}
    stated = sorted(d['id'] for d in catalog.load_catalog()['devices'] if 'fiberLineCode' in d)
    assert stated == sorted(LINE_CODES), stated


@pytest.mark.parametrize('conv_id', sorted(SHEET))
def test_every_supported_pair_resolves_to_exactly_the_sheets_ports(conv_id):
    """Behind every sender the catalog can hang a box off, the converter
    delivers exactly the sheet's range on each input: its own socket
    numbers, and one card port per socket."""
    row = SHEET[conv_id]
    for sender, spans in row.items():
        if not _placeable(sender):
            continue
        proc, card = _unit(sender)
        ok, why = catalog.can_add_cvt(card, conv_id)
        if not ok:
            # the one pair the catalog's trunks cannot take whole: a VX600
            # counts one OPT, and a two-fiber converter needs two
            assert (conv_id, sender) == ('novastar-vx2000-pro-converter', VX600), (conv_id, sender, why)
            assert 'takes 2 trunks' in why
            continue
        card['cvts'].append(catalog.new_cvt(conv_id, 9))
        box = catalog.resolve_card(card, proc)['cvts'][0]
        want = [n for span in _numbers(spans) for n in span]
        assert _inputs(box) == want, (conv_id, sender, box['socketNumbers'], box['backSockets'])
        # one card port a socket: its own, then a mirror input's past the
        # mode's count (both in socketNumbers), and a backup input's in
        # backSockets - the shape a CVT4K-S straddling the same OPTs has
        assert len(box['socketNumbers']) == len(box['portNumbers'])
        assert len(box['backSockets']) == len(box['backNumbers'])
        mirror = len(box['socketNumbers']) - box['portCount']
        assert mirror == 0 or box['copyInputRole'] == 'mirror', (conv_id, sender, box)
        assert box['converterOf'] == catalog.get_device(conv_id)['converterOf']
        assert box['converterModel'] == catalog.get_device(box['converterOf'])['name']
        assert box['converterRefusal'] == ''
        assert box['lineCode'] == LINE_CODES[sender]


@pytest.mark.parametrize('conv_id', sorted(SHEET))
def test_every_pair_the_sheet_marks_x_is_refused(conv_id):
    conv = catalog.get_device(conv_id)
    for sender in COLS:
        if sender in SHEET[conv_id] or not _placeable(sender):
            continue
        _proc, card = _unit(sender)
        ok, why = catalog.can_add_cvt(card, conv_id)
        assert not ok, (conv_id, sender)
        assert why.startswith(f'{conv["name"]} does not take fiber from a '
                              f'{catalog.get_device(sender)["name"]}.'), why
        assert '—' not in why and '–' not in why and ' - ' not in why


def test_no_converter_goes_behind_a_sender_the_sheet_does_not_name():
    """The NovaPro UHD and the 4K-Prime have OPTs but are not on the
    sheet: no converter goes behind them."""
    for sender in ('novastar-novapro-uhd', 'novastar-4k-prime'):
        _proc, card = _unit(sender)
        for conv_id in SHEET:
            ok, _why = catalog.can_add_cvt(card, conv_id)
            assert not ok, (conv_id, sender)


def test_ku20_and_vx400_are_on_the_sheet_but_take_no_box_here():
    """The sheet lists both as senders, but the catalog documents no OPT
    output for either, so nothing hangs off them (reported to the owner,
    not changed)."""
    for sender in (KU20, VX400):
        assert not catalog.get_device(sender).get('trunks')
        _proc, card = _unit(sender)
        ok, why = catalog.can_add_cvt(card, 'novastar-vx1000-pro-converter')
        assert not ok and 'no optical trunks' in why


def test_the_cvt10_row_of_the_sheet_is_what_a_cvt10_gives():
    for sender, (span,) in CVT10_ROW.items():
        if not _placeable(sender):
            continue
        proc, card = _unit(sender)
        card['cvts'].append(catalog.new_cvt('novastar-cvt10', 9))
        box = catalog.resolve_card(card, proc)['cvts'][0]
        assert box['socketNumbers'] == _numbers([span])[0], sender
        assert box['converterOf'] is None and box['converterModel'] == ''


def test_the_cvt4k_row_is_the_sheets():
    """Owner, 2026-12-02: "follow the sheet of course". Both CVT4K models
    carry the sheet's row, sender by sender, and nothing else."""
    for box in (CVT4K, 'novastar-cvt4k-m'):
        assert catalog.get_device(box)['senderPorts'] == CVT4K_ROW, box


@pytest.mark.parametrize('sender', [s for s in COLS if s in CVT4K_ROW])
def test_a_cvt4k_follows_the_sheet_behind_every_sender(sender):
    """Input 1 on the row's first range, input 2 on its second: behind a
    64B/66B VX or an MX30, MX40 Pro or MX 4x10G card the first fiber
    carries up to 10 ports and the second starts at 11 (11-14 behind a
    VX400 Pro, 11-16 behind a VX600 Pro or a VX1000); behind the 8B/10B
    senders, the KU20 and the MX20, input 2 starts at 9 as it always did.
    The CVT4K-M numbers the same."""
    if not _placeable(sender):
        return
    want = _numbers(CVT4K_ROW[sender])
    for box_id in (CVT4K, 'novastar-cvt4k-m'):
        proc, card = _unit(sender)
        ok, _why = catalog.can_add_cvt(card, box_id)
        if not ok:
            # one OPT only (a VX600): the box goes on one input, and gives
            # the row's first range
            card['cvts'].append(dict(catalog.new_cvt(box_id, 9), inputs=1))
            box = catalog.resolve_card(card, proc)['cvts'][0]
            assert box['socketNumbers'] == want[0], (box_id, sender)
            continue
        card['cvts'].append(catalog.new_cvt(box_id, 9))
        box = catalog.resolve_card(card, proc)['cvts'][0]
        assert _inputs(box) == [n for s in want for n in s], (box_id, sender, box)
        assert box['portCount'] <= sum(len(s) for s in want)


def test_a_cvt4k_on_one_input_gives_the_rows_first_range():
    """One OPT: 1-10 behind a VX1000 Pro (was 8 of its 10), 1-8 behind a
    UHD Jr, 1-4 behind a VX400 Pro."""
    for sender, want in ((VX1000P, 10), (UHDJR, 8), (VX400P, 4), (MX40P, 10)):
        proc, card = _unit(sender)
        card['cvts'].append(dict(catalog.new_cvt(CVT4K, 9), inputs=1))
        box = catalog.resolve_card(card, proc)['cvts'][0]
        assert box['socketNumbers'] == list(range(1, want + 1)), sender


def test_a_cvt4k_behind_a_sender_the_sheet_does_not_name_keeps_input_2_at_9():
    """The NovaPro UHD and the 4K-Prime are not on the sheet: the box's own
    rule (inputOutputs) still numbers it, 1-8 and 9-16."""
    for sender in ('novastar-novapro-uhd', 'novastar-4k-prime'):
        proc, card = _unit(sender)
        card['cvts'].append(catalog.new_cvt(CVT4K, 9))
        box = catalog.resolve_card(card, proc)['cvts'][0]
        assert _inputs(box) == list(range(1, 17)), sender
        assert box['portNumbers'] == list(range(1, 17)), sender


def test_the_enhanced_h_card_is_its_own_64b_66b_sender():
    """NovaStar Products List 2026 V1.0, p.16 gives the H_4xfiber
    (enhanced) a column of its own: 64B/66B, a CVT10 1-10, a CVT4K 1-10 or
    11-16, the VX converters, and no MCTRL660 Pro or NovaPro UHD Jr. The
    plain card keeps its 8B/10B column."""
    assert catalog.line_code(catalog.get_device(H4E)) == '64B/66B'
    assert catalog.line_code(catalog.get_device(H4)) == '8B/10B'
    note = catalog.get_device(H4E)['fiberLineCodeNote']
    assert 'NovaStar Products List 2026 V1.0, p.16' in note
    assert 'follow the sheet of course' in note
    for mode in ('backup', 'copy'):
        proc, card = _unit(H4E)
        card['mode'] = mode
        card['cvts'].append(catalog.new_cvt(CVT4K, 9))
        box = catalog.resolve_card(card, proc)['cvts'][0]
        assert box['socketNumbers'] == list(range(1, 17)), mode
        assert box['portNumbers'] == list(range(1, 17)), mode
    for conv_id in ('novastar-mctrl660-pro-converter', 'novastar-novapro-uhd-jr-converter'):
        _proc, card = _unit(H4E)
        ok, why = catalog.can_add_cvt(card, conv_id)
        assert not ok and 'H_4xfiber (enhanced)' in why, (conv_id, why)


@pytest.mark.parametrize('mode', ['independent', 'copy', 'backup'])
def test_the_h4xfiber_column_matches_what_the_app_gives(mode):
    """The sheet's H_4xfiber column: a CVT10 gives 1-8 and a CVT4K-S 1-8
    or 9-16, in every mode of the card, as the app already gave."""
    proc, card = _unit(H4)
    card['mode'] = mode
    card['cvts'].append(catalog.new_cvt('novastar-cvt10', 9))
    box = catalog.resolve_card(card, proc)['cvts'][0]
    assert box['socketNumbers'] == _numbers(CVT10_ROW[H4])[0], mode
    proc, card = _unit(H4)
    card['mode'] = mode
    card['cvts'].append(catalog.new_cvt(CVT4K, 9))
    box = catalog.resolve_card(card, proc)['cvts'][0]
    assert _inputs(box) == [n for s in _numbers(CVT4K_ROW[H4]) for n in s], mode


def test_the_shortfall_advice_names_breakout_boxes_only():
    proc, card = _unit(MXCARD)
    fills = catalog._fills_the_card(catalog.get_device(MXCARD), 40)
    assert 'CVT10-S' in fills
    assert not [n for n in fills if 'fiber converter' in n], fills


def test_a_converters_power_is_its_processors():
    """No processor entry carries a power figure, so a converter has none
    either: nothing is made up for it."""
    for conv_id in SHEET:
        d = catalog.get_device(conv_id)
        assert 'power' not in d
        assert catalog.box_power_block(d) == catalog.box_power_block(
            catalog.get_device(d['converterOf']))
        assert catalog.box_power_watts(d, 120) is None


def test_a_converter_left_behind_an_unlisted_sender_delivers_nothing_and_says_why():
    """A file edited by hand: the read path stays safe, the box draws with
    no ports and its refusal rides the resolved box."""
    proc, card = _unit(VX1000P)
    card['cvts'].append(catalog.new_cvt('novastar-novapro-uhd-jr-converter', 9))
    box = catalog.resolve_card(card, proc)['cvts'][0]
    assert box['portCount'] == 0 and box['ports'] == []
    assert box['converterRefusal'].startswith(
        'NovaPro UHD Jr (fiber converter) does not take fiber from a VX1000 Pro.')


# ── the API: Matt's example and a VX1000 Pro pair ─────────────────────────

def _ok(resp, code=200):
    assert resp.status_code == code, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def _res_card(client, cid):
    for proc in client.get('/api/processors').get_json()['resolved']:
        for slot in proc['slots']:
            if (slot.get('card') or {}).get('id') == cid:
                return slot['card']
    raise AssertionError(f'no card {cid}')


def _new_unit(client, device_id, name):
    st = _ok(client.post('/api/processors', json={'deviceId': device_id, 'name': name}), 201)
    proc = st['processors'][-1]
    return proc['id'], proc['slots'][0]['card']['id']


def test_three_uhd_jrs_one_main_and_two_converters_a_primary_and_its_backup(client):
    """Matt: "use 3 UHD Jr's 1 primary in hot backup mode with two UHD
    Jr's connected as one primary CVT and the other as a backup". The main
    UHD Jr sends Ethernet 1-8 on OPT 1 and 9-16 on OPT 2, and OPT 3 / 4
    back them up: converter A-B on OPT 1-2 gives 1-8 and 9-16, and the
    second converter lands on OPT 3-4 as its backup."""
    pid, cid = _new_unit(client, UHDJR, 'JR MAIN')
    conv = 'novastar-novapro-uhd-jr-converter'
    _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts', json={'deviceId': conv}), 201)
    card = _res_card(client, cid)
    (first,) = card['cvts']
    assert (first['deviceName'], first['trunkIndex'], first['trunksIn']) == \
        ('NovaPro UHD Jr (fiber converter)', 0, 2)
    assert first['socketNumbers'] == list(range(1, 17))
    assert first['portNumbers'] == list(range(1, 17))
    assert (first['linkTitles']['p1'], first['linkTitles']['p2']) == ('OPT 1', 'OPT 2')
    assert first['fiberLinkKeys'] == ['p1', 'p2']
    assert (first['lineCode'], first['lineCodePorts']) == ('8B/10B', 8)
    assert first['displayTitle'] == 'NovaPro UHD Jr (fiber converter) A-B'
    assert card['fiberLineCode'] == '8B/10B'
    _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                    json={'deviceId': conv, 'copyRole': 'backup'}), 201)
    card = _res_card(client, cid)
    first, second = card['cvts']
    assert (second['trunkIndex'], second['trunksIn']) == (2, 2)
    assert second['socketNumbers'] == list(range(1, 17))
    assert second['portNumbers'] == list(range(1, 17))
    # the backup: the same pairing path a CVT4K-S takes on these OPTs
    assert second['copyRole'] == 'backup'
    assert second['duplicateOf'] == first['id']
    assert card['trunksFree'] == 0
    # a third has nothing to plug into
    resp = client.post(f'/api/processors/{pid}/cards/{cid}/cvts', json={'deviceId': conv})
    assert resp.status_code == 400 and 'All 4 trunks' in resp.get_json()['error']


def test_a_vx1000_pro_feeding_a_vx1000_pro_converter(client):
    pid, cid = _new_unit(client, VX1000P, 'VX MAIN')
    conv = 'novastar-vx1000-pro-converter'
    _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts', json={'deviceId': conv}), 201)
    card = _res_card(client, cid)
    (box,) = card['cvts']
    assert (box['portCount'], box['socketNumbers'], box['portNumbers']) == \
        (10, list(range(1, 11)), list(range(1, 11)))
    assert (box['lineCode'], box['lineCodePorts']) == ('64B/66B', 10)
    assert box['converterModel'] == 'VX1000 Pro'
    # a second goes on OPT 2, the main's backup OPT, as the first's backup
    _ok(client.post(f'/api/processors/{pid}/cards/{cid}/cvts', json={'deviceId': conv}), 201)
    first, second = _res_card(client, cid)['cvts']
    assert (second['trunkIndex'], second['copyRole'], second['backupOf']) == (1, 'backup', first['id'])
    assert second['socketNumbers'] == list(range(1, 11))


def test_the_add_route_refuses_a_converter_the_sheet_does_not_list(client):
    pid, cid = _new_unit(client, VX1000P, 'VX NO JR')
    resp = client.post(f'/api/processors/{pid}/cards/{cid}/cvts',
                       json={'deviceId': 'novastar-novapro-uhd-jr-converter'})
    assert resp.status_code == 400
    assert resp.get_json()['error'] == (
        'NovaPro UHD Jr (fiber converter) does not take fiber from a VX1000 Pro. It works '
        'behind the MCTRL660 Pro, MCTRL R5, MCTRL4K, NovaPro UHD Jr, H_16xRJ45+2xfiber or '
        'H_4xfiber.')
    assert _res_card(client, cid)['cvts'] == []


# ── the browser: + Box, the binder and the pull sheet ────────────────────

SEED_JS = """async () => {
    const j = (method, url, body) => fetch(url, {method,
        headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments; delete proj.pullSheet; delete proj.fiberCables;
    delete proj.pullSheetEdits; delete proj.snakes; delete proj.binder;
    await j('PUT', '/api/project', proj);
    const wall = await j('POST', '/api/layer/add', {name: 'WALL', columns: 8, rows: 4,
                                                     cabinet_width: 200, cabinet_height: 200});
    let st = await j('POST', '/api/processors', {deviceId: 'novastar-novapro-uhd-jr', name: 'JR'});
    const jr = st.processors[st.processors.length - 1];
    st = await j('POST', '/api/processors', {deviceId: 'novastar-vx1000-pro', name: 'VX'});
    const vx = st.processors[st.processors.length - 1];
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_converter_setup');
    app.selectLayer(app.project.layers[0]);
    await app.refreshProcessors();
    app.renderHardwareDock();
    app.resetHistory('Fiber Converter Seed');
    return {wall: wall.id, jr: jr.id, jrCard: jr.slots[0].card.id,
            vx: vx.id, vxCard: vx.slots[0].card.id};
}"""

CARD_JS = """(cardId) => window.app._dockFindCard(cardId).card"""

# The tray rows of a card's boxes: which is a loop's far row, and each
# occupied chip's gold rim, occupant line and its color.
TRAY_JS = """(cid) => {
    const rows = [...document.querySelectorAll('.hw-dock-box')]
        .filter(r => [...r.querySelectorAll('[data-lrd-tile]')].some(t =>
            t.dataset.lrdTile.startsWith(`port-${cid}-`)));
    return rows.map(r => ({
        far: r.dataset.lrdLoopFar || null,
        chips: [...r.querySelectorAll('.lrd-tile.lrd-tile-occupied')].map(t => {
            const who = t.querySelectorAll('.lrd-tile-face .lrd-tile-line')[1];
            return { gold: t.classList.contains('lrd-tile-gold'),
                     text: who ? who.textContent : '',
                     color: who ? getComputedStyle(who).color : '' };
        }),
    })).filter(r => r.chips.length || r.far);
}"""
GOLD = 'rgb(200, 160, 74)'

FITS_JS = """(cardId) => window.app._cardBoxFits(window.app._dockFindCard(cardId).card)
    .map(d => d.name)"""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1600, 'height': 1000})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function('() => window.app && window.app.project', timeout=60000)
    pg.wait_for_timeout(1000)
    pg.locator('[data-mode="data-flow"]').click()
    pg.wait_for_timeout(500)
    ids = pg.evaluate(SEED_JS)
    pg.wait_for_timeout(1000)
    ids['errors'] = errors
    yield pg, ids
    context.close()


def _add_from_box_menu(pg, card_id, device_id):
    pg.locator(f'[data-lrd-field="dock-addbox-{card_id}"]').click()
    item = pg.locator(f'[data-lrd-field="dock-addbox-{card_id}-{device_id}"]')
    item.wait_for(state='visible', timeout=5000)
    item.click()


def test_the_box_list_offers_only_the_converters_the_sheet_lists(page):
    pg, ids = page
    jr = pg.evaluate(FITS_JS, ids['jrCard'])
    assert [n for n in jr if 'fiber converter' in n] == \
        ['MCTRL660 Pro (fiber converter)', 'NovaPro UHD Jr (fiber converter)'], jr
    assert 'CVT4K-S' in jr and 'CVT10-S' in jr
    vx = pg.evaluate(FITS_JS, ids['vxCard'])
    assert [n for n in vx if 'fiber converter' in n] == [
        'VX400 (fiber converter)', 'VX400 Pro (fiber converter)', 'VX600 (fiber converter)',
        'VX600 Pro (fiber converter)', 'VX1000 (fiber converter)', 'VX1000 Pro (fiber converter)',
        'VX2000 Pro (fiber converter)'], vx
    # no UHD Jr behind a VX1000 Pro, in the + Box list itself
    pg.locator(f'[data-lrd-field="dock-addbox-{ids["vxCard"]}"]').click()
    pg.locator(f'[data-lrd-field="dock-addbox-{ids["vxCard"]}-novastar-vx1000-pro-converter"]') \
        .wait_for(state='visible', timeout=5000)
    assert pg.locator(f'[data-lrd-field="dock-addbox-{ids["vxCard"]}'
                      '-novastar-novapro-uhd-jr-converter"]').count() == 0
    assert pg.locator(f'[data-lrd-field="dock-addbox-{ids["vxCard"]}-novastar-vx1000-pro-converter"]') \
        .text_content() == 'VX1000 Pro (fiber converter)'
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(200)
    assert ids['errors'] == []


def test_matts_three_uhd_jrs_add_pair_print_and_count(page):
    """The main UHD Jr, a converter on OPT 1-2 picked from + Box, and a
    second on OPT 3-4 picked as Backup: 16 sockets each, the second backs
    up the first, both print on the main's binder page as breakout boxes,
    and the pull sheet counts NovaPro UHD Jr x 3."""
    pg, ids = page
    conv = 'novastar-novapro-uhd-jr-converter'
    start = pg.evaluate('() => window.app.historyIndex')
    _add_from_box_menu(pg, ids['jrCard'], conv)
    pg.wait_for_timeout(900)
    assert pg.evaluate('() => window.app.historyIndex') == start + 1
    assert pg.evaluate('() => window.app.history[window.app.historyIndex].action') \
        == 'Add Breakout Box'
    # the second lands on the copy OPTs: the + Box list says so, and the
    # add asks Mirror or Backup
    pg.locator(f'[data-lrd-field="dock-addbox-{ids["jrCard"]}"]').click()
    item = pg.locator(f'[data-lrd-field="dock-addbox-{ids["jrCard"]}-{conv}"]')
    item.wait_for(state='visible', timeout=5000)
    assert item.text_content() == 'NovaPro UHD Jr (fiber converter) on OPT 3-4'
    item.click()
    pg.locator('#copy-role-modal').wait_for(state='visible', timeout=5000)
    pg.locator('#copy-role-backup').click()
    pg.wait_for_timeout(900)
    card = pg.evaluate(CARD_JS, ids['jrCard'])
    first, second = card['cvts']
    assert [b['deviceId'] for b in (first, second)] == [conv, conv]
    assert [b['trunkTitle'] for b in (first, second)] == ['OPT 1-2', 'OPT 3-4']
    assert first['socketNumbers'] == list(range(1, 17))
    assert second['socketNumbers'] == list(range(1, 17))
    assert [p['number'] for p in first['ports']] == list(range(1, 17))
    assert second['copyRole'] == 'backup' and second['duplicateOf'] == first['id']
    # the box gear shows the sender's line code
    pg.locator(f'[data-hwpop="box-{first["id"]}"]').first.click()
    line = pg.locator(f'#hw-gear-popover [data-lrd-field="processor-cvt-linecode-{first["id"]}"]')
    line.wait_for(state='visible', timeout=5000)
    assert line.text_content() == 'NovaPro UHD Jr fiber: 8B/10B, up to 8 ports a fiber'
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(200)
    # the wall on the converter's sockets, so its gear has somewhere to land
    pg.evaluate("""async ([wall, cardId]) => {
        const app = window.app;
        await app._assignmentRequest('/api/port-assignments/place-overflow', 'POST',
            {layerId: String(wall), cardId, lastIndex: 15});
        await app.refreshProcessors();
        await app.refreshPortAssignment();
    }""", [ids['wall'], ids['jrCard']])
    pg.wait_for_timeout(600)
    pg.evaluate('() => window.app.renderHardwareDock()')
    pg.wait_for_timeout(300)
    # the tray: the backup converter's chips are each port's return, in
    # gold; the primary's are the wall's own ports
    tray = pg.evaluate(TRAY_JS, ids['jrCard'])
    near = [r for r in tray if not r['far']]
    far = [r for r in tray if r['far'] == second['id']]
    assert near and far, tray
    assert len(far[0]['chips']) == len(near[0]['chips']) >= 2, tray
    for chip in far[0]['chips']:
        assert chip['gold'] and chip['color'] == GOLD, chip
        assert chip['text'].startswith('WALL P') and chip['text'].endswith(' return'), chip
    for chip in near[0]['chips']:
        assert not chip['gold'] and not chip['text'].endswith(' return'), chip
    rows = pg.evaluate("""() => { window.app._circuitTailCache = null;
        return JSON.parse(JSON.stringify(window.app.buildPullList())).totals
            .map(r => [r.type, r.length, r.qty, r.label]); }""")
    jrs = [r for r in rows if r[0] == 'NovaPro UHD Jr']
    assert len(jrs) == 1 and jrs[0][1:3] == ['EA', 3], rows
    assert not [r for r in rows if 'fiber converter' in r[0]], rows
    # the binder: both on the main's processor page as breakout boxes
    words = pg.evaluate("""() => {
        const app = window.app;
        const opts = { sheet: 'tabloid', palette: 'colour', sides: {power: true, data: true},
                       scope: {kind: 'show'}, cover: false, pull: false, hardware: true, wiring: false };
        const plan = app.planBinder(opts);
        const out = [];
        plan.forEach((p, i) => {
            if (p.kind !== 'processor') return;
            const r = app.renderBinderPage(opts, i);
            out.push(r.record.ops.filter(o => o.op === 'text').map(o => o.text));
        });
        return out;
    }""")
    page_words = next((w for w in words if 'Breakout boxes' in ' '.join(w).replace('\\n', ' ')
                       or any('fiber converter' in t for t in w)), None)
    assert page_words, words
    joined = ' | '.join(page_words)
    assert 'NovaPro UHD Jr (fiber converter) A-B' in joined, joined
    assert 'NovaPro UHD Jr (fiber converter) C-D' in joined, joined
    assert ids['errors'] == []


def test_a_vx1000_pro_converter_from_the_box_list(page):
    pg, ids = page
    _add_from_box_menu(pg, ids['vxCard'], 'novastar-vx1000-pro-converter')
    pg.wait_for_timeout(900)
    (box,) = pg.evaluate(CARD_JS, ids['vxCard'])['cvts']
    assert (box['deviceName'], box['portCount'], box['socketNumbers']) == \
        ('VX1000 Pro (fiber converter)', 10, list(range(1, 11)))
    pg.locator(f'[data-hwpop="box-{box["id"]}"]').first.click()
    line = pg.locator(f'#hw-gear-popover [data-lrd-field="processor-cvt-linecode-{box["id"]}"]')
    line.wait_for(state='visible', timeout=5000)
    assert line.text_content() == 'VX1000 Pro fiber: 64B/66B, up to 10 ports a fiber'
    pg.keyboard.press('Escape')
    # the UHD Jr converter is still not offered here
    assert 'NovaPro UHD Jr (fiber converter)' not in pg.evaluate(FITS_JS, ids['vxCard'])
    assert ids['errors'] == []

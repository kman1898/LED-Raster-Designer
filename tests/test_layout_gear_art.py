"""The Layout View's gear drawings (src/static/js/layout-gear-art.js).

Each processor, sending card and fiber box is drawn on a tiny pixel grid
from the maker's front view (72 pixels wide for a rack unit, 8 per U, 36 for
a small box), its name above and a dot for every fiber port on the side
that faces the fiber. Nine models are drawn one by one after the owner's
mockup; every other fiber-capable model gets a plain front in its maker's
look with the model name on it.

What this pins:
  * every fiber-capable catalog model draws, at every size, without error;
  * its dots are the app's own fiber ports, by count and by name: a
    processor or card's trunks as _trunk_title names them, a box's links
    as fiber_link_keys and fiber_link_title name them;
  * the plain fronts are as tall, and as small, as the makers' sheets say;
  * each model's art is painted once per scale and kept;
  * the art is crisp: at 3x every pixel of the drawing is a whole 3 by 3
    square of one of the drawing's own colors, never a blend, even drawn
    at a fractional spot on a canvas that had smoothing on.

The module is not on any page yet (the Layout View tab comes later); this
file is what keeps it from rotting.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_layout_gear_art.py
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import processor_catalog as catalog  # noqa: E402

DRAWN = ['brompton-sx40', 'brompton-s8', 'novastar-mx40-pro', 'novastar-mctrl4k',
         'megapixel-helios-4k', 'brompton-xd', 'novastar-cvt4k-s', 'novastar-cvt10',
         'megapixel-rs12']


def _is_fiber(device):
    if device.get('kind') == 'cvt':
        return True
    return device.get('kind') in ('processor', 'card') and bool(device.get('trunks'))


def _app_port_titles(device):
    """The app's own names for a device's fiber ports, in order."""
    if device.get('kind') == 'cvt':
        keys = catalog.fiber_link_keys(catalog.trunks_in(device),
                                       bool(catalog.box_backup_ports(device)))
        return [catalog.fiber_link_title(k, device) for k in keys]
    return [catalog._trunk_title(device, None, i) for i in range(device.get('trunks') or 0)]


def _fiber_devices():
    return [d for d in catalog.devices() if _is_fiber(d)]


def test_the_fiber_models_are_the_ones_the_catalog_says():
    ids = [d['id'] for d in _fiber_devices()]
    assert len(ids) >= 40
    # the trunk-less copper models are not among them
    assert 'novastar-card-h-20xrj45' not in ids
    assert 'brompton-s8' not in ids
    for want in ('brompton-sx40', 'novastar-mx40-pro', 'novastar-mctrl4k', 'brompton-xd',
                 'megapixel-helios-4k',
                 'novastar-cvt4k-s', 'novastar-cvt10', 'megapixel-rs12', 'brompton-card-qd-s'):
        assert want in ids
    # every model drawn one by one is in the catalog
    have = {d['id'] for d in catalog.devices()}
    assert set(DRAWN) <= have


@pytest.fixture(scope='module')
def gear(e2e_server, pw_browser):
    context = pw_browser.new_context()
    page = context.new_page()
    page.goto(e2e_server + '/api/processors')
    page.evaluate("async () => { window.G = await import('/static/js/layout-gear-art.js'); }")
    yield page
    context.close()


def test_every_fiber_model_draws_with_the_apps_ports(gear):
    devices = _fiber_devices()
    got = gear.evaluate("""(devices) => {
        const G = window.G;
        const out = {};
        for (const d of devices) {
            const row = { errors: [], sizes: {} };
            for (const scale of G.GEAR_SCALES) {
                try {
                    const box = G.size(d, scale, { name: 'USR' });
                    const c = document.createElement('canvas');
                    c.width = box.width + 4;
                    c.height = box.height + 4;
                    const placed = G.draw(c.getContext('2d'), d, { x: 2, y: 2, scale, name: 'USR' });
                    const pos = G.portPositions(d, { x: 2, y: 2, scale, name: 'USR' });
                    row.sizes[scale] = [placed.width, placed.height, box.width, box.height,
                                        JSON.stringify(placed.ports) === JSON.stringify(pos)];
                    if (scale === 3) {
                        row.titles = pos.map(p => p.title);
                        row.labels = pos.map(p => p.label);
                        row.sides = [...new Set(pos.map(p => p.side))];
                        row.art = G.artSize(d);
                        const bad = G.artPixels(d).filter(([x, y, w, h]) =>
                            x < 0 || y < 0 || x + w > row.art.w || y + h > row.art.h);
                        row.outside = bad.length;
                    }
                } catch (err) {
                    row.errors.push(`${scale}x: ${err && err.stack || err}`);
                }
            }
            out[d.id] = row;
        }
        return { out, fiber: G.fiberDevices(devices).map(d => d.id),
                 drawn: G.DRAWN_MODELS };
    }""", devices)
    assert got['fiber'] == [d['id'] for d in devices]
    assert sorted(got['drawn']) == sorted(DRAWN)
    for d in devices:
        row = got['out'][d['id']]
        assert not row['errors'], (d['id'], row['errors'])
        assert row['titles'] == _app_port_titles(d), d['id']
        assert len(row['labels']) == len(_app_port_titles(d)) > 0, d['id']
        assert all(row['labels']), d['id']
        # processors and cards face right, boxes face left
        assert row['sides'] == (['left'] if d['kind'] == 'cvt' else ['right']), d['id']
        assert row['outside'] == 0, d['id']
        # a rack unit is 72 wide and 8 per U; a small box 36 or, for a long
        # name, wide enough to print it
        assert row['art']['h'] % 8 == 0 and row['art']['h'] >= 8, d['id']
        assert row['art']['w'] == 72 or 36 <= row['art']['w'] < 72, d['id']
        for scale, (w, h, bw, bh, same) in row['sizes'].items():
            assert (w, h) == (bw, bh), (d['id'], scale)
            assert same, (d['id'], scale, 'portPositions and draw disagree')


def test_the_named_labels_read_as_the_mockup(gear):
    got = gear.evaluate("""(devices) => Object.fromEntries(devices.map(d =>
        [d.id, window.G.fiberPorts(d).map(p => p.label)]))""",
                        [catalog.get_device(i) for i in
                         ('brompton-sx40', 'megapixel-helios-4k', 'novastar-mx40-pro',
                          'brompton-xd', 'novastar-cvt10',
                          'novastar-cvt4k-s', 'megapixel-rs12')])
    assert got['brompton-sx40'] == ['A', 'B', 'C', 'D']
    # the HELIOS Standard 4K's two fiber outputs (2025 brochure p.11)
    assert got['megapixel-helios-4k'] == ['A', 'B']
    assert got['novastar-mx40-pro'] == ['1', '2', '3', '4']
    assert got['brompton-xd'] == ['X1', 'X2']
    assert got['novastar-cvt10'] == ['OPT 1', 'OPT 2']
    assert got['novastar-cvt4k-s'] == ['OPT1', 'OPT2', 'OPT3', 'OPT4']
    assert got['megapixel-rs12'] == ['1']


# Art sizes (width, height in art pixels: 8 per U, 36 wide for a small box)
# that follow the makers' sheets; RACK_UNITS and SMALL_BOXES in
# layout-gear-art.js carry the sheet and page for each.
SHEET_SIZES = {
    'novastar-mx30': (72, 16),
    'novastar-cx80-pro': (72, 16),
    'novastar-vx2000-pro': (72, 16),
    'novastar-vx2000-pro-converter': (72, 16),
    'novastar-novapro-uhd': (72, 32),
    'novastar-novapro-uhd-jr': (72, 24),
    'novastar-novapro-uhd-jr-converter': (72, 24),
    'novastar-vx600': (72, 8),
    'novastar-cvt4k-m': (72, 16),
    'novastar-cvt10-pro': (72, 16),
    'novastar-cvt10-pro-m': (72, 16),
    'novastar-cvt10-m': (36, 8),
    'brompton-xd-t': (72, 16),
    'brompton-xd-s': (36, 8),
    'brompton-card-qd-s': (36, 8),
    'megapixel-helios-8k': (72, 8),
}


def test_the_rack_heights_follow_the_makers_sheets(gear):
    got = gear.evaluate("""(devices) => Object.fromEntries(devices.map(d => {
        const a = window.G.artSize(d);
        return [d.id, [a.w, a.h]];
    }))""", [catalog.get_device(i) for i in SHEET_SIZES])
    assert {k: tuple(v) for k, v in got.items()} == SHEET_SIZES


# The nine models drawn one by one take their height from RACK_UNITS like
# every other rack unit: the S8 (sheet Mar 2025 p.4, 88.9 mm), the XD (sheet
# Mar 2026 p.2, "a 2U"), the MCTRL4K (spec V1.2.1 p.6, front 88.1 mm) and the
# CVT4K-S (spec V1.0.6 p.5, front 89.0 mm, a 19 inch rack) are 2U with the
# SX40 and MX40 Pro; the HELIOS 4K is 1U; the CVT10-S (half a rack wide) and
# the RS12 (1.5U, which whole-U art cannot draw) are small boxes.
DRAWN_SIZES = {
    'brompton-sx40': (72, 16),
    'brompton-s8': (72, 16),
    'novastar-mx40-pro': (72, 16),
    'novastar-mctrl4k': (72, 16),
    'megapixel-helios-4k': (72, 8),
    'brompton-xd': (72, 16),
    'novastar-cvt4k-s': (72, 16),
    'novastar-cvt10': (36, 8),
    'megapixel-rs12': (36, 8),
}


def test_the_drawn_models_are_their_sheets_height(gear):
    assert set(DRAWN_SIZES) == set(DRAWN)
    got = gear.evaluate("""(devices) => Object.fromEntries(devices.map(d => {
        const G = window.G;
        const a = G.artSize(d);
        return [d.id, [a.w, a.h, G.isDrawnModel(d), G.fiberPorts(d).length]];
    }))""", [catalog.get_device(i) for i in DRAWN_SIZES])
    assert {k: tuple(v[:2]) for k, v in got.items()} == DRAWN_SIZES
    assert all(v[2] for v in got.values())
    # the S8's outputs are eight 1G Ethernet: no fiber, so no dots
    assert got['brompton-s8'][3] == 0


def test_each_models_art_is_painted_once_per_scale(gear):
    devices = _fiber_devices()
    got = gear.evaluate("""(devices) => {
        const G = window.G;
        G.clearCache();
        const c = document.createElement('canvas');
        c.width = 400; c.height = 300;
        const ctx = c.getContext('2d');
        for (let round = 0; round < 3; round++) {
            for (const d of devices) G.draw(ctx, d, { x: 0, y: 0, scale: 3, name: 'A' });
        }
        const first = G.artCanvas(devices[0], 3);
        const again = G.artCanvas(devices[0], 3);
        const other = G.artCanvas(devices[0], 2);
        return { stats: G.cacheStats(), same: first === again, differs: first !== other,
                 size: [first.width, first.height] };
    }""", devices)
    n = len(devices)
    assert got['stats']['builds'] == n + 1, got  # one per model at 3x, plus the 2x asked for
    assert got['stats']['hits'] >= 2 * n + 1, got
    assert got['same'] and got['differs']
    w, h = got['size']
    assert w % 3 == 0 and h % 3 == 0


def test_the_art_is_crisp_at_every_size(gear):
    """Every pixel of the drawing is a whole s by s square of one of the
    drawing's own colors (or the canvas, where a small box's tabs leave a
    corner open) - nothing smoothed, nothing blended - drawn at a
    fractional spot on a canvas whose smoothing was on."""
    devices = _fiber_devices() + [catalog.get_device('brompton-s8')]
    got = gear.evaluate("""(devices) => {
        const G = window.G;
        const hex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
        const problems = [];
        let checked = 0;
        for (const d of devices) {
            const colors = new Set(G.artPixels(d).map(o => o[4].toLowerCase()));
            for (const scale of [1, 2, 3, 4]) {
                if (scale !== 3 && !G.DRAWN_MODELS.includes(d.id)) continue;
                const box = G.size(d, scale, {});
                const c = document.createElement('canvas');
                c.width = box.width + 10; c.height = box.height + 10;
                const ctx = c.getContext('2d');
                ctx.imageSmoothingEnabled = true;
                ctx.fillStyle = '#ff00ff';
                ctx.fillRect(0, 0, c.width, c.height);
                const placed = G.draw(ctx, d, { x: 3.4, y: 2.6, scale });
                const a = placed.art;
                if (a.x !== Math.round(a.x) || a.y !== Math.round(a.y)) problems.push(`${d.id} ${scale}x off the pixel grid`);
                const data = ctx.getImageData(a.x, a.y, a.w, a.h).data;
                const at = (x, y) => { const i = (y * a.w + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
                const art = G.artSize(d);
                for (let py = 0; py < art.h; py++) {
                    for (let px = 0; px < art.w; px++) {
                        const [r, g, b, al] = at(px * scale, py * scale);
                        const want = hex(r, g, b);
                        // the corners a small box's tabs leave open show the canvas
                        if (al !== 255 || !(colors.has(want) || want === '#ff00ff')) {
                            problems.push(`${d.id} ${scale}x pixel ${px},${py} is ${want}/${al}`);
                            continue;
                        }
                        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
                            const q = at(px * scale + dx, py * scale + dy);
                            if (q[0] !== r || q[1] !== g || q[2] !== b || q[3] !== al) {
                                problems.push(`${d.id} ${scale}x pixel ${px},${py} is not one square`);
                                dy = dx = scale;
                            }
                        }
                        checked += 1;
                    }
                }
            }
        }
        return { problems: problems.slice(0, 20), count: problems.length, checked };
    }""", devices)
    assert got['count'] == 0, got['problems']
    assert got['checked'] > 20000


def test_the_port_states_draw_differently(gear):
    """Free is hollow, in use is filled in its strand color, a bad strand
    is red with a cross."""
    got = gear.evaluate("""() => {
        const G = window.G;
        const out = {};
        for (const [state, color] of [['free', null], ['used', '#2a7fff'], ['bad', null]]) {
            const c = document.createElement('canvas');
            c.width = 40; c.height = 40;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, 40, 40);
            G.drawPortDot(ctx, 20, 20, 10, state, color);
            const mid = [...ctx.getImageData(20, 20, 1, 1).data];
            const off = [...ctx.getImageData(25, 20, 1, 1).data];
            out[state] = { mid, off };
        }
        const c = document.createElement('canvas');
        c.width = 80; c.height = 40;
        const box = G.drawBarrel(c.getContext('2d'), 40, 20, 3);
        out.barrel = box;
        return out;
    }""")
    assert got['free']['off'][:3] == [0x1b, 0x1c, 0x1f]
    assert got['used']['off'][:3] == [0x2a, 0x7f, 0xff]
    assert got['bad']['off'][:3] == [0xe5, 0x48, 0x4d]
    # the cross runs through the middle of a bad dot
    assert got['bad']['mid'][:3] != [0xe5, 0x48, 0x4d]
    assert got['barrel'] == {'x': 16, 'y': 8, 'w': 48, 'h': 24}

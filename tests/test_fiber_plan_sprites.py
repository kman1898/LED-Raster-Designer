"""The Fiber Plan tab's gear drawings (src/static/img/fiber-plan/) are the
generator's output (tools/fiber_plan_sprites.py), and nothing else.

* Every committed SVG is what the generator draws today, byte for byte
  (line ends aside), and the manifest is the one it writes: a drawing or
  the catalog changed without the generator run again fails here.
* Every device in the processor catalog has a drawing in the manifest, and
  every SVG in the folder is one the manifest names: no file is left over.
* The models whose rack height or width is on the maker's own sheet are
  drawn that size (SHEET_SIZES, with the sheet and page): 72 px for a full
  rack width, 36 px for a half-rack-wide box, 8 px per rack unit.
* A fiber converter made in a single-mode and a multimode model has one
  drawing per model, lettered as the catalog's fiberMode says: a yellow S
  on the single-mode model, an aqua M on the multimode one.

To refresh after a change:
    <venv python> tools/fiber_plan_sprites.py

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_sprites.py
"""
import importlib.util
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'src', 'static', 'img', 'fiber-plan')
TOOL = os.path.join(ROOT, 'tools', 'fiber_plan_sprites.py')


def _tool():
    spec = importlib.util.spec_from_file_location('fiber_plan_sprites', TOOL)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _text(path):
    with open(path, encoding='utf-8') as fh:
        return fh.read().replace('\r\n', '\n')


def test_every_drawing_is_what_the_generator_draws():
    svgs, _doc, _missing = _tool().build()
    assert svgs, 'the generator drew nothing'
    stale = [name for name, text in svgs.items()
             if not os.path.exists(os.path.join(OUT, name + '.svg'))
             or _text(os.path.join(OUT, name + '.svg')) != text]
    assert not stale, (f'{len(stale)} drawings differ from tools/fiber_plan_sprites.py '
                       f'(run it again): {", ".join(sorted(stale)[:12])}')


def test_the_manifest_is_the_one_the_generator_writes():
    _svgs, doc, _missing = _tool().build()
    with open(os.path.join(OUT, 'manifest.json'), encoding='utf-8') as fh:
        committed = json.load(fh)
    assert committed == doc, 'manifest.json differs from tools/fiber_plan_sprites.py (run it again)'


def test_every_catalog_device_has_a_drawing_and_no_file_is_left_over():
    _svgs, doc, missing = _tool().build()
    assert missing == [], f'catalog devices with no drawing: {missing}'
    named = {v['sprite'] for v in doc['devices'].values()}
    files = {f for f in os.listdir(OUT) if f.endswith('.svg')}
    assert files - named == set(), f'drawings no device uses: {sorted(files - named)}'
    assert named - files == set(), f'drawings the manifest names that are not there: {sorted(named - files)}'


# (width, height) in drawing pixels, each read off the maker's own sheet.
SHEET_SIZES = {
    'brompton-sx40': (72, 16),            # SX40 data sheet Feb 2025 p.2: "standard 2U rack form"
    'brompton-s8': (72, 16),              # S8 data sheet Mar 2025 p.4: 482.6 x 88.9 mm
    'brompton-xd': (72, 16),              # XD data sheet Mar 2026 p.2: "rack ears for mounting in a 2U"
    'brompton-xd-t': (72, 16),            # XD-T data sheet Mar 2026 (preliminary) p.2: "2U high 19" rack unit"
    'brompton-xd-s': (36, 8),             # XD-S data sheet July 2025 p.2: "1U high, half rack width"
    'brompton-qd-s': (36, 8),             # QD-S data sheet July 2025 p.2: "1U high, half rack wide"
    'brompton-card-qd-s': (36, 8),        # the same QD-S unit, as the SQ200's card
    'novastar-mx40-pro': (72, 16),        # MX40 Pro spec V1.5.0 p.14: 482.6 x 94.2 mm
    'novastar-mx30': (72, 16),            # MX30 spec V1.5.0 p.12: 482.6 x 94.2 mm
    'novastar-mx20': (72, 8),             # MX20 spec V1.4.1 p.7: 482.6 x 49.9 mm
    'novastar-cx80-pro': (72, 16),        # CX80 Pro spec V1.1.2 p.8: 482.6 x 95.1 mm
    'novastar-vx400': (72, 8),            # VX400 spec V1.0.0 p.8: 483.6 x 301.2 x 50.1 mm
    'novastar-vx400-pro': (72, 8),        # VX400 Pro spec V1.0.1 p.13: 482.6 x 302.2 x 50.1 mm
    'novastar-vx600': (72, 8),            # VX600 spec V1.7.0 p.12: 483.6 x 351.2 x 50.1 mm
    'novastar-vx600-pro': (72, 8),        # VX600 Pro spec V1.0.1 p.14: 482.6 x 302.2 x 50.1 mm
    'novastar-vx1000': (72, 8),           # VX1000 spec V1.6.0 p.12: 483.6 x 351.2 x 50.1 mm
    'novastar-vx1000-pro': (72, 8),       # VX1000 Pro spec V1.0.1 p.14: 482.6 x 302.2 x 50.1 mm
    'novastar-vx2000-pro': (72, 16),      # VX2000 Pro spec V1.0.1 p.14: 482.6 x 409.0 x 94.6 mm
    'novastar-mctrl4k': (72, 16),         # MCTRL4K spec V1.2.1 p.6: front 88.1 mm
    'novastar-mctrl660-pro': (72, 8),     # MCTRL660 Pro spec V1.4.1 p.6: 482.6 x 356.0 x 50.1 mm
    'novastar-mctrl-r5': (72, 8),         # MCTRL R5 spec V1.0.5 p.6: 482.6 x 334.6 x 52.0 mm
    'novastar-novapro-uhd': (72, 32),     # NovaPro UHD spec V1.2.0 p.7: front 177.0 mm
    'novastar-novapro-uhd-jr': (72, 24),  # NovaPro UHD Jr spec V1.5.1 p.8: front 132.5 mm
    'novastar-cvt4k-s': (72, 16),         # CVT4K-S spec V1.0.6 p.5: front 89.0 mm, 19-inch rack
    'novastar-cvt4k-m': (72, 16),         # CVT4K-M spec V1.0.5 p.5: 482.6 x 377.0 x 96.0 mm, 19-inch rack
    'novastar-cvt10-pro': (72, 16),       # CVT10 Pro spec V1.1.1 p.5: front 88.1 mm
    'novastar-cvt10-pro-m': (72, 16),     # CVT10 Pro spec V1.1.1 p.5: front 88.1 mm
    'novastar-cvt10': (36, 8),            # CVT10 spec V1.3.5 p.7: "half-1U in width"
    'novastar-cvt10-m': (36, 8),          # CVT10 spec V1.3.5 p.7: "half-1U in width"
    'megapixel-helios-4k': (72, 8),       # HELIOS spec sheet 2023 p.2: "1RU | 481.5 x 44.2"
    'megapixel-helios-8k': (72, 8),       # HELIOS spec sheet 2023 p.2: "1RU | 481.5 x 44.2"
    'megapixel-rs12': (72, 12),           # RS12 brochure 2025 p.2: "1.5RU", 482.5 x 65.6 mm
}


def _catalog():
    with open(os.path.join(ROOT, 'src', 'static', 'data', 'processor_catalog.json'), encoding='utf-8') as fh:
        return {d['id']: d for d in json.load(fh)['devices']}


def test_the_sizes_follow_the_makers_sheets():
    _svgs, doc, _missing = _tool().build()
    devs = doc['devices']
    got = {k: (devs[k]['w'], devs[k]['h']) for k in SHEET_SIZES if k in devs}
    assert got == SHEET_SIZES
    # a fiber converter mode is drawn as its processor
    for did, d in _catalog().items():
        if d.get('converterOf') in SHEET_SIZES:
            assert (devs[did]['w'], devs[did]['h']) == SHEET_SIZES[d['converterOf']], did
    # u is the height in rack units, for a full-width drawing only
    for did, m in devs.items():
        assert m['u'] == (m['h'] / 8 if m['w'] == 72 else None), did


def test_single_and_multimode_converters_are_lettered_by_the_catalog():
    tool = _tool()
    svgs, doc, _missing = tool.build()
    devs = doc['devices']
    letter = {'single': 'S', 'multi': 'M'}
    moded = {did: d['fiberMode'] for did, d in _catalog().items()
             if d.get('fiberMode') in letter and d.get('kind') == 'cvt'}
    assert moded, 'no single or multimode converter in the catalog'
    assert set(tool.MODE_LETTER) == set(moded)
    for did, mode in moded.items():
        assert tool.MODE_LETTER[did] == letter[mode], did
        # each model has a drawing of its own, never its other-mode twin's
        assert devs[did]['sprite'] == did + '.svg', did
        svg = svgs[did]
        aqua, yellow = f'fill="{tool.AQUA}"', f'fill="{tool.Y}"'
        if mode == 'single':
            assert yellow in svg and aqua not in svg, did
        else:
            assert aqua in svg and yellow not in svg, did

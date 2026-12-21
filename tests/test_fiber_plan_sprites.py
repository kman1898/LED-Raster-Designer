"""The Fiber Plan tab's gear drawings (src/static/img/fiber-plan/) are the
generator's output (tools/fiber_plan_sprites.py), and nothing else.

* Every committed SVG is what the generator draws today, byte for byte
  (line ends aside), and the manifest is the one it writes: a drawing or
  the catalog changed without the generator run again fails here.
* Every device in the processor catalog has a drawing in the manifest, and
  every SVG in the folder is one the manifest names: no file is left over.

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

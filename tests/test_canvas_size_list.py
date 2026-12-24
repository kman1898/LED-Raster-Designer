"""The list of common sizes on the toolbar, right after the Canvas Size boxes.

The rulings (owner, 2026-12-23):
  * A small list sits after the W and H boxes and before Match Screens. Each
    choice reads like "1920 x 1080 (HD)", under Landscape, Wide or Portrait.
  * Picking one does what typing both numbers does, on the active canvas and
    for the tab's own size (Pixel Map, or Show Look on Show Look, Data and
    Power), written once: one save and one undo step for the pair. No screen
    moves. A size the canvas already has records nothing.
  * Closed, it reads the name of the canvas's size, or Custom, whichever way
    the size came: typed, Match Screens, undo and redo, another canvas,
    another tab, New, a show opened, another page.
  * It is hidden wherever the boxes are, and takes no more rows from the
    toolbar than the toolbar had without it.

Run locally:
    python -m pytest tests/test_canvas_size_list.py -v -n 4 --dist loadfile
"""

import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import settled, open_app  # noqa: E402
from test_match_screens import SEED_JS, STATE_JS, _screen  # noqa: E402

LANDSCAPE = ['1280 x 720 (720p)', '1920 x 1080 (HD)', '1920 x 1200 (WUXGA)',
             '2048 x 1080 (DCI 2K)', '2560 x 1440 (QHD)', '2560 x 1600 (WQXGA)',
             '3840 x 2160 (4K UHD)', '4096 x 2160 (DCI 4K)', '5120 x 2880 (5K)',
             '7680 x 4320 (8K UHD)']
WIDE = ['3840 x 1080 (two HD wide)', '5760 x 1080 (three HD wide)', '7680 x 2160 (two 4K wide)']
PORTRAIT = ['1080 x 1920 (HD)', '1200 x 1920 (WUXGA)', '2160 x 3840 (4K UHD)']

LIST = '#canvas-size-list'
# What the closed list reads, and the choice behind it.
READS_JS = """() => {
    const list = document.getElementById('canvas-size-list');
    const o = list.options[list.selectedIndex];
    return [document.querySelector('#canvas-size-pick .canvas-size-name').textContent,
            o ? o.textContent : null];
}"""


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _cancelled(route):
    route.fulfill(status=200, content_type='application/json',
                  body=json.dumps({'ok': False, 'cancelled': True}))


def _open(pw_browser, url, width=1600, height=1000):
    context = pw_browser.new_context(viewport={'width': width, 'height': height})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    # No real Windows dialog may open on the owner's desktop.
    for path in ('save-file', 'open-file', 'select-directory'):
        pg.route(f'**/api/native-dialog/{path}', _cancelled)
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, url)
    pg.wait_for_function("() => window.canvasRenderer.zoom > 0", timeout=20000)
    return context, pg, errors


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg, errors = _open(pw_browser, e2e_server)
    yield pg, errors
    context.close()


def _state(pg):
    return pg.evaluate(STATE_JS)


def _seed(pg, specs=None, **opts):
    pg.locator('#view-tabs .view-tab[data-mode="pixel-map"]').click()
    pg.evaluate(SEED_JS, {'specs': specs or [_screen('A', 300, 200, 4, 3, 100, 100)], 'opts': opts})
    s = _state(pg)
    assert s['fields'] == ['3840', '2160'] and s['server'][:2] == [3840, 2160], s
    return s


def _pick(pg, value):
    pg.locator(LIST).select_option(value)


def _reads(pg, name, option=None):
    got = settled(pg, lambda: pg.evaluate(READS_JS), lambda v: v[0] == name)
    assert got[0] == name, got
    assert got[1] == option if option else got[1].endswith(f'({name})') or got[1] == name, got


def _sized(pg, server, fields=None):
    want = [str(v) for v in (fields or server[:2])]
    s = settled(pg, lambda: _state(pg), lambda v: v['fields'] == want and v['server'] == server)
    assert s['fields'] == want and s['server'] == server and s['canvas'] == server, s
    assert s['renderer'] == [int(v) for v in want], s
    return s


def _stepped(pg, index):
    s = settled(pg, lambda: _state(pg), lambda v: v['index'] == index)
    assert s['index'] == index, s
    # and no second step comes after it
    pg.wait_for_timeout(500)
    assert _state(pg)['index'] == index, _state(pg)


def _type(pg, axis, value):
    pg.locator(f'#toolbar-raster-{axis}').fill(str(value))
    pg.keyboard.press('Enter')


# ── what it holds, and where ─────────────────────────────────────────────

def test_the_sizes_and_the_place(page):
    pg, errors = page
    _seed(pg)
    got = pg.evaluate("""() => {
        const list = document.getElementById('canvas-size-list');
        if (!list) return null;
        const pick = document.getElementById('canvas-size-pick');
        return {
            groups: [...list.querySelectorAll('optgroup')].map(g => [g.label,
                [...g.querySelectorAll('option')].map(o => o.textContent)]),
            values: [...list.querySelectorAll('optgroup option')].every(o =>
                o.textContent.startsWith(o.value.replace('x', ' x ') + ' (')),
            loose: [...list.children].filter(o => o.tagName === 'OPTION')
                .map(o => [o.textContent, o.disabled]),
            after: pick.previousElementSibling.id, before: pick.nextElementSibling.id,
            tip: list.getAttribute('data-tooltip'), label: list.getAttribute('aria-label'),
        };
    }""")
    assert got == {
        'groups': [['Landscape', LANDSCAPE], ['Wide', WIDE], ['Portrait', PORTRAIT]],
        'values': True, 'loose': [['Custom', True]],
        'after': 'toolbar-raster-height', 'before': 'btn-match-screens',
        'tip': 'Canvas Sizes, Pick a common size for the canvas instead of typing it. The screens stay where they are.',
        'label': 'Common canvas sizes',
    }, got
    assert errors == []


# ── picking ──────────────────────────────────────────────────────────────

def test_a_pick_is_one_save_one_step_and_moves_nothing(page):
    pg, errors = page
    before = _seed(pg)
    view = pg.evaluate("() => { const r = window.canvasRenderer; return [r.zoom, r.panX, r.panY]; }")
    puts, lines = [], []

    def seen(request):
        if '/api/canvas/' in request.url and request.method == 'PUT':
            puts.append(json.loads(request.post_data))
        if request.url.endswith('/api/log') and request.post_data and 'raster_change' in request.post_data:
            lines.append(request.post_data)
    pg.on('request', seen)
    try:
        _pick(pg, '1920x1200')
        s = _sized(pg, [1920, 1200, 1920, 1200])
        _stepped(pg, before['index'] + 1)
    finally:
        pg.remove_listener('request', seen)
    assert puts == [{'raster_width': 1920, 'raster_height': 1200,
                     'show_raster_width': 1920, 'show_raster_height': 1200}], puts
    # the line a typed size logs, one for each number
    assert len(lines) == 2 and '1920' in lines[0] and '1200' in lines[1], lines
    assert s['at'] == before['at'] == {'A': [300, 200]}, s
    assert pg.evaluate("() => { const r = window.canvasRenderer; return [r.zoom, r.panX, r.panY]; }") == view
    _reads(pg, 'WUXGA', '1920 x 1200 (WUXGA)')
    # one undo takes back both numbers, one redo brings both
    pg.keyboard.press('Control+z')
    s = _sized(pg, [3840, 2160, 3840, 2160])
    assert s['index'] == before['index'], s
    _reads(pg, '4K UHD', '3840 x 2160 (4K UHD)')
    pg.keyboard.press('Control+Shift+z')
    _sized(pg, [1920, 1200, 1920, 1200])
    _reads(pg, 'WUXGA')
    assert errors == []


def test_the_size_it_has_records_nothing(page):
    pg, errors = page
    before = _seed(pg)
    puts = []

    def seen(request):
        if '/api/canvas/' in request.url:
            puts.append(request.url)
    pg.on('request', seen)
    try:
        # the choice already checked, taken again (WebKit can say so)
        pg.evaluate("""() => document.getElementById('canvas-size-list')
            .dispatchEvent(new Event('change', {bubbles: true}))""")
        _pick(pg, '3840x2160')
        pg.wait_for_timeout(500)
    finally:
        pg.remove_listener('request', seen)
    assert puts == [] and _state(pg)['index'] == before['index'], puts
    _reads(pg, '4K UHD')
    assert errors == []


@pytest.mark.parametrize('mode', ['show-look', 'data-flow', 'power'])
def test_in_a_show_view_it_sizes_the_show_look_canvas(page, mode):
    pg, errors = page
    _seed(pg, show=[1920, 1080])
    _reads(pg, '4K UHD')
    try:
        pg.locator(f'#view-tabs .view-tab[data-mode="{mode}"]').click()
        # the tab's own size
        _reads(pg, 'HD', '1920 x 1080 (HD)')
        _pick(pg, '5760x1080')
        _sized(pg, [3840, 2160, 5760, 1080], [5760, 1080])
        _reads(pg, 'three HD wide')
    finally:
        pg.locator('#view-tabs .view-tab[data-mode="pixel-map"]').click()
    _reads(pg, '4K UHD', '3840 x 2160 (4K UHD)')
    # an unlinked Show Look size stays as it is
    _pick(pg, '2160x3840')
    _sized(pg, [2160, 3840, 5760, 1080])
    _reads(pg, '4K UHD', '2160 x 3840 (4K UHD)')
    assert errors == []


def test_the_active_canvas_is_the_one_sized(page):
    pg, errors = page
    _seed(pg)
    pg.evaluate("() => window.app.setActiveCanvas('c2')")
    settled(pg, lambda: _state(pg), lambda v: v['active'] == 'c2')
    _pick(pg, '1080x1920')
    s = _sized(pg, [1080, 1920, 1080, 1920])
    assert s['active'] == 'c2', s
    _reads(pg, 'HD', '1080 x 1920 (HD)')
    # and it follows the canvas
    pg.evaluate("() => window.app.setActiveCanvas('c1')")
    _reads(pg, '4K UHD', '3840 x 2160 (4K UHD)')
    _sized(pg, [3840, 2160, 3840, 2160])
    assert errors == []


# The answers to two requests the page sends, held back in the page and let
# go in the order the test asks for.
HOLD_JS = """() => {
    const real = window.fetch, held = window.__held = {};
    window.__unhold = () => { window.fetch = real; };
    window.fetch = (url, opts) => {
        const what = opts && opts.method === 'PUT' && /^\\/api\\/canvas\\/[^/]+(\\/active)?$/.exec(String(url));
        const answer = real(url, opts);
        if (!what) return answer;
        return answer.then(r => new Promise(go => { held[what[1] ? 'pick' : 'size'] = () => go(r); }));
    };
}"""


@pytest.mark.parametrize('order', [('size', 'pick'), ('pick', 'size')])
def test_a_canvas_picked_while_a_size_is_saved_keeps_its_own(page, order):
    """A size's answer names the canvas that was active when it was sent.
    Coming in after another canvas was picked, it put that one back: the
    boxes and the list read the other canvas's size (CI, 2026-12-24)."""
    pg, errors = page
    _seed(pg)
    pg.evaluate("() => window.app.setActiveCanvas('c2')")
    settled(pg, lambda: _state(pg), lambda v: v['active'] == 'c2')
    pg.evaluate(HOLD_JS)
    try:
        _pick(pg, '1080x1920')
        pg.wait_for_function("() => window.__held.size")
        pg.evaluate("() => { window.app.setActiveCanvas('c1'); }")
        pg.wait_for_function("() => window.__held.pick")
        for which in order:
            pg.evaluate("(w) => window.__held[w]()", which)
            pg.wait_for_timeout(300)
    finally:
        pg.evaluate("() => window.__unhold()")
    s = _state(pg)
    assert s['active'] == 'c1' and s['fields'] == ['3840', '2160'], s
    _reads(pg, '4K UHD', '3840 x 2160 (4K UHD)')
    assert pg.evaluate("() => window.app.project.canvases.find(c => c.id === 'c2').raster_width") == 1080
    assert errors == []


# ── it tells the truth ───────────────────────────────────────────────────

def test_it_follows_a_typed_size_and_match_screens(page):
    pg, errors = page
    before = _seed(pg, [_screen('MID', 960, 540, 2, 1, 480, 540)])
    _type(pg, 'width', 3000)
    _reads(pg, 'Custom', 'Custom')
    _stepped(pg, before['index'] + 1)
    _type(pg, 'width', 4096)
    _reads(pg, 'DCI 4K')
    _stepped(pg, before['index'] + 2)
    pg.locator('#btn-match-screens').click()
    _reads(pg, 'HD', '1920 x 1080 (HD)')
    _stepped(pg, before['index'] + 3)
    pg.evaluate("() => window.app.undo()")
    _reads(pg, 'DCI 4K')
    pg.evaluate("() => window.app.undo()")
    _reads(pg, 'Custom', 'Custom')
    pg.evaluate("() => window.app.redo()")
    _reads(pg, 'DCI 4K')
    assert errors == []


def test_from_custom_a_pick_works(page):
    pg, errors = page
    before = _seed(pg)
    _type(pg, 'height', 999)
    _reads(pg, 'Custom', 'Custom')
    _stepped(pg, before['index'] + 1)
    _pick(pg, '1280x720')
    _sized(pg, [1280, 720, 1280, 720])
    _reads(pg, '720p')
    assert errors == []


def test_it_follows_new_a_reload_and_another_page(page, e2e_server, pw_browser):
    pg, errors = page
    _seed(pg)
    _pick(pg, '2560x1440')
    _sized(pg, [2560, 1440, 2560, 1440])
    # a page that opens the show
    context, other, other_errors = _open(pw_browser, e2e_server)
    try:
        _reads(other, 'QHD')
        # an edit on that page reaches this one
        _pick(other, '5120x2880')
        _reads(other, '5K')
        _reads(pg, '5K', '5120 x 2880 (5K)')
        _type(other, 'height', 2881)
        _reads(pg, 'Custom', 'Custom')
        # New, at the size Preferences give
        want = other.evaluate("""() => { const p = window.app.getPreferences();
            return p.rasterWidth + 'x' + p.rasterHeight; }""")
        other.evaluate("() => window.app.createNewProject()")
        got = settled(other, lambda: other.locator(LIST).input_value(), lambda v: v == want)
        assert got == want, got
        assert other_errors == []
    finally:
        context.close()
    assert errors == []


def test_it_follows_a_show_opened_from_a_file(page):
    pg, errors = page
    _seed(pg)
    _pick(pg, '3840x1080')
    _sized(pg, [3840, 1080, 3840, 1080])
    file = pg.evaluate("""() => window.app.serializeProjectForFile(
        JSON.parse(JSON.stringify(window.app.project)))""")
    _pick(pg, '1920x1080')
    _sized(pg, [1920, 1080, 1920, 1080])
    pg.evaluate("async (f) => { await window.app._openProjectData(JSON.parse(f), {source: 'file'}); }", file)
    _reads(pg, 'two HD wide', '3840 x 1080 (two HD wide)')
    assert errors == []


# ── the keyboard ─────────────────────────────────────────────────────────

def test_it_is_next_from_the_height_box_and_keeps_its_keys(page):
    """Tab goes box, box, list, Match Screens. The arrow keys belong to the
    list while it has the focus: no screen moves, and the canvas changes
    once, when a size is taken with Enter, not at every size passed."""
    pg, errors = page
    before = _seed(pg)
    pg.locator('#toolbar-raster-height').focus()
    pg.keyboard.press('Tab')
    assert pg.evaluate("() => document.activeElement.id") == 'canvas-size-list'
    pg.evaluate("""() => { const p = HTMLSelectElement.prototype;
        window.__opened = 0; window.__keepPicker = p.showPicker;
        p.showPicker = function () { window.__opened += 1; }; }""")
    try:
        pg.keyboard.press('ArrowDown')
        pg.keyboard.press('ArrowUp')
        pg.wait_for_timeout(300)
        assert pg.evaluate("() => window.__opened") == 2
    finally:
        pg.evaluate("() => { HTMLSelectElement.prototype.showPicker = window.__keepPicker; }")
    s = _state(pg)
    assert s['index'] == before['index'] and s['server'][:2] == [3840, 2160], s
    assert s['at'] == {'A': [300, 200]}, s
    pg.keyboard.press('Tab')
    assert pg.evaluate("() => document.activeElement.id") == 'btn-match-screens'
    assert errors == []


# ── the toolbar ──────────────────────────────────────────────────────────

def test_hidden_with_the_boxes_on_the_3d_tab(page):
    pg, errors = page
    _seed(pg)
    shown = """() => ['toolbar-raster-width', 'canvas-size-list'].map(id =>
        document.getElementById(id).getBoundingClientRect().width > 0)"""
    for tab in pg.locator('#view-tabs .view-tab').all():
        mode = tab.get_attribute('data-mode')
        tab.click()
        pg.wait_for_function("(m) => document.querySelector('#view-tabs .view-tab.active').dataset.mode === m",
                             arg=mode, timeout=10000)
        pg.wait_for_timeout(200)
        box, lst = pg.evaluate(shown)
        assert box == lst, (mode, box, lst)
    pg.locator('#view-tabs .view-tab[data-mode="pixel-map"]').click()
    assert pg.evaluate(shown) == [True, True]
    assert errors == []


# The strip as it is, and as it was without the list and the closer spacing
# a narrow window gives it.
STRIP_JS = """(without) => {
    const strip = document.getElementById('canvas-controls');
    const kids = [...strip.children].filter(e => e.getBoundingClientRect().width > 0);
    const frame = strip.getBoundingClientRect();
    const rows = () => { const tops = [];
        kids.filter(e => e.getBoundingClientRect().width > 0).forEach(e => {
            const r = e.getBoundingClientRect(), mid = r.top + r.height / 2;
            if (!tops.some(t => Math.abs(t - mid) < 8)) tops.push(mid); });
        return tops.length; };
    const now = rows();
    const out = kids.filter(e => e.getBoundingClientRect().right > frame.right + 0.5).map(e => e.id);
    const pick = document.getElementById('canvas-size-pick');
    const face = pick.querySelector('.canvas-size-name');
    const res = {now, out, width: Math.round(pick.getBoundingClientRect().width),
                 cut: face.scrollWidth > face.clientWidth};
    const back = kids.map(e => [e, e.style.cssText]);
    const css = strip.style.cssText;
    strip.style.setProperty('column-gap', '10px', 'important');
    kids.forEach(e => {
        if (e === pick) e.style.setProperty('display', 'none', 'important');
        if (e.classList.contains('canvas-raster-input')) e.style.setProperty('width', '82px', 'important');
        if (e.tagName === 'BUTTON') e.style.setProperty('padding', '4px 10px', 'important');
    });
    res.was = rows();
    back.forEach(([e, t]) => { e.style.cssText = t; });
    strip.style.cssText = css;
    return res;
}"""


def test_the_toolbar_takes_no_more_rows_at_any_width(page):
    """Every window width from 800 up: nothing off the strip's end, no more
    rows than without the list, and the names readable."""
    pg, errors = page
    _seed(pg)
    _pick(pg, '5760x1080')     # the longest name
    _reads(pg, 'three HD wide')
    seen = {}
    try:
        for width in [800, 840, 880, 920, 960, 1024, 1080, 1120, 1200, 1240, 1280,
                      1300, 1360, 1366, 1400, 1439, 1440, 1480, 1536, 1600, 1920]:
            pg.set_viewport_size({'width': width, 'height': 1000})
            pg.wait_for_timeout(120)
            seen[width] = pg.evaluate(STRIP_JS)
        if os.environ.get('LRD_STRIP_OUT'):
            with open(os.environ['LRD_STRIP_OUT'], 'w', encoding='utf-8') as fh:
                fh.write('\n'.join(f'{k} {v}' for k, v in seen.items()))
    finally:
        pg.set_viewport_size({'width': 1600, 'height': 1000})
    bad = {w: v for w, v in seen.items() if v['out'] or v['now'] > v['was'] or v['width'] > 112}
    assert not bad, bad
    assert errors == []


@pytest.mark.parametrize('width', [1280, 1600, 1720, 1799, 1800, 1920])
@pytest.mark.parametrize('selected', ['', '+4 selected'])
def test_the_run_readout_keeps_its_place(page, width, selected):
    """The port or circuit being drawn shows in the strip too: the strip
    takes no more rows with it than it did before the list, in a wide font
    (Linux's) as well. A row more, as the readout comes in the middle of a
    drag, moves the canvas under the pointer."""
    pg, errors = page
    _seed(pg)
    pg.set_viewport_size({'width': width, 'height': 1000})
    wide = pg.add_style_tag(content='#canvas-controls, #canvas-controls * '
                            '{ font-family: Verdana, "DejaVu Sans" !important; }')
    try:
        # the readout's own words, held past the frame that would hide it
        got = pg.evaluate("""([strip, selected]) => {
            const el = document.getElementById('custom-run-readout');
            const was = el.innerHTML;
            el.hidden = false;
            el.querySelector('.cr-label').textContent = 'Circuit S1-12';
            el.querySelector('.cr-pill').textContent = '10 / 12';
            el.querySelector('.cr-selected').textContent = selected;
            el.querySelector('.cr-selected').hidden = !selected;
            const res = (0, eval)('(' + strip + ')')(false);
            el.innerHTML = was;
            el.hidden = true;
            return res;
        }""", [STRIP_JS, selected])
    finally:
        wide.evaluate('(e) => e.remove()')
        pg.set_viewport_size({'width': 1600, 'height': 1000})
    assert got['now'] <= got['was'] and got['out'] == [], got
    assert errors == []


def test_the_closed_list_looks_like_the_boxes(page):
    """The app's own field look, and the name covers the choice's full
    words while the arrow stays clear."""
    pg, errors = page
    _seed(pg)
    got = pg.evaluate("""() => {
        const cs = (e) => { const s = getComputedStyle(e);
            return [s.backgroundColor, s.borderTopColor, s.borderTopLeftRadius, s.fontSize, s.color]; };
        const list = document.getElementById('canvas-size-list');
        const face = document.querySelector('#canvas-size-pick .canvas-size-name');
        const box = document.getElementById('toolbar-raster-height');
        const l = list.getBoundingClientRect(), f = face.getBoundingClientRect(), b = box.getBoundingClientRect();
        const words = document.createRange(); words.selectNodeContents(face);
        const w = words.getBoundingClientRect();
        const hit = document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2);
        return {same: JSON.stringify(cs(list)) === JSON.stringify(cs(box)),
                bg: getComputedStyle(face).backgroundColor === getComputedStyle(list).backgroundColor,
                height: Math.abs(l.height - b.height) <= 1, mid: Math.abs(l.top + l.height / 2 - b.top - b.height / 2) <= 1,
                words: Math.abs(l.top + l.height / 2 - w.top - w.height / 2) <= 1.5,
                inside: f.left >= l.left && f.top >= l.top && f.bottom <= l.bottom,
                arrow: l.right - f.right >= 16, hit: hit && hit.id,
                aria: face.getAttribute('aria-hidden')};
    }""")
    assert got == {'same': True, 'bg': True, 'height': True, 'mid': True, 'words': True, 'inside': True,
                   'arrow': True, 'hit': 'canvas-size-list', 'aria': 'true'}, got
    shots = os.environ.get('LRD_SHOTS')
    if shots:
        pg.screenshot(path=os.path.join(shots, 'canvas-size-closed.png'),
                      clip={'x': 0, 'y': 0, 'width': 1600, 'height': 320})
        pg.set_viewport_size({'width': 1280, 'height': 900})
        pg.wait_for_timeout(300)
        pg.screenshot(path=os.path.join(shots, 'canvas-size-narrow.png'),
                      clip={'x': 0, 'y': 0, 'width': 1280, 'height': 320})
        pg.set_viewport_size({'width': 1600, 'height': 1000})
    assert errors == []

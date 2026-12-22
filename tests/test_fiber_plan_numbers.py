"""A fiber read in numbers on the Fiber Plan tab (fiberCableIsPlain).

The owner, 2026-10-17: "If it is numbers only then don't use colors as they
won't have colors in real life", and 2026-12-22 of a show with one MTP in
numbers and three in colors: "if it is set to numbers then why is it showing
colors on the fiber screen?", "we should have a way to swap on fiber screen
too".

What this file pins:

* beside a fiber in colors, one in numbers is drawn with none: wires, port
  dots, strand dots, the side panel's strands and the run sheet, its strands
  by number; two dots, the Duplex tag, bad strands and barrels stay;
* across a barrel each side follows its own cable;
* Strands read, Colors | Numbers, in the fiber's side panel, and the row in
  its bubble's right-click menu, for every fiber selected: one undo step,
  drawn at once, the binder's strands (_bStrandPiece) the same;
* the Data tab's strand chips and the Strands window show no swatch for it.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_numbers.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

import fiber_plan_rig as rig  # noqa: E402
from conftest import open_app  # noqa: E402
from fiber_plan_rig import CVT, H4F, H5, SX40, at, bubble, dot, outs, quiet, redo, steps, undo  # noqa: E402
from test_binder_fiber_drawings import PAGES_JS, _opts  # noqa: E402
from test_hidden_screen_binder import FEED_JS  # noqa: E402

GRAY = '#C8C8C8'


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


def two(page, **kw):
    """XD A on TAC A in colors and XD B on TAC B in numbers, strands 13 and
    14 (past the first twelve, where a color wears a tracer)."""
    return rig.build(page, {'procs': [{'name': 'MAIN', 'device': SX40}],
                            'cables': [{'kind': 'tac', 'strands': 24, 'name': 'TAC A'}, {'kind': 'tac', 'strands': 24, 'name': 'TAC B', 'labels': 'numbers'}],
                            'links': [[0, 'p1', 0, [13, 14]], [1, 'p1', 1, [13, 14]]], **kw})


# What a fiber, its link and its two ports are drawn in: every color in use,
# the tracers, the words beside its strands' dots.
LOOK_JS = """([cable, out, link]) => {
    const q = (s) => [...document.querySelectorAll(`#fp-stage ${s}`)];
    const bg = (e) => getComputedStyle(e).backgroundColor;
    const wires = q(`.fp-svg-wires path[data-fp-link="${link}"]`);
    const mine = window.app._fp.layout.cables.find(c => c.cable.id === cable);
    return {
        wires: [...new Set(wires.filter(w => !w.classList.contains('fp-tracer')).map(w => w.getAttribute('stroke')))].sort(),
        tracers: wires.filter(w => w.classList.contains('fp-tracer')).length,
        ports: [out, link].map(p => q(`[data-fp-dot="${p}"]`).map(bg)),
        strands: [...new Set(q(`[data-fp-dot^="cab:${cable}:"].fp-cdot-on`).map(bg))].sort(),
        numbers: q('.fp-ch').filter(e => { const x = parseFloat(e.style.left); return x >= mine.x && x <= mine.x + mine.w && parseFloat(e.style.top) >= mine.y - 10 && parseFloat(e.style.top) <= mine.y + mine.h; }).map(e => e.textContent),
        titles: q(`[data-fp-dot^="cab:${cable}:l:"].fp-cdot-on`).map(e => e.title),
        tips: wires.map(w => (w.querySelector('title') || {}).textContent || ''),
        binder: [13, 14].map(n => window.app._bStrandPiece(n, window.app.getFiberCable(cable))),
    }; }"""

BLUE, ORANGE = 'rgb(31, 95, 168)', 'rgb(242, 128, 32)'
PLAIN = 'rgb(200, 200, 200)'


def in_colors(got):
    return (got['wires'] == ['#1F5FA8', '#F28020'] and got['tracers'] and not got['numbers']
            and got['ports'] == [[BLUE, ORANGE], [ORANGE, BLUE]] and got['strands'] == sorted([BLUE, ORANGE])
            and all(b['swatch'] for b in got['binder']))


def in_numbers(got):
    return (got['wires'] == [GRAY] and got['tracers'] == 0 and got['numbers'] == ['13', '13', '14', '14']
            and got['ports'] == [[PLAIN, PLAIN]] * 2 and got['strands'] == [PLAIN]
            and [(b['text'], b['swatch']) for b in got['binder']] == [('13', None), ('14', None)])


def look(page, ids, n):
    out, link = outs(page)[n]
    return page.evaluate(LOOK_JS, [ids['cables'][n], out, link])


def test_the_two_kinds_side_by_side(page):
    ids = two(page)
    a, b = look(page, ids, 0), look(page, ids, 1)
    assert in_colors(a), a
    assert in_numbers(b), b
    # by number wherever it is named, and still a pair
    assert b['titles'] == ['TAC B · 13 (in use)', 'TAC B · 14 (in use)'], b
    assert not [t for t in b['titles'] + b['tips'] if any(w in t for w in ('Blue', 'Orange', 'Black'))], b
    assert page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-mode-tag')].map(e => e.textContent)") == ['Duplex'] * 4
    # the numbers clear of the words in the middle of its box
    assert page.evaluate("""(id) => { const b = document.querySelector(`#fp-stage .fp-bubble[data-fp-id="${id}"]`).getBoundingClientRect();
        const box = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
        const words = [...document.querySelectorAll(`#fp-stage .fp-bubble[data-fp-id="${id}"] b, #fp-stage .fp-bubble[data-fp-id="${id}"] span`)].map(box);
        const nums = [...document.querySelectorAll('#fp-stage .fp-ch')].map(box).filter(r => r.left > b.left && r.right < b.right && r.top > b.top - 4 && r.bottom < b.bottom + 4);
        return [nums.length, nums.filter(n => words.some(w => n.left < w.right && n.right > w.left && n.top < w.bottom && n.bottom > w.top)).length]; }""", ids['cables'][1]) == [4, 0]
    assert page.errors == []


@pytest.mark.parametrize('font', ['', 'Verdana, "DejaVu Sans"'], ids=['own', 'wide'])
def test_a_long_name_stands_clear_of_the_numbers(page, font):
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': SX40}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'A LONG NAME FOR THE FIBER TO THE STAGE LEFT RACK', 'labels': 'numbers'}],
                           'links': [[0, 'p1', 0, [11, 12]]]}, tab=False)
    page.evaluate("(f) => { document.getElementById('fp-stage').style.fontFamily = f; }", font)
    rig.open_tab(page)
    got = page.evaluate("""(id) => { const b = document.querySelector(`#fp-stage .fp-bubble[data-fp-id="${id}"]`);
        const rects = (e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()]; };
        const lines = [...b.querySelectorAll('b, em, span')].flatMap(rects), nums = [...document.querySelectorAll('#fp-stage .fp-ch')].flatMap(rects);
        return [nums.length, nums.filter(n => lines.some(w => n.left < w.right && n.right > w.left && n.top < w.bottom && n.bottom > w.top)).length]; }""", ids['cables'][0])
    page.evaluate("() => { document.getElementById('fp-stage').style.fontFamily = ''; }")
    assert got == [4, 0]
    assert page.errors == []


def test_the_side_panel_swaps_it(page):
    ids = two(page)
    page.mouse.click(*at(page, bubble(ids['cables'][0])))
    quiet(page)
    seg = '#fp-inspector [data-fp-act="strand-labels"]'
    on = lambda: page.evaluate("(s) => [...document.querySelectorAll(s)].map(b => [b.textContent, b.classList.contains('on')])", seg)  # noqa: E731
    assert on() == [['Colors', True], ['Numbers', False]]
    page.click(f'{seg}[data-mode="colors"]')        # as it is: nothing to do
    quiet(page)
    assert steps(page) == 0
    page.click(f'{seg}[data-mode="numbers"]')
    quiet(page)
    assert on() == [['Colors', False], ['Numbers', True]]
    got = look(page, ids, 0)
    assert in_numbers(got), got
    assert steps(page) == 1 and page.evaluate("() => window.app.history[1].action") == 'Set Strand Labels'
    # its strands in the panel by number, no color
    cells = page.evaluate("() => [...document.querySelectorAll('#fp-inspector .fp-strand')].map(e => [e.textContent, e.title, getComputedStyle(e).backgroundColor])")
    assert [c[0] for c in cells] == [str(n) for n in range(1, 25)] and cells[12] == ['13', '13', PLAIN] and cells[0][1] == '1'
    undo(page)
    assert in_colors(look(page, ids, 0))
    redo(page)
    assert in_numbers(look(page, ids, 0)) and page.errors == []


def rows(page, cable):
    page.mouse.click(*at(page, bubble(cable)), button='right')
    return page.evaluate("() => [...document.querySelectorAll('#fp-ctx [data-m]')].map(e => e.textContent)")


def test_a_right_click_swaps_every_fiber_selected(page):
    ids = two(page)
    a, b = ids['cables']
    page.evaluate("() => window.app.createFiberCable({kind: 'cat-snake', copper: 'Cat6A', strands: 2}, 'New Cat Snake')")
    quiet(page)
    rig.redrawn(page)
    was = steps(page)
    # one fiber: the row names what it changes to
    assert rows(page, b)[0] == 'Strands read in colors'
    page.click('#fp-ctx [data-m="labels:colors"]')
    quiet(page)
    assert in_colors(look(page, ids, 1)) and steps(page) == was + 1
    assert rows(page, a)[0] == 'Strands read in numbers'
    page.keyboard.press('Escape')
    # several, a Cat snake among them: the fibers, in one step
    snake = page.evaluate("() => window.app.getFiberCables().find(c => c.kind === 'cat-snake').id")
    page.keyboard.down('Shift')
    for c in (a, b, snake):
        page.mouse.click(*at(page, bubble(c)))
    page.keyboard.up('Shift')
    assert rows(page, a)[0] == 'Strands read in numbers (2 fibers)'
    page.click('#fp-ctx [data-m="labels:numbers"]')
    quiet(page)
    assert in_numbers(look(page, ids, 0)) and in_numbers(look(page, ids, 1)) and steps(page) == was + 2
    undo(page)
    assert in_colors(look(page, ids, 0)) and in_colors(look(page, ids, 1))
    # and none for the snake
    page.keyboard.press('Escape')
    assert not [r for r in rows(page, snake) if 'read' in r]
    page.keyboard.press('Escape')
    page.mouse.click(*at(page, bubble(snake)))
    quiet(page)
    assert page.locator('#fp-inspector [data-fp-act="strand-labels"]').count() == 0 and page.errors == []


@pytest.mark.parametrize('gray', ['home', 'jump'])
def test_across_a_barrel_each_side_follows_its_cable(page, gray):
    labels = [{'labels': 'numbers'} if gray == w else {} for w in ('home', 'jump')]
    ids = rig.build(page, {'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': SX40}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'HOME', **labels[0]}, {'kind': 'tac', 'strands': 4, 'name': 'JUMP', **labels[1]}],
                           'links': [[0, 'p1', 1, [1, 2]]]})
    out, link = outs(page)[0]
    page.evaluate("([h, t, b]) => window.app._fpSaveBarrels([{id: 'bar1', from: h, to: t, beachId: b, fromStrands: [3, 4]}], 'Add Barrel')", [*ids['cables'], ids['beaches'][0]])
    quiet(page)
    rig.redrawn(page)
    got = page.evaluate("""([out, link]) => { const q = (s) => [...document.querySelectorAll(`#fp-stage ${s}`)]; const bg = (e) => getComputedStyle(e).backgroundColor;
        return { ports: [out, link].map(p => q(`[data-fp-dot="${p}"]`).map(bg)), wires: [...new Set(q(`path[data-fp-link="${link}"]`).map(w => w.getAttribute('stroke')))].sort(),
            names: ['l', 'r'].map(s => q(`.fp-xs-${s}`).slice(0, 2).map(e => [e.textContent, getComputedStyle(e.querySelector('i')).display !== 'none'])) }; }""", [out, link])
    green, brown = 'rgb(26, 154, 72)', 'rgb(122, 74, 46)'
    if gray == 'home':
        assert got == {'ports': [[PLAIN, PLAIN], [ORANGE, BLUE]], 'wires': sorted([GRAY, '#1F5FA8', '#F28020']),
                       'names': [[['3', False], ['4', False]], [['1 Blue', True], ['2 Orange', True]]]}, got
    else:
        assert got == {'ports': [[green, brown], [PLAIN, PLAIN]], 'wires': sorted(['#1A9A48', '#7A4A2E', GRAY]),
                       'names': [[['3 Green', True], ['4 Brown', True]], [['1', False], ['2', False]]]}, got
    # and on the run sheet the same: gray on the one side only
    assert page.evaluate(FEED_JS) == 1
    page.evaluate("async () => { await window.app._fpLoadManifest(); await window.app._fpPreloadSprites(); }")
    sheet = next(p for p in page.evaluate(PAGES_JS, _opts()) if p['fiber']['page'] == 'run-sheet')
    colors = {str(o.get('stroke') or o.get('color') or '').upper() for o in sheet['ops'] if o['op'] != 'text'}
    mine, other = ({'#1A9A48', '#7A4A2E'}, {'#1F5FA8', '#F28020'}) if gray == 'home' else ({'#1F5FA8', '#F28020'}, {'#1A9A48', '#7A4A2E'})
    assert GRAY in colors and other <= colors and not mine & colors, colors
    assert 'A fiber read in numbers is gray.' in sheet['bubble']['note'] and page.errors == []


def test_bidi_and_bad_strands_stay(page):
    rig.build(page, {'procs': [{'name': 'H5', 'device': H5, 'cards': [{'device': H4F, 'boxes': [{'device': CVT}]}]}],
                     'cables': [{'kind': 'tac', 'strands': 4, 'name': 'TAC A', 'labels': 'numbers'}], 'bidi': [0], 'links': [[0, 'p1', 0, [1]]]})
    out, link = next(o for o in outs(page) if o[1] and o[1].endswith(':p1'))
    c = page.evaluate("() => window.app.getFiberCables()[0].id")
    page.evaluate("(id) => window.app._processorRequest(`/api/fiber-cables/${id}/strands/3`, 'PUT', { bad: true }, 'Mark Strand Bad')", c)
    quiet(page)
    rig.redrawn(page)
    assert page.locator(dot(out)).count() == 1 and page.locator(dot(link)).count() == 1
    assert 'BiDi' in page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-mode-tag')].map(e => e.textContent)")
    page.mouse.click(*at(page, bubble(c)))
    quiet(page)
    cells = page.evaluate("() => [...document.querySelectorAll('#fp-inspector .fp-strand')].map(e => [e.textContent, e.classList.contains('bad')])")
    assert cells == [['1', False], ['2', False], ['✕', True], ['4', False]] and page.errors == []


def test_the_data_tab_and_the_strands_window_show_no_swatch(page):
    ids = two(page)
    page.click('[data-mode="data-flow"]')
    got = page.evaluate("""([a, b]) => { const app = window.app; const out = {};
        for (const [k, id] of [['colors', a], ['numbers', b]]) {
            app._setDataCableSheetOpen({kind: 'cvt', id}, true); app.renderHardwareDock();
            out[k] = [...document.querySelectorAll(`[data-lrd-field^="fiber-strand-${id}-p1"]`)].map(c => [c.textContent, c.querySelectorAll('.hw-dock-fiber-swatch').length]).sort();
            app._setDataCableSheetOpen({kind: 'cvt', id}, false);
        }
        app.renderHardwareDock(); return out; }""", [ids['boxes'][0]['id'], ids['boxes'][1]['id']])
    assert got == {'colors': [['13 Blue/Black', 1], ['14 Orange/Black', 1]], 'numbers': [['13', 0], ['14', 0]]}, got
    for n, want in ((0, 24), (1, 0)):
        rig.open_tab(page)
        page.mouse.click(*at(page, bubble(ids['cables'][n])))
        quiet(page)
        page.click('#fp-inspector [data-fp-act="strands"]')
        page.wait_for_selector('.strands-strand')
        assert page.locator('.strands-strand').count() == 24 and page.locator('.strands-strand > i').count() == want
        page.keyboard.press('Escape')
        page.wait_for_function("() => !document.querySelector('.strands-strand') || !document.querySelector('.strands-strand').offsetParent")
    assert page.errors == []

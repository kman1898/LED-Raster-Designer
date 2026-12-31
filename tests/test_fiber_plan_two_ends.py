"""A link whose two ends sit on different strands, on the Fiber Plan tab.

An output's end on a fiber (fiberPlan.ends) and its box's link are two
records, so the two can be on different strands: light in on 4, the box on
5. A drag puts both on the same ones (test_fiber_plan_own_box.py); a show
patched one end at a time before that, and the Data tab, can still hold them
apart (`put_out`). The tab drew such a link as if it were right. What this
module holds (fiber_plan_rig):

  - the link is red and broken, each half on its own strand, with a ! at both
    ends that says why, and a ring on its strands; the side panel says it in
    words for the link, the output and the fiber, with the clicks that put
    it right, one undo step each; undo, redo and opening the show again keep
    it as it is;
  - two outputs on each other's strands go back in one click;
  - through a barrel it is the home run's strands that are compared;
  - never for an end that is not patched, a run through barrels onto other
    strand numbers, a BiDi strand of its output's pair, copper, or anything
    Auto patch makes;
  - a locked screen refuses the click;
  - a swap, a bad strand or the Data tab moves the output along with its link;
  - paper prints as it did.

Run locally:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_two_ends.py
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
from fiber_plan_rig import (CVT, H4F, H5, SX40, at, bubble, dot, drag, ends, hush, links, mode, outs, quiet, redo,  # noqa: E402
                            steps, strand, toast, undo)
from test_hidden_screen_binder import FEED_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context, pg = rig.new_page(pw_browser, open_app, e2e_server)
    yield pg
    context.close()


@pytest.fixture(autouse=True)
def _no_errors(page):
    yield
    assert page.errors == [], page.errors


CARD = {'device': H4F, 'boxes': [{'device': CVT}, {'device': CVT}]}
SHOW = {'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': H5, 'cards': [CARD]}], 'bidi': [0, 1],
        'cables': [{'kind': 'tac', 'strands': 12, 'name': 'TAC A'}, {'kind': 'tac', 'strands': 12, 'name': 'TAC B'}]}


def red(page):
    """What the plan shows of links apart: {links: the red wires' links,
    ends: the red wires' outputs, marks: [the ! marks' links], rings: [the
    ringed strands]}."""
    return page.evaluate("""() => { const q = (s) => [...document.querySelectorAll('#fp-stage ' + s)], uniq = (l) => [...new Set(l)].sort();
        return { links: uniq(q('.fp-apart-wire[data-fp-link]').map(e => e.getAttribute('data-fp-link'))),
                 ends: uniq(q('.fp-apart-wire[data-fp-id]').map(e => e.getAttribute('data-fp-id'))),
                 marks: q('.fp-apart').map(e => e.getAttribute('data-fp-link')).sort(),
                 rings: uniq(q('.fp-cdot-apart').map(e => e.getAttribute('data-fp-dot'))) }; }""")


NONE = {'links': [], 'ends': [], 'marks': [], 'rings': []}


def notes(page):
    return page.evaluate("() => [...document.querySelectorAll('#fp-inspector .fp-apart-note')].map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''))")


def fixes(page):
    return page.locator('#fp-inspector [data-fp-act="apart-fix"]').all_inner_texts()


def fix(page, text):
    page.locator('#fp-inspector [data-fp-act="apart-fix"]', has_text=text).first.click()
    quiet(page)


def put_out(page, out, cable, strands):
    """One output's end alone on these strands, one undo step: as a show
    patched one end at a time holds it."""
    page.evaluate("""([out, cable, strands]) => { const a = window.app;
        return a._fpGesture(null, () => a._fpSaveEnds([...a.fiberPlanEnds().filter(e => e.out !== out), { out, cable, strands }], 'Patch Output to Fiber')); }""", [out, cable, strands])
    quiet(page)


def patched(page, spec=SHOW, n=2):
    """A show with its first `n` links whole, output and box."""
    ids = rig.build(page, spec)
    ports = [p for p in outs(page) if p[1]]
    mode(page, 'auto')
    for out, _ in ports[:n]:
        drag(page, dot(out), bubble(ids['cables'][0]))
    assert red(page) == NONE
    return ids, ports


def test_an_output_moved_off_its_boxs_strand(page):
    ids, ports = patched(page)
    tac = ids['cables'][0]
    out, box_in = ports[1]
    assert ends(page)[out] == [tac, [2]] and links(page)[box_in] == [tac, [2]]
    before = steps(page)
    drag(page, dot(out), strand(tac, 1))        # held by the other output: refused, nothing red
    assert red(page) == NONE and steps(page) == before
    page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", tac)
    put_out(page, out, tac, [7])
    want = {'links': [box_in], 'ends': [out], 'marks': [box_in, box_in],
            'rings': sorted(f'cab:{tac}:{side}:{n}' for side in 'lr' for n in (1, 6))}
    assert red(page) == want
    # the other link keeps its colors, and a red strand's wire is no dashed one
    other = page.evaluate("(l) => [...document.querySelectorAll(`#fp-stage path[data-fp-link=\"${l}\"]`)].map(e => [e.classList.contains('fp-apart-wire'), getComputedStyle(e).strokeDasharray])", ports[0][1])
    assert other and all(o == [False, 'none'] for o in other)
    look = page.evaluate("(l) => { const s = getComputedStyle(document.querySelector(`#fp-stage .fp-apart-wire[data-fp-link=\"${l}\"]`)); return [s.stroke, s.strokeDasharray]; }", box_in)
    assert look[0] == 'rgb(255, 59, 71)' and look[1] != 'none'
    # both marks can be read and clicked: nothing lies over them, and they stand by their own ends
    spots = page.evaluate("""([o, i]) => { const c = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
        const at = (id) => c(document.querySelector(`#fp-stage [data-fp-dot="${id}"]`));
        return [...document.querySelectorAll('#fp-stage .fp-apart')].map(e => { const [x, y] = c(e);
            return { top: document.elementFromPoint(x, y) === e, near: Math.min(...[at(o), at(i)].map(([a, b]) => Math.hypot(a - x, b - y))) }; }); }""", [out, box_in])
    assert len(spots) == 2 and all(s['top'] and s['near'] < 40 for s in spots), spots
    title = page.evaluate("(o) => window.app._fp.model.procs[0].outputs.find(x => x.id === o).short", out)
    box = page.evaluate("(i) => { const [b, k] = i.split(':'), x = window.app._fp.model.byBox.get(b); return `${x.title} ${x.inputs.find(n => n.key === k).title}`; }", box_in)
    why = f'{title} goes in on strand 7 Red of TAC A and {box} is on strand 2 Orange. Put both ends on the same strand.'
    assert page.evaluate("() => [...document.querySelectorAll('#fp-stage .fp-apart')].map(e => e.title)") == [why, why]
    # said for the link, the output and the fiber; nothing picked says how many
    assert 'ends on different strands' in page.inner_text('#fp-inspector').lower()
    page.click('#fp-stage .fp-apart >> nth=0')
    assert page.evaluate("() => window.app._fp.selected") == {'kind': 'link', 'id': box_in}
    assert notes(page) == [why] and fixes(page) == [f'Move {title} to strand 2', f'Move {box} to strand 7']
    page.evaluate("(o) => window.app._fpSelect('end', o)", out)
    assert notes(page) == [why]
    page.mouse.click(*at(page, bubble(tac)))
    quiet(page)
    assert notes(page) == [why]
    page.mouse.click(*at(page, bubble(ids['cables'][1]))) if page.locator(bubble(ids['cables'][1])).count() else None
    # undo, redo, and the show opened again
    undo(page)
    assert red(page) == NONE
    redo(page)
    assert red(page)['links'] == [box_in]
    page.evaluate(rig.LOAD_JS, page.evaluate("() => fetch('/api/project').then(r => r.json())"))
    rig.open_tab(page)
    assert red(page)['links'] == [box_in] and red(page)['marks'] == [box_in, box_in]
    # put right from either end, one undo step each
    for text, both in ((f'Move {title}', [2]), (f'Move {box}', [7])):
        page.evaluate("(l) => window.app._fpSelect('link', l)", box_in)
        before = steps(page)
        fix(page, text)
        assert ends(page)[out] == [tac, both] and links(page)[box_in] == [tac, both]
        assert red(page) == NONE and notes(page) == [] and steps(page) == before + 1
        undo(page)
        assert red(page)['links'] == [box_in]
    redo(page)
    assert red(page) == NONE and ends(page)[out] == [tac, [7]]


def test_a_cat_snakes_two_ends_on_different_channels(page):
    """An output on a channel of a Cat snake, and its box put on another one
    on the Data tab: red, the reason in channels, and both fixes. (On the
    plan itself a snake's two ends go together.)"""
    ids = rig.build(page, {'procs': [{'name': 'MAIN', 'device': SX40}],
                           'cables': [{'kind': 'cat-snake', 'copper': 'Cat6A', 'strands': 4, 'name': 'Cat6A A'}]})
    cat = ids['cables'][0]
    out, box_in = [p for p in outs(page) if p[1]][1]
    page.evaluate("""([out, cable]) => fetch('/api/project/fiber-plan', {method: 'PUT', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ends: [{out, cable, strands: [4]}]})}).then(r => r.json()).then(d => { window.app.project.fiberPlan = d.fiberPlan; })""", [out, cat])
    assert ends(page) == {out: [cat, [4]]} and links(page) == {} and red(page) == NONE
    page.evaluate("""([link, cable]) => { const [b, k] = link.split(':'), a = window.app;
        return a.setFiberLink(a.fiberBoxById(b), k, { cable, strands: [2] }); }""", [box_in, cat])
    quiet(page)
    assert links(page) == {box_in: [cat, [2]]}
    assert ends(page) == {out: [cat, [4]]}
    rig.redrawn(page)                  # (a change from off the tab is drawn on its next tick)
    assert red(page) == {'links': [box_in], 'ends': [out], 'marks': [box_in, box_in],
                         'rings': sorted(f'cab:{cat}:{side}:{n}' for side in 'lr' for n in (1, 3))}
    page.click('#fp-stage .fp-apart >> nth=0')
    said = notes(page)
    assert len(said) == 1 and 'goes in on channel 4 of Cat6A A' in said[0] and 'is on channel 2. ' in said[0], said
    assert said[0].endswith('Put both ends on the same channel.'), said
    text = page.inner_text('#fp-inspector')
    assert 'ends on different channels' in text.lower() and 'strand' not in text.lower(), text
    assert [f.split(' to ')[1] for f in fixes(page)] == ['channel 2', 'channel 4']
    for side, want in (('box', 4), ('out', 2)):
        page.evaluate("(l) => window.app._fpSelect('link', l)", box_in)
        page.locator(f'#fp-inspector [data-fp-act="apart-fix"][data-side="{side}"]').click()
        quiet(page)
        assert links(page)[box_in] == [cat, [want]] and red(page) == NONE, side
        undo(page)
        assert red(page)['links'] == [box_in], side


def test_two_outputs_on_each_others_strands(page):
    ids = rig.build(page, {**SHOW, 'links': [[0, 'p1', 0, [1]], [0, 'p2', 0, [2]]]})
    tac = ids['cables'][0]
    a, b = [p for p in outs(page) if p[1]][:2]
    put_out(page, a[0], tac, [2])
    assert red(page)['links'] == [a[1]]
    page.evaluate("(l) => window.app._fpSelect('link', l)", a[1])
    # the box's own strand is free of other outputs: one click
    assert len(fixes(page)) == 1 and fixes(page)[0].endswith('to strand 1')
    put_out(page, b[0], tac, [1])
    assert red(page)['links'] == sorted([a[1], b[1]]) and len(red(page)['marks']) == 4
    page.mouse.click(*at(page, bubble(tac)))
    quiet(page)
    assert len(notes(page)) == 2 and set(fixes(page)) == {"Move 2 outputs to their boxes' strands"}
    before = steps(page)
    fix(page, 'Move 2 outputs')
    assert ends(page) == {a[0]: [tac, [1]], b[0]: [tac, [2]]} and red(page) == NONE and steps(page) == before + 1
    undo(page)
    assert len(red(page)['links']) == 2


def test_an_output_in_the_way_that_is_right_where_it_is(page):
    """Its strand is not taken from it: only the other way is offered."""
    ids = rig.build(page, {**SHOW, 'links': [[0, 'p1', 0, [1]]]})
    tac = ids['cables'][0]
    a, b = [p for p in outs(page) if p[1]][:2]
    page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", tac)
    put_out(page, a[0], tac, [5])
    put_out(page, b[0], tac, [1])
    page.evaluate("(l) => window.app._fpSelect('link', l)", a[1])
    assert red(page)['links'] == [a[1]] and len(fixes(page)) == 1 and fixes(page)[0].endswith('to strand 5')


def test_a_pair_and_a_run_through_a_barrel(page):
    ids = rig.build(page, {'beaches': ['Truss'], 'procs': [{'name': 'MAIN', 'device': H5, 'cards': [CARD]}],
                           'cables': [{'kind': 'tac', 'strands': 12, 'name': 'HOME'}, {'kind': 'tac', 'strands': 4, 'name': 'RUN'}]})
    home, run = ids['cables']
    out, box_in = outs(page)[0]
    truss = f'#fp-stage [data-fp-mid="{ids["beaches"][0]}"]'
    mode(page, 'duplex')
    # the run lands on other strand numbers: 5 and 6 of HOME meet 1 and 2 of RUN
    drag(page, dot(out), strand(home, 5))
    drag(page, dot(out), bubble(home), truss, bubble(run), dot(box_in))
    assert links(page)[box_in] == [run, [1, 2]] and ends(page)[out] == [home, [5, 6]]
    assert red(page) == NONE
    page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", home)
    put_out(page, out, home, [9, 10])
    now = red(page)
    assert now['links'] == [box_in] and now['ends'] == [out] and len(now['marks']) == 2
    assert {int(k.split(':')[3]) + 1 for k in now['rings']} == {5, 6, 9, 10} and all(home in k for k in now['rings'])
    page.click('#fp-stage .fp-apart >> nth=0')
    why, = notes(page)
    assert 'goes in on strands 9 Yellow and 10 Violet of HOME' in why
    assert 'runs back to strands 5 Slate and 6 White. Put both ends on the same strands.' in why
    assert len(fixes(page)) == 1 and fixes(page)[0].endswith('to strands 5 and 6')
    fix(page, 'Move')
    assert ends(page)[out] == [home, [5, 6]] and red(page) == NONE


def test_no_false_alarm(page):
    """Everything the tab makes by itself, and every end not patched yet."""
    # no output end at all, and an output with no box link
    ids = rig.build(page, {**SHOW, 'links': [[0, 'p1', 0, [3]]]})
    ports = [p for p in outs(page) if p[1]]
    assert red(page) == NONE
    mode(page, 'auto')
    put_out(page, ports[1][0], ids['cables'][0], [1])
    assert red(page) == NONE and ports[1][1] not in links(page)
    # the rest by Auto patch, BiDi, then as pairs and back
    page.click('#fp-auto-on')
    page.wait_for_function("() => !window.app._fpUnpatched().length")
    quiet(page)
    assert red(page) == NONE and len(links(page)) == len(ports)
    for word in ('duplex', 'bidi'):
        for box in ids['boxes'][:2]:
            page.evaluate("([b, want]) => window.app._fpSetFiberMode([window.app._fp.model.byBox.get(b)], want)", [box['id'], word == 'bidi'])
            quiet(page)
        assert red(page) == NONE, word
    page.click('#fp-auto-on')
    quiet(page)
    # copper on a link whose output is on a fiber
    page.evaluate("(b) => window.app.setFiberLink(window.app.fiberBoxById(b), 'p1', { cable: null }, 'Clear Fiber Link')", ids['boxes'][0]['id'])
    quiet(page)
    rig.redrawn(page)
    assert red(page) == NONE


def test_a_locked_screen_refuses_the_click(page):
    ids = rig.build(page, {**SHOW, 'links': [[0, 'p1', 0, [1]]]})
    tac = ids['cables'][0]
    out, box_in = next(p for p in outs(page) if p[1])
    page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", tac)
    put_out(page, out, tac, [4])
    assert red(page)['links'] == [box_in]
    assert page.evaluate(FEED_JS) == 1
    page.evaluate("""async () => { const l = window.app.project.layers.find(x => x.name.startsWith('FEED'));
        await fetch(`/api/layer/${l.id}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({locked: true})}); l.locked = true;
        window.app.resetHistory('Fiber Plan test'); }""")
    rig.open_tab(page)
    page.evaluate("(l) => window.app._fpSelect('link', l)", box_in)
    was = (ends(page), links(page))
    for text in fixes(page):
        hush(page)
        fix(page, text)
        assert 'is locked. Unlock it to change it.' in toast(page)
    assert (ends(page), links(page)) == was and steps(page) == 0 and red(page)['links'] == [box_in]


def test_an_output_goes_along_with_a_link_moved_elsewhere(page):
    """The Strands window's swap, a strand marked bad and the Data tab move a
    link; the output on its strands goes with it, never one that was
    already off them."""
    ids, ports = patched(page, {**SHOW, 'cables': SHOW['cables'][:1]})
    tac = ids['cables'][0]
    (o1, i1), (o2, i2) = ports[:2]
    send = """([method, url, body]) => fetch(url, {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}).then(r => r.json())
        .then(d => { if (d.error) throw new Error(d.error); return window.app.refreshProcessors(); }).then(() => fetch('/api/project')).then(r => r.json()).then(p => { window.app.project.fiberPlan = p.fiberPlan; window.app._fpRender(); })"""
    page.evaluate(send, ['POST', f'/api/fiber-cables/{tac}/swap', {'from': [1], 'to': [2]}])
    assert links(page) == {i1: [tac, [2]], i2: [tac, [1]]} == {i: ends(page)[o] for o, i in ports[:2]}
    page.evaluate(send, ['PUT', f'/api/fiber-cables/{tac}/strands/2', {'bad': True}])
    assert links(page)[i1][1] != [2] and ends(page)[o1] == links(page)[i1]
    box, key = i2.split(':')
    page.evaluate(send, ['PUT', f'/api/processors/{ids["boxes"][0]["proc"]}/cvts/{box}/fiber-links/{key}', {'cable': tac, 'strands': [9]}])
    assert links(page)[i2] == [tac, [9]] == ends(page)[o2] and red(page) == NONE
    # one that was off its box's strand stays where it was put
    page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", tac)
    put_out(page, o2, tac, [12])
    page.evaluate(send, ['POST', f'/api/fiber-cables/{tac}/swap', {'from': [9], 'to': [8]}])
    assert links(page)[i2] == [tac, [8]] and ends(page)[o2] == [tac, [12]] and red(page)['links'] == [i2]


def test_paper_is_as_it_was(page):
    """The red is for the screen: the run sheet's drawing has none of it."""
    ids, ports = patched(page)
    draw = """() => window.app._fpPrinting(null, () => { const a = window.app, m = a._fpModel(), L = a._fpLayout(m); return JSON.stringify([L.width, L.height, [...L.dots.keys()]]); })"""
    was = page.evaluate(draw)
    page.evaluate("(c) => { window.app._fp.expanded.add(`cab:${c}`); window.app._fpRender(); }", ids['cables'][0])
    put_out(page, ports[1][0], ids['cables'][0], [6])
    assert red(page)['links'] and page.evaluate(draw) == was

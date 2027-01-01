"""Patching on the Fiber Plan tab by hand, with the mouse. The show is
test_fiber_plan_tab's: SX A's output through HOME, the barrel at HL Truss
and RUN A to its XD; SX B with nothing on it; RUN B on nothing.

What this file pins:

* Nothing on the plan moves when a fiber is patched or unpatched: not the
  fibers, not the location, not the boxes, placed by hand or not. A unit
  that is new lands clear of the others.
* A drag through a chain is kept when it is let go just off the port the
  line had snapped to, and one let go on the last fiber or location of the
  chain patches as far as that.
* "Just this jump" cuts the leg that was clicked, whichever it is, and
  "Delete ... (this jump)" names that leg's fiber. The rest of the run
  stays as it is, outputs too.
* One strand of a barrel can be taken off its wire by itself.
* A drag from an open barrel through a fiber to a box goes on that fiber.
* A strand let go on a barrel that is there swaps the strand on it: no
  barrel more.
* A strand only a barrel is on has its own dot with the spares hidden.
* Every wire meets its own color at both its ends, the port's dot too, on a
  duplex port and a BiDi one.
* Add fiber starts on the fiber the output, or the box's other link, is on.
* Everything keeps clear of everything else: a unit opened by its arrow
  pushes its neighbors aside and they come back when it is shut, which is
  no edit of the show; one let go on another settles clear of it, and moves
  nothing else.
* A dragged unit snaps to the ones near it; Alt places it freely.

Every patch is one undo step, and Undo puts the show back as it was.

Run:
    <venv python> scripts/run_tests.py --files tests/test_fiber_plan_hand_patching.py
"""
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from conftest import open_app, replaces_show, settled  # noqa: E402
from test_fiber_plan_tab import _links, _open, _plan, _quiet, _redo, _steps, _undo  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    # wide: the whole plan at about its own size, the dots apart
    context = pw_browser.new_context(viewport={'width': 2700, 'height': 1300})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    pg = context.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg
    context.close()


@pytest.fixture
def show(page, e2e_server):
    """The show on the tab, fitted; its ids. No page error may be left."""
    ids = _open(page, e2e_server)
    page.evaluate("() => { window.app._fp.expanded.clear(); window.app._fpRender(); window.app._fpFit(); }")
    for name, p in zip('ab', ids['procs']):
        ids[f'out_{name}'] = f"{p['id']}:{p['card']}:0"
        ids[f'in_{name}'] = f"{p['box']}:p1"
    yield ids
    page.evaluate("() => window.app._fpCloseModal()")
    assert page.errors == []


# ---- the mouse -------------------------------------------------------------

def _center(page, sel):
    """Found and measured in one go: the tab draws the whole plan again when
    its show has changed (app-fiber-plan.js _fpTick, up to 600 ms after a
    press on Duplex or BiDi), and a dot found before that is gone after it."""
    at = page.wait_for_function("""(sel) => { const e = document.querySelector(sel);
        if (!e || !e.getClientRects().length) return null;
        const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }""", arg=sel)
    return tuple(at.json_value())


def _dot(page, dot):
    return _center(page, f'[data-fp-dot="{dot}"]')


def _cab(page, cable):
    return _center(page, f'.fp-bubble[data-fp-id="{cable}"]')


def _loc(page, beach):
    return _center(page, f'[data-fp-mid="{beach}"]')


def _drag(page, *points):
    page.mouse.move(*points[0])
    page.mouse.down()
    for x, y in points[1:]:
        page.mouse.move(x, y, steps=10)
    page.mouse.up()


def _patched(page, before):
    """The gesture's requests answered and its one step taken."""
    settled(page, lambda: _steps(page), lambda n: n > before, 8000)
    _quiet(page)
    page.wait_for_timeout(150)
    assert _steps(page) == before + 1, 'one undo step'


def _on_wire(page, leg, cable, strand):
    """A point on one leg's wire with nothing over it."""
    at = page.evaluate("""([leg, cable, strand]) => {
        for (const p of document.querySelectorAll(`#fp-stage path.fp-wire[data-fp-leg="${leg}"][data-fp-cab="${cable}"][data-fp-s="${strand}"]`)) {
            const m = p.getScreenCTM(), len = p.getTotalLength();
            // the middle first: the dots at its two ends take a click too
            for (let n = 0; n < 50; n++) {
                const i = 30 + (n % 2 ? 1 : -1) * Math.ceil(n / 2);
                const q = p.getPointAtLength(len * i / 60).matrixTransform(m);
                const el = document.elementFromPoint(q.x, q.y);
                const w = el && el.closest('[data-fp-leg]');
                if (w && ['leg', 'cab', 's'].every(k => w.getAttribute(`data-fp-${k}`) === p.getAttribute(`data-fp-${k}`))) return [q.x, q.y];
            }
        }
        return null;
    }""", [leg, cable, strand])
    assert at, f'the {leg} leg of {cable} strand {strand} can be clicked'
    return at


def _menu(page, x, y, pick=None):
    """Right-click there: the menu's items; click the one PICK begins."""
    page.mouse.click(x, y, button='right')
    page.wait_for_selector('#fp-ctx')
    items = page.locator('#fp-ctx button').all_inner_texts()
    if pick:
        page.locator('#fp-ctx button', has_text=pick).first.click()
    return items


# ---- what the show and the drawing hold ------------------------------------

def _at(page):
    """Where every unit is drawn, stage px: {unitKey: [x, y]}, once the
    drawing has caught up with the show (the tab looks for an undo, or a
    change from another page, on a timer)."""
    page.wait_for_function("() => window.app._fp.drag || window.app._fp.sig === window.app._fpSignature()")
    return page.evaluate("""() => Object.fromEntries(window.app._fpUnits()
        .filter(u => u.kind !== 'zone' || u.id).map(u => [u.key, [Math.round(u.rect.x), Math.round(u.rect.y)]]))""")


def _moved(before, after, but=()):
    """The units on both that are not where they were (a pixel of rounding
    aside)."""
    return {k: (before[k], after[k]) for k in before
            if k in after and k not in but and max(abs(a - b) for a, b in zip(before[k], after[k])) > 1}


def _covers(page):
    """Pairs of units drawn over each other, the words over and under them
    and the spare tags with them."""
    return page.evaluate("""() => {
        const a = window.app, L = a._fp.layout, out = [];
        const r = [...a._fpFieldRects(L).values()].filter(u => u.kind !== 'zone');
        for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
            const p = r[i], q = r[j];
            if (p.x < q.x + q.w - 1 && q.x < p.x + p.w - 1 && p.y < q.y + q.h - 1 && q.y < p.y + p.h - 1) out.push([p.key, q.key]);
        }
        return out;
    }""")


def _outputs(page):
    """What each output is drawn on: {out: [cable, strands]}."""
    return page.evaluate("""() => {
        const out = {};
        for (const p of document.querySelectorAll('#fp-stage path.fp-wire[data-fp-leg="out"]:not(.fp-tracer)')) {
            const o = p.getAttribute('data-fp-out');
            (out[o] = out[o] || [p.getAttribute('data-fp-cab'), []])[1].push(Number(p.getAttribute('data-fp-s')));
        }
        return out;
    }""")


def _legs(page):
    page.wait_for_function("() => window.app._fp.sig === window.app._fpSignature()")
    return page.evaluate("""() => [...new Set([...document.querySelectorAll('#fp-stage path.fp-wire[data-fp-leg]')]
        .map(p => ['leg', 'cab', 's'].map(k => p.getAttribute(`data-fp-${k}`)).join(' ')))].sort()""")


COLORS_JS = """() => {
    const css = (el, k) => getComputedStyle(el)[k], bad = [];
    const at = (el, r) => ({x: parseFloat(el.style.left) + r, y: parseFloat(el.style.top) + r, el});
    const near = (list, q) => list.map(d => ({d, r: Math.hypot(d.x - q.x, d.y - q.y)})).sort((a, b) => a.r - b.r)[0];
    const dots = (id) => [...document.querySelectorAll(`#fp-stage [data-fp-dot="${id}"]`)].map(el => at(el, el.classList.contains('fp-cdot') ? 4 : 6));
    const names = (side) => [...document.querySelectorAll(`#fp-stage .fp-xs-${side}`)].map(el => ({
        x: parseFloat(el.style.left) + (side === 'l' ? 92 : -6), y: parseFloat(el.style.top) + 7, el: el.querySelector('i')}));
    for (const p of document.querySelectorAll('#fp-stage path.fp-wire[data-fp-leg]:not(.fp-tracer)')) {
        const [leg, cab, s, out, link] = ['fp-leg', 'fp-cab', 'fp-s', 'fp-out', 'fp-link'].map(k => p.getAttribute('data-' + k));
        const q0 = p.getPointAtLength(0), q1 = p.getPointAtLength(p.getTotalLength());
        const strand = (side) => dots(`cab:${cab}:${side}:${Number(s) - 1}`);
        const ends = leg === 'out' ? [[dots(out), q0, 9], [strand('l'), q1, 1]]
            : leg === 'up' ? [[strand('r'), q0, 1], [names('l'), q1, 1]]
            : leg === 'down' ? [[names('r'), q0, 1], [strand('l'), q1, 1]]
            : [[strand('r'), q0, 1], [dots(link), q1, 9]];
        ends.forEach(([list, q, reach], i) => {
            // (a pair crosses into its box in two pieces, met in the middle)
            const n = near(list, q);
            if (leg === 'box' && (!n || n.r > reach)) { if (i || n) return; }
            if (!n || n.r > reach) { bad.push(`${leg} ${cab} ${s}: no dot at its ${i ? 'far' : 'near'} end`); return; }
            const wire = css(p, 'stroke'), dot = css(n.d.el, 'backgroundColor');
            if (wire !== dot) bad.push(`${leg} ${cab} ${s}: ${wire} meets ${dot} at its ${i ? 'far' : 'near'} end`);
        });
    }
    return bad;
}"""


def _colors(page):
    """Every wire that does not meet its own color at both its ends: the
    port's dot, the strand's dot on the fiber, the strand's at the barrel."""
    page.wait_for_function("() => window.app._fp.sig === window.app._fpSignature()")
    return page.evaluate(COLORS_JS)


def _bars(page):
    return [{k: v for k, v in b.items() if k in ('from', 'to', 'fromStrands', 'toStart')} for b in _plan(page).get('barrels', [])]


def _place(page, moves):
    """Units put somewhere by hand (one step, as a drag of them is)."""
    before = _steps(page)
    page.evaluate("""async (moves) => { const a = window.app, pos = a._fpPositions();
        for (const [k, v] of Object.entries(moves)) pos[k] = v;
        await a._fpSavePositions(pos); a._fpRender(); }""", {k: {'dx': dx, 'dy': dy} for k, (dx, dy) in moves.items()})
    settled(page, lambda: _steps(page), lambda n: n > before, 5000)
    _quiet(page)


# ---- nothing moves when it is patched --------------------------------------

@pytest.mark.parametrize('placed', [False, True], ids=['as-it-came', 'placed-by-hand'])
def test_a_patch_moves_nothing_that_is_there(page, show, placed):
    ids = show
    if placed:
        _place(page, {f"cab:{ids['runB']}": (380, 260), f"cab:{ids['home']}": (-20, 220), f"zone:{ids['truss']}": (30, 180)})
    plan0, links0, at0 = _plan(page), _links(page), _at(page)
    before = _steps(page)
    _drag(page, _dot(page, ids['out_b']), _cab(page, ids['home']), _loc(page, ids['truss']), _cab(page, ids['runB']), _dot(page, ids['in_b']))
    _patched(page, before)
    assert _links(page)[ids['procs'][1]['box']]['p1'] == {'cable': ids['runB'], 'strands': [1, 2]}
    assert _moved(at0, _at(page)) == {}
    assert _covers(page) == []
    # ...nor when it comes off
    x, y = _on_wire(page, 'box', ids['runB'], 1)
    _menu(page, x, y, 'Unpatch entire run')
    _patched(page, before + 1)
    assert _moved(at0, _at(page)) == {}
    _undo(page)
    _undo(page)
    assert (_plan(page), _links(page)) == (plan0, links0)
    assert _moved(at0, _at(page)) == {}
    _redo(page)
    _quiet(page)
    assert _links(page)[ids['procs'][1]['box']]['p1']['cable'] == ids['runB']
    assert _moved(at0, _at(page)) == {}


def test_an_output_on_a_loose_fiber_leaves_it_where_it_is(page, show):
    ids = show
    _place(page, {f"cab:{ids['runB']}": (300, 400)})
    at0, before = _at(page), _steps(page)
    _drag(page, _dot(page, ids['out_b']), _cab(page, ids['runB']))
    _patched(page, before)
    assert _outputs(page)[ids['out_b']] == [ids['runB'], [1, 2]]
    assert _moved(at0, _at(page)) == {}


def test_the_add_fiber_window_moves_nothing_and_its_new_fiber_lands_clear(page, show):
    ids = show
    at0, before = _at(page), _steps(page)
    page.evaluate("([o, i]) => window.app._fpOpenAddFiber(o, i)", [ids['out_b'], ids['in_b']])
    page.click('#fp-modal-host [data-fp-q="cable"][data-v="new"]')
    page.click('#fp-modal-host [data-fp-m="ok"]')
    _patched(page, before)
    cable = _links(page)[ids['procs'][1]['box']]['p1']['cable']
    assert cable not in (ids['home'], ids['runA'], ids['runB'])
    assert f'cab:{cable}' in _at(page)
    assert _moved(at0, _at(page)) == {}
    assert _covers(page) == []


# ---- a chain is kept --------------------------------------------------------

def test_a_chain_let_go_just_off_the_port_is_kept(page, show):
    ids = show
    before = _steps(page)
    bx, by = _dot(page, ids['in_b'])
    points = [_dot(page, ids['out_b']), _cab(page, ids['home']), _loc(page, ids['truss']), _cab(page, ids['runB'])]
    # close enough that the line snaps to the port, and short of it
    page.mouse.move(*points[0])
    page.mouse.down()
    for x, y in points[1:]:
        page.mouse.move(x, y, steps=10)
    page.mouse.move(bx - 30, by + 6, steps=10)
    assert page.evaluate("() => !!window.app._fp.drag.snap"), 'the line has snapped to the port'
    page.mouse.up()
    _patched(page, before)
    assert page.locator('#fp-modal-host .fp-modal').count() == 0, 'no Add fiber window'
    assert _links(page)[ids['procs'][1]['box']]['p1'] == {'cable': ids['runB'], 'strands': [1, 2]}
    assert _bars(page) == [{'from': ids['home'], 'to': ids['runA'], 'fromStrands': [1, 2]},
                           {'from': ids['home'], 'to': ids['runB'], 'fromStrands': [3, 4]}]
    assert _outputs(page)[ids['out_b']] == [ids['home'], [3, 4]]


def test_a_chain_let_go_on_its_last_fiber_goes_as_far_as_that(page, show):
    ids = show
    before = _steps(page)
    _drag(page, _dot(page, ids['out_b']), _cab(page, ids['home']), _loc(page, ids['truss']), _cab(page, ids['runB']))
    _patched(page, before)
    assert _outputs(page)[ids['out_b']] == [ids['home'], [3, 4]]
    assert {'from': ids['home'], 'to': ids['runB'], 'fromStrands': [3, 4]} in _bars(page)
    # (and the box SX B's output feeds alone is on it: test_fiber_plan_own_box.py)
    assert _links(page)[ids['procs'][1]['box']] == {'p1': {'cable': ids['runB'], 'strands': [1, 2]}}


# ---- the leg that was clicked ----------------------------------------------

LEGS = [('out', 'home', 'HOME'), ('up', 'home', 'HOME'), ('down', 'runA', 'RUN A'), ('box', 'runA', 'RUN A')]


@pytest.mark.parametrize('leg,cable,name', LEGS, ids=[x[0] for x in LEGS])
def test_just_this_jump_cuts_the_leg_that_was_clicked(page, show, leg, cable, name):
    ids = show
    plan0, links0, legs0, at0 = _plan(page), _links(page), _legs(page), _at(page)
    assert len(legs0) == 8, 'four legs, two strands each'
    before = _steps(page)
    items = _menu(page, *_on_wire(page, leg, ids[cable], 1), 'Just this jump')
    assert f'Delete {name} (this jump)' in items
    _patched(page, before)
    left = _legs(page)
    gone = set(legs0) - set(left)
    # a fiber taken out of its barrel leaves nothing at the location: what
    # ran on from there still does, from the open end of the next fiber
    want = {f'{leg} {ids[cable]} {s}' for s in (1, 2)}
    if leg == 'up':
        want |= {f"down {ids['runA']} {s}" for s in (1, 2)}
    assert gone == want, f'only the {leg} leg'
    assert set(left) <= set(legs0), 'and nothing patched in its place'
    assert _moved(at0, _at(page)) == {}
    _undo(page)
    assert (_plan(page), _links(page), _legs(page)) == (plan0, links0, legs0)


def test_delete_this_jump_deletes_the_leg_s_fiber(page, show):
    ids = show
    before = _steps(page)
    _menu(page, *_on_wire(page, 'up', ids['home'], 1), 'Delete HOME (this jump)')
    _patched(page, before)
    names = page.evaluate("() => window.app.getFiberCables().map(c => c.name)")
    assert names == ['RUN A', 'RUN B']
    # the box keeps RUN A; the output, whose fiber is gone, is on nothing
    assert _links(page)[ids['procs'][0]['box']]['p1'] == {'cable': ids['runA'], 'strands': [1, 2]}
    assert _outputs(page) == {}


def test_an_output_cut_off_its_run_goes_back_on(page, show):
    ids = show
    legs0, before = _legs(page), _steps(page)
    _menu(page, *_on_wire(page, 'out', ids['home'], 1), 'Just this jump')
    _patched(page, before)
    assert _outputs(page) == {}
    page.evaluate("(k) => { window.app._fp.expanded.add(k); window.app._fpRender(); }", f"cab:{ids['home']}")
    _drag(page, _dot(page, ids['out_a']), _dot(page, f"cab:{ids['home']}:l:0"))
    _patched(page, before + 1)
    assert _legs(page) == legs0
    assert all(not e['out'].startswith('open:') for e in _plan(page)['ends'])


def test_one_strand_comes_off_its_wire_alone(page, show):
    ids = show
    # two strands of HOME left at the barrel, nothing on them past it
    page.evaluate("""async (ids) => { const a = window.app;
        await a._fpSaveBarrels(a.fiberPlanBarrels(), 'Add Barrel', [{id: 'bar9', from: ids.home, to: null, beachId: ids.truss, fromStrands: [5, 6]}]); }""", ids)
    _quiet(page)
    before = _steps(page)
    items = _menu(page, *_on_wire(page, 'up', ids['home'], 6), 'Just this jump')
    assert not any('Unpatch fiber' in t for t in items), 'the strand, not the whole fiber'
    _patched(page, before)
    bars = _bars(page)
    assert {'from': ids['home'], 'fromStrands': [5]} in [{k: v for k, v in b.items() if v is not None} for b in bars]
    assert not any(6 in b['fromStrands'] for b in bars)
    assert {'from': ids['home'], 'to': ids['runA'], 'fromStrands': [1, 2]} in bars


# ---- barrels ----------------------------------------------------------------

def _open_barrel(page, ids, strands):
    page.evaluate("""async ([ids, strands]) => { const a = window.app;
        await a._fpSaveBarrels(a.fiberPlanBarrels(), 'Add Barrel', [{id: 'bar9', from: ids.home, to: null, beachId: ids.truss, fromStrands: strands}]); }""", [ids, strands])
    _quiet(page)


def test_a_drag_from_a_barrel_through_a_fiber_goes_on_that_fiber(page, show):
    ids = show
    _place(page, {f"cab:{ids['runB']}": (520, 120)})
    _open_barrel(page, ids, [3, 4])
    cables = page.evaluate("() => window.app.getFiberCables().length")
    at0, before = _at(page), _steps(page)
    _drag(page, _dot(page, 'barr:bar9:0'), _cab(page, ids['runB']), _dot(page, ids['in_b']))
    _patched(page, before)
    assert page.locator('#fp-modal-host .fp-modal').count() == 0, 'no window asks for a new fiber'
    assert page.evaluate("() => window.app.getFiberCables().length") == cables
    assert {'from': ids['home'], 'to': ids['runB'], 'fromStrands': [3, 4]} in _bars(page)
    assert _links(page)[ids['procs'][1]['box']]['p1'] == {'cable': ids['runB'], 'strands': [1, 2]}
    assert _moved(at0, _at(page)) == {}


@pytest.mark.parametrize('closed', [False, True], ids=['open-barrel', 'closed-barrel'])
def test_a_strand_let_go_on_a_barrel_swaps_the_strand(page, show, closed):
    ids = show
    if not closed:
        _open_barrel(page, ids, [5])
    page.evaluate("(k) => { window.app._fp.expanded.add(k); window.app._fpRender(); }", f"cab:{ids['home']}")
    n, before = len(_plan(page)['barrels']), _steps(page)
    if closed:
        # strand 1 has SX A's pair on it: strand 8 brings 7, and they take
        # the place of 1 and 2 (owner, 2026-12-31: a pair stays a pair)
        target = page.evaluate("""() => { const b = document.querySelector('[data-fp-kind="barrel"][data-fp-id="bar1"]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 4]; }""")
    else:
        target = _center(page, '[data-fp-kind="barrel"][data-fp-id="bar9"]')
    _drag(page, _dot(page, f"cab:{ids['home']}:r:7"), tuple(target))
    _patched(page, before)
    bars = {b['id']: b for b in _plan(page)['barrels']}
    assert len(bars) == n, 'the same barrel, not one more'
    if closed:
        assert bars['bar1']['fromStrands'] == [7, 8] and bars['bar1']['to'] == ids['runA']
    else:
        assert bars['bar9']['fromStrands'] == [8]


def test_a_strand_only_a_barrel_is_on_has_its_own_dot(page, show):
    ids = show
    _open_barrel(page, ids, [7])
    held = page.evaluate("""(id) => {
        const a = window.app, c = a._fp.layout.cables.find(x => x.cable.id === id);
        return {shown: c.shown.map(Number), y: [1, 2, 7].map(s => a._fpSlotY(c, s))};
    }""", ids['home'])
    assert held['shown'] == [1, 2, 7]
    assert '9 spare' in page.locator(f'[data-fp-more="cab:{ids["home"]}"]').inner_text()
    assert len({round(y) for y in held['y']}) == 3, 'no two strands on one dot'


def test_the_strands_a_barrel_lands_on_have_their_own_dots(page, show):
    """HOME's strands 3 and 4 on to RUN B 3 and 4, nothing past it: both
    fibers show those strands as in use, the wires on their own dots."""
    ids = show
    page.evaluate("""async (ids) => { const a = window.app;
        await a._fpSaveBarrels([...a.fiberPlanBarrels(), {id: 'bar9', from: ids.home, to: ids.runB, beachId: ids.truss, fromStrands: [3, 4], toStart: 3}], 'Add Barrel'); }""", ids)
    _quiet(page)
    for name, strands in (('home', [1, 2, 3, 4]), ('runB', [3, 4])):
        shown = page.evaluate("""(id) => { const a = window.app; a._fp.expanded.delete(`cab:${id}`); a._fpRender();
            return a._fp.layout.cables.find(x => x.cable.id === id).shown.map(Number); }""", ids[name])
        assert shown == strands, name
    assert page.evaluate("(id) => [...document.querySelectorAll(`#fp-stage [data-fp-dot^='cab:${id}:l:'].fp-cdot-on`)].map(d => d.dataset.fpDot.split(':')[3])", ids['runB']) == ['2', '3']
    assert _colors(page) == []


# ---- the colors -------------------------------------------------------------

# An H9 with one CVT4K-S on it, the H9 at Video World, its first two links
# through HL Truss: OPT 1 on HOME 11 and OPT 2 on HOME 12, onto RUN A 1 and
# 2 - one strand a link, BiDi.
BIDI_JS = replaces_show("""async () => {
    const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(async r => {
            const out = await r.json();
            if (!r.ok) throw new Error(`${method} ${url}: ${out.error || r.status}`);
            return out;
        });
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = []; proj.beaches = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'fiberSignals', 'fiberPlan', 'pullSheetEdits', 'binder']) delete proj[k];
    await j('PUT', '/api/project', proj);
    const vw = (await j('POST', '/api/beaches', {name: 'Video World'})).beach.id;
    const truss = (await j('POST', '/api/beaches', {name: 'HL Truss'})).beach.id;
    const last = (list) => list[list.length - 1];
    const pid = last((await j('POST', '/api/processors', {deviceId: 'novastar-h9', name: 'H9'})).processors).id;
    await j('PUT', `/api/processors/${pid}`, {beachId: vw});
    const card = last((await j('PUT', `/api/processors/${pid}/slots/0`, {deviceId: 'novastar-card-h-16xrj45-2xfiber'})).processors).slots[0].card.id;
    const box = last((await j('POST', `/api/processors/${pid}/cards/${card}/cvts`, {deviceId: 'novastar-cvt4k-s', pair: false})).processors).slots[0].card.cvts[0].id;
    await j('PUT', `/api/processors/${pid}/cvts/${box}/fiber`, {bidi: true});
    const cable = async (name, strands) => last((await j('POST', '/api/fiber-cables', {kind: 'tac', strands, connector: 'LC duplex', name})).fiberCables).id;
    const home = await cable('HOME', 12), runA = await cable('RUN A', 4), runB = await cable('RUN B', 4);
    for (const [key, s] of [['p1', 1], ['p2', 2]]) await j('PUT', `/api/processors/${pid}/cvts/${box}/fiber-links/${key}`, {cable: runA, strands: [s]});
    await j('PUT', '/api/project/fiber-plan', {barrels: [{id: 'bar1', from: home, to: runA, beachId: truss, fromStrands: [11, 12]}]});
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('fiber_plan_colors');
    await app.refreshProcessors();
    await app.refreshPortAssignment();
    app.renderLayers();
    app.resetHistory && app.resetHistory('Fiber Plan colors');
    return {vw, truss, home, runA, runB, box};
}""")


def test_every_wire_meets_its_own_color_at_both_ends(page, show):
    ids = show
    assert _colors(page) == []
    before = _steps(page)
    _drag(page, _dot(page, ids['out_b']), _cab(page, ids['home']), _loc(page, ids['truss']), _cab(page, ids['runB']), _dot(page, ids['in_b']))
    _patched(page, before)
    assert _colors(page) == []
    for n, (leg, cable) in enumerate([('up', 'home'), ('box', 'runB'), ('out', 'home')]):
        _menu(page, *_on_wire(page, leg, ids[cable], 1), 'Just this jump')
        _patched(page, before + 1 + n)
        assert _colors(page) == [], leg


@pytest.fixture
def bidi(page, e2e_server):
    """The BiDi show on the tab, fitted; its ids, `outs` the two OPTs."""
    open_app(page)
    page.errors.clear()
    ids = page.evaluate(BIDI_JS)
    page.click('[data-mode="fiber-plan"]')
    page.wait_for_function("(b) => { const a = window.app; return a._fp && a._fp.active && a._fp.model && a._fp.model.byBox.has(b) && document.querySelector('#fp-stage .fp-proc'); }", arg=ids['box'])
    page.evaluate("() => { window.app._fp.expanded.clear(); window.app._fpRender(); window.app._fpFit(); }")
    ids['outs'] = sorted(_outputs(page))
    yield ids
    assert page.errors == []


def test_a_bidi_port_has_the_color_of_the_wire_on_it(page, bidi):
    """OPT 2's dot has the color of the strand it is on itself, not of the
    one its box is on two fibers further."""
    ids = bidi
    outs = _outputs(page)
    assert sorted(outs.values()) == [[ids['home'], [11]], [ids['home'], [12]]]
    assert _colors(page) == []
    # strand 5 swapped in at the barrel for 11
    page.evaluate("(k) => { window.app._fp.expanded.add(k); window.app._fpRender(); }", f"cab:{ids['home']}")
    before = _steps(page)
    x, y, h = page.evaluate("""() => { const b = document.querySelector('[data-fp-kind="barrel"][data-fp-id="bar1"]').getBoundingClientRect(); return [b.x + b.width / 2, b.y, b.height]; }""")
    _drag(page, _dot(page, f"cab:{ids['home']}:r:4"), (x, y + h / 4))
    _patched(page, before)
    assert _bars(page) == [{'from': ids['home'], 'to': ids['runA'], 'fromStrands': [5, 12]}]
    assert sorted(_outputs(page).values()) == [[ids['home'], [5]], [ids['home'], [12]]]
    assert _colors(page) == []


def test_a_bidi_port_takes_one_strand_with_the_spares_folded_too(page, bidi):
    ids = bidi
    opt2, before = ids['outs'][1], _steps(page)
    _menu(page, *_on_wire(page, 'box', ids['runA'], 2), 'Unpatch entire run')
    _patched(page, before)
    # let go on HOME's box: its first free strand, which is not drawn
    _drag(page, _dot(page, opt2), _cab(page, ids['home']))
    _patched(page, before + 1)
    assert _outputs(page)[opt2] == [ids['home'], [1]]
    assert _colors(page) == []


# ---- what a drag passes over ------------------------------------------------

def _runs(page):
    """What each run patched by a drag from here on logged, once it is in:
    a function that reads them. (The page logs with sendBeacon.)"""
    page.evaluate("""() => { window.__runs = [];
        if (window.__beacon) return; window.__beacon = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = (u, b) => { try { b.text().then(t => { const j = JSON.parse(t); if (j.action === 'fiber_plan_drag_through') window.__runs.push(j.details); }); } catch (e) {} return window.__beacon(u, b); }; }""")
    return lambda: page.evaluate("() => window.__runs")


def test_the_log_says_what_a_drag_passed_over(page, show):
    ids, runs = show, _runs(page)
    before = _steps(page)
    _drag(page, _dot(page, ids['out_b']), _cab(page, ids['home']), _loc(page, ids['truss']), _cab(page, ids['runB']), _dot(page, ids['in_b']))
    _patched(page, before)
    (run,) = runs()
    for unit in (f"cable:{ids['home']} @", f"cable:{ids['runB']} @", f"{ids['in_b']} @"):
        assert any(w.startswith(unit) for w in run['saw']), run


def _message_over(page, *points):
    """The app's own messages, still up, piled over these points of the
    window: at the foot of a smaller one the pile is over the plan."""
    page.evaluate("""(pts) => {
        for (let i = 0; i < 6; i++) window.app._toast(`A message that is still up, and long enough to be a wide one, number ${i}`, false, 60000);
        const h = document.getElementById('app-toast-host'), r = h.getBoundingClientRect();
        const x = pts.reduce((n, p) => n + p[0], 0) / pts.length, y = pts.reduce((n, p) => n + p[1], 0) / pts.length;
        h.style.left = `${x}px`; h.style.bottom = `${window.innerHeight - y - r.height / 2}px`; }""", [list(p) for p in points])
    box = page.locator('#app-toast-host').bounding_box()
    for x, y in points:
        assert box['x'] < x < box['x'] + box['width'] and box['y'] < y < box['y'] + box['height'], (x, y, box)


@pytest.mark.parametrize('over', ['the output', 'the first fiber', 'the last fiber', 'the box'])
def test_a_message_on_screen_hides_nothing_from_a_drag(page, show, over):
    """The messages at the foot of the window lie over whatever is there: a
    drag starts, passes and ends under them as if they were not."""
    ids, runs = show, _runs(page)
    out, home, last, box = _dot(page, ids['out_b']), _cab(page, ids['home']), _cab(page, ids['runB']), _dot(page, ids['in_b'])
    _message_over(page, {'the output': out, 'the first fiber': home, 'the last fiber': last, 'the box': box}[over])
    before = _steps(page)
    _drag(page, out, home, _loc(page, ids['truss']), last, box)
    _patched(page, before)
    (run,) = runs()
    assert run['via'] == [f"cable:{ids['home']}", f"loc:{ids['truss']}", f"cable:{ids['runB']}"], run


def _across(page, cable):
    """Two points either side of a fiber's box, level with its middle."""
    b = page.locator(f'.fp-bubble[data-fp-id="{cable}"]').bounding_box()
    return (b['x'] - 12, b['y'] + b['height'] / 2), (b['x'] + b['width'] + 12, b['y'] + b['height'] / 2)


def test_a_fast_drag_picks_up_the_fibers_it_goes_over(page, show):
    """A quick hand, or a busy computer: the mouse is read before each
    fiber's box and after it, never on it."""
    ids, runs = show, _runs(page)
    before = _steps(page)
    page.mouse.move(*_dot(page, ids['out_b']))
    page.mouse.down()
    for at in (*_across(page, ids['home']), _loc(page, ids['truss']), *_across(page, ids['runB']), _dot(page, ids['in_b'])):
        page.mouse.move(*at)
    page.mouse.up()
    _patched(page, before)
    (run,) = runs()
    assert run['via'] == [f"cable:{ids['home']}", f"loc:{ids['truss']}", f"cable:{ids['runB']}"], run


def test_a_fast_drag_over_a_wire_does_not_pick_up_its_fiber(page, show):
    ids = show
    _drag(page, _dot(page, ids['out_a']), _cab(page, ids['home']), _loc(page, ids['truss']), _cab(page, ids['runB']), _dot(page, ids['in_a']))
    settled(page, lambda: page.locator(f'#fp-stage path.fp-wire[data-fp-cab="{ids["home"]}"]').count(), lambda n: n > 0, 8000)
    _quiet(page)
    x, y = _on_wire(page, 'out', ids['home'], 1)
    page.mouse.move(*_dot(page, ids['out_b']))
    page.mouse.down()
    page.mouse.move(x, y - 14)
    page.mouse.move(x, y + 14)
    page.mouse.move(x, y - 14)
    assert page.evaluate("() => window.app._fp.drag.via") == []
    page.keyboard.press('Escape')
    page.mouse.up()


# ---- an output alone on a fiber, its signal switched ------------------------

def _alone(page, ids, ends):
    """The box's two inputs off their fibers, its OPTs on HOME by
    themselves: `ends` the strands of each."""
    page.evaluate("""async ([box, ends, home]) => { const a = window.app;
        const j = (m, u, b) => fetch(u, {method: m, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b)});
        const pid = a.project.processors[0].id;
        await j('PUT', '/api/project/fiber-plan', {barrels: [], ends: ends.map(([out, strands]) => ({out, cable: home, strands}))});
        for (const k of ['p1', 'p2']) await fetch(`/api/processors/${pid}/cvts/${box}/fiber-links/${k}`, {method: 'PUT', headers: {'Content-Type': 'application/json', 'X-LRD-Keep-Fiber': '1'}, body: JSON.stringify({cable: null})});
        a.project = await fetch('/api/project').then(r => r.json());
        await a.refreshProcessors(); a.resetHistory('Fiber Plan test'); a._fpRender(); }""", [ids['box'], [[o, s] for o, s in zip(ids['outs'], ends)], ids['home']])
    _quiet(page)
    assert not _links(page).get(ids['box'])


def _ends(page):
    return {e['out']: e['strands'] for e in (_plan(page).get('ends') or [])}


def _switch(page, ids, key, to):
    """The OPT's own Duplex | BiDi in the processor's panel, clicked."""
    page.evaluate("() => { const a = window.app; a._fpState().selected = {kind: 'proc', id: a._fp.model.procs[0].key}; a._fpRender(); }")
    page.click(f'[data-fp-act="link-mode"][data-id="{ids["box"]}:{key}"][data-mode="{to}"]')
    _quiet(page)
    page.wait_for_timeout(200)


def _modes(page, ids):
    return page.evaluate("(b) => { const x = window.app.fiberBoxById(b); return ['p1', 'p2'].map(k => window.app._fpLinkBidi(x, k) ? 'bidi' : 'duplex'); }", ids['box'])


def _said(page):
    return page.evaluate("() => (document.getElementById('app-toast-host') || {textContent: ''}).textContent")


@pytest.mark.parametrize('strands, pair', [([3], [3, 4]), ([12], [11, 12])], ids=['the-next-one', 'the-one-before'])
def test_an_output_alone_switched_to_duplex_takes_two_strands(page, bidi, strands, pair):
    """As a fresh drag of it onto that strand as Duplex does. Back to BiDi
    frees the second one, and each is one undo step."""
    ids = bidi
    one, two = ids['outs']
    _alone(page, ids, [strands, [7]])
    at0, before = _at(page), _steps(page)
    _switch(page, ids, 'p1', 'duplex')
    assert _ends(page) == {one: pair, two: [7]} and _modes(page, ids) == ['duplex', 'bidi']
    assert _steps(page) == before + 1 and _moved(at0, _at(page)) == {}
    assert _colors(page) == []
    _undo(page)
    _quiet(page)
    assert _ends(page) == {one: strands, two: [7]} and _modes(page, ids) == ['bidi', 'bidi']
    _redo(page)
    _quiet(page)
    assert _ends(page) == {one: pair, two: [7]}
    _switch(page, ids, 'p1', 'bidi')
    assert _ends(page) == {one: pair[:1], two: [7]} and _modes(page, ids) == ['bidi', 'bidi']


def test_no_second_strand_free_keeps_the_output_as_it_was_and_says_why(page, bidi):
    ids = bidi
    one, two = ids['outs']
    _alone(page, ids, [[1], [2]])
    before = _steps(page)
    _switch(page, ids, 'p1', 'duplex')
    assert _ends(page) == {one: [1], two: [2]} and _modes(page, ids) == ['bidi', 'bidi']
    assert _steps(page) == before, 'nothing changed, so no undo step'
    assert 'stays BiDi: no strand beside 1 Blue on HOME is free for its output, and a Duplex link takes two.' in _said(page)
    # the whole box: the one with room switches, the other stays, said
    page.evaluate("() => { const a = window.app; a._fpState().selected = {kind: 'proc', id: a._fp.model.procs[0].key}; a._fpRender(); }")
    page.click('[data-fp-act="fiber-mode"][data-mode="duplex"]')
    _quiet(page)
    page.wait_for_timeout(200)
    assert _ends(page) == {one: [1], two: [2, 3]} and _modes(page, ids) == ['bidi', 'duplex']
    assert 'stays BiDi' in _said(page)
    assert _steps(page) == before + 1


def test_a_box_input_dragged_as_duplex_takes_its_output_along_to_a_pair(page, bidi):
    """The toolbar's Duplex is a switch too: both ends of that link are on
    a pair, together, and the box's other output stays where it was."""
    ids = bidi
    one, two = ids['outs']
    _alone(page, ids, [[3], [4]])
    page.evaluate("(b) => { window.app._fp.expanded.add(b); window.app._fpRender(); }", f"cab:{ids['runB']}")
    page.click('[data-fp-tool="mode-duplex"]')
    _quiet(page)
    before = _steps(page)
    _drag(page, _dot(page, f"{ids['box']}:p1"), _cab(page, ids['runB']))
    _patched(page, before)
    assert _links(page)[ids['box']]['p1'] == {'cable': ids['runB'], 'strands': [1, 2]}
    assert _outputs(page) == {one: [ids['runB'], [1, 2]], two: [ids['home'], [4]]}


def test_a_show_with_a_duplex_output_on_one_strand_opens_unchanged(page, bidi):
    ids = bidi
    one, two = ids['outs']
    _alone(page, ids, [[3], [7]])
    page.evaluate("""async (b) => { const a = window.app, p = JSON.parse(JSON.stringify(await fetch('/api/project').then(r => r.json())));
        delete p.processors[0].slots[0].card.cvts.find(x => x.id === b).bidi;
        await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(p)});
        a.project = await fetch('/api/project').then(r => r.json()); await a.refreshProcessors(); a._fpRender(); }""", ids['box'])
    _quiet(page)
    assert _modes(page, ids) == ['duplex', 'duplex'] and _ends(page) == {one: [3], two: [7]}


# ---- the fiber Add fiber starts on -----------------------------------------

def test_add_fiber_starts_on_the_fiber_the_output_is_on(page, show):
    ids = show
    before = _steps(page)
    _drag(page, _dot(page, ids['out_b']), _cab(page, ids['runB']))
    _patched(page, before)
    # (the box's second input, which no output feeds yet, is not in the way:
    # the drag is the output to its own box)
    page.evaluate("([o, i]) => window.app._fpOpenAddFiber(o, i)", [ids['out_b'], ids['in_b']])
    on = page.locator('#fp-modal-host [data-fp-q="cable"].on')
    assert on.count() == 1 and on.get_attribute('data-v') == ids['runB']


# ---- everything keeps clear of everything else -----------------------------

def test_opening_a_fiber_pushes_the_next_one_and_shutting_it_brings_it_back(page, show):
    ids = show
    home, run_b = f"cab:{ids['home']}", f"cab:{ids['runB']}"
    assert _covers(page) == []
    at0, plan0, before = _at(page), _plan(page), _steps(page)
    page.click(f'[data-fp-more="{home}"]')
    at1 = _at(page)
    assert at1[home] == at0[home], 'what is opened stays put'
    assert at1[run_b][1] > at0[run_b][1] + 30, 'the one under it is pushed down'
    assert set(_moved(at0, at1)) == {run_b}
    assert _covers(page) == []
    page.click(f'[data-fp-more="{home}"]')
    assert _at(page) == at0, 'shut again, it comes back'
    page.wait_for_timeout(200)
    assert _steps(page) == before and _plan(page) == plan0, 'opening one is no edit'


def test_an_opened_unit_put_low_keeps_its_place_and_gives_the_room_back(page, show):
    ids = show
    home = f"cab:{ids['home']}"
    _place(page, {home: (0, 300)})
    at0 = _at(page)
    page.click(f'[data-fp-more="{home}"]')
    assert _covers(page) == []
    assert _at(page)[home] == at0[home]
    page.click(f'[data-fp-more="{home}"]')
    assert _at(page) == at0


def test_a_patch_with_a_unit_opened_leaves_the_others_where_they_belong(page, show):
    ids = show
    home, run_b = f"cab:{ids['home']}", f"cab:{ids['runB']}"
    at0 = _at(page)
    page.click(f'[data-fp-more="{home}"]')
    at1, before = _at(page), _steps(page)
    assert at1[run_b] != at0[run_b]
    _drag(page, _dot(page, ids['out_b']), _dot(page, f"{home}:l:4"))
    _patched(page, before)
    assert _outputs(page)[ids['out_b']] == [ids['home'], [5, 6]]
    assert _moved(at1, _at(page)) == {}
    page.click(f'[data-fp-more="{home}"]')
    assert _covers(page) == []
    now = _at(page)
    assert _moved(at0, now) == {}, 'and what it had pushed is back where it was'


def test_one_let_go_on_another_settles_clear_and_moves_nothing_else(page, show):
    ids = show
    run_b = f"cab:{ids['runB']}"
    at0, before = _at(page), _steps(page)
    x, y = _cab(page, ids['runB'])
    tx, ty = _cab(page, ids['runA'])
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(tx + 10, ty + 12, steps=12)
    page.wait_for_timeout(100)
    assert _moved(at0, _at(page), but=(run_b,)) == {}, 'nothing gives way while it is dragged'
    page.mouse.up()
    _patched(page, before)
    assert _moved(at0, _at(page), but=(run_b,)) == {}
    assert _covers(page) == []
    assert abs(_at(page)[run_b][0] - at0[f"cab:{ids['runA']}"][0]) < 40, 'beside where it was let go'
    _undo(page)
    assert _at(page) == at0


# ---- units snap in line, and drops settle clear ----------------------------

def test_a_unit_latches_to_the_ones_near_it_and_alt_places_it_freely(page, show):
    ids = show
    a, b = f"cab:{ids['runA']}", f"cab:{ids['runB']}"
    at0 = _at(page)
    x, y = _cab(page, ids['runB'])
    zoom = page.evaluate("() => window.app._fp.zoom")
    dx = (at0[a][0] - at0[b][0] + 5) * zoom
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + 180, steps=10)
    page.wait_for_timeout(150)
    assert page.evaluate("() => document.querySelectorAll('#fp-stage .fp-guide').length") >= 1, 'a line shows what it met'
    page.mouse.up()
    _quiet(page)
    page.wait_for_timeout(300)
    assert _at(page)[b][0] == _at(page)[a][0], 'its edge latched to the near one'
    assert page.evaluate("() => document.querySelectorAll('#fp-stage .fp-guide').length") == 0
    _undo(page)
    page.keyboard.down('Alt')
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + 180, steps=10)
    page.mouse.up()
    page.keyboard.up('Alt')
    _quiet(page)
    page.wait_for_timeout(300)
    assert _at(page)[b][0] != _at(page)[a][0], 'Alt holds it free'


def test_a_fiber_let_go_on_the_loose_heading_settles_clear(page, show):
    ids = show
    at0 = _at(page)
    x, y = _cab(page, ids['runB'])
    first = min((k for k in at0 if k.startswith('cab:') and k != f"cab:{ids['runB']}"), key=lambda k: at0[k][1])
    tx, ty = at0[first]
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + (tx - at0[f"cab:{ids['runB']}"][0]) * 0, ty - 10, steps=12)
    page.mouse.up()
    _quiet(page)
    page.wait_for_timeout(300)
    assert _covers(page) == []


def test_a_strand_let_go_on_a_barrel_swaps_it_and_on_plus_barrel_adds_one(page, show):
    ids = show
    page.evaluate("(k) => { window.app._fp.expanded.add(k); window.app._fpRender(); }", f"cab:{ids['home']}")
    n, before = len(_plan(page)['barrels']), _steps(page)
    target = page.evaluate("""() => { const b = document.querySelector('[data-fp-kind="barrel"][data-fp-id="bar1"]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 4]; }""")
    _drag(page, _dot(page, f"cab:{ids['home']}:r:7"), tuple(target))
    _patched(page, before)
    bars = {b['id']: b for b in _plan(page)['barrels']}
    assert len(bars) == n and bars['bar1']['fromStrands'] == [7, 8], 'the same barrel, the pair swapped'
    before = _steps(page)
    plus = page.evaluate("""() => { const b = document.querySelector('[data-fp-barrel-add]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }""")
    # (strand 5: 7 went to the barrel with 8)
    _drag(page, _dot(page, f"cab:{ids['home']}:r:4"), tuple(plus))
    _patched(page, before)
    assert len(_plan(page)['barrels']) == n + 1, 'a new barrel at that location'


def test_a_middle_align_keeps_barrels_clear_of_each_other(page, show):
    ids = show
    before = _steps(page)
    _drag(page, _dot(page, ids['out_b']), _cab(page, ids['home']), _loc(page, ids['truss']), _cab(page, ids['runB']))
    _patched(page, before)
    page.evaluate("""() => { const a = window.app; a._fp.multi = new Set(a._fpUnits().filter(u => u.kind === 'barrel').map(u => u.key)); a._fpAlign('middle'); }""")
    _quiet(page)
    assert page.evaluate("() => window.app._fp.multi.size") >= 2
    assert _covers(page) == [], 'set apart along the line they were put on'


def test_strands_lock_level_when_a_fiber_is_moved_near(page, show):
    ids = show
    res = page.evaluate("""(id) => {
        const a = window.app, L = a._fp.layout, key = 'cab:' + id;
        const latch = a._fpLatchBase([key]);
        const mine = latch.strandYs[0], target = latch.strandTo.find(t => Math.abs(t.y - mine) > 60);
        const raw = target.y - mine - 4;                 // 4 px short of level with that strand
        const out = a._fpLatch({ latch, what: 'cable' }, 0, raw, true);
        const free = a._fpLatch({ latch, what: 'cable' }, 0, raw, false);
        return { want: target.y - mine, got: out.dy, free: free.dy, raw };
    }""", ids['runB'])
    assert abs(res['got'] - res['want']) < 0.01, res
    assert res['free'] == res['raw'], 'Alt leaves it where it is'


def test_undoing_a_patch_leaves_no_glow_on_the_dotted_line_it_left(page, show):
    """A wire selected and its patch then undone: no glow stays on the dotted
    line a bare link leaves, where it read as a wire left behind."""
    ids = show
    before = _steps(page)
    _drag(page, _dot(page, ids['out_b']), _cab(page, ids['runB']), _dot(page, ids['in_b']))
    _patched(page, before)
    assert _links(page)[ids['procs'][1]['box']]['p1']['cable'] == ids['runB']
    x, y = _on_wire(page, 'box', ids['runB'], 1)
    page.mouse.click(x, y)
    page.wait_for_function("() => { const s = window.app._fp.selected; return !!s && s.kind === 'link'; }")
    assert page.locator('#fp-stage .fp-wire-sel').count() > 0
    _undo(page)
    settled(page, lambda: page.evaluate("() => document.querySelectorAll('#fp-stage .fp-wire-sel').length"), lambda n: n == 0, 4000)
    assert page.evaluate("() => window.app._fp.selected") is None
    assert page.locator('#fp-stage .fp-wire-sel').count() == 0, 'no glow on what is left'
    # redo puts the fiber back, and what was clicked is not selected again
    _redo(page)
    settled(page, lambda: _links(page).get(ids['procs'][1]['box'], {}).get('p1'), lambda v: bool(v), 4000)
    assert page.locator('#fp-stage .fp-wire-sel').count() == 0

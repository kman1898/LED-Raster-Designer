"""Plugging into a standard US distro asks first (owner, 2026-12-17).

"When connecting to a distro set to 80%, if the cabling has to change, we
need to throw up something that says this, and then you click allow or
change to 100%." A screen on no distro packs to its full Amperage; on a US
distro without "100% rated breakers" it packs to 80%. A plug gesture that
would lay a screen's (or its wall's) circuits out again that way stops
before it writes anything and asks, once for the gesture:

    SL has standard breakers
    SL fills each 20 A circuit to 16 A (80%). Wall's circuits have to be
    laid out again: 3 circuits become 5, and the cabling changes.
    [Cancel] [Set SL to 100% rated] [Allow]

Allow plugs in and lays the circuits out again; Set SL to 100% rated
checks the distro's "100% rated breakers" (its locked screen refusal
included) and plugs in at 20 A; Cancel, Esc and a click outside change
nothing. Allow and Set to 100% rated are one undo step each. No question
when nothing is laid out again, and none for a locked screen (its plug is
refused as always).

The wall: nine 5-cabinet columns of 250 W (1,250 W a column) on 208 V x
20 A, sharing through 3fers. At 20 A three columns (3,750 W) share a
circuit: 3 circuits. At 16 A (3,328 W) only two: 5 circuits.

Run locally:
    PYTHONIOENCODING=utf-8 "/c/Users/Blue Iris/.venvs/led-raster/Scripts/python.exe" scripts/run_tests.py --files tests/test_plug_80_dialog.py
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_nfer_custom_rulings import (  # noqa: E402,F401 - fixtures
    _guard, page, landed, make, circuits, pt,
)
from test_no_distro_full_amperage import (  # noqa: E402
    _distro, sharing, set_distros, runs, LOG_JS, logs,
)

WALL = dict(sharing(3), panelWatts=250)
MSG = ("SL fills each 20 A circuit to 16 A (80%). Wall's circuits have to be laid out "
       'again: 3 circuits become 5, and the cabling changes.')


def plug(page, layer_id, distro_id='d1'):
    """The plug the screen's right-click "Add Socapex from" picks: the
    dock's plug drop of the distro's Socapex chip onto the screen."""
    page.evaluate("""([id, d]) => window.app._dockDropPlug(
        { type: 'plug', distroId: d, output: 'soca208', title: 'Multi 208' },
        { kind: 'screen', layerId: id })""", [layer_id, distro_id])
    page.wait_for_timeout(50)


def drop_distro(page, layer_id, distro_id='d1'):
    """The whole distro dropped on the screen (its card's handle)."""
    page.evaluate("""([id, d]) => window.app._dockDropDistro(
        { type: 'distro', distroId: d }, { kind: 'screen', layerId: id })""", [layer_id, distro_id])
    page.wait_for_timeout(50)


def asked(page):
    return page.evaluate("""() => {
        const m = document.getElementById('plug80-modal');
        if (!m) return null;
        const t = m.querySelector('.app-ask-title');
        return { title: t ? t.textContent : null,
                 text: m.querySelector('.app-ask-text').textContent,
                 buttons: [...m.querySelectorAll('.app-ask-buttons button')].map(b => b.textContent) };
    }""")


def answer(page, label):
    page.locator('#plug80-modal .app-ask-buttons button', has_text=label).click()
    landed(page)


def snapshot(page):
    return page.evaluate("""() => {
        const app = window.app;
        return JSON.stringify(app.project, app._snapshotReplacer);
    }""")


def steps(page):
    return page.evaluate("() => [window.app.historyIndex, window.app.history.map(h => h.action)]")


def plugged(page, layer_id):
    return page.evaluate("""(id) => {
        const app = window.app; app._circuitTailCache = null;
        return app.getSocaPlan(window.__nf.layer(id)).map(s => s.distroId || null);
    }""", layer_id)


def rated(page, distro_id='d1'):
    return page.evaluate("(id) => !!window.app.getDistros().find(d => d.id === id).breakers100", distro_id)


def wall_on_sl(page, **extra):
    (wall,) = make(page, [{'name': 'Wall', 'columns': 9, 'props': WALL}])
    set_distros(page, [_distro('d1', 'SL', **extra)])
    landed(page)
    assert runs(page, wall) == [[5, 5, 5]] * 3
    return wall


def errors_on(page):
    page.evaluate("""() => {
        window.__r2 = { locked: [] };
        const app = window.app;
        if (!app.__realLockedError) app.__realLockedError = app._showLockedError;
        app._showLockedError = (ls, why) => { if (ls && ls.length)
            window.__r2.locked.push(window.app._lockedErrorNames(ls)); };
    }""")


def errors_off(page):
    page.evaluate("""() => { const app = window.app;
        if (app.__realLockedError) app._showLockedError = app.__realLockedError; }""")


def locked_said(page):
    return page.evaluate("() => window.__r2.locked")


def page_errors(page):
    return list(page._nf_errors)


# ── 1. the question ───────────────────────────────────────────────────────

def test_plugging_into_a_standard_distro_asks_before_anything_changes(page):
    wall = wall_on_sl(page)
    before, h0 = snapshot(page), steps(page)
    plug(page, wall)
    got = asked(page)
    assert got == {'title': 'SL has standard breakers', 'text': MSG,
                   'buttons': ['Cancel', 'Set SL to 100% rated', 'Allow']}, got
    # nothing written while it asks
    assert snapshot(page) == before and steps(page) == h0
    for text in (got['title'], got['text'], *got['buttons']):
        assert '—' not in text and '–' not in text
    answer(page, 'Cancel')
    assert page_errors(page) == []


def test_allow_plugs_in_and_lays_the_circuits_out_again_in_one_step(page):
    page.evaluate(LOG_JS)
    wall = wall_on_sl(page)
    before, (i0, _) = snapshot(page), steps(page)
    plug(page, wall)
    answer(page, 'Allow')
    assert runs(page, wall) == [[5, 5]] * 4 + [[5]], runs(page, wall)
    assert plugged(page, wall)[0] == 'd1', plugged(page, wall)
    assert not rated(page)
    i1, actions = steps(page)
    assert i1 == i0 + 1 and actions[-1] == 'Assign Multi Distro', actions
    after = snapshot(page)
    said = logs(page, 'plug_80_allowed')
    assert said and said[-1]['details']['from'] == 3 and said[-1]['details']['to'] == 5, said
    repacked = logs(page, 'circuits_repacked')
    assert repacked and 'Wall repacked from 3 circuits at 20 A to 5 circuits at 16 A' \
        in repacked[-1]['details']['_msg'], repacked
    # undo and redo, one step each, the very same show
    page.evaluate("() => window.app.undo()")
    landed(page)
    assert snapshot(page) == before
    assert runs(page, wall) == [[5, 5, 5]] * 3
    page.evaluate("() => window.app.redo()")
    landed(page)
    assert snapshot(page) == after
    assert page_errors(page) == []


def test_set_to_100_percent_rated_checks_the_distro_and_keeps_20_amps(page):
    page.evaluate(LOG_JS)
    wall = wall_on_sl(page)
    before, (i0, _) = snapshot(page), steps(page)
    plug(page, wall)
    answer(page, 'Set SL to 100% rated')
    assert rated(page)
    assert runs(page, wall) == [[5, 5, 5]] * 3, runs(page, wall)
    assert plugged(page, wall)[0] == 'd1'
    i1, _ = steps(page)
    assert i1 == i0 + 1, 'the breakers and the plug are one step'
    after = snapshot(page)
    said = logs(page, 'plug_80_rated')
    assert said and said[-1]['details']['distroId'] == 'd1', said
    page.evaluate("() => window.app.undo()")
    landed(page)
    assert snapshot(page) == before and not rated(page)
    assert plugged(page, wall) == [None]
    page.evaluate("() => window.app.redo()")
    landed(page)
    assert snapshot(page) == after and rated(page)
    assert page_errors(page) == []


@pytest.mark.parametrize('how', ['Cancel', 'Escape', 'outside'])
def test_cancel_escape_and_a_click_outside_change_nothing(page, how):
    page.evaluate(LOG_JS)
    wall = wall_on_sl(page)
    before, h0 = snapshot(page), steps(page)
    plug(page, wall)
    assert asked(page)
    if how == 'Cancel':
        answer(page, 'Cancel')
    elif how == 'Escape':
        page.keyboard.press('Escape')
        landed(page)
    else:
        page.mouse.move(5, 5)
        page.mouse.down()
        page.mouse.up()
        landed(page)
    assert asked(page) is None
    assert snapshot(page) == before and steps(page) == h0
    assert runs(page, wall) == [[5, 5, 5]] * 3 and plugged(page, wall) == [None]
    assert logs(page, 'plug_80_cancelled'), 'the choice is in the log'
    assert page_errors(page) == []


# ── 2. no question when nothing is laid out again ──────────────────────────

def test_no_question_on_a_100_percent_rated_distro(page):
    wall = wall_on_sl(page, breakers100=True)
    plug(page, wall)
    landed(page)
    assert asked(page) is None
    assert plugged(page, wall)[0] == 'd1' and runs(page, wall) == [[5, 5, 5]] * 3
    assert page_errors(page) == []


def test_no_question_on_a_uk_eu_distro(page):
    (wall,) = make(page, [{'name': 'Wall', 'columns': 9, 'props': dict(WALL, powerVoltage=230)}])
    set_distros(page, [{'id': 'd1', 'name': 'EU', 'ratingA': 63, 'system': '230/400'}])
    drop_distro(page, wall)
    landed(page)
    assert asked(page) is None
    assert plugged(page, wall)[0] == 'd1'
    assert runs(page, wall) == [[5, 5, 5]] * 3
    assert page_errors(page) == []


def test_no_question_for_a_screen_that_already_fits_at_80_percent(page):
    """Three 125 W columns are 1,875 W: one 3fer at 16 A as at 20 A."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 3, 'props': dict(sharing(3), panelWatts=125)}])
    set_distros(page, [_distro('d1', 'SL')])
    plug(page, wall)
    landed(page)
    assert asked(page) is None
    assert plugged(page, wall) == ['d1'] and runs(page, wall) == [[5, 5, 5]]
    assert page_errors(page) == []


def test_no_question_when_the_screen_is_already_on_a_standard_distro(page):
    """Fifteen columns on SL: eight circuits, two multis at 80%. Its
    second multi plugged into SL too moves nothing."""
    (wall,) = make(page, [{'name': 'Wall', 'columns': 15, 'props': WALL}])
    set_distros(page, [_distro('d1', 'SL')], {wall: {1: 'd1'}})
    assert plugged(page, wall) == ['d1', None]
    plug(page, wall)
    landed(page)
    assert asked(page) is None
    assert plugged(page, wall) == ['d1', 'd1']
    assert page_errors(page) == []


# ── 3. walls, locks and the other plug paths ───────────────────────────────

def test_a_wall_split_across_a_rated_and_a_standard_distro_asks_once_naming_the_wall(page):
    """A two-screen wall (WALL): its first multi on a 100% rated distro,
    at the breaker. Its second multi onto the standard SL: the strictest
    distro wins, the wall's circuits are laid out again, and the question
    names the wall once."""
    a, b = make(page, [{'name': 'A', 'columns': 15, 'props': WALL},
                       {'name': 'B', 'columns': 9, 'x': 3200, 'props': WALL}], group=True)
    set_distros(page, [_distro('d0', 'SR', breakers100=True), _distro('d1', 'SL')], {a: {1: 'd0'}})
    page.evaluate("""([id, d]) => window.app._plug80Gate(window.__nf.layer(id), [[2, d]],
        () => window.app.setSocaDistro(window.__nf.layer(id), 2, d))""", [a, 'd1'])
    page.wait_for_timeout(50)
    got = asked(page)
    assert got and got['title'] == 'SL has standard breakers', got
    assert "WALL's circuits have to be laid out again" in got['text'], got
    assert got['text'].count('WALL') == 1, got
    answer(page, 'Allow')
    pct = page.evaluate("(id) => { window.app._circuitTailCache = null; "
                        "return window.app.circuitCapacity(window.__nf.layer(id)).pct; }", b)
    assert pct == 0.8
    assert page_errors(page) == []


def test_a_locked_screen_is_refused_without_a_question(page):
    wall = wall_on_sl(page)
    page.evaluate("(id) => { window.__nf.layer(id).locked = true; }", wall)
    errors_on(page)
    try:
        before = snapshot(page)
        plug(page, wall)
        landed(page)
        assert asked(page) is None
        assert locked_said(page) == [['Wall']], locked_said(page)
        assert snapshot(page) == before
    finally:
        errors_off(page)
        page.evaluate("(id) => { window.__nf.layer(id).locked = false; }", wall)
    assert page_errors(page) == []


def test_set_to_100_percent_refused_by_a_locked_screen_plugs_nothing(page):
    """LOCKED sits on SL, locked, packed at 80%: checking SL's 100% rated
    breakers would repack it, so the choice is refused with the locked
    error and nothing is plugged in."""
    wall, held = make(page, [{'name': 'Wall', 'columns': 9, 'props': WALL},
                             {'name': 'LOCKED', 'columns': 9, 'x': 2400,
                              'props': dict(WALL, locked=True)}])
    set_distros(page, [_distro('d1', 'SL')], {held: {1: 'd1'}})
    before, h0 = snapshot(page), steps(page)
    errors_on(page)
    try:
        plug(page, wall)
        assert asked(page)
        answer(page, 'Set SL to 100% rated')
        assert locked_said(page) == [['LOCKED']], locked_said(page)
    finally:
        errors_off(page)
    assert snapshot(page) == before and steps(page) == h0
    assert not rated(page) and plugged(page, wall) == [None]
    assert page_errors(page) == []


def test_the_whole_distro_drop_asks_too(page):
    wall = wall_on_sl(page)
    drop_distro(page, wall)
    got = asked(page)
    assert got and got['text'] == MSG, got
    answer(page, 'Allow')
    assert all(p == 'd1' for p in plugged(page, wall)), plugged(page, wall)
    assert page_errors(page) == []


def test_dragging_the_distro_onto_the_wall_asks_and_allow_plugs_it(page):
    """The drag path: SL's card bar dragged onto the wall's cabinets with
    the mouse."""
    wall = wall_on_sl(page)
    page.evaluate("() => { window.app.renderHardwareDock(); }")
    landed(page)
    cue = '[data-lrd-distro="d1"] .hw-dock-dragcue'
    page.evaluate("(s) => document.querySelector(s).scrollIntoView({block: 'center'})", cue)
    box = page.locator(cue).first.bounding_box()
    sx, sy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    end = pt(page, wall, 2, 4)
    page.mouse.move(sx, sy)
    page.mouse.down()
    page.mouse.move((sx + end['x']) / 2, (sy + end['y']) / 2, steps=5)
    page.mouse.move(end['x'], end['y'], steps=5)
    page.wait_for_timeout(150)
    page.mouse.up()
    page.wait_for_timeout(100)
    got = asked(page)
    assert got and got['text'] == MSG, got
    answer(page, 'Allow')
    assert runs(page, wall) == [[5, 5]] * 4 + [[5]], runs(page, wall)
    assert plugged(page, wall)[0] == 'd1'
    assert page_errors(page) == []


def test_a_circuit_dropped_on_a_standard_box_asks_too(page):
    """A box chip of SL dropped on one circuit of the wall (the slot drop):
    the same question, Cancel changes nothing."""
    wall = wall_on_sl(page)
    before = snapshot(page)
    page.evaluate("""(id) => {
        const app = window.app;
        app._circuitTailCache = null;
        const c = app.screenCircuits(window.__nf.layer(id))[0];
        app._dockDropSlot({ type: 'slot', distroId: 'd1', number: 1, output: 'soca208', title: 'SL 1' },
                          { kind: 'run', layerId: id, socaIndex: 1, num: c.num });
    }""", wall)
    page.wait_for_timeout(50)
    got = asked(page)
    assert got and got['title'] == 'SL has standard breakers', got
    answer(page, 'Cancel')
    assert snapshot(page) == before
    assert page_errors(page) == []

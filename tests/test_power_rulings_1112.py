"""The owner's power rulings of 2026-11-12.

1. Edison follows the screen's Amperage: "if I choose 20 amps, then it
   should be 5-20. If I choose 15, it should be 5-15." A Multi -> Edison
   screen's outlet is a 5-15 (12 A continuous, 80% of 15 A) under 20 A and
   a 5-20 (16 A, 80% of 20 A) at 20 A or more; the Amperage select offers
   only 15 A and 20 A on it, and the name shows on the sidebar, the
   circuit cables, the pull sheet and the binder. An old show maps from
   the Amperage it was saved with.
2. Breaker source: "the side panel amperage for the screen is without the
   distro attached, but it should be what a real one would be plugged
   into." Circuits plugged into a distro output pack and check against
   that output's breaker (an Edison output held to its 5-15 or 5-20, the
   L21-30 Edison box at 15 A a circuit); the Amperage box counts only on
   no distro, and the power info line says where the output wins.
3. A screen on no distro packs by ONE rule at every voltage: 80% of its
   breaker, 240 V the same as 208 V and 110 V.
4. Unplugging a source in the middle of a screen leaves a hole (the
   circuits after it do not shift), and "Reset these circuits" closes it
   in one undo step, refused on a locked screen. Reset lays the gap
   alone again (QA 2026-12-03: the boxes after it moved): every circuit
   after it keeps its cabinets and its box.

Every expected figure is worked from the formula in the comment beside it.

Run locally:
    "C:/Users/Blue Iris/.venvs/led-raster/Scripts/python.exe" -m pytest tests/test_power_rulings_1112.py -n 4 --dist loadfile
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_power_mixed_sources import (  # noqa: E402,F401 - fixtures
    _guard, page, seeded, setup, ev, PLUG_DROP, CIRCUITS, BOX_DROP, OLD_DISTRO,
)

# A 110 V Edison wall: 10 x 6 cabinets of 300 W.
EDISON = {'columns': 10, 'rows': 6, 'powerVoltage': 110, 'panelWatts': 300,
          'powerBreakoutType': 'soca-edison'}

CAP = """
    app._circuitTailCache = null;
    const c = app.circuitCapacity(A);
    const et = app.screenEdisonType(A);
    app.selectLayer(A);
    app.loadLayerToInputs && app.loadLayerToInputs();
    app.updatePowerCapacityDisplay();
    const sel = document.getElementById('power-amperage-select');
    const src = document.getElementById('power-amperage-source');
    return { breakerA: c.breakerA, amps: c.amps, pct: c.pct, watts: c.watts,
             edison: et ? et.id : null,
             n: app.screenCircuits(A).map(x => x.panels.length),
             usable: document.getElementById('power-amperage-usable').textContent,
             offered: [...sel.options].filter(o => !o.hidden && !o.dataset.mixed).map(o => o.value),
             value: sel.value,
             source: src.style.display === 'none' ? '' : src.textContent,
             why: app.circuitPctReason(A) };
"""


def soca120(rows=4, breaker=20, extra=None):
    """A 120/208 face distro with Socapex 120V rows (line to neutral)."""
    out = [{'id': 'r1', 'connector': 'soca', 'count': rows, 'coupling': 'ln', 'breakerA': breaker}]
    out += extra or []
    return {'id': 'g1', 'name': 'VX', 'system': '120/208', 'voltage': 208, 'phase': 3,
            'input': 'cam400', 'ratingA': 400, 'outputRows': out}


# ── 1. Edison follows the screen's Amperage ─────────────────────────────

def test_an_edison_15a_screen_packs_to_12a_and_reads_5_15(seeded):
    """15 A: a 5-15 outlet, 80% of 15 A = 12 A, 110 x 12 = 1,320 W a
    circuit, floor(1320 / 300) = 4 cabinets: 60 cabinets make 15
    circuits."""
    pg, errors = seeded
    setup(pg, wall=dict(EDISON, powerAmperage=15))
    out = ev(pg, CAP)
    assert out['edison'] == '5-15'
    assert out['amps'] == pytest.approx(12) and out['watts'] == pytest.approx(1320)
    assert out['n'] == [4] * 15, out['n']
    assert out['usable'] == '15 A breaker · 12 A usable · Edison 5-15'
    # an Edison outlet comes in 15 A and 20 A only
    assert out['offered'] == ['15', '20'] and out['value'] == '15', out
    assert out['source'] == ''
    assert not errors, errors


def test_an_edison_20a_screen_packs_to_16a_and_reads_5_20(seeded):
    """20 A: a 5-20 outlet, 80% of 20 A = 16 A, 110 x 16 = 1,760 W,
    floor(1760 / 300) = 5 cabinets: 60 cabinets make 12 circuits."""
    pg, errors = seeded
    setup(pg, wall=dict(EDISON, powerAmperage=20))
    out = ev(pg, CAP)
    assert out['edison'] == '5-20'
    assert out['amps'] == pytest.approx(16) and out['watts'] == pytest.approx(1760)
    assert out['n'] == [5] * 12, out['n']
    assert out['usable'] == '20 A breaker · 16 A usable · Edison 5-20'
    assert out['offered'] == ['15', '20'] and out['value'] == '20', out
    assert not errors, errors


def test_the_edison_name_on_cables_the_pull_sheet_and_the_binder(seeded):
    """A 15 A Edison wall, its first multi on VX's Socapex 120V output 1.
    The circuit's cable reads "10' Edison 5-15", the pull sheet's breakout
    and adapter rows say 5-15, and the binder's box reads it too."""
    pg, errors = seeded
    setup(pg, distros=[soca120()], wall=dict(EDISON, powerAmperage=15))
    assert ev(pg, PLUG_DROP, {'distro': 'g1', 'output': 'face:r1'})['steps'] == 1
    out = ev(pg, """
        app.setCircuitCable(A, 1, { ft: 10 });
        app._circuitTailCache = null;
        const list = app.buildPullList();
        const rows = list.positions.flatMap(p => p.rows || []);
        return { cable: app.powerCircuitCable(A, 1).text,
                 types: rows.map(r => r.type),
                 cableRows: rows.filter(r => r.type === 'Edison 5-15').map(r => r.length) };""")
    assert out['cable'] == "10' Edison 5-15", out
    assert 'Edison 5-15 Breakout' in out['types'], out['types']
    assert 'Edison 5-15 → TRUE1 cable' in out['types'], out['types']
    assert "10'" in out['cableRows'], out
    assert not [t for t in out['types'] if t in ('Edison Breakout', 'Edison → TRUE1 cable')], out['types']
    texts = ev(pg, """
        const opts = { sheet: 'tabloid', palette: 'colour', sides: { power: true, data: false },
                       scope: { kind: 'show' }, cover: false, pull: true, hardware: true, wiring: false };
        const plan = app.planBinder(opts);
        const out = [];
        for (let i = 0; i < plan.length; i++) {
            const r = app.renderBinderPage(opts, i);
            r.record.ops.filter(o => o.op === 'text').forEach(o => out.push(String(o.text)));
        }
        return out.join(' | ');""")
    assert 'Edison 5-15' in texts, texts[:3000]
    assert not errors, errors


def test_an_old_show_maps_from_its_saved_amperage(seeded):
    """Nothing is written on open; the outlet is read from the Amperage:
      16 A: under 20 A, a 5-15. 80% of 16 A = 12.8 A, held to the 5-15's
            12 A: 1,320 W, 4 cabinets a circuit, 15 circuits.
      20 A: a 5-20, 16 A (the 20 A test above).
      30 A: a 5-20 behind a 30 A breaker. 80% of 30 A = 24 A, held to the
            5-20's 16 A: 1,760 W, 5 cabinets, 12 circuits (it packed 24 A
            = 2,640 W, 8 cabinets, before). The breaker is past the
            outlet's 20 A: OVER on the Amperage. The select keeps Custom
            (30) until somebody picks 15 or 20."""
    pg, errors = seeded
    setup(pg, wall=dict(EDISON, powerAmperage=16))
    out = ev(pg, CAP)
    assert out['edison'] == '5-15' and out['amps'] == pytest.approx(12), out
    assert out['n'] == [4] * 15
    assert ev(pg, "return A.powerAmperage;") == 16, 'nothing written'
    setup(pg, wall=dict(EDISON, powerAmperage=30))
    out = ev(pg, CAP)
    assert out['edison'] == '5-20' and out['breakerA'] == 30, out
    assert out['amps'] == pytest.approx(16), out
    assert out['n'] == [5] * 12, out['n']
    assert out['offered'] == ['15', '20', 'custom'] and out['value'] == 'custom', out
    over = ev(pg, """
        const hit = app.breakerOverChecks(A);
        return { item: hit.length ? hit[0].item : null, rating: hit.length ? hit[0].ratingA : null,
                 shown: document.getElementById('power-amperage-over').textContent };""")
    assert over['item'] == 'Edison 5-20' and over['rating'] == 20, over
    assert over['shown'] == 'OVER: 30 A breaker on Edison 5-20 (20 A)', over
    assert ev(pg, "return A.powerAmperage;") == 30
    assert not errors, errors


def test_the_l2130_edison_box_reads_its_15a_on_the_amperage(seeded):
    """The L21-30 Edison box plans every circuit at 15 A, whatever the
    Amperage box holds: on no distro the whole 15 A (owner, 2026-12-17),
    110 x 15 = 1,650 W, 5 cabinets of 300 W a circuit, 60 cabinets make 12
    circuits. A screen typed 20 A
    (or an old 30 A) reads 15A on the select, and 15A is all it offers;
    nothing is written. Back on Multi -> TRUE1 its own 20 A reads again."""
    pg, errors = seeded
    box = {'columns': 10, 'rows': 6, 'powerVoltage': 110, 'panelWatts': 300,
           'powerBreakoutType': 'l2130-edison'}
    setup(pg, wall=dict(box, powerAmperage=20))
    out = ev(pg, CAP)
    assert out['breakerA'] == 15 and out['amps'] == pytest.approx(15), out
    assert out['n'] == [5] * 12, out['n']
    assert out['usable'] == '15 A breaker · 15 A usable', out
    assert out['offered'] == ['15'] and out['value'] == '15', out
    assert ev(pg, "return A.powerAmperage;") == 20, 'nothing written'
    custom = ev(pg, "return document.getElementById('power-amperage-custom').style.display;")
    assert custom == 'none'
    # an old show's 30 A: still the box's 15 A, no Custom box
    setup(pg, wall=dict(box, powerAmperage=30))
    out = ev(pg, CAP)
    assert out['offered'] == ['15'] and out['value'] == '15', out
    assert ev(pg, "return document.getElementById('power-amperage-custom').style.display;") == 'none'
    # Multi -> TRUE1 picked on the sidebar: the screen's own 20 A reads
    # again, the four choices back
    setup(pg, wall=dict(box, powerAmperage=20))
    ev(pg, CAP)
    back = ev(pg, """
        const sel = document.getElementById('power-breakout-type');
        sel.value = 'soca-true1';
        sel.dispatchEvent(new Event('change'));
        app._circuitTailCache = null;
        app.updatePowerCapacityDisplay();
        const amp = document.getElementById('power-amperage-select');
        return { bt: app.getPowerBreakout(A).id, value: amp.value,
                 offered: [...amp.options].filter(o => !o.hidden && !o.dataset.mixed).map(o => o.value),
                 usable: document.getElementById('power-amperage-usable').textContent };""")
    assert back == {'bt': 'soca-true1', 'value': '20', 'offered': ['15', '16', '20', 'custom'],
                    'usable': '20 A breaker · 20 A usable'}, back
    assert not errors, errors


# ── 2. the breaker the circuits are plugged into ─────────────────────────

def test_a_20a_screen_on_a_5_15_output_packs_to_12a_and_says_so(seeded):
    """A 20 A Edison wall (a 5-20 at the screen, 16 A, 5 cabinets a
    circuit) with its first circuit plugged into VX output 5, an Edison
    output picked 5-15 on a 20 A breaker. The output wins: 5-15 is 15 A,
    80% = 12 A, 1,320 W, 4 cabinets a circuit, 15 circuits.

    The sidebar states the row's real breaker (20 A) and its real outlet
    (5-15, not the 5-20 the Amperage would pick), and says plainly that
    the outlet is what holds the circuits to 12 A (QA 2026-12-03: it read
    "15 A breaker · 12 A usable · Edison 5-20")."""
    pg, errors = seeded
    face = soca120(extra=[{'id': 'r2', 'connector': 'edison', 'count': 6, 'coupling': 'ln',
                           'breakerA': 20, 'edisonType': '5-15'}])
    setup(pg, distros=[face], wall=dict(EDISON, powerAmperage=20))
    assert ev(pg, CAP)['n'] == [5] * 12
    # circuit 1 on its own multi, pinned to output 5 (the first Edison)
    out = ev(pg, """
        A.powerSocaSplits = [1];
        A.powerSocaDistro = { 1: 'g1' };
        A.powerSocaNumber = { 1: 5 };
        app._circuitTailCache = null;
    """ + CAP)
    assert out['breakerA'] == 20 and out['amps'] == pytest.approx(12), out
    assert out['watts'] == pytest.approx(1320), out
    assert out['n'] == [4] * 15, out['n']
    assert out['usable'] == '20 A breaker · 12 A usable · Edison 5-15', out
    assert out['source'] == ('Circuit 1 uses VX output 5 (Edison 5-15 on a 20 A breaker). A 5-15 outlet '
                             'carries 12 A continuous (80% of 15 A), so its circuits are held to 12 A.'), out
    assert ev(pg, "return app.circuitLimitText(A);") == 'a 20 A circuit held to 12 A'
    # the row's breaker taken to 15 A: a 15 A breaker under the 20 A
    # Amperage, said as before
    out = ev(pg, """
        const d = app.getDistros()[0];
        app.updateDistro('g1', { outputRows: d.outputRows.map(r => r.id === 'r2'
            ? Object.assign({}, r, { breakerA: 15 }) : r) });
        app._circuitTailCache = null;
    """ + CAP)
    assert out['breakerA'] == 15 and out['amps'] == pytest.approx(12), out
    assert out['usable'] == '15 A breaker · 12 A usable · Edison 5-15', out
    assert out['source'] == ('Circuit 1 uses VX output 5 (Edison 5-15, 15 A). Its circuits are on '
                             '15 A breakers, not the 20 A Amperage, which counts only on no distro.'), out
    assert not errors, errors


def test_a_15a_screen_on_a_5_20_output_packs_to_16a_and_says_so(seeded):
    """QA 2026-12-03 round 2: a 15 A Edison wall (a 5-15 at the screen,
    12 A, 4 cabinets a circuit) with its first circuit plugged into VX
    output 5, an Edison output picked 5-20 on a 20 A breaker. The circuit
    plugs into that 5-20, so the Amperage counts for nothing: 80% of 20 A
    = 16 A, 110 x 16 = 1,760 W, 5 cabinets of 300 W, 12 circuits. The
    packing, the usable line and the note all say the same thing (it
    packed at 12 A and read "Edison 5-15" while the note said the 20 A
    breaker won)."""
    pg, errors = seeded
    face = soca120(extra=[{'id': 'r2', 'connector': 'edison', 'count': 6, 'coupling': 'ln',
                           'breakerA': 20, 'edisonType': '5-20'}])
    setup(pg, distros=[face], wall=dict(EDISON, powerAmperage=15))
    assert ev(pg, CAP)['n'] == [4] * 15
    out = ev(pg, """
        A.powerSocaSplits = [1];
        A.powerSocaDistro = { 1: 'g1' };
        A.powerSocaNumber = { 1: 5 };
        app._circuitTailCache = null;
    """ + CAP)
    assert out['breakerA'] == 20 and out['amps'] == pytest.approx(16), out
    assert out['watts'] == pytest.approx(1760), out
    assert out['n'] == [5] * 12, out['n']
    assert out['usable'] == '20 A breaker · 16 A usable · Edison 5-20', out
    assert out['source'] == ('Circuit 1 uses VX output 5 (Edison 5-20, 20 A). Its circuits are on '
                             '20 A breakers, not the 15 A Amperage, which counts only on no distro.'), out
    # on VX's 20 A Socapex instead, the circuits plug into the screen's own
    # Multi -> Edison breakout, whose outlet the 15 A Amperage picks: a
    # 5-15, 12 A, and the note says that is what the Amperage still does
    out = ev(pg, """
        A.powerSocaNumber = { 1: 1 };
        app._circuitTailCache = null;
    """ + CAP)
    assert out['breakerA'] == 20 and out['amps'] == pytest.approx(12), out
    assert out['n'] == [4] * 15, out['n']
    assert out['usable'] == '20 A breaker · 12 A usable · Edison 5-15', out
    assert out['source'] == ('Circuit 1 uses VX output 1 (Socapex, 20 A). Its circuits are on 20 A '
                             'breakers, not the 15 A Amperage, which counts only on no distro; it still '
                             "picks the Edison breakout's 5-15 outlet, 12 A continuous."), out
    assert not errors, errors


def test_a_15a_screen_on_20a_socapex_packs_to_16a(seeded):
    """A 110 V TRUE1 wall typed 15 A (on no distro the whole 15 A,
    1,650 W, 5 cabinets of 300 W) plugged into VX's 20 A Socapex: the
    circuits are on 20 A breakers, 80% = 16 A, 1,760 W, 5 cabinets a
    circuit, 12 circuits. Unplugged, back to the Amperage: 15 A, 12
    circuits of 5."""
    pg, errors = seeded
    setup(pg, distros=[soca120()], wall=dict(EDISON, powerAmperage=15, powerBreakoutType='soca-true1'))
    assert ev(pg, CAP)['n'] == [5] * 12
    ev(pg, PLUG_DROP, {'distro': 'g1', 'output': 'face:r1'})
    out = ev(pg, CAP)
    assert out['breakerA'] == 20 and out['amps'] == pytest.approx(16), out
    assert out['n'] == [5] * 12, out['n']
    assert out['usable'] == '20 A breaker · 16 A usable'
    assert out['source'].startswith('Circuits 1 to 6 use VX output 1 (Socapex, 20 A).'), out
    # the breaker check reads the same breaker: a full circuit, 5 x 300 =
    # 1,500 W / 110 = 13.64 A, is under 16 A, so nothing is OVER
    checks = ev(pg, "return app.distroChecks(app.getDistros()[0]).map(c => c.text);")
    assert not [t for t in checks if 'breaker' in t], checks
    out = ev(pg, "app.setSocaDistro(A, 1, null); app._circuitTailCache = null;" + CAP)
    assert out['breakerA'] == 15 and out['n'] == [5] * 12, out
    assert out['source'] == ''
    assert not errors, errors


def test_a_row_breaker_change_never_repacks_a_locked_screen(seeded):
    """The output's breaker moves what a plugged screen packs to, so a
    locked screen on it holds the change back (owner, 2026-10-16: a locked
    screen stays unchanged until unlocked, and says why). The wall of the
    test above, locked, on VX's 20 A Socapex (16 A, 12 circuits of 5): VX's
    row taken to 15 A is refused whole, the screen named, and the wall
    keeps its 12 circuits. Unlocked, the same change repacks it to 15 A,
    12 A, 1,320 W, 4 cabinets a circuit, 15 circuits."""
    pg, errors = seeded
    setup(pg, distros=[soca120()], wall=dict(EDISON, powerAmperage=15, powerBreakoutType='soca-true1'))
    ev(pg, PLUG_DROP, {'distro': 'g1', 'output': 'face:r1'})
    out = ev(pg, """
        const toasts = [];
        const real = app._toast.bind(app);
        app._toast = (m, err, ms) => { if (err) toasts.push(m); return real(m, err, ms); };
        A.locked = true;
        const d = app.getDistros()[0];
        const rows = d.outputRows.map(r => Object.assign({}, r, { breakerA: 15 }));
        let res;
        try { res = app.updateDistro('g1', { outputRows: rows }); } finally { app._toast = real; }
        app._circuitTailCache = null;
        return { res: res === null, toasts, breaker: app.getDistros()[0].outputRows[0].breakerA,
                 n: app.screenCircuits(A).map(c => c.panels.length) };""")
    assert out['res'] and out['breaker'] == 20, out
    assert out['toasts'] == ['WALL A is locked, and this would repack its circuits. Unlock it to change it.'], out
    assert out['n'] == [5] * 12
    out = ev(pg, """
        A.locked = false;
        const d = app.getDistros()[0];
        app.updateDistro('g1', { outputRows: d.outputRows.map(r => Object.assign({}, r, { breakerA: 15 })) });
        app._circuitTailCache = null;
        return app.screenCircuits(A).map(c => c.panels.length);""")
    assert out == [4] * 15, out
    assert not errors, errors


def test_a_mixed_source_on_the_l2130_edison_box_packs_to_12a(seeded):
    """A 208 V TRUE1 wall at 20 A, 10 x 6 cabinets of 400 W, its first
    multi on a Socapex 208V output: 208 x 20 x 80% = 3,328 W, 8 cabinets a
    circuit. The L21-30 Edison box (output row breaker 30 A) dropped on
    next: its circuits are 15 A each, whatever the row's 30 A and the
    screen's 20 A say - 120 x 15 x 80% = 1,440 W, 3 cabinets, 1,200 / 120
    = 10.0 A a circuit, never past 12 A (the box's circuits are 120 V,
    owner 2026-12-04)."""
    pg, errors = seeded
    face = {'id': 'g1', 'name': 'VX', 'system': '120/208', 'voltage': 208, 'phase': 3,
            'input': 'cam400', 'ratingA': 400,
            'outputRows': [{'id': 'r1', 'connector': 'soca', 'count': 2, 'coupling': 'll', 'breakerA': 20},
                           {'id': 'r2', 'connector': 'l2130e', 'count': 2, 'coupling': 'ln', 'breakerA': 30}]}
    setup(pg, distros=[face], wall={'columns': 10, 'rows': 6, 'powerBreakoutType': 'soca-true1'})
    ev(pg, PLUG_DROP, {'distro': 'g1', 'output': 'face:r1'})
    assert ev(pg, PLUG_DROP, {'distro': 'g1', 'output': 'face:r2'})['steps'] == 1
    out = ev(pg, """
        app._circuitTailCache = null;
        const plan = app.getSocaPlan(A);
        const spec = app.powerSpecAt(A, 7);
        return { n: app.screenCircuits(A).map(c => c.panels.length),
                 breakerA: spec.breakerA, usable: app.specUsableA(spec, app.circuitCapacity(A).pct),
                 amps: plan.slice(1).flatMap(s => s.legs.map(l => l.amps)) };""")
    assert out['n'] == [8] * 6 + [3] * 4, out['n']
    assert out['breakerA'] == 15 and out['usable'] == pytest.approx(12), out
    assert out['amps'] == pytest.approx([1200 / 120] * 4)
    assert max(out['amps']) <= 12
    assert not errors, errors


# ── 3. one rule on no distro ─────────────────────────────────────────────

def test_240_208_and_110_on_no_distro_pack_the_same(seeded):
    """No distro, 20 A, in a show whose only distro is UK/EU: every
    voltage packs to the full Amperage (owner, 2026-12-17: "if I choose 20
    amp, it should be drawn as 20 amp"):
      110 V: 20 A, 110 x 20 = 2,200 W
      208 V: 20 A, 208 x 20 = 4,160 W
      240 V: 20 A, 240 x 20 = 4,800 W
    One sentence says the rule at every voltage."""
    pg, errors = seeded
    eu = {'id': 'e1', 'name': 'EU', 'system': '230/400', 'ratingA': 63}
    got = {}
    for volts, watts in ((110, 2200), (208, 4160), (240, 4800)):
        setup(pg, distros=[eu], wall={'powerVoltage': volts, 'powerAmperage': 20,
                                      'powerBreakoutType': 'soca-true1'})
        out = ev(pg, CAP)
        assert out['pct'] == 1 and out['watts'] == pytest.approx(watts), (volts, out)
        got[volts] = out['why']
    rule = ('A screen on no distro packs to its full Amperage. Plugged into a distro it follows that '
            'distro: 80% of the breaker unless the distro has 100% rated breakers.')
    assert got == {110: rule, 208: rule, 240: rule}, got
    tip = ev(pg, "return document.getElementById('power-amperage-usable').title;")
    assert tip == rule
    assert not errors, errors


# ── 4. a hole, and Reset ─────────────────────────────────────────────────

HOLE_FACE = {'id': 'g1', 'name': 'VX', 'system': '120/208', 'voltage': 208, 'phase': 3,
             'input': 'cam400', 'ratingA': 400,
             'outputRows': [{'id': 'r1', 'connector': 'soca', 'count': 4, 'coupling': 'll', 'breakerA': 20},
                            {'id': 'r2', 'connector': 'l2130e', 'count': 2, 'coupling': 'ln', 'breakerA': 30}]}

STATE = """
    app._circuitTailCache = null;
    return { n: app.screenCircuits(A).map(c => c.panels.length),
             cells: app.screenCircuits(A).map(c => c.panels.map(p => `${p.row},${p.col}`).sort().join(' ')),
             src: (A.powerSources || []).map(r => [r.from, r.own ? 'own' : r.breakout]),
             distro: A.powerSocaDistro, number: A.powerSocaNumber,
             holes: app.powerSourceHoles(A).map(h => [h.start, h.end]) };
"""


def _holed(pg):
    """A 208 V TRUE1 wall, 10 x 10 cabinets of 400 W, 20 A: 208 x 20 x 80%
    = 3,328 W, 8 cabinets a circuit.
      Socapex output 1 takes multi 1, circuits 1-6 (48 cabinets).
      The L21-30 Edison box (output 5) takes over at circuit 7: 120 x 15
      x 80% = 1,440 W, 3 cabinets a circuit, its box circuits 7-12 (18
      cabinets).
      Socapex output 2 takes over at circuit 13, the screen's own again:
      100 - 48 - 18 = 34 cabinets, 8 + 8 + 8 + 8 + 2, circuits 13-17.
    Then the Edison box is unplugged."""
    setup(pg, distros=[HOLE_FACE], wall={'columns': 10, 'rows': 10, 'powerBreakoutType': 'soca-true1'})
    # a fresh history: an earlier test's undo leaves a redo step, and the
    # next step would replace it rather than add one
    ev(pg, "app.resetHistory('Seed');")
    for out in ('face:r1', 'face:r2', 'face:r1'):
        assert ev(pg, PLUG_DROP, {'distro': 'g1', 'output': out})['steps'] == 1, out
    before = ev(pg, STATE)
    assert before['n'] == [8] * 6 + [3] * 6 + [8, 8, 8, 8, 2], before
    assert before['src'] == [[7, 'l2130-edison'], [13, 'own']], before
    assert before['distro'] == {'1': 'g1', '2': 'g1', '3': 'g1'}, before
    assert before['holes'] == []
    ev(pg, "app.setSocaDistro(A, 2, null);")
    pg.wait_for_timeout(300)
    return before


def test_unplugging_a_middle_source_leaves_a_hole(seeded):
    """The box's circuits 7-12 stay where they were, on no distro, and
    the circuits after them do not shift: 13-17 keep 8, 8, 8, 8, 2 on
    Socapex output 2."""
    pg, errors = seeded
    before = _holed(pg)
    after = ev(pg, STATE)
    assert after['n'] == before['n'], after
    assert after['src'] == before['src'], after
    assert after['distro'] == {'1': 'g1', '3': 'g1'}, after
    assert after['holes'] == [[7, 12]], after
    # the right-click on a hole circuit offers the reset; elsewhere none
    menu = ev(pg, """
        const nums = app.screenCircuits(A).map(c => c.num);
        const on = app._resetHoleMenuFor(A, nums[8]);
        return { on: on && on.label, off: app._resetHoleMenuFor(A, nums[13]), first: app._resetHoleMenuFor(A, nums[0]) };""")
    assert menu == {'on': 'Reset these circuits', 'off': None, 'first': None}, menu
    assert not errors, errors


def test_reset_closes_the_hole_and_one_undo_restores_it(seeded):
    """Reset lays the gap's 18 cabinets alone again with the next source's
    setting, the screen's own: 8 a circuit, 8 + 8 + 2, circuits 7-9. The
    34 cabinets after it keep their circuits, 8, 8, 8, 8, 2, now 10-14,
    and Socapex output 2 keeps them (its multi index 3 stays 3: the gap's
    one multi is still one). The gap rides the screen's own setting now,
    so it is no hole. One undo puts the hole back."""
    pg, errors = seeded
    before = _holed(pg)
    holed = ev(pg, STATE)
    out = ev(pg, """
        app.resetHistory('Holed');
        const ok = app.resetPowerHole(A, 7);
        app._circuitTailCache = null;
        return { ok, actions: app.history.map(h => h.action) };""")
    assert out == {'ok': True, 'actions': ['Holed', 'Reset Circuits']}, out
    after = ev(pg, STATE)
    assert after['n'] == [8] * 6 + [8, 8, 2] + [8, 8, 8, 8, 2], after
    # the circuits before the gap and after it hold the cabinets they did
    assert after['cells'][:6] == holed['cells'][:6]
    assert after['cells'][9:] == holed['cells'][12:], (after['cells'], holed['cells'])
    assert sorted(' '.join(after['cells'][6:9]).split()) == sorted(' '.join(holed['cells'][6:12]).split())
    assert [s[1] for s in after['src']] == ['own', 'own'] and [s[0] for s in after['src']] == [7, 10], after
    assert after['distro'] == {'1': 'g1', '3': 'g1'}, after
    # the box's own pin (output 5) goes with it; the others keep theirs
    assert holed['number'] == {'1': 1, '2': 5, '3': 2}, holed
    assert after['number'] == {'1': 1, '3': 2}, after
    assert after['holes'] == []
    # the multis: 1-6 on output 1, the gap's 7-9 on none, 10-14 on output 2
    boxes = ev(pg, """
        return [...app._powerNaming(A).socas.values()].map(r =>
            [r.circuits.length, r.distroId || null, r.distroId ? r.number : null]);""")
    assert boxes == [[6, 'g1', 1], [3, None, None], [5, 'g1', 2]], boxes
    ev(pg, "app.undo();")
    pg.wait_for_timeout(400)
    # (ev reads the screen afresh: undo puts a new layer object in place)
    undone = ev(pg, STATE)
    assert undone == holed, (undone, holed)
    assert undone['n'] == before['n']
    assert not errors, errors


# The QA wall (2026-12-03): 10 x 12 cabinets of 200 W at 208 V on 20 A,
# Organized across: a row is 2,000 W and a circuit holds 208 x 16 =
# 3,328 W, so one row a circuit. At 120 V on the L21-30 Edison box (12 A,
# 1,440 W) a row is cut in two, 7 + 3 cabinets, two circuits a row.
QA_FACE = {'id': 'g1', 'name': 'VX', 'system': '120/208', 'voltage': 208, 'phase': 3,
           'input': 'cam400', 'ratingA': 400,
           'outputRows': [{'id': 'r1', 'connector': 'soca', 'count': 3, 'coupling': 'll', 'breakerA': 20},
                          {'id': 'r2', 'connector': 'l2130e', 'count': 1, 'coupling': 'ln', 'breakerA': 30}]}
QA_WALL = {'columns': 10, 'rows': 12, 'panelWatts': 200, 'powerOrganized': True,
           'powerBreakoutType': 'soca-true1'}
ROWS = lambda first, last: [' '.join(sorted(f'{r},{c}' for c in range(10))) for r in range(first, last + 1)]  # noqa: E731


def test_reset_lays_only_the_gap_on_an_organized_wall(seeded):
    """VX's Socapex 1 on rows 0-5 (circuits 1-6), the L21-30 Edison box
    from circuit 7 on rows 6-8 (circuits 7-12, two a row at 120 V), VX's
    Socapex 2 from circuit 13 on rows 9-11 (13-15). The box unplugged and
    the gap reset: rows 6-8 are circuits 7-9, one row each at 208 V on no
    distro, and Socapex 2 stays on rows 9-11, now circuits 10-12 (it moved
    to rows 6-11 before the fix)."""
    pg, errors = seeded
    setup(pg, distros=[QA_FACE], wall=QA_WALL)
    ev(pg, "app.resetHistory('Seed');")
    for out in ('face:r1', 'face:r2', 'face:r1'):
        assert ev(pg, PLUG_DROP, {'distro': 'g1', 'output': out})['steps'] == 1, out
        if out == 'face:r2':
            # the strip says it in a sentence (QA 2026-12-03: it read
            # "WALL A: VX4-1 on ride 110V L21-30 Edison, ...")
            said = ev(pg, "return app._dockSaid || '';")
            assert said.startswith('WALL A: from VX') and ' on, circuits ride 120V L21-30 Edison, ' \
                'laid again at 12 A a circuit. The circuits before it stay as they were.' in said, said
    fed = ev(pg, STATE)
    assert fed['n'] == [10] * 6 + [7, 3] * 3 + [10] * 3, fed
    assert fed['cells'][12:] == ROWS(9, 11), fed
    assert fed['src'] == [[7, 'l2130-edison'], [13, 'own']], fed
    ev(pg, "app.setSocaDistro(A, 2, null);")
    pg.wait_for_timeout(300)
    holed = ev(pg, STATE)
    assert holed['holes'] == [[7, 12]], holed
    assert ev(pg, "app.resetHistory('Holed'); return app.resetPowerHole(A, 7);") is True
    after = ev(pg, STATE)
    assert after['n'] == [10] * 12, after
    assert after['cells'] == ROWS(0, 11), after
    assert after['distro'] == {'1': 'g1', '3': 'g1'}, after
    boxes = ev(pg, """
        return [...app._powerNaming(A).socas.values()].map(r =>
            [r.circuits.slice(), r.distroId || null]);""")
    assert boxes == [[[1, 2, 3, 4, 5, 6], 'g1'], [[7, 8, 9], None], [[10, 11, 12], 'g1']], boxes
    assert after['holes'] == []
    # the server holds it too: a reload reads the same
    assert pg.evaluate("""async () => {
        const app = window.app, id = app.project.layers[0].id;
        await app._layerSavesSettled();
        const p = await (await fetch('/api/project')).json();
        const l = p.layers.find(x => x.id === id);
        return [l.powerSocaDistro, (l.powerSources || []).map(r => r.from)];
    }""") == [{'1': 'g1', '3': 'g1'}, [7, 10]]
    assert not errors, errors


def test_a_grid_change_after_reset_lays_whole_circuits(seeded):
    """QA 2026-12-03 round 2: after the reset above, Pixel Map Columns 10
    -> 12. A row is now 12 x 200 = 2,400 W, still one row a circuit
    (3,328 W), so the 12 rows make 12 circuits of 12 cabinets. Before
    the fix the gap stayed held to its old cabinets: circuits 7-9 kept 10
    cabinets and columns 10-11 of rows 6-8 became a 13th circuit of 6."""
    pg, errors = seeded
    setup(pg, distros=[QA_FACE], wall=QA_WALL)
    for out in ('face:r1', 'face:r2', 'face:r1'):
        assert ev(pg, PLUG_DROP, {'distro': 'g1', 'output': out})['steps'] == 1, out
    ev(pg, "app.setSocaDistro(A, 2, null);")
    pg.wait_for_timeout(300)
    assert ev(pg, "return app.resetPowerHole(A, 7);") is True
    assert ev(pg, "return (A.powerSources || []).some(r => Array.isArray(r.cells));") is True
    pg.evaluate("""async () => {
        const app = window.app;
        await app._layerSavesSettled();
        app.selectLayer(app.project.layers[0]);
        app.loadLayerToInputs();
    }""")
    pg.locator('[data-mode="pixel-map"]').click()
    pg.wait_for_timeout(300)
    cols = pg.locator('#screen-columns')
    cols.click()
    pg.keyboard.press('Control+a')
    pg.keyboard.type('12')
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(400)
    after = ev(pg, STATE)
    rows12 = [' '.join(sorted(f'{r},{c}' for c in range(12))) for r in range(12)]
    assert after['n'] == [12] * 12, after
    assert after['cells'] == rows12, after
    # the gap and the run after it keep their first circuits
    assert [s[0] for s in after['src']] == [7, 10], after
    assert ev(pg, "return (A.powerSources || []).some(r => Array.isArray(r.cells));") is False
    # the server holds it too
    assert pg.evaluate("""async () => {
        const app = window.app, id = app.project.layers[0].id;
        await app._layerSavesSettled();
        const p = await (await fetch('/api/project')).json();
        const l = p.layers.find(x => x.id === id);
        return [l.columns, (l.powerSources || []).map(r => [r.from, !!r.cells])];
    }""") == [12, [[7, False], [10, False]]]
    assert not errors, errors


def test_reset_keeps_the_boxes_after_unplugged_circuits_before_the_gap(seeded):
    """The messier QA case: SL's first Socapex on circuit 1 only, so
    circuits 2-6 sit on no distro before the gap. The L21-30 Edison box
    on 7-12 (rows 6-8), SL's third box from 13 on rows 9-11. After the
    box comes off and Reset: circuit 1 on box 1, 2-6 on none, the gap
    7-9 on none, and box 3 on rows 9-11, circuits 10-12 (before the fix
    it jumped to rows 1-5 and rows 6-11 came out unplugged)."""
    pg, errors = seeded
    setup(pg, distros=[OLD_DISTRO], wall=QA_WALL)
    ev(pg, "app.resetHistory('Seed');")
    assert ev(pg, BOX_DROP, {'distro': 'd1', 'number': 1, 'output': 'soca208', 'num': 1})['steps'] == 1
    assert ev(pg, BOX_DROP, {'distro': 'd1', 'number': 2, 'output': 'l2130e', 'num': 7})['steps'] == 1
    assert ev(pg, BOX_DROP, {'distro': 'd1', 'number': 3, 'output': 'soca208', 'num': 13})['steps'] == 1
    fed = ev(pg, STATE)
    assert fed['cells'][0] == ROWS(0, 0)[0] and fed['cells'][12:] == ROWS(9, 11), fed
    owner = ev(pg, """
        return [...app._powerNaming(A).socas.values()].map(r => [r.circuits[0], r.number || null, !!r.distroId]);""")
    assert [o for o in owner if o[2]] == [[1, 1, True], [7, 2, True], [13, 3, True]], owner
    ev(pg, """
        const rec = [...app._powerNaming(A).socas.values()].find(r => r.circuits.includes(7));
        app.setSocaDistro(A, rec.index, null);""")
    pg.wait_for_timeout(300)
    assert ev(pg, "return app.resetPowerHole(A, 7);") is True
    after = ev(pg, STATE)
    assert after['cells'] == ROWS(0, 11), after
    boxes = ev(pg, """
        return [...app._powerNaming(A).socas.values()].map(r =>
            [r.circuits.slice(), r.distroId ? r.number : null]);""")
    assert boxes == [[[1], 1], [[2, 3, 4, 5, 6], None], [[7, 8, 9], None], [[10, 11, 12], 3]], boxes
    assert not errors, errors


def test_reset_on_a_locked_screen_says_why_and_changes_nothing(seeded):
    pg, errors = seeded
    _holed(pg)
    holed = ev(pg, STATE)
    out = ev(pg, """
        const toasts = [];
        const real = app._toast.bind(app);
        app._toast = (m, err, ms) => { if (err) toasts.push(m); return real(m, err, ms); };
        A.locked = true;
        const before = app.history.length;
        let ok;
        try { ok = app.resetPowerHole(A, 7); } finally { app._toast = real; }
        return { ok, toasts, steps: app.history.length - before };""")
    assert out['ok'] is False and out['steps'] == 0, out
    assert out['toasts'] == ['WALL A is locked. Unlock it to change it.'], out
    assert ev(pg, "A.locked = false;" + STATE) == holed
    assert not errors, errors

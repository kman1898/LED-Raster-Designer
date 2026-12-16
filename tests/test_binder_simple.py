"""The binder's SIMPLE mode: a sheet per job to hand a stagehand.

The owner, 2026-11-18, on a two-page example of his own: the export gets a
Full | Simple choice, saved with the show like the binder's checkboxes. Simple
keeps every sheet but the screens' own and the FACTS sheet, which it never
has (owner, 2026-11-30; the Facts checkbox is hidden there). Each screen's (or
group's) Power, Power Wiring, Data and Data Wiring sheets become ONE POWER
WIRING sheet and ONE DATA WIRING sheet (or its maps, or both, since
2026-12-15: the Maps checkbox), and its Header/Footer sheet its simple one:

  * the drawing - the wiring sheet's, the map sheet's, the bars' map - with
    the row and column rulers the map sheets carry, as large as the sheet
    takes (test_binder_simple_sizing.py holds the sizes);
  * NO TABLES (owner, 2026-12-16: a simple set "should only show power and
    data maps as well as relevant fiber for it if need be", "since they are
    for the stage hands and techs alot of times"): no CIRCUITS, PORTS,
    CABLES THIS SCREEN, SHARED CIRCUITS, BREAKOUT BOX POWER or bar list,
    and no "(CONT.)" sheet. This retires the one set of tables a side
    printed under its drawing or after it. A data map lists the fiber that
    feeds its screen, the bars' map its totals by size, and a power drawing
    the notes that warn;
  * no FACTS on any of them, and nothing past the drawing area on any
    paper size, title block on and off.

The word is DATA, never SIGNAL: "SCREEN A · DATA WIRING · REAR VIEW".

Run locally (each session takes its own free port):
    python -m pytest tests/test_binder_simple.py -n 4 --dist loadfile --browser chromium
"""

import os
import re
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'src'))
sys.path.insert(0, HERE)

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_binder_sheet_bounds import (BOUNDS_JS, NINE_JS, TOL, WALLS_JS,  # noqa: E402
                                      _offenders, _opts, page)  # noqa: F401
from test_wiring_stacked_boxes import SEED_JS as EIGHT_BOXES_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


def _walls(pg):
    out = pg.evaluate(WALLS_JS)
    assert out['layers'] == 4 and all(out['circuits']) and all(out['ports']), out


def _simple(**kw):
    return _opts(mode='simple', **kw)


# A table's heading, as a Full sheet prints it: none of them on a simple sheet.
HEADS = {'CIRCUITS', 'ROWS', 'PORTS', 'PRIMARY', 'BACKUP', 'CABLES THIS SCREEN', 'SHARED CIRCUITS', 'BREAKOUT BOX POWER',
         'BARS', 'TOTALS', 'HEADER BARS', 'FOOTER BARS', 'BARS NO LONGER FIT', 'BARS ACROSS SCREENS', 'FACTS'}

# The plan, and of each screen sheet its text, its log, how many tables were
# built while it was painted, and the lines that go with its drawing.
SHEETS_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const out = [];
    plan.forEach((p, i) => {
        if (!['power', 'data', 'wiring', 'rigging'].includes(p.kind)) return;
        const r = app.renderBinderPage(opts, i);
        out.push({ number: p.number, kind: p.kind, title: p.title, sheetTitle: p.sheetTitle, layout: p.layout,
                   layerId: p.layerId, texts: r.texts, textInfo: r.textInfo, strips: r.simple ? r.simple.strips : null });
    });
    return { plan: plan.map(p => [p.number, p.kind, p.sheetTitle, p.layout]), sheets: out };
}"""


def test_simple_swaps_each_screens_sheets_for_a_sheet_per_job(page):
    """Simple: each screen's Power, Power Wiring, Data and Data Wiring sheets
    become one POWER WIRING and one DATA WIRING sheet, its Header/Footer
    sheet its simple one - named as the wiring sheets are, DATA never
    SIGNAL - and every other sheet of the set is the Full set's but the
    FACTS sheet, which Simple never has (its overview series closing up),
    the Facts checkbox on or off."""
    pg, errors = page
    _walls(pg)
    full = pg.evaluate(SHEETS_JS, _opts(sheet='tabloid'))['plan']
    simple = pg.evaluate(SHEETS_JS, _simple(sheet='tabloid'))['plan']
    screen_kinds = ('power', 'data', 'wiring', 'rigging')
    assert 'facts' in [p[1] for p in full], full
    assert 'facts' not in [p[1] for p in simple], simple
    # Full's other sheets, its FACTS sheet taken out and series 1 renumbered
    rest, n = [], 0
    for number, kind, title, _l in full:
        # (a long list leaves a Simple set's Overview for a sheet of its
        # own sooner than Full's, so the contents sheets are not compared)
        if kind in screen_kinds or kind in ('facts', 'contents'):
            continue
        if number.startswith('1.'):
            n += 1
            number = '1.%d' % n
        rest.append([number, kind, title])
    assert rest == [p[:3] for p in simple if p[1] not in screen_kinds and p[1] != 'contents'], (full, simple)
    # the Facts checkbox named on: still none in Simple
    assert pg.evaluate(SHEETS_JS, _simple(sheet='tabloid', facts=True))['plan'] == simple
    mine = [p for p in simple if p[1] in screen_kinds]
    assert mine and not [p for p in mine if p[1] in ('power', 'data')], mine
    assert all(p[3] == 'simple' for p in mine), mine
    for _n, kind, title, _l in mine:
        assert re.fullmatch(r'.+ · (POWER WIRING|DATA WIRING|HEADER/FOOTER) · FRONT VIEW', title), title
        assert 'SIGNAL' not in title, title
    # a screen's sheets: power, data, then its bars where it has any
    name = 'STAGE LEFT VERTICAL IMAG TOWER'
    assert [p[2] for p in mine if p[2].startswith(name + ' ·')] == [
        name + ' · POWER WIRING · FRONT VIEW', name + ' · DATA WIRING · FRONT VIEW']
    name = 'UPSTAGE CENTER WIDE BACKDROP WALL'
    assert [p[2] for p in mine if p[2].startswith(name + ' ·')] == [
        name + ' · POWER WIRING · FRONT VIEW', name + ' · DATA WIRING · FRONT VIEW', name + ' · HEADER/FOOTER · FRONT VIEW']
    # the series numbers on with no gap
    twos = [p[0] for p in simple if p[0].startswith('2.')]
    assert twos == ['2.%d' % (i + 1) for i in range(len(twos))], twos
    # the rear view names itself on every simple sheet
    rear = pg.evaluate(SHEETS_JS, _simple(sheet='tabloid', view='rear'))['plan']
    assert all(p[2].endswith('· REAR VIEW') for p in rear if p[1] in screen_kinds), rear
    assert errors == []


@pytest.mark.parametrize('draw', [{'wiring': True, 'simpleMaps': False}, {'wiring': False, 'simpleMaps': True},
                                  {'wiring': True, 'simpleMaps': True}])
def test_a_simple_screen_sheet_is_a_drawing_with_rulers_and_no_tables(page, draw):
    """Maps, Wiring or both: every screen sheet is a drawing with its column
    and row rulers, none carries a table's heading, and none is a "(CONT.)"
    sheet (owner, 2026-12-16)."""
    pg, errors = page
    _walls(pg)
    for sheet in ('letter', 'tabloid'):
        out = pg.evaluate(SHEETS_JS, _simple(sheet=sheet, **draw))
        assert out['sheets'], out['plan']
        for s in out['sheets']:
            assert s['layout'] == 'simple' and 'CONT.' not in s['sheetTitle'], (sheet, s['title'])
            assert not HEADS & {t.strip() for t in s['texts']}, (sheet, s['title'], HEADS & set(s['texts']))
            rulers = [t['text'] for t in s['textInfo'] if t['size'] == 22 and t['weight'] == 700]
            assert '1' in rulers, (s['title'], rulers)
            kinds = {b['kind'] for b in s['strips']}
            # (this show's data runs off a card's own sockets: no fiber)
            assert kinds <= ({'totals', 'notes'} if s['kind'] == 'rigging' else {'notes'}), (s['title'], kinds)
    assert errors == []


def test_the_simple_header_footer_sheet_says_its_totals_in_a_line(page):
    """The Header/Footer sheet: its bars' map, and under it the header and
    footer totals - each size in the pull sheet's words - a group's wall
    counted once. No bar by bar list (2026-12-16), no second sheet."""
    pg, errors = page
    _walls(pg)
    out = pg.evaluate(SHEETS_JS, _simple(sheet='tabloid'))
    rig = [s for s in out['sheets'] if s['kind'] == 'rigging']
    assert rig, out['plan']
    said = {s['sheetTitle'].split(' · ')[0]: [t for b in s['strips'] if b['kind'] == 'totals' for t in b['texts']] for s in rig}
    # the wide wall: eighteen doubles
    assert said['UPSTAGE CENTER WIDE BACKDROP WALL'] == ['Header total 18 · 18 × Header Bar, Double'], said
    # the side fills, a group printed as one: L 2, 2, 2, 2 over a footer of
    # 4, 4; R 2, 1, 1, 2, 2 - the whole wall counted once
    pair = ['Header total 9 · 2 × Header Bar, Single · 7 × Header Bar, Double', 'Footer total 2 · 2 × Footer Bar, Quad']
    assert [v for k, v in said.items() if k.startswith('DOWNSTAGE')] == [pair], said
    for s in rig:
        assert all(t in s['texts'] for t in said[s['sheetTitle'].split(' · ')[0]]), (s['title'], s['texts'])
    assert errors == []


def test_the_choice_is_saved_with_the_show(page):
    """Full | Simple is one of the choices a whole-show export saves on the
    show (project.binder.sheets.mode) and the dialog opens on; an older
    show, or a broken entry, reads Full."""
    pg, errors = page
    out = pg.evaluate("""() => {
        const app = window.app;
        const of = app._binderChoicesOf({ mode: 'simple', sides: { power: true, data: true } });
        const back = app._binderStoredChoices({ mode: 'simple' });
        const old = app._binderStoredChoices({ palette: 'colour' });
        const bad = app._binderStoredChoices({ mode: 'tiny' });
        const was = app.project.binder;
        app.project.binder = { ...(was || {}), sheets: { ...of } };
        app.openExportModal('binder');
        const picked = document.getElementById('export-binder-mode-simple').checked;
        const read = app.readBinderOptions().mode;
        document.getElementById('export-binder-mode-full').click();
        const after = app.readBinderOptions().mode;
        document.getElementById('export-cancel').click();
        app.project.binder = was;
        return { of: of.mode, back: back.mode, old: old.mode, bad: bad.mode, picked, read, after };
    }""")
    assert out == {'of': 'simple', 'back': 'simple', 'old': 'full', 'bad': 'full',
                   'picked': True, 'read': 'simple', 'after': 'full'}, out
    assert errors == []


def test_the_wiring_tick_works_in_simple(page):
    """The owner, 2026-12-02: "wiring is an option so it needs to be
    tickable". In Simple the Wiring checkbox is never grayed or disabled: it
    unchecks and checks as in Full, the set reads it, and its one tooltip
    says what it does in Simple too."""
    pg, errors = page
    out = pg.evaluate("""() => {
        const app = window.app;
        app.openExportModal('binder');
        const box = document.getElementById('export-binder-wiring');
        const label = document.getElementById('export-binder-wiring-label');
        const state = () => ({ disabled: box.disabled, checked: box.checked, opacity: label.style.opacity,
                               tip: label.getAttribute('data-tooltip') });
        const full0 = state();
        document.getElementById('export-binder-mode-simple').click();
        if (!box.checked) box.click();
        const simple = state();
        // (the Maps checkbox comes on with the last of the two off)
        box.click();
        const off = { ...state(), opts: (({ mode, wiring }) => ({ mode, wiring }))(app.readBinderOptions()) };
        box.click();
        const on = { ...state(), wiring: app.readBinderOptions().wiring };
        document.getElementById('export-binder-mode-full').click();
        const full = state();
        if (box.checked !== full0.checked) box.click();
        document.getElementById('export-cancel').click();
        return { full0, simple, off, on, full };
    }""")
    simple, off, on = out['simple'], out['off'], out['on']
    assert simple['disabled'] is False and simple['opacity'] == '' and simple['checked'] is True, out
    assert simple['tip'] == out['full0']['tip'], out
    assert "In Simple, each screen's Power and Data wiring drawings" in simple['tip'], simple['tip']
    assert not re.search('[–—]', simple['tip']), simple['tip']
    assert off['checked'] is False and off['opts'] == {'mode': 'simple', 'wiring': False}, out
    assert on['checked'] is True and on['wiring'] is True, out
    assert out['full']['disabled'] is False and out['full']['tip'] == out['full0']['tip'], out
    assert errors == []


# Each simple-set screen sheet: its plan entry, what its drawing was (the
# log's simple.drew), whether the sheet laid a map (log.map) or a wiring
# drawing (log.wiring), the overlays its log line names, and its texts.
SIMPLE_DREW_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const out = [];
    plan.forEach((p, i) => {
        if (!['power', 'data', 'wiring'].includes(p.kind)) return;
        const r = app.renderBinderPage(opts, i);
        out.push({ number: p.number, kind: p.kind, title: p.sheetTitle, layout: p.layout,
                   drew: r.simple ? r.simple.drew : null, map: !!r.map,
                   wiring: !!(r.wiring && r.wiring.halves && r.wiring.halves.length),
                   overlays: r.overlays ? r.overlays.overlays.map(o => o.kind) : [],
                   texts: r.texts });
    });
    return { plan: plan.map(p => [p.number, p.kind, p.sheetTitle, p.layout]), sheets: out };
}"""


def test_a_simple_binder_without_wiring_draws_the_maps(page):
    """The owner, 2026-12-02: with Wiring unchecked the simple sheets "show
    the data like it already does without wiring". Each screen's simple
    Power and Data sheet draws the screen's map, as the Full map sheet does
    (cabinets, circuit or port numbers, rulers; no wiring drawing), and the
    log says which it drew. Checked, it is the wiring drawing as before. The
    page count, the sheet numbers and every other sheet are the same either
    way; the map sheets are named as the Full ones are."""
    pg, errors = page
    _walls(pg)
    on = pg.evaluate(SIMPLE_DREW_JS, _simple(sheet='tabloid', wiring=True))
    off = pg.evaluate(SIMPLE_DREW_JS, _simple(sheet='tabloid', wiring=False))
    # every sheet but the screens' own is the same, its number too
    same = [p for p in on['plan'] if p[1] not in ('power', 'data', 'wiring')]
    assert same == [p for p in off['plan'] if p[1] not in ('power', 'data', 'wiring')], (on['plan'], off['plan'])
    assert len(on['plan']) == len(off['plan']), (on['plan'], off['plan'])
    # checked: the wiring drawings
    drawn = [s for s in on['sheets'] if s['layout'] == 'simple']
    assert drawn and all(s['kind'] == 'wiring' and s['drew'] == 'wiring' and s['wiring'] for s in drawn), drawn
    # unchecked: the maps, sheet for sheet, named as the Full map sheets
    maps = [s for s in off['sheets'] if s['layout'] == 'simple']
    assert len(maps) == len(drawn), (len(maps), len(drawn))
    for w, m in zip(drawn, maps):
        assert m['drew'] == 'map' and m['map'] and not m['wiring'], m
        assert m['title'] == w['title'].replace(' WIRING · ', ' · '), (w['title'], m['title'])
        assert m['kind'] == ('power' if ' · POWER · ' in m['title'] else 'data'), m
        assert 'cabinets' in m['overlays'] and 'rulers' in m['overlays'], (m['title'], m['overlays'])
        assert not HEADS & set(m['texts']), m['title']
    assert errors == []


def test_a_simple_map_stays_on_its_sheet_and_clear_of_its_lines(page):
    """With Wiring unchecked, each simple sheet's map keeps to the drawing
    area and never runs under the lines that go with it, at letter, A4 and
    tabloid."""
    pg, errors = page
    _walls(pg)
    bad = []
    for sheet in ('letter', 'a4', 'tabloid'):
        report = pg.evaluate(BOUNDS_JS, [_simple(sheet=sheet, wiring=False), TOL])
        assert not any(s['kind'] == 'wiring' for s in report), sheet
        bad += ['%s: %s' % (sheet, line) for line in _offenders(report)]
        out = pg.evaluate(OVERLAP_JS, _simple(sheet=sheet, wiring=False))
        maps = [s for s in out['sheets'] if any(i['what'] == 'map' for i in s['ink'])]
        assert maps, (sheet, out['plan'])
        for s in out['sheets']:
            hit = [(i['what'], t) for i in s['ink'] for t in s['strips'] if _hits(i, t)]
            assert not hit, (sheet, s['title'], hit[:5])
    assert not bad, '\n' + '\n'.join(bad)
    assert errors == []


def test_the_export_logs_its_mode_and_sheets_by_kind(page):
    """export_binder_start says Full or Simple and how many sheets of each
    kind it sends; export_binder_done says what it printed, sheet by sheet
    (2026-11-19 logging audit, phase 2)."""
    pg, errors = page
    _walls(pg)
    out = pg.evaluate("""async () => {
        const app = window.app;
        const sent = [];
        const beacon = navigator.sendBeacon;
        navigator.sendBeacon = (url, blob) => { blob.text().then(t => sent.push(JSON.parse(t))); return true; };
        const f = window.fetch;
        window.fetch = (url, init) => String(url).includes('/api/export/pdf-from-pages')
            ? Promise.resolve(new Response(new Blob(['%PDF']), { status: 200 })) : f(url, init);
        const save = app.saveBlobWithPicker;
        app.saveBlobWithPicker = async () => true;
        app.openExportModal('binder');
        document.getElementById('export-binder-mode-simple').click();
        const maps = document.getElementById('export-binder-simpleMaps');
        if (maps.checked) maps.click();
        try { await app.exportBinder('x'); } finally {
            navigator.sendBeacon = beacon; window.fetch = f; app.saveBlobWithPicker = save;
            document.getElementById('export-binder-mode-full').click();
            document.getElementById('export-cancel').click();
        }
        await new Promise(r => setTimeout(r, 300));
        const start = sent.find(s => s.action === 'export_binder_start');
        const done = sent.find(s => s.action === 'export_binder_done');
        return start ? Object.assign({}, start.details, { done: done ? done.details : null }) : null;
    }""")
    assert out and out['mode'] == 'simple' and out['draws'] == {'maps': False, 'wiring': True}, out
    assert out['kinds'].get('wiring', 0) >= 8 and 'power' not in out['kinds'] and 'data' not in out['kinds'], out
    assert sum(out['kinds'].values()) == out['pages'], out
    done = out['done']
    assert done and done['pages'] == out['pages'] and done['bytes'] == 4 and done['ms'] >= 0, done
    assert len(done['sheets']) == min(40, out['pages']) and done['sheets'][0]['kind'], done
    assert all('kind' in s and 'title' in s for s in done['sheets']), done
    assert 'data:image' not in str(done)
    assert done['_msg'].startswith(f"Binder saved: {out['pages']} pages"), done['_msg']
    assert errors == []


# Every simple sheet's drawing as laid on the sheet: the wiring drawing's
# boxes, discs, the runs' segments and the wall (or the map), the lines that
# go with it, and its texts.
OVERLAP_JS = r"""(opts) => {
    const app = window.app;
    const plan = app.planBinder(opts);
    const out = [];
    plan.forEach((p, i) => {
        if (p.layout !== 'simple') return;
        const r = app.renderBinderPage(opts, i);
        const s = r.simple || {};
        const ink = [];
        const half = r.wiring && r.wiring.halves && r.wiring.halves[0];
        if (half) {
            for (const b of half.blocks || []) ink.push({ what: 'box ' + b.title, x: b.x, y: b.y, w: b.w, h: b.h });
            for (const d of half.discs || []) ink.push({ what: 'disc ' + d.text, x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r });
            for (const run of half.runs || []) {
                for (let k = 1; k < run.points.length; k++) {
                    const [a, b] = [run.points[k - 1], run.points[k]];
                    ink.push({ what: 'run ' + run.from, x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]),
                               w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
                }
            }
            if (half.map) ink.push({ what: 'wall', x: half.map.x, y: half.map.y, w: half.map.w, h: half.map.h });
        }
        if (s.drawing) ink.push({ what: 'map', ...s.drawing });
        out.push({ title: plan[i].sheetTitle, ink, strips: s.strips || [], texts: r.texts });
    });
    return { sheets: out, plan: plan.map(p => [p.number, p.kind, p.sheetTitle]) };
}"""


def _hits(a, b, pad=0.5):
    return (a['x'] < b['x'] + b['w'] - pad and b['x'] < a['x'] + a['w'] - pad
            and a['y'] < b['y'] + b['h'] - pad and b['y'] < a['y'] + a['h'] - pad)


def test_a_wall_of_eight_boxes_draws_every_one(page):
    """A 30 x 7 data wall over eight breakout boxes, two rows a side: the
    wiring layout needs the height of its box rows and the corridors between
    them, and the PORTS tables were laid over its lower boxes and their
    runs, the bottom box cut. The drawing has the whole sheet now: all eight
    boxes on it, at letter, A4 and tabloid, and no table."""
    pg, errors = page
    pg.evaluate(EIGHT_BOXES_JS, [30, 2])
    pg.wait_for_timeout(600)
    for sheet in ('letter', 'a4', 'tabloid'):
        out = pg.evaluate(OVERLAP_JS, _simple(sheet=sheet, pull=False, hardware=False))
        assert out['sheets'], (sheet, out['plan'])
        data = [s for s in out['sheets'] if 'DATA WIRING' in s['title']]
        assert data and any(len([b for b in s['ink'] if b['what'].startswith('box ')]) == 8 for s in data), \
            (sheet, [len(s['ink']) for s in data])
        for s in out['sheets']:
            bad = [(i['what'], t) for i in s['ink'] for t in s['strips'] if _hits(i, t)]
            assert not bad and not HEADS & set(s['texts']), (sheet, s['title'], bad[:5])
    assert errors == []


@pytest.mark.parametrize('show', ['walls', 'nine'])
def test_nothing_on_a_simple_sheet_runs_out_of_the_drawing_area(page, show):
    """Every simple sheet - and every other sheet of the simple set - on
    every paper size, the title block on and off: not one mark past the
    drawing area's edge."""
    pg, errors = page
    if show == 'walls':
        _walls(pg)
    else:
        out = pg.evaluate(NINE_JS)
        assert out['layers'] == 9, out
    bad = []
    for sheet in ('letter', 'tabloid', 'archc', 'archd', 'a4', 'a3'):
        for tb in (True, False):
            report = pg.evaluate(BOUNDS_JS, [_simple(sheet=sheet, titleBlock=tb), TOL])
            assert any(s['kind'] == 'wiring' for s in report), (sheet, tb)
            bad += ['%s %s: %s' % (sheet, 'block' if tb else 'no block', line) for line in _offenders(report)]
    assert not bad, '\n' + '\n'.join(bad)
    assert errors == []

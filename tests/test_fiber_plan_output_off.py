"""An output taken off a run that still reaches its box ("Just this jump" on
the first leg, on the Fiber Plan tab) is a record among the plan's `ends`,
`{out: "open:<output>", cable, strands}`. Every reader of a run reads it: no
output is on that end of the fiber, and the rest of the run stands.

  - the phone page: "No output on it" at the first leg's processor end, and
    nothing to check there;
  - the Strands window, the binder's connection rows, its fiber drawings and
    run sheets: the run starts at its fiber, the output reads "not used";
  - the pull list: the same cables and barrels;
  - Save and Open, undo and redo;
  - the record follows its run, and goes when the box is unpatched or the
    output is on a fiber again.

Run: <venv python> scripts/run_tests.py --files tests/test_fiber_plan_output_off.py
"""
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'src'))
sys.path.insert(0, HERE)

from test_fiber_plan_readers import _cards, _ok, _plan, _two_barrel_show  # noqa: E402


# ---- the server's readers ---------------------------------------------------

def _off_show(client):
    """The two-barrel show, S1's trunk A off its run: HOME 3 and 4."""
    ids = _two_barrel_show(client)
    card = _ok(client.get('/api/processors'))['processors'][-1]['slots'][0]['card']['id']
    ids['out'] = f"{ids['pid']}:{card}:0"
    ids['off'] = {'out': f"open:{ids['out']}", 'cable': ids['home'], 'strands': [3, 4]}
    row = _cards(client)['HOME']['rows'][0]
    _ok(client.put(row['url'], json={'end': 'processor', 'patched': True, 'leg': 0, 'cable': ids['home'], 'strands': [3, 4]}))
    ids['before'] = _cards(client)
    _ok(client.put('/api/project/fiber-plan', json={'ends': [ids['off']]}))
    return ids


def _link(client, ids, body):
    return client.put(f"/api/processors/{ids['pid']}/cvts/{ids['xds'][0]}/fiber-links/p1", json=body)


def test_the_phone_page_says_no_output_is_on_it(client):
    ids = _off_show(client)
    assert _plan(client)['ends'] == [ids['off']]
    was, now = ids['before'], _cards(client)
    home, = now['HOME']['rows']
    assert home['at']['processor']['to'] == 'No output on it'
    assert 'S1' not in json.dumps(home['at'])
    assert home['checks'] == {'processor': False, 'breakout': True}
    # it was checked off there: nothing is plugged in, so it no longer is
    assert was['HOME']['rows'][0]['patched']['processor'] is True
    assert home['patched'] == {'processor': False, 'breakout': False}
    # its other end and the legs past it are as they were
    assert home['at']['breakout'] == was['HOME']['rows'][0]['at']['breakout']
    for name in ('MID RUN', 'TAIL'):
        a, b = was[name]['rows'][0], now[name]['rows'][0]
        assert (a['strands'], a['checks'], a['patched'], a['at']) == (b['strands'], b['checks'], b['patched'], b['at'])


def test_the_record_follows_its_run(client):
    ids = _off_show(client)
    # the run moves to other strands of HOME at its barrel
    moved = [dict(ids['barrels'][0], fromStrands=[5, 6]), *ids['barrels'][1:]]
    _ok(client.put('/api/project/fiber-plan', json={'barrels': moved}))
    assert _plan(client)['ends'] == [dict(ids['off'], strands=[5, 6])]
    # one strand of a pair, once the box runs BiDi, keeps the record on it
    _ok(_link(client, ids, {'cable': ids['tail'], 'strands': [1, 2]}))
    assert _plan(client)['ends'][0]['out'] == ids['off']['out']


def test_the_record_goes_with_what_it_says(client):
    ids = _off_show(client)
    # the output on a fiber again, wherever that is
    end = {'out': ids['out'], 'cable': ids['home'], 'strands': [11, 12]}
    _ok(client.put('/api/project/fiber-plan', json={'ends': [ids['off'], end]}))
    assert _plan(client)['ends'] == [end]
    # another output is never on the strands it is said to be off
    other = {'out': ids['out'][:-1] + '1', 'cable': ids['home'], 'strands': [3, 4]}
    assert client.put('/api/project/fiber-plan', json={'ends': [ids['off'], other]}).status_code == 400
    # its box unpatched: there is no run it could be off
    _ok(client.put('/api/project/fiber-plan', json={'ends': [ids['off']]}))
    _ok(_link(client, ids, {'cable': None}))
    assert _plan(client).get('ends', []) == []


def test_a_file_with_a_stale_record_opens_without_it(client):
    ids = _off_show(client)
    project = _ok(client.get('/api/project'))
    _ok(client.put('/api/project', json=project))
    assert _plan(client)['ends'] == [ids['off']], 'saved and opened, it stands'
    project['fiberPlan']['ends'].append({'out': f"open:{ids['pid']}:gone:7", 'cable': ids['home'], 'strands': [11, 12]})
    _ok(client.put('/api/project', json=project))
    assert _plan(client)['ends'] == [ids['off']]


# ---- the page's readers -----------------------------------------------------

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_binder_fiber_drawings import PAGES_JS, _opts  # noqa: E402
from test_fiber_plan_hand_patching import _dot, _drag, _menu, _moved, _at, _on_wire, _outputs, _patched, page, show  # noqa: E402,F401
from test_fiber_plan_tab import _links, _quiet, _redo, _steps, _undo  # noqa: E402
from test_fiber_plan_tab import _plan as _page_plan  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


READ_JS = """(ids) => {
    const a = window.app, proc = a.project.processors.find(p => p.id === ids.procs[0].id);
    const link = proc.slots[0].card.cvts.find(b => b.id === ids.procs[0].box).fiberLinks.p1;
    return {
        off: a.fiberOutputOff(link),
        rows: (a._processorsResolved || []).filter(p => p.id === ids.procs[0].id).flatMap(p => a._bFiberConnectionRows(p, a._bProcessorTitle(p))).map(r => ({cells: r.cells, off: !!r.off, parts: ((r.parts || {})[2] || []).map(x => x.text)})),
        facts: a.binderFiberPage(),
        pull: (a.buildPullSheet().totals || []).map(r => [r.type, r.length, r.qty]),
        fiberPull: a.buildPullSheet().fiber || null,
        strands: (a.openStrands(ids.home), [...document.querySelectorAll('#strands-modal .strands-row')].map(r => [r.dataset.strands,
            [...r.querySelectorAll('.strands-cell, .strands-input')].map(c => c.textContent)])),
    };
}"""


def _read(page, ids):
    got = page.evaluate(READ_JS, ids)
    page.evaluate("() => window.app.closeStrands()")
    return got


def _words(page):
    """{sheet title: its words} of the binder's fiber pages."""
    return {p['title']: [str(o['text']) for o in p['ops'] if o['op'] == 'text']
            for p in page.evaluate(PAGES_JS, _opts(sheet='tabloid'))}


def _cut(page, ids):
    before = _steps(page)
    _menu(page, *_on_wire(page, 'out', ids['home'], 1), 'Just this jump')
    _patched(page, before)
    off = {'out': f"open:{ids['out_a']}", 'cable': ids['home'], 'strands': [1, 2]}
    assert _page_plan(page)['ends'] == [off]
    return off


def test_the_strands_window_and_the_binder_read_a_run_with_its_output_off(page, show):
    ids = show
    was, paper = _read(page, ids), _words(page)
    assert was['off'] is False and was['strands'][0][1][0] == 'SX A Trunk A'
    first = was['rows'][0]
    assert first['cells'][0] == 'trunk A' and first['parts'] == ['1 Blue', '2 Orange']
    _cut(page, ids)
    now = _read(page, ids)
    assert now['off'] is True
    # the Strands window: nothing on the fiber's first end, its far end as it was
    assert now['strands'] == [['1,2', ['no output on it', *was['strands'][0][1][1:]]], *was['strands'][1:]]
    # the binder: the output is not used, and the run reads from its fiber on
    assert now['rows'][0]['cells'] == ['trunk A', 'not used', '', '', '']
    assert now['rows'][1] == {'cells': ['', first['cells'][1], '', *first['cells'][3:]], 'off': True, 'parts': []}
    assert now['rows'][2:] == was['rows'][1:]
    # the strand maps: no processor on HOME's two, all else the same
    for a, b in zip(was['facts']['cables'], now['facts']['cables']):
        for s, n in zip(a.pop('strands'), b.pop('strands')):
            if a['id'] == ids['home'] and s['n'] in (1, 2):
                assert (s.pop('processor'), s.pop('output')) == ('SX A', 'Trunk A')
                assert (n.pop('processor'), n.pop('output')) == ('', '')
            assert s == n
        assert a == b
    # the same cables and barrels to pull
    assert now['pull'] == was['pull']
    # the run's sheet names what is still on the run: no processor is
    after = _words(page)
    named, bare = 'Fiber run · SX A to XD A', 'Fiber run · XD A'
    assert named in paper and list(after) == [bare if k == named else k for k in paper]
    # (its screen is called FEED SX A)
    assert 'SX A' in paper[named] and not [w for w in after[bare] if w.replace('FEED SX A', '').count('SX')]
    assert any('XD A' in w for w in after[bare]) and any('HOME' in w for w in after[bare])
    assert any(w.startswith('No output is on this run') for w in after[bare])
    maps = next(k for k in paper if k.startswith('Fiber strands'))
    assert {k: v for k, v in after.items() if k not in (maps, bare)} == {k: v for k, v in paper.items() if k not in (maps, named)}
    # and so does the plan's own panel for that link
    page.evaluate("(id) => { window.app._fpState().selected = {kind: 'link', id}; window.app._fpRender(); }", ids['in_a'])
    panel = page.locator('.fp-insp-body').inner_text()
    assert 'No output on it' in panel and 'SX A' not in panel
    assert _links(page)[ids['procs'][0]['box']]['p1'] == {'cable': ids['runA'], 'strands': [1, 2]}


def test_an_output_off_its_run_is_undone_saved_and_opened(page, show):
    ids = show
    plan0, legs0, at0 = _page_plan(page), _outputs(page), _at(page)
    off = _cut(page, ids)
    assert _outputs(page) == {}
    _undo(page)
    assert _moved(at0, _at(page)) == {}          # (_at waits for the tab to draw it)
    assert (_page_plan(page), _outputs(page)) == (plan0, legs0)
    _redo(page)
    assert _moved(at0, _at(page)) == {}
    assert _page_plan(page)['ends'] == [off] and _outputs(page) == {}
    # saved, the page opened anew, the show opened from the file
    page.evaluate("""async () => { const p = JSON.parse(JSON.stringify(window.app.project));
        await fetch('/api/project', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(p)});
        window.app.project = await fetch('/api/project').then(r => r.json());
        await window.app.refreshProcessors(); window.app._fpRender(); }""")
    assert _page_plan(page)['ends'] == [off] and _outputs(page) == {}
    assert _moved(at0, _at(page)) == {}
    # the box moved to another of its fiber's strands: the record goes along
    page.evaluate("""async ([p, b, cable]) => { await fetch(`/api/processors/${p}/cvts/${b}/fiber-links/p1`, {method: 'PUT',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify({cable, strands: [3, 4]})});
        window.app.project = await fetch('/api/project').then(r => r.json());
        await window.app.refreshProcessors(); window.app._fpRender(); }""", [ids['procs'][0]['id'], ids['procs'][0]['box'], ids['runA']])
    assert _page_plan(page)['ends'] == [{**off, 'cable': ids['runA'], 'strands': [3, 4]}]
    assert _outputs(page) == {}


def test_the_output_dropped_back_on_is_on_it_again(page, show):
    ids = show
    _cut(page, ids)
    before = _steps(page)
    _drag(page, _dot(page, ids['out_a']), _dot(page, f"cab:{ids['home']}:l:0"))
    _patched(page, before)
    assert _page_plan(page)['ends'] == [{'out': ids['out_a'], 'cable': ids['home'], 'strands': [1, 2]}]
    assert _outputs(page) == {ids['out_a']: [ids['home'], [1, 2]]}


def _run_names(page):
    return [t for t in _words(page) if t.startswith('Fiber run ·')]


def test_a_run_sheet_is_named_by_what_is_wired(page, show):
    """Leg by leg: the output lifted, dropped back on, let go on another
    fiber, and the box taken off. No sheet names a processor or a box that
    is not on its run, and none has a dash or a blank for a name."""
    ids = show
    assert _run_names(page) == ['Fiber run · SX A to XD A']
    _cut(page, ids)
    assert _run_names(page) == ['Fiber run · XD A']
    before = _steps(page)
    _drag(page, _dot(page, ids['out_a']), _dot(page, f"cab:{ids['home']}:l:0"))
    _patched(page, before)
    assert _run_names(page) == ['Fiber run · SX A to XD A']
    # its output on RUN B, which is on no run: the box's run is without it
    page.evaluate("""async ([o, c]) => { await window.app._fpSaveEnds([{out: o, cable: c, strands: [1, 2]}], 'Patch Output to Fiber'); window.app._fpRender(); }""", [ids['out_a'], ids['runB']])
    _quiet(page)
    assert _run_names(page) == ['Fiber run · XD A']
    _undo(page)
    _quiet(page)
    assert _run_names(page) == ['Fiber run · SX A to XD A']
    # the box off it: no run to a box, so no sheet
    before = _steps(page)
    _menu(page, *_on_wire(page, 'box', ids['runA'], 1), 'Just this jump')
    _patched(page, before)
    assert _run_names(page) == []

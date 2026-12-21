"""An older planner's fiber plan saved under `fiberPlan` is brought into
the show, once.

A show saved by an older fiber planner carries a second copy of its fiber
under `fiberPlan` (locations, cables, channels). On open (PUT /api/project)
its trunks become the show's fiber cables, its barrels the Fiber Plan's
barrel records (a signal's own legs), its bad strands the cables'
badStrands, and the old copy goes: `fiberPlan` is the Fiber Plan tab's
record from then on. The note rides the answer once (`_fiber_plan_notice`)
and the log; whatever did not come in as planned is named in it, never lost
quietly. A Fiber Plan record (barrels, ends, autoPatch) is never touched.

tests/data/fiber_plan_show.json is a made-up show in the plan's own format:
a processor at Video World with one box on a TAC 4 to the Upstage Wall
(link p1 in the show, p2 only in the plan), a trunk from Video World to Mid
Truss barreled onto that TAC 4, an SDI signal to a locked screen, a
channel colliding with a strand a box link takes, a line to a box the show
does not have, a bad strand, and two places the show has no beach for.

Run:
    "<venv python>" scripts/run_tests.py --files tests/test_fiber_plan_import.py
"""

import copy
import glob
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'src'))

import processor_catalog as catalog  # noqa: E402
import routes_project  # noqa: E402
from conftest import replaces_show  # noqa: E402

FIXTURE = os.path.join(HERE, 'data', 'fiber_plan_show.json')


def _show():
    with open(FIXTURE, encoding='utf-8') as fh:
        return json.load(fh)


def _open(client, show):
    resp = client.put('/api/project', json=show)
    assert resp.status_code == 200, resp.get_data(as_text=True)[:400]
    return resp.get_json()


def _box(project, box_id='cvt2'):
    for proc in project['processors']:
        for slot in proc['slots']:
            for box in (slot.get('card') or {}).get('cvts') or []:
                if box['id'] == box_id:
                    return box
    return None


def _cable(project, name):
    return next(c for c in project['fiberCables'] if c.get('name') == name)


def _signal(project, name):
    return next(s for s in project['fiberSignals'] if s['name'] == name)


def _beach_id(project, name):
    return next(b['id'] for b in project['beaches'] if b['name'] == name)


# ── what comes in ────────────────────────────────────────────────────────

def _legs(project, link):
    return catalog.fiber_link_legs(link, catalog.FiberLegIndex(project))


def test_the_plan_comes_in_as_the_shows_own_fiber(client):
    got = _open(client, _show())
    # the older copy is gone: fiberPlan is the Fiber Plan's own record now
    assert not catalog.fiber_plan_is_old(got['fiberPlan'])
    project = client.get('/api/project').get_json()
    assert set(project['fiberPlan']) == {'barrels', 'patched'}

    # beaches: the two the show had, and one made for each place it lacked
    # (one with no beach of its own, one whose beach is gone)
    names = [b['name'] for b in project['beaches']]
    assert names == ['Video World', 'Mid Truss', 'FOH Riser', 'Camera Shed']
    vw, mid = _beach_id(project, 'Video World'), _beach_id(project, 'Mid Truss')
    foh, shed = _beach_id(project, 'FOH Riser'), _beach_id(project, 'Camera Shed')

    # cables: the TAC 4 the box link rides is the show's own, the rest made
    assert [c['name'] for c in project['fiberCables']] == [
        'TAC 4 Wall', 'Video World → Mid Truss', 'Video World → Side Screen',
        'FOH Riser → Camera Shed']
    wall = _cable(project, 'TAC 4 Wall')
    assert wall['id'] == 'fib3' and wall['strands'] == 4
    # the show had no ends or mode for it: the plan's fill them in, its own
    # name stays, and its plugs stay single (the tray's default)
    assert wall['connector'] == 'LC duplex' and wall['mode'] == 'single'
    assert 'duplex' not in wall
    trunk = _cable(project, 'Video World → Mid Truss')
    assert trunk['kind'] == 'tac' and trunk['strands'] == 24
    assert trunk['connector'] == 'ST' and trunk['ft'] == 300
    assert trunk['mode'] == 'single'
    assert trunk['badStrands'] == [5]
    # a run takes it, so its ends are the runs' to say
    assert 'fromBeachId' not in trunk and 'toBeachId' not in trunk
    side = _cable(project, 'Video World → Side Screen')
    assert side['mode'] == 'multi' and side['connector'] == 'LC duplex'
    assert side['ft'] == pytest.approx(328.1)          # 100 m in a feet show
    spare = _cable(project, 'FOH Riser → Camera Shed')
    # no run takes it: it says where it is laid
    assert spare['fromBeachId'] == foh and spare['toBeachId'] == shed

    # the box links: p1 kept on the show's own strands, the trunk before its
    # barrel at Mid Truss; p2, only in the plan, made the same way. The
    # link stores its box leg; the leg before it is the Fiber Plan's barrel
    links = _box(project)['fiberLinks']
    assert links['p1'] == {'cable': 'fib3', 'strands': [1, 2]}
    assert links['p2'] == {'cable': 'fib3', 'strands': [3, 4],
                           'patched': {'processor': False, 'breakout': True}}
    assert project['fiberPlan']['barrels'] == [
        {'id': 'bar1', 'from': trunk['id'], 'to': 'fib3', 'beachId': mid,
         'fromStrands': [1, 2]},
        {'id': 'bar2', 'from': trunk['id'], 'to': 'fib3', 'beachId': mid,
         'fromStrands': [3, 4], 'toStart': 3}]
    # the plan's check at the trunk's processor end is the Fiber Plan's
    assert project['fiberPlan']['patched'] == {trunk['id']: {'processor': [1, 2]}}
    p1 = _legs(project, links['p1'])
    assert p1[0] == {'cable': trunk['id'], 'strands': [1, 2], 'at': mid, 'barrels': ['bar1'],
                     'patched': {'processor': True, 'breakout': False}}
    assert _legs(project, links['p2'])[0] == {
        'cable': trunk['id'], 'strands': [3, 4], 'at': mid, 'barrels': ['bar2']}
    assert 'via' not in links['p1'] and 'via' not in links['p2']

    # signals: the SDI from the switcher (the sending end) to the locked
    # screen; the colliding one kept with no fiber; the line to a box the
    # show does not have kept as an LED signal on its strands
    feed = _signal(project, 'Program Feed')
    assert feed['type'] == 'sdi' and 'count' not in feed
    assert feed['from'] == {'place': vw, 'device': 'Switcher', 'port': 'PGM 1'}
    assert feed['to'] == {'place': 'screen:2', 'device': 'Side Screen receiver'}
    assert feed['legs'] == [{'cable': side['id'], 'strands': [1]}]
    back = _signal(project, 'Confidence Return')
    assert back['legs'] == []
    assert back['from']['place'] == vw and back['to']['place'] == mid
    lost_box = _signal(project, 'OPT 3 → CVT B')
    assert lost_box['type'] == 'led'
    assert lost_box['legs'] == [{'cable': trunk['id'], 'strands': [7, 8]}]
    assert [s['id'] for s in project['fiberSignals']] == ['sig7', 'sig8', 'sig9']

    # the barrels at Mid Truss: two records, ST to LC duplex, a hybrid
    # barrel a strand (fiber_barrel_count), four to pull
    barrels = client.get('/api/fiber-signals').get_json()['barrels']
    assert [(b['at'], len(b['barrels'])) for b in barrels] == [(mid, 2)]
    assert [(r['type'], r['per'], r['qty']) for r in barrels[0]['barrels']] == [
        ('ST / LC duplex hybrid', 'strand', 2)] * 2
    assert [r['qty'] for r in catalog.fiber_barrel_totals(project)] == [4]

    # the show holds to its own rules as it stands
    assert catalog.settle_fiber(copy.deepcopy(project)) is False


def test_the_note_says_what_came_in_and_what_did_not(client):
    got = _open(client, _show())
    note = got['_fiber_plan_notice']
    assert note['counts'] == {
        'cablesMade': 3, 'cablesKept': 1, 'linksMade': 1,
        'runsWithBarrels': 2, 'signals': 3, 'signalsWithoutFiber': 1,
        'badStrands': 1, 'beachesMade': ['FOH Riser', 'Camera Shed']}
    assert note['text'] == (
        'The fiber plan saved with this show is now part of its fiber '
        '(3 new cables, 1 new box link, 2 runs over barrels, 3 signals, '
        '1 bad strand, 2 new beaches), so there is one copy. Save the show '
        'to keep it.')
    problems = note['problems']
    assert len(problems) == 2, problems
    # the colliding channel: named, with the run that holds its strand
    assert problems[0].startswith('OPT 3 → CVT B: the plan runs it to a box link')
    assert problems[1].startswith('Confidence Return is a signal with no fiber yet:')
    assert '1 Blue is already used by' in problems[1]
    # what the page shows reads plainly: no dashes, never "loop"
    for text in [note['text']] + problems:
        assert '\u2014' not in text and '\u2013' not in text
        assert 'loop' not in text.lower()
    # the note is the answer's alone, never stored on the show
    assert '_fiber_plan_notice' not in client.get('/api/project').get_json()


def test_the_open_logs_what_came_in(client, monkeypatch):
    seen = []
    monkeypatch.setattr(routes_project, 'log_event',
                        lambda action, details=None, **kw: seen.append((action, details, kw)))
    _open(client, _show())
    lines = [(d, kw) for a, d, kw in seen if a == 'fiber_plan_imported']
    assert len(lines) == 1
    details, kw = lines[0]
    assert details['counts']['runsWithBarrels'] == 2
    assert len(details['problems']) == 2 and details['failed'] is False
    assert kw['level'] == 'warn' and kw['area'] == 'data'
    assert 'Confidence Return' in kw['msg']


def test_a_second_open_changes_nothing(client):
    first = _open(client, _show())
    first.pop('_fiber_plan_notice')
    again = _open(client, copy.deepcopy(first))
    assert '_fiber_plan_notice' not in again
    again.pop('_migration_notice', None)
    first.pop('_migration_notice', None)
    assert json.dumps(again, sort_keys=True) == json.dumps(first, sort_keys=True)
    # and the pass itself finds nothing to do
    project = copy.deepcopy(first)
    assert catalog.migrate_fiber_plan(project) is None
    assert project == first


def test_a_show_without_the_key_is_untouched_byte_for_byte():
    show = _show()
    show.pop('fiberPlan')
    text = json.dumps(show, sort_keys=False)
    assert catalog.migrate_fiber_plan(show) is None
    assert json.dumps(show, sort_keys=False) == text


def test_a_locked_screen_is_never_changed():
    show = _show()
    locked = next(l for l in show['layers'] if l.get('locked'))
    before = json.dumps(show['layers'], sort_keys=True)
    note = catalog.migrate_fiber_plan(show)
    assert note and not catalog.fiber_plan_is_old(show['fiberPlan'])
    assert json.dumps(show['layers'], sort_keys=True) == before
    # the signal still ends at it, by its place
    feed = next(s for s in show['fiberSignals'] if s['name'] == 'Program Feed')
    assert feed['to']['place'] == f"screen:{locked['id']}"


def test_a_colliding_channel_is_reported_not_lost():
    show = _show()
    note = catalog.migrate_fiber_plan(show)
    back = next(s for s in show['fiberSignals'] if s['name'] == 'Confidence Return')
    assert back['type'] == 'sdi' and back['legs'] == []
    assert back['from']['device'] == 'Switcher'
    assert back['to']['device'] == 'Confidence monitor'
    assert any(p.startswith('Confidence Return') for p in note['problems'])
    # the strand it wanted stays the box link's
    trunk = next(c for c in show['fiberCables'] if c['name'] == 'Video World → Mid Truss')
    taken = catalog.fiber_strands_taken(
        catalog.fiber_box_index(show['processors'], project=show), signals=show['fiberSignals'])
    assert taken[(trunk['id'], 1)] == ('cvt2', 'p1', 0)


def test_a_plan_that_cannot_be_brought_in_leaves_the_show_as_it_was(monkeypatch):
    show = _show()
    before = json.dumps(show, sort_keys=True)

    def broken(self, chains):
        raise RuntimeError('made to fail')
    monkeypatch.setattr(catalog._FiberPlanImport, '_cables', broken)
    note = catalog.migrate_fiber_plan(show)
    assert note['failed'] is True and note['problems']
    assert json.dumps(show, sort_keys=True) == before


def test_only_the_older_format_is_ever_brought_in():
    """Only a plan of locations, cables and channels is the older planner's:
    anything else under fiberPlan - the Fiber Plan's record, or something
    that is not a plan at all - is never touched or taken away."""
    for kept in ('not a plan',
                 {'barrels': [], 'ends': []},
                 {'autoPatch': {'on': True, 'mode': 'auto'}},
                 {'barrels': [{'id': 'bar1', 'from': 'fib3', 'to': None,
                               'beachId': None, 'fromStrands': [1]}],
                  'cables': []}):
        show = _show()
        show['fiberPlan'] = copy.deepcopy(kept)
        text = json.dumps(show, sort_keys=True)
        assert catalog.migrate_fiber_plan(show) is None
        assert json.dumps(show, sort_keys=True) == text


def test_the_page_shows_the_note_once_and_never_keeps_it():
    with open(os.path.join(ROOT, 'src', 'static', 'js', 'app-project-io.js'), encoding='utf-8') as fh:
        io = fh.read()
    assert 'data._fiber_plan_notice' in io
    assert 'delete this.project._fiber_plan_notice' in io
    with open(os.path.join(ROOT, 'src', 'static', 'js', 'app-screen-groups.js'), encoding='utf-8') as fh:
        assert 'delete repaired._fiber_plan_notice' in fh.read()


# ── the page: the real open path ─────────────────────────────────────────

OPEN_JS = replaces_show("""async (file) => {
    const app = window.app;
    document.querySelectorAll('#app-toast-host > *').forEach(t => t.remove());
    const ok = await app._openProjectData(file);
    const toasts = () => [...document.querySelectorAll('#app-toast-host > *')].map(t => t.textContent);
    for (let i = 0; i < 100 && !toasts().some(t => t.includes('fiber plan')); i++) {
        await new Promise(r => setTimeout(r, 50));
    }
    const saved = JSON.parse(app.serializeProjectForFile());
    const server = await (await fetch('/api/project')).json();
    return {
        ok, toasts: toasts(),
        onShow: Object.keys(app.project).filter(k => k === '_fiber_plan_notice'),
        inFile: Object.keys(saved).filter(k => k === '_fiber_plan_notice'),
        onServer: Object.keys(server).filter(k => k === '_fiber_plan_notice'),
        oldOnShow: !!(app.project.fiberPlan && 'channels' in app.project.fiberPlan),
        oldInFile: !!(saved.fiberPlan && 'channels' in saved.fiberPlan),
        barrels: ((server.fiberPlan || {}).barrels || []).length,
        history: JSON.stringify(app.history || []).includes('_fiber_plan_notice'),
        links: (server.processors[0].slots[0].card.cvts[0].fiberLinks || {}),
    };
}""")


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser, server_project_guard):
    context = pw_browser.new_context(viewport={'width': 1400, 'height': 900})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    for path in ('save-file', 'open-file', 'select-directory'):
        context.route(f'**/api/native-dialog/{path}', lambda route: route.fulfill(
            status=200, content_type='application/json',
            body=json.dumps({'ok': False, 'cancelled': True})))
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(e2e_server, wait_until='domcontentloaded')
    pg.wait_for_function("() => window.app && window.app._initialLoadComplete === true")
    yield pg, errors
    context.close()


def test_the_page_says_it_once_and_keeps_one_copy(page):
    pg, errors = page
    out = pg.evaluate(OPEN_JS, _show())
    assert out['ok'] is True, out
    said = [t for t in out['toasts'] if 'fiber plan' in t]
    assert len(said) == 1, out['toasts']
    assert said[0].startswith('The fiber plan saved with this show is now part of its fiber')
    assert 'Confidence Return is a signal with no fiber yet' in said[0]
    assert out['onShow'] == [] and out['inFile'] == [] and out['onServer'] == [], out
    assert out['oldOnShow'] is False and out['oldInFile'] is False, out
    assert out['history'] is False
    assert set(out['links']) == {'p1', 'p2'} and 'via' not in out['links']['p1'], out['links']
    assert out['barrels'] == 2, out
    # the file it saves opens again without a word
    again = pg.evaluate(OPEN_JS.replace('i < 100', 'i < 10'),
                        json.loads(pg.evaluate("() => window.app.serializeProjectForFile()")))
    assert not [t for t in again['toasts'] if 'fiber plan' in t], again['toasts']
    assert again['links'] == out['links']
    assert errors == []


# ── a real show (private, skipped where it is not) ───────────────────────

LOCAL = sorted(glob.glob(os.path.join(HERE, 'fixtures-local', 'live-show-*.json')))
LOCAL_PLANS = []
for _path in LOCAL:
    with open(_path, encoding='utf-8') as _fh:
        _text = _fh.read()
    if '"fiberPlan"' in _text and catalog.fiber_plan_is_old(json.loads(_text).get('fiberPlan')):
        LOCAL_PLANS.append(_path)


@pytest.mark.skipif(not LOCAL_PLANS, reason='no private show with a fiber plan here')
@pytest.mark.parametrize('path', LOCAL_PLANS, ids=[os.path.basename(p) for p in LOCAL_PLANS])
def test_a_private_show_brings_its_plan_in(client, path):
    with open(path, encoding='utf-8') as fh:
        show = json.load(fh)
    plan = show['fiberPlan']
    got = _open(client, show)
    note = got['_fiber_plan_notice']
    assert not note.get('failed'), note
    assert not catalog.fiber_plan_is_old(got.get('fiberPlan'))
    counts = note['counts']
    print(f"\n{os.path.basename(path)}: {json.dumps(counts)}"
          f"\n  problems: {len(note['problems'])}")
    for text in note['problems']:
        print('   -', text)
    # every plan cable is one of the show's, every tagged run is a box link
    assert counts['cablesMade'] + counts['cablesKept'] == len(plan['cables'])
    tagged = sum(1 for ch in plan['channels'] if ch.get('lrd'))
    with_barrels = sum(1 for ch in plan['channels']
                       if ch.get('lrd') and (ch.get('aJoin') or ch.get('bJoin')))
    assert counts['runsWithBarrels'] == with_barrels
    assert counts['linksMade'] <= tagged
    project = client.get('/api/project').get_json()
    assert catalog.settle_fiber(copy.deepcopy(project)) is False
    # a second open is the same show
    got.pop('_fiber_plan_notice')
    again = _open(client, copy.deepcopy(got))
    assert '_fiber_plan_notice' not in again

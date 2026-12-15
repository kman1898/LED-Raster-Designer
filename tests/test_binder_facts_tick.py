"""The binder export's Facts checkbox (owner, 2026-11-29: "Facts needs to be a
box we can uncheck on binder export").

- The Export dialog's Sheets row has a Facts checkbox, right after Overview.
  A new show, and a show whose stored choices were written before the
  check (no `facts` key), open with it as the Binder preference has it
  (binderFacts, owner 2026-11-30), checked by default.
- Checked, the binder prints its FACTS sheet right after the overview (and
  its CONTENTS); unchecked, it prints none, the CONTENTS has no line for it
  and the sheets after it number on with no hole.
- It is remembered per show with the other checkboxes: a whole-show export
  writes it to project.binder.sheets, the dialog opens on it again, and a
  new show starts from the preference. A show's own choice beats the
  preference. The pull sheet editor's Export Binder, which reads the
  dialog without opening it, prints as the show keeps it.
- Simple never prints the FACTS sheet (owner, 2026-11-30), the checkbox named
  on or off: the checkbox is hidden while Simple is picked and shown again in
  Full with the value it had. A single screen's export starts with Facts
  as the show keeps it, as it printed its FACTS sheet before the checkbox,
  and the checkbox applies there too.

Run locally (each session takes its own free port):
    python -m pytest tests/test_binder_facts_tick.py -n 4 --dist loadfile
"""

import json
import re

import pytest

from conftest import open_app  # noqa: E402

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from test_binder import SEED_JS  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1700, 'height': 950})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    # no real save dialog may pop on the machine running this
    body = json.dumps({'ok': False, 'cancelled': True})
    for name in ('save-file', 'open-file', 'select-directory'):
        context.route(f'**/api/native-dialog/{name}',
                      lambda route: route.fulfill(status=200, content_type='application/json', body=body))
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    open_app(pg, e2e_server)
    yield pg, errors
    context.close()


# The PDF route and the picker stubbed: the export runs whole, nothing is
# written to disk.
STUB_JS = """() => {
    const app = window.app;
    if (window.__binderStubbed) return;
    window.__binderStubbed = true;
    const realFetch = window.fetch;
    window.fetch = async (url, init) => {
        if (String(url).includes('/api/export/pdf-from-')) {
            return { ok: true, blob: async () => new Blob(['%PDF-fake'], {type: 'application/pdf'}) };
        }
        return realFetch(url, init);
    };
    app.saveBlobWithPicker = async () => {};
}"""

# The checkbox as the dialog shows it.
TICK_JS = """() => {
    const box = document.getElementById('export-binder-facts');
    const label = document.getElementById('export-binder-facts-label');
    const cover = document.getElementById('export-binder-cover').closest('label');
    return { checked: box.checked, shown: !!label && label.offsetParent !== null
                 && getComputedStyle(label).display !== 'none',
             text: label.textContent.trim(), afterOverview: cover.nextElementSibling === label,
             read: window.app.readBinderOptions().facts };
}"""

# The set the dialog asks for: each sheet's kind, number and title, and the
# overview's CONTENTS rows as it lists them.
PLAN_JS = """(patch) => {
    const app = window.app;
    const opts = { ...app.readBinderOptions(), ...(patch || {}) };
    const plan = app.planBinder(opts);
    const contents = app._bContentsRows(plan).map(r => r.cells.join(' '));
    // every text the overview and its CONTENTS sheets drew
    const texts = [];
    plan.forEach((p, i) => {
        if (p.kind === 'overview' || p.kind === 'contents') texts.push(...app.renderBinderPage(opts, i).texts);
    });
    return { plan: plan.map(p => [p.kind, p.number, p.sheetTitle]), contents, overviewTexts: texts };
}"""


def _facts_follows_the_overview(plan):
    """The FACTS sheet stands right after the overview and its CONTENTS
    sheets, in their series."""
    kinds = [p[0] for p in plan]
    assert kinds[0] == 'overview' and 'facts' in kinds, plan
    i = kinds.index('facts')
    assert all(k in ('overview', 'contents') for k in kinds[:i]), plan
    assert plan[i][1] == '1.%d' % (i + 1) and plan[i][2] == 'FACTS', plan[i]
    return plan[i]


# The Binder preferences, set as the app and the server keep them.
SET_PREFS_JS = """async (patch) => {
    const app = window.app;
    const prefs = { ...app.getPreferences(), ...patch };
    app._serverPreferences = prefs;
    try { localStorage.setItem('appPreferences', JSON.stringify(prefs)); } catch (_) {}
    await fetch('/api/preferences', { method: 'PUT', headers: {'Content-Type': 'application/json'},
                                      body: JSON.stringify(prefs) });
}"""


def _seed(pg):
    pg.evaluate(STUB_JS)
    pg.locator('[data-mode="power"]').click()
    pg.wait_for_timeout(300)
    ids = pg.evaluate(SEED_JS)
    pg.wait_for_timeout(600)
    return ids


def _open_dialog(pg):
    pg.evaluate("() => window.app.openExportModal('binder')")
    pg.wait_for_timeout(150)
    return pg.evaluate(TICK_JS)


def _cancel(pg):
    pg.locator('#export-cancel').click()
    pg.wait_for_timeout(150)


def _plan(pg, patch=None):
    return pg.evaluate(PLAN_JS, patch or {})


def _confirm(pg):
    pg.evaluate("() => { document.getElementById('status-message').textContent = 'Ready'; }")
    pg.locator('#export-confirm').click()
    outcome = pg.wait_for_function(
        """() => { const t = document.getElementById('status-message').textContent;
                   return ['Export complete!', 'Export failed!'].includes(t) ? t : null; }""",
        timeout=60000).json_value()
    assert outcome == 'Export complete!'
    pg.wait_for_timeout(300)


def _stored(pg):
    return pg.evaluate("() => { const b = window.app.project.binder || {};"
                       " return b.sheets === undefined ? null : JSON.parse(JSON.stringify(b.sheets)); }")


def _numbers_run_on(plan):
    """Each series numbers 1, 2, 3 ... in print order, no hole."""
    seen = {}
    for kind, number, _title in plan:
        series, n = (int(x) for x in number.split('.'))
        assert n == seen.get(series, 0) + 1, (kind, number, plan)
        seen[series] = n
    return seen


def _without_facts(plan):
    """The set with its FACTS sheet taken out and the overview's series
    renumbered as the binder numbers it."""
    out, n = [], 0
    for kind, number, title in plan:
        if kind == 'facts':
            continue
        if number.startswith('1.'):
            n += 1
            number = '1.%d' % n
        out.append([kind, number, title])
    return out


def _new_project(pg):
    pg.evaluate("() => window.app.createNewProject()")
    pg.wait_for_function("() => window.app.project && !window.app.project.binder"
                         " && (window.app.project.layers || []).length <= 1", timeout=10000)
    pg.wait_for_timeout(600)


def _reopen(pg, project):
    pg.evaluate("async (t) => { await window.app._openProjectData(JSON.parse(t), { source: 'file' }); }",
                json.dumps(project))
    pg.wait_for_timeout(600)


def _pick_mode(pg, mode):
    pg.locator(f'#export-binder-mode-{mode}').check()
    pg.wait_for_timeout(100)


def _click_facts(pg, on):
    box = pg.locator('#export-binder-facts')
    if box.is_checked() != on:
        pg.locator('#export-binder-facts-label').click()
    assert box.is_checked() == on


def test_the_tick_is_on_by_default_and_prints_the_facts_sheet(page):
    """A show with no stored choices opens with Facts checked, right after
    Overview, and the set has its FACTS sheet after the overview, listed in
    the CONTENTS."""
    pg, errors = page
    _seed(pg)
    assert _stored(pg) is None
    tick = _open_dialog(pg)
    assert tick == {'checked': True, 'shown': True, 'text': 'Facts', 'afterOverview': True, 'read': True}, tick
    on = _plan(pg)
    facts = _facts_follows_the_overview(on['plan'])
    assert '%s FACTS' % facts[1] in on['contents'], on['contents']
    assert 'FACTS' in on['overviewTexts'], 'the CONTENTS lists the FACTS sheet'
    _numbers_run_on(on['plan'])
    _cancel(pg)
    assert errors == [], errors


def test_unticked_there_is_no_facts_sheet_and_nothing_names_it(page):
    """Unchecked: no FACTS sheet, no CONTENTS line for it, and every sheet
    after it numbers on with no hole - with the Overview and without it."""
    pg, errors = page
    _seed(pg)
    _open_dialog(pg)
    on = _plan(pg)
    _click_facts(pg, False)
    assert pg.evaluate(TICK_JS)['read'] is False
    off = _plan(pg)
    assert 'facts' not in [p[0] for p in off['plan']], off['plan']
    assert off['plan'] == _without_facts(on['plan']), (on['plan'], off['plan'])
    assert not [c for c in off['contents'] if 'FACTS' in c], off['contents']
    assert 'FACTS' not in off['overviewTexts'], 'the CONTENTS still names a FACTS sheet'
    assert len(off['contents']) == len(on['contents']) - 1
    _numbers_run_on(off['plan'])
    # the Overview unchecked too: the screens open the set at 2.1, as they
    # do with no sheet in the overview's series
    bare = _plan(pg, {'cover': False})['plan']
    assert bare[0][:2] == ['power', '2.1'], bare
    assert 'facts' not in [p[0] for p in bare] and 'overview' not in [p[0] for p in bare], bare
    _numbers_run_on(bare)
    with_facts = _plan(pg, {'cover': False, 'facts': True})['plan']
    assert with_facts[0][:2] == ['facts', '1.1'] and with_facts[1:] == bare, with_facts
    # checked again, it is back where it was
    _click_facts(pg, True)
    assert _plan(pg)['plan'] == on['plan']
    _cancel(pg)
    assert errors == [], errors


def test_the_choice_is_remembered_per_show(page):
    """A whole-show export with Facts unchecked keeps it on the show: the
    dialog opens unchecked again, after a reload and from the saved file,
    and the pull sheet editor's Export Binder prints no FACTS sheet. A new
    show opens with it checked, and so does a show whose stored choices
    were written before the checkbox."""
    pg, errors = page
    _seed(pg)
    _open_dialog(pg)
    _click_facts(pg, False)
    _confirm(pg)
    stored = _stored(pg)
    assert stored is not None and stored['facts'] is False, stored
    assert _open_dialog(pg)['checked'] is False
    assert 'facts' not in [p[0] for p in _plan(pg)['plan']]
    _cancel(pg)

    # the pull sheet editor's path: the dialog's controls seeded, unopened
    pg.evaluate("() => { const b = document.getElementById('export-binder-facts'); b.checked = true;"
                " window.app.seedBinderChoicesForScope(); }")
    assert pg.evaluate("() => window.app.readBinderOptions().facts") is False

    # a reload keeps it
    text = pg.evaluate("() => window.app.serializeProjectForFile()")
    open_app(pg)
    pg.evaluate(STUB_JS)
    assert _stored(pg)['facts'] is False
    assert _open_dialog(pg)['checked'] is False
    _cancel(pg)

    # File > New: checked again
    pg.evaluate("() => window.app.createNewProject()")
    pg.wait_for_function("() => window.app.project && !window.app.project.binder"
                         " && (window.app.project.layers || []).length <= 1", timeout=10000)
    pg.wait_for_timeout(600)
    assert _open_dialog(pg)['checked'] is True
    _cancel(pg)

    # the saved file opens on its own choice
    pg.evaluate("async (t) => { await window.app._openProjectData(JSON.parse(t), { source: 'file' }); }", text)
    pg.wait_for_timeout(600)
    assert _open_dialog(pg)['checked'] is False
    _cancel(pg)

    # a show stored before the checkbox (its choices name no `facts`): checked
    older = json.loads(text)
    sheets = older['binder']['sheets']
    sheets.pop('facts')
    pg.evaluate("async (t) => { await window.app._openProjectData(JSON.parse(t), { source: 'file' }); }",
                json.dumps(older))
    pg.wait_for_timeout(600)
    assert 'facts' not in _stored(pg)
    assert pg.evaluate("() => window.app.binderChoices()")['facts'] is True
    tick = _open_dialog(pg)
    assert tick['checked'] is True and tick['read'] is True, tick
    assert 'facts' in [p[0] for p in _plan(pg)['plan']]
    _cancel(pg)
    assert errors == [], errors


def test_simple_never_has_the_facts_sheet_and_hides_the_tick(page):
    """Simple: no FACTS sheet and no CONTENTS line for it, the checkbox checked
    or not, and the checkbox hidden. Full again: the checkbox shows with the value
    it had, checked or not, and the set is Full's again."""
    pg, errors = page
    _seed(pg)
    _open_dialog(pg)
    full = _plan(pg)
    _facts_follows_the_overview(full['plan'])
    for value in (True, False):
        _click_facts(pg, value)
        _pick_mode(pg, 'simple')
        tick = pg.evaluate(TICK_JS)
        assert tick['shown'] is False and tick['checked'] is value, (value, tick)
        simple = _plan(pg)
        assert 'facts' not in [p[0] for p in simple['plan']], simple['plan']
        assert not [c for c in simple['contents'] if 'FACTS' in c], simple['contents']
        assert 'FACTS' not in simple['overviewTexts'], 'the CONTENTS names a FACTS sheet in Simple'
        _numbers_run_on(simple['plan'])
        # a caller naming the checkbox on gets none in Simple either
        assert _plan(pg, {'facts': True})['plan'] == simple['plan']
        _pick_mode(pg, 'full')
        tick = pg.evaluate(TICK_JS)
        assert tick['shown'] is True and tick['checked'] is value and tick['read'] is value, (value, tick)
        back = _plan(pg)['plan']
        assert back == (full['plan'] if value else _without_facts(full['plan'])), (value, back)
    _click_facts(pg, True)
    _cancel(pg)
    assert errors == [], errors


def test_a_simple_export_keeps_the_ticks_value_for_full(page):
    """A whole-show export in Simple saves the Facts checkbox as it stood
    (hidden), so the show opens in Simple with it hidden and, Full picked,
    shows it as it was. A new show opens in Full with the checkbox shown."""
    pg, errors = page
    _seed(pg)
    _open_dialog(pg)
    _click_facts(pg, False)
    _pick_mode(pg, 'simple')
    _confirm(pg)
    stored = _stored(pg)
    assert stored['mode'] == 'simple' and stored['facts'] is False, stored
    tick = _open_dialog(pg)
    assert tick['shown'] is False and tick['checked'] is False, tick
    _pick_mode(pg, 'full')
    tick = pg.evaluate(TICK_JS)
    assert tick['shown'] is True and tick['checked'] is False, tick
    _cancel(pg)
    _new_project(pg)
    tick = _open_dialog(pg)
    assert tick['shown'] is True and tick['checked'] is True, tick
    _cancel(pg)
    assert errors == [], errors


def test_the_preference_sets_a_new_shows_tick(page):
    """The Binder preference's Facts checkbox (on by default, right after
    Overview) sets where a show with no Facts choice of its own starts: a
    new show, and a show stored before the checkbox. A show's own choice beats
    the preference, either way round."""
    pg, errors = page
    original = pg.evaluate("() => window.app.getPreferences().binderFacts")
    try:
        row = pg.evaluate("""() => { const box = document.getElementById('pref-binder-facts');
            const cover = document.getElementById('pref-binder-cover').closest('label');
            return { label: box.closest('label').textContent.trim(),
                     afterOverview: cover.nextElementSibling === box.closest('label'),
                     dflt: window.app.getPreferencesDefaults().binderFacts }; }""")
        assert row == {'label': 'Facts', 'afterOverview': True, 'dflt': True}, row

        pg.evaluate(SET_PREFS_JS, {'binderFacts': False})
        _seed(pg)
        assert _stored(pg) is None
        choices = pg.evaluate("() => window.app.binderChoices()")
        assert choices['facts'] is False and choices['saved'] is False, choices
        tick = _open_dialog(pg)
        assert tick['checked'] is False and tick['shown'] is True, tick
        assert 'facts' not in [p[0] for p in _plan(pg)['plan']]
        # checked and exported: the show's own choice beats the preference
        _click_facts(pg, True)
        _confirm(pg)
        assert _stored(pg)['facts'] is True
        assert _open_dialog(pg)['checked'] is True
        _cancel(pg)
        text = pg.evaluate("() => window.app.serializeProjectForFile()")

        # a new show starts from the preference again
        _new_project(pg)
        assert _open_dialog(pg)['checked'] is False
        _cancel(pg)

        # a show stored before the checkbox (no `facts` in its choices): the preference
        older = json.loads(text)
        older['binder']['sheets'].pop('facts')
        _reopen(pg, older)
        assert 'facts' not in _stored(pg)
        assert _open_dialog(pg)['checked'] is False
        _cancel(pg)

        # the preference checked: a new show starts checked, the older show
        # too, and a show that saved Facts unchecked keeps its own choice
        pg.evaluate(SET_PREFS_JS, {'binderFacts': True})
        _new_project(pg)
        assert _open_dialog(pg)['checked'] is True
        _cancel(pg)
        _reopen(pg, older)
        assert _open_dialog(pg)['checked'] is True
        _cancel(pg)
        off = json.loads(text)
        off['binder']['sheets']['facts'] = False
        _reopen(pg, off)
        assert _open_dialog(pg)['checked'] is False
        _cancel(pg)
    finally:
        pg.evaluate(SET_PREFS_JS, {'binderFacts': original if original is not None else True})
    assert errors == [], errors


def test_a_single_screen_follows_the_tick(page):
    """A single screen's export starts with Facts as the show keeps it and
    drops its FACTS sheet when unchecked; the scope switch leaves the checkbox
    alone. In Simple it has no FACTS sheet and the checkbox is hidden."""
    pg, errors = page
    ids = _seed(pg)
    pg.evaluate("(id) => window.app.openScreenBinderExport(window.app.project.layers.find(l => l.id === id))",
                ids['b'])
    pg.wait_for_timeout(200)
    _pick_mode(pg, 'full')
    tick = pg.evaluate(TICK_JS)
    assert tick['shown'] and tick['checked'], tick
    one = _plan(pg)['plan']
    assert one[0][:2] == ['facts', '1.1'] and all(re.match(r'2\.', p[1]) for p in one[1:]), one
    _click_facts(pg, False)
    one_off = _plan(pg)['plan']
    assert one_off == one[1:], (one, one_off)
    _numbers_run_on(one_off)
    # the scope switched to the whole show and back: the checkbox stands
    pg.evaluate("""() => { const s = document.getElementById('export-binder-scope');
                           const was = s.value; s.value = 'show'; s.dispatchEvent(new Event('change'));
                           s.value = was; s.dispatchEvent(new Event('change')); }""")
    assert pg.evaluate(TICK_JS)['checked'] is False
    _click_facts(pg, True)
    _pick_mode(pg, 'simple')
    assert pg.evaluate(TICK_JS)['shown'] is False
    assert 'facts' not in [p[0] for p in _plan(pg)['plan']]
    _pick_mode(pg, 'full')
    _cancel(pg)
    assert errors == [], errors

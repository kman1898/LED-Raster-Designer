"""A breakout box added as Backup reads as a backup (owner, 2026-12-01).

The owner's report, v1.7.0-beta.11 on his Mac: "the options it is giving me
for backing up CVT's to each other makes no sense and when i add a second
box and choose backup instead of mirror it still isnt making a backup. the
text isnt yellow on the backup". Two NovaPro UHD Jrs, a CVT4K-S on each,
then a second CVT4K-S picked as Backup, a screen dropped on each, the boxes
named and "Backed up" turned on.

The server bound the pair all along (resolve_card: the box on OPT 3-4 set
to Backup backs up the box on OPT 1-2, NovaPro UHD Jr Specifications
V1.5.1: "OPT 3 serves as the copy/hot backup for OPT 1"). What failed was
what he saw:

  * the backup box's tray row read each screen port in the primary's plain
    grey, where an SX40's XD B reads "P1 return" in the backup gold; the
    same on a VX1000 Pro's CVT4K-S backing up its own outputs;
  * "+ Box" offered "CVT4K-S" and "CVT4K-S on OPT 3-4", one and the same
    box, and the Mirror or Backup question said only "OPT 3 copies OPT 1";
  * the boxes' settings named the pair from the backup's side only;
  * "Backed up" offered a 40-port SX40 to back up a 16-port unit, which
    the server refuses (_check_backup_card), and never said the backup
    box was already doing the job.

And the "Page error from outside the app: Script error." lines around the
naming: the same typing and clicks throw nothing in the app, so the line
now says which field the person was in when it fired.

Synthetic hardware only.
"""
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

import log_diff  # noqa: E402

pytest.importorskip("playwright.sync_api", reason="playwright not installed")


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


UHD_JR = 'novastar-novapro-uhd-jr'
CVT4K = 'novastar-cvt4k-s'
GOLD = 'rgb(200, 160, 74)'

FETCH_COUNT_JS = """(() => {
    const orig = window.fetch;
    window.__lrdFetches = 0;
    window.fetch = function (...args) {
        window.__lrdFetches++;
        const sent = orig.apply(this, args);
        const done = () => setTimeout(() => { window.__lrdFetches--; }, 0);
        sent.then(r => r.clone().text().then(done, done), done);
        return sent;
    };
})()"""

QUIET_JS = """() => {
    const app = window.app;
    const idle = window.__lrdFetches === 0 && !app._saveStateTimer
        && !app._dockMasonryRaf;
    window.__lrdQuiet = idle ? (window.__lrdQuiet || 0) + 1 : 0;
    return window.__lrdQuiet >= 2;
}"""

# A fresh show: one wall, and each unit asked for, in order.
SEED_JS = """async (units) => {
    const send = (url, method, body) => fetch(url, { method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) })
        .then(r => r.json());
    const proj = await (await fetch('/api/project')).json();
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = [];
    delete proj.port_assignments;
    await send('/api/project', 'PUT', proj);
    await send('/api/layer/add', 'POST', { name: 'WALL', columns: 12, rows: 6,
        cabinet_width: 200, cabinet_height: 200 });
    let st = null;
    for (const unit of units) {
        st = await send('/api/processors', 'POST', { deviceId: unit });
    }
    const app = window.app;
    app.project = await (await fetch('/api/project')).json();
    await app.refreshProcessors();
    app.renderLayers();
    await app.refreshPortAssignment();
    return {
        procs: app._processorsResolved.map(p => ({ pid: p.id,
            cid: p.slots[0].card && p.slots[0].card.id })),
        wall: app.project.layers[0].id,
    };
}"""

MENU_JS = """(cid) => {
    const m = window.app._dockAddBoxMenu(cid);
    return m ? [...m.querySelectorAll('.hw-dock-addbox-item')].map(b => b.textContent) : null;
}"""

# The tray's whole-card drop on a screen, through the drag's own two calls.
DROP_JS = """async ([cardId, layerId]) => {
    const app = window.app;
    const payload = { type: 'card', cardId, title: 'the card' };
    const target = app._dockDataScreenTarget({ payload }, layerId, null);
    await app._dockPerformDrop(payload, target);
    await app.refreshPortAssignment();
    app.renderHardwareDock();
    return true;
}"""

# Every tray row of a card's boxes: which box, whether it is a loop's far
# row, and each occupied chip's gold rim, its occupant line and its color.
TRAY_JS = """(cid) => {
    const app = window.app;
    const card = app._dockFindCard(cid).card;
    const ids = new Set(card.cvts.map(b => b.id));
    const rows = [...document.querySelectorAll('.hw-dock-box')]
        .filter(r => [...r.querySelectorAll('[data-lrd-tile]')].some(t =>
            t.dataset.lrdTile.startsWith(`port-${cid}-`)));
    return rows.map(r => ({
        far: r.dataset.lrdLoopFar || null,
        chips: [...r.querySelectorAll('.lrd-tile.lrd-tile-occupied')].map(t => {
            const who = t.querySelectorAll('.lrd-tile-face .lrd-tile-line')[1];
            return { gold: t.classList.contains('lrd-tile-gold'),
                     text: who ? who.textContent : '',
                     color: who ? getComputedStyle(who).color : '' };
        }),
    })).filter(r => r.chips.length || r.far);
}"""

# What the app says about the pair: the server's records, each box's gear
# text, the processor's redundancy block, the pull list and the binder.
SAYS_JS = """async ([pid, cid, wall]) => {
    const app = window.app;
    const found = app._dockFindCard(cid);
    const proc = found.proc, card = found.card;
    const raw = (await (await fetch('/api/processors')).json()).processors
        .find(p => p.id === pid).slots[0].card.cvts;
    const red = app._buildProcRedundancyBlock(proc);
    const list = app.buildPullList();
    const scr = list.byScreen[String(wall)];
    return {
        raw: raw.map(b => ({ id: b.id, copyRole: b.copyRole || null })),
        boxes: card.cvts.map(b => ({ id: b.id, title: b.displayTitle,
            trunk: b.trunkTitle, role: b.copyRole, backupOf: b.backupOf,
            backs: (b.backsUpPorts || []).length })),
        gear: card.cvts.map(b => app._buildBoxGearContent(proc, card, b).textContent),
        hint: card.cvts.map(b => {
            const el = app._buildBoxGearContent(proc, card, b)
                .querySelector(`[data-lrd-field="processor-cvt-copyrole-hint-${b.id}"]`);
            return el ? el.textContent : null;
        }),
        loops: (red.querySelector(`[data-lrd-field="processor-loop-boxes-${pid}"]`) || {}).textContent || null,
        options: [...red.querySelectorAll(`[data-lrd-field="processor-card-backup-${cid}"] option`)]
            .map(o => o.textContent),
        pull: scr ? scr.ports.map(p => [p.box, p.backup && p.backup.box]) : null,
    };
}"""


def _open(pw_browser, e2e_server):
    context = pw_browser.new_context(viewport={'width': 1800, 'height': 1200})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_first_run_done','1');}catch(e){}")
    context.add_init_script(FETCH_COUNT_JS)
    page = context.new_page()
    seen = {'page': [], 'console': [], 'logged': []}
    page.on('pageerror', lambda e: seen['page'].append(str(e)))
    page.on('console', lambda m: seen['console'].append(m.text)
            if m.type == 'error' and '/api/panel-catalog' not in (m.location or {}).get('url', '')
            and 'BAD GATEWAY' not in m.text else None)

    def on_request(req):
        if req.url.endswith('/api/log') and req.method == 'POST':
            try:
                body = json.loads(req.post_data or '{}')
            except ValueError:
                return
            if body.get('action') in ('client_error', 'client_unhandled_rejection'):
                seen['logged'].append(body)
    page.on('request', on_request)
    page.goto(e2e_server, wait_until='domcontentloaded')
    page.wait_for_function(
        "() => window.app && window.app._initialLoadComplete === true"
        " && window.app._socketConnects >= 1")
    _quiet(page)
    page.locator('[data-mode="data-flow"]').click()
    page.wait_for_function("() => window.canvasRenderer.viewMode === 'data-flow'")
    _quiet(page)
    return context, page, seen


def _quiet(page):
    page.evaluate("() => { window.__lrdQuiet = 0; }")
    page.wait_for_function(QUIET_JS)


def _add_box(page, cid, device):
    page.evaluate("([cid, d]) => window.app._dockAddBox(cid, d)", [cid, device])
    page.wait_for_timeout(200)
    _quiet(page)


def _matts_pair(page, cid):
    """A CVT4K-S, then a second one picked as Backup in the question, the
    way the owner did it. Returns (the + Box list between them, the
    question's lines)."""
    _add_box(page, cid, CVT4K)
    assert not page.locator('#copy-role-modal').is_visible()
    menu = page.evaluate(MENU_JS, cid)
    _add_box(page, cid, CVT4K)
    assert page.locator('#copy-role-modal').is_visible()
    lines = page.evaluate("""() => [...document.querySelectorAll('#copy-role-text > div')]
        .map(d => d.textContent)""")
    page.locator('#copy-role-backup').click()
    page.wait_for_timeout(200)
    _quiet(page)
    return menu, lines


def test_a_box_added_as_backup_reads_as_the_backup_everywhere(e2e_server, pw_browser):
    context, page, seen = _open(pw_browser, e2e_server)
    try:
        # the owner's show: the UHD Jr, a second one, and an SX40 beside them
        ids = page.evaluate(SEED_JS, [UHD_JR, UHD_JR, 'brompton-sx40'])
        pid, cid = ids['procs'][0]['pid'], ids['procs'][0]['cid']
        menu, lines = _matts_pair(page, cid)

        # + Box lists each box once, and says where it goes: OPT 3-4 is
        # the next place, so "CVT4K-S" and "CVT4K-S on OPT 3-4" were one
        # box offered twice
        assert menu and len(menu) == len(set(menu)), menu
        assert 'CVT4K-S on OPT 3-4' in menu, menu
        assert 'CVT4K-S' not in menu, menu
        assert all(' on OPT 3' in m for m in menu), menu
        # the question says where it goes and what each answer does there
        assert lines == [
            'This CVT4K-S goes on OPT 3-4, which copies OPT 1-2 (CVT4K-S A-B).',
            'Backup: takes over the same ports if CVT4K-S A-B fails.',
            'Mirror: sends the same picture again, to feed a second, matching screen.',
        ], lines

        page.evaluate(DROP_JS, [cid, ids['wall']])
        _quiet(page)
        # Backed up, as the owner turned it on
        page.evaluate("""(pid) => fetch(`/api/processors/${pid}`, { method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ redundancy: true, cardsRedundancyMode: '1to1' }) })
            .then(() => window.app.refreshProcessors())
            .then(() => window.app.renderHardwareDock())""", pid)
        _quiet(page)
        says = page.evaluate(SAYS_JS, [pid, cid, ids['wall']])
        a, b = says['boxes']
        # the server bound it: OPT 3-4 backs up OPT 1-2, all 16 ports
        assert (a['trunk'], a['role'], a['backupOf']) == ('OPT 1-2', None, None), says
        assert (b['trunk'], b['role'], b['backupOf'], b['backs']) \
            == ('OPT 3-4', 'backup', a['id'], 16), says

        # the tray: the backup row's chips are each port's return, in gold;
        # the primary's are the screen's own ports
        rows = page.evaluate(TRAY_JS, cid)
        near = [r for r in rows if not r['far']]
        far = [r for r in rows if r['far'] == b['id']]
        assert near and far, rows
        placed = len(says['pull'])
        assert placed >= 2, says['pull']
        assert len(far[0]['chips']) == placed, far
        for chip in far[0]['chips']:
            assert chip['gold'] and chip['color'] == GOLD, chip
            assert chip['text'].startswith('WALL P') and chip['text'].endswith(' return'), chip
        for chip in near[0]['chips']:
            assert not chip['gold'] and not chip['text'].endswith(' return'), chip

        # each box's settings name the other
        assert 'backed up by CVT4K-S C-D' in says['gear'][0], says['gear'][0]
        assert 'backs up CVT4K-S A-B' in says['gear'][1], says['gear'][1]
        assert says['hint'] == [
            None, 'Backup: takes over the same ports if CVT4K-S A-B fails.'], says['hint']
        # the processor says its backup box, and offers as its 1:1 unit only
        # the one with the same 16 ports: the other UHD Jr, not the SX40
        assert says['loops'] == 'Backup boxes: CVT4K-S C-D backs up CVT4K-S A-B.', says
        assert says['options'][0] == 'backed up by…', says['options']
        assert len(says['options']) == 2 and '16 ports' in says['options'][1], says['options']
        # the pull list: every port's backup end is the backup box
        assert all(p == ['CVT4K-S A-B', 'CVT4K-S C-D'] for p in says['pull']), says['pull']

        assert seen['page'] == [], seen['page']
        assert seen['console'] == [], seen['console']
        assert seen['logged'] == [], seen['logged']
    finally:
        context.close()


@pytest.mark.parametrize('unit,box,redundancy', [
    # an SX40's XD B: a return by role, gold before this fix too
    ('brompton-sx40', None, True),
    # a VX1000 Pro's CVT4K-S on OPT 1-2: outputs 9-16 back up its own 1-8
    ('novastar-vx1000-pro', CVT4K, False),
], ids=['sx40-xd-loop', 'vx1000-pro-own-loop'])
def test_every_loop_end_reads_its_returns_in_gold(e2e_server, pw_browser, unit,
                                                  box, redundancy):
    context, page, seen = _open(pw_browser, e2e_server)
    try:
        ids = page.evaluate(SEED_JS, [unit])
        pid, cid = ids['procs'][0]['pid'], ids['procs'][0]['cid']
        if box:
            _add_box(page, cid, box)
        else:
            page.evaluate("""async (cid) => {
                const app = window.app;
                const card = app._dockFindCard(cid).card;
                while (app._dockFindCard(cid).card.cvts.length < 2) {
                    const fits = app._cardBoxFits(app._dockFindCard(cid).card);
                    if (!fits.length) break;
                    await app._processorRequest(
                        `/api/processors/${app._dockFindCard(cid).proc.id}/cards/${cid}/cvts`,
                        'POST', app._boxFitBody(fits[0]), 'Add Breakout Box');
                }
                return card.id;
            }""", cid)
            _quiet(page)
        if redundancy:
            page.evaluate("""(pid) => fetch(`/api/processors/${pid}`, { method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ redundancy: true }) })
                .then(() => window.app.refreshProcessors())""", pid)
            _quiet(page)
        page.evaluate(DROP_JS, [cid, ids['wall']])
        _quiet(page)
        rows = page.evaluate(TRAY_JS, cid)
        far = [r for r in rows if r['far']]
        chips = [c for r in far for c in r['chips']]
        assert chips, rows
        for chip in chips:
            assert chip['gold'] and chip['color'] == GOLD, (chip, rows)
            assert chip['text'].endswith(' return'), (chip, rows)
        assert seen['page'] == [], seen['page']
    finally:
        context.close()


def test_naming_the_boxes_and_backed_up_throw_nothing(e2e_server, pw_browser):
    """The owner's "Script error." lines came while he typed the processor's
    and the boxes' names and turned on Backed up. A browser hides an error
    that way only when it comes from a script of another origin (a browser
    extension's); the same gestures here, by keyboard and mouse, throw
    nothing in the app."""
    context, page, seen = _open(pw_browser, e2e_server)
    try:
        ids = page.evaluate(SEED_JS, [UHD_JR])
        pid, cid = ids['procs'][0]['pid'], ids['procs'][0]['cid']
        _matts_pair(page, cid)
        page.evaluate(DROP_JS, [cid, ids['wall']])
        _quiet(page)
        boxes = page.evaluate(
            "(cid) => window.app._dockFindCard(cid).card.cvts.map(b => b.id)", cid)

        def type_into(key, text):
            field = page.locator(f'[data-lrd-field="{key}"]').first
            field.click()
            page.keyboard.press('ControlOrMeta+a')
            page.keyboard.type(text)
            page.keyboard.press('Enter')
            _quiet(page)

        type_into(f'processor-name-{pid}', 'SR OUTBOARD')
        type_into(f'processor-cvt-name-{boxes[0]}', 'SRO A')
        type_into(f'processor-cvt-name-{boxes[1]}', 'SRO B')
        page.locator(f'[data-hwpop="proc-{pid}"]').first.click()
        page.locator(f'[data-lrd-field="processor-redundancy-{pid}"] [data-level="unit"]').click()
        _quiet(page)
        named = page.evaluate("""(cid) => window.app._dockFindCard(cid).card.cvts
            .map(b => [b.name, b.backupOf])""", cid)
        assert named == [['SRO A', None], ['SRO B', boxes[0]]], named
        assert page.evaluate("(pid) => window.app._processorsResolved.find(p => p.id === pid)"
                             ".redundancy", pid) is True
        assert seen['page'] == [], seen['page']
        assert seen['console'] == [], seen['console']
        assert seen['logged'] == [], seen['logged']
    finally:
        context.close()


# A card's gear line about redundancy: its text and its color.
CARD_FACT_JS = """(cid) => {
    const app = window.app;
    const found = app._dockFindCard(cid);
    const el = app._buildCardRedundancyFact(found.proc, found.card);
    return el ? { text: el.textContent, color: el.style.color } : null;
}"""


def test_backup_is_the_default_answer_and_the_card_says_its_backup_box(
        e2e_server, pw_browser):
    """1.7.0 QA: the Mirror or Backup question lit Mirror as its primary
    button, where Backup is what a box there is when nobody picks
    (breakout box rulings: "Backup is the default"); and a card with a
    backup box attached said "Redundancy: off" in its gear, with the
    processor switch off, although the box backs its ports up by itself."""
    context, page, seen = _open(pw_browser, e2e_server)
    try:
        ids = page.evaluate(SEED_JS, [UHD_JR])
        cid = ids['procs'][0]['cid']
        _add_box(page, cid, CVT4K)
        # one box, no backup: the processor's switch is what there is
        fact = page.evaluate(CARD_FACT_JS, cid)
        assert fact['text'].startswith('Redundancy: off'), fact

        page.evaluate("([cid, d]) => window.app._dockAddBox(cid, d)", [cid, CVT4K])
        page.wait_for_selector('#copy-role-modal', state='visible')
        buttons = page.evaluate("""() => [...document.querySelectorAll(
            '#copy-role-modal button')].map(b => [b.id,
            b.classList.contains('btn-primary')])""")
        # Backup is the one primary button, last in the row like every
        # dialog's main answer; Mirror is a plain button beside it
        assert buttons == [['copy-role-cancel', False],
                           ['copy-role-mirror', False],
                           ['copy-role-backup', True]], buttons
        page.locator('#copy-role-backup').click()
        page.wait_for_timeout(200)
        _quiet(page)

        fact = page.evaluate(CARD_FACT_JS, cid)
        assert fact == {'text': 'Redundancy: CVT4K-S C-D backs up CVT4K-S A-B',
                        'color': GOLD}, fact
        assert page.evaluate("(pid) => window.app._processorsResolved"
                             ".find(p => p.id === pid).redundancy",
                             ids['procs'][0]['pid']) is not True
        assert seen['page'] == [], seen['page']
        assert seen['console'] == [], seen['console']
    finally:
        context.close()


def test_enter_answers_backup_in_the_mirror_or_backup_question(e2e_server, pw_browser):
    """QA 2026-12-03 round 2: Enter did nothing in the Mirror or backup
    question. Backup, its primary button, has the focus the moment it
    opens, so Enter picks it as in every other question the app asks; Esc
    still cancels and adds nothing."""
    context, page, seen = _open(pw_browser, e2e_server)
    try:
        ids = page.evaluate(SEED_JS, [UHD_JR])
        cid = ids['procs'][0]['cid']
        _add_box(page, cid, CVT4K)
        count = "(cid) => window.app._dockFindCard(cid).card.cvts.length"
        assert page.evaluate(count, cid) == 1
        # Esc: cancelled, nothing added
        page.evaluate("([cid, d]) => window.app._dockAddBox(cid, d)", [cid, CVT4K])
        page.wait_for_selector('#copy-role-modal', state='visible')
        page.keyboard.press('Escape')
        page.wait_for_selector('#copy-role-modal', state='hidden')
        page.wait_for_timeout(200)
        _quiet(page)
        assert page.evaluate(count, cid) == 1
        # Enter: Backup
        page.evaluate("([cid, d]) => window.app._dockAddBox(cid, d)", [cid, CVT4K])
        page.wait_for_selector('#copy-role-modal', state='visible')
        assert page.evaluate("() => document.activeElement && document.activeElement.id") \
            == 'copy-role-backup'
        page.keyboard.press('Enter')
        page.wait_for_selector('#copy-role-modal', state='hidden')
        page.wait_for_timeout(200)
        _quiet(page)
        assert page.evaluate(count, cid) == 2
        fact = page.evaluate(CARD_FACT_JS, cid)
        assert fact == {'text': 'Redundancy: CVT4K-S C-D backs up CVT4K-S A-B',
                        'color': GOLD}, fact
        assert seen['page'] == [], seen['page']
        assert seen['console'] == [], seen['console']
    finally:
        context.close()


def test_the_log_line_for_a_hidden_error_says_which_field():
    """The line names what the person was doing, so the next one shows the
    field without the raw entry."""
    line = log_diff.message('client_error', {
        'opaque': True, 'actionable': False, 'message': 'Script error.',
        'filename': '', 'lineno': 0, 'colno': 0, 'stack': '',
        'lastInput': {'type': 'keydown', 'key': 'char', 'meta': False,
                      'field': 'processor-cvt-name-cvt6', 'msAgo': 3},
    })
    assert line == ('Page error from outside the app: Script error. '
                    '(while typing in processor-cvt-name-cvt6)'), line
    # no last input: the line as it was
    assert log_diff.message('client_error', {
        'opaque': True, 'message': 'Script error.'}) \
        == 'Page error from outside the app: Script error.'
